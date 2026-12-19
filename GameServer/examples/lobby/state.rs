// SPDX-License-Identifier: Apache-2.0
//! Business membership is independent of socket ownership, tickets and connections.
use crate::limits::Admission;
use crate::registry::Key;
use crate::seats::{Layout, PLAYERS};
use axum::http::StatusCode as Status;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;

type Reply = Result<Value, Status>;
const SESSION: u64 = 600;
const INVITE: u64 = 300;
const ROOM: u64 = 3600;
// Retire active capacity immediately but preserve the original recovery window.
// Keep a second hard bound even for party pairings that need no room receipt.
const HISTORY: usize = 512;
const MEMBERSHIPS: usize = 128;

#[derive(Serialize)]
pub enum Action {
    Create(Option<Layout>),
    Match(Option<Layout>),
    Join(String),
    Watch(String),
}

#[derive(Serialize, Deserialize)]
struct Room {
    created: u64,
    creator: String,
    layout: Option<Layout>,
    withdrawn: HashMap<String, String>,
    join: Option<[u8; 16]>,
    watch: [u8; 16],
    members: HashMap<String, String>,
    cancelled: bool,
    result: Option<Value>,
}

impl Room {
    fn vacancy(&self) -> Option<&'static str> {
        self.layout
            .map_or(&PLAYERS[..2], Layout::players)
            .iter()
            .copied()
            .find(|seat| !self.members.values().any(|taken| taken == seat))
    }

    fn active(&self) -> bool {
        !self.cancelled && self.result.is_none()
    }

    fn queued(&self) -> bool {
        self.join.is_none() && self.active() && self.vacancy().is_some()
    }

    fn assignment(&self) -> &'static str {
        if self.cancelled {
            "cancelled"
        } else if self.vacancy().is_none() {
            "matched"
        } else {
            "waiting"
        }
    }

    fn describe(&self, room: &str, player: &str, now: u64, key: &Key) -> Value {
        if let Some(seat) = self.withdrawn.get(player) {
            return json!({"roomId":room, "seat":seat, "status":"cancelled"});
        }
        let seat = self.members[player].as_str();
        let status = self.assignment();
        let mut reply = json!({"roomId":room, "seat":seat, "status":status});
        if let Some(layout) = self.layout {
            reply["room"] = json!(layout);
        }
        if seat == "p1" && self.active() && !self.queued() && now < self.created + INVITE {
            reply["watchCode"] = key.room(&self.watch).into();
            reply["codeExpiresAt"] = (self.created + INVITE).into();
            if self.vacancy().is_some() {
                reply["joinCode"] = json!(self.join.map(|n| key.room(&n)));
            }
        }
        reply
    }
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub enum Access {
    Primary,
    Configured,
    Device(String),
}

fn session_key(token: &str) -> String {
    format!("{:x}", Sha256::digest(token.as_bytes()))
}

#[derive(Serialize, Deserialize)]
struct Session {
    player: String,
    access: Access,
    expires: u64,
}

#[derive(Default, Serialize, Deserialize)]
pub struct Store {
    #[serde(skip)]
    pub key: Key,
    #[serde(skip)]
    pub limits: Admission,
    sessions: HashMap<String, Session>,
    rooms: HashMap<String, Room>,
    receipts: HashMap<String, (String, String)>,
    failures: HashMap<String, (u64, u8)>,
}

