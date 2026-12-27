# 一灯缀夜 · Egret Wing 模板

**借影上檐**

点绣带左右两端换角，戏单上的小白鹭会跟着台上影人一同亮相。也可以点两旁的影人，或用左右方向键。

在晾签巷跳过第一道台阶，继续向右。跑到高帘下，见金线探向肩钉，朝右点「闪」（键盘 L、手柄右肩键）。绷紧的线会把影人挑过檐口，松线后往前走收下灯芯。途中按跳或向下可脱线。仍能用二段跳上檐，低处的暗口依旧从脚下进入。

**从选角到第一场交手**

原有皮影刻纹、暖色幕布、戏台和七段场景音乐全部保留。点两旁的影人换角，操纵杆跟着影人移动，选中的角色稍一欠身再立定。点「开演」，左手向右推，右手点「跳」，靠近第一位对手后依次点轻、轻、重。收招提示放在上方，脚下的落点始终可见。

人物轮廓和雕花由原图决定。灯下浮尘和换角动作在减少动态效果时关闭。纸屑只在空中借力或命中时掠过，不参与碰撞判定。灯光是一片加在布上的径向渐变，边缘完全透明，灯摆时只移动光斑本身。脚步、落地和换角使用短促的木板与纸响。

《一灯缀夜》（A Stitch of Light）是一款横屏 2D 皮影动作闯关游戏。整个世界是一出演在灯照白布上的皮影戏：玩家从灯脚班的三位皮影侠客中挑一位登台，跑、二段跳、折袖闪身，用轻重交替的连击打过一场场由固定瓦片地图搭成的幕景，在每场尽头挑起幕穗；另两位侠客只在灯能蓄满、放出合击大招时登场。每一幕的最后一场由首领用提线拴住幕穗，首领血量降到一半时换成第二形态，布后的油灯同时被风吹得摇晃。梭台、压花板和风口闸挡在路上，每场都有一道暗帘通向第三枚灯芯，每次过关按用时、受伤和拾芯评一到三星，剧团的最佳星数解锁六项被动天赋。按文件清点：3 幕各 3 场（62 到 90 列、18 行的瓦片地图）、3 位侠客与 3 种合击大招、6 种敌偶、3 位首领（各有两形四招，共 12 招）、3 类机关（共摆放梭台 5 座、压花板 5 块、风口闸 5 道）、9 条暗线、27 枚灯芯、27 颗星、6 项天赋、20 张内容表、73 个图片槽、7 首配乐、24 个音效、6 句双语声口，以及 `plan.json` 中的 15 个系统。舞台为 960×540 横屏，支持触屏、键盘和手柄。

## 高光时刻

`wing.project.json` 的需求说明写明了两个时刻，并要求自动试玩里也能看到：首领血量过半时，幕布后的油灯被风吹得摇晃，所有影子随灯光拉长、倾斜、晃动，首领换成第二形态；侠客放大招时，三位侠客的剪影一起从幕布外跃入合击，留下一道发光的剪纸轨迹，敌人被打碎成纸屑飘落。

- **半灯翻相。** 每一幕的最后一场是一座竞技台，由首领（鼓囊守、折染婆或缄天匠）用提线拴住幕穗。无论哪一击把它打过半血，伤害都恰好停在一半。接下来 0.95 秒首领不受伤，它的预兆和飞弹全部撤销，布后悬着的油灯被风吹出去、摆回来、再摆出去，最后留下一点微摆。布上所有影子（领演、每具纸偶和它的操杆、幕穗、灯签、灯芯、压花板，以及瓦片地图的长条台棱）都随灯拉长、倾斜；首领侧身收窄，翻成张开的第二形态，第二名缚线卒落到它身旁，配乐在一拍留白处切进二形曲。
- **三影合剪。** 灯能恰好满格时，合剪键扣掉 100 点。舞台暗下来，领演自己的纸偶从原地隐去，三道剪影（另两位侠客，最后是领演）从左幕、右幕和画框上方跃入，沿领演招式的织纹路线交错，在 0.28、0.49、0.70 秒三次命中，穿透盾牌。领演的剪纸轨迹在打击处展开，带描边和发光；被它击败的每具纸偶都碎成自己花色的纸屑飘落。施放者在 0.72 秒前不受伤，1.10 秒时领演回到原位。

| 环节 | 位置与时机 |
| --- | --- |
| 进入竞技台 | 领演越过本场的 `arena.entryX` 时，`enterArena`（`src/boss.ts`）开战：首领站到 `arena.spawn`，第一名缚线戳签卒在 `firstPeg` 松开，`bossEntry` 换上 `boss-first` 配乐。首领未败时幕穗挑不起来（`src/rules.ts` 的 `step`） |
| 半血门槛 | `damageBoss`（`src/boss.ts`）是挥击和合击每一拍共用的唯一入口。一形时它最多扣到 `hp − ceil(hp × threshold)`，所以任何一击都停在半血（鼓囊守 200 血中的 100）。到半血时设 `phase` 为 2、`intent: 'flip'`、`clock` 为 `flipTime`（0.95 秒），清掉籽弹和风纹，在领演一侧相距 `secondPegOffset` 处落下第二名缚线卒，并发出 `bossFlip`。换形期间 `damageBoss` 返回 0，`advanceAttack` 跳过首领；之后 `advanceBoss` 调用 `warn` 起第二形态的第一招 |
| 摆角 | `lampMotion`（`src/lamp-motion.ts`）由首领行的 `lamp` 给出唯一一个角度：在 `flipTime` 的 0.16、0.39、0.59、0.78 处取关键帧（`peak` 的 1、−0.83、0.57、−0.38），按余弦缓动，之后是 `residual × sin(5.8 t)` 的微摆。影子的 `stretch` 和 `tilt` 随角度变化。鼓囊守摆 13°，影长 1.65 倍，倾斜 19°，微摆 3°；折染婆为 16°、1.72 倍、22°、3.5°；缄天匠为 18°、1.85 倍、25°、4° |
| 油灯 | `hangLamp`（`src/scenes/lamp.ts`），只在有竞技台的幕景里搭建：挂在 (672, −8) 吊架上的 `oil-lamp` 槽随角度转动，灯盘反向转动角度的 0.27，油面反光反向转动 0.7；布面上一层紫色暗幕随倾斜加深（透明度 0.035 到 0.225）；加在布上的暖光随角度移动（`lamp.ts:71–72`） |
| 所有影子 | `cast`（`lamp.ts`）按同名槽位的 `shadowParts` 行从 `shadow-atlas` 裁出剪影，挂在逐帧采样的脚点上：领演（`src/scenes/level.ts`），每个敌偶、缚线卒、首领的两种形态及其风纹（`src/scenes/drum.ts`），幕穗、灯签、暗帘、灯芯、带操杆的压花板和风口闸（`src/scenes/stage-world.ts`）；每一段外露的瓦片还各加一条暗色长影。`update` 把每道影子的纵向缩放设为 0.80 × `stretch`，横斜设为 −13° + `tilt`，透明度设为 0.36 + 0.24 × 当前倾斜占满幅的比例 |
| 第二形态 | `drumScene`（`src/scenes/drum.ts`）把两种形态都挂成槽位演员（`boss-<id>` 和 `boss-<id>-open`），各按首领的 `rigs` 行切成六个关节。换形期间纸偶侧身收窄（`turn.scaleX`，最窄到 0.12），在 `flipTime` 的 44% 处张开形态替换第一形态；张开形态带 `outline`，转身层带 `glow`（`renderEffect`）。首领名牌先显示该行的 `turnZh`（「风掀鼓翼」），之后显示新招式的名字 |
| 声音与配乐 | `src/scenes/level.ts` 的 `feedback`：`bossFlip` 时播放 `wind`，换上 `boss-second` 配乐（`src/audio.ts` 的 `music` 不做淡入，直接从它留白的第一拍开始），并迸出 15 粒火星；经 `wing.emitEvent` 发出节点 `<boss>-flip` |
| 支付合剪 | `startUltimate`（`src/ultimate.ts`）只响应合剪键新的一次按下（`ultimateHeld`），且灯能必须等于招式的 `cost`（100）：只扣一次，把施放点钉在领演的脚点和朝向上，并设置 `lastUltimateId`。施放期间 `step` 既不移动领演，也不出新的挥击 |
| 三拍命中 | `advanceUltimate`（`src/ultimate.ts`）在 `pulses[].at`（0.28、0.49、0.70 秒）命中钉住的脚点前后 `front`、`back`、高 `height` 范围内所有存活的敌偶和首领，不做盾牌判定；`hurt`（`src/rules.ts`）在 `guardEnd`（0.72 秒）之前忽略伤害，施放在 `duration`（1.10 秒）结束。每次命中发出 `trioHit`，每次击败发出 `trioShred` |
| 跃入 | `trioScene`（`src/scenes/trio.ts`）：舞台盖上暗幕，牌子上写着招式名和领演的合剪台词。按表中顺序的前两位其他侠客，最后是领演，以摆好姿势的纸偶（`makePuppet`）出场，放大到 1.22 倍（领演 1.42 倍），从画框外招式 `entries` 指定的方向起步（左侧 x −100、右侧 x 1060、上方 y −50），在 `entryEnd`（0.22 秒）前到达各自 `weave.passes` 路线的第一个点；领演自己的纸偶和影子在此期间隐藏（`level.ts:41`、`:218`） |
| 交错与轨迹 | 0.22 到 0.72 秒，每道剪影沿路线的后两个点带弧度飞过，逢拍分别演 `jump` 和 `attack`。`trail-<seam/seal/goose>` 槽从 20% 起在打击中心展开，按 `weave.tilt` 倾斜，剪纸带 `outline`，承托它的飘带带 `glow`（`trio.ts:31–32`）。0.72 秒起剪影离场，领演落回脚点 |
| 纸屑 | `trioShred` 时，`shred`（`stage-world.ts:200–212`）在 `confetti` 纹理上迸发一个粒子发射器，按敌偶的 `paperInk` 着色（首领用它缚线卒的颜色）：18 片纸屑，寿命 1.04 到 1.32 秒，受重力下落。纸偶演 `die`，并播放 `shred` |
| 声口与命中 | `callLine` 播放领演的 `voice-<id>-trio` 台词并配 `trio` 音效；每一拍的伤害数字由 `leap`（`src/scenes/stage-interface.ts`）弹出，第三拍另加震屏和命中停顿 |
| 上报 | `bossPhase`、`bossHp`、`bossIntent`、`bossMoveId`、`bossPhaseAge`、`lastUltimateId`、`ultimateAge` 和 `ultimatePulse` 经 `wing.state` 上报 |

**减少动态效果。** `game.reducedMotion` 打开时（来自 Wing 的「减少晃动和闪光」或系统偏好），`lampMotion` 在整个换形期间把灯定在峰值角度，半血于是用一道固定的长影表示，灯盘和反光保持不动；首领不侧身收窄，滚圈不旋转，鼓翼不扇动。合击时三道剪影停在各自路线的固定点上，只变换身段，轨迹一出现就是原尺寸，暗幕更淡（0.52，而不是 0.93），纸屑由 18 片缓落的 6 片代替（`src/ultimate.ts` 的 `trioMotion`）。火星、扬尘、震屏、命中停顿、收场闪屏、推镜和受击闪白都省去；预兆、数字和轮廓保留。

**自动试玩。** Wing 自行游玩（`wing.autoplay`）时，`driveMenus`（`src/menu-autoplay.ts`）经 `menuControl` 按下与玩家相同的操作：标题停 0.55 秒后进幕表，再过 0.30 秒进入下一处开放的幕景。首次过关后它看一次天赋谱，之后每场开演前都用幕表上的换角按钮换一位领演，三位侠客轮流登台。台上由 `steer`（`src/autoplay.ts`）给出与按键相同的 `Input`，每一步一个动作；`previewPacing(…, true)` 设定 `src/scenes/level.ts` 固定步循环的播放速度：首次首领翻相之前 32 倍，之后 84 倍；第一次出现的看点切回 1 倍（晾签巷第一次空中跳、缺口蛾和爆穗团的第一次预兆、翻花桥第一次折袖、合击及其碎纸）；第一次合击入场用 0.25 倍，第一次灯摆和第一次乘梭用 0.5 倍。在晾签巷，穗针蓄满灯能，对一具存活的纸偶放出合击；在鼓腹门，`steer` 先用连击把鼓囊守压过半血，等双耳拍打完，走到第二名缚线卒跟前再放合击。按这些规则，`tests/trio-showcase.test.ts` 输出第一幕的数据：第一次合击在呈现时间 1.77 秒时发动，入场在画面上停留 0.87 秒；第一次翻相在 8.0 秒，灯摆持续 1.9 秒；整个第一幕用时 10.4 秒。自动试玩存入 `preview` 存档位，一直演到终幕。

