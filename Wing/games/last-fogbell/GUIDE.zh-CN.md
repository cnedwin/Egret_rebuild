# 雾钟末班 · Egret Wing 模板

**从码头到末班吊篮**

港口挂着白鹭引擎 7 的铜牌。点开齿孔船票出勤。灯边出现预警时，向来袭方向推右摇杆，找到守卫的眼灯，照稳后再搜抽屉。背包的琥珀色四角标出所选物件将占用的第一处空位，负重条末端的金色段是预计增重，红色限位记号表示超重。

关舱前最后四秒，距登舱圈边缘三米以内、前方无阻挡时，可以点「抓缆」让吊篮拉你一把。负载越重，拉得越慢。需要付费的班次仍要验票，关门前必须进入登舱圈。

进城后沿发光路标走到教学秤抽屉，点搜查，再把齿片装进背包。再次标记会点亮左上角的方位提示，右手操作区保持畅通。

《雾钟末班》（The Last Fogbell）是一款横屏俯视角 3D 单人撤离射击游戏。铅汐城沉在海雾里，玩家扮演打捞者折灯，每次从藏身处出勤，潜入一座城区：提着手电在雾里搜箱柜和遗骸，把物资按格子和重量装进背包，绕开或击倒巡逻的发条守卫，在城区时钟走完之前赶上四班渡口中的一班。每班开放窗口的最后 10 秒，钟楼大钟敲响，全区存活的守卫一起涌向这一班的泊位；最后 4 秒，站进渡口的光柱即登舱。成功归舱带回整包物资，倒下或错过末班只保住保险袋里的那一件。带回的材料在检钟桌上装成改造，逐步开放后两座城区，最终从炉庭带回母摆，装回藏身处那座停摆的钟。按文件清点：1 名打捞者；3 座城区（刻潮栈桥、折针廊市、悬摆炉庭，限时 9:00、10:30、12:00），共摆放 46 处障碍、60 处可搜的柜骸（每区 20 处）和 45 名守卫（11、16、18 名）；12 个渡口（每区 4 班）；3 种枪械；6 种守卫（含首领倒悬司摆）；10 种物资；5 种搜查模板；8 项检钟桌改造（4 组、每组 2 级）；11 张内容表、255 条双语文案、9 个调节滑杆；49 个代码模型槽位；42 个图片槽位、32 个音效槽位（对应 39 个合成配方）和 7 个音乐槽位；9 个画面；以及 `plan.json` 中的 13 个系统。舞台为 960×540 横屏，支持键盘鼠标、手柄和触屏双摇杆。

## 高光时刻

`wing.project.json` 的需求说明写明了这款模板必须做到、并且自动试玩里也要看得到的时刻：手电的光柱切开浓雾，照到的地方雾气翻滚，远处守卫的眼睛在雾里亮起；撤离倒计时最后 10 秒，钟楼的大钟敲响，全城的发条守卫一起朝撤离点涌来；玩家冲进撤离光柱的一刻镜头拉远、时间放慢；结算时带回的战利品一件件落进背包格子。

- **灯切浓雾。** 折灯的手电是一盏投射阴影的聚光灯，照在一层体积雾里。光锥全角 36°、有效距离 18 米，地面上的扇形光面逐条截到墙边，转身时光沿墙缘滑动。灯扫过的街面会暂时清开，约 0.8 秒后雾重新合拢。
- **雾卷。** 光锥两侧的边缘不断生出一缕缕卷雾，向外翻卷再折回，扫灯越快卷得越大；灯外的远雾随气流缓慢旋转。
- **雾中眼灯。** 20 米内视线无遮挡的守卫先露出一对朱红眼灯，身形要等它走到 5.5 米内或被手电照到才从雾里显出来；隔着实墙时，眼灯和身形都看不见。准星读出灯锥里离光轴最近的那名守卫，地上加一圈锁定环。
- **末钟。** 当班渡口剩 10 秒时，钟楼的大钟在余 10、6、2 秒各敲一次，钟声从钟楼的位置传出；钟槌摆动，渡口地面亮起 10 道铜色刻度，每过一秒熄一道。
- **集结。** 第一声钟响的那一步，全区每名存活的守卫都放下手里的事，沿街走向泊位四周的散开点；路上看得见、够得着玩家时照样出手。倒下的守卫留在原地。
- **入光柱与起吊。** 最后 4 秒，渡口的青绿光柱放大、脉动；折灯站进半径 2.4 米的圈内即登舱。这一刻游戏速度降到 0.28 倍，镜头在约 1.2 秒现实时间内升高 8 米并向后退 4 米，吊台和折灯一起升起，追来的守卫在慢镜中走完最后半步。
- **逐件落格。** 归舱货单把背包按归舱时的列数行数展开，每件物资按它在包里的原格位，默认每隔 0.18 秒落下一件，伴随一声按重量变调的落格声；保险袋里的那件落在单独带扣的格子里。

| 环节 | 位置与时机 |
| --- | --- |
| 灯与雾 | `src/street.ts` 的 `createStreet` 调用 `dockWeather`（`src/dockfx.ts`）：`createVolumetricFog3D` 建高度雾，`createSpotLight3D` 建 `castShadow` 的聚光灯；它的 `update` 每帧把灯放到灯头并朝灯向，41 条采样线用 `freeDistance` 截到墙边，改写扇形光面的顶点。灯口的光晕、光束里渐淡的雾光和落在地上的光由 `street.ts` 的 `shine` 画。光锥参数来自 `salvagers` 行的 `lightRange`、`lightAngle`，雾浓度和灯亮度来自滑杆 `fogDensity`、`lampIntensity` |
| 清开与回填 | `streetFogBank`（`src/fogBank.ts`）把一张 145×145（低画质 105×105）的雾密度图钉在铺地坐标上，走动和转身不会拖着清开的区域走；每个采样经 `localClearance`（`src/sim/mist.ts`）按 `mistRefill`（0.8 秒）回填 |
| 卷雾 | `dockWeather` 的 `update` 每隔 `mistRefill / 8`（低画质为 `/ 5`）在光锥两侧各生一缕卷雾，落点被墙挡住的不生；再按 `mistCurl`（`sim/mist.ts`）的横移、前移、抬升和透明度让它翻卷 0.8 秒后消失，`sweep`（扫灯角速度）越大卷得越强；其余雾团绕固定点旋转，被灯照到时变淡 |
| 眼灯与身形 | `street.ts` 的 `update`：`visible` 判定视线，`fogSight`（`src/sim/fogSight.ts`）给出身形透明度（`streetRules` 的 `nearBody` 5.5 米、`fadeMeters` 2.5 米，或灯锥内随距离淡出）和眼灯是否可见（`eyeRange` 20 米，集结中 `rallyEyeRange` 25 米）。只露眼灯时眼灯放大并加红色灯芯，集结中再闪烁放大；每种守卫的眼灯高度和前伸取自 `enemies` 的 `eyeHeight`、`eyeFront`；眼灯外的红晕和甲板上的反光由 `shine` 画 |
| 灯下目标 | `src/rules.ts` 的 `fight` 在灯锥内选离光轴最近、视线无遮挡的守卫写入 `litThreatId`；`street.ts` 的 `update` 在它脚下画锁定环，前摇时锁定环脉动 |
| 钟响 | `rules.ts` 的 `tick`：当班渡口剩余时间不超过 `bellSeconds`（10）时设置 `rallyExitId`，并在余 10、6、2 秒各发一次 `bell` 事件，声源为本区 `kind` 为 `tower` 的障碍。`src/sound.ts` 用 `bronzeBell` 合成钟声，放进一个衰减很缓的 `createPositionalAudio3D` 声源；`street.ts` 的 `effect` 记下钟响时刻，`update` 让钟槌摆动并显示倒数刻度 |
| 集结 | `src/sim/guards.ts` 的 `guardStep`：有 `rallyExitId` 时每名守卫进入 `rally`，目标是泊位周围相距 3 米、按序号错开的点（不可走时退回泊位本身），听到钟声的那一步清掉前摇立刻起步；窗口结束后集结的守卫在原地转入 `search` |
| 取景 | `streetFraming`（`src/sim/framing.ts`）在玩家离泊位 18 米内时，把泊位、玩家和视线内正在集结的守卫一起框进画面，在 0.6 秒内拉宽 |
| 登舱 | `rules.ts` 的 `tick`：余时不超过 `boardSeconds`（4）且玩家在 `exits.radius`（2.4 米）内时调用 `settle`（`src/sim/settlement.ts`），收费班在这一刻才从普通背包扣船资；`street.ts` 的 `update` 放大光柱、提亮圈边，并随起吊抬高吊台 |
| 起吊慢镜 | `src/scenes/mission.ts` 的 `update`：胜负已分后按现实时间累计 `landing`，`landingCue`（`src/sim/presentation.ts`）给出 `liftSpeed`（0.28）和在 `liftSeconds`（1.2 秒）内平滑上升的 `lift`；`g.timeScale` 设为慢速，`world.update` 用慢放后的时间推进雾、抛壳和步态。`streetFraming` 让镜头高度加 `lift × 8`、后退 `lift × 4`；`street.ts` 抬起折灯，并让集结的守卫沿朝向走完最后半步而不穿墙。结束后进入 `manifest`（失败时 0.75 秒后进入 `end`） |
| 落格 | `src/scenes/screens.ts` 的 `manifest` 画面：`manifestLayout`（`src/sim/manifest.ts`）按原格位排好货单，`cargoCue` 让第 i 件在 i × `manifestInterval`（0.18 秒）开始、0.22 秒内从 34 像素高处落下并显现，落定时播放 `cargoDrop`，音高随重量和是否保险而变，格边亮一下。「跳完清点」直接摆满，摆满后变为「重看清点」 |