impl Store {
    // Validate both sides before allocation. Reuse the usual room quota and grant checks.
    pub fn pair(&mut self, a: &[String], b: &[String], now: u64) -> Result<String, Status> {
        if a.len() != b.len() || !(2..=8).contains(&a.len()) {
            return Err(Status::BAD_REQUEST);
        }
        let count = (2 * a.len()) as u8;
        let layout = Layout {
            player_count: count,
            min_players: count,
            team_count: 2,
        };
        let members: HashMap<_, _> = a
            .iter()
            .zip(b)
            .flat_map(|(odd, even)| [odd, even])
            .cloned()
            .zip(layout.players().iter().map(|s| s.to_string()))
            .collect();
        if members.len() != usize::from(count) {
            return Err(Status::CONFLICT);
        }
        if !members.keys().all(|member| self.can_join(member)) {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        let id = self.create(&a[0], true, Some(layout), now)?;
        self.rooms.get_mut(&id).expect("fresh room").members = members;
        Ok(id)
    }

    pub fn expire(&mut self, now: u64) {
        self.sessions.retain(|_, entry| now < entry.expires);
        self.failures.retain(|_, (end, _)| now < *end);
        self.rooms.retain(|_, room| {
            if room.queued() && now >= room.created + INVITE {
                room.cancelled = true;
            }
            now < room.created + ROOM
        });
        self.receipts
            .retain(|_, (_, room)| self.rooms.contains_key(room));
    }

    pub fn logout(&mut self, token: &str) {
        self.sessions.remove(&session_key(token));
    }

    pub fn revoke_sessions(&mut self, player: &str) {
        self.sessions.retain(|_, entry| entry.player != player);
    }

    pub fn login(&mut self, player: &str, access: Access, now: u64) -> Value {
        self.revoke_sessions(player);
        let token = format!("{:032x}", rand::random::<u128>());
        self.sessions.insert(
            session_key(&token),
            Session {
                player: player.into(),
                access,
                expires: now + SESSION,
            },
        );
        let rooms: Vec<_> = self
            .rooms
            .iter()
            .filter(|(_, room)| !room.cancelled && room.members.contains_key(player))
            .map(|(id, room)| room.describe(id, player, now, &self.key))
            .collect();
        json!({"session":token, "expiresAt":now+SESSION, "playerId":player, "rooms":rooms})
    }

    pub fn identity(&self, token: &str, now: u64) -> Result<(String, Access), Status> {
        self.sessions
            .get(&session_key(token))
            .filter(|s| now < s.expires)
            .map(|s| (s.player.clone(), s.access.clone()))
            .ok_or(Status::UNAUTHORIZED)
    }

    pub fn player(&self, token: &str, now: u64) -> Result<String, Status> {
        self.identity(token, now).map(|(id, _)| id)
    }

    fn code(&self) -> [u8; 16] {
        loop {
            let nonce = rand::random();
            let code = self.key.room(&nonce);
            if self.rooms.values().all(|room| {
                self.key.room(&room.watch) != code
                    && room.join.is_none_or(|n| self.key.room(&n) != code)
            }) {
                return nonce;
            }
        }
    }

    pub fn active(&self, id: &str) -> bool {
        self.rooms.get(id).is_some_and(Room::active)
    }

    // The SDK recovers at most 128 memberships on login, including results.
    pub fn can_join(&self, player: &str) -> bool {
        self.rooms
            .values()
            .filter(|r| !r.cancelled && r.members.contains_key(player))
            .count()
            < MEMBERSHIPS
    }

    pub fn can_create(&self, player: &str) -> bool {
        self.rooms.len() < self.limits.rooms + HISTORY
            && self.rooms.values().filter(|r| r.active()).count() < self.limits.rooms
            && self
                .rooms
                .values()
                .filter(|r| r.active() && r.creator == player)
                .count()
                < 16
            && self.can_join(player)
    }

    fn create(
        &mut self,
        player: &str,
        queue: bool,
        layout: Option<Layout>,
        now: u64,
    ) -> Result<String, Status> {
        if !self.can_create(player) {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        let id = format!("{:032x}", rand::random::<u128>());
        let watch = self.code();
        let join = if queue {
            None
        } else {
            let mut code = self.code();
            while self.key.room(&code) == self.key.room(&watch) {
                code = self.code();
            }
            Some(code)
        };
        self.rooms.insert(
            id.clone(),
            Room {
                created: now,
                creator: player.into(),
                layout,
                withdrawn: HashMap::new(),
                join,
                watch,
                members: HashMap::from([(player.into(), "p1".into())]),
                cancelled: false,
                result: None,
            },
        );
        Ok(id)
    }

    fn invite(
        &mut self,
        player: &str,
        code: &str,
        watch: bool,
        now: u64,
    ) -> Result<String, Status> {
        // Count misses by stable identity across logins and across both code types.
        let (_, count) = self.failures.entry(player.into()).or_insert((now + 60, 0));
        if *count >= 5 {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        for (id, room) in &mut self.rooms {
            if !room.active() || room.queued() || now >= room.created + INVITE {
                continue;
            }
            let expected = if watch {
                Some(self.key.room(&room.watch))
            } else {
                room.join.map(|nonce| self.key.room(&nonce))
            };
            if expected.as_deref() != Some(code) {
                continue;
            }
            if room.withdrawn.contains_key(player) {
                return Err(Status::FORBIDDEN);
            }
            if let Some(current) = room.members.get(player) {
                if current != "p1" && (current == "spectator") == watch {
                    return Ok(id.clone());
                }
                return Err(Status::FORBIDDEN);
            }
            let seat = if watch {
                // Reserve all player seats and four connections for transient readers.
                let players = room.layout.map_or(2, |layout| layout.players().len());
                if room
                    .members
                    .values()
                    .filter(|s| s.as_str() == "spectator")
                    .count()
                    >= 60 - players
                {
                    return Err(Status::FORBIDDEN);
                }
                "spectator"
            } else if let Some(seat) = room.vacancy().filter(|_| room.result.is_none()) {
                seat
            } else if room.layout.is_none() {
                // Preserve the original two-player invitation response.
                return Err(Status::FORBIDDEN);
            } else {
                return Err(Status::CONFLICT);
            };
            room.members.insert(player.into(), seat.into());
            return Ok(id.clone());
        }
        *count += 1;
        Err(Status::FORBIDDEN)
    }

    // The caller holds one lock through lookup, assignment and receipt. No HTTP
    // or WebSocket exchange occurs in this critical section.
    pub fn enter(&mut self, player: &str, request: String, action: Action, now: u64) -> Reply {
        if !(1..=64).contains(&request.len())
            || !request
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        {
            return Err(Status::BAD_REQUEST);
        }
        let key = self.key.receipt(player, &request);
        let fingerprint = self.key.fingerprint(&action)?;
        if let Some((previous, id)) = self.receipts.get(&key) {
            if previous != &fingerprint {
                return Err(Status::CONFLICT);
            }
            return Ok(self.rooms[id].describe(id, player, now, &self.key));
        }
        if !self.can_join(player)
            || self.receipts.len() >= self.limits.receipts
            || self
                .receipts
                .keys()
                .filter(|s| s.split_once('.').is_some_and(|(owner, _)| owner == player))
                .count()
                >= 128
        {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        let id = match &action {
            Action::Create(layout) => self.create(player, false, *layout, now)?,
            Action::Match(layout) => {
                // A withdrawn player cannot re-enter the same queue. A delayed
                // retry of their previous cancellation must not evict a new seat.
                if let Some((id, room)) = self
                    .rooms
                    .iter_mut()
                    .find(|(_, room)| room.layout == *layout && room.queued())
                {
                    if room.members.contains_key(player) || room.withdrawn.contains_key(player) {
                        return Err(Status::CONFLICT);
                    }
                    let seat = room.vacancy().ok_or(Status::CONFLICT)?;
                    room.members.insert(player.into(), seat.into());
                    id.clone()
                } else {
                    self.create(player, true, *layout, now)?
                }
            }
            Action::Join(code) => self.invite(player, code, false, now)?,
            Action::Watch(code) => self.invite(player, code, true, now)?,
        };
        let reply = self.rooms[&id].describe(&id, player, now, &self.key);
        self.receipts.insert(key, (fingerprint, id));
        Ok(reply)
    }

    pub fn cancel(&mut self, player: &str, id: &str, now: u64) -> Reply {
        let room = self.rooms.get_mut(id).ok_or(Status::FORBIDDEN)?;
        if room.withdrawn.contains_key(player) {
            return Ok(room.describe(id, player, now, &self.key));
        }
        let seat = room.members.get(player).ok_or(Status::FORBIDDEN)?.clone();
        if !room.queued() && !room.cancelled {
            return Err(if seat == "p1" {
                Status::CONFLICT
            } else {
                Status::FORBIDDEN
            });
        }
        // No grant exists while waiting. Vacancies can therefore be filled
        // without reusing an admitted ticket or renumbering other players.
        room.members.remove(player);
        room.withdrawn.insert(player.into(), seat);
        room.cancelled |= room.members.is_empty();
        Ok(room.describe(id, player, now, &self.key))
    }

    pub fn seat(&self, player: &str, id: &str) -> Result<(String, Option<Layout>), Status> {
        let room = self.rooms.get(id).ok_or(Status::FORBIDDEN)?;
        if room.withdrawn.contains_key(player) {
            return Err(Status::CONFLICT);
        }
        let seat = room.members.get(player).ok_or(Status::FORBIDDEN)?.clone();
        if room.cancelled || room.queued() {
            return Err(Status::CONFLICT);
        }
        Ok((seat, room.layout))
    }

    // A retired room remains readable by its original members. Never mint a
    // fresh grant that could reopen its ID after an in-memory gateway evicts it.
    pub fn grant(&self, player: &str, id: &str) -> Result<(String, Option<Layout>), Status> {
        let seat = self.seat(player, id)?;
        if !self.active(id) {
            return Err(Status::CONFLICT);
        }
        Ok(seat)
    }

    // Keep the old login and receipt shapes intact. Allocation is not game
    // progress: only a verified result can establish a finished match here.
    pub fn details(&self, player: &str, id: &str) -> Reply {
        let room = self.rooms.get(id).ok_or(Status::FORBIDDEN)?;
        let withdrawn = room.withdrawn.get(player);
        let seat = withdrawn
            .or_else(|| room.members.get(player))
            .ok_or(Status::FORBIDDEN)?;
        let cancelled = withdrawn.is_some() || room.cancelled;
        let phase = if cancelled {
            "cancelled"
        } else if room.result.is_some() {
            "finished"
        } else if room.queued() {
            "queued"
        } else {
            "admitted"
        };
        let mut details = json!({
            "roomId": id, "seat": seat,
            "admission": if room.join.is_some() { "invitation" } else { "queue" },
            "phase": phase,
            "status": if cancelled { "cancelled" } else { room.assignment() },
            "canRequestGrant": phase == "admitted",
            "canCancel": phase == "queued",
        });
        if withdrawn.is_none() {
            if let Some(layout) = room.layout {
                details["room"] = json!(layout);
            }
            if let Some(result) = &room.result {
                details["matchId"] = result["matchId"].clone();
            }
        }
        Ok(details)
    }

    pub fn result(&self, id: &str, match_id: &str) -> Result<Option<Value>, Status> {
        let room = self.rooms.get(id).ok_or(Status::FORBIDDEN)?;
        if let Some(value) = &room.result
            && value["matchId"] != match_id
        {
            return Err(Status::CONFLICT);
        }
        Ok(room.result.clone())
    }

    pub fn finish(&mut self, id: &str, value: Value) -> Reply {
        let room = self.rooms.get_mut(id).ok_or(Status::FORBIDDEN)?;
        if let Some(previous) = &room.result {
            if previous["matchId"] != value["matchId"] {
                return Err(Status::CONFLICT);
            }
            return Ok(previous.clone());
        }
        if value["phase"] == "finished" {
            room.result = Some(value.clone());
        }
        Ok(value)
    }
}

#[cfg(test)]
#[path = "capacity_tests.rs"]
mod capacity_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn details_respect_queue_expiry_and_preserve_legacy_summaries() {
        let mut store = Store::default();
        let waiting = store
            .enter("owner", "m".into(), Action::Match(None), 0)
            .unwrap();
        let id = waiting["roomId"].as_str().unwrap();
        assert_eq!(store.details("outsider", id), Err(Status::FORBIDDEN));
        assert_eq!(store.details("owner", id).unwrap()["phase"], "queued");
        store.expire(INVITE);
        assert_eq!(store.details("owner", id).unwrap()["phase"], "cancelled");
        store.expire(ROOM);
        assert_eq!(store.details("owner", id), Err(Status::FORBIDDEN));

        let invitation = store
            .enter("owner", "create".into(), Action::Create(None), ROOM)
            .unwrap();
        let id = invitation["roomId"].as_str().unwrap();
        let details = store.details("owner", id).unwrap();
        assert_eq!(details["phase"], "admitted");
        assert!(details.get("watchCode").is_none() && details.get("joinCode").is_none());
        store
            .finish(id, json!({"phase":"finished","matchId":"match"}))
            .unwrap();
        let legacy = store.login("owner", Access::Primary, ROOM);
        assert_eq!(legacy["rooms"][0]["status"], "waiting");
        let done = store.details("owner", id).unwrap();
        assert_eq!(done["phase"], "finished");
        assert_eq!(done["matchId"], "match");
        assert_eq!(done["canRequestGrant"], false);
    }

    #[test]
    fn withdrawn_seat_cannot_read_the_replacement_match() {
        let mut store = Store::default();
        let queue = || {
            Action::Match(Some(Layout {
                player_count: 3,
                min_players: 2,
                team_count: 0,
            }))
        };
        let matched = store.enter("first", "req".into(), queue(), 1).unwrap();
        let id = matched["roomId"].as_str().unwrap();
        store.enter("other", "req".into(), queue(), 1).unwrap();
        store.cancel("first", id, 2).unwrap();
        let replacement = store
            .enter("replacement", "req".into(), queue(), 3)
            .unwrap();
        assert_eq!(replacement["seat"], "p1");
        store.enter("last", "req".into(), queue(), 3).unwrap();
        store
            .finish(id, json!({"phase":"finished","matchId":"match"}))
            .unwrap();
        let withdrawn = store.details("first", id).unwrap();
        assert_eq!(withdrawn["phase"], "cancelled");
        assert!(withdrawn.get("matchId").is_none());
        assert_eq!(
            store.details("replacement", id).unwrap()["matchId"],
            "match"
        );
    }

    #[test]
    fn known_room_codes_do_not_spend_the_unknown_code_budget() {
        let mut store = Store::default();
        let first = store
            .enter("owner", "first".into(), Action::Create(None), 0)
            .unwrap();
        let second = store
            .enter("another", "second".into(), Action::Create(None), 0)
            .unwrap();
        let join = |room: &Value| Action::Join(room["joinCode"].as_str().unwrap().into());
        store
            .enter("friend", "join".into(), join(&first), 1)
            .unwrap();
        for _ in 0..5 {
            for who in ["owner", "late"] {
                assert_eq!(
                    store.enter(who, "full".into(), join(&first), 1),
                    Err(Status::FORBIDDEN)
                );
            }
        }
        store
            .enter("late", "join".into(), join(&second), 2)
            .unwrap();
        store
            .enter(
                "owner",
                "watch".into(),
                Action::Watch(second["watchCode"].as_str().unwrap().into()),
                2,
            )
            .unwrap();
    }
    #[test]
    fn early_spectators_leave_space_for_players_and_result_readers() {
        let mut store = Store::default();
        let room = store
            .enter(
                "owner",
                "create".into(),
                Action::Create(Some(Layout {
                    player_count: 16,
                    min_players: 2,
                    team_count: 0,
                })),
                0,
            )
            .unwrap();
        let watch = || Action::Watch(room["watchCode"].as_str().unwrap().into());
        for i in 0..44 {
            store
                .enter(&format!("viewer{i}"), "watch".into(), watch(), 1)
                .unwrap();
        }
        assert_eq!(
            store.enter("extra", "watch".into(), watch(), 1),
            Err(Status::FORBIDDEN)
        );
        for i in 1..16 {
            store
                .enter(
                    &format!("p{i}"),
                    "join".into(),
                    Action::Join(room["joinCode"].as_str().unwrap().into()),
                    2,
                )
                .unwrap();
        }
    }
    #[test]
    fn expire_sessions_codes_queue_and_receipts_and_preserve_identity_limits() {
        let mut store = Store::default();
        let login = store.login("b", Access::Primary, 0);
        let old = login["session"].as_str().unwrap();
        store
            .enter("d", "queue".into(), Action::Match(None), 0)
            .unwrap();
        let room = store
            .enter("a", "r".into(), Action::Create(None), 0)
            .unwrap();
        let code = room["joinCode"].as_str().unwrap();
        for _ in 0..5 {
            assert_eq!(
                store.enter("b", "id".into(), Action::Join("wrong".into()), 1),
                Err(Status::FORBIDDEN)
            );
        }
        let fresh = store.login("b", Access::Configured, 2);
        let token = fresh["session"].as_str().unwrap();
        assert_eq!(store.player(old, 2), Err(Status::UNAUTHORIZED));
        assert_eq!(
            store.enter("b", "id".into(), Action::Join(code.into()), 2),
            Err(Status::TOO_MANY_REQUESTS)
        );
        store.expire(61);
        assert!(
            store
                .enter("b", "id".into(), Action::Join(code.into()), 61)
                .is_ok()
        );
        store.expire(INVITE);
        let watch = Action::Watch(room["watchCode"].as_str().unwrap().into());
        assert_eq!(
            store.enter("c", "id".into(), watch, INVITE),
            Err(Status::FORBIDDEN)
        );
        assert_eq!(
            store
                .enter("d", "queue".into(), Action::Match(None), INVITE)
                .unwrap()["status"],
            "cancelled"
        );
        assert_eq!(store.player(token, SESSION + 2), Err(Status::UNAUTHORIZED));
        store.expire(ROOM);
        assert!(store.rooms.is_empty() && store.receipts.is_empty());
    }
}
