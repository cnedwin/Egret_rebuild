// SPDX-License-Identifier: Apache-2.0
use super::*;
use std::{fs, path::Path};

const LAMPS: &str = include_str!("../../../examples/referee/quest.ts");
const GENERATION: &str = "0123456789abcdef0123456789abcdef";

fn hub(source: Option<&str>) -> Result<Hub> {
    let mut rules = Rules::load(Path::new(env!("CARGO_MANIFEST_DIR")))?;
    if let Some(source) = source {
        // Only change the temporary snapshot. Re-load it to pin the actual bytes for replay.
        fs::write(rules.directory().join("rules/quest.ts"), source)?;
        rules = Rules::load(rules.directory())?;
    }
    Ok(Hub {
        player_seats: Default::default(),
        bot: None,
        settings: Settings::new(
            "quest",
            42,
            json!({"playerCount":4,"minPlayers":4,
            "teamCount":0,"turnLimit":4,"fullRounds":true,"lampMs":60000}),
            &rules,
        )?,
        rules,
        database: None,
        recordings: None,
        turn_tables: None,
        actors: Mutex::default(),
    })
}

async fn start(hub: &Hub, trace: Option<Trace>) -> Result<(Room<'_>, Vec<output::Reader>)> {
    let mut room = Room {
        id: "lamps",
        hub,
        settings: &hub.settings,
        profile: hub.settings.profile()?,
        epoch: 1,
        seq: 0,
        snapshot: Snapshot {
            match_id: GENERATION.into(),
            started_ms: milliseconds(),
            frame: None,
            receipts: BTreeMap::new(),
        },
        worker: hub.rules.spawn()?,
        trace,
        sessions: HashMap::new(),
        vacant: HashMap::new(),
        refusals: BTreeMap::new(),
        idle_since: Instant::now(),
        credits: HashMap::new(),
    };
    assert_eq!(
        room.apply(Input::new("system", "init", json!({})), None)
            .await?,
        None
    );
    let mut mail = Vec::new();
    for (i, seat) in ["p1", "p2", "p3", "p4", "spectator"].iter().enumerate() {
        let (tx, rx) = output::channel();
        room.join(i as u128, seat.to_string(), tx).await?;
        mail.push(rx);
    }
    assert_eq!(
        player(&mut room, &mut mail, 0, "start", json!({})).await?["accepted"],
        true
    );
    Ok((room, mail))
}

async fn player(
    room: &mut Room<'_>,
    mail: &mut [output::Reader],
    i: usize,
    kind: &str,
    payload: Value,
) -> Result<Value> {
    let id = format!("{kind}_{i}_{}", room.seq);
    let round = room.view("spectator", 4)["view"]["round"].to_string();
    let command = Command {
        version: 1,
        room_id: room.id.into(),
        match_id: GENERATION.into(),
        command_id: id.clone(),
        epoch: "1".into(),
        turn_or_tick: round,
        r#type: kind.into(),
        payload,
    };
    room.command(i as u128, command).await?;
    while let Ok(event) = mail[i].try_recv() {
        if event["commandId"] == id {
            return Ok(event);
        }
    }
    anyhow::bail!("Missing receipt")
}

async fn send(
    book: &mut Ledger,
    room: &mut Room<'_>,
    generation: &str,
    action: Value,
) -> Result<Value> {
    let (reply, rx) = oneshot::channel();
    let call = Call {
        arrival: None,
        room_id: room.id.into(),
        generation: generation.into(),
        action: serde_json::from_value(action)?,
        reply,
    };
    book.handle(room, call).await?;
    Ok(match rx.await? {
        Reply::Ok(data) | Reply::Conflict(data) | Reply::Refused(data) | Reply::Fault(data) => data,
    })
}

