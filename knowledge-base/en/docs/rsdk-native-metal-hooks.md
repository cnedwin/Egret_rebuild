# Trusted composable Metal shader hooks

[简体中文](../../Cns/docs/rsdk-native-metal-hooks.md)

iOS has two separately negotiated **authored** Metal source profiles in the existing resident E3DB renderer: `world3d.composableMetalHooks` and `world3d.composableMetalPost`. The actual embedded Metal host must independently report `worldComposableMetalHooksVersion() >= 1` and/or `worldComposableMetalPostVersion() >= 1`. The material profile requires the composable renderer; custom depth post additionally requires the existing HDR/post profile. Exporter capability metadata alone is not a running-device probe.

## Public descriptors and package selection

```js
const wave = createCustomShader3D({
  key: 'wave',
  // Browser and GLES may still use explicitly authored GLSL:
  glslVertex: 'vec3 customVertex(vec3 p,vec3 local,vec3 n,vec2 uv,vec4 color){return p+vec3(uCustom[0].x,0.,0.);}',
  mslVertex: 'float3 customVertex(float3 p,float3 local,float3 n,float2 uv,float4 color,constant float4* parameters){return p+float3(parameters[0].x,0,0);}'
});
material.shader = wave;
const world = createPortableWorld3D(view, {
  composableWorld3D: true, residentGeometry: true, streamGeometry: true,
  composableMetalHooks: [{ shader: wave, variants: [0, 2] }]
});
wave.uniforms[0] = 0.4;
```

Declare `world3d.composable` and `world3d.composableMetalHooks` in the selected iOS shared-game package. Other platform entries may reuse the same game/material descriptors and choose the separately authored GLSL profile in their package-specific requirements. A single native invocation chooses exactly one material dialect and exactly one custom-post dialect; it cannot require both contradictory backend implementations. Browser-only WGSL/GLSL remains unchanged. Neither `glsl`/ `wgsl` nor a GLSL-only game is automatically translated to MSL.

The actual typed material hooks are:

- `float4 customFragment(float4 color,float3 position,float3 normal,float2 uv,constant float4* parameters)`
- `float4 customSurface(float4 color,float3 position,float3 normal,float2 uv,float4 vColor,float3 uCameraPosition,constant float4* parameters)`
- `float3 customNormal(float3 normal,float3 position,float2 uv,constant float4* parameters)`
- `float3 customVertex(float3 worldPosition,float3 localPosition,float3 localNormal,float2 uv,float4 vertexColor,constant float4* parameters)`

The `msl` fragment slot accepts either `customFragment` or `customSurface`. Choose `customSurface` for procedural materials that need the interpolated vertex color multiplied by any instance tint (`vColor`) and the world-space camera position (`uCameraPosition`). Missing tint factors default to white. Lighting, material color and textures affect `color` independently of these inputs. Both entries keep all four uniform vectors. Rebuild the player and project together before using the new signature or packed catalogs. The base capability alone does not distinguish older players.

The Shanhai adapter keeps terrain tags separate from lit color. Its rigid surface batches accept RGB values from 0 to 16, divide by 16 for transport and restore the scale in the generated shader and base material. Other games keep their own vertex data conventions. The browser sources and the engine's vertex layout stay unchanged. Reserve the function name `customSurface` for this entry. Existing local variables of that name still work.

To check both native packet paths with a local copy of the reviewed game, set `EGRET_SHANHAI_SOURCE` to its `Shanhai` directory and run `node --test runtime-sdk/project/shanhai-surfaces.test.mjs` after the workspace build. The optional test checks the source fingerprint and prepares all ten chapters in a temporary directory. Device rendering and frame timing require separate tests.

Each function has the usual braced body. Parameters are the exact sixteen finite floats exposed as four `float4` rows (`parameters[0..3]`). The vertex hook uses the existing local geometry and runs after model, instance or bone transformation and before projection; the same deformation is used by native shadow vertex rendering. The normal hook refines Standard lighting after base normal-map decoding. The fragment hook processes shaded linear color after emission and before fog/tone mapping; `discard_fragment()` is allowed only inside this fragment hook. The existing depth-only pass still tests material alpha-cutoff, not custom fragment discard. Existing UV-transform and lighting order are preserved; billboard combinations that the native draw contract cannot represent still refuse.

Variant declarations retain the four geometry and lighting combinations (0–3). The renderer validates the entire source catalog and creates only the pipeline states needed by the actual color, blend and shadow passes. Parameter changes preserve geometry, instances and programs. New material and post bindings become reusable only after native frame acceptance. A compilation failure reports the renderer error and retains the previous confirmed state. Reconstruction on the same device may reuse compiled programs and pipelines while replaying the exact frame and uniform bytes. A memory warning drops the reuse cache.

