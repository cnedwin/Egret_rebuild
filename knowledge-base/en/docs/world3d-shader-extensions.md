# How the engine adds materials and scene capabilities to World3D shaders

English | [简体中文](../../Cns/docs/world3d-shader-extensions.md)

This page is for work on the engine. Games use [custom shader hooks](world3d.md) and [their textures](world3d-shader-textures.md) instead; nothing described here is exported from a public entry.

A character skin, a layered ground or light probes need more than a hook has: textures, numbers, varyings and code at several places of the shader. Copying the shader for each would leave a dozen versions to keep right. An extension puts pieces of WGSL into named slots of the one generator, `packages/engine/web/world3d/wgsl3D.ts`, and says what it binds. WebGL2 has no extensions: it draws the scene without them and says so in `renderer.info.features`.

A draw without an extension, without textures of a custom shader and without extra attachments gets the same shader text, bind group layouts, pipelines and uploads as before any of this existed. Keep it so: whatever you add must be absent from such a draw, and not merely multiplied by zero.

## An extension of a material

```ts
// packages/engine/rendering/world3d/VelvetMaterial3D.ts
const VELVET: ShaderExtension3D = defineShaderExtension3D({
  key: 'egret.velvet',
  uniforms: 4,
  textures: [{ name: 'pileMap', kind: '2d' }],
  wgsl: {
    lit: `let rim = pow(1.0 - max(dot(s.normal, s.view), 0.0), extensionParams[0].w);
    color += extensionParams[0].rgb * rim * textureSampleGrad(pileMap, extensionSampler, input.uv, duvx, duvy).r;`
  }
});
export function createVelvetMaterial3D(input: VelvetMaterialOptions3D): StandardMaterial3D {
  const material = createStandardMaterial3D(input);
  material.extension = createMaterialExtension3D(VELVET, { uniforms: [...sheen, 4], textures: { pileMap: input.pile } });
  return material;
}
```

- A `key` stands for one text. Pipelines are found by it, so an option that changes the text needs its own key, and options that change only numbers must not have one.
- Write into `material.extension.uniforms` at any time. The renderer compares the numbers with those it last sent and uploads only a change.
- Textures may be replaced or left out; a missing or disposed one reads white. `kind` is `2d`, `2d-array` or `cube`.
- Give the constant its type. Without it the declaration file carries an inline import, and the boundary check refuses that.
- WGSL text used by a material's factory lives under `rendering/world3d/`, which may not import `web/`.

The slots, and the names a piece may read and change in each, are listed at the top of `rendering/world3d/MaterialExtension3D.ts`:

| Slot | For |
| --- | --- |
| `declare`, `declareColor`, `varyings` | Functions and private variables, for all passes or color alone, and values from vertex to fragment |
| `vertexLocal`, `vertexWorld`, `vertexOutput` | Moving vertices before or after their place in the world, and filling the varyings |
| `base`, `depth`, `normal`, `surface` | Color and alpha, cutting pixels, the normal, the finished surface before light |
| `shade`, `irradiance`, `prefiltered`, `lit`, `output` | One light, light from everywhere, reflections, after the lights, the stored color |

A piece of statements becomes a block of its own, so carry a value to a later slot in a `var<private>`. `textureSample` works in `base` alone, because the later slots follow branches; use `textureSampleGrad` with `duvx` and `duvy` there. An extension that fills `vertexLocal`, `vertexWorld` or `depth` also runs in shadow maps and the depth image, where only `declare` text and those slots exist; the others stay out of these passes. Pieces of several extensions in one slot run in the order of `order`, then `key`. Only one may fill `shade`.

## Bindings

Every device allows sixteen textures and sixteen samplers in a stage, and four bind groups. The extended layouts are made when a first draw needs them.

| Group | Binding | Content |
| --- | --- | --- |
| 0, view | 0–8 | As in every draw |
| 0, view | 9 | `frameExt`, for both stages and also in depth passes |
| 0, view | 10, 11, 12 | `probeData` storage and `reflectionProbes` cube array for fragments, `previousData` storage for vertices |
| 1, material | 0–14 | As in every draw |
| 1, material | 15 | `extensionParams` |
| 1, material | 16–19 | The extension's textures from 16 up, those of a custom shader from 19 down; four in all |
| 1, material | 20, 21 | `extensionSampler`, repeating and mipmapped; `customTextureSampler`, that of the first custom texture |
| 3, draw | 2–6 | `drawData`: up to five read-only storage buffers of one mesh, for vertices |

