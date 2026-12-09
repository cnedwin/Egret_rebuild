# MotionForge: 2D skeletal animation from character art

English | [简体中文](../../Cns/docs/motionforge.md)

Egret Engine 7 plays Spine skeletons through `@egret/spine`, but making one needed the Spine Editor. MotionForge fills that gap. It takes one character illustration and the clips a game needs, and returns:

- separated parts, with hidden art filled in;
- a skeleton with weighted meshes;
- keyframed motion;
- a preview and QA evidence.

The output is Spine JSON, 4.3 by default and 4.1 on request. MotionForge lives in `tools/motionforge/` and needs only Node 20 or newer. It is used three ways from one source:

- **In this repository:** run `node tools/motionforge/bin/motionforge.mjs`.
- **In Egret Wing:** a hero picked for skeletal animation is drawn, rigged and played by it.
- **Outside the engine:** `node tools/motionforge/export.mjs` packs it as a Codex plugin and as a WorkBuddy Skill.

## Origin and rights

MotionForge was first written for a client as a Python Skill (version 0.3.0, Pillow and NumPy) that wrote Spine 4.1. The code belongs to the project owner and is published here under Apache-2.0. The client's demonstration art is not included. The repository's sample character is original, drawn by MotionForge's own procedural module.

This version (0.4.0) is a Node port written with AI assistance. It keeps the original's pipeline, plan formats and checks, and changes four things:

- Motion is written per project instead of from four fixed clips.
- Colour rules that were tied to one character's skin and shirt are now written in the plan.
- Procedural eye and mouth warps give way to variant art.
- Preview and checks use MotionForge's own evaluator instead of the Spine Web Player.

## Pipeline

1. **Job.** `motionforge new` stores the illustration and the brief; Word briefs become `requirements.md`.
2. **Parts.** One of two routes:
   - A cut plan gives every visible pixel to one part, by polygons, rectangles, masks or colour traces. Hidden areas under covering parts are filled from neighbouring pixels or painted patches. The parts must rebuild the illustration pixel for pixel.
   - Already separated parts are given in a manifest.
3. **Rig.** Each part becomes a bone and a weighted mesh, blended to its parent near the joint. A continuous forearm may carry an end bone at the wrist, and other parts may hang from such end bones. Parts are packed into 2048-pixel atlas pages with bleed.
4. **Motion.** A motion brief lists the clips the game needs as key poses on roles or bones:
   - eases, events and attachment switches;
   - loops that close, one-shots that return to rest or hold their last pose.

   Each channel compiles to its own Spine timeline with overshoot-free Bézier tangents. Presets are data to start from, not a list of what can be made. Spine timelines may also be written directly.
5. **Checks.** These run with MotionForge's evaluator, and the build stops on any failure:
   - the rest pose against the illustration;
   - every weighted triangle through every clip at 30 and 60 Hz, which must not turn over or collapse;
   - clip endpoints against rest, as the brief requires;
   - forearm widths, with cuff-weight fits tried before giving up.
6. **Review.** A self-contained `preview/index.html` plays the rig offline with a mesh overlay and frame capture. `qa/visual-review.json` records what was seen. `release-check` passes only with every item passed, captures present and the runtime files unchanged since they were checked.

## The first-party evaluator and player

Official Spine runtimes are licensed per user of a product built on them, so MotionForge does not depend on one. `lib/pose.mjs` and `lib/atlas.mjs` evaluate the subset MotionForge writes, independently of any Spine runtime source:

- bones with normal inheritance;
- region and weighted mesh attachments;
- rotate, translate, scale and shear timelines, single-channel or not;
- attachment and colour switches, deform keys, draw order, events and cross-fades.

Anything outside the subset is refused with its name. Repository tests compare it with Spine Core 4.3.13 on hand-built rigs:

- bone matrices within 7.3e-6;
- vertices within 1.5e-5;
- UVs, draw order, attachments and events identical.

Bézier keys differ by up to about 1 % of a key's range, because Spine's runtime approximates curves with line segments where MotionForge solves them.

`tools/motionforge/player.mjs` plays a rig in an Egret 7 game through `Mesh2D`, with the y axis flipped once, clips picked by name, cross-fades and events. The engine module is passed in, so it needs no build. Licensed Spine users can instead load the 4.3 output through `@egret/spine`; a repository test does exactly that.

## Egret Wing

When a 2D game asks for skeletal animation, Wing draws MotionForge's original character in colours from the brief, or from an AI palette when one is configured. The clips are those Wing's runtime plays — `idle`, `move`, `attack` and `hit` — plus any the game names; a name maps to a kind of motion by its words, otherwise to a gesture. Wing writes nothing unless the geometry checks pass. The game plays the rig with MotionForge's player. The old generator's 4.1 output, which Egret's own Spine runtime could not load, is replaced; existing projects keep their old rigs and old playback. Because the packaged Wing has no `tools/` folder, `node tools/motionforge/sync-wing.mjs` copies the library to `Wing/server/motionforge/` and builds `Wing/public/runtime/motionforge-player.mjs`; a repository test requires both to match the source.

## Codex plugin and WorkBuddy Skill

`node tools/motionforge/export.mjs --output <folder>` writes two archives from `tools/motionforge/skill/` and the scripts:

- `motionforge-codex-plugin.zip`: `plugin.json` and `skills/motionforge/`.
- `motionforge-workbuddy-skill.zip`: the same Skill, with WorkBuddy's display fields and `@` reference paths.

Both carry the Apache-2.0 licence and run with Node alone. A test unpacks the Codex archive and runs its script.

## Verification

On 2026-12-09, Windows 11 x64, Node 26.7.0:

- 92 MotionForge tests pass, covering:
  - codecs, raster operations and the evaluator against Spine Core;
  - briefs, rigs, cutting and checks;
  - jobs from `new` to `release-check`, including old version 1 jobs;
  - the preview script, the archives and the Wing copy.
- The built sample rig agrees with Spine Core 4.3.13 within 0.5 world units, Bézier keys included, and plays through `@egret/spine`.
- `node tools/motionforge/verify-browser.mjs` with installed Edge 158.0.4370.61 and Playwright 1.62.1 played the sample through Egret's WebGL2 and WebGPU hosts (NVIDIA Blackwell adapter). On each:
  - 200 of 200 rest-pose points matched the illustration;
  - 40 of 40 points of the posed blade sat where the evaluator places it, with y down;
  - a control expecting the blade still at rest matched 0 of 40;
  - the `hit` event came once.

  The record is `verification/devices/motionforge-player-20261209.json`.
- Wing's character, export and end-to-end tests pass.

Not established:

- Rigs of other artists' characters.
- A person reviewing motion quality.
- Phones and other devices, Safari and Firefox.
- Performance with many characters.
- The Spine Editor opening the `editor/` output.
