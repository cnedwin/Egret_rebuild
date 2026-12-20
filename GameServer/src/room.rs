// SPDX-License-Identifier: Apache-2.0
//! Two bounded queues own a room: control (joins, observers and bot decisions)
//! and input (commands and leaves). A session reads its socket only while it
//! holds credit for its seat, so no network writer can block the room's next
//! transition or push another session out.
mod input;
pub mod output;
pub(crate) mod referee;
pub mod turn_tables;
use crate::{
    cluster::Cluster,
    replay::{Record, Trace},
    runtime::*,
};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    path::PathBuf,
    sync::Arc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::{Mutex, OwnedSemaphorePermit, Semaphore, mpsc, oneshot};

pub fn milliseconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
pub fn valid_id(value: &str) -> bool {
    (1..=64).contains(&value.len())
        && value
            .bytes()
            .all(|x| x.is_ascii_alphanumeric() || matches!(x, b'_' | b'-'))
}
pub fn error(code: &str) -> Value {
    json!({"version":1,"type":"error","error":code})
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Command {
    version: u8,
    room_id: String,
    match_id: String,
    command_id: String,
    epoch: String,
    turn_or_tick: String,
    r#type: String,
    payload: Value,
}
pub const REFUSAL_LIMIT: usize = 1024;
#[derive(Clone, Copy, Default)]
pub struct Counts {
    pub seq: u64,
    pub used: usize,
    pub refusals: [usize; crate::seats::PLAYERS.len()],
}
pub enum Message {
    Join {
        connection: u128,
        seat: String,
        output: output::Output,
        grant: oneshot::Sender<Grant>,
    },
    Observe(oneshot::Sender<Value>),
    Referee(Box<referee::Call>),
    // Ordered on the input queue, behind commands that already hold credit.
    Barrier {
        finish: bool,
        expected: Option<u64>,
        reply: oneshot::Sender<Option<Counts>>,
    },
    // The permit is credit of the sender's seat, returned once the room has
    // answered the command.
    Input(
        u128,
        Command,
        OwnedSemaphorePermit,
        Option<crate::timings::Arrival>,
    ),
    Leave(u128),
    Bot {
        epoch: u64,
        seq: u64,
        seat: &'static str,
        input: Input,
    },
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    match_id: String,
    started_ms: u64,
    frame: Option<Frame>,
    // A receipt is scoped to a match and an authenticated seat, across epochs.
    receipts: BTreeMap<String, (String, u64, u64)>,
}
impl Snapshot {
    async fn restore_table(
        db: &Cluster,
        id: &str,
        seq: u64,
        saved: Option<Value>,
        settings: &Settings,
    ) -> Result<(Self, referee::Ledger)> {
        let state: Self = serde_json::from_value(saved.context("Missing table snapshot")?)
            .context("Invalid table snapshot")?;
        ensure!(state.match_id == id && seq > 0, "Invalid table generation");
        ensure!(state.frame.is_some(), "Missing committed frame");
        let rulings = referee::Ledger::restore(db, id, seq, settings).await?;
        Ok((state, rulings))
    }

    fn compact(&self) -> Result<Value> {
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Checkpoint<'a> {
            match_id: &'a str,
            started_ms: u64,
            frame: &'a Option<Frame>,
            receipt_count: usize,
        }
        Ok(serde_json::to_value(Checkpoint {
            match_id: &self.match_id,
            started_ms: self.started_ms,
            frame: &self.frame,
            receipt_count: self.receipts.len(),
        })?)
    }
}
struct Occupancy(Arc<std::sync::atomic::AtomicUsize>);
impl Occupancy {
    fn enter(hub: &Hub) -> Self {
        hub.player_seats
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        Self(hub.player_seats.clone())
    }
}
impl Drop for Occupancy {
    fn drop(&mut self) {
        self.0.fetch_sub(1, std::sync::atomic::Ordering::Relaxed);
    }
}
struct Session {
    // Count accepted non-spectator seats, including any game-defined referee
    // occupying an ordinary seat. Replacement and actor exit both drop it.
    _occupancy: Option<Occupancy>,
    seat: String,
    output: output::Output,
    directions: input::Directions,
}
pub struct Hub {
    pub player_seats: Arc<std::sync::atomic::AtomicUsize>,
    pub turn_tables: Option<turn_tables::TurnTables>,
    pub bot: Option<crate::model::BotAdapter>,
    pub rules: Rules,
    pub settings: Settings,
    pub database: Option<Cluster>,
    pub recordings: Option<PathBuf>,
    pub actors: Mutex<Directory>,
}

pub const ROOM_LIMIT: usize = 64;

pub fn command_limit(kind: crate::games::Kind) -> usize {
    if kind == crate::games::Kind::Dribble {
        65_536
    } else {
        4096
    }
}
// Commands in flight per player seat, shared by a seat's current and
// replaced sessions so that reconnecting cannot multiply them.
const PLAYER_CREDIT: usize = 8;
// One pool for all spectators of a room. Their commands are always refused.
const SPECTATOR_CREDIT: usize = 16;
// Credit of 16 seats and spectators plus one leave per node socket: a
// credited command or a leave never waits for space.
const INPUT_SLOTS: usize = 1024;

/// Sent when the room accepts a join: the seat's command credit.
pub struct Grant {
    pub credit: Arc<Semaphore>,
}

