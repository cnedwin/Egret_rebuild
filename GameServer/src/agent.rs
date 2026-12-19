// SPDX-License-Identifier: Apache-2.0
//! A local, read-only description and a checked configuration proposal.
//! All returned fields come from the template contract or validated scalar values.
use crate::{
    games::{BUZZER, Kind, Profile},
    project, replay,
    runtime::{Frame, Input, Rules, Settings, Worker},
};
use anyhow::{Context, Result, anyhow, ensure};
use serde_json::{Value, json};
use std::path::Path;

fn assertions(kind: Kind) -> &'static [&'static str] {
    match kind {
        Kind::Buzzer => &[
            "spectatorReadOnly",
            "targetScore",
            "wrongAnswer",
            "botDelay",
            "questionTimeout",
            "twoWinners",
        ],
        Kind::Quest => &["privateChoices", "sampledMoves", "boundedTurns"],
        Kind::Dribble => &["spectatorReadOnly", "fixedStep50Ms", "teamFinish"],
        Kind::Firefly => &[
            "spectatorReadOnly",
            "turnOrder",
            "countChoices",
            "noRepeat",
            "misere",
        ],
    }
}

fn parameters(kind: Kind) -> Value {
    match kind {
        Kind::Buzzer => json!({
            "targetScore":{"type":"integer","minimum":1,"maximum":100,"default":5},
            "questionMs":{"type":"integer","minimum":100,"maximum":120000,"default":10000},
            "botDelayMs":{"type":"integer","minimum":0,"maximum":119999,"lessThan":"questionMs",
                "defaultFormula":"floor(questionMs * 0.4)"},
            "lockOnWrong":{"type":"boolean","default":false},
            "playerCount":{"type":"integer","minimum":2,"maximum":16},
            "minPlayers":{"type":"integer","minimum":2,"maximum":16,"requires":"playerCount","defaultFormula":"playerCount"},
            "teamCount":{"type":"integer","minimum":0,"maximum":2,"enum":[0,2],"requires":"playerCount"}
        }),
        Kind::Firefly => json!({
            "length":{"type":"integer","minimum":5,"maximum":48,"default":7},
            "maxStep":{"type":"integer","minimum":2,"maximum":4,"default":3},
            "noRepeat":{"type":"boolean","default":false},
            "misere":{"type":"boolean","default":false}
        }),
        Kind::Quest => json!({
        "targetScore":{"type":"integer","minimum":1,"maximum":100,"default":7},
        "turnLimit":{"type":"integer","minimum":2,"maximum":128},
        "fullRounds":{"type":"boolean"},
        "playerCount":{"type":"integer","minimum":2,"maximum":16},
        "minPlayers":{"type":"integer","minimum":2,"maximum":16},
        "teamCount":{"type":"integer","minimum":0,"maximum":0}
        }),
        Kind::Dribble => json!({}),
    }
}

fn validate(config: &Value, schema: &Value) -> Result<Value> {
    let fields = config.as_object().context("Expected game parameters")?;
    if schema.get("fullRounds").is_some() && config["fullRounds"] == true {
        crate::layout::Layout::parse("quest", config)?;
    }
    for (key, value) in fields {
        let rule = schema.get(key).context("Unsupported game parameter")?;
        if rule["type"] == "boolean" {
            ensure!(value.is_boolean(), "Expected a boolean for {key}");
        } else {
            let n = value
                .as_u64()
                .with_context(|| format!("Expected an integer for {key}"))?;
            ensure!(
                (rule["minimum"].as_u64().unwrap()..=rule["maximum"].as_u64().unwrap())
                    .contains(&n),
                "Parameter outside declared bounds: {key}"
            );
        }
    }
    let mut effective = config.clone();
    for (key, rule) in schema.as_object().unwrap() {
        if !fields.contains_key(key)
            && let Some(value) = rule.get("default")
        {
            effective[key] = value.clone();
        }
    }
    if let Some(duration) = effective["questionMs"].as_u64() {
        let delay = config["botDelayMs"].as_u64().unwrap_or(duration * 2 / 5);
        ensure!(delay < duration, "botDelayMs must be lower than questionMs");
        effective["botDelayMs"] = delay.into();
        if let Some(layout) = crate::layout::Layout::parse("buzzer", config)? {
            effective["minPlayers"] = layout.min_players.into();
            effective["teamCount"] = layout.team_count.into();
        }
    }
    if schema.get("turnLimit").is_some() {
        let layout = crate::layout::Layout::parse("quest", config)?;
        if let Some(layout) = layout {
            effective["minPlayers"] = layout.min_players.into();
            effective["teamCount"] = 0.into();
        }
        effective["turnLimit"] = crate::layout::quest_limit(
            config,
            layout.unwrap_or(crate::layout::LEGACY).player_count,
        )?
        .into();
    }
    Ok(effective)
}

