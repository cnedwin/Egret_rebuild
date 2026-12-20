// SPDX-License-Identifier: Apache-2.0
//! A single loopback entry point for local game processes. Only operator
//! requests allocate routes. A socket cannot choose a node or change capacity.
mod guard;
mod host_pressure;
mod mesh;
mod node;
mod scheduler;
mod tables;
use super::*;
use axum::{body::Body, http::HeaderValue};
use credentials::Claim;
use hmac::{Hmac, Mac};
use node::{Node, Process, rpc};
use scheduler::lock;
use std::{collections::BTreeMap, time::Instant};

const CAPACITY: &str = "/v1/admin/capacity";
const SCALE: &str = "/v1/admin/scale";
const UNAVAILABLE: StatusCode = StatusCode::SERVICE_UNAVAILABLE;

#[derive(clap::Args)]
#[group(id = "FleetOptions")]
pub struct Options {
    #[command(flatten)]
    game: Game,
    #[command(flatten)]
    room: crate::layout::Options,
    #[arg(long, default_value_t = 8787)]
    port: u16,
    #[arg(long,default_value_t=1,value_parser=clap::value_parser!(u8).range(1..=16))]
    nodes: u8,
    #[arg(long,default_value_t=4,value_parser=clap::value_parser!(u8).range(1..=16))]
    max_nodes: u8,
    #[arg(long,default_value_t=64,value_parser=clap::value_parser!(u8).range(1..=64))]
    rooms_per_node: u8,
    #[arg(long)]
    rule_workers: Option<usize>,
    /// Authorize this exact audited build of stateless table rules.
    #[arg(long, requires = "turn_tables")]
    stateless_rules_sha256: Option<String>,
    /// Use a dedicated mesh for event-driven four-seat Quest tables.
    #[arg(long, requires_all=["mesh","rule_workers","stateless_rules_sha256"], conflicts_with="rooms_per_node")]
    turn_tables: Option<usize>,
    #[arg(long, requires = "turn_tables")]
    turn_memory_mib: Option<usize>,
    #[arg(skip)]
    tables: Option<room::turn_tables::TurnTables>,
    /// Enable automatic local resizing within the configured upper bound.
    #[arg(long)]
    auto: bool,
    /// Start with one node. Protect the Linux host while scaling and admitting new rooms.
    #[arg(long, conflicts_with = "auto")]
    adaptive: bool,
    /// Dedicated peer-only address on an encrypted private network.
    #[arg(long, requires = "host_id")]
    mesh: Option<std::net::SocketAddrV4>,
    /// Stable name of this machine within a mesh.
    #[arg(long, requires = "mesh")]
    host_id: Option<String>,
    /// Exact additional browser game origin for WebSocket failover. No wildcards.
    #[arg(long,value_parser=browser_origin)]
    game_origin: Option<String>,
    #[arg(skip)]
    incarnation: Option<String>,
}

