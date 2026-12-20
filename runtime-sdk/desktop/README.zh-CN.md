# 桌面 Runtime SDK 宿主（原型）

[English](README.md)

`egret-desktop` 是 Windows、Linux 和 macOS 上的原生宿主，运行基于 Runtime SDK 便携接口的游戏。它是 Rust 程序，不是套壳的网页：V8 执行游戏脚本，共用的 Rust 解码器读取 2D 帧数据包，wgpu 渲染器用 Direct3D 12、Vulkan、Metal 或 OpenGL 绘制。同一个准备好的场景在每个后端上都能运行。

这是 PC 与 Steam 计划的 P0 原型。它绘制 2D 游戏：`EGR2` 四边形，以及带 Alpha 遮罩、仿射裁剪、Spine 双色着色和模糊/发光效果组的高级 2D 项目帧。它能排版并绘制文字、解码 PNG 和 JPEG 图片、读取打包资源并保存存档。16 位浮点的后期链会加上光晕、调色和暗角，见 [PC 后期链](#pc-后期链)。声音目前静音；World3D、缓存静态图层、网络桥接、原生文本编辑和 Steam 服务尚未实现。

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

GL 后端是 wgpu 自带的，Linux 上走 EGL。在 `runtime-sdk/desktop/host` 目录里构建的 Windows 版不走 WGL，而是经 ANGLE 转到 Direct3D 11：该目录的 `.cargo/config.toml` 设置了 `cfg(windows_angle)`，wgpu 在编译时读取它。这样构建的程序需要把 ANGLE 的 `libEGL.dll` 和 `libGLESv2.dll` 放在可执行文件旁边，或放在用 `--library-dir` 指定的目录里；缺了它们只有 GL 这一次尝试失败，运行报告会写明原因。在 Windows 测试机上，这条路画出的全部像素用例、参考场景和《潮光显影》都与 D3D12 逐像素相同，而且跑在独立显卡上。因此 2026-12-20 定下用它作为没有 D3D12 和 Vulkan 的 Windows 机器的兼容档，取代设计方案里"经 ANGLE 的 OpenGL ES 3.0 配合现有 Rust GLES 渲染器"的做法；现有 GLES 渲染器继续只服务 Android 和鸿蒙。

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

要在 `runtime-sdk/desktop/host` 目录里构建：Cargo 只有在这个目录里运行时才读取其中的 `.cargo/config.toml`，Windows 版需要它来启用 ANGLE；环境里设置的 `RUSTFLAGS` 变量会取代它。首次构建会拉取[锁定的 crate](host/Cargo.lock)。

在 Windows 上使用 GL 档，要把 ANGLE 的 `libEGL.dll` 和 `libGLESv2.dll` 放到可执行文件旁边，或用 `--library-dir` 指定它们所在的目录；使用 DXC 时对 `dxcompiler.dll` 也这样处理。测试机可以从已安装的 Chromium 系浏览器借用这两个 ANGLE 库，前提是其中的 `libGLESv2.dll` 是好几 MB 的完整版本；在测试机上，Edge 159 两个文件都没带，一个 Chromium 版本带的是没有导出表的空壳。工作流会在运行器已安装的浏览器里查找。游戏随包附带哪个版本、以及相应的许可声明，尚未确定。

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
| `--dx12-compiler auto\|dxc\|fxc` | Direct3D 12 的着色器编译器；`auto` 用可执行文件旁或 `--library-dir` 里的 DXC，没有时用 FXC。 |
| `--library-dir <目录>` | 仅 Windows：在这个目录里也查找 ANGLE 和 DXC。可重复；从不搜索 PATH。 |
| `--headless --frames N` | 不开窗口离屏绘制；`--fixed-step` 让游戏时钟每帧恰好前进一个帧间隔，`Date` 从固定纪元起算，`Math.random()` 使用固定种子，相同输入得到逐字节相同的画面。 |
| `--tap FRAME:X:Y` | 仅离屏模式：在逻辑坐标按下两帧，可重复。 |
| `--screenshot out.png`、`--report out.json` | 回读最后一帧；写出耗时、内存、适配器和失败信息。 |
| `--save-dir <目录>` | 把存档放在这里，而不是按用户的数据目录（Windows 上为 `%APPDATA%\Egret\<场景>\saves`）。 |
| `--scale S`、`--no-vsync`、`--unpaced`、`--v8-flags "..."` | 离屏舞台缩放、呈现与节奏、额外的 V8 参数。 |
| `--post on\|off`、`--post-look JSON` | PC 后期链，默认开启；`--post-look` 只对本次运行设置效果字段。见 [PC 后期链](#pc-后期链)。 |
| `--check-fixtures <目录>` | 绘制 `check-wgpu-project.mjs` 写出的共用像素用例。 |

在窗口中，舞台始终按窗口的物理像素绘制：960×540 的游戏在两倍密度的显示器上以 1920×1080 像素打开，窗口更大时绘制的像素更多。离屏时用 `--scale 2` 得到同样的效果：图形、图片和文字都按舞台尺寸光栅化，而不是从逻辑尺寸放大。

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

场景可以在 `desktop-scene.json` 里设置自己的效果，例如 `"post": {"bloom": 1.5, "vignette": 0.2}`，或用 `"post": false` 关闭后期链。`--post-look '{"bloom":0.8}'` 只对本次运行设置字段，`--post off` 关闭后期链。未知字段和超出范围的值都会被拒绝。运行报告的 `post` 给出所用的效果、金字塔各层的尺寸和字节数，或者后期链关闭的原因；不能渲染、混合和过滤 `Rgba16Float` 的适配器按原来的方式绘制，并报告 `"reason":"unsupported"`。后期链对整帧调色，界面也包括在内，因为帧数据包不区分界面绘制。

在开发用 Mac 上以 `--scale 2` 运行：

| 画面 | 舞台 | 平均通道变化 | 平均亮度，关 → 开 | 后期链字节数 |
| --- | --- | --- | --- | --- |
| 《雾港借火人》标题画面，第 40 帧 | 1920×1080 | 9.68 | 91.3 → 96.8 | 14,160,960 |
| 《雾港借火人》战斗，第 61 帧 | 1920×1080 | 6.37 | 75.4 → 72.3 | 14,160,960 |
| 《潮光显影》第一关，第 200 帧 | 900×1600 | 9.31 | 103.0 → 107.5 | 9,833,200 |

关闭后期链时舞台保持 8 位 sRGB：两个游戏的画面与改动前的截图逐字节相同，4,762 个像素用例探针仍全部通过。开启时，相同输入运行两次得到逐字节相同的画面。GPU 等待时间的中位数，《雾港借火人》战斗从 1.01 毫秒变为 1.05 毫秒，《潮光显影》从 0.58 毫秒变为 0.93 毫秒；1920×1080 的窗口开启后期链时，帧间隔 p50 / p99 为 16.67 / 18.48 毫秒。半浮点舞台本身每像素占 8 字节，而不是 4 字节。

默认值是在这两个游戏上选定的。用固定阈值、再按 0.75 混入五个更宽的层时，《潮光显影》浅色的月亮把夜空染成淡紫，平均亮度从 103.0 升到 122.3。改为阈值随周围亮度抬高、只保留三层之后，夜空保持深蓝，只在月亮边缘有一圈细光；《雾港借火人》的提灯和玩家灯光仍有光晕，界面文字没有。记录见 [`desktop-host-post-macos-20261220.json`](../../verification/devices/desktop-host-post-macos-20261220.json)。Windows、其他 GPU，以及每个 Wing 模板自己的效果仍待检查。

## 验证

`check-wgpu-project.mjs` 绘制与 iOS Metal 检查相同的 2D 数据包、纹理页和独立探针，第一个超出容差的探针即判失败。`verify.mjs` 在每个后端上运行这项检查，再运行参考场景；加上 `--wing-game` 时还运行一个 Wing 模板：新开局、注入触摸、从触摸写出的存档重新载入，以及一次按节奏运行以测量耗时和内存。它的 `summary.json` 不含本机路径。

运行报告把启动过程拆成各个步骤（`startupMs`），记录打开设备（`gpuOpenMs`）和创建每条管线（`pipelineMs`）的耗时；在 Windows 上还按显卡列出本进程占用的显存（`videoMemory`），不论是哪个图形接口分配的。`verify.mjs --angle-dir <目录>` 和 `--dxc-dir <目录>` 分别指定存放 ANGLE 两个库和 DXC 的目录；Windows 版宿主通过 `--library-dir` 收到它们，汇总记录每个库的大小和 SHA-256。`--dx12-compiler` 把编译器选择传给宿主。

```sh
node runtime-sdk/desktop/verify.mjs --host <egret-desktop> --esbuild ./work/desktop-bundler/node_modules/esbuild \
  --out ./work/desktop-verify --backends dx12,vulkan,gl --wing-game tidelight --tap 60:225:633
```

先用 `npm ci --prefix Wing --ignore-scripts` 安装 Wing 自己的依赖。在有独立显卡的 Windows 机器上按原样运行即可；加 `--window` 会在真实窗口中测量呈现耗时。[桌面 Runtime SDK 工作流](../../.github/workflows/desktop-runtime.yml)在托管运行器上用软件适配器运行同一脚本：D3D12 用 WARP，Windows 上的 GL 经运行器上已安装浏览器自带的 ANGLE，Vulkan 用 lavapipe，Linux 上的 GL 用 llvmpipe。

## 与浏览器对比

`compare-browser.mjs` 让同一个可移植游戏分别在宿主和浏览器中运行，并逐通道比较画面。它用来发现渲染缺陷；PC 版的目标是画面比浏览器版更好，而不是与之相同。

宿主以 `--headless --fixed-step --unpaced --post off` 运行，因为浏览器版没有后期链。浏览器页面在虚拟时钟上推进相同的帧：先触发到期的定时器，每次资源读取都扣留到宿主会投递的时刻，图片像宿主一样立即解码，一次性声音像 P0 的静音混音器一样在下一帧结束。`fixed-step.js` 让两边使用相同的 `Date` 纪元和相同种子的 `Math.random()`，每次运行都从空存档开始。`--snapshot F` 另外比较第 F 帧；每个快照都让宿主多运行一次。

```sh
node runtime-sdk/desktop/compare-browser.mjs --host <egret-desktop> --esbuild ./work/desktop-bundler/node_modules/esbuild \
  --out ./work/desktop-compare --wing-game tidelight --frames 200 --tap 60:225:633 --snapshot 30 --snapshot 120
```

给出 `--playwright <dir>` 时，工具自己打开页面，`--channel msedge` 或 `chrome` 选择已安装的浏览器；不给时，工具为每个后端打印一个地址，由人手动打开。汇总记录浏览器的适配器及其是否为回退适配器、完全相同的通道比例、相差不超过 2 级和超过 8 级的比例，以及超过 8 级的最大区域，不含任何本地路径。

2026 年 12 月 20 日，在开发用 Mac 上，以各游戏的逻辑尺寸，把 Metal 上的宿主与一个桌面应用内置的 Chromium 156 面板对比；该面板有硬件 WebGPU，WebGL2 经 ANGLE 走 Metal：

| Wing 模板，最后一帧 | 宿主与 WebGPU：相同 / 超过 8 | 宿主与 WebGL2：相同 / 超过 8 | WebGPU 与 WebGL2：相同 / 超过 8 |
| --- | --- | --- | --- |
| `tidelight`，450×800，第 200 帧 | 95.65% / 1.77% | 92.81% / 2.45% | 93.00% / 1.13% |
| `fogharbor-lamplighter`，960×540，第 480 帧 | 30.56% / 3.28% | 30.26% / 4.28% | 92.23% / 1.29% |

最初几次运行发现了对比工具的三个缺陷和宿主的一个缺陷。两个后端共用同一份存档；镜头抖动用了未设种子的 `Math.random()`；浏览器按真实时间投递读取结果，使 `fogharbor-lamplighter` 的战斗比宿主晚几帧开始。宿主中，粗体中文回退到一款韩文字体，该字体缺少的字又回退到宋体，原因是 cosmic-text 的回退只接受字重完全相同的字体，而苹方没有粗体。现在宿主用已安装的中日韩字族绘制中日韩文字段，按浏览器的顺序选择（苹方、冬青黑体简体中文、微软雅黑、Noto Sans CJK SC 等），每段按 CSS 规则取本字族中最接近的字重。

剩下超过 8 级的差异在文字上，两边的文字光栅化方式不同。`fogharbor-lamplighter` 缩放后的半透明雾层在画面大部分区域相差一到两级：原生配方移植自 iOS Metal 着色器，在线性光空间中插值纹素，浏览器渲染器则在编码值空间中插值。Windows、Edge 和 World3D 游戏尚未对比。记录见 [`desktop-host-p0-browser-macos-20261220.json`](../../verification/devices/desktop-host-p0-browser-macos-20261220.json)。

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

宿主有 13 个直接依赖和 330 个传递依赖，全平台解析共 343 个外部包，全部来自 crates.io。锁文件 SHA-256 为 `822250d176c12b5c62538960e7db9396a09f7426280ffce03049b10ca2f983f7`。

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
| windows | 0.62.2，仅 Windows，原本已经经 wgpu 引入 | MIT OR Apache-2.0 | [microsoft/windows-rs](https://github.com/microsoft/windows-rs) |

传递依赖声明的许可证：`MIT OR Apache-2.0` 157 个、`MIT` 66 个、`Unicode-3.0` 20 个、`Apache-2.0 OR MIT` 18 个、`MIT/Apache-2.0` 15 个、`Apache-2.0` 12 个、`Zlib OR Apache-2.0 OR MIT` 8 个、`MIT OR Apache-2.0 OR Zlib` 5 个、`Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT` 4 个、`BSD-3-Clause` 3 个、`Zlib` 3 个，另有 13 种表达式各不超过 2 个。每一种都提供宽松许可的选项；其中两种另可选 GPL-2.0-only 或 LGPL-2.1-or-later。V8 静态库还带入 V8（BSD-3-Clause）及其链接的代码。分发游戏时必须附上对应的许可声明；打包这些声明属于下一阶段。

## 尚未完成

- 在真实 GPU 上运行 Linux、在其他厂商的 GPU 上运行 Windows，以及在 Windows 和 Edge 上做浏览器对比。
- PC 画质档的其余部分：超采样或多重采样、文字图集按舞台密度而不是逻辑尺寸的两倍绘制、World3D 最高设置、高分辨率素材，以及每个 Wing 模板自己的后期效果。后期链目前只在开发用 Mac 上运行过。
- 检查 Windows 兼容档（wgpu GL 经 ANGLE）在 World3D 下的表现，以及在显卡只有 Direct3D 11 驱动的机器上的表现。
- 确定游戏附带的 ANGLE 和 DXC 版本及其许可声明，以及 Wing 如何提供它们：计划与宿主本身一样，在项目第一次需要时下载，各项目共用。新版本放在旧版本旁边，不替换旧版本：每个项目锁定所用的版本，开发者同意后才换到新版本，这样已发布游戏的补丁仍用相同的组件构建。导出游戏时把锁定的版本复制进游戏目录。
- 与 Dawn、以及向引擎暴露 WebGPU 接口的宿主做实测对比；本原型选择了 wgpu 和帧数据包路线，理由见上文。
- 声音、`Intl` 所需的 ICU 数据、World3D、静态图层、网络桥接与 Egret Game Server 会话、原生文本编辑、游戏手柄、Steam 服务和打包。
