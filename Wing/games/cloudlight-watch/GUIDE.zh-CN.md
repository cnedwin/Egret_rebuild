# 云灯守望 · Egret Wing 模板

点标题岛上的亮圈或上方的塔基旗标，选箭塔并确认，首波随即开始。负山鲸在码头的巡游只作展示。拖动可以环看浮岛。

云灯守望（Cloudlight Watch）是一款横屏 3D 塔防，战场是云海之上的浮空岛。玩家可以自由转动整座岛，在石路旁的铜环塔基上建塔，守住岛心的晶核，挡住从几个入口沿路进攻的敌人。每座岛的最后都是负山鲸：它登岛时镜头绕岛掠过一周，它倒下时战斗放慢，岸边的灯一起亮起。按文件统计：3 座岛（折帆岬、断潮环、长夜灯冠），9 个入口，27 块塔基，53 波（15、18、20 波），5 种塔，每种 3 级，Ⅲ级时在 2 顶塔冠中选一顶（15 行等级、10 顶塔冠），8 类敌人（含负山鲸），12 项研究分三条线、每线四项，每座岛按晶核剩余生命评一到三星，12 张内容表，5 个调节滑块，以及 `plan.json` 的 15 个系统。37 个模型槽位默认使用代码模型。舞台为 960×540 横屏，支持触屏、鼠标、键盘和手柄。

## 看懂云海航路

拖动浮岛，白鹭引擎 7 小旗上的罗盘会随视角转动。点一块塔基，在付款前换两种塔试试。亮起的路段表示这座塔对本波敌人的有效射程。炮塔打不到飞行敌人。支援塔则标出能增强的友塔和能让隐身敌人显形的路段。

路亮了，意味着塔有机会瞄准。炮弹能溅到谁、闪电能否跳到另一路、敌人能否被击败，还要看实际交战。折帆岬的第五波适合比较炮塔和箭塔，确认建造前不扣晶砂。

## 高光时刻

`wing.project.json` 里的需求要求五件事，而且自动试玩里也要看得到：可以自由旋转的立体浮空岛战场；雷塔的连锁闪电在敌群之间跳跃；炮弹带拖尾在空中划出弧线；最后一波首领登场时镜头自动掠过全岛；首领倒下时进入慢动作，岛上的灯一起亮起。

- **战场。** 岛、晶核、塔基、门和岸灯都是建模工具搭的模型，下面是一片云海。镜头绕岛上的一个点旋转，朝向不限，俯角 30° 到 65°，距离 22 到 42。
- **闪电。** 雷塔从第一个目标起，一跳一跳地锁定跳距内最近的可见敌人连成一条链，再沿链每隔 0.07 秒放一次电。每一跳是一道折线状的紫色电弧，伤害保留上一跳的四分之三。
- **炮弹。** 炮塔把炮弹打向目标将要到达的位置，炮弹沿抛物线升起再落下，拖着一小段尾迹，地上一圈标记显示它将炸开的范围。
- **负山鲸。** 最后一波的护卫清空后，负山鲸登岛。战斗暂停，镜头绕岛飞到它的入口再飞回来。它死时游戏放慢到约五分之一的速度，镜头从侧面看着它顺来路翻滚后退，再拉远到全岛，岸灯一起亮起。

| 环节 | 在哪里、何时发生 |
| --- | --- |
| 战场 | `src/world.ts` 的 `makeWorld` 搭出岛（槽位 `island-` 加关卡的 `landscape`，模型是 `src/models.ts` 的 `island`）、晶核、塔基、门、岸灯（槽位 `beacon`）和道路；`src/sky.ts` 在下面铺上 `cloud-sea` 图片。`src/camera.ts` 的 `cameraFrame` 绕关卡 `lens` 的中心旋转；拖动、双指、滚轮和按键经 `src/interface.ts` 的 `controls` 传给它 |
| 闪电的规则 | `src/weapons.ts` 的 `lockChain` 从第一个目标起，把 `jumpRange` 内还没入链的最近可见敌人加进来，直到 `links` 个目标。`discharge` 依次击中它们，间隔 `hopDelay`，伤害为 `damage` × `retention` 的跳数次方，无视护甲。第一跳之后的伤害计入 `secondaryShockDamage` |
| 闪电的画法 | `src/weaponView.ts` 把每一跳画成五道折（每处偏移不超过 0.30 与 0.13 × 跳长中较小的一个），内芯是一条白线，外面一圈紫光向两侧淡出（`src/softLight.ts` 的 `ribbon`），起点和落点各闪一下，落点有一团火花。`src/combatFrames.ts` 的 `combatFrames` 让相邻两跳至少间隔 0.085 秒显示，快进时每次接触也按顺序看得到。`link` 音效每跳升高 0.18 的音高；从一条路跳到另一条路的电链发出 `milestone` |
| 炮弹的规则 | `fireTowers` 让炮塔瞄准目标在 `flight`（0.72 秒）之后的位置，已计入减速，从不瞄准空中敌人。落地时（`impact`），`splash` 范围内所有可见的地面敌人受到伤害 |
| 炮弹的画法 | `shellPosition(shell, age, height)`：炮口处高 2.12，终点高 0.18，中途再加 4 × height × u × (1 − u)。滑块 `shellArc`（2.8）设定这个高度，只影响画面。一颗弹丸，七段尾迹显示最近 `shellTrail`（0.22 秒）的轨迹，落点外圈十二个标记随炮弹下落逐渐变亮 |
| 负山鲸登场 | 每座岛最后一波的末尾是一组标了 `afterEscorts` 的 `boss`，其余各组全部出完、它们的敌人都不在场后才出发。`bossArrival`，`bossPhase` 为 1：战斗暂停，音乐转为 `tense`，播放 `boss` 音效，`arrivalCamera` 让视点沿一圈环绕全岛的轨道，从玩家的视角飞到负山鲸的入口再飞回，用时 `bossSweep`（2.4 秒显示时间）。按「回战场」、回车、空格、A、B 或拖动可以跳过 |
| 岩甲翻开 | 生命降到 `openFraction`（一半）及以下：`bossPhase` 为 3，`bossRupture`；护甲从 0.25 降到 `openedArmor`（0.05），速度从 0.68 升到 `openedSpeed`（0.95）。`rupture` 音效压过其他声音 |
| 鲸落 | 生命归零：`bossPhase` 为 4，`bossDown`，`litLamps` 设为本岛的灯数。在 `fallSeconds`（1.1 秒显示时间）里游戏以 `bossSlow`（0.22）的速度运行，音乐停止。`whaleBearing` 选一个不被塔挡住的侧面视角，`whaleCamera` 跟着 `whaleFallPosition` 让它沿来路后退 4.8 个单位，随后 `finaleCamera` 在 0.40 秒内过渡到全景 |
| 岸灯 | 鲸落开始后 `lightDelay`（1.46 秒），所有岸灯随 `lights` 和弦同时亮起。再经过 `coastHold`，这一波结算（`settleWave`，在第 1.9 秒）；最后一座岛之后进入 `finale` 画面 |
| 如果负山鲸冲过去 | 它到达晶核：`bossPhase` 为 5，`bossBreach`，晶核失去全部生命 |
| 上报 | 每帧经 `wing.state` 上报 `shellsInFlight`、`secondaryShockDamage`、`bossPhase`、`litLamps` 和 `orbitYaw` |

**减少动态。** 打开 Wing 的「减少晃动和闪光」设置（`wing.settings.values.calm`）或系统偏好（`game.reducedMotion`）时，`src/motion.ts` 的 `battleMotion` 把每一跳画成一段直线，去掉炮弹尾迹，鲸落按正常速度播放，岸灯立即亮起；登场和鲸落改用一个固定的全景（yaw 24、俯角 46、距离 34），自动试玩的侧面跟拍也关闭。规则里的奖励和时间完全相同（`tests/reduced-motion.test.ts`）。

