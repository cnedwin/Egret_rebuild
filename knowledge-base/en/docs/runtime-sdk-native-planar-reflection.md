# Android native World3D planar reflection (v10)

[简体中文](../../Cns/docs/runtime-sdk-native-planar-reflection.md)

Android's opt-in v10 planar reflection profile reuses the existing World3D renderer, mirror camera, resident geometry and transparent 2D HUD. It supports a single horizontal or tilted planar mirror target serving one or more opaque Standard-material receivers, with a bounded target-owned mirror image. It is not the full `Water3D` wave/refraction/depth/foam pipeline and does not enable those unsupported features implicitly.

## Use the existing mirror camera

```js
const mirror = new PlanarReflection3D({ width: 640, height: 360 });
mirror.toneMapping = 'none';
mirror.interval = 3;
mirror.layerMask = ~2;
mirror.shadows = true;
material.reflectionMap = mirror.texture;
material.reflectionStrength = 0.5;
material.reflectionDistortion = 0.008;
let refreshToken = 0;

const world3D = createPortableWorld3D(() => ({
  scene, camera, shadows: {mapSize: 512},
  reflection: {mirror, plane: [0, 1, 0, 0], hidden: [mirrorMesh], refreshToken}
}), {
  advancedWorld3D: true, residentGeometry: true, streamGeometry: true,
  planarReflection: true
});
```

`plane` must be a finite unit-normal world-plane vector `[nx, ny, nz, d]`. `mirror.toneMapping` must explicitly be `'none'`. `hidden` names subtrees belonging to this scene and must hide every visible receiver from its own reflection; the mirror layer mask cuts additional objects from the color pass. The first profile permits opaque Standard mirror draws and opaque Standard receivers of this one target; no arbitrary render target map or feedback loop is accepted. Transparent mirror draws, camera-dependent LOD selection and hidden-light changes are refused rather than silently drawing a different scene. The v9 custom fragment option remains separately explicit, if present.

The target must be a live `PlanarReflection3D.target`: RGBA8 sRGB color with depth, no readable depth texture; 1–2,048 pixels per edge; its exact texture view uses linear clamp filtering, no mipmaps, flips, transformations or anisotropy. It is native storage, not a CPU image page. Reflection strength is finite 0–1 and distortion 0–0.25. To turn the effect off outside the relevant region, set the receiver's reflection strength to zero and omit `reflection` for that view. Re-entering the region refreshes the target. Dispose the reflector with its owner.

## Lifetime, update interval and recovery

Only a native-acknowledged preceding frame in the same device epoch can authorize reuse. `interval=3` updates once and then reuses the same content for two acknowledged frames. The planner compares the target identity/version/size, scene, plane, hidden list, effective layers, clip bias, shadow configuration and interval. Application-controlled `refreshToken` is a u32 revision; increment it on a camera cut or explicit mirror invalidation to discard reusable content even if those other settings have not changed. Camera motion by itself does not defeat the interval.

The reflected view is built through the existing `PlanarReflection3D.update`, `createPass`, and `RenderList3D`; the packet references shared main draws or appends mirror-only draws, preserving the main draw count and geometry/pose ownership. The initial shadow option samples the already planned main directional shadow map when available and never introduces mirror-only casters into the main shadow pass. A reflection refresh renders before the main view into the target-owned color/depth attachments; the main receiver samples that target, never its own currently bound attachment. An acknowledged reuse skips the mirror draw. Removing or resizing the mirror retires its native target. A rejected incremental frame reconstructs the same original tick with an explicit refresh, including the full geometry/source checkpoint where relevant; losing the EGL generation also forces a fresh target and image.

The existing 64 MiB steady-state physical working-attachment admission budget now charges reflection color and depth (8 bytes per mirror pixel) before admitting temporary 2D targets, alongside the main color/depth and directional shadow tile. Replacement retires the old identity before allocating the new one. The existing 2 MiB individual wire packet, 16 MiB resident geometry and 65,532-byte effect auxiliary limits remain in force.

