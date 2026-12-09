# 冰下还声 · Egret Wing 模板

《冰下还声》（Echoes Beneath the Ice）是一款横屏 3D 锁定动作对决游戏。游侠檀涉走过冰封的湖面和湖心古寺，为一口不再鸣响的寺钟找回六声：在六处岸标各与一位守关妖灵锁定对决，用轻重连段、带无敌帧的闪步和格挡迎战；在对方命中前一瞬新按下格挡即为完美弹反，这一切都要花体力。弹反和重斩积累守关者的架势，架势破了即可处决，斩去这一阶段的余血；命中和弹反积攒气力，气满放出绝技「渡音」。每位守关者有两个阶段，共用一条在半血处带刻痕的血槽：第一段耗尽时湖面冰层崩裂，守关者沉入水下，再带着独招升起，此后破冰之间开始起浪。每胜一关，檀涉从三式中学会一式，改变某个连段节点或弹反的效果。按文件清点：6 处岸标与 6 位守关者，每位有六类带预兆的基础招（横扫、突刺、跳劈、蓄力、远程、抓投）各一式和一式多拍独招（共 42 招、12 个阶段），6 种第二阶段水势（5 种形状），6 个连段节点加上「渡音」和「还声」处决（共 8 个玩家招式），18 个剑式（每次三选一），6 段器物还声，18 张内容表，15 个滑杆，18 个用 Wing 建模工具在代码里搭成的模型槽（7 个带骨骼的角色、11 件布景），37 个图片槽，46 个合成音效，5 首配乐，2 句语音，132 条双语界面文字，以及 `plan.json` 中的 14 个系统。舞台为 960×540 横屏，支持键鼠、手柄和触屏（一根摇杆加四个键）。

## 高光时刻

`wing.project.json` 的需求说明写明了三个时刻，并要求自动试玩里都能看到：完美弹反时时间几乎停住，刀光在冰面上划出一道发光的弧线，冰面从脚下裂开；首领进入第二阶段时湖面的冰层整片崩裂、湖水翻涌，首领从水下重新升起；处决时镜头绕到侧面，景深虚化背景，一刀之后满场冰屑在光里慢慢落下。

- **弹反。** 在可挡的一击命中前最后 8 帧内新按格挡，就是完美弹反：不掉血、不耗体，给守关者 32 点架势，让它的招式停住 32 帧，并打开 32 帧的回剑窗口。游戏时间降到 0.06 倍，持续 0.36 秒真实时间。铜星从两刃相交处迸出，一道 2.8 米长的青白弧线从剑客站定的脚下沿冰面画开，三道带亮白冰唇的锯齿裂纹从脚底向外分岔，停留 1.65 秒。
- **裂湖。** 无论哪一击把守关者打到半血，伤害都恰好停在那里。接下来 96 帧（1.6 秒）对决暂停：场上每块冰板沿预制的裂缝崩开、漂散，一张裂纹网闪过湖面，碎冰飞起，守关者周围涌起一圈水墙，它沉没不见，浪头翻过板边；随后它从水中先露出湿漉漉的肩背升起，配乐换成节拍更快的第二阶段曲，冰板之间重新凝起青冰。
- **处决。** 守关者架势已破、剑客在 2.7 米内时，按重斩发动「还声」处决。镜头离开锁敌视角，绕到双人连线一侧遮挡较少的那边，推近到约 4 米；景深让刃口保持清晰，其余虚化。这一刀只在第 31 帧落下一次，96 片薄冰从刀口飞散，在随后一秒里翻转着穿过暖色灯光缓缓落下。

| 环节 | 位置与时机 |
| --- | --- |
| 弹反窗口 | `heroIntent`（`src/swordplay.ts:133–140`）只在可起防的帧上、且是新的一次按下时记下 `parryPressedFrame`。`strikeHero`（`swordplay.ts:207–249`）按无敌、完美弹反、格挡、实伤的顺序判定一次近身命中或飞弹：正面来的可挡招，若格挡按下距今不足 `parryWindow`（8）帧，就交给 `openRiposte` |
| 规则效果 | `openRiposte`（`src/posture.ts:43–53`）累计 `perfectParries`，把 `riposteDamage`（4，习回芦再加 6）存为 `riposteBonusDamage`，有效到 `riposteUntil`（`riposteWindow` 32，习折响再加 12），结算敛釉的体力返还，把守关者设为 `parried` 并加 `parryPosture`（32），可能因此破势。`recoverPosture`（`posture.ts:56–72`）让守关者停住 `parryStun` 帧。窗口内第一次轻击取走这份加伤（`takeRiposte`；`swordplay.ts:27–49` 的 `drawSword`）；`collectQi`（`src/qi.ts:13–35`）加 `parryQi`（20，习开腔再加 9） |
| 时间几乎停住 | `src/scenes/arena.ts:110–115` 收到 `parry` 事件时把 `g.timeScale` 设为滑杆 `parryTimeScale`（0.06），并按真实时间保持 `parryHoldSeconds`（0.36 秒，`:92–95`），所以规则仍在推进，约 0.28 秒一步。刀光拖尾和水面按同样的速率推进（`src/world.ts:281`、`:298`），剑客保持 `bind` 姿势（`world.ts:255`、`:268`） |
| 火花 | `riposteIce`（`src/riposteIce.ts`）：`start`（`:71–85`）在 `bladeContact`（`world.ts:48–66`）从两副骨架的刃段之间找出的接触点上放置 24 颗加色铜星的 `ParticleEmitter3D`（`:53–56`）、十一芒铜星（`:57–64`）和一盏暖光灯（`:65`）；留弧期间火花以 0.4 倍速运动（`:112`） |
| 弧线与裂纹 | `world.ts:216–222` 在剑客的 `plantedSole` 骨点（`src/rig.ts:192`）上起笔，方向取镜头方位并略偏向来招。弧线（`riposteIce.ts:4–5`，半径 1.12 米 × 2.5 弧度）是三条冰面墨带，一枚亮笔锋在 `parryHoldSeconds` 内把它画完（`:92–98`）；三条裂纹路径（`:7–11`）分暗缝、蓝色断面、浅色冰唇三层绘制（`fractures`，`:12–30`），0.5 秒内张开，到 `fractureTime` 1.65 秒时淡出（`:65`、`:99–104`）。这些墨带不进入水面反射（`world.ts:142`） |
| 声音与事件 | `combatSound`（`src/audio.ts:46–63`）播放 `parry`；`arena.ts:130–133` 另加 `fracture`，并发出带守关者架势的 `hit` 事件 |
| 半血门槛 | `strikeKeeper`（`swordplay.ts:168–201`）从不把守关者打到 `round(maxBossHp × hpFraction)` 以下（`bossPhases` 中第一阶段 `hpFraction` 为 0.5，第二阶段为 0），第一阶段的处决也恰好斩到这里（`src/execution.ts:45–60`）。随后 `touchMidpoint`（`src/phase.ts:62–96`）设 `bossPhase` 为 2、`bossStage` 为 `submerged`，清空架势、飞弹、回剑、剑路和格挡，把 `resumePoint` 设为 `submerged/<首领>`，并发出 `phaseBreak` |
| 96 帧 | `submerged` 期间，`step`（`src/rules.ts:25–28`）只调用 `advanceSubmersion`（`phase.ts:99–118`）：帧计数、体力、冷却和攻击全部停住。到 `transitionFrames`（96）时双方回到本岸的出场点，守关者等待 `thinkFrames`，第一道浪推迟水势的 `safeFrames`（60），并发出 `phaseRise`。`lakeFrame`（`phase.ts:11–14`）把进度映射到 96 帧分镜，所有画面都读这一个值 |
| 冰面 | `splitLake`（`src/splitLake.ts`）按 `arenas.icePlates` 中的种子点把场上冰面切成冰板（`iceLayout`，`:30–44`），每块都是 `ice-plate` 槽里的建模模型。它的 `draw`（`:113–152`）让冰板散开、起伏倾斜，把离守关者最近的几块拉进水口，闪过裂纹网（`:147–148`），用一块碎浮冰托着剑客（`:140–146`），最后在冰板之间显出重新凝结的青冰（`:118–119`）；水面浪幅从 0.05 米升到 0.48 米，再回落到 0.12 米（`:150–151`） |
| 翻涌的湖水 | `surgingWaters`（`src/surgingWater.ts:95–164`）：26 片飞起的碎冰（`iceSplinters`，`:73–93`），守关者周围一圈参差的水墙和一道向外扩散的浪（`:107–128`），以及守关者在分镜第 58 帧破水时迸出的 30 颗水珠（`:129–131`） |
| 沉没与升起 | `world.ts:193–199` 按 `keeperImmersion`（`phase.ts:17–20`）让守关者下沉并没入水下；它先演 `sinkReed`，从分镜第 57 帧起演 `waterRise`（`world.ts:70`），第二阶段里材质保持湿润（`rig.ts:196–197`）。剑客在浮冰上保持平衡（`iceBalance`），双方一起滑回出场点（`world.ts:165–167`）。镜头拉远 1.8 米收进整片湖面（`reveal`，`world.ts:285`；`src/lockCamera.ts:79`） |
| 配乐与震屏 | `phaseBreak` 播放 `collapse`，并按 `lakeBreakShake` 震屏 `lakeShakeSeconds`（`world.ts:210`）；`phaseRise` 播放 `rise`、守关者的 `wing.act(… 'idle')` 和 `flood-bgm` 配乐（`arena.ts:137–141`）；两者都会存档 |
| 破势与窗口 | `addPosture`（`posture.ts:14–22`）在守关者的 `posture` 上限处破势；`recoverPosture` 让它跪地 `breakWindow`（150）帧，然后以 40%（`standPostureFactor`）的架势起身 |
| 发动处决 | `canExecute`（`execution.ts:7–10`）：已破势、没有正在出的剑、空闲或持防、距离在 `executionRange` 内（`playerMoves` 中 `execution` 行的 `range`，2.7 米）。按重斩时 `heroIntent` 先于一切尝试 `startExecution`（`execution.ts:12–30`；`swordplay.ts:88`、`:130`），它设 `bossStage` 为 `execution`、`resumePoint` 为 `execution/<首领>` |
| 唯一一刀 | `step` 把每一帧交给 `advanceExecution`（`rules.ts:17–24`；`execution.ts:45–60`）：在 `executionContact`（起手 + 1，即第 31 帧）一次性斩到本阶段的底线，并计入 `executionDamage`；在 `executionFrames`（87）以 `executeEnd` 收势，规则随后进入换相或领谱。`cutFrame`（`execution.ts:33–37`）把表中的任意时长映射到美术分镜上，分镜的落刀在第 31 帧 |
| 侧拍 | `executionView`（`src/executionView.ts:28–92`）：在双人连线的两侧中，选绕行路径离布景障碍最远的一侧（`:35–53`），用 26 帧绕过去，推近到 `max(4.05, 3.48 + 0.48 × 间距)` 米，视野从 45° 放宽到 48.5°（`:54–63`）；第 75 帧后交还锁敌镜头，只有致命一刀之后保持不动（`holdExecutionFall`，`execution.ts:40–43`） |
| 景深 | `executionView.ts:64–69` 打开渲染器的 `dof`，焦点取双人中心与刃口（`bladeContact`，`world.ts:296`）在视线方向上深度的中点，清晰范围同时盖住两者，模糊半径为 `cutFocusRadius`（5.8 像素）；`finish` 恢复原先的设置 |
| 冰屑 | `executionView.ts:77–91`：第 31 到 87 帧，一个 `InstancedMesh3D` 画出 96 片多面碎冰，从守关者身上飞出、下落、翻转、飘摇；第 28–42 帧一道铜白色的冰墨刀痕横过胸口（`:70–76`）。剑客经 `drawSword` 和 `finishCut` 前冲出刀（`world.ts:168–172`）；守关者先跪地，再演 `severed`（`world.ts:255–256`） |
| 声音与事件 | `execution` 播放 `execute`，`executeHit` 播放 `snow`（`audio.ts:57–63`）；两者都会存档并发出 `hit` 事件（`arena.ts:134`） |
| 上报 | `perfectParries`、`riposteBonusDamage`、`bossPosture`、`bossStage`、`bossPhase`、`phaseFrame`、`executionDamage`、`executionFrame` 和 `resumePoint` 经 `wing.state` 上报（`src/state.ts:119–133` 的 `report`） |

