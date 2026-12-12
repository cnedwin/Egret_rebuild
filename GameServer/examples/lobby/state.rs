// SPDX-License-Identifier: Apache-2.0
//! Business membership is independent of socket ownership, tickets and connections.
use axum::http::StatusCode as Status;
use serde_json::{Value, json};
use std::{collections::HashMap, sync::Arc};
use tokio::sync::Mutex;

type Reply = Result<Value, Status>;
const SESSION: u64 = 600;
const INVITE: u64 = 300;
const ROOM: u64 = 3600;

#[derive(PartialEq)]
pub enum Action {
    Create,
    Match,
    Join(String),
    Watch(String),
}

struct Room {
    created: u64,
    join: Option<String>,
    watch: String,
    members: HashMap<String, &'static str>,
    cancelled: bool,
    result: Option<Value>,
}

impl Room {
    fn paired(&self) -> bool {
        self.members.values().any(|&seat| seat == "p2")
    }

    fn queued(&self) -> bool {
        self.join.is_none() && !self.cancelled && !self.paired()
    }

    fn describe(&self, room: &str, player: &str, now: u64) -> Value {
        let seat = self.members[player];
        let status = if self.cancelled {
            "cancelled"
        } else if self.paired() {
            "matched"
        } else {
            "waiting"
        };
        let mut reply = json!({"roomId":room, "seat":seat, "status":status});
        if seat == "p1" && !self.cancelled && !self.queued() && now < self.created + INVITE {
            reply["watchCode"] = self.watch.clone().into();
            reply["codeExpiresAt"] = (self.created + INVITE).into();
            if !self.paired() {
                reply["joinCode"] = json!(self.join);
            }
        }
        reply
    }
}

#[derive(Clone, PartialEq)]
pub enum Access {
    Primary,
    Configured,
    Device(String),
}

struct Session {
    player: String,
    access: Access,
    expires: u64,
}

#[derive(Default)]
pub struct Store {
    accounts: HashMap<String, Arc<Mutex<()>>>,
    sessions: HashMap<String, Session>,
    rooms: HashMap<String, Room>,
    receipts: HashMap<(String, String), (Action, String)>,
    failures: HashMap<String, (u64, u8)>,
}

impl Store {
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

    // Only configured, verified players can reserve a gate. The account table is bounded.
    pub fn gate(&mut self, player: &str) -> Arc<Mutex<()>> {
        self.accounts.entry(player.into()).or_default().clone()
    }

    pub fn logout(&mut self, token: &str) {
        self.sessions.remove(token);
    }