**打击手感。** 开枪时 `street.ts` 的 `effect` 在枪口亮 0.055 秒火光、拉一道示踪线、迸出火花，并从枪侧抛出弹壳；弹壳受重力落地弹跳并发出声音。命中时守卫闪白 0.085 秒并后仰，规则按 `enemies.knockback` 把它沿弹道推开（`fight`，一般 0.35 米，罩炉卒 0.12 米）；打在墙上留弹孔贴花。屏幕只在两种情况下震动：玩家受伤（幅度为滑杆 `hurtShake`）和倒悬司摆在 10 米内敲地；敲地的圆环罩住折灯时，画面另顿帧 0.045 秒（`game.hitStop`）。拾取时物品图标从画面中央飞向背包按钮或背包里它的格子（`scenes/mission.ts` 的 `effect`）。

**减少动态效果。** `game.reducedMotion` 打开时，登舱不放慢、不起吊，直接交割（`landingCue`）；货单直接显示每件的原格位（`cargoCue`）；卷雾不生成，钟槌不摆，钟声不让眼灯闪烁，取景不随泊位拉宽，受伤和敲地都不震屏、也不顿帧，街灯和登舱信号的光不脉动，枪口、命中和钟响不闪光，拾取飞行缩短到 0.12 秒，复鸣的摆不摆动。`tests/presentation.test.ts` 检查前两项。

**自动试玩。** Wing 自行游玩（`wing.autoplay`）时，标题在 0.3 秒后出勤，首趟用种子 5（`demoSeed`，`src/autoplay.ts`），存入独立的 `demonstration` 存档位。`demoInput` 只给玩家能给的输入：转灯扫雾、去秤抽屉搜取、投保、遇守卫瞄准射击、按班表走向渡口。`demoSpeed` 设定固定步的播放速度：开头 3.1 秒 3 倍，开秤抽屉后 0.85 秒 1 倍，长途 20 倍到 2200 倍；首班秤盘吊篮离岸前 14 秒（`postWatchStart`）起进入守岗镜头，钟响前 3 倍，钟响后 1.4 倍一直跟到入光柱；镜头此时同时框住两侧的守岗和吊篮（`demoWatchGate`）。守岗期间它关掉自动扳机，灯轮流对准换防的听盏犬和吊篮另一侧最近的守卫，最后 4 秒转向渡口。`captureDemoBeat` 记录扫灯、两岗、第一声钟、收口、起吊和落格几个画面。之后的出勤按 2400 倍推进，起吊加速 5 倍、落格间隔缩为四分之一，用带回的材料安装台架和枪械图纸，经廊市去炉庭取回母摆，装回钟架后再去栈桥走一次远柜。`tests/demo.test.ts` 检查首趟在一分钟内展示灯下眼灯、真实搜柜、全城调头和七件货单，以及末钟连续跟拍至少四秒后入圈。

## 试玩与克隆

点「进城出勤」的票根，第一次出勤有九分钟。沿箭头走到抽屉旁，等右下角按钮换成「搜查」再点。

| 操作 | 键盘鼠标 | 手柄 | 触屏 |
| --- | --- | --- | --- |
| 移动 | WASD 或方向键 | 左摇杆 | 左下摇杆 |
| 瞄准 | 鼠标指向地面 | 右摇杆 | 右侧摇杆 |
| 击发 | 鼠标左键、J | RT | 手动模式下把右摇杆推过 84%，或击发热区 |
| 切换手动／自动射击 | V | RB | HUD 开关 |
| 翻滚 | 空格 | B | 翻滚键 |
| 蹲行 | C | 按下左摇杆 | 蹲行键 |
| 装填 | R | X | 装填键 |
| 交互（搜查、拾取、确认船资） | E | A | 情境键 |
| 投保、用药 | I、F | 在背包里操作 | 在背包里操作 |
| 背包、城图 | Tab、M | Y、View | HUD 按钮 |
| 暂停 | Esc | Start | 右上角按钮 |
| 背包内 | 方向键选格，回车或 E 放入，R 旋转，Delete 丢弃，F 使用 | 十字键选格，A 放入，LB 旋转，按下左摇杆丢弃，X 使用，RT 直接扣入保险袋，RB 切射击模式，B 关闭 | 拖放或点选 |

自动射击是默认模式：准星偏差在 6° 以内、弹道首个命中体正是灯下的守卫时自动开火，射速和弹耗与手动相同（`fight`）。城图上 H 或 X 切换「追踪母摆」，N 标记北岸补料抽屉。