fn public_contract(profile: &Profile, layout: Option<crate::layout::Layout>) -> Value {
    let mut contract = json!({
        "players":["p1","p2"], "spectator":"spectator", "bots":[],
        "phases":["waiting","playing","finished"],
        "actions":{"start":{"seat":"p1","requires":["p1","p2"],"payload":{}}},
        "commonView":["game","phase","seat","actions","nowMs","bots","winner"],
        "playerOnly":[]
    });
    contract["bots"] = json!(profile.bots);
    contract["tickMs"] = profile.tick_ms.into();
    match profile.kind {
        Kind::Buzzer => {
            contract["actions"]["buzz"] = json!({"payload":{}});
            contract["actions"]["answer"] = json!({
                "requiresHolder":true, "payload":{"choice":{"type":"integer","minimum":0,"maximum":3}}
            });
            contract["gameView"] = json!([
                "round",
                "deadlineMs",
                "targetScore",
                "holder",
                "scores",
                "question",
                "choices"
            ]);
            contract["playerOnly"] = json!(["lastChoice"]);
        }
        Kind::Quest => {
            contract["actions"]["choose"] = json!({"seat":"turn","choicesFrom":"view.choices[].choice","payload":{"choice":{"type":"integer","minimum":0,"maximum":3}}});
            contract["gameView"] = json!([
                "title",
                "scene",
                "round",
                "turn",
                "scores",
                "targetScore",
                "turnLimit"
            ]);
            contract["playerOnly"] = json!(["energy", "choices"]);
        }
        Kind::Dribble => {
            let axis = json!({"type":"integer","minimum":-1,"maximum":1});
            contract["actions"]["move"] = json!({"payload":{"x":axis,"y":axis}});
            contract["gameView"] = json!(["tick", "ball", "goal", "radius"]);
        }
        Kind::Firefly => {
            contract["actions"]["light"] = json!({
                "requiresTurn":true,
                "payload":{"count":{"type":"integer","minimum":1,"maximum":4,"choicesFrom":"choices"}}
            });
            contract["gameView"] = json!([
                "round",
                "turn",
                "length",
                "maxStep",
                "noRepeat",
                "misere",
                "lit",
                "lastCount",
                "choices"
            ]);
        }
    }
    if let Some(layout) = layout {
        contract["players"] = json!(layout.players());
        contract["bots"] = json!([]);
        contract["room"] = json!(layout);
        contract["actions"]["start"] =
            json!({"seat":"p1","minPlayers":layout.min_players,"payload":{}});
        if layout.team_count == 2 {
            let fields = contract["gameView"].as_array_mut().unwrap();
            fields.extend([json!("teams"), json!("teamScores")]);
            contract["teams"] = json!({"teamA":"odd","teamB":"even"});
        }
    }
    for &(action, lag) in profile.actions {
        contract["actions"][action]["maxLag"] = lag.into();
    }
    contract
}

// A proposal describes the complete template manifest. Never drop or echo author extensions.
fn template_manifest(root: &Path, rules: &Rules, settings: &Settings) -> Result<bool> {
    let game: Value = serde_json::from_slice(&project::read(root, "game.json")?)?;
    ensure!(
        game["version"] == 1
            && game["game"] == settings.game
            && game["config"] == settings.config
            && settings.build_hash == rules.hash,
        "Project changed during inspection"
    );
    // A generated firefly project may embed different rule defaults. Stay
    // read-only during inspection and never guess them from source text.
    if settings.profile()?.kind == Kind::Firefly {
        ensure!(
            ["length", "maxStep", "noRepeat", "misere"]
                .iter()
                .all(|key| settings.config.get(*key).is_some()),
            "Complete game.json config with length, maxStep, noRepeat and misere"
        );
    }
    Ok(game.as_object().is_some_and(|fields| fields.len() == 3))
}

