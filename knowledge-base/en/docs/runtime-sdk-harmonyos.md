# HarmonyOS native Runtime SDK: first EGR2 source profile

[简体中文](../../Cns/docs/runtime-sdk-harmonyos.md)

The first Stage host source uses the system JSVM for game logic, ArkTS for the application/surface boundary, NativeWindow and EGL/GLES3 for presentation, and the existing Rust EGR2 executor for validation and rendering. It is not a WebView host and does not port the Android JVM or duplicate the renderer. This initial profile shares the portable 2D game-entry/immutable-atlas contract and allows an optional customer touch callback. The release project is self-contained after preparation; vendor signing is external.

| Evidence | Result |
| --- | --- |
| Node scene contract | 3/3 test cases; packet equality, atlas republication, touch cancellation and close during asynchronous opening. |
| Prepared customer entry, bare Node VM | Touch-square 320 × 192, frame changed on input, cancelled old contact ignored, scene closed. |
| Unchanged shared portable-square entry, bare Node VM | 160 × 120; frame bytes at the same logical tick change after input, pause cancels old contacts, and close settles. |
| Packager configuration | Custom bundle, Chinese application name and version read back correctly; invalid bundle/version and existing directory refused. |
| Prepared 40-card bundle, bare Node VM | 1,024-byte atlas; EGR2 bytes equal the original capture at ticks 0/7/59/60; republication and close verified. |
| Windows native Rust tests | 32/32 passed. |
| Rust arm64 cross-build | Rust 1.100.0, target aarch64-unknown-linux-ohos; release static archive 25,069,314 bytes (SHA-256 33d82ea9627fbc11fcb48612f88c1599efeb624130ec00f1d0d83bf111884cd7). |
| Native C++ signature syntax | Three translation units passed ARM64 Clang with official API 12 [OpenHarmony SDK public headers](https://github.com/openharmony/interface_sdk_c/tree/6db85c5d773fb2fb23758fb086a093db0b701522), both Android and Unix EGL window-type branches; Android NDK C++ sysroot, no vendor link. |
| Huawei toolchain, C++/ArkTS build, installation and device | Not qualified: DevEco SDK/CLI and a signed-device path are unavailable on the current development computer. |

The prepared bundle is executed in Node for the evidence above, not in system JSVM; no device frame rate, HAP size, battery, thermal, driver behavior, rendered pixels or real touch has been measured. The hardware qualification remains open. Save, resource/network/audio service parity, text input, 3D and the higher 2D packet versions remain separate work from this initial profile.

The build instructions, entry API, limits, source references and exact verification commands are in the [HarmonyOS host guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.md). The official Huawei toolchain download requires account access; do not replace it with an unofficial archival SDK or imply vendor acceptance.
