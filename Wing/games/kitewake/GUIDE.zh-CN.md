# 霞渡放鸢 · Egret Wing 模板

## 看风放鸢

车会旗面上写着接下来几站的赛程。发车前可以进「整备赛车」换车手和纸鸢。已有存档时，金色发车带会变成续赛入口。白鹭引擎 7 绣在车手牌下方，三只白鹭从落日旁掠过。开启减弱动态效果后，飞鸟不再入镜。

手机上用一根手指控制方向，另一根按住漂移。转得太急就往回轻挪方向指。键盘用方向键配合空格。看后轮火花蓄起，对准岸边小木台，在上台前松漂。带着加速起飞，稳稳落回赛道，能再接一阵顺风。末圈还有一次飞越整片湖面的机会。

转向修正在写入操作记录之前完成。接近护栏时，先给回正留出余地。调整赛道时，既要用比赛速度试一遍进台路线，也要检查落点。

《霞渡放鸢》（Kitewake）是一款横屏 3D 卡丁车竞速游戏。镜绢湖两岸的匠人驾驶背着纸鸢的竹车，在山、湖、镇的赛道上与电脑车手竞速：长按漂移在后轮攒出三色火花，松手兑现加速；末圈湖上大台升起，车队离台展鸢，飞越湖面，冲线时两岸放起满天纸鸢。按文件清点：8 位可选车手（每场与另外 7 人同赛，7 种电脑驾驶习惯），2 副车架、3 件配件、3 档难度，6 条三圈赛道组成 2 座杯赛（每杯 3 站），8 件原创风匣道具，3 级漂移蓄火，8 档名次积分，6 色杯赛绶带；20 张内容表（含 179 条双语文字和 43 个合成音色），6 个滑杆；188 个素材槽，其中 83 个模型槽都以 Wing 建模工具在代码中搭出的模型为替身（8 位车手带动作），47 个图片槽，40 个音效槽（三个循环音没有槽），18 个配乐槽（每条赛道主旋律、拍节、末圈纸哨三段四小节 WAV）；另有 3 首由引擎生成的菜单曲；`plan.json` 中 13 个系统；7 个画面。舞台为 960×540 横屏，支持键盘、手柄和触屏。

## 高光时刻

`wing.project.json` 的需求说明写明了必须做到、并在自动试玩里看得到的时刻：最后一圈飞过湖面上的大跳台，纸鸢张开，镜头跟着小车掠过湖面，水面映出整片晚霞和车队；三级漂移加速时车尾喷出彩色火花，镜头视野拉宽、两边的景物拉出速度线；冲线时满天纸鸢升起。

- **湖台飞鸢。** 领先的车跑完倒数第二圈，湖上大台在 1.15 秒内升起。末圈车队沿湖线冲上坡唇，车轮离地即起飞：纸鸢在 0.22 秒内从车背展开到双肩上方，车按真实的固定步沿抛物线飞越湖面，玩家可左右修正落点，栈桥上的黄色空心环标出按当前方向预测的落点。镜头移到临水一侧、拉远升高、视野放宽到 68°，同时框住车手和栈桥，湖面映出晚霞穹顶、落日和整个车队。
- **三级彩火。** 漂移蓄满 1.85 秒到三级，松手后 1.6 秒内极速乘 1.36、推力加 11：两个后轮各拖出朱红、金黄、苇青三道彩尾，沿真实行驶线展开成扇形，点火时迸出火星；视野加宽 5.2°，镜头后拉 0.72 米，画面两侧拉出 14 条速度线。
- **冲线放鸢。** 玩家合法通过最后一道门的那一步，终点两岸 36 只按车手纹样印制的长尾纸鸢依次升空，镜头先停在终点侧的固定机位，2.8 秒后交还追车镜头。

| 环节 | 位置与时机 |
| --- | --- |
| 升起湖台 | `crossGate`（`src/rules.ts:23–52`）在任一辆车完成倒数第二圈时记下 `race.rampRaisedAtS`，只记一次；`world.ts` 按经过时间平滑抬起湖台网格（`landscape.ts` 的 `raiseRamp`），湖线旗随之出现 |
| 进入湖线与起飞 | `updateCourseTriggers`（`src/race-features.ts:51–115`）：末圈在坡唇前 28 米进入湖线 `f.lake`（`:65–68`）；坡脚前 13 米给油时补到 `glideRampMin`（16 米/秒，`:69–71`）；在坡唇上车轮由接地变为离地、车速不低于 `ordinaryGlideMin`（12）时起飞（`:78–89`）。电脑车在坡道上保持动力（`ai.ts:109–110`），与玩家走同一条规则 |
| 飞行与落点 | `airborneStep`（`race-features.ts:189–227`）：`wingOpen` 在 `glideUnfoldS` 内从 0 到 1；高度为起跳高度加 `glideKick`·t 减 ½·`glideGravity`·t²（2 与 5）；方向按 `glideSideMps`（2.5）横移；累计真实水平航程 `glideDistanceM`；两轮落到栈板即着陆，落到水面以下 1.5 米则回到最近的合法门（`rules.ts:105–107`）。`predictLakeLanding`（`race-features.ts:230–238`）按同样的固定步在副本上重演出落点 |
| 纸鸢张开 | `createKart`（`src/world.ts`）为每位车手占用 `kite-folded-<车手>` 和 `kite-open-<车手>` 两个槽；`pose` 在 `spread` 超过 0.01 时显示展鸢，缩放为 `0.31 + 0.69 × spread`；起飞时车手 `wing.act(…, 'jump')` |
| 掠湖镜头 | `raceShowcase`（`src/showcase.ts:4–12`）只在末圈的湖线上打开 `lakeCamera`；`world.ts` 在离坡唇 40 米处开始把 `lakeFraming` 推到 1；镜头转向栈桥方位，侧移到临水一侧，拉远，升到车上 7.4 米，视野插值到 68°；`framePair`（`src/sightline.ts:38–43`）同时框住车手和栈桥鼻（`world.ts`），飞行中为倒影留出画面；泛光随之减弱 |
| 落点环与读数 | 黄色空心环和深色描边（`world.ts`），只在湖景中显示在预测落点上；HUD 显示「滑翔 n 米」和「落岸 · 飞过 n 米」（`src/hud.ts` 的 `effect`） |
| 晚霞与倒影 | `paintSky`（`src/landscape.ts`）画出朝向本站跳台方位的晚霞穹顶、落日和绢云；`createWater3D` 铺一片 460 米水面，镜像贴图 768 像素；自定义 GLSL/WGSL 片元只在落日方向留一条金色碎光带；反射强度 0.76，湖景时升到 0.91；平时每 5 帧重绘一次镜像，湖景时每帧重绘。`world.ts` 在画镜像前同步原生相机，把为看清路面而淡化的对手车恢复为实体，让镜中是整个车队，落点环不进入镜像 |
| 水花与声音 | 低空飞越湖面时，后轮的 GPU 粒子在水面高度喷出水雾（`world.ts`）；离台播放 `silk-glide`，飞行中 `silk-airflow` 循环按车速变调（`scenes/road.ts` 的 `update`），着陆播放 `silk-land` 和 `silk-spray`；末圈纸哨分轨淡入，湖台前和飞行中拍节分轨静音（同处的 `score.mix`；`src/course-music.ts:50–54`） |
| 漂移蓄势 | `driftStep`（`race-features.ts:12–32`）：按住漂移、转向不小于 `driftSteer`（0.25）、车速不低于 `driftMinSpeed`（12 米/秒）、至少两轮着地时累计 `chargeS`，达到 `driftTiers` 的阈值（0.55、1.15、1.85 秒）即为 1、2、3 级；换向清零；松手兑现该级的 `durationS` |
| 加速 | `boostEnvelope`（`race-features.ts:6–11`）取漂移、顺风带和苇息囊中最大的极速倍率与推力；`advanceVehicle`（`rules.ts:110–118`）把它加进加速度和速度上限。蓄势时后轮抓地乘 `driftRearGrip`（0.68），车身横滑（`rules.ts:121–122`；`physics.ts:114–118`），车身最多倾斜 8°（`world.ts`） |
| 彩尾 | 每级、每个后轮一条 `createTrail3D`，颜色取自 `driftTiers.color`（`world.ts`）；蓄势时只亮当前一级；三级释放期间（`showcase.ts:7` 的 `surge`），三种颜色沿 `createSilkWake`（`src/silk-wake.ts`）记下的真实行驶线展开成扇形（`world.ts`）；点火瞬间两侧各迸一团火星，之后每 0.12 秒补洒同色火星 |
| 视野与后拉 | `world.ts` 以 56° 视野和 5.1 米镜头距离为起点。车速增加时，视野最多加 10.5°，距离加 0.48 米乘以速度比。三级漂移释放时再加 5.2° 和 0.72 米。追车视野限制在 48–72°。 |
| 速度线 | HUD 的 14 条斜线（`hud.ts` 的 `rays`）只在 `speedLines` 为真时从画面中心向两边拉出；屏幕越宽拉得越开，画在读数和按键下面 |
| 漂移的声音与读数 | 每升一级播放 `silk-charge`、`silk-chargeTwo` 或 `silk-chargeThree`，松手播放 `silk-boost` 并发出 `milestone` 事件（`road.ts` 的 `update`）；蓄势时 `silk-drift` 循环；HUD 的三格火量条（`hud.ts` 的 `fireGauge`） |
| 冲线 | `crossGate` 在最后一道门记下 `finishMs`（`rules.ts:47–51`）；`scenes/road.ts` 的 `update` 调用 `world.finish(0)`，并播放 `silk-finish` |
| 满天纸鸢 | `finish`（`world.ts`）：车手 `wing.act(…, 'cheer')`；按场上车手从 `festival-sail-<车手>` 槽取 36 只纸鸢，两岸各四排，顶上四只，终点视角正中留出横幅位置；每只按自己的延迟升起，速度为滑杆 `festivalLift`（2.8）；每只后面拖一条系着纸蝶结的长尾，升空时落在后面，再顺着晚风摆开（`festivalTails`） |
| 终点镜头 | `world.ts`：先用终点侧的固定机位 `finishEye`、视野 58°，`finishShotS`（2.8 秒）后平滑交还追车镜头 |
| 上报 | `reportRace`（`src/state.ts:124–137`）经 `wing.state` 上报 `lakeGlide`、`lakeAirS`、`openKites`、`glidePhase`、`glideDistanceM`、`lakeRampRaised`、`landings`、`driftTier`、`lastReleasedTier`、`driftChargeS`、`driftBoostS` 和 `finishMs` |

