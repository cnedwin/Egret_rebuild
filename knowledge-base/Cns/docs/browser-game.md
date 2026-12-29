# 一次调用启动页面里的游戏

[English](../../en/docs/browser-game.md) | 简体中文

`@egret/engine/web/game` 用一次调用在页面里启动一个 2D 游戏，并带有一个显示游戏开销的面板。想做一个完整的小游戏，输入、声音、文字和定时器都现成可用，请从 [`play`](play.md) 开始，它建立在这个入口之上。

初版[起步示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/starter/README.zh-CN.md)在无头 Chromium 中使用软件 WebGL2。Node 检查选项与统计面板，并用测试自己提供的浏览器 GPU 接口替身检查后端选择、WebGL2 上下文丢失和没有尺寸的容器元素；浏览器检查绘制、点击、按键、触摸、图片加载，以及 WebGPU 或其适配器不可用时回退到 WebGL2。

[启动器与绘图真机结果](starter-graphics-hardware.md)记录后续 Windows 与 Android 实测及其范围。

## 用法

```js
import { Sprite } from '@egret/engine';
import { createBrowserGame } from '@egret/engine/web/game';

const game = await createBrowserGame({
  canvas: document.querySelector('canvas'),
  width: 480, height: 270,          // 舞台大小，使用游戏自己的单位
  update(seconds) { hero.x += 60 * seconds; },
});
const hero = game.stage.addChild(game.scope.use(new Sprite()));
hero.graphics.beginFill(0x4a7bd0).drawRect(0, 0, 24, 24).endFill();
```

这就是一个完整的游戏：方块会移动。`await game.dispose()` 结束它。

## 先知道三件事

**调用一返回，循环就开始。** `createBrowserGame` 完成后的下一帧就会调用 `update`，之后每帧都调用，不管调用下面的代码还在等什么。接着去 `await` 文字或声音的游戏，这期间 `update` 已经在运行：写在更下面的 `let` 或 `const` 还不存在（`Cannot access 'state' before initialization`），这个错误会让循环停下。把 `update` 要读的东西都放在后面第一个 `await` 之前创建，或者等准备完成后自己启动循环：

```js
const game = await createBrowserGame({ canvas, width: 480, height: 270, autoStart: false, update });
const score = await game.createLabel({ text: '0' });   // 这时 update 还没有运行
const state = { score: 0 };
game.loop.start();
```

**引擎返回的对象不能再加东西。** `game`、文字标签、输入动作等引擎返回的对象都是冻结的：`label.centre = () => …` 会抛出 `Cannot add property centre, object is not extensible`。自己的数据放在自己的对象里，和它们并排存放，例如 `{ label, anchorX: 0.5 }`。

**错误信息的末尾是它的原因。** 让循环停下的错误会抛到控制台，或交给 `onError`。信息从外向内读：`CLOCK_CALLBACK_FAILED: … Cause: DISPLAY_VALUE_INVALID: … Cause: RangeError: x was given NaN`，最后一段就是最先出错的地方。`error.code` 是最外层的代码，`error.cause` 是里面的下一个错误。

游戏的其余部分：`animate` 以链式写法移动和淡入淡出显示对象（`import { animate } from '@egret/engine'`，然后 `animate(game.engine, game.scope, sprite).to({ x: 100, alpha: 0 }, 0.3, 'quadOut').start()`；见 [API 参考](api-reference.md)），[2D 相机](camera-2d.md)负责跟随、缩放和震屏，[游戏工具包](game-kit.md)有输入动作、音效、随机数和存档，[音频](audio.md)负责播放和混音，[Graphics](graphics.md) 绘制图形，另有[粒子](particles.md)和 [2D 物理](physics-2d.md)。

## 这次调用创建了什么

| 部分 | 在 game 上 | 创建方式 |
| --- | --- | --- |
| 负责绘制的 Host | `game.backend` 为 `'webgpu'` 或 `'webgl2'` | `createSharedWebGPUHost` 或 `createSharedWebGL2Host`，只加载被选中那个的模块 |
| Engine 和它的舞台 | `game.engine`、`game.stage` | `createEngineForProfile({ host }, SHARED_FRAME_PROFILE_2D)` |
| 存放游戏所创建对象的作用域 | `game.scope` | `engine.createScope()` |
| 显示对象上的触摸、鼠标和笔 | `game.pointer` | `createBrowserPointerInput`，见[指针输入](multi-pointer-input.md) |
| 键盘 | `game.keyboard` | `createBrowserKeyboardInput`，见[键盘输入](keyboard-focus-input.md) |
| 悬停和鼠标滚轮（如果要求） | `game.hover` | `createBrowserHoverInput`，见[悬停输入](pointer-hover.md)；滚动控件的 `wheel` 用它 |
| 帧循环 | `game.loop` | `createBrowserFrameLoop`，见[帧循环](frame-loop.md) |
| 面板（如果要求） | `game.stats` | `createBrowserStatsPanel`，见下文 |

`await game.loadTexture(url)` 加载图片并给出其纹理的租约，可用于 `new Bitmap(lease)` 或 `graphics.beginBitmapFill(lease)`；租约属于 `game.scope`，同一地址加载两次得到同一张纹理。图片是什么格式看字节，不看文件名：PNG 见下文；JPEG、WebP、GIF 和 AVIF 由浏览器解码；KTX2 需要 [`ktx2` 选项](compressed-textures-2d.md)。上述格式之外的源素材请使用[内容构建](content-build-pipeline.md)。`game.host` 是 Host，可读取它的状态。

