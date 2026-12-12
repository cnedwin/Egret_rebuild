// SPDX-License-Identifier: Apache-2.0
//! Signed, short-lived port discovery for processes on this machine only.
//! Authenticate the upgraded connection too, before sending the player's ticket.
use super::*;
use axum::http::HeaderValue;
use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::{collections::BTreeMap, sync::RwLock};

const TTL: i64 = 6;
fn now() -> i64 {
    now_seconds() as i64
}

#[derive(Default)]
pub(super) struct Directory(RwLock<BTreeMap<String, (u16, i64)>>);

impl Directory {
    pub(super) fn peers(&self, app: &Gateway) -> Value {
        let entries = self.0.read().unwrap();
        Value::Array(
            entries
                .iter()
                .filter_map(|(owner, (port, expires))| {
                    let (node, _) = owner.split_once('@')?;
                    (*expires > now() && !app.peers.contains_key(node))
                        .then(|| json!({"nodeId":node,"port":port}))
                })
                .collect(),
        )
    }
}

pub(super) struct Proof<'a> {
    app: &'a Gateway,
    owner: &'a str,
    port: u16,
}

impl Proof<'_> {
    pub(super) fn check(self, key: &HeaderValue, headers: &HeaderMap) -> Result<()> {
        let expected = self
            .app
            .tag(self.owner, self.port, "handshake", key.as_bytes());
        let proof = headers
            .get("x-egs-proof")
            .context("Missing local node proof")?
            .to_str()?;
        ensure!(
            proof.len() == 64 && proof.is_ascii(),
            "Invalid local node proof"
        );
        let mut bytes = [0u8; 32];
        for (index, b) in bytes.iter_mut().enumerate() {
            *b = u8::from_str_radix(&proof[index * 2..index * 2 + 2], 16)?;
        }
        expected.verify_slice(&bytes)?;
        Ok(())
    }
}

impl Gateway {
    fn tag(&self, owner: &str, port: u16, purpose: &str, payload: &[u8]) -> Hmac<Sha256> {
        let mut mac = Hmac::<Sha256>::new_from_slice(self.secret.as_bytes()).unwrap();
        mac.update(
            format!(
                "egs-local-v1/{purpose}/{}/{owner}/{port}/",
                self.hub.settings.game
            )
            .as_bytes(),
        );
        mac.update(payload);
        mac
    }

    pub(super) fn relay_proof(&self, headers: &HeaderMap) -> Option<HeaderValue> {
        self.discovery.as_ref()?;
        if headers.get("x-egs-forwarded")? != "1" {
            return None;
        }
        let key = headers.get(header::SEC_WEBSOCKET_KEY)?;
        let owner = self.hub.database.as_ref()?.process();
        let tag = self
            .tag(owner, self.port, "handshake", key.as_bytes())
            .finalize()
            .into_bytes();
        format!("{tag:x}").parse().ok()
    }

    pub(super) fn target<'a>(&'a self, owner: &'a str) -> Option<(String, Option<Proof<'a>>)> {
        let (node, _) = owner.split_once('@')?;
        if let Some(address) = self.peers.get(node) {
            return Some((address.clone(), None));
        }
        let &(port, expires) = self.discovery.as_ref()?.0.read().unwrap().get(owner)?;
        (expires > now()).then(|| {
            (
                format!("127.0.0.1:{port}"),
                Some(Proof {
                    app: self,
                    owner,
                    port,
                }),
            )
        })
    }

    pub(super) async fn start_discovery(self: &Arc<Self>) -> Result<()> {
        let db = self
            .hub
            .database
            .as_ref()
            .context("--discover requires EGS_DATABASE_URL")?;
        db.prepare_nodes().await?;
        self.heartbeat().await?;
        let weak = Arc::downgrade(self);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(2)).await;
                let Some(app) = weak.upgrade() else { break };
                if app.heartbeat().await.is_err() {
                    eprintln!(
                        "Local discovery heartbeat failed. Cached routes expire automatically."
                    );
                }
            }
        });
        Ok(())
    }

    async fn heartbeat(&self) -> Result<()> {
        let db = self
            .hub
            .database
            .as_ref()
            .context("Missing discovery database")?;
        let expires = now() + TTL;
        let tag = self
            .tag(db.process(), self.port, "advertise", &expires.to_be_bytes())
            .finalize()
            .into_bytes();
        let peers = db
            .heartbeat(&self.hub.settings.game, self.port, expires, &tag)
            .await?;
        let mut accepted = BTreeMap::new();
        for row in peers {
            let Some((node, nonce)) = row.owner.split_once('@') else {
                continue;
            };
            if node == self.node
                || !valid_id(node)
                || nonce.len() != 32
                || !nonce.bytes().all(|b| b.is_ascii_hexdigit())
                || row.port == 0
                || row.expires <= now()
                || row.expires > expires
            {
                continue;
            }
            if self
                .tag(
                    &row.owner,
                    row.port,
                    "advertise",
                    &row.expires.to_be_bytes(),
                )
                .verify_slice(&row.tag)
                .is_ok()
            {
                accepted.insert(row.owner, (row.port, row.expires));
            }
        }
        *self.discovery.as_ref().unwrap().0.write().unwrap() = accepted;
        Ok(())
    }
}
