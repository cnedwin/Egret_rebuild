// SPDX-License-Identifier: Apache-2.0
//! Snapshots contain seats, never sockets, tickets, credentials or held keys.
//! Only a committed snapshot may install arriving fighters in the simulation.
use super::*;
use anyhow::{Result, ensure};
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize, Deserialize, Clone)]
pub(in super::super) struct Seat {
    grant: Admission,
    fighter: battle::Saved,
    expires: Option<u64>,
}

#[derive(Serialize, Deserialize)]
pub(in super::super) struct Snapshot {
    version: u8,
    realm: String,
    arena: bool,
    // Pre-readiness preview snapshots must gather the roster again.
    #[serde(default)]
    started: bool,
    pub tick: u64,
    dimensions: [i32; 2],
    pub away: BTreeMap<u32, String>,
    pub current: Option<String>,
    pub seats: Vec<Seat>,
}

fn millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

impl Seat {
    pub fn fits(&self, field: &Field) -> bool {
        self.grant.valid(&field.realm, field.map)
            && self
                .fighter
                .load(field.tick, &self.grant, field.map.unwrap())
                .is_ok()
    }
    pub fn id(&self) -> u32 {
        self.grant.player
    }
    pub fn hp(&self) -> u16 {
        self.fighter.hp
    }
    pub fn in_arena(&mut self, realm: &str, key: &str) {
        self.grant.realm = realm.to_owned();
        self.grant.encounter = Some(key.to_owned());
        self.grant.broadcaster = false;
    }
    pub fn return_from(&mut self, result: &Seat) {
        // Keep the original map spawn, position and social privileges.
        self.fighter.inherit_condition(&result.fighter);
    }
}

impl Field {
    pub fn checkpoint(&self) -> Snapshot {
        let map = self.map.expect("map only");
        let now = Instant::now();
        let stamp = millis();
        Snapshot {
            version: 1,
            realm: self.realm.clone(),
            arena: self.arena,
            started: self.started,
            tick: self.tick,
            dimensions: [map.width(), map.height()],
            away: self.away.clone(),
            current: self.current.clone(),
            seats: self
                .members
                .iter()
                .map(|(id, m)| Seat {
                    grant: m.grant.clone(),
                    fighter: self.fighters[id].save(self.tick),
                    expires: m.connection.is_none().then(|| {
                        stamp + m.reserve_until.saturating_duration_since(now).as_millis() as u64
                    }),
                })
                .collect(),
        }
    }
    pub fn recover(&mut self, s: Snapshot) -> Result<()> {
        let map = self.map.expect("map only");
        ensure!(
            s.version == 1
                && s.realm == self.realm
                && s.arena == self.arena
                && s.dimensions == [map.width(), map.height()]
                && s.tick < u64::MAX / 2
                && s.seats.len() + s.away.len() <= LIMIT
                && (if s.arena {
                    s.away.is_empty() && s.current.is_some() != s.seats.is_empty()
                } else {
                    s.current.is_none()
                }),
            "Incompatible realm checkpoint"
        );
        self.tick = s.tick;
        self.away = s.away;
        self.current = s.current;
        self.started = s.started;
        self.attach(s.seats)?;
        self.expire(Instant::now());
        Ok(())
    }
    pub fn attach(&mut self, seats: Vec<Seat>) -> Result<()> {
        let now = Instant::now();
        for seat in seats {
            let id = seat.id();
            ensure!(
                seat.grant.valid(&self.realm, self.map)
                    && seat.grant.encounter == self.current
                    && !self.away.contains_key(&id)
                    && !self.members.contains_key(&id),
                "Invalid restored seat"
            );
            let fighter = seat
                .fighter
                .load(self.tick, &seat.grant, self.map.unwrap())?;
            let remaining = seat.expires.map_or(self.grace, |x| {
                self.grace
                    .min(Duration::from_millis(x.saturating_sub(millis())))
            });
            self.fighters.insert(id, fighter);
            self.members.insert(
                id,
                Member {
                    grant: seat.grant,
                    connection: None,
                    handle: String::new(),
                    next_chat: now,
                    reserve_until: now + remaining,
                    overflow: Arc::default(),
                },
            );
        }
        Ok(())
    }
    // A detached socket may still have buffered frames. Invalidate its handle
    // and all outstanding grants before the database publishes the handoff.
    pub fn detach(&mut self, ids: &[u32], key: &str) -> Option<Vec<Seat>> {
        if !self.arena
            && (!ids
                .iter()
                .all(|id| self.members.get(id).is_some_and(|m| m.connection.is_some()))
                || self.fighters.values().any(|f| f.busy(self.tick, ids)))
        {
            return None;
        }
        if !self.arena {
            let party = self.fighters[&ids[0]].party;
            if party != 0 && ids.iter().all(|id| self.fighters[id].party == party) {
                return None;
            }
        }
        let mut seats = Vec::new();
        self.tickets.retain(|_, (g, _)| !ids.contains(&g.player));
        for id in ids {
            let grant = self.members.remove(id)?.grant;
            let fighter = self.fighters.remove(id)?.save(self.tick);
            if !self.arena {
                self.away.insert(*id, key.to_owned());
            }
            seats.push(Seat {
                grant,
                fighter,
                expires: None,
            });
        }
        if self.arena {
            self.current = None;
            self.started = false;
        }
        Some(seats)
    }
    pub fn live(&self, id: u32, handle: &str) -> bool {
        self.active()
            && self
                .members
                .get(&id)
                .is_some_and(|m| m.connection.is_some() && m.handle == handle)
    }
    pub fn decided(&self) -> bool {
        let mut alive = self.fighters.values().filter(|f| f.hp != 0);
        let Some(first) = alive.next() else {
            return true;
        };
        alive.all(|other| first.party != 0 && first.party == other.party)
    }
}
