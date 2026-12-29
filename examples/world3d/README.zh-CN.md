# World3D 示例

[English](README.md) | 简体中文

本示例用 `@egret/engine/world3d` 构建保留式 3D 场景，并用 WebGL2 或 WebGPU 渲染器绘制。显式 Engine 时钟通过 `createWorld3DView` 驱动动画和渲染。

## 运行

使用 Node.js 26.7.0 和 pnpm 11.25.0，在仓库根目录运行：

    pnpm setup:dev
    pnpm example:browser

打开 `http://127.0.0.1:4173/examples/world3d/index.html`。添加 `?backend=webgpu` 或使用页眉中的链接切换后端。

## 诊断切换耗时

加上 `?trace=1` 或 `?backend=webgpu&trace=1`，点击网格，在控制台查看 `__world3dExample.trace()`。普通页面不加载 [loading-trace.mjs](loading-trace.mjs)。示例分别保留最近 256 个帧间隔、256 条事件和 256 条请求，报告覆盖计数、浏览器支持的观测类型、首次成功的 CPU 提交、回调间隔、更新与渲染耗时。首个回调没有前序间隔，完整成本见 `firstCallback`。后续各行的 `frameMs` 截止于该回调开始时。排查长间隔时要看上一回调和两个回调之间的工作。点击处理函数执行和选中效果上屏要分开验证。

接入其他游戏时，将当前后端的 `createFrameTrace3D` 传给 `loadingTrace`，把返回的 `onFrameTiming` 传给视图。使用 2D 界面时，给 `createWorld3DOverlay` 传入 `onFrameTiming: trace.onOverlayTiming`。界面独立保留 256 个样本，按时间段与 3D 对齐，两个循环的帧号可能不同。在解码前记录起点，完成后调用 `trace.span('decode', start, performance.now(), { bytes })`。分别记录重试的 `{ attempt, status }`、预热、实际命中检测通过、输入与状态变化。按时间原点对齐 Worker 的时间戳，重叠请求与嵌套计时不要相加。仅在能配对同一帧的渲染指标时调用 `trace.onFrameTiming(sample, metrics)` 读取各通道 GPU 耗时。不可用或结果尚未就绪时保留空值，避免强制同步。浏览器可能提供长动画帧的呈现时间，画面内容仍需截图核实。离场时调用 `trace.dispose()`。

## 准备下一区域

[prepare-transition.mjs](prepare-transition.mjs) 只用公开渲染器接口。完成开发环境初始化后运行 `node --test tests/world3d/world3d-transition.test.mjs` 检查示例。等当前区域可交互后再开始准备。示例预热雾中的码头、船员及其倒影。过岸后才出现的标牌会复用已有的四边形几何体。

```js
import { prepareTransition } from './prepare-transition.mjs';

const controller = new AbortController();
const preparation = prepareTransition(renderer, {
  scene, camera, signal: controller.signal,
  webgl: {
    meshes: [pier, crew],
    passes: [{ fog: true }, { fog: true, reflection: mirror.createPass(camera) }],
    programOnly: [
      { geometry: quadGeometry, material: signMaterial, fog: true },
      { geometry: quadGeometry, material: signMaterial, fog: true, target: mirror.target }
    ],
    includeAutoInstancing: true, budgetMs: 2, maxPerSlice: 8
  }
});
const result = await preparation;
if (result.backend === 'webgpu' && result.pipelinesReady) {
  await prepareTransition(renderer, { scene, camera, target: mirror.target, signal: controller.signal });
}
```

当镜面与普通离屏视图条件一致时，可以额外准备其输出目标。示例假设图层、着色、阴影和色调映射一致，且没有后处理链或倒影专属特效。WebGPU 需要在下一场景中放入实际网格，包括标牌。单凭目标无法表达隐藏子树或镜面独立设置。遇到这类需求时，WebGL2 使用显式倒影描述，WebGPU 仍需实测首次绘制开销。

使用 WebGL2 时选取有代表性的网格，让各通道与将来的实际绘制一致。对投射阴影的物体增加 `{ pass: 'shadow' }`。普通网格创建前，可用 `programOnly` 传入几何体和材质。倒影、蒙皮及显式实例化需要真实网格。渲染器按程序键去重，几何上传按预算分批，单个几何体的上传不可拆分。`programRequests` 表示提交的描述项数，`uniqueGeometries` 表示按对象去重的几何体数。两者都不能代表编译次数或 GPU 执行耗时。

