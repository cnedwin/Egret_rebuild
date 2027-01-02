# Hundreds of thousands of trees in World3D: masses of instances and impostors

English | [简体中文](../../Cns/docs/world3d-mass-instances.md)

`createMassInstances3D` draws very many still copies of one model in [World3D](world3d.md): the trees of a forest, rocks, fences, houses. Each copy is drawn by its own distance. Near ones show the full model, farther ones coarser models, and the farthest a flat picture that `bakeImpostor3D` has taken of the model from all sides. Only what a view sees is drawn, and each shadow map is culled by itself. A scene that uses none of it is drawn as before.

## Stable plant positions across regions

Use `createGrovePlan3D` when a query must return the same plants before and after loading a tile. This example shows one tile of box models on flat ground. It starts one request. Call `stream.pump()` again each frame to publish the result, including when preparation is synchronous. The WebGL2 entry also exports `createRegionHandoff3D`.

```js
import {
  Scene3D, createBoxGeometry3D, createGroveInstances3D, createGrovePlan3D, createStandardMaterial3D
} from '@egret/engine/world3d';
import { createRegionHandoff3D } from '@egret/engine/webgpu/world3d';

const plan = createGrovePlan3D({
  seed: 161, version: 'v1', layer: 'wood', cellCm: 400,
  species: [{ kind: 'tree', weight: 1, spacingCm: 150, ages: [{ age: 15, weight: 1 }] }],
  sample: (xCm, zCm) => ({ heightCm: 0, density: 850 })
});
const scene = new Scene3D();
const geometry = createBoxGeometry3D({ width: 0.5, height: 2, depth: 0.5 });
const material = createStandardMaterial3D();
const models = new Map([['tree', { levels: [{ geometry, material }] }]]);
const hidden = new Set();
const stream = createRegionHandoff3D({
  radius: 80,
  prepare: () => plan.tile(-1, -1, 16),
  attach(id, points) {
    const group = createGroveInstances3D({ points, models, visible: p => !hidden.has(p.id) });
    scene.addChild(group.root);
    return group;
  },
  detach(id, group) { group.root.removeFromParent(); }
});
stream.focus([{ id: 'west', x: -8, z: -8 }], { x: -8, z: -8 });
stream.pump({ maxStarts: 1, maxCommits: 1, budgetMs: 2 });
```

### Plan without drawing

- Give the sampler integer world coordinates in centimetres. Return integer `heightCm`, `density` from 0 to 1000 and integer habitat channels. A species can weight a channel with a `[low, peak, high]` band under `habitat`. Age and species weights are positive integers. The game supplies the surface, species and models.
- `null` means bare ground. `undefined` raises `GroveTerrainUnavailable3D` with the missing coordinates, even if the sample belongs to a neighbouring tile. Supply independent ground data for unloaded queries. A terrain stream alone cannot tell the height of an unloaded tile. When replaying saved IDs, keep those that raise `GroveTerrainUnavailable3D` pending and retry `at` after the missing terrain arrives. Propagate other errors. A normal `undefined` result from `at` means there is no matching point.
- `plan.tile(i, j, size)` takes tile indices and a side in metres (default 128). `plan.region(x, z, width, depth)` excludes the high edges. `plan.query(x, z, radius)` includes the circle boundary. Metres round to centimetres. `plan.at(id)` returns a matching point or undefined. `GROVE3D_LIMITS` caps each query at 262144 cells including the neighbour ring. Split larger regions. Tile sides cannot exceed 200,000 m and query radii cannot exceed 100,000 m.
- For a fully resident square of tiles around the camera, multiply the tile side by the number of extra rings to get the minimum clearance to the outer edge. Cover the visible distance plus the largest horizontal crown radius and movement while preparing the next tiles. For example, two rings of 96 m give at least 192 m, leaving 34 m for crown and motion at a 158 m view distance. Check that the entire square fits the region count. For distance selection, set each region’s radius to cover its half diagonal and allow for missing or pending tiles.
- Each cell has at most one candidate. A higher priority neighbour wins a spacing conflict. Equal priorities go to the earlier row, then column. Each candidate competes even if another one will displace it. The ID combines seed, version, layer, cell indices and slot. Increment the version when changing the grid, terrain or rules. Store removed IDs in the game and filter after placement so the remaining plants stay put.

