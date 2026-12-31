# 实时水面倒影与太阳软阴影

[English](../../en/docs/world3d-live-rays.md) | 简体中文

在静态 [World3D](world3d.md) 场景中移动相机和太阳时，可用 `createLiveRays3D` 每次更新追踪当前视角。保留常规光栅光照、环境反射和阴影贴图供回退。静态间接光的保存方法见[离线烘焙](world3d-baking.md)。

## 启用桌面宿主

Windows x64 MSVC 可选编译此功能。先按 `runtime-sdk/desktop/README.zh-CN.md` 准备桌面构建环境，另需包含 DXC 和 D3D12 的 Windows SDK。在仓库根目录新开 PowerShell 会话，构建静态库，做 CPU 检查，再将库链接进播放器。

```powershell
node runtime-sdk/desktop/ray-query/live/build.mjs ../live-dxr
node runtime-sdk/desktop/ray-query/live/build.mjs ../live-dxr --check
$env:EGRET_LIVE_RAYS_DIR = (Resolve-Path ../live-dxr).Path
Push-Location runtime-sdk/desktop/host
try { cargo build --locked --release } finally { Pop-Location }
```

构建时 `EGRET_LIVE_RAYS_DIR` 必须指向包含 `egret_live.lib` 的绝对目录。普通构建不设此变量。用 `--backend dx12` 启动 WebGPU 场景。主画布使用的硬件适配器须支持 DXR 1.1 和 Shader Model 6.5，打开场景时宿主核对适配器 LUID。浏览器 WebGPU、WebGL2 和桌面 Vulkan 均无此加速路径。用 `globalThis.EgretDesktop?.liveRays?.probe()` 查看可用性、适配器与专用显存。探测成功仍可能因场景资源分配失败而回退。

## 绑定一个视角

先配置主 WebGPU 画布。下例的 `staticRoot` 包含不透明地面和遮挡物，水面另放。地面独占一个受光材质。让可见且强度为正的 `sun` 排在渲染器方向光列表首位。使用宽高比为 0.25 至 5 的常规透视相机，不设自定义投影。

```js
import * as W from '@egret/engine/world3d';

const water = W.createWater3D({ reflectionSize: 0 });
scene.addChild(water);
ground.receiveShadow = true;
const rays = W.createLiveRays3D(staticRoot, {
  host: globalThis.EgretDesktop?.liveRays,
  sun, water: water.materialAt(0), receivers: [ground.materialAt(0)],
  now: () => performance.now(), maxTier: 'medium', budgetMs: 3
});
rays.warmup(camera, () => renderer.render(scene, camera));

function draw(reflections = true, shadows = true) {
  rays.update(camera, { reflections, shadows, level: 0 });
  renderer.render(scene, camera);
}
```

- 显式传入可选的宿主桥。每页同时只能打开一个场景。加载时调用 `prepare(camera)`，同步捕获三角形、构建加速结构并预留缓冲区。准备和预热都省略时，由首次启用效果的更新完成这些工作。
- `warmup(camera, render, view)` 包含准备步骤。准备成功后先绘制光栅回退画面。若光追更新成功，再绘制选定效果，随后解除绑定。按上例传入只做渲染的同步回调。预热画面应对玩家隐藏，回调中不要推进模拟或调用 `update`。可选参数 `view` 与 `update` 的设置相同。预热开销计入加载时间，不计入 `stats.frames` 和降档窗口。
- 更新相机和太阳后，在每次主视图绘制前调用 `update`。返回 `false` 也要照常绘制。只有相机和第一盏方向光都匹配时才使用绑定。辅助视图沿用原有光照。追踪成功还需单独确认材质是否使用结果。
- `level` 为水平水面的世界平均高度，单位米，默认 0。相机高于水面才有倒影。水面材质与 `receivers` 分开，所有参与材质都需留空 `reflectionMap`。水面已有平面镜时优先用平面镜。反射射线从平均水面出发，命中时使用简化漫反射色。波浪扰动采样位置，未命中时保留原有着色。
- 阴影接收网格需开启 `receiveShadow`。相机射线命中表面且执行太阳可见性测试时，第一盏方向光使用追踪结果。插值前，未命中或跳过测试的各个采样点沿用光栅阴影。完全遮挡的有效采样仍会投下阴影。保留阴影贴图以覆盖追踪范围之外的区域。`sunRadius` 为太阳圆盘半角，单位弧度，范围 0 至 0.25，默认 0.012，设为 0 时只做一次硬阴影测试。
- `skipBackfaces` 默认为 `false`。只有光栅着色会排除背面直射光时，才考虑开启它来跳过明显背光面的太阳可见性测试。法线贴图扰动较强或叶片双面时，保持关闭。`distance` 默认 100 米。

