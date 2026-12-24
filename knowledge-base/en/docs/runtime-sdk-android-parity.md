# Android Runtime SDK: shared native profile and real-game qualification

English | [简体中文](../../Cns/docs/runtime-sdk-android-parity.md)

## Shared native profile

Android retains the existing arm64 project player, Rust GLES3 renderer, native services and Egret 5 compatibility. The portable Egret 7 entry now admits the same bounded advanced 2D and World3D profile as HarmonyOS, rather than introducing another renderer. Native project-frame version 6 enables EGR3–6 (rotated/trimmed atlases, indexed meshes, blends and isolated effects). A separate portable-world version 7 is required for extended World3D lighting and transparent advanced HUDs. An older AAR must not silently accept this 3D profile merely because it understands EGR6.

The Android adapter exposes native raster, text, image pages and system editor/provider events. Existing project asset reads, storage, cancellation and resource owners remain in place. Images are decoded to owned straight sRGB CPU pixels; immutable page revisions reuse the native texture lifecycle. Advanced geometry follows the existing acknowledged predecessor, resident batch and recovery protocol. No second texture or geometry manager is needed.

The optional native network provider is available through the common `@egret/native-player-network` alias, including typed imports. It still requires an explicit origin profile and pinned channel libraries; offline exports remain offline. The shared `@egret/native-engine-project` entry lets the same game definition use either platform. The [portable game guide](native-portable-project.md) describes the exact support and limits.

Both embedded V8 and System WebView expose the portable audio methods. Compatible PCM16 WAV assets use the shared Rust stereo mixer and an Android AAudio stream. The mixer is allocated on the first compatible request; retired or canceled voices cannot start later. Unsupported audio and an unavailable optional mixer retain the MediaPlayer fallback. See the [Android audio contract](runtime-sdk-android-portable-audio.md). A standalone game now presents an opening indicator until its first successful native draw; startup failure remains visible. The generated Activity and game layout preserve the existing system-inset and input behavior.

## Build and install

