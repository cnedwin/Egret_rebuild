// SPDX-License-Identifier: Apache-2.0
//! Reserve the full player layout and one spectator slot before handing out
//! credentials. Sampling reconciles these provisional charges with live actors.
//! The pool is plain state behind a short synchronous lock. Sampling, node
//! starts and drain changes run without it and apply their results to the same
//! process afterwards, so a slow or stopped child never delays another route.
//! A drain decision takes effect under the lock when it is made; answers only
//! update what a child reports, so the newest decision always wins.
use super::*;
use std::sync::{MutexGuard, PoisonError};

const HOLD: Duration = Duration::from_secs(60);
const COOL_DOWN: Duration = Duration::from_secs(90);

// Drain changes to send after a resize, and the first node that failed to start.
type Attached = (Vec<(Arc<Process>, bool)>, Option<anyhow::Error>);

pub(super) fn lock(pool: &std::sync::Mutex<Pool>) -> MutexGuard<'_, Pool> {
    pool.lock().unwrap_or_else(PoisonError::into_inner)
}

// Clears the single start marker however a resize ends, including cancellation.
struct Starting<'a>(&'a std::sync::Mutex<Pool>);
impl Drop for Starting<'_> {
    fn drop(&mut self) {
        let mut p = lock(self.0);
        p.starting = false;
        if let Some(g) = p.guard.as_mut() {
            g.after_start();
        }
    }
}

