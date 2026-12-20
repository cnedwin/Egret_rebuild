// SPDX-License-Identifier: Apache-2.0
use super::{battle::*, field::*, interest::View, map::Map};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    time::{Duration, Instant},
};

#[test]
fn long_pilot_interval_stops_mounted_return_at_home() {
    let map = arena(false);
    let mut actors = BTreeMap::from([(1, Fighter::spawn(1, 0, true, [1100, 300]))]);
    actors.get_mut(&1).unwrap().pos.x = 1540;
    actors.get_mut(&1).unwrap().head_home(0);
    for tick in 1..=20 {
        advance(tick, &mut actors, map);
        assert!(actors[&1].pos.x >= 1100);
    }
    assert_eq!(actors[&1].pos.x, 1100);
}
fn arena(global: bool) -> Map {
    Map {
        map_width_meters: 4096,
        map_height_meters: 4096,
        global,
        view_meters: 64,
        overview_meters: Some(64),
        sync_hz: 10,
    }
}

#[test]
fn custom_dimensions_saturate_motion_and_sync_stays_on_the_simulation_clock() {
    let mut map = Map {
        map_width_meters: super::map::MAX_METERS,
        map_height_meters: 2,
        ..arena(false)
    };
    let last = [map.width() - 1, map.height() - 1];
    assert!(map.contains(last));
    assert!(!map.contains([0, map.height()]));
    let mut actors = BTreeMap::from([(1, Fighter::spawn(1, 0, true, last))]);
    actors.get_mut(&1).unwrap().steer(0, 1, 1, None).unwrap();
    advance(1, &mut actors, map);
    assert_eq!(
        actors[&1].pos,
        Point {
            x: last[0],
            y: last[1]
        }
    );
    map.map_height_meters = super::map::MAX_METERS;
    assert!(!map.sees(
        Point::default(),
        Point {
            x: map.width() - 1,
            y: map.height() - 1
        }
    ));
    for hz in 1..=20 {
        map.sync_hz = hz;
        assert_eq!(
            (1..=100).filter(|&t| map.publishes(t)).count(),
            5 * hz as usize
        );
    }
}

#[test]
fn same_grid_observers_get_distinct_combat_events_at_the_exact_radius() {
    let mut field = Field::new("coast".into(), arena(false), routes(&[]));
    let now = Instant::now();
    let mut outside = join(
        &mut field,
        json!({"realm":"coast","player":1,"entry":[10,0]}),
        now,
    );
    let mut inside = join(
        &mut field,
        json!({"realm":"coast","player":2,"entry":[11,0]}),
        now,
    );
    join(
        &mut field,
        json!({"realm":"coast","player":3,"entry":[6400,0]}),
        now,
    );
    join(
        &mut field,
        json!({"realm":"coast","player":4,"entry":[6411,0]}),
        now,
    );
    assert_eq!(
        field.command(1, Command::Pursue { target: 4 }, now),
        Err("INVALID_TARGET")
    );
    field
        .command(
            3,
            Command::Attack {
                target: 4,
                side: Side::Thrust,
            },
            now,
        )
        .unwrap();
    for _ in 0..5 {
        field.advance(now);
    }
    assert!(outside.events.try_recv().is_err());
    assert!(inside.events.try_recv().is_ok());
}

fn routes(names: &[&str]) -> super::chat::Policy {
    super::chat::Policy::new(names.iter().map(|s| s.to_string()).collect(), None, 30).unwrap()
}

#[test]
fn chat_configuration_rejects_ambiguous_or_unusable_rules() {
    use super::chat::Policy;
    for bad in ["wrong", "ext:", "ext:unrelated:id"] {
        assert!(Policy::new(vec![bad.into()], None, 64).is_err());
    }
    assert!(Policy::new(vec!["party".into(), "party".into()], None, 64).is_err());
    assert!(Policy::new(vec!["party".into()], Some(10), 64).is_err());
    for meters in [0, super::map::MAX_METERS + 1] {
        assert!(Policy::new(vec!["nearby".into()], Some(meters), 64).is_err());
    }
}