#[tokio::test]
async fn ordered_rulings_replay_and_use_one_instead_of_two_player_receipts() -> Result<()> {
    let stock = hub(None)?;
    let (mut plain, mut mail) = start(&stock, None).await?;
    let mut book = Ledger::default();
    let read = json!({"op":"read"});
    assert_eq!(
        send(&mut book, &mut plain, GENERATION, read.clone()).await?["error"],
        "REFEREE_UNAVAILABLE"
    );
    let before = plain.snapshot.receipts.len();
    for i in 0..2 {
        let seat = format!("p{}", i + 1);
        let choice = plain.view(&seat, i as u128)["view"]["choices"][0]["choice"].clone();
        assert_eq!(
            player(&mut plain, &mut mail, i, "choose", json!({"choice":choice})).await?["accepted"],
            true
        );
    }
    let baseline = plain.snapshot.receipts.len() - before;
    assert_eq!((baseline, plain.seq), (2, 4));

    let lamps = hub(Some(LAMPS))?;
    let dir = tempfile::tempdir()?;
    let file = dir.path().join("lamps.egs");
    let trace = Trace::create(&file, &lamps.settings)?;
    let (mut room, mut mail) = start(&lamps, Some(trace)).await?;
    let before = room.snapshot.receipts.len();
    assert_eq!(
        send(&mut book, &mut room, "old", read.clone()).await?["error"],
        "STALE_GENERATION"
    );
    for i in [0, 4] {
        assert_eq!(
            player(&mut room, &mut mail, i, "referee", json!({})).await?["error"],
            "FORBIDDEN"
        );
    }
    assert_eq!(
        player(&mut room, &mut mail, 0, "choose", json!({"choice":1})).await?["accepted"],
        true
    );
    let view = send(&mut book, &mut room, GENERATION, read.clone()).await?;
    assert_eq!(
        view["referee"]["pending"],
        json!({"intentSeq":"3","seat":"p1","choice":1})
    );
    assert_eq!(view["views"]["p1"]["private"]["submitted"], 1);
    assert_eq!(view["views"]["p2"]["private"]["submitted"], Value::Null);
    assert!(view["views"]["spectator"].get("private").is_none());
    assert!(view.get("state").is_none());
    let resolve =
        json!({"op":"resolve","requestId":"certify","expectedSeq":"3","intentSeq":"3","choice":2});
    let ack = send(&mut book, &mut room, GENERATION, resolve.clone()).await?;
    assert_eq!(ack["seq"], "4");
    assert_eq!(ack["accepted"], true);
    assert_eq!(room.view("p1", 0)["view"]["private"]["certified"], 2);
    let trusted = room.snapshot.receipts.len() - before;
    assert_eq!((trusted, room.seq), (1, 4));
    println!("Two commits after start: stock={baseline}, referee={trusted} player receipts");

    let mut other = resolve.clone();
    other["requestId"] = "race".into();
    assert_eq!(
        send(&mut book, &mut room, GENERATION, other).await?["error"],
        "STALE_SEQ"
    );
    let mut clash = resolve.clone();
    clash["choice"] = 0.into();
    assert_eq!(
        send(&mut book, &mut room, GENERATION, clash).await?["error"],
        "REQUEST_CONFLICT"
    );
    let bell = json!({"op":"timer","timerId":"bell_4","expectedSeq":"4","requestId":"bell"});
    assert_eq!(
        send(&mut book, &mut room, GENERATION, bell.clone()).await?["error"],
        "TOO_EARLY"
    );
    room.snapshot.started_ms -= 61000;
    room.tick().await?;
    assert_eq!(room.seq, 4);
    let fired = send(&mut book, &mut room, GENERATION, bell.clone()).await?;
    assert_eq!(fired["seq"], "5");
    assert_eq!(send(&mut book, &mut room, GENERATION, bell).await?, fired);
    assert_eq!(send(&mut book, &mut room, GENERATION, resolve).await?, ack);
    assert_eq!(book.accepted.len(), 2);
    assert_eq!(room.snapshot.receipts.len(), before + 1);
    assert_eq!(room.seq, 5);
    drop(room);
    let replay = crate::replay::replay(&file, &lamps.rules, None).await?;
    assert_eq!(replay["steps"], 5);
    Ok(())
}

#[tokio::test]
async fn fault_and_limits_do_not_commit_or_poison_the_next_attempt() -> Result<()> {
    let broken = LAMPS.replace("const { type, seat, payload } = input;",
        "if (input.type === 'referee') throw Error('test fault'); const { type, seat, payload } = input;");
    assert_ne!(broken, LAMPS);
    let lamps = hub(Some(&broken))?;
    let (mut room, mut mail) = start(&lamps, None).await?;
    let mut book = Ledger::default();
    let bell = json!({"op":"timer","timerId":"bell_2","expectedSeq":"2","requestId":"bell"});
    assert_eq!(
        send(&mut book, &mut room, GENERATION, bell).await?["error"],
        "RULES_FAILED"
    );
    assert!(book.accepted.is_empty());
    assert_eq!(room.seq, 2);
    assert_eq!(
        player(&mut room, &mut mail, 0, "choose", json!({"choice":1})).await?["accepted"],
        true
    );
    for n in 0..MAX_RULINGS {
        book.accepted.insert(n.to_string(), (String::new(), 1));
    }
    let action =
        json!({"op":"resolve","requestId":"more","expectedSeq":"3","intentSeq":"3","choice":2});
    assert_eq!(
        send(&mut book, &mut room, GENERATION, action).await?["error"],
        "REFEREE_LIMIT"
    );
    room.snapshot.frame.as_mut().unwrap().state["refereeV1"]["padding"] =
        "x".repeat(crate::wire::VIEW_LIMIT).into();
    assert_eq!(
        send(&mut book, &mut room, GENERATION, json!({"op":"read"})).await?["error"],
        "VIEW_TOO_LARGE"
    );
    assert_eq!(room.seq, 3);
    Ok(())
}