标题就是可以操作的栈台：折灯站在绞盘旁，移动鼠标或右摇杆就能扫开雾，左上栏写着游戏名、上次停留的地点和目标。按「进城出勤」、回车、A，或在栈台上走满 2 米即出勤；有存档时改为「继续」，回到保存的街口或藏身处，左栏另有「新的夜班」，确认后从空仓库重新开始。Wing 的「设置」和「制作人员」在标题前排（`front`），暂停菜单另有「保存并回到栈台」。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」三个按钮。克隆会生成一个属于你的项目，模板本身保持不变。本模板的 `wing.project.json` 写有 `"exampleOf": "shooter3d"`，它是 `shooter3d` 骨架的第一个范例模板。Wing 为新的 3D 游戏挑选骨架时，看从需求里读出的第一类型：类型为射击（shooter）时用 `shooter3d`（`Wing/server/game-studio.mjs` 中的 `SKELETON_OF_3D`）。`copyTemplateExample` 随后把以 `shooter3d` 为 `exampleOf` 的模板复制到工作室的 `.wing/studio/engine/template/last-fogbell/`：`src/`、`tests/`、两种语言的导读和设计文档、`plan.json`、`tables.json` 和 `release.json`，不含美术。任务说明请智能体先读 `GUIDE.md`，从中了解这类游戏怎样从骨架长成、各系统在哪、内容怎样放在表里并接受测试，同时不得取用本作的名字、内容、数值和美术。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：960×540 的 `wingPlay3d`，`fit: 'expand'` 铺满各种屏幕，`pixelRatio: 'screen'` 让字按屏幕像素画，窗口变化时 `arrange` 调用 `placeEdges`；暂停键在右上角；只做一次的 `bindTuning`、`loadData`、建状态、`wing.progress.configure({version: 1})`；每次 `setup`（Wing 每换一个画面、每换一种语言都会重跑）按语言选标题字体（`useLanguage`）、定义音效、设置主题（`ticketTheme`）、重排 Wing 的面板、加入暂停菜单项「保存并回到栈台」、注册画面并进入 `title`。每帧 `wing.scenes.step`，再经 `wing.state` 上报 `report()`、`phase`、`scene`、`outcome`、`shiftOutcome` 和 `voyageOutcome` |
| `src/stage.ts` | `W`、`H`（960、540） |
| `src/edges.ts` | 贴边：`corner`（贴着安全区一角的图层）、`coverWindow`（盖满窗口的背景图）、`windowPaint`（随窗口重画的底板）、`spare` 与 `shift`（安全区比设计尺寸多出多少）、`onWindow`；`projectToViewport3D` 的结果也在这里换成设计坐标 |
| `src/data.ts` | `content`（规则读取的表行，以及当前城区 `map` 和当前枪械 `weapon`）；`loadData`（经 `wing.table` 读表）；`lootKind`、`containerKind`、`enemyKind`；`useDistrictKit` |
| `src/state.ts` | 唯一可序列化的状态：`createState`、`state`、`report`（每帧上报的检查键）；类型 `Item`、`Crate`、`Guard`、`Input`、`SimEvent`、`Receipt` |
| `src/rules.ts` | `FIXED_STEP`（1/30 秒）；`startRun`（保留永久账本、按种子摆放柜子和守卫）；`restoreSave`（逐项校验存档形状）；`step`（在显示帧之间保留按下沿）和 `tick`：时钟与渡口、末钟、移动与翻滚（`move`）、灯下目标与射击（`fight`）、船资授权、搜查与背包、守卫、胜负 |
| `src/persistence.ts` | `checkpoint`、`resumeSession`：`auto` 存档位，自动试玩用 `demonstration` |
| `src/autoplay.ts` | `demoInput`（自动试玩和平衡测试共用的策略）、`demoSpeed`、`demoSeed`、`demoWatchGate`、`demoFarePage`、`captureDemoBeat`、`demoBlueprint`、`demoKit`、`voyageOutcome` |
| `src/sim/catalog.ts` | `catalog`（导出包内嵌的启动数据、浏览器中的 `boot.json`，或 Node 下的 `tables.json` 与 `tuning.json`）、`bindTuning`（`wing.tune` 与 `onTune` 实时更新）、`feel` |
| `src/sim/geometry.ts` | 距离与角度；`free`、`wallDistance`（墙体射线）、`visible`（视线）、`slide`（移动与滑墙）、`walkingDistance`、`pathDirection`（寻路方向）、`shotRay`（首个命中体）、`firingPoint`；`setStreetQueries` 接入引擎查询，没有时用同一份墙表的纯几何和拐角图 |
| `src/sim/controls.ts` | `readControls`（键盘、手柄、触屏双摇杆和鼠标统一成 `Input`）、`worldMouse`（按在按钮上的按压归按钮所有）、`AIM_TRIGGER` |
| `src/sim/guards.ts` | `hear`（声音传播，隔墙打折）、`guardStep`（巡逻、查声、交战、呼号与侧门包抄、搜索、集结、前摇与出手、司摆背扣跟随） |
| `src/sim/strikes.ts` | `strikeOutline`（扇形打击区被墙裁切后的轮廓）、`strikeReaches`、`damagePlayer`（翻滚免伤和护甲减伤） |
| `src/sim/packing.ts` | `makeCrate`（按种子和柜号掷出内容）、`nearest`、`interrupt`、`pocketDenial`、`packing`（搜查进度、拾取、摆放与旋转、投保、丢弃、用药与拆针匣） |
| `src/sim/cargo.ts` | `fits`、`placeFirst`、`cargoWeight`；出勤前的整备物资（`stageCargo`、`unstageCargo`、`stagingDenial`） |
| `src/sim/ferries.ts` | `timetable`、`currentFerry`、`atFareDesk`、`authorize`、`validateFare`、`payFare`、`bellSeconds`、`boardSeconds`、`reachableFerry`（按实际步行路程判断赶得上哪班）、引导与路标（`guideTarget`、`introDrawer`、`northSalvage`、`packSailing`） |
| `src/sim/settlement.ts` | `settle`：按唯一出勤号交割，付船资、冻结货单、入库、记胜绩、更新通航 |
| `src/sim/workbench.ts` | `planStatus`、`installPlan`、`equipment`（由已装改造算出护甲、背包和可用枪械）、`updateRoutes`、`selectFieldKit`、`installHeart` |
| `src/sim/pendulum.ts` | 母摆：`equipPendulum`（扣在司摆背上）、`approachingClasp`、`canUnhook`、`claspPosition`、`releaseClasp`、`weightSource` |
| `src/sim/fogSight.ts`、`src/sim/mist.ts` | 雾中可见度；灯雾回填与卷雾曲线 |
| `src/sim/framing.ts`、`src/sim/presentation.ts`、`src/sim/manifest.ts` | 街面取景；起吊与落格的时间曲线；货单格位 |
| `src/street.ts` | `createStreet`：一座城区（或标题栈台）的 3D 场景：铺地、障碍与钟楼、街灯、渡口与光柱、柜子、守卫、枪和折灯；事件反馈（`effect`）、鼠标指地（`aimAt`）和每帧的 `update`（镜头、眼灯、扇区、布娃娃、弹壳、雾灯） |
| `src/nativeStreet.ts` | `connectStreetQueries`：用引擎的物理世界、导航网格和角色控制器回答规则的移动、寻路和射线查询 |
| `src/dockfx.ts`、`src/fogBank.ts` | `dockWeather`：体积雾、手电聚光灯、扇形光面、卷雾和远雾；`streetFogBank`：钉在地面上的雾密度图 |
| `src/softLight.ts` | `softLights`：灯晕、地上的光和湿甲板的反光，整条街一次画完 |
| `src/rainGear.ts`、`src/softGear.ts` | 折灯：`makeFoldlamp` 搭身体、灯和背包并摆姿势；`softGear.ts` 是软装备，雨帽 `putOnHood`、围巾 `windScarf`、飘着的两端 `scarfTails`、背带 `buckleStraps`，以及油布 `oilskin` 和毛线 `woollen` 两种材质 |
| `src/softGearCut.ts`、`src/softGearMesh.ts` | 软装备的版型：点、粗细、颜色和网格疏密；按版型预先算好的网格，由 `tests/soft-gear-mesh.mjs` 写出 |
| `src/patrolArt.ts`、`src/bellSpire.ts`、`src/quayForm.ts` | 守卫的活动部件和姿势 `makeWatch`；钟楼；几种模型共用的壳、关节和滚边 |
| `src/models.ts`、`src/marketModels.ts`、`src/clockBench.ts` | 用建模工具搭的模型：栈桥、四种守卫的机身、柜子、渡口、钟楼与钟槌、地标；廊市和炉庭的铺地与地标、罩炉卒、倒悬司摆、母摆、簧梭枪和分盘铳；检钟桌与摆杆，以及复鸣画面 `drawClockBench` |
| `src/kit/model3d.ts` | Wing 的建模工具（kit 第 2 版）：`defineModel`、`worldLook` |
| `src/sound.ts` | 39 个合成配方（`installSounds`）；`playScore`（分场配乐，经引擎混音器解码交叉淡入，解码失败时淡出）；`createStreetAudio`（3D 声场：监听者跟随折灯，街面声源带位置，钟声单独一个远距离声源） |
| `src/scenes/screens.ts` | 注册 `title`、`manifest`、`end`、`home`、`supplies` 和 `finale`；`launch`（开始一次出勤） |
| `src/scenes/workshop.ts` | 注册 `workbench`（工台改造）和 `prepare`（备航选区） |
| `src/scenes/mission.ts` | 注册 `mission`：HUD、触屏摇杆、背包与城图、按键，按固定步推进规则，把事件转成反馈、存档和统计，胜负后的起吊 |
| `src/scenes/pack.ts` | `notebook`：背包页（格子、保险袋、拖放、旋转、丢弃确认）和城图页（街道、班表、船资、路标） |
| `src/scenes/sticks.ts` | `glassControls`：触屏双摇杆、击发热区和登舱方向提示，基于指针事件 |
| `src/scenes/field.ts`、`src/scenes/boarding-pass.ts` | `fieldMarks`：守卫的名字、距离和方向箭头，避开四周的面板；`boardingPass`、`harborMark`：标题的船票按钮和角标 |
| `src/scenes/paper.ts`、`src/scenes/theme.ts`、`src/scenes/shell.ts` | 绘制工具（`art`、`pic`、`label`、`button`、`plate`……；压在画面上的字用 `outlined`，一行里突出数字用 `figures`、`numbers` 和 `change`，货格用 `grid`、`cargoCard` 和 `pouch`；`pic` 的 `cover` 让城图和旧画按框裁取、不拉伸，`cargoPic` 让物资图保持方形并随件转向）；`ticketTheme`；按主题重排 Wing 的暂停、设置和制作人员面板（每次 setup 包装 Wing 交给它的 `show`，面板只排一次），暂停键换成 `hud-pause` 图签 |

`game.mjs` 只导入 `src/main.ts`。`types/` 存放引擎的类型声明。下文的模块路径均从 `src/` 算起。

**画面。** 共 9 个。`title`（可操作的栈台，带 `front` 和 `resume`，不可暂停）出勤进入 `mission`（城区出勤），有存档时续玩回到 `mission` 或 `home`。成功登舱后起吊进入 `manifest`（归舱货单），失败进入 `end`（失联货单，主按钮「再次出勤」）。`home`（藏身处）通向 `prepare`（备航选区）、`workbench`（工台改造）、`finale`（母摆钟架）和标题；`prepare` 选城区和枪，经 `supplies`（整备物资）或直接出勤；`finale` 在仓库有母摆时「装回母摆」，之后「再度出勤」。

