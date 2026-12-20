// SPDX-License-Identifier: Apache-2.0
//! One authoritative map per logical realm. Spatial cells only filter delivery.
pub(super) mod checkpoint;
use super::battle::{self, Fighter, Side};
use super::{
    chat::{Admission, Audience, Policy},
    interest::Frame,
    map::Map,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::sync::mpsc;

pub(super) const LIMIT: usize = 100;
const GRACE: Duration = Duration::from_secs(30);
const MAX_INVITES: usize = 2 * LIMIT;
pub(super) type Events = mpsc::Receiver<Arc<str>>;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Command {
    Move {
        x: i8,
        y: i8,
    },
    Pursue {
        target: u32,
    },
    Attack {
        target: u32,
        side: Side,
    },
    Guard {
        side: Option<Side>,
    },
    Respawn,
    Say {
        channel: String,
        text: String,
        #[serde(default)]
        guild: Option<String>,
    },
}

struct Member {
    grant: Admission,
    connection: Option<mpsc::Sender<Arc<str>>>,
    handle: String,
    reserve_until: Instant,
    next_chat: Instant,
    overflow: Arc<AtomicBool>,
}

impl Member {
    fn send(&self, body: &Arc<str>) {
        if let Some(tx) = &self.connection {
            // Never silently drop a chat or strike while the connection looks healthy.
            if tx.try_send(body.clone()).is_err() {
                self.overflow.store(true, Ordering::Relaxed);
            }
        }
    }
}

pub(super) struct Field {
    pub realm: String,
    pub tick: u64,
    lease: Option<Instant>,
    pub map: Option<Map>,
    pub grace: Duration,
    pub auto_guard: bool,
    pub pilot: Option<super::pilot::Pilot>,
    pub arena: bool,
    pub started: bool,
    pub current: Option<String>,
    pub away: BTreeMap<u32, String>,
    pub positions: Option<(Instant, BTreeMap<u32, battle::Point>)>,
    chat: Policy,
    fighters: BTreeMap<u32, Fighter>,
    members: BTreeMap<u32, Member>,
    tickets: HashMap<String, (Admission, Instant)>,
}

fn secret() -> String {
    format!(
        "{:032x}{:032x}",
        rand::random::<u128>(),
        rand::random::<u128>()
    )
}

pub(super) struct Session {
    pub resumed: bool,
    pub id: u32,
    pub handle: String,
    pub events: Events,
    pub overflow: Arc<AtomicBool>,
}

impl Field {
    pub fn new(realm: String, map: impl Into<Option<Map>>, chat: Policy) -> Self {
        Self {
            realm,
            map: map.into(),
            grace: GRACE,
            auto_guard: false,
            pilot: None,
            arena: false,
            started: false,
            current: None,
            away: BTreeMap::new(),
            positions: None,
            chat,
            tick: 0,
            lease: None,
            fighters: BTreeMap::new(),
            members: BTreeMap::new(),
            tickets: HashMap::new(),
        }
    }
    pub fn lease_left(&self, now: Instant) -> anyhow::Result<Duration> {
        self.lease
            .and_then(|until| until.checked_duration_since(now))
            .ok_or_else(|| anyhow::anyhow!("World owner lease expired"))
    }
    pub fn active(&self) -> bool {
        self.lease.is_none_or(|until| Instant::now() < until)
    }
    pub fn renew(&mut self, until: Instant) -> anyhow::Result<()> {
        anyhow::ensure!(
            self.active() && Instant::now() < until,
            "Expired database renewal"
        );
        self.lease = Some(until);
        Ok(())
    }
    pub fn chat_for(&self, id: u32) -> Value {
        self.chat.describe(&self.members[&id].grant)
    }
    pub fn status(&self) -> Value {
        let online = self
            .members
            .values()
            .filter(|s| s.connection.is_some())
            .count();
        json!({"realm":self.realm,"online":online,"reserved":self.members.len()-online,
            "away":self.away.len(),"arena":self.arena,"started":self.started,"pilot":self.pilot.is_some(),"limit":LIMIT,"tick":self.tick,"global":self.map.is_some_and(|m|m.global),"map":self.map.map(Map::public),"graceSeconds":self.grace.as_secs(),"autoGuard":self.auto_guard,"positions": self.fresh(Instant::now()).map(|s|s.len()),"version":1})
    }
    pub fn ticket(&mut self, g: Admission, now: Instant) -> Result<String, &'static str> {
        if self.away.contains_key(&g.player)
            || g.encounter != self.current
            || (self.arena && !self.members.contains_key(&g.player))
        {
            return Err("WRONG_OWNER");
        }
        if !g.valid(&self.realm, self.map) || (self.map.is_none() && (g.mounted || g.broadcaster)) {
            return Err("INVALID_GRANT");
        }
        self.expire(now);
        if self
            .members
            .get(&g.player)
            .is_some_and(|member| member.grant.revision > g.revision)
        {
            return Err("STALE_MEMBERSHIP");
        }
        self.tickets
            .retain(|_, (p, until)| *until > now && p.player != g.player);
        if self.tickets.len() >= MAX_INVITES {
            return Err("TICKET_CAPACITY");
        }
        let key = secret();
        self.tickets
            .insert(key.clone(), (g, now + Duration::from_secs(30)));
        Ok(key)
    }
    // A revision replaces all social rights at once. A delayed message may
    // never restore a removed guild, an old party or broadcast privileges.
    pub fn membership(&mut self, mut update: Admission) -> Result<(), &'static str> {
        if self.arena
            || update.encounter.is_some()
            || !update.valid(&self.realm, self.map)
            || update.entry.is_some()
            || update.mounted
        {
            return Err("INVALID_GRANT");
        }
        let id = update.player;
        let member = self.members.get_mut(&id).ok_or("NO_PLAYER")?;
        update.entry = member.grant.entry;
        update.mounted = member.grant.mounted;
        if member.grant == update {
            return Ok(());
        }
        if update.revision <= member.grant.revision {
            return Err("STALE_MEMBERSHIP");
        }
        self.tickets.retain(|_, (g, _)| g.player != id);
        if let Some(actor) = self.fighters.get_mut(&id) {
            actor.party = update.party;
        }
        member.grant = update;
        member.send(
            &json!({"type":"membership","revision":member.grant.revision,"chat":self.chat.describe(&member.grant)})
                .to_string()
                .into(),
        );
        Ok(())
    }
    pub fn join(&mut self, key: &str, now: Instant) -> Result<Session, &'static str> {
        if !self.active() {
            return Err("OWNER_OFFLINE");
        }
        let (mut grant, _) = self
            .tickets
            .remove(key)
            .filter(|(_, expiry)| *expiry > now)
            .ok_or("INVALID_TICKET")?;
        let id = grant.player;
        if self.away.contains_key(&id)
            || grant.encounter != self.current
            || (self.arena && !self.members.contains_key(&id))
        {
            return Err("WRONG_OWNER");
        }
        self.expire(now);
        if let Some(slot) = self.members.get(&id) {
            if slot.connection.is_some() {
                return Err("ALREADY_ONLINE");
            }
            grant.entry = slot.grant.entry;
            if (self.arena && grant != slot.grant) || slot.grant.mounted != grant.mounted {
                return Err("LOADOUT_CHANGED");
            }
            if grant.revision < slot.grant.revision
                || (grant.revision == slot.grant.revision && grant != slot.grant)
            {
                return Err("STALE_MEMBERSHIP");
            }
        } else if self.members.len() + self.away.len() >= LIMIT {
            return Err("REALM_FULL");
        }
        let resumed = self.members.contains_key(&id);
        let handle = secret();
        let (tx, events) = mpsc::channel(256);
        let overflow = Arc::new(AtomicBool::new(false));
        if let Some(map) = self.map {
            if let Some(actor) = self.fighters.get_mut(&id) {
                // Remove only the disconnected controller, preserving committed attacks.
                actor.release();
            }
            self.fighters
                .entry(id)
                .or_insert_with(|| {
                    Fighter::spawn(
                        id,
                        grant.party,
                        grant.mounted,
                        grant.entry.unwrap_or_else(|| map.center()),
                    )
                })
                .party = grant.party;
        }
        let next_chat = self.members.get(&id).map_or(now, |m| m.next_chat);
        self.members.insert(
            id,
            Member {
                grant,
                connection: Some(tx),
                handle: handle.clone(),
                reserve_until: now,
                next_chat,
                overflow: overflow.clone(),
            },
        );
        if self.arena && !self.started && self.members.values().all(|m| m.connection.is_some()) {
            self.started = true;
        }
        Ok(Session {
            resumed,
            id,
            handle,
            events,
            overflow,
        })
    }
    pub fn leave(&mut self, id: u32, handle: &str, now: Instant) {
        if let Some(m) = self.members.get_mut(&id).filter(|m| m.handle == handle) {
            m.connection = None;
            m.reserve_until = now + self.grace;
            if let Some(actor) = self.fighters.get_mut(&id) {
                actor.release();
            }
        }
    }
    fn expire(&mut self, now: Instant) {
        if self.arena {
            return;
        }
        self.members.retain(|id, m| {
            if m.connection.is_none() && m.reserve_until <= now {
                self.fighters.remove(id);
                false
            } else {
                true
            }
        });
    }
    pub fn media(&self, id: u32, handle: &str, kind: &str) -> Option<Value> {
        let m = self
            .members
            .get(&id)
            .filter(|m| m.connection.is_some() && m.handle == handle)?;
        let (channel, role) = match kind {
            "voice" if m.grant.party != 0 => (
                format!("egs-{}-party-{}", self.realm, m.grant.party),
                if m.grant.muted { "audience" } else { "speaker" },
            ),
            "live" => (
                format!("egs-{}-live", self.realm),
                if m.grant.broadcaster && !m.grant.muted {
                    "host"
                } else {
                    "audience"
                },
            ),
            _ => return None,
        };
        Some(json!({"uid":id,"channel":channel,"role":role,"kind":kind}))
    }
    pub fn command(&mut self, id: u32, cmd: Command, now: Instant) -> Result<(), &'static str> {
        if let Command::Say {
            channel,
            text,
            guild,
        } = cmd
        {
            return self.say(id, &channel, guild.as_deref(), text.trim(), now);
        }
        let Some(map) = self.map else {
            return Err("CHAT_ONLY");
        };
        if self.arena && (!self.started || self.decided() || matches!(cmd, Command::Respawn)) {
            return Err("ARENA_LOCKED");
        }
        let Some(me) = self.fighters.get(&id).copied() else {
            return Err("NO_PLAYER");
        };
        let target = |other: u32| {
            self.fighters
                .get(&other)
                .copied()
                .filter(|p| p.id != id && p.hp > 0 && map.sees(me.pos, p.pos))
                .ok_or("INVALID_TARGET")
        };
        match cmd {
            Command::Move { x, y } => self
                .fighters
                .get_mut(&id)
                .unwrap()
                .steer(self.tick, x, y, None),
            Command::Pursue { target: other } => {
                target(other)?;
                self.fighters
                    .get_mut(&id)
                    .unwrap()
                    .steer(self.tick, 0, 0, Some(other))
            }
            Command::Attack {
                target: other,
                side,
            } => {
                let victim = target(other)?;
                self.fighters
                    .get_mut(&id)
                    .unwrap()
                    .strike(self.tick, victim, side)
            }
            Command::Guard { side } => self.fighters.get_mut(&id).unwrap().defend(self.tick, side),
            Command::Respawn => self.fighters.get_mut(&id).unwrap().revive(self.tick),
            Command::Say { .. } => unreachable!(),
        }
    }
    pub fn roster(&self) -> Vec<(u32, battle::Point)> {
        self.fighters
            .iter()
            .filter(|(id, _)| self.members[id].connection.is_some())
            .map(|(&id, a)| (id, a.pos))
            .collect()
    }
    fn fresh(&self, now: Instant) -> Option<&BTreeMap<u32, battle::Point>> {
        self.positions
            .as_ref()
            .filter(|(at, _)| now.saturating_duration_since(*at) < Duration::from_millis(400))
            .map(|(_, p)| p)
    }
    fn say(
        &mut self,
        id: u32,
        channel: &str,
        guild: Option<&str>,
        text: &str,
        now: Instant,
    ) -> Result<(), &'static str> {
        let sender = self.members.get(&id).ok_or("NO_PLAYER")?;
        let position = |id: u32| -> Option<battle::Point> {
            if channel != "nearby" {
                return Some(battle::Point::default());
            }
            if self.map.is_some() {
                return self.fighters.get(&id).map(|p| p.pos);
            }
            self.fresh(now)?.get(&id).copied()
        };
        if text.is_empty() || text.len() > 512 || text.chars().any(char::is_control) {
            return Err("INVALID_TEXT");
        }
        let from = self
            .chat
            .route(
                &sender.grant,
                channel,
                guild,
                position(id).unwrap_or_default(),
            )
            .ok_or("FORBIDDEN")?;
        position(id).ok_or("POSITION_UNAVAILABLE")?;
        if sender.next_chat > now {
            return Err("CHAT_LIMIT");
        }
        let mut body =
            json!({"type":"chat","tick":self.tick,"from":id,"channel":channel,"text":text});
        if let Audience::Guild(group) = from {
            body["guild"] = json!(group);
        }
        let msg: Arc<str> = body.to_string().into();
        let sender = &self.members[&id].grant;
        for (&peer, member) in &self.members {
            if position(peer).is_some_and(|p| member.grant.receives(sender, &from, p)) {
                member.send(&msg)
            }
        }
        self.members.get_mut(&id).unwrap().next_chat = now + Duration::from_millis(500);
        Ok(())
    }
    pub fn advance(&mut self, now: Instant) {
        self.expire(now);
        // An older checkpoint may contain a committed swing but no readiness
        // flag. Do not advance past its impact while the roster reconnects.
        if self.arena && !self.started {
            return;
        }
        self.tick += 1;
        let Some(map) = self.map else {
            return;
        };
        if self.arena {
            for (&id, m) in &self.members {
                if m.connection.is_none() && m.reserve_until <= now {
                    self.fighters.get_mut(&id).unwrap().release();
                }
            }
        }
        if self.arena && self.decided() {
            return;
        }
        if let Some(plan) = self.pilot.as_ref().filter(|p| p.due(self.tick)) {
            let before = self.fighters.clone();
            for (&id, m) in &self.members {
                if m.connection.is_none() && m.reserve_until > now {
                    plan.decide(self.tick, map, &before, self.fighters.get_mut(&id).unwrap());
                } else if m.connection.is_none() {
                    self.fighters.get_mut(&id).unwrap().release();
                }
            }
        }
        if self.auto_guard {
            // A fixed direction, with the same cooldown as human input. No
            // target inspection, new attack, pathfinding or automated reward.
            for (&id, m) in &self.members {
                if m.connection.is_none() && m.reserve_until > now {
                    let _ = self
                        .fighters
                        .get_mut(&id)
                        .unwrap()
                        .defend(self.tick, Some(Side::Thrust));
                }
            }
        }
        let hits = battle::advance(self.tick, &mut self.fighters, map);
        if hits.is_empty() {
            return;
        }
        // One event per audience per simulation step, even for simultaneous
        // volleys. Only reveal a contact when both participants are in view.
        // One impact per fighter per tick. Cache by exact visible hit set:
        // even observers in one grid cell can see different sides of a fight.
        const { assert!(LIMIT <= u128::BITS as usize) }
        let mut audiences = BTreeMap::<u128, Arc<str>>::new();
        for (&id, member) in &self.members {
            if member.connection.is_none() {
                continue;
            }
            let eye = self.fighters[&id].pos;
            let mut mask = 0_u128;
            for (i, hit) in hits.iter().enumerate() {
                if map.sees(eye, self.fighters[&hit.target].pos)
                    && map.sees(eye, self.fighters[&hit.attacker].pos)
                {
                    mask |= 1 << i;
                }
            }
            if mask == 0 {
                continue;
            }
            let envelope = audiences.entry(mask).or_insert_with(|| {
                let impacts: Vec<_> = hits
                    .iter()
                    .enumerate()
                    .filter_map(|(i, hit)| (mask & (1 << i) != 0).then_some(hit))
                    .collect();
                json!({"type":"combat","tick":self.tick,"impacts":impacts})
                    .to_string()
                    .into()
            });
            member.send(envelope);
        }
    }
    pub fn frame(&self) -> Frame {
        Frame::new(
            self.tick,
            self.map.expect("map snapshots only"),
            &self.fighters,
        )
    }
}
