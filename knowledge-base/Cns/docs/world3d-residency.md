# 控制 World3D 加载与 GPU 内存

[English](../../en/docs/world3d-residency.md) | 简体中文

场景可以保留全局地图与进度数据，只在相机移动时加载附近模型。先保留原有材质和纹理尺寸，分别测量几何共享与加载压力，再决定是否设置纹理预算。

## 规划区域内存

从同一个浏览器入口 `@egret/engine/webgl2/world3d` 或 `@egret/engine/webgpu/world3d` 导入 `createRegionStream3D` 和 `loadGltfFromUrl3D`。每帧调用一次 `tick`，传入玩家位置与速度。

```ts
const MiB = 1024 * 1024;
const stream = createRegionStream3D({
  radius: 32, retainDistance: 8, aheadSeconds: 0.5,
  maxBytes: 96 * MiB, stepsPerFrame: 2, frameBudgetMs: 3,
  load: (id, ctx) => loadGltfFromUrl3D(id, ctx),
  dispose: asset => asset.dispose()
});
const regions = [
  { id: 'north.glb', x: 0, z: 0, radius: 20, bytes: 32 * MiB, peakBytes: 64 * MiB },
  { id: 'south.glb', x: 0, z: 40, radius: 20, bytes: 32 * MiB, peakBytes: 64 * MiB }
];
function tick(x, z, vx, vz) {
  stream.focus(regions, { x, z, vx, vz });
  stream.pump();
}
```

- 启用 `maxBytes` 时，为每个区域声明正整数的字节上界，同一 ID 的估算须保持稳定。`bytes` 代表结果常驻开销，`peakBytes` 包含结果、临时空间、解码、重试和回退所需的总量，默认等于 `bytes`。示例中两个峰值为 64 MiB 的区域依次加载。第一个区域加载完后常驻 32 MiB，余量足以加载第二区域。
- 优先加载玩家所在区域。必要区域无法容纳时抛出 `WORLD3D_BUDGET`。低优先级的预取可以等待。空间允许时，`retainDistance` 将边界附近已加载或正在加载的区域短暂保留。移出范围会取消排队的任务。已开始的操作在结束前仍占用预算。加载失败时须释放部分成果。离开区域时移除借用的场景节点，退出时调用 `stream.dispose()`。
- `stream.memory` 提供当前常驻和加载中内存的估算值，以及两者之和的历史峰值。关闭字节统计时各项为零。这些数字来自应用估算，无法设置浏览器进程的内存上限。
- 每帧限制的是阶段启动次数。同步解码器仍可能超出时间预算。将上下文传给纹理和 glTF 加载器可分步启动图片解码。将渲染器预备工作放入 `ctx.schedule('upload', start)`。如果调度器必须等待当前任务完成才启动下一项，请避免在任务中等待另一个阶段。

## 减少复制和解码

根文件有缓存时，给 `loadGltfFromUrl3D(url, options)` 传入 `{ bytes: cachedBytes, signal, maxBytes }`。使用期间保持字节内容不变。外部引用仍按原网址解析。文件上限分别适用于根文件和每次下载。浏览器读取时同时检查声明的长度，并逐块统计解码后的响应字节。未知长度的响应可能需要最后一次连续内存复制。失败、取消或所属资源销毁时，加载器会关闭已解码的位图。

`parseKtx23D` 和 `parseKtx2Cube3D` 接受像素单位的 `maxEdge`。glTF 加载器、浏览器纹理加载器及注册的资源提供器使用 `maxKtx2Edge`。选择满足限制的最大已存层级作为第零层。块压缩纹理保留后续层级，RGBA8 只解码选中层。没有适合层级时抛出 `WORLD3D_BUDGET`。内置 Basis 适配器从 `info.firstLevel` 开始转码。自定义转码器收到完整文件，须遵守尺寸上限。仍会下载完整文件。普通图片尺寸与默认全分辨率路径保持不变。

## 自动管理纹理驻留

在标准 WebGL2 和 WebGPU 应用中，自动降档通常只改变采样层级。当材质的二维纹理驻留量超过 64 MiB 时，渲染器还可以为静态块压缩纹理分配更小的存储，直接上传已有层级，保留原来的 `Texture3D`、源数据和 UV。按完整尺寸计算的工作集降至 48 MiB 或更小时，可见贴图恢复完整存储。两个阈值之间的间隔可以避免在临界点反复上传。这些阈值仅用于管理本地缓存。WebGPU 的 `memoryBudgetBytes` 仍只提供用量提示。

