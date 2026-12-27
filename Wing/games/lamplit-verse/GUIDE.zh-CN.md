# 灯痕诗社 · Egret Wing 模板

## 落印之前，先试印序

按住鹤翼下的字签，签旁会长出应季枝叶，下方显示季节、点数和字。点一下就能带着这个字入席。卷首的白鹭朱印是白鹭引擎 7 的落款。

把「苔、荷、砧」放进句稿，拖起「添朱」移到「回澜」上方，先别松手。换序后只有 150 分，离过席还差 30 分。松手交换，再把印调回原位，出牌前就能看见 200 分的赢面。试印不消耗出牌和弃牌次数。过席后看白鹤下方，刚出的字签已经入画。

开卷时点「苔」直接入席，再点「荷」「砧」。三张字签按手笺次序落到句稿，金边提示新签的位置。点「出牌」，首手得 200 分，超过首席的 180 分。减少动态效果时仍可看到已入稿的字签和分数。

月下白鹤和晨光芦岸分属开卷与第一席。六段配乐根据巴赫《平均律键盘曲集》第一卷前奏曲 BWV 846（1722 年手稿）开头四小节改编，通过不同速度、音区和音色区分场景。音频由乐谱合成，未使用第三方录音。

《灯痕诗社》（Lamplit Verse）是一款竖屏肉鸽计分牌组构筑游戏，背景是古代诗社的斗诗会，没有扑克牌，也没有任何赌博元素。牌库是 48 张写字的花笺：春夏秋冬四季，每季 1 到 12 号，每张笺一个字。每一席玩家手上有八张笺，从中选一到五张，排成一句打出：整句按十二种原创牌型之一计分，每种牌型有基础分和倍率；每张笺把号数加进底分，随后身上挂着的诗印（最多五枚）从左到右依次作用于此刻的底分和倍率，所以盖印的先后会改变得分。每席可出牌四次、弃牌两次；累计分达到目标即赢下这一席，出牌用完仍不够则本局搁笔。一局走八关，每关小、中、大三席，大席由雅集主人出一道改变规则的题令；每关的主人还会用自己独立的牌库写一句示句。每赢一席领润笔费，进诗社小铺：三十枚诗印里出两枚，三种改笺工艺里出一种，十二本牌型专谱里出一本。按文件清点：8 关 24 席、8 位主人和 8 道题令、8 句关诗、48 张花笺、12 种牌型、30 枚诗印、3 种工艺、12 本专谱、5 档价格、16 张表、117 个图片槽（111 幅图和 6 个同类兜底槽）、20 个音效、6 段录制配乐、32 个语音槽，以及 `plan.json` 中的 10 个系统。舞台为 450×800 竖屏，支持触屏、鼠标、键盘和手柄。

## 高光时刻

`wing.project.json` 的需求说明写明了这个时刻，并要求自动试玩里也能看到：出牌后花笺一张张亮起计分，盖着的印章依次落下、红泥飞溅，每触发一次分数就跳一下、音调升高一级；倍率叠到很高时整张桌面的墨开始晕开；最后的总分像火焰一样烧穿目标分，宣纸上留下一行燃着金边的诗句。

开卷第一手就能看全。用「苔」「荷」「砧」（春二、夏三、秋四）配起手的添朱、回澜两枚印，五拍分别落在 220、390、560、780 和 1000 毫秒，分数依次为 36、42、50、100、200。最后一拍把倍率推到 8，正是首席的晕墨门槛，于是满桌墨开；1230 毫秒时火从 180 分的目标烧起，1830 毫秒「灯从苔背照溪心」完整可读，3030 毫秒把案面交还玩家（见 `tests/recital.test.ts`）。

| 环节 | 位置与时机 |
| --- | --- |
| 先入账 | `src/scenes/table.ts` 的 `play` 调用 `src/rules.ts` 的 `submitSelected`：`evaluateVerse`（`src/verse.ts`）返回账单，即一串有序的 `ScoreStep`，记下每张笺、每枚印前后的底分与倍率。扣掉一次出牌，记入分数，达标时付清酬金、写好收稿，案面先存档，再开始演出 |
| 节拍 | `scoreRecital`（`src/recital.ts`）把账单排成拍点：首拍前 `leadMs`（220 毫秒），笺与笺之间 `cardBeat`（0.17 秒），印与印之间 `sealBeat`（0.22 秒），收烟题令的封顶停 `capMs`（380 毫秒）。只有改变了分数的拍才配一个音。`createScoreShow`（`src/scenes/score-show.ts`）逐拍演出，遇到卡顿的帧会重新对齐，保证每一拍至少占一帧 |
| 花笺亮起 | `strike`：这张笺的节点挂上金色 `glow` 渲染效果（模糊 5，强度 2.6），从它身上迸出 9 片金箔，`wing.juice.squash` 把它压一下，一道金色笔痕飞向大字，`+n` 从笺上浮起（`wing.juice.popup`），并播放 `sfx-glyph` |
| 诗印落下 | `prepareStamp` 让印的图片从上方 61 单位处、斜 −12°、放大 1.23 倍，用到下一拍之前的这段时间落下。落拍时印面一压一淡，溅出 23 点朱砂，屏幕震 0.09 秒（幅度 2.3）并顿帧 0.027 秒，计分条里填上一个红方块，播放 `sfx-seal`。条件不满足的印只掠过一圈灰线，写「未合印意」；被封灯封住的印写「封印」 |
| 跳分与升调 | 每个计分拍调用 `scoreTone`（`src/sound.ts`）：以 `recitalPitch(n)` 的音高播放 `sfx-step`，从 D4 起按五声音阶 D、E、G、A、B 往上走，每五个音升一个八度，所以每一拍都比上一拍高。位图大字在 0.11 秒内滚到新的小计，承载它的节点从 1.15 倍在 0.15 秒内弹回原大；下方的「B × M」随之更新，`onBeat` 同步推动案头的席分和进度条 |
| 墨晕开 | 每一席的 `bloomMultiplier`（首席 8，第一关其余两席 14，第二关 18，第三至五关 22，第六至八关 24）标出倍率首次达到门槛的那一拍；若牌型起笔就已达标，则一开始就晕墨。`startBloom` 显出墨层，写「墨开」，迸出 13 点墨滴并播放 `sfx-bloom`；墨层就是染成一种深墨色的 `fx-ink` 图，在 0.68 秒内从「笺谱」键旁砚台的砚沿晕开，盖过离它最远的屏角 |
| 火烧目标 | 末拍后 `settleMs`（230 毫秒）到达 `settleAt`，若这一席是第一次越过目标，`scorch` 把大字定为本席累计分，震屏 0.14 秒（幅度 3）、顿帧 0.045 秒，播放 `sfx-burn`；`revealPoem` 让八条火舌在 0.31 秒内从分数窜到目标纸条，同时一道撕裂边的遮罩把目标纸吃掉，伴着火星和金屑 |
| 金边诗句 | 本关的诗写在一条 `folio` 纸上，字上挂着金色（`0xffbd51`）的 `outline` 渲染效果。第 0.13 秒开始，用矩形裁剪在 0.47 秒内从左至右展卷。焦边单独跟随纸沿，山水和飞鹤无需逐帧穿过多边形遮罩。`src/scenes/poem-scroll.ts` 从当手字签按顺序取出笺画。起火后 `revealMs`（600 毫秒）诗句完全可读，`poemHoldMs`（1.2 秒）从第一帧完全露字开始计。随后转入收稿，收稿页会在诗页纸上再展示一遍这句诗 |
| 上报 | `submitSelected` 写入 `lastInscriptionId` 和诗卷的 `verseIds`；`lastHandScore`、`sealOrder` 和 `lastInscriptionId` 经 `wing.state` 上报给 Wing |

**减少动态效果。** 演出中的 `calm()` 即 `wing.settings.values.calm || game.reducedMotion`（来自 Wing 的「减少晃动和闪光」或系统偏好）。这时诗印直接出现在原位、落拍时淡出，没有下落；没有粒子、飞向大字的笔痕、挤压、震屏和顿帧；飘字不上浮，大字直接换数不滚动。墨层一次铺满且更淡（透明度 0.2，原为 0.5），目标纸条直接消失，诗句一次全部显出。金光高亮、拍点顺序、数值和逐拍升高的琴音都保留。场景之间的墨迹翻页也会跳过。

**自动试玩。** Wing 自行游玩（`wing.autoplay`）时，`src/autoplay.ts` 通过案面和小铺自己的操作入口（`tableActions`、`shopActions`）出手，决策用的是平衡测试同一套策略（`chooseTableTurn`、`chooseWares`）。它在标题停 0.4 秒后开局。首席手牌未动过，`chooseHand` 就返回开卷三字，自动试玩逐张选中后以 1 倍速出牌：第一手就是完整的高光时刻。首张收稿留够阅读时间，然后当面逛第一间小铺：买下春蹊，再到装池台给春二「苔」描金。第二席先示范一次换稿，再把能赢的那一手直接打到收稿。此后它在收稿页上每个节拍打一手合法的牌、购物、赴下一席，第一关用 8 倍速，之后用 14 倍速；第二句关诗入卷时翻一次诗卷；后半卷里第一次五枚印全部落下的越线手（若一直没有，则末关的越线手），会回到案面以 3 倍速完整演出。

## 试玩与克隆

想从空句起笔，就点「入席写诗」。想带一个字开局，就直接点三张笺中的一张。新卷用哪种方式入席，首席的目标都是 180 分。

| 操作 | 触屏或鼠标 | 键盘 | 手柄 |
| --- | --- | --- | --- |
| 入席、续写，收稿页去小铺 | 点宽按钮 | 回车 | A |
| 翻阅诗卷 | 收稿页或终卷页的「翻阅诗卷」 | J，← → 翻页 | Y，十字键翻页，B 合上 |
| 选笺或撤选 | 点这张笺 | 方向键移焦点，空格 | 十字键、A |
| 调整次序 | 把笺拖到另一张笺上，或把印拖到另一枚印上；把笺拖到某个诗位，就放进句子的那个位置 | [ 和 ] 把焦点所在的笺或印左右移一位 | LB、RB |
| 看笺或印的说明 | 按住半秒，或点一下印；用鼠标时悬停，看手笺栏上方那一行 | 焦点在印上时按空格 | 焦点在印上时按 A |
| 出牌 | 「出牌 · n」 | 回车 | Y |
| 弃牌 | 「弃牌 · n」 | D | X |
| 笺谱 | 「笺谱」 | G | Back |
| 主人示句 | 点主人那一栏；「再听一遍」 | H；R 再听一遍 | 示句页上按 Y |
| 关闭叠页 | 「收起」，或点叠页外面 | Esc（案面叠页和笺谱也可按 G） | B |
| 小铺 | 点一张货签，再按红漆的主按钮；在印匣里拖动诗印；「赴下一席」 | 1～4 选货签，← → 在货签间切换，↓ 进入印匣，Shift + ← → 移动诗印，回车购买，L 账簿，T 试印，G 笺谱，N 离铺 | 十字键、A、B |
| 装池台 | 点季节，再点一张笺，再按红漆的主按钮 | Q、E 换季，方向键换号，回车装池，Backspace 或 Esc 返回 | LB、RB、十字键、A、B |
| 暂停 | 右上角的按钮 | Esc | Start |