`E3D8` retains the streamed geometry layout; `WFX1` adds the typed `REF1` block alongside optional `LIT1`, `S3D1` and `C3D1`. REF1 includes target identity/size/content frame, update/shadow flags, main draw count, reflected camera matrix and eye, ordered mirror indices and bounded receiver parameters. The native decoder verifies the exact block before drawing. Android negotiates portable World3D version 10; older Android and the currently unnegotiated iOS/HarmonyOS adapters refuse the opt-in rather than pretending to render it.

## Verification boundary

Use an original procedural scene with a fixed camera, a brightly colored actor and a horizontal receiver. With a long interval, change only the actor color and verify the main image changes while the mirror image remains unchanged; then increment `refreshToken` and verify the mirror changes. Record actual update/reuse counts, geometry transfer, prior content IDs, target resize/re-entry and EGL recovery separately. A retained frame, matching packet, build result or CPU draw count alone does not establish physical-device pixels, frame timing or resource-memory behavior. Hardware acceptance and full Water3D remain separate scopes.

## Fold7 physical result (30 November 2026)

The corrected procedural fixture used a locally signed arm64 Release APK from source `978156e3`, trimmed V8 15.8.62.52 and GLES3 on one Galaxy Z Fold7 (Android 17). The actual game surface was 1,780 × 1,001 pixels, with a 960 × 540 logical stage. The 640 × 360 mirror used an update interval of 100,000 acknowledged frames for an unambiguous short reuse test. Two touches were injected through the device's normal input path. The sample positions were the main actor (404,229), reflected actor (412,375) and fixed HUD (55,30), in logical coordinates.

| Observed step | REF1 epoch / frame / content | Main RGB | Mirror RGB | HUD RGB | Cumulative geometry bytes |
| --- | --- | --- | --- | --- | ---: |
| First mirror draw | 0 / 0 / 0, update | 232,15,9 | 255,29,22 | 255,211,42 | 3,600 |
| Actor turns green, cached mirror | 0 / 678 / 0, reuse | 12,232,24 | 255,29,22 | 255,211,42 | 3,600 |
| Explicit refresh | 0 / 938 / 938, update | 12,232,24 | 25,255,36 | 255,211,42 | 3,600 |
| EGL recovery | 2 / 1198 / 1198, reset/update | 12,232,24 | 25,255,36 | 255,211,42 | 7,200 |

The initial and recovery epochs each transferred one 3,600-byte geometry batch. Changing only emission or refreshing the reflection added no geometry batch. Representative following steady-frame records reused the latest content with zero batches. Backgrounding held the settled frame count at 1,198; resuming recreated the native context (count 1 → 2) and republished the mirror and geometry. The pre-background refreshed and restored game surfaces matched **all 1,781,780 RGB pixels**, with zero changed pixels and maximum channel delta zero. The independent readback also matched both APKs, AARs, bundle/fixture hashes and all recorded screenshot identities. These are representative REF1 records, not an exhaustive GPU pass counter. Focused Node 39/39 and native Rust 66/66 tests passed.

The first physical attempt is retained as a failure: its `createBoxGeometry3D(8, .06, 8)` positional call created a default unit cube rather than the intended receiver. Before correction the phone read the clear color (43,56,72) at the reflection sample. A paired actual browser WebGL2 diagnostic (Chrome for Testing 157, headless with ANGLE SwiftShader requested) reproduced the identical missing-reflection sample and zero lower red pixels. Only the two private fixture box calls were corrected to named dimensions; the paired browser then showed (255,29,22) at the mirror sample, 10,980 red pixels in its lower region and no GL error. The corrected phone APK on the later reviewed boundary commit then passed the three-stage and EGL route above. This preserves the original failed measurement instead of attributing a fixture error to the native renderer.

[De-identified device and artifact receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-native-planar-reflection-20261130.json).

This fixture disables shadows, contains one receiver and one reflected actor, and does not physically exercise mirror-only geometry, target resize/re-entry or the final game close. Those paths retain source and unit coverage only. No GPU timestamps, physical attachment/VRAM measurements, full per-frame pass counts or sustained performance results are asserted. The 64 MiB figure is a bounded steady-state attachment admission contract. The APK is a local QA-signed release build, not an app-store release; this is not full Water3D or iOS/HarmonyOS acceptance.