#[derive(Clone)]
pub struct Inbox {
    pub control: mpsc::Sender<Message>,
    pub input: mpsc::Sender<Message>,
}

#[derive(Default)]
pub struct Directory {
    actors: HashMap<String, Actor>,
    draining: bool,
}
// Serialize admission and the empty-inbox check under one short lock.
// A retiring actor stays registered while its lease is released. Only its
// own joiners wait. Dropping the guard on cancellation also wakes them.
pub enum Actor {
    Live(Inbox),
    Releasing(tokio::sync::watch::Receiver<()>),
}
impl Actor {
    fn active(&self) -> bool {
        match self {
            Self::Live(inbox) => !inbox.control.is_closed(),
            Self::Releasing(done) => done.has_changed().is_ok(),
        }
    }
}

impl Hub {
    fn table_database(&self) -> Option<&Cluster> {
        self.turn_tables.and(self.database.as_ref())
    }

    // Control operations must never claim a lease or resurrect a retired table.
    pub(crate) async fn table_inbox(&self, id: &str) -> Option<Inbox> {
        self.table_database()?;
        let registry = self.actors.lock().await;
        let Actor::Live(inbox) = registry.actors.get(id)? else {
            return None;
        };
        (!inbox.control.is_closed() && !inbox.input.is_closed()).then(|| inbox.clone())
    }

    pub fn room_limit(&self) -> usize {
        self.turn_tables.map_or(ROOM_LIMIT, |p| p.rooms)
    }
    // The drain switch and admission of the first message share the lock.
    // A previously issued ticket cannot create a new actor after drain returns.
    pub async fn capacity(
        &self,
        drain: Option<bool>,
        managed: bool,
    ) -> (bool, usize, usize, Option<Vec<String>>) {
        let mut registry = self.actors.lock().await;
        if let Some(value) = drain {
            registry.draining = value;
        }
        registry.actors.retain(|_, actor| actor.active());
        let queued = registry
            .actors
            .values()
            .map(|actor| match actor {
                Actor::Live(Inbox { control, input }) => {
                    control.max_capacity() - control.capacity() + input.max_capacity()
                        - input.capacity()
                }
                Actor::Releasing(_) => 0,
            })
            .sum();
        // Only the supervisor reconciles provisional reservations against identifiers.
        // Capture them with the count so concurrent joins cannot escape accounting.
        let routes = managed.then(|| registry.actors.keys().cloned().collect());
        (registry.draining, registry.actors.len(), queued, routes)
    }

    pub async fn admits(&self, id: &str) -> bool {
        let mut registry = self.actors.lock().await;
        if !registry.draining && registry.actors.len() >= self.room_limit() {
            registry.actors.retain(|_, actor| actor.active());
        }
        !registry.draining && registry.actors.len() < self.room_limit()
            || matches!(registry.actors.get(id), Some(Actor::Live(inbox)) if !inbox.control.is_closed())
    }

    // Hold the same lock used by drain until the rotation barrier is queued.
    // Never await the actor while holding this guard.
    pub async fn rotation_permit(&self) -> Option<tokio::sync::MutexGuard<'_, Directory>> {
        let dir = self.actors.lock().await;
        if dir.draining { None } else { Some(dir) }
    }

    // Reconnect and retirement must choose a winner under the same lock. A
    // cached inbox by itself does not establish that this actor is still live.
    pub async fn rejoin(&self, id: &str, inbox: &Inbox, join: Message) -> Option<Inbox> {
        let registry = self.actors.lock().await;
        let Actor::Live(live) = registry.actors.get(id)? else {
            return None;
        };
        if !live.control.same_channel(&inbox.control) {
            return None;
        }
        live.control.try_send(join).ok()?;
        Some(live.clone())
    }

    pub async fn enter(
        self: &Arc<Self>,
        id: &str,
        settings: Settings,
        join: Message,
    ) -> Option<Inbox> {
        self.enter_generation(id, settings, join, None).await
    }

    pub async fn enter_generation(
        self: &Arc<Self>,
        id: &str,
        settings: Settings,
        join: Message,
        generation: Option<&str>,
    ) -> Option<Inbox> {
        // A durable table is keyed by its physical generation, never the
        // reusable business ID. Both first admission and reconnect use it.
        let table = self.table_database().is_some();
        if table
            && (id.len() != 32
                || !id.bytes().all(|b| b.is_ascii_hexdigit())
                || generation.is_some_and(|g| g != id))
        {
            return None;
        }
        loop {
            let mut registry = self.actors.lock().await;
            let Directory {
                actors: rooms,
                draining,
            } = &mut *registry;
            rooms.retain(|_, actor| actor.active());
            match rooms.get(id) {
                Some(Actor::Live(inbox)) => {
                    // Standalone managed matches may reuse a business ID.
                    if generation.is_some() && !table {
                        return None;
                    }
                    inbox.control.try_send(join).ok()?;
                    return Some(inbox.clone());
                }
                Some(Actor::Releasing(done)) => {
                    let mut done = done.clone();
                    drop(registry);
                    let _ = done.changed().await;
                }
                None => {
                    if *draining || rooms.len() >= self.room_limit() {
                        return None;
                    }
                    let (control, rx) = mpsc::channel(128);
                    let (input, inputs) = mpsc::channel(INPUT_SLOTS);
                    control.try_send(join).ok()?;
                    let inbox = Inbox { control, input };
                    rooms.insert(id.into(), Actor::Live(inbox.clone()));
                    let hub = self.clone();
                    let name = id.to_owned();
                    let bots = inbox.control.clone();
                    let generation = if table {
                        Some(name.clone())
                    } else {
                        generation.map(str::to_owned)
                    };
                    tokio::spawn(async move {
                        if let Err(e) =
                            run(hub, &name, settings, bots, (rx, inputs), generation).await
                        {
                            eprintln!("Room {name} suspended: {e}");
                        }
                    });
                    return Some(inbox);
                }
            }
        }
    }

    async fn retire(
        &self,
        id: &str,
        (rx, inputs): &Queues,
    ) -> Option<tokio::sync::watch::Sender<()>> {
        let mut rooms = self.actors.lock().await;
        if !rx.is_empty() || !inputs.is_empty() {
            return None;
        }
        let (guard, done) = tokio::sync::watch::channel(());
        rooms.actors.insert(id.into(), Actor::Releasing(done));
        Some(guard)
    }
}

