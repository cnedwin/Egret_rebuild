# 🪽 Egret Wing · 白鹭引擎 7 AI-Native 游戏创作剧场

> **羽翼为形，连接为意 · 墨色为骨，青色为心**  
> 面向个人创作者、独立工作室与商业团队的跨平台（Windows / macOS / Web）AI-Native All-in-One 游戏创作平台，深度驱动 **白鹭引擎 7（Egret Engine 7.2.6 · `egret2d` & `egret3d` World3D）**。

Wing 的整个工具环境叫作**剧场**：中间的**舞台**运行游戏；右边是**副导演台**，放着副导演的建议、游戏体检、手感与配表、美术与音效和记忆；副导演台下方是**导播台**，创作者在这里说要改什么。

打开[玩法基因](docs/GAMEPLAY-GENES.zh-CN.md)，在副本里试一条新规则，对照原作试玩，或为下一款游戏提炼经验。

从发布面板或 IDE 任务[打包移动游戏](../knowledge-base/Cns/docs/wing-mobile-builds.md)。Android、iOS 和鸿蒙默认使用配套 RSDK 原生构建。依赖浏览器接口的离线游戏可选「H5 快速打包」。签名材料保存在项目外。

## 在复古模式里直接编辑游戏

在「简洁」「专业」右侧选择「复古」。可以独立使用三个编辑器，无需模型账号。第一次保存内置模板时，Wing 会打开个人副本。切换项目、模式或编辑器前，会提示你处理尚未保存的修改。试玩使用隔离的临时存档。

### 做一个能在游戏中打开的活动弹窗

1. 在「UI 布局」选择实际场景，拖入「活动弹窗」。填写标题、正文和按钮文字，设为「关闭弹窗」，勾选「运行时默认隐藏」。再拖入一个按钮，选择「打开弹窗」并指定目标。点「试玩」，检查打开和关闭。示例奖励动作会改变试玩中的金币。
2. 用显示列表找控件，用方向键微调，按 Ctrl/Cmd+D 复制。右侧可以对齐、停靠到安全区、复制样式。分组、锁定、隐藏图层和「存为组件」仅在本次布局编辑期间保留。保存后，控件和运行时属性写入 `layout.json`。2D 和 3D 项目都能编辑二维界面。
3. 给文字绑定游戏状态、存档或数值表中的键，在文字里用 `{value}` 标出数值位置。按钮还可以切换场景，或选择「发送 UI 事件」。保存后点「前往源码」，检查 `wing.onUiEvent` 的监听代码，再选择插入位置。自动定位的代码行需要人工核对。已有控件可以用 `wing.tag` 设置稳定 ID，部分动态或经过变换的节点只读。

### 新建游戏时怎么选择角色动画

把「主角动画」留在「自动」，直接描述玩家看到的动作。例如“边跑边招手”需要上下身分开控制，图标轻轻放大只需缩放，逐帧手绘的循环动作适合序列帧。手动选择的 2D 格式优先于文字描述。要新建 Spine 4.3 角色，请明确指定。已有 Spine 角色沿用独立播放器。发行前请核对[运行时许可](../third-party/spine-core-4.3.13.LICENSE)。含 Spine 的 RSDK 原生项目需要另配游戏入口。

- **2D 主角**。在通过 `wing.slot2d` 使用的主角槽声明里，Agent 可写入 `"motion":"bones"` 或 `"motion":"static"`，并通过 `"actions":["wave","jump"]` 等指定额外动作。自动绑定支持工程内透明背景的正面人形 PNG。没有原画时，Wing 可生成可替换的示例人形。绑定失败时保留原图，可在「复古」模式复核。已选定的原画、上传的参考图或主角不明确时跳过自动绑定。设置关节名和遮罩前先查 `.wing/studio/engine/bones.guide.json` 和 `types/egret7-wing.d.ts`。
- **3D 模型**。开始编辑时查阅 `.wing/studio/engine/models.guide.json`。它优先列出已有模型链接的槽位，最多 16 个槽位，每个模型最多列出 64 个动作名。只解析本地 GLB 或 glTF，远程链接也占用名额并标记为未知。注意省略数量。有蒙皮也可能没有动作。移动 `wing.slot3d` 角色可自动切换行走和待机。播放其他单次动作时，用模型的实际片段名调用一次 `wing.act`。传入 `idle` 可解除倒地状态。静态模型需要另做关节运动或制作动作片段。
- **试玩验收**。单次动作只触发一次。从游戏实际镜头观察预备、接触、跟随、脚底滑动和循环接缝。在目标设备对比单人和多人同屏的帧耗时。降低远处细节时保留接触事件与动作轮廓。仅凭动作清单无法确认播放效果或性能。

### 调整角色动作并用于场景

进入「复古 → 骨骼动画 → 新建 / 导入」。选「单张原画」，拖入一张透明背景的正面站姿 PNG。画面中只放一个角色，露出颈部，双脚分开。遇到手臂贴身或衣摆遮住髋部时，检查自动估算的分界。沿手臂内缘拖动黄线上的点，把虚线中央的控制点移到衣摆下沿，点「确认分界并检查关节」。再次改线后需要重新确认。拖动十个关节点，或用方向键微调。创建前重点检查颈部、肩膀和髋部。Wing 会用邻近纹理补绘不透明部件下的遮挡区域。遇到四肢交叉、长披风遮挡或需要补画细节的情况，请提供分层原画。

遇到曲线衣袖，Wing 会沿连续边缘增加折点。选中一点，使用「增加折点」或「删除折点」，每侧保留 3 到 9 个点。「预览切层」先校验各层能否精确还原原画的可见像素，再展示含遮挡补绘的独立图层。点图可放大。检查腰带、护肘与袖口的归属。静止时看似完整的角色，抬手时仍可能带起衣身。

遇到贴身衣袖，点「AI 检查分界」查看实际样张和接收方。确认后，Wing 才将样张、原图尺寸、画面位置和分界坐标发给所选助手。本机 Codex 也可能使用在线模型。Wing 会按建议线重新切图，在本机校验重组结果。对比两版，采用或撤回建议，再确认分界并创建角色。两种预览都不写入工程。最后在游戏实际尺寸下播放一次抬手，检查肩肘动作。

也可以在本地生成角色、导入 MotionForge 文件夹，或转换 DragonBones 5.x 导出文件。文件夹默认包含 `source/character.png`，再配上 `parts/manifest.json` 和各层 PNG，或提供 `cut-plan.json`。转换旧龙骨时选择骨架 JSON、图集 JSON 和一张 PNG，支持局部变换、单骨架、默认皮肤和图片附件。二进制文件、编辑器工程、嵌套骨架、约束和网格变形暂不支持导入。请保留原始文件。

