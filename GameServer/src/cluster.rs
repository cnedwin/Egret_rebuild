// SPDX-License-Identifier: Apache-2.0
//! PostgreSQL is the authority for room epochs, durable snapshots and settlement.
//! Use a private database connection. This adapter does not terminate TLS.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{sync::Arc, time::Duration};
use tokio::{
    sync::{Mutex, Semaphore},
    time::timeout,
};
use tokio_postgres::{Client, Config, IsolationLevel, NoTls, Transaction};

pub mod discovery;
pub mod fleet;
mod keeper;
mod receipts;
pub mod tables;

type Outcome<'a> = (Option<&'a str>, Option<(&'a str, &'a Value)>);

#[cfg(test)]
#[path = "../storage/tests.rs"]
mod tests;

// Leave time to retire a request before the next four-second lease.
const IO_LIMIT: Duration = Duration::from_secs(3);
const LEASE_SECONDS: i32 = 4;
// An export reads one snapshot on its own session and never blocks room writes.
const EXPORT_LIMIT: Duration = Duration::from_secs(60);
// Admission reports a busy lane instead of queueing behind outside traffic.
const ADMISSION_WAIT: Duration = Duration::from_millis(100);
// A schema installer waits for another node's installation on its own session.
const SCHEMA_LOCK_WAIT: &str = "60s";
const SCHEMA_STATEMENT_LIMIT: &str = "90s";
const SCHEMA_LIMIT: Duration = Duration::from_secs(95);
const SCHEMA_ATTEMPTS: u32 = 3;

// Each kind of work owns its sessions. Room writes never wait for a session
// that admission or node upkeep holds, and admission never queues for long.
#[derive(Clone, Copy)]
enum Lane {
    // Room actors: claim, commit, refusal and lease changes. Four sessions.
    Rooms,
    // Public and operator admission: allocation, layout and owner reads.
    Admission,
    // A 0.4.3 credential takes the admission session only when it is idle.
    Lookup,
    // Node upkeep: local discovery registrations and the lease keeper.
    Maintenance,
}

// Sessions per pool: rooms, admission, maintenance. Six per node in total.
const SESSIONS: [usize; 3] = [4, 1, 1];

impl Lane {
    fn pool(self) -> usize {
        match self {
            Self::Rooms => 0,
            Self::Admission | Self::Lookup => 1,
            Self::Maintenance => 2,
        }
    }
}

struct Sessions {
    idle: Mutex<Vec<Client>>,
    permits: Semaphore,
}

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

// Shared with the node's lease keeper.
#[derive(Clone)]
pub struct Cluster(Arc<Inner>);

pub struct Inner {
    node: String,
    mesh_child: bool,
    table_pool: Option<String>,
    config: Config,
    pools: [Sessions; 3],
    leases: keeper::Registry,
}

impl std::ops::Deref for Cluster {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.0
    }
}

impl Cluster {
    pub async fn connect(url: &str, node: &str) -> Result<Self> {
        Self::connect_child(url, node, false).await
    }
    pub(crate) async fn connect_child(url: &str, node: &str, mesh_child: bool) -> Result<Self> {
        Self::connect_profile(url, node, mesh_child, None).await
    }

    pub(crate) async fn connect_profile(
        url: &str,
        node: &str,
        mesh_child: bool,
        table_secret: Option<&str>,
    ) -> Result<Self> {
        ensure!(!node.is_empty(), "missing node ID");
        let mut config: Config = url.parse()?;
        config.connect_timeout(IO_LIMIT);
        install_schema(&config).await?;
        Ok(Self(Arc::new(Inner {
            node: node.into(),
            mesh_child,
            // Only a domain-separated pool identifier goes to PostgreSQL.
            table_pool: table_secret.map(|key| {
                use sha2::{Digest, Sha256};
                format!(
                    "{:x}",
                    Sha256::new()
                        .chain_update(b"egs/turn-tables/v1/")
                        .chain_update(key.as_bytes())
                        .finalize()
                )
            }),
            config,
            pools: SESSIONS.map(|count| Sessions {
                idle: Mutex::new(Vec::new()),
                permits: Semaphore::new(count),
            }),
            leases: keeper::Registry::default(),
        })))
    }
}

