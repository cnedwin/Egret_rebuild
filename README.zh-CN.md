# 白鹭引擎 7.0 · 社区重建

[English](README.md) | 简体中文

**白鹭引擎是面向开发者与 AI 编码 Agent 的开源 TypeScript 游戏引擎，支持 2D、复杂 UI、动画和实时 3D。** 使用 WebGPU 或 WebGL2 创作浏览器游戏，并通过白鹭原生打包方案 Egret Runtime SDK（RSDK），将符合支持范围的游戏发布为移动端原生应用。

[试玩游戏展示站](https://cnedwin.github.io/PortedGamesEgret/) · [快速上手](#快速上手) · [文档](DOCUMENTATION.zh-CN.md) · [原生打包](knowledge-base/Cns/docs/runtime-sdk.md) · [RSDK 1.0.2 构建工具包](knowledge-base/Cns/docs/rsdk-developer-preview.md) · [Egret Migrate](tools/egret-migrate/README.zh-CN.md) · [工程路线与社区](https://github.com/users/cnedwin/projects/2)

[GitHub Releases](https://github.com/cnedwin/Egret_rebuild/releases) · [公共 npm](https://www.npmjs.com/package/@egret/engine) · [GitHub Packages](https://github.com/cnedwin?tab=packages&repo_name=Egret_rebuild)

> **最新稳定发行：** [白鹭引擎 7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5) 从 [源码提交 `53938274`](https://github.com/cnedwin/Egret_rebuild/commit/539382742202f4dabbf30e9400e1a7e5d63469eb) 发行。于 2026年12月1日（UTC）无认证空工程按包名安装，七个公共 npm 包均核验 `latest=7.0.5`，实际导入和 Sprite 冒烟检查通过，四个已安装浏览器脚本与发行文件一致；原有五个 `next` 标签及所有历史版本保持不变。`@cnedwin/egret-browser@7.0.5` 通过 GitHub Packages 官方空工程安装验证。 历史 [白鹭引擎 7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4) 和 [RSDK 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1) 于 2026 年 11 月 30 日从 [`d8de6278`](https://github.com/cnedwin/Egret_rebuild/commit/d8de6278bc4409427182c6eb4474c6d8e738221c) 同时发行并仍可获取，旧版七个公共引擎 npm 包已核验空工程安装。独立版本 [RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) 从 [源码提交 `71c28af3`](https://github.com/cnedwin/Egret_rebuild/commit/71c28af3879af344e8972d10157f67c8e36d04f1) 发行。于 2026年12月1日（UTC）无认证空工程按包名安装，核验公共 npm `@egret/rsdk` 和 `@egret/rsdk-build-tools` 的 `latest=1.0.2`，三个套件均完成校验、解包及源码校验；GitHub Packages 对应包亦通过官方空工程安装验证。 主干可能包含后续开发，不等同于固定发行产物。

## 创始人寄语

我是白鹭引擎的创始人 Edwin，从 2013 年底开始和 WanderWang 一起创建了 Egret Labs 和 Egret Engine 项目。历经 12 年的发展，最终因为种种原因失败了。

多年以后，时代变迁，技术革新，依然有很多开发者在鼓励我们。我希望借助 AI 和社区的力量，重建这个游戏引擎。

## 可以创作什么

- **2D 游戏与复杂界面。** 显示树、精灵、Graphics、文字排版、输入、动画、纹理图集、资源管理及可选 Spine 动画。通过 [`play`](knowledge-base/Cns/docs/play.md) 快速上手。
- **3D 与混合场景。** 浏览器 World3D 支持网格与骨骼 glTF／GLB 模型、PBR 材质、灯光、阴影、实例化、粒子及后处理，叠加 2D UI。通过 [`play3d`](knowledge-base/Cns/docs/play3d.md) 上手。
- **AI 辅助创作。** 结构化 [Agent 指南](llms.txt)、API 示例和玩法验证工具，帮助编码 Agent 构建、启动和迭代可玩的游戏。一体化可视化创作平台仍是后续产品目标。
- **移动原生游戏。** RSDK 使用独立脚本宿主和原生渲染，复用工程、资源和生命周期契约。[各平台状态](knowledge-base/Cns/docs/runtime-sdk.md) 明确已实现的配置及能力边界。
- **维护白鹭 5 老项目。** [Egret Migrate](tools/egret-migrate/README.zh-CN.md) 分析旧工程，选择适合的迁移或原生打包路径。部分 5.3 游戏可保留原引擎模块在 Android 运行，并非任意旧游戏均兼容。

可访问[游戏展示站](https://cnedwin.github.io/PortedGamesEgret/)和[游戏源码仓库](https://github.com/cnedwin/PortedGamesEgret)，直观体验这些能力。

## 快速上手

### 使用已发布版本

在 npm 工程中安装引擎模块：

```sh
npm install @egret/engine
```

如果希望使用现成的浏览器单文件包，2D 游戏选 `npm install @egret/2d`，World3D 选 `npm install @egret/3d`。详见[浏览器包用法](knowledge-base/Cns/docs/single-file.md)。

使用 Node.js 26.7.0，解压[可编辑入门示例](https://github.com/cnedwin/Egret_rebuild/releases/latest/download/egret-first-game.zip)，在该目录运行：

```sh
npm install
npm start
```

打开 `http://127.0.0.1:8000`，点击方块。把 `main.mjs` 中的 `STEP` 从 32 改为 64 并刷新，方块每次移动的距离就会翻倍。

也可以[下载浏览器引擎和许可证](https://github.com/cnedwin/Egret_rebuild/releases/latest/download/egret-browser.zip)。详见[发行归档与校验清单](knowledge-base/Cns/docs/release-archives.md)和[公共导入入口](knowledge-base/Cns/docs/entry-points.md)。

### 参与引擎开发

使用 **Node.js 26.7.0** 和 **pnpm 11.25.0**，在仓库根目录运行：

```sh
pnpm setup:dev
pnpm check:quick
pnpm example:browser
```

可复制[入门示例](examples/starter/README.zh-CN.md)，浏览[示例索引](examples/README.zh-CN.md)，或按[环境上手指南](knowledge-base/Cns/docs/getting-started.md)开始贡献。

## 白鹭原生打包方案 RSDK

RSDK 是区别于浏览器导出的原生打包方案。共享游戏入口旨在保留游戏逻辑、资源及所有权规则，并明确各平台能力。独立版本的 [RSDK 1.0.2 构建工具包](knowledge-base/Cns/docs/rsdk-developer-preview.md)分发三平台源码构建套件及校验／解包启动器；厂商工具与签名由开发者提供。

安装独立打包工具（会安装匹配版本的 SDK 源码包）：

```sh
npm install --save-exact @egret/rsdk-build-tools@1.0.2
npx --no-install egret-rsdk list
```

按[构建指南](knowledge-base/Cns/docs/rsdk-developer-preview.md)校验、解包平台套件，再使用对应厂商工具构建和签名。

| 平台 | 主干目前实现 | 开始使用 |
| --- | --- | --- |
| Android | Rust／GLES3 与裁剪 V8；arm64 APK/AAB、原生资源、音频、文本编辑、存档及有界 HTTPS/WSS。Fold7 已运行真实 2D、3D 游戏流程，另有可选透明材质、自定义片元及平面反射真机证据。 | [Android 播放器](knowledge-base/Cns/docs/android-project-player.md) · [构建工具包](knowledge-base/Cns/docs/android-migration-build-kit.md) |
| iOS | JavaScriptCore、Rust 与 Metal；Xcode 导出及开发签名 App。已有适配版《风雪山神庙》和高级 2D 控件实体 iPhone 证据。 | [iOS 构建指南](runtime-sdk/ios/README.zh-CN.md) |
| HarmonyOS | 原生 JSVM、Rust／GLES3 与 DevEco HAP 导出。已签名 HAP 在 Pura 70 Ultra 运行适配版《风雪山神庙》及《灯影·闹天宫》三幕开场。 | [鸿蒙构建指南](runtime-sdk/harmonyos/README.zh-CN.md) |

RSDK 1.0.2 源码包含共享游戏入口、驻留实例化、PBR 与阴影、环境光照、反射、原生复杂 UI、图层缓存和后处理；Android 还包含有界离屏绘图、独立的游戏音频暂停及可选自适应原生渲染。部分路径已在 Windows、Fold7 实测，iOS 模拟器、Apple Metal 验证及其他平台构建与实体设备验收分别记录。浏览器仍覆盖更广的 API，不承诺任意 Web 游戏无需调整即可原生打包。统一游戏入口（[#640](https://github.com/cnedwin/Egret_rebuild/issues/640)）与实例化（[#641](https://github.com/cnedwin/Egret_rebuild/issues/641)）已交付有界实现，完整设备和游戏范围的验收仍开放；应用商店发布与覆盖所有机型也未获得证明。[原生核心能力与证据](knowledge-base/Cns/docs/rsdk-native-full-runtime.md) · [原生游戏契约](knowledge-base/Cns/docs/native-portable-project.md) · [核心进度](knowledge-base/Cns/docs/core-progress.md) · [小游戏导出](knowledge-base/Cns/docs/wechat-minigame.md)

## 文档与社区

| 我想做什么 | 从这里开始 |
| --- | --- |
| 制作 2D 或 3D 游戏 | [快速上手](knowledge-base/Cns/docs/getting-started.md) · [2D](knowledge-base/Cns/docs/play.md) · [3D](knowledge-base/Cns/docs/play3d.md) |
| 用 AI 编码 Agent 创作 | [Agent 入口](llms.txt) |
| 打包原生游戏 | [RSDK 概览](knowledge-base/Cns/docs/runtime-sdk.md) · [便携工程指南](knowledge-base/Cns/docs/native-portable-project.md) |
| 迁移白鹭老项目 | [Egret Migrate](tools/egret-migrate/README.zh-CN.md) |
| 理解架构和完成度 | [文档索引](DOCUMENTATION.zh-CN.md) · [核心能力进度](knowledge-base/Cns/docs/core-progress.md) |
| 参与贡献 | [贡献指南](CONTRIBUTING.zh-CN.md) · [Issues](https://github.com/cnedwin/Egret_rebuild/issues) · [项目看板](https://github.com/users/cnedwin/projects/2) |

欢迎参与独立工作包开发、提供可复现的问题报告、翻译、示例及独立设备验证。项目看板按公开验收标准跟踪工作，区分功能实现和设备验收。

## 主干最近交付 / Recent deliveries

| PR | Main change | 主要变化 |
| --- | --- | --- |
| [#661](https://github.com/cnedwin/Egret_rebuild/pull/661) · [#662](https://github.com/cnedwin/Egret_rebuild/pull/662) | RSDK 1.0.2 and Engine 7.0.5 release preparation | RSDK 1.0.2 与白鹭引擎 7.0.5 发行准备 |
| [#660](https://github.com/cnedwin/Egret_rebuild/pull/660) | Adaptive native Android rendering, direct resource transfer and diagnostics | Android 原生自适应渲染、直接资源传输与诊断 |
| [#658](https://github.com/cnedwin/Egret_rebuild/pull/658) | Android native bounded offscreen artwork and independent game audio pause | Android 原生有界离屏绘图及独立游戏音频暂停 |
| [#655](https://github.com/cnedwin/Egret_rebuild/pull/655) · [#656](https://github.com/cnedwin/Egret_rebuild/pull/656) · [#657](https://github.com/cnedwin/Egret_rebuild/pull/657) | Expand native rendering and UI profiles: shadow/sky, retained layers, shared views, scoped effects and lifecycle evidence | 扩充原生渲染与 UI：阴影、天空、驻留图层、共享视图、限定特效及生命周期证据 |
| [#649](https://github.com/cnedwin/Egret_rebuild/pull/649) · [#650](https://github.com/cnedwin/Egret_rebuild/pull/650) · [#651](https://github.com/cnedwin/Egret_rebuild/pull/651) · [#652](https://github.com/cnedwin/Egret_rebuild/pull/652) · [#653](https://github.com/cnedwin/Egret_rebuild/pull/653) · [#654](https://github.com/cnedwin/Egret_rebuild/pull/654) | Composable native PBR, shadows, lighting, reflection, post and resource profiles | 可组合原生 PBR、阴影、灯光、反射、后处理和资源配置 |
| [#644](https://github.com/cnedwin/Egret_rebuild/pull/644) · [#645](https://github.com/cnedwin/Egret_rebuild/pull/645) · [#646](https://github.com/cnedwin/Egret_rebuild/pull/646) | Shared native game entry, rigid instancing and composable material lanes | 共享原生游戏入口、刚体实例化及可组合材质通道 |
| [#642](https://github.com/cnedwin/Egret_rebuild/pull/642) | Engine 7.0.4 and RSDK 1.0.1 releases | 白鹭引擎 7.0.4 与 RSDK 1.0.1 独立发行 |
| [#634](https://github.com/cnedwin/Egret_rebuild/pull/634) · [#635](https://github.com/cnedwin/Egret_rebuild/pull/635) · [#636](https://github.com/cnedwin/Egret_rebuild/pull/636) · [#639](https://github.com/cnedwin/Egret_rebuild/pull/639) | Android native gameplay, advanced effects, networking and human interaction evidence | Android 原生玩法、高级特效、网络及真人交互证据 |
| [#618](https://github.com/cnedwin/Egret_rebuild/pull/618) · [#620](https://github.com/cnedwin/Egret_rebuild/pull/620) · [#628](https://github.com/cnedwin/Egret_rebuild/pull/628) · [#630](https://github.com/cnedwin/Egret_rebuild/pull/630) | iOS and HarmonyOS native game profiles and device evidence | iOS 与鸿蒙原生游戏配置及真机证据 |

[完整更新日志](knowledge-base/Cns/CHANGELOG.md) · [English changelog](knowledge-base/en/CHANGELOG.md) · [早期预览里程碑](https://github.com/cnedwin/Egret_rebuild/blob/ab2527359e475f2f24f6758538d925abcce53846/README.zh-CN.md)

## 许可与来源

第一方代码与文档采用 [Apache-2.0](LICENSE)。第三方库、字体、动画运行库和示例保留各自许可条件。详见 [NOTICE](NOTICE) 和[来源鸣谢](ACKNOWLEDGEMENTS.zh-CN.md)。