pub fn inspect(root: &Path, rules: &Rules, settings: &Settings) -> Result<Value> {
    let template = template_manifest(root, rules, settings)?;
    let profile = settings.profile()?;
    let schema = parameters(profile.kind);
    let fields = schema.as_object().unwrap();
    let mut config = json!({});
    // The template schema is also the allowlist for inspect and patch.
    for key in fields.keys() {
        if let Some(value) = settings.config.get(key) {
            config[key] = value.clone();
        }
    }
    let effective = validate(&config, &schema)?;
    let source_id = settings.id();
    let can_plan = template && !fields.is_empty() && settings.config == config;
    let can_fork = can_plan && !root.join("manifest.json").exists();
    let mut commands = json!({
        "capabilities":["egs","capabilities","--template",settings.game],
        "inspect":["egs","inspect"],"test":["egs","test","--games","2"],
        "play":["egs","dev","--port","0"],"build":["egs","build","--output","<new-directory>"],
        "replay":["egs","replay","<recording>"],
        "capacity":["egs","capacity","--port","<fleet-port>","--json"]
    });
    if can_plan {
        let flag = if profile.kind == Kind::Buzzer {
            "lockOnWrong"
        } else {
            "noRepeat"
        };
        let example = if profile.kind == Kind::Quest {
            json!({"targetScore":if effective["targetScore"]==8{7}else{8}})
        } else {
            json!({(flag): effective[flag] == false})
        }
        .to_string();
        commands["plan"] = json!(["egs", "plan", "--patch", example]);
        if can_fork {
            commands["fork"] = json!([
                "egs",
                "fork",
                "--patch",
                example,
                "--source-id",
                source_id,
                "--output",
                "<new-directory>"
            ]);
        }
    }
    let mut report = json!({
        "version":1,"egsVersion":env!("CARGO_PKG_VERSION"),"game":settings.game,
        "rulesHash":rules.hash,"sourceId":source_id,"config":config,"effectiveConfig":effective,
        "capabilities":{"offline":true,"modelHttp":cfg!(feature = "model-http"),"plan":can_plan,"fork":can_fork,"replay":true,"spectator":true},
        "editableFiles":if can_fork {vec!["game.json"]} else {vec![]},
        "parameters":schema,"assertions":assertions(profile.kind),"commands":commands,"commandCwd":"projectRoot",
        "publicContract":public_contract(profile,settings.layout()?),
        "protocol":{
            "version":1,"transport":"WebSocket","endpoint":"/v1/socket",
            "viewFields":["version","type","roomId","matchId","game","seat","epoch","seq","serverNowMs","connectionId","view"],
            "commandFields":["version","roomId","matchId","commandId","epoch","turnOrTick","type","payload"],
            "counterEncoding":"unsigned decimal string","turnOrTick":profile.counter,
            "receiptFields":["version","type","commandId","accepted","epoch","seq"],
            "rejectionField":"error","authority":"server",
            "maxViewBytes":crate::wire::VIEW_LIMIT,
            "directionInput":if profile.kind==Kind::Dribble {
                json!({"method":"GameRoom.setDirection","stop":[0,0],"scope":"connection",
                    "advertisedBy":"inputWindow","receipts":crate::wire::INPUT_WINDOW,"expired":"STALE_INPUT"})
            }else{Value::Null}
        },
        "egret":{
            "fleet":{"optional":true,"diagnostic":"wing_egs_inspect","parameter":"includeCapacity","readOnly":true},
            "services":{
                "optional":true,
                "client":"createGameCloud","nativeClient":"createNativeGameCloud",
                "declarations":"client/cloud.d.mts",
                "session":["login","claimLogin","getRoomGrant","logout","dispose"],
                "rooms":["createRoom","matchRoom","joinRoomByCode","watchRoom","cancelMatch","getRoomDetails","getRoomResult"],
                "saves":["readSave","writeSave","deleteSave"],
                "devices":["linkDevice","claimDevice","listDevices","revokeDevice"],
                "party":crate::services::PARTY,"social":crate::services::SOCIAL,
                "competition":crate::services::COMPETITION,
                "live":["watchSocial"],"requiresDatabase":["saves","devices","social","competition","live"],
                "authProviders":{"github":{"endpoints":["/lobby/github/start","/lobby/github/callback","/lobby/github/finish"],"claim":"claimLogin","optional":true}},
                "sharedLobby":{"optional":true,"requires":"PostgreSQL","setting":"EGS_LOBBY_SHARED"},
                "partySize":{"minimum":2,"maximum":8,"requires":"multiplayerBuzzer"},
                "serverOnly":{"identity":["issueLogin"],"competition":crate::services::COMPETITION_ADMIN}
            },
            "client":"createGameClient","join":"GameClient.joinRoom","snapshot":"GameRoom.snapshot.view",
            "scene":"joinGameRoom","nativeTransport":"createNativeGameTransport","wing":"wing_egs_check",
            "events":["RoomEvent.CHANGE","RoomEvent.STATE_CHANGE","RoomEvent.RECEIPT","RoomEvent.ERROR"],
            "eventData":"event.payload","command":"GameRoom.sendCommand","retry":"GameRoom.retryCommand",
            "rules":if profile.kind==Kind::Quest{json!(["evaluateQuest"])}else{json!(["GameRules.step","GameRules.view"])},
            "conventions":["Read the first snapshot on join.","Render only the seat view.",
                "Send only actions in the current view.","Retry the original command ID after an ambiguous receipt.",
                "Dispose the room and client when the scene closes."]
        }
    });
    if let Some(action) = &settings.turn_action_v1 {
        report["turnActionV1"] = json!(action);
        let actions = &mut report["publicContract"]["actions"];
        actions.as_object_mut().unwrap().remove("choose");
        actions[&action.name] = json!({
            "seat":"turn","maxLag":0,"choicesFrom":"view.choices[].choice",
            "payload":{(action.field.as_str()):{"type":"integer","minimum":action.minimum,"maximum":action.maximum}}
        });
    }
    settings.attach_budget(&mut report)?;
    Ok(report)
}

