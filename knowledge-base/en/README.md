# Egret Engine knowledge base

English | [简体中文](../Cns/README.md)

Use this entry to find product and engineering documents for the community rebuild. [Current capabilities](docs/core-progress.md) records the reviewed source baseline and verification scope. GitHub now publishes [7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5) (previous [7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4) remains available) and independent [RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) (previous [RSDK 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1) remains available); the implementation review remains source-bound. [Release installation](docs/release-archives.md) stays version-specific; [native platform scope](docs/runtime-sdk.md) describes current source.

## Write a game

These guides cover the APIs used to make games. The later sections link engine contracts, plans, and test evidence.

| To | Read |
| --- | --- |
| Start | [**Play: a whole small game from one call**](docs/play.md) · [The engine in one file](docs/single-file.md) · [Play3D: a 3D game from one call](docs/play3d.md) · [Getting started](docs/getting-started.md) · [Browser game entry](docs/browser-game.md) · [Public imports](docs/entry-points.md) · [Egret 5 migration](docs/egret-api-migration.md) · [Release downloads and installation](docs/release-archives.md) |
| Draw and move | [Graphics](docs/graphics.md) · [The frame loop](docs/frame-loop.md) · [Pictures as textures](docs/browser-images.md) · [Camera](docs/camera-2d.md) · [Tile maps](docs/tilemap.md) · [Particles](docs/particles.md) · [Bitmap fonts](docs/bitmap-font.md) · [Blend modes](docs/blend-modes.md) · [Filters](docs/filters.md) |
| Collide, sound and control | [Actions, saves and touch controls](docs/game-kit.md) · [Collision and physics](docs/physics-2d.md) · [Sound for a 2D game](docs/audio.md) · [Video](docs/video.md) · [Gamepads](docs/gamepad.md) |
| Build in 3D | [World3D](docs/world3d.md) · [A 3D game in one call](docs/world3d-app.md) |
| Publish to a platform | [Runtime SDK: native Android/iOS/HarmonyOS](docs/runtime-sdk.md) · [Shared game entry and capability preflight](docs/rsdk-shared-game-entry.md) · [Native World3D instancing](docs/rsdk-native-instancing.md) · [Native mixed materials](docs/rsdk-native-mixed-materials.md) · [Native Full Runtime](docs/rsdk-native-full-runtime.md) · [Composable native lighting](docs/rsdk-native-composable-lighting.md) · [Composable native particles](docs/rsdk-native-composable-particles.md) · [Native IBL](docs/rsdk-native-composable-ibl.md) · [Native shadow atlas](docs/rsdk-native-shadow-atlas-contract.md) · [Native UV and billboards](docs/rsdk-native-uv-billboard-contract.md) · [Composable planar reflection](docs/rsdk-native-composable-reflection.md) · [Composable native texture samplers](docs/rsdk-native-composable-samplers.md) · [Advanced native transparency](docs/rsdk-native-advanced-transparency.md) · [Native GLSL hooks](docs/rsdk-native-glsl-hooks.md) · [Composable tiled point lights](docs/rsdk-native-composable-tiled-lights.md) · [Native sampled-depth post](docs/rsdk-native-depth-post.md) · [Native large instance groups](docs/rsdk-native-large-instances.md) · [Native ETC2 compressed textures](docs/rsdk-native-compressed-etc2.md) · [Native segmented geometry](docs/rsdk-native-segmented-geometry.md) · [Native UI alpha masks](docs/rsdk-native-alpha-mask.md) · [Native affine clips](docs/rsdk-native-affine-clip.md) · [Native two-color Spine materials](docs/rsdk-native-spine-tint.md) · [Native declarative views](docs/rsdk-native-declarative-views.md) · [Native retained layers](docs/rsdk-native-static-layers.md) · [Display-coded UI](docs/rsdk-native-coded-ui.md) · [Native offscreen painting and audio pause](docs/rsdk-native-offscreen-canvas.md) · [Native performance baseline](docs/rsdk-native-performance-baseline.md) · [Portable native projects](docs/native-portable-project.md) · [Android trimmed V8 Unicode preparation](docs/rsdk-trimmed-unicode.md) · [A browser game as a WeChat mini game](docs/wechat-minigame.md) · [Fitting a stage to a screen](docs/screen-fit.md) |
| Read an error, look up a name | [Error codes](docs/error-codes.md) · [API reference](docs/api-reference.md) · [Versions and deprecation](docs/version-and-deprecation-policy.md) |

## Start with the current project