#[derive(Default)]
struct Usage {
    rooms: usize,
    sockets: usize,
    pending: usize,
    workers: usize,
    pressure: usize,
    headroom: usize,
    available: usize,
}
fn ratio(a: usize, b: usize) -> usize {
    a.saturating_mul(1000) / b.max(1)
}
impl Pool {
    pub(super) fn automatic(&self) -> bool {
        self.options.auto || self.guard.as_ref().is_some_and(|g| g.policy.automatic)
    }
    pub(super) fn may_grow(&self) -> bool {
        self.guard.as_ref().is_none_or(guard::Guard::may_grow)
    }
    fn seats(&self) -> usize {
        if self.options.tables.is_some() {
            return 4;
        }
        self.nodes
            .first()
            .and_then(|n| n.sample["room"]["playerCount"].as_u64())
            .unwrap_or(2) as usize
            + 1
    }
    fn usage(&self, n: &Node) -> Usage {
        let limit = self.options.room_limit();
        let mut used = Usage::default();
        let mut future = 0;
        for r in self.routes.values().filter(|r| r.node == n.process.id) {
            if r.pending {
                used.pending += 1;
                future += r.seats;
            } else if r.active {
                used.sockets += r.seats;
            }
        }
        used.rooms = n.count("activeRooms") + used.pending;
        used.sockets = used.sockets.max(n.count("connections")) + future;
        used.workers = if n.count("rulesQueued") > 0 || n.count("queuedMessages") >= 32 {
            1000
        } else if n.count("ruleWorkers") > 0 {
            ratio(n.count("rulesBusy"), n.count("ruleWorkers"))
        } else {
            0
        };
        used.pressure =
            ratio(used.rooms, limit).max(ratio(used.sockets, self.options.socket_limit()));
        if n.ready && !n.draining() {
            used.headroom = self.options.socket_limit().saturating_sub(used.sockets);
            used.available = limit.saturating_sub(used.rooms);
        }
        used
    }
    fn choose(&self, seats: usize) -> Option<Arc<Process>> {
        self.nodes
            .iter()
            .filter_map(|n| {
                let used = self.usage(n);
                (used.headroom >= seats && used.available > 0).then(|| {
                    (
                        (
                            used.pressure + used.workers / 2,
                            used.rooms,
                            n.count("queuedMessages"),
                        ),
                        n.process.clone(),
                    )
                })
            })
            .min_by_key(|(score, _)| *score)
            .map(|(_, p)| p)
    }
    pub(super) fn lookup(&self, id: &str) -> Option<Arc<Process>> {
        let r = self.routes.get(id)?;
        if !(r.active || r.pending || r.inflight > 0) {
            return None;
        }
        self.nodes
            .iter()
            .find(|n| n.process.id == r.node && n.ready)
            .map(|n| n.process.clone())
    }
    // Router entries have a separate lifetime and include all storage modes.
    fn route_limit(&self) -> usize {
        4096 * usize::from(self.options.max_nodes)
    }
    // Reserve a placed route, or report that no node has room for it now.
    fn try_reserve(
        &mut self,
        id: &str,
        seats: Option<usize>,
    ) -> Result<Option<Arc<Process>>, StatusCode> {
        let seats = if self.options.tables.is_some() {
            4
        } else {
            seats.unwrap_or_else(|| self.seats())
        };
        if let Some(node) = self.lookup(id) {
            let r = self.routes.get_mut(id).unwrap();
            if r.inflight == 0 {
                r.reserved_at = Instant::now();
            }
            r.inflight += 1;
            return Ok(Some(node));
        }
        if self
            .routes
            .get(id)
            .is_some_and(|r| r.active || r.pending || r.inflight > 0)
        {
            return Err(UNAVAILABLE);
        }
        // A live route above keeps its reservation during host pressure. Refuse
        // only a cold route. Never start another process to cure host overload.
        if self.guard.as_ref().is_some_and(|g| g.reason().is_some()) {
            return Err(UNAVAILABLE);
        }
        if self.routes.len() >= self.route_limit() && !self.routes.contains_key(id) {
            self.route_rejections = self.route_rejections.saturating_add(1);
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        let previous = self.routes.get(id);
        let layout = previous.and_then(|r| r.layout);
        let confirmed = previous.is_some_and(|r| r.confirmed);
        let touched = previous.map_or_else(Instant::now, |r| r.touched);
        let seats = layout.map_or(seats, |l| {
            usize::from(l.player_count) + usize::from(self.options.tables.is_none())
        });
        let Some(p) = self.choose(seats) else {
            return Ok(None);
        };
        self.routes.insert(
            id.into(),
            Route {
                tag: route_tag(&p.key, id),
                node: p.id.clone(),
                touched,
                reserved_at: Instant::now(),
                inflight: 1,
                layout,
                seats,
                pending: true,
                confirmed,
                active: false,
            },
        );
        Ok(Some(p))
    }
    pub(super) fn settle(
        &mut self,
        id: &str,
        node: &Process,
        success: bool,
        layout: Option<Layout>,
    ) {
        if let Some(route) = self.routes.get_mut(id)
            && route.node == node.id
        {
            route.inflight = route.inflight.saturating_sub(1);
            route.confirmed |= success;
            if success {
                route.pending = !route.active;
                route.touched = Instant::now();
                route.reserved_at = route.touched;
                route.layout = layout;
                if let Some(l) = layout {
                    route.seats =
                        usize::from(l.player_count) + usize::from(self.options.tables.is_none());
                }
            }
            if route.inflight == 0 && !success {
                if !route.confirmed {
                    self.routes.remove(id);
                } else {
                    // A rejected renewal cannot extend a previous hold.
                    route.reserved_at = route.touched;
                    if route.touched.elapsed() > HOLD {
                        route.pending = false;
                    }
                }
            }
        }
    }
    // Number each read so that a slower, older sample never replaces a newer one.
    fn round(&mut self) -> u64 {
        self.rounds += 1;
        self.rounds
    }
    // Apply a result to the node that runs this process. A node that was
    // replaced or removed while the request was out ignores it.
    fn record(
        &mut self,
        process: &Arc<Process>,
        round: u64,
        sample: Result<Value>,
    ) -> Option<Result<()>> {
        let node = self
            .nodes
            .iter_mut()
            .find(|n| Arc::ptr_eq(&n.process, process))?;
        Some(node.record(round, sample))
    }
    // Apply one round of samples and return the drain changes to send.
    fn settle_samples(
        &mut self,
        round: u64,
        samples: Vec<(Arc<Process>, Result<Value>, bool)>,
    ) -> Vec<Arc<Process>> {
        for (process, sample, alive) in samples {
            if matches!(self.record(&process, round, sample), Some(Err(_))) && !alive {
                self.routes.retain(|_, r| r.node != process.id);
                self.nodes.retain(|n| !Arc::ptr_eq(&n.process, &process));
            }
        }
        self.routes.retain(|_, r| {
            !r.node.is_empty()
                || (self.options.tables.is_none()
                    && r.touched.elapsed() < Duration::from_secs(LOGIN_SECONDS))
        });
        let mut drains = Vec::new();
        for i in 0..self.nodes.len() {
            let n = &self.nodes[i];
            if !n.ready {
                continue;
            }
            self.routes.retain(|_, r| {
                if r.node != n.process.id {
                    return true;
                }
                r.active = n.active.contains(&r.tag);
                if r.active || r.reserved_at.elapsed() > HOLD {
                    r.pending = false;
                }
                if r.reserved_at.elapsed() > HOLD {
                    r.inflight = 0;
                }
                // A durable generation authenticates against its record, not
                // an hour of cached layouts for every previously closed game.
                r.active
                    || r.pending
                    || r.inflight > 0
                    || (self.options.tables.is_none()
                        && r.touched.elapsed() < Duration::from_secs(LOGIN_SECONDS))
            });
            if n.retiring
                && !self
                    .routes
                    .values()
                    .any(|r| r.node == n.process.id && (r.inflight > 0 || r.pending))
                && n.sample["draining"] != true
            {
                drains.push(n.process.clone());
            }
        }
        drains
    }
    // Remove drained nodes that have nothing left and return them to stop. A
    // child still drained by an older change is reopened, never stopped.
    fn retire(&mut self) -> Vec<Arc<Process>> {
        let mut stops = Vec::new();
        for i in (0..self.nodes.len()).rev() {
            let n = &self.nodes[i];
            if n.ready
                && n.retiring
                && n.sample["draining"] == true
                && n.active.is_empty()
                && n.count("connections") == 0
                && !self
                    .routes
                    .values()
                    .any(|r| r.node == n.process.id && r.inflight > 0)
            {
                // Pending capacity expires sooner than a valid login grant.
                // Remember the signed layout without keeping a retired node alive.
                let process = n.process.clone();
                for r in self.routes.values_mut().filter(|r| r.node == process.id) {
                    r.node.clear();
                }
                self.nodes.remove(i);
                stops.push(process);
            }
        }
        stops
    }
    // Attach the nodes that started and choose which nodes drain. Returns the
    // drain changes to send without the lock.
    fn attach(&mut self, count: usize, started: Vec<Result<Node>>) -> Result<Attached> {
        let mut added = Vec::new();
        let mut failure = None;
        for started in started {
            let n = match started {
                Ok(n) => n,
                Err(error) => {
                    failure.get_or_insert(error);
                    continue;
                }
            };
            // Pin the admission constraint even across replacement of every
            // child. A missing field must not relax a running fleet's policy.
            let limit = if let Some(value) = n.sample.get("fullRoundLimit") {
                let layout: Layout = serde_json::from_value(n.sample["room"].clone())?;
                ensure!(n.sample["game"] == "quest" && layout.team_count == 0);
                let turns = value.as_u64().context("Invalid fullRoundLimit")?;
                Some(crate::seats::full_round_limit(
                    layout.player_count,
                    Some(turns),
                )?)
            } else {
                None
            };
            // A custom turn rule can depend on an exact roster throughout a rollout.
            let roster = if n.sample["fixedRoster"] == true {
                Some(serde_json::from_value::<Layout>(n.sample["room"].clone())?.validate()?)
            } else {
                None
            };
            if self.build.is_null() {
                self.fixed_roster = roster;
                self.build = n.sample["buildHash"].clone();
                self.full_round_limit = limit;
            }
            ensure!(
                self.build == n.sample["buildHash"]
                    && self.full_round_limit == limit
                    && self.fixed_roster == roster,
                "Game build changed. Restart the fleet"
            );
            added.push(n);
        }
        self.nodes.extend(added);
        // Reactivate draining processes first. Retire the least occupied nodes.
        let mut order: Vec<_> = self
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| {
                let used = self.usage(n);
                (
                    n.draining(),
                    std::cmp::Reverse((used.rooms, used.sockets)),
                    i,
                )
            })
            .collect();
        order.sort_unstable();
        let mut changes = Vec::new();
        for (index, (_, _, i)) in order.into_iter().enumerate() {
            let drain = index >= count;
            // First close new admissions at the router. A process with tickets
            // in flight stays open until they arrive or the reservation
            // expires; a later sampling round then sends its drain.
            let held = drain
                && self
                    .routes
                    .values()
                    .any(|r| r.node == self.nodes[i].process.id && (r.pending || r.inflight > 0));
            let node = &mut self.nodes[i];
            if !held && node.draining() != drain {
                changes.push((node.process.clone(), drain));
            }
            // This decision supersedes any earlier change still in flight.
            node.retiring = drain;
        }
        self.desired = count;
        self.last_change = Instant::now();
        self.spare_since = None;
        Ok((changes, failure))
    }

