# Engines and versions

## Choosing the Spine version

The default output is Spine JSON 4.3, which the released tools support; `--spine 4.1` (or `"spine": "4.1"` in `job.json`) writes 4.1 for teams whose runtime needs it, checked with a 4.1 runtime they supply. The version header names the Spine Core release the format was checked against (4.3.13 or 4.1.24), not an Editor version. MotionForge writes a subset both versions read alike: bones, slots, region and weighted mesh attachments, rotate, translate, scale and shear timelines, attachment and colour switches, deform keys, draw order and events. No constraints or physics.

## The official Spine runtime is the reference

MotionForge makes assets for the Spine pipeline; it is not a Spine runtime and does not replace Spine. Every build is loaded and played with the official Spine runtime of its version, and a candidate is released only after it passes. Its own evaluator only drives its offline preview and quick geometry checks, and must agree with the official runtime. Teams that build with the official runtimes need Spine Editor licences, as the Spine Runtimes License sets out: <https://esotericsoftware.com/spine-runtimes-license>. MotionForge is Apache-2.0, and the data it writes is yours.

## Getting the official runtime

- **4.3:** `npm install @esotericsoftware/spine-core@4.3.13` in the project, or in the job's folder. A build looks for it in the job's folder, in the folder the command runs from, and beside the tool. `--spine-runtime <folder>` names a spine-core package folder anywhere.
- **4.1:** point `--spine-runtime` at the Spine Web Player script of a licensed Spine distribution. Its file name must carry its version, which is how MotionForge knows it: rename `spine-player.min.js` to, for example, `spine-player-4.1.56.min.js`. Keep its stylesheet beside it with the same name ending in `.css`, so the official runtime page can use it.
- `MOTIONFORGE_SPINE_RUNTIME` names the runtime for every build in a session.

## The Spine Editor

`editor/` holds the skeleton JSON and the part images for the Spine Editor: use **Import Data** in an Editor of the output's version or newer, choose `editor/<name>.json`, and keep `images/` beside it. Edits made in the Editor stay in its project. The next MotionForge build writes new files from the job and does not read them, so bring Editor changes back into the brief or the plans, or carry on in the Editor from then on.

## Egret Engine 7

- With a Spine licence, load the 4.3 output through `@egret/spine` (`createSpineContentLoader` / `createManifestSpineContentLoader`, then `createSpineInstance` and `createSpineDisplay`). Its loader admits 4.3 exports only.
- Egret Wing games play Spine 4.3 characters with the official Spine Core 4.3.13.

## Other engines and versions

Any Spine 4.3 or 4.1 runtime reads the output. Check the engine's own Spine version first. For a 4.2 runtime, import the 4.1 `editor/` output into a Spine Editor 4.2 and export from it; older runtimes, such as 3.8, are not covered. Verify a character in the target engine and on its devices before calling it accepted there.
