// SPDX-License-Identifier: Apache-2.0
//! Admission binds every socket to one signed seat before locating the room.
mod capacity;
mod credentials;
mod discovery;
pub mod fleet;
mod layouts;
mod matches;
mod referee;
pub mod world;
use crate::layout::{LEGACY, Layout};

use crate::{
    Game,
    cluster::Cluster,
    room::{self, Hub, Message, error, valid_id},
    runtime::*,
};
use anyhow::{Context, Result, ensure};
use axum::{
    Json, Router,
    body::{Bytes, to_bytes},
    extract::{
        Request, State,
        ws::{Message as Ws, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode, Uri, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use credentials::{Credentials, LOGIN_SECONDS};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    net::IpAddr,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use tokio::{
    net::TcpListener,
    sync::{Mutex, Semaphore},
    time::timeout,
};
use tokio_tungstenite::tungstenite::{Message as Peer, client::IntoClientRequest};

const CAP: usize = 16384;
const DEADLINE: Duration = Duration::from_secs(4);

#[derive(clap::Args)]
pub struct Listen {
    #[command(flatten)]
    options: Game,
    #[arg(long, default_value = "127.0.0.1")]
    bind: IpAddr,
    #[arg(long, default_value_t = 8787)]
    port: u16,
    #[arg(long, default_value = "demo")]
    room_id: String,
    #[arg(long, default_value = "local")]
    node_id: String,
    #[arg(long)]
    peer: Vec<String>,
    /// Discover signed peers on this IPv4 loopback host using PostgreSQL.
    #[arg(long)]
    discover: bool,
    /// Limit shared processes for bundled pure rules. Zero isolates every room.
    #[arg(long)]
    rule_workers: Option<usize>,
    /// Event-only four-seat managed tables with an explicitly pinned stateless rule pool.
    #[arg(long)]
    turn_tables: Option<usize>,
    /// Planning budget for turn table admission, in MiB. Not an OS memory limit.
    #[arg(long)]
    turn_memory_mib: Option<usize>,
    /// Collect bounded, node-local operator measurements for Quest.
    #[arg(long)]
    match_timings: bool,
    /// Authorize audited pure rules by complete rulesHash (standalone serve, 1..64 workers).
    #[arg(long)]
    stateless_rules_sha256: Option<String>,
    #[arg(long)]
    record_dir: Option<PathBuf>,
    /// Permit one local Wing stage to embed the playtest.
    #[arg(long)]
    wing_origin: Option<String>,
    #[command(flatten)]
    room: crate::layout::Options,
    #[arg(long)]
    bots: Option<u8>,
    #[arg(long, default_value_t = 1)]
    spectators: u8,
}

struct Gateway {
    managed: bool,
    rule_workers: usize,
    timings: Option<Arc<crate::timings::Recorder>>,
    hub: Arc<Hub>,
    port: u16,
    secret: String,
    admin: Option<String>,
    node: String,
    peers: HashMap<String, String>,
    capacity: Arc<Semaphore>,
    waiting: Arc<capacity::Waiting>,
    rejected: std::sync::atomic::AtomicU64,
    discovery: Option<discovery::Directory>,
    assets: std::collections::BTreeMap<String, Bytes>,
    policy: String,
    layout: Option<Layout>,
    layout_table: Mutex<layouts::MemoryLayouts>,
}
impl Gateway {
    fn credentials(&self, layout: Option<Layout>) -> Credentials<'_> {
        Credentials {
            secret: &self.secret,
            layout,
            game: &self.hub.settings.game,
        }
    }

    // Automatic budgets depend on the final layout. Only an explicit
    // full-round total can restrict smaller rooms at admission.
    fn explicit_round_limit(&self) -> Option<u64> {
        let settings = &self.hub.settings;
        if settings.game == "quest" && settings.config["fullRounds"] == true {
            settings.config["turnLimit"].as_u64()
        } else {
            None
        }
    }

    fn describe_layout(&self, report: &mut Value) {
        if let Some(layout) = self.layout {
            report["room"] = json!(layout);
            if self.hub.settings.turn_action_v1.is_some() {
                report["fixedRoster"] = true.into();
            }
            if let Some(limit) = self.explicit_round_limit() {
                report["fullRoundLimit"] = limit.into();
            }
        }
    }

    fn issue(&self, id: &str, layout: Option<Layout>) -> Value {
        let mut tickets = json!({});
        let expiry = now_seconds() + LOGIN_SECONDS;
        for seat in layout.unwrap_or(LEGACY).invitations() {
            tickets[seat] = self.credentials(layout).ticket(id, seat, expiry).into();
        }
        let mut result =
            json!({"roomId":id,"game":self.hub.settings.game,"tickets":tickets,"port":self.port});
        if let Some(layout) = layout {
            result["room"] = json!(layout);
        }
        result
    }
}

fn now_seconds() -> u64 {
    room::milliseconds() / 1000
}

type Shared = Arc<Gateway>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Cursor {
    after: u64,
}
async fn timings_page(
    State(app): State<Shared>,
    request: Request,
) -> Result<Json<Value>, StatusCode> {
    if request.uri().query().is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let Cursor { after } = admin_body(&app, request).await?;
    Ok(Json(
        app.timings
            .as_ref()
            .ok_or(StatusCode::NOT_FOUND)?
            .page(after),
    ))
}

async fn health(State(app): State<Shared>) -> Json<Value> {
    let mut reply = json!({"version":1,"game":app.hub.settings.game,"buildHash":app.hub.settings.id(),"nodeId":app.node,"ruleWorkers":app.rule_workers});
    app.describe_layout(&mut reply);
    Json(reply)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Create {
    room_id: String,
    #[serde(default, deserialize_with = "layouts::provided")]
    room: Option<layouts::Request>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Grant {
    room_id: String,
    seat: String,
    #[serde(default, deserialize_with = "layouts::provided")]
    room: Option<layouts::Request>,
}

async fn no_store(mut response: Response) -> Response {
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("no-store"),
    );
    response
}

fn bearer(headers: &HeaderMap) -> Result<&str, StatusCode> {
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    let key = values
        .next()
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .filter(|s| !s.is_empty() && values.next().is_none())
        .ok_or(StatusCode::UNAUTHORIZED)?;
    Ok(key)
}

async fn admin_body<T: serde::de::DeserializeOwned>(
    app: &Gateway,
    request: Request,
) -> Result<T, StatusCode> {
    authorize(app, request.headers())?;
    let bytes = timeout(DEADLINE, to_bytes(request.into_body(), 1024))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
    serde_json::from_slice(&bytes).map_err(|_| StatusCode::BAD_REQUEST)
}

fn authorize(app: &Gateway, headers: &HeaderMap) -> Result<(), StatusCode> {
    let actual = bearer(headers)?;
    let expected = app.admin.as_deref().ok_or(StatusCode::UNAUTHORIZED)?;
    if !app.credentials(None).admin_matches(expected, actual) {
        return Err(StatusCode::UNAUTHORIZED);
    }
    Ok(())
}

async fn create(State(app): State<Shared>, request: Request) -> Result<Json<Value>, StatusCode> {
    let Create { room_id, room } = admin_body(&app, request).await?;
    if !valid_id(&room_id) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let layout = app.reserve(&room_id, room).await?;
    Ok(Json(app.issue(&room_id, layout)))
}

async fn grant(State(app): State<Shared>, request: Request) -> Result<Json<Value>, StatusCode> {
    if request.uri().query().is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let Grant {
        room_id,
        seat,
        room,
    } = admin_body(&app, request).await?;
    if !valid_id(&room_id)
        || !app
            .layout
            .unwrap_or(LEGACY)
            .invitations()
            .any(|p| p == seat)
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    if let Some(request) = &room
        && !request.admits(&seat)
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let layout = app.reserve(&room_id, room).await?;
    let mut grant = app
        .credentials(layout)
        .grant(&room_id, &seat, now_seconds())
        .ok_or(StatusCode::BAD_REQUEST)?;
    if app.managed {
        grant["managedLayout"] = json!(layout);
    }
    Ok(Json(grant))
}

async fn exchange(State(app): State<Shared>, request: Request) -> Result<Json<Value>, StatusCode> {
    // Only the grant carries authority. No client-provided room, seat or lifetime is accepted.
    let (parts, body) = request.into_parts();
    let credential = bearer(&parts.headers)?;
    if app.admin.is_none() || credential.len() > 512 {
        return Err(StatusCode::UNAUTHORIZED);
    }
    if parts.uri.query().is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    timeout(DEADLINE, to_bytes(body, 0))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    let (id, token) = credential
        .split_once('.')
        .filter(|(id, _)| valid_id(id))
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let (ticket, admission) = app
        .verified(id, token, |c| c.exchange(credential, now_seconds()))
        .await
        .map_err(|error| {
            if error == "ROOM_UNAVAILABLE" {
                StatusCode::SERVICE_UNAVAILABLE
            } else {
                StatusCode::UNAUTHORIZED
            }
        })?;
    // Report availability only after verifying the caller's grant.
    if !admission.available {
        return Err(StatusCode::SERVICE_UNAVAILABLE);
    }
    app.admit_room(id).await?;
    Ok(Json(ticket))
}

const DEFAULT_POLICY: &str = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'";
async fn asset(State(app): State<Shared>, uri: Uri) -> Response {
    asset_response(&app.assets, &app.policy, uri)
}
fn asset_response(
    assets: &std::collections::BTreeMap<String, Bytes>,
    policy: &str,
    uri: Uri,
) -> Response {
    let path = if uri.path() == "/" {
        "play/index.html"
    } else {
        uri.path().trim_start_matches('/')
    };
    let Some(bytes) = assets.get(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = if path.ends_with(".mjs") {
        "text/javascript"
    } else if path.ends_with(".css") {
        "text/css"
    } else {
        "text/html; charset=utf-8"
    };
    (
        [
            (header::CONTENT_TYPE, mime),
            (header::CACHE_CONTROL, "no-store"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::REFERRER_POLICY, "no-referrer"),
            (header::CONTENT_SECURITY_POLICY, policy),
        ],
        bytes.clone(),
    )
        .into_response()
}

fn same_origin(headers: &HeaderMap) -> bool {
    if let Some(origin) = headers.get(header::ORIGIN) {
        let host = headers
            .get(header::HOST)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if host.is_empty()
            || !["https", "http"]
                .iter()
                .any(|p| origin == format!("{p}://{host}").as_str())
        {
            return false;
        }
    }
    true
}
async fn upgrade(State(app): State<Shared>, headers: HeaderMap, ws: WebSocketUpgrade) -> Response {
    if !same_origin(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    // A full node refuses the upgrade. A socket takes one of its connections
    // only after the credential verifies; until then it waits outside them.
    if app.capacity.available_permits() == 0 {
        app.rejected();
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    let forwarded = headers.contains_key("x-egs-forwarded");
    let proof = app.relay_proof(&headers);
    let local_proof = if app.managed {
        headers
            .get(header::SEC_WEBSOCKET_KEY)
            .map(|key| fleet::proof(app.admin.as_deref().unwrap(), key))
    } else {
        None
    };
    let mut response =
        ws.max_frame_size(CAP)
            .max_message_size(CAP)
            .on_upgrade(move |mut socket| async move {
                let wait = app.waiting.enter();
                if let Err(code) = session(&app, &mut socket, forwarded, wait).await {
                    if code == "ROOM_UNAVAILABLE" {
                        app.rejected();
                    }
                    let _ = send(&mut socket, error(code)).await;
                }
                let _ = timeout(DEADLINE, socket.close()).await;
            });
    if let Some(tag) = local_proof {
        response.headers_mut().insert("x-egs-local", tag);
    }
    if let Some(tag) = proof {
        response.headers_mut().insert("x-egs-proof", tag);
    }
    response
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Join {
    version: u8,
    r#type: String,
    room_id: String,
    game: String,
    ticket: String,
}
type Admission = Result<(), &'static str>;
async fn send(socket: &mut WebSocket, data: Value) -> Admission {
    timeout(DEADLINE, socket.send(Ws::Text(data.to_string().into())))
        .await
        .ok()
        .and_then(Result::ok)
        .ok_or("SLOW_CLIENT")
}
async fn send_room(app: &Gateway, ws: &mut WebSocket, value: Value) -> Admission {
    let Some(recorder) = app.timings.as_ref() else {
        return send(ws, value).await;
    };
    let start = std::time::Instant::now();
    let payload = value.to_string();
    let bytes = payload.len();
    let encoded = start.elapsed();
    let at = std::time::Instant::now();
    let ok = matches!(
        timeout(DEADLINE, ws.send(Ws::Text(payload.into()))).await,
        Ok(Ok(()))
    );
    recorder.wire(bytes, encoded, at.elapsed(), ok);
    if ok { Ok(()) } else { Err("SLOW_CLIENT") }
}

async fn session(
    app: &Shared,
    ws: &mut WebSocket,
    forwarded: bool,
    mut wait: capacity::Wait,
) -> Admission {
    let text = wait.join(ws).await?;
    let join: Join = serde_json::from_str(&text).map_err(|_| "INVALID_JOIN")?;
    let id = &join.room_id;
    if !valid_id(id)
        || join.version != 1
        || !matches!(join.r#type.as_str(), "join" | "observe")
        || join.game != app.hub.settings.game
    {
        return Err("INVALID_JOIN");
    }
    let (
        seat,
        layouts::Admission {
            layout,
            available,
            generation,
        },
    ) = wait
        .verify(app.verified(id, &join.ticket, |c| {
            c.admit(id, &join.ticket, now_seconds())
        }))
        .await?;
    let _permit = app
        .capacity
        .clone()
        .try_acquire_owned()
        .map_err(|_| "ROOM_UNAVAILABLE")?;
    drop(wait);
    let observe = join.r#type == "observe";
    if observe && seat != "spectator" {
        return Err("FORBIDDEN");
    }
    if !available {
        return Err("ROOM_UNAVAILABLE");
    }
    if let Some(db) = &app.hub.database
        && let Some(owner) = db.owner(id).await.map_err(|_| "ROOM_UNAVAILABLE")?
    {
        let (node, _) = owner.split_once('@').ok_or("ROOM_UNAVAILABLE")?;
        if node != app.node {
            if forwarded {
                return Err("ROOM_UNAVAILABLE");
            }
            let (target, proof) = app.target(&owner).ok_or("ROOM_UNAVAILABLE")?;
            return match proof {
                None => relay(ws, &target, text.to_string(), true).await,
                Some(proof) => {
                    relay_checked(ws, &target, text.to_string(), true, Some(proof), None).await
                }
            }
            .map_err(|_| "ROOM_UNAVAILABLE");
        }
    }
    // The original owner may have released its lease after admission.
    // Never turn relay authority into permission to host a larger game.
    if let (Some(room), Some(host)) = (layout, app.layout)
        && room.player_count > host.player_count
    {
        return Err("ROOM_UNAVAILABLE");
    }
    let settings = match layout {
        Some(room) => app
            .hub
            .settings
            .with_layout(room)
            .map_err(|_| "ROOM_UNAVAILABLE")?,
        None => app.hub.settings.clone(),
    };
    if observe {
        // Keep the node socket limit, owner check and bounded room inbox.
        // A single committed view never creates a live spectator session.
        let (tx, rx) = tokio::sync::oneshot::channel();
        matches::enter(
            app,
            id,
            settings,
            Message::Observe(tx),
            generation.as_deref(),
        )
        .await
        .ok_or("ROOM_UNAVAILABLE")?;
        let view = timeout(DEADLINE, rx)
            .await
            .ok()
            .and_then(Result::ok)
            .ok_or("ROOM_UNAVAILABLE")?;
        return send(ws, view).await;
    }
    let (output, mut rx) = room::output::channel();
    let connection = rand::random();
    let (grant, mut granted) = tokio::sync::oneshot::channel::<room::Grant>();
    let inbox = matches::enter(
        app,
        id,
        settings,
        Message::Join {
            connection,
            seat,
            output,
            grant,
        },
        generation.as_deref(),
    )
    .await
    .ok_or("ROOM_UNAVAILABLE")?;
    // Read commands only after the room accepted the join, and only while
    // holding credit of this seat. Without credit the socket is not read, so
    // TCP holds the sender back while views and receipts keep flowing.
    let mut waiting = true;
    let mut credit: Option<Arc<tokio::sync::Semaphore>> = None;
    let mut permit = None;
    let result=async{
        loop {
            tokio::select!{
                message=rx.recv()=>{
                    let value=message.ok_or("ROOM_UNAVAILABLE")?;
                    let last=value["type"]=="error";
                    send_room(app,ws,value).await?;
                    if last{return Ok(())}
                }
                reply=&mut granted, if waiting=>{
                    waiting=false;
                    credit=reply.ok().map(|g|g.credit);
                }
                acquired=async{credit.clone()?.acquire_owned().await.ok()}, if credit.is_some() && permit.is_none()=>{
                    permit=Some(acquired.ok_or("ROOM_UNAVAILABLE")?);
                }
                message=ws.next(), if permit.is_some()=>match message{
                    Some(Ok(Ws::Text(s)))=>{
                        let arrival=app.timings.as_ref().map(|r|r.arrive(s.len()));
                        let input=serde_json::from_str(&s).map_err(|_|"INVALID_COMMAND")?;
                        let credit=permit.take().ok_or("ROOM_UNAVAILABLE")?;
                        if inbox.input.send(Message::Input(connection,input,credit,arrival.map(crate::timings::Arrival::ready))).await.is_err(){
                            // The room may already have queued MATCH_CLOSED. Drain its
                            // output before treating an unexpected EOF as unavailable.
                            return loop {
                                let value=rx.recv().await.ok_or("ROOM_UNAVAILABLE")?;
                                let last=value["type"]=="error";
                                send_room(app,ws,value).await?;
                                if last {break Ok(())}
                            };
                        }
                    },
                    Some(Ok(Ws::Ping(_)|Ws::Pong(_)))=>{},
                    Some(Ok(Ws::Binary(_)))=>return Err("INVALID_COMMAND"),
                    _=>return Ok(()),
                }
            }
        }
    }.await;
    // The leave follows this session's commands in the same queue. A join the
    // room has not answered yet is awaited, so its leave cannot overtake it.
    if waiting {
        credit = granted.await.ok().map(|g| g.credit);
    }
    if credit.is_some() {
        let _ = inbox.input.send(Message::Leave(connection)).await;
    }
    result
}

// Explicit peers take precedence over signed local discoveries. The owner authenticates
// the original join again. No peer is allowed to forward a second time.
pub(crate) async fn relay(
    ws: &mut WebSocket,
    target: &str,
    join: String,
    forwarded: bool,
) -> Result<()> {
    relay_checked(ws, target, join, forwarded, None, None).await
}

type PeerSocket =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;
async fn relay_checked(
    ws: &mut WebSocket,
    target: &str,
    join: String,
    forwarded: bool,
    proof: Option<discovery::Proof<'_>>,
    managed_key: Option<&str>,
) -> Result<()> {
    let mut req = format!("ws://{target}/v1/socket").into_client_request()?;
    if forwarded {
        req.headers_mut().insert("x-egs-forwarded", "1".parse()?);
    }
    let key = req.headers()[header::SEC_WEBSOCKET_KEY].clone();
    let limits = tokio_tungstenite::tungstenite::protocol::WebSocketConfig::default()
        .max_message_size(Some(crate::wire::VIEW_LIMIT))
        .max_frame_size(Some(crate::wire::VIEW_LIMIT));
    let (peer, response) = timeout(
        DEADLINE,
        // Relay commands immediately, even when a previous frame is still unacknowledged.
        tokio_tungstenite::connect_async_with_config(req, Some(limits), true),
    )
    .await??;
    if let Some(proof) = proof {
        proof.check(&key, response.headers())?;
    }
    if let Some(local_key) = managed_key {
        ensure!(
            response.headers().get("x-egs-local") == Some(&fleet::proof(local_key, &key)),
            "Local node changed"
        );
    }
    relay_stream(ws, peer, join).await
}

async fn relay_stream(ws: &mut WebSocket, mut peer: PeerSocket, join: String) -> Result<()> {
    timeout(DEADLINE, peer.send(Peer::Text(join.into()))).await??;
    loop {
        tokio::select! {
            message=ws.next()=>match message{
                Some(Ok(Ws::Text(s)))=>timeout(DEADLINE,peer.send(Peer::Text(s.to_string().into()))).await??,
                Some(Ok(Ws::Binary(_)))=>{
                    send(ws,error("INVALID_COMMAND")).await.map_err(anyhow::Error::msg)?;
                    break;
                }
                Some(Ok(Ws::Ping(_)|Ws::Pong(_)))=>{},
                _=>break,
            },
            message=peer.next()=>match message{
                Some(Ok(Peer::Text(s)))=>timeout(DEADLINE,ws.send(Ws::Text(s.to_string().into()))).await??,
                Some(Ok(Peer::Ping(_)|Peer::Pong(_)))=>{},
                _=>break,
            }
        }
    }
    Ok(())
}

fn game_listener(
    listener: TcpListener,
) -> impl axum::serve::Listener<Io = tokio::net::TcpStream, Addr = std::net::SocketAddr> {
    use axum::serve::ListenerExt;
    listener.tap_io(|socket| {
        // A move publishes its view immediately followed by its receipt.
        // Waiting for the peer's delayed ACK here stalls the next input.
        if let Err(err) = socket.set_nodelay(true) {
            eprintln!("Could not enable TCP_NODELAY on game socket: {err}");
        }
    })
}

#[tokio::test]
async fn accepted_game_sockets_disable_nagle_before_the_first_view() -> Result<()> {
    use axum::serve::Listener;
    let mut listener = game_listener(TcpListener::bind("127.0.0.1:0").await?);
    let client = tokio::net::TcpStream::connect(listener.local_addr()?).await?;
    let (server, _) = listener.accept().await;
    assert_eq!(server.peer_addr()?, client.local_addr()?);
    assert!(server.nodelay()?);
    Ok(())
}

pub async fn serve(root: &Path, mut rules: Rules, args: Listen, dev: bool) -> Result<()> {
    ensure!(!dev || args.bind.is_loopback(), "dev must use loopback");
    ensure!(
        !args.discover || (!dev && args.bind == std::net::Ipv4Addr::LOCALHOST),
        "--discover requires serve on 127.0.0.1"
    );
    ensure!(
        valid_id(&args.node_id) && valid_id(&args.room_id),
        "Invalid identifier"
    );
    let mut peers = HashMap::new();
    for entry in &args.peer {
        let (key, address) = entry
            .split_once('=')
            .context("Expected peer id=host:port")?;
        let authority = address.parse::<axum::http::uri::Authority>()?;
        ensure!(
            valid_id(key)
                && key != args.node_id
                && !address.contains('@')
                && authority.port_u16().is_some()
                && peers.insert(key.to_owned(), address.to_owned()).is_none(),
            "Invalid peer"
        );
    }
    let settings = args.options.settings(root, &rules)?;
    let settings = if args.room.legacy(&settings, args.bots)? {
        settings
    } else {
        args.room.configure(settings)?
    };
    let layout = settings.layout()?;
    let bots = if layout.is_some() {
        0
    } else {
        u8::try_from(settings.profile()?.bots.len())?
    };
    ensure!(
        args.spectators == 1 && args.bots.unwrap_or(bots) == bots,
        "Expected {bots} fixed bots and one spectator invitation. Use --min-players to fill vacant seats"
    );
    let ancestor = args.wing_origin.as_deref().unwrap_or("'none'");
    if args.wing_origin.is_some() {
        ensure!(
            dev && ancestor
                .strip_prefix("http://127.0.0.1:")
                .and_then(|v| v.parse::<u16>().ok())
                .is_some_and(|port| port > 0),
            "Invalid Wing preview origin"
        );
    }
    let policy = format!(
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors {ancestor}; base-uri 'none'"
    );
    ensure!(
        !args.match_timings || (!dev && settings.game == "quest"),
        "--match-timings requires a Quest serve host"
    );
    let mesh_child = std::env::var("EGS_MANAGED_CHILD").as_deref() == Ok("1")
        && std::env::var("EGS_MESH_CHILD").as_deref() == Ok("1");
    let rule_workers = if let Some(pin) = &args.stateless_rules_sha256 {
        ensure!(
            !dev && !args.discover
                && args.peer.is_empty()
                && (std::env::var_os("EGS_DATABASE_URL").is_none()
                    || (mesh_child && args.turn_tables.is_some())),
            "--stateless-rules-sha256 requires standalone serve or a managed mesh table"
        );
        rules.configure_stateless_workers(args.rule_workers, pin)?
    } else {
        rules.configure_workers(args.rule_workers)?
    };
    let tables = room::turn_tables::TurnTables::configure(args.turn_tables, args.turn_memory_mib)?;
    if tables.is_some() {
        ensure!(
            args.stateless_rules_sha256.is_some()
                && rule_workers > 0
                && settings.game == "quest"
                && layout.is_some_and(|l| l.player_count == 4 && l.min_players == 4),
            "--turn-tables requires a pinned standalone Quest pool with four required seats"
        );
    }
    let mut worker = rules.spawn()?;
    let first = worker
        .step(
            &settings,
            None,
            &Input::new("system", "init", json!({})),
            1,
            0,
        )
        .await?
        .map_err(|code| anyhow::anyhow!("Invalid game: {code}"))?;
    if tables.is_some() {
        ensure!(
            settings.turn_action_v1.is_none()
                && settings.config["turnScheduleV1"] == "events"
                && first.state["refereeV1"].is_object(),
            "--turn-tables requires turnScheduleV1=events and a refereeV1 rule without turnActionV1"
        );
    }
    drop(worker);
    let secret = match std::env::var("EGS_SECRET") {
        Ok(v) => v,
        Err(_) if dev => format!(
            "{:032x}{:032x}",
            rand::random::<u128>(),
            rand::random::<u128>()
        ),
        _ => String::new(),
    };
    ensure!(
        secret.len() >= 32,
        "Provide a strong EGS_SECRET (32 bytes minimum)"
    );
    let admin = if dev {
        None
    } else {
        let key = std::env::var("EGS_ADMIN_KEY")?;
        ensure!(
            key.len() >= 32 && key != secret,
            "Use a separate EGS_ADMIN_KEY (32 bytes minimum)"
        );
        Some(key)
    };
    let managed = std::env::var("EGS_MANAGED_CHILD").as_deref() == Ok("1");
    let database = match std::env::var("EGS_DATABASE_URL") {
        Ok(url) => Some(
            Cluster::connect_profile(
                &url,
                &format!("{}@{:032x}", args.node_id, rand::random::<u128>()),
                mesh_child,
                tables.map(|_| secret.as_str()),
            )
            .await?,
        ),
        Err(_) => None,
    };
    if let Some(db) = &database {
        db.start_keeper();
    }
    ensure!(
        database.is_some() || peers.is_empty(),
        "Peer routing requires EGS_DATABASE_URL"
    );
    if let Some(dir) = &args.record_dir {
        ensure!(
            database.is_none(),
            "Use export-replay for database-backed rooms"
        );
        std::fs::create_dir_all(dir)?;
    }
    let listener = TcpListener::bind((args.bind, args.port)).await?;
    let address = listener.local_addr()?;
    let port = address.port();
    let assets = crate::project::assets(root)?;
    let bot = crate::model::BotAdapter::from_env()?;
    ensure!(
        tables.is_none() || bot.is_none(),
        "--turn-tables uses the external referee for decisions"
    );
    let hub = Arc::new(Hub {
        player_seats: Default::default(),
        turn_tables: tables,
        bot,
        settings,
        rules,
        database,
        recordings: args.record_dir,
        actors: Mutex::default(),
    });
    let (parent, disconnected) = tokio::sync::oneshot::channel();
    if managed {
        ensure!(
            !dev && args.bind == std::net::Ipv4Addr::LOCALHOST,
            "Invalid managed child"
        );
        // The parent alone owns the input pipe. Its disappearance also stops children on Windows.
        std::thread::spawn(move || {
            let _ = std::io::copy(&mut std::io::stdin().lock(), &mut std::io::sink());
            let _ = parent.send(());
        });
    }
    let app = Arc::new(Gateway {
        managed,
        timings: args.match_timings.then(crate::timings::Recorder::new),
        rule_workers,
        hub,
        port,
        secret,
        admin,
        node: args.node_id,
        peers,
        capacity: Arc::new(Semaphore::new(
            tables.map_or(capacity::SOCKET_LIMIT, |p| p.sockets()),
        )),
        waiting: capacity::Waiting::new(capacity::WAITING_LIMIT),
        rejected: Default::default(),
        discovery: args.discover.then(discovery::Directory::default),
        policy,
        layout,
        layout_table: Mutex::default(),
        assets,
    });
    if args.discover {
        app.start_discovery().await?;
    }
    if dev {
        if layout.is_some() {
            let stored = app
                .reserve(&args.room_id, None)
                .await
                .map_err(|_| anyhow::anyhow!("Cannot reserve preview room"))?;
            ensure!(
                stored == layout,
                "Preview layout does not match the reserved room"
            );
        }
        let mut issued = app.issue(&args.room_id, layout);
        for seat in layout.unwrap_or(LEGACY).invitations() {
            let ticket = issued["tickets"][seat].as_str().unwrap();
            issued["links"][seat] = format!(
                "http://{address}/?roomId={}&game={}#ticket={ticket}",
                args.room_id, app.hub.settings.game
            )
            .into();
        }
        println!("{issued}");
    } else {
        println!(
            "{}",
            json!({"version":1,"port":port,"nodeId":app.node,"game":app.hub.settings.game})
        );
    }
    let router = Router::new()
        .route("/v1/admin/capacity", get(capacity::read))
        .route("/v1/admin/timings", post(timings_page))
        .route("/v1/admin/drain", post(capacity::drain))
        .route("/v1/admin/matches/referee", post(referee::handle))
        .route("/v1/admin/matches/open", post(matches::open))
        .route("/v1/admin/matches/grant", post(matches::grant))
        .route("/v1/admin/matches/status", post(matches::status))
        .route("/v1/admin/matches/close", post(matches::close))
        .route("/v1/admin/matches/rotate", post(matches::rotate))
        .route("/v1/rooms", post(create))
        .route("/v1/grants", post(grant))
        .route("/v1/session", post(exchange))
        .route_layer(axum::middleware::map_response(no_store))
        .route("/healthz", get(health))
        .route("/v1/socket", get(upgrade))
        .fallback(get(asset))
        .with_state(app);
    // Return through main on EOF so the runtime drops room tasks, workers and
    // their private rule snapshot even when the supervisor crashed.
    tokio::select! {
        result = axum::serve(game_listener(listener), router) => result?,
        _ = disconnected, if managed => {}
    }
    Ok(())
}
