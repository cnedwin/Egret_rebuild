<!-- SPDX-License-Identifier: Apache-2.0 -->
# Windows 实时 DXR 反射与太阳阴影

[English](README.md)

这个可选 x64 库在桌面 WebGPU 宿主使用的 D3D12 适配器上常驻静态场景。每次同步调用为一个透视视角输出一张小尺寸 RGBA8 图。需要单条射线的命中图元、距离和重心坐标时，请用[批量查询工具](../README.zh-CN.md)。

## 编译和验证

在仓库根目录使用 PowerShell。需要支持 `import.meta.dirname` 的 x64 Node.js、Visual Studio MSVC x64 C++ 工具，以及带 DXC 且支持 `cs_6_5` 的 Windows SDK。编译后的 DXIL 嵌入库中，使用动态 MSVC 运行库（`/MD`）。

```powershell
$src = 'runtime-sdk/desktop/ray-query/live'
$out = Join-Path $env:TEMP ('egret-live-' + [guid]::NewGuid())
node "$src/build.mjs" $out
node "$src/build.mjs" $out --check
& "$out/verify-live.exe" --hardware
```

第一条 Node 命令生成 `egret_live.lib`。`--check` 链接 C 接口验证程序，离线检查非法输入。仅最后一条命令使用显卡。需要本地硬件支持 DXR 1.1 和着色器模型 6.5，排除 WARP 和远程适配器。退出码 2 表示不可用。退出码 0 表示镜面裁剪、光源和相机移动、阴影可见度、独立开关及同一场景的 17×9 → 9×5 → 1×1 → 17×9 切换验证通过。这里只验证小图正确性，游戏性能需另测。

## 连接桌面宿主

备好[桌面宿主所需工具](../../README.zh-CN.md)及 Rust x86_64 MSVC 工具链。将 `$scene` 设为 [webgpu/prepare.mjs](../../webgpu/prepare.mjs) 生成的场景绝对目录。[宿主构建脚本](../../host/build.rs)在编译时读取静态库所在目录的绝对路径。库改变后须重新构建宿主。未启用该选项时没有此接口。

在宿主目录内运行 Cargo，确保兼容后端采用 Windows 的 ANGLE 配置。运行 DX12 场景时还可用 --library-dir 指定 DXC 库所在的绝对路径。

```powershell
$previous = $env:EGRET_LIVE_RAYS_DIR
try {
  $env:EGRET_LIVE_RAYS_DIR = $out
  Push-Location -LiteralPath runtime-sdk/desktop/host -ErrorAction Stop
  try {
    cargo build --locked --release --target-dir "$out/host"
    if ($LASTEXITCODE -ne 0) { throw "cargo build ($LASTEXITCODE)" }
  } finally {
    Pop-Location
  }
} finally {
  $env:EGRET_LIVE_RAYS_DIR = $previous
}
& "$out/host/release/egret-desktop.exe" --backend dx12 --scene $scene
```

主画布配置后，将 `globalThis.EgretDesktop?.liveRays` 作为 `host` 传给 [createLiveRays3D](../../../../packages/engine/rendering/world3d/LiveRays3D.ts)。提供第一盏方向光、毫秒时钟及选定的水面材质或不透明接影材质。加载时调用 `prepare(camera)`，主视图渲染前调用 `update(camera, { level })`，静态内容变化后调用 `invalidate()`，退出时调用 `dispose()`。不可用时保留光栅渲染。Vulkan 和浏览器不支持这条 DXR 路径。

## 直接调用宿主接口

- `probe()` 报告可用性，失败时给出原因。打开场景时宿主要求匹配主画布适配器的非零 LUID。独立显存 MiB 表示总容量，本地显存用量若可用，统计的是整个进程在该适配器上的用量。
- `open(positions, albedo, width, height)` 复制固定长度、非共享的 Float32Array。支持 1 至 4,194,304 个双面不透明三角形。每个三角形提供九个世界坐标 XYZ 分量和三个 [0,1] 内的线性 RGB 分量。排除水面。引擎封装默认限制为 524,288 个三角形。每页一个场景，最大 640×400。切换相机、太阳或尺寸均复用静态 BLAS 和 TLAS。
- `frame(params, out)` 串行调用。`params` 是 24 项 Float32Array，`out` 是固定长度、非共享的 Uint8Array，长度始终为初始宽 × 初始高 × 4 字节。以下方向均为单位向量，相机三轴须正交。

| 浮点下标 | 内容 |
| --- | --- |
| 0–3 | 眼睛 XYZ，水平水面 Y |
| 4–7 | 前方向 XYZ，垂直视场角一半的正切值 |
| 8–11 | 右方向 XYZ，宽高比 |
| 12–15 | 上方向 XYZ，最大距离 |
| 16–19 | 指向太阳的方向 XYZ，太阳角半径（弧度） |
| 20–23 | 反射 0/1，阴影采样 0/4/8/16，跳过背光面 0/1，打包尺寸 |

双面树叶或法线贴图扰动较大时，下标 22 保持为 0。仅当光栅着色会排除背光面直射光时才启用。下标 23 为 0 时用初始尺寸，也可传 `w + 1024*h`，宽高须为正且分别不超过初始值。只读取 `out.subarray(0, w*h*4)`，首行为顶部，行间无填充。静态快照不处理动画形变和透明度。

在过滤前分别读取 RGB 和 Alpha 的原始字节值。

- RGB 为线性单次镜面反射着色。全零表示关闭或未命中。命中后各通道至少为 1/255，即使表面是黑色。
- Alpha 为 0 时保留光栅阴影。关闭查询、范围内没有有效命中或跳过背光面时均返回 0。过滤前景后，射线可能命中后方其他物体。快照没有被排除表面的标识，合成时也应排除这些前景接影物。
- Alpha 在 1 至 255 时，按 `1 + round(254 * visibility)` 编码真实相机首个交点处的太阳可见度。用 `(A - 1) / 254` 解码。完全遮挡、可见一半和完全受光分别为 1、128 和 255。插值前先排除无效样本。

`frame` 返回 `{gpuMs}`，仅计量计算着色器分发。缺少有效时间戳时，即使图像有效也可能返回 `{gpuMs: null}`。引擎的 `bridgeMs` 已包含围栏等待与读回，两个数值不能相加。初始化、渲染器上传及呈现需另行计量。

更换场景或退出页面前调用 `close()`。设备切换后重新打开。参数错误会保留有效场景，GPU 调用失败会释放场景。构建时围栏等待上限为 30 秒，逐帧为 200 毫秒。显卡仍在使用的资源会保留到完成或设备丢失。资源归属和返回码见 [live.h](live.h)。
