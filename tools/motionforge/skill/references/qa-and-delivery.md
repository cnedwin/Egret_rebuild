# Checks and delivery

## Technical checks (automatic)

| Check | Evidence |
| --- | --- |
| Official runtime | `qa/runtime.json`: the official Spine runtime of the output's version loads the rig and samples every clip at 30 Hz — no load error, no non-finite or turned-over triangle, the expected attachments and events. MotionForge's preview must agree with it within 1 % of the character's size. Without that runtime the candidate stays pending and cannot be released. |
| Rest pose | Every visible RGB value and every alpha value of the parts, composited, equals the source. |
| Mesh geometry | `qa/geometry.json`: every clip sampled at 30 and 60 Hz with MotionForge's own evaluator — no non-finite vertex, no weighted triangle turned over or collapsed, start and end distances from the idle's first pose for the clips that must start or end at rest. |
| Forearm width | `qa/forearm-width.json`: each cross-section's largest change against its rest width, and the cuff-weight fits tried. |
| Keys | `qa/keyframes.json`: keys and curves per track; dense, evenly spaced, curve-less tracks are flagged. |

A failed check stops the build with the clip, time, slot and triangle. Fix the plan and build again into a new folder.

## Visual review (by eye)

Open `preview/index.html` — it plays offline with no runtime to install. Review:

| Item | What to look at |
| --- | --- |
| `silhouette` | Outline and style at rest and at each clip's extremes. |
| `joins` | Shoulders, elbows, knees, hips and neck through full bends: no gap, no doubled part. Use the mesh overlay. |
| `overlap` | Hair, limbs and clothes in the right order with no crossing. |
| `timing` | Anticipation, action, follow-through; slowed to 0.25. |
| `continuity` | Loops played twice; every one-shot into idle and into each other; planted feet. |

Save frames with **Save frame**, put them under the candidate's `qa/`, and record each item in `qa/visual-review.json`:

```json
{ "status": "pass", "runtimeSha256": { "...": "copied from build-report.json" },
  "checks": { "joins": { "status": "pass", "note": "elbow at strike 0.42 s clean" }, "...": {} },
  "captures": [{ "clip": "strike", "time": 0.42, "file": "qa/strike-apex.png" }] }
```

Items you could not see stay `pending`. `release-check` passes only when the official runtime check passed for the output's version, every item passed, the captures exist, and the runtime files are byte for byte those that were checked.

## Delivery

`runtime/` (skeleton JSON, atlas, pages), `editor/` (the skeleton and part images for the Spine Editor, where licensed), `art/` (part images, manifest, layered `.ora`), `preview/`, `qa/`, `build-report.json` and `motion-plan.json`. Keep the job's `cut-plan.json`, `motion-brief.json` and painted patches for the next change. The target engine and device are accepted only by their own tests.