**减少动态效果。** 打开 Wing 的「减少晃动和闪光」（`wing.settings.values.calm`）或系统偏好（`game.reducedMotion`）时，弹反的弧线和裂纹一出现就是完整的，颜色更淡，没有火花、铜星和灯光（`riposteIce.ts:71–113`）；刀光拖尾、命中停顿和震屏都省去（`world.ts:241`、`:274`），受击闪白也一并省去。裂湖保留各个环节，只收小动作：冰板散开和倾斜得更少，浪峰 0.20 米而不是 0.48 米，没有碎冰，水墙更低且不旋转，水珠由 30 颗减为 8 颗（`splitLake.ts:131–151`，`surgingWater.ts:84`、`:108`、`:130`）。处决改用一个固定的侧面机位，碎冰由 96 片减为 28 片，模糊半径不超过 2.6 像素（`executionView.ts:51–57`、`:69`、`:78`）。泛光降到原值的 0.42（`world.ts:153`），跳劈的守关者只升起 0.38 米而不是 1.20 米（`lockCamera.ts:59–62`）。规则、奖励和输入窗口都不变。

**自动试玩。** Wing 自行游玩（`wing.autoplay`）时，标题停留 `previewPageSeconds`（0.32 秒）后用种子 17 开始一趟行程（`src/scenes/screens.ts:78–81`；`src/journey.ts:136`）。对决中，`previewBattleClock`（`src/autoplay.ts:66–99`）按实际经过的秒数推进真实的规则步，输入来自 `previewInput`（`:115–161`），与玩家发出的是同一种 `CombatInput`。`previewRate`（`:34–52`）决定速度：普通交锋 64 倍（`previewCombatRate`）；首岸的开场横扫和第一道浪 3 倍，气满及渡音期间 4 倍，处决 1 倍，沉湖 1.8 倍、守关者破水时 0.75 倍；首岸第一次弹反按 0.06 倍停留 0.36 秒，之后的弹反停留 `repeatParryHoldSeconds`（0.08 秒）；后面各岸的沉湖用 10 倍，独招的每一拍都会放慢，直到看完一式独招的最后一拍。从第三岸起，试玩在第二阶段守在中距观看独招（`:118–140`）。命中停顿只在首岸出现（`world.ts:241`）。每张剑谱页上，它用 `autoForm`（`autoplay.ts:101–107`）选一式，0.32 秒后确认；学得第一式后先翻开剑谱，此后每次打开渡湖图并按「前往下一岸」（`screens.ts:181`、`:254`、`:265–269`）。按这些规则，`tests/preview.test.ts` 在每秒 6、15、60 个显示帧下，都在 18 秒内跑完含六次选谱和五次渡湖的整趟规则和页面（分别为 16.5、14 和 12.73 秒）；渲染和加载另计，Wing 自己运行一次试玩约用 27 秒（见「质量标准」）。

## 试玩与克隆

| 操作 | 键鼠 | 手柄 | 触屏 |
| --- | --- | --- | --- |
| 行走、绕着守关者走 | WASD 或方向键 | 左摇杆 | 左下角摇杆（半径 39，死区 0.1） |
| 环视 | 在空地上拖动鼠标 | 右摇杆 | 在中央空地上拖动 |
| 轻击 | J | X | 「轻击」 |
| 重斩、处决 | K | Y | 「重斩」；可以处决时换成处决图案 |
| 闪步 | 空格 | B | 「闪步」 |
| 格挡、完美弹反 | 按住 L；接触前一瞬新按下即弹反 | 按住 LB | 按住「格挡」 |
| 气满时放渡音 | U | RB | 从「重斩」向上划 28 个单位后松开 |
| 暂停 | Esc | Start | 右上角的按钮 |
| 菜单 | ← → 选择，1–3 选剑谱，回车确认，Esc 返回 | 十字键、A、B | 点按 |

环视偏角最多 ±65°，俯角在 12° 到 34° 之间；最后一次拖动 0.8 秒后，视角以每秒 90° 向双人连线回正（`inputFeel`）。移动方向按镜头方位换算（`src/actionBindings.ts:19–22` 的 `moveFromCamera`）。

标题就是渡口：实时的白茭埠，檀涉与篙衣隔冰相望；有存档时显示行程所到的那一岸。主操作是「踏上冰面」，有存档时为「续行」；旁边是「渡湖图」和「三折剑谱」、「设置」和「制作人员」，已有行程时另有需确认的「重新启程」。在标题上用键盘或手柄第一次迈步、出剑、闪步或格挡也会开始行程，并把这次输入作为剑客的第一个动作（`journey.ts` 的 `begin` 和 `takeFirstInput`）；触屏上由「踏上冰面」开始，在空冰面上拖动可转视角。触屏摇杆和四个动作键只属于对决：标题用 `front` 创建操作（`controls.ts` 的 `createControls`），既不显示也不接收它们。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」三个按钮。克隆会生成一个属于你的项目，模板本身保持不变。本作基于 `action3d` 骨架制作（见 `wing.project.json` 的 `skeleton`），那里还写有 `"exampleOf": "action3d"`：新游戏从这个骨架起步、且需求读出的类型与本作最接近时，Wing 会把本模板的 `src/`、`tests/`、两种语言的设计文档、`plan.json`、`tables.json`、`release.json` 和本导读交给智能体作为范例。`action3d` 骨架有两个范例模板，Wing 按从新游戏需求里读出的类型（`classifyGenres`）在两者中挑选，取自身类型在这份列表里排得最靠前的模板（Wing 的 `server/game-studio.mjs` 中的 `templateFit` 和 `copyTemplateExample`）。本模板自身的类型是它的 `gameGenre`，即 `action-3d`，加上从它的需求读出的动作、探索和时机；《云灯守望》的是 `tower-defence`，加上塔防、角色扮演、探索、动作和平台跳跃。所以，第一类型为时机（反应、预判、抓准时机）的需求读本作，第一类型为塔防、角色扮演或平台跳跃的需求读《云灯守望》。动作和探索是两者共有的类型：排在最前的是其中之一时，两个模板同样契合，Wing 便按 id 取第一个，即《云灯守望》；与两者都没有共同类型的需求也是如此。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：在 960×540 上调用 `wingPlay3d`，暂停键在 (910, 48)；只做一次的：`loadData`、`reset`、`wing.progress.configure({version: SAVE_VERSION})`；然后是 `wing.ui.theme(phoneTheme(…))`、`fitWingMenus`、`prepareAudio`、注册画面、进入 `title`。每帧：`wing.scenes.step`，以及带 `scene`、`report()`、`phase` 和 `outcome` 的 `wing.state`；切换语言时重载当前画面 |
| `src/stage.ts` | `W`、`H`（960、540） |
| `src/authored.ts` | `authored`：发布的表格和滑杆默认值，来自导出包内嵌的启动数据、Wing 实时舞台的 `boot.json`，或 Node 下的 `tables.json` 与 `tuning.json` |
| `src/tuning.ts` | `tuneDefault`、`tune`：经 `wing.tune` 读滑杆，以 `tuning.json` 为回退 |
| `src/data.ts` | `catalog`（每张表经 `wing.table` 读取，并派生：由 `after` 得出各节点的 `nextLight`/`nextHeavy`，处决的距离、总长与接触帧，剑式说明的 `{value}`，由 `fromPhase` 得出各阶段的招池，各奖励的剑式与下一位守关者）；`loadData`、`offeredForms`、`sword`、`openingSword`、`enemyMove`、`phaseFor`、`windupFor`、`chargeBeatFrames`、`bossFor`、`arenaFor`、`floodForBoss`、`rewardFor` |
| `src/state.ts` | `GameState`（`fresh`）、唯一的 `state`、`SAVE_VERSION`、`reset`、`snapshot`、`restore`（含 `validJourney` 和 `validCombat`）、`report` |
| `src/duelInput.ts` | `CombatInput`（一步的意图）和 `CombatEvent`（一步报告的事） |
| `src/rules.ts` | `step(state, input)`：规则唯一的 1/60 秒入口 |
| `src/footwork.ts` | `direction`、`moveHero`、`constrain`（圆形、椭圆和矩形场地，双方碰撞体的重叠）、`coastingPosition` |
| `src/swordplay.ts` | `heroIntent`（格挡、闪步、剑路、渡音、处决优先）、`drawSword`、`heroContact`、`strikeKeeper`、`strikeHero`、`invincible`、`breathe`、`canBlockAt`、`committedSwing`、`fighterYaw` |
| `src/posture.ts` | `addPosture`、`openRiposte`、`takeRiposte`、`closeRiposte`、`riposteFraction`、`recoverPosture`、`decayPosture` |
| `src/execution.ts` | `canExecute`、`startExecution`、`advanceExecution`、`cutFrame`、`holdExecutionFall` |
| `src/qi.ts` | `spendFullQi`、`collectQi` |
| `src/forms.ts` | `formValue`（已学剑式对同一效果和节点的数值之和）、`learnedEffect` |
| `src/keeper.ts` | 守关者：`advanceKeeper`（择招、前摇、有效、收势、分拍）、`insideKeeperStrike`、`keeperContact`、`keeperDamage`、`advanceShot`、`crossedRuler`、`cupLanding` |
| `src/phase.ts` | `touchMidpoint`、`advanceSubmersion`、`advanceFlood`、`floodFor`、`floodBounds`、`floodGeometry`、`floodPush`、`clearFlood`、`lakeFrame`、`keeperImmersion` |
| `src/campaign.ts` | `clearChapter`、`formChoices`、`chooseForm`、`enterNextDuel`、`retryDuel`、`beginPractice` |
| `src/journey.ts` | 画面之间的去向与存档：`go`、`enter`、`persist`、`begin`、`resume`、`retry`、`fightNext`、`learnAndSave`、`rewardCheckpoint`、`rewardPauseItems`、`duelPauseItems`、`readPage`、`noteFirstDefense`、`trackBattleResult`、`shoreCount` |
| `src/autoplay.ts` | `chooseInput`（自动试玩和平衡测试共用的策略）、`previewInput`、`previewRate`、`previewBattleClock`、`previewOutro`、`autoForm` |
| `src/actionBindings.ts` | `moveFromCamera`、`projectGuide`、`dodgePrompt`、`ultimateInput`、`formButtons`、`recoveryPrompt` |
| `src/duelGuide.ts` | `primaryAction`（此刻点亮的唯一动作）、`guidedStep`（安全的一步）、`guardCue`、`shotArrival`、`guideDevice`、`compactLandscape` |
| `src/controls.ts` | `createControls`：键盘、手柄、触屏摇杆与四键、环视拖动、按住的格挡、重键上划、按键不能动作的原因、点亮的主操作；`watchPageInput` |
| `src/hud.ts` | `createHud`：守关者名牌及带刻痕的血槽和架势，剑客的生命、体力和气，招式横幅及其计时条，回剑、破势和沉湖的机会条，水势提示，教学提示 |
| `src/hudArt.ts` | `installArt`：经 `wing.asset` 取槽位图片，或 `slotFile` 给出的随附文件：十二个 JPEG 槽（五张不透明图和七张模型设定图）为 `assets/<槽位>.jpg`，其余为 `assets/<槽位>.png` |
| `src/presentation.ts` | `Game`、`Wing`、`stageScale`、`words`、`shade`、`command`（带点按音效、套用主题的 `wing.ui.button`） |
| `src/interfaceLayout.ts` | `theme`、`phoneTheme`（按实际屏幕保证的最小 CSS 尺寸）、`duelButtonSize`、`shoreLabelWidth`、`wrapText`（两种语言的折行） |
| `src/arenaLayout.ts` | `compactDuelLayout`：小横屏上的 HUD |
| `src/shellLayout.ts` | `fitWingMenus`（按主题重排 Wing 的暂停、设置、制作人员面板和确认框）、`fitNativeButtons`、`choosingDeparture`、`frontRowY` |
| `src/audio.ts` | `prepareAudio`、`combatSound`、`playEcho`、`returnEchoes`、`score` |
| `src/world.ts` | `setupWorld`：一处岸标的 3D 场景（光照、阴影、后处理、水、冰、布景、双方角色、拖尾、灯光），以及每帧的 `sync`：位置、姿势、`wing.act`、特效、镜头、反射 |
| `src/models.ts` | 剑客和篙衣（`figure`）、`pivots`、`parentBone`、`carving`；栈桥、岸桩、钟殿和石岸的模型 |
| `src/guardians.ts` | 另外五位守关者（`heron`、`winch`、`cup`、`eave`、`bell`），它们的 `skeletons` 和额外的 `hinges`，`hollowBell` |
| `src/rig.ts` | `makeFighter`：一棵 `Bone3D` 骨骼树，把建模工具的命名部件挂成网格，41 个姿势作为动画状态机中的片段，刃尖和落脚点；`paintFigure`：建模工具读好角色的设定图后，用它给角色的网格上色，角色手持的东西保留原色 |
| `src/scenery.ts` | `shoreLayout`：本岸的定位物和石岸放进各自的槽位，灯光，冰上的灯影，挡住对决时会淡出的桩；验水柱、绞缆盘、接水盏、寺门、双檐廊和钟架的模型 |
| `src/sightlines.ts` | `landingRadius`、`postObscuresDuel`、`postOpacity` |
| `src/lockCamera.ts` | `lockCamera`（跟随镜头）、`hallBearing`、`leapHeight` |
| `src/splitLake.ts` | `splitLake`：冰板、碎浮冰、重凝的青冰、裂纹网 |
| `src/surgingWater.ts` | `surgingWaters`：水墙、碎冰、水珠、水势的地纹和推进的浪 |
| `src/riposteIce.ts` | `riposteIce`：弹反的弧线、裂纹、火花和光 |
| `src/swordLight.ts` | `crossingNote`（渡音的半月锋）、`contactInk`（双方的接地影） |
| `src/executionView.ts` | `executionView`：处决的镜头、景深、刀痕和冰屑 |
| `src/guardianSigns.ts` | `keeperSigns`：每招在冰上的危险边界和计时箭齿、蓄力的三道刻痕、飞弹及其拖尾、独招的标记 |
| `src/lake.ts` | `winterAir`：天空、月亮、云、三重远山和冻在冰里的痕迹 |
| `src/lakeInk.ts` | `iceInk`（贴在冰面上、可沿长度逐步显现的墨带）、`dangerEdge`、`bow` |
| `src/woodcut.ts` | `printPlate`（冰、布、芦苇和山的木刻版纹理）、`landscapePigment`（从 `lake-chart` 取远山套色）、`groundPrintUVs` |
| `src/scenes/arena.ts` | 注册 `arena`：从累加器推进对决的固定步、弹反留弧、把事件转成声音、统计和存档、胜关存档及其重试 |
| `src/scenes/screens.ts` | 注册 `title`、`chart`、`reward`、`folio` 和 `end` |
| `src/kit/model3d.ts` | Wing 的建模工具（第 3 版）：`defineModel`、部件构建器、`worldLook`、`kind.paint`（按设定图给模型上色）；Wing 会把它写进自己的 3D 游戏 |

