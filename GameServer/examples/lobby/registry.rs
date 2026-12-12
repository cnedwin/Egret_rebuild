// SPDX-License-Identifier: Apache-2.0
//! One bounded admission state machine for both in-memory and shared lobbies.
use crate::{
    identity::Logins,
    parties::Parties,
    seats::Layout,
    state::{Access, Store},
};
use axum::http::StatusCode as Status;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

#[derive(Clone)]
pub struct Key([u8; 32]);

impl Default for Key {
    fn default() -> Self {
        Self(rand::random())
    }
}

impl Key {
    // Different account mappings, providers, room settings, keys and games
    // must never consume each other's sessions or resume each other's queues.
    pub fn derive(admin: &str, config: &impl Serialize) -> anyhow::Result<Self> {
        let mut h = Hmac::<Sha256>::new_from_slice(admin.as_bytes())?;
        h.update(b"egs-lobby-v1/config/");
        h.update(&serde_json::to_vec(config)?);
        Ok(Self(h.finalize().into_bytes().into()))
    }

    fn mac(&self, domain: &[u8], bytes: &[u8]) -> Hmac<Sha256> {
        let mut h = Hmac::<Sha256>::new_from_slice(&self.0).expect("SHA-256 key");
        h.update(domain);
        h.update(bytes);
        h
    }

    pub fn sign(&self, data: &[u8]) -> Vec<u8> {
        self.mac(b"snapshot/", data)
            .finalize()
            .into_bytes()
            .to_vec()
    }

    pub fn verify(&self, data: &[u8], signature: &[u8]) -> bool {
        self.mac(b"snapshot/", data).verify_slice(signature).is_ok()
    }

    // Invitations must be redisplayable to their owners after a restart.
    // Only independent random nonces go to PostgreSQL, never the codes.
    pub fn room(&self, nonce: &[u8; 16]) -> String {
        format!("{:X}", self.mac(b"room/", nonce).finalize().into_bytes())[..10].into()
    }

    pub fn party(&self, nonce: &[u8; 16]) -> String {
        format!("{:X}", self.mac(b"party/", nonce).finalize().into_bytes())[..16].into()
    }

    pub fn receipt(&self, player: &str, id: &str) -> String {
        format!(
            "{player}.{:x}",
            self.mac(b"request/", id.as_bytes()).finalize().into_bytes()
        )
    }

    pub fn fingerprint(&self, value: &impl Serialize) -> Result<String, Status> {
        let bytes = serde_json::to_vec(value).map_err(|_| Status::INTERNAL_SERVER_ERROR)?;
        Ok(format!(
            "{:x}",
            self.mac(b"receipt/", &bytes).finalize().into_bytes()
        ))
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Registry {
    pub store: Store,
    pub parties: Parties,
    pub logins: Logins,
}

impl Registry {
    pub fn new(layout: Option<Layout>, logins: Logins) -> Self {
        Self {
            store: Store::default(),
            parties: Parties::new(layout),
            logins,
        }
    }

    pub fn attach(&mut self, key: &Key, logins: &Logins) {
        self.store.key = key.clone();
        self.parties.key = key.clone();
        self.logins.attach(logins);
    }

    pub fn expire(&mut self, now: u64) {
        self.store.expire(now);
        self.logins.expire(now);
        self.parties.expire(now);
    }
}

#[derive(Clone, Copy)]
pub enum Auth<'a> {
    Public,
    Login(&'a str, &'a Access),
    Session(&'a str),
}

impl Auth<'_> {
    pub fn resolve(&self, state: &Registry, now: u64) -> Result<Option<(String, Access)>, Status> {
        match self {
            Self::Public => Ok(None),
            Self::Login(player, access) => Ok(Some((player.to_string(), (*access).clone()))),
            Self::Session(token) => state.store.identity(token, now).map(Some),
        }
    }
}
