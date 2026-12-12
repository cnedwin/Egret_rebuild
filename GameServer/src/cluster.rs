// SPDX-License-Identifier: Apache-2.0
//! PostgreSQL is the authority for room epochs, durable snapshots and settlement.
//! Use a private database connection. This adapter does not terminate TLS.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::time::Duration;
use tokio::{
    sync::{Mutex, Semaphore},
    time::timeout,
};
use tokio_postgres::{Client, Config, NoTls, Transaction};

#[cfg(test)]
#[path = "../storage/tests.rs"]
mod tests;

// Leave time to retire a request before the next four-second lease.
const IO_LIMIT: Duration = Duration::from_secs(3);
const LEASE_SECONDS: i32 = 4;

pub struct Lease {
    pub epoch: u64,
    pub seq: u64,
    pub snapshot: Option<Value>,
    pub refusals: Value,
}

pub struct Allocation {
    pub layout: crate::seats::Layout,
    pub build_hash: String,
    pub owner: Option<String>,
}

pub struct Cluster {
    node: String,
    config: Config,
    clients: Mutex<Vec<Client>>,
    capacity: Semaphore,
}

impl Cluster {
    pub async fn connect(url: &str, node: &str) -> Result<Self> {
        ensure!(!node.is_empty(), "missing node ID");
        let mut config: Config = url.parse()?;
        config.connect_timeout(IO_LIMIT);
        let cluster = Self {
            node: node.into(),
            config,
            clients: Mutex::new(Vec::new()),
            capacity: Semaphore::new(4),
        };
        cluster
            .run(async |client| {
                let tx = client.transaction().await?;
                tx.batch_execute(include_str!("../storage/schema.sql"))
                    .await?;
                tx.commit().await?;
                Ok(())
            })
            .await?;
        Ok(cluster)
    }

    // Cancellation drops the in-flight session. On an unknown commit outcome
    // read the durable receipt on the next claim, never issue a blind retry.
    async fn run<T>(&self, action: impl AsyncFnOnce(&mut Client) -> Result<T>) -> Result<T> {
        timeout(IO_LIMIT, async {
            // Limit sessions per node without stalling independent rooms behind one slow query.
            let _permit = self.capacity.acquire().await?;
            let available = self.clients.lock().await.pop();
            let mut client = match available.filter(|c| !c.is_closed()) {
                Some(client) => client,
                None => {
                    let (client, connection) = self.config.connect(NoTls).await?;
                    tokio::spawn(connection);
                    client
                        .batch_execute(
                            "SET statement_timeout = 2500;
                         SET lock_timeout = 1000;
                         SET idle_in_transaction_session_timeout = 3000;
                         SET synchronous_commit = on;",
                        )
                        .await?;
                    client
                }
            };
            let result = action(&mut client).await;
            // A closed session may still appear open just after a transport failure.
            // Only recycle a connection after a successful operation.
            if result.is_ok() {
                self.clients.lock().await.push(client);
            }
            result
        })
        .await
        .context("room storage timed out")?
    }

    pub async fn layout(
        &self,
        room: &str,
        create: Option<(&str, crate::seats::Layout)>,
    ) -> Result<Option<crate::seats::Layout>> {
        Ok(self.allocation(room, create).await?.map(|row| row.layout))
    }

    // The first allocator wins even when two nodes create the same room.
    // Read its settings identity and live owner in the same snapshot as its layout.
    pub async fn allocation(
        &self,
        room: &str,
        create: Option<(&str, crate::seats::Layout)>,
    ) -> Result<Option<Allocation>> {
        self.run(async |client| {
            let tx = client.transaction().await?;
            if let Some((build, layout)) = create {
                let count = tx
                    .execute(
                        "INSERT INTO egs_rooms(room_id,build_hash,owner) VALUES ($1,$2,$3)
                    ON CONFLICT(room_id) DO NOTHING",
                        &[&room, &build, &self.node],
                    )
                    .await?;
                if count == 1 {
                    tx.execute(
                        "INSERT INTO egs_room_layouts(room_id,layout) VALUES ($1,$2)",
                        &[&room, &serde_json::to_value(layout)?],
                    )
                    .await?;
                    tx.commit().await?;
                    return Ok(Some(Allocation {
                        layout,
                        build_hash: build.to_owned(),
                        owner: None,
                    }));
                }
            }
            let row = tx
                .query_opt(
                    "SELECT layout, build_hash,
                            CASE WHEN lease_until > clock_timestamp() THEN owner END
                     FROM egs_room_layouts JOIN egs_rooms USING (room_id) WHERE room_id=$1",
                    &[&room],
                )
                .await?;
            tx.commit().await?;
            row.map(|r| {
                let layout =
                    serde_json::from_value::<crate::seats::Layout>(r.try_get::<_, Value>(0)?)?;
                Ok(Allocation {
                    layout: layout.validate()?,
                    build_hash: r.try_get(1)?,
                    owner: r.try_get(2)?,
                })
            })
            .transpose()
        })
        .await
    }

