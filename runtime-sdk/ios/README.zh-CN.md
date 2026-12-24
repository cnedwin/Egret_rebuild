# iOS Runtime SDK 宿主

[English](README.md)

宿主用 JavaScriptCore、Rust 和 Metal 运行随应用打包的白鹭 7 游戏。纯 2D 场景，以及带骨骼动画、分批几何和 2D 界面的索引 World3D 场景，共用舞台、输入、包内资源和应用生命周期。默认的 320 × 192 示例用一张图集驱动 40 张卡片。[草料场首战](../../knowledge-base/Cns/docs/native-portable-model.md#草料场首战的分批上传)演示两个带贴图角色在同一场景交战。

使用原生世界纹理页的 Wing 工程可自动为 [GLB 基色贴图生成有容量上限的 ASTC 缓存](../../knowledge-base/Cns/docs/rsdk-ios-astc.md)。命中的纹理直接上传到 Metal，应用最多增加 10 MiB。

## iOS 媒体预处理

iOS 打包器只保存一份相同的物理文件，保留各自的逻辑路径。对于规范的单声道或双声道 16 位 PCM WAV，Mac 会尝试用 CAF 封装无损 ALAC。只有体积更小且解码后的 PCM 逐字节相同时才采用。原生读取器按任意字节范围还原原始 WAV 头与采样值。其他输入保留原格式。整段播放且时长至少十秒的音轨从磁盘流式读取，短音效和符合条件的共用音效库使用有上限的 PCM 缓存。

`project.json` 的可选列表 `nativeModels` 标记供模型加载器使用的 GLB。Wing 在 iOS 上自动选取符合条件的 3D 资源槽，已有 LOD 数据的模型保持不变。《山海·夺天》导出器自动标记模型。需要逐字节访问原文件的资源应排除在此列表之外。打包器只对不超过 8 MiB 的受支持布局采用更小的表示，可缩窄索引，将单位区间的 UV 和归一化蒙皮权重量化为 16 位，共享重复数据，删除平移和缩放轨道上多余的恒定关键帧。位置、法线和关节数组不变，UV 与权重可能有微小偏差。已有压缩网格等不支持的扩展保留原始字节。

## Metal 启动

安装 Xcode 的 Metal 编译器后，常规构建按目标 SDK 预编译 Quad、World、水面和薄透射库。模拟器与真机分开生成。打包器核对构建产物、归档和导出应用中的库名与 SHA-256。缺少编译器时保留源码路径。编译失败或库损坏时明确报错。

工程导出器可在 `project.json` 写入纯数据对象 `nativeMetal`。可选数组 `materials` 沿用 [Metal 钩子](../../knowledge-base/Cns/docs/rsdk-native-metal-hooks.md)的 `{shader, variants}` 结构，可选的 `post` 是一段自定义后处理 MSL。可选的 `shaders2D` 列出[自定义 2D 着色器](../../knowledge-base/Cns/docs/rsdk-native-custom-shaders.md#ios-播放器)。《山海·夺天》适配器自动生成这份声明。构建器无需执行游戏来搜索着色器。运行时用完整生成源码匹配，动态着色器没有匹配库时仍可用捕获的源码编译。现有游戏无需修改。

设备热状态正常时，宿主可在加载脚本的同时预热共用四边形管线。首次使用前等待独占权交接，自定义材质的颜色、混合和阴影管线按实际绘制需求创建。同一游戏在同一设备回到前台时复用编译结果，内存紧张时可释放。在启动前用 Instruments 打开 `org.egret.runtime` 的 `Startup` 分类标记，可区分脚本加载、资源页发布、绘制数据捕获、提交和真机实际显示。模拟器用截图验证。

游戏运行时，Metal 宿主会在系统报告升温时自动限制帧率与适用的 World3D 细节。前台持续稳定降温每满 15 秒放宽一级限制，无需增加工程配置。参阅[温控策略](../../knowledge-base/Cns/docs/rsdk-native-full-runtime.md)。

## 在 Mac 上构建

需要安装 iOS 模拟器运行时的 Xcode、CMake 3.24 或更新版本、Node 26.7.0、pnpm 11.25.0 及 Rust 1.100.0。示例最低支持 iOS 16.4。在仓库根目录运行，选择新的输出目录。资源准备阶段打包当前编译的引擎并附带发行许可。

```bash
export OUT="$(mktemp -d)"
export RUSTUP_TOOLCHAIN=1.100.0
target=aarch64-apple-ios-sim
[[ $(uname -m) == arm64 ]] || target=x86_64-apple-ios
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target "$target,aarch64-apple-ios"
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix "$OUT/bundler" --no-save --ignore-scripts esbuild@0.28.2
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" --out "$OUT/scene"
bash runtime-sdk/ios/build.sh simulator "$OUT/build" "$OUT/scene"
bash runtime-sdk/ios/build.sh device "$OUT/build" "$OUT/scene"
```

在 `$OUT/build/simulator/EgretIosPlayer.xcodeproj` 打开 `EgretPlayer` 运行方案。显示循环逐帧读取 JavaScriptCore 实时生成的场景。应用进入后台时释放 GPU 贴图表和渲染器，返回前台时重新创建渲染器并从仍在运行的游戏场景重新发布图集。真机安装前先设置 `EGRET_BUNDLE_ID` 再生成真机工程，打开 `$OUT/build/device/EgretIosPlayer.xcodeproj`，选择开发团队并由 Xcode 签名。脚本生成的真机应用未经签名。

## 打包自己的游戏

向 `--entry` 传入本地 ES 模块。默认入口使用 40 张卡片场景。下面的独立游戏使用 160 × 120 舞台和一个移动的实色方块。

```bash
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" \
  --entry runtime-sdk/ios/examples/moving-square.mjs --out "$OUT/custom-scene"
node runtime-sdk/ios/check-custom-entry.mjs "$OUT/custom-scene"
export EGRET_BUNDLE_ID=com.example.mygame
bash runtime-sdk/ios/build.sh device "$OUT/custom-build" "$OUT/custom-scene"
```

游戏入口导出 `openGame(host)`，可以异步初始化，通过 `createEngine({host})` 创建引擎，并使用相对路径导入游戏模块。入口返回以下成员。

| 成员 | 约定 |
| --- | --- |
| `width`、`height` | 舞台逻辑宽高，范围为 1 到 16,384 的整数。UIKit 在安全区域中等比适配。 |
| `pages` | 初始数组，每项为 `{slot,source,width,height,pixels}`。1–255 的槽位号和数据对象均须唯一。`source` 是引擎捕获中的图像数据对象。`pixels()` 同步返回包含非预乘 RGBA8 像素的 `Uint8Array`，GPU 重建时须能再次取得。每页每边至多 4096 像素，合计不超过 `host.textureMemory` 报告的上限，见[原生播放器的图片与内存](../../knowledge-base/Cns/docs/native-texture-memory.md)。纯色场景可传空数组。 |
| `currentPages()` | 可选。页集成员或某页的版本发生变化时返回新的不可变数组。继续使用的页保留原描述对象。 |
| `capture(tick)` | 同步返回指定尺寸的 `engine.captureSharedFrame(...)`。帧号从 0 开始，每取得一次可绘制表面递增。独立 2D 使用不透明底色，接收 EGR2 至 EGR6。World3D 上的 HUD 使用透明 EGR2 四边形。 |
| `close()` | 释放游戏 scope、引擎及资源。宿主等待返回的 Promise，包括打开过程中场景断开的情形。 |
| `input(event)` | 可选同步回调，接收 `{type,id,x,y,dx,dy}`，沿用 Android PlayerInput 类型。UIKit 各触点拥有独立身份，类型为 down、move、up、cancel；坐标及偏移为逻辑舞台单位，按住后允许移动到舞台外。 |
| `pause()`、`resume()` | 可选同步生命周期回调。失去活动状态前取消触点并暂停；重新进入活动状态后重建渲染器并恢复操作。安全区域位置或大小变化时先取消旧坐标映射。 |

宿主也提供 `host.storage`，复用 Android Player 及 `createSaveStore` 的同步 SaveStorage 约定。键长 1–256 个 UTF-16 单元，每个值为合法 UTF-8，最多 1 MiB。不同 bundle ID 的应用沙箱隔离存档；Foundation 在 Application Support 中以摘要作为文件名原子替换。游戏可在玩法检查点保存进度，重新打开时恢复。移动方块样例会跟随触点，并在松手时保存位置。场景关闭后不再接受新的存档调用。

原生宿主管理 JSC 定时器、Metal 上传及帧编码。游戏负责玩法、美术、依赖和对应发行声明。可运行的入口见移动方块样例；使用贴图时可参考默认场景。固定像素验收及启动参数 `--egret-verify` 仅适用于参考场景。

### 打包具名游戏资源

关卡 JSON、地图等游戏数据使用 `--project` 而非 `--entry`。该目录包含 `project.json` 描述文件，以相对路径指定 `script`（默认 `main.mjs`）和精确、跨平台且大小写敏感的 `assets` 文件数组。入口仍导出上面的 iOS `openGame(host)`，不自动转换 Android 游戏入口。只把显式列出的资源打进应用；准备阶段记录包内文件名、字节长度及 SHA-256，签名应用中的资源保持只读。

```bash
node runtime-sdk/ios/make-example-project.mjs "$OUT/asset-project"
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" \
  --project "$OUT/asset-project" --out "$OUT/asset-scene"
node runtime-sdk/ios/check-asset-entry.mjs "$OUT/asset-scene"
bash runtime-sdk/ios/build.sh device "$OUT/asset-build" "$OUT/asset-scene"
```

宿主提供与 Android Player 共用的资源读取接口：

- `await host.assets.readText('level.json', signal)` 严格解码 UTF-8。
- `await host.assets.readBytes('level.json', signal)` 返回调用者独享的 `Uint8Array`。
- `for await (const bytes of host.assets.readChunks('map.bin', signal)) { /* 使用数据 */ }` 按需读取，每块至多 64 KiB；单次整文件最多 256 KiB。
- 单次会话读取与停放的迭代器合计八个；底层文件操作也限制并发。取消后已经开始的一段后台读取可能完成，但绝不会提交过期结果。取消信号、提前结束迭代或关闭游戏时退还对应请求。缺文件、非法 UTF-8、超限及 I/O 错误均拒绝，而非返回空数据。取消清理后可重试同一路径；达到并发上限返回范围错误。

当前 iOS 宿主把每段二进制数据直接读入独立内存，交给 JavaScriptCore 作为可写的 `Uint8Array`。图像解码和文字绘制输出的最终 RGBA 像素也遵循相同的所有权规则。下一次读取之后，调用者仍可保留和修改上一次返回的字节。宿主不会复用这些内存。旧场景仍可通过文本通道请求 Base64。参考场景在首次启动和重启时分别核验九次二进制直传和零次 Base64 传输。

示例根据含中文及 emoji 的关卡配置决定方块的位置和颜色，逐字节核对五块合计 262,147 字节的地图数据。默认原生验收也会读取包内文件，核对缺文件、超限、跨块取消及完整重试。

## 打包索引 World3D 场景

跨平台示例包含包内 GLB、清单声明的 RGBA 贴图和 2D 界面。在仓库根目录复用上文的工具及输出目录：

```bash
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" \
  --project runtime-sdk/examples/portable-world3d --out "$OUT/world-scene"
EGRET_BUNDLE_ID=org.egret.runtime.ios.world bash runtime-sdk/ios/build.sh simulator "$OUT/world" "$OUT/world-scene"
bash runtime-sdk/ios/build.sh device "$OUT/world-device" "$OUT/world-scene"
```

Metal 接收完整的 E3D1/E3D2 帧，支持带索引的位置与法线、可选的 UV 和 sRGB 基色贴图、环境光、半球光、方向光及深度测试。相同几何复用已有 GPU 缓冲区。声明为 World3D 基色的贴图使用重复采样和多级渐远纹理，各级占用都计入播放器的贴图上限。最后一遍将透明的 EGR2 界面叠加到 3D 画面。应用切入后台后释放渲染资源，返回前台时重新提交贴图，用完整帧重建几何。

模拟器在一次开机中运行 2D 和 3D 两个示例。3D 验收读取前方贴图模型与后绘制的后方模型的重叠像素、同一贴图的第二种颜色、2D 界面和触控移开模型后露出的背景模型，另检查释放贴图后的拒绝、恢复后的像素和系统实际合成截图。iPhone 签名安装及手机帧时单独验收。

使用 `createPortableWorld3D(view, {skinning:true})` 可以绘制使用不透明基色贴图的骨骼角色。每套骨架最多 56 个关节，每个顶点最多受四个关节影响。Metal 接收完整的 E3D5 帧，将最多 3,584 字节的骨骼矩阵直接写入绘制命令。连续使用同一组矩阵的绘制沿用上一次绑定。同帧刚体沿用各自的模型变换。重建渲染器后，可从完整帧恢复网格、姿态和透明 2D 界面。[Metal 缓冲区绑定](https://developer.apple.com/library/archive/documentation/3DDrawing/Conceptual/MTLBestPracticesGuide/BufferBindings.html)

`runtime-sdk/examples/portable-skin/prepare.mjs` 与下文的模型生成器使用相同的输出目录参数。模拟器从 glTF 自带的动画中取两个姿态，均在第 7 帧验收，核对固定的根部、移动的尖端和触控后露出的后方网格。模拟器读取两帧 Metal 像素并检查系统合成截图。CI 保存两次启动的 JSON 记录，本地运行还会在指定输出目录中留下截图。使用同一生成工程，按下文的设备构建与签名步骤即可在实体 iPhone 上复验。

CI 将本次生成的 arm64 旗帜示例归档的 SHA-256 写入任务摘要。要安装此示例，在自己的 Mac 上生成归档，再用应用所有者的开发签名身份和描述文件签名。

## 为 Xcode Organizer 构建原生游戏

准备包含 `project.json`、本地入口和资源的 RSDK 跨平台工程。以[《山海·夺天》](https://github.com/cnedwin/PortedGamesEgret/tree/f35ed3d0a020043eade3468389523bcc8cb8e002/Shanhai)为例，检出链接中的提交，把 `GAMES` 指向该仓库根目录，使用上文安装的工具在本地准备工程。

```bash
export IOS_WORK="$(mktemp -d)"
node runtime-sdk/examples/shanhai/prepare.mjs "$GAMES/Shanhai" "$IOS_WORK/game"
python3 runtime-sdk/ios/package-game.py --project "$IOS_WORK/game" \
  --esbuild "$OUT/bundler/node_modules/esbuild" --out "$IOS_WORK/simulator" \
  --format simulator --bundle-id org.example.shanhai \
  --display-name "山海·夺天" --version 1.0.0 --build-number 1 --orientation landscape
```

适配工具联合核对源码和资源，保留原作主线与触控，将原作音乐和音效预制为 PCM。浏览器入口、本地存档和生命周期改接原生服务。原生混音器使用固定播放速度。

针对已核验的游戏版本，适配器在构建时从本地游戏提取并转换地表、水面、石构、火焰和大气效果的着色器。[Metal 表面材质钩子](../../knowledge-base/Cns/docs/rsdk-native-metal-hooks.md)提供相机位置和未经光照处理的颜色数据，供着色器解码地形标记并计算湿润表面的反光。转换规则仅适用于指定版本。游戏仍采用移动端预设，大气效果的渐隐经过重新计算，部分角色与远景效果使用原生近似实现。请在目标设备上逐场景检查画面和音频。游戏与资源沿用原权利人的相关条款。请在本地保留生成的工程和安装包。

打包自己的游戏时，提供已配置签名的应用标识、1024 × 1024 的不透明 PNG 图标和已有开发团队。按工程选择屏幕方向，指定新的输出目录。

```bash
python3 runtime-sdk/ios/package-game.py --project "$PROJECT" \
  --esbuild "$OUT/bundler/node_modules/esbuild" --out "$IOS_WORK/organizer" \
  --format archive --team-id "$APPLE_TEAM_ID" --bundle-id "$EGRET_BUNDLE_ID" \
  --display-name "$GAME_NAME" --app-icon "$APP_ICON" --orientation landscape \
  --version 1.0.0 --build-number 1
open "$IOS_WORK/organizer/Game.xcarchive"
```

工具在本地生成 Release 归档并核验开发签名。上传前请在 Xcode Organizer 验证归档并选择发行签名。打包工具不会上传。回执中的 `distribution: "organizer"` 和 `distributionSigned: false` 标识这一步的状态。要为已登记设备导出开发版，请选择 `--format ipa`。本地构建结果不能代表 App 审核结论。

## 核验本地 App Store 导出

对拥有发行权的游戏，沿用上面的 Organizer 设置并递增构建号。Mac 上应已安装开发与 App Store 发行证书、对应私钥和描述文件，发行使用明确的 App ID。Xcode 先在本地选择开发签名，再重签为发行包。此流程不修改开发者账户、不上传、不邀请测试员。将 `PRIVACY_FILE` 指向发行方核对过的 PrivacyInfo.xcprivacy 文件。工程内已有 `native/ios/PrivacyInfo.xcprivacy` 或发行方确认无需声明时，请省略该参数。

```bash
python3 runtime-sdk/ios/package-game.py --project "$PROJECT" \
  --esbuild "$OUT/bundler/node_modules/esbuild" --out "$IOS_WORK/store" \
  --format app-store --team-id "$APPLE_TEAM_ID" --bundle-id "$EGRET_BUNDLE_ID" \
  --display-name "$GAME_NAME" --app-icon "$APP_ICON" --orientation landscape \
  --version 1.0.0 --build-number 2 --privacy-manifest "$PRIVACY_FILE"
python3 runtime-sdk/ios/ios_privacy.py "$IOS_WORK/store/Game.xcarchive" --json
```

若已生成 `release-check.json`，即使导出失败也要查看其中的 `artifact`，区分归档与导出的 IPA。归档通过后仍可能导出失败。此流程只支持一个应用，检查 SDK（26 或更新）、图标、启动配置和安全传输设置，排除 QA 文件共享、应用扩展及包内调试文件。导出时核验发行证书、团队、明确的应用身份、描述文件、签名权限和禁止调试设置。工具保守要求描述文件和签名都携带 TestFlight 测试权限。参见 [TN3125](https://developer.apple.com/documentation/technotes/tn3125-inside-code-signing-provisioning-profiles)。应核对 IPA 摘要及完整的 `package-receipt.json`，确认 `distributionSigned` 与 `exportedApp.distributionProfileVerified` 均为真。Apple 验证、处理、安装和审核需要分别确认。

工具逐包检查文件时间戳、系统启动时间、磁盘空间、活跃键盘和用户默认设置相关的部分导入符号与选择器。缺少理由或无法读取二进制会阻止商店导出。静态扫描可能漏掉动态调用，也可能命中同名方法。请按真实用途核对[获准理由](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)、[第三方 SDK 要求](https://developer.apple.com/support/third-party-SDK-requirements/)和[隐私披露](https://developer.apple.com/app-store/app-privacy-details/)。工具不会代选理由。iOS 发布版解码器使用 Rust core、alloc 及系统内存分配和数学函数，异常终止时无需引入设备端回溯符号解析及其文件元数据访问。

请私下保存本次归档、回执和同级的 `symbols/` 目录。dSYM 的 UUID 必须匹配应用，且包含 Objective-C 与 Rust 源码位置。压缩场景脚本及外置源映射分别绑定 SHA-256。映射可能包含游戏源码，勿打进应用或提交这些产物。请分别验证手机方向和可调整大小的 iPad 窗口。在常规应用和输出参数之外，用 `verify-simulator.py --device-name "iPad (A16)"` 显式指定已安装的平板模拟器。

## 可选的 Game Center 插件

将以下数据放在游戏工程根目录的 `native/ios/plugins.json`。省略文件时不链接 GameKit。请使用 App Store Connect 配置的真实标识，并为 App ID 和描述文件启用 Game Center。两个列表都要提供，每个列表最多允许 100 个互不重复、符合 `[A-Za-z0-9][A-Za-z0-9._-]{0,99}` 的标识。空列表会关闭对应面板。打包时重新生成配置、框架选择和权限文件。该目录仅用于核实过的隐私清单、插件配置、可选的网络来源清单和媒体分包配置，勿放入签名密钥或可执行脚本。工程和 CLI 只选一处提供隐私声明。

```json
{"schemaVersion":1,"gameCenter":{"leaderboardIDs":["island.best"],"achievementIDs":["island.first"]}}
```

```js
async function showScores(services, signal) {
  if (!services.sharedGameCapabilities.includes('host.gameCenter')) return false;
  try {
    const call = request => services.host.call('egret.gameCenter', request, signal);
    const player = await call({ operation: 'authenticate' });
    if (!player.authenticated) return false;
    await call({ operation: 'showLeaderboards' });
    return true;
  } catch {
    return false;
  }
}
```

由玩家主动操作触发。玩家取消或服务不可用时保留离线玩法。同一通道还支持 `status`、`showAchievements`、带有 leaderboardID 和安全整数 score 的 `submitScore`，以及带有 achievementID 和 0 到 100 整数 percentComplete 的 `reportAchievement`。AbortSignal 可停止等待，无法撤销已经提交的分数。发布前请在配置好的账号上实测 [Game Center](https://developer.apple.com/game-center/) 认证、系统面板及上报结果。

## 通过 Apple 登录与 StoreKit 2

在 `native/ios/plugins.json` 中按需选择其中一项或两项服务，可与 `gameCenter` 同时使用。先在对应的苹果账号下配置 App ID、登录能力、匹配的描述文件和商品。商品标识为 1 到 100 个不重复的字符串，拼写规则与排行榜标识一致。打包时只链接所选服务。

```json
{"schemaVersion":1,"signInWithApple":{},"storeKit":{"productIDs":["island.coin","island.pass"]}}
```

连接 EGS 时，在 `native/ios/network.json` 中填写大厅来源，例如 `{"schemaVersion":2,"origins":["https://api.example.org"],"webSocketRedirects":"reject"}`。命令行工具会自动读取此文件。Wing 还会把同一文件的完整路径传给旧版套件，并核对准备好的来源列表。打包时会拒绝第二份配置。启用 Wing 数值更新时还须列出其来源。单独配置 [EGS 大厅](../../GameServer/examples/lobby/README.zh-CN.md)。私钥、令牌和签名订单均不得写入项目、日志或存档。

使用配套构建的 EGS 客户端。共享游戏需要 EGS 时，在 `requires` 中声明 `network`。创建云客户端前，确认 `services.network` 可用。检查 `services.sharedGameCapabilities` 是否提供 `host.signInWithApple` 和 `host.storeKit`。由玩家主动触发登录和购买。已有的 EGS 登录会话也能用于购买。

```js
import { createAppleGameCloud } from '@egret/egs-client/cloud-native';

const cloud = createAppleGameCloud(services, { url: 'https://api.example.org/lobby' });
const { apple } = cloud;
await apple.signIn();
await apple.recover();
const items = await apple.products();
const buy = async id => {
  const order = await apple.purchase(id);
  if (order.status === 'purchased') return apple.entitlements();
  return order.status;
};
```

显示苹果返回的本地化价格。各操作依次执行。在登录、回到前台或 `await apple.updates()` 返回的版本变化时，调用 `recover()` 并刷新 `entitlements()`。为玩家提供恢复购买按钮并绑定 `restore()`，它还会通过 EGS 复查本机没有列出的既有权益。确认发货失败时重试。禁止凭本地票据、待批准或已取消的购买发货。消费超时后，重试同一次 `consume(productID, quantity, requestID)` 操作应复用原先的唯一请求号。通过 `apple.account()` 获取已配置的账号删除页面。调用 `apple.revoke()` 撤销授权会保留账号。若因 Apple 身份不符而在撤销前被 EGS 拒绝，当前会话仍然有效。若最终应答丢失，请重新登录。结束时调用 `cloud.dispose()`。

发布前在已配置的沙盒中实测同机切换账号、取消、延迟批准、结束交易前中断、退款和恢复。本地受控验证无法证明真实服务资质。参考[未结束的交易](https://developer.apple.com/documentation/storekit/transaction/unfinished)和[通过 Apple 登录](https://developer.apple.com/documentation/signinwithapple/verifying-a-user)。

## 构建可在真机游玩的开发版 IPA

在装有 Xcode 的 Mac 上，按上文的固定版本构建工作区，并安装 Rust 的 `aarch64-apple-ios` 目标。将 `EGRET_BUNDLE_ID` 设为已登记的应用标识，将 `APPLE_TEAM_ID` 设为对应的签名团队。Xcode 中需要已有开发证书和有效的描述文件，且描述文件覆盖该应用和要使用的 iPhone。打包工具使用 Xcode 的 **Debugging** 导出方式及已有签名材料。[Apple 开发设备分发指南](https://developer.apple.com/documentation/xcode/distributing-apps-to-your-development-devices)

打包草料场两队交战关卡时，需要 JDK 17，并在相邻的 `PortedGamesEgret` 检出目录中准备提交 `4172514e` 的 SnowTemple 源码。准备工具校验原作代码和资源的哈希，并保留许可声明。打包自己的游戏时，将含 `project.json` 的项目目录传给 `--project`。在仓库根目录运行以下命令，将产物写入本机临时目录。云同步文件夹可能为已签名应用添加 Finder 元数据，导致验签失败。[草料场源码与玩法指南](../../knowledge-base/Cns/docs/native-portable-model.md#草料场两队连续交战)

```bash
IOS_WORK="$(mktemp -d "${TMPDIR:-/tmp}/egret-ios.XXXXXXXX")"
npm install --prefix "$IOS_WORK/bundler" --no-save --ignore-scripts esbuild@0.28.2
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs \
  ../PortedGamesEgret/SnowTemple "$IOS_WORK/yard" --encounters
python3 runtime-sdk/ios/package-game.py \
  --project "$IOS_WORK/yard" --esbuild "$IOS_WORK/bundler/node_modules/esbuild" \
  --bundle-id "$EGRET_BUNDLE_ID" --team-id "$APPLE_TEAM_ID" --out "$IOS_WORK/package"
```

`$IOS_WORK/package/package-receipt.json` 的 `ipa` 字段给出导出包的相对路径，回执也记录其字节数和 SHA-256。同目录还包含 `Game.xcarchive`、`export/` 和构建日志。打包工具分别校验归档与 IPA 内的 arm64 可执行文件、签名身份、开发描述文件和已准备的游戏资源。此构建关闭 QA 回执。若某一步失败，可保留对应日志，并指定新的 `--out` 路径重试。

要在已登记的 iPhone 上游玩，可通过 Xcode 的设备管理界面或 Apple Configurator 安装导出的 `.ipa`，再点主屏幕上的 **Fodder Yard Parties**。打包自己的项目时，`project.json` 的 `name` 字段决定主屏幕名称（`CFBundleDisplayName`）。缺少该字段时，宿主使用 **Egret Runtime**。如需再次分发同一开发版本，请将归档和 IPA 复制到临时目录之外保留。[草料场 iPhone 打包与游玩记录](../../verification/devices/ios-snowtemple-game-package-20261129.json)

## 游玩完整的《风雪山神庙》章节

横屏游戏以**风雪山神庙**为标题。点**开始上山**进入章节，或点**守草料场**挑战生存模式。林冲须在草料场连战两队，再上山迎战分两个阶段出招的陆谦。章节通关后评定成绩、解锁下一重。选择庙门再战可保留上山时所得的装备，守场结束则保留最高波次。冷启动后点**继续上回**可恢复当前检查点，包括角色、飞行物和随机数序列。左摇杆移步，右摇杆瞄准，点按**出枪**攻击，按住可蓄力。[操作、存档与游戏模式](../../knowledge-base/Cns/docs/native-portable-model.md#在安卓和-ios-上玩完整的风雪山神庙章节)

先按上文准备 Mac 构建环境和开发签名。检出原作提交 `4172514ea4369fd9aaf433403423340e8db072ee`，将其中的 SnowTemple 目录交给准备工具。工具校验原作规则、模型、动作、场景和音频输入，并生成保留其声明的本地游戏工程。生成包内的游戏素材沿用原权利人的相关条款。以下命令导出开发版 IPA，覆盖签名描述文件中登记的设备。安装 `campaign-ipa/package-receipt.json` 指定的 IPA，在主屏幕点**风雪山神庙**即可进入游戏。[游戏及素材来源](https://github.com/cnedwin/PortedGamesEgret/tree/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple) · [游戏来源指纹](../examples/snowtemple/source.json) · [音频来源指纹](../examples/snowtemple/full-audio-source.json)

```bash
IOS_WORK="$(mktemp -d "${TMPDIR:-/tmp}/egret-snow.XXXXXXXX")"
SNOW_SOURCE=../PortedGamesEgret/SnowTemple
GAME=runtime-sdk/examples/snowtemple
npm install --prefix "$IOS_WORK/bundler" --no-save --ignore-scripts esbuild@0.28.2
BUNDLER="$IOS_WORK/bundler/node_modules/esbuild"
node "$GAME/prepare-portable-duel.mjs" "$SNOW_SOURCE" "$IOS_WORK/campaign" --full
python3 runtime-sdk/ios/package-game.py \
  --project "$IOS_WORK/campaign" --esbuild "$BUNDLER" --out "$IOS_WORK/campaign-ipa" \
  --bundle-id "$EGRET_BUNDLE_ID" --team-id "$APPLE_TEAM_ID"
```

游戏通过 `host.text.rasterizeGlyphs(characters, cellSize, fontSize)` 使用 iOS 系统字体绘制中文界面。CoreText 返回字形透明度图集和每个 Unicode 标量的排版进宽。可选的 `host.audio` 接口通过 AVAudioEngine 播放已声明的资源。`play(path, {first, count, loop, gain, pan})` 按原音频采样帧定位片段，成功时返回声部 ID，拒绝时返回零。`gain`、`stop`、`alive` 和 `master` 用于控制混音。游戏使用十一份 WAV，覆盖配乐、环境声与两份音效库，另有八条 MP3 对白。脚步声随骨骼姿势的足部落点和地面材质变化。游戏保存静音和音量设置，应用切到后台时宿主暂停播放。[宿主接口类型](../project/android-player-portable.d.ts) · [原作配乐与音效](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/docs/audio-source.md) · [对白来源](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/assets/dialogue/README.md)

### 复验游戏与声音

对已准备的工程运行以下命令，可核对选用的规则和资源，走完章节与守场，对照冷启动续档和连续战斗，并检查原生场景数据包。最后三条命令生成使用原作自动玩家的独立验收工程，使用受控宿主接口跑完路线，再检查本地回执。向玩家提供的版本使用原 `campaign` 目录打包。

```bash
node "$GAME/check-full-project.mjs" "$IOS_WORK/campaign" "$SNOW_SOURCE"
node "$GAME/check-full-game.mjs" "$IOS_WORK/campaign" "$SNOW_SOURCE" "$BUNDLER"
node "$GAME/check-full-checkpoint.mjs" "$IOS_WORK/campaign" "$SNOW_SOURCE" "$BUNDLER"
node "$GAME/full-scene-check.mjs" "$IOS_WORK/campaign" "$BUNDLER" "$SNOW_SOURCE"
node "$GAME/prepare-full-playtest.mjs" "$IOS_WORK/campaign" "$SNOW_SOURCE" "$IOS_WORK/campaign-qa"
node "$GAME/full-scene-check.mjs" "$IOS_WORK/campaign-qa" "$BUNDLER" --qa-receipt "$IOS_WORK/local-playtest.json"
node "$GAME/check-full-playtest.mjs" "$IOS_WORK/local-playtest.json"
```

若要在同一台已登记的手机上同时保留验收版和玩家版，将 `EGRET_QA_BUNDLE_ID` 设为已单独配置描述文件的应用标识，将 `IPHONE` 设为连接的设备标识。导出和安装验收 IPA 后，在手机打开**风雪山神庙 玩法验收**并保持前台。验收应用以固定种子驱动正式游戏的触摸控件，外部输入会单独计数。

```bash
python3 runtime-sdk/ios/package-game.py \
  --project "$IOS_WORK/campaign-qa" --esbuild "$BUNDLER" --out "$IOS_WORK/diagnostic-ipa" \
  --bundle-id "$EGRET_QA_BUNDLE_ID" --team-id "$APPLE_TEAM_ID"
```

守场对局结束后，复制并检查应用私有回执。

```bash
SAVE_FILE="$(node -e "process.stdout.write(require('node:crypto').createHash('sha256').update('snow-temple-device-playtest').digest('hex'))").save"
xcrun devicectl device copy from --device "$IPHONE" --domain-type appDataContainer \
  --domain-identifier "$EGRET_QA_BUNDLE_ID" \
  --source "Library/Application Support/egret-project-saves-v1/$SAVE_FILE" \
  --destination "$IOS_WORK/playtest-receipt.json"
node "$GAME/check-full-playtest.mjs" "$IOS_WORK/playtest-receipt.json"
```

检查器要求两重章节都通关，每重都经历首领两个阶段，产生相应解锁记录，另以第二重所得装备独立完成庙门再战且评第和解锁记录保持不变，守场结算达到第八拨或更高，并释放全部逻辑触点。托管模拟器作业使用较短路线，走到第二队进场。系统级验收使用玩家版本，分别操作 UIKit 触摸、返回主屏幕和冷启动续档。启动时加入 `--egret-audio-meter` 可将混音帧数和峰值写入 `Library/Caches/egret-audio-meter.json`。测量读取应用输出，无需麦克风，也不录制音频。宿主使用环境音频会话，iPhone 处于静音模式或锁屏时会静音。[Apple 环境音频会话](https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/ambient) · [完整游戏验收记录](../../verification/devices/ios-snowtemple-full-game-20261129.json)

## 归档及导出签名 IPA

较大的模型可以在 GLB 中嵌入 PNG。构建阶段把基色 PNG 转成 RGBA，与原有网格打入同一个模型文件。应用再通过包内资源的分块读取接口加载它。

```bash
node runtime-sdk/examples/portable-model/prepare.mjs "$OUT/model-project"
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" \
  --project "$OUT/model-project" --out "$OUT/model-scene"
EGRET_QA_RECEIPT=ON EGRET_BUNDLE_ID=com.example.egret.modelqa \
  bash runtime-sdk/ios/build.sh device "$OUT/model-qa" "$OUT/model-scene"
```

托管工作流为模型验收应用构建未签名的 arm64 归档，并将归档的 SHA-256 写入任务摘要。真机安装需要使用已注册的应用标识、签名身份和描述文件。验收应用将模型读取记录和渲染采样写入其 Documents 目录。模拟器用打包清单中的大小核对中途取消和完整七块重读，再验证前后模型、贴图、界面和恢复后的像素。原生记录分别统计取消时仍在进行的读取，以及随后丢弃的过期回调。

真机工程可在没有发行凭据时生成未签名归档。导出签名包前先设置已登记的 bundle ID，再生成工程。在 Xcode 工程的 Signing & Capabilities 选择自己的开发团队、证书和匹配的描述文件。选择通用 iOS 设备后通过 Product → Archive 归档，在 Organizer 选择 Distribute App，使用适用于账号及设备的分发方式。导出签名 IPA，并保留对应归档和导出设置供下个版本使用。

在同一台 Mac 上，可用已选择的团队及 Xcode 为该分发方式生成的导出配置再次执行。封装脚本接受已经生成的工程、全新的归档与导出目录，成功导出后生成 IPA 校验值。

```bash
export APPLE_TEAM_ID='YOUR_TEAM_ID'
bash runtime-sdk/ios/package-device.sh "$OUT/custom-build/device/EgretIosPlayer.xcodeproj" \
  "$OUT/MyGame.xcarchive" "$OUT/ipa" "$EXPORT_OPTIONS_PLIST"
```

托管构建验证未签名的 arm64 归档，并在任务摘要中记录其校验值。使用上文的工程、bundle ID 和游戏入口在自己的 Mac 上生成归档。导出开发版 IPA 和真机安装需要应用所有者的签名身份、描述文件和已注册设备。

### 导出独立的真机验收应用

使用默认参考场景、`EGRET_QA_RECEIPT=ON` 和独立已注册的 QA bundle ID 构建，再沿用上述签名导出流程。

```bash
export EGRET_BUNDLE_ID='com.example.egret.qa'
EGRET_QA_RECEIPT=ON bash runtime-sdk/ios/build.sh device "$OUT/qa-build" "$OUT/scene"
bash runtime-sdk/ios/package-device.sh "$OUT/qa-build/device/EgretIosPlayer.xcodeproj" \
  "$OUT/EgretQA.xcarchive" "$OUT/qa-ipa" "$EXPORT_OPTIONS_PLIST"
```

在授权设备上通过 Xcode 全新安装此 QA 应用。启动自动执行固定验收，并将 `egret-ios-receipt.json` 写入本应用 Documents。信任设备后，可从 Apple 设备文件共享提取记录；终止并重开同一 QA 应用获取第二份记录，保留首份。文件共享只对该 QA 应用开启，普通游戏构建保持关闭。固定场景使用受控原生触点对象和舞台坐标。真人操作、系统前后台、旋转及帧时仍须另做真机确认。

Apple 开发／发行团队、证书及匹配设备的描述文件由签名方提供。托管 macOS CI 可编译未签名 arm64 归档，但无法代替客户提供这些凭据或连接本地 USB iPhone。

## 可选的按需媒体资源

将首段可玩内容和离线回退所需资源保留在应用内。在 `native/ios/asset-packs.json` 中按项目路径的准确拼写选择后续内容。省略文件时所有媒体仍随应用打包。使用 Wing 原生构建或 `package-game.py` 生成分包。

```json
{
  "schemaVersion": 1,
  "baseURL": "https://cdn.example.org/island",
  "budgetBytes": 67108864,
  "packs": [{"id": "chapter-2", "assets": ["music/level2.wav", "models/island.glb"]}]
}
```

使用带 DNS 主机名的规范 HTTPS 基址，省略凭据、显式端口、末尾斜杠、查询串和片段。设置 1 至 64 个资源组，每组标识唯一且符合 `[a-z][a-z0-9-]{0,39}`。合计最多 4,096 个路径，仅支持 PNG、JPEG、WAV 和自包含 GLB。同一物理资源的所有别名须放入同组。至少保留一份本地资源。缓存预算设为 1 MiB 至 1 GiB，应能容纳同时使用的全部文件。请断网测试启动和首段完整玩法。

只有随应用打包的模型参与生成 ASTC 缓存。下载的 GLB 可复用本地模型中匹配的缓存贴图，未命中时使用原图。

启用媒体分包后，Wing 新导出的工程仍最多同时读取 8 项、排队 512 项。最多 6 个读取名额用于等待未缓存的分包，其余名额可供缓存候选文件及随包界面、音频等本地资源使用。使用缓存专属名额读取时，原生宿主会再次校验文件。若文件已消失或校验失败，本次读取报告 `NotReadableError` 并释放名额，不会发起下载或加入下载队列。游戏可重新读取该资源。已有 Wing 工程需要重新导出才能采用这套调度。自定义读取仍共用 8 个名额。

发布应用前，仅将已核验的 `asset-packs/` 目录内容放到基址下。`asset-<sha256>.data` 按原始字节提供，保持不可变，禁用重定向和传输转码。支持字节范围以便续传。收到完整的 200 响应时从头下载。保留已安装版本所需的文件。应用读取包内清单，在首次使用时逐个取文件。游戏仍使用原来的路径。缓存文件在原子写入前和复用时核对存储字节数及 SHA-256。正在使用的文件不会被淘汰。加载失败时提供重试或离线入口。分组便于部署，不会自动预加载整个章节。

媒体由发行方托管。这条路径不接入苹果资源托管，也不更新可执行代码。更换清单需要重新构建应用。用真实站点验证文件缺失、下载中断、重启与存储不足。私有符号、签名文件和上传凭据须远离媒体服务器。

## 观察模拟器长时间运行

使用普通模拟器构建和新的结果目录。命令创建独立的模拟器，带 `--egret-soak` 启动应用，保存测量记录，并在结束时删除本次创建的模拟器。

```bash
python3 -B runtime-sdk/ios/verify-simulator.py --app "$OUT/build/simulator/product/EgretPlayer.app" \
  --id "$EGRET_BUNDLE_ID" --out "$OUT/observations" --soak-seconds 600
```

可选 10 至 3,600 秒。采集器约每 10 秒活跃时间在 `submissions.jsonl` 中保存一条累计记录。包括 CPU 成功提交帧的间隔、向上取整的毫秒数第 50、95 和 99 百分位（1,001 表示超过一秒）、最长间隔、目标帧率、中断次数、温控状态和可用时的进程内存占用。记录缺失、进程变更、严重或危急温控状态都会导致验证失败。后台时间不计入测量。静态场景可能停止提交并触发停滞告警。请在相同负载下比较。模拟器结果无法证明硬件呈现时序、耗电量或真机温度。关闭调试检查的真机发行包不包含采样器。

## 帧数据缓冲

渲染器在重新进入 JavaScriptCore 前，同步复制每个帧包或几何批次一次。调整画面尺寸时保留原始快照供重试。两个 CPU 缓冲区各自最多缓存 2 MiB，待最后一个读取方释放快照后再复用。传输结束后不再保存 JS 的临时指针。

Metal 编码器把工程的顶点、索引和可选颜色数据合并为一次上传。旧格式顶点和 World3D 实例的变化区间共用这套缓存。已确认的网格和未变化的实例数据沿用原有驻留规则。上传缓冲区按需增长，其中三个各自最多缓存 256 KiB，另三个各自最多缓存 2 MiB。GPU 读取完成后才可复用对应缓冲区。合适的缓冲区都在使用时，或数据超过缓存容量时，临时分配内存以避免等待。收到内存警告或释放渲染器时清空两类缓存。上述上限仅针对缓存的数据，仍在执行的命令、临时分配及驱动开销另计。

## 验证构建结果

应用转为非活跃时，iOS 宿主暂停新的绘制。在释放帧资源和命令队列前，宿主等待 Metal 调度最近提交的命令缓冲区。纹理上传、画面呈现和回读共用这一队列。草料场模拟器检查要求系统切后台的回执包含 `gpuWorkScheduled` 并且值为真。此前一次实体 iPhone 进程退出的调查见[真机记录](../../verification/devices/ios-snowtemple-game-package-20261129.json)。[Apple 关于 Metal 应用切后台的说明](https://developer.apple.com/documentation/metal/preparing-your-metal-app-to-run-in-the-background)
要验证返回主屏幕再进入游戏后进程 ID 是否保持不变，请暂时关闭**设置 → 开发者 → 快速App终止**，测完后恢复原设置。开启时，iOS 会终止后台游戏，再次打开会从已保存的检查点恢复。[Apple 开发者技术支持](https://developer.apple.com/forums/thread/840468)

托管 macOS 15 ARM64 门禁显式匹配 Xcode 26.2、iOS SDK 和 26.2 模拟器，而不采用执行机旧版默认 Xcode。验证器可指定精确的 `--runtime-version` 及 `--device-name`，防止环境静默变化。安装前检查 SpringBoard 已运行；只有新增的有界就绪查询允许重复。每次应用安装和启动仍只尝试一次；原有合成屏幕等待以及回执、画面检查均保留原有界限。失败时保留 `simulator-failure.json` 及系统服务诊断。[执行机工具链清单](https://github.com/actions/runner-images/blob/macos-15-arm64/20261123.0558/images/macos/macos-15-arm64-Readme.md)。

```bash
node --test runtime-sdk/ios/scene.test.mjs runtime-sdk/ios/assets.test.mjs runtime-sdk/ios/images.test.mjs runtime-sdk/ios/project-2d.test.mjs
xcrun --sdk macosx clang -Wall -Wextra -Werror -fobjc-arc -O2 -framework Foundation -framework JavaScriptCore -framework Metal -framework AVFoundation \
  runtime-sdk/ios/test-binary-bridge.m runtime-sdk/ios/app/AssetReads.m runtime-sdk/ios/app/FrameBuffers.m -o "$OUT/check-bridge"
"$OUT/check-bridge" "$OUT/scene"
node runtime-sdk/ios/check-metal-project.mjs
cargo test --locked --offline --manifest-path runtime-sdk/native/Cargo.toml
python3 runtime-sdk/ios/verify-simulator.py --app "$OUT/build/simulator/product/EgretPlayer.app" --out "$OUT/evidence"
node runtime-sdk/ios/check-receipt.mjs "$OUT/evidence/receipt.json" "$OUT/evidence/restart-receipt.json"
```

验证器创建临时模拟器并启动应用，读取实测记录。JSC 第 0 帧和第 7 帧的指纹须与原 Node 场景一致。有 Metal 设备时，还核对四个参考像素、动画变化、释放纹理后的缺页错误、重建后逐字节一致的画面，以及模拟器实际屏幕截图中的四个对应游戏像素。关闭游戏须退还一张图集。输入验收核对受控原生双触点路由、拖出舞台、暂停前取消、拒绝旧触点及恢复后新触点。终止并重新打开同一模拟器安装后，第二次启动必须读取首次启动的中文及 emoji 存档，再移除该值。模拟器未提供 GPU 时，记录单列该状态。实体 iPhone 签名安装、系统真实触摸与前后台切换、温控和帧时仍须真机实测。

Apple CI 在 `b8652115` 编译了模拟器应用及未签名 arm64 真机应用。iOS 26.2 模拟器报告 `Apple iOS simulator GPU`，四个离屏参考像素与四个系统截图采样点均符合预期，释放并重建后画面逐字节一致，关闭时归还一张图集。两个动画帧产生不同像素指纹。[运行记录和截图](https://github.com/cnedwin/Egret_rebuild/actions/runs/45948081738)

PR #584 的 695435c 在 iOS 26.2 模拟器复验了 Metal 与实际屏幕采样，验证七条受控触点事件，并在另一进程读回中文及 emoji 存档。首轮在 simctl launch 超时，同提交重跑通过。[运行记录](https://github.com/cnedwin/Egret_rebuild/actions/runs/46179680109/job/141088843724) · [回执及截图](https://github.com/cnedwin/Egret_rebuild/actions/runs/46179680109/artifacts/15277177398) · [未签名 arm64 归档](https://github.com/cnedwin/Egret_rebuild/actions/runs/46179680109/artifacts/15276974566)。模拟器使用受控原生触点对象，不是实际手指操作；签名和真机安装仍待验收。

## 独立 2D 场景的效果与运行时图片

便携游戏可绘制经过裁边和旋转的图集区域（EGR3）、带索引的三角网格（EGR4），以及具有线性采样、相加或相乘混合、逐顶点 RGBA 着色的 EGR5 材质。EGR6 支持对子树单独合成颜色矩阵、模糊、发光和描边，各层按绘制顺序与合成裁剪区域叠加。原生帧协议每帧最多允许八个效果组、四级嵌套，逻辑模糊半径最大为八。按实际像素尺寸计算，屏幕绘制目标、隔离效果组的颜色目标和滤镜中间缓冲合计限额为 64 MiB。旧 World3D 配置保留透明 EGR2 界面；经协商的 E3DB 也支持合成 EGR3–EGR6。

完整图页的位图 Alpha 遮罩通过 `ui.alphaMask` 和宿主 `projectMaskVersion` 探针独立准入。设置 `sprite.renderEffect = { alphaMask: bitmap, maskRect: { x, y, width, height } }` 并发布遮罩图片拥有的纹理页。遮罩矩形属于被影响节点的局部坐标，与 Bitmap 自身的舞台变换无关。Metal 从实际像素中心映射到逻辑舞台及效果局部坐标，半开区间内最近邻采样透明度，并在模糊、颜色矩阵和发光完成后乘到最终预乘色上。不新增离屏目标；遮罩驻留和原槽位替换复用现有图页生命周期。该能力适用于独立 EGR6 和 E3DB 高级 HUD。Metal CI 夹具用真实显示列表捕获验证五个场景、三十个解析像素、缺页拒绝、替换及同拍恢复；实体 iPhone 验收另行记录。

从浏览器版移植游戏时，应核对遮罩、裁剪和材质。自动生成的形状遮罩图页发布、旋转后边缘不再平行于屏幕坐标轴或经过斜切的裁剪矩形、效果组以外的擦除，以及可跨帧复用的 GPU 缓存层，仍需扩展便携宿主。滤色混合，以及从效果组里擦除，由 [EGR8](../../knowledge-base/Cns/docs/rsdk-native-spine-tint.md) 绘制。普通 Graphics 填充路径使用索引网格绘制。参见[浏览器共享帧契约](../../knowledge-base/Cns/docs/shared-render-profile-contract.md)。

iOS 提供 `host.images.decode(bytes, signal?)`，可解码完整的单帧 PNG、JPEG 和静态 WebP 并应用方向信息。返回值是引擎的图像对象，像素原点在左上，采用非预乘 Alpha 的 sRGB 格式。编码数据最大 16 MiB，宽和高分别至多 4,096 像素，同时还要满足引擎自己的图片限制。`host.assets.readBytes(path, signal)` 可读取不超过 256 KiB 的已声明包内资源。较大文件可用 `host.assets.readChunks(path, signal)` 分块读取，在编码数据限额内合并后同步解码。若信号已中止，解码会拒绝。场景关闭后，宿主的图像服务随之结束。

部分编码器将 4:4:4 基线 JPEG 的每个分量存为垂直排列的两个块。若 ImageIO 已解码像素却报告文件意外结束，解码器会先验证支持的单扫描布局、每个编码块和末尾填充，再接受这张图。扫描数据被截断时，即使保留了结束标记也会拒绝。

`host.images.page(slot, image)` 生成可交给 `currentPages()` 的图页，显示对象使用该页的 `source` 建立纹理绑定。`host.images.updateRegion(page, x, y, patchImage)` 生成相同槽位和尺寸的新页。如需改变尺寸，使用 `page(slot, anotherImage)`。为新图像绑定纹理租约，并在 `currentPages()` 返回的新数组中发布新页。局部更新会创建新的不可变 CPU 图像，上传修改后的整页。在独立 2D 场景中，同槽替换期间新旧纹理同时计入 Metal 的 64 MiB 图集预算。上传被拒绝时，该槽的原纹理仍然有效。再次请求同一帧号会复用先前的捕获。重建渲染器时，宿主根据当前页描述从 CPU 图像重新上传。

[七个场景的测试游戏](examples/advanced-2d/board.mjs) 通过引擎正常的显示对象使用这些接口。在 Mac 上运行 `node runtime-sdk/ios/examples/advanced-2d/prepare.mjs <新的工程目录>`，再按上文开发签名 IPA 命令打包。点击舞台切换场景，当前场景会自动存档。用 `node runtime-sdk/ios/examples/advanced-2d/check-screen.mjs <场景名> <系统截图.png>` 核对画面参考色。场景名依次是 `atlas`、`mesh`、`material`、`effects`、`png`、`patch` 和 `jpeg`。[真机验证记录](../../verification/devices/ios-advanced-2d-device.json)

2026 年 11 月 30 日，在 iPhone 15 Pro Max 上，XCTest 经系统派发七次点按，依次切换画面并回到首个场景。在局部更新画面按下主屏幕键，再激活游戏，截图与切换前相同。在 JPEG 画面终止应用并冷启动，截图也与终止前相同。[系统点按与生命周期验证](../../verification/devices/ios-advanced-2d-touch-20261130.json)

## 组合 Standard 材质贴图

原生播放器的 `worldComposableVersion() >= 4` 时独立开放 `world3d.composablePbrMaps`，不要求启用额外灯光或阴影选项。使用 `createPortableWorld3D(view, {composableWorld3D:true, composablePbrMaps:true, residentGeometry:true, streamGeometry:true})`。Standard 材质的 `emissiveMap` 从驻留 sRGB 颜色视图采样，乘以既有自发光系数；`occlusionMap` 使用线性数据视图红通道及 0–1 的 `occlusionStrength`，仅作用于环境光和半球光。限定 UV0 及既有 repeat/线性/mipmap 采样契约，不增加新的材质着色器接口或贴图缓存。

Metal 每次绘制重置这两种贴图绑定，保留既有绘制顺序、蒙皮、实例、透明度、阴影和几何事务。Mac 原生夹具在实例与普通网格混合的场景中核对解析颜色像素、错误贴图用途拒绝、同槽替换且无几何或实例重传、完整恢复、直接光照保持及资源释放。该夹具并非实体 iPhone 性能验收，也不表明其他材质及特效已支持。

[可组合颗粒指南](../../knowledge-base/Cns/docs/rsdk-native-composable-particles.md) 说明 v5 叠加组及独立记录的原生验证。

## 完整文字段与共享 UI 图页

原生游戏可以在共享定义及 `nativeCapabilities.required` 中要求 `ui.text`。新的 Apple 宿主只有实际提供图片解码、完整文字段测量、墨迹边界、书写素边界及绘制操作，以及清单分块读取，才暴露 `host.raster`。仅提供 `host.text.rasterizeGlyphs` 的旧宿主仍保留独立的字形图集能力，不会误报完整文字段支持。严格导出检查描述当前源码播放器配置，并不代表已安装的第三方包已通过验收。

CoreText 对整个字符串塑形，按选定系统字体族、字重、斜体及原生字体回退完成测量和绘制。`measureText` 返回进宽；`measureTextInk` 返回上升量、下降量及相对基线的有符号墨迹矩形；`graphemes` 返回具有有效 UTF-16 边界的原生组合字符段；`drawText` 从逻辑上升盒顶部绘制带样式的文字段，按指定最大宽度压缩、填色并可选描边，返回自有、从上到下的直通 Alpha sRGB RGBA8 像素。游戏现有换行排版使用真实测得的进宽及书写素边界，而非估算字符宽度。

```js
const runs = [{ text: 'Egret 白鹭 Á 👩‍👧', size: 24, weight: 600, fontFamily: 'sans-serif' }];
const [width] = host.raster.measureText(runs);
const [ink] = host.raster.measureTextInk(runs);
const image = host.raster.drawText(280, 48, [{
  ...runs[0], x: 6, y: 4, maxWidth: 268,
  color: '#f4e8d0', strokeWidth: 1, strokeColor: '#305070'
}]);
```

在 `openSharedGame` 或 `openEngineProject` 的初始化中，可用 `services.raster.acquireText(width, height, runs)` 复用既有租约式文字图页缓存，游戏使用 Bitmap，在替换或关闭时释放租约，而不是维护第二套纹理。PNG 通过 `loadPng(path, width, height, signal)` 复用清单分块读取和 `host.images` 的 ImageIO 解码器，编码数据上限 8 MiB，解码尺寸需与请求一致。绘制最多 1,048,576 像素、各轴不超过 4,096；每次不超过 256 个文字段，单段不超过 4,096 个 UTF-16 单元（文字与字体族合计 43,690 单元）。显式取消或场景关闭时拒绝新栅格操作，终止待完成文件读取。

各平台和系统版本的实际字体与 Unicode 实现可能不同。这项能力不声明可选 Paragraph 的完整几何／字体集合服务，也不嵌入外部字体或 WebView。集中 JS 测试覆盖能力协商、非法 UTF-16、所有权、取消及真实共享游戏图页租约。macOS 的 iOS CI 编译 `test-run-raster.m` 与生产 CoreText／JavaScriptCore 绑定源码，验证实际塑形、回退、描边、书写素和 RGBA 像素；不能将其当作实体 iPhone 验收。
## 原生单行与多行文字编辑

在既有跨平台原生游戏内，使用与 Android、HarmonyOS 相同的 `services.editText(options, signal)` 契约。游戏必须依赖编辑能力时，在 `nativeCapabilities.required` 声明 `host.textEditor`。iOS 仅在实际原生编辑版本及请求唤醒桥存在时公布此能力；旧二进制拒绝该能力。

```js
const result = await services.editText({
  text: '名字', multiline: false, maxLength: 24,
  onFocus() { /* 原生焦点已到达 */ },
  onChange(text) { /* 已提交的原生文字 */ }
}, lifetime.signal);
if (result.status === 'confirmed') saveName(result.text);
```

UIKit 面板使用 UITextField 或 UITextView、系统键盘和原生选区。安全区域与键盘约束随视口变化调整。单行回车确认；多行回车插入换行；两种布局均有独立的完成和取消按钮，文字由 UIKit 按系统语言给出。应用的 `CFBundleLocalizations` 声明了英文、简体中文和繁体中文，其他语言显示英文。声明了 `host.textEditorValue` 的宿主，`onFocus` 会收到带 `setText(text)` 的对象，用它可以改写打开着的输入框，例如去掉游戏不允许的字符；标记态文字在提交前不改写。标记态输入法候选不被过滤，也不会发布为已提交文字；候选存在时按完成只提交候选，再次明确操作才确认对话框。支持 `inputMode: 'tel'`、`digitsOnly` 及 1–8192 UTF-16 单位上限。新请求替换旧请求；切后台取消，Abort 或关闭时移除面板并拒绝迟到回调。编辑不依赖网络服务，不改变完整文字段栅格契约。

Node 回归覆盖已有公共接口、取消、替换、回调顺序、UTF-16 及能力握手。iOS 模拟器参考应用两次启动均运行受控 UIKit 检查，涵盖实际首响应者、文字和选区、标记态抑制与提交、确认和取消、数字输入及过期控件。其 `nativeEditor` 回执是 `verify-simulator.py` 的必须条件，测试与生产环境使用同一 UIKit 所有者。模拟器与实体 iPhone 的结果需分别记录；真人中文输入法、实体键盘及真实 iPhone 布局仍需单独验收。

## 场景线性后处理与 HUD 合成

原生组合版本 7 的播放器独立支持 `world3d.composablePost`。通过 `createPortableWorld3D(view, {composableWorld3D:true, composablePost:true, residentGeometry:true, streamGeometry:true})`，由 view 返回 scene/camera 及有界 `post` 描述（例如 `{exposure:1.25,bloom:{threshold:1,knee:.25,intensity:.8,levels:3},fxaa:true,vignette:.3}`）。省略描述即恢复旧渲染路径。

Metal 使用场景线性 RGBA16Float 世界附件与对应不透明、普通透明和叠加混合管线；保留已有深度、雾、材质、蒙皮和实例路径。沿用 World3D 的五点阈值降采样及八点叠加升采样形成泛光，仅分配适合实际尺寸的有效层数。HDR 保留至最终 ACES/曝光/亮度、饱和度、对比度及暗角；可选 FXAA 先处理显示编码的 RGBA8 中间图、再解码至最终 sRGB 目标。EGR6 透明 HUD 随后绘制，颜色不受调色或泛光影响。共享解码器核算目标尺寸预算，同布局持续复用；关闭、缩放及恢复时释放当前布局。暂不包含自定义后处理钩子、SSAO 或任意后处理着色器。

Mac Metal 夹具核对旧路径与场景线性普通/叠加像素解析值、调色、边缘平滑、对象之外的泛光、高级 HUD 不变、目标分配复用、关闭重启、大小调整及同帧字节一致恢复，稳态无几何或实例上传。夹具并不证明实体 iPhone 性能或完整原游戏画面一致。

## 可选原生 HTTPS 与 WSS

应用默认离线。仅在需要时，使用明确网络源配置准备同一个游戏：

```json
{"schemaVersion":2,"origins":["https://api.example.invalid","wss://socket.example.invalid"],"webSocketRedirects":"reject"}
```

```bash
node runtime-sdk/ios/prepare.mjs --project "$GAME" --esbuild "$BUNDLER" --network ./network.json --out "$OUT/network-scene"
```

签名 IPA 工具 `package-game.py` 同样接收 `--network`；准备阶段生成严格的规范配置，签名归档检查核对实际打包字节。源码导出仅在选择配置时报告 `network`，运行时再检查实际原生提供者版本及唤醒、关闭回调。iOS 对版本 1、2 的输入均严格拒绝 WSS 跳转。使用 `@egret/native-player-network` 的 `createPlayerNetwork`，传入原有 `host.host` 和生命周期信号，协议限制见[共享 HTTP 与 WSS 契约](../../knowledge-base/Cns/docs/native-network-production.md)。

临时 Foundation NSURLSession 使用系统 TLS 信任，不保存 Cookie、凭据或缓存。HTTPS 返回状态和允许的响应头，同时最多四个在途请求，超时为 12 秒，每个请求或响应正文上限为 4 MiB。最多同时使用四条 WSS 连接，每条连接可排队 64 条消息，同时只允许一个等待读取，正常关闭码 1000 的截止时间为 2 秒。单条二进制消息上限为 1 MiB，UTF-8 文本消息上限为 256 KiB。队列溢出会关闭连接。两种传输都检查打包配置指定的协议、主机和端口，即使跳转目标也在许可列表内，仍会拒绝跳转。

使用 UTF-8 文本时，给 `network.connect` 传入 `{allowText:true, signal}`。通过 `sendText(text, signal)` 和 `receiveText(signal)` 按序收发文本，省去额外字节数组。支持合并确认的宿主会在下次读取时一并确认上一条消息，旧宿主仍单独确认。`receiveText()` 拒绝二进制消息后，可用 `receive()` 读取原消息。用完后应关闭连接。桥接确认只释放队列空间，游戏操作是否生效须以应用层回执为准。

Node 测试核对共享请求邮箱、实际开启与离线拒绝的导出。iOS CI 还编译生产 Foundation 提供者并执行受控原生检查：NSURLProtocol 驱动 HTTPS 响应、取消和上限；受控 WebSocket 任务驱动真实所有者及跳转委托、确认消费、正常关闭和迟到回调。此检查未连接真实 TLS 服务，也不等于已签名 iPhone 验收。实际 TLS/WSS 握手、跳转目标零访问和设备生命周期仍待受控真机运行。[Apple WebSocket 任务契约](https://developer.apple.com/documentation/foundation/urlsessionwebsockettask) · [跳转委托](https://developer.apple.com/documentation/foundation/urlsessiontaskdelegate/urlsession(_:task:willperformhttpredirection:newrequest:completionhandler:))。

## 原生接口

`runtime-sdk/native/include/egret_frame2d.h` 提供 `egret_frame2d_create/page/decode/destroy`，每个解码器由一条渲染线程持有。贴图成功上传后，使用 1–255 号槽登记尺寸，0 号白色纹理供纯色图元绘制。传入零尺寸释放已登记的槽。顶点和绘制批次由解码器持有，调用方可读取至下次解码或销毁。每个批次含贴图槽、顶点范围、透明度、UV 裁剪和左上原点的物理像素裁剪。解码失败会清空输出视图。

设置 `residentGeometry: true` 后，Metal 可以在已确认的前序帧上绘制 E3D3/E3D4/E3D6。前序几何缺失时，宿主从同一游戏时刻的完整帧恢复。重建渲染器后重新建立网格缓冲。

基础 EGR2 使用常规混合和最近邻采样，在不透明底色上绘制四边形，支持半透明贴图、图集裁切和轴对齐裁剪。原生 3D 通过 `egret_world3d.h` 的 Rust 接口绘制刚体和每顶点四权重的 E3D5 蒙皮网格。iOS 宿主支持系统字体的完整文字段栅格、字形图集与具名音频资源播放。独立协商的 E3DB 数据段支持补光、点光源和雾（v2）、单方向阴影（v3）、两种 Standard 材质图（v4）、叠加粒子实例 Alpha（v5）、平面反射（v6）、场景线性后处理（v7）及[逐用途采样器](../../knowledge-base/Cns/docs/rsdk-native-composable-samplers.md)（v8），独立 UI Alpha 遮罩扩展 EGR6。其他阴影与特效及真人输入法仍需单独验收。宿主提供触摸、应用私有存档，并在从后台返回时重建当前使用的纹理页。[JavaScriptCore](https://developer.apple.com/documentation/javascriptcore) · [MetalKit](https://developer.apple.com/documentation/metalkit/mtkview)

组合 RSDK 候选 `efdc4d06577d9c31bcf39a12ae3d363d8ae62dc2` 还通过实际 [Xcode 与 iOS 模拟器任务](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/job/141101093730)。两次独立进程启动均运行原生具名资源桥：五个分块合计 262,147 字节，文字白鹭😀，缺文件、超限、取消、中断及重试均通过。两次均保留四个参考渲染像素、精确重建像素、一个贴图释放、受控 UIKit 触点序列和跨进程私有存档。[回执与截图](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/artifacts/15278967425) · [未签名设备归档](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/artifacts/15278409617)。以上不是实体 iPhone 签名安装验收。

[最终 #650 Apple 证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-ios-ui-20261130.json)：2bad20ce 的 CoreText 生产源码检验实际通过度量、字距、Unicode、样式、回退、描边及自有 RGBA 检查；受控 UIKit iOS 模拟器也通过，与实体 iPhone 和真人输入法验收分别记录。