**自动试玩。** Wing 让游戏自己玩时（`wing.autoplay`），`src/autoplay.ts` 从标题出航，用玩家同样的操作打第一座岛。`chooseOrder` 先读关卡的 `battery`（0.2 秒在 3 号塔基建炮塔，0.65 秒在 7 号塔基建雷塔），再读 `mixedDefence`，负山鲸那一波另加 `finalDefence`，并按种子用 `formations` 调换塔基。`demoCamera` 在前 9 秒绕岛转动。第一发炮弹和第一条两个目标以上的电链放慢播放（×0.43 和 ×0.19），由 `volleyCamera` 从侧面取景；第一次冰冻、分裂、治疗、破盾、显形、塔冠和跨路电链都会让游戏短暂放慢；普通行军快进（`voyageRate`）。第二、三座岛由 `advanceFleet` 高速打完，登场和鲸落按 12 倍速播放（`tourCutRate`），最后是终章和战报。第一座岛之后，`workshopTour` 打开工坊，用普通的「点亮研究」键买下所有买得起的研究。

## 试玩与克隆

初次守岛，点「守住折帆岬」两端任一枚罗盘。此时水晶有 20 点生命，塔基都空着。先拖动岛屿，让两条路同时入镜，再选第一座塔的位置。

| 操作 | 触屏或鼠标 | 键盘 | 手柄 |
| --- | --- | --- | --- |
| 环岛旋转 | 拖动 | Q、E | |
| 缩放 | 双指，或鼠标滚轮 | + 和 − | |
| 镜头回正 | 「镜头回正」 | | |
| 选塔基 | 点路边的铜环塔基，或「切换塔基」 | ← → | LB、RB、十字键 ← → |
| 选卡 | 点塔卡（显示射程） | ↑ ↓ | 十字键 ↑ ↓ |
| 建造、升阶、塔冠 | 卡上的键：「建造……」「升至……级」、塔冠卡 | 回车 | A |
| 取消选择 | 点空地 | | B |
| 派出下一波 | 「迎敌」 | 空格 | |
| 游戏速度 | 「1/2/3 倍速」 | | |
| 跳过负山鲸登场 | 「回战场」，或拖动 | 回车、空格 | A、B |
| 暂停 | 右上角的按钮 | Esc | Start |

标题画面就是当前选中的那座岛，实时显示、可以转动，旁边一块面板写着岛名和波数。主按钮是「守住……」（有进行中的战斗时为「继续守岛」），旁边是「战役航图」「灯芯工坊」，有进行中的战斗时还有需要确认的「重新守岛」。点标题岛上的塔基会出航并选中那块塔基；回车、空格或 A 出航。Wing 自己的「设置」和「制作人员」在标题的前排（`src/scenes/screens.ts` 的 `front`）。

第一座岛的第一场战斗会让第一波等着，直到玩家建了塔或点「迎敌」，这样五张塔卡可以慢慢比较。

在 Egret Wing 的项目中心，模板卡片提供「试玩母版」「导读」（本文）和「克隆为我的项目」。克隆会生成你自己的项目，模板本身不变。`wing.project.json` 写有 `"exampleOf": "action3d"` 时，新游戏从 `action3d` 骨架开始，Wing 会把本模板的 `src/`、`tests/`、`design.md`、`plan.json`、`tables.json`、`release.json` 和本导读作为范例交给 Agent。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：960×540 的 `wingPlay3d`，带暂停按钮；载入项目数据、云海、音效、主题和各画面；每帧发送 `wing.state`，岛内与战役的结果合并上报 |
| `src/settings.ts` | `Tuning`、`tableRows`、`projectDefaults`：导出包内嵌的启动数据、Wing 的 `boot.json`，或随包的 `tables.json` 和 `tuning.json` |
| `src/stage.ts` | `W`、`H` |
| `src/content.ts` | 各表的类型；`compile`（一座岛：带长度的路线、塔基、按序的波次、按 id 的敌人、每种塔的等级和塔冠、规则集和研究线）、`effectiveRank`、`topRank`、`location` |
| `src/data.ts` | `loadData`（经 `wing.table` 读表、读滑块、经 `wing.progress` 存档）、`beginIsland`、`restartIsland`、`selectIsland`、`departureConflict`、`buyResearch`、`save`、`resume`、`battleMetrics` |
| `src/state.ts` | `Run`（一场战斗）、`newRun`、`snapshot`、`restore`、`report`（每帧发送的数值）、`SAVE_VERSION` |
| `src/campaign.ts` | `Campaign`（每岛最佳星数、灯芯、已学研究）、`islandOpen`、`researchEligibility`、`purchaseResearch`、`startSortie`、`settleSortie`、`campaignStats`、`recoverCampaign`、`resultScene` |
| `src/research.ts` | `makeResearchSnapshot`、`startingSand`、`waveReward`、`rankPrice`、`crownPrice`、`researchPreview` |
| `src/rules.ts` | `build`、`upgrade`、`selectCrown`、`callWave`、`step`（一个规则步：出兵、行军、光环、治疗、武器、分裂、一波结束）、`advance`（固定步长推进） |
| `src/weapons.ts` | `fireTowers`、`advanceWeapons`、伤害、`lockChain`、`shellPosition`、`visible` |
| `src/fields.ts`、`src/healing.ts` | `refreshFields`（支援塔加速、显形、隐身）、`travelTime`（减速）；`advanceHealing` |
| `src/boss.ts`、`src/settleWave.ts` | 负山鲸的各阶段（`advanceBossCinematic`、`skipBossArrival`、`resolveBossHit`、`marchSpeed`、`whaleFallPosition`、`whalefallStep`、`cinematicClock`）；`settleWave` |
| `src/camera.ts` | `orbit`、`zoom`、`cameraFrame`、`arrivalCamera`、`volleyCamera`、`whaleBearing`、`whaleCamera`、`finaleCamera`、`screenPoint`、`pickPlot`、`openingPlot` |
| `src/motion.ts` | `battleMotion`：完整或平静的表现 |
| `src/world.ts` | `makeWorld`：一座岛的 3D 场景和每帧的 `draw`，摆放塔、塔冠、等级铜箍、敌人、弩箭和负山鲸，并选择镜头 |
| `src/models.ts`、`src/crownModels.ts`、`src/whaleModels.ts`、`src/specialists.ts`、`src/carving.ts`、`src/islandTerrain.ts` | 用建模工具搭的模型：岛与景物、塔、塔冠、生物、负山鲸；`carved`、`forwardModel` 及其辅助函数；海岸线 |
| `src/kit/model3d.ts` | Wing 的建模工具 |
| `src/weaponView.ts`、`src/combatFrames.ts`、`src/modelEffects.ts`、`src/specialistView.ts`、`src/whaleView.ts`、`src/sky.ts` | 绘制：弹道、闪电、冰霜、加速连线、影子和射程标记、特殊敌人的预兆、负山鲸和它的岸灯、云海 |
| `src/audio.ts` | 30 个合成音效（`cues`）、五种音乐情绪（`music`）、`combatMix` |
| `src/interface.ts`、`src/uiTheme.ts` | `controls`（手势、滚轮、按键）、`panel`、`label`、`action`、`art`、`arenaArt`、`bundled`；`interfaceTheme` |
| `src/buildPalette.ts`、`src/crownPalette.ts`、`src/bossHud.ts`、`src/gateLabels.ts`、`src/gateSignals.ts` | 塔卡、塔冠卡、负山鲸血条和「回战场」、入口门牌及其预警 |
| `src/departure.ts`、`src/workshopTour.ts`、`src/autoplay.ts` | 画面之间的出航；自动试玩 |
| `src/scenes/screens.ts` | 注册 `title`，再注册航图、工坊和结局画面 |
| `src/scenes/arena.ts` | 战斗画面 |
| `src/scenes/chart.ts`、`src/scenes/workshop.ts`、`src/scenes/ending.ts` | 战役航图；研究；`landfall`、`end`（战报）和 `finale` |