## 试玩与克隆

点一旁的纸偶，等它走到台前，再点「开演」两个字。初到晾签巷，试着跳一下，看跃起的是不是刚才选的领演。

| 操作 | 触屏 | 键盘 | 手柄 |
| --- | --- | --- | --- |
| 跑、转身 | 左下角摇杆（死区 0.18） | A D 或 ← → | 左摇杆或十字键 |
| 跳、二段跳 | 右下角最大的金色「跳」键；空中松开再按 | W、↑ 或空格 | A |
| 穿过单向板 | 摇杆向下加「跳」 | S 或 ↓ 加跳 | 下加 A |
| 轻击、重击 | 「轻」「重」 | J、K | X、Y |
| 闪身 | 「闪」 | L 或 Shift | RB |
| 合剪 | 「合剪」，灯能未满时显示百分比 | I 或 U | LB |
| 暂停 | 右上角「暂停」 | Esc | Start |
| 菜单 | 点纸偶、幕签或按钮 | ← →（幕表上另有 ↑ ↓）选择，回车或空格确认，Esc 或退格返回，Tab 在底部按钮间移动 | 十字键、A、B；RB 和 LB 在按钮间移动 |
| 快捷键 | | 标题上 M 幕表、G 设置、C 制作人员；幕表上 T 天赋谱、H 换领演；结算上 R 重演、T 天赋谱 | 标题上 Y 幕表、Start 设置、X 制作人员；幕表上 Y 天赋谱、X 换领演；结算上 X 重演、Y 天赋谱 |

标题就是选角的台口：三具纸偶在亮布前候场，选中的一位站在前面，旁边是它的气血、身法、合击招式和登台台词，左侧写着第一场的名字和目标（「第一幕 · 晾签巷」「沿布向右，挑起幕穗」）。「开演」用选中的侠客打开晾签巷；有存档且选中的正是存档里的领演时，按钮变为「续演」，回到存档的幕景或它的结算页。底栏是「幕表」「设置」「制作人员」。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」三个按钮。克隆会生成一个属于你的项目，模板本身保持不变。本作基于 `levels` 骨架制作（见 `wing.project.json` 的 `skeleton`），那里还写有 `"exampleOf": "levels"`：新游戏从这个骨架起步、且需求读出的类型与本作最接近时，Wing 会把本模板的 `src/`、`tests/`、两种语言的设计文档、`plan.json`、`tables.json`、`release.json` 和本导读交给智能体作为范例。`levels` 骨架有好几个范例模板，Wing 按从新游戏需求里读出的类型，对照每个模板自己的类型（`gameGenre`，本作为 `side-scroller`，以及从它的需求读出的类型）来挑选：平台跳跃类读本作，物理弹射类读《一响千门》，解谜类读《潮光显影》。

## 用到的新能力

下面每一条都能搬进自己的游戏。改动里面的数值，画面马上看得出差别。

- **铺满长屏。** `src/main.ts` 写 `fit: 'expand'`，960 × 540 的设计区留在正中，两侧多出来的地方也归戏台；贴边的东西在 `src/scenes/screen-fit.ts` 的 `onScreen(() => …)` 里按 `safeEdges` 摆放，转屏、改窗口后自己回到边上，要改边距就改这些回调里的数。
- **远景退后一步。** `src/scenes/stage-world.ts` 给整组远景一个 `blurRadius`，影人和台面就从布景里站了出来；`farBlur` 现在是 2，可取 0 到 8 的整数，越大越远。
- **影人边缘透光。** 灯在布后，皮影四周会漏光：`src/scenes/chrome.ts` 的 `rim` 是一个 `glow`，套在装着全部影人的那一层上，一层只算一份滤镜；`blur` 管光有多宽，`strength` 管有多亮。
- **灯光用渐变，不叠半透明圆。** `chrome.ts` 的 `lampLight` 画一片径向渐变，用 `blendMode = 'add'` 加在布上，照到的地方真的变亮，标题的油灯、每枚灯芯和灯满时的「合剪」键都用它；`across`、`down` 是光斑的半宽和半高，`strength` 是中心亮度。布本身是浅黄的，再加黄光会发柠檬色，所以照满整幅布的灯取偏红的 `lampColor`，中心才是暖白。
- **字带深边。** `chrome.ts` 的 `edgeOf` 给浅色字加深色描边，压在画上也读得清；原生安装包画描边、不画投影，所以不靠 `shadow`。描边宽取字号的 8%，限制在 2 到 4 之间，并取 0.5 的整数倍。
- **伤害数字弹出来。** `src/scenes/stage-interface.ts` 的 `leap` 让带边的数字弹起、放大、淡走；字号、上升高度是 `size` 和 `rise`，减少晃动和闪光时只上升、不缩放。
- **一句话里只亮要紧的数。** `chrome.ts` 的 `told` 用 `textRuns` 给用语表里填进 `{n}` 的值换色加粗，中英文语序不同也不必拆句；天赋谱「12 → 14」的新值另用朱红和 30 号字（`src/scenes/screens.ts`）。
- **幕表是能滚动的列表。** `src/scenes/scene-cards.ts` 用 `createSkinUi` 做卡片和滚动区，只为看得见的场次建卡片，选中、按下、未开放各有样子；加一场只要在 `levels` 加一行，卡片大小和每行几张是文件开头的 `wide`、`high`、`columns`。
- **大图轮着用。** 原生安装包里，同时留着的图片合计最多 48 MiB，每个像素算 4 字节。`src/scenes/curtain-art.ts` 的 `changeSet` 换幕时先撤下旧布景，再取下一幕的；`smallPrint` 把幕表上的九张图逐张读进来，缩成卡片大小，随即放掉原图，合计约 3 MiB。`smallWide`、`smallHigh` 是小图的像素数，越大越清楚，也越占内存。
- **弹窗打开时，身后的戏台失焦。** `src/scenes/shell-layout.ts` 的 `soften` 给舞台和读数各加 `blurRadius: 5`，关上就撤掉；同一文件的 `lacquer` 是按钮、开关和面板的颜色。
- **漆牌和血条。** `chrome.ts` 的 `board` 画渐变漆牌，`gauge` 用 `mask` 裁出条的长短，两端圆角不会被压扁，`notice` 是跟着字数变宽、自己离场的短提示；会变的读数写 `retainLastText: true`，换数字时不会空一下。
- **滤镜要省着用。** 原生安装包一帧最多画 8 个带滤镜的节点，网页 32 个；这里平时用 2 个，首领登场或放绝招时 4 个，最多 5 个。滤镜套在一层上，不要套在每个影人上，去掉滤镜时画面也要站得住。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：在 960×540 上调用 `wingPlay`，带暂停键，WebGL2 用硬件采样和单页合批；`fitShellControls` 与 `wing.ui.theme`；只做一次的：`prepareContent`、`loadData`、解码标题和侠客原画（`prepareCurtain`）、`wing.progress.configure({version: 1})`、读回 `auto` 存档（自动试玩不读）；然后是 `setupAudio`、注册画面、进入 `title`，舞台图片在后台预热。每帧：`wing.scenes.step`、自动试玩的菜单驱动，以及带 `report()`、`scene`、`phase` 和 `outcome` 的 `wing.state` |
| `src/stage.ts` | `W`、`H`（960、540） |
| `src/content.ts` | `prepareContent`（导出包内嵌的启动数据、Wing 实时预览中的 `boot.json`，或随附的 `tables.json` 与 `tuning.json`；每张表都经 `wing.table` 登记为回退数据）、`rows`、`tune` |
| `src/data.ts` | 各行的类型；`content`；`loadTables`（为各表建索引，从幕景行取出评星和暗线，读出跳跃初速；检查首领招式编排、大招时序、幕的布景、评星目标、网格、敌偶、灯芯、暗线和机关）；`loadData`；查询函数 `actOf`、`actLabel`、`heroOf`、`bossOf`、`bossMoveOf`、`ultimateOf`、`enemyOf`、`strikeOf`；`gridQuery` |
| `src/state.ts` | `GameState`：剧团账本和台上这一次尝试放在同一个对象里；`startRun`、`selectHero`、`currentLevel`、`snapshot`、`restore`（存档校验；旧 `revision` 从关头重开）、`report` |
| `src/rules.ts` | `step(state, input, query)`，一个固定步：合击、移动、挥击、安全落脚、坠落、最远列、竞技台、出招（`advanceAttack`）、合击各拍、敌偶（`advanceFoe`）、籽弹、首领、压花板、风牙、拾取与暗线（`collect`）、灯签和幕穗；`hurt`；`Input`、`FrameEvent` |
| `src/movement.ts` | `DT`（1/60 秒）；`movePlayer`（加速、土狼时间、跳跃缓冲、二段跳、下穿、闪身、梭台承载与落台、舞台边距）、`moveBody`（以脚点为原点的包围盒对瓦片的扫掠碰撞）、`floorAhead`、`shuttleAt`、`toward` |
| `src/opponents.ts` | `mothTactics`、`tasselTactics`、`seedTactics`、`foldTactics`、`meetsShield`、`advanceProjectiles` |
| `src/boss.ts` | `enterArena`、`damageBoss`（半血门槛）、`advanceBoss`（预兆、有效、收势，以及双拍招式的第二拍）、风纹与折回染、`validBossSnapshot` |
| `src/ultimate.ts` | `startUltimate`、`advanceUltimate`、`trioMotion` |
| `src/press.ts` | `pressAt`：按幕景时钟算出压花板的相位和高度 |
| `src/wind.ts` | `ventAt`、`inVent`、`ventDrift`：风口闸的相位、风道和推力 |
| `src/lamp-motion.ts` | `lampMotion`：灯的角度以及影子的拉长和倾斜 |
| `src/ratings.ts` | `recordVictory`、`bestStarsTotal`、`ResultRating` |
| `src/talents.ts` | `talentStats`、`unlockedTalentCount` |
| `src/action-edges.ts` | `actionEdges`：在显示帧和 60 Hz 规则步之间保持按下与松开的顺序 |
| `src/autoplay.ts` | `steer`（自动试玩和测试共用的策略）、`previewPacing`（自动试玩的播放速度） |
| `src/menu-autoplay.ts` | `driveMenus`：自动试玩经 `menuControl` 在菜单上按键 |
| `src/audio.ts` | `setupAudio`（音效配方、带音乐与人声两条总线的引擎混音器、暂停时挂起）、`music`、`stageSounds`、`callLine`（在人声总线上播放随附录音）、`entranceCaption` |
| `src/voice.ts` | `callLine`（人声槽里的录音、设备本地语音或随附录音；字幕始终显示）、`cutLine`、`checkVoiceVolume` |
| `src/credits.ts` | `bindCredits`：按当前语言显示制作人员的职责和署名 |
| `src/scenes/screens.ts` | 注册 `title`、`map`、`talents`、`result` 和 `end`；`saveGame`、`setupPause`、`menuControl`、`finaleVisible`、`openRun`、`resume`、`actionStrip`（Tab 与肩键在底部按钮上移动焦点） |
| `src/scenes/level.ts` | 注册 `level`：`openLevel` 搭建舞台、HUD、输入、纸偶、首领与合击的画面，按自动试玩的播放速度从累加器推进固定步，把事件转成反馈、统计和存档（`feedback`），并绘制（`draw`） |
| `src/scenes/stage-world.ts` | `warmStage`；`hangStage`：白布、虚化的远景、油灯暖光、影人透光、摄像机、瓦片地图、暗帘、梭台、压花板、幕穗、灯签、灯芯、风口闸、粒子发射器（纸屑、火星、碎纸）、`query`、`update` |
| `src/scenes/stage-interface.ts` | `stageInputs`（触屏摇杆、五个触屏键、经 `actionEdges` 合并的键盘与手柄、不可用原因；屏幕变化时按新的边重新安放）、`leap`（弹出的数字）、`stageHud`（领演、气血、灯能、幕名与灯芯数、教学提示，各贴屏幕的一边） |
| `src/scenes/puppets.ts` | `makePuppet`：带操杆、画出的影子和前摇标记的槽位演员；`pose` |
| `src/scenes/puppet-rig.ts` | `rigActor`：关节树及其取自 `rig-parts` 的骨片 |
| `src/scenes/dye-puppets.ts` | `dyePuppet`：缺口蛾和爆穗团，从各自原画上切出铰接部件，带俯冲描线和爆圈 |
| `src/scenes/drum.ts` | `drumScene`：三位首领（各两种形态）、缚线卒、首领名牌、招式标记（`silkMarks`、`seamerMarks`）和风纹 |
| `src/scenes/lamp.ts` | `hangLamp`：油灯、暗幕、投影层和 `cast` |
| `src/scenes/trio.ts` | `trioScene`：合击的暗幕、牌子、剪影和轨迹 |
| `src/scenes/vent.ts` | `hangVent`：风口闸的箭头、风纹、叶片和碎屑 |
| `src/scenes/city.ts` | `morningCity`：终幕 |
| `src/scenes/chrome.ts` | `theme`、颜色；文字：`label`、`passage`（自动换行）、`told`（突出填进去的值）、`edgeOf`（描边）、`troupeName`；底板：`board`、`band`、`gauge`、`notice`、`line`、`box`、`button`、`sidebar`；灯光：`rim`、`lampLight`；场面：`page`（装着一个画面的字和按钮的那一层）、`house`、`stage`、`puppet` |
| `src/scenes/screen-fit.ts` | `onScreen`、`arrangeScreen`、`safeEdges`、`acrossScreen`：贴边的东西怎样跟着屏幕走 |
| `src/scenes/paper-ui.ts` | `paperUi`：全局共用的一个 `createSkinUi` 和滚动条的样子 |
| `src/scenes/scene-cards.ts` | `sceneCards`：幕表的卡片和滚动列表 |
| `src/scenes/seals.ts` | `sealRow`（星印，结算页上逐枚压下） |
| `src/scenes/paper-glyph.ts` | `paperGlyph`：取 `ui-actions`、`ui-marks` 或 `missiles` 的一格 |
| `src/scenes/curtain-art.ts` | `prepareCurtain`、`changeSet`（换幕时撤下旧布景）、`curtainPrint`（槽位接上之前先画已解码的原画）、`hangPrint`（挂一张大图）、`smallPrint`（幕表用的小图）、`preparedPrint`、`printUrl`、`puppetTextureUrl` |
| `src/scenes/shell-layout.ts` | `fitShellControls`、`fitShellSheet`：按主题重排 Wing 的暂停、设置和制作人员面板，换成漆牌，打开时虚化身后的戏台 |

