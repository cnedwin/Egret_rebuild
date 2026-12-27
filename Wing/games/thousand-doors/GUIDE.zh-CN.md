# 一响千门 · Egret Wing 模板

## 鼓响定排

沿金线发射第一枚爆竹。第 16 至 31 响之间，发射键变成鼓面。点一下，或重新按空格、回车或手柄 A，第 32 响就会落到最靠近门槛的一排。放过鼓点则照常结算。首波只有一排，适合练习。第二波试试保门和多清后排两种打法。

在花签摊点选竹筒签，可以预看收签后与每位搭档还差几级。竹筒已满和已经合成有单独的标记，三张都看完再收签也可以。

**看第一道折点**

首发沿初始角度点「发射」，观察第一道折点，清完第一波可直接选签。纸兽背后有一层深色衬影，便于在灯笼前辨认。菱形标出首个可预测的折点，纸花只在实际击破或满响时亮起。减少动态效果时仍保留静态折点。

灯巷与雪桥使用两幅独立夜景。场景音频改编自莫扎特 K.331 第三乐章《土耳其进行曲》（1784 年版）开头，依据公版乐谱合成，未使用第三方录音。发射、弹回、击破和满响使用分层的纸响与低频撞击。

《一响千门》（A Thousand Doors）是一款竖屏物理弹射肉鸽游戏，背景是除夕夜的庙会。纸扎的年兽小妖一排排往街门压下来；玩家在屏幕底部拖出一道金色瞄线，松手弹出爆竹，爆竹在福灯、木桩、销花风车和响坊之间来回弹跳，碰到小妖就炸开。每回合三发；打完后存活的小妖一齐前进一行，越过门槛的小妖要扣门火。每清一波，玩家从三张花签里留一张：一种新爆竹、给已有爆竹添一级药，或一件器物。两种满级爆竹可以合成一种进化爆竹，它第一次发射时会点亮整座庙会的灯。一夜十五波，第 5、10、15 波各有一头带甲的大年兽；每局挣到的赏钱无论胜败都能带回灯下花坊，请守灯人、开场地、学永久手艺。按文件清点：15 波、6 种小妖、3 头首领、10 种基础爆竹、6 份配方与 6 种进化爆竹、26 张花签（爆竹签 20 张、器物签 6 张）与 6 件器物、3 位守灯人、2 处场地（各有 4 类机关和 12 盏庙灯）、4 门各两级的手艺、20 张内容表、62 个图片槽，以及 `plan.json` 中的 13 个系统。舞台为 450×800 竖屏，支持触屏、鼠标、键盘和手柄。

## 高光时刻

`wing.project.json` 的需求说明写明了两个时刻，并要求自动试玩里也能看到：一发爆竹在场地里连续弹跳几十次，每弹一下音调升高、火花变大，最后炸成满天礼花，把整排小妖一起掀飞；两种爆竹合成时全屏暗下来，两道火光在空中缠绕成一支新的进化爆竹，它第一次发射时，整个庙会的灯笼一起亮起。

- **三十二响。** 每处场地的牌坊旁都有一条响廊：两根相距 56 的竖直响柱，柱脚横着一片簧舌。从 32 宽的入口向上射入的爆竹，被簧舌导向一次，随后在两柱之间折线上行，每次横渡 44，每碰一下就是一声，比上一声高一级。第 32 声时，一道金线从碰点沿最近的有妖横排扫过去，整排一起被掀起，街上空开出六朵菊花礼花。每局开局时瞄线就对准响廊入口，所以第 1 波（「开门一响」，同排六只角签仔）的第一发就能独自清场。
- **双芯合花。** 一份配方的两件材料都到 3 级时，花签摊打开合花。合花时舞台暗下来，两道火从两件材料原来的位置升起，绕同一条竖轴盘旋一圈半，扣成新爆竹的剪影，再显出名字和本领。新成品记为「待首发」；它第一次发射的那一刻，本场十二盏庙灯在同一帧里换成成品自己的灯色亮起，此后整局都保持暖芯。

| 环节 | 位置与时机 |
| --- | --- |
| 瞄准坊口 | `src/rules.ts` 的 `initializeFront` 让每局都从 `corridorAimAngle`（`src/mechanisms.ts`）开始。响廊开放且瞄线射入时，`src/scenes/corridor-view.ts` 的 `makeCorridorView` 把响柱上的 32 道刻痕全部点亮作为预览，提示行写「沿金线松手，或按发射敲响牌坊」 |
| 入廊 | 入口是 `src/scenes/physics.ts` 中的一个传感器刚体。`corridorCrossing` 和 `enterCorridor`（`src/mechanisms.ts`）只接收在 `corridorReady` 时向上穿过入口、尚未分裂的母弹，按 `corridorSlope`（0.19）设定速度方向，并让入口关闭 `corridorCooldown`（3）个回合 |
| 计响 | 在 `src/scenes/physics.ts` 的 `tick` 中，一次接触 `begin` 只有在爆竹此前已离开那个实体（`touchingSolids`）时才算一声，墙角在同一步里碰到的两个面只算一次；`noteBounce`（`src/projectiles.ts`）增加该弹的计数和 `longestRicochet` |
| 音高与火花 | `src/scenes/fight-view.ts` 的 `bounce` 以 2^((n−1)/`bouncePitchSteps`) 的音高播放 `bounce`（`bouncePitchSteps` 为 24），按碰点横坐标定左右声道。`contactInk`（`src/impact-frame.ts`）给第 n 声一个火花档位（每四声升一档）、2 + n 粒火星（不超过该档上限）和 3 到 10 宽的亮芯。响柱每碰一次亮一道刻痕，下方的牌子显示「{n} 响」 |
| 第 32 声 | `src/projectiles.ts` 的 `resolveSalvo`：击鼓锁定的近门排，或未击鼓时与爆竹高度最近的有妖横排（同距取靠门一排）一次性承受该弹伤害 + `salvoBonus`（12）。任何路线上的任何一枚爆竹，只要达到 `maxBounces`（32）都一样 |
| 礼花 | `src/scenes/fight-effects.ts` 的 `salute` 和 `drawShow` 在短暂的夜墨下，用 `signature.sweep`（0.3 秒）把金线从碰点沿整排画过去，并从 `signature.firstCrown`（0.84 秒）起开出六朵 `saluteBlooms`。`salvoPose`（`src/signature-timing.ts`）在金线到达时把每只纸偶掀起（`rise` 0.23 秒，停到 `apexUntil` 0.82 秒，`fall` 0.34 秒）。播放 `salvo`，重击顿帧与震屏（`heavyHitStop` 0.055 秒、`heavyHitShake` 3），音乐压低 0.46 秒（`src/audio.ts` 的 `sound`）；提示行写「三十二响 · 满街开花」，等 `saluteHold`（1.28 秒）后进入花签摊 |
| 合花 | `exchangeMaterials`（`src/fusion.ts`）扣掉两件材料，装上成品，并把它加入 `pendingIgnitionIds`；演出开始前已经存档 |
| 双火缠绕 | `src/scenes/fusion.ts` 的 `mountWeave`：一层暗幕，两件材料的图片沿 `flamePoint`（相位相反，一圈半）在 `signature.weave`（1.2 秒）内飞行，成品在 `reveal`（0.4 秒）内显形，再停留 `display`（0.76 秒）；播放 `weave` 和守灯人的合花台词。「跳过演出」可提前结束 |
| 首发 | `src/rules.ts` 的 `launch` 调用 `takeIgnition`（`src/fusion.ts`），给这一发记上 `ignitionId` 并设置 `lanternLit`。`src/scenes/lane-lights.ts` 的 `makeLaneLights` 在同一帧把十二盏灯芯换成成品的 `lampColor`，即使近撞让这一发立刻收弹，也保持满亮 `signature.fullWicks`（1.12 秒），并以三个音高播放 `kindle` |
| 末妖 | `src/scenes/level.ts` 的 `hit` 回调把 `game.timeScale` 设为 `slowScale`（0.28），持续真实时间 `slowTime`（0.36 秒） |
| 上报 | `longestRicochet`、`evolvedTubeCount`、`pendingIgnitionIds` 和 `lanternLit` 经 `wing.state` 上报 |

**减少动态效果。** `game.reducedMotion` 打开时（来自 Wing 的「减少晃动和闪光」或系统偏好），满响时整排不再掀起：纸偶在原地淡出（`salvoPose`），金线一次画完，也不开礼花。合花的两条火路保持静止，只改变透明度（`weaveFrame`）；十二盏灯仍在同一帧亮起，只是不再放大。没有火星和纸屑（发射器被清空），没有顿帧、震屏、闪屏和末妖慢镜，伤害数字也不再上浮。

**自动试玩。** Wing 自行游玩（`wing.autoplay`）时，`src/autoplay.ts` 走和玩家相同的操作：街上的瞄准与发射（`battleControls`）、花签摊上显示的按钮，以及花坊的柜台。它先在标题停 1.2 秒，进花坊买下 `previewOrders` 中 `opening` 的几行（缀禾、缝灯巷、一级长瓦尺），再沿金线打出第一发，所以开场几秒就能看到三十二响。`keeperSlip`（`src/keeper-policy.ts`）追求守灯人自己的配方，即双节跳配团锦花，因此第 5 波收签后打开合花，第 6 波打出第一枚百瓣天棚并点亮庙灯。开局满响以 2.2 倍速播放，成品首发以 1 倍速播放；普通齐射在同一套固定步物理上于一帧内算完，时钟为 24 倍速。若一夜失守，它买一级厚门笺后重新开街；若守到天明，就按 `dawn` 的几行依次购置（一级厚门笺、闻梆、翻花埠、二级厚门笺），下一夜到翻花埠借木桩折射，并把还没展示过的爆法放慢到看得清（`src/preview-flight.ts` 的 `firstFlightPace`）。

## 试玩与克隆

新开一夜，只点一下「发射」。爆竹还在飞时看一眼，应该写着「余 2 发」。鼓面出现时再点原处，就能让第 32 响落在最靠近门槛的一排，不会多花一发。

