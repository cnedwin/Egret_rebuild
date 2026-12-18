# Native World3D instancing (E3D9)

English | [简体中文](../../Cns/docs/rsdk-native-instancing.md)

[Issue #641](https://github.com/cnedwin/Egret_rebuild/issues/641) adds a bounded explicitly authored instancing profile to the post-7.0.4 Runtime SDK source. The renderer now submits native instanced indexed draws rather than flattening each copy into an independent draw. This is not a claim of automatic instancing, complete browser material parity, or support in already released RSDK 1.0.1 archives.

The separately negotiated [E3DA mixed-material profile](rsdk-native-mixed-materials.md) extends common simple-light scenes with ordinary transparent rigid Standard draws alongside opaque instances. E3D9 itself remains opaque, with unchanged wire and admission rules.

## Use the explicit profile

Continue using the engine's public `InstancedMesh3D`: reuse one geometry/material per mesh, set `count` to the active prefix, and update transforms and colors through the mesh API. Use the existing resource Scope for the shared model and the [shared game entry](rsdk-shared-game-entry.md) to own the scene, camera and teardown.

```js
import { InstancedMesh3D } from '@egret/engine/world3d';
import { openSharedGame } from '@egret/native-game';
import { createPortableWorld3D } from '@egret/native-world3d';

// In the shared definition's create() hook, using its scene and model:
const instances = new InstancedMesh3D(geometry, material, 32, 4);
instances.count = 16;
instances.setTransformAt(0, [0, 0, 0]);
instances.setColorAt(0, 1, 0.7, 0.4, 1);
scene.addChild(instances);

// Native presentation of the same definition:
export const openGame = host => openSharedGame(game, host, {
  world3D: {
    kind: 'native',
    compose: view => createPortableWorld3D(view, {
      instancing: true, residentGeometry: true, streamGeometry: true
    })
  }
});
```

The snippets illustrate the mesh creation inside a definition and the separate native adapter. Include `world3d` and `world3d.instancing` in its declared shared requirements, plus the actual assets/UI/input services the game uses. In `project.json`, declare the same capabilities and add the native transport requirements:

```json
{
  "nativeCapabilities": {
    "required": ["assets", "ui", "input.touch", "world3d",
      "world3d.instancing", "world3d.residentGeometry", "world3d.streamGeometry"]
  }
}
```

The browser presents that same definition through an explicit browser adapter using the existing engine renderer. Only opt-in native adapters encode E3D9. Admission checks the installed renderer's independent instancing version (at least 1), not an Android effect-version number; the Android and iOS hosts expose a separate native probe, and HarmonyOS supplies its native JSVM probe. An older host or incomplete profile refuses instead of pretending that it can render these groups.

| Scope | Current boundary |
| --- | --- |
| Meshes | Explicit, indexed, opaque standard-material instance groups with reusable geometry and optional normalized RGB/RGBA instance colors. Alpha must equal one. The complete index range is drawn; automatic grouping, skinned/particle instanced meshes, transparent/custom-fragment/planar-reflection combinations are outside this profile. Ordinary non-instanced skinning still requires its existing opt-in. |
| Lighting/HUD | Baseline uses simple opaque World3D and transparent EGR2 HUD on all three source targets. Shared GLES can opt in to the existing advanced lighting/directional shadow profile; shadow passes use real instanced draws. Metal remains within its existing simple 3D lighting/HUD profile, not the GLES extended-effects profile. |
| Visibility | Reuses RenderList3D group frustum, layer and count semantics and preserves draw ordering. No per-instance fine culling is asserted. The encoder reads `count` as the browser renderers do: a value above the capacity draws the capacity, a fraction its whole part, and a negative value or `NaN` nothing, and an `instanceColors` array shorter than `count` rows draws only the rows it holds. An active count of zero yields no instance or shadow draw. |
| Bounds | At most 64 visible instance groups, 4,096 active rows per authored group, 8,192 rows across admitted groups, and the existing 64-geometry/16 MiB resident geometry budget. Each frame or geometry batch remains bounded by 2 MiB, including the complete recovery frame. |

## Transport and ownership

E3D9 has its own magic and keeps E3D1–E3D8 unchanged. The existing streamed header and E3G1 geometry batches stay in place. A bounded instance section after the stream prefix contains group/geometry identity, active count, optional color-lane flag and separate matrix/color row ranges. Each draw extends the existing streamed draw record by its instance-group ID (zero for a rigid draw). Matrix rows are 16 floats; RGB colors expand to RGBA with opaque alpha. The decoder validates references, finite values, ranges and predecessor state before drawing.

An acknowledged predecessor in the same surface generation permits changed-range transmission. Camera-only frames transmit no geometry or instance-row bytes for unchanged groups; growth sends a newly active suffix, shrinking discards the suffix, and a group that leaves the admitted visible set loses its instance-stream ownership. A newly visible/replaced group or reset sends the full active rows. A failed predecessor is recovered from the captured full checkpoint of that same tick, not from a second gameplay update or a later mutation of the live mesh.

GLES3 calls `glDrawElementsInstanced`; Metal calls indexed primitives with an instance count. Both stage changed streams without mutating the last accepted GPU buffers in place. A successfully submitted candidate replaces the confirmed state. **The native decoder currently clones the complete active CPU row snapshot when resolving a delta, even if no row is sent or uploaded.** GPU copy bytes used to preserve untouched rows are counted separately from changed-row uploads. Neither zero bridge bytes nor zero GPU upload bytes implies zero CPU work, zero GPU time or zero memory overhead. The bounded resident-byte counter is not a physical VRAM measurement. Existing Android streamed-frame recording remains excluded.

## Reproduce the real model comparison

The [instanced Rally preparer](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/instanced-rally/prepare.mjs) reads the byte-pinned [Rally source](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/rally/source.json), retains its original static-model description and placement functions, converts a textured `panda-kart.glb` into the portable model, and keeps the source and artwork notices. It produces a comparison scene, not an entire port of Rally.

```sh
node runtime-sdk/examples/instanced-rally/prepare.mjs <pinned-Rally-directory> <new-project>
node runtime-sdk/examples/shared-game/prepare-browser.mjs --project <new-project> --esbuild <module> --out <browser-project>
# Full source checkout: cross-host regression.
node --test runtime-sdk/project/world3d-instancing.test.mjs
```

Export the prepared project using the [Android player](android-project-player.md), [iOS](native-portable-project.md) or [HarmonyOS](runtime-sdk-harmonyos.md) instructions; use matching current-source renderer and JavaScript packages, not an older AAR. In the 960 × 540 logical stage, the four bottom buttons switch instance/individual draws, 32/16 models, the camera angle and one instance's transform. Models, material, visibility and scale remain the same when comparing the two draw modes.

## Measured verification

See the [verification record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-instancing-20261130.json) for exact identities, capture digests and results and device limits.

- **Windows hardware EGL/GLES3:** ANGLE D3D11 on NVIDIA RTX 5090 Laptop, 160 × 120 procedural fixture. Ten reset/delta cases (camera, matrix, color, grow, shrink, color-lane add, hidden/re-entry and zero) matched full reconstruction and independent draws exactly. Initial two groups plus a rigid draw used 3 world draws versus 6 (72 triangles each); camera-only upload/copy was zero, one matrix uploaded 64 bytes plus 128 GPU copy bytes, one color uploaded 16 bytes plus 32 copy bytes. Wrong predecessor was refused, fresh context restored exact pixels, and switching to 2D retired the world. The separate directional-shadow case used 3 versus 5 world draws (60 triangles each); 8 pixels of 19,200 differed (maximum channel difference 106). The same differing mask existed without shadows, both shadows changed the same 485 pixels, and context reconstruction was exact; this is not a claim of exact instanced-versus-individual shadow pixels.
- **Windows Chrome 157 hardware WebGL2/WebGPU:** the real Rally model comparison used 1 versus 32 world draws for 108,128 triangles in each mode; shrinking to 16 used one instance draw for 54,064 triangles. Of 1,531,972 sampled world pixels, WebGL2 differed at 10 (maximum one channel unit) and WebGPU differed at zero. Reopening matched the initial image in each backend.
- **Physical Galaxy Z Fold7, Android 17:** the GLES3 native Release APK used 1 versus 32 world draws and 108,128 triangles in either mode. Each of two paired captures differed at 2 of 1,616,240 world pixels (maximum one channel unit). The 180-sample runs after 30 warm-up samples measured submitted-interval p95 of 8.885/9.909/9.595/9.880 ms (instanced/individual/instanced/individual) and dispatch-to-enqueue p95 of 1.436/2.067/1.531/1.875 ms. The sampled process PSS values in that same order were 198,769/180,594/182,614/181,226 KiB; these snapshots establish no memory improvement. Camera-only instance upload and GPU copy were zero; one changed matrix uploaded 64 bytes with 1,984 GPU copy bytes and no geometry retransmission. Background recovery advanced the context count from one to two and restored the compared world pixels exactly; a process reopen reset sample state.

These tests establish draw reduction, correct incremental transport and scoped restoration, not a universal frame-time speedup. The short Android pairs do not establish sustained thermal behavior, power, GPU-time savings or the ranked device matrix. The iOS Metal and HarmonyOS GLES source/exports are separate from physical-device acceptance; this work package has no physical results for either target. The Metal fixture exercises full/reset/delta/draw comparisons when a macOS runner executes it; report compilation and simulator/hardware results separately rather than equating generation with execution.