`game.mjs` 只导入 `src/main.ts`。下文的模块路径都从 `src/` 算起。

**画面。** 共七个：`title`、`arena`、`chart`、`workshop`、`landfall`、`end` 和 `finale`。打赢进入 `landfall`（继续出航，或回航图），打输进入 `end`，最后一座岛之后进入 `finale`（「三岛同辉」）。航图每页三座岛，超过三座时有「翻页」。别处还有进行中的战斗时出航去另一座岛，会先询问（`departureConflict`，「放弃并出征」）。

**状态。** `Run` 是一场战斗：岛、波次、阶段和出兵游标，生命、晶砂及其账目，塔，敌人及其减速和技能时钟，弩箭、炮弹、电链，镜头，选中的塔基，速度，以及负山鲸的阶段。`Campaign` 记录每座岛的最佳星数、灯芯、已学研究和选中的岛。`wing.progress` 以版本 9 把两者存到 `auto` 槽位，并带有从每个旧版本迁移的规则（版本 9 会把模型改朝 +z 之前存下的朝向转过来）：每次购买、第一次迎敌、负山鲸的每个事件、每波清空、战斗结束、离开、暂停菜单的「保存并回港」以及每次购买研究之后都会存档。存档失败时播放 `deny` 音效并显示「保存失败，可重试」，游戏继续。续玩的战斗完全接上，炮弹、电链和隐身都不例外。

**规则与画面。** 所有输入、自动试玩和测试都经过 `build`、`upgrade`、`selectCrown`、`callWave` 和 `advance`，后者按规则集的 `step`（1/30 秒）固定步长运行 `step`，速度为 1、2 或 3 倍。规则模块不导入任何引擎的值，测试可以直接加载。`world.ts` 和各绘制模块只读取 `Run` 和 `step` 返回的事件（`Fact`）。

**界面。** `uiTheme.ts` 的 `interfaceTheme` 保存交给 `wing.ui.theme` 的样式值。

| 样式值 | 取值 |
| --- | --- |
| `primary` / `onPrimary` | `0xf1bc68` / `0x19272d` |
| `secondary` / `onSecondary` | `0x284651` / `0xf7edd7` |
| `danger` / `onDanger` | `0x974737` / `0xfff2e2` |
| `surface` / `onSurface` / `muted` | `0x112530` / `0xf7edd7` / `0xb5cbcb` |
| `font` | 展示 44，标题 30，正文 24，说明 21 |
| `radius`、`height` | 10；主按钮 88，次按钮 76，文字按钮 76 |

每个画面只有一个主操作：标题上是「守住……」，战斗中是「迎敌」（之后是「切换塔基」），工坊里是「点亮研究」，战后是「下一座岛」或「再守一次」。买不了的卡会说明原因（「还差……晶砂」「已满阶」「塔冠已锁定」）。

## 系统

测试文件都在 `tests/`。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 波次与行军（`waveNumber`） | `step`、`settleWave`；`scenes/arena.ts` 的来敌预告 | `waves`、`routes` | `march.test.ts`、`archipelago-waves.test.ts` |
| 路肩建造（`occupiedPlots`） | `build`；`buildPalette.ts` | `plots`、`towerLevels` | `construction.test.ts` |
| 晶砂补给（`earnedSand`） | `weapons.ts` 里的赏金、`settleWave`、`waveReward` | `enemies.bounty`、`waves.reward`、`levels.sand` | `income.test.ts` |
| 晶核守卫（`crystalHp`） | `step` 里的漏敌 | `levels.hp`、`enemies.leak` | `crystal.test.ts` |
| 环岛指挥（`orbitYaw`） | `orbit`、`zoom`、`controls`、`pickPlot` | `levels` 的视角和 `lens`、`rulesets` 的限制、`orbitSensitivity` | `orbit.test.ts`、`combat-camera.test.ts` |
| 抛射炮击（`shellsInFlight`） | `fireTowers`、`advanceWeapons`、`shellPosition` | `flight`、`splash` | `artillery.test.ts`、`battery.test.ts` |
| 跳弧雷链（`secondaryShockDamage`） | `lockChain`、`discharge` | `links`、`jumpRange`、`retention`、`hopDelay` | `lightning.test.ts` |
| 冰霜控速（`strongestSlow`） | `fireTowers` 里的冰霜、`travelTime` | `slow`、`duration`、`slowResistance` | `frost.test.ts` |
| 支援灯域（`boostedTowerCount`） | `refreshFields` | `boost`、`reveal`、`range` | `support.test.ts` |
| 防塔升阶（`highestTowerLevel`） | `upgrade`、`rankPrice` | `towerLevels` | `upgrade.test.ts` |
| 三级双冠（`crownedTowerCount`） | `selectCrown`、`effectiveRank`；`crownPalette.ts` | `branches` | `crowns.test.ts` |
| 异种协同（`splitChildren`） | `step` 里的分裂、`advanceHealing`、`refreshFields` 里的隐身、伤害里的护盾 | `enemies` 的各类专属列 | `species.test.ts`、`mixed-enemies.test.ts`、`fourteen-waves.test.ts` |
| 负山鲸决战（`bossPhase`） | `boss.ts`、`settleWave`；`whaleView.ts`、各镜头 | `boss` 行、`levels.bossHp`、`lamps`、`fallSeconds`、`coastHold`、`lightDelay`；`bossSweep`、`bossSlow` | `boss.test.ts`、`cape-balance.test.ts`、`reduced-motion.test.ts` |
| 战役航图与评星（`campaignStars`） | `islandOpen`、`settleSortie`、`campaignStats`；`chart` 画面 | `starHp`、`firstWinWicks`、`wicksPerNewStar` | `campaign.test.ts`、`campaign-voyage.test.ts`、`save.test.ts` |
| 灯芯研究（`learnedNodes`） | `purchaseResearch`、`research.ts`、`effectiveRank`；`workshop` 画面 | `research` | `research-effects.test.ts`、`research-profile.test.ts` |

每个检查键每帧经 `wing.state` 发送（`report` 和 `campaignReport`，另加 `scene` 和 `outcome`）；Wing 的试玩会检查它是否按 `plan.json` 的预期变化。一座岛打赢而战役还没完成时，`outcome` 仍是 `playing`，岛自己的结果作为 `islandOutcome` 发送。

## 内容即数据

`tables.json` 有 12 张表，每张表由 `label` 和 `rows` 组成。

| 表 | 行数 | 一行是 | 列 |
| --- | ---: | --- | --- |
| `levels` | 3 | 一座岛 | `id`、`zh`、`en`、`sand`、`hp`、`strength`、`bossHp`、`yaw`、`pitch`、`distance`、`lens`、`light`、`landscape`、`terrain`（断潮环和长夜灯冠）、`lamps`、`ruleset`；供自动试玩用的 `battery`、`mixedDefence`、`formations`、`finalDefence`、`defence`、`openings` |
| `routes` | 9 | 一个入口及其道路 | `id`、`level`、`zh`、`en`、`points`；`gate` |
| `plots` | 27 | 一块塔基 | `id`、`level`、`x`、`z` |
| `waves` | 53 | 一波 | `id`、`level`、`number`、`reward`、`groups`（`enemy`、`route`、`count`、`at`、`interval`；`afterEscorts`） |
| `enemies` | 8 | 一类敌人 | `id`、`zh`、`en`、`hp`、`speed`、`armor`、`bounty`、`leak`、`skin`，以及该类的专属列 |
| `towers` | 5 | 一种塔 | `id`、`zh`、`en`、`attack`、`kit`、`accent`、`traitZh`、`traitEn` |
| `towerLevels` | 15 | 一种塔的一个等级 | `id`、`tower`、`level`、`price`、`damage`、`range`、`reload`，以及该攻击方式的专属列 |
| `branches` | 10 | 一顶塔冠 | `id`、`tower`、`zh`、`en`、`price`、`modifiers`、`descriptionZh`、`descriptionEn` |
| `research` | 12 | 一项研究 | `id`、`zh`、`en`、`descriptionZh`、`descriptionEn`、`line`、`lineZh`、`lineEn`、`rank`、`cost`、`requires`、`effect`、`value` |
| `rulesets` | 1 | 战役规则 | `step`、`prepare`、`warning`、`waveGrowth`、`tapSlop`、`minPitch`、`maxPitch`、`minDistance`、`maxDistance`、`starHp`、`firstWinWicks`、`wicksPerNewStar`、`fallSeconds`、`coastHold`、`lightDelay`、`scoutDelays` |
| `strings` | 83 | 一条界面文字 | `id`、`zh`、`en` |
| `credits` | 3 | 一行制作人员 | `id`、`role`、`name` |

