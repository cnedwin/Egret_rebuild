// SPDX-License-Identifier: Apache-2.0
//! Optional placement between fleets over a trusted, encrypted private network.
//! Only the loopback operator can change local policy. Peers can deliver one
//! room request to its selected host, never relay that request a second time.
mod health;
use super::*;
use crate::cluster::fleet::{Destination, Offer};
use std::net::SocketAddrV4;

pub(super) struct Mesh {
    db: Cluster,
    group: String,
    local: Destination,
    secret: String,
    links: Mutex<health::Reachability>,
    draining: Mutex<bool>,
    handshakes: Arc<Semaphore>,
}

fn private(addr: SocketAddrV4) -> bool {
    addr.ip().is_private() || addr.ip().is_loopback()
}

pub(super) async fn bind(opt: &mut Options, db: Option<&Cluster>) -> Result<Option<TcpListener>> {
    let Some(address) = opt.mesh else {
        return Ok(None);
    };
    ensure!(
        private(address) && opt.host_id.as_deref().is_some_and(valid_id),
        "Use a private IPv4 mesh address and a stable host ID"
    );
    let db = db.context("Mesh requires EGS_DATABASE_URL")?;
    let listener = TcpListener::bind(address).await?;
    opt.mesh
        .as_mut()
        .unwrap()
        .set_port(listener.local_addr()?.port());
    opt.incarnation = Some(format!("{:032x}", rand::random::<u128>()));
    if opt.turn_tables.is_some() {
        // The table installer also prepares Mesh bookings for the first host.
        db.prepare_tables().await?;
    } else {
        db.prepare_fleet().await?;
    }
    Ok(Some(listener))
}

fn tag(secret: &str, domain: &str, fields: &[&str]) -> String {
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(domain.as_bytes());
    for value in fields {
        mac.update(&[0]);
        mac.update(value.as_bytes());
    }
    format!("{:x}", mac.finalize().into_bytes())
}

impl Pool {
    pub(super) fn unsettled_holds(&self) -> HashMap<String, (String, Instant)> {
        self.routes
            .iter()
            .filter(|(_, r)| r.confirmed && r.pending && !r.active && r.inflight == 0)
            .map(|(id, r)| (id.clone(), (r.node.clone(), r.touched)))
            .collect()
    }

    // A short game can start and end between two process samples. Preserve
    // tickets and any later renewal while returning this old capacity.
    pub(super) fn clear_vacant(
        &mut self,
        holds: &HashMap<String, (String, Instant)>,
        vacant: Vec<String>,
    ) {
        for id in vacant {
            if let Some((node, touched)) = holds.get(&id)
                && let Some(r) = self.routes.get_mut(&id)
                && r.node == *node
                && r.touched == *touched
                && r.inflight == 0
                && !r.active
            {
                r.pending = false;
            }
        }
    }
}

impl Mesh {
    pub(super) fn new(
        pool: &Pool,
        health: &Value,
        secret: &str,
        db: Option<&Cluster>,
    ) -> Result<Option<Self>> {
        let opt = &pool.options;
        let Some(addr) = opt.mesh else {
            return Ok(None);
        };
        let local = Destination {
            fence: None,
            endpoint: addr.to_string(),
            host: opt.host_id.clone().context("Missing host ID")?,
            boot: opt
                .incarnation
                .clone()
                .context("Missing fleet incarnation")?,
        };
        // Keep the ordinary cohort stable across upgrades. A pinned table
        // deployment must never share placement or hop proofs with that pool,
        // even when game, build and signing secret are otherwise identical.
        let domain = if health["turnTables"] == true {
            "egs-mesh-turn-tables-v1"
        } else {
            "egs-mesh-cohort-v1"
        };
        let group = tag(
            secret,
            domain,
            &[health["buildHash"].as_str().context("Missing build hash")?],
        );
        Ok(Some(Self {
            db: db.context("Missing database")?.clone(),
            local,
            group,
            secret: secret.to_owned(),
            links: Mutex::default(),
            draining: Mutex::new(false),
            handshakes: Arc::new(Semaphore::new(capacity::WAITING_LIMIT)),
        }))
    }