impl Inner {
    // Cancellation drops the in-flight session. On an unknown commit outcome
    // read the durable receipt on the next claim, never issue a blind retry.
    async fn run<T>(
        &self,
        lane: Lane,
        action: impl AsyncFnOnce(&mut Client) -> Result<T>,
    ) -> Result<T> {
        let pool = &self.pools[lane.pool()];
        timeout(IO_LIMIT, async {
            // Limit sessions per lane without stalling independent rooms behind one slow query.
            let _permit = match lane {
                Lane::Rooms | Lane::Maintenance => pool.permits.acquire().await?,
                Lane::Admission => timeout(ADMISSION_WAIT, pool.permits.acquire())
                    .await
                    .context("admission storage busy")??,
                Lane::Lookup => pool
                    .permits
                    .try_acquire()
                    .context("admission storage busy")?,
            };
            let available = pool.idle.lock().await.pop();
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
                pool.idle.lock().await.push(client);
            }
            result
        })
        .await
        .context("room storage timed out")?
    }
}

impl Cluster {
    pub async fn layout(
        &self,
        room: &str,
        create: Option<(&str, crate::seats::Layout)>,
    ) -> Result<Option<crate::seats::Layout>> {
        Ok(self.allocation(room, create).await?.map(|row| row.layout))
    }