`game.mjs` 只导入 `src/main.ts`。`tools/render-score.mjs` 根据 `music` 各行写出 `assets/` 中的七段配乐 WAV，`tools/render-calls.mjs` 根据 `voices` 各行写出十二段离线声口，`tools/verify-release.mjs` 是一个发布检查，模板中没有其他地方调用它（见「质量标准」）。`types/` 存放引擎的类型声明，`tsconfig.json` 把导入路径映射到这里；`store/` 存放商店横幅和三张商店截图，由 `release.json` 指定，游戏本身从不加载。下文的模块路径均从 `src/` 算起。

**画面。** `title`（选角台口，带 `front` 及其 `resume`，不可暂停）经「开演」或「续演」进入 `level`，也可进入 `map`（幕表）。幕表进入选中幕景的 `level`、打开 `talents`、返回标题，九场全通后还可进入 `end`（终幕）。一场胜负已分后 0.75 秒进入 `result`；在那里「下一场」回到幕表并选中下一场，第九场的同一按钮打开 `end`，旁边是「重演」「幕表」「天赋谱」。`talents` 回到打开它的地方。暂停菜单里的「保存离台」存档并回到标题。首领场仍是 `level`，首领、油灯和合击都是其中的画面。

**状态。** 所有数据都在 `state` 这一个 `GameState` 里。账本属于剧团，每次尝试都保留：`clearedIds`、`discoveredIds`（已发现的暗线）、每场的 `bestStars`、`wickBook`（每场带回过的灯芯 ID）和 `attempt`。其余是台上这一次尝试：领演（`player`：位置、速度、气血、灯能，跳跃、闪避、挥击和无敌计时，最近的安全落脚点）、带意图和计时的 `foes`、籽弹（`projectiles`）、`boss` 及其 `windShots`、合击（`ultimate`）、时钟（`ticks`、`elapsed`）、`pickedIds`、`savedAnchorId`、`damageTaken`、`farthestColumn`、连段、`runStars`（尝试开始时冻结的最佳总星，决定天赋）和 `outcome`。`startRun` 保留账本、重置其余部分。`saveGame`（`scenes/screens.ts`）经 `wing.progress` 把 `snapshot()`，即 `{version: 1, run}`，写入存档位 `auto`（自动试玩为 `preview`）：开演时、灯签处、胜负已分时，以及「保存离台」时；保存失败时提示「灯签保存失败」。`restore` 逐项校验（账本的星数和灯芯对照表格，领演、敌偶、飞行物、合击、风闸周期和 `validBossSnapshot`），自相矛盾的存档一律拒收；所在幕景 `revision` 已变的旧存档保留账本，从该场关头重新开始。

**规则与表现。** 所有输入、自动试玩和测试都走 `rules.ts` 的 `step(state, input, query)`，一个 1/60 秒的固定步，返回这一步的事件。`stageInputs` 经 `actionEdges` 把键盘、手柄和触屏转成 `Input`，所以在两个规则步之间按下又松开的一次点击也只算一次；自动试玩的 `steer` 返回同样的 `Input`。实玩时瓦片查询来自引擎的瓦片地图（`scenes/stage-world.ts` 中经 `tileAt` 一次性读入 `query`）；测试经 `gridQuery`（`data.ts`）读同样的行。各画面读取状态摆出纸偶的身段，并把事件转成声音、粒子、数字、存档和统计（`scenes/level.ts` 的 `feedback`）。`src/` 顶层的模块除 `main.ts`、`audio.ts`（它创建引擎的浏览器混音器）和 `menu-autoplay.ts`（它驱动画面上的操作）外，都不加载引擎的值，测试可以直接导入。

**界面。** `scenes/chrome.ts` 的 `theme` 保存 `design.zh-CN.md`「界面」一节的设计令牌。`main.ts` 把它交给 `wing.ui.theme`；`fitShellControls`（`scenes/shell-layout.ts`）包装 `game.show`，用它重排 Wing 的暂停、设置和制作人员面板：注字至少 21，各行高 76，收尾的操作做成高 96 的主按钮。`label` 和 `passage` 的字号从不小于注字。

| 令牌 | 值 |
| --- | --- |
| `primary` / `onPrimary` | `0xf5c468` / `0x281b16` |
| `secondary` / `onSecondary` | `0x722f25` / `0xfff1d4` |
| `danger` / `onDanger` | `0x963f37` / `0xfff5e2` |
| `surface` / `onSurface` / `muted` | `0x251f25` / `0xfaedd2` / `0xc7b9a7` |
| `font` | 大标题 48，标题 32，正文 24，注字 21 |
| `radius`、`height` | 8；主按钮 96，次要 76，文字 76 |

每个画面只有一个主操作：

| 画面 | 主操作 | 其他 |
| --- | --- | --- |
| 标题（选角） | 「开演」，有选中领演的存档时为「续演」 | 三具纸偶、「幕表」「设置」「制作人员」 |
| 当场 | 「跳」 | 摇杆、「轻」「重」「闪」「合剪」「暂停」 |
| 幕表 | 「入关」，已通的场为「重演」 | 九处幕景、「领演 · {name}」「天赋谱」「返回」；九场全通后另有「终幕」 |
| 天赋谱 | 「返回」 | 三位侠客；某位侠客的天赋多于两项时另有「上一页」「下一页」 |
| 结算 | 「下一场」，第九场后为「终幕」，失手后为「重演」 | 「幕表」，过关后另有「重演」，「天赋谱」 |
| 终幕 | 「幕表」 | 「回台口」 |
| 暂停（Wing 的面板） | Wing 的继续按钮 | 「保存离台」、Wing 的设置 |

按钮不可用时会说明原因。幕表上，锁住的场的「入关」不可用，写明「先过上一场」，新一幕的第一场则写「先破前幕首领」。台上此刻不能动作的键会变暗，按下时提示原因：「再攒 {n} 点灯能可合剪」「闪身尚在回气」「落地后可再次闪身」「收招后可再出手」或「合剪收势后可再行动」。

## 系统

测试文件位于 `tests/`。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 挑偶登台（`heroId`） | `scenes/screens.ts` 的 `title`（`choose`、`begin`）、`openRun`；`startRun`、`selectHero`；`talentStats` | `heroes`、`ultimates`、`talents` | `casting.test.ts`、`routes-arena.test.ts` |
| 踏布行走（`farthestColumn`） | `movePlayer`、`moveBody`；`step`；`scenes/stage-world.ts` 中的瓦片地图与 `query`；摄像机 | `ruleSets.motion`、`levels.map`；`cameraLead`、`cameraTurn` 和死区滑杆 | `movement.test.ts`、`routes-campaign.test.ts` |
| 借线二跳（`jumpsRemaining`） | `movePlayer` 的跳跃分支；`actionEdges`、`stageInputs` | `jumps`；`ruleSets.motion` 的 `coyote`、`jumpBuffer`、`dropTime` | `silk-lift.test.ts` | 5 | 三位影人、高低帘口、脱线与中断、提线中存取、自动试玩经暗路通关 |
| `acrobatic-movement.test.ts`、`input-edges.test.ts` |
| 轻重合拍（`comboStep`） | `advanceAttack`、`hurt`；`scenes/level.ts` 的 `feedback` | `strikes`；`ruleSets.combat` 的 `comboWindow`、`comboLimit`、`finisherScale`、`finisherPush`；`heroes.light`、`heavy`；打击滑杆 | `combat.test.ts` |
| 敌偶攻防（`foeIntent`） | `advanceFoe`；`opponents.ts`；`makePuppet`、`dyePuppet` | `enemies`、`levels.foes` | `opponents.test.ts`、`combat-projectiles-and-shields.test.ts`、`combat-flight-and-fuses.test.ts` |
| 挑穗接幕（`clearedLevels`） | `step` 中的幕穗判定；`scenes/screens.ts` 的 `openRun`、`advanceResult` 和幕表的 `availability` | `levels.goal`、`levels.arena`、`ruleSets.stage.goalRadius` | `curtain.test.ts`、`routes-campaign.test.ts`、`routes-arena.test.ts` |
| 灯签续演（`savedAnchorId`） | `step` 中的灯签；`snapshot`、`restore`、`validBossSnapshot`；`saveGame`、`resume`、`setupPause` | `levels.anchor`、`levels.revision` | `checkpoint.test.ts`、`ratings.test.ts`、`combat-projectiles-and-shields.test.ts` |
| 折袖闪身（`dodgeCooldown`） | `movePlayer` 中的闪身；`hurt` 中的护身 | `ruleSets.dodge`；弦苇的「藏袖」 | `acrobatic-movement.test.ts`、`talents.test.ts`、`hazards-wind.test.ts` |
| 机关借道（`ridingMechanismId`） | `shuttleAt` 和 `movePlayer` 中的登梭；`pressAt`、`advancePress`；`ventAt`、`ventDrift`、`advanceVentTeeth`；`hangVent` 和 `hangStage` 中的画面 | `hazards`；`levels.shuttles`、`presses`、`vents` | `routes-shuttle.test.ts`、`hazards-press.test.ts`、`hazards-wind.test.ts` |
| 帘里藏路（`secretRouteId`） | `collect`；`hangStage` 中的暗帘；`stageHud` 中的提示 | `levels.secret` | `routes-shuttle.test.ts`、`routes-campaign.test.ts`、`ratings.test.ts` |
| 拾芯聚灯（`wicksHeld`） | `collect`；`recordVictory` 中的 `wickBook`；`stageHud` 右上角的三枚灯芯 | `pickups`、`levels.wicks` | `wicks.test.ts`、`ratings.test.ts` |
| 三影合剪（`lastUltimateId`） | `startUltimate`、`advanceUltimate`、`trioMotion`；`trioScene`；`shred` | `ultimates`、`heroes.ultimateId`、合击的 `voices` | `ultimate.test.ts`、`trio-showcase.test.ts` |
| 半灯翻相（`bossPhase`） | `enterArena`、`damageBoss`、`advanceBoss`、`warn`；`lampMotion`；`hangLamp`；`drumScene` | `bosses`、`bossMoves`、首领的 `rigs`、`shadowParts`、`levels.arena` | `bosses-drum.test.ts`、`bosses-dyer.test.ts`、`bosses-seamer.test.ts`、`lamp-motion.test.ts` |
| 幕尾评星（`bestStarsTotal`） | `recordVictory`、`bestStarsTotal`；`result` 画面；`sealRow` | `levels.rating` | `ratings.test.ts`、`campaign-balance.test.ts` |
| 星纹入骨（`unlockedTalentCount`） | `talentStats`、`unlockedTalentCount`；`talents` 画面 | `talents` | `talents.test.ts`、`routes-campaign.test.ts`、`routes-dye.test.ts` |

