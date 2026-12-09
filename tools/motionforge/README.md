# MotionForge

English | [简体中文](README.zh-CN.md)

MotionForge turns a character illustration and the clips a game needs into a Spine 4.3 (or 4.1) skeleton with weighted meshes, keyframed motion, an offline preview and QA evidence, for teams that animate with Spine. Every build is loaded and played with the official Spine runtime of its version before it can be released. MotionForge needs Node 20 or newer; give it the official runtime with `--spine-runtime` where spine-core of the target version is not installed. See [MotionForge](../../knowledge-base/en/docs/motionforge.md) for the design and the verification, and [the Skill](skill/SKILL.md) for the workflow.

```sh
node tools/motionforge/bin/motionforge.mjs new --name hero --art art.png --brief brief.md --output job
# write job/cut-plan.json (or a parts manifest) and job/motion-brief.json, then:
node tools/motionforge/bin/motionforge.mjs build job
node tools/motionforge/bin/motionforge.mjs release-check job/build
```

| File | Role |
| --- | --- |
| `bin/motionforge.mjs` | The command line: `new`, `cut`, `build`, `runtime-check`, `frames`, `release-check`, `presets`. |
| `lib/` | Cutting, rigging, motion, checks, the official Spine runtime check (`official.mjs`) and its review page (`official-viewer.mjs`), the preview and its own pose evaluator, frames and cut overlays without a browser (`inspect.mjs`), PNG and ZIP codecs, and the procedural sample character. |
| `presets/` | Example key poses to start a clip from. |
| `skill/` | The Skill's instructions and references. |
| `export.mjs` | Packs the Codex plugin and the WorkBuddy Skill, each with a README. |
| `demos.mjs` | The demonstration characters of a client delivery and the motion briefs written for them. |
| `deliver.mjs` | Builds a client delivery: the demonstrations checked with the official runtimes, recorded, reviewed and released, with the installers, a landing page and the guides, in one archive. |
| `sync-wing.mjs` | Copies the library into Egret Wing, with the official Spine Core 4.3.13 that Wing's games play Spine characters with. |
| `verify-browser.mjs` | Plays the sample in installed Edge on WebGL2 and WebGPU with Wing's player on the official Spine runtime, and checks its pixels. |

MotionForge has no game player: games play its output with the official Spine runtime. After changing `lib/` or `presets/`, run `node tools/motionforge/sync-wing.mjs`; the tests require Wing's copies to match.