## 管理快照

用 `filter` 和 `layerMask` 选择几何，接收网格本身也要纳入。用 `albedo` 覆盖线性漫反射色。`maxTriangles` 默认 524,288，允许 1 至 1,048,576。实时快照排除蒙皮、透明混合、透明裁切（`alphaMode: 'mask'`）及透射表面。捕获的三角形一律按不透明处理，不跟随动态形变。若叶片使用透明裁切，可提供近似树冠轮廓的不透明阴影代理。`MassInstances3D` 优先选第一个只用于阴影的几何层级，其次选可见几何中最粗的一档，跳过替身图。需对照检查代理轮廓与显示网格。

- `draw(false, false)` 解除效果绑定并停止追踪，暂时保留已分配容量。视角不支持时也会暂时解绑。只跳过 `update` 不会清除上次绑定。
- 静态几何、位置与姿态、可见性或颜色变化后调用 `rays.invalidate()`，清除快照与绑定。在加载阶段重新准备，或等下次启用效果时重建。改变宽高比或降低分辨率可复用原生场景。
- 缺少能力、宿主被占用、快照为空或超限、原生执行失败都会使当前会话停在光栅档。清除快照不会重置档位。调用 `rays.dispose()` 解除绑定并释放会话、缓冲区与纹理。设备变更后重新创建。场景资源仍由应用管理。

## 预算与验收

单独调用 `createRayBudget3D({ available, dedicatedMiB, maxTier, budgetMs })` 可使用相同策略。支持追踪时，专用显存达到 12 GiB 从 `high` 起步（宽 512 像素，太阳采样 16 次），达到 8 GiB 从 `medium` 起步（384，8），其余包括显存未知时从 `low` 起步（256，4）。高度上限 400，宽度随宽高比调整。`maxTier` 只能降低上限。`raster` 不追踪射线。

`record(costMs)` 在变档时返回 true。每 60 次测量为一个不重叠的窗口，连续两个窗口的 P95 都超过预算（默认 3 毫秒）时，下次工作降一档。不会自动升档。`fail()` 立即停止追踪。

每次更新后复制会被复用的 `rays.stats`。检查 `active`、`reflections`、`shadows`、`tier`、`reason`、`width`、`height`、`samples`、`triangles`、`opens` 和 `frames`。`gpuMs` 只计追踪调度，可为 null。`bridgeMs` 包含同步等待与读回。策略取两者中可用的较大值。另测准备耗时、WebGPU 上传、整帧 P95 与实际呈现。固定机位分别对照单开、双开和全关，再检查相机与太阳移动、宽高比变化、快照失效和设备丢失。单凭 CPU 检查无法确认原生画面或性能。

## 对照同一处海湾

用 `node tools/build.mjs` 构建引擎。桌面场景同时展示[水面](world3d-water.md)、[岩石](world3d-rocks.md)和植被。使用 esbuild 0.28.2 和上文构建的播放器。将占位符替换为 esbuild 模块目录、新建场景的目标目录和播放器可执行文件路径。场景导出 `start(canvas)`，因此使用 `--entry`。

```text
node runtime-sdk/desktop/webgpu/prepare.mjs --esbuild <esbuild-dir> --entry examples/open-world/live-cove.mjs --width 1600 --height 1000 --search "?mode=both&fixed" --out <new-dir>
<player> --scene <new-dir> --backend dx12
```

按 1 使用光栅渲染，按 2 只开倒影，按 3 只开阴影，按 4 同时开启两项光追效果。`fixed` 固定相机与场景时间。要检查运动效果，可去掉它并重新生成场景。播放器启动时，以及模式、档位或原因变更时，会输出 `COVE_RAYS`。对比画面前先核对 `active` 和各效果标志。
