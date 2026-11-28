# A portable native game with Egret Runtime SDK

English | [简体中文](../../Cns/docs/native-portable-project.md)

The portable EGR2 profile is a deliberately common 2D game entry for Android, iOS and HarmonyOS. It shares Egret's captured frame format, fixed atlas ownership, logical touch coordinates, pause/resume and close contract. It does not replace the richer Android project player or guarantee that arbitrary browser games already run on all three systems.

## The same source

The included [Portable Touch Square](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/portable-square/game.mjs) has one `openGame(host)` implementation. It creates an Egret Engine and Scope, returns a 160 × 120 stage, fixed atlas array (empty in this example), and `capture(tick)`, `input(event)`, and `close()`. A touch moves the square. The host cancels contacts on suspension; the game releases its scope and engine on close.

Use positive contact IDs, `type: 'down' | 'move' | 'up' | 'cancel'`, and logical `x, y, dx, dy` coordinates. A contact admitted in the stage may move beyond it; pause cancels existing contacts and a stale move or up cannot start another. Hooks `pause()` and `resume()` are optional. The profile admits opaque-output normal, nearest-sampled EGR2 quads, immutable atlas slots 1–255 and bounded physical scissors. A game's own assets and optional services depend on the selected platform; unsupported storage or resource operations report `NotSupportedError`.

### Android

Follow the [Android project player guide](android-project-player.md) for toolchain and release signing. The sample's `project.json` declares the same 160 × 120 stage, and its `main.mjs` simply installs the portable profile:

```js
import { installAndroidPortableProject } from '@egret/android-player-portable';
import { openGame } from './game.mjs';
installAndroidPortableProject({width:160,height:120,openGame});
```

Export the sample directory with the normal `create-app.mjs --project ... --aar ... --esbuild ... --id ... --out ...` command and Gradle `assembleRelease` or `bundleRelease`. Include `runtime-sdk/project/android-player-portable.d.ts` and its player-project declarations in a TypeScript project. This alias is supplied by the RSDK exporter, not a separate npm package. The Android handoff kit contains all shared source and type imports; use `--verify-delivery-inputs` when exporting an external project's game from that kit.

### iOS

On macOS, follow [the iOS host guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md). Pass the exact same `game.mjs` to `node runtime-sdk/ios/prepare.mjs --entry <game.mjs> --esbuild <module> --out <new-scene-dir>`. Build the simulator or arm64 device project with `build.sh`; the owner selects a valid signing team and exports an IPA through Xcode or `package-device.sh`.

### HarmonyOS

Follow [the HarmonyOS host guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.md). Pass the same `game.mjs` to `runtime-sdk/harmonyos/prepare.mjs --entry <game.mjs> --esbuild <module> --out <new-project-dir> --bundle <registered-bundle-id> --name <name>`. Build the Rust arm64 archive with the generated project's `build.mjs --native`, then use the official SDK and Hvigor to build a HAP. The source project uses native JSVM and XComponent/EGL/GLES3, not a WebView. Vendor compilation and signed device installation require the official toolchain and a device.

## Evidence and boundaries

| Capability | Android | iOS | HarmonyOS |
| --- | --- | --- | --- |
| Native product path | AAR, external-signed APK/AAB | Xcode simulator/device archive, signed IPA export entry | Stage project, arm64 OHOS Rust archive and official HAP build entry |
| Shared portable code | Verified on Fold7 | Prepared customer bundle; JSC/Metal simulator verification for the reference profile | Prepared customer bundle; JS wire-protocol and official native API header check |
| Save and packaged assets | Supported by existing player | Shared bounded saves and named text/bytes/chunks | Explicitly unavailable in this first native profile |
| Additional native 3D and EGR3–EGR6 | Selected profiles, not browser parity | Outside portable profile | Outside portable profile |
| Release/physical qualification | Current 2D and textured GLB on one Fold7; existing local upgrade proof | Device archive is unsigned without an owner identity; physical app not verified | HAP vendor build, signing and device installation not run |

Three separate exports of the same game source were executed in a bare Node VM. With matching frame IDs, all three emitted identical 88-byte EGR2 packets at tick 7 and after the touch at tick 8, then rejected a stale contact and closed. The shared targeted tests passed 44/44 before packaging. The standalone Android kit verified 972 files and its TypeScript declaration config; it exported the same external source with delivery-input verification, built a signed 64,299,449-byte APK, and installed it on a physical Galaxy Z Fold7. The touched center was RGBA (243,160,81,255); the background was (18,24,38,255). The placed square's actual surface was byte-identical after context reconstruction. Close returned zero resident pages and reopen succeeded. [Evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/docs/evidence/native-portable-project-20261129.json). The combined candidate then rebuilt all three bundles; its Android game.js matched the installed APK source byte-for-byte and the packet comparisons repeated exactly. An independent combined source review ran 58/58 targeted tests including actual esbuild export and iOS packaged assets. This is not an iPhone/HarmonyOS native device or performance result.

To reproduce the wire check after preparing the three examples:

```text
node runtime-sdk/project/check-portable-bundles.mjs --android-game <generated-game.js> --ios-dir <prepared-scene-dir> --harmony-scene <prepared-hap-project>/entry/src/main/resources/rawfile/scene.js --game-source runtime-sdk/examples/portable-square/game.mjs
```

Use the general [Runtime SDK platform plan](runtime-sdk.md) for supported profiles and the target device qualification policy. The product prioritizes recent Android, iOS and HarmonyOS versions and the Top 20 active installed models released within the previous five years for each relevant market/platform. A dated ranking and real same-platform coverage are needed; one phone and a simulator do not qualify that target. No dedicated support for unusually old OS versions or devices is promised.

The combined [Apple job](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449651/job/141101093730) passed real simulator Metal, named assets, controlled touches and relaunch storage; [HarmonyOS source CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46184449675/job/141101093794) passed its generated project bundles and arm64 Rust cross-build. Physical iPhone/HarmonyOS installation remains unqualified.

After main advanced to f990b1f7 (new static Graphics capture), all three portable packets repeated exactly but the Android game.js bytes changed. A fresh signed 64,300,037-byte APK was installed on the same Fold7 and the five-stage open/touch/restore/close/reopen run passed again; the touched and background RGBA samples and restored canvas were identical. The newer and original hardware receipts are both retained.