| 操作 | 触屏或鼠标 | 键盘 | 手柄 |
| --- | --- | --- | --- |
| 瞄准 | 在场地下半部拖动：短滑微调瞄线，长拖沿手指方向；或点灯台上方某处，朝那里瞄准；或点两枚金箭，每次 2° | ← → 或 A D，每按 2°，按住每秒 70° | 左摇杆 |
| 发射 | 拖动至少 12 单位后松手、点灯台，或按「发射」 | 空格或回车 | A |
| 取消瞄准 | 拖回起点 12 单位以内 | | |
| 换爆竹 | 点底部竹筒栏里的那一支 | 1～4 | LB、RB |
| 选花签 | 点一张签，再按「收签，守下一波」 | 1～3 或 ← →，再按回车 | 十字键、A |
| 合花或留用 | 「合花 · 装入新竹」或「留用两筒」；「上一页」「下一页」翻看各对材料 | ← → 翻页，↑ ↓ 或 Tab 移动焦点，回车 | 十字键、A |
| 购置 | 「守灯人」「场地」「手艺」三个标签；上下划动货单，点一行选中，再点主按钮 | 1～3 切标签，↑ ↓ 或 Tab 移焦点，在货单上 ↑ ↓ 或 ← → 逐件换，回车 | 十字键、A |
| 暂停 | 右上角的印章 | Esc | Start |

标题画面就是题匾下第 1 波的街面：六只角签仔已经就位，上方写着场地和目标（「缝灯巷 · 守过 15 波」），瞄线已对准响廊入口；第一次拖动松手或按「发射」，就是一发开局的实弹。底部一行是「花坊」「设置」「制作人员」。有未打完的一夜时，宽按钮写着「继续守街」，回到上次离开的地方；已分胜负的一夜不再续，按「发射」开下一夜。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」三个按钮。克隆会生成一个属于你的项目，模板本身保持不变。本作基于 `levels` 骨架制作（见 `wing.project.json` 的 `skeleton`），那里还写有 `"exampleOf": "levels"`：新游戏从这个骨架起步、且需求读出的类型与本作最接近时（Wing 比较两份需求读出的游戏类型；解谜类会读潮光显影），Wing 会把本模板的 `src/`、`tests/`、设计文档、`plan.json`、`tables.json`、`release.json` 和本导读交给智能体作为范例。

## 用到的新能力

下面每一条都能搬进自己的游戏。改动里面的数值，画面马上看得出差别。

- **铺满长屏。** `src/main.ts` 写 `fit: 'expand'`，450 × 800 的街面留在正中，规则里的坐标一个不动，四周多出来的地方由街景的镜像和夜色接着画（`src/scenes/street.ts` 的 `hangStreet`、`dusk`）。上沿的题匾和读数画在 `head(game)` 上，下沿的按钮画在 `foot(game)` 上，这两层在 `src/scenes/screen-fit.ts` 里按 `game.safe` 各自贴边。
- **满街的光共用一张图。** `src/scenes/light.ts` 在开局时算出一张 128 × 128 的柔光圆点，染上颜色、拉到要的大小，再加到街上，盖到的砖石就亮起来。`lampLight` 是一盏灯，`ember` 是飘着的火星，`aura` 是牌子四周的一圈光，`makeBand` 是烧着的引线。`across`、`down` 是半宽和半高，`strength` 是中心亮度，`color` 是光的颜色。门火剩得越多，守灯人脚下越亮（`src/scenes/fight-view.ts` 的 `hearth`）。
- **灯多了就用图，少用渐变。** 一个叠加的渐变要切成几百个三角形，一张图只要两个。网页一帧最多画 65,536 个三角形，安装包一帧最多送约 350 KB 的图形数据；几十盏渐变灯会超出，画面停在上一帧。渐变留给铺满屏幕的夜色和牌面（`street.ts` 的 `dusk`、`board`）。
- **烟花现画，不用贴图。** `src/scenes/fight-effects.ts` 的 `fireFlower` 沿每条辐射线画三笔，放多大都清楚。笔画只画一次，绽放时只改大小和透明度；底下衬一盏灯光，照亮背后的街。`petals` 是辐射线条数，`radius` 是大小，六朵的位置和颜色在 `saluteBlooms` 表里。每一笔单独从 `beginFill` 到 `endFill`，只要两三个三角形；许多笔放进同一次填色，会互相切成几千个。
- **数字带深边。** `street.ts` 的 `edgeOf` 给浅色字加深色描边；伤害数字用 4 单位的边，压在灯笼和纸兽上也读得清（`fight-view.ts` 的 `numbers`）。原生安装包画描边、不画投影，所以不靠 `shadow`；描边宽取 0.5 的整数倍。
- **先打中谁，谁描金边。** `fight-view.ts` 的 `aimedAt` 是一个 `outline`，只套在金线会先碰到的那一只上，`width` 是边的宽度。
- **花坊是能滚动的货单。** `src/scenes/shop-counter.ts` 用 `createSkinUi` 做列表，只为看得见的几行建部件，选中、按下各有样子。在 `heroes`、`arenas` 或 `permanentUpgrades` 加一行就多一件货，行的大小是文件开头的 `wide` 和 `high`。这套工具不管键盘，方向键和手柄仍走 `src/scenes/workshop.ts` 的 `update`。
- **升级前后一眼看清。** 货单里「6 → 7」是三段文字，最后一段换成绿色、大一号（`src/scenes/workshop.ts` 的 `wareOf`）；`src/scenes/paper-ui.ts` 的 `figures` 用 `textRuns` 把一句说明里的数字换成金色，遇到比较只亮箭头后面的那个。
- **买到手时放一朵烟花。** `shop-counter.ts` 的 `celebrate` 用 `ui.popups` 弹出一张牌，进出动画写在 `enter` 和 `leave` 里，`seconds` 是停留时间，点一下或按一个键就收走。
- **弹窗打开时，身后的街失焦。** `src/scenes/shell.ts` 的 `soften` 给街面和读数各加 `blurRadius: 5`，关上就撤掉；花签摊、合花和结算页背后的街用 `blurRadius: 6`（`street.ts` 的 `hangBackdrop`）。取值是 0 到 8 的整数。
- **滤镜要省着用。** 原生安装包一帧最多画 8 个带滤镜的节点，网页 32 个；这里守街时用 1 个，弹窗打开时最多 3 个。滤镜套在一整层上，去掉它时画面也要站得住。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：在 450×800 上调用 `wingPlay`（`fit: 'expand'`、`orientation: 'portrait'`），右上角放暂停键，并挂上语义树 `reading`；加载数据、会话、`wing.theme` 与 `wing.ui.theme`、改版的对话框、署名与音频，注册画面；语言切换时重建当前画面；每帧调用 `wing.state` |
| `src/stage.ts` | `W`、`H` |
| `src/data.ts` | 各行的类型；`loadData`（经 `wing.table` 读 20 张表，缺失时回退到导出包内嵌的启动数据、Wing 的 `boot.json` 或随附的 `tables.json` 与 `tuning.json`）；`installTables`（为各行建索引，检查编号、波号、阵谱、配方、价格和灯位，并补出缺少的开筒签、添药签和器物签）；`gameRows`、`feel`（实时读取滑杆）、`countWord`（中文数字）、`countText`（英文单数） |
| `src/state.ts` | `GameState`（版本 3）：本局、局外档案（钱包、持有凭证、手艺等级）和飞行中的一发，全在一个对象里；`report` |
| `src/rules.ts` | 一局的规则：`initializeFront`、`beginPlay`、`newRun`、`setAim`、`nudgeAim`、`selectTube`、`fireShot`、`fireEncore`、`settleShot`、`claimUpgrade`、`chooseFusion`、`snapshotGame`、`restoreGame`（存档校验与迁移）；瞄线 `trajectoryInfo`；熟手策略 `chooseShotAngle`；平衡测试用的固定步求解器 `simulateShot` |
| `src/mechanisms.ts` | 响廊（`corridorReady`、`corridorAimAngle`、`corridorCrossing`、`enterCorridor`）、风车的转动（`advanceRotor`、`strikeRotor`、`predictedRotorAngle`），以及 `nextSurface`：一条射线对墙、底槽、灯笼、木桩、响柱、斜檐、叶片和小妖求最近的碰面 |
| `src/projectiles.ts` | 伤害与爆法：`impactEnemy`（所有接触共用的一个结算入口）、`split`、`chainedHits`、`detonatePetal`、`resolveEchoes`、`steerProjectile`、`noteBounce`、`resolveSalvo` |
| `src/enemy-turn.ts` | `markIntents`（提前一回合亮出的动作）和 `advanceEnemies`（先整阵前进并结算越线，再执行已预告的横移、护甲、补血、召唤和布甲） |
| `src/rewards.ts` | 花签与器物：`dealOffers`、`legalUpgrade`、`applyUpgrade`、`slipDetails`、`previewUpgrade`、`partnersOf`、`passiveValue`、`turnCapacity`、`consumeEffect`、`finishBlessings` |
| `src/fusion.ts` | `eligibleRecipes`、`exchangeMaterials`、`takeIgnition` |
| `src/workshop.ts` | 局外账本：`purchase` 及柜台用的 `reserveFor`、`shortfall`，`equip`、`openStarterPermits`、`craftBonus` 及 `gateCapacity`、`baseDamageBonus`、`aimLength`、`clearReward`，`bindStreet`、`validWorkshopSave` |
| `src/persistence.ts` | `initializeSession`、`save`、`resume`、`unfinishedSave`（标题是否提供「继续守街」）：存档位 `auto`（自动试玩用 `preview`），版本 1 |
| `src/telemetry.ts` | `moment`（每条统计事件带的字段）、`afterReward` |
| `src/keeper-policy.ts` | 自动试玩与平衡测试共用的策略：`keeperSlip`、`keeperTube`、`keeperAngle`，以及新手的 `noviceGuides` 和 `noviceAngle` |
| `src/autoplay.ts` | `autoplay`：通过界面上实际显示的操作和花坊订单完成自动试玩；`releasePreviewFollowup` |
| `src/audio.ts` | `setupAudio`（音效配方与乐曲）、`sound`（音高、声像、压低伴奏）、`stepAudio`、`music`、守灯人台词（`keeperLine`、`speakKeeper`）、`localizeCredits` |
| `src/formation-sight.ts` | `formationAtRest`（敌阵落到格心前不能出手）、`thumbBearing`（拖动转向） |
| `src/impact-frame.ts` | `impactFrame`（同一帧内同一只兽的伤害合计）、`inkLimits`（固定容量）、`contactInk`（每一响的火花） |
| `src/preview-flight.ts` | `firstFlightPace`、`shownPatterns`：自动试玩第一次展示某种爆法时放慢到看得清 |
| `src/signature-timing.ts` | `signatureTiming`、`wickBeat`、`salvoPose`、`weaveFrame`、`wickFrame`：两个招牌时刻的节拍 |
| `src/scenes/level.ts` | 注册 `title` 和 `level`：街面、输入、「发射」与金箭、竹筒栏、暂停菜单、末妖慢镜、自动试玩的速度，以及每一发的存档与统计 |
| `src/scenes/physics.ts` | `makeStreetPhysics`：引擎物理世界、各个刚体和风车关节、计响、入廊 |
| `src/scenes/fight-view.ts` | `makeFightView`：状态栏、小妖及其动作、瞄线和给目标描的金边、拖尾、伤害数字、碰撞音、被掀飞的纸偶 |
| `src/scenes/fight-effects.ts` | `fireFlower`（一朵烟花）；`makeFightEffects`：火星与纸屑的粒子发射器、碰点的闪光、爆面花印、满响的金线与礼花 |
| `src/scenes/corridor-view.ts` | `makeCorridorView`：牌坊、响柱和风车的图片，32 道刻痕，响廊牌子 |
| `src/scenes/lane-lights.ts` | `makeLaneLights`：十二盏庙灯及首发点灯 |
| `src/scenes/enemy-signs.ts` | `hangWaveCord`（场地上方的十五枚门钉）、`makeEnemySigns`（地面上的预告标记、首领名牌）、`markEnemy` |
| `src/scenes/tube-effects.ts` | `trailInk`（每种爆法的拖尾颜色）、`showWeaponMark`（每种爆法留下的印记）、`beadsForFlight` |
| `src/scenes/tube-rack.ts` | `mountTubeRack`、`tubeName` |
| `src/scenes/first-watch-guide.ts` | `firstWatchGuide`：起拖框和末发教学 |
| `src/scenes/screens.ts` | 注册 `draft`、`fusion`、`workshop`、`win` 和 `loss`：各画面的按钮、焦点和按键 |
| `src/scenes/draft.ts` | `mountSlips` |
| `src/scenes/fusion.ts` | `mountRecipeBook`、`mountWeave` |
| `src/scenes/workshop.ts` | `mountWorkshop`：三个柜台、购买与焦点 |
| `src/scenes/shop-counter.ts` | `counterList`（货单）、`counterWindows`（买到手时弹出的牌） |
| `src/scenes/dawn.ts` | `dawnGate`：天明时打开的门和十五枚门钉 |
| `src/scenes/street.ts` | `theme`；字和牌面：`label`、`edgeOf`、`board`、`plate`、`cartouche`；背景：`drawStreet`、`hangBackdrop`、`hangSign` |
| `src/scenes/light.ts` | `lampLight`、`ember`、`aura`、`makeLight`、`makeBand`：一张柔光圆点染成的各种光 |
| `src/scenes/paper-ui.ts` | `paperUi`（`createSkinUi` 的一套部件）、`passage`（自动换行的字）、`figures`、`mainButton`、`notice`、`leap` |
| `src/scenes/screen-fit.ts` | `arrangeScreen`、`onScreen`；`page`、`head`、`foot` 三层；`acrossScreen` |
| `src/scenes/prints.ts`、`print-bindings.ts` | `mountPrint`、`mountCounterPrint`、`warmPrints`；自动生成的 `indexedPrint` 和 `playRecordedLine` |
| `src/scenes/still-prints.ts` | `hangPicture`、`hangSeal`：不呼吸的图片（远景、花坊、题匾、门、印章） |
| `src/scenes/reading.ts` | `reading`（语义树）、`readScene`、`readAimButton`、`readerHasFocus` |
| `src/scenes/shell.ts` | `fitWingDialogs`（按主题重排 Wing 的暂停、设置和制作人员卡片）、`soften`、`mountPauseSeal` |

