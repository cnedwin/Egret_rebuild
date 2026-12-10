# World3D WebGPU 显存预算

[English](../../en/docs/world3d-webgpu-memory.md) | 简体中文

绘制后读取 `renderer.memory`，即可查看当前渲染器为缓冲区和纹理申请的存储量。可根据分类决定是否缩小渲染目标、简化资源或释放闲置对象。预算只用于提示，绘制、缓存淘汰、画质设置和设备限制保持原有行为。

`readback` 包含每个正在使用或可复用的 [GPU 计时](world3d-webgpu-timing.md)槽位的两个时间戳缓冲，每个槽位合计 1,024 字节。查询集的实际字节数无法跨设备确定，未计入估算。

## 设置阈值并读取快照

以下示例已有画布、场景和相机，提示阈值为 128 MiB。

```ts
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';

const renderer = await createWebGPURenderer3D({
  canvas,
  memoryBudgetBytes: 128 * 1024 * 1024
});
renderer.render(scene, camera);
const m = renderer.memory;
if (m.overBudget) console.warn(m.excessBytes, m.byCategory);
console.log(m.usedBytes, m.peakBytes, m.byCategory.textures.bytes);
```

显式入口 `@egret/engine/webgpu/world3d` 导出 `WebGPUMemory3D` 和 `WebGPUMemoryCategory3D` 类型。每次读取都会得到新的冻结快照，各分类记录也已冻结。通用渲染器接口、WebGL2 渲染器和逐帧 `info` 计数保持不变。

| 字段 | 含义 |
| --- | --- |
| `budgetBytes` | 创建时传入的可选项 `memoryBudgetBytes`。省略时为 `undefined`。允许设为零。负数或非安全整数会触发 `WORLD3D_INPUT_INVALID`。 |
| `usedBytes` | 各分类当前字节数之和，包含闲置缓存。 |
| `peakBytes` | 自创建以来同时占用的最高估算值，包含替换期间新旧资源并存和回读临时分配。设备丢失和渲染器释放后仍保留。 |
| `overBudget`、`excessBytes` | 是否严格超过已设阈值，以及超出的字节数。恰好等于阈值或未设预算时分别为 `false` 和 0。 |
| `byCategory` | 各分类当前分配的字节数 `bytes` 和数量 `count`。同时有颜色和深度纹理的渲染目标计为两份分配。 |

## 分类与计量

| 分类 | 统计内容 |
| --- | --- |
| `internal` | 帧、对象、分块光照和天空缓冲区，场景深度参数，占位缓冲区及纹理 |
| `geometry` | 位置、表面、蒙皮属性、索引与线框缓冲区 |
| `instances` | 实例数据流的已分配容量，含未使用的槽位 |
| `animation` | 变形增量、骨骼矩阵与烘焙动画表 |
| `materials` | 材质统一变量缓冲区 |
| `textures` | 已上传的图像和立方体贴图，含各级 mip |
| `targets` | 渲染目标、镜面反射图、场景深度以及透射效果使用的画面副本 |
| `canvas` | 渲染器持有的画布深度附件和多重采样颜色附件 |
| `shadows` | 共享阴影图集与阴影绘制缓冲区 |
| `post` | HDR 场景、描边遮罩、后处理附件、中间图像、各通道缓冲区与占位纹理 |
| `readback` | 尚未完成的像素回读，每行向上对齐到 256 字节的整数倍 |

同一份原生分配在单个渲染器内只计一次。多个网格可复用同一几何体、材质或图像。采样渲染目标的视图不会额外计一张图。相同像素分别上传时独立计量，借用同一设备的不同渲染器也分别统计。隐藏网格可能继续保留缓存。自有资源用完后应调用 `dispose()`。实例和骨骼缓冲区还会按渲染器已有的闲置清理周期释放。

缓冲区按请求容量计量。纹理累加每级 mip 的尺寸、层数和采样数。RGBA8、BGRA8 和 depth32float 每个样本按 4 字节计算，RGBA16F 按 8 字节计算，depth24plus 按 4 字节估算。压缩纹理以实际申请的尺寸逐级计算完整 4×4 块，含补齐部分。BC1 与 ETC2 RGB 每块 8 字节，BC3、BC7、ETC2 RGBA 与 ASTC 4×4 每块 16 字节。

## 生命周期与边界

设备丢失时当前用量清零。恢复时先重建内部资源，再按需重建场景缓存。旧设备回读延迟结束不会扣减新设备用量。释放渲染器时，尚未结束的回读仍计费，直至对应清理完成。预算与峰值仍可读取。

统计值来自创建和销毁请求。统计范围排除浏览器提供的当前画布图像、设备的其他使用者、CPU 副本、视图、绑定组、采样器、管线、驱动对齐与延迟回收。它无法确定物理显存驻留量、设备可用显存或异步原生分配是否成功。

## 验证

构建引擎后运行 `node --test tests/world3d/world3d-webgpu-memory.test.mjs`。受控设备记录仍存活的分配，覆盖共享、尺寸变化、闲置清理、故障与恢复。独立的本机浏览器检查可运行 `node tests/world3d/world3d-webgpu-memory-browser.mjs <Playwright-index.mjs> [Chromium-executable]`。用例需要 WebGPU 适配器，使用程序生成的立方体，主动销毁测试设备，在恢复前后检查像素并比较统计值。两类检查均不测量物理显存。