**状态。** 全部数据都在 `state.ts` 的一个对象里。永久账本跨出勤保留：仓库（`warehouse` 按种类计数，`stockItems` 保留每件实物的编号）、已装改造、已通城区、各区胜绩、母摆是否复鸣、最近的货单和收据、累计带回重量和战绩。其余是这一趟出勤：种子、出勤号、折灯的位置、朝向、速度、生命和姿态，时钟，弹匣和余弹，守卫（位置、生命、感知状态、记忆点、前摇与冷却），柜子和其中的物品，背包与保险袋，当前、授权和集结的渡口。`startRun` 保留账本、重置其余部分。`checkpoint` 经 `wing.progress` 把整个对象写进 `auto` 存档位：出勤时、开柜、拾取、装包、付费、渡口开放、钟响、胜负已分、暂停菜单的「保存并回到栈台」，以及城内每 5 个游戏秒；保存失败时提示「存档未写入，请再试一次」。`restoreSave` 对照 `createState` 的形状逐项检查类型，并核对城区和枪械存在，缺字段的存档一律拒收，因此续玩不会重新掷柜子或刷新巡逻。

**规则与画面。** 所有输入、自动试玩和测试都经过 `rules.ts` 的 `step(state, input, dt)`，以 1/30 秒固定步推进并返回事件；一次轻点即使落在两个规则步之间，按下沿也保留到下一步（`rules.ts` 的 `step`）。`sim/` 和 `rules.ts` 不加载引擎的值，测试直接导入它们。规则需要的移动、寻路和射线由 `sim/geometry.ts` 回答：城区画面打开时，`nativeStreet.ts` 用引擎的物理世界、导航网格和角色控制器接管这些查询；Node 测试中没有引擎，同样的查询走同一份墙表上的纯几何（轴对齐墙体的射线求交、逐轴滑墙和拐角图寻路）。`street.ts` 只读状态和事件，把它们转成模型、灯、粒子、贴花、声音和镜头。

**界面。** `scenes/theme.ts` 的 `ticketTheme` 交给 `wing.ui.theme`，颜色取自铅汐城工票。标题字体中文用宋体、英文用 Times New Roman（`scenes/paper.ts` 的 `useLanguage`），其余文字用微软雅黑；每种都写成 CSS 字体族列表，后面接其他系统的同类字体和浏览器的衬线或无衬线字体，没有这些字体的手机仍显示同一类字体。

| 令牌 | 值 |
| --- | --- |
| `primary` / `onPrimary` | `0xff942f` / `0x251b11` |
| `secondary` / `onSecondary` | `0x1f3c57` / `0xf0f6ec` |
| `danger` / `onDanger` | `0xa83931` / `0xfff5e9` |
| `surface` / `onSurface` / `muted` | `0x0b192b` / `0xf8f2dc` / `0xc1ddec` |
| `font` | 大标题 46，标题 32，正文 24，注释 21 |
| `radius`、`height` | 4；主按钮 90，次按钮 76，文字键 76 |

## 系统

测试文件位于 `tests/`。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 出勤与续航（`remainingSeconds`） | `startRun`、`tick` 的时钟、`restoreSave`；`checkpoint`、`resumeSession`；`screens.ts` 的 `launch` 和标题的 `resume` | `maps.seconds` | `clock.test.ts`、`ferry.test.ts`、`foundry.test.ts`、`loadout.test.ts` |
| 行走与翻滚（`stance`） | `rules.ts` 的 `move`；`nativeStreet.ts` 的角色控制器；`readControls`；`glassControls` | `salvagers` 的 `walk`、`crouch`、`accel`、`brake`、`radius`、`roll`、`rollSeconds`、`rollCooldown`、`immuneStart`、`immuneEnd` | `movement.test.ts`、`controls.test.ts` |
| 灯下辨位（`litThreatId`） | `fight` 中的灯锥选择；`street.ts` 的眼灯与锁定环；`dockWeather`；`streetFogBank`；`fogSight`；`mistCurl` | `salvagers.lightRange`、`lightAngle`；`streetRules` 的 `eyeRange`、`rallyEyeRange`、`nearBody`、`fadeMeters`；滑杆 `fogDensity`、`lampIntensity`、`mistRefill` | `lamp.test.ts`、`combat.test.ts`、`watch.test.ts` |
| 枪械与交火（`magazineRounds`） | `fight`、`shotRay`；`strikeReaches`、`damagePlayer`；`street.ts` 的 `effect` | `weapons`；`enemies.knockback`；`streetRules` 的 `triggerDegrees`、`hitRadius`、`drySeconds` | `combat.test.ts` |
| 街巷警戒（`guardAlert`） | `hear`、`guardStep`；`pathDirection` 与导航网格 | `enemies`；`streetRules`；`maps` 的 `patrols`、`sideDoors`、`berthWatch` | `alert.test.ts`、`watch.test.ts` |
| 搜查与装袋（`carriedGrams`） | `packing`、`makeCrate`；`fits`、`placeFirst`；`notebook` 的背包页 | `loot`、`containers`、`maps.crates`；`salvagers` 的 `cols`、`rows`、`capacity`、`interactRange` | `packing.test.ts`、`cargo-grid.test.ts`、`loadout.test.ts` |
| 保险保全（`insuredItemId`） | `packing` 的投保分支、`pocketDenial`；`settle` 中的保留件 | `loot` 的 `w`、`h`、`grams` | `insurance.test.ts` |
| 渡口轮班（`openExitId`） | `currentFerry`、`authorize`、`validateFare`、`payFare`、`reachableFerry`；城图页 | `exits` | `ferry.test.ts`、`foundry.test.ts` |
| 末钟集结（`rallyExitId`） | `tick` 中的钟响；`guardStep` 的 `rally`；`streetFraming`；钟声与钟槌 | 滑杆 `bellSeconds`、`boardSeconds`；`maps.walls` 中的 `tower` | `rally.test.ts`、`watch.test.ts`、`demo.test.ts` |
| 归舱交割（`lastRecoveredGrams`） | `settle`；`landingCue`、`cargoCue`；`manifestLayout`；`manifest` 与 `end` 画面 | 滑杆 `liftSeconds`、`liftSpeed`、`manifestInterval` | `settlement.test.ts`、`presentation.test.ts` |
| 工台改造（`installedUpgradeCount`） | `installPlan`、`planStatus`、`equipment`；`workbench` 画面 | `upgrades` | `workbench.test.ts` |
| 城区通航（`accessibleDistrictCount`） | `updateRoutes`（交割和安装后调用）；`prepare` 画面 | `maps.requireUpgrade`、`requireWin` | `workbench.test.ts`、`clock.test.ts` |
| 母摆复鸣（`heartInstalled`） | `sim/pendulum.ts`；`installHeart`；`finale` 画面与 `drawClockBench` | `enemies` 中倒悬司摆的 `rearCargo`、`rearArc`、`inspectionPause`；`loot.heart` | `foundry.test.ts`、`balance.test.ts` |

每个检查键都由 `main.ts` 经 `wing.state` 逐帧上报：`state.ts` 的 `report()`，另加 `scene`、`phase` 和 `outcome`。`outcome` 是这一趟出勤的结果（`playing`、`won` 或 `lost`）；`voyageOutcome` 在母摆复鸣前把成功的出勤仍记作 `playing`，复鸣后才报 `won`。Wing 的试玩按 `plan.json` 的约定检查每个键是否变化、增加或减少。

## 内容即数据