    pub(super) fn report(&self) -> Value {
        let (
            mut rooms,
            mut connections,
            mut free_rooms,
            mut free_seats,
            mut estimated,
            mut reserved,
        ) = (0, 0, 0, 0, 0, 0);
        let (mut serving, mut load, mut workers) = (0, 0, 0);
        let mut nodes = Vec::new();
        for n in &self.nodes {
            let u = self.usage(n);
            let mut sample = n.sample.clone();
            sample["roomLimit"] = json!(self.options.room_limit());
            sample["availableRooms"] = json!(u.available);
            sample["availableConnections"] = json!(u.headroom);
            sample["reservedRooms"] = json!(u.pending);
            sample["ready"] = json!(n.ready);
            sample["draining"] = json!(n.draining());
            reserved += u.pending;
            rooms += n.count("activeRooms");
            connections += n.count("connections");
            free_rooms += u.available;
            free_seats += u.headroom;
            estimated += u.available.min(u.headroom / self.seats());
            if !n.draining() && n.ready {
                serving += 1;
                load += u.pressure;
                workers += u.workers;
            }
            nodes.push(sample);
        }
        let desired = self.desired;
        let max = self.options.max_nodes as usize;
        let spare = serving > 1 && load < 350 * (serving - 1) && workers == 0;
        let (suggestion, reason) = if serving < desired {
            // A missing process must not keep an otherwise idle fleet in a
            // replacement loop when the host cannot afford another start.
            if self.automatic() && !self.may_grow() && serving == self.nodes.len() && spare {
                (serving - 1, "unavailable")
            } else {
                (desired, "unavailable")
            }
        } else if estimated == 0 || load >= serving * 800 || workers >= serving * 850 {
            if desired >= max {
                (max, "limit")
            } else if estimated == 0 || load >= serving * 800 {
                (desired + 1, "capacity")
            } else {
                (desired + 1, "workers")
            }
        } else if serving < self.nodes.len() {
            (desired, "draining")
        } else if spare {
            (desired - 1, "spare")
        } else {
            (desired, "steady")
        };
        let mut report = json!({"version":1,"game":self.nodes.first().map(|n|&n.sample["game"]),"buildHash":self.build,
            "routeCapacity":capacity::quota(self.routes.len(), self.route_limit(), self.route_rejections, "route_limit"),
            "nodes":nodes,"activeRooms":rooms,"reservedRooms":reserved,"connections":connections,
            "availableRooms":free_rooms,"availableConnections":free_seats,"estimatedRooms":estimated,
            "desiredNodes":desired,"recommendedNodes":suggestion,"maxNodes":max,"reason":reason,"auto":self.automatic()});
        if let Some(guard) = &self.guard {
            report["hostGuard"] = guard.report();
            if guard.reason().is_some() {
                report["availableRooms"] = json!(0);
                report["estimatedRooms"] = json!(0);
            }
            if !guard.may_grow() && suggestion > desired {
                report["recommendedNodes"] = json!(desired);
                // Preserve the v1 reason vocabulary used by existing clients.
                report["reason"] = json!("steady");
            }
        }
        report
    }
    // The size to resize to now, if any.
    fn target(&mut self) -> Option<usize> {
        if self.starting {
            return None;
        }
        let count = self.nodes.iter().filter(|n| !n.draining()).count();
        if count != self.desired && (count > self.desired || self.may_grow()) {
            return Some(self.desired);
        }
        // A busy host may still drain idle nodes. Only growth needs headroom.
        if !self.automatic() {
            return None;
        }
        let report = self.report();
        let target = report["recommendedNodes"].as_u64().unwrap() as usize;
        if target < self.desired {
            if self.spare_since.get_or_insert_with(Instant::now).elapsed() >= COOL_DOWN {
                return Some(target);
            }
        } else {
            self.spare_since = None;
            if target > self.desired && self.last_change.elapsed() >= Duration::from_secs(2) {
                return Some(target);
            }
        }
        None
    }
}

