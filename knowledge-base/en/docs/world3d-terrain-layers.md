# Ground of many layers in World3D

English | [简体中文](../../Cns/docs/world3d-terrain-layers.md)

`createTerrainLayersMaterial3D` covers a terrain with one to sixteen ground materials: grass, soil, sand, gravel, rock and so on. Each has a colour, bumps, a roughness and a height. Where two meet, the higher stones of one stand out of the other, instead of both fading through each other. Cliffs are projected from their sides, so they are not smeared. `scene.weather` wets the ground and lays snow on it.

The layers are drawn on WebGPU. WebGL2 and native players draw one small picture of the whole ground in their place; see [other backends](#other-backends).

## The shortest way

```js
import {
  createHeightField3D, createTerrain3D, createTerrainLayersMaterial3D, createTerrainWeights3D,
  createTextureArray3D, packTerrainLayer3D
} from '@egret/engine/world3d';

const field = createHeightField3D({ columns: 257, rows: 257, width: 512, depth: 512, sample: heightOf });
// Every picture is plain RGBA bytes of one size.
const maps = [grass, soil, rock].map(packTerrainLayer3D);
const colors = createTextureArray3D(maps.map(map => map.color), { anisotropy: 8 });
const surfaces = createTextureArray3D(maps.map(map => map.surface), { colorSpace: 'linear', anisotropy: 8 });
const weights = createTerrainWeights3D(field, [
  {},                                          // grass, wherever nothing else lies
  { patches: { size: 18, amount: 0.4 } },      // soil in patches
  { slope: [0.25, 1] }                         // rock on steep ground
], { width: 1024, height: 1024 });
const material = createTerrainLayersMaterial3D({
  colors, surfaces, weights,
  layers: [{ size: 2 }, { size: 3 }, { size: 9, heightBlend: 0.2 }]
});
scene.addChild(createTerrain3D(field, material));
```

[`examples/open-world/ground.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/ground.mjs) draws half a kilometre with twelve layers and has a switch for each part.

## The pictures

`packTerrainLayer3D({ width, height, color, normal, roughness, occlusion, heights })` packs the pictures of one layer into the two that the material reads: `color`, sRGB with the height in alpha, and `surface`, linear, with the bumps in red and green, the roughness in blue and the occlusion in alpha. Each is `{ width, height, data }`, as `createTextureArray3D` takes it. Tools may write these two files themselves. All layers have one size.

Give the two arrays all of the layers in one order. That order is also the order of `layers` and of the weights.

## Where each layer lies

`createTerrainWeights3D(field, rules, options)` makes a map from rules. Rules are laid one over another, the last on top. A rule may name a range of `height`, whose ends may be `-Infinity` and `Infinity`, a range of `slope`, `patches`, a `strength`, and a `mask` function for a path or a shore. The result is plain data: `width`, `height` and `pages`, RGBA bytes with four layers to a page. The weights of a texel add up to 255. The outermost texels lie on the edge of the ground, not half a texel inside it.

A painted map works as well: pass such an object of your own. Channels past the last layer are left out, so the alpha of a picture for three layers does no harm. To paint while the game runs, make the array yourself with `createTextureArray3D(pages, { colorSpace: 'linear' })`, pass it as `weights`, and replace a page with `setLayer`. Only that page is uploaded.

Making a map takes time in proportion to its texels and rules: about 0.45 s for 1024 x 1024 texels and twelve rules on an Apple M4 Pro. Do it while loading or in a worker; the result can be transferred. Making the material itself takes a few milliseconds on the main thread, for its small picture; for tiles that arrive during play, give a `map` of your own and that is skipped.

At any pixel the material blends the three strongest layers, or the two strongest where it projects from the sides. The number of layers therefore costs little: with the twelve of the example a pixel reads seven to eight pictures on average, three of them pages of weights, and 21 at most.

## Settings

| Setting | Meaning | Default |
|---|---|---|
| `layers[].size` | Metres one repeat of the pictures covers, 0.01 to 100000 | required |
| `layers[].heightBlend` | 0: a sharp border that follows the stones; 1: an even fade | 0.35 |
| `layers[].normalScale`, `layers[].roughness` | Strength of the bumps; multiplies the roughness; each 0 to 16 | 1 |
| `triplanar` | Steepness where projection from the sides begins and is complete, or `false` | `{ start: 0.2, end: 0.4 }` |
| `breakRepetition` | Shift the pictures from place to place, so that repeats do not line up | `true` |
| `macroVariation` | Slow changes of shade across the land | 0.14 |
| `puddles` | How much water stands on level ground when it is wet | 0.7 |
| `area` | World rectangle the weights cover, when the texture coordinates of the mesh do not | the mesh |

`setTerrainLayers3D(material, settings)` changes all of them at once while the game runs. Nothing is compiled or uploaded but a few numbers. Give every setting again: one left out returns to its default.

To compare or to save time, swap `terrain.material` with another. Both stay ready. `renderer.preparePipelines(scene, camera)` prepares whichever is on the terrain at the time.

## Rain and snow

```js
scene.weather = createWeather3D({ wetness: 0.8, snow: 0.3 });
```

`wetness` darkens the ground, makes it shine and fills the hollows of level ground with puddles. `snow` settles from above: on level ground first, between the stones before it covers them, and never on a wall. It begins to show at about 0.15, and level ground is white from about 0.85. Every layered ground of the scene follows both.

## Tiles without seams

Three things have to run on across the border of two tiles:

- **Light.** Set `seamlessNormals: true` on `createTerrainStream3D`. A border is then shaded from the heights on both sides, and again when the neighbour arrives later.
- **Weights.** Give `createTerrainWeights3D` the world position of the tile's centre as `origin`, and `beyond`, which answers heights past the edges. A `mask` receives points of the tile's own field: add the centre to them.
- **Pictures.** They are projected by world position, so they run on by themselves.

On the hilly ground of the example, in sixteen tiles, normals on the two sides of a border differ by up to 37.9 degrees without `seamlessNormals` and by 0 degrees with it. Share `colors` and `surfaces` between all tiles; each tile has its own weights and its own small picture.

Both disposal functions release the texture arrays the tile owns. Use `disposeSubtreeWithArrays3D(tile, { keep: [colors, surfaces] })` to keep shared arrays alive. Its `textureArrays` list contains the released arrays, including the tile’s own weights, and is empty if none were released. The original `disposeSubtree3D` returns the same four lists as in 7.6. In both reports, `textures` contains only ordinary and cube textures.

For terrains you lay side by side yourself, `createTerrain3D(field, material, { beyond })` takes the same function, and `terrain.refreshEdge(1, 0)` shades the east border again after its neighbour changed.

## Other backends

The material is a standard one with the layers over it. Where they cannot be drawn its `map` shows instead. Without a `map` of yours a small picture, at most 256 texels wide, is made from the weights and the average colour of every layer. It is right from afar and blurred close by. `renderer.info.features.terrainLayers` says `active` or `unavailable`; a native player reports `engine-shader-base-material` once.

On WebGL2 a ground seen close by looks better with the four repeating layers of `createTerrainMaterial3D`. Choose by `app.backend`, or by the renderer you made.

## Limits

- `TERRAIN_LAYERS3D_LIMITS`: sixteen layers, and weight maps of up to 4096 texels a side.
- The ground must stay where it is: pictures are projected by world position. A terrain that moves slides under them. Numbers of 32 bits place them: 9 km from the origin of the world nothing shows, at 46 km ground at your feet begins to look blocky, and at 92 km it does so clearly.
- Bumps on near grass and sunlit cliffs glitter a little while the camera moves. [Temporal anti-aliasing](world3d-temporal.md) steadies them; a smaller `normalScale` helps too.
- `material.color` tints all layers. Vertex colours do not reach them.
- The pictures of the layers are texture arrays and are held entirely; `loadStreamedTexture3D` does not load arrays.
- Painting weights later does not change the small picture of the other backends.
