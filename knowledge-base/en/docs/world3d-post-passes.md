# Post passes and the size the scene is drawn at

English | [简体中文](../../Cns/docs/world3d-post-passes.md)

`renderer.postProcess` of a [World3D renderer](world3d.md) takes a list of full-screen passes beside its built-in effects, and can draw the scene smaller than the output. Both settings do nothing until they are used: with an empty list and a scale of 1 the chain runs the passes it always had.

## A pass of your own

```js
import { createPostPass3D } from '@egret/engine/webgpu/world3d';

const mist = createPostPass3D({
  key: 'low-mist',
  stage: 'scene',
  order: 0,
  wgsl: `fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    let p = worldPosition(uv);
    let amount = (1.0 - smoothstep(0.0, params.custom[0].x, p.y)) * (1.0 - exp(-sceneDepth(uv) * params.custom[0].y));
    return mix(color, params.custom[1].rgb, amount);
  }`,
  glsl: `vec3 postPass(vec3 color, vec2 uv) {
    vec3 p = worldPosition(uv);
    float amount = (1.0 - smoothstep(0.0, uPostCustom[0].x, p.y)) * (1.0 - exp(-sceneDepth(uv) * uPostCustom[0].y));
    return mix(color, uPostCustom[1].rgb, amount);
  }`,
  uniforms: [1.6, 0.05, 0, 0, 0.62, 0.7, 0.78]
});
renderer.postProcess.enabled = true;
renderer.postProcess.passes = [mist];
mist.uniforms[0] = 2; // the next frame draws with it
```

The same factory is in `@egret/engine/webgl2/world3d`. A pass runs only on the backends it has a shader for; `renderer.info.features['pass:low-mist']` says `unavailable` on the other one.

| Stage | What `color` is | Size |
| --- | --- | --- |
| `scene` | Linear light with ambient occlusion, before temporal effects, depth of field, bloom and exposure | The scene's |
| `hdr` | Linear light after depth of field, before bloom, so what it brightens glows | The output's |
| `display` | The finished picture, tone mapped, graded and sRGB encoded, before FXAA | The output's |

Within a stage a smaller `order` runs first, and equal orders run as listed. `enabled = false` skips a pass without taking it out. Materials with `toneMapped = false` are drawn after all of this, as before.

## What the shader has

| WGSL and GLSL | Gives |
| --- | --- |
| `sceneColor(uv)` | The picture before this pass, anywhere |
| `sceneDepth(uv)` | Distance from the camera plane in world units |
| `rawDepth(uv)` | Stored depth, 0 near to 1 far; 1 is the background |
| `worldPosition(uv)`, `viewPosition(uv)` | The point drawn there |
| `sceneNormal(uv)` | Unit world normal; worked out from depth where the scene pass wrote none |
| `sceneRoughness(uv)` | 0 to 1; 1 where the scene pass wrote none |
| `sceneVelocity(uv)` | Movement since the last frame, in `uv`; by the camera's movement where the scene pass wrote none |

| WGSL | GLSL | Holds |
| --- | --- | --- |
| `params.custom[0..15]` | `uPostCustom[0..15]` | The 64 numbers of `uniforms` |
| `params.size` | `uSize` | Width and height of the picture, and one over each |
| `params.resolution` | `uResolution` | Width and height of the scene, then of the output |
| `params.time` | `uTime` | Seconds, seconds of the last frame, frame number, seconds between the two |
| `params.cameraPosition` | `uCameraPosition` | World position of the camera |
| `customTexture0`, `customTexture1` with `customTextureSampler` | `customTexture0`, `customTexture1` | The entries of `textures` |
| `postData(i)` | `postData(i)` | Four of up to 1,024 numbers of [`data`](world3d-post-effects.md) |

`uv` runs top-down in WGSL and bottom-up in GLSL. Use `textureSampleLevel` or `textureLoad` in WGSL inside a condition, where `textureSample` is not allowed. `POST_PASS_LIMITS_3D` states the limits: 64 numbers and two textures. `reads` lists `depth`, `normal` and `velocity`; what the source calls is added by itself.

## An older hook in the list

`postProcess.custom` stays as it is: one hook after bloom and before the tone curve. `postPassFromCustom3D(custom, { stage, order })` makes a pass out of such a hook, so that several can stand in order. The fog of `createAtmosphere3D` then lies under bloom instead of over it:

```js
const atmosphere = createAtmosphere3D({ fogDensity: 0.02 });
renderer.postProcess.passes = [postPassFromCustom3D(atmosphere.post, { order: 10 }), mist];
// each frame, as before
atmosphere.update(camera, sunDirection);
```

## Drawing the scene smaller

`postProcess.renderScale`, 0.5 to 1, is the part of the output's width and height the scene is drawn at. Its color, depth and ambient occlusion and the `scene` stage work at that size; the picture is then enlarged with a sharp filter that adds no halos, and the rest of the chain works at the output's size. At 0.5 a quarter of the pixels is shaded, and thin edges get visibly softer or stepped, so 0.7 to 0.85 suits most scenes. What is drawn after the chain, such as signs and markers with `toneMapped = false`, keeps the output's size and is still hidden by what stands before it. On WebGL2 such draws lose the fade of `softness`.

`postProcess.custom` runs before the enlargement while the scale is below 1, so before bloom. `renderer.info.internalWidth` and `internalHeight` tell the size the last scene was drawn at.

`createWorld3DApp` lowers its resolution when frames are slow. With `renderScale` below 1 it varies the size of the scene and leaves the canvas at its full size; otherwise it varies the canvas as before. With `quality: 'auto'` a pass or a scale turns the chain on by itself; with a fixed quality set `postProcess.enabled`.

## What became of it

`renderer.info.features` holds a name for each optional thing the last frame asked for: `renderScale`, `msaa` while the chain has passes or a scale, and `pass:` with the key of each pass. `active` was drawn, `unavailable` is ruled out by the backend or another setting, and `failed` did not compile. A frame is drawn without what is not `active`. The compiler's message goes to the console on WebGPU, where the first frames with a broken shader may be black until its answer comes, and to `reportError` on WebGL2.

A pass that cannot be right is refused at once: `WORLD3D_INPUT_INVALID` for a wrong key, stage, order or shader without `postPass`, for two passes that share a key with different shaders, and for a scale outside 0.5 to 1; `WORLD3D_BUDGET` for too many numbers or textures.

## Cost and scope

Each pass is one full-screen draw into a half-float surface of the stage's size. The chain keeps the surfaces while they are used and gives them back 60 frames after the last pass is gone; a settled frame makes no GPU object. The example `examples/open-world/post-passes.mjs` shows two ordered scene passes, a display pass, the reduced size and a sign over the picture. It was drawn with both backends in headless Edge 159 on an Apple M4 Pro on 2026-12-30; other browsers, Windows and phones were not checked.
