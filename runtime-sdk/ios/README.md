# iOS Runtime SDK host

[简体中文](README.zh-CN.md)

This host runs bundled Egret 7 games with JavaScriptCore, Rust and Metal. It accepts standalone 2D and indexed World3D with skeletal animation, streamed geometry and a 2D HUD. Both use the same stage, input routes, local resources and application lifecycle. The default 320 × 192 fixture animates 40 cards using one atlas. The [Fodder Yard duel](../../knowledge-base/en/docs/native-portable-model.md#streaming-the-fodder-yard-duel) shows two textured fighters in one scene.

Wing projects using native world pages can automatically prepare a [bounded ASTC cache for GLB base colors](../../knowledge-base/en/docs/rsdk-ios-astc.md). Matching textures upload directly to Metal. The cache can add up to 10 MiB to the app.

## iOS media preparation

The iOS packager stores identical physical files once. Each asset retains its logical path. For a canonical 16-bit PCM WAV with one or two channels, the Mac tries lossless ALAC in CAF and adopts it only after a smaller result and an exact PCM round trip. The native reader reconstructs the original WAV header and samples for arbitrary byte ranges. Other inputs keep their original format. Whole tracks of at least ten seconds stream from disk. Short sounds and eligible cue banks use the bounded PCM cache.

The optional `nativeModels` list in `project.json` identifies GLB assets intended for the model loader. Wing supplies eligible 3D slots on iOS and leaves models with prepared LOD levels unchanged. The Shanhai exporter identifies its models automatically. Keep any file that requires byte-for-byte access out of this list. The build keeps a smaller representation only for supported layouts up to 8 MiB. It may narrow indices, quantize unit-range UVs and normalized skin weights to 16 bits, share duplicate data and remove redundant constant translation or scale keys. Position, normal and joint arrays remain unchanged. UVs and weights may differ slightly. Unsupported extensions, including precompressed meshes, retain the original bytes.

## Metal startup

The normal build compiles the bundled Quad, World, water and thin transmission libraries for the selected iOS SDK when Xcode's Metal compiler is installed. The simulator and device outputs are separate. The packager checks the exact library names and SHA-256 values in the product, archive and exported app. An unavailable compiler leaves the source route enabled. A failed compilation or a damaged library fails explicitly.

Project exporters can supply a data-only `nativeMetal` object in `project.json`. Its optional `materials` array uses the same `{shader, variants}` rows as [Metal hooks](../../knowledge-base/en/docs/rsdk-native-metal-hooks.md). Its optional `post` is one custom post MSL string. Its optional `shaders2D` lists [custom 2D shaders](../../knowledge-base/en/docs/rsdk-native-custom-shaders.md#the-ios-host). The Shanhai adapter emits this plan automatically. The builder never executes the game to discover shaders. Runtime matching uses the complete generated source, so dynamic shaders without a matching library still compile from the captured source. Existing games need no changes.

The host can prepare the common quad pipeline concurrently with script loading at nominal temperature. First use waits for exclusive ownership. Custom material color, blend and shadow pipelines follow actual draws. Returning to the foreground reuses compiled state for the same game and device. Memory pressure can discard it. In Instruments, enable signposts for `org.egret.runtime` and the `Startup` category before launch to distinguish script loading, page publication, packet capture, submission and device presentation. Simulator verification uses screenshot evidence.

During play, the Metal host automatically limits cadence and eligible World3D detail when the system reports heat. It relaxes one restriction level after each 15 seconds of stable cooling in the foreground. No additional project setting is required. See the [thermal policy](../../knowledge-base/en/docs/rsdk-native-full-runtime.md).

## Build on a Mac

Use Xcode with an installed iOS Simulator runtime, CMake 3.24 or newer, Node 26.7.0, pnpm 11.25.0 and Rust 1.100.0. The sample targets iOS 16.4 and later. Start from the repository root. Choose a new output directory. Preparing the scene bundles the built workspace and its distribution notices.

```bash
export OUT="$(mktemp -d)"
export RUSTUP_TOOLCHAIN=1.100.0
target=aarch64-apple-ios-sim
[[ $(uname -m) == arm64 ]] || target=x86_64-apple-ios
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target "$target,aarch64-apple-ios"
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix "$OUT/bundler" --no-save --ignore-scripts esbuild@0.28.2
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" --out "$OUT/scene"
bash runtime-sdk/ios/build.sh simulator "$OUT/build" "$OUT/scene"
bash runtime-sdk/ios/build.sh device "$OUT/build" "$OUT/scene"
```

Open `$OUT/build/simulator/EgretIosPlayer.xcodeproj` to run the `EgretPlayer` scheme. Its display loop reads live scene packets from JavaScriptCore. Sending the app to the background releases the GPU page table and renderer. Returning creates a renderer and republishes the live scene atlas. For a physical phone, set `EGRET_BUNDLE_ID` before generating the device project, then open `$OUT/build/device/EgretIosPlayer.xcodeproj`, choose your team and sign with Xcode. The scripted device build produces an unsigned application.

## Package your own game

Pass a local ES module to `--entry`. The default entry is the 40-card fixture. This independent game uses a 160 × 120 stage and one moving solid quad.

```bash
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" \
  --entry runtime-sdk/ios/examples/moving-square.mjs --out "$OUT/custom-scene"
node runtime-sdk/ios/check-custom-entry.mjs "$OUT/custom-scene"
export EGRET_BUNDLE_ID=com.example.mygame
bash runtime-sdk/ios/build.sh device "$OUT/custom-build" "$OUT/custom-scene"
```

Export `openGame(host)` from the entry. It can open asynchronously, create the engine with `createEngine({host})` and use relative module imports. Return the following members.

| Member | Contract |
| --- | --- |
| `width`, `height` | Logical stage dimensions, integers from 1 to 16,384. UIKit fits this aspect ratio inside the safe area. |
| `pages` | Initial array of `{slot,source,width,height,pixels}`. Slot 1–255 and the source identity must each be unique. `source` is the image data object found in the engine capture. `pixels()` synchronously returns packed straight RGBA8 in a `Uint8Array`, including after GPU reconstruction. Allow at most 4096 pixels on each side of a page, and for the set the limit that `host.textureMemory` reports; see [Pictures and memory in native players](../../knowledge-base/en/docs/native-texture-memory.md). Use an empty array for solid-only games. |
| `currentPages()` | Optional. Return the same immutable array until membership or a page revision changes. Keep descriptors for surviving pages. |
| `capture(tick)` | Synchronously return `engine.captureSharedFrame(...)` at the declared size. Tick starts at zero and advances once for each drawable. Standalone 2D uses an opaque clear and accepts EGR2–EGR6. A World3D HUD uses transparent EGR2 quads. |
| `close()` | Dispose the game scope and engine and release owned resources. A returned promise is awaited, including when the scene disconnects during opening. |
| `input(event)` | Optional synchronous callback for `{type,id,x,y,dx,dy}`. UIKit supplies independent touch contacts, matching the Android player input shape. Types are down, move, up and cancel. Coordinates and deltas are logical stage units. A held contact may move outside the stage. |
| `pause()`, `resume()` | Optional synchronous lifecycle hooks. Resigning active cancels held contacts before pause. The next active transition restores the renderer and resumes input. Resizing the safe-area surface cancels the previous coordinate mapping. |

The host also provides `host.storage` implementing the synchronous `SaveStorage` contract used by the Android player and `createSaveStore`. Keys contain 1–256 UTF-16 code units, and each value is well-formed UTF-8 up to 1 MiB. The app sandbox separates distinct bundle identifiers. Foundation atomically replaces the hashed-key file in Application Support. Set game progress at logical checkpoints and restore it on a fresh open. The moving-square example follows a finger and saves its position on release. Shared storage stops admitting calls when the scene closes.

The native bootstrap owns JSC timers, Metal uploads and frame encoding. A customer game owns its gameplay, art, dependencies and distribution notices. Use the example as a working entry and the default fixture for textured pages. The fixed pixel verifier and its `--egret-verify` launch argument are specific to the reference scene.

### Package named game assets

For scenes with level JSON, maps or other authored data, use `--project` instead of `--entry`. The project directory contains a `project.json` descriptor with a relative `script` (defaults to `main.mjs`) and an `assets` array of exact, portable, case-sensitive file names. The game entry still exports the iOS `openGame(host)` contract above; this is not an automatic Android entry conversion. Only listed asset files are copied into the app resources. The staging manifest records bundled filenames, byte lengths and SHA-256; signed app contents remain immutable.

```bash
node runtime-sdk/ios/make-example-project.mjs "$OUT/asset-project"
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" \
  --project "$OUT/asset-project" --out "$OUT/asset-scene"
node runtime-sdk/ios/check-asset-entry.mjs "$OUT/asset-scene"
bash runtime-sdk/ios/build.sh device "$OUT/asset-build" "$OUT/asset-scene"
```

The host offers the shared Android player asset interface:

- `await host.assets.readText('level.json', signal)` decodes strict UTF-8.
- `await host.assets.readBytes('level.json', signal)` returns a new caller-owned `Uint8Array`.
- `for await (const bytes of host.assets.readChunks('map.bin', signal)) { /* consume bytes */ }` reads lazily in blocks up to 64 KiB; a whole-file read is limited to 256 KiB.
- At most eight reads or parked streams share capacity. Physical I/O is also bounded; a canceled segment can finish on the background queue but cannot publish a stale result. Aborting, returning a chunk iterator or closing the game retires its request. Missing files, invalid UTF-8, oversized reads and I/O failures reject rather than substitute empty data. The same path can be retried after cancellation completes; an exhausted read limit reports a range error.

The current iOS host reads each binary part directly into fresh storage and hands it to JavaScriptCore as a writable `Uint8Array`. The same ownership rule applies to the final RGBA pixels from image decoding and text painting. You may keep or modify the returned bytes after the next pull. The host never recycles these allocations. Older scenes can still request Base64 through the text channel. The reference fixture checks nine direct transfers and zero Base64 transfers on both launch and restart.

The sample loads a Chinese/emoji level description, uses it to choose the rendered quad's position and color, and checks a 262,147-byte map in five chunks. The default native QA also exercises the bundled file reader, missing and oversized reads, cancellation during a pull and a complete retry.

## Package an indexed World3D scene

The shared reference uses a packaged GLB, a declared RGBA texture and a 2D HUD. To build it from the repository root, reuse the tools and output directory from the build instructions above.

```bash
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" \
  --project runtime-sdk/examples/portable-world3d --out "$OUT/world-scene"
EGRET_BUNDLE_ID=org.egret.runtime.ios.world bash runtime-sdk/ios/build.sh simulator "$OUT/world" "$OUT/world-scene"
bash runtime-sdk/ios/build.sh device "$OUT/world-device" "$OUT/world-scene"
```

Metal consumes complete E3D1/E3D2 frames with indexed positions and normals, optional UVs and sRGB base color, ambient/hemisphere/directional lights, and a depth buffer. Unchanged geometry reuses its GPU buffers. Textures declared for World3D receive a repeat sampler and a mip chain charged against the texture limit of the player. The final pass composites transparent EGR2 quads over the 3D color attachment. Backgrounding releases the renderer; returning republishes the pages and reconstructs the meshes from a complete frame.

The simulator workflow runs this reference and the 2D fixture on one boot. Its World3D receipt checks a front textured mesh against a later rear mesh, a second color on the same texture, a HUD pixel, the revealed rear mesh after touch, rejection after page release, restored pixels and an actual composited screenshot. A signed iPhone installation and phone frame times require separate device evidence.

Use `createPortableWorld3D(view, {skinning:true})` for opaque textured characters with up to 56 joints and four influences per vertex. Metal reads a complete E3D5 frame and copies up to 3,584 bytes of bone matrices into the command buffer as inline vertex data. Consecutive draws using the same palette reuse the binding. Rigid meshes in the same frame retain their own model transforms. The full frame can restore the mesh, pose and transparent 2D HUD after renderer reconstruction. [Metal buffer bindings](https://developer.apple.com/library/archive/documentation/3DDrawing/Conceptual/MTLBestPracticesGuide/BufferBindings.html)

The `runtime-sdk/examples/portable-skin/prepare.mjs` generator accepts the same output-directory argument as the model generator below. The iOS simulator checks two poses from its authored glTF clip at frame 7, including the stationary root, the moving tip and the rear geometry uncovered by the gesture. The simulator reads both Metal frames and checks a composed screenshot. CI keeps the JSON receipts from the two launches. Local runs also retain the screenshot in the selected output directory. Use the same generated project with the device build and signing steps below for a physical iPhone run.

The CI job records the SHA-256 of its local arm64 pennant archive. To install this example, generate it on your Mac and sign with the application owner’s development identity and provisioning profile.

## Build a native game for Xcode Organizer

Use a portable RSDK project with `project.json`, its local entry and its assets. The [Shanhai game](https://github.com/cnedwin/PortedGamesEgret/tree/f35ed3d0a020043eade3468389523bcc8cb8e002/Shanhai) is one such input after local preparation. With that revision checked out, point `GAMES` at its repository root and use the tools installed above.

```bash
export IOS_WORK="$(mktemp -d)"
node runtime-sdk/examples/shanhai/prepare.mjs "$GAMES/Shanhai" "$IOS_WORK/game"
python3 runtime-sdk/ios/package-game.py --project "$IOS_WORK/game" \
  --esbuild "$OUT/bundler/node_modules/esbuild" --out "$IOS_WORK/simulator" \
  --format simulator --bundle-id org.example.shanhai \
  --display-name "山海·夺天" --version 1.0.0 --build-number 1 --orientation landscape
```

The adapter verifies the source and assets together, keeps the campaign and touch controls, and prepares the original music and effects as PCM. It adapts the browser entry, local saves and lifecycle to native services. The native mixer uses fixed playback speed.

For this verified revision, the adapter derives native ground, water, stonework, fire and atmospheric shaders from the local game at build time. The [Metal surface hook](../../knowledge-base/en/docs/rsdk-native-metal-hooks.md) receives the camera position and raw tint so the shader can decode terrain tags and calculate wet reflections. This conversion is specific to the pinned game. The mobile preset remains active, atmospheric fades are reconstructed and some character and distant scenery effects use native approximations. Check each scene and the audio on target devices. The original rights holder’s game and asset terms apply. Keep prepared files and installations local.

For your own game, supply your provisioned bundle ID, an opaque 1024 × 1024 PNG icon and an existing signing team. Choose the project’s orientation and a fresh output path.

```bash
python3 runtime-sdk/ios/package-game.py --project "$PROJECT" \
  --esbuild "$OUT/bundler/node_modules/esbuild" --out "$IOS_WORK/organizer" \
  --format archive --team-id "$APPLE_TEAM_ID" --bundle-id "$EGRET_BUNDLE_ID" \
  --display-name "$GAME_NAME" --app-icon "$APP_ICON" --orientation landscape \
  --version 1.0.0 --build-number 1
open "$IOS_WORK/organizer/Game.xcarchive"
```

The local Release archive has a verified development signature. In Xcode Organizer, validate the archive and select distribution signing before upload. The packager performs no upload. Its receipt records `distribution: "organizer"` and `distributionSigned: false`. Select `--format ipa` for a development export to registered devices. Neither local output establishes App Review acceptance.

## Check a local App Store export

For a game you can distribute, start with the Organizer settings above and a new build number. Use certificates with private keys and matching profiles already on the Mac, first for development and then for App Store distribution with an explicit app ID. Xcode selects them locally. No provisioning updates, uploads or tester invitations run here. Set `PRIVACY_FILE` to the publisher's reviewed PrivacyInfo.xcprivacy file. Omit that option if the project supplies `native/ios/PrivacyInfo.xcprivacy` or the publisher confirms no declaration is required.

```bash
python3 runtime-sdk/ios/package-game.py --project "$PROJECT" \
  --esbuild "$OUT/bundler/node_modules/esbuild" --out "$IOS_WORK/store" \
  --format app-store --team-id "$APPLE_TEAM_ID" --bundle-id "$EGRET_BUNDLE_ID" \
  --display-name "$GAME_NAME" --app-icon "$APP_ICON" --orientation landscape \
  --version 1.0.0 --build-number 2 --privacy-manifest "$PRIVACY_FILE"
python3 runtime-sdk/ios/ios_privacy.py "$IOS_WORK/store/Game.xcarchive" --json
```

Review `release-check.json` if generated, including when export fails. Its `artifact` identifies the archive or exported IPA. A passing archive can still fail export. This single-app route checks the SDK (26 or later), icon, launch configuration, secure transport setting and absence of QA file sharing, extensions and bundled debug files. On export it verifies the distribution certificate, team, exact app, profile, signed capability grants and disabled debugger. It conservatively requires the TestFlight beta entitlement in both profile and signature. See [TN3125](https://developer.apple.com/documentation/technotes/tn3125-inside-code-signing-provisioning-profiles). Require a matching IPA digest and a completed `package-receipt.json` with `distributionSigned` and `exportedApp.distributionProfileVerified` both true. Apple validation, processing, installation and review are separate steps.

The scanner checks selected imports and selectors for file timestamps, boot time, disk space, active keyboards and user defaults per bundle. A missing reason or unreadable image blocks the store route. Static checks can miss dynamic calls or flag unrelated selectors. Check actual uses against [approved reasons](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api), [SDK requirements](https://developer.apple.com/support/third-party-SDK-requirements/) and [privacy disclosures](https://developer.apple.com/app-store/app-privacy-details/). The tool never selects reasons. The iOS release decoder uses Rust core and alloc with system allocation and math. An abort no longer pulls in a device-side backtrace symbolizer and its file metadata access.

Keep the exact archive, receipt and sibling `symbols/` directory private. The dSYM UUID must match the app, with Objective-C and Rust source locations. Both the minified scene and its external source map have SHA-256 bindings. The map can include game source. Never ship it in an app or commit these outputs. Test phone orientation separately from resizable iPad windows. Select an installed tablet explicitly with `verify-simulator.py --device-name "iPad (A16)"` alongside the usual app and output arguments.

## Optional Game Center plugin

Store this data in `native/ios/plugins.json` next to the game's project metadata. Omit the file to leave GameKit unlinked. Use your own identifiers from App Store Connect and enable Game Center for the App ID and signing profiles. Both lists are required. Each admits up to 100 unique IDs matching `[A-Za-z0-9][A-Za-z0-9._-]{0,99}`. An empty list disables that panel. The package command regenerates settings, framework selection and entitlements. Keep only the reviewed privacy manifest, plugin configuration, optional origin profile and media pack settings there. Never put signing keys or executable scripts there. Supply a privacy declaration once, in the project or through the CLI.

```json
{"schemaVersion":1,"gameCenter":{"leaderboardIDs":["island.best"],"achievementIDs":["island.first"]}}
```

```js
async function showScores(services, signal) {
  if (!services.sharedGameCapabilities.includes('host.gameCenter')) return false;
  try {
    const call = request => services.host.call('egret.gameCenter', request, signal);
    const player = await call({ operation: 'authenticate' });
    if (!player.authenticated) return false;
    await call({ operation: 'showLeaderboards' });
    return true;
  } catch {
    return false;
  }
}
```

Call this from a player action. Preserve offline play on cancellation or unavailable service. The same channel supports `status`, `showAchievements`, `submitScore` with leaderboardID and a safe integer score, and `reportAchievement` with achievementID and integer percentComplete from 0 through 100. An AbortSignal stops waiting. It cannot reverse a score already sent. Check [Game Center](https://developer.apple.com/game-center/) authentication, system UI and submitted results on a configured account before release.

## Sign in with Apple and StoreKit 2

Select one or both services in `native/ios/plugins.json`. The optional `gameCenter` entry can share this file. Register the App ID, sign-in capability, matching profiles and products in the relevant Apple accounts. Use 1–100 unique product IDs with the same spelling rules as the leaderboard IDs. The packager links only selected services.

```json
{"schemaVersion":1,"signInWithApple":{},"storeKit":{"productIDs":["island.coin","island.pass"]}}
```

For EGS, include the lobby origin in `native/ios/network.json`, for example `{"schemaVersion":2,"origins":["https://api.example.org"],"webSocketRedirects":"reject"}`. The CLI discovers this file. Wing also passes its exact path to older kits and verifies the prepared origins. A second profile is rejected. Include any Wing tuning origin too. Configure the [EGS lobby](../../GameServer/examples/lobby/README.md) separately. Keep private keys, tokens and signed orders out of project files, logs and saves.

Use the matching EGS client build. For a shared game that needs EGS, include `network` in `requires`. Verify `services.network` before creating the cloud client. Check `services.sharedGameCapabilities` for `host.signInWithApple` and `host.storeKit`. Call sign-in and purchase from player actions. An existing EGS login also works for purchases.

```js
import { createAppleGameCloud } from '@egret/egs-client/cloud-native';

const cloud = createAppleGameCloud(services, { url: 'https://api.example.org/lobby' });
const { apple } = cloud;
await apple.signIn();
await apple.recover();
const items = await apple.products();
const buy = async id => {
  const order = await apple.purchase(id);
  if (order.status === 'purchased') return apple.entitlements();
  return order.status;
};
```

Display Apple's localized prices. Serialize operations. On login, foreground return and a changed `await apple.updates()` revision, call `recover()` and refresh `entitlements()`. Bind a player-visible restore button to `restore()`. It also checks previously granted items missing on this device against EGS. Retry failed confirmations. Never grant from a local receipt or a pending or canceled purchase. After a timeout, reuse the same unique request ID for the same `consume(productID, quantity, requestID)` action. Use `apple.account()` to obtain the configured account deletion page. `apple.revoke()` leaves the account intact. If EGS rejects a mismatched Apple identity before revocation, the current session remains active. If the final reply is lost, sign in again. Call `cloud.dispose()` on shutdown.

Exercise two accounts on one device, cancellation, delayed approval, interruption before finish, refunds and restoration in a configured sandbox before release. Controlled local checks do not prove service eligibility. See [unfinished transactions](https://developer.apple.com/documentation/storekit/transaction/unfinished) and [Sign in with Apple](https://developer.apple.com/documentation/signinwithapple/verifying-a-user).

## Build a playable development IPA

On a Mac with Xcode, build the workspace using the versions above and install the Rust `aarch64-apple-ios` target. Set `EGRET_BUNDLE_ID` to your registered app identifier and `APPLE_TEAM_ID` to its signing team. Xcode must already have a development certificate and a current provisioning profile that covers the app and the iPhone you will use. The packager uses Xcode's **Debugging** export method and existing signing assets. [Apple’s guide to development devices](https://developer.apple.com/documentation/xcode/distributing-apps-to-your-development-devices)

For the two-party Fodder Yard game, use JDK 17 and the SnowTemple sources at commit `4172514e` in a sibling `PortedGamesEgret` checkout. The preparer verifies the original game and asset hashes and retains the notices. For your own game, pass your project directory containing `project.json` to `--project`. Run these commands from the repository root and write their output to a local temporary directory. Cloud-synced folders can add Finder metadata to a signed app and cause signature verification to fail. [Fodder Yard source and play guide](../../knowledge-base/en/docs/native-portable-model.md#carrying-a-fight-into-the-second-party)

```bash
IOS_WORK="$(mktemp -d "${TMPDIR:-/tmp}/egret-ios.XXXXXXXX")"
npm install --prefix "$IOS_WORK/bundler" --no-save --ignore-scripts esbuild@0.28.2
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs \
  ../PortedGamesEgret/SnowTemple "$IOS_WORK/yard" --encounters
python3 runtime-sdk/ios/package-game.py \
  --project "$IOS_WORK/yard" --esbuild "$IOS_WORK/bundler/node_modules/esbuild" \
  --bundle-id "$EGRET_BUNDLE_ID" --team-id "$APPLE_TEAM_ID" --out "$IOS_WORK/package"
```

The `ipa` field in `$IOS_WORK/package/package-receipt.json` gives the relative path to the exported IPA. The receipt also gives its byte length and SHA-256. The same directory contains `Game.xcarchive`, the `export/` directory and the build logs. The packager verifies the arm64 executable, signing identity, development profile and prepared game resources in both the archived app and the exported IPA. It builds with QA receipts disabled. If a step fails, keep its log and give the next attempt a new `--out` path.

To play on the registered iPhone, install the exported `.ipa` with Xcode's device manager or Apple Configurator, then tap **Fodder Yard Parties** on the Home Screen. For your own game, set the `name` field in `project.json` to choose the Home Screen label (`CFBundleDisplayName`). The host uses **Egret Runtime** when the field is absent. Keep the archive and a copy of the IPA outside the temporary directory if you need to distribute the same development build again. [Fodder Yard iPhone package and play record](../../verification/devices/ios-snowtemple-game-package-20261129.json)

## Play the complete SnowTemple chapter

The landscape game opens on **风雪山神庙**. Choose **开始上山** for the chapter or **守草料场** for survival. The chapter takes Lin Chong through both yard parties to Lu Qian’s two-phase fight. A clear grades the run and unlocks the next tier. A temple rematch retains the loadout earned on the approach. The survival result keeps the highest wave reached. After a cold launch, **继续上回** restores the active checkpoint, including combatants, projectiles and the random sequence. The left stick moves, the right stick aims, and tapping or holding **出枪** attacks or charges. [Controls, saves and game modes](../../knowledge-base/en/docs/native-portable-model.md#playing-the-complete-snowtemple-chapter-on-android-and-ios)

Use the Mac build and development signing prerequisites above. Check out the original SnowTemple project at `4172514ea4369fd9aaf433403423340e8db072ee` and supply its directory to the preparer. It verifies the original rules, models, motion, scenery and audio inputs, then builds a local game project with their notices. The game owner’s asset terms apply to the generated package. The command exports a development IPA for devices covered by the signing profile. Install the IPA identified by `campaign-ipa/package-receipt.json` and tap **风雪山神庙** on the Home Screen. [Game and asset source](https://github.com/cnedwin/PortedGamesEgret/tree/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple) · [Game source fingerprints](../examples/snowtemple/source.json) · [Audio source fingerprints](../examples/snowtemple/full-audio-source.json)

```bash
IOS_WORK="$(mktemp -d "${TMPDIR:-/tmp}/egret-snow.XXXXXXXX")"
SNOW_SOURCE=../PortedGamesEgret/SnowTemple
GAME=runtime-sdk/examples/snowtemple
npm install --prefix "$IOS_WORK/bundler" --no-save --ignore-scripts esbuild@0.28.2
BUNDLER="$IOS_WORK/bundler/node_modules/esbuild"
node "$GAME/prepare-portable-duel.mjs" "$SNOW_SOURCE" "$IOS_WORK/campaign" --full
python3 runtime-sdk/ios/package-game.py \
  --project "$IOS_WORK/campaign" --esbuild "$BUNDLER" --out "$IOS_WORK/campaign-ipa" \
  --bundle-id "$EGRET_BUNDLE_ID" --team-id "$APPLE_TEAM_ID"
```

The iOS game uses `host.text.rasterizeGlyphs(characters, cellSize, fontSize)` to build its Chinese HUD from system fonts. CoreText returns an alpha atlas and an advance for each Unicode scalar. The optional `host.audio` service plays declared assets through AVAudioEngine. Its `play(path, {first, count, loop, gain, pan})` method addresses offsets in source sample frames and returns a voice ID, or zero when playback is refused. Use `gain`, `stop`, `alive` and `master` to control the mix. The campaign includes eleven WAV files covering music, ambience and two cue banks, and eight voiced lines in MP3. Footfalls use the posed foot and ground surface. The game saves mute and volume, and the host pauses playback when the app goes to the background. [Portable host types](../project/android-player-portable.d.ts) · [Original music and sound effects](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/docs/audio-source.md) · [Dialogue provenance](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/assets/dialogue/README.md)

### Verify gameplay and audio

Run the following commands on the prepared project to check the selected rules and resources, play through chapter and survival, compare cold-restored and uninterrupted combat, and inspect the native scene packets. The final three commands create a separate diagnostic project with the original test player, run the complete route with controlled host ports, and check its local receipt. Package the original `campaign` directory for players.

```bash
node "$GAME/check-full-project.mjs" "$IOS_WORK/campaign" "$SNOW_SOURCE"
node "$GAME/check-full-game.mjs" "$IOS_WORK/campaign" "$SNOW_SOURCE" "$BUNDLER"
node "$GAME/check-full-checkpoint.mjs" "$IOS_WORK/campaign" "$SNOW_SOURCE" "$BUNDLER"
node "$GAME/full-scene-check.mjs" "$IOS_WORK/campaign" "$BUNDLER" "$SNOW_SOURCE"
node "$GAME/prepare-full-playtest.mjs" "$IOS_WORK/campaign" "$SNOW_SOURCE" "$IOS_WORK/campaign-qa"
node "$GAME/full-scene-check.mjs" "$IOS_WORK/campaign-qa" "$BUNDLER" --qa-receipt "$IOS_WORK/local-playtest.json"
node "$GAME/check-full-playtest.mjs" "$IOS_WORK/local-playtest.json"
```

To keep the diagnostic and player builds side by side on a registered phone, set `EGRET_QA_BUNDLE_ID` to a separately provisioned app identifier and `IPHONE` to your connected device. Export and install the diagnostic IPA, then open **风雪山神庙 玩法验收** and leave it in the foreground. The diagnostic drives the game’s touch controls with a fixed seed and counts any external input.

```bash
python3 runtime-sdk/ios/package-game.py \
  --project "$IOS_WORK/campaign-qa" --esbuild "$BUNDLER" --out "$IOS_WORK/diagnostic-ipa" \
  --bundle-id "$EGRET_QA_BUNDLE_ID" --team-id "$APPLE_TEAM_ID"
```

When the survival run ends, copy and check the app-private receipt.

```bash
SAVE_FILE="$(node -e "process.stdout.write(require('node:crypto').createHash('sha256').update('snow-temple-device-playtest').digest('hex'))").save"
xcrun devicectl device copy from --device "$IPHONE" --domain-type appDataContainer \
  --domain-identifier "$EGRET_QA_BUNDLE_ID" \
  --source "Library/Application Support/egret-project-saves-v1/$SAVE_FILE" \
  --destination "$IOS_WORK/playtest-receipt.json"
node "$GAME/check-full-playtest.mjs" "$IOS_WORK/playtest-receipt.json"
```

The checker requires two chapter clears, both boss phases on each tier, the resulting unlocks, a separate tier-two temple rematch with the earned loadout and unchanged grade and unlock records, a survival result at wave eight or later, and release of every logical contact. The hosted simulator job takes a shorter route to the second party. For system-level acceptance, use the player build to exercise UIKit input, Home and cold restore. Launch with `--egret-audio-meter` to collect mixer frame counts and peak levels in `Library/Caches/egret-audio-meter.json`. The meter observes app output without using the microphone or recording audio. The ambient playback session respects iPhone Silent Mode and screen locking. [Apple ambient audio session](https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/ambient) · [Campaign verification record](../../verification/devices/ios-snowtemple-full-game-20261129.json)

## Archive and export a signed IPA

For a larger model with an embedded PNG, prepare the portable project before creating the Apple bundle. The build converts the embedded base-color PNG into RGBA and packages it with the original mesh. The app reads that prepared model through the same named chunk reader used for other game assets.

```bash
node runtime-sdk/examples/portable-model/prepare.mjs "$OUT/model-project"
node runtime-sdk/ios/prepare.mjs --esbuild "$OUT/bundler/node_modules/esbuild" \
  --project "$OUT/model-project" --out "$OUT/model-scene"
EGRET_QA_RECEIPT=ON EGRET_BUNDLE_ID=com.example.egret.modelqa \
  bash runtime-sdk/ios/build.sh device "$OUT/model-qa" "$OUT/model-scene"
```

The hosted workflow builds an unsigned arm64 archive for the model QA app and records its SHA-256 in the job summary. For phone testing, use your registered bundle identifier, signing identity and provisioning profile. The QA app records model reads and the rendered samples in its Documents directory. The simulator check compares the staged model length against a canceled read and a complete seven-chunk retry, then checks the foreground mesh, its texture, the rear mesh, the HUD, and the recovered frame. The receipt distinguishes an outstanding canceled pull from a stale completion discarded by the native reader.

The device project can also archive without distribution credentials. To export a signed build, set your registered bundle ID before generating it. Select your development team, signing certificate and matching provisioning profile in the generated Xcode project's Signing & Capabilities. Use Product → Archive with a generic iOS device destination. In Organizer choose Distribute App and the method applicable to your account and devices. Export the signed IPA and keep the matching archive and export settings for subsequent versions.

From the same Mac you can repeat the signed archive with the selected team and an export options plist produced by Xcode for your distribution method. The wrapper takes the already generated project and fresh output directories. It writes the IPA checksum after export.

```bash
export APPLE_TEAM_ID='YOUR_TEAM_ID'
bash runtime-sdk/ios/package-device.sh "$OUT/custom-build/device/EgretIosPlayer.xcodeproj" \
  "$OUT/MyGame.xcarchive" "$OUT/ipa" "$EXPORT_OPTIONS_PLIST"
```

The hosted build checks the unsigned arm64 archive and records its digest in the job summary. Build the archive on your Mac using the project, bundle ID and entry above. Development IPA export and physical installation use the application owner’s signing identity, provisioning profile and registered device.

### Export a dedicated device QA app

Build the default reference scene with `EGRET_QA_RECEIPT=ON` and a separate registered QA bundle ID. Sign and export through the same Xcode flow.

```bash
export EGRET_BUNDLE_ID='com.example.egret.qa'
EGRET_QA_RECEIPT=ON bash runtime-sdk/ios/build.sh device "$OUT/qa-build" "$OUT/scene"
bash runtime-sdk/ios/package-device.sh "$OUT/qa-build/device/EgretIosPlayer.xcodeproj" \
  "$OUT/EgretQA.xcarchive" "$OUT/qa-ipa" "$EXPORT_OPTIONS_PLIST"
```

Use a fresh installation of that QA app on an authorized device via Xcode. It runs the fixed diagnostic on launch and writes `egret-ios-receipt.json` to its Documents folder. With device trust established, copy that file through Apple device file sharing, terminate and reopen the QA app to collect a second receipt, and keep the first under a different name. The QA build enables file sharing for its own Documents; ordinary game builds keep this disabled. The fixed scene diagnostics use controlled native contact objects and stage coordinates. Physical finger gestures, OS background/resume, safe-area rotation and frame time remain separate device checks.

The signer supplies an Apple development/distribution team, certificates and the appropriate device provisioning. Hosted macOS CI can compile an unsigned arm64 archive. It cannot supply those credentials or connect to a local USB iPhone.

## Optional on-demand media

Keep the first playable section and offline fallback inside the app. In `native/ios/asset-packs.json`, select only later content by its exact project path. Without this file the app continues to bundle all its media. Use the Wing native build or `package-game.py` to stage the files.

```json
{
  "schemaVersion": 1,
  "baseURL": "https://cdn.example.org/island",
  "budgetBytes": 67108864,
  "packs": [{"id": "chapter-2", "assets": ["music/level2.wav", "models/island.glb"]}]
}
```

Use a canonical HTTPS base with a DNS hostname, no credentials, explicit port, trailing slash, query or fragment. Give each of 1–64 groups a unique ID matching `[a-z][a-z0-9-]{0,39}`. List up to 4,096 paths total. Only PNG, JPEG, WAV and self-contained GLB are supported. Include every alias of a physical asset in the same group. Keep at least one local asset. Choose a cache budget of 1 MiB–1 GiB large enough for all simultaneously active files. Test launch and the entire opening section offline.

Only bundled models contribute to the app's ASTC cache. A downloaded GLB can reuse a matching cached texture from a local model, with the original image as a fallback.

With media packs enabled, new Wing exports keep the same eight active reads and 512 waiters. Up to six reads can wait on uncached packs. Wing leaves room for a cache candidate and a bundled asset such as UI or audio. The native host rechecks the file for a reserved cache read. If the file has disappeared or fails validation, the read reports `NotReadableError` and frees its slot without starting or joining a download. The game can retry with a new read. Re-export older Wing projects to use this scheduling. Custom readers still share the eight-read limit.

Publish only the contents of the verified `asset-packs/` folder under the base URL before releasing the app. Serve `asset-<sha256>.data` as immutable unencoded bytes without redirects. Support byte ranges for resumption. A full 200 response restarts the transfer. Preserve files for installed versions. The app reads its own bundled manifest and retrieves individual files on first access. Existing game paths stay the same. The app checks stored size and SHA-256 before atomic promotion and on cache reuse. Pinned files survive eviction. Provide a retry or offline path when a load fails. Group membership helps deployment and does not automatically preload an entire chapter.

This is a publisher-hosted media cache. Apple asset hosting and executable updates are outside its scope. A new manifest requires a new app build. Test your actual endpoint, missing files, interrupted transfers, relaunch and low storage. Keep private symbols, signing files and upload credentials off the media server.

## Observe an extended simulator session

Use a normal simulator build and a fresh results directory. The command creates its own simulator, launches the app with `--egret-soak`, records measurements and removes that simulator on exit.

```bash
python3 -B runtime-sdk/ios/verify-simulator.py --app "$OUT/build/simulator/product/EgretPlayer.app" \
  --id "$EGRET_BUNDLE_ID" --out "$OUT/observations" --soak-seconds 600
```

Choose 10–3,600 seconds. The collector saves a cumulative sample about every ten active seconds in `submissions.jsonl`. Each includes successful CPU submission intervals, their 50th, 95th and 99th percentiles rounded up in milliseconds (1,001 means over one second), the longest gap, target rate, interruptions, thermal state and process footprint when available. It rejects gaps in reporting, process replacement and serious or critical pressure. The measurement omits time in the background. Idle scenes may stop submitting and trigger a stall. Compare matching workloads. This check cannot establish hardware presentation timing, battery drain or physical device temperature. The sampler is excluded from non-inspectable device releases.

## Frame storage

The renderer takes one synchronous copy of each frame packet or geometry batch before re-entering JavaScriptCore. A resize retry keeps the original capture. Two CPU slots of up to 2 MiB each can be reused after the last reader releases the snapshot. No borrowed JS pointer survives the transfer.

The Metal encoder packs project vertices, indices and optional colors into one upload. Legacy vertices and changed World3D instance ranges use the same cache. Confirmed meshes and unchanged instance data keep their existing residency rules. Three upload slots up to 256 KiB each and three up to 2 MiB each grow on demand. A submitted slot becomes reusable only after its command completes. If all suitable slots are busy, or a payload is larger, a temporary allocation avoids blocking. Memory warnings and renderer teardown clear both caches. The limits cover cached payloads only. In-flight commands, temporary allocations and driver overhead are separate.

## Verify a build

When the app becomes inactive, the iOS host pauses new draws. Before it releases the frame resources and command queue, it waits for Metal to schedule the most recently committed command buffer. Texture uploads, presentation and readback share that queue. The Fodder Yard simulator check requires `gpuWorkScheduled` to be true in the receipt for a system background transition. The earlier process exit on a physical iPhone is tracked in the [device record](../../verification/devices/ios-snowtemple-game-package-20261129.json). [Apple’s Metal backgrounding guidance](https://developer.apple.com/documentation/metal/preparing-your-metal-app-to-run-in-the-background)
To test a Home Screen round trip with the same process ID, temporarily turn off **Settings → Developer → Fast App Termination** and restore its previous setting afterward. With it on, iOS terminates the backgrounded game, so reopening tests recovery from the saved checkpoint. [Apple Developer Technical Support](https://developer.apple.com/forums/thread/840468)

The hosted macOS 15 ARM64 gate explicitly pairs Xcode 26.2 with iOS SDK and Simulator runtime 26.2 instead of using the runner’s older default Xcode. Run the verifier with optional exact `--runtime-version` and `--device-name` values to avoid silent drift. Before installation the bootstrap requires a live SpringBoard process. Only the new readiness probe is repeated. Each app installation and launch is still attempted once; the existing composed-screen wait and all receipt/pixel checks retain their previous bounds. A failed stage is preserved as `simulator-failure.json` with OS service diagnostics. [Runner toolchain inventory](https://github.com/actions/runner-images/blob/macos-15-arm64/20261123.0558/images/macos/macos-15-arm64-Readme.md).

```bash
node --test runtime-sdk/ios/scene.test.mjs runtime-sdk/ios/assets.test.mjs runtime-sdk/ios/images.test.mjs runtime-sdk/ios/project-2d.test.mjs
xcrun --sdk macosx clang -Wall -Wextra -Werror -fobjc-arc -O2 -framework Foundation -framework JavaScriptCore -framework Metal -framework AVFoundation \
  runtime-sdk/ios/test-binary-bridge.m runtime-sdk/ios/app/AssetReads.m runtime-sdk/ios/app/FrameBuffers.m -o "$OUT/check-bridge"
"$OUT/check-bridge" "$OUT/scene"
node runtime-sdk/ios/check-metal-project.mjs
cargo test --locked --offline --manifest-path runtime-sdk/native/Cargo.toml
python3 runtime-sdk/ios/verify-simulator.py --app "$OUT/build/simulator/product/EgretPlayer.app" --out "$OUT/evidence"
node runtime-sdk/ios/check-receipt.mjs "$OUT/evidence/receipt.json" "$OUT/evidence/restart-receipt.json"
```

The verifier creates a temporary simulator, opens the app and retrieves its receipt. It compares the JSC frame hashes for ticks 0 and 7 with captures from the original Node fixture. With a Metal device it also requires four reference pixels, a changed animation frame, a missing-page error after release, byte-identical restored pixels and four corresponding game pixels in the composed Simulator screenshot. Closing the JS scene must release one atlas. The input diagnostic compares controlled native two-contact routing, drag outside, cancellation before pause, stale-contact refusal and a fresh contact after resume. A second launch of the same installed simulator bundle must read the first launch’s Chinese and emoji save, then remove it. The receipt records an unavailable simulator GPU separately. Physical iPhone signing, OS-delivered touch gestures, actual background/foreground behavior, thermal load and frame times require a phone run.

Apple CI at `b8652115` compiled the simulator and unsigned arm64 apps. iOS Simulator 26.2 reported `Apple iOS simulator GPU`, matched four offscreen reference samples and four points on the composited screen, rebuilt the same pixel buffer after release, and returned one atlas at close. The two animation frames produced distinct pixel hashes. [Run and screenshot](https://github.com/cnedwin/Egret_rebuild/actions/runs/45948081738)

PR #584 head 695435c repeated those Metal and screen probes on iOS Simulator 26.2, verified the seven controlled touch events, and reopened the Chinese/emoji save in a separate process. The first run timed out at simctl launch; the unchanged-head rerun passed. [Run](https://github.com/cnedwin/Egret_rebuild/actions/runs/46179680109/job/141088843724) · [Receipts and screenshot](https://github.com/cnedwin/Egret_rebuild/actions/runs/46179680109/artifacts/15277177398) · [Unsigned arm64 archive](https://github.com/cnedwin/Egret_rebuild/actions/runs/46179680109/artifacts/15276974566). The simulator test uses controlled native objects, not physical finger gestures; signing and installation are still open.

## Standalone 2D effects and runtime images

A portable game can render trimmed and rotated atlas regions (EGR3), indexed triangles (EGR4), and EGR5 materials with linear filtering, additive or multiplicative blending and per-vertex RGBA tints. EGR6 composes isolated groups with a color matrix, blur, glow or outline. Nested groups follow painter order and the composition clip. The shared protocol permits eight groups per frame, four nesting levels and a maximum logical blur radius of eight. The physical drawable, isolated color targets and filter scratch must fit together within 64 MiB. Legacy World3D profiles keep their transparent EGR2 HUD; the negotiated E3DB profile also composes EGR3–EGR6.

Whole-page bitmap alpha masks are independently admitted through `ui.alphaMask` and the host's `projectMaskVersion` probe. Set `sprite.renderEffect = { alphaMask: bitmap, maskRect: { x, y, width, height } }` and publish the mask image's owned texture page. The rectangle is local to the affected node, not the mask Bitmap's stage transform. Metal maps physical fragment centers to logical stage and effect-local coordinates, samples the nearest alpha texel within half-open bounds, and multiplies the final premultiplied color after blur, color matrix and glow. No additional effect target is allocated; mask residency and same-slot replacement use the existing page lifetime. This works for standalone EGR6 and an advanced E3DB HUD. The Metal CI fixture generates actual display-list captures and checks five cases, thirty analytical pixels, a missing page, replacement and same-tick recovery. Physical iPhone coverage for this new profile remains separate.

When porting a browser game, check its masks, clips and materials. Generated shape-mask page publication, a rectangular clip rotated away from the screen axes or sheared, erasing outside of the group of an effect, and persistent GPU layers require further portable host support. Screen blending, and erasing from the group of an effect, are drawn as [EGR8](../../knowledge-base/en/docs/rsdk-native-spine-tint.md). Ordinary filled Graphics paths use the indexed mesh route. See the [browser shared-frame contract](../../knowledge-base/en/docs/shared-render-profile-contract.md).

iOS supplies `host.images.decode(bytes, signal?)` for complete single-frame PNG, JPEG and still WebP data, including orientation. It returns a genuine Egret image with top-left, straight-alpha sRGB pixels. The limit is 16 MiB of encoded data, 4,096 pixels on either axis; the engine's own image limits apply as well. `host.assets.readBytes(path, signal)` reads a declared asset up to 256 KiB. For larger packaged files, assemble `host.assets.readChunks(path, signal)` into a bounded byte array before decoding. Decoding runs synchronously and rejects an already-aborted signal. Closing the scene ends the host image service.

Some encoders store 4:4:4 baseline JPEGs as two vertically stacked blocks per component. If ImageIO decodes the pixels but reports an unexpected end of file, the decoder checks the supported single-scan layout, each coded block and the final padding before accepting the image. A truncated scan with an intact end marker still fails.

`host.images.page(slot, image)` produces a page for `currentPages()`. Use its `source` for the texture bound to the display object. `host.images.updateRegion(page, x, y, patchImage)` produces a replacement with the same slot and dimensions. To resize, use `page(slot, anotherImage)`. Bind a texture lease for the new source and publish the new descriptor in a fresh `currentPages()` array. A patch creates a new immutable CPU image and uploads the entire revised page. Metal charges the old and new allocations together against the 64 MiB atlas budget during standalone 2D replacement. If the upload is refused, the previous texture survives in that slot. Requesting the same frame index again reuses its capture. Renderer reconstruction uploads the current descriptors from their CPU images.

The [seven-panel game](examples/advanced-2d/board.mjs) exercises these APIs through ordinary Egret display objects. On a Mac, run `node runtime-sdk/ios/examples/advanced-2d/prepare.mjs <new-project-directory>`, then package that project using the development IPA command above. Tap the stage to advance. The board saves its current panel. Use `node runtime-sdk/ios/examples/advanced-2d/check-screen.mjs <panel> <system-screenshot.png>` to verify the artwork against sampled reference colors. The named panels are `atlas`, `mesh`, `material`, `effects`, `png`, `patch` and `jpeg`. [Device verification](../../verification/devices/ios-advanced-2d-device.json)

On November 30, 2026, seven system-delivered XCTest taps cycled through all seven panels on an iPhone 15 Pro Max. The patch panel matched after pressing Home and reactivating the game. The JPEG panel matched after termination and a cold launch. [Touch and lifecycle verification](../../verification/devices/ios-advanced-2d-touch-20261130.json)

## Composable Standard material maps

A native player with `worldComposableVersion() >= 4` admits `world3d.composablePbrMaps` independently of the lighting and shadow options. Use `createPortableWorld3D(view, {composableWorld3D:true, composablePbrMaps:true, residentGeometry:true, streamGeometry:true})`. Standard material `emissiveMap` is sampled from the resident sRGB color view and multiplies the existing emission factor. `occlusionMap` uses the linear data view's red channel with `occlusionStrength` (0–1), affecting ambient and hemisphere light only. UV0 and the existing repeat/linear/mipmapped sampler contract are required. No extra material shader or texture cache is exposed.

The Metal compositor resets both bindings on every draw and retains the existing order, skinning, instances, alpha, shadow and geometry transactions. The native Mac fixture exercises a mixed instanced/ordinary scene with analytical color probes, refused texture usage, same-slot page replacement without geometry or instance replay, full recovery, retained direct lighting and resource retirement. The fixture does not establish physical iPhone performance or support for other material/effect features.

The [composable particle guide](../../knowledge-base/en/docs/rsdk-native-composable-particles.md) describes v5 additive groups and its separately recorded native verification.

## Whole-run text and shared UI pages

A native game can require `ui.text` in both its shared definition and `nativeCapabilities.required`. A new Apple host exposes `host.raster` only when it provides the image decoder, whole-run measurements, ink metrics, grapheme boundaries and drawing operations, together with manifest chunk reading. Old hosts with only `host.text.rasterizeGlyphs` retain that distinct glyph-atlas capability. Strict exporter admission describes the current source player, not an installed third-party archive.

CoreText shapes each complete string using the selected system family, requested weight/italic style and native font fallback. `measureText` returns advance widths; `measureTextInk` reports ascender, descender and a signed ink rectangle in baseline coordinates; `graphemes` returns native composed-character segments with valid UTF-16 boundaries. `drawText` paints styled runs from the logical top of their ascent boxes, using the requested maximum width, fill and optional outline radius. It publishes owned, top-to-bottom straight sRGB RGBA8 pixels. Games should use real measured advances and grapheme boundaries in their existing line-breaking layout.

```js
const runs = [{ text: 'Egret 白鹭 Á 👩‍👧', size: 24, weight: 600, fontFamily: 'sans-serif' }];
const [width] = host.raster.measureText(runs);
const [ink] = host.raster.measureTextInk(runs);
const image = host.raster.drawText(280, 48, [{
  ...runs[0], x: 6, y: 4, maxWidth: 268,
  color: '#f4e8d0', strokeWidth: 1, strokeColor: '#305070'
}]);
```

Within `openSharedGame` or `openEngineProject` setup, `services.raster.acquireText(width, height, runs)` reuses the existing leased text-page cache. The game uses a Bitmap and releases its lease at replacement/close, not a second texture store. PNG assets use `loadPng(path, width, height, signal)` through the manifest chunk reader and the same ImageIO decoder as `host.images`, with an 8 MiB encoded limit and exact requested dimensions. The raster limit is 1,048,576 pixels, 4,096 per axis, at most 256 runs and 4,096 UTF-16 units per run (43,690 combined text/family units). Explicit cancellation or scene close refuses new raster operations and aborts pending file reads.

Native font choice and Unicode implementation can differ by platform and OS version. This service does not yet advertise the full optional Paragraph geometry/font-set provider support. It does not embed external fonts or a WebView. The focused JS tests exercise capability negotiation, invalid UTF-16, ownership, cancellation and actual shared-game page leases. On macOS, the iOS workflow compiles `test-run-raster.m` and the same production CoreText/JavaScriptCore binding files to check real shaping, fallback, outline, graphemes and RGBA pixels. These are not physical iPhone qualification.
## Native single-line and multiline editing

Within an existing shared native game, use the same `services.editText(options, signal)` contract as Android and HarmonyOS. Declare `host.textEditor` in `nativeCapabilities.required` when the game cannot run without it. The iOS host only advertises the capability when its native editor version and request wake bridge are present; older binaries refuse it.

```js
const result = await services.editText({
  text: '名字', multiline: false, maxLength: 24,
  onFocus() { /* native focus reached */ },
  onChange(text) { /* committed native text */ }
}, lifetime.signal);
if (result.status === 'confirmed') saveName(result.text);
```

The UIKit overlay uses UITextField or UITextView, the system keyboard and native selection. Its safe-area and keyboard constraints adapt to viewport changes. Return confirms single-line input; multiline Return inserts a newline, with explicit Done and Cancel buttons in both layouts. Their words come from UIKit in the language of the system. The `CFBundleLocalizations` of the app name English, Simplified and Traditional Chinese; in another language they are in English. A host with `host.textEditorValue` gives `onFocus` an object whose `setText(text)` writes into the open field, for example to take away characters that a game does not allow. Marked text is left alone until it is committed. Marked IME text is not filtered or sent as a committed change. Done while marked commits the candidate first, leaving confirmation for another explicit action. Options include `inputMode: 'tel'`, `digitsOnly`, and a UTF-16 limit of 1–8192. A second request retires the first; backgrounding cancels, and abort/close remove the overlay and refuse late callbacks. Editing does not require a network provider or change whole-run text rendering.

The focused JS regressions exercise the shared API, cancellation, replacements, callback ordering, UTF-16 limits and capability handshake. The iOS simulator reference app runs a controlled UIKit check on both launches for actual first responder, text/selection changes, marked-text suppression/commit, confirm/cancel, digits-only input and stale controls. Its `nativeEditor` receipt is required by `verify-simulator.py`. The source and test runner are shared with the production UIKit owner; simulator or physical iPhone results must be recorded separately. Human Chinese IME, direct hardware keyboard operation and physical iPhone layout testing remain separate acceptance.

## Scene-linear post and HUD composition

Players with native composable revision 7 admit the independent `world3d.composablePost` capability. Use `createPortableWorld3D(view, {composableWorld3D:true, composablePost:true, residentGeometry:true, streamGeometry:true})` and return a bounded `post` descriptor alongside scene/camera (for example `{exposure:1.25,bloom:{threshold:1,knee:.25,intensity:.8,levels:3},fxaa:true,vignette:.3}`). Omitting the descriptor returns to the original rendering path.

Metal uses a scene-linear RGBA16Float world attachment and matching opaque, normal alpha and additive pipelines. The existing depth, fog, material, skin and instance paths remain in force. The existing World3D five-tap thresholded downsample and additive eight-tap upsample produce bloom. HDR values survive until the final ACES/exposure/brightness, saturation, contrast and vignette resolve. Optional FXAA uses the same display-encoded RGBA8 intermediate and decodes into the final sRGB target. Only effective bloom levels that fit the output are allocated. The EGR6 transparent HUD draws afterwards; none of its colors are graded or bloomed. The shared decoder charges the exact target layout, reuses the layout between equal sized frames, and the renderer releases it on disable/resize/recovery. The feature has no custom post hook, SSAO or arbitrary post shader interface yet.

The Mac Metal fixture compares analytical legacy/scene-linear normal/additive pixels, a grading state, edge smoothing, off-object bloom, unchanged advanced HUD, target allocation reuse, disable/reenable, resize and byte-identical same-tick recovery with no steady geometry/instance uploads. The fixture is not iPhone performance or complete original-game visual parity.

## Opt-in native HTTPS and WSS

The app is offline by default. Prepare the same game with an explicit network origin profile only when needed:

```json
{"schemaVersion":2,"origins":["https://api.example.invalid","wss://socket.example.invalid"],"webSocketRedirects":"reject"}
```

```bash
node runtime-sdk/ios/prepare.mjs --project "$GAME" --esbuild "$BUNDLER" --network ./network.json --out "$OUT/network-scene"
```

The signed IPA helper `package-game.py` accepts the same `--network` flag. Preparation stages a strict, canonical profile; the signed archive checker confirms the packaged resource bytes. The source exporter reports `network` only with the profile selected; the running host separately checks the actual provider version, wake and close callbacks. Both schema 1 and 2 inputs on iOS use strict rejection of WSS redirects. Use `createPlayerNetwork` from `@egret/native-player-network` with the ordinary `host.host` and lifetime signal. Consult [the shared HTTP and WSS contract](../../knowledge-base/en/docs/native-network-production.md) for options and protocol limits.

An ephemeral Foundation NSURLSession uses standard OS TLS trust without cookies, persistent credentials or caching. HTTPS returns the status and approved headers. It supports four in-flight requests, a 12-second timeout and up to 4 MiB per request or response body. Up to four active WSS sockets each support 64 queued messages, one waiting reader and a two-second deadline for graceful code 1000 closure. The limits are 1 MiB per binary message and 256 KiB per UTF-8 text message. An overflowing queue closes the connection. Both transports enforce the packaged scheme, host and port and refuse redirects even to another listed origin.

For UTF-8 text, pass `{allowText:true, signal}` to `network.connect`. Use `sendText(text, signal)` and `receiveText(signal)` for an ordered text stream without a second byte array. On compatible hosts the next read also acknowledges the previous message. Older hosts use a separate ACK. A binary message remains available to `receive()` if `receiveText()` rejects it. Always close the socket after use. A bridge ACK releases queue space. Only an application receipt confirms a game action.

The Node tests verify the shared mailbox and actual profile-enabled and offline-refused exporter. The iOS workflow also compiles the production Foundation provider and runs a controlled native check: NSURLProtocol drives HTTPS response/cancel/bounds, and a controlled WebSocket task drives actual owner, redirect-delegate, ACK, graceful-close and stale callback logic. This does not connect to a real TLS service or qualify a signed iPhone; actual TLS/WSS handshakes, redirected endpoint zero-access and lifecycle observations still need a controlled device run. See [Apple's WebSocket task contract](https://developer.apple.com/documentation/foundation/urlsessionwebsockettask) and [redirection delegate](https://developer.apple.com/documentation/foundation/urlsessiontaskdelegate/urlsession(_:task:willperformhttpredirection:newrequest:completionhandler:)).

## Native boundary

`egret_frame2d_create/page/decode/destroy` in `runtime-sdk/native/include/egret_frame2d.h` use a decoder owned by one render thread. Slots 1–255 register validated dimensions after a successful GPU upload. Slot 0 is white for solid primitives. A zero size releases an existing slot. A decoded frame borrows the decoder's vertex and draw storage until the next decode or destruction. Each draw carries its texture page, vertex range, opacity, UV crop and top-left physical scissor. A failed decode clears the output view.

With `residentGeometry: true`, Metal accepts E3D3/E3D4/E3D6 for the acknowledged predecessor. A missing base recovers the same tick as a full frame. Replacing the renderer starts a fresh mesh bank.

The baseline EGR2 profile draws nearest-sampled quads over an opaque clear, including texture alpha, crop and axis-aligned clips. Native 3D uses the Rust interface in `egret_world3d.h` for rigid meshes and E3D5 skinned meshes with four weights per vertex. The iOS host supports system-font whole-run text raster, glyph atlases and playback of named audio assets. The independently negotiated E3DB additions support fill and point lights/fog (v2), one directional shadow (v3), the two Standard material maps (v4), additive particle instance alpha (v5), planar reflection (v6), scene-linear post (v7), and [per-use samplers](../../knowledge-base/en/docs/rsdk-native-composable-samplers.md) (v8). Independent UI alpha masks extend EGR6. Other shadow/effect modes and human IME qualification remain open. The host provides touch, app-private storage and reconstruction of live texture pages after backgrounding. [JavaScriptCore](https://developer.apple.com/documentation/javascriptcore) · [MetalKit](https://developer.apple.com/documentation/metalkit/mtkview)

The combined RSDK candidate `efdc4d06577d9c31bcf39a12ae3d363d8ae62dc2` also passed the actual [Xcode and iOS Simulator job](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/job/141101093730). Its two independent launches exercised the native named resource bridge: 262,147 bytes delivered in five chunks, the label 白鹭😀 and missing/oversize/cancel/interrupted/retried cases. Both launches retained the expected four rendered pixels, exact reconstructed pixels, one released atlas, controlled UIKit contact sequence and private save persistence. [Receipt and screenshot](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/artifacts/15278967425) · [unsigned device archive](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/artifacts/15278409617). These are simulator and unsigned-build results, not signed physical iPhone acceptance.

[Final #650 Apple evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-ios-ui-20261130.json): the actual CoreText production checks on metrics/kerning/Unicode/style/fallback/outline and owned RGBA passed at 2bad20ce. The controlled UIKit iOS simulator also passed. This is distinct from physical iPhone and human IME acceptance.
