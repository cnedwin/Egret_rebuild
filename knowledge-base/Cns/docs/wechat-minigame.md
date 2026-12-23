# 把浏览器游戏做成微信小游戏

[English](../../en/docs/wechat-minigame.md) | 简体中文

用引擎做的浏览器游戏，不改代码就能打包成微信小游戏。`tools/wechat/export-wechat.mjs` 写出微信开发者工具打开、上传到微信平台的目录。`tools/wechat/check-minigame.mjs` 用一个 `wx` 的替身，在无头浏览器里先把这个目录跑一遍，不必一开始就上手机。

## 小游戏缺什么，用什么补

小游戏只运行一个脚本 `game.js`，它的全局只有 `wx`、控制台、计时器和帧回调。没有 window，没有 document，没有 `fetch`，屏幕只有一块画布。导出时把 `tools/wechat/adapter.js` 放在游戏前面。适配器用 `wx` 造出引擎和游戏要用的东西：

| 网页里有 | 适配器给的 |
| --- | --- |
| `document`、元素、`getElementById`、`querySelector` | 按游戏 `index.html` 的元素建出的文档，带网页的类（`Node`、`Element`、`HTMLElement`、`HTMLCanvasElement`、`Document`）。这些类的属性是原型上的访问器，引擎的输入就从原型上读。 |
| 用于 WebGL2 的画布 | 第一块要 WebGL2 的画布得到屏幕。屏幕取舞台的尺寸，`gl.canvas` 就是游戏自己的画布。其余画布各用一块自己的画布画 2D。 |
| 指针、鼠标和键盘事件 | 触摸变成舞台上的 `PointerEvent`，轻点之后还有一个 `click`。`wx.onKeyDown` 变成 `KeyboardEvent`。 |
| `fetch`、`Image`、`new URL(x, import.meta.url)` | 包里的文件从包里读，其他地址走 `wx.request`。每个模块的 `import.meta.url` 指向它在 `https://game.local/` 下的文件。 |
| `Blob`、`createImageBitmap` | 引擎从字节解码 PNG。字节先写成游戏自己在 `wx.env.USER_DATA_PATH` 下的文件，再作为图片载入。 |
| `localStorage` | `wx` 存储，每个键加前缀 `ls:`。某个键是否存在，从 `wx.getStorageInfoSync` 给出的键列表判断；这个列表只取一次，游戏写入、删除或清空之后才再取。 |
| `AudioContext` | `wx.createWebAudioContext()`，`decodeAudioData` 同时返回 Promise。 |
| `visibilitychange` | `wx.onShow` 和 `wx.onHide`。 |
| `navigator.wakeLock`，保持屏幕常亮 | 微信有 `wx.setKeepScreenOn` 时用它：有锁被持有期间屏幕保持常亮。隐藏的游戏得不到锁，已持有的锁会被释放；游戏重新显示时，Play 的 `game.keepAwake` 会再次请求。没有 `wx.setKeepScreenOn` 时就没有 `navigator.wakeLock`，`game.wakeLock` 读作 `'unavailable'`。`tests/native/wechat-keep-awake.test.mjs` 检查对 `wx` 的调用。 |
| 透明画布下面的网页 | 见下。 |

**画布下面的场景。** 游戏可以把场景画成画布下面某个元素的 CSS 背景，再把画布清成透明。小游戏的画布下面什么都没有。适配器把舞台之前那些元素的背景画到一块自己的画布上。在每个画进屏幕的帧结束时，它把背景画到游戏所画内容的下面，只混合进透明的像素。然后它把改过的游戏 WebGL 状态全部绑回去。纯色、`linear-gradient`，以及带位置和尺寸（`cover`、`contain`、长度与百分比）的图片会画出来。其他渐变和 `repeat` 不画，适配器在控制台上各提示一次。

网页有、小游戏没有的其他名字（`XMLHttpRequest`、`Worker`、`OffscreenCanvas`、`indexedDB` 等）在游戏里都绑定为空。游戏要用其中一个，在替身里就会失败，和在手机上一样，不会只在手机上才出错。

