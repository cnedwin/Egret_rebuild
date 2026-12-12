// SPDX-License-Identifier: Apache-2.0
//! Whole-party matching behind the lobby's authenticated session.
use crate::registry::Key;
use crate::{
    seats::{Layout, provided},
    state::Store,
};
use axum::http::StatusCode as Status;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::collections::HashMap;

pub(crate) use crate::services::PARTY as ACTIONS;
const LIFETIME: u64 = 300;
type Reply = Result<Value, Status>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Lookup {
    #[serde(default, deserialize_with = "provided")]
    party_id: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    request_id: String,
    #[serde(default, deserialize_with = "provided")]
    party_id: Option<String>,
    #[serde(default, deserialize_with = "provided")]
    code: Option<String>,
    #[serde(default, deserialize_with = "provided")]
    region: Option<String>,
    #[serde(default, deserialize_with = "provided")]
    mode: Option<String>,
}

fn read<T: DeserializeOwned>(body: &[u8]) -> Result<T, Status> {
    if body.len() > 512 || body.iter().find(|b| !b.is_ascii_whitespace()) != Some(&b'{') {
        return Err(Status::BAD_REQUEST);
    }
    serde_json::from_slice(body).map_err(|_| Status::BAD_REQUEST)
}

fn token(value: &str, max: usize) -> bool {
    (1..=max).contains(&value.len())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

impl Request {
    fn validate(&self, action: &str) -> Result<(), Status> {
        if !token(&self.request_id, 64)
            || self.party_id.is_none() != matches!(action, "createParty" | "joinParty")
            || self.code.is_some() != (action == "joinParty")
            || self
                .party_id
                .as_ref()
                .is_some_and(|id| id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()))
            || self.code.as_ref().is_some_and(|code| {
                code.len() != 16 || !code.bytes().all(|b| b.is_ascii_hexdigit())
            })
            || [&self.region, &self.mode]
                .into_iter()
                .flatten()
                .any(|key| action != "matchParty" || !token(key, 32))
        {
            return Err(Status::BAD_REQUEST);
        }
        Ok(())
    }
}

#[derive(PartialEq, Serialize, Deserialize)]
struct Pool {
    region: Option<String>,
    mode: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct Party {
    members: Vec<String>,
    code: [u8; 16],
    pool: Option<Pool>,
    room: Option<String>,
    matched_order: u64,
    expires: u64,
}

impl Party {
    fn includes(&self, player: &str) -> bool {
        self.members.iter().any(|id| id == player)
    }

    fn describe(&self, store: &Store, id: &str, player: &str, key: &Key) -> Reply {
        let leader = self.members[0] == player;
        let mut result = json!({"partyId":id, "leader":leader, "size":self.members.len(), "expiresAt":self.expires});
        if let Some(room) = &self.room {
            let (seat, layout) = store.seat(player, room)?;
            result["status"] = "matched".into();
            result["roomId"] = json!(room);
            result["room"] = json!(layout);
            result["seat"] = seat.into();
        } else if let Some(pool) = &self.pool {
            result["status"] = "queued".into();
            if let Some(region) = &pool.region {
                result["region"] = json!(region);
            }
            if let Some(mode) = &pool.mode {
                result["mode"] = json!(mode);
            }
        } else {
            result["status"] = "forming".into();
            if leader {
                result["code"] = json!(key.party(&self.code));
            }
        }
        Ok(result)
    }
}

#[derive(Serialize, Deserialize)]
struct Receipt {
    expires: u64,
    fingerprint: String,
    party: String,
}

#[derive(Default, Serialize, Deserialize)]
pub struct Parties {
    #[serde(skip)]
    pub key: Key,
    host: Option<Layout>,
    matches: u64,
    parties: HashMap<String, Party>,
    receipts: HashMap<String, Receipt>,
    failures: HashMap<String, (u64, u8)>,
}

impl Parties {
    pub fn new(host: Option<Layout>) -> Self {
        Self {
            host,
            ..Self::default()
        }
    }

    fn code(&self) -> [u8; 16] {
        loop {
            let nonce = rand::random();
            let code = self.key.party(&nonce);
            if self
                .parties
                .values()
                .all(|p| self.key.party(&p.code) != code)
            {
                return nonce;
            }
        }
    }

    pub fn expire(&mut self, now: u64) {
        self.parties.retain(|_, p| now < p.expires);
        self.receipts.retain(|_, r| now < r.expires);
        self.failures.retain(|_, (end, _)| now < *end);
    }

    fn current(&self, player: &str) -> Option<(&String, &Party)> {
        self.parties
            .iter()
            .filter(|(_, p)| p.includes(player))
            .max_by_key(|(_, p)| (p.room.is_none(), p.matched_order))
    }