标题画面是渡口那张灯案：上方写着「卷一 · 苔汊灯埠」、社名和目标「选 1 至 5 张笺成句，赢下 24 席封卷。」，下面「开卷三字」摆着三张起手笺。点其中一张就带着这张已选中的笺开局；按「入席写诗」、回车或空格也能直接开局。底部一行是「设置」和「制作人员」。有未完的诗卷时，三张笺换成存档里的手笺，宽按钮写「续写诗卷」，「另开新卷」会先询问再替换；上一卷已结束时，按钮写「再赴诗会」。标题只在 `isRestorable`（`rules.ts`）确认存档与当前表格对得上之后才读它；对不上的存档（例如克隆者改了席位或花笺之前留下的存档）不再提供续写，笺下那一行改写「这份诗稿无法续写，请另开一卷。」。首席在开卷三字第一次打出之前，主人栏下方的牌型行写着「把苔、荷、砧连起来」，底部引擎的提示条按当前设备写明选笺的操作。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」三个按钮。克隆会生成一个属于你的项目，模板本身保持不变。本作基于 `tabletop` 骨架制作（见 `wing.project.json` 的 `skeleton`），那里还写有 `"exampleOf": "tabletop"`：新游戏从这个骨架起步时，Wing 会把本模板的 `src/`、`tests/`、设计文档、`plan.json`、`tables.json`、`release.json` 和本导读交给智能体作为范例。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：以 450×800 为一页调用 `wingPlay`，`fit: 'expand'` 铺满屏幕，`arrange` 在窗口变化时重新排布，暂停键放在 (416, 36)；`prepareCatalog`、会话、`fitShellSheets`；`wing.ui.theme`；场景配乐与 `routeButtonKeys`；注册各画面和斗诗案；暂停菜单里的「存卷回开卷」；预热首铺的图片；每帧累计本席用时，调用 `wing.scenes.step`、`autoplay` 和 `wing.state` |
| `src/stage.ts` | `W`、`H` |
| `src/data.ts` | 各行的类型；已加载的目录 `data`；`loadData`（经 `wing.table` 读 14 张内容表）；`validateReferences`（15 处外键） |
| `src/catalog-setup.ts` | `prepareCatalog`：`loadData`、滑杆、按语言切换署名 |
| `src/tuning.ts` | `configureTiming`、`timing`：经 `wing.tune` 读八个滑杆 |
| `src/words.ts` | `text`，对 `wing.text` 的一层包装 |
| `src/state.ts` | `ScoreStep`、`Bill`、`Receipt`、`GameState`（版本 1）、`emptyState`、唯一的 `state`、`report` |
| `src/verse.ts` | 计分器：`evaluateVerse`（把牌型、字分、工艺、题令和诗印结成一张账单）、`matches`、`sealUnits`、`craftContribution`、`patternStats`、`playLimit`、`legalLines` |
| `src/rules.ts` | 一局的规则：`beginRun`、`openEncounter`、`toggleCard`、`moveCard`、`moveSeal`、`preview`、`scoreCards`、`prospectiveScore`、`discardSelected`、`submitSelected`、`enterShop`、`leaveShop`；玩家策略 `chooseHand`、`chooseTurn`；`isRestorable`（存档校验，不改动任何状态）与 `restore` |
| `src/host.ts` | `shuffleIds`、`replaceSlips`、`verseContext`、`discardAllowance`、`seatContext`、`chooseHostLine`、`makeHostSample` |
| `src/market.ts` | `stockShelf`、`quoteSeal`、`buySeal`、`quoteMaterial`、`buyMaterial`、`quoteBook`、`buyBook`、`validMarket` |
| `src/recital.ts` | `scoreRecital`（把账单排成定时的拍点、音高、晕墨、烧纸和留读）、`recitalPitch` |
| `src/impressions.ts` | `recordedImpressions`（账单里每枚印是落印、未触发还是被封，各得多少分）、`onePlaceEarlier` |
| `src/inscriptions.ts` | `inscribedPages`：由收稿整理出诗卷的各页 |
| `src/turn-policy.ts` | `chooseTableTurn`：`chooseHand` 加 `chooseTurn`，封灯那一席还会把诗印的各种次序都试一遍 |
| `src/shop-policy.ts` | `chooseWares`、`multiplyLast` |
| `src/session.ts` | `prepare`（存档配置与墨迹翻页）、`checkpoint`、`recover`、`navigate`、`startRun`、`resume`、`returnToRun`、`visitShop`、`purchaseSeal`、`purchaseMaterial`、`purchaseBook`、`depart`、`finishReceipt`、`tutorialComplete`；各条统计事件 |
| `src/autoplay.ts` | `autoplay`：通过界面上的实际操作完成自动试玩 |
| `src/sound.ts` | `scores`（程序生成的配乐）、`effects`（20 个音效配方）、`music`、`sfx`、`scoreTone` |
| `src/scene-music.ts` | `prepareSceneMusic`、`playSceneMusic`：用一个 HTML 音频元素播放录制的配乐，`theme-bgm` 优先，文件加载失败时改放生成的配乐 |
| `src/button-keys.ts` | `routeButtonKeys`：焦点在按钮上时，回车和空格在切换画面前后都只作用于那个按钮 |
| `src/scenes/table.ts` | 注册 `table`：`Desk`（顶栏、主人栏、印匣、句稿、手笺、按钮；点按、长按、拖动、悬停和按键；详情页和主人示句页；`play` 进入计分演出）、`tableActions` |
| `src/scenes/score-show.ts` | `createScoreShow`、`prepareScoreShow`：案上的逐拍计分演出 |
| `src/scenes/desk-art.ts` | 配色；一行字的书法字体（`lettering`、`setLetteringLanguage`）、普通一行字的字体（`setPlainFace`）和在创建之前让一行字放进框里的量度（`measure`、`measurePlain`、`squeeze`、`fitted`）；`words`、`outlined`（带描边）、`paragraph`、`plate`，`slip`、`seal`、`cardName`、`cardDetail`、`localized` |
| `src/scenes/desk-paper.ts` | `paperSceneScope`（归画面所有的作用域）、`paperBacking`（九宫格纸边）、`cacheFace` 与 `Face`（以纹理共享的笺面，横竖同比例缩放） |
| `src/scenes/face-renderer.ts` | `renderFace`：截取一张笺面，交给常驻的 WebGL2 图层宿主烘焙并读回 |
| `src/scenes/art-slots.ts` | `cardArt`、`sealArt`、`editArt`、`bookArt`、`hostArt`：有单件原画就用自己的槽，否则用同类的通用槽；`viewArt`、`deskArt`：静止的远景和木案 |
| `src/scenes/chapter-paper.ts` | `fitLine`、`page`（带远景的一页，`row` 让各组分摊高屏多出的高度）、`dusk`（页眉的暮色）、`folioStrip`（九宫格的一条诗页纸）、`gilded`（描金边的墨字）、`poem`（写在纸上的诗） |
| `src/scenes/window-weather.ts` | `revealWindow`：入场时在每关窗景上飘过一次的笔触 |
| `src/scenes/screens.ts` | 注册 `title`、`result`、`shop` 和 `end`：开卷、收稿、封卷与搁笔两种卷末，`finalMargin` |
| `src/scenes/print-shop.ts` | `Shop`（货签、印匣、账目一栏、换印的预览）、`setupShop`、`updateShop`、`shopActions` |
| `src/scenes/shop-sheets.ts` | `trialSheet`、`ledgerSheet`、`choiceSheet`：小铺的试印明细、本席账目和选择要换下的印 |
| `src/scenes/mounting-bench.ts` | `openBench`：装池台，四季十二张笺，装池前后并排对照 |
| `src/scenes/folio.ts` | `openFolio`：笺谱和印谱，两页可滚动的目录、每种牌型的算式、每枚印可倒序的试印 |
| `src/scenes/windows.ts` | `Windows`：盖在画面上的纸窗，管开合、换页、按钮和键盘手柄 |
| `src/scenes/paper-ui.ts` | `paperUi`（用素材槽位作皮肤的 `createSkinUi`）、`inkedLine`、`fitRuns`、`rimmed`（带细边的圆角卡）、`lacquerButton`、`formRow`、`sealRow` |
| `src/scenes/lacquer.ts` | `lacquer`、`lacquered`：红漆和青漆的按钮面，画在 Wing 的按钮上也画在皮肤按钮上 |
| `src/scenes/ink-words.ts` | `sumInks`、`inkNumbers`、`tint`：算式、数字和说明的颜色 |
| `src/scenes/lamp-light.ts` | `lampGlow`、`lampLight`（一团光）、`rim`（描边宽度）、`sayPoints`（飘字） |
| `src/scenes/pen.ts` | `fine`：平滑的边 |
| `src/scenes/stand.ts`、`src/scenes/arrange.ts` | `standOn`、`deskPlaces`：一页在各种屏幕上怎么站；`openStand`、`followStand`、`arrangeScene`：窗口变化时交给当前画面重排 |
| `src/scenes/backdrop.ts` | `backdrop`：铺满屏幕的远景，宽窗口两侧是同一张画虚化后的样子 |
| `src/scenes/depth.ts` | `softenBehind`、`sceneEffect`、`behindWindows`、`stepsAside`：窗打开时画面虚化，场景自己的光先收起，暂停键让开 |
| `src/scenes/names.ts` | `Names`：读屏用的名称，窗打开时收起 |
| `src/scenes/journal.ts` | 注册 `journal`：`BookReader`、`journalActions` |
| `src/scenes/shell-layout.ts` | `fitShellSheets`（按主题重排 Wing 的暂停、设置和制作人员页）、`fitQuestions`（`game.confirm` 以稳妥的选项为主按钮）、`findPauseCorner`、`placePauseCorner`、`pauseAt`、`frontRowY` |

`game.mjs` 只导入 `src/main.ts`。`types/` 存放引擎的类型声明，`tsconfig.json` 把导入路径映射到这里。`tests/catalog.ts` 为测试加载 `tables.json` 和 `tuning.json`，`tests/visual/` 里有两个针对已部署版本的浏览器检查（见「质量标准」）。下文的模块路径均从 `src/` 算起。