| Question | Read |
| --- | --- |
| What can I run now? | [Core capabilities and remaining work](docs/core-progress.md) · [Playable game showcase](https://cnedwin.github.io/PortedGamesEgret/) |
| How do I use an AI coding agent or migrate a game? | [Agent guide](docs/agent-guide.md) · [Machine-readable API index](https://github.com/cnedwin/Egret_rebuild/blob/main/llms.txt) · [Legacy-project migration](docs/legacy-project-migration.md) |
| How do I contribute? | [Contribution guide](https://github.com/cnedwin/Egret_rebuild/blob/main/CONTRIBUTING.md) · [Project board](https://github.com/users/cnedwin/projects/2) |
| What should be built next? | [Engineering plan](docs/engineering-plan.md) · [M2–M4 roadmap](docs/m2-m4-delivery-plan.md) |
| What is the complete product? | [Requirements](docs/product-requirements.md) · [Components](docs/product-components.md) · [Positioning](docs/design-philosophy-and-positioning.md) |
| How does it work? | [White paper](docs/technical-white-paper.md) · [Architecture plan](docs/architecture-and-engineering-plan.md) · [Actual/future package structure](docs/engineering-architecture-and-project-structure.md) |
| What counts as delivery? | [Delivery plan](docs/delivery-plan.md) · [Changelog](CHANGELOG.md) |

## Follow a subsystem

| Area | Contracts and active plan |
| --- | --- |
| Rendering/resources | [M1](docs/m1-rendering-resource-plan.md) · [Shared rendering](docs/shared-render-profile-contract.md) · [WebGL2](docs/webgl2-executor-contract.md) · [Recovery](docs/resource-recovery-contract.md) · [Shader variant census](docs/shader-variant-census.md) |
| Content/animation | [M2](docs/m2-spine-content-plan.md) · [Build/runtime](docs/content-build-pipeline.md) · [Spine](docs/spine-content-ingress.md) · [Spine seek](docs/spine-seek.md) · [Sequence RESET](docs/sequence-reset.md) |
| UI/text/input | [M3](docs/m3-ui-text-input-plan.md) · [Managed UI](docs/ui-data-panel.md) · [Paragraphs](docs/readonly-paragraph-sdk.md) · [Fonts](docs/font-resource-generations.md) · [Effects](docs/shared-ui-effects.md) · [Hover and wheel](docs/pointer-hover.md) · [Control state](docs/ui-controls.md) · [Semantics](docs/ui-semantics.md) · [Screens to start from](docs/ui-examples.md) · [The screen stack](docs/ui-screen-stack.md) · [Testing a UI by what it says](docs/ui-testing.md) · [Gestures and drag and drop](docs/gestures.md) · [Screens as data](docs/ui-views.md) |
| Sound and video | [Sound for a 2D game](docs/audio.md) · [Video](docs/video.md) |
| Gamepads | [Gamepads](docs/gamepad.md) |
| 2D world | [Graphics](docs/graphics.md) · [Camera](docs/camera-2d.md) · [Tile maps](docs/tilemap.md) · [Particles](docs/particles.md) · [Collision and physics](docs/physics-2d.md) · [Bitmap fonts](docs/bitmap-font.md) · [Blend modes](docs/blend-modes.md) · [Filters](docs/filters.md) |
| Runtime SDK | [Platform architecture and delivery](docs/runtime-sdk.md) · [Portable native game](docs/native-portable-project.md) · [Android release verification](docs/android-native-release-20261129.md) · [HarmonyOS host](docs/runtime-sdk-harmonyos.md) · [Android V8 profiles](docs/runtime-sdk-v8-fold7.md) |
| Mixed integration | [M4](docs/m4-core-acceptance-plan.md) · [Android scope](docs/android-device-validation.md) · [Clean consumer](docs/clean-consumer.md) |
| 3D | [Bounded 3D and 2D composition](docs/authored-scene3d.md) · [Standalone World3D](docs/world3d.md) |
| Future tools/compatibility | [Project transactions](docs/project-transaction-core-contract.md) · [AI/project interfaces](docs/ai-creation-and-engineering-interfaces.md) · [Complete migration](docs/legacy-project-migration.md) |

The [full documentation catalog](https://github.com/cnedwin/Egret_rebuild/blob/main/DOCUMENTATION.md) links lower-level contracts. Runtime entries, sources/licenses and exact verification remain in each subsystem record.

- [Shared 2D hardware results](docs/shared-2d-hardware-results.md) records native pixel, stress and paired SharedFrame2D evidence.
- [November desktop and Android GPU verification](docs/november-browser-hardware.md)
- [November 27 verification of recent merged changes](docs/november-27-claude-hardware.md)
- [November 29 verification on Windows, Fold7 and iPhone](docs/november-29-claude-hardware.md)

## Reading status and evidence

The current core is an engineering preview. The fixed desktop CPU and preparation targets in [#55](https://github.com/cnedwin/Egret_rebuild/issues/55) are met. Sparse and full-dirty pacing and GPU timing remain open. [Issues](https://github.com/cnedwin/Egret_rebuild/issues), [milestones](https://github.com/cnedwin/Egret_rebuild/milestones) and the [community board](https://github.com/users/cnedwin/projects/2) track the work packages.

Confirmed requirements and original evidence/decision/delivery registries retain their identities. English registry views are read-only translations of the authoritative Chinese records. A historical pending cutoff is read at its date, not promoted to a current project summary.

## Historical records and attribution

Use the [changelog](CHANGELOG.md), dated research archives and linked subsystem evidence for original measurements, failures, repairs and sources. The [previous knowledge-base home](https://github.com/cnedwin/Egret_rebuild/blob/f869b3733366d1fea0c71adba2cdc3ea03fe7ba1/knowledge-base/en/README.md) preserves earlier preview prose and counts; this current index does not rerun or widen them.

First-party code/documentation remains Apache-2.0. Third-party dependencies, fonts and animation content retain their notices and conditions. [Acknowledgements](https://github.com/cnedwin/Egret_rebuild/blob/main/ACKNOWLEDGEMENTS.md) and the [source ledger](https://github.com/cnedwin/Egret_rebuild/blob/main/source-origin.json) distinguish independent implementation, dependency integration, references and AI assistance.

- [Android Runtime adaptive rendering, resource and quality contract](docs/rsdk-native-adaptive-rendering.md)
