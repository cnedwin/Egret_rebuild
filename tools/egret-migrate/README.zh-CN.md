# Egret Migrate

[English](README.md) | 简体中文

Egret Migrate 是本地命令行工具和 Agent 技能，用来把经典白鹭 5 网页游戏和 Cocos Creator 3.8 的 2D 游戏变成白鹭 7 游戏。请把旧工程和它能在浏览器里运行的构建与新工程一起保留。

## 用一条命令重写整个游戏

电脑上装好 [Node.js](https://nodejs.org) 26 或更新的版本、[Git](https://git-scm.com) 2.34 或更新的版本，以及一个编程 Agent：Claude Code、Codex 或 WorkBuddy。装着 ChatGPT 或 Claude 的桌面应用也行，里面就带着 Codex 或 Claude Code。然后在旧工程的文件夹里运行：

```sh
npx --yes @egret/migrate@1.7.1 auto
```

Windows 上如果提示“禁止运行脚本”，把 `npx` 换成 `npx.cmd`，或者改用“命令提示符”。

它先自己玩一遍原作，再让你电脑上的 Agent 把游戏重写成一个白鹭 7 的 Wing 工程，最后让新旧两个游戏照同样的步骤玩，直到两边一致。过程可以在浏览器里看着，做完就能在那里试玩。新工程放在旧工程旁边，旧工程不会改动。小游戏约一小时，大游戏要好几个小时，用的是你自己的 Agent 额度。只想重写一款游戏，看到这里就够了；[自动重写整个游戏](AUTO.zh-CN.md)讲了过程、工作台和选项。

Cocos Creator 的游戏除了源码，还要一份网页版。怎样构建、哪些东西能转换，见[重写 Cocos Creator 3.8 的游戏](COCOS.zh-CN.md)。

## 选择路线

Migrate 1.7.1 默认使用引擎 7.7.0。`auto`、`guard` 和 `web` 自己会准备好引擎，其余命令要你先备好：运行 `egret-migrate doctor` 核对本机找到的是哪一个。要指定其他构建，可给 `doctor`、`inspect`、`convert`、`port`、`study` 或 `review` 加上 `--engine ./egret2d.mjs`。`rewrite` 不接受这个参数。

想一步一步自己做，或者只想让老游戏重新跑起来，有三条路线：

| | `rewrite` | `port` | `convert` |
| --- | --- | --- | --- |
| 什么时候选它 | 游戏以后还要继续开发 | 老游戏要尽快重新跑起来，以后很少改 | 接着做以前转换过的工程 |
| 做法 | 图片、声音、数据、界面和骨骼按规则转换，游戏的行为由你或编码 Agent 对着原作重新写 | 工程保持原样，由白鹭 7 代替原来的渲染器画出舞台 | 按规则把旧源码改用白鹭 7 的显示对象和工程格式 |
| 适用范围 | 白鹭 5.1.0 到 5.4.1 的网页工程，或 Cocos Creator 3.8 的 2D 工程，要有源码，也要投入编程工作 | 白鹭 5.1.0 到 5.4.1 的网页工程和已发布的网页版，包括工程自己的模块和第三方库 | 只使用受支持的接口、皮肤和资源的工程 |
| 外观和玩法是否与原来一样 | 由 `review` 逐屏对照新旧两版，并列出还缺什么 | 一样，并由 `compare` 逐张画面检查 | 接近。文字、布局和时序可能不同 |
| 得到什么 | 一个 Wing 工程，也就是真正的白鹭 7 游戏 | 仍然包含白鹭 5 模块的网页游戏 | 不含白鹭 5 模块、可以继续编辑的白鹭 7 工程 |
| 以后怎样修改游戏 | 在 Wing 里或在代码里修改新工程 | 改原来的工程，再移植一次。Wing，以及小游戏、原生应用和桌面版的导出，都不能用在移植结果上 | 直接修改新工程 |
| 指南 | [重写白鹭 5 游戏](REWRITE.zh-CN.md)、[重写 Cocos 游戏](COCOS.zh-CN.md) | [移植白鹭 5 游戏](PORT.zh-CN.md) | [convert 路线](#convert-路线) |

要自己重写，就从 `study` 和 `rewrite` 开始：

```sh
npm install --save-dev --save-exact @egret/migrate@1.7.1 @egret/2d@7.7.0 typescript@5.9.3 playwright-core
npx egret-migrate doctor
npx egret-migrate study --source ./old-game --out ./study
npx egret-migrate rewrite --source ./old-game --study ./study --out ./new-game
```

`study` 读懂原作，并实际玩一遍。`rewrite` 建出能在 Wing 里打开的新工程，老游戏的全部界面都在里面。接着由你写出游戏的行为，再用 `review` 逐屏对照新旧两版。[指南](REWRITE.zh-CN.md)讲解每一步，[技能](#在-agent-中使用)可以让编码 Agent 来做这份工作。

[诊断码说明](DIAGNOSTICS.zh-CN.md)解释全部报错代码。

## convert 路线

转换前先核对实际引擎文件和目标宿主。

```sh
npx egret-migrate doctor --engine ./egret2d.mjs
npx egret-migrate inspect --source ./old-game --target-host web --engine ./egret2d.mjs
npx egret-migrate inspect --source ./old-game --target-host legacy-android
```

查看 `routes.targetHost`。状态为 `blocked` 时先处理列出的阻塞项，`review-required` 时逐条核对 `pending`，`within-limits` 只代表已列出的检查通过。工具静态读取 Web 引擎文件，不执行其中的代码。所选源码使用了 `egret.CustomFilter` 时，转换器要能在这份构建中确认公开滤镜类、显示对象的滤镜设置接口和编译器。仅凭版本号无法确认这些能力。默认检查使用词法规则。遇到复杂类型、嵌套解构或局部同名变量时，请在 `inspect` 和 `convert` 中都传入 `--typescript`，再核对动态访问。

`inspect` 统计原始资源页。使用影片图集切分后，请看转换报告中的 `engineReview.hosts`。Web 工程超过 64 页时，要核对**同一帧**实际使用的页数。旧 `openLegacyAndroid` 适配器接受页号 1 至 223 的 PNG 绑定，单边最多 4,096 像素，单页最多 1,048,576 像素，不支持 `CustomFilter`。这些限制只适用于这个适配器，其他 RSDK 播放器要单独核对。

`convert` 面向受支持的经典白鹭 5 Web 2D 源工程，复用白鹭 7 的工程存储和现有浏览器验收工具。它拒收的工程，通常可以直接用 `port` 移植，不用修改。

## 核对转换工程的显示能力

标准包 `@egret/2d@7.7.0` 和单独使用的 Studio 预设都不含可选的 `display` 入口。请在上面安装了 `@egret/migrate@1.7.1` 的工具目录中运行以下命令。将 `ENGINE_ROOT` 设为已构建的引擎标签 `v7.7.0` 源码根目录的绝对路径，`ESBUILD` 设为已安装的 esbuild 模块的绝对路径。只在引擎目录打包单文件。该标签中的迁移工具仍是 1.7.0。

```sh
OUT="$PWD/engine77"
(cd "$ENGINE_ROOT" && node tools/pack-single-file.mjs --esbuild "$ESBUILD" --version 7.7.0 --with migrate-full,display --out "$OUT")
MIGRATE=./node_modules/@egret/migrate/bin.mjs
node "$MIGRATE" doctor --engine "$OUT/egret2d.mjs"
node "$MIGRATE" inspect --source ./old-game --auto-bones --target-host web --engine "$OUT/egret2d.mjs"
node "$MIGRATE" convert --source ./old-game --auto-bones --esbuild "$ESBUILD" --engine "$OUT/egret2d.mjs" --engine-version 7.7.0 --out ./converted77
```

示例按资源名称自动识别龙骨文件。名称无法配对时，用 `--bones` 指定映射。

要同时运行重写后的皮肤和转换后的显示功能，可用 `--with migrate-full,display,skin` 构建。在 `doctor` 中确认 `engine.features.skinUi` 为真。仅有 `display` 的引擎包可能缺少 `createSkinUi`。

查看 `engine.features.display` 确认这份文件的实际导出。直接调用、赋值和 EXML 声明可在 `routes.targetHost.display` 和 `engineReview.hosts.web.display` 中给出提示。动态访问和实际图片还要在游戏里核对。这里说明的是 `convert` 生成的 Web 适配层。用 `rewrite` 重写时直接使用所选引擎的接口。即使开启 `--strict-api`，可选显示功能的提示也不会阻止转换。请逐项核对 `engineReview.hosts.web.pending`。

| 白鹭 5 行为 | 7.7 验证方法 | 7.5 或不含 display 的构建 |
| --- | --- | --- |
| `sortableChildren`、`zIndex`、`sortChildren()` | 比较重叠按钮在绘制前后的顺序。相同层级保留上次排序的次序，显式排序立即生效。 | 排序时调整子项索引。 |
| `Bitmap.pixelHitTest` 或 EXML 的 Image | 缩放和换图后分别点击透明孔和不透明像素。手动设置的命中区域优先。 | 指针按几何范围命中。显式调用 `hitTestPoint(x,y,true)` 仍可检查可读位图。 |
| `cacheAsBitmap` | 稳定并符合条件的面板可复用绘制结果。变化中或不满足条件时直接绘制。核对命中、离场和重入。 | 沿用隔离绘制边界。 |
| 帧监听 | `observeDisplay` 在最终释放时取消跟踪。仅离开舞台的对象仍能接收帧事件。 | 沿用原有清理逻辑。 |

像素命中图需要单张可读的 RGBA 纹理页，本地尺寸每边最多 4,096。压缩图、分片图或不可读图片会提示 `LEGACY_WEB_PIXEL_HIT_UNAVAILABLE` 并按几何范围命中。画面和实际点击目标要分别核对。

`RenderTexture.drawToTexture` 保留同步光栅化行为。在已适配的 Web 代码里，如需 GPU 快照，可在导出 `createRenderTexture2D` 的引擎包上显式调用 `await texture.drawToTextureAsync(sprite, rect, 1)`。这个 Migrate 扩展会读回像素，供 `getPixel32`、`toDataURL` 和位图复用。输入对象需已绑定到本局引擎，首次挂到舞台后移除仍可使用。调用会等待宿主空闲，适合偶尔截图，每边最多 2,048 像素。缩小快照时越界的旧裁片暂时隐藏，尺寸恢复后重新显示。检查布尔返回值并处理异步异常。失败时保留上次成功的图片，用完后释放纹理。未提供快照入口时会报 `LEGACY_TEXTURE_SOURCE_UNSUPPORTED`。

Migrate 1.7.1 的 CLI 和技能默认以白鹭 7.7.0 为新工程的迁移目标。自动发现仅选择本地版本为 7.7.0 的 `egret2d.mjs` 或 `@egret/2d`。要用其他构建，就用 `--engine` 或 `EGRET_MIGRATE_ENGINE` 指定并写明版本，例如 `--engine ./egret2d-7.4.0.mjs --engine-version 7.4.0`。`rebuild` 沿用原工程锁定的引擎。要更换引擎，请按[迁移核查步骤](#核对白鹭-770-迁移结果)使用 `upgrade`，在新目录复测玩法与存档。

已有工程锁定 7.3.2、7.4.0、7.5.0 或 7.6.0 时，重建仍支持符合要求的独立 RES KTX2 图片。升级到 7.7.0 时，请保留原目录，核对工程 ID，并在同一浏览器、协议、主机和端口下先存档，再用升级版读档。

可选的本地包 `@egret/legacy` 通过 `@egret/legacy/web` 提供原浏览器适配器，通过 `@egret/legacy/protocol` 提供无需 DOM 的二进制协议读写。从源码目录运行 `npm install ./tools/egret-migrate` 即可安装。转换产物已包含这些模块。字段类型和容量边界见[协议兼容指南](compat/README.zh-CN.md)。

## 旧项目的背景音乐与资源统计

将本地 WAV、MP3 或 Ogg 文件声明为 RES 的 `sound` 类型。调用 `RES.loadConfig` 后，用 `await RES.getResAsync("music")` 取得音乐，调用 `sound.play(0, 1)` 播放一次，在**返回的声道**上监听 `egret.Event.SOUND_COMPLETE`。音量范围为 0 到 1。切换曲目或调用 `stop()` 会结束旧声道，销毁资源会释放媒体。浏览器通过媒体元素流式播放，启用自动播放限制时需要用户手势。Android 播放器使用 MediaPlayer 读取 APK 内已声明且未经压缩的文件。每个视图同时播放一首背景音乐。Android 播放位置在准备完成和恢复前台后按系统播放器校准，两次采样之间按前台时钟推进。编解码格式的可用性取决于设备。

`RES.profile()` 打印并返回冻结的资源统计，包含声明、组、URL 别名、已加载与待完成的资源数量，以及执行中和排队的读取数量。浏览器还提供文字标签计数，原生宿主提供文字页占用。在 Windows Edge 158 上，白鹭 5.3.10 和新版各播放同一段自制的一秒 WAV，在 Galaxy Z Fold7 的裁剪 V8 上也用同一文件验收。三者都只在自然结束时收到一次事件，事件目标均为播放声道；停止或替换均未触发完成。新版释放后已加载资源从 1 降到 0。此次验证了事件和资源回收，听感仍需人工验收。

## 经典显示滤镜

`CustomFilter` 保留原来的源码：`rewrite` 把每个写进 `src/shaders/`，`convert` 交给白鹭 7.5.0 及以后版本的 `CustomFilter`，`review` 在几个时刻对照新旧两边。见[着色器](REWRITE.zh-CN.md#着色器)。

把一个 `egret.ColorMatrixFilter` 放进显示对象的 `filters` 数组，浏览器适配器通过已有的共享效果组处理整棵显示子树。4×5 矩阵每行包含四个通道系数和一个按字节计的偏移值。给滤镜的 `matrix` 属性重新赋值会更新所有已使用它的节点，设 `filters = null` 或 `[]` 可移除矩阵并由宿主归还离屏目标。节点已有的遮罩和模糊配置保留，效果组数量沿用共享宿主上限。

Windows Edge 158 分别以原版 5.3.10 WebGL 和新版 WebGL2 绘制[自制面板和贴图](../../tests/fixtures/migrate-editor/filters.js)。两处不透明红色的采样值都由 `(255,0,0,255)` 变成 `(0,32,255,255)`，清除矩阵后还原，迁移资源可正常销毁。Web 适配器对模糊的单轴半径支持 0 至 8，对发光或投影的单轴模糊半径支持 0 至 16。两轴取平均值。两轴半径不同时外观可能变化，需要对照画面。超限会报 `LEGACY_FILTER_RADIUS_UNSUPPORTED`。Android 迁移适配器通过 `services.capabilities.subtreeEffects` 读取宿主能力。支持 EGR6 的宿主可以对子树应用一个颜色矩阵，旧帧协议会报 `LEGACY_ANDROID_FILTER_UNSUPPORTED`。保留白鹭 5 原引擎的 Android 绑定有自己的兼容范围。

## 迁移控件的文字编辑

经典 `egret.TextField` 设为 `egret.TextFieldType.INPUT` 后，与 `eui.EditableText` 使用同一套编辑会话。数量框可设 `inputType = egret.TextFieldInputType.TEL`、`restrict = '0-9'` 和 `maxChars = 3`。控件上台后，轻点或调用 `setFocus()` 打开编辑器。在每次冒泡的 `egret.Event.CHANGE` 中读取 `field.text`，在控件或父节点监听 `egret.FocusEvent.FOCUS_IN`、`FOCUS_OUT`。编辑之外由业务代码给 `text` 赋值不会触发用户改值事件。

网页编辑需要包含 `createBrowserTextInput` 的构建。Android 使用配套播放器里的原生编辑框。适配器接受普通文字、电话及密码输入请求，并支持 `a-zA-Z0-9_` 等字符范围。在目标宿主验证键盘、密码遮挡和字符限制。本轮验证覆盖单行字段，中文输入法组合、编辑时父节点持续移动、辅助技术和生产表单仍需在具体游戏验收。

[同一份自制控件](../../tests/fixtures/migrate-editor/board.js) 在 Windows Edge 158 分别加载原版 5.3.10 和新版浏览器宿主，在 Android 17 的 Fold7 上使用裁剪 V8。三端的父节点都按 `focusIn(1) → change(14) → change(142) → focusOut(142)` 收到事件，目标均为正在编辑的字段。在手机继续输入第四位会被长度限制拦下；关闭视图后两页文字均释放，占用为零字节。数字通过自动操作实际系统输入控件完成。

## 编译 5.3 业务脚本清单

当原工程仍能编译，而检查结果显示业务或宿主需要人工适配时，可先保留原项目的 TypeScript 编译流程。由项目方提供可信、版本匹配的 Egret TypeScript-Plus `lib/typescript.js`，放在原工程目录以外。CLI 在本机加载这个编译器，核对原输入指纹，逐个解析生成的脚本，全程不执行游戏代码。

```sh
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/lib/typescript.js --compiler-sha256 <已核准的SHA256> --out ./classic-first --theme resource/default.thm.json
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/lib/typescript.js --out ./classic-reviewed --theme resource/default.thm.json --baseline ./classic-first/classic-build.json
```

先审阅 `classic-build.json`，再用它作为诊断基线。回执记录编译器、标准库、原模块顺序和指纹、业务源码与 JS 产物的逐文件对应关系、原清单略过的已配置脚本，以及带行列的语义诊断。缺失的原模块和待接宿主适配器也会列出。与已审基线不符会拒绝产物。配置、语法或原脚本顺序错误时，编译在发布输出前结束。

默认的 `--target config` 继承原 tsconfig 的编译目标。如果旧代码用 ES5 的调用方式继承迁移后提供的原生 ES2015 类，可以显式选择 `--target es2015`，并为该目标另审一份诊断基线。新目标保留原生基类构造，顶层具名类仍可用原名从全局查找，支持经典皮肤解析。两个目标均启用原编译器的 `__reflect`。用 `--mode debug` 或 `--mode release` 选择原 DEBUG、RELEASE 编译常量。

把 `classic/` 复制到可编辑的 Android 游戏目录，再将 `v8-scripts.json` 合入它的 `project.json`。默认所有业务脚本按 `manifest.game` 顺序先于游戏入口启动。若要先安装宿主类型，可把原业务放入延后加载组。例如，`--groups groups.json` 读取 `[{"name":"business","from":"src/Boot.ts"}]`，其中路径替换为第一个延后加载的原文件。游戏入口安装已审适配器后调用 `await EgretRuntimeScripts.loadGroup("business")`。每组覆盖从起始文件到下一组之前的连续范围，有依赖的组按原顺序加载。导出器允许至多 4,095 个附加脚本，每个脚本最多 16 MiB，含主入口合计 64 MiB，Android 工程清单最多 64 KiB。

传入 `--theme` 后，`static-skins.json` 列出 EUI 适配器接收的描述树、待处理的类映射和剩余 EXML 位置。解析器提供消息与偏移时一并保留。涉及业务代码的构造器、原外部服务、画面、登录和玩法仍需分别联调。

一个非公开的 5.3.10 工程按原编译目标生成 1,633 个脚本，共 10,189,917 字节。两次编译均得到相同的十条语义诊断。统一换行、去除 source-map 文件尾和文末空白后，1,633 份均与保留的原版编译结果相同。Android 导出器逐份复制，每个文件都匹配新产物的 SHA-256。独立的 ES2015 目标生成 8,737,317 字节，报告 60 条语义诊断。本次静态 EUI 读取接收 935 个引用中的 451 个，记录 478 个超出现有能力的 EXML 及六个缺失文件，另有八个默认皮肤映射待处理。这些结果覆盖静态编译和装包；原创小工程独立验证原生类构造、命名空间继承和反射。此次未运行客户游戏。

### 使用原工程预编译的 EUI 皮肤

在工程副本里，用项目有使用权、版本匹配的原 EUI 发布工具重新构建。若工具支持 EXML 发布策略，可在原发布流程选择 `new ExmlPlugin('gjs')`。保留原来按路径列出 EXML 的主题，把生成的主题另存一份。生成文件中的每条 `exmls` 应包含 `path`、`className` 和 `gjs` 构造器表达式。记录生成文件的 SHA-256，把原 EXML 和构建工具留在可编辑工程中。

在工程副本内新建 `migration/theme-profile.json`：

```json
{
  "schemaVersion": 1, "origin": "project-regenerated", "format": "gjs",
  "global": "ShelfTheme", "provider": "migration/published.thm.json",
  "sha256": "<完整生成文件的 SHA-256>", "namespaces": ["sample"]
}
```

```sh
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/lib/typescript.js --theme resource/default.thm.json --theme-factories migration/theme-profile.json --out ./classic-with-skins
```

工程也可直接提供已有的经典 `.js` 注册表。将 `format` 设为 `registry`、`origin` 设为 `project-owned`，在 `entries` 中逐项填写原 EXML 路径和类名。指定的全局对象需实现 `names()` 与 `get(className)`，后者返回原构造器。工具按原字节保留这个脚本。注册前先装载其原有依赖，并确认项目有权运行和分发所提供的代码。

命令生成有装载顺序的经典脚本和 `theme-factories.json`。可选的 `after: "src/Boot.ts"` 会将脚本放到对应原业务代码之后，两者属于同一个启动组或延迟组。先加载脚本，再在业务创建控件前注册：

```js
import { registerLegacyThemeFactories } from '@egret/legacy/theme-factories';

registerLegacyThemeFactories(eui, themeManifest, {egret, namespaces: {sample}});
const panel = new eui.Component();
panel.skinName = 'resource/Panel.exml';
```

在相应命名空间传入游戏的真实自定义构造器。检查 `missingProviders`、`unresolvedMappings` 及单独生成的静态皮肤报告。当前适配器支持已验证的控件和基于属性的状态切换。依赖其他 EUI 类、状态操作或业务服务的工厂仍需补对应适配并逐项运行对照。

公开夹具 `tests/fixtures/migrate-theme-factories` 随附自制 EXML 和 5.3.10 编译产物。在 RTX 5090 Laptop 的 Windows Edge 158 中，旧版和迁移版均创建三个具名部件，标签完成关闭、打开、关闭的切换，列表选中 B，并构造了自定义标记。迁移版 WebGL2 使用一页纹理（7,280 字节），零帧遭拒。另一次私有工程盘点中，保持原字节的注册表覆盖主主题 935 个路径中的 929 个，副主题 34 个路径中的 28 个。两个主题各保留六个缺失路径和六个未解析映射。上述数字说明工厂的可用范围；各工程的画面和玩法仍需单独验收。

同一次编译会生成 `sdk-surface.json`。工具用原编译器读取 `libs/modules` 中配套的声明，逐项记录完整名称、定义位置、可见性，以及命名空间值、静态成员、实例成员或纯类型。将它与 `api-usage.json`、实际宿主的绑定结合查看。继承成员的声明可能在父类。计算属性、导出别名、重载签名和实例行为还需用项目验证。若项目改过 SDK，这份清单反映项目随附的版本。

## 用原编译器重新生成编辑后的 EXML

依赖项目自定义控件、超过静态转换范围的皮肤，可以复用旧项目的编译器。先生成旧版目标脚本，再从本地 HTML 入口启动原项目；用实际存在的就绪属性指明何时可以反射业务控件。浏览器会话读取提供的目录和已核对的脚本，阻断外网请求，把结果写入新目录。

```sh
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/typescript.js --out ./original-build
egret-migrate compile-theme --source ./old-client --classic ./original-build --theme resource/default.thm.json --entry index.html --ready Main.ready --namespaces app --playwright ./tools/playwright/index.mjs --out ./skin-build
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/typescript.js --target es2015 --theme resource/default.thm.json --compiled-theme ./skin-build --out ./android-scripts
```

将示例中的就绪属性和命名空间换成项目实际使用的值。报告会列出源文件和启动依赖的摘要、生成的类、缺失及编译失败的皮肤。改动 EXML 或补入此前缺失的文件后，需要重新生成。Windows Edge 上，工具从引用 935 个路径的真实主题生成了 929 份工厂，其余 6 个路径缺源文件。组件能否在目标宿主上创建、界面玩法是否一致，须分别验证。

## 安装和运行

从 [Migrate 1.7.1 发行页](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.7.1) 下载 CLI 归档，或从公共 npm 安装 `@egret/migrate@1.7.1`，从 GitHub Packages 安装 `@cnedwin/egret-migrate@1.7.1`。CLI 支持将内置技能导出至 Codex、Claude Code 或 WorkBuddy。

```text
npm install --save-exact @egret/migrate@1.7.1
npx --no-install egret-migrate skill --out ./.claude/skills
```

在已经构建白鹭包的源码检出中，也可传入本机安装的 esbuild 模块和 npm CLI 入口生成本地归档：

```text
node tools/egret-migrate/pack.mjs --esbuild <esbuild-module> --npm <npm-cli.js> --out <new-package-dir>
npm install --prefix <tool-folder> <new-package-dir>/egret-migrate-1.7.1.tgz
```

使用安装后的 `egret-migrate` 命令，也可以直接运行 `node <tool-folder>/node_modules/@egret/migrate/bin.mjs`。CLI 可以在引擎仓库之外运行。准备固定版本的白鹭 7 `egret2d.mjs`（7.0.2 或更高；7.2.0 起精灵表帧的平铺填充会平铺，7.0 上按拉伸绘制）、esbuild 模块和带 Chromium 的 Playwright。扫码预览另需 qrcode-generator 2.0.4。使用时显式传入这些工具的路径。

```text
egret-migrate inspect --source <old-project>
egret-migrate convert --source <old-project> --out <new-project> --engine <egret2d.mjs> --engine-version <7.x.y> --esbuild <esbuild-module>
egret-migrate verify --old <old-built-index.html> --converted <new-project> --scenario <shared-scenario.mjs> --playwright <playwright-index.mjs> --out <new-evidence-directory>
egret-migrate preview --run <new-evidence-directory> --address <LAN-IPv4> --qr-module <qrcode.mjs>
```

工具读取经典 HTML 的舞台声明、引擎与编译器配置、`manifest.json` 中有序的游戏脚本，以及本地 RES 清单。已接纳 `egret`、`game`、`res`、`assetsmanager`、`promise`、受支持范围内的 `tween`、`particle`、`eui` 和 `dragonBones` 模块。白鹭 5.1 工程支持引擎与编译器版本一致的 5.1.7 和 5.1.9。浏览器适配器提供测试所覆盖的显示、监听、图片和 JSON 资源组及本地存储操作。可以用 `--source-order` 提供按加载顺序排列的工程内 `src/*.ts` 路径数组，用 `--resources` 指定另一份工程内资源清单。自定义运行时模块和动态舞台尺寸需要按工程适配。

经典 5.1 工程支持引擎与编译器同时声明为 5.1.7 或同时声明为 5.1.9 的项目。

### 盘点 5.3 工程

引擎与编译器声明为相同 5.3.x 版本时，可以直接只读盘点。报告保留原游戏脚本的加载顺序，列出缺失或未进入清单的 TypeScript 源文件、额外的启动库，并列出类型声明文件。可转换工程会保留这些声明和已提供的 tsconfig.json。替换旧宿主前，须复核自定义 HTML 启动脚本。每份本地 `.res.json` 和 `.thm.json` 都会列出已引用、交付目录中却缺少的资源或皮肤。远程资源按 RES 名称报告。盘点范围包括项目根目录、`src/` 和 `resource/`。服务端下发或运行时拼接的资源路径仍需结合实际玩法核对。

先看 `conversion.status`。`eligible` 表示所选输入通过了经典 Web 转换方案的准入检查。`review-required` 会带上原因，转换会在建立输出目录前停止。例如，`MIGRATE_SOURCE_LIMIT` 表示超出自动转换的 512 个脚本上限。报告仍会保留完整顺序，同时列出自定义启动库、多份资源清单和缺失皮肤。盘点在本地读取项目声明，旧工程脚本始终作为数据处理。输入摘要覆盖本次实际读取的文件，其他文件内容、玩法和渠道服务还需实测。

### 重建可编辑的迁移工程

在转换目录中修改保留下来的 TypeScript、EXML、原始资源或清单，保留已有 `conversion.json` 和固定版本的浏览器引擎。用新的同级目录接收重建结果，再复跑同一段玩法。

```text
egret-migrate rebuild --source <可编辑转换目录> --out <新构建目录> --esbuild <esbuild模块>
```

重建会沿用游戏存档所用的项目 ID，核对引擎文件摘要，重新解析输入和编译。新 `conversion.json` 中的 `inputChanges.added`、`.changed`、`.removed` 按原始文件字节比较本次准入的输入和上次清单。`web/` 内的生成文件由源码重建。沿用原浏览器存档时还需保持同源。

大尺寸 MovieClip 图集可在转换时传入 `--movie-atlases <JSON文件>`，明确指定 RES 键，例如 `[{"data":"action_json","texture":"action_png"}]`。重建会复用保留的 `movie-atlases.json` 映射。

应用过项目事务的新转换会保存 `project-transaction.json`，以便重建时重放原修正。替换该修正，或者处理没有保存原事务的旧版输出时，传入 `--transaction <文件>`。缺失输入可以在可编辑工程内补齐后重试。更换已转换工程锁定的引擎时，使用 `upgrade --engine <egret2d.mjs>` 输出到新目录。

### 从白鹭 5.0.14 迁出联网大厅

对同时包含 `client/` 和 `socket.io/` 的上游仓库根目录使用 `eraser-lobby`。工具自动选取原版大厅与房间两个业务类、两幕皮肤、列表行和按钮皮肤、两张按钮图片，以及工程随附的 Socket.IO 客户端，并记录所选输入的文件身份。其余游戏内容可原样留在工程里。[参考工程](https://github.com/EraserTeam/EraserSanGuoSha/tree/30c315bb7296efd0518eb0c31dd0e4d115742b69)

```text
egret-migrate inspect --profile eraser-lobby --source <EraserSanGuoSha-root>
egret-migrate convert --profile eraser-lobby --source <EraserSanGuoSha-root> --out <new-project> --engine <egret2d.mjs> --engine-version <7.x.y> --esbuild <esbuild-module> --socket-url http://127.0.0.1:43676
```

单独启动原版 Node 服务端，将其 `PORT` 设为示例使用的端口，以启用原作的多房间流程。通过 HTTP 托管生成的 `web/` 目录。两个服务同源时默认连接页面来源；在本机分端口运行时，用 `--socket-url` 指定回环地址。

用两个独立浏览器会话打开生成的客户端。A 点击「创建房间」；B 点击「刷新列表」，选中 A 的房号，再点击「加入房间」。原服务开始对局后，核对两端是否进入同一房号的开局交接界面。可另开一间房，在第二位玩家加入前验证离房。下方的 `eraser-table` 配置可接续该流程进入牌桌。

Windows 对照使用两个隔离的 Chromium 157 会话、软件 WebGL2 和未改动的源工程。A 离开第一间房后，B 刷新列表，房间消失。第二间房开局时，两端画布及无障碍状态文本都显示同一房号、两名玩家和不同座位。原服务端记录了双方加入以及该房开局。两端都使用原项目随附的 Socket.IO 字节。本次采集范围为桌面功能，移动输入与渲染性能另行验收。

### 迁出《橡皮三国杀》双人完整对局

在上面的命令中选用 `--profile eraser-table`，即可将大厅连同牌桌一起迁出。工具读取游戏方持有的 TypeScript 规则、牌库、原版卡面和 Socket.IO 客户端，生成可编辑工程，并在 Web 构建旁附上原工程许可证。新牌桌与按钮使用白鹭 7。玩家可以选牌、选取合法目标、响应、弃牌和结束回合。发牌、伤害、胜方和开始下一局均由原服务端决定。在对局中关闭一端，另一端回到大厅后刷新可看到原服务端已回收房间。原服务端没有账号存档和恢复座位协议。

桌面对照时，分别为新旧客户端启动原版本地服务端，固定洗牌种子，每版使用两个独立浏览器会话。按两个座位实际收到的手牌记录出牌指令、血量变化、胜方和下一次发牌。Windows Chromium 157 软件 WebGL2 下，新旧两版均用 43 次画布点击完成 5 个回合。24 条对局上行指令和 8 次体力更新一致，0 号座位获胜，随后两端都收到下一局座位。新牌桌按原作双人、1136 × 640 舞台设计，沿用原版卡面，通过文字提示特效。此配置未迁出原牌桌动画皮肤和音频包。手机实体输入以及各张卡牌、各角色技能仍需逐项验收。两端都收到第二局发牌后，关闭一端，另一端返回空大厅。随后两次对照的原服务端均在 Node 26 下从 `Round.catchError` 异常退出。用于运营前需修复服务端清房时的异步收尾。

### EUI、图集资源与骨骼导出

静态和动态皮肤共用工程事务和浏览器宿主。`eui` 默认读取 `resource/default.thm.json`，也可用 `--theme <相对路径>` 指定另一份本地主题。编译器把主题声明的 EXML 作为数据读取，保留皮肤部件 ID、层级、字面量属性、尺寸及受支持的基础与线性布局。业务代码可用原 ID 访问部件。0.3 版支持 `{hostComponent.model.title}`、`{data.name}` 等属性链，注册 EXML 以限定名引用的工程组件，并按状态更新属性和子项。验收时应替换一次绑定对象，再卸载并重新进入页面，核对监听和部件状态。编译器会指出无法转换的表达式位置。保留原主题并记录任何主题范围调整，部分未实例化的默认皮肤也可能包含未支持声明。适配器复用显示树和作用域文字资源。

带 `fillMode="repeat"` 的 EUI `Image`，以及在游戏代码中设置了 `fillMode = "repeat"` 和宽度或高度的 `egret.Bitmap`，会像 Egret 5 一样在其范围内平铺图片：每一块是图片的未裁边尺寸，从范围的左上角开始。一整张图片按其页平铺。图集帧按它在页中的区域平铺，每一块中被裁掉的边都是透明的，图集其余部分不会露出；它的视图在下一个任务中取得租约，在此之前该帧不显示内容。图集帧要在白鹭引擎 7.2.0 或更高版本上才会平铺；白鹭引擎 7.0 只能平铺整页，所以在 7.0 上图集帧按拉伸绘制。安卓播放器只回放不平铺的采样，所以在安卓上所有平铺填充都拉伸铺满其范围。游戏代码可以用 `egret.BitmapFillMode.REPEAT` 指定这种模式。九宫格仍优先于平铺。因大于一页而被拆到多页上的图片仍拉伸铺满其范围；距一块起点超过 8,192 个纹素的范围同样按拉伸绘制。EXML 编译不再报告 `MIGRATE_EUI_REPEAT_FILL_AS_SCALE`：`inspect`、`gap-report`、`conversion.json` 和 `static-skins.json` 只在存在发现时列出 `findings`，目前已接受的声明都不会产生发现。

`index.html` 的 `data-scale-mode` 会保留。`showAll`、`noBorder` 和 `exactFit` 的舞台保持设计尺寸。`fixedWidth`、`fixedHeight`、`fixedNarrow` 和 `fixedWide` 按白鹭 5 的方式计算舞台。窗口变化时，`stage.stageWidth` 和 `stage.stageHeight` 跟着变化，EUI 按新尺寸重新排布各个根节点，舞台派发 `egret.Event.RESIZE`。`noScale` 在 `inspect` 时被拒绝。

传统 RES 图集支持普通帧和显式声明的旋转帧、裁切偏移和已声明子键，复用同一张原生纹理页和现有 SpriteSheet API。页路径来自原声明，裸子键和带图集名的帧键都能解析到同一帧。已兼容的 PNG 保持字节一致；受支持但超出目标解码范围的旧 PNG 可离线规范为 RGBA8，对照解码像素并记录输入输出 SHA-256。非 sRGB 色彩配置和未知语义元数据需要明确适配。名称缺失或有歧义时需要明确修复。

为每组已接纳的 DragonBones 骨骼、图集描述及纹理提供本地 JSON 映射：

```json
[{"skeleton":"actor_ske_json","atlas":"actor_tex_json","texture":"actor_tex_png"}]
```

在 `inspect` 和 `convert` 中传入 `--bones <映射.json>`。这些名称是 RES 键，图集声明必须匹配选定的 PNG 及其尺寸。已确认的图集页改名需要在该映射中显式设置 `"allowRenamedPage": true`，报告保存原路径并检查尺寸。转换后的 Web JSON 路径保存中性的原生骨骼描述，兼容工厂通过白鹭 7 显示节点、纹理租约和引擎时钟播放。新游戏没有随附 DragonBones 运行时或商用 Spine SDK，可编辑输出保留原资源。

### Migrate 1.3.0 的浏览器背景合成、插槽颜色与骨骼贴图

请从原工程重新转换，以分别记录网页与播放器的底色。受支持的 CSS 纯色显示在透明画布后方，加色特效先与游戏画面混合。显式设置的 `clearAlpha` 优先。只记录清屏色的旧工程沿用不透明清屏。生成的独立页面负责绘制留白，嵌入画布保留宿主页面原有样式。

`compat` 和 `bones7` 共用插槽绘制逻辑。自 Migrate 1.2.1 起，在普通附件与旋转附件之间切换时保留插槽着色。选择 `pixel-crisp` 预设或设置 `slot.display.smoothing = false` 后，插槽在图集子区域内使用最近邻采样。

Migrate 1.3.0 中，DragonBones 插槽颜色沿用经典变换：对纹素每个未预乘的 8 位 sRGB 码值 c 计算 c × M + O 并截断，乘数 M 取 0 至 100%，偏移 O 取 0 至 255。共享材质在线性光下着色，因此每个通道换算为亮色项 D(min(1, M + O)) 和暗色项 D(O)，D 为 sRGB 解码。乘数为 0 的闪白在所有纹素上与白鹭 5 一致；只要 M + O 不超过满量程，任何着色在纯黑和纯白纹素上也一致。其余纹素上，纯乘数着色与白鹭 5 相差不超过 7.5 个码值（满值 255），乘数与偏移混合的着色不超过 27。乘数加偏移超过满量程的着色会被截断，中间调最多相差约 90 个码值。`inspect`、`gap-report` 和 `conversion.json` 对每个这样的插槽只列出一条 `MIGRATE_DRAGONBONES_TINT_CLAMPED` 发现，注明骨架、插槽、动作、通道和最大和值。负颜色偏移和非 0 的透明度偏移会被拒绝。用 1.3.0 之前的版本转换的游戏仍保留旧换算（闪白会让浅色纹素变暗），重新转换后才会更新。

开启平滑时，白鹭 7.2.7 起的共享 WebGL2 和 WebGPU 宿主支持 `linear-srgb`，在着色前对预乘后的 sRGB 码值插值。7.2.6 等不支持此滤波方式的浏览器包回退到 `linear`，边缘效果可能有差异。原生播放即使遇到有透明留边的图集也须使用 `region`，平滑时用 `linear`，关闭平滑时用 `nearest`。

修改骨架显示对象自身的 `sharedMaterial` 或 `blendMode` 时，普通插槽会立即更新，动作暂停时也生效。暂停期间若更换了父容器或修改了祖先节点的材质，请调用 `display.armature.invalidUpdate()` 刷新继承关系。带独立着色或混合模式的插槽保持原有效果。

Web 默认在子区域内采样（`region`）。如果图集只绑定一次、没有旋转区域，且每个区域四周及四角均有完整一像素的全透明隔离带，开启平滑的插槽可使用 `page` 整页采样配合 `linear-srgb`。每页最多检查 1,024 个区域、目标引擎单张图允许的像素（7.5.0 起是 4,096 × 4,096，之前是 4,194,304）和 1,048,576 个边界采样点。纹理绑定或矩形不符时恢复 `region`。更改 PNG 或图集后请重新转换。对照加色特效与透明边缘时，请固定动作帧、视口与底色。

### Migrate 1.3.0 的龙骨播放方式

对声明了 dragonBones 模块的经典工程，在两个命令中都使用 `--auto-bones`。名称有歧义时，改为传入同一份 `--bones` 映射。

```sh
egret-migrate inspect --source ./legacy --auto-bones
egret-migrate convert --source ./legacy --auto-bones --out ./converted
```

检查时查看 `bones[].playback`，转换后查看 `conversion.json` 的 `original.bones[].playback`。同一个工程可同时使用两种播放方式。

- **bones7** 复用 Wing 的导入器。转换器在 PNG 旁生成 `egret.bones/1` 骨架和 UTF-8 图集（`.atlas.bin`，按文本读取），将龙骨 7.1.2 的三个独立播放文件复制一份到 `web/bones7/`。`egret-bones.mjs`、`motionforge/pose.mjs` 和 `motionforge/atlas.mjs` 与 7.1.0 和 7.1.1 逐字节一致。转换产物不包含可选的白鹭网格适配器。运行游戏无需安装 Wing 或在线下载播放器。按报告路径读取 JSON 和图集即可调用 `createBonesRig(document, atlasText)`。旧时钟仍控制循环次数。有限次循环的导出片段按最后一轮停在末帧，原次数见 `clips[].playTimes`。
- **compat** 沿用原有图片骨骼播放器，并记录原因。例如关闭缩放继承、多个骨架，或姿态对比未通过。需要指定某一组保留原算法时，在显式映射的对应项加上 `"compatibilityOnly": true` 后重新转换。没有合适素材的工程不会额外携带播放器。RES 绑定错误、PNG 尺寸不符以及超出旧版支持范围的数据仍须修正。

两种方式均沿用 `EgretFactory`、纹理租约、显示顺序、插槽效果、动画事件和播放控制。淡入过渡、骨骼覆盖或循环衔接方式不同时沿用旧插值。转换器对每个片段最多做 33 次常规采样，并补查阶跃关键帧两侧，骨骼矩阵每个分量的容差为 0.001。采样无法证明画面完全一致，仍需在新旧版对照原动作、切换和重开。`verify` 会在启动浏览器前核对播放器、骨架、图集和贴图的哈希。产物变化后，用 `rebuild` 输出到新目录再复验。

当前支持局部变换的 DragonBones 5.x 刚性图片骨骼、父节点优先的层级、普通附件顺序、裁切和旋转矩形、有限的动画通道、线性与阶跃插值、`tweenEasing` 缓动和一段或多段贝塞尔 `curve` 曲线、有限和循环片段以及受支持的插槽显示和透明度变化。0.3 版新增关闭缩放继承、单帧保持姿态和加法混合图片插槽。权重网格、IK、形变时间线、动态绘制顺序、未支持的缓动和多层混合仍需单独转换，遇到超出支持范围的声明会给出诊断。Agent 可在工程所有者授权下适配源码或导出，也可通过白鹭 7 的 Spine 路径接入具备单独许可的数据，再做姿态与行为验证。自动转换至 Spine 和任意 DragonBones 骨骼仍待完成。

DragonBones 的 `curve` 以四个数表示一段从 (0, 0) 到 (1, 1) 的三次贝塞尔曲线，每多一段再加六个数：先是上一段结束处的锚点，然后是下一段的两个控制点，最多 64 个数。长度不符、数值非有限或超出 ±10、锚点未在关键帧内按时间先后排列的曲线会被拒绝，并以 `MIGRATE_DRAGONBONES_UNSUPPORTED` 注明动作和帧。1.3.0 之前的版本只保留较长曲线的第一段。白鹭 5 的 DragonBones 播放器在曲线上均匀取点（约每帧一个）并在点之间插值，转换后的播放器按准确时间计算曲线，因此这些点之间的姿态可能略有差异。

基础布局支持边约束和百分比尺寸。`eui.ArrayCollection` 变更会更新使用自定义行渲染器的 `List` 或 `DataGroup`。应与旧版对照选中、取消、行顺序和纵向滚动。固定行高的纵向虚拟列表会复用滚出视区的列表项，行高不一致时保留完整布局。普通 Group 也可作为 Scroller 视口。通过旧版容器移动它时，滚动状态会随即解除。混用白鹭 7 原生容器时，应先设置 `scroller.viewport = null`，再移动 Group。按行排列的 TileLayout 支持固定尺寸的单元格、横纵间距和内边距。每个按钮各自拥有内联皮肤的命名部件。用可运行的旧版对照导航、状态切换和存档进度。按列排列、运行中换肤和描边文字仍需单独适配。自定义事件支持冒泡和取消，指针和舞台事件由引擎派发。

转换将可编辑 TypeScript 及已接纳的输入、`web/` 构建、`history.json` 和 `conversion.json` 写入新目录。工程事务回执记录导入的舞台和资源身份。修正工程数据可传入基于导入修订的 `--transaction <json>`。修正源码时编辑副本，再转换到另一个新目录。需要复用存档命名空间时，通过 `--project-id` 保持报告里的工程 ID。浏览器存档按站点来源隔离。跨站点迁移时，按游戏自己的数据格式选择并导入所需键。

为两版使用同一份独立的 verify-game 场景，按顺序记录 `first-action`、`round-finished`、`restart`、`first-action-after-restart` 和 `save-restored`，每步先断言玩家能观察到的行为。场景可导出包含浏览器宽高的 `viewport` 以对齐响应式布局。CLI 保存两版结果，只为该次对照通过的新构建生成预览。旧版入口哈希记录传入验收的 HTML。为了能复跑对照，还要单独固定对应旧构建。

局域网验收使用私有地址，安装 [qrcode-generator 模块](https://www.npmjs.com/package/qrcode-generator/v/2.0.4) 并传入它的 `dist/qrcode.mjs`。已授权 USB 调试的 Android 可以把预览绑定到 `127.0.0.1`，用输出的端口配置 `adb reverse`。预览 15 分钟后失效。终端报告的构建 SHA-256 对应桌面验收所用的浏览器文件。

## 核对白鹭 7.7.0 迁移结果

用 `egret-migrate --version` 确认版本为 1.7.1。在完成构建的仓库中，也可以用 `node tools/egret-migrate/bin.mjs` 替换下方的 `egret-migrate`。保留可玩的旧版，在副本上操作。以下命令假定已安装 esbuild、Playwright，并已确认场景脚本可信。

```sh
egret-migrate doctor --engine ./egret2d.mjs
egret-migrate gap-report --source ./original --auto-bones
egret-migrate inspect --source ./original --auto-bones --target-host web --engine ./egret2d.mjs
egret-migrate convert --source ./original --auto-bones --engine ./egret2d.mjs --engine-version 7.7.0 --strict-api --out ./converted
egret-migrate verify --old ./original/index.html --converted ./converted --scenario ./scenario.mjs --out ./comparison
```

- 核对 `doctor` 返回的 `engine.version` 和 `engine.sha256`，确认使用的是 7.7.0 引擎文件。转换后，`conversion.json` 中的 `target.version` 与 `target.sha256` 应与之相符，`web/project.json` 中的 `versions.engineVersion` 也应为 7.7.0。分别保留 7.2.7、7.3.0、7.3.1、7.3.2、7.4.0、7.5.0 和 7.6.0 的验收记录，为 7.7.0 单独运行同一场景并保存结果。
- `gap-report` 扫描整个源码树，并按选定的入口、清单和脚本顺序检查工程。`inspect` 分别报告结构是否符合转换条件、选中脚本的 `routes.web.apiReview`。行列从 1 开始，列按 UTF-16 计数。扫描覆盖字面量下标和模板插值，动态成员需要复核。遇到别名和局部同名变量可使用下文的可选语义分析。
- `convert` 把 `apiReview` 和 `engineReview` 写入转换记录。使用 `--strict-api` 时，遇到不支持的调用、宿主适配提示或检测到所需浏览器功能缺失，会在编译前停止。同版本的可选模块也可能不同。当前检查覆盖位图字体以及 EUI 的 `TextInput` / `EditableText` 或 `egret.TextFieldType.INPUT` 所需的文本输入能力。npm 默认 2D 包可能缺少这两类端口，需要时选用通过 `--with migrate-full` 构建的引擎。静态名称检查可能漏掉自定义控件或动态选择的控件，仍需在浏览器操作验证。
- 已经转换过的工程可执行 `egret-migrate upgrade --source ./converted --engine ./egret2d.mjs --engine-version 7.7.0 --out ./upgraded`。旧引擎摘要必须仍然匹配。不加显示和交互参数时保留原体验配置、工程 ID 和存档命名空间。复核 `previousTarget`、`target` 与 `inputChanges`。没有版本头的自定义包需要显式声明版本。普通 `rebuild` 仍沿用锁定引擎。变更网站来源或存档格式时仍可能需要迁移存档。
- 对五个必需检查点，在场景里调用 `player.checkpoint(name)`，并分别调用一次 `await player.picture(name)`。双端运行时，`comparison.json` 报告尺寸、摘要和差异像素比例，RGB 三通道绝对差之和大于 36 才计入差异。对于画面稳定的场景，可用 `--max-changed 0.02` 将每个检查点的上限设为 2%。启用阈值时必须指定 `--old`，且每个检查点两端各有一张可对照的图。缺失、重复或尺寸不符都判为失败。不设阈值时只报告差异。分数、操作结果、重开和读档应分别断言。

### 在 Web 中使用独立 KTX2 图片

选用支持 KTX2 的白鹭 7.7.0 浏览器包。已有压缩图片时，在 RES 的 `resources` 数组中加入类似下面的声明，扩展名使用小写 `.ktx2`。

```json
{"name":"hall","type":"image","url":"assets/hall.ktx2"}
```

Migrate 保留原始文件字节，不会自动把 PNG 压缩成 KTX2。文件须为[单张 2D sRGB UASTC 4×4 图片](../../knowledge-base/Cns/docs/compressed-textures-2d.md)，仅含一个 mip 级别。带透明通道时，须将颜色分量乘以 Alpha 并设置预乘标记。查看 `gap-report` 和 `convert` 对无效容器、扩展名与内容不符、用作图集页等情况的提示。图集、位图字体、需要逐像素读取的图片和原生项目请保留 PNG。

仅当工程使用这类图片时，工具才会把校验过的 Basis Universal 2.50 文件复制到 `web/basis/`。核对 `conversion.json` 的 `ktx2` 中列出的图片和运行时文件。部署时一并保留 `basis_transcoder.js`、`basis_transcoder.wasm`、`LICENSE.txt` 和 `NOTICE.txt`。通过 HTTP 或 HTTPS 提供 `web/` 目录。若启用了内容安全策略（CSP），请允许 `blob:` Worker 和从游戏站点加载转码器。容器检查通过不能保证解码成功。请在目标浏览器中实测加载，对照原图检查颜色和透明边缘。

### 查询绑定和分析别名

```sh
egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput
npm install --prefix ./migration-tools --ignore-scripts --save-exact typescript@5.9.3
TS_API=./migration-tools/node_modules/typescript/lib/typescript.js
egret-migrate gap-report --source ./original --typescript "$TS_API"
egret-migrate inspect --source ./original --typescript "$TS_API"
egret-migrate convert --source ./original --engine ./egret2d.mjs --typescript "$TS_API" --strict-api --out ./reviewed
egret-migrate rebuild --source ./reviewed --typescript "$TS_API" --out ./rebuilt
```

省略 `--symbol` 可列出 7.7.0 的 Web 适配目录。源版本决定工程声明规则，实际工程以 `inspect` 为准。范围包括 Wing 5.0.14 的专用工程、Wing 5.0.15、引擎与编译器同为 5.1.7 或 5.1.9、两者均为 5.2.x，以及需要核查清单的同版本 5.3.x。目录逐项核对启用后的 160 个一级名称。对照 5.2.7 核实的另外 20 个公开成员均已接入，使用时仍须满足列出的模块和宿主要求。它无法证明所有旧版 SDK 都有相同的接口，也无法保证任意方法的行为一致。

- `binding` 表示适配器提供此名称。`conditional` 通过 `requires` 列出条件，例如 `eui.TextInput` 需要主题和文本输入端口。`adapter-needed` 表示需要宿主适配，`unsupported` 表示已知运行时缺口，`typeOnly` 表示可用于编译后擦除的类型注解。`unknown` 需另行核实。
- `strictSourceReady` 涵盖整个源码树的检查和提示。实际参与转换的脚本可能有不同结果。打包前复核 `apiReview` 和针对所选引擎文件的 `engineReview`。除 `egret.Event` 外，还要逐项核对 `egret.Event.ADDED` 等具体成员。
- 未指定 `--typescript` 时使用词法扫描。可选编译器是独立的开发工具，加载前会比对 npm 原文件的固定 SHA-256。扫描只在提供的脚本中解析别名、局部同名变量、解构和常量下标。报告记录模式、编译器版本与摘要。遇到语法诊断须复核。此功能不执行完整类型检查，函数返回值、任意对象字段、控制流和未提供的模块仍需核实。
- 经过语义分析的工程在重建和升级时须再次传入 `--typescript`，已保存的 `--strict-api` 规则会继续生效。编译器及其本地路径不会随游戏分发。将 `EGRET_MIGRATE_TYPESCRIPT` 设为同一文件即可运行可选的语义分析测试。将 `EGRET_MIGRATE_REFERENCE_527` 指向原版 5.2.7 构建目录，可依据已锁定摘要的 egret、game、assetsmanager 和 eui 文件核实全部 20 个公开成员的定义。

### 大型经典游戏

保留原工程。跨文件共享命名空间的经典脚本会按顺序整体编译。指定 `--typescript` 时，打包前由同一个已验证的编译器转译命名空间脚本。外部模块导入需要项目适配。启用 `--auto-bones` 后，仅声明但未使用的 DragonBones 模块可以保持休眠。代码确有引用或骨骼数据不完整时仍须复核。

- 对缺少 `manifest.json` 的受支持经典工程（5.0.15、5.1 或 5.2），可自动**推断脚本顺序**。给 `gap-report`、`inspect` 和 `convert` 传入 `--auto-source-order --typescript "$TS_API"`。核对 `sourceOrderPlan.ordered` 并实测启动。工具依据显式引用和能识别的初始化依赖排序，动态调用可能漏检。已有清单时优先沿用清单。遇到循环依赖，可改用 `--source-order ./order.json`，在 JSON 数组中按核对过的顺序列出相对工程根目录的 TypeScript 路径。专用工程和 5.3 工程仍按各自规则检查。
- **检查宿主接口时**，`gap-report` 的 `adapters` 会列出待复核的模块，并按接口名称汇总重复的宿主调用，给出首次出现位置和使用次数。实现对应的宿主行为后，再运行严格转换。
- **验证 EUI 界面时**，给组件设置皮肤后即可访问内联子皮肤的部件，创建回调仍在上舞台时触发。传入 `--typescript` 后，转换器可预编译赋给已识别 EUI 控件 `.skinName` 的匿名 EXML 字符串。可直接使用字面量，或在同一文件里先把字面量赋给 `const`。在播放器中验证动态绑定和状态切换。含插值或从网络下载的 XML 需要单独适配，播放器只查找预编译过的字符串。
- **图片与二进制文件共用路径**。只有 Web 构建能保留原始字节时，RES 的 `image` 和 `bin` 才能共用同一张 PNG。图片需要重新编码时，请将图片和二进制副本分放到不同路径，为 `bin` 保留原始字节。两个声明位于不同清单时也适用。
- **带内容凭据的 PNG**。`gap-report` 按默认目标 7.7.0 检查。目标为 7.2.6、7.2.7、7.3.0、7.3.1、7.3.2、7.4.0、7.5.0、7.6.0 或 7.7.0 时，`convert` 和 `rebuild` 均可保留首个 `IDAT` 之前只有一个非空 `caBX` 块、各块 CRC 正确且可直接显示的非隔行 RGB8 或 RGBA8 图片。原文件最多 8 MiB、1,024 个块，单边不超过 4,096 像素；目标低于 7.5.0 时，总计不超过 4,194,304 像素。可编辑工程和 Web 目录保留原始字节。游戏通过 URL 加载纹理时仅在临时解码副本中略去该块。工具和引擎都不验证凭据。旧版目标、需要重新编码或拆分的图片仍须另行处理。
- **检查 PNG 颜色时**，先查看 `gap-report` 的 `issues.assets`。工具按摘要识别受支持的标准 sRGB 配置。如果 `requiredOption` 提示 `--allow-legacy-srgb`，请先复核旧配置的白点，再给 `gap-report` 和 `convert` 加上该参数。它只放行工具已识别的旧版 sRGB 配置。未知或非 sRGB 配置须重新导出为标准 sRGB。在 `conversion.json` 的 `resourceTransforms` 中核对涉及的文件及摘要。

`rebuild` 和 `upgrade` 沿用已记录的严格检查、自动排序和旧版颜色配置授权。经过语义分析的工程须再次传入 `--typescript "$TS_API"`。修改后请复核启动顺序和画面颜色。

编译后的皮肤或图集索引超过工程事务限制时，转换器会将它们保存为纳入文件清单的 `web/legacy-layout.json` 并重试。随 `project.json` 一起交付整个 `web/` 目录。从原主题和清单重建可重新生成该文件及其摘要。工程限制保持不变。

验收前请查看[经典行为说明](compat/README.zh-CN.md)。分别测试原始检出和每份适配副本，记录源版本、资源改动、启动环境和最后一个可操作步骤。登录、渲染、存档和完整对局都需要单独验证。

对于简单的经典网页，迁移工具会将 `html`、`body` 或 `.egret-player` 上三位或六位十六进制的不透明背景色保存为 `stage.clearColor`，优先采用播放器底色。Web 播放器只接收颜色数值。外部样式表、响应式规则、图片、透明色和脚本动态修改仍需单独检查。动态 UI 对照会在库存面板外采样一个像素。

此前的动态 UI 验收对照了原版 [5.2.7 EUI](https://github.com/egret-labs/egret-core/blob/005e354799c114bbab2ca9582f62642bfe3ff3fd/build/eui/eui.js) 与 7.2.4 适配器。五个页签检查点覆盖名称绑定、点击、插入、删除及程序选页。删除前置页后，旧版可能同时高亮两项。适配器有意只高亮实际选中页，对照测试会明确检查这项差异。

动态 UI 验收从带版本头的目标引擎读取版本并检查交付摘要，接受 Playwright 或 playwright-core 入口。浏览器适配器应按原版字体核对单行标签，并对照焦点切换、页面恢复和循环缓动。舞台服务注册不会自动实现游戏自定义的外部服务。

实现与回归验证使用了 AI 辅助。行为参考包括原版 [5.2.7 网页文字和计时实现](https://github.com/egret-labs/egret-core/blob/005e354799c114bbab2ca9582f62642bfe3ff3fd/build/egret/egret.js)、[Tween](https://github.com/egret-labs/egret-core/blob/005e354799c114bbab2ca9582f62642bfe3ff3fd/build/tween/tween.js)、[5.3.10 舞台](https://github.com/egret-labs/egret-core/blob/fc784edde01d00cfad66203d89ec957b28ff6ad3/src/egret/display/Stage.ts) 和 [Web 生命周期](https://github.com/egret-labs/egret-core/blob/fc784edde01d00cfad66203d89ec957b28ff6ad3/build/egret/egret.web.js)。可选对照测试使用单独提供的 SDK 和 TypeScript-Plus，兼容代码独立实现。

## 在 Agent 中使用

三个客户端共用包里的 `skill/SKILL.md`。Codex 放在 `.agents/skills/egret-migrate`，Claude Code 放在 `.claude/skills/egret-migrate`，WorkBuddy 用本地技能上传导入同一个目录。文件和命令权限由各自客户端控制。可以直接说：“用 Egret Migrate 把这个白鹭 5 工程重写成白鹭 7 游戏，玩法和存档都保留，每个画面都和原作对照。”

### Agent 自动化诊断与体验合成闭环

- `egret-migrate doctor [--cwd <目录>] [--engine <egret2d.mjs>]`：零配置环境体检，查找本地的 `egret2d.mjs` / `@egret/2d`、`esbuild`、`playwright` 或 `playwright-core`、`qrcode-generator`，并检查下列功能的导出标记。用 `--with migrate-full` 可打入这些模块（`bitmapfont`、`textInput`、`particles`、`gestures`、`semantics`）。
- `egret-migrate gap-report --source <旧工程> [--merge-manifests] [--auto-bones] [--max-sources 4095]`：**无需旧版白鹭专属编译器**的全工程静态扫描器，一次性汇总 TypeScript 源码、EXML 皮肤、`.res.json` 资源清单与龙骨三元组，输出精确到 `file:line:column` 的缺口定位、`suggestedAction` 修复指引与 `egret7Equivalent` 白鹭 7 等价写法，以及自动配对的龙骨映射（`discoveredBones`）。
- `egret-migrate convert` 与 `rebuild`：自动完成 `const enum` 展开与 `egret.registerClass` 反射元数据注入、编译报错精确回溯至 `src/*.ts:行号`、`.res.json` 与图集子帧 `scale9grid` 九宫格及旋转子图、文本/XML/JSON/多页位图字体、`particle.GravityParticleSystem` 粒子系统、支持的 EUI 表单控件/边缘约束/虚拟化 `List` 与 `TileLayout` / `Scroller` 惯性投掷滚动、多滤镜链（`ColorMatrixFilter`、`BlurFilter`、`GlowFilter`、`DropShadowFilter`）、多路并发音效池与背景音乐、`URLLoader` 以及龙骨 `EventObject` 事件/曲线缓动/淡入融合/插槽染色。
- `egret-migrate verify [--old <旧版HTML>] --converted <新工程> --scenario <场景脚本.mjs> --out <证据目录>`：提供 `--old` 时执行原版与转换版的同场景对照；缺少旧版编译产物时可省略 `--old`，独立完成五步闭环验收。
- `egret-migrate upgrade --source <已转换工程> --out <升级工程> --preset classic-parity|hd-smooth|pixel-crisp|mobile-ergonomic`：在完整保留 `projectId` 存档命名空间的前提下，一键开启 WebGPU 优先渲染、2× HiDPI 超清或像素整数倍缩放、硬件采样快路径、静态图层缓存、移动端 44px 触控热区自适应扩展，以及面向读屏软件与浏览器 Agent 的实时 EUI DOM ARIA 语义树投影。

## 1.2.0 浏览器验证

在 Windows 的 Chrome 157 上，以 640 × 1136 运行[白鹭 5.2.2 的 dbplay 工程](https://github.com/xiashu/egret-code/tree/8f4a47b79fd574913689936ecd5c16462dc576ba)原有的 `run` 动作。37 根骨骼的角色通过 `compat` 保留关闭缩放继承的行为。测试脚本额外将工程自带的地面光效放上同一舞台，使用龙骨 7.1.0 播放 `newAnimation`，该光效通过 33 个时刻的骨骼变换对照。光效第 1、9、19 帧分别配合人物第 2、18、38 帧，Migrate 1.1.2 和 1.2.0 同以白鹭 7.2.6 为目标，三组画面 RGBA 逐像素一致。与白鹭 5 原版相比，9.24% 至 9.87% 的像素至少一个 RGB 通道相差超过 10，边缘平滑和光效亮度仍有差异。该教学工程没有完整对局或存档，其美术资源未加入发行包。

另用[Lantern Guardian 样例](https://github.com/cnedwin/Egret_rebuild/tree/migrate-v1.2.0/tests/fixtures/egret-migrate-eui)在同一浏览器对照 5.2.7 原版和迁移版，首次操作、结算、重开、再次操作和读档均通过。本次记录只覆盖桌面 Web。

## 首次验收

独立包已在干净目录离线安装。白鹭 5.2.7 的原 Web 构建和适配后的 7.0.2 构建，均在 Windows Chrome 157 跑完同一局单人扫雷。脚本检查打开数字格、标记与取消标记、输局、重开及再次开格，使用 640 × 1136 视口和随机种子 739081。Agent 修复保留棋盘逻辑，替换场景内的 EUI 呈现，并把 13 个图集帧转换为独立本地 PNG。样例独立于本包。 [固定版本和许可](https://github.com/zjalen/Multi_Minesweeper/tree/57d48a8781bf104a60dac4b47556c0ce3be711d0)

Galaxy Z Fold7 上的 Chrome 157 识别了二维码图片，经 USB 预览读取全部 19 个匹配文件，在硬件 WebGL2 上复跑同一套操作。构建身份为 `cc6038460782728dc0bb96c5b5a3c9d5e558ca831c5bf4a6e63d32111a616eff`。原扫雷没有棋盘存档，这一案例单独验证了测试值持久化。原创对照游戏 Dawn Signal Run 在两代引擎上验证了真实游戏进度，刷新后恢复最佳成绩 3。该对照的通过构建也在 Fold7 上完成了验证。跨浏览器来源导入已有存档、更多 EUI 布局及目标平台完整兼容仍待验收。Claude Code 和 WorkBuddy 已有接入说明，客户端调用仍待实测。

## 0.2 版验收

Lantern Guardian 是为本次验收独立编写的原创迁移标杆，包含三套嵌套 EXML 皮肤、三根骨骼和三个插槽的 DragonBones 5.5 动画、三个动作、可操作的三步玩法、动态成绩和进度 UI、重开及最高分存档。旧版使用真实白鹭 5.2.7 WebGL/EUI/DragonBones 运行时，新版使用白鹭 7.0.2 与原生图片骨骼描述。TypeScript 和 EXML 无需修改玩法即可进入转换。两版均在 Windows Chrome 157（软件 WebGL）通过同一套五步浏览器检查，包含灯笼上下动作像素及恢复最高分 3。独立安装 CLI 生成的 11 个浏览器文件经过验收，构建身份为 `39b2600b3e81f78bd4469823c2131dc742d19b6d8167694c13b8123047b5885b`。布局与采样颜色符合玩法断言，两代引擎字体基线及动画采样相位仍有差异。

Galaxy Z Fold7（Chrome 157、硬件 WebGL2）识别本地二维码，读取完全一致的 11 个浏览器文件，并通过真机触控完成同一套五步检查，包含向上攻击、向下防御及刷新后恢复最高分 3。首轮已经取得得分变化，但截图采样错过瞬时动画姿态；在同一构建上提高舞台采样频率复验通过，原失败记录保留。原创源码及场景位于 `tests/fixtures/egret-migrate-eui/`。使用本地 [白鹭 5.2.7 SDK 构建](https://github.com/egret-labs/egret-core/tree/v5.2.7/build) 和 esbuild 0.27.4 即可复跑。准备工具核对五个旧运行时文件并在本地组装，无需随工具分发旧运行时。

```text
node tests/fixtures/egret-migrate-eui/prepare.mjs --legacy-libs <Egret-5.2.7-build> --esbuild <esbuild-module> --out <old-fixture>
egret-migrate convert --source <old-fixture> --bones tests/fixtures/egret-migrate-eui/bones.json --out <new-fixture> --engine <egret2d.mjs> --engine-version 7.0.2 --esbuild <esbuild-module>
egret-migrate verify --old <old-fixture>/index.html --converted <new-fixture> --scenario tests/fixtures/egret-migrate-eui/scenario.mjs --playwright <playwright-module> --out <new-proof>
```

此前的扫雷案例也用原始 13 帧打包图集复验，保留已适配的界面和棋盘逻辑。首轮发现旧 PNG 的文本块使目标解码器拒绝。离线规范化保留解码 RGBA 像素，原文件保存在 `web/` 之外，省去裁切 13 个单独 PNG 的步骤。最终桌面同局玩法、重开及存储测试值对照通过。此处复用真实历史游戏，尚无棋盘存档能力。

另外，历史 Egret CoreExample 的 DragonBoy 资产（DragonBones 5.0，19 根骨骼、18 个插槽、四个动作）以原骨骼、图集和 PNG 进行验证。stand、walk、jump、fall 的 10 个固定采样姿态共对照 180 次可见插槽变换，位置最大差异约为 0.00000125 舞台单位，画面覆盖区域 IoU 为 97.78%–98.24%。颜色与边缘平滑存在差异。这一结论针对该动画，无完整玩法或性能结论。 [历史示例出处](https://github.com/egret-labs/egret-examples)

固定版本的 [白鹭 5.2.2 `dbplay` 教学工程](https://github.com/xiashu/egret-code/tree/8f4a47b79fd574913689936ecd5c16462dc576ba/%E9%BE%99%E9%AA%A8%E7%AF%87/dbplay) 原版也在 Chromium 显示了两个不同 run 姿态。0.3 版已用其 37 根骨骼的角色及独立光效验证动画迁移；该教学工程没有完整的一局玩法。本轮未确认同时具备许可明确、复杂 EUI/EXML、骨骼动画以及整局玩法和存档的独立历史 5.x 游戏，商业级完整迁移仍待验收。上述各项对照为后续实现提供具体证据。CLI 未纳入历史美术资产或 SDK 二进制。

## 0.3 版对照结果

- **《斗兽棋》。** 在 Windows Chromium 157 软件 WebGL 上，白鹭 5.0.15 原版与转换版使用同一随机种子，翻开 16 枚棋子，完成相同的 14 步移动和吃子，直至一方清空；重新加载后，两版都能再次翻开第一枚棋子。六个检查点的棋子状态与顺序一致。确认变化区域已经呈现后，600 × 600 截图的 RGB 平均绝对差为 4.01–4.54（满量程 255）。在 Galaxy Z Fold7 的 Chrome 157、Adreno 830 上解析预览二维码，以自动触摸重放了相同的 14 步和六个检查点。原作没有棋局存档。迁移副本改了两份文件：主题清单排除 13 张未使用的模板皮肤，入口去掉未使用的模板注册，并把私有子节点数组遍历改成公开接口。所有游戏图片保留原格式。目标单文件构建自引擎提交 `0728eccc`，早期标杆使用的归档 7.0.2 浏览器包会拒绝原作 JPEG 背景。[固定版本源码](https://github.com/tangjx/cubs/tree/ae7da87b961a3c7fd8f1ef6bd4ec3aac914efbc2)
- **历史图片骨骼。** 用白鹭 5.2.2 原播放器和白鹭 7.0.2 播放同一 37 骨骼、36 插槽角色的 10 个动作。在 28 个姿态、1,008 次插槽比较中，显隐与绘制顺序一致；可见插槽原点最大差异为 0.00000633 舞台单位。角色轮廓交并比为 98.80%–99.38%，独立三插槽加法光效为 95.73%–96.62%。对照使用 Chromium 157 软件 WebGL，逐像素仍能测出平滑与颜色差异。[固定版本教学工程](https://github.com/xiashu/egret-code/tree/8f4a47b79fd574913689936ecd5c16462dc576ba)
- **历史商品列表。** 在白鹭 5.1.9 和白鹭 7 上，同一自定义行渲染器显示七件商品的名称、说明和已加载图标。两版都能点选第二项、拖动滚动后点选末项；直接修改和替换已选中的末项后，两版都保留选中索引 6 和稳定的滚动位置 224 舞台单位，说明与图标随之更新。旧版只实例化可见行，转换版实例化了全部七行。组件 TypeScript 和两份 EXML 皮肤保持字节一致。目标端使用单独入口挂载该列表，八张带嵌入色彩配置的 PNG 在浏览器中转换，逐张核对输入与输出解码后的 RGBA 哈希一致。旧工程的其他页面仍待验收。[固定版本组件源码](https://github.com/JuntaoWu/egret-demo/tree/dfb9f4e8b304c1d3792c17d8d2d62cda7c21c1d9)
- **动态库存面板。** 使用原创夹具，在白鹭 5.2.7 和 7.0.2 上执行相同的 EXML 与 TypeScript。六个检查点覆盖按屏幕坐标选行、替换模型、切换条件状态、增删菜单项、滚动 32 个单位及重新进入面板。单独的回归检查重复列表项和关闭整局游戏后的解绑。既有《灯笼守卫》证据覆盖该样板自己的分数存档恢复。

复跑原创库存面板需要本地四个白鹭 5.2.7 库和 esbuild 0.27.4。夹具按哈希核对旧库，把两版构建、截图及对照结果写入新目录。

```text
node tests/fixtures/egret-migrate-dynamic-ui/verify.mjs --legacy-libs <Egret-5.2.7-build> --engine <egret2d.mjs> --esbuild <esbuild-module> --playwright <playwright-module> --browser <chromium-executable> --out <new-directory>
```

在历史联网候选中，白鹭 5.2.33 的 UniversalIdle 同时含有业务 EXML 和 DragonBones 数据。跑通完整工程需要重新构建客户端、生成 `config.pack`，并启动游戏所依赖的 STOMP 与 MongoDB 服务。目前尚未在已有客户端源码中确认实际播放该角色的玩法。整局、存档与美术素材授权仍需独立核实。[固定版本源码](https://github.com/MoeCrow/UniversalIdle/tree/dc200eeee78318dc6d3ab9760196c9be3e8e4e41)

复跑时需固定旧浏览器构建和新引擎单文件。5.0.15 的 Wing 工程从 `egret_version` 读取 SDK 版本；5.1.9 工程需同时声明匹配的引擎和编译器版本。这两类工程声明了预加载的 tween 模块时，仍需核实业务代码实际调用的补间 API，超出支持范围的调用应列为独立适配项。

完整阶段目标见[旧工程迁移规格](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/%E6%97%A7%E5%B7%A5%E7%A8%8B%E8%BF%81%E7%A7%BB.md)。

## 选择目标前同时查看两条路线

运行 `egret-migrate inspect --source <旧工程>`。JSON 保留可编辑 Web 迁移报告，并提供 `routes.web`、`routes.android` 和 `routes.hostUsage`。各目标都有状态及供工具读取的 `nextAction`。将 JSON 与本轮输入一同保存，接手人可以继续执行对应动作。

Web 路线按转换原因和原清单顺序处理。超过 512 个源码文件的转换上限时，报告列出保留原顺序的审阅区间，便于选择一段玩法。尝试较小范围转换前要核对跨区间的脚本依赖。Android 路线用 `--published <目录>` 指定已编译的 5.3.x 发布目录。如果只有发布目录，也可将它直接传给 `--source`。报告列出引擎、模块和业务脚本组，标明缺失脚本及数量、字节上限。`ready-for-preparation` 表示下一步要运行原生准备工具核对 ABI 并实际启动。

加上 `--compiler <受信任的typescript.js>`，可定位业务源码和额外启动库使用的浏览器全局对象、渠道调用及动态资源请求。只有发布目录时检查其中的业务脚本。可用 `--compiler-sha256 <SHA-256>` 固定编译器。报告给出检查范围、出现次数和每类最多八处位置。请在目标宿主中核对相关调用是否实际执行。

追查 Android 启动失败时，在 `--published` 之外传入 `--prepared <对应的准备目录> --android-run <启动记录.json>`。记录须包含实测 APK 的 `apkSha256` 和播放器的 `lastError`。成功映射后可查到包内脚本、原发布路径和已核对的脚本 SHA-256。早期准备目录可用保存的脚本组顺序和一致的脚本字节定位。请保留实测 APK 并独立核对摘要，再将观察归到相关版本。标题、进服和完整玩法分别记录实际结果。
