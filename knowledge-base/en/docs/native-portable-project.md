# A portable native game with Egret Runtime SDK

English | [简体中文](../../Cns/docs/native-portable-project.md)

Android, iOS and HarmonyOS accept a common game entry for 2D and a bounded World3D profile. The game owns the scene, CPU resources and atlas page descriptors. The host manages native textures, geometry and surface reconstruction.

For the versioned Android and iOS source kits, start with the [RSDK developer preview](rsdk-developer-preview.md). It includes a shared game and clean-directory packaging instructions.

## The same source

The included [Portable Touch Square](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/portable-square/game.mjs) has one `openGame(host)` implementation. It creates an Egret Engine and Scope, returns a 160 × 120 stage, fixed atlas array (empty in this example), and `capture(tick)`, `input(event)`, and `close()`. A touch moves the square. The host cancels contacts on suspension; the game releases its scope and engine on close.

Use positive contact IDs, `type: 'down' | 'move' | 'up' | 'cancel'`, and logical `x, y, dx, dy` coordinates. A contact admitted in the stage may move beyond it; pause cancels existing contacts and a stale move or up cannot start another. Hooks `pause()` and `resume()` are optional. The profile shared by all three portable entries admits opaque-output normal, nearest-sampled EGR2 quads, immutable atlas slots 1–255 and bounded physical scissors. A game's own assets and optional services depend on the selected platform; unsupported storage or resource operations report `NotSupportedError`.

Use the read-only `host.signal` when opening a game or waiting for work that can outlive the scene. It aborts as soon as the scene closes, even during startup. For a pending game timer, cancel the timer and settle the operation from the abort listener. A temporary pause leaves the signal active.

### An indexed 3D scene and a 2D HUD

For a fixed atlas, return the initial `pages` array. A game that streams assets between encounters can also return `currentPages()`. Keep returning the same immutable array until the live set changes. Reuse each surviving descriptor, including its source and slot. Return a new descriptor when replacing a page, even at the same slot. Keep `pixels()` available while the page is live so a new device can restore it. The host checks page changes after capture and applies them before drawing. Up to 255 slots and 64 MiB of RGBA pixels are admitted, with 16 MiB per page.

Streamed geometry normally survives temporary culling. Once an encounter releases a model, call `world3D.trimResidentGeometry()` on a world created with `streamGeometry: true`. The next draw retains its visible geometry and discards the other resident definitions. If a previously hidden mesh returns later, it uploads on demand. Each geometry batch and draw still fits in 2 MiB.

