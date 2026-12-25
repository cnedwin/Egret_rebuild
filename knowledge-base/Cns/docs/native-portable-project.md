# 使用 Egret Runtime SDK 开发跨平台原生游戏

[English](../../en/docs/native-portable-project.md) | 简体中文

Android、iOS 和 HarmonyOS 共用一个原生游戏入口，支持 2D 和限定范围的 World3D。游戏持有场景、CPU 资源和图集页描述，宿主管理原生纹理、几何缓冲和渲染表面的重建。

如需使用带版本号的 Android 和 iOS 源码套件，请从 [RSDK 开发者预览版](rsdk-developer-preview.md) 开始。指南提供两端共用的游戏和从干净目录打包的步骤。

## 同一份源码

内置的 [Portable Touch Square](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/portable-square/game.mjs) 只实现一次 `openGame(host)`。创建白鹭 Engine 和 Scope，返回 160 × 120 舞台、固定图集数组（本例为空），以及 `capture(tick)`、`input(event)`、`close()`。触屏移动方块，挂起时宿主取消触点，关闭时游戏释放 Scope 和 Engine。

输入使用正整数触点 ID、`type: 'down' | 'move' | 'up' | 'cancel'` 和逻辑 `x, y, dx, dy` 坐标。舞台内开始的触点可以移出；暂停取消现有触点，过期 move/up 不会创建新触点。支持可选的 `pause()`、`resume()`。三个便携入口共同接收不透明输出、normal 混合、最近采样的 EGR2 四边形、固定图集槽 1–255 及受限物理裁剪。游戏资源和可选服务取决于对应平台；不能使用的存档或读取操作报告 `NotSupportedError`。

打开游戏或等待可能持续到场景关闭后的任务时，可监听只读的 `host.signal`。开始关闭场景时，信号会立即中止，即使游戏还没启动完毕。若正在等待游戏计时器，请在中止监听器中取消计时并结束等待。临时暂停期间，该信号仍有效。

### 带索引的 3D 场景与 2D 界面

固定图集只需返回初始 `pages` 数组。需要在交战期间加载资源的游戏还可以提供 `currentPages()`。在用页集发生变化时才返回新的不可变数组。仍在使用的页保留原描述对象、来源和槽位。同槽替换也需要返回新的描述对象。在用期间，`pixels()` 必须能再次提供像素，以便设备恢复。宿主在捕获后检查页变化，在绘制前应用。最多支持 255 个槽位，RGBA 总量上限为 64 MiB，单页上限为 16 MiB。

几何暂时移出视野时默认继续驻留。一场交战结束并释放模型后，可在启用了 `streamGeometry: true` 的场景调用 `world3D.trimResidentGeometry()`。下一次绘制保留当帧可见几何，同时释放其他驻留定义。之前隐藏的网格如再次出现，会按需上传。每个几何批次和绘制包仍须在 2 MiB 以内。