**画面。** 共注册六个场景：`scenes/screens.ts` 里的 `title`、`result`（本席收稿）、`shop`（诗社小铺，主体在 `scenes/print-shop.ts`）和 `end`；`scenes/table.ts` 里的 `table`（斗诗案）；`scenes/journal.ts` 里的 `journal`（诗卷）。一局从 title 进入 table，此后每赢一席依次经过 result、shop，再回到 table；离开第 24 席的小铺即封卷，以胜局进入 `end`；某一席最后一次出牌仍未达标，演出结束后以败局进入 `end`。`journal` 可从 `result` 和 `end` 打开，关上后回到原处。笺谱和印谱（`scenes/folio.ts`）、笺与印的详情和主人示句页是盖在案面上的纸窗；装池台（`scenes/mounting-bench.ts`）、选择要换下的印、试印明细和本席账目（`scenes/shop-sheets.ts`）是盖在小铺上的纸窗。纸窗都由 `scenes/windows.ts` 开合，打开时背后的画面虚化。`title` 和 `end` 不能暂停。`navigate`（`session.ts`）在切换画面时存档（前往 `title` 和 `journal` 时除外），并用墨迹翻页；像 Wing 预览那样直接进入某个场景时，会先读回存档里的这一局（`recover`）。

**状态。** 所有数据都在 `state` 这一个 `GameState`（版本 1）里：种子；阶段、整局结果和本席结果；席号和本席用时；主人示句（`HostSample`：主人自己的牌库、手牌与各叠，题眼，余次，入席时玩家诗印、工艺和专谱等级的副本，以及示句账单）；各席收稿（每席的得分、目标、酬金、弃牌数和账单，连同计分时的上下文）；已入卷的诗；手牌、牌堆、已写、已弃各叠和当前选择；印序；每张笺的工艺（`cardEdits`）和每种牌型的研读等级（`bookLevels`）；货架和购买记录；席分、目标、出弃余次、润笔费和末手账单；以及最佳单手、局数和胜局的记录。`checkpoint`（`session.ts`）经 `wing.progress` 以版本 1 存入存档位 `auto`：每次选笺、调序、弃牌、出牌、购买、离铺之后，以及切换画面时（前往开卷和诗卷时除外）；记录和教学标记另用 `wing.save` 保存（`poetryRecord`、`learnedOpening`）。一手牌在演出之前就已付账存档，所以演出中途关掉游戏，续写时从演出之后接着来，绝不重复发分发钱。`isRestorable`（`rules.ts`）在不动当前这一局的前提下拒收前后矛盾的存档，`restore` 只读入它认可的存档：四叠牌必须正好凑成 48 张，收稿必须与已过席数对得上，入卷的诗和主人示句必须与表格一致，`validMarket`（`market.ts`）还会对照润笔费、货架和印匣把每一笔购买重放一遍。目标分和价格都按发出时保存，所以调表不会改变进行中的一局（`tests/volume.test.ts`、`tests/market.test.ts`）。

**规则与表现。** 所有输入、自动试玩和测试都走同一组规则调用（`toggleCard`、`moveCard`、`moveSeal`、`discardSelected`、`submitSelected`、`enterShop`、`leaveShop`、`buySeal`、`buyMaterial`、`buyBook`）。`evaluateVerse` 是唯一的计分器：案上的预计分、正式出牌、主人示句、小铺的预览和试印、笺谱、印谱、搁笔页的换序建议以及两种策略都调用它，各画面只是重放它返回的账单。规则模块（`data.ts`、`state.ts`、`verse.ts`、`rules.ts`、`host.ts`、`market.ts`、`recital.ts`、`impressions.ts`、`inscriptions.ts`、`turn-policy.ts`、`shop-policy.ts`、`tuning.ts`）都不加载引擎的值，测试可以直接导入。

**界面。** `main.ts` 把 `design.zh-CN.md`「界面」一节的设计令牌交给 `wing.ui.theme`；`fitShellSheets`（`scenes/shell-layout.ts`）按这些令牌重排 Wing 的暂停、设置和制作人员页，窗口高度随内容增减，把收尾的操作做成底部高大的主按钮；`fitQuestions` 把每个确认框都改成以红漆的「取消」为主按钮、保留当前状态，确认变更的按钮在它上方、用危险色，窗口高度随问话的行数增减。案面自己的颜色在 `scenes/desk-art.ts`（`ink`、`paper`、`gold`、`pale`、`muted`、`teal`、`hair`），书法字的一行写成一个 CSS 字体族列表，引擎按它画、`measure` 按它量，每个字取列表里设备上第一个有的字体：`lettering` 让含拉丁字母的一行用书籍衬线体（Georgia、Palatino Linotype、Book Antiqua、Palatino、Times New Roman、Noto Serif），中文和数字用楷体或宋体（KaiTi、STKaiti、Kaiti SC、KaiTi_GB2312、Noto Serif CJK SC、Source Han Serif SC、Songti SC、SimSun），两个列表都以浏览器的衬线体收尾。每一行需要放进框里的字都先按引擎的画法量好，普通的字用游戏自己的字体（`setPlainFace`、`measure`），再缩小字号或压窄（`fitLine`、`fitted`、`squeeze`）后才创建。案面或小铺上打开纸窗时，Esc 和手柄的 Start 先关闭它，Wing 的暂停菜单只在空出来的案面或小铺上打开（`Desk` 和 `Shop` 的 `back` 交给 `wing.pause.back`）；游戏自己的询问框是模态视图，Wing 的暂停菜单不会盖在它上面。

| 令牌 | 值 |
| --- | --- |
| `primary` / `onPrimary` | `0xd04c2e` / `0xfff7d7` |
| `secondary` / `onSecondary` | `0x16464a` / `0xf4eee0` |
| `danger` / `onDanger` | `0x913b32` / `0xfff5e7` |
| `surface` / `onSurface` / `muted` | `0x172b2b` / `0xf5ebd7` / `0xbfcac0` |
| `font` | 大标题 46，标题 30，正文 22，注字 16 |
| `radius`、`height` | 8；主按钮 68，次要 56，文字 56 |

案面按横带排布：0–102 是席名、席分、目标和润笔费，102–254 是主人栏和预计分，254–340 是印匣和「笺谱」，五个诗位在 y 408，两排手笺在 525 和 620，「弃牌」「出牌」在 708。这些是 800 高的一页上的位置；更高的手机由 `scenes/stand.ts` 的 `deskPlaces` 把多出的高度分给预计分、印匣、诗位和手笺，按钮贴着屏幕下沿。每个画面只有一个主操作：

| 画面 | 主操作 | 其他 |
| --- | --- | --- |
| 开卷 | 「入席写诗」；有未完的诗卷时为「续写诗卷」；上一卷已结束时为「再赴诗会」 | 三张笺；「另开新卷」（先询问）；「设置」「制作人员」 |
| 斗诗案 | 「出牌 · n」 | 「弃牌 · n」「笺谱」、主人栏、各张笺和各枚印、暂停 |
| 笺或印的详情 | 「收起」 | 「左移」「右移」 |
| 主人示句页 | 「收起」 | 「再听一遍」 |
| 笺谱 | 「收起」 | 「印谱 · 30」「本手试算」（小铺中为「上手试算」）「开卷三字」、十二种牌型、「前一式」「目录」「后一式」 |
| 印谱试印页 | 「倒序试印」 | 「前一式」「目录」「后一式」 |
| 本席收稿 | 「逛诗社小铺」 | 「翻阅诗卷」 |
| 诗卷 | 「回到收稿」或「回到卷末」 | 「上一页」「下一页」 |
| 诗社小铺 | 「买下此印 · n 文」「确认换印 · n 文」「选择要换下的印」「前往装池台」或「研读此谱 · n 文」 | 「赴下一席」（末铺为「封卷」）、四张货签、印匣、本席账目、试印明细 |
| 装池台 | 「装池此笺 · n 文」或「重装此笺 · n 文」 | 「返回小铺」、四个季节、十二张笺 |
| 选择要换下的印 | 「选用第 n 格」 | 「取消」 |
| 试印明细 | 「收起」 | 「拟购印序」/「随身印匣」 |
| 本席账目 | 「收起」 | |
| 确认框 | 「取消」 | 确认变更（危险色） |
| 「八关成卷」「灯下搁笔」 | 「再赴诗会」 | 「翻阅诗卷」「返回开卷」 |

按钮不可用时会说明原因，被拒绝的操作会弹出原因并播放 `sfx-no`。没选笺时「出牌」写「先点选一至五张花笺」，次数用完写「本席出牌已用尽」，在短札那一席多选了则写「此席限出 4 笺，多选的笺可一并换稿。」；「弃牌」用完写「本席弃牌已用尽」；点第六张笺会提示「一句最多写五个字」。小铺里钱不够写「还差 n 文」，货品会写「已售」「已用此工艺」或「已读遍」。

## 系统

测试文件位于 `tests/`。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 笺架与换稿（`discardsUsed`） | `toggleCard`、`moveCard`、`discardSelected`、`openEncounter`；`replaceSlips`；`Desk` 的 `select`、`discard`、`move`、`placeDraft` | `runRules`（`handSize`、`maxSelected`、`plays`、`discards`、`openingCards`）、`playSlots` | `encounter.test.ts`、`journey.test.ts`、`verse.test.ts` |
| 辨体计分（`lastHandScore`） | `evaluateVerse`、`matches`、`craftContribution`、`patternStats`；`submitSelected`；`scoreRecital`；`createScoreShow` | `patterns`、`cards`、`seasons` | `scoring.test.ts`、`verse.test.ts`、`recital.test.ts`、`template.test.ts` |
| 依次用印（`sealOrder`） | `evaluateVerse` 中的落印循环、`sealUnits`；`moveSeal`；`Desk` 的诗印和 `Shop` 的印匣；`multiplyLast`、`chooseTableTurn` | `seals`；`runRules.maxSeals`、`startingSeals` | `seals.test.ts`、`seal-folio.test.ts`、`impressions.test.ts`、`scoring.test.ts` |
| 八关赴会（`clearedEncounters`） | `beginRun`、`openEncounter`、`submitSelected`、`enterShop`、`leaveShop`；`navigate`、`depart`；`scenes/screens.ts` | `stages`、`encounters` | `journey.test.ts`、`encounter.test.ts`、`four-hosts.test.ts`、`volume.test.ts` |
| 对席示句（`hostSampleScore`） | `makeHostSample`、`chooseHostLine`、`seatContext`；`Desk` 的 `hostStrip`、`hostPage`、`recite` | `hosts`（`sampleZh`/`sampleEn`、`lineZh`/`lineEn`、`gesture`）；`encounters`（`shortLimit`、`shortBonus`、`seasonBonus`）；`runRules`（`hostThresholdDivisor`、`hostDiscardBatch`） | `host.test.ts`、`seat-context.test.ts`、`late-edicts.test.ts` |
| 金边留诗（`lastInscriptionId`） | `submitSelected`；`inscribedPages`；`scorch`、`revealPoem`；`poem`；`scenes/journal.ts` | `verses`、`stages.verseId` | `inscriptions.test.ts`、`recital.test.ts`、`journey.test.ts` |
| 小铺润笔（`feeBalance`） | `stockShelf`、`quoteSeal`、`buySeal`、`validMarket`；`purchaseSeal`；`Shop`；`chooseWares` | `prices`、`openingStalls`、`encounters.fee`；`runRules`（`startingFee`、`remainingPlayBonusCap`、`shopReserve`） | `market.test.ts`、`atelier-run.test.ts`、`encounter.test.ts` |
| 装池改笺（`modifiedCardCount`） | `quoteMaterial`、`buyMaterial`；`craftContribution`；`openBench` | `edits` | `workshop.test.ts` |
| 诗集研读（`totalBookLevels`） | `quoteBook`、`buyBook`；`patternStats`；`scenes/folio.ts` | `books` | `study.test.ts`、`workshop.test.ts` |
| 主人命题（`activeEdictId`） | `evaluateVerse` 中各题令的分支、`playLimit`、`discardAllowance`、`verseContext`；`report`；`Desk` 的 `edictCaption` | `hosts`（`edict`、`edictZh`、`edictEn`）、`encounters.hasEdict` | `four-hosts.test.ts`、`late-edicts.test.ts`、`host.test.ts`、`journey.test.ts` |

