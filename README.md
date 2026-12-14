# Egret Engine 7 · Community Rebuild

English · [简体中文](README.zh-CN.md)

<p align="center">
  <a href="Wing/public/brand/png/egret7-horizontal-en.png#gh-light-mode-only"><img src="Wing/public/brand/png/egret7-horizontal-en.png" width="420" alt="Egret Engine 7"></a>
  <a href="Wing/public/brand/png/egret7-horizontal-en-reverse.png#gh-dark-mode-only"><img src="Wing/public/brand/png/egret7-horizontal-en-reverse.png" width="420" alt="Egret Engine 7"></a>
</p>

**Egret Engine 7 is an open-source TypeScript engine for 2D and 3D games.** Build a scene with animated characters, a live 2D interface and a 3D world. Run it in a browser with WebGPU or WebGL2. Start from a game in Wing or add Egret to your own project.

**[Play the games](https://cnedwin.github.io/PortedGamesEgret/?lang=en)** · [Get started](#get-started) · [Mobile apps](#mobile-apps) · [Docs](DOCUMENTATION.md) · [Downloads](#releases-and-changelog) · [Website](https://www.egret.com/english/)

Try placing the first house in a [riverside village](https://cnedwin.github.io/PortedGamesEgret/templates/management-game/) or explore [Shanhai, a 3D action RPG](https://cnedwin.github.io/PortedGamesEgret/Shanhai/?lang=en). The [game repository](https://github.com/cnedwin/PortedGamesEgret) lists the engine versions used in the showcase.

## Get started

### Play a template in Egret Wing

- **Windows x64** · [Download the installer](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.0.6/EgretWing-Setup-1.0.6-x64.exe) with Node.js and the Rust build helper included. Check the [SHA-256 digest](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.0.6/SHA256SUMS.txt) before running the unsigned installer. Use the full installer to add the helper to an older installation.
- **macOS or Windows with npm** · Use Node.js 26.7.0 in an empty folder. Keep optional dependencies enabled. Open the local address printed by the second command.

```sh
npm install --ignore-scripts @egret/wing
npx --no-install egret-wing --no-open
```

Pick one of 12 games and play offline. You only need a coding agent for assisted edits. Open **Chat → Gameplay genes** (对话 → 玩法基因), choose **Try on a copy** (在副本试做) and let a configured coding agent change one rule. Switch between the two versions to decide which plays better. [Wing guide](Wing/README.md) · [Gameplay genes](Wing/docs/GAMEPLAY-GENES.md) · [Packages and MCP setup](Wing/npm/README.md)

### Start with code

Download and unzip the [editable starter](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.2.5/egret-first-game.zip). With Node.js 26.7.0, run the following in the folder containing `package.json`.

```sh
npm install
npm start
```

Open [the game](http://127.0.0.1:8000) and press **Space** or click the gold square. Change `STEP` from `32` to `64` in `main.mjs` and reload. The square now moves twice as far.

Already have a project? Run `npm install @egret/engine` for modules. For a single script, choose `@egret/2d` or `@egret/3d`, or [download the browser files and licences](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.2.5/egret-browser.zip).

## Build with Egret

| I want to… | Start here |
| --- | --- |
| Make a 2D game | [`play`](knowledge-base/en/docs/play.md) sets up the canvas and game loop. Try input, collisions and sound in the [examples](examples/README.md). |
| Combine 3D and UI | Use [`play3d`](knowledge-base/en/docs/play3d.md) for a playable scene. Explore [World3D](knowledge-base/en/docs/world3d.md) for glTF models, lighting and shadows. |
| Refine a 3D asset | [Preview and edit a model in Wing](Wing/README.md#shape-and-check-a-3d-model). For eligible static GLB files, [prepare a second level of detail](knowledge-base/en/docs/world3d-offline-lod.md) for distant views. |
| Work with a coding agent | Point it to [llms.txt](llms.txt) and the [first playable interaction](guide/cards/game/first-playable-world.txt). See [offline guidance and npm coverage](knowledge-base/en/docs/agent-guide.md#what-a-developers-agent-reads). Ask it to show what changes when the player acts. |
| Run a multiplayer match | [Egret Game Server](GameServer/README.md) runs TypeScript rules on a Rust host. Open two player views and a spectator view, then try reconnecting. |
| Export a mini game | Check assets and subpackages in Wing, then preview in the official [WeChat](Wing/README.md#5-test-a-wechat-mini-game) or [Douyin](Wing/README.md#51-test-a-douyin-mini-game) developer tools. |
| Build a mobile app | [Choose Wing or RSDK](#mobile-apps) for Android, iOS or HarmonyOS. |
| Migrate an Egret 5 game | Use [Egret Migrate](tools/egret-migrate/README.md#install-and-run) to inspect a Web 2D project, review unsupported APIs and compare the converted game with the original. |

## Mobile apps

| Game | Choose this route |
| --- | --- |
| Ship a Wing game | In **Publish & Test → Mobile apps** (发布与测试 → 移动应用), use the default [native build](knowledge-base/en/docs/wing-mobile-builds.md). The matching [RSDK](#egret-runtime-sdk-rsdk) runs the game entry with its assets and tables. Verify lighting, sound and controls on each platform. |
| An offline game needs browser APIs | Choose **H5 快速打包** to export an IDE project. Android uses WebView, iOS uses WKWebView and HarmonyOS uses ArkWeb. The app blocks external requests. |

The browser can export a project ZIP without signing credentials. Wing Desktop checks local tools and signing material before building. To refresh game files from Android Studio, Xcode or DevEco Studio, use [`egret-wing mobile sync`](knowledge-base/en/docs/wing-mobile-builds.md#invoke-wing-from-an-ide).

## Egret Runtime SDK (RSDK)

Start with the **Wind Pennant** example in the [build toolkit](knowledge-base/en/docs/rsdk-developer-preview.md). Each kit includes the game and platform source. Use the target toolchain and your signing credentials to build an [Android APK or AAB](knowledge-base/en/docs/android-project-player.md), an [iOS app](runtime-sdk/ios/README.md) or a [HarmonyOS HAP](runtime-sdk/harmonyos/README.md).

For an existing game, move shared rules and assets into a [portable game entry](knowledge-base/en/docs/native-portable-project.md). Check [rendering support and device results](knowledge-base/en/docs/rsdk-native-full-runtime.md) for the effects you use, and adapt browser-specific APIs to the target host.

## Releases and changelog

Each product has its own release cycle. Select a version to get its files.

| Release | Highlights |
| --- | --- |
| [Egret Engine 7.2.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.2.5) | World3D automatically adjusts quality based on rendering load, prioritizes nearby detail and reverses ineffective changes. |
| [Egret Wing 1.0.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.0.6) | All 12 templates use Engine 7.2.5. Export mobile app projects from the publish panel. The Windows installer backs up the previous installation before upgrading. |
| [RSDK 1.0.8](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.8) | All three source kits can generate distant levels of detail for eligible static GLB models. Compatible Android and iOS players adapt quality to target frame rates and the device’s thermal state. |
| [Egret Game Server (EGS) 0.4.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.4.2) | Start multiple game processes on one machine, check capacity and adjust the process count. [Install and upgrade](GameServer/release/README.md) |
| [Egret Migrate 1.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.1.1) | The CLI and agent skill target Engine 7.2.5 for new conversions of supported Egret 5 Web 2D games. Rebuilds keep the original engine. |

[All releases](https://github.com/cnedwin/Egret_rebuild/releases) · [Downloads and checksums](knowledge-base/en/docs/release-archives.md) · [npm](https://www.npmjs.com/package/@egret/engine) · [GitHub Packages](https://github.com/cnedwin?tab=packages&repo_name=Egret_rebuild)

[Changelog](knowledge-base/en/CHANGELOG.md) · [中文更新日志](knowledge-base/Cns/CHANGELOG.md) · [Earlier preview milestones](https://github.com/cnedwin/Egret_rebuild/blob/ab2527359e475f2f24f6758538d925abcce53846/README.md)

## Contribute

Browse [open issues](https://github.com/cnedwin/Egret_rebuild/issues) and the [project board](https://github.com/users/cnedwin/projects/2). The [contributor guide](CONTRIBUTING.md) covers code, examples, device reports and translations.

### Work on the engine

After installing the [prerequisites](knowledge-base/en/docs/getting-started.md), run these commands in the cloned repository with Node.js 26.7.0 and pnpm 11.25.0.

```sh
pnpm setup:dev
pnpm check:quick
pnpm example:browser
```

## A note from Edwin / 创始人寄语

I'm Edwin, the founder of Egret Engine. In late 2013, WanderWang and I founded Egret Labs and started the Egret Engine project. After twelve years of development, the venture ultimately failed for a variety of reasons.

Years later, as times change and technology advances, many developers continue to encourage us. I hope to rebuild this game engine with the help of AI and the community.

我是白鹭引擎的创始人 Edwin，从 2013 年底开始和 WanderWang 一起创建了 Egret Labs 和 Egret Engine 项目。历经 12 年的发展，最终因为种种原因失败了。

多年以后，时代变迁，技术革新，依然有很多开发者在鼓励我们。我希望借助 AI 和社区的力量，重建这个游戏引擎。

## License and sources

First-party code and documentation use [Apache-2.0](LICENSE). Third-party libraries, fonts, animation runtimes and examples retain their own terms. See [NOTICE](NOTICE) and [acknowledgements](ACKNOWLEDGEMENTS.md).