    fn key(&self, peer: &Destination) -> String {
        tag(
            &self.secret,
            "egs-mesh-hop-v1",
            &[&self.group, &peer.host, &peer.boot, &peer.endpoint],
        )
    }

    fn offer(&self, s: &Service, draining: bool) -> Offer {
        let p = lock(&s.pool);
        let report = p.report();
        let count = |key: &str| report[key].as_i64().unwrap_or_default() as i32;
        let mut free = count("estimatedRooms");
        // Permit one cold growth request when the local automatic mode could
        // start another child. The scheduler rechecks its own limits.
        if free == 0
            && p.automatic()
            && p.may_grow()
            && !p.starting
            && p.desired < usize::from(p.options.max_nodes)
        {
            free = 1;
        }
        if draining || report["routeCapacity"]["remaining"] == 0 {
            free = 0;
        }
        let pressure = if p
            .nodes
            .iter()
            .any(|n| n.count("rulesQueued") > 0 || n.count("queuedMessages") >= 32)
        {
            500
        } else {
            0
        };
        Offer {
            group: self.group.clone(),
            host: self.local.host.clone(),
            boot: self.local.boot.clone(),
            endpoint: self.local.endpoint.clone(),
            children: p.nodes.iter().map(|n| n.process.id.clone()).collect(),
            charged: p
                .routes
                .iter()
                .filter(|(_, r)| r.pending || r.active)
                .map(|(id, _)| id.clone())
                .collect(),
            active: count("activeRooms"),
            pending: count("reservedRooms"),
            free,
            pressure,
            draining,
        }
    }
    pub(super) async fn advertise(&self, s: &Service) -> Result<()> {
        let holds = lock(&s.pool).unsettled_holds();
        if !holds.is_empty() {
            let ids: Vec<_> = holds.keys().cloned().collect();
            let vacant = self.db.vacant(&ids).await?;
            lock(&s.pool).clear_vacant(&holds, vacant);
        }
        let draining = self.draining.lock().await;
        let outcome = self.db.offer(self.offer(s, *draining)).await;
        self.links.lock().await.advertised(outcome.is_ok());
        outcome
    }
    pub(super) async fn confirm(
        &self,
        id: &str,
        node: &Process,
        fence: Option<i64>,
    ) -> Result<(), StatusCode> {
        self.db
            .confirm_booking(id, &self.local.boot, &node.id, fence)
            .await
            .map_err(|_| UNAVAILABLE)
    }
    pub(super) async fn summary(&self) -> Result<Value, StatusCode> {
        let eligible = self.links.lock().await.eligible(&self.local);
        let hosts = self
            .db
            .fleet_summary(&self.group, &eligible)
            .await
            .map_err(|_| UNAVAILABLE)?;
        Ok(json!({"hostId":self.local.host,"hosts":hosts}))
    }
    pub(super) async fn place(
        &self,
        id: &str,
        allocate: bool,
    ) -> Result<(Option<Destination>, Option<i64>), StatusCode> {
        let eligible = self.links.lock().await.eligible(&self.local);
        let target = self
            .db
            .place(&self.group, id, allocate, &eligible)
            .await
            .map_err(|_| UNAVAILABLE)?;
        if target.boot == self.local.boot {
            return Ok((None, target.fence));
        }
        let address = target
            .endpoint
            .parse::<SocketAddrV4>()
            .map_err(|_| UNAVAILABLE)?;
        if !private(address) || address.port() == 0 || !valid_id(&target.host) {
            return Err(UNAVAILABLE);
        }
        Ok((Some(target), None))
    }

