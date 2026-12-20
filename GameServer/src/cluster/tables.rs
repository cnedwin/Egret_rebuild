// SPDX-License-Identifier: Apache-2.0
//! Opt-in managed tables for a dedicated, private EGS database. Only the
//! operator uses the logical ID. Placement, credentials, leases, match IDs,
//! receipts and replay all use the immutable physical generation instead.
//! The caller must disable ordinary room allocation on these hosts.
use super::{Cluster, IsolationLevel, Lane, Transaction, fleet};
use crate::{room, seats::Layout};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use tokio_postgres::GenericClient;

const FOUR: Layout = Layout {
    player_count: 4,
    min_players: 4,
    team_count: 0,
};

// A closed generation remains current until its successor is committed.
// Neither a pointer change nor a repeated creation can erase historical IDs.
const INSTALL: &str = "
    SELECT pg_advisory_xact_lock(1701278323, 6);
    CREATE TABLE IF NOT EXISTS public.egs_turn_generations (
        generation text PRIMARY KEY REFERENCES egs_rooms(room_id)
            CHECK (generation ~ '^[0-9a-f]{32}$'),
        cohort text NOT NULL,
        build_hash text NOT NULL CHECK (build_hash <> ''),
        table_id text NOT NULL CHECK (table_id <> '' AND table_id <> generation),
        creation jsonb NOT NULL CHECK (creation ? 'requestId'),
        is_current boolean NOT NULL DEFAULT true,
        reason text CHECK (reason IN ('settled','dissolved')),
        CHECK (is_current OR reason IS NOT NULL)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS egs_turn_current
        ON public.egs_turn_generations (cohort,table_id,build_hash) WHERE is_current;
    CREATE UNIQUE INDEX IF NOT EXISTS egs_turn_requests
        ON public.egs_turn_generations (cohort,table_id,build_hash,(creation->>'requestId'));";

type Reply = (u16, Value);
const CONFLICT: Reply = (409, Value::Null);

impl Cluster {
    /// Call only on explicit opt-in, before advertising this ingress.
    pub async fn prepare_tables(&self) -> Result<()> {
        // Also establish the booking relation if this is the first host up.
        self.prepare_fleet().await?;
        // The foreign key on egs_rooms conflicts with CREATE INDEX CONCURRENTLY.
        // Share the builder's guard, but never wait on it with a live snapshot:
        // PostgreSQL may itself be waiting for that transaction to finish.
        tokio::time::timeout(super::SCHEMA_LIMIT, async {
            loop {
                let installed = self
                    .run(Lane::Maintenance, async |client| {
                        let tx = Self::admission(client).await?;
                        let guard = tx
                            .query_one("SELECT pg_try_advisory_xact_lock(1701278323, 7)", &[])
                            .await?;
                        if !guard.get::<_, bool>(0) {
                            tx.rollback().await?;
                            return Ok(false);
                        }
                        tx.batch_execute(INSTALL).await?;
                        tx.commit().await?;
                        Ok(true)
                    })
                    .await?;
                if installed {
                    return Ok(());
                }
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            }
        })
        .await
        .context("timed out waiting to install turn tables")?
    }

    /// Admission hint after local signature verification. Claim rechecks it.
    pub async fn table_active(&self, build: &str, play_id: &str) -> Result<bool> {
        self.run(Lane::Admission, async |client| {
            active(
                client,
                play_id,
                build,
                self.table_pool
                    .as_deref()
                    .context("Missing table profile")?,
            )
            .await
        })
        .await
    }

    /// HTTP authorization, admission limits and drain policy stay at the router.
    /// A storage error has an unknown outcome. Retry the original operation.
    pub async fn table_admin(&self, build: &str, op: &str, data: &Value) -> Result<(u16, Value)> {
        let Some(id) = validate(op, data) else {
            return Ok((400, Value::Null));
        };
        ensure!(!build.is_empty(), "Missing table build");
        self.run(Lane::Admission, async |client| {
            let tx = if matches!(op, "status" | "locate") {
                // Head, sequence and all counters refer to one committed snapshot.
                client
                    .build_transaction()
                    .isolation_level(IsolationLevel::RepeatableRead)
                    .read_only(true)
                    .start()
                    .await?
            } else {
                let tx = Self::admission(client).await?;
                // Serialize even a first open, before the logical table exists.
                // No claimant needs this logical lock. Never lock a room row first.
                fleet::lock_booking(&tx, id).await?;
                tx
            };
            let reply = administer(
                &tx,
                build,
                id,
                op,
                data,
                self.table_pool
                    .as_deref()
                    .context("Missing table profile")?,
            )
            .await?;
            if reply.0 == 200 {
                tx.commit().await?;
            } else {
                // Includes a rotation whose successor request ID was already used.
                tx.rollback().await?;
            }
            Ok(reply)
        })
        .await
    }
}

async fn active(
    db: &(impl GenericClient + Sync),
    room: &str,
    build: &str,
    pool: &str,
) -> Result<bool> {
    Ok(db
        .query_opt(
            "SELECT 1 FROM public.egs_turn_generations t
             JOIN egs_rooms r ON r.room_id=t.generation AND r.build_hash=t.build_hash
             WHERE t.generation=$1 AND t.build_hash=$2 AND t.cohort=$3 AND t.is_current AND t.reason IS NULL",
            &[&room, &build, &pool],
        )
        .await?
        .is_some())
}

/// Managed claims only. Call immediately after lock_booking in the same
/// READ COMMITTED transaction, before inserting or locking egs_rooms.
pub(super) async fn require_active(
    tx: &Transaction<'_>,
    room: &str,
    build: &str,
    pool: &str,
) -> Result<()> {
    ensure!(
        active(tx, room, build, pool).await?,
        "Inactive table generation"
    );
    Ok(())
}

// Only the exact, bounded creation request is persisted. In particular an
// explicit null never disables a precondition and callers cannot supply a layout.
fn validate<'a>(op: &str, data: &'a Value) -> Option<&'a str> {
    let fields: &[&str] = match op {
        "open" => &["roomId", "requestId", "previousGeneration"],
        "status" | "locate" => &["roomId", "generation"],
        "close" => &["roomId", "generation", "reason", "expectedSeq"],
        "rotate" => &["roomId", "generation", "reason", "expectedSeq", "requestId"],
        _ => return None,
    };
    let obj = data.as_object()?;
    if obj.keys().any(|key| !fields.contains(&key.as_str())) {
        return None;
    }
    let id = |key: &str| obj.get(key)?.as_str().filter(|s| room::valid_id(s));
    if matches!(op, "open" | "rotate") {
        id("requestId")?;
    }
    if op != "open" {
        id("generation")?;
    } else if obj.contains_key("previousGeneration") {
        id("previousGeneration")?;
    }
    if matches!(op, "close" | "rotate") {
        if !matches!(data["reason"].as_str()?, "settled" | "dissolved") {
            return None;
        }
        if let Some(value) = obj.get("expectedSeq") {
            let s = value.as_str()?;
            if s.parse::<u64>().ok()?.to_string() != s {
                return None;
            }
        }
    }
    id("roomId")
}

