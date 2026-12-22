# 用代码做角色的形状和表面

[English](../../en/docs/world3d-character-shapes.md) | 简体中文

[用代码做模型](world3d-app.md)从平滑相连的圆润零件开始。做一个角色还需要四样东西，本页逐一说明：沿曲线延伸的身体、自己写的距离函数、网格容纳不下的过细零件的报告，以及模型移动时不会滑走的表面材质。

## 尾巴、角和头发：`sdfSweep`

`sdfSweep(points, radius, options)` 让一个圆形截面沿着穿过各点的平滑曲线延伸。用胶囊体拼的尾巴，每个接头都会鼓起一块；这种形状没有接头。

```js
import { sdfEllipsoid, sdfSweep, sdfUnion } from '@egret/engine/world3d';

const RED = 0xf0a040, WHITE = 0xffffff;
const tail = sdfSweep(
  [[0, 0.62, -0.62], [0, 0.6, -0.95], [0, 0.72, -1.28], [0, 1.02, -1.45], [0, 1.36, -1.36], [0, 1.58, -1.16]],
  [0.07, 0.13, 0.2, 0.23, 0.17, 0.02],
  { colors: [RED, RED, RED, RED, WHITE, WHITE] }
);
const fox = sdfUnion([sdfEllipsoid([0.24, 0.24, 0.5], { at: [0, 0.65, 0], color: RED }), tail], { smooth: 0.08 });
```

- **`points`**：2 到 256 个点。两个点得到一段直的身体。相邻两点重合会被拒绝。
- **`radius`**：一个数、每点一个数，或 `[起点, 终点]`。各点之间按长度平滑变化，不会超出给出的值。0 收成尖端。
- **`aspect`**：截面厚度占宽度的比例，写法与 `radius` 相同。1 是圆形，0.3 适合扁平的发束、耳朵、叶子和飘带。
- **`facing`**：曲线起点处扁平面的朝向，之后沿曲线传递，不会扭转。
- **`colors`**：每点一个颜色，或 `[起点, 终点]`，按长度过渡。它与 `color` 二选一。
- `at`、`rotation`、`scale` 和 `color` 的用法与其他零件相同，也能参与合并、挖切、镜像、骨骼绑定和 `sdfPattern`。

圆形截面之外的距离是精确的，所以 `smooth` 能像融合球体一样把它均匀地融进身体。扁平截面的距离误差一般不超过形状大小的千分之一；如果在小于自身宽度的范围内急转弯，弯角旁边的距离可能偏大百分之几，网格生成已为此留出余量。

计算时会逐段测量并跳过远处的段，所以一条长卷发只比一只短角慢一点。扁平截面比圆形截面慢：在开发用的计算机上，用 Node 以分辨率 64 生成 40 束头发，圆形截面用了 1.6 秒，扁平截面用了 2.8 秒。这类模型请用 `tools/bake-models.mjs` 提前烘焙。

## 自己写的距离函数：`sdfField`

`sdfField(distance, bounds, options)` 用一个以 x、y、z 为参数的函数生成零件：内部为负，外部为正，单位是长度。`bounds` 是 `[minX, minY, minZ, maxX, maxY, maxZ]`，形状必须在这个范围内。

```js
import { sdfField } from '@egret/engine/world3d';

const bead = sdfField(
  (x, y, z) => Math.hypot(x, y, z) - 0.3 - 0.02 * Math.sin(20 * y),
  [-0.35, -0.35, -0.35, 0.35, 0.35, 0.35],
  { slope: 1.4, color: (x, y) => (Math.sin(20 * y) > 0 ? 0xd04030 : 0xf0e0c0) }
);
```

- **`slope`**：每单位长度内函数值最多变化多少。默认 1，即真正的距离。变化更快的公式会除以这个数，这样它的融合和明暗才与其他零件一致。
- **`clip: true`**：在边界处把形状齐平切断，用于无限延伸的函数，例如 gyroid 曲面或起伏的地面。
- **`color`**：一个颜色，或以位置为参数的函数。

创建形状时，会先在一个网格上试算这个函数。遇到以下情况会抛出 `WORLD3D_INPUT_INVALID` 并说明位置：

- 返回值不是有限的数；
- 同一个点两次给出不同答案，例如用了 `Math.random()`；
- 在表面处直接跳变而不经过 0，例如只回答“里面还是外面”的函数；
- 变化速度超过 `slope` 允许的范围，错误信息会给出能通过的 slope；
- 表面处变化太慢，无法用来融合和计算明暗；
- 远离表面处的变化比表面处快很多倍，例如高次多项式；错误信息会给出应当截断的上下限；
- 没有设置 `clip` 却超出边界，或者边界内没有表面。

试算网格的最长边有 16 格，更小的问题可能漏掉。之后生成网格时如果遇到不是数的值，也会同样抛出错误，不会留下破洞。边界之外不会调用这个函数。

形状里保存的是你的函数，所以不能发送给 worker，也不能存盘。请用 `exportGlb3D` 或 `tools/bake-models.mjs` 保存网格。

## 网格容纳不下的过细零件：`checkSdfGeometry3D`

