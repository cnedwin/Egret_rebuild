// SPDX-License-Identifier: Apache-2.0
//! Only this server-side port knows the administrator key.
use crate::seats::Layout;
use anyhow::{Context, Result, ensure};
use futures_util::{SinkExt, StreamExt};
use reqwest::{Client, redirect::Policy};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{net::SocketAddr, time::Duration};
use tokio::net::TcpStream;
use tokio_tungstenite::{client_async, tungstenite::Message};

pub struct Egs {
    address: SocketAddr,
    admin: String,
    http: Client,
    room: Option<Layout>,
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
            address: SocketAddr::from(([127, 0, 0, 1], port)),
            admin,
            room: None,
            http: Client::builder()
                .no_proxy()
                .redirect(Policy::none())
                .timeout(Duration::from_secs(3))
                .build()?,
        })
    }

    // The extra check is opt-in so a two-player deployment can still
    // start the lobby before its gateway. Only the configured host sets limits.
    pub async fn verify_layout(&mut self, expected: u8) -> Result<()> {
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
            health["version"] == 1 && health["game"] == "buzzer",
            "Expected a buzzer host"
        );
        let layout: Layout = serde_json::from_value(health["room"].clone())?;
        ensure!(
            layout.validate()?.player_count == expected,
            "Lobby and host room settings disagree"
        );
        self.room = Some(layout);
        Ok(())
    }

    pub fn layout(&self) -> Option<Layout> {
        self.room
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
                && (self.room.is_none() || grant.game == "buzzer"),
            "Grant scope"
        );
        Ok(grant)
    }

    pub async fn grant(&self, id: &str, seat: &str, room: Option<Layout>) -> Result<Value> {
        Ok(serde_json::to_value(self.login(id, seat, room).await?)?)
    }

    pub async fn result(&self, id: &str, room: Option<Layout>) -> Result<Value> {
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
        // Connect directly to the configured listener. No redirects or user-provided address.
        let stream = TcpStream::connect(self.address).await?;
        let (mut ws, _) = client_async(format!("ws://{}/v1/socket", self.address), stream).await?;
        let join = json!({"version":1, "type":"join", "roomId":id,
            "game":grant.game, "ticket":session["ticket"]});
        ws.send(Message::Text(join.to_string().into())).await?;
        let frame = ws.next().await.context("No spectator view")??;
        let _ = ws.close(None).await;
        let row: Value = serde_json::from_str(frame.to_text()?)?;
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