`tables.json` 共 11 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 一行是 | 列 | 读取方 |
| --- | ---: | --- | --- | --- |
| `salvagers` | 1 | 打捞者 | `id`、`zh`、`en`、`hp`、`walk`、`crouch`、`accel`、`brake`、`radius`、`roll`、`rollSeconds`、`rollCooldown`、`immuneStart`、`immuneEnd`、`lightRange`、`lightAngle`、`cols`、`rows`、`capacity`、`interactRange`、`stepMeters`、`stepNoise`、`crouchNoise`、`rollNoise`、`supply`、`reserveLimit`、`cardArt`、`model` | `move`、`fight`、`damagePlayer`、`packing`、`equipment`、`street.ts` |
| `maps` | 3 | 一座城区 | 见「一座城区的行」 | `startRun`、`geometry.ts`、`connectStreetQueries`、`createStreet`、`guardStep`、`updateRoutes`、城图、复鸣画面、自动试玩 |
| `exits` | 12 | 一班渡口 | `id`、`zh`、`en`、`x`、`z`、`start`、`end`、`fee`、`radius`、`district`、`shift`、`quantity` | `sim/ferries.ts`、`tick`、`settle`、`createStreet`、城图、备航选区 |
| `weapons` | 3 | 一种枪械 | `id`、`zh`、`en`、`damage`、`interval`、`clip`、`reload`、`range`、`noise`、`shotSound`、`cardArt`、`model` | `fight`、`shotRay`、`createStreetAudio`、`createStreet`、备航选区 |
| `enemies` | 6 | 一种守卫 | 共有：`id`、`zh`、`en`、`hp`、`speed`、`sight`、`fov`、`hearing`、`damage`、`range`、`windup`、`cooldown`、`knockback`、`eyeHeight`、`eyeFront`、`model`；各自的列见下文 | `guardStep`、`hear`、`strikes.ts`、`fight`、`pendulum.ts`、`createStreet`、`createStreetAudio` |
| `loot` | 10 | 一种物资 | `id`、`zh`、`en`、`w`、`h`、`grams`、`cardArt`；`rounds`（针匣）；`healing`、`useSeconds`（干绷带） | `makeCrate`、`packing`、`cargo.ts`、`payFare`、`installPlan`、`settle`、背包和货单 |
| `containers` | 5 | 一种搜查模板 | `id`、`seconds`、`min`、`max`、`weights` | `makeCrate`、`packing` |
| `strings` | 255 | 一条界面文字 | `id`、`zh`、`en` | `wing.text` |
| `credits` | 1 | 一行署名，英文写在 `roleEn`、`nameEn` | `role`、`name`、`roleEn`、`nameEn` | Wing 的制作人员面板，按玩家选的语言显示 |
| `upgrades` | 8 | 一张检钟桌蓝图 | `id`、`zh`、`en`、`group`、`requires`、`cost`、`cardArt`；效果列 `bench`、`weapon`、`armor`、`cols`、`rows`、`capacity` | `sim/workbench.ts`、`settle`、`workbench` 画面、`demoBlueprint` |
| `streetRules` | 1 | 街巷警戒与打击的规则 | `id`、`callInterval`、`callRange`、`nearSight`、`nearNoticeRange`、`nearNotice`、`walkNotice`、`crouchNotice`、`occludedHearing`、`searchSeconds`、`patrolFactor`、`searchFactor`、`lostSightSeconds`、`hitRadius`、`searchNoise`、`triggerDegrees`、`drySeconds`、`eyeRange`、`rallyEyeRange`、`nearBody`、`fadeMeters` | `guardStep`、`hear`、`fight`、`shotRay`、`fogSight` |

`streetRules` 只有一行，规则读取 `id` 为 `standard` 的那一行。

**一座城区的行。** 坐标以米计，x 向东、z 向南。

| 列 | 内容 |
| --- | --- |
| `id`、`zh`、`en` | 城区和它的名字 |
| `seconds` | 城区时钟（540、630、720 秒）；走完仍在城里即失败 |
| `spawn`、`bounds` | 出生点；可走范围（`left`、`right`、`top`、`bottom`） |
| `walls` | 轴对齐的障碍 `{id, kind, x, z, w, d}`。它们既是碰撞、视线和导航网格的来源，也决定显示的模型：`tower` 是钟楼（同时是钟声的声源和钟槌的位置），`wall`、`spool`、`shed`、`gauge`、`ticket`、`berth` 各有模型，廊市的 `cloth`、`arcade`、`sign`、`tax` 和炉庭的 `coal`、`hoist`、`measure`、`cradle` 是两区的地标，其余用秤房模型 |
| `crates` | `{id, kind, x, z, guaranteed}`：`kind` 是 `containers` 的一行，`guaranteed` 是必出的物资 |
| `patrols` | `{id, kind, route}`：`kind` 是 `enemies` 的一行，`route` 是巡逻点；出生在第几个巡逻点由种子决定 |
| `sideDoors` | 侧门点：第二名响应呼号的同伴从这里包抄，投签架从这里后撤 |
| `streets` | 城图上画出的街道折线 |
| `requireUpgrade`、`requireWin` | 开放条件：某项改造已装，且某区已有胜绩 |
| `berthWatch` | 仅栈桥：首班靠岸前 `lead` 秒，`guard` 改走 `route` 换防；自动试玩据此取景 |
| `lamps` | 仅栈桥：街灯的 `[x, z, 朝向]`；另两区的街灯摆在储物柜和渡口旁 |
| `clockWindow` | 复鸣画面钟面上这一区刻度的位置 |
| `cardArt`、`model` | 城图图片槽（`map-<id>`）和铺地模型槽（`ground-<id>`） |

**守卫各自的列。** 听盏犬：`listenPause`（查声到点后停下听 0.5 秒）、`stepSound`。投签架：`retreatDistance`（被逼近时经侧门后撤）、`aimWidth`（沿锁定的亮线出手，侧移可躲）。绕齿蠹：`flankDistance`（交战时向两侧错开）、`salvageCount`（残骸固定掉 1 件）、`stepSound`。罩炉卒：`salvage`（残骸必出蓝钢壳）、`strikeArc`（90° 的地面扇区，被墙裁切）。倒悬司摆：`salvage`（月刻镜）、`strikeArc`、`pulseEvery`、`pulseRange`、`pulseDamage`、`pulseTell`（每第 3 次出手改为 1.5 秒预兆、半径 4 米、28 点的敲地）、`rearCargo`（背着母摆）、`rearArc`（背后 110° 内蹲行可解扣）、`inspectionPause`（每个巡点停 2.8 秒）。

**表之间的连接。** `exits.district` 指向一座城区，`fee` 为空即免费，为 `key` 或某个物资编号时要在普通背包里备足 `quantity` 件；每区第一、四班免费，第二班要 1 把轴钥，栈桥第三班 1 枚蓄灯芯、廊市第三班 2 片齿片、炉庭第三班 2 枚蓄灯芯。`maps.crates[].kind` 指向 `containers`，`containers.weights` 和 `guaranteed`、`enemies.salvage` 指向 `loot`。`upgrades.cost` 的键是 `loot` 编号，`requires` 是其他蓝图，`weapon` 是 `weapons` 的一行；`maps.requireUpgrade` 指向一张蓝图。`cardArt` 和 `model` 是图片槽和模型槽的编号；`weapons.shotSound` 和 `enemies.stepSound` 是 `sound.ts` 中的配方名。`strings` 和 `credits` 由 Wing 读取；两行署名（策划与编写、绘制、作曲，中文一行、英文一行）写明是 Egret Wing 工作室的 AI，创作者可把 `name` 换成自己的名字。

**滑杆。** `tuning.json` 有 9 个值，经 `sim/catalog.ts` 的 `bindTuning` 读取，Wing 中改动后经 `onTune` 立即生效。

| 分组 | 键（默认值） |
| --- | --- |
| 夜雾与灯光 | `fogDensity`（0.036）、`lampIntensity`（28） |
| 受击反馈 | `hurtShake`（0.12） |
| 归舱清点 | `manifestInterval`（0.18 秒） |
| 灯雾与末钟 | `bellSeconds`（10）、`boardSeconds`（4）、`liftSeconds`（1.2）、`liftSpeed`（0.28）、`mistRefill`（0.8 秒） |

**数据从哪里来。** `sim/catalog.ts` 依次取导出包内嵌的启动数据、浏览器中游戏旁的 `boot.json`，或在 Node 下直接读 `tables.json` 和 `tuning.json`。`loadData` 再以这些行为回退向 `wing.table` 要每张表，所以在 Wing 中编辑过的行优先；`tests/catalog.test.ts` 用这一入口追加一座城区和一种枪械，确认它们进入规则，同时检查 `plan.json` 的 `scale.counts` 与每张表的行数相等。

**双语。** `wing.text(id, params)` 返回 `strings` 中对应行的 `zh` 或 `en` 并填入占位符；名称写在各内容行的 `zh`、`en` 上，按 `wing.language` 取用；`release.json` 存放双语商店文案（版本 1.0.0）。

## 改造指南

**挪动搜查键。** 在 `src/scenes/mission.ts` 调用 `hudButton` 时改位置。按钮的点击区和摇杆避开的区域共用同一个矩形。在宽屏触控设备上点新位置的「搜查」，进度数字变化时，右摇杆应保持居中。

### 新增一座城区

