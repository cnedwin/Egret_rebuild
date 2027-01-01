# Documentation guide

English | [简体中文](DOCUMENTATION.zh-CN.md)

Choose a starting point below, or browse the full [English knowledge base](knowledge-base/en/README.md) and [中文知识库](knowledge-base/Cns/README.md).

## Current project entry

The [release table](README.md#releases-and-changelog) lists matching versions of Egret Engine, Wing, Bones, RSDK, Game Server and Migrate. Use the documentation at the tag you installed. The main branch may include unreleased features. [Release history](https://github.com/cnedwin/Egret_rebuild/releases) · [Website](https://www.egret.com/english/)

- **Try the engine in a game.** [Play the community showcase](https://cnedwin.github.io/PortedGamesEgret/?lang=en) · [Browse the game sources](https://github.com/cnedwin/PortedGamesEgret) · [Iterate and retest with 26 games](knowledge-base/en/docs/game-iteration.md)
- **Start with a template.** [Install and launch Wing](Wing/npm/README.md) · [Try a rule change on a copy](Wing/docs/GAMEPLAY-GENES.md) · [Wing guide](Wing/README.md)
- **Animate a character.** [Create and edit motions in Wing](Wing/README.md#pose-a-character-and-use-it-in-a-scene) · [Play exported clips with Egret Bones](Bones/README.md)
- **Build with code or a coding agent.** [Play](knowledge-base/en/docs/play.md) · [Play3D](knowledge-base/en/docs/play3d.md) · [Single files](knowledge-base/en/docs/single-file.md) · [Public imports](knowledge-base/en/docs/entry-points.md) · [llms.txt](llms.txt) · [Start a project and use the offline guide](knowledge-base/en/docs/agent-guide.md#offline-projects-without-wing)
- **Test multiplayer.** [Run a match](GameServer/README.md) · [Install and upgrade](GameServer/release/README.md) · [Preview in Wing](GameServer/wing/README.md)
- **Build for mobile with Wing 1.10.0.** [Choose native RSDK 1.4.1 or offline H5 and check local signing tools](knowledge-base/en/docs/wing-mobile-builds.md)
- **Build a native app.** [RSDK build toolkit](knowledge-base/en/docs/rsdk-developer-preview.md) · [Portable game entry](knowledge-base/en/docs/native-portable-project.md) · [Platform coverage](knowledge-base/en/docs/runtime-sdk.md) · [Android APK/AAB](knowledge-base/en/docs/android-project-player.md) · [Android build kit](knowledge-base/en/docs/android-migration-build-kit.md) · [iOS app and simulator](runtime-sdk/ios/README.md) · [HarmonyOS HAP](runtime-sdk/harmonyos/README.md)
- **Bring a legacy game.** [Egret Migrate CLI](tools/egret-migrate/README.md) · [Egret 5 to Android](knowledge-base/en/docs/classic-game-android.md)
- **Publish to the web or mini-game platforms.** [Browser archives and npm](knowledge-base/en/docs/release-archives.md) · [GitHub Packages browser collection](tools/github-browser-distribution/README.md) · [WeChat host](knowledge-base/en/docs/wechat-minigame.md) · [Test in WeChat](Wing/README.md#5-test-a-wechat-mini-game) · [Test in Douyin](Wing/README.md#51-test-a-douyin-mini-game)
- **Check coverage.** [Requirements and implementation](knowledge-base/en/docs/core-progress.md) · [Browser hardware verification](knowledge-base/en/docs/november-browser-hardware.md) · [Native Android game and device acceptance](knowledge-base/en/docs/runtime-sdk-android-parity.md) · [Device receipts](https://github.com/cnedwin/Egret_rebuild/tree/main/verification/devices) · [Changelog](knowledge-base/en/CHANGELOG.md)
- **Contribute.** [Environment setup](knowledge-base/en/docs/getting-started.md) · [Contribution guide](CONTRIBUTING.md) · [Engineering plan](knowledge-base/en/docs/engineering-plan.md) · [Project board](https://github.com/users/cnedwin/projects/2)

## M2–M4 architecture and community delivery

[M2–M4 architecture and community delivery](knowledge-base/en/docs/m2-m4-delivery-plan.md) · [M2](knowledge-base/en/docs/m2-spine-content-plan.md) · [M3](knowledge-base/en/docs/m3-ui-text-input-plan.md) · [M4](knowledge-base/en/docs/m4-core-acceptance-plan.md)

## Product and engineering

| Topic | Document |
| --- | --- |
| Product direction | [Positioning](knowledge-base/en/docs/design-philosophy-and-positioning.md) |
| Product direction | [Requirements](knowledge-base/en/docs/product-requirements.md) |
| Architecture | [Technical white paper](knowledge-base/en/docs/technical-white-paper.md) |
| Architecture | [System architecture](knowledge-base/en/docs/technical-architecture.md) |
| Architecture | [Rendering and runtime](knowledge-base/en/docs/rendering-engine-and-runtime.md) |
| Architecture | [Product components](knowledge-base/en/docs/product-components.md) |
| Engineering | [Engineering plan](knowledge-base/en/docs/engineering-plan.md) |
| Engineering | [Delivery and acceptance](knowledge-base/en/docs/delivery-plan.md) |
| Engineering | [Project structure](knowledge-base/en/docs/engineering-architecture-and-project-structure.md) |
| Engineering | [API design](knowledge-base/en/docs/public-api-design-and-naming.md) |
| Creation and compatibility | [AI/project interfaces](knowledge-base/en/docs/ai-creation-and-engineering-interfaces.md) |
| Creation and compatibility | [Spine support](knowledge-base/en/docs/spine-animation-support-and-acceptance.md) |
| Creation and compatibility | [Legacy migration](knowledge-base/en/docs/legacy-project-migration.md) |
| Status and participation | [Capability overview](knowledge-base/en/docs/core-progress.md) |
| Status and participation | [Changelog](knowledge-base/en/CHANGELOG.md) |
| Status and participation | [Contributing](CONTRIBUTING.md) |
| Sources | [Acknowledgements](ACKNOWLEDGEMENTS.md) |

## Subsystem reference

- [Bounded 3D and 2D composition in a shared scene](knowledge-base/en/docs/authored-scene3d.md)
- [Standalone World3D scene graph and renderers](knowledge-base/en/docs/world3d.md)
- [Fixed M1.2 performance evidence](knowledge-base/en/docs/incremental-frame-preparation-evidence.md)

- [Experimental WebGPU image residency contract](knowledge-base/en/docs/gpu-image-residency-contract.md)
- [Experimental WebGPU image residency evidence](knowledge-base/en/docs/gpu-image-residency-evidence.md)

- [Atlas import planning contract](knowledge-base/en/docs/atlas-import-plan-contract.md)
- [Atlas import planning evidence](knowledge-base/en/docs/atlas-import-plan-evidence.md)
- [Atlas import composition example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/atlas-import-playback/README.md)

- [CPU scene snapshot contract](knowledge-base/en/docs/3d-cpu-scene-contract.md)
- [CPU scene implementation evidence](knowledge-base/en/docs/3d-cpu-scene-evidence.md)
- [3D CPU foundation and future rendering boundaries](knowledge-base/en/docs/3d-foundation.md)
- [Fixed WebGPU mesh pipeline and draw contract](knowledge-base/en/docs/3d-webgpu-mesh-contract.md)
- [Fixed WebGPU mesh implementation evidence](knowledge-base/en/docs/3d-webgpu-mesh-evidence.md)
- [Reproduce the bounded B1 WebGPU checks](knowledge-base/en/docs/b1-browser-verifier.md)
- [B1 scene Host contract](knowledge-base/en/docs/b1-host-contract.md)
- [B1 scene Host verification evidence](knowledge-base/en/docs/b1-host-evidence.md)
- [Bitmap region contract](knowledge-base/en/docs/bitmap-region-contract.md)
- [Bitmap region: bounded CPU evidence](knowledge-base/en/docs/bitmap-region-evidence.md)
- [Core Framework Implementation Record](knowledge-base/en/docs/core-framework-implementation-record.md)
- [Display and Frame Execution Contract](knowledge-base/en/docs/display-and-frame-execution-contract.md)
- [Display and Frame Implementation Plan](knowledge-base/en/docs/display-and-frame-implementation-plan.md)
- [Display and Frame Implementation Record](knowledge-base/en/docs/display-and-frame-implementation-record.md)
- [Legacy MovieClip CPU conversion contract](knowledge-base/en/docs/legacy-movieclip-contract.md)
- [Legacy MovieClip CPU conversion evidence](knowledge-base/en/docs/legacy-movieclip-evidence.md)
- [Legacy RES declaration analysis](knowledge-base/en/docs/legacy-res-declarations.md)
- [Legacy RES conversion-intent contract](knowledge-base/en/docs/legacy-res-plan-contract.md)
- [Legacy RES planner CPU verification evidence](knowledge-base/en/docs/legacy-res-plan-evidence.md)
- [Project transaction core contract](knowledge-base/en/docs/project-transaction-core-contract.md)
- [Project transaction core implementation evidence](knowledge-base/en/docs/project-transaction-core-evidence.md)
- [Resource core contract: CPU acquisition and leases](knowledge-base/en/docs/resource-core-contract.md)
- [Resource core implementation record](knowledge-base/en/docs/resource-core-implementation-record.md)
- [Sequence clip CPU contract](knowledge-base/en/docs/sequence-clip-contract.md)
- [Sequence clip CPU verification evidence](knowledge-base/en/docs/sequence-clip-evidence.md)
- [Texture first-four collection: evidence boundary](knowledge-base/en/docs/texture-first-four-evidence.md)
- [WebGPU rectangle execution contract — revision 0.6](knowledge-base/en/docs/webgpu-rectangle-execution-contract.md)
- [WebGPU rectangle implementation evidence — revision 0.6](knowledge-base/en/docs/webgpu-rectangle-implementation-evidence.md)
- [WebGPU rectangle implementation plan — revision 0.6](knowledge-base/en/docs/webgpu-rectangle-implementation-plan.md)
- [Explicit-time sequence player](knowledge-base/en/docs/sequence-player-contract.md)
- [Display Coordinate Query Contract](knowledge-base/en/docs/display-coordinate-query-contract.md)
- [Display coordinate queries: bounded evidence](knowledge-base/en/docs/display-coordinate-query-evidence.md)
- [Display content bounds — bounded contract](knowledge-base/en/docs/display-content-bounds-contract.md)
- [Display content bounds: bounded evidence](knowledge-base/en/docs/display-content-bounds-evidence.md)
- [Owned textured geometry and Mesh2D: bounded contract](knowledge-base/en/docs/textured-geometry-and-mesh2d-contract.md)
- [Owned textured geometry and Mesh2D: CPU evidence](knowledge-base/en/docs/textured-geometry-and-mesh2d-evidence.md)
- [Textured profile: CPU and desktop GPU evidence](knowledge-base/en/docs/textured-profile-cpu-evidence.md)
- [Text raster T1: provider and resource contract](knowledge-base/en/docs/text-raster-t1-contract.md)
- [Text raster T1: bounded implementation evidence](knowledge-base/en/docs/text-raster-t1-evidence.md)
- [Engine-owned explicit game clock](knowledge-base/en/docs/game-clock-contract.md)
- [Explicit game clock: CPU, types and source evidence](knowledge-base/en/docs/game-clock-evidence.md)
- [Scope-owned scalar Tween](knowledge-base/en/docs/scalar-tween-contract.md)
- [Scalar Tween evidence](knowledge-base/en/docs/scalar-tween-evidence.md)
- [TextField TF1: explicit-line display and resource contract](knowledge-base/en/docs/text-field-tf1-contract.md)
- [TextField TF1: bounded CPU integration evidence](knowledge-base/en/docs/text-field-tf1-evidence.md)
- [ByteReader BR1 contract](knowledge-base/en/docs/byte-reader-br1-contract.md)
- [ByteReader BR1 verification scope](knowledge-base/en/docs/byte-reader-br1-evidence.md)
- [Display-tree scaling](knowledge-base/en/docs/display-tree-scaling.md)
- [WC1 Canvas text preview](knowledge-base/en/docs/canvas-text-wc1-canvas.md)
- [Authored rectangular display picking: HT1](knowledge-base/en/docs/display-hit-test-ht1.md)
- [Display picking application and bounded evidence](knowledge-base/en/docs/display-picking-example.md)
- [Resource acquisition groups](knowledge-base/en/docs/resource-acquisition-groups.md)
- [Experimental public scene frames and ordered UI composition](knowledge-base/en/docs/public-scene3d-contract.md)
- [Primary mouse input](knowledge-base/en/docs/primary-mouse-input-contract.md)
- [Spine import planning contract](knowledge-base/en/docs/spine-import-plan-contract.md)
- [Spine import plan: evidence and acceptance](knowledge-base/en/docs/spine-import-plan-evidence.md)
- [Scope private ownership](knowledge-base/en/docs/scope-private-ownership.md)
- [Textured scene host contract](knowledge-base/en/docs/textured-scene-host-contract.md)
- [ByteWriter BW1 contract](knowledge-base/en/docs/byte-writer-bw1-contract.md)
- [ByteWriter BW1 evidence](knowledge-base/en/docs/byte-writer-bw1-evidence.md)
- [Nine-slice geometry NS1: experimental contract](knowledge-base/en/docs/nine-slice-geometry-ns1-contract.md)
- [Nine-slice geometry NS1 actual evidence](knowledge-base/en/docs/nine-slice-geometry-ns1-evidence.md)
- [Spine mesh source-plan contract](knowledge-base/en/docs/spine-mesh-source-plan-contract.md)
- [Spine mesh source planning: F2-A evidence](knowledge-base/en/docs/spine-mesh-source-plan-evidence.md)
- [Spine linear animation source-profile contract](knowledge-base/en/docs/spine-linear-profile-contract.md)
- [Spine linear animation source-profile evidence](knowledge-base/en/docs/spine-linear-profile-evidence.md)
- [Clock-driven sequence playback](knowledge-base/en/docs/sequence-playback-contract.md)
- [Sequence playback verification](knowledge-base/en/docs/sequence-playback-evidence.md)
- [Named SpriteSheet contract — SS1](knowledge-base/en/docs/spritesheet-contract.md)
- [Named SpriteSheet verification — SS1](knowledge-base/en/docs/spritesheet-evidence.md)
- [Repository path identity and line endings](knowledge-base/en/docs/repository-identity-and-line-endings.md)
- [Repository hygiene verification — 0.45.1](knowledge-base/en/docs/repository-hygiene-evidence.md)
- [Browser PNG texture-provider contract — BIP1](knowledge-base/en/docs/browser-png-contract.md)
- [Browser PNG implementation and verification plan — BIP1](knowledge-base/en/docs/browser-png-implementation-plan.md)
- [Browser PNG native acceptance plan](knowledge-base/en/docs/browser-png-native-plan.md)
- [Browser PNG evidence and remaining acceptance — BIP1](knowledge-base/en/docs/browser-png-evidence.md)
- [Spine Core manual mesh bridge](knowledge-base/en/docs/spine-core-manual-bridge.md)
- [Spine Core manual bridge verification](knowledge-base/en/docs/spine-core-manual-bridge-evidence.md)
- [NineSliceBitmap contract](knowledge-base/en/docs/nine-slice-bitmap-contract.md)
- [NineSliceBitmap verification](knowledge-base/en/docs/nine-slice-bitmap-evidence.md)
- [NineSliceBitmap native verifier](knowledge-base/en/docs/nine-slice-bitmap-native-verifier.md)
- [Display-container batch detachment contract](knowledge-base/en/docs/container-remove-children-contract.md)
- [Batch-detachment verification](knowledge-base/en/docs/container-remove-children-evidence.md)
- [Batch-detachment native schedule](knowledge-base/en/docs/container-remove-children-native-verifier.md)
- [Direct-child index contract](knowledge-base/en/docs/container-child-index-contract.md)
- [Direct-child index verification](knowledge-base/en/docs/container-child-index-evidence.md)
- [Direct-child index implementation and remaining verification](knowledge-base/en/docs/container-child-index-implementation-plan.md)
- [Indexed child insertion contract](knowledge-base/en/docs/container-add-child-at-contract.md)
- [Indexed child insertion evidence](knowledge-base/en/docs/container-add-child-at-evidence.md)
- [Indexed child insertion implementation and remaining gates](knowledge-base/en/docs/container-add-child-at-implementation-plan.md)
- [Display anchor offsets](knowledge-base/en/docs/display-anchor-offsets-contract.md)
- [Display anchor offsets — evidence](knowledge-base/en/docs/display-anchor-offsets-evidence.md)
- [Display anchor offsets — implementation and remaining plan](knowledge-base/en/docs/display-anchor-offsets-implementation-plan.md)
- [Anchored atlas playback — contract](knowledge-base/en/docs/anchored-atlas-playback-contract.md)
- [Anchored atlas playback — evidence](knowledge-base/en/docs/anchored-atlas-playback-evidence.md)
- [Anchored atlas playback — implementation and remaining plan](knowledge-base/en/docs/anchored-atlas-playback-implementation-plan.md)
- [Bitmap buttons](knowledge-base/en/docs/bitmap-button-contract.md)
- [Bitmap buttons — verification](knowledge-base/en/docs/bitmap-button-evidence.md)
- [Bitmap buttons — engineering plan](knowledge-base/en/docs/bitmap-button-implementation-plan.md)
- [Bitmap resource-slot specification](knowledge-base/en/docs/bitmap-resource-slot-spec.md)
- [Bitmap resource-slot verification](knowledge-base/en/docs/bitmap-resource-slot-evidence.md)
- [Bitmap resource replacement composition example](examples/bitmap-resource-slot/README.md)

## Sources and maintenance

[localization.json](localization.json) lists the paired readings and their current file identities. [source-origin.json](source-origin.json) records implementation provenance. Raw experimental evidence and upstream legal originals are shared; explanatory readings are bilingual. See the [layout policy](knowledge-base/en/docs/documentation-layout.md) and [maintenance policy](knowledge-base/en/docs/knowledge-base-maintenance.md).

- [Spine content SDK / Spine 内容 SDK](knowledge-base/en/docs/spine-content-ingress.md)
