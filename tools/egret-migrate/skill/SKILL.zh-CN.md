---
name: egret-migrate
description: 使用本地 Egret Migrate CLI 把经典白鹭 5 网页游戏移到白鹭 7.4.0，并逐帧证明外观和玩法与原来一致。适用于白鹭 5 迁移、移植、升级和迁移报告。
---

# 把白鹭 5 游戏移到白鹭 7

## 选择路线

- **默认使用 `port`。** 工程的代码、皮肤、资源和白鹭 5 模块保持原样，舞台由白鹭 7 画出。只要求外观和玩法与原来一样时都用它。
- **动手之前，先告诉用户移植结果是什么。** 移植让老游戏继续运行，结果仍是白鹭 5 工程：以后要改原来的源码，再移植一次。Wing，以及小游戏、原生应用和桌面版的导出，都不能用在它上面。如果用户想用白鹭 7 的工具继续开发，要说明这需要 `convert` 或者重写，并由用户选择。
- **`convert`** 把源码改写成白鹭 7 的显示对象。只有用户要求得到不含白鹭 5 模块的白鹭 7 工程，或者要继续处理已有 `conversion.json` 的工程时才使用。它支持的接口有限，文字、布局和时序可能不同。步骤见 [convert 路线](#convert-路线)。

需要查选项或报错代码时，阅读已安装的 `@egret/migrate` 包里的 `PORT.zh-CN.md` 和 `DIAGNOSTICS.zh-CN.md`。

## 移植一款游戏

在输出目录旁边建一份 `migration-notes.md`，不要放进原工程。记录源工程路径、版本、每条命令及结果、未解决的问题和下一步，每做完一步就更新。接手别人的迁移时，先读这份记录，再接着做。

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
6. **带步骤对照。** 分别使用设计尺寸、两种手机尺寸（`--view 390x844 --density 3` 和 `--view 411x757 --density 2.625`）和游戏支持的最宽尺寸。要亲自看图，不能只看状态：两张全黑的图也会显示一致。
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

- 同一个问题尝试三次仍没有进展时停下，写明试过什么，并询问用户。
- 不修改移植结果里的文件，也不手工改图或改状态。要改就改工程，或报告缺陷。
- 有内容没有对照过时，不说游戏已经完成，要写明是哪一部分。

### 向用户报告

写明版本、可以重复结果的命令、在哪些尺寸下对照了多少张图以及最大差值、移植结果里保留了哪些白鹭 5 模块及其大小、哪些内容没有检查，以及限制：结果是网页游戏，无法在白鹭 7 的原生播放器、桌面宿主和小游戏包里运行。

## convert 路线

阅读与已安装 CLI 版本对应的中文或英文 Egret Migrate 指南，确认源工程目录与全新的输出目录。

新工程默认使用白鹭 7.4.0。核对 `doctor` 返回的 `engine.version` 与 `engine.sha256`。自动发现仅选择本地版本为 7.4.0 的 `egret2d.mjs` 或 `@egret/2d`。要指定其他构建，可用 `--engine` 或 `EGRET_MIGRATE_ENGINE`。未找到目标版本时，安装 `@egret/2d@7.4.0` 或提供对应的引擎文件。转换后核对 `conversion.json` 中的 `target.version` 与 `target.sha256`。`rebuild` 沿用原引擎。保留旧版验收记录，为新引擎单独复测同一场景和存档。

已有工程锁定 7.3.2 时，重建仍支持符合要求的独立 RES KTX2 图片。升级到 7.4.0 时，请保留原目录，核对工程 ID，并在同一浏览器、协议、主机和端口下先存档，再用升级版读档。

首先运行 `egret-migrate doctor` 检查环境就绪度（查找本地的 `egret2d.mjs` / `@egret/2d`、`esbuild`、`playwright` 或 `playwright-core`、`qrcode-generator`，并检查 `--with migrate-full` 可选模块的导出标记）。若存在可运行的原版 HTML 构建，先跑通一段完整玩法，记录进入路径、关键交互、视觉反馈以及重开后持久化的存档状态。

迁移白鹭 5.0.14 的《橡皮三国杀》大厅时，按指南使用 `--profile eraser-lobby` 并传入未经修改的仓库根目录，用两个浏览器会话对照原服务端的选房、加入与开局。需要可玩双人牌桌时选择 `--profile eraser-table`，逐座位对照出牌、血量结算与下一局发牌，并单独记录断线表现。

### DragonBones 迁移

工程声明了 dragonBones 时，在检查和转换中都传入 `--auto-bones`。逐组核对 `conversion.json` 的 `original.bones[].playback`，名称有歧义时使用经核对的 `--bones` 映射。保留原始输入和每项 `compat` 原因。对照结果要求保留旧播放器时，在该组映射中添加 `"compatibilityOnly": true`。不得删除不支持的轨道。对于 `bones7`，用 `verify` 核对导出的骨架、图集、贴图和播放器哈希。对照旧版检查姿态、插槽顺序、事件次数、淡入、循环衔接、重开和读档。画面差异与玩法结果分开记录。产物变化后先重建再复验。

新转换的 `bones7` 应标记为龙骨 7.1.2，三个核心文件与 7.1.0 和 7.1.1 逐字节一致。核查旧工程时按原报告中的哈希比对。从原工程重新转换以记录 CSS 纯色背景，固定姿态和视口，对照加色特效、旋转附件的着色和透明边缘。

Migrate 1.3.0 按白鹭 5 的经典变换换算插槽颜色。闪白在所有纹素上与白鹭 5 一致，其他着色也接近白鹭 5，但纯乘数着色与此前的转换结果不同。逐条复核 `MIGRATE_DRAGONBONES_TINT_CLAMPED` 发现（乘数加偏移超过满量程的插槽），与旧版对照其中间调。多段缓动曲线现在会播放每一段。格式不符的曲线会以 `MIGRATE_DRAGONBONES_UNSUPPORTED` 拒绝，并注明动作和帧，应与资源所有者一起修正原数据。1.3.0 之前转换的游戏保留原有颜色和只取第一段的曲线，重新转换后才会更新。

Web 默认检查 `region`。开启平滑且图集匹配、只绑定一次、没有旋转区域、透明留边通过检查时，白鹭 7.2.7 起的共享 WebGL2 和 WebGPU 宿主可使用 `page` 配合 `linear-srgb`。7.2.6 回退到 `linear`，`pixel-crisp` 使用 `nearest`。原生需单独核对实际帧，即使图集有透明留边也须使用 `region`，滤波限于 `linear` 或 `nearest`。

### 用 Migrate 1.5.0 准备经典工程

- 查看 `gap-report` 的 `adapters`，在严格转换前处理需要宿主适配的模块和重复调用。语义检查使用单独安装的 `typescript@5.9.3` 中的原始 `lib/typescript.js`。CLI 在加载前会校验 SHA-256。
- 受支持的 5.0.15、5.1 或 5.2 工程缺少 `manifest.json` 时，在 `gap-report`、`inspect` 和 `convert` 中同时使用 `--auto-source-order` 和 `--typescript`。按实际启动行为核对 `sourceOrderPlan.ordered`。遇到循环依赖或顺序存疑，改用显式的 `--source-order <order.json>`。
- 验证上舞台前能读取内联皮肤部件，上舞台后触发创建回调。传入 `--typescript` 时，给已识别 EUI 控件的 `.skinName` 赋值可以使用匿名 EXML 字面量或同文件常量。含插值或从网络获取的 XML 需要单独适配。
- Web 独立图片在 RES 中声明为 `image`，扩展名用小写 `.ktx2`。确认 7.4.0 浏览器包支持 KTX2，文件仅含单级 2D sRGB UASTC 4×4 图片，带透明通道时须确认颜色分量已乘以 Alpha 并设置了预乘标记。处理 `gap-report` 和 `convert` 对无效文件、扩展名与内容不符或用作图集页的提示。比对源文件和输出文件的字节，核对 `conversion.json` 的 `ktx2` 清单。工程含有这类图片时，才会在 `web/basis/` 中附带校验过的 Basis Universal 2.50 JS、WASM、`LICENSE.txt` 和 `NOTICE.txt`。通过 HTTP 或 HTTPS 提供游戏，在 CSP 中允许 `blob:` Worker，实测浏览器解码和透明边缘。仅检查容器无法确认显示效果。工具不会自动把 PNG 转成 KTX2。图集、字体、需要逐像素读取的图片和原生项目请保留 PNG。
- 若图片带有 `caBX`，请核对 7.4.0 的 Web 纹理限制。重建锁定 7.2.6、7.2.7、7.3.0、7.3.1 或 7.3.2 的工程时也适用。可直接显示的 PNG 仅允许在首个 `IDAT` 前有一个非空 `caBX`，且各块 CRC 必须正确。比对源文件、可编辑工程和 Web 副本的 SHA-256。成功显示不能证明凭据真实。早于 7.2.6 的目标或需要重新编码的原图须单独处理。
- 先复核 `issues.assets`，再决定是否给 `gap-report` 和 `convert` 加上 `--allow-legacy-srgb`。只有已识别的旧版 sRGB 配置可用该参数。其他不支持的配置需重新导出。对照画面颜色并保留 `resourceTransforms`。重建和升级会沿用已记录的自动排序、严格检查和旧版 sRGB 配置授权。

### 转换与验证

1. 运行 `egret-migrate doctor [--cwd <工作目录>] [--engine <egret2d.mjs>]` 与 `egret-migrate gap-report --source <白鹭5工程> [--merge-manifests] [--auto-bones] [--max-sources 4095]`。
   - `gap-report` **无需旧版白鹭专属编译器**：可扫描全部 TypeScript 源码、EXML 皮肤、`.res.json` 资源清单与龙骨三元组，输出精确到 `file:line:column` 的缺口定位、`suggestedAction` 修复建议与 `egret7Equivalent` 白鹭 7 等价写法（如 `egret.Geolocation`、`egret.Video`、`egret.CustomFilter`），并自动输出可复用的龙骨映射（`discoveredBones`）。
   - 运行 `egret-migrate inspect --source <白鹭5工程>`（按需附加 `--merge-manifests`、`--extra-assets <json>`、`--auto-bones` 或 `--max-sources <1..4095>`），分别查看 `routes.web.status` 和 `routes.web.apiReview`。词法扫描无法确认全部行为。
2. 运行 `egret-migrate convert --source <白鹭5工程> --out <白鹭7新工程>`（可显式传入 `--engine`/`--engine-version`/`--esbuild` 或交由零配置自动发现，支持 `--merge-manifests`、`--extra-assets`、`--bones` 或 `--auto-bones`、`--max-sources` 以及 `--preset classic-parity`）。
   - 转换管线会自动展开 `const enum` 并注入 `egret.registerClass(...)` 反射元数据（支撑 `getDefinitionByName` 与 `egret.is`），按支持范围转换多页/文本/XML/JSON 位图字体、`.res.json` 与图集帧 `scale9grid` 九宫格及旋转子图、`particle.GravityParticleSystem` 粒子系统、支持的 EUI 控件与约束布局、多滤镜链（`ColorMatrixFilter`、`BlurFilter`、`GlowFilter`、`DropShadowFilter`）以及龙骨曲线缓动/帧事件/淡入融合/染色，全程不加载旧版白鹭或龙骨运行时。
   - 若编译或皮肤解析报错，直接依据返回 JSON 中精确映射的 `src/*.ts:行号` 或 `*.exml:行:列` 在可编辑副本中修复。首次转换失败时重新运行 `convert`。只对已有 `conversion.json` 的完整转换工程使用 `egret-migrate rebuild --source <可编辑副本> --out <新构建目录>`。
   - 参照 `egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput` 查询实际版本和接口，检查模块和宿主要求。大量使用别名的工程可向 gap-report、inspect 和 convert 传入 `--typescript <可信的 typescript@5.9.3 lib/typescript.js>`。分别检查诊断和选中脚本的结果。重建和升级时须再次传入该参数，已开启的严格检查会保留。插入或删除页面后核对 TabBar 和 ViewStack 的选择状态。分别记录原版和各适配副本的结果。保留完整浏览器文件清单，包含转换时可能生成的 `legacy-layout.json`。注明外部 SDK、源码改动和最后验证到的玩法步骤。
   - 目标为 7.4.0 时核对引擎文件与可选模块。用 `convert --strict-api` 在发现 API 或引擎功能缺口时停止。更新已转换工程时使用 `upgrade --engine <egret2d.mjs> --engine-version 7.4.0`，指定源工程和新目录，不带显示和交互参数即可保留原设置。复核工程 ID、两份摘要和实机存档。共享场景每个检查点各保存一张同名截图。审阅 `comparison.json`，仅在阈值经过确认后启用 `verify --old <index.html> --max-changed <0..1>`，列出未验收或缺失的功能。
3. 动态界面需验证替换数据模型、双向状态切换、`ArrayCollection` 增删改、`Scroller` 惯性投掷滚动与虚拟化 `List`/`TileLayout`，以及龙骨 `EventObject` 事件回调、动作融合和插槽换装。
4. 运行 `egret-migrate verify --converted <白鹭7新工程> --scenario <场景脚本.mjs> --out <证据目录>`（传入 `--old <旧版HTML>` 执行原版与转换版的同场景对照；无旧版编译产物时可省略 `--old`，独立执行 `first-action`、`round-finished`、`restart`、`first-action-after-restart`、`save-restored` 五步闭环验收）。
5. 使用 `egret-migrate upgrade --source <已验证工程> --out <升级版工程> --preset hd-smooth|pixel-crisp|mobile-ergonomic` 合成白鹭 7 升级体验（在完整保留 `projectId` 存档命名空间的前提下，开启 WebGPU 优先渲染、2× HiDPI 超清或像素整数倍缩放、硬件采样快路径、静态图层缓存、移动端 44px 触控热区自适应扩展，以及面向无障碍与浏览器 Agent 的实时 EUI DOM ARIA 语义树投影），随后再次执行 `egret-migrate verify` 验证，并可按需运行 `egret-migrate preview --run <证据目录> --address <局域网IPv4>` 生成真机扫码预览。

成功的迁移交付可编辑的白鹭 7 源码工程、包含所需运行时文件的 Web 构建、通过验收的玩法检查点报告以及可选的白鹭 7 体验升级产物。缺少依赖、源码、权限或外部服务端时，保留已有产物并准确报告阻碍和已完成的步骤。未经用户授权不得外发源码或报告。

接手兼顾原生路线的陌生工程时，同时查看 `egret-migrate inspect` 输出的 `routes.web.nextAction`、`routes.android.nextAction` 与 `routes.hostUsage`。[双路线接手说明](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.5.0/tools/egret-migrate/README.zh-CN.md#选择目标前同时查看两条路线)。