impl Options {
    fn socket_limit(&self) -> usize {
        self.tables.map_or(capacity::SOCKET_LIMIT, |p| p.sockets())
    }
    fn room_limit(&self) -> usize {
        self.tables
            .map_or(self.rooms_per_node as usize, |p| p.rooms)
    }
    fn fleet_sockets(&self) -> usize {
        usize::from(self.max_nodes) * self.socket_limit()
    }
}
#[derive(clap::Args)]
pub struct Target {
    #[arg(long, default_value_t = 8787)]
    port: u16,
    #[arg(long)]
    json: bool,
}
#[derive(clap::Args)]
pub struct Scale {
    #[command(flatten)]
    pub target: Target,
    #[arg(long,value_parser=clap::value_parser!(u8).range(1..=16))]
    pub nodes: u8,
}
fn admin() -> Result<String> {
    let key = std::env::var("EGS_ADMIN_KEY")?;
    ensure!(
        (32..=4096).contains(&key.len()) && key.bytes().all(|c| c.is_ascii_graphic()),
        "Set a printable EGS_ADMIN_KEY (32–4096 bytes)"
    );
    Ok(key)
}
impl Target {
    // A 256-host summary can exceed one game view. Only this loopback CLI
    // read has a larger bound. Keep child and peer transports unchanged.
    async fn capacity(&self, key: &str) -> Result<(StatusCode, Value)> {
        timeout(DEADLINE, async {
            let io =
                tokio::net::TcpStream::connect((std::net::Ipv4Addr::LOCALHOST, self.port)).await?;
            let (mut tx, connection) =
                hyper::client::conn::http1::handshake(hyper_util::rt::TokioIo::new(io)).await?;
            tokio::spawn(connection);
            let request = Request::builder()
                .uri(CAPACITY)
                .header(header::HOST, format!("127.0.0.1:{}", self.port))
                .header(header::AUTHORIZATION, format!("Bearer {key}"))
                .body(Body::empty())?;
            let response = tx.send_request(request).await?;
            let status = response.status();
            if !status.is_success() {
                return Ok((status, Value::Null));
            }
            let bytes = to_bytes(Body::new(response.into_body()), 512 * 1024).await?;
            Ok((status, serde_json::from_slice(&bytes)?))
        })
        .await?
    }

    pub async fn call(&self, nodes: Option<u8>) -> Result<()> {
        let key = admin()?;
        let (status, result) = if let Some(n) = nodes {
            let body = Bytes::from(json!({"nodes":n}).to_string());
            rpc(self.port, &key, SCALE, Some(body), None).await?
        } else {
            self.capacity(&key).await?
        };
        ensure!(
            status == StatusCode::OK && result["version"] == 1 && result["nodes"].is_array(),
            "Fleet request failed ({status})"
        );
        if self.json {
            println!("{result}");
        } else {
            println!("{}", serde_json::to_string_pretty(&result)?);
        }
        Ok(())
    }
}
pub(super) fn proof(key: &str, challenge: &HeaderValue) -> HeaderValue {
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(key.as_bytes()).unwrap();
    mac.update(b"egs-fleet-v1/");
    mac.update(challenge.as_bytes());
    format!("{:x}", mac.finalize().into_bytes())
        .parse()
        .unwrap()
}
// Only the supervisor and its child need to correlate active rooms. Use
// a separate domain and the child's process key so samples carry no room IDs.
pub(super) fn route_tag(key: &str, id: &str) -> String {
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(key.as_bytes()).unwrap();
    mac.update(b"egs-fleet-route-v1/");
    mac.update(id.as_bytes());
    format!("{:x}", mac.finalize().into_bytes())
}

struct Route {
    tag: String,
    layout: Option<Layout>,
    node: String,
    touched: Instant,
    reserved_at: Instant,
    inflight: usize,
    active: bool,
    confirmed: bool,
    seats: usize,
    pending: bool,
}
struct Pool {
    guard: Option<guard::Guard>,
    root: Arc<PathBuf>,
    options: Arc<Options>,
    starting: bool,
    rounds: u64,
    nodes: Vec<Node>,
    routes: HashMap<String, Route>,
    route_rejections: u64,
    desired: usize,
    last_change: Instant,
    spare_since: Option<Instant>,
    build: Value,
    full_round_limit: Option<u64>,
    fixed_roster: Option<Layout>,
}
struct RouterState {
    mesh: Option<mesh::Mesh>,
    database: Option<Cluster>,
    // Plain state. Never held across a child RPC or a node start.
    pool: std::sync::Mutex<Pool>,
    port: u16,
    admin: String,
    secret: String,
    health: Value,
    permits: Arc<Semaphore>,
    waiting: Arc<capacity::Waiting>,
    assets: BTreeMap<String, Bytes>,
}
type Service = Arc<RouterState>;
impl RouterState {
    // A relay-only ingress can be carrying players with no local game rooms.
    fn router_connections(&self, limit: usize) -> usize {
        limit.saturating_sub(self.permits.available_permits())
    }