`game.mjs` 只导入 `src/main.ts`。`scripts/generate-prints.mjs` 根据 `wing.game.json` 写出 `src/scenes/print-bindings.ts`；`scripts/verify-art.mjs` 是一个发布检查，模板中没有其他地方调用它（见「质量标准」）。`types/` 存放引擎的类型声明，`tsconfig.json` 把导入路径映射到这里。下文的模块路径均从 `src/` 算起。

**画面。** `title`（第 1 波的街面，带 `front`，不可暂停）和 `level` 共用 `scenes/level.ts` 的 `enterStreet`。清完一波进入 `draft`；收签后若有可合的配方就进入 `fusion`，否则进入 `level` 的下一波，最后一波之后进入 `win`；门火耗尽进入 `loss`。花签摊上的「看看合花印」以图谱模式打开 `fusion`。`workshop` 可从标题、暂停菜单和失守画面进入，天明放完谢幕花后也会进入；在那里按「上街守灯」开始新的一局。若最后一波的合花留下一件待首发的成品，天明放谢幕花时会先回到已清场的街上，打出这一发。

**状态。** 所有数据都在 `state` 这一个 `GameState` 里：种子、波次、回合、门火、弹位；小妖及其预告；飞行中的一发（每个弹体的位置、速度、弹数和已击目标，以及待发的回响）；风车相位；竹囊（`inventory`）、器物（`passives`）、待选的三张签、选中的配方和 `pendingIgnitionIds`；本局赏钱与结果；以及局外的钱包、已有的守灯人与场地、手艺等级和最后结算的局号。`persistence.ts` 经 `wing.progress` 以版本 1 保存 `{game: snapshotGame(), screen}`：每次出手、每一发收束、换竹、选签与收签、合花、购置之后，以及切换画面时。`restoreGame` 把内层状态从版本 1、2 迁移上来，自相矛盾的存档一律拒收，当前这局保持不变。在飞行中存下的档，读回时按保存的弹体重建刚体，接着飞完同一发。

**规则与表现。** 所有输入、自动试玩和测试都走同一组规则调用（`fireShot`、`selectTube`、`claimUpgrade`、`chooseFusion`、`purchase`）。实战中，`scenes/physics.ts` 用引擎物理世界移动爆竹，把每次接触交给纯规则（`impactEnemy`、`noteBounce`、`resolveSalvo`、`enterCorridor`）；平衡测试则通过 `simulateShot` 运行同一套规则，它以相同的固定步用 `nextSurface` 追踪同样的形状，瞄线也用这个追踪器。`src/` 顶层的模块除 `main.ts` 和驱动画面操作的 `autoplay.ts` 外，无论直接还是经由画面模块，都不加载引擎的值，测试可以直接导入。

**界面。** `scenes/street.ts` 的 `theme` 保存 `design.zh-CN.md`「界面」一节的设计令牌。`main.ts` 把它交给 `wing.ui.theme`，`fitWingDialogs`（`scenes/shell.ts`）用它重排 Wing 的暂停、设置和制作人员卡片，把收尾的操作做成高大的主按钮。`label` 的字号从不小于注字。游戏画出的文字，以及它重排的 Wing 卡片上的文字，都用同一字体 `uiFont`（微软雅黑）；题匾上的标题另用书法字体，`wing.ui.button` 的按钮保留 Wing 自己的字体。每个画面的主按钮由 `mainButton`（`scenes/paper-ui.ts`）画成金牌，它仍是 `wing.ui.button`，按压、声音和读屏名都由 Wing 提供。`uiFont` 先写微软雅黑，再写苹方、Noto Sans CJK SC 和系统的无衬线字体，所以没有微软雅黑的设备上仍显示无衬线字体。

| 令牌 | 值 |
| --- | --- |
| `primary` / `onPrimary` | `0xffc441` / `0x491407` |
| `secondary` / `onSecondary` | `0x284055` / `0xfff0cf` |
| `danger` / `onDanger` | `0xa92c38` / `0xfff5de` |
| `surface` / `onSurface` / `muted` | `0x172235` / `0xfff0cf` / `0xc8b99f` |
| `font` | 大标题 40，标题 30，正文 21，注字 18 |
| `radius`、`height` | 9；主按钮 76，次要 64，文字 64 |

每个画面只有一个主操作：

| 画面 | 主操作 | 其他 |
| --- | --- | --- |
| 标题 | 「发射」，有未打完的一夜时为「继续守街」 | 「花坊」「设置」「制作人员」 |
| 守街 | 「发射」 | 两枚金箭、竹筒栏、暂停 |
| 花签摊 | 「收签，守下一波」（最后一波为「收下谢幕签」） | 三张花签；「看看合花印」 |
| 双芯合花 | 「合花 · 装入新竹」；演出中为「跳过演出」 | 「留用两筒」「上一页」「下一页」 |
| 合花图谱 | 「回花签摊」「回到灯台」「回到账房」或「回到标题」 | 「翻看下一个配方」 |
| 灯下花坊 | 「购买 · {价钱}」或「已持有 · 下局装备」 | 「守灯人」「场地」「手艺」、货单、「上街守灯」（局中为「继续守街」）「回到标题」 |
| 天明，千门开 | 「放谢幕花」 | 「回到标题」 |
| 门火熄了 | 「再守一次」 | 「回花坊」「回到标题」 |

按钮不可用时会说明原因。「发射」会写「飞行中」「正在结算这波」，或在敌阵走向格心时写「敌阵落位中」；没选签时「收签，守下一波」写「挑一张花签」；钱不够时购买键写「还差 {n} 文」，首局开街前要留给初始守灯人和场地的钱也算在内，这时点它会说明「首次开街需留 {n} 文」；已有的物件写「下局已装备」或「已习成」。点不可用的按钮，或点已经装好的竹筒，会弹出原因，例如「这筒已装好」。

## 系统

