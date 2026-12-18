// SPDX-License-Identifier: Apache-2.0
// These tests use actual independent PostgreSQL sessions and isolated room IDs.
// Run with EGS_TEST_DATABASE_URL pointing at a disposable database and --ignored.
use super::*;
use serde_json::json;
use tokio::time::sleep;

const BUILD: &str = "rules-v1";

async fn nodes() -> Result<(Cluster, Cluster, Client, String)> {
    let url = std::env::var("EGS_TEST_DATABASE_URL")?;
    let (a, b) = tokio::try_join!(Cluster::connect(&url, "a"), Cluster::connect(&url, "b"))?;
    let (observer, connection) = tokio_postgres::connect(&url, NoTls).await?;
    tokio::spawn(connection);
    Ok((
        a,
        b,
        observer,
        format!("check-{:032x}", rand::random::<u128>()),
    ))
}

async fn done(db: &Client, room: &str) -> Result<()> {
    assert_eq!(
        db.execute("DELETE FROM egs_rooms WHERE room_id = $1", &[&room])
            .await?,
        1
    );
    Ok(())
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn one_creator_and_fenced_handoff() -> Result<()> {
    let (a, b, db, room) = nodes().await?;
    assert!(a.owner(&room).await?.is_none());
    let (left, right) = tokio::try_join!(a.claim(&room, BUILD), b.claim(&room, BUILD))?;
    let (first, second, owner) = match (left, right) {
        (Some(lease), None) => (a, b, lease),
        (None, Some(lease)) => (b, a, lease),
        _ => panic!("exactly one owner must win the first claim"),
    };
    assert_eq!((owner.seq, owner.epoch, owner.snapshot), (0, 1, None));
    assert_eq!(second.owner(&room).await?.as_ref(), Some(&first.node));
    assert_eq!(first.claim(&room, BUILD).await?.unwrap().epoch, 1);
    first.renew(&room, 1).await?;
    assert!(second.renew(&room, 1).await.is_err());
    assert!(second.release(&room, 1).await.is_err());
    assert!(first.claim(&room, "different-build").await.is_err());
    second.check_build(&room, BUILD).await?;
    assert!(second.check_build(&room, "different-build").await.is_err());
    assert!(
        second
            .check_build(&format!("{room}-missing"), BUILD)
            .await
            .is_err()
    );

    let snap = json!({"turn":1,"receiptCount":1});
    let ack = json!(["a".repeat(64), 1, 1]);
    let event = json!({"input":{"type":"buzz"}});
    first
        .commit_step(&room, 1, 0, &snap, &event, (None, Some(("p1:first", &ack))))
        .await?;
    first.release(&room, 1).await?;
    assert!(first.owner(&room).await?.is_none());
    assert!(second.claim(&room, "different-build").await.is_err());
    let resumed = second.claim(&room, BUILD).await?.unwrap();
    assert_eq!(
        (resumed.epoch, resumed.seq, resumed.snapshot),
        (2, 1, Some(json!({"turn":1,"receipts":{"p1:first":ack}})))
    );
    assert!(
        first
            .commit_step(&room, 1, 1, &snap, &event, (None, None))
            .await
            .is_err()
    );
    assert!(first.renew(&room, 1).await.is_err());
    assert!(first.release(&room, 1).await.is_err());
    let next = json!({"input":{"type":"answer"}});
    second
        .commit_step(
            &room,
            2,
            1,
            &json!({"turn":2,"receiptCount":1}),
            &next,
            (None, None),
        )
        .await?;
    assert_eq!(first.history(&room).await?, [event, next]);
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn racing_writes_and_lost_receipt_settle_once() -> Result<()> {
    let (a, b, db, room) = nodes().await?;
    a.claim(&room, BUILD).await?.unwrap();
    let peer = Cluster::connect(&std::env::var("EGS_TEST_DATABASE_URL")?, "a").await?;
    let snap = json!({"winner":"p1","receiptCount":1});
    let ack = json!(["b".repeat(64), 1, 1]);
    let finish = (Some("p1"), Some(("p1:last", &ack)));
    let event = json!({"commandId":"last"});
    let (first, retry) = tokio::join!(
        a.commit_step(&room, 1, 0, &snap, &event, finish),
        peer.commit_step(&room, 1, 0, &snap, &event, finish)
    );
    assert_ne!(first.is_ok(), retry.is_ok());
    a.release(&room, 1).await?;
    let lease = b.claim(&room, BUILD).await?.unwrap();
    assert_eq!(
        lease.snapshot,
        Some(json!({"winner":"p1","receipts":{"p1:last":ack}}))
    );
    assert_eq!(lease.seq, 1);
    assert!(
        b.commit_step(&room, 2, 0, &snap, &event, (Some("p1"), None))
            .await
            .is_err()
    );
    assert!(
        b.commit_step(&room, 2, 1, &snap, &event, (Some("p2"), None))
            .await
            .is_err()
    );
    assert!(
        b.commit_step(&room, 2, 1, &snap, &event, (None, None))
            .await
            .is_err()
    );
    assert_eq!(b.history(&room).await?, [event]);
    let row = db
        .query_one(
            "SELECT winner, points FROM egs_results JOIN egs_outbox USING (room_id)
         WHERE room_id = $1 AND delivered_at IS NULL",
            &[&room],
        )
        .await?;
    assert_eq!(row.get::<_, String>(0), "p1");
    assert_eq!(row.get::<_, i32>(1), 1);
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn stale_after_lock_wait_and_expired_self_takeover() -> Result<()> {
    let (a, b, mut db, room) = nodes().await?;
    a.claim(&room, BUILD).await?.unwrap();
    db.execute(
        "UPDATE egs_rooms SET lease_until = clock_timestamp() + interval '150 ms' WHERE room_id = $1",
        &[&room],
    ).await?;
    let blocker = db.transaction().await?;
    blocker
        .query_one(
            "SELECT room_id FROM egs_rooms WHERE room_id = $1 FOR UPDATE",
            &[&room],
        )
        .await?;
    let snap = json!({"turn":1,"receiptCount":0});
    let (result, released) = tokio::join!(
        a.commit_step(&room, 1, 0, &snap, &snap, (None, None)),
        async {
            sleep(Duration::from_millis(250)).await;
            blocker.commit().await
        }
    );
    released?;
    assert!(result.is_err());
    assert!(b.owner(&room).await?.is_none());
    assert!(a.renew(&room, 1).await.is_err());
    let lease = a.claim(&room, BUILD).await?.unwrap();
    assert_eq!((lease.epoch, lease.seq), (2, 0));
    assert!(
        a.commit_step(&room, 1, 0, &snap, &snap, (None, None))
            .await
            .is_err()
    );
    db.execute(
        "UPDATE egs_rooms SET lease_until = clock_timestamp() WHERE room_id = $1",
        &[&room],
    )
    .await?;
    let lease = b.claim(&room, BUILD).await?.unwrap();
    assert_eq!((lease.epoch, lease.seq), (3, 0));
    assert!(
        a.commit_step(&room, 2, 0, &snap, &snap, (None, None))
            .await
            .is_err()
    );
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn corrupt_snapshot_or_missing_event_freezes_recovery() -> Result<()> {
    let (a, b, db, room) = nodes().await?;
    a.claim(&room, BUILD).await?.unwrap();
    let snap = json!({"turn":2,"receiptCount":0});
    a.commit_step(
        &room,
        1,
        0,
        &json!({"turn":1,"receiptCount":0}),
        &json!({}),
        (None, None),
    )
    .await?;
    a.commit_step(&room, 1, 1, &snap, &json!({"move":"right"}), (None, None))
        .await?;
    a.release(&room, 1).await?;
    db.execute(
        "UPDATE egs_rooms SET snapshot = '{}' WHERE room_id = $1",
        &[&room],
    )
    .await?;
    assert!(b.claim(&room, BUILD).await.is_err());
    assert!(b.owner(&room).await?.is_none());
    db.execute(
        "UPDATE egs_rooms SET snapshot = $2 WHERE room_id = $1",
        &[&room, &snap],
    )
    .await?;
    db.execute(
        "DELETE FROM egs_events WHERE room_id = $1 AND seq = 1",
        &[&room],
    )
    .await?;
    assert!(b.claim(&room, BUILD).await.is_err());
    assert!(b.history(&room).await.is_err());
    assert!(b.owner(&room).await?.is_none());
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn failed_result_write_rolls_back_event_snapshot_and_sequence() -> Result<()> {
    let (a, _, db, room) = nodes().await?;
    a.claim(&room, BUILD).await?.unwrap();
    let snap = json!({"winner":"p1","receiptCount":1});
    let receipt = json!(["c".repeat(64), 1, 1]);
    let accepted = Some(("p1:first", &receipt));
    assert!(
        a.commit_step(&room, 1, 0, &snap, &json!({}), (Some(""), accepted))
            .await
            .is_err()
    );
    let lease = a.claim(&room, BUILD).await?.unwrap();
    assert_eq!((lease.seq, lease.snapshot), (0, None));
    assert_eq!(a.history(&room).await?, Vec::<Value>::new());
    a.commit_step(&room, 1, 0, &snap, &json!({}), (Some("p1"), accepted))
        .await?;
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn independent_room_continues_during_a_stalled_transaction() -> Result<()> {
    let (node, _, observer, room) = nodes().await?;
    node.claim(&room, BUILD).await?.unwrap();
    let (started, locked) = tokio::sync::oneshot::channel::<()>();
    let hold_session = node.run(Lane::Rooms, async move |client| {
        let tx = client.transaction().await?;
        started.send(()).unwrap();
        sleep(Duration::from_millis(800)).await;
        tx.commit().await?;
        Ok(())
    });
    let other = async {
        locked.await?;
        timeout(Duration::from_millis(500), node.renew(&room, 1)).await??;
        Ok::<_, anyhow::Error>(())
    };
    tokio::try_join!(hold_session, other)?;
    done(&observer, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn reconnect_after_backend_loss_and_repeated_takeovers() -> Result<()> {
    let (a, b, db, room) = nodes().await?;
    let c = Cluster::connect(&std::env::var("EGS_TEST_DATABASE_URL")?, "c").await?;
    let nodes = [&a, &b, &c];
    let first = a.claim(&room, BUILD).await?.unwrap();
    assert_eq!(first.epoch, 1);
    let lost = a
        .run(Lane::Rooms, async |client| {
            client
                .query_one("SELECT pg_terminate_backend(pg_backend_pid())", &[])
                .await?;
            Ok(())
        })
        .await;
    assert!(lost.is_err());
    assert_eq!(a.owner(&room).await?.as_deref(), Some("a"));

    let mut history = Vec::new();
    for n in 0..100 {
        let node = nodes[n % 3];
        let next = nodes[(n + 1) % 3];
        let epoch = n as u64 + 1;
        let value = json!({"n":n, "receiptCount":0});
        node.commit_step(&room, epoch, n as u64, &value, &value, (None, None))
            .await?;
        history.push(value.clone());
        db.execute(
            "UPDATE egs_rooms SET lease_until = clock_timestamp() WHERE room_id = $1",
            &[&room],
        )
        .await?;
        let resumed = next.claim(&room, BUILD).await?.unwrap();
        assert_eq!(resumed.seq, epoch);
        assert_eq!(resumed.epoch, epoch + 1);
        assert_eq!(resumed.snapshot, Some(json!({"n":n,"receipts":{}})));
        assert!(
            node.commit_step(&room, epoch, epoch, &value, &value, (None, None))
                .await
                .is_err()
        );
    }
    assert_eq!(a.history(&room).await?, history);
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn takeover_migrates_a_legacy_book_once_and_fences_legacy_readers() -> Result<()> {
    let (a, b, db, room) = nodes().await?;
    a.claim(&room, BUILD).await?.unwrap();
    let old = json!(["a".repeat(64), 1, 1]);
    let saved = json!({"matchId":"old","startedMs":1,"frame":{"turn":1},"receipts":{"p1:old":old}});
    let event = json!({"seq":"1","input":{"seat":"p1","type":"start"}});
    // A pre-upgrade row and its unprefixed event/snapshot hashes.
    db.execute(
        "WITH seeded AS (
            UPDATE egs_rooms SET snapshot=$2,seq=1 WHERE room_id=$1 RETURNING *
         )
         INSERT INTO egs_events(room_id,seq,epoch,event,event_hash,snapshot_hash)
         SELECT room_id,seq,epoch,$3::jsonb,sha256(convert_to($3::jsonb::text,'UTF8')),
            sha256(convert_to(snapshot::text,'UTF8')) FROM seeded",
        &[&room, &saved, &event],
    )
    .await?;
    a.release(&room, 1).await?;
    assert_eq!(a.history(&room).await?, std::slice::from_ref(&event));
    let takeover = b.claim(&room, BUILD).await?.unwrap();
    assert_eq!(takeover.snapshot, Some(saved.clone()));
    assert_eq!(takeover.epoch, 2);
    let row=db.query_one(
        "SELECT snapshot, e.snapshot_hash <> sha256(convert_to(r.snapshot::text,'UTF8')), a.receipt
         FROM egs_rooms r JOIN egs_events e USING(room_id,seq) JOIN egs_receipts a USING(room_id)
         WHERE r.room_id=$1 AND a.command_key='p1:old'", &[&room]).await?;
    let compact: Value = row.get(0);
    assert_eq!(compact["receiptCount"], 1);
    assert!(compact.get("receipts").is_none());
    assert!(row.get::<_, bool>(1));
    assert_eq!(row.get::<_, Value>(2), old);
    // A duplicate key must abort the whole write. A tick must add no receipt.
    let second = json!(["b".repeat(64), 2, 2]);
    let mut advanced = compact.clone();
    advanced["receiptCount"] = json!(2);
    assert!(
        b.commit_step(
            &room,
            2,
            1,
            &advanced,
            &event,
            (None, Some(("p1:old", &second)))
        )
        .await
        .is_err()
    );
    assert!(
        b.commit_step(&room, 2, 1, &advanced, &event, (None, None))
            .await
            .is_err()
    );
    let tick = json!({"seq":"2","input":{"seat":"system","type":"tick"}});
    b.commit_step(&room, 2, 1, &compact, &tick, (None, None))
        .await?;
    b.release(&room, 2).await?;
    let next = a.claim(&room, BUILD).await?.unwrap();
    assert_eq!((next.seq, next.snapshot), (2, Some(saved)));
    assert_eq!(a.history(&room).await?, [event, tick]);
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn missing_renamed_or_modified_success_freezes_claim_and_export() -> Result<()> {
    let (a, b, db, base) = nodes().await?;
    for (i, damage) in [
        "DELETE FROM egs_receipts WHERE room_id=$1",
        "UPDATE egs_receipts SET command_key='p2:other' WHERE room_id=$1",
        "UPDATE egs_receipts SET receipt=jsonb_set(receipt,'{2}','9') WHERE room_id=$1",
    ]
    .iter()
    .enumerate()
    {
        let room = format!("{base}-{i}");
        a.claim(&room, BUILD).await?.unwrap();
        let receipt = json!(["c".repeat(64), 1, 1]);
        let event = json!({"seq":"1","input":{"seat":"p1","type":"start"}});
        a.commit_step(
            &room,
            1,
            0,
            &json!({"receiptCount":1}),
            &event,
            (None, Some(("p1:first", &receipt))),
        )
        .await?;
        a.release(&room, 1).await?;
        assert_eq!(a.history(&room).await?, [event]);
        assert_eq!(db.execute(*damage, &[&room]).await?, 1);
        assert!(b.claim(&room, BUILD).await.is_err());
        assert!(b.owner(&room).await?.is_none());
        assert!(b.history(&room).await.is_err());
        done(&db, &room).await?;
    }
    Ok(())
}

// A node that starts while another node installs the schema waits for it
// instead of failing on the one-second lock budget of room sessions.
#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn schema_installation_waits_for_another_installer() -> Result<()> {
    let url = std::env::var("EGS_TEST_DATABASE_URL")?;
    let (mut installer, connection) = tokio_postgres::connect(&url, NoTls).await?;
    tokio::spawn(connection);
    let held = installer.transaction().await?;
    held.execute("SELECT pg_advisory_xact_lock(1701278323, 1)", &[])
        .await?;
    let started = std::time::Instant::now();
    let (node, ()) = tokio::try_join!(Cluster::connect(&url, "late"), async move {
        sleep(Duration::from_millis(1500)).await;
        held.commit().await?;
        Ok(())
    })?;
    assert!(started.elapsed() >= Duration::from_millis(1500));
    assert!(node.owner("schema-check").await?.is_none());
    Ok(())
}

// Admission shares no session with room actors. While every admission waits
// for an uncommitted creator, a claimed room still renews and commits at once,
// and admissions beyond the admission lane fail fast instead of queueing.
#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn admission_traffic_cannot_delay_room_writes() -> Result<()> {
    let (node, _, mut observer, room) = nodes().await?;
    node.claim(&room, BUILD).await?.unwrap();
    let contested = format!("{room}-admission");
    let creator = observer.transaction().await?;
    creator
        .execute(
            "INSERT INTO egs_rooms(room_id,build_hash,owner) VALUES ($1,$2,'creator')",
            &[&contested, &BUILD],
        )
        .await?;
    let layout = crate::seats::Layout {
        player_count: 2,
        min_players: 2,
        team_count: 0,
    };
    let started = std::time::Instant::now();
    let admissions = futures_util::future::join_all((0..100).map(|_| async {
        let result = node.allocation(&contested, Some((BUILD, layout))).await;
        (result.is_ok(), started.elapsed())
    }));
    let room_writes = async {
        sleep(Duration::from_millis(50)).await;
        let begin = std::time::Instant::now();
        node.renew(&room, 1).await?;
        let snap = json!({"turn":1,"receiptCount":0});
        node.commit_step(
            &room,
            1,
            0,
            &snap,
            &json!({"input":{"type":"buzz"}}),
            (None, None),
        )
        .await?;
        Ok::<_, anyhow::Error>(begin.elapsed())
    };
    let (outcomes, writes) = tokio::join!(admissions, room_writes);
    creator.rollback().await?;
    let writes = writes?;
    assert!(
        writes < Duration::from_millis(500),
        "room writes took {writes:?}"
    );
    let fast = outcomes
        .iter()
        .filter(|(ok, at)| !ok && *at < Duration::from_millis(500))
        .count();
    assert!(fast >= 98, "only {fast} admissions failed fast");
    done(&observer, &room).await
}

async fn remaining(db: &impl tokio_postgres::GenericClient, room: &str) -> Result<f64> {
    Ok(db
        .query_one(
            "SELECT extract(epoch FROM lease_until - clock_timestamp())::float8
             FROM egs_rooms WHERE room_id = $1",
            &[&room],
        )
        .await?
        .get(0))
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn commits_and_refusals_extend_the_lease_they_check() -> Result<()> {
    let (a, _b, db, room) = nodes().await?;
    a.claim(&room, BUILD).await?.unwrap();
    let shorten = "UPDATE egs_rooms SET lease_until = clock_timestamp() + interval '300 ms'
                   WHERE room_id = $1";
    // A room busy with a long control step keeps its lease through its own writes.
    db.execute(shorten, &[&room]).await?;
    a.refuse(&room, 1, 0, "p1:early", &json!({"error":"IDLE"}))
        .await?;
    assert!(remaining(&db, &room).await? > 3.5);
    db.execute(shorten, &[&room]).await?;
    let snap = json!({"turn":1,"receiptCount":0});
    a.commit_step(&room, 1, 0, &snap, &snap, (None, None))
        .await?;
    assert!(remaining(&db, &room).await? > 3.5);
    // The same statement never revives a lapsed lease.
    db.execute(
        "UPDATE egs_rooms SET lease_until = clock_timestamp() WHERE room_id = $1",
        &[&room],
    )
    .await?;
    assert!(
        a.commit_step(&room, 1, 1, &snap, &snap, (None, None))
            .await
            .is_err()
    );
    assert!(
        a.refuse(&room, 1, 1, "p1:late", &json!({"error":"IDLE"}))
            .await
            .is_err()
    );
    assert!(remaining(&db, &room).await? <= 0.0);
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn export_reads_one_snapshot_without_waiting_for_room_writes() -> Result<()> {
    // About an hour of Dribble at 29 events per second.
    const EVENTS: i64 = 100_000;
    let (a, b, mut db, room) = nodes().await?;
    a.claim(&room, BUILD).await?.unwrap();
    let event = "INSERT INTO egs_events (room_id, seq, epoch, event, event_hash, snapshot_hash)
         SELECT $1, s, 1, e, sha256(convert_to(e::text, 'UTF8')),
             CASE WHEN s = $3::bigint
                 THEN sha256(convert_to('egs-receipts-v1/' || $4::jsonb::text, 'UTF8'))
                 ELSE '\\x00'::bytea END
         FROM generate_series($2::bigint, $3::bigint) s,
             LATERAL (SELECT jsonb_build_object('tick', s) e) t";
    let snap = json!({"turn":EVENTS,"receiptCount":0});
    db.execute(event, &[&room, &1i64, &EVENTS, &snap]).await?;
    db.execute(
        "UPDATE egs_rooms SET seq = $2, snapshot = $3 WHERE room_id = $1",
        &[&room, &EVENTS, &snap],
    )
    .await?;
    // A room write holds the row and has not committed for the whole export.
    let next = json!({"turn":EVENTS + 1,"receiptCount":0});
    let writer = db.transaction().await?;
    writer
        .query_one(
            "SELECT room_id FROM egs_rooms WHERE room_id = $1 FOR UPDATE",
            &[&room],
        )
        .await?;
    writer
        .execute(
            "UPDATE egs_rooms SET seq = $2, snapshot = $3 WHERE room_id = $1",
            &[&room, &(EVENTS + 1), &next],
        )
        .await?;
    writer
        .execute(event, &[&room, &(EVENTS + 1), &(EVENTS + 1), &next])
        .await?;
    let history = b.history(&room).await?;
    writer.commit().await?;
    assert_eq!(history.len(), EVENTS as usize);
    assert_eq!(history[EVENTS as usize - 1], json!({"tick":EVENTS}));
    assert_eq!(a.history(&room).await?.len(), EVENTS as usize + 1);
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn keeper_renews_held_leases_without_waiting_or_reviving() -> Result<()> {
    let (a, b, mut db, room) = nodes().await?;
    let [held, locked, foreign, lapsed, idle] =
        ["held", "locked", "foreign", "lapsed", "idle"].map(|name| format!("{room}-{name}"));
    for id in [&held, &locked, &lapsed, &idle] {
        a.claim(id, BUILD).await?.unwrap();
    }
    b.claim(&foreign, BUILD).await?.unwrap();
    let leases = [&held, &locked, &foreign, &lapsed, &idle].map(|id| a.keep(id, 1));
    db.execute(
        "UPDATE egs_rooms SET lease_until = clock_timestamp() + interval '1 s'
         WHERE room_id = ANY($1)",
        &[&vec![&held, &locked, &foreign, &idle]],
    )
    .await?;
    db.execute(
        "UPDATE egs_rooms SET lease_until = clock_timestamp() - interval '1 s'
         WHERE room_id = $1",
        &[&lapsed],
    )
    .await?;
    // An actor that stopped making progress is left to expire.
    *leases[4].mark.progress.lock().unwrap() = std::time::Instant::now() - Duration::from_secs(4);
    // A room write holds one row for longer than the renewal may take.
    let blocker = db.transaction().await?;
    blocker
        .query_one(
            "SELECT room_id FROM egs_rooms WHERE room_id = $1 FOR UPDATE",
            &[&locked],
        )
        .await?;
    let started = std::time::Instant::now();
    assert_eq!(a.keep_leases().await?, 1);
    let took = started.elapsed();
    assert!(took < Duration::from_millis(500), "renewal waited {took:?}");
    assert!(remaining(&blocker, &held).await? > 3.5);
    for id in [&locked, &foreign, &idle] {
        assert!(remaining(&blocker, id).await? < 1.5, "{id} was renewed");
    }
    assert!(remaining(&blocker, &lapsed).await? < 0.0);
    blocker.rollback().await?;
    let lost = leases.each_ref().map(|lease| lease.lost());
    assert_eq!(lost, [false, false, true, true, false]);
    // The skipped row is renewed on the next round; a dropped handle is not.
    drop(leases);
    assert_eq!(a.keep_leases().await?, 0);
    let again = a.keep(&locked, 1);
    assert_eq!(a.keep_leases().await?, 1);
    assert!(remaining(&db, &locked).await? > 3.5);
    drop(again);
    for id in [&held, &locked, &foreign, &lapsed, &idle] {
        done(&db, id).await?;
    }
    Ok(())
}
