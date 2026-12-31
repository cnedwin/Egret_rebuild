# 诊断码说明

[English](DIAGNOSTICS.md) | 简体中文

Egret Migrate 停下来或需要提醒时，会给出一个诊断码。本页逐个说明工具发现了什么、接下来怎么办。命令的用法见 [README](README.zh-CN.md)；`study`、`rewrite` 和 `review` 的详细说明见[把白鹭 5 游戏重写成白鹭 7 游戏](REWRITE.zh-CN.md)，`port` 和 `compare` 的详细说明见[移植白鹭 5 游戏](PORT.zh-CN.md)。

## 诊断码出现在哪里

命令失败时，退出码为 1，并在标准错误里写一行 JSON。直接在终端里运行 `auto`、`guard` 和 `web` 时，它们用文字说明原因，最后写上诊断码。JSON 是这样的：

```json
{"status":"failed","diagnostic":{"code":"…","message":"…","details":{}},"next":"…"}
```

请按 `code` 在本页查找。`message` 和 `details` 指出相关的文件、行或数值。有别的命令可以帮忙时，才会出现 `next`。

- `port` 读完整个工程才停下，所以运行一次就能列出全部问题。错误本身是 `PORT_REFUSED`，具体问题在 `details.problems` 里，每条都有自己的 `code`、`path` 和 `message`。提示不会阻止移植，写在报告和 `port.json` 的 `notes` 里。
- `inspect` 把诊断码写在 `conversion.reasons`、`conversion.diagnostics` 和 `findings` 里。`gap-report` 把诊断码写在 `issues`、`admission` 和 `findings` 里。`findings` 里的内容不会阻止转换。
- 对 5.3 工程，`convert` 把没有解决的问题集中写在 `MIGRATE_REVIEW_REQUIRED` 的 `details.reasons` 和 `details.diagnostics` 里。
- `convert` 做出来的游戏在运行时会抛出以 `LEGACY_` 开头的诊断码。请在浏览器控制台或被拒绝的 Promise 里，查看错误对象的 `code`。`port` 做出来的游戏运行在自己的白鹭 5 模块上，不会抛出这些诊断码。

不以 `AUTO_`、`GUARD_`、`WEB_`、`STUDY_`、`REWRITE_`、`REVIEW_`、`PORT_`、`COMPARE_`、`MIGRATE_` 或 `LEGACY_` 开头的错误码来自 Node.js。`ERR_PARSE_ARGS_UNKNOWN_OPTION` 表示命令没有这个参数，`ENOENT` 表示文件或目录不存在，`EEXIST` 表示输出目录已经存在。

移到白鹭 7 有三条路线。`rewrite` 建出一个新的白鹭 7 工程，游戏的行为在里面重新写。`port` 保持工程原样，由白鹭 7 画出舞台。`convert` 把工程改写成白鹭 7 的显示对象，只接受它认识的写法。下文写着“改用 `port`”时，运行这条命令，工程不需要为此修改：

```sh
egret-migrate port --source <工程或已发布的网页版> --out <新目录>
```

## auto、guard 和 web