**一座岛的行。**

| 列 | 内容 |
| --- | --- |
| `sand`、`hp`、`strength`、`bossHp` | 起始晶砂（135、145、155）；晶核生命（20）；敌人生命和护盾的倍率（1、1.15、1.3）；本岛负山鲸的生命（820、1150、1520） |
| `yaw`、`pitch`、`distance` | 战斗开始时的镜头，也是「镜头回正」回到的位置 |
| `lens` | `cx`、`cz`（镜头环绕的点）、`fov`、`frontShift` 和 `frontDistance`（标题的视角，为面板让出位置）、`finalDistance`（鲸落后的全景） |
| `light` | 背景、天空和地面颜色，环境光，太阳的颜色、方向和强度，雾 |
| `landscape` | 岛的外观：决定 `island-` 模型槽位和 `map-` 图片，并选择断潮环或长夜灯冠的细节 |
| `terrain` | `coast`（x、z 平面上顺时针的轮廓）、`windows`（穿透岩层的洞）、`center`、`depth`，以及 `turf`、`rim`、`rock` 颜色；没有它的岛使用折帆岬的内置模型 |
| `lamps` | 岸灯的位置 `[x, z]`，负山鲸倒下时亮起 |
| `ruleset` | 一个 `rulesets` 的 id |
| `battery`、`mixedDefence`、`finalDefence`、`formations`、`defence`、`openings` | 自动试玩的指令：定时的开局建塔；要建成的布局，含等级和塔冠；负山鲸那一波的追加指令；按种子调换塔基；四到七波的缩短岛屿所用的布局，以及一份侦察建造顺序，这两项只有测试里的缩短岛屿会用到 |

**波次。** 一组从一个入口派出 `count` 个同类敌人，第一个在这一波开始后 `at` 秒出发，之后每隔 `interval` 秒一个；标了 `afterEscorts` 的组要等其余各组全部出完、它们的敌人都不在场后才出发。敌人的生命是 `hp` × 本岛 `strength` × (1 + `waveGrowth` × 波次序号)，向上取整；负山鲸的生命是本岛的 `bossHp`。两波之间等待 `prepare`（4 秒）；将要出兵的入口提前 `warning`（2 秒）亮起。

**敌人的专属列。** `airborne` 和 `height`（翼鳐：炮塔打不到它）；`split`（裂壳蛛：`count` 个 `type` 子体，各有自己的 `hp`、`scale`、`bounty` 和 `leak`）；`healInterval`、`healAmount`、`healRange`、`healWindup`（缝灯蛾）；`shield`（镜盾龟，按本岛 `strength` 放大）；`visibleTime`、`hiddenTime`（折影狐）；`boss`、`openFraction`、`openedArmor`、`openedSpeed`、`slowResistance`（负山鲸）。负山鲸那一行没有 `hp` 和 `leak`：它的生命取各岛的 `bossHp`，到达晶核时晶核失去全部生命。

**塔、等级和塔冠。** 塔的 `attack` 是 `arrow`、`shell`、`chain`、`frost`、`aura` 之一，决定它的规则和模型；`kit` 把它和它的等级、塔冠行连起来（这些行的 `tower` 列填的是 `kit`），也决定卡面图片 `card-` 加 kit、模型槽位 `tower-` 加 kit 和开火音效。各攻击方式的等级专属列：`shotSpeed`；`flight`、`splash`；`links`、`jumpRange`、`retention`、`hopDelay`；`slow`、`duration`；`boost`、`reveal`。塔冠的 `modifiers` 替换等级的数值（`range`、`splash`、`links`……），或加上 `armorPierce`、`targets`、`area`、`shieldMultiplier`；`damageMultiplier` 是乘数。弩箭和炮弹受护甲影响，闪电和冰霜无视护甲。支援塔（`aura`）把 `range` 内最强的 `boost` 加给其他每座塔的射速，并让隐身的敌人显形 `reveal` 秒。

**研究。** 每项研究有一个 `effect`，取值为 `startSand`、`waveReward`、`rankDiscount`、`crownDiscount`、`arrowRange`、`cannonDamage`、`chainRetention`、`reloadFactor`、`auraRange`、`slowDuration`、`revealDuration`、`towerRange` 之一，还有 `value`、以灯芯计的 `cost` 和可选的 `requires`。一场战斗在开始时取用已学研究的数值，所以购买影响的是下一场。星数来自战斗结束时晶核的生命（`starHp`：1、8、15）；第一次获胜得 `firstWinWicks`（2）灯芯，每颗新星得 `wicksPerNewStar`（1），所以九颗星共 15 灯芯，正好买下全部十二项研究。

各行之间的关系：一座岛的路线、塔基和波次在 `level` 里写着它的 id；一组敌人写一个 `enemies` 行，并用 `gate`（没有时用 `id`）指定入口；塔的等级和塔冠写着它的 `kit`；敌人的 `skin` 决定模型槽位 `enemy-` 加 skin 和头像 `portrait-` 加 skin。Wing 读取 `strings` 和 `credits`，用于 `wing.text` 和它的制作人员面板；制作人员写明了 AI，表的标签请创作者改成自己的名字。

**调节滑块。** `tuning.json` 有 5 个值，只改变画面和手感，不改变任何规则。

| 键 | 默认 | 范围 | 改变 |
| --- | --- | --- | --- |
| `orbitSensitivity` | 0.32 | 0.16–0.64 | 每拖动一个像素转过的角度 |
| `shellArc` | 2.8 | 1.8–4 | 炮弹弧线的高度 |
| `shellTrail` | 0.22 | 0.12–0.36 | 炮弹尾迹显示多少秒的轨迹 |
| `bossSweep` | 2.4 | 1.6–3.2 | 负山鲸登场飞行的秒数 |
| `bossSlow` | 0.22 | 0.15–0.4 | 鲸落时的游戏速度 |

**数据从哪里来。** `projectDefaults` 读取导出包内嵌的启动数据、Wing 的 `boot.json` 或随包的 `tables.json` 和 `tuning.json`；`loadData` 再向 `wing.table` 要每张表，缺表时用这些行，所以在 Wing 里改过的行优先。镜头、弧高、尾迹、掠镜和慢镜的值还会经 `wing.tune` 实时读取。测试经 `tests/project.ts` 读取这两个文件。

**两种语言。** `wing.text(id, params)` 返回 `strings` 行的 `zh` 或 `en`，并填入 `{name}` 这样的占位符。名称、特性、塔冠和研究的说明写在各自的内容行上，按 `wing.language` 选取；切换语言会重新载入当前画面。`release.json` 有两种语言的商店文字。

## 改造指南

**重画罗盘。** 在 `src/harbourArt.ts` 的 `voyageKey` 里给按钮加装饰，保持 `touchChildren` 关闭。拉宽窗口，分两次从标题点文字和罗盘，都应进入同一座岛。沿按钮水平中线，在左端或右端外 4 个单位处点一下，应留在港口。