预览需要 WebGL。可以拖动关节和网格顶点、调整权重、用洋葱皮比较姿势、编辑贝塞尔曲线和事件帧。两段 IK 会写入旋转关键帧。可以新建或复制动作，混合动作后把当前姿势写入时间轴，还可以从层级兼容的角色重定向骨骼轨道和事件。附件和网格编辑作用于默认皮肤。保存动作后预览皮肤。点「用于场景」检查将要插入的 TypeScript 代码，所选皮肤通过 `wing.setSkin` 生效。保存动作不会改变默认皮肤。

保存后选中骨骼，点「生成动作」，填写新动作名和时长。试试选头部做点头，或选根骨骼做弹跳。四种本地动作都能离线生成。选择「AI · 按描述编排」时，Wing 把描述、时长、重点骨骼、角色高度，以及全部骨骼的名称、父子关系、初始局部位置和旋转交给当前助手，原画留在本地。草稿可预览、撤销和逐帧修改，点「保存动画」才会写入项目。

```ts
// 在 setup 中使用，假设主角槽位的攻击动作带有 hit 事件
const hero = wing.slot2d('hero', { x: 160, y: 200, width: 96, height: 128 })
const off = wing.onAnimationEvent(hero, event => {
  if (event.clip === 'attack' && event.name === 'hit') console.log(event.time)
})
wing.act(hero, 'attack')
```

用 `wing.setSkin(hero, name)` 切换骨架中已有的皮肤，调用 `off()` 取消监听。每个角色独立计时，指定动作会播放到最后一帧。已有 Spine 4.3 槽位在复古模式下只读，游戏保留原播放方式。

白鹭龙骨角色可以通过 `wing.setAttachment(hero, slotName, key)` 单独替换一个部件。用骨架里的插槽名和该插槽已有的附件键。传入 `null` 隐藏部件，省略第三个参数让动画重新接管。角色加载期间，每个插槽只保留最后一次选择，调用返回 `false`。省略第三个参数可清除待应用的选择。只有立即生效才返回 `true`。

### 复用动作，制作表情

1. 把来源和目标角色保存在不同槽位。在目标角色上点「动作重定向」，检查自动匹配结果，手动指定未匹配或有歧义的骨骼，再预览并保存新动作。位移会根据身高和肢体比例调整。含插槽、变形或绘制顺序轨道的动作不能迁移。
2. 在运动中的骨骼链上选一根子骨骼，打开「物理跟随」，调整弹性频率、阻尼、惯性和偏转上限。烘焙后会替换该骨骼的旋转轨道，关键帧仍可编辑。要保留两个版本，先复制动作。播放时无需物理插件。
3. 打开「面部表情」，把眼、嘴等已有附件与局部骨骼偏移组合起来。先点「添加表情」或「更新表情」，再点「保存动画」。假设已定义 `blink` 和 `smile`，用 `wing.setExpression(hero, 'blink', 0.14)` 短暂眨眼，用 `wing.setExpression(hero, 'smile')` 保持微笑，用 `wing.setExpression(hero, null)` 清除。原动作会持续播放。整张头像需要先准备独立的五官部件或骨骼，才能分别控制。

### 精修动作并独立交付角色

1. 选中已保存的动作和一根骨骼，在「生成动作」中选「AI · 精修当前骨骼的旋转」，为副本命名。可以描述起势、接触和收势。助手还会收到该骨骼的 13 个旋转样本、抽检提示、动作测量值和匿名事件时刻。事件名称和内容留在本机。副本保留其他轨道与事件。支持 0.2 到 12 秒的连续旋转轨道，每个修正关键帧最多增减 45°。按 60 Hz 采样，保留原关键帧与修正关键帧的时间点，合并相差不足一微秒的时间点。精简中间关键帧时，采样点的角度误差不超过 0.025°。
2. 点「姿势 → 检查」，选择提示即可定位骨骼和时间。检查会比较相同附件与初始姿势的三角形朝向，抽查旋转与位移速度、网格塌陷与拉伸。最多抽检 181 个姿势，显示 12 条提示。报告注明抽检的皮肤。若没有名为 `default` 的皮肤，播放与已保存动作的检查从第一套皮肤开始。三角形对比次数为零时，仅检查了速度。请再检查脚底接触、遮挡和动作衔接。刻意设计的镜像或快速动作也可能触发提示。
3. 点「用于场景」插入 TypeScript。下面的例子假设角色已有待机、挥手动作和两根指定骨骼，请按实际名称替换。主动作控制事件、附件和网格变形，随后依次计算最多 8 层骨骼动画、表情和最多 32 个约束。骨架 Y 轴向上，角度用度，时间用秒。

```ts
const actor = wing.slot2d('hero', { x: 200, y: 350, width: 140, height: 210 });
wing.setAnimationState(actor, 'idle', { mix: 0.12 });
wing.setAnimationLayers(actor, [{ animation: 'wave', mask: ['arm'], weight: 0.8 }]);
wing.setBoneConstraints(actor, [{ type: 'spring', bone: 'sleeve', frequency: 3, damping: 0.65 }]);
```

给对应方法传 null 可解除覆盖。实时弹簧跟随父骨骼旋转，想在时间轴上调整时可选择烘焙。同骨架同姿势的角色可以共享有容量上限的几何缓存。隐藏父节点会跳过绘制，动作时钟继续推进。

4. 保存以后点「导出角色包」，解压 ZIP，离线打开 `preview.html` 查看保存快照。保留同一目录中的 `character.bones.json`、`character.atlas` 和所有 PNG。清单和 SHA-256 文件可以核对内容。`bones.guide.json` 按角色的实际名称生成各项调用示例。请把示例中的工程槽位 `hero` 换成目标槽位。示例为 `null` 表示角色缺少适合该调用的数据。随包的 `runtime/egret-bones.mjs` 提供姿势求值与播放时钟，无需安装 Wing。可使用下文的 WebGL 画布或自行绘制三角形。在另一工程点「新建 / 导入 → 角色包」，选择 ZIP。Wing 校验文件后只导入角色数据和贴图。没有动作的角色会补上可编辑的空待机动作。压缩包上限 48 MiB，展开后合计最多 80 MiB。

**检查原画与动作。** 正面站姿的橙色袖线需要优先核对。绑定前可以拖动调整。圆形护肘和护膝能辅助定位关节。分层原画存在多处接触时，可在 `qa.artwork.pivotCorrections` 查看修正。手工指定的关节会保留原位置。

**查看动作节拍。** 打开《五行照夜》的阿照，选中 `attack` 并检查 `arm`。将 0.24 秒的点火姿势与提前 1/60 秒的姿势对照，再在游戏里打出「灯花」，按实际显示尺寸检查轮廓并核对伤害结算时刻。事件也可以只提示演出。检查会在原有姿势预算内纳入常规采样间的关键帧，并抽查曲线过渡。部分抽检可能遗漏姿势。

使用编辑器项目密钥请求 `GET /api/projects/:id/retro-rig?slotId=actor-keeper&view=review&clip=attack&bone=arm`。有足够数据时，`review.direction` 会给出相对首帧的局部转角。跟踪点取绑定姿势下距离最远的直属子骨关节，无子骨时取自身关节。轨迹路程和首尾间距用角色身高的百分比表示。`followMs` 为正表示子骨的局部转角更晚达到峰值。动作如需保持在终点，首尾间距可以不为零。

