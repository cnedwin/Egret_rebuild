# 核心能力与剩余工作

[English](../../en/docs/core-progress.md) | 简体中文

## 当前版本与待验事项

各款工具独立发行，升级前请核对[发行列表](https://github.com/cnedwin/Egret_rebuild/releases)和所用安装渠道。若尚无 Wing 1.10.0，请继续使用 [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0)，配套引擎 7.6.0 和 RSDK 1.3.1。更早的项目可继续使用 [Wing 1.8.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.8.1)，配套引擎 7.5.0 和 RSDK 1.3.0，或使用 [Wing 1.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.7.0)，配套引擎 7.4.0 和 RSDK 1.2.1。预览记录和设备验收范围见下文。

| 指南 | 从哪里开始 |
| --- | --- |
| [白鹭引擎 7.7.0](release-archives.md) | 用 [`create-egret`](https://www.npmjs.com/package/create-egret/v/7.7.0) 建项，或给现有项目添加 [`@egret/guide`](https://www.npmjs.com/package/@egret/guide/v/7.7.0)。[指南](agent-guide.md#不使用-wing-的离线项目)支持离线查询。 |
| [Egret Wing 1.10.0 源码](wing-mobile-builds.md) | 12 款离线模板使用引擎 7.7.0 的标准 Studio 版本，默认不含可选的 `display` 模块。原生移动导出请用 RSDK 1.4.1，依赖浏览器接口的离线游戏可选 H5。Windows 完整安装包内置 EGS 0.8.5，应用内更新保留已安装的 CLI、构建助手和离线 EGS 服务端。 |
| [RSDK 1.4.1](rsdk-developer-preview.md) | 适用于引擎 7.7.0。引擎 7.6.0 请用 [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1)。引擎 7.5.0 请用 [RSDK 1.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.0)，7.4.0 请用 [RSDK 1.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.1)，7.3.2 请用 [RSDK 1.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.0)，7.3.1 请用 [RSDK 1.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.1.1)。 |
| [白鹭桌面播放器 0.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.3.0) | Windows x64、Linux x64 和 Apple 芯片 Mac 的未签名原型。World3D 场景可选用 [WebGPU](world3d-pc-webgpu.md)。用 `keyFocused` 只向有焦点的播放器窗口发送按键。引擎 7.6.0 继续用 [0.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.1)，7.5.0 用 [0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0)。 |
| [白鹭游戏服务器（EGS）0.8.5](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.5/GameServer/README.zh-CN.md) | 固定桌号可连续开局，裁判不占座。支持跨主机调度、备用入口重连和集群监控。客户端和新工程使用引擎 7.7.0。引擎 7.6.0 项目请保留客户端 0.8.4。 |
| [龙骨 7.1.2](https://github.com/cnedwin/Egret_rebuild/blob/bones-v7.1.2/Bones/README.zh-CN.md) | 可独立播放骨骼动画，也可通过 Mesh2D 挂载。安装指南已更新为搭配白鹭引擎 7.4.0。 |
| [Egret Migrate 1.7.1](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/README.zh-CN.md) | 用 [`auto`](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/AUTO.zh-CN.md) 将白鹭 5 或 Cocos Creator 3.8 的 2D 游戏重写成引擎 7.7.0 工程。编程 Agent 写代码，工具逐屏对照新旧游戏。也可分步运行 `study`、`rewrite` 和 `review`。要原样运行白鹭 5 游戏，请用 `port`。 |

选择目标平台时，以下三项仍需留意。

- [统一游戏入口 #640](https://github.com/cnedwin/Egret_rebuild/issues/640)。[入口与能力检查](rsdk-shared-game-entry.md)已实现。[Fold7 实测](rsdk-native-adaptive-rendering.md)覆盖三款游戏的指定场景。其余游戏与宿主组合仍需真机验证，包括 iOS 和 HarmonyOS。
- [原生实例化 #641](https://github.com/cnedwin/Egret_rebuild/issues/641)。[#669](https://github.com/cnedwin/Egret_rebuild/pull/669) 为 GLES3 和 Metal 增加了持久实例缓冲。[后续验收](rsdk-native-instancing.md)仍需在真机上使用相同场景和输入，对比像素、绘制次数、传输量、耗时和内存。
- [混合场景 #92](https://github.com/cnedwin/Egret_rebuild/issues/92)。[#664](https://github.com/cnedwin/Egret_rebuild/pull/664) 在 Windows Edge 上验证了 20 个 Spine 角色与 200 个序列动画的图形恢复。完整混合场景仍需在指定设备上核对生命周期、帧耗时和输入响应。

## 2026 年 11 月 30 日历史回顾

以下各节保留当时的结果、限制和计划。文中的“当前”和“开放”均以这次核对记录为准。

2026 年 11 月 30 日对照主干 [d0b183fa](https://github.com/cnedwin/Egret_rebuild/commit/d0b183fa12103e6d9213e7a0474f51a82f2cb9e3) 核对实现状态。本次实现状态审阅早于同日的 [7.0.4 GitHub 发行](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4)；注册表可用性独立核对。 本文覆盖公共引擎、开发工具和各端运行时。发行文件、包版本和安装方法见[发行指南](release-archives.md)。

## 团队现在可以交付什么

浏览器是当前覆盖面最广的目标。游戏可组合 2D 动画角色、滚动 UI、原生文字编辑与 World3D。Runtime SDK（RSDK）已支持 Android、iOS 和 HarmonyOS 的选定原生配置及本地打包，三端均有真实设备证据。老游戏团队可将业务代码迁到白鹭 7，也可保留原版 5.3 模块，用 Android 播放器运行。仍需验收实际交付的游戏、资产、宿主服务与发行过程。[游戏展示站](https://cnedwin.github.io/PortedGamesEgret/) · [RSDK 各平台指南](runtime-sdk.md) · [迁移指南](旧工程迁移.md)

| 领域 | 已有实现 | 仍缺失的能力或验收 |
| --- | --- | --- |
| 显示与渲染 | 熟悉的显示对象、坐标、显式命中几何和不可变捕获；有序 WebGPU／WebGL2 共享路径、相邻准备／合批、纹理页、有界缓冲／目标复用、Alpha 遮罩、可分离模糊、沿用 Egret 名称的[混合模式](blend-modes.md)、颜色矩阵、发光、投影和描边[滤镜](filters.md)、作为显示对象的[视频](video.md)及[可选 WebGL2 图层缓存](webgl2-executor-contract.md#可缓存的-2d-图层) | 更广泛的设备与宿主、屏幕呈现耗时及完整功能参考；Canvas 文字和图像提供者继续使用 |
| 资源与构建 | 清单接入、资源租约、取消和 PNG／图集／序列帧／字体的构建与缓存复用。三种 Spine 构建器分别接收图集、JSON 骨骼和有大小限制的二进制骨骼导出物。[Spine 内容管线](spine-content-ingress.md) | 更多纹理与压缩变体、授权的编辑器导出物和独立参考图。11 月真机报告覆盖指定 mipmap 与双页 Spine 用例。[设备记录](november-browser-hardware.md) |
| 动画 | 显式 Engine 时间、Tween、兼容序列替换和共享渲染器上的可选 Spine 播放。独立播放器支持轨道、队列、组合皮肤和有限播放次数。已支持 RESET 和有界跳转／重放，播放保留替换覆盖选定的进行中混合。 | 独立的选定版本参考、导出器变体及组合动画真机生命周期验收。 [#213](https://github.com/cnedwin/Egret_rebuild/pull/213) · [#218](https://github.com/cnedwin/Egret_rebuild/pull/218) · [#219](https://github.com/cnedwin/Egret_rebuild/pull/219) |
| UI | 托管布局、变高列表与行焦点、主题／皮肤代次、特效和弹出层／模态层。示例已结合语义投影接入开关、选项组、滑条、标签页、进度条、下拉和多选。 | 选定近期控件、视图和缩放已有双后端真机观测；更广控件类型、辅助技术和完整大场景验收仍待测。[UI 语义](ui-semantics.md) |
| 文字与字体 | 只读 CanvasKit／SkParagraph 段落、最终行双向排版、换行、对齐／行数限制、多样式、已提交命中／选区／插入点几何及受管字体切换、可选原生单／多行编辑与配对浏览器字体 | 独立文字／字体／墨迹参考、成本及其他宿主／输入法资格仍开放。选定 Android 原生宿主的真人中文输入已在 [#89](https://github.com/cnedwin/Egret_rebuild/issues/89) 单独记录。 |
| 输入 | 兼容旧鼠标 API、可选多触点路由、键盘／逻辑焦点、响应式示例、移动／动作状态、悬停／滚轮、成组键盘焦点，以及驱动同样按键的[手柄](gamepad.md) | 选定 Fold7 浏览器双触点手势及原生宿主真人中文输入通过；更广的实体输入、其他输入法、剪贴板和辅助技术验收仍开放。 |
| 2D 世界 | [相机和视差](camera-2d.md)、按区块绘制的[正交 Tiled 地图](tilemap.md)、[粒子](particles.md)、[位图字体](bitmap-font.md)，以及带传感器、沿墙滑动、距离关节和绳索的[物理系统](physics-2d.md)。 | 角动力学、连续碰撞、等距地图导入和图块动画播放仍待实现。 |
| 声音 | [可选的浏览器 2D 混音器](audio.md)支持计入预算的已解码声音、流式长音乐、发声位、带渐变的单首音乐及命名音量；RSDK 各宿主另有原生音频服务 | 浏览器听感及完整原生宿主／音频档位须分别验收。Fold7《灯影·闹天宫》第一幕真人听感通过，未逐项评分、未确认输出路由或测量声学指标。[原生音频记录](runtime-sdk-android-parity.md) |
| 3D | [可选 World3D](world3d.md)提供独立 WebGL2／WebGPU 渲染器，以及 glTF 实例、光照阴影、后处理、蒙皮、变形和文字。物理预览包含形状扫掠、组合刚体、分片求解和玩法辅助组件。 | 后端功能与验收范围见契约。更广资产、设备与性能资格及统一 2D／3D 创作流程仍待交付。 |
| Play 与 AI 智能体 | 单次调用的 [Play](play.md) 与 [Play3D](play3d.md)、[单文件](single-file.md)、[智能体接口索引](https://github.com/cnedwin/Egret_rebuild/blob/main/llms.txt)和无头浏览器玩法检查器。选定示例在 Fold7 的两个浏览器后端均已通关和重开。[真机记录](november-browser-hardware.md) | 统一原生游戏入口、实体输入以及更广设备／持续性能资格仍开放。浏览器宿主 API 不自动存在于原生 VM。 |
| Android RSDK | 裁剪 V8、Rust GLES3 播放器与本地签名 arm64／目标 API 36 APK、AAB。Fold7 实测选定 Spine／UI、带贴图 GLB 驾驶、《风雪山神庙》及《灯影·闹天宫》路径；后续原生探针通过普通透明混合（v8）、有界 GLSL 片元程序（v9）、一个平面反射目标（v10）、受控 HTTPS／WSS 和真人中文输入／听感检查。[原生能力对齐](runtime-sdk-android-parity.md) · [构建与交接](android-migration-build-kit.md) | 目前集中于一款实体设备；原生实例化、完整 Water3D、更多材质／后处理及浏览器宿主 API 对齐仍开放。发布前需验证其他设备性能、客户自行构建及实际渠道／服务。 |
| 原版白鹭 5 的 Android 打包 | 同一个 RSDK 用八个 5.3 标签运行了图集／EUI 样例。真实 5.3.10 工程的 Release APK 打开原登录界面，接受系统文字输入，进入选服并在重启后恢复输入。[兼容实测](original5-atlas-verification.md) · [原工程实测](android-migration-build-kit.md) | 提供的构建没有可连接的服务端，缺一张渠道图片，按已有源码编译了 935 个已声明皮肤中的 929 个。完整联网玩法、渠道回调及其他 5.x 工程仍需验证。 |
| iOS RSDK | JavaScriptCore／Rust／Metal，独立 EGR2–EGR6、带基础色／法线／金属度粗糙度材质及蒙皮的流式不透明 3D、EGR2 3D HUD、包内资产、私有存档及原生音频。开发签名 iPhone 15 Pro Max 已验证七个样例、高级 2D 和《风雪山神庙》原生适配。[iPhone 实测](iphone-safari-device-batches.md) · [游戏回执](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/ios-snowtemple-full-game-20261129.json) | 原生网络／编辑器服务、广义高级 3D 光照／HUD、透明、自定义片元、反射、真人听感及更多机型／系统／性能资格仍开放。模拟器与真机证据分开。 |
| HarmonyOS RSDK | ArkTS Stage/XComponent、JSVM、EGL/GLES3、原生独立 EGR2–EGR6、驻留／流式 3D、可选扩展光照／阴影和透明 HUD、有界资源读取、栅格文字、私有存档、编辑器、PCM 音频及可选 HTTPS／WSS。开发签名 HAP 已在 Pura 70 Ultra（HarmonyOS 7）运行《风雪山神庙》和《灯影·闹天宫》的选定玩法。[真机回执](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmony-release-games-20261130.json) · [鸿蒙指南](runtime-sdk-harmonyos.md) | OpenHarmony API 20 未签名产物与商用 HAP 实跑的范围不同。Android v8–v10 特效、严格 WSS 重定向隔离、更广音频／输入法、设备矩阵及持续性能仍开放。 |
| 跨平台便携原生配置 | [同源码触控方块](native-portable-project.md) 的三份生成脚本输出完全相同的 EGR2 数据；独立 Android 移交工具包与 Fold7 签名 APK 操作通过。 | 其他原生图形及宿主能力依平台而异；裸 VM 一致不等于实体设备验收。 |
| 小游戏宿主 | 微信可导出本地 WebGL2 工程。[微信](wechat-minigame.md) | 微信开发者工具和客户端真机待验，抖音仍规划。 |
| 工程与迁移工具 | 已有版本化快照与事务、浏览器内编辑工程、Egret Migrate、首次有效操作与重开的试玩验证。联网卡牌旧作的原版与迁移版分别使用相同的本地服务端实现完成五个回合，命令、扣血、胜负和下一局发牌一致。[迁移指南](旧工程迁移.md) · [迁移工具](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.zh-CN.md) | 对照在 Windows 软件 WebGL2 完成，限于双人玩法。各张卡牌、技能、原版动态桌面皮肤及手机实操仍待覆盖。下一局有客户端退出后，原服务端发生清理错误。通用自动转换、集成编辑器和 Agent 扩展商店仍为产品目标。 |

## 游戏内容兼容范围

| 素材或操作 | 已验证的范围 | 上线前需要核对什么 |
| --- | --- | --- |
| Spine 4.3 角色换装与播放替换 | 可选适配层使用 Core 4.3.13。指定场景的保留播放状态替换已在 Windows Edge 与 Galaxy Z Fold7 Chrome 的 WebGPU、WebGL2 上验证。 | 按功能矩阵核对实际导出版本、图集页、轨道混合和恢复。编辑器导出的独立姿势和像素参照仍待补齐。[动画生命周期](https://github.com/cnedwin/Egret_rebuild/issues/86) |
| 声明 `pma: true` 的 Spine 图集 | 在 Windows Edge 157（RTX 5090 Laptop）和 Fold7 Chrome 157（Adreno 830）的 WebGPU、WebGL2 四组中，自制的 32 × 32 双插槽画面均与本组的非预乘参照逐字节相同。重叠像素为 RGBA (117, 0, 160, 192)，将同一预乘页故意声明为非预乘时，读数变为 (57, 0, 160, 192)。清理后资源组和活跃 setup 均归零。 | 数值夹具已验证。编辑器导出的独立参照、更多美术素材、采样和混合组合仍待验收。[Spine 图形](https://github.com/cnedwin/Egret_rebuild/issues/85) |
| 单行与多行文本编辑 | Fold7 上的三星键盘 5.9.40.75 在 WebGPU 上产生英文组合输入，在 WebGL2 上提交了九键拼音候选词“你好”。拼音预编辑过程发生在键盘内。 | 其他键盘、iOS 组合输入、真人选择或取消候选词及无障碍使用仍需分别验证。[Android 编辑器实测](android-native-text-editing.md) |
| 菜单、控件与播报 | Windows Edge 和 Fold7 Chrome 的专项检查覆盖了两个后端的浏览器无障碍树和指定交互。 | 读屏导航、实际朗读的文字及顺序仍需使用辅助技术的人试听确认。[控件与无障碍](https://github.com/cnedwin/Egret_rebuild/issues/90) |

## 验证更新 — 2026-11-16

- **浏览器 PNG。** iPhone 16 Pro Max 的 Safari 27.2 在《灯影·闹天宫》原版复现 PNG 启动错误。修复版通过 WebGL2 和 WebGPU 的游戏启动、普通 PNG 和清单最小用例。结果覆盖固定对照和选定样本的解码像素。 [引擎修复](https://github.com/cnedwin/Egret_rebuild/pull/341) · [iPhone 证据](https://github.com/cnedwin/Egret_rebuild/pull/342)
- **World3D 计时。** Windows Edge 的固定场景对照在无绘制的空查询中也测到 WebGL2 计时尖峰。仅凭查询读数不足以归因到阴影或主画面渲染。 [计时对照](https://github.com/cnedwin/Egret_rebuild/pull/340)
- **换装工作室。** [#91](https://github.com/cnedwin/Egret_rebuild/issues/91) 选定的混合场景操作、工程取消与重试及图形恢复已在 Windows 和 Fold7 通过。[#55](https://github.com/cnedwin/Egret_rebuild/issues/55) 与 [#92](https://github.com/cnedwin/Egret_rebuild/issues/92) 继续按独立口径验收性能，更多硬件覆盖由 [#289](https://github.com/cnedwin/Egret_rebuild/issues/289) 跟进。[设备与场景矩阵](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/outfit-studio/README.zh-CN.md#当前混合场景验证)

## 当前图形与设备验证 — 2026-11-14

此节保留 11 月 14 日机位与负载的原始结果。较新的浏览器实测覆盖 Windows 和 Fold7 的选定 2D／3D 场景，包括画廊首开。[11 月真机验收与 7.0.2 画廊结果](november-browser-hardware.md)

SharedFrame2D 是当前唯一的 2D 帧路径。示例通过 `captureSharedFrame` 使用共享 WebGPU 或 WebGL2 Host。原 Canvas Host、早期 WebGPU Host 及 scene3d 原型宿主均已退役，Canvas 文字和图像提供者继续使用。World3D 提供独立的可选渲染器，支持的画布分层与屏幕层合成见其契约。换装工作室的 `/1` 组件路径通过 SharedFrame2D 绘制两块平面背景。`/2` 混合路径将不透明 World3D 画布置于透明 SharedFrame2D 覆盖层下方。早期含 3D 背景的记录对应已退役宿主。 [#180](https://github.com/cnedwin/Egret_rebuild/pull/180) · [#182](https://github.com/cnedwin/Egret_rebuild/pull/182) · [#187](https://github.com/cnedwin/Egret_rebuild/pull/187)

| 范围 | 已记录证据 | 仍需验收 |
| --- | --- | --- |
| 2D 渲染 | 历史软件渲染对比保留 57 个场景的像素基线。已合入的合批暂存修复在 Windows 验证了四组前后像素完全一致。短时 20,000 个位图全移动负载的 WebGPU／WebGL2 rAF p95 在 Windows Edge 从 195.8／55.6 降至 50.0／41.7 毫秒，在 Galaxy Z Fold7 Chrome 从 400.4／133.4 降至 50.2／66.7 毫秒。 | 更广设备、恢复和持续场景仍待验收。此基准在 Fold7 上没有可用的 WebGL2 GPU 计时结果。 [#185](https://github.com/cnedwin/Egret_rebuild/pull/185) · [#187](https://github.com/cnedwin/Egret_rebuild/pull/187) · [#190](https://github.com/cnedwin/Egret_rebuild/pull/190) · [#198](https://github.com/cnedwin/Egret_rebuild/pull/198) · [#199](https://github.com/cnedwin/Egret_rebuild/pull/199) |
| 桌面帧节奏 | 早期 E20 与 SharedFrame2D 诊断各采集 12 秒，分别观察到 1,083 和 800 次容量停顿。每次均有两次提交等待原生回调，队列栅栏的回调最后到达。 | 沿用原正式阈值与结果。当前追踪未将 GPU 执行完成关联到单个 JavaScript 栅栏。 [#55](https://github.com/cnedwin/Egret_rebuild/issues/55) |
| Android 与 iPhone | Fold7 的前序混合场景未达到 100 毫秒触摸响应目标。当前 World3D 独立示例在 Fold7 上用两个后端验证了 CDP 双触点缩放、Android Home 后返回及干净停止。前序 Rally 检查覆盖 120 帧 WebGL2。iPhone 15 Pro Max 的 Safari 复现了负数指针标识导致的路由失败。修复后，Outfit Studio 在两个后端各收到 100 次自动化按钮点击，全部触发动作。[iPhone 实测](iphone-safari-device-batches.md) | 真人触摸、混合场景的完整性能预算、辅助技术可用性及更多生命周期场景仍待验收。 [#89](https://github.com/cnedwin/Egret_rebuild/issues/89) · [#90](https://github.com/cnedwin/Egret_rebuild/issues/90) · [#92](https://github.com/cnedwin/Egret_rebuild/issues/92) · [#179](https://github.com/cnedwin/Egret_rebuild/pull/179) |
| 画布原生文字输入 | 独立适配层在 Windows Edge 157（RTX 5090 Laptop）与 Galaxy Z Fold7 Chrome 157（Adreno 830）上每个后端均通过三项用例。三星原生键盘实际弹出，可视视口从 813.7 缩至 423.2 CSS px。文字通过 CDP 输入。在后续 iPhone Safari 真机测试中，原生键盘在产品编辑器中成功提交了单行文本和含换行符的多行文本。[iPhone 编辑器测试](iphone-safari-device-batches.md) | 真人中日韩组合输入、候选确认及取消，以及桌面 Firefox 和 Safari 的编辑器仍待验证。 [#89](https://github.com/cnedwin/Egret_rebuild/issues/89) · [#195](https://github.com/cnedwin/Egret_rebuild/pull/195) |
| 托管原生编辑器 | Windows Edge 与 Fold7 Chrome 各完成 12 轮打开与结束，每个后端六轮，交替覆盖原生单行和多行字段。Fold7 每轮实际显示和收起软键盘，可视视口从 487.2 恢复到 813.7 CSS px。关闭正在编辑的页面时，两个后端均释放原生节点、编辑器租约、已加载字体和段落缓存。 | 原生剪贴板、更广输入法、真人操作和辅助技术继续单独验收。 [#89](https://github.com/cnedwin/Egret_rebuild/issues/89) · [#90](https://github.com/cnedwin/Egret_rebuild/issues/90) |
| World3D | 独立浏览器 Worker 在 Windows Edge 与 Fold7 Chrome 上分别通过远程物理修复的三项用例。布娃娃和载具在两个设备的浏览器中分别通过两项 API 用例。前序 Rally 阴影统计与软件渲染物理场景各有独立记录。 | [#169](https://github.com/cnedwin/Egret_rebuild/issues/169) 记录已合入的五项修复。更广玩法、设备性能及 GPU 计时仍待验收。 [#168](https://github.com/cnedwin/Egret_rebuild/pull/168) · [#179](https://github.com/cnedwin/Egret_rebuild/pull/179) · [#201](https://github.com/cnedwin/Egret_rebuild/pull/201) · [#202](https://github.com/cnedwin/Egret_rebuild/pull/202) |
| 混合验收 | 旧 X-D60/1 和 X-MTouch/1 保留含 3D 背景的负载及未达标记录。当前平面 2D 组件的 WebGPU／WebGL2 完成帧间隔 p95 的三个五秒窗口中位数在 Windows 为 26.0／26.4 毫秒，在 Fold7 为 61.2／91.3 毫秒。已合入的旋转重排修复在 Edge 和 Fold7 真机的两个后端均通过背景像素检查。 | #236 的打开工程用例已在 Windows 和 Fold7 通过限定验证。X-D60/2 已在 Windows Edge 的两个后端通过限定合成、键盘、阻塞导入取消与重试和分层丢失恢复检查。Windows WebGPU 还在导入请求阻塞期间恢复了背景层。Fold7 X-MTouch/2 最终横屏检查覆盖 CDP 触控、取消重试及两层丢失，系统竖屏覆盖对齐、合成像素与输入；前一候选另有完整竖屏检查。#92 保留原阈值、历史未达标结果及完整正式验收。 [#91](https://github.com/cnedwin/Egret_rebuild/issues/91) · [#92](https://github.com/cnedwin/Egret_rebuild/issues/92) · [#200](https://github.com/cnedwin/Egret_rebuild/pull/200) |

/2 全脏对照定位了 Spine 几何构造开销。WebGPU／WebGL2 的应用完成帧间隔 p95 在 Windows Edge 降至 21.1／24.3 毫秒，在 Fold7 Chrome 降至 54.6／61.0 毫秒，四组均仍高于 16.7 毫秒。Fold7 在 #255 参考构建中完成了每个后端十轮主动触发的图形丢失与恢复。 [M4.2 测量范围](m4-core-acceptance-plan.md#混合场景帧间隔诊断--2026-11-14)

### UI 与消费者真机进度

Windows Edge 和 Fold7 Chrome 在源码树 `906895d9` 上分别通过 13 个示例、两个硬件后端的共 26 项聚焦检查。采集包含浏览器无障碍树、原生完成帧回读及受控鼠标或触摸。Windows 原完整套件保留 75／93 结果。定向复验确认了树形标记内部实色、按 DOM 实收增量的滚轮消费，以及指针离开前步进器悬停帧的精确像素。集成 UI、读屏语音、真人输入、Firefox 和 Safari 继续开放。 [#90](https://github.com/cnedwin/Egret_rebuild/issues/90)

Windows Edge 和 Fold7 Chrome 均通过同一份已安装打包消费者的两个后端。保留播放进度的 Spine 替换在两个设备的每个后端均通过原有九项断言。Fold7 的 Spine 截图采用整数物理像素放大，区分了原采样颜色和合成插值。 [#86](https://github.com/cnedwin/Egret_rebuild/issues/86) · [#93](https://github.com/cnedwin/Egret_rebuild/issues/93)

## 可选 World3D — 2026-11-13

[#147](https://github.com/cnedwin/Egret_rebuild/pull/147) 合入独立渲染器。[#148](https://github.com/cnedwin/Egret_rebuild/pull/148) 和 [#149](https://github.com/cnedwin/Egret_rebuild/pull/149) 扩展材质、场景、纹理和碰撞。[#151](https://github.com/cnedwin/Egret_rebuild/pull/151) 新增折射、光照贴图、景深、合批、文字几何体、变换操纵器及物理能力。[#152](https://github.com/cnedwin/Egret_rebuild/pull/152) 新增功能展厅，扩展 CPU 回归负载、阴影准备和碰撞路径。

[#154](https://github.com/cnedwin/Egret_rebuild/pull/154) 到 [#159](https://github.com/cnedwin/Egret_rebuild/pull/159) 新增角色控制、压缩资源解码、导航、地形与反射、蒙皮人群及场景特效。Windows Edge 通过全部 24 个 WebGL2／WebGPU 固定场景对比和软粒子深度专项检查。此前 Android Chrome 真机证据覆盖示例呈现及两个后端的指定屏幕效果、顶点钩子和斜投影。功能展厅另有 WebGL2 软件渲染记录。各后端和设备的具体覆盖范围见 [World3D 契约](world3d.md)。

[#161](https://github.com/cnedwin/Egret_rebuild/pull/161) 扩展地形和水面、蒙皮人群及特效。Windows Edge 通过 25 个固定 WebGL2／WebGPU 离屏对比，包含体积雾，并通过两个后端的软粒子深度检查。流式地块与水下雾效所有权由独立无头回归验证。地形示例交互、更广设备及正式性能验收仍开放。

自动实例化合并符合条件的网格绘制，仍可逐个拾取网格。稠密网格拾取使用包围盒层级，部分逐帧操作减少了内存分配。所列性能数据来自单台开发机器。 [#163](https://github.com/cnedwin/Egret_rebuild/pull/163)

物理检查点新增形状扫掠、组合刚体、滑动关节、弹簧、接触报告与果冻视觉形变，并扩展静态刚体层级、面接触、成组休眠、分片求解和高速刚体扫掠。随后增加布娃娃、街机式载具、绳索、布料和消息端口物理客户端。对应 PR 记录在使用软件渲染的无头 Chromium 中分别通过 26 和 27 个固定 WebGL2／WebGPU 对比。该批远程物理测试使用 MessageChannel 和 Node 工作线程。后续 Worker 和设备检查见上表，更广玩法与性能仍待验收。 [#169](https://github.com/cnedwin/Egret_rebuild/issues/169) [#166](https://github.com/cnedwin/Egret_rebuild/pull/166) · [#167](https://github.com/cnedwin/Egret_rebuild/pull/167) · [#168](https://github.com/cnedwin/Egret_rebuild/pull/168)

## Windows 合并门禁 — 2026-11-13

代码路线在 Windows 上并行执行独立检查作业和四个测试分片。路线作业选择适用的检查，汇总作业要求各项结果通过。#164 合并前的最终托管工作流从创建到完成用时 13 分 12 秒，最慢分片运行 12 分 33 秒。耗时仅对应这次工作流及其执行机分配。 [#164](https://github.com/cnedwin/Egret_rebuild/pull/164) · [托管运行记录](https://github.com/cnedwin/Egret_rebuild/actions/runs/43294257120)

## 固定混合场景 — 2026-11-08

原换装工作室检查点运行了 X-D60/1 与 X-MTouch/1，包含 6,000 个创作节点、八个双轨 Spine、80 个序列帧实例及 50,000 条虚拟目录。桌面两端的各状态均采集五个窗口。全脏同步阶段耗时 p95 为 WebGPU 74.0 毫秒、WebGL2 87.8 毫秒。该数据用于定位帧耗时，正式全引擎 CPU 仍待测，完成帧间隔未达到目标。Android Chrome 真机在每端采集 100 次受控触摸响应，并验证实际键盘、旋转与 Home 返回。两端响应 p95 为 412.4 与 383.6 毫秒，目标为 100 毫秒。正式生命周期、真人输入与 iPhone 项仍待验收。[固定场景证据](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/outfit-studio/fixed-verification-summary.json)

## 固定场景的共享裁剪 — 2026-11-11

两个共享渲染后端在标准裁剪矩形完全包含多边形时复用已规范化的顶点。预算仍按原路径计入几何谓词和顶点元组比较。实际相交或预算无法一次扣除时，沿用既有裁剪路径。

同一 X-D60/1 场景在前台 Edge 预热 5 秒，每个状态采集三个 5 秒窗口。静态与全脏的 Host p95 分别为 WebGPU 34.4 → 17.6、39.5 → 19.2 毫秒，WebGL2 40.9 → 22.6、42.0 → 27.0 毫秒。正式 X 计时和设备目标继续验收。[M4 验收计划](m4-core-acceptance-plan.md)

## 固定场景的 Spine 网格构造 — 2026-11-11

共享几何工厂通过预先捕获的原生数组构造方法一次生成并冻结密集数值数组。数据复制、范围校验、精度和实例身份规则沿用现有契约。Spine 角色继续使用同一公开几何接口。

同一全量变更的 X-D60/1 场景在前台 Edge 做短时对照。动画阶段 p95 在 WebGPU 上为 39.6 → 10.2 毫秒，在 WebGL2 上为 47.4 → 9.7 毫秒。完成帧间隔 p95 分别为 68.7 → 42.5 和 83.0 → 47.1 毫秒。两端各预热 5 秒并采集三个 5 秒窗口，完成帧间隔仍高于正式目标。[M4 验收计划](m4-core-acceptance-plan.md)

同一部 Android 真机运行 X-MTouch/1 时，动画阶段 p95 在 WebGPU 上为 51.1 → 11.6 毫秒，在 WebGL2 上为 68.1 → 11.7 毫秒。完成帧间隔 p95 分别为 112.8 → 68.9 和 132.3 → 77.2 毫秒。Host p95 分别从 23.0、42.1 升至 29.6、43.7 毫秒。这是 USB 供电下顺序采集的短时对照，正式手机帧率和触摸响应目标仍待验收。

## 精简桌面参考场景增量 — 2026-11-08

原换装工作室检查点通过同一个 Engine 组合两个独立控制的 Spine 角色、序列帧、带原生重命名的托管 UI 及不透明 3D 背景。配色候选复用 Spine RESET 与共享 Host 准备流程。导出的快照重新打开后保留稳定 ID 和创作值。每个后端通过十项检查，覆盖字体拒绝、拖出原行再释放、替换失败、重试及退出清理。[换装工作室](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/outfit-studio/README.zh-CN.md)

[#204](https://github.com/cnedwin/Egret_rebuild/pull/204) 已交付浏览器内打开工程，沿用现有工程事务，并保持角色稳定 ID、顺序和版本固定值。后续 [#236](https://github.com/cnedwin/Egret_rebuild/pull/236) 处理配色往返切换和取消边界。最后一个使用初始配色组的角色替换后，释放该组。工程开始提交后，打开按钮禁用至首帧结束。Windows Edge 两后端各通过十项。Fold7 Chrome 使用浏览器文件对象和 X-MTouch/1 档位，两后端各通过五项。

六次本地回环冷启动观测中，WebGPU 和 WebGL2 的传输分别为 28.91 MiB 和 28.73 MiB。浏览器记录三份字体 16.36 MiB，CanvasKit WASM 8.20 MiB。当前桌面到首个可交互帧的中位数分别为 885 ms 和 744 ms。正式压缩、限速及设备配置仍由 #92 验收。

## 弹出层与模态层增量 — 2026-11-07

M3.4 新增[根级弹出层与模态层](ui-layers.md)、分阶段发布、裁剪锚点、嵌套关闭、指针屏障、逻辑焦点包含及原生编辑暂停。现有表单整合详情、重命名与返回，共享既有资源。完整控件、手势、语义投影和设备与辅助技术验收仍归 #90，本增量不实现由其他贡献者负责的触摸工作。

M3.4 手机补充验证在两个共享后端观察32项当前设备断言，修复回退焦点自动激活输入和系统旋转丢失组合文本。见[层级证据](ui-layers.md)，首次锁屏拒绝及真实失败均保留。其他设备／输入法、语义及完整 M3.4／M4 仍待完成。

## 原生编辑增量 — 2026-11-07

M3.3 提供可选原生 input／textarea 编辑，复用已提交文本／选区／组合状态、段落／UI 发布、配对字体和行／资源生命周期。最终桌面批次每后端通过固定 21 项及响应式八项；三星实际软键盘观察与最终准确源码的 Android 生命周期检查分别记录在 [Android 补充验证](android-native-text-editing.md)。桥接器修复取消后的终止组合回调，响应式表单在宽度切换时退役独立界面 Scope。其他输入法／设备、系统剪贴板、无障碍、完整工作包及 M1.2 继续开放；触摸分工和固定夹具不变。

## 已实现包与入口

仓库有四个基础包和一个显式可选 Spine 包。这是实际工作区，不是远期目录提案。

| 包 | 当前责任与入口 |
| --- | --- |
| @egret/contracts | 不依赖其他产品包的共享契约与资源记录 |
| @egret/runtime | 无宿主依赖的显示、事件、Scope、资源及文字／输入／UI 状态；仅依赖 contracts |
| @egret/engine | 公开装配、时钟、资源、UI／动画协调及显式浏览器后端；依赖 runtime／contracts |
| @egret/project | 工程事务及选定内容／导入工具；依赖 contracts 和已声明解析器 |
| @egret/spine | 可选第一方资产／播放器／显示／RESET 整合，采用官方 Core 4.3.13；依赖公共白鹭边界及单独许可的运行库 |

默认 Engine 导入不初始化 Spine、3D、段落 WASM 或原生虚拟机。[实际包结构](工程技术架构与项目结构.md)、包清单和公共入口契约定义可用名称。计划中的 CLI／编辑器／原生包不是已安装产品。

当前使用契约：

- [共享渲染](shared-render-profile-contract.md)、[WebGL2](webgl2-executor-contract.md)、[资源恢复](resource-recovery-contract.md)和[共享 UI 特效](shared-ui-effects.md)。
- [构建到运行时内容](content-build-pipeline.md)、[多页图集](multipage-atlas-content.md)和[字体资源／代次](font-resource-generations.md)。
- [Spine 资产／播放／显示](spine-content-ingress.md)、[Spine RESET](spine-reset-slot.md)、[序列控制](sequence-controls.md)和[序列 RESET](序列动画RESET替换.md)。
- [托管 UI](ui-data-panel.md)、[多样式段落](paragraph-styled-runs.md)、[已提交文字几何](paragraph-text-geometry.md)、[字体／布局控制](paragraph-layout-controls.md)和[主题](ui-theme-generations.md)。
- [多触点输入](multi-pointer-input.md)、[键盘／焦点](keyboard-focus-input.md)、[移动／动作控件范围](m3-ui-text-input-plan.md)和[响应式示例](mobile-examples.md)。
- [World3D](world3d.md)、[工程事务](工程事务核心合同.md)和[旧工程迁移范围](旧工程迁移.md)。

独立的可选集成包提供 Tiled／TMX 工具、2D 物理、浏览器音频与存档、ZIP 资源、KTX2 检查及 RGBA8 解码和多语言，各能力都有显式入口。

## 现有工作包

十一个 M2–M4 工作包中，九个仍开放。M3.1 [#87](https://github.com/cnedwin/Egret_rebuild/issues/87) 和 M4.1 [#91](https://github.com/cnedwin/Egret_rebuild/issues/91) 已按声明负载完成验收，不代表父里程碑收口。以下仅按增量实际验收范围记录。

| 工作包／Issue | 已交付基础 | 剩余结果／协调责任 |
| --- | --- | --- |
| M2.1／[#83](https://github.com/cnedwin/Egret_rebuild/issues/83) | PNG、多页图集、序列、字体与 Spine 图集／JSON／二进制骨骼构建已接入运行时资源组。 | 纹理变体、授权编辑器导出物与更广的生产素材资格／内容维护者 |
| M2.2／[#84](https://github.com/cnedwin/Egret_rebuild/issues/84) | 独立 Spine 实例、轨道／队列、皮肤、有限播放及序列控制；基于有界历史的[分阶段跳转](spine-seek.md)，在原创夹具上带物理时与直接运行相等 | 完整合格语义、独立的物理参考和检查点／动画维护者 |
| M2.3／[#85](https://github.com/cnedwin/Egret_rebuild/issues/85) | 显式 egret-shared-linear/1 下的共享 Spine 几何 | 完整附件／裁剪／双色／混合／采样参考／渲染维护者 |
| M2.4／[#86](https://github.com/cnedwin/Egret_rebuild/issues/86) | 可编辑 20-Spine／200-序列示例、RESET、兼容序列状态保留、选定恢复，以及保留播放的 Spine 替换在 Windows 和 Fold7 上的限定验证 | 组合动画生命周期与预算验收／资源动画维护者 |
| M3.1／[#87](https://github.com/cnedwin/Egret_rebuild/issues/87) | 托管布局、稳定键虚拟化、锚点、焦点／定位、字体／主题整合及 Windows WebGPU／WebGL2 五万条变高列表原生编辑重排夹具 | [#544](https://github.com/cnedwin/Egret_rebuild/pull/544) 后验收并关闭；输入法、无障碍与正式帧时仍由各自任务验收。[结果](https://github.com/cnedwin/Egret_rebuild/issues/87#issuecomment-7231703364) |
| M3.2／[#88](https://github.com/cnedwin/Egret_rebuild/issues/88) | 只读多样式文字、几何和字体代次 | 必需独立参考及 provider 成本／恢复资格／文字维护者 |
| M3.3／[#89](https://github.com/cnedwin/Egret_rebuild/issues/89) | 触点路由、[悬停与滚轮](pointer-hover.md)、键盘／焦点、行整合及原生单／多行纯文本编辑；Android RSDK 的选定实体 Fold7 真人中文输入 | 网页 IME、其他键盘／宿主、真人鼠标／手写笔／触控板、剪贴板及无障碍资格／输入宿主维护者 |
| M3.4／[#90](https://github.com/cnedwin/Egret_rebuild/issues/90) | 遮罩／模糊、主题、社区移动／动作状态，[悬停、开关、多选一、范围、滚动和文本框状态](ui-controls.md)及[它们的常用按键](ui-controls.md#按键)，以及[语义树及其浏览器投射](ui-semantics.md)，它跟随[托管列表的行](ui-semantics.md#托管虚拟列表)，并描述[它的盒与层](ui-semantics.md#托管-ui-的盒与层)。一个[设置界面](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-settings/README.zh-CN.md)把这些与主题、文本框、托管列表和模态层放在一起，另有一个[下拉选择](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-dropdown/README.zh-CN.md)把弹出层锚定在滚动列表的一行上，[带进度条的标签页](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-tabs/README.zh-CN.md)也有了相应的角色。此后又有行菜单、多行选择、带朗读消息的按步数量、作为网格的行囊、可排序的表格和树；[全部界面见索引](ui-examples.md) | 整合场景中的遮罩与模糊组及设备恢复、U 夹具、手势，以及真实辅助技术会话／UI 维护者与现有触摸贡献者 |
| M4.1／[#91](https://github.com/cnedwin/Egret_rebuild/issues/91) | 可编辑换装工作室、打开导出工程、重试、混合合成及六组 Windows／Fold7 后端／横竖屏验收 | [#543](https://github.com/cnedwin/Egret_rebuild/pull/543) 后验收并关闭；真人输入、正式混合性能和完整生命周期由 [#92](https://github.com/cnedwin/Egret_rebuild/issues/92) 继续验收。[结果](https://github.com/cnedwin/Egret_rebuild/issues/91#issuecomment-7231519001) |
| M4.2／[#92](https://github.com/cnedwin/Egret_rebuild/issues/92) | 固定桌面恢复、Android 组件证据及共享裁剪／几何构造的短时对照 | 完整混合生命周期、性能和必需设备验收／性能平台维护者 |
| M4.3／[#93](https://github.com/cnedwin/Egret_rebuild/issues/93) | 浏览器单文件、npm 格式模块、可编辑入门工程和[干净工程检查](clean-consumer.md)。早期归档已有 Windows 和 Fold7 的限定消费者验证。 | 当前发行归档的浏览器与硬件验证、首次可交互耗时、独立真人演练及完整交接／发布维护者 |

角色表示责任，不代表人员配置或自动分派志愿者。保留既有触摸／控件贡献边界，其余工作消费对应接口。

## 继续开放的证据

M1.1–M1.5 工程已集成，[#55](https://github.com/cnedwin/Egret_rebuild/issues/55) 在 [#560](https://github.com/cnedwin/Egret_rebuild/pull/560) 后验收并关闭。固定 Windows D60 正式测试覆盖 15 对、30 个前台时窗：加权帧间隔 p95 为 4.3／4.3／9.8 ms，目标 16.7 ms；包含准备与提交的宿主 p95 为 0.8／1.0／3.2 ms，上限 4 ms；全脏 Engine CPU p95 为 5.1 ms。独立 GPU／生命周期证据及早期失败项均保留。混合场景、移动设备及其他宿主预算仍按各自负载验收。实测提交 `47c5659df0d7`。[D60 桌面成对实测](incremental-frame-preparation-evidence.md) · [结构化实测记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/d60-shared-frame-final-20261128.json)

[Android 报告](android-device-validation.md)记录了有限 WebGPU／WebGL2 组件、生命周期与受控恢复，包括 #129 字体注册示例修正和 #130 新增十二个诊断／生命周期用例。历史约 41.4 ms 回调触发条件未复现；精确堆／后备存储观察不能证明物理内存或通用零泄漏验收。已撤回的错误目标启动报告不是 Engine 回归。

X-MTouch/2 已在 Fold7 的每个后端分别完成 100 次场景生命周期。此前每个后端各有十次实际设备丢失，补测分别丢失两个画布后的恢复画面一致。WebGL2 的 30 分钟运行完成清理；早期 WebGPU 长跑保留外层清理异常。帧时与输入预算、iPhone／输入法／读屏，以及授权 Spine 内容仍各自验收。[混合场景记录](m4-core-acceptance-plan.md)

11 月 30 日，M0 的[新人演练 #52](https://github.com/cnedwin/Egret_rebuild/issues/52)与[场景、授权及设备验收 #54](https://github.com/cnedwin/Egret_rebuild/issues/54)均处于开放状态，各自只影响对应的验收结论。技术演练和[已合入的文档修正](https://github.com/cnedwin/Egret_rebuild/pull/76)已有记录，独立新贡献者的真实上手体验仍需单独验收。参见[首次贡献指南](getting-started.md#完整演练首次贡献)。

## 下一开发阶段

优先建设可复用的原生游戏入口及能力诊断，避免每款游戏另建宿主适配。[社区游戏库 d0e3e2a7](https://github.com/cnedwin/PortedGamesEgret/tree/d0e3e2a7fd3683af1646480c60233fcad5bd26b1) 静态源码复核覆盖 24 款游戏（10 款 World3D）；23 款使用浏览器 DOM、19 款使用 Canvas2D、16 款使用 Fetch，10 款 3D 中 9 款涉及实例化、全部涉及 Bloom。此数据仅说明源码使用，不代表运行验收。因此统一宿主 API、原生实例化和高频材质／特效有较大覆盖价值，未排期的发行后工作由 [#640：统一原生入口](https://github.com/cnedwin/Egret_rebuild/issues/640)、[#641：原生实例化](https://github.com/cnedwin/Egret_rebuild/issues/641)和 [#289](https://github.com/cnedwin/Egret_rebuild/issues/289)跟踪，不是 7.0.4 发行门禁。既有 M2–M4 验收标准保持不变，优先独立游戏交接、更多硬件、创作者输入及动画参考验收。[Android 项目交接](android-migration-build-kit.md) · [工程计划](工程规划.md)

桌面帧节奏与换装工作室的整场景预算分别验收。桌面 D60 已收口；评估混合场景时复用前述生命周期结果；剩余帧时、GPU 计时和真人输入各自使用对应负载。[已验收桌面帧节奏 #55](https://github.com/cnedwin/Egret_rebuild/issues/55) · [混合场景 #92](https://github.com/cnedwin/Egret_rebuild/issues/92) · [设备实测 #289](https://github.com/cnedwin/Egret_rebuild/issues/289)

## 历史记录

[更新日志](../CHANGELOG.md)、子系统证据及[复盘基线中的旧进度页](https://github.com/cnedwin/Egret_rebuild/blob/f869b3733366d1fea0c71adba2cdc3ea03fe7ba1/knowledge-base/Cns/docs/core-progress.md)保留原预览截止、计数、失败、散列及后续修复。本次整理改变呈现方式，不改变执行结果；来源、上游许可和贡献署名留在原记录中。

## 11 月 27 日真机补验

11 月 27 日集中补验近期屏幕适配、视图、触摸手势、标签、文字回退和 World3D 材质/LOD 的真机缺口。32 个 PR 的验收清单区分硬件观测、工具测试、原失败和平台限制。正式性能及真人/设备专项验收仍按原口径。 [真机观测及剩余范围](november-27-claude-hardware.md).

## 11 月 29 日真机补验

[11 月 29 日真机验收](november-29-claude-hardware.md)覆盖冻结主干 `fdf5783f` 上近期合并的 21 个 PR。Windows、Fold7 与 iPhone 在两个硬件后端验证缓存图层、输入／叠加层和密集标签消费者；Worker 网格接管校验保守包围体，WebGL2 可选图层程序现纳入启动与恢复就绪。报告保留原始失败和工具专属检查，真人操作与正式持续性能另行验收。