测试文件位于 `tests/`。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 掌火瞄射（`ammoSpent`） | `setAim`、`nudgeAim`、`fireShot`、`trajectoryInfo`；`scenes/level.ts` 的 `controls`；`thumbBearing` | `runRules`（发射、瞄准和 `ammo` 各列） | `aim.test.ts`、`formation-sight.test.ts` |
| 门线守夜（`breachDamageTaken`） | `settleShot`；`advanceEnemies`；`turnCapacity` | `runRules.gateHp`、`gateRow`；`enemies.breach`、`bosses.breach`、`returnRow`；护灯结 | `gate.test.ts`、`outcome.test.ts`、`night-watch.test.ts` |
| 岁序布阵（`wavesCleared`） | `spawnWave`、`finishWave`；`markIntents`、`advanceEnemies`；`scenes/enemy-signs.ts` | `waves`、`enemies` | `night-watch.test.ts`、`first-watch.test.ts`、`formation.test.ts` |
| 守岁结局（`outcome`） | `settleShot`、`advanceAfterClaim`、`settleLedger`；`win` 与 `loss` 画面；`dawnGate` | `runRules.victoryReward` | `night-watch.test.ts`、`gate.test.ts`、`outcome.test.ts` |
| 坊间机巧（`corridorReadyTurn`） | `mechanisms.ts`；`scenes/physics.ts`；`scenes/corridor-view.ts` | `arenas`（`obstacles`、`rotor`、`arch`、`corridor`）、`mechanisms`；`corridorSlope`、`corridorCooldown` | `mechanisms.test.ts`、`salvo.test.ts` |
| 三十二响（`longestRicochet`） | `noteBounce`、`resolveSalvo`；`scenes/physics.ts` 中的计响；`scenes/fight-effects.ts` 的 `salute`；`salvoPose` | `maxBounces`、`salvoBonus`、`bouncePitchSteps`、`signature`；`saluteBlooms` | `salvo.test.ts`、`impact-frame.test.ts`、`signature-timing.test.ts` |
| 十筒爆法（`secondaryDamageDealt`） | `impactEnemy`、`split`、`chainedHits`、`detonatePetal`、`resolveEchoes`、`steerProjectile`；`showWeaponMark` | `firecrackers`、`evolvedFirecrackers` | `projectiles.test.ts`、`evolved-projectiles.test.ts`、`flower-stall.test.ts` |
| 花签选三（`claimedThroughWave`） | `dealOffers`、`legalUpgrade`、`applyUpgrade`、`slipDetails`；`claimUpgrade`；`mountSlips` | `upgrades`、`passives`；`draftSize`、`limitTubes`、`maxTubeLevel`、`levelDamage` | `flower-stall.test.ts`、`first-watch.test.ts` |
| 双芯合花（`evolvedTubeCount`） | `eligibleRecipes`、`exchangeMaterials`、`takeIgnition`；`chooseFusion`；`mountRecipeBook`、`mountWeave`；`makeLaneLights` | `recipes`、`evolvedFirecrackers.lampColor`、`arenas.lights`；`signature` | `fusion.test.ts`、`signature-timing.test.ts` |
| 岁兽甲阵（`bossArmorStripped`） | `hurt`（`projectiles.ts`）中的护甲；`markIntents`、`advanceEnemies`；`makeEnemySigns` | `bosses`、`waves.boss` | `night-watch.test.ts`、`first-watch.test.ts` |
| 赏钱归账（`earningsBanked`） | `hurt` 中的击破赏、`finishWave`、`settleLedger`；`clearReward` | `enemies` 与 `bosses` 的 `bounty`；`waveReward`、`victoryReward`、`openingPurse` | `ledger.test.ts`、`balance.test.ts`、`outcome.test.ts` |
| 花坊开埠（`ownedPermitCount`） | `purchase`、`equip`、`openStarterPermits`、`bindStreet`；`mountWorkshop` | `heroes`、`arenas`（`price`）；`defaultHero`、`defaultArena` | `permits.test.ts`、`formation.test.ts` |
| 手艺传家（`permanentRanks`） | `purchase`、`craftBonus`、`gateCapacity`、`baseDamageBonus`、`aimLength`、`clearReward` | `permanentUpgrades` | `crafts.test.ts`、`permits.test.ts`、`content-extension.test.ts` |

每个检查键都由 `main.ts` 经 `wing.state` 逐帧上报：`state.ts` 的 `report()` 加上 `scene`。`outcome` 一直是 `playing`，直到门火耗尽（`lost`），或最后一波的花签收下、合花也已了结（`won`）。Wing 的试玩按 `plan.json` 的约定检查每个键是否变化或增加。

## 内容即数据

`tables.json` 共 20 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 一行是 | 列 | 读取方 |
| --- | ---: | --- | --- | --- |
| `runRules` | 1 | 一夜的规则 | 见「规则行」 | 处处都读，即 `content.rules` |
| `arenas` | 2 | 一处场地 | `id`、`zh`、`en`、`slot`、`price`、`left`、`right`、`top`、`drain`、`lights`（12 个点）、`rotor`（`x`、`y`、`width`、`height`、`baseDegPerSecond`、`initialAngle`）、`arch`（`x`、`y`、`width`、`height`、`angle`）、`corridor`（`left`、`right`、`top`、`bottom`、`entryX`、`entryY`、`entryWidth`、`direction`、`wallThickness`）、`obstacles`（`id`、`kind`、`x`、`y`）、`descriptionZh`、`descriptionEn` | `bindStreet`、`mechanisms.ts`、`scenes/physics.ts`、`corridor-view.ts`、`lane-lights.ts`、`street.ts`、花坊 |
| `mechanisms` | 4 | 一类机关 | `id`、`zh`、`en`、`speedScale`；`radius`（灯笼、木桩）；`boostDegPerSecond`、`decaySeconds`（风车） | `nextSurface`、`advanceRotor`、`scenes/physics.ts` |
| `heroes` | 3 | 一位守灯人 | `id`、`zh`、`en`、`price`、`tube`、`slot` | `bindStreet`、`workshop.ts`、花坊、`keeperVoiceId` |
| `firecrackers` | 10 | 一种一级的基础爆竹 | `id`、`zh`、`en`、`slot`、`damage`、`children`、`inkPattern`，以及决定爆法的各列（见「一行爆竹」） | `projectiles.ts`、`rewards.ts`、`fight-view.ts`、`tube-effects.ts` |
| `evolvedFirecrackers` | 6 | 一种进化爆竹 | 同上，另有 `lampColor`、`descriptionZh`、`descriptionEn`；`enShort`（四行），竹筒栏印的较短英文名 | 同上；`lane-lights.ts`、`scenes/fusion.ts`、`tube-rack.ts` |
| `recipes` | 6 | 一份合花配方 | `id`、`a`、`b`、`result`、`zh`、`en` | `fusion.ts`、`partnersOf`、`keeperSlip`、合花图谱 |
| `enemies` | 6 | 一种小妖 | `id`（它在阵谱里的字母）、`zh`、`en`、`slot`、`hp`、`armor`、`breach`、`bounty`；`action`、`period`（X、G、L）；`armorGift`、`armorLimit`（G）；`healAmount`、`healRange`（L）；`foldReduction`（T）；`hideFullHealth`（J） | `spawnWave`、`projectiles.ts`、`enemy-turn.ts`、`enemy-signs.ts` |
| `bosses` | 3 | 一头带甲年兽 | `id`、`zh`、`en`、`slot`、`hp`、`armor`、`breach`、`bounty`、`action`、`period`、`returnRow`；`exposedDamage`（B5）；`summonKind`、`summonCount`、`summonRow`（B10）；`wardCount`、`armorGift`、`reforgeAt`、`reforgeArmor`（B15）；名牌用语 `omenZh`/`omenEn`、`castZh`/`castEn`、`brokenZh`/`brokenEn`、`reforgeZh`/`reforgeEn`、`reforgedZh`/`reforgedEn` | 与 `enemies` 一同建索引，读取方相同 |
| `waves` | 15 | 一波 | `id`、`number`、`zh`、`en`、`frontRow`、`healthBonus`、`formation`；`boss`（第 5、10、15 波） | `spawnWave`、`advanceAfterClaim`、`hangWaveCord`、`dawnGate`、`scenes/level.ts` 的配乐 |
| `passives` | 6 | 一件器物 | `id`、`zh`、`en`、`slot`、`effect`、`value`；`cap`（宽口筒、镂花尺、护灯结）；`repeat`（添香纸、红药包、补门笺）；`heal`（补门笺） | `rewards.ts`、`projectiles.ts`、`enemy-turn.ts` |
| `upgrades` | 26 | 一张花签 | `id`、`kind`（`new`、`level`、`passive`）、`target`、`zh`、`en`、`descriptionZh`、`descriptionEn` | `dealOffers`、`slipDetails`、`mountSlips` |
| `strings` | 98 | 一条界面文字 | `id`、`zh`、`en`；部分行带变体（见「双语」） | `wing.text`；变体经 `gameRows` 读取 |
| `sounds` | 21 | 一个合成音效 | `id`、`recipe`（`wave`、`from`、`to`、`seconds`、`volume`、`decay`）；`tail`（10 行有，接续的音头） | `setupAudio` |
| `music` | 6 | 一段乐曲 | `id`、`play`（`mood`、`seed`、`tempo`、`bars`）、`intensity` | `setupAudio`、`music` |
| `voices` | 6 | 一句守灯人台词 | `id`、`zh`、`en`、`preferredVoice`、`rate`、`pitch` | `keeperLine`、`speakKeeper` |
| `credits` | 3 | 一条署名 | `id`、`role`、`roleZh`、`roleEn`、`name` | Wing 的制作人员面板；`localizeCredits` |
| `permanentUpgrades` | 4 | 一门手艺 | `id`、`zh`、`en`、`slot`、`prices`、`values`、`descriptionZh`、`descriptionEn`、`effect` | `workshop.ts`、花坊 |
| `previewOrders` | 7 | 自动试玩的一笔购置 | `id`、`visit`（`opening`、`dawn`）、`kind`、`item`、`rank` | `autoplay.ts` |
| `saluteBlooms` | 6 | 满响的一朵礼花 | `id`、`x`、`y`、`r`、`t`、`color` | `scenes/fight-effects.ts` |

**规则行。** `runRules` 只有一行 `eve`。一夜的长度不在这里：`installTables` 把 `fullNight` 设为 `waves` 的行数。

