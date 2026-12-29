# 自定义 2D 着色器

[English](../../en/docs/custom-shaders-2d.md) | 简体中文

`@egret/engine/shader2d` 让 2D 对象使用自己写的材质和滤镜，写法是 [2D 着色器语言](shader-language-2d.md)里的一个函数。它是可选入口：不导入它的游戏不会加载其中任何内容；读取和转换源码的部分，在第一次遇到需要转换的源码时才加载。

```js
import { createShader2D, createShaderMaterial2D } from '@egret/engine/shader2d';

const dissolve = createShader2D({
  name: 'dissolve',
  uniforms: { progress: { type: 'float', value: 0, min: 0, max: 1 } },
  textures: { noise: { kind: 'data', wrap: 'repeat' } },
  fragment: `vec4 customFragment(vec4 color, vec2 uv) {
    return texture(noise, uv).r < progress ? vec4(0.0) : color;
  }`
});
enemy.material = createShaderMaterial2D(scope, { shader: dissolve, textures: { noise: noiseLease } });
enemy.setShaderParameter('progress', 0.4);
```

十三个现成效果、该不该用着色器的判断表和常见故障见 [2D 着色器效果](shader-effects-2d.md)。

## 该用哪一个

| | 作用于 | 代价 |
| --- | --- | --- |
| `DisplayObject.material` | 对象里的每张图、每个图形和每段文字，在绘制时直接生效 | 不开分组。相邻、材质相同、图集页相同的对象合成一次绘制，各自的参数可以不同 |
| `DisplayObject.filters` | 对象连同子节点画好以后的整张画面，最多四个，按顺序执行 | 一个效果分组；单张图上只有一个简单滤镜时不开分组 |
| `filters` 里的 `CustomFilter` | 同上，源码是为白鹭 5 写的 | 同上 |

同一个对象上，滤镜先于 `renderEffect` 执行。对象的 `alpha` 作用在滤镜的结果上。

## 着色器

`createShader2D(options)` 立即检查声明，不合格时抛出 `SHADER2D_INPUT_INVALID` 的 `EgretError`，`cause.field` 写明是哪个字段。源码稍后读取。源码还没读好、或者有错时，对象按没有着色器的样子绘制。

| 字段 | 含义 |
| --- | --- |
| `name` | 提示信息里用的名字，1 到 64 个字符 |
| `fragment`、`vertex` | `customFragment`、`customVertex`，或两者都写 |
| `uniforms` | 最多 16 格、每格四个数：`{ type, value, min?, max?, step?, label? }`。类型有 `float`、`vec2`、`vec3`、`vec4` 和 `color` |
| `textures` | 最多四张额外贴图：`{ kind, wrap, filter }`。默认的 `kind: 'color'` 是图片；`kind: 'data'` 存的是噪声、法线一类的数值，按存储的原值读取 |
| `alpha` | `'straight'`（默认）或 `'premultiplied'` |
| `reach` | 写了 `vertex` 就必填：一个角最多移动多远，单位是对象自己的单位，0 到 4096 |
| `grid` | 配合 `vertex`：把图片分成几列几行，各 1 到 64。`[1, 1]` 只移动四个角 |
| `compiled` | 构建游戏时由 `compileShader2D` 转好的文本 |

返回值有 `state`（`compiling`、`ready`、`failed`），有从不拒绝、会给出报告的 `ready`，还有 `messages`。每条信息包含 `part`、`line`、`column`、`length`、`code`、`text` 和 `fix`，语言由 `setErrorLanguage` 决定。显卡驱动的拒绝用代码 `DRIVER`，行号仍是你的源码行。第一个用到失败着色器的画面还会告知一次 `SHADER2D_COMPILE_FAILED`：用 `play` 或 `createBrowserGame` 做的游戏由 `onWarning` 收到，`message` 里有着色器名、行、列和改法；用 `createEngine` 创建的 Engine 由 `onDiagnostic` 收到。

`replaceSource({ fragment, vertex })` 在游戏运行时更换函数。所有画过旧程序的 Host 都编好新程序后才切换；新程序失败时一直保留旧的。连着换几次时，用最新的那个正确的。声明不能这样更换。

`compileShader2D(options)` 返回可以写成 JSON 的数据。之后 `createShader2D({ ...options, compiled })` 立即可用，不加载转换器。数据与源码不符时会被忽略。