struct Room<'a> {
    id: &'a str,
    hub: &'a Hub,
    settings: &'a Settings,
    profile: &'static crate::games::Profile,
    seq: u64,
    epoch: u64,
    snapshot: Snapshot,
    worker: Worker,
    trace: Option<Trace>,
    sessions: HashMap<u128, Session>,
    vacant: HashMap<String, Instant>,
    refusals: BTreeMap<String, (String, Value)>,
    idle_since: Instant,
    credits: HashMap<String, Arc<Semaphore>>,
}
type Queues = (mpsc::Receiver<Message>, mpsc::Receiver<Message>);
impl Room<'_> {
    fn send(&mut self, id: u128, event: Value) {
        self.deliver(id, event, false);
    }
    fn deliver(&mut self, id: u128, event: Value, replaceable: bool) {
        let measured = crate::timings::measure().map(|at| {
            let receipt = (event["type"] == "receipt").then(|| {
                (
                    event["seq"].as_str().and_then(|s| s.parse::<u64>().ok()),
                    event["accepted"] == true,
                )
            });
            (at, event["type"] == "view", receipt)
        });
        let sent = self
            .sessions
            .get_mut(&id)
            .is_some_and(|session| session.output.send(event, replaceable));
        if let Some((at, view, receipt)) = measured {
            crate::timings::delivered(at, view, sent);
            if let Some((seq, accepted)) = receipt {
                crate::timings::answer(seq, accepted, sent);
            }
        }
        if !sent {
            self.leave(id);
        }
    }
    fn leave(&mut self, id: u128) {
        if let Some(s) = self.sessions.remove(&id) {
            let now = Instant::now();
            if s.seat != "spectator" {
                self.vacant.insert(s.seat, now);
            }
            if self.sessions.is_empty() {
                self.idle_since = now;
            }
        }
    }
    fn now_ms(&self) -> u64 {
        milliseconds().saturating_sub(self.snapshot.started_ms).max(
            self.snapshot
                .frame
                .as_ref()
                .and_then(|f| f.state["nowMs"].as_u64())
                .unwrap_or(0),
        )
    }
    fn view(&self, seat: &str, connection: u128) -> Value {
        let frame = self.snapshot.frame.as_ref().unwrap();
        let mut message =
            crate::wire::View::projection(&self.settings.game, seat, &frame.views[seat]);
        message.room_id = self.id;
        message.match_id = &self.snapshot.match_id;
        message.connection_id = format!("{connection:032x}");
        message.server_now_ms = self.now_ms();
        message.epoch = self.epoch.to_string();
        message.seq = self.seq.to_string();
        let now = message.server_now_ms;
        let mut wire = serde_json::to_value(message).expect("JSON projection");
        if self.settings.game == "quest"
            && let Some(projection) = frame.state.get("refereeV1")
        {
            referee::expire_action(projection, now, &mut wire["view"]);
        }
        wire
    }
    fn view_fits(&self, seat: &str) -> Result<bool> {
        let committed = &self.snapshot.frame.as_ref().unwrap().views[seat];
        crate::wire::View::projection(&self.settings.game, seat, committed).fits()
    }
    async fn join(
        &mut self,
        connection: u128,
        seat: String,
        mut output: output::Output,
    ) -> Result<()> {
        let seats = self.settings.layout()?.unwrap_or(crate::layout::LEGACY);
        if !seats.invitations().any(|s| s == seat) {
            output.send(error("FORBIDDEN"), false);
            return Ok(());
        }
        if seat == "spectator"
            && self
                .sessions
                .values()
                .filter(|s| s.seat == "spectator")
                .count()
                >= 64 - seats.players().len()
        {
            output.send(error("ROOM_FULL"), false);
            return Ok(());
        }
        if output.is_closed() {
            return Ok(());
        }
        // Pre-0.4 checkpoints may contain a projection that no SDK can
        // read. Never send it or evict a live session for a failed join.
        if !self.view_fits(&seat)? {
            output.send(error("VIEW_TOO_LARGE"), false);
            return Ok(());
        }
        if seat != "spectator" {
            if let Some((&key, _)) = self.sessions.iter().find(|(_, s)| s.seat == seat) {
                self.send(key, error("SESSION_REPLACED"));
                self.sessions.remove(&key);
            }
            self.vacant.remove(&seat);
            self.control(&seat, false).await?;
            self.stop_direction(&seat).await?;
        }
        let initial = self.view(&seat, connection);
        self.sessions.insert(
            connection,
            Session {
                _occupancy: (seat != "spectator").then(|| Occupancy::enter(self.hub)),
                seat,
                output,
                directions: input::Directions::default(),
            },
        );
        self.send(connection, initial);
        Ok(())
    }
    // A replacement socket never inherits a held direction. Record the
    // neutral transition through the normal rules so replay agrees after failover.
    async fn stop_direction(&mut self, seat: &str) -> Result<()> {
        if self.profile.kind != crate::games::Kind::Dribble {
            return Ok(());
        }
        let frame = self.snapshot.frame.as_ref().unwrap();
        if frame.views[seat]["phase"] == "playing"
            && let Some(direction) = frame.state["directions"].get(seat)
            && (direction["x"].as_i64().is_some_and(|x| x != 0)
                || direction["y"].as_i64().is_some_and(|y| y != 0))
        {
            let input = Input::new(seat, "move", json!({"x":0,"y":0}));
            ensure!(
                self.apply(input, None).await?.is_none(),
                "Cannot neutralize direction"
            );
        }
        Ok(())
    }
    async fn control(&mut self, seat: &str, bot: bool) -> Result<()> {
        let frame = self.snapshot.frame.as_ref().unwrap();
        if frame.winner.is_some()
            || frame.views[seat]["bots"]
                .as_array()
                .is_some_and(|a| a.iter().any(|id| id == seat))
                == bot
        {
            return Ok(());
        }
        let input = Input::new("system", "control", json!({"seat":seat,"bot":bot}));
        ensure!(
            self.apply(input, None).await?.is_none(),
            "Controller change refused"
        );
        Ok(())
    }
    async fn apply(
        &mut self,
        input: Input,
        receipt: Option<(String, String)>,
    ) -> Result<Option<String>> {
        let now = self.now_ms();
        let next = self.seq + 1;
        let frame = match self
            .worker
            .step(
                self.settings,
                self.snapshot.frame.as_ref(),
                &input,
                next,
                now,
            )
            .await?
        {
            Ok(value) => value,
            Err(code) => return Ok(Some(code)),
        };
        let replaceable = self.profile.kind == crate::games::Kind::Dribble
            && matches!(input.r#type.as_str(), "move" | "tick")
            && frame.winner.is_none();
        let record = Record::new(next, now, input, &frame);
        let winner = frame.winner.clone();
        self.snapshot.frame = Some(frame);
        if let Some((key, hash)) = &receipt {
            self.snapshot
                .receipts
                .insert(key.clone(), (hash.clone(), next, self.epoch));
        }
        // Any failed or ambiguous write terminates this actor. A new owner reloads
        // the durable snapshot before answering another command or receipt query.
        if let Some(db) = &self.hub.database {
            let begin = crate::timings::measure();
            let delta = receipt.map(|(key, hash)| (key, json!([hash, next, self.epoch])));
            db.commit_step(
                self.id,
                self.epoch,
                self.seq,
                &self.snapshot.compact()?,
                &serde_json::to_value(&record)?,
                (
                    winner.as_deref(),
                    delta.as_ref().map(|(key, value)| (key.as_str(), value)),
                ),
            )
            .await?;
            if let Some(begin) = begin {
                crate::timings::persisted(begin.elapsed());
            }
        }
        if let Some(trace) = self.trace.as_mut() {
            trace.push(&record)?;
        }
        self.seq = next;
        crate::timings::committed();
        let audience: Vec<_> = self
            .sessions
            .iter()
            .map(|(&id, s)| (id, s.seat.clone()))
            .collect();
        for (id, seat) in audience {
            let at = crate::timings::measure();
            let view = self.view(&seat, id);
            if let Some(at) = at {
                crate::timings::projected(at);
            }
            self.deliver(id, view, replaceable);
        }
        Ok(None)
    }
    fn check(&self, seat: &str, c: &Command, direction: bool) -> Option<&'static str> {
        if c.version != 1 {
            return Some("INVALID_VERSION");
        }
        if (!direction && !valid_id(&c.command_id))
            || c.room_id != self.id
            || c.match_id != self.snapshot.match_id
        {
            return Some("INVALID_COMMAND");
        }
        let seats = self
            .settings
            .layout()
            .expect("validated room layout")
            .unwrap_or(crate::layout::LEGACY);
        if !seats.players().contains(&seat) {
            return Some("FORBIDDEN");
        }
        // The author may replace one turn command. No proposal can grant a
        // system operation or alter the zero-lag policy for a turn.
        let lag = match &self.settings.turn_action_v1 {
            Some(action) if c.r#type != "start" => (c.r#type == action.name).then_some(0),
            _ => self.profile.max_lag(&c.r#type),
        };
        let Some(max_lag) = lag else {
            return Some("FORBIDDEN");
        };
        if self.epoch.to_string() != c.epoch {
            return Some("STALE_EPOCH");
        }
        let capacity = command_limit(self.profile.kind);
        if !direction && self.snapshot.receipts.len() >= capacity {
            return Some("COMMAND_LIMIT");
        }
        let frame = self.snapshot.frame.as_ref().unwrap();
        let view = &frame.views[seat];
        let turn = view[self.profile.counter].as_u64().unwrap_or(0);
        let Ok(sent) = c.turn_or_tick.parse::<u64>() else {
            return Some("INVALID_COMMAND");
        };
        if sent.to_string() != c.turn_or_tick || sent > turn || turn - sent > max_lag {
            return Some("STALE_TURN");
        }
        // A start can transfer empty seats before running the worker. Reject
        // malformed declarations first, without changing the legacy wire format.
        if c.r#type == "start"
            && let Some(action) = &self.settings.turn_action_v1
            && let Some(error) =
                action.refusal(&Input::new(seat, "start", c.payload.clone()), Some(frame))
        {
            return Some(error);
        }
        if c.r#type == "start"
            && self
                .sessions
                .values()
                .filter(|s| s.seat != "spectator" && !s.output.is_closed())
                .count()
                < usize::from(seats.min_players)
        {
            return Some("NEED_PLAYERS");
        }
        None
    }
    // A stale direction must never become a new action, even after
    // eviction, reconnect or failover. The prefix is never an authority.
    async fn direction(
        &mut self,
        connection: u128,
        seat: String,
        c: Command,
        hash: String,
    ) -> Result<()> {
        let session = &self.sessions[&connection];
        let mut advance = None;
        let failure = match session.directions.lookup(&c.command_id, connection, &hash) {
            Ok(Err(ack)) => {
                self.send(connection, ack);
                return Ok(());
            }
            Err(code) => Some(code.to_string()),
            Ok(Ok(sequence)) => {
                advance = Some(sequence);
                if let Some(code) = self.check(&seat, &c, true) {
                    Some(code.into())
                } else {
                    self.apply(Input::new(&seat, "move", c.payload), None)
                        .await?
                }
            }
        };
        let mut ack = json!({"version":1,"type":"receipt","commandId":c.command_id,"accepted":failure.is_none(),
            "seq":self.seq.to_string(),"epoch":self.epoch.to_string()});
        if let Some(code) = failure {
            ack["error"] = code.into();
        }
        if let Some(sequence) = advance
            && let Some(session) = self.sessions.get_mut(&connection)
        {
            session.directions.remember(sequence, hash, ack.clone());
        }
        self.send(connection, ack);
        Ok(())
    }
    async fn command(&mut self, connection: u128, c: Command) -> Result<()> {
        let Some(session) = self.sessions.get(&connection) else {
            return Ok(());
        };
        let seat = session.seat.clone();
        let key = format!("{}:{}", seat, c.command_id);
        let hash = digest(serde_json::to_vec(&c)?);
        if self.profile.kind == crate::games::Kind::Dribble
            && c.r#type == "move"
            && c.command_id.starts_with('~')
        {
            return self.direction(connection, seat, c, hash).await;
        }
        if let Some((old, ack)) = self.refusals.get(&key) {
            let ack = if *old == hash {
                ack.clone()
            } else {
                json!({"version":1,"type":"receipt","commandId":c.command_id,"accepted":false,"error":"COMMAND_CONFLICT",
                    "seq":self.seq.to_string(),"epoch":self.epoch.to_string()})
            };
            self.send(connection, ack);
            return Ok(());
        }
        let mut remember = false;
        let (mut seq, mut epoch) = (self.seq, self.epoch);
        let reason = if let Some((previous, n, e)) = self.snapshot.receipts.get(&key) {
            if *previous == hash {
                seq = *n;
                epoch = *e;
                None
            } else {
                Some("COMMAND_CONFLICT".to_string())
            }
        } else if self
            .refusals
            .range(format!("{seat}:")..)
            .take_while(|(k, _)| k.starts_with(&seat))
            .count()
            >= REFUSAL_LIMIT
        {
            Some("COMMAND_LIMIT".into())
        } else if let Some(code) = self.check(&seat, &c, false) {
            remember = matches!(code, "NEED_PLAYERS" | "STALE_TURN");
            Some(code.to_string())
        } else {
            remember = true;
            // Transfer unoccupied seats explicitly, so recovery and replay apply
            // the same ordered changes even when a client returns mid-round.
            if c.r#type == "start"
                && seat == "p1"
                && (c.payload.is_null() || c.payload.as_object().is_some_and(|o| o.is_empty()))
                && self.snapshot.frame.as_ref().unwrap().views["spectator"]["phase"] == "waiting"
                && let Some(layout) = self.settings.layout()?
            {
                for &id in layout.players() {
                    if !self
                        .sessions
                        .values()
                        .any(|s| s.seat == id && !s.output.is_closed())
                    {
                        self.control(id, true).await?;
                        self.vacant.remove(id);
                    }
                }
            }
            let code = match self
                .apply(
                    Input::new(&seat, &c.r#type, c.payload),
                    Some((key.clone(), hash.clone())),
                )
                .await
            {
                Ok(code) => code,
                // Record the refusal like any rule rejection, so a retry with
                // the same ID returns this receipt instead of running the rules again.
                Err(e) if e.is::<RulesFault>() => Some("RULES_FAILED".into()),
                Err(e) => return Err(e),
            };
            seq = self.seq;
            code
        };
        let mut ack = json!({"version":1,"type":"receipt","commandId":c.command_id,
            "accepted":reason.is_none(),"seq":seq.to_string(),"epoch":epoch.to_string()});
        if let Some(reason) = reason {
            ack["error"] = reason.into();
            if remember {
                let entry = (hash, ack.clone());
                if let Some(db) = &self.hub.database {
                    db.refuse(
                        self.id,
                        self.epoch,
                        self.seq,
                        &key,
                        &serde_json::to_value(&entry)?,
                    )
                    .await?;
                }
                self.refusals.insert(key, entry);
            }
        }
        self.send(connection, ack);
        Ok(())
    }
    fn bot_view(&self, seat: &str) -> Option<&Value> {
        if !self.profile.model || self.sessions.values().any(|s| s.seat == seat) {
            return None;
        }
        let view = &self.snapshot.frame.as_ref()?.views[seat];
        (view["bots"].as_array()?.iter().any(|bot| bot == seat)
            && !view["actions"].as_array()?.is_empty())
        .then_some(view)
    }
    // Returning true ends the actor. No more rules, ticks or old inbox messages can run.
    async fn dispatch(&mut self, message: Message) -> Result<bool> {
        // The keeper is asynchronous. Check even joins and cached receipts
        // before serving them. Writes are fenced again in their transaction.
        if let Some(db) = self.hub.table_database()
            && !matches!(&message, Message::Leave(_))
        {
            db.table_fence(self.id, self.epoch, self.seq, None).await?;
        }
        match message {
            Message::Barrier {
                finish,
                expected,
                reply,
            } => {
                let matches = expected.is_none_or(|seq| seq == self.seq);
                let _ = reply.send(matches.then(|| {
                    let mut counts = Counts {
                        seq: self.seq,
                        used: self.snapshot.receipts.len(),
                        ..Counts::default()
                    };
                    for key in self.refusals.keys() {
                        if let Some((seat, _)) = key.split_once(':')
                            && let Some(i) = crate::seats::PLAYERS.iter().position(|s| *s == seat)
                        {
                            counts.refusals[i] += 1;
                        }
                    }
                    counts
                }));
                if finish && matches {
                    for session in self.sessions.values_mut() {
                        session.output.send(error("MATCH_CLOSED"), false);
                    }
                }
                return Ok(finish && matches);
            }
            Message::Join {
                connection,
                seat,
                output,
                grant,
            } => {
                self.join(connection, seat.clone(), output).await?;
                // Only an accepted session gets credit to send commands.
                if self.sessions.contains_key(&connection) {
                    let size = if seat == "spectator" {
                        SPECTATOR_CREDIT
                    } else {
                        PLAYER_CREDIT
                    };
                    let credit = self
                        .credits
                        .entry(seat)
                        .or_insert_with(|| Arc::new(Semaphore::new(size)))
                        .clone();
                    let _ = grant.send(Grant { credit });
                }
            }
            Message::Observe(reply) => {
                if !reply.is_closed() {
                    let view = if self.view_fits("spectator")? {
                        self.view("spectator", rand::random())
                    } else {
                        error("VIEW_TOO_LARGE")
                    };
                    let _ = reply.send(view);
                }
            }
            Message::Input(id, input, _credit, arrival) => {
                if let Some(arrival) = arrival {
                    let op = match input.r#type.as_str() {
                        "choose" => "choose",
                        "start" => "start",
                        _ => "player",
                    };
                    // Label only the actor's authoritative match. Never use the caller's identifier.
                    let generation = self.snapshot.match_id.clone();
                    crate::timings::track(
                        Some(arrival),
                        &generation,
                        op,
                        None,
                        self.command(id, input),
                    )
                    .await?;
                } else {
                    self.command(id, input).await?;
                }
            }
            // Only the control queue has access to the match's ruling ledger.
            Message::Referee(_) => anyhow::bail!("Referee request outside the control queue"),
            Message::Leave(id) => self.leave(id),
            Message::Bot {
                epoch,
                seq,
                seat,
                input,
            } => {
                // Each control transfer advances seq, even within one question.
                if epoch == self.epoch && seq == self.seq && self.bot_view(seat).is_some() {
                    self.apply(input, None).await?;
                }
            }
        }
        Ok(false)
    }
    async fn tick(&mut self) -> Result<()> {
        for id in self
            .sessions
            .iter()
            .filter(|(_, s)| s.output.is_closed())
            .map(|(id, _)| *id)
            .collect::<Vec<_>>()
        {
            self.leave(id);
        }
        if self.snapshot.frame.as_ref().unwrap().views["spectator"]["phase"] != "playing" {
            return Ok(());
        }
        if self.profile.kind == crate::games::Kind::Dribble {
            for seat in ["p1", "p2"] {
                if self.vacant.contains_key(seat) {
                    self.stop_direction(seat).await?;
                }
            }
        }
        let absent: Vec<_> = self
            .vacant
            .iter()
            .filter(|(_, when)| when.elapsed() > Duration::from_secs(1))
            .map(|(s, _)| s.clone())
            .collect();
        for seat in absent {
            self.control(&seat, true).await?;
            self.vacant.remove(&seat);
        }
        // This profile accepts explicit referee timers. It never asks a rule
        // process to synthesize time while all players are waiting.
        if self.hub.turn_tables.is_some() {
            return Ok(());
        }
        if let Some(code) = self
            .apply(Input::new("system", "tick", json!({})), None)
            .await?
        {
            ensure!(code == "IDLE", "Unexpected tick refusal {code}");
        }
        Ok(())
    }
}

