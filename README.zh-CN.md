# 白鹭引擎 Egret Engine 7 · 社区重建

[English](README.md) · 简体中文

<p align="center">
  <a href="Wing/public/brand/png/egret7-horizontal-zh.png#gh-light-mode-only"><img src="Wing/public/brand/png/egret7-horizontal-zh.png" width="420" alt="白鹭引擎 7"></a>
  <a href="Wing/public/brand/png/egret7-horizontal-zh-reverse.png#gh-dark-mode-only"><img src="Wing/public/brand/png/egret7-horizontal-zh-reverse.png" width="420" alt="白鹭引擎 7"></a>
</p>

**用 TypeScript 开发 2D 和 3D 游戏。** 白鹭引擎 7 让骨骼动画、交互界面和 3D 世界在同一场景中协同运行。用 WebGPU 或 WebGL2 在浏览器中试玩，再用 [RSDK](#白鹭原生打包方案-rsdk) 打包原生应用。

**[在线试玩](https://cnedwin.github.io/PortedGamesEgret/)** · [快速上手](#快速上手) · [移动打包](#移动应用打包) · [文档](DOCUMENTATION.zh-CN.md) · [版本下载](#发行版本与更新记录) · [官网](https://www.egret.com/)

试着在[河畔村落](https://cnedwin.github.io/PortedGamesEgret/templates/management-game/)建起第一栋房子，或进入 3D 动作角色扮演游戏[《山海·夺天》](https://cnedwin.github.io/PortedGamesEgret/Shanhai/)。[游戏案例库](https://github.com/cnedwin/PortedGamesEgret)提供源码，并标明各游戏使用的引擎版本。

## 快速上手

### 从代码开始

使用 Node.js 26.7.0，创建一个能直接玩的打砖块游戏。

```sh
npm create egret@7.7.0 my-game
cd my-game
npm install
npm start
```

打开[本地游戏](http://127.0.0.1:8000)，用左右方向键移动挡板。在 `main.mjs` 中把挡板速度从 `300` 改成 `450`，保存后刷新，试试手感。

- **想做 3D** · 将第一条命令换成 `npm create egret@7.7.0 my-game -- --3d`，用方向键或 WASD 移动小球，按空格跳上高台，收集四颗星。
- **用 Agent 开发** · 在编码助手中打开工程目录。两个起始工程都带有 `AGENTS.md`、`CLAUDE.md` 和离线指南。
- **下载示例** · 解压[可编辑入门示例](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-first-game.zip)，运行 `npm install` 和 `npm start`，点击金色方块即可体验最小交互。

已有项目可以运行 `npm install --save-exact @egret/engine@7.7.0` 安装引擎模块。需要单文件脚本时，选择 `@egret/2d` 或 `@egret/3d`，也可以[直接下载浏览器文件与许可证](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-browser.zip)。预构建的单文件不含 `@egret/engine/display`。[自行构建单文件](knowledge-base/Cns/docs/release-archives.md)时可加上 `--with display`。

### 用 Egret Wing 试玩并改造模板

请先在[发行列表](https://github.com/cnedwin/Egret_rebuild/releases?q=wing-v)或 npm 核对 Wing 1.10.0。若所选渠道暂未提供新版，可使用 [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0)，安装命令中的版本号也相应改为 `1.9.0`。

- **Windows x64 安装包** · [下载 Wing](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.10.0/EgretWing-Setup-1.10.0-x64.exe)，包含 Node.js、Rust 构建助手和可离线联机的 EGS 0.8.5。安装包尚未签名，运行前请核对 [SHA-256 校验值](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.10.0/SHA256SUMS.txt)。应用内更新会保留原有的构建助手和离线服务端。
- **macOS 或 Windows 通过 npm 安装** · 使用 Node.js 26.7.0，在空目录中执行以下命令，保留可选依赖。打开第二条命令输出的本地地址。

```sh
npm install --ignore-scripts --save-exact @egret/wing@1.10.0
npx --no-install egret-wing --no-open
```

12 款内置游戏都可以离线试玩。需要助手改游戏时再配置编码 Agent。打开「对话 → 玩法基因」，选择「在副本试做」，让已配置的编码助手改一条规则。来回切换原版与副本，看看哪一版更好玩。[Wing 使用指南](Wing/README.zh-CN.md) · [玩法基因](Wing/docs/GAMEPLAY-GENES.zh-CN.md) · [安装与 MCP 配置](Wing/npm/README.zh-CN.md)

## 用白鹭开发游戏

| 想做什么 | 从这里开始 |
| --- | --- |
| 制作 2D 游戏 | [`play`](knowledge-base/Cns/docs/play.md) 负责创建画布和游戏循环。打开[示例](examples/README.zh-CN.md)，试试输入、碰撞和音效。 |
| 组合 3D 场景和界面 | 用 [`play3d`](knowledge-base/Cns/docs/play3d.md) 搭建可操作的场景，再用 [World3D](knowledge-base/Cns/docs/world3d.md) 加载 glTF 模型、设置灯光和阴影。 |
| 用自己的图片做界面 | [皮肤界面](knowledge-base/Cns/docs/skin-ui.md)有按钮、滚动列表、弹窗和输入框，长什么样由你的图片决定。从引擎 7.5.0 起可用。 |
| 制作角色动画 | 在 [Wing 中调整角色动作](Wing/README.zh-CN.md#调整角色动作并用于场景)，将导出的动画交给 [龙骨播放器](Bones/README.zh-CN.md)，通过白鹭 Mesh2D 绘制。 |
| 调整 3D 模型 | 在 [Wing 中预览和精修模型](Wing/README.zh-CN.md#制作和检查-3d-模型)。符合条件的静态 GLB 文件可[生成远景层级](knowledge-base/Cns/docs/world3d-offline-lod.md)。 |
| 与 AI 编码助手协作 | 用 [`create-egret`](https://www.npmjs.com/package/create-egret/v/7.7.0) 新建游戏，或给已有工程添加 [`@egret/guide`](https://www.npmjs.com/package/@egret/guide/v/7.7.0)。参见[离线指南](knowledge-base/Cns/docs/agent-guide.md#不使用-wing-的离线项目)、[llms.txt](llms.txt) 和[首次交互指南](guide/cards/game/first-playable-world.txt)。 |
| 开一局多人游戏 | [白鹭游戏服务器](GameServer/README.zh-CN.md) 用 Rust 宿主运行 TypeScript 玩法规则。打开两个玩家窗口和一个观战窗口，再试试断线重连。 |
| 导出小游戏 | 在 Wing 检查资源和分包，再用[微信](Wing/README.zh-CN.md#5-调试微信小游戏)或[抖音](Wing/README.zh-CN.md#51-调试抖音小游戏)官方开发者工具预览。 |
| 打包手机应用 | 为 Android、iOS 或 HarmonyOS [选择 Wing 或 RSDK](#移动应用打包)。 |
| 迁移白鹭 5 或 Cocos Creator 3.8 游戏 | 先在 [npm](https://www.npmjs.com/package/@egret/migrate/v/1.7.1) 确认 1.7.1 可用。[Cocos Creator 工程](tools/egret-migrate/COCOS.zh-CN.md) 需备好源码和网页构建。然后在 2D 游戏的工程文件夹里运行 [`npx --yes @egret/migrate@1.7.1 auto`](tools/egret-migrate/README.zh-CN.md#用一条命令重写整个游戏)。由你电脑上的编程 Agent 把它重写成白鹭 7 工程，工具逐屏对照新旧两版。[Agent 技能包 ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/migrate-v1.7.1/egret-migrate-skill-1.7.1.zip) |

## 移动应用打包

| 游戏需求 | 推荐路径 |
| --- | --- |
| 发布 Wing 游戏 | 在「发布与测试 → 移动应用」中选择默认的[原生发行](knowledge-base/Cns/docs/wing-mobile-builds.md)。使用配套 [RSDK](#白鹭原生打包方案-rsdk) 运行游戏入口、资源和数据表。在各端验证光影、音频和操作。 |
| 离线游戏依赖浏览器接口 | 选择「H5 快速打包」导出开发工具工程。Android 使用 WebView，iOS 使用 WKWebView，HarmonyOS 使用 ArkWeb。应用会阻止外部请求。 |

浏览器可以直接导出工程 ZIP，无需签名凭据。桌面版 Wing 会在构建前检查本机工具与签名材料。要在 Android Studio、Xcode 或 DevEco Studio 中同步游戏内容，可调用 [`egret-wing mobile sync`](knowledge-base/Cns/docs/wing-mobile-builds.md#从开发工具调用-wing)。

## 白鹭原生打包方案 RSDK

先试试[构建工具包](knowledge-base/Cns/docs/rsdk-developer-preview.md)中的**风旗**示例。各平台套件都包含游戏和平台源码。准备对应的构建工具与签名凭据后，即可构建 [Android APK 或 AAB](knowledge-base/Cns/docs/android-project-player.md)、[iOS 应用](runtime-sdk/ios/README.zh-CN.md)或 [HarmonyOS HAP](runtime-sdk/harmonyos/README.zh-CN.md)。

Wing 1.10.0 默认使用引擎 7.7.0。使用该引擎的项目请选用 [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1)。Wing 1.9.0 模板配套 [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1) 和 [Engine 7.6.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.6.0)。原生移动打包前，请在[发行列表](https://github.com/cnedwin/Egret_rebuild/releases)核对所用工具版本。Wing 1.8.0 和 1.8.1 的默认引擎 7.5.0 请保留 [RSDK 1.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.0)。Wing 1.7.0 项目请保留引擎 7.4.0 和 [RSDK 1.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.1)。引擎 7.3.2 和 7.3.1 分别配套 [RSDK 1.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.0) 和 [RSDK 1.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.1.1)。

**下载平台源码套件（引擎 7.7.0）** · [Android ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/rsdk-v1.4.1/egret-rsdk-android-1.4.1.zip) · [iOS ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/rsdk-v1.4.1/egret-rsdk-ios-1.4.1.zip) · [HarmonyOS ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/rsdk-v1.4.1/egret-rsdk-harmonyos-1.4.1.zip)

已有游戏可以通过[可移植游戏入口](knowledge-base/Cns/docs/native-portable-project.md)复用玩法逻辑和资源。请对照[渲染能力与设备实测记录](knowledge-base/Cns/docs/rsdk-native-full-runtime.md)核对用到的效果，按目标平台适配依赖浏览器的接口。

## 发行版本与更新记录

各产品独立发行。主干可能先列出版本号，再提供下载。使用下表中的链接前，请先在[发行列表](https://github.com/cnedwin/Egret_rebuild/releases)或 npm 核对版本。白鹭桌面播放器为未签名原型。

| 发行版 | npm | 版本要点 |
| --- | --- | --- |
| [白鹭引擎 7.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.7.0) | [`@egret/engine`](https://www.npmjs.com/package/@egret/engine/v/7.7.0) | [边走边换装](knowledge-base/Cns/docs/world3d-assembly.md)、[按区块寻路](knowledge-base/Cns/docs/world3d-navigation-tiles.md)，用[过场演出](knowledge-base/Cns/docs/world3d-cutscene.md)串起剧情。 |
| [Egret Wing 1.10.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.10.0) | [`@egret/wing`](https://www.npmjs.com/package/@egret/wing/v/1.10.0) | 12 款模板使用引擎 7.7.0 的标准 Studio 版本。3D 场景与 2D 界面共用一份引擎。旧工程保留锁定版本。Windows 完整安装包内置 EGS 0.8.5，npm 和 GitHub Packages 包均不含原生服务端。 |
| [龙骨 7.1.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/bones-v7.1.2) | [`@egret/bones`](https://www.npmjs.com/package/@egret/bones/v/7.1.2) | 可独立播放骨骼动画，也可通过 Mesh2D 挂载。安装指南已更新为搭配白鹭引擎 7.4.0。 |
| [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1) | [`@egret/rsdk`](https://www.npmjs.com/package/@egret/rsdk/v/1.4.1) · [`@egret/rsdk-build-tools`](https://www.npmjs.com/package/@egret/rsdk-build-tools/v/1.4.1) | 引擎 7.7.0 配套的 Android、iOS 和 HarmonyOS 源码套件。用 `createRegionHandoff3D` 异步准备和切换场景区域。Wing 原生适配层会报告哪些效果需要简化。 |
| [白鹭桌面播放器 0.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.3.0) | — | Windows x64、Linux x64 和 Apple 芯片 Mac 的未签名原型。World3D 场景可选用 [WebGPU](knowledge-base/Cns/docs/world3d-pc-webgpu.md)。通过[播放器控制命令](runtime-sdk/desktop/README.zh-CN.md#控制开发版播放器)可逐帧调试和截图。使用 Studio 7.7.0 时请选择 [Wing 1.10.0 完整源码](https://github.com/cnedwin/Egret_rebuild/tree/wing-v1.10.0)。播放器标签仍内置 Studio 7.6.0。运行 `node runtime-sdk/desktop/release.mjs source`，核对宿主源码摘要与 `desktop-host.json` 一致。Wing 1.9.0 和引擎 7.6.0 继续用 [0.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.1)，Wing 1.8.x 用 [0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0)，Wing 1.7.0 用 [0.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.1.1)。 |
| [白鹭游戏服务器（EGS）0.8.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.5) | [`@egret/egs`](https://www.npmjs.com/package/@egret/egs/v/0.8.5) · [`@egret/egs-client`](https://www.npmjs.com/package/@egret/egs-client/v/0.8.5) | 固定桌号可连续开局，裁判不占座。支持跨主机调度、备用入口重连和集群监控。客户端和新工程使用引擎 7.7.0。引擎 7.6.0 项目请保留客户端 0.8.4。[安装与升级](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.5/GameServer/release/README.zh-CN.md) |
| [Egret Migrate 1.7.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.7.1) | [`@egret/migrate`](https://www.npmjs.com/package/@egret/migrate/v/1.7.1) | 一条 `auto` 命令，由你电脑上的编程 Agent 把整款白鹭 5 或 Cocos Creator 3.8 的 2D 游戏重写成白鹭 7 工程。改过以后用 `guard` 核对，用 `web` 做出可以放到网站上的文件夹。新工程默认使用引擎 7.7.0。Cocos Creator 的 3D 模型和 Spine 动画还不支持。 |

[全部发行版](https://github.com/cnedwin/Egret_rebuild/releases) · [下载与校验](knowledge-base/Cns/docs/release-archives.md) · [npm](https://www.npmjs.com/package/@egret/engine) · [GitHub Packages](https://github.com/cnedwin?tab=packages&repo_name=Egret_rebuild)

[更新日志](knowledge-base/Cns/CHANGELOG.md) · [English changelog](knowledge-base/en/CHANGELOG.md) · [早期预览版记录](https://github.com/cnedwin/Egret_rebuild/blob/ab2527359e475f2f24f6758538d925abcce53846/README.md)

## 参与社区

从 [Issues](https://github.com/cnedwin/Egret_rebuild/issues) 或[项目看板](https://github.com/users/cnedwin/projects/2)选择任务。[贡献指南](CONTRIBUTING.zh-CN.md)介绍了如何提交代码、示例、真机记录和翻译。

### 参与引擎开发

安装[所需工具](knowledge-base/Cns/docs/getting-started.md)后，用 Node.js 26.7.0 和 pnpm 11.25.0 在克隆的仓库根目录运行以下命令。

```sh
pnpm setup:dev
pnpm check:quick
pnpm example:browser
```

## 创始人寄语

我是白鹭引擎的创始人 Edwin，从 2013 年底开始和 WanderWang 一起创建了 Egret Labs 和 Egret Engine 项目。历经 12 年的发展，最终因为种种原因失败了。

多年以后，时代变迁，技术革新，依然有很多开发者在鼓励我们。我希望借助 AI 和社区的力量，重建这个游戏引擎。

## 许可与来源

第一方代码与文档采用 [Apache-2.0](LICENSE)。第三方库、字体、动画运行库和示例保留各自许可条件。详见 [NOTICE](NOTICE) 和[来源鸣谢](ACKNOWLEDGEMENTS.zh-CN.md)。
