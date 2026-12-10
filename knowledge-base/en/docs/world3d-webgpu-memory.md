# World3D WebGPU memory budget

English | [简体中文](../../Cns/docs/world3d-webgpu-memory.md)

Read `renderer.memory` after drawing to see how much buffer and texture storage this renderer has requested. Use the category totals to decide whether to resize targets, simplify assets or dispose of an unused resource. A budget only changes the report. Drawing, cache eviction, quality settings and device limits keep their existing behavior.

The `readback` category includes both timestamp buffers for each active or reusable [GPU timing](world3d-webgpu-timing.md) slot, 1,024 bytes per slot. The query set has no portable byte size and is excluded.

## Set a threshold and read a snapshot

With a canvas, a scene and a camera, the following example uses a 128 MiB threshold.

```ts
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const renderer = await createWebGPURenderer3D({
  canvas,
  memoryBudgetBytes: 128 * 1024 * 1024
});
renderer.render(scene, camera);
const m = renderer.memory;
if (m.overBudget) console.warn(m.excessBytes, m.byCategory);
console.log(m.usedBytes, m.peakBytes, m.byCategory.textures.bytes);
```

The explicit `@egret/engine/webgpu/world3d` entry exports the types `WebGPUMemory3D` and `WebGPUMemoryCategory3D`. Each read returns a new frozen snapshot, including frozen category rows. The common renderer interface, WebGL2 renderer and per-frame `info` counters are unchanged.

| Field | Meaning |
| --- | --- |
| `budgetBytes` | The optional `memoryBudgetBytes` supplied at creation. Omission gives `undefined`. Zero is valid. A negative value or anything other than a safe integer raises `WORLD3D_INPUT_INVALID`. |
| `usedBytes` | Sum of all current category bytes, including idle caches. |
| `peakBytes` | Highest simultaneous estimate since construction, including temporary overlap during replacement and readback. It survives device loss and disposal. |
| `overBudget`, `excessBytes` | Strictly above a configured threshold, and the number of bytes above it. At equality or without a budget these are `false` and 0. |
| `byCategory` | Each row gives `bytes` and `count` of live allocations. A target with a color and a depth image counts twice. |

## What contributes to the total

| Category | Storage |
| --- | --- |
| `internal` | Frame, object, tiled-light and sky buffers, scene-depth parameters, placeholder buffers and textures |
| `geometry` | Position, surface, skin attribute, index and wireframe buffers |
| `instances` | Allocated instance stream capacity, including unused slots |
| `animation` | Morph deltas, skeleton matrices and baked animation tables |
| `materials` | Material uniform buffers |
| `textures` | Uploaded images and cube maps, including mip chains |
| `targets` | Render targets, mirror images, scene depth and copies for transmission |
| `canvas` | Renderer-owned canvas depth and multisample color attachments |
| `shadows` | Shared atlas and shadow pass buffers |
| `post` | HDR scene, outline mask, post-processing attachments, intermediate images, pass buffers and fallback textures |
| `readback` | Pending pixel copies, with each row rounded up to a multiple of 256 bytes |

One native allocation is counted once per renderer. A second mesh using the same geometry, material or image can reuse its storage. A view of a render target adds no image. Separate uploads of the same pixels and separate renderers on a borrowed device have independent charges. A hidden mesh may leave resources cached. Call `dispose()` on assets you own when finished. Instance and skeleton buffers also follow the renderer's idle pruning schedule.

Buffers use their requested capacity. Images sum all requested mip sizes, layers and samples. RGBA8, BGRA8 and depth32float use four bytes per sample, RGBA16F eight. The estimate assumes four for depth24plus. Compressed images count complete 4×4 blocks per mip of the allocated extent, including padding. BC1 and ETC2 RGB use eight bytes per block. BC3, BC7, ETC2 RGBA and ASTC 4×4 use sixteen.

## Lifetime and limits

Device loss clears current charges. Restoration rebuilds internal resources first and scene caches as needed. A late readback from the old device cannot reduce the new totals. On disposal, outstanding readbacks remain charged until their cleanup runs. The budget and peak remain readable.

These are logical estimates from creation and destruction requests. They exclude the browser's current canvas image, other device users, CPU copies, views, bind groups, samplers, pipelines, driver alignment and deferred reclamation. They cannot determine physical VRAM residency, available device memory or whether an asynchronous native allocation succeeded.

## Verification

After building the engine, run `node --test tests/world3d/world3d-webgpu-memory.test.mjs`. The controlled device records live allocations and exercises sharing, resize, pruning, faults and recovery. For a separate local browser check, run `node tests/world3d/world3d-webgpu-memory-browser.mjs <Playwright-index.mjs> [Chromium-executable]`. The fixture uses a generated box, checks a pixel before and after deliberate device destruction, and compares the reported totals. It requires a WebGPU adapter. Neither check measures physical VRAM.
