// SPDX-License-Identifier: Apache-2.0
use super::*;

fn create(store: &mut Store, player: &str, id: usize) -> Reply {
    store.enter(player, id.to_string(), Action::Create(None), 10)
}

#[test]
fn turnover_releases_capacity_without_forgetting_any_committed_match() {
    let mut store = Store::default();
    let mut records = Vec::new();
    for wave in 0..3 {
        let start = records.len();
        for id in start..start + 100 {
            let player = format!("host-{}", id % 10);
            let room = create(&mut store, &player, id).unwrap();
            let key = room["roomId"].as_str().unwrap().to_string();
            let guest = format!("guest-{}", id % 10);
            let join = || Action::Join(room["joinCode"].as_str().unwrap().into());
            let first = store.enter(&guest, id.to_string(), join(), 11).unwrap();
            assert_eq!(
                store.enter(&guest, id.to_string(), join(), 11).unwrap(),
                first
            );
            assert_eq!(create(&mut store, &player, id).unwrap()["roomId"], key);
            records.push((key, player, guest, room));
        }
        for (key, _, _, _) in &records[start..] {
            let value =
                json!({"phase":"finished","matchId":key,"seq":"9","winner":"p1","roomId":key});
            assert_eq!(store.finish(key, value.clone()), Ok(value.clone()));
            assert_eq!(
                store.finish(key, json!({"phase":"playing","matchId":key})),
                Ok(value)
            );
        }
        assert_eq!(records.len(), 100 * (wave + 1));
    }
    for (index, (id, player, guest, _)) in records.iter().enumerate() {
        assert_eq!(store.result(id, id).unwrap().unwrap()["winner"], "p1");
        assert_eq!(store.result(id, "other"), Err(Status::CONFLICT));
        assert_eq!(store.seat(guest, id).unwrap().0, "p2");
        assert_eq!(create(&mut store, player, index).unwrap()["roomId"], *id);
    }
    store.expire(10 + ROOM);
    assert!(store.rooms.is_empty() && store.receipts.is_empty());
}

#[test]
fn only_confirmed_final_results_release_the_creator_and_room_limits() {
    let mut store = Store::default();
    for i in 0..128 {
        create(&mut store, &format!("user-{}", i / 16), i).unwrap();
    }
    assert_eq!(
        create(&mut store, "other", 200),
        Err(Status::TOO_MANY_REQUESTS)
    );
    let room = create(&mut store, "user-0", 0).unwrap();
    let key = room["roomId"].as_str().unwrap();
    for phase in ["waiting", "playing"] {
        store
            .finish(key, json!({"phase":phase,"matchId":"a"}))
            .unwrap();
        assert_eq!(
            create(&mut store, "user-0", 201),
            Err(Status::TOO_MANY_REQUESTS)
        );
    }
    store
        .finish(key, json!({"phase":"finished","matchId":"a"}))
        .unwrap();
    let new = create(&mut store, "user-0", 201).unwrap();
    assert_ne!(new["roomId"], key);
    assert_eq!(
        create(&mut store, "other", 200),
        Err(Status::TOO_MANY_REQUESTS)
    );
    let old = create(&mut store, "user-0", 0).unwrap();
    assert!(old.get("joinCode").is_none() && old.get("watchCode").is_none());
    let watch = Action::Watch(room["watchCode"].as_str().unwrap().into());
    assert_eq!(
        store.enter("other", "watch".into(), watch, 11),
        Err(Status::FORBIDDEN)
    );
}

#[test]
fn retired_party_quota_preserves_match_and_individual_seat_retries() {
    let mut store = Store::default();
    store.limits.parties = 2;
    store.limits.rooms = 1;
    let mut parties = crate::parties::Parties::new(Some(Layout {
        player_count: 4,
        min_players: 4,
        team_count: 2,
    }));
    let start = br#"{"requestId":"start"}"#;
    for (captain, teammate) in [("a", "b"), ("c", "d")] {
        let party = parties
            .handle(&mut store, captain, "createParty", start, 1)
            .unwrap();
        let join = json!({"requestId":"seat","code":party["code"]}).to_string();
        parties
            .handle(&mut store, teammate, "joinParty", join.as_bytes(), 1)
            .unwrap();
        let queue = json!({"requestId":"queue","partyId":party["partyId"]}).to_string();
        parties
            .handle(&mut store, captain, "matchParty", queue.as_bytes(), 1)
            .unwrap();
    }
    let status = parties
        .handle(&mut store, "a", "createParty", start, 2)
        .unwrap();
    let id = status["roomId"].as_str().unwrap();
    let next = br#"{"requestId":"next"}"#;
    assert_eq!(
        parties.handle(&mut store, "a", "createParty", next, 2),
        Err(Status::TOO_MANY_REQUESTS)
    );
    assert_eq!(store.grant("b", id).unwrap().0, "p3");
    store
        .finish(
            id,
            json!({"phase":"finished","matchId":"m","winner":"teamA"}),
        )
        .unwrap();
    assert!(matches!(store.grant("b", id), Err(Status::CONFLICT)));
    for captain in ["a", "c"] {
        assert_eq!(
            parties
                .handle(&mut store, captain, "createParty", next, 3)
                .unwrap()["status"],
            "forming"
        );
    }
    assert_eq!(
        parties
            .handle(&mut store, "a", "createParty", start, 3)
            .unwrap(),
        status
    );
    let replay = parties
        .handle(&mut store, "b", "partyStatus", b"{}", 3)
        .unwrap();
    assert_eq!(replay["roomId"], id);
    assert_eq!(replay["seat"], "p3");
}

#[test]
fn receipt_and_history_limits_do_not_evict_a_live_retry() {
    let mut store = Store::default();
    store.limits.rooms = 1;
    store.limits.receipts = 1;
    let first = create(&mut store, "host", 0).unwrap();
    let id = first["roomId"].as_str().unwrap();
    let finished = json!({"phase":"finished","matchId":"m"});
    store.finish(id, finished.clone()).unwrap();
    assert_eq!(
        create(&mut store, "other", 1),
        Err(Status::TOO_MANY_REQUESTS)
    );
    assert_eq!(create(&mut store, "host", 0).unwrap()["roomId"], id);
    store.limits.receipts = Admission::default().receipts;
    for i in 1..=HISTORY {
        let room = create(&mut store, &format!("host-{i}"), i).unwrap();
        store
            .finish(room["roomId"].as_str().unwrap(), finished.clone())
            .unwrap();
    }
    assert_eq!(
        create(&mut store, "other", 1),
        Err(Status::TOO_MANY_REQUESTS)
    );
    assert_eq!(store.result(id, "m").unwrap(), Some(finished));
    assert_eq!(create(&mut store, "host", 0).unwrap()["roomId"], id);
    store.expire(10 + ROOM);
    assert!(create(&mut store, "other", 1).is_ok());
}