Use the existing [Android project player guide](android-project-player.md), Node 26.7.0, JDK 17, Android API 36, Build Tools 35.0.0 and NDK r27c. The prepared projects retain the original game rules and compatible authored assets. Use the pinned [SnowTemple source](https://github.com/cnedwin/PortedGamesEgret/tree/8b7db2a36a58499020aa93fe11bbedb29f96dffe/SnowTemple) and [Lantern Shadows source](https://github.com/cnedwin/PortedGamesEgret/tree/7b774670237666d73247cc793c55530f7f7c1e5f/LanternShadows). Consult the [SnowTemple audio preparation](harmonyos-snowtemple-audio.md) and [Lantern portable preparation](runtime-sdk-harmony-lantern-audio.md) to create fresh game directories, retaining asset and license notices.

```sh
node tools/build.mjs
node runtime-sdk/android/player/build-aar.mjs --v8-profile trimmed --out out/player.aar
node runtime-sdk/android/player/create-app.mjs --project out/prepared-game --aar out/player.aar --esbuild /path/to/esbuild --id org.example.game --layout standalone --out out/android
gradle -p out/android assembleRelease bundleRelease
```

Supply the existing external signing settings, not a key in the project. Both examples below are locally signed ARM64 Release APKs and AABs. Their diagnostic package has a different ID and is not included in the normal game. The native bridge and scripts were built from `51e70926910273bedb963311f8c9397d4b735a5b` (base main `10351981`); later documentation and contribution-ledger edits do not change the tested executable inputs.

## Physical Fold7 qualification, 30 November 2026

All final runs used one Samsung Galaxy Z Fold7, Android 17/API 37, Javet 6.0.4 trimmed V8 15.8.62.52 and GLES3. Touches in the short UI tests were Android shell-injected on the real device, not human fingers. The phone remained awake and unlocked. The local APK v2 signatures and AAB signatures/structure were verified; there was no Google Play submission.

| Area | Observed result |
| --- | --- |
| Shared rendering/UI | Actual advanced 2D modes and atlas replacement; native PNG/raster transparency and English/Chinese text/glyph assertions; Android single-line edit focus/change/confirm and multiline cancel indicators. |
| Advanced World3D | Material maps, lighting, shadow and transparent advanced HUD. Moving the camera kept the geometry batch count at 1; background/reopen produced a second EGL context and a recovery batch. All 1,603,602 compared stage pixels were identical after recovery. Returning to 2D reduced resident pages from 3 to 1. |
| Network | The same authored Harmony test fixture returned HTTPS 200, exact WSS echo of [0, 255, 42], rejected an unlisted origin and immediately canceled a request and received AbortError (server receipt was not measured). All four result tiles and three WSS phase markers were green. The test endpoints are public echo services, not a customer's backend. |
| Audio | All three actual Lantern acts produced nonzero native PCM. With both controls muted, the settled audible-frame counter remained 383,188; reopening the controls advanced it to 470,522. The paused background callback count remained 272,448 across the settled interval; the resumed stage's maximum RGB channel difference was 3/255 across 1,781,780 pixels. |

### Real-game packages

| Game | Signed Release APK | Signed AAB | Physical result |
| --- | ---: | ---: | --- |
| SnowTemple (67 declared assets plus one HTML entry) | 85,704,205 bytes | 37,708,780 bytes | Opened the actual chapter, moved/attacked using native controls, restored EGL and 17 resident pages, saved via the original pause menu, force-stopped and reopened Continue on the snow road. |
| Lantern Shadows (85 declared assets plus one HTML entry) | 95,769,827 bytes | 43,106,239 bytes | Opened the actual three acts, attacked with the native touch controls, verified original music and effects through PCM counters and restored 39 pages after backgrounding. |

The single observed cold-process first-draw samples were 657.44 ms (SnowTemple) and 565.54 ms (Lantern). These are instrumented native draw callbacks, not display presentation times, paired performance measurements or p95.

The separate SnowTemple diagnostic exercised the original two tiers, Lu Qian rematch and survival route. Its first run completed the route but recorded 21 non-route native input events; the unchanged strict checker correctly refused that receipt. The identical APK was rerun without external input. The original checker passed with **28,073 play steps, 30,298 scene captures, 28 milestones, no non-route contacts, grade 乙/甲 and survival wave 10**; the saved progress matched the Harmony diagnostic. The largest streamed geometry batch was 2,064,444 bytes and the largest streamed draw was 29,616 bytes, both below the 2 MiB packet cap. The diagnostic is separate from production gameplay and is not a simulated replacement for physical renderer execution.

[Versioned device and package evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-rsdk-parity-20261130.json) records package hashes, the rejected run, original receipt hashes, physical screenshot fingerprints and counters. Build validation includes 143 passed Node tests (one existing conditional skip), 55 Rust tests, optional PCM linkage regression, strict TypeScript declarations and source-kit inventory. The same fixtures are used by the existing Android and shared renderer tests; no historical results were rewritten.

## Human input and listening on Fold7

On 30 November 2026 a tester used the Android system keyboard on the native single-line and multiline editors. Both returned the exact fixture text, including the requested line break. A third edit was canceled after typing. The app observed a focus event and Chinese text in an intermediate change for each case (17, 3 and 1 change events, respectively). An additional cancel before typing returned the expected status and was excluded from the three required cases. Automation launched the probe and read its results. The record contains no user-entered text. IME candidate selection and composition ranges were not instrumented.

For Act I of *Lantern Shadows*, the listener was asked to check music and attack sounds, the two mute controls, pause/resume and any audible interruptions or pops. The overall response was “一切正常，我认为是合格的” (“Everything seems normal; I consider it a pass”). The listener did not give item-by-item ratings or identify the output route.

Separately, the native mixer reported 10,955,424 callback frames and 10,727,876 nonzero frames at the final snapshot; 36 voices had started and 35 had been released. These counters describe the PCM signal sent to the output stream. No microphone recording or acoustic latency measurement was taken. Both signed APKs used the trimmed V8 15.8.62.52 player from `51e70926`. [Device, build hashes and results](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-rsdk-human-ime-audio-20261130.json)

## Remaining boundaries

The device results cover one handset, two real game entries, and one human editor and listening session. Broader editor and input-method coverage remains open in [#89](https://github.com/cnedwin/Egret_rebuild/issues/89). Other handsets, all-act completions, acoustic latency and output routes, Bluetooth and call interruption, idle audio power, long-run performance and customer-specific network/channel SDKs still need separate evidence.

## Optional native dynamic viewport and first-frame acknowledgement

Set `dynamicViewport: true` in both the Android player project manifest and the portable definition. The default remains the fixed, letterboxed stage. The opt-in fills the actual native surface, waits for a measured viewport, and publishes a versioned, immutable `host.viewport.current` containing logical density-independent dimensions, physical dimensions, density and visible safe insets relative to the actual surface.

The project owns layout through `resize(viewport)` (the returned logical stage must remain within 4096 units per axis). Touches still flow through the shared input session; pending or superseded viewport projections cannot deliver a stale contact. A project may implement paired `confirmFrame(frameId)` and `retireFrame(frameId)` callbacks. The former is emitted only after a successful native draw of the issued packet in the same graphics epoch, whereas an interrupted frame is retired without acknowledging its display. A project can wait for the first real loading frame before publishing large background resources.

A game of [`@egret/native-game`](rsdk-shared-game-entry.md) gives its frames another stage with `resizeStage`, a service of its `create`, before it opens and again in its `resize(viewport)`. A Wing game needs neither. Wing opts in for it when its options have `fit: 'expand'`, `'fixedWidth'`, `'fixedHeight'`, `'fixedNarrow'` or `'fixedWide'`, takes the stage from the measured surface as a page takes it from the window, and tells the game of a new one through `game.browser.onScreenChange`. See [2D games and skin interfaces in a native player](wing-mobile-builds.md#2d-games-and-skin-interfaces-in-a-native-player).

The Java and portable-session regressions exercise measured insets, changes of size or epoch, contact retirement, true acknowledgement and refusal of stale acknowledgements. The SDK36 Java compile and JVM fixture do not establish physical display presentation, actual cutout geometry, rotation/folding behavior or latency. The opt-in does not introduce separate per-frame GPU render-resolution scaling, native keyboard mapping or a new graphics back end. Physical Android qualification is separate.