async fn run(
    hub: Arc<Hub>,
    id: &str,
    settings: Settings,
    inbox: mpsc::Sender<Message>,
    mut queues: Queues,
    generation: Option<String>,
) -> Result<()> {
    let (epoch, seq, saved, refusals) = if let Some(db) = &hub.database {
        let lease = db
            .claim(id, &settings.id())
            .await?
            .context("Room on another node")?;
        (
            lease.epoch,
            lease.seq,
            lease.snapshot,
            serde_json::from_value(lease.refusals)?,
        )
    } else {
        (1, 0, None, BTreeMap::new())
    };
    // The node's keeper renews the lease while this actor makes progress.
    // Dropping the handle on any exit stops renewal.
    let lease = hub.database.as_ref().map(|db| db.keep(id, epoch));
    let table = hub.table_database();
    let (snapshot, mut rulings) = if let Some(db) = table
        && (seq != 0 || saved.is_some())
    {
        match Snapshot::restore_table(db, id, seq, saved, &settings).await {
            Ok(state) => state,
            Err(error) => {
                // Claim has already committed. Stop renewal and relinquish only
                // this epoch before another actor can replace this inbox.
                drop(lease);
                let _ = db.release(id, epoch).await;
                return Err(error);
            }
        }
    } else {
        let snapshot = match saved {
            Some(value) => serde_json::from_value(value)?,
            None => Snapshot {
                match_id: generation.unwrap_or_else(|| format!("{:032x}", rand::random::<u128>())),
                started_ms: milliseconds(),
                frame: None,
                receipts: BTreeMap::new(),
            },
        };
        (snapshot, referee::Ledger::default())
    };
    let trace = if let Some(dir) = &hub.recordings {
        Some(Trace::create(
            &dir.join(format!("{}.egs", snapshot.match_id)),
            &settings,
        )?)
    } else {
        None
    };
    let profile = settings.profile()?;
    let mut room = Room {
        id,
        hub: &hub,
        settings: &settings,
        profile,
        epoch,
        seq,
        snapshot,
        worker: hub.rules.spawn()?,
        trace,
        sessions: HashMap::new(),
        vacant: HashMap::new(),
        refusals,
        idle_since: Instant::now(),
        credits: HashMap::new(),
    };
    if seq == 0 {
        ensure!(
            room.apply(Input::new("system", "init", json!({})), None)
                .await?
                .is_none(),
            "Cannot initialize game"
        );
    } else {
        ensure!(room.snapshot.frame.is_some(), "Missing committed frame");
        for &seat in settings
            .layout()?
            .unwrap_or(crate::layout::LEGACY)
            .players()
        {
            room.vacant.insert(seat.into(), Instant::now());
        }
    }
    let mut tick = tokio::time::interval(Duration::from_millis(profile.tick_ms));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut heartbeat = tokio::time::interval(Duration::from_secs(1));
    // Observe the keeper's local flag while idle, without running extra rule
    // ticks, polling PostgreSQL per room or refreshing the actor's progress.
    let lost = async {
        if let Some(lease) = &lease {
            while !lease.lost() {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        }
    };
    tokio::pin!(lost);

    let mut decisions = tokio::task::JoinSet::new();
    let mut requested = 0;
    let mut budget = 64;
    let mut last_request = None;
    // Never await inference in the room. At most one request can be outstanding.
    loop {
        if let Some(lease) = &lease {
            if table.is_some() && lease.lost() {
                return Ok(());
            }
            lease.progress();
        }
        let _ = decisions.try_join_next();
        if budget > 0
            && decisions.is_empty()
            && requested != room.seq
            && let Some(bot) = hub.bot.as_ref()
            && let Some(view) = room.bot_view(bot.seat)
            && last_request.is_none_or(|at: Instant| at.elapsed() >= Duration::from_millis(100))
        {
            let view = view.clone();
            let delegated = settings.layout()?.is_some();
            let adapter = bot.clone();
            let inbox = inbox.clone();
            requested = room.seq;
            budget -= 1;
            last_request = Some(Instant::now());
            decisions.spawn(async move {
                if let Some(mut input) = adapter.decide(&view).await {
                    if delegated && input.seat == "p3" {
                        input.payload["type"] = input.r#type.into();
                        input.payload["seat"] = input.seat.into();
                        input = Input::new("system", "bot", input.payload);
                    }
                    // Queue behind any pending rejoin. A full inbox leaves the rule bot in charge.
                    let _ = inbox.try_send(Message::Bot {
                        epoch,
                        seq: requested,
                        seat: adapter.seat,
                        input,
                    });
                }
            });
        }
        tokio::select! {
            _=&mut lost, if table.is_some()=>return Ok(()),
            Some(msg)=queues.0.recv()=>match msg {
                Message::Referee(call) => rulings.handle(&mut room, *call).await?,
                other => if room.dispatch(other).await? {return Ok(());},
            },
            Some(msg)=queues.1.recv()=>if room.dispatch(msg).await? {return Ok(());},
            _=tick.tick(), if hub.turn_tables.is_none()=>room.tick().await?,
            _=heartbeat.tick()=>{
                if hub.turn_tables.is_some() {room.tick().await?;}

                // A persisted result can be read back after releasing its idle actor.
                // Without durable state retain the ordinary reconnect window.
                let completed=hub.database.is_some() && room.sessions.is_empty()
                    && room.snapshot.frame.as_ref().is_some_and(|f|f.views["spectator"]["phase"]=="finished");
                if (completed || (room.sessions.is_empty() && room.idle_since.elapsed()>Duration::from_secs(120)))
                    && let Some(guard)=hub.retire(id,&queues).await {
                    if let Some(db)=&hub.database {db.release(id,epoch).await?;}
                    drop(guard);
                    return Ok(());
                }
                ensure!(!lease.as_ref().is_some_and(|l|l.lost()),"room lease lost");
            }
        }
    }
}

#[cfg(test)]
#[tokio::test]
async fn retirement_cannot_discard_a_pending_join_or_route_one_to_the_old_actor() -> Result<()> {
    let rules = Rules::load(std::path::Path::new(env!("CARGO_MANIFEST_DIR")))?;
    let hub = Arc::new(Hub {
        player_seats: Default::default(),
        turn_tables: None,
        bot: None,
        settings: Settings::new("buzzer", 42, json!({}), &rules)?,
        rules,
        database: None,
        recordings: None,
        actors: Mutex::default(),
    });
    let (old, rx) = mpsc::channel(2);
    let (input, inputs) = mpsc::channel(2);
    let mut queues = (rx, inputs);
    hub.actors.lock().await.actors.insert(
        "idle".into(),
        Actor::Live(Inbox {
            control: old.clone(),
            input,
        }),
    );
    let join = || {
        let (output, reader) = output::channel();
        (
            Message::Join {
                connection: 1,
                seat: "p1".into(),
                output,
                grant: oneshot::channel().0,
            },
            reader,
        )
    };
    let (pending, _) = join();
    hub.enter("idle", hub.settings.clone(), pending)
        .await
        .unwrap();
    assert!(hub.retire("idle", &queues).await.is_none());
    assert!(matches!(queues.0.try_recv(), Ok(Message::Join { .. })));
    let managed = Inbox {
        control: old.clone(),
        input: match &hub.actors.lock().await.actors["idle"] {
            Actor::Live(i) => i.input.clone(),
            _ => unreachable!(),
        },
    };
    assert!(hub.rejoin("idle", &managed, join().0).await.is_some());
    assert!(hub.retire("idle", &queues).await.is_none());
    assert!(matches!(queues.0.try_recv(), Ok(Message::Join { .. })));
    let guard = hub.retire("idle", &queues).await.unwrap();
    assert!(hub.rejoin("idle", &managed, join().0).await.is_none());
    let (message, mut reader) = join();
    let mut admission = Box::pin(hub.enter("idle", hub.settings.clone(), message));
    assert!(futures_util::poll!(&mut admission).is_pending());
    assert!(queues.0.is_empty());
    drop(guard);
    let next = admission.await.unwrap();
    assert!(!next.control.same_channel(&old));
    assert!(hub.admits("idle").await);
    hub.capacity(Some(true), false).await;
    // A live room can still accept a reconnect, but a rotation paused after
    // its first availability check must be denied at the final barrier.
    assert!(hub.admits("idle").await);
    assert!(hub.rotation_permit().await.is_none());
    assert_eq!(reader.recv().await.unwrap()["type"], "view");
    Ok(())
}

// Exercise delayed delivery directly. The live model timeout is intentionally
// shorter than a second absence grace period, so sleeping cannot cover this case.
#[cfg(test)]
#[tokio::test]
async fn a_new_delegation_does_not_revive_an_old_decision() -> Result<()> {
    let rules = Rules::load(std::path::Path::new(env!("CARGO_MANIFEST_DIR")))?;
    let hub = Hub {
        player_seats: Default::default(),
        turn_tables: None,
        bot: None,
        settings: Settings::new(crate::games::BUZZER.name, 42, json!({}), &rules)?,
        rules,
        database: None,
        recordings: None,
        actors: Mutex::default(),
    };
    let mut room = Room {
        id: "demo",
        hub: &hub,
        profile: hub.settings.profile()?,
        settings: &hub.settings,
        epoch: 2,
        seq: 0,
        snapshot: Snapshot {
            match_id: "quiz".into(),
            started_ms: milliseconds(),
            frame: None,
            receipts: BTreeMap::new(),
        },
        worker: hub.rules.spawn()?,
        trace: None,
        sessions: HashMap::new(),
        vacant: HashMap::new(),
        refusals: BTreeMap::new(),
        idle_since: Instant::now(),
        credits: HashMap::new(),
    };
    for (seat, action) in [("system", "init"), ("p1", "start")] {
        let input = Input::new(seat, action, json!({}));
        assert!(room.apply(input, None).await?.is_none());
    }
    room.control("p2", true).await?;
    let first = room.seq;
    let buzz = |epoch, seq| Message::Bot {
        epoch,
        seq,
        seat: "p2",
        input: Input::new("system", "bot", json!({"seat":"p2","type":"buzz"})),
    };
    let (output, _reader) = output::channel();
    room.join(1, "p2".into(), output).await?;
    assert!(room.bot_view("p2").is_none());
    room.idle_since = Instant::now() - Duration::from_secs(121);
    let reconnected = Instant::now();
    room.leave(1);
    assert!(room.idle_since >= reconnected);
    room.control("p2", true).await?;
    let current = room.seq;
    assert_eq!(current, first + 2);
    room.dispatch(buzz(room.epoch, first)).await?;
    room.dispatch(buzz(room.epoch - 1, current)).await?;
    assert_eq!(room.seq, current);
    room.dispatch(buzz(room.epoch, current)).await?;
    assert_eq!(room.seq, current + 1);
    assert_eq!(room.view("spectator", 2)["view"]["holder"], "p2");
    Ok(())
}

#[cfg(test)]
#[path = "cluster/campaign.rs"]
mod campaign;
