// SPDX-License-Identifier: Apache-2.0
//! Operator-only node metrics. Room identifiers and player data stay private.
use super::*;
use axum::extract::ws::Utf8Bytes;
use std::{
    collections::VecDeque,
    sync::{PoisonError, atomic::Ordering},
};
use tokio::sync::oneshot;

// Each table is sampled under its own lock. The reason describes current
// saturation, whereas rejected counts refusals over the process lifetime.
pub(super) fn quota(used: usize, limit: usize, rejected: u64, reason: &str) -> Value {
    json!({"used":used,"limit":limit,"remaining":limit.saturating_sub(used),
        "rejected":rejected,"reason":(used >= limit).then_some(reason)})
}

pub(super) const SOCKET_LIMIT: usize = 512;
/// Upgraded sockets that have not yet presented a verified credential, per
/// node. They wait outside the connection limit above.
pub(super) const WAITING_LIMIT: usize = 64;
/// A client sends its join frame as soon as the socket opens.
const JOIN_WINDOW: Duration = Duration::from_secs(2);

/// Sockets waiting for a join frame and its verification. They hold none of
/// the connection permits. When the budget is full the socket that has
/// waited longest gives way, so silent sockets cannot keep a player out.
pub(super) struct Waiting {
    limit: usize,
    queue: std::sync::Mutex<(u64, Queue)>,
}
/// Each waiting socket's serial and the signal that asks it to give way.
type Queue = VecDeque<(u64, oneshot::Sender<()>)>;
pub(super) struct Wait {
    waiting: Arc<Waiting>,
    serial: u64,
    evicted: oneshot::Receiver<()>,
    deadline: tokio::time::Instant,
}
impl Waiting {
    pub(super) fn new(limit: usize) -> Arc<Self> {
        Arc::new(Self {
            limit: limit.max(1),
            queue: Default::default(),
        })
    }
    pub(super) fn enter(self: &Arc<Self>) -> Wait {
        let (sender, evicted) = oneshot::channel();
        let mut queue = self.queue.lock().unwrap_or_else(PoisonError::into_inner);
        queue.0 += 1;
        let serial = queue.0;
        if queue.1.len() >= self.limit
            && let Some((_, oldest)) = queue.1.pop_front()
        {
            let _ = oldest.send(());
        }
        queue.1.push_back((serial, sender));
        Wait {
            waiting: self.clone(),
            serial,
            evicted,
            deadline: tokio::time::Instant::now() + JOIN_WINDOW,
        }
    }
}
impl Wait {
    // Verification may wait for a table transition or a database allocation.
    // It shares the socket's original deadline and eviction signal.
    pub(super) async fn verify<T>(
        &mut self,
        check: impl Future<Output = Result<T, &'static str>>,
    ) -> Result<T, &'static str> {
        tokio::select! {
            biased;
            _=&mut self.evicted=>Err("ROOM_UNAVAILABLE"),
            _=tokio::time::sleep_until(self.deadline)=>Err("ROOM_UNAVAILABLE"),
            answer=check=>{
                let value=answer?;
                let mut queue=self.waiting.queue.lock().unwrap_or_else(PoisonError::into_inner);
                if tokio::time::Instant::now()>=self.deadline{return Err("ROOM_UNAVAILABLE")}
                let i=queue.1.iter().position(|(s,_)|*s==self.serial).ok_or("ROOM_UNAVAILABLE")?;
                queue.1.remove(i);
                Ok(value)
            },
        }
    }
    /// The join frame, read within the join window unless a newer socket
    /// needs this place first. A socket that gave way may try again.
    pub(super) async fn join(&mut self, ws: &mut WebSocket) -> Result<Utf8Bytes, &'static str> {
        tokio::select! {
            frame = tokio::time::timeout_at(self.deadline, ws.next()) => match frame {
                Ok(Some(Ok(Ws::Text(text)))) => Ok(text),
                _ => Err("INVALID_JOIN"),
            },
            _ = &mut self.evicted => Err("ROOM_UNAVAILABLE"),
        }
    }
}
impl Drop for Wait {
    fn drop(&mut self) {
        let mut queue = self
            .waiting
            .queue
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        queue.1.retain(|(serial, _)| *serial != self.serial);
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Drain {
    draining: bool,
}

pub(super) async fn read(
    State(app): State<Shared>,
    request: Request,
) -> Result<Json<Value>, StatusCode> {
    authorize(&app, request.headers())?;
    if request.uri().query().is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    timeout(DEADLINE, to_bytes(request.into_body(), 0))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    Ok(app.sample(None).await)
}

pub(super) async fn drain(
    State(app): State<Shared>,
    request: Request,
) -> Result<Json<Value>, StatusCode> {
    if request.uri().query().is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let Drain { draining } = admin_body(&app, request).await?;
    Ok(app.sample(Some(draining)).await)
}

impl Gateway {
    pub(super) fn rejected(&self) {
        self.rejected.fetch_add(1, Ordering::Relaxed);
    }

    // Reservations and grants stay usable for live rooms during drain,
    // including a room on another owner. Hub::enter enforces the final limit.
    pub(super) async fn admit_room(&self, id: &str) -> Result<(), StatusCode> {
        if self.hub.admits(id).await {
            return Ok(());
        }
        if let Some(db) = &self.hub.database
            && let Ok(Some(owner)) = db.owner(id).await
            && self.target(&owner).is_some()
        {
            return Ok(());
        }
        self.rejected();
        Err(StatusCode::SERVICE_UNAVAILABLE)
    }

    async fn sample(&self, drain: Option<bool>) -> Json<Value> {
        let (draining, rooms, queued, routes) = self.hub.capacity(drain, self.managed).await;
        let free = self.capacity.available_permits();
        let tables = self.hub.turn_tables;
        let sockets = tables.map_or(SOCKET_LIMIT, |p| p.sockets());
        let limit = self.hub.room_limit();
        let load = self.hub.rules.load_sample();
        let mut sample = json!({
            "version":1,"nodeId":self.node,"game":self.hub.settings.game,"buildHash":self.hub.settings.id(),"port":self.port,
            "draining":draining,"activeRooms":rooms,"roomLimit":limit,
            "availableRooms":if draining || free == 0 {0} else {limit.saturating_sub(rooms)},
            "connections":sockets - free,"connectionLimit":sockets,"availableConnections":free,
            "queuedMessages":queued,"rejected":self.rejected.load(Ordering::Relaxed),
            "ruleWorkers":self.rule_workers,"rulesBusy":load.busy,"rulesQueued":load.queued,
            "ruleCalls":load.calls,"ruleFailures":load.failures,
            "ruleLatencyUs":load.total_us.checked_div(load.calls).unwrap_or(0),"ruleMaxLatencyUs":load.max_us,
        });
        sample["pid"] = json!(std::process::id());
        sample["playerSeats"] = json!(self.hub.player_seats.load(Ordering::Relaxed));
        sample["ruleProcesses"] = json!({"private":load.private_processes,"shared":load.shared_processes,"spawned":load.spawned_processes});
        if let Some(profile) = tables {
            sample["turnTables"] = profile.usage(rooms);
        }
        sample["layoutCapacity"] = self.layout_capacity().await;
        if let (Some(routes), Some(key)) = (routes, self.admin.as_deref()) {
            let tags: Vec<_> = routes.iter().map(|id| fleet::route_tag(key, id)).collect();
            sample["managedRoutes"] = json!(tags);
        }
        self.describe_layout(&mut sample);
        if let Some(discovery) = &self.discovery {
            sample["peers"] = discovery.peers(self);
        }
        Json(sample)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_socket_that_waited_longest_gives_way() {
        let waiting = Waiting::new(2);
        let mut first = waiting.enter();
        let left = waiting.enter();
        drop(left);
        let mut third = waiting.enter();
        assert!(first.evicted.try_recv().is_err());
        let _fourth = waiting.enter();
        assert!(first.evicted.try_recv().is_ok());
        assert!(third.evicted.try_recv().is_err());
        drop(first);
        assert_eq!(waiting.queue.lock().unwrap().1.len(), 2);
    }
}

#[cfg(test)]
#[tokio::test]
async fn verification_cannot_outlive_an_evicted_join() {
    let waiting = Waiting::new(1);
    let mut first = waiting.enter();
    let _next = waiting.enter();
    let mut during = waiting.enter();
    let result = during
        .verify(async {
            let _replacement = waiting.enter();
            Ok(())
        })
        .await;
    assert_eq!(result, Err("ROOM_UNAVAILABLE"));
    assert_eq!(
        first.verify(async { Ok(()) }).await,
        Err("ROOM_UNAVAILABLE")
    );
}