每个检查键都由 `main.ts` 经 `wing.state` 逐帧上报：`state.ts` 的 `report()`，加上 `scene`、`phase` 和 `outcome`。`levelResult` 是本场自己的 `playing`、`won` 或 `lost`。领演倒下时 `outcome` 为 `lost`，其余时候都是 `playing`（过关的场也一样），直到九场全通、终幕已在屏幕上（`finaleVisible`），才变为 `won`。Wing 的试玩按 `plan.json` 的约定检查每个键是否变化或增加。

## 内容即数据

`tables.json` 共 20 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 一行是 | 列 | 读取方 |
| --- | ---: | --- | --- | --- |
| `acts` | 3 | 一幕 | `id`、`tagZh`、`tagEn`、`tiles`、`music` | `actOf`、`actLabel`；`hangStage`（图集）、`openLevel`（配乐）、幕表、终幕 |
| `heroes` | 3 | 一位侠客 | `id`、`nameZh`、`nameEn`、`slot`、`ultimateId`、`hp`、`speed`、`light`、`heavy`；`shadowWidth`（弦苇） | `talentStats`、`startRun`、标题、`trioScene`、HUD、灯影 |
| `jumps` | 2 | 一种跳 | `id`（`ground`、`air`）、`speed` | `loadTables`、`movePlayer` |
| `strikes` | 2 | 一种击 | `id`（`light`、`heavy`）、`windup`、`active`、`recovery`、`reach`、`height`、`push`、`energy` | `advanceAttack`、`talentStats`、纸偶的出招身段 |
| `ultimates` | 3 | 一种合击 | `id`、`nameZh`、`nameEn`、`cost`、`front`、`back`、`height`、`entryEnd`、`guardEnd`、`duration`、`pulses`（`at`、`damage`）、`entries`、`trail`、`confetti`、`weave`（`size`、`tilt`、`passes`） | `startUltimate`、`advanceUltimate`、`hurt`、`trioScene`、`hangStage` |
| `enemies` | 6 | 一种敌偶 | `id`、`slot`、`nameZh`、`nameEn`、`behavior`、`hp`、`speed`、`range`、`reach`、`windup`、`recovery`、`damage`、`patrol`、`alert`、`leash`、`width`、`height`、`lunge`、`paperInk`；`retreatRange`、`shotSpeed`、`shotHeight`、`shotRadius`、`shotSlot`（弹籽匠）；`guardBreak`（叠门卫）；`hoverAmplitude`、`hoverPeriod`、`diveTime`（缺口蛾）；`hintZh`、`hintEn`（缺口蛾、爆穗团） | `advanceFoe`、`opponents.ts`、`startRun`、`makePuppet`、`shred`、`stageHud` |
| `bosses` | 3 | 一位首领 | `id`、`nameZh`、`nameEn`、`slot`、`hp`、`threshold`、`flipTime`、`width`、`height`、`pushScale`、`minionKind`、`phases`（`moves`、`recovery`）、`lamp`（`peak`、`stretch`、`tilt`、`residual`）、`turnZh`、`turnEn`、`fallenZh`、`fallenEn` | `boss.ts`、`lampMotion`、`hangLamp`、`drumScene` |
| `bossMoves` | 12 | 一招首领招式 | `id`、`nameZh`、`nameEn`、`kind`、`windup`、`active`、`damage`、`reach`、`height`、`speed`、`distance`、`gap`、`hintZh`、`hintEn`；`slot`（折回染）、`highLine`（抽经） | `boss.ts`、`drumScene`、`stageHud`、`steer`、平衡策略 |
| `hazards` | 3 | 一类机关 | `shuttle`：`width`、`distance`、`travel`、`rest`；`press`：`width`、`height`、`clearance`、`warn`、`drop`、`hold`、`rise`、`rest`、`damage`；`vent`：`closed`、`warn`、`blow`、`speed`、`damage`、`length`、`height`、`toothDepth`、`toothHeight` | `shuttleAt`、`pressAt`、`ventAt`、`inVent`、`ventDrift`、`hangStage`、`hangVent`、`steer` |
| `levels` | 9 | 一场幕景 | 见「一行幕景」 | `startRun`、`step` 及各规则模块、`loadTables`、`hangStage`、`hangLamp`、`drumScene`、`stageHud`、幕表、结算、`steer` |
| `pickups` | 1 | 灯芯 | `id`、`energy`、`radius`、`nameZh`、`nameEn` | `collect`、灯芯的读屏名称 |
| `talents` | 6 | 一项天赋 | `id`、`heroId`、`nameZh`、`nameEn`、`statZh`、`statEn`、`stat`、`from`、`to`、`stars`、`slot` | `talentStats`、`unlockedTalentCount`、天赋谱、结算、`talent_unlock` |
| `ruleSets` | 4 | 一组规则 | 见「规则行」 | 处处都读，即 `content.rules` |
| `rigs` | 12 | 一具纸偶的关节 | 七具关节纸偶（三位侠客和四种地面敌偶）：`id`、`sourceSignature`、`style`、`width`、`height`、`artScale`、`breathSeconds`、`breathPixels`、`hip`、`flashOffset`、`motion`、`bones`（`name`、`parent`、`pivot`、`offset`、`frame`）；缺口蛾和爆穗团：`id`、`width`、`height`、`pieces`（`name`、`rect`、`pivot`）；首领：`id`、`style`、`forms`（`slot`、`width`、`height`、`pieces`），其中两位另有 `facing` | `rigActor`、`makePuppet`、`dyePuppet`、`drumScene` |
| `shadowParts` | 27 | `shadow-atlas` 上的一道剪影 | `id`（它投影的槽位）、`x`、`y`、`width`、`height` | `hangLamp` 中的 `cast` |
| `strings` | 85 | 一条界面文字 | `id`、`zh`、`en` | `wing.text` |
| `credits` | 4 | 一条署名 | `id`、`role`、`roleEn`、`name`、`nameEn` | Wing 的制作人员面板；`bindCredits` |
| `music` | 7 | 一首配乐 | `id`、`play`（`mood`、`seed`、`tempo`、`bars`）、`intensity`、`slot`、`parts`（`instrument`、`gain`，以及 `notes`，或带 `hz`、`decay`、`restBeats` 的 `pattern`） | `audio.ts` 的 `music`；`tools/render-score.mjs` |
| `sounds` | 24 | 一个合成音效 | `id`、`recipe`（`wave`、`from`、`to`、`seconds`、`volume`、`decay`；叠层音效为一个列表） | `setupAudio` |
| `voices` | 6 | 一句侠客台词 | `id`、`zh`、`en`、`phrasing`（`zh`、`en`）、`delivery`（`hz`、`tract`、`speed`） | `voice.ts` 的 `callLine`、标题上的台词、合击牌子；`tools/render-calls.mjs` |

**一行幕景。** 坐标为世界像素，`y` 在脚底；第 c 列瓦片覆盖 x 从 32c 到 32c + 32，现有幕景的地面都在 y 448（第 14 行）。

| 列 | 内容 |
| --- | --- |
| `id`、`nameZh`、`nameEn`、`act`、`place` | 幕景、所属的幕（`acts` 的编号）和它的图片 `place-<name>`，即远景与幕表上的地点图（晾签巷的远景用 `stage-back`） |
| `revision` | 布局的版本；别的版本留下的存档会从关头重开 |
| `tileSize`、`map` | 32；18 个等长字符串：`#` 实地，`=` 单向板，`.` 空格 |
| `start`、`goal`、`anchor` | 开场时领演的脚点、幕穗、灯签（越过它的 x 即存档） |
| `wicks` | 三个 `{id, x, y}`；`secret.wickId` 指的那一枚是暗芯 |
| `foes` | `{id, kind, x, y, facing}`，`kind` 为 `enemies` 的编号 |
| `shuttles`、`presses`、`vents` | 机关 `{id, kind, x, y}`，另有 `direction`（梭台）、以秒计的 `offset`（压花板、风口闸）和 `dir`（风口闸） |
| `arena` | 首领场：`bossId`、`entryX`、`spawn`、`firstPeg`、`secondPegOffset` |
| `rating` | `seconds`、`damage`、`twoGoals`、`threeGoals` |
| `secret` | `id`、`wickId`、`entry`（`x`、`y`、`width`、`height`）、`exit`；可选 `slot`（`seam-<name>`）、`hintZh`、`hintEn` |
| `clearZh`、`clearEn`、`lossZh`、`lossEn` | 过关或失手后结算页上的一句话 |
| `showOpening`、`showDodge` | 自动试玩放慢展示第一次空中跳（晾签巷）和第一次闪身（翻花桥） |

遇到含其他字符或各行不等长的地图、未知种类的敌偶、重复的灯芯 ID、暗芯不在本场的暗线、未知 `kind` 的机关、`dir` 或 `offset` 不合法的风口闸、未知的首领、缺少幕的图集或配乐、超出范围的评星目标时，`loadTables` 会报错停止。

**规则行。** `ruleSets` 有四行，按 `content.rules.<id>` 读取。

| 行 | 列（值） |
| --- | --- |
| `motion` | `width` 24、`height` 48、`gravity` 1560、`maxFall` 820、`accel` 1850、`brake` 2300、`airControl` 0.65、`dropTime` 0.18、`coyote` 0.1、`jumpBuffer` 0.12、`stageInset` 55 |
| `combat` | `openingEnergy` 36、`maxEnergy` 100、`comboWindow` 0.58、`finisherScale` 1.5、`finisherPush` 66、`invulnerable` 0.7、`fallDamage` 18、`enemyActive` 0.12、`knockTime` 0.12、`contactHeight` 46、`comboLimit` 3、`hurtPush` 22 |
| `stage` | `goalRadius` 28、`safeInset` 12 |
| `dodge` | `dodgeSpeed` 510、`dodgeTime` 0.22、`dodgeGuard` 0.16、`dodgeCooldown` 0.84 |

各表的连接方式：侠客的 `ultimateId` 指向 `ultimates` 的一行，那一行的 `trail` 指向一个图片槽，`confetti` 指向纸屑的纹理；`talents` 一行的 `heroId` 指向一位侠客，`slot` 指向一枚 `thread-` 纹样。幕景的 `act` 指向 `acts` 的一行，那一行的 `tiles` 指向图集 `tiles-<tiles>`，`music` 指向 `music` 的一行；幕景的 `foes[].kind` 和首领的 `minionKind` 指向 `enemies` 的行；`arena.bossId` 指向 `bosses` 的一行，它的 `phases[].moves` 指向 `bossMoves` 的行。`rigs` 和 `shadowParts` 的行以它们裁切的槽位为键（`hero-needle`、`foe-moth`、`boss-drum-open`、`wick` 等）。`music` 一行的 `slot` 是它的 `audio_bgm` 槽；每个 `sounds` 编号都列在一个 `audio_sfx` 槽 `sfx-<id>` 的清单里；每个 `voices` 编号（`voice-<hero>-enter` 或 `voice-<hero>-trio`）都有 `voice-…`、`voice-…-en`、`call-…-zh` 和 `call-…-en` 四个槽。`strings` 和 `credits` 由 Wing 读取，用于 `wing.text` 和制作人员面板。四行署名（策划、程序编写、皮影与舞台绘制、作曲与声音）用两种语言写明 AI；创作者可把 `name` 和 `nameEn` 换成自己的名字。

**滑杆。** `tuning.json` 有 18 个值，由 `content.ts` 的 `tune` 在画面打开或命中发生时经 `wing.tune` 读取。

| 分组 | 键（默认值） |
| --- | --- |
| 打击反馈 | `hitPause`（0.035）、`hitShake`（2）、`heavyPauseRatio`（1.857，即重击停顿 0.065 秒）、`heavyShakeRatio`（2）、`hurtPauseRatio`（0.8）、`hitShakeSeconds`（0.13）、`hurtShakeSeconds`（0.15）、`hitFlashSeconds`（0.09） |
| 舞台镜头 | `cameraLead`（108）、`cameraTurn`（0.22）、`cameraSmoothing`（0.18）、`cameraDeadWidth`（96）、`cameraDeadHeight`（54）、`cameraHeavyZoom`（1.045）、`cameraLightZoom`（1.019）、`cameraZoomIn`（0.07）、`cameraZoomHold`（0.11）、`cameraZoomOut`（0.16） |

