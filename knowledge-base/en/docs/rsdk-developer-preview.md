# Android, iOS and HarmonyOS RSDK 1.4.1 build toolkit

English | [简体中文](../../Cns/docs/rsdk-developer-preview.md)

RSDK **1.4.1** is a separately versioned SDK and build toolkit, distributed as three platform-specific source kits. The Android kit builds an arm64 player AAR and Gradle game. The iOS kit builds a Metal app and exports a development-signed IPA. The HarmonyOS kit prepares a native ARM64 Stage application for DevEco Studio. All three include the editable **Wind Pennant** game. The kit version is independent of the Egret Engine release series. These distributions contain source, example and build tooling, not prebuilt signed apps or vendor toolchains. The earlier 0.1.0-preview.1 kit was a developer preview; its version is not a browser engine release.

## What is included in 1.4.1

If a 1.4.0 capability report flags the import of `textureStreaming3D.js` by `native-world3d-helpers.mjs`, export again with 1.4.1. The exporter checks imports even when `nativeCapabilities.required` is an empty array. Import `TextureStreamingSettings3D` from `@egret/native-world3d`. If game code imports that browser module directly, the diagnostic report flags the import as unsupported and strict mode blocks the export.

Wing exports include a copy of `wing-session.mjs`. Keep your previous export and use 1.4.1 to export to a new directory before running `runtime-sdk/examples/shared-game/prepare-browser.mjs`. The browser reference page enables Wing UI effects and draws the live 3D scene through its camera. Native players still need the full geometry, shadow and material capabilities.

All three kits use [Engine 7.7.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.7.0) sources. In `kit.json`, check `"engineVersion": "7.7.0"` and the RSDK build commit in `sourceCommit`.

Keep [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1) for Engine 7.6.0, the default in Wing 1.9.0. Keep [RSDK 1.3.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.0) for Engine 7.5.0, the default in Wing 1.8.0 and 1.8.1. Use [RSDK 1.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.1) for Engine 7.4.0, the default in Wing 1.7.0, [RSDK 1.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.2.0) for Engine 7.3.2, the default in Wing 1.6.0, and [RSDK 1.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.1.1) for Engine 7.3.1, the default in Wing 1.5.1.

Choose the kit that matches the engine selected for the project. For native mobile exports from Wing, set `EGRET_RSDK_ROOT` to the absolute path of the extracted kit for that platform. If Wing reports a version mismatch, switch kits. Keep `kit.json` unchanged.

For a world split into regions, import `createRegionHandoff3D` from `@egret/native-play3d-session` to prepare data asynchronously. Call `focus` to select regions, then `pump` each frame to limit how many preparations start and how many replacements enter the scene. When you call `invalidate` on a selected region, the current handle remains usable until its replacement attaches.

Use TypeScript 7.0.2 for the toolkit. If an existing game uses TypeScript 5.9.3, its built-in DOM types lack the WebGPU names referenced by the 3D declarations. Install `@webgpu/types@0.1.69` as a development dependency and place `/// <reference types="@webgpu/types" />` at the top of a declaration file included in the game’s compilation. This supplies types only. Keep the toolkit’s compiler unchanged.

TypeScript games can import the same effect settings as JavaScript games from this entry point, including `createTemporalAA3D` and `createAutoExposure3D`. The native Wing adapter reports `temporal-as-single-frames` for temporal anti-aliasing and `screen-effect-left-out` for unsupported screen effects. Check `renderer.info.features` to see which effects are unavailable in the current frame.

Check the player’s warnings when running a game exported from Wing. Terrain chunks can switch level of detail. A visible `MassInstances3D` uses ordinary instance groups with up to 4,096 instances per level (`mass-as-plain-instances`). A `mass-in-part` warning means the player left out the farthest instances in that level. Skin and hair use their underlying standard material (`engine-shader-base-material`). Volumetric fog falls back to distance fog (`volume-as-distance-fog`). Compare the result on the target device.

### Features carried over from 1.3.1

Native packagers resolve `@egret/engine/display` to the portable engine implementation without bundling browser pixel readers. Use `observeDisplay` to track lifecycle events. To change draw order, first call `setSortableChildren(parent, true)` on the parent, then call `setZIndex(child, 1)` on a child. Strict mobile packaging accepts the display entry and rejects browser-only imports such as `@egret/engine/web/input`. The current native players lack the render target needed for snapshots. `createRenderTexture2D` fails before pixel readback, and `cacheAsBitmap` falls back to drawing the content directly.