对已保存的动作勾选「按画面精修」，Wing 会在本机优先选取事件时刻和关键姿势，生成八帧样张。相邻格的时间间隔可能不同。副本沿用原样张的时刻和机位。先核对样张和接收方。确认后，Wing 会将这张图、指令、骨骼信息、关节样本和检查提示发给所选助手。本机 Codex 也可能使用在线模型。OpenAI、Claude 和 Gemini 需要选择支持图片的模型。更改请求或接收方后要重新预览。在相同比例下切换查看原版和副本，满意后再把副本加入草稿，另行保存。

**播放。** 复古编辑器和离线预览可用 WebGL 计算蒙皮。新版角色包内的 `runtime/skin-gl.mjs` 使用独立画布，接入示例见 `README.txt`。支持最多 60 根骨骼、每顶点最多四个权重。正在做网格变形、超出权重数量或缓冲区预算的部件仍由 CPU 按完整权重计算。检查网格时也能读取 CPU 顶点。离线预览暂停后会停止持续绘制。

**打断过渡。** 淡入过程中再次调用 `player.play`，下一次混合从当前骨骼的局部姿势开始。播放器只保留一份基础姿势，实时动作层、表情与约束仍各生效一次。短动作或静态动作到达最后一帧后，过渡仍按游戏时间推进。展示这个姿势时请继续调用 `update`。事件、附件、颜色、绘制顺序和网格变形只取目标动作。带旋转限位的关节按数值区间插值，其余关节走最短圆弧。连续切换保留弹簧滞后。直接切换（`mix: 0`）或显式重播同一动作会重置弹簧。游戏里的 `wing.act` 仍在片段结束时恢复自动选择。需要停留在末帧时请用 `wing.setAnimationState(actor, clip, { loop: false })`。

游戏用 `wing.slot2d` 同步创建多个角色时，指向同一 `.bones.json` 地址的角色在这一批内只读取一次骨架和图集，共用一份编译好的骨架。每个角色独立控制播放时间、表情和附件，也各自持有和释放纹理。下一批创建、失败重试或再次更新同一槽位都会重新读取。Spine 仍使用独立的加载流程。

游戏里的 `wing.slot2d` 继续使用 Mesh2D。角色密集时，画面中占比较小的背景角色的普通循环动作可复用前一份网格。调整后索引顶点的外包框须与当前帧一致，且投影顶点误差须在容差内。动作时钟和事件照常推进。拉近、快速运动或手动控制时可恢复完整更新，无需额外配置。

为本地 Agent 准备 2D 创作或编辑工作区时，Wing 会在所选引擎的文档旁写入 `.wing/studio/engine/bones.guide.json`。编辑时还会在 64 KiB 预算内附上最多八个可读取角色的名称表。其余角色可按下文单独查询。

**Agent 用法**可在仓库运行 `node tools/egret-guide.mjs --card wing-bones`。向本地编辑器请求 `GET /api/bones/guide` 获取 JSON 参考和示例。在请求头中带上编辑器项目密钥，访问 `GET /api/projects/:id/retro-rig?slotId=hero&view=guide` 获取角色名称表、时长、事件标记和当前槽位的 `examples` 调用示例，或用 `&view=review&clip=idle` 获取已保存动作的检查报告。密钥不要放入提示词。使用接口前请核对当前安装的类型声明。角色包采用白鹭龙骨 1 格式，旧 Spine 文件仍为只读。

### 直接改 TypeScript

- 在「源代码」中筛选、新建或移动 `src/` 下的 TypeScript 模块。旧单文件工程会先转换到新副本。输入 `game.`、`wing.` 或 `wing.ui.` 查看成员，按 Tab 补全。F12 跳到定义，Shift+F12 查引用，F2 重命名符号。Ctrl/Cmd+I 看类型，Ctrl/Cmd+Shift+空格看参数。也可以用「导航」菜单。
- 停止输入后自动编译试玩。只有下一版启动成功才替换当前画面。可沿用 `wing.save` 试玩数据，重启会丢弃普通内存变量。「监视」显示场景、帧率和上报的状态。点行号可在独立语句前设置临时断点，局部变量和调用栈需打开浏览器开发者工具查看。
- 本地 TypeScript 7 服务按需启动，支持最多 1,200 个模块、总计 16 MiB，问题列表最多显示 160 项。点击诊断定位。类型提示不阻止试玩，语法或模块解析失败会保留上一版。单个模块上限 4 MiB，每份预览提交上限 12 MiB，服务最多同时保留 8 份预览、总计 32 MiB。
- Ctrl/Cmd+S 自动排版并一起保存修改。重命名后请检查相对导入。磁盘内容被其他窗口改动时先保留自己的草稿，核对后再重新读取。未保存的源码会暂存在当前浏览器本地，刷新后从同一地址打开原工程可选择恢复。超过七天的记录在再次打开该工程时清理。更换端口、清空浏览器存储或存储额度不足都可能导致无法恢复。

**AI 协助由你发起。**「AI 换设计」「AI 调姿势」「AI 改选区」默认只把选择和要求交给已配置的模型。「检查发送范围」可选配色、控件局部画面、相邻关键帧或代码诊断等参考内容。画面需要支持图片的模型通道。先比较修改或试放姿势，再决定是否应用到草稿和保存。「AI 对话」会把选择说明带到专业模式，由你确认发送。

在 Wing 目录依次运行 `npm run build` 和 `npm run verify:retro`，可复测模板副本、跨文件修改、失败回退和草稿恢复。测试使用临时工作目录和模拟的 AI 回复，可用 `WING_TEST_BROWSER_EXE` 指定 Chromium 浏览器。

---

## 从一句话到第一段可玩场景

描述游戏后点「先做可玩版」，从核心玩法开始。想分步选择就点「更多方式」。工作室制作期间可以打开草稿。舞台会区分正在打开、已加载和已收到操作，游戏有没有正确响应仍要看实际表现。制作完成时可以先玩完手上这一局再切到新版。草稿存档只临时保留。

