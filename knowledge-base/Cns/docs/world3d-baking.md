# 静态表面光照与离线射线查询

[English](../../en/docs/world3d-baking.md) | 简体中文

用 [World3D](world3d.md) 的光照贴图保存静态表面接收的间接光。保留动态物体的光照探针、实时直射和阴影。示例中的岩石来自 [岩石系统](world3d-rocks.md)。树叶、潮水、运动中的角色与地形变化应单独处理。

## 制作光照贴图

下例中 `W` 为 `@egret/engine/world3d` 模块，`root` 为静态场景根，`mesh` 为根下使用独立标准材质的三角网格。计算在 CPU 同步完成，安排在制作阶段或加载时。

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

- `createLightMapGeometry3D` 保留原始坐标、索引形式和材质组。返回的副本按法线和投影重叠分岛，拆开跨岛顶点并替换 `uv1`。原有遮蔽或自发光若共用该通道，需同步调整。非等比缩放时传入更新后的世界矩阵。直接使用自备 UV 时可跳过生成，主通道无重叠可设 `channel: 0`。坐标须在 [0, 1]，允许共边，不能退化。
- 两步使用相同的 `size` 和 `padding`。边长默认 256，允许 1 至 2048。岛的每侧默认留 2 像素，允许 0 至 32。过小的面可能没有独立采样点。自动展开限 65,536 个三角形、196,608 个原顶点、2,048 个岛。空间不足时增大贴图或拆分网格。
- `bakeLightMap3D` 以世界空间面法线采样。默认每个覆盖像素 32 条主射线，允许 1 至 1024，默认单段 40 米。线性天空光默认白色，`bounces: 0` 只算天空可见性，默认 1 增加一次漫反射。太阳只经反射贡献。运行时扣除已烘焙的天空光，避免重复照亮。用 `filter` 和 `layerMask` 选取遮挡物，必要时以 `albedo` 提供线性反射色。自定义着色器细节不会在 CPU 逐像素重现。
- 将线性 RGBA16F 纹理绑定至专用材质，关闭翻转和多级渐远纹理。检查 `coveredTexels`、`paddedTexels`、`triangleCount` 和实际 `rayCount`。移除时解除绑定、调用 `touch()`，恢复源几何，释放生成的副本与纹理。场景、材质或 UV 布局变化后重新制作。

## 导出与复核

在仓库完成构建后执行。只运行可信本地场景和程序。每条命令均需新输出目录。第二条需先按 `runtime-sdk/desktop/ray-query/README.zh-CN.md` 构建 Windows x64 辅助程序。

```text
node tools/bake-world3d.mjs --scene examples/open-world/kit/stone-court.mjs --out ../court-cpu
node tools/bake-world3d.mjs --scene examples/open-world/kit/stone-court.mjs --out ../court-dxr --dxr ../dxr/egret-ray-query.exe
```

场景模块导出 `createBakeScene3D(W)`，返回 `root`、接收器列表 `receivers`、`options` 和可选 `mirror`。每个接收器有独立的 `id` 与 `mesh`。检查 `manifest.json` 的哈希、大小与采样统计。贴图按小端半浮点存储，重载时对相同静态几何和变换重建布局。参考 `examples/open-world/kit/baked-court.mjs` 中的 `viewBakedCourt3D(W, manifest, bytes)`，由 `bytes(file)` 返回已验证的字节数组。用 `select(true, 'cpu')` 或 `select(true, 'dxr')` 切换倒影，首个参数切换贴图与均匀环境光。

## 光追的边界

`captureRayScene3D(root)` 捕获静态三角形与线性漫反射色，沿用探针的筛选规则。用 `intersect(origin, direction, reach)` 查询单位方向上最近的双面命中，距离以米计。三角形编号只在当前快照内有效。移动物体后需另取快照。

样例在固定机位向垂直于 Z 轴的平面镜发出反射射线。CPU 给出参考，Windows 可选用 DXR 1.1 批量求交。记录 `not-requested`、`unavailable` 或 `ready`，比较命中、图元、距离和相机后方的命中数。CPU 负责两组着色。WebGPU、WebGL2、DX12 和 Vulkan 载入预先计算的纹理。切勿把静态画面当成实时光追、移动设备支持或物理呈现时长的证据。
