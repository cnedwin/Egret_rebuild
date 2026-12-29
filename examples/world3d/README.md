# World3D example

English | [简体中文](README.zh-CN.md)

This example builds a retained 3D scene with `@egret/engine/world3d` and draws it with the WebGL2 or WebGPU renderer. The explicit Engine clock drives animation and rendering through `createWorld3DView`.

## Run

Use Node.js 26.7.0 and pnpm 11.25.0 from the repository root:

    pnpm setup:dev
    pnpm example:browser

Open `http://127.0.0.1:4173/examples/world3d/index.html`. Add `?backend=webgpu` or use the link in the header to switch backends.

## Trace a transition

Add `?trace=1` (or `?backend=webgpu&trace=1`), click a mesh and inspect `__world3dExample.trace()`. The normal page does not load [loading-trace.mjs](loading-trace.mjs). The example keeps the last 256 intervals, 256 events and 256 requests in separate buffers. It reports evictions, browser-supported observation types, the first accepted CPU submission, callback intervals, and update and render times. The first callback has no preceding interval. See `firstCallback` for its full cost. On later rows `frameMs` ends when that callback starts. Look at the previous callback and any work in between to explain a gap. A click handler running and a new selection reaching the screen are separate observations.

For another game pass the active backend's `createFrameTrace3D` to `loadingTrace` and pass its `onFrameTiming` to the view. For a 2D HUD pass `onFrameTiming: trace.onOverlayTiming` to `createWorld3DOverlay`. The independent HUD buffer also holds 256 samples. Compare time ranges across loops, since their frame numbers need not match. Use `trace.span('decode', start, performance.now(), { bytes })` around decoding. Record retries with `{ attempt, status }`, preparation, an actual successful hit test, input and state changes on the same clock. Align Worker timestamps via their time origin. Overlapping requests and nested measures must not be added. For per-pass GPU time call `trace.onFrameTiming(sample, metrics)` only with matching frame metrics. Unavailable or pending results stay null. Never force a GPU wait. A long animation frame may expose presentation time, but only a screenshot can confirm the intended image. Call `trace.dispose()` when leaving the scene.

## Prepare the next area

[prepare-transition.mjs](prepare-transition.mjs) uses the public renderers. Run `node --test tests/world3d/world3d-transition.test.mjs` after setup to exercise the example. Start once the current area accepts input. This example prepares a foggy pier, its crew and their reflection. A sign will use an existing quad after the crossing.

```js
import { prepareTransition } from './prepare-transition.mjs';

const controller = new AbortController();
const preparation = prepareTransition(renderer, {
  scene, camera, signal: controller.signal,
  webgl: {
    meshes: [pier, crew],
    passes: [{ fog: true }, { fog: true, reflection: mirror.createPass(camera) }],
    programOnly: [
      { geometry: quadGeometry, material: signMaterial, fog: true },
      { geometry: quadGeometry, material: signMaterial, fog: true, target: mirror.target }
    ],
    includeAutoInstancing: true, budgetMs: 2, maxPerSlice: 8
  }
});
const result = await preparation;
if (result.backend === 'webgpu' && result.pipelinesReady) {
  await prepareTransition(renderer, { scene, camera, target: mirror.target, signal: controller.signal });
}
```

For a mirror matching an ordinary offscreen view, also prepare its output target. This example assumes matching layers, shading, shadow settings and tone mapping, with no post chain or mirror-only effects. WebGPU needs the real meshes in the next scene, including the sign. A target by itself does not model hidden subtrees or mirror overrides. For those cases describe the reflection explicitly on WebGL2 and measure any remaining first-use work on WebGPU.

For WebGL2, choose representative meshes and match each pass to the future draw. Add `{ pass: 'shadow' }` for shadow casters. Use a geometry and material in `programOnly` for an ordinary mesh before creating it. Reflections, skins and authored instances need the actual mesh. The renderer shares program keys across equivalent requests and budgets geometry uploads in slices. One upload is atomic. `programRequests` counts submitted descriptors and `uniqueGeometries` counts selected buffers by geometry identity. Neither measures compiler work or elapsed GPU time.

For WebGPU, supply the actual next scene, camera and optional output `target`. The renderer reads these directly. `webgl` has no effect here. A false `pipelinesReady` means compilation falls back to first use. Even a true result excludes buffer uploads, reflection passes and fullscreen effects.

On leaving early, call `controller.abort()` and await settlement before releasing temporary resources. Cancellation stops further WebGL2 uploads, while an in-flight compiler can finish. Keep shared resources until their last owner leaves. The example does no drawing or disposal. Reissue preparation after device restoration or a change in variants.

