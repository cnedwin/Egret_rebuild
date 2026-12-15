# MotionForge: 2D skeletal animation from character art

English | [简体中文](../../Cns/docs/motionforge.md)

MotionForge shares artwork preparation, binding and motion authoring between Wing's [Egret Bones workflow](#egret-wing) and a command-line workflow for Spine teams. Egret Bones is the default format for new 2D skeletal characters in Wing. The Spine CLI takes a character illustration and the clips a game needs, and returns the following assets.

- separated parts, with hidden art filled in;
- a skeleton with weighted meshes;
- keyframed motion;
- a preview and QA evidence.

The CLI output is Spine JSON, and every build is loaded and played with the official Spine runtime of its version before it can be released. The released tools support 4.3, the default; 4.1 stays available for teams on it and is checked locally with a 4.1 runtime the team supplies. MotionForge lives in `tools/motionforge/` and needs Node 20 or newer. It is used three ways from one source:

- **In this repository:** run `node tools/motionforge/bin/motionforge.mjs`.
- **In Egret Wing:** the editor and the game evaluate native rigs with the same library. Existing Spine games retain their player.
- **Outside the engine:** `node tools/motionforge/export.mjs` packs it as a Codex plugin and as a WorkBuddy Skill.

## Origin and rights

MotionForge was first written for a client as a Python Skill (version 0.3.0, Pillow and NumPy) that wrote Spine 4.1. The code belongs to the project owner and is published here under Apache-2.0. The client's demonstration art is not included. The repository's sample character is original, drawn by MotionForge's own procedural module.

This version (0.4.0) is a Node port written with AI assistance. It keeps the original's pipeline, plan formats and checks, and changes four things:

- Motion is written per project instead of from four fixed clips.
- Colour rules that were tied to one character's skin and shirt are now written in the plan.
- Procedural eye and mouth warps give way to variant art.
- The official runtime check covers 4.3 as well as 4.1, and the offline preview no longer needs the Spine Web Player.

## Pipeline

1. **Job.** `motionforge new` stores the illustration and the brief; Word briefs become `requirements.md`. The art must be a PNG with a transparent background; separated layers come in with `--parts`.
2. **Parts.** One of two routes:
   - A cut plan gives every visible pixel to one part, by polygons, rectangles, masks or colour traces. Hidden areas under covering parts are filled from neighbouring pixels or painted patches. The parts must rebuild the illustration pixel for pixel.
   - Already separated parts are given in a manifest.

   `motionforge cut` shows the parts over the art, each in its own colour, with the pixel islands a part holds apart from its body, before any motion is written.
3. **Rig.** Each part becomes a bone and a weighted mesh, blended to its parent near the joint. A continuous forearm may carry an end bone at the wrist, and other parts may hang from such end bones. Parts are packed into 2048-pixel atlas pages with bleed; the transparent texels around each part take its edge colour, so an engine filtering the page draws no dark fringe.
4. **Motion.** A motion brief lists the clips the game needs as key poses on roles or bones:
   - eases, events and attachment switches;
   - loops that close, one-shots that return to rest or hold their last pose.

   Each channel compiles to its own Spine timeline with overshoot-free Bézier tangents. Presets are data to start from, not a list of what can be made. Spine timelines may also be written directly.
5. **Checks.** The build stops on any failure:
   - the official Spine runtime of the output's version loads the rig and plays every clip at 30 Hz with no load error, no non-finite or turned-over triangle and the expected attachments and events (`qa/runtime.json`);
   - the rest pose against the illustration;
   - every weighted triangle through every clip at 30 and 60 Hz, which must not turn over or collapse;
   - clip endpoints against rest, as the brief requires;
   - forearm widths, with cuff-weight fits tried before giving up.
6. **Review.** `preview/official.html` plays the rig with the official runtime that checked it. The self-contained `preview/index.html` adds a mesh overlay and frame capture, and `motionforge frames` draws PNG frames where no browser is at hand. `qa/visual-review.json` records what a person saw. `release-check` passes only with the official runtime check passed for the output's version, every item passed, captures present and the runtime files unchanged since they were checked.

## The official runtime check, and MotionForge's own preview