`game.mjs` 只导入 `src/main.ts`。`types/` 存放引擎的类型声明，`tsconfig.json` 把导入路径映射到这里。下文的模块路径均从 `src/` 算起。

**画面。** 共六个：`title`、`arena`、`chart`、`reward`、`folio` 和 `end`。标题在 `arena` 中开始或续接行程，也可打开渡湖图或剑谱。对决获胜后保存岸印，打开 `reward`（三折剑谱）；确认一式后进入 `chart`（渡湖图，「前往下一岸」进入下一处 `arena`），第六式之后进入 `end`。对决落败进入 `end` 的沉冰页，「重走此冰」从本岸开头再来。`end` 也是途中打开的听钟页和试剑结果页。暂停菜单提供「保存并回渡口」（试剑时为「离开试剑」）和「渡湖图」。

**状态。** 所有数据都在 `state` 这一个 `GameState` 里（`state.ts:6–36` 的 `fresh`）：一部分是行程（`seed`、随机游标 `rng`、供重试用的 `chapterRng` 和 `chapterQi`、取值为 `duel`、`reward`、`travel` 或 `ending` 的 `campaignStage`、`pendingReward`、`defeatedBossIds`、`learnedForms`、`practice`、计数 `defenseCount`、`perfectParries` 和 `executionDamage`、`totalFrames`），另一部分是冰上的这一场对决（双方的位置、速度和朝向，生命、体力、气，剑路及其缓冲，格挡和闪步计时，守关者的阶段、招式、分拍和瞄准，飞弹，架势，回剑，换相，水势，`outcome` 和 `resumePoint`）。`journey.ts` 经 `wing.progress` 把 `snapshot(state)` 存入存档位 `auto`（版本 1）：开始新行程时、每一岸和每次重试开始时、胜关待领谱和每次习得剑式后、首次防守、沉湖、出水、处决、胜负已分时，以及从暂停菜单保存时；试剑从不覆盖正篇存档。`restore` 对照新建状态和表格逐项校验（`validJourney`、`validCombat`），自相矛盾的存档一律拒收，上限已与表格不符的旧存档也是如此，此时标题提供一趟新的行程。`resume` 按 `campaignStage` 回到对决、剑谱页、渡湖图或结局。

**规则与表现。** 所有输入、自动试玩和测试都走 `step(state, input)`（`rules.ts:13–83`），一个 1/60 秒的固定步，返回这一步的 `CombatEvent`。顺序是：处决或沉湖占用整步；否则帧数加一，`heroIntent` 处理输入，`moveHero` 移动，受弹反或破势的守关者恢复，否则 `advanceKeeper` 推进，双方的接触先全部收集再一起结算（`strikeKeeper`，近身招和飞弹各走一次 `strikeHero`），然后是水势、气、体力和架势回落，最后是落败、半血门槛或胜利。`controls.take` 每步一次把键盘、手柄和触屏转成 `CombatInput`，自动试玩的 `previewInput` 返回同样的东西，测试则直接调用 `step`。`scenes/arena.ts` 从累加器推进这些步（`:96–116`），并把事件转成声音、统计和存档；`world.ts` 和 HUD 只读状态和事件。规则模块不加载引擎的值（只有 `main.ts`、`world.ts`、`rig.ts` 以及特效和布景模块导入引擎的值），测试可以直接导入。

**界面。** `interfaceLayout.ts` 的 `theme` 保存 `design.md`「界面」一节的设计令牌；`phoneTheme` 在小屏上把它们调大，保证注字至少 12 个 CSS 像素、正文至少 14、点击区至少 44，`main.ts` 把结果交给 `wing.ui.theme`。`fitWingMenus`（`shellLayout.ts`）包装 `game.show` 和 `game.confirm`，让 Wing 的暂停、设置和制作人员面板以及每个确认框都按主题铺在湖面上。

| 令牌 | 值 |
| --- | --- |
| `primary` / `onPrimary` | `0xf3bc72` / `0x241a12` |
| `secondary` / `onSecondary` | `0x284356` / `0xf1f6f5` |
| `danger` / `onDanger` | `0x8b383c` / `0xfff6ed` |
| `surface` / `onSurface` / `muted` | `0x10232e` / `0xecf4f1` / `0xb3c7ca` |
| `font` | 大标题 46，标题 32，正文 24，注字 21 |
| `radius`、`height` | 8；主按钮 92，次要 76，文字 76 |

每个画面只有一个主操作：

| 画面 | 主操作 | 其他 |
| --- | --- | --- |
| 标题（渡口） | 「踏上冰面」，有存档时为「续行」 | 「渡湖图」「三折剑谱」「设置」「制作人员」；有存档时另有「重新启程」 |
| 对决 | `primaryAction` 此刻点亮的那个键或摇杆 | 其余按键、环视拖动、暂停 |
| 岸印未能保存 | 「重新保存并选谱」 | 暂停菜单的「保存并回渡口」，先写入岸印 |
| 三折剑谱 | 「习得此式」，未选一折时不可用（「先点选一折剑谱。」） | 三折剑谱、「返回渡口」 |
| 渡湖图 | 途中为「前往下一岸」，否则为「返回」 | 六处岸标；途中另有「返回渡口」和「三折剑谱」 |
| 已学剑谱 | 「返回」 | 「上一页」「下一页」 |
| 途中听钟 | 「续行」 | |
| 结局 | 各岸回应时为「跳过回声，展开归岸诗」，之后为「收剑归岸」 | 「试末式」「三折剑谱」 |
| 沉冰 | 「重走此冰」 | 「返回渡口」 |
| 试剑结果 | 胜后为「返回渡口」，败后为「再试一场」 | 两者中的另一个 |
| 暂停（Wing 的面板） | Wing 的继续按钮 | 「保存并回渡口」或「离开试剑」、「渡湖图」、Wing 的设置；岸印未能保存时只有 Wing 的设置和「保存并回渡口」，后者先写入岸印再离开，并取代不写盘就离开的 Wing「回到标题」 |

按键此刻不能动作时会说明原因：「等冰面落定再出招。」「站稳后才能出招。」「等这一剑收势。」「收稳剑身才能再格挡。」「闪步尚在恢复。」「体力不足 · 收剑调息」或「松开格挡再出剑。」（`controls.ts:138–160` 的 `unavailable`）；气不足时渡音显示「渡音需 100 气」，保存失败时提示「未能保存，仍在当前对决。」

## 系统