网格在一个三维格子上生成，最长边有 `resolution` 格。比一格还细的零件可能从格点之间穿过，结果要么整个消失，要么断成一串珠子，而模型的各项数字看上去都正常。

```js
import { checkSdfGeometry3D, createSdfGeometry3D, sdfCapsule, sdfSphere, sdfUnion } from '@egret/engine/world3d';

const cat = sdfUnion([sdfSphere(0.4), sdfCapsule([0.25, 0.1, 0.25], [0.55, 0.15, 0.4], 0.006)]);
const { thin, enough } = checkSdfGeometry3D(cat, { resolution: 64 });
// thin: [{ at: [0.52, 0.15, 0.39], thickness: 0.012, length: 0.29, resolution: 120 }], enough: 120
const geometry = createSdfGeometry3D(cat, { resolution: Math.min(192, enough) });
```

`thin` 列出网格会丢失或弄断的零件，最长的在前，最多 32 个。每一项给出零件内部的一个位置、厚度、长度，以及能容纳它的 `resolution`。末端收成锐边的叶子或带子可能需要更高的分辨率才能保住边缘，请用新的分辨率再查一次。`enough` 是能容纳全部零件的分辨率。允许的最大值是 192；需要更高分辨率的零件，应当加粗，或者单独做成一个网格。`cell` 是一格的大小：厚度达到 1.5 格的零件，无论在什么位置都能保住。

这个函数也接受已经生成的几何体，会去检查生成它的形状。不是由 `createSdfGeometry3D` 生成的几何体（包括从文件加载的）返回 `undefined`。耗时通常比生成网格短；薄片很多的模型可能需要两倍的时间。

尖端、边缘和接缝在末端都很薄，但不会被报告。缺失的一段至少要有三格长，并且达到模型最长边的二十五分之一才算；完全脱离的零件无论大小都会报告。连接两个粗大部分的细颈如果让网格断成两块，更短也会报告；不到三格左右的仍可能漏掉。

`tools/model-preview.mjs` 会在 `notes` 里给出同样的信息：

```text
mesh loses or breaks up a part 0.02 thick and 0.68 long near [-0.8, 0.42, -0.08], thinner than its cells of 0.04: give it resolution: 145 or make it 0.06 thick
```

## 固定在模型上的表面：`space: 'object'`

`createSurfaceMaterial3D` 默认把图案固定在世界里，所以墙和旁边的柱子共用一片木纹。模型移动时会从图案中穿过：扔出去的木箱，木纹会在表面滑动。设置 `space: 'object'` 后，图案位于网格几何体自己的坐标里，会一直贴在模型上。

```js
import { createSurfaceMaterial3D } from '@egret/engine/world3d';

const wall = createSurfaceMaterial3D({ surface: 'wood' });
const crate = createSurfaceMaterial3D({ surface: 'wood', space: 'object' });
```

- 图案随网格、随 `InstancedMesh3D` 的每个实例一起移动、旋转和缩放。对于带骨骼或变形目标的模型，图案按摆姿势之前的形状铺设，并跟着表面走。
- `scale` 是几何体每个单位里的图案单位数。网格放大一倍，纹理也放大一倍；各轴缩放不同会把纹理拉长。
- 每个网格有自己的坐标。同一个角色的两个网格在相接处不再共用图案：请合并几何体，或者把整个角色做成一个距离场。所有实例的纹理都相同。
- `BatchedMesh3D` 的图案位于整个批次的坐标里，因为各零件在进入着色器之前就已经摆好位置。
- 每帧重写顶点位置的几何体（例如布料和绳子）会从图案中穿过，这种情况请用贴图。

建筑和场景继续用默认的 `'world'`，它的着色器没有变化。

自己写的着色器在 `createCustomShader3D` 里设置 `objectSpace: true`，就能读取同样的坐标。片元钩子和法线钩子可以使用 `objectPosition`、`objectNormal` 和 `objectSlopeToWorld(slope, normal)`，在 GLSL 和 WGSL 中名称相同。不设置这个标志，就没有这些名称，生成的程序也与以前完全相同。钩子的说明见[风格化与自定义材质](world3d.md#风格化与自定义材质)。

浏览器里的两个渲染器都能绘制这些表面。不运行自定义着色器的原生宿主只画标准材质，两种空间的图案都没有。

## 检查了什么

`tests/world3d/world3d-sdf-forms.test.mjs` 在 Node 里检查形状：延伸体在每个点处的粗细与要求一致；扁平截面在弯曲处与圆形截面一样平滑；扁平圆锥的距离是精确的；形状不会超出边界；有问题的函数会被拒绝；各种角度的细杆和薄片要么完整保留，要么被报告。

`tools/verify-world3d.mjs` 在两个渲染器上绘制物体空间的木纹、砖和布料，把模型移动、放大、实例化、绑定骨骼、变形和镜像，再逐一与静止时的画面比较。2026-12-22 在 Windows 11 的 Edge 159 上，平均差异不超过 0.0002（满刻度 255），而同样的表面固定在世界里时至少是 4。同一天的[着色器普查](shader-variant-census.md)编译了全部新增变体。

没有在手机、Safari、Firefox 或原生宿主上运行。