    pub fn owns_lease(&self, owner: &str) -> bool {
        self.node == owner
    }

    pub async fn owner(&self, room: &str) -> Result<Option<String>> {
        self.run(async |client| {
            let row = client
                .query_opt(
                    "SELECT owner FROM egs_rooms
                 WHERE room_id = $1 AND lease_until > clock_timestamp()",
                    &[&room],
                )
                .await?;
            Ok(row.map(|r| r.get(0)))
        })
        .await
    }

    pub async fn check_build(&self, room: &str, build: &str) -> Result<()> {
        self.run(async |client| {
            let row = client
                .query_one(
                    "SELECT build_hash FROM egs_rooms WHERE room_id = $1",
                    &[&room],
                )
                .await?;
            ensure!(row.get::<_, &str>(0) == build, "room build mismatch");
            Ok(())
        })
        .await
    }

    pub async fn claim(&self, room: &str, build: &str) -> Result<Option<Lease>> {
        self.run(async |client| {
            let tx = client.transaction().await?;
            tx.execute(
                "INSERT INTO egs_rooms (room_id, build_hash, owner) VALUES ($1, $2, $3)
                 ON CONFLICT (room_id) DO NOTHING",
                &[&room, &build, &self.node],
            )
            .await?;
            let row = tx
                .query_one(
                    "SELECT build_hash FROM egs_rooms WHERE room_id = $1 FOR UPDATE",
                    &[&room],
                )
                .await?;
            ensure!(row.get::<_, &str>(0) == build, "room build mismatch");
            let lease = tx
                .query_opt(
                    "WITH stamp AS (SELECT clock_timestamp() AS t)
                 UPDATE egs_rooms SET owner = $2,
                    epoch = CASE WHEN lease_until > t THEN epoch ELSE epoch + 1 END,
                    lease_until = t + make_interval(secs => $3::integer)
                 FROM stamp
                 WHERE room_id = $1 AND (owner = $2 OR lease_until <= t)
                 RETURNING epoch, seq, snapshot",
                    &[&room, &self.node, &LEASE_SECONDS],
                )
                .await?;
            let Some(row) = lease else {
                tx.rollback().await?;
                return Ok(None);
            };
            let lease = Lease {
                epoch: row.get::<_, i64>(0).try_into()?,
                seq: row.get::<_, i64>(1).try_into()?,
                snapshot: row.get(2),
                refusals:tx.query_one(
                    "SELECT coalesce(jsonb_object_agg(command_key, receipt), '{}'::jsonb) FROM egs_refusals WHERE room_id=$1",
                    &[&room]).await?.get(0),
            };
            validate(&tx, room).await?;
            tx.commit().await?;
            Ok(Some(lease))
        })
        .await
    }

    pub async fn refuse(
        &self,
        room: &str,
        epoch: u64,
        seq: u64,
        key: &str,
        receipt: &Value,
    ) -> Result<()> {
        self.run(async |client| {
            let tx = lock_room(client, room).await?;
            let count = tx
                .execute(
                    "INSERT INTO egs_refusals (room_id,command_key,receipt)
                 SELECT room_id,$5,$6 FROM egs_rooms
                 WHERE room_id=$1 AND owner=$2 AND epoch=$3 AND seq=$4
                   AND lease_until>clock_timestamp()",
                    &[
                        &room,
                        &self.node,
                        &i64::try_from(epoch)?,
                        &i64::try_from(seq)?,
                        &key,
                        &receipt,
                    ],
                )
                .await?;
            ensure!(count == 1, "Stale refusal");
            tx.commit().await?;
            Ok(())
        })
        .await
    }

    pub async fn renew(&self, room: &str, epoch: u64) -> Result<()> {
        self.set_lease(room, epoch, LEASE_SECONDS).await
    }

    pub async fn release(&self, room: &str, epoch: u64) -> Result<()> {
        self.set_lease(room, epoch, 0).await
    }