// In a round starting on a host tick, try the first eligible buzz and the last
// possible answer. Skip idle ticks and let the rules determine the answer delay.
async fn bot_can_answer(
    worker: &mut Worker,
    settings: &Settings,
    frame: &Frame,
    delay: u64,
    deadline: u64,
) -> Result<bool> {
    let first = delay.max(1).div_ceil(BUZZER.tick_ms) * BUZZER.tick_ms;
    let last = (deadline - 1) / BUZZER.tick_ms * BUZZER.tick_ms;
    if first >= last {
        return Ok(false);
    }
    let tick = Input::new("system", "tick", json!({}));
    let buzz = worker
        .step(settings, Some(frame), &tick, 5, first)
        .await?
        .map_err(|_| anyhow!("Bot did not buzz"))?;
    let seat = buzz.views["spectator"]["holder"]
        .as_str()
        .filter(|seat| {
            frame.views["spectator"]["bots"]
                .as_array()
                .is_some_and(|bots| bots.iter().any(|bot| bot == *seat))
        })
        .context("Bot did not take the question")?;
    match worker.step(settings, Some(&buzz), &tick, 6, last).await? {
        Ok(scored) => {
            ensure!(scored.views["spectator"]["scores"][seat] == 1, "Bot score");
            Ok(true)
        }
        Err(code) if code == "IDLE" => Ok(false),
        Err(_) => Err(anyhow!("Bot answer refused")),
    }
}

