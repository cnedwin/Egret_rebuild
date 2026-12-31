# World3D WebGPU 的 GPU 计时

[English](../../en/docs/world3d-webgpu-timing.md) | 简体中文

在 `@egret/engine/webgpu/world3d` 导出的具体 [World3D 渲染器](world3d.md)上调用 `measureFrame`。与 WebGL2 一样，回调同步执行，可在其中绘制多个视图。嵌套测量或返回 Promise 的回调会触发 `WORLD3D_INPUT_INVALID`。普通绘制和仅测 CPU 时均不分配时间戳查询资源。

```ts
const frame = renderer.measureFrame(() => {
  renderer.render(scene, camera);
}, { gpuTiming: true });

// In a later animation frame, poll again if samples are still pending.
renderer.pollFrameTimings();
const span = frame.gpuTime;
if (span.status === 'ready') console.log(span.milliseconds);
console.log(frame.gpuCoverage);
for (const pass of frame.allPasses ?? frame.passes) console.log(pass.viewIndex, pass.stage, pass.gpuTime);
```

沿用 7.6 阶段和类别的统计表可以继续读取 `frame.passes`。要按提交顺序查看所有步骤，请读取 `frame.allPasses ?? frame.passes`。完整列表还包括自定义后期处理（`stage` 为 `post-pass`，`label` 为处理的键）、引擎效果、放大、扩展绘制和计算。绘制次数、三角形数、覆盖率和整帧计时始终按完整测量计算。

开始下一次测量时也会轮询。请保留帧对象，轮询后重新读取属性。每次取得的计时值都是不可变快照。入口导出 `WebGPUFrameMetrics3D`、`WebGPUFramePass3D`、`WebGPUTiming3D` 和 `WebGPUStage3D` 四个类型。

每次测量默认最多为 64 遍绘制计时。首帧上传需要 98 遍时，可用 `renderer.measureFrame(draw, { gpuTiming: true, gpuPassLimit: 128 })`。可选的上限必须是 1 到 256 的整数，无效值在绘制前报 `WORLD3D_INPUT_INVALID`。下次不设置时仍用 64。只有空闲槽位可扩容，扩大后可复用到重置或销毁。最多同时记录四帧，每个槽位最多 512 个查询和两块各 4096 字节的缓冲。只设置上限不会启用 GPU 计时。

## 如何判读采样

渲染器自行申请设备时，如果适配器支持，就申请 `timestamp-query`。借用设备须事先启用该特性。渲染器直接在自己的 [WebGPU 渲染通道描述符](https://www.w3.org/TR/webgpu/#dictdef-gpurenderpassdescriptor)中配置首尾时间戳。每个采样帧统一解析一次已写入的查询对，再异步映射读回缓冲。绘制与轮询都不等待队列完成。

- 每个通道记录视图、阶段、尺寸、绘制次数、三角形数和 CPU 编码时间。阶段区分多级纹理生成、阴影图集、深度预绘制、描边遮罩、颜色、透射、深度解析、SSAO、景深、各级泛光、合成、FXAA 和后处理后的绘制。阴影图集计为一个通道，`shadowMapSizes` 列出各分块尺寸。
- 整帧 CPU 时间覆盖渲染器视图调用。GPU 整段从首个提交通道的开始时刻算到最后一个通道结束，包含提交间的间隔。首个时间戳之前的上传、呈现和显示延迟不在区间内。即使某些短通道的首尾落在同一刻度，整帧仍可能得到正时长。
- `gpuCoverage.validRatio` 等于有效通道数除以请求计时的通道总数。待完成和丢失的样本均计入分母。没有请求时返回 `null`。跨帧统计应单独计算有效整段数，再除以尝试测量的帧数。

| 状态 | 含义 |
| --- | --- |
| `ready` | 时长为正，单位为毫秒。先将两个 64 位时间戳相减，再转换为数值。 |
| `equal`、`inverted` | 同刻度或倒序。均不返回时长。跨通道顺序倒置也会使整段无效。 |
| `disabled`、`unsupported` | 未开启 GPU 计时，或当前设备缺少该特性。 |
| `pending` | 后续帧再轮询。 |
| `busy`、`overflow` | 四个槽位已满，或本帧超过本次测量的计时上限。绘制继续，只有部分通道的时间戳时不报告整帧时长。 |
| `unavailable`、`context-lost` | 空帧、缺失时间戳、分配或读回失败、结果发布前释放均无可用时长。设备丢失时，未完成样本标为 `context-lost`。 |

设备丢失或渲染器释放时会回收查询集与缓冲。旧映射迟到也无法将结果写入新设备。调用 `restoreDevice()` 后，下一次测量会重新检查新设备的特性。

## 复现与范围

构建工作区后，分别运行受控测试和可选的本机 Edge 检查。

```text
node --test tests/world3d/world3d-webgpu-timing.test.mjs
node tests/world3d/world3d-webgpu-timing-browser.mjs <absolute-playwright-directory> <fresh-absolute-output.json>
```

浏览器检查使用独立的有界面 Edge 进程、默认参数和本地资源。它复用 `tools/world3d/cases.mjs` 中的三个场景及本机探针的“关、开、开、关”交替顺序，直接使用公开计时接口，不替换 GPU 方法。JSON 包含逐帧记录、各状态计数、有效率，以及仅从正值计算的 P50、P95 毫秒数。没有正值时分位数为 `null`。

2026-12-11，Windows Edge 158.0.4370.61、Node 26.7.0、Playwright 1.63.0 环境报告了非回退的 NVIDIA Blackwell 适配器。每个场景使用 960 × 600 渲染目标，预热五帧，开关两种模式各测 36 帧。各场景测量前、关闭计时和开启计时的像素哈希一致。

| 场景 | 有效整段数 / 尝试数 | 有效通道数 / 尝试数 |
| --- | --- | --- |
| shadows | 13/36 | 阴影 3/36，颜色 5/36 |
| pointShadows | 10/36 | 阴影 0/36，颜色 7/36 |
| postProcess | 36/36 | 颜色 5/36，泛光下采样 4/180、上采样 6/144，合成 3/36，FXAA 2/36 |

最终运行中，整段正值为 59/108，通道正值为 35/576，其余采样区间均为同刻度。JSON 回执 SHA-256 为 `61a011f35545ab8c6e5fe316e93a6529541eda8881a94f17b7b4957bce1b132b`。

早期探针误将点光源阴影断言为六面。共享规划器使用四面体的四个面，已在修正后复测。另一次连续提交中，第 33 个通道报告 `overflow`，第五帧报告 `busy` 并继续绘制。读回期间销毁测试设备得到 `context-lost`。换用未启用时间戳的设备后得到 `unsupported`，再由渲染器申请新设备，时间戳重新可用，像素保持一致。

以上结果只覆盖一个适配器的行为。正值比例偏低，限制了性能比较。尚未验证性能提升、物理 GPU 故障恢复、移动设备或正式发布。