| 分组 | 列（值） |
| --- | --- |
| 舞台与网格 | `originX`、`originY`（225、690）、`columnX`（105、153、201、249、297、345）、`rowY`（152）、`rowPitch`（54）、`gateRow`（9）、`enemyRadius`（19） |
| 一发 | `speed`（680）、`maxSpeed`（840）、`radius`（6）、`maxAngle`（68）、`shotSeconds`（5）、`step`（1/120）、`maxBounces`（32）、`bouncePitchSteps`（24） |
| 瞄准 | `keyAngle`（2）、`heldAnglePerSecond`（70）、`dragThreshold`（12）、`thumbAnchor`（64）、`thumbStart`（4）、`thumbLearnAngle`（0.5）、`previewReflections`（2）、`aimLength`（360） |
| 回合与竹囊 | `ammo`（3）、`gateHp`（6）、`draftSize`（3）、`limitTubes`（4）、`maxTubeLevel`（3）、`levelDamage`（1） |
| 响廊 | `corridorSlope`（0.19）、`corridorCooldown`（3）、`salvoBonus`（12） |
| 赏钱 | `openingPurse`（30）、`waveReward`（3）、`victoryReward`（15） |
| 开局 | `defaultHero`（`he`）、`defaultArena`（`lane`） |
| 节拍 | `signature`：`sweep` 0.3、`rise` 0.23、`apexUntil` 0.82、`fall` 0.34、`firstCrown` 0.84、`saluteEnd` 1.8、`fullWicks` 1.12、`weave` 1.2、`reveal` 0.4、`display` 0.76 |
| 策略 | `aimErrorPeriod`（4）、`aimErrorDegrees`（6）、`noviceTargets`（3） |

**一张阵谱。** `waves` 一行的 `formation` 从前排往后排列出各行，每列一个字符：`.` 为空，字母是 `enemies` 的编号，`B` 是本波的 `boss`。前排站在第 `frontRow` 行，后一排在第 `frontRow − 1` 行；普通小妖和它们召出的小妖加 `healthBonus` 点血，首领不加。格心坐标为 x = `columnX[col]`，y = `rowY` + 行号 × `rowPitch`，第 `gateRow` 行就是门槛。

**一行爆竹。** 爆法由一行带了哪些列决定，由 `projectiles.ts` 的 `impactEnemy` 和 `steerProjectile` 读取：

| 列 | 爆法 | 用到的爆竹 |
| --- | --- | --- |
| `children`、`childAngle`、`childDamageScale` | 首次命中后分瓣 | 双节跳 |
| `seekRadius`、`turnDegrees` | 追最近的小妖（基础爆竹须先反弹一次） | 寻檐哨、穿檐金线 |
| `blastRadius` | 半径内每只小妖都受伤 | 团锦花、开岁铜钟 |
| `pierceTargets` | 穿过至多 n 只不同的小妖 | 石榴摔、穿檐金线 |
| `bouncesPerBead`、`maxBeads` | 每 n 次反弹加 1 伤 | 算珠串、满盘响玉 |
| `returns` | 命中后折返一次 | 回梭子、满盘响玉 |
| `echoDelay`、`echoDamage`，以及 `echoColumns` 或 `echoRadius` | 延时再打一次，范围是一排格子或一个圆 | 空鼓芯、开岁铜钟 |
| `stripArmor`、`bareBonus` | 先剥甲；无甲目标额外受伤 | 朱砂印、开岁铜钟 |
| `falls`、`fallScale` | 穗火落向本列下方最近的小妖 | 垂穗星 |
| `chainRadius`、`chainScale`、`chainJumps` | 跳向最近的新目标 | 走马捻 |
| `childDamage`、`childBlastRadius` | 各自爆开的花瓣 | 百瓣天棚 |
| `fallColumns`、`fallTargetsPerColumn`、`fallDamage` | 三列里最靠门的几只各受穗火 | 千丝灯瀑 |
| `forkRadius`、`forkDamage` | 各追一只不同邻敌的火梭 | 并蒂流星 |

`inkPattern` 决定拖尾颜色和印记（`trailInk`、`showWeaponMark`），也是自动试玩记录「已展示过的爆法」所用的键。

各表的连接方式：守灯人的 `tube` 和配方的 `a`、`b` 指向 `firecrackers` 的行，配方的 `result` 指向 `evolvedFirecrackers` 的行；`upgrades` 一行的 `target` 指向一种基础爆竹（`new`、`level`）或 `passives` 的一行（`passive`）；一波的 `boss` 指向 `bosses` 的一行，阵谱里的字母指向 `enemies`；召唤用的 `summonKind` 是 `enemies` 的编号；`previewOrders` 一行的 `item` 指向守灯人、场地或手艺。每个 `slot` 都指向 `wing.game.json` 中的一个图片槽，`voices` 的编号是各守灯人的 `voice-<id>-start` 和 `voice-<id>-fuse`。`strings` 和 `credits` 由 Wing 读取，用于 `wing.text` 和制作人员面板。三行署名（策划与编写、剪纸绘制、作曲与音效）用两种语言写明 AI；创作者可把 `name` 换成自己的名字。

**滑杆。** `tuning.json` 有 10 个值，由 `data.ts` 的 `feel` 经 `wing.tune` 实时读取。

| 分组 | 键（默认值） |
| --- | --- |
| 火迹 | `trailLife`（0.14） |
| 命中 | `hitStop`（0.028）、`hitShake`（1.5）、`heavyHitStop`（0.055）、`heavyHitShake`（3）、`hitShakeTime`（0.12） |
| 收尾 | `finishHold`（0.46）、`slowScale`（0.28）、`slowTime`（0.36）、`saluteHold`（1.28） |

**数据从哪里来。** `loadData` 逐张向 `wing.table` 询问 20 张表，回退数据依次取导出包内嵌的启动数据、Wing 预览中的 `boot.json`，或随附的 `tables.json` 与 `tuning.json`，因此编辑器提供的行优先。随后 `installTables` 建立索引；编号缺失或重复、阵谱残缺、配方缺材料、守灯人的爆竹不存在、手艺的价格与数值长度不一时，都会报错停止。测试通过 `tests/fixture.ts` 直接安装 `tables.json`，`tests/content-extension.test.ts` 检查编辑过的表、缺失的表和滑杆能按上述方式混合加载。

**双语。** `wing.text(id, params)` 返回 `strings` 中对应行的 `zh` 或 `en`，并填入 `{n}` 之类的占位符；中文里的数目由 `countWord` 写成汉字（三十二）。有几行 `strings` 不止 `zh` 和 `en`：签面上的短写（六行 `draft…` 上的 `zhShort`/`enShort`）、`shopEquipped` 上的 `zhMaster`/`enMaster` 和 `zhPaid`/`enPaid`、标题的目标（`start` 上的 `goalZh`/`goalEn`）、暂停印章的读屏名（`resume` 上的 `pauseZh`/`pauseEn`）、`hintDrag` 上的金箭与首夜教学用语、花坊的简称（`shortZh`/`shortEn`），示例账单的标题（`win` 和 `loss` 上的 `previewZh`/`previewEn`），以及数目为一时的英文写法（六行上的 `enOne`，如 *1 coin*、*1 shot left*，由 `data.ts` 的 `countText` 选用）。名称和说明写在各自的内容行上，按 `wing.language` 取用；花签的说明由 `slipDetails` 按本局实时数值填写。在设置对话框以外切换语言时，`main.ts` 会重建当前画面。`localizeCredits` 按语言用 `roleZh` 或 `roleEn` 设置每行署名的 `role`，`fitWingDialogs` 让制作人员卡片的标题随当前语言；`release.json` 存放双语商店文案。

## 改造指南

**调整鼓面大小。** 在 `src/scenes/salute-drum.ts` 中一起改 `firePad` 和鼓面上的透明触区。拉高窗口，靠近「发射」键的一端点一下。等它换成鼓面，在原处再点也应能击鼓。

### 新增一种爆竹

1. 复制一行爆法合用的 `firecrackers`，填上新的 `id`、`zh`、`en`、`slot`（`tube-<id>`）和 `damage`；保留它的爆法列和 `inkPattern`，或按「一行爆竹」组合各列。
2. 花签会自动生成：一种爆竹若没有自己的 `upgrades` 行，`installTables` 会以 `draftDirect` 的措辞（「直击伤害 {a} → {b}」）补上 `new-<id>` 和 `level-<id>`。为它写 `kind` 为 `new` 或 `level` 的 `upgrades` 行，就会用你自己的文字取代。
3. 在 `wing.game.json` 中声明一个带 PNG（放在 `assets/`；不透明的图也可用 JPEG）的 `sprite2d` 槽，然后运行 `node scripts/generate-prints.mjs`，把这个槽的字面 `wing.slot2d` 分支加进 `src/scenes/print-bindings.ts`，Wing 的静态检查读的就是它。在此之前，`mountPrint` 会经 `wing.slots` 加载这张图。
4. 新的 `inkPattern` 需要在 `trailInk` 中加一种颜色，在 `showWeaponMark`（`scenes/tube-effects.ts`）中加一种印记；沿用已有的样式则什么都不用加。
5. 调大 `plan.json` 中 `scale.counts` 的 `firecrackers`，并把这张图加进设计文档的美术清单。`tests/content-extension.test.ts` 追加一行带独立图片槽的团锦花副本，检查它能上签、能领取、能发射，并能炸到邻妖。
6. 全新的爆法需要写代码：在 `TubeRow`（`data.ts`）上加一列，在 `impactEnemy`（`projectiles.ts`）中实现效果，在 `firstFlightPace`（`preview-flight.ts`）中加一个分支，让自动试玩知道何时算展示过，并在 `tests/projectiles.test.ts` 中加测试。

### 新增一份合花

1. 加一行 `evolvedFirecrackers`：`id`、名称、`slot`（`evo-<id>`）、`damage`、`children`、爆法各列、`lampColor`（首发时十二盏灯的颜色）、`descriptionZh` 与 `descriptionEn`（显示在合花图谱和演出中），以及 `inkPattern`。
2. 加一行 `recipes`：`a` 和 `b` 是两种不同的基础爆竹，`result` 指向新的那一行，再填 `zh` 和 `en`。材料缺失或相同的配方会被 `installTables` 拒绝。
3. 当 `a` 和 `b` 都到 `maxTubeLevel`（3）级、且成品尚未持有时，合花就会打开（`eligibleRecipes`）。`dealOffers` 在奇数波优先给出当前竹缺少的搭档，并优先为等级较低的材料添药，配方按表中顺序考虑。
4. 图片、拖尾颜色和印记的做法与爆竹相同。`tests/fusion.test.ts` 把 `recipes` 的每一行都从初始的双节跳出发，经实弹和正常选签走到合花与首发，并检查首发只点亮庙灯一次。