测试文件位于 `tests/`。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 锁敌步法（`heroX`） | `moveHero`、`constrain`、`direction`；`moveFromCamera`；`controls.take`；`lockCamera` | `playerStats`（速度、加速、减速、半径、格挡中走速）、`arenas`（形状、半径、`halfX`、`halfZ`）、`inputFeel` | `footwork.test.ts`、`actionBindings.test.ts`、`sightlines.test.ts` |
| 轻重剑路（`comboNode`） | `heroIntent`、`drawSword`、`heroContact`、`strikeKeeper` | `playerMoves`（`after`、`kind`）、`duelRules`（`comboBuffer`、`comboGrace`、`dodgeCancel`） | `swordplay.test.ts`、`content.test.ts` |
| 体力调息（`stamina`） | `swordplay.ts` 的 `pay`、`breathe`、`canBlockAt`；`hud.ts` 中的体力不足提示 | `playerStats`（`stamina`、`regenDelay`、`regenPerSecond`、`guardRegenFactor`），各招式的 `cost` | `stamina.test.ts`、`input-guide.test.ts` |
| 格挡与闪避（`defenseCount`） | `heroIntent`、`dodge`、`strikeHero`、`invincible` | `playerStats`（格挡与闪步各列） | `defense.test.ts` |
| 守关者择招（`bossMoveId`） | `advanceKeeper` 及其 `prepare`、`insideKeeperStrike`、`keeperDamage`、`advanceShot`；`keeperSigns` | `bosses`、`bossMoves`、`moveFamilies`、`bossPhases`；`duelRules`（权重、`aimLock`、`firstSweepDistance`、`openingDelay`） | `keeper.test.ts`、`charge.test.ts`、`crossmark.test.ts`、`cable-court.test.ts`、`eaves-hall.test.ts` |
| 完美弹反（`perfectParries`） | `strikeHero`、`openRiposte`、`takeRiposte`、`riposteFraction`；`riposteIce`；`scenes/arena.ts` 中的留弧 | `duelRules`（`parryWindow`、`parryStun`、`parryPosture`、`riposteWindow`、`riposteDamage`、`parryQi`）；`parryHoldSeconds`、`parryTimeScale` | `parry.test.ts`、`duel-moments.test.ts` |
| 架势与破防（`bossPosture`） | `addPosture`、`recoverPosture`、`decayPosture` | `bosses.posture`、`playerMoves.posture`、`duelRules`（`breakWindow`、`standPostureFactor`、`postureDecayDelay`、`postureDecayPerSecond`） | `posture.test.ts` |
| 破势处决（`executionDamage`） | `canExecute`、`startExecution`、`advanceExecution`、`cutFrame`；`executionView` | `playerMoves` 的 `execution` 行、`bosses.executionChestHeight`、`cutFocusRadius` | `execution.test.ts`、`duel-moments.test.ts` |
| 沉湖换相（`bossPhase`） | `touchMidpoint`、`advanceSubmersion`、`lakeFrame`、`keeperImmersion`；`splitLake`、`surgingWaters` | `bossPhases`（`hpFraction`、`transitionFrames`）、`arenas.icePlates` | `phase.test.ts`、`duel-moments.test.ts` |
| 裂冰水势（`activeFloodZone`） | `advanceFlood`、`floodGeometry`、`floodPush`；`surgingWater.ts` 中的地纹和浪；`hud.ts` 中的水势提示 | `floods`、`bossPhases.floodId` | `flood.test.ts`、`input-guide.test.ts` |
| 蓄气渡音（`qi`） | `collectQi`、`spendFullQi`、`drawSword('ultimate')`；`ultimateInput`；`crossingNote` | `playerStats.qi`、`duelRules`（`lightQi`、`heavyQi`、`blockQi`、`parryQi`、`ultimateInvFrames`、`carryQi`）、`ultimate` 行、`inputFeel.swipeDistance` | `ultimate.test.ts`、`actionBindings.test.ts` |
| 三折习剑（`learnedFormCount`） | `formChoices`、`chooseForm`、`offeredForms`、`formValue`；`learnAndSave`；`reward` 和 `folio` 画面 | `swordForms`、`rewards`、`choicePositions` | `forms.test.ts`、`campaign.test.ts`、`content.test.ts` |
| 六关还声（`clearedBosses`） | `clearChapter`、`enterNextDuel`、`retryDuel`、`beginPractice`；`returnEchoes`、`playEcho`；`chart` 和 `end` 画面 | `bosses` 的顺序、`rewards`、`arenas` | `campaign.test.ts`、`journey.test.ts`、`eaves-hall.test.ts`、`echoes.test.ts`、`balance.test.ts` |
| 行程续接（`resumePoint`） | `snapshot`、`restore`；`persist`、`resume`、`rewardCheckpoint`、`rewardPauseItems`、`duelPauseItems` | （存档，版本 1） | `save.test.ts`、`journey.test.ts`、`crossmark.test.ts` |

每个检查键都由 `main.ts:36–40` 经 `wing.state` 逐帧上报：`state.ts` 的 `report()`（另带 `playerHp`、`bossHp`、`bossId`、`bossStage`、`campaignStage`、`learnedForms` 以及本岸和整趟的秒数），加上 `scene`、`phase` 和 `outcome`。对决在屏幕上、以及待领剑谱或待渡湖时，`outcome` 都是 `playing`；在之后的页面上，选定第六式后为 `won`，落败后为 `lost`。`phase` 就是画面名，只有在 `end` 上不同：途中听钟页为 `journey`，结局、沉冰和试剑结果页为 `results`。Wing 的试玩按 `plan.json` 的约定检查每个键是否变化或增加。

## 内容即数据

`tables.json` 共 18 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 一行是 | 列 | 读取方 |
| --- | ---: | --- | --- | --- |
| `playerStats` | 1 | 剑客 | `id`、`nameZh`、`nameEn`、`hp`、`stamina`、`qi`、`speed`、`acceleration`、`deceleration`、`radius`、`guardSpeed`、`guardArc`、`blockCost`、`guardRelease`、`dodgeCost`、`dodgeFrames`、`dodgeDistance`、`dodgeInvStart`、`dodgeInvEnd`、`dodgeCooldown`、`regenDelay`、`regenPerSecond`、`guardRegenFactor`、`hurtFrames`、`wakeProtection`、`guardBreak` | `fresh`、`footwork.ts`、`swordplay.ts`、`qi.ts`、`restore`、HUD、引导 |
| `duelRules` | 1 | 对决规则 | `fps`、`comboBuffer`、`comboGrace`、`dodgeCancel`、`lightPush`、`heavyPush`、`hurtPush`、`aimLock`、`firstSweepDistance`、`openingDelay`、`defaultWeight`、`preferredWeight`、`parryWindow`、`parryStun`、`parryPosture`、`riposteWindow`、`riposteDamage`、`breakWindow`、`standPostureFactor`、`postureDecayDelay`、`postureDecayPerSecond`、`lightQi`、`heavyQi`、`blockQi`、`parryQi`、`ultimateInvFrames`、`carryQi`、`guardBreakDamageFactor` | 所有规则模块 |
| `playerMoves` | 8 | 一个剑路节点 | `id`（`L1`、`L2`、`L3`、`H`、`LH`、`LLH`、`ultimate`、`execution`）、`nameZh`、`nameEn`、`windup`、`active`、`recovery`、`range`、`arc`、`damage`、`posture`、`cost`、`kind`、`after`、`pose` | `swordplay.ts`、`execution.ts`（经 `data.ts`）、`formButtons`、`crossingNote`、骨架的姿势 |
| `bosses` | 6 | 一位守关者，按岸标顺序 | `id`、`nameZh`、`nameEn`、`hp`、`posture`、`stamina`、`regen`、`speed`、`radius`、`hurtFrames`、`damageFactor`、`windupOffset`、`preferred`、`arenaId`、`slot`、`modelKind`、`modelScale`、`contactRadius`、`executionChestHeight` | `keeper.ts`、`fresh`、`setupWorld`、HUD、渡湖图和结局 |
| `moveFamilies` | 6 | 一类招形 | `id`（`sweep`、`thrust`、`leap`、`charge`、`shot`、`grab`）、`shape`（`fan`、`line`、`circle`、`projectile`、`hook`）、`cueZh`、`cueEn` | `insideKeeperStrike`、`keeperSigns`、HUD 的横幅、摇杆的文字 |
| `bossMoves` | 42 | 守关者的一招 | `id`、`bossId`、`family`、`nameZh`、`nameEn`、`windup`、`active`、`recovery`、`range`、`arc`、`width`、`minDistance`、`maxDistance`、`damage`、`cost`、`speed`、`fromPhase`；独招另有 `cooldown`、`weight`、`motion`、`scaleBeatDamage`、`strikeSounds` 和 `beats`（`frame`、`damage`、`yawOffsetDeg`、`shape`、`range`、`width`、`arc`、`lateral`、`blockable`，以及 `cueKey` 或 `cueZh`/`cueEn`） | `keeper.ts`、`windupFor`、`keeperSigns`、`combatSound`、`world.ts`、HUD、引导、`chooseInput` |
| `bossPhases` | 12 | 守关者的一个阶段 | `id`、`bossId`、`phase`、`thinkFrames`、`windupDelta`、`hpFraction`、`transitionFrames`、`floodId` | `phaseFor`（带各阶段的招池）、`keeper.ts`、`phase.ts`、HUD 的刻痕 |
| `arenas` | 6 | 一处岸标 | `id`、`nameZh`、`nameEn`、`noteZh`、`noteEn`、`radius`、`heroX`、`heroZ`、`bossX`、`bossZ`、`landmarks`（`slot`、`x`、`z`、`scale`）、`icePlates`、`bossId`、`shape`（`circle`、`ellipse`、`rect`）、`halfX`、`halfZ`、`chartMarker` | `fresh`、`constrain`、`advanceSubmersion`、`splitLake`、`shoreLayout`、渡湖图 |
| `floods` | 6 | 第二阶段的一种水势 | `id`、`width`、`period`、`warning`、`active`、`damage`、`push`、`safeFrames`、`zones`、`bossId`、`shape`（`edge`、`lineX`、`ring`、`corners`、`cross`）、`offset`、`radius`、`centers`、`hintKey`、`rightHintKey` | `phase.ts`、`surgingWaters`、HUD 的水势提示、渡湖图的小图 |
| `swordForms` | 18 | 一个剑式 | `id`、`nameZh`、`nameEn`、`effect`、`node`、`value`、`descZh`、`descEn`、`bossId`、`art`；`echoPitch`（末岸的三式） | `formValue`、`learnedEffect`、`offeredForms`、剑谱页和已学剑谱、结局的音高 |
| `choicePositions` | 3 | 一折 | `id`、`index`、`x` | `offeredForms`（几折）、剑谱页（摆在哪里） |
| `rewards` | 6 | 一岸的还声 | `id`、`bossId`、`echoSound`、`instrumentZh`、`instrumentEn` | `playEcho`、`returnEchoes`、`rewardFor`（带本岸的剑式和下一位守关者） |
| `inputFeel` | 1 | 操作手感 | `stickRadius`、`stickDeadzone`、`swipeDistance`、`assistFrames`、`dragYaw`、`dragPitch`、`padYaw`、`padPitch`、`maxYaw`、`minPitch`、`maxPitch`、`restPitch`、`returnDelay`、`returnSpeed` | `createControls`、`scenes/arena.ts` |
| `touchButtons` | 4 | 一个触屏键 | `id`（`light`、`heavy`、`dodge`、`guard`）、`text`（`strings` 的 id）、`x`、`y`、`r` | `createControls` |
| `music` | 5 | 一首配乐 | `id`（`audio_bgm` 槽）、`mood`、`seed`、`tempo`、`bars`、`intensity` | `audio.ts` 的 `score` |
| `soundCues` | 46 | 一个合成音效 | `id`、`recipe`（`wave`、`from`、`to`、`seconds`、`volume`、`noise`；多层音效为一个列表） | `prepareAudio` |
| `strings` | 132 | 一条界面词句 | `id`、`zh`、`en` | `wing.text` |
| `credits` | 3 | 一行署名 | `id`、`role`、`name`、`roleZh`、`roleEn`、`nameZh`、`nameEn` | Wing 的制作人员面板、结局 |

**守关者与它的岸标。** `bosses` 的六行就是按顺序排列的六岸：下一位守关者就是下一行（`rewardFor(…).nextBossId`），第一位以教学用的横扫开场（`fresh` 中的 `openingSweep`）。`preferred` 指定两类招形，权重为 `preferredWeight`（3）而不是 `defaultWeight`（1）；`windupOffset` 加到每个基础招的前摇上，`damageFactor` 乘以基础伤害（`windupFor`、`keeperDamage`）。`arenaId` 指向 `arenas` 行，`slot` 是守关者的模型槽，`modelKind` 是它所用的建模模型与骨架（`pole`、`heron`、`winch`、`cup`、`eave` 或 `bell`），`modelScale` 是大小，`contactRadius` 是接地影，`executionChestHeight` 是处决镜头的瞄准高度。

| 守关者（`id`） | 岸标 | 生命 / 架势 | 系数、偏移 | 偏好 | 独招（冷却） |
| --- | --- | --- | --- | --- | --- |
| 篙衣（`pole`） | 白茭埠 | 200 / 72 | 0.80、+6 | 横扫、突刺 | 双点渡（300） |
| 折尺鹭（`heron`） | 验水坪 | 232 / 80 | 0.88、+3 | 突刺、远程 | 错刻（300） |
| 缆腹螯（`winch`） | 沉缆洲 | 264 / 88 | 0.96、+4 | 抓投、蓄力 | 收空网（480） |
| 吞盏婆（`cup`） | 盏庭 | 296 / 94 | 1.00、0 | 远程、跳劈 | 倒盏雨（300） |
| 双檐侍（`eave`） | 双檐廊 | 328 / 102 | 1.04、−1 | 横扫、跳劈 | 错檐（300） |
| 负钟君（`bell`） | 空腹钟殿 | 330 / 110 | 1.00、−2 | 蓄力、突刺 | 归六声（480） |