**减少动态效果。** 打开 Wing 的减少动态（`game.reducedMotion`）时，`raceShowcase` 关掉速度线、掠湖镜头和移动的纸鸢（`showcase.ts:10–11`）：湖台直接升起（`world.ts`），三级释放只亮当前一级的单条彩尾、不洒火星，镜头不随车速拉远或放宽视野，环视幅度减小，冲线时只静止显示六分之一的纸鸢，终点保持固定机位，碰撞和受击震屏减小（`road.ts` 里的两处 `game.shake`），飘带和长尾的摆动减到约五分之一（`src/streamers.ts`）。滑翔、落点环和规则不变（`tests/showcase.test.ts`）。

**自动试玩。** Wing 自行游玩（`wing.autoplay`）时，`autoplay`（`src/autoplay.ts:57–106`）从标题依次打开赛程图和杯赛绶带，进入整备棚，翻三次车手、各翻一次车架、配件和难度，左右各试转一次前轮，然后发车（`:89–105`）。比赛中玩家的车由 `selfDrive`（`:9–21`）驾驶：它就是电脑车手的 `driveAI`，按标准难度的瞄点和弯速行驶，第一次蓄满三级时多按住一会儿漂移，在照绢渡首圈还会瞄准岸边小木台。对手仍可能将车辆挤出起飞路线。首站平时 8 倍速，第一次蓄火和进入岔路时 2.8 倍，末圈过线、接近坡唇、着陆和拾取风匣时 1 倍，三级释放 0.48 倍，小台滑翔 0.75 倍，飞湖 0.38 倍，冲线后先以 0.9 倍放完 2.8 秒的终点镜头（`:76–81`）；后两站一律 8 倍速，每帧最多补跑 8 秒的固定步（`:53–56`）。批量快进会恰好停在进入岔路、蓄火、风匣、坡唇、起飞、三级释放和冲线的那一步（`scenes/road.ts` 的 `update`），让下一帧从动作起点开始显示。成绩页停留 1.35 秒后继续。

## 试玩与克隆

点金绶带上的「首站发车」。发车信号一响，一手打方向入弯，另一手按住漂移。等火花变色再松开漂移键。

从折起的纸鸢上找浅色纸面和深色印记，就能认出自己的车。倒计时期间音乐压低，发车信号过后平滑恢复。拉近镜头或缩小视野时，追车镜头会调整俯角，给车尾与操作提示留出间距。飞越湖面与冲线仍使用原有构图。

| 操作 | 键盘 | 手柄 | 触屏 |
| --- | --- | --- | --- |
| 转向 | A/D 或 ←/→ | 左摇杆 | 按住左半屏或右半屏，按住后左右拖动可加减（`thumbSteer`） |
| 油门 | W 或 ↑ | RT | 默认自动油门；在暂停菜单关闭后，用底部的油门区 |
| 刹车 | S 或 ↓ | LT | 右下角刹车区 |
| 漂移 | 按住空格 | 按住 RB | 按住漂移区 |
| 风匣道具 | E | X | 道具格 |
| 环视 | Q/R | 右摇杆 | 在顶部环视区左右拖动 |
| 暂停 | Esc | Start | 右上角的暂停键 |

触屏的分区写在 `controls.ts` 的 `down`，用 960×540 的设计坐标（底部 y≥405：x≥835 刹车，715–835 漂移，598–715 道具，关闭自动油门时 483–598 油门；顶部 x 706–866、y≤75 环视）。按键贴着屏幕的角，所以先用 `shiftOf`（`src/screen.ts`）把手指的位置折算回设计坐标，再看落在哪个分区。触屏键在触屏设备或横屏小窗口中出现；按下驾驶键后改为键盘布局，再次触屏时恢复。手柄开始驾驶后接管踏板，触屏按下时交还（`src/touch-driving.ts` 的 `DrivingSource`）。暂停菜单提供「保存并回棚」和「触屏自动油门」开关（`scenes/road.ts` 的 `menu`）。