struct Head {
    play: String,
    reason: Option<String>,
    seq: i64,
}

impl Head {
    fn description(&self, id: &str) -> Value {
        let state = if self.reason.is_some() {
            "closed"
        } else if self.seq == 0 {
            "ready"
        } else {
            // Losing a lease or retiring an idle actor never closes a generation.
            "active"
        };
        json!({"roomId": id, "generation": self.play, "playRoomId": self.play,
            "room": FOUR, "state": state, "reason": self.reason})
    }

    async fn report(&self, tx: &Transaction<'_>, id: &str) -> Result<Reply> {
        let counts = tx
            .query_one(
                "SELECT (SELECT count(*) FROM egs_receipts WHERE room_id=$1),
                    count(*) FILTER (WHERE split_part(command_key,':',1)='p1'),
                    count(*) FILTER (WHERE split_part(command_key,':',1)='p2'),
                    count(*) FILTER (WHERE split_part(command_key,':',1)='p3'),
                    count(*) FILTER (WHERE split_part(command_key,':',1)='p4')
                 FROM egs_refusals WHERE room_id=$1",
                &[&self.play],
            )
            .await?;
        let mut body = self.description(id);
        body["seq"] = self.seq.to_string().into();
        let limit = room::command_limit(crate::games::Kind::Quest);
        body["commandBudget"] = budget(counts.try_get(0)?, limit)?;
        let mut seats = json!({});
        for (i, &seat) in FOUR.players().iter().enumerate() {
            seats[seat] = budget(counts.try_get(i + 1)?, room::REFUSAL_LIMIT)?;
        }
        body["refusalBudgets"] = seats;
        Ok((200, body))
    }
}