**数据从哪里来。** `prepareContent` 依次从导出包内嵌的启动数据、游戏在 Wing 实时预览中运行时的 `boot.json`，或随附的 `tables.json` 与 `tuning.json` 取得表格和滑杆，并把每张表经 `wing.table` 登记，让 Wing 自己的文字和制作人员面板也拿到这些行。之后 `rows(wing, name)` 以这些行为回退向 `wing.table` 询问，`tune` 同样向 `wing.tune` 询问，因此编辑器提供的值优先；缺少默认值的滑杆会报错停止。`loadTables` 随后按上文建立索引并检查。测试通过 `tests/fixture.ts` 直接安装 `tables.json`，`tests/table-content.test.ts` 检查编辑过的行优先、零值与空表照样保留、缺失的回退。

**双语。** `wing.text(id, params)` 返回 `strings` 中对应行的 `zh` 或 `en`，并填入 `{n}`、`{m}`、`{name}`、`{best}`、`{gain}` 之类的占位符；`tests/production.test.ts` 检查每一行都有两种语言且占位符相同。名称和台词以 `…Zh`、`…En` 成对写在各自的内容行上（`nameZh`/`nameEn`、`statZh`/`statEn`、`tagZh`/`tagEn`、`hintZh`/`hintEn`、`clearZh`/`clearEn`、`lossZh`/`lossEn`、`turnZh`/`turnEn`、`fallenZh`/`fallenEn`），按 `wing.language` 取用；声口带 `zh` 和 `en`，按当前语言显示字幕。`bindCredits` 在英文下把每行署名的 `role` 和 `name` 换成 `roleEn` 和 `nameEn`，切回中文时再换回；`release.json` 存放双语商店文案。

## 改造指南

**只换第一幕的配乐。** 留空 `theme-bgm`，替换 `score-alley`。在台口换一次领演，再点「开演」。换角时仍应听到 `score-overture`，到了晾签巷才换新曲，等新曲响起后应听不到序曲。

### 以瓦片地图行新增一场幕景

1. 复制本幕的一行 `levels`，填上新的 `id`、`nameZh`、`nameEn`、`revision: 1` 和一张 `place` 图片（`place-<name>`，即本场远景和幕表上的地点图）。
2. 把 `map` 画成 18 个等长字符串，每个字符是一格 32 单位的瓦片：`#` 是实地（上方为空时画成台面，下面画成土层），`=` 是单向板，可从下方跳穿、站在上面，也可用下加跳穿下去，`.` 是空格。现有幕景的地面在第 14 行，站在上面的脚点 y 为 448。设计文档按最慢、零天赋的墨砧设计正路：连续空隙不超过 3 格，单次落脚升高不超过 2 格。
3. 以世界像素摆放：`start`、`goal`（幕穗，在 `goalRadius` 28 以内即可挑起）、`anchor`（灯签，越过它的 x 即存档）、三枚带稳定 ID 的 `wicks`、`foes`，以及需要的 `shuttles`、`presses`、`vents` 和 `arena`。
4. 写一行 `secret`：暗芯的 `wickId`、揭开它的入口矩形 `entry`、领演回到正路的 `exit`，可选一张 `seam-<name>` 暗帘图和双语提示。再写 `rating`（见「调整评星门槛」）和结算用的 `clearZh`/`clearEn`、`lossZh`/`lossEn`。
5. 幕景按表中顺序开放，前一场通过后开放下一场。新的一幕是 `acts` 的一行：`tagZh`、`tagEn`、`tiles` 图集（一张 `tiles-<id>` 图片，三格 32×32：台面、土层、单向板）和 `music` 编号；`tests/production.test.ts` 要求每幕三场。
6. 调大 `plan.json` 中 `scale.counts` 的 `levels`（`tests/production.test.ts` 把每个计数与表比较），并把 `place-` 图片加进设计文档的美术清单（`tools/verify-release.mjs` 会检查）。`tests/table-content.test.ts` 追加一行晾签巷的副本和一行新敌偶，一直演到挑穗、评星和记录。
7. 每一场都必须能通关：`tests/routes-campaign.test.ts` 让三位零天赋侠客用自动试玩的策略 `steer` 走完每一场的正路和暗线，`steer` 读的是同样的瓦片；该测试锁定了九场，平衡目标也是按九场定的，所以要随表一起修改。也要在 Wing 的自动试玩里看一遍新幕景。
8. 修改已有的幕景：调大它的 `revision`。在旧布局里留下的存档会从关头重开，星数和灯芯记录保留（`state.ts` 的 `restore`，由 `tests/checkpoint.test.ts` 检查）。

### 新增一种敌偶

1. 复制一行行为合用的 `enemies`，填上新的 `id`、名称、`slot`（`foe-<name>`）、各项数值和 `paperInk`（它碎纸的颜色）。`behavior` 取 `patrol`（在出生点两侧 `patrol` 内巡走）、`chase`（`alert` 内追击，超出 `leash` 回窝）、`ranged`（保持在 `retreatRange` 与 `range` 之间，以 `shotSpeed` 射出 `shotSlot`）、`shield`（正面挡住轻击，重击破架 `guardBreak` 秒）、`fly`（栖停，描线 `windup` 秒，在 `diveTime` 内俯冲 `reach`）和 `burst`（滚来，点燃 `windup` 秒的引信，在 `reach` 内爆开）之一。`hintZh` 和 `hintEn` 是它自己的教学提示。
2. 在某场的 `foes` 中以这个 `kind` 摆放它。`tests/table-content.test.ts` 就是这样加一行敌偶并演完那一场的。
3. 图片：声明 `sprite2d` 槽 `foe-<name>`，PNG 放在 `assets/`。`fly` 或 `burst` 敌偶需要一行 `rigs`，用比例从它自己的原画上切出 `pieces`，其中要有会扇动的 `left` 和 `right`（现有的两种另有 `core`）；其他行为的 `rigs` 行可有可无：有从 `rig-parts` 切出的 `bones` 时纸偶带关节（该行的 `sourceSignature` 必须与原画的字节相符），没有时整张原画随动作移动。为该槽加一行 `shadowParts`，它在首领场里就有灯影。
4. 全新的行为需要写代码：`Enemy.behavior` 的联合类型（`data.ts`）、`startRun` 中的初始意图和 `Intent` 中的新意图（`state.ts`）、`opponents.ts` 中由 `advanceFoe`（`rules.ts`）调用的战术函数、`draw`（`scenes/level.ts`）中的身段、`steer`（`autoplay.ts`）的应对、`stageHud` 中的教学提示，以及类似 `tests/combat-flight-and-fuses.test.ts` 的测试。
5. 调大 `plan.json` 中的 `enemies`（以及 `rigs`、`shadowParts`），并把图片加进设计文档的美术清单。

### 新增首领招式和第二形态

1. 一招是 `bossMoves` 的一行，`kind` 取以下十二种之一：`tap`（前方 `reach` 内一击）、`roll`（首领以 `speed` 走 `distance`）、`double`（两侧 `reach` 内相隔 `gap` 的两拍）、`wind`（速度 `speed`、射程 `distance`、高 `height` 的贴地飞纹）、`drop`（一道宽 2 × `reach` 的预告柱从台顶落下）、`twist`（向前横扫）、`register`（相距 `distance`、先后相隔 `gap` 的两处落点）、`ribbon`（飞出 `distance` 再折回的飞绸）、`measure`（以 `speed` 冲出 `distance`）、`pins`（相距 `distance` 的三处地钉）、`weft`（先低线、再高 `highLine` 的线，横扫 `distance`）和 `close`（宽 2 × `reach` 的安全孔，孔外都受伤）。`windup`、`active`、`damage` 各招通用；`hintZh` 和 `hintEn` 是它起手时的教学提示，`slot` 是飞绸的图片。
2. 把它的编号放进首领的 `phases[0].moves`（第一形态）或 `phases[1].moves`（第二形态）。招式按顺序轮换，每招之后是该形态的 `recovery`；形态不是恰好两个、或含未知招式的首领会被 `loadTables` 拒绝。
3. 第二形态就是首领行上的数据：`threshold`（`hp` 的 0.5）、`flipTime`（0.95 秒）、灯摆的 `lamp`（`peak`、`stretch`、`tilt`、`residual`），以及名牌用的 `turnZh`/`turnEn` 和 `fallenZh`/`fallenEn`。它的图片是首领的 `rigs` 行：`forms` 是两个 `{slot, width, height, pieces}`，槽位为 `boss-<id>` 和 `boss-<id>-open`，各按比例切出 `drumScene` 会转动的六个关节：`head`、`belly`、`left`、`right`、`nearLeg` 和 `farLeg`。`style` 决定画哪种标记：`stencil` 画折染婆的落绸标记和拧布绸带，`sky-wheel` 画缄天匠的地钉、经线和帘齿。为两种形态各加一行 `shadowParts`。
4. 新的首领是 `bosses` 的一行，由某场的 `arena` 放置：`bossId`、`entryX`（越过即开战）、`spawn`，以及两名 `minionKind` 缚线卒的 `firstPeg` 和 `secondPegOffset`。
5. 全新的招式种类需要写代码：`BossMove.kind` 的联合类型（`data.ts`）、`warn` 中的标记和 `advanceBoss` 中的命中判定（`boss.ts`）、`validBossSnapshot` 中的标记数、`scenes/drum.ts` 中的画法、`stageHud` 中的教学按键（跳、走位或闪身）、`steer` 和 `tests/fixture.ts` 中 `campaignControls` 的躲避方式，以及类似 `tests/bosses-seamer.test.ts` 的测试。
6. `tests/bosses-*.test.ts` 锁定了现有招式的前摇、距离和间隔，`tests/lamp-motion.test.ts` 锁定了鼓囊守的灯摆；路线测试让每位侠客都击败每位首领。调大 `plan.json` 中的 `bossMoves` 或 `bosses`，并更新设计文档「玩法」中的招式表。

### 新增侠客和大招

1. 侠客是 `heroes` 的一行：`id`、名称、`slot`（`hero-<id>`）、`ultimateId`、`hp`、`speed`、`light`、`heavy`，可选灯影用的 `shadowWidth`。
2. 大招是 `ultimates` 的一行。`cost` 必须等于 `ruleSets.combat.maxEnergy`（100）；三拍 `pulses` 不在 `entryEnd` 与 `guardEnd` 之间依次递增，或 `guardEnd` 不早于 `duration` 时，`loadTables` 会拒绝。`front`、`back` 和 `height` 是从钉住的脚点算起的命中框；`entries` 是三道剪影按出场顺序的方向（`left`、`right`、`top`）：先是按表中顺序的前两位其他侠客，最后是领演；`weave.passes` 是它们从打击中心算起的三条三点路线，`weave.size` 和 `tilt` 是轨迹图的尺寸和倾角，`trail` 是它的槽位（`trail-<name>`）。
3. 为这位侠客加两行 `talents`（见下文）和两行 `voices`：`voice-<id>-enter` 与 `voice-<id>-trio`，带 `zh`、`en`、`phrasing` 和 `delivery`。在 `wing.game.json` 中声明对应的 `audio_voice` 槽（`voice-<id>-<cue>`、`voice-<id>-<cue>-en`、`call-<id>-<cue>-zh` 和 `call-<id>-<cue>-en`），并运行 `node tools/render-calls.mjs` 写出离线声口；`tests/score.test.ts` 要求每位侠客两句台词、字幕和槽位齐备。
4. 图片：`hero-<id>`、轨迹图和 `thread-` 纹样。要带关节的纸偶，就加一行从 `rig-parts` 切出 `bones` 的 `rigs`；没有时整张原画随动作移动。为灯影加一行 `shadowParts`。
5. 标题一次显示三位侠客，按 ← → 轮换；天赋谱把 579 单位宽分给各位侠客的标签；合击始终是三道剪影，所以有第四位侠客时，与领演同台的是表中顺序的前两位其他侠客。`tests/ultimate.test.ts` 跑每位侠客的大招，并按现有时序锁定三拍在第 17、30、42 帧；`tests/casting.test.ts` 让每位侠客出场。
6. 调大 `plan.json` 中的 `heroes`、`ultimates`、`talents` 和 `voices`，并把图片和台词加进设计文档的美术与声音清单。

