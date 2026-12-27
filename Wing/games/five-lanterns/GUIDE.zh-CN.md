# 五行照夜 · Egret Wing 模板

## 引灯与出牌预判

封面左上角的小金鹭是白鹭引擎 7 的落款。上推火珠时，土珠沿弧线让位。金线连亮后松手即可起行，拖离这一列再松手可收回。也可以轻点火珠，看到提示变化后再点土珠。

选中能量不足的牌，若本回合还可换珠且棋盘上有合适的一步，沿提示换珠可补充所缺元素。

选中「灯花」时，对照火能和敌方生命的前后值。开局的 6 是牌面基础值，火克金结算为 7 点。预判按当前局面计算，不会替玩家出牌或抽取新珠。

将阿照灯下的火珠向上推，也可先点火珠、再点正上方的土珠，或按 ↑。开场四颗珠子就是第一回合棋盘的一部分。等连消的光流汇入能量槽，点「灯花」再点「出牌」。火能从 4 降至 1，守关人从 24 点生命降至 17。已有存档时可直接继续。

封面、关卡背景、人物立绘、牌面及五行珠使用新的插画和珐琅质感。人物保留原关节与道具。消除时同色相邻珠子依次亮起，碎光沿弧线汇入能量槽，落珠回弹。开启减少动态后，省去飞散和拖尾，交换、扣费与奖励沿用同一套结算。