- 本次明确需求优先于过去的美术偏好。自动模式下，如果所选 Codex 模型声明支持 Ultra，创作环节可请求这个档位。AI 模型中心为各阶段手动指定的选项优先。无法确认实际执行档位时，制作报告会标明。工作室按任务读取美术和实现细则。
- 在支持的场景中点「复看 5s」立即重放。要保存瞬间，按 **Alt+Space** 后点「封存进灵感盒」。《冰下还声》的对决与《霞渡放鸢》的赛道支持从规则检查点按固定时间步重放操作。复看前先回到录制时的场景。结果核对终点的规则状态，特效、声音和像素可能不同。每个项目在本机最多保留四段操作。「清除回放」会保留文字和截图。
- 双屏对照兼容版本时，Wing 用保存的指纹核对当前资源字节、布局、数值表和槽位。输入已变化或无法核对时，新快照会拒绝对照。缺少指纹的旧快照使用当前资源，仅供画面参考。历史舞台分开存储，限制联网和支付请求。请只打开可信项目，这些隔离措施无法防御恶意代码。
- 对工作室声明在槽位中的非交错 RGB/RGBA8 PNG，如果图像数据前带有一个 [C2PA 清单](https://spec.c2pa.org/specifications/specifications/2.3/specs/_attachments/C2PA_Specification.pdf)块（`caBX`），Wing 可单独生成运行图。原图保留来源凭证，运行图不继承凭证。即使选用较早版本的引擎，在预览、导出 HTML 或源码 ZIP 时，`game.image` 和 `game.browser.loadTexture` 也能直接引用 `assets/` 下的这类 PNG。单文件导出时请写完整的路径字面量，例如 `'assets/art/sky.png'`。动态选图可声明槽位。为直引纹理生成显示副本前，Wing 会核对每个块的 CRC，按原文件计算 8 MiB 和 1,024 个块的上限。普通预览请求和源码 ZIP 都保留原文件字节。
- 复查 3D 模型要以实拍为准。已加载的模型可能在镜头外，画幅内的锚点也可能被挡住。曝光提示和成对截图可以辅助定位问题，美术取舍由创作者决定。
- 在同一类型的两个不同游戏里，经对照试玩明确保留相同改动后，可以在「玩法基因 → 提炼」里勾选新建同类游戏时建议的检查。只把固定检查文字提供给 Agent。明确否决会撤下该项，也可以随时取消勾选。

### 两次创作的对照

在仓库中用[工作室基准脚本](scripts/studio-benchmark.mjs)分别生成两次，使用**两个全新的独立输出目录**。脚本会替换输出目录内的工作室主目录。保持题目、选项和 `--studio-agents settings.json` 相同。配置文件以 Agent 名为键，下面分 `plan`、`build`、`fix` 和 `review` 四个阶段，每阶段填写 `model` 和 `effort`。请勿写入凭据。两次生成时都用 `--autoplay 12` 把最终自动试玩的预算设为 12 秒（默认 20 秒），结算和检查可额外耗时。对照时在仓库根目录运行

```sh
node Wing/scripts/compare-studio.mjs --a run1 --b run2 --briefs-a briefs.json --briefs-b briefs.json --autoplay-a 12 --autoplay-b 12 --out comparison
```

确认题目和画面可以分享后，只给评审者 `review.html`。收齐评分前单独保管 `private-key.json`，其中记录模型回执和申报预算能否核验。设置相同也可能消耗不同的算力，同一试玩步骤的截图也可能有时间差。操作和手感需要实际玩两版再判断。

## 剧场能力

### 1. 🏠 项目主页（Project Hub）与母版只读隔离（P0-1）
- **官方模板库只读保护（Copy-on-Write）**：内置 12 款官方 2D/3D/竖屏标杆项目母版受到硬隔离保护。任何编辑动作或点击「🚀 克隆为我的项目」都会自动 Fork 独立副本到你的个人工作区，绝不污染母版。
- **任意磁盘工作区与本地目录挂载**：支持在「🏠 项目主页」通过原生系统文件夹选择框指定个人默认工作区（如 `D:\MyGames`），或直接挂载打开电脑任意位置的已有游戏工程，每次迭代自动生成本地 `.wing/backups/` ZIP 快照备份。

- **构建一目了然**：在工作室里搭建一整款游戏要几个小时。工作台显示当前阶段和第几步、计划里的全部步骤、按已完成步骤的速度估计剩下的时间，以及正在工作的 Agent 和它的模型、思考强度；刷新页面后构建仍在，也可以停止，游戏保持开始前的样子。
- **游戏体检**：「体检」分页逐项显示上线准备、手机上的最近一次试玩、评审问题和复核结果、规则测试、商店还缺什么以及玩家数据；缺少的项目可以用一个请求交给 AI。项目主页的每张卡片都写明游戏做到了哪一步。
- **回收站**：删除前会先确认，删除的项目连同快照保留 30 天，可以在项目主页恢复。

### 制作和检查 3D 模型

先在导播台描述一段可玩的场景，写明主体、运动时的轮廓、镜头距离、材质和玩家第一眼应该看到什么。让 Agent 先在实际游戏距离检查效果，再看两侧和背面。Wing 的第 4 版建模工具可以用 `m.loft` 和 `.smooth()` 在代码里制作曲面模型，外部建模服务可选。未改动的旧版工具可自动升级。项目中定制过的副本会保留，Agent 另收到新版供对照。

单独制作静态资产时，打开**美术与音效**，找到三维槽位，选择 **Agent 建模 → 生成预览**。Wing 向选中的 Codex、Claude Code 或已配置的主模型发送槽位名称、描述和建模指令。本机命令行沿用工作室的「搭建」设置。在 AI 模型中心指定的阶段强度会覆盖 Codex 全局设置。可以分别选择各阶段的模型和强度，也可以让修改与评审沿用搭建配置。独立建模时 Codex 不读取个人配置，留空使用命令行默认值。高强度可能耗时更长、消耗更多额度。静态预览显示 Wing 请求的参数，临时会话与交互式桌面会话可能不同。模型返回结构化数据，Wing 校验部件、编译 GLB，再用 WebGL2 显示实际网格。拖动旋转，或切换正面、侧面、背面和俯视，核对轮廓、关节、高光和配色。

只改细节时，在「精修要求」里写「只把灯罩玻璃改成琥珀色」，点**局部精修**。Wing 会把当前草稿的部件参数和修改要求交给所选模型。每轮最多修改 16 个已有部件。使用本机 Codex 时，点**按四视图精修**会额外发送一张包含四个角度的草稿图。留空时自动检查轮廓、接缝和材质。只发文字请用**局部精修**。点**回到上一稿**可恢复仍然有效的上一份预览。需要改变整体结构时用**重新生成**。

**应用此模型**使用刚才预览的同一份文件。在模板上首次应用会创建个人副本。等待期间槽位有改动，旧草稿就会失效。同一会话内，槽位未再改动且撤销记录仍保留时，可以在 20 分钟内点**撤销本次建模**恢复上一个版本。静态 GLB 不继承原来的骨骼和动画片段。需要关节动作时，可在导播台继续精修代码模型，或选支持绑定骨骼的服务。已保存服务名称和任务编号的云端任务可点**继续取回**，用原编号取回静态模型，不再下单或启动骨骼绑定。

制作近景时先塑造大体块，用倒角承接高光，区分各材质的粗糙度，把细节集中在视觉焦点。让主光从侧面照入，天空柔和补光，轮廓光适量。关闭额外灯光和阴影后也要能辨认主体。预览有独立的灯光，游戏场景需要单独布光。

3D 最终试玩能在常规游戏画面和手机画面之外，单独截取一张高画质画面来检查构图。目标设备的性能仍需单独测试。构建完成后才到达的云端模型，美术面板会标出截图前后已加载的目标槽位。实际是否入镜以画面为准，缺图时保留未核验状态。

### 修改游戏实际使用的数值

进入**手感与配表 → 数值配表**，按角色名、行标识或字段搜索。展开**多行对照**，选中一个数值列，对照原值与草稿。例如，取消勾选首领，把其他敌人的生命调低 10%，再核对范围和均值。调幅以草稿为准，多次操作会叠加。无效值会阻止保存。可逐项撤回，也可放弃草稿。

**可选用 Agent 建议。** 写下一个目标，例如“只降低前两场战斗的敌人生命，首领不变”。当前选择的 Codex、Claude Code 或已配置的模型会收到需求、表名和至多 100 个所选数字格的标识、名称、数值与限制。先看建议，勾选要采纳的项目，再核对草稿。调用沿用现有模型配置，可能产生模型费用。完全手动编辑也可用。

点击**保存并重启预览**后写入 `tables.json`，当前对局会重新开始，已连接的同项目预览页也会重启。从内置模板首次保存会创建个人副本，需要另行分享该副本。草稿在 Wing 打开期间按项目保存在内存中，导出读取已保存的值。如果其他人或程序改了文件，请先记下要保留的修改，再放弃草稿并重载。工作室智能体只改代码时，会保留较新的配表。

游戏可以在初始化时用 `wing.table('enemies', [])` 读取下表，也支持直接用行数组。可选的 `columns` 为行的顶层字段说明单位、对玩法的影响和规则实际要求的限制。预录配乐的录制速度等说明性字段可标为 `readOnly: true`。编辑器会保护行标识和只读列。给攻击列加上 `"onlyWhen": { "kind": "attack" }` 后，手填、批量调幅和建议都会排除其他类型。条件值也可以是数组，匹配其中任意一项即可。大编号请用字符串。跨表同名链接只能说明标识相符，改动关联前还要核对玩法代码。

```json
{
  "enemies": {
    "label": "敌人",
    "columns": {
      "hp": {
        "label": "开局生命",
        "unit": "点",
        "description": "决定开局时可承受的伤害",
        "min": 1,
        "step": 1
      }
    },
    "rows": [
      { "id": "scout", "zh": "斥候", "hp": 50 },
      { "id": "guard", "zh": "守卫", "hp": 100 }
    ]
  }
}
```

新表需要游戏读取才会生效。用上面的敌人表，用行里的 `hp` 初始化生命，把 50 改成 45，重开后检查斥候生命为 45、守卫仍为 100，再在导出版本里复验。可以请编程智能体把这条检查加入工程的规则测试。修改录音说明不会改变音频文件。

### 2. 📦 多文件模块化 TypeScript 与局部手术级补丁（P0-2）
- **标准四目录工程架构**：新克隆或升级的项目自动按职责拆分为 `src/scenes/stage.scene.ts`、`src/entities/actors.ts`、`src/ui/hud.ts`、`src/systems/gameplay.ts` 及 `src/main.ts`，并附带完整的 `tsconfig.json` 与 `types/egret7-wing.d.ts` 类型声明（Cursor / VS Code 打开即享完整类型提示）。
- **2ms 实时热转译 + 手术级 Diff Patch**：后端内置 TypeScript 实时 ES Module 转译与语法门禁，AI 对话迭代仅检索并局部修补目标模块，不破坏无关系统与已锁定的 `📌` 手感参数。

### 3. 🎨 本地资产拖拽直入 · Spine 4.x 骨骼 · 真机 PNG 图集预编译（P0-3）
- **文件拖拽即刻上台**：直接将电脑里的 `.png` / `.webp` / `.jpg` / `.mp3` / `.wav` 以及 **Spine 4.x（`.json` + `.atlas` + `.png`）** 拖入舞台或副导演台的资产坞，立即零重启热挂载进 60FPS 舞台。
- **MotionForge 与白鹭龙骨**让编辑器和游戏共用一套美术和动作流程。新建 2D 骨架采用 `egret.bones/1`、内置求值器和 `Mesh2D`。只用这类骨架的游戏不带 Spine Core。使用 Spine 4.3 的项目保留可选的 Spine Core 4.3.13 路径及相应许可条件。详见[制作流程和限制](../knowledge-base/Cns/docs/motionforge.md#egret-wing)。
- **纹理导出。** 微信小游戏导出时将引用的 SVG 精灵转成 PNG，生成文件与游戏源码分开保存。

### 4. 🖼️ 轻量级 2D 游戏 UI 拼装与微信胶囊安全区（P1-4）
- **暂停态渐进式 UI 拼装栏**：点击「⏸ 暂停并拖拽改画面 → 🖼️ 拼游戏 UI」，可直接往舞台放入 **顶部金币资源胶囊**、**九宫格护盾血条**、**九宫格红点按钮**（支持点击消红点）与 **2×3 福利/背包弹窗**。
- **刘海灵动岛与微信右上角胶囊（`87×32`）安全区**：舞台内置安全区参考框与右上角 `••• | ⊙` 胶囊禁区指示，支持 `top-left-safe`、`top-right-capsule-safe`、`bottom-right-safe`、`center` 等 7 种安全区锚点及试玩交互绑定，自动持久化至 `layout.json`。

### 5. 调试微信小游戏

打开 **发布与测试 → 微信小游戏**。请选用自己保存的工程或可信模板，预检会运行游戏代码。

1. **看布局。** 点「试玩与安全区」，在手机或平板尺寸下操作网页版游戏。可以旋转、开关胶囊参考线、暂停或重新载入。切换尺寸会重新载入，预览页的存储与主舞台隔离。屏幕和安全区尺寸用于布局参考，局域网二维码打开的也是网页版。
2. **查导出包。** 点「本地预检」，无需 AppID 或微信开发者工具。Wing 按工程选定的引擎打包，在模拟的 `wx` 环境中执行 `game.js`，报告启动、资源加载、触控和绘制情况。展开结果可找出最大文件。主包和分包按未压缩的文件字节统计，ZIP 大小单列。模拟通过仍需验证 GPU 画面、上传体积和真机兼容性。
3. **上微信调试。** 点「生成 / 刷新目录」或「用微信开发者工具打开」，两者都会先预检。可将目录手动导入[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)，或开启其服务端口供 CLI 调用。工具未检出或调用超时时可复制目录手动导入。要在微信里扫码，请在发布面板保存有权限的小游戏 AppID，刷新目录，再到开发者工具中编译并点「预览」。Wing 不会自动上传或发布。
4. **继续改。** 回 Wing 修改源码，刷新同一目录即可。个人设置放在 `project.private.config.json`，公共配置 `project.config.json` 会重新生成。遇到没有生成标记的旧目录或本地改过的生成文件，请先移走备份。预检失败会保留上次可用的目录。

Wing 运行时，可以在 `Wing/` 目录执行以下命令，读取同一套本地服务的 JSON 结果。第一条列出工程 ID，后续命令可替换为你的工程。自定义端口时，追加 `--port=4777` 并换成实际端口号。

```sh
node bin/wing-wechat.mjs --list
node bin/wing-wechat.mjs five-lanterns
node bin/wing-wechat.mjs five-lanterns --build
node bin/wing-wechat.mjs five-lanterns --open
```

默认只预检。`--build` 刷新目录，`--open` 还会请求打开开发者工具。预检失败或无法确认打开时，命令返回非零退出码。打开成功仅代表 CLI 接受请求，发布前仍需核对开发者工具和手机上的实际运行结果。

**从网页或原生游戏出发。** 在 Wing 选择包含玩法、资源和入口的可信源码工程。导出器需要源码，无法直接把 APK、iOS 二进制文件或原生 SDK 转成小游戏。Agent 可调用 `wing_prepare_wechat`，先传 `{"projectId":"five-lanterns"}`，查看检查结果，再加 `"build":true` 生成本地工程。按文件和行号处理网页控件、原生调用和网络依赖。动态生成的网址与文件名、账号权限、隐私声明和服务器域名仍需逐项核对。

- Wing 使用项目选定的引擎，在导出包中将引用的 SVG 和静态 WebP 转为 PNG，改写资源引用，合并内容相同的独立媒体文件。项目原稿保持不变。静态 WebP 转换需要本机 Chromium 浏览器。遇到动图需另选处理方式。
- 文件类型和风险提示依据微信的[代码包说明](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/code-package.html)与[分包说明](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/subPackage/useSubPackage.html)。Wing 仅在微信导出目录中将脚本转换为 ES2018 语法，保留引擎版本和许可声明。Wing 按原始字节在主包 4 MiB、每个独立分包 4 MiB、总量 30 MiB 处提示，实际编译结果和账号额度请在开发者工具核对。调试与分组流程也参考了 Cocos Creator 的[微信构建](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/publish-wechatgame.html)和[分包加载](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/subpackage.html)公开文档。
- 微信导出层按胶囊下方的可用区域等比显示，触点使用同一块区域。按宿主能力接入存档、前后台切换、触点取消、分享菜单与短振动。画面、声音、性能与生命周期仍需在手机上验收。没有激励广告单元时，备用逻辑会直接发奖，发行前请核对。

**安排首屏与后续关卡。** 先按默认设置导出，在加载计划面板或 CLI、MCP 返回的 `inspection.loading` 查看结果。Wing 读取代码里直接写明的场景注册与启动调用、levels 或 stages 表的首行及资源字段、布局图片，以及 `assets/levels/<id>/` 和 `assets/stages/<id>/` 两种目录。共享资源和无法归类的文件保留在启动组。静态分析无法推断所有动态拼接的路径，遇到这类场景可在项目根目录添加 `wechat.loading.json`，把示例里的槽位和路径替换成随包导出的资源。

```json
{
  "version": 1,
  "startup": ["cover"],
  "stages": { "arena": ["hero", "assets/arena.png"] },
  "cdnBaseUrl": "https://static.example.org/game/v1"
}
```

启动场景和布局优先。显式填写的槽位不存在时，导出会报错。规划器追踪序列帧、白鹭龙骨和 Spine 引用，把 glTF 及本地依赖放在一起。普通分包以未压缩的 10 MiB 为规划目标，单个文件和相互依赖的模型文件组保持完整。微信适配层等启动组就绪后启动游戏，图片、音频和 fetch 在首次读取时等待对应分包。最多同时下载两个分包，相同请求共享一次下载，失败后可重试。需要提前准备下一关时，可以在微信专用入口调用 `await GameGlobal.WingWeChat.preloadStage('arena')`，失败时留在当前场景并提供重试。网页和原生包无需接入新接口。

CDN 计划列出延后加载的独立媒体、字节数、SHA-256 对象键及可选地址。不填 `cdnBaseUrl` 就只生成本地清单。部署时使用不含凭据的公开 HTTPS 前缀，在微信配置下载域名，校验哈希并保留旧版清单以便回滚。资源仍随包交付，下载计划不会上传文件或把游戏切换到远端加载。分组思路可参考 [Cocos Creator 资源分包指南](https://docs.cocos.com/creator/3.8/manual/zh/asset/bundle.html)。

**复跑检查。** 在 Wing 目录运行 `node bin/wing-wechat.mjs five-lanterns`，再将项目名换成 `inkfeather-seven`。2026 年 12 月 11 日本地预检时，两款游戏在模拟触控前均只加载一个启动分包，另有四个延后分包。含主包的首载原始体积估算，《五行照夜》为 7.86 MiB，总计 16.81 MiB，《墨羽七斩》为 4.62 MiB，总计 11.77 MiB。若首次触控前已经加载计划外的分包，Wing 会在预检中提示相应关卡，把这些分包计入首载估算，并从 CDN 候选中排除对应文件。预检会另行检查其余分包，请先对比沙箱报告中的 `startupPackages` 和 `gameplayPackages`，再看最终加载清单。估算未计入微信压缩、缓存和网络耗时。手机验收还需分别扫码，进入首场玩法、切关、切后台恢复及断网重试。

预览文件即使以 .png 结尾，开发者工具也可能返回 JPEG。Wing 根据内容检查格式和尺寸，通过本地 Chrome 或 Edge 离线转换为 PNG。预览码请仅在授权范围内使用。

**选择交付方式。** `--doctor` 可检测[官方命令行工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/cli.html)和登录状态。请在 Wing 填写有权限的小游戏 AppID 或[测试号](https://developers.weixin.qq.com/minigame/dev/devtools/sandbox.html)，不要填写 AppSecret。游客占位符仅适合本地检查。只在可信电脑上开启服务端口。

```sh
node bin/wing-wechat.mjs --doctor
node bin/wing-wechat.mjs five-lanterns --preview
node bin/wing-wechat.mjs five-lanterns --upload --version=1.0.0 --desc="Playtest"
```

**申请预览码会把游戏发给微信**，可在工作台或命令行发起，请妥善保管预览码。首次运行上传命令仅返回本地计划。核对脱敏的目标、版本和说明后，在相同命令后追加 `--confirm=<approval>`，填入刚才返回的摘要，才会上传开发版。文件、AppID、版本或说明变化会使确认失效。请保留回执，超时时先查开发者工具和版本列表再决定是否重试。提审与正式发布仍需单独操作。

### 5.1 调试抖音小游戏

在 **发布与测试 → 抖音小游戏** 中打开可信的已保存工程。「网页模拟试玩」用独立测试存档检查手机布局。「导出预检」在本地用模拟的 `tt` 接口执行导出入口，检查首帧、触控、启动分包、最大文件和适配提示。通过启动预检后，点「生成 / 刷新目录」得到 `<id>-douyin-build`。需要换电脑时可下载 ZIP。自定义文件请放在生成目录之外。

启动 Wing 后，在 Wing 目录执行下列命令。端口有变时，用 `--port=4777` 指定实际端口。命令行会区分工程已生成与工具打开失败。Agent 可调用 `wing_prepare_douyin`，传入 `{"projectId":"five-lanterns"}`。需要生成目录时增加 `"build":true`。MCP 工具只在本地检查或构建。

```sh
node bin/wing-douyin.mjs --doctor
node bin/wing-douyin.mjs --list
node bin/wing-douyin.mjs five-lanterns
node bin/wing-douyin.mjs inkfeather-seven --build
node bin/wing-douyin.mjs five-lanterns --open
```

- **宿主和工程。** 抖音产物只使用 `tt`。先保留首个画布用于上屏，再加载引擎，按宿主能力接入触控、音频、存档、前后台切换、分享与激励视频。抖音 AppID 和广告位在发布面板单独填写。未配置广告位时沿用本地直接发奖逻辑。`testappid` 仅用于预览和调试，客户端不得存放密钥。
- **加载。** 沿用上文的首屏识别规则。需要指定资源归属时，在 `wing.project.json` 旁添加同格式的 `douyin.loading.json`。抖音构建不读取微信分包配置。启动时用 `tt.loadSubpackage` 加载首屏组，关卡资源首次使用时再加载。《墨羽七斩》的抖音专用入口可调用 `await GameGlobal.WingDouyin.preloadStage('arena')`，切场前处理失败和重试。每个分包目录在 `game.json.subPackages` 中声明，各有独立的 `game.js`。
- **包体与域名。** 按原始字节估算，主包 4 MiB、单个分包 20 MiB、总包 20 MiB。未分包时总包 20 MiB。实际编译体积和扩展额度以抖音开发者工具为准。可下载带哈希的 CDN 计划，资源仍保留在包内。下载白名单填写 HTTPS 域名，去掉端口和路径，另行核对请求域名。Wing 不会上传文件或改写加载地址。
- **真机检查。** 安装[抖音开发者工具](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/developer-instrument-update-and-download)。Windows 的 `--open` 会检查工具路径和签名，`OPEN_REQUESTED` 只表示已发出请求，无法确认导入结果。其他系统或无法验证签名时，选择「小游戏」导入生成目录。核对 AppID、账号与域名白名单，在工具内点「预览」，用有权限的手机扫码，检查首次操作、切关、切后台恢复和断网重试。官方编译、真机画面和发布审核均需单独验证。

2026-12-11 本地模拟中，12 款模板均完成启动。《五行照夜》和《墨羽七斩》在首次触控前各加载 1 个启动分包，随后预检器单独探测其余 4 个分包。含主包的预计首载分别为 7.86 和 4.62 MiB。估算未计入压缩、网络延迟和设备性能。

Windows 上的抖音开发者工具 4.5.7 已编译两个工程。官方模拟器中，《五行照夜》点「起行」进入炉桥棋盘，《墨羽七斩》点「入岛」进入 3D 实战。另用带日志的副本确认场景分别由 `title` 切换至 `battle` 和 `arena`。复跑时检查两款游戏的封面图、竖屏暂停按钮与胶囊的间距，以及横屏画面和操作区是否居中。

使用[测试号](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/mini-app-developer-instrument)时，在导入的小游戏窗口中点「预览」。Windows 4.5.7 实测，`douyinide -c Codex preview --window-id <id> --mode qrcode --file-name <file.png>` 可以用 `testappid` 分别生成两款游戏的预览码。按路径预览时，同一测试号被拒绝。出码后仍需扫码核对手机上的实际画面和操作。

测试者已在手机上通过正式 AppID 的预览码分别打开两款游戏。这一步只确认扫码启动，触控、后台恢复和帧时仍需在目标设备上单独核对。

使用已注册的小游戏 AppID 时，确认开发者工具和开放平台控制台显示的是同一开发者账号。若预览返回 `permission deny`，先比对工具里的应用列表和控制台身份，再决定是否需要调整权限。手机号登录与抖音扫码可能对应不同的账号。绑定手机前请核对[官方调试说明](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/dev-tools/game-debug/real-machine-adjust)。预览码、链接和账号信息均不入库。

独立实现时参考了[抖音开发指南](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game)、[分包加载](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/framework/subpackages/basic)、[网络规则](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/basic-function/network)、[Cocos Creator 的资源分组](https://docs.cocos.com/creator/3.7/manual/zh/editor/publish/publish-bytedance-mini-game.html)和 [LayaAir 的启动顺序](https://layaair.com/3.3/doc/released/miniGame/byteDance/readme.html)。

### 6. 🖥️ 免环境独立桌面客户端、崩溃守护与 OTA 热更新（P2）
- **Windows 安装包。** `npm run build:desktop` 使用 Rust 1.100.0 编译移动构建助手。x64 安装包内置该助手和 Node.js，可运行 Wing 并打包 H5。RSDK 原生构建还需安装 Rust 及目标平台的标准库。仓库也提供 Tauri 和 Electron 桌面构建配置。
- **系统托盘 + 全局快捷键 + `<0.6s` 崩溃自动守护**：支持 `Alt+Space` 灵感胶囊快捕、`Alt+P` 暂停直编、`Ctrl+S` 热保存模块、`Alt+Shift+W` 桌面端全局唤醒；内置 Watchdog 在后台子进程异常退出后自动拉起恢复。
- **桌面更新。** 从 1.0.3 升级时，请先按下文使用安装包或 npm 安装 1.0.7。从 1.0.4 起，Wing 通过受信任的 npm 源获取完整的 `@egret/wing` 包并校验 SHA-512，也支持带有受信任 Ed25519 签名清单的增量 ZIP。更新会写入独立目录，重启后生效，可回滚到上一版。已有个人工程保留在原工作区。桌面热更新会保留原有的移动端命令行工具和 Windows 构建助手。要使用 1.0.7 的移动端命令，请通过 npm 或 Windows 完整安装包安装 1.0.7。若更新要求更换 Node.js 主版本，请使用完整安装包。

### 7. 🧠 实时因果舞台 · 四层活体记忆 · 13 大 BYOK 模型与本地 CLI
- **因果舞台**支持暂停点选对象局部精修、时间线快照、手感滑块同步和双版对照。
- **四层记忆与主动副导演**包括灵感胶囊、手感锁、作品设定集 `bible.md`、跨项目偏好和自动试玩体检。
- **本地 CLI 自动识别安装 + MCP 无感桥接**：自动扫描与一键安装 `Claude Code` / `Codex` / `Gemini CLI` / `WorkBuddy` 等本地 CLI，内置 Streamable HTTP (`/mcp`) 与 Stdio (`egret-wing-mcp`) MCP 服务端。

---

## 快速启动

Wing 1.0.7 为 12 款离线模板内置白鹭引擎 7.2.6 和配套类型声明。已指定引擎版本的项目继续使用所选版本。使用内置引擎导出原生移动应用时，请下载目标平台的 [RSDK 1.0.9 工具包](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.0.9)，将 `EGRET_RSDK_ROOT` 设为解压后的根目录绝对路径。

从源码仓库启动 `egret-wing-mcp` 时，可设置 `EGS_BIN` 和 `EGS_WORKSPACE` 启用九个 [EGS 联调工具](../GameServer/docs/agent-workflow.zh-CN.md)。前者指向单独构建的 EGS 可执行文件，后者指向已创建的私有工作目录，两者都使用真实绝对路径。此功能只在已配置的 stdio 会话中启用。Wing 安装包不包含 EGS。

使用 Node.js 26.7.0，可在本地目录运行 `npm install --ignore-scripts @egret/wing@1.0.7` 从 npm 安装。使用 GitHub Packages 的用户，在已配置 `@cnedwin:registry=https://npm.pkg.github.com` 并具有包读取权限的环境中运行 `npm install --ignore-scripts @cnedwin/egret-wing@1.0.7`。任选其一安装后，运行 `npx --no-install egret-wing` 启动。

Windows x64 用户可从发行页下载 `EgretWing-Setup-1.0.7-x64.exe` 和 `SHA256SUMS.txt`。macOS 用户可下载该标签对应的源码，按下文启动。[Wing 1.0.7 下载](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.0.7) · [上一版](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.0.6)

在引擎仓库中进入 Wing 目录。编辑服务和 MCP 在本机运行，游戏试玩使用独立来源。打开手机二维码面板，可在同一局域网分享所选游戏的只读试玩。剧场构建、单文件 HTML、游戏源码 ZIP 和小游戏 ZIP 都携带引擎发行许可及声明。

剧场会记住本机和手机的试玩地址。重启后，使用同一浏览器配置和原地址即可继续该项目的存档。若地址被占用，请释放端口后重新打开；手机还需要保持原网络地址。通过 MCP 编辑内置模板时，后续操作应使用返回的个人副本项目 ID。MCP 按 `egret` 命令的方式提供引擎指南，Windows 安装包自带指南，同样可用：`wing_search_egret_guide` 返回最能回答问题的卡片，`wing_explain_error` 用中英文解释引擎错误码并附上相关卡片，`wing_check_project` 检查游戏文件中智能体最常犯的错误。从引擎仓库运行时，MCP 还提供 `wing_describe_commands`、`wing_build_engine`、`wing_export_project` 和 `wing_doctor`。导出前可用 `projectId` 和可选的 `target` 调用 `wing_describe_commands`。缺少可移植 RSDK 工程清单 `project.json` 的 Wing 工程无法直接导出到原生目标。这些工具调用引擎 `egret` 命令的同一组函数，返回该命令在 `--json` 下输出的结果对象；除非用 `detail` 要求，结果不含委托对象的报告（[引擎命令行](../knowledge-base/Cns/docs/engine-command-line.md#wing-的-mcp-工具)）。用 Windows 安装包安装的 Wing 没有引擎仓库，这四个工具返回 `EGRET_CLI_CHECKOUT_REQUIRED`。如果仓库中的命令组件加载失败，四个工具返回 `EGRET_CLI_UNAVAILABLE`，独立的工作区工具仍可使用。每个工具的说明都先写英文，再写中文。

首次离线打开手机试玩时，将电脑和手机连到同一局域网，在二维码面板重试即可。在电脑和手机上试玩项目副本时，拖入舞台的图片都从副本自己的素材目录读取。

```bash
# 1. 安装依赖（首次）
cd Wing
npm ci --ignore-scripts

# 2. 一键构建并启动剧场（自动打开 http://127.0.0.1:4777）
npm start
# Windows 亦可直接双击: Start-Egret-Wing.cmd
# macOS   亦可直接双击: Start-Egret-Wing.command

# 3. 运行类型检查、生产构建与端到端测试
npm run typecheck
npm run build
npm test

# 4. 打包免 Node 环境 Windows 独立单文件安装程序 (.exe)
npm run build:desktop
# 输出产物: release/EgretWing-Setup-1.0.7-x64.exe 与 release/EgretWing-win-x64/EgretWing.exe
```

Wing 使用与引擎相同的工具链：Node.js 26.7.0，类型检查用 TypeScript 7.0.2。TypeScript 7 不再提供逐个文件的转译接口，所以服务端用 sucrase 3.35.1 去掉游戏模块里的类型，保留原有的注释和排版；再用与引擎相同版本的 acorn 8.19.0 读取剩下的 JavaScript，检查语法并识别 import。`npm run build:desktop` 只接受这个版本的 Node，因为安装包会把执行构建的 Node 作为运行时一起打包。

TypeScript 7.0.2 同时也是运行时依赖：AI 写出的每个游戏和每次修改，服务端都会按引擎自己的类型声明检查一遍。桌面安装包因此带上了 TypeScript 及其 Windows x64 原生编译器，约 31 MB。

esbuild 0.25.12 和 robust-predicates 3.0.3 也是运行时依赖。每个游戏使用自己的引擎版本，在项目切换框旁的引擎菜单里从最新的五个发布版和 Wing 自带的引擎中选择。Wing 从 npm 下载发布版的软件包，连不上 npm 时从 GitHub 发布页下载，逐个按记录校验，再用 esbuild 打包成它提供的文件；esbuild 固定为打包 Wing 自带引擎文件时用的版本。robust-predicates 是引擎导入的唯一第三方包，Wing 把自己的副本打包进发布版。7.0.7 之前的发布版不能选择：Wing 运行时用到 7.0.6 之后才加入引擎的功能。Wing 以 `--ignore-scripts` 安装依赖，esbuild 各平台的程序是各自独立的可选包；桌面安装包带上 esbuild 及其 Windows x64 程序，约 11 MB。见[游戏的引擎版本](./docs/ARCHITECTURE.zh-CN.md#游戏的引擎版本)。

`npm test` 中的浏览器测试只在 `WING_TEST_BROWSER_EXE` 指向 Chrome、Edge 等 Chromium 内核浏览器时运行，未设置时会跳过。凡是改动 `Wing/` 的提交，[Egret Wing 工作流](../.github/workflows/wing.yml) 都会在 Ubuntu（Chrome）和 Windows（Edge）上运行类型检查、构建和全部测试，包括浏览器测试。

TypeScript 项目从 `@egret/wing/runtime` 导入 Wing 运行时，从 `@egret/2d`、`@egret/3d` 导入引擎类型，类型检查依据的是引擎自己的声明。每个接口错误都带有稳定的 `code`。详见 [TypeScript 项目](./docs/ARCHITECTURE.zh-CN.md#4-typescript-项目) 和 [错误码](./docs/ARCHITECTURE.zh-CN.md#5-错误码)。

更多工程架构细节、接口说明与跨端打包指引请参阅 [中文架构说明](./docs/ARCHITECTURE.zh-CN.md)。