fn budget(count: i64, limit: usize) -> Result<Value> {
    let used = usize::try_from(count)?;
    let remaining = limit.saturating_sub(used);
    Ok(json!({"used": used, "limit": limit, "remaining": remaining,
        "warning": remaining <= limit / 10}))
}

async fn administer(
    tx: &Transaction<'_>,
    build: &str,
    id: &str,
    op: &str,
    data: &Value,
    pool: &str,
) -> Result<Reply> {
    let row = tx
        .query_opt(
            "SELECT t.generation,t.reason,r.seq,t.creation=$3::jsonb
             FROM public.egs_turn_generations t
             JOIN egs_rooms r ON r.room_id=t.generation AND r.build_hash=t.build_hash
             WHERE t.table_id=$1 AND t.build_hash=$2 AND t.cohort=$4 AND t.is_current",
            &[&id, &build, data, &pool],
        )
        .await?;
    let Some(row) = row else {
        if op != "open" {
            return Ok((404, Value::Null));
        }
        if data.get("previousGeneration").is_some() || occupied(tx, id).await? {
            return Ok(CONFLICT);
        }
        return create(tx, build, id, data, pool).await;
    };
    let mut head = Head {
        play: row.try_get(0)?,
        reason: row.try_get(1)?,
        seq: row.try_get(2)?,
    };
    // Match the entire creation before comparing the old generation on a retry.
    if matches!(op, "open" | "rotate") && row.try_get::<_, bool>(3)? {
        return Ok((200, head.description(id)));
    }
    if op == "open" {
        if head.reason.is_none() || data["previousGeneration"] != head.play {
            return Ok(CONFLICT);
        }
    } else {
        if data["generation"] != head.play {
            return Ok(CONFLICT);
        }
        match op {
            "status" => return head.report(tx, id).await,
            "locate" if head.reason.is_none() => return Ok((200, head.description(id))),
            "locate" => return Ok(CONFLICT),
            "rotate" if head.reason.is_some() => return Ok(CONFLICT),
            "close" | "rotate" => {
                if !seal(tx, build, &mut head, data).await? {
                    return Ok(CONFLICT);
                }
                if op == "close" {
                    return head.report(tx, id).await;
                }
            }
            _ => unreachable!("validated operation"),
        }
    }
    let retired = tx
        .execute(
            "UPDATE public.egs_turn_generations SET is_current=false
             WHERE generation=$1 AND is_current AND reason IS NOT NULL",
            &[&head.play],
        )
        .await?;
    ensure!(retired == 1, "Missing closed generation");
    create(tx, build, id, data, pool).await
}

// Same physical lock order as claim. The UPDATE waits for any in-flight
// commit/refusal before returning the final sequence. A failed CAS rolls the
// whole transaction back, including the lease change and any new room.
async fn seal(tx: &Transaction<'_>, build: &str, head: &mut Head, data: &Value) -> Result<bool> {
    let reason = data["reason"].as_str().expect("validated close reason");
    let matches_seq = |seq: i64| {
        data["expectedSeq"]
            .as_str()
            .is_none_or(|expected| expected == seq.to_string())
    };
    if let Some(closed) = &head.reason {
        return Ok(closed == reason && matches_seq(head.seq));
    }
    fleet::lock_booking(tx, &head.play).await?;
    head.seq = tx
        .query_one(
            "UPDATE egs_rooms SET lease_until='-infinity'
             WHERE room_id=$1 AND build_hash=$2 RETURNING seq",
            &[&head.play, &build],
        )
        .await?
        .try_get(0)?;
    if !matches_seq(head.seq) {
        return Ok(false);
    }
    tx.execute(
        "DELETE FROM public.egs_fleet_bookings WHERE room_id=$1",
        &[&head.play],
    )
    .await?;
    let closed = tx
        .execute(
            "UPDATE public.egs_turn_generations SET reason=$2
             WHERE generation=$1 AND is_current AND reason IS NULL",
            &[&head.play, &reason],
        )
        .await?;
    ensure!(closed == 1, "Generation changed during close");
    head.reason = Some(reason.to_owned());
    Ok(true)
}