**各种 PNG。** `game.loadTexture(url)` 和 [Play](play.md) 的 `game.image(url)` 能显示任何完好的 PNG：带调色板的、灰度的或彩色的、指定了一种透明色的、每通道 1 到 16 位的、隔行的，以及带色彩配置、文字、内容凭证（`caBX`）或其他块的。颜色与同一浏览器里 `<img>` 显示的相同，因此白鹭 5 游戏的美术保持原样。动图 PNG 只显示第一帧。加载图片不会验证内容凭证。

不带这些块的 8 位 RGB 和 RGBA 走[严格 PNG 解码](浏览器PNG纹理Provider契约.md)，校验和由浏览器核对；其余的由浏览器解码。过大的 PNG 在解码之前就以 `WEB_PNG_INPUT_LIMIT` 拒绝：文件超过 8 MiB 或 1,024 个块，或者文件头写明的图片任一边超过 4,096 像素。损坏的 PNG 也会拒绝：文件截断、结尾之后还有内容、缺少 `IHDR`、`IDAT` 或 `IEND`、校验和不对，以 `WEB_PNG_STRUCTURE_INVALID` 拒绝；由浏览器发现损坏时，以 `WEB_PNG_DECODE_FAILED` 拒绝。资源清单和直接调用的严格 provider 仍然只读 8 位 RGB 和 RGBA。

2026-12-23，在 Mac 上的无头 Edge 159 中，游戏加载了白鹭 5 游戏的 13,707 张不同的 PNG，其中 12,526 张属于以前会被拒绝的种类。对照的是白鹭 5 做出的纹理，即把 `<img>` 预乘透明度后交给 WebGL：13,677 张完全相同；30 张带色彩配置或 gamma 的图，有些半透明像素相差 255 分之 1。`examples/play/verify-png-kinds.mjs` 用 22 种图在 WebGL2 和 WebGPU 上重复这一对照，并比较屏幕上的画面。没有在 Safari、Firefox 和手机上运行。

**有界图片准入。** 单个游戏最多同时接纳四个不同的图片操作（网络读取、编码字节检查、解码及退休）。额外最多 256 个等待操作，按照 FIFO 次序进入，不提前发出网络请求或占用已解码图片额度。所属资源取得操作取消时，尚在等待的操作会被移除；游戏 Scope 释放也取消剩余等待工作。进行中的操作取消后仍保留占用，直到其原始网络/解码工作实际结束，不能因取消提前退还原生工作额度。等待队列已满时，新请求的资源失败原因是 `WEB_PNG_JOB_LIMIT`（指出等待队列上限）。既有单图编码／解码限制、严格资源／manifest provider 的独立准入机制保持不变。普通头像组可直接 `await Promise.all(urls.map(url => game.loadTexture(url)))`，无需应用自己实现四并发节流，但仍受有限队列及资源限制约束。

`tests/web/browser-game.test.mjs` 中的队列回归通过公开 BrowserGame API 暂时扣住真实回环 HTTP 响应：第五、第六次请求只有在前面的占用释放后进入，等待上限明确，释放游戏时尚未进入的请求不会发出。该受控宿主验证准入和生命周期，不证明原生解码像素或浏览器性能基线。

**代码画出的贴图。** `await game.textureFromCanvas(canvas)` 给出画布此刻内容的纹理租约——开局画好的粒子光点、木屑、位图字体页都可以；`await game.textureFromPixels(width, height, pixels)` 给出 RGBA 字节的纹理租约，行从上到下，alpha 未预乘，与 `ImageData` 相同。每次调用都是一张独立的纹理，租约属于 `game.scope`，租约结束时纹理随之结束；之后的纹理沿用已结束纹理的资源 ID，因此 Engine 保留的 ID 不会多于同时存在的纹理。WebGL 画的画布会先复制到一张 2D 画布上再读。单边最多 4,096 像素；更大的图请用 [`@egret/engine/web/kit` 的 `textureFromCanvas`](browser-images.md)，它会等比缩小，给出的是纹理本身而不是租约。

**文本。** `const label = await game.createLabel({ text: '金币 0', fontSize: 14, color: 0xf0c030, locale: 'zh' })` 创建一行文本；把 `label.display` 加到舞台上并定位，之后文字变化时设置 `label.text`。新文字准备好后才画出来，在此之前保留旧文字；`await label.ready` 可以等它完成。可以同时创建或修改任意多个 label：它们每次画两个，其余排队；正在绘制时文字又变了的 label，接着画最新的文字。`ready` 之后，`label.display.width` 和 `.height` 就是文字的大小，所以 `label.display.x = centre - label.display.width / 2` 可以让它居中。字体用页面自己的：系统字体族，或页面已加载的字体。label 默认属于 `game.scope`，`scope` 可以指定别的：在 UI 叶子内容的 `prepare` 里写 `game.createLabel({ text: '声音', scope: context.scope })`，得到的 label 就能放进这个叶子，并随那个 scope 一起结束。第一个 label 会加载页面的文本光栅化器，所以 import map 需要 `@egret/engine/text`、`@egret/engine/web/text` 和 `@egret/runtime/text`。

