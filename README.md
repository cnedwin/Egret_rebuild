# Egret Engine 7.0 · Community Rebuild

English | [简体中文](README.zh-CN.md)

**Egret Engine 7.0 is an open-source TypeScript game engine for animated 2D games, complex UI and lightweight 3D.** Play games in a browser with WebGPU or WebGL2, or use the Egret Runtime SDK (RSDK) for native mobile packaging. Android has a release player, iOS a Metal host and signing/export path, and HarmonyOS a commercial HAP player with native JSVM, shared GLES3 rendering and a separate OpenHarmony API 20 build target.

[Play the games](https://cnedwin.github.io/PortedGamesEgret/) · [Create a game](#run-an-example) · [RSDK 1.0.1 build toolkit](knowledge-base/en/docs/rsdk-developer-preview.md) · [Native packaging: Android, iOS and HarmonyOS](knowledge-base/en/docs/native-portable-project.md) · [Android build kit](knowledge-base/en/docs/android-migration-build-kit.md) · [Documentation](DOCUMENTATION.md) · [Project board](https://github.com/users/cnedwin/projects/2)

## A note from Edwin / 创始人寄语

I'm Edwin, the founder of Egret Engine. In late 2013, WanderWang and I founded Egret Labs and started the Egret Engine project. After twelve years of development, the venture ultimately failed for a variety of reasons.

Years later, as times change and technology advances, many developers continue to encourage us. I hope to rebuild this game engine with the help of AI and the community.

我是白鹭引擎的创始人 Edwin，从 2013 年底开始和 WanderWang 一起创建了 Egret Labs 和 Egret Engine 项目。历经 12 年的发展，最终因为种种原因失败了。

多年以后，时代变迁，技术革新，依然有很多开发者在鼓励我们。我希望借助 AI 和社区的力量，重建这个游戏引擎。

## Run an example

With Node.js 26.7.0, extract the [editable starter](https://github.com/cnedwin/Egret_rebuild/releases/latest/download/egret-first-game.zip) and run `npm install`, then `npm start` in that folder. Open `http://127.0.0.1:8000` and click the square. Change `STEP` from 32 to 64 in `main.mjs` and reload to double the distance it moves.

For an existing web page, [download the browser files and licences](https://github.com/cnedwin/Egret_rebuild/releases/latest/download/egret-browser.zip) and choose the 2D or 3D engine. In an npm project, run `npm install @egret/engine` to install the public default version, or install the modules by archive URL. [7.0.4 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4) · [Installation notes and checksums](knowledge-base/en/docs/release-archives.md) · [Previous 7.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.3) · [Previous RC3 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.1-rc.3)

For a prebuilt browser bundle from npm, choose `npm install @egret/2d` for 2D or `npm install @egret/3d` for World3D. [Browser bundle guide](knowledge-base/en/docs/single-file.md)

To work on the engine itself:

Use **Node.js 26.7.0** and **pnpm 11.25.0**. Run these commands from the repository root.

    pnpm setup:dev
    pnpm check:quick
    pnpm example:browser

The [starter](examples/starter/README.md) is a small game entry point you can copy. The [setup guide](knowledge-base/en/docs/getting-started.md), [examples](examples/README.md), [public imports](knowledge-base/en/docs/entry-points.md), and [Egret 5 API migration guide](knowledge-base/en/docs/egret-api-migration.md) cover the next steps.

## Choose a development path

- **Browser games.** Use `play` for 2D or `play3d` for World3D. Both support a layered UI. The shared 2D renderer draws sprites, frame animation and optional Spine characters. World3D supports textured glTF/GLB models, lights, shadows and a UI overlay. [2D guide](knowledge-base/en/docs/play.md) · [3D guide](knowledge-base/en/docs/play3d.md) · [Graphics coverage](knowledge-base/en/docs/core-progress.md) · [Windows and Fold7 tests](knowledge-base/en/docs/november-27-claude-hardware.md)
- **Android apps with RSDK.** Export a Gradle project for arm64, run game code in trimmed V8 and render with Rust/GLES3. Generate a locally signed APK or AAB. The receiver guide covers rebuilding, comparing two releases and preserving a save across an update. The optional streamed Standard profiles add bounded transparent rendering, declared custom fragment hooks and a single planar reflection; the corresponding Fold7 fixtures do not establish general browser-game parity. [Game player](knowledge-base/en/docs/android-project-player.md) · [Advanced graphics and device coverage](knowledge-base/en/docs/native-portable-project.md) · [Packaging and handoff](knowledge-base/en/docs/android-migration-build-kit.md)
- **Existing Egret 5 games.** Use Egret Migrate to inspect the original project and select a route. Supported projects can migrate to Egret 7 on the web. Selected original 5.3 games can retain their engine modules and run in RSDK on Android. [Egret Migrate](tools/egret-migrate/README.md) · [Compatibility evidence](knowledge-base/en/docs/original5-atlas-verification.md)
- **Creating with an Agent.** Start with the API index, build a small playable loop, then run the gameplay checker against the first action and restart. The integrated visual creator remains a product goal. [Agent entry point](llms.txt) · [Product requirements](knowledge-base/en/docs/product-requirements.md)
- **Other hosts.** iOS Metal and HarmonyOS GLES3 share a game entry for textured models, four-weight skeletal animation and a 2D HUD. Games can stream a packaged model, cancel loading and keep progress in private storage. The OpenHarmony API 20 target builds an unsigned arm64 Release HAP containing the playable skinned model. An iPhone 15 Pro Max on iOS 27.2.1 ran seven development-signed fixtures. In the moving-square game, a system tap and drag moved the square, which kept its position after Home and a cold launch. On a Pura 70 Ultra running HarmonyOS 7, a signed commercial HAP completed both portable Fodder Yard encounters, defeat, restart and background recovery. [HarmonyOS device receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-yard-20261130.json). HarmonyOS also has native advanced 2D, optional lit and shadowed mixed World3D, bounded HTTPS/WSS, raster, native text editing and packaged PCM audio. Two development-signed Release games ran on Pura 70 Ultra: the full portable SnowTemple campaign and Lantern Shadows with three act openings. [Release device evidence](verification/devices/harmony-release-games-20261130.json) · [HarmonyOS guide](runtime-sdk/harmonyos/README.md). The WeChat exporter has run on a simulated wx host. [iPhone tests](knowledge-base/en/docs/iphone-safari-device-batches.md) · [Native model guide](knowledge-base/en/docs/native-portable-model.md) · [RSDK platform status](knowledge-base/en/docs/runtime-sdk.md) · [WeChat guide](knowledge-base/en/docs/wechat-minigame.md)

## Development and community

Find scoped work in the [project board](https://github.com/users/cnedwin/projects/2) or [Issues](https://github.com/cnedwin/Egret_rebuild/issues). Read the [contribution guide](CONTRIBUTING.md) before taking a task. Reproduction cases, translations, examples, and independent device validation are welcome.

## Recent deliveries / 最近交付

| PR | Main change | 主要变化 |
| --- | --- | --- |
| [#639](https://github.com/cnedwin/Egret_rebuild/pull/639) · [#635](https://github.com/cnedwin/Egret_rebuild/pull/635) | Verify native Android Standard fragment hooks, planar reflection and alpha blending | 验证 Android 原生 Standard 片元钩子、平面反射与透明混合 |
| [#634](https://github.com/cnedwin/Egret_rebuild/pull/634) · [#636](https://github.com/cnedwin/Egret_rebuild/pull/636) | Qualify two real native Android games and human text input and listening on Fold7 | Fold7 实测两款原生 Android 游戏及真人文字输入与听感 |
| [#630](https://github.com/cnedwin/Egret_rebuild/pull/630) · [#628](https://github.com/cnedwin/Egret_rebuild/pull/628) | Expand the native HarmonyOS profile and signed device evidence | 扩展鸿蒙原生配置和签名应用真机证据 |
| [#620](https://github.com/cnedwin/Egret_rebuild/pull/620) · [#618](https://github.com/cnedwin/Egret_rebuild/pull/618) | Deliver iOS native 2D effects and the portable SnowTemple campaign | 交付 iOS 原生 2D 特效及便携版《风雪山神庙》战役 |
| [#539](https://github.com/cnedwin/Egret_rebuild/pull/539) | Retain original Egret 5 login controls and system text editing in an Android Release APK | 在 Android 发行包中运行旧作原版登录、系统输入和选服界面 |
| [#537](https://github.com/cnedwin/Egret_rebuild/pull/537) · [#538](https://github.com/cnedwin/Egret_rebuild/pull/538) | Select a migration route and replay a two-player match from a real Egret 5 game | 识别旧工程迁移路径，验证双人联机旧作打完一局并重新发牌 |
| [#536](https://github.com/cnedwin/Egret_rebuild/pull/536) | Check signing identity and saved progress across a local Android upgrade | 验证 Android 本地签名包覆盖升级与读回存档 |
| [#535](https://github.com/cnedwin/Egret_rebuild/pull/535) | Check World3D native UI hit areas in a software browser at Fold7 cover-screen dimensions | 在软件浏览器用 Fold7 外屏尺寸核对 World3D 原生 UI 命中区域 |

[Full changelog](knowledge-base/en/CHANGELOG.md) · [中文更新日志](knowledge-base/Cns/CHANGELOG.md) · [Earlier preview milestones](https://github.com/cnedwin/Egret_rebuild/blob/ab2527359e475f2f24f6758538d925abcce53846/README.md)

## License and sources

First-party code and documentation use [Apache-2.0](LICENSE). Third-party libraries, fonts, animation runtimes, and examples retain their own terms. See [NOTICE](NOTICE) and [acknowledgements](ACKNOWLEDGEMENTS.md).