使用 WebGPU 时传入实际的下一场景、相机和可选输出 `target`，渲染器会直接读取这些参数，忽略 `webgl`。`pipelinesReady` 为 false 表示首次使用时才编译。即使返回 true，也不包含缓冲区上传、倒影通道和全屏特效。

提前离开时调用 `controller.abort()`，等待准备任务结束后再释放临时资源。取消会阻止后续 WebGL2 上传，已提交的编译仍可能继续。共享资源须留到最后一名使用者退出。示例本身不绘制、不销毁资源。设备恢复或变体改变后需重新准备。

## 展示内容

- 平行光、聚光灯和点光源下的标准、Phong、Lambert 和无光照材质，程序化天空同时用作背景和环境。
- 平行光和聚光灯的阴影。
- 400 个带逐实例颜色的实例化立柱。
- 一根绑定四块骨骼并由剪辑驱动的立柱，以及一个带变形目标的球。
- 一个粒子发射器和一个精灵。
- 第二台相机渲染到渲染目标，并显示在场景中的屏幕上。
- 用鼠标或触摸环绕、平移和缩放。点击物体可高亮。

页眉按钮切换阴影、粒子和线框。状态行显示绘制调用数、三角形数和存活粒子数。

## 功能展示

打开 `http://127.0.0.1:4173/examples/world3d/features.html`（或点击页眉中的链接），可在一个场景里查看较新的功能。页眉按钮让相机在五个区域之间切换：

- **表面**：薄玻璃、实心玻璃和磨砂玻璃会偏折并染色后方的棋盘墙；另有丝绒光泽、清漆、卡通着色、使用第二套 UV 的光照贴图、一次绘制的 240 个合批石子、一条宽线和挤出文字。“Font / 字体”可加载任意 TrueType 文件，“Text / 文字”用它重写标题，支持中日韩字体。
- **物理**：箱子金字塔、凸包岩石、一串重物组成的绳索、带限位和马达的铰链门、能带着箱子移动的平台，以及一面薄玻璃墙。“Shoot / 发射”从相机位置发射开启连续碰撞的高速弹丸。
- **角色**：带跟随相机的胶囊角色。W A S D 或方向键相对于视角行走，Shift 奔跑，空格跳跃。它能走上楼梯、走下斜坡、推动箱子，并被转盘和渡船带着移动；墙挡在相机与角色之间时相机会拉近。这个区域需要键盘。
- **人群**：48 个行人走在导航网格上，网格由带立柱和一道墙的院子生成。每个行人随机选一个位置，绕开障碍物和其他行人走过去，再选下一个。“Nav mesh / 导航网格”显示网格。
- **编辑**：点击物体即可选中，物体会被描边并出现变换操纵器。“Move / 移动”“Turn / 旋转”“Size / 缩放”切换手柄，“World / 世界”切换手柄朝向。

“Post / 后处理”“SSAO”“Depth of field / 景深”和“Shadows / 阴影”开关对应效果。功能展示页已在使用软件渲染的无头 Chromium 中以 WebGL2 运行，并用真实指针事件拖动过手柄；尚未在真实 GPU 上运行，也未经 WebGPU 画布呈现和真人操作验证。

## 场景上的界面

打开 `http://127.0.0.1:4173/examples/world3d/overlay.html`，可以看到一个 `fit: 'expand'` 的 2D 叠加层盖在旋转的方块上。无论宽高比如何，暂停按钮都在安全区右上角，底部有一条横条；点界面空白处会传到场景。`node examples/world3d/verify-overlay.mjs <Playwright index.mjs 的绝对路径>` 在无头 Chromium 里检查它。

## 限制

本示例展示渲染与交互。桌面 Edge 和 Android 真机 Chrome 均已检查两个后端的可见输出、阴影开关与释放行为。性能、真人手势与更广泛的设备覆盖仍待验收。范围和待完成事项见 [World3D 契约](../../knowledge-base/Cns/docs/world3d.md)。
