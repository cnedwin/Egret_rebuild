# World3D 自定义着色的自带贴图、贴图数组与天气

[English](../../en/docs/world3d-shader-textures.md) | 简体中文

[World3D](world3d.md) 自定义着色的钩子除了材质自己的贴图，还能再读最多四张自带的贴图。其中可以有贴图数组：许多张同样大小的图共用一个名字，由着色器挑哪一张，适合地面、墙面、布料。场景还可以带上天气和时间，给跟着它们变化的材质和效果用。这些不用就不存在，没有用到的场景画法和以前一样。

## 自定义着色的贴图

把列表交给 `createCustomShader3D`，在任何一个钩子里用固定的名字读：

| 语言 | 名字 | 读法 |
| --- | --- | --- |
| WGSL | `customTexture0` 到 `customTexture3` | `textureSample(customTexture0, customTextureSampler, uv)` |
| WGSL，数组 | 同上 | `textureSample(customTexture0, customTextureSampler, uv, layer)`，`layer` 是 `i32` |
| GLSL | `customTexture0` 到 `customTexture3` | `texture(customTexture0, uv)` |
| GLSL，数组 | 同上 | `texture(customTexture0, vec3(uv, layer))`，`layer` 是 `float` |

```js
import { createCustomShader3D, createStandardMaterial3D, createTextureArray3D } from '@egret/engine/world3d';

const ground = createTextureArray3D([grass, gravel, mud], { colorSpace: 'srgb', anisotropy: 8 });
const material = createStandardMaterial3D({ color: 0xffffff, roughness: 1 });
material.shader = createCustomShader3D({
  key: 'three-grounds',
  textures: [ground],
  uniforms: [1 / 10], // 每米换多少种地面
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

规则：

- 列表里放 `Texture3D` 和 `TextureArray3D`，最多四张。每一张都可以随时换成同一种的另一张，写 `material.shader.textures[0] = other`，下一帧就生效。有几张、每个位置是哪一种不能变，因为源码是照着它写的。
- 片元、法线、顶点三种钩子都能读。顶点钩子里，以及 WGSL 的分支之后，用 `textureSampleLevel` 或 `textureSampleGrad`；GLSL 的顶点钩子用 `textureLod`。
- 带 `discard` 的片元钩子会在影子和深度图里挖出同样的洞，贴图在那里也绑好了。WebGPU 上这个程序在后台生成，所以头几帧的影子可能还没有洞。
- WGSL 里四张共用一个采样器，环绕、过滤和各向异性取第一张的，所以四张要设成一样。
- 坐标按你写的用。`offset`、`repeat`、`rotation` 只管 `material.map`。
- `RenderTarget3D` 的图，WebGPU 上第一行在顶上，WebGL2 上第一行在底下。
- 已经释放的贴图读出来是白色，和释放了的 `map` 一样。
- 同一个 `key` 的两份着色必须是同样的源码。贴图不同不需要换 `key`。

## 贴图数组

`createTextureArray3D(layers, options)` 接受同样大小、同一种格式的图：带 RGBA 字节的 `{ width, height, data }`，同一种压缩格式且级数相同的压缩图，或者解码好的图片。选项和 `Texture3D` 一样，只是没有 `channel`。

- `setLayer(index, picture)` 换掉一层，只上传这一层。原地改了像素，也要调用它。
- `touch()` 会全部重新上传。
- 按 `TEXTURE_ARRAY3D_LIMITS`，最多 256 层、512 MiB。`byteLength` 是各层在显卡上占的大小，含缩小的各级。
- 大小或格式不同的层会被 `WORLD3D_INPUT_INVALID` 拒绝，文字里写明是第几层。
- 数组不能当 `map` 用，只有自定义着色能读。
- `dispose()` 会在所有渲染器里释放它。设备丢失后会用同一批图重新上传，所以图不要偷偷改，改了就调用 `setLayer`。

着色器要从很多张图里挑，名字不够用时，用数组；图和图之间不能像图集边缘那样互相渗色时，也用数组。

## 天气与时间

```js
import { createWeather3D } from '@egret/engine/world3d';

scene.weather = createWeather3D({ wetness: 0.6, rain: 1, windStrength: 8, windDirection: [1, 0.3], gustiness: 0.5 });
scene.weather.wetness = 0.8; // 随时可改
scene.weather.setWindDirection(0, 1);
scene.time = gameSeconds; // 也可以不设
```

`wetness`、`snow`、`rain`、`gustiness` 是 0 到 1；`windStrength` 是每秒多少米，最大 100；`windDirection` 指向风吹去的方向。下雨不会自己把地面弄湿，多久湿透、多久晾干由游戏决定。`serializeScene3D` 会把天气和场景一起存下来。

`scene.time` 是会动的材质和效果按哪一秒来画。不设时，每个渲染器自己走表，两帧之间最多走四分之一秒。每帧设它，可以让效果暂停、变慢、重放，或者把同一幅画面画两遍。

这两样都只是数字，给需要它们的材质和效果读，自己不画任何东西。只有 WebGPU 渲染器会把它们传下去。你自己写的 `createCustomShader3D` 钩子读不到它们，需要什么请用 `uniforms` 传。

## 渲染器没有画什么

`renderer.info.features` 列出最后一幅画面要求过的可选能力：

| 值 | 意思 |
| --- | --- |
| `active` | 参与了这幅画面 |
| `unavailable` | 这个渲染器或设备做不到，画面里没有它 |
| `failed` | 试过但没成功，例如着色器编译不过 |

没有要求过的能力不会出现。需要 WebGPU 的能力，WebGL2 会略过并报成 `unavailable`，游戏由此知道为什么那里的表面看起来朴素一些。

## 检查过什么

上面的例子，以及另一个页面：四张贴图同时用、普通数组和 BC1 数组、换一层、换一张、释放数组、按贴图挖洞的影子、读贴图的顶点钩子，都在 Apple M4 Pro 上用无头 Edge 以两种后端画过，并把颜色读回来核对。`tests/world3d/world3d-shader-textures.test.mjs` 和 `tests/world3d/world3d-weather.test.mjs` 写明了上传、绑定和拒绝的情况。其他显卡、手机、Safari 和 Firefox 没有跑过。