标题页是发车棚：显示当前杯赛和本站、所选车手，首次主操作是「首站发车」，杯赛进行中显示「续跑第 {n} 站」，回到存档的站次和圈数，已结算时打开成绩单或领奖台；旁边是「赛程图」「整备赛车」，有存档时另有「重新发车」，以及 Wing 的设置和制作人员。整备棚里可以换车手、车架、配件和难度，对照极速、加速、转角和质量四项数值，并试转前轮。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」三个按钮。克隆会生成一个属于你的项目，模板本身保持不变。本作基于 `driving3d` 骨架制作（`wing.project.json` 的 `skeleton`），并在 `wing.project.json` 中写有 `"exampleOf": "driving3d"`。Wing 为新的 3D 游戏选骨架时，看从需求读出的第一类型：`SKELETON_OF_3D`（Wing 的 `server/game-studio.mjs`）把 `driving` 映射到 `driving3d`，其他没有专门骨架的类型用 `action3d`。所以第一类型为竞速驾驶的新 3D 游戏从 `driving3d` 起步，`copyTemplateExample` 再把这个骨架的范例模板交给智能体：本模板的 `src/`、`tests/`、两种语言的导读和设计文档、`plan.json`、`tables.json` 和 `release.json`，不含美术。本作是 `driving3d` 的第一个范例模板；同一骨架将来有多个范例时，Wing 取自身类型在新需求的类型列表中排得最靠前的一个，同样契合时按 id 取第一个。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：在 960×540 上调用 `wingPlay3d`，`fit: 'expand'` 让画面铺满窗口，窗口变化时由 `arrange` 重摆界面，暂停键在 (917, 34)；只做一次 `initialize`（读启动数据、建会话）；每次 `setup`（Wing 每换一次画面就重启一次游戏）套用主题、定义音效、注册画面、进入 `title`。每帧：`wing.scenes.step`、`autoplay`，以及带 `scene`、`reportRace` 和 `reportChampionship` 的 `wing.state` |
| `src/stage.ts` | `W`、`H`（960、540） |
| `src/screen.ts` | 铺满屏幕后的排版：`screenEdges`（避开刘海的四边）、`corner`（贴着一边或一角的图层）、`cover`（盖满屏幕的底图）、`onScreen` 和 `arrangeScreen`（窗口变化时重摆）、`edged`（描边字）、`pinPause`（暂停键守住右上角） |
| `src/data.ts` | `readRacePackage`（导出包内嵌的启动数据，或 Wing 实时舞台的 `boot.json`）、`loadData`（每张表经 `wing.table` 读取，按 id 合并实时行；杯赛的分站由 `tracks.cupId` 按表中顺序得出） |
| `src/defaults.ts` | 各表行的类型（`DriverRow`、`TrackRow`、`DriftTier`、`RaceData` 等），规则与测试共用 |
| `src/item-data.ts` | `ItemRow`、`drawItem`（按名次分三段的权重抽道具） |
| `src/state.ts` | `Loadout`、`resolveLoadout`、`getStats`（车手、车架、配件四项相加）、`CarState`、`RaceState`、`gridLoadouts`、`createRace`、`serializeRace`、`restoreRace`（逐项校验）、`resumeCourse`、`cutoffWarning`、`reportRace` |
| `src/session.ts` | 唯一的 `session`：数据、装配、赛事选择、当前赛道与比赛、杯赛账本、个人档案；`initialize`、`setLoadout`、`startNew`、`resumeSaved`、`saveRace`、`settleRace`、`nextRound`、`equipRibbon`、`recordLessons`、`reportChampionship` |
| `src/championship.ts` | `recordRace`（分赛道与难度的纪录）、`settleRound`、`standings`、`compareTie`（同分依次比胜场、总时间、末站名次、发车位）、`grantCup`（绶带与领奖回执）、`ribbonNeighbour`、`raceClock` |
| `src/rules.ts` | `stepRace(race, course, data, drive, dt, contact?)`：规则唯一的固定步入口；`roadGrip`、`crossGate`、`advanceVehicle`、`carContacts`、`rankCars`、`rescue`、`coastAfterRace` |
| `src/physics.ts` | `createVehicleContactProvider`：用引擎的 `PhysicsWorld3D` 和 `createVehicle3D` 为每辆车解算悬挂与轮胎，把结果交回规则；`tyreRay` |
| `src/race-features.ts` | `driftStep`、`boostEnvelope`、`updateCourseTriggers`（岔路、湖线、顺风带、起飞）、`resolvePackObstacles`（撞碎路障）、`airborneStep`、`predictLakeLanding`、`tyreHeights`、`wallVelocity` |
| `src/course.ts` | `buildCourse`（锚点的闭合 Catmull–Rom 按水平弧长重采样）、`sampleCourse`、`curvatureAt`、`projectCourse` |
| `src/course-features.ts` | `featuresFor`（岔路、湖台、低岸跳台、顺风带、三处路障的布置）、`sampleBranch`、`sampleLake`、`sampleBank`、`sampleRoute`、`projectRoute`、`wetSurface`、`FeatureState` |
| `src/shoreline.ts` | `lakeLevelY`、`shoreHeightSampler`（湖岸地形高度，为跳台下的水道挖出开阔水面） |
| `src/ai.ts` | `driveAI`（瞄点、让线、岔路与湖线、弯速与刹车、漂移、道具）、`maxYawRate`、`rivalDriveFactor` |
| `src/items.ts` | `itemBoxLayout`、`ensureItems`、`stepItems`、`itemDecision`、`itemLane`、`frontTarget`、`rearPursuer`；道具飞行、预警、命中与格挡 |
| `src/lessons.ts` | `lessonFor`（油门、转向、漂移、刹车、道具五步教学的下一步）、`finishedLessons` |
| `src/autoplay.ts` | `selfDrive`、`autoplay`、`selfPlayStepTime` 和各演示时刻的判断 |
| `src/controls.ts` | `createControls`：键盘、手柄、多指触屏分区（从所在的屏幕角量起），自动油门，教学记录 |
| `src/touch-driving.ts` | `thumbSteer`、`DrivingSource`（手柄与触屏谁掌握踏板） |
| `src/menu-navigation.ts` | `nextMenuTarget`：菜单中按方向找下一个按钮 |
| `src/showcase.ts` | `raceShowcase`：彩火、湖景、飞行、放鸢各演出何时出现 |
| `src/sightline.ts` | `packClearance`（车群中抬高镜头）、`underKart`、`obscures`、`framePair` |
| `src/silk-wake.ts` | `createSilkWake`：记下最近的车身位置，让彩尾沿真实行驶线展开 |
| `src/streamers.ts` | `createStreamers`：一组随风飘动的绸带和纸鸢长尾；`knotOf`、`placeOf` 找到模型上系带子的绳结 |
| `src/world.ts` | `createKart`（车架、前轮、配件、车手、车尾织围、两种纸鸢、绶带尾的槽位与姿势）、`hangKartSilk`（每辆车的飘带）、`kiteTail`（天上纸鸢的长尾）、`createRaceWorld`（光照、地标、树、芦苇、路障、拖尾、粒子、接地影、落点环）以及每帧的 `render`：车辆姿态、特效、追车镜头、镜像、冲线纸鸢 |
| `src/landscape.ts` | `createLandscape`：晚霞穹顶、道路与栈桥网格、可升起的湖台、`createWater3D` 湖面、`createTerrain3D` 湖岸 |
| `src/banks.ts` | `createBanks` 排布林带与观众。长衫和两种上身姿态分批绘制，同一人的上下身共用位姿。 |
| `src/models.ts` | 整备棚、码头和比赛共用的模型导出入口 |
| `src/drivers.ts` | 八位坐姿车手各自的脸型、发饰与工装 |
| `src/karts.ts` | 两副车架、前后轮、三件配件、车尾织围、自车横签与折起的纸鸢；`kartGrain` 是车身的木纹 |
| `src/riverside.ts` | 柳树、杉树、渡楼、晾绢棚和三种计时门 |
| `src/festival-models.ts` | 纸鸢纹样（`paperCuts`）和绸纹（`silkGrain`）、展翼纸鸢（`openSail`）、冲线长尾鸢、路障、芦旗、绶带尾与芦苇丛 |
| `src/dusk-landmarks.ts` | 归霞杯三站的计时门与地标模型 |
| `src/item-view.ts` | 风匣与八件道具的模型，`createItemWorld` 每帧画出风匣、飞行中的道具和地面标记 |
| `src/hud.ts` | `createHud`，读数分别贴着屏幕的四角：名次、圈数、门数、计时、速度表、火量条、道具格、触屏键、岔路提示、来袭方向、小地图、速度线、教学提示、航程读数 |
| `src/art.ts` | `picture`：槽位图片优先，回退到 `assets/` 中随附的图片（四张背景和六张赛道图是 JPEG，其余是 PNG）。画面用 `game.image` 取图，并留着 `wing.scenes.scope` 的 signal：画面已离开后才到的图片，Wing 不放到任何层上，signal 则告诉画面它已离开 |
| `src/audio.ts` | `configureAudio`（按 `sounds` 表定义音色）、`playMood`（菜单曲） |
| `src/course-music.ts` | `startCourseMusic`：三段 WAV 分轨按赛道拍速同步循环，按末圈和飞湖调各轨音量，随比赛画面结束 |
| `src/scenes/screens.ts` | 注册 `title` 和 `end`（成绩单）；`applyRaceTheme`、`startFromGrid`、`continueResult` |
| `src/scenes/garage.ts` | 注册 `garage`：四项选择、试转前轮、挂绶带尾 |
| `src/scenes/cups.ts` | 注册 `courses`（赛程图）、`awards`（杯赛绶带）和 `podium`（领奖台） |
| `src/scenes/menu-focus.ts` | `createMenuFocus`：触屏、十字键和摇杆共用的菜单焦点，按钮随屏幕边移动时焦点框跟着走 |
| `src/scenes/road.ts` | 注册 `road`：从累加器推进固定步，把规则的变化转成声音、事件、提示和存档。比赛交给画面的作用域（`wing.scenes.scope`），Wing 在换画面或重新搭建画面时结束它：比赛释放自己直接加进场景的网格、水面、拖尾和粒子，以及配乐、循环音和监听，Wing 的重启再把它们移出场景 |
| `src/kit/model3d.ts` | Wing 第 4 版建模工具，实体使用 46.5° 的平滑角，放样件保留独立的端面法线。`defineModel` 的 `grain` 选项给模型加上跟着它走的木纹或布纹。 |

`game.mjs` 只导入 `src/main.ts`。`types/` 存放引擎的类型声明，`tsconfig.json` 把导入路径映射到这里。下文的模块路径均从 `src/` 算起。

**画面。** 共七个：`title`、`courses`、`awards`、`garage`、`road`、`end` 和 `podium`。标题可打开赛程图（选杯赛或单站）、杯赛绶带和整备棚，从标题或整备棚发车进入 `road`。一站结束进入 `end` 的成绩单；杯赛中「继续」进入下一站，三站之后进入 `podium` 领奖。

**状态与存档。** 一场比赛的全部数据在 `RaceState` 中（`state.ts:38–47`）：赛道、难度、种子与随机游标、时间、倒数、阶段与结果、八辆车（位置、速度、圈数与门序、合法里程、名次、漂移与滑翔状态、悬挂积分器）、已撞碎的路障、道具状态。`session.ts` 经 `wing.progress` 把 `{stage, race, run, choice, previousBestMs}` 存入存档位 `auto`（版本 1）：每站发车时、每完成一圈时（`road.ts`）、从暂停菜单「保存并回棚」时、一站结算时和进入领奖台时。保存失败会提示并留在原处。`resumeSaved` 对照数据逐项校验，不一致的存档不予恢复。个人档案（纪录、绶带、挂上的颜色、领奖回执）存在 `wing.save` 的 `ferry-almanac`，装配、赛事选择、教学进度和自动油门另有各自的键。

