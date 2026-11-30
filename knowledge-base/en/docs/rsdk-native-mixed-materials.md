# Native World3D mixed materials (E3DA)

English | [简体中文](../../Cns/docs/rsdk-native-mixed-materials.md)

The post-7.0.4 Runtime SDK source can now draw explicit opaque `InstancedMesh3D` groups alongside ordinary rigid Standard meshes with normal alpha blending in one World3D scene, through shared Rust/GLES3 on Android and HarmonyOS and Metal on iOS. This independently negotiated common profile builds on [E3D9 instancing](rsdk-native-instancing.md); it is not an update to the already published RSDK 1.0.1 archives, nor a claim of complete native/browser material parity.

## Select this common native profile

The existing engine scene, objects, materials and shared game definition stay the same. The native adapter selects the combination rather than flattening the instances into ordinary objects.

```js
import { Mesh3D, createStandardMaterial3D } from '@egret/engine/world3d';
import { openSharedGame } from '@egret/native-game';
import { createPortableWorld3D } from '@egret/native-world3d';

// Inside the shared game's create() hook; keep an existing opaque instance group.
const signMaterial = createStandardMaterial3D({
  map: signTexture, alphaMode: 'blend', opacity: 0.65, depthWrite: false
});
const sign = new Mesh3D(signGeometry, signMaterial);
sign.castShadow = false;
scene.addChild(sign);

// Select E3DA only for native presentation.
export const openGame = host => openSharedGame(game, host, {
  world3D: {
    kind: 'native',
    compose: view => createPortableWorld3D(view, {
      instancing: true, transparentMaterials: true,
      residentGeometry: true, streamGeometry: true
    })
  }
});
```

The shared definition's `requires` includes `world3d`, `world3d.instancing` and the explicit `world3d.mixedMaterials` capability along with actual host service requirements. Declare matching requirements and native transport capabilities in `project.json`:

```json
{
  "nativeCapabilities": {
    "required": ["assets", "ui", "input.touch", "world3d",
      "world3d.instancing", "world3d.mixedMaterials",
      "world3d.residentGeometry", "world3d.streamGeometry"]
  }
}
```

Do not infer mixed materials from two capabilities advertised separately. The host must independently report native mixed-materials version 1 or later as well as instancing; the strict [export capability report](rsdk-shared-game-entry.md) and runtime admission reject unsupported hosts. Android's existing v8 transparent path remains a separate advanced-profile option; this addition does not turn that path or the legacy iOS/HarmonyOS profiles into E3DA. Legacy E3D1–E3D9 packet and decoder meanings are unchanged.

| Scope | Current boundary |
| --- | --- |
| Instances | Explicit opaque indexed rigid Standard groups with ordinary matrix/color delta lanes; no instance alpha. |
| Ordinary meshes | Indexed rigid Standard, including transparent draws with normal blending, `depthTest=true`, `depthWrite=false`, `castShadow=false`; texture sampler and existing material bounds still apply. |
| Ordering | Existing RenderList3D ordering: opaque first (including native instanced draws), then ordinary blended meshes using render order, camera depth and stable identity. Opaque draws fill depth, blended draws test opaque depth but never write it. |
| Color | Straight alpha of the shaded and tone-mapped Standard fragment, multiplied by base-texture alpha, vertex alpha when enabled, and material opacity; blended RGB uses source alpha/one-minus-source-alpha in linear color. Output stays opaque after world composition. |
| Lighting and HUD | Common simple lighting and a transparent EGR2 HUD, composed after the world. No skinning, alpha mask, additive, unlit, particle instances, advanced lighting, shadows, custom fragments or planar-reflection combinations in this profile. |

## Submission, lifecycle and bounds

E3DA has a distinct magic but shares the E3D9 bounded instance section, 132-byte draw layout and E3G1 resident geometry batches. Ordinary transparent draws use group ID zero and an explicit normal-blend/UNORM24 material-opacity field; nonzero groups must stay opaque. Retain the previous geometry/instance budgets (64 geometries, 16 MiB geometry residency; at most 64 admitted groups, 4096 rows per group and 8192 rows in total; each packet or geometry batch at most 2 MiB). The decoder rejects unsupported combinations and malformed draw ordering before submission.

