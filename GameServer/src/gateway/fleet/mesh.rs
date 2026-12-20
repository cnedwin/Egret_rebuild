// SPDX-License-Identifier: Apache-2.0
//! Optional placement between fleets over a trusted, encrypted private network.
//! Only the loopback operator can change local policy. Peers can deliver one
//! room request to its selected host, never relay that request a second time.
mod health;
use super::*;
use crate::cluster::fleet::{Destination, HostSample, Offer};
use std::net::SocketAddrV4;

type CapacityRead = (Instant, Result<Value, StatusCode>);

pub(super) struct Mesh {
    db: Cluster,
    group: String,
    local: Destination,
    secret: String,
    links: Mutex<health::Reachability>,
    drain: Mutex<DrainState>,
    sampled_at: std::sync::Mutex<Instant>,
    capacity_read: Mutex<Option<CapacityRead>>,
    handshakes: Arc<Semaphore>,
}

// A process that failed to answer still has its previous report in the pool.
// Never include that report, or silently sum a partial set of processes.
fn host_sample(
    report: &Value,
    router_connections: usize,
    elapsed: Duration,
    can_grow: Option<bool>,
) -> HostSample {
    let nodes = report["nodes"]
        .as_array()
        .filter(|nodes| !nodes.is_empty() && nodes.iter().all(|n| n["ready"] == true));
    let sum = |key: &str| {
        nodes?
            .iter()
            .try_fold(0u64, |a, n| a.checked_add(n[key].as_u64()?))
    };
    let rule_processes = nodes.and_then(|nodes| {
        nodes.iter().try_fold(0u64, |a, n| {
            let rules = &n["ruleProcesses"];
            a.checked_add(rules["private"].as_u64()?)?
                .checked_add(rules["shared"].as_u64()?)
        })
    });
    let guard = &report["hostGuard"];
    let host = &guard["host"];
    let measured = guard.is_null() || host["ageMs"].as_u64().is_some_and(|ms| ms < 6000);
    // Starting or replacing a process is not evidence of a permanent cap.
    // A non-adaptive host has no guard by design. An adaptive host with no
    // current measurement has no usable growth signal.
    let stable = nodes.is_some_and(|nodes| {
        report["desiredNodes"].as_u64() == Some(nodes.len() as u64)
            && nodes.iter().all(|n| n["draining"] == false)
            && report["reason"] != "unavailable"
    });
    let pressure = nodes.and_then(|nodes| {
        let mut busy = !guard["blocked"].is_null();
        for n in nodes {
            busy |= n["rulesQueued"].as_u64()? > 0 || n["queuedMessages"].as_u64()? >= 32;
        }
        measured.then_some(busy)
    });
    HostSample {
        players: sum("playerSeats"),
        connections: sum("connections"),
        router_connections: Some(router_connections as u64),
        rule_processes,
        queued_messages: sum("queuedMessages"),
        rules_queued: sum("rulesQueued"),
        rule_failures: sum("ruleFailures"),
        cpu: host["cpu"].as_u64(),
        memory: host["memory"].as_u64(),
        free_mib: host["freeMiB"].as_u64(),
        max_nodes: report["maxNodes"]
            .as_u64()
            .and_then(|n| u8::try_from(n).ok()),
        route_remaining: report["routeCapacity"]["remaining"].as_u64(),
        can_grow: can_grow.filter(|_| stable && measured),
        pressure,
        build: report["buildHash"].as_str().unwrap_or_default().to_owned(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        nodes_age_ms: nodes.map(|_| elapsed.as_millis() as u64),
        guard_age_ms: host["ageMs"].as_u64(),
    }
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
            drain: Mutex::new(DrainState {
                draining: false,
                // A confirmation from the previous process must expire on restart.
                revision: rand::random::<u64>() & ((1 << 48) - 1),
            }),
            sampled_at: std::sync::Mutex::new(Instant::now()),
            capacity_read: Mutex::default(),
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

    pub(super) fn refreshed(&self, at: Instant) {
        let mut last = self.sampled_at.lock().unwrap_or_else(|e| e.into_inner());
        *last = (*last).max(at);
    }

    fn offer(&self, s: &Service, draining: bool) -> Offer {
        let p = lock(&s.pool);
        let report = p.report();
        let count = |key: &str| report[key].as_i64().unwrap_or_default() as i32;
        let mut free = count("estimatedRooms");
        // Permit one cold growth request when the local automatic mode could
        // start another child. The scheduler rechecks its own limits.
        let ready_to_grow = p.may_grow() && !p.starting;
        let below_limit = p.desired < usize::from(p.options.max_nodes);
        let can_grow = ready_to_grow && below_limit;
        if free == 0 && p.automatic() && can_grow {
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
            sample: Some(host_sample(
                &report,
                s.router_connections(p.options.fleet_sockets()),
                self.sampled_at
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .elapsed(),
                (ready_to_grow && !draining).then_some(below_limit),
            )),
        }
    }
    pub(super) async fn advertise(&self, s: &Service) -> Result<()> {
        let holds = lock(&s.pool).unsettled_holds();
        if !holds.is_empty() {
            let ids: Vec<_> = holds.keys().cloned().collect();
            let vacant = self.db.vacant(&ids).await?;
            lock(&s.pool).clear_vacant(&holds, vacant);
        }
        let state = self.drain.lock().await;
        let outcome = self.db.offer(self.offer(s, state.draining)).await;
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
    // Batch overlapping operator polls and cap refresh starts at four per
    // second. Never reuse a snapshot begun before this request (in particular,
    // never reuse a pre-drain count of outstanding bookings after a drain).
    pub(super) async fn capacity(&self, s: &Service) -> Result<Value, StatusCode> {
        let requested = Instant::now();
        let mut last = self.capacity_read.lock().await;
        if let Some((at, result)) = last.as_ref() {
            if *at >= requested {
                return result.clone();
            }
            if let Some(wait) = Duration::from_millis(250).checked_sub(at.elapsed()) {
                tokio::time::sleep(wait).await;
            }
        }
        let at = Instant::now();
        let result = self.report(s).await;
        *last = Some((at, result.clone()));
        result
    }

    async fn report(&self, s: &Service) -> Result<Value, StatusCode> {
        s.refresh().await;
        let state = *self.drain.lock().await;
        let eligible = self.links.lock().await.eligible(&self.local);
        let summary = self
            .db
            .fleet_summary(&self.group, &self.local.boot, &eligible)
            .await
            .map_err(|_| UNAVAILABLE)?;
        let (mut report, router_connections) = {
            let pool = lock(&s.pool);
            (
                pool.report(),
                s.router_connections(pool.options.fleet_sockets()),
            )
        };
        report["mesh"] = json!({
            "hostId":self.local.host, "drainRevision":state.revision, "draining":state.draining,
            "routerConnections":router_connections,
            "activeLeases":summary.active_leases, "outstandingBookings":summary.outstanding_bookings,
            "truncated":summary.truncated, "hosts":summary.hosts
        });
        Ok(report)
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

#[derive(Clone, Copy, Debug)]
struct DrainState {
    draining: bool,
    revision: u64,
}

// Require both guards or neither. In particular, null must never silently
// downgrade a checked operator request to an unconditional legacy change.
#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
enum Drain {
    Checked {
        draining: bool,
        #[serde(rename = "hostId")]
        host_id: String,
        revision: u64,
    },
    Legacy {
        draining: bool,
    },
}

impl DrainState {
    fn change(self, host: &str, request: Drain) -> Result<Self, StatusCode> {
        let draining = match request {
            Drain::Legacy { draining } => draining,
            Drain::Checked {
                host_id,
                revision,
                draining,
            } => {
                if host_id != host || revision != self.revision {
                    return Err(StatusCode::CONFLICT);
                }
                draining
            }
        };
        Ok(Self {
            draining,
            revision: self.revision.checked_add(1).ok_or(StatusCode::CONFLICT)?,
        })
    }
}

pub(super) async fn drain(
    State(s): State<Service>,
    request: Request,
) -> Result<Json<Value>, StatusCode> {
    let bytes = operator(&s, request, 256).await?;
    let change: Drain = serde_json::from_slice(&bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
    let m = s.mesh.as_ref().ok_or(StatusCode::NOT_FOUND)?;
    // The same lock serializes the check, registration and local commit with
    // every heartbeat. Neither hostId nor a revision can select a remote host.
    // Keep a local capacity response and its revision on the same side of
    // the change. This lock is never taken by placement or the heartbeat.
    let mut capacity = m.capacity_read.lock().await;
    let mut state = m.drain.lock().await;
    let next = state.change(&m.local.host, change)?;
    m.db.offer(m.offer(&s, next.draining))
        .await
        .map_err(|_| UNAVAILABLE)?;
    *state = next;
    *capacity = None;
    Ok(Json(json!({"draining":state.draining})))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aggregate_requires_fresh_complete_process_counts() {
        let node = json!({
            "ready":true, "draining":false, "playerSeats":2, "connections":3,
            "ruleProcesses":{"private":2,"shared":1,"spawned":70},
            "queuedMessages":16, "rulesQueued":0, "ruleFailures":3,
            "nodeId":"not-exported"
        });
        let mut report = json!({
            "nodes":[node,node], "desiredNodes":2, "maxNodes":4, "buildHash":"a".repeat(64),
            "routeCapacity":{"remaining":42},
            "hostGuard":{"host":{"ageMs":25,"cpu":31,"memory":42,"freeMiB":800}}
        });
        let read = |r: &Value| host_sample(r, 5, Duration::ZERO, Some(true));
        let s = read(&report);
        assert_eq!(
            (s.players, s.connections, s.router_connections),
            (Some(4), Some(6), Some(5))
        );
        assert_eq!((s.rule_processes, s.rule_failures), (Some(6), Some(6)));
        assert_eq!((s.queued_messages, s.rules_queued), (Some(32), Some(0)));
        assert_eq!(
            (s.cpu, s.memory, s.free_mib),
            (Some(31), Some(42), Some(800))
        );
        assert_eq!(s.pressure, Some(false));
        assert_eq!(s.route_remaining, Some(42));
        assert_eq!(s.can_grow, Some(true));
        assert_eq!(s.nodes_age_ms, Some(0));
        assert_eq!(s.guard_age_ms, Some(25));
        assert_eq!(host_sample(&report, 5, Duration::ZERO, None).can_grow, None);
        report["desiredNodes"] = json!(3);
        assert_eq!(read(&report).can_grow, None);
        report["desiredNodes"] = json!(2);
        report["hostGuard"]["host"]["ageMs"] = json!(6000);
        assert_eq!(read(&report).can_grow, None);
        report["hostGuard"]["host"] = Value::Null;
        assert_eq!(read(&report).can_grow, None);
        report["hostGuard"] = Value::Null;
        assert_eq!(read(&report).can_grow, Some(true));
        assert_eq!(read(&report).guard_age_ms, None);
        assert!(!serde_json::to_string(&s).unwrap().contains("not-exported"));
        report["nodes"][0]["rulesQueued"] = json!(1);
        report["nodes"][0]["playerSeats"] = Value::Null;
        assert_eq!(read(&report).pressure, Some(true));
        assert_eq!(read(&report).players, None);
        assert_eq!(read(&report).connections, Some(6));
        report["nodes"][0]["ready"] = json!(false);
        assert_eq!(read(&report).connections, None);
        assert_eq!(read(&report).rule_processes, None);
        report["nodes"] = json!([]);
        assert_eq!(read(&report).rules_queued, None);
        assert_eq!(read(&report).can_grow, None);
        assert_eq!(read(&report).nodes_age_ms, None);
    }

    #[test]
    fn drain_requires_both_guards_and_advances_even_on_legacy_writes() {
        let initial = DrainState {
            draining: false,
            revision: 1,
        };
        let checked = || {
            serde_json::from_value::<Drain>(json!({
                "draining":true,"hostId":"west","revision":1
            }))
            .unwrap()
        };
        assert_eq!(
            initial.change("east", checked()).unwrap_err(),
            StatusCode::CONFLICT
        );
        let changed = initial.change("west", checked()).unwrap();
        assert!(changed.draining);
        assert_eq!(changed.revision, 2);
        assert_eq!(
            changed.change("west", checked()).unwrap_err(),
            StatusCode::CONFLICT
        );
        let legacy = serde_json::from_value(json!({"draining":false})).unwrap();
        let reopened = changed.change("west", legacy).unwrap();
        assert!(!reopened.draining);
        assert_eq!(reopened.revision, 3);
        for invalid in [
            json!({"draining":true,"hostId":"west"}),
            json!({"draining":true,"revision":1}),
            json!({"draining":true,"hostId":null,"revision":null}),
            json!({"draining":true,"hostId":"west","revision":1,"peer":true}),
        ] {
            assert!(serde_json::from_value::<Drain>(invalid).is_err());
        }
    }
}