1. 复制 `maps` 中廊市或炉庭的一行，填上新的 `id`、`zh`、`en`、`seconds`、`spawn` 和 `bounds`。
2. 写 `walls`：每个障碍是轴对齐的矩形，`kind` 决定模型（见「一座城区的行」），至少放一个 `tower`，钟声从那里传出，钟槌也挂在那里。导航网格由 `connectStreetQueries` 按墙体外扩 0.48 米自动剖分，不用另画；Node 测试走同一份墙表。
3. 摆 `crates`（`kind` 取五种搜查模板之一，可写 `guaranteed`）、`patrols`（每名守卫一条巡逻路线）和 `sideDoors`，再写城图上的 `streets` 和复鸣钟面上的 `clockWindow`。
4. 在 `exits` 加四班：`district` 填新编号，`shift` 为 1 到 4，`start`、`end` 依次衔接，末班的 `end` 等于 `seconds`；`fee` 和 `quantity` 决定船资。
5. 写开放条件 `requireUpgrade`、`requireWin`。`updateRoutes` 在交割和安装后检查每座城区，两项都满足即开放。
6. 美术：`map-<id>` 图片槽，`model` 列指向的铺地模型槽。`createStreet` 按城区编号选铺地模型（栈桥、炉庭各有自己的，其余用廊市的），想要独有的铺地，就在 `marketModels.ts` 加一个 `defineModel`，并在 `createStreet` 里给 `paving` 赋值的那一行选用它。
7. 母摆只在 `id` 为 `foundry` 的城区扣到司摆背上（`sim/pendulum.ts`、`guardStep` 末尾）；新城区不受影响。
8. 调大 `plan.json` 中 `scale.counts` 的 `maps` 和 `exits`（`tests/catalog.test.ts` 比较）。`tests/balance.test.ts` 对 `content.maps` 中的每座城区都要求：用初始拨针器、刚好满足开放条件的装备打 12 个种子，胜 5 到 9 局、成功时刻落在首班开放到城区时限之间、净带回 1200 到 5500 克和 3 到 8 件；两种策略的连续出勤还要求走遍所有城区。自动试玩的 `demoInput` 在栈桥以外的城区先找储物柜和保险柜，新城区若布局不同，要相应调整它。

### 新增一种枪械

1. 在 `weapons` 加一行：`damage`、`interval`（射击间隔）、`clip`、`reload`、`range`、`noise`（枪声的听觉半径）、`shotSound`、`cardArt`（`weapon-<id>`）和 `model`（`gun-<id>`）。表中第一行是初始枪械。
2. 解锁它：在 `upgrades` 加一张 `group` 为 `gun`、`weapon` 填新编号的蓝图（见「新增一项藏身处改造」）。`equipment` 把已装蓝图的枪加入可选列表，备航选区的「切换枪械」在其中轮换。
3. 枪声：在 `sound.ts` 的 `recipes` 中加一个配方，名字填进 `shotSound`，并在 `wing.game.json` 和 `slots.json` 中声明一个 `audio_sfx` 槽，`sounds` 列出这个配方名。
4. 模型：`createStreet` 里的 `gun` 按 `model` 在拨针器、簧梭枪和分盘铳三个模型中选择，其他编号用拨针器的模型。要独有的外观，在 `marketModels.ts` 的 `reedGun` 旁加一个 `defineModel`，在那一行加分支，并声明 `model3d` 槽。
5. 余弹由 `salvagers.supply`（24）和 `reserveLimit`（72）决定，各枪共用；针匣每件补 12 发。
6. 调大 `plan.json` 的 `weapons`。`tests/combat.test.ts` 锁定拨针器的弹匣和装填，`tests/workbench.test.ts` 锁定分盘铳的 5 发弹匣和 48 点伤害。

### 新增一种守卫

1. 在 `enemies` 加一行共有的列：`hp`、`speed`、`sight`、`fov`（视野全角）、`hearing`（听觉倍率）、`damage`、`range`、`windup`（前摇）、`cooldown`、`knockback`、`eyeHeight`、`eyeFront` 和 `model`（`enemy-<id>`）。
2. 按需要组合各自的列（见「守卫各自的列」）：查声停顿、远程亮线与后撤、侧翼、残骸必出物、扇形重击、周期敲地、背负物品、巡点停留。全新的行为需要写在 `guardStep` 和 `strikes.ts` 里。
3. 在某座城区的 `patrols` 中放置它。
4. 模型：`patrolArt.ts` 的 `makeWatch` 按 `model` 去掉 `enemy-` 后的名字从 `cases` 选机身，没有对应项时用巡刻吏的形状。在 `models.ts` 中 `cup`、`quill`、`mite` 旁加一个 `defineModel`，加进 `cases`，要有会动的部件就在 `makeWatch` 里加一个分支返回姿势，并声明 `model3d` 槽（守卫槽标 `rig: true`，`wing.act` 播放 `attack`、`hit`、`die`）。脚步声用 `stepSound` 指向一个配方。
5. 调大 `plan.json` 的 `enemies`。`tests/balance.test.ts` 要求 12 个种子的出勤中遇到每一种守卫；`tests/alert.test.ts` 和 `tests/watch.test.ts` 是写行为测试的样例。

### 新增物资及其价值

1. 在 `loot` 加一行：`w`、`h`（占几格）、`grams`、`cardArt`（`item-<id>`）。可用的物资另写 `rounds`（使用时转入余弹）或 `healing` 与 `useSeconds`（静止使用、受伤或移动打断）。
2. 本作没有货币，一件物资的价值来自它的用途和重量：作为改造材料写进 `upgrades.cost`，作为船资写进 `exits.fee`，或在城里使用；它的 `grams` 计入负重上限，也计入货单的 `lastRecoveredGrams`、累计带回重量和 `level_win` 统计的 `score`。格子越大、越重，越要在背包里取舍。
3. 让它出现：在 `containers` 的 `weights` 中给它一个权重，或写进某个柜子的 `guaranteed`、某种守卫的 `salvage`。
4. 图片用 8 位非交错 PNG；不透明的背景、城图、蓝图和枪械整备图用基线 JPEG。文件名由 `data.ts` 的 `packagedArt` 决定（`bg-`、`map-`、`upgrade-`、`weapon-` 开头为 `.jpg`，其余 `.png`），`tests/art-profile.test.ts` 检查槽位文件与它一致、并在带 `assets/` 时检查格式。在 `wing.game.json` 与 `slots.json` 中声明 `sprite2d` 槽。
5. 调大 `plan.json` 的 `loot`。`tests/cargo-grid.test.ts` 和 `tests/packing.test.ts` 锁定现有物资的格子和克重；平衡测试要求每区净带回重量落在 1200 到 5500 克。

### 修改撤离规则和倒计时

1. **城区时限**是 `maps.seconds`；时钟走完仍在城里即失败（`tick`）。
2. **班次**在 `exits`：`start`、`end` 是游戏秒，窗口左闭右开（`currentFerry`），同一时刻只开一班；`radius` 是光柱半径；收费班的授权要在圈边 `radius + 1.2` 米内按交互确认，登舱时才扣件，保险袋里的物品不算船资。
3. **末钟和登舱窗口**是滑杆 `bellSeconds`（10）和 `boardSeconds`（4）。钟在余 10、6、2 秒敲响的分段写在 `rules.ts` 的 `tick`；地面刻度的数目等于 `bellSeconds`。
4. **起吊和货单**是 `liftSeconds`、`liftSpeed` 和 `manifestInterval`。
5. **失败时保住什么**写在 `settle`（`sim/settlement.ts`）：成功带回普通背包和保险袋，失败只带回保险袋里的一件。
6. `tests/ferry.test.ts` 锁定栈桥 15 秒的窗口，`tests/rally.test.ts` 锁定 485 秒的集结，`tests/foundry.test.ts` 锁定炉庭 540、585、630、675 秒的交接，`tests/presentation.test.ts` 锁定起吊和落格。改时间时一起改这些数字，以及 `design.zh-CN.md`「验收」中的表。

### 新增一项藏身处改造

1. 在 `upgrades` 加一行：`group`（`bench`、`gun`、`armor` 或 `bag`）、`requires`（前置蓝图）、`cost`（`{物资编号: 件数}`）、`cardArt`（`upgrade-<id>`），以及效果列：`bench`（台架等级）、`weapon`（解锁的枪）、`armor`（减伤百分比，伤害按 `ceil(伤害 × (100 − armor) / 100)` 计）、`cols`、`rows`、`capacity`（背包）。`equipment` 对每个效果取已装蓝图中的最大值。
2. 需要它才能进入的城区，把蓝图编号写进 `maps.requireUpgrade`。
3. 工台为每个不同的 `group` 显示一个抽屉，标签文字是 `strings` 中的 `drawer-<group>`；四个抽屉已排满左栏，第五组需要调整 `scenes/workshop.ts` 的布局。
4. 已装的蓝图不能重复购买，扣料只在 `installPlan` 中发生；自动试玩按表中顺序安装第一张备齐的蓝图（`demoBlueprint`）。
5. 调大 `plan.json` 的 `upgrades`。`tests/workbench.test.ts` 锁定八张蓝图、四个抽屉、两级护具的减伤和背具的格数与限重。

