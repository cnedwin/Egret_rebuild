# 纹理压力对照：同一套场景跑两个版本的引擎

[English](README.md) | 简体中文

这个网页用大量图片给 2D 渲染加压，脚本让它在一个或两个版本的引擎上各跑一遍，WebGL2 和 WebGPU 都跑，然后写出每次的数字和一张左右对照的表。所有图片都在用到时按固定种子画出来，仓库里没有大文件，两个引擎拿到的字节完全相同。

## 运行

先在两个引擎的目录里各运行 `node tools/build.mjs`。别人还在改的目录会中途变化：请核对表里的代码校验值，或者先复制一份 `packages` 再测。然后在空闲的电脑上：

```text
node examples/texture-pressure/measure.mjs --playwright <playwright-core 目录> --output <新目录> --before <packages 目录> --after <packages 目录>
```

`--before` 和 `--after` 是两份代码各自的 `packages` 目录。只给一个就只跑那一个；都不给就跑本目录的引擎。其他选项：

| 选项 | 不写时 | 含义 |
| --- | --- | --- |
| `--backend` | `webgl2,webgpu` | 跑哪些后端 |
| `--scenes` | 全部 | 下表里的名字，用逗号隔开 |
| `--seconds` | `3` | 每个场景的长度，一秒 60 步 |
| `--long-seconds` | `20` | `long` 每单位跑 60 步。实际时长取决于帧率 |
| `--repeat` | `1` | 每个场景跑几次；按 CPU 时间取中间一次，两个引擎轮流先跑 |
| `--channel` | `msedge` | 用本机安装的哪个浏览器 |
| `--cold` | 关 | 变换 WebGL2 片元着色器源码，保持画布内像素不变。驱动仍可能复用编译结果 |
| `--headed` | 关 | 显示浏览器窗口 |

一个引擎跑完全套约六分钟。输出目录里有 `report.json`、`对照表.md`、固定几步的画面 `shots/`、每一帧的时间 `frames/`。计数不准、页面出错，或两个引擎画面不同时，脚本以代码 1 结束。

## 场景

| 名字 | 内容 |
| --- | --- |
| `one-pixel-each` | 四张 2048² 图集各取一像素，再加一张 1×1，画布 64×48 |
| `atlas-4`、`atlas-8`、`atlas-16` | 这么多张 2048² 图集同时在屏幕上 |
| `icons-atlas`、`icons-loose` | 1,200 个图标，来自三张图集，或各是一张图 |
| `battle` | 60 个角色，每个是一张网格，每步由 17 根骨骼带动变形 |
| `map` | 24 块 1024² 的地图，镜头移动时提前加载前面的，释放后面的 |
| `churn` | 每六步加载一张图、释放一张图 |
| `reuse` | 3,000 个对象只用四张图 |
| `view-whole`、`view-pieces` | 4096×2304 的背景，一整张，或切成四块再加两层 |
| `patch` | 每步改 1024² 图片里 64×64 的一块 |
| `ktx2` | 四张 KTX2 图，由内容构建用的编码器按种子现做 |
| `long` | 地图、战斗、加载释放一起跑 |
| `lost` | 拿走显卡设备再还回来 |
| `pressure` | 先 4 张 2048² 图集，涨到 20 张，再退回 4 张；首次严重内存警告并检查后，继续绘制 130 帧，再发第二次警告并核对画面 |
| `effects-off`、`effects` | 104 个角色；同样的角色加上 `examples/shader-effects` 的 13 种效果，第一帧之前先编译好 |
| `hidden` | 另一个标签页挡在前面一秒半 |

每个场景只由“第几步”决定，所以两个引擎不管快慢，同一步的画面应当相同。引擎拒绝的场景照实写“拒绝”和它给的错误码，不会改小来迁就。电脑报告内存吃紧时，跳过 `atlas-8` 和 `atlas-16`，正在跑的也会停下。

`effects` 启动时将着色器时间固定在零，计时期间照常运行。计时结束后，另开一页用相同的引擎文件，按每步 1/60 秒推进到第 0、45 步截图。每个引擎版本和后端组合在开跑前校准一次计数器。每轮都核对运行结果及该轮的画面。缺图、实测页无绘制、恢复后画面不同，或没有观察到预期的后台切换都会报错。中位轮次只用于汇总。

引擎有可以局部写入的贴图时，`patch` 只写改过的一块；没有时每次重做整张图，表里会注明。这个调用只写在 `writable.mjs` 一处。

图片每次最多同时要 128 张，因为 `loadTexture` 最多让 256 张排队，再多就用 `WEB_PNG_JOB_LIMIT` 拒绝。

## 数什么，怎么数

