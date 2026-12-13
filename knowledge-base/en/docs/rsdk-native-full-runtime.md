# RSDK Native Full Runtime

[简体中文](../../Cns/docs/rsdk-native-full-runtime.md)

Native games should retain the gameplay and image quality of the shared Egret 7 project. Native renderers are not required to reproduce arbitrary browser globals. Compare image quality, interaction, memory, frame pacing and power on the same device before claiming a native advantage.

## Delivery order

| Package | Deliverable | Dependency |
| --- | --- | --- |
| R1 | Composable resident frame, high-frequency material modes, ordinary skin palettes and advanced HUD | E3DA baseline |
| R2 | Textured PBR, dynamic lights, fog, shadows and skinning in the same scene | R1 |
| R3 | Native paragraph text, complex UI, animation, clipping, effects and platform editing | R1; parallel with R2 |
| R4 | HDR, environment lighting, particles, post-processing, reflections and explicit portable shader contracts | R2 and relevant R3 composition |
| R5 | Shared lifecycle, host services, resource loading and release packaging | R1; staged alongside R2–R4 |
| R6 | Residency/copy reductions, compressed resources, asynchronous preparation, pacing and measured quality tiers | Qualified preceding slices |

This is a delivery plan, not a current availability table. Platform and device evidence is version-specific; source admission, compilation, simulator, host GPU and physical phone results are distinct.


## Delivered scope of the R1–R6 integration

The R1–R6 target now has the bounded native source profiles described below: composable resident material/skin/HUD through v20, lighting/shadows/PBR, native UI text/mask/editor, HDR and reflection/depth post, independently authored GLES GLSL and Metal MSL hooks, segmented original geometry, native ETC2, native program preparation, host storage/network/window contracts, optional PCM dynamics, frame pacing and world-only scale on their declared hosts. Capabilities are announced by the installed renderer/host, not inferred from the exporter alone. Existing projects continue with the old opt-ins and resource budgets.

