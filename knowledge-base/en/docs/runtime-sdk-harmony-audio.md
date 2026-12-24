# HarmonyOS Runtime SDK: portable audio

[简体中文](../../Cns/docs/runtime-sdk-harmony-audio.md)

The portable API has one output-only PCM cue-bank provider on HarmonyOS. It uses the existing game lifetime and manifest asset naming; there is no second JavaScript resource manager. The provider has one native worker for reading and decoding the same 64 KiB rawfile parts, and Rust for bounded voice state, cached decoded samples and stereo mixing. OHAudio supplies the actual native output callback.

| Contract | Behavior |
| --- | --- |
| Range and loop | Source sample frame range, in PCM16 WAV; zero count means the remaining frames. A one-shot ends exactly at the selected range; a loop wraps inside it. |
| Voice and gain | 32 live voices, gain/master in [0,1], pan in [-1,1]; inactive/missing IDs fail and are never recycled in one session. |
| Assets | 16 MiB input, mono/stereo, 8–192 kHz; no arbitrary file access. Decoded cache bounded to 24 MiB and 32 entries, with live clips retained. |
| Realtime output | 48 kHz stereo with linear source-rate interpolation and saturated PCM16 mixing. Non-blocking callback lock; contention emits silence without advancing the source range. |
| Lifetime | Background pauses without advancing the sample cursor; start/stop and file IO run off the UI thread. Close prevents new work, cancels queued reads between chunks, joins the worker and releases native output and storage. |

The current API 12 source minimum is preserved by using the compatible OHAudio renderer callback group, whose individual successors for error/interrupt handling require newer system APIs. The SDK declares the older group deprecated in API 20, not removed. No audio capture permission or input is used. Platform focus/route behavior across calls, Bluetooth and device combinations still requires specific qualification.

Renderer STOP and terminal errors retire that output rather than treating them as a reversible pause. Its voices keep their places. The next sound, or the return of the app to the foreground, opens a fresh renderer on which they go on. Each renderer owns a distinct integer callback token; retirement removes it under the same bounded registry lock used for mixing. A late error, resume or write callback cannot access the closed host or change the replacement's state. The realtime writer uses a non-blocking lock and supplies silence on contention. Native renderer release remains a vendor operation outside the UI/render callbacks.

## Repeat the isolated probe

After the standard checkout build and installing esbuild 0.28.2:

```sh
node runtime-sdk/harmonyos/examples/prepare-audio-probe.mjs ./work/audio-cues
node runtime-sdk/harmonyos/prepare.mjs --project ./work/audio-cues --esbuild ./work/harmony-bundler/node_modules/esbuild --out ./work/harmony-audio
node --test tests/runtime-sdk-harmony-session.test.mjs
cargo test --locked --offline --manifest-path runtime-sdk/native/Cargo.toml
cd ./work/harmony-audio
node build.mjs --native
hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
```

The generated project includes an original 240,044-byte WAV whose selected region is surrounded by silence; four original shader-independent color panels verify native callback output (pan/level), live gain/master, right-channel one-shot completion, and a canceled or invalid sample request. This observes output PCM supplied to the native renderer, not audible speaker output or a microphone measurement.

## Evidence boundary

- Windows Node 26.7.0: 6/6 Harmony session tests, including logical asset names, forwarding, capability presence and lifecycle. Rust 1.100.0: 53/53 native tests including exact-range, looping, pan, level, sample-rate conversion, refusal, cancellation and cache cleanup.
- The final commercial DevEco SDK/Hvigor arm64 debug build completed 34/34 tasks. The unsigned probe HAP measures 3,495,121 bytes; SHA-256 `663cff2e628d623c7c0648b9640fbe3d87cb2df5c13cfa3923464762943c798a`.
- Pura 70 Ultra, HarmonyOS 7: the initial audio profile source was rebuilt with versionCode 9, signed for development, installed and launched successfully (PID 50055). All four probe panels were green, including callback PCM peaks, dynamic gain/master, one-shot completion and canceled/invalid requests. The earlier versionCode 8 control also passed all four before idle-worker and cache-parser adjustments. The signed version 9 HAP is 3,571,259 bytes, SHA-256 `06c0994477f607da47659bbde7c091efd56697b0c91cdc72f5407779670d9a8c`. [Observation receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-audio-20261130.json).
- The terminal-renderer retirement follow-up added an exact STOP/late-resume, stale-token and new-voice regression, bringing the Rust suite to 54/54. The corresponding fresh unsigned commercial HAP completed 34/34 tasks, 3,499,877 bytes, SHA-256 `a4278c085fa8959895a139cace3efdff05ac074967cda04a3dc3d1e95575b7e6`. The version 9 device result above is retained as historical evidence, not a physical audio-focus test of this follow-up.
- A separate offline OpenHarmony API 20 Release HAP of that follow-up linked against the public SDK with Hvigor 5.8.9 (one existing ArkTS native-import warning). The unsigned HAP is 3,388,002 bytes, SHA-256 `1a33b58aeadb239c24cecaa83515f66719435e4daf6cea5ce6de248bca9ac9f8`; manifest readback reports API 20, minimum API 12 and device type `default`. No install or device acceptance is implied.
- Audible speaker output, actual foreground/background audio-focus events, device performance and general audio format coverage are separate claims. Compressed file decoding, streaming and audio input are outside this PCM profile.

Implementation independently authored; API declarations and lifecycle expectations checked against the installed official SDK and [Huawei OHAudio playback guide](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/using-ohaudio-for-playback/) and [renderer reference](https://developer.huawei.com/consumer/en/doc/harmonyos-references/capi-native-audiorenderer-h/).
