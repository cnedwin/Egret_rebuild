# Preparing WebGPU material pipelines in World3D

English | [简体中文](../../Cns/docs/world3d-webgpu-pipeline-warmup.md)

Call `WebGPURenderer3D.preparePipelines(scene, camera, target?)` during loading, after the scene has its geometry, materials and lights. Pass the same output as the first [World3D](world3d.md) draw. Omit the target for the canvas. This article is about the renderer from `@egret/engine/webgpu/world3d`. The WebGL2 renderer has a method of the same name, which links the programs of the scene, and keeps `preparePrograms` for a list of single draws.

```js
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const renderer = await createWebGPURenderer3D({ canvas, shadows: true });
const ready = await renderer.preparePipelines(scene, camera);
if (!ready) console.info('Async pipelines unavailable');
canvas.addEventListener('pointerdown', () => renderer.render(scene, camera));
```

## What becomes ready

The promise resolves to `true` once the selected pipelines are cached, including an empty selection. A device without `createRenderPipelineAsync` returns `false` without compiling anything. A draw can run at any time. A regular draw that arrives early can still compile synchronously and keep its pipeline. A pending optional depth hook keeps the existing fallback until ready. Concurrent requests share pending keys. Each request yields before scanning, then after up to 128 traversal or variant steps or eight pending pipelines per batch.

The planner visits visible branches, considers every LOD candidate and uses the camera layer mask for color. It considers shadow casters outside the mask, checks groups and the scene's material override, and includes ordinary and possible automatic batches before culling. It reads transform signs without updating matrices. It never builds a render list, selects a level, invokes `beforeRender`, uploads geometry or textures, acquires a canvas image or submits a pass.

- The draw path supplies the feature selection, vertex input layout, pipeline key, descriptor and device cache. Candidates cover opaque, masked, blended and transmitting surfaces, explicit instances with optional colors, matrix batches, shadow casters and receivers, soft-particle depth, and the material passes for canvas, render targets, HDR MSAA and untoned overlays.
- The planner can compile extra variants. Keep the scene and settings stable while preparing. Repeat after changes to layout, visibility, shader keys, winding, lighting, material state or output. Geometry generated only by callbacks and subsequent edits may require first-use compilation. Use distinct keys for different custom shaders.
- Ordinary 2D material maps can trigger compilation of mip pipelines. Uploads still generate the levels. Warmup also considers the skybox and post-processing chain. Prepare outline masks and dedicated reflection passes separately. Resource uploads, bind groups and driver work can still cost time on the first frame.

## Failure and recovery

A refused async compilation rejects with `WORLD3D_SHADER_FAILED`. Ordinary failed jobs may be retried. A refused optional depth hook keeps its normal fallback on that device. Vertex input limits can raise `WORLD3D_BUDGET`. Device loss rejects with `WORLD3D_CONTEXT_LOST`. A disposed renderer or target rejects with `WORLD3D_DISPOSED`. Handle a rejected promise even when warming in the background.

After loss, await `renderer.restoreDevice(replacement)` and call `preparePipelines` again. Loss and renderer disposal release pending waiters and clear caches. Late results cannot enter the replacement cache. The owner remains responsible for destroying a borrowed device. Call `renderer.dispose()` when finished.

## Verification

Run these commands from a built checkout. Set `CHROMIUM_PATH` to a test Chromium executable if needed.

```sh
node --test tests/world3d/world3d-webgpu-pipeline-warmup.test.mjs
node tests/world3d/world3d-webgpu-pipeline-browser.mjs <absolute-playwright-index.mjs>
```

The recording device checks which pipeline objects the first draw binds, concurrent compilation, failure, disposal and late completions. The isolated browser test sends a real pointer event to the canvas, renders the same scene to a target for pixel checks, destroys the borrowed device, restores with a fresh one and repeats. On 11 December 2026, headless Chromium 156 on Windows reported NVIDIA Blackwell, fallback disabled. Both runs recorded three scene draws and one shadow map. The three red samples were 247, the green sample 189 and the background red sample 0. These are target samples on one machine. Spontaneous GPU resets, other drivers, mobile devices and latency improvements remain unverified.
