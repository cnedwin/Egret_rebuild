# Checks and delivery

## Technical checks (automatic)

| Check | Evidence |
| --- | --- |
| Official runtime | `qa/runtime.json`: the official Spine runtime of the output's version loads the rig and samples every clip at 30 Hz — no load error, no non-finite or turned-over triangle, the expected attachments and events. MotionForge's preview must agree with it within 1 % of the character's size. Without that runtime the candidate stays pending and cannot be released; `motionforge runtime-check <candidate> --spine-runtime <runtime>` checks it later without building again. |
| Rest pose | Every visible RGB value and every alpha value of the parts, composited, equals the source. A mismatch names how many pixels differ, the first of them and the parts over it. |
| Mesh geometry | `qa/geometry.json`: every clip sampled at 30 and 60 Hz with MotionForge's own evaluator — no non-finite vertex, no weighted triangle turned over or collapsed, start and end distances from the idle's first pose for the clips that must start or end at rest. |
| Forearm width | `qa/forearm-width.json`: each cross-section's largest change against its rest width, and the cuff-weight fits tried. |
| Keys | `qa/keyframes.json`: keys and curves per track; dense, evenly spaced, curve-less tracks are flagged. |

A failed check stops the build. Its first lines name the clip, the time and the part; the details follow. Fix the plan and build again into a new folder.

## Visual review (by eye)

Open `preview/official.html`: the official runtime that checked the rig plays it, offline, with clip buttons, speed and loop. It is written when the runtime has a browser build — Spine Core 4.3 or newer, or a Spine Web Player script. `preview/index.html` plays the rig with MotionForge's own evaluator and adds the mesh overlay, mirror and frame stepping. Without a browser, `motionforge frames <candidate> [--clip <name>] [--frames 5] [--mesh]` writes frames of the clips into `qa/` as PNG images.

| Item | What to look at |
| --- | --- |
| `silhouette` | Outline and style at rest and at each clip's extremes. |
| `joins` | Shoulders, elbows, knees, hips and neck through full bends: no gap, no doubled part. Use the mesh overlay. |
| `overlap` | Hair, limbs and clothes in the right order with no crossing. |
| `timing` | Anticipation, action, follow-through; slowed to 0.25. |
| `continuity` | Loops played twice; every one-shot into idle and into each other; planted feet. |

Keep frames under the candidate's `qa/` (**Save frame** in the preview, or `motionforge frames`), and record each item in `qa/visual-review.json`:

```json
{ "status": "pass", "runtimeSha256": { "...": "copied from build-report.json" },
  "checks": { "joins": { "status": "pass", "note": "elbow at strike 0.42 s clean" }, "...": {} },
  "captures": [{ "clip": "strike", "time": 0.42, "file": "qa/strike-apex.png" }] }
```

The visual review is a person's sign-off. Never mark an item you did not see; one you could not see stays `pending`, and an agent that cannot look at the frames says so. `release-check` passes only when the official runtime check passed for the output's version, every item passed, the captures exist inside the candidate, and the runtime files are byte for byte those that were checked.

## Delivery

`runtime/` (skeleton JSON, atlas, pages), `editor/` (the skeleton and part images for the Spine Editor), `art/` (part images, manifest, layered `.ora`), `preview/`, `qa/`, `build-report.json` and `motion-plan.json`. `preview/official/` holds the official runtime the page loads, with its licence: it is the licensed copy the build was given, for people who hold a Spine licence. Keep the job's `cut-plan.json`, `motion-brief.json` and painted patches for the next change. The target engine and device are accepted only by their own tests.