// Exercise the changed game through its public seat views, independently of the
// two complete matches. A correct-answer simulation alone never tests a lock.
async fn probe_quiz(rules: &Rules, settings: &Settings, effective: &Value) -> Result<bool> {
    let mut worker = rules.spawn()?;
    let mut frame = None;
    let delay = effective["botDelayMs"].as_u64().unwrap();
    let deadline = effective["questionMs"].as_u64().unwrap();
    let locked = effective["lockOnWrong"] == true;
    let mut wrong = 0;
    let mut can_answer = false;
    for (i, (seat, kind, now)) in [
        ("system", "init", 0),
        ("p1", "start", 0),
        ("p1", "buzz", 0),
        ("p1", "answer", 0),
        ("system", "tick", delay),
        ("system", "tick", deadline),
    ]
    .into_iter()
    .enumerate()
    {
        let payload = if kind == "answer" {
            json!({"choice":wrong})
        } else {
            json!({})
        };
        let input = Input::new(seat, kind, payload);
        let dynamic = settings.layout()?.is_some();
        let seq = i as u64 + 1 + u64::from(dynamic && i > 0);
        let mut next = worker
            .step(settings, frame.as_ref(), &input, seq, now)
            .await?
            .map_err(|_| anyhow!("Probe action refused"))?;
        if dynamic && kind == "init" {
            // Exercise delegated control even for a full-human launch profile.
            let control = Input::new("system", "control", json!({"seat":"p2","bot":true}));
            next = worker
                .step(settings, Some(&next), &control, 2, 0)
                .await?
                .map_err(|_| anyhow!("Control refused"))?;
        }
        let player = &next.views["p1"];
        let audience = &next.views["spectator"];
        ensure!(
            audience["actions"] == json!([]) && audience.get("lastChoice").is_none(),
            "Observer projection"
        );
        match kind {
            "start" => {
                ensure!(
                    player["targetScore"] == effective["targetScore"]
                        && player["deadlineMs"] == deadline,
                    "Quiz parameters"
                );
                wrong = (replay::solve(player).context("Quiz choices")? + 1) % 4;
            }
            "answer" => {
                let actions = if locked { json!([]) } else { json!(["buzz"]) };
                ensure!(
                    player["actions"] == actions
                        && player["lastChoice"] == wrong
                        && player["holder"].is_null(),
                    "Wrong-answer behavior"
                );
                can_answer = bot_can_answer(&mut worker, settings, &next, delay, deadline).await?;
                if delay > 0 {
                    let tick = Input::new("system", "tick", json!({}));
                    let early = worker
                        .step(settings, Some(&next), &tick, 5, delay - 1)
                        .await?;
                    ensure!(
                        matches!(early,Err(code) if code=="IDLE"),
                        "Early bot action"
                    );
                }
            }
            "tick" if now == delay => {
                ensure!(
                    audience["holder"].as_str().is_some_and(|seat| if dynamic {
                        seat == "p2"
                    } else {
                        BUZZER.bots.contains(&seat)
                    }),
                    "Bot fallback"
                );
            }
            "tick" => ensure!(
                audience["round"] == 2 && audience["holder"].is_null(),
                "Question timeout"
            ),
            _ => {}
        }
        frame = Some(next);
    }
    Ok(can_answer)
}

// Exercise a legal path and rejected alternatives independently of the
// two simulations. A rule edit may emit a winner while ignoring the patch.
async fn probe_firefly(rules: &Rules, settings: &Settings, effective: &Value) -> Result<()> {
    let mut worker = rules.spawn()?;
    let length = effective["length"].as_u64().unwrap();
    let max = effective["maxStep"].as_u64().unwrap();
    let no_repeat = effective["noRepeat"] == true;
    let mut frame = None;
    for (seq, seat, kind) in [(1, "system", "init"), (2, "p1", "start")] {
        let input = Input::new(seat, kind, json!({}));
        frame = Some(
            worker
                .step(settings, frame.as_ref(), &input, seq, 0)
                .await?
                .map_err(|_| anyhow!("Could not start firefly"))?,
        );
    }
    let mut frame = frame.unwrap();
    let (mut lit, mut last) = (0, 0);
    for round in 1..=length {
        let (seat, other) = if round % 2 == 1 {
            ("p1", "p2")
        } else {
            ("p2", "p1")
        };
        let view = &frame.views[seat];
        let remaining = length - lit;
        let expected: Vec<u64> = (1..=max.min(remaining))
            .filter(|&n| !no_repeat || remaining == 1 || n != last)
            .collect();
        ensure!(
            view["turn"] == seat
                && view["round"] == round
                && view["lit"] == lit
                && view["actions"] == json!(["light"])
                && view["choices"] == json!(expected)
                && frame.views[other]["choices"] == json!([])
                && frame.views[other]["actions"] == json!([])
                && frame.views["spectator"]["choices"] == json!([]),
            "Firefly projection"
        );
        let seq = round + 2;
        if round == 1 || (round == 2 && no_repeat) {
            let (player, error) = if round == 1 {
                (other, "NOT_YOUR_TURN")
            } else {
                (seat, "REPEATED_COUNT")
            };
            let refused = Input::new(player, "light", json!({"count":1}));
            let result = worker
                .step(settings, Some(&frame), &refused, seq, round)
                .await?;
            ensure!(
                matches!(result,Err(code) if code == error),
                "Expected rejected count"
            );
        }
        last = expected[0];
        lit += last;
        let input = Input::new(seat, "light", json!({"count":last}));
        frame = worker
            .step(settings, Some(&frame), &input, seq, round)
            .await?
            .map_err(|_| anyhow!("Legal count rejected"))?;
        if lit == length {
            let winner = if effective["misere"] == true {
                other
            } else {
                seat
            };
            ensure!(
                frame.winner.as_deref() == Some(winner)
                    && frame.views["spectator"]["lit"] == length,
                "Firefly winner"
            );
            return Ok(());
        }
    }
    Err(anyhow!("Unfinished firefly match"))
}

