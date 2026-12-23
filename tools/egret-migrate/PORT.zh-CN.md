# 移植白鹭 5 游戏

[English](PORT.md) | 简体中文

`egret-migrate port` 把白鹭 5 的网页游戏移到白鹭 7，不改写游戏本身。游戏的 TypeScript、EXML 皮肤、资源和存档都保持原样，工程当初使用的白鹭 5 模块也保持原样。页面上的画布交给白鹭 7，由它通过 WebGL 2 或 WebGPU 画出舞台内容。

`egret-migrate compare` 会让原版和移植版在同一个可控时钟下一起运行，逐张画面报告两边是否一致。

游戏要求外观和玩法都与原来一样时，使用 `port`。想把小型工程改写成白鹭 7 的显示对象时，使用 [`convert`](README.zh-CN.md#convert-路线)。报错代码见[诊断码说明](DIAGNOSTICS.zh-CN.md)。

## 快速开始

```sh
npm install --save-dev @egret/migrate @egret/2d@7.4.0 typescript@5.9.3 playwright-core
npx egret-migrate doctor
npx egret-migrate port --source ./old-game --out ./ported
npx egret-migrate compare --ported ./ported --old ./old-game --out ./compared
```

`./ported/web` 就是移植好的网页游戏，放到任意静态网站服务器即可运行。`./compared/index.html` 并排显示两边的画面。

制作发布版时，换一个新的输出目录，加上 `--release` 再运行一次。发布版使用压缩过的白鹭 5 模块，编译时 `DEBUG` 为假、`RELEASE` 为真，并压缩渲染脚本。装有 esbuild 时，还会压缩游戏自己的脚本。

## 准备工作

| 项目 | 来源 |
| --- | --- |
| Node.js 26 或更新版本 | [nodejs.org](https://nodejs.org) |
| 白鹭 7.4.0 浏览器文件 | `@egret/2d@7.4.0`，或用 `--engine <egret2d.mjs>` 指定 |
| 白鹭 5 模块，5.1.0 到 5.4.1 | 工程里的 `libs/modules`。没有这个目录时，先运行一次 `egret build -e`，或用 `--classic-modules <白鹭 5 引擎目录>` 指定 |
| TypeScript 5 | `typescript@5.9.3`，或用 `--typescript <模块>` 指定。没有编译器时，使用上次编译留在 `bin-debug` 里的脚本，报告会注明 |
| esbuild | 可选，发布版用它压缩游戏脚本 |
| `playwright-core` 和 Chrome 或 Edge | 只有 `compare` 需要。可用 `--executable` 指定其他 Chromium 浏览器 |

不需要白鹭 5 的编译器和 Egret Launcher。`--source` 可以是工程目录，也可以是已经发布的网页版（`egret publish` 生成的目录）。

`port` 不会写入原工程目录。它一次列出全部障碍，全部解决之前不写任何文件。

## 移植结果包含什么

| 路径 | 内容 |
| --- | --- |
| `web/index.html`、`web/manifest.json` | 工程自己的页面和脚本清单，只在 `egret.web.js` 后面多加一个脚本 |
| `web/js/egret7-classic.js` | 把舞台交给白鹭 7 |
| `web/js/egret7-engine.js` | 所选的白鹭 7 浏览器文件 |
| `web/libs` 和 `web/bin-debug`，发布版为 `web/js` | 白鹭 5 模块和游戏脚本 |
| `web/resource` | 工程原有的资源 |
| `port.json` | 版本、选项、提示、保留了哪些白鹭 5 模块及其大小，以及每个文件的 SHA-256 |

请修改原工程，不要修改移植结果。每次改动后重新运行 `port`；工程比移植结果新时，`compare` 会指出来。

## 哪些保持原样，哪些由白鹭 7 负责

| 部分 | 由谁运行 |
| --- | --- |
| 游戏代码、皮肤、存档、网络代码、第三方库 | 工程自己的文件 |
| 显示列表、布局、EUI、缓动、资源加载、龙骨、影片剪辑、定时器、事件 | 工程自带的白鹭 5 模块 |
| 声音、触摸、文本输入、HTTP 和 WebSocket | 工程自带的 `egret.web.js` |
| 画布、绘制、混合、裁剪，页面上的文字和矢量图形 | 白鹭 7 |

有些内容仍由原来的渲染器画在页面看不到的画布上，再交给白鹭 7 显示：滤镜、非矩形遮罩、`RenderTexture`、`cacheAsBitmap`，以及单独就能占满一帧容量的大图和大图形。读取像素的点击检测也用它。因此这些内容能做到逐像素一致。

### 什么时候由原来的渲染器直接上屏

以下四种情况下，画面仍由工程自己的渲染器显示。它画出的像素相同，玩家察觉不到切换：

1. 白鹭 7 正在加载时，通常只有最初几帧；
2. 浏览器既没有 WebGL 2 也没有 WebGPU；
3. 图片合计超过 64 MiB 的那些帧；另外，正在恢复图形设备或白鹭 7 有一帧没画出来时，会持续一秒以上；
4. 白鹭 7 画一帧的时间明显过长时。手机上最常见的原因是整个屏幕加了滤镜，而滤镜下面有东西一直在动。画面平静后会换回白鹭 7。

浏览器有时会收回图形设备，例如页面在后台时。原版游戏从此一片空白；移植版会在设备恢复后重建画面，游戏接着运行。

在浏览器控制台读取 `window.egret7.status`：`shown` 是 `egret7` 或 `classic`；`frames` 是白鹭 7 画出的帧数；`covered` 是原渲染器显示的帧数；`rests` 是第 4 种情况发生的次数。

## `port` 的选项

| 选项 | 含义 |
| --- | --- |
| `--release` | 生成发布版，见上文 |
| `--page <index.html>` | 工程有多个页面时指定用哪一个。默认发布版用 `template/web/index.html`，其他用 `index.html` |
| `--classic-modules <目录>` | 使用某个白鹭 5 引擎目录里的模块。5.0 的工程也用它换成 5.1 到 5.4 的模块 |
| `--backend webgl2\|webgpu\|auto` | 默认 `webgl2`：在同一台设备上，它填充的像素与原渲染器完全相同。地址后加 `?egret7-backend=webgpu` 可以直接试另一种，不用重新移植 |
| `--engine`、`--typescript`、`--esbuild` | 工具不在 `node_modules` 里时指定路径 |

`scripts/config.ts` 里的构建步骤不会执行。工程在那里加了自己的步骤时，报告用 `PORT_BUILD_STEPS` 列出名称，请自行运行并核对结果。

## 对照两边的游戏

```sh
npx egret-migrate compare --ported ./ported --old ./old-game --out ./compared \
  --steps ./play.mjs --view 720x1280 --query fresh=1
```

`--old` 是能在浏览器里运行的原版目录。请使用同一种构建：调试版对调试版，发布版对发布版，因为压缩后的游戏会早几帧启动。不写 `--old` 时，同一份移植结果会分别用原渲染器和白鹭 7 各运行一次。

两边使用相同的时钟、随机数、输入和加载顺序。时间只在步骤脚本推进时前进，所以两张图里的缓动处在同一位置。游戏默认断网运行，加 `--online` 才会联网。

不写 `--steps` 时，`compare` 会自己探索：点击能点的地方，拍 25 张图进行比较。这样能发现无法启动的游戏，但走不到每个界面。重要的界面请写进步骤脚本：

```js
// play.mjs：两边执行相同的步骤
export default async player => {
  await player.wait(3000);
  await player.shot('标题');
  await player.tap(360, 1100);
  await player.step(30);
  await player.shot('大厅');
  await player.state('金币', () => window.game.coins);
};
```

| 步骤 | 作用 |
| --- | --- |
| `step(帧数)`、`wait(毫秒)` | 让游戏继续运行 |
| `shot(名称)` | 两边各拍一张图 |
| `tap(x, y, 帧数)`、`drag(x, y, 到x, 到y, 帧数)` | 按页面坐标操作 |
| `press(查找函数, 帧数)` | 点击页面函数返回的显示对象 |
| `resize(宽, 高)` | 改变窗口尺寸，例如把手机转过来 |
| `state(名称, 读取函数)` | 比较页面返回的值 |
| `evaluate(函数, 参数)` | 在页面里运行函数 |
| `part(名称, 函数)` | 运行一组步骤，失败时不影响其他步骤 |

检查动画时，在画面移动期间每一两帧拍一张。

### 查看结果

`compare` 写出 `compare.json` 和 `index.html`。结果不是 `same` 或 `close` 时，命令以错误状态结束。

| 状态 | 含义 |
| --- | --- |
| `same` | 所有颜色值相差都不超过 4（满值 255） |
| `close` | 相差超过 16 的像素不到两千分之一 |
| `different` | 差别超过上面的范围，或尺寸不同 |
| `unsteady` | 原版自己运行两次也不一样，这张图无法用来判断。画面里有内容不跟随时钟 |
| `covered` | 拍图时由原渲染器上屏。玩家看到的画面是对的，只是没有检查到白鹭 7 |
| `incomplete` | 有一边没有启动、步骤失败、有画面属于 `covered`，或者移植之后工程又改过 |

报告还会列出 `state` 不同的值、新出现的控制台错误、声音差别，以及只在一边失败的请求。

请按实际发布的窗口尺寸进行对照。`--view 390x844 --density 3` 相当于手机。`--raster cpu` 使用浏览器二维画布的软件光栅，相当于没有显卡加速的电脑。

## 发布

`web/` 是普通的静态网站，用 HTTP 或 HTTPS 提供即可；WebGPU 需要 HTTPS 或本机地址。能通过 HTTP(S) 加载网页游戏的 WebView 也可以像浏览器一样打开它，请在自己的设备上测试。`index.html`、`manifest.json` 和 `js/egret7-*.js` 必须来自同一次移植，并让浏览器重新验证缓存。

游戏地址不变，原来的存档就能继续读取，因为 `localStorage` 按协议、主机和端口区分。替换线上游戏之前，请用真实存档的副本测试。

## 限制

- 移植结果是网页游戏。白鹭 7 的原生播放器、桌面宿主和小游戏包里没有网页环境，无法运行它。没有网页版的微信小游戏工程无法移植。
- 白鹭 5 模块的体积仍然保留，另外再加上白鹭 7。`port.json` 列出两者的大小。
- 5.0 的工程需要换用 5.1 到 5.4 的模块。不支持 4.x 及更早版本。
- 图形边缘正好落在像素行正中时，WebGPU 的取舍方式不同，个别像素可能与原版不一样。WebGL 2 没有这个差别。
- 页面使用 `renderMode: "canvas"` 时，玩家看到的画面相同，但做不到逐像素一致。柔和边缘的颜色值会相差几级（满值 255），缩小或旋转的图片差得多一些，Safari 里部分文字会差不到一个像素。有两处看得出不同：原来的 canvas 渲染器会把只移动、没有缩放旋转的网格画到错误的位置，多半看不见；坐标不是数字的对象会画在前一个对象的位置。白鹭 7 把前者画在正确的位置，后者不画。
- 图形设备丢失后，只在滤镜或遮罩里显示过的 `RenderTexture` 是空的，要等游戏重新画它；直接显示在舞台上的会恢复。
- 逐像素一致是在苹果电脑上测得的，浏览器是 Microsoft Edge 和 macOS 自带的 WebKit 内核。手机和 Windows 没有测过。请在需要支持的电脑上运行 `compare`，并在手机上实际玩一遍。