每个检查键都由 `main.ts` 经 `wing.state` 逐帧上报：`state.ts` 的 `report()`，加上 `scene` 和 `seatOutcome`。大席开席期间 `activeEdictId` 是当前题令的操作名，其余时候为空。`outcome` 一直是 `playing`，直到卷末画面（或从卷末打开的诗卷）出现，才变为 `won` 或 `lost`。Wing 的试玩按 `plan.json` 的约定检查每个键是否变化或增加。

## 内容即数据

`tables.json` 共 16 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 一行是 | 列 | 读取方 |
| --- | ---: | --- | --- | --- |
| `seasons` | 4 | 一季 | `id`、`zh`、`en`、`color`（季名在笺上的颜色） | `matches`（四序同灯要数齐季节）、`slip`、`tint`、`openBench`、`edictCaption` |
| `cards` | 48 | 一张花笺 | `id`、`slotId`、`season`、`rank`、`zh`、`en` | 处处都读；`evaluateVerse`、`slip` |
| `patterns` | 12 | 一种牌型 | `id`、`zh`、`en`、`priority`、`condition`、`count`、`argument`、`base`、`multiplier`、`descriptionZh`、`descriptionEn`、`exampleIds` | `evaluateVerse`、`patternStats`、笺谱 |
| `seals` | 30 | 一枚诗印 | `id`、`zh`、`en`、`condition`、`operation`、`value`、`priceId`、`slot`、`shortZh`、`shortEn`、`descriptionZh`、`descriptionEn`、`sample` | `evaluateVerse`、`market.ts`、`seal`（`desk-art.ts`）、小铺、印谱 |
| `prices` | 5 | 一档价格 | `id`、`amount` | `stockShelf`、印谱 |
| `edits` | 3 | 一种改笺工艺 | `id`、`zh`、`en`、`slot`、`operation`、`value`、`descriptionZh`、`descriptionEn`、`bandColor`、`priceId` | `craftContribution`、`market.ts`、`openBench`、`slip` |
| `books` | 12 | 一本牌型专谱 | `id`、`zh`、`en`、`patternId`、`slot`、`maxLevel`、`basePerLevel`、`multiplierPerLevel`、`priceId` | `patternStats`、`stockShelf`、`quoteBook`、笺谱 |
| `openingStalls` | 2 | 一组固定货架 | `id`、`encounterId`、`sealIds`、`editId`、`bookId` | `stockShelf`、`chooseWares`、`finishPurchase`、`main.ts` |
| `playSlots` | 5 | 一个诗位 | `id`、`order`、`x`、`y` | `Desk` 的 `draftAt` |
| `stages` | 8 | 一关 | `id`、`zh`、`en`、`hostId`、`verseId`、`view`、`windowLight`（`shape`、`x`、`y`、`dx`、`dy`、`tint`） | `rules.ts`、`host.ts`、`inscriptions.ts`、`Desk`、`scenes/screens.ts`、`revealWindow` |
| `encounters` | 24 | 一席，按游玩顺序 | `id`、`stageId`、`seat`（`small`、`middle`、`large`）、`target`、`fee`、`shortBonus`、`shortLimit`、`seasonBonus`、`hasEdict`、`bloomMultiplier` | `openEncounter`、`submitSelected`、`chooseHostLine`、`discardAllowance`、计分演出 |
| `hosts` | 8 | 一位雅集主人 | `id`、`zh`、`en`、`slot`、`edict`（`operation`、`value`）、`edictZh`、`edictEn`、`lineZh`、`lineEn`、`sampleZh`、`sampleEn`、`gesture`（`reach`、`bow`、`lift`） | `verseContext`、`discardAllowance`、`Desk`、诗卷 |
| `verses` | 8 | 一句关诗 | `id`、`zh`、`en` | 计分演出、`poem`、`inscribedPages` |
| `runRules` | 1 | 一局的规约 | 见「规约行」 | 处处都读，即 `data.runRules[0]` |
| `strings` | 176 | 一条界面文字 | `id`、`zh`、`en` | `wing.text` |
| `credits` | 3 | 一条署名 | `id`、`role`、`name`、`roleEn`、`nameEn` | Wing 的制作人员面板；`prepareCatalog` |

**规约行。** `runRules` 只有一行 `standard`。

| 分组 | 列（值） |
| --- | --- |
| 一席 | `handSize`（8）、`maxSelected`（5）、`plays`（4）、`discards`（2） |
| 印匣 | `maxSeals`（5）、`startingSeals`（`s01`、`s02`） |
| 润笔费 | `startingFee`（3）、`remainingPlayBonusCap`（2） |
| 起手 | `openingCards`（`spring2`、`summer3`、`autumn4`） |
| 主人 | `hostThresholdDivisor`（4）、`hostDiscardBatch`（3） |
| 策略 | `shopReserve`（2）、`discardBatch`（3）、`alternateHandPeriod`（10） |

**一行牌型。** `evaluateVerse` 在整句满足 `condition` 的各行中取 `priority` 最高的一行。`count` 是这种牌型要求的确切张数（0 表示不限），`argument` 是条件里的那个数：

| `condition` | 成立条件 | `argument` | 牌型 |
| --- | --- | --- | --- |
| `any` | 总成立 | | 拾字 |
| `pair`、`sameRank` | 每张笺号数相同 | | 双灯对照、三山应声 |
| `seasonSum` | 同季，号数之和等于该数 | 13 | 折扇合月 |
| `ascending` | 每张比左边一张大该数 | 1 | 三步过溪、五字长汀 |
| `sumToLast` | 前两张号数之和等于第三张 | | 两星托月 |
| `twoPairs`、`threeAndTwo` | 恰好两种号数，其中一种两张 | | 隔水双扉、双声抱柱 |
| `oneSeason` | 至少该数张，全属同季 | 4 | 满庭一候 |
| `fourSeasons` | 季节种数等于该数 | 4 | 岁序入席 |
| `seasonRun` | 同 `ascending`，且四季齐全 | 1 | 四序同灯 |

**一行诗印。** 诗印在自己的位置上作用于此刻的底分和倍率：`addBase` 每个单位加 `value` 底分，`addMultiplier` 同理加倍率，`multiplyMultiplier` 把倍率乘以 `value`、只乘一次。`sealUnits` 按 `condition` 数出单位数（0 即不触发）；带 `minCount` 的条件至少要那么多张笺。`sample` 是印谱展示的那一句，必须能让这枚印触发。

| `condition.type` | 单位数 | 诗印 |
| --- | --- | --- |
| `always` | 1 | s01、s02 |
| `perSeason`（`season`）、`perRank`（`min`、`max`） | 每张符合的笺 1 | s03–s06、s07、s08 |
| `length`（`count`） | 恰为该张数时 1 | s09–s13 |
| `repeatedRank`、`distinctRanks` | 1 | s14、s15 |
| `sameSeasonEnds`、`differentSeasonEnds`、`sameRankEnds` | 1 | s16、s17、s18 |
| `pairSum`（`sum`）、`balancedParity` | 1 | s19、s20 |
| `lastEven`、`firstOdd`、`increasing`、`decreasing` | 1 | s21–s24 |
| `baseAtLeast`、`multiplierAtLeast`（`threshold`） | 1，读取此刻的底分或倍率 | s25、s26 |
| `firstPlay`、`lastPlay`、`usedDiscard` | 1，读取本次出牌之前这一方的余次 | s27、s28、s29 |
| `hasEditedSlip` | 1 | s30 |

**题令。** 主人的 `edict` 只在 `hasEdict` 为真的席位生效，对玩家和主人一视同仁；题令里说的季节是题眼的季节，即主人手里第一张笺的季节。

| `operation`（`value`） | 主人 | 改变什么 | 位置 |
| --- | --- | --- | --- |
| `seasonDeduct`（2） | 陶听芦 | 与题眼同季的笺，字分减去该值，最低为 0 | `evaluateVerse` |
| `firstZero` | 阮漪青 | 首张笺的字分归零 | `evaluateVerse` |
| `maxPlayCards`（4） | 岑留白 | 每次出牌的张数；弃牌仍可弃 5 张 | `playLimit` |
| `duplicateMultiplierDeduct`（1） | 杜量桂 | 号数重复时，起始倍率减去该值，最低为 1 | `evaluateVerse` |
| `discardLimit`（1） | 乔砚迟 | 双方本席的弃牌次数 | `discardAllowance` |
| `seasonZero` | 奚闻篁 | 与题眼同季的笺，字分归零 | `evaluateVerse` |
| `preSealBaseCap`（65） | 倪叠岚 | 逐字算完后的底分，在第一枚印之前封顶 | `evaluateVerse`；`scoreRecital` 里一个不出声的拍 |
| `freezeRightSeal`（1） | 晏守微 | 最右一枚印，不起作用 | `evaluateVerse`；`refreshPieces` 的封纸；`chooseTableTurn` |

各表的连接方式：笺的 `season` 指向 `seasons` 的一行；一关的 `hostId`、`verseId` 指向 `hosts` 和 `verses`，一席的 `stageId` 指向一关；诗印、工艺和专谱用 `priceId` 指向 `prices`；专谱的 `patternId` 指向一种牌型；固定货架指向它的席位、两枚印、一种工艺和一本专谱；牌型的 `exampleIds` 和规约的 `openingCards` 指向花笺，`startingSeals` 指向诗印。`loadData` 会检查全部这 15 处引用。每个 `slot`（花笺为 `slotId`，关为 `view`）都指向 `wing.game.json` 中的一个图片槽；主人的语音槽是 `voice-<id>-sample` 和 `voice-<id>-edict`，各有一个 `-en` 版本。`strings` 和 `credits` 由 Wing 读取，用于 `wing.text` 和制作人员面板。三行署名（游戏策划与程序编写、原画绘制、配乐改编与声音）用两种语言写明 AI；创作者可把 `name` 和 `nameEn` 换成自己的名字。