**规则与表现。** 所有输入、自动试玩和测试都走 `stepRace`（`rules.ts:233–268`），每步 `fixedStepS`（1/60 秒）。顺序是：倒数；按领先距离算出电脑车的追赶系数；玩家输入和七个 `driveAI`；道具；每辆车的 `advanceVehicle` 与赛段触发；路障；车间碰撞；过门；排名；时限或全员冲线时结束，玩家冲线且名次不低于 `podiumRank`（3）为胜。`scenes/road.ts` 在游戏中把 `createVehicleContactProvider` 作为第六个参数传入，车辆由引擎的四轮物理解算；测试不传它，走同一套规则里的几何近似，因此可以在没有引擎的 Node 中运行。`world.ts`、`item-view.ts` 和 HUD 只读状态。

**界面。** `applyRaceTheme`（`scenes/screens.ts`）把设计令牌交给 `wing.ui.theme`；主按钮高 68，次要按钮 64。每个画面都按 960×540 的设计坐标来写，左右两组内容各放进 `corner` 给的图层，长屏手机上各贴一边，中间让给画面。按钮用 `wing.ui.button`，提示用 `wing.ui.toast`；菜单可用触屏、十字键或摇杆操作（`menu-focus.ts`）。

## 系统

测试文件位于 `tests/`。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 四轮驾驶（`speedMps`） | `advanceVehicle`（`rules.ts:95–184`）、`roadGrip`、`carContacts`、`wallVelocity`；`createVehicleContactProvider`（`physics.ts:48–143`） | 车手、车架、配件的四项数值；`raceRules` 的抓地、制动、悬挂、转向、回弹各列；`tracks.wetZones` | `driving.test.ts`、`road-contact.test.ts`、`race.test.ts` |
| 三圈竞速（`completedLaps`） | `crossGate`、`rankCars`、`stepRace` 的结束判定 | `tracks.gates`、`laps`、`timeLimitS`；`raceRules.podiumRank`、`fieldSize` | `race.test.ts`、`balance.test.ts` |
| 七车循线（`rivalAimStationM`） | `driveAI`（`ai.ts:45–119`）、`brakingLimit`、`itemLane` | `rivals`、`difficulties`；`raceRules` 的瞄点、反应、让线、节奏各列 | `rivals.test.ts`、`difficulty.test.ts` |
| 比赛续存（`savedRaceDistanceM`） | `serializeRace`、`restoreRace`；`saveRace`、`resumeSaved`、`settleRace`、`nextRound` | 存档位 `auto`，版本 1 | `save.test.ts`、`glide.test.ts`、`items.test.ts` |
| 发车整备（`gridMassKg`） | `resolveLoadout`、`getStats`、`gridLoadouts`、`createRace`；`garage` 画面；`setLoadout` | `drivers`、`vehicles`、`parts`、`difficulties` | `loadout.test.ts` |
| 难度与追赶（`rivalDriveFactor`） | `rivalDriveFactor`（`ai.ts:13–15`），由 `stepRace` 每步写入（`rules.ts:246–249`），引擎路径乘进 `engineForce`（`physics.ts:113`） | `difficulties`；`raceRules.catchupStartM`、`catchupFullM` | `difficulty.test.ts`、`cup-balance.test.ts` |
| 漂移蓄势（`driftTier`） | `driftStep`、`boostEnvelope`；`world.ts` 的彩尾；`hud.ts` 的火量条和速度线 | `driftTiers`；`raceRules` 的 `drift*` 各列 | `race-features.test.ts`、`showcase.test.ts`、`road-contact.test.ts` |
| 岔路与路面（`intactObstacles`） | `updateCourseTriggers`、`resolvePackObstacles`、`featuresFor`；HUD 的岔路提示 | `tracks.branch`、`branchBarriers`、`barrierKinds`、`wetBranch`、`branchSurface`、`shortcutName`、`shortcutRisk`；`raceRules` 的 `branchWidthM`、`strip*`、`break*` | `race-features.test.ts`、`road-contact.test.ts`、`course-tour.test.ts` |
| 风匣道具（`heldItemId`） | `stepItems`、`useItem`、`applyHit`、`itemDecision`、`drawItem`；`createItemWorld` | `items`；`raceRules` 的 `box*`、`item*`、`seekerLateralMps`、`frontItemRank`、`middleItemRank` | `items.test.ts` |
| 开鸢滑翔（`glideDistanceM`） | `updateCourseTriggers` 的起飞、`airborneStep`、`predictLakeLanding`；`landscape.raiseRamp` | `tracks.ramp`、`bankRamp`、`lakeReachM`；`raceRules` 的 `glide*` 各列 | `glide.test.ts`、`showcase.test.ts`、`course-tour.test.ts` |
| 双杯巡回（`cupPoints`） | `settleRound`、`standings`、`compareTie`；`nextRound` | `cups`、`placingPoints`、`tracks.cupId` | `championship.test.ts`、`cup-balance.test.ts` |
| 杯赛授色（`ownedRibbonCount`） | `grantCup`、`equipRibbon`；`awards`、`podium` 和整备棚 | `cupRewards` | `championship.test.ts`、`cup-balance.test.ts` |
| 赛道纪录（`bestTrackMs`） | `recordRace`、`recordKey`；成绩单读取开赛前的 `previousBestMs` | （个人档案 `ferry-almanac`） | `championship.test.ts` |

每个检查键都由 `main.ts` 的 `update` 经 `wing.state` 逐帧上报：`reportRace()`（`state.ts:124–137`）给出比赛的各键，`reportChampionship()`（`session.ts:201–211`）给出 `cupPoints`、`ownedRibbonCount`、`bestTrackMs`、杯赛进度，以及 `phase` 和 `outcome`；在标题和整备棚上，`gridMassKg` 取当前装配的质量。Wing 的试玩按 `plan.json` 的约定检查每个键是否变化、增加或减少。

## 内容即数据

`tables.json` 共 20 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 一行是 | 列 | 读取方 |
| --- | ---: | --- | --- | --- |
| `drivers` | 8 | 一位车手 | `id`、`zh`、`en`、`top`、`accel`、`turn`、`mass`、`art` | `getStats`、`gridLoadouts`、`createKart`、整备棚、头像 |
| `rivals` | 7 | 一种电脑驾驶习惯 | `id`、`lane`、`braking`、`takeShortcut` | `driveAI`（第 n 个电脑席位用第 n 行） |
| `tracks` | 6 | 一条赛道 | `id`、`zh`、`en`、`lengthM`、`widthM`、`laps`、`timeLimitS`、`theme`、`gateModel`、`wetBranch`、`shortcutName`、`branch`、`bankRamp`、`ramp`、`branchBarriers`、`gates`、`wetZones`、`anchors`、`lakeReachM`、`shortcutRisk`、`tempo`、`barrierKinds`、`art`、`cupId`、`branchSurface` | `buildCourse`、`featuresFor`、`createRace`、`crossGate`、`createRaceWorld`、`startCourseMusic`、赛程图 |
| `raceRules` | 1 | 联赛通则 | 87 列：风匣布置与道具时限（`box*`、`item*`）、漂移（`drift*`）、顺风带（`strip*`）、路障（`break*`）、滑翔（`glide*`）、固定步与倒数、刹车与滑行、车轮半径与悬挂、抓地（干、湿、草）、回弹、救援、电脑瞄点与节奏、发车格、追赶、名次与场上车数、转向与横滑、物理（重力、侧倾、阻尼）、终点镜头时长 | 所有规则模块、`physics.ts`、`world.ts` |
| `shoreScenery` | 8 | 一处湖岸棚屋 | `id`、`site`、`station`、`side`、`offset`、`angle`、`size` | `createRaceWorld`（没有 `duskSites` 的赛道） |
| `vehicles` | 2 | 一副车架 | 同 `drivers` | `getStats`、`createKart`、整备棚 |
| `parts` | 3 | 一件配件 | 同 `drivers` | `getStats`、`createKart`、整备棚 |
| `difficulties` | 3 | 一档难度 | `id`、`zh`、`en`、`aim`、`cornerPace`、`aimErrorM`、`itemIntervalS`、`catchupMax` | `driveAI`、`itemDecision`、`rivalDriveFactor` |
| `strings` | 178 | 一条界面词句 | `id`、`zh`、`en` | `wing.text` |
| `credits` | 1 | 制作者：中文的分工和署名，英文写在 `roleEn`、`nameEn` | `id`、`role`、`name`、`roleEn`、`nameEn` | Wing 的制作人员面板，按玩家选的语言显示 |
| `driftTiers` | 3 | 一级漂移蓄火 | `id`、`tier`、`thresholdS`、`color`、`durationS`、`topFactor`、`extraAccel` | `driftStep`、`boostEnvelope`、彩尾、火量条 |
| `items` | 8 | 一件风匣道具 | `id`、`zh`、`en`、`effect`、`weights`、`speed`、`range`、`duration`、`radius`、`delay`、`topFactor`、`extraAccel`、`splashS`、`art`、`action` | `items.ts`、`drawItem`、`item-view.ts`、HUD、出手声 |
| `cups` | 2 | 一座杯赛 | `id`、`zh`、`en`、`crest` | `loadData`、赛程图、`settleRound`、`grantCup` |
| `placingPoints` | 8 | 一个名次的积分 | `id`、`rank`、`points` | `settleRound` |
| `cupRewards` | 6 | 一色绶带 | `id`、`cupId`、`zh`、`en`、`maxRank`、`rounds`、`minFinishes`、`color`、`art`、`condition` | `grantCup`、绶带页、整备棚的绶带尾 |
| `banks` | 35 | 一组观众或树 | `id`、`at`、`offset`、`count`、`trees`、`track` | `createBanks`（有本站行时用本站行，否则用不带 `track` 的五行） |
| `duskSites` | 15 | 归霞杯的一处地标 | `id`、`track`、`site`、`station`、`offset`、`angle`、`size` | `createRaceWorld` |
| `groves` | 19 | 一处岸树 | `id`、`station`、`bank` | `createRaceWorld`（`outer` 只用于没有 `duskSites` 的赛道） |
| `sounds` | 43 | 一个合成音色 | `id`、`notes`（`wave`、`from`、`to`、`seconds`、`volume`、`noise` 的列表） | `configureAudio` |
| `menuMusic` | 3 | 一首菜单曲 | `id`、`mood`、`seed`、`tempo`、`intensity`、`bars` | `playMood`（整备棚和赛程图 `shed`，绶带页和获胜 `pier`，失利 `reprise`） |

