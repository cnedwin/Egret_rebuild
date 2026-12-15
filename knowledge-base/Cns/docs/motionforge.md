# MotionForge：从角色原画制作 2D 骨骼动画

[English](../../en/docs/motionforge.md) | 简体中文

MotionForge 为 Wing 的[白鹭龙骨流程](#egret-wing)和 Spine 命令行流程提供共用的美术处理、绑定和动作制作能力。Wing 新建的 2D 骨骼角色默认使用白鹭龙骨格式。Spine 命令行工具接收一张角色原画和游戏需要的动作，输出拆分好的部件（含补画的遮挡区域）、带加权网格的骨架、关键帧动作、预览和验收材料。命令行工具输出 Spine JSON，构建后需要用对应版本的官方 Spine 运行时检查加载和播放，才能发布。默认版本为 4.3，4.1 仍为使用它的团队保留，在本地用团队自备的 4.1 运行时检查。MotionForge 位于 `tools/motionforge/`，需要 Node 20 或更新版本。同一份源码有三种用法。

- 在仓库中运行 `node tools/motionforge/bin/motionforge.mjs`。
- 在 Egret Wing 中，编辑器和游戏共用同一套白鹭龙骨求值器。已有的 Spine 游戏保留原播放器。
- 用 `node tools/motionforge/export.mjs` 打包为 Codex 插件和 WorkBuddy Skill，脱离引擎独立使用。

## 来源与权利

MotionForge 最初是为客户编写的 Python Skill（0.3.0 版，依赖 Pillow 和 NumPy），输出 Spine 4.1。代码归项目所有者所有，在本仓库以 Apache-2.0 发布。客户的演示美术不在仓库中；仓库里的示例角色是原创的，由 MotionForge 自己的程序化模块绘制。当前版本（0.4.0）是借助 AI 完成的 Node 移植。它保留了原有的流程、计划文件格式和检查，并做了以下改变：动作按项目需要编写，不再固定为四段；原先针对某个角色皮肤和衣服颜色写死的规则，改为写在计划中的颜色规则；程序化的眼睛和嘴部变形改为使用替换贴图；官方运行时检查同时覆盖 4.3 和 4.1，离线预览不再需要 Spine Web Player。

## 流程

1. **任务**：`motionforge new` 保存原画和需求说明；Word 文档会转成 `requirements.md`。原画必须是透明背景的 PNG；已分开的图层用 `--parts` 带入。
2. **部件**：拆图计划用多边形、矩形、遮罩或颜色追踪把每个可见像素分给一个部件；被遮挡的区域用相邻像素延伸或独立的补画填充；所有部件必须逐像素还原原画。也可以在清单中直接提供已分开的部件。编写动作之前，`motionforge cut` 会在原画上用各自的颜色标出每个部件，并列出部件中脱离主体的像素孤岛。
3. **骨架**：每个部件对应一根骨骼和一张加权网格，在关节附近向父骨骼过渡。连续的小臂可以在手腕处带一根末端骨，其他部件（例如手持物品）可以挂在这类末端骨上。部件打包进 2048 像素的图集页，边缘向外复制以防采样串色；每个部件周围的透明像素取它的边缘颜色，引擎对图集页做线性过滤时不会画出黑边。
4. **动作**：动作需求列出游戏需要的每段动作，用角色语义名或骨骼名上的关键姿势表示，可带缓动、事件和附件切换；循环动作首尾闭合，单次动作回到静止姿势或停在最后一帧。每个通道编译为独立的 Spine 时间轴，使用不会过冲的 Bézier 切线。预设只是可以复制修改的起点数据，不限定能做什么；也可以直接编写 Spine 时间轴。
5. **检查**：输出版本对应的官方 Spine 运行时加载骨架，以 30 Hz 播放每段动作，不得出现加载错误、非有限或翻转的三角形，附件和事件须符合预期（`qa/runtime.json`）；静止姿势与原画逐像素一致；以 30 Hz 和 60 Hz 采样每段动作，所有加权三角形既不翻转也不塌陷；按需求检查动作起止是否回到静止姿势；检查小臂宽度，不通过时先尝试调整袖口权重。任何一项失败都会停止构建。
6. **审查**：`preview/official.html` 由检查该骨架的官方运行时播放。自包含的 `preview/index.html` 另外提供网格叠加和截帧功能；没有浏览器时，`motionforge frames` 可绘制 PNG 帧图。`qa/visual-review.json` 记录审查者所见。只有输出版本的官方运行时检查已通过、所有项目通过、截图齐全、运行时文件与检查时一致，`release-check` 才会通过。

## 官方运行时检查与 MotionForge 自带预览

骨架能否正常工作，由官方 Spine 运行时决定。构建会查找已安装的目标版本 `@esotericsoftware/spine-core`（本仓库为 4.3.13），或使用 `--spine-runtime` 指定的运行时：spine-core 包目录，或来自正版 Spine 发行包的 Spine Web Player 脚本，例如原版 MotionForge 使用的 `spine-player-4.1.56.min.js`。没有对应版本的运行时时，候选仍会生成，但保持待定，`release-check` 会拒绝它。用户指定的运行时必须可用，否则构建会立即停止。`motionforge runtime-check` 可以为已有候选补做检查，无需重新构建。

在 Spine 命令行流程中，MotionForge 自带的求值器用于离线预览和快速几何检查，审查时无需先安装播放器。它不是 Spine 运行时，也不取代 Spine 运行时；官方运行时检查会把它与运行时对比，差异超过角色尺寸的 1 % 时构建失败。`lib/pose.mjs` 和 `lib/atlas.mjs` 独立实现了 MotionForge 所写子集的求值，没有参考任何 Spine 运行时源码：普通继承的骨骼、区域和加权网格附件、旋转/平移/缩放/切变时间轴（含单通道形式）、附件和颜色切换、网格变形关键帧、绘制顺序、事件以及交叉淡入淡出。子集以外的内容会被拒绝并指出名称。仓库测试在手工构造的骨架上与 Spine Core 4.3.13 对比：骨骼矩阵误差在 7.3e-6 以内，顶点误差在 1.5e-5 以内，UV、绘制顺序、附件和事件完全一致；

审查发现预览在三处与 Spine 运行时不一致，现已改为与运行时相同：

- Bézier 关键帧：在曲线参数的每个十分之一处取点，再用直线连接。精确求解曲线时，Wing 的一段快速攻击动作与运行时相差 2.8 个世界单位，官方运行时检查发现了这一问题。
- 时间轴第一个关键帧之前保持初始姿势，而不是第一个关键帧的值，因此附件切换和较晚的第一个关键帧不再让正确的构建失败。
- 关键帧时间是 32 位浮点数，落在 30 Hz 采样点上的关键帧与运行时同时生效。

现在示例角色每段动作的预览与 Spine Core 4.3.13 的差异都在 5e-5 个世界单位以内（示例角色和演示角色）。

在 Egret Engine 7 中，4.3 输出通过运行官方 Spine Core 4.3.13 的 `@egret/spine` 播放；仓库中有一项测试会在其中加载并播放示例角色。命令行工具不为 Spine 文件另提供游戏播放器。

## Egret Wing

### 白鹭龙骨

在 Wing 复古模式中，打开「骨骼动画 → 新建 / 导入」，可以先生成离线角色或导入准备好的原画。Wing 服务端 `Wing/server/bones-character.mjs` 中的 `generateAgentBonesCharacter` 接收项目、槽位、角色描述和动作名。预设角色使用指定颜色或可选的 AI 配色。常用动作有 `idle`、`move`、`attack` 和 `hit`。新动作名按词义对应到一类动作，无法对应时生成一个手势。用于场景之前，请检查并细调生成的关键帧。

- 单人正面站姿可以选「单张原画」。透明背景 PNG 最大 12 MiB，总像素不超过 4,194,304，单边不超过 4,096 像素。本地工作线程根据轮廓估算十个关节点，绑定前可以拖动或用方向键微调。校正点必须在可见轮廓内，离估算位置的距离不能超过角色高度的 15%。导入时会用可见颜色延伸接缝，无法还原遮挡的画面。手臂紧贴躯干、两腿重叠或衣物挡住肢体边界时，请改用分层原画。
- 选择含 `source/character.png` 的文件夹，提供 `parts/manifest.json` 和清单引用的各层 PNG，或一份 `cut-plan.json`。浏览器导入只读取标准路径，最多 96 个文件，合计不超过 14 MiB，可附带 `motion-brief.json` 关键姿态。导入用的副本中请移除 `motion-plan.json`。本地 `artworkDir` 任务还可通过第 2 版 `job.json` 指定输入文件名。独立工作线程在绑定前验证文件并还原原画。单图自动化只需 `source/character.png`，可另附 `joints.json`，其中的 `joints` 字段记录校正后的关节点，以原图左上角为原点，单位为像素。
- 导入 DragonBones 5.x 局部变换 JSON 时，支持单骨架、默认皮肤、图片附件、图集 JSON 和一张 PNG。转换会保留支持的关键帧和帧事件。二进制文件、编辑器工程、嵌套骨架、约束和变形网格不在导入范围内。转换结果另存为新角色。
- 可编辑的 `.bones.json` 包含 `format: "egret.bones/1"`、骨架尺寸、骨骼、插槽、皮肤、动作和事件定义。`_wingBonesMeta` 关联图集和贴图页。文件无需 Spine 版本号。编辑器将两段 IK 烘焙为旋转关键帧。动作重定向会检查骨骼层级并转移骨骼轨道和事件，遇到不兼容的骨骼链、插槽轨道和变形轨道会拒绝转换。
- 保存角色后选择骨骼，打开「生成动作」。本地点头、摆动、弹跳或呼吸只为选中的骨骼生成关键帧。「AI · 按描述编排」可让多根骨骼联动，支持最多 128 根骨骼。助手接收动作描述、时长、重点骨骼、骨骼名、层级、角色高度、初始局部位置和旋转，原画和项目文件留在本地。Wing 校验返回的姿态，补上首尾静止帧并预览新动作。在时间轴上检查草稿后手动保存。关闭窗口会取消请求。
- `wing.setAttachment(actor, slotName, key)` 单独控制一个白鹭龙骨角色的一个骨架插槽。可指定当前皮肤或默认皮肤已有的附件键。传 `null` 隐藏插槽，传 `undefined` 交还动画控制。如果切换皮肤后指定附件不可用，会暂时恢复动画控制，切回支持的皮肤时再次生效。
- 编辑器和游戏共用姿态求值库。游戏采用 `Mesh2D`、每个角色独立的时钟和共享的纹理租约。用 `wing.act` 播放指定动作，用 `wing.setSkin` 切换已有皮肤，用 `wing.onAnimationEvent` 监听事件帧。监听接口返回取消订阅函数。原生打包按字符边界拆分较大的 UTF-8 骨架文件，适配宿主每次 256 KiB 的文本读取上限。

2026-12-15，本地检查覆盖 Edge 播放、小游戏沙箱和 iOS、Android、鸿蒙工程导出。iOS 模拟器首轮因贴图页不可用而失败。补齐原生贴图页注册后，模拟器用 346,077 字节的角色文件显示了骨架，并在 0.30 秒报告一次命中。真机播放、小游戏官方客户端、在线 AI 质量和持续运行性能仍需单独验证。

### Spine 兼容

Spine 4.3 槽位在复古模式下只读。明确选择生成 Spine 4.3 时，Wing 会检查几何数据，用 Spine Core 4.3.13 复放动作后再写入。已有项目保留原播放路径。使用 Spine 插件的项目在 RSDK 打包时需另行提供原生入口。

- `Wing/public/runtime/spine-player.mjs` 用 Spine Core 4.3.13（npm 发行版中未经修改的文件）加载 Spine 4.3 导出文件。动画、约束和物理由运行时计算，绘制命令也由运行时生成；这个模块只把命令复制到引擎的 `Mesh2D`，做法与 `@egret/spine` 相同。
- 从 Spine Editor 导入的 4.3 角色也由同一个播放器播放。其他版本的 Spine 数据仍走 Wing 原有的逐骨骼路径。
- 只有包含 Spine 4.3 角色的游戏才带上运行时。这时它的舞台、源码包和模块化游戏的单页都会包含播放器、运行时及其许可证，游戏发布须遵守 Spine 的授权条件。

独立的预览页面只留在工作台。主角的槽位卡片会显示一个由导出文件生成的预览页；这个页面由只读的项目源站提供，不属于游戏资源。

简单的关节动作不需要 Spine。Agent 在代码里编写：把各部件放进嵌套容器，在关节处转动；Wing 给 Agent 的说明里写明了这一点。

打包后的 Wing 没有 `tools/` 目录，因此 `node tools/motionforge/sync-wing.mjs` 会把库复制到 `Wing/server/motionforge/`，把求值器和图集读取模块复制到 `Wing/public/runtime/motionforge/`，把官方运行时复制到 `Wing/public/vendor/spine/`；仓库测试要求每个副本与来源逐字节一致。游戏在运行时旁附带的许可证，是仓库中经过审查的 `third-party/spine-core-4.3.13.LICENSE`，与发行版自带的许可证字节一致；Wing 构建时会把它放在打包应用的引擎文件旁边。

## 制作客户交付包

`node tools/motionforge/deliver.mjs --output <目录> --playwright <已安装的 playwright 包> [--spine-41 <spine-player-4.1.x.min.js>]` 用于制作交给客户的交付包：

1. 通过 MotionForge 自己的任务流程构建 `tools/motionforge/demos.mjs` 中的演示角色，输出 Spine 4.3；提供 4.1 运行时时再输出 4.1。角色都是原创的：带战斗动作的剑士、带表演动作的法师和带平台跳跃动作的盾卫，每份动作需求都按对应的游戏类型编写。每次构建都必须通过官方运行时检查。
2. 在 Edge 中从 `preview/official.html` 录下每段动作的 5 帧和一段播放录像，并写出一份审查表，记录每个构建运行时文件的 SHA-256。
3. 由人查看这些帧和页面并填写审查表。然后加 `--review <审查表>` 构建到新的目录：构建结果是确定的，审查表只适用于相同的运行时文件，之后每个候选都必须通过 `release-check`。
4. 交付包包含中文首页、演示角色及其 Spine 文件、预览和验收材料、两个安装包、说明文档、Apache-2.0 许可证和 `verification.json`，打成一个压缩包。页面加载的官方运行时附带其许可证，供持有 Spine 授权的客户使用。

## Codex 插件与 WorkBuddy Skill

`node tools/motionforge/export.mjs --output <目录>` 根据 `tools/motionforge/skill/` 和脚本生成两个压缩包：`motionforge-codex-plugin.zip`（`plugin.json` 和 `skills/motionforge/`），以及 `motionforge-workbuddy-skill.zip`（同一个 Skill，加上 WorkBuddy 的显示字段，引用路径改为 `@` 形式）。两者都附带 Apache-2.0 许可证，只需 Node 即可运行；测试会解压 Codex 包并运行其中的脚本。每个压缩包都附一份 README：运行条件、安装方式和第一批命令。

## 验证

2026-12-09，Windows 11 x64，Node 26.7.0：

- MotionForge 的 103 项测试全部通过，覆盖编解码、栅格操作、求值器与 Spine Core 的对比、动作需求、骨架、拆图和检查、从 `new` 到 `release-check` 的完整任务（含旧的第 1 版任务）、预览脚本、两个压缩包、Wing 副本，以及客户工作流程：`cut`、`build`、`runtime-check`、`frames` 和 `release-check`，被拒绝的原画、不可用的运行时、`motion-plan.json` 和清晰的错误信息；还覆盖官方运行时播放页，以及预览在第一个关键帧之前和采样点上与运行时一致。
- 对库的代码审查和对导出包的客户试用发现了本版本修复的问题；试用在仓库之外运行了两个压缩包，并让一个 4.1 候选通过了发布检查。
- 官方运行时检查：测试中的每次构建都通过了官方 Spine Core 4.3.13 的检查；没有 4.1 运行时的 4.1 构建保持待定，并被 `release-check` 拒绝。测试之外，示例角色以 Spine 4.1 构建后，也通过了来自正版发行包的官方 Spine Web Player 4.1.56 运行时的检查：每段动作都能加载和播放，`hit` 事件时间与 4.3 相同。
- 该次验证中的每个 Spine 4.3 主角都用 Wing 自带的 Spine Core 文件检查；测试中绑定的主角最多有六段动作，全部通过。
- 示例角色每段动作的 MotionForge 预览与 Spine Core 4.3.13 的差异都在 5e-5 个世界单位以内（示例角色和演示角色）（含 Bézier 关键帧），示例角色能通过 `@egret/spine` 播放。
- `node tools/motionforge/verify-browser.mjs` 使用已安装的 Edge 158.0.4370.61 和 Playwright 1.62.1，用 Wing 的播放器（基于官方 Spine Core 4.3.13）通过 Egret 的 WebGL2 和 WebGPU Host（NVIDIA Blackwell 适配器）播放示例角色：两条路径上静止姿势的 200 个采样点全部与原画一致；摆出姿势后刀刃的 40 个采样点全部落在官方运行时给出的位置（y 轴朝下）；期望刀刃仍在静止位置的对照 40 个点中 0 个匹配；`hit` 事件只触发一次。记录见 `verification/devices/wing-spine-player-20261209.json`；此前 MotionForge 自己的游戏播放器（现已移除）的一次运行记录见 `verification/devices/motionforge-player-20261209.json`。
- Wing 的角色生成、导出和端到端测试通过。
- `deliver.mjs` 把三个演示角色分别构建为 Spine 4.3 和 4.1，六个构建全部通过官方运行时检查（Spine Core 4.3.13 和 Spine Web Player 4.1.56 运行时）：每段动作都能加载、播放并发出事件，预览差异在 5e-5 个世界单位以内。Edge 158 录下了官方运行时播放页：每段动作 5 帧，以及 4.3 构建的播放录像。记录见 `verification/devices/motionforge-delivery-20261209.json`。
- 2026-12-10，项目负责人根据这些帧确认了演示角色的视觉审查。之后每个候选都通过了 `release-check`，交付包随之生成：223 个文件，压缩包 6.6 MiB。在 Edge 中打开解压后的副本，首页 30 个链接全部可用，9 个播放页全部运行无误。记录见 `verification/devices/motionforge-delivery-package-20261210.json`。

尚未验证：其他画师角色的绑定效果、专业动画师对动态效果的审查（项目负责人审查的是关键帧）、手机和其他设备、Safari 和 Firefox、大量角色同屏时的性能，Spine Editor 打开 `editor/` 输出的情况，以及从 Spine Editor 导入的 Spine 角色在真实浏览器中的 Wing 游戏里的播放。