On Android, if a public Maven endpoint returns HTTP 403 for the V8 AAR, the build can try another listed source for the same archive. A SHA-256 mismatch stops the build.

### Features carried over from 1.3.0

- **Skin UI.** A game whose interface is made with `createSkinUi` runs as an installed app. Its buttons, lists, windows and text fields stand where they stand in the page, and a password shows as dots.
- **The whole screen.** A game that says `fit: 'expand'` or one of the `fixed` fits has the whole screen of the phone, clears the notch with `game.safe`, and goes on when its window changes.
- **The same picture.** Fills, gradients, glows and pictures that are half there mix as in a page. Frames with many more shapes fit, and long texts no longer go missing. A game runs at the frame rate that it asks for.
- **The names of a page.** `document`, canvases that the game paints itself, `fetch`, `WebSocket`, `localStorage` and the others are there, so most games need no change.
- **Sound.** On Android and iOS the pitch, speed, pan and volume of a sound change while it plays, the effects and the music that a game synthesises are heard, and paused music goes on from its place. On HarmonyOS this goes for WAV files and synthesised sounds.
- **The device.** `navigator.vibrate`, the orientation and motion events and `navigator.geolocation` work for games that use them, and the packer asks for the permissions they need.
- **Errors.** An app that cannot open its game, or whose game stops, says why.

