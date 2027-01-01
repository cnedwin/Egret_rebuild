# Egret Engine 7 · Community Rebuild

English · [简体中文](README.zh-CN.md)

<p align="center">
  <a href="Wing/public/brand/png/egret7-horizontal-en.png#gh-light-mode-only"><img src="Wing/public/brand/png/egret7-horizontal-en.png" width="420" alt="Egret Engine 7"></a>
  <a href="Wing/public/brand/png/egret7-horizontal-en-reverse.png#gh-dark-mode-only"><img src="Wing/public/brand/png/egret7-horizontal-en-reverse.png" width="420" alt="Egret Engine 7"></a>
</p>

**Build 2D and 3D games in TypeScript.** Egret Engine 7 brings skeletal animation, interactive UI and 3D worlds into the same scene. Play in the browser with WebGPU or WebGL2, then build native apps with [Egret Runtime SDK](#egret-runtime-sdk-rsdk).

**[Play the games](https://cnedwin.github.io/PortedGamesEgret/?lang=en)** · [Get started](#get-started) · [Mobile apps](#mobile-apps) · [Docs](DOCUMENTATION.md) · [Downloads](#releases-and-changelog) · [Website](https://www.egret.com/english/)

Try placing the first house in a [riverside village](https://cnedwin.github.io/PortedGamesEgret/templates/management-game/) or explore [Shanhai, a 3D action RPG](https://cnedwin.github.io/PortedGamesEgret/Shanhai/?lang=en). The [game repository](https://github.com/cnedwin/PortedGamesEgret) lists the engine versions used in the showcase.

## Get started

### Start with code

With Node.js 26.7.0, create a playable brick breaker.

```sh
npm create egret@7.7.0 my-game
cd my-game
npm install
npm start
```

Open [the game](http://127.0.0.1:8000) and move the paddle with the arrow keys. In `main.mjs`, change the paddle speed from `300` to `450`, save and reload.

- **3D** · Start with `npm create egret@7.7.0 my-game -- --3d` instead of the first command. Move with the arrow keys or WASD and press Space to jump onto the platform. Collect all four stars.
- **Coding agents** · Both starters include `AGENTS.md`, `CLAUDE.md` and an offline guide. Open the project folder in your agent.
- **Download** · The [editable starter](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-first-game.zip) is a smaller example. Unzip it, run `npm install` and `npm start`, then click the gold square.

Already have a project? Run `npm install --save-exact @egret/engine@7.7.0` for modules. For a single script, choose `@egret/2d` or `@egret/3d`, or [download the browser files and licences](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.7.0/egret-browser.zip). The prebuilt scripts omit `@egret/engine/display`. For a [custom single file](knowledge-base/en/docs/release-archives.md), add `--with display`.

### Play a template in Egret Wing

Check the [release list](https://github.com/cnedwin/Egret_rebuild/releases?q=wing-v) or npm for Wing 1.10.0. If your channel does not yet offer it, use [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0) and replace the version in the install command with `1.9.0`.

- **Windows x64** · [Download the installer](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.10.0/EgretWing-Setup-1.10.0-x64.exe) with Node.js, the Rust build helper and EGS 0.8.5 for offline multiplayer. Check the [SHA-256 digest](https://github.com/cnedwin/Egret_rebuild/releases/download/wing-v1.10.0/SHA256SUMS.txt) before running the unsigned installer. An in-app update keeps the installed helper and offline host.
- **macOS or Windows with npm** · Use Node.js 26.7.0 in an empty folder. Keep optional dependencies enabled. Open the local address printed by the second command.

```sh
npm install --ignore-scripts --save-exact @egret/wing@1.10.0
npx --no-install egret-wing --no-open
```

Pick one of 12 games and play offline. You only need a coding agent for assisted edits. Open **Chat → Gameplay genes** (对话 → 玩法基因), choose **Try on a copy** (在副本试做) and let a configured coding agent change one rule. Switch between the two versions to decide which plays better. [Wing guide](Wing/README.md) · [Gameplay genes](Wing/docs/GAMEPLAY-GENES.md) · [Packages and MCP setup](Wing/npm/README.md)

## Build with Egret

| I want to… | Start here |
| --- | --- |
| Make a 2D game | [`play`](knowledge-base/en/docs/play.md) sets up the canvas and game loop. Try input, collisions and sound in the [examples](examples/README.md). |
| Combine 3D and UI | Use [`play3d`](knowledge-base/en/docs/play3d.md) for a playable scene. Explore [World3D](knowledge-base/en/docs/world3d.md) for glTF models, lighting and shadows. |
| Build menus from your own pictures | [Skin UI](knowledge-base/en/docs/skin-ui.md) has buttons, scrolling lists, windows and text boxes that look the way you draw them. Available from Engine 7.5.0. |
| Animate a character | [Pose a character in Wing](Wing/README.md#pose-a-character-and-use-it-in-a-scene), then [play the exported animation](Bones/README.md) with `@egret/bones` and Egret Mesh2D. |
| Refine a 3D asset | [Preview and edit a model in Wing](Wing/README.md#shape-and-check-a-3d-model). For eligible static GLB files, [prepare a second level of detail](knowledge-base/en/docs/world3d-offline-lod.md) for distant views. |
| Work with a coding agent | Start a game with [`create-egret`](https://www.npmjs.com/package/create-egret/v/7.7.0) or add [`@egret/guide`](https://www.npmjs.com/package/@egret/guide/v/7.7.0) to an existing project. See the [offline guide](knowledge-base/en/docs/agent-guide.md#offline-projects-without-wing), [llms.txt](llms.txt) and [first playable interaction](guide/cards/game/first-playable-world.txt). |
| Run a multiplayer match | [Egret Game Server](GameServer/README.md) runs TypeScript rules on a Rust host. Open two player views and a spectator view, then try reconnecting. |
| Export a mini game | Check assets and subpackages in Wing, then preview in the official [WeChat](Wing/README.md#5-test-a-wechat-mini-game) or [Douyin](Wing/README.md#51-test-a-douyin-mini-game) developer tools. |
| Build a mobile app | [Choose Wing or RSDK](#mobile-apps) for Android, iOS or HarmonyOS. |
| Bring over an Egret 5 or Cocos Creator 3.8 game | Check [npm](https://www.npmjs.com/package/@egret/migrate/v/1.7.1) for 1.7.1 first. [Cocos Creator projects](tools/egret-migrate/COCOS.md) need both the source and a web build. Run [`npx --yes @egret/migrate@1.7.1 auto`](tools/egret-migrate/README.md#have-a-whole-game-rewritten-with-one-command) in the folder of a 2D game. The coding agent on your computer rewrites it as an Egret 7 project, and the tool compares both games screen by screen. [Agent skill ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/migrate-v1.7.1/egret-migrate-skill-1.7.1.zip) |

## Mobile apps

| Game | Choose this route |
| --- | --- |
| Ship a Wing game | In **Publish & Test → Mobile apps** (发布与测试 → 移动应用), use the default [native build](knowledge-base/en/docs/wing-mobile-builds.md). The matching [RSDK](#egret-runtime-sdk-rsdk) runs the game entry with its assets and tables. Verify lighting, sound and controls on each platform. |
| An offline game needs browser APIs | Choose **H5 快速打包** to export an IDE project. Android uses WebView, iOS uses WKWebView and HarmonyOS uses ArkWeb. The app blocks external requests. |

The browser can export a project ZIP without signing credentials. Wing Desktop checks local tools and signing material before building. To refresh game files from Android Studio, Xcode or DevEco Studio, use [`egret-wing mobile sync`](knowledge-base/en/docs/wing-mobile-builds.md#invoke-wing-from-an-ide).

## Egret Runtime SDK (RSDK)

Start with the **Wind Pennant** example in the [build toolkit](knowledge-base/en/docs/rsdk-developer-preview.md). Each kit includes the game and platform source. Use the target toolchain and your signing credentials to build an [Android APK or AAB](knowledge-base/en/docs/android-project-player.md), an [iOS app](runtime-sdk/ios/README.md) or a [HarmonyOS HAP](runtime-sdk/harmonyos/README.md).

For Engine 7.7.0, the default in Wing 1.10.0, use [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1). For Wing 1.9.0 templates, use [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1) with [Engine 7.6.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.6.0). Check the [release list](https://github.com/cnedwin/Egret_rebuild/releases) for matching tools before building a native mobile app. Keep [RSDK 1.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.0) for Engine 7.5.0, the default in Wing 1.8.0 and 1.8.1. In Wing 1.7.0, keep Engine 7.4.0 and [RSDK 1.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.1). Use [RSDK 1.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.0) for Engine 7.3.2 and [RSDK 1.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.1.1) for 7.3.1.

**Download a source kit for Engine 7.7.0** · [Android ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/rsdk-v1.4.1/egret-rsdk-android-1.4.1.zip) · [iOS ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/rsdk-v1.4.1/egret-rsdk-ios-1.4.1.zip) · [HarmonyOS ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/rsdk-v1.4.1/egret-rsdk-harmonyos-1.4.1.zip)

For an existing game, move shared rules and assets into a [portable game entry](knowledge-base/en/docs/native-portable-project.md). Check [rendering support and device results](knowledge-base/en/docs/rsdk-native-full-runtime.md) for the effects you use, and adapt browser-specific APIs to the target host.

## Releases and changelog

Each product ships independently. Check the [release list](https://github.com/cnedwin/Egret_rebuild/releases) or npm before using the links below. The main branch can list a version before its downloads are available. Egret Desktop Player is an unsigned prototype.

| Release | npm | Highlights |
| --- | --- | --- |
| [Egret Engine 7.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.7.0) | [`@egret/engine`](https://www.npmjs.com/package/@egret/engine/v/7.7.0) | [Change outfits during a walk](knowledge-base/en/docs/world3d-assembly.md), [find paths across tiles](knowledge-base/en/docs/world3d-navigation-tiles.md) and [direct a cutscene](knowledge-base/en/docs/world3d-cutscene.md). |
| [Egret Wing 1.10.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.10.0) | [`@egret/wing`](https://www.npmjs.com/package/@egret/wing/v/1.10.0) | All 12 templates use the standard Studio build of Engine 7.7.0. A 3D scene and its 2D interface share one engine. Existing projects keep their pinned version. The full Windows installer includes EGS 0.8.5. The npm and GitHub Packages distributions omit the native host. |
| [Egret Bones 7.1.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/bones-v7.1.2) | [`@egret/bones`](https://www.npmjs.com/package/@egret/bones/v/7.1.2) | Play skeletal animations on their own or mount them with Mesh2D. The installation guide now pairs Bones with Engine 7.4.0. |
| [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1) | [`@egret/rsdk`](https://www.npmjs.com/package/@egret/rsdk/v/1.4.1) · [`@egret/rsdk-build-tools`](https://www.npmjs.com/package/@egret/rsdk-build-tools/v/1.4.1) | Android, iOS and HarmonyOS source kits for Engine 7.7.0. Use `createRegionHandoff3D` to prepare regions asynchronously and switch between them. Wing’s native adapter reports which effects need a fallback. |
| [Egret Desktop Player 0.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.3.0) | — | Unsigned prototype for Windows x64, Linux x64 and Apple silicon Macs. World3D scenes can opt into [WebGPU](knowledge-base/en/docs/world3d-pc-webgpu.md). Use the [player controls](runtime-sdk/desktop/README.md#control-a-development-player) to step through frames and capture images. Use the [full Wing 1.10.0 source tree](https://github.com/cnedwin/Egret_rebuild/tree/wing-v1.10.0) for Studio 7.7.0. The player tag still contains Studio 7.6.0. Run `node runtime-sdk/desktop/release.mjs source` and compare the host digest with `desktop-host.json`. Keep [0.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.1) with Wing 1.9.0 and Engine 7.6.0, [0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0) with Wing 1.8.x and [0.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.1.1) with Wing 1.7.0. |
| [Egret Game Server (EGS) 0.8.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.5) | [`@egret/egs`](https://www.npmjs.com/package/@egret/egs/v/0.8.5) · [`@egret/egs-client`](https://www.npmjs.com/package/@egret/egs-client/v/0.8.5) | Reuse table numbers, run a referee without a seat, place rooms across hosts, reconnect through backup endpoints and monitor capacity. The client and new projects use Engine 7.7.0. Keep client 0.8.4 for projects on Engine 7.6.0. [Install and upgrade](https://github.com/cnedwin/Egret_rebuild/blob/egs-v0.8.5/GameServer/release/README.md) |
| [Egret Migrate 1.7.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.7.1) | [`@egret/migrate`](https://www.npmjs.com/package/@egret/migrate/v/1.7.1) | One command, `auto`, rewrites a whole 2D game of Egret 5 or Cocos Creator 3.8 with the coding agent on your computer. `guard` checks the finished game after a change, and `web` makes the folder for your web site. New projects use Engine 7.7.0. Models in 3D and Spine animations of Cocos Creator are not supported yet. |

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