### 新增一项天赋

1. 天赋是 `talents` 的一行：`id`、`heroId`、名称、`statZh` 和 `statEn`（卡片上的属性名）、`stat`、`from`（用于显示）、`to`（解锁后的数值）、`stars`（解锁它所需的剧团最佳总星）和 `slot`（一枚 `thread-` 纹样）。
2. `stat` 取 `light`、`heavy`、`heavyEnergy`、`hp`、`speed`、`dodgeCooldown` 之一。`talentStats`（`talents.ts`）以侠客行、重击的 `energy` 和闪身冷却为起点，把每个已解锁行的 `stat` 设为它的 `to`，所以同一属性靠后的行生效。总星在尝试开始时冻结为 `runStars`，因此一次过关解锁的天赋从下一次尝试起生效。
3. 天赋谱每页列两项，某位侠客的天赋更多时出现「上一页」「下一页」；结算页列出新穿线的天赋，`talent_unlock` 会自动上报。`unlockedTalentCount` 数已达到门槛的行。
4. 新的属性需要写代码：`TalentStat` 联合类型（`data.ts`）、`talentStats` 中的基础值，以及读取它的规则。
5. `tests/talents.test.ts` 锁定了每一项现有天赋，`tests/trio-showcase.test.ts` 要求整剧连演中天赋数达到 6。调大 `plan.json` 中的 `talents`。

### 调整评星门槛并用平衡测试验证

1. 一场的 `rating` 含 `seconds`（时限，按规则时间计：暂停、菜单和结算不计）、`damage`（实际失血）以及按达标项数给星的门槛：挑起幕穗得一星，达标 `twoGoals` 项得二星，`threeGoals` 项得三星。灯芯目标始终是本场的全部灯芯。`recordVictory`（`ratings.ts`）为一次过关评星，每场保存最佳，只把差额加进总星。
2. 运行测试：Wing 在每个里程碑后用 Node 的测试运行器跑一遍；在本地，于模板文件夹中运行 `node --test tests/*.test.ts`，Node 需能直接运行 TypeScript（这里用的是 Node 26）。
3. 看两行 `balance`，每种策略一行：`winRate`、`completions`、`timeRate`、`medianMinutes`、`medianStars`、`medianWicks`、按侠客分列的计数，以及每场的胜负、用时与失血中位数和时间、受伤两项的达标次数。`tests/campaign-balance.test.ts` 断言设计文档「验收」中的目标（见「质量标准」）；熟练策略的用时星达标率必须保持在 40%–90%，每场的受伤目标都必须至少达成一次。
4. 设计文档「内容」中的表列出每场的三星秒数和失血，`tests/ratings.test.ts` 锁定了「三项中达成两项得二星」的规则；有意修改时，要连同这些地方和设计文档一起改。

### 新增机关或暗线

1. 再加一座梭台、一块压花板或一道风口闸只需改数据：在该场的 `shuttles`（`{id, kind: 'shuttle', x, y, direction}`，`y` 为踏面）、`presses`（`{id, kind: 'press', x, y, offset}`）或 `vents`（`{id, kind: 'vent', x, y, offset, dir}`）中加一项。时长来自 `kind` 所指的 `hazards` 行，碰撞和绘制共用同一个时钟函数（`shuttleAt`、`pressAt`、`ventAt`），所以存档只凭幕景时钟就能接续。同类机关的另一套参数是 `hazards` 中列相同、编号不同的一行，用作 `kind`。
2. 机关的作用写在规则代码里：梭台承载落到踏面上的领演，并设置 `ridingMechanismId`（`movePlayer`）；压花板在下压和停留时与领演重叠即造成伤害（`advancePress`）；风口闸吹动时沿风道推人（`ventDrift`），风牙每阵风只伤一次（`advanceVentTeeth`）。
3. 全新的机关种类需要写代码：一个类似 `press.ts` 的时钟模块、`step` 中的一次调用、`Level` 上的一列及其在 `loadTables`（`data.ts`）中的检查、`scenes/stage-world.ts` 或类似 `scenes/vent.ts` 的模块中的画面及其图片槽、一次带 `shadowParts` 行的灯影 `cast`、预警音效和教学提示、`steer` 与平衡策略的应对方式，以及类似 `tests/hazards-press.test.ts` 的测试。
4. 暗线在 `map` 中造型（单向板后的夹层、地面下的凹龛），由本场的 `secret` 命名：进入 `entry` 矩形时设置 `secretRouteId`，把暗线记进 `discoveredIds`（幕表上显示「暗线已揭」），暗芯随之现身、可以拾取；暗帘（`seam` 或 `seam-<name>`）掀开。靠近入口时 HUD 用暗线的提示句教学。下一枚要取的灯芯是暗芯时，`steer` 会走向入口中央。
5. `tests/routes-shuttle.test.ts` 检查梭台的时序，以及暗芯不能从背后取得；路线测试让每位侠客都走一遍每场的暗线。

### 替换图片或声音

1. 图片是 `wing.game.json` 中的 73 个 `sprite2d` 槽，PNG 或 JPEG 文件放在 `assets/`；Wing 据此写出 `slots.json`，即素材面板和预览读取的列表。用同名文件替换，或在素材面板里替换。每个槽都保留着绘制时用的 `prompt`。
2. `prepareCurtain` 和 `warmStage` 在画面出现之前解码图片；槽位接上之前，`curtainPrint` 先画出已解码的原画。
3. 三位侠客和四种地面敌偶只有在原画字节与骨架的 `sourceSignature`（文件大小和 FNV-1a 哈希，每 0.3 秒检查一次）相符时，才用 `rig-parts` 的关节骨片绘制；替换后的原画整张显示，仍经 `wing.act` 做动作。这项检查比对的是字节，不是像素：图片哪怕像素不变、只是重新存储，也需要换上新的签名，`tests/rig-signatures.test.ts` 会算出它。2026 年 12 月 8 日缩小图片时没有同步签名，七具纸偶因此失去了关节和受击闪白，直到签名刷新为止。缺口蛾、爆穗团和每位首领的两种形态按比例矩形从各自原画上切出，所以布局相同的替换图仍带关节。
4. 图集保持原有的格子：`tiles-<幕>` 是三格 32×32（台面、土层、单向板），`ui-actions` 和 `ui-marks` 是 3×3 网格，`missiles` 是 2×2 网格，`shadow-atlas` 和 `rig-parts` 按 `shadowParts` 与 `rigs` 中的矩形裁切。
5. 音效是 `sounds` 表中的 24 个配方（`game.sfx.define`）。每个都有一个 `audio_sfx` 槽 `sfx-<id>`（不随附文件），其 `sounds` 列表写着它；在槽里放文件即替换对应的合成音。
6. 配乐：七行 `music` 各有一个 `audio_bgm` 槽 `score-<id>`，带一段由 `tools/render-score.mjs` 根据该行 `parts` 渲染的 WAV。`audio.ts` 的 `music` 解码它，在引擎混音器的音乐总线上以 0.2 秒交叉淡入播放（`boss-second` 不淡入，从留白的第一拍直接开始）；没有混音器或文件时，`game.music.play` 按该行的 `play` 生成一首。标题、幕表、天赋谱和失手的结算播放 `overture`，台上播放本幕的配乐，首领登场为 `boss-first`、之后为 `boss-second`，过关的结算和终幕为 `curtain`。填入 `theme-bgm` 后，游戏停下本地录音并调用 `game.music.play`，由 Wing 跨场景播放替换曲。要改一首配乐，就编辑 `parts` 并运行 `node tools/render-score.mjs`。
7. 声口：六句台词，各有两种语言。`voice-<id>` 和 `voice-<id>-en` 槽没有录音，放入文件后经 `wing.say` 播放；没有时由设备的本地语音朗读（从不使用远程服务）；再没有时在人声总线上播放随附的 `call-<id>-<lang>` 录音。字幕在任何情况下都显示，台词音量为零时也一样。`node tools/render-calls.mjs` 根据 `phrasing` 和 `delivery` 写出十二段录音。
8. `assets/style.jpg` 是绘制这些图片所依据的风格母图，没有图片槽使用它。

### 运行 `tools/verify-release.mjs`

1. 在模板文件夹中用 Node 26 运行 `node --test tools/verify-release.mjs`。它是发布检查：Wing 的测试运行器只跑 `tests/`，不运行它。
2. 它做四项检查。`release.json` 指定的商店图片都是 PNG，图标为正方形，横幅和截图宽至少 960、比例 16:9。`assets/` 中每个 PNG、JPEG 和 WAV 都在 `wing.game.json` 和 `slots.json` 中登记，风格母图（`style.jpg`，或工作室游戏中的 `style.png`）不登记；每个槽的文件都存在；每个图片槽都写在中文设计文档（模板中是 `design.zh-CN.md`，克隆出的游戏中是 `design.md`）的美术清单里，每首配乐、每个音效和每句台词都写在声音清单里。七段配乐 WAV 能由各自的 `music` 行逐字节重制，`boss-second` 的第一拍为静音。十二段离线声口能由各自的 `voices` 行逐字节重制。
3. 改了 `music` 或 `voices` 的行，要先运行对应的 `tools/render-*.mjs` 再检查；加了图片，要在两份清单中声明它的槽，并写进设计文档。在当前版本，四项检查全部通过。

## 质量标准

**规则测试。** `tests/` 中有 32 个测试文件、96 个测试和夹具 `tests/fixture.ts`，夹具安装 `tables.json` 并保存平衡策略。测试导入规则模块和数据文件，另外导入 `voice.ts` 和 `content.ts`。在当前版本，在模板文件夹中用 Node 26 运行 `node --test`，96 个测试全部通过。Wing 的运行器在不带 `assets/` 的副本上运行，因此通过 95 个，并跳过需要读取图片的 `rig-signatures.test.ts`。