**一行招式。** 基础招给出招形、时序、区域（扇形用 `range`、`arc`，直线和抓投用 `width`）、守关者可以起手的距离、`damage`、从守关者 100 点体力中支付的 `cost`，远程另有 `speed`。`fromPhase` 决定它进入第一阶段的招池（从而两个阶段都有），还是只进入第二阶段。独招另加 `cooldown`（再次可抽到之前的帧数）、`weight`、`beats`（每一击一项：从起招算起的接触 `frame`、`damage`、这一击自己的 `shape`、`range`、`width`、`arc`，转角 `yawOffsetDeg` 或横移 `lateral`，是否 `blockable`，以及横幅文字）、`motion`（守关者在各拍之间怎样移动：`pairedThrust`、`crossedThrust`、`retreatSweep`、`fixedLandings`、`opposedSweeps` 或 `mixedStrikes`）、`scaleBeatDamage`（是否乘守关者的系数）和 `strikeSounds`（每一拍落地的声音）。

**一行岸标。** `heroX`、`heroZ`、`bossX`、`bossZ` 是出场点，沉湖后双方也回到这里。`shape` 加上 `radius`、`halfX`、`halfZ` 界定冰面范围。`landmarks` 按槽名摆放建模模型（`dock`、`reed-post`、`gauge-post`、`capstan`、`basin`、`gate`、`gallery`、`bell-frame`、`bell-hall`）；`icePlates` 是切分冰板用的种子点；`noteZh` 和 `noteEn` 是渡湖图上的提示，`chartMarker` 是 `lake-chart` 图上岸标针和标签的位置（舞台单位）。

**规则行。** `playerStats`：生命 110，体力 100，气 100，走速 4.6，加速 22，减速 30，半径 0.38，格挡中走速 1.8，格挡角 140°，格挡耗体 14，松防后 12 帧才能再起防，闪步耗体 18，24 帧移动 2.3 米，第 4–14 帧无敌，闪步冷却 34，耗体 30 帧后每秒回 24，持防时减半，受击 14 帧，起身保护 12，破防 28。`duelRules`：每秒 60 步，连段缓冲 8、续接宽限 10，闪避取消 6，击退 0.12、0.32 和 0.24 米，锁轴 10，首次横扫在 2.8 米内、30 帧后，权重 1 和 3，弹反窗口 8，弹反停招 32，弹反架势 32，回剑窗口 32、加伤 4，破势 150 帧，起身时回到 40%，150 帧后架势每秒回落 6，气力 4、7、3 和 20，渡音前 16 帧无敌，关间保留 40 气，破防时承受一半伤害。

各表之间的关联：守关者的 `arenaId` 与岸标的 `bossId` 互相指向；阶段的 `floodId` 指向 `floods` 行；招式的 `bossId` 和 `family` 指向守关者和招形；剑式的 `bossId` 把它放进该守关者的剑谱，`node` 是 `playerMoves` 的 id 或 `riposte`、`parry`，`art` 是一个图片槽；奖励的 `echoSound` 指向 `soundCues` 行和槽位 `sfx-<echoSound>`；触屏键的 `text`、分拍的 `cueKey` 和水势的 `hintKey` 指向 `strings` 行；`music` 的 id 就是它的 `audio_bgm` 槽；定位物的 `slot` 是模型槽。Wing 读取 `strings` 供 `wing.text` 使用，读取 `credits` 供制作人员面板使用；三行署名（策划与编写、按美术槽提示生成图片、引擎的音频合成）用两种语言写明 AI 和引擎，创作者可换成自己的名字。

**滑杆。** `tuning.json` 共 15 个值，经 `tune`（`tuning.ts`）读取；它们只改变表现和自动试玩，从不改变规则。

| 分组 | 键（默认值） | 读取位置 |
| --- | --- | --- |
| 镜头 | `followDamping`（0.14）、`cutFocusRadius`（5.8） | `world.ts:293`、`:140` |
| 打击 | `lightHitStop`（0.035）、`heavyHitStop`（0.065）、`hitShake`（0.11）、`hitShakeSeconds`（0.105）、`lakeBreakShake`（0.13）、`lakeShakeSeconds`（0.15）、`parryHoldSeconds`（0.36）、`parryTimeScale`（0.06）、`repeatParryHoldSeconds`（0.08） | `world.ts:139–140`、`:210`、`:242–243`；`scenes/arena.ts:60–61`、`:111–112` |
| 冰面 | `bladeGlow`（0.19）、`iceReflection`（0.36） | `world.ts:110`、`:153`；`splitLake.ts:47` |
| 自动试玩 | `previewCombatRate`（64）、`previewPageSeconds`（0.32） | `scenes/arena.ts:60`；`scenes/screens.ts:20` |

**数据从哪里来。** `authored.ts` 从导出包内嵌的启动数据、游戏在 Wing 实时舞台上运行时的 `boot.json`，或 Node 下的 `tables.json` 与 `tuning.json` 取得表格和滑杆默认值。`loadData(wing)`（`main.ts:17`）重建 `catalog`，每张表都以这些行作为回退向 `wing.table` 索取，所以在 Wing 中编辑过的行优先；`tune` 同样向 `wing.tune` 索取。测试经同样的模块读同样的文件；`tests/content.test.ts` 检查 `plan.json` 中的每个计数都等于对应表的行数、每个滑杆都用其公布的默认值，并新增几行检查新的剑路节点、第二阶段招式和剑式能够生效。

**双语。** `wing.text(id, params)` 返回 `strings` 行的 `zh` 或 `en`，并填入 `{n}`、`{name}`、`{place}`、`{button}` 等占位符。名称和词句以成对的列放在内容行上（`nameZh`/`nameEn`、`noteZh`/`noteEn`、`descZh`/`descEn`、`cueZh`/`cueEn`、`instrumentZh`/`instrumentEn`，以及署名的 `roleZh`/`roleEn` 和 `nameZh`/`nameEn`），按 `wing.language` 选用；切换语言会重载当前画面（`main.ts:31–35`）。`release.json` 载有两种语言的商店文案。

## 改造指南

### 新增首领及其两个阶段

1. 守关者是一行 `bosses`，它在表中的位置就是它在行程中的位置：它之后的一岸就是下一行。给它 `id`、名字、`hp`、`posture`、`stamina` 和 `regen`（现有六位为 100 和 28）、`speed`、`radius`、`hurtFrames`、`damageFactor`、`windupOffset`、两类 `preferred`、`slot`（`boss-<id>`）、`modelKind`、`modelScale`、`contactRadius` 和 `executionChestHeight`。
2. 给它一处岸标：一行 `arenas`，`bossId` 与守关者的 `arenaId` 互相指向；两种语言的名字和渡湖图提示、出场点、`shape` 及其尺寸、`landmarks`、大约十五个分布在冰面上的 `icePlates` 种子点，以及 `lake-chart` 图上的 `chartMarker`（针的 x、y，标签的 x、y）；地图上要出现新的地点，需要重画这张图。
3. 给它两行 `bossPhases`：第一阶段 `hpFraction` 0.5、`thinkFrames` 30、`windupDelta` 0、`transitionFrames` 96、不设水势；第二阶段 `hpFraction` 0、`thinkFrames` 19、`windupDelta` −3，并写一个 `floodId`（见「修改第二阶段的场地变化」）。`hpFraction` 就是刻痕：HUD 画它，`strikeKeeper`、处决和 `touchMidpoint` 都读它。
4. 给它招式：六行基础 `bossMoves`，每类一式，`fromPhase` 为 1；另加一式 `fromPhase` 为 2 的独招（见下一节）。`data.ts` 按 `fromPhase` 组成各阶段的招池；`keeper.test.ts` 在实战距离下抽遍每个招池中的每一招，有一招永远抽不到就会失败。
5. 给它奖励：一行 `rewards`，写 `bossId`、一个带 `soundCues` 配方的 `echoSound` 和器物的名字，再加三行 `bossId` 为它的 `swordForms`（见「新增剑式」）。现有的六段还声另有 `audio_sfx` 槽 `sfx-echo-<id>`，在 `assets/` 中各有一段立体声 WAV；`playEcho` 播放槽位里的文件，失败时回退到配方。
6. 图片与模型：一个 `portrait-<id>` 图片槽、一张 `boss-<modelKind>-sheet` 模型设定图（没有它，守关者保持纯色）、剑式的图，以及一个模型。`modelKind` 指向 `guardians.ts` 中的某个建模模型（`makers`，`:177`）或 `models.ts` 中的 `pole`；要一副自己的身体就得写代码：一个带命名部件（`关节/名称`）的建模函数、`skeletons` 中的骨架和需要时额外的 `hinges`、`rig.ts:166` 中的刃尖长度，以及 `guardianPose`（`world.ts:69–98`）中的特殊姿势。
7. 写死的“六”：`echoes` 这条文字在两种语言里都写着「/ 6」，结局每页排六处岸标，`campaign.test.ts`、`eaves-hall.test.ts` 和 `media.test.ts` 按六岸遍历或计数。改好它们，在 `plan.json` 中调高 `bosses`、`bossMoves`、`bossPhases`、`arenas`、`floods`、`swordForms`、`rewards` 和 `soundCues`（`content.test.ts` 会比对），把图片加进设计文档的美术清单，再重跑平衡测试，它的区间是按六岸定的。

### 新增一式带预兆的首领招式

1. 复制一行所需招形的 `bossMoves`，换上新的 `id`、守关者的 `bossId`、名字和数值。招形决定了预兆的大部分：判定并画在冰上的形状（`moveFamilies.shape`），带计时箭齿的危险边界（横扫五齿，跳劈的落环八齿，突刺一支横箭，蓄力三道刻痕，远程一条虚线，抓投一对红钩：`guardianSigns.ts:31–105` 的 `familyInk`），横幅文字（招形的 `cueZh`/`cueEn`），起手音效（经 `combatSound` 取招形名；蓄力起手无声，在 `chargeBeatFrames` 敲三下，第三下落在弹反窗口内），以及守关者的起手和出招姿势（`guardianWind` 和 `guardianAttack`，`world.ts:67–68`）。
2. 时序：实际前摇是 `windup` + 守关者的 `windupOffset` + 阶段的 `windupDelta`（`windupFor`，`data.ts:84–93`），接触前 `aimLock`（10）帧锁定攻击轴。守关者只抽当前距离落在 `minDistance`–`maxDistance` 之间、付得起 `cost`、且不是上一招的招式，按 `weight` 或偏好加权（`prepare`，`keeper.ts:28–67`）。
3. 多拍招式就是独招：`family` 设为 `signature`，`fromPhase` 设为 2，并给出 `cooldown`、`weight` 和 `beats`。第一拍的前摇是它的 `frame` − 1，之后每拍是两拍帧数之差减去 `active`；弹反或破势会截断剩下的各拍。每拍可选自己的 `shape`（`fan`、`line`、`circle`、`grab`）、转角或 `lateral` 横移、`blockable`（不可挡的一拍画成红色），以及横幅：指向 `strings` 行的 `cueKey`，或 `cueZh` 和 `cueEn`。`strikeSounds` 指定每一拍的落地声。
4. 已有的 `motion` 是数据：`crossedThrust` 让第二刺绕第一道尺印的中点转向，`retreatSweep` 在抓投后退半身，`fixedLandings` 让各圈沿首次锁定的横轴落下，`opposedSweeps` 沿同一条中缝扫两个半场。新的 motion 要写代码：`advanceKeeper` 中的移动和 `insideKeeperStrike` 中的判定（`keeper.ts`），`guardianSigns.ts` 中的标记，`guardianPose` 中的姿势，`guidedStep` 和 `primaryAction`（`duelGuide.ts`）中的引导，`chooseInput` 和 `previewInput`（`autoplay.ts`）怎样应对，以及类似 `tests/cable-court.test.ts` 的测试。
5. 测试钉住了现有招式（`keeper.test.ts`、`charge.test.ts`、`crossmark.test.ts`、`cable-court.test.ts`、`eaves-hall.test.ts`）；在 `plan.json` 中调高 `bossMoves`，并更新设计文档「玩法」和「内容」中的招式表。

