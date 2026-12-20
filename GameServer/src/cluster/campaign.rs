// SPDX-License-Identifier: Apache-2.0
//! In-process room campaign. Real rule workers and PostgreSQL transactions,
//! controlled mailbox schedules and lease releases. No process crash is counted here.
use super::*;
use tokio_postgres::{Client, Config, NoTls, config::Host};

const SEATS: [&str; 3] = ["p1", "p2", "spectator"];
const LANES: u32 = 4;

async fn hub(url: &str, node: &str) -> Result<Hub> {
    let rules = Rules::load(std::path::Path::new(env!("CARGO_MANIFEST_DIR")))?;
    Ok(Hub {
        player_seats: Default::default(),
        bot: None,
        settings: Settings::new("buzzer", 42, json!({"targetScore":1}), &rules)?,
        rules,
        database: Some(Cluster::connect(url, node).await?),
        recordings: None,
        turn_tables: None,
        actors: Mutex::default(),
    })
}

fn command(room: &Room<'_>, id: &str, kind: &str, payload: Value) -> Value {
    json!({"version":1,"roomId":room.id,"matchId":room.snapshot.match_id,"commandId":id,
        "epoch":room.epoch.to_string(),"turnOrTick":room.view("p1",1)["view"]["round"].to_string(),
        "type":kind,"payload":payload})
}

type Mailbox = output::Reader;

async fn join(room: &mut Room<'_>) -> Result<Vec<Mailbox>> {
    let mut mail = Vec::new();
    for (id, seat) in SEATS.iter().enumerate() {
        let (tx, rx) = output::channel();
        room.join(id as u128, seat.to_string(), tx).await?;
        mail.push(rx);
    }
    Ok(mail)
}

fn receipt(mail: &mut [Mailbox], id: usize) -> Value {
    while let Ok(row) = mail[id].try_recv() {
        if row["type"] == "receipt" {
            return row;
        }
        assert_eq!(row["seat"], SEATS[id]);
        assert_eq!(row["view"]["seat"], SEATS[id]);
        if id == 2 {
            assert_eq!(row["view"]["actions"], json!([]));
            assert!(row["view"].get("lastChoice").is_none());
        }
    }
    panic!("missing command receipt for {}", SEATS[id])
}

fn parse(wire: &Value) -> Command {
    serde_json::from_value(wire.clone()).unwrap()
}

async fn send(room: &mut Room<'_>, mail: &mut [Mailbox], id: usize, wire: &Value) -> Result<Value> {
    room.command(id as u128, parse(wire)).await?;
    let ack = receipt(mail, id);
    assert_eq!(ack["commandId"], wire["commandId"]);
    Ok(ack)
}

