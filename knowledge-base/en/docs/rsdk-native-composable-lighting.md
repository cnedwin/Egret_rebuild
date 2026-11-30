# Composable native lighting, R2 first slice

[简体中文](../../Cns/docs/rsdk-native-composable-lighting.md)

The high-frequency light and material combinations build on [R1](rsdk-native-full-runtime.md). E3DB keeps its resident geometry, instance, palette, material and HUD lanes. Version 2 adds an independent opt-in to the existing bounded LIT1 section:

```js
createPortableWorld3D(view, {
  composableWorld3D: true,
  composableLighting: true,
  residentGeometry: true,
  streamGeometry: true
});
```

A shared game declares both `world3d.composable` and `world3d.composableLighting`. The latter requires the negotiated composable native version 2; no platform-name guess or silent downgrade admits it on a version 1 host. This lane adds second directional fill, up to eight point lights and per-material exponential fog. The shader uses the same Standard GGX/Schlick and range attenuation equations on the paired native GLES3 and Metal paths. Unlit material can still opt into fog. Existing shader, material, texture and geometry limits remain.

The existing E3DB byte layout, 132-byte draw records, byte-limited geometry batches and immutable same-tick recovery remain. Only existing LIT1 bytes (between draw table and HUD) are added; nonzero shadow size, shadow-only policies, reflections and arbitrary FX refuse. The independently negotiated Android-specific existing advanced profile is unaffected. This slice does not claim complete R2: alpha-cutout shadow rendering, one/cascaded/point shadows, additional PBR maps/samplers and texture pipeline remain work.

The native frame decoder returns a bounded copied C lighting descriptor valid for the current decode only. Metal builds an aligned GPU light block, resets it every frame, and selects the fog flag per material. Android page visitation also validates the admitted LIT1 layout before copying texture pages. The geometry and instance update lifecycle is unchanged.

```sh
node --test runtime-sdk/project/world3d-composable.test.mjs runtime-sdk/project/shared-game.test.mjs
node runtime-sdk/examples/mixed-fps/prepare.mjs <pinned-FPS-directory> <new-project> --lighting
```

The original-model FPS fixture adds a light/fog switch to the R1 material scene. Verification records remain distinct from source admission, compile and device availability. No native performance advantage is inferred from these short functional checks.

### Scoped results — November 30, 2026

[Device record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-lighting-20261130.json). Actual Windows RTX 5090 ANGLE GLES3: eight independent analytical probes at four states differ by at most one channel value. The instanced lit panel follows point/fill and exponential fog, the unfogged Unlit panel is unchanged, clearing lights restores all pixels and recovering the fog frame is exact. 640 bytes initial geometry batches and 64 bytes initial instance upload; zero later for light-only updates. Resident geometry is 592 bytes.

The original-model FPS fixtures retain six world draws and 189,652 triangles. Fold7 Android 17 trimmed V8 Release APK: the lighting switch changes 147,797 of 1,616,240 compared pixels, with no repeated geometry or instance row upload; automatic vs explicit grouping, foreground restoration and clearing light are pixel-exact. Short submission interval p95 8.872–9.671 ms (180 samples after warmup). Windows hardware WebGL2 and WebGPU clear-to-baseline images are exact; an initial WebGL2 timeout resulted from actual page backgrounding, so only that backend was retried successfully. No sustained comparative performance or physical Apple/Harmony result is implied.

Commercial DevEco ARM64 Release HAP also builds (9,377,494 bytes, unsigned). The isolated QA signing boundary remains.

## R2 next slice: composable directional shadow

Version 3 adds independent composableShadows: true in addition to composableWorld3D and composableLighting; declare world3d.composableShadows in the shared game. Version 1/2 hosts reject shadow content. Existing LIT1 carries one directional depth target (64–2048 power-of-two, radius at most half the tile). The native pass shares actual mesh, instance and palette bindings and color-map/vertex-alpha cutout; invisible cutout texels cannot cast depth. Shadow-only draws participate in ownership but not the main color pass. The existing 64 MiB attachment budget charges the shadow depth plane and HUD targets; ordinary transparency receives light but cannot cast. No cascades or point/spot shadow maps are admitted.

