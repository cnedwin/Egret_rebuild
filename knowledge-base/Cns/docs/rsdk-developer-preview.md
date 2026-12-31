# Android、iOS 和 HarmonyOS RSDK 1.4.1 构建工具包

[English](../../en/docs/rsdk-developer-preview.md) | 简体中文

RSDK **1.4.1** 是独立版本的 SDK 和构建工具包，由三个平台专用源码套件组成。Android 套件用于构建 arm64 播放器 AAR 和 Gradle 游戏工程。iOS 套件用于构建 Metal 应用并导出开发签名 IPA。HarmonyOS 套件生成适用于 DevEco Studio 的原生 ARM64 Stage 应用工程。三个套件都包含可编辑的 **Wind Pennant** 风旗示例。RSDK 套件版本独立于白鹭引擎发行系列，分发内容是源码、示例与构建工具，不是预签名应用或厂商工具链。早期 0.1.0-preview.1 为 RSDK 开发者预览版，不是浏览器引擎发行版本。

## 1.4.1 包含的内容

如果 1.4.0 的能力报告把 `native-world3d-helpers.mjs` 对 `textureStreaming3D.js` 的引用列为不支持，请换用 1.4.1 重新导出。即使 `nativeCapabilities.required` 为空数组，导出器也会检查游戏的导入。请从 `@egret/native-world3d` 获取 `TextureStreamingSettings3D`。游戏直接导入该浏览器模块时，诊断报告会标为不支持，严格模式会拒绝导出。

Wing 导出的工程包含一份 `wing-session.mjs`。请保留原件，用 1.4.1 重新导出到新目录，再运行 `runtime-sdk/examples/shared-game/prepare-browser.mjs`。浏览器对照页会启用 Wing 的界面特效，并直接绘制 3D 场景和相机视图。原生播放器仍须满足完整的几何、阴影和材质要求。

三个平台套件采用[引擎 7.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.7.0) 的源码。请核对 `kit.json` 中的 `"engineVersion": "7.7.0"` 和记录 RSDK 构建提交的 `sourceCommit`。

Wing 1.9.0 默认使用引擎 7.6.0，请保留 [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1)。Wing 1.8.0 和 1.8.1 默认使用引擎 7.5.0，请保留 [RSDK 1.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.0)。Wing 1.7.0 默认使用引擎 7.4.0，配套 [RSDK 1.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.1)。Wing 1.6.0 默认使用引擎 7.3.2，配套 [RSDK 1.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.0)。Wing 1.5.1 默认使用引擎 7.3.1，配套 [RSDK 1.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.1.1)。

请按工程实际选用的引擎版本选择套件。从 Wing 导出原生移动工程时，将 `EGRET_RSDK_ROOT` 设为目标平台套件解压后的绝对路径。若 Wing 提示版本不匹配，请切换套件，保留 `kit.json` 原样。

如果游戏把场景划分成多个区域，可从 `@egret/native-play3d-session` 导入 `createRegionHandoff3D`，异步准备数据。先调用 `focus` 选定区域，再逐帧调用 `pump`，分别限制每帧新开始准备和替换的区域数。对已选区域调用 `invalidate` 后，旧句柄在新内容挂接成功前仍可使用。

套件使用 TypeScript 7.0.2。若已有游戏仍使用 TypeScript 5.9.3，其内置 DOM 类型缺少 3D 声明引用的 WebGPU 名称。请在游戏工程中将 `@webgpu/types@0.1.69` 安装为开发依赖，并在纳入编译的声明文件开头写入 `/// <reference types="@webgpu/types" />`。这只补充类型，无需更改套件的编译器。

TypeScript 和 JavaScript 游戏都能从这个入口导入 `createTemporalAA3D`、`createAutoExposure3D` 等效果设置。Wing 原生适配层会用 `temporal-as-single-frames` 提示时域抗锯齿退回逐帧渲染，用 `screen-effect-left-out` 提示已跳过的屏幕效果。可查看 `renderer.info.features`，确认当前帧有哪些效果不可用。

运行 Wing 导出的游戏时，请查看播放器警告。地形块可切换细节层级。可见的 `MassInstances3D` 转成普通实例组，每个细节层级最多绘制 4,096 个实例（`mass-as-plain-instances`）。若出现 `mass-in-part` 警告，表示播放器已省略该层中距离最远的实例。皮肤和头发使用底层标准材质（`engine-shader-base-material`），体积雾退回距离雾（`volume-as-distance-fog`）。请在目标设备上对照画面。

### 沿用 1.3.1 的功能

