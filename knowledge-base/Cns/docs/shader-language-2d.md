# 2D 着色器语言

[English](../../en/docs/shader-language-2d.md) | 简体中文

2D 对象的一个特效就是一个函数，用 GLSL ES 3.00 的一个子集来写。引擎把它读一遍，得到一棵检查过的语法树，再输出三种文本：给 WebGL2 和 OpenGL ES 的 GLSL ES 3.00、给 WebGPU 的 WGSL、给 iOS 和 macOS 的 Metal。写错的地方在读的时候就能发现，带行号、列号和该怎么写，不会等到某个玩家的手机驱动才报错。

本页讲的是这门语言。解析和输出是 `packages/engine/rendering/shader2d/` 下的内部模块；接收源码、给出材质和滤镜的公开入口是 `@egret/engine/shader2d`，见[自定义 2D 着色器](custom-shaders-2d.md)。

## 一个函数

```glsl
vec4 customFragment(vec4 color, vec2 uv) {
  float light = dot(color.rgb, vec3(0.299, 0.587, 0.114));
  return vec4(mix(color.rgb, vec3(light), 0.8), color.a);
}
```

- `color` 是引擎本来要画的颜色，已经算上 tint。原样返回就什么都不变。对象及其父级的透明度在函数之后再乘。
- `uv` 在对象自己的图上从 0 到 1，左上角是起点，图在图集里也一样。
- 颜色是屏幕上看到的数值，0 到 1，默认不预乘透明度；着色器写了 `alpha: 'premultiplied'` 时才是预乘的。

还可以再写一个函数移动对象的角点，单位是对象自己的逻辑像素：

```glsl
vec2 customVertex(vec2 position, vec2 uv) {
  float bend = (1.0 - uv.y) * sin(time * 2.0 + position.x * 0.02);
  return position + vec2(bend * 12.0, 0.0);
}
```

它只能移动角点：一张图有四个，网格有它自己的顶点。

## 函数里能读什么

| 名字 | 类型 | 含义 |
| --- | --- | --- |
| `source` | 贴图 | 对象自己的图：`texture(source, uv)`。0 到 1 之外是透明的。 |
| `screen` | 贴图 | 对象后面已经画好的画面：`texture(screen, screenUv)`。 |
| `time` | `float` | 游戏时钟的秒数。 |
| `pixelSize` | `vec2` | `source` 的一个像素在 `uv` 里的大小。图的尺寸是 `1.0 / pixelSize`。 |
| `localPosition` | `vec2` | 离挂材质的节点原点有多少逻辑像素。`customVertex` 移动过的角，按移动后的位置算。 |
| `screenUv` | `vec2` | 在画布上的位置，左上角起，0 到 1。 |

`customVertex` 只能读 `time`、`pixelSize` 和参数。

参数和额外的贴图写在源码旁边，直接用名字，不写 `uniform` 行：

```js
const input = {
  name: 'Dissolve',
  uniforms: {
    progress: { type: 'float', value: 0, min: 0, max: 1 },
    edge: { type: 'color', value: 0xffaa33 }
  },
  textures: { noise: { wrap: 'repeat' } },
  fragment: `
vec4 customFragment(vec4 color, vec2 uv) {
  float n = texture(noise, uv * 2.0).r;
  if (n < progress) discard;
  float near = 1.0 - smoothstep(0.0, 0.08, n - progress);
  return vec4(mix(color.rgb, edge, near * step(0.001, progress)), color.a);
}`
};
```

类型有 `float`、`vec2`、`vec3`、`vec4` 和 `color`。`color` 用 `0xRRGGBB` 给，读到的是 `vec3`。参数一共可占 16 格，每格四个数；额外贴图最多四张，每张可设 `wrap: 'clamp' | 'repeat'` 和 `filter: 'linear' | 'nearest'`。

## 语法

