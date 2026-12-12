// SPDX-License-Identifier: Apache-2.0
//! Only this server-side port knows the administrator key.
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
    pub fn new(port: u16, admin: String) -> Result<Self> {
        ensure!(
            port != 0 && admin.len() >= 32 && admin.bytes().all(|b| b.is_ascii_graphic()),
            "Invalid EGS configuration"
        );
        Ok(Self {
            address: SocketAddr::from(([127, 0, 0, 1], port)),
            admin,
            http: Client::builder()
                .no_proxy()
                .redirect(Policy::none())
                .timeout(Duration::from_secs(3))
                .build()?,
        })
    }

    async fn login(&self, id: &str, seat: &str) -> Result<Grant> {
        let reply = self
            .http
            .post(format!("http://{}/v1/grants", self.address))
            .bearer_auth(&self.admin)
            .json(&json!({"roomId":id,"seat":seat}))
            .send()
            .await?;
        ensure!(
            reply.status() == 200 && reply.content_length().is_some_and(|n| n <= 4096),
            "Grant unavailable"
        );
        let grant: Grant = reply.json().await?;
        ensure!(
            grant.seat == seat && grant.room_id == id && !grant.game.is_empty(),
            "Grant scope"
        );
        Ok(grant)
    }

    pub async fn grant(&self, id: &str, seat: &str) -> Result<Value> {
        Ok(serde_json::to_value(self.login(id, seat).await?)?)
    }

    pub async fn result(&self, id: &str) -> Result<Value> {
        let grant = self.login(id, "spectator").await?;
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
                "finished" => matches!(winner.as_str(), Some("p1" | "p2" | "p3" | "p4" | "team")),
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