## 材质与滤镜

`createShaderMaterial2D(scope, { shader, uniforms, textures })` 和 `createShaderFilter2D(scope, { shader, uniforms, textures, padding })` 随 scope 结束，也可以调用 `dispose()`。

- `uniforms` 按名字读写参数。类型不对或名字不存在时抛出 `SHADER2D_PARAMETER_INVALID`。
- `setTexture(name, picture)` 更换额外贴图，可以给租约、纹理或图像数据，必须是整张图，不能是图集里的一块。这张图的租约结束，或者材质自己结束后，用它的对象就按没有着色器的样子画。
- 滤镜的 `padding` 是 0 到 256，单位是对象自己的单位，表示画面每边多留多少。滤镜会画到对象外面时要给，例如发光和波浪。

**参数从哪里来。** 对象使用往上最近的材质。参数先取材质的值，再从设材质的对象到这个对象，依次叠加各自用 `setShaderParameter` 设的值，离得最近的最后生效。`setShaderParameter(name, undefined)` 撤销自己的值。对象在某个材质之下时，材质没有的名字会被拒绝；不在材质之下时先记着。

改参数只会重画画面，不重新计算几何。一行参数每格占 16 字节，一次绘制的各行合计不超过 16 KiB：同一图集的 1,000 个精灵各有一个 `vec4` 时是一次绘制，各有四个时是四次。

按需渲染的游戏，只要时钟在走、舞台上又有读取 `time` 的对象，或者 `CustomFilter` 的字段在变，就会继续绘制。游戏暂停时时钟停住，画面不变，所以不再绘制，直到有东西改变。7.6.0 及更早的引擎在暂停时也会继续绘制。

`prepareShaders2D(game, [material, filter])` 让 Host 在场景出现前编好程序，完成后逐个给出报告，之后材质用哪种混合方式都不必再等。请把一个场景的着色器放在一次调用里：在 WebGL2 上，有人等待时会几个一起编，比逐个编译用时少。WebGL2 上每个新程序还会先在看不见的地方画一次，画完才算编好，因为不少驱动要等第一次绘制才真正做完：在一台 Mac 上，24 个程序原来让场景的第一帧停 1.5 秒，现在同一场景的第一帧约 0.14 秒。总的工作没有变少，所以请等 `prepareShaders2D` 完成后再显示场景。不预先编译时，只按第一次画到它的画面需要的画法来编，编好之前对象照普通样子绘制。不支持自定义着色器的 Host 会以 `SHADER2D_UNSUPPORTED` 拒绝。

**`screen` 里有什么。** 读取 `screen` 的着色器，看到的是同一个分组里在它的对象之前画好的全部内容：可能是整个画面，也可能是外面最近一层带效果的分组的画面。滤镜看到的是自己这个分组背后的内容。叠在 World3D 上面的 2D 界面是另一张画布：它的着色器只看得到这层界面，看不到 3D 画面。只有用到这类着色器时，Host 才复制已画好的内容，而且只补上次复制之后画过的部分。紧挨着的几个读屏对象共用一份，所以彼此看不到对方。一帧最多复制 16 次，之后的对象读取本分组最近的一份，看到的画面可能缺少内容或发黑。这一帧仍会画出，`onWarning` 会收到一次 `FRAME_SHADER_BUDGET`（单独使用 Host 时由 `onDiagnostic` 收到）。解决办法是把读取 `screen` 的对象挨着放，中间不画别的东西，或者把它们放进同一个滤镜里。`game.host.getSharedStatus?.().resources.shaders` 给出复制次数（`screenCopies`）和读到旧副本的次数（`screenCopiesSkipped`），还有已编好的程序数、正在编译的程序数和被拒绝的着色器数。

## 白鹭 5 的滤镜

`new CustomFilter(vertexSource, fragmentSource, uniforms)` 接受白鹭 5 的源码：`precision`、`varying`、`texture2D`、`gl_FragColor`、`vTextureCoord`、`uSampler`、`vColor` 和 `uTextureSize`。顶点源码可以是空字符串；会移动顶点的顶点源码会被拒绝，提示信息说明怎样改用 `customVertex`。