### 新增一波、一种小妖或一头首领

1. 一波就是 `waves` 的一行：下一个 `number`（波号必须从 1 起连续）、`frontRow`、`healthBonus` 和 `formation`（见「一张阵谱」）。一夜会自动变长：`fullNight`、全胜奖励、场地上方的门钉和天明的门钉都随行数变化，`tests/content-extension.test.ts` 就追加了第十六波。`tests/night-watch.test.ts` 锁定了现有的十五波及其首领，平衡目标也是按十五波定的，所以要随表一起修改。
2. 一种小妖是 `enemies` 的一行，`id` 是一个不为 `B` 的字母，用在阵谱里。它的行为只能是已有的动作之一，或者没有动作：`step`（每 `period` 回合横移）、`guard`（给同排最近的友军加 `armorGift` 甲，不超过 `armorLimit`）、`heal`（给 `healRange` 内缺血最多的友军补 `healAmount`）。`foldReduction` 让它像拓门童一样缩进门板，`hideFullHealth` 让它满血时不显示血条。再加上它的 `imp-<id>` 图片。
3. 一头首领是 `bosses` 的一行，由某一波的 `boss` 指名，在阵谱中以 `B` 放置。它越线后退回第 `returnRow` 行，动作为 `step`（配 `exposedDamage`）、`summon`（`summonKind`、`summonCount`、`summonRow`）或 `ward`（`wardCount`、`armorGift`、`reforgeAt`、`reforgeArmor`）；名牌上的字取自它的 `omen…`、`cast…`、`broken…`、`reforge…` 和 `reforged…` 列。有首领的波次播放 `boss` 配乐。
4. 新的动作需要写代码：`Intent` 类型（`state.ts`）、`markIntents` 和 `advanceEnemies`（`enemy-turn.ts`）、存档检查 `validEnemyAction`（`rules.ts`），以及 `scenes/enemy-signs.ts` 中 `groundMarks` 的地面标记和 `markEnemy` 的身上标记。
5. 调大 `plan.json` 中的 `waves`、`enemies` 或 `bosses`。

### 在物理世界中新增机关

场地的机关同时存在于两个求解器里，二者必须一致：一个是 `makeStreetPhysics`（`scenes/physics.ts`）建立的引擎物理世界，负责实战中爆竹的运动；另一个是 `nextSurface`（`mechanisms.ts`），负责画瞄线，也驱动平衡测试的 `simulateShot`。

1. 再加一盏灯笼或一根木桩只需改数据：在 `arenas` 那一行的 `obstacles` 中加一项 `{id, kind, x, y}`。两个求解器都会遍历 `obstacles`，把它当作半径为该类 `radius` 的圆，反弹时把速度乘以 `speedScale`；`fight-view.ts` 会挂上它的图片。坐标与场地某个 `lights` 点重合的灯笼，还会带一颗更大的灯芯。
2. 新的一类实体需要：一行 `mechanisms`（`speedScale`，圆形还要 `radius`）；在 `makeStreetPhysics` 中用 `solid(role, id, x, y, shape, angle)` 加一个静态刚体，并新增一个 `Role`；在 `nextSurface` 中加上同样的形状（`circle`，或按爆竹半径扩张轮廓的 `box`，与引擎的接触一致）；再经 `wing.slot2d` 挂上图片。
3. 会动的部件照风车的做法：一个 `dynamic` 刚体，用零长度的 `distance` 关节（`world.addJoint`）钉住中心，每个固定步由规则设定它的角度（`advanceRotor`，再赋给 `blade.angle`），并把同一个角度交给 `nextSurface`（预览用 `predictedRotorAngle`）。预览中，碰到活动部件之后的路线画成虚线（`dynamicFrom`）。
4. `tests/mechanisms.test.ts` 检查机关表、风车和簧舌，`tests/salvo.test.ts` 在每处场地打出响廊那一发，检查响柱上的 32 次接触。也要在实场复核首个碰点：`design.zh-CN.md` 的「验收」一节要求静止机关的首个碰点与预览相差不超过 7 单位。

### 新增守灯人、场地或手艺

1. 守灯人是 `heroes` 的一行：`id`、名称、`price`、`tube`（一种基础爆竹）和 `slot`（`hero-<id>`）。再加两行 `voices`，即 `voice-<id>-start` 和 `voice-<id>-fuse`，并在 `wing.game.json` 中声明对应的 `audio_voice` 槽（带 `line`）；`tests/soundscape.test.ts` 要求每位守灯人两者齐备。运行 `node scripts/generate-prints.mjs`，把它们加进 `playRecordedLine`。
2. 场地是 `arenas` 的一行：`slot`（`bg-<id>`）、`price`、场地边界 `left`、`right`、`top`、`drain`，`lights`（首发提示会数它们）、`rotor`、`arch`、`corridor`（`direction` 为 1 时从左侧入口向右导引，−1 为镜像）和 `obstacles`。列位和门槛来自 `runRules`，各场地共用，摆放机关时要让开。`drawStreet`（`scenes/street.ts`）以字面名加载 `bg-alley` 和 `bg-quay`，其他远景经 `wing.slots` 加载。
3. 手艺是 `permanentUpgrades` 的一行：`effect` 取 `gateHp`、`damage`、`aimLength`、`waveReward` 之一，每级一个价格和一个数值（`prices`、`values`）。新的效果需要在 `craftBonus` 及其调用处（`workshop.ts`）写代码。`tests/content-extension.test.ts` 追加了第二门加门火的手艺。
4. 花坊会列出 `heroes`、`arenas` 和 `permanentUpgrades` 的每一行，所以新的守灯人、场地或手艺立刻就能按价购买。默认的守灯人和场地在第一次开局时从迎年封里付款（`openStarterPermits`），在此之前，其他购置都会预留出这笔钱。
5. `tests/salvo.test.ts` 会购买并布置每一处场地，检查它的响廊那一发在响柱上碰满 32 次并清掉第 1 波。调大 `plan.json` 中的 `heroes`、`arenas`、`permanentUpgrades` 或 `voices`；若要自动试玩去买，再加 `previewOrders` 行。

### 调整数值并验证

1. 规则和内容在 `tables.json`（`runRules` 这一行和各内容行）；命中手感、拖尾和收尾节拍在 `tuning.json`。Wing 读这两个文件，测试也读同样的 `tables.json` 和 `tuning.json`。
2. 运行测试：Wing 在每个里程碑后用 Node 的测试运行器跑一遍；在本地，于模板文件夹中运行 `node --test tests/*.test.ts`，Node 需能直接运行 TypeScript（这里用的是 Node 26）。
3. 看测试打印的几行：新手与熟手各一行 `balance`（胜局数、胜局时长中位数、赏钱中位数、第 10～12 波的越线伤害，以及熟手每一局的明细），还有 `first_wave`、`first_five_waves`、`fusion`（每份配方选过的签），以及 `lane` 和 `quay` 的响廊那一发。平衡测试断言：12 局中胜 5～9 局，胜局等效时长中位数 4～8 分钟，每局赏钱中位数 55～190 文，熟手每个胜局 135～240 文；目标写在 `design.zh-CN.md` 的「验收」一节。
4. 有些测试锁定了现有数值，例如 `tests/salvo.test.ts` 中第 1 波响廊那一发的 32 次接触和 9 文、`tests/night-watch.test.ts` 中首领的护甲、`tests/evolved-projectiles.test.ts` 中的进化爆法、`tests/crafts.test.ts` 中各手艺的第一级，以及 `tests/soundscape.test.ts` 中的拍速。有意修改时，要连同这些测试和设计文档一起改。

### 替换图片或声音

1. 图片是 `wing.game.json` 中的 62 个 `sprite2d` 槽，文件放在 `assets/`：PNG，以及五张不透明的场景图用的 JPEG（`bg-alley`、`bg-quay`、`bg-workshop`、`dawn-gates`、`torn-gates`）；Wing 据此写出 `slots.json`，即素材面板和预览读取的列表。用同名文件替换，或在素材面板里替换。各表用 `slot` 指明自己的图片（守灯人、场地、爆竹、小妖、首领、器物和手艺）。
2. 每张图都经 `scenes/print-bindings.ts` 中的 `indexedPrint` 以字面名挂载。这个文件由 `scripts/generate-prints.mjs` 根据 `wing.game.json` 生成，因为 Wing 按字面槽名建立索引；不在其中的槽仍可经 `wing.slots` 加载。替换的图片解码期间，小妖、守灯人和爆竹先显示一个画出来的剪纸剪影（`fallbackDraw`）。
3. 场地远景（`bg-alley`、`bg-quay`）、花坊、题匾和结算页的门由 `scenes/still-prints.ts` 的 `hangPicture` 挂成静止的位图，夜墨是盖在上面的渐变。长屏上远景的镜像会接在四周，所以替换的图四边最好没有字。
4. 音效是 `sounds` 表中的 21 个配方（`game.sfx.define`）。每个都有一个 `audio_sfx` 槽 `sfx-<id>`，其 `sounds` 列表写着它；在槽里放文件即替换对应的合成音。
5. 开街与天明用 `festival-front`，对战用 `festival-lane`，歇市与失守用 `festival-stall`。创作者可通过 `theme-bgm` 整体替换，文件不可用时回到六行 `music` 配置。
6. 六个 `audio_voice` 槽目前没有录音。有录音时由 `wing.say` 播放（`playRecordedLine`）；没有时，`speakKeeper` 按台词音量调用设备上的本地发声人（`preferredVoice`、`rate`、`pitch`），台词同时以字幕显示在屏幕上。
7. `assets/style.jpg` 是绘制这些图片所依据的风格板，没有图片槽使用它。

## 质量标准

