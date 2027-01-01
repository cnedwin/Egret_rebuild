# A World3D game in one call

English | [简体中文](../../Cns/docs/world3d-app.md)

This page covers what most 3D games built their own: starting, models made in code, labels over the picture and a performance readout.

`createWorld3DApp` starts a 3D game on a canvas. It chooses the backend, makes an Engine on a World3D host, makes a renderer for a picture quality, runs the frame loop, and lowers the drawing resolution while frames are slow. It is exported by both `@egret/engine/webgl2/world3d` and `@egret/engine/webgpu/world3d`.

For a caller-owned renderer and a single Play clock, use [play3dAttached](play3d.md#keep-a-configured-world3d-renderer-and-use-the-play-clock) instead of creating a second World3DApp loop. It borrows the canvas, scene and camera and retains the game's renderer configuration.

**Verification.** Node checks cover backend selection, presets and resolution control. The original software-WebGL2 run covered fallback, geometry merging, markers, the statistics readout and overlay compositing. Windows Edge 157 on an RTX 5090 Laptop GPU and Fold7 Chrome on an Adreno 830 subsequently exercised app start, pause, resize and disposal, markers, skinned retargeting and instance range changes on WebGPU and WebGL2.

In the hardware check of baseline `c049bc38`, the ninth point light had no effect on a 128 × 65 WebGPU target even though selection reported it. A full-target comparison against the same light in the direct path confirmed this on Windows. The 128 × 64 control and both WebGL2 sizes retained the light. With fragment-space row assignment corrected, all 33,280 RGBA8 bytes at 128 × 65 matched the direct path on both devices. This is pixel and lifecycle evidence for the sampled scenes.

## Use

```js
import { createWorld3DApp } from '@egret/engine/webgl2/world3d';
import { Scene3D, createPerspectiveCamera3D } from '@egret/engine/world3d';

const app = await createWorld3DApp(canvas, {
  storedQuality: save.quality,
  onError: error => showTrouble(error),
  onDeviceLost: () => showNotice('Restarting the graphics device.'),
});
const scene = new Scene3D();
const camera = createPerspectiveCamera3D({ fov: 60 });
scene.addChild(camera);
app.show(scene, camera, { onUpdate: (seconds) => game.update(seconds) });
```

`app.show` replaces what was shown and starts the loop, which draws on every frame of the display: an app takes no `frameRate`, unlike [`play`](play.md#fewer-frames-a-second). `app.stop()` and `app.start()` pause and resume it. `app.dispose()` ends the loop, the view, the renderer and the Engine.

## Draw a static picture while loading

If the first interaction stalls on uploads, you can draw the opening view once before starting the loop. Both `@egret/engine/webgpu/world3d` and `@egret/engine/webgl2/world3d` export `prepareFirstFrame3D(renderer, scene, camera, signal?)`, which returns a `Promise<boolean>`. Existing games keep their startup path unless they call it.

The application loads the assets, poses the characters and sets up the lights, camera and effects. Use the intended pixel ratio and a perspective camera in this example. Call this function in place of the first `app.show` above. Give it exclusive use of the renderer, scene and camera until it settles.

```js
import { prepareFirstFrame3D } from '@egret/engine/webgpu/world3d';

async function openScene(app, scene, camera, pixelRatio, onUpdate, signal) {
  if (signal?.aborted) return false;
  const renderer = app.renderer;
  renderer.resizeToDisplaySize(pixelRatio);
  const { width, height } = renderer.renderSize ?? renderer.canvas;
  if (!width || !height) return false;
  camera.aspect = width / height;
  const drawn = await prepareFirstFrame3D(renderer, scene, camera, signal);
  if (!drawn || signal?.aborted) return false;
  app.show(scene, camera, { onUpdate });
  return true;
}
```

- Use [`renderer.preparePipelines(scene, camera)`](world3d-webgpu-pipeline-warmup.md) alone to prepare shaders without drawing. The helper awaits that call first. Even if it returns `false` because preparation is unavailable, the helper still tries one canvas draw.
- A real draw can upload geometry and textures, change the canvas and temporal history, run render hooks and update counters. The helper starts no game loop and advances no game clock. Keep simulation, input consumption and other gameplay changes out of render hooks.
- WebGL2 confirms submission only. WebGPU also awaits `device.queue.onSubmittedWorkDone()`, which can include earlier work on that queue. Neither result tells you when the player saw the picture.
- An optional `AbortSignal` lets you cancel. Cancellation or a changed device before drawing skips the draw and returns `false`. A refused draw also returns `false`. After the queue wait, the helper returns `true` only if the request is still active and the device is unchanged. Cancellation cannot undo a submission. Handle errors from preparation, rendering and the queue in the caller. They reject the promise.

Keep the loading screen or offer a retry if preparation fails. Compare time from launch to first input and check later frames too. This extra draw can lengthen loading, and later changes of resources or settings can still cause a stall.

## Spread work across loading frames

Call `await yieldPreparationFrame3D(signal)` between small CPU jobs. Both World3D web entries export it. It waits for the next animation callback and resumes in a later task. Several zero-delay timers alone can run in one desktop turn. A running job cannot be interrupted. The callback does not confirm scan-out. Suspended animation can stall the wait, so abort and handle rejection on exit.

On WebGPU, `WebGPURenderer3D.prepareSceneGeometry` stages vertex and index buffers in the drawing cache. Use the actual opening geometry. Keep the scene, camera, poses and layouts stable. Keep pipeline preparation and the real preview draw.

WebGPU `preparePipelines` also compiles the mip generation pipeline for the formats of ordinary 2D material maps that need generated levels. Sample the actual textures over several frames and check that the preview completed before leaving the loading screen. A count of prepared assets alone cannot confirm uploads.

```ts
// Use a WebGPURenderer3D. Keep drawing the loading picture independently.
await renderer.prepareSceneGeometry(scene, camera, {
  budgetMs: 2, maxBytesPerSlice: 2 * 1024 * 1024, maxPerSlice: 16, signal
})
```

- The example shows the default soft budgets. Allow 0.25 to 16 milliseconds, a positive integer number of bytes and 1 to 64 layouts per slice. On reaching any limit the next slice continues the job. A single geometry or layout can exceed a limit. A custom `yieldFrame` should return a promise for a cancellable frame boundary.
- Preparation may update matrices and bounds. Potential shadow casters and instancing layouts can require more geometry than the final view uses. No simulation, draw hooks or draws run. Material textures, instance data and extension views need separate preparation. Completion does not wait for GPU idle.
- Aborting, replacing the device or failing preparation rejects the promise. Existing buffers follow the normal geometry lifetime. Prepare again after device restoration. On WebGL2 keep using the explicit `prepareGeometries` list.
- Compare loading duration, total bytes written, peak interval, first real interaction and device memory. Narrow the input or skip this step if the cost outweighs the benefit.

## Backend

`backend` is `webgl2` or `webgpu`. Without it the address decides: `?backend=webgpu` asks for WebGPU, anything else gives WebGL2. When WebGPU is asked for and the browser offers no adapter, WebGL2 draws instead and `app.fellBack` is true. So it does when reading `navigator.gpu` throws, when the adapter or the renderer's device is not given within three seconds each, and when the WebGPU renderer fails before it takes the canvas, because its device is refused or the canvas gives it no context. A failure after the renderer has taken the canvas is the call's failure, since that canvas can no longer be given to WebGL2. `pickWorld3DBackend(query, fallback)` gives the same choice to a page that makes its own renderer.

## Quality

`quality` is `low`, `medium`, `high` or `auto` (the default). `auto` reads, in order:

1. the address's `?quality=`;
2. `storedQuality`, a choice the player made before;
3. Device hints select `low` for software rendering or a coarse pointer, `medium` for reported memory up to 4 GB and `high` otherwise. Neither the canvas nor the viewport dimensions select a tier. `shortSide` is accepted for compatibility and ignored.

`pickWorld3DQuality(hints)` gives the same answer when its `softwareRenderer` hint is `isSoftwareRendered3D()`, which the app asks for you.

| Quality | Pixel ratio | Canvas antialias | Shadows | Post-processing | Scene edges |
| --- | --- | --- | --- | --- | --- |
| `low` | 1 | off | off | off | none |
| `medium` | 1.5 | on | on, 2048 atlas | bloom | FXAA |
| `high` | 2 | on | on, 4096 atlas | bloom and ambient occlusion | multisampled, up to 4 samples |

`WORLD3D_QUALITY_PRESETS` holds the table; its `msaa` and `fxaa` fields set the last column. `app.setQuality(quality)` applies another row's shadows, post-processing, scene edges and pixel ratio. Canvas antialiasing and the shadow atlas size are fixed when the renderer is made; canvas multisampling applies only while post-processing is off. `high` multisamples the post-processed scene, which keeps geometry edges sharp where FXAA blurs them, and leaves FXAA off. `medium` keeps FXAA: a 4-sample half-float scene takes about four times the memory of a single-sampled one, and `medium` is meant for computers with 4 GB or less. A device that gives no multisampled format draws `high` single-sampled with FXAA in its place, and `renderer.info.postSamples` stays 1. A game may still set any other `renderer.postProcess` field itself after starting.

### Automatic changes during play

The standard `createWorld3DApp` and browser `play3d` loops need no setup. The initial preset is a starting point. `app.quality` reports the current tier. The app measures the display intervals between drawn frames independently of simulation speed. Pauses, a hidden page, a clock restart, a different scene or frames refused during a device loss break the measurement window. Manual ticks do not switch tiers.

| Browser profile | Sustained draw pressure below 45 FPS to drop one tier | At least 57 FPS at full resolution scale to rise one tier |
| --- | --- | --- |
| Desktop, including a desktop web shell | 3 seconds | 8 seconds |
| Coarse pointer or mobile Apple WebKit | 2 seconds | 10 seconds |

These are policy thresholds measured in whole windows, not promised frame rates. Automatic resolution and detail take turns. The app includes the input and simulation time from the separate `play3d` clock in the update cost. When most updates alone consume the 60 Hz budget, both stay put unless an independent GPU overrun is observed. CPU submission time is recorded separately. During pressure the app can request up to two asynchronous GPU samples per second through the existing renderer. Missing, late or disjoint samples carry no GPU evidence.

For mixed work, uncertain timing or sustained rates from 45 to below 54 FPS, the app can try a single 0.1 reduction of scene scale. Two subsequent windows must improve mean frame time by at least 5% to keep the change. Otherwise the app restores the previous scale and suspends new scale trials for 30 windows. A later sustained severe draw load can still adjust the tier. Switching the camera or resizing the presentation starts a new observation window. A promotion that fails within six windows delays another attempt for 30 windows. Software rendering stays at `low`. With reported memory of 4 GB or less, automatic selection stops at `medium`. The display size is constrained proportionally by the engine and graphics device limits, including after restoration.

An explicit tier in the options, URL or saved settings locks tier changes. So does `app.setQuality`, even with the current value. These choices still permit dynamic resolution. Disabling or customizing `dynamicResolution` leaves tier selection to the game. In automatic mode, writes to the shadow and post-processing switches take precedence over presets, including writes of the current value. Strengths alone do not activate a pass. For mobile native games see [RSDK](rsdk-native-full-runtime.md).

### Inspect automatic changes

When more than 60% of a complete GPU interval is post-processing, and such samples account for most of the over-budget window's GPU readings, the app first tries one lower effects tier. Model detail, the base preset and scene scale stay put. The same two-window, 5% improvement rule applies. Missing pass times or a broken timer cannot authorize this choice. Explicit settings still win.

Open Wing’s stage performance panel to inspect the base tier, drawing scale, automatic effects tier and last decision. An app exposes `qualityStats` on demand after a full foreground window. It gives mean frame spacing, CPU update and submission times, the mean of available sparse GPU samples and the last trial outcome with before and after times in milliseconds. The readings overlap and must not be added. A dash means a reading is missing. A fixed choice or interrupted window clears the snapshot. A Wing installation with an older bundled engine can show only the available tier and scale. Neither preview nor export needs new game code.

### Detail in the automatic browser loop

The standard WebGL2 and WebGPU apps use the same timing windows for scene detail. A tier change takes effect on the next draw. No extra loop, asset conversion or quality settings are required.

| Existing work | High | Medium | Low |
| --- | --- | --- | --- |
| Distance multiplier for built-in model and terrain LOD | 1 | 1.25 | 1.6 |
| Maximum number of finest mip levels skipped | 0 | 1 | 2 |
| Calls per refresh of a small, stable planar reflection | 1 | 2 | 4 |
| Default shadow tile edge outside protected regions | Full quarter | Up to 512 | Up to 256 |
| Default bloom levels when bloom runs | 5 | 3 | 2 |

- The engine estimates the fraction of the view height covered by a model or terrain chunk. Objects covering at least half the height retain their authored detail until they fall below 45%. Each camera keeps its own history. Drawing at a lower pixel count does not shrink this estimate. In `play3d`, registering `onTap` or following a thing also protects its subtree.
- Protected objects use the original `Lod3D` thresholds and hysteresis. Other eligible models use the multiplier for distance or its inverse for projected size. Distance groups without a simple first mesh keep their authored thresholds. A secondary camera selects its own level without changing the main view’s selection. Terrain uses existing chunk levels and retains the authored bias.
- Linear mipmapped material textures retain at least 256 texels on the shorter side when skipping levels. Only available levels are sampled. The original image stays in place. Only [recoverable compressed chains under memory pressure](world3d-residency.md#automatic-texture-residency) can switch to smaller GPU allocations. Before batching, a protected visible mesh reserves full sampling for its material throughout that view. Canvas and video textures also retain their sampling. Unlit, transparent, cutout, billboard, screen-space, transmissive and custom shader materials keep their sampling, as do nearest filtering and anisotropy above 1.
- Automatic mirror reuse requires an unchanged view and projection. For a populated scene, only a single known Standard receiver in `hidden` with projected bounds below a quarter of the view can qualify. The mirror records up to 64 nodes during its ordinary list build. Movement, changes to visible materials or lighting, an override, unsupported animated content or a larger scene require a new draw. The check includes built-in vertex and index stream revisions, scalar and colour edits, and background cube revisions. Call `touch()` on each edited attribute, including the index when its contents change. The mirror checks revisions without scanning vertex or pixel data. A reflected material that samples a render target requires a fresh draw. For changes outside these observations, call `mirror.invalidate()`. Assigning `mirror.interval`, even 1, owns the cadence.
- The browser retains its initial atlas allocation. When shadows run, protected visible casters preserve the main view’s near tiles through their depth range. Farther cascades may use smaller tiles. The viewport and cascade stabilization use the same tile edge. A positive `light.shadow.mapSize` keeps its existing cap. A wide filter retains a larger tile if needed. An explicit `postProcess.bloomLevels` wins even if equal to the current value. Disabled effects stay off.
- Fixed quality, including `app.setQuality(app.quality)`, and standalone renderers use the original detail rules. A fixed low preset can still turn off shadows and post-processing. The HUD, gameplay and source assets do not change.

For a local check after building, run `node tests/world3d/world3d-priority-browser.mjs <absolute-Playwright-index.mjs> <new-absolute-output-directory>`. It reads WebGL2 and WebGPU pixels on headless Edge, checks the model, material and mirror choices, and runs a separate desktop `play3d` update load of 38 ms for seven seconds. It requires hardware rendering and a desktop profile that starts at `high`. The results cover the tested views and update load only.

## Drawing resolution

Fixed presets and standalone resolution controllers use the independent policy below. Passing `dynamicResolution: false` disables resolution changes. When the smoothed rate stays below 45 frames a second for 1.5 seconds, the share of the pixel ratio drops by 0.15, down to 0.6. When it stays above 57 for 6 seconds, the share climbs back. `app.resolutionScale` gives the share in use. The thresholds are options of `dynamicResolution`. `createDynamicResolution3D(options)` gives the same controller to a page that drives its own loop: call `update(seconds)` each frame and multiply the pixel ratio by the share it returns.

On a page canvas in mobile Apple WebKit, the default `presentationResize: 'auto'` uses stable WebGL2 canvas presentation; adaptive drawing resolution remains enabled and changes `app.renderer.renderSize`. It does not force a fixed rendering resolution. The app uses that size for camera aspect, including orientation changes. Use `presentationResize: 'stable'` to request this policy on another host, or `presentationResize: 'direct'` to opt into backing-canvas resizes. WebGPU and OffscreenCanvas in auto mode are unchanged. See [World3D renderers](world3d.md#stable-webgl2-canvas-presentation) for its constraints and the extra GPU pass when the drawing size differs.


## Models made in code

`createGeometryBuilder3D()` puts many placed, coloured parts into one geometry, so a truck made of boxes or a field of stones draws in one call.

```js
import { createBoxGeometry3D, createCylinderGeometry3D, createGeometryBuilder3D, createStandardMaterial3D, Mesh3D } from '@egret/engine/world3d';

const truck = createGeometryBuilder3D()
  .add(createBoxGeometry3D({ width: 2, height: 1, depth: 1.6 }), { position: [0, 1, 0], color: 0x4b5d3a })
  .add(createCylinderGeometry3D({ radiusTop: 0.4, radiusBottom: 0.4, height: 0.3 }), { position: [0.7, 0.4, 0.85], rotation: [Math.PI / 2, 0, 0], color: 0x1a1a1a })
  .build();
scene.addChild(new Mesh3D(truck, createStandardMaterial3D({ vertexColors: true })));
```

A part is placed by `position`, `rotation` (Euler radians) or `quaternion`, and `scale`, or by a `matrix`. `color` is a hex colour as seen on screen or linear RGB; it is written into the vertex colours as linear values, so the material needs `vertexColors: true`. `keepColors` multiplies colours the part already has. A mirrored part keeps its triangles facing out. The merged geometry has positions, normals, colours and, when every part has them, texture coordinates. `linearColor3D(hex)` gives the linear values of a hex colour for vertex colours written by hand.

## Models shaped from distance fields

Boxes pushed through each other read as boxes. For a creature, a prop, a building or a plant, describe the shape as rounded parts joined smoothly, and let the engine make the mesh: `createSdfGeometry3D(shape, options)` turns a shape built from `sdf*` calls into one coloured mesh with smooth normals, colours blended where parts meet, and the shade of creases and hollows baked into its vertex colours.

```js
import { createSdfGeometry3D, createStandardMaterial3D, Mesh3D, sdfCapsule, sdfEllipsoid, sdfMirror, sdfSphere, sdfSubtract, sdfUnion } from '@egret/engine/world3d';

const fur = 0xf0a040;
const body = sdfUnion([
  sdfEllipsoid([0.6, 0.5, 0.72], { color: fur }),
  sdfSphere(0.42, { at: [0, 0.55, 0.55], color: fur }),
  sdfMirror(sdfEllipsoid([0.1, 0.22, 0.06], { at: [0.25, 0.98, 0.45], rotation: [0, 0, -0.4], color: fur })), // ears
  sdfMirror(sdfCapsule([0.3, -0.2, 0.3], [0.33, -0.62, 0.36], 0.14, { radiusEnd: 0.11, color: fur })), // front legs
  sdfEllipsoid([0.2, 0.14, 0.14], { at: [0, 0.45, 0.9], color: 0xfff0dd }) // muzzle
], { smooth: 0.1 });
const mouth = sdfSubtract(body, sdfEllipsoid([0.1, 0.03, 0.1], { at: [0, 0.37, 1.0], color: 0x6a1a1a }), { smooth: 0.02 });
const face = sdfUnion([mouth, sdfMirror(sdfSphere(0.07, { at: [0.17, 0.68, 0.9], color: 0x111111 }))], { smooth: 0.01 }); // eyes stay crisp
const critter = new Mesh3D(createSdfGeometry3D(face, { variation: { amount: 0.06 } }), createStandardMaterial3D({ vertexColors: true, roughness: 0.75 }));
```

Parts: `sdfSphere(radius)`, `sdfBox([w, h, d], { round })`, `sdfEllipsoid([rx, ry, rz])`, `sdfCapsule(from, to, radius, { radiusEnd })` for straight limbs, `sdfSweep(points, radius, { aspect, facing, colors })` for tails, horns and hair, `sdfCylinder(radius, height, { round })`, `sdfCone(bottom, top, height)` and `sdfTorus(radius, tube)`; `sdfField(distance, bounds, { slope, clip })` takes a formula of your own (see [shapes for characters](world3d-character-shapes.md); engine 7.3.2 and older have neither `sdfSweep` nor `sdfField`). Each takes `at`, `rotation` (Euler radians), a single `scale` and a `color`; a part without a colour takes its group's. Joins: `sdfUnion(parts, { smooth })` blends parts over `smooth` units, `sdfSubtract(base, cuts, { smooth })` carves (a cut with a colour paints its hollow, as the inside of a mouth), `sdfIntersect(parts)` keeps what they share (parts with a colour paint it, cut faces included; a part without one only cuts), and `sdfMirror(part, { axis })` makes the pair of an eye, ear or leg. `sdfRound(shape, r)` grows and rounds, `sdfShell(shape, t)` hollows, and `sdfDisplace(shape, { amount, frequency, seed })` roughens rocks, bark and earth. A group takes the same `at`, `rotation`, `scale` and `color`, so a limb built of parts is placed as one. `shape.distance(x, y, z)` stays useful in play, for a hit test against the model.

Mesh options: `resolution` (cells along the longest side, 64 unless given, 8 to 192), `triangles` (at most this many, 8000 unless given; 0 keeps all), `occlusion` (how dark creases get, 0.7 unless given), `occlusionRadius`, `variation` ({ `amount`, `frequency`, `seed` }, uneven brightness so a big part is not one flat tone) and `color` for parts with none. `sharp: true` keeps hard surfaces hard: each vertex goes where the planes of the surface around it meet (dual contouring) and normals split where faces meet at more than 40 degrees (or the angle given), so crates, walls, roofs, weapons and machines keep their corners and edges shade as edges; leave it off for creatures and plants. Make models once at setup: at the defaults a model takes a few hundred milliseconds. Keep a separate group with a small `smooth` for eyes, buttons and other details that must not melt into what they sit on.

`simplifyGeometry3D(geometry, { triangles | ratio, maxError })` brings any indexed triangle geometry down to a budget, a generated or scanned model or a far level of detail. It collapses the cheapest edges first by the quadric error metric, refuses collapses that would turn a triangle over or pinch the surface, keeps vertices on open edges and texture seams where they are, keeps each vertex's own attributes and the geometry's material groups, and returns `{ geometry, before, after, error }`. Geometries with morph targets are refused.

Two more parts come from outlines. `sdfLathe(profile, { round })` turns a closed outline of [radius, height] points about the y axis: vases, bottles, pillars, bells, lamp posts. `sdfExtrude(outline, depth, { round })` pushes a closed outline of [x, y] points `depth` deep along z: signs, gables, blades, stars, cut-out shapes.

`sdfPattern(shape, { kind, color, frequency, amount, axis, size, from, to, seed })` paints over a shape's colours without moving its surface: `'spots'` (a coat, a toadstool), `'stripes'` across `axis` (a tiger, planks, layers of rock), `'noise'` patches (moss, dirt, a mottled skin) and `'gradient'` along `axis` from `from` to `to` (darker feet, moss creeping up a wall). Patterns live in the vertex colours, so keep `frequency` to a few per unit. The mesh option `edges: { amount, color }` lights the outer edges, as on worn wood or chipped paint; without `color` each part's edges take a lighter shade of it. The simplifier weighs vertex colours, so a painted edge keeps its line when triangles are taken away.

`exportGlb3D(geometryOrObject)` writes a model as the bytes of a .glb: geometry, materials with their textures, skins, morph targets, instances, cameras, lights and the node tree, and the clips given in `animations`. `onLoss` hears, a sentence each, of what a .glb cannot hold, such as shaders of your own, lines and particles; see [Writing a .glb](world3d.md#writing-a-glb). Save a model made in code once and load it with `loadGltf3D` after, or open it in Blender.

In a checkout, `node tools/model-preview.mjs <absolute Playwright index.mjs> <model.mjs> <picture.png> [--glb <model.glb>]` draws a model from four sides in a headless browser and writes one picture of the four, with its triangles, vertices, size and the time it took to make. The module's default export makes the model from the exports of `@egret/engine/world3d` and returns a shape, a geometry or an object; `export const meshOptions` gives the mesh options of a shape. Look at the picture after each change to a model: proportions, a part painted the wrong colour or a detail that melted show there and not in the code.

A checkout's model library, `examples/models`, has twenty-four such models, animals, people, buildings, plants and props, each checked from four sides, with the lessons making them taught. Start a new model from the nearest one.

`createSdfLod3D(shape, options)` makes a model in levels of detail, a `Lod3D` that shows the full mesh near the camera and simpler ones further off, each simplified from the one before: unless `levels` ([triangles, distance] pairs) says otherwise, a quarter of the triangles beyond 12 times the model's size and a sixteenth beyond 30 times. A scene of many trees or rocks draws far fewer triangles.

Making a model takes a few hundred milliseconds. `node tools/bake-models.mjs <models folder or model.mjs ...> <new output folder>` makes them ahead of time, in Node with no browser, and writes each as a .glb: the 24 models of the library bake in about 16 seconds and then load with `loadGltf3D` in about 50 milliseconds together. A module that exports `rig` is written with its bones, skin and clips: play `asset.animations` with an `AnimationMixer3D` on `asset.scene`.

`createSurfaceMaterial3D({ surface, scale, strength, bump, space, ...standard options })` draws a surface between the vertices, in colour and in relief: `'wood'`, `'stone'`, `'brick'`, `'plaster'`, `'metal'`, `'cloth'` or `'bark'`. It is a standard material (vertex colours on unless `vertexColors: false`) whose shader computes the pattern from the position, projected from the three axes, so it needs no texture and no texture coordinates and is as fine as the pixels rather than the triangles. `scale` is pattern units per world unit (each surface has its own), `strength` how much it darkens and lightens (0.5), `bump` how deep the relief looks (0.5). The pattern is laid in the world unless you say `space: 'object'`, which [keeps it on a model that moves](world3d-character-shapes.md#surfaces-that-stay-on-a-model-space-object) and which engine 7.3.2 and older ignore. Both WebGL2 and WebGPU draw it. A library model that exports `surface` (the crate, barrel, chest and signpost in wood, the cottage in plaster, the well and the watchtower in stone) is drawn with it in the gallery and the preview.

The model preview also lists `notes`: a mesh in several pieces (a part floating loose, too thin to join, or a hollow sealed inside), parts thinner than the grid with the `resolution` that holds them, a model sunk below y = 0 or floating above it, and one slow to make. Every model of the library is one piece; the check found a dog's tail floating, a door slab loose in its doorway and a well sealed under a lid.

## Models that move

`createSdfRig3D(shape, bones, options)` makes a model from distance fields move. Each bone names the joint it turns at (`at`), the bone it hangs from (`parent`), and the parts it moves; every vertex of the mesh follows the bones whose parts are nearest, up to four, so the skin bends at a joint instead of tearing. `mirror: 'x'` makes a pair from one side, `name.L` on +x and `name.R`. The parts only guide the weights: they can be the shapes the model was built from or simpler shapes near them. The options are those of `createSdfGeometry3D`, with `material` and `blend` (how far a joint's skin is shared between its bones, a fiftieth of the model's size unless given).

```js
const leg = sdfCapsule([0.08, 0.3, 0], [0.09, 0.08, 0.01], 0.06);
const rig = createSdfRig3D(villagerShape, [
  { name: 'body', at: [0, 0.34, 0], parts: torso },
  { name: 'head', parent: 'body', at: [0, 0.74, 0], parts: head },
  { name: 'leg', parent: 'body', at: [0.08, 0.3, 0], parts: leg, mirror: 'x' }
]);
const walk = rig.clip('walk', 0.8, {
  'leg.L': [[0, [0.5, 0, 0]], [0.4, [-0.5, 0, 0]], [0.8, [0.5, 0, 0]]],
  'leg.R': [[0, [-0.5, 0, 0]], [0.4, [0.5, 0, 0]], [0.8, [-0.5, 0, 0]]],
  body: [[0, [0, 0, 0]], [0.2, [0, 0, 0], [0, 0.025, 0]], [0.4, [0, 0, 0]]]
});
scene.addChild(rig.root);
rig.play(walk);
// each frame: rig.update(seconds)
```

`rig.clip(name, duration, poses)` turns poses of named bones into a clip: each key is a time, Euler angles in radians from the bone's rest pose, and optionally an offset from where it rests. A clip loops cleanly when each bone's last key equals its first. `rig.play(clip, fade)` fades from what was playing (0.2 seconds unless given); `rig.update(seconds)` moves it on. `rig.root` holds the bones and the skinned `rig.mesh`; move it to move the model. `rig.bones` gives each bone by name, for a hand to hold a sword or a head to turn toward the player. In the model library, the villager and the fox have rigs: `rig(W)` returns one with `clips`.

## Labels and markers over the picture

The interface of a 3D game is usually page elements over the canvas. `createScreenMarkers3D({ container, camera })` keeps such elements on scene points.

```js
const markers = createScreenMarkers3D({ container: hud, camera });
markers.add(nameTag, { target: enemy, offset: [0, 2.1, 0], maxDistance: 40 });
markers.add(objective, { target: [120, 0, -40], clampToEdge: true, margin: 32 });
// each frame, after the camera moved
markers.update();
```

An element is moved with a CSS transform, so give it `position: absolute; left: 0; top: 0`. A marker hides while its target is behind the camera or beyond `maxDistance`. With `clampToEdge` it stays at the edge of the screen instead, gets `data-on-edge`, and `marker.angle` gives the direction for an arrow. `projectToViewport3D(camera, point, width, height)` gives the same projection to code that draws its own markers.

### Native markers in a World3D overlay

Use the same projection with native display objects when a game already has a `World3DOverlay`. Pass the actual 3D canvas as well as the overlay: a point in the scene's CSS viewport is not necessarily a point in the overlay's logical stage (for example, with `contain`, `cover` or a separate `uiScale`).

```js
import { Sprite } from '@egret/engine';
import { createOverlayScreenMarkers3D } from '@egret/engine/webgl2/world3d';

const marks = createOverlayScreenMarkers3D({ overlay: ui, sceneCanvas: canvas, camera });
const icon = new Sprite();
icon.graphics.beginFill(0xe8b65a).drawCircle(0, 0, 14).endFill();
const goal = marks.add(icon, {
  target: enemy, offset: [0, 2.1, 0],
  area: 'safe', clampToEdge: true,
  margin: { left: 12, top: 8, right: 16, bottom: 16 },
  anchor: { x: 0.5, y: 0.5 }, extent: { width: 32, height: 32 }
});
// After updating the camera, before drawing the overlay:
marks.update();
goal.setVisible(false);         // a pooled marker can wait without new display allocation
goal.retarget([120, 0, -40]);
goal.setVisible(true);          // the next update places it
```

- The default area is `'safe'`: the overlay's live safe rectangle intersected with the part shared by the actual scene and overlay canvases. `'screen'` uses that visible intersection without the safe inset. A margin is one number or independent sides in CSS pixels, zero by default; `extent` is a minimum footprint in **stage units**. The actual measured display bounds (including its own scale, rotation and children) always take precedence over a smaller extent.
- The normalised anchor (default centre) is where the world point attaches to the artwork's bounds. A non-clamping marker hides if its footprint would leave the selected area. A clamping marker follows the scene-centre ray to a feasible edge, including behind-camera targets. A marker too large to fit or beyond `maxDistance` hides even with clamping. A target directly behind the camera uses the lower edge. `marker.point.x/y` are overlay stage coordinates; `onScreen`, `inFront` and depth still describe the original scene projection. `angle` is in the scene canvas's coordinate system, in radians.
- The display must be live and unparented when added. The layer borrows it in an engine display holder, preserving its own transform, children, visibility and cleanup ownership; `marker.visible` reports the layer's placement, not additional visibility rules in the caller's artwork. By default each marker ignores pointer input, even when an artwork child was interactive. Create the layer before HUD widgets when the HUD should draw above markers. No DOM marker layer or second projection is needed.
- Call `update()` after a camera or screen change; no extra clock is started. `marker.dispose()` and `marks.dispose()` detach the artwork without disposing it; closing the overlay retires the layer automatically (the overlay's own scope then disposes the displays it owns). Retargeting and visibility changes reuse the same holder. A display reclaimed or disposed by its caller is removed from the marker layer on its next update. The existing HTMLElement helper and its margin defaults are unchanged.

Public behaviour checks are in `tests/world3d/world3d-native-markers.test.mjs`; the actual-browser fixture is `node tests/world3d/world3d-native-markers-browser.mjs <absolute Playwright index.mjs> [webgl2|webgpu|both]`. It uses a real overlay, camera, rendered native targets, pointer delivery and live viewport changes; it is not a 3D GPU timing or physical-phone qualification.


### Interactive native markers on an attached Play or an overlay

`createNativeScreenMarkers3D` is the same layer with an existing native host: use `game: play.browser, canvas: play.canvas, parent: play.ui` in a `play3dAttached` game, or keep `createOverlayScreenMarkers3D({ overlay, sceneCanvas, camera, semantics })` in a standalone overlay. Always create the marker layer beneath later foreground HUD displays. The optional `parent` must be attached to the native stage and have a translation-only world transform (the Play UI layer qualifies); the layer compensates that translation on each update. Coordinates are still **native stage** units. A later foreground control wins a real stage hit; promoting a marker within its layer never raises the layer above foreground UI. A detached or unsupported parent transform makes markers hide on update.

```js
import { createNativeScreenMarkers3D } from '@egret/engine/webgl2/world3d';
const marks = createNativeScreenMarkers3D({
  game: play.browser, canvas: play.canvas, parent: play.ui, sceneCanvas, camera, semantics
});
const town = marks.add(townArt, {
  target: townPosition, // also accepts a three-element Float32Array / Float64Array
  interaction: {
    id: 'town-slot-1', name: () => selectedTown.name,
    minHitSize: 44, onActivate: () => openTown(selectedTown),
    // Attached Play's own tab/keyboard navigation is still on managed views.
    onFocus: () => roster.focus('town-row-1')
  }
});
marks.update((candidates, frame) => {
  for (const c of candidates) {
    if (overlapsHud(c.rect)) c.hide();
    else if (c.marker === town) c.toFront();
  }
});
// Use the actual native hit target for hover, rather than another rectangle hit-test:
const hovered = marks.hitTest(stageX, stageY);
```

- Opt in with `interaction`; otherwise even interactive descendants remain pointer-transparent. The native tap admission shares `createActionControl`, including a canceled/dragged press, or a release newly covered by foreground UI, not being an activation. The default physical hit footprint is at least 44×44 CSS px; use `minHitSize` to change it (number or width/height in CSS px). The hit footprint is included in safe/edge placement. Use `marker.setInteractive(false)` to keep artwork drawn without taking hits, `setVisible(false)` to hide it, and `retarget` to reuse it; these retire unfinished activations. Dispose the marker/layer before retiring a caller-owned parent; artwork is borrowed, not disposed by the layer.
- Supply the same `UiSemantics` tree as the rest of the UI. An interactive marker publishes a named button with the actual stage hit rectangle and a single activation path; IDs must be unique in the supplied tree. Names can follow the pooled entity. A standalone overlay's native keyboard targets use its existing keyboard input and standard Enter/Space bindings. Attached Play deliberately does not create a second keyboard input: `onFocus` delegates to a managed view's real focus (as above). Raw Play markers are not independent Tab stops. If a modal does not cover a marker's painted/hit region, hide or disable the underlying marker actions as part of the application's modal state; semantic modals already make exterior semantic actions inert.
- For large logical sets, call `const frame = marks.projectFrame()` once **before** allocating/rebinding a visible pool. It is undefined until both canvases have nonzero geometry. Read `frame.screen`, `frame.safe`, and `frame.unitsPerCssPixel.{x,y}`; call `frame.project(target, offset?, reusableOutput?)` for every logical candidate. It returns stage x/y, depth, onScreen, inFront and world distance from the camera. Convert to Play design units with `play.fromStage` only if needed. The captured camera and geometry are for synchronous use in that frame.
- `update(resolve)` optionally supplies feasible display candidates after standard projection, with `marker`, `rawPoint`, allocated footprint `rect`, `place(stageX,stageY)` (false when outside the feasible selected area), `hide()`, and `toFront()`. A resolver can apply game-specific priority, HUD avoidance and limited visible pools; no extra clocks or DOM inputs are installed. Placement overrides last only until the next update. Candidate operations are frame-local; do not retain them. `hitTest` follows the **actual** native stage hit, not a second geometric guess, and respects the foreground order.

For a resolver that redirects, hides or raises markers every frame, opt in with `marks.update(resolve, { deferredPlacement: true })`. The candidate's `rawPoint` and `rect` describe the current frame and its planned anchor, while `marker.point`, `marker.visible` and actual stage hits continue to describe the committed display until the call returns. A feasible `place` updates the plan; an infeasible one leaves it unchanged; `hide` and `toFront` also plan their final result. Only the final position, visibility, hit area, action and order are committed after the synchronous resolver and dynamic action-name validation succeed. This avoids dirtying an on-demand stage when the same default projection is redirected to the same final placement on every frame. If the resolver throws, discard its placement plan and propagate the error. Explicit marker lifecycle calls remain immediate: retirement, retargeting or a visibility change invalidates that marker's old plan; a subsequent update places the new target. Nested updates during a deferred placement are refused; escaped candidates cannot act after the resolver returns. The original call without this option stays immediate. Measure actual retained/submitted frames when other display content also changes.

The interactive browser fixture `node tests/world3d/world3d-marker-interaction-browser.mjs <absolute Playwright index.mjs>` verifies a standalone overlay and a real attached Play host: touch admission, semantic projection, existing keyboard/managed focus, foreground admission, orientation, stable pooled name and disposal. Browser touch emulation is not a physical handset.

## The engine's 2D interface over the scene

Browser `createWorld3DOverlay` rounds up the displayed pixels per stage unit at startup within a budget of about 5.5 million canvas pixels. Stretch uses the greater axis scale. A planned stage accounts for its actual size and `uiScale`. An explicit `pixelRatio` wins. Give the canvas a measurable size before startup. The initial budget allows for a turn of the screen. Resizing updates placement and layout while keeping that density. Scene quality, input and stage coordinates keep their existing rules.

```js
import { createWorld3DApp, createWorld3DOverlay } from '@egret/engine/webgl2/world3d';
import { Sprite } from '@egret/engine';

const app = await createWorld3DApp(canvas);
const ui = await createWorld3DOverlay(canvas, { width: 1280, height: 720 });
const pause = new Sprite();
pause.graphics.beginFill(0x203040).drawRect(0, 0, 120, 48).endFill();
pause.touchEnabled = true;
ui.game.stage.addChild(pause);
```

`createWorld3DOverlay` lays a transparent canvas exactly over the 3D canvas, which must sit in a positioned parent, and starts a 2D game on it with `createBrowserGame`. Menus, bars, text, bitmap buttons and the `ui` controls then draw with the engine's 2D stage on top of the scene. The overlay follows the 3D canvas's box as the page resizes. By default it stretches its stage over that box, which squashes the interface when a phone turns; `fit: 'contain'` keeps the stage's shape, as large as fits and centred, and `fit: 'cover'` keeps its shape and fills the box, its edges cut off by the parent. `overlay.box` says where the stage is now and its scale in CSS pixels per unit. With these three the stage's own `width` and `height` stay as made.

An interface that should reach every edge on any shape takes `fit: 'expand'`, or one of the fixed modes of Egret 5 (`fixedWidth`, `fixedHeight`, `fixedNarrow`, `fixedWide`). The 2D game then plans its stage as `createBrowserGame` does with those fits:

- **The stage follows the 3D canvas.** The design is kept whole at its scale, and the stage grows to fill the canvas.
- **A portrait size applies while the canvas is taller than wide.** `portrait: { width, height }` gives it.
- **The safe part keeps clear of a notch.** `game.screen.safe` leaves out the page's safe-area insets, or the `insets` given.
- **Each change is told.** `game.onScreenChange` tells of it, so the game places its interface again instead of making the overlay again:

```js
const ui = await createWorld3DOverlay(canvas, { width: 1280, height: 720, portrait: { width: 720, height: 1280 }, fit: 'expand' });
const place = () => {
  const safe = ui.game.screen.safe;
  pause.x = safe.x + safe.width - 16 - pause.width;
  pause.y = safe.y + 16;
};
place();
ui.game.onScreenChange(place);
```

`portrait` and `insets` with `stretch`, `contain` or `cover` are refused with `WORLD3D_OVERLAY_OPTIONS_INVALID`. So is `orientation`: the [quarter turn](screen-fit.md#a-game-made-for-one-orientation) of a 2D game is not there for 3D. `createWorld3DApp` refuses it with `WORLD3D_INPUT_INVALID`.

`examples/world3d/verify-overlay.mjs` checks this in headless Chromium (SwiftShader WebGL2), with the insets of a notch given as `__egretAgent.insets`:

- **Sideways, 852 × 393.** The stage was 1560 × 720 and the overlay covered the 3D canvas. The safe part left out 59 CSS pixels at each side, and the pause button sat at its top right. A tap on the button stayed with the interface, and a tap on an empty part reached the 3D canvas.
- **Turned upright, 393 × 852.** The stage was 720 × 1560, `onScreenChange` told of it, and the button moved below the notch.

No phone, Safari, Firefox or WebGPU overlay was run.

A press or wheel over a 2D node with `touchEnabled` stays on the overlay. A press in an empty area and the rest of its drag go to the 3D canvas. A browser-native primary click goes to the scene only if it comes from a scene-owned press that also ended in an empty area. The forwarded event is a DOM copy. A drag from a 2D control into an empty area keeps its original ownership. Hover moves go where the interface is empty. `passThrough: false` keeps every event on the overlay. `ui.dispose()` ends the 2D game and removes the overlay. `onWarning` is told what [the 2D game](browser-game.md) warns of: an interface frame that holds too much is left out, and the scene goes on under the last one drawn. Windows mouse and Fold7 touch automation verified click routing and the drag control on both backends.

The 2D stage uses WebGL2 by default, so the 3D renderer keeps WebGPU for itself where it uses it. The two canvases are composited by the page; nothing is copied between them.

### Retain a static interface and measure startup

```js
const ui = await createWorld3DOverlay(canvas, {
  width: 800, height: 420, portrait: { width: 380, height: 680 },
  fit: 'expand', uiScale: { min: 44 / 48, max: 1.35 },
  renderMode: 'on-demand', webgl2PageBatching: 'single-page'
});
console.log(ui.getStartupTiming());
```

- The original default is continuous rendering. In on-demand mode the 2D clock, update, input and label maintenance continue every display step. The overlay retains its last submitted frame while its display revision, screen plan, retained layers and native generation are unchanged. Moving a projected 3D marker's display object draws again; use `ui.game.invalidate()` for presentation data outside the display tree. A refused draw stays dirty. No 3D draw is suppressed.
- `uiScale` bounds CSS pixels per logical unit for the filling fits: the overlay screen, safe rectangle, pointer and semantics follow the same native plan independently of 3D. See [screen fit](screen-fit.md). The multi-screen verifier reports native control hit rectangles and real semantic names when available; axis-aligned boxes are not pixel-level occlusion proof.
- `webgl2PageBatching: 'single-page'` draws consecutive compatible draws on one texture page together and splits the batch at another page. It omits the multi-page shader at startup and never compiles it later on that host, rather than moving startup work to the first interaction. The default remains `'multi-page'`, and the option applies only to WebGL2. Pixel resolution, composition, blend order and effects remain the same; a UI with many alternating pages may make more draw calls. `effects: false` separately opts out of effects if none are used; the overlay default is true.
- `ui.getStartupTiming()` reports milliseconds for placement, readiness and `game` phases (backend selection/module loading, host creation, engine open, game setup). `ui.game.getStartupTiming()` includes time to the first accepted SDK submission if one has occurred; this is not a GPU fence or display presentation. The WebGL2 observation separates context/capability checks, common program preparation, sampled, solid, resolve, effects, paged and finish startup phases in its successful generation. When parallelPrograms is true, programPreparationMs is the shared compile/link wait; subsequent per-program timings are retrieval and binding, not independent compile durations. Without the extension, sequential phases include the main branch's cooperative yields. A cold cached-vs-uncached browser is not the same experiment. Inspect both `game.loop.snapshot().steps` and `.frames` to distinguish application updates from submitted frames.

`node examples/world3d/verify-overlay.mjs <absolute Playwright index.mjs>` exercises the on-demand clock, first frame, visual mutation and explicit invalidation, rotation and native pointer ownership, and checks exact real WebGL2 readback equality for two alternating translucent pages in both batching policies. The software Chromium run matched all 768 RGBA bytes and made two versus five draw calls in that intentionally alternating sample. This is a functional and pixel test, not device FPS qualification.

## A performance readout

`createWorld3DStats(renderer, { container })` shows frame time, the game's own parts of a frame, and what the renderer drew: draw calls, triangles, lights dropped, programs, geometries and textures. Call `begin()` at the start of a frame, `lap(name)` after each part, and `end()` after drawing. Without `container` the numbers are still gathered, for automated checks.

## Limits

The app draws one scene through one camera at a time. A game with a second view or a picture-in-picture drives `World3DView` itself. A device that is lost is reported to `onDeviceLost` each time, and the app draws on by itself while its frame loop keeps running; the frames in between are refused. On WebGL2 it waits for the browser to restore the context. On WebGPU it asks the browser for another device, up to three times a loss, waiting 250 ms and then 1 s between tries, and makes every GPU object again from the scene; render targets start empty. When no device comes, or the device is lost a fourth time within a minute, `onError` is told with `WORLD3D_CONTEXT_LOST` and the app stops asking; the loop keeps refusing frames until the app is disposed.

### Native hover, scene capture and relative motion

`hover: true` on `createWorld3DOverlay` opts into the same native hover/wheel adapter as BrowserGame; it is off by default. The original contact still belongs to the UI or the scene, not both. Moving into empty space retires the previous UI hover. Forwarded pointer copies retain the source's `movementX/Y`, buttons and coordinates; they remain DOM copies, not trusted events. Scene-native pointer capture may deliver the release directly to the scene, so trusted terminal events, fresh downs, blur, page exit and pointer-lock changes retire stale scene ownership. Pointer lock itself delivers real browser events directly to the scene.

### Measuring the two overlay loops

Use short synchronous timing observers and a bounded history. For example:

```js
const worldRaf = [], viewCpu = [], uiCpu = [];
const keep = (rows, sample) => { if (rows.length === 120) rows.shift(); rows.push(sample); };
const app = await createWorld3DApp(sceneCanvas, {
  dynamicResolution: false, onLoopTiming: sample => keep(worldRaf, sample)
});
app.show(scene, camera, { onFrameTiming: sample => keep(viewCpu, sample) });
const ui = await createWorld3DOverlay(sceneCanvas, {
  width: 960, height: 540, fit: 'expand', hover: true, renderMode: 'on-demand',
  onFrameTiming: sample => keep(uiCpu, sample), measureSharedFrames: true
});
```

The view also accepts `onFrameTiming` directly; a paused view does not report an active tick. The lower-level `startWorld3DLoop(engine, onError, { onFrameTiming })` reports actual RAF timestamps, CPU advance and clock re-anchoring. Match the 2D and 3D loops using `rafTimestampMs` on the same browser time origin, and bracket the view CPU sample by its enclosing 3D callback's start/end. Local ids are per loop, not cross-loop global frame ids. The 3D view separates update and render calls and records false render returns as refused. The 2D sample distinguishes retained, submitted, refused, backpressure, retry and failed/interrupted outcomes. `measureSharedFrames` additionally enables the existing WebGL2 Host timing ring (read it after narrowing `ui.game.host`). None of these intervals is a GPU fence or display presentation. When needed on WebGL2, use the existing renderer `measureFrame(draw, { gpuTiming: true })` and later `pollFrameTimings()`; only ready samples represent available GPU timer results. Browser compositor observation requires a separate browser trace.

`node tests/world3d/world3d-overlay-timing-browser.mjs <Playwright index.mjs>` compares a fixed 3D scene alone, with a retained native UI, and with a changing fixed-glyph counter, without screenshots during the timing windows. Compare identical viewport, quality, backend and hardware; do not infer the cause of a long frame solely from the CPU samples.

### Region streaming and trace reports

Both browser backends expose the same queue and recorder. The example uses an application callback `drawPass` and an optional result from the renderer's frame measurement. Advance the queue even when simulation is waiting for a region.

```js
import { createRegionStream3D, loadGltfFromUrl3D, createFrameTrace3D } from '@egret/engine/webgl2/world3d';

const trace = createFrameTrace3D({ capacity: 600, slowMs: 1000 / 30 });
const stream = createRegionStream3D({
  radius: 28, aheadSeconds: 0.75, maxRegions: 12, concurrency: 3,
  stepsPerFrame: 2, frameBudgetMs: 2, retries: 1, retryDelayMs: 250,
  load: (id, context) => loadGltfFromUrl3D(id, context),
  dispose: asset => asset.dispose()
});
const cells = [{ id: 'pass.glb', x: 12, z: 0, radius: 5 }];
function update(player, frameMs, metrics, uiSample) {
  stream.focus(cells, player);
  stream.pump();
  trace.record({ frameMs, resources: stream.size, ...uiSample?.preparation }, metrics);
  if (stream.blocked) return;
  const pass = stream.get('pass.glb');
  if (pass) drawPass(pass.scene);
}
function finish() {
  stream.dispose();
  return trace.report({ p95Ms: 24, p99Ms: 40, consecutiveSlow: 2 });
}
```

- Pass the current XZ position and optional velocity `vx, vz` in world units per second. Use unique IDs and change the ID if the asset changes. Occupied circles take priority, followed by distance from the projected movement segment. Exceeding the occupied limit rejects the new selection and keeps the previous one. Recompute the selection when it matters, for example after a turn or a cell crossing.
- Slots belong to the stream. Detach scene instances before leaving a region. A late result is disposed even if a region with the same ID has returned. A failed occupied region remains blocked. Show a retry control for `status(id) === 'failed'` and call `retry(id)`. Use `onError` for reporting failures.
- `retryDelayMs` spaces primary attempts without holding a slot. The optional `fallback(id, context, cause)` gets one separate attempt after retries, for example to open a cached model with the same collision layout. It follows the same cancellation, scheduling and disposal rules. Inspect `context.attempt` (starting at one) and `usingFallback(id)` after loading. Only return a replacement safe for gameplay. If it fails, the region remains blocked until a manual retry of the primary succeeds.
- Pass the context to the URL loader for cancellation and scheduled starts of parsing and normal image decoding. An application can also await `context.schedule('upload', prepare)` before returning an asset. Release partial assets if preparation rejects. The time budget covers synchronous stage launches. It cannot interrupt a running decoder, KTX2 transcoder, promise continuation or GPU work. Observe launch costs with `onStep`.
- Match the overlay's `onFrameTiming` sample to the 3D callback by `rafTimestampMs` before passing it as `uiSample`. With `measureSharedFrames: true` the report includes [2D cache hits, miss reasons, rebuilt vertices and batch counts](browser-game.md) alongside the 3D metrics. Leave these fields absent when the overlay retained a frame or no matching submission was observed.
- Record actual intervals between frames. Supply update, overlay, memory and stage measurements only when available. The report snapshots the newest samples, their sequence numbers and the count dropped. It uses nearest-rank percentiles. A slow frame exceeds the threshold. An empty trace cannot pass. Poll the renderer before exporting JSON to resolve available query results. `gpuMs` is the sum of measured passes, null if any timing is missing. Submission time includes possible waits.
- `egret verify` includes observed animation intervals during blind play. A real-clock play script can export `const frameBudget = { p95Ms: 40, maxMs: 150, consecutiveSlow: 3 }`. A missed budget, missing sample or trace longer than 4096 intervals fails that scripted check. Duplicate callbacks for one animation timestamp count once. These observations include test overhead. Choose limits on the target hardware. Fixed-clock replay tests behavior independently.