pub async fn plan(root: &Path, rules: &Rules, settings: &Settings, patch: Value) -> Result<Value> {
    let kind = settings.profile()?.kind;
    let schema = parameters(kind);
    let allowed = schema.as_object().unwrap();
    ensure!(
        !allowed.is_empty() && template_manifest(root, rules, settings)?,
        "This rules package has no supported parameter changes"
    );
    let fields = patch
        .as_object()
        .context("Expected a flat parameter patch")?;
    ensure!(
        (1..=allowed.len()).contains(&fields.len())
            && fields
                .iter()
                .all(|(key, v)| allowed.contains_key(key) && (v.is_boolean() || v.is_u64()))
            && serde_json::to_vec(&patch)?.len() <= 1024,
        "Expected supported scalar parameters"
    );
    validate(&settings.config, &schema)?;
    let mut config = settings.config.clone();
    let mut diff = vec![];
    for key in allowed.keys() {
        if let Some(value) = fields.get(key)
            && config.get(key) != Some(value)
        {
            let op = if config.get(key).is_some() {
                "replace"
            } else {
                "add"
            };
            diff.push(json!({"op":op,"path":format!("/config/{key}"),"value":value}));
            config[key] = value.clone();
        }
    }
    ensure!(!diff.is_empty(), "No parameter changes");
    let effective = validate(&config, &schema)?;
    let proposed = Settings::new(&settings.game, settings.seed, config, rules)?;
    let check_error = |_| anyhow!("Proposed game failed a rule assertion");
    let mut warnings = vec![];
    match kind {
        Kind::Buzzer => {
            if !probe_quiz(rules, &proposed, &effective)
                .await
                .map_err(check_error)?
            {
                warnings.push("BOT_ANSWER_WINDOW_TOO_SHORT");
            }
        }
        Kind::Firefly => probe_firefly(rules, &proposed, &effective)
            .await
            .map_err(check_error)?,
        Kind::Quest => {}
        Kind::Dribble => unreachable!("No editable parameters"),
    }
    let check = replay::simulate(rules, &proposed, 2, None)
        .await
        .map_err(|_| anyhow!("Proposed game failed simulation"))?;
    if kind == Kind::Buzzer {
        let steps = 4 + 4 * effective["targetScore"].as_u64().unwrap();
        let wins = if proposed.layout()?.is_some_and(|r| r.team_count == 2) {
            json!({"teamA":1,"teamB":1})
        } else {
            json!({"p1":1,"p2":1})
        };
        ensure!(
            check["wins"] == wins && check["steps"] == steps,
            "Proposed game failed the two-player scoring check"
        );
    }
    let mut report = json!({
        "version":1,"game":settings.game,"rulesHash":rules.hash,"sourceId":settings.id(),
        "before":{"version":1,"game":settings.game,"config":settings.config},
        "after":{"version":1,"game":settings.game,"config":proposed.config},
        "diff":diff,"writes":[],"warnings":warnings,
        "check":{"games":2,"steps":check["steps"],"wins":check["wins"],"assertions":assertions(kind)}
    });
    proposed.attach_budget(&mut report)?;
    Ok(report)
}