原生打包工具将 `@egret/engine/display` 解析到引擎的跨平台实现，无需打包浏览器的像素回读代码。可用 `observeDisplay` 观察显示对象的生命周期。要改变绘制顺序，先对父容器调用 `setSortableChildren(parent, true)` 开启排序，再对子对象调用 `setZIndex(child, 1)` 设置深度。移动端严格打包检查允许导入这个显示模块，仍会拒绝 `@egret/engine/web/input` 等浏览器专用模块。当前原生播放器不支持快照所需的渲染目标。`createRenderTexture2D` 会在读取像素前报错，`cacheAsBitmap` 会回退到直接绘制。

构建 Android 播放器时，若公共 Maven 站点下载 V8 AAR 时返回 HTTP 403，构建工具可从清单中的另一来源下载同一归档。SHA-256 不匹配时构建停止。

### 沿用 1.3.0 的功能

- **皮肤界面。** 用 `createSkinUi` 做界面的游戏能打成安装包。按钮、列表、弹窗和输入框的位置与网页相同，密码显示为圆点。
- **占满屏幕。** 游戏写了 `fit: 'expand'` 或以 `fixed` 开头的几种方式，就占满手机屏幕，用 `game.safe` 让开刘海；窗口变化后继续运行。
- **画面一致。** 填充、渐变、发光和半透明图片的混合效果与网页一致。一帧能容纳的图形多得多，大段文字不再消失。游戏按自己要的帧率运行。
- **网页里的名字。** `document`、游戏自己画的画布、`fetch`、`WebSocket`、`localStorage` 等都可以用，多数游戏不用改代码。
- **声音。** 在 Android 和 iOS 上，音高、速度、左右和音量在播放中可以改，游戏现场合成的音效和音乐会响，音乐暂停后从原位置继续。在鸿蒙上，WAV 文件和合成的声音也是如此。
- **设备。** 用到 `navigator.vibrate`、方向与运动事件、`navigator.geolocation` 的游戏可以正常使用，打包时会自动申请所需的权限。
- **出错提示。** 应用打不开游戏，或者游戏中途停下时，会说明原因。