**车手、车架与配件。** 三者各有 `top`（极速，米/秒）、`accel`、`turn`（最大转角，度）和 `mass`（千克），`getStats` 把三行相加（`state.ts:16–19`）。车手在 25–29 米/秒、7–9、25°–35°、145–190 千克之间；绷竹架和平纹箍全为 0，渡板架 +1、−0.35、−1、+12，折风鳍 +1.2、−0.25、−1、+4，活篾撑 −0.8、+0.45、+2、−5。玩家选定后，其余七位车手按表序补满发车格，车架和配件轮流分配（`gridLoadouts`，`state.ts:54–60`）。

| 赛道（`id`） | 杯赛 | 主题 | 长 × 宽 | 近道 | 湖台（位置，水面米数） |
| --- | --- | --- | --- | --- | --- |
| 照绢渡（`silk`） | 递风杯 | 湖 | 450 × 10 米 | 芦帘内汊 | 0.72，34 |
| 折杉坳（`fir`） | 递风杯 | 山 | 490 × 9 米 | 杉根便道 | 0.77，36 |
| 簇灯埠（`lamp`） | 递风杯 | 镇 | 465 × 8 米 | 布棚后巷 | 0.81，32 |
| 瓦雨巷（`tile`） | 归霞杯 | 镇 | 505 × 8 米 | 瓦窑穿堂 | 0.74，35 |
| 悬梭岭（`shuttle`） | 归霞杯 | 山 | 530 × 9 米 | 梭架下切 | 0.82，38 |
| 合霞浦（`cloud`） | 归霞杯 | 湖 | 550 × 11 米 | 沙洲脊线 | 0.76，40 |

每条赛道都是 3 圈、8 道计时门、限时 150 秒。

**一行赛道。** `anchors` 是中心线的锚点（x、高度、z，水平尺寸按 `lengthM` 归一），`widthM` 是路宽；`gates` 是计时门在一圈中的位置（最后一道为 1，即起终线），`laps` 和 `timeLimitS` 是圈数和时限；`branch` 是近道的入口、出口和省下的米数，`branchBarriers` 是近道上两处路障的位置和横向偏移，`barrierKinds` 是三处路障的模型（`fence`、`rack`、`basket`），`branchSurface` 和 `wetBranch` 是近道的路面和湿滑区，`shortcutName` 和 `shortcutRisk` 是 HUD 上的近道名和风险；`ramp` 是湖台在一圈中的位置和水面宽度，`lakeReachM` 是湖线向水面一侧伸出的距离，`bankRamp` 是前两圈低岸跳台的横向位置、宽、坡长和唇高；`wetZones` 是主路的湿石段；`theme`（`lake`、`hill`、`town`）决定没有 `duskSites` 时的布景，`gateModel` 是计时门的模型槽，`tempo` 是本站三段分轨的拍速，`art` 是赛道图 `map-<art>` 和分轨 `music-`、`beat-`、`whistle-<art>` 的后缀，`cupId` 指向杯赛。

**规则行。** `raceRules` 中常改的值：发车倒数 1.5 秒，刹车 13，滑行减速 1；抓地 1.25，湿石 1.0，草地 0.78，上草 0.25 秒后极速降到 0.62 倍；撞墙保留切向速度的 0.78，法向回弹 0.28；电脑瞄点 10 米、横向误差 0.55 米、每 1.5 秒换一次随机、弯速 0.93、节奏 0.87–1.00；落后 10 米起开始追赶，55 米时达到该难度上限；道具命中打转 0.75 秒、保留 55% 速度，之后 1.2 秒免疫；名次前 2 抽前段权重、前 5 抽中段；顺风带 0.9 秒、极速 1.18 倍；车速 13 米/秒以上或加速中可撞碎路障，保留 0.82 的速度。

**道具。** `weights` 的每一列对应一个名次段：第 1–2、3–5、6–8 名（`frontItemRank`、`middleItemRank`），每列合计 100。

| 道具（`id`） | `effect` | 作用 |
| --- | --- | --- |
| 节响签（`crackle`） | `straight` | 以 32 米/秒向前直飞 36 米 |
| 砚雨轮（`ink`） | `ink` | 在车后铺开半径 2.3 米的墨斑，保留 4 秒 |
| 绞风轴（`whorl`） | `lane` | 以 18 米/秒沿车道前行 2 秒 |
| 合页符（`seal`） | `shield` | 4 秒内挡下一次攻击 |
| 问路线鸢（`seeker`） | `homing` | 追踪同路前方 45 米内的下一辆车 |
| 苇息囊（`reed`） | `boost` | 1.2 秒内极速乘 1.15、推力加 6 米/秒² |
| 绊影梭（`bobbin`） | `tripwire` | 在车后 3 米布下绊绳，0.45 秒后生效，保留 4 秒 |
| 错音扣（`bell`） | `decoy` | 1.6 秒内先于合页符引走问路线鸢 |

命中使车打转 0.75 秒、保留 55% 的速度（空中 80%），之后 1.2 秒免疫；每件来袭道具提前 0.35 秒按方位预警。

各表之间的关联：赛道的 `cupId` 指向 `cups`，杯赛的分站就是这些赛道按表中顺序排列；绶带的 `cupId` 指向杯赛，`art` 是图片槽 `swatch-<art>` 和模型槽 `ribbon-tail-<art>`，`condition` 是一行 `strings`；车手的 `art` 决定 `driver-`、`livery-`、`kite-folded-`、`kite-open-`、`festival-sail-` 和 `portrait-` 各槽；道具的 `art` 是图标 `item-<art>` 和出手声 `silk-<art>`，`action` 是教学提示的 `strings` 行；`banks`、`duskSites` 的 `track` 指向赛道；难度的 id 写在 `raceRules.defaultDifficulty`（`steady`）。

**滑杆。** `tuning.json` 共 6 个值，经 `wing.tune` 读取；它们只改变手感和表现，不改变规则。

| 分组 | 键（默认值） | 读取位置 |
| --- | --- | --- |
| 驾驶 | `steerResponse`（9.5，触控转向的跟手速度） | `controls.ts` 的 `input` |
| 镜头 | `chaseFov`（56）、`cameraDistance`（5.1）、`impactShake`（0.2） | `world.ts`；`scenes/road.ts` 的 `update` |
| 镜头 | `lakeBloom`（0.30，标签「路面泛光」：六站共用的泛光强度，湖景时减弱） | `world.ts`；`scenes/road.ts` 的 `setup` |
| 放鸢礼 | `festivalLift`（2.8，冲线纸鸢升空速度） | `world.ts` |

**数据从哪里来。** `readRacePackage`（`data.ts:10–21`）取导出包内嵌的启动数据，或游戏在 Wing 实时舞台上运行时的 `boot.json`；`loadData`（`data.ts:23–40`）以这些行为回退向 `wing.table` 索取每张表，并按 id 把在 Wing 中编辑过的行合并上去。测试经 `tests/content.ts` 读同样的 `tables.json` 和 `tuning.json`，走同一个 `loadData`。

**双语。** `wing.text(id, params)` 返回 `strings` 行的 `zh` 或 `en` 并填入 `{n}`、`{name}`、`{route}` 等占位符；名称以 `zh`/`en` 成对的列放在内容行上，按 `wing.language` 选用。`release.json` 载有两种语言的商店文案。

