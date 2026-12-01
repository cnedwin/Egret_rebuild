# Egret Runtime SDK

[English](../../en/docs/runtime-sdk.md) | 简体中文

2026 年 11 月 30 日在 7.0.4 发行时核对主干 [d0b183fa](https://github.com/cnedwin/Egret_rebuild/commit/d0b183fa12103e6d9213e7a0474f51a82f2cb9e3)。下列为源码及限定真机结果，不代表每种引擎归档包含所有配置或与浏览器完全等价。[RSDK 1.0.2 源码工具包](rsdk-developer-preview.md)独立版本化，历史 [RSDK 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1) 保持不可变。见[当前能力](core-progress.md)及[发行指南](release-archives.md)。发行后的源码新增[统一游戏入口](rsdk-shared-game-entry.md)、[有界原生实例化](rsdk-native-instancing.md)及[原生混合材质](rsdk-native-mixed-materials.md)以及[完整原生运行时](rsdk-native-full-runtime.md)；这些已整合配置纳入从 [源码提交 `71c28af3`](https://github.com/cnedwin/Egret_rebuild/commit/71c28af3879af344e8972d10157f67c8e36d04f1) 构建的独立 [RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) 源码套件，不追溯修改旧版归档，编译和真机验收仍分别核对。

便携 EGR2 和完整 E3D1/E3D2、可选 E3D5 蒙皮及 E3D7 分批几何配置的 Android、iOS、HarmonyOS 导出共用同一份游戏入口。资产和宿主服务按平台准入，能力更丰富的播放器并不自动跨平台。导出时由打包器选择宿主服务。项目若直接使用 DOM、浏览器图形上下文或目标平台缺少的系统服务，导出器应指出依赖所在位置与所需能力。现有 TypeScript 包 `@egret/runtime` 保留原有职责，原生 SDK 单独维护二进制接口和兼容范围。

用同一游戏定义、显式浏览器／原生服务和严格打包前能力报告见 [统一游戏入口](rsdk-shared-game-entry.md)。三端共用的 2D 及带贴图、深度测试的 3D 游戏入口及导出方式见 [跨平台原生游戏指南](native-portable-project.md)；更丰富的 Android AAR、导出与 Activity 接入见 [Android 游戏项目播放器指南](android-project-player.md)。

内嵌 PNG 或 JPEG 的蒙皮 GLB 可离线转换为三端通用资源。草料场首战中，林冲与刀手同屏；在驻留预算内，不变的武器和角色几何每代渲染表面只需传一次。游戏可取消或重试分块读取，并由 Scope 释放模型。[模型打包指南](native-portable-model.md)

## 五个平台的发布路径

| 目标 | 构建产物 | 宿主与首轮验收 |
| --- | --- | --- |
| Android | AAR 及生成的 Gradle 工程，本地签名 arm64 APK／AAB，目标 API 36 | Fold7 已运行选定《风雪山神庙》《灯影·闹天宫》路线、带贴图 GLB 驾驶／录像，EGR2–EGR6 及有界扩展光照／阴影。Android v8／v9／v10 支持普通 Alpha 混合、有界 GLSL 自定义片元和单平面反射；受控 HTTPS／WSS 及真人中文输入／听感通过各自限定验收。当前 E3D9 显式实例化与 E3DA 共用混合材质源码已有 Windows 与 Fold7 限定结果；自动实例化、更广材质组合、通用着色器／Water3D 和浏览器完整等价仍开放。[实例化](rsdk-native-instancing.md)[对齐与游戏实测](runtime-sdk-android-parity.md) · [v9](runtime-sdk-native-custom-fragment.md) · [v10](runtime-sdk-native-planar-reflection.md) · [网络](native-network-production.md) |
| iOS | Xcode 工程构建模拟器及 arm64 设备产物；开发签名真机安装 | JavaScriptCore／Rust／Metal，独立 EGR2–EGR6、索引／蒙皮／驻留／流式不透明 3D（含有界法线与金属度／粗糙度贴图）、EGR2 3D HUD、包内资产、私有存档及原生音频。实体 iPhone 15 Pro Max 已运行七个样例、高级 2D 与《风雪山神庙》原生适配。当前 E3D9 源码新增显式 Metal 实例化，E3DA 在同一简单场景中新增普通刚性 Alpha 混合网格；这些配置的实体设备验收、广义光照／阴影、高级 3D HUD、v8–v10 特效、原生网络／编辑器服务及更广设备验收仍待完成。[实例化](rsdk-native-instancing.md)[真机记录](iphone-safari-device-batches.md) · [游戏回执](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/ios-snowtemple-full-game-20261129.json) · [构建与验证](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md) |
| 原生鸿蒙 | 生成 arm64 Stage/DevEco 源码工程、OHOS Rust 静态库及厂商 HAP 构建入口。 | 宿主支持独立 EGR2–EGR6、静态及蒙皮 3D 和几何驻留，以及可选共用 GLES 光照、阴影和透明 HUD。支持有界分块读取、原生图片文字、PCM 音频及可选 HTTPS/WSS。JSVM 将帧交给 XComponent/NativeWindow、EGL/GLES3 和共用的 Rust 渲染器。应用私有存档采用原子替换。公开的 OpenHarmony API 20 构建将已编译的 ArkTS、arm64 原生宿主和游戏资源打入未签名 Release HAP。开发签名商用 HAP 已运行《风雪山神庙》《灯影·闹天宫》选定玩法，并在 Pura 70 Ultra（HarmonyOS 7）完成两场便携草料场交战。当前 E3D9 源码为共用 GLES 渲染器新增显式实例化；E3DA 新增实例与普通 Alpha 混合协同，并已完成未签名商用 DevEco ARM64 HAP 构建。这些配置实体设备验收、Android v8–v10 特效、严格 WSS 隔离、更广音频／输入法及设备性能仍开放。[实例化](rsdk-native-instancing.md)[真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-yard-20261130.json)。[鸿蒙指南](runtime-sdk-harmonyos.md) |
| 微信小游戏 | 仓库工具导出 WebGL2 所需的 JS 入口、适配层、包内资产和工程配置。 | 2D 游戏已在模拟 wx 宿主进入玩法。微信开发者工具、客户端真机及平台提交待验证。[导出方法与限制](wechat-minigame.md) |
| 抖音小游戏 | 含 JS 入口、平台配置和资源分包的抖音工程 | 使用宿主图形接口和一个上屏画布。各支持宿主分别验证画面合成和可选的 TTWebAssembly。 |

普通小游戏采用公开平台接口。手机厂商或应用运营方内置原生 SDK 属于单独合作，需约定设备和分发条件。原生后端候选包括 wgpu，选择依据为所需能力、包体和设备实测成本。[Android 游戏宿主](https://developer.android.com/games/agdk/game-activity/get-started) · [Apple Metal](https://developer.apple.com/metal/) · [华为 XComponent](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/napi-xcomponent-guidelines/) · [微信接口](https://github.com/wechat-miniprogram/minigame-api-typings) · [抖音运行环境](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game) · [抖音 Wasm](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/guide/minigame/optimization)

Rust 渲染器、Android 宿主和程序生成的场景均为本项目原创。APK 随附项目及内置依赖的许可声明。[来源登记](https://github.com/cnedwin/Egret_rebuild/blob/main/contributions/android-runtime-sdk.json)

## 原生移动产品覆盖范围

RSDK 原生产品目标为 Android、iOS 和 HarmonyOS。发行验收优先覆盖存量较大的手机和较新的操作系统。按照过去五年内首次商业发售的机型范围，以活跃存量设备量选取 Top 20 机型。按目标发行市场与支持平台分别冻结机型标识、数据源及快照日期，再决定真机矩阵。排名使用具有明确统计周期及分母的活跃设备量。出货量或零售销量可用于预判新增用户，但不是活跃存量的同一个口径。登记国家／地区、数据周期、提供方、平台、机型标识、发售时间、活跃占比及排序方法。若缺少适用的存量数据，明确排名未确定，工程推进可先用代表性设备，正式验收仍记录该缺口。

所选机型的系统版本优先覆盖厂商仍支持的当前正式稳定版，以及该机型广泛使用的较新正式稳定版本。每次发行冻结具体系统构建版本，随系统采用情况、平台 SDK 或商店规则变化持续更新矩阵。不为特别老旧机型和特别低版本操作系统设置单独的适配验收档。支持范围内 Android 宿主保留原版白鹭 5.3 工程兼容适配，这与设备和操作系统支持策略是两项独立要求。

### 平台及工具链边界

| 平台 | 已实现产物及限制 | 发布规则和验收 |
| --- | --- | --- |
| Android | arm64-v8a、V8、GLES3 发行播放器，提供 AAR 与生成的 Gradle APK/AAB 工程。目前消费端构建 compile/target API 36。WebView 配置最低准入 API 26，内嵌 V8 配置最低准入 API 29。此为构建准入值，已有真机证据限定在 Fold7。 | Google Play 自 2026 年 8 月 31 日起要求新手机应用及更新 target API 36 或以上。target 与设备最低系统版本分别管理。发行时复核适用 Play 规则及工具链。 |
| iOS | 使用 Xcode 构建 JavaScriptCore、Rust 帧解码器及 Metal 宿主。现有示例部署目标 16.4，模拟器与 arm64 真机目标分别编译。该 EGR2 配置已实现 UIKit 触点、私有存档及 QA 回执导出。一台 iPhone 已覆盖签名安装、系统派发手势、前后台切换及冷启动。更多机型和帧配置仍待验证。 | Apple 当前要求上传以 Xcode 26／iOS 26 SDK 或以上构建，自 2026 年 9 月 9 日起要求部署目标为 iOS 13 或以上。Apple 已公布从 2027 年 4 月起上传需 iOS 27 SDK 且部署目标为 iOS 15 或以上。发行时核对实际可接受 Xcode 版本、签名团队、描述文件、导出方式及真机 OS。商店的最低要求并不证明白鹭已支持该系统范围。 |
| HarmonyOS | 原生 ArkTS/JSVM、XComponent/EGL/GLES3 支持 EGR2–EGR6、便携完整／驻留／分批 3D 几何及可选通用 World3D。OpenHarmony API 20 目标可生成未签名 Release HAP。商用鸿蒙目标需要华为 SDK 和签名身份，一台 Pura 70 Ultra 已通过便携两队交战的签名安装、触控、3D 与 HUD 画面及同进程后台恢复，更多设备验收仍待完成。 | Huawei 区分编译、目标及最低兼容 SDK。选用较新的适用 SDK 和分发规则，需在真机实测 JSVM、原生窗口、输入、ABI 和签名包。API 版本分布不能代替 Top 20 机型排名。 |

2026 年 11 月 29 日核对的官方规则：[Google Play target API](https://developer.android.com/google/play/requirements/target-sdk) · [Apple 当前和即将实施的要求](https://developer.apple.com/news/upcoming-requirements/) · [Apple 未来提交要求](https://developer.apple.com/app-store/submitting/) · [Xcode SDK 与部署范围](https://developer.apple.com/xcode/system-requirements/) · [Huawei 兼容性因素](https://developer.huawei.com/consumer/en/doc/harmonyos-releases/app-compatibility-influence-factor/) · [Huawei API 版本分布](https://developer.huawei.com/consumer/en/doc/harmonyos-releases/sdk-version-percentage/) · [Huawei SDK 版本](https://developer.huawei.com/consumer/en/doc/harmonyos-releases/overview-allversion/)。

### 真机验收与分期交付

1. 先让 Android 与 iOS 复用同一自制游戏和资源生命周期输入，完整打通二维场景。登记真实签名安装、启动、触控及安全区／视口映射、暂停恢复、画面、存档跨进程与升级、资源回收和受支持的错误恢复。明确已准入帧格式和不支持的输入、存档、资源、渲染能力；二维收口后按依赖顺序扩展 Android/iOS 原生三维配置。
2. 构建具备明确版本及能力协商的 HarmonyOS 原生宿主和签名本地应用。使用同一验收场景，先验证窗口替换、触控、资源及存档服务，再按硬件实测准入剩余渲染配置。
3. 按目标市场／平台补齐活跃存量 Top 20 真机矩阵。以 GPU、内存及存储档、CPU/ABI 与 OS 配置聚类安排验证顺序，保留具体机型的独立结论。执行冷安装和启动、实际玩法、生命周期及升级、代表性 UI 和已准入三维画面、声明负载及屏幕模式下的内存与帧时测量和热状态记录。每行包括精确机型、系统构建、可获取的 GPU 与驱动、引擎／SDK／VM 版本、签名产物身份、场景及结果，分别标记已实现、模拟器已验、真机通过、真机失败、不可用或受阻。Fold7、iPhone 15 Pro Max 和 iOS 模拟器的结果分别作为这些特定配置的基线。

存量机型排名、正式支持的系统范围及对应签名真机结果全部落实后才能完成矩阵验收。商店审核、运营服务和签名资质属于独立发行条件。

## 资源与执行职责

TypeScript 负责输入、游戏逻辑、显示顺序、时钟和资源租约。原生执行器接收由完整 SharedRenderFrame2D 捕获结果生成的有序批次。每个支持范围都要明确纹理页身份、采样方式、颜色、变换和可接受指令；遇到不支持的指令，要在显示这一帧之前报告。只在创建或恢复时传输不可变的纹理页。稳态路径只传处理当前变化和绘制所需的数据。

AssetManager 和所属 Scope 继续管理逻辑资源、版本替换和取消。原生表面管理本代设备的物理分配。游戏持有租约期间，保留可重建的 CPU 来源；设备上下文丢失时，旧代句柄失效。关闭时停止接收新工作，安全处理在途命令并报告清理错误。原生接口明确边界、所有权和字节序，调用方不得在调用结束后继续借用 JS 或 Rust 对象。

## 初始实施顺序

1. 让 Android 2D 样板可安装。在手机 Chrome、实时 Rust 宿主和原生命令回放中运行同一场景。先确认像素和纹理生命周期，再解释性能数据。记录脚本 VM、传输方式、图形后端和支持的场景范围。
2. 接入 iOS Metal 和第二个脚本宿主。用相同契约验证启动、前后台、关闭和纹理重建。两端跑通后固定可供第三方嵌入的 ABI。
3. 接入原生鸿蒙，再生成两类小游戏工程。分别核对权限、签名、存储、输入和分包，按实测能力选择加速路径。
4. 分步支持复杂 UI 与文字、透明批次、单表面 World3D/2D 合成。验证外部项目、能力不匹配提示和签名构建后，交付通用导出器。浏览器导出持续可用。

## 同机测量口径

固定源码、捕获的帧循环、纹理字节、实际渲染缓冲尺寸和画质。实时与回放两路须产生相同的命令字节。浏览器使用现有共享 2D 执行器，像素采样在计时区间之外完成。交替安排各组次序，保留逐轮结果、预热长度、观察到的刷新率、前台及热状态。

启动到首帧须标明各宿主的时钟起点，可观测时分别列出进程启动、内容加载和首次可用帧。已有 Chrome 进程中的新导航和新建 Activity 的启动覆盖不同。记录帧间隔 p50/p95/p99、实时捕获与编码和传输的耗时、回放及提交的 CPU 耗时，并写明进程 PSS 采样覆盖的进程。回放同时去掉 JS 生成和桥接，两组总耗时之差也受调度影响，因此单列直接测到的分段。GPU 完成与屏幕实际呈现需各自取证。单一场景只能证明该场景的结果。

## 运行原版白鹭 5 游戏

同一个 Android 播放器可接收白鹭 7 游戏、使用迁移适配包的项目，或白鹭 5.3 原版引擎模块与业务脚本。走原版路径时，显示列表、EUI、RES、事件分发和命中逻辑仍在白鹭 5 中执行。原生绑定将变化映射到共享显示树，现有编码器生成帧命令，Rust 负责校验并执行已支持的 GLES3 绘制，与白鹭 7 共用 GPU 资源生命周期。采用内置 V8 的 APK 只打包所选的一种 V8 构建。Activity、系统编辑器、音频和渠道回调由 Android 平台层接管。[原版游戏打包说明](android-migration-build-kit.md)

Windows Edge 和 Fold7 已用八个 5.3 标签运行原版图集／EUI 样例。另一份 5.3.10 九宫格样例在六个状态下的 779 个 RGB 采样全部一致。后来接入的真实工程仅在浏览器环境注册鼠标插件的上下文菜单监听，保留了原触控分发。其签名 Android Release APK 加载了登录组全部 69 项，接受系统编辑器输入，进入原选服界面，并在进程重启后恢复输入。AAB 已核验签名。线上认证、渠道回调、缺失素材和完整玩法仍需运营方提供服务与资源。[原版引擎样例](original5-atlas-verification.md) · [真实工程实测与交接](android-migration-build-kit.md)

另一组同包对照中，仅为 Release APK 增加八个白鹭 5.3.10 压缩模块，包体从 64,441,672 字节变为 64,603,144 字节。相差的 161,472 字节只代表这八个脚本。实际适配层、游戏素材和第三方库的成本需分别计算。

## 虚拟机与平台分工

Android 采用上游 Javet 6.0.4 嵌入 V8 15.8.62.52。依赖 `Intl` 的游戏应选带国际化的构建。独立分发的 Release APK 可压缩原生库，安装时再展开。在同场景对照中，裁剪版 APK 直接映射原生库时为 64,305,415 字节，压缩模式为 17,670,631 字节。两者安装使用的 V8 动态库都是 62,039,024 字节。游戏依赖仍可使用 WebAssembly。游戏如果会动态加载脚本，裁掉虚拟机功能前需要先声明并实际运行相应依赖。[V8 验收记录](https://github.com/cnedwin/Egret_rebuild/pull/531)

iOS 游戏工程可显式打包具名文件，复用 Android 的可取消 PlayerAssets 接口。原生宿主以后台队列读取，整个文件至多 256 KiB、单块至多 64 KiB，取消后丢弃过期结果，每个会话最多八个请求。生成的客户游戏样例读取 UTF-8 关卡和五块地图数据，检查由其驱动的 EGR2 位置及颜色。独立 iOS 入口约定见打包文档。

iOS 宿主用 Apple JavaScriptCore 执行包内的白鹭 7 二维场景，经共享 Rust 解码器处理 EGR2，由 Metal 呈现。macOS/Xcode 已编译模拟器和真机目标，并核对模拟器的合成画面和资源重建。输入回调沿用 Android 触点结构及同步存档接口。PR #584 的 695435c 首轮 macOS 在 simctl launch 超时；同一提交定向重跑（[141088843724](https://github.com/cnedwin/Egret_rebuild/actions/runs/46179680109/job/141088843724)）在 iOS 26.2 模拟器和 Apple iOS simulator GPU 通过。两次进程的四处参考像素、合成截图、恢复像素一致且贴图释放数为 1；受控原生桥接记录七条触点事件，拒绝已取消触点并接受恢复后新触点；第二次进程读回并删除中文和 emoji 存档。[模拟器回执](https://github.com/cnedwin/Egret_rebuild/actions/runs/46179680109/artifacts/15277177398) · [未签名真机归档](https://github.com/cnedwin/Egret_rebuild/actions/runs/46179680109/artifacts/15276974566)。该次运行确立了模拟器基线。后续 [iPhone 实测](iphone-safari-device-batches.md)使用开发签名构建，在手机上取得 QA 回执。客户签署自己的归档时需提供 Apple 签名身份与描述文件。iPhone 实机性能、Android 的其余帧格式和白鹭 5 原版输入仍需在 iOS 分别验证。[iOS 宿主与构建说明](https://github.com/cnedwin/Egret_rebuild/pull/530)

组合 RSDK 候选 `efdc4d06577d9c31bcf39a12ae3d363d8ae62dc2` 还通过实际 [Xcode 与 iOS 模拟器任务](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/job/141101093730)。两次独立进程启动均运行原生具名资源桥：五个分块合计 262,147 字节，文字白鹭😀，缺文件、超限、取消、中断及重试均通过。两次均保留四个参考渲染像素、精确重建像素、一个贴图释放、受控 UIKit 触点序列和跨进程私有存档。[回执与截图](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/artifacts/15278967425) · [未签名设备归档](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/artifacts/15278409617)。该历史候选记录了模拟器运行和未签名真机构建。同提交的 [HarmonyOS 源码与 Rust 交叉构建 CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449675/job/141101093794) 也通过，不代表厂商 HAP 或手机实测。

## Android 共享配置里程碑

[Android 原生对齐验收](runtime-sdk-android-parity.md)使白鹭 7 便携渲染、宿主服务及 PCM 音频对齐已验收的 HarmonyOS 配置。Fold7 实际路线匹配风雪山神庙严格结果，灯影三幕完成开场。Android 专属 [#635](https://github.com/cnedwin/Egret_rebuild/pull/635)、[#636](https://github.com/cnedwin/Egret_rebuild/pull/636)、[#639](https://github.com/cnedwin/Egret_rebuild/pull/639) 进一步验收透明材质、自定义片元、平面反射、受控网络及选定真人中文输入／听感。不将 Android 专属 v8–v10 特效配置的结果扩展到 iOS／HarmonyOS、排名机型矩阵、更多体验、完整特效或持续性能。发行后[统一游戏入口（#640）](rsdk-shared-game-entry.md)、[原生显式实例化（#641）](rsdk-native-instancing.md)及[原生混合材质（E3DA）](rsdk-native-mixed-materials.md)为当前源码的限定后续成果。任意浏览器游戏直接兼容及完整设备、特效、性能覆盖仍开放。
