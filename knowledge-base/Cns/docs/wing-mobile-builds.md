# 在 Wing 打包移动应用

[English](../../en/docs/wing-mobile-builds.md) | 简体中文

本页介绍 Wing 1.10.0 源码。安装前，请在 [Windows 发行列表](https://github.com/cnedwin/Egret_rebuild/releases)或 [npm 的 `@egret/wing` 版本列表](https://www.npmjs.com/package/@egret/wing?activeTab=versions)确认所用渠道已有 1.10.0。12 款离线模板使用引擎 7.7.0，打包原生移动应用请选用 [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1)。

若所用渠道尚无 1.10.0，请继续使用 [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0)、引擎 7.6.0 和 [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1)。[Wing 1.8.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.8.1) 配套引擎 7.5.0 和 [RSDK 1.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.0)。

已锁定引擎 7.4.0 的项目请保留 [RSDK 1.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.1)，锁定 7.3.2 的保留 [RSDK 1.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.0)，锁定 7.3.1 的保留 [RSDK 1.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.1.1)。打包前核对 `kit.json` 中的 `engineVersion` 是否与项目一致。同机有多个套件时，将 `EGRET_RSDK_ROOT` 指向对应平台解压后含 `kit.json` 的目录。

在 **发布与测试 → 移动应用** 选择已保存且可信的游戏。面板和 CLI 默认使用 **原生发行**。Wing 将入口、模块、布局、素材、调参值和数据表打进可移植的 RSDK 工程。iOS 使用 JavaScriptCore 和 Metal，Android 使用 V8 和 OpenGL ES，鸿蒙使用 JSVM 和 OpenGL ES。原生构建失败时会报错停止，不会自动切换到网页容器。

依赖浏览器接口的离线游戏可选 **H5 快速打包** 或 `--runtime h5`。导出的 IDE 工程使用 Android WebView、iOS WKWebView 或鸿蒙 ArkWeb 加载本地网页，沿用选定的本地引擎。网页禁用外部请求和商店跳转。请在相应系统浏览器内验证 WebGL、输入、存储和音频。

Wing 在构建 Android RSDK 独立发行包 `release-apk` 时自动压缩原生库，减少下载体积。安装时系统需要额外的空间解压原生库。调试 APK、H5 和 AAB 仍沿用原来的打包方式。

## 准备原生套件

使用配套引擎源码，或包含 `runtime-sdk/project/wing-session.mjs` 的[原生构建套件](rsdk-developer-preview.md)。解压后先校验，再安装工具。使用官方 1.4.1 套件时，请核对 `kit.json` 的目标平台 `platform`、套件版本 `version`（`1.4.1`）、引擎版本 `engineVersion`（`7.7.0`）和源码提交 `sourceCommit`（`180374ab3ec8c19efd1d534e9bdc4d716528f64e`）。旧版套件可能尚未包含 Wing 适配器。

**更换 RSDK 1.4.0。** 使用官方 1.4.0 原版套件导出的工程，即使是 2D 游戏，也可能在原生准备阶段被严格检查拒绝。请保留旧工程。导出目录中有一份 `wing-session.mjs`，只切换套件路径不会替换这份副本。将 `EGRET_RSDK_ROOT` 设为目标平台 1.4.1 套件解压后的根目录绝对路径，重启 Wing，从 Wing 源工程重新导出到**新目录**。

显式设置 `EGRET_RSDK_ROOT` 后，Wing 只检查这个路径。未设置时，Wing 依次检查所在的完整源码目录、`~/.egret-wing/rsdk/<target>` 和 `~/.egret-wing/rsdk`，自动跳过已知有问题的官方套件。识别时会同时核对版本、源码提交和文件内容，本地修补版可以保留原版本号。

在该根目录执行一次以下命令。使用 Node 26.7.0、pnpm 11.25.0 和 Rust 1.100.0。按套件说明安装目标平台所需的 Rust 编译目标和 SDK。

```sh
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix work/bundler --ignore-scripts --no-save esbuild@0.28.2
```

已有 esbuild 时，可将 `EGRET_RSDK_ESBUILD` 指向模块目录的绝对路径。Android 播放器面向 arm64-v8a，需要 NDK r27c 和指定版本的 V8。iOS 播放器面向 iOS 16.4 或以上，需要 CMake 3.24 或以上，鸿蒙 HAP 需要原生工具链和 DevEco Studio。游戏工程不能选择编译器、签名工具或套件。

## 安装与构建

1. 在 Windows x64 上，从托盘退出 Wing，再选择新目录或已有的 Wing 安装目录。安装器在单独目录验证文件，保留上一版安装的同级备份。把游戏放在安装目录外的工作区。1.10.0 完整安装包内置 EGS 0.8.5。应用内更新保留安装目录中的 CLI、启动器、Rust 构建助手和离线 EGS 服务端，包括 Wing 1.9.0 随附的 EGS 0.8.4。从 Wing 1.0.6 起，完整安装包已包含构建助手。没有助手时，本机构建需要 PATH 上有 Rust。单独导出 IDE 工程无需 Rust。在 Mac 上使用完整源码和 Node 26.7.0，在 Wing 下执行 `npm ci --ignore-scripts`，双击 `Start-Egret-Wing.command`。必要时将 `EGRET_WING_NODE` 设为 Node 的绝对路径。
2. 点 **编辑上架信息**，保存应用标识、名称、版本号和整数构建号。自动生成的 `org.example` 标识仅供开发。更新已发布应用时维持登记的标识和签名身份，并递增构建号。在图标槽放入不透明的 1024 × 1024 PNG 可共用移动应用图标。其他格式请在 IDE 中检查默认图标。网页仍保留游戏原图标。离线单页上限为 128 MiB。
3. **导出工程** 可下载 ZIP，包含可移植游戏或离线 IDE 工程、说明和内容摘要，无需签名。桌面版还会检查所选格式。根据缺项提示准备环境，点 **重新检测**，再点 **本机构建**。核对操作系统的确认框后继续。构建期间请保持 Wing 运行。网页表单不接收密钥或任意命令，普通浏览器会话不能发起签名构建。
4. 点 **打开输出目录** 进入 Wing 用户目录下 `packages` 的新文件夹。分发前检查产物及 `wing-build.json`。开发签名通过不代表已获商店许可或已通过真机验收。

## 工具链和本机签名

| 平台 | 本地测试 | 签名产物 |
| --- | --- | --- |
| Android | JDK 17、Gradle 8.11.1、Android SDK 36、Build Tools 35.0.0。用 `apk` 导出调试签名包。 | `release-apk` 或 `aab` 使用开发者的密钥库，校验 APK 签名或已签名 JAR 和别名。 |
| iOS | 在 Mac 安装 Xcode，用 `simulator` 生成模拟器应用。 | `ipa` 需要已有的 Apple 开发证书、匹配的团队、描述文件、应用标识及已登记设备。正式分发可用 Xcode Organizer 或本地导出原生 App Store 包。 |
| 鸿蒙 | 在 DevEco Studio 打开工程，`hap` 生成未签名测试包。 | `signed-hap` 需要可用的本机签名配置及 SDK 验签工具。 |

启动 Wing 前在本地环境配置工具路径和签名，修改环境变量后重启。密钥和密码不要写入工程、共享命令、截图或日志。也可导出 H5 工程后在 IDE 内签名。构建时下载 SDK 依赖可能需要联网。

- Android 使用 `JAVA_HOME`、`ANDROID_HOME` 和 `GRADLE_HOME`。正式签名请在私有环境提供密钥库绝对路径 `EGRET_ANDROID_KEYSTORE`、`EGRET_ANDROID_KEY_ALIAS`、`EGRET_ANDROID_STORE_PASSWORD`、`EGRET_ANDROID_KEY_PASSWORD`。
- Mac 配置 `APPLE_TEAM_ID`。先在 Xcode 设好证书和描述文件。CLI 不会注册设备或创建描述文件。打 `ipa` 之前，Wing 先在本机查找能给这个应用标识签名的开发描述文件；没有或已经到期时，立刻说明该怎么做，并列出本机已有描述文件的标识。免费的个人团队就够用，它的描述文件 7 天到期。这种开发包可以使用 `org.example` 开头的标识。
- 按需指定 `DEVECO_STUDIO_HOME`。将 `WING_HARMONY_SIGN_DIR` 设为已有 DevEco `.sign` 目录的绝对路径，其中须有 `sign-config.json5`。签名材料使用绝对路径，配置名称不是 `default` 时设置 `WING_HARMONY_SIGN_NAME`。

若要使用独立本机签名，显式设置 `WING_HARMONY_SIGN_MODE=local`。使用 DevEco JDK 17 或更高版本，将 `app.p12`、`app.cer` 和 `app.p7b` 放入外置的 `WING_HARMONY_SIGN_DIR`。通过本机秘密管理工具提供 `WING_HARMONY_KEY_ALIAS`、`WING_HARMONY_KEY_PASSWORD` 和 `WING_HARMONY_STORE_PASSWORD`。使用 SHA256withECDSA 和严格匹配包名的发布描述文件。测试凭据不能用于商店发布。

## PC 包（原型）

在 Wing 1.10.0 桌面版的 **发布与测试 → PC 版** 中，可以用 **本机构建** 为当前系统打包已保存的游戏。这是未签名的原型。请将 `EGRET_RSDK_ROOT` 指向包含 `runtime-sdk/desktop` 的完整配套引擎源码目录，按上文步骤构建。移动套件不含桌面工具。使用引擎 7.7.0 的 Studio 版本时，请选 [白鹭桌面播放器 0.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.3.0) 和 [Wing 1.10.0 完整源码](https://github.com/cnedwin/Egret_rebuild/tree/wing-v1.10.0)。播放器标签仍内置 Studio 7.6.0。在 Wing 源码根目录运行 `node runtime-sdk/desktop/release.mjs source`，核对版本和宿主源码摘要与 `desktop-host.json` 一致。Wing 1.9.0 和引擎 7.6.0 配套 [0.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.1)，Wing 1.8.x 配套 [0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0)，Wing 1.7.0 配套 [0.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.1.1)。

桌面 3D 仅支持可组合的 World3D 数据包（`E3DB`）。请从 Wing 工程重新打包。移动版 `game.mjs` 可能采用其他格式，直接交给桌面播放器会导致启动失败。GL 兼容模式仅支持 2D。

输出目录包含游戏可执行文件、场景和宿主第三方许可声明，macOS 上输出应用包。`runtime-sdk/desktop/steam.mjs` 仅在本地暂存一个或多个系统的包，列出 Steamworks 所需的 depot、启动选项和自动云设置。上传需另用 SteamCMD。也可在命令行检查环境并打包。

```sh
egret-wing mobile doctor pc --format folder
egret-wing mobile build pc "./game" --format folder --out "./pc-42"
```

PC 包会让亮处发光、压暗四角、加深颜色。想和网页版一样，就在「发布」面板取消勾选“PC 版画面增强”，也就是在工程的 `release.json` 里写 `"pc": {"post": false}`。Egret Migrate 从白鹭 5 重写出来的工程一开始就是这样写的。要调成自己的效果，修改 `desktop-scene.json` 里 `post` 的各项数值，见 `runtime-sdk/desktop/README.zh-CN.md`。

可执行文件取上架信息里的英文名，存档放在以应用标识命名的目录里，窗口标题显示游戏名称。游戏手绘的图标（至少 64 像素宽的正方形 PNG）会成为可执行文件、窗口和 macOS 应用包的图标。用不了时 `wing-build.json` 的 `iconSkipped` 写明原因，没有手绘图标的游戏沿用系统默认图标。Windows 上游戏启动时不再弹出控制台窗口。如果引擎 GitHub 发布页 `desktop-host-v<版本>` 里的宿主由套件自己的宿主源码构建，Wing 就下载本系统的宿主，按 SHA-256 核对后保存在 `<Wing 目录>/desktop-hosts/`，供之后的构建使用。离线时可复用校验通过的缓存。若没有可用的预构建宿主，Wing 会尝试用 Rust 从 `runtime-sdk/desktop/host` 构建，并在 `wing-build.json` 的 `hostReleaseSkipped` 写明原因。首次编译需要下载依赖包和 V8 静态库，可能耗时几分钟。把 `EGRET_DESKTOP_HOST` 设为已构建宿主的绝对路径，两者都可跳过。在 Windows 上，`EGRET_DESKTOP_DXC_DIR` 和 `EGRET_DESKTOP_ANGLE_DIR` 从附有许可文件的目录加入 DXC 和 ANGLE。包没有签名。所有第三方许可声明，包括 V8 静态库以及 DXC、ANGLE 的许可文本，都在同一个文件 `licenses/egret-desktop-third-party.txt` 里。和原生手机目标一样，使用 EGS 联机服务的工程会被拒绝。包的结构和检查见 `runtime-sdk/desktop/README.zh-CN.md`。

## 从开发工具调用 Wing

在桌面版的移动应用面板展开 **签名准备与命令行**。如果安装目录中的 CLI 不可用，或其 Wing 版本与当前工作台不同，面板会隐藏命令和复制按钮。仍可导出工程，也可在构建检查通过后选择 **本机构建**。需要复制命令时，请完整安装与当前工作台匹配的版本。

面板显示命令后，在游戏根目录运行，Windows 使用 PowerShell，macOS 使用终端。命令中包含已安装的 Node 和 Wing 路径，请在本机使用。通过 npm 在项目内安装时，可在安装目录执行 `npx --no-install egret-wing`，并指定游戏路径。

使用本地安装的 `egret-wing`，或换成 `node /path/to/Wing/bin/egret-wing.mjs`。命令输出 JSON。检查未就绪时退出码为 2，命令执行出错时为 1。CLI 使用本地安装的版本对可信项目进行无人值守构建。热更新不升级 CLI。需要更新 IDE 任务所用的 CLI 时，请安装新版软件包或使用对应标签的源码。

```sh
egret-wing mobile doctor android --format apk
egret-wing mobile export android "./game" --out "./native-android"
egret-wing mobile sync android "./game" --out "./native-android"
egret-wing mobile build android "./game" --format release-apk --out "./android-42"
egret-wing mobile build ios "./game" --format ipa --out "./ios-42"
egret-wing mobile build harmonyos "./game" --format signed-hap --out "./harmony-42"
egret-wing mobile build ios "./game" --format archive --out "./organizer-42"
egret-wing mobile build android "./native-android" --format apk --out "./test-apk"
egret-wing mobile export ios "./game" --runtime h5 --out "./web-ios"
```

在已有的父目录下选择新输出目录。可在 Android Studio、DevEco 的外部工具或 Xcode 的预操作中，使用绝对路径对已导出的目录调用 `sync`。原生模式更新 `game/` 和回执，H5 模式更新网页和回执，两者都保留同级 IDE 文件。内容有手工改动或文件为链接时停止同步。更改应用标识、名称、版本、构建号、方向、图标、引擎或调参范围时请重新导出。在上述编译步骤之外调用 `build`。

可信的 RSDK 可移植目录含 `project.json` 时，可以直接调用 `build`，对这类输入可设 `--app-id`、`--version`、`--version-code` 和 `--icon`。Wing 工程请在发布面板保存相应字段。原生 iOS 的 `archive` 需要正式应用标识和不透明的 1024 × 1024 PNG。在 Organizer 中打开生成的开发归档，验证并重新签名分发。构建命令仅在本地执行。

使用[完整版《山海·夺天》源码](https://github.com/cnedwin/PortedGamesEgret/tree/f35ed3d0a020043eade3468389523bcc8cb8e002/Shanhai)时，单独检出指定提交。在引擎根目录执行以下命令，在本机适配原游戏流程与资源。游戏版权及发行授权与引擎许可分开核对。

```sh
node runtime-sdk/examples/shanhai/prepare.mjs ../PortedGamesEgret/Shanhai ../shan-game
egret-wing mobile build ios ../shan-game --format simulator --out ../shan-sim
```

## 从 iOS 原生构建到内部测试

使用桌面端原生构建或已安装的 CLI，并配套对应的 RSDK 套件。准备已登记的应用标识、版本、递增构建号、1024 × 1024 不透明图标、开发和发行证书、私钥及匹配的描述文件。需要隐私声明时，将发行方核实的文件放在 `native/ios/PrivacyInfo.xcprivacy`。用可选的 `native/ios/plugins.json` 选择 Game Center、通过 Apple 登录或 StoreKit 2。使用 EGS 时，在版本 2 的 `native/ios/network.json` 中列出大厅以及已启用的数值更新来源。在已配置的沙盒中验证账号和购买。源项目根目录中的这些文件与游戏元数据一同维护。导出与同步会将其带入 `game/native/ios/`。直接改生成的 Xcode 目标无法持久保留。参见 [iOS 打包指南](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md)。

```sh
egret-wing mobile doctor ios --format app-store
egret-wing mobile build ios "./game" --format app-store --out "./store-42"
egret-wing apple inspect "./store-42"
```

选择原生 iOS 归档或发行包时，桌面端会将本地游戏逻辑、关卡数据、界面、素材和上架身份与安装的示例比较。数字表示已检查内容中完全相同的项数。达到预算、文件不可读或模板缺失时检查可能不完整。共享引擎与播放器不参与对比。请按建议路线实测，替换占位内容，在审核备注中说明独特玩法与内容。相同项数量不能预测审核结果。请由内容提供者提交游戏，核实权属、隐私披露、跟踪、加密、年龄分级、审核入口和在线服务。参见 [Apple 审核指南](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality)。

`doctor` 检查本地工具。导出阶段才核验实际签名。请整体私存输出目录中的 IPA、回执、dSYM 和脚本映射。发行导出的归档目录只保留 dSYM 部分，需要完整 Organizer 归档时另选 `archive`。桌面端不上传。用 `apple inspect` 核对本地文件绑定，可发现可信构建遭到误改。只使用自己构建机生成的私有输出。

下面的命令会分别联系 Apple。需要 Xcode 的 altool 支持 `--validate-app`、`--upload-package` 和 `--p8-file-path`，并有匹配的 App Store Connect 应用记录和权限足够的团队 API 密钥。在本机设定 `EGRET_ASC_KEY_ID`、`EGRET_ASC_ISSUER_ID` 和 `EGRET_ASC_KEY_FILE`（工程外权限为 600 的私有 .p8 绝对路径）。核对检查结果中的 SHA-256 及发行身份后再设定 `REVIEWED_IPA_SHA256`。勿把凭证写入项目或把私钥内容放在命令行。

```sh
egret-wing apple validate "./store-42"
egret-wing apple upload "./store-42" --confirm "$REVIEWED_IPA_SHA256"
egret-wing apple status "./store-42"
egret-wing apple distribute "./store-42" --confirm "$REVIEWED_IPA_SHA256" --internal-group "$GROUP_ID"
```

验证会将安装包发送给 Apple 检查。上传前还会验证本次私有副本。上传中断先查状态再决定是否重试。Apple 侧已有的自动分发设置仍会生效。状态按应用标识、平台、版本和构建号匹配，返回可获得的处理、测试和审核状态，缺失的状态仍是未知。该查询不返回可与本地 IPA 核对的摘要。`distribute` 只向同一应用的手动管理内部组加入可测试的构建，不邀请外部用户或提交审核。参见[上传构建](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/)、[内部测试](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/)及[构建查询接口](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-builds)。

TestFlight 验收需要实际安装。先安装 A，创建存档并关闭游戏。覆盖升级到 B，确认继续游戏，再按支持的手机和平板布局验证离线启动、中断、后台恢复和存储失败。开发包覆盖安装只能验证开发分发路径。

## 可选的 iOS 媒体分包

启动资源保留在本地。在 `native/ios/asset-packs.json` 中按项目路径选择后续媒体。原生构建后，Wing 会显示已校验的文件数和大小，并将文件保存在 `asset-packs/`。只将该目录的内容发布到配置好的 HTTPS 基址。Wing 不会自动上传这些文件。发布前测试离线启动、断点续传和缓存恢复。参见 [iOS 媒体与模拟器指南](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md)。

## 发布前验证

逐端检查首次操作、持续游玩、音频、前后台切换、冷启动和存档。原生模式支持 Wing Play 和 Play3D 程序。任意 DOM、WebGL 和浏览器插件需要单独适配。Wing 会预生成支持的音效。使用 Spine 的项目请先核对套件的对应能力。部分原生效果会简化，例如聚光灯可能以点光源近似，体积雾转为距离雾，多面反射可能共用一个平面，未注册的着色器使用基础材质。播放器在 CPU 上计算支持的 GPU 粒子运动，并使实例朝向主相机。投影贴花仅保留几何偏移。设备不支持各向异性采样时使用可用的过滤方式。可查看原生会话上的 `game.adaptations`，各名称的含义见[替代效果](#原生-3d-场景的替代效果)，并对照实机画面。

显示伤害数字和分数时，用最多 64 个互不重复的字符调用一次 `game.browser.createGlyphFont`。原生播放器使用首选字体和平台回退字体完成测量和绘制，多个计数器共享一张位图。逐端检查字符是否齐全，先销毁全部计数器，再释放共享页面。排查贴图问题时，对比标题、实际游玩和切回前台三处画面。即使启动成功，插画也可能缺失。

使用 `createInput` 可以合奏包内录音。循环分轨在同一宿主时钟回调启动，各自控制音量变化。[声音](#原生播放器里的-2d-游戏和皮肤界面)和网页一致的播放器让它们从同一个采样点开始，`playbackRate` 可取 0.25 到 4。原生混音器没有完整的 Web Audio 音频图。

Android 包打不开或中途停止时，屏幕上会用中英文说明。此后玩家离开应用再回来时，游戏会重新打开。调试包还会把完整的错误和游戏写到 `console` 的内容记进日志，用 `adb logcat -s Egret` 查看。

原生构建压缩应用脚本，默认不内嵌源码映射。工程 ZIP 内含可读的构建输入，请妥善保存。用实际玩法、资源、交互和审核备注说明产品价值。Wing 不添加随机代码或针对审核改变行为。核对 [Apple 审核指南](https://developer.apple.com/cn/app-store/review/guidelines/) 中的 2.5.2、4.2、4.3 和 4.7 的单独适用条件。使用原生包不能保证通过审核。

## 原生播放器里的 2D 游戏和皮肤界面

从引擎 7.5.0 起，用 `createSkinUi` 做界面的 Wing 游戏不改代码就能打成原生应用。使用配套套件时，部件、列表和弹窗的位置和大小与网页导出相同，点击也落在相同的部件上，字体相同时断行也相同。已有的原生宿主在重新导出游戏后同样可以运行。原生播放器在以下几方面与网页不同。

**名字。** `@egret/2d` 和 `@egret/3d` 的名字全部可用。其中少数是只有网页才能做的事，例如 `createTouchButton`、`createBrowserVideo` 和 `createBrowserStatsPanel`。调用时会抛出 `NotSupportedError`，说明该改用什么，例如 `game.touchButton()`。

**网页里的名字。** 脚本在网页里能直接用的名字在这里同样可用，写不写 `window.` 都行：`document`、`navigator`、`location`、`localStorage`、`sessionStorage`、`matchMedia`、`fetch`、`WebSocket`、`URL`、`Event`、`Audio`、`Image`、`Path2D`、`TextEncoder`、`atob`、`createImageBitmap`、`requestAnimationFrame`、各种定时器等。没有 `crypto`、`Blob`、`OffscreenCanvas`、`XMLHttpRequest`、`Worker` 和 `indexedDB`，使用前请先用 `typeof` 判断。播放器只显示舞台，游戏加进 `document.body` 的内容不显示，日志会提示一次。`document.createElement` 只能创建画布、图片、声音和链接，创建其他元素会报错。

**出错。** 定时器、`requestAnimationFrame` 的回调和监听函数里没有接住的错误，只会中断抛错的那一次调用，与网页一样，游戏继续运行。播放器的日志会记下这个错误。定时器和 `requestAnimationFrame` 回调里的错误还会让 `window` 收到 `error` 事件，调用 `preventDefault()` 后就不写进日志。游戏的 `update` 里或第一帧之前的错误会让游戏停下，iOS 应用会把错误显示在屏幕上。没有 `unhandledrejection` 事件，所以请自己接住 `Promise` 的失败。

**画布。** 游戏自己画的画布与网页上画出来的一致，路径、描边、渐变、图案、阴影、裁剪、混合方式、`blur()`、图片和文字都支持，可以交给 `browser.textureFromCanvas`。用它做出的贴图不再显示时，要调用 `release()`：一个游戏同时最多装 48 MiB 图片，装满以后新的图片就读不进来。画布单边最多 4,096 像素，总共最多 400 万像素。混合方式 `hue`、`saturation`、`color` 和 `luminosity`，`oklch()` 之类的颜色写法，以及 `toBlob` 会抛出 `NotSupportedError`。`devicePixelRatio` 是舞台上一个单位对应的像素数，`game.canvas` 的 `width` 和 `height` 也按像素给出，都与网页上一样；画布按这个倍数加大再画，就和屏幕一样清晰。像素由脚本逐个计算，没有显卡加速。在 Apple M4 Pro 上填满 1,280 × 720 像素，常见的画法用不到 20 毫秒；换成 iOS 那样不带编译器的脚本引擎，纯色和竖直的渐变约需 1 毫秒，其他渐变约需 200 毫秒，把一张图片放大到这么大约需 300 毫秒。请在载入场景时画一次，之后重复使用。

**服务器。** `fetch` 可以读取包内文件和 `data:` 地址。游戏要用 `fetch` 或 `WebSocket` 访问自己的服务器，请把地址写进 Wing「发布」面板的“服务器地址”，也就是工程 `release.json` 的 `servers`，写一次，四个平台的安装包都能用：

```json
{ "servers": ["https://api.example.com", "wss://play.example.com"] }
```

只需要协议和域名，最多 31 个。[数值更新](#可选的数值更新)用的地址会自动加上。iOS 工程如果自带 `native/ios/network.json`，这些地址也要写在里面，否则打包时会提示缺哪一个。代码里写了却没有登记的服务器，打包结果和「发布」面板会逐个列出。访问没有登记的服务器时，请求会失败，`WebSocket` 以 1006 关闭，与网页连不上服务器时一样，游戏继续运行。只能使用 `https:` 和 `wss:`，不支持子协议。

**字体。** 文字用设备自带的字体测量和绘制，因此 `createSkinUi` 不需要 `measureText`。各平台都从 `fontFamily` 列表里取系统已有的第一个字体。在 PC 上，装有 Arial 时 `system-ui` 就是 Arial，而网页用的是系统界面字体，所以断行的位置可能不同。需要各端字形一致时，请使用位图字体。

**输入框。** 在手机上，输入框打开设备自己的文字编辑器，并显示其中输入的内容。游戏用 `restrict` 去掉的字，也会从编辑器里消失，不占 `maxLength` 的字数；输入法还在组词的文字，等它上屏后再去掉。iOS 上编辑器的按钮用系统语言，有中文和英文，其他语言显示英文。带 `password` 的输入框在编辑器里和舞台上都只显示圆点。在 PC 上，键盘直接向输入框打字：方向键、Home 和 End 移动光标，按住 Shift 选取，Backspace 和 Delete 删除，点击放置光标，拖动选取。单行输入框按回车完成，按 Escape 取消。系统的输入法可以在其中输入中文、日文和韩文，还没上屏的文字显示在框里，下面有一条线。按住 Command（Mac）或 Ctrl（其他系统）再按 C、X、V、A 就能复制、剪切、粘贴和全选。带 `password` 的输入框在 PC 上显示圆点，不启用输入法，也不能复制。

**声音。** `createBrowserAudio` 给出播放器的混音器，它的 `decode` 和 `stream` 读取包内的文件，`decode` 也接受游戏自己算出的 16 位 PCM WAV。在 PC、Android 和 iOS 上，声音和网页一致：

- 音效的 `pitch`、`rate`、`pan` 和音量在播放中随时可改。
- `game.sfx.define` 的音效和 `game.music` 现场生成的音乐会响。
- 音乐和循环暂停后从原位置继续，也可以从指定位置开始，WAV、MP3 和 Ogg 都是如此，Android 和 iOS 上还有 AAC。
- `mixer.suspend()` 让全部声音停在原位，`mixer.resume()` 之后接着响。
- 同时最多播放 32 个声音，超出时按网页的规则停掉最不重要的一个。

Android 用系统自带的播放器播放 MP3、Ogg 和 AAC，有两处和网页不同：循环每次回到开头时有约 0.15 秒的空隙，开始播放也比 WAV 晚约 0.1 秒。需要无缝循环或立刻响起的声音，请用 WAV。

在鸿蒙上，WAV 文件和游戏自己算出的声音也是如此。MP3、Ogg 和 AAC 由系统自带的播放器播放：暂停后从原位置继续，也可以从指定位置开始，但 `pan` 不起作用，`rate` 只改变速度，音高由系统决定，循环接头处可能有短暂的静音。API 20 以前的系统按原速播放。这些行为只在电脑上检查过，还没有在鸿蒙真机上核对。

`Audio` 元素的 `playbackRate` 会连音高一起改变，网页默认保持音高。原生混音器没有网页版 `play` 的限幅器，很多响亮的声音叠在一起时可能削波。`game.music` 第一次播放一首曲子时要先算出它，画面在这段时间停住：在 iPhone 15 Pro Max 上约一秒，Android 手机上约 0.1 秒。请先在加载画面里播放它；最近的三首不用再算。

播放器放不了的声音文件，打包时会逐个列出原因，写在结果和 `wing-build.json` 的 `silentSounds` 里：大于 16 MiB 的文件，16 位单双声道 PCM 以外的 WAV，安装包不收的格式（如 `.opus` 和 `.flac`），PC 上的 AAC、M4A 和 Opus，以及 iOS 上无法转换的 Ogg。iOS 不能播放 Ogg，打包时由 Mac 系统把它转换成 AAC，长度不变；系统读不了这个文件时才会列出。

**鼠标。** PC 游戏能收到鼠标的五个键、不按键时的移动和悬停、滚轮和触控板双指滚动，按键编号与网页相同。画布上没有 `click` 和 `contextmenu` 事件，右键请看 `pointerdown` 的 `button`。`createSkinUi` 的列表和滚动区随滚轮滚动，光标形状取 `game.canvas.style.cursor`。这些，以及 PC 上的输入法、剪贴板和占满窗口，需要桌面宿主 0.2.0。更早的宿主只把左键传给游戏。

**颜色。** 网页按 sRGB 编码值混合颜色，原生播放器按光的强度混合。只盖住一部分底色的内容，以及叠加发光的内容，都会先按下面的底色换算，使画面与网页一致。填充、渐变、图片以及 `'add'` 和 `'screen'` 混合都是如此。下面的底色大致是一种颜色时，单色填充与网页几乎没有差别（约 1 级，满级 255），画好后不再改动的多色图形也是这样，其中可以有渐变；半透明的图片按整张图的平均颜色换算，颜色接近平均值的部分同样准确；骨骼人物淡入淡出时，每个部件按自己的平均颜色换算；用颜色矩阵让一组内容整体半透明时，按这组内容的平均颜色换算。下面有深有浅时，占到舞台面积 1/64 的单色填充（例如弹窗后面的遮罩），以及更小但颜色鲜艳的单色填充，在一帧里算两次绘制，与网页平均相差 1 到 7 级，最多约 26 级，出现在黑底上；放不下时，或者更小的鲜艳填充超过 48 处时，算一次。图形和它的描边可以是不同的颜色，一个图形里最多四种。在带效果的节点里面，填充总是算一次。如果这个效果不改变颜色，例如带亮洞的遮罩，其中的单色矩形会按下面的全部底色，取最接近网页的颜色和不透明度：下面有深有浅时，平均相差 2 到 10 级，颜色鲜艳的约 20 级。其余的内容，即渐变、其他算一次的填充、深浅底色上的半透明图片、图片里半透明的像素，以及正在移动、不到舞台面积 1/1024 的小图形和小图片，三个颜色通道共用一个不透明度：平均相差约 7 级；其中渐变所在的图形没有自己叠自己的部分时，按下面底色的平均亮度换算，只差几级；颜色鲜艳的盖在黑底上时，可能有一个通道偏亮约 70 级。叠加的发光按下面底色的平均颜色换算，同时盖住深浅两种底色时，浅的一侧会偏亮。画在滤镜、遮罩或颜色矩阵里面的内容，按里面已经画好的底色换算；其中的发光只在下面有不透明的矩形图片或图形时换算，伸到它外面的部分保持原样。叠加在 3D 游戏世界上的发光不换算。模糊、发光和投影这类滤镜的软边也不换算，比网页略亮、略宽。`'erase'` 混合在舞台上露出游戏的背景色，与网页一样；在带效果的节点里面，它擦掉这个节点此前画出的内容；在 3D 游戏的界面上，它擦掉界面此前画出的内容，后面的画面随之露出来。深色遮罩上的亮洞就是这样做的。只擦掉一部分的，例如软边、渐变和半透明的图片，按被擦内容的平均颜色和透过它看到的底色换算。这需要桌面宿主 0.2.0，或 RSDK 1.3.0 的播放器；更早的播放器会略去这样的擦除，`onWarning` 会说明一次。3D 游戏的界面用到擦除时，占用一帧里八个带效果节点中的一个。每张用来发光的图片在播放器的 64 MiB 里多占两页，骨骼闪光用到的最多四页，放不下时按原样叠加。要求 `blendSpace: 'linear'` 的游戏不经换算，两边看起来相同。

**`fit`。** `fit: 'expand'`、`'fixedWidth'`、`'fixedHeight'`、`'fixedNarrow'` 和 `'fixedWide'` 在 Android、iOS 和鸿蒙上占满应用在屏幕上的区域，在 PC 上占满整个窗口，与网页占满窗口一样。在鸿蒙上，状态栏和导航栏会收起，`game.safe` 会让开挖孔、导航条和仍然显示的系统栏。区域变化时，例如在 iPad 上改变窗口大小，`game.browser.onScreenChange` 会通知游戏，`arrange` 重新执行。打包时会在游戏代码里查找 `fit: 'fixedWidth'` 这样的写法，所以请直接写出这个词。

**震动、方向感应和定位。** 在 Android、iOS 和鸿蒙上，`navigator.vibrate`、`deviceorientation` 和 `devicemotion` 事件、`navigator.geolocation` 照网页的写法就能用，单位、角度范围和三种错误码都与网页相同。三个角度按设备本身计算，不随画面转动。`alpha` 的零点由系统决定，不一定指北，所以 `absolute` 是 `false`。手机平放、屏幕朝上时，`accelerationIncludingGravity.z` 约为 9.8；iPhone 的 Safari 给出的这组数符号相反。有代码监听这两种事件时传感器才工作，应用切到后台就停。iPad 不会震动，PC 上三样都没有。缺少的功能在 `navigator` 和 `window` 上也没有名字，请先判断再用，例如 `navigator.vibrate?.(60)`。鸿蒙这一部分只在电脑上检查过，还没有在真机上核对。

打包时会在游戏代码里查找这些名字，只为用到的功能申请权限，没用到的游戏不会多出任何权限。游戏第一次读取位置时，系统会询问玩家；玩家不同意，游戏收到错误码 1。iOS 和鸿蒙会同时显示一句用途说明，请在 `wing.project.json` 里用 `"locationPurpose"` 写明，限一行，最多 200 个字符。不写时用一句通用的中英文说明。上架时请在商店的隐私问卷里如实填写位置的用途。游戏把位置发到服务器时，iOS 还要在 `native/ios/PrivacyInfo.xcprivacy` 里声明。微信和抖音小游戏也能读取方向和位置，做法见 `Wing/README.zh-CN.md` 的“调试微信小游戏”一节。

**屏幕常亮。** 玩家只看不点的时候，`game.keepAwake(true)` 让屏幕不自动熄灭。它在 Android、iOS、鸿蒙安装包和微信、抖音小游戏里都与网页一样有效，不需要申请权限。生效时 `game.wakeLock` 是 `'held'`；切到后台时是 `'hidden'`，回到游戏后自动恢复常亮。`navigator.wakeLock.request('screen')` 和 `createBrowserWakeLock()` 同样能用。PC 版和早于 RSDK 1.3.0 的播放器没有这项功能，`game.wakeLock` 是 `'unavailable'`，游戏照常运行。鸿蒙部分只在电脑上编译并检查过，小游戏用模拟的平台接口检查过。

**iOS 和鸿蒙的刘海、挖孔和底部横条。** 舞台会延伸到它们下面，`game.safe` 是没被遮住的部分。游戏如果从网页的 `viewport` meta 标签里去掉 `viewport-fit=cover`，舞台就避开它们，与浏览器里一样，周围填游戏的 `background` 颜色。iPhone 上保持工程设定的方向。iPad 的窗口可以是任何形状，鸿蒙设备展开或分屏时也一样：写了 `orientation: 'landscape'` 或 `'portrait'` 的游戏，在另一种形状的窗口里完整显示，四周留边。

**帧率和清晰度。** `frameRate`、`renderMode: 'on-demand'`、`onFrameTiming`、`beforeRender`、`afterFrame` 和 `renderRetry` 的作用与网页相同。屏幕刷新得更快时，两帧之间保持上一帧画面。画面总是按播放器自己的像素绘制，`pixelRatio` 只决定文字的精细程度、`game.canvas` 的像素数和 `devicePixelRatio`，`'screen'` 也可以用。

**没有作用的选项。** `play` 的 `orientation`、`wholeWindow`、`backend`、`webgl2PageBatching`、`webgl2Sampling`、`inputMaxNodes`、`staticLayers`、`textWorkBudgetMs`、`textWorkBudgetWhen`、`measureSharedFrames` 和 `semantics` 在这里写了不报错，也没有作用；`browser.staticLayers` 和 `browser.scheduleTextWork` 不存在，使用前请先判断。屏幕横竖由工程的画面比例决定。`browser.drawFrame`、`browser.createParagraphLabel` 和 `browser.textureFromStaticGraphics` 会抛出 `NotSupportedError`。迁移工具改写的游戏仍然可以用 `photograph` 拍照：那一刻舞台上的内容会画进一张画布，交给 `browser.textureFromCanvas` 使用；每帧最多用掉一半时间来画，游戏照常进行，在手机上可能要等一秒以上。这张画布的 `toDataURL` 会抛出错误，因为播放器没有地方保存图片。播放器不能载入 KTX2 图片，请在包里放 PNG 或 JPEG。

**放不下的帧。** 一帧最多容纳 4,096 次绘制、合计约 350 KB 的顶点和绘制数据、图片总量以[播放器上报的内存](native-texture-memory.md)为准（手机 256 MiB，旧播放器 64 MiB），以及 8 个带滤镜、遮罩等效果的节点。游戏加载的图片可以超过这个量：播放器里留着这一帧的图片和最近画过的图片，其余的等再画到时重新交给它。同时存在的文字标签最多 2,048 个，再多的不显示，`createSkinUi` 的 `onError` 会收到错误。效果超出时，先保留遮罩，再保留滤镜。网页没有顶点上限，所以顶点超出的帧会先设法缩小，画面上看不出差别：舞台外和裁剪区外的内容不占空间；顶点很多的图形会压紧；多帧保持不变的图形里，占用最多的那些会画进图页，之后从图页绘制，图页最多 4 张，每张 4 MiB。面积超过一整张图页的图形保持原样。游戏每帧重画的图形不会画进图页，因此不变的内容请只画一次，要移动时移动它的节点。绘制次数、顶点或图片仍然超出的一帧不画，画面停在上一帧，`onWarning` 和播放器的日志说明超出的是哪项上限，`game.browser.getFrameUsage().refusedFrames` 计数，游戏继续运行。

## 原生 3D 场景的替代效果

Wing 1.8.1 的原生适配层包含以下替代效果。已有的原生宿主可以直接使用更新后的适配层重新导出的游戏。

原生播放器从有界数据包绘制场景。浏览器能绘制而数据包无法承载的内容，在当帧换成最接近的效果，或只省略该对象，场景的其余部分照常绘制。游戏自己的材质、几何体和灯光保持不变。每种替代在 `game.adaptations` 中加入一个名称。

| 名称 | 设备上的画面 |
| --- | --- |
| `clearcoat-as-roughness` | 底层按 `clearcoat` 的强度接过清漆较锐的高光。金属保留自己的粗糙度。 |
| `sheen-as-base` | 纯色底色向绒光颜色略微提亮。带贴图或顶点颜色的表面保留原色。 |
| `glass-as-thin` | 玻璃变成单层薄片。保留体积的染色，失去折射、镜面反射和全部贴图。 |
| `glass-as-opacity` | 带染色的半透明表面。适用于带底色贴图、自发光贴图或顶点颜色的玻璃，双面、蒙皮和实例化的玻璃，视野内超过 256 片之后的玻璃，以及视野内超过八块之后的 `Water3D`。 |
| `toon-as-rough-standard`<br>`lambert-as-rough-standard`<br>`phong-as-standard` | 受光的标准表面。卡通材质的色阶变成平滑过渡。 |
| `matcap-as-lit-color`<br>`light-map-as-glow` | 取图像的平均颜色，前者作为受光颜色并带少量自发光，后者作为自发光。 |
| `ground-layers-as-one` | 覆盖面积最大的地形层保留细节，所有层的颜色保留在染色中。 |
| `back-side-as-front` | 与浏览器一样显示远侧的面。设备上的三角形已翻转。 |
| `tangents-from-uv` | 法线贴图按纹理坐标定向，不使用作者提供的切线，但绿色通道保留切线规定的方向。如果一个几何体合并了方向相反的部分，就全部按多数三角形的方向。 |
| `wireframe-as-surface` | 一层很淡的透明表面。 |
| `depth-always-tested`<br>`cutout-writes-depth`<br>`surface-after-water` | 对象按普通深度顺序绘制。关闭 `depthTest` 的对象可能被前方物体遮挡。 |
| `unlit-hdr-as-emission`<br>`unlit-glow-as-color`<br>`trail-hdr-as-tint` | 亮度不变，改由自发光或底色承载。 |
| `multiply-as-normal`<br>`hard-particle-edges`<br>`geometric-depth-offset` | 使用普通混合，粒子与表面相交处为硬边，贴花只靠距离与表面分开。 |
| `unified-tone-mapping`<br>`custom-shader-base-material` | 所有表面都应用色调映射。未注册的着色器只留下基础材质。 |
| `engine-shader-base-material` | 皮肤、头发、眼睛、丝绸和多层地面有自己的着色，这个播放器没有。画的是它们底下的标准材质；地面贴的是代替各层的那张图。 |
| `temporal-as-single-frames` | `postProcess.temporal` 不累积画面：每一帧各自显示。要平滑边缘，打开 `postProcess.fxaa`。 |
| `normalized-material`<br>`normalized-roughness`<br>`normalized-vertex-color`<br>`normalized-instance-color`<br>`normalized-light`<br>`normalized-shadow`<br>`normalized-scene`<br>`normalized-post-settings` | 超出支持范围的数值取最近的可用值。 |
| `image-left-out`<br>`second-uv-image-left-out`<br>`image-without-uv-left-out` | 表面不带该图像：图像已释放或没有可读像素（块压缩、半浮点和逐级加载的贴图都没有）、使用第二套纹理坐标，或几何体没有纹理坐标。 |
| `image-limit`<br>`texture-mip-budget`<br>`linear-color-to-srgb` | 一个场景容纳 95 张图像，使用环境图时为 89 张。超出后先去掉遮蔽和粗糙度贴图，最后才去掉底色贴图。大图会缩小，线性颜色图会转换。 |
| `environment-left-out`<br>`one-sky-image`<br>`sky-as-flat-color` | 天空和环境共用一张立方体图像，各面为正方形，边长是 2 的幂且不超过 1,024 像素。 |
| `light-probes-as-ambient`<br>`bright-sky-in-eight-bits` | 房间里用天空的普通环境光，与关掉 `scene.indirectLight` 时一样，所以比浏览器里亮。每色超过 8 位的天空改用它自带的 8 位小图。 |
| `lines-and-points-left-out`<br>`screen-layer-left-out`<br>`clipping-planes-left-out`<br>`custom-particles-left-out` | 细线、点、平面屏幕图层和使用未知着色器的粒子不显示，裁剪平面不生效。线条请使用 `createFatLine3D`，平面图层请使用游戏界面。 |
| `broken-geometry-left-out`<br>`broken-object-left-out`<br>`broken-instance-left-out`<br>`broken-rig-as-rigid` | 顶点位置、变换或骨骼含非有限数值，或索引超出顶点范围的对象，修复之前不显示。分成几块绘制的角色，只缺少由这样的骨骼带动的那几块。没有可用关节和权重的骨架不产生运动。 |
| `particles-as-cpu-instances`<br>`crowd-as-posed-instances` | 内置 GPU 粒子在 CPU 上运动。使用烘焙动画的实例化人群停在第一段动画的第一个姿势。需要活动的角色请使用普通蒙皮网格。 |
| `screen-effect-left-out` | 屏幕空间反射、自动曝光、调色表、运动模糊和 `postProcess.passes` 里的处理不绘制，其余后期设置照常生效。 |
| `render-scale-as-full` | `postProcess.renderScale` 不起作用：场景的尺寸由播放器决定。 |
| `mass-as-plain-instances`<br>`mass-in-part` | `MassInstances3D` 中相机看得见的部分改用普通的实例组来画。切换级别时没有抖动过渡，原来画替身图的远处改画最粗的模型。每一级只画离相机最近的 4,096 个。 |
| `geometry-in-pieces` | 画面不变，分多次绘制。一次绘制容纳 16 MiB 顶点和 56 个活动关节。 |
| `instance-limit`<br>`frame-limit` | 一个实例组显示 16,384 个实例。一帧容纳 128 种几何体共 64 MiB、4,096 次绘制、64 组共 24,576 个实例和 2,048 个公告板。占屏幕最小的对象先省略。 |
| `spot-light-as-point`<br>`point-light-with-range`<br>`point-light-limit`<br>`extra-suns-as-ambient`<br>`one-shadow-light` | 一帧容纳两盏方向光、264 盏点光源和一盏投影灯。最近最亮的八盏点光源保持原样，其余每盏都有作用范围。 |
| `volume-as-distance-fog`<br>`single-planar-reflection`<br>`reflection-left-out`<br>`opaque-water-as-reflector` | 体积雾变成距离雾。只有一个平面产生反射，透明、实例化和蒙皮表面不显示它。含 `Lod3D` 对象的场景没有平面反射。 |

重要内容出现替代名称时，请对照浏览器画面。这些名称表示替代效果，不是错误。因其他原因被拒绝的数据包（例如界面图层格式错误）仍会中止该帧。

## 可选的数值更新

仅为已发行的游戏设置固定的数值参数，参考 [Firebase Remote Config](https://firebase.google.com/docs/remote-config) 的本地默认值设计，无需引入 Firebase 依赖。Wing 默认不发送调参请求。启用时，在构建前将 `mobile-tuning.json` 放在 `tuning.json` 同级。

```json
{"url":"https://config.example.org/tidelight.json","keys":["glowWidth"]}
```

用 HTTPS 为确切的应用和构建号提供完整快照。启用后，Android 构建会从 Maven Central 获取两个经 RSDK 固定摘要校验的网络 JAR，也可通过 `EGRET_ANDROID_MAVEN_REPO` 读取本地仓库。其他两端使用原生网络接口。

```json
{"appId":"com.example.tidelight","version":"1.0.0","versionCode":42,"revision":3,"values":{"glowWidth":16}}
```

地址不能带凭据、查询或片段。最多选择 64 个已声明范围和步长的数值字段。响应限 8192 个 ASCII 字节。含未知字段、步长错误、修订号过旧或构建不符时整份丢弃。上次有效快照在下次冷启动时生效。用更高修订号和空 `values` 恢复包内默认值。修改逻辑或功能请发布新版本，不要通过数值开放未经审核的能力。额外的大型资源可另行评估 [Apple 托管资源包](https://developer.apple.com/help/app-store-connect/manage-asset-packs/overview-of-apple-hosted-asset-packs/)。