// Sample every child concurrently without the lock, then settle under it.
pub(super) async fn refresh(pool: &std::sync::Mutex<Pool>) {
    let (round, processes) = {
        let mut p = lock(pool);
        let processes: Vec<_> = p.nodes.iter().map(|n| n.process.clone()).collect();
        (p.round(), processes)
    };
    let samples = futures_util::future::join_all(processes.into_iter().map(|p| async move {
        let sample = p.sample(None).await;
        let alive = sample.is_ok() || p.alive().await;
        (p, sample, alive)
    }))
    .await;
    let drains = lock(pool).settle_samples(round, samples);
    for process in drains {
        let round = lock(pool).round();
        let sample = process.sample(Some(true)).await;
        let _ = lock(pool).record(&process, round, sample);
    }
    let stops = lock(pool).retire();
    futures_util::future::join_all(stops.iter().map(|p| p.stop())).await;
}

// Place a route on a node with room. When none has room, sample once and,
// with automatic growth, start one node. A cold route that needs a node while
// another start is in flight is refused with 503 instead of waiting for it.
pub(super) async fn reserve(
    pool: &std::sync::Mutex<Pool>,
    id: &str,
    seats: Option<usize>,
) -> Result<Arc<Process>, StatusCode> {
    if let Some(node) = lock(pool).try_reserve(id, seats)? {
        return Ok(node);
    }
    refresh(pool).await;
    let count = {
        let mut p = lock(pool);
        if let Some(node) = p.try_reserve(id, seats)? {
            return Ok(node);
        }
        if !p.automatic()
            || !p.may_grow()
            || p.starting
            || p.desired >= p.options.max_nodes as usize
        {
            return Err(UNAVAILABLE);
        }
        p.desired + 1
    };
    resize(pool, count, false).await.map_err(|_| UNAVAILABLE)?;
    lock(pool).try_reserve(id, seats)?.ok_or(UNAVAILABLE)
}