**滑杆。** `tuning.json` 有 8 个值，由 `tuning.ts` 的 `timing` 经 `wing.tune` 实时读取，`scoreRecital` 用它们排出演出的拍点。

| 分组 | 键（默认值） |
| --- | --- |
| 落笔 | `cardBeat`（0.17 秒）、`leadMs`（220）、`capMs`（380）、`settleMs`（230）、`revealMs`（600）、`poemHoldMs`（1200）、`restMs`（240） |
| 落印 | `sealBeat`（0.22 秒） |

**数据从哪里来。** `loadData` 逐张向 `wing.table` 询问 14 张内容表，某张缺失或为空时报「tables.json 缺少内容」并停止；随后 `validateReferences` 检查引用，指向不存在的行时，报出表名、从 1 开始的行号、该行编号和字段并停止。只有全部表都加载并检查通过，目录才会整体替换，所以改坏的表不会冲掉上一份完整内容（`tests/scoring.test.ts`）。在 Wing 里用的是项目自己的表和滑杆；测试通过 `tests/catalog.ts` 自行加载 `tables.json` 和 `tuning.json`（`loadTestTables`，测试前几关时用 `loadChapterSlice`）。

**双语。** `wing.text(id, params)` 返回 `strings` 中对应行的 `zh` 或 `en`，并填入 `{n}` 之类的占位符。名称和说明写在各自的内容行上（`zh`/`en`、`descriptionZh`/`descriptionEn`、`shortZh`/`shortEn`、`edictZh`/`edictEn`、`lineZh`/`lineEn`、`sampleZh`/`sampleEn`），由 `localized` 按 `wing.language` 取用。花笺在两种语言下都写着它的汉字，英文版在字下另加英文词。英文行会先量宽再排（`fitLine`、`paragraph`），较长的英文诗句在最靠近中点的空格处断成两行。切换语言时，`prepareCatalog` 会同步切换每行署名的 `role` 和 `name`；`release.json` 存放双语商店文案。

## 改造指南

**用键盘试入席按钮。** `src/button-keys.ts` 的 `routeButtonKeys` 把按下和松开交给同一个按钮。让焦点落在「入席写诗」上，按住回车，等入席再松开，诗句应仍为空。另开新卷，改用空格试同一个按钮，松开时才应入席。

### 新增一种牌型

1. 在 `patterns` 中加一行：新的 `id`、`zh`、`en`、`descriptionZh`、`descriptionEn`、`base`、`multiplier`，从「一行牌型」里选一种 `condition` 并填好 `count` 和 `argument`，`exampleIds`（能组成这种牌型的笺编号：笺谱会展示它们，`tests/verse.test.ts` 会给每一行的范例算分），以及 `priority`。命中的行里优先级最高的胜出，所以条件更严的牌型要比与之重叠的宽松牌型排得更高。
2. 为它配一本专谱，就在 `books` 中加一行：`patternId` 指向新牌型，`slot` 为 `book-cover`，再填 `maxLevel`、`basePerLevel`、`multiplierPerLevel`，`priceId` 为 `book`；此后小铺就能抽到它。不配专谱，这种牌型照样计分、照样出现在笺谱里（`tests/template.test.ts` 就加了这样一行），只是不能研读。
3. 调大 `plan.json` 中 `scale.counts` 的 `patterns`（以及 `books`）：`tests/template.test.ts` 要求每张表的行数与它一致。`tests/scoring.test.ts` 锁定了 12 种牌型，要随表一起改。
4. 全新的条件需要写代码：在 `Pattern['condition']`（`data.ts`）中加一项，在 `matches`（`verse.ts`）中加一个分支，并在 `tests/verse.test.ts` 中补上正例和相邻的反例。

### 新增一枚诗印，并想清楚它的位置何时有影响

1. 在 `seals` 中加一行：`id`、名称、`shortZh` 与 `shortEn`（印石下的短说明）、`descriptionZh` 与 `descriptionEn`、`condition`（见「一行诗印」）、`operation`、`value`、`priceId`（`sealSmall`、`sealMedium` 或 `sealFar`）、`slot`（`seal-<id>`），以及 `sample`：能让它触发的笺编号和印序；条件要读 `firstPlay`、`lastPlay`、`usedDiscard` 或 `cardEdits` 时一并写上。印谱会演示这个范例，「倒序试印」则把印序倒过来再算一遍。从第三席起，小铺会像抽其他未持有的印一样抽到它。
2. 想清楚它的位置何时有影响。诗印从左到右作用于此刻的 B 和 M，整手最后得 B × M。所以 `addBase` 的印放在哪里加的分都一样；`addMultiplier` 的印会被它右边每一枚 `multiplyMultiplier` 的印翻倍，左边的则不会（先添朱后回澜是 ×8，反过来是 ×6）；读 `baseAtLeast` 或 `multiplierAtLeast` 的印只看得到它左边那些印加上的分（墨眼与阖窗的范例按原序得 948，倒序只得 294）。在封灯那一席，最右边的印不起作用，于是印序也决定了封住哪一枚。自动试玩和平衡测试的策略会在买印后把第一枚乘倍率的印挪到最后（`multiplyLast`），并在封灯席把各种印序都试一遍（`chooseTableTurn`）。
3. 在 `wing.game.json` 中把 `seal-<id>` 声明为 `sprite2d` 槽，PNG 放在 `assets/`，并把它加进设计文档的美术清单。在有图之前，`sealArt`（`scenes/art-slots.ts`）会显示同类通用槽 `seal` 的图。
4. 调大 `plan.json` 中的 `seals`。`tests/scoring.test.ts`、`tests/seals.test.ts`（编号和价格档）和 `tests/seal-folio.test.ts` 锁定了三十枚：要一并修改，并在 `tests/seals.test.ts` 中为新印补上用例。
5. 全新的条件类型要在 `Seal['condition']`（`data.ts`）和 `sealUnits`（`verse.ts`）中写代码；全新的操作要在 `evaluateVerse` 的落印循环里加一个分支。

### 新增一位雅集主人及其题令

1. 主人是 `hosts` 的一行：`id`、名称、`slot`（`host-<id>`）、`edict`（`operation` 和 `value`）、`edictZh` 与 `edictEn`（题令名）、`lineZh` 与 `lineEn`（大席开题时说）、`sampleZh` 与 `sampleEn`（另外两席示句时说），以及 `gesture`（`reach`、`bow`、`lift`：人像入场时的探身幅度）。由某一关的 `hostId` 指名。
2. 声明它的图片槽和四个 `audio_voice` 槽：`voice-<id>-sample`、`voice-<id>-edict` 及其 `-en` 版本，台词写在 `line` 里。`recite`（`scenes/table.ts`）在槽里有录音时经 `wing.say` 播放，否则退回本地朗读或琴音。
3. 题令可以沿用「题令」表中的八种操作之一、配上自己的 `value`，否则就要写代码：在 `Edict['operation']`（`data.ts`）中加一项；在它起作用的地方实现效果（字分、起始倍率、封顶或诗印在 `evaluateVerse`，每次出牌张数在 `playLimit`，弃牌次数在 `discardAllowance`）；在存档检查 `validContext`（`rules.ts`）里登记它的名字；在 `strings` 中加一行 `desk_edict_<operation>` 作为主人下方的题令说明（`edictCaption`：`{s}` 是题眼的季节，`{v}` 是数值，`{d}` 是选笺上限）；并参照 `tests/late-edicts.test.ts` 补测试。
4. 调大 `plan.json` 中的 `hosts`；`tests/host.test.ts`、`tests/four-hosts.test.ts` 和 `tests/volume.test.ts` 锁定了现有的主人和题令。

### 新增一关或一席

1. 一关是 `stages` 的一行：`id`、名称、`hostId`、`verseId`（再加一行 `verses`，写好 `zh` 和 `en`）、`view`（这一关的 `view-<id>` 图，是斗诗案、收稿和诗卷的远景），以及可选的 `windowLight`（`shape` 取 `ripple`、`rain`、`down`、`petal`、`silver`、`snow`、`smoke`、`ember` 之一，另有 `x`、`y`、`dx`、`dy` 和 `tint`）。
2. 这一关的各席是 `encounters` 的行：`stageId`、`seat`（`small`、`middle` 或 `large`）、`target`、`fee`、`hasEdict`（大席为真）、`bloomMultiplier`（晕墨的倍率门槛），以及主人的偏好 `shortLimit`、`shortBonus`、`seasonBonus`。各席按表中顺序进行，离开最后一行那一席的小铺即通卷。要给某一席固定货架，就加一行 `openingStalls` 并写上它的 `encounterId`。
3. 不用改代码：诗卷、收稿和封卷都按关和席读取。封卷页的折页四张一排，是按八页排的（`scenes/screens.ts` 的 `boundLeaves`）。
4. 测试锁定了现有的路线：`tests/volume.test.ts`（8 关、24 席、底薪共 128 文、后四关的目标、关诗和题令）、`tests/host.test.ts` 和 `tests/four-hosts.test.ts`；平衡目标也是按 24 席定的。调大 `plan.json` 中的 `stages`、`encounters`、`hosts` 和 `verses`。

### 调整小铺价格

1. 所有价格都在 `prices` 的五行里：`sealSmall` 5、`sealMedium` 8、`sealFar` 11、`edit` 4、`book` 5。诗印、工艺和专谱用 `priceId` 指明各自的价格档。
2. 开席时 `stockShelf` 把价钱抄到每件货品上，所以改价之后，已经发出的货架和每一张收据都保持原价（`tests/market.test.ts`）。
3. 每席的酬金是它的 `fee`，加上每剩一次出牌 1 文，最多加 `remainingPlayBonusCap`（2）；润笔费从 `startingFee`（3）起步。两种策略购物后都会留下 `shopReserve`（2）文。
4. `tests/seals.test.ts` 锁定了五档价格，`tests/market.test.ts`、`tests/workshop.test.ts`、`tests/atelier-run.test.ts` 和 `tests/encounter.test.ts` 都按现在的钱袋推演（3 + 6 = 9，一枚 5 文的印加一次 4 文的工艺）。改完要跑平衡测试，它对收入的检查（每个通卷 128～176 文）跟随底薪变化。

### 新增一种改笺工艺或一本专谱

1. 工艺是 `edits` 的一行：`id`、名称、`slot`（`edit-<id>`）、`operation`（`addPoints`：号数加该值；`multiplyRank`：号数乘该值，辨体仍按原号；`addMultiplier`：写到这张笺时倍率加该值）、`value`、`descriptionZh` 与 `descriptionEn`、`bandColor`（笺下写着工艺名的那条色带）以及 `priceId`。小铺的材料格每次抽一种工艺。涉及字分的题令在工艺之后结算。
2. 全新的操作要在 `Edit['operation']`（`data.ts`）、`craftContribution`（`verse.ts`）以及 `quoteMaterial` 比较的那一列（`market.ts`）中写代码。
3. 专谱见「新增一种牌型」第 2 步。十二本共用 `book-cover` 这张图；货架只抽尚未读到 `maxLevel` 的专谱，全部读满时那一格写「已读遍」。
4. 调大 `plan.json` 中的 `edits` 或 `books`。`tests/workshop.test.ts` 和 `tests/study.test.ts` 检查现有的三种工艺和十二本专谱。