An unchanged acknowledged geometry or instance row is not retransmitted due to camera motion or an ordinary mesh opacity change. A matrix change sends only its changed 64-byte row; native GPU copies of retained rows are accounted separately. Candidate instance buffers remain separate until submission is accepted. A failed candidate does not replace confirmed state; a full packet for the same captured tick restores the scene after the predecessor or device generation is lost. As with E3D9, the Rust decoder currently copies full active CPU instance rows when resolving a delta. Zero matrix upload is not a claim of zero CPU/GPU work, power cost or heap movement.

## Reproduce the FPS model comparison

The [mixed FPS preparer](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/mixed-fps/prepare.mjs) uses the [pinned FPS source](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/mixed-fps/source.json) from the game-library revision [d0e3e2a7](https://github.com/cnedwin/PortedGamesEgret/tree/d0e3e2a7fd3683af1646480c60233fcad5bd26b1/FPS). It preserves the original barrel model and pure authored model-placement functions and authenticates the scenery module's original Standard blend material settings. The sign texture is a new deterministic alpha pattern, not the entire original FPS level. Original art and game notices stay attached.

```sh
node runtime-sdk/examples/mixed-fps/prepare.mjs <pinned-FPS-directory> <new-project>
node runtime-sdk/examples/shared-game/prepare-browser.mjs --project <new-project> --esbuild <module> --out <browser-project>
# Full source checkout: cross-host focused regression.
node --test runtime-sdk/project/world3d-mixed-materials.test.mjs
```

Export the prepared project separately with the [Android player](android-project-player.md), [portable iOS game](native-portable-project.md) or [HarmonyOS](runtime-sdk-harmonyos.md) guide, matching the renderer/JavaScript source profile. The five lower controls on the 960 × 540 logical scene switch instanced versus ordinary models, reverse the camera, dim one transparent sign, move one instance and hide/show both signs. The scene contains 16 instances of the FPS barrel, two ordinary transparent stencil planes overlapping in the projected view and an opaque blocker. It does not add FPS combat, reflection or unrelated effects.

## Measured verification

Read the [verification record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-mixed-materials-20261130.json) for exact identities, capture details, raw counters, interrupted attempts and limits. The fixed [E3D9 evidence](rsdk-native-instancing.md) remains separate.

- **Windows hardware native EGL/GLES3:** seven 144 × 96 matched synthetic states, 13,824 pixels each, exactly matched instanced versus ordinary draws. All 21 independent analytical RGB probes (overlap, occlusion and clear) were within one channel value, including reversed transparent ordering with no depth writes and texture × vertex × opacity. Camera and opacity changes sent zero instance rows; a single matrix change sent 64 bytes (64 more bytes copied on GPU). The wrong predecessor did not corrupt the confirmed result; a fresh context restored exact same-tick pixels.
- **Windows hardware browser FPS comparison:** 16 barrels used 4 world draws with instancing versus 19 ordinary world draws, both 189,648 triangles. WebGL2 GPU readback covered 518,400 pixels; the front view differed at one pixel (maximum channel difference one) and the reversed view matched exactly. WebGPU compared 1,349,580 screenshot pixels with exact front/reverse matches. Opacity change and sign hide/show also passed; earlier tool-capture interruptions are retained, not represented as game failures or successful captures.
- **Physical Galaxy Z Fold7, native Release APK, trimmed V8/GLES3:** the same scene used 4 versus 19 world draws with 189,648 triangles. The front instanced/ordinary comparison differed at one of 1,616,240 pixels (max channel difference one), the reversed comparison was exact. Camera/opacity changes had zero cumulative instance uploads/copies; geometry bridge bytes stayed 668,568. One matrix change uploaded 64 bytes and GPU-copied 960; hiding signs reduced world draws from 4 to 2. Restoring signs, background recovery (context count 1 to 2) and cold reopening restored exact compared pixels. Each timing window recorded 180 samples after 30 warm-up: submitted-interval p95 8.774/8.710 ms front and 9.355/9.515 ms reverse (instanced/ordinary). These are short intervals, not a general speedup or GPU execution-time result.
- **Apple and HarmonyOS:** iOS strict source preparation and local generation of the seven mixed Metal fixture sequences completed; local Windows does not execute Apple Metal. The HarmonyOS commercial DevEco ARM64 Release HAP built successfully (9,367,969 bytes, unsigned). No physical iPhone or HarmonyOS device acceptance was performed in this work package. Apple CI separately records actual execution, distinguishing it from local fixture generation and physical GPU/device qualification; a HAP build is not on-device gameplay acceptance.

Broader device matrices, sustained thermal/power behavior and unsupported effects stay outside this verification. Keep native capabilities honest even where games already use those features in the browser.
