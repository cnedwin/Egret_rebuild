# Live water reflections and soft sun shadows

English | [简体中文](../../Cns/docs/world3d-live-rays.md)

Use `createLiveRays3D` for a moving camera and sun over static [World3D](world3d.md) geometry. Each update traces the current view. Keep normal raster lighting, environment reflections and shadow maps available for fallback. For stored indirect light see [offline baking](world3d-baking.md).

## Enable the desktop host

The optional Windows x64 MSVC build needs the desktop prerequisites in `runtime-sdk/desktop/README.md` and a Windows SDK with DXC and D3D12. From the repository root in a fresh PowerShell session, build the static library, check it on the CPU and link it into the player.

```powershell
node runtime-sdk/desktop/ray-query/live/build.mjs ../live-dxr
node runtime-sdk/desktop/ray-query/live/build.mjs ../live-dxr --check
$env:EGRET_LIVE_RAYS_DIR = (Resolve-Path ../live-dxr).Path
Push-Location runtime-sdk/desktop/host
try { cargo build --locked --release } finally { Pop-Location }
```

`EGRET_LIVE_RAYS_DIR` must name the absolute directory containing `egret_live.lib` at build time. Omit it for the ordinary build. Run a WebGPU scene with `--backend dx12`. The host requires hardware DXR 1.1 and Shader Model 6.5 on the main canvas adapter. It checks the adapter LUID at open. Browser WebGPU, WebGL2 and desktop Vulkan have no such accelerator. Check `globalThis.EgretDesktop?.liveRays?.probe()` for availability, adapter and dedicated memory. A successful probe alone cannot guarantee scene allocation.

## Bind one view

Configure the main WebGPU canvas first. In this example `staticRoot` contains the opaque ground and occluders, separate from the water. The ground has one dedicated lit material. Place the visible, positive-intensity `sun` first in the renderer’s directional light list. Use a standard perspective camera with aspect 0.25 to 5 and no custom projection.

```js
import * as W from '@egret/engine/world3d';

const water = W.createWater3D({ reflectionSize: 0 });
scene.addChild(water);
ground.receiveShadow = true;
const rays = W.createLiveRays3D(staticRoot, {
  host: globalThis.EgretDesktop?.liveRays,
  sun, water: water.materialAt(0), receivers: [ground.materialAt(0)],
  now: () => performance.now(), maxTier: 'medium', budgetMs: 3
});
rays.warmup(camera, () => renderer.render(scene, camera));

function draw(reflections = true, shadows = true) {
  rays.update(camera, { reflections, shadows, level: 0 });
  renderer.render(scene, camera);
}
```

- Pass the optional bridge explicitly. One page can open one scene. During loading, `prepare(camera)` synchronously captures triangles, builds acceleration structures and reserves buffers. Skip both preparation and warmup to defer this work to the first active update.
- `warmup(camera, render, view)` includes preparation. Once prepared, it draws the raster fallback first. If the ray update succeeds, it draws the selected effects, then clears the bindings. Pass a synchronous render-only callback as above. Keep these draws off screen and do not advance the simulation or call `update` in the callback. The optional `view` takes the same settings as `update`. Warmup costs count towards loading, outside `stats.frames` and the budget windows.
- Call `update` after moving the camera or sun, immediately before every main render. Always render, even when it returns `false`. Only the matching camera and first sun can use the bindings. Auxiliary views keep their usual lighting. A successful dispatch alone does not confirm material use.
- `level` is the horizontal mean water height in world metres, default 0. Only an eye above it can reflect. Keep the water material separate from `receivers` and leave `reflectionMap` free on all participants. A planar mirror takes precedence on water. The mirror ray starts at the mean plane and uses a simplified diffuse hit colour. Waves distort the lookup and a miss keeps the underlying shading.
- Shadow receivers need `receiveShadow`. The first directional light uses ray visibility where the camera ray hits a surface and the sun test runs. Each missing or skipped sample keeps the raster shadow before interpolation. A fully blocked hit still casts a shadow. Keep shadow maps enabled for coverage beyond the tracing range. Set `sunRadius` to the disc half-angle in radians (0 to 0.25, default 0.012), or 0 for a single hard-shadow test.
- `skipBackfaces` defaults to `false`. Enable it to skip sun tests on deeply backlit faces only if raster lighting rejects backlighting. Leave it off for strong normal maps and two-sided leaves. `distance` defaults to 100 metres.

