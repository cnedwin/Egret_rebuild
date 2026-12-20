// SPDX-License-Identifier: Apache-2.0
//! A long-lived realm is opt-in. It never borrows a room seat or a v1 login.
mod battle;
mod chat;
mod durable;
mod field;
mod interest;
mod map;
mod pilot;
mod positions;
#[cfg(test)]
mod tests;

use self::chat::Admission;
use self::field::{Command, Field, Session};
use self::interest::{Frame, View};
use super::{Credentials, bearer};
use anyhow::{Result, ensure};
use axum::{
    Json, Router,
    extract::{
        DefaultBodyLimit, State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use futures_util::SinkExt;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    sync::{Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tokio::{
    net::TcpListener,
    sync::{Semaphore, watch},
    time::{self, MissedTickBehavior, timeout},
};

#[derive(clap::Args)]
pub struct Options {
    #[command(flatten)]
    settings: Settings,
    #[command(flatten)]
    map: map::Map,
    #[arg(long, default_value_t = 8790)]
    port: u16,
    /// Offer the private positions feed to one dedicated chat server.
    #[arg(long, conflicts_with = "chat")]
    positions: bool,
    /// Hold a fixed thrust guard while disconnected. Default stops all controls.
    #[arg(long)]
    auto_guard: bool,
    /// Persist the map and enable the backend-only encounter and queue endpoint.
    #[arg(long)]
    durable: bool,
    /// Dedicated encounter owner. Only admits seats claimed from a durable map.
    #[arg(long,requires="durable", conflicts_with_all=["chat","positions"])]
    arena: bool,
    /// JSON priority rules for disconnected players, read at startup.
    #[arg(long, conflicts_with = "auto_guard")]
    pilot: Option<String>,
}

#[derive(clap::Args)]
pub struct ChatOptions {
    #[command(flatten)]
    settings: Settings,
    #[arg(long, default_value_t = 8792)]
    port: u16,
    /// Loopback port of the private positions feed. Only needed for nearby chat.
    #[arg(long)]
    world_port: Option<u16>,
}

#[derive(clap::Args)]
struct Settings {
    /// Seat reservation in seconds after disconnection. Zero releases immediately.
    #[arg(long,default_value_t=30,value_parser=clap::value_parser!(u16).range(0..=300))]
    grace_seconds: u16,
    /// Permanent logical world ID. Run different IDs on distinct ports.
    #[arg(long)]
    realm: String,
    /// Enable only these chat routes in UI order (world,guild,party,room,nearby,ext:ID). Default off.
    #[arg(long, value_delimiter = ',')]
    chat: Vec<String>,
    /// Nearby chat radius in metres. Defaults to the view radius (64 in global mode).
    #[arg(long)]
    nearby_meters: Option<u32>,
}

struct Host {
    field: Mutex<Field>,
    jobs: Option<tokio::sync::mpsc::Sender<durable::Work>>,
    views: watch::Sender<Option<Arc<Frame>>>,
    position_key: Option<String>,
    feed: Arc<Semaphore>,
    admin: String,
    sockets: Arc<Semaphore>,
    cost: Mutex<std::collections::VecDeque<u64>>,
}

impl Host {
    // All updates are bounded, in memory and synchronous. Releasing the field
    // before any I/O avoids queuing the clock behind a task wakeup per sender.
    fn field(&self) -> MutexGuard<'_, Field> {
        self.field.lock().expect("map owner")
    }
    fn authorize(&self, headers: &HeaderMap) -> Result<(), StatusCode> {
        self.authorize_key(headers, &self.admin)
    }
    fn authorize_key(&self, headers: &HeaderMap, key: &str) -> Result<(), StatusCode> {
        if !self.field().active() {
            return Err(StatusCode::SERVICE_UNAVAILABLE);
        }
        let credentials = Credentials {
            secret: &self.admin,
            layout: None,
            game: "world",
        };
        if credentials.admin_matches(key, bearer(headers)?) {
            Ok(())
        } else {
            Err(StatusCode::UNAUTHORIZED)
        }
    }
}

pub async fn run(opts: &Options) -> Result<()> {
    serve(
        &opts.settings,
        opts.port,
        Some(opts.map),
        opts.positions,
        None,
        Some(opts),
    )
    .await
}

pub async fn run_chat(opts: &ChatOptions) -> Result<()> {
    ensure!(
        !opts.settings.chat.is_empty(),
        "Choose chat routes with --chat"
    );
    ensure!(
        opts.settings.chat.iter().any(|n| n == "nearby") == opts.world_port.is_some()
            && opts.world_port != Some(0),
        "Set --world-port only and always for dedicated nearby chat"
    );
    serve(
        &opts.settings,
        opts.port,
        None,
        false,
        opts.world_port,
        None,
    )
    .await
}

fn read_key(name: &str) -> Result<String> {
    let key = std::env::var(name).unwrap_or_default();
    ensure!(
        key.len() >= 32 && key.bytes().all(|b| b.is_ascii_graphic()),
        "Set {name} to at least 32 printable ASCII bytes"
    );
    Ok(key)
}

async fn serve(
    opts: &Settings,
    port: u16,
    map: Option<map::Map>,
    export: bool,
    follow: Option<u16>,
    world: Option<&Options>,
) -> Result<()> {
    ensure!(
        crate::room::valid_id(&opts.realm) && opts.realm.len() <= 24,
        "Use a realm ID of 1-24 ASCII letters, digits, - or _"
    );
    let (mode, key_name) = if map.is_some() {
        ("world", "EGS_WORLD_ADMIN_KEY")
    } else {
        ("chat", "EGS_CHAT_ADMIN_KEY")
    };
    let admin = read_key(key_name)?;
    let key = (export || follow.is_some())
        .then(|| read_key("EGS_POSITION_KEY"))
        .transpose()?;
    ensure!(
        key.as_ref() != Some(&admin),
        "Separate the positions key from the admin key"
    );
    let listener = TcpListener::bind(("127.0.0.1", port)).await?;
    let policy = chat::Policy::new(
        opts.chat.clone(),
        opts.nearby_meters,
        map.map_or(64, |m| m.view_meters),
    )?;
    let mut field = Field::new(opts.realm.clone(), map, policy);
    field.grace = Duration::from_secs(opts.grace_seconds.into());
    field.auto_guard = world.is_some_and(|w| w.auto_guard);
    field.arena = world.is_some_and(|w| w.arena);
    field.pilot = world
        .and_then(|w| w.pilot.as_deref())
        .map(pilot::Pilot::parse)
        .transpose()?;
    let (store, jobs) = if world.is_some_and(|w| w.durable) {
        ensure!(
            !field.grace.is_zero(),
            "Durable realms require a reconnect window"
        );
        let (store, queue) =
            timeout(Duration::from_secs(10), durable::Store::open(&mut field)).await??;
        (Some(store), Some(queue))
    } else {
        (None, None)
    };
    let (views, _) = watch::channel(None);
    let host = Arc::new(Host {
        field: Mutex::new(field),
        jobs,
        views,
        admin,
        position_key: if export { key.clone() } else { None },
        feed: Arc::new(Semaphore::new(1)),
        cost: Mutex::default(),
        sockets: Arc::new(Semaphore::new(field::LIMIT + 32)),
    });
    let mut routes = Router::new()
        .route("/status", get(status))
        .route("/tickets", post(issue))
        .route("/membership", post(membership))
        .route("/socket", get(upgrade));
    if map.is_some() {
        routes = routes.route("/media", post(media));
    }
    if store.is_some() {
        routes = routes.route("/durable", post(durable::request));
    }
    if export {
        routes = routes.route("/positions", get(positions::upgrade));
    }
    if let (Some(source), Some(key)) = (follow, key) {
        tokio::spawn(positions::follow(Arc::downgrade(&host), source, key));
    }
    let router = Router::new()
        .nest(&format!("/{mode}/v1"), routes)
        .layer(DefaultBodyLimit::max(4096))
        .with_state(host.clone());
    println!(
        "{}",
        json!({"mode":mode,"realm":opts.realm,"port":listener.local_addr()?.port(),"limit":field::LIMIT})
    );
    // Keep simulation and network I/O independent. Never catch up with an
    // unbounded burst of attacks after an overloaded or suspended process.
    let storage = async {
        if let Some(worker) = store {
            worker.run(host.clone()).await
        } else {
            std::future::pending().await
        }
    };
    let tick = async {
        let mut timer = time::interval(Duration::from_millis(50));
        timer.set_missed_tick_behavior(MissedTickBehavior::Skip);
        loop {
            timer.tick().await;
            let start = Instant::now();
            {
                let mut field = host.field();
                if !field.active() {
                    break;
                }
                let before = field.tick;
                field.advance(Instant::now());
                if field.tick != before
                    && map.is_some_and(|m| m.publishes(field.tick))
                    && host.views.receiver_count() > 0
                {
                    host.views.send_replace(Some(Arc::new(field.frame())));
                }
            }
            let micros = start.elapsed().as_micros() as u64;
            let mut cost = host.cost.lock().expect("step samples");
            if cost.len() == 1200 {
                cost.pop_front();
            }
            cost.push_back(micros);
        }
    };
    tokio::select! {
        result = axum::serve(listener, router) => result?,
        result=storage=>result?,
        _ = tick => anyhow::bail!("World clock stopped"),
    }
    Ok(())
}

async fn status(State(host): State<Arc<Host>>) -> Json<Value> {
    // Time waiting for the owner lock, simulation and building the shared
    // index. Per-connection serialization and socket I/O happen separately.
    let mut status = host.field().status();
    status["durable"] = json!(host.jobs.is_some());
    let mut cost = host
        .cost
        .lock()
        .expect("step samples")
        .iter()
        .copied()
        .collect::<Vec<_>>();
    if !cost.is_empty() {
        cost.sort_unstable();
        status["ownerStepUs"] = json!({"samples":cost.len(),"p95":cost[(cost.len()*95).div_ceil(100)-1],
            "peak":cost.last(),"overBudget":cost.iter().filter(|&&v|v>=50_000).count()});
    }
    Json(status)
}

async fn membership(
    State(host): State<Arc<Host>>,
    headers: HeaderMap,
    Json(update): Json<Admission>,
) -> Result<StatusCode, StatusCode> {
    host.authorize(&headers)?;
    host.field().membership(update).map_err(|code| match code {
        "STALE_MEMBERSHIP" => StatusCode::CONFLICT,
        "NO_PLAYER" => StatusCode::NOT_FOUND,
        _ => StatusCode::BAD_REQUEST,
    })?;
    Ok(StatusCode::NO_CONTENT)
}

async fn issue(
    State(host): State<Arc<Host>>,
    headers: HeaderMap,
    Json(grant): Json<Admission>,
) -> Result<Json<Value>, StatusCode> {
    host.authorize(&headers)?;
    let ticket = host
        .field()
        .ticket(grant, Instant::now())
        .map_err(|code| match code {
            "TICKET_CAPACITY" => StatusCode::TOO_MANY_REQUESTS,
            _ => StatusCode::BAD_REQUEST,
        })?;
    Ok(Json(json!({"ticket":ticket,"expiresIn":30})))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Media {
    player: u32,
    handle: String,
    kind: String,
}

async fn media(
    State(host): State<Arc<Host>>,
    headers: HeaderMap,
    Json(m): Json<Media>,
) -> Result<Json<Value>, StatusCode> {
    host.authorize(&headers)?;
    host.field()
        .media(m.player, &m.handle, &m.kind)
        .map(Json)
        .ok_or(StatusCode::FORBIDDEN)
}

async fn upgrade(ws: WebSocketUpgrade, State(host): State<Arc<Host>>) -> Response {
    let Ok(permit) = host.sockets.clone().try_acquire_owned() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    ws.protocols(["egs-motion-v1"])
        .max_frame_size(2048)
        .max_message_size(2048)
        .on_upgrade(move |mut socket| async move {
            let _permit = permit;
            let Ok(Some(Ok(Message::Text(key)))) =
                timeout(Duration::from_secs(4), socket.recv()).await
            else {
                return;
            };
            let join = host.field().join(&key, Instant::now());
            match join {
                Ok(mut session) => {
                    let _ = play(&host, &mut session, &mut socket).await;
                    host.field()
                        .leave(session.id, &session.handle, Instant::now());
                }
                Err(reason) => {
                    let _ = send(&mut socket, reject(reason)).await;
                }
            }
        })
}

fn reject(reason: &str) -> Message {
    Message::Text(json!({"type":"error","code":reason}).to_string().into())
}

async fn send(socket: &mut WebSocket, msg: Message) -> Result<()> {
    timeout(Duration::from_secs(2), socket.send(msg)).await??;
    Ok(())
}

async fn play(host: &Host, session: &mut Session, socket: &mut WebSocket) -> Result<()> {
    let compact = socket.protocol().is_some();
    let mut views = host.views.subscribe();
    let mut view = View::default();
    let (welcome, initial) = {
        let field = host.field();
        ensure!(field.live(session.id, &session.handle), "Expired session");
        (
            json!({"type":"joined","resumed":session.resumed,"realm":field.realm,"player":session.id,"handle":session.handle,"hz":20,"map":field.map.map(map::Map::public),"graceSeconds":field.grace.as_secs(),"autoGuard":field.auto_guard,"chat":field.chat_for(session.id)}),
            field.map.map(|_| field.frame()),
        )
    };
    send(socket, Message::Text(welcome.to_string().into())).await?;
    if let Some(initial) = initial {
        let first = view
            .packet(session.id, &initial, compact)
            .expect("admitted player");
        send(socket, first).await?;
    }
    let mut start = Instant::now();
    let mut count = 0;
    let mut control = 0;
    let mut seen = Instant::now();
    let mut ping = time::interval(Duration::from_secs(5));
    loop {
        if session.overflow.load(std::sync::atomic::Ordering::Relaxed) {
            send(socket, reject("SLOW_CLIENT")).await?;
            break;
        }
        let msg = tokio::select! {
         _ = ping.tick() => {
             ensure!(seen.elapsed() < Duration::from_secs(15), "stale session");
             Message::Ping(Default::default())
         }
         changed = views.changed() => {
             changed?;
             if !host.field().live(session.id, &session.handle) { break; }
             let Some(frame) = views.borrow_and_update().clone() else {continue};
             let Some(body) = view.packet(session.id, &frame, compact) else { continue };
             body
         }
         event = session.events.recv() => {
             let Some(text) = event else { break };
             // Preserve individual frames and event order. Flush once per
             // bounded batch, without waiting for a second event to arrive.
             timeout(Duration::from_secs(2), async {
                 socket.feed(Message::Text(text.to_string().into())).await?;
                 for _ in 1..32 {
                     let Ok(next) = session.events.try_recv() else { break; };
                     socket.feed(Message::Text(next.to_string().into())).await?;
                 }
                 socket.flush().await
             }).await??;
             continue;
         }
         incoming = socket.recv() => {
             let Some(Ok(raw)) = incoming else { break };
             let now = Instant::now();
             seen = now;
             if now.duration_since(start) >= Duration::from_secs(1) {
                 count = 0;
                 control = 0;
                 start = now;
             }
             let heartbeat = matches!(raw, Message::Ping(_) | Message::Pong(_))
                 || matches!(&raw, Message::Text(s) if s.as_str() == "ping");
             if heartbeat { control += 1; } else { count += 1; }
             if count > 60 || control > 10 {
                 send(socket, reject("RATE_LIMIT")).await?;
                 break;
             }
             match raw {
                 Message::Close(_) => break,
                 Message::Ping(_) | Message::Pong(_) => continue,
                 Message::Binary(_) => reject("TEXT_ONLY"),
                 // Browser code cannot observe protocol-level pong frames.
                 Message::Text(raw) if raw.as_str()=="ping" => Message::Text("pong".into()),
                 Message::Text(raw) => {
                     if let Err(reason) = input(host, session, &raw, now) {
                         reject(reason)
                     } else {
                         continue;
                     }
                 }
             }
         }
        };
        send(socket, msg).await?;
    }
    Ok(())
}

fn input(host: &Host, session: &Session, raw: &str, now: Instant) -> Result<(), &'static str> {
    let cmd = serde_json::from_str::<Command>(raw).map_err(|_| "INVALID_COMMAND")?;
    let mut field = host.field();
    if !field.live(session.id, &session.handle) {
        return Err("EXPIRED_SESSION");
    }
    field.command(session.id, cmd, now)
}
