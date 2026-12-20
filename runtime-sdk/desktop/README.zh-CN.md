# 桌面 Runtime SDK 宿主（原型）

[English](README.md)

`egret-desktop` 是 Windows、Linux 和 macOS 上的原生宿主，运行基于 Runtime SDK 便携接口的游戏。它是 Rust 程序，不是套壳的网页：V8 执行游戏脚本，共用的 Rust 解码器读取 2D 帧数据包，wgpu 渲染器用 Direct3D 12、Vulkan、Metal 或 OpenGL 绘制。同一个准备好的场景在每个后端上都能运行。

这是 PC 与 Steam 计划的 P0 原型。它绘制 2D 游戏：`EGR2` 四边形，以及带 Alpha 遮罩、仿射裁剪、Spine 双色着色和模糊/发光效果组的高级 2D 项目帧。它能排版并绘制文字、解码 PNG 和 JPEG 图片、读取打包资源并保存存档。声音目前静音；World3D、缓存静态图层、网络桥接、原生文本编辑和 Steam 服务尚未实现。

## 组成

| 部分 | 选择 | 理由 |
| --- | --- | --- |
| 脚本引擎 | [`v8`](https://crates.io/crates/v8/158.1.0) 158.1.0，V8 15.8.62.23 | 与 Android 播放器同属 V8 15.8 系列。默认把新生代上限设为 4 MiB，见[内存](#内存)。 |
| 图形 | [`wgpu`](https://crates.io/crates/wgpu/31.0.1) 31.0.1 | 一套 Rust 渲染器覆盖 D3D12、Vulkan、Metal 和 GL，只用 Cargo 构建。WGSL 着色器逐一移植自 iOS Metal 项目着色器。 |
| 窗口与输入 | [`winit`](https://crates.io/crates/winit/0.30.13) 0.30.13 | 三个系统上的窗口、鼠标、键盘、焦点和遮挡事件。 |
| 文字 | [`cosmic-text`](https://crates.io/crates/cosmic-text/0.19.0) 0.19.0 与 `swash` | 字形塑形、在已安装系统字体中回退，以及用于填充和描边的字形轮廓。 |
| 帧数据包与存档 | `runtime-sdk/native` 的 `desktop` 特性 | iOS 和鸿蒙宿主已在使用的解码器、纹理页存储和存档存储。 |
| 场景脚本 | `entry.mjs` 与 `scene.mjs` | 共用的便携场景；文字使用与 iOS 相同的有界 JSON 文字段描述。 |

游戏看到的桥接与 iOS 相同：计时器、整读或分块读取资源、存档、纹理页、字形图集和整段文字。与其他原生宿主一样，帧在 JavaScript 中采集，在 Rust 中解码，并录制进一个命令缓冲。

## 后端与回退

`--backend auto` 在 Windows 上依次尝试 D3D12、Vulkan、GL；macOS 上用 Metal；Linux 上依次尝试 Vulkan、GL。软件适配器（WARP、lavapipe、llvmpipe）默认拒绝；加上 `--allow-software` 后，所有硬件尝试都失败时，再按同样的后端顺序尝试软件适配器。macOS 上 wgpu 只在同时启用 ANGLE 时才编译 GL，所以 `--backend gl` 在 macOS 上会报告没有可用适配器；macOS 始终有 Metal。运行报告会列出每一次尝试。

这里的 GL 后端是 wgpu 自带的，Windows 上走 WGL，Linux 上走 EGL。它说明同一套数据包和着色器在 GL 上也能绘制。为没有 D3D12 和 Vulkan 的 Windows 机器规划的兼容档，是经 ANGLE 转到 Direct3D 11 的 OpenGL ES 3.0，配合现有的 Rust GLES 渲染器，本原型尚未包含。

## 构建

安装 Node 26.7.0、pnpm 11.25.0 和 Rust 1.100.0。Windows 还需要 Visual Studio C++ 生成工具。`v8` crate 链接预编译静态库；从它的 [v158.1.0 发布页](https://github.com/denoland/rusty_v8/releases/tag/v158.1.0)下载对应目标的文件，核对 SHA-256，并用 `RUSTY_V8_ARCHIVE` 指向它：

| 目标 | 文件 | SHA-256 |
| --- | --- | --- |
| Windows x64 | `rusty_v8_release_x86_64-pc-windows-msvc.lib.gz` | `6eda664328789d105601de0388a136ab603c291a1ae2b77e6be99faae0b71745` |
| Linux x64 | `librusty_v8_release_x86_64-unknown-linux-gnu.a.gz` | `c5182b69b5530da17d086a99deb595509af439cc26cc3612713087ebd75b7894` |
| macOS arm64 | `librusty_v8_release_aarch64-apple-darwin.a.gz` | `f122dc10a7007ed2f7473c3f99abef18d728f78b12bbc110ebf3254bd5d21985` |

```sh
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix ./work/desktop-bundler --no-save --ignore-scripts esbuild@0.28.2
export RUSTY_V8_ARCHIVE=<下载的静态库文件>
cargo build --locked --release --manifest-path runtime-sdk/desktop/host/Cargo.toml
```

首次构建会拉取[锁定的 crate](host/Cargo.lock)。

## 准备并运行场景

`prepare.mjs` 把场景打包成一个目录：默认的参考游戏，或一个准备好的工程，例如 Wing 为模板生成的原生工程。

```sh
node runtime-sdk/desktop/prepare.mjs --esbuild ./work/desktop-bundler/node_modules/esbuild --out ./work/desktop-scene
<target 目录>/release/egret-desktop --scene ./work/desktop-scene
```

加 `--project <目录>` 可打包准备好的工程。发布的游戏把场景放在可执行文件旁的 `scene` 文件夹里，不需要参数。

| 选项 | 作用 |
| --- | --- |
| `--backend auto\|dx12\|vulkan\|metal\|gl`、`--allow-software` | 选择图形后端，以及允许软件适配器。 |
| `--headless --frames N` | 不开窗口离屏绘制；`--fixed-step` 让游戏时钟每帧恰好前进一个帧间隔，相同输入得到逐字节相同的画面。 |
| `--tap FRAME:X:Y` | 仅离屏模式：在逻辑坐标按下两帧，可重复。 |
| `--screenshot out.png`、`--report out.json` | 回读最后一帧；写出耗时、内存、适配器和失败信息。 |
| `--save-dir <目录>` | 把存档放在这里，而不是按用户的数据目录（Windows 上为 `%APPDATA%\Egret\<场景>\saves`）。 |
| `--scale S`、`--no-vsync`、`--unpaced`、`--v8-flags "..."` | 舞台缩放、呈现与节奏、额外的 V8 参数。 |
| `--check-fixtures <目录>` | 绘制 `check-wgpu-project.mjs` 写出的共用像素用例。 |

## 验证

`check-wgpu-project.mjs` 绘制与 iOS Metal 检查相同的 2D 数据包、纹理页和独立探针，第一个超出容差的探针即判失败。`verify.mjs` 在每个后端上运行这项检查，再运行参考场景；加上 `--wing-game` 时还运行一个 Wing 模板：新开局、注入触摸、从触摸写出的存档重新载入，以及一次按节奏运行以测量耗时和内存。它的 `summary.json` 不含本机路径。

```sh
node runtime-sdk/desktop/verify.mjs --host <egret-desktop> --esbuild ./work/desktop-bundler/node_modules/esbuild \
  --out ./work/desktop-verify --backends dx12,vulkan,gl --wing-game tidelight --tap 60:225:633
```

先用 `npm ci --prefix Wing --ignore-scripts` 安装 Wing 自己的依赖。在有独立显卡的 Windows 机器上按原样运行即可；加 `--window` 会在真实窗口中测量呈现耗时。[桌面 Runtime SDK 工作流](../../.github/workflows/desktop-runtime.yml)在托管运行器上用软件适配器运行同一脚本：D3D12 用 WARP，Vulkan 用 lavapipe，GL 用 llvmpipe。

## 开发用 Mac 上的测量

2026 年 12 月 20 日，在 Apple M4 Pro、macOS 27.2.1 上用 release 版构建，Metal 通过了像素用例的全部 4,762 个探针：22 个项目帧 4,196 个、4 个遮罩帧 24 个、7 个仿射裁剪帧 510 个、8 个 Spine 着色帧 32 个。3 个混合 World3D 的用例被跳过。把项目帧或遮罩帧的一个期望值改掉后，检查如期失败。

Wing 模板《潮光显影》（450 × 800，20 个纹理页，6.5 MiB）的文字、效果、触摸和存档都正常。一次注入的点击（第 60 帧按下，两帧后抬起）转动了镜子并解开关卡；用同一存档目录再次运行时，直接打开已解开的关卡。

| 指标 | 结果 |
| --- | --- |
| 首帧，热启动，离屏 | 116–131 ms；构建后的第一次运行为 487 ms |
| 窗口中的首帧，舞台 900 × 1600 | 245 ms |
| 每帧脚本采集，不限速，9,000 帧 | p50 0.71 ms，p99 0.96 ms |
| 每帧命令录制 | p50 0.08 ms |
| 每帧 GPU 等待 | p50 0.47 ms |
| 开垂直同步的窗口中帧间隔，300 帧 | p50 16.67 ms，p99 18.47 ms |
| 9,000 帧后的常驻内存 | 158 MiB，峰值 161 MiB；V8 堆使用 36 MiB，提交 52 MiB |

最大的采集耗时出现在第一帧，这一帧要绘制界面文字并上传纹理页。这些是一台开发机上的测量，不是目标值，也不是 Windows 上的结果。

## Windows 开发机上的测量

2026 年 12 月 20 日，在 Intel Core Ultra 9 275HX、NVIDIA GeForce RTX 5090 Laptop GPU、显示缩放 150% 的 Windows 11 上用 release 版构建，D3D12、Vulkan 和 GL 各自通过了像素用例的全部 4,762 个探针。把项目帧或遮罩帧的一个期望值改掉后，三个后端上的检查都如期失败。参考场景和《潮光显影》在三个后端上画出的帧逐像素相同；用同一次点击做两次固定步长运行，每个后端以及 `--backend auto`（选中 D3D12）写出的截图都相同。点击、存档和重新载入在离屏和真实窗口中都与 Mac 上一致。

| 指标 | D3D12 | Vulkan | GL |
| --- | --- | --- | --- |
| 首帧，离屏，《潮光显影》 | 806 ms | 427 ms | 319 ms |
| 每帧脚本采集，限速，p50 | 2.18 ms | 2.24 ms | 1.62 ms |
| 每帧命令录制，p50 | 0.24 ms | 0.17 ms | 1.00 ms |
| 开垂直同步的窗口中帧间隔，600 帧，p50 / p99 | 16.61 / 17.32 ms | 16.63 / 17.16 ms | 16.59 / 17.39 ms |
| 限速 600 帧后的常驻内存 | 373 MiB | 227 MiB | 158 MiB |

在这台机器上，D3D12 比 Vulkan 和 GL 启动更慢、占用内存更多；原因尚未调查，进程内存也计入了驱动持有的内存。以上是一台机器上的测量，不是目标值。记录见 [`desktop-host-p0-windows-20261220.json`](../../verification/devices/desktop-host-p0-windows-20261220.json)。

## 内存

在 V8 默认新生代设置下，《潮光显影》运行 1,800 帧后提交堆增长到 120 MiB，而游戏只使用 48 MiB。使用 `--max-semi-space-size=4` 时，提交堆保持在 50 MiB 左右，帧耗时不变，因此宿主默认采用它；`--v8-flags` 可以追加或覆盖。从 3,000 帧到 9,000 帧，常驻内存保持平稳。

在 macOS 上，进程内存占用还计入约 190 MiB 由 Metal 驱动持有的图形内存：设备和管线建好后约 136 MiB，第一次提交后约 192 MiB，此后不变。D3D12 和 Vulkan 的数字需要另行测量。

## 依赖

宿主有 12 个直接依赖和 331 个传递依赖，全平台解析共 343 个外部包，全部来自 crates.io。锁文件 SHA-256 为 `34e34a4f9f5b4cc72f110e1e10221c104bcaab24f5ed94998dbbbdfc101bace8`。

| Crate | 版本 | 声明的许可证 | 上游 |
| --- | --- | --- | --- |
| v8 | 158.1.0 | MIT | [denoland/rusty_v8](https://github.com/denoland/rusty_v8) |
| wgpu | 31.0.1 | MIT OR Apache-2.0 | [gfx-rs/wgpu](https://github.com/gfx-rs/wgpu) |
| winit | 0.30.13 | Apache-2.0 | [rust-windowing/winit](https://github.com/rust-windowing/winit) |
| cosmic-text | 0.19.0 | MIT OR Apache-2.0 | [pop-os/cosmic-text](https://github.com/pop-os/cosmic-text) |
| fontdb | 0.23.0 | MIT | [RazrFalcon/fontdb](https://github.com/RazrFalcon/fontdb) |
| swash | 0.2.11 | Apache-2.0 OR MIT | [dfrg/swash](https://github.com/dfrg/swash) |
| unicode-segmentation | 1.14.0 | MIT OR Apache-2.0 | [unicode-rs/unicode-segmentation](https://github.com/unicode-rs/unicode-segmentation) |
| png | 0.18.1 | MIT OR Apache-2.0 | [image-rs/image-png](https://github.com/image-rs/image-png) |
| zune-jpeg | 0.5.17 | MIT OR Apache-2.0 OR Zlib | [etemesi254/zune-image](https://github.com/etemesi254/zune-image) |
| bytemuck | 1.25.2 | Zlib OR Apache-2.0 OR MIT | [Lokathor/bytemuck](https://github.com/Lokathor/bytemuck) |
| pollster | 0.4.0 | Apache-2.0/MIT | [zesterer/pollster](https://github.com/zesterer/pollster) |
| libc | 0.2.192 | MIT OR Apache-2.0 | [rust-lang/libc](https://github.com/rust-lang/libc) |

传递依赖声明的许可证：`MIT OR Apache-2.0` 158 个、`MIT` 66 个、`Unicode-3.0` 20 个、`Apache-2.0 OR MIT` 18 个、`MIT/Apache-2.0` 15 个、`Apache-2.0` 12 个、`Zlib OR Apache-2.0 OR MIT` 8 个、`MIT OR Apache-2.0 OR Zlib` 5 个、`Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` 4 个、`BSD-3-Clause` 3 个、`Zlib` 3 个，另有 13 种表达式各不超过 2 个。每一种都提供宽松许可的选项；其中两种另可选 GPL-2.0-only 或 LGPL-2.1-or-later。V8 静态库还带入 V8（BSD-3-Clause）及其链接的代码。分发游戏时必须附上对应的许可声明；打包这些声明属于下一阶段。

## 尚未完成

- 在真实 GPU 上运行 Linux、在其他厂商的 GPU 上运行 Windows，并与浏览器中的同一游戏逐一对比画面。
- 经 ANGLE 转到 Direct3D 11、配合现有 Rust GLES 渲染器的兼容档。
- 与 Dawn、以及向引擎暴露 WebGPU 接口的宿主做实测对比；本原型选择了 wgpu 和帧数据包路线，理由见上文。
- 声音、`Intl` 所需的 ICU 数据、World3D、静态图层、网络桥接与 Egret Game Server 会话、原生文本编辑、游戏手柄、Steam 服务和打包。
