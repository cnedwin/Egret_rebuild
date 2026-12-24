# HarmonyOS Runtime SDK host

[简体中文](README.zh-CN.md)

The HarmonyOS NEXT Stage application runs a bundled game in the system JSVM and presents it through an ArkTS XComponent, NativeWindow and EGL/GLES3. It shares Android's Rust GLES renderer for EGR2–EGR6 and portable World3D. The default 320 × 192 example moves a square on touch. The [Fodder Yard duel](../../knowledge-base/en/docs/native-portable-model.md#streaming-the-fodder-yard-duel) streams two skinned fighters into the same scene.

## Build a HAP project

In the Egret checkout, install Node 26.7.0, pnpm 11.25.0 and Rust 1.100.0. On a development machine with the official HarmonyOS DevEco Studio/CLI and native SDK supporting API 12, follow the vendor's setup and signing instructions. The first milestone targets arm64-v8a with API 12 as its minimum native contract (not a commitment to qualify all older devices); select a current vendor SDK and its appropriate target SDK; it is not an Android APK.

```sh
pnpm install --frozen-lockfile --ignore-scripts
node tools/build.mjs
npm install --prefix ./work/harmony-bundler --no-save --ignore-scripts esbuild@0.28.2
rustup target add aarch64-unknown-linux-ohos
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-game --bundle com.example.mygame --name "My Game" --version-code 1 --version-name 1.0.0
node --test tests/native/runtime-sdk-harmony-session.test.mjs
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-game
cd ./work/harmony-game
node build.mjs --doctor
node build.mjs --native
```

The output project includes the game bundle, generated app identity, native Rust source and C header, CMake/ArkTS Stage files, and the distribution notices. No signing credential, developer-specific absolute path, previously compiled HAP or unrelated dependency tree is copied. The Rust driver constructs the actual arm64 static library, not a HAP. Open the project directory in DevEco Studio, select the official SDK, synchronize and select a real device/team under Signing Configurations. For the vendor command line, configure the official environment and run in the prepared project:

```sh
ohpm install --all
hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
```

A package built with `buildMode=debug` writes the console of the game to the log of the system, under the tag `EgretGame`: `hdc shell hilog -T EgretGame` shows it. An error that the game survives, such as a label that could not be drawn, is told there and nowhere else. Every two seconds a line says how many frames were shown, the mean and the longest time of each step of them, from the timers and the script of the game to the drawing and the wait for the screen, and how much they drew. A release package writes none of it.

A signed release must be built with your signing configuration and `-p buildMode=release`; installation and App Pack packaging depend on the applicable SDK and vendor tools. No credentials belong in the engine repository.

With the commercial DevEco Studio 26.0.1 Windows layout, the generated project can also be built directly from the local command line. Supply the installation root. The driver runs the bundled Ohpm and Hvigor with their own Node, JDK and SDK, after cross-compiling the Rust archive with the selected Rust 1.100.0 toolchain.

```powershell
node build.mjs --hap --deveco 'C:/Program Files/Huawei/DevEco Studio'
# After generating a development signature in this exported project:
node build.mjs --hap --deveco 'C:/Program Files/Huawei/DevEco Studio' --signing-config default
```

