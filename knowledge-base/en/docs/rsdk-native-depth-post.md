# Native sampled-depth post-processing

[简体中文](../../Cns/docs/rsdk-native-depth-post.md)

The E3DB depth-post lane DPT1 extends the existing scene-linear PST1 compositor. It independently admits `world3d.composableSsao` on GLES3 and Metal, and `world3d.composableCustomPost` only on GLES3. Require `world3d.composablePost` as well and opt in separately. A legacy binary or an unadmitted custom hook refuses. No MSL translation or arbitrary browser graphics API is supplied.

```js
const film = {key:'my-depth-look',glsl:'vec3 customPost(vec3 c,vec2 uv){return c+vec3(sceneDepth(uv)*uPostCustom[0].x);}',uniforms:new Float32Array(16)};
const view = () => ({scene,camera,post:{
  ssao:{radius:.67,intensity:1.14,bias:.025},
  bloom:{threshold:1.42,knee:.36,intensity:.18,levels:6},fxaa:true,
  custom:film
}});
const world = createPortableWorld3D(view,{composableWorld3D:true,composablePost:true,
  composableSsao:true,composableCustomPost:true,residentGeometry:true,streamGeometry:true});
```

The actual perspective or orthographic projection is inverted after stage aspect updates, including oblique X/Y terms. A sample reads the nearest stored depth of the opaque world surface; transparent blended draws do not write depth. The renderer samples the same depth attachment written during the main color pass, not another geometry pass. SSAO reconstructs position and neighboring-screen normal, uses the engine's 12-sample estimator, and allocates one RGBA8 visibility target only when intensity is positive. Five taps blend visibility into the straight scene; then the existing bloom and optional custom hook run before exposure and ACES. FXAA and the linear-to-display conversion follow, then EGR2–EGR6 UI. The mirror remains LDR/sRGB and outside this post pass. No extra geometry is sent; if the 64 MiB shared target budget cannot accommodate AO, rendering refuses rather than silently disabling it.

GLES custom post is a trusted packaged source, not a GLSL sandbox. The bounded structural admission requires a single top-level `vec3 customPost(vec3 color,vec2 uv)`, forbids external uniform/resource declarations and preprocessor directives, admits `gl_FragCoord` for display dither and provides the original `rawDepth(uv)`, `unprojectDepth(uv,depth)`, `sceneDepth(uv)`, `sceneColor(uv)` and `uPostCustom[4]` helpers. The renderer caches one exact GLSL source; changing only the sixteen finite float uniforms does not relink. Recoveries preserve the captured program bytes, projection and uniform state. Metal explicitly refuses custom GLSL and uses its native equivalent SSAO, including top-down unprojection and derivative conventions.

DPT1 is the ordered WFX1 section 11, after PST1 and the preceding admitted sections. Its 160-byte header carries total bytes, flags (SSAO=1/custom=2), source length, inverse projection, radius/intensity/bias (zero when absent), reserved zero word and sixteen float32 uniforms (zero when custom is absent). Source ASCII is at most 8,192 bytes, padded to four bytes with zeros. DPT1 requires PST1; old E3D8 continues refusing the new lane. Version 11 is reserved for cumulative depth-post admission; isolated source snapshots are not product-wide claims.

## Scoped verification

[Native desktop record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-depth-post-20261130.json): on actual Windows RTX 5090 Laptop ANGLE D3D11 GLES3, six owned frames; SSAO changed 2,977 pixels, darkened 2,854 by over two RGB levels. Four analytical samples at view depths 4 and 6 had zero channel error. Uniform-only update changed 4,032 pixels; initial geometry batch 640 bytes and all later updates zero, 592 bytes resident. The unchanged effect HUD marker, steady AO, disable, three same-tick cold recoveries and final resource retirement passed. The exact original SnowTemple Night Look hook (read-only 2,319 GLSL bytes) also compiled/drew over controlled synthetic geometry with SSAO, bloom and FXAA; changing one lamp uniform changed 8,894 pixels and recovered exactly. This is authored shader admission, not original-game parity.

`node --test runtime-sdk/project/world3d-depth-post.test.mjs runtime-sdk/project/world3d-post.test.mjs` covers the new descriptor, matrix and host admission. Hosted Metal fixture is defined with SSAO, repeated output, recovery and GLSL refusal; no physical iPhone, HarmonyOS, Fold7, complete SnowTemple visual match or performance advantage is implied by this desktop record. Depth of field and layer outlines remain outside this scope.