**规则测试。** `tests/` 中有 26 个测试文件、94 个测试和一个夹具 `tests/fixture.ts`；它们导入规则模块和数据文件，`tests/content-extension.test.ts` 另外导入 `scenes/prints.ts`。使用 Node 26 运行测试。

| 文件 | 测试数 | 覆盖内容 |
| --- | ---: | --- |
| `aim.test.ts` | 2 | 金箭每点一次转 2°，直接发射和读档续局保持同一条弹线与弹位；预览与实弹起点相同、转角上限 68°，连按和子瓣都不多扣一发 |
| `balance.test.ts` | 4 | 新手只在可见瞄线内尝试最前三个目标和坊口；两种策略各跑十二个种子（见下）；同一花坊连守三夜只付一次开台钱；十二个种子都能清掉第一排，赏钱逐笔守恒 |
| `content-extension.test.ts` | 3 | 只加一行一槽的第十一种爆竹能上签、发射并炸开；加第十六波和第二门加门火的手艺无需改别处；编辑器的行优先，缺失的表和滑杆回退 |
| `crafts.test.ts` | 2 | 四门手艺各两级，旧价签或差一文都不扣款，等级从下一局起生效；一级分别给 7 点门火、+1 基伤、430 瞄线和每波 4 文，存档中的旧弹保持原伤 |
| `evolved-projectiles.test.ts` | 6 | 六种进化爆法各一 |
| `first-watch.test.ts` | 9 | 按局种稳定发出的三签、重进与只领一次；寻檐哨的追踪；自动试玩的响廊一发与团锦花；卸匾岁的横移、破绽与越线；折脚巡与梆肚郎；满囊时的器物；旧存档；添药与器物；十二个种子打完前五波 |
| `flower-stall.test.ts` | 5 | 每种爆竹都有开筒签和添药签；八个种子能拿到全部十种爆竹；各种竹囊状态下都发三张互异的合法签；已领的签读档后仍只生效一次；六件器物的上限 |
| `formation-sight.test.ts` | 3 | 敌阵和首领横移落到格心前不能追射；拖动转向 |
| `formation.test.ts` | 1 | 第 1 波在第 3 行；开台的 8 文和 4 文只付一次 |
| `foundation.test.ts` | 2 | 首批图片和商店图标都声明为 PNG 或 JPEG 文件；双语字纸、六段乐曲、合法的音效配方、三行署名 |
| `fusion.test.ts` | 5 | 两处场地从响廊一发到第 6 波点灯；六份配方各经正常选签、合花和首发取得；二级材料、重叠配方与留用；提线婶补血；旧版五波存档 |
| `gate.test.ts` | 2 | 十八次打空后同时越线判负，没有清波赏；真实弹道下的失守 |
| `drum.test.ts` | 4 | 有效时机、近门排、读档与原有结算 |
| `slip-pairings.test.ts` | 2 | 收签预览、竹筒已满和已合成 |
| `impact-frame.test.ts` | 2 | 同一帧内同一只兽的伤害合计；火花档位和第 32 响时 10 宽的亮芯 |
| `ledger.test.ts` | 1 | 六次击破加一波清场入账 9 文，只记一次 |
| `mechanisms.test.ts` | 4 | 四类机关来自表格；风车转速、撞后增速与回落，以及叶片后方的虚线预览；簧舌及其 3 回合冷却；响廊内存档 |
| `night-watch.test.ts` | 7 | 十五张阵谱和三头首领；拓门童；百褶岁；合门岁；首领越线；终波签与全胜奖励只入账一次；旧版六波存档 |
| `outcome.test.ts` | 1 | 剩 1 点门火也能守住；逃走的小妖没有击破赏 |
| `permits.test.ts` | 4 | 柜台和街面共用一份迎年封，留出这笔钱时柜台显示的差额；自动试玩开局的购置；攒钱请人、开翻花埠，再从右侧打满三十二响；旧存档只迁移一次 |
| `preview-flight.test.ts` | 3 | 自动试玩何时把一种爆法记为已展示 |
| `projectiles.test.ts` | 11 | 十种基础爆法、等级与次级伤害，穿透途中与回响之前的存档 |
| `salvo.test.ts` | 2 | 每处场地的响廊一发：响柱上 32 次接触，然后一次清掉六只；普通路线的满响、靠门一排优先、先扣护甲 |
| `save.test.ts` | 3 | 分瓣途中存档能续上同一发；已结算或超出波数的存档被拒收；只有未打完的一夜，或待放谢幕一发的成品，才提供「继续守街」 |
| `signature-timing.test.ts` | 3 | 满响的扫光和掀起先于礼花；近撞后庙灯仍亮 1.12 秒；减少动态效果 |
| `soundscape.test.ts` | 3 | 叠音鼓点， 六段乐曲按画面与拍速切换，21 个音效和六句台词都有槽；按碰点分声道，满响时压低伴奏 |

**平衡测试。** `tests/balance.test.ts` 用缀禾、缝灯巷、零手艺把种子 1～12 各打完一整夜，新手策略（`noviceAngle`：在可见金线内尝试最前三个目标和开放的坊口）和熟手策略（`keeperAngle`：能入廊就打响廊，否则以 2° 步长扫角）各跑一遍，两者都每四发带一次按种子决定的 ±6° 手误，选签都用 `keeperSlip`。它检查每一次发签，并在每局结束后核对账本和钱包。等效时长按每发瞄准 2.4 秒、飞行时间、每次选签 3 秒和演出时间累计。

| 目标（`design.zh-CN.md` 验收） | 断言 | 当前版本输出 |
| --- | --- | --- |
| 胜局 | 每种策略 12 局胜 5～9 局 | 新手 6，熟手 6 |
| 时长 | 胜局等效时长中位数 4～8 分钟 | 新手 6.789，熟手 5.9635 |
| 赏钱 | 每局中位数 55～190 文；熟手每个胜局 135～240 文 | 两者中位数均为 190；熟手胜局 203～205 |
| 后段 | 守住一波的局都能到达下一波 | 第 10～12 波：两组 12 局全部到达并守住；越线伤害新手 0、6、3，熟手 0、6、6 |

**发布检查。** `node scripts/verify-art.mjs`（它自己找到模板文件夹）检查槽名不重复，重新生成 `print-bindings.ts`，检查每次 `slot2d`、`asset` 和 `say` 调用都指向种类正确的已声明槽、每个图片槽都有挂载，检查设计文档的美术与声音清单和图片槽及 `music`、`sounds`、`voices` 三张表一致，检查每张表的行数等于 `plan.json` 的 `scale.counts`，检查商店页名称与标题一致，并检查每张图都是完整、有尺寸的 PNG 或 JPEG，图标是正方形的 PNG。在当前版本它输出「画作 62 幅，内容 20 表，中英商店页 1.0.0」。Wing 的测试运行器不运行它。

**Wing 的检查。** 以下为 Wing 于 2026-12-07 的实测；发布前修正后，于 2026-12-08 用 Wing 的试玩（`server/playtest.mjs`）、规则测试和引擎类型检查重测，商业化就绪一项仍为 12-07 的结果：

| 检查 | 结果 |
| --- | --- |
| 击鼓和配签前的规则测试 | 24 个文件，87 个通过 |
| 包含击鼓和配签的规则测试 | 26 个文件，94 个通过 |
| 商业化就绪 | 16 项全部满足 |
| 系统运转 | 23 秒自动试玩中 13 个系统全部出现：掌火瞄射、门线守夜、岁序布阵、守岁结局、坊间机巧、三十二响、十筒爆法、花签选三、双芯合花、岁兽甲阵、赏钱归账、花坊开埠、手艺传家 |
| 自动试玩的反馈 | 每分钟 450 次动画、500 次音效 |
| 画面 | 走查 7 个画面，层级清楚；Esc 可暂停；切换到英文后不残留中文；有存档时标题提供「继续守街」；读屏可达 28 个控件 |
| 手机 | 390×844 视口、CPU 降速 4 倍时 60 帧 |
| 平衡模拟 | 新手策略 12 局 6 胜，胜局时长中位数 6.79 分钟；熟手策略 12 局 6 胜，5.96 分钟 |
| 类型 | 引擎类型检查通过 |

**基础功能。**

| 项目 | 游戏中的实现 |
| --- | --- |
| 双语 | `strings`（98 行）、内容行上的 `zh`/`en`、`release.json`、双语署名职责；语言在 Wing 设置中切换，切换后重建当前画面 |
| 标题 | 题匾下第 1 波的街面，写明场地和十五波的目标；「发射」，有未打完的一夜时为「继续守街」；「花坊」「设置」「制作人员」 |
| 暂停 | `wingPlay` 的 `pauseButton`，以 `ui-pause` 印章装饰（`mountPauseSeal`），Esc 和 Start；经 `wing.pause.items` 加入「保存进度」「灯下花坊」「保存并回到标题」 |
| 存档 | `wing.progress.configure` 版本 1，内含带迁移的版本 3 游戏状态；每次出手、收束、选签、合花和购置后都存档，飞行中也可存；保存失败时提示；自动试玩存入 `preview` |
| 界面 | `theme` 经 `wing.ui.theme` 生效，Wing 的对话框按它重排，每个画面一个主操作，不可用的按钮说明原因 |
| 手机 | 竖屏 450×800，`fit: 'expand'` 铺满长屏并避开刘海，单手拖、点或用金箭都能瞄准，控件高至少 64 单位（主按钮 76），注字至少 18 单位 |
| 读屏 | `@egret/engine/ui/semantics` 语义树：每个画面一行状态，两枚金箭是按钮，花签、竹筒和按钮都有名称 |
| 新手 | 第一发已对准响廊，只配一句「沿金线松手，或按发射敲响牌坊」；玩家学会拖动转向之前一直显示起拖框；末发教学标出下一行；桌面上第一回合显示 Wing 的按键提示 |
| 音乐与音效 | 三段场景配乐与六组备用乐曲配置、21 个各有槽位的合成音效、六句带槽位并可用本地发声的守灯人台词，关键时刻压低伴奏 |
| 减少动态效果 | `game.reducedMotion`：没有掀起、礼花、火星、纸屑、震屏、顿帧、闪屏和慢镜；满响、合花和点灯仍清晰可读 |
| 制作人员 | `credits` 表按职责用两种语言写明 AI；创作者可替换 `name` |
| 商店页 | `release.json`：版本 1.0.0、名称、简介、正文、每种语言六个关键词 |
| 统计 | 见下表 |

