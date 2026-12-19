// SPDX-License-Identifier: Apache-2.0
use crate::{games::Kind, runtime::*};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs::File,
    io::{BufRead, BufReader, Write},
    path::Path,
};

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Record {
    pub seq: String,
    pub now_ms: u64,
    pub input: Input,
    pub hash: String,
    pub views: Value,
    pub events_hash: String,
}
impl Record {
    pub fn new(seq: u64, now_ms: u64, input: Input, frame: &Frame) -> Self {
        let views = frame
            .views
            .as_object()
            .expect("validated frame")
            .keys()
            .map(|id| {
                (
                    id.to_string(),
                    json!(digest(serde_json::to_vec(&frame.views[id]).unwrap())),
                )
            })
            .collect();
        Self {
            seq: seq.to_string(),
            now_ms,
            input,
            events_hash: digest(serde_json::to_vec(&frame.events).unwrap()),
            hash: digest(serde_json::to_vec(frame).unwrap()),
            views,
        }
    }
}
pub struct Trace(File);
impl Trace {
    pub fn create(path: &Path, settings: &Settings) -> Result<Self> {
        let mut options = File::options();
        options.create_new(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(path)?;
        writeln!(file, "{}", json!({"version":1,"settings":settings}))?;
        Ok(Self(file))
    }
    pub fn push(&mut self, r: &Record) -> Result<()> {
        writeln!(self.0, "{}", serde_json::to_string(r)?)?;
        Ok(())
    }
}

pub async fn replay(path: &Path, rules: &Rules, comparison: Option<Settings>) -> Result<Value> {
    let file = File::open(path)?;
    ensure!(
        file.metadata()?.len() <= 64 * 1024 * 1024,
        "Recording too large"
    );
    let mut rows = BufReader::new(file).lines();
    let header: Value = serde_json::from_str(&rows.next().context("No header")??)?;
    ensure!(header["version"] == 1, "Unknown recording version");
    let settings: Settings = serde_json::from_value(header["settings"].clone())?;
    ensure!(
        settings.quest_turns_v1 == settings.resolved_quest_budget()?,
        "Recording has an inconsistent Quest turn budget"
    );
    ensure!(
        settings.turn_action_v1
            == crate::games::TurnAction::read(&settings.game, &settings.config)?,
        "Recording has an inconsistent turn action"
    );
    let comparing = comparison.is_some();
    let settings = match comparison {
        Some(mut current) => {
            current.seed = settings.seed;
            current
        }
        None => {
            ensure!(
                rules.hash == settings.build_hash,
                "Recording requires a different rules package"
            );
            settings
        }
    };
    let layout = settings.layout()?;
    let mut worker = rules.spawn()?;
    let mut last: Option<Frame> = None;
    let (mut steps, mut now) = (0, 0);
    for line in rows {
        steps += 1;
        let row: Record = serde_json::from_str(&line?)
            .with_context(|| format!("Bad record at sequence {steps}"))?;
        ensure!(
            row.seq == steps.to_string() && row.now_ms >= now,
            "Invalid order at sequence {steps}"
        );
        now = row.now_ms;
        let next = worker
            .step(&settings, last.as_ref(), &row.input, steps, now)
            .await?
            .map_err(|code| anyhow::anyhow!("Rejected at sequence {steps}: {code}"))?;
        let actual = Record::new(steps, now, row.input.clone(), &next);
        for seat in crate::layout::projections(layout) {
            ensure!(
                row.views[seat] == actual.views[seat],
                "View differs at sequence {steps} for {seat}"
            );
        }
        ensure!(
            row.views == actual.views,
            "View differs at sequence {steps}"
        );
        ensure!(
            row.events_hash == actual.events_hash,
            "Ruling differs at sequence {steps}"
        );
        ensure!(
            comparing || row == actual,
            "State differs at sequence {steps}"
        );
        last = Some(next);
    }
    let result = last.context("Empty recording")?;
    Ok(json!({"steps":steps,"winner":result.winner,"hash":digest(serde_json::to_vec(&result)?)}))
}

// Resolve from the player's visible question, without reading the private answer key.
pub fn solve(view: &Value) -> Option<usize> {
    let (left, right) = view["question"]
        .as_str()?
        .strip_suffix(" = ?")?
        .split_once(" + ")?;
    let sum = left.parse::<u64>().ok()?.checked_add(right.parse().ok()?)?;
    view["choices"].as_array()?.iter().position(|v| *v == sum)
}
// Alternate which player takes the largest offered count across matches.
// Only the current seat knows its choices. Never inspect the private state.
fn light(frame: &Frame, greedy: &str) -> Result<Input> {
    let seat = frame.views["spectator"]["turn"]
        .as_str()
        .filter(|seat| matches!(*seat, "p1" | "p2"))
        .context("Expected an active turn")?;
    let view = &frame.views[seat];
    ensure!(view["actions"] == json!(["light"]), "Expected light");
    let choices = view["choices"].as_array().context("Expected counts")?;
    ensure!(
        (1..=4).contains(&choices.len())
            && choices.iter().all(|v| matches!(v.as_u64(), Some(1..=4))),
        "Invalid light choices"
    );
    let counts = choices.iter().filter_map(Value::as_u64);
    let count = if seat == greedy {
        counts.max()
    } else {
        counts.min()
    };
    Ok(Input::new(seat, "light", json!({"count":count})))
}

pub async fn simulate(
    rules: &Rules,
    settings: &Settings,
    games: u32,
    path: Option<&Path>,
) -> Result<Value> {
    ensure!(
        (1..=100000).contains(&games) && (path.is_none() || games == 1),
        "Record exactly one game"
    );
    let profile = settings.profile()?;
    let (simulation_ms, limit) = match profile.kind {
        Kind::Buzzer => (10, 2000),
        Kind::Quest => (profile.tick_ms, 2 + settings.quest_turns()?),
        Kind::Dribble => (profile.tick_ms, 2000),
        // Two setup inputs, then at most one move per unlit cell.
        Kind::Firefly => (profile.tick_ms, 2 + 48),
    };
    let mut log = path.map(|p| Trace::create(p, settings)).transpose()?;
    let mut worker = rules.spawn()?;
    let mut steps = 0;
    let mut wins = json!({});
    for n in 0..games {
        let mut settings = settings.clone();
        settings.seed = settings.seed.wrapping_add(n);
        let mut last: Option<Frame> = None;
        let player = if n % 2 == 0 { "p1" } else { "p2" };
        for seq in 1..=limit {
            let now = (seq - 1) * simulation_ms;
            let input = match last.as_ref() {
                None => Input::new("system", "init", json!({})),
                Some(_) if seq == 2 => Input::new("p1", "start", json!({})),
                Some(frame) if profile.kind == Kind::Quest => {
                    let seat = frame.views["spectator"]["turn"]
                        .as_str()
                        .context("Missing turn")?;
                    for (id, view) in frame.views.as_object().unwrap() {
                        if id != seat {
                            ensure!(
                                view["choices"] == json!([]) && view["actions"] == json!([]),
                                "Choices exposed outside turn"
                            );
                        }
                    }
                    ensure!(
                        frame.views["spectator"]["energy"].is_null(),
                        "Spectator cannot see energy"
                    );
                    let choices = frame.views[seat]["choices"]
                        .as_array()
                        .context("Missing choices")?;
                    let action = if n % 2 == 0 {
                        choices.first()
                    } else {
                        choices.last()
                    }
                    .context("Dead end")?;
                    if let Some(command) = &settings.turn_action_v1 {
                        command.input(seat, &action["choice"])
                    } else {
                        Input::new(seat, "choose", json!({"choice":action["choice"]}))
                    }
                }
                Some(frame) if profile.kind == Kind::Firefly => light(frame, player)?,
                Some(frame) if profile.kind == Kind::Dribble => {
                    let v = &frame.views[player];
                    if seq % 2 == 0 {
                        Input::new("system", "tick", json!({}))
                    } else {
                        let axis = |key: &str| {
                            (v["goal"][key].as_i64().unwrap_or_default()
                                - v["ball"][key].as_i64().unwrap_or_default())
                            .signum()
                        };
                        Input::new(player, "move", json!({"x":axis("x"),"y":axis("y")}))
                    }
                }
                Some(frame) => {
                    let view = &frame.views[player];
                    if view["holder"] == player {
                        Input::new(
                            player,
                            "answer",
                            json!({"choice":solve(view).context("Question shape")?}),
                        )
                    } else {
                        Input::new(player, "buzz", json!({}))
                    }
                }
            };
            let frame = worker
                .step(&settings, last.as_ref(), &input, seq, now)
                .await?
                .map_err(|code| anyhow::anyhow!("Game {n} step {seq}: {code}"))?;
            if let Some(trace) = log.as_mut() {
                trace.push(&Record::new(seq, now, input, &frame))?;
            }
            steps += 1;
            if let Some(winner) = &frame.winner {
                let count = wins[winner].as_u64().unwrap_or(0);
                wins[winner] = json!(count + 1);
                break;
            }
            ensure!(seq < limit, "Simulation step limit");
            last = Some(frame);
        }
    }
    Ok(json!({"games":games,"steps":steps,"seed":settings.seed,"wins":wins}))
}
