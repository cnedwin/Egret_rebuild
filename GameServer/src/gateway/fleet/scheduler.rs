// SPDX-License-Identifier: Apache-2.0
//! Reserve the full player layout and one spectator slot before handing out
//! credentials. Sampling reconciles these provisional charges with live actors.
use super::*;

const HOLD: Duration = Duration::from_secs(60);
const COOL_DOWN: Duration = Duration::from_secs(90);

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
    fn seats(&self) -> usize {
        self.nodes
            .first()
            .and_then(|n| n.sample["room"]["playerCount"].as_u64())
            .unwrap_or(2) as usize
            + 1
    }
    fn usage(&self, n: &Node) -> Usage {
        let limit = self.options.rooms_per_node as usize;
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
        used.pressure = ratio(used.rooms, limit).max(ratio(used.sockets, capacity::SOCKET_LIMIT));
        if n.ready && !n.draining() {
            used.headroom = capacity::SOCKET_LIMIT.saturating_sub(used.sockets);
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
    pub(super) async fn reserve(
        &mut self,
        id: &str,
        seats: Option<usize>,
    ) -> Result<Arc<Process>, StatusCode> {
        let seats = seats.unwrap_or_else(|| self.seats());
        if let Some(node) = self.lookup(id) {
            let r = self.routes.get_mut(id).unwrap();
            if r.inflight == 0 {
                r.reserved_at = Instant::now();
            }
            r.inflight += 1;
            return Ok(node);
        }
        if self
            .routes
            .get(id)
            .is_some_and(|r| r.active || r.pending || r.inflight > 0)
        {
            return Err(UNAVAILABLE);
        }
        if self.routes.len() >= 4096 * usize::from(self.options.max_nodes)
            && !self.routes.contains_key(id)
        {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        let previous = self.routes.get(id);
        let layout = previous.and_then(|r| r.layout);
        let confirmed = previous.is_some_and(|r| r.confirmed);
        let touched = previous.map_or_else(Instant::now, |r| r.touched);
        let seats = layout.map_or(seats, |l| usize::from(l.player_count) + 1);
        let mut choice = self.choose(seats);
        if choice.is_none() {
            self.refresh().await;
            choice = self.choose(seats);
            if choice.is_none()
                && self.options.auto
                && self.desired < self.options.max_nodes as usize
            {
                self.resize(self.desired + 1)
                    .await
                    .map_err(|_| UNAVAILABLE)?;
                choice = self.choose(seats);
            }
        }
        let p = choice.ok_or(UNAVAILABLE)?;
        self.routes.insert(
            id.into(),
            Route {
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
        Ok(p)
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
                    route.seats = usize::from(l.player_count) + 1;
                }
            }
            if route.inflight == 0 && !success {
                if !route.confirmed {
                    self.routes.remove(id);
                } else if route.touched.elapsed() > HOLD {
                    route.pending = false;
                }
            }
        }
    }
    pub(super) async fn refresh(&mut self) {
        futures_util::future::join_all(self.nodes.iter_mut().map(|n| n.update(None))).await;
        self.routes.retain(|_, r| {
            !r.node.is_empty() || r.touched.elapsed() < Duration::from_secs(LOGIN_SECONDS)
        });
        for i in (0..self.nodes.len()).rev() {
            let n = &self.nodes[i];
            if !n.ready && !n.process.alive().await {
                self.routes.retain(|_, r| r.node != n.process.id);
                self.nodes.remove(i);
                continue;
            }
            if !n.ready {
                continue;
            }
            self.routes.retain(|id, r| {
                if r.node != n.process.id {
                    return true;
                }
                r.active = n.active.contains(id);
                if r.active || r.reserved_at.elapsed() > HOLD {
                    r.pending = false;
                }
                if r.reserved_at.elapsed() > HOLD {
                    r.inflight = 0;
                }
                r.active
                    || r.inflight > 0
                    || r.touched.elapsed() < Duration::from_secs(LOGIN_SECONDS)
            });
            if n.retiring
                && !self
                    .routes
                    .values()
                    .any(|r| r.node == n.process.id && (r.inflight > 0 || r.pending))
                && n.sample["draining"] != true
            {
                let _ = self.nodes[i].update(Some(true)).await;
            }
            let n = &self.nodes[i];
            if n.ready
                && n.draining()
                && n.sample["draining"] == true
                && n.active.is_empty()
                && n.count("connections") == 0
                && !self
                    .routes
                    .values()
                    .any(|r| r.node == n.process.id && r.inflight > 0)
            {
                n.process.stop().await;
                // Pending capacity expires sooner than a valid login grant.
                // Remember the signed layout without keeping a retired node alive.
                for r in self.routes.values_mut().filter(|r| r.node == n.process.id) {
                    r.node.clear();
                }
                self.nodes.remove(i);
            }
        }
    }
    pub(super) async fn resize(&mut self, count: usize) -> Result<()> {
        ensure!(
            (1..=self.options.max_nodes as usize).contains(&count),
            "Invalid fleet size"
        );
        // Let every addition finish starting before committing the desired
        // size. One failed child never cancels a sibling in the middle of its
        // start; the children that started are kept and the failure is reported.
        let mut added = Vec::new();
        let mut failure = None;
        let pending = (self.nodes.len()..count).map(|_| Node::spawn(&self.root, &self.options));
        for started in futures_util::future::join_all(pending).await {
            let n = match started {
                Ok(n) => n,
                Err(error) => {
                    failure.get_or_insert(error);
                    continue;
                }
            };
            if self.build.is_null() {
                self.build = n.sample["buildHash"].clone();
            }
            ensure!(
                self.build == n.sample["buildHash"],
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
        for (index, (_, _, i)) in order.into_iter().enumerate() {
            let drain = index >= count;
            if drain
                && self
                    .routes
                    .values()
                    .any(|r| r.node == self.nodes[i].process.id && (r.pending || r.inflight > 0))
            {
                // First close new admissions at the router. The process stays
                // open until tickets in flight arrive or the reservation expires.
                self.nodes[i].retiring = true;
            } else if self.nodes[i].draining() != drain {
                self.nodes[i].update(Some(drain)).await?;
            }
        }
        self.desired = count;
        self.last_change = Instant::now();
        self.spare_since = None;
        failure.map_or(Ok(()), Err)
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
            sample["roomLimit"] = json!(self.options.rooms_per_node);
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
        let (suggestion, reason) = if serving < desired {
            (desired, "unavailable")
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
        } else if desired > 1 && load < 350 * (desired - 1) && workers == 0 {
            (desired - 1, "spare")
        } else {
            (desired, "steady")
        };
        json!({"version":1,"game":self.nodes.first().map(|n|&n.sample["game"]),"buildHash":self.build,
            "nodes":nodes,"activeRooms":rooms,"reservedRooms":reserved,"connections":connections,
            "availableRooms":free_rooms,"availableConnections":free_seats,"estimatedRooms":estimated,
            "desiredNodes":desired,"recommendedNodes":suggestion,"maxNodes":max,"reason":reason,"auto":self.options.auto})
    }
    pub(super) async fn reconcile(&mut self) -> Result<()> {
        let count = self.nodes.iter().filter(|n| !n.draining()).count();
        if count != self.desired {
            return self.resize(self.desired).await;
        }
        if !self.options.auto {
            return Ok(());
        }
        let report = self.report();
        let target = report["recommendedNodes"].as_u64().unwrap() as usize;
        if target < self.desired {
            if self.spare_since.get_or_insert_with(Instant::now).elapsed() >= COOL_DOWN {
                self.resize(target).await?;
            }
        } else {
            self.spare_since = None;
            if target > self.desired && self.last_change.elapsed() >= Duration::from_secs(2) {
                self.resize(target).await?;
            }
        }
        Ok(())
    }
}
