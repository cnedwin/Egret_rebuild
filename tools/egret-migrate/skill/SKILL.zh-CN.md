---
name: egret-migrate
description: 使用本地 Egret Migrate CLI 把经典白鹭 5 网页游戏和 Cocos Creator 3.8 的 2D 游戏变成真正的白鹭 7 游戏。先读懂并运行原作，再建出 Wing 工程，照原作重写行为，最后逐屏对照。适用于白鹭 5 迁移、重写、移植、升级和迁移报告，以及把 Cocos Creator 游戏搬到白鹭 7。
---

# 把白鹭 5 游戏变成白鹭 7 游戏

## 选择路线

- **默认使用 `rewrite`。** 结果是一个 Wing 工程里真正的白鹭 7 游戏。图片、声音、数据、界面和骨骼会转过来，行为由你照原作重新写，直到看起来、听起来、玩起来都一样。以后可以在 Wing 里继续开发，并从那里导出。
- **`port`** 保留旧代码和白鹭 5 模块，只让白鹭 7 在浏览器里画出舞台。结果仍是白鹭 5 工程：要改就改旧源码，Wing，以及小游戏、原生应用和桌面版的导出都不能用在它上面。游戏要尽快再跑起来、以后几乎不改，或者只剩下发布版时用它。
- **`convert`** 把旧源码改写到白鹭 7 的显示对象上，支持的接口有限。只有用户要求，或者要继续处理已有 `conversion.json` 的工程时才用。步骤见 [convert 路线](#convert-路线)。

- **`auto`** 自己完成整个重写，由 Claude Code、Codex 或 WorkBuddy 来写，用户在网页上看着。用户想要的是把游戏做完，而不是和你一起一步步做时，提出这个办法。它会消耗 Agent 的额度，要跑好几个小时，所以由用户决定，并请用户在自己的终端里启动：`npx --yes @egret/migrate@1.7.1 auto --source ./old-game --out ./new-game`。说明在包里的 `AUTO.zh-CN.md`。它以 `needs you` 结束时，从迁移目录里的 `report.md` 出发，按下面的步骤接着手工做完。

**Cocos Creator 3.8** 的 2D 游戏用 `rewrite` 或 `auto`，命令一样；`port` 和 `convert` 只用于白鹭 5。它要有一份用现在的源码构建的「Web 手机端」网页版，放在工程的 `build` 文件夹里，或者每条命令都用 `--old` 指出来。构建要用编辑器，所以请用户来做。3D 模型和 Spine 动画带不过来：游戏里用到时 `auto` 会停下，加上 `--anyway` 才会丢下它们往下做，这要由用户决定。这份技能里说到 EXML、RES 或龙骨的地方，在 Cocos 游戏里对应什么，看包里的 `COCOS.zh-CN.md`；新工程的 `design/how.md` 是 `skill/rewrite-cocos.zh-CN.md`。

动手之前，先告诉用户这条路线会得到什么、要花多少功夫。重写是编程工作：`study` 会数出有多少文件、做了多少事。如果用户只想看到旧游戏跑起来，就提出 `port`，由用户选择。

需要查选项或报错代码时，阅读已安装的 `@egret/migrate` 包里的 `REWRITE.zh-CN.md`、`COCOS.zh-CN.md`、`PORT.zh-CN.md` 和 `DIAGNOSTICS.zh-CN.md`。

在输出目录旁边建一份 `migration-notes.md`，不要放进原工程。记录源工程路径、版本、每条命令及结果、未解决的问题和下一步，每做完一步就更新。接手别人的迁移时，先读这份记录，再接着做。同一个问题试了三次仍没有进展时停下，写明试过什么，并询问用户。

## 重写一款游戏

一共五步，哪一步都不改动原工程。

### 1. 读懂原作

```sh
egret-migrate doctor
egret-migrate study --source ./old-game --out ./study
```

`study` 会编译游戏并且玩一遍，`review` 还要再玩，所以 `doctor` 里的 `commands.study.ready`、`commands.rewrite.ready` 和 `commands.review.ready` 都要是 true。`doctor` 关于 esbuild 和 `--with migrate-full` 的话只和 `convert` 有关。先读结果里的 `README.zh-CN.md`，再看图，并且用本地服务器打开 `original/web`，自己玩一遍。这样打开时画面由白鹭 7 来画，截图用的是原作自己的渲染器。

- “还没走到的地方”列出运行时没有走到的代码位置。写步骤脚本走到那里，用 `--steps` 输出到新目录，再运行一次 `study`。以后对照两边的游戏，用的也是这些脚本。`PORT.zh-CN.md` 的“对照两边的游戏”一节说明了写法。
- 状态是 `incomplete`，表示源码读完了，但原作没能运行。“为什么跑不起来”写着原因，例如缺少白鹭 5 模块（用 `--classic-modules` 指定）。写上 `--old`，`study` 就改玩一份能运行的旧版。没有能运行的原作，就没有东西可以对照：先告诉用户，再往下做。
- “为什么跑不起来”里有一条以 `browser` 开头，表示打不开浏览器。源码里能看出来的都已经在了，`rewrite` 也能用它建出工程，可以接着做。一有浏览器就再运行一次 `study`，把那个目录交给 `review`。

**完成标准：** 状态是 `studied`，每个画面和窗口都有图，仍列为没走到或缺少的，都知道原因。

### 2. 建出新工程

```sh
egret-migrate rewrite --source ./old-game --study ./study --out ./new-game --id old-game
```

它写出一个马上能运行的 Wing 工程，第一屏是全部界面的图廊。文件都是槽位，名字不变；EXML 皮肤变成 `src/skins` 里的代码，JSON 变成数据表，龙骨变成白鹭 7 的骨骼，脚本库和与引擎无关的规则变成模块，旧代码放在 `design/original` 里供阅读。把 `design.md` 读完：转好了什么，要重写什么、按什么顺序，要留意什么。

`--id` 只能用小写字母、数字和连字符。每个素材的地址和存档都用到它，所以一次定好。

先核对工程记录的引擎版本和 Wing 实际载入的版本。新工程指定引擎 7.7.0。Wing 1.9.0 自带引擎 7.6.0，请在 Wing 中选择 7.7.0 并核对生成的类型文件后再测试。Wing 1.8.0 和 1.8.1 自带的是 7.5.0。请使用 Wing 1.9.0 或更新版本。先用 Git 保存工程。舞台启动出错时检查 `game.mjs`，如被替换则从 Git 恢复。

**完成标准：** Wing 能打开这个目录，图廊里的每份界面都和截图一样，类型检查通过，`design.md` 里要留意的都已经处理或记下，目录已经交给 Git。

### 3. 重写游戏

照新工程里的 `design/how.md` 做，它就是包里的 `skill/rewrite.zh-CN.md`，Cocos 游戏是 `skill/rewrite-cocos.zh-CN.md`：Wing 工程的规则、旧写法到新写法的对照表、旧引擎的真实行为，以及一份能用的小公共层。简单说：

- 先写公共层：文字、事件、存档、声音、切换画面、窗口、加载画面。再按 `design.md` 的顺序写各个文件，放在它写明的地方，类和方法的名字不变。
- 每个文件都对着截图，把旧代码从头到尾读一遍。数字和文字从表里取。规则写成不引用引擎的模块，并配上测试。
- 每写完一个模块，就检查类型、跑测试、导出网页、用走得到它的步骤脚本跑 `review`、看图、填 `design/ledger.json`、提交。
- 游戏很大、由几个 Agent 做时，一个写公共层，其余按整个目录分，每个文件只归一个。

**完成标准：** `design.md` 表里的每个文件都写好了，台账里的每个条目、每件事都写明了去处。

### 4. 对照

逐项记录着色器对照页实际使用的后端。两种方式都出现时，分别检查 `direct` 和 `offscreen`。回落到 WebGL 2 不能算 WebGPU 通过。替换画廊时更新 `FIRST_PICTURES`，只列出首屏所需图片，并保留按需绘制的退路。

```sh
egret-migrate review --study ./study --game ./pages --project ./new-game --steps ./steps/shop.mjs --steps ./steps/battle.mjs --out ./review-1
```

`./pages` 是 Wing 导出的网页版。`review` 在两边走同样的步骤，比较画面、文字、声音和数值，并核对台账。打开 `index.html`，或者读 `review.txt`。

- `different`，或者只有一边有的画面：到新游戏的代码里找原因。步骤失败时，先看是哪一边失败。
- `close`：看图。只有玩家看不出差别，才算可以。
- 要覆盖空存档首次进入、每个窗口、赢一局、输一局、设置、切到别的应用再回来，以及旧存档。设计尺寸要对照，更长或更宽的窗口也要对照（`--view 390x844`）。

**完成标准：** 每条路的步骤脚本都得到 `same` 或 `close`，台账是 `complete`，图你都亲眼看过。

### 5. 在 Wing 里继续

拿掉图廊和没有用到的槽位，运行 Wing 自己的工程检查。导出网页、单个 HTML 文件、小游戏或安装包，每一种都要启动看看：各个平台有各自的条件。安装包需要各平台自己的工具，还要和工程的引擎版本配套。导出 7.7.0 工程前先核对已安装套件或桌面播放器的引擎版本。引擎 7.6.0 配 Wing 1.9.0，Android、iOS 和鸿蒙用 RSDK 1.3.1，电脑版用桌面播放器 0.2.1。安装包里一帧最多画 8 个效果或任意形状的遮罩，文字没有投影，所以每个画面都要在安装包里再看一遍。其余见[打包说明](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/wing-mobile-builds.md)。

**完成标准：** Wing 没有查出错误；网页版在普通浏览器里不带可控时钟也能玩；在旧游戏的地址下，真实存档的副本能够读取，不能读取的话写进报告；报告写好了。

### 工程本身解决不了的

- **平台 SDK**，例如登录、支付、广告、分享。调用仍放在原来的模块里。带过来的脚本库在 `src/sdk`，需要重写的在 `design.md` 里点了名。没有真实服务时，让替身照原作的替身那样回答，并写进报告。交到玩家手里的版本，绝不能让替身假装登录或支付成功。密钥和应用编号由用户提供，不放进工程。
- **服务器。** 两边都连用户的测试服务器，或者在步骤里给两边同样的编造回应。在报告里写明哪些画面是没有服务器时打开的。
- **缺少的图片或声音。** 谁都没有的图片，`rewrite` 会留一个空槽位，并在 `design.md` 里点名。向用户要文件。拿到之前先放一张朴素的替代图，并写在槽位的名称和报告里。要不要做新的美术，由用户决定。
- **原作的错误。** 一眼就能看出来的，可以按本来的意思做对，并写进台账和 `design.md`。会改变游戏平衡或样子的，由用户决定。

### 绝不做的事

- 不写模仿 `egret.*`、`eui.*`、`RES.*`、`dragonBones.*` 的兼容层，不把旧引擎的文件放进新工程。
- 没有对照过的，不说已经完成，要写明是哪一部分。
- 没有做的事不标 `done`，也不靠改步骤脚本让差别消失。
- 不是有意造成的差别，不写成“有意不同”。

### 什么时候换一条路线

- 没有源码时用 `port`，因为 `rewrite` 需要源码；用户现在就要游戏能玩时也用它。重写期间，可以先让移植版给玩家用。
- 原来就是用 `convert` 做的工程，或者用户要求时，用 `convert`。

### 向用户报告

写明版本、可以重复结果的命令、在哪些尺寸下有多少画面是 `same` 和 `close`、测试结果、有意不同的地方、去掉了什么和原因、用了哪些服务、图片或服务器的替身，以及哪些没有检查，例如手机、各种导出和其他浏览器。

## 移植一款游戏

完成操作并在连续两次内存警告后重绘，查看 `compare.json` 的 `renderer.diagnostics`。记录缺页、半尺寸绘制、着色器预算警告和重复上传。采样为零时无法判断纹理质量。单独出现回收后的重复上传只提示性能风险。

1. **先玩原版。** 用本地服务器打开旧游戏能运行的网页版，记下玩家怎样进入每个主要界面。只有源码而无法构建原版时，下面的步骤都不写 `--old`：`compare` 会用工程自己的渲染器来核对白鹭 7，并在报告里写明没有和真正的原版对照过。两边都无法启动时，没有可以检查的内容，请告诉用户缺少什么。
2. **检查工具。** 运行 `egret-migrate doctor`。`commands.port.ready` 和 `commands.compare.ready` 都应为 true，按 `needs` 的提示安装缺少的工具。
3. **移植。** 运行 `egret-migrate port --source <旧工程> --out <新目录>`。
   - 遇到 `PORT_REFUSED` 时，把 `details.problems` 里的每一条都解决，再运行一次。所有问题会一次列出。
   - 除非某一条指明了哪个文件有错，不要为了通过检查而修改游戏代码。常见原因是缺少白鹭 5 模块、缺少编译器，或页面用自己的方式启动游戏。
   - 阅读 `notes`。每一条都是这个工程的实际情况，可能需要处理，例如工程有自己的构建步骤。
   - 查看 `port.json` 里的 `game.typeErrors` 和 `game.firstTypeErrors`。类型错误不会中断移植。知道旧编译器报过哪些错误时，对比一下。
4. **不带步骤先对照一次。** 运行 `egret-migrate compare --ported <新目录> --old <能运行的旧版> --out <对照目录>`，确认两边都能启动，最初的界面一致。
5. **编写步骤。** 列出工程里的场景和面板，写一个步骤脚本走到每一处，并加上：空存档首次启动、完整的一局胜利和一局失败、购买或升级、修改设置、关闭后重新打开并读取存档（`reload()`）。画面移动时，每一两帧拍一张。用 `state` 记录金币、分数和关卡。每次调用前都写 `await`。
   - 游戏停在服务器登录界面时，不要放弃后面的界面。找到打开它们的函数，用 `evaluate` 调用，并交给它编造的数据。每个界面放进单独的 `part`：

     ```js
     await player.part('背包', async () => {
       await player.evaluate(() => window.BagPanel.open([{ id: 1, count: 3 }]));
       await player.step(30);
       await player.shot('背包');
     });
     ```

     在报告里写明哪些界面是这样打开的，并且没有经过服务器。
6. **带步骤对照。** 分别使用设计尺寸、两种手机尺寸（`--view 390x844 --density 3` 和 `--view 412x892 --density 2.625`）和游戏支持的最宽尺寸。宽和高都写双数：白鹭 5 会把画布凑成双数，窗口是单数时两边的舞台就不一样大。微信小游戏和不少手机只有 WebGL 2，用 `--backend webgl2` 再比一遍。要亲自看图，不能只看状态：两张全黑的图也会显示一致。
7. **逐项处理差异。**
   - `different`：打开对照目录的 `index.html`，看标出的像素，再找出它们属于哪个显示对象。只有一边有这张图或这个值时，先看 `failures`：那一边的步骤中途停了。
   - `unsteady`：原版自己两次运行也不同。找出不跟随时钟的内容，例如视频或服务器的回应，并在这张图里避开它。
   - `covered`：当时由原渲染器上屏。玩家看到的画面是对的，只是没有检查到白鹭 7。先在步骤里多等一两秒。仍然如此时，查看 `renderer.reasons`：`pictures` 和 `canvas-size` 说明这个尺寸下的画面超过了白鹭 7 一帧的容量。请降低像素密度再对照一次，并在报告里写明是哪个界面。
   - `incomplete`：阅读 `compare.json` 的 `notes`。步骤失败多半是步骤脚本写错，而不是游戏有问题。
8. **制作发布版。** 用 `port --release` 输出到另一个目录，并与原版的发布版对照。没有原版发布版时不写 `--old`。先核对两边的帧率，也就是页面里的 `data-frame-rate`。调试页面和发布页面可能写得不同，那样按帧移动的内容速度也会不同。
9. **实际运行检查。** 启动发布版，在普通浏览器里不带可控时钟地玩一遍。`window.egret7.status.shown` 应为 `egret7`，`errors` 应为 0。`shown` 一直是 `classic` 时，`reasons` 会说明原因。在线上游戏使用的地址下，用真实存档的副本确认能够读取。

### 完成标准

- `port.json` 对应当前源码，其中的提示已经处理或写进报告。
- 清单上的每个场景和面板都有状态为 `same` 或 `close` 的图。
- 写进报告的对照里，`against` 是 `build`；否则在报告里写明没有和真正的原版对照过。
- 没有剩下 `different` 的图和失败的步骤。每张 `covered` 和 `unsteady` 的图都写明原因，并且没有哪个界面在所有尺寸下都是 `covered`。
- `state` 的值和声音一致，移植版没有新的控制台错误。
- 原版的存档能在移植版里打开。

### 给自己的限制

- 不修改移植结果里的文件，也不手工改图或改状态。要改就改工程，或报告缺陷。
- 有内容没有对照过时，不说游戏已经完成，要写明是哪一部分。

### 向用户报告

写明版本、可以重复结果的命令、在哪些尺寸下对照了多少张图以及最大差值、移植结果里保留了哪些白鹭 5 模块及其大小、哪些内容没有检查，以及限制：结果仍是白鹭 5 工程，也只是网页游戏，无法在白鹭 7 的原生播放器、桌面宿主和小游戏包里运行。要用白鹭 7 继续开发，就需要重写。

## convert 路线

先运行 `inspect --source <工程> --target-host web --engine <egret2d.mjs>`。查看 `routes.targetHost` 里有哪些无法确认或缺失的 `CustomFilter` 能力，以及图片尺寸。切分图集后复核 `engineReview.hosts`。旧 Android 适配器单独运行 `inspect --source <工程> --target-host legacy-android`。223 个 PNG 页号、每页 1,048,576 像素和不支持自定义滤镜这三条只适用于 `openLegacyAndroid`。

阅读与已安装 CLI 版本对应的中文或英文 Egret Migrate 指南，确认源工程目录与全新的输出目录。

Migrate 1.7.1 默认使用引擎 7.7.0。运行 `egret-migrate doctor` 核对本机找到的引擎。要指定其他构建，可给 `doctor`、`inspect`、`convert`、`port`、`study` 或 `review` 加上 `--engine ./egret2d.mjs`。`rewrite` 不接受这个参数。

要同时运行重写后的皮肤和转换后的显示功能，可用 `--with migrate-full,display,skin` 构建。在 `doctor` 中确认 `engine.features.skinUi` 为真。仅有 `display` 的引擎包可能缺少 `createSkinUi`。

检查 `doctor` 的 `engine.features.display` 和 `inspect` 的 `routes.targetHost.display`。用 `--with migrate-full,display` 构建带显示模块的引擎。对照重叠控件的排序与点击目标、透明像素、缓存失效和离场重入。7.5 或精简构建的点击可能回退到几何范围。保留同步 `drawToTexture`。只有在能等待结果的 Web 代码中才显式用 `drawToTextureAsync` 读取已绑定本局引擎的对象。即使开启 `--strict-api`，可选显示功能的提示也不会阻止转换。请逐项核对 `engineReview.hosts.web.pending`。

新工程默认使用白鹭 7.7.0。核对 `doctor` 返回的 `engine.version` 与 `engine.sha256`。自动发现仅选择本地版本为 7.7.0 的 `egret2d.mjs` 或 `@egret/2d`。要用其他构建，就用 `--engine` 或 `EGRET_MIGRATE_ENGINE` 指定并写明版本，例如 `--engine ./egret2d-7.4.0.mjs --engine-version 7.4.0`。未找到目标版本时，提供对应的引擎文件，或安装 `@egret/2d@7.7.0`。转换后核对 `conversion.json` 中的 `target.version` 与 `target.sha256`。`rebuild` 沿用原引擎。保留旧版验收记录，为新引擎单独复测同一场景和存档。

已有工程锁定 7.3.2、7.4.0、7.5.0 或 7.6.0 时，重建仍支持符合要求的独立 RES KTX2 图片。升级到 7.7.0 时，请保留原目录，核对工程 ID，并在同一浏览器、协议、主机和端口下先存档，再用升级版读档。

首先运行 `egret-migrate doctor` 检查环境就绪度（查找本地的 `egret2d.mjs` / `@egret/2d`、`esbuild`、`playwright` 或 `playwright-core`、`qrcode-generator`，并检查 `--with migrate-full` 可选模块的导出标记）。若存在可运行的原版 HTML 构建，先跑通一段完整玩法，记录进入路径、关键交互、视觉反馈以及重开后持久化的存档状态。

迁移白鹭 5.0.14 的《橡皮三国杀》大厅时，按指南使用 `--profile eraser-lobby` 并传入未经修改的仓库根目录，用两个浏览器会话对照原服务端的选房、加入与开局。需要可玩双人牌桌时选择 `--profile eraser-table`，逐座位对照出牌、血量结算与下一局发牌，并单独记录断线表现。

### DragonBones 迁移

工程声明了 dragonBones 时，在检查和转换中都传入 `--auto-bones`。逐组核对 `conversion.json` 的 `original.bones[].playback`，名称有歧义时使用经核对的 `--bones` 映射。保留原始输入和每项 `compat` 原因。对照结果要求保留旧播放器时，在该组映射中添加 `"compatibilityOnly": true`。不得删除不支持的轨道。对于 `bones7`，用 `verify` 核对导出的骨架、图集、贴图和播放器哈希。对照旧版检查姿态、插槽顺序、事件次数、淡入、循环衔接、重开和读档。画面差异与玩法结果分开记录。产物变化后先重建再复验。

新转换的 `bones7` 应标记为龙骨 7.1.2，三个核心文件与 7.1.0 和 7.1.1 逐字节一致。核查旧工程时按原报告中的哈希比对。从原工程重新转换以记录 CSS 纯色背景，固定姿态和视口，对照加色特效、旋转附件的着色和透明边缘。

Migrate 1.3.0 按白鹭 5 的经典变换换算插槽颜色。闪白在所有纹素上与白鹭 5 一致，其他着色也接近白鹭 5，但纯乘数着色与此前的转换结果不同。逐条复核 `MIGRATE_DRAGONBONES_TINT_CLAMPED` 发现（乘数加偏移超过满量程的插槽），与旧版对照其中间调。多段缓动曲线现在会播放每一段。格式不符的曲线会以 `MIGRATE_DRAGONBONES_UNSUPPORTED` 拒绝，并注明动作和帧，应与资源所有者一起修正原数据。1.3.0 之前转换的游戏保留原有颜色和只取第一段的曲线，重新转换后才会更新。

Web 默认检查 `region`。开启平滑且图集匹配、只绑定一次、没有旋转区域、透明留边通过检查时，白鹭 7.2.7 起的共享 WebGL2 和 WebGPU 宿主可使用 `page` 配合 `linear-srgb`。7.2.6 回退到 `linear`，`pixel-crisp` 使用 `nearest`。原生需单独核对实际帧，即使图集有透明留边也须使用 `region`，滤波限于 `linear` 或 `nearest`。

### 用 Migrate 1.7.1 准备经典工程

- 查看 `gap-report` 的 `adapters`，在严格转换前处理需要宿主适配的模块和重复调用。语义检查使用单独安装的 `typescript@5.9.3` 中的原始 `lib/typescript.js`。CLI 在加载前会校验 SHA-256。
- 受支持的 5.0.15、5.1 或 5.2 工程缺少 `manifest.json` 时，在 `gap-report`、`inspect` 和 `convert` 中同时使用 `--auto-source-order` 和 `--typescript`。按实际启动行为核对 `sourceOrderPlan.ordered`。遇到循环依赖或顺序存疑，改用显式的 `--source-order <order.json>`。
- 验证上舞台前能读取内联皮肤部件，上舞台后触发创建回调。传入 `--typescript` 时，给已识别 EUI 控件的 `.skinName` 赋值可以使用匿名 EXML 字面量或同文件常量。含插值或从网络获取的 XML 需要单独适配。
- Web 独立图片在 RES 中声明为 `image`，扩展名用小写 `.ktx2`。确认 7.7.0 浏览器包支持 KTX2，文件仅含单级 2D sRGB UASTC 4×4 图片，带透明通道时须确认颜色分量已乘以 Alpha 并设置了预乘标记。处理 `gap-report` 和 `convert` 对无效文件、扩展名与内容不符或用作图集页的提示。比对源文件和输出文件的字节，核对 `conversion.json` 的 `ktx2` 清单。工程含有这类图片时，才会在 `web/basis/` 中附带校验过的 Basis Universal 2.50 JS、WASM、`LICENSE.txt` 和 `NOTICE.txt`。通过 HTTP 或 HTTPS 提供游戏，在 CSP 中允许 `blob:` Worker，实测浏览器解码和透明边缘。仅检查容器无法确认显示效果。工具不会自动把 PNG 转成 KTX2。图集、字体、需要逐像素读取的图片和原生项目请保留 PNG。
- 若图片带有 `caBX`，请核对 7.7.0 的 Web 纹理限制。重建锁定 7.2.6、7.2.7、7.3.0、7.3.1、7.3.2、7.4.0、7.5.0 或 7.6.0 的工程时也适用。可直接显示的 PNG 仅允许在首个 `IDAT` 前有一个非空 `caBX`，且各块 CRC 必须正确。比对源文件、可编辑工程和 Web 副本的 SHA-256。成功显示不能证明凭据真实。早于 7.2.6 的目标或需要重新编码的原图须单独处理。
- 先复核 `issues.assets`，再决定是否给 `gap-report` 和 `convert` 加上 `--allow-legacy-srgb`。只有已识别的旧版 sRGB 配置可用该参数。其他不支持的配置需重新导出。对照画面颜色并保留 `resourceTransforms`。重建和升级会沿用已记录的自动排序、严格检查和旧版 sRGB 配置授权。

### 转换与验证

1. 运行 `egret-migrate doctor [--cwd <工作目录>] [--engine <egret2d.mjs>]` 与 `egret-migrate gap-report --source <白鹭5工程> [--merge-manifests] [--auto-bones] [--max-sources 4095]`。
   - `gap-report` **无需旧版白鹭专属编译器**：可扫描全部 TypeScript 源码、EXML 皮肤、`.res.json` 资源清单与龙骨三元组，输出精确到 `file:line:column` 的缺口定位、`suggestedAction` 修复建议与 `egret7Equivalent` 白鹭 7 等价写法（如 `egret.Geolocation`、`egret.Video`、`egret.CustomFilter`），并自动输出可复用的龙骨映射（`discoveredBones`）。
   - 运行 `egret-migrate inspect --source <白鹭5工程>`（按需附加 `--merge-manifests`、`--extra-assets <json>`、`--auto-bones` 或 `--max-sources <1..4095>`），分别查看 `routes.web.status` 和 `routes.web.apiReview`。词法扫描无法确认全部行为。
2. 运行 `egret-migrate convert --source <白鹭5工程> --out <白鹭7新工程>`（可显式传入 `--engine`/`--engine-version`/`--esbuild` 或交由零配置自动发现，支持 `--merge-manifests`、`--extra-assets`、`--bones` 或 `--auto-bones`、`--max-sources` 以及 `--preset classic-parity`）。
   - 转换管线会自动展开 `const enum` 并注入 `egret.registerClass(...)` 反射元数据（支撑 `getDefinitionByName` 与 `egret.is`），按支持范围转换多页/文本/XML/JSON 位图字体、`.res.json` 与图集帧 `scale9grid` 九宫格及旋转子图、`particle.GravityParticleSystem` 粒子系统、支持的 EUI 控件与约束布局、多滤镜链（`ColorMatrixFilter`、`BlurFilter`、`GlowFilter`、`DropShadowFilter`）以及龙骨曲线缓动/帧事件/淡入融合/染色，全程不加载旧版白鹭或龙骨运行时。
   - 若编译或皮肤解析报错，直接依据返回 JSON 中精确映射的 `src/*.ts:行号` 或 `*.exml:行:列` 在可编辑副本中修复。首次转换失败时重新运行 `convert`。只对已有 `conversion.json` 的完整转换工程使用 `egret-migrate rebuild --source <可编辑副本> --out <新构建目录>`。
   - 参照 `egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput` 查询实际版本和接口，检查模块和宿主要求。大量使用别名的工程可向 gap-report、inspect 和 convert 传入 `--typescript <可信的 typescript@5.9.3 lib/typescript.js>`。分别检查诊断和选中脚本的结果。重建和升级时须再次传入该参数，已开启的严格检查会保留。插入或删除页面后核对 TabBar 和 ViewStack 的选择状态。分别记录原版和各适配副本的结果。保留完整浏览器文件清单，包含转换时可能生成的 `legacy-layout.json`。注明外部 SDK、源码改动和最后验证到的玩法步骤。
   - 目标为 7.7.0 时核对引擎文件与可选模块。用 `convert --strict-api` 在发现 API 或引擎功能缺口时停止。更新已转换工程时使用 `upgrade --engine <egret2d.mjs> --engine-version 7.7.0`，指定源工程和新目录，不带显示和交互参数即可保留原设置。复核工程 ID、两份摘要和实机存档。共享场景每个检查点各保存一张同名截图。审阅 `comparison.json`，仅在阈值经过确认后启用 `verify --old <index.html> --max-changed <0..1>`，列出未验收或缺失的功能。
3. 动态界面需验证替换数据模型、双向状态切换、`ArrayCollection` 增删改、`Scroller` 惯性投掷滚动与虚拟化 `List`/`TileLayout`，以及龙骨 `EventObject` 事件回调、动作融合和插槽换装。
4. 运行 `egret-migrate verify --converted <白鹭7新工程> --scenario <场景脚本.mjs> --out <证据目录>`（传入 `--old <旧版HTML>` 执行原版与转换版的同场景对照；无旧版编译产物时可省略 `--old`，独立执行 `first-action`、`round-finished`、`restart`、`first-action-after-restart`、`save-restored` 五步闭环验收）。
5. 使用 `egret-migrate upgrade --source <已验证工程> --out <升级版工程> --preset hd-smooth|pixel-crisp|mobile-ergonomic` 合成白鹭 7 升级体验（在完整保留 `projectId` 存档命名空间的前提下，开启 WebGPU 优先渲染、2× HiDPI 超清或像素整数倍缩放、硬件采样快路径、静态图层缓存、移动端 44px 触控热区自适应扩展，以及面向无障碍与浏览器 Agent 的实时 EUI DOM ARIA 语义树投影），随后再次执行 `egret-migrate verify` 验证，并可按需运行 `egret-migrate preview --run <证据目录> --address <局域网IPv4>` 生成真机扫码预览。

成功的迁移交付可编辑的白鹭 7 源码工程、包含所需运行时文件的 Web 构建、通过验收的玩法检查点报告以及可选的白鹭 7 体验升级产物。缺少依赖、源码、权限或外部服务端时，保留已有产物并准确报告阻碍和已完成的步骤。未经用户授权不得外发源码或报告。

接手兼顾原生路线的陌生工程时，同时查看 `egret-migrate inspect` 输出的 `routes.web.nextAction`、`routes.android.nextAction` 与 `routes.hostUsage`。详见[双路线接手说明](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/README.zh-CN.md#选择目标前同时查看两条路线)。