### 修改第二阶段的场地变化

1. 崩冰本身每岸相同：96 帧（第一阶段行的 `transitionFrames`）里冰板按本岸的 `icePlates` 切分后崩开，水墙涌起，守关者升起。移动种子点就能改变裂缝的走向；`splitLake` 切出的相邻冰板共用同一条边。
2. 之后是本岸的水势，即第二阶段 `floodId` 指向的那行 `floods`：`shape`、`width`、`period`（两道浪之间的帧数）、`warning`（48）、`active`（24）、`damage`（8）、`push`（0.5 米）、`safeFrames`（第一道浪之前的 60 帧），以及 `zones`，即各道浪轮流涌起的危险区。`edge` 淹没左右两岸宽 `width` 的边带；`lineX` 淹没 ±`offset` 处的两条线；`ring` 是半径 `radius` 的一圈；`corners` 是 `centers` 处半径为 `radius` 的几个圆；`cross` 是沿轴线的一条带和横过它的一条带。`hintKey`（右岸用 `rightHintKey`）指定 HUD 的水势提示。
3. `advanceFlood`（`phase.ts:120–153`）推进循环，`floodGeometry` 和 `floodPush`（`:29–53`）给出唯一一份几何，伤害、推向静冰的方向、地纹和推进的浪（`surgingWater.ts`）、摇杆的引导以及渡湖图的小图（`scenes/screens.ts:135–154`）都读它。一道浪只伤一次，闪步的无敌帧可以避开。
4. 新的形状要在上述每个读取方里写代码；`flood.test.ts` 检查每一岸的水势都有会被浪打中的位置和始终安全的位置。同时更新设计文档中的地点表。

### 新增剑式

1. 剑式是一行 `swordForms`：`id`、名字、`effect`、`node`、`value`、`descZh` 和 `descEn`（其中 `{value}` 显示去掉符号的数值）、提供它的守关者 `bossId`，以及 `art`（图片槽 `form-<id>`）。末位守关者的剑式可以写 `echoPitch`，作为第六式时决定最后一声钟的音高。
2. `effect` 和 `node` 说明它改什么，所有已学剑式中同一组合的数值相加（`forms.ts` 的 `formValue`）：剑路节点（`L1` … `LLH`）上的 `damage`、`posture`、`range`、`arc`、`cost`、`recovery`、`grace`、`refund` 或 `hitQi`，在 `swordplay.ts` 和 `qi.ts` 中读取；`riposte` 上的 `damage`、`posture` 或 `advance`；`parry` 上的 `window`、`refund` 或 `gainQi`，在 `posture.ts` 和 `qi.ts` 中读取。费用不会低于零，收招不会短于前摇加有效帧。
3. 每位守关者的剑谱展开三折（`choicePositions`）；一位守关者的剑式更多时，`offeredForms` 从行程种子决定的位置起连续发三式，所以续读的存档看到的是同一手剑谱。每折按剑路列出当前设备的按法（`formButtons`）。
4. `tests/forms.test.ts` 为每一行生成一个测试，经真实规则测出效果，新加的行会被自动检查；新的效果种类要在读取处和该测试的 `measure` 中写代码。`art.test.ts` 要求图片槽和文件都在。在 `plan.json` 中调高 `swordForms`，并把图片加进设计文档的美术清单。

### 调整弹反窗口、架势与处决

1. 弹反在 `duelRules` 中：`parryWindow`（接触前 8 帧内的新按下）、`parryStun`（守关者被停住多久）、`parryPosture`、`riposteWindow` 和 `riposteDamage`，以及 `parryQi`。格挡本身的数值在 `playerStats` 中：`blockCost`、`guardRelease`、`guardArc`、`guardBreak`，`duelRules` 中另有 `guardBreakDamageFactor`。`guardCue` 和蓄力的第三声都跟随 `parryWindow`。
2. 架势：每位守关者的上限是 `bosses.posture`；每一剑加上它的 `playerMoves.posture`；`breakWindow` 是破势后跪地多久，`standPostureFactor` 是起身时的架势，`postureDecayDelay` 和 `postureDecayPerSecond` 决定怎样回落。
3. 处决是 `playerMoves` 的 `execution` 行：`range`（2.7 米）、`windup`（30，所以落刀在第 31 帧）、`active` 1、`recovery` 56（共 87 帧）。无论时序怎样改，`cutFrame` 都让美术分镜对准落刀。
4. 表现在滑杆里：`parryHoldSeconds` 和 `parryTimeScale` 控制时间几乎停住的那一刻，`repeatParryHoldSeconds` 控制自动试玩中之后的弹反，`cutFocusRadius` 控制处决的模糊。
5. `parry.test.ts`、`posture.test.ts`、`execution.test.ts`、`defense.test.ts` 和 `duel-moments.test.ts` 钉住了现有数值（0–7 帧窗口、32 和 44 帧、架势 32/64/72、起身后 29、第 31 帧和第 87 帧）；有意修改时要同时更新它们、设计文档「验收」表和平衡。

### 修改玩家属性

1. 剑客就是那一行 `playerStats`（见「规则行」）；他的出招是 `playerMoves` 各行，回气和关间保留的气在 `duelRules` 中。
2. 存档带着上限：生命、体力或守关者的生命、架势上限与表格不符时，`restore` 会拒收存档，标题随之提供新的行程。发布后再改这些数值，之前的行程都会重新开始。
3. 测试钉住了现有数值：`stamina.test.ts`（闪步 100 → 82，半秒回 12）、`defense.test.ts`（格挡耗 14，闪步第 3/4/14/15 帧）、`footwork.test.ts`（4.6 米/秒）、`swordplay.test.ts`（轻轻重共 43 伤、耗体 38）、`ultimate.test.ts`；改完再重跑平衡。

### 调整难度并用平衡测试验证

1. 可调的是守关者的 `hp`、`posture`、`damageFactor`、`windupOffset` 和 `preferred`，阶段的 `thinkFrames` 和 `windupDelta`，招式的 `windup`、`damage`、`cooldown` 和 `weight`，水势的 `period` 和 `damage`，以及剑客的数值。例如最后一轮平衡加长了「收空网」和「归六声」的冷却（480 帧，其他独招为 300 帧），并下调了负钟君的生命与伤害。
2. 运行测试：Wing 在每个里程碑之后用 Node 的测试运行器运行它们；在本地，于模板文件夹中运行 `node --test tests/*.test.ts`，需要能直接运行 TypeScript 的 Node（这里是 Node 26）。设计文档给出了单独运行平衡的命令 `node --test tests/balance.test.ts`。
3. 两种策略各用种子 1–12 从空白存档走完整趟行程，每岸学一式，统计每趟的首次尝试（`tests/balance.test.ts` 的 `measureCampaign`）。熟练策略每帧调用 `chooseInput(s)`：它预输入连段、在最后一刻弹反，但从第二岸起可能看错陌生的招式（`readingRoll`）。新手策略每五帧判断一次，中间保持步向和格挡，等前一剑收回才按下一击。两者都走真实的 `step`。
4. 读两行 `balance`：`firstAttemptClears`、`wins` 和 `losses`，`combatMedianMinutes`（获胜各趟的规则时长），`estimatedJourneyMedianMinutes`（加上演出，以及按每秒四字建模的读者、每张卡三秒、每次地图操作 1.5 秒），按守关者统计的 `failures`，按岸统计的 `formSelections`，以及每个种子的结局、败在何处、各部分秒数、所学剑式，和气满、渡音、处决各发生几次。测试断言熟练通关 10–12 趟、新手 6–9 趟且熟练多于新手，交锋中位数 2.5–6.5 分钟，行程中位数 5–9 分钟；每趟获胜都至少一次蓄满气、放出渡音并完成处决；首岸三式各被选四次；熟练策略每一式都被选到过。
5. `slice` 一行单独打白茭埠十二次，断言十二胜、原地不动的剑客十二败、中位数 8–35 秒，并且有格挡和闪步。最后一个测试用完全熟练的 `chooseInput(s, true)` 逐一击败每位守关者，自动试玩从第三岸起也用这种读招。

### 替换模型、图片或声音

1. **模型**是 18 个没有文件的 `model3d` 槽：代码里的模型就是槽位的替身（`world.ts`、`scenery.ts` 和 `splitLake.ts` 中每次 `wing.slot3d` 调用的 `fallback`）。放进槽里的 `.glb` 或 `.gltf` 会替换它，并适配到调用给出的尺寸框中。七个角色（`hero` 和六个 `boss-` 槽）标为 `rig: true`，会收到带 `attack`、`hit`、`jump`、`idle` 和 `die` 的 `wing.act`；替换后的角色仍按自身朝向画出刀光拖尾（`world.ts:279`）。所有冰板和浮冰共用槽位 `ice-plate`，所有石岸共用 `shore`，每种定位物用自己的槽名。
2. 要在代码里改模型，编辑 `models.ts`、`guardians.ts` 或 `scenery.ts`；每个部件都用建模工具贴着另一个部件放（`.on`、`.beside`、`.sink`、`m.mirror`），角色的部件命名为 `关节/名称`，`rig.ts` 正是据此把部件分到各根骨骼上。建模工具的说明在 `kit/model3d.ts` 的开头。每次试玩后，Wing 会逐个部件检查每个模型，并把它们画在一张图上（`.wing/shots/6-models.png`），还会把每个角色的剪影从正面、左侧和背面叠到它的设定图上（`.wing/shots/7-sheets.png`）：游戏按设定图给模型上色，所以用代码重做的模型要守住设定图的轮廓；角色手持的东西标为 `.held()`，两者都不算它。
3. **图片**是 `wing.game.json` 和 `slots.json` 中的 44 个 `sprite2d` 槽，文件在 `assets/`：32 张 PNG 和 12 张 JPEG（不透明的 `front-wash`、`lake-chart`、`score-paper`、`fallen-water` 和 `thawed-hall`，以及七张模型设定图）。`installArt` 经 `wing.asset` 显示槽位文件，回退到 `slotFile`（`hudArt.ts`）给出的文件；图片改换格式时，要同时改这里、两份槽位文件和 `art.test.ts` 对回退路径的检查。由数据生成的系列：`portrait-<首领>`、每个剑式的 `art`、`key-<触屏键>`、`boss-<modelKind>-sheet`（连同 `hero-sheet`，即模型设定图：角色的正面、左侧和背面并排在浅灰底上，同高、脚底齐平，依 `assets/style.jpg` 和头像画成；`world.ts` 把每张交给 `paintFigure`）；固定的：`key-execute`、`key-art`、`front-wash`、`lake-chart`（它左上角的雪岭也为远山上色，见 `landscapePigment`）、`score-paper`、`fallen-water`、`thawed-hall`、`portrait-hero` 和 `icon`。`assets/style.jpg` 是绘制美术所依据的风格图，没有槽位使用它。
4. **音效**是 `soundCues` 的 46 个配方，用 `game.sfx.define` 定义；45 个 `audio_sfx` 槽列出它们（`sfx-surge` 同时包含 `surge` 和 `crest`），槽里放进文件就会替换合成音效。六段还声是各自槽位里的立体声 WAV 文件，由 `playEcho` 用网页的音频按剑式的音高播放；文件出错或 2.4 秒内没有开始播放时，改用同名配方。
5. **配乐**由引擎生成：`score` 用 `game.music.play` 播放 `music` 行的心情、种子、速度和强度。五个 `audio_bgm` 槽（`theme-bgm`、`duel-bgm`、`flood-bgm`、`fall-bgm`、`return-bgm`）中任一个放进录音，就会贯穿所有场景播放。
6. **语音**是两个 `audio_voice` 槽 `voice-hero-shore` 和 `voice-hero-home`，经 `wing.say` 说出并显示字幕。