// Read the stored snapshot, events and award on a separate session. The temporary
// consumer uses the room key even when delivery is attempted twice before marking.
async fn audit(
    db: &Client,
    room: &str,
    winner: &str,
    accepted: [(&str, &Value, &Value); 3],
) -> Result<()> {
    let row = db
        .query_one(
            "SELECT r.snapshot,r.winner,res.points,
         (SELECT jsonb_agg(jsonb_build_array(e.seq,e.epoch,e.event) ORDER BY e.seq)
           FROM egs_events e WHERE e.room_id=r.room_id),
         (SELECT jsonb_object_agg(command_key,receipt) FROM egs_receipts WHERE room_id=r.room_id)
         FROM egs_rooms r JOIN egs_results res USING(room_id) JOIN egs_outbox o USING(room_id)
         WHERE r.room_id=$1 AND r.seq=4 AND r.winner=res.winner AND o.delivered_at IS NULL",
            &[&room],
        )
        .await?;
    let mut raw: Value = row.get(0);
    assert!(raw.get("receipts").is_none());
    assert_eq!(
        raw.as_object_mut().unwrap().remove("receiptCount"),
        Some(json!(accepted.len()))
    );
    raw["receipts"] = row.get(4);
    let snapshot: Snapshot = serde_json::from_value(raw)?;
    assert_eq!(row.get::<_, String>(1), winner);
    assert_eq!(row.get::<_, i32>(2), 1);
    let log: Value = row.get(3);
    assert_eq!(log.as_array().unwrap().len(), 4);
    assert_eq!(snapshot.receipts.len(), accepted.len());
    for (index, (seat, wire, ack)) in accepted.iter().enumerate() {
        let cmd = parse(wire);
        let key = format!("{}:{}", seat, cmd.command_id);
        let seq = index + 2;
        let epoch = cmd.epoch.parse::<u64>()?;
        assert_eq!(ack["accepted"], true);
        assert_eq!(ack["epoch"], cmd.epoch);
        assert_eq!(ack["seq"], seq.to_string());
        assert_eq!(
            snapshot.receipts[&key],
            (digest(serde_json::to_vec(&cmd)?), seq as u64, epoch)
        );
        let event = &log[seq - 1];
        assert_eq!(event[0], seq);
        assert_eq!(event[1], epoch);
        assert_eq!(event[2]["seq"], ack["seq"]);
        assert_eq!(
            event[2]["input"],
            json!({"seat":seat,"type":cmd.r#type,"payload":cmd.payload})
        );
    }
    let frame = snapshot.frame.unwrap();
    assert_eq!(frame.winner.as_deref(), Some(winner));
    assert_eq!(frame.views["spectator"]["scores"][winner], 1);
    for expected in [1, 0] {
        let delivered = db
            .execute(
                "INSERT INTO pg_temp.egs_test_sink SELECT room_id,winner,points
              FROM egs_results JOIN egs_outbox USING(room_id) WHERE room_id=$1
              ON CONFLICT(room_id) DO NOTHING",
                &[&room],
            )
            .await?;
        assert_eq!(delivered, expected);
    }
    let row = db
        .query_one(
            "SELECT winner,points FROM pg_temp.egs_test_sink WHERE room_id=$1",
            &[&room],
        )
        .await?;
    assert_eq!(row.get::<_, String>(0), winner);
    assert_eq!(row.get::<_, i32>(1), 1);
    Ok(())
}

async fn play(a: &Hub, b: &Hub, db: &Client, worker: Worker, id: &str, i: u32) -> Result<Worker> {
    let previous = a.database.as_ref().unwrap();
    let current = b.database.as_ref().unwrap();
    let build = a.settings.id();
    assert_eq!(build, b.settings.id());
    let lease = previous.claim(id, &build).await?.unwrap();
    assert_eq!((lease.epoch, lease.seq), (1, 0));
    let mut room = Room {
        id,
        hub: a,
        profile: a.settings.profile()?,
        settings: &a.settings,
        epoch: lease.epoch,
        seq: 0,
        worker,
        trace: None,
        snapshot: Snapshot {
            match_id: id.into(),
            started_ms: milliseconds(),
            frame: None,
            receipts: BTreeMap::new(),
        },
        sessions: HashMap::new(),
        vacant: HashMap::new(),
        refusals: BTreeMap::new(),
        idle_since: std::time::Instant::now(),
        credits: HashMap::new(),
    };
    assert!(
        room.apply(Input::new("system", "init", json!({})), None)
            .await?
            .is_none()
    );
    let mut mail = join(&mut room).await?;
    let start = command(&room, "start", "start", json!({}));
    let started = send(&mut room, &mut mail, 0, &start).await?;
    assert_eq!(started["accepted"], true);

    // Submit both seats before dispatch. Rotate the arrival order independently
    // of the fault case. One identical command ID is scoped to two different seats.
    let first = (i % 2) as usize;
    let other = 1 - first;
    let buzz = command(&room, "race", "buzz", json!({}));
    assert_eq!(
        send(&mut room, &mut mail, 2, &buzz).await?["error"],
        "FORBIDDEN"
    );
    let (tx, mut rx) = mpsc::channel(2);
    let credit = || {
        Arc::new(tokio::sync::Semaphore::new(1))
            .try_acquire_owned()
            .unwrap()
    };
    let race = |id: usize| tx.send(Message::Input(id as u128, parse(&buzz), credit(), None));
    tokio::try_join!(biased;race(first),race(other))?;
    for _ in 0..2 {
        room.dispatch(rx.recv().await.unwrap()).await?;
    }
    let held = receipt(&mut mail, first);
    let denied = receipt(&mut mail, other);
    assert_eq!(held["accepted"], true);
    assert_eq!(denied["error"], "BUZZ_TAKEN");
    let view = room.view(SEATS[first], first as u128);
    let choice = crate::replay::solve(&view["view"]).unwrap();
    let mut answer = command(&room, "answer", "answer", json!({"choice":choice}));
    let wrong = send(&mut room, &mut mail, other, &answer).await?;
    assert_eq!(wrong["error"], "NOT_HOLDER");

    let before = (i / 2).is_multiple_of(2);
    if before {
        // The candidate is legal, but its owner has lost the right to commit.
        previous.release(id, room.epoch).await?;
        let failure = room
            .command(first as u128, parse(&answer))
            .await
            .unwrap_err();
        assert!(
            failure
                .to_string()
                .contains("expired, stale or finished room")
        );
        for client in &mut mail {
            while let Ok(row) = client.try_recv() {
                assert_eq!(row["type"], "view");
                assert_ne!(row["view"]["phase"], "finished");
            }
        }
    } else {
        // Commit and discard the outbound queues before delivering the final receipt.
        room.command(first as u128, parse(&answer)).await?;
        assert_eq!(room.seq, 4);
        previous.release(id, room.epoch).await?;
    }
    drop(mail);
    let restored = current.claim(id, &build).await?.unwrap();
    assert_eq!(
        (restored.epoch, restored.seq),
        (2, if before { 3 } else { 4 })
    );
    let snapshot: Snapshot = serde_json::from_value(restored.snapshot.unwrap())?;
    let stale = previous
        .commit_step(
            id,
            1,
            restored.seq,
            &snapshot.compact()?,
            &json!({}),
            (None, None),
        )
        .await
        .unwrap_err();
    assert!(
        stale
            .to_string()
            .contains("expired, stale or finished room")
    );
    let stale = previous
        .refuse(id, 1, restored.seq, "old", &json!({}))
        .await
        .unwrap_err();
    assert_eq!(stale.to_string(), "Stale refusal");

    let mut room = Room {
        id,
        hub: b,
        profile: b.settings.profile()?,
        settings: &b.settings,
        epoch: restored.epoch,
        seq: restored.seq,
        worker: room.worker,
        trace: None,
        snapshot,
        refusals: serde_json::from_value(restored.refusals)?,
        sessions: HashMap::new(),
        vacant: HashMap::new(),
        idle_since: std::time::Instant::now(),
        credits: HashMap::new(),
    };
    let mut mail = join(&mut room).await?;
    assert_eq!(send(&mut room, &mut mail, 0, &start).await?, started);
    assert_eq!(send(&mut room, &mut mail, first, &buzz).await?, held);
    assert_eq!(send(&mut room, &mut mail, other, &buzz).await?, denied);
    assert_eq!(send(&mut room, &mut mail, other, &answer).await?, wrong);
    if before {
        assert_eq!(
            send(&mut room, &mut mail, first, &answer).await?["error"],
            "STALE_EPOCH"
        );
        answer = command(&room, "fresh", "answer", json!({"choice":choice}));
    }
    let final_ack = send(&mut room, &mut mail, first, &answer).await?;
    assert_eq!(send(&mut room, &mut mail, first, &answer).await?, final_ack);
    assert_eq!(room.seq, 4);
    audit(
        db,
        id,
        SEATS[first],
        [
            ("p1", &start, &started),
            (SEATS[first], &buzz, &held),
            (SEATS[first], &answer, &final_ack),
        ],
    )
    .await?;
    Ok(room.worker)
}

// CI exercises all four schedules. Explicitly opt into the longer campaign.
#[tokio::test]
#[ignore = "requires a disposable EGS_TEST_DATABASE_URL"]
async fn combined_room_faults() -> Result<()> {
    let games: u32 = std::env::var("EGS_FAULT_GAMES")
        .unwrap_or_else(|_| "4".into())
        .parse()?;
    ensure!(
        (4..=10_000).contains(&games) && games.is_multiple_of(LANES),
        "use a multiple of four in 4..=10000"
    );
    let url = std::env::var("EGS_TEST_DATABASE_URL")?;
    let cfg: Config = url.parse()?;
    ensure!(
        matches!(cfg.get_hosts(),[Host::Tcp(host)] if host=="127.0.0.1")
            && cfg.get_hostaddrs().is_empty(),
        "expected loopback PostgreSQL"
    );
    let prefix = format!("campaign-{:032x}", rand::random::<u128>());
    let begin = Instant::now();
    let lane = async |lane: u32| -> Result<()> {
        let mut a = hub(&url, "first").await?;
        let mut b = hub(&url, "replacement").await?;
        let mut worker = a.rules.spawn()?;
        let (db, connection) = cfg.connect(NoTls).await?;
        tokio::spawn(connection);
        db.batch_execute(
            "CREATE TEMP TABLE egs_test_sink(room_id text PRIMARY KEY,winner text,points integer)",
        )
        .await?;
        for i in (lane..games).step_by(LANES as usize) {
            a.settings.seed = 42 + i;
            b.settings.seed = 42 + i;
            let id = format!("{prefix}-{i}");
            worker = play(&a, &b, &db, worker, &id, i)
                .await
                .with_context(|| format!("seed {}", 42 + i))?;
            if lane == 0 && i.is_multiple_of(1000) {
                eprintln!("campaign sample {i}, elapsed {:?}", begin.elapsed());
            }
        }
        Ok(())
    };
    tokio::try_join!(lane(0), lane(1), lane(2), lane(3))?;
    eprintln!(
        "room campaign {prefix}, games={games}, prewrite={}, lostReplies={}, auditedReceipts={}, elapsed={:?}",
        games / 2,
        games / 2,
        games * 3,
        begin.elapsed()
    );
    Ok(())
}