### 新增一种塔及其等级和塔冠

1. 在 `towers` 加一行：新的 `id`、`zh`、`en`、`traitZh`、`traitEn`，卡面的 `accent` 颜色，一个 `kit` 名，以及五种之一的 `attack`。攻击方式决定它怎样开火（`weapons.ts` 的 `fireTowers`）和从哪个模型起步（`world.ts` 的 `towerModels`）；第六种攻击方式需要在这两处都写代码。
2. 加它的 `towerLevels` 行，`tower` 填新的 `kit`，`level` 为 1、2、3，每行有 `price`（Ⅰ级就是建造价）、`damage`、`range`、`reload` 和该攻击方式的专属列。行数更多就有更多等级：塔冠在最高等级开放（`topRank`），Ⅰ级以上每一级给模型加一圈铜箍。
3. 加它的 `branches` 行，`tower` 填 `kit`：`price`、`modifiers`、名称，以及带占位符（`{armor}`、`{targets}`、`{percent}`……）的说明，塔冠卡会填入数值。塔冠卡每页显示两顶。
4. 给它美术：`card-` 加 kit 的图片，每顶塔冠一张 `badge-` 加塔冠 id 的图片，一个模型（见第 5 步），以及开火音效。`shoot` 事件播放以 `kit` 命名的音效：在 `audio.ts` 的 `cues` 里加一个同名配方，并为它加一个 `sfx-` 槽位。
5. 模型：`world.ts` 在槽位 `tower-` 加 kit 里显示它，槽位没有文件时由攻击方式对应的模型搭建；想要独有的外观，就在 `models.ts` 的 `ballista` 旁边加一个函数（见「用建模工具搭建或修改模型」），给这种塔使用。塔冠的模型是 `crownModels.ts` 的 `crown(g, id)`，显示在槽位 `crown-` 加塔冠 id 里；新塔冠要在那里加一个分支，否则只有底座。
6. 建造卡每页放五种塔，第六种会出现「下一组塔卡」。自动试玩要等某座岛的 `battery` 或 `mixedDefence` 写到它才会建。
7. 调高 `plan.json` 计数里的 `towers`、`towerLevels` 和 `branches`：`tests/template.test.ts` 会拿它们和表比较，`upgrade.test.ts`（15 个等级）和 `crowns.test.ts`（10 顶塔冠）统计随模板发布的行。`template.test.ts` 还会加一种与箭塔共用等级和塔冠的 `harbour` 塔，检查它能建造、升阶并选塔冠。

### 新增一类敌人

1. 在 `enemies` 加一行：`id`、`zh`、`en`、`hp`、`speed`、`armor`（0 到 1）、`bounty`、`leak` 和 `skin`，再加上它共用的能力的列（见「敌人的专属列」）。全新的能力需要规则：分裂在 `step`，治疗在 `healing.ts`，隐身在 `refreshFields`，护盾在 `weapons.ts` 的伤害函数里。
2. 把它放进波次：一组 `{ "enemy": "<id>", "route": "A", "count": 4, "at": 0, "interval": 0.72 }`。
3. 它的模型是槽位 `enemy-` 加 skin。没有文件时由 `models.ts` 的 `creature` 搭建：`flier` 和 `splitter` 有自己的形状，`armor` 是重甲的那种，其他任何 skin 都得到掠风兽的形状，作为单独的一类；skin 为 `healer`、`shield`、`cloak` 的用 `specialist` 搭建，并经 `specialistView.ts` 显示它们的预兆。想要独有的形状，就在 `creature` 里加一个分支。带 `boss` 的行都由 `whaleView.ts` 画成负山鲸，并且不写 `hp` 和 `leak`（`Species` 类型不允许）。
4. 来敌列表里的头像是 `portrait-` 加 skin。把它声明为图片槽位并放上文件。
5. 调高 `plan.json` 里的 `enemies`。像 `species.test.ts` 或 `mixed-enemies.test.ts` 那样写一个测试（死亡、漏过、赏金、能力），守住它的行为。

### 新增一波或一座岛

**一波。** 在 `waves` 加一行：新的 `id`、本岛的 `level`、下一个 `number`（从 1 起连续不断）、`reward` 和 `groups`。负山鲸那一组保持在本岛最后一波的末尾：`tests/archipelago-waves.test.ts` 检查只有负山鲸那组带 `afterEscorts`，并固定了 53 波、每岛 15、18、20 波，以及后两座岛的平衡。改波次时一起改这些数字和 `plan.json` 里的 `waves`。`template.test.ts` 会在负山鲸之后加一波，检查它能出兵并结算。

**一座岛。**

1. 在 `levels` 加一行（见「一座岛的行」）。复制断潮环或长夜灯冠，给它新的 `id` 和新的 `landscape`，画出它的 `terrain` 轮廓。岛按表的顺序开放：每座岛都要在前一座拿到一颗星。
2. 加它的 `routes`：每条 `points` 从入口一直走到 `[0, 0]`，也就是晶核；每条给一个 `gate` 字母，用于波次和门牌，`id` 全表唯一。
3. 在道路旁加它的 `plots`，再加它的 `lamps`，都要落在岛的地面上。
4. 加它的波次，以负山鲸那一组（`afterEscorts`）结尾，并设定 `bossHp`。
5. 美术：航图和战报用的 `map-` 加 landscape 图片，以及 `island-` 加 landscape 模型槽位。
6. 自动试玩：给它 `battery` 和 `mixedDefence`（负山鲸需要更多防守时再加 `finalDefence`），否则它什么都不建；自动试玩的速度规则在 `voyageRate` 里按 id `cape` 找第一座岛。
7. 测试：把它的 id 加进 `tests/islands.test.ts` 的列表，检查道路、灯和塔基都落在岛的地面上、每块塔基在初始视角里都能点到；再加进 `archipelago-waves.test.ts` 的 `campaigns`，做十二种子的平衡测试。调高 `plan.json` 里的 `levels`、`routes`、`plots` 和 `waves`。航图每页三座岛；终章把所有岛排成一行。

### 新增一项研究

1. 在 `research` 加一行：`id`、名称、`line`（`forge`、`watch` 或 `light`，以及对应的 `lineZh`、`lineEn`）、这条线的下一个 `rank`、以灯芯计的 `cost`、`requires`（前一项，或 `null`）、十二种之一的 `effect` 和 `value`。`descriptionZh` 和 `descriptionEn` 有两行：第一行说明作用，第二行是工坊显示前后对比时的指标。
2. 数值：`startSand`、`waveReward`、`arrowRange`、`auraRange`、`slowDuration`、`revealDuration`、`towerRange` 是加上去的；`rankDiscount` 从Ⅱ级及以上的价格里减去，`crownDiscount` 从每顶塔冠的价格里减去；`cannonDamage` 和 `reloadFactor` 是乘数；`chainRetention` 替换雷塔的保留率。两项效果相同的已学研究不会相加，表里靠后的那行生效（`makeResearchSnapshot`）。
3. 新的效果种类需要代码：在 `content.ts` 的 `ResearchEffect` 里加上名字，在 `effectiveRank`（或 `research.ts` 的 `startingSand`、`waveReward`、`rankPrice`、`crownPrice`）里使用它，并在 `researchPreview` 里给出指标。
4. 工坊每条线一列，详情卡旁边排得下三列，一列里的研究按高度均分；第四条线需要新的布局。新的线还需要一张 `research-` 加 line 的图片。
5. 注意经济：全部十二项共 15 灯芯，正好是九颗星的收入。调高 `plan.json` 里的 `research`；`tests/campaign-voyage.test.ts` 和 `research-profile.test.ts` 统计的是十二项研究和十五灯芯。

### 用建模工具搭建或修改模型