在 1.3.0 的验证中，两款从白鹭 5 重写的完整游戏在 Galaxy Z Fold7 和 iPhone 15 Pro Max 上核对过。鸿蒙播放器在电脑上编译和检查过，没有在真机上运行。与网页还有哪些不同，见[移动与 PC 安装包](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.4.1/knowledge-base/Cns/docs/wing-mobile-builds.md#原生播放器里的-2d-游戏和皮肤界面)。

### 沿用 1.2.1 的功能

GLES 和 Metal 现在能正确显示双面材质背面的凹凸方向。若法线贴图采用相反的绿色通道方向，原生帧会保留材质的 `invertNormalMapY` 设置。直接光照、水面折射、薄层透射和平面反射的菲涅耳计算会把余弦值限制在 0 到 1 之间。

套件中的 `wing-world.mjs` 会为超出原生帧限制的对象选择近似效果，必要时只省略该对象，保留场景的其余部分。要让已有游戏采用这项处理，请用更新后的适配层重新导出。Wing 1.7.0 及更新版本已内置更新后的适配层。使用 `objectSpace` 的自定义着色器钩子仍限浏览器。

共用游戏入口会根据宿主提供的键鼠能力和文字像素密度调整输入与图集。三个套件都带有 `browser-bundle.mjs`，可用同一份游戏入口准备浏览器对照页面。引擎的 2D KTX2 入口面向浏览器。原生纹理支持范围请按目标宿主核对。

### 桌面播放器

Windows x64、Linux x64 和 Apple 芯片 Mac 的未签名桌面播放器原型单独发行。移动端 ZIP 和 npm 包均不含桌面二进制文件。用引擎 7.7.0 导出 PC 游戏时，请先在[发行列表](https://github.com/cnedwin/Egret_rebuild/releases)中确认桌面播放器 0.3.0 可用。Wing 和完整源码都要配套 Studio 7.7.0，宿主源码摘要需与 `desktop-host.json` 一致。单独检出桌面播放器标签时，内置的 Studio 仍为 7.6.0。

用引擎 7.6.0 导出 PC 游戏时，Wing 和含 `runtime-sdk/desktop` 的完整源码都要配套 7.6.0 Studio。按[桌面播放器 0.2.1 的说明](https://github.com/cnedwin/Egret_rebuild/blob/8a6b89db44346c1eac2b6a5a87b042795aefa46b/runtime-sdk/desktop/README.zh-CN.md)核对 `desktop-host.json` 中的源码摘要，校验范围包括内嵌的 `fixed-step.js`。0.2.1 的宿主源码所在提交中，Wing 仍内置 7.5.0。Wing 1.8.x 配套[桌面宿主 0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0)，Wing 1.7.0 配套[桌面宿主 0.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.1.1)。

### 沿用 1.1.0 的功能

实例化 World3D 网格的绘制和光照与白鹭引擎 7.3.1 的浏览器渲染器一致。`InstancedMesh3D` 的 `count` 超过 `capacity`，或超过矩阵和颜色数组容纳的行数时，按实际容纳的实例绘制，此前原生帧编码器会拒绝这一帧；GPU 粒子、阴影和反射按同样的规则读取数量。GLES 和 Metal 着色器用每个实例矩阵的逆转置变换法线，非均匀缩放的实例与逐个绘制的同一网格光照一致。

从白鹭 5 迁移的项目请用 Migrate 1.2.1 或更高版本重新生成适配代码。龙骨皮片有透明留边时，Android 仍在图集子区域内采样。整页采样与 sRGB 平滑滤波仅在支持该组合的浏览器宿主上启用。

准备项目之前，将 `kit.json` 中的 `engineVersion` 与 Wing 所选引擎核对。1.4.1 套件配套白鹭引擎 7.7.0。在 iOS 上，先验证本地媒体，再测试断网和恢复联网时的按需下载。发行前需单独核查隐私声明和签名。

三个套件采用为白鹭引擎 7.7.0 准备的 World3D 源码。[便携模型构建工具](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.4.1/knowledge-base/Cns/docs/world3d-offline-lod.md)可为符合条件的静态 GLB 模型生成远景索引缓冲。支持几何驻留的播放器可在远景切换到该缓冲，拾取仍使用原网格。旧播放器保留完整网格。

Android 和 iOS 上的[自动画质](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.4.1/knowledge-base/Cns/docs/rsdk-native-full-runtime.md)依据已确认的帧区分绘制压力和游戏逻辑耗时。在支持的系统上，播放器会根据热压力自动限帧，纯 2D 游戏也会生效。稳定运行在目标 30 帧/秒的游戏可以按该节奏恢复细节。设备降温后逐步解除热限制。游戏时钟和 HUD 分辨率保持不变。

兼容的 Android 和 iOS 宿主可在内存紧张时缩小符合条件的 [ETC2 纹理](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.4.1/knowledge-base/Cns/docs/rsdk-native-compressed-etc2.md)分配，在需要高清晰度的视图中恢复原始细节。持续性能和温度仍需在目标设备上实测。HarmonyOS 沿用原有的帧率与纹理策略。

### 历史 1.0.7 收录内容

替换原生图集文字时会释放旧图片。同一页上多个标签一起更新时，即使回调隐藏了其中一个标签，其他标签仍能使用新图片。取消操作会丢弃迟到的结果。

### 历史 1.0.6 收录内容

**直接读取 WebSocket 文本。** 三个平台共用的网络客户端新增了 `receiveText()`（[#797](https://github.com/cnedwin/Egret_rebuild/pull/797)）。连接时设置 `allowText: true`，即可直接读取 UTF-8 文本，无需额外分配一份字节数组。如果队首是二进制消息，`receiveText()` 会报告 `NETWORK_TEXT_REQUIRED`，消息仍留在队首，可用 `receive()` 读取。

在 Android 和 iOS 上，下次读取时可在同一次原生调用中确认上一条文本消息。HarmonyOS 仍单独发送确认。等待确认的消息仍占用队列名额。网络层的确认表示客户端已收到消息。要判断玩家操作是否生效，请查看游戏服务端返回的操作回执。

**断线后读完队列中的消息。** Android 或 iOS 上的 WebSocket 建立连接后，若底层传输发生故障，游戏仍可依次读取并确认队列中的文本和二进制消息，随后读取才会报告 `NETWORK_SOCKET_FAILED`（[#808](https://github.com/cnedwin/Egret_rebuild/pull/808)）。例如，已进入原生队列的最终比分仍能读到。尚未送达设备的数据无法靠这一机制恢复。主动清理连接或触发策略拒绝时，待处理消息仍会被丢弃。[原生网络指南](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/native-network-production.md)

**引擎和迁移源码。** 三个套件收录的引擎源码与白鹭引擎 7.2.3 一致，包含缩放或旋转容器内滚动条滑块拖动和 World3D 粒子计时修复。Android 套件还更新了导出器使用的白鹭 5 兼容适配器。SDK 有独立的发行提交。可通过 `kit.json` 中的 `sourceCommit` 和各文件摘要核对套件来源。各平台构建命令保持不变。

### 历史 1.0.5 收录内容

Android 套件新增 `runtime-sdk/android/player/check-page-alignment.mjs`，检查 APK、AAB 或 AAR 中的 64 位原生库能否在 16 KB 内存页设备上加载；Google Play 要求以 Android 15 及以上版本为目标的应用支持 16 KB 页面。它只依赖 Node 读取文件；当库的 `PT_LOAD` 对齐小于 16 KB、`PT_GNU_RELRO` 段结束在其后仍有可写数据的 16 KB 页内，或库以不压缩方式存放在 APK 中且偏移不是 16 KB 的整数倍时，检查失败。RSDK 预览工作流对其用 Android 套件构建的播放器 AAR 和游戏 APK 运行该检查，下文的 Android 步骤也会运行它。[16 KB 页面兼容性](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.0.9/knowledge-base/Cns/docs/android-project-player.md#检查-16-kb-页面兼容性)

[1.0.5 的三个套件](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.5)收录了白鹭引擎 7.2.0 发行所用提交的引擎源码。原生宿主、构建命令和可移植游戏契约沿用 1.0.4。每个归档都记录其源码提交与文件校验值。

### 历史 1.0.4 收录内容

三个源码套件更新了共用引擎输入，包括音频混音器和浏览器 Play 兼容代码。Android 套件还更新了浏览器游戏导出器使用的迁移兼容适配器。各宿主的构建命令和可移植游戏契约沿用 1.0.3。

### 历史 1.0.3 收录内容

与 RSDK 1.0.2 相比，1.0.3 源码套件新增商业化运行稳健性防护、跨端宿主能力扩容、持久 GPU 实例化缓冲及开发者调试接入：

- **Rust FFI 异常隔离与音频混音器韧性**（[#668](https://github.com/cnedwin/Egret_rebuild/pull/668)）：在 Android JNI、iOS C ABI 与 HarmonyOS N-API 入口全面接入 `catch_unwind` 边界并消除音频锁中毒级联崩溃，防止未预期 panic 导致宿主闪退。
- **跨端网络扩容、原生压缩音频与 VSync、World3D 持久实例化及 JS Inspector 调试**（[#669](https://github.com/cnedwin/Egret_rebuild/pull/669)）：将 Android、iOS、HarmonyOS 三端有界 HTTP／WebSocket 载荷上限从 32 KiB 提升至 16 MiB；补齐 HarmonyOS 压缩音频硬解（`OH_AVDemuxer`／`OH_AVCodec`）与 `OH_NativeVSync` 硬件帧同步、iOS `AVAudioPlayer` 压缩音频播放；在 GLES3 与 Metal World3D 渲染器中引入持久动态实例 VBO；并为 Android V8、iOS JavaScriptCore 与 HarmonyOS JSVM 提供可选 JS Inspector 调试钩子。

### 历史 1.0.2 收录内容

与 RSDK 1.0.1 相比，1.0.2 源码套件收录已整合的原生运行时配置及其所需的引擎源码：

- [完整原生运行时](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.0.9/knowledge-base/Cns/docs/rsdk-native-full-runtime.md)，截至 [#657](https://github.com/cnedwin/Egret_rebuild/pull/657)：可组合的 3D 材质、光照、阴影和后处理，按宿主有界协商的着色器、原生文字、裁剪、分层 UI、声明式视图及原生交互。保留独立能力检查、资源预算及平台特有边界。
- [Android 离屏美术与游戏音频传输](https://github.com/cnedwin/Egret_rebuild/blob/1f1d9511ac14e6235d4cc876a17891ced4215ed6/knowledge-base/Cns/docs/rsdk-native-offscreen-canvas.md)，[#658](https://github.com/cnedwin/Egret_rebuild/pull/658)：有界栅格化原作程序化美术、游戏音频暂停／恢复及可选的较大语义树。这些是 Android 宿主能力，不是通用 Canvas2D 或 DOM 模拟层。
- [Android 原生自适应渲染](https://github.com/cnedwin/Egret_rebuild/blob/1f1d9511ac14e6235d4cc876a17891ced4215ed6/knowledge-base/Cns/docs/rsdk-native-adaptive-rendering.md)，[#660](https://github.com/cnedwin/Egret_rebuild/pull/660)：可选自适应帧调度、静态 2D 缓冲精确复用、V8 栅格及贴图二进制传输、精简流式几何所有权、限定范围诊断和可选文字线性采样。已有工程清单维持原默认行为，实测结果与局限见该指南。

套件仍为源码分发，不包含签名 APK、IPA 或 HAP、商业游戏素材、私有签名材料或厂商工具链。原生编译、模拟器结果、物理设备验收、商店审批和实测性能分别核对；不能将浏览器的所有特性一概视为所有原生设备支持，请以各宿主的明确能力配置为准。

## 获取工具包

此前的[GitHub 发行 `rsdk-v1.0.1`](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1)保留三个不可变平台 ZIP 与校验清单。11 月 30 日公共读回复核了 `@egret/rsdk` 和 `@egret/rsdk-build-tools` 的 `latest=1.0.1`、GitHub Packages 对应的两个包、三个套件校验及 Android 套件解包／源码校验，均已通过。

[RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) 已从 [源码提交 `71c28af3`](https://github.com/cnedwin/Egret_rebuild/commit/71c28af3879af344e8972d10157f67c8e36d04f1) 发行，并于 2026年12月1日（UTC）在 GitHub、公共 npm 与 GitHub Packages 完成核验。[RSDK 1.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.3) 已于 2026年12月2日（UTC）从 [源码提交 `dc9bbc03`](https://github.com/cnedwin/Egret_rebuild/commit/dc9bbc039115f377434a94340444ec12519c7f12) 正式发行，全部 10 项发行附件以及 GitHub Packages 两个对应包（`@cnedwin/egret-rsdk@1.0.3` 与 `@cnedwin/egret-rsdk-build-tools@1.0.3`）均已完成空工程安装核验；公共 npm `@egret/rsdk@1.0.3` 与 `@egret/rsdk-build-tools@1.0.3` 已在公共 npm 提供。[RSDK 1.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.4) 已于 2026年12月8日（UTC）从 [源码提交 `e300d91f`](https://github.com/cnedwin/Egret_rebuild/commit/e300d91f4523a156f65f11978a3c67c97a7be62f) 发行，含 10 项发行附件；2026年12月10日的公共 npm 读回显示 `@egret/rsdk` 与 `@egret/rsdk-build-tools` 的 `latest=1.0.4`。发行产物验证不等同于新一轮签名应用真机或商店验收。

RSDK 1.0.8 从提交 [`621de691`](https://github.com/cnedwin/Egret_rebuild/commit/621de6912fe15ab8b1f11d34c89b8bc71210e73e) 构建。GitHub 上 10 个发行附件的 SHA-256 均已核对。源码归档包和启动工具包已分别通过 [npm](https://github.com/cnedwin/Egret_rebuild/actions/runs/49114858728) 和 [GitHub Packages](https://github.com/cnedwin/Egret_rebuild/actions/runs/49114185648) 的安装验证。

### 安装 1.4.1

GitHub 发行附件、公共 npm 和 GitHub Packages 分别发布。请先确认所选渠道已有 1.4.1。若要使用下方的 `egret-rsdk` 命令，只需安装对应渠道的 build-tools 包，它会安装同版本的 SDK。

- 从 [rsdk-v1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1) 下载三个平台归档和 `SHA256SUMS`。
- 使用公共 npm 时，运行 `npm install --save-exact @egret/rsdk@1.4.1` 安装源码归档，或运行 `npm install --save-exact @egret/rsdk-build-tools@1.4.1` 安装启动工具。
- 使用 GitHub Packages 时，在工程 .npmrc 中添加 `@cnedwin:registry=https://npm.pkg.github.com`，使用具有包读取权限的账号完成认证，然后运行 `npm install --save-exact @cnedwin/egret-rsdk@1.4.1` 安装归档，或运行 `npm install --save-exact @cnedwin/egret-rsdk-build-tools@1.4.1` 安装启动工具。

SDK 包内的 `kits/` 目录包含三个平台 ZIP，包根目录提供 `SHA256SUMS`。运行启动工具需要 Node.js 26.7.0 和 PATH 中的 Python 3（Windows 下为 `python`，Unix 下为 `python3`）。安装 build-tools 后，在工程目录运行以下命令。

```sh
npx --no-install egret-rsdk list
npx --no-install egret-rsdk verify android
npx --no-install egret-rsdk extract android ./android-kit
```

按需选择 `android`、`ios` 或 `harmonyos`，解压输出必须是新目录。启动工具负责列出、校验和解压源码套件，不负责构建或安装应用、配置设备、安装厂商工具链或签名应用。解压后使用所选平台套件的构建脚本和说明继续操作；也可以按下文直接手工校验和解压 Release ZIP。

## 在本地生成源码套件

安装 Git、Python 3 和 Node 26.7.0，进入引擎仓库并切换到要测试的版本，然后在 Bash 中执行下列命令。打包器读取已提交的文件，将三个平台 ZIP 和 `SHA256SUMS` 写入一个新的本地目录。若该版本已通过 CI，可将 ZIP 的 SHA-256 与 **RSDK developer preview** 工作流摘要对照。原生 CI 在线只保留校验值和测试结果。[工作流记录](https://github.com/cnedwin/Egret_rebuild/actions/workflows/rsdk-preview.yml)

```bash
python3 runtime-sdk/preview/pack.py --revision HEAD --out ../rsdk-preview-delivery
cd ../rsdk-preview-delivery
```

## 校验并打开套件

接收方可直接从含有 ZIP 和校验文件的目录开始，按平台选择 `PLATFORM=android`、`PLATFORM=ios` 或 `PLATFORM=harmonyos`。在同一个终端继续执行相应平台的步骤。首次安装需要能访问软件包仓库。

```bash
shasum -a 256 -c SHA256SUMS
PLATFORM=ios
OUT="$(mktemp -d)"
mkdir "$OUT/kit"
unzip -q "egret-rsdk-$PLATFORM-1.4.1.zip" -d "$OUT/kit"
cd "$OUT/kit"
node runtime-sdk/preview/verify.mjs
npm install --global pnpm@11.25.0 --ignore-scripts
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix "$OUT/bundler" --no-save --ignore-scripts esbuild@0.28.2
BUNDLER="$OUT/bundler/node_modules/esbuild"
if [[ "$PLATFORM" != harmonyos ]]; then
  RSDK_PREVIEW_PLATFORM="$PLATFORM" node --test runtime-sdk/examples/preview-game/preview.test.mjs
fi
GAME="$OUT/preview-game"
GAME_NAME="Wind Pennant"
ANDROID_ID=org.egret.example.preview
node runtime-sdk/examples/preview-game/prepare.mjs "$GAME"
```

安装依赖之前，源码校验命令会对照 `kit.json` 检查解压后的文件。示例准备脚本在本地生成蒙皮模型，并将可玩的工程写入 `$GAME`。打包自己的游戏时，把 `GAME` 指向包含 `project.json`、游戏模块和清单资源的工程目录。三个宿主可以在各自的原生能力范围内共用 `openGame(host)` 实现和游戏资源。Android 入口负责将该实现注册到播放器。[跨平台游戏接口](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/native-portable-project.md)

## 准备完整版《风雪山神庙》

打包《风雪山神庙》需要安装 JDK 17，并将 `JAVA_HOME` 指向该 JDK。在已解压的套件中检出与预览版 CI 一致的游戏提交。游戏提供该版本的源码锁，准备脚本逐项校验规则、章节、存档代码、模型、音乐、音效和许可声明，再生成两端共用的原生工程。58 项具名资源包含由原始模型转换的五个角色模型。

```bash
GAME_REVISION=8b7db2a36a58499020aa93fe11bbedb29f96dffe
DEMO="$OUT/ported-games"
git init -q "$DEMO"
git -C "$DEMO" remote add origin https://github.com/cnedwin/PortedGamesEgret.git
git -C "$DEMO" sparse-checkout set SnowTemple
git -C "$DEMO" fetch --depth 1 --filter=blob:none origin "$GAME_REVISION"
git -C "$DEMO" checkout --detach FETCH_HEAD
test "$(git -C "$DEMO" rev-parse HEAD)" = "$GAME_REVISION"
GAME="$OUT/snowtemple"
GAME_NAME="风雪山神庙"
ANDROID_ID=org.egret.example.snowtemple
node "$DEMO/SnowTemple/tools/prepare-native.mjs" "$PWD" "$GAME"
node runtime-sdk/examples/snowtemple/check-full-project.mjs "$GAME" "$DEMO/SnowTemple"
```

继续使用新的 `GAME` 执行下面 Android 或 iOS 平台的步骤。真机验收时，进入章节并选课打到第二波，退后台再返回，然后冷启动，核对波次、已选课卷和角色状态。继续完成首领的两个阶段，通关后进入挑战模式。原作规则和资源通过 RSDK 原生输入、渲染和音频接口运行。HarmonyOS 的完整章节支持情况见[独立宿主能力说明](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md)。

## 构建 Android APK

安装 JDK 17、Gradle 8.11.1、rustup 和 Android SDK 命令行工具。将 `JAVA_HOME` 和 `ANDROID_HOME` 设为对应的安装目录，在构建机上接受所需的 Android SDK 许可。示例使用精简 V8 和 arm64-v8a，最低 API 29，目标 API 36。AAR 构建器下载指定的 Javet 运行时并校验 SHA-256。Gradle 首次构建时会获取 Android 构建插件和依赖。

```bash
export RUSTUP_TOOLCHAIN=1.100.0
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target aarch64-linux-android
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$ANDROID_HOME" \
  'platforms;android-36' 'build-tools;35.0.0' 'ndk;27.2.12479018'
node runtime-sdk/android/player/build-aar.mjs --v8-profile trimmed --jdk "$JAVA_HOME" \
  --ndk "$ANDROID_HOME/ndk/27.2.12479018" --out "$OUT/player.aar"
node runtime-sdk/android/player/create-app.mjs --project "$GAME" --verify-delivery-inputs \
  --aar "$OUT/player.aar" --esbuild "$BUNDLER" --id "$ANDROID_ID" \
  --name "$GAME_NAME" --out "$OUT/application"
gradle -p "$OUT/application" assembleDebug
APK="$OUT/application/build/outputs/apk/debug/EgretGame-debug.apk"
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify "$APK"
node runtime-sdk/android/player/check-page-alignment.mjs "$OUT/player.aar" "$APK"
```

最后一条命令读取 AAR 和 APK 中的 64 位原生库；若有库无法在 16 KB 内存页设备上加载，检查失败。

保留本地生成的 `$OUT/player.aar`，以便在相同套件版本和构建输入下再次使用。修改游戏后，可直接将该 AAR 和新的输出目录传给 `create-app.mjs`。

在手机上测试时，从 `adb devices` 选择设备序列号，赋给 `DEVICE`，先用 `adb -s "$DEVICE" shell pm list packages` 核对临时应用标识尚未被占用。如已存在，换用新的标识以保留原有应用和存档。执行 `adb -s "$DEVICE" install "$APK"`，然后从启动器打开游戏。接入已有应用时，应使用该应用自己的标识和签名。Android 发布指南说明了发行 APK、AAB 的签名和覆盖升级步骤。[Android 发行签名](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/android-project-player.md)

## 在 Mac 上构建并安装到 iPhone

安装带 iOS SDK 的 Xcode、Python 3、CMake 3.24 或更新版本和 rustup。部署目标为 iOS 16.4。下面的模拟器构建无需签名身份。CI 使用 Xcode 26.2。

```bash
export RUSTUP_TOOLCHAIN=1.100.0
sim_target=aarch64-apple-ios-sim
[[ "$(uname -m)" == arm64 ]] || sim_target=x86_64-apple-ios
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target "$sim_target,aarch64-apple-ios"
node runtime-sdk/ios/prepare.mjs --project "$GAME" --esbuild "$BUNDLER" --out "$OUT/scene"
bash runtime-sdk/ios/build.sh simulator "$OUT/build" "$OUT/scene"
```

在 iPhone 上启用开发者模式，通过 Xcode 配对。使用自己团队为该设备注册的专用测试应用标识。在 Mac 的钥匙串中安装对应的 Apple Development 签名身份和私钥，并在 Mac 上安装开发描述文件。将 `APPLE_TEAM_ID`、`EGRET_BUNDLE_ID` 设为自己的团队和应用标识。从 `xcrun devicectl list devices` 找到这台 iPhone 的标识，赋给 `DEVICE`。安装前用 `xcrun devicectl device info apps --device "$DEVICE"` 核对临时游戏和计划使用的 UI 测试 runner 标识均未被占用。如有同标识应用，配置新的标识以保留原有应用和存档。每次打包都使用新的输出目录。

```bash
python3 runtime-sdk/ios/package-game.py --project "$GAME" --esbuild "$BUNDLER" \
  --team-id "$APPLE_TEAM_ID" --bundle-id "$EGRET_BUNDLE_ID" --out "$OUT/device"
mkdir "$OUT/install"
ditto -x -k "$OUT/device/export/"*.ipa "$OUT/install"
xcrun devicectl device install app --device "$DEVICE" "$OUT/install/Payload/EgretPlayer.app"
xcrun devicectl device process launch --device "$DEVICE" "$EGRET_BUNDLE_ID"
```

保存被测 IPA 和 `$OUT/device/package-receipt.json`。打包器对归档和导出的应用分别校验开发权限、签名证书、arm64 可执行文件和游戏资源，并记录 IPA 摘要。本预览版的 iOS 分发范围是在已注册设备上安装开发包。通过 TestFlight 或 App Store 分发需要单独完成发行签名和上传验证。

## 构建商用 HarmonyOS HAP

在 Windows 上安装含 HarmonyOS SDK 的 DevEco Studio，并在 HarmonyOS NEXT 手机上授权 USB 调试。源码套件包含 Stage、JSVM 和共用 Rust 构建输入。配置专用测试应用标识，签名材料保存在本地。以下命令使用默认位置的 DevEco 安装目录。

```bash
DEVECO="/path/to/DevEco Studio"
HARMONY_ID=org.egret.example.pennant
export RUSTUP_TOOLCHAIN=1.100.0
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target aarch64-unknown-linux-ohos
node runtime-sdk/harmonyos/prepare.mjs --project "$GAME" --verify-delivery-inputs --bundle "$HARMONY_ID" \
  --name "$GAME_NAME" --esbuild "$BUNDLER" --out "$OUT/harmony"
cd "$OUT/harmony"
node build.mjs --hap --deveco "$DEVECO"
```

生成的未签名 HAP 用于构建检查。在商用设备上安装时，将设备注册到自己的开发团队，通过 DevEco Studio 为生成的工程配置自动签名。构建时显式选择本地签名配置名称，例如 `node build.mjs --hap --deveco "$DEVECO" --signing-config default`。签名包位于 `entry/build/default/outputs/default/entry-default-signed.hap`，可以通过 DevEco Studio 或 SDK 的 HDC 工具安装。保留工程的应用标识及本地 .sign 材料，便于下次构建。

HarmonyOS 套件的 CI 会准备实际游戏并交叉构建 Rust ARM64 静态库。商用 HAP 的链接、签名和安装需要厂商 SDK 与实体设备，这个工作流的通过不能直接作为真机验收。[HarmonyOS 宿主构建和能力范围](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md)

源码套件还携带较大的《灯影·闹天宫》固定游戏准备工具，与 Android 共用章节适配器。本地开发签名的 HarmonyOS 7 HAP 在 Pura 70 Ultra 实体手机上验证了第一幕开场，包括触屏移动、Spine 姿态、击打训练木人、暂停和同进程前后台恢复。这不等同于全部章节、音频、冷启读取战绩或性能验收。使用指定的外部游戏版本及具有使用许可的字体，参照[游戏准备步骤和真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md#准备灯影闹天宫2d-游戏)。

## 在各平台验收同一个游戏

1. 横屏启动 Wind Pennant，找到摆动的双骨骼风旗、中文位图标签「风向」、循环亮起的琥珀色指示灯和底部控制栏。首次安装启动时，滚动条显示 CALM。
2. 点击左侧按钮暂停，再点击一次继续。点击中间按钮跳到固定的抬起姿态并暂停。核对屏幕出现 PLAY，并且第三盏灯持续亮起。
3. 将右侧滚动滑块拖到最右侧，确认出现 GALE，记录当前画面。按 Home 后回到游戏，再仅终止游戏并用相同的应用标识冷启动。核对 GALE、PLAY、第三盏灯和风旗抬起姿态均已恢复，点击左侧按钮继续游玩。
4. 先保存观察记录或截图，失败或中断时也执行清理。Android 使用 `adb -s "$DEVICE" shell am force-stop "$ANDROID_ID"` 终止临时游戏，复查 `adb -s "$DEVICE" shell pidof "$ANDROID_ID"` 没有返回 PID，再用 `adb -s "$DEVICE" uninstall "$ANDROID_ID"` 卸载。在 `adb -s "$DEVICE" shell pm list packages` 中确认该完整标识已经消失。本次若还安装了临时测试 runner，对其执行相同的清理。
5. iOS 使用 `xcrun devicectl device info processes --device "$DEVICE"` 找出本次临时游戏和测试 runner 的进程，对仍在运行的 PID 执行 `xcrun devicectl device process terminate --device "$DEVICE" --pid "$PID"`，再列出进程复核。对每个本次安装的临时应用标识执行 `xcrun devicectl device uninstall app --device "$DEVICE" "$BUNDLE_ID"`，最后用 `xcrun devicectl device info apps --device "$DEVICE"` 按完整标识确认已卸载。如果测试改变了设备方向，恢复原方向。两款游戏均执行上述清理。
6. HarmonyOS 用 `hdc list targets` 确认测试设备。核对临时应用已安装后，用 `hdc -t "$DEVICE" shell aa force-stop "$HARMONY_ID"` 终止该应用。重新启动以核对保存的进度，然后再决定是否卸载该专用测试应用。

示例覆盖预制中文字图、UI 按钮和滚动输入、2D 序列控制、预处理蒙皮模型以及上层透明四边形 HUD。系统文本编辑和输入法、iOS 通用 Spine 播放、3D HUD 高级效果以及 Android 的扩展场景光照均超出这个跨平台样例的验收范围。

## 来源和许可声明

预览套件包含共用验收示例源码及其模型生成器。完整游戏请从独立的游戏仓库检出指定版本，将游戏资源和生成的测试安装包留在本地构建目录。请保留游戏及播放器随附的许可证和声明。套件的第一方代码和 Wind Pennant 示例使用 Apache-2.0。播放器构建时会附上渲染谓词库和所选 Android 运行时的适用声明。签名私钥由应用所有者管理。

Android 源码包含便携图像辅助、通用网络及引擎入口别名、原生 PCM JNI 传输和灯影便携准备工具。实测配置及限制见[签名 Android 游戏与硬件验收](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/runtime-sdk-android-parity.md)及 [Android 音频契约](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/runtime-sdk-android-portable-audio.md)。
