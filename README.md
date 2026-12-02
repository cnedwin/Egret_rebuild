# Egret Engine 7.0 · Community Rebuild

English | [简体中文](README.zh-CN.md)

**Egret Engine is an open-source TypeScript game engine for 2D, complex UI, animation and real-time 3D, built for developers and AI coding agents.** Create games for the browser with WebGPU or WebGL2, and use Egret Runtime SDK (RSDK) to bring supported game projects to native mobile applications.

[Play the games](https://cnedwin.github.io/PortedGamesEgret/) · [Get started](#get-started) · [Documentation](DOCUMENTATION.md) · [Native packaging](knowledge-base/en/docs/runtime-sdk.md) · [RSDK 1.0.3 build toolkit](knowledge-base/en/docs/rsdk-developer-preview.md) · [Egret Migrate 1.0.2](tools/egret-migrate/README.md) · [Roadmap and community](https://github.com/users/cnedwin/projects/2)

[GitHub Releases](https://github.com/cnedwin/Egret_rebuild/releases) · [Public npm](https://www.npmjs.com/package/@egret/engine) · [GitHub Packages](https://github.com/cnedwin?tab=packages&repo_name=Egret_rebuild)

> **Latest stable releases:** [Egret Engine 7.0.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.6) and independent [RSDK 1.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.3) are published on GitHub from [source commit `dc9bbc03`](https://github.com/cnedwin/Egret_rebuild/commit/dc9bbc039115f377434a94340444ec12519c7f12), and unified [Egret Migrate 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.2) (with full Egret 5→7 API/EUI/DragonBones/asset parity & AI agent experience synthesis CLI) is published from [source commit `9379ddcf`](https://github.com/cnedwin/Egret_rebuild/commit/9379ddcfbb54a6c8b7335bb48af120e3ff6fe2ae) on 2 December 2026 (UTC) (prior [1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.1) remains available). All 17 engine release attachments, all 10 RSDK kit/package attachments and all 5 Egret Migrate 1.0.2 attachments (including the portable `egret-migrate-skill-1.0.2.zip` for Codex, Claude Code and WorkBuddy) are verified, and all four GitHub Packages (`@cnedwin/egret-browser@7.0.6`, `@cnedwin/egret-rsdk@1.0.3`, `@cnedwin/egret-rsdk-build-tools@1.0.3` and `@cnedwin/egret-migrate@1.0.2`) passed the official empty-consumer installation checks. The matching 10 public npm archives (`@egret/*@7.0.6`, `@egret/rsdk*@1.0.3` and `@egret/migrate@1.0.2`) are verified against their release manifests for maintainer registry sign-in publication; on the public npm registry, [Egret Engine 7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5) (`53938274`) and [RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) (`71c28af3`) remain verified at `latest` from 1 December 2026 (UTC) until public registry publication completes, and earlier [7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4) and [RSDK 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1) remain available. Main may include subsequent work and is not identical to these fixed releases.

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
- **Existing Egret 5 projects.** [Egret Migrate 1.0.2](tools/egret-migrate/README.md) provides a unified CLI, AI coding-agent skill (for Codex, Claude Code and WorkBuddy), zero-config `doctor`, compiler-free `gap-report`, full Egret 5→7 API/EUI/DragonBones/particle/BMFont/TS conversion bridges, and `upgrade` experience synthesis presets to convert, verify and upgrade supported legacy Web 2D games on Egret 7 or select a native-packaging route. Selected original 5.3 games can run with their original engine modules on Android; unrestricted compatibility is not claimed.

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

RSDK is the native packaging path, separate from browser exports. The shared portable game entry is designed to retain game logic, resources and ownership rules, with explicit platform capabilities. The independently versioned [RSDK 1.0.3 toolkit](knowledge-base/en/docs/rsdk-developer-preview.md) distributes three source/build kits and a verification/extraction launcher; vendor tools and signing are external.

Install the native packaging tools from GitHub Packages (`@cnedwin/egret-rsdk-build-tools@1.0.3`) or public npm (`@egret/rsdk-build-tools@1.0.3`, `1.0.2` currently verified at `latest`):

```sh
npm install --save-exact @egret/rsdk-build-tools@1.0.3
npx --no-install egret-rsdk list
```

Follow the [build guide](knowledge-base/en/docs/rsdk-developer-preview.md) to verify and extract the platform kit, then build and sign with the vendor tools.

| Target | Current implementation on main | Start here |
| --- | --- | --- |
| Android | Rust/GLES3 and trimmed V8; arm64 APK/AAB, native assets, audio, text editing, saves and bounded 16 MiB HTTPS/WSS. Real 2D and 3D game routes run on Fold7; opt-in transparency, fragment shaders and planar reflections have separate device evidence. | [Android player](knowledge-base/en/docs/android-project-player.md) · [Build kit](knowledge-base/en/docs/android-migration-build-kit.md) |
| iOS | JavaScriptCore, Rust and Metal; Xcode export, compressed `AVAudioPlayer` playback and development-signed apps. Physical iPhone evidence includes an adapted SnowTemple game and advanced 2D controls. | [iOS build guide](runtime-sdk/ios/README.md) |
| HarmonyOS | Native JSVM, Rust/GLES3, compressed `OH_AVCodec` audio, `OH_NativeVSync` and DevEco HAP export. Signed HAPs ran the adapted SnowTemple campaign and three Lantern Shadows act openings on Pura 70 Ultra. | [HarmonyOS build guide](runtime-sdk/harmonyos/README.md) |

RSDK 1.0.3 source includes `catch_unwind` FFI panic isolation across JNI/C ABI/N-API, 16 MiB bounded HTTP/WebSocket payloads, HarmonyOS compressed audio & native VSync, persistent dynamic World3D instance VBOs, opt-in JS Inspector debugging hooks, bounded shared game entry points, PBR and shadows, environment lighting, reflections, complex native UI, cached layers and post-processing. Android also includes bounded offscreen artwork, independent game audio pause and opt-in adaptive native rendering. Selected routes have Windows and Fold7 device evidence; iOS simulator, Apple Metal checks and other platform builds are recorded separately from physical-device acceptance. Browser API coverage remains broader; arbitrary Web games are not guaranteed to export unchanged. Shared game entry ([#640](https://github.com/cnedwin/Egret_rebuild/issues/640)) and instancing ([#641](https://github.com/cnedwin/Egret_rebuild/issues/641)) have bounded implementations with broader game/device qualification still open. Store publication and full device coverage are not established. [Native core capabilities and evidence](knowledge-base/en/docs/rsdk-native-full-runtime.md) · [Portable game contract](knowledge-base/en/docs/native-portable-project.md) · [Core progress](knowledge-base/en/docs/core-progress.md) · [Mini-game export](knowledge-base/en/docs/wechat-minigame.md)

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
| [#674](https://github.com/cnedwin/Egret_rebuild/pull/674) | Egret Migrate 1.0.2: full 5→7 API/EUI/DragonBones/asset parity, TS reflection transform & Agent experience synthesis CLI | Egret Migrate 1.0.2：全量白鹭 5→7 运行时 API/EUI/龙骨/资产管线补齐、TS 反射自动转译与 Agent 体验合成 CLI |
| [#672](https://github.com/cnedwin/Egret_rebuild/pull/672) · [#673](https://github.com/cnedwin/Egret_rebuild/pull/673) | Engine 7.0.6, RSDK 1.0.3 and Egret Migrate 1.0.1 releases & Agent skill packaging | 白鹭引擎 7.0.6、RSDK 1.0.3 与 Egret Migrate 1.0.1 独立发行及 Agent 技能打包 |
| [#664](https://github.com/cnedwin/Egret_rebuild/pull/664) · [#665](https://github.com/cnedwin/Egret_rebuild/pull/665) · [#666](https://github.com/cnedwin/Egret_rebuild/pull/666) · [#667](https://github.com/cnedwin/Egret_rebuild/pull/667) · [#670](https://github.com/cnedwin/Egret_rebuild/pull/670) · [#671](https://github.com/cnedwin/Egret_rebuild/pull/671) | 2D/Spine/WebGL2 hot-path & hardware-sampling fast paths, browser `.d.ts` bundles, mini-game fixes and pure-Node KB gate | 2D／Spine／WebGL2 热路径与硬件采样快路径、单文件包 `.d.ts` 声明、小游戏修复与纯 Node 知识库门禁 |
| [#668](https://github.com/cnedwin/Egret_rebuild/pull/668) · [#669](https://github.com/cnedwin/Egret_rebuild/pull/669) | RSDK FFI `catch_unwind` resilience, 16 MiB networking, HarmonyOS compressed audio/VSync, persistent World3D instancing and JS Inspector | RSDK FFI 异常隔离、16 MiB 跨端网络、鸿蒙压缩音频与 VSync、持久实例化及 JS Inspector 调试 |
| [#661](https://github.com/cnedwin/Egret_rebuild/pull/661) · [#662](https://github.com/cnedwin/Egret_rebuild/pull/662) | RSDK 1.0.2 and Engine 7.0.5 release preparation | RSDK 1.0.2 与白鹭引擎 7.0.5 发行准备 |
| [#660](https://github.com/cnedwin/Egret_rebuild/pull/660) | Adaptive native Android rendering, direct resource transfer and diagnostics | Android 原生自适应渲染、直接资源传输与诊断 |
| [#658](https://github.com/cnedwin/Egret_rebuild/pull/658) | Android native bounded offscreen artwork and independent game audio pause | Android 原生有界离屏绘图及独立游戏音频暂停 |
| [#655](https://github.com/cnedwin/Egret_rebuild/pull/655) · [#656](https://github.com/cnedwin/Egret_rebuild/pull/656) · [#657](https://github.com/cnedwin/Egret_rebuild/pull/657) | Expand native rendering and UI profiles: shadow/sky, retained layers, shared views, scoped effects and lifecycle evidence | 扩充原生渲染与 UI：阴影、天空、驻留图层、共享视图、限定特效及生命周期证据 |
| [#649](https://github.com/cnedwin/Egret_rebuild/pull/649) · [#650](https://github.com/cnedwin/Egret_rebuild/pull/650) · [#651](https://github.com/cnedwin/Egret_rebuild/pull/651) · [#652](https://github.com/cnedwin/Egret_rebuild/pull/652) · [#653](https://github.com/cnedwin/Egret_rebuild/pull/653) · [#654](https://github.com/cnedwin/Egret_rebuild/pull/654) | Composable native PBR, shadows, lighting, reflection, post and resource profiles | 可组合原生 PBR、阴影、灯光、反射、后处理和资源配置 |
| [#644](https://github.com/cnedwin/Egret_rebuild/pull/644) · [#645](https://github.com/cnedwin/Egret_rebuild/pull/645) · [#646](https://github.com/cnedwin/Egret_rebuild/pull/646) | Shared native game entry, rigid instancing and composable material lanes | 共享原生游戏入口、刚体实例化及可组合材质通道 |
| [#642](https://github.com/cnedwin/Egret_rebuild/pull/642) | Engine 7.0.4 and RSDK 1.0.1 releases | 白鹭引擎 7.0.4 与 RSDK 1.0.1 独立发行 |
| [#634](https://github.com/cnedwin/Egret_rebuild/pull/634) · [#635](https://github.com/cnedwin/Egret_rebuild/pull/635) · [#636](https://github.com/cnedwin/Egret_rebuild/pull/636) · [#639](https://github.com/cnedwin/Egret_rebuild/pull/639) | Android native gameplay, advanced effects, networking and human interaction evidence | Android 原生玩法、高级特效、网络及真人交互证据 |
| [#618](https://github.com/cnedwin/Egret_rebuild/pull/618) · [#620](https://github.com/cnedwin/Egret_rebuild/pull/620) · [#628](https://github.com/cnedwin/Egret_rebuild/pull/628) · [#630](https://github.com/cnedwin/Egret_rebuild/pull/630) | iOS and HarmonyOS native game profiles and device evidence | iOS 与鸿蒙原生游戏配置及真机证据 |

[Full changelog](knowledge-base/en/CHANGELOG.md) · [中文更新日志](knowledge-base/Cns/CHANGELOG.md) · [Earlier preview milestones](https://github.com/cnedwin/Egret_rebuild/blob/ab2527359e475f2f24f6758538d925abcce53846/README.md)

## License and sources

First-party code and documentation use [Apache-2.0](LICENSE). Third-party libraries, fonts, animation runtimes and examples retain their own terms. See [NOTICE](NOTICE) and [acknowledgements](ACKNOWLEDGEMENTS.md).
