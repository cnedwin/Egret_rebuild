// SPDX-License-Identifier: Apache-2.0
//! One LISTEN connection per database-backed lobby. A socket carries only
//! invalidations. Private content is fetched again through authenticated HTTP.
use super::Lobby;
use axum::{
    extract::{
        State, WebSocketUpgrade,
        ws::{Message, WebSocket},
    },
    http::{HeaderMap, StatusCode as Status, Uri, header},
    response::Response,
};
use serde::Deserialize;
use std::{collections::HashMap, future::poll_fn, sync::Arc, time::Duration};
use tokio::{
    sync::{Mutex, Semaphore, watch},
    task::JoinHandle,
    time::{Instant, MissedTickBehavior, interval_at, sleep, timeout},
};
use tokio_postgres::{AsyncMessage, Config, NoTls};

const LIMIT: Duration = Duration::from_secs(3);
const HEARTBEAT: Duration = Duration::from_secs(3);
type Routes = Arc<Mutex<HashMap<String, watch::Sender<()>>>>;

pub(super) struct Live {
    routes: Routes,
    connected: watch::Receiver<bool>,
    slots: Arc<Semaphore>,
    worker: JoinHandle<()>,
}

impl Drop for Live {
    fn drop(&mut self) {
        self.worker.abort();
    }
}

impl Live {
    pub(super) fn start(config: Config, slots: usize) -> Self {
        let routes = Routes::default();
        let targets = routes.clone();
        let (state, connected) = watch::channel(false);
        let worker = tokio::spawn(async move {
            loop {
                let _ = listen(&config, &targets, &state).await;
                state.send_replace(false);
                sleep(Duration::from_secs(1)).await;
            }
        });
        Self {
            routes,
            connected,
            slots: Arc::new(Semaphore::new(slots)),
            worker,
        }
    }

    async fn subscribe(&self, key: String) -> Option<watch::Receiver<()>> {
        let mut connected = self.connected.clone();
        timeout(LIMIT, connected.wait_for(|ready| *ready))
            .await
            .ok()?
            .ok()?;
        let mut routes = self.routes.lock().await;
        routes.retain(|_, sender| sender.receiver_count() > 0);
        let sender = routes.entry(key).or_insert_with(|| watch::channel(()).0);
        (sender.receiver_count() < 2).then(|| sender.subscribe())
    }
}

async fn listen(
    config: &Config,
    routes: &Routes,
    state: &watch::Sender<bool>,
) -> anyhow::Result<()> {
    let (client, mut connection) = timeout(LIMIT, config.connect(NoTls)).await??;
    let drive = async {
        while let Some(message) = poll_fn(|cx| connection.poll_message(cx)).await {
            if let AsyncMessage::Notification(event) = message?
                && event.channel() == "egs_social_v1"
                && let Some(target) = routes.lock().await.get(event.payload())
            {
                target.send_replace(());
            }
        }
        Ok::<_, anyhow::Error>(())
    };
    let register = async {
        timeout(LIMIT, client.batch_execute("LISTEN egs_social_v1")).await??;
        // Establish LISTEN first. A fresh HTTP read after every successful
        // registration covers commits lost between two database connections.
        for sender in routes.lock().await.values() {
            sender.send_replace(());
        }
        state.send_replace(true);
        loop {
            sleep(Duration::from_secs(10)).await;
            timeout(LIMIT, client.simple_query("SELECT 1")).await??;
        }
    };
    tokio::select! {
        result = drive => result,
        result = register => result,
    }
}

