# Egret Engine 7.0 release notes and installation

English | [简体中文](../../Cns/docs/release-archives.md)

**Availability:** [Egret Engine 7.0.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.6) and independent [RSDK 1.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.3) from [source commit `dc9bbc03`](https://github.com/cnedwin/Egret_rebuild/commit/dc9bbc039115f377434a94340444ec12519c7f12), plus upgraded unified [Egret Migrate 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.2) from [source commit `9379ddcf`](https://github.com/cnedwin/Egret_rebuild/commit/9379ddcfbb54a6c8b7335bb48af120e3ff6fe2ae) (prior [1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.1) remains available), are published on GitHub Releases on 2 December 2026 (UTC), with all 17 engine attachments, 10 RSDK attachments and 5 Egret Migrate 1.0.2 attachments verified and all four GitHub Packages (`@cnedwin/egret-browser@7.0.6`, `@cnedwin/egret-rsdk@1.0.3`, `@cnedwin/egret-rsdk-build-tools@1.0.3` and `@cnedwin/egret-migrate@1.0.2`) passing empty-consumer installation checks; the 10 matching public npm archives are verified against their release manifests for maintainer registry publication (use `7.0.5` and `1.0.2` on public npm until registry sign-in publication completes). [Egret Engine 7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5) was published from [source commit `53938274`](https://github.com/cnedwin/Egret_rebuild/commit/539382742202f4dabbf30e9400e1a7e5d63469eb) and verified across all 17 release attachments, all seven public npm packages at `latest=7.0.5`, and `@cnedwin/egret-browser@7.0.5` on GitHub Packages on 1 December 2026 (UTC). [RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) was published from [source commit `71c28af3`](https://github.com/cnedwin/Egret_rebuild/commit/71c28af3879af344e8972d10157f67c8e36d04f1) and verified on public npm and GitHub Packages. Earlier [Egret Engine 7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4), [7.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.3) and [RSDK 1.0.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1) remain available. Later main work is not included in fixed archives. [RSDK 1.0.3 toolkit](rsdk-developer-preview.md) · [Current source capability](core-progress.md)

The downloads and install commands below target [Egret Engine 7.0.6](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.6). The previous [7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5) and [7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4) releases remain available. The 2D and 3D browser files, five modular packages and editable starter come from one source commit.

| Use case | Download |
| --- | --- |
| Start with an editable 2D game | [Starter project](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret-first-game.zip) |
| Add the engine to a web page | [Browser files and licences](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret-browser.zip). For 2D, choose [`egret2d.js`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret2d.js) or [`egret2d.mjs`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret2d.mjs). For World3D, choose [`egret3d.js`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret3d.js) or [`egret3d.mjs`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret3d.mjs). |
| Import modules into an npm project | `npm install @egret/engine@7.0.6` from the npm registry, or the archives: [`@egret/engine`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret-engine-7.0.6.tgz), [`@egret/contracts`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret-contracts-7.0.6.tgz), [`@egret/runtime`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret-runtime-7.0.6.tgz), [`@egret/project`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret-project-7.0.6.tgz), [`@egret/spine`](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret-spine-7.0.6.tgz) |

The [release manifest](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/release.json) lists the source commit, file sizes and SHA-256 digests. Serve downloaded browser files from your own game directory or site. Include the licence notices from the browser archive when redistributing them.

The previous stable releases [7.0.5](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.5), [7.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4), [7.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.3) and [7.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.2) remain available. The previous candidate, [7.0.1-rc.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.1-rc.3), remains available from GitHub and by exact version on npm.

On November 22, 2026, GitHub returned 404 for the tags and release downloads of two earlier versions. For historical builds, use the [7.0.1-rc.2 source](https://github.com/cnedwin/Egret_rebuild/tree/859bd0eecdc039ffc34e89c55d5de0986bafb67c), [0.1.0-preview.1 source](https://github.com/cnedwin/Egret_rebuild/tree/51b122555503533a4064736e7cbad4934db70862) or [7.0.1-rc.1 browser-build record](https://github.com/cnedwin/Egret_rebuild/pull/367).

## What's new in 7.0.6

- **2D, Spine and WebGL2 performance & opt-in hardware sampling.** `SharedFrame2D` capture, Spine mesh publication and `WebGL2Host` hot paths eliminate per-frame JavaScript object churn, ordinal-cascade invalidations on sleeping subtrees, and batch breaks across static/animated attachments ([#667](https://github.com/cnedwin/Egret_rebuild/pull/667)). `SharedGeometry2D` now uses monomorphic TypedArray storage with lazy frozen `Array` materialization and zero-allocation internal TypedArray views, alongside an opt-in WebGL2 `'hardware'` sampling policy (`SRGB8_ALPHA8` page textures and GPU texture-unit filtering/wrapping) while preserving `'exact'` software-matched sampling by default ([#670](https://github.com/cnedwin/Egret_rebuild/pull/670)). Animation outfit previews also recover cleanly after graphics context loss ([#664](https://github.com/cnedwin/Egret_rebuild/pull/664)).
- **Complete browser bundle TypeScript declarations and archive hygiene.** `@egret/2d`, `@egret/3d`, `egret-browser.zip` and `@cnedwin/egret-browser` now ship self-contained `.d.ts` and `.ambient.d.ts` declaration files (`egret2d.d.ts`, `egret3d.d.ts`), and packed modular archives strip dangling `sourceMappingURL` trailers ([#666](https://github.com/cnedwin/Egret_rebuild/pull/666)).
- **Mini-game export, contributor onboarding and independent toolkits.** Fixes WeChat Mini Game starter export script paths, touch adapter wiring and legacy migration sound/WebSocket/tween edge cases ([#665](https://github.com/cnedwin/Egret_rebuild/pull/665)); migrates knowledge-base validation to pure Node and allows minor/patch Node 26.x and pnpm 11.x compatibility in local development while keeping exact pins in CI ([#671](https://github.com/cnedwin/Egret_rebuild/pull/671)). Independently versioned [RSDK 1.0.3](rsdk-developer-preview.md) (`rsdk-v1.0.3`) and [Egret Migrate 1.0.2](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.md) (`migrate-v1.0.2`, following `migrate-v1.0.1`, unified CLI + AI coding-agent skill & experience synthesis suite for Codex, Claude Code and WorkBuddy) are released alongside 7.0.6.

## What's new in 7.0.5

- **Shared UI and input.** Browser Play and explicit portable native hosts reuse the declarative view session, painter, clipping and activation/focus logic. Existing browser entry points remain, with new public core view/session entries and shared drag-and-drop runtime. Confirming, cancelling, scrolling, reopening and reusing a drag ghost use the same ownership rules. [Play guide](play.md) · [Native declarative views](rsdk-native-declarative-views.md)
- **World3D.** Directional cascade and point-shadow planning use the shared DOM-free planner. Custom shader and post descriptors can explicitly carry native Metal source; this does not enable Metal hooks on browsers or implicitly translate GLSL/WGSL. The built-in water material has a source identity check for the typed native renderer. Browser WebGPU and WebGL2 continue the existing render paths. [World3D guide](world3d.md) · [Shadow atlas](rsdk-native-shadow-atlas-contract.md) · [Explicit Metal hooks](rsdk-native-metal-hooks.md)
- **Native platform distribution remains separate.** The independently versioned 1.0.2 RSDK source toolkit includes the accepted native runtime profiles, bounded host services and Android adaptive rendering. The browser archives alone do not package native applications; use the [RSDK build guide](rsdk-developer-preview.md) and each host's capability report. Device results and visual/performance limitations stay separate from source-kit admission.

**Focused Windows hardware check:** installed Edge 158 on RTX 5090 Laptop completed three shared/original UI routes (8 market, 9 confirmation, 8 cached drag/cancel/merge states per backend). Six existing World3D shadow/material image comparisons were within the existing pixel limits on WebGL2 and WebGPU, with directional 1–4 cascade receiver, automatic instancing and oblique post-depth checks passing. The original World3D verifier import-map failure is retained; its explicit Play dependencies and exact six-file predicate allowlist were repaired without changing engine behavior. This is not a physical-input or frame-time qualification. [Scoped result](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/engine-705-browser-smoke-20261201.json)

## What's new in 7.0.4

- **Browser UI and rendering.** Play and World3D share more native-display controls, transformed clipping and focus verification, retained marker placement, paragraph and counter text, and opt-in frame diagnostics. WebGPU supports retained shared layers; mobile Apple WebKit can keep the displayed WebGL2 canvas stable through adaptive scene resizing. [Browser feature and hardware evidence](november-29-claude-hardware.md) · [Play guide](play.md)
- **Cross-platform native games.** The RSDK source includes Android, iOS Metal and HarmonyOS GLES3 players for the portable game contract, with skinned GLB models, retained meshes and native input, storage and bounded audio. Device coverage includes SnowTemple on iPhone and Pura 70 Ultra, and SnowTemple plus Lantern Shadows on Fold7 and Pura 70 Ultra. These are adapted game/project routes, not general browser-game binary compatibility or an exhaustive platform matrix. [Portable contract](native-portable-project.md) · [RSDK status](runtime-sdk.md) · [Android qualification](runtime-sdk-android-parity.md)
- **Android advanced World3D.** Opt-in v8 Standard alpha blending, v9 declared custom fragment hooks and v10 single planar reflection use the existing native streamed geometry path. Each has targeted physical Fold7 evidence. Arbitrary browser shaders, full Water3D, general instancing and complete post-processing are not provided by these profiles; the v8–10 opt-ins are not yet qualified on iOS or HarmonyOS. [Portable World3D](native-portable-project.md) · [Fragment profile](runtime-sdk-native-custom-fragment.md) · [Reflection](runtime-sdk-native-planar-reflection.md)
- **Native platform services.** Android's bounded native network profile adds HTTP methods and an explicit strict WSS redirect policy with local TLS and Fold7 evidence. HarmonyOS rejects strict WSS rather than silently accepting a redirect. A human on Fold7 checked native Chinese text entry and in-game listening; that evidence does not imply a complete keyboard or audio device matrix. [Network contract](native-network-production.md) · [Device and human checks](runtime-sdk-android-parity.md)

The separately versioned [RSDK 1.0.1 build toolkit](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.0.1/knowledge-base/en/docs/rsdk-developer-preview.md) has its own historical [release tag](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1) and registry packages. Installing the browser packages below alone does not package an Android, iOS or HarmonyOS application. [Native packaging guide](rsdk-developer-preview.md)

## What's new in 7.0.3

- **In-game UI.** Declarative views support scrolling and keyboard focus. Clipping and parent transforms affect hit testing and the published control bounds. Static screens can request redraws on demand. [Play guide](play.md)
- **World3D.** WebGL2 scenes can prepare standard and custom shader programs, including automatic instancing variants, before the first interactive draw. Games can restart the display loop after a long stop. [World3D guide](world3d.md)
- **Egret 5 migration.** The EraserSanGuoSha import keeps the original EUI code, EXML and Socket.IO. Two desktop clients verified five turns, settlement and the next deal against the original server. The migration guide lists the supported profiles and server limitations. [Migration guide](legacy-project-migration.md)
- **Android Runtime SDK.** The Egret 7 project player and original-engine compatibility route use separate launch profiles. On a Fold7 the original Egret 5.3.10 fixture restored its Chinese text, images and saved counter. Compatibility coverage is recorded per original module version and scenario. Build the native player from the tagged source. [Runtime SDK](runtime-sdk.md) · [Device coverage](original5-atlas-verification.md)

## What's new in 7.0.2

- **Browser 2D and Play.** Consecutive WebGPU frames can share an immutable atlas once its upload is submitted. Both shared rendering backends report actual draw calls. Games with their own mixer can pass `audio: false` to `play` or `play3d` to skip the built-in audio context and preset loading.
- **Spine content builds.** The build tools can emit a runtime manifest for Spine 4.3 JSON or binary skeletons, an atlas and its named PNG pages. Export and redistribution remain subject to the relevant licences. [Spine formats and acceptance](spine-content-ingress.md)
- **World3D.** Authors can build models from signed distance fields, apply surface materials and animate rigs. The example gallery ships 22 static meshes and keeps two live rigs. Its first interactive picture took a median of 1.68 seconds on both WebGL2 and WebGPU in low-quality, USB-served runs on one Galaxy Z Fold7. [Hardware measurements](november-browser-hardware.md)
- **Native and mini-game targets.** The Android Runtime SDK in the source tree builds signed APKs and AABs locally. Its trimmed V8/GLES3 player has Fold7 evidence for a textured racing level, 210-frame driving replay and device recovery. The WeChat exporter was exercised with a simulated `wx` environment. WeChat DevTools, a physical WeChat client and uploading still need separate verification. The Android and WeChat tools ship in the source tree. [Android SDK](https://github.com/cnedwin/Egret_rebuild/tree/v7.0.2/runtime-sdk) · [WeChat export guide](wechat-minigame.md)

## Run and edit the starter

1. Extract the [starter ZIP](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret-first-game.zip) into a new folder. Its `package.json` pins the engine archive from this release and esbuild 0.28.2.
2. With Node.js 26.7.0 and npm, run `npm install`, then `npm start`. Open `http://127.0.0.1:8000`. Click the amber square or press Space. It moves 32 stage units per action.
3. In `main.mjs`, change `STEP` from `32` to `64`, save and reload the page. The square now moves twice as far. Press Ctrl+C in the terminal to stop the local server.

## Install with npm

Stable releases use the npm `latest` tag. Candidates use `next`. Use the exact version below to pin 7.0.6 once published (7.0.5 remains verified on npm).

```sh
npm install @egret/engine
```

`@egret/engine` brings `@egret/contracts` and `@egret/runtime` of the same version. Add `@egret/project` for the project format or `@egret/spine` for Spine. To select the candidate tag explicitly, run `npm install @egret/engine@next`. To pin this version in `package.json`, run `npm install --save-exact @egret/engine@7.0.6`.

The same packages also install from GitHub Releases by archive address, without the registry for Egret's own packages:

```sh
npm install https://github.com/cnedwin/Egret_rebuild/releases/download/v7.0.6/egret-engine-7.0.6.tgz
```

npm then fetches `@egret/contracts` and `@egret/runtime` from the same release. To add project format or Spine support, run `npm install` with the corresponding `.tgz` URL in the table.

## Install the prebuilt browser scripts from npm

The five modular packages provide feature-specific imports. Two additional npm packages distribute the same prebuilt browser scripts as the 7.0.6 GitHub release for games that deploy a single file.

| Game | Install | Module entry | Script to copy |
| --- | --- | --- | --- |
| 2D game | `npm install @egret/2d@7.0.6` | `import { play } from '@egret/2d'` | `egret2d.js` |
| World3D scene and 2D UI | `npm install @egret/3d@7.0.6` | `import { play3d } from '@egret/3d'` | `egret3d.js` |

The 3D bundle includes the 2D game entry. Choose one bundle per game and keep engine objects and resource lifetimes within that instance. [HTML and ES module examples](single-file.md)

## Use one browser collection from GitHub Packages

For projects that consume GitHub Packages, `@cnedwin/egret-browser` combines the four released browser scripts in one dependency. Add `@cnedwin:registry=https://npm.pkg.github.com` to the project's `.npmrc`. This routes only the `@cnedwin` scope to GitHub. The `@egret` modules and separate browser packages keep their normal npm configuration.

```sh
npm login --scope=@cnedwin --registry=https://npm.pkg.github.com --auth-type=legacy
npm install --save-exact @cnedwin/egret-browser@7.0.6
```

GitHub requires authentication for npm downloads even when the package is public. At the password prompt, use a classic personal access token with `read:packages` from an account with access to the package. Import `play` from `@cnedwin/egret-browser` or its `/2d` entry, or import `play3d` from `@cnedwin/egret-browser/3d`. For a plain HTML page, copy one classic script from the package. [GitHub Packages installation and browser examples](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/github-browser-distribution/README.md)

## What an archive holds

Each of the five modular npm archives contains the built `dist` directory, both package READMEs, `LICENSE` and `NOTICE`. The private workspace uses version `0.0.0`. Each packed manifest carries the release version, lists its distributable files and names a licence; a package whose source manifest names none is Apache-2.0. Public entries and third-party dependencies come from the source manifest.

Each modular package is packed twice. `egret-<name>-<version>.tgz` pins its dependencies on other Egret packages to URLs in the same release. `npm-egret-<name>-<version>.tgz`, the archive published to the registry, names them by the same version. The two hold the same files; only `package.json` differs. `release.json` records the size and SHA-256 of both, and the tag used when first publishing the registry archives.

## Make a release

Create and push a `v<version>` tag on the commit to distribute. The release workflow reads that tag, builds the tagged commit, and uses the same version for the browser files, package archives and starter. GitHub marks versions with a prerelease suffix as prereleases.

Once the GitHub release is published, download `release.json` and the five `npm-*.tgz` archives into a new directory, and run `node tools/publish-registry.mjs --release <directory>` with an npm login that may publish to `@egret`. It holds each archive to `release.json`, publishes the packages in dependency order under `next`, or `latest` for a version without a prerelease suffix, and reads each package's integrity back from the registry. A package already on the registry with the same bytes is left as it is, so the command can be run again after an interruption. `--dry-run` shows what npm would send. For `7.0.1-rc.3`, the `latest` tag was moved separately after publication.

For npm staged publishing, first check the release manifest, then run `npm stage publish <archive> --tag latest --access public` for each verified `npm-*.tgz` in dependency order. After approval on npm, read back `dist.integrity` and `dist-tags` for every public package and install by name in an empty project. Use `--tag next` when staging a candidate.

To rehearse packaging and installation of the five npm archives locally, run the following commands.

```sh
node tools/build.mjs
node tools/pack-release.mjs --version 7.0.6 --out ../release
node tools/verify-release.mjs --version 7.0.6 --archives ../release
node tools/publish-registry.mjs --release ../release --dry-run
```

The install check uses a second set of archives with local file URLs so it can run before publication. It also installs the five registry archives together into a second project, where each finds the others by version. npm downloads third-party dependencies, and the check compares the package payloads against the release archives.

## Package the browser distributions from release assets

Maintainers download the assets from the matching GitHub release into one directory and read the SHA-256 of `release.json` from its GitHub asset record. The following command verifies the released scripts and notices and writes two npm archives. Supply a new output directory.

    node tools/pack-browser-npm.mjs --release <downloaded-release-directory> --manifest-sha256 <sha256-from-github> --out <new-directory>

The [GitHub Packages workflow](https://github.com/cnedwin/Egret_rebuild/blob/main/.github/workflows/publish-github-browser.yml) runs from `main`. Enter the published stable `tag`, its 40-character `source_commit` and the 64-character `manifest_sha256` from the GitHub asset record for `release.json`. The workflow verifies the tag, commit and manifest, adds a missing version to the repository’s package, and checks the integrity of an existing version on retry. Starting with 7.0.3, both the packer and the package guides come from that verified tag. It builds the combined archive with `--target github`, then installs the published package in an empty project. The run summary reports package visibility. Use the package settings to grant community access if the result is `private`. [Package access and visibility](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)

## Earlier engineering preview evidence

- `tests/repository/pack-release.test.mjs`: versions and addresses, the manifest, refusals, and the contents of all five archives.
- On Linux with Node 26.7.0 and npm, the archives of `0.1.0-preview.1` were installed into a clean project outside the repository, and `@egret/engine`, `@egret/engine/web/game`, `@egret/project` and `@egret/spine` were imported there.

A pre-release rehearsal installed the engine from locally addressed archives in a new Windows project. Headless Edge 157 rendered the square, advanced it by 32 stage units on a click, then by 64 on Space after editing and reloading. The archive-install check uses npm. Independent newcomer, display timing and other package managers have separate acceptance. [Handoff status](https://github.com/cnedwin/Egret_rebuild/issues/93)

[Preview.1](https://github.com/cnedwin/Egret_rebuild/tree/51b122555503533a4064736e7cbad4934db70862) was built from commit `51b12255`. The seven public downloads matched their GitHub SHA-256 digests. A fresh npm project installed the starter's engine, runtime and contracts from the release URLs. A separate installation imported the project and Spine entries and matched all five Egret packages against their tarballs. Windows Edge and Galaxy Z Fold7 Chrome rendered the same game bundles through WebGPU and WebGL2. Changing `STEP` from 32 to 64 doubled the distance observed on each device. The [handoff record](https://github.com/cnedwin/Egret_rebuild/issues/93#issuecomment-6967204747) gives the bundle sizes and the time from navigation to the observed movement, including automated input and pixel capture. Independent newcomer and network startup acceptance remain open.

## Limits

- A release cannot be changed once its tag is used: make a new version.
- An address is longer than a package name and does not take a version range; install from the registry for both. `7.0.1-rc.3` was the first version published to npm.
- `@egret/spine` needs `@esotericsoftware/spine-core` 4.3.13, which has its own licence; see the package's README.
