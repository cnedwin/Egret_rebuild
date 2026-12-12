# 白鹭引擎 Egret Engine 7 · 社区重建

[English](README.md) · 简体中文

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Wing/public/brand/png/egret7-horizontal-zh-reverse.png">
    <img src="Wing/public/brand/png/egret7-horizontal-zh.png" width="360" alt="白鹭引擎">
  </picture>
</p>

**用 TypeScript 开发 2D 和 3D 游戏。** 白鹭引擎通过 WebGPU 和 WebGL2 在浏览器中呈现角色动画、交互界面和实时 3D 场景。你可以从 Wing 里能直接玩的模板开始，也可以自己写代码，或与 AI 编码助手一起开发。

**[在线试玩](https://cnedwin.github.io/PortedGamesEgret/)** · [快速上手](#快速上手) · [Egret Wing](Wing/README.zh-CN.md) · [原生打包](#白鹭原生打包方案-rsdk) · [文档](DOCUMENTATION.zh-CN.md) · [官网](https://www.egret.com/)

## 快速上手

**从一款游戏开始。** [下载 Windows x64 版 Wing](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.0.4/EgretWing-Setup-1.0.4-x64.exe)，或[从源码运行](Wing/README.zh-CN.md)。安装包未签名，运行前请核对 [SHA-256 校验值](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.0.4/SHA256SUMS.txt)。从 12 款模板里挑一款，复制成自己的工程，试着改一条玩法规则。想了解完整游戏的实现，可以看[展示站游戏源码](https://github.com/cnedwin/PortedGamesEgret)。 Wing 同时提供 [npm 包](https://www.npmjs.com/package/@egret/wing)和 [GitHub Packages 包](https://github.com/cnedwin/Egret_rebuild/pkgs/npm/egret-wing)。

**从代码开始。** 下载并解压[可编辑入门示例](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.2.3/egret-first-game.zip)。使用 Node.js 26.7.0，在解压目录中运行以下命令。

```sh
npm install
npm start
```

打开 [localhost:8000](http://127.0.0.1:8000)，点击金色方块。把 `main.mjs` 中的 `STEP` 从 32 改为 64 并刷新，每次移动的距离就会翻倍。

**已有项目。** 运行 `npm install @egret/engine` 安装引擎模块。需要[浏览器单文件包](knowledge-base/Cns/docs/release-archives.md)时，可选 `@egret/2d` 或 `@egret/3d`，也可以[直接下载浏览器文件与许可证](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.2.3/egret-browser.zip)。

## 用白鹭开发游戏

| 目标 | 从这里开始 |
| --- | --- |
| 制作 2D 游戏 | 用 [`play`](knowledge-base/Cns/docs/play.md) 处理精灵、绘图、文字、输入和动画，也可以直接看[示例](examples/README.zh-CN.md)。 |
| 组合 3D 场景和界面 | 用 [`play3d`](knowledge-base/Cns/docs/play3d.md) 在 World3D 中加载 glTF 模型，设置灯光、阴影并叠加 2D 界面。 |
| 自托管多人游戏 | [Egret Game Server](GameServer/README.zh-CN.md) 提供 Rust 宿主、TypeScript 玩法和 Wing 联机预览。 |
| 与 AI 编码助手协作 | 让助手从 [llms.txt](llms.txt) 查找 API、参考示例并验证玩法。 |
| 导出微信或抖音小游戏 | 按 [Wing 使用指南](Wing/README.zh-CN.md)检查首屏资源、按关卡分包并打开对应开发者工具。微信平台限制见[宿主指南](knowledge-base/Cns/docs/wechat-minigame.md)。 |
| 迁移白鹭 5 游戏 | 用 [Egret Migrate](tools/egret-migrate/README.zh-CN.md) 检查 Web 2D 工程，先找出不支持的 API 再转换。 |

## 白鹭原生打包方案 RSDK

通过[便携游戏入口](knowledge-base/Cns/docs/native-portable-project.md)在不同平台复用游戏逻辑与资源。[RSDK 构建工具包](knowledge-base/Cns/docs/rsdk-developer-preview.md)分别提供 Android、iOS 和 HarmonyOS 工程，各平台需要配套的构建工具和签名凭据。

选定平台前，请先核对[原生能力范围与设备验证记录](knowledge-base/Cns/docs/rsdk-native-full-runtime.md)。依赖浏览器的接口和部分渲染效果可能需要单独适配。

## 发行版本与更新记录

| 产品 | 版本要点 |
| --- | --- |
| [白鹭引擎 7.2.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.3) | 修复滚动条滑块拖动、相机多点触控和天气粒子计时。 |
| [Egret Wing 1.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.0.4) | 改进 Spine、图集导入和内置模板更新。12 个可玩模板均使用白鹭引擎 7.2.3。 |
| [RSDK 1.0.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.6) | 新增 WebSocket 文本读取，改进 Android 和 iOS 的消息排队处理。 |
| [白鹭游戏服务器 0.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.4.1) | [安装 CLI 和客户端](GameServer/release/README.zh-CN.md)，创建游戏并运行两局。 |
| [Egret Migrate 1.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.4) | 提供白鹭 5 Web 2D 工程检查和迁移报告。 |

五款产品独立发布，各自维护版本号。[历史更新日志](knowledge-base/Cns/CHANGELOG.md) · [English changelog](knowledge-base/en/CHANGELOG.md) · [早期预览版记录](https://github.com/cnedwin/Egret_rebuild/blob/ab2527359e475f2f24f6758538d925abcce53846/README.md)

[发布下载](https://github.com/cnedwin/Egret_rebuild/releases) · [发行归档与校验清单](knowledge-base/Cns/docs/release-archives.md) · [npm](https://www.npmjs.com/package/@egret/engine) · [GitHub Packages](https://github.com/cnedwin?tab=packages&repo_name=Egret_rebuild)

## 参与社区

先阅读[贡献指南](CONTRIBUTING.zh-CN.md)和[核心能力进度](knowledge-base/Cns/docs/core-progress.md)，再从 [Issues](https://github.com/cnedwin/Egret_rebuild/issues) 选择任务或关注[项目看板](https://github.com/users/cnedwin/projects/2)。

### 参与引擎开发

先用 Git 克隆仓库。使用 **Node.js 26.7.0** 和 **pnpm 11.25.0**，在仓库根目录运行以下命令。

```sh
pnpm setup:dev
pnpm check:quick
pnpm example:browser
```

可复制[入门示例](examples/starter/README.zh-CN.md)，浏览[示例索引](examples/README.zh-CN.md)，或按[环境上手指南](knowledge-base/Cns/docs/getting-started.md)开始贡献。

## 创始人寄语

我是白鹭引擎的创始人 Edwin，从 2013 年底开始和 WanderWang 一起创建了 Egret Labs 和 Egret Engine 项目。历经 12 年的发展，最终因为种种原因失败了。

多年以后，时代变迁，技术革新，依然有很多开发者在鼓励我们。我希望借助 AI 和社区的力量，重建这个游戏引擎。

## 许可与来源

第一方代码与文档采用 [Apache-2.0](LICENSE)。第三方库、字体、动画运行库和示例保留各自许可条件。详见 [NOTICE](NOTICE) 和[来源鸣谢](ACKNOWLEDGEMENTS.zh-CN.md)。
