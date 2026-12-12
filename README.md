# Egret Engine 7 · Community Rebuild

English · [简体中文](README.zh-CN.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Wing/public/brand/png/egret7-horizontal-en-reverse.png">
    <img src="Wing/public/brand/png/egret7-horizontal-en.png" width="360" alt="Egret Engine">
  </picture>
</p>

**Build 2D and 3D games in TypeScript.** Egret combines animated characters, interactive UI and real-time 3D in the browser with WebGPU and WebGL2. Start from a playable template in Wing, write code directly, or work with a coding agent.

**[Play the games](https://cnedwin.github.io/PortedGamesEgret/)** · [Get started](#get-started) · [Egret Wing](Wing/README.md) · [Native packaging](#egret-runtime-sdk-rsdk) · [Documentation](DOCUMENTATION.md) · [Website](https://www.egret.com/english/)

## Get started

**Start with a game.** [Download Wing for Windows x64](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.0.5/EgretWing-Setup-1.0.5-x64.exe) or [run Wing from source](Wing/README.md). The installer is unsigned. Check its [SHA-256 digest](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.0.5/SHA256SUMS.txt) before running it. Pick one of 12 templates, make your own copy and change a rule while you play. Explore [the games behind the showcase](https://github.com/cnedwin/PortedGamesEgret) for larger projects. Wing is also available on [npm](https://www.npmjs.com/package/@egret/wing) and [GitHub Packages](https://github.com/cnedwin/Egret_rebuild/pkgs/npm/egret-wing).

**Start with code.** Download and extract the [editable starter](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.2.4/egret-first-game.zip). With Node.js 26.7.0, run these commands in the extracted directory.

```sh
npm install
npm start
```

Open [localhost:8000](http://127.0.0.1:8000) and click the gold square. Change `STEP` from 32 to 64 in `main.mjs` and reload to double the distance it moves.

**Already have a project?** Install the engine modules with `npm install @egret/engine`. For a [single browser bundle](knowledge-base/en/docs/release-archives.md), choose `@egret/2d` or `@egret/3d`, or [download the browser files and licences](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.2.4/egret-browser.zip).

## Build with Egret

| Goal | Where to start |
| --- | --- |
| Build a 2D game | [`play`](knowledge-base/en/docs/play.md) for sprites, drawing, text, input and animation. Browse the [examples](examples/README.md). |
| Combine 3D and UI | [`play3d`](knowledge-base/en/docs/play3d.md) for World3D scenes with glTF models, lights, shadows and a 2D overlay. |
| Host a multiplayer game | [Egret Game Server](GameServer/README.md) combines a Rust host, TypeScript rules and a Wing multiplayer preview. |
| Work with a coding agent | Start with [llms.txt](llms.txt) for API discovery, examples and playable checks. |
| Export a WeChat or Douyin Mini Game | Follow the [Wing guide](Wing/README.md) to check startup assets, split stages and open the target tools. See the [WeChat host guide](knowledge-base/en/docs/wechat-minigame.md) for platform limits. |
| Bring over an Egret 5 game | Run [Egret Migrate](tools/egret-migrate/README.md) on a Web 2D project to identify unsupported APIs before converting. |

## Egret Runtime SDK (RSDK)

[Prepare a portable game entry](knowledge-base/en/docs/native-portable-project.md) to share game logic and assets across native builds. The [RSDK build toolkit](knowledge-base/en/docs/rsdk-developer-preview.md) provides separate kits for Android, iOS and HarmonyOS. Each platform needs its own build tools and signing credentials.

Check [supported features and device results](knowledge-base/en/docs/rsdk-native-full-runtime.md) before choosing a target. Browser-specific APIs and rendering effects can require platform work.

## Releases and changelog

| Product | Release highlights |
| --- | --- |
| [Egret Engine 7.2.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.4) | Adds touch handoff and replay, region streaming, layered animation, contact shadows and frame diagnostics. |
| [Egret Wing 1.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.0.5) | All 12 built-in templates use Engine 7.2.4. Existing projects keep their selected engine. |
| [RSDK 1.0.7](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.7) | Retires replaced atlas images safely during native label updates. |
| [Egret Game Server 0.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.4.1) | [Install the CLI and client](GameServer/release/README.md), create a game and run two matches. |
| [Egret Migrate 1.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.4) | Project inspection and migration reports for Egret 5 Web 2D games. |

The five products are versioned independently. [Changelog archive](knowledge-base/en/CHANGELOG.md) · [中文更新日志](knowledge-base/Cns/CHANGELOG.md) · [Earlier preview milestones](https://github.com/cnedwin/Egret_rebuild/blob/ab2527359e475f2f24f6758538d925abcce53846/README.md)

[Releases](https://github.com/cnedwin/Egret_rebuild/releases) · [Archives and checksums](knowledge-base/en/docs/release-archives.md) · [npm](https://www.npmjs.com/package/@egret/engine) · [GitHub Packages](https://github.com/cnedwin?tab=packages&repo_name=Egret_rebuild)

## Contribute

Start with the [contributor guide](CONTRIBUTING.md) and [current capabilities](knowledge-base/en/docs/core-progress.md). Find an [issue](https://github.com/cnedwin/Egret_rebuild/issues) or follow the [project board](https://github.com/users/cnedwin/projects/2).

### Work on the engine

Clone this repository with Git. Use **Node.js 26.7.0** and **pnpm 11.25.0** from the repository root.

```sh
pnpm setup:dev
pnpm check:quick
pnpm example:browser
```

Copy the [starter](examples/starter/README.md), browse [examples](examples/README.md), or follow the [contributor setup guide](knowledge-base/en/docs/getting-started.md).

## A note from Edwin / 创始人寄语

I'm Edwin, the founder of Egret Engine. In late 2013, WanderWang and I founded Egret Labs and started the Egret Engine project. After twelve years of development, the venture ultimately failed for a variety of reasons.

Years later, as times change and technology advances, many developers continue to encourage us. I hope to rebuild this game engine with the help of AI and the community.

我是白鹭引擎的创始人 Edwin，从 2013 年底开始和 WanderWang 一起创建了 Egret Labs 和 Egret Engine 项目。历经 12 年的发展，最终因为种种原因失败了。

多年以后，时代变迁，技术革新，依然有很多开发者在鼓励我们。我希望借助 AI 和社区的力量，重建这个游戏引擎。

## License and sources

First-party code and documentation use [Apache-2.0](LICENSE). Third-party libraries, fonts, animation runtimes and examples retain their own terms. See [NOTICE](NOTICE) and [acknowledgements](ACKNOWLEDGEMENTS.md).