| 文件 | 测试数 | 覆盖内容 |
| --- | ---: | --- |
| `acrobatic-movement.test.ts` | 5 | 离台后六步内的土狼时间，之后只剩空中跳；575 与 470 的两次起跳，按住不连跳，第三跳无效，落地补回两跳；落地前六步的跳输入被缓存，十步前的过期；折袖 0.16 秒护身、0.22 秒滑行、0.84 秒冷却；空中只闪一次，落地重置，撞墙截住滑行 |
| `balance.test.ts` | 1 | 晾签巷十二个种子用 `steer` 打：每局都带三芯和三段连击挑起幕穗，三位侠客都能存活；输出 `slice` |
| `bosses-drum.test.ts` | 3 | 鼓腹门：进场落第一签，过半伤害截在 100，预兆和飞弹撤销，57 帧后才出新招；拍鼓前 82、滚圈 178、双耳拍两拍相隔 18 帧，风纹长 265、高 26；翻面中途和风纹途中重载 |
| `bosses-dyer.test.ts` | 3 | 垂绸锁定 64 宽落点 39 帧，拧布前扫 104 伤 14；折染婆在 135 血翻面 57 帧，错版两个 72 宽落点相隔 0.34 秒，她倒下后幕穗才解开；折回染两程各 208、速度 215，折回途中重载 |
| `bosses-seamer.test.ts` | 5 | 量天 0.54 秒跺尺后冲出 196，只伤 17 一次；钉角三个 42 宽的钉印；抽经低线与高 80 的高线扫过 240，相隔 0.42 秒；合白 88 宽的安全孔与孔外 22 伤；三位侠客从补天台入口走到幕穗 |
| `campaign-balance.test.ts` | 1 | 两种策略各演整剧（见下）；输出两行 `balance` |
| `casting.test.ts` | 1 | 每位侠客满血、带 36 点灯能出场 |
| `checkpoint.test.ts` | 2 | 第 30 列灯签处的存档逐步续演（敌偶、拾物、挥击、速度、时钟）；布景版本改变时保留已通的场，从关头重开 |
| `combat-flight-and-fuses.test.ts` | 4 | 缺口蛾的栖停、0.48 秒描线、118 俯冲和 0.80 秒回栖；俯冲只伤 8 一次，描线期间存档再演结果相同；爆穗团 160 内追赶、0.70 秒引信、74 爆圈；引信中重击可将其打散 |
| `combat-projectiles-and-shields.test.ts` | 6 | 弹籽匠的进退距离、0.55 秒仰碗、速度 205 伤 10、相隔 1.35 秒的籽弹；籽弹遇墙碎、越过单向板、可被跳过、飞满 320；叠门卫的步进和拍盾；一挥轻击只挡一次，重击造成 22 伤并破架 1 秒，背面可打；灯签保存飞行物和破架状态；一挥同时扫过盾面和无盾敌偶只回一次能 |
| `combat.test.ts` | 2 | 轻重轻从 1 接到 3，一挥只伤一次、只回一次能，第三下 1.5 倍；挥空发出 `miss`，什么也不变 |
| `curtain.test.ts` | 1 | 普通场第 59 列的幕穗，敌偶未清也能挑，重演只记一次 |
| `hazards-press.test.ts` | 2 | 压花板 0.55/0.18/0.35/0.60/0.90 秒的循环；只有真正重叠时扣 15，每轮一次 |
| `hazards-wind.test.ts` | 4 | 风口闸 1.10/0.45/0.80 秒的循环，错峰；160 的推力只在风道内，不能把人推穿墙；风牙每阵风伤 12 一次，灯签存档保留；迎风折袖沿用已有的护身 |
| `input-edges.test.ts` | 2 | 跨显示帧的短按，两个跳键同时按只出一跳；两个规则步之间的触屏快点，按住轻重键不连发 |
| `lamp-motion.test.ts` | 2 | 鼓囊守的灯摆两次换向，峰值 13°，影长 1.65 倍，倾斜 19°；减少动态效果时保留固定的长影 |
| `movement.test.ts` | 2 | 晾签巷 62×18 的地图上，侠客在第 7 列矮垛前停住，能跳上去；下穿单向板，坠落扣 18 血并回到安全落脚点 |
| `opponents.test.ts` | 2 | 剪尾犬 220 内追击、0.35 秒预兆、11 伤；戳签卒的巡走，伤害按实际扣除计，侠客倒下后规则时钟停止 |
| `production.test.ts` | 6 | 每幕三场及其瓦片图集槽；每张表的行数等于 `plan.json` 且编号不重复，每条文字都有两种语言且占位符相同；商店页：图标取自 `icon` 槽，横幅和截图放在 `store/`，不属于任何槽；每个图片槽和配乐槽指向的文件都存在，每个音效有 `audio_sfx` 槽 |
| `ratings.test.ts` | 5 | 经暗帘重演晾签巷只补一枚星印；三项目标的八种组合；只记差额；进入暗帘后暗芯才算数；布景版本改变时保留星印和灯芯 |
| `rig-signatures.test.ts` | 1 | 七具关节纸偶的原画，大小和 FNV-1a 哈希都与骨架的 `sourceSignature` 相符（没有 `assets/` 时跳过） |
| `routes-arena.test.ts` | 2 | 鼓腹门的六条路线（三位侠客，明暗两线），经过翻面、对第二名缚线卒合剪和鼓囊守倒下；第一幕轮换领演 |
| `routes-campaign.test.ts` | 3 | 54 条路线：三位零天赋侠客走完九场的明暗两线，三位首领全部击败；整剧连演收齐 27 枚不同的灯芯；处处三星时共 27 星、六项天赋 |
| `routes-dye.test.ts` | 2 | 每位侠客走完染楼各场的路线、暗井梭台和折染婆；从空档连演六场开启第二层天赋 |
| `routes-shuttle.test.ts` | 3 | 每位侠客走完前两场的明暗两线；梭台两端停 0.25 秒，1.20 秒横移 96，往返周期 2.90 秒；暗芯不能从背后拾取 |
| `score.test.ts` | 2 | 每首配乐都有 WAV 槽，各声部填满它的小节；每句台词都有字幕、录音槽和离线录音，静音时仍显示字幕 |
| `table-content.test.ts` | 2 | 编辑器的行优先，零值与空表保留，缺失的回退；新加一行敌偶和一行幕景即可演到幕穗、评星和记录 |
| `talents.test.ts` | 4 | 每位侠客在 2 星和 12 星各开一孔，从下一次入关起生效；密脚与续丝；厚裥的 136 血续演时不回满，压纹 28 → 34；顺风边，以及保留 0.16 秒护身的藏袖 0.66 秒 |
| `trio-showcase.test.ts` | 5 | 轮换侠客的整剧连演：十五个检查键都有变化，三次翻相，30 秒内乘梭至少 2 秒；晾签巷的第二跳以常速展示；首分钟的合击入场（至少 2/3 秒）与碎纸，鼓门灯摆超过 +12° 和 −9°；每位侠客都能在首场蓄满灯能并剪碎敌偶；翻花桥的乘梭、折袖和对破架叠门卫的合击 |
| `ultimate.test.ts` | 7 | 不足 100 不能发动，按住不会偷用刚满的灯，只扣一次；每种大招三拍在第 17、30、42 帧按各自的范围命中，穿透盾牌；0.72 秒护身与 1.10 秒收杆；两拍之间续演不重复；减少动态效果 |
| `wicks.test.ts` | 1 | 半径 22 的灯芯只取一次，14 灯能封顶 100，重演归零 |

**平衡测试。** `tests/campaign-balance.test.ts` 用每种策略把整剧演十二遍（`tests/fixture.ts` 的 `playCampaign`）：种子 1～12 从空档起演，三位侠客轮流（各四出），按顺序演每一场，每场最多三次尝试，每次尝试都走真实的 `step`，动作取自 `steer`，并按策略的反应时间延后。熟练策略反应 0.10–0.26 秒，漏闪 8–16%，走每幕第一和第三场的暗线；休闲策略反应 0.20–0.40 秒，漏闪 25–40%，每五次出招有一次多等一倍的反应时间，只走明路。两者在空地上都以按种子决定的步速行走。每次到达灯签和每次尝试结束都会存档并读回，所以平衡测试也经过了存档格式。

| 目标（`design.zh-CN.md` 验收） | 断言 | 当前版本输出 |
| --- | --- | --- |
| 尝试胜率 | 熟练 0.70–0.95，休闲 0.45–0.80，两者至少相差 0.15 | 熟练 0.877（过关 100 次、失手 14 次），休闲 0.714（70、28） |
| 演到终幕 | 熟练至少 12 出中 9 出 | 熟练 10，休闲 4 |
| 时长 | 熟练者通剧时长中位数 3–8 分钟 | 熟练 4.40，休闲 4.21 |
| 星数 | 熟练者中位数 16–24，每出通剧 9–27 | 熟练 18.5，休闲 10.5 |
| 灯芯 | 熟练者每次过关中位数 2–3 枚 | 熟练 3，休闲 2 |
| 用时星 | 熟练者过关的 40%–90% | 熟练 82%，休闲 74% |
| 受伤星 | 熟练策略在每一场都至少达成一次受伤目标 | 各场熟练过关中达成 2（鼓腹门）到 12 次 |
| 普通场 | 熟练策略至少在一个无首领的场失手过 | 逆风栈，4 次 |

按侠客分列：熟练策略用穗针过关 36 次、失手 4 次，墨砧 36 次、0 次，弦苇 28 次、10 次（通剧 4、4、2 出）；休闲策略分别为 23、15，36、0，11、13（通剧 0、4、0 出）。熟练策略各场与目标对照：

| 幕景 | 目标秒数 / 失血 | 用时 / 失血中位数 | 用时、受伤目标达成 | 失手 |
| --- | --- | --- | --- | ---: |
| 晾签巷 | 21 / 20 | 17.5 / 24.5 | 12 次中 11、6 | 0 |
| 翻花桥 | 26 / 24 | 19.4 / 23 | 12 次中 9、12 | 0 |
| 鼓腹门 | 37 / 64 | 30.4 / 74.5 | 12 次中 11、2 | 1 |
| 夹染廊 | 24 / 22 | 19.7 / 21 | 12 次中 9、8 | 0 |
| 挑线井 | 28 / 28 | 21.2 / 28 | 12 次中 11、12 | 0 |
| 对色厅 | 54 / 60 | 39.0 / 61.5 | 10 次中 10、5 | 7 |
| 碎星檐 | 21 / 38 | 19.9 / 44 | 10 次中 5、4 | 0 |
| 逆风栈 | 32 / 38 | 27.5 / 60 | 10 次中 9、4 | 4 |
| 补天台 | 48 / 62 | 43.7 / 63 | 10 次中 7、5 | 2 |

`tests/balance.test.ts` 输出 `slice` 一行：晾签巷十二个种子用 `steer` 打，全部过关，平均 11.73 秒，每局三芯，六局受过伤，打出过三段连击。

**发布检查。** `node --test tools/verify-release.mjs`（见「改造指南」）检查商店图片、两份清单与 `assets/` 及设计文档清单是否一致，以及七段配乐和十二段离线声口能否逐字节重制。在当前版本，四项检查全部通过。Wing 的测试运行器不运行它。

**Wing 的检查。** 以下为 Wing 于 2026-12-08 对本版本的实测：

| 检查 | 结果 |
| --- | --- |
| 规则测试 | 31 个文件，90 个通过（Wing 的副本不带 `assets/`，跳过 `rig-signatures.test.ts`） |
| 商业化就绪 | 17 项全部满足 |
| 系统运转 | 自动试玩中 15 个系统全部出现：挑偶登台、踏布行走、借线二跳、轻重合拍、敌偶攻防、挑穗接幕、灯签续演、折袖闪身、机关借道、帘里藏路、拾芯聚灯、三影合剪、半灯翻相、幕尾评星、星纹入骨 |
| 自动试玩 | 28 秒演到结局，没有报错；每分钟 1641 次反馈效果、677 个音效 |
| 美术 | 试玩中出现的 29 个图片槽都显示了图片 |
| 画面 | 走查 6 个画面，层级清楚；Esc 可暂停；切换到英文后不残留中文；有存档时标题提供「续演」；读屏可达 49 个控件 |
| 手机 | 390×844 的手机横握（844×390）、CPU 降速 4 倍时 60 帧 |
| 平衡模拟 | 熟练策略：12 出，10 出通剧，尝试胜率 0.88，用时星 82%；休闲策略：12 出，4 出通剧，尝试胜率 0.71，用时星 74% |
| 类型 | 引擎类型检查通过 |

**基础功能。**

| 项目 | 游戏中的实现 |
| --- | --- |
| 双语 | `strings`（85 行）、内容行上的 `…Zh`/`…En`、每句台词的字幕、双语署名、`release.json`；语言在 Wing 设置中切换 |
| 标题 | 选角台口：三具纸偶，选中侠客的数值、合击和台词，第一场与目标；「开演」，有存档时为「续演」；「幕表」「设置」「制作人员」 |
| 暂停 | `wingPlay` 的 `pauseButton`，改写为「暂停」并放大到 76 单位（`setupPause`），Esc 和 Start；经 `wing.pause.items` 加入「保存离台」 |
| 存档 | `wing.progress.configure` 版本 1；开演、灯签、胜负已分和「保存离台」时保存完整状态；读档时逐项校验；保存失败时提示；自动试玩存入 `preview` |
| 界面 | `theme` 经 `wing.ui.theme` 生效，Wing 的面板按它重排，每个画面一个主操作，不可用的按钮说明原因 |
| 手机 | 960×540 横屏；触屏摇杆和五个可同时按住的触屏键；注字至少 21 单位，按钮高 76 和 96 |
| 读屏 | 每个点击目标都经 `game.onTap` 命名：纸偶、带状态和记录的幕景、按钮、触屏键，摇杆左右两半是可开关的「向左跑」「向右跑」，下方是「向下穿台」；演员和灯芯经 `wing.tag` 标注 |
| 新手 | HUD（`stageHud`）一次只显示一句按情境挑选的教学：矮台、缺口、灯芯、交手、籽弹、盾牌、暗帘、风口、梭台、空中跳、满灯、首领招式提示和幕穗；按当前设备显示对应按键 |
| 音乐与音效 | 七段录制的配乐（可由表格重制）、24 个各有槽位的合成音效、六句带字幕的双语台词，可用本地语音或十二段离线录音 |
| 减少动态效果 | `game.reducedMotion`：半血用固定长影，合击剪影定格，纸屑 6 片，没有火星、震屏、命中停顿、闪屏、推镜和受击闪白 |
| 制作人员 | `credits` 表按四个职责用两种语言写明 AI；创作者可替换 `name` 和 `nameEn` |
| 商店页 | `release.json`：版本 1.0.0、名称、简介、正文、每种语言六个关键词，图标（`assets/icon.png`），以及 `store/` 中的横幅和三张截图 |
| 统计 | 见下表 |

