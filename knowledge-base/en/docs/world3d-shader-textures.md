# Your own textures in World3D shaders, texture arrays and weather

English | [简体中文](../../Cns/docs/world3d-shader-textures.md)

A custom shader hook of [World3D](world3d.md) may read up to four textures of its own besides the maps of its material. One of them may be a texture array: many pictures of one size behind a single name, for ground, walls or cloth whose shader chooses the picture. A scene can also carry its weather and its time, for materials and effects that follow them. All of this is off until you use it, and a scene without it is drawn as before.

## Textures of a custom shader

Give `createCustomShader3D` the list, and read the textures in any hook under fixed names:

| Language | Name | Reading |
| --- | --- | --- |
| WGSL | `customTexture0` to `customTexture3` | `textureSample(customTexture0, customTextureSampler, uv)` |
| WGSL, array | the same | `textureSample(customTexture0, customTextureSampler, uv, layer)`, `layer` an `i32` |
| GLSL | `customTexture0` to `customTexture3` | `texture(customTexture0, uv)` |
| GLSL, array | the same | `texture(customTexture0, vec3(uv, layer))`, `layer` a `float` |

```js
import { createCustomShader3D, createStandardMaterial3D, createTextureArray3D } from '@egret/engine/world3d';

const ground = createTextureArray3D([grass, gravel, mud], { colorSpace: 'srgb', anisotropy: 8 });
const material = createStandardMaterial3D({ color: 0xffffff, roughness: 1 });
material.shader = createCustomShader3D({
  key: 'three-grounds',
  textures: [ground],
  uniforms: [1 / 10], // kinds of ground per meter
  wgsl: `fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f {
    let at = worldPosition.xz * 0.5;
    let kind = clamp(worldPosition.x * material.custom[0].x, 0.0, 2.0);
    let near = textureSample(customTexture0, customTextureSampler, at, i32(floor(kind)));
    let next = textureSample(customTexture0, customTextureSampler, at, i32(ceil(kind)));
    return vec4f(color.rgb * mix(near.rgb, next.rgb, fract(kind)), color.a);
  }`,
  glsl: `vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
    vec2 at = worldPosition.xz * 0.5;
    float kind = clamp(worldPosition.x * uCustom[0].x, 0.0, 2.0);
    vec4 near = texture(customTexture0, vec3(at, floor(kind)));
    vec4 next = texture(customTexture0, vec3(at, ceil(kind)));
    return vec4(color.rgb * mix(near.rgb, next.rgb, fract(kind)), color.a);
  }`
});
```

Rules:

- The list holds `Texture3D` and `TextureArray3D`, at most four. An entry may be replaced by another of its kind at any time with `material.shader.textures[0] = other`, and the next frame shows it. The length of the list and the kind at each place stay, because the source is written for them.
- All hooks have them: fragment, normal and vertex. In a vertex hook, and after a branch in WGSL, use `textureSampleLevel` or `textureSampleGrad`; GLSL has `textureLod` for vertex hooks.
- A fragment hook with `discard` cuts the same holes into shadows and the depth image, with its textures bound there too. On WebGPU that program is made in the background, so the first frames may cast the uncut shadow.
- WGSL has one sampler for all four, with the wrapping, filters and anisotropy of the first texture. Give them the same settings.
- Coordinates are used as you write them. `offset`, `repeat` and `rotation` belong to `material.map`.
- The picture of a `RenderTarget3D` has its first row at the top on WebGPU and at the bottom on WebGL2.
- A disposed texture reads white, as a disposed `map` does.
- Two shaders with one `key` must have the same source. Different textures need no other key.

## Texture arrays

`createTextureArray3D(layers, options)` takes pictures of one size and one format: `{ width, height, data }` with RGBA bytes, compressed pictures in one format with the same mip levels, or decoded images. The options are those of `Texture3D` without `channel`.

- `setLayer(index, picture)` replaces one layer and uploads only that one. Call it as well after editing pixels in place.
- `touch()` uploads everything again.
- At most 256 layers and 512 MiB, by `TEXTURE_ARRAY3D_LIMITS`. `byteLength` says what the layers take on the GPU, mip levels included.
- A layer of another size or format is refused with `WORLD3D_INPUT_INVALID`, and the message names the layer.
- An array is not a `map`: only custom shaders read it.
- `dispose()` releases it in every renderer. After a lost device it is uploaded again from the same pictures, so keep them unchanged or call `setLayer`.

Choose an array when a shader picks among more pictures than it has names for, and when neighbours must not bleed into each other as they do at the edges of an atlas.

## Weather and time

```js
import { createWeather3D } from '@egret/engine/world3d';

scene.weather = createWeather3D({ wetness: 0.6, rain: 1, windStrength: 8, windDirection: [1, 0.3], gustiness: 0.5 });
scene.weather.wetness = 0.8; // any time
scene.weather.setWindDirection(0, 1);
scene.time = gameSeconds; // or leave it undefined
```

`wetness`, `snow`, `rain` and `gustiness` are 0 to 1, `windStrength` is in meters a second up to 100, and `windDirection` points where the wind blows to. Rain does not wet the ground by itself: the game decides how fast it soaks and dries. `serializeScene3D` saves the weather with the scene.

`scene.time` is the time in seconds that moving materials and effects are drawn at. Left undefined, each renderer keeps a clock of its own that never leaps more than a quarter of a second between two frames. Set it every frame to pause, slow down or repeat what the effects show, or to draw the same picture twice.

Both are numbers for the materials and effects that ask for them; they draw nothing by themselves. Only the WebGPU renderer hands them on. Your own `createCustomShader3D` hooks do not read them: pass what you need through `uniforms`.

## What a renderer left out

`renderer.info.features` names the optional capabilities that the last picture asked for:

| Value | Meaning |
| --- | --- |
| `active` | It took part in the picture |
| `unavailable` | This renderer or device cannot do it, and the picture was drawn without it |
| `failed` | It was tried and did not work, such as a shader that did not compile |

A capability that was not asked for has no entry. WebGL2 draws the scene without the capabilities that need WebGPU and reports them as `unavailable`, so a game can tell why a surface looks plainer there.

## What was checked

The example above and a page with four textures at once, plain and BC1 arrays, a replaced layer, a replaced texture, a disposed array, a shadow cut by a texture and a vertex hook that reads one were drawn with both backends in headless Edge on an Apple M4 Pro, and the colours were read back. The tests in `tests/world3d/world3d-shader-textures.test.mjs` and `tests/world3d/world3d-weather.test.mjs` state the uploads, bindings and refusals. Other GPUs, phones, Safari and Firefox were not run.
