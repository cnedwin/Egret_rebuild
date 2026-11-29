# HarmonyOS native Runtime SDK

[简体中文](../../Cns/docs/runtime-sdk-harmonyos.md)

Games use the shared Rust GLES3 renderer for an indexed World3D scene with optional skeletal deformation and a 2D HUD. The Stage host runs the game in system JSVM, reads manifest-declared assets, and exposes app-private UTF-8 saves through `host.storage`. [Portable game guide](native-portable-project.md).

| Capability | Current evidence |
| --- | --- |
| Portable World3D + HUD | The prepared JS bundle loaded the 908-byte GLB and 256-byte map. Its E3D2 packet contains one indexed geometry, two draws and a transparent EGR2 overlay. A touch changed the packet. Pause/resume preserved the changed frame and page. |
| Skinned GLB | The prepared pennant bundle used one skinned draw and one rigid draw with a transparent HUD. In a bare JS context touch changed only the second bone’s Y translation. Pause/resume reproduced the 1,416-byte bent frame and color page. The subsequent ARM64 build linked the portable renderer entry and GLES palette upload. [Skinning receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-skin-link.json). |
| Packaged assets | Whole-file UTF-8 and binary reads through 256 KiB. A 262,147-byte resource arrived in five bounded parts. Cancellation, late results, failure and retry were checked. |
| Streamed GLB | The generated gate game canceled after two 64 KiB parts, then opened a fresh stream and loaded all 413,028 bytes in seven parts. A separate launch closed during the second read. Late delivery left zero queued requests and no published page. Both checks ran in bare JS. |
| App-private saves | Rust tests touched real files, including UTF-8, concurrent writers, isolation and reopen after a process exit with a partial journal. Three independent bare JS contexts exercised the save-lantern UI with a bridge double. |
| ARM64 native build | Public OpenHarmony API 20 helped build and link the actual four C++ translation units with the Rust archive in Release. The ELF64 AArch64 shared object is 6,233,344 bytes. Link-time imports resolved against the SDK with `--no-undefined`. [Build receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-native-services-link.json). |
| ArkTS host | The public API 20 SDK checked the prepared page and ability with zero errors and one native-import warning. Its compiler emitted 20,804 and 5,652 bytes of Ark bytecode respectively. Disassembly identified the game page’s native renderer import and the ability’s page-load call. The HAP packer still needs the generated Stage module manifest. |
| Remaining acceptance | Commercial DevEco/Hvigor HAP build and signing, installation, JSVM execution, GPU pixels, actual touch and surface reconstruction, force-stop save recovery, device power loss and hardware performance. |

The earlier 40-card EGR2 fixture, texture republication and touch cancellation remain covered by the portable source checks. Delta and resident 3D, extended materials, audio, networking and IME remain separate development work. API 12 is the original minimum source contract. The current native library linked against the public 6.0.0.47 API 20 SDK. Native device and operating-system compatibility must be recorded for each tested combination. [HarmonyOS build instructions](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/harmonyos/README.md).