### 调整数值并验证

1. 规则和内容在 `tables.json`；演出的节拍是 `tuning.json` 的滑杆。Wing 读这两个文件，测试也读同样的文件。
2. 运行测试：Wing 在每个里程碑后用 Node 的测试运行器跑一遍；在本地，于模板文件夹中运行 `node --test tests/*.test.ts`，Node 需能直接运行 TypeScript（这里用的是 Node 26）。
3. 看测试打印的几行。`tests/volume.test.ts` 打印 `balance`：种子 1～60 上强、随手两种策略的胜局数，各席的搁笔次数，每席结束时剩余的出牌次数，以及种子 1～12 的胜局数、平均时长、出牌手数和晕墨手数。`tests/journey.test.ts`、`tests/four-hosts.test.ts` 和 `tests/atelier-run.test.ts` 为前几关打印 `slice` 行。各项断言列在「质量标准」里，目标写在 `design.zh-CN.md` 的「验收」一节。
4. 有些测试锁定了现有数值：开卷那一句的 200 和 150（`tests/scoring.test.ts`），描金后的 248 和 370（`tests/workshop.test.ts`），研读一级后的 310（`tests/study.test.ts`），十二个种子上首张收稿都得 6 文（`tests/encounter.test.ts`），拍点时间和晕墨门槛（`tests/recital.test.ts`），价格（`tests/seals.test.ts`），以及后四关（`tests/volume.test.ts`）。有意修改时，要连同这些测试和设计文档一起改。

### 替换图片或声音

1. 图片是 `wing.game.json` 中的 117 个 `sprite2d` 槽，文件放在 `assets/`：有透明部分的图用 PNG，不透明的花笺、诗页纸和背景用 JPEG（质量 0.86）；Wing 据此写出 `slots.json`，即素材面板和预览读取的列表。用同名文件替换，或在素材面板里替换。各表指明了自己用的图（`cards.slotId`、`seals.slot`、`edits.slot`、`books.slot`、`stages.view`、`hosts.slot`）。
2. 其中六个是同类兜底槽（`card`、`seal`、`edit`、`book`、`view`、`host`），声明时用的是该类某一张图的文件：`cardArt` 等函数（`scenes/art-slots.ts`）在单件槽有文件时挂单件槽，否则挂同类槽，所以新加的笺、印、工艺、专谱、关或主人在画好自己的图之前也有图可看。
3. 笺面会缓存成纹理（`scenes/desk-paper.ts` 的 `cacheFace`）；Wing 把替换后的图换进已挂载的槽时，笺面会重新截取。`slip-border` 和 `panel-border` 按 14 像素的护角切成九宫格，`folio` 无论出现在哪里都按 16 × 12 切（`folioStrip`：收稿页和诗卷、计分演出里燃起的诗句、搁笔页）；画新图时让四角的花样落在这个范围内。图片槽会把图拉伸到给定的框里，所以每张图都按自己框的形状存放：主人立绘 242×216，对应 121×108 的框（人物居中，两侧是透明的空列）；背景为 9:16；案面 360×438，对应 450×548（砚台在右上角）；润笔条 130×87；其余图片约为最大显示尺寸的两倍。形状不同的替换图会被拉伸。
4. `score-glyphs` 是位图字体的字页：一行十三个 48×68 的字形，依次为 `0123456789+×=`（见 `scenes/score-show.ts` 的 `frames`）。`fx-ink` 是翻页的遮罩，也是晕开的墨本身（`wetInk` 只取它的形状，颜色另染）；`fx-cinnabar`、`fx-gold`、`fx-ember` 和 `fx-ink` 是粒子纹理。
5. 音效是 `src/sound.ts` 中 `effects` 的 20 个配方（`game.sfx.define`），每个都有一个 `audio_sfx` 槽 `sfx-<名称>`，其 `sounds` 列表写着它；在槽里放文件即替换对应的合成音。配方以完整名称为键（`'sfx-open'`），因为只有代码里写出音效的名称，Wing 才会在 `slots.json` 中保留它的槽。
6. 配乐：六段主题是 `audio_bgm` 槽里的 MP3 文件（64 kbps 单声道，22.05 kHz，各浏览器都能播放）（开卷用 `theme-front`，小、中席用 `theme-table`，大席用 `theme-host`，小铺用 `theme-shop`，每次收稿和封卷用 `theme-end`，搁笔用 `theme-end-loss`），由 `scene-music.ts` 用一个循环播放的 HTML 音频元素播放，随游戏暂停、页面隐藏和音乐音量一起停放。每个文件的 LAME 头记下了编码器补的前导和尾部样本；Edge 会把它们裁掉，解码出与原曲完全一致的样本，所以循环处没有空隙。替换的文件也应带上同样的文件头。在 `theme-bgm` 里放文件会替换全部配乐；某段主题加载失败时，引擎改放 `src/sound.ts` 中 `scores` 生成的配乐（`game.music.play`）。
7. 32 个 `audio_voice` 槽目前没有录音。有录音时由 `wing.say` 播放；没有时，`recite` 按台词音量调用当前语言的本地发声人，念出主人的台词和示句里的字；连发声人也没有时，示句里的各张笺按号数依次奏出琴音。台词同时会显示在案面上。
8. `assets/style.jpg` 是绘制这些图片所依据的风格板，没有图片槽使用它。

## 质量标准

**规则测试。** `tests/` 中有 19 个测试文件、81 个测试和一个夹具 `tests/catalog.ts`；它们导入规则模块，并读取 `tables.json`、`tuning.json` 和 `plan.json`。在当前版本，用 Wing 的运行器在 Node 26 下 81 个测试全部通过，用时约十五秒，大部分花在平衡测试上。

| 文件 | 测试数 | 覆盖内容 |
| --- | ---: | --- |
| `atelier-run.test.ts` | 1 | 公开种子上的六席攒钱买下首铺的诗印和描金，再买三步过溪谱，每一笔购买读档后都在（打印 `slice` 行） |
| `encounter.test.ts` | 7 | 每次发八张不重复的笺，开卷三字在前，按种子可复现；弃五张时其余位置不变，用过的笺不回堆；末次出牌恰好达标即胜，差一分即负；四次真实出牌走到搁笔页；读档保留选择、次序和资源，不重复付钱；为别的表格写下的存档（席号超出末席、花笺已不存在、根本不是一局）被拒收，校验本身不改动任何状态；十二个种子上首张收稿都得六文 |
| `four-hosts.test.ts` | 4 | 短札下可写四张、可弃五张；量影在研读之后、工艺和诗印之前生效；十二席、四位主人、四页诗卷，每席只盖一次席记（打印 `slice` 行）；在第三关落败时前八席的席记完好 |
| `host.test.ts` | 4 | 前四位主人的十二席及其目标和底薪；主人最多换稿两次，绝不弃掉题眼和已选的字；小、中席的偏好会改变选句，但不改变公布的得分；前两道题令改变字分，但牌型和印序不变 |
| `impressions.test.ts` | 1 | 搁笔页上每枚印的实际得分，以及同一封印下把一枚印前移一格的重算 |
| `inscriptions.test.ts` | 2 | 首席收稿开出一页，记下 200 分、目标 180、六文和三步过溪；改价或改目标后，各页仍保留当时记下的数字 |
| `journey.test.ts` | 5 | 连续六席各自从新洗的牌库开始，润笔费延续，每句关诗只入卷一次（打印 `slice` 行）；主人示句沿用入席时的印序；大席题令同时作用于预计分和正式入账；选牌不读任何隐藏的笺；中席的换稿 |
| `late-edicts.test.ts` | 6 | 惜纸、闭竹、收烟和封灯经过调序、预览、购买比较和存档；策略把价值最低的印放在被封的位置；后四位主人各用自己的手笺 |
| `market.test.ts` | 4 | 前两席公开的固定货架，之后抽两枚互不相同、尚未持有的印；3 + 6 文、预览 240、只付一次；满匣换印并读档；后续版本调整诗印顺序后，已发出的货架和收据仍保留原价和编号 |
| `recital.test.ts` | 5 | 开卷演出的拍点、音高、晕墨、烧纸和留读时间；未触发和被封的印不占音；只在第一次越线时烧纸；起笔即晕墨和 380 毫秒的封顶停顿；24 席的晕墨门槛 |
| `scoring.test.ts` | 6 | 48 张笺、5 个诗位、12 种牌型、30 枚诗印；五种牌型的实际手牌与得分；同三张笺按印序得 200 或 150；在表中改底分，预计分和正式出牌一起变；缺行和断链时报出表、行和字段，并保留上一份目录 |
| `seal-folio.test.ts` | 2 | 三十个范例都能触发各自的诗印；墨眼与阖窗按印序得 948 或 294 |
| `seals.test.ts` | 18 | 每枚印的条件、数值和边界；目录中的编号、图片槽（每枚各有自己的文件）、文字和价格档；带一枚未触发印的五印账单；阈值印相互解锁；与回合相关的印读取出牌这一方的余次 |
| `seat-context.test.ts` | 2 | 卷耳、压卷、旧痕、补天读取的都是提交这一方自己的余次和改笺；主人的首选句和换稿后的句子都保留入席时的工艺 |
| `study.test.ts` | 1 | 十二本专谱各自只提升自己的牌型；读满三级得 +18 和 +3 |
| `template.test.ts` | 2 | 每张表的行数等于 `plan.json`，编号不重复；新加的牌型没有专谱也能计分 |
| `verse.test.ts` | 3 | 十二个公开范例都判为各自的牌型；整句只领一种牌型，涉及加和、连号和季节；八张手笺能组成 218 句，其中 99 句以指定的笺开头 |
| `volume.test.ts` | 3 | 平衡测试（见下）；调表之后，存下的末席牌局、胜局和败局都保持原来发出的目标；后四关的目标、关诗和题令 |
| `workshop.test.ts` | 5 | 三种工艺都在主人扣分之前结算；四个货位分别抽样，读满的专谱退出货池，抽空的货架无货可卖；九文买一种工艺加一本专谱；主人照抄入席时的工艺和等级；连买三本专谱 |

`tests/visual/lettering.mjs` 和 `tests/visual/recital.mjs` 在 Chromium 中驱动已部署的版本（需设置 `WING_GAME_URL`、`WING_BROWSER_EXE`、`PLAYWRIGHT_CORE_PATH`）：前者检查第 1、6、9、12 席的笺面，后者检查开启与关闭减少动态效果时的计分演出。Wing 的测试运行器不运行它们。