### Publish and replace

- Supply a model map to `createGroveInstances3D`. By default `kind` selects a model. Use `modelKey` for age and other variants. A model has mesh `levels`, optional `shadow` geometry with its material, and an optional `impostor`. Set `shadowFrom` to switch from the nearest mesh to a shadow-only mesh and `shadowDistance` to cap casting. Omitting `shadowFrom` keeps ordinary shadow detail. All levels together must fit within eight slots.
- The group borrows its models and owns its instance slots. For a ray hit, use `group.idAt(hit.object, hit.instanceId)` to recover the stable ID. Change visibility with `group.setVisible(id, false)` and update the game's hidden set separately. Do not save a slot number. Remove the root on retirement. After the last group, dispose of the stream and release materials, geometry and pictures through their owner.
- Use stable region IDs for `focus`. Prepare each tile by ID in a multi-tile scene. Pass the cancellation signal to asynchronous producers. `invalidate(id)` requests a replacement and keeps the old handle available until a synchronous `attach` succeeds. If `attach` fails, leave the previous handle intact and throw. The queue reports the failure through `onError` and `stats()` without rethrowing it from `pump()`. The default preparation timeout is 30 seconds, checked on a pump or when the result arrives. Call `invalidate` again to retry. `discard` releases unclaimed data, `detach` releases accepted handles.
- `maxPending` counts current preparations and waiting results. `maxStarts` and `maxCommits` limit attempts per pump. The time budget is checked between callbacks and cannot interrupt a synchronous build. An uncooperative cancelled worker can still run. This helper does not account for bytes. Use `createRegionStream3D` directly when the priority is a byte reservation. Measure generation, transfer, attachment, upload and drawing separately.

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
await renderer.preparePipelines(scene, camera); // on a loading screen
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

In the example below, four cascades reach 260 units. WebGPU at 2560 × 1440 on an Apple M4 Pro, camera still:

| Casting | Triangles in shadow maps | Median frame |
| --- | --- | --- |
| As shown in the picture | 19.0 million | 25.5 ms |
| `shadowLevelBias: 1` | 6.3 million | 16.5 ms |
| `shadowLevelBias: 2` | 3.0 million | 11.5 ms |
| Leaves within 25 units, solid lumps beyond | 5.1 million | 9.7 ms |
| No shadows | 0 | 5.8 ms |

Cut-out leaves cost a shadow map more than their number of triangles says. With the coarsest leaves in place of lumps from 25 to 50 units, the frame took 16.2 instead of 10.4 ms for 0.7 million more triangles. The lumps show in the light on a crown: past 25 units its shaded core looks smoother.

Measure before turning shadows off to save time. At one place deep in the same wood, with leaves all over the screen, a frame took 13.7 ms with shadows and 16.6 ms without, though the picture drew the same triangles. The reason is not known; a darker sun changed nothing.