// Start all additions without the lock; at most one resize starts nodes at a
// time. Children that started are kept even when another one fails.
pub(super) async fn resize(
    pool: &std::sync::Mutex<Pool>,
    count: usize,
    manual: bool,
) -> Result<()> {
    let (root, options, additions) = {
        let mut p = lock(pool);
        ensure!(
            (1..=p.options.max_nodes as usize).contains(&count),
            "Invalid fleet size"
        );
        ensure!(!p.starting, "Another node is starting");
        if manual && let Some(g) = &p.guard {
            ensure!(!g.policy.automatic, "Adaptive resizing is active");
            ensure!(
                count <= p.desired + 1 && count <= p.nodes.len() + 1,
                "Add one node at a time"
            );
        }
        // Bootstrap is exactly one node. All subsequent additions, including
        // manual scale requests and replacement starts, need a current sample.
        if !p.build.is_null() && (count > p.desired || count > p.nodes.len()) {
            ensure!(p.may_grow(), "Host resource budget unavailable");
        }
        // Recover multiple missing children across samples. Keep the
        // desired size so the next reconciliation can replace the rest.
        let mut additions = count.saturating_sub(p.nodes.len());
        if p.guard.is_some() {
            additions = additions.min(1);
        }
        p.starting = additions > 0;
        (p.root.clone(), p.options.clone(), additions)
    };
    let _starting = (additions > 0).then(|| Starting(pool));
    let started =
        futures_util::future::join_all((0..additions).map(|_| Node::spawn(&root, &options))).await;
    let (changes, failure) = lock(pool).attach(count, started)?;
    for (process, drain) in changes {
        let round = lock(pool).round();
        let sample = process.sample(Some(drain)).await;
        lock(pool)
            .record(&process, round, sample)
            .unwrap_or(Ok(()))?;
    }
    failure.map_or(Ok(()), Err)
}