**平衡测试。** `tests/volume.test.ts` 用种子 1～60 从首席打到封卷或搁笔，共打两遍。强策略即 `chooseTableTurn`：在按手序、升序、降序以及首尾轮换得到的可见句子里取实际得分最高的一句，每十次决策约有一次改取次优；这一句低于余下每手平均还需的分时，换掉至多三张低值余笺；在封灯那一席把诗印的各种次序都试一遍。随手策略按当前手序打出得分最高的一句，从不换稿，也不调印序。两者都用 `chooseWares` 购物，强策略买印后还会把乘倍率的印挪到最后。每一席结束后，测试核对收稿和酬金，并核对润笔费等于 3 文加累计酬金减累计支出；在第 24 次入铺时核对读档能原样还原。等效时长按每次出牌 8 秒加演出时长、每次弃牌 3 秒、每次逛铺 9 秒、每笔成交 2 秒累计。

| 目标（`design.zh-CN.md` 验收） | 断言 | 当前版本输出 |
| --- | --- | --- |
| 策略有回报 | 种子 1～60 上强策略的通卷数多于随手策略 | 强策略 44，随手策略 12 |
| 败局分散 | 任一席的搁笔不超过强策略全部搁笔的 60% | 第 24 席 9 次、第 21 席 5 次、第 23 席 2 次，共 16 次（最高 56.25%） |
| 胜局 | 种子 1～12 上强策略通卷 4～9 局 | 9 |
| 时长 | 这些胜局的等效时长平均 10～22 分钟 | 13.83 |
| 墨晕 | 部分手晕墨，但不是每手都晕 | 种子 1～12 的 594 手中有 94 手 |
| 收入 | 每个通卷入账 128～176 文 | 满足 |
| 构筑 | 通卷的持印数、改笺数、研读总级数中位数分别至少 3、2、2 | 满足 |

**Wing 的检查。** 以下为 Wing 于 2026-12-07 的实测，早于 2026-12-08 的发布前修正；修正之后重新运行了规则测试：

| 检查 | 结果 |
| --- | --- |
| 规则测试 | 19 个文件，80 个通过；发布前修正后为 81 个 |
| 商业化就绪 | 16 项全部满足 |
| 系统运转 | 自动试玩中 10 个系统全部出现：笺架与换稿、辨体计分、依次用印、八关赴会、对席示句、金边留诗、小铺润笔、装池改笺、诗集研读、主人命题 |
| 自动试玩的反馈 | 每分钟 219 次动画、68 次音效；半秒内有 47.5% 的画面发生变化 |
| 画面 | 走查 6 个画面，层级清楚；Esc 可暂停；切换到英文后不残留中文；有存档时标题提供续写；读屏可达 28 个控件 |
| 手机 | 390×844 视口、CPU 降速 4 倍时 60 帧 |
| 平衡模拟 | 种子 1～60：强策略 44 局通卷，随手策略 12 局 |
| 类型 | 引擎类型检查通过 |

**基础功能。**

| 项目 | 游戏中的实现 |
| --- | --- |
| 双语 | `strings`（176 行）、内容行上的 `zh`/`en`、`release.json`、双语署名；语言在 Wing 设置中切换 |
| 标题 | 渡口灯案上摆着开卷三字；「入席写诗」「续写诗卷」或「再赴诗会」；「另开新卷」须先确认；「设置」「制作人员」 |
| 暂停 | `wingPlay` 的 `pauseButton`，按钮面放大到至少 56 单位（`placePauseCorner`），纸窗打开时让开；Esc 和 Start；经 `wing.pause.items` 加入「存卷回开卷」；计分演出停在当前拍上 |
| 存档 | `wing.progress.configure` 版本 1，每次操作后写入存档位 `auto`，标题读档前先校验（`isRestorable`）；记录和教学标记经 `wing.save` 保存；对不上的存档不提供续写，标题会明说 |
| 界面 | 设计令牌经 `wing.ui.theme` 生效，Wing 的各页和确认框按令牌重排，每个画面一个主操作，不可用的按钮说明原因 |
| 手机 | 竖屏，一页 450×800，更高的屏幕铺满、不留黑边，每个操作都能用点、拖或长按完成，主要操作在下三分之一，主按钮高 68 单位，其余 56 |
| 读屏 | 控件经 `game.onTap` 和 Wing 的按钮带有名称；`routeButtonKeys` 让回车和空格只作用于获得焦点的按钮 |
| 新手 | 标题上的开卷三字，开卷三字打出前主人栏下的「把苔、荷、砧连起来」和选笺提示（`game.hints`）；前两席的固定教学货架；笺谱和主人示句页里的完整算式 |
| 音乐与音效 | 六段录制配乐，配有生成配乐兜底和 `theme-bgm` 总替换槽；20 个各有槽位的合成音效；每手计分时逐拍上行的五声音阶；32 个语音槽，可退回本地朗读或琴音 |
| 减少动态效果 | `wing.settings.values.calm` 或 `game.reducedMotion`：没有下落、粒子、笔痕、震屏、顿帧和翻页；拍点、数值、琴音和诗句仍按顺序清晰可读 |
| 制作人员 | `credits` 表按职责用两种语言写明 AI；创作者可替换 `name` 和 `nameEn` |
| 商店页 | `release.json`：版本 1.0.0、名称、简介、正文、每种语言五个关键词 |
| 统计 | 见下表 |

| 事件 | 时机 | 位置 |
| --- | --- | --- |
| `run_start`、`level_start` | 发出一局 | `session.ts` 的 `deal` |
| `level_start` | 离开小铺、进入下一席 | `depart` |
| `level_win`、`level_lose` | 一手牌决定了这一席的胜负 | `finishReceipt`，由 `scenes/table.ts` 的 `play` 调用 |
| `run_lose` | 某一席最后一次出牌仍未达标 | `finishReceipt` |
| `run_win` | 离开第 24 席的小铺，诗卷封好 | `depart` |
| `purchase` | 买下诗印、工艺或专谱（`shelf`：固定货架的编号或 `drawn`） | `finishPurchase` |
| `upgrade` | 买下工艺或专谱（`rank`：该牌型的研读等级） | `finishPurchase` |
| `tutorial_complete` | 第一次按顺序打出开卷三字 | `tutorialComplete`，由 `play` 调用 |

每条事件都带 `session.ts` 中 `eventValues()` 的字段：`ruleset`、`level`（席号 1～24）、`stage`、`encounterId`、`seat`、`seconds`（在斗诗案上实际游玩的真实秒数）、`score` 和 `target`。`wing.emitEvent` 在一席分出胜负时发出 `win` 或 `fail`，封卷时发出 `milestone`。

## 用到的新能力

每一条都能在游戏里看到，也都可以单独抄走。

- **铺满屏幕**：`main.ts` 用 `fit: 'expand'` 去掉长屏手机上下的黑边，`scenes/stand.ts` 的 `deskPlaces` 把多出的高度分给预计分、印匣、诗位和手笺，按钮贴着屏幕下沿；`seals`、`draft`、`rack` 是各横带往下挪多少，`fullGrowth` 是高出多少才算完全展开。
- **算式分三色**：`scenes/ink-words.ts` 的 `sumInks` 把「25 × 8 = 200」拆成几段 `textRuns`，底分青色、倍率朱色、得分金色，从案面、计分到收稿和卷末都一样；深底用 `lamplit`，纸面用 `onPaper`，改这两行全游戏一起变。
- **说明里的关键词变色**：同一文件的 `tint` 给诗印、牌型和工艺的说明上色，加底分的词是青色，加倍率的是朱色，季节取 `seasons` 表里的颜色；想突出别的词，在 `kinds` 里加一行即可，数据表里的句子不用改。
- **打开纸窗时背后虚化**：`scenes/depth.ts` 给整个画面加 `renderEffect` 的 `blurRadius`，让人先看纸上的字；`softness` 调虚化程度，取 0 到 8 的整数。场景里原有的光这时先收起，因为效果里再套效果要多占一整屏的显存。
- **用素材当界面皮肤**：笺谱、装池台、账目和各种详情都由 `createSkinUi` 搭成（`scenes/paper-ui.ts`），纸就是素材槽 `panel-border`，`slices` 保住四角的花纹、拉成任意大小；换图即换肤。
- **会滚动的目录**：`scenes/folio.ts` 把十二种牌型和三十枚印做成 `ui.list`，手指拖、滚轮和方向键都能翻，只建看得见的几行；一行长什么样写在 `scenes/paper-ui.ts` 的 `formRow`、`sealRow`，行高改里面的 `natural`。
- **纸窗有进有出**：`scenes/windows.ts` 用皮肤的 `popups` 开合，点窗外、Esc 和手柄 B 都能收起，方向键在按钮间走；`away` 里是缩放、位移和秒数。
- **一团灯光**：`scenes/lamp-light.ts` 的 `lampLight` 用一次径向渐变画出开卷的灯、预计分旁的光和落印时的亮光，不用叠很多圈半透明圆；半径随意，`strength` 调亮度。
- **飘字和标题带描边**：`game.text` 的 `stroke` 让分数压在纸、木头和窗景上都看得清；宽度由 `scenes/lamp-light.ts` 的 `rim` 按字号算出，`share` 越大越粗，结果保持 0.25 的倍数，有些小数会让那段字画不出来。
- **电脑两侧的背景**：`scenes/backdrop.ts` 在一页的两边铺同一张窗景并虚化，窗口多宽都不露黑边；`shade` 那段渐变决定两侧有多暗。
- **静止的布景**：`scenes/art-slots.ts` 的 `viewArt`、`deskArt` 用 `game.image` 放窗景和木案。`slot2d` 的图会像人一样呼吸，适合主人和诗印，铺满屏幕的画就会露边。
- **给图换一种颜色**：计分时晕开的墨是 `fx-ink` 这张图，`scenes/score-show.ts` 的 `wetInk` 用 `createSharedMaterial2D` 只取它的形状、另给颜色，铺到满屏边缘也平滑；`light` 填线性的红绿蓝，数越小越黑。
- **线条画没有锯齿**：预计分旁的鹤和花枝由 `scenes/pen.ts` 的 `fine` 加上 `graphics.smoothing`，斜线和弧线不再像台阶；`edge` 是边缘淡出的宽度，半个单位约等于手机上的一个像素。平滑边的三角形多四倍，一闪而过的花瓣和火星就不用。
- **放大、倾斜也平滑的图**：自己用 `new Bitmap` 放的图和位图数字默认取最近的一个点，放大或倾斜后边缘像台阶；把 `scenes/pen.ts` 的 `soft` 交给它的 `sharedMaterial` 就平滑，手笺和跳动的大分数都这样用。`game.image` 本来就平滑，像素风的图不要用它。

`game.reducedMotion` 打开时，纸窗只淡入淡出，墨晕更淡，飘字不弹不升，落印不闪光。

