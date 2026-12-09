# MotionForge

English | [简体中文](README.zh-CN.md)

MotionForge turns a character illustration and the clips a game needs into a Spine 4.3 (or 4.1) skeleton with weighted meshes, keyframed motion, an offline preview and QA evidence. It needs only Node 20 or newer. See [MotionForge](../../knowledge-base/en/docs/motionforge.md) for the design and the verification, and [the Skill](skill/SKILL.md) for the workflow.

```sh
node tools/motionforge/bin/motionforge.mjs new --name hero --art art.png --brief brief.md --output job
# write job/cut-plan.json (or a parts manifest) and job/motion-brief.json, then:
node tools/motionforge/bin/motionforge.mjs build job
node tools/motionforge/bin/motionforge.mjs release-check job/build
```

| File | Role |
| --- | --- |
| `bin/motionforge.mjs` | The command line: `new`, `build`, `release-check`, `presets`. |
| `lib/` | Cutting, rigging, motion, checks, preview, the first-party pose evaluator, PNG and ZIP codecs, and the procedural sample character. |
| `presets/` | Example key poses to start a clip from. |
| `player.mjs` | Plays a rig in an Egret Engine 7 game through `Mesh2D`, with no Spine runtime. |
| `skill/` | The Skill's instructions and references. |
| `export.mjs` | Packs the Codex plugin and the WorkBuddy Skill. |
| `sync-wing.mjs` | Copies the library and the player into Egret Wing. |
| `verify-browser.mjs` | Plays the sample in installed Edge on WebGL2 and WebGPU and checks its pixels. |

After changing `lib/`, `presets/` or `player.mjs`, run `node tools/motionforge/sync-wing.mjs`; the tests require Wing's copy to match.
