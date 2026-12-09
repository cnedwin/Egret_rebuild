---
name: motionforge
description: Use when a 2D game character needs skeletal animation — cutting one illustration into parts, rigging weighted meshes, writing the clips the game needs, and checking them — producing Spine 4.3 (or 4.1) data with a preview and QA evidence. 适用于 2D 角色拆图、补画、网格蒙皮、按项目需要制作骨骼动作及验收。
---

# MotionForge character animation

Turn a character illustration and the game's needs into editable parts, a skeleton with weighted meshes, and the clips the game asks for, then deliver runtime files with a preview and evidence. Output is Spine JSON 4.3 by default; pass `--spine 4.1` for a runtime that needs 4.1. The official Spine runtime of that version is the reference: every build is loaded and played with it, and a candidate is released only after it passes. MotionForge itself needs Node 20 or newer and no packages; give the build the official runtime with `--spine-runtime` — the `@esotericsoftware/spine-core` package of the target version, or a Spine Web Player script such as `spine-player-4.1.56.min.js` from a licensed Spine distribution — unless spine-core of that version is installed where the build runs.

Commands run from this folder: `node scripts/bin/motionforge.mjs <command>`.

## 1. Read the brief and the art

1. Read the requirements, the design notes and the character art. Note the view, every clip the game needs and when each plays, what loops, what returns to idle, contacts that must stay planted, and moments gameplay listens for (hits, steps, releases). Clip names and their number come from the game, never from a fixed list.
2. Study the silhouette and transparency: joints, left and right limbs, what covers what, independent expressions, hair, cloth and items that swing. With several views, pick one as the rest pose and keep the others as reference.
3. Create the job: `node scripts/bin/motionforge.mjs new --name hero --art art.png --brief brief.md --output job`. The source and brief are copied into `job/source/`, Word briefs are turned into `requirements.md`.

When gameplay or reference motion is given, read [gameplay and missing art](references/gameplay-and-art.md).

## 2. Parts, hidden art and binding

Read [art and binding](references/art-plan.md). Write `cut-plan.json` from the character's real outline, or point `job.json` at already separated parts with `partsManifest`.

- Give every visible pixel to exactly one part; each moving part has a selection, a pivot, a parent and a place in the draw order. Colour tests are rules you write (`{"r": [117, 255], "r-g": [15, 255]}`), never built in.
- Cut along natural cover — cuffs, collars, hems — not across bare skin or continuous material; pin seams with `joint_anchor`; mark areas only one part may own with `exclusiveRegions`.
- A continuous forearm takes `role: "forearm"` and a `mesh_joint` at the wrist; the build measures its width and fits its weights.
- Work out what each extreme pose reveals. Extend nearby pixels for simple edges (`underlaps` with `pixels`); paint or generate separate RGBA patches for hidden features, other hand shapes and expressions (`underlaps.patch`, `variants`).

## 3. Motion and checks

Read [motion](references/motion.md). Write `motion-brief.json`: one entry per clip the game needs, as key poses on semantic roles or bones — anticipation, action, follow-through, settle — with eases, events and attachment switches. Presets (`node scripts/bin/motionforge.mjs presets`) are examples to start from, not a menu. For full control write Spine timelines directly in `motion-plan.json`.

Build: `node scripts/bin/motionforge.mjs build job` (add `--output job/build-2` to keep an earlier candidate, `--spine 4.1` for 4.1).

Then read [checks and delivery](references/qa-and-delivery.md):

1. Read `build-report.json`, `qa/runtime.json` and `qa/geometry.json`: the official Spine runtime loaded the rig and played every clip with finite, unturned geometry and the expected events; the rest pose rebuilds the art pixel for pixel; no weighted triangle turns over or collapses at 30 or 60 Hz; clips start and end where the brief says; forearm widths hold. Fix the part, the weight or the key and build again.
2. Open `preview/index.html`. Play every clip at speed and slowed, step through extremes and their neighbours, turn on the mesh overlay at joints, save frames as evidence.
3. Write what you saw into `qa/visual-review.json` with the captures. Leave an item `pending` when it could not be seen.
4. Before calling it delivered, run `node scripts/bin/motionforge.mjs release-check job/build`.

Deliver `runtime/`, `editor/`, `art/`, `preview/` and `qa/`, and keep the job's plans and patches for the next round of changes. For the target engine, read [engines](references/engines.md).
