# World3D 的 WebGPU 材质管线预热

[English](../../en/docs/world3d-webgpu-pipeline-warmup.md) | 简体中文

加载阶段准备好几何体、材质和灯光后，调用 `WebGPURenderer3D.preparePipelines(scene, camera, target?)`。输出目标应与第一次 [World3D](world3d.md) 绘制一致。直接绘制到画布时省略目标。本文讲的是 `@egret/engine/webgpu/world3d` 的渲染器。WebGL2 的渲染器也有同名的方法，准备的是场景的着色程序；要逐个准备时仍用 `preparePrograms`。

```js
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const renderer = await createWebGPURenderer3D({ canvas, shadows: true });
const ready = await renderer.preparePipelines(scene, camera);
if (!ready) console.info('Async pipelines unavailable');
canvas.addEventListener('pointerdown', () => renderer.render(scene, camera));
```

## 预热完成的含义

选中的管线全部进入缓存后，Promise 返回 `true`，空集合也算完成。设备没有 `createRenderPipelineAsync` 时返回 `false`，不发起编译。正常绘制可以随时进行。若普通绘制先到，仍可同步创建并保留管线。可选深度着色钩子尚未就绪时沿用原有回退路径。并发请求共享相同键的编译任务。每个请求在扫描前先让出执行权，此后每批最多处理 128 个遍历或变体步骤，或等待 8 个管线任务，再让出执行权。

规划器遍历可见分支，考虑各个 LOD 候选层级，按相机的图层掩码选择颜色绘制。它同时考虑掩码之外的投影物体、几何体分组和场景覆盖材质，在裁剪前纳入普通绘制及可能的自动实例化批次。预热读取变换的正负方向，不更新矩阵，不构建渲染列表，不选择层级，不调用 `beforeRender`，也不上传几何体或纹理、获取画布图像或提交渲染通道。

- 预热与绘制共用特征选择、顶点输入布局、管线键、描述符和设备缓存。候选项涵盖不透明、遮罩、混合、透射材质，可带颜色的显式实例、矩阵批次、阴影投射与接收、软粒子深度，以及画布、渲染目标、HDR 多重采样和不参与色调映射的叠加层所用的材质管线。
- 规划器可能多编译一些变体。预热期间应保持场景和配置稳定。布局、可见性、着色器键、绕序、灯光、材质状态或输出目标变化后应重新预热。仅在回调中生成的几何体或后续编辑仍可能触发首次编译。不同自定义着色器应使用不同的键。
- 普通二维材质贴图按需预编译多级缩小管线，上传时才生成各级像素。预热还会考虑天空盒和后处理链。轮廓遮罩及专用反射通道需要单独准备。首帧仍可能花费时间上传资源、创建绑定组和执行驱动工作。

## 失败与恢复

异步编译被拒绝时，Promise 以 `WORLD3D_SHADER_FAILED` 拒绝。普通任务可重试。可选深度钩子被拒绝后，在该设备上沿用原有回退路径。顶点输入超限可触发 `WORLD3D_BUDGET`。设备丢失时返回 `WORLD3D_CONTEXT_LOST`，渲染器或目标已释放时返回 `WORLD3D_DISPOSED`。后台预热也要处理 Promise 拒绝。

设备丢失后，等待 `renderer.restoreDevice(replacement)` 完成，再次调用 `preparePipelines`。设备丢失或渲染器释放时，等待中的任务会结束，缓存会清空。旧任务迟到的结果不能进入新设备缓存。借入设备仍由其所有者销毁。使用结束时调用 `renderer.dispose()`。

## 验证

从已构建的仓库运行以下命令。需要时可用 `CHROMIUM_PATH` 指定测试专用 Chromium 可执行文件。

```sh
node --test tests/world3d/world3d-webgpu-pipeline-warmup.test.mjs
node tests/world3d/world3d-webgpu-pipeline-browser.mjs <absolute-playwright-index.mjs>
```

记录调用的模拟设备检查首帧绑定的管线对象、并发编译、失败、释放和迟到结果。独立浏览器用例向画布发送真实指针事件，再把同一场景绘制到渲染目标供像素检查，随后销毁借入设备，换用新设备恢复并重复验证。2026 年 12 月 11 日，Windows 无头 Chromium 156 报告 NVIDIA Blackwell，未使用回退适配器。两轮均记录 3 次场景绘制和 1 张阴影图。三个红通道采样均为 247，绿通道采样为 189，背景红通道采样为 0。这些读数来自一台机器的渲染目标。非主动触发的 GPU 重置、其他驱动、移动设备以及延迟改善幅度尚未验证。
