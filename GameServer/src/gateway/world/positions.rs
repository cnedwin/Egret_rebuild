// SPDX-License-Identifier: Apache-2.0
//! One private, pull-only presence feed per realm. No chat traffic is ever
//! forwarded to the simulation. Use a loopback mTLS tunnel between machines.
use super::{Host, battle::Point, field::LIMIT, send};
use anyhow::{Result, ensure};
use axum::{
    extract::{
        State,
        ws::{Message, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode},
    response::Response,
};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::{
    sync::{Arc, Weak},
    time::{Duration, Instant},
};
use tokio::{
    net::TcpStream,
    time::{sleep, timeout},
};
use tokio_tungstenite::{
    client_async_with_config,
    tungstenite::{Message as Feed, client::IntoClientRequest, protocol::WebSocketConfig},
};

#[derive(Serialize, Deserialize)]
struct Sample {
    realm: String,
    actors: Vec<(u32, Point)>,
}

pub(super) async fn upgrade(
    ws: WebSocketUpgrade,
    State(host): State<Arc<Host>>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    let key = host.position_key.as_deref().ok_or(StatusCode::NOT_FOUND)?;
    host.authorize_key(&headers, key)?;
    let permit = host
        .feed
        .clone()
        .try_acquire_owned()
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
    Ok(ws
        .max_message_size(32)
        .max_frame_size(32)
        .on_upgrade(move |mut socket| async move {
            let _permit = permit;
            while let Ok(Some(Ok(Message::Text(req)))) =
                timeout(Duration::from_secs(2), socket.recv()).await
            {
                if req.as_str() != "positions" {
                    break;
                }
                let snapshot = {
                    let field = host.field();
                    if !field.active() {
                        break;
                    }
                    Sample {
                        realm: field.realm.clone(),
                        actors: field.roster(),
                    }
                };
                let Ok(json) = serde_json::to_string(&snapshot) else {
                    break;
                };
                if send(&mut socket, Message::Text(json.into())).await.is_err() {
                    break;
                }
                sleep(Duration::from_millis(90)).await;
            }
        }))
}

// Start the freshness window before sending. One outstanding pull prevents
// an old buffered sample from appearing current after the network stalls.
async fn read(host: &Host, port: u16, key: &str) -> Result<()> {
    let mut request = format!("ws://127.0.0.1:{port}/world/v1/positions").into_client_request()?;
    request
        .headers_mut()
        .insert("authorization", format!("Bearer {key}").parse()?);
    let connect = async {
        let tcp = TcpStream::connect(("127.0.0.1", port)).await?;
        let config = WebSocketConfig::default()
            .max_message_size(Some(8192))
            .max_frame_size(Some(8192));
        let (ws, _) = client_async_with_config(request, tcp, Some(config)).await?;
        Ok::<_, anyhow::Error>(ws)
    };
    let mut ws = timeout(Duration::from_secs(2), connect).await??;
    loop {
        let start = Instant::now();
        let sample: Sample = timeout(Duration::from_millis(350), async {
            ws.send(Feed::text("positions")).await?;
            let Some(Ok(Feed::Text(text))) = ws.next().await else {
                anyhow::bail!("feed closed")
            };
            Ok::<_, anyhow::Error>(serde_json::from_str(&text)?)
        })
        .await??;
        ensure!(
            sample.actors.len() <= LIMIT
                && sample
                    .actors
                    .iter()
                    .all(|(id, p)| *id > 0 && p.x >= 0 && p.y >= 0),
            "bad roster"
        );
        let count = sample.actors.len();
        let actors = sample
            .actors
            .into_iter()
            .collect::<std::collections::BTreeMap<_, _>>();
        ensure!(count == actors.len(), "duplicate identity");
        {
            let mut field = host.field();
            ensure!(field.realm == sample.realm, "wrong realm");
            field.positions = Some((start, actors));
        }
        sleep(Duration::from_millis(100)).await;
    }
}

pub(super) async fn follow(owner: Weak<Host>, port: u16, key: String) {
    while let Some(host) = owner.upgrade() {
        let _ = read(&host, port, &key).await;
        host.field().positions = None;
        sleep(Duration::from_secs(1)).await;
    }
}
