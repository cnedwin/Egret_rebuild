// SPDX-License-Identifier: Apache-2.0
//! Only this server-side port knows the administrator key.
use crate::seats::Layout;
use anyhow::{Context, Result, ensure};
use futures_util::{SinkExt, StreamExt};
use reqwest::{Client, redirect::Policy};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    net::SocketAddr,
    sync::{Arc, Weak},
    time::Duration,
};
use tokio::net::TcpStream;
use tokio::sync::{Mutex, OnceCell};
use tokio_tungstenite::{client_async, tungstenite::Message};

// The lobby admits at most 16 in-flight gateway calls. Only overlapping
// readers of the same match share I/O. Authorization stays per request.
struct Read {
    id: String,
    match_id: String,
    room: Option<Layout>,
    view: OnceCell<Option<Value>>,
}

pub struct Egs {
    reads: Mutex<Vec<Weak<Read>>>,
    address: SocketAddr,
    bound_game: Option<String>,
    admin: String,
    http: Client,
    host: Option<(&'static str, Layout)>,
    full_round_limit: Option<u64>,
    pub fixed_roster: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Grant {
    room_id: String,
    game: String,
    seat: String,
    grant: String,
    expires_at: u64,
}

impl Egs {
    // Compare fixed-size tags. The shared key never enters the SDK or a response.
    pub fn is_admin(&self, actual: &str) -> bool {
        use hmac::{Hmac, Mac};
        use sha2::Sha256;
        let tag = |value: &str| {
            let mut mac = Hmac::<Sha256>::new_from_slice(self.admin.as_bytes()).unwrap();
            mac.update(b"egs-lobby-admin-v1/");
            mac.update(value.as_bytes());
            mac
        };
        tag(&self.admin)
            .verify_slice(&tag(actual).finalize().into_bytes())
            .is_ok()
    }

    pub fn new(port: u16, admin: String) -> Result<Self> {
        ensure!(
            port != 0 && admin.len() >= 32 && admin.bytes().all(|b| b.is_ascii_graphic()),
            "Invalid EGS configuration"
        );
        Ok(Self {
            reads: Mutex::default(),
            address: SocketAddr::from(([127, 0, 0, 1], port)),
            admin,
            host: None,
            full_round_limit: None,
            fixed_roster: false,
            bound_game: None,
            http: Client::builder()
                .no_proxy()
                .redirect(Policy::none())
                .timeout(Duration::from_secs(3))
                .build()?,
        })
    }

    pub async fn health(&self) -> Result<Value> {
        let response = self
            .http
            .get(format!("http://{}/healthz", self.address))
            .send()
            .await?;
        ensure!(
            response.status() == 200 && response.content_length().is_some_and(|n| n <= 4096),
            "EGS health unavailable"
        );
        let health: Value = response.json().await?;
        ensure!(
            health["version"] == 1 && health["game"].as_str().is_some_and(|name| !name.is_empty()),
            "Invalid EGS health"
        );
        Ok(health)
    }

    // Local, fixed-size lobbies can still start before their gateway.
    // Bind dynamic grants to the game and capacity verified together here.
    pub async fn verify_layout(&mut self, expected: u8) -> Result<Value> {
        let health = self.health().await?;
        let layout: Layout = serde_json::from_value(health["room"].clone())?;
        let game = match health["game"].as_str() {
            Some("quest") if layout.team_count == 0 => "quest",
            Some("buzzer") => "buzzer",
            _ => anyhow::bail!("Unsupported multiplayer game or team settings"),
        };
        ensure!(
            layout.validate()?.player_count == expected,
            "Lobby and host room settings disagree"
        );
        self.full_round_limit = if let Some(value) = health.get("fullRoundLimit") {
            ensure!(game == "quest", "Invalid EGS health");
            let turns = value.as_u64().context("Invalid EGS health")?;
            Some(crate::seats::full_round_limit(expected, Some(turns))?)
        } else {
            None
        };
        self.fixed_roster = health["fixedRoster"] == true;
        self.host = Some((game, layout));
        Ok(health)
    }

    pub fn layout(&self) -> Option<Layout> {
        self.host.map(|(_, layout)| layout)
    }

    pub fn full_round_limit(&self) -> Option<u64> {
        self.full_round_limit
    }

    pub fn bind_game(&mut self, game: &str) {
        self.bound_game = Some(game.to_owned());
    }
    pub fn is_quest(&self) -> bool {
        matches!(self.host, Some(("quest", _)))
    }

    fn valid_winner(room: Option<Layout>, winner: &str) -> bool {
        match room {
            Some(layout) if layout.team_count == 2 => matches!(winner, "teamA" | "teamB"),
            Some(layout) => layout.players().contains(&winner),
            None => matches!(winner, "p1" | "p2" | "p3" | "p4" | "team"),
        }
    }

    async fn login(&self, id: &str, seat: &str, room: Option<Layout>) -> Result<Grant> {
        // The gateway reserves or verifies the same immutable layout on every
        // grant, even if a spectator is the first member to request one.
        let mut scope = json!({"roomId":id,"seat":seat});
        if let Some(layout) = room {
            scope["room"] = json!(layout);
        }
        let reply = self
            .http
            .post(format!("http://{}/v1/grants", self.address))
            .bearer_auth(&self.admin)
            .json(&scope)
            .send()
            .await?;
        ensure!(
            reply.status() == 200 && reply.content_length().is_some_and(|n| n <= 4096),
            "Grant unavailable"
        );
        let grant: Grant = reply.json().await?;
        ensure!(
            grant.seat == seat
                && grant.room_id == id
                && !grant.game.is_empty()
                && self.host.is_none_or(|(game, _)| grant.game == game)
                && self
                    .bound_game
                    .as_ref()
                    .is_none_or(|game| game == &grant.game),
            "Grant scope"
        );
        Ok(grant)
    }

    pub async fn grant(&self, id: &str, seat: &str, room: Option<Layout>) -> Result<Value> {
        Ok(serde_json::to_value(self.login(id, seat, room).await?)?)
    }

    pub async fn result(&self, id: &str, match_id: &str, room: Option<Layout>) -> Result<Value> {
        let read = {
            let mut reads = self.reads.lock().await;
            reads.retain(|r| r.strong_count() != 0);
            let active = reads
                .iter()
                .filter_map(Weak::upgrade)
                .find(|r| r.id == id && r.match_id == match_id && r.room == room);
            active.unwrap_or_else(|| {
                let read = Arc::new(Read {
                    id: id.to_owned(),
                    match_id: match_id.to_owned(),
                    room,
                    view: OnceCell::new(),
                });
                reads.push(Arc::downgrade(&read));
                read
            })
        };
        // A gateway failure belongs to this batch too. Retrying in each
        // waiter would multiply load while the upstream is unavailable.
        read.view
            .get_or_init(|| async { self.read_result(id, room).await.ok() })
            .await
            .clone()
            .context("Result unavailable")
    }

    async fn read_result(&self, id: &str, room: Option<Layout>) -> Result<Value> {
        let grant = self.login(id, "spectator", room).await?;
        let response = self
            .http
            .post(format!("http://{}/v1/session", self.address))
            .bearer_auth(&grant.grant)
            .send()
            .await?;
        ensure!(
            response.status() == 200 && response.content_length().is_some_and(|n| n <= 4096),
            "Ticket unavailable"
        );
        let session: Value = response.json().await?;
        ensure!(
            session["roomId"] == id
                && session["seat"] == "spectator"
                && session["game"] == grant.game,
            "Ticket scope"
        );
        let fetch = async |kind: &str| -> Result<Value> {
            // Connect only to the configured listener, including the compatibility retry.
            let stream = TcpStream::connect(self.address).await?;
            let (mut ws, _) =
                client_async(format!("ws://{}/v1/socket", self.address), stream).await?;
            let join = json!({"version":1, "type":kind, "roomId":id,
                "game":grant.game, "ticket":session["ticket"]});
            ws.send(Message::Text(join.to_string().into())).await?;
            let frame = ws.next().await.context("No spectator view")??;
            let _ = ws.close(None).await;
            Ok(serde_json::from_str(frame.to_text()?)?)
        };
        let mut row = fetch("observe").await?;
        // Older gateways or owners reject the new frame before admission.
        if row == json!({"version":1, "type":"error", "error":"INVALID_JOIN"}) {
            row = fetch("join").await?;
        }
        let view = &row["view"];
        ensure!(
            row["version"] == 1
                && row["type"] == "view"
                && row["roomId"] == id
                && row["game"] == grant.game
                && row["seat"] == "spectator"
                && view["seat"] == "spectator"
                && view["actions"] == json!([]),
            "Unexpected projection"
        );
        let phase = view["phase"].as_str().context("No phase")?;
        let winner = &view["winner"];
        ensure!(
            match phase {
                "waiting" | "playing" => winner.is_null(),
                "finished" => winner
                    .as_str()
                    .is_some_and(|name| Self::valid_winner(room, name)),
                _ => false,
            },
            "Invalid result"
        );
        let seq = row["seq"]
            .as_str()
            .context("Missing sequence")?
            .parse::<u64>()?;
        Ok(
            json!({"roomId":id,"matchId":row["matchId"],"seq":seq.to_string(),
            "phase":phase,"winner":winner}),
        )
    }
}

#[tokio::test]
async fn concurrent_failures_share_one_grant_attempt_but_a_later_read_can_retry() {
    use axum::{Router, http::StatusCode, routing::post};
    use std::sync::atomic::{AtomicUsize, Ordering};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let egs = Egs::new(listener.local_addr().unwrap().port(), "x".repeat(32)).unwrap();
    let count = Arc::new(AtomicUsize::new(0));
    let requests = count.clone();
    let gateway = Router::new().route(
        "/v1/grants",
        post(move || async move {
            requests.fetch_add(1, Ordering::SeqCst);
            StatusCode::SERVICE_UNAVAILABLE
        }),
    );
    let service = tokio::spawn(async move { axum::serve(listener, gateway).await.unwrap() });
    let read = || egs.result("room", "match", None);
    let (a, b) = tokio::join!(read(), read());
    assert!(a.is_err() && b.is_err());
    assert_eq!(count.load(Ordering::SeqCst), 1);
    assert!(read().await.is_err());
    assert_eq!(count.load(Ordering::SeqCst), 2);
    service.abort();
    let _ = service.await;
}
