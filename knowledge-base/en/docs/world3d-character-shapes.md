# Shapes and surfaces for characters

English | [简体中文](../../Cns/docs/world3d-character-shapes.md)

[Models made in code](world3d-app.md) start from rounded parts joined smoothly. Four things a creature needs beyond that are described here: a body carried along a curve, a distance function of your own, a report of the parts too thin for the mesh, and surface materials that stay on a model that moves.

## Tails, horns and hair: `sdfSweep`

`sdfSweep(points, radius, options)` carries a round body along a smooth curve through the points. A tail made of capsules shows a knot at every joint. A sweep has none.

```js
import { sdfEllipsoid, sdfSweep, sdfUnion } from '@egret/engine/world3d';

const RED = 0xf0a040, WHITE = 0xffffff;
const tail = sdfSweep(
  [[0, 0.62, -0.62], [0, 0.6, -0.95], [0, 0.72, -1.28], [0, 1.02, -1.45], [0, 1.36, -1.36], [0, 1.58, -1.16]],
  [0.07, 0.13, 0.2, 0.23, 0.17, 0.02],
  { colors: [RED, RED, RED, RED, WHITE, WHITE] }
);
const fox = sdfUnion([sdfEllipsoid([0.24, 0.24, 0.5], { at: [0, 0.65, 0], color: RED }), tail], { smooth: 0.08 });
```

- **`points`**: 2 to 256 places. Two give a straight body. Two neighbours in the same place are refused.
- **`radius`**: one number, one a point, or `[start, end]`. Between points it changes smoothly by length and never swings past the values given. 0 comes to a point.
- **`aspect`**: the section's thickness as a share of its width, in the same three forms as `radius`. 1 is round. 0.3 is a flat lock of hair, an ear, a leaf or a ribbon.
- **`facing`**: the way the flat side looks where the curve starts. From there it is carried along the curve without twisting.
- **`colors`**: one colour a point, or `[start, end]`, blended by length. Use this or `color`, not both.
- `at`, `rotation`, `scale` and `color` work as on every other part. So do unions, cuts, mirrors, rigs and `sdfPattern`.

The distance outside a round sweep is exact, so `smooth` blends it into a body as evenly as a ball. That of a flattened one is usually within a thousandth of the sweep's size. Beside a bend tighter than its own width it can be a few hundredths too large, which the mesher leaves room for.

A sweep is measured piece by piece and skips the pieces far away, so a long curl costs little more than a short horn. A flattened one costs more than a round one: 40 locks of hair at resolution 64 took 1.6 s to mesh round and 2.8 s flattened, in Node on the development computer. Bake such a model with `tools/bake-models.mjs`.

## A distance function of your own: `sdfField`

`sdfField(distance, bounds, options)` makes a part from a function of x, y and z: negative inside, positive outside, in units of length. `bounds` is `[minX, minY, minZ, maxX, maxY, maxZ]`, and the shape has to lie within it.

```js
import { sdfField } from '@egret/engine/world3d';

const bead = sdfField(
  (x, y, z) => Math.hypot(x, y, z) - 0.3 - 0.02 * Math.sin(20 * y),
  [-0.35, -0.35, -0.35, 0.35, 0.35, 0.35],
  { slope: 1.4, color: (x, y) => (Math.sin(20 * y) > 0 ? 0xd04030 : 0xf0e0c0) }
);
```

- **`slope`**: the most the function changes over one unit of length. 1, the default, is a true distance. A formula that rises faster is divided by it, so that it blends and shades like the other parts.
- **`clip: true`**: cuts the shape off flat where it leaves its bounds, for a function that goes on for ever, such as a gyroid or a wavy floor.
- **`color`**: one colour, or a function of the point.

The function is tried on a grid when the shape is made. It throws `WORLD3D_INPUT_INVALID` and says where when the function

- gives something that is not a finite number;
- gives two answers for one point, as one with `Math.random()` does;
- jumps across the surface instead of passing through 0, as a function that only says inside or outside does;
- changes faster than its `slope` allows, with the slope that would pass;
- changes so slowly at the surface that nothing could be blended or shaded by it;
- changes many times faster far from the surface than on it, as a polynomial of a high degree does, with the limits to stop it at;
- reaches past its bounds without `clip`, or has no surface inside them.

The trial has 16 cells along the longest side, so it can miss a fault smaller than that. A value that is not a number met later, while the mesh is made, throws in the same way instead of leaving a hole. Outside its bounds the function is never called.

The shape holds your function, so it cannot be sent to a worker or saved. Save the mesh with `exportGlb3D` or `tools/bake-models.mjs`.

## Parts too thin for the mesh: `checkSdfGeometry3D`