    // Admission waits for a concurrent creator's unique-key decision. The
    // next statement must see its commit, even when a deployment defaults to
    // REPEATABLE READ. Claims still lock the row before checking database time.
    async fn admission(client: &mut Client) -> Result<Transaction<'_>> {
        Ok(client
            .build_transaction()
            .isolation_level(tokio_postgres::IsolationLevel::ReadCommitted)
            .start()
            .await?)
    }

    pub async fn allocation(
        &self,
        room: &str,
        create: Option<(&str, crate::seats::Layout)>,
    ) -> Result<Option<Allocation>> {
        self.allocate(Lane::Admission, room, create).await
    }

    // Read an allocation only while the admission session is idle. A 0.4.3
    // credential whose layout is unknown may cost this read, never a queue place.
    pub async fn lookup(&self, room: &str) -> Result<Option<Allocation>> {
        self.allocate(Lane::Lookup, room, None).await
    }

    // The first allocator wins even when two nodes create the same room.
    // Read its settings identity and live owner in the same snapshot as its layout.
    async fn allocate(
        &self,
        lane: Lane,
        room: &str,
        create: Option<(&str, crate::seats::Layout)>,
    ) -> Result<Option<Allocation>> {
        self.run(lane, async |client| {
            let tx = Self::admission(client).await?;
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
        self.run(Lane::Admission, async |client| {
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
        self.run(Lane::Rooms, async |client| {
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
        self.run(Lane::Rooms, async |client| {
            let tx = Self::admission(client).await?;
            if self.mesh_child {
                fleet::lock_booking(&tx,room).await?;
                if let Some(pool)=&self.table_pool { tables::require_active(&tx,room,build,pool).await?; }
            }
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
            if self.mesh_child {
                // Exchange the reservation for the durable lease in one
                // transaction. Short matches must not leave a charged booking.
                fleet::consume(&tx,room,&self.node).await?;
            }
            let book = validate(&tx, room, true).await?;
            let mut snapshot: Option<Value> = row.get(2);
            if let Some(state) = &mut snapshot {
                if state.as_object_mut().context("Invalid snapshot")?.remove("receiptCount").is_some() {
                    state["receipts"] = book;
                } else {
                    receipts::migrate(&tx, room, state).await?;
                }
            }
            let lease = Lease {
                epoch: row.get::<_, i64>(0).try_into()?,
                seq: row.get::<_, i64>(1).try_into()?,
                snapshot,
                refusals:tx.query_one(
                    "SELECT coalesce(jsonb_object_agg(command_key, receipt), '{}'::jsonb) FROM egs_refusals WHERE room_id=$1",
                    &[&room]).await?.get(0),
            };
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
        self.run(Lane::Rooms, async |client| {
            let tx = lock_room(client, room).await?;
            let count = tx
                .execute(
                    "WITH held AS (
                    UPDATE egs_rooms
                    SET lease_until=clock_timestamp()+make_interval(secs=>$7::integer)
                    WHERE room_id=$1 AND owner=$2 AND epoch=$3 AND seq=$4
                      AND lease_until>clock_timestamp()
                    RETURNING room_id
                 )
                 INSERT INTO egs_refusals (room_id,command_key,receipt)
                 SELECT room_id,$5,$6 FROM held",
                    &[
                        &room,
                        &self.node,
                        &i64::try_from(epoch)?,
                        &i64::try_from(seq)?,
                        &key,
                        &receipt,
                        &LEASE_SECONDS,
                    ],
                )
                .await?;
            ensure!(count == 1, "Stale refusal");
            tx.commit().await?;
            Ok(())
        })
        .await?;
        self.leases.progress(room);
        Ok(())
    }

    #[cfg(test)]
    pub async fn renew(&self, room: &str, epoch: u64) -> Result<()> {
        self.set_lease(room, epoch, LEASE_SECONDS).await
    }

    pub async fn release(&self, room: &str, epoch: u64) -> Result<()> {
        self.set_lease(room, epoch, 0).await
    }

    async fn set_lease(&self, room: &str, epoch: u64, seconds: i32) -> Result<()> {
        self.run(Lane::Rooms, async |client| {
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

    pub async fn commit_step(
        &self,
        room: &str,
        epoch: u64,
        expected_seq: u64,
        snapshot: &Value,
        event: &Value,
        (winner, receipt): Outcome<'_>,
    ) -> Result<()> {
        let count = snapshot["receiptCount"]
            .as_i64()
            .context("Missing receipt count")?;
        ensure!(
            count >= 0 && snapshot.get("receipts").is_none(),
            "Expected compact snapshot"
        );
        if let Some((key, value)) = receipt {
            receipts::check(key, value, expected_seq + 1, epoch)?;
        }
        let previous = count - i64::from(receipt.is_some());
        let (key, value) = receipt.unzip();
        self.run(Lane::Rooms, async |client| {
            let tx = lock_room(client, room).await?;
            let n = tx
                .execute(
                    "WITH advance AS (
                    UPDATE egs_rooms SET seq = seq + 1, snapshot = $5, winner = $6,
                        lease_until = clock_timestamp() + make_interval(secs => $11::integer)
                    WHERE room_id = $1 AND owner = $2 AND epoch = $3 AND seq = $4
                        AND lease_until > clock_timestamp() AND winner IS NULL
                        AND coalesce((snapshot->>'receiptCount')::bigint,0) = $10
                    RETURNING room_id, seq, epoch, snapshot
                 ), accepted AS (
                    INSERT INTO egs_receipts (room_id,command_key,receipt,receipt_hash)
                    SELECT room_id,$8::text,$9::jsonb,
                        sha256(convert_to(jsonb_build_array(room_id,$8::text,$9::jsonb)::text,'UTF8'))
                    FROM advance WHERE $8::text IS NOT NULL
                 )
                 INSERT INTO egs_events (room_id, seq, epoch, event, event_hash, snapshot_hash)
                 SELECT room_id, seq, epoch, $7::jsonb,
                     sha256(convert_to($7::jsonb::text, 'UTF8')),
                     sha256(convert_to('egs-receipts-v1/' || snapshot::text, 'UTF8'))
                 FROM advance",
                    &[
                        &room,
                        &self.node,
                        &i64::try_from(epoch)?,
                        &i64::try_from(expected_seq)?,
                        snapshot,
                        &winner,
                        event,
                        &key,
                        &value,
                        &previous,
                        &LEASE_SECONDS,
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
        .await?;
        self.leases.progress(room);
        Ok(())
    }

    // Validation and the event read see one read-only snapshot on a separate
    // session. No row lock is taken, so a live room keeps committing meanwhile.
    pub async fn history(&self, room: &str) -> Result<Vec<Value>> {
        let (mut client, connection) = self.config.connect(NoTls).await?;
        let connection = tokio::spawn(connection);
        let events = timeout(EXPORT_LIMIT, async {
            client
                .batch_execute(&format!(
                    "SET statement_timeout = {0}; SET idle_in_transaction_session_timeout = {0};",
                    EXPORT_LIMIT.as_millis()
                ))
                .await?;
            let tx = client
                .build_transaction()
                .isolation_level(IsolationLevel::RepeatableRead)
                .read_only(true)
                .start()
                .await?;
            validate(&tx, room, false).await?;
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
            anyhow::Ok(events)
        })
        .await
        .context("room export timed out");
        drop(client);
        connection.abort();
        events?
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

// Install on a separate short-lived session, never on a room lane. The script
// takes the shared advisory key first, so installers of every version wait for
// each other. Waiting is the expected outcome; a lost connection, a deadlock or
// a serialization failure is retried after a jittered pause.
async fn install_schema(config: &Config) -> Result<()> {
    let mut attempt = 1;
    loop {
        let result = timeout(SCHEMA_LIMIT, async {
            let (mut client, connection) = config.connect(NoTls).await?;
            tokio::spawn(connection);
            client
                .batch_execute(&format!(
                    "SET lock_timeout = '{SCHEMA_LOCK_WAIT}';
                     SET statement_timeout = '{SCHEMA_STATEMENT_LIMIT}';"
                ))
                .await?;
            let tx = client.transaction().await?;
            tx.batch_execute(include_str!("../storage/schema.sql"))
                .await?;
            tx.commit().await
        })
        .await
        .context("schema installation timed out")?;
        match result {
            Ok(()) => return Ok(()),
            Err(error) if attempt < SCHEMA_ATTEMPTS && retryable(&error) => {
                attempt += 1;
                tokio::time::sleep(Duration::from_millis(rand::random_range(500..2000))).await;
            }
            Err(error) => return Err(error).context("cannot install the room schema"),
        }
    }
}

fn retryable(error: &tokio_postgres::Error) -> bool {
    use tokio_postgres::error::SqlState;
    error.code().is_none_or(|code| {
        *code == SqlState::T_R_DEADLOCK_DETECTED || *code == SqlState::T_R_SERIALIZATION_FAILURE
    })
}

async fn validate(tx: &Transaction<'_>, room: &str, restore: bool) -> Result<Value> {
    // Sequence numbers are positive and unique. Count and maximum together
    // establish contiguity through the last full snapshot.
    // A separate hash domain keeps an old server from admitting a compact
    // snapshot without the corresponding receipt table, even during rollback.
    let row = tx.query_one(
        "SELECT log.entries = r.seq AND log.last_seq = r.seq AND log.intact
            AND (r.seq = 0 OR e.snapshot_hash = sha256(convert_to(
                CASE WHEN r.snapshot ? 'receiptCount' THEN 'egs-receipts-v1/' ELSE '' END
                || r.snapshot::text, 'UTF8')))
            AND success.intact
            AND CASE WHEN r.snapshot ? 'receiptCount'
                THEN NOT (r.snapshot ? 'receipts') AND r.snapshot->'receiptCount' = to_jsonb(success.entries)
                ELSE success.entries = 0 END
            AND r.winner IS NOT DISTINCT FROM result.winner
            AND (r.winner IS NULL OR task.room_id IS NOT NULL),
            coalesce(success.receipts, '{}'::jsonb)
         FROM egs_rooms r
         LEFT JOIN egs_events e ON (e.room_id, e.seq) = (r.room_id, r.seq)
         LEFT JOIN egs_results result ON result.room_id = r.room_id
         LEFT JOIN egs_outbox task ON task.room_id = r.room_id
         CROSS JOIN (
             SELECT count(*) entries, coalesce(max(seq), 0) last_seq,
                 coalesce(bool_and(event_hash = sha256(convert_to(event::text, 'UTF8'))), true) intact
             FROM egs_events WHERE room_id = $1
         ) log
         CROSS JOIN (
             SELECT count(*) entries, jsonb_object_agg(command_key,receipt) FILTER (WHERE $2) receipts,
                 coalesce(bool_and(receipt_hash = sha256(convert_to(
                    jsonb_build_array(room_id,command_key,receipt)::text,'UTF8'))), true) intact
             FROM egs_receipts WHERE room_id=$1
         ) success
         WHERE r.room_id = $1",
        &[&room,&restore],
    ).await?;
    ensure!(
        row.try_get::<_, bool>(0)?,
        "inconsistent room snapshot, event log or settlement"
    );
    Ok(row.try_get(1)?)
}

// Exercise a nondefault PostgreSQL setting on these two private clients only.
// A competing allocator must see the first layout and a competing claimant
// must lose its lease without turning either conflict into a storage error.
#[cfg(test)]
#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn concurrent_admission_ignores_repeatable_read_session_defaults() -> Result<()> {
    let url = std::env::var("EGS_TEST_DATABASE_URL")?;
    let a = Cluster::connect(&url, "left").await?;
    let b = Cluster::connect(&url, "right").await?;
    // Admission and claims use separate sessions. Configure the idle one of each.
    for node in [&a, &b] {
        for lane in [Lane::Admission, Lane::Rooms] {
            node.run(lane, async |client| {
                client
                    .batch_execute("SET default_transaction_isolation = 'repeatable read'")
                    .await?;
                Ok(())
            })
            .await?;
        }
    }
    let id = format!("test-{:032x}", rand::random::<u128>());
    let layout = |count| crate::seats::Layout {
        player_count: count,
        min_players: 2,
        team_count: 0,
    };
    let (one, two) = tokio::try_join!(
        a.layout(&id, Some(("rules", layout(6)))),
        b.layout(&id, Some(("rules", layout(8))))
    )?;
    assert!(one == Some(layout(6)) || one == Some(layout(8)));
    assert_eq!(one, two);
    let (left, right) = tokio::try_join!(a.claim(&id, "rules"), b.claim(&id, "rules"))?;
    assert_ne!(left.is_some(), right.is_some());
    let (owner, other) = if left.is_some() { (&a, &b) } else { (&b, &a) };
    assert!(other.release(&id, 1).await.is_err());
    owner.release(&id, 1).await?;
    a.run(Lane::Admission, async |client| {
        assert_eq!(
            client
                .execute("DELETE FROM egs_rooms WHERE room_id=$1", &[&id])
                .await?,
            1
        );
        Ok(())
    })
    .await
}

impl Cluster {
    // A read or a cached receipt does
    // not pass through commit_step, so check the same owner, epoch and revision.
    // Hash a submitted ruling in the same JSONB representation as its event.
    pub(crate) async fn table_fence(
        &self,
        room: &str,
        epoch: u64,
        seq: u64,
        ruling: Option<&Value>,
    ) -> Result<Option<String>> {
        self.run(Lane::Rooms, async |client| {
            let row = client
                .query_opt(
                    "SELECT encode(sha256(convert_to($5::jsonb::text, 'UTF8')), 'hex')
                     FROM egs_rooms
                     WHERE room_id = $1 AND owner = $2 AND epoch = $3 AND seq = $4
                         AND lease_until > clock_timestamp()",
                    &[
                        &room,
                        &self.node,
                        &i64::try_from(epoch)?,
                        &i64::try_from(seq)?,
                        &ruling,
                    ],
                )
                .await?
                .context("room lease lost")?;
            Ok(row.try_get(0)?)
        })
        .await
    }

    // claim already checked continuity and the event hashes. Stream only the
    // committed system rulings through its snapshot, across all prior epochs.
    // One extra row detects overflow without keeping private payloads in memory.
    pub(crate) async fn table_rulings(
        &self,
        room: &str,
        through: u64,
        limit: usize,
        mut visit: impl FnMut(u64, Value, String) -> Result<()> + Send,
    ) -> Result<()> {
        use futures_util::TryStreamExt;
        use tokio_postgres::types::ToSql;

        let through = i64::try_from(through)?;
        let bound = i64::try_from(limit)?
            .checked_add(1)
            .context("ruling limit")?;
        self.run(Lane::Rooms, async |client| {
            let params: [&(dyn ToSql + Sync); 3] = [&room, &through, &bound];
            let rows = client
                .query_raw(
                    "SELECT seq, event->'seq' = to_jsonb(seq::text), event->'input',
                         encode(sha256(convert_to((event #> '{input,payload}')::text, 'UTF8')), 'hex')
                     FROM egs_events
                     WHERE room_id = $1 AND seq <= $2
                         AND event #>> '{input,seat}' = 'system'
                         AND event #>> '{input,type}' = 'referee'
                     ORDER BY seq LIMIT $3",
                    params,
                )
                .await?;
            tokio::pin!(rows);
            let mut count = 0;
            while let Some(row) = rows.try_next().await? {
                count += 1;
                ensure!(count <= limit, "too many committed rulings");
                ensure!(row.try_get::<_, bool>(1)?, "inconsistent ruling sequence");
                let seq = u64::try_from(row.try_get::<_, i64>(0)?)?;
                visit(seq, row.try_get(2)?, row.try_get(3)?)?;
            }
            Ok(())
        })
        .await
    }
}