## What it shows

- Standard, Phong, Lambert and unlit materials under a directional light, a spot light and a point light, with a procedural sky used as background and environment.
- Shadows from the directional and spot lights.
- 400 instanced pillars with per-instance colors.
- A column skinned to four bones and animated by a clip, and a sphere with a morph target.
- A particle emitter and a sprite.
- A second camera rendering into a render target shown on a screen in the scene.
- Orbit, pan and zoom with mouse or touch. Click an object to highlight it.

The header buttons toggle shadows, particles and wireframe. The status line reports draw calls, triangles and live particles.

## Feature gallery

Open `http://127.0.0.1:4173/examples/world3d/features.html` (or follow the link in the header) for the newer features in one scene. The header buttons move the camera between five areas:

- **Surfaces**: thin, solid and frosted glass that bends and tints the checker wall behind it, velvet sheen, clearcoat, toon shading, a light map on a second coordinate set, 240 batched pebbles drawn in one call, a wide line, and extruded text. "Font" loads any TrueType file and "Text" rewrites the title with it, including Chinese, Japanese and Korean fonts.
- **Physics**: a crate pyramid, convex-hull rocks, a rope of weights, a hinged door with limits and a motor, a moving platform that carries a crate, and a thin glass wall. "Shoot" fires fast projectiles with continuous collision from the camera.
- **Character**: a capsule character with a follow camera. W A S D or the arrow keys walk relative to the view, Shift runs and Space jumps. It climbs the stairs, walks down the ramp, pushes the crates, and is carried by the turntable and the ferry; the camera moves in when the wall comes between it and the character. This area needs a keyboard.
- **Crowd**: 48 walkers on a navigation mesh built from a yard with pillars and a wall. Each picks a random place, walks there around the obstacles and the other walkers, and picks another. "Nav mesh" shows the mesh.
- **Editing**: click an object to select it; it is outlined and gets a transform gizmo. "Move", "Turn" and "Size" switch the handles and "World/Local" their orientation.

"Post", "SSAO", "Depth of field" and "Shadows" toggle those effects. The gallery was run on WebGL2 in headless Chromium with software rendering, including handle drags with real pointer events; it has not been run on a physical GPU or through WebGPU canvas presentation, and no person has operated it by hand yet.

## Landscape

Open `http://127.0.0.1:4173/examples/world3d/landscape.html` for a height-map terrain and a lake. The terrain is 257 by 257 samples in 64 chunks; the status line shows how many of its triangles are drawn at the current detail levels, and "Wireframe" shows the levels and the skirts between them. The same heights are the collision shape the balls and crates land on; "Drop" adds more. The lake has waves, bends what lies under it and mirrors the scene; "Reflection" switches the mirror image off, leaving the sky's reflection, and "Calm" flattens the waves. The buoy rides the waves through the CPU copy of the wave formula. Six hundred box figures walk, pause, look around and wave on the dry ground; they are one draw call, posed from three clips baked into an animation texture. Height fog pools in the basin, with light shafts when the view turns toward the sun ("Fog" switches both off); mist over the lake and the smoke and sparks of a campfire are GPU particles, the mist and smoke fading softly where they meet the ground; a light circles the lake with a trail behind it; and "Stamp" lays a painted ring onto the terrain near the view's center as a decal.

The page was run on WebGL2 in headless Chromium with software rendering. It has not been run on a physical GPU or through WebGPU canvas presentation, and no person has operated it.

The ground is four tiling textures blended by a weight map. The water darkens with depth, foams along its shore and shows caustics in the shallows; move the camera below the surface and the view turns to blue fog. Heads in the crowd turn on their own, clip changes cross-fade, and the status line shows how many of the 600 figures are drawn after those outside the view are left out. Sparks bounce off the ground, smoke and mist are drawn back to front, and "Volumetric" swaps the screen-space fog for fog lit through the sun's shadow map.

## Interface over the scene

Open `http://127.0.0.1:4173/examples/world3d/overlay.html` for a 2D overlay of `fit: 'expand'` over a turning box. The pause button is held at the top right of the safe part, and a bar along its bottom, on any shape; a press on an empty part goes on to the scene. `node examples/world3d/verify-overlay.mjs <absolute Playwright index.mjs>` checks it in headless Chromium.

## Limits

The example demonstrates rendering and interaction. The desktop Edge and physical Android Chrome checks observed visible output, shadow toggles, and disposal on both backends. Performance, human gestures and broader device coverage remain open. See the [World3D contract](../../knowledge-base/en/docs/world3d.md) for scope and open items.