fn invite(field: &mut Field, grant: Value, now: Instant) -> String {
    field
        .ticket(serde_json::from_value(grant).unwrap(), now)
        .unwrap()
}

fn join(field: &mut Field, grant: Value, now: Instant) -> Session {
    let key = invite(field, grant, now);
    field.join(&key, now).unwrap()
}

fn frame(field: &Field, id: u32, view: &mut View) -> Value {
    serde_json::from_str(&view.encode(id, &field.frame()).unwrap()).unwrap()
}

#[test]
fn realm_capacity_rejoin_and_ticket_lifetime() {
    let mut field = Field::new("red".into(), arena(false), routes(&[]));
    let now = Instant::now();
    let session = join(&mut field, json!({"realm":"red","player":1}), now);
    for id in 2..=100 {
        join(&mut field, json!({"realm":"red","player":id}), now);
    }
    let extra = invite(&mut field, json!({"realm":"red","player":101}), now);
    assert!(matches!(field.join(&extra, now), Err("REALM_FULL")));
    field.leave(1, &session.handle, now);
    assert_eq!(field.status()["reserved"], 1);
    let extra = invite(&mut field, json!({"realm":"red","player":101}), now);
    assert!(matches!(field.join(&extra, now), Err("REALM_FULL")));
    let fresh = join(&mut field, json!({"realm":"red","player":1}), now);
    field.leave(1, &session.handle, now);
    assert_eq!(field.status()["online"], 100);
    field.leave(1, &fresh.handle, now);
    let expired = invite(&mut field, json!({"realm":"red","player":101}), now);
    let later = now + Duration::from_secs(31);
    assert!(matches!(field.join(&expired, later), Err("INVALID_TICKET")));
    join(&mut field, json!({"realm":"red","player":101}), later);
    assert_eq!(field.status()["online"], 100);
}

#[test]
fn region_crossing_does_not_interrupt_pursuit_or_pending_damage() {
    let now = Instant::now();
    let mut field = Field::new("vale".into(), arena(false), routes(&[]));
    let mut rider = join(
        &mut field,
        json!({"realm":"vale","player":1,"mounted":true,"entry":[6120,3200]}),
        now,
    );
    let enemy = join(
        &mut field,
        json!({"realm":"vale","player":2,"entry":[6350,3200]}),
        now,
    );
    field.command(2, Command::Move { x: 1, y: 0 }, now).unwrap();
    field
        .command(1, Command::Pursue { target: 2 }, now)
        .unwrap();
    field
        .command(
            1,
            Command::Attack {
                target: 2,
                side: Side::Right,
            },
            now,
        )
        .unwrap();
    assert_eq!(
        field.command(
            1,
            Command::Attack {
                target: 2,
                side: Side::Right
            },
            now
        ),
        Err("NOT_READY")
    );
    for _ in 0..5 {
        field.advance(now)
    }
    let hit: Value = serde_json::from_str(&rider.events.try_recv().unwrap()).unwrap();
    assert_eq!(hit["impacts"][0]["damage"], 25);
    assert!(rider.events.try_recv().is_err());
    for _ in 0..10 {
        field.advance(now)
    }
    let mut view = View::default();
    let state = frame(&field, 1, &mut view);
    assert_eq!(state["cell"], json!([1, 0]));
    assert_eq!(state["upsert"][1]["hp"], 75);
    field.leave(2, &enemy.handle, now);
    join(
        &mut field,
        json!({"realm":"vale","player":2,"entry":[0,0]}),
        now,
    );
    let restored = frame(&field, 2, &mut View::default());
    assert_eq!(restored["upsert"][1]["hp"], 75);
    assert_eq!(restored["cell"], json!([1, 0]));
}

