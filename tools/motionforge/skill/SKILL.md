---
name: motionforge
description: Use when a 2D game character needs skeletal animation — cutting one illustration into parts, rigging weighted meshes, writing the clips the game needs, and checking them — producing Spine 4.3 (or 4.1) data with a preview and QA evidence. 适用于 2D 角色拆图、补画、网格蒙皮、按项目需要制作骨骼动作及验收。
---

# MotionForge character animation

Turn a character illustration and the game's needs into editable parts, a skeleton with weighted meshes, and the clips the game asks for, then deliver runtime files with a preview and evidence. Output is Spine JSON 4.3 by default; pass `--spine 4.1` for a runtime that needs 4.1. The official Spine runtime of that version is the reference: every build is loaded and played with it, and a candidate is released only after it passes.

MotionForge needs Node 20 or newer and no packages. The art is a PNG with a transparent background; remove any background first. For the official runtime, install `@esotericsoftware/spine-core` of the target version where you work (`npm install @esotericsoftware/spine-core@4.3.13`), or give the build `--spine-runtime`: a spine-core package folder, or a Spine Web Player script from a licensed Spine distribution named with its version, such as `spine-player-4.1.56.min.js`. A runtime you name must be usable, or the build stops.

Run the script by its full path from the project, and keep jobs in the project rather than in this folder: `node <this folder>/scripts/bin/motionforge.mjs <command>`, written `motionforge` below.

## 1. Read the brief and the art

1. Read the requirements, the design notes and the character art. Note the view, every clip the game needs and when each plays, what loops, what returns to idle, contacts that must stay planted, and moments gameplay listens for (hits, steps, releases). Clip names and their number come from the game, never from a fixed list.
2. Study the silhouette and transparency: joints, left and right limbs, what covers what, independent expressions, hair, cloth and items that swing. With several views, pick one as the rest pose and keep the others as reference.
3. Create the job: `motionforge new --name hero --art art.png --brief brief.md --output job`. The art and brief are copied into `job/source/`, and Word briefs are turned into `requirements.md`. With separated layers, add `--parts layers/manifest.json`, which copies the manifest and its PNGs into `job/parts/`. The game's rest clip is `idle` unless `--idle <name>` names another.

When gameplay or reference motion is given, read [gameplay and missing art](references/gameplay-and-art.md).

## 2. Parts, hidden art and binding

Read [art and binding](references/art-plan.md). Write `cut-plan.json` from the character's real outline, or use the separated layers.

- Give every visible pixel to exactly one part; each moving part has a selection, a pivot, a parent and a place in the draw order. Colour tests are rules you write (`{"r": [117, 255], "r-g": [15, 255]}`), never built in.
- Cut along natural cover — cuffs, collars, hems — not across bare skin or continuous material; pin seams with `joint_anchor`; mark areas only one part may own with `exclusiveRegions`.
- A continuous forearm takes `role: "forearm"` and a `mesh_joint` at the wrist; the build measures its width and fits its weights.
- Work out what each extreme pose reveals. Extend nearby pixels for simple edges (`underlaps` with `pixels`); paint or generate separate RGBA patches for hidden features, other hand shapes and expressions (`underlaps.patch`, `variants`).
- Before writing any motion, run `motionforge cut job`. It writes the parts and `ownership.png`, the art with each part tinted in its own colour, and lists the pixel islands a part holds apart from its body, which usually belong to a neighbour. Fix the plan until every part is clean.

## 3. Motion and checks

Read [motion](references/motion.md). Write `motion-brief.json`: one entry per clip the game needs, as key poses on semantic roles or bones — anticipation, action, follow-through, settle — with eases, events and attachment switches. Presets (`motionforge presets` lists each with what it does) are examples to start from, not a menu. For full control, put Spine timelines in `motion-plan.json` in the job; it is then used instead of the brief.

Build: `motionforge build job`. A build never overwrites an earlier one, so give the next one `--output job/build-2`. Add `--spine 4.1` for 4.1. A candidate built before a runtime was at hand is checked later with `motionforge runtime-check job/build --spine-runtime <runtime>`.

Then read [checks and delivery](references/qa-and-delivery.md):

1. Read `build-report.json`, `qa/runtime.json` and `qa/geometry.json`. The official Spine runtime loaded the rig and played every clip with finite, unturned geometry and the expected events. The rest pose rebuilds the art pixel for pixel. No weighted triangle turns over or collapses at 30 or 60 Hz. Clips start and end where the brief says, and forearm widths hold. A failure's first lines name the clip, the time and the part: fix the part, the weight or the key and build again.
2. Open `preview/official.html`, where the official runtime that checked the rig plays it. Play every clip at speed and slowed. `preview/index.html` adds the mesh overlay and frame stepping. Without a browser, `motionforge frames job/build [--clip <name>] [--mesh]` writes frames of the clips into `qa/` as PNG images.
3. Write what you saw into `qa/visual-review.json`, with captures named by their path inside the candidate, such as `qa/frames-greet.png`. The visual review is a person's sign-off: never mark an item you did not see yourself; leave it `pending`.
4. Before calling it delivered, run `motionforge release-check job/build`.

Deliver `runtime/`, `editor/`, `art/`, `preview/` and `qa/`, and keep the job's plans and patches for the next round of changes. For the target engine and the Spine Editor, read [engines](references/engines.md).
