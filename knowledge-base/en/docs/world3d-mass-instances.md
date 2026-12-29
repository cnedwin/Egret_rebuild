# Hundreds of thousands of trees in World3D: masses of instances and impostors

English | [简体中文](../../Cns/docs/world3d-mass-instances.md)

`createMassInstances3D` draws very many still copies of one model in [World3D](world3d.md): the trees of a forest, rocks, fences, houses. Each copy is drawn by its own distance. Near ones show the full model, farther ones coarser models, and the farthest a flat picture that `bakeImpostor3D` has taken of the model from all sides. Only what a view sees is drawn, and each shadow map is culled by itself. A scene that uses none of it is drawn as before.

## A forest

```js
import { Mesh3D, createImpostor3D, createMassInstances3D } from '@egret/engine/world3d';
import { bakeImpostor3D } from '@egret/engine/webgpu/world3d'; // also in '@egret/engine/webgl2/world3d'

const model = new Mesh3D(near, [bark, leaves]);
const impostor = createImpostor3D(await bakeImpostor3D(renderer, model));

const forest = createMassInstances3D({
  capacity: 200000,
  levels: [
    { geometry: near, material: [bark, leaves], distance: 40 },
    { geometry: middle, material: [bark, leaves], distance: 100 },
    { geometry: far, material: [bark, leaves], distance: 190 },
    { impostor } // from 190 units to the horizon
  ]
});
places.forEach(({ position, rotation, scale }, index) => forest.setInstance(index, position, rotation, scale));
forest.receiveShadow = true;
scene.addChild(forest);
await renderer.preparePipelines(scene, camera); // on a loading screen, WebGPU
```

- **Places.** `setInstance(index, position, rotation, scale, tint)` takes a quaternion, one number for the size, and three linear shares from 0 to 1 that the colour is multiplied by. A mass holds up to 1,048,576 places of 32 bytes each.
- **Levels.** One to eight, the nearest first. Each has a geometry and a material, or one material for each geometry group. The levels are models of your own: [model tools](world3d-offline-lod.md) can make them from one file. Materials are opaque or cut out (`alphaMode: 'mask'`), never blended.
- **Changing it.** `setInstance` moves an instance that is already placed, and `setVisible(index, false)` hides one, for example a felled tree. Up to 64 changes in a frame upload 32 bytes each. Placing new instances, or moving many far, sorts all of them again: call `build()` where the wait does no harm. For 200,000 that is about 10 ms on an Apple M4 Pro, for a million accordingly more.
- **Switches.** `visible`, `castShadow`, `receiveShadow`, `fade`, `distanceScale` and the shadow distances below may change at any time. Nothing is built again.
- **Rays.** `Raycaster3D` meets each instance with the nearest model, and `instanceId` is the index you gave. Set `pickable = false` for what no one clicks.

`fade` is the share of a level's distance over which it is dithered into the next: 0.1 by default, 0 switches at once. The two levels show opposite pixels, so nothing is transparent and no pixel is left out or drawn twice.

## Shadows from simpler models

A shadow map draws a tree again for every cascade it stands in, so shadows soon cost more than the picture. An impostor never casts; the coarsest model does in its place. Three fields say more, and each mass has its own:

| Field | Meaning |
| --- | --- |
| `shadowDistances` | How far each model but the last casts, where that is not how far it is shown. `[25, 25]` casts from the first of three models within 25 units and from the third beyond |
| `shadowLevelBias` | This many levels coarser than shown |
| `shadowDistance` | No shadow farther than this from the camera. It dithers out before |

A level that ends at the same distance as the one before it is never in the picture. Put a solid model there, some lumps where the leaves are, for shadow maps alone:

```js
levels: [
  { geometry: near, material, distance: 40 },
  { geometry: far, material, distance: 190 },
  { geometry: lumps, material: plain, distance: 190 }, // for shadow maps alone
  { impostor }
],
shadowDistances: [25, 25]
```

SHADOW_TABLE

Where a separate low mesh casts for an object that is no mass of instances, as [simpler models for shadows](world3d.md#simpler-models-for-shadows) describes, three things are easily missed. Reflection probes and mirror cameras see every layer unless their `layerMask` leaves the bit out as well. The casting mesh answers rays until `pickable` is false. And past its `cullDistance` it casts no more, as it is not drawn.

## Impostors

`bakeImpostor3D(renderer, model, options)` draws the model from `grid` × `grid` directions of the upper half sphere, 8 × 8 by default, into two pictures of `grid` × `tile` texels: colour with coverage, and normals with height. One model takes about half a second. The pictures are plain bytes: save them as PNG and give them to `createImpostor3D` later instead of baking on every start.

- The light, shadows and fog of the scene fall on the picture as they do on the model, because it holds normals and height.
- `tile` should match the size of the model on the screen where the pictures take over. A tree of 7 units, 170 units away, covers about 63 pixels at 1440 lines and a field of view of 50 degrees; `tile: 128` leaves room for trees twice as large. Nearer, the pictures look soft: move the switch outward or bake 256.
- Colours come from `color`, `map` and vertex colours, normals from the geometry. Normal maps, custom shaders, metal and light of its own are not in the pictures. Skinned, morphing, blended and instanced models are refused with the reason.
- Seen from below, an impostor shows its view at the horizon.

## What it costs

COST_TABLE

`mass.stats` says how many instances and draws the last picture and its shadow maps took. `renderer.info.features` holds `mass` and `impostor` with `active` when they were in the picture.

## On other backends

- **WebGL2** draws the same picture. There, one run of instances takes a few more calls, as WebGL2 has no first instance in a draw. Link the programs early with `preparePrograms([{ mesh: forest, material }])`: one request covers all levels.
- **Native games** draw ordinary instances of the models instead: what the camera sees, the nearest 4,096 of each level, without dithering, and the coarsest model where the pictures would be. The player says `mass-as-plain-instances` once. `createPlainMass3D(mass)` does this for any other host that draws no masses: call its `update(camera)` and add its `meshes` where the mass stands.
- An own renderer pass that asks for movement, such as anti-aliasing over time, gets it on WebGPU: a mass writes how far its node and the camera have moved. An instance that `setInstance` moves is simply elsewhere in the next frame. The dither keeps its pattern on the screen, which such a pass smooths.

## Limits

- An instance has no motion or skeleton of its own; use `InstancedMesh3D` or `SkinnedInstancedMesh3D` for things that move. A vertex hook of the material, such as wind, runs for each instance at its own place.
- One scale for all three axes, so that normals and the sizes of shadows stay right.
- `overrideMaterial` draws models only, and the coarsest one stands where pictures would.
- Navigation, physics and `.glb` export leave a mass out. Scene files list it under `skipped`.

The example [forest](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/forest.mjs) grows 200,000 trees on four square kilometres and has a switch for each part. Run it with the [open world examples](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/README.md).