    // Store and party state share one synchronous critical section. No grants
    // exist until a complete roster has been assigned in the room store.
    pub fn handle(
        &mut self,
        store: &mut Store,
        player: &str,
        action: &str,
        body: &[u8],
        now: u64,
    ) -> Reply {
        let host = self
            .host
            .filter(|h| h.player_count >= 4)
            .ok_or(Status::NOT_FOUND)?;
        if !ACTIONS.contains(&action) {
            return Err(Status::NOT_FOUND);
        }
        self.expire(now);

        if action == "partyStatus" {
            let request: Lookup = read(body)?;
            if let Some(id) = request.party_id {
                let party = self
                    .parties
                    .get(&id)
                    .filter(|p| p.includes(player))
                    .ok_or(Status::FORBIDDEN)?;
                return party.describe(store, &id, player, &self.key);
            }
            return match self.current(player) {
                Some((id, party)) => party.describe(store, id, player, &self.key),
                None => Ok(json!({"status":"idle"})),
            };
        }

        let req: Request = read(body)?;
        req.validate(action)?;
        let key = self.key.receipt(player, &req.request_id);
        let fingerprint = self.key.fingerprint(&(action, &req))?;
        if let Some(previous) = self.receipts.get(&key) {
            if previous.fingerprint != fingerprint {
                return Err(Status::CONFLICT);
            }
            return self.reply(store, player, action, &previous.party);
        }
        if self.receipts.len() >= 4096
            || self
                .receipts
                .keys()
                .filter(|s| s.split_once('.').is_some_and(|(owner, _)| owner == player))
                .count()
                >= 128
        {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        let id = if let Some(id) = &req.party_id {
            self.update(store, player, action, &req, id, now)?;
            id.clone()
        } else {
            self.enter(
                store,
                player,
                req.code.as_deref(),
                usize::from(host.player_count / 2),
                now,
            )?
        };
        let response = self.reply(store, player, action, &id)?;
        self.receipts.insert(
            key,
            Receipt {
                expires: now + 3600,
                fingerprint,
                party: id,
            },
        );
        Ok(response)
    }

    fn reply(&self, store: &Store, player: &str, action: &str, id: &str) -> Reply {
        if action == "disbandParty" {
            return Ok(json!({"partyId":id,"status":"disbanded"}));
        }
        if action == "leaveParty" {
            return Ok(json!({"partyId":id,"status":"left"}));
        }
        // A late retry can neither recover a departed member's access nor
        // reproduce an invitation invalidated by roster changes.
        if let Some(party) = self.parties.get(id).filter(|p| p.includes(player)) {
            return party.describe(store, id, player, &self.key);
        }
        Ok(json!({"partyId":id,"status":"closed"}))
    }

    fn enter(
        &mut self,
        store: &Store,
        player: &str,
        code: Option<&str>,
        capacity: usize,
        now: u64,
    ) -> Result<String, Status> {
        if self.current(player).is_some_and(|(_, p)| p.room.is_none()) {
            return Err(Status::CONFLICT);
        }
        if let Some(code) = code {
            // The authenticated account set bounds the miss counters.
            let (_, misses) = self.failures.entry(player.into()).or_insert((now + 60, 0));
            if *misses >= 5 {
                return Err(Status::TOO_MANY_REQUESTS);
            }
            for (id, p) in &mut self.parties {
                if self.key.party(&p.code) == code
                    && p.pool.is_none()
                    && p.room.is_none()
                    && p.members.len() < capacity
                {
                    p.members.push(player.into());
                    return Ok(id.clone());
                }
            }
            *misses += 1;
            return Err(Status::FORBIDDEN);
        }
        // Keep matched party IDs for status and retry, outside the active
        // quota once the lobby has verified their room's final result.
        if self.parties.len() >= store.limits.parties + 512
            || self
                .parties
                .values()
                .filter(|p| p.room.as_ref().is_none_or(|id| store.active(id)))
                .count()
                >= store.limits.parties
        {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        let id = format!("{:032x}", rand::random::<u128>());
        self.parties.insert(
            id.clone(),
            Party {
                members: vec![player.into()],
                code: self.code(),
                pool: None,
                room: None,
                matched_order: 0,
                expires: now + LIFETIME,
            },
        );
        Ok(id)
    }

    fn update(
        &mut self,
        store: &mut Store,
        player: &str,
        action: &str,
        req: &Request,
        id: &str,
        now: u64,
    ) -> Result<(), Status> {
        let party = self
            .parties
            .get(id)
            .filter(|p| p.includes(player))
            .ok_or(Status::FORBIDDEN)?;
        let leader = party.members[0] == player;
        let leader_only = action != "leaveParty";
        if leader != leader_only {
            return Err(Status::FORBIDDEN);
        }
        if party.room.is_some() {
            return Err(Status::CONFLICT);
        }
        match action {
            "disbandParty" => {
                self.parties.remove(id);
            }
            "leaveParty" | "cancelParty" => {
                if action == "cancelParty" && party.pool.is_none() {
                    return Err(Status::CONFLICT);
                }
                let code = self.code();
                let p = self.parties.get_mut(id).expect("checked party");
                if action == "leaveParty" {
                    p.members.retain(|m| m != player);
                }
                p.pool = None;
                p.code = code;
            }
            "matchParty" => {
                if party.pool.is_some() || party.members.len() < 2 {
                    return Err(Status::CONFLICT);
                }
                if !store.can_create(player) {
                    return Err(Status::TOO_MANY_REQUESTS);
                }
                let pool = Pool {
                    region: req.region.clone(),
                    mode: req.mode.clone(),
                };
                if let Some((other, waiting)) = self.parties.iter().find(|(_, p)| {
                    p.pool.as_ref() == Some(&pool) && p.members.len() == party.members.len()
                }) {
                    // The waiting captain may have used the last room slot
                    // after queuing. Release that team and keep the pool moving.
                    if !store.can_create(&waiting.members[0])
                        || !waiting.members.iter().all(|member| store.can_join(member))
                    {
                        let first = other.clone();
                        let code = self.code();
                        let stale = self.parties.get_mut(&first).expect("waiting party");
                        stale.pool = None;
                        stale.code = code;
                        self.parties.get_mut(id).expect("current party").pool = Some(pool);
                        return Ok(());
                    }
                    let room = store.pair(&waiting.members, &party.members, now)?;
                    let first = other.clone();
                    // Distinguish two successful pairings during the same second.
                    self.matches += 1;
                    for key in [first.as_str(), id] {
                        let p = self.parties.get_mut(key).expect("matched party");
                        p.pool = None;
                        p.room = Some(room.clone());
                        p.matched_order = self.matches;
                        p.expires = now + LIFETIME;
                    }
                } else {
                    self.parties.get_mut(id).expect("checked party").pool = Some(pool);
                }
            }
            _ => return Err(Status::BAD_REQUEST),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parties() -> Parties {
        Parties::new(Some(Layout {
            player_count: 16,
            min_players: 16,
            team_count: 0,
        }))
    }

    #[test]
    fn an_expired_queue_cannot_replay_or_recover_an_invitation() {
        let mut parties = parties();
        let mut store = Store::default();
        let create = br#"{"requestId":"create"}"#;
        assert_eq!(
            Parties::default().handle(&mut store, "a", "createParty", create, 0),
            Err(Status::NOT_FOUND)
        );
        let created = parties
            .handle(&mut store, "a", "createParty", create, 0)
            .unwrap();
        let join = json!({"requestId":"join","code":created["code"]}).to_string();
        let wrong = br#"{"requestId":"join","code":"abcdefabcdefabcd"}"#;
        for _ in 0..5 {
            assert_eq!(
                parties.handle(&mut store, "b", "joinParty", wrong, 0),
                Err(Status::FORBIDDEN)
            );
        }
        assert_eq!(
            parties.handle(&mut store, "b", "joinParty", join.as_bytes(), 59),
            Err(Status::TOO_MANY_REQUESTS)
        );
        parties
            .handle(&mut store, "b", "joinParty", join.as_bytes(), 60)
            .unwrap();
        let queue = json!({"requestId":"match","partyId":created["partyId"]}).to_string();
        parties
            .handle(&mut store, "a", "matchParty", queue.as_bytes(), 299)
            .unwrap();
        let expired = parties
            .handle(&mut store, "a", "matchParty", queue.as_bytes(), 300)
            .unwrap();
        assert_eq!(expired["status"], "closed");
        assert_eq!(
            parties.handle(&mut store, "c", "joinParty", join.as_bytes(), 300),
            Err(Status::FORBIDDEN)
        );
        assert!(parties.parties.is_empty());
        parties
            .handle(&mut store, "a", "partyStatus", b"{}", 3900)
            .unwrap();
        assert!(parties.receipts.is_empty() && parties.failures.is_empty());
    }

    #[test]
    fn identical_retries_still_work_at_the_per_account_limit() {
        let mut store = Store::default();
        let mut parties = parties();
        for i in 0..64 {
            let create = json!({"requestId":format!("c{i}")}).to_string();
            let created = parties
                .handle(&mut store, "a", "createParty", create.as_bytes(), 0)
                .unwrap();
            let end = json!({"requestId":format!("d{i}"),"partyId":created["partyId"]}).to_string();
            for _ in 0..2 {
                parties
                    .handle(&mut store, "a", "disbandParty", end.as_bytes(), 0)
                    .unwrap();
            }
        }
        assert_eq!(
            parties.handle(
                &mut store,
                "a",
                "createParty",
                br#"{"requestId":"overflow"}"#,
                1
            ),
            Err(Status::TOO_MANY_REQUESTS)
        );
        assert_eq!(parties.receipts.len(), 128);
        assert!(parties.parties.is_empty());
    }
}