async fn occupied(tx: &Transaction<'_>, id: &str) -> Result<bool> {
    Ok(tx
        .query_one(
            "SELECT EXISTS(SELECT 1 FROM egs_rooms WHERE room_id=$1)
                 OR EXISTS(SELECT 1 FROM public.egs_fleet_bookings WHERE room_id=$1)",
            &[&id],
        )
        .await?
        .try_get(0)?)
}

async fn create(
    tx: &Transaction<'_>,
    build: &str,
    id: &str,
    data: &Value,
    pool: &str,
) -> Result<Reply> {
    let play = format!("{:032x}", rand::random::<u128>());
    fleet::lock_booking(tx, &play).await?;
    // Never adopt an existing ordinary room, even if it happens to share our
    // build and layout. The insert also fences non-Mesh allocation races.
    if play == id || occupied(tx, &play).await? {
        return Ok(CONFLICT);
    }
    let inserted = tx
        .execute(
            "INSERT INTO egs_rooms(room_id,build_hash,owner)
             SELECT $1,$2,'' WHERE NOT EXISTS
                (SELECT 1 FROM public.egs_turn_generations WHERE table_id=$1)
             ON CONFLICT(room_id) DO NOTHING",
            &[&play, &build],
        )
        .await?;
    if inserted == 0 {
        return Ok(CONFLICT);
    }
    tx.execute(
        "INSERT INTO egs_room_layouts(room_id,layout) VALUES($1,$2)",
        &[&play, &json!(FOUR)],
    )
    .await?;
    let recorded = tx
        .execute(
            "INSERT INTO public.egs_turn_generations(generation,build_hash,table_id,creation,cohort)
             VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
            &[&play, &build, &id, data,&pool],
        )
        .await?;
    if recorded == 0 {
        return Ok(CONFLICT);
    }
    let head = Head {
        play,
        reason: None,
        seq: 0,
    };
    Ok((200, head.description(id)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixed_layout_and_strict_preconditions() {
        let open = json!({"roomId":"desk","requestId":"start"});
        for extra in ["layout", "room", "generation", "previousGeneration"] {
            let mut bad = open.clone();
            bad[extra] = Value::Null;
            assert!(validate("open", &bad).is_none());
        }
        let mut end = json!({"roomId":"desk","generation":"g","reason":"settled"});
        for seq in [Value::Null, json!(0), json!("00"), json!("+1"), json!("-1")] {
            end["expectedSeq"] = seq;
            assert!(validate("close", &end).is_none());
        }
        end["expectedSeq"] = json!("0");
        assert_eq!(validate("close", &end), Some("desk"));
        assert!(validate("rotate", &end).is_none());
        assert!(validate("locate", &end).is_none());
    }

    // Only remove this test's random table and the generations it actually owns.
    async fn cleanup(db: &Cluster, id: &str) -> Result<()> {
        db.run(Lane::Maintenance, async |client| {
            let tx = client.transaction().await?;
            for row in tx
                .query(
                    "DELETE FROM public.egs_turn_generations WHERE table_id=$1 RETURNING generation",
                    &[&id],
                )
                .await?
            {
                let play: String = row.try_get(0)?;
                tx.execute("DELETE FROM egs_rooms WHERE room_id=$1", &[&play])
                    .await?;
            }
            tx.commit().await?;
            Ok(())
        })
        .await
    }

    #[tokio::test]
    #[ignore = "requires EGS_TEST_DATABASE_URL"]
    async fn ordinary_room_cannot_become_a_managed_generation() -> Result<()> {
        let url = std::env::var("EGS_TEST_DATABASE_URL")?;
        let db = Cluster::connect_profile(&url, "tables-legacy", false, Some("fixture")).await?;
        db.prepare_tables().await?;
        let id = format!("{:032x}", rand::random::<u128>());
        assert_eq!(db.layout(&id, Some(("v1", FOUR))).await?, Some(FOUR));
        assert!(!db.table_active("v1", &id).await?);
        let open = json!({"roomId":id,"requestId":"collision"});
        assert_eq!(db.table_admin("v1", "open", &open).await?, CONFLICT);
        db.run(Lane::Rooms, async |client| {
            let tx = Cluster::admission(client).await?;
            fleet::lock_booking(&tx, &id).await?;
            assert!(
                require_active(&tx, &id, "v1", db.table_pool.as_ref().unwrap())
                    .await
                    .is_err()
            );
            tx.execute("DELETE FROM egs_rooms WHERE room_id=$1", &[&id])
                .await?;
            tx.commit().await?;
            Ok(())
        })
        .await
    }

    #[tokio::test]
    #[ignore = "requires EGS_TEST_DATABASE_URL"]
    async fn table_install_waits_for_fleet_owner_index() -> Result<()> {
        let url = std::env::var("EGS_TEST_DATABASE_URL")?;
        let db = Cluster::connect_profile(&url, "table-bootstrap", false, Some("fixture")).await?;
        db.prepare_fleet().await?;
        // Hold the index builder's session lock on a separate connection. The
        // table installer must wait even when IF NOT EXISTS would be a no-op.
        let (builder, connection) = db.config.connect(tokio_postgres::NoTls).await?;
        tokio::spawn(connection);
        builder
            .batch_execute("SET statement_timeout = 5000; SELECT pg_advisory_lock(1701278323, 7)")
            .await?;
        let install = db.prepare_tables();
        tokio::pin!(install);
        let first = tokio::time::timeout(std::time::Duration::from_millis(200), &mut install).await;
        assert!(
            first.is_err(),
            "installer passed an active index builder: {first:?}"
        );
        builder
            .batch_execute("SELECT pg_advisory_unlock(1701278323, 7)")
            .await?;
        install.await
    }

    #[tokio::test]
    #[ignore = "requires EGS_TEST_DATABASE_URL"]
    async fn concurrent_rotation_fences_claims_and_preserves_history() -> Result<()> {
        let url = std::env::var("EGS_TEST_DATABASE_URL")?;
        let (a, b) = tokio::try_join!(
            Cluster::connect_profile(&url, "tables-a", false, Some("fixture")),
            Cluster::connect_profile(&url, "tables-b", false, Some("fixture"))
        )?;
        a.prepare_tables().await?;
        let id = format!("desk-{:032x}", rand::random::<u128>());
        let open = json!({"roomId":id,"requestId":"first"});
        let (first, retry) = tokio::try_join!(
            a.table_admin("v1", "open", &open),
            b.table_admin("v1", "open", &open)
        )?;
        assert_eq!(first, retry);
        assert_eq!(first.0, 200);
        let g = first.1["generation"].as_str().unwrap();
        assert_eq!(g.len(), 32);
        assert_eq!(first.1["playRoomId"], g);
        assert_eq!(a.layout(g, None).await?, Some(FOUR));
        assert!(a.table_active("v1", g).await?);
        assert!(!b.table_active("v2", g).await?);
        let foreign =
            Cluster::connect_profile(&url, "different-pool", false, Some("separate")).await?;
        assert!(!foreign.table_active("v1", g).await?);
        let wrong = json!({"roomId":id,"generation":g,"reason":"dissolved"});
        assert_eq!(foreign.table_admin("v1", "close", &wrong).await?.0, 404);
        assert!(a.table_active("v1", g).await?);
        let (code, other) = b.table_admin("v2", "open", &open).await?;
        assert_eq!(code, 200);
        let peer = other["generation"].as_str().unwrap();
        assert_ne!(g, peer);
        let key = json!({"roomId":id,"generation":g});
        assert_eq!(a.table_admin("v1", "locate", &key).await?.0, 200);
        b.run(Lane::Rooms, async |client| {
            let tx = Cluster::admission(client).await?;
            fleet::lock_booking(&tx, g).await?;
            require_active(&tx, g, "v1", a.table_pool.as_ref().unwrap()).await?;
            tx.commit().await?;
            Ok(())
        })
        .await?;
        let lease = a.claim(g, "v1").await?.unwrap();
        let snapshot = json!({"matchId":g,"receiptCount":1});
        let receipt = json!(["a".repeat(64), 1, lease.epoch]);
        let event = json!({"seq":"1","input":{"seat":"p1","type":"start"}});
        a.commit_step(
            g,
            lease.epoch,
            0,
            &snapshot,
            &event,
            (None, Some(("p1:start", &receipt))),
        )
        .await?;
        a.refuse(g, lease.epoch, 1, "p3:no", &json!(["hash", {}]))
            .await?;
        let (code, report) = b.table_admin("v1", "status", &key).await?;
        assert_eq!(code, 200);
        assert_eq!(report["seq"], "1");
        assert_eq!(report["commandBudget"]["used"], 1);
        assert_eq!(report["refusalBudgets"]["p3"]["remaining"], 1023);
        assert_eq!(report["refusalBudgets"]["p1"]["used"], 0);

        let mut rotate = json!({"roomId":id,"generation":g,"requestId":"second",
            "reason":"settled","expectedSeq":"0"});
        assert_eq!(b.table_admin("v1", "rotate", &rotate).await?, CONFLICT);
        a.renew(g, lease.epoch).await?;
        rotate["expectedSeq"] = json!("1");
        let (next, duplicate) = tokio::try_join!(
            a.table_admin("v1", "rotate", &rotate),
            b.table_admin("v1", "rotate", &rotate)
        )?;
        assert_eq!(next, duplicate);
        assert_eq!(next.0, 200);
        let new = next.1["playRoomId"].as_str().unwrap();
        assert_ne!(new, g);
        assert!(!a.table_active("v1", g).await?);
        assert!(b.table_active("v1", new).await?);
        assert!(b.table_active("v2", peer).await?);
        assert_eq!(a.table_admin("v1", "locate", &key).await?, CONFLICT);
        assert!(a.renew(g, lease.epoch).await.is_err());
        assert!(
            a.refuse(g, lease.epoch, 1, "p4:old", &json!([]))
                .await
                .is_err()
        );
        assert_eq!(b.history(g).await?, vec![event]);
        b.run(Lane::Rooms, async |client| {
            let tx = Cluster::admission(client).await?;
            fleet::lock_booking(&tx, g).await?;
            assert!(
                require_active(&tx, g, "v1", a.table_pool.as_ref().unwrap())
                    .await
                    .is_err()
            );
            tx.rollback().await?;
            Ok(())
        })
        .await?;

        // This conflict occurs after sealing the old generation. Its rollback
        // must also restore the booking and the current-generation pointer.
        b.run(Lane::Admission, async |client| {
            client
                .execute(
                    "INSERT INTO public.egs_fleet_bookings(room_id,cohort,boot,fence,expires)
                     VALUES($1,$2,$2,1,clock_timestamp()+interval '1 minute')",
                    &[&new, &id],
                )
                .await?;
            Ok(())
        })
        .await?;
        rotate["generation"] = json!(new);
        rotate["expectedSeq"] = json!("0");
        rotate["requestId"] = json!("first");
        assert_eq!(a.table_admin("v1", "rotate", &rotate).await?, CONFLICT);
        assert!(b.table_active("v1", new).await?);
        let booked = async || -> Result<bool> {
            b.run(Lane::Admission, async |client| {
                Ok(client
                    .query_opt(
                        "SELECT 1 FROM public.egs_fleet_bookings WHERE room_id=$1",
                        &[&new],
                    )
                    .await?
                    .is_some())
            })
            .await
        };
        assert!(booked().await?);
        let close = json!({"roomId":id,"generation":new,"reason":"dissolved","expectedSeq":"0"});
        let closed = a.table_admin("v1", "close", &close).await?;
        assert_eq!(closed.0, 200);
        assert_eq!(closed.1["state"], "closed");
        assert_eq!(closed, b.table_admin("v1", "close", &close).await?);
        assert!(!booked().await?);
        assert!(!a.table_active("v1", new).await?);
        let reopen = json!({"roomId":id,"previousGeneration":new,"requestId":"third"});
        assert_eq!(b.table_admin("v1", "open", &reopen).await?.0, 200);
        assert_eq!(a.table_admin("v1", "close", &close).await?, CONFLICT);
        assert_eq!(a.table_admin("v1", "open", &open).await?, CONFLICT);
        cleanup(&a, &id).await
    }
}
