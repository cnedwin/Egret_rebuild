// SPDX-License-Identifier: Apache-2.0
//! Business membership is independent of socket ownership, tickets and connections.
use crate::seats::{Layout, PLAYERS};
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
    Create(Option<Layout>),
    Match(Option<Layout>),
    Join(String),
    Watch(String),
}

struct Room {
    created: u64,
    creator: String,
    layout: Option<Layout>,
    withdrawn: HashMap<String, &'static str>,
    join: Option<String>,
    watch: String,
    members: HashMap<String, &'static str>,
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

    fn queued(&self) -> bool {
        self.join.is_none() && !self.cancelled && self.vacancy().is_some()
    }

    fn describe(&self, room: &str, player: &str, now: u64) -> Value {
        if let Some(seat) = self.withdrawn.get(player) {
            return json!({"roomId":room, "seat":seat, "status":"cancelled"});
        }
        let seat = self.members[player];
        let status = if self.cancelled {
            "cancelled"
        } else if self.vacancy().is_none() {
            "matched"
        } else {
            "waiting"
        };
        let mut reply = json!({"roomId":room, "seat":seat, "status":status});
        if let Some(layout) = self.layout {
            reply["room"] = json!(layout);
        }
        if seat == "p1" && !self.cancelled && !self.queued() && now < self.created + INVITE {
            reply["watchCode"] = self.watch.clone().into();
            reply["codeExpiresAt"] = (self.created + INVITE).into();
            if self.vacancy().is_some() && self.result.is_none() {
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
            .zip(layout.players().iter().copied())
            .collect();
        if members.len() != usize::from(count) {
            return Err(Status::CONFLICT);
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

    pub fn can_create(&self, player: &str) -> bool {
        self.rooms.len() < 128 && self.rooms.values().filter(|r| r.creator == player).count() < 16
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
            while code == watch {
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
            let expected = if watch {
                Some(room.watch.as_str())
            } else {
                room.join.as_deref()
            };
            if expected != Some(code) {
                continue;
            }
            if room.withdrawn.contains_key(player) {
                break;
            }
            if let Some(&current) = room.members.get(player) {
                if current != "p1" && (current == "spectator") == watch {
                    return Ok(id.clone());
                }
                break;
            }
            let seat = if watch {
                if room.members.len() >= 60 {
                    break;
                }
                "spectator"
            } else if let Some(seat) = room.vacancy().filter(|_| room.result.is_none()) {
                seat
            } else if room.layout.is_none() {
                // Preserve the original two-player invitation response.
                break;
            } else {
                return Err(Status::CONFLICT);
            };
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
                    room.members.insert(player.into(), seat);
                    id.clone()
                } else {
                    self.create(player, true, *layout, now)?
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
        let room = self.rooms.get_mut(id).ok_or(Status::FORBIDDEN)?;
        if room.withdrawn.contains_key(player) {
            return Ok(room.describe(id, player, now));
        }
        let seat = *room.members.get(player).ok_or(Status::FORBIDDEN)?;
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
        Ok(room.describe(id, player, now))
    }

    pub fn seat(&self, player: &str, id: &str) -> Result<(&'static str, Option<Layout>), Status> {
        let room = self.rooms.get(id).ok_or(Status::FORBIDDEN)?;
        if room.withdrawn.contains_key(player) {
            return Err(Status::CONFLICT);
        }
        let seat = *room.members.get(player).ok_or(Status::FORBIDDEN)?;
        if room.cancelled || room.queued() {
            return Err(Status::CONFLICT);
        }
        Ok((seat, room.layout))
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
