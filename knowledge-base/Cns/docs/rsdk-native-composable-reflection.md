# 原生可组合平面反射

[English](../../en/docs/rsdk-native-composable-reflection.md)

E3DB 第 6 版增加独立协商且有界的平面反射。它将主 World3D 遍、第二相机、驻留几何、蒙皮调色板、实例行、Standard 光照、贴图材质及透明 HUD 组合起来，不扩大早期包配置。现有 E3D8 反射及早期 E3DB 包保持兼容。宿主根据渲染器实际 `worldComposableVersion()` 协商；第 5 版渲染器不准入此路径。

## 用法

共享游戏声明 `world3d.composable` 和 `world3d.composableReflection`。使用其它独立能力时，再分别声明 `world3d.composableLighting`、`world3d.composableShadows` 或 `world3d.composablePbrMaps`。例如，一个具有贴图 Standard 接收面和阴影的场景可如下配置：

```js
const mirror = new PlanarReflection3D({ width: 640, height: 360 });
mirror.toneMapping = 'none';
mirror.interval = 4;
mirror.layerMask = ~2;
ground.material.reflectionMap = mirror.texture;
ground.material.reflectionStrength = 0.36;
ground.material.reflectionDistortion = 0.008;
const world = createPortableWorld3D(() => ({
  scene, camera,
  shadows: { mapSize: 1024 },
  reflection: { mirror, plane: [0, 1, 0, -0.05], hidden: [ground] }
}), {
  composableWorld3D: true,
  composableReflection: true,
  composableLighting: true,
  composableShadows: true,
  composablePbrMaps: true,
  residentGeometry: true,
  streamGeometry: true
});
```

开启[自动画质](rsdk-native-full-runtime.md)时，单个可识别的接收面若投影包围框面积小于视图的四分之一，从高到低可分别每隔 1、2、4 次调用刷新。沿用[浏览器的有界观测](world3d-app.md)，仅在内容简单且稳定、观测的节点不超过 64 个时复用。检测到运动、改变视图、投影或间隔，或调用 `mirror.invalidate()` 时需要重新采集。示例显式指定间隔为 4，会覆盖自动间隔，相机移动时也沿用指定值。写入 1 表示每次都绘制。

反射拥有一张 RGBA8 sRGB 颜色目标和一张深度面，均不超过 2048×2048 像素。接收者为完整的普通不透明 Standard 绘制，在镜面相机中隐藏。反射强度设为零（描述符可同时省略）时释放目标，再启用立即刷新。需要在持续启用时强制刷新（如相机切换），变更适配器可选无符号 `reflection.refreshToken`。仅确认过的目标可复用；其它目标、其它设备代次、配置变更或失败写入都不能授权旧反射复用。

REF1 描述符引用主遍与镜面遍共同的有序绘制集合，镜面遍独立保持先不透明后透明的顺序。可见实例／蒙皮绘制可复用记录；仅镜面可见的绘制复用同一几何和调色板所有权，不进入主遍或主阴影投射集合。自动合批由各相机独立拥有，不会仅依据几何 ID 错误共享不同相机的实例列表。按配置可复用同一通过准入的方向阴影图。仅确认为有效的目标可跳过镜面遍；完整恢复从捕获的同游戏时刻重建 REF1，保留伴随材质行和几何分批。既有 64 MiB 附件准入计入两张反射面、主色与深度、阴影和可使用的 HUD 效果目标；2 MiB 单包及驻留限额保持。

`WFX1` 类型段的规范顺序为 `LIT1`（可选）、`REF1`（可选）、`MAT1`（可选），至少含 REF1 或 MAT1。没有这两段的纯 LIT1 帧仍采用已有包形式。未支持的着色器目录、多个反射目标、反馈采样、依赖相机的 `Lod3D` 组、超限光照及任意自定义特效明确拒绝，不静默简化画面。《风雪山神庙》高画质的 640×360、四帧刷新、图层掩码、湿石接收面隐藏等配置用于推敲接口；其特有自定义顶点／法线／片段钩子、高画质瓦片光照、SSAO 并不由本包证明完成。

## 限定实测 — 2026 年 11 月 30 日

```sh
node --test runtime-sdk/project/world3d-reflection.test.mjs runtime-sdk/project/shared-game.test.mjs
cargo test --offline --locked --manifest-path runtime-sdk/native/Cargo.toml
```

Windows RTX 5090 Laptop，实际 ANGLE D3D11 GLES3：五个共享夹具状态包括驻留的双实例网格、sRGB 自发光贴图及透明叠加的镜面绘制。启用反射改变 8,552 个像素，最大通道变化 83。复用、清除、重新进入、同游戏时刻完整恢复均逐字节一致；故意构造的过期复用键绘制前返回状态 4，无 GL 错误。刷新帧记录 5 次世界绘制、54 个三角形（2 次实例绘制），复用帧仅 3 次、28 个（1 次实例绘制）。初始几何批 2,428 字节、实例上传 128 字节，稳态几何及实例上传为零。驻留几何 2,368 字节；退休世界后释放几何与实例。以上为真实渲染和资源所有权观察，不是持续性能、功耗或手机验收。

Android JVM 传输检查 REF1 格式，保留颜色／数据纹理访问；原生 Rust 验证共享解码及目标预算。Android 与 OpenHarmony ARM64 Rust 交叉目标检查通过。共享 Metal 夹具消费同样的五组包；实体 Apple 设备及后续平台执行需单列结果。不可据此声称完整原作高画质或全游戏兼容。

受保护的 [Apple CI #651](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) 实际执行五个 Metal 反射状态（8,552 个变化像素），驻留组合、复用、释放和恢复均通过；实体 iPhone 及后续组合场景仍须分别验证。

### 复用旧反射时的恢复语义

同刻完整恢复固定当前主绘制、相机、骨骼、采样器、反射策略及其他逻辑状态。若已确认帧刻意沿用上一次周期的旧反射纹理，图形上下文丢失时这些旧像素也丢失。恢复依据当前已捕获逻辑反射重绘，建立新的已确认反射标识并延续既有间隔；不保证过期纹理像素指纹。原始《风雪山神庙》后段受控路线保留首次严格像素对照失败记录，将差异定位于反射接收面（或其泛光贡献）；后续原生绘制复用新标识，未重传贴图或几何。[范围证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/native-exact-original-late-snowtemple-windows-20261130.json)。
