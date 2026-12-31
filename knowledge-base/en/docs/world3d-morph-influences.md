# More morph targets at once in World3D

English | [简体中文](../../Cns/docs/world3d-morph-influences.md)

A mesh of [World3D](world3d.md) blends its eight strongest morph targets, however many it has. A face with 52 shapes that speaks and smiles at once moves twenty or thirty of them, and the weak ones are then missing: the jaw closes, a corner of the mouth stays still. `maxMorphInfluences` lets a mesh blend up to 32.

Read `MAX_MORPH_INFLUENCES_3D` from `@egret/engine/world3d` for the upper bound of 32. The keys of `MESH3D_LIMITS` stay `maxBones`, `maxInstances` and `maxMaterials`. Existing copies and labels still work. For JavaScript code that used the development build, the built-in table retains a non-enumerable `maxMorphInfluences` property.

## Use

```js
const { scene } = await loadGltf3D(bytes);
scene.traverse(node => {
  if (node instanceof Mesh3D && node.geometry.morphTargets.length > 8) node.maxMorphInfluences = 32;
});
await renderer.preparePipelines(scene, camera);
```

The number is whole, from 8 to `MAX_MORPH_INFLUENCES_3D`, which is 32. Anything else is refused with `WORLD3D_INPUT_INVALID`. While more targets than that have a weight, the largest weights are drawn. A weight that is not a finite number counts as 0.

The last line has the shaders ready before the first frame, on WebGPU and on WebGL2. To prepare one such mesh alone, WebGL2 also has [`preparePrograms`](world3d.md#webgl2-program-preparation): call it once for the color and once with `pass: 'shadow'`.

`createFacePlayer3D` follows the number of each mesh. It fades out what does not fit, and `face.leftOut` counts it. See [cutscenes, faces and lip sync](world3d-cutscene.md).

## What to expect

- Above 8, a mesh with more than eight targets is drawn by a shader of its own. The number chooses it, never the weights, so no expression brings in a new shader. Set the number when the model is loaded. If a game switches it while it runs, prepare the shaders once for each setting.
- Targets whose weight is 0 cost nothing on the GPU. A calm face with 32 allowed costs what it costs with 8.
- A mesh that keeps the default is drawn as before, by the same shader.
- Color, depth and shadow passes, movement vectors, instances, skeletons and custom shaders use the same number. WebGPU and WebGL2 both do.
- `clone()` and `serializeScene3D` keep the number. A `.glb` has no field for it: `exportGlb3D` writes all targets and weights and tells `onLoss`, so set it again after loading.
- Bounds already allow for every target. Picking tests the shape at rest, as it does for any morphed mesh.
- A crowd made by `createSkinnedInstancedMesh3D` holds the first 16 targets in its table. It draws up to 16 of them if its number allows.
- The runtime SDK's native players that draw their own 3D blend every target with a weight, whatever the number says.

Each target takes 16 bytes of graphics memory per vertex, or 32 with normals. The face below has 52 targets on 21,291 vertices: 35 MB. Leave out the normals of targets that barely turn the surface, and keep targets off meshes that do not need them.

## Measured

`examples/open-world/faces.mjs` is a head with all 52 shapes that speaks, smiles on one side and looks away. 32 shapes move together. Open `/examples/open-world/lab.html?name=faces` as the [examples guide](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/README.md) says, and switch between 8, 16 and 32.

GPU milliseconds for a frame, the middle of 32 frames, in two runs:

| 1920 x 1080, no shadows | 8 | 16 | 32 |
| --- | --- | --- | --- |
| WebGPU, one head | 0.39 to 0.85 | 0.46 to 0.92 | 0.52 to 0.92 |
| WebGPU, twelve people | 1.57 | 1.57 | 1.77 to 2.10 |
| WebGL2, one head | 0.60 to 0.61 | 0.66 to 0.68 | 0.77 to 0.79 |
| WebGL2, twelve people | 1.77 to 1.78 | 2.09 to 2.11 | 2.88 |

Shadow maps blend the shapes again. With three cascades, the passes of twelve people on WebGPU add up to 2.03, 2.36 and 3.34 ms. `render()` took the same time with every number. The machine was an Apple M4 Pro with headless Microsoft Edge 159 on 2026-12-30, busy with other work, so read the numbers against each other only. Between the backends, 1.2 % of the pixels of one head differ at all and 0.12 % by more than 16 of 255.

## Limits

Windows, phones, Safari and Firefox were not checked. The head and its shapes are made in code; no scanned face was tried.