pub(super) async fn reconcile(pool: &std::sync::Mutex<Pool>) -> Result<()> {
    let target = lock(pool).target();
    match target {
        Some(count) => resize(pool, count, false).await,
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use clap::Parser;

    #[derive(Parser)]
    struct Cli {
        #[command(flatten)]
        options: Options,
    }

    // What a child answers to a sample or a drain change.
    fn answer(id: &str, rooms: u64, draining: bool) -> Result<Value> {
        let sample =
            json!({"nodeId":id,"managedRoutes":[],"activeRooms":rooms,"draining":draining});
        Ok(sample)
    }

    // Two nodes; `a` hosts two rooms. The drain that refresh sends to `b` is
    // still out when an operator scales back to two nodes.
    struct Race {
        pool: Pool,
        a: Arc<Process>,
        b: Arc<Process>,
        // The rounds of that drain and of the reopening the resize sends.
        drain: u64,
        reopen: u64,
    }

    impl Race {
        fn new() -> Result<Self> {
            let nodes = vec![Node::fixture("a")?, Node::fixture("b")?];
            let (a, b) = (nodes[0].process.clone(), nodes[1].process.clone());
            let mut race = Self {
                pool: Pool {
                    root: Arc::new(PathBuf::new()),
                    options: Arc::new(Cli::try_parse_from(["egs"])?.options),
                    starting: false,
                    rounds: 0,
                    nodes,
                    routes: HashMap::new(),
                    route_rejections: 0,
                    desired: 2,
                    last_change: Instant::now(),
                    spare_since: None,
                    build: Value::Null,
                    full_round_limit: None,
                    fixed_roster: None,
                    guard: None,
                },
                a,
                b,
                drain: 0,
                reopen: 0,
            };
            ensure!(race.sample(false).is_empty());
            // A resize to one node retires `b` while a ticket is pending there.
            let now = Instant::now();
            let ticket = Route {
                tag: route_tag(&race.b.key, "ticket"),
                layout: None,
                node: race.b.id.clone(),
                touched: now,
                reserved_at: now,
                inflight: 0,
                active: false,
                confirmed: true,
                seats: 3,
                pending: true,
            };
            race.pool.routes.insert("ticket".into(), ticket);
            let (changes, failure) = race.pool.attach(1, vec![])?;
            ensure!(changes.is_empty() && failure.is_none() && race.pool.nodes[1].draining());
            // Once the ticket is gone, the next sampling round sends the drain.
            race.pool.routes.clear();
            let drains = race.sample(false);
            ensure!(drains.len() == 1 && Arc::ptr_eq(&drains[0], &race.b));
            race.drain = race.pool.round();
            let (changes, failure) = race.pool.attach(2, vec![])?;
            ensure!(failure.is_none() && changes.len() == 1);
            ensure!(Arc::ptr_eq(&changes[0].0, &race.b) && !changes[0].1);
            race.reopen = race.pool.round();
            Ok(race)
        }

        // One sampling round in which `b` reports whether it drains.
        fn sample(&mut self, draining: bool) -> Vec<Arc<Process>> {
            let round = self.pool.round();
            let samples = vec![
                (self.a.clone(), answer("a", 2, false), true),
                (self.b.clone(), answer("b", 0, draining), true),
            ];
            self.pool.settle_samples(round, samples)
        }

        // Apply `b`'s answer to a drain change, as refresh and resize do.
        fn answered(&mut self, round: u64, draining: bool) -> Result<()> {
            self.pool
                .record(&self.b, round, answer("b", 0, draining))
                .context("Node removed")?
        }
    }

    #[tokio::test]
    async fn mesh_short_match_releases_last_slot_without_erasing_a_renewal() -> Result<()> {
        let mut race = Race::new()?;
        race.sample(false);
        let pool = &mut race.pool;
        Arc::get_mut(&mut pool.options)
            .context("owned options")?
            .rooms_per_node = 1;
        let node = pool
            .try_reserve("short", Some(3))
            .expect("reserve")
            .context("slot")?;
        pool.settle("short", &node, true, None);
        let old = pool.unsettled_holds();
        assert!(pool.choose(3).is_none());
        pool.try_reserve("short", None)
            .expect("renew")
            .context("slot")?;
        pool.clear_vacant(&old, vec!["short".into()]);
        assert!(pool.choose(3).is_none());
        pool.settle("short", &node, true, None);
        pool.routes.get_mut("short").unwrap().touched += Duration::from_micros(1);
        pool.clear_vacant(&old, vec!["short".into()]);
        assert!(pool.choose(3).is_none());
        let current = pool.unsettled_holds();
        pool.clear_vacant(&current, vec!["short".into()]);
        assert_eq!(pool.choose(3).context("released")?.id, node.id);
        assert!(pool.routes["short"].confirmed);
        Ok(())
    }

    #[tokio::test]
    async fn mesh_rejected_renewal_keeps_only_the_original_hold() -> Result<()> {
        let mut race = Race::new()?;
        race.sample(false);
        let pool = &mut race.pool;
        let node = pool
            .try_reserve("renew", Some(3))
            .expect("initial admission")
            .context("reserve")?;
        pool.settle("renew", &node, true, None);
        let original = Instant::now() - Duration::from_secs(58);
        pool.routes.get_mut("renew").unwrap().touched = original;
        pool.try_reserve("renew", None)
            .expect("renewal")
            .context("renew")?;
        pool.settle("renew", &node, false, None);
        assert_eq!(pool.routes["renew"].reserved_at, original);
        assert!(pool.routes["renew"].pending);
        Ok(())
    }

    #[tokio::test]
    async fn pressure_after_a_child_loss_still_allows_a_safe_drain() -> Result<()> {
        let mut race = Race::new()?;
        race.sample(false);
        let p = &mut race.pool;
        p.desired = 3;
        let mut g = guard::Guard::default();
        g.record_at(
            Instant::now(),
            Some(host_pressure::Reading {
                cpu_percent: 10,
                memory_percent: 90,
                available_mib: 300,
            }),
        );
        p.guard = Some(g);
        assert_eq!(p.report()["reason"], "unavailable");
        assert_eq!(p.target(), None);
        p.spare_since = Some(Instant::now() - COOL_DOWN);
        p.nodes[0].sample["queuedMessages"] = json!(40);
        assert_eq!(p.target(), None);
        assert!(p.spare_since.is_none());
        p.nodes[0].sample["queuedMessages"] = json!(0);
        p.spare_since = Some(Instant::now() - COOL_DOWN);
        assert_eq!(p.target(), Some(1));
        let (changes, failed) = p.attach(1, vec![])?;
        assert!(failed.is_none());
        assert_eq!(changes.len(), 1);
        assert!(changes[0].1 && Arc::ptr_eq(&changes[0].0, &race.b));
        Ok(())
    }

    #[tokio::test]
    async fn a_late_answer_to_an_older_drain_never_retires_a_reopened_node() -> Result<()> {
        // `b` handles both changes in either order; the reopening is answered first.
        for drained_last in [false, true] {
            let mut race = Race::new()?;
            race.answered(race.reopen, false)?;
            race.answered(race.drain, true)?;
            ensure!(
                !race.pool.nodes[1].retiring,
                "a late answer retired a reopened node"
            );
            ensure!(race.sample(drained_last).is_empty());
            ensure!(race.pool.retire().is_empty(), "a reopened node was stopped");
            if drained_last {
                // `b` drained after it reopened: the next resize reopens it again.
                ensure!(race.pool.target() == Some(2));
                let (changes, _) = race.pool.attach(2, vec![])?;
                ensure!(changes.len() == 1 && Arc::ptr_eq(&changes[0].0, &race.b));
                ensure!(!changes[0].1);
            } else {
                ensure!(race.pool.target().is_none() && !race.pool.nodes[1].draining());
            }
        }
        Ok(())
    }

    #[tokio::test]
    async fn an_older_drain_answered_first_never_stops_a_reopened_node() -> Result<()> {
        let mut race = Race::new()?;
        // Refresh records the drain's answer and then retires drained nodes,
        // before the reopening is answered.
        race.answered(race.drain, true)?;
        ensure!(race.pool.retire().is_empty(), "a reopened node was stopped");
        race.answered(race.reopen, false)?;
        ensure!(!race.pool.nodes[1].draining() && race.pool.target().is_none());
        Ok(())
    }
}