**很多短标签。** `createLabel` 的每个 label 都是一张独立纹理，显示期间还占着文本缓存里的一个位置。缓存最多容纳 64 段不同的文字、128 个 label 和 16 MiB 的文字图片（每像素四字节），所以一百个字签就会超出这些上限。`await game.createAtlasLabel({ text: '仵作' })` 接受同样的选项，摆放方式也一样：`label.display` 是一个精灵，`label.bounds` 是文字的框（`label.display.x = centre - label.bounds.width / 2`），`text`、`set`、`ready`、`setRasterActive` 和 `dispose` 与上面相同。它的文字由同一个缓存画出，再复制到一张页上，与同时画出的文字共用这张页，缓存里的位置当即归还。2026 年 11 月 26 日在无头 Chromium 里，100 段不同的两字文字全部画出，只用到一张页；换成 `createLabel` 的 label，有 13 段没有画出来，而且没有任何提示。[play](play.md) 的 `game.text` 就用这种方式画字。共用的页达到 16 张时，所有 label 的文字会重新打包到尽量少的页上。放到页上的文字沿用已结束文字的资源 ID，因此 Engine 保留的 ID 不会多于同时显示的文字。等同时画的 label 都交出文字后才做成一张页，最多等四分之一秒。

**限宽标签和明确的候选字体。** `createParagraphLabel` 使用原生 Paragraph，不再由游戏把若干测算出来的短标签拼在一起。传入以舞台单位计量的换行宽度 `width`，以及可选的行高 `lineHeight`、对齐 `textAlign` 和最大行数 `maxLines`。现有 Canvas 段落提供者按实际字体测量和换行，包括中、日、英文的断行规则；限制行数时使用它的固定省略号。等待 `label.ready` 后，`label.metrics` 是已提交的段落度量（包括各行和有行数上限时的 `truncated`），`label.bounds` 是逻辑宽高。新请求准备期间旧图和旧度量一起保留；修改之后重新读取 `ready`，被下一请求取代的 Promise 以 `PARAGRAPH_STALE` 拒绝。用 `set({ maxLines: undefined })` 取消行数限制。标签持有同一个原生 Paragraph 显示对象，使用本游戏的段落缓存，随指定 scope（默认为 game.scope）结束。它支持现有 Canvas 段落提供者的左到右、普通字重样式；其他文字排版或丰富字体样式请配置其他段落提供者。不会增加 HTML 文字控件。三种标签都接受以舞台单位表示的 `shadow: { color, alpha, offsetX, offsetY, blur }`，按游戏的像素比绘制；`set({ shadow: undefined })` 会去掉阴影。见[段落中的链接与阴影](paragraph-links-and-shadows.md#浏览器游戏的标签)。

```js
const description = await game.createParagraphLabel({
  text: 'Choose a charm · 选择法宝', width: 180, fontSize: 14,
  fontFamilies: ['Noto Sans SC', 'Arial', 'sans-serif'], locale: 'zh', maxLines: 2
});
game.stage.addChild(description.display);
await description.ready;
description.set({ width: 120 });
await description.ready;
```

每个候选项是一个字体名称，而非 CSS 表达式；使用有顺序的 `fontFamilies` 数组或者单名称 `fontFamily`，不可同时提供两者。`createLabel`、`createAtlasLabel` 的 `fontFamily` 则是 CSS 字体族列表，例如 `'Georgia, "Times New Roman", serif'`：其中的字体名称按画布的要求加上引号，`sans-serif` 这样的通用字体族仍是浏览器自己的字体；不含逗号的单个名称和以前一样就是那一个字体族。字体选择依赖浏览器实际字体系统；不证明字形覆盖情况，也不代替应用加载字体。采用本方式时浏览器 import map 增加 `@egret/engine/paragraph` 和 `@egret/runtime/paragraph`；首次请求段落标签才加载提供者和缓存。

**变动数字不用重做字体纹理。** 初始化时生成一张固定字宽、可复用的字形图页，然后使用常规[位图字体](bitmap-font.md)。在选中的浏览器字体中测量每个字形，绘制一次白色填充、可选描边，并留透明边距。允许 1～64 个互异的 Unicode 码点、1～128 像素的字号，及可选的 `fontFamilies` 候选名单、`fontWeight`、`italic`、`strokeWidth` 和 `strokeColor`；重复字符或超限图页会被拒绝。独立码点适合数字、计时器和短符号，不用于需要上下文整形的文字。返回的 `font` 与 `pages` 可直接传给 `createBitmapText`。更新文字时只构建原有位图文字的网格几何，不需要重新光栅化字体或创建新的字体纹理；多个计数器共用这一不可变图页。图页归指定 scope（默认 game.scope）所有，先结束全部借用它的位图文字，再通过 `dispose()` 释放字体或结束其 scope。位图文字的颜色也会乘到描边上。像素字号是图页分辨率，可将显示节点缩放到需要的舞台尺寸。

```js
import { createBitmapText } from '@egret/engine/bitmapfont';
const counters = await game.createGlyphFont({
  characters: '0123456789:/+-', fontFamilies: ['Arial', 'sans-serif'],
  fontSize: 32, fontWeight: 700, strokeWidth: 1, strokeColor: 0x182238
});
const score = game.scope.use(createBitmapText({ ...counters, text: '0/100' }));
score.display.scaleX = score.display.scaleY = 0.5;
game.stage.addChild(score.display);
score.text = '37/100'; // 使用同一张图页
```

使用本能力时 import map 需要 `@egret/engine/bitmapfont`。公共控制测试 `tests/web/browser-game-text.test.mjs` 验证基于度量的换行与省略、候选名单顺序、归属及请求切换、原有字面字体名称，以及 120 次数字更新没有增加字体光栅化。它验证行为和资源生命周期，不等同于实际字体覆盖或真实设备帧率的验证。

**label 随它的显示对象一起结束。** label 的 `display` 被销毁，或者从某个父节点上取下后那个父节点被销毁，这个 label 会在下一帧结束，归还它在文本缓存里的位置。显示对象与父节点属于不同的 scope 时，父节点销毁只会把它取下，不会销毁它；这里处理的就是这种情况。`game.getLabelStatus()` 会先结束这样的 label 再计数。一个父节点下的 500 个 label 被移除后，缓存里不再有任何 label 的位置，只剩它为复用保留的 31 个光栅。

**一帧的图片。** 一帧最多从图片里取 4,096 个不同的矩形，这些图片合计不超过 1 GiB。显卡同时留多少张由引擎决定：画过的图留在显存里，不再重复上传；放不下的图用一半大小画，或者略过，其余内容照画（见[2D 纹理怎么管](2d-textures.md)）。`await game.prepareTextures(textures)` 让图片在被画之前就位，`await game.createWritableTexture(width, height)` 给出可以局部改写的纹理，`game.host.getTextureStatus?.()` 说明显存用在哪里。一帧要新上传的图片超过 64 MiB 时，最多等 250 毫秒，期间上一帧留在屏幕上，`game.drawFrame(frame)` 返回 `undefined`。给了 `onWarning` 时，设备放不下会收到 `TEXTURE_MEMORY_SHORT`。`game.getFrameUsage()` 给出上一帧用到的量：`pages`、`regions`、`imageBytes`、`limits`，以及 `refusedFrames`。超出上限的帧不画，循环照常继续：屏幕上保留上一帧，直到有一帧放得下。给了 `onWarning` 时：
- 一帧用到某项上限的五分之四时，告知 `FRAME_IMAGES_NEAR_LIMIT`；
- 有帧因图片超限没画时，告知 `FRAME_IMAGE_BUDGET`；
- 遮罩等[渲染效果](filters.md#一帧能画多少组)超过 32 个，或嵌套超过 4 层的帧同样不画，告知 `FRAME_EFFECT_BUDGET`，也计入 `refusedFrames`；
- `FRAME_SHADER_BUDGET` 涉及两种上限。一帧内着色器与附加纹理的组合超过 1,024 种时，引擎跳过这一帧并计入 `refusedFrames`。如果一帧内需要复制屏幕超过 16 次，引擎仍会画出该帧，后续读取使用各自分组最近的一份副本。
- 形状太多的帧同样不画，告知 `FRAME_BUDGET_EXCEEDED`，也计入 `refusedFrames`：超过 65,536 个三角形、节点或命令，4,096 个不同的图形，或 256 种材质；形状外面套的裁剪框太多，一帧裁不完；或者效果覆盖的面积太大，需要超过 64 MiB 的像素。告警的 `cause` 说明是哪一项。Host 暂时没有空位，或者设备内存不足的帧会跳过，在后面的一拍画出。7.4.0 及以前被拒绝的帧会让循环停住；仍想停住的游戏，可以在 `onWarning` 里自己停；
- label 占用文本缓存的五分之四时，告知 `LABEL_CACHE_NEAR_LIMIT`；
- 有 label 的文字画不出来时，告知 `LABEL_NOT_DRAWN`；
- `play` 的 `update` 在最近 60 帧里每帧都新建文字、形状或精灵时，告知 `PLAY_MADE_EVERY_FRAME`：这些应当建一次，之后只修改；
- `backend: 'auto'` 时，浏览器有 WebGPU 但用不了，因而改用 WebGL2 绘制，告知 `BACKEND_FALLBACK`（见 [`'auto'` 怎样选择](#auto-怎样选择)）；
- [自定义着色器](custom-shaders-2d.md)写错了，用它的对象改按没有着色器的样子绘制时，告知 `SHADER2D_COMPILE_FAILED`。

每种告警只在开始时告知一次，不会每帧都告知，引擎也不往控制台写任何东西。游戏自己写循环时，可以用 `game.drawFrame(frame)` 按同样的方式画一帧。

**给工具的告警。** 页面的 `globalThis.__egretAgent` 上有 `warning(warning)` 函数时，无论游戏有没有给 `onWarning`，每条告警也会告诉它。`tools/verify-game.mjs` 在游戏启动前放上这个对象，并在报告的 `engineWarnings` 里列出收到的告警，这样智能体能看到接近上限的帧、每帧新建的文字这类游戏自己没有要求告知的问题。这个函数抛出的错误属于工具自己，不会再告知。

**给工具的 insets 和控件。** 页面的 `globalThis.__egretAgent` 上有 `insets`（`{ top, right, bottom, left }`，单位是窗口的 CSS 像素）时，除非游戏自己给了 `insets`，游戏会用它代替页面自己的值作为窗口的安全区 insets。无头浏览器没有刘海，`tools/verify-screens.mjs` 就是这样代替刘海的。`play` 游戏还会大约每秒四次调用这个对象的 `controls(controls, { safe, canvas })`，传入每个正在显示、接受点击的节点：它的名字和它在页面上的矩形，单位是 CSS 像素。盖满整块画布的节点（例如模态视图的遮罩）不传入，被它盖住的节点也不传入。`safe` 和 `canvas` 也是页面上的矩形。这两个函数抛出的错误都属于工具自己。

**画布适配。** 给了 `fit` 之后，游戏会把画布居中放在它的元素里，并在该元素大小变化时重新调整。这个元素需要有自己的大小：高度由画布撑开的元素没有可适配的尺寸。`'cover'` 时画布比元素大，元素应当隐藏溢出的部分。`'cover'` 和 `'stretch'` 时舞台保持自己单位的宽高。`'contain'`、`'expand'` 和白鹭 5 的 fixed 模式下，舞台跟随[屏幕适配的结果](screen-fit.md)：`game.screen` 是当前结果，`game.onScreenChange(listener)` 在结果变化时通知，舞台在高窗口时换成竖版尺寸，`'expand'` 和 fixed 模式下铺满元素。`wholeScale: true` 时每个单位是整数个设备像素，适合像素风。写了 `orientation` 时，只为一个方向做的游戏在拿反的手机上会[转 90 度显示](screen-fit.md#只为一个方向做的游戏)。任何模式下指针位置都跟随画布。元素没有尺寸时（它或某个祖先元素被隐藏，或者尚未完成布局），任何模式下画布都保持原样，等元素重新有了尺寸再适配。
`game.frame` 是循环绘制的那一帧；`game.toStage(clientX, clientY)` 把页面上的位置（页面的指针事件给出的坐标）换算成舞台上的位置。

**触控区。** 手指大约需要 44 个 CSS 像素。`game.unitsPerCssPixel` 是按画布当前显示大小，一个 CSS 像素等于多少舞台单位；`game.padHitArea(node, cssPixels = 44)` 给节点一个至少这么大的点击区域，以它画出的内容为中心，且不小于画出的内容，所以手机上缩小显示的画布里，一个 20 单位的图标也容易按到。祖先节点缩放、镜像或旋转时，点击区域仍覆盖所需的 CSS 正方形。修改节点或祖先的变换、绘制边界或画布尺寸后，请重新调用。如果变换把图标压成一条线或一个点，屏幕上就没有二维点击区域。

## 选项

| 选项 | 含义 | 省略时 |
| --- | --- | --- |
| `canvas` | 用来绘制的画布。它在屏幕上的大小由页面决定 | 必填 |
| `width`、`height` | 舞台大小，使用游戏自己的单位：大于 0 的整数 | 必填 |
| `backend` | `'auto'`、`'webgpu'` 或 `'webgl2'` | `'auto'` |
| `pixelRatio` | 画布自身宽度的每个单位对应多少画布像素 | 设备的像素比，最多 2；`wholeScale` 时为 1，且不接受其他值 |
| `clearColor`、`clearAlpha` | 每帧先清成什么颜色 | `0x000000` 和 1 |
| `update(seconds)` | 游戏的一步，在每帧之前调用 | 没有这一步 |
| `onWarning(warning)` | 告知接近图片上限的帧、图片、效果或形状超限而没画的帧、接近文本缓存上限的 label、没画出来的文字，以及 `'auto'` 时用不了的 WebGPU：`{ code, message, usage?, cause? }` | 不告知 |
| `onError(error)` | 循环被什么停下时收到通知；Engine 只能上报的错误也会通知，例如点击的监听函数抛错并因此结束了指针输入，或 `onContextChange` 的监听函数抛错 | 失败会抛出或上报给页面，在控制台能看到 |
| `pointer`、`keyboard` | 给 `false` 则不创建该输入 | 两者都创建 |
| `hover` | 给 `true` 则创建悬停和滚轮输入，即 `game.hover`；只有这时才加载它的模块 | 不创建悬停输入 |
| `inputMaxNodes` | 指针和悬停输入为找出接触点下的对象最多访问的显示节点数，1 到 65,536，即它们的 `maxNodes`。超过时这次接触会被报告且不到达任何对象，输入继续工作 | 65,536 |
| `stats` | 给 `true` 则显示面板 | 没有面板 |
| `fit`、`fitTo` | 画布怎样填充一个元素：`'contain'` 完整放入，`'cover'` 盖满，`'stretch'` 拉伸成它的形状，`'expand'` 用围绕设计区域延伸的舞台铺满它，或按白鹭 5 的 `'fixedWidth'`、`'fixedHeight'`、`'fixedNarrow'`、`'fixedWide'`。`fitTo` 就是那个元素 | `'none'`，以及画布的父元素 |
| `portrait`、`insets` | 在 `'none'`、`'cover'`、`'stretch'` 以外的模式下：元素高大于宽时的舞台大小，以及挡住边缘的部分（CSS 像素）。见[把舞台适配到屏幕](screen-fit.md) | `width` × `height`，以及页面的 `safe-area-inset` 值 |
| `orientation` | 在 `'none'` 以外的模式下，只为一个方向做的游戏写 `'landscape'` 或 `'portrait'`。手机拿反时，画面转 90 度；用鼠标时不转，放在元素中间。见[只为一个方向做的游戏](screen-fit.md#只为一个方向做的游戏) | `'any'` |
| `wholeScale` | 同样的模式下：每个单位是整数个设备像素，画布按每单位一个像素绘制并清晰放大，其余部分是黑边 | `false` |
| `autoStart` | 给 `false` 则由 `game.loop.start()` 启动循环 | 循环立即启动 |
| `frameRate` | 每秒最多走几步、画几帧，10 到 1000，引擎 7.5.0 起提供；之后用 `game.frameRate` 读取和修改。见[帧循环](frame-loop.md#限制帧率) | 屏幕的每一帧 |

无效的选项在创建任何东西之前就以 `BROWSER_GAME_OPTIONS_INVALID` 被拒绝。

### `'auto'` 怎样选择

游戏先用 `navigator.gpu` 请求适配器并创建临时设备，在绑定画布前按 2D Host 的要求检查设备上限。如果某项上限缺失、读取时抛错、数值无效或低于要求，游戏会释放临时设备，用同一张画布启动 WebGL2。检查通过时也会释放临时设备，再由 WebGPU Host 创建并检查自己的设备。两次创建都会向适配器申请它提供的每个块压缩特性（`texture-compression-astc`、`-bc` 和 `-etc2`），供 [2D 压缩纹理](compressed-textures-2d.md)使用，所以 Host 无法创建的设备在画布交给 WebGPU 之前就能发现。询问最多等三秒，所以请求一直没有结果的页面（某些内嵌网页视图就是这样）会用 WebGL2 启动，而不是一直等下去。之后 WebGPU Host 如果在取得画布之前失败（浏览器的画布格式不是它能绘制的格式，或者画布没有给它上下文），画布同样留给 WebGL2。

浏览器有 WebGPU 却因上述原因用不了时（读取 `navigator.gpu` 抛错、适配器或设备被拒绝或没有及时给出、临时设备未通过上限检查，或者 Host 在取得画布之前失败），`onWarning` 会在游戏创建时收到一次 `BACKEND_FALLBACK`，`cause` 是出错的原因，`game.backend` 为 `'webgl2'`。没有 `navigator.gpu` 或没有适配器的页面不会收到告警。等待的时间以及回退前那次 WebGPU Host 的尝试都计入 `game.getStartupTiming().backendSelectMs`。

Host 已经取得画布之后的 WebGPU 失败（它自己的设备、限制或管线）仍然以 Host 的错误使这次调用失败，因为那个画布已经不能再交给 WebGL2。`backend: 'webgpu'` 不事先询问，也不回退：失败就是这次调用的失败。没有适配器的环境（例如无头浏览器）里，浏览器在被询问时可能自己往控制台写一条 "No available adapters."，这不是页面的错误。凡是"有控制台错误就不过"的验收，请显式给 `backend: 'webgl2'`。

### 上下文或设备丢失

浏览器可能收回游戏的 WebGL2 上下文或 WebGPU 设备：驱动重置、GPU 进程重启或手机内存不足时都会这样。WebGL2 Host 在浏览器归还上下文后恢复它。游戏的 WebGPU Host 会自己创建新设备：设备归游戏所有，只要页面有恢复所需读取的 `GPUDevice` 接口（所有支持 WebGPU 的浏览器都有），Host 就以[自动恢复](resource-recovery-contract.md#稳定-host-与代次恢复)创建。

在此期间循环照常继续。时间、`update` 和输入照常推进，不绘制任何东西；在 Host 恢复之前，浏览器可能把画布显示为空白。`onFrameTiming` 把这样的一轮报告为 `retained`，把丢失发生时正在绘制的那一帧报告为 `refused`，且不报错。恢复后的第一帧完整绘制，图片从 Engine 保留的副本重新上传，`renderMode: 'on-demand'` 也是如此。在 WebGL2 上，指针和悬停输入从丢失起一直等到这一帧：指针适配器替 Host 暂停输入，悬停适配器让悬停中的对象以原因 `viewport` 离开并丢弃事件，游戏在恢复后的上下文上画出这一帧后结束这两种等待。应用自己用 `setInteractive(false)` 暂停的输入保持暂停。保留的图层会失效，见[下文](#保留在-gpu-中的背景显式启用)。没能恢复的丢失（WebGL2 Host 的恢复期限已过，或 WebGPU Host 唯一一次重建设备的尝试失败）会作为下一帧的失败告知 `onError`，并停止循环。

**玩家离开过的页面。** Host 等待丢失的上下文或设备十秒，WebGL2 Host 等待 GPU 完成一帧三十秒，超过才放弃，游戏随之停止。只有页面在运行且可见的时间才算数。玩家切到别的应用，或电脑休眠，无论多久，回来后游戏都接着运行。

`game.onContextChange(listener)` 告知这两端：游戏的循环或要求游戏绘制的一帧最先发现上下文或设备已经不在时告知 `'lost'`；游戏在 Host 重新建立的上下文或设备上画出第一帧后告知 `'restored'`，此时指针和悬停输入已经恢复。游戏还没发现就已结束的丢失随恢复一起告知，`'lost'` 紧接在 `'restored'` 之前。此时保留的图层已经失效，放置它们的游戏就在这里重新烘焙。调用返回移除这个监听函数的函数，监听函数随游戏结束。抛错的监听函数会告知 `onError` 或页面，其他监听函数和游戏照常继续。`onError` 本身也抛错时，两个错误都会上报给页面。

## 面板

```text
webgl2
fps 60.0  longest 17.1 ms
commands 6  draws 2  triangles 12
geometries 0  pages 0
pending 0  drawn 1204  skipped 3
```

| 行 | 显示 |
| --- | --- |
| `fps`、`longest` | 自上次刷新文字以来，显示器每秒的帧数，以及相邻两帧之间最长的间隔 |
| `commands`、`triangles` | 最近绘制的一帧包含什么：绘制命令数，以及它们画出的三角形数。一个矩形或一张图片是两个三角形 |
| `draws` | Host 为最近一帧实际发出的绘制调用次数，来自 `host.getFrameDrawCalls()`：各个合批、每个效果各一遍、再加一次把帧复制到画布。合批会让它小于 `commands` |
| `geometries`、`pages` | 该帧中不同的网格几何体数和不同的图片数 |
| `pending` | Host 持有的尚未完成的帧数 |
| `drawn`、`skipped` | 循环已绘制的帧数，以及因 Host 已持有两帧而跳过的帧数 |

- **命令数不是绘制调用次数。** Host 会把同一图片、同一材质上连续的命令合成一次绘制。`commands` 是 Engine 要求画的内容，`draws` 才是 Host 实际发出的绘制次数。
- 文字每秒刷新两次。面板盖在画布左上角，不接收指针：它下面的内容仍然可以点击。
- `game.stats.snapshot()` 把同样的数字交给程序。

不用 `createBrowserGame` 时，自己创建面板，并在显示器的每一帧告诉它一次：

```js
import { createBrowserStatsPanel } from '@egret/engine/web/game';
const panel = createBrowserStatsPanel({ canvas, label: 'my game' });
// 在游戏的每一步里：
panel.sample({ frame: lastDrawnFrame, pendingFrames: host.getStatus().pendingFrames, ...loop.snapshot() });
```

## 游戏用不下去的时候

这次调用创建的每样东西，都是各个独立入口创建的那一样。需要自定上限的 Host、读回、多个作用域或自己的循环的游戏，按[该引哪个入口](entry-points.md)所列自己创建这些对象，不使用本入口。Engine 的其他部分都不依赖它。

在没有打包工具的页面里，import map 需要 `@egret/engine/web/game` 以及它加载的内容：复制[起步示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/starter/index.html)的 import map。

## 保留在 GPU 中的背景（显式启用）

向 `createBrowserGame` 或 `play` 传入 `staticLayers: true`。游戏无论使用 WebGL2 还是 WebGPU，都会提供 `game.staticLayers`（Play 中是 `game.browser.staticLayers`）。未启用时该能力不存在，可继续使用普通绘制路径。在 WebGL2 上，这里使用宿主实际的[缓存图层目标](webgl2-executor-contract.md#可缓存的-2d-图层)。在 WebGPU 上，游戏以 `enableLayers` 创建宿主，宿主保留[同样的图层](shared-render-profile-contract.md#保留图层)。两者都不是 CPU 画布缓存，也不会在每次放置时重新上传纹理。

使用 Engine 捕获地图块或静态绘制组，透明清屏且不包含动态人物。宿主只接收其契约允许的图层绘制内容。例如在初始 setup 阶段，舞台上只有隔离的背景时：

```js
const cache = game.browser.staticLayers; // Play: staticLayers: true
if (cache) {
  const layer = cache.createLayer();
  const source = game.engine.captureSharedFrame({
    width: 128, height: 64, clearColor: 0, clearAlpha: 0,
    outputAlpha: 'premultiplied'
  });
  await layer.update(source);
  // 就绪以后才把背景源的显示节点从实时舞台移走。
  game.world.removeChild(backgroundSource);
  cache.setPlacements([{ layer, x: 0, y: 0, width: 128, height: 64 }]);
}
```

合成按数组的绘制顺序进行，**在所有普通舞台绘制之前**，使用舞台坐标。角色、需要交错遮挡的物件、界面和命中区域仍在普通显示树中。缓存图层不是触控对象，不会自动跟随镜头或世界变换。移动镜头时只改放置位置；地图块变化时，用新的真实捕获更新这个块，等待 `layer.update` 完成后重新调用 `setPlacements`（即使位置没变也要调用）。新版本准备好前仍保留原有就绪纹理。设置放置时复制坐标和效果，检查图层属于本缓存且已就绪，并唤醒按需绘制的 Play。效果、颜色混合、裁剪、尺寸、放置数量及内存限制沿用宿主契约；使用效果需要开启游戏的 effects 选项。

释放图层前将其从放置列表清除。原生上下文或设备丢失后，图层变为 stale，游戏不再绘制它：下一帧把它的放置移出放置列表并改变 `revision`，游戏在没有这个图层的情况下继续绘制。在 `game.onContextChange` 告知 `'restored'` 之后，或等待 `cache.whenReady()` 之后，用保留的源配方重新烘焙并再次放置。游戏结束时关闭宿主并释放其缓存图层。本接入不自动捕获子树，不支持任意前后交错合成或局部帧缓冲重绘。

公开验证程序 `node tools/verify-play-static-layers.mjs <playwright-root> <chrome> <new-output>` 比较初始画面、移动和局部更新后的直接与缓存像素；受控浏览器游戏测试还比较每帧普通绘制指令与上传字节。这些都是限定范围的验收，不等于手机帧率测试。

## 帧循环与宿主分别观测

`createBrowserGame({ ..., onFrameTiming })` 转发[帧循环 CPU 计时](frame-loop.md)样本，并区分 SDK 已提交的 `submitted` 与内容超限而未绘制的 `refused`；其他结果名称不变。按需保留帧时仿真和时钟仍推进。传入 `measureSharedFrames: true` 可启用已有的有界 WebGL2 宿主阶段计时；将 `game.host` 缩窄为 WebGL2 宿主后读取 `getSharedFrameTiming()`。该报告含原生阶段和提交序号，包括提交、栅栏轮询和退役，不能解释为 GPU 执行耗时。WebGPU 不提供这个 WebGL2 专用报告。诊断选项不改变宿主准入、画质、更新频率或绘制策略。观察者应简短同步、保留有限记录。浏览器合成调度及真实呈现需单独追踪。

**一帧里重建了多少界面？** 给 `createBrowserGame`、`play` 或 `createWorld3DOverlay` 设置 `measureSharedFrames: true`。WebGL2 和 WebGPU 都会在 `onFrameTiming` 的已提交样本中附上冻结的 `preparation`。保留上一帧等其他结果省略该字段。手动绘制时，`game.getFrameUsage().preparation` 记录上次提交成功的统计。首次成功提交前或未启用采样时没有该字段。

- `cacheHits` 和 `cacheMisses` 按每条绘制指令统计几何复用决策。一次未命中只计一个原因。匹配记录可能因连续变化已丢弃几何数据（`cacheMissDynamic`），也可能无法在剩余预算内重放（`cacheMissBudget`）。找不到匹配时按顺序检查预测位置，分别统计没有可用记录（`cacheMissAbsent`）、变换不同（`cacheMissTransform`）、裁剪不同（`cacheMissClip`）、纹理或填充等其他输入不同（`cacheMissChanged`）。插入一条指令也会使预测位置错位，不能用这些数字认定具体哪个节点发生了变化。
- `rebuiltVertices` 只计新生成的顶点行，排除直接复制的行。`batches` 统计绘制计划中的批次，包括单条指令形成的批次。`reusedBatches` 统计复用的多指令批缓冲区，允许部分行更新。统计范围为 CPU 准备阶段，排除图层烘焙、效果通路和画面呈现。GPU 执行耗时需单独测量。
- 底层共享宿主也提供 `const read = host.observeSharedPreparation?.()`。调用后采样持续到该宿主释放。`read?.()` 在有数据时返回最近完成的普通绘制批次计划统计，后续提交仍可能失败。需要归因到成功提交的帧时，应以浏览器游戏的计时结果为准。

**WebGL2 提交队列。** 自动循环默认允许两帧等待完成。设置 `webgl2MaxPendingFrames: 1` 后，上一帧使用的绘制目标可用时再绘制，逻辑更新照常进行。画面更新可能延后，取决于上一帧何时完成，快速重绘时可避免额外分配绘制目标。按需绘制的 World3D 叠加层自动使用此设置。WebGPU 与手动绘制不受影响。

**WebKit 保留帧呈现。** WebKit 浏览器上的 WebGL2 按需绘制（含 Play 及透明 World3D 叠加层）请求 `preserveDrawingBuffer: true`。在 Windows Playwright WebKit 样本中，采用原有丢弃缓冲属性时，即使 SDK 接受一次提交、GL 无错误，浏览器也仍显示上一帧。保留缓冲后，首帧及稍后异步图片就绪的变化无需额外绘制即可显示；静止回合仍不提交。连续绘制仍使用原有丢弃缓冲属性；WebGPU 和非 WebKit 浏览器保持不变。保留缓冲可能有额外显存／带宽开销；这项截图回归未测量 iPhone 真机性能。底层宿主仍遵循[显式属性契约](webgl2-executor-contract.md)。

**WebKit 稳定转屏呈现。** 同一浏览器样本中，调整可见 WebGL2 backing 尺寸后，即使后续帧成功提交，画布仍持续空白。WebKit 里的 BrowserGame、Play 和透明 2D 叠加层无论哪种绘制模式，都保留首次准入的可见 backing，而 fit、portrait、输入和工作纹理仍随当前逻辑帧变化。尺寸不同时复用原有 GPU resolve，遵循所选混合空间，不增加绘制通路或 CPU 读回。CSS 根据当前屏幕尺寸缩放；长宽比或尺寸变化很大时，原 backing 可能限制最终清晰度，直至新游戏建立新 backing。按需模式仍仅提交变化帧。底层宿主默认直接缩放，可显式选择稳定缩放但不能同时启用精确尺寸读回。

`createBrowserGame({ ..., afterFrame })` 把同步帧末钩子转发至其自身循环。主画面决定／提交之后（包括保留画面或宿主繁忙时）执行；配置的计时样本带有 `afterFrameMs`。手动 `game.drawFrame()` 不属于浏览器循环回合。

**浏览器标签兼容。** `createLabel` 和 `createAtlasLabel` 使用 Canvas 文字提供者的 `{ compatibility: 'game-labels' }` 模式。浏览器缺少可选 Canvas 状态属性时，新画布采用标准默认状态，画布元素语言取自标签的 locale。仅默认透明 sRGB 画布允许缺省 alpha 或色彩空间报告；显式不兼容的报告仍会被拒绝。保留原生度量和精确 RGBA 字节校验。此模式拥有独立缓存标识，底层默认 `createCanvasTextRasterProvider()` 仍执行严格 WC1 状态验证，字体可用性与字形覆盖仍由调用方负责。
