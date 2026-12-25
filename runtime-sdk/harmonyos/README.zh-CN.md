# HarmonyOS Runtime SDK 宿主

[English](README.md)

HarmonyOS NEXT Stage 应用在系统 JSVM 中运行客户游戏，通过 ArkTS XComponent、NativeWindow 和 EGL/GLES3 显示画面。EGR2–EGR6 与便携 World3D 共用 Android 的 Rust GLES 渲染器。默认示例使用 320 × 192 舞台，触屏可移动方块。[草料场首战](../../knowledge-base/Cns/docs/native-portable-model.md#草料场首战的分批上传)演示分批载入两名蒙皮角色并在同一场景交战。

## 构建 HAP 工程

在 Egret 仓库安装 Node 26.7.0、pnpm 11.25.0 与 Rust 1.100.0。准备具有 API 12 支持的 HarmonyOS 官方 DevEco Studio/CLI 和原生 SDK，并遵照厂商配置及签名说明。首阶段目标为 arm64-v8a，以 API 12 作为原生接口下限而非对所有旧机型作出验收承诺；选择当前厂商 SDK 与适用的目标 SDK；产物不是 Android APK。

```sh
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix ./work/harmony-bundler --no-save --ignore-scripts esbuild@0.28.2
rustup target add aarch64-unknown-linux-ohos
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-game --bundle com.example.mygame --name "My Game" --version-code 1 --version-name 1.0.0
node --test tests/native/runtime-sdk-harmony-session.test.mjs
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-game
cd ./work/harmony-game
node build.mjs --doctor
node build.mjs --native
```

输出工程包含游戏 bundle、应用标识、Rust 原生源码及 C 头文件、CMake/ArkTS Stage 文件及分发许可声明。不复制签名凭据、开发者专属绝对路径、旧 HAP 或无关依赖树。Rust 工具实际生成 ARM64 静态库，并不直接生成 HAP。用 DevEco Studio 打开工程目录，选择官方 SDK，同步工程，在 Signing Configurations 中绑定真实设备和签名团队。也可以按官方指引完成 CLI 环境配置，并在准备好的工程内执行：

```sh
ohpm install --all
hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
```

用 `buildMode=debug` 构建的包会把游戏的 console 写进系统日志，标签是 `EgretGame`，用 `hdc shell hilog -T EgretGame` 查看。游戏没有因此停下的错误，例如某个标签画不出来，只在那里能看到。每两秒还有一行，写明显示了多少帧，每一步的平均和最长耗时（游戏的定时器和脚本、图片上传、绘制、等待屏幕），以及画了多少次。正式包不写这些内容。

正式签名使用自己的签名配置和 `-p buildMode=release`，安装与 App Pack 打包依赖适用的 SDK 及厂商工具。不要把签名凭据放进引擎仓库。

使用 Windows 版 DevEco Studio 26.0.1 的商业 SDK 时，生成的工程也可以直接通过本地命令构建。指定安装根目录后，工具先用选定的 Rust 1.100.0 交叉编译静态库，再通过 DevEco 自带的 Node、JDK 和 SDK 调用 Ohpm 和 Hvigor。

```powershell
node build.mjs --hap --deveco 'C:/Program Files/Huawei/DevEco Studio'
# 在此输出工程中生成开发签名后：
node build.mjs --hap --deveco 'C:/Program Files/Huawei/DevEco Studio' --signing-config default
```

新工程没有产品签名。第一条命令会生成未签名 HAP。DevEco 26.0.1 自动签名可能仅将签名材料存入 `.sign/sign-config.json5`，尚未把该名称关联到默认产品。第二条命令将指定的现有鸿蒙本地配置关联到产品，生成 `entry-default-signed.hap`。当配置缺失、存在歧义或与既有选择冲突时，工具会报错。开发签名流程不等同于发行签名。使用应用所有者配置的正确签名和 `--build-mode release` 可构建发行模式应用。源码套件不需要签名文件及 IDE 元数据。[华为自动签名指南](https://developer.huawei.com/consumer/cn/doc/doccenter-deveco-studio/ide-signing-auto/)

便携游戏的 `project.json` 声明 `orientation: "landscape"` 或 `"portrait"` 后，生成的 EntryAbility 使用对应启动方向。省略该字段时由系统决定方向。[模块配置说明](https://developer.huawei.com/consumer/en/doc/HarmonyOS-Guides/module-configuration-file/)

## 游戏脚本的运行速度

鸿蒙默认不为应用的脚本提供即时编译。在 Mac 上，模板《灯湾夜市》的脚本没有即时编译时约慢五倍。在一台 Maleoon 910 手机上，Wing 的两款模板每帧有 18 到 27 毫秒是脚本，绘制约 1 毫秒。

- 应用要获得即时编译，需要受限权限 `ohos.permission.kernel.ALLOW_EXECUTABLE_FORT_MEMORY`。请在 AppGallery Connect 提出申请，并说明用途。参见 OpenHarmony 的[申请 JIT 权限](https://gitcode.com/openharmony/docs/blob/master/en/application-dev/napi/jsvm-apply-jit-profile.md)（英文）。
- 获批以后，用新的 profile 签名，并在导出工程的 `entry/src/main/module.json5` 里把这个权限加进 `requestPermissions`。没有获批就声明它的应用无法安装，所以导出时不会写上。设备开启安全护盾模式时，所有应用都没有即时编译。
- 本工程没有在获得该权限的情况下运行过，它在手机上的效果没有测量。
- 没有它时，请少用脚本绘制：移动、淡出形状，不要每帧重画；控制同时移动的节点数；每帧要改变许多节点的效果，改用着色器。

## 准备《灯影·闹天宫》2D 游戏

现有《灯影·闹天宫》原生适配器在 Android 和便携 HarmonyOS 宿主上共用同一个引擎项目定义。使用[实际游戏的固定提交](https://github.com/cnedwin/PortedGamesEgret/tree/7b774670237666d73247cc793c55530f7f7c1e5f/LanternShadows)以及覆盖其文字、允许使用的 TrueType 字体。准备阶段按原有规则校验固定版本章节、图片和 Spine 源码，保留许可声明。受限大小的图片分片转换为直通 RGBA，字形图页由所选字体实际测量和绘制。请提供字体的原始许可文件。字体原文件留在构建机，输出工程携带字形图、度量、许可和输入指纹。

```sh
node runtime-sdk/examples/lantern-shadows/prepare-portable.mjs /path/to/LanternShadows out/lantern-game \
  --font /path/to/NotoSansSC.ttf --font-license /path/to/OFL.txt
node runtime-sdk/harmonyos/prepare.mjs --project out/lantern-game --verify-delivery-inputs --esbuild /path/to/esbuild \
  --out out/lantern-harmony --bundle org.egret.example.lantern --name "Lantern Shadows"
node runtime-sdk/examples/lantern-shadows/check-portable.mjs out/lantern-harmony
cd out/lantern-harmony
node build.mjs --hap --deveco 'C:/Program Files/Huawei/DevEco Studio'
```

适配器与 Android 版本共用原游戏三幕章节和操作规则，包括 Spine 皮影动画、可裁剪滚动的戏单、旗帜网格、暂停与战绩。原有对照适配器默认静音；需要保留原作音效和三幕配乐时，可按[灯影原生音频指南](../../knowledge-base/Cns/docs/runtime-sdk-harmony-lantern-audio.md)显式启用有界 PCM 准备。预制字形和图片目录为固定游戏的本地构建优化，通用运行时字体排版和任意图片解码另行验证。Node VM 检查执行真实打包入口，不代表实体 JSVM 与 GPU 的表现。该检查捕获 184 帧 EGR5 命令，单帧最大 57,200 字节，并验证重新发布当前 39 页纹理及关闭游戏。

2026-11-30 使用商业 DevEco 26.0.1 SDK 构建的 ARM64 开发签名 HAP（35,190,168 字节），在华为 Pura 70 Ultra（HarmonyOS 7.0.0.111）实体手机上实际运行。通过系统触点操作，横屏菜单进入第一幕；长按向右移动至训练木人，棍击出现可见火花且毛发计量亮起一格。暂停后切后台四秒，再次进入仍在同一进程且保留暂停画面；随后继续演出并跳跃。暂停前后的 2,074 × 1,167 游戏区域像素对照，所有通道差值均不超过 1/255。这是开场玩法及前后台恢复验证，不等同于全部章节通关、强制 GPU 丢失、性能测量或正式发行签名验收。该历史 HAP 为静音，随后可选 PCM 音频及其真机记录另列。后续章节完整通关和冷启动读取战绩仍需鸿蒙真机核对。[实体设备及打包帧记录](../measurements/harmonyos-lantern-shadows.json) · [Noto Sans SC 许可](https://github.com/google/fonts/blob/main/ofl/notosanssc/OFL.txt) · [既有 Android 对照](../measurements/fold7-lantern-shadows.json)

## 可选原生网络服务

离线工程不申请联网权限。商业 HarmonyOS 工程通过与 [Android 播放器](../android/network/README.zh-CN.md) 相同的版本 1 源配置启用 NetworkKit 网络服务：

```json
{"schemaVersion":1,"origins":["https://directory.example.org","wss://gateway.example.org"]}
```

```sh
node runtime-sdk/harmonyos/prepare.mjs --project ./work/my-game --network ./network.json --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-network-game
```

联网工程要求 HarmonyOS 6.1（API 23）及以上，以确保 HTTP 服务可明确禁用重定向。离线工程仍保持 API 12 下限，公开 OpenHarmony 构建不受影响。导出器为联网工程添加 `ohos.permission.INTERNET`，启用 ArkTS NetworkKit 提供者。源配置须使用不含用户信息、查询、片段或路径的规范 HTTPS/WSS 源地址。TLS 使用系统证书验证，拒绝明文网络。

```js
import { createPlayerNetwork } from '@egret/native-player-network';

export async function openGame(host) {
  const client = createPlayerNetwork(host.host);
  const directory = await client.request('https://directory.example.org/worlds', {signal:host.signal});
  // 解析 directory.bytes，然后用 client.connect(...) 和原游戏包协议。
}
```

鸿蒙打包也支持原 Android 导入名称 `@egret/android-player-network`。HTTPS GET、HEAD、POST、PUT、DELETE、OPTIONS 与二进制 WSS 收发、主动关闭和数据包确认统一使用现有 JavaScript 客户端。单次数据上限 32 KiB，支持四个并发 HTTP 请求、一个 WebSocket、八帧待收数据，以及各一个等待收发请求。JSVM 不依赖浏览器，每项异步操作分配独立编号，退出游戏时取消待处理工作。取消接收时，已到达的数据在确认前仍可读取。

HTTPS 通过 `maxRedirects:0` 拒绝重定向，系统可能返回重定向上限错误。系统 WebSocket 连接检查初始 WSS 源和服务器证书，但目前的 WebSocket API 未提供禁用重定向或检查最终源的选项。商业设备上的 WSS 重定向隔离仍待校验，版本 1 配置保留直接连接可信 WSS 服务的既有行为，并报告平台默认跳转行为。版本 2 严格配置在能够证明禁跳转前，会在打开系统传输前拒绝 WSS。支持限定 HTTP 请求及响应头，参见[生产网络契约](../../knowledge-base/Cns/docs/native-network-production.md)。不开放明文协议、浏览器 fetch、任意 TCP/UDP 或渠道 SDK。

商业 HarmonyOS 26.0.1 SDK 已完成编译和打包。行为测试使用实际 ArkTS 提供者代码并替换系统传输层，覆盖请求校验、队列、错误、取消、确认及过期句柄。搭载 HarmonyOS 7 的 Pura 70 Ultra 已用开发签名 HAP 收到 HTTPS 200 响应并逐字节回显 WSS 的三个二进制字节，同时拒绝未许可源、通过派发前取消。第一次 Postman 公共 WSS 端点在手机上失败；Windows Node 26 发送相同二进制消息对照时连接异常关闭。替换成有公开文档的回显端点后，两端均通过。[真机证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-network-20261130.json)。

真机验证时，在游戏入口引入 `examples/network-probe.mjs` 的 `createNetworkProbe({httpsUrl, socketUrl})`，配置自己的 TLS 服务端（WSS 服务应回送二进制消息）。四个色块依次代表 HTTPS、WSS、拒绝未授权源及取消操作；WSS 色块下三个色条依次代表连接、发送及接收比对。绿表示通过，红表示失败，灰表示未配置或尚未进入本阶段。该次真机验证尚未覆盖 TLS 拒绝、重定向、吞吐和服务端资源回收。

[NetworkKit HTTP 扩展和参数](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/js-apis-http/) · [NetworkKit WebSocket](https://developer.huawei.com/consumer/en/doc/harmonyos-references/js-apis-websocket/) · [WebSocket 客户端生命周期](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/websocket-connection/)。

## 构建 OpenHarmony API 20 未签名 HAP

同一份游戏可以用 `--target openharmony-api20` 生成工程。准备 JDK 17、上文的 ARM64 Rust 目标，以及 [OpenHarmony 6.0 Release 公开 SDK](https://github.com/openharmony/docs/blob/master/zh-cn/release-notes/OpenHarmony-v6.0-release.md) 的五个 Windows 组件。在 `<公开 SDK>/20` 下放置原版 `ets`、`js`、`native`、`previewer` 和 `toolchains` 目录。Windows 上 SDK 根目录路径请短于 100 个字符。生成工程使用华为官方 npm 源，固定 Hvigor 和 Stage 插件为 5.8.9。[官方源配置](https://developer.huawei.com/consumer/cn/doc/harmonyOS-guides/ide-hvigor-plugin/)。

```sh
node runtime-sdk/harmonyos/prepare.mjs --target openharmony-api20 --project ./work/pennant --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/public-pennant
cd ./work/public-pennant
npm install --ignore-scripts --no-audit --no-fund
node build.mjs --hap --sdk /path/to/public-sdk
```

`--project` 指向已有的便携游戏工程。要复跑旗帜示例，先运行 `node runtime-sdk/examples/portable-skin/prepare.mjs ./work/pennant`。构建脚本编译 Rust，再调用 Hvigor 生成 Release 产物 `entry/build/default/outputs/default/entry-default-unsigned.hap`。清单声明 OpenHarmony、目标 API 20、最低 API 12 及设备类型 `default`。若 IDE 生成了 `local.properties` 并指定 SDK，请让它与 `--sdk` 指向同一目录。两者冲突会在编译前报告。 安装到设备还需要适用的签名。默认 `harmonyos` 目标保留商业手机、平板配置，使用 DevEco SDK。

## 客户游戏入口

通过 `--entry <本地 ES 模块>` 配置其他游戏。导出 `openGame(host)`，沿用 [iOS 的可移植场景契约](../ios/README.zh-CN.md)：返回逻辑 `width`、`height`、初始图集 `pages`、同步 `capture(tick)`、幂等 `close()`。游戏还可沿用 iOS 的 `input({type,id,x,y,dx,dy})`、`pause()` 和 `resume()` 回调。触点类型为 down/move/up/cancel，坐标及变化量为逻辑舞台单位，触点编号为正整数。公共输入会话最多跟踪 10 个触点，暂停、布局变化与 Surface 销毁取消旧触点。方块示例只接受第一个控制触点，直到它结束。

此方案的能力边界：

- 逻辑尺寸为 1–16,384，最多 255 个唯一图集槽，紧密排列直通 RGBA8 图集每页每边至多 4096 像素，合计至多 256 MiB。两帧之间保留多少取决于手机内存，见[原生播放器的图片与内存](../../knowledge-base/Cns/docs/native-texture-memory.md)。重建渲染器后由游戏重新发布当前仍在使用的全部图集。
- 2D 支持不透明输出的独立 EGR2–EGR6 项目帧。3D 支持带索引网格的完整 E3D1/E3D2 帧，可选用 E3D5 在同一帧绘制蒙皮和刚体。每次绘制可使用基础色贴图，深度和透明 EGR2 界面共用这一帧。桥接命令单包上限 2 MiB，游戏脚本上限 16 MiB。宿主在 VM 退出时报告尚未完成的关闭操作。
- UIAbility 前台状态及页面可见性控制有界宿主时钟和 EGL 代；后台保留 JS 游戏状态。上下文或 Surface 失败时，仅在正确所有上下文上销毁 Rust GPU 所有者，否则放弃旧上下文的 GPU 删除操作。逐帧桥接同步借用 JSVM ArrayBuffer，不将其指针留存。
- Surface 重建时重新上传固定图集，为标有 `worldColor: true` 的图页重建多级纹理。下一帧包含完整 3D 场景。共享渲染器管理每个 Surface 的颜色和深度目标，最后叠加 2D 界面。
- 分批路径支持 E3G1 几何、E3D7 绘制、法线和金属度／粗糙度贴图、顶点色和自发光颜色。扩展光照与混合 World3D 高级界面通过下文可选通用 GLES 档位启用。网络、包内音频与原生栅格是独立宿主服务。白鹭 5 兼容和真机帧调度性能仍待验收。

## 占满窗口的游戏

在 `project.json` 里写 `"dynamicViewport": true`，游戏就会占满整个窗口，不再按舞台比例居中留边。应用会收起系统栏，页面铺到系统栏下面。页面测量绘制表面的大小，以及系统栏、挖孔和导航条盖住的部分；游戏打开时就能从 `host.viewport.current` 读到这些数值，单位是屏幕单位（vp）。窗口大小变化时（例如展开折叠屏、分屏），游戏在下一帧之前通过 `resize(viewport)` 得到新的数值。游戏还没有按新大小画出画面时，落在上面的触摸会被丢弃。游戏需要提供的接口与 [Android 播放器](../../knowledge-base/Cns/docs/runtime-sdk-android-parity.md)的同名选项相同。Wing 游戏自带这些接口，写了 `fit` 就会占满窗口。

游戏可以用 `host.viewport.cover({whole, color, shape})` 只占窗口的一部分。`whole` 为假时，画面避开被盖住的部分；窗口方向与 `shape`（带 `width` 和 `height`）相反时，画面保持 `shape` 的比例。`host.viewport.current` 立即变成这一部分的大小，页面把绘制表面移到那里，周围填 `color`（写成 `0xrrggbb`）。Wing 游戏按网页的 `viewport` meta 标签和 `orientation` 自动这样做。

```sh
node --test runtime-sdk/harmonyos/viewport.test.mjs
```

这条命令运行页面里实际使用的计算代码和宿主会话。手机在挖孔、折叠和分屏时上报的数值，还没有在真机上核对。

## 独立高级 2D

独立的 `openGame(host)` 入口可使用共享 GLES3 渲染器执行不透明的项目帧。EGR3 处理裁边与旋转图集，EGR4 按绘制顺序交错索引贴图网格及四边形，EGR5 增加已支持的相乘／相加混合、线性采样及逐顶点颜色，EGR6 为颜色矩阵及光晕等已支持的隔离子树特效提供边界，EGR8 增加滤色混合、双色着色和组内擦除。普通 EGR2 保留原路径。混合 World3D 场景仍使用透明 EGR2 界面。渲染器沿用单包 2 MiB、图集页数及页字节上限。

游戏可通过 `currentPages()` 发布新的不可变快照。独立 2D 的变化槽位由原生上传替换纹理，移除的槽位在绘制前释放。进入新 EGL 代次后，下一帧之前重新上传完整的当前快照。

自制高级 2D 夹具覆盖图集映射、上方叠加 UI 的动态索引网格、混合模式、嵌套裁剪特效，以及返回普通精灵。每次点击舞台中心进入下一页，白色进度条指示当前页。网格页随逻辑步动态变形；对照切后台前后的画面时选择静态页。

```sh
node --test runtime-sdk/harmonyos/advanced-2d.test.mjs
node runtime-sdk/harmonyos/prepare.mjs --entry runtime-sdk/harmonyos/examples/advanced-2d.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-advanced-2d
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-advanced-2d --advanced-2d
```

实际打包的 JavaScript 在裸 Node 环境中通过验证。EGR3/EGR4/EGR5/EGR6/EGR2 包分别为 752/884/908/1,180/728 字节；索引网格随逻辑步变化，槽位 1 完成替换和释放，暂停后旧触点失效；恢复时重新发布相同的图页及帧字节。DevEco Studio 26.0.1 Beta1（API 26）完成商业 HarmonyOS ARM64 未签名调试 HAP 的构建和链接。随后将 3,238,473 字节的签名 Debug HAP 安装到华为 Pura 70 Ultra（HarmonyOS 7、API 26）。系统触控注入依次经过五页并返回首页；14 张全屏截图的 79 个图像颜色点及 70 个选择指示点全部通过，确认实际显示了三个不同的索引网格姿态。进入系统后台四秒后进程保持不变，返回时 1,190,700 个特效页像素完全相同。循环返回图集首页也复现相同的舞台像素。此结果为真机像素及生命周期验证，帧时、真人触控及其他机型仍需单独验收。[签名真机记录](../../verification/devices/harmony-advanced-2d-20261130.json)。

## 跨帧复用几何

在调用 `createPortableWorld3D` 时，将第二个参数设为 `{skinning: true, residentGeometry: true}`。每次创建 EGL 上下文时，首帧发送完整的 E3D1/2/5 命令。上一帧成功交换缓冲区后，E3D3/4/6 增量帧即可引用其中未变化的几何。移动相机或改变姿态时仍会传送当前视图、变换、骨骼矩阵、绘制顺序和 HUD。修改网格时只重新发送变化的几何定义。若找不到上一帧，宿主会请求同一帧的完整快照。暂停后重建绘图表面会开启新的 EGL 代次。

旗帜示例的首帧传送 1,416 字节，移动相机和改变姿态各传送 644 字节，修改一个网格时传送 952 字节。四帧中的几何定义分别占 776、0、0 和 308 字节。Windows RTX 5090 Laptop 上的共享 Rust GLES 入口与逐帧完整提交的像素一致，拒绝错误帧后保留上一次有效几何，重建 EGL 上下文后也能恢复画面。使用 OpenHarmony API 20 构建的未签名 ARM64 Release HAP 已包含新的 JSVM 宿主和渲染器，该历史构建未做鸿蒙真机验收，之后的商用签名验证另行记录。[测量记录及 HAP 校验](../measurements/openharmony-portable-resident.json)

### 在交战中接入第二队角色

动态加载纹理的游戏可提供 `currentPages()`。资源持有关系没变化时，返回相同的数组和页对象。资源组入场或退场时返回新数组，替换同一槽位时使用新页对象。宿主先释放退场的页并上传变化，再绘制当前帧。设备恢复时重新发布当前全部页。释放资源组后调用 `world3D.trimResidentGeometry()`，下一次成功呈现时即可清理已不可见的几何。

《风雪山神庙》的两队敌人共用刀手和弓手模型。选定招式后增加盾手的三页图集，重开后释放这三页。Windows GLES3 对照呈现了 2,455 帧，在 13 个阶段与完整重建逐像素一致。公开 OpenHarmony API 20 已构建未签名的 ARM64 HAP，该历史记录不含签名真机，之后的商用签名验证另行记录。[构建、GPU 测量与设备范围](../measurements/openharmony-portable-yard-chain.json)。

使用 `node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs <SnowTemple> <游戏目录> --encounters` 准备固定版本的游戏，然后在上文的 HAP 构建中指定该目录。运行 `node runtime-sdk/harmonyos/check-prepared.mjs --project <生成的Stage工程> --target openharmony-api20 --encounters` 可回放包内 JavaScript 并核对资源持有关系。

## 打包含贴图的 3D 关卡

[便携 World3D 示例](../examples/portable-world3d/game.mjs) 通过 `host.assets.readBytes` 读取自制索引 GLB 和基础色贴图。触摸后前方的门向一侧移开，露出后面的面板。通过 `--project` 打包入口和 `project.json` 中明确列出的资源。

```sh
node runtime-sdk/harmonyos/prepare.mjs --project runtime-sdk/examples/portable-world3d --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-world
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-world --world3d
node ./work/harmony-world/build.mjs --native
```

要播放带蒙皮的 GLB，请向 `createPortableWorld3D` 的第二个参数传入 `{skinning:true}`。每个顶点最多接受四个关节影响，每次绘制的调色板最多 56 个骨骼矩阵。每帧包含几何和姿态，单包上限仍为 2 MiB。[旗帜示例](../examples/portable-skin/prepare.mjs) 加载预处理后的 GLB，对文件内的动画片段采样，2D 控件绘制在 3D 场景上方。

```sh
node runtime-sdk/examples/portable-skin/prepare.mjs ./work/pennant
node runtime-sdk/harmonyos/prepare.mjs --project ./work/pennant --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-skin
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-skin --skin
```

`host.assets.readText(name, signal)` 严格读取 UTF-8 文本，`readBytes(name, signal)` 返回调用者拥有的字节。整文件读取上限 256 KiB。更大的文件可用 `for await (const part of host.assets.readChunks(name, signal))`。工具按最多 64 KiB 拆分大资源，ArkTS 通过 ResourceManager 异步按需读取，最多同时保留八个请求。取消后丢弃晚到的结果，重试分配新的请求编号。宿主关闭或替换后，旧会话的读取结果会被丢弃。

## 原生图片与带样式文字

JSVM 游戏在使用前检测 `host.images`、`host.raster` 和 `host.text` 能力。鸿蒙原生适配器使用系统解码和绘制的像素，发布与跨平台渲染器一致的不可变 CPU 图片及图页修订描述，不建立第二套资源管理器。

```js
const tile = await host.raster.loadPng('ui/tile.png', 256, 256, host.signal);
const run = { text: 'Egret 你好', size: 24, weight: 600 };
const [advance] = host.raster.measureText([run]);
const [ink] = host.raster.measureTextInk([run]);
const image = host.raster.drawText(256, 48, [
  { ...run, x: 2, y: 0, maxWidth: 252, color: '#ffffff' }
]);
const page = host.images.page(1, image);
const glyphs = host.text.rasterizeGlyphs('A中', 32, 22);
```

`images.decode(encodedUint8Array, signal)` 接收已有资源读取器获取的完整编码字节，不接收路径或任意 URL。桥接复制选定的字节视图，返回直通 Alpha RGBA 像素；`images.updateRegion` 创建新图页描述，不修改旧图页。解码上限为 16 MiB 编码字节和单边 4096 像素，同时还要满足引擎自己的图片限制。可移植 PNG 接口读取清单指定的包内文件，编码字节上限 8 MiB、总像素上限 1 Mi；BitmapData Base64 工具的 PNG 上限为 64 KiB。图像输出根据实际 Alpha 方式将预乘颜色还原为直通 Alpha（存在整数舍入误差），拒绝未知 Alpha 类型而不做假设。API 20 及以上使用 PixelMap 当前 Alpha 方式读取接口，不使用旧接口的信息对象默认值。接口拒绝不合法的尺寸，尊重游戏生命周期；异步包内读取支持取消。原生解码和文字绘制本身为同步调用，不打断已经进入的原生调用。

文字输入按单行塑形；多行布局、换行和文字图片缓存由调用方负责。原生绘制测量文字推进宽度，在有界临时位图中计算墨迹边界。可指定系统字体族、字号、字重、斜体和颜色；绘制支持横向宽度限制和可选描边。一次最多 256 个文字段，绘制与墨迹探测总像素上限均为 1 Mi。测得的宽度包含文字末尾的空格。共享字形图集辅助函数使用测量后的字形单元。`raster.graphemes` 先用系统的 ICU 库，再用 JSVM 的 `Intl.Segmenter`，两者都没有时按自带的规则分字，因此带文字的游戏在任何 JSVM 上都能打开。不同系统的字体度量、回退字形、图片颜色管理和方向处理可能不同。本节只涵盖图文栅格接口；包内音频和文字编辑由其他宿主服务负责。按文件路径同步解码内嵌图片仍不支持。

自制栅格示例生成一张 4 × 4 透明 PNG，绘制中英文文字，并发布真实的白鹭 Bitmap。使用前文相同的 esbuild 和 HAP 构建流程：

```sh
node runtime-sdk/harmonyos/examples/prepare-raster-panel.mjs ./work/raster-panel
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --project ./work/raster-panel --out ./work/harmony-raster
node --test runtime-sdk/harmonyos/raster.test.mjs
```

原生实现使用公开 SDK 的 ImageSource/PixelMap 和 Drawing Typography 接口；API 18 错误重置及 API 20 当前 Alpha 方式读取、颜色空间配置采用可选动态加载，不高于原 API 12 基线引入强制加载依赖。自制 PNG 和字形示例已使用鸿蒙商业 SDK API 26 生成签名调试 HAP，并在 Huawei Pura 70 Ultra / HarmonyOS 7 上实际运行。初次原生校验拒绝发现 PixelMap 旧透明度接口返回默认值 0（`format=3, alpha=0, rowBytes=16, size=4x4`），改用实际透明度方式后，在不放宽像素校验的前提下成功启动。示例确认透明 PNG、中英文字形和带描边的双语标签；系统触控移动色块，切后台四秒后恢复的 893,340 个舞台像素完全一致，第二次点触恢复色块初始位置时也与初始画面逐像素相同。详见[去标识验收记录](../../verification/devices/harmony-native-raster-20261130.json)。尚未涵盖 JPEG/WebP、其他 API 级别、实体设备丢失、设备整体性能或真人操作验收。

参考资料：[原生 PixelMap 接口](https://developer.huawei.com/consumer/en/doc/doccenter-references/api/capi-pixelmap-native-h/) · [原生文字绘制接口](https://developer.huawei.com/consumer/en/doc/harmonyos-references/capi-drawing-text-typography-h/)。

## 包内音频

通过统一的 `host.audio` 播放包内 PCM16 WAV 片段。例如 `const voice = host.audio.play('cues.wav', { first: 4800, count: 19200, loop: true, gain: 0.5, pan: -1 })`；`first` 和 `count` 的单位为源音频采样帧，不是字节或毫秒。count 为零表示剩余部分。可在同一 audio 对象上调用 `gain(voice, 0.25)`、`master(0.5)`、`alive(voice)` 和 `stop(voice)`。异步播放请求被接纳后返回非零 ID；解码失败、取消以及单次播放结束会使它失效。未声明资源、非法范围/增益/声道参数或活跃音轨达到上限时返回零。

鸿蒙宿主通过原生工作线程读取 HAP 清单中对应的资源分块，将单声道或立体声 PCM16（8–192 kHz）混合为一条 48 kHz 立体声 OHAudio 输出。限制为每个输入音频 16 MiB、32 条活跃音轨、24 MiB 解码缓存。音频回调不读文件、不分配、不调用 JavaScript，也不等待混音锁。同一游戏音频生命周期支持前后台暂停和恢复，并在关闭时释放输出器、工作线程和音频数据。

复跑方法和验收边界见[音频探针与验收说明](../../knowledge-base/Cns/docs/runtime-sdk-harmony-audio.md)。完整的 MP3、Ogg 或 AAC 文件由系统自带的播放器播放。本方案尚不含音频输入及不同设备的低延迟验收。`node runtime-sdk/harmonyos/check-audio.mjs` 在电脑上用内存里的输出运行原生部分，并测量混音结果。

## 可选高级 World3D（GLES3）

默认的可移植 World3D 契约保持不变。如需使用已有的更完整 GLES 渲染档位，在生成鸿蒙工程时以及游戏 World3D 对象中同时显式启用：

```js
world3D: createPortableWorld3D(() => ({ scene, camera, shadows: { mapSize: 512 } }), {
  advancedWorld3D: true,
  residentGeometry: true,
  streamGeometry: true
})
```

继续使用已有的 `@egret/native-world3d` 原生可移植工厂别名。未启用高级档位的构建会在游戏打开时拒绝此能力。工程生成器在 JS 入口及 C++ 工程配置中设置相同的标记；原生侧使用通用 GLES World3D 解析器，不创建第二套渲染器。iOS 和其他可移植宿主仍受原档位限制。透明 HUD 仍来自引擎正常捕获，支持已有 EGR3–EGR6 裁边旋转图集、索引几何、混合和隔离效果命令。支撑 sRGB 颜色和线性数据纹理的图页分别声明 `worldColor` 和 `worldData`。

该原生档位支持整块索引网格、不透明 Standard 材质、基础色及法线/金属粗糙度贴图、逐顶点颜色、常量自发光、骨骼矩阵（最多 56 骨骼）、最多两个方向光和八个点光源、一个方向阴影贴图（64–2048）以及指数雾。透明 3D 材质、自定义着色、自动实例化、多阴影/级联阴影/点光与聚光阴影、水面/反射以及浏览器 World3D 的全部能力不在此档位。现有渲染与封包检查保持有效。

启用 `streamGeometry: true` 后，通用档位即使面对刚体网格，也使用共享的 E3G1/E3D7 几何上传和回执协议。几何、绘制和 HUD 封包仍遵守单包 2 MiB、几何驻留 16 MiB 及可见几何最多 64 个的上限。只有同一设备代中已经确认 EGL 呈现的帧才能作为驻留依据。前驱缺失时，宿主重发同一次游戏捕获的绘制和全部可见几何，不重新推进游戏逻辑。新的 EGL 设备代重新发布当前图页及几何。资源生命周期边界仍可使用 `trimResidentGeometry()`。

自制示例：

```sh
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --entry runtime-sdk/harmonyos/examples/advanced-world3d.mjs --advanced-world3d --out ./work/harmony-world-advanced
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-world-advanced --advanced-world3d
node --test runtime-sdk/harmonyos/advanced-world3d.test.mjs
```

在裸 JS 环境中，实际打包的示例发布 192 字节纹理、一个 1,812 字节几何批次，绘制包为 988 字节。仅移动镜头时几何上传为零；前驱缺失或设备代变化时重构并保留同一画面对应的绘制、光照、骨骼及 HUD 数据。这些是协议实测，不代表真机 GPU 耗时。

鸿蒙商业 API 26 签名调试 HAP 已在 Huawei Pura 70 Ultra / HarmonyOS 7 实机运行。画面呈现带贴图的立方体、可见方向阴影、光照地面，以及蓝色和准确的青色 HUD。系统点触移动镜头和 HUD，切后台四秒后恢复的 1,058,400 个舞台像素完全一致，第二次点触恢复初始镜头时同样与开局画面完全一致。[真机记录](../../verification/devices/harmony-native-advanced-world3d-20261130.json)。强制 EGL 丢失、阴影/法线贴图独立对照、GPU 耗时、浏览器一致性、真人操作、旧 API 及其他设备仍需另行验收。

## 游戏私有存档

游戏通过 `host.storage.getItem(key)`、`setItem(key, value)` 和 `removeItem(key)` 读写存档。每个安装的应用使用 UIAbility 私有文件目录。存档路径长度固定。同一目录内通过记录保存的完整 UTF-8 键精确识别存档，即使两个键映射到同一目录也能分别替换和删除。键支持 1–256 个 UTF-16 代码单元，值支持最多 1 MiB 的有效 UTF-8，可保存空字符串。读取缺失键返回 `null`。Rust 存储模块串行处理写入，先将候选文件写入磁盘，再原子替换原值，最后在鸿蒙上同步相关目录，成功后才向游戏确认。下次启动会清除中断时留下的候选文件。如果文件系统返回错误，游戏可先读回存档再决定是否重试。

```sh
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --entry runtime-sdk/harmonyos/examples/save-lantern.mjs --out ./work/harmony-save
node runtime-sdk/harmonyos/check-save-entry.mjs ./work/harmony-save
```

示例中第一次点触点亮营灯，再次点触清除存档。已用三个独立的裸 JS 会话核对实际打包游戏和存档接口；Rust 测试实际写入文件，在子进程留下未提交候选时退出，再次打开仍读取最后提交的值。鸿蒙设备上的检查还需使用签名 HAP，实际完成点亮、强停重开和清除。

JS 场景正在打开时，鸿蒙原生页面显示静态加载提示，首次就绪 Tick 后隐藏，不改变运行时时钟、资源并发或渲染节奏。就绪 Tick 本身不代表 EGL 首次呈现已完成，UI 线程上的同步操作仍可能阻止加载提示绘制。

## 验证边界

3D 示例的实际打包脚本已在裸 Node VM 中读取工程内 908 字节的 GLB 和 256 字节的 RGBA 图，生成含一份共享几何、两次绘制和叠加界面的完整贴图帧。触摸改变画面命令；恢复后再次得到相同的触摸后命令和 256 字节图页。资源测试包括分为五块的 262,147 字节文件、跨块的 UTF-8 字符、空文件、损坏或截断数据、取消、重试和关闭。鸿蒙原生像素、签名 HAP 安装和真机帧时仍需官方工具链及设备验收。

Windows 上执行源码测试（3 项），并生成三个独立应用工程，在裸 Node VM 中运行其实际打包 bundle。触控方块经模拟阶段触点操作生成变化帧；取消后旧触点移动被拒绝，关闭释放入口。40 个卡片的贴图夹具与原场景的 1,024 字节图集及第 0、7、59、60 帧命令逐字节一致，覆盖重新发布。同阶段另以未改动的 160 × 120 跨宿主 portable-square 入口生成 Harmony bundle，使用同一输入契约，在固定逻辑 tick 触控后 EGR2 捕获改变。应用标识读回与自定义包名、中文应用名及版号一致；非法标识/版号和已存在的输出目录均被拒绝。原生解码器已有测试 32/32 通过。Rust 1.100.0 实际编译 ARM64 OHOS release 静态库（25,069,314 字节）。裸 Node VM 不是 JSVM，这些测试没有测到 HarmonyOS 的实际显示像素。

三份 C++ 编译单元另使用 [OpenHarmony API 12 官方公开头文件](https://github.com/openharmony/interface_sdk_c/tree/6db85c5d773fb2fb23758fb086a093db0b701522) 通过 ARM64 Clang 语法检查，覆盖 Android 及 Unix EGL window 类型分支。本地 Android NDK 仅提供 C++ 编译器/sysroot；这只是声明签名检查，不是厂商 SDK 链接验收。

使用 OpenHarmony 6.0 Release 公开 SDK（API 20，6.0.0.47）和 `--no-undefined` 完成了生成工程的四份 C++ 编译单元及 Rust 静态库的链接，得到 6,233,344 字节的 AArch64 动态库。Native 组件自身的清单标为 `releaseType: Beta1`。ELF 检查确认了 JSVM、GLES3、EGL、NativeWindow 的导入，Rust World3D 和存档函数的导出，以及文件锁、同步和重命名调用。[构建记录](../measurements/openharmony-native-services-link.json) 包含 SDK 下载校验、实际源码输入、依赖和产物指纹。[OpenHarmony 发布说明](https://github.com/openharmony/docs/blob/master/zh-cn/release-notes/OpenHarmony-v6.0-release.md)。

[蒙皮构建记录](../measurements/openharmony-portable-skin-link.json) 保留了后续 6,234,672 字节 ARM64 动态库的校验值。生成的鸿蒙游戏在裸 JS 环境中产生两帧 1,416 字节的命令。触点将第二个关节的 Y 向位移从 0 改为 0.6，暂停恢复后完整帧和颜色图页一致。原生宿主通过同一套 SDK 链接了共享 Rust 校验与 GLES 蒙皮路径，GPU 像素和帧时仍待真机验证。

公开 API 20 的 ArkTS 编译器将生成工程的游戏页面和 Ability 分别编译成 20,804 和 5,652 字节的 Ark 字节码。SDK 反汇编工具确认了原生渲染模块的导入和加载页面的调用。类型检查为零错误，保留一条关于 SDK 无法验证原生库导入的警告。游戏页面用独立的逻辑尺寸换算坐标，Ability 会处理页面加载失败。早期整帧蒙皮旗帜示例的 OpenHarmony HAP 内包含经正式 Stage 流程另行编译的 17,864 字节 ES 模块、资源索引、原模型、游戏脚本和两份 ARM64 动态库，共 3,270,373 字节。使用驻留几何的双角色交战示例另含两名角色的模型及关卡脚本，Release HAP 为 9,886,379 字节。[双角色测量记录及 HAP 校验](../measurements/openharmony-portable-stream-duel.json)。商业目标使用同一官方插件时，提示缺少 `DEVECO_SDK_HOME`。该次构建因此尚未验证商业整包、签名和设备运行。

复跑原生链接时，将 `OHOS_NATIVE` 指向 SDK 的 `native` 目录，在生成的工程内先运行 `node build.mjs --native`，再执行以下命令。

```sh
"$OHOS_NATIVE/build-tools/cmake/bin/cmake" -S entry/src/main/cpp -B native-build -G Ninja -DCMAKE_MAKE_PROGRAM="$OHOS_NATIVE/build-tools/cmake/bin/ninja" -DCMAKE_TOOLCHAIN_FILE="$OHOS_NATIVE/build/cmake/ohos.toolchain.cmake" -DOHOS_ARCH=arm64-v8a -DCMAKE_BUILD_TYPE=Release -DCMAKE_SHARED_LINKER_FLAGS=-Wl,--no-undefined
"$OHOS_NATIVE/build-tools/cmake/bin/cmake" --build native-build
"$OHOS_NATIVE/llvm/bin/llvm-readelf" -h -d -n native-build/libegret_runtime.so
```

2026 年 11 月 30 日，商业 HarmonyOS 26.0.1.120 Beta1 SDK 基于引擎提交 74bb9f5f 构建了 14,988,222 字节的开发签名 arm64 HAP。搭载 HarmonyOS 7.0.0.111（API 26）的 Pura 70 Ultra 实际安装并运行。系统派发触点开始两场交战、选择招式、进入败局、重开并最终通关（林冲血量 104、敌方血量 0）。首次选招时切 Home 四秒后返回，同一进程仍在，893,340 个游戏区域像素完全一致。此轮未测手机 GPU 计时或原生分配计数。[真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-yard-20261130.json)。

更多设备生命周期及帧时仍待验证。已有测试是在宿主文件系统上中断写入进程，整机掉电时的存档持久性仍需按设备验证。

参考：[XComponent Surface 生命周期](https://developer.huawei.com/consumer/en/doc/HarmonyOS-Guides/napi-xcomponent-guidelines/) · [NativeWindow C API](https://developer.huawei.com/consumer/en/doc/doccenter-references/api/capi-external-window-h/) · [JSVM 原生 API](https://developer.huawei.com/consumer/en/doc/harmonyos-references/capi-jsvm-h/) · [官方命令行构建](https://developer.huawei.com/consumer/en/doc/doccenter-deveco-studio/ide-command-line-building-app/) · [Rust OpenHarmony 目标](https://doc.rust-lang.org/stable/rustc/platform-support/openharmony.html) · [官方工具链下载](https://developer.huawei.com/consumer/cn/download/)。

## 原生文字编辑

鸿蒙宿主通过真实 ArkUI TextInput（单行）和 TextArea（多行）接通 Android 兼容的 `egret.editText` 本地服务。使用 `openEngineProject` 打开的引擎项目继续使用已有 player 接口：

```js
const result = await editText({
  text: 'First\n第二行',
  multiline: true,
  maxLength: 64,
  onFocus: () => { /* 原生输入框取得焦点 */ },
  onChange: value => { /* 当前编辑值 */ }
}, signal);
if (result.status === 'confirmed') saveLabel(result.text);
```

底层可移植游戏可以直接调用 `host.host.call('egret.editText', {text, multiline, maxLength}, signal)`，结果为 `{status:'confirmed', text}` 或 `{status:'canceled'}`。支持最多 8192 个 UTF-16 代码单元、调用者指定的长度上限、可选 `inputMode: 'text' | 'tel'` 及 `digitsOnly`。截断时不切断末尾代理对。单行支持键盘完成及确定/取消按钮；多行保留实际换行，使用确定/取消。上层 player 在游戏已打开时通过已有编辑会话 ID 接收焦点和修改回调。加上 `password: true` 后，弹窗里是单行圆点，弹出密码键盘；输入框要求数字时弹出数字密码键盘。内容不能复制，系统不自动填充，也不提示保存。能这样隐藏内容的宿主会声明 `host.textEditorPassword`。声明了 `host.textEditorValue` 的宿主允许游戏在输入过程中改写弹窗里的文字，例如去掉不允许的字符。此接口不暴露原生输入法组字候选。

一个弹窗持有一个请求，新请求会退休前一个弹窗，Abort 取消时请求以 AbortError 拒绝。切后台取消编辑且不提交文本，重新前台后可重新发起编辑；关闭时拒绝未完成调用，移除的 UI 不再持有键盘。UI 同时按请求 ID 和页面代次隔离过期回调。打开遮罩时取消已按下的游戏触点，编辑触控不会触发背后的游戏。窗口高度不到 480vp 时（例如手机横放），弹窗贴着顶部、不显示标题，键盘弹出后仍看得到取消和确定。本地文字编辑不增加网络授权，离线 origin 政策保持不变。

构建自制面板并检查实际打包 JS 桥：

```sh
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --entry runtime-sdk/harmonyos/examples/editor-panel.mjs --out ./work/harmony-editor
node runtime-sdk/harmonyos/check-editor-panel.mjs ./work/harmony-editor
node --test runtime-sdk/harmonyos/editor-mailbox.test.mjs
```

Pura 70 Ultra / HarmonyOS 7 实机签名调试 HAP v20 已拉起系统键盘并通过键盘完成返回 `Egret7X`，但弹窗容器的命中策略阻止了实体按钮。修正版 v22 改为允许子控件的默认命中行为，保留独立遮罩及游戏触控保护。通过系统触控及自动输入 ASCII X，分别完成单行精确返回 `Egret7X` 和实际多行编辑后精确返回 `First\n第二行X`；多行初始值无损、显式取消、切后台四秒自动取消以及回前台重新打开并确认也已通过。独立核对游戏绘制的预期结果色和焦点/修改指示。[真机与初次失败记录](../../verification/devices/harmony-native-text-20261130.json)。真人中文输入法组字、实体键盘、无障碍、横竖屏旋转、其他机型与性能尚未验收。

## 实际游戏 Release 验证

完整便携《风雪山神庙》参见[正常工程与真机指南](../../knowledge-base/Cns/docs/harmonyos-snowtemple-device.md)及[对白 PCM 准备](../../knowledge-base/Cns/docs/harmonyos-snowtemple-audio.md)。[战役诊断](../../knowledge-base/Cns/docs/harmonyos-snowtemple-diagnostic.md)单独记录真机完整逻辑输入路径。灯影可选音频使用上文指南。两款游戏均以 Release 模式构建、以本地开发签名安装；实测依次使用同一临时测试应用身份，并非同时安装。[包体、边界和实机记录](../../verification/devices/harmony-release-games-20261130.json)。要在同一设备并行安装两个游戏，需要各自的包名和适配签名配置。上述不等于 AppGallery 正式上架验收。
