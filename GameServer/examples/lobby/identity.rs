// SPDX-License-Identifier: Apache-2.0
//! The application backend verifies the provider's assertion. Only the lobby
//! maps that verified identity to a player and redeems a short-lived code.
use anyhow::{Result, ensure};
use axum::http::StatusCode as Status;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap},
    env,
    sync::Arc,
};

const LIFETIME: u64 = 60;

#[derive(Deserialize, Serialize, Hash, Clone, PartialEq, Eq, Ord, PartialOrd)]
#[serde(deny_unknown_fields)]
pub struct Identity {
    provider: String,
    subject: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Link {
    provider: String,
    subject: String,
    player_id: String,
}

#[derive(Default, Clone, Serialize, Deserialize)]
pub struct Logins {
    #[serde(skip)]
    identities: Arc<BTreeMap<Identity, String>>,
    pending: HashMap<String, (String, u64)>,
    #[cfg(feature = "apple-services")]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    apple: Option<AppleChallenges>,
}

fn key(code: &str) -> String {
    format!("{:x}", Sha256::digest(code.as_bytes()))
}

impl Identity {
    pub fn new(provider: String, subject: String) -> Self {
        Self { provider, subject }
    }
}

impl Logins {
    pub fn attach(&mut self, source: &Self) {
        self.identities = source.identities.clone();
    }

    pub fn bindings(&self) -> Vec<(&Identity, &String)> {
        self.identities.iter().collect()
    }

    pub fn expire(&mut self, now: u64) {
        self.pending.retain(|_, (_, end)| now < *end);
        #[cfg(feature = "apple-services")]
        if let Some(apple) = &mut self.apple {
            apple.pending.retain(|_, flow| now < flow.expires);
        }
    }

    // Resolve the account before waiting on its local gate. Consumption and
    // rotation happen together only after the claim is checked a second time.
    pub fn peek(&self, code: &str, now: u64) -> Result<String, Status> {
        self.pending
            .get(&key(code))
            .filter(|(_, end)| now < *end)
            .map(|(id, _)| id.clone())
            .ok_or(Status::UNAUTHORIZED)
    }

    pub fn load(active: impl Fn(&str) -> bool) -> Result<Self> {
        match env::var("EGS_LOBBY_PROVIDERS") {
            Ok(text) => Self::configured(&text, active),
            Err(env::VarError::NotPresent) => Ok(Self::default()),
            Err(_) => anyhow::bail!("Invalid login configuration"),
        }
    }

    pub(crate) fn configured(text: &str, active: impl Fn(&str) -> bool) -> Result<Self> {
        let links: Vec<Link> = serde_json::from_str(text)
            .map_err(|_| anyhow::anyhow!("Invalid login configuration"))?;
        ensure!(
            (1..=512).contains(&links.len()),
            "Expected 1 to 512 login mappings"
        );
        let mut logins = Self::default();
        for Link {
            provider,
            subject,
            player_id,
        } in links
        {
            ensure!(
                (1..=32).contains(&provider.len())
                    && provider
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
                    && (1..=128).contains(&subject.len())
                    && subject.bytes().all(|b| b.is_ascii_graphic())
                    && active(&player_id)
                    && Arc::make_mut(&mut logins.identities)
                        .insert(Identity::new(provider, subject), player_id)
                        .is_none(),
                "Invalid or duplicate login mapping"
            );
        }
        Ok(logins)
    }

    pub fn issue(&mut self, identity: &Identity, now: u64) -> Result<Value, Status> {
        let player = self.identities.get(identity).ok_or(Status::NOT_FOUND)?;
        // One outstanding code per configured player, bounded by the account table.
        self.pending
            .retain(|_, (id, expiry)| now < *expiry && id != player);
        let [a, b]: [u128; 2] = rand::random();
        let code = format!("{a:032x}{b:032x}");
        let expiry = now + LIFETIME;
        self.pending.insert(key(&code), (player.clone(), expiry));
        Ok(json!({"loginCode":code,"expiresAt":expiry}))
    }