pub(super) async fn upgrade(
    State(lobby): State<Arc<Lobby>>,
    uri: Uri,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Result<Response, Status> {
    if uri.query().is_some()
        || headers.contains_key(header::AUTHORIZATION)
        || headers.contains_key(header::SEC_WEBSOCKET_PROTOCOL)
    {
        return Err(Status::BAD_REQUEST);
    }
    let live = lobby.live.as_ref().ok_or(Status::NOT_FOUND)?;
    let permit = live
        .slots
        .clone()
        .try_acquire_owned()
        .map_err(|_| Status::TOO_MANY_REQUESTS)?;
    Ok(ws
        .max_frame_size(256)
        .max_message_size(256)
        .on_upgrade(move |mut socket| async move {
            let _permit = permit;
            if let Err(Status::UNAUTHORIZED | Status::FORBIDDEN) = stream(&lobby, &mut socket).await
            {
                let _ = send(&mut socket, "unauthorized").await;
            }
        }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Auth {
    session: String,
}

async fn send(socket: &mut WebSocket, text: &'static str) -> Result<(), Status> {
    timeout(LIMIT, socket.send(Message::Text(text.into())))
        .await
        .map_err(|_| Status::REQUEST_TIMEOUT)?
        .map_err(|_| Status::BAD_REQUEST)
}

async fn stream(lobby: &Lobby, socket: &mut WebSocket) -> Result<(), Status> {
    // A slow opening frame is a transport failure. Only reject a session
    // after receiving its credentials, so a client can reconnect safely.
    let data = match timeout(LIMIT, socket.recv()).await {
        Ok(Some(Ok(Message::Text(data)))) => data,
        Ok(Some(Ok(Message::Binary(_)))) => return Err(Status::UNAUTHORIZED),
        _ => return Ok(()),
    };
    if !data.trim_start().starts_with('{') {
        return Err(Status::UNAUTHORIZED);
    }
    let Auth { session } = serde_json::from_str(&data).map_err(|_| Status::UNAUTHORIZED)?;
    if session.len() != 32 || !session.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(Status::UNAUTHORIZED);
    }
    let player = lobby.check_session(&session).await?;
    let key = lobby
        .saves
        .as_ref()
        .ok_or(Status::NOT_FOUND)?
        .live_route(&player)
        .await?;
    let mut signals = lobby
        .live
        .as_ref()
        .ok_or(Status::NOT_FOUND)?
        .subscribe(key)
        .await
        .ok_or(Status::SERVICE_UNAVAILABLE)?;
    // Session rotation on another process may race the listener handshake.
    if lobby.check_session(&session).await? != player {
        return Err(Status::UNAUTHORIZED);
    }
    send(socket, "ready").await?;
    let mut tick = interval_at(Instant::now() + HEARTBEAT, HEARTBEAT);
    tick.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        let frame = tokio::select! {
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Ping(_) | Message::Pong(_))) => continue,
                _ => return Ok(()),
            },
            _ = tick.tick() => "ping",
            result = signals.changed() => {
                if result.is_err() { return Ok(()); }
                // A burst of commits costs a single additional read. No socket
                // owns a growing queue and slow clients have a write deadline.
                sleep(Duration::from_millis(75)).await;
                signals.borrow_and_update();
                "changed"
            }
        };
        if lobby.check_session(&session).await? != player {
            return Err(Status::UNAUTHORIZED);
        }
        send(socket, frame).await?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use anyhow::ensure;

    #[tokio::test]
    async fn listen_registration_refreshes_every_route_and_rollback_is_silent() -> anyhow::Result<()>
    {
        let Ok(url) = std::env::var("EGS_TEST_DATABASE_URL") else {
            return Ok(());
        };
        let config = url.parse::<Config>()?;
        ensure!(
            matches!(config.get_hosts(), [tokio_postgres::config::Host::Tcp(h)] if h == "127.0.0.1")
                && config.get_hostaddrs().is_empty()
                && config.get_options().is_none(),
            "Expected a local test database"
        );
        let routes = Routes::default();
        let key = format!("{:032x}", rand::random::<u128>());
        let second = format!("{:032x}", rand::random::<u128>());
        let (one, mut a) = watch::channel(());
        let (two, mut b) = watch::channel(());
        routes
            .lock()
            .await
            .extend([(key.clone(), one), (second.clone(), two)]);
        let (mut client, connection) = config.connect(NoTls).await?;
        let driver = tokio::spawn(connection);
        for _ in 0..2 {
            // Drop only this test's own listener between successful LISTENs.
            let (state, mut ready) = watch::channel(false);
            let check = async {
                ready.changed().await?;
                ensure!(*ready.borrow());
                a.changed().await?;
                b.changed().await?;
                let tx = client.transaction().await?;
                tx.query_one("SELECT pg_notify('egs_social_v1', $1)", &[&key])
                    .await?;
                tx.rollback().await?;
                // A subsequent committed signal to the second subscriber is a
                // barrier. The first must still have no pending notification.
                client
                    .query_one("SELECT pg_notify('egs_social_v1', $1)", &[&second])
                    .await?;
                b.changed().await?;
                ensure!(!a.has_changed()?);
                Ok::<_, anyhow::Error>(())
            };
            tokio::select! {
                result = listen(&config,&routes,&state) => {result?; anyhow::bail!("Listener closed early")},
                result = timeout(Duration::from_secs(5),check) => result??,
            }
            client
                .query_one("SELECT pg_notify('egs_social_v1', $1)", &[&key])
                .await?;
        }
        drop(client);
        driver.await??;
        Ok(())
    }
}