## 改造指南

**加长发车文案。** `src/scenes/screens.ts` 的 `ribbon` 会把文字收进绶带两端的斜边。改一改 `tables.json` 里的 `cup.startRound`，再拉宽预览。沿绶带水平中线，在左端或右端外 4 个单位处点一下，再点文字，第二下才应开始倒计时。

### 新增赛道

1. 在 `tracks` 中加一行（各列见上文「一行赛道」）。`anchors` 按行驶方向排列，首尾自动连成闭环；`gates` 从小到大、最后一个为 1；`branch`、`ramp` 和三处路障不要互相重叠。`loadout.test.ts` 的「新增一行赛道即可入杯并独立发车」检查了这条路径。
2. 写 `cupId` 即可让它成为该杯赛的一站，位置由它在表中的顺序决定；不写则只作为单站出现在赛程图上。
3. 布景：给它几行带 `track` 的 `banks`（观众与树）和 `duskSites`（地标）；没有 `duskSites` 时，按 `theme` 使用 `shoreScenery` 的棚屋和 `groves` 的树（`world.ts`）。计时门可用已有的 `gateModel`，新门要在 `world.ts` 的映射里加一个模型。
4. 素材：赛道图 `map-<art>`，以及 `assets/` 中的 `music-<art>.wav`、`beat-<art>.wav`、`whistle-<art>.wav` 三段四小节分轨，在 `slots.json` 中各加一个槽；分轨按 `tempo` 同步播放，缺文件时由引擎生成配乐（`course-music.ts:9`、`:45–47`）。
5. 运行 `course-tour.test.ts`：它逐站检查赛程图、沿岸人群和末圈的实际飞湖都对应同一站；再运行 `cup-balance.test.ts` 看分站用时。

### 新增杯赛及其分站

1. 在 `cups` 中加一行：`id`、两种语言的名字、`crest`（纹章图片槽，如 `crest-first`）。
2. 新建或改写三行 `tracks`，把 `cupId` 设为新杯赛的 id；分站顺序就是它们在表中的顺序（`data.ts:32`）。
3. 在 `cupRewards` 中为它加绶带：`maxRank` 为 8、3、1 分别对应完赛、登台、夺冠，`rounds` 为须跑完的站数，`minFinishes` 为至少完赛的站数，`color` 和 `art`（图片槽 `swatch-<art>`、模型槽 `ribbon-tail-<art>`），`condition` 指向说明条件的 `strings` 行。
4. 积分来自共用的 `placingPoints`（12、9、7、5、4、3、2、1）；同分依次比胜场、总时间、末站名次和发车位（`championship.ts:67–81`）。
5. `championship.test.ts` 检查积分、同分和领奖；`cup-balance.test.ts` 对每座杯赛跑满全部组合（见「调整难度并用平衡测试验证」），新杯赛会自动加入。

### 新增车架或车手

1. 在 `drivers` 中加一行，填入 `id`、中英文名、四项数值与 `art`。用同一个 `art` 在 `drivers.ts` 的 `driverModel` 中设计脸型、头发和服装，在 `festival-models.ts` 的 `paperCuts` 中设计纸鸢纹样和配色。车尾织围、收鸢、展鸢和冲线放飞的纸鸢都用这份纹样。给 `portrait-<art>` 放入头像。
2. 场上始终是 `raceRules.fieldSize`（8）辆车：车手多于八位时，玩家之外按表序取前七位；`rivals` 的七行按席位分配驾驶习惯。
3. 在 `vehicles` 或 `parts` 中加一行，`getStats` 将增减值叠加到车手数值上。新外形在 `karts.ts` 建模，从 `models.ts` 导出，再在 `world.ts` 的 `createKart` 中按 `art` 选择模型槽。车架识别 `ferry`，其余用绷竹架。配件识别 `fin`、`brace`，其余用平纹箍。给整备棚加 `card-<art>` 或 `badge-<art>` 图片。
4. `loadout.test.ts` 检查三者独立叠加、发车冻结四项数值并保留七个不同对手。

### 新增道具

1. 在 `items` 中加一行。`effect` 决定规则，必须是已有的八种之一：`straight`（向前直飞）、`ink`（向后留墨）、`lane`（横扫车道）、`shield`（挡一次）、`homing`（追踪前车）、`boost`（加速）、`tripwire`（向后绊线）、`decoy`（骗开追踪）。新的效果要在 `items.ts` 的 `useItem`（`:109–128`）、`stepTool`（`:152` 起）、`applyHit`（`:129–138`）和电脑的 `itemDecision`（`:69–92`）中各写一处。
2. `weights` 是前段、中段、后段三组的抽取权重（按名次 1–2、3–5、6–8，`item-data.ts:7–11`）；`speed`、`range`、`duration`、`radius`、`delay` 是飞行与作用范围，`topFactor`、`extraAccel` 用于加速类，`splashS` 是墨迹遮挡时长。
3. 外观与声音：图标槽 `item-<art>`（`hud.ts` 的 `icons`）；三维模型要加进 `item-view.ts` 的 `models` 和 `sizes`（`:23–74`），槽名为 `tool-<id>`，不在其中的道具不会画出；出手声是 `sounds` 中的 `silk-<art>`，再加一个 `sfx-<art>` 槽；`action` 指向教学提示的 `strings` 行。
4. `items.test.ts` 检查抽取、单格携带、预警、命中、格挡和续存。

### 调整漂移与加速

1. 三级的门槛和收益在 `driftTiers`：`thresholdS`（0.55、1.15、1.85 秒）、`durationS`（0.6、1.0、1.6 秒）、`topFactor`（1.12、1.22、1.36）、`extraAccel`（5、8、11）、`color`（彩尾和火星的颜色）。
2. 何时能漂、漂起来什么手感在 `raceRules`：`driftMinSpeed`（12 米/秒）、`driftSteer`（0.25）、`driftGraceS`（未满一级时宽限 0.18 秒，回正或贴边纠偏时已得档位最多保留 0.54 秒，纠偏期间不会继续蓄火）、`driftRearGrip`（0.68）、`driftSlide`（0.13）。顺风带是 `stripDurationS`、`stripTop`、`stripAccel`；苇息囊是 `items` 中 `reed` 行的 `duration`、`topFactor`、`extraAccel`。三者同时生效时取最大值（`boostEnvelope`）。
3. 表现：彩尾的宽度、长度和扇形在 `world.ts`，视野和后拉也在这里调整；速度线在 `hud.ts` 的 `rays`。
4. `race-features.test.ts`、`showcase.test.ts` 和 `road-contact.test.ts` 检查蓄势、释放和演出时机；改了门槛之后再看平衡测试的用时。

### 调整电脑对手与追赶

1. 每档难度一行 `difficulties`：`aim`（瞄点距离 7、10、13 米）、`cornerPace`（弯速系数）、`aimErrorM`（横向误差）、`itemIntervalS`（考虑出手的间隔 1.4、1、0.65 秒）、`catchupMax`（追赶加成上限 5%、9%、11.5%）。
2. 每个席位的习惯是 `rivals` 一行：`lane`（偏好的横向位置）、`braking`（大于 1 刹得更早）、`takeShortcut`（是否走近道）。
3. 追赶：`rivalDriveFactor`（`ai.ts:13–15`）在落后领先者 `catchupStartM`（10 米）时开始、`catchupFullM`（55 米）时达到上限，乘在电脑车的动力上；玩家的车和已冲线的车不受影响。
4. 共用的驾驶参数在 `raceRules`：`aimLookaheadM`、`aimErrorM`、`reactionS`、`cornerPace`、`avoidanceM`、`paceBase`、`paceRange`、`laneJitterM`；`demonstrationPace`（1.03）只用于自动试玩中玩家那辆车。
5. `difficulty.test.ts` 检查三档的瞄点、出手间隔和追赶上限；`rivals.test.ts` 检查七车都能跑完、会互相让线。

### 调整难度并用平衡测试验证

1. 可调的是 `difficulties` 的五列、`rivals` 的习惯、`raceRules` 的电脑与追赶参数、车手与装配的数值、道具的权重和效果，以及赛道的 `timeLimitS`。
2. 运行测试：Wing 用 Node 的测试运行器运行 `tests/` 中的文件；在本地，于模板文件夹中运行 `node --test tests/*.test.ts`（需要能直接运行 TypeScript 的 Node）。
3. `cup-balance.test.ts` 让两座杯赛各用种子 1–12、在三档难度下各跑「强」「休闲」两种策略，共 432 个三圈分站。强策略就是电脑车手的 `driveAI`；休闲策略不漂移，转向超过 0.55 时油门乘 0.65。两者都走真实的 `stepRace`。
4. 每档每种策略输出一行 `balance`：`wins`（登台比例）、`podiumByCup`、`champions`、`medianStageS`、`medianCupS`、每趟积分和新得绶带数。测试断言：分站用时中位数 52–90 秒，整杯 165–255 秒；强策略在每座杯赛都有登台也有落选；行风档强策略 24 趟中登台 8–16 趟、夺冠 2–10 趟，休闲策略登台 1–6 趟；每档强策略多于休闲；强策略的登台次数顺风多于行风、行风多于逆风。
5. `balance.test.ts` 单独在照绢渡跑 12 个种子，玩家同样由 `driveAI` 驾驶，断言八车全部完赛、中位用时 52–90 秒、12 场中登台 4–8 场。

