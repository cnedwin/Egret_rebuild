# Controlling World3D loading and GPU memory

English | [简体中文](../../Cns/docs/world3d-residency.md)

A scene can keep its map and progression data in memory while bringing in nearby models as the camera moves. Start by keeping the original materials and texture sizes. Measure geometry sharing and loading pressure separately before setting a texture budget.

## Budget the working set

Import `createRegionStream3D` and `loadGltfFromUrl3D` from the same browser entry, either `@egret/engine/webgl2/world3d` or `@egret/engine/webgpu/world3d`. Call `tick` once per frame with the player's position and velocity.

```ts
const MiB = 1024 * 1024;
const stream = createRegionStream3D({
  radius: 32, retainDistance: 8, aheadSeconds: 0.5,
  maxBytes: 96 * MiB, stepsPerFrame: 2, frameBudgetMs: 3,
  load: (id, ctx) => loadGltfFromUrl3D(id, ctx),
  dispose: asset => asset.dispose()
});
const regions = [
  { id: 'north.glb', x: 0, z: 0, radius: 20, bytes: 32 * MiB, peakBytes: 64 * MiB },
  { id: 'south.glb', x: 0, z: 40, radius: 20, bytes: 32 * MiB, peakBytes: 64 * MiB }
];
function tick(x, z, vx, vz) {
  stream.focus(regions, { x, z, vx, vz });
  stream.pump();
}
```

- With `maxBytes`, declare positive integer upper bounds for every region. Keep them stable for each ID. `bytes` covers the retained result. `peakBytes` includes that result, scratch storage, decodes, retries and any fallback. It defaults to `bytes`. In this example two 64 MiB loads run sequentially. The first settles to 32 MiB, leaving room for the second.
- Occupied regions take precedence. An impossible occupied set raises `WORLD3D_BUDGET`. Lower-priority prefetches can wait. `retainDistance` keeps already loading or ready regions near the boundary when space permits. Leaving a region cancels queued work. A started operation keeps its reservation until it settles. Dispose partial resources on rejection. Detach borrowed scene nodes when leaving and call `stream.dispose()` on exit.
- `stream.memory` gives current resident and loading estimates and their lifetime peak. The numbers are zero with byte accounting disabled. These are application estimates. They cannot set the browser process memory limit.
- The pump limits stage starts. A synchronous decoder can exceed its time slice. Pass the context to the texture and glTF loaders to schedule image decodes. Put renderer preparation behind `ctx.schedule('upload', start)`. Avoid waiting for another stage from a scheduler that runs only one task to completion.

## Limit copies and decode work

Pass `{ bytes: cachedBytes, signal, maxBytes }` to `loadGltfFromUrl3D(url, options)` for a cached root file. Keep the bytes stable while in use. External references still resolve against the original URL. The per-file limit covers the root and individual downloads. Browser readers check the declared length and count decoded bytes while streaming. Unknown lengths may need one final contiguous copy. The loader closes decoded bitmaps on failure or cancellation and after the owning asset is disposed.

`parseKtx23D` and `parseKtx2Cube3D` accept `maxEdge` in pixels. Use `maxKtx2Edge` with the glTF or browser texture loader or registered asset providers. The largest stored level that fits becomes level zero. Block textures keep subsequent levels. RGBA8 decodes only the selected level. Without a suitable level the reader raises `WORLD3D_BUDGET`. The built-in Basis adapter starts at `info.firstLevel`. Custom transcoders receive the intact file and must honor the requested bound. The whole file still downloads. Ordinary image sizes and the default full-resolution path stay unchanged.

## Share geometry and scope extra passes

Reuse an identical static `Attribute3D` object across related geometries. Each WebGL2 renderer shares the individual buffer. WebGPU shares a packed vertex stream only when all source attributes, layout and vertex count agree. Dynamic streams and indices stay separate. Use `touch()` after editing data. Disposing one geometry leaves shared buffers available to the remaining users. Renderer caches are isolated across contexts and devices.

A view with shadows disabled skips shadow caster batching. WebGPU starts such views with a one-texel binding and keeps the full atlas once needed. Use `reflection.layerMask` for visible layers and `reflection.interval` to reuse a valid mirror image. Set `reflection.prepareDraw = (scene, camera) => applyDetail(scene, camera)` when the application's `applyDetail` returns a synchronous restore function. It runs only on fresh draws. Restoration runs even if rendering throws. If preparation itself fails, undo its partial changes before throwing. Replacing the hook invalidates the cached image.

## Compare matching capture windows

Import `createFrameTrace3D` from the selected browser entry. The following WebGL2 example samples after a frame. Read geometry usage sparingly in large scenes because it walks the renderer's live buffers.

```ts
const trace = createFrameTrace3D({ capacity: 600 });
function sample(frameMs) {
  const usage = renderer.geometryMemory;
  const regions = stream.memory;
  trace.record({
    frameMs,
    geometryBytes: usage.totalBytes,
    sharedVertexBytes: usage.sharedVertexBytes,
    regionResidentBytes: regions.residentBytes,
    regionLoadingBytes: regions.loadingBytes
  });
}
function exportReport() {
  return JSON.stringify(trace.report({ p95Ms: 33.34, peakRegionBytes: 96 * MiB }));
}
```

`geometryMemory` estimates vertex and index storage, including wireframe indices. It excludes instances, textures and driver overhead. `sharedVertexBytes` is avoided duplication. For WebGPU use [`renderer.memory.byCategory.geometry.bytes`](world3d-webgpu-memory.md). The region peak uses the sum of two estimates from the same frame. Memory and timing peaks cover only the retained window. A requested budget without a measurement fails. Keep missing readings distinct from measured zero.

Save the returned JSON locally and use **导入 JSON** in Wing's performance panel. Wing checks up to 16,384 frames and 4 MiB locally and keeps only the summary. Compare the same route, quality, viewport and device after warm-up. A reduction in allocated bytes alone does not establish an FPS gain.
