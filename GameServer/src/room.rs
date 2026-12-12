// SPDX-License-Identifier: Apache-2.0
//! One bounded inbox owns a room. No network writer can block its next transition.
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
use tokio::sync::{Mutex, mpsc};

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
pub enum Message {
    Join {
        connection: u128,
        seat: String,
        output: mpsc::Sender<Value>,
    },
    Input(u128, Command),
    Leave(u128),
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
struct Session {
    seat: String,
    output: mpsc::Sender<Value>,
}
pub struct Hub {
    pub bot: Option<crate::model::BotAdapter>,
    pub rules: Rules,
    pub settings: Settings,
    pub database: Option<Cluster>,
    pub recordings: Option<PathBuf>,
    pub actors: Mutex<HashMap<String, mpsc::Sender<Message>>>,
}
impl Hub {
    pub async fn enter(self: &Arc<Self>, id: &str) -> Option<mpsc::Sender<Message>> {
        let mut rooms = self.actors.lock().await;
        rooms.retain(|_, tx| !tx.is_closed());
        if let Some(tx) = rooms.get(id) {
            return Some(tx.clone());
        }
        if rooms.len() >= 64 {
            return None;
        }
        let (tx, rx) = mpsc::channel(128);
        rooms.insert(id.into(), tx.clone());
        let hub = self.clone();
        let name = id.to_owned();
        tokio::spawn(async move {
            if let Err(e) = run(hub, &name, rx).await {
                eprintln!("Room {name} suspended: {e}");
            }
        });
        Some(tx)
    }
}

struct Room<'a> {
    id: &'a str,
    hub: &'a Hub,
    seq: u64,
    epoch: u64,
    snapshot: Snapshot,
    worker: Worker,
    trace: Option<Trace>,
    sessions: HashMap<u128, Session>,
    vacant: HashMap<String, Instant>,
    refusals: BTreeMap<String, (String, Value)>,
}
impl Room<'_> {
    fn send(&mut self, id: u128, event: Value) {
        if let Some(session) = self.sessions.get(&id)
            && session.output.try_send(event).is_err()
        {
            self.leave(id);
        }
    }
    fn leave(&mut self, id: u128) {
        if let Some(s) = self.sessions.remove(&id)
            && s.seat != "spectator"
        {
            self.vacant.insert(s.seat, Instant::now());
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
        json!({"version":1,"type":"view","roomId":self.id,"matchId":self.snapshot.match_id,
            "seq":self.seq.to_string(),"epoch":self.epoch.to_string(),"game":self.hub.settings.game,
            "seat":seat,"connectionId":format!("{connection:032x}"),"serverNowMs":self.now_ms(),"view":frame.views[seat]})
    }
    async fn join(
        &mut self,
        connection: u128,
        seat: String,
        output: mpsc::Sender<Value>,
    ) -> Result<()> {
        if seat == "spectator"
            && self
                .sessions
                .values()
                .filter(|s| s.seat == "spectator")
                .count()
                >= 62
        {
            let _ = output.try_send(error("ROOM_FULL"));
            return Ok(());
        }
        if output.is_closed() {
            return Ok(());
        }
        if seat != "spectator" {
            if let Some((&key, _)) = self.sessions.iter().find(|(_, s)| s.seat == seat) {
                self.send(key, error("SESSION_REPLACED"));
                self.sessions.remove(&key);
            }
            self.vacant.remove(&seat);
            self.control(&seat, false).await?;
        }
        let initial = self.view(&seat, connection);
        self.sessions.insert(connection, Session { seat, output });
        self.send(connection, initial);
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
                &self.hub.settings,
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
        let record = Record::new(next, now, input, &frame);
        let winner = frame.winner.clone();
        self.snapshot.frame = Some(frame);
        if let Some((key, hash)) = receipt {
            self.snapshot.receipts.insert(key, (hash, next, self.epoch));
        }
        // Any failed or ambiguous write terminates this actor. A new owner reloads
        // the durable snapshot before answering another command or receipt query.
        if let Some(db) = &self.hub.database {
            db.commit(
                self.id,
                self.epoch,
                self.seq,
                &serde_json::to_value(&self.snapshot)?,
                &serde_json::to_value(&record)?,
                winner.as_deref(),
            )
            .await?;
        }
        if let Some(trace) = self.trace.as_mut() {
            trace.push(&record)?;
        }
        self.seq = next;
        let audience: Vec<_> = self
            .sessions
            .iter()
            .map(|(&id, s)| (id, s.seat.clone()))
            .collect();
        for (id, seat) in audience {
            self.send(id, self.view(&seat, id));
        }
        Ok(None)
    }
    fn check(&self, seat: &str, c: &Command) -> Option<&'static str> {
        if c.version != 1 {
            return Some("INVALID_VERSION");
        }
        if !valid_id(&c.command_id) || c.room_id != self.id || c.match_id != self.snapshot.match_id
        {
            return Some("INVALID_COMMAND");
        }
        if seat == "spectator" || !matches!(c.r#type.as_str(), "buzz" | "answer" | "start" | "move")
        {
            return Some("FORBIDDEN");
        }
        if self.epoch.to_string() != c.epoch {
            return Some("STALE_EPOCH");
        }
        if self.snapshot.receipts.len() >= 4096 {
            return Some("COMMAND_LIMIT");
        }
        let frame = self.snapshot.frame.as_ref().unwrap();
        let view = &frame.views[seat];
        let turn = view["round"]
            .as_u64()
            .or_else(|| view["tick"].as_u64())
            .unwrap_or(0);
        let Ok(sent) = c.turn_or_tick.parse::<u64>() else {
            return Some("INVALID_COMMAND");
        };
        if sent.to_string() != c.turn_or_tick
            || sent > turn
            || (sent != turn && (c.r#type != "move" || turn - sent > 8))
        {
            return Some("STALE_TURN");
        }
        if c.r#type == "start" && !self.sessions.values().any(|s| s.seat == "p2") {
            return Some("NEED_PLAYERS");
        }
        None
    }
    async fn command(&mut self, connection: u128, c: Command) -> Result<()> {
        let Some(session) = self.sessions.get(&connection) else {
            return Ok(());
        };
        let seat = session.seat.clone();
        let key = format!("{}:{}", seat, c.command_id);
        let hash = digest(serde_json::to_vec(&c)?);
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
            >= 1024
        {
            Some("COMMAND_LIMIT".into())
        } else if let Some(code) = self.check(&seat, &c) {
            remember = matches!(code, "NEED_PLAYERS" | "STALE_TURN");
            Some(code.to_string())
        } else {
            remember = true;
            let code = self
                .apply(
                    Input::new(&seat, &c.r#type, c.payload),
                    Some((key.clone(), hash.clone())),
                )
                .await?;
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
        if let Some(code) = self
            .apply(Input::new("system", "tick", json!({})), None)
            .await?
        {
            ensure!(code == "IDLE", "Unexpected tick refusal {code}");
        }
        Ok(())
    }
}

async fn run(hub: Arc<Hub>, id: &str, mut rx: mpsc::Receiver<Message>) -> Result<()> {
    let (epoch, seq, saved, refusals) = if let Some(db) = &hub.database {
        let lease = db
            .claim(id, &hub.settings.id())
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
    let snapshot: Snapshot = match saved {
        Some(value) => serde_json::from_value(value)?,
        None => Snapshot {
            match_id: format!("{:032x}", rand::random::<u128>()),
            started_ms: milliseconds(),
            frame: None,
            receipts: BTreeMap::new(),
        },
    };
    let trace = if let Some(dir) = &hub.recordings {
        Some(Trace::create(
            &dir.join(format!("{}.egs", snapshot.match_id)),
            &hub.settings,
        )?)
    } else {
        None
    };
    let mut room = Room {
        id,
        hub: &hub,
        epoch,
        seq,
        snapshot,
        worker: hub.rules.spawn()?,
        trace,
        sessions: HashMap::new(),
        vacant: HashMap::new(),
        refusals,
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
        for seat in ["p1", "p2"] {
            room.vacant.insert(seat.into(), Instant::now());
        }
    }
    let mut tick =
        tokio::time::interval(Duration::from_millis(if hub.settings.game == "dribble" {
            50
        } else {
            crate::QUIZ_TICK_MS
        }));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut heartbeat = tokio::time::interval(Duration::from_secs(1));
    let mut active = Instant::now();
    let mut decisions = tokio::task::JoinSet::new();
    let mut requested = 0;
    let mut budget = 64;
    let mut last_request = None;
    // Never await inference in the room. Any intervening transition retires the request.

    loop {
        if budget > 0
            && decisions.is_empty()
            && requested != room.seq
            && let Some(bot) = hub.bot.as_ref()
            && hub.settings.game == "buzzer"
            && let Some(frame) = room.snapshot.frame.as_ref()
            && frame.views["p3"]["actions"]
                .as_array()
                .is_some_and(|actions| !actions.is_empty())
            && last_request.is_none_or(|at: Instant| at.elapsed() >= Duration::from_millis(100))
        {
            let view = frame.views["p3"].clone();
            let adapter = bot.clone();
            requested = room.seq;
            budget -= 1;
            last_request = Some(Instant::now());
            decisions.spawn(async move { (epoch, requested, adapter.decide(&view).await) });
        }
        tokio::select! {
            Some(result)=decisions.join_next(),if !decisions.is_empty()=>{
                if let Ok((generation,seq,Some(input)))=result && generation==room.epoch && seq==room.seq{
                    room.apply(input,None).await?;
                }
            }
            Some(msg)=rx.recv()=>match msg{
                Message::Join{connection,seat,output}=>room.join(connection,seat,output).await?,
                Message::Input(id,input)=>room.command(id,input).await?,
                Message::Leave(id)=>room.leave(id)
            },
            _=tick.tick()=>room.tick().await?,
            _=heartbeat.tick()=>{
                if !room.sessions.is_empty(){active=Instant::now();}
                if active.elapsed()>Duration::from_secs(120) {break;}
                if let Some(db)=&hub.database{db.renew(id,epoch).await?;}
            }
        }
    }
    if let Some(db) = &hub.database {
        db.release(id, epoch).await?;
    }
    Ok(())
}
