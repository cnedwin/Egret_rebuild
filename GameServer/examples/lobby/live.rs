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
    sync::{Mutex, OwnedSemaphorePermit, Semaphore, watch},
    task::JoinHandle,
    time::{Instant, MissedTickBehavior, interval_at, sleep, timeout},
};
use tokio_postgres::{AsyncMessage, Config, NoTls};

const LIMIT: Duration = Duration::from_secs(3);
const HEARTBEAT: Duration = Duration::from_secs(3);
type Routes = Arc<Mutex<HashMap<String, watch::Sender<()>>>>;

// Browsers send a serialized origin, never a URL with a path or credentials.
// Native transports may omit it. A session is mandatory for both paths.
#[derive(Debug, PartialEq)]
struct Origin {
    secure: bool,
    host: String,
    port: u16,
}

impl Origin {
    fn parse(value: &str) -> Option<Self> {
        let (scheme, authority) = value.split_once("://")?;
        let secure = match scheme {
            "https" => true,
            "http" => false,
            _ => return None,
        };
        if authority.len() > 260 || authority.contains('@') || authority.ends_with(':') {
            return None;
        }
        let parsed = authority.parse::<axum::http::uri::Authority>().ok()?;
        let host = parsed.host().to_ascii_lowercase();
        if host.starts_with('[') {
            host.strip_prefix('[')?
                .strip_suffix(']')?
                .parse::<std::net::Ipv6Addr>()
                .ok()?;
        } else if host.len() > 253
            || host.split('.').any(|label| {
                label.is_empty()
                    || label.len() > 63
                    || label.starts_with('-')
                    || label.ends_with('-')
                    || !label
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-')
            })
        {
            return None;
        }
        if !secure && !matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]") {
            return None;
        }
        let port = if authority.len() == host.len() {
            if secure { 443 } else { 80 }
        } else {
            parsed.port_u16().filter(|port| *port != 0)?
        };
        Some(Self { secure, host, port })
    }
}

#[derive(Default)]
struct Policy {
    site: Option<Origin>,
    require_origin: bool,
}

impl Policy {
    fn load() -> anyhow::Result<Self> {
        let site = std::env::var_os("EGS_LOBBY_LIVE_ORIGIN")
            .map(|raw| {
                raw.to_str()
                    .and_then(Origin::parse)
                    .ok_or_else(|| anyhow::anyhow!("Invalid EGS_LOBBY_LIVE_ORIGIN"))
            })
            .transpose()?;
        let require_origin = match std::env::var("EGS_LOBBY_LIVE_REQUIRE_ORIGIN").as_deref() {
            Ok("1") => true,
            Ok("0") | Err(std::env::VarError::NotPresent) => false,
            _ => anyhow::bail!("Expected EGS_LOBBY_LIVE_REQUIRE_ORIGIN=0 or 1"),
        };
        Ok(Self {
            site,
            require_origin,
        })
    }

    fn allows(&self, headers: &HeaderMap) -> bool {
        let mut origins = headers.get_all(header::ORIGIN).iter();
        let Some(raw) = origins.next() else {
            return !self.require_origin;
        };
        let Some(from) = raw.to_str().ok().and_then(Origin::parse) else {
            return false;
        };
        if origins.next().is_some() {
            return false;
        }
        if let Some(site) = &self.site {
            return site == &from;
        }
        // The public WSS proxy must preserve Host. Never trust forwarded headers.
        let mut hosts = headers.get_all(header::HOST).iter();
        let Some(host) = hosts.next().and_then(|h| h.to_str().ok()) else {
            return false;
        };
        let expected = Origin::parse(&format!("http://{host}"))
            .or_else(|| Origin::parse(&format!("https://{host}")));
        hosts.next().is_none() && expected == Some(from)
    }
}

// A socket always owns a total permit. Until session validation it must also
// hold a scarce pending permit, so slow handshakes cannot fill the whole pool.
struct Admission {
    sockets: Arc<Semaphore>,
    pending: Arc<Semaphore>,
}