- 请保留原有压缩层级，并保持数据可读且不变。纹理链至少有两级，宽高均不小于 512 且都是 16 的倍数，使用线性多级采样，各向异性为 1，不做垂直翻转。完整链须在 8 MiB 以内，确保恢复也能在一次上传预算内完成。调用 `touch()` 或 `setSource()` 后，该纹理不再参与自动替换。普通图片、RGBA 像素、视频、立方体和渲染目标保留原有存储。
- 共享贴图按可见使用者中最精细的需求保留。叠加层、透明裁切等受保护材质需要完整纹理时，会取消尚未完成的缩小操作。保护持续到随后八次主视图绘制，也计入次视图的保护需求。若贴图缩小后出现受保护的使用者，或游戏锁定档位，优先恢复完整链。新链就绪前继续使用上一次已就绪的链。
- 受压时可以回收超过 120 次主视图绘制没有使用的可恢复贴图。每次主视图绘制最多准备一条替换链。新旧链并存时，材质二维纹理的开销须在 96 MiB 以内。渲染器在后续绘制时检查 GPU 是否完成，无需等待。上传失败或请求过期时保留可用绑定。失败后推迟 120 次主视图绘制再重试。设备丢失时丢弃未完成的操作，恢复后根据场景源数据重新建立绑定。

读取内置渲染器的 `renderer.info.textureResidency` 可查看当前设备的实时统计。用 `{ ...renderer.info.textureResidency }` 保存一次采样。`residentBytes` 对已绑定或缓存的每份材质二维纹理分配只计一次，颜色与数据用途如果分别分配就分别计费。`fullBytes` 按这些纹理的原始尺寸计算。`pendingBytes` 是准备中的额外纹理链，`peakBytes` 包含新旧链并存时的峰值。`replacementUploadBytes` 计入已完成上传调用的替换链，包括随后取消的链。`replacements`、`failures` 和 `evictions` 分别记录切换、失败与回收次数。初次上传和修改源数据仍有各自的正常开销。统计不包含立方体、渲染目标、驱动开销和 CPU 内存，不能据此推算物理显存或帧率收益。

## 共享几何与管理附加视图

相关几何体复用同一个静态 `Attribute3D` 对象时，每个 WebGL2 渲染器共享对应缓冲。WebGPU 要求整条打包顶点流的所有来源属性、布局和顶点数量均一致。动态流与索引保持独立。修改数据后调用 `touch()`。销毁一个几何体后，其他使用者仍可使用共享缓冲。不同上下文和设备的缓存相互独立。

关闭阴影的视图会跳过投影物体合批。WebGPU 此时先绑定单纹素纹理，在首次需要时创建完整图集并保留。用 `reflection.layerMask` 选择可见层，设置 `reflection.interval` 复用有效倒影。如果应用的 `applyDetail` 会返回同步恢复函数，可设置 `reflection.prepareDraw = (scene, camera) => applyDetail(scene, camera)`。只在重绘时执行准备工作。绘制抛错仍执行恢复。若准备过程本身失败，需自行撤销已做的变更再抛出异常。替换回调会使缓存图像失效。

## 比较相同的采样窗口

从选定的浏览器入口导入 `createFrameTrace3D`。以下 WebGL2 示例在帧结束后取样。在大型场景中宜降低读取几何用量的频率，因为读取需要遍历活跃缓冲。

```ts
const trace = createFrameTrace3D({ capacity: 600 });
function sample(frameMs) {
  const usage = renderer.geometryMemory;
  const regions = stream.memory;
  trace.record({
    frameMs,
    geometryBytes: usage.totalBytes,
    sharedVertexBytes: usage.sharedVertexBytes,
    regionResidentBytes: regions.residentBytes,
    regionLoadingBytes: regions.loadingBytes
  });
}
function exportReport() {
  return JSON.stringify(trace.report({ p95Ms: 33.34, peakRegionBytes: 96 * MiB }));
}
```

`geometryMemory` 估算顶点和索引占用，包含线框索引，不含实例流、纹理及驱动额外开销。`sharedVertexBytes` 代表避免的重复字节。WebGPU 使用 [`renderer.memory.byCategory.geometry.bytes`](world3d-webgpu-memory.md)。区域峰值按同一帧的两项估算之和计算。内存和帧耗时峰值只覆盖保留的窗口。指定预算却没有读数会判为未通过。缺失读数与实测零值需要区分。

将返回的 JSON 保存到本地，在 Wing 性能面板里选择**导入 JSON**。Wing 在本机校验最多 16,384 帧、4 MiB 的报告，只保留摘要。预热后用相同路线、画质、视口和设备对比。单看分配字节减少无法判定帧率提高。
