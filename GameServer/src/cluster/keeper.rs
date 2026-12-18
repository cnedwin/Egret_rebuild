// SPDX-License-Identifier: Apache-2.0
//! Node-level lease renewal. Once a second one statement renews every room
//! lease this node still holds whose actor made progress recently. Renewal
//! skips a row that a room write holds instead of waiting for it, never
//! revives an expired lease and never extends another owner's or an older
//! epoch's lease. Room writes still check the fence themselves.
use super::*;
use std::{
    collections::HashMap,
    sync::{
        Mutex as Plain, PoisonError, Weak,
        atomic::{AtomicBool, Ordering},
    },
    time::Instant,
};

// A room whose actor showed no progress for this long is left to expire.
const PROGRESS: Duration = Duration::from_secs(3);

const RENEW: &str = "WITH keys AS (
        SELECT * FROM unnest($1::text[], $2::bigint[]) AS k(room_id, epoch)
     ), held AS (
        SELECT r.room_id FROM egs_rooms r JOIN keys k USING (room_id)
        WHERE r.epoch = k.epoch AND r.owner = $3 AND r.lease_until > clock_timestamp()
     ), free AS (
        SELECT r.room_id FROM egs_rooms r JOIN keys k USING (room_id)
        WHERE r.epoch = k.epoch AND r.owner = $3 AND r.lease_until > clock_timestamp()
        FOR UPDATE OF r SKIP LOCKED
     ), renewed AS (
        UPDATE egs_rooms r SET lease_until = clock_timestamp() + make_interval(secs => $4::integer)
        FROM free f WHERE r.room_id = f.room_id AND r.lease_until > clock_timestamp()
        RETURNING r.room_id
     )
     SELECT h.room_id, h.room_id IN (SELECT room_id FROM renewed) FROM held h";

fn plain<T>(lock: &Plain<T>) -> std::sync::MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(super) struct Mark {
    pub(super) progress: Plain<Instant>,
    lost: AtomicBool,
}

struct Entry {
    epoch: u64,
    serial: u64,
    mark: Arc<Mark>,
}

#[derive(Default)]
pub(super) struct Registry {
    rooms: Plain<(u64, HashMap<String, Entry>)>,
}

impl Registry {
    pub(super) fn progress(&self, room: &str) {
        if let Some(entry) = plain(&self.rooms).1.get(room) {
            *plain(&entry.mark.progress) = Instant::now();
        }
    }
}

/// Registration of one claimed room with the node's keeper. Dropping it stops
/// renewal, so an actor that ends for any reason lets its lease expire.
pub struct LeaseHandle {
    cluster: Weak<Inner>,
    room: String,
    serial: u64,
    pub(super) mark: Arc<Mark>,
}

impl LeaseHandle {
    pub fn progress(&self) {
        *plain(&self.mark.progress) = Instant::now();
    }
    /// The keeper found the lease expired or held by another owner or epoch.
    pub fn lost(&self) -> bool {
        self.mark.lost.load(Ordering::Acquire)
    }
}

impl Drop for LeaseHandle {
    fn drop(&mut self) {
        if let Some(cluster) = self.cluster.upgrade() {
            let mut rooms = plain(&cluster.leases.rooms);
            if rooms
                .1
                .get(&self.room)
                .is_some_and(|e| e.serial == self.serial)
            {
                rooms.1.remove(&self.room);
            }
        }
    }
}

impl Cluster {
    /// Register a claimed room for renewal by this node's keeper.
    pub fn keep(&self, room: &str, epoch: u64) -> LeaseHandle {
        let mark = Arc::new(Mark {
            progress: Plain::new(Instant::now()),
            lost: AtomicBool::new(false),
        });
        let mut rooms = plain(&self.leases.rooms);
        rooms.0 += 1;
        let serial = rooms.0;
        rooms.1.insert(
            room.into(),
            Entry {
                epoch,
                serial,
                mark: mark.clone(),
            },
        );
        LeaseHandle {
            cluster: Arc::downgrade(&self.0),
            room: room.into(),
            serial,
            mark,
        }
    }

    /// Start the once-a-second keeper on the upkeep session. It stops with
    /// the last reference to this cluster.
    pub fn start_keeper(&self) {
        let cluster = Arc::downgrade(&self.0);
        tokio::spawn(async move {
            let mut tick = tokio::time::interval(Duration::from_secs(1));
            tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                tick.tick().await;
                let Some(cluster) = cluster.upgrade() else {
                    return;
                };
                if let Err(e) = cluster.keep_leases().await {
                    eprintln!("Lease renewal deferred: {e}");
                }
            }
        });
    }
}

impl Inner {
    // One renewal round. Returns the number of leases extended.
    pub(super) async fn keep_leases(&self) -> Result<usize> {
        let due: Vec<(String, i64, Arc<Mark>)> = plain(&self.leases.rooms)
            .1
            .iter()
            .filter(|(_, e)| plain(&e.mark.progress).elapsed() < PROGRESS)
            .map(|(room, e)| Ok((room.clone(), i64::try_from(e.epoch)?, e.mark.clone())))
            .collect::<Result<_>>()?;
        if due.is_empty() {
            return Ok(0);
        }
        let rooms: Vec<&str> = due.iter().map(|(room, ..)| room.as_str()).collect();
        let epochs: Vec<i64> = due.iter().map(|(_, epoch, _)| *epoch).collect();
        let held: HashMap<String, bool> = self
            .run(Lane::Maintenance, async |client| {
                Ok(client
                    .query(RENEW, &[&rooms, &epochs, &self.node, &LEASE_SECONDS])
                    .await?
                    .into_iter()
                    .map(|row| (row.get(0), row.get(1)))
                    .collect())
            })
            .await?;
        for (room, _, mark) in &due {
            if !held.contains_key(room) {
                mark.lost.store(true, Ordering::Release);
            }
        }
        Ok(held.values().filter(|&&renewed| renewed).count())
    }
}
