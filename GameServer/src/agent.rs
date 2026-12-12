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

const QUIZ_FIELDS: [&str; 4] = ["botDelayMs", "lockOnWrong", "questionMs", "targetScore"];
const QUIZ_CHECKS: [&str; 6] = [
    "spectatorReadOnly",
    "targetScore",
    "wrongAnswer",
    "botDelay",
    "questionTimeout",
    "twoWinners",
];

fn parameters() -> Value {
    json!({
        "targetScore":{"type":"integer","minimum":1,"maximum":100,"default":5},
        "questionMs":{"type":"integer","minimum":100,"maximum":120000,"default":10000},
        "botDelayMs":{"type":"integer","minimum":0,"maximum":119999,"lessThan":"questionMs",
            "defaultFormula":"floor(questionMs * 0.4)"},
        "lockOnWrong":{"type":"boolean","default":false}
    })
}

fn validate(config: &Value) -> Result<Value> {
    let fields = config.as_object().context("Expected quiz parameters")?;
    let schema = parameters();
    for (key, value) in fields {
        let rule = schema.get(key).context("Unsupported quiz parameter")?;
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
    for key in ["targetScore", "questionMs", "lockOnWrong"] {
        if !fields.contains_key(key) {
            effective[key] = schema[key]["default"].clone();
        }
    }
    let duration = effective["questionMs"].as_u64().unwrap();
    let delay = config["botDelayMs"].as_u64().unwrap_or(duration * 2 / 5);
    ensure!(delay < duration, "botDelayMs must be lower than questionMs");
    effective["botDelayMs"] = delay.into();
    Ok(effective)
}

fn public_contract(profile: &Profile) -> Value {
    let mut contract = json!({
        "players":["p1","p2"], "spectator":"spectator", "bots":[],
        "phases":["waiting","playing","finished"],
        "actions":{"start":{"seat":"p1","requires":["p1","p2"],"payload":{}}},
        "commonView":["game","phase","seat","actions","nowMs","bots","winner"],
        "playerOnly":[]
    });
    contract["bots"] = json!(profile.bots);
    contract["tickMs"] = profile.tick_ms.into();
    if profile.kind == Kind::Buzzer {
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
    } else {
        let axis = json!({"type":"integer","minimum":-1,"maximum":1});
        contract["actions"]["move"] = json!({"payload":{"x":axis,"y":axis}});
        contract["gameView"] = json!(["tick", "ball", "goal", "radius"]);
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
    Ok(game.as_object().is_some_and(|fields| fields.len() == 3))
}

pub fn inspect(root: &Path, rules: &Rules, settings: &Settings) -> Result<Value> {
    let template = template_manifest(root, rules, settings)?;
    let profile = settings.profile()?;
    let quiz = profile.kind == Kind::Buzzer;
    let mut config = json!({});
    let mut schema = json!({});
    if quiz {
        schema = parameters();
        // Omit extensions, private question banks and other author data entirely.
        for key in QUIZ_FIELDS {
            if let Some(value) = settings.config.get(key) {
                config[key] = value.clone();
            }
        }
    }
    let effective = if quiz { validate(&config)? } else { json!({}) };
    let source_id = settings.id();
    let can_plan = template && quiz && settings.config == config;
    let can_fork = can_plan && !root.join("manifest.json").exists();
    let mut commands = json!({
        "inspect":["egs","inspect"],"test":["egs","test","--games","2"],
        "play":["egs","dev","--port","0"],"build":["egs","build","--output","<new-directory>"],
        "replay":["egs","replay","<recording>"]
    });
    if can_plan {
        let example = json!({"lockOnWrong": effective["lockOnWrong"] == false}).to_string();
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
    let assertions = if quiz {
        json!(QUIZ_CHECKS)
    } else {
        json!(["spectatorReadOnly", "fixedStep50Ms", "teamFinish"])
    };
    Ok(json!({
        "version":1,"egsVersion":env!("CARGO_PKG_VERSION"),"game":settings.game,
        "rulesHash":rules.hash,"sourceId":source_id,"config":config,"effectiveConfig":effective,
        "capabilities":{"offline":true,"modelHttp":cfg!(feature = "model-http"),"plan":can_plan,"fork":can_fork,"replay":true,"spectator":true},
        "editableFiles":if can_fork {vec!["game.json"]} else {vec![]},
        "parameters":schema,"assertions":assertions,"commands":commands,"commandCwd":"projectRoot",
        "publicContract":public_contract(profile),
        "protocol":{
            "version":1,"transport":"WebSocket","endpoint":"/v1/socket",
            "viewFields":["version","type","roomId","matchId","game","seat","epoch","seq","serverNowMs","connectionId","view"],
            "commandFields":["version","roomId","matchId","commandId","epoch","turnOrTick","type","payload"],
            "counterEncoding":"unsigned decimal string","turnOrTick":profile.counter,
            "receiptFields":["version","type","commandId","accepted","epoch","seq"],
            "rejectionField":"error","authority":"server"
        },
        "egret":{
            "client":"createGameClient","join":"GameClient.joinRoom","snapshot":"GameRoom.snapshot.view",
            "scene":"joinGameRoom","nativeTransport":"createNativeGameTransport","wing":"wing_egs_check",
            "events":["RoomEvent.CHANGE","RoomEvent.STATE_CHANGE","RoomEvent.RECEIPT","RoomEvent.ERROR"],
            "eventData":"event.payload","command":"GameRoom.sendCommand","retry":"GameRoom.retryCommand",
            "rules":["GameRules.step","GameRules.view"],
            "conventions":["Read the first snapshot on join.","Render only the seat view.",
                "Send only actions in the current view.","Retry the original command ID after an ambiguous receipt.",
                "Dispose the room and client when the scene closes."]
        }
    }))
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
        .filter(|seat| BUZZER.bots.contains(seat))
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
async fn probe(rules: &Rules, settings: &Settings, effective: &Value) -> Result<bool> {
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
        let next = worker
            .step(settings, frame.as_ref(), &input, i as u64 + 1, now)
            .await?
            .map_err(|_| anyhow!("Probe action refused"))?;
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
                    audience["holder"]
                        .as_str()
                        .is_some_and(|seat| BUZZER.bots.contains(&seat)),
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

pub async fn plan(root: &Path, rules: &Rules, settings: &Settings, patch: Value) -> Result<Value> {
    ensure!(
        settings.profile()?.kind == Kind::Buzzer && template_manifest(root, rules, settings)?,
        "This rules package has no supported quiz parameter changes"
    );
    let fields = patch
        .as_object()
        .context("Expected a flat parameter patch")?;
    ensure!(
        (1..=QUIZ_FIELDS.len()).contains(&fields.len())
            && fields
                .iter()
                .all(|(key, v)| QUIZ_FIELDS.contains(&key.as_str())
                    && (v.is_boolean() || v.is_u64()))
            && serde_json::to_vec(&patch)?.len() <= 1024,
        "Expected 1 to 4 supported scalar parameters"
    );
    validate(&settings.config)?;
    let mut config = settings.config.clone();
    let mut diff = vec![];
    for key in QUIZ_FIELDS {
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
    let effective = validate(&config)?;
    let proposed = Settings::new(&settings.game, settings.seed, config, rules)?;
    let can_answer = probe(rules, &proposed, &effective)
        .await
        .map_err(|_| anyhow!("Proposed game failed a rule assertion"))?;
    let warnings = if can_answer {
        vec![]
    } else {
        vec!["BOT_ANSWER_WINDOW_TOO_SHORT"]
    };
    let check = replay::simulate(rules, &proposed, 2, None)
        .await
        .map_err(|_| anyhow!("Proposed game failed simulation"))?;
    let steps = 4 + 4 * effective["targetScore"].as_u64().unwrap();
    ensure!(
        check["wins"] == json!({"p1":1,"p2":1}) && check["steps"] == steps,
        "Proposed game failed the two-player scoring check"
    );
    Ok(json!({
        "version":1,"game":settings.game,"rulesHash":rules.hash,"sourceId":settings.id(),
        "before":{"version":1,"game":settings.game,"config":settings.config},
        "after":{"version":1,"game":settings.game,"config":proposed.config},
        "diff":diff,"writes":[],"warnings":warnings,
        "check":{"games":2,"steps":check["steps"],"wins":check["wins"],"assertions":QUIZ_CHECKS}
    }))
}
