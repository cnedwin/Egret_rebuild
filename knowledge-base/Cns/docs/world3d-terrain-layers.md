# World3D 的多层地面

[English](../../en/docs/world3d-terrain-layers.md) | 简体中文

`createTerrainLayersMaterial3D` 可以在一块地形上铺一到十六种地面：草、土、沙、碎石、岩石等。每一种都有颜色、凹凸、粗糙度和高度。两种地面相接的地方，较高的石头会从另一种里露出来，不会互相透明地渐变。悬崖从侧面投影，贴图不会被拉长。`scene.weather` 能把地面打湿，也能盖上雪。

各层只在 WebGPU 里绘制。WebGL2 和原生播放器会改画一张小图，代表整块地面，见[其他后端](#其他后端)。

## 最短用法

```js
import {
  createHeightField3D, createTerrain3D, createTerrainLayersMaterial3D, createTerrainWeights3D,
  createTextureArray3D, packTerrainLayer3D
} from '@egret/engine/world3d';

const field = createHeightField3D({ columns: 257, rows: 257, width: 512, depth: 512, sample: heightOf });
// 每张图都是同样大小的 RGBA 字节。
const maps = [grass, soil, rock].map(packTerrainLayer3D);
const colors = createTextureArray3D(maps.map(map => map.color), { anisotropy: 8 });
const surfaces = createTextureArray3D(maps.map(map => map.surface), { colorSpace: 'linear', anisotropy: 8 });
const weights = createTerrainWeights3D(field, [
  {},                                          // 草，铺在没有别的东西的地方
  { patches: { size: 18, amount: 0.4 } },      // 一片一片的土
  { slope: [0.25, 1] }                         // 陡坡上的岩石
], { width: 1024, height: 1024 });
const material = createTerrainLayersMaterial3D({
  colors, surfaces, weights,
  layers: [{ size: 2 }, { size: 3 }, { size: 9, heightBlend: 0.2 }]
});
scene.addChild(createTerrain3D(field, material));
```

[`examples/open-world/ground.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/ground.mjs) 画了半公里见方、十二层的地面，每一部分都有开关。

## 贴图

`packTerrainLayer3D({ width, height, color, normal, roughness, occlusion, heights })` 把一层的几张图合成材质要读的两张：`color` 是 sRGB 颜色，透明通道里放高度；`surface` 是线性数据，红绿放凹凸，蓝放粗糙度，透明通道放遮蔽。两张都是 `{ width, height, data }`，可以直接交给 `createTextureArray3D`。工具也可以直接写出这两个文件。所有层的图大小相同。

两个数组要按同一个顺序放好所有的层。`layers` 和权重也用这个顺序。

## 每一层铺在哪里

`createTerrainWeights3D(field, rules, options)` 按规则生成权重图。规则一条盖一条，最后一条在最上面。一条规则可以写 `height`（高度范围，两端可以用 `-Infinity` 和 `Infinity`）、`slope`（坡度范围）、`patches`（成片）、`strength`（强度），以及用来画小路或岸边的 `mask` 函数。结果是普通数据：`width`、`height` 和 `pages`，每页是 RGBA 字节，放四层。每个点的权重加起来是 255。最外圈的点正好在地面边缘上，没有往里缩半个点。

手绘的图也可以用，自己传入同样的对象即可。超出层数的通道不算数，所以三层的图带着透明通道也没有关系。要在游戏运行时涂改，就用 `createTextureArray3D(pages, { colorSpace: 'linear' })` 自己建数组，作为 `weights` 传入，再用 `setLayer` 换掉一页。只会上传这一页。

生成时间和点数、规则数成正比：在 Apple M4 Pro 上，1024 × 1024 个点、十二条规则约需 0.45 秒。请放在加载阶段或后台线程里做，结果可以直接转移过来。创建材质本身要在主线程上花几毫秒，用来生成那张小图；游戏过程中才到的地块，可以自己传入 `map`，这一步就省掉了。

每个像素混合权重最大的三层；需要从侧面投影的地方混合最大的两层。所以层数多少对耗时影响不大：例子的十二层平均每个像素读七到八次贴图，其中三次是权重，最多 21 次。

## 设置

| 设置 | 含义 | 默认 |
|---|---|---|
| `layers[].size` | 贴图重复一次覆盖多少米，0.01 到 100000 | 必填 |
| `layers[].heightBlend` | 0 是沿着石头的清楚边界，1 是均匀渐变 | 0.35 |
| `layers[].normalScale`、`layers[].roughness` | 凹凸强度；粗糙度的倍数；都是 0 到 16 | 1 |
| `triplanar` | 从多陡开始、到多陡完全改用侧面投影，或 `false` | `{ start: 0.2, end: 0.4 }` |
| `breakRepetition` | 各处错开贴图，让重复不再排成行 | `true` |
| `macroVariation` | 大范围的缓慢明暗变化 | 0.14 |
| `puddles` | 打湿后平地能积多少水 | 0.7 |
| `area` | 网格的贴图坐标不能用时，权重图覆盖的世界矩形 | 按网格 |

`setTerrainLayers3D(material, settings)` 可以在运行时一次改掉全部设置，不用重新编译，只上传几个数字。每次都要写全：没写的会回到默认值。

想对比或省时间，可以把 `terrain.material` 换成另一个材质。两个都会保持可用。`renderer.preparePipelines(scene, camera)` 准备的是当时地形上的那一个。

## 雨和雪

```js
scene.weather = createWeather3D({ wetness: 0.8, snow: 0.3 });
```

`wetness` 让地面变深、反光，并在平地的低处积水。`snow` 从上往下落：先落在平地上，先填石缝再盖住石头，墙上不会有。大约从 0.15 开始看得见，到 0.85 左右平地全白。场景里所有多层地面都会跟着变。

## 分块而没有接缝

跨过两块的边界时，有三样东西要连得上：

- **光照。** 在 `createTerrainStream3D` 中设置 `seamlessNormals: true`。边界会用两侧的高度计算明暗；邻块后到时会重算。
- **权重。** 给 `createTerrainWeights3D` 传入这一块中心的世界位置 `origin`，以及能回答边缘以外高度的 `beyond`。`mask` 收到的是这一块自己的坐标，需要加上中心位置。
- **贴图。** 按世界位置投影，自然连续。

在例子的丘陵上分成十六块测量：不开 `seamlessNormals` 时，边界两侧的法线最多相差 37.9 度；打开后相差 0 度。所有地块共用 `colors` 和 `surfaces`，每块有自己的权重和小图。

两个函数都会释放地块独占的纹理数组。用 `disposeSubtreeWithArrays3D(tile, { keep: [colors, surfaces] })` 保留共用的数组，返回值的 `textureArrays` 列出本次释放的数组，包括地块自己的权重图。没有释放任何数组时，这个列表为空。原有的 `disposeSubtree3D` 仍按 7.6 的约定返回四个列表。两种结果中的 `textures` 都只列出普通纹理和立方体纹理。

自己并排摆放多块地形时，`createTerrain3D(field, material, { beyond })` 接受同一个函数；邻块变化后，用 `terrain.refreshEdge(1, 0)` 重算东侧边界。

## 其他后端

这个材质底下是一个标准材质，各层画在上面。画不了各层时，显示它的 `map`。没有传 `map` 时，会用权重和每层的平均颜色生成一张小图，边长最多 256。远看是对的，近看会糊。`renderer.info.features.terrainLayers` 会写 `active` 或 `unavailable`；原生播放器会报告一次 `engine-shader-base-material`。

在 WebGL2 上近看地面时，`createTerrainMaterial3D` 的四层重复贴图效果更好。可以按 `app.backend` 或自己创建的渲染器选择。

## 限制

- `TERRAIN_LAYERS3D_LIMITS`：最多十六层，权重图每边最多 4096。
- 地面必须固定不动：贴图按世界位置投影，地形移动时贴图会在上面滑动。位置用 32 位数计算：离世界原点 9 公里看不出差别，46 公里处脚边的地面开始有方块感，92 公里处很明显。
- 镜头移动时，近处的草和向阳悬崖上的凹凸会有一点闪烁。打开[时间抗锯齿](world3d-temporal.md)就稳了；调小 `normalScale` 也有帮助。
- `material.color` 会给所有层染色；顶点颜色对各层不起作用。
- 各层的贴图是贴图数组，会全部留在显存里；`loadStreamedTexture3D` 不能加载数组。
- 之后再涂改权重，不会更新其他后端用的小图。