- 类型 `float`、`int`、`uint`、`bool` 和它们的向量，`mat2`、`mat3`、`mat4`，以及长度为常量的数组。
- `const` 和可变的全局变量，带 `in`、`out`、`inout` 参数的函数，同名不同类型的函数，贴图也能当参数。
- `if`、`for`、`while`、`break`、`continue`、`return`、`discard`、`? :`，GLSL 的全部运算符，`color.rgb *= 2.0`，`v.xy = v.yx`。
- 带参数和不带参数的 `#define`，`#if`、`#ifdef`、`#elif`、`#else`、`#undef`。
- GLSL ES 3.00 的角度、幂、取整函数，`mod`、`mix`、`step`、`smoothstep`，向量、比较和矩阵函数，`mat2`、`mat3` 的 `inverse`，以及 `dFdx`、`dFdy`、`fwidth`。

`dFdx` 向右为正，`dFdy` 向下为正，与 `uv` 一致。局部变量不给初值就是零。用变量当数组下标时不会越界。

GLSL 不会把整数自动变成小数：写 `2.0`，不要写 `2`。

### 这门语言没有的

| 不要写 | 改写成 |
| --- | --- |
| `struct` | 几个单独的变量。 |
| `switch`、`do` | `if`、`while`。 |
| 递归 | 循环。 |
| 表达式里的 `x = y = 1.0`、`a[i++]` | 赋值单独占一行。 |
| `f() + 1.0`，而 `f` 会改全局变量或丢弃像素 | 先写 `float value = f();`。 |
| `texture2D(source, uv)` | `texture(source, uv)`。 |
| `texelFetch`、`textureLod`、`textureSize` | `texture(source, (vec2(pixel) + 0.5) * pixelSize)`；所有贴图都按原尺寸读。 |
| `gl_FragCoord`、`iTime`、`iResolution` | `screenUv`、`time`、`1.0 / pixelSize`。 |
| `gl_FragColor = …`、`void main()` | 在 `customFragment` 里 `return …`。 |
| `isnan`、`isinf` | 在除法或开方之前先把数值限制住。 |

## 循环和上限

起点、终点和步长都是常量的循环最多 256 次。别的循环跑满 256 次就停，所以写漏了结束条件也不会卡死手机；一眼看得出不会结束的循环直接拒绝。再加一个条件，例如 `i < 8 && s < 1.0`，不影响计数。嵌套的循环次数相乘，函数里的也算，一个像素总共最多 4096 次。因此 `while` 里再套 `while` 会被拒绝，把其中一个改成常量上限即可。

| 上限 | 数值 |
| --- | --- |
| 源码 | 32 768 个字符，宏展开后 16 384 个词 |
| 括号和语句块的嵌套层数 | 48 |
| 一个表达式里一层套一层的运算 | 192 |
| 函数 | 128 个 |
| 数组元素 | 256 个 |
| 一个循环、一个像素全部循环的次数 | 256、4096 |
| 一个像素读贴图多少次开始警告 | 64 |
| 参数 | 16 格，每格四个数 |
| 额外贴图 | 4 张 |
| 一份源码最多报告的问题 | 32 条 |

## 诊断

一条诊断有 `code`、`severity`、`stage`、`line`、`column`、`length` 和 `words`；`describeShaderDiagnostic2D(finding, 'en' | 'zh')` 给出说明和改法。错误会让着色器不可用，警告不会。行列从 1 数起，指的是作者自己写的文本，不是宏展开之后的。