## Custom depth post

```js
const custom = createCustomPost3D({
  key: 'near-tint', uniforms: [0.2],
  msl: 'float3 customPost(float3 color,float2 uv,constant float4* parameters,texture2d<float> scene,depth2d<float> depth,constant float4x4& inverseProjection){float z=sceneDepth(depth,uv,inverseProjection);return color+sceneColor(scene,uv)*parameters[0].x/(1.0f+z);}'
});
// view().post = {custom, fxaa:true};
// createPortableWorld3D options also include composablePost:true,
// composableMetalPost:true.
```

Declare `world3d.composablePost` and `world3d.composableMetalPost` in the package. `sceneColor(scene, uv)` selects linear original lit scene color, and `sceneDepth(depth, uv, inverseProjection)` reconstructs actual scene view distance. Coordinates follow the existing Web post's bottom-left convention; the Metal implementation maps to top-left storage exactly once. The custom hook runs after ambient occlusion/bloom and before grading, ACES and optional final FXAA, never samples its own output, and uses the existing scene-depth and target budget. The bounded native source cache retains at most the current successful custom-post family and one prospective replacement; failed source does not replace it.

## Wire, limits and qualification

HKS1 header dialect 0 is unchanged GLSL; dialect 1 carries exact authored MSL. HKD1 retains the original ordered rows, uniforms and declared variants. DPT1 flag 4 marks explicit MSL custom post, implies flag 2; legacy GLSL and SSAO flag semantics are unchanged. The distinct Metal decoder recognizes only the explicit Metal source profile and actual GLES refuses it; ordinary earlier packets and current LFR2/CBR1 HUD ownership remain unchanged. The producer and native decoder each independently check exact signatures, ASCII/size/finite-parameter bounds, declared variant mask and immutable source identity. These restrictions are not a security sandbox; package only trusted project code. External resource bindings, arbitrary graphics stage entry points, preprocessor directives and unapproved shader stages are excluded.

The `HKS1` catalog keeps its plain layout for up to 16 distinct programs. With 17–28 programs it requires at least one `customSurface` and packs all rows in one `LZH1` block. The decoder checks the expanded rows and exact shader bytes again. The expanded payload is limited to 96 KiB and the entire wire catalog to 65,532 bytes. Declare up to 32 color variants in total. A `customSurface` stage allows 16,384 ASCII bytes including helpers and comments. All other stages retain the 8,192-byte limit. Existing frame and geometry budgets still apply.

`runtime-sdk/project/world3d-metal-hooks.test.mjs` covers exact source and explicit negotiation. `runtime-sdk/project/world3d-metal-hook-fixtures.mjs` captures seven E3DB profiles and twenty-two ordered states from first-party geometry and scenes. The Apple check `node runtime-sdk/ios/check-metal-project.mjs` consumes their independent pixel probes and full-image comparisons, including rigid/caster and instance deformation, fragment discard/uniform-only changes, Standard normal, real scene depth/color post with FXAA, failed native source compilation and a same-owner accepted retry, and fresh-context recovery. The surface case checks the last program in a 28-program catalog, six color probes on rigid and instanced draws, a camera move without geometry uploads and recovery. Fixture packet generation and native decoder admission are distinct from the actual protected Apple GPU result. Physical iPhone and cross-platform full-game parity remain separate. The exact original SnowTemple snapshot contains GLSL-only authored families; it is not admitted on Metal until its author supplies corresponding MSL. No asset, texture, audio or gameplay replacement is implied.

The first cumulative protected Metal check passed the linear-fog/sky and rigid MSL controls, then incorrectly treated an authored green-to-red uniform change as unchanged: its old relation added the three color channels and lost equal-sum hue changes. The captured instance packets and Rust FFI show the actual green and red uniforms differ while the matrix and color update ranges remain zero. The changed-color relation now counts a pixel when any RGB channel differs by more than 12, while the signed lighter/darker relations retain the original brightness comparison; the required changed-pixel count and existing analytic probes are unchanged. The oracle's own green-to-red, identical, and below-threshold controls run before the real Metal cases. The corrected protected GPU result remains separate from the packet test.

The corrected cumulative check then passed the rigid, instanced and normal MSL controls; its caster fixture failed because it created a light with castShadow but never requested the view shadow target. The isolated fixture now requests a 256-pixel shadow map for the three enabled/recovery captures and asserts the actual LIT1 shadow target at encode time; the no-shadow control must have none. An independently decoded Rust replay confirms the receiving ground, casting mesh and unchanged hook semantics. The other authored MSL packets are byte-identical. The brightness and pixel thresholds are unchanged.