每个模型都在代码里用 Wing 的建模工具 `src/kit/model3d.ts` 的 `defineModel` 搭建；文件开头就是它的说明，附有两个示例。`carving.ts` 的 `carved(id, make, options)` 包装了它，并提供本游戏模型用到的辅助函数（`pair`、`box`、`drum`、`gem`、`beam`、`facet`，以及 `jewel` 和 `spar`）。`forwardModel` 用同样的方式搭建，再把模型转半圈，用于按鼻尖朝 −z 排布的轮廓。

1. **找到模型。** 岛、景物、晶核、塔基、门、灯、弩箭、塔和生物在 `models.ts`；塔冠在 `crownModels.ts`；负山鲸的躯体、背山、胸鳍和褶纹在 `whaleModels.ts`；缝灯蛾、镜盾龟和折影狐在 `specialists.ts`。`world.ts` 和 `whaleView.ts` 把每个模型显示在它的槽位里：`w.slot3d('<slot>', { id, label, width, height, depth, fallback: () => model(g) })`。fallback 就是模型；槽位的包围盒是模型文件将被缩放进去的位置。
2. **读懂一个模型。** `mortar` 经 `battery` 把一座塔搭成两类：不动的 `tower-cannon-foot`，以及由 `aimTower` 转向目标的 `tower-cannon-turntable`。部件互相贴着摆放：`.ground()` 立在 y = 0 上，`.on(base)` 放在某个部件顶上，`.beside(cheek, 'right')` 放在侧面，`.sink(.12)` 压进去一点以免露出缝，`m.mirror('x', cheek, pin)` 补上另一侧，`m.group(tube, rim, bore, ember).turn(-39).at(…)` 把炮管作为一个整体瞄准。每个部件都有名字（`.name('炮管')`）。
3. **规则。** Y 轴朝上，模型以中心立在 y = 0 上，正面朝 +z。生物、负山鲸、冰针和炮塔转台的轮廓原本按鼻尖朝 −z 排布，`forwardModel` 把搭好的模型转半圈，让它们朝 +z；`world.ts` 再让它们顺着道路或朝着目标转动。会飞或悬挂的模型加 `{ floats: true }`（翼鳐、弩箭、转台、各座岛）。自己会动的部件单独成一类（转台、负山鲸的背山和胸鳍）。重复多次的小东西做成一类，用 `m.instance(kind, position, scale, yaw)` 摆放：折帆岬的栈桥、草丛、松树和岩脊各自只画一次。模型默认最多 3000 个三角形，除非给出 `budget`。
4. **新的一类。** 例如在 `creature` 里给一种新的敌人 skin 一个独有的形状：

   ```ts
   if (id === 'wisp') return carved('enemy-wisp', p => {
       const body = p.gem([0, .55, 0], [.34, .38, .62], 0x8fb7c9).name('body');
       jewel(p.m, [.2, .16, .22], 0xd9f2ff).beside(body, 'front').sink(.08).name('head');
       p.pair(() => p.facet([.2, .6, -.2], [.9, .75, .1], [.25, .55, .35], 0xb8d4e6).name('fin'));
   }, { floats: true }).add(g);
   ```

   这一类按名字只建一次，同一 skin 的所有敌人共用它的网格。
5. **Wing 的检查。** 每次试玩后，Wing 读取舞台上每个槽位的第一个模型，按建模工具给的名字逐个部件检查，报告问题，并指出是哪个部件、怎样修：`FLOATING`（一个部件离其余部分超过模型尺寸的 3%）、`CRACK`（缝隙比这小但看得见）、`HIDDEN`（一个部件在另一个里面，从哪一面都看不见，或者画了两次）、`NOT_GROUNDED`（没有 `floats` 的模型没有立在 y = 0 上，容差为高度的 2%）、`OVER_BUDGET`，以及不是用建模工具搭的模型才有的 `MANY_MESHES`（超过 8 个网格），后两项只是建议。本来就该悬空的部件，比如火花或光环，用 `.apart()` 标出。在第一座岛上，检查会指出 `island-cape`、`crystal`、`enemy-boss` 和 `whale-ridge` 里几个从哪一面都看不见的小部件，它们多占一点三角形，不影响画面。这里最重的模型是 `enemy-boss`，连同挂在它身上的部件共 3,240 个三角形。
6. **四面图。** Wing 把模型画在一张图里，即试玩图片中的 `6-models.png`（本模板在 `.wing/shots/` 保留最近一次的图片）：最多十二个模型，三角形预算最多的排在最前，然后是有问题的，再后是舞台上数量最多的。排在最前的模型还会单独存一张大图 `views/<slot>-large.png`。每格的标题是槽位和数量（`tower-band ×14`），有问题时后面用红字写出问题数；格子里是模型立在自己 y = 0 的地面上，从四个方向看：正面（左上）、右前上方（右上）、右侧（左下）和左后上方（右下）。看它在游戏距离下的比例、悬空的部件和混在一起的颜色；正面格能看到敌人的脸、鲸吻、箭尖和炮口。正面和背面视图还会另存为 `views/<slot>-front.png` 和 `views/<slot>-back.png`，创作者在美术面板里请 3D 服务生成该槽位的模型时会用到。
7. **检查手感。** 模型要保住高光时刻：等级铜箍和塔冠要坐在塔上（`world.ts` 把塔压低，再把塔冠放在 1.08 或 1.38 的高度），负山鲸的躯体、背山和胸鳍是 `whaleView.ts` 分别驱动的几类模型。跑一遍测试，并在 Wing 里打一次负山鲸那一波。

### 调整镜头

1. **限制与手感。** 在 `rulesets` 里：`minPitch`（30）、`maxPitch`（65）、`minDistance`（22）、`maxDistance`（42）。滑块 `orbitSensitivity`（0.32）让拖动 100 像素转过 32°；竖向拖动每像素俯仰 0.16°（`camera.ts` 的 `orbit`）。Q 和 E 每秒转 160 × 灵敏度度；滚轮和 + − 每次按 1.1 倍缩放；双指缩放时，距离等于开始时的距离除以双指缩放比例的 0.86 次方（`interface.ts` 的 `controls`）。
2. **每座岛。** `yaw`、`pitch` 和 `distance` 设定开局视角，「镜头回正」回到这里（`initialCamera`）。`lens` 设定环绕的点（`cx`、`cz`）、视场角、标题的偏移视角和鲸落后的全景。
3. **高光时刻的镜头。** `world.ts` 每帧选择：登场飞行（`arrivalCamera`）、鲸落（`whaleCamera` 之上的 `finaleCamera`）、负山鲸近景（`whaleCamera`，侧面由 `whaleBearing` 选定一次）、自动试玩的齐射（`volleyCamera`），其余时候是玩家的环岛镜头。平静模式下登场和鲸落使用固定的全景。`bossSweep` 决定飞行的时长。
4. **点选。** 点击投射到 y = 0.34 的塔基表面：离某块塔基中心 0.72 以内的直接命中优先，否则取屏幕上 22 像素以内最近的塔基，相当于 44 像素的触控目标（`pickPlot`）。战斗中，只有来敌列表和指令栏之间的触摸才算数，选中塔基时还要在卡片上方；`tapSlop`（8 像素）区分点击和拖动。
5. **测试。** `orbit.test.ts` 检查每 100 像素 32°、各项限制，以及三座岛的每块塔基在旋转和缩放后都能点中；`combat-camera.test.ts` 检查齐射镜头把炮口、弧顶、落点和每一跳都留在战场范围内，以及全景在结算前停留 0.40 秒；`islands.test.ts` 检查每块塔基的中心在初始视角里都在屏幕上。

### 新增或替换图片、模型文件或音效

