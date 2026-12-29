# 后期列表和场景的绘制尺寸

[English](../../en/docs/world3d-post-passes.md) | 简体中文

[World3D 渲染器](world3d.md)的 `renderer.postProcess` 在内置效果之外，可以再放一列全屏处理，也可以让场景画得比输出小。两项设置不用时没有任何影响：列表为空、比例为 1 时，整条链跑的还是原来那几遍。

## 写一遍自己的处理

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
mist.uniforms[0] = 2; // 下一帧就按新的数画
```

`@egret/engine/webgl2/world3d` 里有同一个工厂函数。一遍处理只在写了对应着色器的后端上运行；在另一个后端，`renderer.info.features['pass:low-mist']` 会写 `unavailable`。

| 阶段 | `color` 是什么 | 尺寸 |
| --- | --- | --- |
| `scene` | 已含环境遮蔽的线性光，在时间类效果、景深、泛光和曝光之前 | 场景的尺寸 |
| `hdr` | 景深之后、泛光之前的线性光，在这里提亮的地方会发光 | 输出的尺寸 |
| `display` | 色调映射、调色、sRGB 编码都做完的画面，在 FXAA 之前 | 输出的尺寸 |

同一阶段里 `order` 小的先跑，相同时按列表里的先后。`enabled = false` 可以跳过一遍而不用从列表里拿掉。`toneMapped = false` 的材质仍然画在这一切之后。

## 着色器里能用什么

| WGSL 和 GLSL 都有 | 得到什么 |
| --- | --- |
| `sceneColor(uv)` | 这一遍之前的画面，任何位置都能取 |
| `sceneDepth(uv)` | 离相机平面的距离，世界单位 |
| `rawDepth(uv)` | 存下来的深度，0 是近处，1 是远处；1 就是背景 |
| `worldPosition(uv)`、`viewPosition(uv)` | 画在那里的点 |
| `sceneNormal(uv)` | 世界空间的单位法线；场景没有写法线时由深度推出 |
| `sceneRoughness(uv)` | 0 到 1；场景没有写时是 1 |
| `sceneVelocity(uv)` | 从上一帧到现在的移动，单位是 `uv`；场景没有写时按相机的移动推出 |

| WGSL | GLSL | 内容 |
| --- | --- | --- |
| `params.custom[0..15]` | `uPostCustom[0..15]` | `uniforms` 的 64 个数 |
| `params.size` | `uSize` | 画面的宽和高，以及它们的倒数 |
| `params.resolution` | `uResolution` | 场景的宽和高，然后是输出的宽和高 |
| `params.time` | `uTime` | 秒、上一帧的秒、帧号、两帧相隔的秒数 |
| `params.cameraPosition` | `uCameraPosition` | 相机的世界位置 |
| `customTexture0`、`customTexture1`，配 `customTextureSampler` | `customTexture0`、`customTexture1` | `textures` 里的贴图 |
| `postData(i)` | `postData(i)` | [`data`](world3d-post-effects.md) 里最多 1,024 个数中的四个 |

`uv` 在 WGSL 里从上往下，在 GLSL 里从下往上。WGSL 的条件分支里不能用 `textureSample`，请用 `textureSampleLevel` 或 `textureLoad`。上限写在 `POST_PASS_LIMITS_3D` 里：64 个数，两张贴图。`reads` 可以列出 `depth`、`normal`、`velocity`；着色器里用到的会自动加上。

## 把旧的钩子放进列表

`postProcess.custom` 没有变：一个钩子，在泛光之后、色调映射之前。`postPassFromCustom3D(custom, { stage, order })` 把这种钩子变成列表里的一遍，这样几个钩子就能排好先后。`createAtmosphere3D` 的雾放进来以后，会在泛光之下，而不是盖在泛光上：

```js
const atmosphere = createAtmosphere3D({ fogDensity: 0.02 });
renderer.postProcess.passes = [postPassFromCustom3D(atmosphere.post, { order: 10 }), mist];
// 每帧照旧调用
atmosphere.update(camera, sunDirection);
```

## 让场景画小一点

`postProcess.renderScale` 从 0.5 到 1，是场景的宽和高占输出的比例。场景的颜色、深度、环境遮蔽和 `scene` 阶段都按这个尺寸做；之后用一个清晰而不起白边的滤波放大，后面的处理按输出的尺寸做。0.5 时只需要给四分之一的像素着色，细边会明显变软或出现台阶，所以多数场景适合 0.7 到 0.85。画在后期之后的东西，例如 `toneMapped = false` 的牌子和标记，保持输出的清晰度，也仍然会被前面的物体挡住。在 WebGL2 上，这些物体的 `softness` 渐隐会失效。

比例小于 1 时，`postProcess.custom` 在放大之前运行，也就在泛光之前。`renderer.info.internalWidth` 和 `internalHeight` 是上一帧场景实际绘制的尺寸。

`createWorld3DApp` 在帧率低时会降低分辨率。`renderScale` 小于 1 时，它改的是场景的尺寸，画布保持原来的大小；否则和以前一样改画布。`quality: 'auto'` 时，有了处理或比例，后期会自己打开；固定画质时请自己设 `postProcess.enabled`。

## 看它有没有生效

`renderer.info.features` 给上一帧要求过的每个可选项写一个名字：`renderScale`，后期里有处理或比例时的 `msaa`，以及 `pass:` 加上每一遍的 key。`active` 是画了，`unavailable` 是被后端或别的设置排除，`failed` 是着色器没有编译成功。不是 `active` 的那一项会被略过，画面照常画出。编译器的话在 WebGPU 上出现在控制台，着色器有错时最初几帧可能是黑的，要等编译结果回来；在 WebGL2 上交给 `reportError`。

不可能正确的写法会立刻被拒绝：key、阶段、次序不对，着色器里没有 `postPass`，两遍用了同一个 key 而着色器不同，比例不在 0.5 到 1，报 `WORLD3D_INPUT_INVALID`；数或贴图太多，报 `WORLD3D_BUDGET`。

## 开销和范围

每一遍是一次全屏绘制，画进该阶段尺寸的半浮点画面。这些画面在使用期间保留，最后一遍拿掉 60 帧后归还；稳定以后每帧不会新建显卡对象。例子 `examples/open-world/post-passes.mjs` 演示了两遍排好序的场景处理、一遍显示处理、缩小的尺寸，以及画在画面之上的牌子。2026-12-30 在 Apple M4 Pro 的无头 Edge 159 上用两个后端画过；其他浏览器、Windows 和手机没有检查。
