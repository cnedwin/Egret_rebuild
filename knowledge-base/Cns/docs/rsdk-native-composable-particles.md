# 可组合原生叠加粒子

[English](../../en/docs/rsdk-native-composable-particles.md)

可选能力 `world3d.composableParticles` 扩展现有 E3DB 驻留实例数据段。原生游戏复用同一几何，仅更新实例变换或归一化 RGBA 颜色的活跃区间，包括小数透明度。共享游戏同时声明 `world3d.composable`，实际原生可组合渲染器须报告至少版本 5。

```js
const particles = new InstancedMesh3D(geometry, material, capacity, 4);
// Existing material: alphaMode: 'blend', blending: 'additive',
// depthWrite: false, depthTest: true, and a supported shading profile.
particles.castShadow = false;
particles.setTransformAt(0, [0, 1, 0]);
particles.setColorAt(0, 1, 0.5, 0.25, 0.4);
particles.count = 1;

createPortableWorld3D(currentView, {
  composableWorld3D: true,
  composableParticles: true,
  residentGeometry: true,
  streamGeometry: true
});
```

E3DB 复用已有 32 字节实例组头部。位 0 标记可选的四浮点颜色数据段，位 1 标记叠加粒子组。粒子组必须匹配透明叠加绘制项，不得使用蒙皮调色板、投射阴影或写入深度。渲染先写不透明及剪裁透明深度，随后保留渲染列表中的透明绘制顺序。沿用原生实例着色器，将每实例 Alpha 乘入源像素透明度；叠加将该透明度加权的源 RGB 加入目标，保留目标 Alpha。

只有叠加实例允许每实例小数 Alpha。普通透明混合实例仍拒绝，因为单个实例组无法表达每个实例与其他透明绘制项之间的独立顺序。不透明与剪裁透明组仍要求 Alpha 为 1。变回不透明组时所有驻留颜色行都必须不透明，编码器与原生接收器不重新解释先前的驻留小数 Alpha。RGB 和 Alpha 必须是 [0, 1] 的有限值。更高动态范围发光、任意片元／顶点程序以及非叠加粒子组留作独立工作。保留单包 2 MiB、几何驻留 16 MiB、64 活跃组、每组 4,096 行及总共 8,192 行上限。

## 验证

```sh
node --test runtime-sdk/project/world3d-composable-particles.test.mjs
cargo test --offline --locked --manifest-path runtime-sdk/native/Cargo.toml
```

通过现有原生导出器或共享浏览器参考适配器打开 `runtime-sdk/examples/additive-particles`。两个控件分别改变 Alpha、使原先被遮挡的粒子移到前方。原创夹具由 `runtime-sdk/ios/particle-metal-fixtures.mjs` 生成：三个状态、九个解析像素探针、叠加组后方的普通透明绘制项、首帧后复用几何、独立 16 字节颜色与 64 字节矩阵增量。同游戏时刻恢复须复现原像素与驻留行。源码测试与实体渲染器验证分别记录；不据此认定所有粒子着色器、移动设备、性能或视觉等价均已通过。

[Windows 范围记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-particles-20261130.json)：RTX 5090 Laptop ANGLE D3D11 GLES3，九个探针像素完全一致。首帧几何包 332 字节，后续为零，驻留几何 296 字节。实例上传分别为 240／16／64 字节，始终三次绘制（一次实例化）、十个三角形。两次恢复画面完全一致，最后的 2D 帧释放 3D 几何与实例。Rust 83 项、JavaScript 集中验证 34 项通过。托管 Metal 夹具与实际手机验收仍须分别记录。

累计 PR 首次 Apple 检查在粒子绘制前失败：Foundation 拼接文件扩展名时多传了一个点，实际请求了不存在的双点文件。已修正初始和恢复两处读取，GPU 复验待完成，不据此宣称 Metal 已通过。

最终 [#650 Apple 门禁](https://github.com/cnedwin/Egret_rebuild/actions/runs/46392485109/job/141758127143) 在 2bad20ce 的 Apple Paravirtual Metal 上通过 22 个基线帧／4,196 个探针，以及修正夹具扩展名后的三个粒子状态／九个探针，涵盖叠加 Alpha、普通透明顺序、深度、实例行增量及恢复。iOS 模拟器门禁通过，不等于实体 iPhone 或新增手机验收。