网页只用公开入口。引擎不一定会报告上传了多少，所以由网页自己数调用：给它自己的画布、WebGL2 上下文、WebGPU 适配器、设备、编码器和贴图对象各加上会计数的方法，再把调用原样交下去。不改任何原型，离开这个网页就不存在。每次开跑前，先用手工发出的调用和引擎自己报告的写入字节核对计数。

- **帧时间**是游戏循环两拍之间的时间。和上一帧隔了超过 25 毫秒（60 Hz 下的一个半周期）算卡顿，超过 50 毫秒算长卡顿；门槛在所有屏幕上都一样。60 Hz 的屏幕看不出比 16.7 毫秒更快的差别，这时比 CPU 时间。
- **绘制间隔**只量同一计时段中有绘制调用的两帧之间的时间，能发现回调仍在执行但没有绘制的情况。屏幕实际呈现时间需另测。首帧上传与截至首帧的累计上传分列，后者含分批预传。
- **纹理占用**按建图和删图的调用推算，包含多级缩小和压缩块。驱动多占的部分和画布本身看不到。
- **命中率**是画出的一帧里用到的图，有多少不用在这一帧重新写入。
- **Shader 编译**在 WebGL2 上数程序，在 WebGPU 上数渲染管线。等待时间从第一个编译请求算到最后一个有结果；卡住页面的时间是这些调用本身用掉的。
- **CPU 内存**是主动回收后的脚本堆和它的缓冲区。`long` 中途停六次回收再量，内存一直涨就看得出来。
- **引擎代码**是网页取过的全部模块，原始大小和逐个压缩后的大小。打包后的游戏更小。

电脑很忙时，时间、帧率和内存都不能当结论，负载高时表里会写明。画面、Draw Call 和批次不受影响。上传总量会随图片到得早晚略有出入；有的引擎在前一帧没完成时会把同一张图再写一次，出入更大。在 Mac 上，无头 Edge 用的是电脑自己的显卡；如果是软件渲染，表里会提醒。这里不测手机、Safari、Firefox 和原生播放器。

## 一款成品游戏换引擎前后对比

`games.mjs` 让同一款游戏在两个版本的引擎上各玩一遍，游戏文件、步骤、随机数和时钟都一样。游戏一个字不改，只有引擎的文件从别处取。

```text
node examples/texture-pressure/games.mjs --playwright <playwright-core 目录> --output <新目录> --game <网页游戏> --steps <步骤.mjs> --before <引擎> --after <引擎>
```

引擎有两种给法。游戏里的引擎是 `tools/vendor-game.mjs` 复制的，就给一份用 `node tools/build.mjs` 构建好的代码仓库；游戏是 Egret Wing 导出的，就给 `tools/pack-single-file.mjs --with studio` 写出的目录。[游戏案例库](https://github.com/cnedwin/PortedGamesEgret)里的《心动选修课》属于前一种：

```text
git init games
git -C games remote add origin https://github.com/cnedwin/PortedGamesEgret
git -C games sparse-checkout set LoveElective
git -C games fetch --depth 1 --filter=blob:none origin d9c0c0099660da1456a4cfe8e8c078ab727b8934
git -C games checkout --detach FETCH_HEAD
git worktree add --detach ../engine-before 06247a3d7
node examples/texture-pressure/games.mjs --playwright <playwright-core 目录> --output <新目录> --game games/LoveElective --steps examples/texture-pressure/steps/love-elective.mjs --view 1280x720 --before ../engine-before --after .
```

两份代码都要先装依赖并构建。`steps/autoplay.mjs` 让 Wing 导出的游戏自己玩。`--other` 再加一份同一款游戏的另一种样子，用 `--after` 的引擎跑，例如 `--game` 不带着色器、它带。`--rounds 2` 按前、后、后、前的顺序计时，`--rounds 0` 仅核对画面和计数。`--soak 60` 在最后增加 3,600 步，分六段，分别记录开始和各段末尾的内存。Windows 上命令相同。

每一边先等文件和显卡就绪，逐帧比画面并记录绘制、上传和纹理用量。计时轮次按屏幕节奏运行，段内的加载、定时器和动画回调都计入帧间隔。分段采集本身造成的间隔单独排除。游戏目录体积包含随附的测试等文件，实际请求量另列。

首次加载单独用真实时钟测量。WebGL2 记录首次向默认帧缓冲绘制的调用，WebGPU 记录首次绘制调用并要求队列提交。首绘时间不代表屏幕呈现时间。每次启动都核对后端、绘制、资源记录和页面错误。失败的启动会在表中列出，不能进入中位数。游戏只访问本机。任何步骤失败、没有截图、绘制后端不符、页面报错或两版画面不一致，命令都以代码 1 结束。