    // Confirm the peer's current incarnation before releasing a grant or
    // player ticket. The second challenge prevents reuse of a captured proof.
    pub(super) async fn open(&self, dst: &Destination, path: &str) -> Result<PeerSocket> {
        let address = dst.endpoint.parse::<SocketAddrV4>()?;
        ensure!(
            private(address) && address.port() != 0 && valid_id(&dst.host),
            "Invalid peer"
        );
        let req = format!("ws://{address}{path}").into_client_request()?;
        let client = req.headers()[header::SEC_WEBSOCKET_KEY]
            .to_str()?
            .to_owned();
        // Only the authenticated referee reply wraps a full 64 KiB view
        // in [status,value]. Keep player socket and other RPC limits intact.
        let limit = if path == tables::RELAY {
            crate::wire::VIEW_LIMIT + "[200,]".len()
        } else {
            crate::wire::VIEW_LIMIT
        };
        let config = tokio_tungstenite::tungstenite::protocol::WebSocketConfig::default()
            .max_message_size(Some(limit))
            .max_frame_size(Some(limit));
        let (mut socket, response) =
            tokio_tungstenite::connect_async_with_config(req, Some(config), true).await?;
        let nonce = response
            .headers()
            .get("x-egs-nonce")
            .context("Missing host nonce")?
            .to_str()?;
        let key = self.key(dst);
        let (server, caller) = proofs(&key, path, &client, nonce);
        ensure!(
            response.headers().get("x-egs-host") == Some(&server),
            "Host changed"
        );
        socket.send(Peer::Text(caller.into())).await?;
        Ok(socket)
    }

    pub(super) async fn call(
        &self,
        dst: &Destination,
        path: &'static str,
        body: Bytes,
    ) -> Result<Value, StatusCode> {
        let (status, value) = self.call_with_status(dst, path, body).await?;
        if status != StatusCode::OK {
            return Err(status);
        }
        Ok(value)
    }

    pub(super) async fn call_with_status(
        &self,
        dst: &Destination,
        path: &'static str,
        body: Bytes,
    ) -> Result<(StatusCode, Value), StatusCode> {
        let (status, value) = timeout(DEADLINE, async {
            let mut socket = self.open(dst, path).await?;
            socket.send(Peer::Binary(body)).await?;
            let Some(Ok(Peer::Text(reply))) = socket.next().await else {
                anyhow::bail!("No host response")
            };
            Ok::<_, anyhow::Error>(serde_json::from_str::<(u16, Value)>(&reply)?)
        })
        .await
        .map_err(|_| UNAVAILABLE)?
        .map_err(|_| UNAVAILABLE)?;
        let status = StatusCode::from_u16(status).map_err(|_| UNAVAILABLE)?;
        Ok((status, value))
    }
}