| 事件 | 时机 | 位置 |
| --- | --- | --- |
| `level_start` | 从标题或幕表进入一场，或重演 | `scenes/screens.ts` 的 `openRun` |
| `level_win`、`level_lose` | 挑起幕穗，或领演气血耗尽 | `scenes/level.ts` 的 `feedback` |
| `talent_unlock` | 一次过关使新的最佳总星越过某项天赋的门槛 | `scenes/level.ts` 的 `feedback` |
| `tutorial_complete` | 首次通过晾签巷 | `scenes/level.ts` 的 `feedback` |

每条事件都带 `level`（场次）、`levelId`、`hero`、`seconds` 和 `score`（星数，失手为 0）；胜负事件另带 `wicks`，`talent_unlock` 另带 `talentHero`、`talent` 和 `stars`。`wing.emitEvent` 发出 `hit`、`miss`（挥空或受伤）、`milestone`（首领登场、翻相和倒下，合击，乘梭，暗线，灯芯，灯签）、`win` 和 `fail`。

## 用到的引擎功能

| API | 用途 | 位置 |
| --- | --- | --- |
| `importTiledMap`（`@egret/2d`） | 把一场的各行转成单一正交瓦片层 `stage`，图块集 `paper` 有三块瓦片，各带 `material` 属性（`#` 为台面或土层，`=` 为单向板） | `src/scenes/stage-world.ts:3`、`:24–33` |
| `createTileMap`、`tileAt`、`cull` | 以本幕的 `tiles-<id>` 图集为图块集纹理，按 16 格分块，每帧按摄像机视口裁块；材质经 `tileAt` 一次性读入规则扫掠所用的 `query` | `src/scenes/stage-world.ts:117–121`、`:127`、`:223–226`、`:243` |
| 瓦片碰撞 | `moveBody` 以脚点为原点的包围盒逐列、逐行扫过 `#`，下落时也扫过 `=`；实玩时 `step` 拿到引擎的 `query`，测试中拿到对同样各行的 `gridQuery` | `src/movement.ts:104–141`；`src/scenes/level.ts:264`；`src/data.ts:228–230` |
| `createCamera2D` | 跟随领演前方 108 处的点（`cameraLead`），转身时在 0.22 秒内移过去（`cameraTurn`），平滑 0.18，死区 96×54，以地图为边界 | `src/scenes/stage-world.ts:97–115`、`:239–241` |
| `camera.zoomTo`、`camera.worldToScreen` | 命中推镜（重击 1.045、轻击 1.019，0.07 秒推近，停 0.11 秒，0.16 秒回正）；伤害数字和合击的屏幕空间入场按世界坐标定位 | `src/scenes/stage-world.ts:105–107`；`src/scenes/level.ts:58`、`:194`、`:276`；`src/scenes/trio.ts:51–52` |
| 代码搭建的皮影骨架 | `rigActor` 由 `rigs` 的一行搭出关节树（先是髋，再把每块骨头按支点挂在父骨下），每块骨片是一个取 `rig-parts` 中 `sourceRect` 的 `Bitmap`；受击时所有骨片换到象牙色的一组（`flashOffset`） | `src/scenes/puppet-rig.ts:74–103`、`:130–148`、`:175–179` |
| 纸偶身段 | `pose` 按呼吸、步态、起跳收膝、落地、出招的蓄与放、受击后仰、举盾和闪身，转动髋、躯干、头、上臂、前臂、手以及每条腿的大腿、小腿和脚；剪尾犬用四条腿走 | `src/scenes/puppets.ts:74–143` |
| 铰接与双形态纸偶 | 缺口蛾和爆穗团从各自原画上切出 `left`、`right`、`core`；每位首领的两种形态切成六个关节，按招式摆出身段 | `src/scenes/dye-puppets.ts:37–57`、`:85–88`；`src/scenes/drum.ts:21–41`、`:202–234` |
| `wing.act` | 向槽位演员派发攻击、跳、受击、落败、庆贺和闪身 | `src/scenes/puppets.ts:83`；`src/scenes/dye-puppets.ts:62`；`src/scenes/drum.ts:201`、`:293` |
| `createParticleEmitter`（`@egret/2d`） | 受重力的纸屑（120）、`spark` 纹理上的加色火星（120）、合击碎纸（每种敌偶一个 `confetti` 发射器，按 `paperInk` 着色，18 或 6 片）和风口闸的碎屑（20）；在事件处迸发，随画面更新，随作用域释放 | `src/scenes/stage-world.ts:191–199`、`:202–220`、`:290`；`src/scenes/vent.ts:28` |
| 带 `outline` 与 `glow` 的 `renderEffect` | 合击的剪纸轨迹（描边）和它的飘带（发光）；首领第二形态（描边）和它的转身层（发光）；点燃的爆穗团（发光）；全部影人的透光（`rim`） | `src/scenes/trio.ts:31–32`；`src/scenes/drum.ts:165`、`:167`、`:213`；`src/scenes/dye-puppets.ts:60`、`:89–91`；`src/scenes/chrome.ts:140`；`src/scenes/stage-world.ts:173` |
| 带 `colorMatrix` 的 `renderEffect` | 首领和铰接纸偶受击时的象牙色闪白 | `src/scenes/drum.ts:164`、`:166`、`:258–259`；`src/scenes/dye-puppets.ts:59`、`:89–91` |
| `beginRadialGradientFill`、`beginLinearGradientFill`、`blendMode` | 加在布上的灯光、灯芯的光、漆牌和按键的明暗 | `scenes/chrome.ts` 的 `lampLight`、`board`、`gauge`，`scenes/stage-interface.ts`、`scenes/stage-world.ts` |
| `game.touchStick`、`game.touchButton` | 摇杆（半径 42）和分别绑定 `space`、`j`、`k`、`l`、`i` 的五个键，用 `ui-actions` 的格子装饰；它们的轴向和按键与键盘、手柄一起进入 `game.keys` | `src/scenes/stage-interface.ts:25–62`、`:90`、`:101–112` |
| `createBrowserAudio`（`@egret/engine/web/audio`） | 带 `music`、`voice` 两条总线和限幅器的引擎混音器：解码后的配乐 WAV 交叉淡入，随附声口录音，音量跟随 Wing 的设置，暂停时挂起 | `src/audio.ts:2`、`:31–53`、`:91–111`、`:124–150` |
| `game.sfx`、`game.music` | 定义并播放 24 个配方（脚步音高左右交替，星印逐级升高）；配乐无法播放时用引擎生成的乐曲 | `src/audio.ts:78`、`:83`、`:136–141`；`src/scenes/seals.ts:38` |
| `game.hitStop`、`game.shake`、`game.flash`、`game.burst`、`game.tween` | 打击手感：0.035 或 0.065 秒停顿，2 或 4 像素震屏，收场闪屏，火星，伤害数字 | `src/scenes/level.ts:59–73`、`:192–194`、`:230`；`src/scenes/stage-interface.ts:154` |
| `wingPlay`（`@egret/wing/runtime`） | 铺满屏幕的舞台（`fit`、`orientation`、`wholeWindow`、`arrange`）、背景、暂停键、WebGL2 采样与合批、`setup`、`update` | `src/main.ts:17–25`、`:45` |
| `wing.scenes` | 六个画面，标题带 `front` 及其 `resume` | `scenes/screens.ts`、`scenes/level.ts`、`main.ts` |
| `wing.table`、`wing.tune` | 表格与滑杆 | `content.ts` |
| `wing.text`、`wing.language` | 双语 | 各画面、`credits.ts`、`voice.ts` |
| `wing.progress` | 带版本的存档 | `main.ts`、`scenes/screens.ts` |
| `wing.ui.theme`、`wing.ui.button`、`wing.ui.toast`、`game.show` | 设计令牌、按角色区分的按钮、存档失败的提示、重排 Wing 的面板 | `main.ts`、`scenes/chrome.ts`、`scenes/shell-layout.ts`、各画面 |
| `wing.pause`、`wing.settings`、`wing.credits` | 暂停菜单项、标题上的设置和制作人员、音量与语言切换 | `scenes/screens.ts`、`audio.ts`、`credits.ts` |
| `wing.slot2d`、`wing.asset`、`wing.say`、`wing.tag` | 可替换的图片与台词、带名称的演员和拾物 | 各画面、`audio.ts`、`voice.ts` |
| `wing.commercial.track`、`wing.emitEvent`、`wing.state`、`wing.autoplay` | 统计、事件、逐帧状态、自动试玩 | `scenes/level.ts`、`scenes/screens.ts`、`main.ts`、`menu-autoplay.ts` |
| `game.keys`、`game.onTap`、`game.hints` | 键盘与手柄、带名称的点击目标、按键提示 | `scenes/stage-interface.ts`、`scenes/screens.ts`、`scenes/chrome.ts` |
| `game.tween`、`game.after` | 动效与定时 | 各画面 |
| `game.browser.loadTexture`、`Bitmap`、`beginBitmapFill`、`game.scope.use` | 画面出现前解码图片并以租约共享，图集取格，原画兜底绘制，清理 | `scenes/curtain-art.ts`、`scenes/paper-glyph.ts`、`scenes/puppet-rig.ts`、`scenes/stage-world.ts`、`scenes/lamp.ts`、`scenes/city.ts` |
| `game.reducedMotion` | 减少动态效果 | 各画面 |
| `game.sprite`、`text`、Graphics | 绘制 | 各画面 |
| `createSkinUi`、`textRuns` | 幕表的滚动列表、自动换行的段落、一句话里不同颜色的数字、跟着字数变宽的牌子 | `scenes/paper-ui.ts`、`scenes/scene-cards.ts`、`scenes/chrome.ts` |
| `copyImageData2DPixels`、`game.browser.textureFromPixels` | 把布景缩成幕表卡片用的小图 | `scenes/curtain-art.ts` |
| `game.safe`、`game.screen` | 贴边的读数和按键躲开刘海与底部横条，背景铺满 | `scenes/screen-fit.ts`、`scenes/chrome.ts` 的 `house`、`band` |

## 制作过程

《一灯缀夜》在 Egret Wing 工作室中由 AI 智能体制作，即在本机运行的 OpenAI Codex CLI（见 `wing.project.json` 的 `synthesizedBy`），使用模型 gpt-6.2-astra。它依据一份第一方需求说明（保存在 `wing.project.json` 的 `brief` 字段），基于 Egret Engine 7.0.6。智能体用中文编写了设计文档（`design.zh-CN.md`，`design.md` 为其英文版）和八个里程碑的计划（`plan.json`），并把八个里程碑全部建成（在 `wing.project.json` 中均已标记完成）。随后构建在最后一个里程碑之后挂起：在那一轮收尾时，Wing 一次性读取智能体 604 MB 的会话日志，始终没有结束；Wing 此后已修复这一问题。Claude Code（Anthropic）把建成的工作室文件夹作为项目挂载，之后同一个智能体在 Wing 工作室中做了几轮打磨，各轮需求均由 Claude Code 撰写：按模板标准整理；界面层级，这一轮被损坏的 Codex 沙箱打断，还使各幕的瓦片图集无法访问；修复图集（Wing 此后会保留表格中指名的图片槽）；根据独立复核所做的最终一致性检查，去掉了存档版本梯，按熟练和休闲两种策略平衡整剧并收紧用时星，更正了文档，并把常量移入 `tuning.json`；以及最后一轮，让自动试玩恢复乘坐机关。Wing 的试玩截图在 `.wing/shots/`。代码、设计、测试、商店页和图片均由智能体完成，图片由它绘制，音乐和音效由它合成。Claude Code 把风格母图压缩成 JPEG（`assets/style.jpg`），让 `tools/verify-release.mjs` 接受模板的文件名（`style.jpg`、`design.zh-CN.md`），按代码更正了设计文档中的三处说法（HUD 显示什么、首领两形在 `rigs` 中裁切、哪些骨架带身段姿势），并撰写了本导读和设计文档的英文版。2026 年 12 月 8 日，Claude Code 在不改变像素的前提下缩小了图片，七具关节纸偶因此失去了关节，直到骨架签名刷新为止（见「替换图片或声音」）。同日的发布审查之后，Claude Code 又做了一轮修正：只有边缘一圈像素半透明的四张大背景改存为 JPEG，`ui-marks` 缩小一半；原商店横幅把弦苇画成持弓的射手，又放在 `assets/` 里随包发给每位玩家，现由用游戏自身图片合成的 `store/banner.png` 取代，三张商店截图在 Edge 中取自游戏及其自动试玩；Wing 的暂停和设置面板上不再压着触控键；英文的标题、幕表、天赋谱和终幕不再溢出；闪身、合剪和灯芯在每种语言里各只有一个叫法。代码、美术和文字与 Egret Wing 的其余部分一样，采用 Apache-2.0 许可。