A new project has no product signature. The first command produces an unsigned HAP. DevEco 26.0.1 may store automatic signing material in `.sign/sign-config.json5` without linking that name to the default product. The second command binds the named existing local HarmonyOS configuration to the product, then builds `entry-default-signed.hap`. It refuses ambiguous or missing configurations and preserves an existing different selection. This development procedure does not grant a release signature. Use `--build-mode release` with the appropriate owner-provisioned signer for a release-mode build. No signing files or IDE metadata are required by the redistributable source kit. [Official signing instructions](https://developer.huawei.com/consumer/cn/doc/doccenter-deveco-studio/ide-signing-auto/)

When the portable game's `project.json` declares `orientation: "landscape"` or `"portrait"`, its generated EntryAbility manifest uses that startup direction. With no orientation, the system retains its default behavior. [Module configuration](https://developer.huawei.com/consumer/en/doc/HarmonyOS-Guides/module-configuration-file/)

## How fast the scripts of a game run

HarmonyOS runs the scripts of an app without a just-in-time compiler. On a Mac the scripts of the template Lantern Bay Market took about five times as long without one. On a phone with a Maleoon 910, 18 to 27 ms of a frame were scripts in two templates of Wing, and about 1 ms was drawing.

- An app gets the compiler with the restricted permission `ohos.permission.kernel.ALLOW_EXECUTABLE_FORT_MEMORY`. Apply for it in AppGallery Connect and say what the app needs it for. See [Applying for the JIT permission](https://gitcode.com/openharmony/docs/blob/master/en/application-dev/napi/jsvm-apply-jit-profile.md) of OpenHarmony.
- Once it is granted, sign with the new profile and add the permission to `requestPermissions` in `entry/src/main/module.json5` of the exported project. An app that names it without the grant cannot be installed, so an export does not name it. A device in Secure Shield mode has the compiler off for every app.
- This project was not run with the permission. Its effect on a phone is not measured.
- Without it, draw less with scripts: move and fade shapes instead of drawing them anew, keep the count of moving nodes down, and use shaders for effects that would change many nodes in every frame.

## Prepare the Lantern Shadows 2D game

The existing native Lantern Shadows adapter consumes the same engine project definition on Android and through the portable HarmonyOS host. Use the actual [Lantern Shadows demo revision](https://github.com/cnedwin/PortedGamesEgret/tree/7b774670237666d73247cc793c55530f7f7c1e5f/LanternShadows) and a licensed TrueType font that covers its labels. The preparation step checks the existing pinned campaign, image and Spine sources, preserves their notices, converts the bounded image strips to straight RGBA, and prepares actual measured glyph pages from the selected font. Supply the font's original license. The font binary stays on the build machine; the exported game contains its glyph images, metrics, notice and input fingerprint.

```sh
node runtime-sdk/examples/lantern-shadows/prepare-portable.mjs /path/to/LanternShadows out/lantern-game \
  --font /path/to/NotoSansSC.ttf --font-license /path/to/OFL.txt
node runtime-sdk/harmonyos/prepare.mjs --project out/lantern-game --verify-delivery-inputs --esbuild /path/to/esbuild \
  --out out/lantern-harmony --bundle org.egret.example.lantern --name "Lantern Shadows"
node runtime-sdk/examples/lantern-shadows/check-portable.mjs out/lantern-harmony
cd out/lantern-harmony
node build.mjs --hap --deveco 'C:/Program Files/Huawei/DevEco Studio'
```

The adapter shares the original campaign and controls with the Android build, including its three acts, animated Spine skins, clipped scrollable playbill, mesh banner, pause and record paths. By default, the comparison adapter remains muted. To include original cue groups and three act scores, opt in with the separate bounded PCM preparation described in the [Lantern native audio guide](../../knowledge-base/en/docs/runtime-sdk-harmony-lantern-audio.md). The fixed glyph and decoded-image catalog is a local build optimization for this game, with no claim of general runtime font shaping or arbitrary image decoding. The Node VM checker exercises the packaged game entry, not the physical JSVM or GPU. It captured 184 EGR5 frames, peaking at 57,200 bytes, and checked republishing the 39 current texture pages and closing the game.

On 2026-11-30, a development-signed 35,190,168-byte ARM64 HAP built with the commercial DevEco 26.0.1 SDK ran on a physical HUAWEI Pura 70 Ultra (HarmonyOS 7.0.0.111). With system touch input, the landscape menu opened Act I; holding right moved the hero to the training dummy, a staff strike produced visible impact sparks and filled one hair-meter segment, and pause retained the scene through four seconds in the background in the same process. After returning, the game continued and the jump was visible. The paused and returned 2,074 × 1,167 gameplay regions had no channel difference exceeding 1/255. This is an opening-play and foreground-recovery observation, not a campaign completion, forced GPU-loss test, performance benchmark or release-signature qualification. That historical HAP was muted; the later opt-in audio preparation and device checks are separate. Later-act completion and cold-launch record recovery remain device acceptance obligations. [Physical device and packaged-frame receipt](../measurements/harmonyos-lantern-shadows.json) · [Noto Sans SC license](https://github.com/google/fonts/blob/main/ofl/notosanssc/OFL.txt) · [Existing Android comparison](../measurements/fold7-lantern-shadows.json)

## Optional native networking

The offline application requires no Internet permission. To enable the NetworkKit client in a commercial HarmonyOS project, supply the same version 1 origin profile used by the [Android player](../android/network/README.md):

```json
{"schemaVersion":1,"origins":["https://directory.example.org","wss://gateway.example.org"]}
```

```sh
node runtime-sdk/harmonyos/prepare.mjs --project ./work/my-game --network ./network.json --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-network-game
```

The network profile requires HarmonyOS 6.1 (API 23) or later so the host can explicitly disable HTTPS redirects. Offline projects retain API 12 compatibility, including the public OpenHarmony build. The exporter emits `ohos.permission.INTERNET` and installs an ArkTS NetworkKit provider for network exports. Use system certificate validation and a canonical HTTPS/WSS origin without userinfo, a query, fragment or path. Cleartext transports are refused.

```js
import { createPlayerNetwork } from '@egret/native-player-network';

export async function openGame(host) {
  const client = createPlayerNetwork(host.host);
  const directory = await client.request('https://directory.example.org/worlds', {signal:host.signal});
  // Parse directory.bytes, then use client.connect(...) and the game's own packet codec.
}
```

The existing Android import `@egret/android-player-network` is also resolved by the Harmony packager. HTTPS GET, HEAD, POST, PUT, DELETE and OPTIONS, binary WSS send/receive, explicit close, and packet acknowledgement use the same JavaScript client. Bodies and messages fit within 32 KiB, at most four HTTP calls are active, one socket can receive up to eight queued binary frames, and one reader and one sender may be outstanding. Every browser-free JSVM request receives a unique ID. Closing the game retires pending I/O; a canceled receive leaves its frame available until acknowledged.

HTTPS disables redirects using `maxRedirects:0`; the system may return a redirect-limit error instead of a 3xx response. The platform WebSocket API validates the initial WSS origin and server certificate. The currently exposed WebSocket options have no final-origin or no-redirect setting, so WSS redirect isolation has yet to be established on commercial devices. Version 1 profiles retain direct trusted WSS endpoints and report platform-default redirect behavior. A version 2 strict profile refuses WSS before opening any vendor transport until a no-redirect guarantee is available. Selected HTTP headers and response metadata are supported; see the [production network contract](../../knowledge-base/en/docs/native-network-production.md). Cleartext, browser fetch, arbitrary raw TCP/UDP and channel SDKs are outside this provider.

The network implementation compiles with the commercial HarmonyOS 26.0.1 SDK. Local behavior tests execute the actual ArkTS provider with substituted system transports, covering request validation, bounded queues, errors, cancellation, acknowledgement and stale handles. On a Pura 70 Ultra with HarmonyOS 7, a development-signed HAP received an HTTPS 200 reply and exactly echoed three binary WSS bytes, refused an unlisted origin and canceled a request before dispatch. An earlier public Postman WSS attempt failed on the phone and the same public endpoint closed abnormally in a Windows Node 26 binary-echo control. The replacement documented echo endpoint passed both. [Device evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-network-20261130.json).

For device verification, import `createNetworkProbe({httpsUrl, socketUrl})` from `examples/network-probe.mjs` in a game entry and supply your own TLS endpoints (the WSS endpoint must echo the binary message). The four squares represent HTTPS, WSS, denied origin and cancellation. The three bars under WSS identify connect, send and receive/compare. Green indicates a passing check, red a failure and gray an unconfigured or unreached stage. The device run does not establish negative TLS tests, redirects, throughput or peer-side resource cleanup.

[NetworkKit HTTP extensions and options](https://developer.huawei.com/consumer/en/doc/harmonyos-references/js-apis-http/) · [NetworkKit WebSocket](https://developer.huawei.com/consumer/en/doc/harmonyos-references/js-apis-websocket/) · [WebSocket client lifecycle](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/websocket-connection/).

## Build an unsigned OpenHarmony API 20 HAP

Prepare the same game with `--target openharmony-api20`. Install JDK 17, the ARM64 Rust target above and the five Windows components from the [public OpenHarmony 6.0 Release SDK](https://github.com/openharmony/docs/blob/master/en/release-notes/OpenHarmony-v6.0-release.md). Place the unmodified `ets`, `js`, `native`, `previewer` and `toolchains` directories under `<public-sdk>/20`. On Windows use a short SDK root path under 100 characters. The generated project's npm scope points to Huawei’s public registry and pins Hvigor and its Stage plugin to 5.8.9. [Official registry configuration](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/ide-hvigor-plugin/).

```sh
node runtime-sdk/harmonyos/prepare.mjs --target openharmony-api20 --project ./work/pennant --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/public-pennant
cd ./work/public-pennant
npm install --ignore-scripts --no-audit --no-fund
node build.mjs --hap --sdk /path/to/public-sdk
```

Use an existing portable project directory for `--project`, or generate the pennant first with `node runtime-sdk/examples/portable-skin/prepare.mjs ./work/pennant`. The driver builds Rust and invokes Hvigor in Release mode. The output is `entry/build/default/outputs/default/entry-default-unsigned.hap`. Its manifest declares OpenHarmony, target API 20, minimum API 12 and device type `default`. Use the same SDK in any IDE-generated `local.properties` and `--sdk`; the driver reports a conflict before compilation. Device installation requires suitable signing. The default `harmonyos` target retains the commercial phone/tablet configuration and uses DevEco’s SDK.

## Customer game entry

Use `--entry <local-es-module>` to include a different game. Export `openGame(host)` as in the [iOS portable scene contract](../ios/README.md#package-your-own-game). Return logical `width` and `height`, initial atlas `pages`, synchronous `capture(tick)` and an idempotent `close()`. A game can additionally expose the same `input({type,id,x,y,dx,dy})`, `pause()` and `resume()` callbacks as on iOS. Input is in logical stage coordinates and deltas; type is down/move/up/cancel; touch IDs are positive. The common input session tracks up to 10 pointers; pause, layout changes and surface loss cancel old contacts before resuming. The example uses a single controlling pointer and ignores subsequent contacts until it ends.

At this profile boundary:

- Logical dimensions are 1–16,384, at most 255 unique page slots; straight packed RGBA8 pages have at most 4096 pixels on each side, and the set at most 256 MiB. How much stays between frames follows from the memory of the phone; see [Pictures and memory in native players](../../knowledge-base/en/docs/native-texture-memory.md). Recreating the renderer republishes the current page set.
- The 2D profile accepts opaque standalone EGR2–EGR6 project frames. The 3D profile accepts full indexed E3D1/E3D2 frames and opt-in E3D5 frames with skinned and rigid draws. Each draw may use a base-color map. Depth and a transparent EGR2 HUD share the frame. The bridge accepts one full packet up to 2 MiB and a game script up to 16 MiB. A still-pending close is reported when the VM retires.
- UIAbility foreground and page visibility control a bounded host clock and EGL generation; JavaScript state is retained while backgrounded. When a context or surface fails, the old Rust GPU owner is abandoned or destroyed only on its owning context. Each frame borrows JSVM ArrayBuffer memory synchronously; it is never stored by the bridge.
- On surface recreation the host uploads each declared page and rebuilds the mip chain for a page marked `worldColor: true`. The next frame includes the full 3D scene. The shared renderer owns its per-surface color/depth targets and draws the HUD last.
- The streamed profile accepts E3G1 geometry batches and E3D7 draws with normal and metallic/roughness maps, vertex colors and emissive color. Extended lighting and advanced mixed World3D overlays are available with the optional generalized GLES profile described below. Networking, package audio and native raster are separate host services. Egret 5 compatibility and device frame-pacing qualification remain open.

## A game that fills the window

`"dynamicViewport": true` in `project.json` gives a game the whole window, instead of the shape of its stage between bars. The app puts its system bars away and lays its page out under them. The page measures the surface, and what bars, a cutout and the navigation indicator cover of it. The game opens with that measure in `host.viewport.current`, in units of the screen (vp). When the window takes another size, as when a phone unfolds or two apps share the screen, the game takes the new measure in `resize(viewport)` before its next frame. A touch on a surface whose size the game has not drawn yet is dropped. What a game has to supply is the same as for [the Android player](../../knowledge-base/en/docs/runtime-sdk-android-parity.md#optional-native-dynamic-viewport-and-first-frame-acknowledgement). A Wing game supplies it by itself and asks for the window with its `fit`.

A game may keep to a part of its window with `host.viewport.cover({whole, color, shape})`. Without `whole` it stays clear of what is covered. In a window of the other orientation than that of `shape`, which has a `width` and a `height`, it is shown in that shape. `host.viewport.current` has the size of the part at once. The page moves the surface there and has `color`, as `0xrrggbb`, around it. A Wing game asks for this by the `viewport` meta tag of its page and by its `orientation`.

```sh
node --test runtime-sdk/harmonyos/viewport.test.mjs
```

This runs the arithmetic of the actual page and the session of the host. What a phone reports for its cutout, a fold or a split screen has not been checked on a device.

## Standalone advanced 2D

The same standalone `openGame(host)` contract accepts opaque project frames with the shared GLES3 renderer. EGR3 carries trimmed and rotated atlas regions, EGR4 interleaves indexed textured meshes with quads in paint order, EGR5 adds supported multiply/add blending, linear filtering and per-vertex color, and EGR6 brackets supported isolated subtree effects such as color matrices and glow. EGR8 adds screen blending, two-color tints and what erases from the group of an effect. Ordinary EGR2 captures retain their preceding path. A mixed World3D scene continues to require a transparent EGR2 overlay. The renderer uses the existing 2 MiB per-packet, page count and page-byte limits.

A game may publish a new immutable `currentPages()` snapshot. A changed standalone slot uses the normal native upload to replace the texture, and removed slots are released before drawing. On a new EGL generation the complete current snapshot is uploaded before the next frame.

The authored advanced-2D fixture exercises atlas mapping, an animated indexed mesh with UI drawn above it, blending, nested clipped effects and return to an ordinary sprite. Touch the center of the stage to advance through the five panels, indicated by the white step marker. The mesh panel intentionally animates with the logical tick. Choose a static panel to compare screenshots before and after backgrounding.

```sh
node --test runtime-sdk/harmonyos/advanced-2d.test.mjs
node runtime-sdk/harmonyos/prepare.mjs --entry runtime-sdk/harmonyos/examples/advanced-2d.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-advanced-2d
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-advanced-2d --advanced-2d
```

The actual prepared JavaScript bundle passed in a bare Node context. It produced EGR3/EGR4/EGR5/EGR6/EGR2 packets of 752/884/908/1,180/728 bytes respectively, changed the indexed mesh with the logical tick, replaced and released slot 1, refused a stale touch after pause, and republished matching page and frame bytes on recovery. DevEco Studio 26.0.1 Beta1 (API 26) built and linked a commercial HarmonyOS ARM64 debug HAP without signing. The signed 3,238,473-byte debug HAP then ran on a HUAWEI Pura 70 Ultra (HarmonyOS 7, API 26). System-injected touches visited all five panels and returned to the first one. All 79 artwork and 70 selection probes passed across 14 full-screen captures; three distinct indexed mesh poses were visible. Four seconds in the system background preserved the application process, and the 1,190,700-pixel effects panel matched exactly after return. Returning to the atlas reproduced its initial stage exactly. This is a native device pixel and lifecycle check; frame time, human touch and other devices still have separate acceptance obligations. [Signed device record](../../verification/devices/harmony-advanced-2d-20261130.json).

## Reuse geometry across frames

Pass `{skinning: true, residentGeometry: true}` as the second argument to `createPortableWorld3D`. The first draw in each EGL generation receives a complete E3D1/2/5 packet. After a successful buffer swap, E3D3/4/6 can reference that frame’s unchanged geometry. A camera or pose change still sends the current view, transforms, palettes, draw order and HUD. Editing a mesh sends its changed definition. A missing predecessor triggers a full snapshot of the same tick. Pausing and recreating the surface starts a new generation.

The pennant sent 1,416 bytes initially, 644 each for camera and pose, and 952 for one edited mesh. Geometry definitions contributed 776, 0, 0 and 308 bytes respectively. The shared Rust GLES entry on a Windows RTX 5090 Laptop matched complete-frame pixels, preserved the last valid geometry after a refused packet and recovered after a new EGL context. The public API 20 unsigned ARM64 Release HAP contains the updated JSVM host and renderer. Physical HarmonyOS execution remains open. [Measurement and HAP receipt](../measurements/openharmony-portable-resident.json).

### Bring a second party into an encounter

A game that streams textures can expose `currentPages()`. Return the same array and page objects while ownership is unchanged. Return a new array when a group joins or leaves, and a new page object when replacing a slot. The host releases removed pages, uploads changes before drawing, and restores the whole current set after GPU loss. Call `world3D.trimResidentGeometry()` after disposing a group to retire now-invisible geometry at the next successful presentation.

SnowTemple's first and second parties share blade and archer models. Only the shield joins the atlas at the choice. Restart removes its three pages. The Windows GLES3 control presented 2,455 frames and matched thirteen complete reconstructions pixel for pixel. The public OpenHarmony API 20 build produced an unsigned ARM64 HAP. That historical unsigned package had no physical evidence. The later development-signed Pura 70 Ultra receipt records both encounters. [Build, GPU measurements and device boundaries](../measurements/openharmony-portable-yard-chain.json).

Prepare the pinned game with `node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs <SnowTemple> <game> --encounters`, then use that game in the HAP build above. Run `node runtime-sdk/harmonyos/check-prepared.mjs --project <prepared-stage-project> --target openharmony-api20 --encounters` to replay the packaged JavaScript and check ownership.

## Package a textured 3D level

The [portable World3D example](../examples/portable-world3d/game.mjs) loads an original indexed GLB and its color map through `host.assets.readBytes`. Touch moves the front gate to reveal the rear panel. Use `--project` to stage the entry and the exact asset names declared by `project.json`.

```sh
node runtime-sdk/harmonyos/prepare.mjs --project runtime-sdk/examples/portable-world3d --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-world
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-world --world3d
node ./work/harmony-world/build.mjs --native
```

To play a skinned GLB, pass `{skinning:true}` as the second argument to `createPortableWorld3D`. Each E3D5 draw may supply four joint influences per vertex and a palette of up to 56 matrices. Each frame includes its geometry and pose under the existing 2 MiB packet budget. The [pennant example](../examples/portable-skin/prepare.mjs) loads a prepared GLB, samples its embedded clip and keeps its 2D control above the 3D scene.

```sh
node runtime-sdk/examples/portable-skin/prepare.mjs ./work/pennant
node runtime-sdk/harmonyos/prepare.mjs --project ./work/pennant --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-skin
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-skin --skin
```

`host.assets.readText(name, signal)` reads strict UTF-8. `readBytes(name, signal)` returns an owned byte view. Whole-file reads accept up to 256 KiB. Use `for await (const part of host.assets.readChunks(name, signal))` for larger assets. The packager divides large resources into independent 64 KiB rawfiles. ArkTS reads the requested parts using asynchronous ResourceManager calls. Up to eight reads can be outstanding. A cancelled request discards its late result; retries get a fresh ID. A closed or replaced stage ignores outstanding I/O from the retired session.

## Packaged audio

Use the portable `host.audio` contract to play packaged PCM16 WAV cue banks. For example, `const voice = host.audio.play('cues.wav', { first: 4800, count: 19200, loop: true, gain: 0.5, pan: -1 })`; `first` and `count` refer to source sample frames, not bytes or milliseconds. A zero count means the remaining source. Use `gain(voice, 0.25)`, `master(0.5)`, `alive(voice)` and `stop(voice)` on that same audio object. Starting an asynchronous accepted voice returns a nonzero ID; decode failures, cancellation, and one-shot completion retire it. Unlisted names, invalid range/gain/pan arguments or exhausted voice slots return zero.

The Harmony host reads the manifest's HAP rawfile shards on a native worker and mixes mono/stereo PCM16 (8–192 kHz) into one 48 kHz stereo OHAudio renderer. Limits are 16 MiB per input asset, 32 live voices and 24 MiB of decoded cache. The audio callback does not read files, allocate, call JavaScript or wait for the mixer lock. The same game-owned audio lifecycle survives foreground pause/resume and releases the output renderer, worker and clip storage on close.

See the [audio probe and qualification boundaries](../../knowledge-base/en/docs/runtime-sdk-harmony-audio.md) for repeatable checks. The system's own player plays a whole MP3, Ogg or AAC file. Audio input and device-specific latency qualification are not included in this profile. `node runtime-sdk/harmonyos/check-audio.mjs` runs the native part on a computer with an output in memory and measures the mix.

## Opt-in advanced World3D (GLES3)

The default portable World3D contract is unchanged. To use the broader existing GLES rendering profile, enable it both when preparing the HarmonyOS project and on the game's World3D object:

```js
world3D: createPortableWorld3D(() => ({ scene, camera, shadows: { mapSize: 512 } }), {
  advancedWorld3D: true,
  residentGeometry: true,
  streamGeometry: true
})
```

Use the existing `@egret/native-world3d` alias for the portable factory. A build prepared without the opt-in refuses that game during open. The preparer sets the same flag in the generated JS entry and C++ project profile; the latter enables the ordinary GLES World3D parser, not a separate renderer. iOS and other portable hosts remain restricted. The game still captures a transparent HUD with the ordinary Engine capture, including existing EGR3–EGR6 trimmed/rotated atlas, indexed geometry, blend and isolated effect commands. Atlas pages that back sRGB and linear texture views must declare `worldColor` and `worldData` respectively.

The native profile covers indexed whole-mesh, opaque Standard material draws, base-color and normal/metallic-roughness textures, vertex colors, constant emissive material, bone palettes (up to 56 joints), up to two directional lights and eight point lights, one directional shadow map (64–2048), and exponential fog. Transparent 3D materials, custom shaders, auto-instanced draws, multiple/cascaded or point/spot shadows, water/reflections and unrestricted browser World3D are not within this profile. Existing renderer and packet validation still applies.

With `streamGeometry: true`, the general profile uses the shared E3G1/E3D7 geometry upload and receipt protocol even for rigid meshes. Geometry, draw and HUD packets retain the 2 MiB per-packet cap, 16 MiB geometry residency limit and up to 64 visible geometries. Only an acknowledged EGL presentation in the same epoch permits reuse. If a predecessor is missing, the host reissues the same captured draw and full visible geometry without advancing game logic. A new EGL generation republishes the atlas pages and geometry. `trimResidentGeometry()` remains available at a resource lifetime boundary.

Original sample:

```sh
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --entry runtime-sdk/harmonyos/examples/advanced-world3d.mjs --advanced-world3d --out ./work/harmony-world-advanced
node runtime-sdk/harmonyos/check-prepared.mjs --project ./work/harmony-world-advanced --advanced-world3d
node --test runtime-sdk/harmonyos/advanced-world3d.test.mjs
```

In a bare JS context, the prepared sample uploads 192 texture bytes, one 1,812-byte geometry batch, and submits 988-byte draw packets. A camera-only change uploads zero geometry; a missing predecessor or new device epoch reconstructs and preserves the same draw, lights, palette and HUD. Those counts are protocol evidence, not device GPU timing.

A signed commercial API 26 debug HAP ran on Huawei Pura 70 Ultra / HarmonyOS 7. The actual scene shows the textured cubes, visible directional shadow, lit ground and expected blue and exact cyan HUD. System touch moved the camera and HUD; all 1,058,400 stage pixels matched on restoration after four seconds in background, and on the second tap that returned to the initial camera. [Physical device receipt](../../verification/devices/harmony-native-advanced-world3d-20261130.json). Forced EGL loss, separate shadow/normal-map A/B, GPU time, browser parity, human-operated touch, older APIs and other devices remain separate acceptance.

## Private saves

Use `host.storage.getItem(key)`, `setItem(key, value)` and `removeItem(key)` from a game. Each installed app owns its save directory under the UIAbility's private files directory. Private saves use fixed-length paths. A lookup compares the original UTF-8 key inside the record, including when two keys share a bucket. Keys accept 1–256 UTF-16 code units and values accept up to 1 MiB of valid UTF-8, including empty strings. A missing key returns `null`. The Rust store serializes writers, flushes the candidate, atomically replaces the value, and synchronizes the containing directories on HarmonyOS before acknowledging success. A later session discards an interrupted candidate. A filesystem error is reported to the caller; read the key back before deciding to retry.

```sh
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --entry runtime-sdk/harmonyos/examples/save-lantern.mjs --out ./work/harmony-save
node runtime-sdk/harmonyos/check-save-entry.mjs ./work/harmony-save
```

The sample lights a lantern on the first tap and removes the save on the next tap. Three independent bare JavaScript sessions checked the shipped game and its save API. Rust tests wrote real files and exited a child process with an incomplete candidate, then reopened the last committed value. A signed HAP must still repeat the tap, force-stop, relaunch and removal on a device.

The native page displays a static loading notice while the JS scene is opening, and hides it on the first ready tick. It does not change the runtime clock, asset concurrency or render cadence. A ready tick is not itself proof of the first EGL presentation, and a synchronous operation on the UI thread can still prevent the loading notice from painting.

## Verification boundary

For the 3D example, the shipped JS bundle ran in a bare Node VM. It consumed the 908-byte GLB and 256-byte RGBA image from the prepared rawfiles, generated a full textured frame with one shared geometry and two draws, and retained the HUD. A touch changed the frame. Resume reproduced the post-touch packet and republished the same 256-byte page. Asset tests covered a five-part 262,147-byte file, a multibyte text character across a part boundary, empty files, malformed or truncated data, cancellation, retry and close. These checks cover packet and asset ownership. Native Harmony pixels, signed HAP installation and device timing still need vendor tools and hardware.

The Windows host ran the source test (3 cases), prepared three independent application projects and executed their shipped bundles in a bare Node VM. The touch-square emitted a changed frame after a staged touch; cancellation rejected late movement; close retired the entry. The 40-card textured fixture matched the original 1,024-byte atlas and packets at ticks 0, 7, 59 and 60, including republication. An unchanged 160 × 120 cross-platform portable-square entry prepared alongside this development used the same input contract and also changed its EGR2 capture at a fixed logical tick on input. Application identity readback matched a custom bundle, Chinese display name and version; invalid identities/versions and an existing output directory were rejected. The unmodified native decoder tests passed 32/32. Rust 1.100.0 also built the actual ARM64 OHOS release static archive (25,069,314 bytes). The Node host is not JSVM; these tests do not assert physical pixels on HarmonyOS.

ARM64 Clang syntax-checks of the three C++ translation units also passed against the original public API 12 [OpenHarmony SDK headers](https://github.com/openharmony/interface_sdk_c/tree/6db85c5d773fb2fb23758fb086a093db0b701522), with both Android and Unix EGL window-type branches. The local Android NDK supplied the C++ compiler/sysroot; this is signature checking, not a vendor SDK link.

The public OpenHarmony 6.0 Release SDK (API 20, 6.0.0.47) linked the generated game's four C++ units and Rust archive into a 6,233,344-byte AArch64 shared library with `--no-undefined`. The Native component manifest records `releaseType: Beta1`. ELF inspection confirmed the actual JSVM, GLES3, EGL and NativeWindow imports, Rust World3D and save exports, and filesystem locking, sync and rename calls. The [build receipt](../measurements/openharmony-native-services-link.json) records the checked SDK download, inputs, dependencies and artifact hashes. [OpenHarmony release notes](https://github.com/openharmony/docs/blob/master/en/release-notes/OpenHarmony-v6.0-release.md).

The [skinning build receipt](../measurements/openharmony-portable-skin-link.json) records the subsequent 6,234,672-byte ARM64 library. The generated Harmony game in a bare JS context produced two 1,416-byte frames. Touch changed the second joint’s Y translation from 0 to 0.6. Pause/resume preserved the second frame and color page. The generated native host linked the shared Rust admission and GLES skinning path against the same SDK. GPU pixels and frame times still require a device.

The public API 20 ArkTS compiler compiled the generated project’s game page and ability into 20,804 and 5,652 bytes of Ark bytecode. The SDK disassembler found the native renderer import and the call that opens the page. Type checking reported zero errors and one warning that the SDK cannot verify native library imports. The game page uses separate logical dimensions for coordinate mapping, and the ability handles page-load errors. The earlier full-frame skinned pennant HAP contains the separately compiled 17,864-byte ES module, resource index, original model, game script and both ARM64 libraries. It is 3,270,373 bytes. The retained two-character duel packages its own models and script in a 9,886,379-byte Release HAP. [Duel measurements and archive](../measurements/openharmony-portable-stream-duel.json). On the commercial target the same official plugin reported a missing `DEVECO_SDK_HOME`. That earlier run therefore did not verify commercial assembly, signing or device execution.

To repeat the native link, set `OHOS_NATIVE` to the SDK's `native` directory and run in the prepared project after `node build.mjs --native`.

```sh
"$OHOS_NATIVE/build-tools/cmake/bin/cmake" -S entry/src/main/cpp -B native-build -G Ninja -DCMAKE_MAKE_PROGRAM="$OHOS_NATIVE/build-tools/cmake/bin/ninja" -DCMAKE_TOOLCHAIN_FILE="$OHOS_NATIVE/build/cmake/ohos.toolchain.cmake" -DOHOS_ARCH=arm64-v8a -DCMAKE_BUILD_TYPE=Release -DCMAKE_SHARED_LINKER_FLAGS=-Wl,--no-undefined
"$OHOS_NATIVE/build-tools/cmake/bin/cmake" --build native-build
"$OHOS_NATIVE/llvm/bin/llvm-readelf" -h -d -n native-build/libegret_runtime.so
```

On November 30, 2026, the commercial HarmonyOS 26.0.1.120 Beta1 SDK built a development-signed, 14,988,222-byte arm64 HAP from engine commit 74bb9f5f. A Pura 70 Ultra on HarmonyOS 7.0.0.111 (API 26) installed and launched it. System-injected taps started both parties, selected lessons, reached defeat, restarted, and reached Yard cleared (Lin HP 104, foe HP 0). At the first lesson screen, a four-second Home/return cycle preserved the same process and all 893,340 game-region pixels. This run does not quantify phone GPU timing or native allocation counts. [Device receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-yard-20261130.json).

Extended device lifecycle cases and frame timing remain unverified. Native power-loss durability also needs device-specific testing; the existing process-exit result covers an interrupted candidate in the host filesystem.

References: [XComponent surface lifecycle](https://developer.huawei.com/consumer/en/doc/HarmonyOS-Guides/napi-xcomponent-guidelines/) · [NativeWindow C API](https://developer.huawei.com/consumer/en/doc/doccenter-references/api/capi-external-window-h/) · [JSVM native API](https://developer.huawei.com/consumer/en/doc/harmonyos-references/capi-jsvm-h/) · [vendor command-line build](https://developer.huawei.com/consumer/en/doc/doccenter-deveco-studio/ide-command-line-building-app/) · [Rust OpenHarmony target](https://doc.rust-lang.org/stable/rustc/platform-support/openharmony.html) · [official toolchain download](https://developer.huawei.com/consumer/cn/download/).

## Native images and styled text

A JSVM game detects the `host.images`, `host.raster` and `host.text` services before using them. The HarmonyOS native adapters consume system-native decoded and drawn pixels, then publish the same immutable CPU images and page revision descriptors as the portable renderer. There is no second asset manager.

```js
const tile = await host.raster.loadPng('ui/tile.png', 256, 256, host.signal);
const run = { text: 'Egret 你好', size: 24, weight: 600 };
const [advance] = host.raster.measureText([run]);
const [ink] = host.raster.measureTextInk([run]);
const image = host.raster.drawText(256, 48, [
  { ...run, x: 2, y: 0, maxWidth: 252, color: '#ffffff' }
]);
const page = host.images.page(1, image);
const glyphs = host.text.rasterizeGlyphs('A中', 32, 22);
```

`images.decode(encodedUint8Array, signal)` accepts complete encoded bytes from the existing asset reader, not a path or an arbitrary URL. The bridge owns a copy of the selected byte view and returns straight-alpha RGBA pixels. `images.updateRegion` creates a new page descriptor without altering the old one. Image decode is bounded at 16 MiB encoded, 4096 pixels per dimension; the engine's own image limits apply as well. The portable PNG API instead limits a declared package file to 8 MiB encoded and 1 Mi pixels; the BitmapData Base64 utility is limited to a 64 KiB PNG. Image output converts reported premultiplied pixels back to straight alpha (with the expected integer quantization). Unknown alpha metadata is refused rather than assuming a representation. On API 20 and later the actual PixelMap alpha-mode accessor is consulted, not the legacy information object's default. Both refuse invalid dimensions and honor game lifetime, and the asynchronous package read honors cancellation. Native decode and text drawing themselves are synchronous: cancellation does not interrupt a native call already executing.

Text inputs are shaped single-line runs; multi-line layout, line breaking and text-image caching remain the caller's responsibility. The native renderer measures text advances and finds ink bounds in a bounded temporary raster. It accepts a system font family, size, weight, italic flag and color; paint supports a horizontal width limit and an optional stroke. The 256-run and 1 Mi-pixel limits apply to output and ink probes. A measured width includes the spaces at the end of a text. The shared glyph-atlas helper uses measured cells. `raster.graphemes` asks the ICU library of the system, then the JSVM's `Intl.Segmenter`, and has rules of its own for a system with neither, so a game with text opens on any JSVM. Font metrics, glyph fallback, image color management and orientation can differ across vendor systems. These interfaces do not expose IME, file-path-based synchronous embedded decoding, or audio.

The original raster sample generates a 4 × 4 transparent PNG, draws Latin and Chinese text and publishes genuine Egret bitmaps. Build the sample with the same esbuild and HAP workflow above:

```sh
node runtime-sdk/harmonyos/examples/prepare-raster-panel.mjs ./work/raster-panel
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --project ./work/raster-panel --out ./work/harmony-raster
node --test runtime-sdk/harmonyos/raster.test.mjs
```

The native implementation uses the public SDK ImageSource/PixelMap and Drawing Typography interfaces, with optional dynamic API 18 error reset and API 20 current-alpha and color-space selection rather than hard loader imports above the original API 12 baseline. The original authored PNG and glyph sample has a signed commercial SDK (API 26) debug HAP and actual Huawei Pura 70 Ultra / HarmonyOS 7 execution. An initial native rejection exposed a legacy PixelMap alpha query reporting zero (`format=3, alpha=0, rowBytes=16, size=4x4`). Reading the actual alpha mode fixed the launch without changing the pixel validation. The fixture confirmed the transparent PNG, Latin and Chinese glyphs and an outlined bilingual label. System touch moved the tile; all 893,340 stage pixels matched across the four-second background transition and separately after a second tap restored the initial position. See the [de-identified receipt](../../verification/devices/harmony-native-raster-20261130.json). JPEG/WebP, other API levels, physical device loss, device-wide performance and human input acceptance are not covered.

References: [native PixelMap API](https://developer.huawei.com/consumer/en/doc/doccenter-references/api/capi-pixelmap-native-h/) · [native Drawing API](https://developer.huawei.com/consumer/en/doc/harmonyos-references/capi-drawing-text-typography-h/).

## Native text editing

The HarmonyOS host supplies the existing Android-compatible `egret.editText` local service using actual ArkUI TextInput (single line) and TextArea (multiline). An engine project opened through `openEngineProject` uses the existing player API:

```js
const result = await editText({
  text: 'First\n第二行',
  multiline: true,
  maxLength: 64,
  onFocus: () => { /* native field focused */ },
  onChange: value => { /* transient edited value */ }
}, signal);
if (result.status === 'confirmed') saveLabel(result.text);
```

A lower-level portable game can call `host.host.call('egret.editText', {text, multiline, maxLength}, signal)` and receives either `{status:'confirmed', text}` or `{status:'canceled'}`. The maximum is 8192 UTF-16 code units, with a caller-supplied limit, optional `inputMode: 'text' | 'tel'`, and optional `digitsOnly`. Truncation does not split a final surrogate pair. The single-line dialog permits keyboard Done and explicit OK/Cancel; multiline preserves the actual newline and uses OK/Cancel. The high-level player also forwards focus and change callbacks via the existing editor IDs once the game is open. With `password: true` the dialog has one line of dots and the keyboard for a password, of digits where the field asks for them. Its words cannot be copied and the system neither fills them in nor offers to keep them. A host that hides them this way declares `host.textEditorPassword`. A host that declares `host.textEditorValue` lets the game write into the open dialog, for example to take away characters that a field does not allow. The service does not expose native IME composition candidates.

One dialog owns the request. New requests retire the former dialog, and an aborted request rejects with AbortError. Backgrounding cancels the edit without committing text; after foreground a new request can open normally. A close rejects outstanding calls and the removed UI no longer owns the keyboard. The UI guards both request IDs and page generation against stale native delivery. Opening the overlay cancels held game pointers, and editing touches never trigger the game behind it. In a window lower than 480vp, as on a phone that lies on its side, the panel is at the top and has no title, so that Cancel and OK stay above the keyboard. Local editing grants no network capability; the offline origin policy remains unchanged.

Build the original panel and check the prepared JS bridge:

```sh
node runtime-sdk/harmonyos/prepare.mjs --esbuild ./work/harmony-bundler/node_modules/esbuild --entry runtime-sdk/harmonyos/examples/editor-panel.mjs --out ./work/harmony-editor
node runtime-sdk/harmonyos/check-editor-panel.mjs ./work/harmony-editor
node --test runtime-sdk/harmonyos/editor-mailbox.test.mjs
```

On Pura 70 Ultra / HarmonyOS 7, signed debug HAP v20 opened a real keyboard and accepted `Egret7X` through keyboard Done, but the explicit button was blocked by the modal container's hit-test policy. The corrected v22 used default child hit testing, retaining an independent backdrop and game-touch guard. System touch and automated ASCII X input confirmed exact `Egret7X` and separately `First\n第二行X` after an actual multiline edit. It preserved the initial multiline value, canceled explicitly, canceled on four-second background, and opened/confirmed a fresh dialog after return. All expected color indicators in the rendered game were independently checked. [Physical device receipt and initial failure](../../verification/devices/harmony-native-text-20261130.json). Human Chinese IME composition, physical keyboard and accessibility, landscape rotation, other devices and performance are not yet accepted.

## Real game Release verification

For the full portable SnowTemple campaign, follow the [normal game and device guide](../../knowledge-base/en/docs/harmonyos-snowtemple-device.md) and [dialogue PCM preparation](../../knowledge-base/en/docs/harmonyos-snowtemple-audio.md). The complete on-device logical input route is recorded separately in the [campaign diagnostic](../../knowledge-base/en/docs/harmonyos-snowtemple-diagnostic.md). For Lantern Shadows opt-in audio use the guide above. Both games were installed with a local development signature and built in Release mode; they used the same temporary test bundle identity in sequence, not concurrently. [Package sizes, scope and device result](../../verification/devices/harmony-release-games-20261130.json). To install both titles side by side, configure distinct bundle identities/signing profiles for each. This does not constitute AppGallery release certification.