Reproduce with node runtime-sdk/examples/mixed-fps/prepare.mjs <pinned-FPS-directory> <new-project> --shadow.

[Device record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-shadow-20261130.json). Actual Windows RTX 5090 GLES3 five-state cutout fixture: invisible caster equals no caster exactly; visible cast darkens 334 receiver pixels (at least 10 RGB levels), full recovery and clear are exact. Initial 640 geometry bytes and 64 instance bytes; later material/shadow changes do not retransmit either. Fold7 actual FPS Release APK: 35,855 compared pixels changed, recovery and clear exact; world draw calls 7→10 including shadows, triangles 189,654→379,300. Short submitted interval p95 8.781 ms without shadow and 9.644 ms with it, not a matched performance acceptance. Windows WebGL2/WebGPU both pass the shadow switch and exact clear; commercial ARM64 HAP built unsigned (9,382,136 bytes). Physical Apple/Harmony remain unqualified; no full R2 or native superiority claim.

Final [Apple v3 CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46386224881/job/141737124476) at 84874023 passed five composable shadow states and 334 darker receiver pixels on the Apple Paravirtual device; the baseline check also passed 22 frames and 4,196 analytical probes. The iOS 26.2 iPhone 16 simulator job verified JSC, Rust, Metal pixels, release and reconstruction. [#649](https://github.com/cnedwin/Egret_rebuild/pull/649) merged into main at 87be9b95. These are hosted Metal and simulator results for that v3 head, not physical iPhone or cumulative v4–v5 acceptance.

R2 v2 final [Apple CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46382434271/job/141724478149) passed all four composable lighting states on Apple Paravirtual Metal and the iOS simulator job. [#648](https://github.com/cnedwin/Egret_rebuild/pull/648) merged; physical iPhone remains unqualified.

## Composable material maps (revision 4)

Enable `composablePbrMaps: true` with the E3DB resident streaming profile and declare `world3d.composablePbrMaps`. Version 4 accepts a bounded MAT1 draw table in WFX1 (independent of the LIT1 direct-light and shadow feature flags). Emissive maps use the color page's sRGB view; occlusion maps use its linear data view. Occlusion strength in [0,1] attenuates ambient/hemisphere diffuse only; it does not darken direct illumination or emission. Missing or wrongly typed pages refuse before submission; resource replacement and same-tick recovery retain existing residency rules. Unlit, unsupported sampling, custom shaders and arbitrary browser APIs are not widened. Legacy E3D8 rejects this new block.

```sh
node --test runtime-sdk/project/world3d-composable-pbr-maps.test.mjs
node runtime-sdk/examples/mixed-fps/prepare.mjs <pinned-FPS-directory> <new-project> --maps
```

[Scoped November 30 results](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-maps-20261130.json): RTX 5090 ANGLE GLES3 six states / eight analytical pixel probes are exact; replacement changes 1,470 pixels, clearing and direct-only occlusion comparison are exact, geometry/rows remain resident and recovery is exact. Fold7 trimmed-V8 native GLES3 changes 44,192 pixels with stable draw/triangle and geometry submission counts; background recovery and clear are pixel-exact. Its short submission interval p95 is 9.104 ms off and 9.636 ms on, not a throughput claim. WebGL2 browser reference required the documented `material.touch()` when toggling maps, then passed; WebGPU passed before that fixture correction, and later screenshot capture timed out twice. These are retained as separate captures; neither a full corrected WebGPU run nor cross-backend pixel equality is claimed. Commercial unsigned HAP built; Apple Metal execution is pending CI and physical Apple/Harmony qualification remains open.

Final [#650 Apple job](https://github.com/cnedwin/Egret_rebuild/actions/runs/46392485109/job/141758127143) at 2bad20ce on Apple Paravirtual Metal passed all 22 baseline frames / 4,196 probes and six PBR map states (sRGB emission, AO/direct-light distinction, typed usage refusal, replacement and recovery). The iOS simulator gate also passed; physical iPhone qualification is still open. The main merge is 6688b4c9003a245b8e3fecefd4c66709ff1dd1ea.