The mesh is made on a grid of `resolution` cells along the longest side. A part thinner than a cell can pass between the corners of the grid. Then it is missing, or comes out as a string of beads, and the model's numbers look fine.

```js
import { checkSdfGeometry3D, createSdfGeometry3D, sdfCapsule, sdfSphere, sdfUnion } from '@egret/engine/world3d';

const cat = sdfUnion([sdfSphere(0.4), sdfCapsule([0.25, 0.1, 0.25], [0.55, 0.15, 0.4], 0.006)]);
const { thin, enough } = checkSdfGeometry3D(cat, { resolution: 64 });
// thin: [{ at: [0.52, 0.15, 0.39], thickness: 0.012, length: 0.29, resolution: 120 }], enough: 120
const geometry = createSdfGeometry3D(cat, { resolution: Math.min(192, enough) });
```

`thin` lists the parts the mesh would lose or break up, the longest first and at most 32, each with a place inside it, how thick and how long it is, and the `resolution` that holds it. A leaf or a strap that runs out into a sharp rim may need more to keep the rim, so look again with the new resolution. `enough` is the resolution that holds all of them. The highest allowed is 192; a part that needs more has to be thicker, or be a mesh of its own. `cell` is the size of a cell: a part 1.5 cells thick is held wherever it lies.

The function also takes a finished geometry and looks at the shape it was made from. It answers `undefined` for a geometry that did not come from `createSdfGeometry3D`, one loaded from a file among them. It usually takes less time than making the mesh; for a model of many thin sheets it can take twice as long.

Tips, edges and seams are not reported, although every one of them is thin where it ends. A stretch counts from three cells and a twenty-fifth of the model's longest side; a loose part counts whatever its size. A neck between two thick parts also counts when it is shorter, if the mesh breaks in two there; one of less than about three cells can still be missed.

`tools/model-preview.mjs` says the same in its `notes`:

```text
mesh loses or breaks up a part 0.02 thick and 0.68 long near [-0.8, 0.42, -0.08], thinner than its cells of 0.04: give it resolution: 145 or make it 0.06 thick
```

## Surfaces that stay on a model: `space: 'object'`

`createSurfaceMaterial3D` lays its pattern in the world, so the wall and the pillar beside it share one grain. A model that moves goes through that pattern: the grain slides over a thrown crate. With `space: 'object'` the pattern lies in the coordinates of the mesh's geometry and stays on it.

```js
import { createSurfaceMaterial3D } from '@egret/engine/world3d';

const wall = createSurfaceMaterial3D({ surface: 'wood' });
const crate = createSurfaceMaterial3D({ surface: 'wood', space: 'object' });
```

- The pattern moves, turns and grows with the mesh, with each instance of an `InstancedMesh3D`, and with a skinned or morphed model, where it is laid on the shape before the pose.
- `scale` counts pattern units in one unit of the geometry. A mesh twice as large shows a grain twice as large. Unequal scales stretch it.
- Each mesh has its own coordinates. Two meshes of one figure no longer share a pattern where they meet: merge their geometries, or make the figure one distance field. Every instance shows the same grain.
- A `BatchedMesh3D` lays the pattern in the coordinates of the batch, since the parts are placed before they reach the shader.
- A geometry whose positions are rewritten every frame, as cloth and rope are, moves through the pattern. Use a texture there.

Leave buildings and scenery on `'world'`, the default. Its shaders are unchanged.

A shader of your own reads the same coordinates with `objectSpace: true` in `createCustomShader3D`. Its fragment and normal hooks can then use `objectPosition`, `objectNormal` and `objectSlopeToWorld(slope, normal)`, under those names in GLSL and WGSL. Without the flag the names are absent and the program is the one it always was. [Custom materials](world3d.md#stylized-and-custom-materials) describes the hooks.

Both browser renderers draw these surfaces. Hosts outside the browser that do not run custom shaders draw the standard material without its pattern, in either space.

## What was checked

`tests/world3d/world3d-sdf-forms.test.mjs` checks the shapes in Node: that a sweep is as thick as asked at every point, that a flattened sweep is as smooth as a round one round a bend, that the distance to a flattened cone is exact, that no shape reaches past its bounds, that faulty functions are refused, and that thin rods and sheets at many angles are either held in one piece or reported.

`tools/verify-world3d.mjs` draws wood, brick and cloth in object space on both renderers. It moves, enlarges, instances, skins, morphs and mirrors the model and compares each picture with the model at rest. On 2026-12-22, in Edge 159 on Windows 11, the mean difference was at most 0.0002 of 255 levels, and at least 4 for the same surfaces laid in the world. The [shader census](shader-variant-census.md) of the same day compiled every new variant.

No phone, Safari, Firefox or native host was run.