## Manage the snapshot

Choose geometry with `filter` and `layerMask`, including the receivers themselves. Use `albedo` for linear diffuse colour overrides. The default `maxTriangles` is 524,288 (1 to 1,048,576). The live snapshot excludes skinned, blended, alpha-cutout (`alphaMode: 'mask'`) and transmissive surfaces. It treats captured triangles as opaque and does not track animated deformation. For cutout leaves, supply a solid shadow proxy that approximates the canopy. For `MassInstances3D` the first shadow-only geometry level takes priority, followed by the coarsest visible geometry. Impostors are skipped. Check proxy silhouettes against the displayed meshes.

- `draw(false, false)` detaches the effects and stops dispatches while retaining existing capacity. An unsupported view also detaches temporarily. Skipping `update` alone does not clear the last binding.
- Call `rays.invalidate()` after changing static geometry, placement, visibility or colours. It drops the snapshot and bindings. Prepare again during loading or let the next active update rebuild. Changing aspect or reducing resolution reuses the native scene.
- Missing capability, an occupied host, an empty or oversized snapshot and native failure leave the session on raster. Invalidation does not reset the tier. Call `rays.dispose()` to detach and release the session, buffers and texture. Recreate after a device change. The application retains ownership of scene resources.

## Budget and verification

`createRayBudget3D({ available, dedicatedMiB, maxTier, budgetMs })` exposes the same independent policy. With support, at least 12 GiB starts at `high` (512 pixels wide, 16 sun samples), at least 8 GiB at `medium` (384, 8), otherwise `low` (256, 4), including unknown memory. Height is capped at 400 and width adjusts to aspect. `maxTier` can only lower the ceiling. `raster` uses no rays.

`record(costMs)` returns true on a tier change. Two consecutive, non-overlapping windows of 60 measurements with P95 over budget (default 3 ms) lower the next workload by one tier. There is no automatic promotion. `fail()` ends tracing immediately.

Copy the reused `rays.stats` after each update. Check `active`, `reflections`, `shadows`, `tier`, `reason`, `width`, `height`, `samples`, `triangles`, `opens` and `frames`. `gpuMs` times the dispatch and may be null. `bridgeMs` includes the synchronous wait and readback. The policy uses the larger available value. Measure preparation, WebGPU upload, whole-frame P95 and actual presentation separately. Compare fixed views with each effect alone, both and neither, then move the camera and sun, change aspect, invalidate and test device loss. CPU checks alone cannot verify native pixels or performance.

## Compare the same cove

Build the engine with `node tools/build.mjs`. The desktop scene combines [water](world3d-water.md) and [rocks](world3d-rocks.md) with vegetation. Use esbuild 0.28.2 and the player built above. Replace the placeholders with the esbuild module directory, a new scene directory and the player executable. The scene exports `start(canvas)`, so use `--entry`.

```text
node runtime-sdk/desktop/webgpu/prepare.mjs --esbuild <esbuild-dir> --entry examples/open-world/live-cove.mjs --width 1600 --height 1000 --search "?mode=both&fixed" --out <new-dir>
<player> --scene <new-dir> --backend dx12
```

Press 1 for raster, 2 for reflections, 3 for shadows or 4 for both. The `fixed` flag freezes the camera and scene time. Remove it in a fresh build of the scene to check motion. The player logs `COVE_RAYS` on startup and on changes to mode, tier or reason. Check `active` and the effect flags before comparing images.
