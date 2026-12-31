# Frame a workbench, shape its props and check a grip

English | [简体中文](../../Cns/docs/world3d-workbench.md)

Use [World3D](world3d.md) to keep a workpiece and its case visible beside a panel and to build props from cross-sections. The [character atelier](world3d-assembly.md) example also measures the space between a hand, a sleeve and a prop. Each example runs on its own.

After building the engine, run `node tools/serve-example.mjs`. Open the paths below on that server. Select `backend=webgl2` or `backend=webgpu` to compare the same shot.

## Leave room for a panel

In `/examples/open-world/lab.html?name=camera-fit&width=1280&height=720&time=0`, add `&off=case`. The workpiece still fits, but part of the open case is outside the clear area. Include the case again and switch the panel to the left with `&on=left`. Try 1280 × 800 and 1464 × 600 as well. The sample supplies 20 points on the feet, shelf and lid. This shorter example protects just two additional points.

```js
import * as W from '@egret/engine/world3d';

const camera = W.createPerspectiveCamera3D({ fov: 44, aspect: 16 / 9, near: 0.09, far: 950 });
const shot = W.fitCamera3D(camera, {
  bounds: [21.27, 2.48, 26.12, 22.51, 4.07, 26.55],
  points: [[23.202, 2.339, 26.6055], [23.063, 2, 26.574]],
  direction: [0, -0.128, -1],
  visible: [-0.99, -0.995, -0.105, 0.99],
  padding: 0.035,
  maxDistance: 5
});
if (shot.fits) {
  camera.setPosition(...shot.position).lookAt(...shot.target);
  camera.updateViewMatrices();
} else {
  console.log(shot.reasons, shot.clipped);
}
```

`fitCamera3D(camera, options)` reads the projection parameters and zoom without moving the camera. Give `CameraFitOptions3D` a world-space box in minimum XYZ, maximum XYZ order. Each extra point is also in world space. The direction runs from eye to subject. The target moves in a plane through the centre of the box, perpendicular to that direction. If you supply `up`, pass it to `lookAt` too. The example applies the world pose to an unparented camera.

Use the same normalized device coordinates as `worldToScreenPoint`. The rectangle is `[left, bottom, right, top]` within −1 to 1, with Y up. Convert a pixel position measured from the top left to `[2*x/width - 1, 1 - 2*y/height]`. The optional `padding` shrinks each side in normalized units. For equal pixel margins, inset the rectangle in pixels before converting.

`CameraFit3D` reports the proposed position, target and distance even if the shot fails. The sample shows the limiting pose with `&on=limit`. An application can keep its original pose and examine the result.

| Result | What to check |
| --- | --- |
| `reasons` | `empty` means no area remains. `maxDistance` or `far` limits how far the camera can back away. An orthographic camera at fixed zoom can also run out of `width` or `height`. |
| `clipped` | Each `CameraClip3D` gives the failing edges or depth limits. For `point`, `index` refers to the input list. For `corner`, bits 1, 2 and 4 choose the high X, Y and Z of the box. |

`minDistance` and `maxDistance` bound the distance from eye to target. Leave a margin for matrix rounding. Malformed inputs and custom projections raise `WORLD3D_INPUT_INVALID`. The application handles transitions and checks for scenery blocking the subject.

## Build a prop from sections

Open `/examples/open-world/lab.html?name=loft`. The sack bends near the tie, the jar doubles back under its rim, and the hull has sharp chines. The three closed shapes use 104, 476 and 356 triangles respectively. They share one indexed geometry and material.

Call `createLoftGeometry3D(sections, options)` for one geometry. To combine parts, `appendLoft3D(builder, sections, options, part)` puts a transformed copy into the builder and releases the temporary geometry. It preserves vertex colours by default. Turn on `vertexColors` in the material to see them.

```js
import * as W from '@egret/engine/world3d';

const rings = [
  { center: [0, 0, 0], radius: [0.2, 0.15], color: 0xa47548 },
  { center: [0, 0.25, 0], radius: [0.26, 0.2], color: 0xdcb570 },
  { center: [0.06, 0.5, 0], radius: 0.05, color: 0x674323, hard: true },
  { center: [0.07, 0.55, 0], radius: 0.09, color: 0xc38f56 }
];
const builder = W.createGeometryBuilder3D();
for (const x of [-0.3, 0.3]) {
  W.appendLoft3D(builder, rings, { segments: 9 }, { position: [x, 0, 0] });
}
const pair = new W.Mesh3D(builder.build(), W.createStandardMaterial3D({ vertexColors: true }));
```

Each `LoftSection3D` has a three-coordinate centre and either a positive `radius` (one value or two semi-axes) or a simple counterclockwise `contour` of 2D points. Omit the repeated closing point. Match points by index from ring to ring. Choose `color` for the whole ring or `colors` for individual points. Set `hard` on an intermediate ring to split the normals there.

In `LoftGeometryOptions3D`, `axis` defaults to Y. The local contour axes for X, Y and Z are (Y, Z), (X, −Z) and (X, Y). The last centre must be farther along the axis than the first. Intermediate rings may turn back. Check that the resulting surface does not cross itself.

- Use 2–2048 rings with 3–256 points each and at most 65,536 input points in total. `segments` defaults to the first custom contour's length or 16. Every contour must have that many points.
- `hardCorners` takes the indices of lengthwise creases or `'all'`. `caps` accepts `'start'`, `'end'`, `'both'` (default) or `'none'`. Side U wraps at point zero. V runs from 0 to 1 in equal steps unless a ring supplies `v`.

## Check contact after posing the character

Open `/examples/open-world/lab.html?name=contact&time=2.56667`. Add `&on=inset` to move one cuff vertex inward at frame 17 of `tube`. The `tube-cuff` check should flag just that frame. Use `&on=wide` for the whole actor or `&off=check` to suspend measurement. Inspect `window.lab.context.contactReport()` after `window.lab.ready` resolves.

The checker lives in `examples/open-world/atelier/contact.mjs`. Run this example as a module from the repository root to measure four actions at 30 poses each.

```js
import * as W from '@egret/engine/world3d';
import { createContactStudy } from './examples/open-world/atelier/contact-study.mjs';

const study = createContactStudy(W, { debug: false });
try {
  for (let step; (step = study.pose()); ) study.check.sample(step);
  for (const row of study.check.report()) {
    console.log(row.id, row.status, row.samples, row.worst?.frame, row.worst?.gap);
  }
} finally {
  study.dispose();
}
```

For another pose, call `createContactCheck(W, { points, rules, debugRoot })` from that example module. Name a node with an optional local offset, or a skinned mesh and vertex index using the atelier's four weights. After animation and inverse kinematics, call `sample({ action, frame, time })` once per pose. Time is local to the action, in seconds over `[start, end)`.

Each rule names points `a` and `b`. The gap is their distance minus `radius` in world units, or in the units of `space` when given. Choose `xy` for planar distance or `x`, `y` or `z` for a signed component of A minus B. The allowed gap is `[min - overlap, max]`. The independent `contact` threshold counts nearby frames. A missing frame breaks the streak.

Read `report()` for sample counts, violations, the longest contact and the frame with the smallest margin. An unsampled rule is `untested`. Use `reset()` for a new take and `dispose()` to release debug markers. This measures selected points only. Review the picture for other collisions, occlusion and cloth motion.
