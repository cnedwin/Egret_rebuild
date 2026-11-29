# Android native release verification — 2026-11-29

English | [简体中文](../../Cns/docs/android-native-release-20261129.md)

The Android project player was rebuilt from the engine baseline `2eda76452f42ecfccce476c1deeac94466635227` without modifying the example games. This is a packaging and functional check of the current native profile, not a compatibility certificate for every game or phone.

## Build and device

- Node 26.7.0, pnpm 11.25.0, Rust 1.100.0, Android platform API 36, NDK r27c, JDK 17, Gradle 8.11.1 and AGP 8.9.1. The shared native Rust tests passed (32/32).
- Rebuilt the AAR for arm64 with the default trimmed V8 15.8.62.52 and GLES3. Generated two independent embedded Activity projects and signed local Release APKs with a dedicated QA certificate. The 2D AAB also built and passed local JDK jarsigner verification; QA self-signed, missing timestamp/chain and manifest-order warnings are retained in the original log. This does not establish certificate trust or store acceptance. Those keys and packages are not published with the engine.
- Galaxy Z Fold7 (SM-F966U1), Android 17, 2520 × 1080 landscape screenshot. ADB-injected input targeted only the owned application while it was unlocked. Both test apps were removed and the previous foreground was restored. This is physical hardware and automated input, not human-finger or Play Store validation.

| Package | Signed bytes |
| --- | ---: |
| Moon Herbarium APK | 64,339,663 |
| Moon Herbarium AAB | 17,494,902 |
| Terraced Hills APK | 64,958,430 |

## Actual native game operation

**Moon Herbarium (2D).** Opened the current AAR with the unmodified example and observed the Chinese label and atlas scene. Selected the first two ingredients then pressed Brew: the next prescription appeared, the two inventory counts decreased from four to three and the delivery count increased to one. The player recorded six input events and one sound start (not an assertion about audible output). Four texture pages were resident initially and after resume. A background/foreground transition recreated the GLES context (1 → 2). Closing released all seven game texture acquisitions, all four active page registrations, and the native resident count returned to zero. Reopening reached the scene again.

**Terraced Hills (3D).** Generated the existing textured terrain GLB before packaging. The game cancelled its first read at 131,072 bytes, imported 1,195,336 bytes, unloaded on a tap, re-imported on the next tap and survived a background/foreground transition. On close, both imports had matching retirements and the native texture count returned to zero. The reload and recovered 1465 × 824 physical game surface matched exactly. The first capture and later stable frames differed at 21,940 pixels (maximum channel difference 29); this difference is retained, not treated as an exact initial-pixel pass. The state and visible terrain were inspected, and the unloaded capture differs. No absolute GPU performance or power claim is made.

The original observation receipts, including initially mistaken collector predicates and lease contention, are identified in the [bounded evidence record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-native-release-20261129.json). The initial UI collector did not recognize the actual SurfaceView and expected a debug-only code cache field; the final run uses the owned surface bounds and release diagnostics. The terrain generator had to be invoked before export. Its first device collector unnecessarily required a batch geometry packet for a smaller valid GLB; the final run verifies actual texture residency, cancellation and scene cleanup. No engine limits or game source were changed for these reruns.

## Reproduction

Follow [Android project player](android-project-player.md) with the same toolchain and a private test signing key. Build the AAR without choosing a different V8 profile. Export `runtime-sdk/examples/moon-herbarium` with `--layout embedded`. For the textured terrain, run `node runtime-sdk/examples/terrain-glb/prepare.mjs <new-project-directory>` before exporting that directory. Build `assembleRelease bundleRelease` for the 2D app and `assembleRelease` for the 3D app; check signatures with the installed Android and JDK tools. Install on an authorized device and operate the two examples as described above. The generated sample and exact source identity, not these proof-only package IDs, define the behavior under test.

Broader phone model/OS coverage, native iOS signing and HarmonyOS qualification, gameplay-dependent APIs, and formal sustained frame-time budgets remain separate acceptance scopes.