1. **图片**是 `wing.game.json` 和 `slots.json` 里的 42 个 `sprite2d` 槽位，文件在 `assets/`。代码用 `w.asset(id)` 取槽位的文件，没有时退回随包的 `assets/<id>.png`（`bundled`）。由数据拼出名字的几类：`card-` 加 kit、`badge-` 加塔冠、`portrait-` 加 skin、`map-` 加 landscape、`research-` 加 line；固定的：`hud-life`、`hud-sand`、`hud-star`、`hud-wick`、`chart-back`、`workshop-back`、`front-plate`、`card-back`、`voyage-dawn`、`result-dawn`、`result-dark`、`cloud-sea` 和 `icon`。用同名文件替换，或在 Wing 的素材面板里替换。`assets/style.jpg` 是绘制这些图片所依据的风格页，没有槽位。
2. **模型。** 在 `src/whaleModels.ts` 编辑负山鲸，在 `src/models.ts` 编辑晶核。两个槽位都可以留空，离线运行时由代码创建模型。导入自有模型时使用 Y 向上、Z 正向朝前，保持 `slots.json` 与 `wing.game.json` 一致。清除替换文件即可恢复代码模型。
3. **音效**是 `audio.ts` 的 `cues` 里的 30 个配方，用 `game.sfx.define` 定义，其中 29 个有 `audio_sfx` 槽位 `sfx-<id>`，槽位的 `sounds` 列表写着它，槽位里的文件会替换合成的声音。每个按键、塔卡和研究节点现在都会播放的 `button` 在当前版本没有槽位。战斗中由 `combatMix` 决定播放什么：每种事件有优先级和最小间隔，同时最多播放三个，音量依次降低；负山鲸的登场、翻甲和鲸落（优先级 19 及以上）单独播放，并在 0.48 秒内压下次要的声音。
4. **音乐** 三个循环改编自佩措尔德《G 大调小步舞曲》[BWV Anh. 114](https://imslp.org/wiki/Minuet_in_G_Major_%28Pezold%2C_Christian%29) 的第一段，底本为 1725 年《安娜·玛格达莱娜笔记本》。码头和落败使用 music-harbor，迎敌和负山鲸出场使用 music-vigil，胜利使用 music-beacon。鲸落时停止配乐。保留五个旧版全局替换槽。 依据公版乐谱在本地合成，未使用外部录音。

### 改一个数值并检查

1. 规则和内容在 `tables.json`；镜头手感、弧高、尾迹、掠镜和慢镜在 `tuning.json`。Wing 读这两个文件，测试也读同样的文件。
2. 运行测试：Wing 在每个里程碑之后用 Node 的测试运行器运行它们；在本地，从 Wing 文件夹用能直接运行 TypeScript 的 Node（这里是 Node 26）执行 `node --test "<template folder>/tests/*.test.ts"`。
3. 看 `balance` 行（十二个种子的胜场、中位分钟数、收入和花费范围、敌人和弹丸的峰值数量）、`voyage` 行和镜头的输出行。很多测试固定了表里的具体数字，比如第一波 18 晶砂的赏金，或闪电的 22、17、12：改了价格、生命或伤害，失败的测试会指出要更新的地方，`design.md` 验收部分的表格也要一起改。

## 质量标准

**规则测试。** `tests/` 有 战役、战斗、镜头与选址预演等测试，以及辅助文件 `project.ts`（表和滑块）和 `fixture.ts`（把第一座岛截成 3、7、14 波，和早期里程碑一样）。

| 方面 | 文件 |
| --- | --- |
| 波次、道路和晶核 | `march.test.ts`、`crystal.test.ts`、`income.test.ts`、`archipelago-waves.test.ts`、`islands.test.ts` |
| 塔 | `construction.test.ts`、`upgrade.test.ts`、`crowns.test.ts`、`artillery.test.ts`、`lightning.test.ts`、`frost.test.ts`、`support.test.ts` |
| 敌人 | `species.test.ts`、`mixed-enemies.test.ts` |
| 负山鲸 | `boss.test.ts`、`reduced-motion.test.ts`、`combat-camera.test.ts` |
| 镜头 | `orbit.test.ts`、`combat-camera.test.ts` |
| 战役、研究和存档 | `campaign.test.ts`、`campaign-voyage.test.ts`、`research-effects.test.ts`、`research-profile.test.ts`、`save.test.ts` |
| 平衡 | `balance.test.ts`、`battery.test.ts`、`seven-waves.test.ts`、`fourteen-waves.test.ts`、`cape-balance.test.ts`、`archipelago-waves.test.ts` |
| 模板与数据 | `template.test.ts` |

**平衡。** 每座岛按自动试玩的指令，用和玩家相同的操作打十二局（种子 1–12），再一座塔都不建打十二局。

| 岛（`design.md` 验收） | 断言 | 当前版本的输出 |
| --- | --- | --- |
| 折帆岬：9–12 胜，3–6 分钟 | 至少 9 胜，中位 180–360 秒，收入为 796 的 75%–100%，不设防 12 局全败（`cape-balance.test.ts`） | 12 胜，中位 4.39 分钟 |
| 断潮环：7–11 胜，4–8 分钟 | 7–11 胜，中位 4–8 分钟，每局胜利都打到第 18 波并点亮 8 盏灯，不设防 12 局全败（`archipelago-waves.test.ts`） | 8 胜，中位 5.54 分钟 |
| 长夜灯冠：6–10 胜，5–9 分钟 | 6–10 胜，中位 5–9 分钟，每局胜利都打到第 20 波并点亮 10 盏灯，不设防 12 局全败 | 8 胜，中位 6.18 分钟 |

早期里程碑的缩短版第一座岛也有检查：`balance.test.ts` 的 3 波（0.67 分钟）、`seven-waves.test.ts` 的 7 波（117 秒）和 `fourteen-waves.test.ts` 的 14 波（3.90 分钟），十二个种子都获胜。每条 `balance` 输出都用 `wins` 给出十二局中的胜局数，用 `winRate` 给出比例（1 即 12 局中 12 胜）。

**Wing 的检查。** 模型用建模工具重建之后，Wing 的模型检查没有发现问题，自动试玩打到了结局，全流程走过了全部七个画面且 Esc 能暂停，英文画面里没有残留中文，手机尺寸的画面在处理器慢 4 倍时保持每秒 60 帧。Wing 的上线准备是 16 项中的 15 项：它仍把舞台上 22 个代码搭建的模型算作未完成的美术。

**基础项。**

| 项目 | 游戏里的做法 |
| --- | --- |
| 两种语言 | `strings`（83 行）、内容行上的 `zh`/`en`、`release.json`；语言在 Wing 的设置里切换，切换后重新载入画面 |
| 标题 | 岛本身，可以转动；「守住……」或「继续守岛」、「战役航图」「灯芯工坊」「重新守岛」；Wing 的「设置」和「制作人员」 |
| 暂停 | `wingPlay3d` 的 `pauseButton`、Esc 和 Start；经 `wing.pause.items` 加入「保存并回港」 |
| 存档 | `wing.progress.configure` 版本 9，带迁移；战斗可精确续玩；存档失败时播放 `deny` 音效并提示 |
| 界面 | 经 `wing.ui.theme` 使用 `interfaceTheme`，每个画面一个主操作，卡片说明缺什么，塔基、塔、入口、卡片、塔冠、晶核和负山鲸都有名字（`wing.tag`） |
| 手机 | 横屏，铺满 16:9 到 20:9 的屏幕，控件贴安全区的边（`src/edges.ts`）；单指环岛，双指缩放，44 像素触控目标 |
| 新玩家 | 第一波等第一座塔；按键提示说明怎样选塔基；标题上有一个标签指出可以点的塔基 |
| 音乐与音效 | 三段配乐，五个兼容替换槽，30 个音效 |
| 平静模式 | `calm` 或 `game.reducedMotion`：直线闪电、没有炮弹尾迹、没有慢镜、岸灯立即亮起、固定全景 |
| 制作人员 | `credits` 表用两种语言写明 AI，并给创作者留出位置 |
| 商店页 | `release.json`：版本 1.0.0，名称、简介、描述，每种语言六个关键词 |
| 数据统计 | 见下表 |

| 时刻 | 何时 | 在哪里 |
| --- | --- | --- |
| `level_start` | 一座岛上开始一场战斗 | `data.ts` |
| `tutorial_step`、`tutorial_complete` | 建成第一座塔；每个存档一次 | `scenes/arena.ts`、`data.ts` |
| `upgrade` | 建造、升阶、塔冠或购买研究（`type`） | `scenes/arena.ts`、`data.ts` |
| `level_win`、`level_lose` | 一场战斗结束；最后一座岛之后，由终章在岸灯亮起后发送胜利 | `scenes/arena.ts`、`scenes/ending.ts` |

## 用到的引擎功能

| API | 用途 | 位置 |
| --- | --- | --- |
| `wingPlay3d`（`@egret/wing/runtime`） | 舞台、背景、暂停按钮、`fit`、`pixelRatio`、`arrange`、`setup`、`update` | `main.ts`、`edges.ts` |
| `wing.scenes` | 七个画面，标题上的 `front` | `scenes/*` |
| `wing.table`、`wing.tune` | 表和滑块，滑块也实时读取 | `data.ts`、`interface.ts`、`world.ts`、`weaponView.ts`、`scenes/arena.ts` |
| `wing.text`、`wing.language` | 两种语言 | 各处 |
| `wing.progress` | 带版本的存档 | `data.ts` |
| `wing.ui.theme`、`wing.ui.toast`、`wing.ui.tokens` | 样式值、按角色区分的按钮、原因提示 | `main.ts`、`interface.ts`、各画面 |
| `wing.pause`、`wing.settings` | 暂停菜单、平静模式 | `scenes/arena.ts`、`world.ts` |
| `wing.slot3d`、`wing.asset`、`wing.act`、`wing.tag` | 可替换的模型和图片、动作片段、有名字的物体 | `world.ts`、`whaleView.ts`、`specialistView.ts`、`buildPalette.ts`、`crownPalette.ts`、各画面 |
| `wing.commercial.track`、`wing.emitEvent`、`wing.state`、`wing.autoplay` | 数据统计、事件、每帧数值、自动试玩 | `data.ts`、`scenes/arena.ts`、`main.ts`、`autoplay.ts` |
| `createGestures`（`@egret/3d`）、`game.pointer`、`game.keys`、`game.hints`、`game.confirm`、`game.button` | 点击、拖动和双指；滚轮；按键；按键提示；确认框 | `interface.ts`、`scenes/arena.ts`、`scenes/screens.ts` |
| `Object3D`、`Mesh3D`、`InstancedMesh3D`、`createGeometry3D`、`createStandardMaterial3D`、`createSurfaceMaterial3D`、`createUnlitMaterial3D`、`Texture3D`、`loadTexture3D`（`@egret/3d`） | 建模工具的网格和石、木、树皮纹理，实例化的景物和特效，柔光，云海 | `kit/model3d.ts`、`softLight.ts`、`modelEffects.ts`、`weaponView.ts`、`whaleView.ts`、`sky.ts` |
| `game.look`、`game.sun`、`game.lamp`、`game.camera` | 光照、阴影、灯、视场角 | `world.ts`、`whaleView.ts` |
| `game.tween`、`burst`、`shake`、`hitStop`、`flash`、`timeScale`、`reducedMotion` | 动效与反馈、慢镜、平静模式 | `world.ts`、`weaponView.ts`、`scenes/arena.ts` |
| `game.sfx`、`createBrowserAudio` | 合成音效与分场配乐 | `audio.ts` |

## 用到的新能力

- **铺满各种屏幕。** `src/main.ts` 写了 `fit: 'expand'` 和 `pixelRatio: 'screen'`，手机和宽屏没有黑边，字按屏幕的实际像素画；坐标仍按 960×540 写，玩法区域不变形。
- **控件贴边。** 新控件放进 `src/edges.ts` 的 `corner(g, 'right', 'bottom')` 这类分组就会贴着安全区的角；整条的底板用 `acrossWindow`，整屏的图用 `coverWindow`。窗口变化时 `arrange: placeEdges` 重新摆一遍。
- **手势换算。** `createGestures` 给的是舞台坐标，`src/interface.ts` 的 `controls` 先用 `g.fromStage(x, y)` 换成设计坐标，再判断点中了哪块塔基。
- **压在画面上的字带描边。** `label(…, { stroke: 4 })` 把描边画进字里，不占滤镜，网页和安装包都一样清楚。小字用 4，标题用 7 到 8；底板上的字不用描边。
- **关键数字突出。** `game.text` 一段字只有一种样子，所以 `src/interface.ts` 的 `figures` 把几段排成一行，`change('伤害 {n}', '18', '27', amber)` 让升级后的数字更大、更亮。放大的倍数是 `figures` 里的 1.34。
- **伤害数字和波次大标题。** 都在 `src/battleWords.ts`：`life` 是数字停留的秒数，`fan` 是一炮打中多个敌人时数字错开的位置，颜色按武器分。大标题的停留时间是 `tell` 的最后一个参数。
- **数字变化时不闪。** 会变的读数加 `retainLastText: true`，新字画好之前一直显示旧字。按钮上的字不要加。这期间 `width` 也还是旧字的宽度，按宽度排版或缩字时要等 `text.ready` 再量一次，`figures` 和 `fit` 就是这样做的。
- **石、木、草皮的纹理。** `m.prism(…).surface('brick')` 或 `{ surface: 'bark' }` 让部件带上纹理，纹理固定在模型自己的坐标里，炮塔转动时木纹跟着转。崖壁用有竖棱的 `bark`，草皮和石面用更柔的 `plaster`，路、塔和敌人在地面上才分得清（`src/models.ts` 的 `weathered`）。粗细、深浅和凹凸在 `src/kit/model3d.ts` 的 `GRAIN` 表里调，镜头更近时把 `scale` 调大。一个模型用两三种就够，每多一种多画一次。
- **会衰减的光。** `src/softLight.ts` 用代码画一张中间亮、边缘为零的小图，岸灯、晶核、雷塔、警灯和爆点的光都是它的实例，全岛一次画完。塔上灯光的大小、颜色和强弱在 `src/world.ts` 的 `towerLights` 里；打开“减少晃动和闪光”后光不再脉动，爆点也不闪。手机刚进游戏时没有后期处理，光直接加在屏幕颜色上会亮好几倍，所以那时只用一部分，手机上觉得太亮或太暗就调 `ON_SCREEN`。
- **高窗口不裁岛。** `src/world.ts` 设了 `g.camera.keepWidthBelow`，平板这类偏方的屏幕会多看到上下的天空，岛的左右保持完整。

## 制作过程

云灯守望由 Egret Wing 工作室里的 AI Agent 制作：本机运行的 OpenAI Codex CLI（`wing.project.json` 的 `synthesizedBy`），依据保存在其中 `brief` 的书面需求，基于 Egret Engine 7.0.6 和 `action3d` 骨架。Agent 写了设计文档（`design.md`）和八个里程碑的计划（`plan.json`，在 `wing.project.json` 中全部标记完成），每个里程碑都对照规则测试完成，并在浏览器试玩中检查（最近的图片在 `.wing/shots/`）。之后模型用 Wing 的建模工具重建，保留原来的形状、颜色和比例；长夜灯冠岛降到了三角形预算以内。[早期 Tripo P1 负山鲸和晶核](https://github.com/cnedwin/Egret_rebuild/blob/4a908e089dff06acbe8dbaec4a7e343ca988d769/contributions/egret-wing.json#L181-L187)已不再随附。同一个 Agent 依据风格页 `assets/style.jpg` 绘制了图片，并写了音效配方。代码、美术和文字与 Egret Wing 的其余部分一样采用 Apache-2.0 许可。