The Spine CLI checks each Spine export with the matching official runtime. A build finds it as the installed `@esotericsoftware/spine-core` of the target version — this repository has 4.3.13 — or as the runtime `--spine-runtime` names: a spine-core package folder, or a Spine Web Player script such as `spine-player-4.1.56.min.js` from a licensed Spine distribution, as the original MotionForge used. Without a runtime of the right version the candidate is built but stays pending, and `release-check` refuses it. A runtime the user names must be usable, or the build stops at once. `motionforge runtime-check` checks a candidate later, without building it again.

The Spine CLI uses MotionForge’s own evaluator for offline preview and quick geometry checks, so a review can start without any player installed. It is not a Spine runtime and does not replace one; the official runtime check compares it with the runtime and fails the build if they disagree by more than 1 % of the character's size. `lib/pose.mjs` and `lib/atlas.mjs` evaluate the subset MotionForge writes, independently of any Spine runtime source:

- bones with normal inheritance;
- region and weighted mesh attachments;
- rotate, translate, scale and shear timelines, single-channel or not;
- attachment and colour switches, deform keys, draw order, events and cross-fades.

Anything outside the subset is refused with its name. Repository tests compare it with Spine Core 4.3.13 on hand-built rigs:

- bone matrices within 7.3e-6;
- vertices within 1.5e-5;
- UVs, draw order, attachments and events identical.

The preview poses a rig as the Spine runtimes do in three places a review found it did not:

- Bézier keys: the curve is taken at each tenth of its parameter and the points are joined by straight lines. Solving the curve exactly put a fast Wing attack 2.8 world units away from the runtime; the official runtime check caught it.
- Before a timeline's first key the setup pose holds, not the first key, so attachment switches and late first keys no longer fail valid builds.
- Key times are 32-bit floats, so a key on the 30 Hz sampling grid applies when the runtime applies it.

The preview now agrees with Spine Core 4.3.13 within 5e-5 world units on every clip of the sample and demonstration characters.

In Egret Engine 7 the 4.3 output is played through `@egret/spine`, which runs the official Spine Core 4.3.13; a repository test loads the sample there and plays it. The CLI supplies no separate game player for Spine files.

## Egret Wing

### Egret Bones

In Wing Retro, open **骨骼动画 → 新建 / 导入** and start with an offline character or import prepared artwork. The Wing server entry `generateAgentBonesCharacter` in `Wing/server/bones-character.mjs` accepts a project, slot, brief and action names. A preset character uses the requested colours or an optional AI palette. The common clips are `idle`, `move`, `attack` and `hit`. A new action name maps to a motion family or a gesture. Review and refine generated keys before using them in a scene.

- For one standing, front-facing character, choose **单张原画**. Use a transparent PNG up to 12 MiB, 4,194,304 pixels and 4,096 pixels per side. The local worker estimates ten joints from the silhouette. Drag or nudge them before binding. Keep each point inside the visible silhouette and within 15% of the figure’s height from the estimate. For close-fitting sleeves and tunics, review the proposed inner arm lines and hem before creating the character. Wing continues adjacent texture beneath opaque covers and checks the reconstructed rest pose. Crossed limbs, hidden feet, translucent overlays and unseen patterns still need prepared layers.
- Select a folder with `source/character.png` and either `parts/manifest.json` plus the referenced layer PNGs or `cut-plan.json`. Browser import accepts up to 96 files totalling 14 MiB at the standard paths, including key poses in `motion-brief.json`. Remove `motion-plan.json` from the import copy. Local `artworkDir` jobs can also specify input names in a version 2 `job.json`. An isolated worker validates the files and reconstructs the source before binding. For single-image automation, supply only `source/character.png` and optionally `joints.json` with the corrected `joints` map in source pixels measured from the top left. If the estimate includes `guides`, review and supply that object in the same file. It contains `left` and `right` arm polylines and the `hem` row.
- Import DragonBones 5.x local-transform JSON for a single armature with a default skin, image attachments, atlas JSON and one PNG. The converter retains supported keys and frame events. Binary and editor projects, nested armatures, constraints and deformed meshes are excluded. Save the conversion as a new character.
- The editable `.bones.json` has `format: "egret.bones/1"`, skeleton dimensions, bones, slots, skins, animations and event definitions. `_wingBonesMeta` links the atlas and pages. No Spine version is required. The editor bakes two-bone IK into rotation keys. Retargeting transfers bone tracks and events. It matches exact names and common aliases, accepts explicit source-to-target overrides, and scales translations to the new body and chain proportions. Static helper bones may differ. Incompatible parent axes, conflicting mappings, slot tracks, deformation and draw order are rejected. Both saved revisions are checked before writing.
- **物理跟随** samples a parent chain and bakes spring motion into the child’s rotation track at about 60 Hz, including step changes. Clips can last 0.05 to 30 seconds. Adjust damping and inertia, then inspect the curve before replacing the track. Playback uses standard keys.
- **面部表情** groups default-skin attachment keys and local bone adjustments into named `expressions`. A rig can hold 128 definitions, each with up to 64 targets. `wing.setExpression(actor, name, seconds)` applies one expression on this actor above the wardrobe and animation. Omit the duration to hold it, or pass `null` as the name to restore the current underlying pose. Prepare separate facial parts or bones when independent features are needed.
- Save the rig, select a bone and open **生成动作**. A local nod, swing, jump or breath animates that bone. **AI · 按描述编排** can coordinate multiple bones on rigs of up to 128 bones. The assistant receives the description, duration, focus, bone names, hierarchy, height and initial local positions and rotations. Images and project files stay local. Wing checks the returned poses, adds rest keys and previews a new clip. Review the draft on the timeline and save explicitly. Closing the dialog cancels the request.
- `wing.setAttachment(actor, slotName, key)` overrides one skeleton slot for one Egret Bones actor. Choose a key in the current or default skin. Use `null` to hide the slot and `undefined` to release it to the animation. An unavailable override falls back to the animation until the skin supports it again.
- The editor and the game sample the same pose library. The game uses `Mesh2D`, a per-actor clock and shared texture leases. Use `wing.act` for a named clip, `wing.setSkin` for a defined skin and `wing.onAnimationEvent` for markers. The latter returns an unsubscribe function. Native packages split long UTF-8 rig files at character boundaries for the host's 256 KiB text reads.