#[test]
fn visibility_handles_skipped_frames_and_return() {
    for global in [false, true] {
        let now = Instant::now();
        let mut field = Field::new(
            "east".into(),
            Map {
                view_meters: 66,
                ..arena(global)
            },
            routes(&[]),
        );
        join(
            &mut field,
            json!({"realm":"east","player":1,"entry":[6240,6240]}),
            now,
        );
        join(
            &mut field,
            json!({"realm":"east","player":2,"entry":[12780,6240]}),
            now,
        );
        let mut view = View::default();
        assert_eq!(
            frame(&field, 1, &mut view)["upsert"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        field.command(2, Command::Move { x: 1, y: 0 }, now).unwrap();
        for _ in 0..25 {
            field.advance(now)
        }
        let delta = frame(&field, 1, &mut view);
        assert_eq!(delta["overview"].as_array().unwrap().len(), 2);
        if global {
            assert_eq!(delta["motion"][0][0], 2);
            assert_eq!(delta["upsert"], json!([]));
            assert_eq!(delta["remove"], json!([]));
        } else {
            assert_eq!(delta["remove"], json!([2]));
            assert_eq!(delta["upsert"], json!([]));
            assert_eq!(
                field.command(1, Command::Pursue { target: 2 }, now),
                Err("INVALID_TARGET")
            );
        }
        field
            .command(2, Command::Move { x: -1, y: 0 }, now)
            .unwrap();
        for _ in 0..20 {
            field.advance(now)
        }
        let returned = frame(&field, 1, &mut view);
        if global {
            assert_eq!(returned["motion"][0][0], 2)
        } else {
            assert_eq!(returned["upsert"][0]["id"], 2)
        }
        assert_eq!(frame(&field, 1, &mut view)["upsert"], json!([]));
    }
}

#[test]
fn directional_guards_missing_contacts_double_ko_and_respawn() {
    let a = Fighter::spawn(1, 1, false, [100, 100]);
    let mut b = Fighter::spawn(2, 1, false, [100, 100]);
    assert_eq!(b.strike(0, a, Side::Left), Err("INVALID_TARGET"));
    b.party = 2;
    let mut fighters = BTreeMap::from([(1, a), (2, b)]);
    fighters
        .get_mut(&1)
        .unwrap()
        .strike(0, b, Side::Left)
        .unwrap();
    fighters
        .get_mut(&2)
        .unwrap()
        .defend(0, Some(Side::Left))
        .unwrap();
    assert_eq!(advance(5, &mut fighters, arena(false))[0].result, "blocked");
    fighters
        .get_mut(&1)
        .unwrap()
        .strike(16, b, Side::Left)
        .unwrap();
    fighters.get_mut(&2).unwrap().pos.x += 320;
    assert_eq!(advance(21, &mut fighters, arena(false))[0].result, "miss");
    for v in fighters.values_mut() {
        v.hp = 25;
        v.pos = a.pos;
        v.defend(32, None).unwrap();
    }
    fighters
        .get_mut(&1)
        .unwrap()
        .strike(32, b, Side::Right)
        .unwrap();
    fighters
        .get_mut(&2)
        .unwrap()
        .strike(32, a, Side::Thrust)
        .unwrap();
    let hits = advance(37, &mut fighters, arena(false));
    assert_eq!(hits.len(), 2);
    assert!(hits.iter().all(|hit| hit.result == "defeated"));
    for v in fighters.values_mut() {
        assert_eq!(v.hp, 0);
        assert_eq!(v.revive(136), Err("NOT_READY"));
        v.revive(137).unwrap();
        assert_eq!(v.hp, 100);
    }
}

#[test]
fn live_channels_use_granted_membership_honor_blocks_and_rate_limit() {
    let mut field = Field::new(
        "valley".into(),
        arena(false),
        routes(&["world", "guild", "party", "room", "nearby", "ext:army"]),
    );
    let now = Instant::now();
    let mut sessions = vec![];
    for grant in [
        json!({"realm":"valley","player":1,"party":1,"guilds":["dawn"],"room":"hall","channels":["army"],"broadcaster":true}),
        json!({"realm":"valley","player":2,"party":1,"guilds":["dawn"],"room":"outpost","muted":true,"entry":[64000,64000]}),
        json!({"realm":"valley","player":3,"party":2,"guilds":["night"],"room":"hall","channels":["army"]}),
        json!({"realm":"valley","player":4,"party":1,"channels":["army"],"blocked":[1]}),
    ] {
        sessions.push(join(&mut field, grant, now))
    }
    let say = |c: &str| Command::Say {
        guild: None,
        channel: c.to_string(),
        text: "守城".into(),
    };
    assert_eq!(field.command(2, say("world"), now), Err("FORBIDDEN"));
    assert_eq!(field.command(3, say("traders"), now), Err("FORBIDDEN"));
    for (idx, (channel, want)) in [
        ("party", vec![1, 2]),
        ("ext:army", vec![1, 3]),
        ("guild", vec![1, 2]),
        ("room", vec![1, 3]),
        ("nearby", vec![1, 3]),
        ("world", vec![1, 2, 3]),
    ]
    .into_iter()
    .enumerate()
    {
        let t = now + Duration::from_secs(idx as u64);
        field.command(1, say(channel), t).unwrap();
        assert_eq!(field.command(1, say(channel), t), Err("CHAT_LIMIT"));
        let received: Vec<_> = sessions
            .iter_mut()
            .filter_map(|s| s.events.try_recv().ok().map(|_| s.id))
            .collect();
        assert_eq!(received, want);
    }
    let handle = &sessions[0].handle;
    assert_eq!(field.media(1, handle, "live").unwrap()["role"], "host");
    assert!(field.media(2, handle, "live").is_none());
    assert_eq!(
        field.media(2, &sessions[1].handle, "voice").unwrap()["role"],
        "audience"
    );
    field.leave(1, handle, now);
    assert!(field.media(1, handle, "voice").is_none());
}

#[test]
fn a_mounted_charge_requires_a_continuous_run_and_a_reachable_target() {
    for stop in [false, true] {
        let map = arena(false);
        let rider = Fighter::spawn(7, 1, true, [200, 50]);
        let target = Fighter::spawn(9, 2, false, [1100, 50]);
        let mut actors = BTreeMap::from([(7, rider), (9, target)]);
        actors.get_mut(&7).unwrap().steer(0, 1, 0, None).unwrap();
        for tick in 1..=6 {
            advance(tick, &mut actors, map);
        }
        actors
            .get_mut(&7)
            .unwrap()
            .strike(6, target, Side::Thrust)
            .unwrap();
        for tick in 7..=10 {
            advance(tick, &mut actors, map);
        }
        if stop {
            actors.get_mut(&7).unwrap().steer(10, 0, 0, None).unwrap();
        }
        let impacts = advance(11, &mut actors, map);
        assert_eq!(impacts[0].damage, if stop { 25 } else { 45 });
    }
}

#[test]
fn slow_observer_receives_the_right_changes_after_repeated_boundary_crossings() {
    let mut players = BTreeMap::new();
    let mut views = BTreeMap::new();
    for id in 1..=100 {
        players.insert(id, Fighter::spawn(id, 0, false, [100, 100]));
        views.insert(id, (View::default(), BTreeMap::<u32, Value>::new()));
    }
    // Compare with an independent full scan across dense and sparse layouts.
    for tick in 1..=24 {
        for (&id, player) in &mut players {
            let n = id as i32;
            let k = tick as i32;
            player.pos = Point {
                x: (n * 931 + k * 810) % (9 * 6400),
                y: (n % 5) * 6400 + k * 141,
            };
            if id % 8 == 0 {
                player.hp = 100 - k as u16;
            }
        }
        let frame = super::interest::Frame::new(tick, arena(false), &players);
        for (&id, (view, observed)) in &mut views {
            if (u64::from(id) + tick) % 3 == 0 {
                continue;
            }
            let data: Value = serde_json::from_str(&view.encode(id, &frame).unwrap()).unwrap();
            for removed in data["remove"].as_array().unwrap() {
                observed.remove(&(removed.as_u64().unwrap() as u32));
            }
            for actor in data["upsert"].as_array().unwrap() {
                observed.insert(actor["id"].as_u64().unwrap() as u32, actor.clone());
            }
            for row in data
                .get("motion")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                let actor = observed
                    .get_mut(&(row[0].as_u64().unwrap() as u32))
                    .unwrap();
                actor["pos"] = json!({"x":row[1],"y":row[2]});
                actor["facing"] = json!({"x":row[3],"y":row[4]});
            }
            for row in data
                .get("action")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                let actor = observed
                    .get_mut(&(row[0].as_u64().unwrap() as u32))
                    .unwrap();
                for (i, key) in ["hp", "guard", "swing", "readyAt"].iter().enumerate() {
                    actor[*key] = row[i + 1].clone();
                }
            }
            let expected: BTreeMap<_, _> = players
                .iter()
                .filter(|(_, p)| {
                    let eye = players[&id].pos;
                    f64::from(p.pos.x - eye.x).hypot(f64::from(p.pos.y - eye.y)) <= 6400.0
                })
                .map(|(&key, p)| (key, serde_json::to_value(p).unwrap()))
                .collect();
            assert_eq!(*observed, expected);
        }
    }
}