`auto` 会运行下面的 `study`、`rewrite` 和 `review`。它们出错时，`auto` 的诊断码是 `AUTO_STEP`，`message` 以那条命令的名字开头，后面是它的原话。`guard` 自己做对照，所以会直接带着 `REVIEW_OUTPUT`、`COMPARE_BROWSER` 这样的诊断码结束。解决原因以后，再运行同一条命令；`auto` 会从原来的地方继续。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `AUTO_ARGUMENTS` | `--source` 目录缺少白鹭的 `egretProperties.json` 或 Cocos Creator 3.8 的工程 `package.json`，`--run` 属于另一场迁移，或指定的引擎文件不存在。步骤文件也可能缺失、重名或从目录外导入代码。 | 按 `message` 中的提示核对路径，包括 `--engine` 和 `EGRET_MIGRATE_ENGINE`。从旧工程目录启动时可以省略 `--source` 和 `--out`。 |
| `AUTO_OUTPUT` | 新工程的目录或迁移目录里已经有别的东西，放在了旧工程里面，或者做到一半的新工程不在原来的地方了。 | 按 `message` 说的，用 `--out` 或 `--run` 指定旧工程以外的新目录，或者把新工程搬回原处。 |
| `AUTO_RUNNING` | 另一个进程正在做这次迁移，`message` 写着是哪个，还有它的网页地址。 | 打开那个网页看，或者先用 Ctrl+C 让它停下。如果那个进程其实是别的程序，就删掉迁移目录里的 `running.json`。 |
| `AUTO_STATE` | 迁移目录是别的版本写的，记录格式不一样。 | 用开始时的那个版本继续，或者换一个新目录重新开始。 |
| `AUTO_GIT` | 没有装 Git，或者比 2.34 旧；新工程被收进了更大的 Git 仓库；或者 Git 拒绝了新工程里的某一步。 | 安装或更新 [Git](https://git-scm.com)，然后新开一个终端，再运行同一条命令。如果已经装了，照 `message` 说的做，例如关掉正在占用某个文件的程序。 |
| `AUTO_INSTALL` | npm 没能装好某个工具，或者装好了却不能用。`message` 里写着是哪一种原因：连不上网、磁盘满了、没有写入的权限，或者网上暂时没有这个文件。断网和刚发布的文件会先自己再试几次。 | 按 `message` 说的做，再点**再试一次**，或者重新运行 `auto`，已经下好的不用再下。也可以自己装好这个包，再用 `--typescript`、`--playwright`、`--engine` 或 `--wing` 指定它的位置。 |
| `AUTO_BROWSER` | 电脑上没有 Chrome 或 Edge，下载浏览器也没有成功。 | 检查网络，再运行同一条命令。也可以自己装一个 Chrome 或 Edge。 |
| `AUTO_WING` | `--wing` 指定的地方没有 Egret Wing，或者它没有启动，或者拒绝了请求。 | 运行 `auto` 时，看迁移目录里的 `wing/wing.log`。运行 `guard` 和 `web` 时，看 `~/.egret-migrate/wing/wing.log`，Windows 上是 `%LOCALAPPDATA%\egret-migrate\wing\wing.log`。 |
| `AUTO_ENGINE` | Wing 没能取回工程需要的引擎。 | 检查网络，再运行一次。 |
| `AUTO_AGENT` | 这台电脑上没有能写游戏的 Agent，或者 `--agent` 写的是别的东西。 | 装好 Claude Code、Codex 或 WorkBuddy 的命令行，再运行一次。`--agent` 可以写 `claude`、`codex`、`workbuddy`，或一个导出函数的模块。 |
| `AUTO_ORIGINAL` | 原作运行不起来，没有东西可以对照。Cocos Creator 的工程还有这些情况：不是 3.8 版的，缺了 `.meta` 文件，没有网页版，网页版不是用现在的源码构建的或者混淆过，或者游戏里有带不过来的 3D 模型或 Spine 动画。 | `message` 写着原因，Cocos Creator 的工程还写着办法。白鹭 5 的办法见 [port：会停下的问题](#port会停下的问题)。用 `--old` 可以改玩你指定的那份旧版，用 `--anyway` 可以不带 3D 模型和 Spine 动画往下做。 |
| `AUTO_STEP` | `auto` 运行的某条命令没有给出报告就结束了。 | `message` 里是它最后的话。再运行一次 `auto`，会从这一步接着做。 |
| `AUTO_EXPORT` | Wing 导出的网页没能解开。 | 再运行一次。如果还是这样，请连同 Wing 的版本号反馈给我们。 |
| `GUARD_INPUT` | 工程不是 Wing 工程，或者不在 Git 里；`--from` 写的版本不存在；或者 `design/steps` 里没有步骤脚本。 | 按 `message` 改正。 |
| `WEB_INPUT` | 这个文件夹不是 Egret Wing 的工程。 | 在新工程的文件夹里运行 `web`，或者用 `--project` 指出它。 |
| `WEB_OUTPUT` | 要放网页的文件夹已经存在，里面是别的东西。里面的文件一个也没有动。 | 用 `--out` 换一个文件夹。 |

## study、rewrite 和 review

原作有问题、运行不起来时，`study` 不会停下。它写出的 `README.md` 在“What stops it from running”里列出这些问题，文字和 `port` 给出的一样。

原作没能运行时，`study` 的退出码是 1。有画面、声音或数值是 `different`，步骤中途停下，只有重写版报出错误，或者台账没有填完时，`review` 的退出码是 1。那是结果，没有诊断码，含义见[重写指南](REWRITE.zh-CN.md)。`study` 和 `review` 试玩游戏的办法和 `compare` 一样，所以也可能给出 `compare` 的诊断码。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `STUDY_SOURCE` | `--source` 不是目录，或者里面没有游戏：没有 `egretProperties.json`，没有 Cocos Creator 3.8 工程的 `package.json`，也没有同时具备 `index.html` 和 `manifest.json`。也可能是别的版本的 Cocos Creator 工程，或者 `assets` 里缺了 `.meta` 文件。 | 传入工程目录，或 `egret publish` 生成的目录。Cocos Creator 3.0 到 3.7 的工程，请先复制一份，用 3.8 打开，让它自动升级。复制 Cocos Creator 工程时，要把 `.meta` 文件一起带上。 |
| `STUDY_INPUT` | `--steps` 指定的文件不存在、读不出来，或者没有默认导出函数；或者 `--old` 指定的目录里没有 `index.html`。 | 按 `message` 改正对应的参数。 |
| `STUDY_TYPESCRIPT` | 没有找到 TypeScript 5，读源码要用它。 | 运行 `npm install --save-dev typescript@5.9.3`，或用 `--typescript <5.x 模块>` 指定。其他主版本不能用。 |
| `STUDY_OUTPUT` | 输出目录已经存在，或者在旧工程里面。 | 换一个旧工程外面的新目录。 |
| `STUDY_NOT_BEGUN` | 出现在报告的 `stops` 里：游戏的网页打开了，但游戏没有启动，或者步骤脚本一张图也没有拍。出了什么错，写在 `message` 里；没有出错，就是在等网址里的参数、登录或服务器，或者网页版缺了文件（缺的列在 `absent` 里）。 | 看读懂目录里的截图。缺文件时，用 `--old` 指定一份完整的网页版。用 `--query 名字=值` 把网页需要的参数传进去，每个参数写一次；或者写一份能越过这一步的步骤脚本，再重新读懂。步骤脚本用 `await player.shot('start')` 拍图。 |
| `STUDY_NO_BUILD` | 出现在报告的 `stops` 里：Cocos Creator 的工程里没有网页版，所以没法把原作跑起来看。其余的内容都已读好。 | 用 Cocos Creator 打开工程，点「项目 → 构建发布」，新建一个「Web 手机端」的构建任务，勾上「调试模式」再构建，然后重新读懂。网页版放在别处时，用 `--old <目录>` 指出来。 |
| `REWRITE_INPUT` | `--study` 不是 `study` 写出的目录，或者是另一款游戏的，`--source` 是已发布的网页版，Cocos Creator 工程里没有能读的场景、或者 `assets` 里的文件旁边缺了 `.meta`，或者 `--id` 里有小写字母、数字和连字符以外的字符。 | 按 `message` 改正对应的参数。拷贝 Cocos Creator 工程时，要把 `.meta` 文件一起带上。没有源码的游戏不能重写，请改用 `port`。 |
| `REWRITE_TYPESCRIPT` | 没有找到 TypeScript 5，读源码要用它。 | 运行 `npm install --save-dev typescript@5.9.3`，或用 `--typescript <5.x 模块>` 指定。其他主版本不能用。 |
| `REWRITE_OUTPUT` | 输出目录里已经有东西，或者在旧工程里面。 | 换一个旧工程外面的新目录。 |
| `REVIEW_INPUT` | `--study` 不是 `study` 写出的目录，`--game` 或 `--project` 不是目录，`--game` 里既没有网页版也没有工程，或者 `--steps` 指定的文件不合要求。 | 按 `message` 改正对应的参数。在 Wing 里导出网页版，用 `--game` 指定它的目录，用 `--project` 指定工程。 |
| `REVIEW_LEDGER` | 工程里的 `design/ledger.json` 不是有效的 JSON。 | 改正语法。 |
| `REVIEW_OUTPUT` | `review` 或 `guard` 的输出目录已经存在。 | 换一个新目录。 |

## 着色器

`study`、`rewrite`、`review` 和 `gap-report --typescript` 给每个 `CustomFilter` 一个结论：可自动、可转但要留意，或要人工。每条提示都带 TypeScript 的行号、着色器里的行号和下一步。白鹭 7 着色器编译器不接受的写法也在这里，名字是 `SHADER_` 加编译器自己的代码。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `SHADER_SOURCE_FROM_RUN` | 着色器是运行时才拼出来的，用的是运行时抓到的那一份。 | 看看游戏别处会不会拼出另一份，有就把那里也玩到。 |
| `SHADER_SOURCE_UNKNOWN` | 源码里读不出着色器文本，运行时也没有见到。 | 用 `study --steps <文件>` 玩到用它的地方，或在源码里把文本写成常量。 |
| `SHADER_SOURCE_EMPTY` | 片元着色器是空的，原作里它什么也不画。 | 去掉这个滤镜，或查清原作的意图。 |
| `SHADER_INNER_FIELD` | 游戏直接改白鹭 5 的内部字段，例如 `$fragmentSrc`。 | 每份文本各建一个滤镜，用改 `filters` 来切换。 |
| `SHADER_VERTEX_DEFAULT` | 顶点着色器做的就是默认的事，交给引擎。 | 不用做什么。 |
| `SHADER_VERTEX_MOVES` | 顶点着色器会移动顶点，白鹭 7 的二维着色器不移动顶点。 | 改成在片元着色器里移动取色位置，或用 `Mesh2D` 由游戏移动顶点。 |
| `SHADER_SECOND_PICTURE` | 着色器还读第二张图：要么是游戏自己绑的，要么把对象自己的图读了两次。 | 用 `createShader2D` 改写，把图写在 `textures` 里。 |
| `SHADER_UNIFORM_WORKED_OUT` | 参数的初始值是游戏算出来的，例如来自构造函数的参数。 | 新游戏创建滤镜时，传给 `create…Filter({ … })`。 |
| `SHADER_UNIFORM_MISSING` | 着色器读了一个游戏没给值的参数，当时是 0。 | 确认 0 就是要的值。 |
| `SHADER_UNIFORM_LIST` | 有个参数既不是数也不是 `{ x, y, z, w }`。 | 给每个名字一个数。 |
| `SHADER_TEXTURE_SIZE` | 着色器读 `uTextureSize`：直接画时是整张图集的大小，经过离屏画布时是对象的大小。 | 看 `review` 的图，图换了图集时尤其要看。 |
| `SHADER_SCREEN_PLACE` | 着色器读 `gl_FragCoord`，结果随画布大小变。 | 改用图上的位置，或在各种大小下都对照。 |
| `SHADER_SHEET_COORDINATES` | 对象显示的是图集里的一块，坐标是整张图集上的。 | `convert` 保留图集，不受影响。`rewrite` 把图集切成单张图，坐标在对象上从 0 到 1：按提示给出的换算式计算图案。 |
| `SHADER_TWO_WAYS` | 原作有时直接画，有时经过离屏画布，两种画法坐标不同。 | 两种情形都对照。 |
| `SHADER_PADDING` | 滤镜会画到对象外面。 | 看图里的边缘。 |
| `SHADER_IN_A_ROW` | 对象上叠了不止一个滤镜。 | 保持顺序；`convert` 不接受 `CustomFilter` 和别种滤镜混用。 |
| `SHADER_UNDER_CACHE` | 它在 `cacheAsBitmap` 下面，原作只在重建缓存时才画。 | 想好它该不该动。 |
| `SHADER_WITHOUT_ALPHA` | 着色器不理会对象的透明度。 | 对象不渐隐就不用管。 |
| `SHADER_LOW_PRECISION` | 着色器用了 `lowp` 或 `mediump`，白鹭 7 算得更细。 | 图案靠误差生成时看一眼图。 |
| `SHADER_BY_FRAME` | 参数每帧加一步。新文件按秒推进，快慢照原作的帧率。 | 把这一帧的秒数传给 `advance…`。 |
| `SHADER_MOVES_ITS_OWN_WAY` | 参数的变化不只是每帧加一步：来回变、用缓动，或按经过的时间算。 | 把那几行重写一遍，设置 `filter.uniforms`。 |
| `SHADER_BACKEND_MISMATCH` | 着色器对照页没有使用指定的渲染后端，或未能报告后端。 | 核对每条绘制路径的 `requestedBackend` 和 `backend`。在支持指定后端的设备复测，不能用差异说明豁免。 |
| `SHADER_NOT_SEEN` | 运行时没有玩到画它的地方。 | 加一份走到那里的 `--steps`，重跑 `study`。 |
| `SHADER_OLD_NOT_DRAWN` | 原作的白鹭 5 在这里画不出这个着色器。 | 看旁边的报错，在有显卡的机器上跑 `review`。 |
| `SHADER_OLD_NO_EFFECT` | 原版加不加着色器都一样，证明不了什么。 | 玩到它看得出来的时刻。 |
| `SHADER_OLD_STOOD_STILL` | 参数在变，原版各个时刻的画面却一样。 | `study` 跑久一点，或换步骤。 |
| `SHADER_FEW_MOMENTS` | 会动的着色器至少要对照三个时刻。 | 在那里让 `study` 多跑一会。 |
| `SHADER_NEW_NOT_DRAWN` | 新工程里的那个文件画不出来。 | 看旁边的报错。 |
| `SHADER_NEW_NO_EFFECT` | 新的一边加不加着色器都一样。 | 检查参数名和 `filters`。 |
| `SHADER_NEW_STANDS_STILL` | 原版在动，新的一边不动。拿一张图顶替着色器不算迁移。 | 用真正的着色器，每帧调用 `advance…`。 |
| `SHADER_PICTURE_DIFFERS` | 某个时刻有超过 2% 的像素不同。 | 并排看两张图，着色器的提示里写着可能的原因。 |
| `SHADER_SOFTWARE_RENDERER` | 图是软件渲染画的。 | 要下真机结论，先在有显卡的机器上跑 `review`。 |
| `SHADER_NOT_WORN` | 走过的这条路上原作用了这个着色器，新游戏没有用。 | 在原作设置 `filters` 的地方也设上。 |
| `SHADER_NUMBERS_STAND_STILL` | 新游戏用了着色器，参数却一直不变。 | 在那个界面里每帧调用 `advance…`。 |

## port：会停下的问题

这些诊断码在 `PORT_REFUSED` 的 `details.problems` 里。此时还没有写出任何文件，全部解决后可以原样再运行一次同一条命令。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `PORT_REFUSED` | 至少有一个问题挡住了移植。 | 看 `details.problems`，按下面各行逐条解决。 |
| `PORT_SOURCE` | `--source` 不是目录；或者目录里没有 `egretProperties.json`，也没有同时具备 `index.html` 和 `manifest.json`。 | 传入含有 `egretProperties.json` 的工程目录，或 `egret publish` 生成的目录。 |
| `PORT_JSON` | `egretProperties.json` 或 `manifest.json` 不是合法的 JSON，`path` 指出是哪一个。 | 改正语法。`manifest.json` 由白鹭 5 构建生成，可以重新运行 `egret build`，也可以删掉它，由 `port` 自己排出脚本顺序。已发布的网页版请重新发布。 |
| `PORT_CLASSIC_MODULES` | `--classic-modules` 指定的目录里没有 `egret/egret.js`。 | 传入直接含有 `egret/egret.js`、`egret/egret.web.js` 和 `eui/eui.js` 的目录。在白鹭 5 引擎里，它是 `build` 目录。 |
| `PORT_MODULES_MISSING` | `egretProperties.json` 列出的引擎模块，有几个在工程里没有副本，`modules` 列出了名字。 | 在工程里运行 `egret build -e`，它会把模块放进 `libs/modules`。也可以用 `--classic-modules` 指定白鹭 5 引擎的 `build` 目录。 |
| `PORT_MODULE_MISSING` | 引擎模块有 `egret.js`，旁边却没有 `egret.web.js`。 | 运行 `egret build -e` 补回来，或用 `--classic-modules` 指定白鹭 5 引擎的 `build` 目录。 |
| `PORT_LIBRARY_MISSING` | 某个库不在 `egretProperties.json` 里 `path` 所写的目录中。 | 从工程的代码仓库恢复这个目录，或改正 `path`。 |
| `PORT_ENGINE_UNSUPPORTED` | 引擎脚本的版本不在 5.1.0 到 5.4.1 之间。 | 对工程，用 `--classic-modules` 指定这个范围内的引擎模块。对已发布的网页版，改为移植它的源工程。 |
| `PORT_PAGE` | 找不到启动游戏的页面：没有 `index.html`，没有 `template/web/index.html`，或 `--page` 指定的页面不存在。也可能是页面里没有 class 为 `egret-player` 的元素，入口类就写在这个元素上。 | 恢复页面或这个元素，或用 `--page <index.html>` 指定另一个页面，路径从工程目录写起。 |
| `PORT_PAGE_SCRIPTS` | 页面既没有读取 `manifest.json`，也没有用 `<script>` 标签列出 `egret.web.js`，工具不知道该把白鹭 7 渲染脚本放在哪里。 | 用 `<script>` 标签列出 `egret.web.js`，或像标准页面那样从 `manifest.json` 启动游戏。对工程，还可以用 `--page <index.html>` 换一个页面。 |
| `PORT_TYPESCRIPT` | 没有找到 TypeScript 5，`bin-debug` 里上次构建的脚本也不全。 | 运行 `npm install --save-dev typescript@5.9.3`，或用 `--typescript <5.x 模块>` 指定。其他大版本不能用。 |
| `PORT_TSCONFIG` | `tsconfig.json` 有语法错误，`message` 是 TypeScript 给出的原文。 | 改正 `tsconfig.json`。 |
| `PORT_SOURCES` | `tsconfig.json` 没有包含任何 TypeScript 源码。 | 改正 `include` 或 `files`，让它们包含游戏的源码。 |
| `PORT_SOURCE_MODULE` | `path` 指出的源码里有 `import` 或 `export` 语句，它因此成了模块，白鹭 5 的页面加载不了。 | 改用全局名称或 `namespace`。如果工程用自己的构建来打包模块，先用那个构建发布，再移植发布出来的目录。 |
| `PORT_SOURCE_SYNTAX` | `path` 指出的源码有语法错误，生成的脚本无法运行。这个诊断码也可能出现在 `notes` 里，并带有行号，那表示脚本已经写出，但内容可能不对。 | 改正源码，重新移植。 |
| `PORT_SOURCE_CYCLE` | `files` 列出的源码互相继承对方的类，没有可用的加载顺序。 | 把父类移到单独的文件里。 |
| `PORT_ENGINE` | 找不到带版本号和移植所需接口的引擎文件。 | 用 `--engine ./egret2d.mjs` 指定本地构建，或安装 `@egret/2d@7.7.0`。 |
| `PORT_ESBUILD` | 工具是从源码仓库运行的，需要先构建渲染脚本，却没有找到 esbuild。npm 包不需要这一步。 | 安装 esbuild，或用 `--esbuild <模块>` 指定。 |
| `PORT_OUTPUT` | 输出目录已经存在，或者在工程里面。 | 换一个工程外的新目录。 |

## port：只是提示

移植已经完成。这些诊断码在报告的 `notes` 里，大多不需要处理。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `PORT_COMPILED_SCRIPTS` | 没有找到 TypeScript 5，所以用了上次构建留在 `bin-debug` 里的脚本。之后修改的源码不在其中。 | 运行 `npm install --save-dev typescript@5.9.3` 后重新移植，或在移植前先运行 `egret build`。 |
| `PORT_MANIFEST_STALE` | `manifest.json` 没有列全源码，加载顺序已经重新推算。 | 一般不用处理。如果游戏启动时出错，运行 `egret build` 更新 `manifest.json`，再重新移植。 |
| `PORT_ENGINE_VERSION` | `egretProperties.json` 写的版本与引擎脚本不同，以脚本为准。 | 脚本正是你要的版本时，不用处理。否则用 `--classic-modules` 指定正确的模块。 |
| `PORT_MODULE_REPLACED` | 工程列出了 `res` 模块，后来的白鹭 5 版本已经没有它，所以改用了 `assetsmanager`。 | 检查游戏能否正常加载资源。 |
| `PORT_MODULE_UNUSED` | `egretProperties.json` 列出了一个没有脚本的模块，而上次构建生成的 `manifest.json` 也没有列出它。上次构建没有用到它，移植结果也没有。 | 不用处理，也可以删掉这一项。如果游戏需要这个模块，恢复它的目录后重新移植。 |
| `PORT_PAGE_CHOICE` | `index.html` 和 `template/web/index.html` 启动游戏的设置不同，`message` 列出了差别。帧率不同时，按帧移动的内容速度也会不同。 | `path` 指出的页面正确时，不用处理。否则用 `--page` 指定另一个页面，重新移植。 |
| `PORT_PAGE_FILE` | 页面引用了工程里没有的文件，包括 `libs/` 里的文件。 | 恢复这个文件，或从页面里删掉引用。 |
| `PORT_THEME` | `path` 指出的主题文件不是合法的 JSON，已原样复制；或者它在工程外面，没有复制。`message` 说明是哪一种。 | 改正语法，或把主题移进工程，再重新移植。 |
| `PORT_THEME_LIST` | 主题开启了 `autoGenerateExmlsList`，所以移植结果里的皮肤清单已重新生成。`message` 写明增加了几个皮肤，去掉了几个已不存在的皮肤。工程本身没有改动。 | 不用处理。如果少了皮肤，恢复它的文件后重新移植。 |
| `PORT_BUILD_STEPS` | `scripts/config.ts` 还会运行别的构建插件，`port` 不运行它们，`message` 列出了名字。 | 如果游戏需要这些插件生成的文件，先运行那个构建，或把文件加进工程，再重新移植。 |
| `PORT_FILES_LEFT` | 工程目录里的这些文件和目录，页面和代码都没有提到，所以没有复制。 | 如果游戏需要其中某一个，把它移到 `resource` 里，或复制到移植结果的 `web` 里。 |
| `PORT_LINKS_LEFT` | 工程里有些链接指向不存在的文件，或指回它所在的上层目录，`message` 列出了它们。其余文件都已复制。 | 如果游戏需要其中某一个，恢复它指向的文件后重新移植。 |
| `PORT_NOT_MINIFIED` | 没有找到 esbuild，所以这个发布版的脚本没有压缩。`path` 指出某个脚本时，表示 esbuild 读不了它，已原样复制。 | 在意体积时，安装 esbuild 后重新移植。`path` 指出脚本时，只要游戏能运行就不用处理。 |

## compare

以下四个引擎警告计入 `renderer.diagnostics.warnings`。

- `BACKEND_FALLBACK` 自动选择后端时发生回退。请按实际后端记录结果。
- `TEXTURE_MEMORY_SHORT` 设备没有足够的纹理空间。 核对 `peakMissing` 和 `peakHalved`，减少同时可见的图页或缩小图片。
- `FRAME_SHADER_BUDGET` 单帧着色器用量超过预算。 检查同时使用的材质、纹理组合和离屏绘制次数。
- `SHADER2D_COMPILE_FAILED` 指定后端没有编译成功。 在同一后端单独检查着色器源码和参数。

两边的游戏不一样时，`compare` 的退出码也是 1。那是对照结果，没有诊断码，各种状态的含义见[移植指南](PORT.zh-CN.md)。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `COMPARE_INPUT` | 某个参数不合要求：`--ported` 不是 `port` 写出的目录，`--old` 里没有 `index.html`、缺少页面要加载的脚本，或者它的 `manifest.json` 不是 JSON，`--view` 不是 `720x1280` 这样的尺寸，`--storage` 指定的文件不是 JSON，`--raster` 不是 `gpu` 或 `cpu`，`--steps` 指定的文件没有默认导出函数，或者输出目录已经存在。 | 按 `message` 改正对应的参数。`--old` 还没有构建过时，先构建原版，或不写这个参数。 |
| `COMPARE_BROWSER` | 没有找到 Playwright，或者没有一个 Chromium 浏览器能启动。工具依次尝试 Playwright 自带的浏览器、Chrome 和 Edge。`study` 把这一条写进 `stops`，已经读到的内容照样写出来。 | 运行 `npm install --save-dev playwright-core`，或用 `--playwright <模块>` 指定。要用其他浏览器，用 `--executable <浏览器>` 指定。 |

## 任何命令

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `MIGRATE_ARGUMENTS` | 缺少必填参数，没有这个命令，取值超出范围，或者两个参数不能同时使用。也可能是命令需要 esbuild、Playwright 或白鹭 7 浏览器文件，却没有找到。 | 按 `message` 处理：它会写明缺了什么或哪里拼错了，并给出这条命令的参数。`egret-migrate doctor` 会列出缺少的工具。 |
| `MIGRATE_NODE` | 这台电脑上的 Node.js 太旧。`auto`、`guard` 和 `web` 一开始就检查，其他命令在用到它没有的功能时才会停下。 | 从 [nodejs.org](https://nodejs.org) 安装 Node.js 26 或更新的版本，重新打开终端，再运行同一条命令。 |
| `MIGRATE_FAILED` | 错误本身没有诊断码。例如参数指定的文件里 JSON 损坏，或者 `--steps` 文件有语法错误。 | 看 `message`，它是原始错误的文字。 |

## convert、inspect 与 gap-report

`convert` 只接受它知道怎样改写的内容。`gap-report` 会列出这些问题和相关文件，并在 `recommendedConvertFlags` 里给出值得一试的参数。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `MIGRATE_REVIEW_REQUIRED` | `convert` 遇到了自己解决不了的问题。`details.reasons` 列出它们的诊断码，`details.diagnostics` 有更多细节。 | 在本表里逐个查找，或改用 `port`。 |
| `MIGRATE_VERSION_UNSUPPORTED` | 命令不支持这个白鹭 5 版本。`convert` 支持 5.1.7、5.1.9、5.2.x、5.3.x，以及 5.0.15 的 Egret Wing 工程。`compile-classic` 和安卓构建检查只支持 5.3.x。 | 改用 `port`，它支持 5.1.0 到 5.4.1。如果只是 `egretProperties.json` 里的 `engineVersion` 和 `compilerVersion` 不同，把它们改成一致。 |
| `MIGRATE_MODULE_UNSUPPORTED` | `egretProperties.json` 列出的某个模块不是白鹭自带的，或者带有自己的 `path`。也可能是没有列出 `egret`。 | 改用 `port`，它会保留第三方库。要用 `convert`，删掉这一项，把纯 TypeScript 代码移进 `src`，其他调用用 [`provideBindings`](compat/README.zh-CN.md) 提供。 |
| `MIGRATE_BOOTSTRAP_ADAPTER` | `manifest.json` 的 `initial` 除了白鹭自带的模块，还加载了别的脚本。`inspect` 的 `inventory.scripts.extraInitial` 列出了它们。 | 与 `MIGRATE_MODULE_UNSUPPORTED` 相同。 |
| `MIGRATE_TARGET_UNSUPPORTED` | `egretProperties.json` 的 `target.current` 不是 `web`。 | 如果游戏也能在浏览器里运行，把它改成 `web`。也可以改用 `port`，它不读这个字段。 |
| `MIGRATE_ENTRY` | `index.html` 里 class 为 `egret-player` 的 `<div>` 不是恰好一个，或者它的某项设置不被接受：入口类名里有点号，内容宽高不是 1 到 8192 的整数，缩放模式不认识（例如 `noScale`），或者帧率不是 1 到 240 的整数。 | 改正这项设置，或改用 `port`。 |
| `MIGRATE_HTML_BOOTSTRAP` | 5.3 工程的页面除了列出脚本和调用 `egret.runEgret();`，还有别的内容，例如自己的脚本、按钮、链接或事件处理。读取 `manifest.json` 的标准页面也算在内。`convert` 会写一个新页面，这些内容都不在里面。 | 改用 `port`，它会保留页面。要用 `convert`，把页面精简成按 `manifest.json` 的顺序列出脚本，再调用 `egret.runEgret();`。 |
| `MIGRATE_SOURCE_ORDER` | 不知道脚本的加载顺序：`manifest.json` 的 `game` 缺失、为空，或有不在 `bin-debug` 里的条目，或者 `--source-order` 给出的列表对不上。 | 运行 `egret build` 更新 `manifest.json`，或用 `--source-order <json>` 传入由 `src/….ts` 路径组成的列表。5.3 之前的工程没有 `manifest.json` 时，可以用 `--auto-source-order` 加 `--typescript`。`port` 会自己排出顺序。 |
| `MIGRATE_SOURCE_ORDER_CYCLE` | `--auto-source-order` 发现几个源码在加载时互相需要，`details.cycle` 列出了它们。 | 自己写好顺序，用 `--source-order <json>` 传入。也可以改用 `port`，它只要求父类排在子类前面。 |
| `MIGRATE_SOURCE_LIMIT` | 源码数量超过上限。没有另外指定时，上限是 512。 | 加上 `--max-sources <1..4095>`。`port` 没有这个限制。 |
| `MIGRATE_SOURCE_MISSING` | `manifest.json` 列出的脚本，有几个在 `src` 里找不到源码。`inventory.scripts.missingSources` 列出了它们。 | 清单比工程旧，运行 `egret build` 更新。`port` 会略过这些名字。 |
| `MIGRATE_UNLISTED_SOURCE` | `src` 里有 `manifest.json` 没有列出的源码。`inventory.scripts.unlistedSources` 列出了它们。 | 运行 `egret build` 更新清单，或删掉不再使用的源码。`port` 会自动加上它们。 |
| `MIGRATE_INPUT_FILE` | 命令需要的文件不存在、过大，或者不是普通文件，例如符号链接。`details.path` 指出是哪一个。没有 `details` 时，是 5.3 工程的 `index.html`、`manifest.json`、`resource/default.res.json` 或 `resource/default.thm.json`。 | 恢复文件，或把链接换成真正的文件。如果工程的资源清单或主题在别处，用 `--resources <清单>` 或 `--theme <主题>` 指定。 |
| `MIGRATE_INPUT_JSON` | `details.path` 指出的文件不是合法的 JSON。 | 改正它的语法。 |
| `MIGRATE_INPUT_CHANGED` | 命令读取期间，有工程文件被改动。 | 停掉正在写工程的构建或监视进程，再运行一次。 |
| `MIGRATE_INVENTORY_LIMIT` | `src`、`libs` 或 `resource` 里的内容超过命令能读取的数量，例如超过 100,000 个条目。 | 把生成的文件和不用的文件移出这些目录。`port` 没有这个限制。 |
| `MIGRATE_RES_UNSUPPORTED` | `*.res.json` 里的某个条目，或它对应的精灵表、位图字体、声音或图片，不是 `convert` 接受的形式，`details` 指出是哪一个。 | 改正这个条目，或重新导出文件，`gap-report` 会为每个问题给出 `suggestedAction`。带有旧版 sRGB 色彩配置的 PNG 只需要加上 `--allow-legacy-srgb`。`port` 原样复制资源。 |
| `MIGRATE_RESOURCE_MISSING` | `*.res.json` 里写的文件有几个不存在。`inspect` 在 `inventory.resourceManifests[].missing` 里列出它们，`gap-report` 写在 `assetPath` 里。 | 恢复文件，或删掉对应的条目。`port` 不检查这一点，游戏用到缺失的文件时会像原来一样加载失败。 |
| `MIGRATE_EXTERNAL_RESOURCE` | `*.res.json` 里有放在别的服务器上的文件。`inspect` 的 `inventory.resourceManifests[].external` 列出了它们。 | 把它们下载到 `resource` 里并修改 `url`，或改用 `port`。 |
| `MIGRATE_MULTIPLE_RES_MANIFESTS` | 5.3 工程里有不止一个 `*.res.json`。 | 加上 `--merge-manifests`，或改用 `port`。 |
| `MIGRATE_THEME_SELECTION` | 5.3 工程里有不止一个 `*.thm.json`，或者有主题却没有列出 `eui` 模块。 | 把 `--theme <主题>` 和 `--merge-manifests` 一起加上。如果游戏用到 EUI，把 `eui` 加进 `modules`。也可以改用 `port`。 |
| `MIGRATE_SKIN_MISSING` | 主题里列出的 `.exml` 文件有几个不存在。`inventory.themes[].missing` 列出了它们。 | 恢复文件，或从主题里删掉它们，或改用 `port`。 |
| `MIGRATE_EXML_UNSUPPORTED` | 皮肤里有 `convert` 不认识的元素、属性、绑定或状态，或者 XML 本身有错。`details` 里有路径、行和列。 | 修改这个地方，`gap-report` 会一次列出全部位置。也可以改用 `port`，它保留工程自己的 EUI。 |
| `MIGRATE_THEME_UNSUPPORTED` | 主题文件不被接受：不是合法的 JSON，有不认识的字段或 `styles`，两个皮肤的类名相同，或者默认皮肤不在列表里。 | 按 `message` 改正，或改用 `port`。 |
| `MIGRATE_BONES_MANIFEST` | 工程用到龙骨，但不清楚哪个骨架、图集和图片是一组，或者给出的对应关系与文件不符。 | 加上 `--auto-bones`。如果它配不上，用 `--bones <json>` 传入由资源名组成的列表：`[{"skeleton":"hero_ske_json","atlas":"hero_tex_json","texture":"hero_tex_png"}]`。也可以改用 `port`，它保留工程自己的龙骨模块。 |
| `MIGRATE_DRAGONBONES_UNSUPPORTED` | 骨架用到了转换后的播放器没有的功能，例如网格、IK、路径或第二套皮肤。`details.path` 和 `details.reason` 指出是哪一处。 | 改用 `port`。要用 `convert`，把骨架重新导出为 DragonBones 5.x 的 JSON，只在刚性骨骼上放图片。 |
| `MIGRATE_DRAGONBONES_TINT_CLAMPED` | 只出现在 `findings` 里，不会阻止转换。某个插槽的颜色相加后超过最大亮度，中间色调可能与白鹭 5 不同。 | 在转换后的游戏里看一看这个插槽。如果能看出差别，修改骨架里的颜色，或改用 `port`。 |
| `MIGRATE_MOVIE_ATLAS` | `--movie-atlases <json>` 给出的列表或其中的图片不被接受。列表里可以有 1 到 128 组，写法如 `{"data":"action_json","texture":"action_png"}`。 | 填写影片剪辑的 JSON 和 PNG，每张图片不要再作他用。图片每边不超过 8192 像素，总数不超过 16,777,216 像素。也可以改用 `port`。 |
| `MIGRATE_API_REVIEW` | 命令带有 `--strict-api`，而源码用到了转换后的游戏没有的，或需要另外绑定的白鹭 5 接口。`details.issues` 列出文件、行和建议。 | 修改这些调用。也可以去掉 `--strict-api`，并测试用到它们的地方。也可以改用 `port`。 |
| `MIGRATE_ENGINE_FEATURES` | `details.missing` 列出引擎缺少或无法确认的能力。使用 `customFilter` 或 `ktx2` 时必须具备对应能力。加上 `--strict-api` 还会检查 `bitmapfont` 和 `textInput`。 | 用 `doctor --engine <文件>` 检查实际构建。自定义滤镜需要公开接口、设置接口和着色器编译器。可用 `tools/pack-single-file.mjs --with migrate-full` 构建后复测。 |
| `MIGRATE_COMPILE` | 源码编译失败；或者工程用了命名空间，某个源码里又有 `import` 或 `export`。`details` 列出文件、行和错误文字。 | 改正源码，再转换到一个新目录。 |
| `MIGRATE_TYPESCRIPT` | `--typescript` 指定的不是 `typescript@5.9.3` 原版的 `lib/typescript.js`；或者转换时用过它，运行 `rebuild` 或 `upgrade` 时却没有传。 | 安装 `typescript@5.9.3`，传入它的 `lib/typescript.js`。`port` 可以用任何 TypeScript 5。 |
| `MIGRATE_TARGET_VERSION` | 白鹭 7 的版本不是确切的 `7.x.y`，或者 `--engine-version` 与文件自己标明的版本不同。 | 用 `--engine <egret2d.mjs>` 指定正确的文件。文件标明了版本时，不要再传 `--engine-version`。 |
| `MIGRATE_OUTPUT_OWNER` | 输出目录就是工程本身、在工程里面，或者路径经过符号链接。 | 用真实路径指定一个工程外的新目录。 |
| `MIGRATE_PROJECT_REFUSED` | 新工程的数据没有通过检查：`--transaction` 或 `--project-id` 不合法，或者皮肤和精灵表的数据太大。原因在 `details` 里。 | 改正对应的参数。如果工程太大，改用 `port`。 |

## compile-classic 与 compile-theme

这两个命令用白鹭原版的 TypeScript-Plus 编译器构建 5.3 工程。`port` 用标准的 TypeScript 5 编译，不需要它们。`static-skins.json` 的 `gaps` 里也会出现 `MIGRATE_EXML_UNSUPPORTED` 或 `MIGRATE_INPUT_FILE`，说明某个皮肤为什么没有包含在内。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `MIGRATE_COMPILER` | `--compiler` 不是白鹭原版的 TypeScript-Plus，放在游戏工程里面，或者与 `--compiler-sha256` 不符。`--esbuild` 指定的不是 esbuild 模块时，`convert` 也报这个诊断码。 | 传入工程外的白鹭 5.3 安装目录里的 `typescript.js`，或改正哈希。对 `--esbuild`，指定已安装的模块，例如 `node_modules/esbuild/lib/main.js`。 |
| `MIGRATE_COMPILER_CONFIG` | `tsconfig.json` 不能用：有 `extends`、`outFile`、`allowJs`、`noEmit`、`isolatedModules` 或 `module` 设置，包含 `src` 和 `libs` 之外的文件，或者有源码是 ES 模块。 | 写一个不含这些内容的 `tsconfig.json`，或改用 `port`。 |
| `MIGRATE_COMPILER_DIAGNOSTICS` | 配置或源码有语法错误，`details` 列出文件、行和列。 | 改正列出的位置。 |
| `MIGRATE_COMPILER_EMIT` | 编译器没有为 `manifest.json` 里的每个源码恰好写出一个脚本。 | 检查 `tsconfig.json` 和 `manifest.json` 包含的源码是否一致，并运行 `egret build` 更新 `manifest.json`。 |
| `MIGRATE_DIAGNOSTIC_BASELINE` | 类型错误、编译器、引擎版本或选项与 `--baseline` 给出的记录不同。`details.diagnostics` 列出这一次的错误。 | 改正新出现的错误。如果变化在预期之内，不带 `--baseline` 再运行一次，用得到的 `classic-build.json` 作为新的记录。 |
| `MIGRATE_OUTPUT` | 输出目录已经存在、在工程里面，或者路径经过符号链接。 | 用真实路径指定一个工程外的新目录。 |
| `MIGRATE_SCRIPT_GROUPS` | `--groups` 给出的列表不合要求。写法是 `[{"name":"battle","from":"src/battle/Start.ts"}]`，每组的名字不同，源码来自 `manifest.json`，并按加载顺序排列。 | 改正名字、路径或顺序。 |
| `MIGRATE_SCRIPT_BUDGET` | 脚本超过安卓播放器的限制：单个超过 16 MiB，合计超过 64 MiB，或者连同主题超过 4096 个。 | 删掉不用的脚本，或把脚本里的数据移到资源里。 |
| `MIGRATE_THEME_FACTORIES` | `--compiled-theme` 或 `--theme-factories` 给出的已编译主题与工程不符。可能是编译主题之后改过皮肤或启动文件，也可能是没有传 `--theme`。 | 重新运行 `compile-theme`，用 `--compiled-theme` 传入新目录，并同时传入 `--theme <相对路径>`。 |
| `MIGRATE_THEME_COMPILER` | `compile-theme` 不能使用给出的输入：`--classic` 不是同一个工程用 `compile-classic --target config` 编译的结果，之后有文件被改过，主题里没有皮肤，或者输出目录已经存在。 | 用 `--target config` 重新运行 `compile-classic`，再把 `compile-theme` 的结果写到新目录。 |

## rebuild 与 upgrade

这两个命令都以 `convert` 写出的目录为输入。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `MIGRATE_REBUILD_RECORD` | `conversion.json` 不是一次完成的转换留下的记录，或者被改过。 | 传入 `convert` 写出的目录。如果记录已经损坏，重新转换原工程。 |
| `MIGRATE_REBUILD_ENGINE` | `web/egret2d.mjs` 不是转换时用的那个文件。 | 放回原来的文件。要更换引擎，运行 `upgrade --engine <egret2d.mjs>`。 |
| `MIGRATE_REBUILD_TRANSACTION` | 转换时用过工程事务，也就是用 `--transaction` 传入的数据修正，而它的副本 `project-transaction.json` 不见了。 | 用 `--transaction <json>` 传入原来的文件。 |
| `MIGRATE_REBUILD_REQUIRED` | 工程事务修改了只有重新转换才能改的内容，例如资源、皮肤、骨架或入口类；或者把舞台尺寸或适配方式改成了无效的值。 | 修改原工程，再运行 `convert`。工程事务只用来修改舞台尺寸和适配方式。 |

## verify、preview 与 skill

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `MIGRATE_VERIFY_TARGET` | `--converted` 指定的目录不完整，或者其中的引擎或 `project.json` 与 `conversion.json` 不符。 | 传入 `convert` 或 `rebuild` 写出、没有改动过的目录。 |
| `MIGRATE_VERIFY_BONES` | 转换后游戏的骨架文件与 `conversion.json` 不符，或者在运行期间被改动。 | 运行 `rebuild`，再验证新目录。 |
| `MIGRATE_VERIFY_KTX2` | KTX2 图片或 Basis Universal 文件与 `conversion.json` 不符，或者在运行期间被改动。 | 运行 `rebuild`，再验证新目录。 |
| `MIGRATE_OLD_CHANGED` | 旧游戏运行期间，`--old` 指定的页面被改动。 | 换成一个没有程序在写的成品构建，再运行 `verify`。 |
| `MIGRATE_PREVIEW_UNVERIFIED` | `--run` 指定的目录不是一次通过的 `verify` 结果。 | 先让 `verify` 通过，再传入它的输出目录。 |
| `MIGRATE_QR_MODULE` | 没有找到生成二维码的模块。 | 运行 `npm install --save-dev qrcode-generator`，或用 `--qr-module <qrcode.mjs>` 指定。 |
| `MIGRATE_SKILL_EXISTS` | `--out` 指定的目录里已经有 `egret-migrate` 目录。 | 移走旧目录，再运行一次。 |

## 安卓构建检查

对 5.3 工程运行 `inspect` 并加上 `--published` 时，会做这些检查。再加上 `--prepared` 和 `--android-run`，可以找出手机上启动失败时出错的是哪个脚本。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `MIGRATE_ANDROID_INPUT` | 工程与 `--published` 指定的构建，在 `manifest.json` 里列出的脚本不同，或者顺序不同。 | 重新发布工程，传入新的构建。 |
| `MIGRATE_ANDROID_RUN` | `--android-run` 给出的启动记录与构建对不上：缺少 `apkSha256` 或 `player.lastError`，有脚本缺失或过大，或者准备好的脚本不是已发布构建里的那些。 | 用同一个已发布构建重新准备并启动应用，再传入新的记录。 |

## 大厅与牌桌配置

`--profile eraser-lobby` 和 `--profile eraser-table` 只适用于一个游戏，也就是 EraserSanGuoSha 的原始仓库。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `MIGRATE_LOBBY_PROFILE` | `--source` 不是这个仓库未改动过的根目录，版本、模块、皮肤、Socket.IO 文件或卡牌表有出入。 | 传入原始仓库。其他游戏请去掉 `--profile`，改用 `port`。 |
| `MIGRATE_SOCKET_URL` | `--socket-url` 不是本机服务器的地址，或者没有同时使用上述配置。 | 传入 `http://localhost:3000` 这样不带路径的地址。去掉这个参数时，使用页面自己的地址。 |

## 转换后的游戏运行时

这些错误来自 `convert` 做出来的游戏。请修改转换后的源码并运行 `rebuild`，或修改原工程后重新运行 `convert`。各行按这个顺序排列：启动与舞台、资源、图片、文字、EUI、动画、事件、滤镜、网络、安卓。

| 诊断码 | 工具发现了什么 | 怎么办 |
| --- | --- | --- |
| `LEGACY_WEB_PROJECT_INVALID` | 工程 ID 不是 `p_` 加上字母、数字、`_` 或 `-`。它保存在 `web/project.json` 里。 | 恢复这个文件，或运行 `rebuild`。请保持 ID 不变，游戏存档存放在它名下。 |
| `LEGACY_WEB_ENTRY_UNSUPPORTED` | 入口类创建出来的不是显示容器。 | 让它继承 `egret.DisplayObjectContainer` 或 `eui.UILayer`。 |
| `LEGACY_BINDINGS_CLOSED` | 游戏已经关闭，代码还在使用计时器、缓动、`egret.registerClass` 或舞台设置。 | 游戏关闭时，取消计时器、请求和回调。 |
| `LEGACY_SCREEN_POLICY_FIXED` | 游戏运行时改了屏幕方向，设了不认识的缩放模式，或者设了与转换时不同的内容尺寸。 | 在原工程的页面里设好 `data-orientation`、`data-scale-mode`、`data-content-width` 和 `data-content-height`，重新转换。运行时可以在已知的缩放模式之间切换。 |
| `LEGACY_WEB_CONFIG_REQUIRED` | 资源清单还没有加载，游戏就要取资源。 | 先等 `RES.loadConfig` 完成。 |
| `LEGACY_WEB_CONFIG_UNSUPPORTED` | 传给 `RES.loadConfig` 的清单或根目录与转换时不同。 | 使用原来的路径，例如 `resource/default.res.json` 和 `resource/`。要转换别的清单，加上 `--resources <清单>` 或 `--merge-manifests`。 |
| `LEGACY_WEB_GROUP_UNKNOWN` | 传给 `RES.loadGroup` 的组不在清单里，也没有用 `RES.createGroup` 创建过。 | 改正名字，先创建这个组，或把它加进 `*.res.json` 后重新转换。 |
| `LEGACY_WEB_RESOURCE_UNKNOWN` | 游戏要取的资源不在清单里，或者精灵表里没有这个小图。 | 改正名字，或把资源加进 `*.res.json` 后重新转换。清单里没有写的资源目录，转换时用 `--extra-assets <json>` 加上。 |
| `LEGACY_WEB_RESOURCE_READ_FAILED` | 服务器对资源请求返回了错误，`message` 里有 HTTP 状态码。 | 检查 `web` 是否已全部放到服务器上，路径的大小写是否一致。 |
| `LEGACY_WEB_RESOURCE_UNSUPPORTED` | `web/project.json` 里的资源记录有问题：名字重复，类型不认识，路径在游戏目录之外，组里有不认识的成员，或者图集的小块与图片不符。 | 转换之后改过文件就会这样。运行 `rebuild`，或重新转换。 |
| `LEGACY_RESOURCE_RETIRED` | 资源还在加载时，就被 `RES.destroyRes` 释放，或者它所在的组被替换。这次加载的 Promise 会被拒绝。 | 游戏不再需要它时，不用处理。否则在释放之后重新加载。 |
| `LEGACY_SOUND_UNAVAILABLE` | 启动游戏的页面或应用没有声音加载器。工具自带的宿主都有，所以只会出现在你自己写的宿主里。 | 在宿主创建绑定的地方提供 `loadSound`。 |
| `LEGACY_WEB_TEXTURE_UNSUPPORTED` | `Bitmap` 得到的不是这个游戏的纹理，`fillMode` 不是 `scale`、`clip` 或 `repeat`，或者九宫格与图片不符。 | 使用 `RES` 给出的纹理，并改正 `scale9Grid`。列在 `--movie-atlases` 里的图片不能用九宫格，请把九宫格图单独存成文件。 |
| `LEGACY_TEXTURE_SOURCE_UNSUPPORTED` | 运行时的 `BitmapData` 单边超过 4096 像素或总数超过 1,048,576 像素，或传给 `BitmapData.create` 的数据不是 64 KiB 以内的 PNG。也请检查纹理是否准备好、属于本局且可读。异步快照需要显示模块，单边最多 2048 像素。 | 把大图写进 `*.res.json`，用 `RES` 加载。等纹理加载完，再从中切小图。异步快照 `drawToTextureAsync` 还需 Web 宿主和引擎 7.6 或更新版本的 `display` 入口。 |
| `LEGACY_TEXT_ATLAS_UNSUPPORTED` | `RenderTexture.drawToTexture` 得到的内容，这个宿主无法画成纹理。安卓播放器只能画普通文字和容器，不能有旋转、缩放、遮罩或滤镜，裁剪范围必须是每边不超过 2048 的整数。 | 只画这样的文字并传入裁剪范围，或者把内容直接放到舞台上。浏览器也能画其他内容；在浏览器里出现这个诊断码，说明切出的小图超出了文字图集，或者带有裁掉的边。 |
| `LEGACY_WEB_TEXT_UNSUPPORTED` | 文本框的 `textAlign` 不是 `left`、`center` 或 `right`。 | 改用这三者之一。 |
| `LEGACY_RICH_TEXT_UNSUPPORTED` | `textFlow` 或 `HtmlTextParser` 得到了转换后的游戏没有的标签或样式。它认识 `font`、`a`、`b`、`i` 和 `u` 标签，以及以 `event:` 开头的链接，最多 256 段、16,384 个字符。 | 只用这些标签，并把每个标签都闭合。更长的文字拆成几个文本框。 |
| `LEGACY_TEXT_INPUT_UNSUPPORTED` | 文本框获得了焦点，但浏览器文件没有文本输入功能；或者 `inputType` 或 `restrict` 的值不认识。 | 在引擎仓库里用 `tools/pack-single-file.mjs --with migrate-full` 构建一个文件，再用 `upgrade --engine <egret2d.mjs>` 换上。如果是值的问题，改正它。 |
| `LEGACY_BITMAP_FONT_PROFILE_REQUIRED` | 游戏用到位图字体，而浏览器文件没有位图字体功能。 | 在引擎仓库里用 `tools/pack-single-file.mjs --with migrate-full` 构建一个文件，再用 `upgrade --engine <egret2d.mjs>` 换上。 |
| `LEGACY_BITMAP_FONT_INVALID` | 位图字体的图片不是本地 PNG，或者图片数量与字体文件不符。 | 重新导出字体，把 PNG 放在 `.fnt` 文件旁边，再重新转换。 |
| `LEGACY_EUI_UNSUPPORTED` | 某个 EUI 属性得到了不接受的值，`message` 会指出是哪一个。例如在代码里写 `width = "50%"`，或使用不存在的状态或皮肤。 | 改正这个值，百分比请用 `percentWidth` 和 `percentHeight`。如果缺少皮肤，把它加进主题后重新转换。也可以改用 `port`，它保留工程自己的 EUI。 |
| `LEGACY_THEME_FACTORY` | `compile-theme` 做出的皮肤与游戏不符：主题脚本没有先加载，某个皮肤缺失或重复，或者用到了这里的 EUI 没有的内容。 | 在游戏之前加载主题脚本。对当前工程重新运行 `compile-theme`，或修改 `message` 指出的皮肤。 |
| `LEGACY_TWEEN_UNSUPPORTED` | `egret.Tween` 得到了不接受的内容：目标不是对象，选项不认识，带有插件数据，或者时间不是数字。 | 选项只用 `loop`、`paused`、`override`、`onChange`、`onChangeObj`、`ignoreGlobalPause` 和 `useTicks`，并检查各个值。 |
| `LEGACY_BONES_UNSUPPORTED` | 龙骨工厂得到了没有转换过的数据，例如游戏自己下载的骨架。也可能是要用的骨架、皮肤或动画不存在。 | 使用转换时由 `--auto-bones` 或 `--bones <json>` 处理过的骨架，并先添加图集，再创建骨架对象。也可以改用 `port`。 |
| `LEGACY_WEB_EVENT_UNSUPPORTED` | 事件不被接受：名字为空或过长，不同的名字超过 1024 个，监听器不是函数，触摸事件不是 `TouchEvent`，游戏自己派发了 `addedToStage` 或 `removedFromStage`，或者这个事件还在派发当中。 | 使用固定的名字，每次都新建事件对象。触摸事件用 `egret.TouchEvent.dispatchTouchEvent` 派发。 |
| `LEGACY_WEB_EVENT_POOL` | 传给 `egret.Event.create` 的类不是事件类；或者事件被释放了两次，在派发途中被释放，或释放之后又被使用。 | 每个事件派发完再释放，只释放一次，之后不要再保留它。 |
| `LEGACY_FILTER_UNSUPPORTED` | `filters` 里有一个对象，不是这个游戏的 `ColorMatrixFilter`、`BlurFilter`、`GlowFilter`、`DropShadowFilter` 或 `CustomFilter`。 | 使用这五种之一，或改用 `port`。 |
| `LEGACY_WEB_PIXEL_HIT_UNAVAILABLE` | 点击回退到几何范围。 | 核对显示模块、可读 RGBA 图片和本地尺寸。 |
| `LEGACY_SHADER_UNSUPPORTED` | 游戏创建了 `CustomFilter`，而运行它的播放器没有这个功能。 | 浏览器里：用白鹭 7.5.0 或更新的版本重新转换。安卓上：转换后游戏用的播放器不运行着色器，请在那里去掉滤镜。 |
| `LEGACY_FILTER_CHAIN_UNSUPPORTED` | `filters` 不是数组，或者其中有两个同类滤镜。一个对象可以有一个 `ColorMatrixFilter`、一个 `BlurFilter`，以及一个 `GlowFilter` 或 `DropShadowFilter`；或者只放 `CustomFilter`。 | 把几个颜色矩阵合并成一个，或把第二个滤镜放到父容器上。也可以改用 `port`。 |
| `LEGACY_FILTER_RADIUS_UNSUPPORTED` | 滤镜的数值超出范围。`BlurFilter` 的模糊是 0 到 8，发光和投影的模糊是 0 到 16，投影最多偏移 256。 | 减小数值，或改用 `port`。 |
| `LEGACY_FILTER_CONFLICT` | 对象设置了 `filters`，代码又通过 `renderEffect` 设置了颜色矩阵、模糊、发光或描边。 | 两种只用一种，或把其中一种放到父容器上。 |
| `LEGACY_FILTER_CLOSED` | 对象已经销毁或游戏已经关闭，还在设置滤镜。 | 取消仍在修改这个对象的回调。 |
| `LEGACY_TRANSPORT_UNSUPPORTED` | 游戏做了宿主不支持的网络或渠道调用。在安卓上，例如 GET 和 POST 以外的方法、cookie、不是 `wss://` 的套接字，以及超过 32 KiB 的数据包。在任何宿主上，没有安装渠道就调用 `ExternalInterface` 也会这样。 | 连接之前设好 `TYPE_BINARY`，并遵守这些限制。怎样提供网络或渠道，见[旧版 HTTP、套接字与渠道调用](compat/transport.zh-CN.md)。 |
| `LEGACY_ANDROID_NEW_VIEW_REQUIRED` | 在同一个 Egret 播放器视图里第二次打开游戏。 | 每次启动都新建一个播放器视图。 |
| `LEGACY_ANDROID_FILTER_UNSUPPORTED` | 游戏设置了 `filters`，而安卓播放器的原生库太旧，无法使用滤镜。 | 更新安卓播放器，或在安卓上不设置滤镜。 |
