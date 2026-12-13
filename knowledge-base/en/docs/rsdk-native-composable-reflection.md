# Composable native planar reflection

[简体中文](../../Cns/docs/rsdk-native-composable-reflection.md)

E3DB revision 6 adds independently negotiated, bounded planar reflection. It combines the main World3D pass, a second camera, resident geometry, skin palettes, instance rows, Standard lighting, mapped material inputs and the transparent HUD without widening any earlier packet profile. Existing E3D8 reflection behavior and earlier E3DB packets remain unchanged. Version negotiation checks the actual renderer through `worldComposableVersion()`; a version 5 renderer cannot admit this path.

## Use

A shared game declares `world3d.composable` and `world3d.composableReflection`. Declare `world3d.composableLighting`, `world3d.composableShadows` or `world3d.composablePbrMaps` separately when those independent features are used. For example, one scene with a mapped Standard receiver and shadows can use:

```js
const mirror = new PlanarReflection3D({ width: 640, height: 360 });
mirror.toneMapping = 'none';
mirror.interval = 4;
mirror.layerMask = ~2;
ground.material.reflectionMap = mirror.texture;
ground.material.reflectionStrength = 0.36;
ground.material.reflectionDistortion = 0.008;
const world = createPortableWorld3D(() => ({
  scene, camera,
  shadows: { mapSize: 1024 },
  reflection: { mirror, plane: [0, 1, 0, -0.05], hidden: [ground] }
}), {
  composableWorld3D: true,
  composableReflection: true,
  composableLighting: true,
  composableShadows: true,
  composablePbrMaps: true,
  residentGeometry: true,
  streamGeometry: true
});
```

With [automatic quality](rsdk-native-full-runtime.md), a single known receiver with projected bounds below a quarter of the view may refresh every 1, 2 or 4 calls from high to low. The same [bounded observation](world3d-app.md) as in the browser limits reuse to simple stable content with at most 64 observed nodes. Movement, a view or projection change, a change of interval or `mirror.invalidate()` requires a fresh capture. The sample's explicit interval of 4 overrides the automatic cadence, including during camera motion. Assigning 1 requests a fresh draw every time.

The reflector owns one RGBA8 sRGB color target and one depth plane, each at most 2048 by 2048 pixels. The receiver is a whole, ordinary opaque Standard draw and is hidden from its reflected camera. Assign zero strength (and optionally omit the descriptor) to retire the target; a subsequent active frame refreshes it immediately. To force refresh while still active (for example a cut), change the optional unsigned `reflection.refreshToken` supplied by the adapter. Acknowledgment alone authorizes reuse; another target, generation, configuration or failed write never does.

The REF1 descriptor references an ordered union of main and mirror draws, with an independent opaque-first transparent suffix in the mirror pass. A visible instance/skinned draw may share its record; mirror-only draws reuse the same geometry and palette ownership without entering the main pass or main shadow caster set. Automatic groups are camera-specific, not incorrectly shared by geometry identity. The mirror borrows the existing admitted directional shadow map when configured. Only a valid acknowledged target generation can skip the mirror pass; full recovery reconstructs REF1 from the captured tick, including all companion material rows and geometry batches. The 64 MiB attachment admission charges both mirror planes, main color/depth, any shadow tile and available HUD effect targets; unchanged 2 MiB packet and residency limits apply.

In the typed `WFX1` envelope, canonical order is `LIT1` (optional), `REF1` (optional), `MAT1` (optional); at least REF1 or MAT1 must be present. A plain LIT1 frame without these blocks retains its established wire form. Unsupported shader catalogs, multiple targets, self-sampling receivers, camera-dependent `Lod3D` groups, unbounded lights and arbitrary custom effects refuse rather than silently simplify the scene. The first-party high setting in SnowTemple (`640×360`, interval four, layer mask, wet-stone hidden receiver) informs the API shape, but its game-specific custom vertex/normal/fragment hooks, high tiled light count and SSAO are not qualified by this packet.

## Scoped verification — November 30, 2026

```sh
node --test runtime-sdk/project/world3d-reflection.test.mjs runtime-sdk/project/shared-game.test.mjs
cargo test --offline --locked --manifest-path runtime-sdk/native/Cargo.toml
```

Actual Windows RTX 5090 Laptop, ANGLE D3D11 GLES3: five shared fixture states with a resident two-instance mesh, sRGB emissive page, and transparent additive mirror draw. Enabling reflection changed 8,552 pixels, maximal channel change 83. Reuse, clear, reentry and full same-tick recovery were byte-exact; a deliberately stale reuse key returned status 4 before any draw or GL error. A refreshed frame recorded 5 world draws and 54 triangles (2 instance draws); a reused frame recorded 3 and 28 (1 instance draw). Initial geometry batch 2,428 bytes and instance upload 128 bytes; steady-state geometry and instance upload zero. Resident geometry 2,368 bytes; retiring the world released geometry and instances. These are actual rendering and ownership observations, not sustained performance, power or mobile qualification.

The Android JVM transport checks REF1 framing and preserves color/data page visitation; native Rust also validated shared decode and target budgets. Android and OpenHarmony ARM64 Rust cross-target compilation passed. The shared Metal fixture uses the same five packets; Apple physical-device and subsequent platform execution require separate results. No broader game-wide or original high-quality SnowTemple parity is asserted.

Protected [Apple CI #651](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) executed the five Metal reflection states with 8,552 changed pixels and passed the resident composition, reuse, retirement and recovery checks. Physical iPhone and later combined scenes remain separate.

### Recovery semantics when an intentionally older mirror was reused

A same-tick full recovery freezes current main draw, camera, palette, sampler, reflection policy and other logical state. If the accepted frame sampled the previous scheduled mirror texture, losing the graphics context also loses those intentionally older pixels. Recovery refreshes the current captured logical mirror, establishes a new acknowledged reflection identity and resumes the existing interval; it cannot promise a stale-texture pixel fingerprint. The controlled original SnowTemple late route preserved the first strict comparison failure and isolated changed reflection-receiver pixels (or their bloom contribution). The following actual native draw reused the new identity without page/geometry retransmission. [Scoped evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/native-exact-original-late-snowtemple-windows-20261130.json).