    pub fn login(&mut self, player: &str, access: Access, now: u64) -> Value {
        self.sessions.retain(|_, entry| entry.player != player);
        let token = format!("{:032x}", rand::random::<u128>());
        self.sessions.insert(
            token.clone(),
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
            .map(|(id, room)| room.describe(id, player, now))
            .collect();
        json!({"session":token, "expiresAt":now+SESSION, "playerId":player, "rooms":rooms})
    }

    pub fn identity(&self, token: &str, now: u64) -> Result<(String, Access), Status> {
        self.sessions
            .get(token)
            .filter(|s| now < s.expires)
            .map(|s| (s.player.clone(), s.access.clone()))
            .ok_or(Status::UNAUTHORIZED)
    }

    pub fn player(&self, token: &str, now: u64) -> Result<String, Status> {
        self.identity(token, now).map(|(id, _)| id)
    }

    fn code(&self) -> String {
        loop {
            let code = format!("{:010X}", rand::random::<u64>() >> 24);
            if self
                .rooms
                .values()
                .all(|room| room.watch != code && room.join.as_ref() != Some(&code))
            {
                return code;
            }
        }
    }

    fn create(&mut self, player: &str, queue: bool, now: u64) -> Result<String, Status> {
        if self.rooms.len() >= 128
            || self
                .rooms
                .values()
                .filter(|r| r.members.get(player) == Some(&"p1"))
                .count()
                >= 16
        {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        let id = format!("{:032x}", rand::random::<u128>());
        let watch = self.code();
        let join = if queue {
            None
        } else {
            let mut code = self.code();
            while code == watch {
                code = self.code();
            }
            Some(code)
        };
        self.rooms.insert(
            id.clone(),
            Room {
                created: now,
                join,
                watch,
                members: HashMap::from([(player.into(), "p1")]),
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
            if room.cancelled || room.queued() || now >= room.created + INVITE {
                continue;
            }
            let seat = if watch { "spectator" } else { "p2" };
            let expected = if watch {
                Some(room.watch.as_str())
            } else {
                room.join.as_deref()
            };
            if expected != Some(code) {
                continue;
            }
            if let Some(&current) = room.members.get(player) {
                if current == seat {
                    return Ok(id.clone());
                }
                break;
            }
            if (!watch && room.paired()) || (watch && room.members.len() >= 60) {
                break;
            }
            room.members.insert(player.into(), seat);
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
        let key = (player.to_owned(), request);
        if let Some((previous, id)) = self.receipts.get(&key) {
            if previous != &action {
                return Err(Status::CONFLICT);
            }
            return Ok(self.rooms[id].describe(id, player, now));
        }
        if self.receipts.len() >= 4096
            || self.receipts.keys().filter(|(id, _)| id == player).count() >= 128
        {
            return Err(Status::TOO_MANY_REQUESTS);
        }
        let id = match &action {
            Action::Create => self.create(player, false, now)?,
            Action::Match => {
                // There is at most one waiting room per lobby. A second caller
                // must be another identity and commits p2 before releasing the lock.
                if let Some((id, room)) = self.rooms.iter_mut().find(|(_, room)| room.queued()) {
                    if room.members.contains_key(player) {
                        return Err(Status::CONFLICT);
                    }
                    room.members.insert(player.into(), "p2");
                    id.clone()
                } else {
                    self.create(player, true, now)?
                }
            }
            Action::Join(code) => self.invite(player, code, false, now)?,
            Action::Watch(code) => self.invite(player, code, true, now)?,
        };
        let reply = self.rooms[&id].describe(&id, player, now);
        self.receipts.insert(key, (action, id));
        Ok(reply)
    }

    pub fn cancel(&mut self, player: &str, id: &str, now: u64) -> Reply {
        let room = self
            .rooms
            .get_mut(id)
            .filter(|r| r.members.get(player) == Some(&"p1"))
            .ok_or(Status::FORBIDDEN)?;
        if !room.queued() && !room.cancelled {
            return Err(Status::CONFLICT);
        }
        room.cancelled = true;
        Ok(room.describe(id, player, now))
    }

    pub fn seat(&self, player: &str, id: &str) -> Result<&'static str, Status> {
        let room = self.rooms.get(id).ok_or(Status::FORBIDDEN)?;
        let seat = *room.members.get(player).ok_or(Status::FORBIDDEN)?;
        if room.cancelled || room.queued() {
            return Err(Status::CONFLICT);
        }
        Ok(seat)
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
mod tests {
    use super::*;

    #[test]
    fn expire_sessions_codes_queue_and_receipts_and_preserve_identity_limits() {
        let mut store = Store::default();
        let login = store.login("b", Access::Primary, 0);
        let old = login["session"].as_str().unwrap();
        store.enter("d", "queue".into(), Action::Match, 0).unwrap();
        let room = store.enter("a", "r".into(), Action::Create, 0).unwrap();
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
                .enter("d", "queue".into(), Action::Match, INVITE)
                .unwrap()["status"],
            "cancelled"
        );
        assert_eq!(store.player(token, SESSION + 2), Err(Status::UNAUTHORIZED));
        store.expire(ROOM);
        assert!(store.rooms.is_empty() && store.receipts.is_empty());
    }
}