### 替换模型、图片或声音

1. **模型**是 83 个没有文件的 `model3d` 槽：代码里的模型就是槽位的替身（每次 `wing.slot3d` 调用的 `fallback`，在 `world.ts`、`item-view.ts` 和 `banks.ts` 中）。放进槽里的 `.glb` 或 `.gltf` 会替换它，按替身包围盒等比缩放。有动画片段的模型按替身高度适配。八个 `driver-` 槽标为 `rig: true`。观赛席 `stand-bank` 和林带 `grove-bank` 一个槽就是一整组；替身用 `InstancedMesh3D` 绘制，换成文件后整组只是一个模型。折起的纸鸢、展鸢和冲线纸鸢换成你自己的模型后，样子由模型决定；想让飘带系上去，在模型里放两个名为 `tail-left`、`tail-right` 的空节点，冲线纸鸢只放一个 `tail`。名字里不带车手的 `kite-folded` 槽是八个 `kite-folded-<车手>` 槽的类槽：放进模型后，凡是自己的槽为空的车手，折起的纸鸢都换成它。
2. 按上表找到对应模型文件。可用 `kit/model3d.ts` 的具名部件把衣袖贴到手臂上，或用多个截面放样车身。两副车架都要核对车轮中心和双手握点。先在整备棚切换车手，再从追车视角检查收鸢姿态，最后掠湖展翼。试玩后 Wing 把模型画在 `.wing/shots/6-models.png` 上。
3. **图片**是 47 个 `sprite2d` 槽，文件在 `assets/`：四张背景（`back-grid`、`back-atlas`、`back-ledger`、`back-podium`）和六张赛道图是 JPEG，其余是透明底抠好的 PNG，每张按显示的最大尺寸约两倍保存；`picture`（`art.ts:9–11`）优先用槽位文件，回退到随附的文件。按数据成系列的有 `portrait-<车手>`、`card-<车架>`、`badge-<配件>`、`item-<道具>`、`map-<赛道>`、`swatch-<绶带>` 和两个杯赛纹章；固定的有四张背景（`back-grid`、`back-atlas`、`back-ledger`、`back-podium`）、五个触屏键图、来袭旗、小地图车头和 `icon`。`assets/style.jpg` 是绘制美术所依据的风格图，没有槽位使用它，游戏也从不加载它。
4. **音效**是 `sounds` 的 43 个配方，用 `game.sfx.define` 定义（`audio.ts:4–8`）；40 个 `audio_sfx` 槽各列出一个配方，槽里放进文件就会替换合成音效，无论游戏是单次播放（`game.sfx.play`）还是循环播放（`game.sfx.loop`）。三个循环音，引擎声 `silk-motor`、漂移侧滑 `silk-drift` 和飞行风声 `silk-airflow`，没有槽位：要改就改 `sounds` 表中的对应行，或加一个列出它们的 `audio_sfx` 槽，让它们可以替换。
5. **配乐**：每条赛道三个 `audio_bgm` 槽（`music-`、`beat-`、`whistle-<赛道>`，共 18 个），文件随附在 `assets/`，由 `startCourseMusic` 用网页的音频按拍速对齐循环；放进新文件即可替换。菜单曲由引擎按 `menuMusic` 生成。没有主题曲槽（`…-bgm`）：这种槽里的文件会在游戏播放自己音乐（`game.music.play`）的地方播放，代替菜单的生成音乐，到赛道上就停下，由各站分轨播放。

### 新增按键绑定

1. 键盘和手柄在 `input`（`controls.ts`）中读取：转向 `a`/`d`/`left`/`right` 与 `game.keys.axis()`，油门 `up`/`w`，刹车 `down`/`s`，漂移 `space`，道具 `e`，环视 `q`/`r`；手柄左摇杆 `axis(0)`、右摇杆 `axis(2)`、`r2`/`l2` 踏板、`value(5)` 漂移、`value(2)` 道具。把新键加进对应的 `game.keys.down` 或 `pressed` 调用；`keydown` 监听里的列表决定按下哪些键时切回键盘布局。
2. 触屏分区在 `down`（`controls.ts`）；新分区要在 `Finger` 的 `role` 中加一项，并在 `hud.ts` 中画出它的按键和图片。
3. 新动作要在 `Drive`（`rules.ts:9`）中加一个字段，并写它的规则；电脑和测试会看到同一个字段。
4. 按法写在好几处，要保持一致：HUD 的提示文字（`lookKeys`、`lookPad`、`lookTouch` 等 `strings` 行和道具格的 `[E]`/`[X]`，`hud.ts` 的 `draw`）、`wing.project.json` 和 `wing.game.json` 中的 `controls`，以及设计文档的操作说明。`touch-driving.test.ts` 和 `menu-navigation.test.ts` 检查触屏转向和菜单移动。

## 质量标准

- Wing 于 2026-12-08 测得：规则测试 20 个文件 98 项全部通过；
- 游戏自动试玩约 32 秒并打到结局，计划里的 13 个系统全部被看到在起作用；
- 7 个画面层次清楚、Esc 可暂停、切到英文后无残留中文、有存档时标题页显示「继续」、读屏软件可到达 41 个控件；
- 在 844×390 横屏手机视口、CPU 降速 4 倍时每秒 60 帧；
- 试玩中出现的 56 个美术槽位都显示了图片或模型；
- 平衡：12 个种子、每个种子跑两座杯赛，强策略在 draft 难度胜率 0.88、steady 难度 0.50，休闲策略在 draft 难度 0.42。

## 用到的新能力

- **随风飘的飘带和长尾。** `src/streamers.ts` 用 `sdfSweep` 和 `sdfUnion` 雕好一条直带和一只纸蝶结，再按每条的长短、宽窄和颜色拉开，系在车尾纸鸢的两角、头巾、绶带和天上的纸鸢后面。转弯和起飞时绳结先动，后面一节跟着一节甩过去。长短宽窄写在 `src/world.ts` 的 `ties` 和 `kiteTail`，`weight` 越大垂得越低；各车手的颜色是 `src/festival-models.ts` 里 `paperCuts` 的 `band`；风是 `src/world.ts` 的 `BREEZE`，整备棚里的是 `src/scenes/garage.ts` 的 `draught` 和 `bow`，`bow` 总是迎着车头吹。一组只画一次，冲线时三十六条长尾也是。
- **跟着车走的木纹、漆面和绸纹。** `src/karts.ts` 的 `kartGrain` 和 `src/festival-models.ts` 的 `silkGrain` 选料子，`src/kit/model3d.ts` 用 `createSurfaceMaterial3D` 的 `space: 'object'` 把花纹留在木板和绸面上，车跑多快都不会滑动。`scale` 越大花纹越细，`strength` 定深浅，`bump` 定凹凸，`along: 'z'` 让木纹从车头走到车尾。光滑的漆面另加一层清漆（`clearcoat`），夕阳下有高光。做法相同的部件在所有模型里共用一份材质，八辆车同场时画起来更省。只想改其中一个模型时，先给它的网格换上 `clone()` 出来的一份，做法见 `src/world.ts` 的 `ghostMaterial`。
- **铺满整个屏幕。** `src/main.ts` 写 `fit: 'expand'`，长屏手机两侧不留黑边，设计尺寸仍是 960×540。`src/screen.ts` 的 `corner` 给出贴着屏幕一边或一角的图层，往里放东西照旧写设计坐标；`cover` 让底图盖满屏幕，`screenEdges` 给出避开刘海的四边。纯色底板按 `beyond` 向上下多铺一截，竖着拿手机也看不到板边。
- **平板上左右看到的一样宽。** `src/main.ts` 设 `game.camera.keepWidthBelow`，屏幕比 16:9 窄时，镜头改为上下多看一些。
- **描边字。** `src/screen.ts` 的 `edged` 用 `game.text` 的 `stroke` 与 `strokeColor`，名次、时速和圈数压在沙地与晚霞上也看得清。`outline` 定颜色，`strokeOf` 按字号定粗细，取四分之一的整数倍。
- **标题只写一份字。** `src/scenes/screens.ts` 的标题用一段文字的 `stroke` 做朱红边、`shadow` 做落影，不用把同一行字叠三遍。安装到电脑上的版本只画描边，不画落影。
- **读数不闪。** `retainLastText` 让旧数字留到新数字画好再换。只用在读数上，按钮文字不要用。
- **暂停键守住屏幕角。** `src/screen.ts` 的 `pinPause` 用 `game.pin` 把它按在右上角，窗口变化时引擎会重摆；`src/hud.ts` 的 `dressPause` 给它换上竹节图标。