## 用到的引擎功能

| API | 用途 | 位置 |
| --- | --- | --- |
| `NineSliceBitmap`（`@egret/2d`） | 可拉伸的花笺：每个画面一张纸边纹理（`slip-border`，槽空着时改用在画布上画的 32 像素纸边），按 14 像素护角（自画纸边为 7）切开，拉伸到每张笺；每一条 `folio` 诗页纸（收稿页与诗卷、计分演出里燃起的诗句、搁笔页）护角 16 × 12 | `scenes/desk-paper.ts` 的 `paperBacking`；`scenes/desk-art.ts` 的 `slip`；`scenes/chapter-paper.ts` 的 `folioStrip` |
| `createSkinUi`（`@egret/2d`）的 `popups`、`list`、`button`、`label`、`shape`、`picture` | 纸窗、可滚动的目录、漆面按钮、带彩色分段的文字 | `scenes/windows.ts`、`scenes/paper-ui.ts`、`scenes/folio.ts`、`scenes/shop-sheets.ts`、`scenes/mounting-bench.ts` |
| `parseBitmapFont`、`createBitmapText`（`@egret/engine/bitmapfont`） | 跳动的大号分数：取自 `score-glyphs` 的十三个 48×68 字形；每拍只换字串，并缩放到 218 单位以内，数字滚动，承载节点从 1.15 倍弹回 | `scenes/score-show.ts` 的 `prepareScoreShow`、`setDigits` |
| `renderEffect` 的 `blurRadius`、`glow`、`outline` | 纸窗后面和宽窗口两侧的虚化；当前拍的笺或印发金光，下一拍再交给下一个对象，同一时刻只亮一个；诗句的金边。选中的笺用画出来的金框，不占一帧里有限的效果数 | `scenes/depth.ts`、`scenes/backdrop.ts`；`scenes/score-show.ts` 的 `strike`；`scenes/poem-scroll.ts`；`scenes/table.ts` 的 `frame` |
| `game.pointer.over`、画布的 `pointermove`、`game.tween` | 桌面悬停：鼠标或手写笔停在笺或印上时，它抬高 8 单位、向外倾斜 3°，手笺栏上方一行显示它的季节、号数和工艺，或印的效果 | `scenes/table.ts` 的 `pose`、`describePiece`、`update` |
| `game.gestures`（`drag`、`hold`） | 把笺拖到笺上、印拖到印上即调整手序或印序；把笺拖到诗位上即放进句子；长按打开详情；小铺的印匣同样可拖 | `scenes/table.ts` 的 `input`、`placeDraft`；`scenes/print-shop.ts`；`rules.ts` 的 `moveCard`、`moveSeal` |
| `game.engine.captureSharedFrame`、`createSharedWebGL2Host`（`requestReadback`、`renderSharedFrameWithLayers`）、`game.browser.textureFromPixels` | 用渲染纹理缓存画好的花笺：每张笺面（原画、汉字、号数、季名、工艺色带）按键只排一次，以两倍尺寸截取，旁边再截一张不带字的底样，交给常驻的 WebGL2 图层宿主烘焙并读回；只有每一行字相对底样都确有笔画时才采用这张纹理，此后这张笺在手笺、句稿和范例里的每一处都共用它，直到工艺、语言或原画改变 | `scenes/desk-art.ts` 的 `slip`；`scenes/desk-paper.ts` 的 `cacheFace`；`scenes/face-renderer.ts` 的 `renderFace` |
| `createParticleEmitter`（`@egret/engine/particles`） | 四个发射器，各至多 100 个粒子：金箔（`fx-gold`）和火星（`fx-ember`）以加色混合上飘，朱砂（`fx-cinnabar`）和墨点（`fx-ink`）下落。在演出的 update 中推进，随演出一起释放；图片解码前以 `game.burst` 代替；减少动态效果时不发射 | `scenes/score-show.ts` 的 `emitters`、`burst` |
| `renderEffect.alphaMask`、`mask` | 墨迹转场：一层四成浓度的墨铺在舞台上，以 `fx-ink` 为遮罩从中心晕开，场景在墨下切换，再收回中心（单程 0.23 秒，自动试玩 0.16 秒）；计分演出里目标纸条被烧掉的缺口 | `session.ts` 的 `navigate`；`scenes/score-show.ts` 的 `scorch` |
| `createSharedMaterial2D`、`Bitmap.sharedMaterial`（`@egret/2d`） | 计分时晕开的墨：`fx-ink` 的形状，另给一种深墨色；倾斜的笺和跳动的大分数边缘平滑 | `scenes/score-show.ts` 的 `wetInk`；`scenes/pen.ts` 的 `soft` |
| `clipRect` | 封卷页上八张折页的小窗；诗句从左到右展开；远景和木案露出屏幕的部分 | `scenes/screens.ts` 的 `boundLeaves`；`scenes/score-show.ts` 的 `revealPoem`；`scenes/backdrop.ts`；`scenes/table.ts` 的 `stand` |
| `@egret/engine/ui/semantics` | 未使用：控件经 `game.onTap(…, {name})` 和 Wing 的按钮命名，诗位用 `wing.tag` 标注 | `scenes/names.ts`；`scenes/table.ts` |
| `speechSynthesis` | 主人的台词：语音槽有录音时由 `wing.say` 播放；否则用当前语言的本地发声人，按台词音量念出台词和示句里的字；没有发声人时，示句的各张笺按号数奏出琴音 | `scenes/table.ts` 的 `recite` |
| `wingPlay`（`@egret/wing/runtime`） | 舞台、铺满屏幕（`fit`、`wholeWindow`、`orientation`、`pixelRatio`）、窗口变化时的 `arrange`、背景、暂停键、`setup`、`update` | `main.ts` |
| `wing.scenes` | 六个画面，标题带 `front` | `scenes/screens.ts`、`scenes/table.ts`、`scenes/journal.ts`、`main.ts` |
| `wing.table`、`wing.tune` | 表格与滑杆 | `data.ts`、`tuning.ts` |
| `wing.text`、`wing.language`、`wing.settings.onChange` | 双语；按语言切换署名 | 各画面、`words.ts`、`catalog-setup.ts` |
| `wing.progress`、`wing.save` | 带版本的存档；记录和教学标记 | `session.ts`、`scenes/screens.ts`、`scenes/table.ts` |
| `wing.ui.theme`、`wing.ui.button`、`wing.ui.toast`、`wing.ui.tokens`、`game.show`、`game.confirm` | 设计令牌、按角色区分的按钮、原因提示、重排 Wing 的各页和确认框 | `main.ts`、`scenes/shell-layout.ts`、各画面 |
| `wing.pause`、`wing.settings`、`wing.credits` | 暂停菜单与「存卷回开卷」、设置、音量与减少动态效果、制作人员 | `main.ts`、`scenes/screens.ts`、`scene-music.ts`、各画面 |
| `wing.slot2d`、`wing.asset`、`wing.act`、`wing.say`、`wing.tag` | 带同类兜底的可替换图片、主人的动作、语音台词、诗位 | `scenes/art-slots.ts`、各画面 |
| `wing.juice.popup`、`wing.juice.squash`、`wing.emitEvent`、`wing.state`、`wing.autoplay` | 飘字、挤压、事件、逐帧状态、自动试玩 | `scenes/score-show.ts`、`scenes/print-shop.ts`、`session.ts`、`main.ts`、`autoplay.ts` |
| `wing.commercial.track` | 统计 | `session.ts` |
| `game.keys`、`game.onTap`、`game.hints` | 输入；首席的选笺提示 | 各画面 |
| `game.tween`、`after`、`burst`、`shake`、`hitStop`、`flash` | 动效与反馈 | 各画面 |
| `game.sfx`、`game.music`、HTML `Audio` | 20 个带音高的合成音效；录制配乐及其生成兜底 | `sound.ts`、`scene-music.ts` |
| `game.browser.loadTexture`、`textureFromCanvas`、`Bitmap`、`game.engine.createScope`、`game.scope.use` | 画面挂载前先解码图片、自画纸边、归画面所有的纹理租约、清理 | `scenes/desk-paper.ts`、`scenes/table.ts`、`scenes/print-shop.ts`、`scenes/score-show.ts`、`main.ts` |
| `game.reducedMotion`、`game.timeScale` | 减少动态效果、自动试玩的速度 | 各画面、`autoplay.ts`、`main.ts` |
| `game.sprite`、`text`、`rect`、Graphics | 绘制 | 各画面 |

## 制作过程

《灯痕诗社》在 Egret Wing 工作室中由 AI 智能体制作，即在本机运行的 OpenAI Codex CLI（见 `wing.project.json` 的 `synthesizedBy`）。它依据一份第一方需求说明（保存在 `wing.project.json` 的 `brief` 字段），基于 Egret Engine 7.0.6 和 `tabletop` 骨架，用时约 220 分钟。智能体编写了中文设计文档（`design.zh-CN.md`，`design.md` 为其英文版）和八个里程碑的计划（`plan.json`，在 `wing.project.json` 中均已标记完成）。每个里程碑之后，Wing 对照引擎的类型声明检查代码、运行规则测试，并在浏览器中试玩（截图在 `.wing/shots/`）；随后由同一个智能体进行了一轮独立复核。最后一步，Wing 没能把做好的游戏移到正式位置：智能体自己启动的一个本地舞台服务器一直没有关闭，在 Windows 上占住了游戏文件夹。Claude Code（Anthropic）停掉了这个进程，用做好的副本完成了挂载；Wing 随后也做了修改，此类文件锁不再导致已完成的游戏失败。之后，同一个智能体又在 Wing 工作室中做了三轮打磨，三轮的需求均由 Claude Code 撰写：按模板标准整理（内容数据化、商店页、统计事件、署名）；界面层级（设计令牌、每个画面一个主操作、手机尺寸），第一次尝试时智能体进程崩溃，于是重跑了一遍；以及根据对代码、数据、测试和文档的独立复核所做的最后一轮（难度曲线、每一席的晕墨门槛、墨迹转场、措辞、删除开发期遗留的存档迁移、表格外键检查）。代码、设计、测试、商店页和图片均由智能体完成，图片由它绘制，音乐和音效由它合成。Claude Code 把风格板压缩成 JPEG（`assets/style.jpg`），并撰写了本导读和设计文档的英文版。发布前，Claude Code（Anthropic）又根据一轮独立复核做了修正：标题先校验存档再读取；译文在绘制前先量好尺寸，英文不再溢出花笺、印石和标题栏；弃牌、末手和专谱在同一种语言里各只用一个叫法；花笺、诗页纸和六段配乐改存为 JPEG 和 MP3，其余图片缩到约为显示尺寸的两倍，主人立绘、背景、案面和诗页纸条不再被拉伸；`assets/` 从约 18.9 MB 减到约 8.0 MB。代码、美术和文字与 Egret Wing 的其余部分一样，采用 Apache-2.0 许可。