fn proofs(key: &str, path: &str, client: &str, nonce: &str) -> (HeaderValue, String) {
    let fields = [path, client, nonce];
    (
        tag(key, "egs-mesh-host-v1", &fields).parse().unwrap(),
        tag(key, "egs-mesh-caller-v1", &fields),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Drain {
    draining: bool,
}

pub(super) async fn drain(
    State(s): State<Service>,
    request: Request,
) -> Result<Json<Value>, StatusCode> {
    let bytes = operator(&s, request, 128).await?;
    let next: Drain = serde_json::from_slice(&bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
    let m = s.mesh.as_ref().ok_or(StatusCode::NOT_FOUND)?;
    // Serialize the switch with registrations so an older reading cannot
    // reopen a host after a successful drain response.
    let mut state = m.draining.lock().await;
    m.db.offer(m.offer(&s, next.draining))
        .await
        .map_err(|_| UNAVAILABLE)?;
    *state = next.draining;
    Ok(Json(json!({"draining":*state})))
}

async fn deliver(
    s: &Service,
    path: &'static str,
    bytes: Bytes,
) -> Result<(StatusCode, Value), StatusCode> {
    let m = s.mesh.as_ref().ok_or(UNAVAILABLE)?;
    if path == tables::RELAY {
        return tables::relay(s, bytes).await;
    }
    if bytes.len() > 1024 {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    if path == "/v1/session" {
        let grant = std::str::from_utf8(&bytes).map_err(|_| StatusCode::UNAUTHORIZED)?;
        let (id, _) = grant.split_once('.').ok_or(StatusCode::UNAUTHORIZED)?;
        let (remote, fence) = m.place(id, false).await?;
        if !valid_id(id) || remote.is_some() {
            return Err(UNAVAILABLE);
        }
        let Json(reply) = exchange_here(s, id, grant, fence).await?;
        return Ok((StatusCode::OK, reply));
    }
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
    let id = data["roomId"]
        .as_str()
        .filter(|id| valid_id(id))
        .ok_or(StatusCode::BAD_REQUEST)?;
    let (remote, fence) = m.place(id, false).await?;
    if remote.is_some() {
        return Err(UNAVAILABLE);
    }
    let Json(reply) = issue_here(s, id, path, bytes, &data, fence).await?;
    Ok((StatusCode::OK, reply))
}

async fn accept(
    State(s): State<Service>,
    uri: Uri,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    let Some(m) = &s.mesh else {
        return UNAVAILABLE.into_response();
    };
    let path = match uri.path() {
        "/v1/socket" => "/v1/socket",
        "/v1/mesh-ready" => "/v1/mesh-ready",
        tables::RELAY if s.health["turnTables"] == true => tables::RELAY,
        "/v1/rooms" if s.health["turnTables"] != true => "/v1/rooms",
        "/v1/grants" if s.health["turnTables"] != true => "/v1/grants",
        "/v1/session" => "/v1/session",
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    if headers.contains_key(header::ORIGIN) || uri.query().is_some() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(client) = headers
        .get(header::SEC_WEBSOCKET_KEY)
        .and_then(|h| h.to_str().ok())
    else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Ok(handshake) = m.handshakes.clone().try_acquire_owned() else {
        return UNAVAILABLE.into_response();
    };
    let nonce = format!("{:032x}", rand::random::<u128>());
    let (proof, caller) = proofs(&m.key(&m.local), path, client, &nonce);
    let mut reply =
        ws.max_frame_size(CAP)
            .max_message_size(CAP)
            .on_upgrade(move |mut socket| async move {
                let Ok(Some(Ok(Ws::Text(provided)))) = timeout(DEADLINE, socket.next()).await
                else {
                    return;
                };
                let c = Credentials {
                    secret: &s.secret,
                    layout: None,
                    game: s.health["game"].as_str().unwrap(),
                };
                if !c.admin_matches(&caller, &provided) {
                    return;
                }
                if path == "/v1/mesh-ready" {
                    if s.mesh.as_ref().unwrap().links.lock().await.ready() {
                        let _ = timeout(DEADLINE, socket.send(Ws::Text("ok".into()))).await;
                    }
                } else if path == "/v1/socket" {
                    drop(handshake);
                    let wait = s.waiting.enter();
                    if let Err(code) = route(&s, &mut socket, wait, true).await {
                        let _ = send(&mut socket, error(code)).await;
                    }
                } else {
                    let Ok(Some(Ok(Ws::Binary(bytes)))) = timeout(DEADLINE, socket.next()).await
                    else {
                        return;
                    };
                    let response = match deliver(&s, path, bytes).await {
                        Ok((status, value)) => json!([status.as_u16(), value]),
                        Err(status) => json!([status.as_u16(), null]),
                    };
                    let _ = send(&mut socket, response).await;
                }
                let _ = timeout(DEADLINE, socket.close()).await;
            });
    reply.headers_mut().insert("x-egs-host", proof);
    reply
        .headers_mut()
        .insert("x-egs-nonce", nonce.parse().unwrap());
    reply
}

pub(super) async fn serve(listener: Option<TcpListener>, s: Service) -> std::io::Result<()> {
    let Some(listener) = listener else {
        return std::future::pending().await;
    };
    let router = Router::new()
        .route("/v1/mesh-ready", get(accept))
        .route(tables::RELAY, get(accept))
        .route("/v1/rooms", get(accept))
        .route("/v1/grants", get(accept))
        .route("/v1/session", get(accept))
        .route("/v1/socket", get(accept))
        .layer(axum::middleware::map_response(no_store))
        .with_state(s.clone());
    let heartbeat = async {
        let m = s.mesh.as_ref().unwrap();
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            if m.advertise(&s).await.is_err() {
                eprintln!("Mesh registration failed; new placements will expire");
            }
        }
    };
    tokio::select! {
        result=axum::serve(game_listener(listener),router)=>result,
        _=heartbeat=>Ok(()),
        _=s.mesh.as_ref().unwrap().probe_loop()=>Ok(())
    }
}
