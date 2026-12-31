# Static surface lighting and offline ray queries

English | [简体中文](../../Cns/docs/world3d-baking.md)

Use a [World3D](world3d.md) light map to store indirect light on static surfaces. Keep probes for moving objects and live direct light and shadows. The sample uses [procedural rocks](world3d-rocks.md). Handle moving foliage, tides, actors and terrain changes separately.

## Make a light map

Here `W` is the `@egret/engine/world3d` module. A static root contains a triangle mesh with its own standard material. Run the synchronous CPU work during authoring or loading.

```js
const layout = { size: 256, padding: 2 };
mesh.updateWorldMatrix();
const source = mesh.geometry;
const mapped = W.createLightMapGeometry3D(source, { ...layout, matrixWorld: mesh.matrixWorld });
mesh.geometry = mapped;
const result = W.bakeLightMap3D(mesh, root, {
  ...layout, rays: 64, seed: 723, bounces: 1, sky: [0.52, 0.63, 0.78],
  sun: { direction: [0.46, 0.8, 0.38], color: [1.2, 1.05, 0.9] }
});
mesh.material.lightMap = result.texture;
mesh.material.touch();
```

- `createLightMapGeometry3D` preserves positions, indexing mode and material groups. Its copy groups faces by normals and projected overlap, splits vertices shared across charts and replaces `uv1`. Adjust occlusion or emissive maps that previously used that channel. Supply the updated world matrix for non-uniform scales. Skip generation for authored UVs. Use `channel: 0` for non-overlapping primary coordinates. Coordinates must lie in [0, 1]. Triangles may share edges and must have nonzero area.
- Use the same `size` and `padding` in both steps. The edge defaults to 256 (1 to 2048). Reserve 2 texels per chart side by default (0 to 32). Small faces may have no independent sample. Automatic charts allow 65,536 triangles, 196,608 source vertices and 2,048 charts. Increase resolution or split the receiver if necessary.
- `bakeLightMap3D` uses world-space face normals. Defaults are 32 primary rays per covered texel (1 to 1024) and 40 metres per ray. Linear sky radiance defaults to white. Set `bounces: 0` for sky visibility alone or keep the default 1 for one diffuse bounce. The sun contributes through reflection only. Omit the baked sky from runtime ambient lighting. Pick contributors with `filter` and `layerMask`. Override linear reflectance with `albedo` when needed. The CPU uses approximate colours for custom shaders.
- Bind the linear RGBA16F texture to a dedicated material with flipping and mipmaps disabled. Inspect `coveredTexels`, `paddedTexels`, `triangleCount` and actual `rayCount`. When finished, detach it, call `touch()`, restore the source geometry and dispose of the generated copy and texture. Rebuild after changes to the scene, materials or charts.

## Export and verify

Build the repository first. Use trusted local modules and executables. Each command needs a new directory. For the second command build the Windows x64 helper as described in `runtime-sdk/desktop/ray-query/README.md`.

```text
node tools/bake-world3d.mjs --scene examples/open-world/kit/stone-court.mjs --out ../court-cpu
node tools/bake-world3d.mjs --scene examples/open-world/kit/stone-court.mjs --out ../court-dxr --dxr ../dxr/egret-ray-query.exe
```

The scene module exports `createBakeScene3D(W)`, which returns `root`, `receivers`, `options` and an optional `mirror`. Each receiver has a unique `id` and `mesh`. Check hashes, sizes and sample counts in `manifest.json`. Store half floats in little-endian order. Recreate the layout from the same static geometry and transforms. See `viewBakedCourt3D(W, manifest, bytes)` in `examples/open-world/kit/baked-court.mjs`. Supply a verified byte array from `bytes(file)`. Switch mirrors with `select(true, 'cpu')` and `select(true, 'dxr')`. The first argument switches between maps and uniform ambient light.

## Ray tracing limits

`captureRayScene3D(root)` collects static triangles and linear diffuse colours with the probe filters. Call `intersect(origin, direction, reach)` with a unit direction for the nearest double-sided hit in metres. Triangle numbers belong to a single snapshot. Capture again after moving objects.

The fixed camera looks at a mirror perpendicular to Z. The CPU provides a reference. Windows can optionally intersect batches of rays with DXR 1.1. Record `not-requested`, `unavailable` or `ready` and compare hit flags, primitives, distances and hits behind the camera. The CPU shades both sets of hits. WebGPU, WebGL2, DX12 and Vulkan load precomputed textures. A static image does not establish real-time ray tracing, mobile support or presentation time.
