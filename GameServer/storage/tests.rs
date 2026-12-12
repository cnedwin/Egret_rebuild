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

    let snap = json!({"turn":1,"receipts":[{"seq":"1","commandId":"first"}]});
    let event = json!({"input":{"type":"buzz"}});
    first.commit(&room, 1, 0, &snap, &event, None).await?;
    first.release(&room, 1).await?;
    assert!(first.owner(&room).await?.is_none());
    assert!(second.claim(&room, "different-build").await.is_err());
    let resumed = second.claim(&room, BUILD).await?.unwrap();
    assert_eq!(
        (resumed.epoch, resumed.seq, resumed.snapshot),
        (2, 1, Some(snap.clone()))
    );
    assert!(
        first
            .commit(&room, 1, 1, &snap, &event, None)
            .await
            .is_err()
    );
    assert!(first.renew(&room, 1).await.is_err());
    assert!(first.release(&room, 1).await.is_err());
    let next = json!({"input":{"type":"answer"}});
    second
        .commit(&room, 2, 1, &json!({"turn":2}), &next, None)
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
    let snap = json!({"winner":"p1","receipts":[{"commandId":"last","seq":"1"}]});
    let event = json!({"commandId":"last"});
    let (first, retry) = tokio::join!(
        a.commit(&room, 1, 0, &snap, &event, Some("p1")),
        peer.commit(&room, 1, 0, &snap, &event, Some("p1"))
    );
    assert_ne!(first.is_ok(), retry.is_ok());
    a.release(&room, 1).await?;
    let lease = b.claim(&room, BUILD).await?.unwrap();
    assert_eq!(lease.snapshot, Some(snap.clone()));
    assert_eq!(lease.seq, 1);
    assert!(
        b.commit(&room, 2, 0, &snap, &event, Some("p1"))
            .await
            .is_err()
    );
    assert!(
        b.commit(&room, 2, 1, &snap, &event, Some("p2"))
            .await
            .is_err()
    );
    assert!(b.commit(&room, 2, 1, &snap, &event, None).await.is_err());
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
    let snap = json!({"turn":1});
    let (result, released) = tokio::join!(a.commit(&room, 1, 0, &snap, &snap, None), async {
        sleep(Duration::from_millis(250)).await;
        blocker.commit().await
    });
    released?;
    assert!(result.is_err());
    assert!(b.owner(&room).await?.is_none());
    assert!(a.renew(&room, 1).await.is_err());
    let lease = a.claim(&room, BUILD).await?.unwrap();
    assert_eq!((lease.epoch, lease.seq), (2, 0));
    assert!(a.commit(&room, 1, 0, &snap, &snap, None).await.is_err());
    db.execute(
        "UPDATE egs_rooms SET lease_until = clock_timestamp() WHERE room_id = $1",
        &[&room],
    )
    .await?;
    let lease = b.claim(&room, BUILD).await?.unwrap();
    assert_eq!((lease.epoch, lease.seq), (3, 0));
    assert!(a.commit(&room, 2, 0, &snap, &snap, None).await.is_err());
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn corrupt_snapshot_or_missing_event_freezes_recovery() -> Result<()> {
    let (a, b, db, room) = nodes().await?;
    a.claim(&room, BUILD).await?.unwrap();
    let snap = json!({"turn":2});
    a.commit(&room, 1, 0, &json!({"turn":1}), &json!({}), None)
        .await?;
    a.commit(&room, 1, 1, &snap, &json!({"move":"right"}), None)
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
    let snap = json!({"winner":"p1"});
    assert!(
        a.commit(&room, 1, 0, &snap, &json!({}), Some(""))
            .await
            .is_err()
    );
    let lease = a.claim(&room, BUILD).await?.unwrap();
    assert_eq!((lease.seq, lease.snapshot), (0, None));
    assert_eq!(a.history(&room).await?, Vec::<Value>::new());
    a.commit(&room, 1, 0, &snap, &json!({}), Some("p1")).await?;
    done(&db, &room).await
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn independent_room_continues_during_a_stalled_transaction() -> Result<()> {
    let (node, _, observer, room) = nodes().await?;
    node.claim(&room, BUILD).await?.unwrap();
    let (started, locked) = tokio::sync::oneshot::channel::<()>();
    let hold_session = node.run(async move |client| {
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
        .run(async |client| {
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
        let value = json!({"n":n});
        node.commit(&room, epoch, n as u64, &value, &value, None)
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
        assert_eq!(resumed.snapshot, Some(value.clone()));
        assert!(
            node.commit(&room, epoch, epoch, &value, &value, None)
                .await
                .is_err()
        );
    }
    assert_eq!(a.history(&room).await?, history);
    done(&db, &room).await
}