这些名字包括画布 2D 绘制的类（`CanvasRenderingContext2D`、`TextMetrics`、`CanvasGradient`）、`WebAssembly`、`FontFace`、`CSS` 和网页的文本框。小游戏用 `wx.createCanvas()` 给出 2D 上下文，但没有可以引用的类名，并用 `WXWebAssembly` 代替 `WebAssembly`。所以引擎的标签向画布要 2D 上下文，检查它能否测量和填充文字，而不是查找这个类。

## 文字

标签（`game.text`、`createLabel`）画在 2D 画布上。段落使用不需要 WebAssembly 的画布提供者：在小游戏里，`chooseParagraphProvider` 会选它。CanvasKit 需要 WebAssembly，体积也超过 4 MB 主包，因此不会加载。见[不需要 WebAssembly 的提供者](readonly-paragraph-sdk.md#不需要-webassembly-的提供者)。游戏自带的字体用 `wx.loadFont` 注册，使用它返回的字体族名。不注册时用手机自带的字体。

网页的文本框在小游戏里显示不出来。`@egret/engine/web/wechat-text-input` 的 `createWechatTextInput` 给出与 `createBrowserTextInput` 相同的对象，文字输入到微信的键盘里。[皮肤界面](skin-ui.md#输入框)的输入框会自动用它。见[在微信小游戏里输入文字](text-input.md#在微信小游戏里)。

## 导出

```sh
node tools/wechat/export-wechat.mjs --esbuild <已安装的 esbuild> --game <游戏目录> --out <新目录> \
  [--appid <AppID>] [--orientation portrait|landscape] [--playwright <已安装的 Playwright index.mjs>] \
  [--subpackage <名字>=<游戏里的目录> ...]
```

- 游戏的 `index.html` 提供导入映射，说明引擎每个模块在哪里。它也提供游戏要查找的元素。入口默认是 `src/main.mjs`，可用 `--entry` 指定别的。
- 游戏和引擎打成一个脚本，降到 ES2017。除非给了 `--no-minify`，脚本会被压缩。
- `game.json` 设定方向、隐藏状态栏，并申请 iOS 高性能模式（`iOSHighPerformance`）。横屏游戏导出时加上 `--orientation landscape`；`play` 和 `createBrowserGame` 的 [`orientation` 选项](screen-fit.md#只为一个方向做的游戏)在小游戏里不改变任何东西。`project.config.json` 把它设为游戏项目，AppID 用给定的值，没给就用 `touristappid`。
- 游戏的其他文件，微信接受的类型会被复制。会被拒绝的文件列出来，不放进包里。
- 代码打进 `game.js` 进入包里：脚本、页面、样式表和 source map 不放进包里，以点开头的名字和顶层目录 `vendor`、`test`、`tests`、`tools`、`node_modules`、`dist` 也不放。游戏根目录或 `src` 下的数据文件，名字出现在代码或 `index.html` 里时会被复制，因为游戏会在运行时加载它。被代码导入的数据文件（例如 JSON 文件）已经在 `game.js` 里：esbuild 写在其模块上方的注释不算，只有代码或页面在别处提到它的名字时（例如游戏还会 fetch 它）才会复制。两处都没有出现名字的不放进包里，并在警告里列出；游戏用运行时拼出的名字加载的文件，应放在 `assets/` 这样的目录里。报告列出每个没放进包里的条目及其原因（`left`），并给出每种原因的数目（`leftCounts`）。
- 部分手机上的微信不能解码 WebP。给了 `--playwright` 时，每个 `.webp` 由无头 Chromium 重新写一遍：像素全部不透明的写成质量 0.9 的 JPEG，否则写成 PNG。适配器会按新名字找到它。游戏里已有同名文件时，图片保留完整的原名，再加上新扩展名：`hero.jpg` 旁边的 `hero.webp` 写成 `hero.webp.jpg`。不给这个选项时，导出会列出 WebP 文件。
- 包里的每个文件只写一次。两个文件会落到同一路径时，导出在写入任何文件之前就停止，并在消息里给出两者的名字。只有大小写不同的名字算同一路径，因为在 macOS 和 Windows 的卷上它们是同一个文件。
- `--subpackage art=assets/art` 把游戏里的一个目录做成分包，游戏调用 `wx.loadSubpackage({ name: 'art' })` 时才下载。`game.json` 里写上它，`root` 是这个目录。目录里没有自己的 `game.js` 时，会补一个什么也不做的入口，因为微信下载完分包后会运行它的入口；目录里自己的 `game.js` 原样复制。名字只能用字母、数字、`_` 和 `-`。装着游戏代码的目录（`src`）、游戏以外的目录，以及在另一个分包里面的目录都会被拒绝。分包加载之前，它的文件并不存在：这时请求的图片会失败，而且失败会被记住，所以要在加载之后再请求。
- 报告给出 `game.js`、主包（`mainPackageBytes`）、每个分包以及全部的大小，对照微信的上限：主包 4 MB，总共 30 MB；`withinMainPackage` 和 `withinTotal` 说明各自是否在上限之内。无论哪种情况包都会写出。主包超过 4 MB 时会输出一条消息，命令仍以 0 退出；全部超过 30 MB 时以 1 退出。

## 检查

```sh
node tools/wechat/check-minigame.mjs <已安装的 Playwright index.mjs> <小游戏目录> <截图.png> \
  [--size 390x844] [--ratio 2] [--wait 8] [--tap x,y ...] [--then-wait 3]
```

替身只给游戏小游戏所给的东西，不多给。`GameGlobal` 里有 `wx`、控制台、计时器和帧回调，`wx` 也和手机上一样是全局名字。手机小游戏没有的名字在 `game.js` 运行前就从页面上拿掉：`WebAssembly`、2D 绘制的类、`FontFace`、`FontFaceSet` 和 `CSS`。`wx.loadSubpackage` 下载 `game.json` 里写着的分包：先报告进度，再运行分包的 `game.js`，之后它的文件才存在。`wx.createCanvas` 先给屏幕，之后给屏幕外的画布。文件从目录里读，存储放在内存里。触摸来自鼠标，`--tap` 点击屏幕。报告包括：

- 游戏是否停止；
- 控制台上的错误；
- 调用过的 `wx` 接口和写入的存储键；
- 截图有多少种颜色；
- 有没有元素绕过适配器进入真正的网页。

`wx.showKeyboard`、`hideKeyboard`、`updateKeyboard` 和键盘的事件也都有。页面的 `window.__keyboard` 像玩家一样往键盘里输入、按确认键和收起键盘。

`ok` 要求没有失败、没有错误、颜色多于八种，并且没有元素泄漏。

## 上传

上传需要游戏的 AppID 和上传密钥，在微信公众平台（mp.weixin.qq.com）获取。它们属于游戏的所有者，所以这些工具不负责上传。

1. 带上 AppID 导出；游戏有 WebP 图片时加上 `--playwright`。
2. 用微信开发者工具打开该目录。先在模拟器里试，再用预览二维码在手机上试。
3. 在平台上为这个 AppID 开启高性能模式。iOS 上的 WebGL2 需要它。
4. 在开发者工具里填写版本号和说明，点上传。也可以用 `miniprogram-ci`，配合上传密钥和平台上设置的 IP 白名单：

   ```js
   const ci = require('miniprogram-ci');
   const project = new ci.Project({ appid: 'wx…', type: 'miniGame', projectPath: './out', privateKeyPath: './private.wx….key' });
   await ci.upload({ project, version: '1.0.0', desc: '首次上传', robot: 1, setting: { es6: true } });
   ```

5. 在平台上把上传的版本提交审核。游戏还需要填写类目和适龄提示；在中国大陆销售的游戏，还需要平台要求的版号等资质。

## 检查了什么

`tests/native/wechat-minigame.test.mjs` 在 Node 的上下文里运行适配器。和小游戏的全局一样，这个上下文只有 `wx`、控制台、计时器和帧回调。测试检查：

- 网页的类及其原型访问器；
- 屏幕画布与 2D 画布；
- 触摸变成指针事件，轻点变成点击；
- 存储、包内文件、改名的图片和从字节解码；
- 在游戏写入、删除或清空之前，存储的键列表只取一次；
- 安全区 insets 来自 `wx.getWindowInfo`，没有这个接口的微信上来自 `wx.getSystemInfoSync`；
- 帧下面画出的背景，以及绑回去的游戏 WebGL 状态；
- 一个小游戏目录的导出，并在这个上下文里运行。

`examples/minigame/verify.mjs` 导出一个探测游戏，并在替身里运行。游戏里上面这些名字都不存在。2026 年 11 月 26 日，探测游戏的标签画出了三行字。段落因为没有 `WebAssembly` 而得到画布提供者，换成三行并画到了屏幕上；在单词 “lantern” 里点一下，找到了对应的字母。网页的文本框在那里失败（`setSelectionRange` 不是函数）；微信键盘输入接收了输入的文字，在按确认键和收起键盘时提交，也能取消。探测游戏导出时带了一个分包 `art/`：调用 `wx.loadSubpackage` 之前它的图片不存在，调用后报告了 50 和 100 的进度，之后图片加载成功。这项检查还发现，小游戏里包内的图片原本都加载不了：适配器给出的响应没有引擎读取用的 `body`。现在已经补上。

2026 年 11 月 22 日，一个按这种方式导出的移植 2D 游戏在替身里试玩过，环境是无头 Chromium 加软件 WebGL2。游戏的图片共 0.54 MB，场景是 CSS 背景。WebP 改写成 JPEG 后，整个包 1.75 MB。标题画面在画布下显示出了场景；点一下进入选夜界面，再点一下开始第一夜。没有报错，也没有元素泄漏。

**没有检查的。** 没有运行过微信本身：开发者工具、手机和审核都没有。替身是浏览器，它的 JavaScript 引擎、WebGL 和限制都是浏览器的。尤其是安卓微信上的 WebGL2、iOS 高性能模式下的 WebGL2、各种格式能否解码，以及在手机上的速度，都还没有确认。

**限制。**

- 游戏显示在画布上面的 HTML（菜单、文本框、浮层）不会画出来。只画舞台下面的背景。
- 屏幕画布铺满窗口。形状不同的舞台会被拉伸，除非游戏用 `fit: 'expand'` 适配（见[把舞台适配到屏幕](screen-fit.md)），它按设计尺寸的缩放比铺满窗口；适配器把微信的 `safeArea` 当作页面的 insets 报告，它从 `wx.getWindowInfo` 读取，没有这个接口的微信上从被它取代的 `wx.getSystemInfoSync` 读取。适配器启动时仍调用一次 `wx.getSystemInfoSync`，取窗口尺寸、像素比、语言和平台。两种情况下触摸位置都与画面一致。用 `expand` 时，`game.width` 和 `game.height` 仍是设计尺寸；`game.screen` 是整个窗口，它变化时会调用 `arrange`。在替身里以 390 × 844 运行，720 × 1280 的设计得到 720 × 1558 的舞台，`game.screen` 从 y = −139 开始；在 `arrange` 里按 `game.screen` 画的背景铺到了最上一行和最下一行。`game.pointer` 用设计单位，`localToGlobal` 用舞台单位：`game.toStage` 和 `game.fromStage` 在两者之间换算。
- 小游戏没有 WebGPU。必须用 WebGPU 的游戏启动不了。

## 11 月 27 日真机补验

11 月 27 日实测：已有真实 Chrome/Edge 的标签、文字和 UI 记录；微信 Runtime、分包加载和键盘回调尚未运行，仍需真实微信开发者工具及设备。 [真机观测及剩余范围](november-27-claude-hardware.md).