The protected integration through [PR #655](https://github.com/cnedwin/Egret_rebuild/pull/655) added bounded cube [image-based lighting](rsdk-native-composable-ibl.md), directional cascade and point-light [shadow atlases](rsdk-native-shadow-atlas-contract.md), and independent [UV0 and billboard](rsdk-native-uv-billboard-contract.md) profiles on GLES and Metal. R3 adds [retained static and World3D HUD layers](rsdk-native-static-layers.md), separate encoded-sRGB UI, and [native declarative views](rsdk-native-declarative-views.md). The pinned original NezhaSea market (including confirmation, sale, cached drag reuse and ring merge) and PeachCreek empty-lot inspector run with the same source modules on actual Windows dual backends and Fold7 trimmed V8, with cancellation, resource retirement and reopening captured separately. The physical result is representative UI, not whole-game or human IME certification. The earlier missing Unicode property literal support is resolved by [bounded build-only lowering](rsdk-trimmed-unicode.md), not full Intl or a browser emulation layer.

R6 now has a [same-output controlled performance and lifecycle record](rsdk-native-performance-baseline.md): four 45-second Fold7 A/B/B/A observations, nine fixed color probes (maximum channel difference 3), and earlier 600-second direct-path sustained observations and recovery. Browser callbacks, native CPU submissions, physical display presentation, GPU time and energy are separate metrics; the last three are unavailable in this run, so no universal performance superiority is claimed. The final complete original SnowTemple APK is separate. HarmonyOS source/build and iOS Metal/simulator results remain capability-specific; they do not qualify a signed physical device or the Top20 device matrix. Arbitrary GLSL-to-Metal translation, unsupported browser APIs, secondary UV layouts and the wider scene/effect profiles remain explicit boundaries rather than silent degradation.

## R1: composable resident frame

E3DB reuses the bounded E3DA streamed geometry and instance lanes, independent palette data, ordered draw list and transparent HUD. It does not introduce a new protocol for each material combination. E3D1–E3DA retain their previous admission rules and native ABI.

Opt in explicitly with:

```js
createPortableWorld3D(currentView, {
  composableWorld3D: true,
  residentGeometry: true,
  streamGeometry: true,
  skinning: true
});
```

The composable option admits instance and ordinary transparency lanes. Skinning remains an explicit opt-in for ordinary skinned meshes; R1 does not admit skinned or transparent instance groups. R4 adds independently negotiated [additive particle groups](rsdk-native-composable-particles.md) without admitting ordinary blended instances. Declare `world3d.composable` for a shared game and only require other capabilities it uses. Native binaries independently advertise composable version 1 or later; legacy binaries refuse this format. A capability report describes the source exporter rather than proving installed GPU behavior.

This slice enables Standard and base-color Unlit, opaque and cutout (opacity 1), normal and additive transparent draws (depth write off, no shadow casting), automatic rigid instance grouping, and the existing EGR2–EGR6 HUD forms. Keep the existing material and texture restrictions, 2 MiB per geometry packet, 16 MiB resident geometry, 64 groups and existing active-row budgets. R1 alone does not admit advanced lighting or alpha-mask HUD effects. [R2 composable lighting](rsdk-native-composable-lighting.md) and [R3 UI alpha masks](rsdk-native-alpha-mask.md) extend those lanes through independent capability admission. Other advanced lighting, FX sections, arbitrary browser APIs and full three-platform visual parity remain future work.

The draw table retains its 132-byte record. At offset 92, low flags are double side (1), vertex color (2), blend (4), alpha mask (8), unlit (16), additive (32). The high unsigned 24 bits describe cutout cutoff or blend opacity, exclusive; reserved bits and incompatible mode combinations refuse. Opaque/cutout draw before sorted transparent draws. Cutout discards using base-color/vertex alpha; ordinary transparent draws keep depth testing and do not write depth. Additive uses source-alpha plus destination color while preserving destination alpha.

Same-tick retry and device recovery reconstruct immutable geometry, palette, material and instance snapshots. Only an acknowledged predecessor of the same generation can reference geometry or deltas. Three hardware backends should use their established per-device capabilities and resource ownership, without silently downgrading a rejected feature.

## Reproduction and status

The programmatic tests cover protocol admission, old profile refusal, instance deltas, automatic grouping and exact recovery. The composed FPS fixture uses the same pinned original assets and placement preparation, with original procedural cutout/additive additions:

```sh
node --test runtime-sdk/project/world3d-composable.test.mjs runtime-sdk/project/world3d-mixed-materials.test.mjs
node runtime-sdk/examples/mixed-fps/prepare.mjs <pinned-FPS-directory> <new-project> --composable
```

Build with the existing native exporters and the shared browser reference. Device results and remaining gaps are recorded separately from the plan.

### Scoped hardware results (2026-11-30)

[Device record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-full-runtime-r1-20261130.json). RTX 5090 Laptop ANGLE D3D11 GLES3 presented the three actual E3DB material/HUD states: nine analytical probes differ by at most one channel value; both EGR6 and EGR2 recovery are pixel-exact. The original two-bone pennant plus instances matches the ordinary reference pixel-for-pixel at both poses; bone-only updates upload no geometry batches or instance rows. Seven E3DA compatibility states also passed.

The prepared FPS fixture keeps 189,652 triangles and six world draws. On Fold7 (Android 17, trimmed V8 GLES3 Release APK), cutout interaction changes 33,607 of 1,616,240 compared pixels; automatic versus explicit grouping, background recovery and reopen have zero differences. Camera and cutout-only changes do not re-upload geometry or instance rows. Short submission-interval p95 is 8.590–9.792 ms across the sampled states (180 samples after 30 warmup), not a controlled browser/native performance comparison. Desktop hardware WebGL2 and WebGPU both pass the same cutout, grouping and reopen route.

Neither physical iPhone nor physical HarmonyOS has been qualified for this R1 frame in this record; no complete native parity or sustained power claim is made.

Commercial DevEco ARM64 Release HAP built successfully (9,374,810 bytes, unsigned). A connected Pura 70 Ultra runs HarmonyOS 7 / API 26; the available provision does not cover the separate QA bundle. No app was overwritten or installed.

Final [Apple CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46379492609/job/141714892735) passed the three E3DB Metal material/HUD states and recovery on Apple Paravirtual hardware, and the iOS simulator job succeeded. [PR #647](https://github.com/cnedwin/Egret_rebuild/pull/647) merged; physical iPhone remains unqualified.

## R4 scoped scene-linear post pipeline (version 7)

Opt in to `composablePost: true` and declare `world3d.composablePost`. Return a `post` descriptor from the existing view callback, for example `{post:{bloom:{threshold:1.42,knee:.36,intensity:.18,levels:6},fxaa:true,vignette:.35,contrast:1.13,saturation:.94}}`. This is a bounded PST1 lane, not an arbitrary browser post API. It accepts an opaque World3D background, renders and blends into native RGBA16F before ACES, reuses the Egret 3D dual-filter down/up bloom and display-space FXAA, and composes EGR2–EGR6 UI afterwards. Effective bloom count is bounded by requested levels and actual dimensions; zero intensity needs no bloom targets. HDR/depth, pyramid, optional RGBA8 FXAA and final color/HUD use the common 64 MiB target budget. Unsupported attachment allocation refuses instead of silently dropping quality. Same-tick recovery keeps the encoded post parameters; disable/resize retires the previous targets.

[Scoped RTX result](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-post-20261130.json): nine shared native fixture states, five analytical RGB probes exact, all nine EGR6 HUD markers exact; bloom changes 3,992 pixels, repeated bloom, disable and re-enable pixel-exact. A true EGL pbuffer resize from 144×96 to 96×64 preserves resident geometry and full recovery is pixel-exact. This is not a comparative browser/native frame-time claim. Actual Apple Metal and mobile qualification remain separate. SSAO, depth-aware custom post, arbitrary browser GL hooks, wider HDR instance color and full game fidelity are still open.

## Cumulative bounded raster and service integration

E3DB v8 independently negotiates [reflection](rsdk-native-composable-reflection.md), scene-linear post and [per-use samplers](rsdk-native-composable-samplers.md) alongside R2 lighting/maps, v5 particles and R3 HUD. The WFX1 order is LIT1, REF1, MAT1, PST1, SMP1. The mirror draws into its own LDR sRGB color/depth targets before the main HDR pass; only the latter uses half-float scene-linear blending. HDR resolve and FXAA run once before the HUD. All attachments share the checked target budget, and stale owners are trimmed before allocating a changed layout. The combined source fixture retains geometry, changes instance alpha, reuses mirror content and restores the exact captured current tick. The prior isolated physical receipts do not certify the combined source. Optional iOS HTTPS/WSS follows the [native network contract](native-network-production.md); hosted checks are not physical TLS or signed iPhone qualification.

### Combined native GPU qualification

The v8 combined fixture on RTX 5090 Laptop (ANGLE D3D11 GLES3) drew directional shadows, planar reflection, PBR texture maps with distinct samplers, instanced additive particles, HDR bloom/FXAA and EGR6 color-matrix UI in one frame. Unchanged mirror reuse was pixel-exact; the changed particle frame differed in 1,175 pixels and retained its exact blue HUD probe. The first resident geometry batch transferred 2,428 bytes and later frames none; instance updates were 288, 0 and 16 bytes, mirror update/reuse used 6/4 world draws. Full replay into a fresh context was exact and retirement returned geometry and instance bytes to zero.

An isolated trimmed V8 GLES3 Release QA APK executed the combined scene on physical Fold7 (Android 17). Across 1,503,502 surface pixels, reuse, background reconstruction (two contexts) and clearing the changed particle were exact, while the actual input changed 28,796 pixels. Frame submission-interval p95 was 9.05–9.84 ms (180 after 30 warmup); this is a short fixture measurement, not a game or paired performance claim. Steady sampled world geometry transfer did not increase. The test closed its activity and restored the prior foreground. [Combined hardware receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composed-pipeline-20261130.json). Wider native parity, physical iOS/HarmonyOS and the complete original game remain open.

## Automatic quality in portable games

On Android and iOS, `createPortableWorld3D` adapts existing composable scenes without another setting. Built-in model and terrain LOD follow the [browser detail multipliers](world3d-app.md). A scene can benefit without post-processing or shadows. Android samples foreground elapsed milliseconds and iOS uses the host's monotonic clock. Only consecutive acknowledged live frames count. The [mobile timing policy](world3d-app.md) applies. A steady cadence near 30 Hz is treated as deliberate pacing. Pausing, switching scenes, resizing or losing frame continuity starts a new measurement window. A recovered frame keeps its original parameters. When a monotonic clock is available, the adapter separates game capture from packet encoding. A majority of over-budget captures prevents a drop in detail. With ambiguous pressure it can try one tier for two windows, retaining it only if mean frame time improves by at least 5%. A failed trial has a 30-window cooldown. Neither phase measures GPU completion.

From high to low, an existing bloom pyramid defaults to 4, 3 and 2 levels. An explicit level count wins. An ordinary single directional shadow map targets the authored size, 1024 and 512 texels respectively. Smaller maps are never enlarged. If the filter radius exceeds half the tile width, the encoder retains a larger size that fits. The same caps apply to cascade and point shadow atlases with default light tiles. The encoder refits each projection and caster mask at the selected size. A protected visible caster keeps the full directional map or shared atlas because all native tiles must have the same edge. An explicit light tile keeps the advanced atlas fixed. Supplying a reflection descriptor keeps both ordinary and advanced shadow sizes fixed.

A [small stable mirror](rsdk-native-composable-reflection.md) can refresh every 1, 2 or 4 calls unless the game assigns an interval. Camera changes and observed motion require a fresh draw. The existing restriction on mixing camera-dependent `Lod3D` with a native reflection remains. The [sampler extension](rsdk-native-composable-samplers.md) uses ordinary large resident World3D pages on compatible players. A material protected in either view keeps its original sampling. Older players and compressed native pages retain the original sampling.

A custom post pass or explicit scene scale keeps the authored settings. A missing clock or acknowledgements and iOS diagnostic captures also retain the original settings. The host adds no passes or mandatory game capabilities. This policy does not change HUD resolution or simulation timing. Physical performance still requires device measurements.

## R6 native frame target

A portable project's manifest may set `"nativeFrameRate": 30` (also 60, 90, 120). Unspecified projects keep their previous host cadence. Android uses actual Choreographer timestamps and one outstanding frame; it skips early refresh callbacks rather than generating extra simulation ticks and never dispatches catch-up bursts after suspension or context change. Recording/replay benchmarks retain their independent calibration cadence. iOS passes the requested preference to MetalKit; HarmonyOS configures the existing Stage timer. These are targets, not guaranteed refresh rates or substitutes for the frame-time evidence.

A physical Fold7 ran the same combined render source, script hash and trimmed V8 GLES3 AAR with 30 and 60 targets in ABBA order. The 180-sample submission-interval p95 ranges (after 30 warmup) were 35.779–36.080 ms for 30 and 18.871–19.220 ms for 60. Reuse, input-driven particle updates, background restoration and clear passed all four runs; cross-rate surface hashes matched in every state. This demonstrates an opt-in pacing control without a visual quality change, not higher fixed-load performance, thermal or power savings. Three exporters and Java deadline regressions passed; the app prepared its iOS preference and an unsigned commercial Harmony HAP. Physical iOS/Harmony timing remains open. [Evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-frame-rate-20261130.json).

### Accepted Apple execution for v6–v8

The protected [PR #651 Apple job](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) on the accepted head verified 5 composable reflection states (8,552 changed pixels), 9 scene-linear HDR post states (normal/additive HDR, grade, bloom, HUD isolation, target reuse, resize and recovery), 3 sampler states / 9 probes, and 3 combined Metal states carrying LIT1 REF1 MAT1 PST1 SMP1, two instance groups and an unchanged EGR6 HUD. The iOS 26.2 iPhone 16 simulator executed JavaScriptCore, Rust decoding, Metal pixels, release and reconstruction successfully. These are hosted native and simulator results, not physical iPhone performance or acceptance. Later v9–v12 contracts are separate.

## R6 native material program preparation

Android and Harmony GLES hosts that independently advertise `world3d.nativeProgramPrewarm` support `await prepareNativeWorldPrograms(host, declarations, {signal})` from `@egret/native-world3d`. Pass the same immutable shader declarations to the composable world encoder. No declarations prepares the eight native material/instance and shadow program lanes. The host admits a bounded Base64 catalog of up to 49,120 bytes through the existing cancellable named-action service and compiles it on the real current GLES owner, including while the game is opening. Only the already prepared, empty program owner may survive intervening loading UI frames; once a world is drawn, leaving the world retires the owner normally. Context loss invalidates it. The returned count describes resident world material/shadow programs, not every GPU pipeline, and preparation does not acknowledge or present a frame. Metal does not advertise arbitrary GLSL preparation. GLES preparation is asynchronous to script callers, not a promise of parallel GPU driver linking.

On Windows RTX 5090 Laptop/ANGLE, fresh-context cold/warm/warm/cold submits were 840.42/65.38/66.66/820.15 ms on the self-authored hook fixture. Preparation itself took 1,011.60 and 1,018.27 ms; all four rendered images matched, and the 22 prepared material/shadow programs did not increase at first draw. The first run exposed a loading-HUD retirement bug; it was corrected and the completed-world retirement retest returned program, geometry and instance counts to zero. The private original SnowTemple catalog (16,776 bytes, seven source declarations) compiled 38 programs in 2,715.90 ms without geometry; the source is not redistributed. These are scoped CPU call durations—preparing more variants increases total work, and no click-to-first-frame or whole-game improvement is claimed.

The isolated real Fold7 trimmed V8 GLES3 fixture reports 12 prepared programs and 234 ms for the asynchronous host request. Input, reuse, background recovery and clear passed, with change in 28,769 of 1,503,502 pixels and otherwise exact comparisons. The first two runs failed before rendering because trimmed V8 had no browser `btoa`; the portable encoder now works without it and a regression captures that behavior. Harmony's mailbox test includes preparation before layout, cancellation and retry; commercial SDK Release unsigned HAP built. Physical Harmony timing and iOS native pipeline readiness remain separately qualified. [Evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-program-prewarm-20261130.json).

## World-only native scene resolution

The independently negotiated GLES capability `world3d.composableSceneScale` is an opt-in for the existing composable scene-linear post profile. The game derives a bounded integer target from the measured native surface and requested pixels-per-DP ratio with `nativeWorldSceneScale(viewport, ratio)`. It passes the descriptor as `sceneScale` in the current World3D view and enables `composableSceneScale: true` in `createPortableWorld3D`. The ratio cannot exceed measured density. RSL1 preserves the actual physical HUD dimensions and rejects an inconsistent surface size; existing packets are unchanged when the option is not used.

World draw, depth, tiled lighting, bloom, SSAO and the custom post hook render in the explicit scene target. FXAA resolves there before sRGB-aware interpolation into the physical compositor. Shadow maps and mirrors retain their separate authored sizes. SharedFrame2D draws afterward at physical resolution, including scissors and effect targets. The budget charges the scene-local RGBA16F, depth, bloom, FXAA, AO and resolved sRGB targets alongside the full-resolution HUD. Scene resolution changes do not force geometry retransmission. Same-tick recovery uses the captured scale instead of querying a mutable viewport. A native profile without scene-linear post, or Metal, does not advertise this capability.

On the Windows RTX 5090 Laptop GPU, native GLES over ANGLE rendered an independently authored 144×96 output at 144×96 and 72×48 scene resolutions. A post shader's alternating pixel-grid red components changed from 59, 214, 59, 214 to 124, 124, 190, 190 after scene-local processing and interpolation. The one-pixel blue physical HUD edge remained exact. Repeated half-scale output and the three fresh-context recovery outputs matched their original pixel fingerprints. Disabling scale matched the original full-size output. Geometry upload remained zero on scale-only changes after the initial 640-byte batch; an inconsistent physical surface was rejected. The fixture also exercised scaled bloom, FXAA, SSAO and custom grading together, followed by returning to HUD-only and retiring the geometry. The two Android/Harmony GLES source targets cross-checked; Android SDK36 Java and the JNI compiled or syntax-checked. This is controlled native GLES pixel evidence, not physical phone, iOS Metal or performance qualification. No original game assets are used by this public fixture.

### Controlled native rendering of the original SnowTemple source

The original SnowTemple snapshot from PortedGamesEgret at `8b7db2a36a58499020aa93fe11bbedb29f96dffe` was assembled locally with 46 of its 50 source modules byte-identical and four mechanical host-seam adaptations. All 57 original asset files were retained without replacement; eight dialogue PCM aliases were derived from the original files. No alternate scene, simplified game or WebView renderer was used.

On a Windows RTX 5090 Laptop GPU, using Rust GLES3 over ANGLE D3D11 and native renderer revision `a915a22565608deae7dfc88168cd6a80d5cace71`, the genuine source game supplied loading, title, original opening cinematic, snow road, first fodder-yard combat (approached using the original joystick), and bag captures. At a controlled 1440×810 physical output the low, mid, and high profiles rendered 960×540, 1200×675, and 1440×810 scene targets respectively. All 24 sampled packets rendered, with 12 fresh-context recoveries matching the same captured-tick pixels exactly. The high title retained 54,127,252 bytes of geometry and drew 6,524,274 triangles in 91 actual World3D calls; first combat retained 32,935,180 bytes and drew 4,122,951 triangles in 61 calls. Every geometry transport packet stayed at or below 2 MiB; consecutive sampled steady frames in all profiles sent no geometry. The native renderer prepared 34/38/38 material programs for low/mid/high. Returning to HUD-only retired resident geometry.

The packet capture uses a controlled deterministic whole-run text raster, not actual native fonts. Original UI layout/art/rules, original image assets, GLSL source and GLB data are retained, but this run does not accept native text appearance, audio, accessibility, physical input, device backgrounding or complete game playthrough. Only source identities, numeric results and image fingerprints are published, not original assets or screenshots. Program preparation and CPU frame samples are single observations and not GPU timing, p95 or mobile performance acceptance; substantial first-title pipeline costs remain to be measured. No final game package or device installation is implied.

[Scoped Windows source-driven evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/native-exact-original-snowtemple-windows-20261130.json).

## Standalone Android window and key ownership

A standalone Android project can explicitly set `nativeWindowControls: true` and require `host.windowControls` and/or `input.keyboard`. The embedded layout refuses this option; the host must actually own its Activity window on API 30 or later. `await createAndroidNativeWindow(host)` (from `@egret/android-player-portable`) reads actual system-bar visibility. Its `toggleFullscreen`, `refresh`, `focus` and `reload` operations use the native cancellable host action; the caller can subscribe to confirmed visibility changes. A reopen request is only acceptance and is consumed by the VM before scheduling: the standalone Activity waits for the old player, GPU and pending saves to close before recreating. It does not alter system-wide phone settings. Opted-in surface owners forward bounded common physical-key samples to optional game `dispatchKey(type,sample)`; keys are released when focus or lifecycle is lost, and system navigation/volume are not consumed. Existing touch and fixed viewport defaults are unchanged.

Physical Fold7 (Android 17, trimmed V8) passed the native full/window transition, real layout revision, focus and Android-injected W down/up, then a persisted reopen counter 4→5. The content surface measured 2,292×1,001 pixels in window mode, 2,418×1,080 fullscreen, and restored exactly to the original dimensions. The new Activity had a fresh viewport and no held keys. Closing restored the prior foreground. The first short attempt proved fullscreen but the test artifact file name collided; the same APK passed the complete rerun. Independent review then found a reply/teardown race and key release during pending layout; the corrected new AAR and final APK repeated the physical route successfully. Visibility callbacks observe confirmed status/toggle/refresh, not arbitrary OS swipes until refresh. This is real UI/device behavior with injected key events, not human hardware keyboard, accessibility or iOS/Harmony window acceptance. [Evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-window-controls-20261130.json).

### Combined physical Android geometry, effects and recovery

On physical Galaxy Z Fold7 (Android 17, trimmed V8 GLES3 Release APK), the synthetic combined fixture from `1a8fb83e86930ad85393323cee248a0756d94a8e` used 54,230,172 bytes of actual geometry definitions in 29 geometry packets (54,231,016 bytes total; each ≤2 MiB), 15,100 opaque HDR-colored instances, ETC2 color/AO, native program prewarm, scene scale and HUD. The first frame contained 1,209,944 draw-packet bytes. The device prepared 12 programs (191 ms host request). All five states drew 7 World3D calls and 1,506,686 triangles; steady frames sent no new geometry or instance row uploads. Baseline to SSAO changed 2,290,023 of 2,294,292 surface pixels; SSAO to custom depth changed 2,280,686. Background recovery in a fresh context and restoring baseline matched all 2,294,292 surface pixels exactly. The short 180-sample CPU submit interval p95 ranged 9.092–10.027 ms; process PSS snapshots ranged 496,026–593,424 KiB (not GPU memory or sustained peak). The runtime kept the previous foreground and restored the test state. [Physical Android evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-combined-large-fold7-20261130.json). These are real combined synthetic-device measurements, not the original game, GPU presentation time, power or thermal qualification; injected Android taps are not human input, and no physical iOS/HarmonyOS conclusion follows.

### Original chapter completion and late reflection recovery

A separate high-detail controlled run used the original author-provided auto bot and seed 7 without mutating the game state. It reached the actual result UI at step 4,990 after the snow road, both fodder-yard parties, wet-stone reflection enter/exit, lesson choice, gate and boss rage; all five original model roles loaded. Forty sampled source packets were encoded without error, with maximum draw size 1,597,760 bytes and every geometry packet at most 2 MiB. This establishes original source/packet admission, not a full human/device playthrough.

On the same Windows native RTX GLES3 route, 13 selected late packets (wet-stone mirror enter/exit, second party, spear rain, gate, boss rage and result), including adjacent frames, were drawn successfully. Seven fresh-context recoveries were checked. Two were pixel-exact. Five had intentionally reused an older reflection texture in the preceding context; recovery rebuilt the reflection from the retained current logical frame rather than attempting to preserve stale GPU pixels. The first strict pixel comparison failed and is retained. Differences were 521, 553, 79, 139 and 7,201 of 1,166,400 pixels, with maximum channel differences 7, 6, 2, 3 and 36 respectively. HUD bytes, retained page descriptions, main draw records, camera and all non-reflection material/lighting/post lanes were unchanged. Four difference bounds fell within the rigid receiver's clipped projected bounds. The boss-rage difference extended beyond those bounds with bloom on; an isolated diagnostic setting only bloom intensity to zero in copies of the packets localized the difference inside the receiver. The production packets and original source were not altered. A subsequent actual native draw used the refreshed reflection identity from recovered frame 697 in frame 698, with zero geometry and page transfers. Thus context-loss reflection recovery preserves current logical scene state and correct reuse cadence, not exact samples of an intentionally stale mirror texture.

The same deterministic raster, original-source/private-asset and hardware-performance caveats apply. This is selected real native GPU evidence and source-driven gameplay admission, not complete physical-device game certification.

[Original source late-rendering evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/native-exact-original-late-snowtemple-windows-20261130.json).

### Native surface and UI parity

The independently negotiated native surface lanes now reach E3DB v16: v15 UV transform and v16 world-space billboards. The bounded shared encoder and decoder reject unsupported stream, sampler, and billboard combinations instead of dropping authored material information. [Native UV and billboard contract](rsdk-native-uv-billboard-contract.md).

The independent project packet profiles now include exact affine rectangle clipping (v7, `ui.affineClip`) and two-color materials plus Screen blend (v8, `ui.spineTintScreen`). Both follow the public captured display tree; EGR8 with a nonempty clip table requires both capability probes. Native GLES3 and Metal retain older packet formats and painter order, with no additional page owner. [Affine clipping](rsdk-native-affine-clip.md) · [Two-color and Screen](rsdk-native-spine-tint.md). These are scoped renderer capabilities, not complete commercial Spine, arbitrary path, static layer, or physical iOS/HarmonyOS acceptance.

### Native linear fog and shared cube background

The independently negotiated environment lanes preserve the original browser distance curve and a single IBL/background cube owner (v17/v18). Actual Windows GLES3 analytical transparency, mirror reuse, HDR and recovery are recorded separately from complete game or mobile qualification. [Native environment contract](rsdk-native-fog-sky.md).

### Thin Standard transmission and authored shader contracts

The v20 bounded thin dielectric lane shares the WAT opaque-and-sky main snapshot and owns a separate reflected copy only when required. Physical Fold7 fog/sky/water and thin transmission, Windows native GPU and the original Rally high-quality Windows browser route are separately scoped. See [water](rsdk-native-composable-water.md), [thin transmission and representative results](rsdk-native-thin-transmission.md), and [authored Metal hooks](rsdk-native-metal-hooks.md). The Metal path requires explicit HDR/post for visible main water or thin-glass rows, while the independent reflected thin lane can use its direct mirror target. This is an explicit authoring constraint, not a silent quality downgrade. GLSL-only game hooks require equivalent authored MSL before Metal admission.

## R6 controlled quality and performance

The [native controlled baseline](rsdk-native-performance-baseline.md) records same-source physical Fold7 observations, separate host timing domains, the retained invalid-quality counterexample, and explicit unavailable presented/GPU/energy metrics. It does not qualify the entire original game or all platforms.
