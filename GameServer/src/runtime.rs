// SPDX-License-Identifier: Apache-2.0
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{path::Path, sync::Arc, time::Duration};
use tokio::time::timeout;

mod pool;
pub use pool::Worker;

/// The rules threw while evaluating an input. Only a player command turns
/// this into a refusal; every other input still fails closed.
#[derive(Debug)]
pub struct RulesFault;
impl std::fmt::Display for RulesFault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Rules threw an exception")
    }
}
impl std::error::Error for RulesFault {}

fn faulted(result: &Value) -> bool {
    *result == json!({"fault": true})
}

pub const LIMIT: usize = 256 * 1024;

pub fn digest(bytes: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

// Read each source exactly once. A replay must never pick up a later edit mid-match.
pub struct Rules {
    dir: Arc<tempfile::TempDir>,
    pool: Option<Arc<pool::Pool>>,
    load: Arc<pool::Meter>,
    pub hash: String,
    pub paths: Vec<String>,
}
impl Rules {
    pub fn load(root: &Path) -> Result<Self> {
        fn collect(
            root: &Path,
            relative: &Path,
            files: &mut Vec<std::path::PathBuf>,
        ) -> Result<()> {
            for item in std::fs::read_dir(root.join(relative))? {
                let item = item?;
                let file_name = item.file_name();
                ensure!(
                    !file_name.to_string_lossy().contains('\\'),
                    "Ambiguous rule path"
                );
                let rel = relative.join(&file_name);
                let kind = item.file_type()?;
                ensure!(!kind.is_symlink(), "Symlink in rules");
                if kind.is_dir() && item.file_name() != "tests" {
                    collect(root, &rel, files)?;
                }
                if kind.is_file() && rel.extension().is_some_and(|x| x == "ts") {
                    files.push(rel);
                }
            }
            Ok(())
        }
        let dir = tempfile::tempdir()?;
        let mut files = vec!["worker.mjs".into()];
        ensure!(!root.join("rules").is_symlink(), "Rules root is a link");
        collect(root, Path::new("rules"), &mut files)?;
        ensure!(
            files.contains(&"rules/index.ts".into()),
            "Missing rules/index.ts"
        );
        files.sort();
        let mut hashes = Vec::new();
        for path in files {
            ensure!(!root.join(&path).is_symlink(), "Symlink in project");
            let bytes = std::fs::read(root.join(&path))?;
            let target = dir.path().join(&path);
            std::fs::create_dir_all(target.parent().unwrap())?;
            std::fs::write(&target, &bytes)?;
            hashes.push((
                path.to_str().context("Path encoding")?.replace('\\', "/"),
                digest(bytes),
            ));
        }
        Ok(Self {
            dir: Arc::new(dir),
            pool: None,
            load: Arc::default(),
            hash: digest(serde_json::to_vec(&hashes)?),
            paths: hashes.into_iter().map(|(p, _)| p).collect(),
        })
    }
    pub fn directory(&self) -> &Path {
        self.dir.path()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Input {
    pub seat: String,
    pub r#type: String,
    pub payload: Value,
}
impl Input {
    pub fn new(seat: &str, kind: &str, payload: Value) -> Self {
        Self {
            seat: seat.into(),
            r#type: kind.into(),
            payload,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Frame {
    pub state: Value,
    pub views: Value,
    pub events: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub winner: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub game: String,
    pub seed: u32,
    pub config: Value,
    pub build_hash: String,
    // Serialized into the room identity and the replay header. Older hosts
    // cannot adopt a match whose implicit limit they would interpret as 12.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quest_turns_v1: Option<u64>,
    // Keep versioned command authority in the room digest and replay, never in a client projection.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turn_action_v1: Option<crate::games::TurnAction>,
}
impl Settings {
    pub fn new(game: &str, seed: u32, config: Value, rules: &Rules) -> Result<Self> {
        ensure!(
            crate::games::find(game).is_some() && config.is_object(),
            "Invalid game/config"
        );
        crate::layout::Layout::parse(game, &config)?;
        let mut settings = Self {
            turn_action_v1: crate::games::TurnAction::read(game, &config)?,
            game: game.into(),
            seed,
            config,
            build_hash: rules.hash.clone(),
            quest_turns_v1: None,
        };
        settings.quest_turns_v1 = settings.resolved_quest_budget()?;
        Ok(settings)
    }
    pub fn profile(&self) -> Result<&'static crate::games::Profile> {
        crate::games::find(&self.game).context("Unknown game profile")
    }
    pub fn id(&self) -> String {
        digest(serde_json::to_vec(self).unwrap())
    }
}
impl Worker {
    pub async fn step(
        &mut self,
        settings: &Settings,
        last: Option<&Frame>,
        input: &Input,
        seq: u64,
        now: u64,
    ) -> Result<Result<Frame, String>> {
        if let Some(action) = &settings.turn_action_v1
            && let Some(reason) = action.refusal(input, last)
        {
            return Ok(Err(reason.into()));
        }
        let mut request = json!({"game":settings.game,"input":input,"state":last.map(|v|&v.state),
            "ctx":{"seed":settings.seed,"config":settings.config,"nowMs":now,"seq":seq.to_string()}});
        if let Some(limit) = settings.quest_turns_v1 {
            request["ctx"]["config"]["turnLimit"] = limit.into();
        }
        // Bound queueing plus execution below a four-second ownership lease.
        let result = timeout(Duration::from_secs(3), self.exchange(request))
            .await
            .context("Rule deadline")??;
        if faulted(&result) {
            return Err(RulesFault.into());
        }
        if let Some(error) = result["error"].as_str() {
            ensure!(
                error.len() <= 64 && error.bytes().all(|b| b.is_ascii_uppercase() || b == b'_'),
                "Invalid rule rejection"
            );
            return Ok(Err(error.into()));
        }
        let frame: Frame = serde_json::from_value(result)?;
        ensure!(
            frame.events.is_array() && frame.state.is_object(),
            "Invalid transition"
        );
        let layout = settings.layout()?;
        ensure!(
            frame
                .views
                .as_object()
                .is_some_and(|v| v.len() == crate::layout::projections(layout).count()),
            "Invalid recipients"
        );
        let board = &frame.views["spectator"];
        if settings.turn_action_v1.is_some() && board["phase"] == "playing" {
            ensure!(
                board["turn"]
                    .as_str()
                    .is_some_and(|id| layout.is_some_and(|l| l.players().contains(&id))),
                "Turn must belong to an active player seat"
            );
        }
        for seat in crate::layout::projections(layout) {
            let view = &frame.views[seat];
            if let Some(action) = &settings.turn_action_v1 {
                action.check_view(seat, view, board)?;
            }
            ensure!(
                view["seat"] == seat && view["game"] == settings.game && view["actions"].is_array(),
                "Invalid seat view"
            );
            ensure!(
                (view["phase"] == "finished") == frame.winner.is_some(),
                "Invalid final state"
            );
            if !crate::wire::View::projection(&settings.game, seat, view).fits()? {
                return Ok(Err("VIEW_TOO_LARGE".into()));
            }
        }
        ensure!(
            frame.views["spectator"]["actions"] == json!([]),
            "Writable spectator"
        );
        if let Some(layout) = layout
            && let Some(winner) = frame.winner.as_deref()
        {
            ensure!(
                if layout.team_count == 2 {
                    matches!(winner, "teamA" | "teamB")
                } else {
                    layout.players().contains(&winner)
                },
                "Winner outside room"
            );
        }
        Ok(Ok(frame))
    }
}
