# 2D 着色器效果

[English](../../en/docs/shader-effects-2d.md) | 简体中文

这一页帮你判断一个效果该不该用着色器，提供十三个可以直接用的效果，并说明怎样写、检查和修自己的着色器。接口见[自定义 2D 着色器](custom-shaders-2d.md)，语言见[2D 着色器语言](shader-language-2d.md)。

## 该不该用着色器

先看这张表。没用到着色器的部分不会多花任何代价，但 tint 或粒子写起来、维护起来都更省事。

| 想要的 | 用什么 | 为什么 |
| --- | --- | --- |
| 角色受击闪白 | 着色器，材质：`hit-flash` | 能渐渐褪去，还保留线条，一千个角色也只要两次绘制。只要一下子整片变色再变回来的，用[双色染色](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/cards/render/two-colour-tints.txt)，不用写源码。 |
| 武器流光 | 着色器，材质：`weapon-shine` | 一张图加一个函数。用序列帧要把整把武器重复很多遍。 |
| 着火 | 着色器，滤镜：`burning`；火星和烟用粒子 | 火苗跟着燃烧物的轮廓走。火星会飞走，那正是粒子的事。 |
| 冰冻 | 着色器，材质：`freeze` | 冰能爬上任何姿势的任何角色，不用再画一套图。 |
| 溶解 | 着色器，材质：`dissolve` | 边缘一边发光一边吃掉画面。普通淡出缓动 `alpha`。 |
| 不动的描边、发光、投影 | `renderEffect` 的 `outline`、`glow` | 引擎自带，更省。 |
| 会流动、变色的描边 | 着色器，滤镜：`outline` | 自带的描边只有一种颜色。 |
| 水波纹 | 着色器，材质：`water` | 每帧在 CPU 上挪像素，等于每帧重新上传整张图。 |
| 能折射、映出场景的水面 | 着色器，读取 `screen` 的材质：`water` | 只有着色器看得到已经画好的画面。 |
| 热浪扭曲 | 着色器，读取 `screen` 的材质：`heat-haze` | 同上。 |
| 能量护盾 | 着色器，材质：`energy-shield` | 受击位置和散开的波纹只是两个参数。 |
| 传送门 | 着色器，材质：`portal` | 要在旋转的光环里露出另一张图。 |
| 黑暗里的火把、灯 | 着色器，带法线贴图的材质：`normal-light`；只要一团光时用混合模式 `add` | 用 `add` 画的亮斑是平的，有法线贴图，光才有方向。 |
| 风吹草动 | 着色器，顶点函数：`wind` | 顶点由显卡移动，几百株植物也不占 JavaScript。 |
| 引导点击的按钮 | 着色器，材质：`ui-shine` | 一道光同时扫过边框、图标和文字。 |
| 置灰、变暗、染色 | `renderEffect.colorMatrix`、tint | 不用写源码。 |
| 重叠处更亮 | `blendMode = 'add'` 或 `'screen'` | 混合模式一行就够。 |
| 换姿势、换表情 | 骨骼、网格或序列帧 | 着色器改颜色和顶点，画不出美术没画的东西。 |

不要用很长的大图序列、给每种状态各存一份图、或每帧改写像素来做这些效果。三种做法都要多占内存、多上传，着色器不需要。

## 效果库

十三个效果在 [`examples/shader-effects/effects`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/shader-effects/README.zh-CN.md)，每个文件只有一个 `export const`。把文件复制进游戏即可，当 `.mjs` 用，或存成 `src/shaders/<名字>.ts`，内容不用改。[`effects.json`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/shader-effects/effects.json) 写明每个效果适合什么、什么时候别用、代价多大、参数从哪里调起。

```js
import { createShaderMaterial2D, prepareShaders2D } from '@egret/engine/shader2d';
import { hitFlash } from './shaders/hit-flash.mjs';

const flash = createShaderMaterial2D(scope, { shader: hitFlash });
await prepareShaders2D(game, [flash]);          // 开战前先编好
enemies.material = flash;                       // 设在容器上，大家共用
enemy.setShaderParameter('amount', 1);          // 只改这一个；0.15 秒内降回 0
```

`game` 是 `createBrowserGame` 或 `play` 得到的游戏，`scope` 就是 `game.scope`。用 `play` 时，下面的 `loadTexture` 和 `textureFromPixels` 在 `game.browser` 上。

