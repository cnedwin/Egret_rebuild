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
        if root.join(GENERATED).try_exists()? {
            files.insert(GENERATED.into(), read(root, GENERATED)?);
        }
        // Preserve older projects when forking. A partial optional SDK is a broken copy.
        let cloud = [
            "client/cloud.mjs",
            "client/cloud.d.mts",
            "client/cloud-native.mjs",
            "client/cloud-native.d.mts",
        ];
        let mut present = false;
        for name in cloud {
            present |= root.join(name).try_exists()?;
        }
        if present {
            for name in cloud {
                files.insert(name.into(), read(root, name)?);
            }
        }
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

const GENERATED: &str = "rules/tests/generated.test.mjs";

// Source is selected by the CLI. A model may supply bounded scalars and enums only.
// Each anchor must still be unique. Never silently clobber a user's edited template.
fn replace(files: &mut Files, path: &str, anchor: &str, replacement: String) -> Result<()> {
    let bytes = files
        .get_mut(path)
        .with_context(|| format!("Missing {path}"))?;
    let source = std::str::from_utf8(bytes)?;
    ensure!(
        source.matches(anchor).count() == 1,
        "Use a fresh template for {path}"
    );
    *bytes = source.replacen(anchor, &replacement, 1).into();
    Ok(())
}

fn customize(files: &mut Files, config: &Value, style: &Value) -> Result<()> {
    let palette = style["palette"].as_str().context("Missing palette")?;
    let strategy = &style["strategy"];
    let test = format!(
        r#"// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {{ test }} from 'node:test';
import {{ evaluate }} from '../index.ts';
import {{ preference }} from '../agents/firefly.ts';
import {{ fireflyPalette }} from '../../play/board.mjs';

// Verify the generated defaults. A game.json override may tune them independently.
test('the firefly rule, bot and scene agree with the selected design', () => {{
  const ctx = {{ seed: 42, seq: '0', nowMs: 0, config: {{}} }};
  const input = {{ seat: 'system', type: 'init', payload: {{}} }};
  const frame = evaluate({{ game: 'firefly', state: null, input, ctx }});
  assert.deepEqual(frame.state.options, {config});
  assert.equal(preference, {strategy});
  assert.equal(fireflyPalette, '{palette}');
  assert.deepEqual(frame.views.spectator.actions, []);
}});
"#
    );
    files.insert(GENERATED.into(), test.into());
    replace(
        files,
        "play/board.mjs",
        "export const fireflyPalette = 'lagoon';",
        format!("export const fireflyPalette = '{palette}';"),
    )?;
    replace(
        files,
        "rules/agents/firefly.ts",
        r#"export const preference: FireflyStrategy = "highest";"#,
        format!("export const preference: FireflyStrategy = {strategy};"),
    )?;
    replace(
        files,
        "rules/firefly.ts",
        "const { length = 7, maxStep = 3, noRepeat = false, misere = false } = config;",
        format!(
            "const {{ length = {}, maxStep = {}, noRepeat = {}, misere = {} }} = config;",
            config["length"], config["maxStep"], config["noRepeat"], config["misere"]
        ),
    )
}

fn editable(root: &Path, rules: &Rules, game: &Value) -> Result<Files> {
    let mut files = collect(root, rules, true)?;
    files.insert(
        "game.json".into(),
        format!("{}\n", serde_json::to_string_pretty(game)?).into(),
    );
    Ok(files)
}

pub async fn create(
    root: &Path,
    rules: &Rules,
    dir: &Path,
    design: crate::model::Design,
    room: crate::layout::Options,
) -> Result<Value> {
    let mut game = design.manifest;
    room.apply(&mut game["config"]);
    if game["game"] == "quest" {
        crate::layout::Layout::parse("quest", &game["config"])?;
    }
    let mut files = editable(root, rules, &game)?;
    if let Some(style) = &design.style {
        if game["game"] == "quest" {
            let strategy = &style["strategy"];
            let palette = &style["palette"];
            let graph =
                json!({"title":style["title"],"energy":style["energy"],"scenes":style["scenes"]});
            replace(
                &mut files,
                "rules/questDesign.ts",
                include_str!("../rules/questDesign.ts"),
                format!(
                    "// SPDX-License-Identifier: Apache-2.0\nexport const questDesign = {} as const;\n",
                    serde_json::to_string_pretty(&graph)?
                ),
            )?;
            replace(
                &mut files,
                "rules/agents/quest.ts",
                r#"export const strategy: Strategy = "greedy";"#,
                format!("export const strategy: Strategy = {strategy};"),
            )?;
            replace(
                &mut files,
                "play/board.mjs",
                "export const questPalette = 'ocean';",
                format!("export const questPalette = {palette};"),
            )?;
            let test = format!(
                r#"// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {{ test }} from 'node:test';
import {{ evaluate }} from '../index.ts';
import {{ strategy }} from '../agents/quest.ts';
import {{ questPalette }} from '../../play/board.mjs';
test('the opening turn matches the design and keeps the other player private', () => {{
  const ctx = {{ seq:'1', nowMs:0, seed:42, config:{{}} }};
  const init = evaluate({{ game:'quest', state:null, ctx, input:{{seat:'system',type:'init',payload:{{}}}} }});
  const frame = evaluate({{ game:'quest', state:init.state, ctx:{{ ...ctx, seq:'2' }}, input:{{seat:'p1',type:'start',payload:{{}}}} }});
  assert.equal(strategy, {strategy});
  assert.equal(questPalette, {palette});
  assert.equal(frame.views.p1.scene, {});
  assert.equal(frame.views.p1.energy, {});
  assert.ok(frame.views.p1.choices.length);
  assert.deepEqual(frame.views.p2.choices, []);
  assert.deepEqual(frame.views.spectator.choices, []);
}});
"#,
                style["scenes"][0]["name"], style["energy"]
            );
            files.insert(GENERATED.into(), test.into());
        } else {
            customize(&mut files, &game["config"], style)?;
        }
    }
    // Simulate the exact snapshot to be exported, including generated TypeScript.
    let scratch = tempfile::tempdir()?;
    let copy = scratch.path().canonicalize()?.join("project");
    save(&copy, files.clone())?;
    let generated = Rules::load(&copy)?;
    let settings = Game {
        game: None,
        seed: 42,
    }
    .settings_bytes(&files["game.json"], &generated)?;
    let check = replay::simulate(&generated, &settings, 1, None).await?;
    save(dir, files)?;
    let mut result = json!({"project":dir,"game":game["game"],"check":check});
    settings.attach_budget(&mut result)?;
    if let Some(layout) = settings.layout()? {
        result["room"] = json!(layout);
    }
    if let Some(style) = design.style {
        if game["game"] == "quest" {
            result["design"] = json!({"scenes":style["scenes"].as_array().unwrap().len(),"strategy":style["strategy"],"palette":style["palette"]});
            result["writes"] = json!([
                "game.json",
                "play/board.mjs",
                "rules/questDesign.ts",
                "rules/agents/quest.ts",
                GENERATED
            ]);
            return Ok(result);
        }
        result["design"] = style;
        result["writes"] = json!([
            "game.json",
            "play/board.mjs",
            "rules/firefly.ts",
            "rules/agents/firefly.ts",
            GENERATED
        ]);
    }
    Ok(result)
}

pub fn fork(root: &Path, rules: &Rules, dir: &Path, game: &Value) -> Result<()> {
    save(dir, editable(root, rules, game)?)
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