    async fn refresh(&self) {
        let at = Instant::now();
        scheduler::refresh(&self.pool).await;
        if let Some(m) = &self.mesh {
            m.refreshed(at);
        }
    }

    // For a warm route the host verifies the signed credential. For a cold
    // route verify it here too, before charging any capacity or starting a node.
    async fn destination(
        &self,
        id: &str,
        token: &str,
        grant: bool,
        fence: Option<i64>,
    ) -> Result<Arc<Process>, StatusCode> {
        let known = {
            let pool = lock(&self.pool);
            if let Some(p) = pool.lookup(id) {
                // Wait for durable booking confirmation before handing out a usable ticket.
                if pool.options.tables.is_some() && !pool.routes[id].confirmed {
                    return Err(UNAVAILABLE);
                }
                return Ok(p);
            }
            pool.routes
                .get(id)
                .filter(|r| r.confirmed)
                .map(|r| r.layout)
        };
        let layout = self.verify_token(id, token, grant, known).await?;
        self.activate(id, layout, fence).await
    }
    async fn verify_token(
        &self,
        id: &str,
        token: &str,
        grant: bool,
        known: Option<Option<Layout>>,
    ) -> Result<Option<Layout>, StatusCode> {
        let verify = |layout| {
            let credentials = Credentials {
                secret: &self.secret,
                layout,
                game: self.health["game"].as_str().unwrap(),
            };
            if grant {
                credentials.exchange(token, now_seconds()).is_some()
            } else {
                credentials.admit(id, token, now_seconds()).is_some()
            }
        };
        let layout = if self.health["room"].is_object() {
            let host =
                serde_json::from_value(self.health["room"].clone()).map_err(|_| UNAVAILABLE)?;
            if self.health["turnTables"] == true {
                if !verify(Some(host)) {
                    return Err(StatusCode::UNAUTHORIZED);
                }
                let build = self.health["buildHash"].as_str().ok_or(UNAVAILABLE)?;
                let current = self
                    .database
                    .as_ref()
                    .ok_or(UNAVAILABLE)?
                    .table_active(build, id)
                    .await
                    .map_err(|_| UNAVAILABLE)?;
                return current
                    .then_some(Some(host))
                    .ok_or(StatusCode::UNAUTHORIZED);
            }
            let signed = if grant {
                token.split_once('.').map_or("", |(_, signed)| signed)
            } else {
                token
            };
            Some(self.signed(id, signed, known, host, verify).await?)
        } else if (known.is_some() || self.database.is_some()) && verify(None) {
            None
        } else {
            return Err(StatusCode::UNAUTHORIZED);
        };
        Ok(layout)
    }
    async fn activate(
        &self,
        id: &str,
        layout: Option<Layout>,
        fence: Option<i64>,
    ) -> Result<Arc<Process>, StatusCode> {
        let mut data = json!({"roomId":id});
        if let Some(l) = layout {
            data["room"] = json!(l);
        }
        let (node, _) = self
            .assign(
                id,
                layout.map(|l| usize::from(l.player_count) + 1),
                "/v1/rooms",
                Bytes::from(data.to_string()),
                fence,
            )
            .await
            .map_err(|_| UNAVAILABLE)?;
        Ok(node)
    }
    // Verify from the token alone before any storage read: a credential of this
    // release names its layout, a 0.4.3 one is checked with the route's or the
    // host's layout and only then with one unqueued read. The stored layout
    // must be the one that signed the credential.
    async fn signed(
        &self,
        id: &str,
        token: &str,
        known: Option<Option<Layout>>,
        host: Layout,
        verify: impl Fn(Option<Layout>) -> bool,
    ) -> Result<Layout, StatusCode> {
        let claimed = match credentials::claim(token) {
            Claim::Layout(layout) => Some(layout),
            Claim::Absent => None,
            Claim::Invalid => return Err(StatusCode::UNAUTHORIZED),
        };
        let expected = claimed.or(known.flatten()).unwrap_or(host);
        if verify(Some(expected)) {
            let stored = match known {
                Some(layout) => layout,
                None => self.stored(id, false).await?,
            };
            return if stored == Some(expected) {
                Ok(expected)
            } else {
                Err(StatusCode::UNAUTHORIZED)
            };
        }
        if claimed.is_some() || known.is_some() || !credentials::current(token, now_seconds()) {
            return Err(StatusCode::UNAUTHORIZED);
        }
        let stored = self
            .stored(id, true)
            .await?
            .ok_or(StatusCode::UNAUTHORIZED)?;
        if verify(Some(stored)) {
            Ok(stored)
        } else {
            Err(StatusCode::UNAUTHORIZED)
        }
    }
    async fn stored(&self, id: &str, unqueued: bool) -> Result<Option<Layout>, StatusCode> {
        let db = self.database.as_ref().ok_or(StatusCode::UNAUTHORIZED)?;
        if unqueued {
            db.lookup(id).await
        } else {
            db.allocation(id, None).await
        }
        .map(|row| row.map(|r| r.layout))
        .map_err(|_| UNAVAILABLE)
    }
    async fn prepare_layout(
        &self,
        id: &str,
        path: &str,
        mut bytes: Bytes,
    ) -> Result<Bytes, StatusCode> {
        let (fixed, limit) = {
            let pool = lock(&self.pool);
            (
                pool.routes.get(id).and_then(|r| r.layout),
                pool.full_round_limit,
            )
        };
        let quest = self.health["game"] == "quest";
        if fixed.is_none() && !quest {
            return Ok(bytes);
        }
        // An omitted layout means the original room, even if that process
        // is gone. Decode before rewriting to reject duplicate keys.
        let supplied = if path == "/v1/grants" {
            serde_json::from_slice::<Grant>(&bytes)
                .map_err(|_| StatusCode::BAD_REQUEST)?
                .room
        } else {
            serde_json::from_slice::<Create>(&bytes)
                .map_err(|_| StatusCode::BAD_REQUEST)?
                .room
        };
        let layout = if let Some(request) = supplied {
            let room = self.health.get("room").ok_or(StatusCode::BAD_REQUEST)?;
            let host = serde_json::from_value(room.clone()).map_err(|_| UNAVAILABLE)?;
            request.validate(host)?
        } else if let Some(layout) = fixed {
            let mut data: Value =
                serde_json::from_slice(&bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
            data["room"] = json!(layout);
            bytes = Bytes::from(data.to_string());
            layout
        } else {
            return Ok(bytes);
        };
        // All Quest modes score individuals, even without a health limit.
        let different_roster =
            self.health["fixedRoster"] == true && self.health["room"] != json!(layout);
        if quest && layout.team_count != 0 {
            return Err(StatusCode::BAD_REQUEST);
        }
        if fixed.is_some_and(|prior| prior != layout) {
            return Err(StatusCode::CONFLICT);
        }
        // Cold credentials and renewals can refer to a prior build. Check
        // the lease outside the pool lock and before charging capacity.
        if different_roster || layouts::budget_conflict(layout, limit) {
            let db = self.database.as_ref().ok_or(StatusCode::BAD_REQUEST)?;
            layouts::leased_room(db, id, layout).await?;
        }
        Ok(bytes)
    }
    async fn assign(
        &self,
        id: &str,
        seats: Option<usize>,
        path: &'static str,
        bytes: Bytes,
        fence: Option<i64>,
    ) -> Result<(Arc<Process>, Value), StatusCode> {
        let bytes = self.prepare_layout(id, path, bytes).await?;
        let node = scheduler::reserve(&self.pool, id, seats).await?;
        let reply = rpc(node.port, &node.key, path, Some(bytes), Some(&node)).await;
        let (code, mut value) = reply.unwrap_or((UNAVAILABLE, Value::Null));
        let field = if path == "/v1/grants" {
            "managedLayout"
        } else {
            "room"
        };
        let layout = serde_json::from_value::<Layout>(value[field].clone()).ok();
        if let Some(object) = value.as_object_mut() {
            object.remove("managedLayout");
        }
        let valid = code == StatusCode::OK && layout.is_some() == self.health["room"].is_object();
        // Confirm this exact booking before making the local reservation
        // durable. An old response must not occupy a replacement child's slot.
        let confirmed = if valid && let Some(mesh) = &self.mesh {
            mesh.confirm(id, &node, fence).await.is_ok()
        } else {
            valid
        };
        lock(&self.pool).settle(id, &node, confirmed, layout);
        if !valid {
            return Err(if code.is_success() { UNAVAILABLE } else { code });
        }
        if !confirmed {
            return Err(UNAVAILABLE);
        }
        Ok((node, value))
    }
    fn check(&self, headers: &HeaderMap) -> Result<(), StatusCode> {
        let c = Credentials {
            secret: &self.secret,
            game: self.health["game"].as_str().unwrap(),
            layout: None,
        };
        if c.admin_matches(&self.admin, bearer(headers)?) {
            Ok(())
        } else {
            Err(StatusCode::UNAUTHORIZED)
        }
    }
}
async fn operator(s: &Service, request: Request, limit: usize) -> Result<Bytes, StatusCode> {
    s.check(request.headers())?;
    if request.uri().query().is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    timeout(DEADLINE, to_bytes(request.into_body(), limit))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::BAD_REQUEST)
}
async fn read(State(s): State<Service>, request: Request) -> Result<Json<Value>, StatusCode> {
    operator(&s, request, 0).await?;
    if let Some(m) = &s.mesh {
        return m.capacity(&s).await.map(Json);
    }
    s.refresh().await;
    Ok(Json(lock(&s.pool).report()))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Count {
    nodes: usize,
}
async fn scale(State(s): State<Service>, request: Request) -> Result<Json<Value>, StatusCode> {
    let bytes = operator(&s, request, 128).await?;
    let Count { nodes } = serde_json::from_slice(&bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
    if !(1..=usize::from(lock(&s.pool).options.max_nodes)).contains(&nodes) {
        return Err(StatusCode::BAD_REQUEST);
    }
    s.refresh().await;
    scheduler::resize(&s.pool, nodes, true)
        .await
        .map_err(|_| UNAVAILABLE)?;
    Ok(Json(lock(&s.pool).report()))
}
async fn policy(State(s): State<Service>, request: Request) -> Result<Json<Value>, StatusCode> {
    let bytes = operator(&s, request, 1024).await?;
    let next: guard::Policy =
        serde_json::from_slice(&bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
    if !next.valid() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut pool = lock(&s.pool);
    if pool.starting {
        return Err(StatusCode::CONFLICT);
    }
    let guard = pool.guard.as_mut().ok_or(StatusCode::CONFLICT)?;
    if !guard.configure(next) {
        return Err(StatusCode::CONFLICT);
    }
    Ok(Json(guard.report()))
}
async fn issue(State(s): State<Service>, request: Request) -> Result<Json<Value>, StatusCode> {
    let path = if request.uri().path() == "/v1/grants" {
        "/v1/grants"
    } else {
        "/v1/rooms"
    };
    let bytes = operator(&s, request, 1024).await?;
    if s.health["turnTables"] == true {
        return Err(StatusCode::CONFLICT);
    }
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
    let id = data["roomId"]
        .as_str()
        .filter(|id| valid_id(id))
        .ok_or(StatusCode::BAD_REQUEST)?;
    let mut fence = None;
    if let Some(m) = &s.mesh {
        let (peer, version) = m.place(id, true).await?;
        fence = version;
        if let Some(peer) = peer {
            let mut value = m.call(&peer, path, bytes).await?;
            if path == "/v1/rooms" {
                value["port"] = json!(s.port);
            }
            return Ok(Json(value));
        }
    }
    issue_here(&s, id, path, bytes, &data, fence).await
}
async fn issue_here(
    s: &Service,
    id: &str,
    path: &'static str,
    bytes: Bytes,
    data: &Value,
    fence: Option<i64>,
) -> Result<Json<Value>, StatusCode> {
    if s.health["turnTables"] == true {
        return Err(StatusCode::CONFLICT);
    }
    let seats = data["room"]["playerCount"]
        .as_u64()
        .filter(|n| *n <= 32)
        .map(|n| n as usize + 1);
    let (_, mut value) = s.assign(id, seats, path, bytes, fence).await?;
    if path == "/v1/rooms" {
        value["port"] = json!(s.port);
    }
    Ok(Json(value))
}
async fn exchange(State(s): State<Service>, request: Request) -> Result<Json<Value>, StatusCode> {
    let (parts, body) = request.into_parts();
    let grant = bearer(&parts.headers)?;
    let (id, _) = grant
        .split_once('.')
        .filter(|(id, _)| valid_id(id) && grant.len() <= 512)
        .ok_or(StatusCode::UNAUTHORIZED)?;
    if parts.uri.query().is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    timeout(DEADLINE, to_bytes(body, 0))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    let mut fence = None;
    if let Some(m) = &s.mesh {
        s.verify_token(id, grant, true, None).await?;
        let (peer, version) = m.place(id, true).await?;
        fence = version;
        if let Some(peer) = peer {
            return Ok(Json(
                m.call(
                    &peer,
                    "/v1/session",
                    Bytes::copy_from_slice(grant.as_bytes()),
                )
                .await?,
            ));
        }
    }
    exchange_here(&s, id, grant, fence).await
}
async fn exchange_here(
    s: &Service,
    id: &str,
    grant: &str,
    fence: Option<i64>,
) -> Result<Json<Value>, StatusCode> {
    let node = s.destination(id, grant, true, fence).await?;
    let (code, result) = rpc(
        node.port,
        grant,
        "/v1/session",
        Some(Bytes::new()),
        Some(&node),
    )
    .await
    .map_err(|_| UNAVAILABLE)?;
    if code != StatusCode::OK {
        return Err(code);
    }
    Ok(Json(result))
}
async fn route(
    s: &Service,
    ws: &mut WebSocket,
    mut wait: capacity::Wait,
    forwarded: bool,
) -> Admission {
    let text = wait.join(ws).await?;
    let join: Join = serde_json::from_str(&text).map_err(|_| "INVALID_JOIN")?;
    if !valid_id(&join.room_id)
        || join.game != s.health["game"]
        || join.version != 1
        || !matches!(join.r#type.as_str(), "join" | "observe")
    {
        return Err("INVALID_JOIN");
    }
    let mut fence = None;
    if let Some(m) = &s.mesh {
        // Check the credential before reserving a shared route or selecting a peer.
        wait.verify(async {
            s.verify_token(&join.room_id, &join.ticket, false, None)
                .await
                .map_err(|code| {
                    if code == UNAVAILABLE {
                        "ROOM_UNAVAILABLE"
                    } else {
                        "INVALID_TICKET"
                    }
                })
        })
        .await?;
        let (peer, version) = m
            .place(&join.room_id, !forwarded)
            .await
            .map_err(|_| "ROOM_UNAVAILABLE")?;
        fence = version;
        if let Some(peer) = peer {
            if forwarded {
                return Err("ROOM_UNAVAILABLE");
            }
            let _permit = s
                .permits
                .clone()
                .try_acquire_owned()
                .map_err(|_| "ROOM_UNAVAILABLE")?;
            drop(wait);
            let stream = timeout(DEADLINE, m.open(&peer, "/v1/socket"))
                .await
                .map_err(|_| "ROOM_UNAVAILABLE")?
                .map_err(|_| "ROOM_UNAVAILABLE")?;
            return relay_stream(ws, stream, text.to_string())
                .await
                .map_err(|_| "ROOM_UNAVAILABLE");
        }
    }
    let node = s
        .destination(&join.room_id, &join.ticket, false, fence)
        .await
        .map_err(|status| {
            if status == UNAVAILABLE {
                "ROOM_UNAVAILABLE"
            } else {
                "INVALID_TICKET"
            }
        })?;
    let _permit = s
        .permits
        .clone()
        .try_acquire_owned()
        .map_err(|_| "ROOM_UNAVAILABLE")?;
    drop(wait);
    relay_checked(
        ws,
        &format!("127.0.0.1:{}", node.port),
        text.to_string(),
        false,
        None,
        Some(&node.key),
    )
    .await
    .map_err(|_| "ROOM_UNAVAILABLE")
}
fn browser_origin(value: &str) -> Result<String, String> {
    let invalid = || "Expected an HTTPS origin or loopback development origin".to_owned();
    let uri: Uri = value.parse().map_err(|_| invalid())?;
    let host = uri.host().ok_or_else(invalid)?;
    let scheme = uri.scheme_str().ok_or_else(invalid)?;
    let authority = uri.authority().ok_or_else(invalid)?;
    if (scheme != "https"
        && !(scheme == "http" && matches!(host, "localhost" | "127.0.0.1" | "[::1]")))
        || authority.as_str().contains(['@', '*'])
        || value != format!("{scheme}://{authority}")
    {
        return Err(invalid());
    }
    Ok(value.to_owned())
}

async fn socket(State(s): State<Service>, headers: HeaderMap, ws: WebSocketUpgrade) -> Response {
    let allowed = lock(&s.pool)
        .options
        .game_origin
        .as_deref()
        .is_some_and(|origin| headers.get(header::ORIGIN).is_some_and(|v| v == origin));
    if headers.get_all(header::ORIGIN).iter().count() > 1 || (!same_origin(&headers) && !allowed) {
        return StatusCode::FORBIDDEN.into_response();
    }
    // As on a node, a socket waits outside the fleet's connections until it
    // has a route; the node it reaches verifies a warm route's credential.
    if s.permits.available_permits() == 0 {
        return UNAVAILABLE.into_response();
    }
    ws.max_frame_size(CAP)
        .max_message_size(CAP)
        .on_upgrade(move |mut socket| async move {
            let wait = s.waiting.enter();
            if let Err(code) = route(&s, &mut socket, wait, false).await {
                let _ = send(&mut socket, error(code)).await;
            }
            let _ = timeout(DEADLINE, socket.close()).await;
        })
}

async fn stop_signal() {
    #[cfg(unix)]
    {
        let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("SIGTERM");
        tokio::select! {_=term.recv()=>{},_=tokio::signal::ctrl_c()=>{}}
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}

pub async fn run(root: PathBuf, mut options: Options) -> Result<()> {
    let admin = admin()?;
    let secret = std::env::var("EGS_SECRET")?;
    ensure!(
        secret.len() >= 32 && admin != secret,
        "Set a separate EGS_SECRET (32 bytes minimum)"
    );
    ensure!(
        options.nodes <= options.max_nodes,
        "--nodes exceeds --max-nodes"
    );
    let adaptive = options.adaptive;
    if adaptive {
        ensure!(
            cfg!(target_os = "linux"),
            "--adaptive needs Linux host metrics"
        );
        ensure!(options.nodes == 1, "--adaptive starts one process");
    }
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, options.port)).await?;
    let port = listener.local_addr()?.port();
    let desired = usize::from(options.nodes);
    options.tables =
        room::turn_tables::TurnTables::configure(options.turn_tables, options.turn_memory_mib)?;
    let turn_tables = options.tables.is_some();
    let limit = options.fleet_sockets();
    let waiting = capacity::Waiting::new(usize::from(options.max_nodes) * capacity::WAITING_LIMIT);
    let assets = crate::project::assets(&root)?;
    // Install the schema once before any child starts, so children never race
    // each other through first-boot DDL.
    let database = match std::env::var("EGS_DATABASE_URL") {
        Ok(url) => Some(
            Cluster::connect_profile(
                &url,
                "fleet-router",
                false,
                turn_tables.then_some(secret.as_str()),
            )
            .await?,
        ),
        Err(_) => None,
    };
    let peer = mesh::bind(&mut options, database.as_ref()).await?;
    let pool = std::sync::Mutex::new(Pool {
        root: Arc::new(root),
        guard: adaptive.then(guard::Guard::default),
        options: Arc::new(options),
        starting: false,
        rounds: 0,
        nodes: vec![],
        routes: HashMap::new(),
        route_rejections: 0,
        desired,
        last_change: Instant::now(),
        spare_since: None,
        build: Value::Null,
        full_round_limit: None,
        fixed_roster: None,
    });
    scheduler::resize(&pool, desired, false).await?;
    let first = lock(&pool).nodes[0].sample.clone();
    let mut health = json!({"version":1,"port":port,"nodeId":"fleet","game":first["game"],"buildHash":first["buildHash"],"ruleWorkers":first["ruleWorkers"]});
    if turn_tables {
        health["turnTables"] = true.into();
    }
    if first["room"].is_object() {
        health["room"] = first["room"].clone();
    }
    if first["fixedRoster"] == true {
        health["fixedRoster"] = true.into();
    }
    if let Some(limit) = lock(&pool).full_round_limit {
        health["fullRoundLimit"] = limit.into();
    }
    let mesh = mesh::Mesh::new(&lock(&pool), &health, &secret, database.as_ref())?;
    let s = Arc::new(RouterState {
        mesh,
        database,
        pool,
        port,
        admin,
        secret,
        health,
        permits: Arc::new(Semaphore::new(limit)),
        waiting,
        assets,
    });
    let router = Router::new()
        .route(CAPACITY, get(read))
        .route(SCALE, post(scale))
        .route("/v1/admin/host-drain", post(mesh::drain))
        .route("/v1/admin/host-policy", post(policy))
        .route(
            "/healthz",
            get(|State(s): State<Service>| async move { Json(s.health.clone()) }),
        )
        .route("/v1/admin/matches/{operation}", post(tables::handle))
        .route("/v1/rooms", post(issue))
        .route("/v1/grants", post(issue))
        .route("/v1/session", post(exchange))
        .route("/v1/socket", get(socket))
        .fallback(get(|State(s): State<Service>, uri: Uri| async move {
            asset_response(&s.assets, DEFAULT_POLICY, uri)
        }))
        .layer(axum::middleware::map_response(no_store))
        .with_state(s.clone());
    if let Some(mesh) = &s.mesh {
        mesh.advertise(&s).await?;
    }
    println!("{}", s.health);
    let maintenance = async {
        let mut sampler = host_pressure::HostPressure::default();
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            // Probe off the async reactor and outside the scheduler lock. A stalled
            // probe expires automatically, without blocking existing room traffic.
            if adaptive {
                let measured_at = Instant::now();
                let (returned, reading) = tokio::task::spawn_blocking(move || {
                    let reading = sampler.sample();
                    (sampler, reading)
                })
                .await
                .unwrap_or_default();
                sampler = returned;
                if let Some(g) = lock(&s.pool).guard.as_mut() {
                    g.record_at(measured_at, reading);
                }
            }
            s.refresh().await;
            if let Err(err) = scheduler::reconcile(&s.pool).await {
                eprintln!("Fleet resize deferred: {err}");
            }
        }
    };
    let result = tokio::select! {
        result=axum::serve(game_listener(listener),router)=>result,
        result=mesh::serve(peer,s.clone())=>result,
        _=maintenance=>Ok(()),
        _=stop_signal()=>Ok(()),
    };
    let processes: Vec<_> = lock(&s.pool)
        .nodes
        .iter()
        .map(|n| n.process.clone())
        .collect();
    futures_util::future::join_all(processes.iter().map(|p| p.stop())).await;
    Ok(result?)
}
