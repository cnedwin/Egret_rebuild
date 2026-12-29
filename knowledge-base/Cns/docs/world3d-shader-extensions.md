# 引擎怎样给 World3D 着色器加材质和场景能力

[English](../../en/docs/world3d-shader-extensions.md) | 简体中文

这一页写给改引擎的人。游戏请用[自定义着色的钩子](world3d.md)和[它的贴图](world3d-shader-textures.md)；这里讲的东西都没有从公开入口导出。

人物皮肤、多层地面、光照探针需要的比一个钩子多：贴图、数字、从顶点传到片元的值，还有着色器里好几处代码。每样都抄一份着色器，就会有十几份要一起改对。扩展的做法是：把几段 WGSL 放进唯一那个生成器 `packages/engine/web/world3d/wgsl3D.ts` 里有名字的插槽，再写明要绑定什么。WebGL2 没有扩展：它不带扩展地画，并在 `renderer.info.features` 里说明。

没有扩展、没有自定义着色贴图、没有额外附件的绘制，着色器文字、绑定布局、管线和上传内容都和这一切存在之前一样。请一直保持：你加的东西在这种绘制里必须不存在，而不是乘以零。

## 材质的扩展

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

- 一个 `key` 只代表一份文字。管线按它查找，所以会改变文字的选项要有自己的 key，只改数字的选项不要有。
- `material.extension.uniforms` 随时可写。渲染器和上次发出去的比较，变了才上传。
- 贴图可以换，也可以不给；没给或已释放的读作白色。`kind` 是 `2d`、`2d-array` 或 `cube`。
- 常量要写明类型。不写的话，类型声明文件里会出现内联导入，边界检查会拒绝。
- 材质工厂用到的 WGSL 文字放在 `rendering/world3d/` 下，那里不能导入 `web/`。

各个插槽，以及每段能读、能改哪些名字，写在 `rendering/world3d/MaterialExtension3D.ts` 开头：

| 插槽 | 用来做什么 |
| --- | --- |
| `declare`、`declareColor`、`varyings` | 函数和私有变量（所有通道，或只有颜色通道），以及从顶点传到片元的值 |
| `vertexLocal`、`vertexWorld`、`vertexOutput` | 在放进世界之前或之后移动顶点，填写要传的值 |
| `base`、`depth`、`normal`、`surface` | 颜色和透明度、裁掉像素、法线、受光前的完整表面 |
| `shade`、`irradiance`、`prefiltered`、`lit`、`output` | 一盏灯、四面八方的光、反射、算完灯之后、存下来的颜色 |

语句类的每一段自成一个代码块，要把值带到后面的插槽，请放进 `var<private>`。`textureSample` 只能在 `base` 里用，因为后面的插槽都在分支之后；那里用 `textureSampleGrad` 加 `duvx`、`duvy`。填了 `vertexLocal`、`vertexWorld` 或 `depth` 的扩展，也会在影子图和深度图里运行，那里只有 `declare` 的文字和这几个插槽；其他扩展不进这些通道。几个扩展填同一个插槽时，先按 `order` 再按 `key` 排。`shade` 只能有一个扩展来填。

## 绑定

每台设备每个阶段保证有十六张贴图、十六个采样器，一共四个绑定组。扩展用的布局在第一次有绘制需要时才建。

| 组 | 绑定号 | 内容 |
| --- | --- | --- |
| 0，视图 | 0–8 | 和每次绘制一样 |
| 0，视图 | 9 | `frameExt`，两个阶段都能读，深度类通道也有 |
| 0，视图 | 10、11、12 | 片元用的 `probeData` 存储缓冲和 `reflectionProbes` 立方体数组，顶点用的 `previousData` 存储缓冲 |
| 1，材质 | 0–14 | 和每次绘制一样 |
| 1，材质 | 15 | `extensionParams` |
| 1，材质 | 16–19 | 扩展的贴图从 16 往上，自定义着色的贴图从 19 往下，合计四张 |
| 1，材质 | 20、21 | `extensionSampler`，重复、带多级缩小；`customTextureSampler`，取第一张自定义贴图的 |
| 3，单次绘制 | 2–6 | `drawData`：一个网格最多五个只读存储缓冲，给顶点用 |

这样片元最多读：视图四张、探针一张、材质七张，再加这四张，正好十六张。还要第五张的扩展，得把图装进贴图数组。

`frameExt` 里有这一帧和上一帧的矩阵、抖动、两种尺寸、时间、天气、风，以及光照探针要填的部分。`web/world3d/frameExt3D.ts` 的 `FRAME_EXT_OFFSETS_3D` 写明各自的位置。只有视图里出现带扩展的绘制时才写它。上一帧按“相机加输出”分别保存；倒影里，以及游戏自己画的目标里，上一帧就是这一帧，所以那里没有东西显得在动。