### 调整难度并用平衡测试验证

1. 难度的杠杆都在表里：守卫的生命、速度、视野、听觉、前摇和伤害（`enemies`）；识别所需秒数、呼号范围、搜索时长（`streetRules`）；每区守卫的数目和路线（`maps.patrols`）；柜子的掉落权重（`containers`）；城区时限和班次窗口（`maps.seconds`、`exits`）；折灯的生命、配弹和背包（`salvagers`）；改造的价格（`upgrades.cost`）。
2. 运行测试：在本地用能直接运行 TypeScript 的 Node 执行 `node --test "<模板文件夹>/tests/*.test.ts"`。
3. `tests/balance.test.ts` 有两项。第一项按区打 12 个种子，输出 `slice` 行（胜负数、时长、净带回重量和件数、遇到的守卫），断言每区胜 5 到 9 局、三区成功局合并中位时长在 510 到 645 秒之间、六种守卫都遇到过。第二项用强策略和休闲策略各从 12 份空档连续出勤，最多 15 趟，输出 `balance` 行，断言至少 8 份存档在前三次成功归舱内付清两级台架、至少 8 份在 15 趟内复鸣，且强策略的出勤胜率高于休闲策略。两种策略都只给玩家能给的输入（`demoInput`）。
4. 许多测试锁定了表中的具体数字，例如拨针器 8 发、投签架亮线 0.9 秒和 15 点伤害、听盏犬隔墙听距 9 × 2.2 ÷ 2。失败的测试会指出要更新的地方，`design.zh-CN.md`（英文版为 `design.md`）的「验收」一节也要一起改。

### 替换模型、图片或声音