Where a separate low mesh casts for an object that is no mass of instances, as [simpler models for shadows](world3d.md#simpler-models-for-shadows) describes, three things are easily missed. Reflection probes and mirror cameras see every layer unless their `layerMask` leaves the bit out as well. The casting mesh answers rays until `pickable` is false. And past its `cullDistance` it casts no more, as it is not drawn.

## Impostors

`bakeImpostor3D(renderer, model, options)` draws the model from `grid` × `grid` directions of the upper half sphere, 8 × 8 by default, into two pictures of `grid` × `tile` texels: colour with coverage, and normals with height. One model takes about half a second. The pictures are plain bytes: save them as PNG and give them to `createImpostor3D` later instead of baking on every start.

- The light, shadows and fog of the scene fall on the picture as they do on the model, because it holds normals and height.
- `tile` should match the size of the model on the screen where the pictures take over. A tree of 7 units, 170 units away, covers about 63 pixels at 1440 lines and a field of view of 50 degrees; `tile: 128` leaves room for trees twice as large. Nearer, the pictures look soft: move the switch outward or bake 256.
- Colours come from `color`, `map` and vertex colours, normals from the geometry. Normal maps, custom shaders, metal and light of its own are not in the pictures. Skinned, morphing, blended and instanced models are refused with the reason.
- Seen from below, an impostor shows its view at the horizon.

## What it costs

The example draws 200,000 trees and nine houses on four square kilometres. About 58,000 are in view and 25,000 in the shadow maps. Milliseconds from frame to frame on an Apple M4 Pro, median / 95th percentile, camera walking, drawn at the size of the canvas without post passes:

| | WebGPU, 2560 × 1440 | WebGL2, 2560 × 1440 | WebGPU, 1920 × 1080 | WebGL2, 1920 × 1080 |
| --- | --- | --- | --- | --- |
| Everything on | 9.5 / 11.5 | 12.8 / 14.2 | 7.9 / 10.7 | 10.6 / 12.8 |
| Without shadows | 6.4 / 8.1 | 6.8 / 9.4 | 3.7 / 6.2 | 3.5 / 6.1 |
| Without trees | 0.9 / 2.3 | 1.5 / 2.9 | 1.0 / 2.1 | 1.5 / 2.7 |
| The trees as `InstancedMesh3D` of the coarsest model | 191.8 / 229.1 | 189.7 / 192.8 | 182.0 / 185.7 | 186.1 / 188.5 |

Other programs ran on the machine, so compare the rows and do not take them for a promise. `render()` took 1.1 ms of the CPU on WebGPU and 0.8 ms on WebGL2 while walking, and 0.3 ms while standing still.

`mass.stats` says how many instances and draws the last picture and its shadow maps took. `renderer.info.features` holds `mass` and `impostor` with `active` when they were in the picture.

## On other backends

- **WebGL2** draws the same picture. There, one run of instances takes a few more calls, as WebGL2 has no first instance in a draw. To link the programs of this mass alone, call `preparePrograms([{ mesh: forest, material }])`: one request covers all levels.
- **Hosts using the plain-instance fallback** draw ordinary instances of the models. The desktop WebGPU renderer uses masses directly. The fallback draws what the camera sees, the nearest 4,096 of each level, without dithering, and the coarsest model where the pictures would be. The player says `mass-as-plain-instances` once. `createPlainMass3D(mass)` does this for any other host that draws no masses: call its `update(camera)` and add its `meshes` where the mass stands.
- An own renderer pass that asks for movement, such as anti-aliasing over time, gets it on WebGPU: a mass writes how far its node and the camera have moved. An instance that `setInstance` moves is simply elsewhere in the next frame. The dither keeps its pattern on the screen, which such a pass smooths.

## Limits

- An instance has no motion or skeleton of its own; use `InstancedMesh3D` or `SkinnedInstancedMesh3D` for things that move. A vertex hook of the material, such as wind, runs for each instance at its own place.
- One scale for all three axes, so that normals and the sizes of shadows stay right. Scale the node of a mass alike on all axes too when its last level is an impostor: models stretch with the node, pictures do not.
- Places and sizes go up to 1e12; `setInstance` refuses what 32-bit numbers cannot hold.
- `overrideMaterial` draws models only, and the coarsest one stands where pictures would.
- Navigation, physics and `.glb` export leave a mass out. Scene files list it under `skipped`. [Light probe bakes](world3d-indirect-light.md) take the coarsest model of each instance near the probes; their `filter` can leave the mass out.

The example [forest](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/forest.mjs) grows 200,000 trees on four square kilometres and has a switch for each part. Run it with the [open world examples](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/README.md).

## Preparing detail before a view opens

All settings below are optional. Keep the current view drawable while preparing its successor. Count loading time separately from the first draw and later frames.

### Material uploads

On the concrete WebGPU or WebGL2 renderer, finish file reads and decoding, then keep the camera, object hierarchy, materials and texture versions stable.

```ts
await renderer.preparePipelines(scene, camera);
await renderer.prepareSceneTextures(scene, camera, {
  signal, budgetMs: 2, maxBytesPerSlice: 2 * 1024 * 1024, maxPerSlice: 16
});
if (!signal.aborted) renderer.render(scene, camera);
```

The promise resolves without a value. Discard an obsolete request when it rejects. An unfinished upload stays private. Completed resources can remain cached. A slice always admits a pixel row or a compressed block row. Allocation, mip generation and driver work can take longer than the CPU target. A custom `yieldFrame` must actually yield and settle. The ordinary texture path accepts supported CPU pixel buffers and block chains. A resident tail of a `StreamedTexture3D` can also be sliced. Schedule file reads and promotions separately. Image and video sources, cube maps and render targets follow their usual draw paths. A later view or device replacement can require another preparation.

An eligible explicitly prepared static block chain above 8 MiB can change resolution under pressure. The renderer keeps the bound copy until the replacement completes. The existing 64/48 MiB pressure thresholds and 96 MiB overlap limit count logical material allocations. A transition that cannot fit waits. These values do not measure free VRAM.

### One clock for a rig and a crowd row

Give each dedicated rest-pose rig the same bind space, bone order and clip order used to bake the table. The root sets placement. Keep the rig outside the crowd. Create the handoff once.

```ts
const actor = createCrowdHandoff3D({ crowd, index, root, mesh, clips, keepLiveWhileBlending: true });
// Once per step for the whole crowd, then sync every actor before drawing any view.
crowd.update(dt);
const actual = actor.sync(near ? 'live' : 'baked');
actor.boneWorld(gripBone, matrix);
```

Use the resulting matrix for a separate prop. Read `actor.reason` if a baked request stays live. Examples include a placement track, a vertex color, second UV or explicit tangent needed by the material. A baked pose interpolates sampled matrices. Enable the blend option for exact live mixing while two clips contribute. Budget for those extra live draws. The game chooses distances and owns collision, props and resources. Call `actor.dispose()` before reusing a row.

### Missing levels and offline checks

Construct `SparseLod3D` with stable `{source, object, distance, ready}` roots. Begin at source and distance zero, increase both strictly, and keep at least one ready. For 0/2/4/5, `sourceFor(3)` returns 2. `currentSource` identifies the visible source. `currentLevel` is the compact index. Both start at -1 before selection. When the main view requests a missing level, keep the original `pending` ticket. Prepare resources outside the scene. If the ticket is still current, attach them to its root and call `commit(ticket)` synchronously. An accepted level appears at the next selection. Release stale results yourself. Use `cancel(ticket)` on failure. Release a loaded level only when `evict(source)` returns true. The current or only drawable level stays available. Keep the source list in the application when rebuilding the scene.

For a static, ungrouped, indexed triangle mesh, `simplifyStaticLod` in `tools/adaptive-lod.mjs` tries a triangle target and up to four denser targets from the original. Inspect `attempts`. The three 128 × 128 masks compare intersection over union, components, holes and optional model-space probes. On failure the result borrows the original. Dispose only an accepted replacement. Inspect oblique views, seams, shadows and small moving parts separately.

### Submission and material choices

- Start with `maxRepackRows: 0` on a mass. A positive limit lets each view gather static rows in order when that saves draws. Check extra transfers for each camera and shadow against the draw calls saved.
- Use `node tools/encode-textures3d.mjs leaves.png --format bc7 --alpha-cutoff 0.5` for a positive matching cutout threshold. Coverage is approximated before compression. Inspect decoded levels. For linear glTF occlusion, roughness and metallic data use `--format bc7 --orm` instead. This averages red and blue and uses root mean square for green. Other channel layouts need their own filter.

### Four repeatable checks

After building, run `node --test tests/world3d/world3d-detail-scenes.test.mjs`. T1 combines a 4K ordinary chain with eight streams. T2 changes poses on 100 synthetic mounts with 32 bones each. T3 requests late sparse levels. T4 moves the camera in front of a gate in a field of 214 instances. The extra `mask` view checks leaves. For an offline device comparison generate assets in a new directory with `node tools/world3d/detail-assets.mjs <new-directory>`, package `tools/world3d/detail-player.mjs` with the desktop WebGPU preparer and those assets, and run the player with `--headless --no-dialog --frames 216 --search "?case=T2&mode=new&length=120"`. Repeat with `mode=base` on the same backend. Check all 120 DETAIL_FRAME records and DETAIL_SUMMARY before comparing final captures. Extend the outer frame limit if preparation takes longer. These are workload comparisons. Submission time and GPU pass time do not measure display latency.
