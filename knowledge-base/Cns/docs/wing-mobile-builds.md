# 在 Wing 打包移动应用

[English](../../en/docs/wing-mobile-builds.md) | 简体中文

用 **发布与测试 → 移动应用** 打包已保存的可信 Wing 游戏。游戏运行在 Android WebView、iOS WKWebView 或鸿蒙 ArkWeb 内，沿用项目选定的本地引擎和独立网页的资源、布局与数值表，3D 游戏会带上 3D 引擎。若选定了下载版引擎，先确保本地可用。离线应用禁用商店跳转和外部请求。依赖服务器的游戏需要另行验证。WebGL、音频、存储、输入法和设备表现仍由系统浏览器能力决定。

具备 RSDK 便携入口和 `project.json` 的项目可用[原生构建套件](rsdk-developer-preview.md)，或在[完整的引擎检出目录](engine-command-line.md)中用 Wing MCP 工具 `wing_export_project` 选择对应平台。离线应用不会把 DOM 代码转换为 Metal 或 Vulkan。

## 安装与构建

1. 在 Windows x64 上选择新目录或已有的 Wing 安装目录。升级前从托盘退出 Wing。安装器在单独目录验证文件，保留上一版安装的同级备份。把游戏放在安装目录外的工作区。在 Windows 上运行 Wing 1.0.6 或更高版本的完整安装器即可获得 Rust 构建助手。旧版通过热更新可以导出工程，但启动器与构建助手不会随之更新。旧版安装目录要在本机构建，可安装 Rust 或运行新版安装器。在 Mac 上使用完整源码和 Node 26.7.0，在 Wing 下执行 `npm ci --ignore-scripts`，双击 `Start-Egret-Wing.command`。必要时将 `EGRET_WING_NODE` 设为 Node 的绝对路径。CLI 或源码版未内置助手时，本机构建需要 PATH 上有 Rust。单独导出工程无需 Rust。
2. 点 **编辑上架信息**，保存应用标识、名称、版本号和整数构建号。自动生成的 `org.example` 标识仅供开发。更新已发布应用时维持登记的标识和签名身份，并递增构建号。在图标槽放入不透明的 1024 × 1024 PNG 可共用移动应用图标。其他格式请在 IDE 中检查默认图标。网页仍保留游戏原图标。离线单页上限为 128 MiB。
3. **导出工程** 可直接下载对应 IDE 的 ZIP，包含说明、游戏和页面摘要，无需签名。桌面版还会检查所选格式。根据缺项提示准备环境，点 **重新检测**，再点 **本机构建**。核对操作系统的确认框后继续。构建期间请保持 Wing 运行。网页表单不接收密钥或任意命令，普通浏览器会话不能发起签名构建。
4. 点 **打开输出目录** 进入 Wing 用户目录下 `packages` 的新文件夹。分发前检查产物及 `wing-build.json`。开发签名通过不代表已获商店许可或已通过真机验收。

## 工具链和本机签名

| 平台 | 本地测试 | 签名产物 |
| --- | --- | --- |
| Android | JDK 17、Gradle 8.11.1、Android SDK 36、Build Tools 35.0.0。用 `apk` 导出调试签名包。 | `release-apk` 或 `aab` 使用开发者的密钥库，校验 APK 签名或已签名 JAR 和别名。 |
| iOS | 在 Mac 安装 Xcode，用 `simulator` 生成模拟器应用。 | `ipa` 需要已有的 Apple 开发证书、匹配的团队、描述文件、应用标识及已登记设备。正式分发请用 Xcode Organizer。 |
| 鸿蒙 | 在 DevEco Studio 打开工程，`hap` 生成未签名测试包。 | `signed-hap` 需要可用的本机签名配置及 SDK 验签工具。 |

启动 Wing 前在本地环境配置工具路径和签名，修改环境变量后重启。密钥和密码不要写入工程、共享命令、截图或日志。也可以导出工程后在 IDE 内签名。构建时下载 SDK 依赖可能需要联网。

- Android 使用 `JAVA_HOME`、`ANDROID_HOME` 和 `GRADLE_HOME`。正式签名请在私有环境提供密钥库绝对路径 `EGRET_ANDROID_KEYSTORE`、`EGRET_ANDROID_KEY_ALIAS`、`EGRET_ANDROID_STORE_PASSWORD`、`EGRET_ANDROID_KEY_PASSWORD`。
- Mac 配置 `APPLE_TEAM_ID`。先在 Xcode 设好证书和描述文件。CLI 不会注册设备或创建描述文件。
- 按需指定 `DEVECO_STUDIO_HOME`。将 `WING_HARMONY_SIGN_DIR` 设为已有 DevEco `.sign` 目录的绝对路径，其中须有 `sign-config.json5`。签名材料使用绝对路径，配置名称不是 `default` 时设置 `WING_HARMONY_SIGN_NAME`。

若要使用独立本机签名，显式设置 `WING_HARMONY_SIGN_MODE=local`。使用 DevEco JDK 17 或更高版本，将 `app.p12`、`app.cer` 和 `app.p7b` 放入外置的 `WING_HARMONY_SIGN_DIR`。通过本机秘密管理工具提供 `WING_HARMONY_KEY_ALIAS`、`WING_HARMONY_KEY_PASSWORD` 和 `WING_HARMONY_STORE_PASSWORD`。使用 SHA256withECDSA 和严格匹配包名的发布描述文件。测试凭据不能用于商店发布。

## 从开发工具调用 Wing

在桌面版展开 **签名准备与命令行**，复制当前格式的命令。在游戏根目录运行，Windows 使用 PowerShell，macOS 使用终端。命令会优先填入已安装的 Node 与 Wing 路径，请在本机使用。通过 npm 在项目内安装时，可在安装目录执行 `npx --no-install egret-wing`，并指定游戏路径。

使用本地安装的 `egret-wing`，或换成 `node /path/to/Wing/bin/egret-wing.mjs`。命令输出 JSON。检查未就绪时退出码为 2，命令执行出错时为 1。CLI 使用本地安装的版本对可信项目进行无人值守构建。热更新不升级 CLI。需要更新 IDE 任务所用的 CLI 时，请安装新版软件包或使用对应标签的源码。

```sh
egret-wing mobile doctor android --format apk
egret-wing mobile export android "./game" --out "./native-android"
egret-wing mobile sync android "./game" --out "./native-android"
egret-wing mobile build android "./game" --format release-apk --out "./android-42"
egret-wing mobile build ios "./game" --format ipa --out "./ios-42"
egret-wing mobile build harmonyos "./game" --format signed-hap --out "./harmony-42"
```

目标可选 `android`、`ios` 或 `harmonyos`。游戏路径指向含 `wing.project.json` 的目录。`export` 和 `build` 的输出路径要选父目录已存在的新目录。可在 Android Studio 或 DevEco Studio 的外部工具、Xcode Scheme 的预操作中对已导出的工程调用 `sync`，再执行编译。请在 IDE 内使用绝对路径，并给操作授予导出目录的访问权。同步只更新游戏页面与回执。更改应用标识、名称、方向、图标、版本或构建号后，重新导出到新目录，再比对原生工程改动。页面有手改或文件为符号链接时会停止同步。编译前请用 `sync`，在编译时再调用 `build` 可能引起重复构建。