`uniforms` 就是你传入的那个对象。每一帧都读取它的值，里层的字段也一样，所以对 `filter.uniforms.center` 做缓动照常有效。没有值或值不合格的参数按 0 处理。

源码看到的内容与白鹭 5 相同：

- 单独一张位图、只有一个滤镜、没有 `padding` 时，边画边上色。这时 `vTextureCoord` 按整张图计算，向下为正，`uTextureSize` 是整张图的大小。对象只显示图集的一块时，0 到 1 指的是整张图集，不是这一块。拼图工具用 `createTextureView` 做出的图算作独立的一张。
- 其他情况（容器、形状、多个滤镜或有 `padding`）先画成一张图。`vTextureCoord` 在这张图上从 0 到 1，向上为正。
- 越过边缘时，沿用最边上的像素。两个像素之间按存储的颜色值混合，不按光照混合。材质写了 `filter: 'nearest'` 时保留清晰的像素块。

单独的文字和网格，按自己的图从 0 到 1 计算。语言说明列出了[哪些写法搬不过来](shader-language-2d.md)。

## 限制

- 一帧里“着色器加额外贴图”的组合最多 1,024 种。超出时游戏不画这一帧，由 `onWarning` 告知一次 `FRAME_SHADER_BUDGET`，然后继续运行。
- 滤镜是效果分组：一帧最多 32 个、最多嵌套四层，Host 要开 `effects: true`。
- 滤镜的结果按普通方式叠到背后的画面上。对象自己和里面内容的 `blendMode` 只在分组里起作用：`add` 不会加亮背后的画面；分组里只有一个 `multiply` 或 `erase` 的对象时，什么也看不到。
- 滤镜读得到的是对象的画面加上 `padding`。要读画布边缘以外的内容，也要给 `padding`。
- 按光混合颜色（`linear-srgb`）的游戏里，预乘颜色超过 alpha 的部分不会从一个滤镜传到下一个。
- 静态层这类保留下来的层，不接受读取 `time` 或 `screen` 的着色器，也不接受滤镜分组。它只画一次，所以 `update` 会等着色器编好；丢失上下文或设备之后，还会等可能与此有关的着色器逐个试完。如果抓帧时源码还没读好，会以 `WEBGL2_LAYER_NOT_READY` 或 `WEBGPU_LAYER_NOT_READY` 拒绝：先等 `shader.ready`，再抓帧。
- 点按检测不知道被移动过的角：仍按对象没有着色器时的样子判断。

## 帧与 Host

这一节写给实现 Host 的人。抓到的帧要么同时有 `shaders`、`shaderUses` 和 `shaderRows`，要么一个都没有；有着色器读取时间时还有 `time`。`shadersReading` 表示帧里有对象因为源码还没读好，画的是没有着色器的样子。

- `shaders[i]` 是 `SharedShader2D`：`text(target, part)` 给出 `glsl`、`wgsl` 或 `msl` 的程序，`report(host, finding)` 接收拒绝，`compiled(host)` 接收成功。
- `shaderUses[u]` 是一个着色器加上它各张额外贴图所在的页。带 `encoding: 'data'` 的页不解码。
- 带 `replaces` 的着色器用来替换那个 `id` 的着色器，切换前按同样的几种画法先编好。
- 一次绘制有 `shader: { use, row, local }`：`row` 是它在 `shaderRows` 里的第一个向量，`local` 把帧里的一个单位换算到设了材质的节点。
- 一个效果有 `shaders`：按顺序排列的滤镜，每个另有自己的 `padding`。

不认识这些字段的 Host 按没有它们来绘制。认识的 Host 实现 `prepareShaders2D(shaders)`，并且在程序还没编好、或已被拒绝时，按普通画法绘制对象。它从不在画帧时编译；设备丢失并恢复后会重新编译；着色器的第一帧就让设备丢失的，会被停用。同时有几个着色器第一次绘制时，逐个试出是哪一个。浏览器也会因为自己的原因收走上下文，有时接连两次，所以只有这一帧占住设备满一秒半（停不下来的循环就是这样）才丢一次就停用。否则要等它第二次成为唯一可能的原因才停用，中间只要第一帧画完过，就不再怀疑它。第一帧画完后两秒内设备丢失的，也按同样的办法算。在 WebGL2 上，几个一起编译时丢失设备的，恢复后改为逐个编译，再按同一规则停用其中的一个。