#[test]
fn attack_windup_does_not_disclose_a_player_outside_the_observers_grid() {
    let now = Instant::now();
    let mut field = Field::new(
        "dune".into(),
        Map {
            view_meters: 66,
            ..arena(false)
        },
        routes(&[]),
    );
    let mut observer = join(
        &mut field,
        json!({"realm":"dune","player":1,"entry":[6200,1]}),
        now,
    );
    let _a = join(
        &mut field,
        json!({"realm":"dune","player":2,"entry":[12790,1]}),
        now,
    );
    let _b = join(
        &mut field,
        json!({"realm":"dune","player":3,"entry":[12810,1]}),
        now,
    );
    field
        .command(
            2,
            Command::Attack {
                target: 3,
                side: Side::Left,
            },
            now,
        )
        .unwrap();
    let state = frame(&field, 1, &mut View::default());
    assert_eq!(state["upsert"].as_array().unwrap().len(), 2);
    let swing = &state["upsert"][1]["swing"];
    assert_eq!(swing["side"], "left");
    assert!(swing.get("target").is_none());
    for _ in 0..5 {
        field.advance(now);
    }
    assert!(observer.events.try_recv().is_err());
}

#[test]
fn a_full_event_queue_only_marks_its_own_session() {
    let now = Instant::now();
    let mut field = Field::new("hill".into(), arena(false), routes(&["world"]));
    let slow = join(&mut field, json!({"realm":"hill","player":1}), now);
    let mut fast = join(&mut field, json!({"realm":"hill","player":2}), now);
    for n in 0..=256 {
        field
            .command(
                2,
                Command::Say {
                    guild: None,
                    channel: "world".into(),
                    text: n.to_string(),
                },
                now + Duration::from_secs(n),
            )
            .unwrap();
        fast.events.try_recv().unwrap();
    }
    assert!(slow.overflow.load(std::sync::atomic::Ordering::Relaxed));
    assert!(!fast.overflow.load(std::sync::atomic::Ordering::Relaxed));
}

#[test]
fn nearby_uses_actual_distance_even_across_cells_and_global_replication() {
    for global in [false, true] {
        let now = Instant::now();
        let mut field = Field::new("ford".into(), arena(global), routes(&["nearby"]));
        let mut sessions = vec![];
        for (id, x) in [(1, 6399), (2, 6401), (3, 9399), (4, 9400), (5, 100000)] {
            sessions.push(join(
                &mut field,
                json!({"realm":"ford","player":id,"entry":[x,50]}),
                now,
            ));
        }
        for round in 0..2 {
            field
                .command(
                    1,
                    Command::Say {
                        guild: None,
                        channel: "nearby".into(),
                        text: "过河".into(),
                    },
                    now + Duration::from_secs(round),
                )
                .unwrap();
            let received: Vec<_> = sessions
                .iter_mut()
                .filter_map(|s| s.events.try_recv().ok().map(|_| s.id))
                .collect();
            if round == 0 {
                assert_eq!(received, vec![1, 2, 3])
            } else {
                assert_eq!(received, vec![1, 2])
            }
            field.command(3, Command::Move { x: 1, y: 0 }, now).unwrap();
            field.advance(now);
        }
    }
}
