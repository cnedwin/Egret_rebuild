// SPDX-License-Identifier: Apache-2.0
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdout, Command},
    time::timeout,
};

pub const LIMIT: usize = 256 * 1024;

pub fn digest(bytes: impl AsRef<[u8]>) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

// Read each source exactly once. A replay must never pick up a later edit mid-match.
pub struct Rules {
    dir: tempfile::TempDir,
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
            dir,
            hash: digest(serde_json::to_vec(&hashes)?),
            paths: hashes.into_iter().map(|(p, _)| p).collect(),
        })
    }
    pub fn directory(&self) -> &Path {
        self.dir.path()
    }
    pub fn spawn(&self) -> Result<Worker> {
        let mut command = Command::new("node");
        command.env_clear();
        for key in ["PATH", "SystemRoot", "WINDIR"] {
            if let Some(value) = std::env::var_os(key) {
                command.env(key, value);
            }
        }
        let mut child = command
            .current_dir(self.dir.path())
            .args([
                "--permission",
                "--max-old-space-size=64",
                "--disallow-code-generation-from-strings",
            ])
            .arg(format!(
                "--allow-fs-read={}",
                self.dir.path().canonicalize()?.display()
            ))
            .arg("worker.mjs")
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .context("Node.js 26.7.0 is required for TypeScript rules")?;
        let output = BufReader::new(child.stdout.take().unwrap());
        Ok(Worker { child, output })
    }
}

pub struct Worker {
    child: Child,
    output: BufReader<ChildStdout>,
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
}
impl Settings {
    pub fn new(game: &str, seed: u32, config: Value, rules: &Rules) -> Result<Self> {
        ensure!(
            crate::games::find(game).is_some() && config.is_object(),
            "Invalid game/config"
        );
        crate::layout::Layout::parse(game, &config)?;
        Ok(Self {
            game: game.into(),
            seed,
            config,
            build_hash: rules.hash.clone(),
        })
    }
    pub fn profile(&self) -> Result<&'static crate::games::Profile> {
        crate::games::find(&self.game).context("Unknown game profile")
    }
    pub fn id(&self) -> String {
        digest(serde_json::to_vec(self).unwrap())
    }
}
impl Worker {
    async fn exchange(&mut self, request: Value) -> Result<Value> {
        let mut bytes = serde_json::to_vec(&request)?;
        ensure!(bytes.len() <= LIMIT, "Request limit");
        bytes.push(b'\n');
        self.child
            .stdin
            .as_mut()
            .context("Worker closed")?
            .write_all(&bytes)
            .await?;
        bytes.clear();
        (&mut self.output)
            .take(LIMIT as u64)
            .read_until(b'\n', &mut bytes)
            .await?;
        ensure!(
            bytes.last() == Some(&b'\n'),
            "Rules closed or exceeded output limit"
        );
        Ok(serde_json::from_slice(&bytes)?)
    }
    pub async fn step(
        &mut self,
        settings: &Settings,
        last: Option<&Frame>,
        input: &Input,
        seq: u64,
        now: u64,
    ) -> Result<Result<Frame, String>> {
        let request = json!({"game":settings.game,"input":input,"state":last.map(|v|&v.state),
            "ctx":{"seed":settings.seed,"config":settings.config,"nowMs":now,"seq":seq.to_string()}});
        let result = timeout(Duration::from_secs(2), self.exchange(request))
            .await
            .context("Rule deadline")??;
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
        for seat in crate::layout::projections(layout) {
            let view = &frame.views[seat];
            ensure!(
                view["seat"] == seat && view["game"] == settings.game && view["actions"].is_array(),
                "Invalid seat view"
            );
            ensure!(
                (view["phase"] == "finished") == frame.winner.is_some(),
                "Invalid final state"
            );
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