| 代码 | 含义 |
| --- | --- |
| `SOURCE_TOO_LONG`、`TOO_COMPLEX`、`ARRAY_LENGTH` | 超出上表的上限。 |
| `CHARACTER`、`NUMBER`、`PREPROCESSOR`、`MACRO`、`UNEXPECTED` | 这里的文本读不懂。 |
| `UNSUPPORTED` | 是 GLSL，但这门语言没有。 |
| `UNKNOWN_NAME`、`UNKNOWN_FUNCTION`、`REDEFINED`、`DECLARE_PARAMETER`、`ENTRY` | 名字不存在、已被占用、没写进 `uniforms` 或 `textures`，或缺少入口函数。 |
| `INT_FOR_FLOAT`、`TYPE_MISMATCH`、`OPERATOR`、`ARGUMENTS`、`CONSTRUCTOR`、`SWIZZLE`、`SAMPLER_USE` | 类型对不上。 |
| `INDEX`、`NOT_CONSTANT`、`NOT_FINITE` | 常量越界、不是常量，或除以零。 |
| `NOT_ASSIGNABLE`、`ASSIGN_IN_EXPRESSION`、`CALL_POSITION` | 在不能写的地方写了东西。 |
| `MISSING_RETURN`、`RECURSION`、`STAGE` | 函数没有返回值、调用了自己，或用了这个阶段没有的东西。 |
| `LOOP_FOREVER`、`LOOP_LIMIT`、`LOOP_TOTAL`、`LOOP_VARIABLE` | 见上面的循环一节。 |
| `LEGACY_VERTEX`、`LEGACY_VARYING`、`LEGACY_SAMPLER`、`LEGACY_UNIFORM` | 读不了的白鹭 5 滤镜，见下。 |
| `DERIVATIVE_BRANCH`、`MANY_SAMPLES`、`LOW_PRECISION` | 警告。 |

## 白鹭 5 的滤镜

白鹭 5 `CustomFilter` 的源码可以原样读：一整段 GLSL ES 1.00 片元着色器，带 `void main()`、`vTextureCoord`、`vColor`、`uSampler`、`uTextureSize` 和自己的 uniform。

```glsl
precision mediump float;
varying vec2 vTextureCoord;
varying vec4 vColor;
uniform sampler2D uSampler;
uniform float amount;
void main() {
  vec4 c = texture2D(uSampler, vTextureCoord) * vColor;
  gl_FragColor = vec4(mix(c.rgb, vec3(c.r + c.g + c.b) / 3.0, amount), c.a);
}
```

- 顶点着色器可以不给，可以是默认的那段（写法不限），也可以缩放、移动纹理坐标。移动角点的会以 `LEGACY_VERTEX` 拒绝，把那部分写成 `customVertex`。
- 只有 `uSampler` 有贴图。uniform 可以是 `float`、`int`、`bool`、向量和矩阵，不能是数组。声明了却没用到的不算错。
- 颜色是预乘透明度的，与白鹭 5 相同。`vTextureCoord` 的起点和范围取决于对象怎样画，见[规则](custom-shaders-2d.md#白鹭-5-的滤镜)。
- 全部按 `highp` 计算。原来要求低精度的会有 `LOW_PRECISION` 警告。

## 处处同一个画面

常量在读的时候就算好，各种输出写同样的数字；`round` 遇到一半时取偶数；`mod` 和降序的 `smoothstep` 展开来写；导数方向统一。图形芯片之间仍有一些差别：

- `fract(sin(x) * 43758.5453)` 会放大 `sin` 的最后一位。图案重要时改用噪声贴图。
- 负数的 `pow` 和 `sqrt` 没有值。写成 `pow(abs(x), 2.0)` 或 `x * x`。
- 游戏开几小时后，`time` 参与的大数会丢精度。用 `fract(time * speed)` 让它保持较小。

## 核对

`tests/rendering/shader2d-language.test.mjs` 和 `shader2d-parameters.test.mjs` 写明了接受哪些语法、每种诊断指向哪里、输出什么文本。`tests/fixtures/shader2d-browser.mjs` 需要手动运行：它在真实浏览器里编译 12 个特效、4 个滤镜和 40 段小着色器，用 WebGL2 和 WebGPU 画进浮点贴图，逐像素比较，也与浏览器直接编译作者原文的结果比较。2026-12-24 在 Apple M4 Pro 的无头 Edge 上，作者原文与输出的 GLSL 得到相同的 8 位颜色，只有 `round` 恰好遇到一半时不同；WebGL2 与 WebGPU 只在一个像素的一个通道上差一级。没有在手机、其他图形芯片和其他浏览器上运行。