impl Admission {
    fn new(limit: usize) -> Self {
        Self {
            sockets: Arc::new(Semaphore::new(limit)),
            pending: Arc::new(Semaphore::new(limit.div_ceil(4).min(16))),
        }
    }

    fn enter(&self) -> Result<(OwnedSemaphorePermit, OwnedSemaphorePermit), Status> {
        let pending = self
            .pending
            .clone()
            .try_acquire_owned()
            .map_err(|_| Status::TOO_MANY_REQUESTS)?;
        let socket = self
            .sockets
            .clone()
            .try_acquire_owned()
            .map_err(|_| Status::TOO_MANY_REQUESTS)?;
        Ok((socket, pending))
    }
}

pub(super) struct Live {
    routes: Routes,
    connected: watch::Receiver<bool>,
    admission: Admission,
    policy: Policy,
    worker: JoinHandle<()>,
}

impl Drop for Live {
    fn drop(&mut self) {
        self.worker.abort();
    }
}

impl Live {
    pub(super) fn start(config: Config, slots: usize) -> anyhow::Result<Self> {
        let policy = Policy::load()?;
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
        Ok(Self {
            routes,
            connected,
            admission: Admission::new(slots),
            policy,
            worker,
        })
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
    if !live.policy.allows(&headers) {
        return Err(Status::FORBIDDEN);
    }
    let (permit, pending) = live.admission.enter()?;
    Ok(ws
        .max_frame_size(256)
        .max_message_size(256)
        .on_upgrade(move |mut socket| async move {
            let _permit = permit;
            if let Err(Status::UNAUTHORIZED | Status::FORBIDDEN) =
                stream(&lobby, &mut socket, pending).await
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

async fn stream(
    lobby: &Lobby,
    socket: &mut WebSocket,
    pending: OwnedSemaphorePermit,
) -> Result<(), Status> {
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
    drop(pending);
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

    #[test]
    fn origin_policy_never_infers_a_site_from_forwarded_headers() {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, "game.example".parse().unwrap());
        headers.insert("x-forwarded-host", "other.example".parse().unwrap());
        let mut policy = Policy::default();
        assert!(policy.allows(&headers));
        policy.require_origin = true;
        assert!(!policy.allows(&headers));
        for bad in [
            "null",
            "http://game.example",
            "https://other.example",
            "https://game.example:8443",
            "https://game.example/",
            "https://user@game.example",
            "https://game.example:65536",
            "https://game.example,https://game.example",
        ] {
            headers.insert(header::ORIGIN, bad.parse().unwrap());
            assert!(!policy.allows(&headers), "{bad}");
        }
        headers.insert(header::ORIGIN, "https://game.example:443".parse().unwrap());
        assert!(policy.allows(&headers));
        headers.append(header::ORIGIN, "https://game.example".parse().unwrap());
        assert!(!policy.allows(&headers));
        policy.site = Origin::parse("https://game.example:8443");
        headers.insert(header::HOST, "127.0.0.1:3000".parse().unwrap());
        headers.insert(header::ORIGIN, "https://game.example:8443".parse().unwrap());
        assert!(policy.allows(&headers));
        headers.insert(header::ORIGIN, "http://127.0.0.1:3000".parse().unwrap());
        assert!(!policy.allows(&headers));
        assert!(Policy::default().allows(&headers));
    }

    #[test]
    fn authentication_returns_the_pending_permit_but_preserves_the_socket_limit() {
        let limits = Admission::new(2);
        let (first, login) = limits.enter().unwrap();
        assert!(limits.enter().is_err());
        drop(login);
        let (second, login) = limits.enter().unwrap();
        drop(login);
        assert!(limits.enter().is_err());
        assert_eq!(limits.pending.available_permits(), 1);
        drop((first, second));
        drop(limits.enter().unwrap());
        assert_eq!(limits.pending.available_permits(), 1);
        assert_eq!(limits.sockets.available_permits(), 2);
    }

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