## 用到的引擎功能

| API | 用途 | 位置 |
| --- | --- | --- |
| `PhysicsWorld3D`、`TriangleMeshShape3D`、`createVehicle3D`、`raycast` | 载具物理：由赛道样条生成主路、近道、湖线三层可探测的三角面；每辆车一个独立的物理世界，箱形底盘加四个射线车轮（前轮转向、后轮驱动），带悬挂行程、轮胎抓地和侧倾；每个固定步按路面写入每个轮胎的抓地（湿石、草地、漂移时后轮减抓地），再 `vehicle.update` 和 `world.step`；悬挂积分器随存档保存；落点预测用射线探测栈板 | `src/physics.ts:10–41`、`:48–61`、`:73–136`、`:137–141`；`src/rules.ts:155–157` |
| 规则中的驾驶模型 | 油门、刹车、滑行、超速回落、按抓地和车速限制的转向角速度、漂移横滑、草地减速、撞墙沿墙面反射（保留 0.78 切向、0.28 法向回弹）、车间按质量分配的位置分离与冲量、被道具击中时打转 | `src/rules.ts:95–184`、`:187–225`；`src/race-features.ts:240–243`；`src/ai.ts:9–11`；`src/world.ts` |
| `defineModel`、`wing.slot3d` | 用工具为可替换槽位构建默认模型，后轮随车架选择 | `src/drivers.ts`、`src/karts.ts`、`src/riverside.ts`、`src/festival-models.ts`、`src/dusk-landmarks.ts`、`src/item-view.ts`、`src/banks.ts`、`src/world.ts` |
| `wing.slot3d`、`wing.act` | 车手、车架等有独立槽位。起飞 `jump`、出手 `attack`、被击中 `hit`、冲线 `cheer` | `src/world.ts`；`src/item-view.ts:84`；`src/banks.ts` |
| `HeightField3D`、`createTerrain3D` | 起伏的湖岸地形：330 米见方的高度场，按高度和坡度着色（卵石、芦苇、石坎）；镜头杆按地形抬高 | `src/landscape.ts`；`src/shoreline.ts:8–26`；`src/world.ts` |
| `createGeometry3D`、`createStandardMaterial3D`、`createUnlitMaterial3D` | 晚霞穹顶、道路、栈桥和湖台网格（顶点色），起伏的山路高度来自锚点 | `src/landscape.ts` |
| `createWater3D` 及其镜像 | 湖面：460 米水面，波纹，镜像贴图 768 像素；自定义 GLSL/WGSL 片元画出落日方向的金色碎光；湖景时加强反射、每帧重绘 | `src/landscape.ts`；`src/world.ts` |
| `createTrail3D` | 车尾彩尾：三级各一色、每个后轮一条，三级释放时沿行驶线展开成扇形 | `src/world.ts` |
| `createGpuParticles3D` | GPU 粒子：每辆车四个轮下水雾（湿石和飞湖时）和一个后轴尘土（上草时），远车停发 | `src/world.ts` |
| `game.burst` | 撞碎路障的碎片、三级点火和蓄火的火星、碰撞火花 | `src/world.ts`；`src/scenes/road.ts` |
| `renderer.postProcess`（泛光）、`worldLook` | 泛光强度取滑杆 `lakeBloom`，湖景时减弱；建模工具的调色（泛光、环境光遮蔽、暗角、饱和度、对比度） | `src/world.ts`；`src/scenes/road.ts` |
| `game.look` | 低角度暖色夕阳、天空与地面颜色、雾 | `src/world.ts` |
| 接地影、`Mesh3D` | 每辆车下的半透明接地影（不依赖阴影贴图），湖上飞行时隐藏；带光照的网格和人群实例设为接收阴影 | `src/world.ts`；`src/landscape.ts`；`src/banks.ts` |
| 追车镜头 | 跟随车身方位，车速越快视野越宽、距离越远；车群中抬高；Q/R、右摇杆或拖动环视；末圈掠湖构图；冲线固定机位 | `src/world.ts`；`src/sightline.ts:5–13`、`:38–43`；`src/controls.ts` |
| `Raycaster3D` | 挡住车手、落点或前方车道的对手车临时变成半透明；挡住视线的地标和树隐藏 | `src/world.ts` |
| `InstancedMesh3D` | 每组观众的衣袍和两种助威姿态合计分三批绘制。每组林带只需一批。 | `src/banks.ts` |
| `game.shake`、`game.hitStop` | 撞墙和撞车时震屏、撞墙停顿 0.045 秒，被道具击中时震屏 | `src/scenes/road.ts` |
| `game.sfx`、`game.music`、`createBrowserAudio` | 43 个合成音色；引擎循环音（引擎、侧滑、风声）随车速变调、道具出手声按方位声像；三段 WAV 分轨按拍速同步循环，末圈和飞湖时调轨；菜单曲由引擎生成 | `src/audio.ts:4–14`；`src/course-music.ts:7–66`；`src/scenes/road.ts` |
| `wingPlay3d`（`@egret/wing/runtime`） | 舞台、背景、铺满屏幕、暂停键、`setup`、`update`，窗口变化时的 `arrange` | `src/main.ts` |
| `wing.scenes` | 七个画面 | `src/scenes/screens.ts`；`src/scenes/garage.ts`；`src/scenes/cups.ts`；`src/scenes/road.ts` |
| `wing.table`、`wing.tune` | 表格与滑杆 | `src/data.ts:23–40`；`src/world.ts`；`src/controls.ts`；`src/scenes/road.ts` |
| `wing.progress`、`wing.save` | 带版本的比赛存档，个人档案与偏好 | `src/session.ts:63–200` |
| `wing.state`、`wing.emitEvent`、`wing.commercial.track` | 逐帧状态，过门、漂移、滑翔、碰撞、胜负事件，`level_start`、`level_win`、`level_lose`、`tutorial_step`、`tutorial_complete`、`upgrade`、`cup_finish` 统计 | `src/main.ts`；`src/scenes/road.ts`；`src/session.ts:28–40`、`:94`、`:170–198` |
| `wing.tag` | 给玩家的车加标记，并关联镜头滑杆 | `src/world.ts` |
| `wing.ui`、`game.keys`、指针事件 | 主题、按钮、提示；键盘与手柄；多指触屏 | `src/scenes/screens.ts`；`src/scenes/road.ts`；`src/controls.ts` |

## 制作过程

《霞渡放鸢》由 OpenAI Codex CLI（本机，模型 gpt-6.2-astra）在 Egret Wing 工作室里，按第一方需求（`wing.project.json` 的 `brief`）在 Egret Engine 7 上做出（制作时为 7.0.6，当前引擎版本见 `wing.project.json`，骨架 `driving3d`）。计划 8 个步骤，全部完成（`wing.project.json` 中均标记为完成）。2026-12-07 本机 Codex 沙箱损坏，制作在第 2 步后停下；第 3–8 步于 2026-12-08 在 Codex 的 unelevated 沙箱里用「继续搭建」请求完成，后几步用上了 Wing 在沙箱外借给 AI 的无头浏览器。之后做了一轮整理到模板标准，请求由 Claude Code（Anthropic）撰写；为了当天交付，没有做界面层次整理和独立评审。代码、设计、测试、商店页、图片和模型由该 AI 完成，模型用 Wing 的建模工具在代码中搭成。Claude Code 把风格图压缩为 JPEG（`assets/style.jpg`），并撰写了本导读和设计文档的英文版（`design.md`，中文原文为 `design.zh-CN.md`）。Wing 的试玩截图在 `.wing/shots/`。代码、美术和文字采用 Apache-2.0 许可。

发布前，Claude Code 于 2026-12-08 做了一次只读审查，列出本模板的缺陷，并在当天修好，逐个画面在浏览器里用两种语言和手机尺寸核对：重启后比赛的场景留在下一个画面下面（整备棚里看到的是赛道的地面），比赛再次搭建时被画两遍；画面离开后才到的图片留下灰块；整备棚、绶带页、领奖台和比赛 HUD 上英文重叠或溢出；HUD 的底牌先空着出现；制作名单只有中文；整备棚车架卡和配件徽章的半透明白底（已重新抠图）；电脑上的小窗口一直保留触屏键；Wing 无法兑现的音效槽；以及文档中的名称、数值和引用。图片现按显示尺寸的约两倍保存，两张纸本背景改为 JPEG。

后续美术改版使用 OpenAI Astra 6.3 Ultra 和 Wing 建模工具，参考本作头像、配色与纸鸢纹样，重做了车手、车辆、树木、建筑、路障和观众。几何模型可直接编辑 TypeScript 源码，原有的替换槽位继续可用。
