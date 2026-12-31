# World3D 同时混合更多变形目标

[English](../../en/docs/world3d-morph-influences.md) | 简体中文

[World3D](world3d.md) 的网格不管有多少变形目标，平时只混合最强的八个。一张有 52 个形状的脸，一边说话一边笑，会同时动到二三十个，弱的那些就不见了：下巴合上了，一边嘴角不动。`maxMorphInfluences` 让一个网格最多同时混合 32 个。

从 `@egret/engine/world3d` 导入 `MAX_MORPH_INFLUENCES_3D` 可读取上限 32。`MESH3D_LIMITS` 仍使用 `maxBones`、`maxInstances` 和 `maxMaterials` 三个键，已有的副本和标签表可继续使用。为兼容使用过开发版的 JavaScript 代码，内置表保留不可枚举的 `maxMorphInfluences` 属性。

## 用法

```js
const { scene } = await loadGltf3D(bytes);
scene.traverse(node => {
  if (node instanceof Mesh3D && node.geometry.morphTargets.length > 8) node.maxMorphInfluences = 32;
});
await renderer.preparePipelines(scene, camera);
```

这个数是整数，从 8 到 `MAX_MORPH_INFLUENCES_3D`，也就是 32。写别的会报 `WORLD3D_INPUT_INVALID`。有权重的目标比这个数还多时，画权重最大的那些。不是有限数的权重当作 0。

最后一行让着色器在第一帧之前就备好，WebGPU 和 WebGL2 上都一样。只想准备这一个网格时，WebGL2 还可以用 [`preparePrograms`](world3d.md#webgl2-程序预准备)：颜色一次，再带 `pass: 'shadow'` 一次。

`createFacePlayer3D` 按每个网格自己的数来：放不下的让它淡出，`face.leftOut` 说明少了几个。见[过场、表情和口型](world3d-cutscene.md)。

## 会怎样

- 超过 8 时，变形目标多于八个的网格改用另一个着色器。用哪个只看这个数，不看当时的权重，所以做什么表情都不会临时换着色器。请在模型载入时就设好。游戏运行中要来回切换的，两种设置各准备一次着色器。
- 权重为 0 的目标不占显卡时间。允许 32 个但很平静的脸，和只允许 8 个时一样快。
- 没改过这个数的网格，画法和以前一样，着色器也是原来那个。
- 颜色、深度和阴影几遍绘制，以及运动向量、实例、骨骼、自定义着色，都按同一个数来。WebGPU 和 WebGL2 都支持。
- `clone()` 和 `serializeScene3D` 会保留这个数。`.glb` 没有地方存它：`exportGlb3D` 会写出全部目标和权重，并告诉 `onLoss`；载入后要重新设一次。
- 包围范围本来就把所有目标都算进去了。点选用的是没有变形的样子，所有带变形的网格都是这样。
- `createSkinnedInstancedMesh3D` 做的人群，表里只存前 16 个目标。这个数允许的话，最多画 16 个。
- 运行时 SDK 里自己画三维的原生播放器，会混合所有有权重的目标，不看这个数。

每个目标的每个顶点占 16 字节显存，带法线是 32 字节。下面这张脸有 52 个目标、21,291 个顶点：35 MB。几乎不改变表面朝向的目标可以不带法线；用不着变形的网格不要带目标。

## 实测

`examples/open-world/faces.mjs` 是一个有全部 52 个形状的头，在说话、歪着嘴笑、看向一边，32 个形状一起动。按[例子说明](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/README.zh-CN.md)打开 `/examples/open-world/lab.html?name=faces`，可以在 8、16、32 之间切换。

每帧的显卡毫秒数，取 32 帧的中间值，各量两遍：

| 1920 x 1080，不开阴影 | 8 | 16 | 32 |
| --- | --- | --- | --- |
| WebGPU，一个头 | 0.39 到 0.85 | 0.46 到 0.92 | 0.52 到 0.92 |
| WebGPU，十二个人 | 1.57 | 1.57 | 1.77 到 2.10 |
| WebGL2，一个头 | 0.60 到 0.61 | 0.66 到 0.68 | 0.77 到 0.79 |
| WebGL2，十二个人 | 1.77 到 1.78 | 2.09 到 2.11 | 2.88 |

画阴影贴图时形状要再混合一遍。用三级阴影时，WebGPU 上十二个人各遍绘制加起来是 2.03、2.36、3.34 毫秒。`render()` 的耗时不随这个数变化。机器是 Apple M4 Pro，无头的 Microsoft Edge 159，2026-12-30，当时还在做别的事，所以这些数只适合互相比较。两种后端之间，一个头的画面有 1.2 % 的像素不完全相同，差别超过 255 分之 16 的占 0.12 %。

## 限制

没有在 Windows、手机、Safari 和 Firefox 上检查过。这个头和它的形状都是用代码做的，没有试过扫描得到的脸。
