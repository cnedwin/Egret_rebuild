# Native World3D linear fog and shared sky cube

[简体中文](../../Cns/docs/rsdk-native-fog-sky.md)

This bounded composable E3DB extension preserves the original authoring distance curve and visible cube background. The game explicitly declares `world3d.composableLinearFog` (v17, requires composableLighting) and/or `world3d.composableSkyCube` (v18, requires composableIbl). The two capabilities are independent. For an adapter created through `createPortableWorld3D`, enable the corresponding `composableLinearFog: true` or `composableSkyCube: true` option together with the dependency. Android, Harmony and iOS source profiles negotiate the actual renderer version.

## Contract and ownership

- FOG2 is canonical WFX1 order 17, 20 bytes: magic, length, finite f32 near and far with `0 <= near < far`, reserved zero. LIT1 keeps the existing finite linear RGB, per-draw fog participation and zero density. The native shader computes `1 - smoothstep(near, far, length(eye - worldPosition))` and uses the actual main or reflected eye. Legacy exponential LIT1 is unchanged; it cannot coexist with a FOG2 distance lane.
- SKY1 is canonical order 18, 16 bytes: magic, length, finite f32 background intensity in [0,16], reserved zero. This first profile admits the same live `CubeTexture3D` identity for both `scene.background` and `scene.environment`. Existing IBL1 owns the six bounded RGBA faces, role views, derived cube and sampling configuration; SKY1 does not allocate a second cube. Background-only or separately supplied cube configurations are deliberately rejected.
- Rust derives main/reflection inverse view-projection matrices from the captured frame (not second independent camera parameters). Singular/nonfinite inverses refuse admission. The GLES sky uses the same oversized triangle ray as browser World3D. Opaque draws precede the depth-tested, no-depth-write far-plane sky; transparents follow. The mirror draws sky only on refresh. Direct output uses the existing ACES policy; HDR uses the existing linear scene and one final post resolve. Explicit none-tone reflection retains its assigned linear output. The later transmission capture must include opaque geometry and sky.
- An older binary, invalid auxiliary data, unknown or reordered lanes, missing cube pages, or missing declaration refuses work; normal 2D and preceding E3DB profiles remain unchanged. Recovery republishes the immutable frame descriptor and existing page identity, refreshing the mirror on the recovered logical tick. No stale cube, per-draw policy or FFI descriptor survives a rejected frame or reset.

Example:

    const world = createPortableWorld3D(currentView, {
      composableWorld3D: true, residentGeometry: true, streamGeometry: true,
      composableLighting: true, composableLinearFog: true,
      composableIbl: true, composableSkyCube: true,
    });
    scene.fog = { kind: 'linear', near: 220, far: 1320, color: [0.477, 0.624, 0.68] };
    scene.background = scene.environment = liveCube;

## Scoped validation

First-party procedural planes and six 4×4 RGBA faces exercise exact near/far smoothstep, material opt-out, the authored Rally 220/1320 distances, sky intensity, transparent ordering, legacy exponential fog, a vertical mirror with independent +Z and −Z face colors, mirror reuse, HDR exposure, and release. On physical Windows RTX 5090 Laptop (ANGLE D3D11 GLES3), all eight states / 32 analytical RGB probes pass (maximum channel error 1); eight separately created contexts reproduce the same captured-tick pixels exactly. Actual draw totals are 4,4,5,3,3,2,2,0; the reflected sky submits no work on mirror reuse. No repeated geometry packet is sent after the first 296-byte geometry definition. Missing face admission returns status 2 and final page/cube plus world geometry retirement leaves no owned payload. An earlier fixture attempted to acknowledge a recovery it had not rendered, resulting in correct stale reflection refusal (status 4); the final corpus uses separate sequential and recovery encoder lineages. The source and pixels are unchanged by that correction.

See the [Windows receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-fog-sky-gles-20261130.json). The Metal implementation uses the same decoded eye and inverse matrices, the existing cube binding, and a depth-tested far-plane program. Its Apple simulator gate consumes the same ordered fixture and separately restored frames. This is native GPU functional evidence, not full Rally high-quality device, frame time, temperature or physical iOS/Harmony qualification. The original Rally high profile also requires built-in Water3D transmission and inherited mirror output; those are independent of these two environment lanes.

Reproduce the source corpus from a built engine using:

    node --test runtime-sdk/project/world3d-fog-sky.test.mjs runtime-sdk/project/shared-game.test.mjs
    node --input-type=module -e "import {writeWorldFogSkyFixtures} from './runtime-sdk/project/world3d-fog-sky-fixtures.mjs';writeWorldFogSkyFixtures(process.argv[1])" EXISTING_DIRECTORY

The same host-neutral scene is in `runtime-sdk/project/world3d-fog-sky-probe.mjs`. Rust packet/ABI and Android JVM replay regressions validate the actual decoder, resource dependency, rejection/reset, and nested profile admission.

Physical Fold7 qualification reuses this scene in the combined water route, including six-page cube retirement, actual mirror and HDR color, and exact context recovery. See the [combined physical scope](rsdk-native-composable-water.md).

The Metal fixture writer keeps the fog/sky, authored Metal hooks, water and thin transmission corpora in separate directories. An integration audit found three distinct same-name payloads (`mirror-reuse.bin`, `mirror-reuse.recover.bin` and `mirror-reuse.recover.batch0`) shared between the older reflection and fog/sky generators. The regression generates both sets and verifies that the original bytes survive and the independent fog/sky files differ. This changes no rendering or pixel acceptance criterion.