## 场景能力

`web/world3d/sceneExtension3D.ts` 的 `SceneExtension3D` 给会改变所有受光表面的能力用，例如光照探针。它说明对某个场景和相机是否 `active`，管哪几类绘制，并在视图的通道之前得到一次 `prepare`，上传要读的东西。它的着色器扩展不能有自己的贴图和 uniform：只读 `frameExt` 和视图的那三个绑定，每个绑定同一时间只能由一个能力提供。

每个能力在三个名单里各占一行：`SCENE_EXTENSIONS_3D`，渲染器由此各建一份；`WEBGPU_ONLY_3D`，WebGL2 由此报 `unavailable`；`wgsl3D.ts` 里的 `SCENE_SHADER_EXTENSIONS_3D`，给着色器普查用。构造函数里不要建显卡对象；要通过 `view.memory` 建，在 `forgetDevice` 里忘掉，在 `dispose` 里释放。

## 法线、粗糙度和移动

开了后期的画面，场景通道可以在有效果需要时多写两个附件。位的定义在 `SCENE_OUTPUTS_3D`。

| 附件 | 格式 | 内容 | 没有表面写过的地方 |
| --- | --- | --- | --- |
| 1 | `rgb10a2unorm` | rg 是八面体编码的世界法线，b 是粗糙度，a 是 2/3，金属为 1 | 0, 0, 0, 0 |
| 2 | `rg16float` | 从上一帧到这一帧在屏幕上移动了多少，uv 单位、y 向下、不含抖动，限制在 ±1.5 | 4, 4 |

透明表面两个都不碰。无光照的表面会抹掉它后面的法线。节点、骨骼、变形目标、实例和顶点钩子的移动都跟得上。公告板和 GPU 粒子写成“不知道”，因为渲染器不知道它们原来在哪里：效果应当把这种像素当成在世界里没动，用深度算出上一帧的位置。写了任一附件，场景就不做多重采样，`info.features.msaa` 会报 `unavailable`。

`writesVelocity` 为真时，`vertexWorld` 里的代码能拿到 `previousWorld`，也就是上一帧里这个顶点的位置。对 `world` 做了什么，对它也要做什么：

- 让网格随时间摆动的代码，用 `frameExt.time.y`（上一帧的秒数）和 `frameExt.previousWind` 移动 `previousWorld`。
- 自己摆放顶点的代码，例如绘制海量物件的那种，设 `moves: true` 并给 `previousWorld` 赋值。`object.bind` 在这里是节点上一帧的矩阵。材质带顶点钩子时，代码要为 `world` 再调用一次 `customVertex`，为 `previousWorld` 调用 `lastCustomVertex`：参数一样，用的是钩子上一帧的数字。

```wgsl
// vertexWorld; rowOf reads one of the extension's own drawData buffers
world = model * rowOf(input.instanceIndex) * vec4f(position, 1.0);
if (writesVelocity) {
    previousWorld = object.bind * lastRowOf(input.instanceIndex) * vec4f(position, 1.0);
}
```

从不改动的行，自己就是自己的上一帧，不需要第二块缓冲。`writesVelocity` 为假时，没有谁读 `previousWorld`。

[累积多帧画面](world3d-temporal.md)时，贴图要读得比绘制尺寸所要的更细。代码在 `textureSampleBias` 里加上 `mipBias()`，或者把交给 `textureSampleGrad` 的导数乘以 `exp2(mipBias())`。其他时候它是 0。

## 检查一个扩展

1. 在 `tools/shader-variants/extensions.mjs` 的 `extensionMaterials` 里加上它的材质，每个会改变着色器的选项加一次。之后 `tests/rendering/shader-variant-lint.test.mjs` 会按它能遇到的每种光照和通道读一遍，[着色器普查](shader-variant-census.md)会真的编译它。
2. 把默认着色器和基线比较，必须逐字节相同。
3. 在浏览器里画出来：有影子、有雾、开后期、和另一个能力一起、设备丢失之后。
4. `tools/shared-rendering/native-controls.json` 和 `gl-native-controls.json` 里顶点颜色那一项的身份，覆盖整个 `wgsl3D.js` 和 `shaders3D.js`。两个文件有改动就更新身份，参考数值永远不改。

所有插槽、四张贴图和两个附件，都在 Apple M4 Pro 上用无头 Edge 编译并画过，覆盖普查列出的全部变体。其他显卡和浏览器没有跑过。
