// SPDX-License-Identifier: Apache-2.0
//! Authoring projects and deployment packages have separate public and private roots.
use crate::{Game, replay, runtime::*};
use anyhow::{Context, Result, ensure};
use axum::body::Bytes;
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, path::Path};

const PUBLIC: [&str; 8] = [
    "play/index.html",
    "play/style.css",
    "play/main.mjs",
    "play/board.mjs",
    "client/index.mjs",
    "client/GameClient.mjs",
    "client/scene.mjs",
    "client/engine.mjs",
];
const NOTICES: [&str; 4] = [
    "LICENSE",
    "NOTICE",
    "third-party/robust-predicates-3.0.3.LICENSE",
    "third-party/jsonc-parser-3.3.1.LICENSE",
];

type Files = BTreeMap<String, Bytes>;
pub fn read(root: &Path, relative: &str) -> Result<Bytes> {
    let path = root.join(relative);
    ensure!(
        path.is_file() && path.canonicalize()? == path,
        "Invalid project path {relative}"
    );
    Ok(fs::read(&path)?.into())
}

pub fn assets(root: &Path) -> Result<Files> {
    let mut assets = Files::new();
    let source = if root.join("manifest.json").exists() {
        root.join("public")
    } else {
        root.to_owned()
    };
    for name in PUBLIC {
        let bytes =
            if name == "client/engine.mjs" && source == root && !root.join("LICENSE").exists() {
                read(
                    root.parent().context("Missing Wing")?,
                    "Wing/vendor/egret2d/egret2d.mjs",
                )?
            } else {
                read(&source, name)?
            };
        ensure!(
            !String::from_utf8_lossy(&bytes).contains("sourceMappingURL="),
            "Source map in {name}"
        );
        assets.insert(name.into(), bytes);
    }
    Ok(assets)
}

fn collect(root: &Path, rules: &Rules, authoring: bool) -> Result<Files> {
    let mut files = Files::new();
    for (name, bytes) in assets(root)? {
        let name = if authoring {
            name
        } else {
            format!("public/{name}")
        };
        files.insert(name, bytes);
    }
    let legal = if root.join("LICENSE").exists() {
        root
    } else {
        root.parent().context("Missing notices")?
    };
    for name in NOTICES {
        files.insert(name.into(), read(legal, name)?);
    }
    if authoring {
        // Supply the matching CLI guide from this build. Never import instructions from an input project.
        let guide = Bytes::from_static(include_bytes!("../authoring/AGENTS.md"));
        files.insert("AGENTS.md".into(), guide.clone());
        files.insert("CLAUDE.md".into(), guide);
        files.insert(
            "AGENTS.zh-CN.md".into(),
            Bytes::from_static(include_bytes!("../authoring/AGENTS.zh-CN.md")),
        );
        for name in [
            "client/index.d.mts",
            "client/scene.d.mts",
            "client/native.mjs",
            "client/native.d.mts",
            "rules/tests/rules.test.mjs",
        ] {
            files.insert(name.into(), read(root, name)?);
        }
    }
    for path in &rules.paths {
        files.insert(path.clone(), fs::read(rules.directory().join(path))?.into());
    }
    Ok(files)
}

fn manifest(files: &Files, rules: &Rules) -> Result<Value> {
    let hashes: BTreeMap<_, _> = files
        .iter()
        .map(|(name, bytes)| (name, digest(bytes)))
        .collect();
    let hash = digest(serde_json::to_vec(&hashes)?);
    Ok(
        json!({"version":1,"protocol":1,"egs":env!("CARGO_PKG_VERSION"),"node":"26.7.0",
        "rulesHash":rules.hash,"buildHash":hash,"files":hashes}),
    )
}

pub fn verify(root: &Path, rules: &Rules) -> Result<()> {
    if root.join("manifest.json").exists() {
        let saved: Value = serde_json::from_slice(&read(root, "manifest.json")?)?;
        let mut files = collect(root, rules, false)?;
        files.insert("game.json".into(), read(root, "game.json")?);
        ensure!(
            saved == manifest(&files, rules)?,
            "Deployment manifest mismatch"
        );
    }
    Ok(())
}

fn save(output: &Path, files: Files) -> Result<()> {
    // Reserve a new directory. Never overlay an existing project or follow an output link.
    fs::create_dir(output).context("Output must be a new directory with an existing parent")?;
    for (name, bytes) in files {
        let path = output.join(name);
        fs::create_dir_all(path.parent().unwrap())?;
        fs::write(path, bytes)?;
    }
    Ok(())
}

pub async fn create(
    root: &Path,
    rules: &Rules,
    dir: &Path,
    template: Option<String>,
    description: Option<String>,
) -> Result<Value> {
    let game = if let Some(text) = description {
        crate::model::generate(&text).await?
    } else {
        match template.as_deref().unwrap_or("buzzer") {
            "buzzer" => {
                json!({"version":1,"game":"buzzer","config":{"targetScore":5,"questionMs":10000,"botDelayMs":4000,"lockOnWrong":false}})
            }
            "dribble" => json!({"version":1,"game":"dribble","config":{}}),
            _ => anyhow::bail!("Unknown game template"),
        }
    };
    let settings = Settings::new(
        game["game"].as_str().context("No game")?,
        42,
        game["config"].clone(),
        rules,
    )?;
    let check = replay::simulate(rules, &settings, 1, None).await?;
    fork(root, rules, dir, &game)?;
    Ok(json!({"project":dir,"game":game["game"],"check":check}))
}

pub fn fork(root: &Path, rules: &Rules, dir: &Path, game: &Value) -> Result<()> {
    let mut files = collect(root, rules, true)?;
    files.insert(
        "game.json".into(),
        format!("{}\n", serde_json::to_string_pretty(game)?).into(),
    );
    save(dir, files)
}

pub async fn build(root: &Path, rules: &Rules, output: &Path) -> Result<Value> {
    // Validate and package one snapshot even if the editor saves during simulation.
    let game = read(root, "game.json")?;
    let settings = Game {
        game: None,
        seed: 42,
    }
    .settings_bytes(&game, rules)?;
    let check = replay::simulate(rules, &settings, 1, None).await?;
    let mut files = collect(root, rules, false)?;
    files.insert("game.json".into(), game);
    let plan = manifest(&files, rules)?;
    files.insert(
        "manifest.json".into(),
        format!("{}\n", serde_json::to_string_pretty(&plan)?).into(),
    );
    save(output, files)?;
    Ok(
        json!({"output":output,"game":settings.game,"buildHash":plan["buildHash"],"rulesHash":rules.hash,"check":check}),
    )
}

#[cfg(test)]
#[tokio::test]
async fn export_uses_the_exact_manifest_under_simulation() -> Result<()> {
    let template = Path::new(env!("CARGO_MANIFEST_DIR")).canonicalize()?;
    let rules = Rules::load(&template)?;
    let temp = tempfile::tempdir()?;
    let root = temp.path().canonicalize()?.join("copy");
    let output = root.with_file_name("package");
    let original = read(&template, "game.json")?;
    fork(
        &template,
        &rules,
        &root,
        &serde_json::from_slice(&original)?,
    )?;
    fs::write(root.join("game.json"), &original)?;

    let mut job = std::pin::pin!(build(&root, &rules, &output));
    // Save a new edit while the first worker response is outstanding.
    assert!(futures_util::poll!(&mut job).is_pending());
    fs::write(root.join("game.json"), b"{}")?;
    job.await?;
    assert_eq!(read(&output, "game.json")?, original);
    assert_eq!(&read(&root, "game.json")?[..], b"{}");
    Ok(())
}
