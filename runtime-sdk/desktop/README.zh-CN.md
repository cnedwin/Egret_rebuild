# 桌面 Runtime SDK 宿主（原型）

[English](README.md)

`egret-desktop` 是 Windows、Linux 和 macOS 上的原生宿主，运行基于 Runtime SDK 便携接口的游戏。它是 Rust 程序，不是套壳的网页：V8 执行游戏脚本，共用的 Rust 解码器读取 2D 帧数据包，wgpu 渲染器用 Direct3D 12、Vulkan、Metal 或 OpenGL 绘制。同一个准备好的场景在每个后端上都能运行。

这是 PC 与 Steam 计划的 P0 原型。它绘制 2D 游戏：`EGR2` 四边形，以及带 Alpha 遮罩、仿射裁剪、Spine 双色着色、模糊/发光效果组、组内擦除和[自定义 2D 着色器](../../knowledge-base/Cns/docs/rsdk-native-custom-shaders.md)的高级 2D 项目帧。在 Direct3D 12、Vulkan 和 Metal 上它还绘制 World3D 游戏，具备 iOS 宿主的可组合特性，其中包括阴影、反射、水面和 World3D 后期链，见 [World3D](#world3d)。它能排版并绘制文字、解码 PNG 和 JPEG 图片、读取打包资源、保存存档并播放声音。16 位浮点的后期链会加上光晕、调色和暗角；舞台经过超采样，游戏文字按舞台密度绘制。见 [PC 后期链](#pc-后期链) 和 [超采样与文字密度](#超采样与文字密度)。缓存静态图层、原生文本编辑和 Steam 服务尚未实现。

## 组成

| 部分 | 选择 | 理由 |
| --- | --- | --- |
| 脚本引擎 | [`v8`](https://crates.io/crates/v8/158.1.0) 158.1.0，V8 15.8.62.23 | 与 Android 播放器同属 V8 15.8 系列。默认把新生代上限设为 4 MiB，见[内存](#内存)。 |
| 图形 | [`wgpu`](https://crates.io/crates/wgpu/31.0.1) 31.0.1 | 一套 Rust 渲染器覆盖 D3D12、Vulkan、Metal 和 GL，只用 Cargo 构建。WGSL 着色器逐一移植自 iOS Metal 的项目着色器和 World3D 着色器。 |
| 窗口与输入 | [`winit`](https://crates.io/crates/winit/0.30.13) 0.30.13 | 三个系统上的窗口、鼠标、键盘、输入法、焦点和遮挡事件。 |
| 手柄 | [`gilrs`](https://crates.io/crates/gilrs/0.11.2) 0.11.2 | Windows 上用 Windows.Gaming.Input，macOS 上用 IOKit，Linux 上用经 udev 找到的 evdev 设备；场景用读到的手柄响应 `navigator.getGamepads()`。见[键盘、鼠标和手柄](#键盘鼠标和手柄)。 |
| 声音 | [`cpal`](https://crates.io/crates/cpal/0.18.2) 0.18.2、[`lewton`](https://crates.io/crates/lewton/0.10.2) 0.10.2、[`nanomp3`](https://crates.io/crates/nanomp3/0.2.0) 0.2.0 | 混音器用 `runtime-sdk/native` 里安卓和鸿蒙共用的那一个，经 WASAPI、Core Audio 或 ALSA 在系统默认输出设备上播放；Ogg Vorbis 和 MP3 用纯 Rust 解码。见[声音](#声音)。 |
| 网络 | [`tokio`](https://crates.io/crates/tokio/1.54.2) 1.54.2、[`hyper`](https://crates.io/crates/hyper/1.13.1) 1.13.1、[`tokio-tungstenite`](https://crates.io/crates/tokio-tungstenite/0.29.0) 0.29.0、[`rustls`](https://crates.io/crates/rustls/0.23.49) 0.23.49 | RSDK 播放器网络，规则与安卓播放器相同，HTTP/1.1 和 WebSocket 在一个后台线程上运行，TLS 按系统信任校验服务器。见[网络](#网络)。 |
| 文字 | [`cosmic-text`](https://crates.io/crates/cosmic-text/0.19.0) 0.19.0 与 `swash` | 字形塑形、在已安装系统字体中回退，以及用于填充和描边的字形轮廓。 |
| 帧数据包与存档 | `runtime-sdk/native` 的 `desktop` 特性 | iOS 和鸿蒙宿主已在使用的解码器、纹理页存储和存档存储。 |
| 场景脚本 | `entry.mjs` 与 `scene.mjs` | 共用的便携场景；文字使用与 iOS 相同的有界 JSON 文字段描述。 |

游戏看到的桥接与 iOS 相同：计时器、整读或分块读取资源、存档、纹理页、字形图集和整段文字；场景带有网络配置文件时还有网络。与其他原生宿主一样，帧在 JavaScript 中采集，在 Rust 中解码，并录制进一个命令缓冲。

## 后端与回退

`--backend auto` 在 Windows 上依次尝试 D3D12、Vulkan、GL；macOS 上用 Metal；Linux 上依次尝试 Vulkan、GL。软件适配器（WARP、lavapipe、llvmpipe）默认拒绝；加上 `--allow-software` 后，所有硬件尝试都失败时，再按同样的后端顺序尝试软件适配器。macOS 上 wgpu 只在同时启用 ANGLE 时才编译 GL，所以 `--backend gl` 在 macOS 上会报告没有可用适配器；macOS 始终有 Metal。运行报告会列出每一次尝试。

GL 后端是 wgpu 自带的，Linux 上走 EGL。在 `runtime-sdk/desktop/host` 目录里构建的 Windows 版不走 WGL，而是经 ANGLE 转到 Direct3D 11：该目录的 `.cargo/config.toml` 设置了 `cfg(windows_angle)`，wgpu 在编译时读取它。这样构建的程序需要把 ANGLE 的 `libEGL.dll` 和 `libGLESv2.dll` 放在可执行文件旁边，或放在用 `--library-dir` 指定的目录里；缺了它们只有 GL 这一次尝试失败，运行报告会写明原因。在 Windows 测试机上，这条路画出的全部像素用例、参考场景和《潮光显影》都与 D3D12 逐像素相同，而且跑在独立显卡上。因此 2026-12-20 定下用它作为没有 D3D12 和 Vulkan 的 Windows 机器的兼容档，取代设计方案里"经 ANGLE 的 OpenGL ES 3.0 配合现有 Rust GLES 渲染器"的做法；现有 GLES 渲染器继续只服务 Android 和鸿蒙。

在窗口中，一次呈现绘制把完成的帧复制到交换链。D3D12、Vulkan 和 Metal 上交换链是 sRGB 格式，由硬件在写入时编码；GL 后端上交换链是普通的 8 位格式，由呈现着色器做 sRGB 编码。wgpu 用一次 blit 把 GL 交换链复制到窗口，并为此关闭 sRGB 转换；在 OpenGL ES 下（因而经 ANGLE 时也是如此），这只会停止写入时的编码，sRGB 来源在读取时仍被解码，窗口显示的就是线性值。2026-12-21，Windows 开发机上一张窗口截图与宿主自己的画面去掉编码后相符，平均相差 3.4 级，而与原画面相差 55.7 级：暗部几乎变黑，金色变成橙色。截图没有记下是哪个后端画的，是在那台机器运行 GL 窗口期间截取的。`--swapchain srgb` 或 `linear` 只对本次运行指定交换链，运行报告的 `swapchain` 给出它的格式，以及由 `surface`（交换链）还是 `shader`（着色器）编码。像素用例、`--screenshot` 和浏览器对比读取的都是宿主自己的纹理，只有屏幕截图能看出窗口实际显示的颜色。记录见 [`desktop-host-window-colour-20261221.json`](../../verification/devices/desktop-host-window-colour-20261221.json)。随后在那台机器上，由感知 DPI 的进程截取 1440×810 窗口中的《雾港借火人》标题画面，与宿主自己的画面相比，D3D12、Vulkan 和 GL 在两块显卡上的平均差都不超过 0.2 级；GL 加 `--swapchain srgb` 重现了原来的问题，相差 56 级。记录见 [`desktop-host-window-colour-windows-20261221.json`](../../verification/devices/desktop-host-window-colour-windows-20261221.json)。

Direct3D 12 编译 wgpu 生成的 HLSL 时，如果可执行文件旁边或用 `--library-dir` 指定的目录里有 DirectXShaderCompiler v1.8.2502 或更新版本的 `dxcompiler.dll`，就用 DXC，否则用 FXC。每个 Windows 安装都带 FXC，但 wgpu 说明它老旧、缓慢且已不再维护。`--dx12-compiler dxc` 或 `fxc` 可以强制指定，运行报告会写明实际用了哪个。

Windows 版宿主在加载任何图形库之前，先把本进程的库搜索范围限定为：自己所在的目录、用 `--library-dir` 指定的目录和 System32。它从不搜索当前目录和 PATH。第二轮 Windows 实测中，一个已安装的桌面应用放在 PATH 上的 ANGLE 顶替了缺失的那一份；放在这两处的恶意库也会被同样加载。运行报告的 `libraries`（打不开适配器时也写）写明 `libEGL.dll`、`libGLESv2.dll` 和 `dxcompiler.dll` 各自从哪里加载，取值为 `host`、`library-dir`、`system` 或 `elsewhere`，不写路径。

Windows 版的可执行文件还导出了 `NvOptimusEnablement` 和 `AmdPowerXpressRequestHighPerformance`，值都是 1。双显卡笔记本的显卡切换驱动读取这两个符号，让程序在独立显卡上运行；GL 这类由驱动而不是 wgpu 选择显卡的情况也包括在内。`verify.mjs` 会检查这两个导出。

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
(cd runtime-sdk/desktop/host && cargo build --locked --release)
```

要在 `runtime-sdk/desktop/host` 目录里构建：Cargo 只有在这个目录里运行时才读取其中的 `.cargo/config.toml`，Windows 版需要它来启用 ANGLE；环境里设置的 `RUSTFLAGS` 变量会取代它。首次构建会拉取[锁定的 crate](host/Cargo.lock)。Windows 上源码和 Cargo 缓存不在同一个盘时，V8 的构建脚本会报 “Failed to create symlink” 并停下；把 `CARGO_TARGET_DIR` 设到 Cargo 缓存所在盘的一个目录即可。

在 Windows 上使用 GL 档，要把 ANGLE 的 `libEGL.dll` 和 `libGLESv2.dll` 放到可执行文件旁边，或用 `--library-dir` 指定它们所在的目录；使用 DXC 时对 `dxcompiler.dll` 也这样处理。测试机可以从已安装的 Chromium 系浏览器借用这两个 ANGLE 库，前提是其中的 `libGLESv2.dll` 是好几 MB 的完整版本；在测试机上，Edge 159 两个文件都没带，一个 Chromium 版本带的是没有导出表的空壳。工作流会在运行器已安装的浏览器里查找。游戏随包附带哪个版本、以及相应的许可声明，尚未确定。

## 准备并运行场景

`prepare.mjs` 把场景打包成一个目录：默认的参考游戏，或一个准备好的工程，例如 Wing 为模板生成的原生工程。

```sh
node runtime-sdk/desktop/prepare.mjs --esbuild ./work/desktop-bundler/node_modules/esbuild --out ./work/desktop-scene
<target 目录>/release/egret-desktop --scene ./work/desktop-scene
```

加 `--project <目录>` 可打包准备好的工程，加 `--network <network-profile.json>` 可让它访问配置文件列出的源，见[网络](#网络)。发布的游戏把场景放在可执行文件旁的 `scene` 文件夹里，macOS 应用包则放在 `Contents/Resources/scene`，不需要参数。`--id` 和 `--title` 给场景写上游戏的标识和名称，`--icon` 给它图标，见[打包给玩家](#打包给玩家)。

| 选项 | 作用 |
| --- | --- |
| `--backend auto\|dx12\|vulkan\|metal\|gl`、`--allow-software` | 选择图形后端，以及允许软件适配器。 |
| `--dx12-compiler auto\|dxc\|fxc` | Direct3D 12 的着色器编译器；`auto` 用可执行文件旁或 `--library-dir` 里的 DXC，没有时用 FXC。 |
| `--library-dir <目录>` | 仅 Windows：在这个目录里也查找 ANGLE 和 DXC。可重复；从不搜索 PATH。 |
| `--headless --frames N` | 不开窗口离屏绘制；`--fixed-step` 让游戏时钟每帧恰好前进一个帧间隔，`Date` 从固定纪元起算，`Math.random()` 使用固定种子，相同输入得到逐字节相同的画面。 |
| `--tap FRAME:X:Y` | 仅离屏模式：在逻辑坐标按下两帧，可重复。 |
| `--key FRAME:down\|up:CODE` | 仅离屏模式：在指定帧发送一个按键，按 DOM 的 `code` 命名，例如 `ArrowRight`、`Enter` 或 `KeyD`。可重复。 |
| `--mouse FRAME:move\|down\|up:X:Y[:BUTTON]`、`--mouse FRAME:leave` | 仅离屏模式：在指定帧把鼠标移到舞台上的一点，或在那里按下、松开一个键：`left`（默认）、`middle`、`right`、`back` 或 `forward`；`leave` 让鼠标离开舞台。可重复。 |
| `--wheel FRAME:X:Y:DX:DY` | 仅离屏模式：在舞台上的一点滚动，`DX` 和 `DY` 是网页会滚动的像素数，向右、向下为正。可重复。 |
| `--compose FRAME:TEXT`、`--commit FRAME:TEXT` | 仅离屏模式：在指定帧让输入法持有还没上屏的文字（`TEXT` 为空就是放弃），或让文字上屏。可重复。 |
| `--clipboard TEXT` | 仅离屏模式：开始时剪贴板里的文字。离屏运行有自己的剪贴板，不读写系统的。 |
| `--resize FRAME:WIDTH:HEIGHT[:PIXELS]` | 仅离屏模式：在指定帧改变窗口的大小，单位是屏幕上的点，`PIXELS` 是每点的像素数。边长为 0 就是最小化的窗口。可重复。 |
| `--pad FRAME:CONTROL=VALUE` | 仅离屏模式：在指定帧设置脚本手柄（标准布局）的一个控件：按钮（`a`、`b`、`x`、`y`、`l1`、`r1`、`l2`、`r2`、`select`、`start`、`l3`、`r3`、`up`、`down`、`left`、`right`、`home`）取 0 到 1，摇杆轴（`lx`、`ly`、`rx`、`ry`）取 −1 到 1。可重复。 |
| `--audio-out mix.wav` | 仅离屏模式：把游戏的混音写成 48 kHz、16 位立体声 WAV，每帧写一个帧间隔，相同的输入得到相同的字节；最多保留二十分钟。 |
| `--screenshot out.png`、`--report out.json` | 回读最后一帧；写出耗时、内存、适配器和失败信息。 |
| `--save-dir <目录>` | 把存档放在这里，而不是按用户的数据目录：Windows 上为 `%APPDATA%\Egret\<标识>\saves`，以准备场景时给的标识命名，没有标识时用场景目录名。相对路径按当前工作目录解析。 |
| `--test-ca <ca.pem>` | 仅供开发：回环源按这个 PEM 文件里的证书机构校验，其他源不受影响。见[网络](#网络)。 |
| `--scale S`、`--no-vsync`、`--unpaced`、`--v8-flags "..."` | 离屏舞台缩放、呈现与节奏、额外的 V8 参数。 |
| `--post on\|off`、`--post-look JSON` | PC 后期链，默认开启；`--post-look` 只对本次运行设置效果字段。见 [PC 后期链](#pc-后期链)。 |
| `--texture-budget MIB` | 两帧之间在显卡里保留多少图片，64 到 1024 MiB。默认值取决于电脑内存，见[原生播放器的图片与内存](../../knowledge-base/Cns/docs/native-texture-memory.md)。报告中的 `textureBudgetBytes` 是这个值，`peakPageBytes` 是最多时的占用。 |
| `--warm-pipelines on\|off` | 从启动起就在后台线程建好所有 World3D 管线（默认），或在某帧第一次需要时由渲染线程创建。见 [World3D](#world3d)。 |
| `--supersample 1\|2\|auto` | 每个方向上一个输出像素对应的舞台像素数。默认的 `auto` 从 2 开始，在窗口中帧跟不上时退回 1。见 [超采样与文字密度](#超采样与文字密度)。 |
| `--power high\|low` | 在有两块 GPU 的机器上，选用独立显卡（默认）或集成显卡。 |
| `--swapchain auto\|srgb\|linear` | 窗口的交换链。默认的 `auto` 在 GL 后端用线性格式，由呈现着色器做 sRGB 编码；其他后端用 sRGB 格式。见 [后端与回退](#后端与回退)。 |
| `--shader-build threads\|inline` | 在后台线程编译游戏的自定义 2D 着色器（开窗时的默认做法），或在第一次需要它的那一帧里编译（`--headless` 的默认做法，这样每台电脑画出的帧都一样）。报告的 `shaderPipelines` 里有时间。 |
| `--renderer auto\|webgpu`、`--search "?name=value"`、`--lose-device FRAME` | 让 World3D 场景自带引擎的 `WebGPURenderer3D`，代替宿主自己的渲染器；设置场景从 `location.search` 读到的内容；在无头运行的某一帧之前拿走 GPU 设备。这是原型，默认关闭，见[在桌面宿主里运行浏览器版渲染器](../../knowledge-base/Cns/docs/world3d-pc-webgpu.md)。 |
| `--check-fixtures <目录>` | 绘制 `check-wgpu-project.mjs` 写出的共用像素用例。 |

在窗口中，输出始终是窗口的物理像素：960×540 的游戏在两倍密度的显示器上以 1920×1080 像素打开，窗口更大时绘制的像素更多。窗口先隐藏，等游戏给出尺寸、并按那个尺寸提交了第一帧之后再显示，所以窗口只打开一次，一出现就有画面。游戏启动慢时，三秒后也会显示窗口；给出尺寸后迟迟画不出第一帧时，一秒半后显示。离屏时用 `--scale 2` 得到同样的输出。图形、图片和文字都按舞台尺寸光栅化，而不是从逻辑尺寸放大；超采样让舞台在每个方向上都是输出的两倍。

用 `fit` 占满屏幕的 Wing 游戏也占满桌面的窗口。`prepare.mjs` 为它在 `desktop-scene.json` 里写上 `dynamicViewport` 和设计尺寸 `width`、`height`。宿主按这个尺寸打开窗口，显示器放不下时按比例缩小，最多占显示器的 85%。场景从宿主得知窗口有多少点、多少像素；窗口改变大小、进入全屏或移到缩放比例不同的显示器时，在下一帧之前重新得知。窗口最小化时没有大小，游戏保持原来的舞台。写了 `orientation` 的游戏在另一种形状的窗口里保持自己的形状，放在中间，两边填它的背景颜色；网页在用鼠标时也是这样。其他游戏保持设计尺寸，四周是黑边；为更早的宿主准备的场景也是。

## 控制开发版播放器

请在可信的引擎源码目录中使用配套的开发版播放器。Codex、Claude 和 [Wing](../../Wing/README.zh-CN.md) 可通过同一套逐行 JSON 协议调试经典 2D 和 WebGPU。直接读写播放器的标准输入输出，无需操作桌面、系统鼠标、键盘或其他进程。启动时指定含 `desktop-scene.json` 的预打包场景和场景外的新输出目录，输出目录的父目录须已存在。控制器不开放监听端口。旧发行版播放器可能不支持该协议。

```sh
node runtime-sdk/desktop/control.mjs --host <player> --scene <prepared-dir> --out <new-dir> --fixed-step --audio
```

```jsonl
{"id":1,"op":"input","action":"key","value":"down:KeyW"}
{"id":2,"op":"record","every":2}
{"id":3,"op":"advance","frames":10}
{"id":4,"op":"release"}
{"id":5,"op":"advance","frames":1}
{"id":6,"op":"endRecord","fps":30}
{"id":7,"op":"screenshot"}
{"id":8,"op":"check","expect":{"frame":12}}
{"id":9,"op":"inspect"}
{"id":10,"op":"stop"}
```

首条响应包含 `protocol: "egret.player/1"`、第 1 帧和 `paused: true`。每行发一个对象，最多 16 KiB，收到响应再发下一条。可选的 `id` 须为安全整数或不超过 100 个 UTF-16 代码单元的字符串，响应会原样返回。`input.value` 最多 4096 个 UTF-8 字节，不可含控制字符。保持标准输入开启即可持续控制，也可通过管道传入保存好的脚本。检查每条响应的 `ok` 和最终退出码。用 `stop` 完成录像、混音和报告写入，输入流结束也会关闭会话。命令或收尾失败会返回非零退出码。每次运行使用独立存档目录。游戏可能记录或显示输入内容，请妥善保管证据。

- 无人值守默认采用无头模式。只有无头模式接受 `--fixed-step`、`--audio` 和尺寸参数中的缩放倍率。显示窗口时使用 `--mode window` 并去掉上述参数。可见窗口在后台也能接收脚本输入。宿主不强制抢焦点，仍遵守焦点检查。最小化或隐藏可能暂停绘制，长期后台测试请用无头模式。
- Windows 可选 `--backend dx12` 或 `--backend vulkan`，需要本机依赖库时加 `--library-dir <dir>`。在 `inspect` 返回的 `report` 中核对实际显卡和后端。Wing 入口为 `node Wing/bin/egret-wing.mjs player`，参数相同。编辑器面板开放部分无头操作。
- 用 `resume`、`pause` 和 `advance` 控制绘制，单次推进 1 至 3600 帧。窗口暂停绘制期间仍会处理消息和计时器。无头模式需要推进游戏才会触发游戏计时器。输入在下一帧生效。发出 `release` 后再推进一帧，可清除排队输入、取消触点、释放按键和鼠标键、让手柄回中。已排队的尺寸变化仍会生效。点击和拖动的不同阶段请分帧发送。

| 输入动作 | 参数示例 |
| --- | --- |
| `tap` | `200:120` |
| `mouse` | `move:30:40`, `down:30:40:left`, `up:30:40:left`, `leave` |
| `wheel` | `30:40:0:120` |
| `keyFocused` | `down:KeyW`, `up:KeyW` |
| `key` | `down:ShiftLeft`, `down:KeyW`, `up:KeyW`, `up:ShiftLeft` |
| `pad` | `a=1`, `r2=0.75`, `lx=-0.5`, `ry=0` |
| `compose`, `commit` | `nihao`, `你好` |
| `resize` | `960:540`, `960:540:1.25` |

前台测试在窗口模式发送 `{"op":"input","action":"keyFocused","value":"down:KeyW"}`。播放器不会抢焦点。窗口隐藏、未聚焦或不存在时会拒绝请求。入队后到派发前一旦失焦，恢复前台也不会补按。失焦时释放已按住的键，恢复后重新按下。后台和无头回放沿用 `key`，游戏仍可能忽略后台事件。

收到 `keyId` 和 `queued: true` 表示已排队。推进一帧后，按 ID 查 `inspect.report.controlKeys.recent[].id`，计时用例可在结束后查最终报告。只保留最近 256 条回执，省略键值，较早的丢弃数见 `dropped`。成功派发为 `delivered`，附帧号与当时的焦点，无窗口时焦点为 `null`。格式错误或队列已满时以当次响应为准。因焦点不满足被拒绝或失效为 `blocked`，撤销为 `cancelled`，派发异常为 `failed`。当前聚焦、隐藏状态及变化次数见 `report.inputFocus`。

WebGPU 游戏接受受控操作后，可在按键回调中同步调用 `event.egretConsume?.()`。只有主动确认才会记为 `consumed: true`，其余保持 `null`。阻止默认行为或输入框接管也可能产生 `taken: true`。请按检查点核实游戏状态或画面，计时区间内避免截图和读取完整报告。

经典场景使用舞台坐标。WebGPU 使用以窗口左上角为原点、以 CSS 像素为单位的逻辑坐标。点按在按下两帧后松开。鼠标支持左、中、右、后退和前进键。滚轮参数依次为 x、y、水平和垂直滚动量。可模拟一个标准手柄，按钮值为 0 到 1，lx、ly、rx 和 ry 四个轴的值为 −1 到 1。空的组合文字取消预编辑。脚本提交能验证游戏对文字的处理。实体输入设备和系统输入法候选窗仍需另测。

### 检查运行结果

- `screenshot` 返回游戏 PNG 路径和 SHA-256。`record.every` 指定每 1 至 600 帧取一帧，`endRecord.fps` 设置每秒播放 1 至 240 帧。保留原始 PNG。每段最多 600 张或 256 MiB。无压缩 BGR24 AVI 上限为 512 MiB，每帧最多 16,777,216 像素，尺寸变化时视频止于变化前。请检查 `count`、`captured`、`truncated` 和 `reason`。没有采到帧时会报错。宿主确认每段录像结束后，控制器会写入 `capture/video-N.json`，输入流关闭触发的收尾也会记录。即使退出成功也应核对是否截断。
- `--audio` 单独保存本次会话的 48 kHz 立体声 `mix.wav`，最长 20 分钟。`report.audio.capture` 提供峰值、非零采样帧数和截断情况。窗口模式可查看输出设备和混音计数。扬声器是否实际发声需另验。
- `inspect` 采样当前进程。`{"op":"watch","intervalMs":500}` 在命令之间自动采样，间隔 250 至 60000 毫秒，设为 0 停止，`metrics.jsonl` 最多保留 10000 条。长时间单步推进会阻塞自动采样，连续记录请用 `resume`。进程 CPU 占比按可用逻辑处理器总数折算，`cpuCorePercent` 中 100 表示占用一个核心。Windows 的 `gpuEnginePercent` 显示本进程最忙的 GPU 引擎利用率，采样时长见 `gpuSampleMs`。无法取得的值为 null。
- 进程驻留和私有字节、V8 堆、GPU 分配量、各显卡上的显存占用存在重叠，请分别比较。`metrics.fps` 按两次检查间的实际经过时间计算每秒完成帧数。暂停和录制会影响该值及 `report.intervalMs`。窗口呈现调用次数只能说明提交次数，实际送显时间需独立呈现反馈。性能基线另开一轮，关闭录制。
- 暂停时，`check.expect` 支持 `frame`、`audible`（从启动起累计，须已录到至少一个采样帧且未截断）、`screenSha256`、`maxPrivateBytes`、`maxGpuAllocatedBytes` 和 `maxIntervalP95Ms`。缺少数据则检查失败。查看 `checks.jsonl` 和失败时自动保存的截图。只在固定环境中比对 PNG 精确哈希。`commands.jsonl` 和 `checks.jsonl` 共享前 10,000 条命令的记录范围，自动检查也计入。长时间运行时请另行保留每条响应。可从 `host.log` 查场景错误，从 `report.json` 查最终状态。
- 构建引擎后，使用 `webgpu/verify.mjs --overlay-only` 生成的 400 × 240 的 skin 夹具。执行 `node runtime-sdk/desktop/verify-control.mjs --host <player> --scene <skin> --backend dx12 --out <new-dir>`，核对事件路由、组合输入、录像、失败留图和退出。

## 打包给玩家

`package.mjs` 把准备好的场景和构建好的宿主放进一个新文件夹，玩家可以直接运行，Steam 的 depot 也可以原样上传：

```sh
node runtime-sdk/desktop/prepare.mjs --esbuild ./work/desktop-bundler/node_modules/esbuild --project <准备好的工程> \
  --out ./work/kite-scene --id com.example.kite --title Kite --icon ./art/kite-icon.png
node runtime-sdk/desktop/notices.mjs --out ./work/kite-notices.txt
node runtime-sdk/desktop/package.mjs --scene ./work/kite-scene --host <target 目录>/release/egret-desktop \
  --out ./work/Kite --name Kite --notices ./work/kite-notices.txt
```

- 宿主以游戏的文件名放入：Windows 上是 `Kite.exe`，Linux 上是 `Kite`，旁边都是 `scene/`。macOS 上是 `Kite.app` 应用包，它的 `Info.plist` 写有标识、名称和版本，场景在 `Contents/Resources/scene`。平台从可执行文件的开头字节读出；包里放的是哪个系统的宿主，打出的就是哪个系统的包。
- 标识决定存档目录（`%APPDATA%\Egret\<标识>\saves`、`~/Library/Application Support/Egret/<标识>/saves` 或 `$XDG_DATA_HOME/Egret/<标识>/saves`），两个游戏不会共用存档；名称用作窗口标题和启动失败对话框的标题。准备场景时没有给出这两项，就退回到场景目录名和 `Egret`。
- `--icon` 给游戏图标：至少 64 像素宽的正方形 PNG，任何标准格式都可以，场景把它存为 `desktop-icon.png`，最宽 1024 像素。`package.mjs` 把它作为第 1 组图标写进 Windows 可执行文件，含 16、20、24、32、40、48、64 和 256 像素各一张，放在它在最后一段之后新加的资源段里，所以链接器写下的字节一个都不移动，宿主原有的其他资源也都保留。macOS 上它是应用包里的 `AppIcon.icns`，由 `CFBundleIconFile` 指明，条目与 iconutil 写出的一致；其中 16 和 32 像素两张是游程压缩的 ARGB 通道，因为 iconutil 会把 `icp4`、`icp5` 条目里的 PNG 数据读成杂色。窗口在 Windows 上按显示缩放取可执行文件里标题栏和任务栏尺寸的图标，在 X11 下用场景里的 PNG；macOS 和 Wayland 不从窗口取图标。没有图标的包沿用系统默认图标。
- Windows 可执行文件改为 windows 子系统的程序，游戏旁边不再弹出控制台窗口。启动失败用对话框说明；脚本、CI 等传入标准输出和标准错误的父进程照样收得到。`--console` 保留控制台。打包会写入可执行文件的校验和；宿主若已签名就拒绝打包，因为改动会破坏签名，应在打包后给包里的可执行文件签名。这些步骤用 JavaScript 直接改文件，不需要 Windows 工具。游戏运行中显卡驱动停止响应或被更换时，播放器不会重建贴图和管线，而是写明原因后结束。
- `--dxc-dir` 和 `--angle-dir` 把 DXC（`dxcompiler.dll`，有 `dxil.dll` 时一并带上）和 ANGLE（`libEGL.dll` 与 `libGLESv2.dll`）放进 Windows 包，每个组件来自自己的目录，目录里要有它的许可文件。这些文件的文本以组件名为标题写进包的许可声明。没有许可文件的组件会被拒绝，也只有 Windows 包接受组件。
- `notices.mjs` 从 `cargo metadata` 读出宿主为某个目标（`--target`，默认本机）链接的每个包，列出它的许可证表达式和许可文件，几个包共用的文本只印一次。没带许可文件的包，若可选 Apache-2.0，附上本仓库的 Apache-2.0 文本；若可选 MIT，附上 MIT 文本并写明其作者。v8 包没有带它自己、V8 以及静态库里各组成项目（如 ICU、Abseil、libc++）的许可文本。仓库把这些文本保存在 [`third-party/rusty-v8-158.1.0.NOTICES`](../../third-party/rusty-v8-158.1.0.NOTICES)：共 23 段，每段照原样抄录，前面写着它的来源地址，每个地址都锁定在 rusty_v8 158.1.0 构建所用的提交上。这些文本只适用于这个版本的 v8 包；换了版本或缺少这个文件，声明会以 `Status: incomplete` 开头，并写明缺了什么。`--check-v8-library <压缩包>` 用 `llvm-nm` 或 `nm` 读取 V8 静态库的符号，库里若有许可声明没有列出的项目就报错；CI 检查 Windows 和 Linux 的静态库，macOS 的已在开发用 Mac 上检查过。见[记录](../../verification/devices/desktop-host-v8-notices-20261221.json)。
- 包里所有的许可声明都在一个文件 `licenses/egret-desktop-third-party.txt` 中：先是宿主的许可声明，然后是每个 Windows 组件及其许可文件的文本。文本保持原来的各行，只统一换行符、去掉字节顺序标记；UTF-16 编码的许可文件按 UTF-16 读取。
- `egret-package.json` 记录平台、标识、名称、版本，宿主、打包后的可执行文件（Windows 上连同其子系统）和每个组件的大小与 SHA-256 以及组件许可文件的名称，图标的尺寸、摘要和写入位置，场景文件的摘要，以及许可声明的状态。

Wing 在桌面工作台的发布弹窗（PC 版，本机构建）和命令行里生成同样的包：

```sh
egret-wing mobile build pc <游戏目录> --format folder --out <新文件夹>
```

Wing 先冻结工程，生成与原生手机目标相同的可移植工程。然后用上架信息里的应用标识和名称准备场景，取用与套件源码相符的预构建宿主（见[预构建宿主](#预构建宿主)），没有时用配套 RSDK 里的源码通过 Cargo 构建宿主，构建目录是 `<Wing 目录>/cache/desktop-host` 或 `CARGO_TARGET_DIR`。最后为本机构建的宿主汇总许可声明，以上架信息的英文名打包。`EGRET_DESKTOP_HOST` 可指定已构建的宿主，其许可声明以 `egret-desktop-third-party.txt` 放在它旁边；`EGRET_DESKTOP_DXC_DIR` 和 `EGRET_DESKTOP_ANGLE_DIR` 指定 Windows 组件。第一次 Cargo 构建要下载依赖包和 V8 静态库，需要几分钟。游戏手绘的图标若是打包能接受的 PNG，就成为包的图标；用不了时 `wing-build.json` 的 `iconSkipped` 写明原因，没有手绘图标的游戏沿用系统默认图标。和原生手机目标一样，使用 EGS 联机服务的工程会被拒绝，因为 Wing 的原生启动还没有 EGS 传输。

在开发用 Mac 上，Wing 把 `kitewake` 和 `tidelight` 打成了应用包。打包后的 `kitewake` 与直接给宿主场景时画出同一帧；它第一次启动的首帧用了 1.3 秒，之后是 0.33 秒，这是 Metal 在为新的可执行文件建缓存。[桌面 Runtime SDK 工作流](../../.github/workflows/desktop-runtime.yml)在 Windows 和 Linux 上通过 Wing 打包 `tidelight`，并运行包里的可执行文件。见[记录](../../verification/devices/desktop-host-package-macos-20261221.json)。

2026-12-21 在开发用 Mac 上，Wing 用本次改动的宿主把 `tidelight` 连同它 512 像素的图标打了包。plutil 认可 `Info.plist`，iconutil 读出了 `AppIcon.icns` 的每个条目，其中 16 和 32 像素的 ARGB 条目与 iconutil 为同样两张图写出的 782 和 3,115 字节逐字节相同；包里的可执行文件在 Metal 上离屏运行了 60 帧。Wing 的十二个模板图标（192 到 512 像素，九个带透明通道、三个不带）都能读取并通过检查。资源段在合成的 32 位和 64 位可执行文件上做了检查，Xcode 的 `llvm-objdump` 也读出了它的文件头、段表和资源目录项。CI 在 Windows 上打包 `tidelight`，并把系统外壳给可执行文件的图标与 32 像素的手绘图标比对。X11 下的窗口图标还没有亲眼看过。记录见 [`desktop-host-icon-macos-20261221.json`](../../verification/devices/desktop-host-icon-macos-20261221.json)。
2026-12-21 在 Windows 开发机上，在找不到 Rust 的情况下，Wing 用预构建宿主（见[预构建宿主](#预构建宿主)）打包了 `tidelight` 和 `kitewake`。发布的宿主是控制台程序；打包后的每个可执行文件都是 windows 子系统程序，带 16 到 256 像素的图标。系统外壳给可执行文件的 32 像素图标，以及 150% 显示缩放（144 dpi）下窗口的 24 和 48 像素图标，都与手绘图标逐像素一致。像资源管理器那样启动时，两个游戏旁边都没有控制台或 conhost 进程；父进程重定向标准错误时仍能收到输出；关闭窗口后游戏以退出码 0 结束。在第一帧让游戏窗口显示出来之前，脚本按进程找到的第一个窗口是 winit 为处理事件而保留的无标题透明窗口，所以脚本要找游戏窗口时应按标题查找。包里 `licenses/` 下唯一的许可声明文件与发布版的声明逐字节相同；加上 DXC 1.10.2611 时，后面接着 DXC 一节和它的三份许可文本，游戏从可执行文件旁边取用 `dxcompiler.dll`。不带许可文件给出的 ANGLE 在写出任何文件之前就被拒绝。带 ANGLE 及其许可文本的包、由人亲眼查看标题栏、任务栏和资源管理器，以及其他显示缩放，还没有做。记录见 [`desktop-host-package-windows-20261221.json`](../../verification/devices/desktop-host-package-windows-20261221.json) 和 [`desktop-host-icon-windows-20261221.json`](../../verification/devices/desktop-host-icon-windows-20261221.json)。


## Steam 构建

`steam.mjs` 把一个游戏的各平台包暂存为一次 Steam 构建：新建一个文件夹，按 Steamworks SDK 的 ContentBuilder 布局，里面有 steamcmd 运行的应用构建脚本。

```sh
node runtime-sdk/desktop/steam.mjs --app <App ID> --depot <Windows depot ID>=./work/Kite-windows \
  --depot <macOS depot ID>=./work/Kite-macos --depot <Linux depot ID>=./work/Kite-linux --out ./work/kite-steam
steamcmd +login <账号> +run_app_build "$PWD/work/kite-steam/scripts/app_build_<App ID>.vdf" +quit
```

- 每个 `--depot` 给出 Steamworks 里的 depot ID 和 `package.mjs` 打出的包，也可以给 Wing 写出的文件夹，脚本按其中的 `wing-build.json` 找到包。一次构建每个系统最多一个包，而且必须是同一个游戏的同一版本。`content/<depot>/` 放每个包的副本，`scripts/app_build_<app>.vdf` 把每个 depot 的文件夹映射到安装目录的根目录，`output/` 放 steamcmd 的日志、清单和缓存。脚本里的路径分隔符取暂存时所在的系统，Windows 上是 `\`，与 SDK 的示例一致。
- 包必须自打包以来没有改动（打包后给可执行文件加的签名除外：Windows 上是证书表，macOS 应用包里是 `_CodeSignature`），带有完整的许可声明，并且有标识（它决定存档目录），否则拒绝。符号链接等特殊文件会被拒绝；`.DS_Store` 之类文件管理器留下的文件不复制。
- `--preview` 生成只让 steamcmd 列出文件、不上传的构建。`--branch <名称>` 让构建在一个 beta 分支上线；Steamworks 只允许在它自己的页面上把构建设到默认分支，所以 `default` 和 `public` 会被拒绝。`--desc` 替换构建说明，默认是名称、版本和各系统。
- `steam-build.json` 为每个 depot 记录系统、处理器架构、启动选项、文件数、字节数和内容摘要，以及 Steamworks 需要知道的信息：Windows 可执行文件导入的库（需要 Visual C++ 运行库时会列出），Linux 可执行文件需要的最高 glibc 版本和各个库，以及 macOS 应用包是否签过名。命令会把这些作为提示打印出来，连同下面的设置。
- 在 Steamworks 里，给每个 depot 选好操作系统，并把它加进出售或赠送这个游戏的 Package；不在任何 Package 里的 macOS 或 Linux depot 不会被安装。启动选项：Windows 填 `Kite.exe`；macOS 填 `Kite.app`，Steam 推荐用应用包；Linux 填 `Kite`。Windows 可执行文件导入 Visual C++ 运行库时，要在应用设置里选上 Visual C++ 2015-2022 可再发行组件。macOS 宿主只为 Apple 芯片构建，要在商店页的 macOS 配置要求里写明。
- Steam 自动云不需要在游戏里写代码就能同步存档：根目录 `WinAppDataRoaming`，子目录 `Egret/<标识>/saves`，模式 `*`，递归，系统 `[Cross-Platform]`；再加两条根目录覆盖，macOS 上改为 `MacAppSupport`，Linux 上改为 `LinuxXdgDataHome`。存档库在这个目录下放着锁文件、日志和每个键一个的子目录，所以必须勾选递归。存档属于系统用户，不属于 Steam 账号：在同一个系统用户下玩的两个 Steam 账号共用存档。
- `--upload --login <账号>` 在暂存后运行 steamcmd。密码和 Steam Guard 验证码由 steamcmd 在终端里询问，脚本从不接收密码；建议用只有“编辑应用元数据”和“发布应用更改”权限的构建账号。steamcmd 把构建错误写进 `output/` 里的日志，不显示在控制台上。macOS 和 Linux 的 depot 要在 macOS 或 Linux 上暂存和上传，因为在 Windows 上复制会丢失可执行权限。

2026-12-21 在开发用 Mac 上，用占位 ID 暂存了 Wing 为 `tidelight` 写出的文件夹：119 个文件、84.1 MB，跳过了 `.DS_Store`，保留了可执行权限，复制出的游戏在 Metal 上离屏运行了 60 帧。它的可执行文件只有链接器加的临时签名（ad hoc），所以应用包记为未签名。CI 在 Windows 和 Linux 上暂存它打出的包，并打印导入的库和 glibc 版本。目前还没有 App ID，steamcmd 也还没有运行过。记录见 [`desktop-host-steam-build-macos-20261221.json`](../../verification/devices/desktop-host-steam-build-macos-20261221.json)。
2026-12-21 在 Windows 开发机上，用占位 ID 1000 和 1001 暂存了 Wing 用预构建宿主为 `tidelight` 写出的文件夹：117 个文件、66.8 MB，与包逐个文件相同，复制出的游戏在 D3D12 上离屏运行了 120 帧。`steam-build.json` 写明了可执行文件导入的 VC++ 运行库，并给出 Auto-Cloud 设置。`--preview` 和 `--branch beta` 也都暂存成功；`--branch default`、带分支的 `--preview`，以及打包后改过一个场景文件的包，都在写出任何文件之前被拒绝。没有上传任何内容，也没有安装或运行 steamcmd。记录见 [`desktop-host-steam-build-windows-20261221.json`](../../verification/devices/desktop-host-steam-build-windows-20261221.json)。


## 预构建宿主

[白鹭桌面播放器 0.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.3.0) 增加可选的 [World3D WebGPU 渲染路径](../../knowledge-base/Cns/docs/world3d-pc-webgpu.md)和[播放器控制命令](#控制开发版播放器)，支持逐帧调试、录像和核对输入。窗口模式下用 `keyFocused` 发送按键，播放器失焦时会丢弃排队中的按下请求。无头回放继续用 `key`。

用引擎 7.7.0 打包 PC 游戏前，请先在[发行列表](https://github.com/cnedwin/Egret_rebuild/releases)核对目标平台的下载。Wing 和完整套件需配套 7.7.0 Studio，宿主源码须与 `desktop-host-v0.3.0` 一致。该标签下的 Wing 仍内置 7.6.0 Studio。请在套件根目录运行 `node runtime-sdk/desktop/release.mjs source`，将版本和摘要与 `desktop-host.json` 核对。

[白鹭桌面播放器 0.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.1) 的源码摘要包含编入程序的 `fixed-step.js`。固定步长回放时，这个脚本让 `Date` 和 `Math.random()` 的结果可复现。只改这个脚本，Wing 也会拒绝复用基于旧脚本构建的预构建宿主。

[桌面宿主 0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0) 能运行用 `createSkinUi` 做界面的 Wing 游戏。游戏写明后就占满窗口，并跟着窗口改变大小。游戏能收到整只鼠标的操作，玩家可以用系统的输入法输入中文、日文和韩文，也能复制和粘贴。声音的音高、速度和左右在播放中可以改，大段文字不再消失。

用引擎 7.6.0 打包 PC 游戏时，请让 Wing 和完整套件使用配套的 7.6.0 Studio，并核对宿主源码与 `desktop-host-v0.2.1` 一致。这个标签用于核对宿主，其中的 Wing 仍内置 7.5.0，直接把该目录用作 7.6.0 的套件会导致版本检查失败。在根目录运行 `node runtime-sdk/desktop/release.mjs source`，将版本和摘要与 `desktop-host.json` 核对。若源码摘要与[桌面宿主 0.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.1.1) 匹配，请继续使用旧版。这些版本均为未签名原型。

玩家的包需要为其系统构建的宿主，而构建宿主需要 Rust，第一次还要几分钟。[`desktop-host-release.yml`](../../.github/workflows/desktop-host-release.yml) 为 Windows x64、Linux x64 和 Apple 芯片的 macOS 构建宿主。遇到标签 `desktop-host-v<版本>`（版本即宿主 `Cargo.toml` 里的版本）时，它把这些宿主发布到该标签的 GitHub 发布页：

- `egret-desktop-<目标>`（Windows 上带 `.exe`）和 `egret-desktop-third-party-<目标>.txt`，即宿主和它完整的许可声明；
- `desktop-host.json`，写明版本、提交、构建宿主所用源码的摘要以及每个文件的大小和 SHA-256；还有 `SHA256SUMS`。

`release.mjs source` 打印版本和源码摘要，摘要按路径和 SHA-256 计算 `runtime-sdk/desktop/host` 与 `runtime-sdk/native` 的 Cargo 文件、源码和头文件，以及 `runtime-sdk/desktop/fixed-step.js`。`release.mjs stage` 把构建好的宿主和许可声明按发布时的文件名放好，系统或处理器不符的宿主以及不完整的许可声明会被拒绝。`release.mjs merge` 把各目标合成 `desktop-host.json` 和 `SHA256SUMS`，版本不同或源码不同的目标会被拒绝。修改这个工作流的拉取请求只构建宿主、不发布；桌面 Runtime SDK 工作流也用同样的方式暂存它构建的宿主。Linux 宿主在托管运行器里最旧的 Ubuntu 22.04 上构建，这样对玩家系统 glibc 的要求最低。

没有指定宿主时，Wing 的 PC 构建会从套件宿主版本对应的发布页取本系统的宿主，但只在发布记录里的源码摘要与套件自己的源码一致时才取，这样宿主永远不会去运行由其他源码准备的场景。Wing 按 `desktop-host.json` 记录的、以及 GitHub 给出的 SHA-256 逐个核对文件，并把宿主保存在 `<Wing 目录>/desktop-hosts/<版本>/<目标>/`，之后同一版本套件上的构建不联网也能找到它；各版本并存。离线（`EGRET_WING_ENGINE_OFFLINE=1`）、没有对应的发布，或套件早于预构建宿主时，Wing 照旧用 Cargo 构建宿主，`wing-build.json` 的 `hostReleaseSkipped` 写明原因。用了发布宿主的构建，在 `hostRelease` 里记录其版本、目标、标签、源码摘要和提交。`EGRET_WING_ENGINE_RELEASES` 可指定其他发布地址，与引擎相同。

2026-12-21 在开发用 Mac 上，把本分支的宿主作为 0.1.0 版暂存并合成发布文件，在 127.0.0.1 上按 GitHub 接口列出发布的格式提供。Wing 在 PATH 里没有 Cargo、使用全新 Wing 目录的情况下，第一次发出 4 个请求、用下载的宿主打包了 `tidelight`，第二次用已保存的宿主打包，没有发出请求；打出的游戏在 Metal 上离屏运行了 60 帧。随后，在 PR 上的三项构建都通过后，0.1.0 版从提交 080927fa7 发布为预发布版；为标签重新构建时，Linux 和 macOS 宿主与 PR 上构建出的逐字节相同，Windows 可执行文件则不同。发布的 Windows 宿主导入 VC++ 运行库（`VCRUNTIME140.dll` 和 `VCRUNTIME140_1.dll`），所以它的 Steam depot 需要 VC++ 可再发行组件；Linux 宿主需要 glibc 2.35 或更新版本。之后在开发用 Mac 上，Wing 在 PATH 里没有 Cargo 的情况下从 GitHub 取得 macOS 宿主并按发布记录的摘要核对，第二次离线时用已保存的宿主再次打包 `tidelight`，打出的游戏在 Metal 上离屏运行了 60 帧。记录见 [`desktop-host-release-macos-20261221.json`](../../verification/devices/desktop-host-release-macos-20261221.json) 和 [`desktop-host-v0.1.0-20261221.json`](../../verification/releases/desktop-host-v0.1.0-20261221.json)。
2026-12-21 在 Windows 开发机上，在没有设置 `EGRET_DESKTOP_HOST`、PATH 和 Wing 也会查找的用户目录里都没有 Cargo 和 rustc 的情况下，Wing 从 GitHub 把 `desktop-host-v0.1.0` 的 windows-x64 宿主取到一个新的 Wing 目录。保存的每个文件，大小和 SHA-256 都与 `desktop-host.json` 的记录和 GitHub 给出的资源摘要一致，`wing-build.json` 在 `hostRelease` 里记下了这个发布。接着打包 `kitewake`、再离线打包 `tidelight` 时都用了已保存的宿主，离线打出的可执行文件与第一次逐字节相同。打包后的 `tidelight` 在 D3D12、Vulkan 和经 ANGLE 的 GL 上离屏运行，`kitewake` 在 D3D12 和 Vulkan 上离屏运行，两者也都在 D3D12 的窗口中运行，都没有失败。在这份检出上，`release.mjs source` 算出的摘要与 Mac 和发布版的相同：`13c308b7…`，共 107 个文件。记录见 [`desktop-host-prebuilt-windows-20261221.json`](../../verification/devices/desktop-host-prebuilt-windows-20261221.json) 和 [`desktop-host-source-digest-windows-20261221.json`](../../verification/devices/desktop-host-source-digest-windows-20261221.json)。


## PC 后期链

后期链默认开启。开启时游戏画到 16 位浮点的舞台（`Rgba16Float`）上，而不是 8 位 sRGB 舞台。混合仍在线性光空间进行，所以一帧与 8 位舞台的结果只差舍入；例外是叠加绘制重叠的地方：那里的光可以超过 1 而不被截断，超出的部分进入光晕。每帧画完后，宿主：

1. 把舞台平均缩小，直到一个纹素覆盖 `footprint` 个逻辑像素，使文字这类细笔画达不到阈值；
2. 按最大通道保留软阈值以上的部分。阈值按 `surround` 向四倍范围内的平均亮度抬高，所以大片浅色区域只在边缘发光，小光源则整个发光；
3. 用 13 点滤波把结果模糊过 `levels` 层逐级减半的金字塔，再逐级向上重建，每层按 `scatter` 混入更小的一层；
4. 以滤色方式把光晕叠到舞台上：没有光晕的地方保持游戏原本画的颜色，白色仍是白色，光晕也不会截断；
5. 在显示值上调色（对比度、饱和度、高光偏暖暗部偏冷），沿画面自身的椭圆压暗四角，按需加胶片颗粒，再加一个码值的固定抖动，最后写成 8 位 sRGB 图像；窗口呈现的和 `--screenshot` 读取的都是这张图。

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `threshold`、`knee` | 0.35、0.2 | 平均后的纹素开始发光时最大通道的线性值，以及阈值下方软拐点的宽度。 |
| `surround` | 1 | 阈值向周围亮度抬高的程度；0 表示阈值固定。 |
| `footprint` | 4 | 取阈值之前一个纹素平均的逻辑像素数。 |
| `bloom`、`scatter`、`levels` | 1.2、0.55、3 | 光晕强度、每个更宽的层混入的比例，以及阈值层以下的层数。 |
| `exposure`、`contrast`、`saturation` | 1、1.06、1.08 | 用于调色前和调色中。 |
| `warmth`、`vignette`、`grain` | 0.6、0.3、0 | 高光偏暖暗部偏冷、四角压暗，以及每帧变化的胶片颗粒。 |

场景可以在 `desktop-scene.json` 里设置自己的效果，例如 `"post": {"bloom": 1.5, "vignette": 0.2}`，或用 `"post": false` 关闭后期链；`prepare.mjs --post off` 会写入这一项，工程的 `release.json` 里有 `"pc": {"post": false}` 时，Wing 就这样调用。`--post-look '{"bloom":0.8}'` 只对本次运行设置字段，`--post off` 关闭后期链。未知字段和超出范围的值都会被拒绝。运行报告的 `post` 给出所用的效果、金字塔各层的尺寸和字节数，或者后期链关闭的原因；不能渲染、混合和过滤 `Rgba16Float` 的适配器按原来的方式绘制，并报告 `"reason":"unsupported"`。后期链对整帧调色，界面也包括在内，因为帧数据包不区分界面绘制。

在开发用 Mac 上以 `--scale 2` 运行（加入超采样之前，舞台即输出）：

| 画面 | 舞台 | 平均通道变化 | 平均亮度，关 → 开 | 后期链字节数 |
| --- | --- | --- | --- | --- |
| 《雾港借火人》标题画面，第 40 帧 | 1920×1080 | 9.68 | 91.3 → 96.8 | 14,160,960 |
| 《雾港借火人》战斗，第 61 帧 | 1920×1080 | 6.37 | 75.4 → 72.3 | 14,160,960 |
| 《潮光显影》第一关，第 200 帧 | 900×1600 | 9.31 | 103.0 → 107.5 | 9,833,200 |

关闭后期链时舞台保持 8 位 sRGB：两个游戏的画面与改动前的截图逐字节相同，4,762 个像素用例探针仍全部通过。开启时，相同输入运行两次得到逐字节相同的画面。GPU 等待时间的中位数，《雾港借火人》战斗从 1.01 毫秒变为 1.05 毫秒，《潮光显影》从 0.58 毫秒变为 0.93 毫秒；1920×1080 的窗口开启后期链时，帧间隔 p50 / p99 为 16.67 / 18.48 毫秒。半浮点舞台本身每像素占 8 字节，而不是 4 字节。

默认值是在这两个游戏上选定的。用固定阈值、再按 0.75 混入五个更宽的层时，《潮光显影》浅色的月亮把夜空染成淡紫，平均亮度从 103.0 升到 122.3。改为阈值随周围亮度抬高、只保留三层之后，夜空保持深蓝，只在月亮边缘有一圈细光；《雾港借火人》的提灯和玩家灯光仍有光晕，界面文字没有。记录见 [`desktop-host-post-macos-20261220.json`](../../verification/devices/desktop-host-post-macos-20261220.json)。

在下文测量所用的 Windows 笔记本上（RTX 5090 Laptop GPU），像素用例在 D3D12、Vulkan 和经 ANGLE 的 GL 上全部通过，每个后端都能渲染半浮点舞台；开启后期链运行两次，画面逐字节相同，三个后端之间相差不超过 1 级。后期链使《潮光显影》的画面平均变化 9.36 级，《雾港借火人》战斗画面 6.37 级、标题画面 9.19 级；GPU 等待时间的中位数增加约 0.07 到 0.1 毫秒；1440×810 的窗口帧间隔 p50 / p99 为 D3D12 16.65 / 17.38 毫秒、Vulkan 16.64 / 17.61 毫秒、GL 16.66 / 18.15 毫秒。使用 `--post off` 时，画面与上一版逐字节相同。记录见 [`desktop-host-post-windows-20261220.json`](../../verification/devices/desktop-host-post-windows-20261220.json)。其他 GPU，以及每个 Wing 模板自己的效果仍待检查。

## 超采样与文字密度

浏览器版按屏幕分辨率绘制，不做抗锯齿：游戏不设 `smoothing` 时，Graphics 的边缘保持阶梯状；按非整数比例绘制的精灵，像素宽窄不一。桌面宿主改用超采样。除非 GPU 跟不上，舞台在每个方向上都是输出像素的两倍，每次绘制都按这个尺寸光栅化，每帧再在线性光空间里平均缩小。开启后期链时，合成步骤在每个输出像素的中心读一次舞台，这一次双线性采样正好是周围 2×2 个舞台像素的平均；关闭后期链时，由一个缩小步骤把同样的平均写进 8 位图像。边缘、细线、缩放后的精灵和文字都由此得到抗锯齿，2D 渲染器的着色器一个也没改。

游戏文字按这个舞台光栅化。原生图集标签和 Play 文字使用游戏启动前确定的一个密度：不超采样时为每逻辑像素两个光栅像素，与其他原生平台相同；超采样时取启动时舞台的密度，按四分之一取整，并限定在 2 到 3 之间。标签图集的字节预算按密度的平方放大，所以能容纳的标签数与密度 2 时相同；一段文字的高度上限从 256 光栅像素提高到 512。窗口和 GPU 先于游戏脚本启动，所以密度跟随显示器：在两倍密度的显示器上，窗口以密度 3 开始。窗口之后再变大时沿用开始时的密度；界面组件的段落仍使用其样式给出的密度。

`desktop-scene.json` 里的 `"supersample"` 可以是 `"auto"`（默认）、`1` 或 `2`；`--supersample` 只对本次运行设置它。自动超采样从 2 开始。在窗口中，它先放过 60 帧，跳过启动时的上传和第一次改变窗口大小，再采样 90 帧。如果帧间隔的中位数超过场景帧率或显示器刷新率所允许间隔的 1.2 倍，而脚本和命令录制所花的时间不到该间隔的一半，说明拖慢帧的是 GPU 或呈现：宿主在本次运行余下的时间里退回 1，并在下一帧之前重建舞台；文字沿用开始时的密度。被脚本拖慢的帧保留原来的舞台，因为缩小舞台帮不了它们。离屏运行保持开始时的倍数，所以相同输入仍然得到相同画面。舞台会超过设备最大纹理，或总像素数会超过 7680×4800 时，退回 1，所以占满 5K 或更大显示器的窗口不做超采样。运行报告给出 `supersampleMode`、`supersample`、`output`、`textDensity` 和 `stageBytes`（舞台与缩小图像的字节数），在窗口中退回后还给出 `supersampleFallback`；后期链另行报告自己的字节数。在桌面宿主里，共用的帧解码器每帧最多接纳 1 GiB 的渲染目标，而不是手机平台的 64 MiB，因为超采样的舞台及其效果平面都大了四倍；渲染器仍只分配一帧实际用到的平面。按原来的上限，《雾港借火人》在 `--scale 3` 下 5760×3240 的舞台会被拒绝。

另有两个报告字段用于排查画面问题。在窗口中，`stalls` 列出前 16 个比上一帧晚开始 100 毫秒以上的帧，并给出上一帧在脚本、录制、等待窗口图像、提交和呈现上各花了多少毫秒，两帧之间相隔多久，以及其中用在脚本任务上的时间。离屏运行也列出这些帧，给出上一帧在脚本、解码、后期链、提交和等待 GPU 上各花了多少毫秒，以及间隔中用在定时器和资源回调（`pumpMs`）和输入处理（`inputMs`）上的时间。离屏运行时，`inputDigest` 和 `inputBytes` 按顺序对渲染器收到的每次页上传、页释放和帧数据包做摘要。同一构建的两次运行摘要相同，说明输入相同；如果画面仍然不同，就是 GPU 把相同的输入画得不同。摘要在不同构建之间会变。自动超采样和这两个字段在 Mac 上的检查记录见 [`desktop-host-auto-supersample-macos-20261221.json`](../../verification/devices/desktop-host-auto-supersample-macos-20261221.json)。

在开发用 Mac 上，超采样从 1 改为 2：

| 画面 | 输出 | 超采样 2 的舞台 | GPU 等待 p50（毫秒） | 舞台与后期链字节数 |
| --- | --- | --- | --- | --- |
| 《雾港借火人》战斗，第 61 帧，`--scale 2` | 1920×1080 | 3840×2160 | 1.21 → 1.78 | 30.7 → 97.1 MB |
| 同一帧，关闭后期链 | 1920×1080 | 3840×2160 | 0.64 → 1.71 | 8.3 → 41.5 MB |
| 《潮光显影》第一关，第 200 帧，`--scale 2` | 900×1600 | 1800×3200 | 0.92 → 1.91 | 21.4 → 67.4 MB |
| 《雾港借火人》战斗，第 61 帧，`--scale 3` | 2880×1620 | 5760×3240 | 1.21 → 3.70 | 68.6 → 217.9 MB |

每个 GPU 等待时间都是一次离屏运行的中位数；重复运行之间相差零点几毫秒。

使用 `--supersample 1` 时，两个游戏在 `--scale 2` 下开关后期链的画面都与改动前的截图逐字节相同，4,762 个像素用例探针仍全部通过。超采样时，相同输入运行两次，开关后期链都得到逐字节相同的画面，点击也落在相同的目标上。包含标签图集在内的纹理页，《雾港借火人》从 27.4 MB 增至 27.8 MB，《潮光显影》从 7.1 MB 增至 9.1 MB。在 Mac 两倍密度的显示器上，1920×1080 的窗口绘制 3840×2160 的舞台，文字密度为 3，帧间隔 p50 / p99 为 16.67 / 18.65 毫秒；不超采样时为 16.66 / 18.55 毫秒。

在 `--scale 2` 下，文字本来就与输出一比一，所以变化体现在边缘、细线和缩放后的精灵上：《雾港借火人》按非整数比例、用最近邻采样绘制的像素风灯柱，不再有宽窄不一的台阶。在 `--scale 3`（相当于 4K 显示器的密度）下，《雾港借火人》的界面文字原来从密度 2 放大 1.5 倍成了方块，《潮光显影》的文字原来发虚；改为密度 3 后两者都很清晰。记录见 [`desktop-host-text-aa-macos-20261220.json`](../../verification/devices/desktop-host-text-aa-macos-20261220.json)。在有两块 GPU 的机器上，`--power low` 选用集成显卡。

Windows 开发机配有 Intel Core Ultra 9 275HX、NVIDIA GeForce RTX 5090 Laptop GPU 和处理器自带的 Intel 显卡，显示缩放为 150%。在这台机器上，RTX 上的 D3D12、Vulkan 和 GL 都通过了全部 4,762 个探针，用 `--power low` 选中的 Intel 显卡上的 D3D12 也全部通过。使用 `--supersample 1` 时，后期链记录中的 12 帧（两个游戏、开关后期链、三个后端）与该记录逐字节相同；在 RTX 上，每个后端超采样运行两次的画面都逐字节相同。在 `--scale 2`、开启后期链时：

| GPU 等待 p50（毫秒），超采样 1 → 2 | D3D12 | Vulkan | GL | Intel 显卡上的 D3D12 |
| --- | --- | --- | --- | --- |
| 《潮光显影》第 200 帧，900×1600 | 0.43 → 0.94 | 0.38 → 0.59 | 0.44 → 0.49 | 6.92 → 17.32 |
| 《雾港借火人》第 61 帧，1920×1080 | 0.33 → 0.66 | 0.31 → 0.71 | 0.17 → 0.43 | 6.28 → 13.69 |

在 Intel 显卡上，一个超采样的帧所花的时间超出了 60 Hz 显示器所允许的间隔；在 `--scale 3` 下，《雾港借火人》的 GPU 等待为 17.03 毫秒。这就是超采样改为自动的原因。1440×810 的窗口绘制 2880×1620 的舞台，文字密度为 3，帧间隔 p50 / p99 在 D3D12 上为 16.63 / 19.60 毫秒，Vulkan 上为 16.64 / 17.43 毫秒，GL 上为 16.64 / 38.20 毫秒，Intel 显卡上为 16.66 / 20.44 毫秒。还有两项发现没有结论。在 Intel 显卡上，《潮光显影》第 200 帧每次运行都不同：画面下半部分约有 10 到 110 个像素相差一级，超采样开关、关闭后期链以及改用 Vulkan 时都是如此；而同一显卡上的《雾港借火人》和 RTX 上的所有运行都保持一致。另外，九次开启超采样的 GL 窗口运行中有两次，运行中途有一帧用了 1.9 秒或 3.3 秒，之后又跑了六次没有再现。记录见 [`desktop-host-text-aa-windows-20261220.json`](../../verification/devices/desktop-host-text-aa-windows-20261220.json)。

下一轮在 b72dbd24a 上查清了这两项。《潮光显影》第 200 帧在两块显卡上各跑四次，输入摘要都是 `0cfb08fd750996f9`（46,804,344 字节），说明渲染器每次收到的上传和数据包都相同；Intel 显卡仍画出两到三种画面，相差 1 到 26 个像素、每个差一级，位置每次不同，RTX 只画出一种。差异来自 Intel 显卡或其驱动。八次 GL 窗口运行没有超过 100 毫秒的帧，卡顿记录为空。没有一个窗口退回超采样：Intel 显卡在 `--scale 2` 下绘制《雾港借火人》4352×2448 的舞台，帧间隔 p50 / p99 仍为 16.6 / 19.1 毫秒；它仅有的卡顿是启动后的头一次呈现，每次 430 到 440 毫秒。这一轮还发现，在窗口里按任何键都会让游戏结束：宿主的键盘样本缺少键盘输入必需的 `key` 字段。现在宿主会传入 DOM 的 key 值，即按键输入的文字，或 `Enter`、`ArrowLeft` 这样的键名。记录见 [`desktop-host-auto-supersample-windows-20261221.json`](../../verification/devices/desktop-host-auto-supersample-windows-20261221.json)。

## 键盘、鼠标和手柄

PC 玩家用键盘和鼠标，桌面场景会把这一点告诉 Wing 会话。会话于是把指针事件报为 `mouse` 而不是 `touch`，Play 的操作提示也一开始就用键盘的说法：`fogharbor-lamplighter` 第一波显示用 WASD 和方向键走位，手机上则显示拖动左半屏。宿主把每个按键按 DOM 的写法（`code`、`key`、`repeat` 和四个修饰键）发给 Play 监听的界面。原生视图和键盘焦点目标先收到按键；自带按键处理的游戏收到它们没有接收的按键，以及所有抬起。窗口失去焦点或被遮挡时，按住的键会被松开；重新获得焦点时 winit 补发的按下会被忽略。在这次修改之前，宿主只把按键交给原生视图，所以没有一个按键能到达 Wing 模板游戏。

Wing 游戏的输入框打开时，键盘直接向它打字，按键不会到达游戏。宿主没有为此提供文字编辑器，光标和选区由输入框画在舞台上。方向键、Home 和 End、按住 Shift 选取、Backspace、Delete、点击和拖动都与网页的文本框相同。

输入框打开期间，系统的输入法是启用的，其他时候关闭。还没上屏的文字显示在输入框里，下面有一条线，候选窗跟着光标。输入法持有文字时，方向键、回车和 Escape 由它使用。Command（macOS）或 Ctrl（其他系统）加 C、X、V、A 复制、剪切、粘贴和全选；Ctrl+Insert、Shift+Insert 和 Shift+Delete 在 Windows 和 Linux 上也有效。粘贴的换行在单行输入框里变成空格。密码框显示圆点，不启用输入法，也不能复制和剪切。

宿主只读写剪贴板里的纯文字，每次最多读 1 MiB。Linux 上用的是 X 服务器的剪贴板：它不保存文字，要用时才向复制的程序索取，所以游戏退出后，从游戏里复制的文字就没有了，除非剪贴板管理器留了一份。在 Wayland 桌面上，能不能与其他程序互相粘贴由桌面环境决定；没有 X 服务器时，只能在游戏内部复制粘贴。

鼠标在舞台上的移动、五个键、滚轮和触控板双指滚动都传给游戏，按键编号与网页相同，光标的形状取画布或页面的 `style.cursor`。画布上没有 `click` 和 `contextmenu` 事件，右键请看 `pointerdown` 的 `button`。滚轮转一格，在 macOS 上滚动 40 像素，在 Linux 上滚动 120 像素，在 Windows 上按系统设置的行数滚动，每行 100/3 像素；触控板滚动系统给出的像素数。按住 Shift 时，只有一个方向的滚轮改为横向滚动。这几个数值是按 Chromium 的做法写的，没有与浏览器逐一对比。

手柄由 gilrs 读取。宿主最多读取八个手柄，按网页 Gamepad API 的标准布局（17 个按钮、四个轴，y 轴向下）交给场景，场景用它们响应 `navigator.getGamepads()`。没有已知映射的手柄以空的 `mapping` 传入，Play 不会使用它。手柄状态改变时宿主才发送；窗口没有焦点时发送静止状态。gilrs 无法打开时，游戏照常运行，只是没有手柄，运行报告会给出原因。

`--key`、`--mouse`、`--wheel`、`--compose`、`--commit` 和 `--pad` 在离屏运行中用脚本发送按键、鼠标、输入法和手柄。运行报告统计发送的按键和被监听者接收的按键（`keys`），鼠标、滚轮和输入法也是这样（`mouse`、`wheel`、`typing`），给出最后的光标形状（`cursor`）、输入框里光标的位置（`textField`）、剪贴板的读写次数（`clipboard`）、窗口的像素数（`window`）、舞台在窗口里的位置（`place`）和场景得知的大小（`viewport`），并给出手柄的读取方式、错误、同时出现的最多手柄数和发送次数（`gamepads`）。

2026-12-21 在开发用 Mac 上：在《雾港借火人》标题画面按住右方向键会开始第一波。按 Enter、按脚本手柄的 A 键、用鼠标点击“出航”也都会开始；提示用按键的说法，按手柄 A 键之后则改为摇杆和十字键的说法。按住 D 键 60 帧和把左摇杆向右推 60 帧，借火人移动得一样，画面逐字节相同。在《潮光显影》中，Enter 和手柄 A 键画出的画面与点击焦点按钮相同。Mac 上的窗口打开 gilrs 没有出错。目前还没有在任何系统上用实体手柄试过。记录见 [`desktop-host-keys-pads-20261221.json`](../../verification/devices/desktop-host-keys-pads-20261221.json)。

2026-12-21 在一台配 RTX 5090 的 Windows 开发机上，真实按键和投递的窗口消息在 D3D12、Vulkan 和经 ANGLE 的 GL 上的《雾港借火人》窗口里效果相同。右方向键或 Enter 开始第一波，提示显示 WASD 和方向键；D、W、A 和方向键能移动借火人，松开就停。点击开始按钮也能开始，提示仍是键盘的说法。按住 A 时窗口失去焦点，借火人停下，焦点回来后也停在原地。离屏按键检查在 D3D12 上通过。当时没有连接手柄。记录见 [`desktop-host-keys-mouse-windows-20261221.json`](../../verification/devices/desktop-host-keys-mouse-windows-20261221.json)。

2026-12-24 在开发用 Mac 上，用两款有皮肤界面的 Wing 游戏离屏核对了 0.2.0 版：悬停和右键、用滚轮滚动列表、在输入框里组字和上屏、复制和粘贴、密码框、改变窗口大小和缩放比例，以及最小化；一款 3D 游戏也随窗口改变了大小。左、右、中三个键和滚轮的事件与无头 Edge 里的同一个页面逐条相同。这些都没有在真实的窗口里试过。Windows 的剪贴板和滚轮设置只对着系统接口的类型核对过，没有运行；Linux 的剪贴板在一个为测试写的小型 X 服务器上读写过文字，没有在真实的桌面上试过。

## 声音

宿主用安卓和鸿蒙播放器共用的混音器出声，它由 `runtime-sdk/native` 以 `desktop` 特性编译：32 个声部，16 位 PCM 片段按区间播放、统一到 48 kHz，带增益、声像、总音量和可选的立体声联动限幅器。声部可以从片段中的指定位置开始，速度可取 0.25 到 4 倍，也可以播放游戏自己算出的片段。共享场景像在手机上一样按区间播放 WAV 音效库，Ogg Vorbis 和 MP3 文件则整首播放。手机把这些文件交给系统的媒体播放器；这里由 lewton 和 nanomp3 解码（两者都是纯 Rust），用 Kaiser 窗 sinc 一次性重采样到 48 kHz，再和音效一起经过混音器和限幅器。两个工作线程负责载入片段，其中一个只解码超过 256 KiB 的 Ogg Vorbis 和 MP3 文件，所以长音乐不会耽误音效。多于两个声道的音频按 ITU-R BS.775 的系数下混为立体声。载入失败的片段此后直接拒绝，不会每帧重读。M4A 和 AAC 不解码。桌面版混音器的单个片段上限是 128 MiB（约十分钟音乐），缓存上限 256 MiB；手机仍是 16 MiB 和 24 MiB。

cpal 在系统默认输出设备上播放混音：设备支持时用 48 kHz 和设备自己的采样格式，否则在回调里换算到设备的采样率，回调不分配内存。多于两个声道的设备，混音写在前两个声道。设备消失后每两秒重新打开一次。窗口被隐藏或最小化时游戏暂停，混音器让各声部停在原处、不出声。Windows 不为最小化的窗口发遮挡事件，所以窗口尺寸变为零时也算隐藏。没有输出设备时游戏照常运行、没有声音，运行报告会说明原因。

运行报告的 `audio` 给出输出方式（`device`、`capture` 或 `none`）、本程序能读的格式，播放、拒绝、载入、命中缓存和失败的片段数，解码耗时（毫秒），以及混音帧数和有声帧数。对设备，报告给出类型、采样率、声道数、采样格式和设备已取走的帧数，但不记设备名，因为设备名可能是人名。离屏运行时，`--audio-out mix.wav` 每帧写出一个帧间隔的混音，片段当场载入而不经工作线程，所以相同的输入得到相同的字节。

2026-12-21 在开发用 Mac 上：《雾港借火人》标题画面的两首 Ogg Vorbis 音乐解码并重采样到 48 kHz 共用 105 毫秒，五秒离屏运行的 240,000 帧全部有声。窗口模式下，默认输出设备以 48 kHz、32 位浮点运行，取走了 154,624 帧，约 3.2 秒的声音。在《潮光显影》中，开始游戏的那次点击播放了 WAV 音效库里的三个音效，`verify.mjs` 现在会检查这一点。记录见 [`desktop-host-audio-20261221.json`](../../verification/devices/desktop-host-audio-20261221.json)。这里的工具听不到声音：设备取走的帧数和混音的电平只是代替收听，三个系统上的实际收听仍待人来做。

2026-12-21 在 Windows 开发机上：宿主的 15 个单元测试通过；`verify.mjs` 在 D3D12、Vulkan 和 GL 上通过，《潮光显影》的混音与 Mac 逐字节相同。《雾港借火人》标题画面离屏播放了 13 个声音，没有拒绝或失败，240,000 帧全部有声；它的混音在两次 Windows 运行中字节相同，但与 Mac 不同。50 段中有 16 段不同，从 Ogg Vorbis 开始播放的那一段起，左声道和最多差 4、右声道和最多差 2：lewton 用系统的单精度 `sin`、`cos` 和 `exp` 计算窗函数和变换表，各系统在最后一两位上舍入不同。WAV 和混音器完全一致，所以没有改动。窗口模式下设备以 48 kHz、两个 32 位浮点声道运行，帧间隔 p50 为 16.65 毫秒、p99 为 17.26 毫秒。那个版本最小化四秒时游戏没有暂停；加上上面的尺寸为零规则后，下一轮复测时最小化期间没有出帧、混音停止（见 [World3D](#world3d)）。记录见 [`desktop-host-audio-windows-20261221.json`](../../verification/devices/desktop-host-audio-windows-20261221.json)。

## World3D

宿主像 iOS 宿主一样绘制可组合的 World3D 数据包（`E3DB`）。共用的 Rust 解码器把数据包和流式几何批次读成同样的常驻网格、实例行和描述，`world3d.rs` 用 wgpu 录制它们：阴影图集、镜面 pass、在水面和薄玻璃读取场景处分开的主 pass、天空，以及含环境光遮蔽、泛光、调色和 FXAA 的 World3D 后期链。`shaders/world.wgsl` 和 `shaders/world_post.wgsl` 逐项移植 Metal 着色器。场景声明的 World3D 能力与 iOS 相同，可组合版本到 20（薄透射）。解码器无法应用的增量帧，用场景恢复出的完整帧代替；命令提交后该帧才算确认，与 iOS 相同。游戏的 HUD 在同一组 pass 里画在世界之上；编码 HUD 和保留图层 HUD 暂不接受。

World3D 在顶点着色器里从存储缓冲读取顶点、实例行和蒙皮调色板。Direct3D 12、Vulkan 和 Metal 支持这一点。GL 兼容档只画 2D：在 Windows 测试机上，ANGLE 的 GL 完全不向 wgpu 提供存储缓冲，所以即使宿主声明 World3D，3D 游戏也无法在那里运行。这类游戏会在启动时停止，报错先说明游戏需要 Direct3D 12 或 Vulkan、更新显卡驱动也许能提供，再列出引擎缺少的能力。在 Windows 上，窗口模式启动失败时，窗口关闭后会弹出对话框显示这段报错，不含脚本堆栈；系统显示语言为中文时说明也用中文。`--no-dialog` 供脚本运行时关掉对话框，`verify.mjs` 会传这个选项。World3D 采样的纹理页保留全部 mip 级（上传时生成），颜色用 sRGB 视图，法线、金属度粗糙度和遮蔽贴图用一份线性副本；两者都计入 1 GiB 的纹理页预算。

在 PC 上，渲染器做得比游戏要求的更多：

- 阴影图集按要求尺寸的两倍绘制，最大 8192；阴影滤波在同样的范围内取 (2k+1)×(2k+1) 个采样，k 为放大倍数。阴影在光源空间里软硬不变、细节翻倍；按要求尺寸时就是 iOS 的 3×3 滤波。
- 镜面图像最多按要求尺寸的四倍绘制，以舞台比它大为限，所以倒影与舞台差不多清晰；镜面里的平铺光源按放大后的尺寸划分。
- 三线性材质采样器在游戏要求较低时使用 16 倍各向异性过滤。
- 舞台与 2D 游戏一样经过超采样和 PC 后期链。

Wing 原生游戏看到的页面环境由 `Wing/server/native-ports.mjs` 描述。它原先在所有原生目标上都报告触摸屏，所以在桌面宿主上引擎选了 World3D 的低画质和移动端自适应，游戏也选了手机版的呈现。现在桌面宿主说明自己有键盘和鼠标：没有触点，`(pointer: fine)` 和 `(hover: hover)` 成立。游戏于是选高画质和桌面版呈现，显示键盘提示、不显示触屏摇杆；`echoes-beneath-ice` 在任何设备上对战时都在屏幕上显示摇杆和四个动作键，用键盘时键上标出对应按键。手机不受影响。

2026-12-21 在开发用 Mac 上：五个 Wing 3D 模板在 Metal 上离屏运行 480 帧，第 120 帧点击标题画面的开始按钮，全部没有失败：`cloudlight-watch`、`last-fogbell`、`echoes-beneath-ice`、`inkfeather-seven` 和 `kitewake`。`--scale 1` 时舞台为 1920×1080。游戏中，`kitewake` 每帧 294 个 World3D 绘制、216 个阴影绘制进 4096 的图集，镜面图像 1536×1536，不限速运行时帧间隔 p50 为 5.8 毫秒；`echoes-beneath-ice` 有三个 pass、十二个后期 pass，帧间隔 6.9 毫秒，最后一帧流式传入 615 KiB 几何数据。这几次运行中没有模板用到天空盒、基于图像的光照或薄玻璃：这些部分已经移植，但还没有在画面上见过。在报告触摸屏的页面下，`inkfeather-seven` 的湖面反射只有 128×128，也没有阴影，在水面上显成柔和的方块；现在游戏要求 512×512，宿主绘制 1536×1536，竹子有了投影，地面用 Standard 材质。进入游戏的第一帧要创建管线并为纹理页生成 mip，最长用了 546 毫秒。2D 像素语料和参考场景在 Metal 上仍通过 `verify.mjs`。记录见 [`desktop-host-world3d-macos-20261221.json`](../../verification/devices/desktop-host-world3d-macos-20261221.json)。

2026-12-21 在 Windows 开发机上，用 bc59c44ca 构建的宿主：五个模板在 RTX 5090 Laptop GPU 的 D3D12 和 Vulkan 上离屏运行，没有失败，World3D 绘制数、阴影绘制数、后期 pass、阴影图集和镜面图像尺寸都与 Metal 相同；`echoes-beneath-ice` 在 `--scale 2` 下两个后端的镜面图像都是 2048×2048。同一后端重复运行，像素完全相同。D3D12 与 Vulkan 之间有零散像素差一两级：`echoes-beneath-ice` 有 19.7% 的像素不同，其中只有 8 个相差超过 16 级；`cloudlight-watch` 只有 43 个像素不同；没有缺失或错位。不限速时，`kitewake` 的帧间隔 p50 为 4.8 和 4.1 毫秒，`echoes-beneath-ice` 为 6.2 和 5.8 毫秒。在 1440×810 的窗口中，`kitewake`、`echoes-beneath-ice` 和 `inkfeather-seven` 在两个后端上都能用 WASD、J 和 Shift 玩，每帧 16.6 毫秒，p99 约 17.4 毫秒，阴影边缘干净，湖面、冰面和池塘的倒影清楚。长帧出现在第一帧创建管线时（FXC 下 278 到 657 毫秒）和开始游戏加载场景时。在 Intel 核显上（`--power low`），每个窗口都在第 151 帧退回按输出尺寸绘制舞台。为对比而构建的离屏变体显示，在两倍于输出的舞台上，加倍的阴影图集每帧约多 3 毫秒，放大的镜面图像和各向异性过滤都在噪声范围内，所以 PC 设置不是那块显卡退回的原因。《雾港借火人》最小化四秒期间没有出帧，混音停止，恢复后游戏显示自己的暂停菜单。经 ANGLE 时，3D 游戏在启动时停止，窗口 1.3 秒后关闭，原因只写在标准错误里；上面所说的说明和对话框就是为此加的。记录见 [`desktop-host-world3d-windows-20261221.json`](../../verification/devices/desktop-host-world3d-windows-20261221.json)。下一轮复测中，经 ANGLE 运行 `echoes-beneath-ice` 时窗口始终没有显示：启动约 1.2 秒后弹出带那段说明的对话框，关闭后退出码为 1，加 `--no-dialog` 则不弹框。《雾港借火人》和 `kitewake` 在 D3D12 和 Vulkan 上共跑八次，窗口都只以 1440×810 打开一次，48 次截屏没有失败；但 `kitewake` 在 D3D12 上窗口有约 300 毫秒是白的，直到给出尺寸 326 毫秒后才出第一帧，所以现在窗口要等这一帧画好再显示。记录见 [`desktop-host-start-failure-windows-20261221.json`](../../verification/devices/desktop-host-start-failure-windows-20261221.json)。

宿主在进入游戏之前就建好 World3D 管线。一旦知道舞台格式（在脚本加载之前），宿主就打开管线库 `src/pipelines.rs`。后台线程（硬件线程数的四分之一，一到四个）建好 World3D 一帧可能用到的每条管线，后期链开启时共 83 条：先是主 pass 的受光表面、阴影、mip、后期链和天空，然后是水面、薄玻璃和镜面 pass，最后是镜像绕序和少用的深度写入组合。一帧要用的管线已经建好就直接取用，有线程正在建就等它，还没有线程开始就自己建。管线库比 World3D 渲染器活得久：某一帧不画 3D 世界时渲染器会被释放，但游戏回到 2D 菜单再进入游戏时不必重新编译管线。`--warm-pipelines off` 按原来的方式，在某帧第一次需要时由渲染线程创建；报告的 `worldPipelines` 统计预先建成和现场建成的管线数、等待次数和创建耗时。GL 后端不绘制 World3D，不打开管线库。2026-12-21 在开发用 Mac 上，五个模板离屏运行，不限速和按 60 Hz 各一组，第 120 帧点击开始。打开管线库时，83 条管线全部预先建成，没有一帧需要现场创建或等待；Metal 着色器缓存里已有着色器时，后台线程在管线库打开后 17–22 毫秒内建完；缓存未命中的那次运行在 243 毫秒时建完，共用了 729 毫秒，单条最长 221 毫秒。不用管线库时，渲染线程从缓存建 9 到 17 条，用 6–12 毫秒。缓存为冷时——玩家第一次运行、驱动更新之后，以及在 D3D12 上（DXC 每次运行都要重新编译着色器）——之前的构建录制 `cloudlight-watch`、`echoes-beneath-ice` 和 `last-fogbell` 的第一帧用了 205–260 毫秒，上文进入游戏的第一帧最长 546 毫秒，其中录制占 355 毫秒。截图的 SHA-256 与之前的记录相同，峰值常驻内存在两种模式之间相差 −32 到 +27 MiB，没有一致的方向。点击开始时剩下的是游戏自己的工作：模板在开始按钮的处理函数里搭建关卡，这几次运行中用了 102–229 毫秒，有一次 453 毫秒；`inkfeather-seven` 在下一帧的定时器里还要 140–149 毫秒。V8 的 `--no-lazy-feedback-allocation` 没有让它变短。记录见 [`desktop-host-pipelines-macos-20261221.json`](../../verification/devices/desktop-host-pipelines-macos-20261221.json)。
2026-12-21 在 Windows 开发机上，五个模板用预构建宿主打包后按打包的样子运行：离屏、不限速，第 120 帧点击开始，分别在 D3D12 加 FXC、D3D12 加 DXC 1.10.2611 和 Vulkan 上，每组先开管线库、再关管线库各跑一次。打开管线库时，83 条管线都预先建成，只有 FXC 下有一两条在现场用 1.1–2.7 毫秒建成，没有一帧等待。由于 D3D12 每个进程都要重新编译 HLSL，后台线程用 DXC 时 0.56–0.82 秒建完，用 FXC 时 1.07–1.37 秒；Vulkan 上用 0.88–1.12 秒，那时大多数管线还不在驱动缓存里，而驱动已缓存其管线的 `kitewake` 只用了 23 毫秒。不用管线库时，渲染线程在头几帧现场建 9 到 17 条：FXC 用 327–779 毫秒，DXC 用 102–258 毫秒，Vulkan 用 9–16 毫秒。在 D3D12 加 FXC 的窗口中（这正是玩家启动游戏的方式），第一帧本身打开管线库时用 53–76 毫秒，关闭时用 336–868 毫秒；从进程启动算起，测过的三个模板首帧都早了 73–682 毫秒。离屏时，五个模板中有四个，后台线程也拖慢了与它们同时进行的启动步骤：FXC 下脚本启动从 65–72 毫秒变为 142–197 毫秒，渲染器步骤从 153–177 毫秒变为 275–323 毫秒；Vulkan 上建 2D 管线的渲染器步骤从 6–7 毫秒变为 155–301 毫秒。从管线库打开到第一帧，FXC 下五个模板有四个更快，Vulkan 上有四个更慢。从进程启动算起，15 组里有 11 组更慢，但每个模板都是先跑打开管线库的那次，而在管线库打开之前就完成的打开设备一步，在这些先跑的运行中有 12 次更慢。

峰值常驻内存在打开管线库时高 4–141 MiB，中位数约 100 MiB，而在 Mac 上两种模式之间没有一致的差别。FXC、DXC 和 Windows 显卡驱动都在游戏进程里编译，这里是四个线程同时编译，Metal 则在系统服务里编译，所以多出的内存很可能是编译器的工作内存；报告只记录峰值，没有记录线程建完之后的内存。2D 游戏也会建这 83 条管线：不画 3D 世界的 `tidelight` 在 D3D12 和 Vulkan 上同样建了。开不开管线库，截图和输入摘要都相同。记录见 [`desktop-host-pipelines-windows-20261221.json`](../../verification/devices/desktop-host-pipelines-windows-20261221.json)。

2026-12-22 用同样的包重测，先热身一次，再按开、关、关、开的顺序运行，第一轮里多出的内存和变慢的步骤都没有再出现。在 RTX 上离屏运行时，打开管线库的峰值内存与关闭时相差 −20 到 +20 MiB，中位数多 5 MiB；脚本和渲染器两步合计相差 −18 到 +26 毫秒，只有一个模板多 65 毫秒，它有一次运行开始时处理器正忙。这两项开销很可能属于一个包在某个后端上的第一次运行，那时显卡驱动要编译管线并填充缓存；没有清空驱动缓存来验证。在 D3D12 加 FXC 的窗口中，从打开设备到第一帧，五个模板都更快，快 30–792 毫秒，峰值内存多 14–45 MiB。在 Intel 显卡上用 FXC 时，标题画面有 3D 世界的四个模板快 517–970 毫秒；用 Vulkan 时，除一个模板有一次运行卡顿外，两种模式相差不超过 32 毫秒。记录见 [`desktop-host-pipelines-order-windows-20261222.json`](../../verification/devices/desktop-host-pipelines-order-windows-20261222.json)。


## 网络

用 `--network <network-profile.json>` 准备的场景会得到安卓、鸿蒙和 iOS 播放器提供给游戏的 RSDK 播放器网络：游戏从 `@egret/native-player-network` 调用 `createPlayerNetwork`，Egret Game Server 的客户端也经由它连接。配置文件与 iOS 和安卓导出读取的相同：schemaVersion 为 2，列出 1 到 32 个规范的 `https://` 和 `wss://` 源，并且 `webSocketRedirects` 为 `"reject"`。`prepare.mjs` 把它复制进场景。项目的 `nativeCapabilities.required` 列出了 `network` 却没有配置文件时，打包在这一步停止；没有配置文件的场景和以前一样没有网络。

场景经由与 iOS 相同的邮箱把请求交给宿主：最多 32 个等待处理，场景唤醒宿主时每次取 8 个。`net.rs` 在场景线程上执行安卓播放器的规则：只许列出的源，URL 检查，请求头和响应头白名单，HTTP 正文 4 MiB，WebSocket 二进制消息 1 MiB、文本消息 256 KiB，队列 64 个包，4 个套接字和 8 个传输对象，同时 4 个 HTTP 请求，12 秒超时，2 秒关闭等待，不跟随重定向，错误码也相同。包在下一次读取确认之前一直留在队列里，所以已经收到的包会在同一轮里回复请求它的读取。与鸿蒙一样，发送在帧写出之后才回复，每个套接字同一时刻只有一条在途。一个后台线程在单线程 Tokio 运行时上完成 I/O：HTTP/1.1 用 hyper，WebSocket 用游戏服务器也在用的 tokio-tungstenite。窗口模式下，这个线程的事件会立即唤醒事件循环。离屏运行时，游戏启动期间若有回复未到，固定步长时钟会等待，而不是跳到下一个定时器。

每个连接都经过 TLS：rustls 0.23.49，加密实现用 ring；不协商 ALPN，因为这里的 hyper 只用 HTTP/1.1。rustls-platform-verifier 按系统信任校验每个服务器：Windows 和 macOS 上用系统证书库及其吊销检查，Linux 上用系统的根证书。宿主取不到系统信任时，每个连接都会失败，运行报告的 `network.tlsReason` 写明原因。密钥交换用经典算法：X25519 和 NIST 曲线。rustls 从 0.23.48 起把 ring 提供者标为弃用，因为 ring 没有后量子密钥交换；带混合交换的 aws-lc-rs 会给构建加入一个 C 库，这个选择留待以后决定。

开发时，`--test-ca <ca.pem>` 让回环源（127.0.0.0/8、::1 和 localhost）按 PEM 文件里的证书机构校验，而且只对这些源生效。系统信任里不会加入任何东西，发布的游戏的配置文件也不会列出回环源。运行报告的 `network` 写明 TLS 层（`system`、`system+test-ca`、`test-ca` 或 `unavailable`），并统计 HTTP 请求、套接字、收发的包和关闭码，以及回复给游戏的错误码。

单元测试覆盖了请求规则。在本机回环上不经 TLS，验证了：HTTP 请求返回状态、正文和允许的响应头；重定向原样返回、不被跟随；超过 4 MiB 的正文；以重定向回应的握手；以及回显文本并正常关闭的 WebSocket。用测试自己签发的证书机构和服务器证书，验证了：证书机构担保的 HTTP 请求；系统不信任的服务器；为其他名称签发的证书；以及服务器不发 close_notify 就消失的加密套接字，它和明文 TCP 一样以关闭码 1006 结束。

`verify-network.mjs` 在宿主里运行 Egret Game Server 的原生抢答示例 `GameServer/native/game.mjs`，连接同一台机器上的 `egs serve`：

```sh
node runtime-sdk/desktop/verify-network.mjs --host <egret-desktop> --egs <egs> \
  --esbuild <module-directory> --out <new-directory> [--backend ...] [--library-dir <dir>] [--public https://example.com]
```

它生成一个测试证书机构和一张 127.0.0.1 的证书，启动一个 TLS 前端：前端把 HTTP 和 WebSocket 升级转发给 EGS，并代替业务后端提供一次性登录。然后让第二名玩家直接连上 EGS，把抢答示例的一份副本指向这个前端。宿主离屏运行，按脚本点击：开局、抢答，依次尝试每个选项，保证有一个答对。第二名玩家看到宿主得分后，前端突然切断连接；抢答示例自行重连之后，再点击四次，在新连接上出招。连接没有关闭帧就结束时，宿主报为关闭码 1006；连接被网络重置时，报为 `NETWORK_SOCKET_FAILED`，iOS 播放器对所有突然断开都这样报。两种情况下抢答示例都会重连，脚本也都接受。授权凭据、服务端密钥和管理员密钥只留在脚本的内存里，不会进入安装包、日志或输出目录。`--public` 另外运行一次，经系统信任访问一个公开网页。

2026-12-21 在开发用 Mac 上，用本目录树构建的 EGS 0.8.0，在 Metal 上运行通过。经过前端的有 TLS 1.3、一次登录、两次用授权凭据换取入场票据和两次 WebSocket 升级。抢答示例得了分，连接切断后 245 毫秒重连，并在新连接上出了招。宿主统计到三次 HTTP 请求、两个套接字、收 28 个包、发 15 个包、一次 1006 关闭，没有失败。经 macOS 的系统信任访问 example.com 返回 200。记录见 [`desktop-host-network-egs-macos-20261221.json`](../../verification/devices/desktop-host-network-egs-macos-20261221.json)。
2026-12-21 在 Windows 开发机上，用本目录树构建的 EGS 0.8.0，在预构建宿主中于 D3D12、Vulkan 和经 ANGLE 的 GL 上运行，全部通过。每次运行都经前端完成五次 TLS 1.3 握手，测试证书颁发机构只对回环地址生效；统计到的 HTTP 请求、套接字、收发包和关闭与 Mac 上相同；连接切断后分别在 281、235 和 235 毫秒重连。经 Windows 证书库访问 example.com，在每个后端都返回 200，系统信任里也没有加入任何东西。记录见 [`desktop-host-network-egs-windows-20261221.json`](../../verification/devices/desktop-host-network-egs-windows-20261221.json)。


## 验证

`check-wgpu-project.mjs` 绘制与 iOS Metal 检查相同的 2D 数据包、纹理页和独立探针，第一个超出容差的探针即判失败。`verify.mjs` 在每个后端上运行这项检查，再运行参考场景；加上 `--wing-game` 时还运行一个 Wing 模板：新开局、注入触摸、从触摸写出的存档重新载入、注入按键、脚本手柄，以及一次按节奏运行以测量耗时和内存。同时给出 `--key` 和 `--pad` 时，在游戏里作用相同的按键和手柄操作（例如焦点按钮上的 Enter 和手柄 A 键）必须画出相同的画面。触摸那次运行还会写出游戏的混音：触摸必须让一个声音载入并发声（`soundHeard`）；混音与 GPU 无关，在每个后端上必须逐字节相同（`soundMix`）。它的 `summary.json` 不含本机路径。

运行报告把启动过程拆成各个步骤（`startupMs`），记录打开设备（`gpuOpenMs`）和创建每条管线（`pipelineMs`）的耗时，统计 World3D 管线是怎么建成的（`worldPipelines`）；在 Windows 上还按显卡列出本进程占用的显存（`videoMemory`），不论是哪个图形接口分配的。`verify.mjs --angle-dir <目录>` 和 `--dxc-dir <目录>` 分别指定存放 ANGLE 两个库和 DXC 的目录；Windows 版宿主通过 `--library-dir` 收到它们，汇总记录每个库的大小和 SHA-256。`--dx12-compiler` 和 `--power` 把编译器和 GPU 的选择传给宿主。

```sh
node runtime-sdk/desktop/verify.mjs --host <egret-desktop> --esbuild ./work/desktop-bundler/node_modules/esbuild \
  --out ./work/desktop-verify --backends dx12,vulkan,gl --wing-game tidelight --tap 60:225:633 \
  --key 60:down:Enter --key 62:up:Enter --pad 60:a=1 --pad 62:a=0
```

先用 `npm ci --prefix Wing --ignore-scripts` 安装 Wing 自己的依赖。在有独立显卡的 Windows 机器上按原样运行即可；加 `--window` 会在真实窗口中测量呈现耗时。[桌面 Runtime SDK 工作流](../../.github/workflows/desktop-runtime.yml)在托管运行器上用软件适配器运行同一脚本：D3D12 用 WARP，Windows 上的 GL 经运行器上已安装浏览器自带的 ANGLE，Vulkan 用 lavapipe，Linux 上的 GL 用 llvmpipe。它还运行打包和 Steam 构建的测试，通过 Wing 打包一个 Wing 模板，并把包暂存为 Steam 构建，见[打包给玩家](#打包给玩家)和 [Steam 构建](#steam-构建)。

## 与浏览器对比

`compare-browser.mjs` 让同一个可移植游戏分别在宿主和浏览器中运行，并逐通道比较画面。它用来发现渲染缺陷；PC 版的目标是画面比浏览器版更好，而不是与之相同。

宿主以 `--headless --fixed-step --unpaced --post off --supersample 1` 运行，因为浏览器版既没有后期链也不做超采样，文字按密度 2 绘制。浏览器页面在虚拟时钟上推进相同的帧：先触发到期的定时器，每次资源读取都扣留到宿主会投递的时刻，图片像宿主一样立即解码，一次性声音像 P0 的静音混音器一样在下一帧结束。`fixed-step.js` 让两边使用相同的 `Date` 纪元和相同种子的 `Math.random()`，每次运行都从空存档开始。`--snapshot F` 另外比较第 F 帧；每个快照都让宿主多运行一次。

```sh
node runtime-sdk/desktop/compare-browser.mjs --host <egret-desktop> --esbuild ./work/desktop-bundler/node_modules/esbuild \
  --out ./work/desktop-compare --wing-game tidelight --frames 200 --tap 60:225:633 --snapshot 30 --snapshot 120
```

给出 `--playwright <dir>` 时，工具自己打开页面，`--channel msedge` 或 `chrome` 选择已安装的浏览器；不给时，工具为每个后端打印一个地址，由人手动打开。汇总记录浏览器的适配器及其是否为回退适配器、完全相同的通道比例、相差不超过 2 级和超过 8 级的比例，以及超过 8 级的最大区域，不含任何本地路径。

浏览器页面按网页导出的样子绘制 2D Wing 游戏：除非游戏要求 `blendSpace: 'linear'`，颜色都按 sRGB 编码值混合；宿主画的是原生会话[换算后](../../knowledge-base/Cns/docs/wing-mobile-builds.md#原生播放器里的-2d-游戏和皮肤界面)的内容。2026 年 12 月 24 日，在开发用 Mac 上，以各游戏的逻辑尺寸，把 Metal 上的宿主与无头 Edge 159 对比；该浏览器有硬件 WebGPU，WebGL2 经 ANGLE 走 Metal。每格是相差超过 8 级的通道比例和平均差：

| Wing 模板，最后一帧 | 宿主与 WebGPU | 宿主与 WebGL2 | 宿主与 WebGL2，不换算时 |
| --- | --- | --- | --- |
| `tidelight`，450×800，第 200 帧 | 17.15% / 2.66 | 17.36% / 3.04 | 26.71% / 4.91 |
| `fogharbor-lamplighter`，960×540，第 480 帧 | 29.21% / 4.18 | 29.59% / 4.85 | 64.79% / 9.49 |

剩下的差异一是文字，两边的光栅化方式不同；二是盖在暗底上的半透明亮色，宿主画得偏亮：`tidelight` 的置灰按钮红色平均高 22 级，`fogharbor-lamplighter` 的战斗画面绿色平均高 3 级。把 `tidelight` 复制一份并改为 `blendSpace: 'linear'`，两边都不换算，这时与 WebGPU 相同的通道占 95.65%，超过 8 级的占 1.77%；与 WebGL2 相同的占 92.82%，超过 8 级的占 2.45%。记录见 [`desktop-host-wing-colours-macos-20261224.json`](../../verification/devices/desktop-host-wing-colours-macos-20261224.json)。

2026 年 12 月 20 日的对比中，两边都按光的强度混合，浏览器是同一台 Mac 上一个桌面应用内置的 Chromium 156 面板：

| Wing 模板，最后一帧 | 宿主与 WebGPU：相同 / 超过 8 | 宿主与 WebGL2：相同 / 超过 8 | WebGPU 与 WebGL2：相同 / 超过 8 |
| --- | --- | --- | --- |
| `tidelight`，450×800，第 200 帧 | 95.65% / 1.77% | 92.81% / 2.45% | 93.00% / 1.13% |
| `fogharbor-lamplighter`，960×540，第 480 帧 | 30.56% / 3.28% | 30.26% / 4.28% | 92.23% / 1.29% |

最初几次运行发现了对比工具的三个缺陷和宿主的一个缺陷。两个后端共用同一份存档；镜头抖动用了未设种子的 `Math.random()`；浏览器按真实时间投递读取结果，使 `fogharbor-lamplighter` 的战斗比宿主晚几帧开始。宿主中，粗体中文回退到一款韩文字体，该字体缺少的字又回退到宋体，原因是 cosmic-text 的回退只接受字重完全相同的字体，而苹方没有粗体。现在宿主用已安装的中日韩字族绘制中日韩文字段，按浏览器的顺序选择（苹方、冬青黑体简体中文、微软雅黑、Noto Sans CJK SC 等），每段按 CSS 规则取本字族中最接近的字重。

当时超过 8 级的差异都在文字上。`fogharbor-lamplighter` 缩放后的半透明雾层在画面大部分区域相差一到两级：原生配方移植自 iOS Metal 着色器，在线性光空间中插值纹素，浏览器渲染器则在编码值空间中插值。Windows 和 World3D 游戏尚未对比。记录见 [`desktop-host-p0-browser-macos-20261220.json`](../../verification/devices/desktop-host-p0-browser-macos-20261220.json)。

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

在这台机器上，D3D12 比 Vulkan 和 GL 启动更慢、占用内存更多；进程内存也计入了驱动持有的内存，下面的第二轮解释了这两点。以上是一台机器上的测量，不是目标值。记录见 [`desktop-host-p0-windows-20261220.json`](../../verification/devices/desktop-host-p0-windows-20261220.json)。

### 第二轮

同一天在同一台机器上，D3D12（FXC）、Vulkan 和经 ANGLE 转到 Direct3D 11 的 GL 再次通过了全部 4,762 个探针和《潮光显影》的运行，离屏和窗口中都通过，画出的帧逐像素相同。每次运行都选中了 RTX 5090，可执行文件导出了两个独显符号。用 Windows SDK 自带的 DXC 1.9.2602.17 时，D3D12 同样通过。ANGLE 两个库取自本机安装的 Chromium 145（ANGLE 2.1.26821）。

| 指标 | D3D12，FXC | D3D12，DXC | Vulkan | 经 ANGLE 的 GL |
| --- | --- | --- | --- | --- |
| 首帧，离屏，《潮光显影》 | 702 ms | 618 ms | 386 ms | 764 ms |
| 打开设备，以及其中最长的一步 | 371 ms，适配器 305 ms | 396 ms，适配器 329 ms | 210 ms，实例 163 ms | 180 ms，实例 176 ms |
| 创建渲染器及其管线 | 146 ms | 70 ms | 7 ms | 409 ms |
| 窗口中的首帧 | 726 ms | 696 ms | 605 ms | 720 ms |
| 开垂直同步的窗口中帧间隔，600 帧，p50 / p99 | 16.64 / 17.27 ms | 16.65 / 17.19 ms | 16.64 / 17.17 ms | 16.65 / 17.22 ms |
| 离屏限速 600 帧后的常驻内存 | 370 MiB | 376 MiB | 227 MiB | 154 MiB |
| RTX 5090 上的显存，本地 / 非本地 | 175 / 157 MiB | 175 / 157 MiB | 150 / 80 MiB | 21 / 16 MiB |

这些数字回答了第一轮的问题。D3D12 启动慢，是因为选择适配器要花约 300 ms，而且 FXC 创建 normal 和 filter 两条管线分别用了 74 和 64 ms；DXC 只用 32 和 27 ms。DXC 并非处处更快：窗口的呈现管线用 DXC 要 28 ms，用 FXC 只要 5 ms。多占的内存与编译器无关：D3D12 下进程占用的非本地显存（即共享的系统内存）约为 Vulkan 下的两倍。经 ANGLE 的 GL 内存最少，但六条管线每条要 65–90 ms。每次运行中，核显都没有可测的显存占用。以上是一台机器上的测量，不是目标值。记录见 [`desktop-host-p0b-windows-20261220.json`](../../verification/devices/desktop-host-p0b-windows-20261220.json)。

同一天的第三轮用提交 941a267d2 的宿主，旁边不放任何库，检查了库的加载范围。用 `--library-dir` 给出 ANGLE 时，D3D12（FXC）、Vulkan 和 GL 再次通过全部检查，画面逐像素相同，报告里两个 ANGLE 库都标为 `library-dir`。那个桌面应用的目录仍在 PATH 上、又不给 ANGLE 时，GL 档如期失败，不再加载那一份。D3D12 经 `--dxc-dir` 用了 Windows SDK 自带的 DXC 1.9.2602.17，创建渲染器的步骤为 69–99 ms，FXC 下为 130–168 ms。记录见 [`desktop-host-p0c-windows-20261220.json`](../../verification/devices/desktop-host-p0c-windows-20261220.json)。

同一天的第四轮用 D3D12 搭配 DXC v1.10.2611，即 DirectXShaderCompiler 项目的当前版本，经 `--library-dir` 给出。发布包为 32,522,444 字节，SHA-256 与发布页列出的一致；包内有三个许可文件：MIT、LLVM（Apache-2.0 附 LLVM 例外）和微软的许可。宿主从该目录加载了 1.10.2611.19 版的 `dxcompiler.dll` 和 `dxil.dll`。Tidelight 在离屏和窗口中都通过，画面逐像素相同：首帧在 fixture 运行中为 470 ms，离屏 636 ms，窗口 793 ms；窗口帧间隔 p50 / p99 为 16.64 / 19.29 ms，其他窗口运行的 p99 都在 17.17 到 17.30 ms 之间，这次未重跑；常驻内存离屏 378 MiB，窗口 277 MiB。DXC 1.10 与 1.9 创建管线的耗时大致相同。记录见 [`desktop-host-p0d-windows-20261220.json`](../../verification/devices/desktop-host-p0d-windows-20261220.json)。

## 内存

在 V8 默认新生代设置下，《潮光显影》运行 1,800 帧后提交堆增长到 120 MiB，而游戏只使用 48 MiB。使用 `--max-semi-space-size=4` 时，提交堆保持在 50 MiB 左右，帧耗时不变，因此宿主默认采用它；`--v8-flags` 可以追加或覆盖。从 3,000 帧到 9,000 帧，常驻内存保持平稳。

在 macOS 上，进程内存占用还计入约 190 MiB 由 Metal 驱动持有的图形内存：设备和管线建好后约 136 MiB，第一次提交后约 192 MiB，此后不变。在 Windows 上，报告中的 `videoMemory` 按显卡统计这部分内存；数字见上文的 Windows 第二轮。

## 依赖

宿主有 32 个直接依赖和 389 个传递依赖，全平台解析共 421 个外部包，全部来自 crates.io；测试还直接用 `ring` 签发自己的证书。锁文件 SHA-256 为 `22c901ff139b036a04965d692d31746e1dcc01f3cc46b4441a23157e0905be47`。

| Crate | 版本 | 声明的许可证 | 上游 |
| --- | --- | --- | --- |
| v8 | 158.1.0 | MIT | [denoland/rusty_v8](https://github.com/denoland/rusty_v8) |
| wgpu | 31.0.1 | MIT OR Apache-2.0 | [gfx-rs/wgpu](https://github.com/gfx-rs/wgpu) |
| winit | 0.30.13 | Apache-2.0 | [rust-windowing/winit](https://github.com/rust-windowing/winit) |
| cosmic-text | 0.19.0 | MIT OR Apache-2.0 | [pop-os/cosmic-text](https://github.com/pop-os/cosmic-text) |
| fontdb | 0.23.0 | MIT | [RazrFalcon/fontdb](https://github.com/RazrFalcon/fontdb) |
| swash | 0.2.11 | Apache-2.0 OR MIT | [dfrg/swash](https://github.com/dfrg/swash) |
| gilrs | 0.11.2 | Apache-2.0/MIT | [gilrs-project/gilrs](https://gitlab.com/gilrs-project/gilrs) |
| cpal | 0.18.2 | Apache-2.0 | [RustAudio/cpal](https://github.com/RustAudio/cpal) |
| lewton | 0.10.2 | MIT OR Apache-2.0 | [RustAudio/lewton](https://github.com/RustAudio/lewton) |
| nanomp3 | 0.2.0 | MIT OR Apache-2.0 | [robbie01/nanomp3](https://github.com/robbie01/nanomp3) |
| unicode-segmentation | 1.14.0 | MIT OR Apache-2.0 | [unicode-rs/unicode-segmentation](https://github.com/unicode-rs/unicode-segmentation) |
| png | 0.18.1 | MIT OR Apache-2.0 | [image-rs/image-png](https://github.com/image-rs/image-png) |
| zune-jpeg | 0.5.17 | MIT OR Apache-2.0 OR Zlib | [etemesi254/zune-image](https://github.com/etemesi254/zune-image) |
| bytemuck | 1.25.2 | Zlib OR Apache-2.0 OR MIT | [Lokathor/bytemuck](https://github.com/Lokathor/bytemuck) |
| pollster | 0.4.0 | Apache-2.0/MIT | [zesterer/pollster](https://github.com/zesterer/pollster) |
| libc | 0.2.192 | MIT OR Apache-2.0 | [rust-lang/libc](https://github.com/rust-lang/libc) |
| windows | 0.62.2，仅 Windows，原本已经经 wgpu 引入 | MIT OR Apache-2.0 | [microsoft/windows-rs](https://github.com/microsoft/windows-rs) |
| objc2 | 0.5.3，仅 macOS，原本已经经 winit 引入 | MIT | [madsmtm/objc2](https://github.com/madsmtm/objc2) |
| objc2-app-kit | 0.2.2，仅 macOS，原本已经经 winit 引入 | MIT | [madsmtm/objc2](https://github.com/madsmtm/objc2) |
| objc2-foundation | 0.2.2，仅 macOS，原本已经经 winit 引入 | MIT | [madsmtm/objc2](https://github.com/madsmtm/objc2) |
| x11rb | 0.13.2，仅 Linux，原本已经经 winit 引入 | MIT OR Apache-2.0 | [psychon/x11rb](https://github.com/psychon/x11rb) |
| tokio | 1.54.2 | MIT | [tokio-rs/tokio](https://github.com/tokio-rs/tokio) |
| hyper | 1.13.1 | MIT | [hyperium/hyper](https://github.com/hyperium/hyper) |
| hyper-util | 0.1.22 | MIT | [hyperium/hyper-util](https://github.com/hyperium/hyper-util) |
| http-body-util | 0.1.5 | MIT | [hyperium/http-body](https://github.com/hyperium/http-body) |
| tokio-tungstenite | 0.29.0 | MIT | [snapview/tokio-tungstenite](https://github.com/snapview/tokio-tungstenite) |
| futures-util | 0.3.34 | MIT OR Apache-2.0 | [rust-lang/futures-rs](https://github.com/rust-lang/futures-rs) |
| bytes | 1.12.2 | MIT | [tokio-rs/bytes](https://github.com/tokio-rs/bytes) |
| data-encoding | 2.11.1 | MIT | [ia0/data-encoding](https://github.com/ia0/data-encoding) |
| rustls | 0.23.49 | Apache-2.0 OR ISC OR MIT | [rustls/rustls](https://github.com/rustls/rustls) |
| tokio-rustls | 0.26.6 | MIT OR Apache-2.0 | [rustls/tokio-rustls](https://github.com/rustls/tokio-rustls) |
| rustls-platform-verifier | 0.7.1 | MIT OR Apache-2.0 | [rustls/rustls-platform-verifier](https://github.com/rustls/rustls-platform-verifier) |

传递依赖声明的许可证：`MIT OR Apache-2.0` 182 个、`MIT` 72 个、`Apache-2.0 OR MIT` 20 个、`Unicode-3.0` 20 个、`MIT/Apache-2.0` 17 个、`Zlib OR Apache-2.0 OR MIT` 14 个、`Apache-2.0` 12 个、`Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` 7 个、`BSD-3-Clause` 5 个、`ISC` 5 个、`MIT OR Apache-2.0 OR Zlib` 5 个、`Apache-2.0/MIT` 4 个、`Unlicense OR MIT` 3 个、`Zlib` 3 个，另有 15 种表达式各不超过 2 个。每一种都提供宽松许可的选项；其中三种另可选 GPL-2.0-only 或 LGPL-2.1-or-later。V8 静态库还带入 V8（BSD-3-Clause）以及另外 17 个项目的代码，其中有 ICU、Abseil 和 libc++。声音另外带入 lewton 读取 Ogg 页所用的 `ogg`（BSD-3-Clause）；在 Linux 上，cpal 经 `alsa-sys` 链接系统的 ALSA 库，所以在 Linux 上构建需要 `libasound2-dev`。TLS 带入 `ring`（`Apache-2.0 AND ISC`，它的三个许可文件分别涵盖自身代码和取自 BoringSSL 的代码）、`rustls-webpki` 和 `untrusted`（ISC）以及 `subtle`（BSD-3-Clause）；只在安卓上，平台校验器才会用到 `webpki-root-certs`，即以 CDLA-Permissive-2.0 许可的 Mozilla 根证书列表。分发游戏时必须附上对应的许可声明：`notices.mjs` 汇总它们，连同 V8 静态库的许可文本，`package.mjs` 把它们放进包里，见[打包给玩家](#打包给玩家)。

## 尚未完成

- 在真实 GPU 上运行 Linux、在其他厂商的 GPU 上运行 Windows，以及在 Windows 和 Edge 上做浏览器对比。
- PC 画质档的其余部分：World3D 内部的多重采样、高分辨率素材、每个 Wing 模板自己的后期效果，以及窗口在启动后改变时让文字跟随新的密度。自动超采样只在一次强制触发的本地检查中退回过；真正太慢的 GPU 还没有在窗口中验证。
- World3D 在 Linux 上运行，以及与浏览器对比（对比页面目前拒绝 World3D 游戏）。管线库还没有在清空显卡驱动缓存后做过开与关的对比。2D 游戏也会建这 83 条 World3D 管线，在 Windows 上用 FXC 时会让四个线程忙一秒左右：场景可以告诉宿主它画不画 3D 世界。模板仍在点击开始的那一帧搭建关卡。
- Windows 兼容档在显卡只有 Direct3D 11 驱动的机器上的表现，以及 macOS 和 Linux 上启动失败时的对话框；编码 HUD 和保留图层 HUD。
- 在任何系统上用实体手柄测试，两台开发机都没有手柄。震动还没有传给游戏。
- 在真实的窗口里使用鼠标、滚轮、触控板、输入法和剪贴板，以及拖动窗口边缘、全屏和换显示器，在每个系统上都还没有试过。输入框里还没有双击选词、按住 Shift 点选、右键菜单和撤销，也收不到 Windows 触摸键盘和表情面板的文字。
- 确定游戏附带的 ANGLE 和 DXC 版本及其许可声明，以及 Wing 如何提供它们。目前打包时从命令行或 `EGRET_DESKTOP_DXC_DIR`、`EGRET_DESKTOP_ANGLE_DIR` 指定的目录取用；计划与宿主本身一样，在项目第一次需要时下载，各项目共用。新版本放在旧版本旁边，不替换旧版本：每个项目锁定所用的版本，开发者同意后才换到新版本，这样已发布游戏的补丁仍用相同的组件构建。导出游戏时把锁定的版本复制进游戏目录。
- 与 Dawn、以及向引擎暴露 WebGPU 接口的宿主做实测对比；本原型选择了 wgpu 和帧数据包路线，理由见上文。
- 在三个系统上实际收听，Windows 和 Linux 设备上的声音，M4A 和 AAC 文件，以及选用系统默认以外的输出设备。
- 代码签名与公证、在一个系统上为另一个系统打包、用 steamcmd 真正上传（需要 Steamworks 给的 App ID），以及 Wing 的 PC 构建在真实 Linux 机器上的运行；在 Linux 上 CI 只在托管运行器上跑过。
- Intel 芯片 Mac 以及 ARM 版 Windows 和 Linux 的预构建宿主、签名的宿主，以及在 Steam Runtime 的 SDK 里构建的 Linux 宿主：已发布的 Linux 宿主在 Ubuntu 22.04 上构建，需要 glibc 2.35 或更新版本。
- `Intl` 所需的 ICU 数据、静态图层、原生文本编辑和 Steam 服务。网络只在 macOS 和 Windows 上与同一台机器上的游戏服务器联调过，密钥交换也还不是后量子的。