### 新增按键绑定

1. 键盘和手柄按键在 `poll`（`controls.ts:358–397`）中读取：`j`/`pad:x` 轻击，`k`/`pad:y` 重斩，`space`/`pad:b` 闪步，`u` 和 `pad:r1` 渡音，按住 `l`/`pad:l1` 格挡；移动是 `game.keys.axis()`，环视是 `game.keys.look()`。把新键加进相应的 `pressed` 或 `down` 调用，以及旁边的设备判断。暂停是 `scenes/arena.ts:24` 和 `:77` 的 `escape`/`pad:start`；菜单的按键在 `scenes/screens.ts`。
2. 游戏在好几处写出按法，要保持一致：`formButtons`（`actionBindings.ts:42–59`，J/K/L 和 X/Y/LB）、`hud.ts:151–155` 的提示、写有按键的 `strings` 行（`sideDodgeKeys`、`exitDodgeKeys`、`sideDodgePad`、`exitDodgePad`、`artKey`、`artPad`、`closeWithKeys`、`stepKeyboard`、`stepGamepad`）、`wing.project.json` 和 `wing.game.json` 中的 `controls`，以及设计文档的操作表。
3. 触屏键是 `touchButtons` 各行：`x` 和 `y` 从 960×540 舞台的右下角量起，并跟随安全区，`r` 是半径（按键不会小于 Wing 的次要按钮高度），`text` 指向一行 `strings`，每个键都有一张 `key-<id>` 图片。四个动作是 `controls.ts` 中的 `Action` 类型；第五个动作要在那里写代码，在 `CombatInput`（`duelInput.ts`）中加一个字段，并写它的规则。渡音的上划距离是 `inputFeel.swipeDistance`。
4. `actionBindings.test.ts`、`input-guide.test.ts` 和 `interface.test.ts` 检查各设备的提示，以及四个键始终能各自点到。

## 质量标准

**规则测试。** `tests/` 中有 31 个测试文件、149 个测试和辅助文件 `tests/fixture.ts`。测试导入规则模块和数据，另有几个不加载引擎值的画面辅助模块。在当前版本，用 Wing 的运行器在 Node 26 下 149 个测试全部通过。

| 文件 | 测试数 | 覆盖内容 |
| --- | ---: | --- |
| `actionBindings.test.ts` | 7 | 三种设备上侧闪提示随锁敌镜头转向；双点渡第二拍与末响落环的提示；U、RB 和上划在 99 与 100 气时的结果；剑谱按设备列出按法；收势提示按射程选轻击或重斩 |
| `art.test.ts` | 2 | 渡口、守关者、按键和十八式所需的每张图都有槽位和文件；每个图片槽的回退路径就是它自己的文件 |
| `balance.test.ts` | 4 | 白茭埠十二个种子（输出 `slice`）；首岸经过弹反、回剑、破势、起身、沉湖、双点渡，夺回第一声；两种策略各走整趟（输出两行 `balance`）；单独击败每位守关者 |
| `cable-court.test.ts` | 8 | 收空网穿过守势、第 79 帧回扫；倒盏雨三圈同轴、缝中安全、读档不重投；走进缝中和在缝中的引导；读档后解扣与牵梢；弹反中盏截断其余两盏 |
| `campaign.test.ts` | 2 | 六胜六份、每份三式只取一式、关间保留 40 气；夺回首声的快照续到待选剑谱 |
| `charge.test.ts` | 1 | 六岸两相的每次蓄力都只敲三下，第三下落在弹反窗口内 |
| `content.test.ts` | 2 | `plan.json` 计数与表格一致、滑杆用默认值；新增的行能接续剑路、进入第二阶段招池和三折剑谱 |
| `crossmark.test.ts` | 3 | 错刻第 36、62 帧出喙、相交 35°；两岸连续并在领谱前后存档；第二刺中途续行 |
| `defense.test.ts` | 7 | `defenseCount`；格挡耗 14，体力不足时扣 7 血并僵直 28 帧；闪步第 3/4/14/15 帧；松防 12 帧后再起防；按住的格挡不弹反；双钩穿过格挡；身后来的飞弹 |
| `duel-moments.test.ts` | 1 | 六位守关者：接触帧上弹反与破势、处决、一次沉湖和一次出水 |
| `eaves-hall.test.ts` | 3 | 错檐第 39、67 帧；十二个种子带齐六式归岸，重试和试剑沿用种子；归六声的三种形状与 52 帧空当 |
| `echoes.test.ts` | 2 | 六段带回的声音按顺序各响一次；归岸台词等钟声结束 |
| `execution.test.ts` | 4 | 持防弹反后第 31 帧处决；2.7 米、优先级、87 帧；2.71 米及其他不能处决的情形；致命一刀后保持倒地 |
| `flood.test.ts` | 5 | 预警 48 帧、实浪 24 帧，伤 8、推 0.5 米；两岸每 300 帧交替；闪步穿过浪峰；每岸的形状；致命的浪作为败因 |
| `footwork.test.ts` | 2 | 斜走与直走同速、减速、场边；椭圆和矩形边界与推挤 |
| `forms.test.ts` | 22 | 18 式逐一经真实规则验证；新增一行剑式；两式相加；挑芯的提示及其记录 |
| `input-guide.test.ts` | 11 | 面对横扫、蓄力、突刺、双点渡、水势和低体力时点亮的主操作与摇杆箭头；设备判断 |
| `interface.test.ts` | 3 | 横屏字号的 CSS 像素；岸标标签和四个键各自可点；折行不超出宽度，中文行首不落句读，末行不只剩一两个字 |
| `journey.test.ts` | 8 | 种子 1–12 轮换；从暂停保存；试剑保留结局；胜关、领谱和渡湖时保存失败；岸印未写入时暂停菜单唯一的回程；两段生命都打完才盖岸印；同时倒下判负 |
| `keeper.test.ts` | 15 | 教学横扫；每类招形的区域和时序；择招、付体和冷却；飞弹；双点渡的分拍、弹反与续行；42 招都能抽到 |
| `media.test.ts` | 2 | 每个图片槽都是可解码的 PNG 或 JPEG；六段还声为 44.1 kHz 立体声 WAV，铜钟超过两秒 |
| `parry.test.ts` | 5 | 回剑条在 32 和 44 帧内收短；第 0、7 帧弹反，第 8 帧普通格挡；按住或松开格挡都能回剑；窗口边界；一次按下不能弹反两次 |
| `phase.test.ts` | 2 | 半血门槛和沉湖清掉的东西；96 帧内静止，水下存档 |
| `posture.test.ts` | 4 | 32、64、72 与破势；150 帧后回落；跪地 150 帧、起身 29；续行后的持防 |
| `preview.test.ts` | 3 | 试玩时钟在 6、15、60 Hz 下：18 秒内走完整趟并看到三个时刻；后面各岸仍按输入结算；暂停时没有输入 |
| `save.test.ts` | 3 | 在起招时保存、从标题续行、之后 60 帧完全一致；续读的对决逐帧一致；损坏的存档被拒收 |
| `sightlines.test.ts` | 6 | 桌面与手机上钟殿的镜头；844×390 上的 HUD；挡住闪步落点的验水柱会淡出 |
| `stamina.test.ts` | 3 | 100 → 82、30 帧、半秒回 12、低于 18 拒绝；正确的拒绝原因；持防时回体减半 |
| `swordplay.test.ts` | 7 | 重斩的出剑方向；轻轻重共 43 伤、耗体 38；重斩中不能格挡；四条剑路各自付体、只中一次 |
| `tracking.test.ts` | 1 | 统计在真实的时刻记录，从不重复 |
| `ultimate.test.ts` | 2 | 99 与 100 气，第 11 帧 36 伤、26 架势，前 16 帧无敌；与闪步和格挡的优先级 |

**平衡。** 当前版本由 `tests/balance.test.ts` 输出，用 Wing 的运行器运行：

| 目标（`design.md`「验收」） | 断言 | 输出 |
| --- | --- | --- |
| 12 趟行程的首试通关数 | 熟练 10–12，新手 6–9，熟练多于新手 | 熟练 11（在盏庭败一次），新手 7（在沉缆洲、盏庭、双檐廊各败一次，在空腹钟殿败两次） |
| 获胜行程的规则时长 | 中位数 2.5–6.5 分钟 | 熟练 2.60，新手 3.14 |
| 含演出与阅读的估计行程时长 | 中位数 5–9 分钟 | 熟练 5.16，新手 5.73 |
| 所选剑式 | 首岸三式各被选四次；熟练策略每一式至少一次 | 熟练在前三岸为 4/4/4，后三岸为 3–4 |
| 单打白茭埠（`slice`） | 12 胜，原地不动 12 败，中位数 8–35 秒 | 12 与 12，中位数 16.4 秒（14.1–18.8），格挡 6 次、闪步 22 次 |

**Wing 的检查。** 由 Wing 于 2026-12-08 在本版本上测得：

| 检查 | 结果 |
| --- | --- |
| 规则测试 | 31 个文件中 149 个通过 |
| 上线准备 | 17 项中 17 项 |
| 系统运转 | 自动试玩中看到 14 个系统中的 14 个在运转：锁敌步法、轻重剑路、体力调息、格挡与闪避、守关者择招、完美弹反、架势与破防、破势处决、沉湖换相、裂冰水势、蓄气渡音、三折习剑、六关还声、行程续接 |
| 自动试玩 | 约 27 秒，打到结局，没有报错 |
| 美术 | 试玩中出现的 9 个美术槽都显示了图片或模型；检查了 12 个模型，没有问题 |
| 画面 | 走过 6 个画面，每个都层次清楚；Esc 能暂停；切到英文后没有残留中文；有存档时标题提供「续行」；读屏软件能按到 24 个控件 |
| 手机 | 844×390 横屏视口在处理器慢 4 倍时每秒 60 帧 |
| 平衡模拟 | 熟练策略 12 趟胜 11 趟，新手 12 趟胜 7 趟；交锋时长中位数 2.6 和 3.14 分钟；估计行程中位数 5.16 和 5.73 分钟 |
| 类型 | 引擎类型检查通过 |

**基础。**

| 项目 | 游戏中的做法 |
| --- | --- |
| 双语 | `strings`（132 行）、内容行上的中英成对列、两种语言的署名、`release.json`；语言在 Wing 的设置中切换，并重载画面 |
| 标题 | 渡口本身，实时运行；「踏上冰面」或「续行」、「渡湖图」「三折剑谱」「设置」「制作人员」，以及需要确认的「重新启程」 |
| 暂停 | `wingPlay3d` 的 `pauseButton`、Esc 和 Start；经 `wing.pause.items` 提供「保存并回渡口」或「离开试剑」，以及「渡湖图」 |
| 存档 | `wing.progress.configure` 版本 1；在行程的每个关口和对决的关键时刻保存完整状态；读档时逐项校验；续读的对决逐帧一致；保存失败时会说明并让玩家留在原处 |
| 界面 | `theme` 经 `wing.ui.theme`，并按实际屏幕调大；Wing 的面板按主题重排；每个画面一个主操作；按键会说明为什么不能动作 |
| 手机 | 960×540 横屏；摇杆和四个键可以同时按住，点击区固定且至少 44 个 CSS 像素，小屏上用紧凑的 HUD |
| 读屏 | 每个按钮、岸标标签和触屏键都是带名称的 `wing.ui.button`；剑客、守关者和冰面都有标记（`wing.tag`） |
| 新手 | 第一位守关者的教学横扫；每次只点亮一个动作，由距离、体力、冷却和来招决定；提示使用最近所用设备的按法 |
| 音乐与音效 | 五首生成的配乐各有一个槽位，46 个合成音效（45 个槽位），六段器物还声，两句带字幕的语音 |
| 减少动态 | 减少动态效果时：弧线静止、无火花，无拖尾、震屏和命中停顿，浪更小，处决用固定机位、碎冰更少 |
| 署名 | `credits` 表用两种语言写明 AI 和引擎；创作者可换成自己的名字 |
| 商店页 | `release.json`：版本 1.0.0，每种语言的名称、简介、描述和六个关键词；`icon` 槽 |
| 统计 | 见下表 |