1. **模型。** 没有导入模型时，`salvager-foldlamp` 用 `src/rainGear.ts` 的 `makeFoldlamp`，`city-belltower` 用 `src/bellSpire.ts` 的钟楼，钟槌仍由游戏控制。导入替换模型时使用 Y 向上、Z 正向朝前，在两份清单中指定相同文件。[早期 Tripo P1 网格](https://github.com/cnedwin/Egret_rebuild/blob/4a908e089dff06acbe8dbaec4a7e343ca988d769/contributions/egret-wing.json#L5277-L5415)已不再随附。
2. **图片**是 42 个 `sprite2d` 槽位，文件在 `assets/`。`scenes/paper.ts` 的 `art` 先取槽位的文件，没有时用槽位记的随附文件（`packagedArt`：背景、城图、蓝图和枪械整备图是 JPEG，其余是 PNG）；城图和复鸣旧画按框裁取中段（`pic` 的 `cover`），换成别的比例也不会拉伸；弹孔和脚印的贴花取 `decal-hole`、`decal-step`。用同名文件替换，或在 Wing 的素材面板里替换。`assets/style.jpg` 是缩小的风格图，没有槽位。
3. **音效**是 `sound.ts` 中的 39 个配方。32 个 `audio_sfx` 槽位各在 `sounds` 中列出它代替的配方（例如 `sfx-impact` 代替 `hit` 和 `wall`），其中 8 个随附 WAV（钟声、起吊、落格、归舱、失联、铆合、复鸣、走时）。槽位有文件时，街面上的声音用这个文件，并保留它在 3D 声场中的位置。
4. **音乐** 六个循环取材于格里格《在山魔王的宫殿里》[Peer Gynt, Op. 46, IV](https://imslp.org/wiki/Peer_Gynt_Suite_No.1_Op.46_%28Grieg%2C_Edvard%29)（1888）的开头。标题与街区共用低音拨奏，藏身处与清单共用玻璃音色。警报、末钟、失联和复鸣各有独立版本。 依据公版乐谱在本地合成，未使用外部录音。

### 新增按键绑定

1. 城区中的按键在 `scenes/mission.ts` 的 `update`：背包或城图打开时一组，平时一组，形如 `keys.pressed('c','pad:l3')`，第二个参数是手柄键。按下后用 `queue({...})` 把意图放进下一步的 `Input`。
2. 新的动作需要在 `state.ts` 的 `Input` 加一个字段，在 `rules.ts` 中处理它；如果是一次性按下，还要把字段加进 `step` 保留按下沿的列表，否则落在两个规则步之间的轻点会丢失。
3. 持续的输入（移动、瞄准、扳机）经 `sim/controls.ts` 的 `readControls` 合成；触屏要另加热区时改 `scenes/sticks.ts` 的 `glassControls`。
4. 在 `strings` 中加按键提示的双语文字，更新 `wing.project.json` 的 `controls`，并像 `tests/controls.test.ts` 那样写一个测试，确认键盘、手柄和触屏给出相同的 `Input`。

## 质量标准

- Wing 于 2026-12-08 测得：规则测试 21 个文件 90 项全部通过（发布前修正后为 91 项；它的副本不含 `assets/`，不跑图片格式检查）；上线准备 17/17；
- 游戏自动试玩约 32 秒并打到结局，计划里的 13 个系统全部被看到在起作用；
- 9 个画面层次清楚、Esc 可暂停、切到英文后无残留中文、有存档时标题页显示「继续」、读屏软件可到达 35 个控件；
- 在 844×390 横屏手机视口、CPU 降速 4 倍时每秒 60 帧；
- 试玩中出现的 29 个美术槽位都显示了图片或模型；
- 整局平衡：每种策略用 12 个固定种子存档，强策略 70 趟出勤里 52 趟把货带回（0.74），休闲策略 82 趟里 45 趟（0.55），中位时长 7.3 与 5.67 分钟。

## 用到的引擎功能

| 功能 | 用途 | 位置 |
| --- | --- | --- |
| 建模工具 `defineModel`（`src/kit/model3d.ts`） | 49 个模型槽位的代码模型：折灯、六种守卫、柜子、渡口、钟楼与钟槌、地标、铺地、枪、母摆、检钟桌 | `src/models.ts`；`src/marketModels.ts`；`src/rainGear.ts`；`src/patrolArt.ts`；`src/bellSpire.ts`；`src/clockBench.ts` |
| 造型工具 `sdfSweep`、`sdfTorus`、`sdfLathe`、`sdfSubtract`、`createSdfRig3D` | 折灯的雨帽、围巾、背带，以及跑动时飘起的围巾两端 | `src/softGear.ts` |
| 随部件走的表面材质 `createSurfaceMaterial3D` | 油布和毛线的织纹 | `src/softGear.ts` 的 `oilskin`、`woollen` |
| 实例网格 `InstancedMesh3D` | 灯晕、地上的光和反光，一次画完 | `src/softLight.ts` |
| `wing.slot3d` | 把代码模型作为可替换槽位的替身放进场景 | `src/street.ts`；`src/clockBench.ts` |
| 镜头 `game.camera` | 标题的近景；城区中跟随灯向前移 1.35 到 1.6 米、高 13 米的俯视镜头，末钟时框住泊位和追兵，起吊时升高后退；复鸣画面的定机位 | `src/street.ts`；`src/sim/framing.ts`；`src/clockBench.ts` |
| `Raycaster3D` | 鼠标或触点从镜头射向折灯脚下的平面得到瞄准方位；向下射中铺地放脚印；沿弹道射中墙体放弹孔 | `src/street.ts` |
| 物理世界与射线 `createPhysicsWorld3D`、`world.raycast` | 墙体建成静态盒体；规则的视线和弹道止于首面墙 | `src/nativeStreet.ts`；`src/sim/geometry.ts` |
| 导航网格 `createNavMesh3D`、`findPath` | 由墙体外扩后剖分的可走面；守卫追击、查声和集结的路线，以及按实际步行路程判断赶得上哪班 | `src/nativeStreet.ts`；`src/sim/geometry.ts` |
| 角色控制器 `createCharacterMotor3D` | 折灯和守卫的胶囊碰撞与滑墙 | `src/nativeStreet.ts` |
| 布娃娃 `createRagdoll3D` | 守卫被击倒时由躯干、头和肩三段刚体沿弹道方向倒地，1.35 秒后停止 | `src/street.ts` |
| 贴花 `createDecal3D` | 脚印（最多 72 个）和弹孔（最多 48 个），贴图取自图片槽 | `src/street.ts` |
| 体积雾 `createVolumetricFog3D` | 手电聚光灯在高度雾中散射 | `src/dockfx.ts` |
| 聚光灯与阴影 `createSpotLight3D` | 手电：`castShadow`、半影 0.94，每帧跟随灯头 | `src/dockfx.ts` |
| 其他光照 `game.look`、`createPointLight3D` | 天光、太阳和场景雾；登舱信号灯和街灯 | `src/street.ts`；`src/clockBench.ts` |
| 后处理 `renderer.postProcess`、`worldLook` | 泛光、环境光遮蔽（低画质关闭）、FXAA；曝光、暗角、对比度和饱和度 | `src/street.ts`；`src/clockBench.ts` |
| 代码生成的纹理与网格 `Texture3D`、`createGeometry3D` | 脚印和弹孔的兜底纹理、雾纹理、雾密度图、扇形光面、卷雾曲面、光柱、打击扇区 | `src/street.ts`；`src/dockfx.ts`；`src/fogBank.ts` |
| 粒子 `game.burst` | 枪口火花、墙面碎屑、命中火花、投签架出手、呼号 | `src/street.ts` |
| `game.shake`、`game.flash`、发光 `glow` | 受伤和敲地震屏、受伤红闪；枪口光、示踪、命中闪白、罩炉卒前摇 | `src/street.ts`；`src/scenes/screens.ts` |
| `g.timeScale` | 起吊慢镜 | `src/scenes/mission.ts` |
| `wing.act` | 折灯和守卫的攻击、受击、倒下、翻滚、庆贺片段 | `src/street.ts` |
| 3D 声场 `createAudioListener3D`、`createPositionalAudio3D` | 监听者跟随折灯；脚步、枪声、呼号等街面声音按位置衰减，能听出方向；钟声用一个远距离声源；声场不可用时按左右声像回退 | `src/sound.ts` |
| `createBrowserAudio`、`game.sfx`、`game.music` | 分场配乐的解码与交叉淡入，暂停时挂起；39 个合成配方 | `src/sound.ts` |
| `projectToViewport3D` | 右摇杆准星和灯下目标标记的屏幕位置 | `src/edges.ts`、`src/scenes/field.ts` |
| 触屏双摇杆 | 由指针事件自绘的两个摇杆和击发热区（不是引擎的触屏摇杆） | `src/scenes/sticks.ts`；`src/sim/controls.ts` |
| `wingPlay3d`（`@egret/wing/runtime`） | 舞台、背景、暂停键、`setup`、`update` | `src/main.ts` |
| `wing.scenes`、`wing.table`、`wing.tune`、`wing.text`、`wing.progress`、`wing.ui`、`wing.pause`、`wing.tag`、`wing.commercial.track`、`wing.emitEvent`、`wing.state`、`wing.autoplay` | 画面、表格与滑杆、双语、存档、主题与按钮、暂停菜单、有名字的物体、统计、事件、逐帧状态、自动试玩 | `src/main.ts`、`src/data.ts`、`src/sim/catalog.ts`、`src/persistence.ts`、`src/scenes/*`、`src/street.ts` |

## 用到的新能力

- **铺满各种屏幕。** `src/main.ts` 写了 `fit: 'expand'` 和 `pixelRatio: 'screen'`，手机和宽屏没有黑边，字按屏幕的实际像素画；坐标仍按 960×540 写，玩法区域不变形。
- **控件贴边。** 新控件放进 `src/edges.ts` 的 `corner(g, 'right', 'bottom')` 这类分组就会贴着安全区的角，避开刘海；从屏幕边上伸进来的图，在 `corner` 最后写上 `'screen'`，就贴着窗口真正的边（标题页的人像就是这样）；整屏的背景图用 `coverWindow`。触屏的两个摇杆也挂在左下角和右下角，按下的位置跟着换算（`src/scenes/sticks.ts`）。
- **瞄准换算。** 镜头画满整个窗口，`src/street.ts` 的 `aimAt` 用 `game.screen` 把指针换成镜头里的位置，手机两侧多出来的地方也能准确瞄准。
- **字带描边。** `src/scenes/paper.ts` 的 `outlined` 用 `stroke` 把描边画进字里，不占滤镜，网页和安装包都一样清楚。守卫名、标题和提示用它；没有底板的文字按钮（自动/手动、新的夜班）由 `button` 自动加上；底板上的字不用描边。
- **数字突出。** `game.text` 一段字只有一种样子，所以 `figures` 把几段排成一行，`numbers(文字, 颜色)` 把一句话里的数字放大点亮，`change('台架 1', '台架 2')` 只突出变了的部分。放大的倍数在 `figures` 里。
- **读数不闪。** 会变的读数加 `retainLastText: true`，新字画好之前一直显示旧字。按钮上的字不要加。这期间 `width` 也还是旧字的宽度，按宽度排版时要等 `text.ready` 再量一次，`figures` 就是这样做的。
- **货单和背包格子。** `cargoCard` 把物品图、名字、重量和格子底色画在一起，失联的货带斜线和红边，`pouch` 画保险袋。格子的短边不到 56 时不写重量，只留图和名字。
- **雨帽、围巾和背带。** 点的位置、粗细和颜色都在 `src/softGearCut.ts`，`src/softGear.ts` 用造型工具把它们做成一整块：帽子由椭球、车削的披水和挖出的帽口拼成，围巾是两圈圆环，背带用 `sdfSweep` 沿曲线扫出来，拐弯处没有接缝。
- **造型预先算好。** 造型要先算成网格，在网页里不到一秒，在安装包里要几秒，所以算好的网格存在 `src/softGearMesh.ts`，启动时直接读。改了 `softGearCut.ts`，游戏会自动现算，马上看得到；满意后在模板文件夹运行 `node tests/soft-gear-mesh.mjs`，把新网格写回去。忘了写回时，`tests/soft-gear.test.ts` 会提醒。
- **飘起的围巾。** 围巾的两端各有三四节骨骼，`createSdfRig3D` 算出布上每个点跟着哪几节走。`scarfTails` 把它们挂到结上，`src/rainGear.ts` 每帧用 `flow(时间, 扬起, 侧摆, 抖动)` 弯曲它们。跑得越快扬得越高；打开“减少晃动和闪光”后不再抖动。
- **织纹跟着衣服走。** `oilskin` 和 `woollen` 用 `space: 'object'`，纹理固定在部件自己的坐标里，转身、翻滚时不会滑动。`scale` 调疏密，`strength` 调深浅，`clearcoat` 调湿亮的程度。安装包里没有这层织纹，只显示颜色和光泽。
- **会衰减的光。** `src/softLight.ts` 用代码画一张中间亮、边缘为零的小图，街灯、手灯、守卫的眼灯和登舱信号都是它的实例，一次画完。大小、颜色和强弱在 `src/street.ts` 的 `shine` 里：`halo` 是灯晕，`pool` 是地上的光，`sheen` 是湿甲板上拉长的反光，`flash` 是一闪而过的光。
- **光和雾不投影子。** 网格默认会投影子，半透明的雾片也会。`src/dockfx.ts` 的 `shadowless` 给它们关掉；新加发光或半透明的网格时也要关，否则地上会出现硬边的圆斑。
- **方屏不裁街道。** `src/street.ts` 设了 `game.camera.keepWidthBelow`，平板这类偏方的屏幕多看到上下，左右保持完整。

## 制作过程

《雾钟末班》由 OpenAI Codex CLI（本机，模型 gpt-6.2-astra）在 Egret Wing 工作室里，按第一方需求（`wing.project.json` 的 `brief`）在 Egret Engine 7 上做出，计划 8 个步骤，全部完成。2026-12-07，本机的 Codex 沙箱损坏，制作中断；2026-12-08，Wing 把工作文件夹接管为项目并继续制作，最后一步用「继续搭建」请求完成。之后做了两轮整理（模板标准、界面层次），各轮请求由 Claude Code（Anthropic）撰写。最后一轮简短修正处理了 Wing 检查发现的三个问题。代码、设计、测试、商店页、图片和模型由该 AI 完成。Claude Code 把风格图压缩为 JPEG，并撰写了本导读和英文版设计文档。2026-12-08，官方模板在不改画面的前提下瘦身（不透明的蓝图和城图改为 JPEG）；随后按一次模板审查做了发布前修正，同样由 Claude Code 完成：修好制作人员面板、母摆钟架的颜色、英文标题与名称、船资不足的提示、商店页和两份导读，把近乎不透明的背景图、栈桥城图和枪械整备图改为 JPEG，把 HUD 图签缩到显示尺寸，并给标题加上「新的夜班」。代码、美术和文字与 Egret Wing 的其余部分一样，采用 Apache-2.0 许可。