[Portable World3D Gate](https://github.com/cnedwin/Egret_rebuild/tree/main/runtime-sdk/examples/portable-world3d) contains an original GLB, an 8 × 8 RGBA texture and one game module. The game reads both named assets, imports the indexed mesh once and uses it for two opaque draws. Touch moves the nearer mesh and reveals the farther one. The 2D HUD loads the rendered color target after the depth-tested world pass.

Import `createPortableWorld3D` from the packager alias `@egret/native-world3d`. Return `world3D: createPortableWorld3D(() => ({ scene, camera }))` from `openGame(host)`. Capture the HUD with `clearAlpha: 0` and `outputAlpha: 'premultiplied'`. Mark a base-color page with `worldColor: true` and bind its source to the material's texture. The host can reconstruct the same page from its retained pixels. Keep the game source, project.json and both assets together when exporting. iOS and HarmonyOS accept `--project runtime-sdk/examples/portable-world3d`; Android consumes that same directory with its existing project exporter.

E3D1 carries indexed positions and normals. E3D2 adds UVs, a base-color page and a double-sided flag. Each packet contains the camera, opaque Standard material draws, complete geometry and a transparent EGR2 HUD. Full packets may reuse native buffers but still carry geometry across the bridge. For a character with a skeleton, use `createPortableWorld3D(() => ({ scene, camera }), { skinning: true })`. A full E3D5 frame includes the current pose and supports up to 56 joints per palette and four weights per vertex. Rigid objects and an opaque, base-color textured character can share the same world with a transparent HUD. The device can restore a full frame without an earlier pose. All three hosts support `residentGeometry: true` for solid, textured and skinned geometry. The default sends complete frames. Enable `streamGeometry: true` alongside `skinning` and `residentGeometry` for bounded geometry batches, vertex colors, normal and metallic/roughness maps, and emissive color. Android and HarmonyOS also accept the opt-in advanced World3D profile described below; the iOS HUD remains EGR2. [Duel and material contract](native-portable-model.md#streaming-the-fodder-yard-duel)

A game with an embedded base-color PNG can prepare the GLB once and load the same file on all three hosts. The model loader reads bounded chunks, releases the reader on failure or cancellation and admits the atlas after a complete load. [Prepare and load a model](native-portable-model.md)

A two-bone GLB was exercised on iOS Simulator 26.2 with Metal. The checks cover the moving tip, stationary root, rear mesh, transparent HUD and reconstruction after release. The same game ran on the physical Fold7. [iOS receipts and screenshots](https://github.com/cnedwin/Egret_rebuild/actions/runs/46214766221/artifacts/15291691783) · [Fold7 results](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-skinned-model-fold7.json)

### Android

Follow the [Android project player guide](android-project-player.md) for toolchain and release signing. The sample's `project.json` declares the same 160 × 120 stage, and its `main.mjs` simply installs the portable profile:

```js
import { installAndroidPortableProject } from '@egret/android-player-portable';
import { openGame } from './game.mjs';
installAndroidPortableProject({width:160,height:120,openGame});
```

Export the sample directory with the normal `create-app.mjs --project ... --aar ... --esbuild ... --id ... --out ...` command and Gradle `assembleRelease` or `bundleRelease`. Include `runtime-sdk/project/android-player-portable.d.ts` and its player-project declarations in a TypeScript project. This alias is supplied by the RSDK exporter, not a separate npm package.

For a shared engine project, the Android exporter also resolves the typed `@egret/native-engine-project` adapter and the optional `@egret/native-player-network` client from the same source used by HarmonyOS. Network operations use the existing Activity provider and an explicit HTTPS/WSS origin profile; an alias alone does not grant network access. The Android handoff kit contains all shared source and type imports; use `--verify-delivery-inputs` when exporting an external project's game from that kit.

A renderer reporting native project-frame version 6 or later accepts EGR3 rotated/trimmed atlases, EGR4 indexed meshes, EGR5 sampling/blending and EGR6 isolated 2D effects. Standalone output remains opaque. An older or unversioned AAR retains the EGR2 entry. Extended World3D independently requires the native portable-world capability version 7: an AAR supporting 2D v6 alone must not be treated as supporting extended World3D. An unsupported advanced world is rejected during startup, not silently simplified. A game can explicitly opt into the same advanced World3D profile as HarmonyOS:

```js
world3D: createPortableWorld3D(() => ({ scene, camera, shadows }), {
  advancedWorld3D: true, residentGeometry: true, streamGeometry: true
})
```

The shared encoder admits extended lighting, material maps, fog, shadows and transparent EGR3–6 HUDs in this bounded profile. Android derives the color/data texture views from the World3D packet. Geometry batching, acknowledged predecessors, recovery and release of replaced atlas slots retain the existing ownership contract.

#### Blended Standard materials (Android v8)

An Android GLES binary advertising portable-world version 8 additionally supports normal alpha blending in the existing E3D7 streamed profile. Enable it explicitly:

```js
const glass = createStandardMaterial3D({
  color: 0x81cfff, opacity: 0.5, alphaMode: 'blend',
  depthTest: true, depthWrite: false
});
const pane = new Mesh3D(geometry, glass);
pane.castShadow = false;
pane.receiveShadow = true;
const world3D = createPortableWorld3D(() => ({ scene, camera, shadows }), {
  advancedWorld3D: true, residentGeometry: true, streamGeometry: true,
  transparentMaterials: true
});
```

Opaque and shadow-only draws retain their depth buffer and directional-shadow behavior. Visible blended objects follow opaque objects, in the existing render-list order (explicit render order, then back-to-front object depth and stable mesh identity). They depth-test against opaque geometry but do not write depth, receive the existing opaque shadow when requested, and blend straight linear color with alpha from material opacity, the base-color map and vertex color. The HUD paints after both world phases. Sorting is per object, not per triangle; overlapping/intersecting translucent geometry is not order-independent transparency.

E3D7 uses bit 2 of the material flags for normal blending, and the upper 24 bits for normalized opacity, with unchanged draw-record size and geometry batches. Opaque frames keep their prior bytes. An old, missing or mismatched Android native capability, iOS portable Metal, and HarmonyOS portable session reject this opt-in. Masked or alternative blend modes, depth-writing transparent objects, transparent shadow casters, custom shaders, soft depth effects, transmission and reflection maps remain outside this profile. The direct legacy World3D player retains its original material profile; use the portable entry for this capability.

The focused Node tests preserve order, textured/vertex-color flags, opaque shadow reception, unchanged geometry, exact recovery and host gating. The Rust parser checks reserved bits, explicit blend metadata, opaque-before-blended ordering, shadow roles and rejection by the Metal portable decoder. Run `node --test runtime-sdk/project/world3d-project.test.mjs runtime-sdk/project/portable-android.test.mjs runtime-sdk/project/portable-world3d.test.mjs runtime-sdk/project/portable-stream.test.mjs runtime-sdk/harmonyos/advanced-world3d.test.mjs` and `cargo test --manifest-path runtime-sdk/native/Cargo.toml --locked --offline`. Android arm64 Rust and the trimmed V8 AAR also compile. These checks do not establish physical GPU pixel parity or frame-time gains.

On 30 November 2026 the signed trimmed-V8 native probe ran on a physical Galaxy Z Fold7 (Android 17/API 37). At logical (85,75), swapping explicit object order changed overlapping RGB from (124,0,170) to (170,0,124); both panes remained visible, including the farther pane drawn after the nearer one. The nearer opaque occluder remained (0,232,0). Material-only, texel and vertex alpha samples were (210,210,210), (154,154,154) and (112,112,112); all ten fixed samples exactly matched the authored predictions. The revised order did not add a geometry batch. After a new EGL context, all 1,669,668 stage pixels matched exactly; the fixture reopened normally. [Physical receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-rsdk-transparency-20261130.json). This probe does not establish physical shadow-pixel equivalence, browser/native pixel equivalence, per-triangle sorting or performance.

The portable host exposes the existing low-level Android raster (when present) as `host.raster`, including text measurement, ink metrics, grapheme segmentation, painted runs and manifest PNG reads. `host.text.rasterizeGlyphs` is unchanged. With the new image bridge, `host.images.decode(bytes)` accepts PNG, JPEG or WebP, at most 16 MiB encoded and 4096 pixels on each side. A player from before, which hands the pixels over as text, takes 4,194,304 of them at most. JPEG orientation is applied; the image contains straight sRGB RGBA. Only the selected byte view is decoded, and calls and page objects reject use after close. Publish a new immutable page revision with `host.images.page(slot, image)` or `host.images.updateRegion(oldPage, x, y, patch)` and `currentPages()`. Image decoding reuses the existing Android platform decoder, not a second texture cache. This synchronous preparation is not a per-frame path.

`host.host.call('egret.editText', { text, editorId, multiline })` uses the existing Activity editor and provider lifecycle. A game's `input(event)` can receive `editorFocus` and `editorChange` with the matching positive editor ID; they are not remapped to touch IDs. With `password: true` the editor hides what is typed. A host that can do so declares `host.textEditorPassword`; another shows the text, so look for that name first. On a host with `host.textEditorValue`, the `onFocus` of `services.editText` gets `{setText(text)}`, which writes into the editor while it is open, for example to take away characters that a field does not allow. Where the editor has other words by now than the game was told last, the write is dropped and the game hears of those words first. Words that an input method still composes are left alone. Close cancels pending requests, and callbacks after close and editor events during pause are ignored. Provider availability remains platform/configuration dependent.

The Android adapter regression reuses Harmony's authored Advanced 2D and Advanced World3D games. It checks five EGR versions, E3D7/E3G1 batches, unchanged geometry after camera movement, recovery, page replacement/release, legacy rejection, raster/image result ownership and editor completion/cancellation. After the workspace build run `node --test runtime-sdk/project/portable-android.test.mjs runtime-sdk/project/portable-pages.test.mjs runtime-sdk/project/portable-stream.test.mjs runtime-sdk/harmonyos/advanced-2d.test.mjs runtime-sdk/harmonyos/advanced-world3d.test.mjs`. They are Node adapter and packet tests, not Android device pixel or IME results.

### iOS

On macOS, follow [the iOS host guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md). Pass the exact same `game.mjs` to `node runtime-sdk/ios/prepare.mjs --entry <game.mjs> --esbuild <module> --out <new-scene-dir>`. Build the simulator or arm64 device project with `build.sh`; the owner selects a valid signing team and exports an IPA through Xcode or `package-device.sh`.

For an iOS game project with a `project.json`, `runtime-sdk/ios/package-game.py` prepares the assets, builds an arm64 device archive and exports a signed development IPA in one command. The receipt identifies the exported file by size and SHA-256. [Packaging commands and signing prerequisites](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md#build-a-playable-development-ipa)

For standalone 2D, the iOS entry also accepts EGR3 trimmed and rotated atlases, EGR4 indexed meshes, EGR5 sampling and blending, and EGR6 isolated effects. Games can decode PNG or JPEG bytes through `host.images` and replace a texture page at the same slot. The World3D HUD uses the common transparent EGR2 format. [iOS effects, image limits and page ownership](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md#standalone-2d-effects-and-runtime-images)

### HarmonyOS

Follow [the HarmonyOS host guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.md). Pass the same `game.mjs` to `runtime-sdk/harmonyos/prepare.mjs --entry <game.mjs> --esbuild <module> --out <new-project-dir> --bundle <registered-bundle-id> --name <name>`. Build the Rust arm64 archive with the generated project's `build.mjs --native`, then use the official SDK and Hvigor to build a HAP. The source project uses native JSVM and XComponent/EGL/GLES3, not a WebView. For an unsigned OpenHarmony build, prepare the project with `--target openharmony-api20`, install its dependencies, then run `node build.mjs --hap --sdk <public-sdk-root>` in the generated project. The default commercial target requires Huawei’s SDK, signing and a compatible device.

## Evidence and boundaries

| Capability | Android | iOS | HarmonyOS |
| --- | --- | --- | --- |
| Native product path | AAR, external-signed APK/AAB | Xcode simulator/device archive, signed IPA export entry | Stage project, arm64 OHOS Rust archive and official HAP build entry |
| Shared portable code | Verified on Fold7 | Prepared customer bundle; JSC/Metal simulator verification for the reference profile | Unsigned OpenHarmony API 20 Release HAP with arm64 host and game assets; commercial HarmonyOS device acceptance open |
| Save and packaged assets | Bounded saves and named assets | Bounded saves and named text, bytes and chunks | Named text, bytes and chunks; synchronous application-private string saves with atomic replacement. |
| Native 3D | Full, resident and streamed geometry plus opt-in extended lighting and EGR3–6 HUDs on current AARs | Rust and Metal with complete frames, acknowledged E3D3/E3D4/E3D6 deltas, E3D7 streamed draws and an EGR2 HUD | Shared Rust GLES3 with complete frames, acknowledged deltas, E3D7 streamed draws and opt-in extended lighting and EGR3–6 HUDs |
| Release/physical qualification | Current 2D and textured GLB on one Fold7; existing local upgrade proof | Owner-signed development IPA installed on a registered iPhone. [SnowTemple device record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/ios-snowtemple-game-package-20261129.json) | HAP vendor build, signing and device installation not run |

On a Galaxy Z Fold7 with Android 17, the test-signed Gate APK displayed a red near mesh at the center (225, 28, 11) and a blue far mesh (19, 73, 225). A touch uncovered the blue center. After background/foreground reconstruction the 1,099 × 824 surface matched pixel-for-pixel. Close released the texture and returned the live page count to zero. Reopening restored the red center. [Device evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-world3d-gate.json)

Three separate exports of the same 2D Touch Square game source were executed in a bare Node VM. With matching frame IDs, all three emitted identical 88-byte EGR2 packets at tick 7 and after the touch at tick 8, then rejected a stale contact and closed. The shared targeted tests passed 44/44 before packaging. The standalone Android kit verified 972 files and its TypeScript declaration config; it exported the same external source with delivery-input verification, built a signed 64,299,449-byte APK, and installed it on a physical Galaxy Z Fold7. The touched center was RGBA (243,160,81,255); the background was (18,24,38,255). The placed square's actual surface was byte-identical after context reconstruction. Close returned zero resident pages and reopen succeeded. [Evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/native-portable-project-20261129.json). The combined candidate then rebuilt all three bundles; its Android game.js matched the installed APK source byte-for-byte and the packet comparisons repeated exactly. An independent combined source review ran 58/58 targeted tests including actual esbuild export and iOS packaged assets. This is not an iPhone/HarmonyOS native device or performance result.

To reproduce the wire check after preparing the three examples:

```text
node runtime-sdk/project/check-portable-bundles.mjs --android-game <generated-game.js> --ios-dir <prepared-scene-dir> --harmony-scene <prepared-hap-project>/entry/src/main/resources/rawfile/scene.js --game-source runtime-sdk/examples/portable-square/game.mjs
```

Use the general [Runtime SDK platform plan](runtime-sdk.md) for supported profiles and the target device qualification policy. The product prioritizes recent Android, iOS and HarmonyOS versions and the Top 20 active installed models released within the previous five years for each relevant market/platform. A dated ranking and real same-platform coverage are needed; one phone and a simulator do not qualify that target. No dedicated support for unusually old OS versions or devices is promised.

The combined [Apple job](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/job/141101093730) passed real simulator Metal, named assets, controlled touches and relaunch storage; [HarmonyOS source CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449675/job/141101093794) passed its generated project bundles and arm64 Rust cross-build. Physical iPhone/HarmonyOS installation remains unqualified.

After main advanced to f990b1f7 (new static Graphics capture), all three portable packets repeated exactly but the Android game.js bytes changed. A fresh signed 64,300,037-byte APK was installed on the same Fold7 and the five-stage open/touch/restore/close/reopen run passed again; the touched and background RGBA samples and restored canvas were identical. The newer and original hardware receipts are both retained.

## Packaged asset regions and still images

`@egret/native-assets` exposes `createNativeAssetReader(host, {index, prefix: "assets/"})` for a portable project's verified immutable asset-length index. Its `readBytes(name, {range: {start, end, total}, signal})` returns an exact owned buffer (206 and absolute offset), or 404/416. Native hosts can seek directly into a declared package file using `host.assets.readRangeChunks(path, start, length, signal)`; older hosts stream and discard the prefix without retaining the full file. The whole/chunk/text APIs are unchanged. Each native chunk is bounded to 64 KiB and a single assembled region to 64 MiB. Invalid paths, inconsistent lengths, cancellation and truncated reads cannot publish a partial result. `readJson` uses strict UTF-8; `decodeImage` supplies straight RGBA texture source data with explicit close ownership for recovery.

On Android Fold7 (17, trimmed V8 15.8.62.52, native GLES3), the actual 3,910,964-byte temple region within the 11,684,032-byte high-model pack took a median 115.37 ms through prefix streaming versus 50.85 ms through direct ranges, in eight alternating runs (ABBA twice). Cross-bridge bytes fell from 11,272,192 to 3,910,964 and chunks from 172 to 60. Hashes matched and cancellation/retry passed. The source pack and game assets are not redistributed; only the measurement is recorded. [Device evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-asset-ranges-20261130.json). This is a resource-read measurement, not a game startup or memory claim. A commercial unsigned HarmonyOS HAP builds; physical HarmonyOS and iOS range performance remain open.

iOS additionally admits complete, non-animated single-image RIFF WebP through ImageIO (bounded encoded bytes and pixels, reject malformed or animated containers rather than choosing frame zero); HarmonyOS applies the same still-container check before native ImageSource decoding. Previous PNG and JPEG paths remain. Apple pixel/refusal regressions are provided; physical WebP parity is not inferred from a package build or from Android range evidence.

The accepted [Apple CI #651](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) ran bundled UTF-8/chunk cancellation and retry tests, including a native-range packaged-model simulator pass with retirement and complete retry. The ImageIO executable (test-image-decoder.m) passed its exact self-authored 2 × 2 RGBA WebP fixture, truncated and animated WebP refusal, as well as PNG and oriented JPEG. No physical iPhone or HarmonyOS throughput or WebP parity is claimed.