A fragment then reads at most four textures of the view, the probes, seven of the material and these four: sixteen. An extension that wants a fifth has to pack its pictures into an array.

`frameExt` holds the matrices of this and the last frame, the jitter, both sizes, the time, the weather, the wind and the parts that light probes fill. `FRAME_EXT_OFFSETS_3D` in `web/world3d/frameExt3D.ts` names the places. It is written only for views with an extended draw, and the last frame is kept for each pair of camera and output; in a mirror or a target the game draws for itself the last frame is this one, so nothing there seems to move.

## A capability of the scene

`SceneExtension3D` in `web/world3d/sceneExtension3D.ts` is for what changes every lit surface, such as light probes. It says whether it is `active` for a scene and camera, which kinds of draws it applies to, and gets a `prepare` before the view's passes to upload what they read. Its shader extension may have no textures or uniforms of its own: it reads `frameExt` and the three view bindings, each of which one active capability may give.

Each takes one line in three lists: `SCENE_EXTENSIONS_3D`, where a renderer makes its own; `WEBGPU_ONLY_3D`, by which WebGL2 reports it as `unavailable`; and `SCENE_SHADER_EXTENSIONS_3D` in `wgsl3D.ts`, for the shader census. Make no GPU object in the constructor, make them through `view.memory`, forget them in `forgetDevice` and release them in `dispose`.

## Normals, roughness and movement

The scene pass of a post-processed frame can write two more attachments when an effect asks for them. The bits are in `SCENE_OUTPUTS_3D`.

| Attachment | Format | Content | Where no surface wrote |
| --- | --- | --- | --- |
| 1 | `rgb10a2unorm` | World normal, octahedral, in rg; roughness in b; in a 2/3 for other surfaces and 1 for metal | 0, 0, 0, 0 |
| 2 | `rg16float` | Movement on the screen since the last frame, in uv with y down, without jitter, held to ±1.5 | 4, 4 |

Transparent surfaces leave both alone. An unlit surface wipes out the normal behind it. Nodes, bones, morph targets, instances and vertex hooks are followed. Billboards and GPU particles write "unknown", because the renderer does not know where they were: an effect takes such a pixel as standing still in the world and finds its last place from the depth. With either attachment the scene is not multisampled, and `info.features.msaa` says `unavailable`.

Where `writesVelocity` is true, a piece in `vertexWorld` finds `previousWorld`, the vertex as the last frame placed it, and has to do to it what it does to `world`:

- A piece that sways a mesh by the time moves `previousWorld` by `frameExt.time.y`, the last frame's seconds, and `frameExt.previousWind`.
- A piece that places the vertices itself, as one for a very large number of objects does, sets `moves: true` and assigns `previousWorld`. `object.bind` is the node's last matrix there. Where the material has a vertex hook the piece calls `customVertex` again for `world`, and `lastCustomVertex`, which has the same arguments and the hook's last numbers, for `previousWorld`.

```wgsl
// vertexWorld; rowOf reads one of the extension's own drawData buffers
world = model * rowOf(input.instanceIndex) * vec4f(position, 1.0);
if (writesVelocity) {
    previousWorld = object.bind * lastRowOf(input.instanceIndex) * vec4f(position, 1.0);
}
```

Rows that never change serve as their own last rows, and need no second buffer. Where `writesVelocity` is false nothing reads `previousWorld`.

While [frames are gathered](world3d-temporal.md), textures are read more finely than the drawn size asks. A piece adds `mipBias()` in `textureSampleBias`, or multiplies the derivatives it hands to `textureSampleGrad` by `exp2(mipBias())`. It is 0 at other times.

## Checking an extension

1. Add its material to `extensionMaterials` in `tools/shader-variants/extensions.mjs`, once for each option that changes the shader. The lint `tests/rendering/shader-variant-lint.test.mjs` then reads it with every shading and pass it can meet, and the [shader census](shader-variant-census.md) compiles it.
2. Compare the default shaders with the base: they must be the same, byte for byte.
3. Draw it in a browser, with shadows, with fog, in a post-processed frame, beside another capability, and after a lost device.
4. The identities of the vertex color control in `tools/shared-rendering/native-controls.json` and `gl-native-controls.json` cover all of `wgsl3D.js` and `shaders3D.js`. Renew them when either file changes, and never the reference numbers.

The slots, the four textures and the attachments were compiled and drawn in headless Edge on an Apple M4 Pro, in all variants the census lists. Other GPUs and browsers were not run.