六段配乐改编自 [1884 年刊本《王大娘》](https://upload.wikimedia.org/wikipedia/commons/7/70/Chinese_music_%28IA_cu31924067290001%29.pdf#page=52)，见 J. A. van Aalst《Chinese Music》印刷页 38。22 种音效按优先级混音，连消与能量入槽分开触发。使用公版乐谱，未采样商业录音。

2026-12-10 在 Windows Edge 158 无头浏览器检查独立文件，并在 Galaxy Z Fold7、Android 17、Chrome 158 上自动触控。上推、出牌后刷新并继续，火能 1、对手生命 17 均保留。两轮分别记录 394、397 个间隔，最大值分别为 99.4、99.5 ms，第二轮最长间隔对应标题转战斗。前台帧回调每轮约 6.8 秒，P95 为 16.7 ms。该短测不覆盖 GPU 执行时间、全流程或真人听感。

## 玩法

《五行照夜》（Lanterns of the Five）是一款竖屏卡牌对战，双方共用一块三消珠盘。守灯人阿照要在天亮前点亮渡口沿线的三盏引航灯。每到一关，她与守关人轮流在同一块 8×8 珠盘上行动：交换相邻两珠凑成三连，消掉什么颜色就攒什么能量；能量按牌的本色付费出牌；每方每消六珠还会落下一张临牌。守关人会提前亮出下一手要打的牌，所以每次换珠也是在决定给对手留下哪些颜色。按文件清点：3 关、3 名守关人（连同阿照共 4 个角色）、5 种元素共 15 张牌、10 张起始牌组、2 组双牌羁绊、关间 2 次择牌，以及 `plan.json` 中的 11 个系统。舞台按 450×800 竖屏设计，铺满任何形状的屏幕，支持鼠标、触屏、键盘和手柄。

## 高光时刻

`wing.project.json` 的 `wow` 字段和 `design.md` 写明了两个时刻。

- **五行相生演出。** 一张牌紧接在生它的元素之后打出时（木 → 火 → 土 → 金 → 水 → 木），屏幕上从上一张牌的元素开始，五道光环依次亮起，环心的印章上是两颗珠和「相生」二字。镜头在 1.04 秒内推向对峙双方再回位，手牌和棋盘始终不动；五声铃响起，被加成的伤害数字放大并转为暖色。不造成伤害的牌同样能起环（灯花之后打垒石），但只有直接伤害才乘 1.5。
- **末关一击。** 最后一关的守关人（无月渡的听潮客）被最后一击击倒时，顶栏的灯一齐点亮，一段取自该关 `victoryBackdrop` 版画（`bg-arrival`）的河面渐渐浮现，三盏渡灯的光在水上摇曳，下方的提示和按钮随之暗去；守关人倒下时，两个人物都以约一半的速度动作。1.24 秒后进入结局画面。

| 环节 | 位置 |
| --- | --- |
| 触发 | `src/rules.ts` 的 `castCard` 返回 `generationFrom`；`src/techniques.ts` 的 `quote` 置 `generating`，决定是否乘 1.5 |
| 光环或暖光 | `src/light-cue.ts` 的 `generationCue`：常规为 1.04 秒的光环，减少动态效果时为 `glowSeconds`（0.32 秒）的暖光 |
| 末关演出或暖光 | `src/light-cue.ts` 的 `lastGateCue`：只有某一击把末关守关人打到 0 点生命、整局获胜时（`isFinalStage`）才给出 `ferry-lamps`，减少动态效果时为 `ferry-glow` |
| 编排 | `src/scenes/battle.ts` 的 `showLink`，以及 `effect` 中的 `finale` 分支 |
| 光环、印章、镜头、河面 | `src/scenes/five-lights.ts` 的 `FiveLights.generation`、`lastGate`、`step`；`createCamera2D` 只推动对峙层 |
| 渡灯光晕 | `src/scenes/bridge-light.ts` 的 `arrivalLights` |
| 慢动作倒地 | 演出期间 `Arena.update` 以 0.53 倍速推进人物 |
| 铃声 | `src/sound.ts` 中的 `generation` 音色配方 |
| 上报信号 | `FiveLights.cue`，经 `wing.state` 以 `lightCue` 上报 |

**减少动态效果。** `game.reducedMotion` 默认跟随系统的减少动态效果偏好，Wing 设置里的「减少晃动和闪光」也会将它打开。此时两段演出都改为 0.32 秒的柔和暖光，透明度升到 0.14 再退去（`glowOpacity`）：没有光环、推镜、河面和慢动作，这几击也不再显示羁绊印记、放大数字或迸出粒子；`lightCue` 报告 `generation-glow` 或 `ferry-glow`，而不是 `generation-rings` 或 `ferry-lamps`。演出途中打开该设置，会立即切换为暖光。

## 试玩与克隆

初次起行，灯下四颗珠子取自第一关的棋盘。点「起行」或按回车、空格进场，两次换珠机会都在。直接上推火珠进场，第一手已走完，还能再换一次。

| 操作 | 鼠标或触屏 | 键盘 | 手柄 |
| --- | --- | --- | --- |
| 换珠 | 把珠子朝相邻格拖动 23 单位，或依次点两颗相邻珠 | 方向键移动焦点，回车选中 | 方向键、A |
| 查看手牌 | 点一下，棋盘下方显示费用、效果、缺色和伤害 | 1–6 | RB、方向键 |
| 出牌 | 再点同一张，或点「出牌」 | 回车 | A |
| 水牌选珠 | 点标出的珠子，或用「选择目标珠」确认焦点所在的珠；「取消」 | Backspace 或 X | B |
| 收手 | 「收手」 | 空格 | Y |
| 切换焦点（棋盘、手牌、按钮） | | Tab | RB |
| 暂停（标题除外） | 右上角按钮 | Esc | Start |

战斗中的主按钮也在带新手走：它会执行建议的换珠，选出一张付得起的牌，再把它打出（见「界面」）。第一关第一回合，屏幕底部有一行提示，按玩家所用的设备写出换珠的操作（回车、A 键或触屏说法），一直保留到第一次换珠；选中手牌时暂时让开。有存档时，标题的主按钮变为「继续」，「重新起行」会先确认才放弃当前行程；「设置」和「制作名单」位于主按钮下方。奖励页先点选一张牌，再按「带走此牌」，也可以用方向键或 Tab 加回车；点「本局牌组」或按 D（手柄 Y）翻看整副牌，方向键逐张移动，回车或 Esc 收起；结局页提供「再走一次」（或「继续」）和「返回标题」。

在 Egret Wing 的项目中心，这个模板的卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」。克隆会生成一个属于你自己的项目，模板本身保持原样。由于 `wing.project.json` 写明了 `"exampleOf": "cardbattle"`，从卡牌对战骨架新建游戏时，Wing 还会把本模板的 `src/`、`tests/`、`design.md`、`plan.json`、`tables.json`、`release.json` 和本导读交给智能体作为范例。

### 编辑阿照的挑灯动作

在复古模式打开项目副本，选择 `actor-keeper`。这套可编辑的白鹭龙骨通过 `keeper.atlas` 复用 `actor-joints.png` 里的八个部件。播放 `attack`，在 0.24 秒和 0.28 秒附近拖动时间轴，检查手臂和手腕。点火时灯笼应在脸的右方，灯穗稍后跟上。0.56 秒时收势。回到游戏，用开局火珠交换和「灯花」牌在实际尺寸下复看。`ignite` 和 `settled` 只标记演出时刻，费用和伤害仍由规则结算。

独立导出的角色包会包含共用图集整页，其中还有其他角色的部件。请一起保留图集和贴图。其他角色沿用下文介绍的关节版画。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：以 450×800 启动 `wingPlay`，调用 `loadData(wing)`，配置第 4 版存档及迁移，调用 `wing.ui.theme`，注册场景，在暂停菜单加入「保存并返回」，按关卡行选配乐和登场台词，整理标题底部按钮（`fitShell`），每帧上报 `wing.state` |
| `src/stage.ts` | `W`、`H`；存档槽 `journeySlot`；`savedJourney` |
| `src/data.ts` | `Card` 类型、`loadData`，载入后的 `cards`、`elementRules`、`bondRules`、`starter`、`tuning`，以及查询函数 `stageAt`、`stageCount`、`isFinalStage`、`foeAt`、`rewardAt`、`actorAt`、`actorAffinity`、`cardOf` |
| `src/bundled-defaults.ts` | `bundledTables` 与 `bundledParameters`：`tables.json` 和 `tuning.json` 参数的副本 |
| `src/state.ts` | `Fighter`、`GameState`、`fresh`、唯一的 `state`、`bondWindow`、带种子的 `random`（棋盘、牌堆、策略三条随机流）、`report` |
| `src/board.ts` | 纯规则棋盘：`adjacent`、`findMatches`、`inspectSwap`、`legalMoves`、`validBoard`、`shuffle`、`playableBoard`、`fall` |
| `src/techniques.ts` | 单张牌的定价与结算：`cardCost`、`quote`、`resolveHits`、`applyChill` |
| `src/rules.ts` | 对局与整趟旅程：`startRun`、`swap`、`canPlay`、`castCard`、`endTurn`、`plannedIntent`、`targetOptions`、`validTargets`、`claimReward`、`currentScene`、预估函数、`snapshot`、`restore`、`migrateSave` |
| `src/light-cue.ts` | `generationCue`、`lastGateCue`、`glowSeconds`、`glowOpacity`：两段演出何时出现、采用哪种形式，以及暖光的变化曲线 |
| `src/policy.ts` | 守关人、自动演示和平衡测试共用的决策：`chooseAction`、`chooseReward`、`forecastIntent` |
| `src/tutorial.ts` | `openingGuide`：第一关中只依据可见的珠子和手牌，给出下一步有用的换珠或出牌 |
| `src/autoplay.ts` | `autoplay`：替守关人行动；Wing 自行试玩时也替玩家行动（先走固定开局，之后战斗 8 倍速、领奖 3 倍速） |
| `src/sound.ts` | 音效配方、按优先级混音的 `cue`、配乐 `startScore`、台词 `speak` |
| `src/scenes/interface.ts` | 设计令牌 `lanternTheme`；`lettering`，英文名称用的衬线字体；`fitMenuViews`，按令牌重排 Wing 的菜单和重开确认框；`confirmingJourney` |
| `src/scenes/stand.ts` | `standOn`：当前屏幕比 450×800 多出多少、分给谁；`duelPlaces`：立绘、名牌、预告框的位置和大小 |
| `src/scenes/arrange.ts` | `followStand`：场景把自己的摆放交到这里，窗口一变就重摆 |
| `src/scenes/surround.ts` | 窗口比竖版宽时两侧的虚化背景和金边 |
| `src/scenes/depth.ts` | `behindWindows`、`softenBehind`、`sceneEffect`：打开窗口时场景虚化，场景自己的发光暂时让开 |
| `src/scenes/lantern-ui.ts` | `lanternUi` 皮肤界面；三选一的牌 `legacyRow`、牌组里的牌 `deckRow`、两种按钮；`bordered`：两层填充叠出来的带边圆角牌 |
| `src/scenes/deck-book.ts` | `deckBook`：本局牌组窗口，触摸和按键都能翻看 |
| `src/scenes/tinted-words.ts` | `tint`：给一句话里的数字、五行和效果词上色；`tintBriefly` 用在常变的那一行 |
| `src/scenes/lights.ts` | `rim` 描边宽度、`glowDisc` 和 `lightOf` 一团光、`glint` 没有亮心的光、`paintedLight` 会飞的光、`sayAmount` 跳出的数字 |
| `src/scenes/shelf.ts` | `Shelf`：撤下的字和光先藏起来，下次要用一样的就直接拿出来 |
| `src/scenes/pen.ts` | `fine`：让一次绘制的边缘平滑，用在终局页静止的印记上；`framed`：带边的圆角底板，三角形只要描边画法的四分之一 |
| `src/scenes/gauge.ts` | `Gauge`：圆角血条和将要失去的一段 |
| `src/scenes/battle.ts` | `Arena`：标题棋盘与战斗画面、状态栏、手牌、敌方预告、按钮、输入、按时序回放规则结果、存档与埋点 |
| `src/scenes/screens.ts` | 标题、奖励与结局：`registerScreens`、`rewardPage`、`endPage`；两页共用的画幅 `LanternPage` |
| `src/scenes/board-view.ts` | `Gallery`（从槽位取图，按元素取珠）、棋盘布局、`BoardView`（珠子动画、引导箭头、选珠圈） |
| `src/scenes/card-readout.ts` | 费用、缺色、倍率与羁绊提示的文字 |
| `src/scenes/five-lights.ts` | `FiveLights`：相生演出与末关演出 |
| `src/scenes/bridge-light.ts` | `arrivalLights`；`bridgeLight`，即奖励页与结局页的流动背景 |
| `src/scenes/actors.ts` | `makeActors`：槽位演员、骨架与姿态 |
| `src/scenes/portrait-ink.ts` | `bindPortrait`（共用骨架）、路径刻刀 `cut`、阿照和退火匠的木刻部件 |
| `src/scenes/gate-ink.ts` | 砌关婆和听潮客的木刻部件 |

`game.mjs` 只负责导入 `src/main.ts`。下文提到模块时只写文件名。

**场景流转。** `screens.ts` 注册 `title`、`reward`、`end`，`battle.ts` 注册 `battle`。标题页备好第一关的棋盘（`setupArena` 传入的 `title` 为 true），在开场画上展示其中四颗珠子（`night-watch.ts`），以 `front` 注册且不可暂停。`currentScene()` 依据状态判断玩家该在哪里：胜负已定为 `end`，有待选奖励为 `reward`，否则为 `battle`；战斗场景在动画和末关演出播完后切换过去。完整一局的路线是 标题 → 战斗 → 奖励 → 战斗 → 奖励 → 战斗 → 结局，`stages` 每行一场战斗，任一关落败直接进入结局。「再走一次」开新局，「返回标题」和「保存并返回」回到标题，「继续」读取存档后转到 `currentScene()`。

**状态。** 所有战局数据都在 `state` 这一个 `GameState` 里：棋盘、双方（生命、护盾、能量、各牌堆、临牌标记、待领队列、落印、状态值、上一元素、羁绊标志、行动额度）、回合、敌方意图、关卡、传承、战绩和三条随机流。`snapshot()` 就是存档；`restore()` 在采用存档前会完整校验。

**规则与画面分离。** `board.ts`、`data.ts`、`bundled-defaults.ts`、`state.ts`、`techniques.ts`、`rules.ts`、`light-cue.ts`、`policy.ts`、`tutorial.ts` 不引入任何引擎值，测试可以直接加载。规则调用立即结算并返回发生了什么：要么是由若干批消除组成的 `Exchange`（前后盘面、消除格、掉牌），要么是带有序效果列表的 `CastResult`。战斗场景把结果拆成定时片段回放，并保留一份手牌、能量和生命的待定副本，让屏幕上的数字随动画变化。预估（`previewCard`、`forecastIntent`）只在副本上计算，不消耗随机数。

**界面。** `interface.ts` 中的 `lanternTheme` 存放 `design.md`「界面」一节定下的令牌，`main.ts` 每次 setup 都把它传给 `wing.ui.theme`，Wing 自己的界面也随之换色。

| 令牌 | 取值 |
| --- | --- |
| `primary` / `onPrimary` | `0xfec557` / `0x481f11` |
| `secondary` / `onSecondary` | `0x134854` / `0xffefc7` |
| `danger` / `onDanger` | `0x993d2e` / `0xffefda` |
| `surface` / `onSurface` / `muted` | `0x061d29` / `0xffefc7` / `0xf1c780` |
| `font` | 大标题 34、标题 26、正文 19、注释 16 |
| `radius`、`height` | 15；主按钮 64，次按钮和文字按钮 56 |

舞台底色取 `palette.surface`，`board-view.ts` 的 `ink`、`paper`、`brass` 由调色板派生，场景文字不小于 `font.caption`。`fitMenuViews` 按这些令牌重排 Wing 的暂停、设置、制作名单界面和重开确认框，窗口高度随内容增减，收尾操作放在底部，做成加高的主按钮。每个画面只有一个主按钮（`wing.ui.button` 的 `primary`），最亮，并带呼吸光晕：

| 画面 | 主操作 | 次要操作 |
| --- | --- | --- |
| 标题 | 「起行」，有存档时为「继续」 | 「重新起行」（先经 `game.confirm` 确认）、「设置」「制作名单」；选了牌时还有「出牌」 |
| 战斗·玩家回合 | 指向下一步：「上推火珠」（`pushEmber`）、「沿箭头换珠」（`swapArrow`）、「选择换珠起点」（`pickSwap`），有牌付得起时为「选一张手牌」（`selectCard`），选中后为「出牌」（`play`）；没有可付的牌且换珠已用完时为「收手」 | 「收手」 |
| 水牌选珠 | 「选择目标珠」（`pickBead`） | 「取消」 |
| 奖励 | 「带走此牌」（`resultButton`） | 三张候选牌、「本局牌组」（`deck`） |
| 结局 | 「再走一次」或「继续」 | 「返回标题」 |
| Wing 的暂停、设置、制作名单 | 继续或关闭 | 其余各项 |
| 重开确认 | 留下（「取消」） | 放弃（「重新起行」，警示色） |

不可用的按钮以半透明显示；按下时发出一声低沉的点击，并以提示条（toast）说明 `why` 中的原因。`Arena.castReason` 为「出牌」给出原因：先看 `missing`（「还差 {n} {elem}」），按羁绊折扣后的实价计算，其次是 `castsUsed` 或 `noTarget`；结算进行中，标题和战斗棋盘上的所有按钮都带 `resolving`（「等这一手落稳」）。点一张付不起的牌，会以提示条给出同样的原因；出牌被拒时，原因也显示在棋盘下方。付不起的牌保留费用和牌名，插画变暗。选定一张牌之前，「带走此牌」带的原因是 `selectReward`。

## 系统

测试文件都在 `tests/` 下。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 五色换珠（`swapsLeft`） | `board.ts`；`swap`；`BoardView` | `stages.board`；`swapsPerTurn`、`energyCap` | `board.test.ts`、`intent.test.ts`、`content.test.ts` |
| 本色施牌（`energySpent`） | `canPlay`、`castCard`、`endTurn`；`cardCost` | `cards`、`starter`、`stages.openingHand`；`castsPerTurn` | `cards.test.ts` |
| 敌手预告（`foeIntent`） | `plannedIntent`；`chooseAction`、`forecastIntent`；`autoplay`；`Arena` 的预告面板 | `foes`（`deck`、`combo`、`priority`） | `intent.test.ts`、`journey.test.ts`、`bonds.test.ts` |
| 消珠落印（`dropPips`） | `rules.ts` 中的落印计数、`fillFromReserve`；`flyCard` | `elements.dropCard` | `drops.test.ts`、`techniques.test.ts`、`content.test.ts` |
| 五派术式（`playerGrowth`） | `resolveHits`、`applyChill`；`targetOptions`、`validTargets` | `cards` 的效果列 | `techniques.test.ts` |
| 五行照夜演出（`lightCue`） | `generationCue`、`lastGateCue`、`glowOpacity`；`FiveLights`、`arrivalLights`、`showLink` | `elements.generates`、`elements.color`；`stages.victoryBackdrop` | `five-lights.test.ts`；相生的触发条件另见 `elements.test.ts`、`tutorial.test.ts` |
| 五行生克（`lastPlayerElement`） | `quote`、`resolveHits`；`generationFrom` | `elements.generates`、`elements.overcomes`、`actors.elem` | `elements.test.ts` |
| 双牌羁绊（`bondWindow`） | `bondWindow`；`cardCost`、`quote`；`factors`、`bondHint` | `bonds`；`cards.tag` | `bonds.test.ts` |
| 三关渡灯（`gatesCleared`） | `startRun`、`claimReward`、`currentScene`；`stageAt`、`stageCount`、`isFinalStage`；`endPage` | `stages`、`foes`、`actors`；`playerHp` | `journey.test.ts`、`content.test.ts` |
| 择牌传承（`deckSize`） | `claimReward`；`chooseReward`；`rewardPage` | `rewards`、`stages.reward` | `legacy.test.ts` |
| 渡口战记（`finishedRuns`） | `snapshot`、`restore`、`migrateSave`；`journeySlot`；`wing.progress` | 存档 | `record.test.ts`；另有五个文件含存档用例 |

每个检查键都经 `wing.state` 逐帧上报（来自 `report()`，`lightCue` 由 `main.ts` 补上）；Wing 的试玩会检查它是否按 `plan.json` 的预期变化或增长。

## 内容即数据

`tables.json` 共 10 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 每行是 | 列 |
| --- | ---: | --- | --- |
| `elements` | 5 | 一种元素、它的珠子和临牌 | `id`、`index`、`zh`、`en`、`shapeZh`、`shapeEn`、`color`、`generates`、`overcomes`、`slot`、`markZh`、`markEn`、`dropCard` |
| `cards` | 15 | 一张牌 | `id`、`zh`、`en`、`elem`、`cost`、`value`、`kind`、`hits`、`pierce`、`block`、`counter`、`chill`、`growth`、`heal`、`targets`、`growthFirst`、`descZh`、`descEn`、`slot`、`tag` |
| `starter` | 5 | 起始牌组中一张牌的份数 | `id`、`card`、`count` |
| `actors` | 4 | 一个角色、其本命和槽位 | `id`、`zh`、`en`、`elem`、`slot` |
| `foes` | 3 | 一名守关人的数值 | `id`、`hp`、`deck`、`combo`、`priority` |
| `stages` | 3 | 一关，按出场顺序 | `id`、`zh`、`en`、`foe`、`backdrop`、`reward`、`heroX`、`heroY`、`foeX`、`foeY`、`board`、`music`、`entryVoice`、`entryLine`、`openingHand`、`victoryBackdrop` |
| `bonds` | 2 | 一组羁绊 | `id`、`zh`、`en`、`from`、`to`、`discount` 或 `firstHitBonus`、`slot`、`hintZh`、`hintEn`；`chain` 另有 `waitZh`、`waitEn` |
| `rewards` | 2 | 某关之后的三张传承 | `id`、`cards`、`heal` |
| `strings` | 83 | 一条界面文字 | `id`、`zh`、`en` |
| `credits` | 5 | 一行制作名单 | `id`、`role`、`name` |

元素编号为 0 火、1 土、2 金、3 水、4 木，用于 `elem`、`generates`、`overcomes` 和 `board` 的 64 格；`dropCard` 是该色第六颗珠落下的临牌。牌的 `tag`（`ember`、`shield`、`sword`、`tide`、`bud`）就是羁绊的 `from` 和 `to` 所指的牌印；`targets` 为 0、一颗珠或同一行相邻两颗珠；`growthFirst` 表示先成长再出手。羁绊的 `hintZh`、`hintEn` 可以带 `{discount}` 或 `{firstHitBonus}` 占位符。守关人的 `foes` 行与 `actors` 行共用同一个 `id`；手里凑齐 `combo` 两张时就预告这一对，否则预告 `priority` 中排在最前的两张。`stages` 中，`foe` 指向这个 id，`music` 指向 `theme-<music>` 槽位，`entryVoice` 与 `entryLine` 是登场语音槽和文字，`openingHand` 是先发的牌，`victoryBackdrop` 是末关演出和结局页用的版画。除最后一关外，每关都必须指向一行 `rewards`；最后一行的 `reward` 只在其后再加关卡时才会用到。`loadData` 读取前八张表；Wing 用 `strings` 提供 `wing.text`，用 `credits` 生成制作名单面板，名单写明出自 AI，并留出一行请创作者署上自己的名字。

| `tuning.json` 键 | 名称 | 值 | 范围 |
| --- | --- | ---: | --- |
| `playerHp` | 阿照生命 | 48 | 24–72 |
| `energyCap` | 单色能量上限 | 9 | 5–15 |
| `swapsPerTurn` | 每回合换珠次数 | 2 | 1–4 |
| `castsPerTurn` | 每回合出牌张数 | 2 | 1–4 |

**数据从哪里来。** `loadData(wing)` 经 `wing.table` 读取每张表、经 `wing.tune` 读取每个参数（向下取整，且不小于 1），所以在 Wing 中游戏用的就是 `tables.json` 和 `tuning.json` 里的内容。`src/bundled-defaults.ts` 让规则在没有 Wing 时也能载入（`data.ts` 被导入时会调用一次 `loadData()`），并按 `id` 给缺列的旧行补上新列。测试通过 `tests/project-data.ts`（`loadProjectData`）自行载入 `tables.json` 和 `tuning.json`，因此游戏和测试读的是同一份文件。`tests/content.test.ts` 的第一个测试断言内置副本与两份文件完全相同，所以改动其中任何一份，都要在同一次修改里抄进 `src/bundled-defaults.ts`，有出入时这个测试会指出来。

**双语。** `wing.text(id, params)` 按当前语言返回 `strings` 中该行的 `zh` 或 `en`，并填入 `{n}` 之类的占位符；找不到的 id 原样显示。内容的名称和描述放在各自的数据行上（`zh`/`en`、`descZh`/`descEn`、`markZh`/`markEn`、`shapeZh`/`shapeEn`、`hintZh`/`hintEn`），羁绊名称也是如此，由场景按 `wing.language` 选用。英文名称用 Georgia，数字和中文用玩家设备自带的字体（`interface.ts` 的 `lettering`），过长的行会缩放到合适宽度。`release.json` 中的商店文案同样有中英两份。

## 改造指南

**加一个暂停快捷键。** 参照 `src/main.ts` 的 `onEscape`，通过 `wing.scenes.scope` 在离场时移除按键监听。战斗中选「保存并返回」，再点「继续」。棋盘上没有弹窗时，按一次 Esc 应打开菜单，再按一次才收起。

### 新增一张牌

1. 在 `tables.json` 的 `cards` 中加一行，每一列都要填；`tag` 按元素选（火 `ember`、土 `shield`、金 `sword`、水 `tide`、木 `bud`），羁绊才会生效；`slot` 设为 `card-<id>`。
2. 让它进入游戏：写进 `starter`、某个守关人的 `deck` 和 `priority`、某行 `rewards`，或设为某种元素的 `dropCard`。
3. 添加 `assets/card-<id>.png`，并在 `wing.game.json` 中声明 `sprite2d` 槽位 `card-<id>`。
4. 牌的效果只能用 `resolveHits` 认得的列来表达；新的效果类型要在 `src/techniques.ts` 里写新代码。
5. 把这一行抄进 `src/bundled-defaults.ts`（`tests/content.test.ts` 会核对副本），在 `tests/techniques.test.ts` 第一个测试的用例表里加一项，然后跑全部测试，包括平衡测试。

### 新增一关和守关人

1. 新的守关人要在 `actors` 中加一行（`id`、`zh`、`en`、`elem`，`slot` 为 `actor-<id>`），并在 `foes` 中加一行同 `id` 的数值（`hp`、`deck`、`combo`、`priority`）。
2. 在 `stages` 末尾追加一行：`foe`、`backdrop`、`board`（64 个 0–4 的数字；盘面若已有现成三连或无路可走，`playableBoard` 会重排）、`heroX`、`heroY`、`foeX`、`foeY`、`music`、`entryVoice`、`entryLine`、`openingHand`（可为空）、`victoryBackdrop` 和 `reward`。各行按顺序出场，最后一行即终关。现有的最后一行已指向 `gate-gift`，你的关卡接在其后时，它就会发奖。
3. 在 `wing.game.json` 中声明这一行用到的槽位（`bg-<id>` 背景、`actor-<id>` `spine2d` 槽位、`theme-<music>` `audio_bgm` 槽位及 `assets/` 中的 WAV、`voice-…` 语音槽），并在 `strings` 中加上 `entryLine` 那一行。
4. 不用改代码：顶栏的灯、奖励、末关演出、结局页和测试都按行数走（`stageCount`、`isFinalStage`），`tests/content.test.ts` 就完整跑过一个追加的关卡。新守关人的角色槽位放入图片之前，会用退火匠的木刻部件绘制；`Arena.cast` 中的首次招式台词只为三名自带的守关人而写。
5. 把新加的行抄进 `src/bundled-defaults.ts`（`tests/content.test.ts` 会核对副本），跑测试，并把平衡数据与 `design.md` 的目标对照——那些目标是按三关定的。

### 调整平衡数值并验证

1. 在 `tuning.json` 中改值（不超出范围），或在 `tables.json` 中改单元格；Wing 中的游戏和测试读的都是它。同样的改动也要写进 `src/bundled-defaults.ts`，`tests/content.test.ts` 会拿它与两份文件比对。
2. 跑测试：Wing 在每个里程碑之后用 Node 的测试运行器执行；本地可在能直接运行 TypeScript 的 Node（如 Node 24）上执行 `node --test tests/*.test.ts`。
3. 查看平衡测试打印的 `balance {...}` 一行及其断言（见「质量标准」），其中的上限取自 `tuning`。规则测试的生命值和调参上限都从数据读取，`tests/cards.test.ts` 和 `tests/intent.test.ts` 还会读取所检查牌的数值，因此会随改动自动调整。与 `design.md` 对应的算例仍把牌的数值直接写出，比如 `tests/techniques.test.ts` 中十五张牌的牌面效果、`tests/bonds.test.ts` 中的羁绊费用和 8 + 4、`tests/elements.test.ts` 中的 9 与 14；有意改动某张牌时，要同步更新这些算例和 `design.md` 的验收部分。

### 调整羁绊

1. `bonds` 中，`discount` 决定剑盾同源省下的费用，`firstHitBonus` 决定连锁首段的加伤；`from` 和 `to` 指明开启与兑现每组羁绊的牌印。
2. 规则（`bondWindow`、`cardCost`、`quote`、`resolveHits`）和文字（`factors`、`bondHint`）都读这些列；`hintZh`、`hintEn` 用 `{discount}` 和 `{firstHitBonus}` 显示数值。
3. `src/policy.ts` 中的自玩策略和 `Arena.updateHud` 里的缺金提示仍直接写着 `shield`、`sword`、`tide`、`ember` 这几个牌印；羁绊换用其他牌印时，这两处也要一起改。
4. 把改动抄进 `src/bundled-defaults.ts`，再更新 `tests/bonds.test.ts`——其中写明了当前的 1 金和 8 + 4——然后跑平衡测试。

### 替换图片或声音

1. 在 `wing.game.json` 中找到对应槽位：图片是 `sprite2d`，角色是 `spine2d`。Wing 依据这些声明生成 `slots.json`，资源面板和导出都读取它。数据表里写明了各自用的图（`elements.slot`、`cards.slot`、`bonds.slot`、`actors.slot`、`stages.backdrop`、`stages.victoryBackdrop`）。
2. 在 Wing 的资源面板里给槽位换新文件，或用同名文件覆盖 `assets/<id>.png`：`Gallery` 先问 `wing.asset(id)`，取不到再读这个文件。背景在战斗中横贯整个窗口，高 113 单位，长屏手机上最高 233；奖励页和结局页按 450×286 裁切，长屏上放大到铺满上半屏；末关演出裁成 470×300。珠子按 40×40 绘制，牌面最大 106×106。
3. 角色槽位里是自带的 450×408 版画时，游戏改为显示一套可动的木刻骨架，部件来自 `actor-joints` 图集（每格 256 像素，每行四格），衣摆借用版画本身。换成其他文件（插画、序列帧、Spine 骨骼）都会取代骨架显示，`wing.act` 会把 `attack`、`block`、`hurt`、`die`、`cheer` 传给它。
4. 音效由 `src/sound.ts` 中的 `sounds` 配方合成；给 `audio_sfx` 槽位（如 `sfx-hit`）放入文件，就会替换该槽位 `sounds` 列出的音效。
5. `theme-hearth`、`theme-stone`、`theme-tide`、`theme-choice`、`theme-home`、`theme-ash` 对应 `assets/` 中的 WAV；`startScore` 先播槽位文件，其次是自带文件。解码失败时保留音效。`theme-bgm` 里放入文件会替换整套配乐。
6. 八个 `voice-…` 槽位目前都没有录音：放入录音后，`speak` 播放它并压低配乐；没有录音时，台词只以字幕呈现。

### 新增一条双语文字

1. 在 `tables.json` 的 `strings` 中加 `{ "id": "…", "zh": "…", "en": "…" }`，可用 `{n}` 之类的占位符。
2. 用 `w.text('…', {n: 3})` 显示。
3. 属于某条内容的文字，作为 `zh`/`en` 列放在那一行上，按 `w.language` 选用，做法同 `battle.ts` 的 `getName` 和 `screens.ts` 的 `LanternPage.name`。
4. 有配音的台词由一条 `line…` 文字和一个 `voice-…` 槽位配对；关卡的登场台词就在它的 `stages` 行里同时写明两者（`entryLine`、`entryVoice`）。

### 修改高光演出

1. `src/light-cue.ts` 中的 `generationCue` 和 `glowOpacity`：光环 1.04 秒，暖光 `glowSeconds` 0.32 秒、峰值 0.14。`tests/five-lights.test.ts` 固定了这些值，要一并修改。
2. `FiveLights.generation`：光环半径 122、光环间隔 0.12 秒、镜头推近 0.049。
3. `FiveLights.lastGate`：1.24 秒与河面；`arrivalLights` 中的灯位（`[x, y, radius, waterline]`，坐标基于 470×300 的版画，换 `victoryBackdrop` 时随之调整）；`Arena.update` 中的 0.53 倍速。
4. 触发时机：光环看 `castCard` 给出的 `generationFrom`，末关演出看 `lastGateCue`，两者都由 `tests/five-lights.test.ts` 检查；由 `showLink` 和 `effect` 中的 `finale` 分支播放。铃声：`sounds` 中的 `generation` 和 `cueMix`。
5. `FiveLights.cue` 的各个取值要保持可区分，因为 `plan.json` 检查 `lightCue` 是否变化；减动分支也要保留。

### 新增一个埋点

1. 选在事实已经落定的地方：`Arena.cast` 或 `Arena.action` 中规则调用返回之后，或 `rewardPage` 中 `claimReward` 之后。埋点写在场景里；规则模块不依赖 Wing，测试才能直接加载。
2. 仿照现有调用（见下文）写 `w.commercial.track('event_name', {...})`；与关卡相关的埋点复用 `levelStats()`（`runId`、`level`、`turns`、`seconds`、`score`）。
3. 在 Wing 的舞台上，埋点只发给工作室。导出的游戏要在 `release.json` 设有 `analyticsUrl`（在 Wing 的发布面板中填写，本模板未设置）时才会分批上报，每个埋点最多保留 20 个简单值。

## 质量标准

**规则测试。** `tests/` 下有 17 个测试文件共 74 个测试，另有两个辅助文件：`tests/project-data.ts`（载入项目数据表）和 `tests/journey-fixture.ts`；它们只引入规则模块和本地辅助模块。

| 文件 | 测试数 | 覆盖内容 |
| --- | ---: | --- |
| `tests/balance.test.ts` | 1 | 十二个种子的完整旅程（见下） |
| `tests/battle-preview.test.ts` | 7 | 首消、缺色蓄能、化水选位、致死分支、15 张牌的实际结算与拖动改向 |
| `tests/board.test.ts` | 4 | 开局上推火珠（火 1 → 4）、非法交换不改任何状态、十字五珠只算一次、100 个种子重排后都有路可走 |
| `tests/bonds.test.ts` | 9 | 剑盾同源全部九种组合及最低 1 金、连锁须有第二批消除（8 + 4）、预告与实际出牌一致、羁绊随收手清空、第 2 版存档升级 |
| `tests/cards.test.ts` | 4 | 灯花只付本色费用、克制退火匠打出 1.25 倍伤害、出牌上限、护盾过期、牌堆守恒、只在发牌时洗回弃牌 |
| `tests/content.test.ts` | 3 | 内置副本与 `tables.json`、`tuning.json` 完全相同；追加的第四关按其初盘、起手牌和守关人完整打通；改动 `dropCard` 和调参后立即生效 |
| `tests/drops.test.ts` | 5 | 第六颗珠决定临牌、一手连掉两张、满手时的待领队列、临牌不进牌组也不占预告名额、第 1 版存档升级 |
| `tests/elements.test.ts` | 5 | 全部 25 种相克与 25 种相生组合、垒石接剪铁的 9 与 14、相克不改变棋盘和随机流 |
| `tests/five-lights.test.ts` | 4 | 末关获胜才亮渡灯，前几关获胜或末关被反击打倒都不亮；哪些出牌会亮起光环；减动模式下 0.32 秒暖光的变化曲线 |
| `tests/intent.test.ts` | 3 | 敌方手牌只发一次、承诺按序兑现或放弃、双方同一套规则 |
| `tests/journey.test.ts` | 4 | 按数据表核对每关的守关人、初盘、首手和奖励，预告规则，最后一击与第二关落败，第 3 版存档 |
| `tests/lanterns.test.ts` | 4 | 消除后三个灯芯点亮的时刻、两条线共用的格子只点一次、最多十条飞线、出牌从手牌的哪个位置离手 |
| `tests/legacy.test.ts` | 3 | 九种传承组合、领奖只算一次并回复 8 点生命、择牌可复现 |
| `tests/original-print.test.ts` | 4 | 贴合原画的细节只画在原图上：换过的图、晚到的图、缺的图和动画图都保持原样 |
| `tests/record.test.ts` | 2 | 继续后补珠、牌堆和决策逐项复现；整局每一步都存读一次 |
| `tests/techniques.test.ts` | 7 | 十五张牌的牌面效果、预估与实际一致、暴击与反击、同时倒地判防守方胜、寒意、成长、水牌选珠 |
| `tests/tutorial.test.ts` | 5 | 开局引导，以及走了别的步、敌方回合、盘面改变之后的引导 |

**平衡测试。** `tests/balance.test.ts` 用种子 1–12 打完所有关卡，双方都用 `chooseAction` 行动，择牌用 `chooseReward`。每一步之后检查：能量不超过 `tuning.energyCap`、行动额度不超过调参上限、手牌不超过 6 张、各牌堆合计等于牌组、落印和掉牌与消珠数相符、玩家入账加溢出等于玩家消珠数。它打印的结果也记在 `design.md` 中。

| 目标（`design.md` 验收） | 断言 | 当前版本打印 |
| --- | --- | --- |
| 每局都能结束 | 100 个玩家回合以内 | 12 局全部结束 |
| 第一关 | 12 局至少胜 9 局，中位 2–8 回合 | 12 胜，中位 3 回合 |
| 胜负 | 玩家 12 局胜 5–9 局 | 玩家 8 胜，守关人 4 胜 |
| 胜局长度 | 中位 10–24 个玩家回合 | 11.5 |
| 时长 | 按每回合 15 秒、每次领奖 8 秒估算，2.7–6.3 分钟 | 3.14 分钟 |
| 产能 | 有换珠的玩家回合平均 4–15 点能量 | 13.21 |
| 胜局 | 打通所有关卡，每次奖励带走一张传承 | 12 局最终牌组均为 12 张 |

另外打印出玩家共掉落 218 张临牌、溢出 130 点能量。

**基础配置。**

| 项目 | 游戏中的实现 |
| --- | --- |
| 双语 | `strings`（83 行）、内容行上的 `zh`/`en`、`release.json`；语言在 Wing 设置中切换 |
| 标题 | 主按钮为「起行」或「继续」，「重新起行」须先确认，「设置」和「制作名单」在主按钮下方 |
| 暂停 | `wingPlay` 的 `pauseButton`，战斗、奖励和结局中可用 Esc 和 Start，经 `wing.pause.items` 加入「保存并返回」 |
| 存档 | `wing.progress.configure` 第 4 版，可从第 1–3 版迁移；每次换珠、出牌、交权、领奖落定后自动保存 |
| 界面 | `lanternTheme` 经 `wing.ui.theme` 生效，每个画面一个 `wing.ui.button` 主按钮，不可用的按钮说明原因 |
| 手机 | 滑动或依次点两颗珠换珠、按钮高度不低于 56 单位（主按钮 64；第一回合的换珠提示显示时为 44）、战斗与页面文字不小于 16 单位；`fit: 'expand'` 铺满长屏，刘海和底部横条以内才放文字和按钮 |
| 新手引导 | 第一回合的换珠提示行（`game.hints`）、第一关的 `openingGuide` 箭头与提示、会引路的主按钮、首局使用教学种子 3，以及费用、缺色、羁绊和相生提示 |
| 音乐与音效 | 六首配乐、22 种按优先级混音的合成音效、八个带字幕的语音槽位 |
| 减少动态 | 不震屏、不顿帧，演出改为暖光，背景不再漂移；闪光由引擎减弱 |
| 制作名单 | `credits` 表写明出自 AI，并留一行给创作者署名 |
| 商店页 | `release.json`：版本 1.0.0，名称、简介、详细描述，每种语言六个关键词 |
| 埋点 | 见下表 |

| 埋点 | 时机 | 字段 | 位置 |
| --- | --- | --- | --- |
| `level_start` | 某关的第一次行动 | `levelStats()` | `Arena.startLevel` |
| `level_win`、`level_lose` | 一张牌决定了某关胜负 | `levelStats()` | `Arena.cast` |
| `bond_triggered` | 羁绊生效 | 另加 `actor`、`card`、`bond` | `Arena.cast` |
| `element_generation` | 一张牌接在生它的元素之后 | 另加 `actor`、`card`、`from`、`to`、`damageBoost` | `Arena.cast` |
| `legacy_selected` | 带走一张传承 | `runId`、`level`、`card` | `rewardPage` |

## 用到的新能力

每一条都能在游戏里看到，也都可以单独抄走。

- **铺满屏幕**：`main.ts` 用 `fit: 'expand'` 去掉长屏手机上下的黑边，`scenes/stand.ts` 把多出来的高度七成给对战、其余给按钮；`duelGrowth` 是对战最多加高多少，`arrange` 里改过的位置在转屏、拉窗口时都会重新算。
- **电脑两侧的背景**：`scenes/surround.ts` 在 450 宽的棋盘两边铺同一张关卡图，用 `renderEffect` 的 `blurRadius` 虚化，免得抢眼；取值是 0 到 8 的整数，越小越清楚。
- **打开窗口时背后虚化**：`scenes/depth.ts` 在牌组、菜单和确认框打开时把背后的整个画面虚化，标题页也一样，让人先看窗口；`softness` 调虚化程度。场景里原有的发光这时先收起，因为效果里再套效果要多占一整屏的显存。
- **用素材当界面皮肤**：奖励三选一和「本局牌组」由 `createSkinUi` 搭成（`scenes/lantern-ui.ts`、`scenes/deck-book.ts`），图片名就是素材槽位，换图即换肤；棋匣的金边用 `slices` 拉成任意大小的窗口，列表只建看得见的几行，行高和留白写在 `legacyRow`、`deckRow` 里。
- **一句话里的数字变色**：`scenes/tinted-words.ts` 的 `tint` 把说明拆成几段 `textRuns`，数字是金色，五行取 `elements` 表里的颜色；想突出别的词，在 `kinds` 里加一行即可，数据表里的句子不用改。棋盘下那行提示一秒会换好几次，用的是 `tintBriefly`：引擎给每一段各画一张图，所以那里把词和它的数字并成一段，段少就画得少。
- **画面上的字带描边**：标题、数值、伤害数字都用 `game.text` 的 `stroke`，亮背景上也看得清；宽度由 `scenes/lights.ts` 的 `rim` 按字号算出，`share` 越大越粗，结果保持 0.25 的倍数，有些小数会让那段字画不出来。
- **一团干净的光**：灯笼、炉火和五行环上的光由 `scenes/lights.ts` 的 `glowDisc`、`glint` 用径向渐变画成，不再叠很多圈半透明圆；`strength` 调亮度，半径随意。
- **光多了也不卡**：消除、出牌、命中时的光由同一文件的 `paintedLight` 用代码逐点画成一张 64×64 的小图，再交给 `game.browser.textureFromPixels`，不用素材文件。一团只有两个三角形，用渐变画要 176 个，所以十几团一起飞也不费劲；浓淡由 `fade` 和 `heart` 两个式子决定，连成一排的珠子共用一片，横着拉长就行。
- **数字不会叠在一起**：同一个人身上接连跳出的数字，由 `scenes/battle.ts` 的 `say` 把先出来的往上推，天空放不下就先收走最早的一条；`sayAmount` 的 `rise` 是上飘多高，`seconds` 是停多久，`room` 是左右不能越过的范围。
- **反复出现的字和光不重画**：每走一步手牌都要重摆，连消、相克的字和消除的光也一再出现。`scenes/shelf.ts` 的 `Shelf` 把撤下的先藏在台上，下次一样的直接拿来用；引擎会替藏着的 `game.text` 留着画好的字，所以用过的牌名不会空一下，画面也更省；`Shelf` 的 `room` 是最多留几件。能量、护盾这类数字用 `game.text` 的 `retainLastText`：新数字画好之前，旧的先留着，变化时不闪。
- **选中的牌发光**：`renderEffect` 的 `glow` 标出要打的手牌和要带走的传承，`blur` 是光晕宽度，`strength` 是浓淡；同一时刻只亮一张，因为手机安装包一帧最多画 8 个这样的效果，画不下时还有描边表示选中。
- **静止的圆没有锯齿**：终局页的闯关印记和选中框由 `scenes/pen.ts` 的 `fine` 加上 `graphics.smoothing`；`edge` 是边缘淡出的宽度，半个单位约等于手机上的一个像素。平滑边的三角形多四倍，画面里只要有东西在动就要每帧重新上传，所以对战里不用。
- **血条不必重画**：`scenes/gauge.ts` 把圆角渐变条画一次，掉血时只移动 `clipRect`；金色的一段是选中的牌将打掉的生命。

`game.reducedMotion` 打开时，这些光、飞行和弹跳都会省去或减弱，窗口只淡入淡出。

## 用到的引擎功能

| 接口 | 用途 | 位置 |
| --- | --- | --- |
| `wingPlay`（`@egret/wing/runtime`） | 舞台、铺满屏幕、`arrange` 重新摆放、底色、暂停按钮、`setup`、`update` | `main.ts` |
| `wing.scenes` | 四个场景，标题的 `front` | `screens.ts`、`battle.ts`、`main.ts` |
| `wing.table`、`wing.tune` | 数据表与调参 | `data.ts` |
| `wing.text`、`wing.language` | 双语 | 各场景、`main.ts` |
| `wing.progress` | 带版本的存档 | `main.ts`、`stage.ts`、`battle.ts`、`screens.ts` |
| `wing.ui.theme`、`wing.ui.button`、`wing.ui.toast` | 设计令牌、分角色的按钮、原因提示 | `main.ts`、`battle.ts`、`screens.ts` |
| `wing.pause`、`wing.settings`、`wing.credits` | 暂停菜单、设置、音量、制作名单 | `main.ts`、`sound.ts` |
| `wing.slot2d`、`wing.act` | 可替换的角色及其动作 | `actors.ts` |
| `wing.asset`、`wing.say` | 槽位文件、台词 | `board-view.ts`、`actors.ts`、`sound.ts` |
| `wing.juice.popup`、`wing.emitEvent` | 飘字；命中、失误、里程碑、胜利、失败事件 | `battle.ts`、`screens.ts` |
| `wing.commercial.track` | 埋点 | `battle.ts`、`screens.ts` |
| `wing.tag`、`wing.state` | 为手牌、奖励行、按钮命名；供试玩读取的数值 | `battle.ts`、`screens.ts`、`main.ts` |
| `wing.autoplay` | Wing 自行试玩 | `autoplay.ts`、`main.ts`、`stage.ts`、`battle.ts` |
| `game.show`、`game.confirm` | 按游戏版式显示 Wing 的菜单和重开确认框 | `interface.ts`、`battle.ts` |
| `game.sprite`、`rect`、`circle`、`text`、`onTap`、`image`、Graphics | 绘制与点击 | 各场景 |
| `Bitmap`（`textureLease`、`sourceRect`）、`clipRect` | 共享图片、图集切片、裁剪 | `board-view.ts`、`actors.ts`、`bridge-light.ts`、`five-lights.ts` |
| `game.browser.textureFromPixels`、`createSharedMaterial2D` | 用代码画的小光，叠加时提亮下面的画面 | `lights.ts` |
| `createSkinUi`（`@egret/2d`） | 奖励、牌组窗口、战斗说明的彩色文字 | `lantern-ui.ts`、`deck-book.ts`、`battle.ts` |
| `renderEffect`、`graphics.smoothing`、渐变填充 | 虚化、发光、平滑边缘、灯光 | `depth.ts`、`surround.ts`、`pen.ts`、`lights.ts` |
| `game.tween`、`after`、`burst`、`shake`、`hitStop`、`flash` | 动效与打击反馈 | `battle.ts`、`board-view.ts`、`screens.ts` |
| `createCamera2D`（`@egret/2d`） | 推镜 | `five-lights.ts` |
| `game.reducedMotion`、`game.timeScale` | 减少动态、快速演示 | 各场景、`autoplay.ts`、`battle.ts` |
| `game.keys`、`game.pointer`、`game.hints` | 输入；第一回合的换珠提示 | `battle.ts`、`screens.ts` |
| `game.sfx`、`game.music` | 音效和配乐设置 | `sound.ts` |
| `game.random`、`game.scope.use`、`wing.scenes.scope.use` | 种子、游戏与场景的资源清理 | `screens.ts`、`battle.ts`、`main.ts`、`interface.ts`、`sound.ts`、`five-lights.ts` |

## 制作过程

原项目基于白鹭 7.0.6。初版需求和里程碑保存在 wing.project.json 与 plan.json 中。7.2.0 版使用 OpenAI 图像生成制作新插画，结合程序绘制的界面与效果。模板代码、插画和配乐改编按 Apache-2.0 提供。