On 2026-12-15, local checks exercised Edge playback, mini-game sandboxes and iOS, Android and HarmonyOS project export. An initial iOS simulator run failed because texture pages were unavailable. After registering the native pages, a simulator run with a 346,077-byte character displayed the rig and reported one hit at 0.30 s. Physical-device playback, vendor mini-game clients, live AI quality and sustained performance remain separate checks.

### Spine compatibility

Spine 4.3 slots are read-only in Retro. When explicitly generating Spine 4.3, Wing checks the geometry and replays the clips with Spine Core 4.3.13 before publishing. Existing projects retain their playback paths. Projects using the Spine plug-in need their own native entry for RSDK packaging.

- `Wing/public/runtime/spine-player.mjs` loads a Spine 4.3 export with Spine Core 4.3.13, the unmodified file of the npm release. The runtime runs the animations, constraints and physics and makes the draw commands; the module only copies them into the engine's `Mesh2D`, as `@egret/spine` does.
- The same player plays a 4.3 character imported from the Spine Editor. Other Spine data keeps Wing's earlier bone-by-bone path.
- Only a game with a Spine 4.3 character carries the runtime. Its stage, its source package and a modular game's single page then include the player, the runtime and its licence, and the game is released under the Spine licence.

The standalone preview page stays in the workbench. A hero's slot card shows a preview page made from its export; the page is served from the read-only project origin and is never part of the game's assets.

Simple jointed motion needs no Spine. The agent writes it in code, turning nested containers at their joints, and Wing's notes for agents say so.

Because the packaged Wing has no `tools/` folder, `node tools/motionforge/sync-wing.mjs` copies the library to `Wing/server/motionforge/`, the evaluator and atlas reader to `Wing/public/runtime/motionforge/` and the official runtime to `Wing/public/vendor/spine/`. A repository test requires every copy to match its source byte for byte. The licence a game carries beside the runtime is the repository's reviewed `third-party/spine-core-4.3.13.LICENSE`, the same bytes as the release's own; Wing's build puts it beside its bundles for the packaged app.

## Delivering to a client

`node tools/motionforge/deliver.mjs --output <folder> --playwright <installed playwright package> [--spine-41 <spine-player-4.1.x.min.js>]` makes the package a client receives:

1. It builds the demonstration characters of `tools/motionforge/demos.mjs` through MotionForge's own job pipeline, as Spine 4.3 and, given a 4.1 runtime, as 4.1. The characters are original: a swordsman with combat clips, a mage with performance clips and a shield guard with platformer clips, each brief written for its kind of game. Every build must pass the official runtime check.
2. It records five frames of every clip from `preview/official.html` and a playback video in Edge, and writes a review form that names the SHA-256 of each build's runtime files.
3. A person looks at the frames and the pages and fills in the form. Run again into a new folder with `--review <form>`: the builds are deterministic, the form applies only to the same runtime files, and every candidate must then pass `release-check`.
4. The package holds a Chinese landing page, the demonstrations with their Spine files, previews and evidence, both installers, the guides, the Apache-2.0 licence and `verification.json`, in one archive. The official runtimes the pages load stay with their licence, for clients who hold a Spine licence.

## Codex plugin and WorkBuddy Skill

`node tools/motionforge/export.mjs --output <folder>` writes two archives from `tools/motionforge/skill/` and the scripts:

- `motionforge-codex-plugin.zip`: `plugin.json` and `skills/motionforge/`.
- `motionforge-workbuddy-skill.zip`: the same Skill, with WorkBuddy's display fields and `@` reference paths.

Both carry the Apache-2.0 licence and run with Node alone. A test unpacks the Codex archive and runs its script. Each has a README: what it needs, how to install it and the first commands.

## Verification

On 2026-12-09, Windows 11 x64, Node 26.7.0:

- 103 MotionForge tests pass, covering:
  - codecs, raster operations and the evaluator against Spine Core;
  - briefs, rigs, cutting and checks;
  - jobs from `new` to `release-check`, including old version 1 jobs;
  - the preview script, the archives and the Wing copy;
  - the client workflow: `cut`, `build`, `runtime-check`, `frames` and `release-check`, refused art, unusable runtimes, `motion-plan.json` and clear errors;
  - the official runtime page, and the preview posing a rig as the runtime does before first keys and on the sampling grid.
- A code review of the library and a client trial of the exported packages found the problems this version fixes; the trial ran both archives outside the repository and released a 4.1 candidate.
- Official runtime check: every build in the tests passes it with the official Spine Core 4.3.13, and a 4.1 build without a 4.1 runtime stays pending and is refused by `release-check`. Outside the tests, the sample built as Spine 4.1 also passed with the official Spine Web Player 4.1.56 runtime from a licensed distribution: every clip loaded and played, with the `hit` event at the same time as in 4.3.
- Every Spine 4.3 hero in this verification was checked with the Spine Core file Wing ships. The tests rig heroes with up to six clips, and all pass.
- MotionForge's preview agrees with Spine Core 4.3.13 within 5e-5 world units on every clip of the sample and demonstration characters, Bézier keys included, and the sample plays through `@egret/spine`.
- `node tools/motionforge/verify-browser.mjs` with installed Edge 158.0.4370.61 and Playwright 1.62.1 played the sample with Wing's player, on the official Spine Core 4.3.13, through Egret's WebGL2 and WebGPU hosts (NVIDIA Blackwell adapter). On each:
  - 200 of 200 rest-pose points matched the illustration;
  - 40 of 40 points of the posed blade sat where the official runtime places it, with y down;
  - a control expecting the blade still at rest matched 0 of 40;
  - the `hit` event came once.

  The record is `verification/devices/wing-spine-player-20261209.json`. An earlier run of MotionForge's own game player, since removed, is `verification/devices/motionforge-player-20261209.json`.
- Wing's character, export and end-to-end tests pass.
- `deliver.mjs` built the three demonstrations as Spine 4.3 and 4.1. All six passed the official runtime check: Spine Core 4.3.13 and the Spine Web Player 4.1.56 runtime. Every clip loaded and played, with its events, and the preview stayed within 5e-5 world units. Edge 158 recorded the official runtime pages: five frames of every clip, and the playback of the 4.3 builds. The record is `verification/devices/motionforge-delivery-20261209.json`.
- On 2026-12-10 the project owner approved the visual review of the demonstrations from those frames. With it, every candidate passed `release-check`, and the package was built: 223 files in a 6.6 MiB archive. Opened from an unpacked copy in Edge, all 30 links of its landing page resolved, and all nine playback pages ran without errors. The record is `verification/devices/motionforge-delivery-package-20261210.json`.

Not established:

- Rigs of other artists' characters.
- A professional animator reviewing motion quality in motion; the owner's review was of key frames.
- Phones and other devices, Safari and Firefox.
- Performance with many characters.
- The Spine Editor opening the `editor/` output.
- A Spine character imported from the Spine Editor, played in a Wing game in a real browser.
