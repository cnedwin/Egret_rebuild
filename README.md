# Egret Engine 7.0 · Community Rebuild

English | [简体中文](README.zh-CN.md)

**Egret Engine is an open-source TypeScript game engine for 2D, complex UI, animation and real-time 3D, built for developers and AI coding agents.** Create games for the browser with WebGPU or WebGL2, and use Egret Runtime SDK (RSDK) to bring supported game projects to native mobile applications.

[Play the games](https://cnedwin.github.io/PortedGamesEgret/) · [Get started](#get-started) · [Documentation](DOCUMENTATION.md) · [Native packaging](knowledge-base/en/docs/runtime-sdk.md) · [RSDK 1.0.1 build toolkit](knowledge-base/en/docs/rsdk-developer-preview.md) · [Egret Migrate](tools/egret-migrate/README.md) · [Roadmap and community](https://github.com/users/cnedwin/projects/2)

[GitHub Releases](https://github.com/cnedwin/Egret_rebuild/releases) · [npm](https://www.npmjs.com/package/@egret/engine) · [egret.com](https://egret.com/) (7.0 website refresh pending)

> **Releases — 30 November 2026:** [Egret Engine 7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4) and the independent [RSDK 1.0.1 source kits](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1) are published on GitHub from [#642](https://github.com/cnedwin/Egret_rebuild/pull/642). Registry versions and tags are separate; check the npm package page for availability. Main may include work beyond the released packages.

## A note from Edwin / 创始人寄语

I'm Edwin, the founder of Egret Engine. In late 2013, WanderWang and I founded Egret Labs and started the Egret Engine project. After twelve years of development, the venture ultimately failed for a variety of reasons.

Years later, as times change and technology advances, many developers continue to encourage us. I hope to rebuild this game engine with the help of AI and the community.

我是白鹭引擎的创始人 Edwin，从 2013 年底开始和 WanderWang 一起创建了 Egret Labs 和 Egret Engine 项目。历经 12 年的发展，最终因为种种原因失败了。

多年以后，时代变迁，技术革新，依然有很多开发者在鼓励我们。我希望借助 AI 和社区的力量，重建这个游戏引擎。

## What you can build

- **2D games and complex interfaces.** A display tree, sprites, Graphics, text layout, input, animation, texture atlases, a resource system and optional Spine animation. Start quickly with [`play`](knowledge-base/en/docs/play.md).
- **3D and mixed scenes.** World3D brings mesh and skeletal glTF/GLB models, PBR materials, lighting and shadows, instancing, particles and post-processing to the browser, with a 2D UI overlay. Start with [`play3d`](knowledge-base/en/docs/play3d.md).
- **AI-assisted creation.** A structured [Agent guide](llms.txt), API examples and gameplay verification help a coding agent build, launch and iterate on a playable game. An all-in-one visual creator is a future product goal.
- **Native mobile games.** RSDK uses separate script hosts and native rendering, with reusable project, resource and lifecycle contracts. See the [platform status](knowledge-base/en/docs/runtime-sdk.md) for the implemented profiles and their limits.
- **Existing Egret 5 projects.** [Egret Migrate](tools/egret-migrate/README.md) analyzes a legacy project and selects a compatible migration or native-packaging route. Selected original 5.3 games can run with their original engine modules on Android; unrestricted compatibility is not claimed.

Explore the [playable showcase](https://cnedwin.github.io/PortedGamesEgret/) and [game source repository](https://github.com/cnedwin/PortedGamesEgret) for real uses of these capabilities.

## Get started

### Use the released engine

Install the engine modules in an npm project:

```sh
npm install @egret/engine
```

For prebuilt browser bundles, choose `npm install @egret/2d` for 2D or `npm install @egret/3d` for World3D. The [browser bundle guide](knowledge-base/en/docs/single-file.md) explains their use.

With Node.js 26.7.0, extract the [editable starter](https://github.com/cnedwin/Egret_rebuild/releases/latest/download/egret-first-game.zip). In that folder, run:

```sh
npm install
npm start
```

Open `http://127.0.0.1:8000` and click the square. Change `STEP` from 32 to 64 in `main.mjs` and reload to double the distance it moves.

Alternatively, [download the browser files and licences](https://github.com/cnedwin/Egret_rebuild/releases/latest/download/egret-browser.zip). See [release archives and checksums](knowledge-base/en/docs/release-archives.md) and [public import paths](knowledge-base/en/docs/entry-points.md).

### Work on the engine

Use **Node.js 26.7.0** and **pnpm 11.25.0** from the repository root:

```sh
pnpm setup:dev
pnpm check:quick
pnpm example:browser
```

Copy the [starter](examples/starter/README.md), browse [examples](examples/README.md), or follow the [contributor setup guide](knowledge-base/en/docs/getting-started.md).

## Egret Runtime SDK (RSDK)

RSDK is the native packaging path, separate from browser exports. The shared portable game entry is designed to retain game logic, resources and ownership rules, with explicit platform capabilities. The independently versioned [RSDK 1.0.1 toolkit](knowledge-base/en/docs/rsdk-developer-preview.md) distributes three source/build kits and a verification/extraction launcher; vendor tools and signing are external.

| Target | Current implementation on main | Start here |
| --- | --- | --- |
| Android | Rust/GLES3 and trimmed V8; arm64 APK/AAB, native assets, audio, text editing, saves and bounded HTTPS/WSS. Real 2D and 3D game routes run on Fold7; opt-in transparency, fragment shaders and planar reflections have separate device evidence. | [Android player](knowledge-base/en/docs/android-project-player.md) · [Build kit](knowledge-base/en/docs/android-migration-build-kit.md) |
| iOS | JavaScriptCore, Rust and Metal; Xcode export and development-signed apps. Physical iPhone evidence includes an adapted SnowTemple game and advanced 2D controls. | [iOS build guide](runtime-sdk/ios/README.md) |
| HarmonyOS | Native JSVM, Rust/GLES3 and DevEco HAP export. Signed HAPs ran the adapted SnowTemple campaign and three Lantern Shadows act openings on Pura 70 Ultra. | [HarmonyOS build guide](runtime-sdk/harmonyos/README.md) |

The browser supports a broader feature set than each native profile today. Native high-frequency gameplay APIs ([#640](https://github.com/cnedwin/Egret_rebuild/issues/640)), instancing ([#641](https://github.com/cnedwin/Egret_rebuild/issues/641)), several advanced materials and effects, and cross-platform feature/device coverage remain roadmap work; these are not release prerequisites for 7.0.4. Native builds and device tests do not by themselves establish store publication or every-game compatibility. [Portable game contract](knowledge-base/en/docs/native-portable-project.md) · [Device evidence and status](knowledge-base/en/docs/core-progress.md) · [Mini-game export](knowledge-base/en/docs/wechat-minigame.md)

## Documentation and community

| I want to… | Start here |
| --- | --- |
| Make a 2D or 3D game | [Getting started](knowledge-base/en/docs/getting-started.md) · [2D](knowledge-base/en/docs/play.md) · [3D](knowledge-base/en/docs/play3d.md) |
| Create with an AI coding agent | [Agent entry](llms.txt) |
| Package a native game | [RSDK overview](knowledge-base/en/docs/runtime-sdk.md) · [Portable project guide](knowledge-base/en/docs/native-portable-project.md) |
| Migrate a legacy Egret project | [Egret Migrate](tools/egret-migrate/README.md) |
| Understand architecture and status | [Documentation index](DOCUMENTATION.md) · [Core progress](knowledge-base/en/docs/core-progress.md) |
| Contribute | [Contribution guide](CONTRIBUTING.md) · [Issues](https://github.com/cnedwin/Egret_rebuild/issues) · [Project board](https://github.com/users/cnedwin/projects/2) |

We welcome focused implementations, reproducible bug reports, translations, examples and independent device validation. The project board tracks work against documented acceptance criteria; implementation and hardware qualification are distinguished.

## Recent deliveries on main / 最近交付

| PR | Main change | 主要变化 |
| --- | --- | --- |
| [#635](https://github.com/cnedwin/Egret_rebuild/pull/635) · [#639](https://github.com/cnedwin/Egret_rebuild/pull/639) | Android native transparent materials, bounded custom fragment programs, planar reflection and strict network lifecycle | Android 原生透明材质、自定义片元、平面反射及有界网络生命周期 |
| [#634](https://github.com/cnedwin/Egret_rebuild/pull/634) · [#636](https://github.com/cnedwin/Egret_rebuild/pull/636) | Android real-game qualification; human Chinese text entry and listening | Android 真实游戏、真人中文输入及听感验收 |
| [#628](https://github.com/cnedwin/Egret_rebuild/pull/628) · [#630](https://github.com/cnedwin/Egret_rebuild/pull/630) | Commercial HarmonyOS device path and native game profiles | 鸿蒙商业系统真机路径与原生游戏配置 |
| [#618](https://github.com/cnedwin/Egret_rebuild/pull/618) · [#620](https://github.com/cnedwin/Egret_rebuild/pull/620) | Adapted SnowTemple iOS game and advanced native 2D | iOS 适配版风雪山神庙及高级原生 2D |
| [#626](https://github.com/cnedwin/Egret_rebuild/pull/626) | Portable Runtime SDK developer build kits | RSDK 开发者构建工具包 |
| [#612](https://github.com/cnedwin/Egret_rebuild/pull/612) · [#613](https://github.com/cnedwin/Egret_rebuild/pull/613) | UI root commit and list control improvements | UI 根提交与列表控件改进 |

[Full changelog](knowledge-base/en/CHANGELOG.md) · [中文更新日志](knowledge-base/Cns/CHANGELOG.md) · [Earlier preview milestones](https://github.com/cnedwin/Egret_rebuild/blob/ab2527359e475f2f24f6758538d925abcce53846/README.md)

## License and sources

First-party code and documentation use [Apache-2.0](LICENSE). Third-party libraries, fonts, animation runtimes and examples retain their own terms. See [NOTICE](NOTICE) and [acknowledgements](ACKNOWLEDGEMENTS.md).