| 事件 | 时机 | 位置 |
| --- | --- | --- |
| `run_start`、`level_start` | 一局的第一发 | `scenes/level.ts` 的 `fire` |
| `level_start` | 收签或合花后进入新一波 | `telemetry.ts` 的 `afterReward` |
| `level_win` | 清完一波 | `scenes/level.ts` 的 `settled` |
| `level_lose`、`run_lose` | 门火耗尽 | `scenes/level.ts` 的 `settled` |
| `run_win` | 收下最后一签或了结最后的合花，守住这一夜 | `afterReward` |
| `upgrade` | 收下一张签（`kind` 为 `new`、`level` 或 `passive`），或合出一对（`kind` 为 `fusion`） | `scenes/screens.ts` |
| `purchase` | 买下守灯人、场地或一级手艺 | `scenes/workshop.ts` |
| `tutorial_step`、`tutorial_complete` | 玩家拖动转向，以及末发后看到敌阵推进 | `scenes/first-watch-guide.ts` |

每条事件都带 `telemetry.ts` 中 `moment()` 的字段：`run`、`level`（波次）、`turn`、`kills`、`seconds`、`score`（本局赏钱）和 `shots`。`wing.emitEvent` 发出 `hit`、`miss`、`milestone`（第一发、清波、合花）和 `fail`。

## 用到的引擎功能

| API | 用途 | 位置 |
| --- | --- | --- |
| `createPhysicsWorld`（`@egret/engine/physics2d`） | 街面的物理世界：无重力，固定步 1/120 秒，每次推进一步 | `src/scenes/physics.ts:1`、`:28` |
| `world.addBody` | 墙、顶、灯笼、木桩、响柱和斜檐是 `restitution` 为 1、无摩擦的静态刚体；响廊入口和小妖是传感器；每枚爆竹是一个动态圆 | `src/scenes/physics.ts:40–45`、`:98`、`:105` |
| `world.addJoint`（`distance`，`length: 0`） | 把风车的动态叶片钉在轴心；每步由规则设定叶片角度 | `src/scenes/physics.ts:68–71`、`:113–114` |
| `world.onContact`、`world.step`、`world.removeBody`、`world.dispose` | 接触排队后交给规则，每次分离后再碰才算一响；用累加器按固定步推进；爆竹和小妖消失时移除刚体；清理 | `src/scenes/physics.ts:72–81`、`:141–204`；`:128`、`:238–241`；`:86`；`:242` |
| 预计弹道 | `trajectoryInfo` 用与刚体相同的发射点、半径、轮廓和反射法则画出金线，长度以 `aimLength` 为限，叶片之后画成虚线 | `src/rules.ts:304–349`；`src/mechanisms.ts:58`、`:83`；`src/scenes/fight-view.ts:241–287` |
| 飞行拖尾 | 每个固定步记录位置，保留 `trailLife`（0.14 秒），画成两层，并带各爆法的纹样 | `src/scenes/fight-view.ts:289–306`、`:307–346` |
| `createParticleEmitter`（`@egret/engine/particles`） | 八个加色火星发射器（4 到 14 粒，共 66 粒）和一个纸屑发射器（36 片），用 `burstAtMany` 在真实碰点发射，减少动态效果时清空 | `src/scenes/fight-effects.ts:3`、`:139–142`、`:145–152`、`:168`、`:182`、`:247–249` |
| `fit: 'expand'`、`arrange`、`game.screen`、`game.safe` | 街面铺满整个屏幕，读数和按钮贴着安全区的边 | `src/main.ts:22`；`src/scenes/screen-fit.ts` |
| `createSkinUi`、`ui.scroll`、`ui.list`、`ui.popups` | 花坊的货单和买到手时的牌；会换行的字 | `src/scenes/paper-ui.ts:23`；`src/scenes/shop-counter.ts:102`、`:130` |
| `textRuns`、`stroke`、`strokeColor`、`retainLastText` | 一句话里只亮数字，浅色字带深边，读数换字时不空一下 | `src/scenes/paper-ui.ts:80`；`src/scenes/street.ts:29` |
| `renderEffect`（`blurRadius`、`outline`） | 弹窗和结算页背后的街失焦；瞄准的那只描金边 | `src/scenes/shell.ts:69`；`src/scenes/street.ts:134`；`src/scenes/fight-view.ts:60` |
| `game.browser.textureFromPixels`、`createSharedMaterial2D`、`NineSliceBitmap` | 灯、火星、牌子四周的光和引线，都是一张柔光圆点染色后加在街上 | `src/scenes/light.ts:20`、`:39`、`:84` |
| `beginLinearGradientFill`、`beginRadialGradientFill` | 夜色和牌面；烟花的笔画用纯色现画 | `src/scenes/street.ts`；`src/scenes/fight-effects.ts:45` |
| `Bitmap` | 静止的远景、花坊、题匾和门 | `src/scenes/still-prints.ts` |
| `game.timeScale` | 末妖慢镜（`slowScale` 0.28，持续真实时间 `slowTime` 0.36 秒）和自动试玩的速度 | `src/scenes/level.ts:170–184`、`:365`、`:375–378` |
| `createUiSemantics`（`@egret/engine/ui/semantics`） | 交给 `wingPlay` 的语义树：每个画面一行状态，两枚金箭作为按钮 | `src/scenes/reading.ts:2`、`:9`、`:19–27`、`:29–33`；`src/main.ts:20` |
| `wingPlay`（`@egret/wing/runtime`） | 舞台、适配、背景、暂停键、语义树、`setup`、`update` | `main.ts` |
| `wing.scenes` | 七个画面，标题带 `front` | `scenes/level.ts`、`scenes/screens.ts`、`main.ts` |
| `wing.table`、`wing.tune` | 表格与滑杆 | `data.ts` |
| `wing.text`、`wing.language` | 双语 | 各画面、`main.ts`、`audio.ts` |
| `wing.progress`、`wing.save` | 带版本的存档；教学标记 | `persistence.ts`、`scenes/level.ts`；`scenes/first-watch-guide.ts` |
| `wing.theme`、`wing.ui.theme`、`wing.ui.button`、`wing.ui.toast`、`game.show` | 设计令牌、按角色区分的按钮、存档失败的提示、重排 Wing 的对话框 | `main.ts`、`scenes/shell.ts`、各画面 |
| `wing.pause`、`wing.settings`、`wing.credits` | 暂停菜单、设置与台词音量、制作人员 | 各画面、`audio.ts` |
| `wing.slot2d`、`wing.slots`、`wing.asset`、`wing.say`、`wing.act`、`wing.tag` | 可替换的图片与台词、纸偶的动作、带名称的部件 | `scenes/prints.ts`、`scenes/print-bindings.ts`、`scenes/fight-view.ts`、各画面 |
| `wing.juice.squash`、`wing.emitEvent`、`wing.state`、`wing.autoplay` | 机关受撞的形变、事件、逐帧状态、自动试玩 | `scenes/level.ts`、`scenes/fight-view.ts`、`scenes/workshop.ts`、`main.ts`、`autoplay.ts` |
| `wing.commercial.track` | 统计 | `scenes/level.ts`、`scenes/screens.ts`、`scenes/workshop.ts`、`scenes/first-watch-guide.ts`、`telemetry.ts` |
| `game.keys`、`game.pointer`、`game.onTap`、`game.hints` | 输入；第一回合的按键提示 | `scenes/level.ts`、`scenes/screens.ts`、`scenes/workshop.ts`、`scenes/draft.ts`、`scenes/tube-rack.ts` |
| `game.tween`、`after`、`burst`、`shake`、`hitStop`、`flash` | 动效与反馈 | 各画面 |
| `game.sfx`、`game.music` | 带音高和声像的合成音效；生成的乐曲及其强度 | `audio.ts` |
| `game.browser.loadTexture`、`game.image`、`game.scope.use` | 预热和解码图片、粒子纹理、清理 | `scenes/prints.ts`、`scenes/still-prints.ts`、`scenes/fight-effects.ts` |
| `game.reducedMotion` | 减少动态效果 | 各画面 |
| `game.sprite`、`text`、Graphics | 绘制 | 各画面 |

## 制作过程

《一响千门》在 Egret Wing 工作室中由 AI 智能体制作，即在本机运行的 OpenAI Codex CLI（见 `wing.project.json` 的 `synthesizedBy`），使用模型 gpt-6.2-astra：规划时推理强度为 xhigh，构建时为 high、共 10 轮，修改时为 medium、共 3 轮。它依据一份第一方需求说明（保存在 `wing.project.json` 的 `brief` 字段），基于 Egret Engine 7.0.6，用时 227 分钟。智能体编写了设计文档（`design.zh-CN.md`）和八个里程碑的计划（`plan.json`，在 `wing.project.json` 中均已标记完成）。每个里程碑之后，Wing 对照引擎的类型声明检查代码、运行规则测试，并在浏览器中试玩（截图在 `.wing/shots/`）；随后由同一个智能体进行了一轮独立复核。之后，同一个智能体又在 Wing 工作室中做了三轮打磨，三轮的需求均由 Claude Code（Anthropic）撰写：按模板标准整理（内容数据化、商店页、统计事件、署名）、界面层级（设计令牌、每个画面一个主操作、手机尺寸），以及根据对代码、数据、测试和文档的独立复核所做的最终一致性检查。代码、设计、测试、商店页和图片均由智能体完成，图片由它绘制，音乐和音效由它合成。Claude Code 把风格板压缩成 JPEG（`assets/style.jpg`），之后把五张不透明的场景图存成 JPEG，并撰写了本导读和设计文档的英文版（`design.md`）。发布前，Claude Code 又根据一次发布复审做了一轮纠错：已分胜负的一夜不再在标题上提供继续；花坊算购置差额时把首局要留的钱算在内，并说明原因；英文里数目为一时用单数；门火、爆竹和花签在每种语言里各只用一个名字；竹筒栏放得下英文名；游戏文字统一用一种字体；23 张存得远大于显示尺寸的图片缩到最大显示尺寸的两倍左右。代码、美术和文字与 Egret Wing 的其余部分一样，采用 Apache-2.0 许可。