    async fn set_lease(&self, room: &str, epoch: u64, seconds: i32) -> Result<()> {
        self.run(async |client| {
            let tx = lock_room(client, room).await?;
            let n = tx.execute(
                "UPDATE egs_rooms SET lease_until = clock_timestamp() + make_interval(secs => $4::integer)
                 WHERE room_id = $1 AND owner = $2 AND epoch = $3 AND lease_until > clock_timestamp()",
                &[&room, &self.node, &i64::try_from(epoch)?, &seconds],
            ).await?;
            ensure!(n == 1, "room lease lost");
            tx.commit().await?;
            Ok(())
        }).await
    }

    pub async fn commit(
        &self,
        room: &str,
        epoch: u64,
        expected_seq: u64,
        snapshot: &Value,
        event: &Value,
        winner: Option<&str>,
    ) -> Result<()> {
        self.run(async |client| {
            let tx = lock_room(client, room).await?;
            let n = tx
                .execute(
                    "WITH advance AS (
                    UPDATE egs_rooms SET seq = seq + 1, snapshot = $5, winner = $6
                    WHERE room_id = $1 AND owner = $2 AND epoch = $3 AND seq = $4
                        AND lease_until > clock_timestamp() AND winner IS NULL
                    RETURNING room_id, seq, epoch, snapshot
                 )
                 INSERT INTO egs_events (room_id, seq, epoch, event, event_hash, snapshot_hash)
                 SELECT room_id, seq, epoch, $7::jsonb,
                     sha256(convert_to($7::jsonb::text, 'UTF8')),
                     sha256(convert_to(snapshot::text, 'UTF8'))
                 FROM advance",
                    &[
                        &room,
                        &self.node,
                        &i64::try_from(epoch)?,
                        &i64::try_from(expected_seq)?,
                        snapshot,
                        &winner,
                        event,
                    ],
                )
                .await?;
            ensure!(n == 1, "expired, stale or finished room");
            if let Some(winner) = winner {
                tx.execute(
                    "WITH awarded AS (
                        INSERT INTO egs_results (room_id, winner) VALUES ($1, $2) RETURNING room_id
                     )
                     INSERT INTO egs_outbox (room_id) SELECT room_id FROM awarded",
                    &[&room, &winner],
                )
                .await?;
            }
            tx.commit().await?;
            Ok(())
        })
        .await
    }

    pub async fn history(&self, room: &str) -> Result<Vec<Value>> {
        self.run(async |client| {
            let tx = lock_room(client, room).await?;
            validate(&tx, room).await?;
            let events = tx
                .query(
                    "SELECT event FROM egs_events WHERE room_id = $1 ORDER BY seq",
                    &[&room],
                )
                .await?
                .into_iter()
                .map(|row| row.get(0))
                .collect();
            tx.commit().await?;
            Ok(events)
        })
        .await
    }
}

// Acquire the row before checking database time. A blocked writer can outlive
// the lease it held when it entered the lock queue.
async fn lock_room<'a>(client: &'a mut Client, room: &str) -> Result<Transaction<'a>> {
    let tx = client.transaction().await?;
    tx.query_one(
        "SELECT room_id FROM egs_rooms WHERE room_id = $1 FOR UPDATE",
        &[&room],
    )
    .await?;
    Ok(tx)
}

async fn validate(tx: &Transaction<'_>, room: &str) -> Result<()> {
    // Sequence numbers are positive and unique. Count and maximum together
    // establish contiguity through the last full snapshot.
    let valid: bool = tx.query_one(
        "SELECT log.entries = r.seq AND log.last_seq = r.seq AND log.intact
            AND (r.seq = 0 OR e.snapshot_hash = sha256(convert_to(r.snapshot::text, 'UTF8')))
            AND r.winner IS NOT DISTINCT FROM result.winner
            AND (r.winner IS NULL OR task.room_id IS NOT NULL)
         FROM egs_rooms r
         LEFT JOIN egs_events e ON (e.room_id, e.seq) = (r.room_id, r.seq)
         LEFT JOIN egs_results result ON result.room_id = r.room_id
         LEFT JOIN egs_outbox task ON task.room_id = r.room_id
         CROSS JOIN (
             SELECT count(*) entries, coalesce(max(seq), 0) last_seq,
                 coalesce(bool_and(event_hash = sha256(convert_to(event::text, 'UTF8'))), true) intact
             FROM egs_events WHERE room_id = $1
         ) log
         WHERE r.room_id = $1",
        &[&room],
    ).await?.try_get(0)?;
    ensure!(valid, "inconsistent room snapshot, event log or settlement");
    Ok(())
}