| 效果 | 设在哪里 | 游戏要动的参数 |
| --- | --- | --- |
| `hit-flash` | 角色或角色的容器 | `amount`：打中时为 1，0.1 到 0.2 秒后为 0 |
| `weapon-shine` | 武器 | 不用动。把 `angle` 转到刀身方向 |
| `burning` | 物体上的滤镜，`padding` 至少 `tall` + 10 | 点燃时 `amount` 从 0 到 1 |
| `dissolve` | 角色；由几张图拼成时 `upward` 设 0 | `progress` 用 0.6 到 1.5 秒从 0 到 1 |
| `water` | 没有旋转的白色矩形，上边是岸线，在要折射的东西之后画 | 溅水花时动 `drop` 和 `ring` |
| `freeze` | 角色 | `amount` 用 0.3 到 1 秒从 0 到 1，同时停住动作 |
| `outline` | 角色上的滤镜，`padding` 至少 `width` + `glow` + 2 | 不用动 |
| `energy-shield` | 和球一样大的白色方图 | 先设 `hit`，再把 `impact` 从 0 到 1 |
| `portal` | 比门口大三分之一的白图，带贴图 `beyond` | `open` 从 0 到 1 |
| `normal-light` | 图片，带贴图 `normals` | `lamp`，用 `node.globalToLocal(x, y)` 换算 |
| `wind` | 植物的容器 | 不用动。每株给不同的 `phase`；从上面垂下的东西把 `hang` 设为 1 |
| `ui-shine` | 控件的容器，`size` 填宽和高 | 不用动 |
| `heat-haze` | 热源上方的白图，在要扭曲的东西之后画 | 不用动 |

**白色矩形。** 有四个效果的画面全由自己画。给它们一张拉大的小白图，放进一个没有拉大的容器，材质设在容器上：

```js
const white = await game.textureFromPixels(4, 4, new Uint8Array(64).fill(255));
const pond = scope.use(new Sprite()), sheet = scope.use(new Bitmap(white));
sheet.scaleX = 320 / 4;
sheet.scaleY = 110 / 4;
pond.addChild(sheet);
pond.material = createShaderMaterial2D(scope, { shader: water });
```

`localPosition` 用的是设材质那个节点的单位。直接设在拉大的图上，池塘就只有四个单位宽，波纹会被撕碎。

**滤镜和额外贴图。** 滤镜放进 `filters`，写上 `padding`，游戏要开 `effects: true`，`play` 已经开好。额外贴图按 `textures` 里的名字给，必须是整张图，不能是图集里的一块：

```js
boss.filters = [createShaderFilter2D(scope, { shader: burning, padding: 56 })];
gate.material = createShaderMaterial2D(scope, {
  shader: portal,
  textures: { beyond: await game.loadTexture('assets/garden.jpg') }
});
```

## 怎样定义参数

```js
uniforms: {
  strength: { type: 'float', value: 1, min: 0, max: 2, step: 0.05, label: 'Strength / 强度' },
  tone: { type: 'color', value: 0x35c8ff, label: 'Color / 颜色' }
}
```

- 默认值本身就该好看。`amount` 这类表示进度的参数，默认停在没有效果的值。
- `min`、`max`、`step` 告诉编辑器给什么滑块。引擎不会按它们截断，超出会出错的地方要自己在着色器里写 `clamp`。
- `label` 里中英两种都写，中间用 ` / ` 隔开，最多 64 个字符。
- 名字说设计师看得见的东西：`edge`、`speed`、`tone`。长度用对象自己的单位，时间用秒，角度用弧度。
- `vec2`、`vec3`、`vec4` 的 `min`、`max`、`step` 各写一个数，对每个分量都算数。
- 一个 `float` 和一个 `color` 正好占一格。通常三到七个参数就够。

## 检查并画出来

```text
node tools/shader-2d/check.mjs src/shaders/dissolve.ts
node tools/shader-2d/check.mjs src/shaders/dissolve.ts --preview out --sweep progress --picture assets/hero.png
```

第一条把着色器转成 WebGL2、WebGPU 和 Metal 三种，写错的地方按你文件里的行列报出来。第二条再用无头浏览器画出三个时刻。用 `create-egret` 新建的游戏里，它们在 `.egret/tools/shader-2d/`。命令旁边的 [skill](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/shader-2d/skill/SKILL.zh-CN.md) 带着 Agent 走完整个过程。

## 出了问题怎么修