[三维门板示例](https://github.com/cnedwin/Egret_rebuild/tree/main/runtime-sdk/examples/portable-world3d) 包含自制 GLB、一张 8 × 8 的 RGBA 纹理和一份游戏源码。游戏按清单读取两个资源，导入一次网格，用同一份几何绘制前后两块不透明门板。触摸移开近处门板，可以看见后方门板。3D 深度测试结束后，2D 界面叠加到已绘制的颜色缓冲上。

从打包器提供的 `@egret/native-world3d` 导入 `createPortableWorld3D`，在 `openGame(host)` 的结果中返回 `world3D: createPortableWorld3D(() => ({ scene, camera }))`。捕获 2D 界面时设置 `clearAlpha: 0` 和 `outputAlpha: 'premultiplied'`。将材质纹理绑定到同一来源的页，基础色页声明 `worldColor: true`。渲染表面重建时，宿主可以从保留的像素恢复贴图。导出时将游戏源码、project.json 和两份资源放在同一目录。iOS 和鸿蒙使用 `--project runtime-sdk/examples/portable-world3d`，Android 用已有工程导出器读取同一目录。

E3D1 携带索引、位置和法线，E3D2 增加 UV、基础色贴图页和双面标记。每帧包含相机、不透明标准材质的绘制指令、完整几何和透明的 EGR2 界面。宿主可以复用原生缓冲，但每帧桥接仍包含几何数据。带骨骼的角色可使用 `createPortableWorld3D(() => ({ scene, camera }), { skinning: true })`。E3D5 完整帧携带当前姿态，每组最多 56 根骨骼，每顶点最多四个权重。刚体和带基础色贴图的不透明角色可以在同一场景绘制，上层叠加透明 HUD。设备恢复时可以从这一帧重建画面。三端均可为纯色、带贴图和蒙皮网格设置 `residentGeometry: true`。默认发送完整帧。同时启用 `skinning`、`residentGeometry` 和 `streamGeometry: true`，可分批传输几何并使用顶点色、法线、金属度／粗糙度贴图和自发光颜色。Android 和 HarmonyOS 还支持下文介绍的主动启用高级 World3D 配置；iOS 的 HUD 仍使用 EGR2。[首战示例与材质范围](native-portable-model.md#草料场首战的分批上传)

模型的基础色贴图若是内嵌 PNG，可以在构建时转换一次 GLB，再让三个宿主读取同一文件。加载器分块读取，失败或取消时释放读取器，只在完整加载后交付图集。[模型的准备与加载](native-portable-model.md)

同一份双骨骼 GLB 已在 iOS 26.2 模拟器的 Metal 和 Fold7 真机运行。检查覆盖移动的骨骼末端、保持原位的根部、后方网格、透明界面和释放后的画面重建。[iOS 记录和截图](https://github.com/cnedwin/Egret_rebuild/actions/runs/46214766221/artifacts/15291691783) · [Fold7 真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-skinned-model-fold7.json)

### Android

按 [Android 工程播放器指南](android-project-player.md) 配置工具链和发行签名。示例 `project.json` 声明同样的 160 × 120 舞台，`main.mjs` 只负责安装共用入口：

```js
import { installAndroidPortableProject } from '@egret/android-player-portable';
import { openGame } from './game.mjs';
installAndroidPortableProject({width:160,height:120,openGame});
```

用正常的 `create-app.mjs --project ... --aar ... --esbuild ... --id ... --out ...` 导出示例目录，Gradle 执行 `assembleRelease` 或 `bundleRelease`。TypeScript 工程包含 `runtime-sdk/project/android-player-portable.d.ts` 及工程播放器声明。此别名由 RSDK 导出器提供，不是独立 npm 包。

对于共享引擎工程，Android 导出器还从 HarmonyOS 共用源码解析带类型的 `@egret/native-engine-project` 适配器和可选的 `@egret/native-player-network` 客户端。网络操作复用原 Activity 服务并要求显式 HTTPS/WSS 来源配置；别名本身不授予网络访问权限。Android 移交工具包包含共用源码及类型的全部导入闭包；用该工具包导出外部游戏时使用 `--verify-delivery-inputs`。

原生渲染器上报工程帧版本 6 或更高时，接受 EGR3 旋转／裁边图集、EGR4 索引网格、EGR5 采样和混合、EGR6 隔离 2D 效果。独立 2D 输出仍须不透明。旧 AAR 或未提供版本信息的 AAR 保留 EGR2 入口。扩展 World3D 独立要求原生便携世界能力版本 7，仅支持 2D v6 的 AAR 不能被视为支持扩展 World3D。不支持的高级场景将在打开时拒绝，而不会静默减配。游戏可主动启用与 HarmonyOS 共用的高级 World3D 配置：

```js
world3D: createPortableWorld3D(() => ({ scene, camera, shadows }), {
  advancedWorld3D: true, residentGeometry: true, streamGeometry: true
})
```

该有界配置通过共用编码器处理扩展光照、材质贴图、雾、阴影和透明 EGR3–6 HUD。Android 从 World3D 数据包解析颜色／数据贴图视图。几何分批、已确认的前置帧、设备恢复及替换图集槽的释放仍采用现有所有权约定。

#### 混合透明标准材质（Android v8）

Android GLES 原生二进制上报便携世界能力版本 8 时，在既有 E3D7 分批几何配置上支持常规 Alpha 混合。需主动启用：

```js
const glass = createStandardMaterial3D({
  color: 0x81cfff, opacity: 0.5, alphaMode: 'blend',
  depthTest: true, depthWrite: false
});
const pane = new Mesh3D(geometry, glass);
pane.castShadow = false;
pane.receiveShadow = true;
const world3D = createPortableWorld3D(() => ({ scene, camera, shadows }), {
  advancedWorld3D: true, residentGeometry: true, streamGeometry: true,
  transparentMaterials: true
});
```

保留不透明物体及仅阴影绘制的深度缓冲和方向光阴影行为。可见透明物体在不透明物体之后按既有渲染列表排序（显式 renderOrder 优先，其次物体深度由远及近、稳定网格身份），使用不透明场景深度测试但不写入深度，按需接收不透明物体的阴影。混合时使用直通线性颜色，Alpha 来自材质不透明度、基础色贴图与顶点色。HUD 在两段场景绘制之后合成。排序以物体为单位而非逐三角形，不提供相交透明几何的无序相关透明技术。

E3D7 材质标记使用第 2 位表示常规混合，高 24 位记录归一化不透明度；绘制记录大小及分批几何保持不变，不透明帧保留原字节。旧版、缺失或不匹配的 Android 原生能力、iOS 便携 Metal 入口和 HarmonyOS 便携会话均拒绝此配置。裁切透明、其他混合方式、写深度的透明物体、透明投影、定制着色器、软深度效果、透射和反射贴图尚不在本配置范围。原有直接 World3D 播放器沿用原材质配置，本能力使用便携入口。

Node 专项回归检查绘制顺序、贴图／顶点色标记、不透明阴影接收、几何不变、准确恢复和宿主准入。Rust 解析器检查保留位、显式混合标记、不透明先于可见透明、阴影职责和 Metal 便携解码器拒绝。可复跑 `node --test runtime-sdk/project/world3d-project.test.mjs runtime-sdk/project/portable-android.test.mjs runtime-sdk/project/portable-world3d.test.mjs runtime-sdk/project/portable-stream.test.mjs runtime-sdk/harmonyos/advanced-world3d.test.mjs` 与 `cargo test --manifest-path runtime-sdk/native/Cargo.toml --locked --offline`。Android arm64 Rust 和裁剪 V8 AAR 也已构建；这些结果不等同实体 GPU 像素一致性或帧时收益验收。

2026-11-30，签名的裁剪 V8 原生探针在实体 Galaxy Z Fold7（Android 17/API 37）运行。逻辑坐标 (85,75) 交换显式对象顺序后，叠层 RGB 从 (124,0,170) 变为 (170,0,124)；两层均可见，后画的较远透明层仍能混合。较近不透明遮挡保持 (0,232,0)。仅材质透明、叠加纹理及顶点 Alpha 的样本分别为 (210,210,210)、(154,154,154)、(112,112,112)，十个固定采样全部精确匹配。换序未新增几何批次。EGL 新上下文恢复后，1,669,668 个舞台像素完全一致，探针正常重开。[真机回执](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-rsdk-transparency-20261130.json)。该夹具不代表实机阴影像素、浏览器／原生像素逐点对照、逐三角排序或性能验收。

便携宿主通过 `host.raster` 使用现有 Android 底层栅格能力（须原生端具备该能力），包括文字测量、墨迹边界、字素切分、文字绘制和清单内 PNG 读取。`host.text.rasterizeGlyphs` 保持不变。新版图像桥支持 `host.images.decode(bytes)` 解码 PNG、JPEG 或 WebP，编码数据不超过 16 MiB、宽高各不超过 4096。以文字交付像素的旧播放器，一张图片最多 4,194,304 像素。JPEG 应用方向信息，输出直通 sRGB RGBA。只解码入参所选的字节范围，关闭后原生服务和图页均拒绝继续使用。通过 `host.images.page(slot, image)` 或 `host.images.updateRegion(oldPage, x, y, patch)` 和 `currentPages()` 发布不可变图页的新版本。图像解码沿用 Android 平台解码器，不建立第二套纹理缓存。这是同步资源准备流程，不应在每帧使用。

`host.host.call('egret.editText', { text, editorId, multiline })` 复用现有 Activity 编辑器和宿主服务生命周期。游戏的 `input(event)` 可收到相同正整数编辑会话 ID 的 `editorFocus` 和 `editorChange`，不转换为触点 ID。加上 `password: true` 后，编辑器隐藏输入的内容。能做到的宿主会声明 `host.textEditorPassword`；其他宿主会显示原文，请先检查有没有这个名字。在声明了 `host.textEditorValue` 的宿主上，`services.editText` 的 `onFocus` 会收到 `{setText(text)}`，用它可以在输入过程中改写编辑器里的文字，例如去掉不允许的字符。编辑器里的文字已经和游戏上次得知的不同时，这次改写作废，游戏会先收到新的文字；输入法还在组词时不改写。关闭取消未完成的请求，忽略关闭后的回调及暂停期间的编辑事件。具体宿主服务取决于平台和工程配置。

Android 适配层回归复用 Harmony 自制高级 2D 和 World3D 游戏，检查全部五种 EGR 帧、E3D7/E3G1 几何批次、移动相机时零新几何、恢复、图页替换释放、旧 AAR 拒绝、栅格／图像结果所有权和编辑请求完成／取消。工作区构建后运行 `node --test runtime-sdk/project/portable-android.test.mjs runtime-sdk/project/portable-pages.test.mjs runtime-sdk/project/portable-stream.test.mjs runtime-sdk/harmonyos/advanced-2d.test.mjs runtime-sdk/harmonyos/advanced-world3d.test.mjs` 复跑。这些是 Node 适配层及帧协议回归，不等同 Android 真机像素或 IME 验收。

### iOS

在 macOS 上参照 [iOS 宿主指南](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md)。同一份 `game.mjs` 传给 `node runtime-sdk/ios/prepare.mjs --entry <game.mjs> --esbuild <模块> --out <新场景目录>`。用 `build.sh` 构建模拟器或 arm64 设备工程，项目方选用合法签名团队，经过 Xcode 或 `package-device.sh` 导出 IPA。

对于含 `project.json` 的 iOS 游戏工程，`runtime-sdk/ios/package-game.py` 可用一条命令准备资源、构建 arm64 真机归档并导出已签名的开发版 IPA。回执记录导出文件的字节数和 SHA-256。[打包命令与签名前提](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md#构建可在真机游玩的开发版-ipa)

iOS 的独立 2D 场景还接受 EGR3 裁边和旋转图集、EGR4 索引网格、EGR5 采样与混合，以及 EGR6 隔离效果组。游戏可通过 `host.images` 解码 PNG 或 JPEG 字节，并在原槽位替换纹理页。World3D 上的 HUD 采用共用的透明 EGR2 格式。[iOS 效果、图片限额和图页所有权](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md#独立-2d-场景的效果与运行时图片)

### HarmonyOS

按照 [HarmonyOS 宿主指南](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.zh-CN.md)。将相同的 `game.mjs` 传给 `runtime-sdk/harmonyos/prepare.mjs --entry <game.mjs> --esbuild <模块> --out <新工程目录> --bundle <已注册包名> --name <应用名>`。先在生成工程用 `build.mjs --native` 构建 arm64 Rust 库，再使用官方 SDK 和 Hvigor 构建 HAP。原生工程采用 JSVM、XComponent/EGL/GLES3，而非 WebView。要构建未签名 OpenHarmony 包，生成工程时指定 `--target openharmony-api20`，在生成目录安装依赖并运行 `node build.mjs --hap --sdk <公开 SDK 根目录>`。默认商用鸿蒙目标仍需华为 SDK、签名和兼容设备。

## 证据与边界

| 能力 | Android | iOS | HarmonyOS |
| --- | --- | --- | --- |
| 原生构建入口 | AAR、外部签名 APK/AAB | Xcode 模拟器、设备归档、签名 IPA 导出入口 | Stage 工程、arm64 OHOS Rust 库、官方 HAP 构建入口 |
| 便携同源码 | Fold7 真机通过 | 自定义游戏包生成；参考配置的 JSC/Metal 模拟器验收 | 已生成含 arm64 宿主和游戏资源的 OpenHarmony API 20 未签名 Release HAP，商用鸿蒙真机仍待验收 |
| 存档与包内资源 | 有界存档与命名资源 | 有界存档及命名文本、二进制和分块读取 | 按清单读取文本、二进制和分块；支持应用私有字符串存档与原子替换。 |
| 原生 3D | 完整帧、驻留几何、分批几何及新版 AAR 主动启用的扩展光照和 EGR3–6 HUD | Rust 与 Metal 绘制完整帧和已确认的 E3D3/E3D4/E3D6 增量帧和 E3D7 分批绘制，叠加 EGR2 界面 | 共享 Rust GLES3 绘制完整帧、已确认的增量帧和 E3D7 分批绘制；支持主动启用扩展光照和 EGR3–6 HUD |
| 发行及物理验证 | 当前 2D 和贴图 GLB 均在一台 Fold7 验证，已有本地覆盖升级证据 | 项目方签名的开发版 IPA 已安装在已登记的 iPhone 上。[风雪山神庙真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/ios-snowtemple-game-package-20261129.json) | 未执行厂商 HAP 编译、签名、实体安装 |

在 Android 17 的 Galaxy Z Fold7 上，本地测试签名的门板 APK 中心显示前方红色网格（225、28、11），后方网格为蓝色（19、73、225）。触摸移开前景后，中心变蓝。切后台再返回，1,099 × 824 的整个游戏画面逐像素一致。关闭释放贴图，存活页数降到零，重开时中心恢复红色。[真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-world3d-gate.json)

同一游戏源码分别导出三份脚本，在裸 Node VM 执行。使用相同帧号，三端 tick 7 以及触屏后的 tick 8 的 88 字节 EGR2 数据完全一致，过期触点被拒绝并正确关闭。合并相关测试打包前 44/44 通过。独立 Android 工具包完成 972 个文件和 TypeScript 声明配置验证，启用交付输入检查导出同一外部源码，生成签名 64,299,449 字节 APK，并在 Galaxy Z Fold7 真机安装。触点中心 RGBA 为 (243,160,81,255)，背景为 (18,24,38,255)，上下文重建后方块画布逐字节相同，关闭驻留页零，重开成功。[证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/native-portable-project-20261129.json)。组合候选再生成三份脚本，Android game.js 和已安装 APK 的输入逐字节一致，帧协议对照精确复现。独立组合源码复审的 58/58 项相关测试通过，包含实际 esbuild 导出与 iOS 包内资源。这不是 iPhone/鸿蒙原生真机或性能验收。

三个示例均已生成后，可复跑帧协议对照：

```text
node runtime-sdk/project/check-portable-bundles.mjs --android-game <生成的game.js> --ios-dir <准备的场景目录> --harmony-scene <准备的HAP工程>/entry/src/main/resources/rawfile/scene.js --game-source runtime-sdk/examples/portable-square/game.mjs
```

参阅 [Runtime SDK 平台计划](runtime-sdk.md) 获取产品配置和目标机型准入要求。优先支持较新的 Android、iOS、HarmonyOS 版本，以及各目标市场、平台在近五年内发布的活跃存量 Top 20 机型。应有标明日期的排名和相应的实际设备覆盖；单个手机和模拟器不能验收该目标。不对特别陈旧的系统和设备作专门适配承诺。

组合 [Apple 任务](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/job/141101093730) 通过模拟器实际 Metal、具名资源、受控触点及重启存档；[鸿蒙源码 CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449675/job/141101093794) 通过生成工程脚本及 arm64 Rust 交叉构建。实体 iPhone／鸿蒙安装仍未验收。

主干更新至 f990b1f7（新增静态 Graphics 捕获）后，三份便携帧数据仍精确复现，但 Android game.js 字节改变。重新签名生成 64,300,037 字节 APK，在同一 Fold7 完成五阶段打开、触控、恢复、关闭、重开，触点和背景 RGBA 与恢复画布均再次一致。同期保留新旧两份真机回执。

## 包内资源区段及静态图片

`@egret/native-assets` 提供 `createNativeAssetReader(host, {index, prefix: "assets/"})`，读取便携工程经过验证的不可变资源长度索引。`readBytes(name, {range: {start, end, total}, signal})` 返回精确独占的缓冲区（206 及绝对偏移），或 404/416。新版原生宿主通过 `host.assets.readRangeChunks(path, start, length, signal)` 直接定位已登记文件的区段；旧宿主仍可流式跳过前缀，不保留整个文件。原有整文件、分块和文本接口不变。每块上限 64 KiB，每次组装区段上限 64 MiB。非法路径、长度不符、取消及截断读取均不能发布部分结果。`readJson` 严格解码 UTF-8；`decodeImage` 返回直通 RGBA 源数据，供保留 CPU 源以恢复纹理的所有者显式关闭。

Fold7（Android 17、裁剪 V8 15.8.62.52、原生 GLES3）实测：11,684,032 字节高精度模型包中的寺庙区段为 3,910,964 字节，八轮 ABBA 对照的中位耗时由前缀流式读取 115.37 ms 降至直接区段读取 50.85 ms；跨桥字节数由 11,272,192 降至 3,910,964，块数 172 降至 60。字节哈希一致，取消及重试通过。原模型包和游戏素材不再分发，仅记录测量。[真机证据](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-asset-ranges-20261130.json)。这不是完整游戏启动、内存或帧时结论。商用鸿蒙 SDK 的未签名 HAP 构建通过；实体鸿蒙及 iOS 的区段读取性能仍待测。

iOS 新增 ImageIO 完整单帧 RIFF WebP 接入（有界编码和像素，拒绝不完整或动画容器，不静默选择第一帧）；鸿蒙在原生 ImageSource 解码前执行同样的静态 WebP 容器检查。既有 PNG/JPEG 路径不变。已提供 Apple 像素与拒绝回归；不从构建或 Android 区段读取证据推断实机 WebP 一致性。

已接纳的 [Apple CI #651](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) 执行包内 UTF-8、分块取消和重试测试，含模拟器中包内模型 native-range 读取、释放和完整重试。ImageIO 可执行回归（test-image-decoder.m）通过自制 2 × 2 RGBA WebP 像素、截断及动画 WebP 拒绝，也通过 PNG 和带方向 JPEG。未据此声明实体 iPhone 或鸿蒙吞吐或 WebP 一致性。