During the 1.3.0 cycle, two complete games, rewritten from Egret 5, were checked on a Galaxy Z Fold7 and an iPhone 15 Pro Max. The HarmonyOS player was built and checked on a computer, not on a device. [Mobile and PC packages](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.4.1/knowledge-base/en/docs/wing-mobile-builds.md#2d-games-and-skin-interfaces-in-a-native-player) lists what still differs from a page.

### Features carried over from 1.2.1

GLES and Metal now show a bump as a dent on the back of a double-sided surface. Native frames preserve `invertNormalMapY` for normal maps that use the opposite green-channel direction. Direct lighting, water refraction, thin transmission and planar reflections now clamp the cosine to the range from 0 to 1 for Fresnel calculations.

The kit’s `wing-world.mjs` adapts objects that exceed native frame limits. When no approximation fits, it can omit that object and keep drawing the rest of the scene. Re-export existing games with the updated adapter to use these substitutions. Wing 1.7.0 and later include the updated adapter. Custom shader hooks that use `objectSpace` still require a browser renderer.

The shared game entry adapts to keyboard and mouse support and the text density reported by the host. All three kits include `browser-bundle.mjs` to prepare a reference browser page from the same game entry. The engine’s 2D KTX2 entry targets browsers. Check native texture support on each target host.

### Desktop players

The unsigned desktop player prototypes ship separately for Windows x64, Linux x64 and Apple silicon Macs. The mobile ZIPs and npm packages contain no desktop binaries. For PC exports with Engine 7.7.0, check the [releases](https://github.com/cnedwin/Egret_rebuild/releases) for Desktop Player 0.3.0. Use Wing and a full checkout with Studio 7.7.0 and host sources matching the digest in `desktop-host.json`. The desktop player tag alone still bundles Studio 7.6.0.

For PC exports with Engine 7.6.0, both Wing and the full checkout containing `runtime-sdk/desktop` need Studio 7.6.0. Follow the [Desktop Player 0.2.1 instructions](https://github.com/cnedwin/Egret_rebuild/blob/8a6b89db44346c1eac2b6a5a87b042795aefa46b/runtime-sdk/desktop/README.md) to match the source digest in `desktop-host.json`. The digest covers the embedded `fixed-step.js` script. The commit containing the 0.2.1 host still bundles Studio 7.5.0 in Wing. Use [Desktop host 0.2.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.0) with Wing 1.8.x and [Desktop host 0.1.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.1.1) with Wing 1.7.0.

### Features carried over from 1.1.0

Instanced World3D meshes draw and light as they do in the Engine 7.3.1 browser renderers. An `InstancedMesh3D` whose `count` is above its `capacity`, or above the rows its matrix and color arrays hold, draws the instances it holds, where the native frame encoder refused the frame; GPU particles, shadows and reflections read the count the same way. The GLES and Metal shaders transform instance normals by the inverse transpose of each instance matrix, so non-uniformly scaled instances are lit like the same meshes drawn one by one.

For games migrated from Egret 5, Android keeps padded Bones cutouts inside their atlas region. Rebuild the migration adapter with Migrate 1.2.1 or later. Full-page sampling with sRGB filtering is reserved for supported browser hosts.

Check `engineVersion` in `kit.json` against the engine selected in Wing before preparing a game. A 1.4.1 kit pairs with Engine 7.7.0. On iOS, test local media first, then exercise on-demand downloads offline and after reconnecting. Check privacy declarations and signing separately before distribution.

The three kits use the World3D sources prepared for Egret Engine 7.7.0. The [portable model builder](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.4.1/knowledge-base/en/docs/world3d-offline-lod.md) can derive a distant index buffer for eligible static GLB models. On players that support resident geometry, distant objects can switch to that buffer while picking keeps the original mesh. Older players keep the full mesh.

On Android and iOS, [automatic quality](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.4.1/knowledge-base/en/docs/rsdk-native-full-runtime.md) uses confirmed frames to distinguish rendering pressure from slow game updates. On supported systems the player automatically limits cadence under thermal pressure, including in 2D games. A steady 30 FPS game can recover detail at its intended cadence. Heat limits relax gradually after cooling. The game clock and HUD resolution stay unchanged.

Compatible Android and iOS hosts can replace eligible [ETC2 textures](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.4.1/knowledge-base/en/docs/rsdk-native-compressed-etc2.md) with smaller allocations under memory pressure, then restore the original detail for demanding views. Test sustained performance and temperature on the intended devices. HarmonyOS keeps its existing frame and texture policies.

### Earlier 1.0.7 additions

Replacing native atlas text releases the old images. If a callback hides one label during a batch update, the remaining labels on its page keep their new images. Cancellation discards late results.

### Earlier 1.0.6 additions

**Reading WebSocket text.** The shared network client in all three kits adds `receiveText()` ([#797](https://github.com/cnedwin/Egret_rebuild/pull/797)). Enable `allowText: true` when connecting to read UTF-8 text directly without allocating a second byte array. If a binary message reaches the front of the queue, `receiveText()` reports `NETWORK_TEXT_REQUIRED` and leaves that message for `receive()`.

On Android and iOS, the next read can acknowledge the preceding text message in the same native call. HarmonyOS keeps a separate acknowledgement. A message awaiting acknowledgement still counts toward the queue limit. A network acknowledgement confirms delivery to the client. Games that need to know whether an action succeeded should check the server’s game receipt.

**Reading the last messages after a disconnect.** If an established Android or iOS WebSocket loses its transport, the game can still read and acknowledge queued text and binary messages in order before a read reports `NETWORK_SOCKET_FAILED` ([#808](https://github.com/cnedwin/Egret_rebuild/pull/808)). This covers messages already in the native queue, such as a final score. It does not recover data that never reached the device. Explicit cleanup and policy failures still discard pending messages. [Native networking guide](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/native-network-production.md)

**Engine and migration sources.** All three kits include the same engine sources as Egret Engine 7.2.3, including fixes for dragging a scroll thumb in a scaled or rotated container and for World3D particle timing. The Android kit also updates the Egret 5 compatibility adapters used by its exporter. The SDK has its own release commit. Check `sourceCommit` and the file digests in `kit.json` to identify a kit. The platform build commands remain unchanged.

### Earlier 1.0.5 additions

The Android kit adds `runtime-sdk/android/player/check-page-alignment.mjs`. It checks that the 64-bit native libraries of an APK, AAB or AAR load on devices with 16 KB memory pages, which Google Play requires of apps that target Android 15 or later. It reads the files with Node alone and fails when a library has a `PT_LOAD` alignment below 16 KB, ends its `PT_GNU_RELRO` segment in a 16 KB page that holds later writable data, or is stored uncompressed in an APK at an offset that is not a multiple of 16 KB. The RSDK preview workflow runs it on the player AAR and the game APKs it builds from the Android kit, and the Android steps below run it too. [16 KB page compatibility](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.0.9/knowledge-base/en/docs/android-project-player.md#check-16-kb-page-compatibility)

The [1.0.5 kits](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.5) included the engine sources from the Egret Engine 7.2.0 release commit. The native hosts, build commands and portable game contract carried forward from 1.0.4. Each archive records its own source commit and file checksums.

### Earlier 1.0.4 additions

The three source kits refreshed their shared engine inputs, including the audio mixer and browser Play compatibility code. The Android kit also picked up the current migration compatibility adapters used by its browser-game exporter. The host build commands and portable game contract carried forward from 1.0.3.

### Earlier 1.0.3 additions

Compared with RSDK 1.0.2, the 1.0.3 source kits add commercial runtime resilience, expanded host services, persistent GPU instancing and developer debugging hooks:

- **Rust FFI panic isolation and audio mixer resilience** ([#668](https://github.com/cnedwin/Egret_rebuild/pull/668)): `catch_unwind` boundaries across Android JNI, iOS C ABI and HarmonyOS N-API entry points prevent native host crashes on unexpected Rust panics, paired with poison-resilient audio mixer locking.
- **Expanded networking, native audio/VSync, persistent World3D instancing and JS Inspector** ([#669](https://github.com/cnedwin/Egret_rebuild/pull/669)): raises the bounded HTTP/WebSocket payload ceiling from 32 KiB to 16 MiB across Android, iOS and HarmonyOS; adds HarmonyOS compressed audio decoding (`OH_AVDemuxer` / `OH_AVCodec`) and hardware `OH_NativeVSync` frame pacing; adds iOS `AVAudioPlayer` compressed audio playback; introduces persistent dynamic instance VBOs in GLES3 and Metal World3D renderers; and provides opt-in JS Inspector debugging hooks across Android V8, iOS JavaScriptCore and HarmonyOS JSVM.

### Earlier 1.0.2 additions

Compared with RSDK 1.0.1, the 1.0.2 source kits picked up the integrated native runtime profiles and the engine source needed to build them:

- [Native full runtime](https://github.com/cnedwin/Egret_rebuild/blob/rsdk-v1.0.9/knowledge-base/en/docs/rsdk-native-full-runtime.md), through [#657](https://github.com/cnedwin/Egret_rebuild/pull/657): composable 3D materials, lighting, shadows and post-processing, bounded host-specific shaders, native text, clipping, layered UI, declarative views and native interactions. The documented independent capability checks, resource budgets and platform-specific limits still apply.
- [Android offscreen painting and game audio transport](https://github.com/cnedwin/Egret_rebuild/blob/1f1d9511ac14e6235d4cc876a17891ced4215ed6/knowledge-base/en/docs/rsdk-native-offscreen-canvas.md), [#658](https://github.com/cnedwin/Egret_rebuild/pull/658): bounded rasterization of authored procedural artwork, game audio pause/resume and larger optional semantic trees. These additions are Android host capabilities, not a generic Canvas2D or DOM emulation layer.
- [Android adaptive native rendering](https://github.com/cnedwin/Egret_rebuild/blob/1f1d9511ac14e6235d4cc876a17891ced4215ed6/knowledge-base/en/docs/rsdk-native-adaptive-rendering.md), [#660](https://github.com/cnedwin/Egret_rebuild/pull/660): opt-in adaptive frame scheduling, exact static 2D buffer reuse, direct V8 binary raster and texture transfer, compact streamed geometry ownership, scoped diagnostics and optional linear glyph sampling. Existing manifests retain the previous defaults. Measured results and limits are recorded in that guide.

The kits remain source distributions; they do not include a signed APK, IPA or HAP, commercial game assets, private signing material or vendor toolchains. Native compilation, simulator results, physical-device qualification, storefront approval and measured performance are separate. Consult each linked host profile rather than treating every browser feature as supported on every native device.

## Obtain the toolkit

The previous [GitHub Release `rsdk-v1.0.1`](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.1) provides its own three immutable platform ZIPs and checksums. The November 30 public readback verified `@egret/rsdk` and `@egret/rsdk-build-tools` at `latest=1.0.1`, both corresponding GitHub Packages, all three kit checks and Android extraction/source verification.

[RSDK 1.0.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.2) was published from [source commit `71c28af3`](https://github.com/cnedwin/Egret_rebuild/commit/71c28af3879af344e8972d10157f67c8e36d04f1) and verified on GitHub, public npm and GitHub Packages on 1 December 2026 (UTC). [RSDK 1.0.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.3) is published from [source commit `dc9bbc03`](https://github.com/cnedwin/Egret_rebuild/commit/dc9bbc039115f377434a94340444ec12519c7f12) on 2 December 2026 (UTC), with all 10 release attachments and both GitHub Packages (`@cnedwin/egret-rsdk@1.0.3` and `@cnedwin/egret-rsdk-build-tools@1.0.3`) verified by empty-consumer installation; public npm `@egret/rsdk@1.0.3` and `@egret/rsdk-build-tools@1.0.3` are available on public npm. [RSDK 1.0.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.4) was published from [source commit `e300d91f`](https://github.com/cnedwin/Egret_rebuild/commit/e300d91f4523a156f65f11978a3c67c97a7be62f) on 8 December 2026 (UTC) with 10 release attachments, and a public npm readback on 10 December 2026 listed `@egret/rsdk` and `@egret/rsdk-build-tools` at `latest=1.0.4`. Release artifact checks do not constitute new signed-app device or store acceptance.

RSDK 1.0.8 was built from [`621de691`](https://github.com/cnedwin/Egret_rebuild/commit/621de6912fe15ab8b1f11d34c89b8bc71210e73e). All 10 GitHub release attachments were checked against their SHA-256 digests. Both package variants passed installation checks on [npm](https://github.com/cnedwin/Egret_rebuild/actions/runs/49114858728) and [GitHub Packages](https://github.com/cnedwin/Egret_rebuild/actions/runs/49114185648).

### Install 1.4.1

GitHub release assets, public npm and GitHub Packages are published separately. Check that your channel offers 1.4.1. To run the `egret-rsdk` commands below, install the build-tools package for that registry. It pulls in the matching SDK.

- From [rsdk-v1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1), download the three platform archives and `SHA256SUMS`.
- On public npm, install the source archives with `npm install --save-exact @egret/rsdk@1.4.1`, or install the launcher with `npm install --save-exact @egret/rsdk-build-tools@1.4.1`.
- For GitHub Packages, add `@cnedwin:registry=https://npm.pkg.github.com` to your project’s .npmrc, authenticate with an account with package-read permission, then run `npm install --save-exact @cnedwin/egret-rsdk@1.4.1` for the archives or `npm install --save-exact @cnedwin/egret-rsdk-build-tools@1.4.1` for the launcher.

The SDK package stores the three platform ZIPs under `kits/` and `SHA256SUMS` at the package root. The launcher requires Node.js 26.7.0 and Python 3 on PATH (`python` on Windows or `python3` on Unix). Run these commands in your project after installing build-tools.

```sh
npx --no-install egret-rsdk list
npx --no-install egret-rsdk verify android
npx --no-install egret-rsdk extract android ./android-kit
```

Select `android`, `ios` or `harmonyos` for the target; extraction requires a new output directory. The launcher lists, verifies and extracts the source kits. It does not build or install apps, provision devices, install vendor toolchains, or sign an application. After extraction, continue with the selected platform kit’s build scripts and instructions. You can also verify and extract release ZIPs manually using the steps below.

## Assemble the local source kits

With Git, Python 3 and Node 26.7.0 installed, run the following Bash commands in the engine checkout at the revision you intend to test. The packager reads committed files and requires a new output directory. It writes three platform ZIPs and `SHA256SUMS` locally. For a CI-tested revision, compare the ZIP digests to the **RSDK developer preview** job summary. The native CI jobs keep only their checksums and test results online. [Workflow runs](https://github.com/cnedwin/Egret_rebuild/actions/workflows/rsdk-preview.yml)

```bash
python3 runtime-sdk/preview/pack.py --revision HEAD --out ../rsdk-preview-delivery
cd ../rsdk-preview-delivery
```

## Verify and open the kit

A recipient can start here from the directory containing the ZIPs and their checksum file. Set `PLATFORM=android`, `PLATFORM=ios` or `PLATFORM=harmonyos` in the commands below. Keep the same shell open for the platform steps. First-time installation requires access to the package registries.

```bash
shasum -a 256 -c SHA256SUMS
PLATFORM=ios
OUT="$(mktemp -d)"
mkdir "$OUT/kit"
unzip -q "egret-rsdk-$PLATFORM-1.4.1.zip" -d "$OUT/kit"
cd "$OUT/kit"
node runtime-sdk/preview/verify.mjs
npm install --global pnpm@11.25.0 --ignore-scripts
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix "$OUT/bundler" --no-save --ignore-scripts esbuild@0.28.2
BUNDLER="$OUT/bundler/node_modules/esbuild"
if [[ "$PLATFORM" != harmonyos ]]; then
  RSDK_PREVIEW_PLATFORM="$PLATFORM" node --test runtime-sdk/examples/preview-game/preview.test.mjs
fi
GAME="$OUT/preview-game"
GAME_NAME="Wind Pennant"
ANDROID_ID=org.egret.example.preview
node runtime-sdk/examples/preview-game/prepare.mjs "$GAME"
```

The source verifier checks the extracted files against `kit.json` before installing dependencies; the manifest records the exact source commit independently of the SDK version. The example preparer generates the skinned model locally and writes the playable project into `$GAME`. To package another game, point `GAME` at its directory containing `project.json`, the game module and its declared assets. The three hosts share an `openGame(host)` implementation and game assets within the capabilities of their native profiles. The Android entry installs that implementation into its player. [Portable game contract](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/native-portable-project.md)

## Prepare the full SnowTemple campaign

To package **风雪山神庙 (SnowTemple)**, install JDK 17 and set `JAVA_HOME` to that JDK. From the extracted kit, select the same demo revision as the preview CI. The game supplies the revision's source lock. The preparer checks the rules, chapter data, saves, models, music, effects and notices before generating the shared native project. Its 58 named assets include the five converted character models.

```bash
GAME_REVISION=8b7db2a36a58499020aa93fe11bbedb29f96dffe
DEMO="$OUT/ported-games"
git init -q "$DEMO"
git -C "$DEMO" remote add origin https://github.com/cnedwin/PortedGamesEgret.git
git -C "$DEMO" sparse-checkout set SnowTemple
git -C "$DEMO" fetch --depth 1 --filter=blob:none origin "$GAME_REVISION"
git -C "$DEMO" checkout --detach FETCH_HEAD
test "$(git -C "$DEMO" rev-parse HEAD)" = "$GAME_REVISION"
GAME="$OUT/snowtemple"
GAME_NAME="风雪山神庙"
ANDROID_ID=org.egret.example.snowtemple
node "$DEMO/SnowTemple/tools/prepare-native.mjs" "$PWD" "$GAME"
node runtime-sdk/examples/snowtemple/check-full-project.mjs "$GAME" "$DEMO/SnowTemple"
```

Continue with the Android or iOS platform below using the new `GAME`. For a campaign playtest, start the chapter, enter wave two after choosing a lesson, background and reopen the app, then cold-launch it. Verify the saved wave, lessons and character state. Fight through both boss phases and try the post-clear challenge. The original game rules and assets run through the RSDK native input, rendering and audio interfaces. HarmonyOS campaign support follows the [separate host capability guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.md).

## Build the Android APK

Install JDK 17, Gradle 8.11.1, Rust via rustup and the Android SDK command-line tools. Set `JAVA_HOME` and `ANDROID_HOME` to their installation paths. Accept the required Android SDK licenses on the build machine. The example uses trimmed V8, arm64-v8a, minimum API 29 and target API 36. The AAR builder fetches the selected Javet runtime by SHA-256. Gradle retrieves the Android build plugin and dependencies on its first build.

```bash
export RUSTUP_TOOLCHAIN=1.100.0
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target aarch64-linux-android
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$ANDROID_HOME" \
  'platforms;android-36' 'build-tools;35.0.0' 'ndk;27.2.12479018'
node runtime-sdk/android/player/build-aar.mjs --v8-profile trimmed --jdk "$JAVA_HOME" \
  --ndk "$ANDROID_HOME/ndk/27.2.12479018" --out "$OUT/player.aar"
node runtime-sdk/android/player/create-app.mjs --project "$GAME" --verify-delivery-inputs \
  --aar "$OUT/player.aar" --esbuild "$BUNDLER" --id "$ANDROID_ID" \
  --name "$GAME_NAME" --out "$OUT/application"
gradle -p "$OUT/application" assembleDebug
APK="$OUT/application/build/outputs/apk/debug/EgretGame-debug.apk"
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify "$APK"
node runtime-sdk/android/player/check-page-alignment.mjs "$OUT/player.aar" "$APK"
```

The last command reads the 64-bit native libraries of the AAR and the APK, and fails if one would not load on a device with 16 KB memory pages.

Keep the locally generated `$OUT/player.aar` for future exports with the same kit version and inputs. You can rerun `create-app.mjs` with that AAR and a new output directory after changing the game.

For a phone, select its serial from `adb devices`, set `DEVICE` to that serial and check `adb -s "$DEVICE" shell pm list packages` for the chosen temporary application ID before installation. Use a fresh ID if it is already installed so its app and saves remain intact. Install with `adb -s "$DEVICE" install "$APK"` and open the game from the launcher. To build for an existing application, choose its own application ID and signer. The Android release guide covers release APK/AAB signing and upgrades. [Android release signing](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/android-project-player.md#build-a-signed-local-release)

## Build on a Mac and install on iPhone

Install Xcode with an iOS SDK, Python 3, CMake 3.24 or newer, and Rust via rustup. The deployment target is iOS 16.4. This simulator build needs no signing identity. CI uses Xcode 26.2.

```bash
export RUSTUP_TOOLCHAIN=1.100.0
sim_target=aarch64-apple-ios-sim
[[ "$(uname -m)" == arm64 ]] || sim_target=x86_64-apple-ios
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target "$sim_target,aarch64-apple-ios"
node runtime-sdk/ios/prepare.mjs --project "$GAME" --esbuild "$BUNDLER" --out "$OUT/scene"
bash runtime-sdk/ios/build.sh simulator "$OUT/build" "$OUT/scene"
```

For a physical iPhone, enable Developer Mode, pair it in Xcode and provision a dedicated test bundle ID for your team and registered device. Install the corresponding Apple Development identity with its private key in the Mac keychain and its development profile on the Mac. Set `APPLE_TEAM_ID` and `EGRET_BUNDLE_ID` to those values. Select the iPhone in `xcrun devicectl list devices` and set `DEVICE` to its identifier. Before installation, use `xcrun devicectl device info apps --device "$DEVICE"` to verify the temporary game and any planned UI test runner IDs are unused. If a chosen ID is present, provision a fresh ID to preserve the existing app and its saves. Choose a fresh output directory on every packaging attempt.

```bash
python3 runtime-sdk/ios/package-game.py --project "$GAME" --esbuild "$BUNDLER" \
  --team-id "$APPLE_TEAM_ID" --bundle-id "$EGRET_BUNDLE_ID" --out "$OUT/device"
mkdir "$OUT/install"
ditto -x -k "$OUT/device/export/"*.ipa "$OUT/install"
xcrun devicectl device install app --device "$DEVICE" "$OUT/install/Payload/EgretPlayer.app"
xcrun devicectl device process launch --device "$DEVICE" "$EGRET_BUNDLE_ID"
```

Keep `$OUT/device/package-receipt.json` with the tested IPA. The packager verifies the archive and exported app, development grants, signer, arm64 executable and staged game resources. It records the IPA digest. The iOS distribution scope for this toolkit is local development installation on registered devices. TestFlight and App Store distribution require a separate signing and upload workflow.

## Build a commercial HarmonyOS HAP

On Windows, install DevEco Studio with the HarmonyOS SDK and allow USB debugging on a HarmonyOS NEXT phone. The source kit contains the Stage, JSVM and shared Rust build inputs. Configure a development-only application identity and keep signing material local. Set DEVECO to your installed DevEco Studio directory before running the following commands.

```bash
DEVECO="/path/to/DevEco Studio"
HARMONY_ID=org.egret.example.pennant
export RUSTUP_TOOLCHAIN=1.100.0
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target aarch64-unknown-linux-ohos
node runtime-sdk/harmonyos/prepare.mjs --project "$GAME" --verify-delivery-inputs --bundle "$HARMONY_ID" \
  --name "$GAME_NAME" --esbuild "$BUNDLER" --out "$OUT/harmony"
cd "$OUT/harmony"
node build.mjs --hap --deveco "$DEVECO"
```

The resulting unsigned package is a build check. To install on a commercial device, register the device in your development team and use DevEco Studio's automatic signing in this generated project. Select the local configuration name explicitly when building, for example `node build.mjs --hap --deveco "$DEVECO" --signing-config default`. The resulting signed HAP is in `entry/build/default/outputs/default/entry-default-signed.hap`. Install it via DevEco Studio or the SDK's HDC tool. Keep the selected bundle ID and .sign material for that project's future editions.

The HarmonyOS kit CI prepares the actual game and cross-builds the Rust ARM64 library. Commercial HAP linking, signing and installation require the vendor SDK and a device; that workflow does not count as physical-device acceptance. [HarmonyOS host build and capability boundaries](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.md)

For a larger 2D example, the source kit also includes the pinned Lantern Shadows game preparer and shares its campaign adapter with Android. The local development-signed HarmonyOS 7 HAP ran the first-act opening on a physical Pura 70 Ultra, including touch movement, Spine poses, an impact against the training dummy, pause and same-process foreground recovery. This is not complete campaign, audio, cold-launch record or performance acceptance. Prepare the external game revision and caller-licensed font using the [game-specific steps and device receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.md#prepare-the-lantern-shadows-2d-game).

## Exercise the same game on each phone

1. Launch Wind Pennant in landscape. Find the moving two-bone pennant, the Chinese bitmap label 风向, the cycling amber lamps and the bottom row of controls. A fresh installation opens at CALM.
2. Tap the left control to pause, then tap it again to resume. Tap the middle control to seek to a fixed raised pose and pause. Check that PLAY appears and the third lamp stays lit.
3. Drag the right-hand scroll thumb to the far right until GALE is visible. Record the resulting view. Press Home and reopen the game, then terminate just the game and launch it again under the same application ID. Check that GALE, PLAY, the third lamp and the raised pose survive the cold launch. Tap the left control to continue playing.
4. Save the observations or screenshots before cleanup, including after a failure or interruption. On Android stop the temporary game with `adb -s "$DEVICE" shell am force-stop "$ANDROID_ID"`, confirm `adb -s "$DEVICE" shell pidof "$ANDROID_ID"` returns no PID, then use `adb -s "$DEVICE" uninstall "$ANDROID_ID"`. Check that the exact ID is absent in `adb -s "$DEVICE" shell pm list packages`. Repeat for any temporary test runner installed for this run.
5. On iOS use `xcrun devicectl device info processes --device "$DEVICE"` to find the temporary game and runner processes. Terminate each live PID with `xcrun devicectl device process terminate --device "$DEVICE" --pid "$PID"` and list the processes again. For each temporary bundle ID installed for the run, use `xcrun devicectl device uninstall app --device "$DEVICE" "$BUNDLE_ID"`, then verify that each ID is absent in `xcrun devicectl device info apps --device "$DEVICE"`. Restore any device orientation changed for testing. These steps apply to both sample games.
6. On HarmonyOS, use `hdc list targets` to identify the test device. After checking the intended temporary app is installed, terminate it with `hdc -t "$DEVICE" shell aa force-stop "$HARMONY_ID"`. Reopen the installed app to verify the saved checkpoint before deciding whether to uninstall the explicitly temporary identity.

The sample exercises baked Chinese labels, UI action and scroll routing, 2D sequence control and a prepared skinned model behind a transparent quad HUD. System text editing and IME, general Spine playback on iOS, advanced effects over a 3D HUD, and Android's extended world lighting fall outside this cross-platform acceptance sample.

## Sources and notices

The SDK kits carry the shared example source and its procedural model generator. Prepare full game projects from a separate checkout of the game repository at the intended revision. Keep their game assets and generated install packages in the local build directory. Preserve the licenses and notices from the game and player. First-party kit code and Wind Pennant use Apache-2.0. The player builds include applicable notices for the rendering predicate library and selected Android runtime. Signing keys belong to the application owner.

The Android kit includes the portable image helper, generic network and engine-entry aliases, native PCM JNI transport and the Lantern portable preparer. See the [signed Android game and hardware qualification](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/runtime-sdk-android-parity.md) and [Android audio contract](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/runtime-sdk-android-portable-audio.md) for the tested profile and its limits.