| 看到什么 | 原因 | 怎么修 |
| --- | --- | --- |
| `UNKNOWN_NAME`：这里没有叫“noise”的东西 | 没有声明 | 写进 `uniforms` 或 `textures` |
| `INT_FOR_FLOAT` | 该写小数的地方写了 `2` | 写 `2.0` |
| `UNSUPPORTED`：texture2D | 旧版 GLSL，或别的工具的名字 | `texture(名字, uv)`、`screenUv`、`time`，其余见[对照表](shader-language-2d.md) |
| `LOOP_TOTAL` | 循环套循环，可能超过 4,096 次 | 两层都用常量上限，并减少次数 |
| `MANY_SAMPLES` | 一个像素读贴图超过 64 次 | 少取几个方向，或缩小循环 |
| `SHADER2D_INPUT_INVALID` | `createShader2D`、材质或滤镜的某个字段不合格 | `error.cause.field` 写明是哪个 |
| `SHADER2D_PARAMETER_INVALID` | 着色器没有这个名字，或值的类型不对 | 和 `uniforms` 对照 |
| 游戏的 `onWarning` 报一次 `SHADER2D_COMPILE_FAILED` | 源码没通过，对象按没有着色器画 | `shader.messages` 有行号和改法 |
| `SHADER2D_UNSUPPORTED` | `prepareShaders2D` 发现这个 Host 不支持自定义着色器 | 接住这个错误：游戏照常运行，只是没有效果 |
| `FRAME_EFFECT_BUDGET` | 一帧里滤镜、发光、遮罩超过 32 个；原生播放器是 8 个 | 把滤镜设在一个容器上，或改用材质 |
| 画面没有变化 | 参数停在没有效果的值，或材质设错了节点 | `check.mjs --sweep <名字>`；看看 `node.material` |
| 光晕被一条直线切断 | 滤镜画到了图外面 | 加大 `padding` |
| 材质画不到角色外面 | 它只在有图的地方上色 | 改用滤镜 |
| 角色外圈有一道黑边 | 颜色先乘了 alpha | 返回看到的颜色，`alpha` 单独给 |
| 花纹在关节处断开 | 花纹按 `uv` 算，每个部件都从头开始 | 按 `localPosition` 算，材质设在容器上 |
| 几张图拼成的角色，每个部件各自溶解或结冰 | `uv.y` 在每张图里都从头开始 | `dissolve` 把 `upward` 设为 0；或改用 `localPosition.y` 算高度 |
| 池塘或热浪发黑，或显示较早的画面 | 一帧里复制屏幕超过 16 次，后面的只能读最后那一份 | 把读 `screen` 的对象挨着画，或减少数量 |
| 花纹大得离谱或被撕碎 | `localPosition` 用了缩放过的节点的单位 | 材质设在没有缩放的容器上 |
| 缩小画的图有细碎锯齿 | 图片默认不做平滑取样 | `node.sharedMaterial = createSharedMaterial2D({ filter: 'linear', mipmapFilter: 'linear' })` |
| WebGL2 和 WebGPU 的边缘不一样 | 对噪声取 `fwidth`，每个像素都不同 | 对 `uv` 或 `localPosition` 取 `fwidth`，它们处处相同 |
| 换一台手机噪声就变了 | `fract(sin(x) * 43758.5)` | 用效果库里的 `random` 函数，或噪声贴图 |
| 开几小时后效果变粗糙 | `time` 太大 | 会重复的地方写 `fract(time * speed)` |
| 法线光照像从下面打来 | 绿色通道朝下 | 把 `normal.y` 反号 |
| 第一次用时卡一下 | 那时才编译 | 加载时 `await prepareShaders2D(game, [material])` |

## 怎样省

- **能用材质就不用滤镜。** 材质随对象一起画。滤镜要先把对象单独画好，改完再放回去。
- **共用一个材质。** 相邻、材质相同、图集页相同的对象合成一次绘制，各自的参数可以不同。一千个角色在不同时刻闪白是两次绘制：`hit-flash` 有两格参数，一次绘制装 1,023 格。用到 `localPosition` 或顶点函数的着色器，每个对象要多占两格。`check.mjs` 会写出一次能装多少个对象。
- **图放进同一张图集。** 自定义着色器的一次绘制只读一页，不同页的图交替出现就会拆开。
- **少让东西读 `screen`。** 一帧里第一次读，要复制已经画好的画面。一片池塘、一处热浪没问题，每个火把都来一处就不行。相邻的读屏对象共用一份。一帧最多复制 16 次，再往后读的是最后那一份。
- **数一数取样次数。** 用在很多对象上的，一到五次。`outline` 有 37 次，只给一到几个对象用。对象盖住的每个像素都要付一遍，手机上铺满全屏最贵。
- **在手机上** 先试最大的效果铺满时的样子。先画小一点、少一层噪声、减少循环次数，再想别的。这个效果库还没有在手机上测过速度。
- **用完就停。** 闪白、冰冻结束后设 `node.material = null`。读取 `time` 的着色器会让按需渲染的游戏一直画，直到游戏暂停。

## 核对过什么

`node examples/shader-effects/verify.mjs <Playwright 的 index.mjs>` 用无头 Edge，在 WebGL2 和 WebGPU 上给每个效果画三个时刻。它检查：编译没有任何提示，画面确实变了，时间走就动、时间停就不动，不靠游戏的缓动也会自己动，自己的范围以外和离对象很远的地方没有变化，透明处没有漏色，没有黑边，两种后端画面相同。好不好看由人看图判断。手机、原生播放器、Safari 和 Firefox 不在其中。