| 节点 | 时机 | 位置 |
| --- | --- | --- |
| `level_start` | 新行程、下一岸、重试 | `journey.ts` 的 `begin`、`fightNext`、`retry` |
| `level_win`、`level_lose` | 一场对决胜或负（试剑时为 `practice_result`） | `journey.ts` 的 `trackBattleResult`，由 `scenes/arena.ts` 调用 |
| `tutorial_step` | 首岸第一次格挡、闪步或弹反（`first_defense`）；第一次习得剑式（`first_form`） | `noteFirstDefense`、`learnAndSave` |
| `tutorial_complete` | 第一次习得剑式 | `learnAndSave` |
| `upgrade` | 每次习得剑式 | `learnAndSave` |

每个节点都带 `level`（岸标序号）、`boss`、`seconds` 和 `score`（已过的岸数）；`upgrade` 另带 `form` 和 `forms`。`wing.emitEvent` 发出 `hit`（剑锋命中、受击、弹反、处决、浪击）、`miss`、`milestone`（渡音、破势、冰裂与守关者出水、胜关）、`fail` 和 `win`。

## 用到的引擎功能

| API | 用途 | 位置 |
| --- | --- | --- |
| `defineModel`（Wing 的建模工具）、`Bone3D`、`Mesh3D` | 用建模工具搭出带骨骼关节的角色和首领：剑客、篙衣和另外五位守关者都是由命名部件（`关节/名称`）组成的建模模型；`makeFighter` 读取同一组部件，把它们作为网格挂在一棵由髋、脊柱、头、肩、肘、手、大腿、小腿组成的 `Bone3D` 树上，并按物种加上颈节、两只钳口或钟轭；每个角色槽都标为 `rig: true` | `src/models.ts:18–156`；`src/guardians.ts:6–23`、`:177–180`；`src/rig.ts:58–66`、`:83–118`、`:128–169`；`src/world.ts:127`、`:131` |
| `AnimationMixer3D`、`createAnimationStateMachine3D`、`createAnimationClip3D` | 动画状态机：41 个姿势（待机、行走、各种出剑、格挡、闪步、受击、各招形的起手与出招、跪地、起身、被弹反、下沉、出水、处决的拔刀与落刀、断身、倒地）作为由关节旋转和根节点下沉组成的片段；`apply` 带短暂过渡切换状态，并按模拟时间推进；同时调用 `wing.act`，替换后的模型也能响应 | `src/rig.ts:14–56`、`:170–195`；`src/world.ts:39–46`、`:69–98`、`:255–269`、`:197`、`:208–253` |
| `createTrail3D` | 刀光拖尾：两条挂在场景根上的拖尾，每帧取各自骨架刃尖的世界坐标（双檐侍的第二袖取袖尖），留弧期间放慢；第三条跟着飞弹 | `src/world.ts:138`、`:271–282`；`src/rig.ts:163–169`；`src/guardianSigns.ts:119` |
| `ParticleEmitter3D` | 弹反火花：在两刃接触处以世界坐标迸出 24 颗加色铜星；守关者出水时的水珠 | `src/riposteIce.ts:52–55`、`:77–78`、`:111`；`src/surgingWater.ts:99–101`、`:129–131` |
| `createWater3D` 及其 `reflection` | 水面与倒影：冰板下方和之间一片 115 米的水面，崩冰时浪幅升高；它的反射纹理也按 `iceReflection` 的强度映到冰板上；镜像每 0.26 秒重绘一次（裂湖或处决期间为 0.10 秒），不包括画在冰面上的墨迹 | `src/world.ts:114–118`、`:142`、`:298–305`；`src/splitLake.ts:59–65`、`:150–151` |
| 带 `cascades` 的 `game.sun.shadow` | 层叠阴影：低角度暖色日光的两级阴影，贴图 1024 像素，覆盖 32 米；每个角色网格都投射并接收阴影；离开时恢复设置 | `src/world.ts:103–106`、`:313–314`；`src/rig.ts:147` |
| `renderer.postProcess`（`bloom`、`dof`） | 泛光阈值 0.92、强度为 `bladeGlow`，只让刀刃和水线溢光；处决期间的景深，焦点在双人与刃口之间，模糊 5.8 像素；建模工具的 `worldLook` 调色（饱和度、对比度、暗角） | `src/world.ts:107–110`、`:153`；`src/executionView.ts:24–27`、`:64–69` |
| 锁定目标的跟随镜头 | `lockCamera` 在极坐标中以 `followDamping` 跟随双人中点，距离随间距和守关者的跳劈增大，在沉湖、水势和折尺鹭第二阶段时拉远；钟殿中选一个能看到执槌手和双人的方位；玩家拖动或右摇杆偏转偏角与俯角，松开后回正；处决时由侧拍接管 | `src/lockCamera.ts:12–57`、`:65–104`；`src/world.ts:144`、`:288–295`；`src/controls.ts:385–394`；`src/executionView.ts:35–63` |
| `game.hitStop`、`game.shake`、`game.burst`、`game.flash`、`g.timeScale` | 命中停顿、闪白与震屏：命中时 0.035 或 0.065 秒停顿和 0.105 秒震屏，按接触种类着色的碎屑，受击一方 0.08 秒的白色自发光闪白，裂湖震屏，弹反时时间几乎停住，胜负结果和首次横扫接触时的闪屏 | `src/world.ts:210`、`:236–249`；`src/rig.ts:199–202`；`src/scenes/arena.ts:33`、`:110–115`；`src/hud.ts:325` |
| `game.sfx`、`game.music`、`wing.say`、网页的 `Audio` | 音频：由 `soundCues` 定义的 46 个配方，随规则事件播放，各拍按顺序升高音高；各场景由引擎生成的配乐；六段还声 WAV 按末式的音高播放，以配方为回退，在听钟页上每隔 0.85 秒响一声；两句语音 | `src/audio.ts:5–91`；`src/scenes/arena.ts:27`、`:55`、`:118–153`；`src/scenes/screens.ts:363–371`、`:449`、`:465–471` |
| `InstancedMesh3D` | 处决的 96 片碎冰一次绘制 | `src/executionView.ts:18`、`:77–91` |
| `createGeometry3D`、`createUnlitMaterial3D`、`createStandardMaterial3D`、`Texture3D` | 冰面墨带、天空与远山、浪、接地影、在画布上绘制的木刻版纹理 | `src/lakeInk.ts:28`；`src/lake.ts`；`src/surgingWater.ts`；`src/swordLight.ts`；`src/woodcut.ts` |
| `game.look`、`game.lamp` | 场景的光照和雾；定位物处的暖灯，跟随双方持兵手的铜光和兵器光，弹反的闪光 | `src/world.ts:104`、`:134–135`、`:185–190`；`src/scenery.ts:144`；`src/riposteIce.ts:64` |
| `wingPlay3d`（`@egret/wing/runtime`） | 舞台、背景、暂停键、`setup`、`update` | `src/main.ts:13–42` |
| `wing.scenes` | 六个画面，标题带 `front` 及其 `resume` | `src/scenes/screens.ts`、`src/scenes/arena.ts`、`src/journey.ts` |
| `wing.slot3d`、`wing.act`、`wing.tag`、`wing.asset` | 可替换的模型、片段、带名称的物体、可替换的图片和声音 | `world.ts`、`scenery.ts`、`splitLake.ts`、`hudArt.ts`、`audio.ts`、`controls.ts` |
| `wing.table`、`wing.tune` | 表格与滑杆 | `data.ts`、`tuning.ts` |
| `wing.text`、`wing.language` | 双语 | 各处 |
| `wing.progress` | 带版本的存档 | `main.ts`、`journey.ts`、`scenes/screens.ts` |
| `wing.ui.theme`、`wing.ui.button`、`wing.ui.toast`、`wing.ui.tokens`、`game.show`、`game.confirm` | 设计令牌、按角色区分的按钮、原因提示、按主题重排的 Wing 面板和确认框 | `main.ts`、`presentation.ts`、`controls.ts`、`shellLayout.ts`、各画面 |
| `wing.pause`、`wing.settings`、`wing.credits` | 暂停菜单项、标题上的设置和制作人员、减少动态 | `journey.ts`、`scenes/`、`world.ts` |
| `wing.commercial.track`、`wing.emitEvent`、`wing.state`、`wing.autoplay` | 统计、事件、逐帧状态、自动试玩 | `journey.ts`、`scenes/arena.ts`、`main.ts`、`autoplay.ts` |
| `game.keys`、`game.browser.pointer`、`game.hints`、`game.safe` | 键盘与手柄、多点触控、按键提示、安全区 | `controls.ts`、`hud.ts` |
| `game.tween`、`game.reducedMotion` | 动效、减少动态 | 各画面、`world.ts`、`controls.ts` |

## 制作过程

《冰下还声》在 Egret Wing 工作室中由 AI 智能体制作，即在本机运行的 OpenAI Codex CLI（见 `wing.project.json` 的 `synthesizedBy`），使用模型 gpt-6.2-astra。它依据一份第一方需求说明（保存在 `wing.project.json` 的 `brief` 字段），基于 Egret Engine 7（`engineVersion` 为 7.0.6）和 `action3d` 骨架。智能体用中文编写了设计文档（`design.zh-CN.md`，`design.md` 为其英文版）和八个里程碑的计划（`plan.json`），并把八个里程碑全部建成（在 `wing.project.json` 中均已标记完成）。2026-12-07，本机的 Codex 沙箱被重新配置，提升权限模式失效，构建在第四个里程碑之后中止；其余四个里程碑于 2026-12-08 在 Codex 的非提升沙箱中建成，每次「继续搭建」请求建一个里程碑。在那个沙箱里，智能体自己的浏览器无法启动；Wing 此后在沙箱之外借给智能体一个无头浏览器，最后一轮用的就是它。之后同一个智能体在 Wing 工作室中做了几轮打磨，各轮需求均由 Claude Code（Anthropic）撰写：按模板标准整理；界面层级；以及根据 Claude Code 的独立复核所做的最终一致性检查，它把格挡和闪步计入 `defenseCount`，让试玩能看到它们；软化两位守关者的独招和一位守关者，把新手策略的胜率从 12 趟胜 4 趟提高到胜 7 趟；去掉了这款从未发布的游戏中的一段存档迁移；改掉了两个与其他游戏名称相近的守关者英文名；删去了设计文档中缺乏依据的说法并更正了其中的数字；把一个没有被运行的测试文件改名，使它得以运行；并把写死在代码里的守关者数值移入表格。Wing 的试玩截图在 `.wing/shots/`。代码、设计、测试、商店页和图片均由智能体完成，图片由它在 Wing 工作室中绘制，模型用 Wing 的建模工具在代码中搭成；音乐和音效由引擎按智能体编写的表格和代码合成，六段器物还声另以 WAV 文件随附在 `assets/` 中。Claude Code 把风格图压缩成 JPEG（`assets/style.jpg`，并相应修改了设计文档中的引用），并撰写了本导读和设计文档的英文版。发布前，Claude Code 复审了模板并修正了复审发现的问题，其中包括渡口上显示了对决的触屏按键、同一事物在各画面叫法不一，以及英文溢出 HUD；它还在不重画的前提下，对智能体的十四张图片做了裁切、缩小或重新编码。代码、美术和文字与 Egret Wing 的其余部分一样，采用 Apache-2.0 许可。