    pub fn claim(&mut self, code: &str, now: u64) -> Result<String, Status> {
        let (player, expiry) = self
            .pending
            .remove(&key(code))
            .ok_or(Status::UNAUTHORIZED)?;
        if now >= expiry {
            return Err(Status::UNAUTHORIZED);
        }
        Ok(player)
    }
}

// Only digests and revocation counters enter the shared, signed lobby snapshot.
// Taking a challenge is a single transition even across different lobby nodes.
#[cfg(feature = "apple-services")]
#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct AppleChallenge {
    pub nonce_hash: [u8; 32],
    session: Option<String>,
    expires: u64,
    epoch: u64,
}

#[cfg(feature = "apple-services")]
#[derive(Default, Clone, Serialize, Deserialize)]
struct AppleChallenges {
    pending: HashMap<String, AppleChallenge>,
    epoch: u64,
    revoked: HashMap<String, u64>,
}

#[cfg(feature = "apple-services")]
impl Logins {
    pub fn apple_start(&mut self, session: Option<&str>, now: u64) -> Result<Value, Status> {
        let flows = self.apple.get_or_insert_with(Default::default);
        if flows.pending.len() >= 256 {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        let random = || {
            let [a, b]: [u128; 2] = rand::random();
            format!("{a:032x}{b:032x}")
        };
        let state = random();
        let nonce = random();
        let expires = now + 300;
        flows.pending.insert(
            key(&state),
            AppleChallenge {
                nonce_hash: Sha256::digest(nonce.as_bytes()).into(),
                session: session.map(key),
                expires,
                epoch: flows.epoch,
            },
        );
        Ok(json!({"state":state,"nonce":nonce,"expiresAt":expires}))
    }

    pub fn apple_take(
        &mut self,
        state: &str,
        session: Option<&str>,
        now: u64,
    ) -> Result<AppleChallenge, Status> {
        let flows = self.apple.as_mut().ok_or(Status::UNAUTHORIZED)?;
        let id = key(state);
        let flow = flows.pending.get(&id).ok_or(Status::UNAUTHORIZED)?;
        if now >= flow.expires || flow.session != session.map(key) {
            return Err(Status::UNAUTHORIZED);
        }
        flows.pending.remove(&id).ok_or(Status::UNAUTHORIZED)
    }

    pub fn apple_player(
        &self,
        identity: &Identity,
        flow: &AppleChallenge,
        now: u64,
    ) -> Result<String, Status> {
        let player = self.identities.get(identity).ok_or(Status::FORBIDDEN)?;
        if now >= flow.expires
            || self
                .apple
                .as_ref()
                .and_then(|a| a.revoked.get(player))
                .is_some_and(|epoch| *epoch > flow.epoch)
        {
            return Err(Status::UNAUTHORIZED);
        }
        Ok(player.clone())
    }

    // Reject verified responses that were still in flight when access was revoked.
    // Fresh user consent may start a new login. The operator owns the static mapping.
    pub fn apple_revoke(&mut self, player: &str) {
        self.pending.retain(|_, (id, _)| id != player);
        let flows = self.apple.get_or_insert_with(Default::default);
        flows.epoch += 1;
        flows.revoked.insert(player.to_string(), flows.epoch);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn provider_subject_is_unique_and_codes_expire_at_the_deadline() {
        let row = r#"{"provider":"play","subject":"01","playerId":"a"}"#;
        let config = format!("[{row}]");
        assert!(Logins::configured(&config, |_| false).is_err());
        assert!(Logins::configured(&format!("[{row},{row}]"), |_| true).is_err());
        let mut logins = Logins::configured(&config, |id| id == "a").unwrap();
        let identity = Identity {
            provider: "play".into(),
            subject: "01".into(),
        };
        let issued = logins.issue(&identity, 100).unwrap();
        assert_eq!(issued["expiresAt"], 160);
        let code = issued["loginCode"].as_str().unwrap();
        assert_eq!(logins.claim(code, 160), Err(Status::UNAUTHORIZED));
        assert_eq!(logins.claim(code, 159), Err(Status::UNAUTHORIZED));
    }
}
