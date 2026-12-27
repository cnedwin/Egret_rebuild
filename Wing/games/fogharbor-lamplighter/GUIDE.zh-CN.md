# 雾港借火人 · Egret Wing 模板

## 借火引渡

白鹭从岑灯的提灯飞向码头铜印。新航次从提灯处拖动，进场不必抬手就能继续走位。接住盐星，再走到未亮的航标旁，借火点灯就能护身 1.6 秒，经验照拿。一次只能带一粒火种。点亮第三盏时，渡船穿雾而过，护身时间延长到 4.8 秒。续航时，已点亮的航标仍然亮着。

## 码头操作

点「出航」，或在没有续航记录时从左侧拖动。按 WASD、方向键或拖动走位，靠近盐蛾看提灯引雷。进修灯营地的名册，点岑灯可看约 2.3 秒动作。支持全屏的独立触屏页会在没有「新航次」按钮时提供横屏入口。

开场、折尺雾堤和岑灯的立绘分别对应 `front-pier`、`bank-floor` 和 `hero-cen`。内置岑灯在战场使用分层二维关节，交替屈膝，带动披风、线盘和提灯。替换立绘后使用创作者的图片与原有动作。其余两位角色保留原有演出。

战场按每秒 30 次结算。关节在显示帧之间按真实步距插值。雾、斜光、脚下水纹与近景雨丝分层绘制，命中火花来自实际命中事件。普通接触顿帧为 18 毫秒，间隔超过 420 毫秒。减弱动态效果时关闭这组顿帧、火花和雨雾漂移。

六段循环均据传统海歌《Drunken Sailor》的[1921 年公版谱](https://www.gutenberg.org/files/20774/20774-h/20774-h.htm)重新编配并渲染。原谱见 R. R. Terry 编订的《The Shanty Book》第一册第 14 曲，第 30–31 页。未采样现代录音。

《雾港借火人》（Fogharbor Lamplighter）是一款横屏割草幸存者游戏。海雾吞掉了港口的钟声，末班渡船上的人只能数灯。玩家背着港里最后一盏活灯走上退潮露出的海床，在十分钟里把越聚越多的雾群引开。借火人只管走位，兵器自己出手。被击败的敌人掉落盐星，每升一级就在三张图纸里挑一张：新兵器、已持兵器的下一级、被动配件或补给。兵器升到顶级并配上对应的被动，就会进化成超武。每两分钟来一名精英，09:00 无声钟鲸浮出，到 10:00 只有灯还亮着、钟鲸也已倒下，渡船才会靠岸。航次里拾到的港币带回灯棚，可以买永久强化、雇另外两名借火人、开通第二座港。按文件清点：3 名借火人，2 座港各 5 处地标，5 圈海床，10 波各一分钟，6 种普通敌人、4 名精英和 1 个首领，7 次环潮各 240 个阵位，8 件兵器各 5 级，8 件被动各 3 级，8 种超武，3 种补给，6 种拾取物，8 个营地工位各 5 级，20 张内容表，以及 `plan.json` 中的 17 个系统。舞台为 960×540 横屏，长屏手机和平板会看到更多海面，没有黑边。支持键盘、手柄、触屏和鼠标。

## 高光时刻

`wing.project.json` 的 `wow` 字段写了两个瞬间，自动试玩里两个都能看到。

- **进化。** 顶级兵器遇上配对被动时，战斗放慢，镜头推近，两件器具的图样合拢成一枚铜印；镜头拉回时，超武的第一击化作一道潮压扫过整个画面。
- **大放电与星河。** 屏上有两百个以上的雾群时，蓄满的「万灯通电」（Harbor Grid）或「满港回声」（Harbor Echo）把整片敌阵一扫而空，所有经验石沿着弯曲的亮线流向灯芯。

| 环节 | 位置与时机 |
| --- | --- |
| 配方 | `src/evolutions.ts` 的 `checkRecipes`，兵器升到顶级或配对被动拿到第一级时由 `chooseCard` 调用，先后顺序不限。兵器进入 `evolutionQueue`，它尚在飞行的弹体随即移除 |
| 开场 | 下一个逻辑步由 `beginPresentation` 打开 `evolutionScene`。`evolutionStart` 事件播放 `fuse` 音效和借火人的 `-fuse` 台词，让角色 `cheer`，并上报 `weapon_evolved` |
| 放慢 | 演出期间，`src/rules.ts` 的 `tick` 把战斗时间乘以 `evolutionSlow`（0.18）；演出本身按显示时间走到 `evolutionEnd`（1.45 秒） |
| 镜头 | `evolutionCamera`：在 `evolutionZoomAt`（0.32 秒）内缓推到 `evolutionZoom`（1.28 倍），停住，再在 `evolutionReleaseAt`（0.70 秒）前的 0.24 秒内缓缓拉回。`scenes/evolutionView.ts` 让借火人保持在铜印下方 |
| 铜印 | `makeEvolutionView`：`evolve-print` 底稿压暗画面，兵器和被动的图片滑拢并摆正（0.04～0.38 秒），`super-` 铜印淡入（0.29～0.43 秒），横幅写出超武名和配方（例如「引雷梭 V × 铜辫」），借火人的台词作为字幕。首击前最后 0.18 秒，`src/music.ts` 把音乐文件静音 |
| 首击 | 0.70 秒时 `advanceEvolution` 放出一道潮压：视野内所有活动敌人（波形类兵器只算镜头中心 `pressureRadius` 即 600 以内的）各受 `firstDamage`（220），精英和钟鲸各受 `strongDamage`（90），在 `chargeSweep`（0.35 秒）内依次结算。随后 `releaseEvolvedFirst` 放出超武自己的第一次攻击 |
| 保护 | 演出期间 `receiveHits` 不造成伤害，招式和飞弹照常推进 |
| 蓄能 | 「万灯通电」和「满港回声」的 `chargeSeconds` 为 18。自首击起按战斗秒蓄能，蓄满后等到视野内活动普通敌达到 `chargeThreshold`（200），或有精英、钟鲸进入 `chargeStrongRange`（100）以内才放电 |
| 起手 | `chargeWindup`（0.30 秒）：借火人周围扩出一圈金环，最多 32 个真实目标头顶出现小标记，阵列的通路仍看得清 |
| 扫过 | `targets`：链式兵器从借火人出发，每次接力到最近的下一个视野内活动敌人，同距按编号；其余兵器从镜头中心由近及远。普通敌各 220，强敌各 90，0.35 秒内扫完；同时播放 `discharge` 音效，轻震并淡淡一闪。`scenes/dischargeTrace.ts` 把整张电网画成一个网格，旧分枝渐暗，最后一击后 0.20 秒淡出 |
| 星河 | `release` 启动一次 `galaxy`。本次放电掉落的经验和视野内已在地上的盐星都获得 `flight`（`markStar`）：在 `galaxySeconds`（1.4 秒）剩余的时间内错落抵达，沿一条向两侧交替弯出、最多 68 单位的平滑曲线飞行（`flyStar`），到达时入账。`scenes/starRiver.ts` 为每颗星画一团光，最多画 66 条拖尾；最后一颗落下时响起 `star-land` |
| 选牌等待 | `blocksDraft`：演出、放电和星河结束前不弹升级卡，盐星先入账再选牌 |
| 上报 | `evolvedWeapons` 和 `bestDischargeKills` 经 `wing.state` 每帧上报 |

平衡测试里，种子 1 在 122.66 秒进化，第一次环潮在 199.13 秒出现 200 个以上活动敌人，第一次 200 杀以上的放电在 199.80 秒扫完，击退 230 个。

**减少动态效果。** `game.reducedMotion` 打开时（来自 Wing 的「减少晃动和闪光」或系统的减少动态效果偏好），镜头不动，铜印和名字直接出现、不铺压暗底稿，放电电网、扫过的光环、飞星的光晕与拖尾、击杀数字都不再绘制。起手金环和目标标记保留，战斗规则完全相同。

**自动试玩。** Wing 自行游玩（`wing.autoplay`）时，`src/autoplay.ts` 的 `voyagePlaybackSpeed` 让第一次进化、第一次 200 杀以上的放电及其星河以正常速度播放，第一次环潮到来时放慢到两倍速；`followDischarge` 会在那次放电开始扫过的那一帧停下追帧。自动试玩的第一航用种子 40（`runRules.tourSeed`）。

## 试玩与克隆

横屏时，点右侧的「出航」。到海床上，从屏幕最左侧开始拖动，抬手看岑灯是否停下。再一次推杆时，试着用另一只手点暂停。

| 操作 | 触屏或鼠标 | 键盘 | 手柄 |
| --- | --- | --- | --- |
| 走位 | 在左半屏落指拖动（浮动摇杆，半径 48，死区 12%）；鼠标按住拖动亦可 | WASD 或方向键 | 左摇杆或十字键 |
| 攻击 | 自动 | | |
| 选图纸 | 点一张卡，再按「领取图纸」 | 1、2、3 直接领取；左右键（A/D）移动；回车或空格领取 | 十字键、A |
| 复活或结算 | 「观看视频复活」或「直接结算」 | 1 观看，2 结算；方向键切换；回车 | 十字键、A |
| 菜单 | 点按 | 方向键、WASD 或 Tab 移动焦点；回车或空格 | 十字键、A；在灯棚和名册、海图页按 B 返回 |
| 暂停 | 右上角按钮 | Esc | Start |

标题画面里借火人已经站在栈板上。没有存档时，第一次按方向、推摇杆，或从左侧按钮上方开始拖动，就直接出航，同一根手指到了海床上继续当摇杆。有航次或存档时，「出航」会换成「继续航次」。底部有「修灯营地」「设置」和「制作人员」。已有航次或存档且没有待结算的小票时，还会出现「另开航次」。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」三个按钮。克隆会生成一个属于你的项目，模板本身保持不变。由于 `wing.project.json` 设置了 `"exampleOf": "survivors"`，当新游戏从 `survivors` 骨架起步时，Wing 会把本模板的 `src/`、`tests/`、`design.md`、`plan.json`、`tables.json`、`release.json` 和本导读交给智能体作为范例。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：在 960×540 上调用 `wingPlay`，加载数据，暂停菜单项「保存航次」，页面隐藏或暂停时存档，注册七个画面，每帧调用 `wing.state` |
| `src/stage.ts`、`src/random.ts` | `W`、`H`；`random`，航次的种子数列 |
| `src/catalog.ts` | `projectCatalog`：打包的表格与滑杆，来自导出包或 Wing 的 `boot.json` |
| `src/data.ts` | 表格类型、`loadData`（经 `wing.table` 读表、经 `wing.tune` 读滑杆，建立索引并校验引用）、`bindVoyage`、`weaponLevel`、`maxWeaponLevel`、`pairedItem`、`evolutionFor`、`supplyDescription` |
| `src/state.ts` | `Run`、`Career`、`GameState`；`snapshot`、`restore`（为旧存档补齐字段）、`migrateCareer`、`report` |
| `src/rules.ts` | `createVoyage`、`startRun`、`xpNeeded`，以及唯一的推进入口 `step`：按 1/30 秒逻辑步依次处理走位、强敌、出生、敌群、进化、兵器、受击、拾取、升级和终局 |
| `src/combat.ts` | 八种攻击方式、弹体及其扫掠命中、环灯、渔网、`evolvedProfile`、`releaseEvolvedFirst`、`fire` |
| `src/enemies.ts` | `makeFoe` 与 `recycleFoe`（敌人对象池）、六种普通敌行为、`resolvePosts`（地标碰撞）、`receiveHits` |
| `src/tides.ts` | `cameraCenter`、潮圈（`updateTide`）、波次与环潮（`spawnTide`、`fillFormation`）、`countVisible` |
| `src/spatial.ts` | 敌群索引：`buildIndex`、`reindexMove`、`nearby`、`queryFoes` |
| `src/encounters.ts` | 精英与钟鲸：登场、七种危险形状、`hazardContains`、`specialHit`、`defeatedStrong` |
| `src/evolutions.ts` | `checkRecipes`、进化演出、蓄能与潮压、星河（`markStar`、`flyStar`、`finishGalaxy`）、`evolutionCamera` |
| `src/drafting.ts` | `draft`（三个牌位）、`chooseCard`、`draftBatchSize`（多级积压时一次补给结清） |
| `src/loot.ts` | `dropExperience`（30、6、1）、`dropMoney`、`rollCoin`、掉落池与满额合并 |
| `src/stats.ts` | `campBonuses`、`runStats`（把角色天赋、被动和营地等级折算成本航数值） |
| `src/economy.ts`、`src/receipt.ts` | `closeVoyage`、`settleVoyage`、`receiptCareer`（每航只入账一次）；`passageReceipt`（三种结局和精英总数） |
| `src/workshop.ts`、`src/roster.ts` | `previewUpgrade`、`purchaseUpgrade`；`unlockContent`、`selectContent` |
| `src/rescue.ts`、`src/rescueSession.ts` | `grantRevive`、`declineRescue`；`rescueSession`（复活视频及其回调） |
| `src/session.ts` | 存档（`saveGame`、`launch`、`finishGame`、`buyAtCamp`、`outfit`、`takeDraftCard`）、读档（`loadSession`）、`goto`、统计上下文 |
| `src/autoplay.ts` | 自动试玩与平衡测试的决策：`steer`、`chooseAutoplayCard`、`autoplayRescue`、`voyagePlaybackSpeed`、`followDischarge` |
| `src/input.ts` | 按键、手柄和浮动摇杆（`bindStick`、`movement`） |
| `src/audio.ts`、`src/music.ts` | `prepareAudio`、`sfx`、`speakKeeper`；`playScore` 播放场景或全局槽 |
| `src/artSlot.ts`、`src/actorArt.ts` | 按美术组取图（`wing.asset`）和演员（`wing.slot2d`） |
| `src/scenes/screens.ts` | 注册 `title`、`replace`、`camp`、`roster`、`chart` 和 `end` |
| `src/scenes/field.ts` | 注册 `field`：固定步长循环、把事件变成声音和动作、绘制、自动试玩的速度 |
| `src/scenes/swarm.ts` | `makeSwarm` 与 `spriteSheetBatch`：合批绘制的敌群 |
| `src/shaders/` | 四个着色器：海水、受击、化雾、描边 |
| `src/scenes/lampShaders.ts` | 在标题页备好着色器，各画面从这里取 |
| `src/scenes/fieldHud.ts`、`draft.ts`、`rescueView.ts` | 仪表面板、灯具案板、续灯面板 |
| `src/scenes/evolutionView.ts`、`dischargeTrace.ts`、`starRiver.ts` | 铜印、放电电网、飞星 |
| `src/scenes/encounterView.ts`、`tideSignals.ts`、`shore.ts`、`weaponEffects.ts` | 精英、危险预兆和钟鲸血槽；入场裂纹、预警、小海图与播报；海床、边缘和地标；弹体、环灯、落点和渔网 |
| `src/scenes/workshop.ts`、`harborOffice.ts`、`receiptOutfit.ts` | 灯棚、借火人名册与港区海图、船票上的「下航整备」面板 |
| `src/scenes/softLight.ts` | 战斗里的光、影子和夜色：没有边的小图（`softSpot`、`nightfall`） |
| `src/scenes/view.ts`、`sight.ts` | 铺满窗口的背景（`backdrop`、`coverArt`）、贴着安全区的层（`edgeLayer`）、页首页脚的渐变；窗口看得见的海面范围（`sightOf`、`inSight`） |
| `src/scenes/harborUi.ts`、`damageFigures.ts`、`readings.ts` | 列表的一行、滚动条、提示条和突出数字的句子；战场上的伤害数字；一直在变的读数 |
| `src/scenes/paper.ts`、`shellViews.ts`、`gearArt.ts`、`effectTexture.ts` | 主题、文字、按钮与键盘导航；按舞台单位重排 Wing 的对话框；共用的装备图片；预先烘焙的特效纹理 |

`game.mjs` 只导入 `src/main.ts`。代码之外，`checks/` 存放一项素材检查、两项浏览器检查和一个帧率分析器（见「质量标准」）。下文的模块路径均从 `src/` 算起。

**画面。** `title`（带 `front`，不可暂停）通向 `field` 和 `camp` 灯棚，灯棚再通向 `roster` 名册和 `chart` 海图。航次未完时另开新航要先经过 `replace`：保留「继续航次」，新起点存不进去时提供「重试保存」。在 `field` 里，灯具案板、续灯面板和进化演出都是浮层；`main.ts` 把它们分别以 `draft`、`rescue`、`evolution` 的画面名报给 Wing。任何结局都进入 `end`，即航次收据。

**状态。** 一个 `GameState` 装着当前航次（`Run`：位置与速度、敌群、盐星与钱袋、弹体、所持兵器和被动及其冷却、在案的图纸、环潮、精英、进化演出、蓄能、潮压与星河、随机游标、钱包及其来源、救援）和生涯（余额、累计入库、营地等级、已开放与已选的借火人和港区、纪录、上一张结算）。`wing.progress` 以版本 8（0～7 的迁移）存入 `auto` 槽：出航前、每波开始和强敌登场时、每次选牌后、暂停时、页面隐藏时、救援时以及每次购买后。`finishGame` 先把船票写入单独的 `harborReceipt` 键，再写 `auto`，每个航次只入账一次。

**规则与表现。** 所有输入、自动试玩和测试都经由 `step(seconds, move)`、`chooseCard`、`grantRevive`、`declineRescue`、`purchaseUpgrade`、`unlockContent` 和 `selectContent`。`step` 返回事件，由 `field.ts` 转成声音、动作和特效。`src/` 顶层的模块除 `main.ts` 外只从引擎导入类型，测试可以直接加载。

**界面。** `scenes/paper.ts` 的 `harborTheme` 保存 `design.md` 界面一节的设计令牌，交给 `wing.ui.theme`；`fitShellViews` 用同一套令牌，按舞台单位重排 Wing 的设置、暂停和制作人员对话框。

| 令牌 | 值 |
| --- | --- |
| `primary` / `onPrimary` | `0xffc25c` / `0x0b2331` |
| `secondary` / `onSecondary` | `0x113642` / `0xfff2ce` |
| `danger` / `onDanger` | `0x994b3b` / `0xfff3dd` |
| `surface` / `onSurface` / `muted` | `0x0b2331` / `0xfff2ce` / `0xa7d5cf` |
| `font` | 大标题 50，标题 32，正文 22，注释 21 |
| `radius`、`height` | 6；主按钮 88，次要 76，文字 76 |

每个画面只有一个主操作：标题上是「出航」或「继续航次」，案板上是「领取图纸」，续灯面板上是「观看视频复活」，灯棚里是所选工位的「升级 · 价格」，名册和海图里是「雇用」「购图」或「编入下航」，收据上是「修灯营地」。不能执行的按钮会变灰，点按时说明原因：还差多少金、工位已满级、该借火人已编入下航，或视频当前不可用。战场上，最顶上一整条是经验，左上是头像和体力，中间是黄铜钟、波次和强敌刻线，右上是灯阶与经验，其下是小海图；底部左边是港名与击退数，中间是一排装备格（先兵器后配件，角上是等级），右边是港币。

### 让数百个敌人保持流畅

规则允许同场 320 个普通敌和 5 个强敌（`runRules.foeCap`、`strongCap`），地上最多 320 个掉落物（`gemCap`）。一次环潮会同时摆出 240 个敌人。代码在规则和绘制两侧都控制了开销。

| 做法 | 位置 |
| --- | --- |
| 固定步长 | `step` 按 1/30 秒推进。`field.ts` 只在战斗时间前进后才重绘（`paintedAt`），高刷新率屏幕不会比敌群移动更频繁地重画。自动试玩加速时，`advance` 在一帧用掉 9 毫秒后停止追加子步，并限制积压 |
| 空间查询 | `spatial.ts` 把每个活着的敌人放进 64 单位的格子。格子存在 `Map` 里，同格敌人通过一个反复使用的 `Int32Array` 串成链表，用代数编号把旧格子判为过期而不必清空。场上有 24 个敌人起，`buildIndex` 每步重建一次（更少时直接遍历列表），`reindexMove` 跟踪被击退越过格线的敌人；索敌、接触伤害、弹体扫掠、环灯、震环、渔网和测深铅找最密格都通过 `nearby` 或 `queryFoes` 查询 |
| 敌人对象池 | `recycleFoe` 按种类保存阵亡的敌人（每航最多 320 个），`makeFoe` 取出复用，并重置每条命的字段：目标、冲刺、计时器、等级、危险招式、阵位 |
| 掉落池与合并 | `recycleDrop` 保存用过的盐星和港币记录。达到上限后，新掉落把面值并入同类中最近的一堆，优先同一 64 单位格；`makeRoom` 合并重复的堆，让每种面值、每批飞行中的星都留有一席。平衡测试核对每一枚港币都守恒 |
| 原地压缩 | 敌人、盐星、钱袋、敌弹和弹体列表都用写指针原地压缩，不新建数组 |
| 环潮落位 | `fillFormation` 把已落位的敌人按 32 单位格索引，240 个阵位各自只检查邻格 |
| 每种敌人一个网格 | `makeSwarm` 把每种普通敌画成一个最多 320 个四边形的 `Mesh2D`（`spriteSheetBatch`），再用一个共享亮色材质的网格画正在闪白的敌人；顶点数组只分配一次并反复使用 |
| 只画看得见的 | 敌人只在窗口外扩 32 单位以内才提交；掉落物外扩 34；弹体外扩自身半径加 48；精英外扩 100；地砖、地标和入场裂纹在窗口外隐藏（`sight.ts` 按窗口的实际形状判断，长屏手机看得更宽），海床的 `clipRect` 只在靠近边缘时设置 |
| 少量真演员 | 每种敌人只有三个池化的 `wing.slot2d` 演员，替离借火人最近的敌人演 `attack`、`hit`、`die`；其余敌人都是所属网格里的四边形，保留真实位置、朝向和呼吸姿态 |
| 共用特效 | 入场裂纹、目标标记、放电电网和星河各是一个网格，纹理只烘焙一次（`effectTexture`），裂纹等待期间沿用原网格；兵器图标、渔网和装备图片都池化或只解码一次（`weaponEffects.ts`、`gearArt.ts`），`warmHarbor` 在启动时预解码主要画面的图片 |
| 拥挤模式 | 场上有 160 个敌人或 100 颗飞星、且某次绘制超过 42 毫秒时，`paint` 在 1.15 秒内每种敌人只用一个演员、只画 34 条星尾，灯塔的光束也先收起 |
| 反馈限流 | 伤害数字至少间隔 65 毫秒，爆散 55 毫秒，每种音效各有最短间隔，演员动作 35 毫秒，闪电最多 30 道、光环最多 18 个 |

`design.md` 的验收一节记录了实测：最后一轮（Windows Chrome 158，WebGPU，960×540，CPU 限速 4 倍）的六个 30 秒窗口包含超武首击、一次击退 219 个的放电和 269 颗回流盐星，每个完整的一秒都在 33 帧以上。2～3 GB 安卓真机的测量在那里仍记为待完成，测量脚本是 `checks/profile-android.mjs`。

## 系统

测试文件位于 `tests/`。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 巡灯走位（`distanceWalked`） | `rules.ts` 的 `walk`、`input.ts`、`resolvePosts` | `runRules`（`accelSeconds`、`brakeSeconds`、`heroRadius`）、`walkSpeed`、摇杆滑杆、`landmarks.radius` | `movement.test.ts`、`draft-interaction.test.ts` |
| 自动迎敌（`kills`） | `combat.ts` 的 `fire` 与 `release`、`strike`、`advanceFoes`、`receiveHits` | `weapons`、`weaponLevels`、`enemies` | `combat.test.ts`、`combat-ordnance.test.ts`、`enemies.test.ts` |
| 渡船结算（`outcome`） | `finish`、`closeVoyage`、`passageReceipt`、`finishGame` | `runRules.duration`、`winBonus`、首领遭遇 | `settlement.test.ts`、`receipt.test.ts`、`voyage.test.ts` |
| 续航存档（`savedRunSecond`） | `session.ts`、`restore` | | `persistence.test.ts`、`voyage-checkpoints.test.ts` |
| 拾星选牌（`level`） | `collect`、`xpNeeded`、`draft`、`chooseCard`、`dropExperience` | `runRules`（`levelBase`、`levelStep`、`lateLevelStart`、`lateLevelStep`）、`pickups`、`upgrades` | `draft.test.ts`、`loot.test.ts` |
| 被动装配（`passiveRanks`） | `runStats`、`canEquip` | `passives` | `passives.test.ts` |
| 潮线扩张（`walkableWidth`） | `updateTide`、`makeShore` | `maps`（`expandEvery`、`expandWidth`、`expandHeight`、`rings`）、`landmarks.ring` | `tides.test.ts`、`maps.test.ts` |
| 环潮列阵（`peakVisibleFoes`） | `spawnTide`、`fillFormation`、`countVisible` | `waves`、`formationSlots`、`runRules` 的环潮字段 | `tides.test.ts` |
| 潮钟精英（`eliteKills`） | `scheduleEncounters`、`advanceStrong`、`hazardContains`、`defeatedStrong`；`makeEncounterView` | `encounters`、精英 `enemies`、`purse-elite` | `elites.test.ts` |
| 钟鲸末航（`bossHp`） | 同上，另有露腹 | 首领遭遇、`bossEnrageFraction` | `whale.test.ts` |
| 配对进化（`evolvedWeapons`） | `checkRecipes`、`advanceEvolution`、`releaseEvolvedFirst`；`makeEvolutionView` | `evolutions`、`runRules` 的进化字段 | `evolutions.test.ts`、`evolved-combat.test.ts` |
| 全港放电（`bestDischargeKills`） | `advanceEvolution`、`markStar`、`flyStar`；`dischargeTrace`、`starRiver` | `evolutions.chargeSeconds`、`runRules` 的蓄能字段、`galaxySeconds` | `discharge.test.ts` |
| 拾金入库（`careerGoldBanked`） | `rollCoin`、`dropMoney`、`collect`、`receiptCareer`、`finishGame` | `pickups`、`runRules.coinChance`、`winBonus` | `gold.test.ts`、`receipt.test.ts` |
| 营地工位（`campRanks`） | `previewUpgrade`、`purchaseUpgrade`、`buyAtCamp`；`makeWorkshop` | `metaUpgrades` | `camp.test.ts` |
| 借火人名册（`unlockedCharacters`） | `unlockContent`、`selectContent`、`outfit`；`harborOffice` | `characters` | `roster.test.ts`、`harbor-voyages.test.ts` |
| 港图出航（`unlockedMaps`） | 同上，另有 `bindVoyage` | `maps`、`landmarks` | `maps.test.ts`、`harbor-voyages.test.ts` |
| 一次续灯（`reviveUsed`） | `grantRevive`、`declineRescue`、`rescueSession`；`openRescue` | `runRules`（`reviveHpFraction`、`reviveProtection`、`reviveRadius`） | `rescue.test.ts`、`rescue-session.test.ts` |

每个检查键都通过 `wing.state`（`report()` 加上 `scene`）逐帧上报；Wing 的试玩按 `plan.json` 的约定检查它是否变化、增加或减少。

## 内容即数据

`tables.json` 共 20 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 一行是 | 列 |
| --- | ---: | --- | --- |
| `runRules` | 1 | 航次规则 | `id` 加 58 列，分组见下 |
| `maps` | 2 | 一座港 | `id`、`zh`、`en`、`width`、`height`、`sky`、`floor`、`expandEvery`、`expandWidth`、`expandHeight`、`rings`、`price`、`chart`、`music`、`spawnRotation`、`routeZh`、`routeEn`、`leadingSides`、`stepSound`、`washColor`、`washAlpha`；可选 `atTicketDesk`、`tourReturn` |
| `landmarks` | 10 | 一处地标 | `id`、`zh`、`en`、`map`、`x`、`y`、`radius`、`slot`、`ring`、`chartPin`、`artWidth`、`artOffsetY` |
| `enemies` | 11 | 一种敌人 | `id`、`zh`、`en`、`hp`、`speed`、`damage`、`xp`、`radius`、`telegraph`、`slot`、`rank`、`artWidth`；普通敌另有 `behaviorId` 及该行为自己的列（`flankDegrees`、`closeRange`、`interval`、`windup`、`dashSpeed`、`dashDuration`、`shellSeconds`、`amplitude`、`period`、`shotSpeed`、`shotRange`、`shotRadius`） |
| `characters` | 3 | 一名借火人 | `id`、`zh`、`en`、`starter`、`slot`、`price`、`bonusJump`、`bonusArea`、`movingBonus`、`movingDelay`、`roleZh`、`roleEn`、`talentZh`、`talentEn`；可选 `atTicketDesk`、`tourReturn` |
| `weapons` | 8 | 一件兵器 | `id`、`zh`、`en`、`kind`、`range`、`jumpRange`、`slot`、`behaviorZh`、`behaviorEn`、`countZh`、`countEn`、`draftPriority`、`sound`；按类型另有 `speed`、`radius`、`turnsPerSecond`、`spreadDegrees`、`delay`、`cellSize`、`duration`、`interval` |
| `weaponLevels` | 40 | 兵器的一级 | `id`、`weapon`、`level`、`damage`、`cooldown`、`targets`、`extraRadius` |
| `upgrades` | 3 | 一张补给卡 | `id`、`zh`、`en`、`kind`、`amount`、`slot`、`effectZh`、`effectEn`；灯油另有 `seconds` |
| `waves` | 10 | 一波 | `id`、`zh`、`en`、`start`、`rate`、`cap`、`pattern`；环潮波另有 `formationAt` |
| `pickups` | 6 | 盐星、港币或钱袋 | `id`、`zh`、`en`、`value`、`slot`、`kind`、`size` |
| `strings` | 101 | 一条界面文字 | `id`、`zh`、`en` |
| `credits` | 4 | 一条署名 | `id`、`role`、`name` |
| `voiceLines` | 6 | 借火人的一句台词 | `id`、`zh`、`en`、`slot` |
| `passives` | 8 | 一件被动配件 | `id`、`zh`、`en`、`slot`、`stat`、`amount`、`maxRank`、`unit`、`attributeZh`、`attributeEn`、`draftPriority` |
| `formationSlots` | 240 | 一个环潮阵位 | `id`、`x`、`y`、`enemy`、`facing` |
| `encounters` | 5 | 一名精英或钟鲸 | `id`、`enemy`、`rank`、`zh`、`en`、`at`、`warningAt`、`spawnAngle`、`spawnDistance`、`appearance`、`bagId`、`interval`、`enragedInterval`、`weakMultiplier`、`hintZh`、`hintEn`、`fallZh`、`fallEn`、`moves`（`id`、`kind`、`zh`、`en`、`hintZh`、`hintEn`、`windup`、`active`、`distance`、`width`、`gap`、`angle`、`radius`、`startRadius`、`recover`） |
| `evolutions` | 8 | 一种超武 | `id`、`weapon`、`passive`、`zh`、`en`、`slot`、`damage`、`cooldown`、`range`、`targets`、`pierce`、`radius`、`secondRadius`、`interval`、`duration`、`lanes`、`laneSpacing`、`firstDamage`、`strongDamage`、`chargeSeconds` |
| `metaUpgrades` | 8 | 一个营地工位 | `id`、`zh`、`en`、`slot`、`stat`、`amount`、`basePrice`、`maxRank`、`unit`、`statZh`、`statEn`；可选 `atTicketDesk` |
| `soundEffects` | 46 | 一个合成音效 | `id`、`recipe` |
| `scores` | 9 | 一项场景曲配置 | `id`、`mood`、`tempo`、`seed`、`intensity`；`slot` |

`runRules` 的列按用途分组：时钟与身体（`duration`、`hp`、`accelSeconds`、`brakeSeconds`、`heroRadius`、`contactGrace`、`hitFlash`、`knockback`、`eliteKnockback`、`bossKnockback`、`maxWalkSpeed`、`minCooldownFactor`），盐星与升级（`absorbRadius`、`gemStartSpeed`、`gemTopSpeed`、`gemAcceleration`、`gemCap`、`levelBase`、`levelStep`、`lateLevelStart`、`lateLevelStep`、`slowSeconds`、`slowFactor`、`weaponSlots`、`passiveSlots`），敌群（`foeCap`、`strongCap`、`spawnMargin`、`openingEnemy`、`openingX`、`openingY`、`formationReserveSeconds`、`formationTelegraph`、`formationSafeRadius`、`formationLaneHalfWidth`、`formationSpacing`、`netSpacing`、`bossEnrageFraction`），进化与放电（`evolutionZoomAt`、`evolutionZoom`、`evolutionSlow`、`evolutionReleaseAt`、`evolutionEnd`、`chargeThreshold`、`chargeStrongRange`、`chargeWindup`、`chargeSweep`、`pressureRadius`、`galaxySeconds`），金钱与救援（`winBonus`、`coinChance`、`dropCellSize`、`reviveHpFraction`、`reviveProtection`、`reviveRadius`），开场与自动试玩（`tutorialDistance`、`tourSeed`、`returnSeed`）。从 L 级升到下一级所需经验为 `levelBase + levelStep × (L − 1) + lateLevelStep × max(0, L − lateLevelStart)²`，即 6、10、14……直到 22 级，此后增长更快。

各表的连接方式：借火人的 `starter` 指向一件兵器；兵器的各级就是它在 `weaponLevels` 中的行；一条超武配方指定一件兵器和一件被动；`waves.pattern`、`formationSlots.enemy`、`encounters.enemy` 和 `runRules.openingEnemy` 指向敌人；遭遇的 `bagId` 指向一种港币类拾取物；地标的 `map` 指向一座港；港的 `music` 指向 `scores` 的一行，`stepSound` 和兵器的 `sound` 一样指向 `soundEffects` 的一行；所有 `slot`、`sky`、`floor`、`chart` 指向图片槽，配乐的 `slot` 指向音乐槽，台词的 `slot` 指向语音槽。每件兵器和被动各自生成一张卡，`upgrades` 只存三种补给。`strings` 和 `credits` 由 Wing 读取，用于 `wing.text` 和制作人员面板。署名写明了 AI，也提示创作者换上自己的名字。

内容有误时 `loadData` 会拒绝加载，并在信息中点出出错的行：表为空；波次或环潮里出现未知敌人；阵位编号重复；超武配方的兵器或被动不存在，或一件兵器有两条配方；经验面值不含 1 或不是整数；港币概率不在 0～1 之间；遭遇的敌人等级不符或钱袋不是港币；兵器、被动、补给之间卡牌编号重复；补给少于三种；兵器等级有缺口；起手兵器不存在；地标超出所属港的圈数；出生旋转不是 90 度的倍数；来潮方向未知；借火人或港区编号重复、价格不合规。

| `tuning.json` 键 | 标签 | 值 | 范围 |
| --- | --- | ---: | --- |
| `walkSpeed` | 走位速度 | 175 | 100～240 |
| `pickRadius` | 盐星吸附距离 | 56 | 32～96 |
| `stickRadius` | 摇杆半径 | 48 | 32～72 |
| `stickDeadZone` | 摇杆死区 | 0.12 | 0.04～0.28 |

`loadData` 经 `wing.tune` 读取这四项。游戏监听项目中的滑杆和配表变化，更新时保留已选的借火人和港区。修改 `runRules.hp` 后，开一趟新航次即可核对初始生命。续玩时使用存档里的剩余生命。

**预录配乐。** 未设置全局替换曲目时，`scores.slot` 指定场景配乐。播放钟鲸配乐时会用到 `intensity`。`mood`、`tempo` 和 `seed` 记录乐曲信息，修改它们不会改变预录的循环音乐。

**数据从哪里来。** `projectCatalog` 读取导出包里内嵌的表格和滑杆，或在工作室中读取该项目的 `boot.json`。随后 `loadData` 逐项向 `wing.table` 和 `wing.tune` 询问，Wing 没有编辑过的值时就用这份目录。测试通过 `tests/fixtures.ts` 直接读取 `tables.json` 和 `tuning.json`。

**双语。** `wing.text(id, params)` 返回 `strings` 中对应行的 `zh` 或 `en`，并填入 `{n}` 之类的占位符；`tests/release.test.ts` 检查两列的占位符一致。名称、描述、天赋、航路、提示和败退语都写在各自的内容行上，按 `wing.language` 取用；`release.json` 存放双语商店文案。

## 改造指南

**用一首曲子贯穿航次。** 给 `theme-bgm` 换上循环音乐，保留 `slots.json` 里的 `"playback": "game"`。从码头出航到折尺雾堤，配乐应只有新曲。清空该槽后再出航，听听 `bgm-berth` 是否换成 `bgm-bank`。

### 新增一件兵器及其五级

1. 在 `weapons` 中加一行。`kind` 选择 `combat.ts` 中的八种攻击方式之一：`chain`、`ring`、`return`、`orbit`、`pierce`、`fan`、`mark` 或 `net`。复制一件同类兵器的行，把它特有的列一起带过来（链式的 `jumpRange`；投掷和射击类的 `speed`、`radius`；扇形的 `spreadDegrees`；环绕类的 `turnsPerSecond`、`radius`；标记类的 `delay`、`cellSize`；渔网的 `duration`、`interval`、`radius`）。给它一个被动和补给都没用过的 `id`、中英名称、卡面说明 `behaviorZh`/`behaviorEn`、说明 `targets` 含义的 `countZh`/`countEn`、供自动试玩取舍的 `draftPriority`，以及指向 `soundEffects` 的 `sound`。
2. 在 `weaponLevels` 中加五行，`level` 从 1 到 5 不得断档：`damage`、`cooldown`、`targets`（按类型分别是跳数、穿透数、扇叶数、灯数或网数）、`extraRadius`（`ring` 的附加半径、`mark` 的落点半径）。行数就是该兵器的顶级，进化要等到这一级。
3. 声明一个 `sprite2d` 槽 `gear-<name>`，文件放在 `assets/`。卡面、腰带和战场上的图标都用这张图。
4. 新兵器会自动进入发牌池。想让某位借火人一开局就拿着它，改 `characters.starter`。
5. 把 `plan.json` 计数里的 `weapons` 和 `weaponLevels` 调大；`tests/release.test.ts` 会把它们和表格比对。`tests/draft.test.ts` 固定了现有阵容：每件兵器五级，冷却每级减 5%、伤害逐级上升，并有一件三级的配对被动，配对恰好八组；第三格能抽到的其他卡为十四张。因此第九件兵器需要自己的超武和被动，并同步改这两个数字。

### 新增一条超武配方

1. 在 `evolutions` 中加一行，写明 `weapon` 和 `passive`（每件兵器只能有一条配方）、名称、`slot`（`super-<name>`）和进化后的数值。`evolvedProfile` 用 `range`、`damage`、`cooldown`、`targets` 生成一件同类的兵器；其余列按类型起作用：投掷和射击类用 `pierce`；`lanes` 为 2 时前后各抛一把，或并排射出相距 `laneSpacing` 的两支；标记类和渔网用 `radius`；第二道震环和渔网用 `interval`；外圈灯轨用 `secondRadius`；渔网用 `duration`。复制一件同类兵器的配方再改数值；`tests/evolved-combat.test.ts` 逐一写明了八种超武的行为。
2. `firstDamage` 和 `strongDamage` 是首击对普通敌和强敌的伤害（八种都是 220 和 90）。`chargeSeconds` 大于 0 时超武会反复蓄能放电：`chain` 兵器是链式放电，其他类型是潮压。
3. `super-` 图片是进化演出里的铜印、腰带图标和战场上超武的图标；演出把兵器和被动各自的图片放在它两侧。任何进化都会播放借火人的 `-fuse` 台词。
4. 发牌时第二格优先抽能和所持兵器配对的被动；能凑成配方的卡会显示铜印，并在卡脚写出超武名。
5. 调大 `plan.json` 里的 `evolutions`。`tests/evolutions.test.ts` 会按两种先后顺序把每条配方都进化一遍。

### 新增一件被动配件

1. 在 `passives` 中加一行：不与兵器、补给重复的 `id`、名称、`slot`（`part-<name>`）、`stat`（`range`、`area`、`speed`、`regen`、`armor`、`damage`、`cooldown`、`pickup` 之一，由 `runStats` 累加；其他属性要在那里补代码）、每级的 `amount`（百分比属性写小数，缩短冷却写负数）、`maxRank`、卡面用的 `unit`（`percent`、`flat` 或 `perSecond`）、`attributeZh`/`attributeEn` 和 `draftPriority`。
2. 它会立刻成为一张卡（`tests/catalog.test.ts` 加一件并验证）；每航最多持有 `runRules.passiveSlots`（4）件被动。
3. 想让它成为配方的另一半，就在 `evolutions` 里引用它。`tests/draft.test.ts` 目前数的是第三格的十四张卡，新配件会让这个数增加。
4. 声明 `part-` 图片，并调大 `plan.json` 里的 `passives`。

### 新增一种敌人

1. 在 `foe-` 美术组里声明一个 `sprite2d` 槽，透明 PNG 放进 `assets/`。`design.md` 的敌人一节也写了同样的步骤。
2. 复制一条普通 `enemies` 行，填上新的 `id`、名称、`hp`、`speed`、`damage`、`xp`、`radius`、`telegraph`（入场预告秒数）、`artWidth` 和完整的 `slot` 槽名。`behaviorId` 复用一种行为及其专属列：`moth`（直追）、`crab`（`flankDegrees`、`closeRange`）、`gull`（`interval`、`windup`、`dashSpeed`、`dashDuration`）、`snail`（`shellSeconds`）、`fish`（`amplitude`、`period`）或 `jelly`（`closeRange`、`interval`、`windup`、`shotSpeed`、`shotRange`、`shotRadius`）。`tests/catalog.test.ts` 复制缆足蟹并验证副本会斜绕。
3. 把它的 `id` 加进 `waves.pattern`；想让它站进环潮，再写进 `formationSlots.enemy`。
4. 它的 `xp` 会拆成 30、6、1 的盐星掉落，普通敌照常有 10% 的港币机会。战场打开时 `makeSwarm` 会按槽位为它建好合批网格。
5. 调大 `plan.json` 里的 `enemies`，再运行 `tests/enemies.test.ts` 和平衡测试。`checks/enemy-extension.mjs` 用同样的步骤加入两种测试敌人，并在真实预览里确认它们在近处和远处都画得出来。

### 新增一波、一名精英或首领时刻

1. 波次：在 `waves` 中加一行，填 `start`（秒）、`rate`（每秒出生数）、`cap`（同场普通敌上限，不超过 320）、`pattern`（循环使用）；环潮再加 `formationAt`：240 个 `formationSlots` 围绕镜头中心摆开，留出十字通路，此前普通出生先暂停 `formationReserveSeconds`（10 秒）。每波最先出生的几只来自 `maps.leadingSides`，并按 `spawnRotation` 旋转。晚于 `runRules.duration`（600 秒）的波不会开始。
2. 精英：在 `enemies` 中加一行 `rank` 为 `elite` 的敌人并配 `elite-` 图片，再在 `encounters` 中加一行 `rank` 为 `elite`：`at`、`warningAt`（与 `at` 相同即不预告）、相对借火人的 `spawnAngle` 和 `spawnDistance`（遇海床边缘会反射）、`appearance`（出场后多少秒开始行动）、`bagId`（`purse-elite`）、`interval`、`enragedInterval`、`weakMultiplier`、提示和败退语，以及 `moves`。每个招式是七种形状之一：`claw`（`angle` 与 `radius` 的扇形）、`ram`（长 `distance`、宽 `width` 的冲锋，之后停 `recover`）、`hollow`（半径 `radius`、环宽 `width` 的圆环）、`lanes`（隔着 `gap` 的两条宽 `width` 的缝线）、`sweep`（长 `distance`、宽 `width` 的扫线）、`breath`（从 `startRadius` 扩到 `radius` 的圆环）和 `roll`（冲锋后的 `recover` 会露出身体）。`windup` 是预告时长，`active` 是出招时长，招式轮流使用。
3. 收据上的精英一行（`elite.kills`，「击退精英 {n} / {total}」）按 `encounters` 中精英行的数量计数（`receipt.ts` 的 `eliteTotal`），新增精英会自动计入。仍按现有四名写死的有两处：`scenes/encounterView.ts` 的 `emblem` 按遭遇编号画纹章（未知编号沿用长鳐的纹样）；`tests/elites.test.ts` 期望四名。同时在场的强敌最多 `strongCap`（5）个。
4. 首领：`rank` 为 `boss` 的遭遇（代码取第一条）。到 `warningAt`（537 秒）时响起 `whale` 音效和配乐；在 `at` 登场，画面顶端出现整宽血槽；体力低于 `bossEnrageFraction`（0.5）后按 `enragedInterval` 出招；`roll` 之后换上 `boss-whale-belly` 图片，并承受 `weakMultiplier`（×1.5）。只有首领倒下渡船才会靠岸；若没有首领遭遇，守满时限的航次一律靠岸。
5. 调大 `plan.json` 里的计数，运行 `tests/tides.test.ts`、`tests/elites.test.ts`、`tests/whale.test.ts` 和平衡测试。

### 新增一个营地工位

1. 在 `metaUpgrades` 中加一行：`id`、名称、`slot`（`bench-<name>`）、`stat`（`hp`、`speed`、`damage`、`cooldown`、`armor`、`pickup`、`xp`、`regen` 之一，由 `campBonuses` 累加）、每级 `amount`、`basePrice`（下一级价格为 `basePrice × (rank + 1)`）、`maxRank`、`unit`、`statZh`/`statEn`，以及让它出现在船票「下航整备」面板上的 `atTicketDesk`。
2. 灯棚的工位是一张两列的列表，可以用手指上下滑，新加的行接在后面，不用改界面。购买时扣款和等级写进同一份快照，新数值从下一航开始生效。
3. 调大 `plan.json` 里的 `metaUpgrades`；`tests/camp.test.ts` 会把八个工位都买到五级并核对共 40 级。

### 新增一名借火人

1. 在 `characters` 中加一行：`id`、名称、`slot`（`hero-<name>`，战场演员、名册和 HUD 头像共用）、`starter`、`price`（第一位免费的借火人是默认角色）、`roleZh`/`roleEn`、`talentZh`/`talentEn`，以及天赋数值 `bonusJump`（传导跳距）、`bonusArea`（面积半径）、`movingBonus` 与 `movingDelay`（连续移动多久后提速）。其他天赋要在 `runStats` 里补代码。`atTicketDesk` 让船票上也能雇用。
2. 在 `voiceLines` 中加 `<id>-out` 和 `<id>-fuse` 两行，`slot` 分别为 `voice-<id>-out` 和 `voice-<id>-fuse`；再加四个 `audio_voice` 槽：这两个和对应的 `-en` 版本，各配一个 WAV，`line` 与该行文字一致。`tests/release.test.ts` 会检查。
3. 名册每页三人。调大 `plan.json` 里的 `characters` 和 `voiceLines`。

### 新增一座港

1. 在 `maps` 中加一行：`id`、名称、内圈的 `width` 和 `height`、`expandEvery`、`expandWidth`、`expandHeight`、`rings`、`price`，图片 `sky`（远景）、`floor`（镜像平铺）和 `chart`（海图页上的图），`music`（`scores` 的编号）、`spawnRotation`（0、90、180 或 270）、`leadingSides`、`stepSound`、`washColor`、`washAlpha`、`routeZh`/`routeEn`，可选 `atTicketDesk`。
2. 加上它的 `landmarks`：`map`，以中心为原点的 `x`、`y`，`radius`（0 可穿行，否则对借火人和所有敌人都是实心圆），`ring`（潮退到第几圈时露出），`slot`（`mark-<name>`），`chartPin`（在海图上的位置，按 950×540 的画幅），`artWidth`，`artOffsetY`。环潮阵位会避开实心地标。
3. 借火人走远后渐渐变亮的出航盘只认 `scenes/shore.ts` 里的 `mark-station` 和 `mark-track` 两个槽。海图页每页两座港。
4. 新曲目在 `scores` 中填写场景和节拍，将 `slot` 指向名为 `bgm-<name>` 的 `audio_bgm` 文件槽。
5. 调大 `plan.json` 里的 `maps` 和 `landmarks`；`tests/maps.test.ts` 展示了对船坞的检查。

### 新增或替换图片、声音

1. 图片是 `sprite2d` 槽，在 `wing.game.json` 和 `slots.json` 中同样声明（共 143 个槽，`slots.json` 多一个预览用的 `url`），文件放在 `assets/`。用同名文件替换，或在 Wing 的素材面板里替换。`assets/style.jpg` 是风格板，不是槽。
2. 代码经由 `wing.asset`、`wing.slot2d` 和 `game.image` 取图。`artSlot.ts` 和 `actorArt.ts` 把每个美术组的前缀写成字面量，因为 Wing 导出可编辑模板时会读取这些美术组：`gear-`、`part-`、`super-`、`supply-`、`bench-`、`chart-`、`bank-`、`dock-`、`gem-`、`mark-`，演员为 `hero-`、`foe-`、`elite-`、`boss-`、`purse-`。其他名字走最后一个分支也能加载；新图片能归入哪个美术组就用哪个组的名字。
3. `tests/release.test.ts` 检查每个表格里的 `slot` 以及每座港的 `sky`、`floor`、`chart` 都已声明为 `sprite2d`，并检查图标是 PNG。`node checks/release-media.mjs` 则检查随附的文件本身：512×512 的图标、十二个 WAV 配音和六首 OGG 循环曲。
4. 音效是 `soundEffects` 中的 46 个配方，用 `game.sfx.define` 定义。每个配方都由一个 `audio_sfx` 槽的 `sounds` 列出（`sfx-wire` 对应 `chain`，`sfx-step` 对应 `bank`，`sfx-dock-step` 对应 `dock`）；在槽里放文件即替换对应的合成音。测试会核对每个配方都有槽。
5. 音乐：每个时刻播放 `scores` 中的一行。标题是 `front`，灯棚和名册、海图是 `camp`，海床上是该港自己的配乐，有精英在场时是 `surge`，钟鲸预告起是 `whale`，续灯面板是 `lost`，收据按结局为 `won`、`missing` 或 `lost`。九种状态共用六个 OGG 循环。全局槽 `theme-bgm` 优先，读取失败就回到场景曲，两者都不可用时保留音效。重新调校了 46 项音效，保留原有 12 句双语语音。
6. 语音：十二个 `audio_voice` WAV，中英各一套。`speakKeeper` 在出航时播放 `voice-<keeper>-out`，每次进化时播放 `-fuse`，英文界面加 `-en`；语音音量为零时不播放。

### 调整数值并验证

1. 规则数值在 `tables.json`，四个滑杆在 `tuning.json`。Wing 读这两个文件，测试也读同样的文件。
2. 运行测试：Wing 在每个里程碑后用 Node 的测试运行器跑一遍；在本地，从 Wing 文件夹运行 `node --test "games/fogharbor-lamplighter/tests/*.test.ts"`，Node 需能直接运行 TypeScript（这里用的是 Node 26）。
3. 看输出里的 `balance`、`wharf`、`rescue` 和 `idle` 行。和 `design.md` 的验收一节一样，有些测试固定了算好的数字：`tests/draft.test.ts` 中 1、21、22、23、27、32 级所需经验（6、86、90、100、260、730），`tests/camp.test.ts` 中工位全满后的 140 体力等数值，以及下文的平衡区间。有意的改动要同时更新测试和 `design.md`。

## 质量标准

**规则测试。** `tests/` 中有 31 个测试文件、134 个测试和一个夹具 `fixtures.ts`。在当前版本，Node 26 下 134 个测试全部通过，约需 4 秒。

| 方面 | 文件 |
| --- | --- |
| 走位与战斗 | `movement.test.ts`、`combat.test.ts`、`combat-ordnance.test.ts`、`enemies.test.ts`、`passives.test.ts` |
| 盐星与选牌 | `draft.test.ts`、`draft-interaction.test.ts`（选牌时的摇杆手指、存档失败）、`loot.test.ts` |
| 潮圈与环潮 | `tides.test.ts`、`maps.test.ts` |
| 精英、钟鲸与结算 | `elites.test.ts`、`whale.test.ts`、`settlement.test.ts` |
| 进化与放电 | `evolutions.test.ts`、`evolved-combat.test.ts`、`discharge.test.ts` |
| 金钱、营地与借火人 | `gold.test.ts`、`receipt.test.ts`、`camp.test.ts`、`roster.test.ts`、`harbor-voyages.test.ts` |
| 续灯 | `rescue.test.ts`、`rescue-session.test.ts` |
| 存档 | `persistence.test.ts`、`voyage-checkpoints.test.ts`，以及其他文件中的旧档用例 |
| 内容与发布 | `catalog.test.ts`（编辑过的行优先，新增行可用）、`release.test.ts`（计数与 `plan.json` 一致、商店文案、钟鲸与第七波的英文名、精英计数、槽位、署名） |
| 整局与自动试玩 | `balance.test.ts`、`voyage.test.ts`、`autoplay-pacing.test.ts` |

**平衡测试。** `tests/balance.test.ts` 用全新存档跑十二个航次（种子 1～12，岑灯，折尺雾堤，零营地等级，不看视频）直到结算，走位和选牌用的正是自动试玩的 `steer` 和 `chooseAutoplayCard`。

| 目标（`design.md` 验收） | 断言 | 当前版本输出 |
| --- | --- | --- |
| 胜局 | 12 局中 5～9 局，每局恰好 600 秒且钟鲸已倒 | 9 局（两局迷航、一局熄灯） |
| 时长 | 中位数 480～600 秒，不早于 120 秒失守 | 中位数 600 秒，最早失守 146 秒 |
| 首次升级 | 至少 9 局在 25 秒内 | 12 局全部，11～18 秒 |
| 首次进化 | 至少 8 局在 300 秒内 | 12 局全部，57～155 秒 |
| 收入 | 入账中位数 400～750 金，至少 9 局买得起 24 金的首项强化；每枚港币从掉落到入库守恒 | 中位数 539 |
| 环潮 | 至少 9 局在 199～201 秒看到 200 个以上活动敌人 | 11 局 |
| 种子 1 | 一次 200 杀以上的放电在 199～201 秒扫完；首张纯补给在 405～480 秒；案板不超过 40 次、连续不超过 5 次，6:00 之后每次只出一张 | 230 杀，199.80 秒；407.64 秒；35 次，最长连续 5 次 |
| 后程 | 6:00 后纯补给次数中位数不超过 6，间隔中位数不少于 30 秒 | 4 次，间隔 44.5 秒 |
| 敌群 | 同场普通敌不超过 320、强敌不超过 5 | 最多 272 和 1 |

其他输出：`wharf`（种子 1 入账 538 金，花 370 金买下两名借火人和船坞；在倒钟船坞上，戚槌种子 2 靠岸、种子 6 迷航，小芦种子 89 靠岸、种子 15 在 204 秒熄灯），`rescue`（种子 5 在 146.2 秒倒地，身上 42 金；直接结算入账 42，以 50 体力续灯则守到 600 秒，入账 455），`idle`（全程不动的借火人在种子 1 第 43.1 秒、种子 6 第 160.8 秒熄灯）。

**测试运行器之外的检查。** `checks/` 存放规则测试看不到的检查，在模板根目录运行。

| 脚本 | 检查内容 | 需要 |
| --- | --- | --- |
| `release-media.mjs` | 图标是 512×512 的 PNG，每位借火人的两句台词在两种语言下都是完整的 WAV 文件，六首循环曲是 OGG | 模板自带的 `assets/` |
| `enemy-extension.mjs` | 把模板复制到临时文件夹，在第一波加入两种测试敌人（一种属于 `foe-` 美术组，一种不属于），经 Wing 的预览运行，再按像素确认每种新敌人在借火人近旁以真演员出现、在远处以合批出现，且页面没有报错 | 以 Wing 源码目录为参数，其中有 `playwright-core`；可用 `WING_BROWSER_EXE` 指定本机的 Chromium 系浏览器 |
| `two-thumb-draft.mjs` | 在触屏浏览器中按当前语言的按钮文字找到触点，先点「出航」；一根手指按住摇杆，检查随即安排一次三选一，让缆足蟹贴身，并让首次保存失败。另一根手指点「引雷梭」卡（仍为一级）、「领取图纸」（升至二级，时钟冻结）和「重试保存」；存档中须为二级，按住的手指要能继续走位并受到接触伤害，松手后摇杆归位 | 正在运行的 Wing 预览地址和 Wing 源码目录；Chrome，或 `WING_BROWSER_EXE` |
| `profile-android.mjs` | `design.md` 验收中的帧率目标，见下文 | Node 22.18 或更高版本、`adb`、一台已授权 USB 调试的 2 或 3 GB 安卓手机（横屏、已打开 Chrome）、本机的 Wing 预览 |
| `frame-window.mjs` | 分析器使用的帧率统计：每个完整秒的帧数、最慢的滑动一秒、帧间隔第 95 百分位，以及进化、首击、敌潮、扫过和星河各阶段的帧率 | |

在当前版本，三项检查都通过：`node checks/release-media.mjs`，以及把 `WING_BROWSER_EXE` 指向本机已安装的 Chromium 后，`node checks/enemy-extension.mjs <Wing folder>` 和针对本模板 Wing 预览运行的 `two-thumb-draft.mjs`。

**帧率。** `node checks/profile-android.mjs --stage=<local Wing preview URL> --ram-gb=2`（3 GB 手机传 3）测量低端机目标。它先确认手机是经 USB 连接的实体设备、可用内存与声明的容量相符，再用规则以种子 83 跑到 174 秒后的第一次进化，把这份存档载入手机上的预览，从进化开始录制一轮预热和三个 30 秒窗口，遇到选牌就按自动试玩的选择作答。每一帧记录战斗阶段、是否提交了 WebGPU 或 WebGL 绘制，以及 `profileSwarm` 给出的敌群计数（绘制的敌人、真演员、合批四边形、演员换绑次数）。传入 `--surface` 并写明 Chrome 的 SurfaceFlinger 缓冲层名（用 `adb shell dumpsys SurfaceFlinger --list` 列出），还会记录画面真正上屏的时间；不传则真机帧率仍记为未核验。结果以每轮一个 JSON 加一份汇总写入 `--out`（默认是系统临时目录下的 `fogharbor-frames-<time>`）；只有每轮都绘制了至少 200 个敌人、一次扫过 200 个以上、回流盐星全部入账，且提交帧和上屏帧在任意滑动一秒内都不少于 30 帧、帧间隔第 95 百分位不超过 33.3 毫秒时，汇总才记为达标。`--serial` 和 `--adb` 指定手机与工具；`--desktop-port=<port>` 改为连接一个使用独立用户目录、横屏并在该端口开启远程调试的 Chromium，以 4 倍 CPU 限速运行同样的一次预热和三轮 30 秒采样，作回归之用；`--help` 会打印两种用法。`design.md` 记录了上文「让数百个敌人保持流畅」中引用的桌面实测；真机测量仍待完成。

**基础功能。**

| 项目 | 游戏中的实现 |
| --- | --- |
| 双语 | `strings`（101 行）、内容行上的 `zh`/`en`、`release.json`；语言在 Wing 设置中切换 |
| 标题 | 借火人站在栈板上，一动就出航；「出航」/「继续航次」、「修灯营地」、「另开航次」、「设置」和「制作人员」 |
| 暂停 | `wingPlay` 的 `pauseButton`（放大到 76 单位）、Esc 和 Start，经 `wing.pause.items` 加入「保存航次」；在战场暂停时自动存档 |
| 存档 | `wing.progress.configure` 版本 8，含 0～7 的迁移；船票另存于 `harborReceipt`；每波、每次选牌和每次购买都会存档 |
| 界面 | `harborTheme` 经 `wing.ui.theme` 生效，`fitShellViews` 重排 Wing 对话框，每个画面一个主操作，不可用的按钮说明原因 |
| 手机 | 左半屏浮动摇杆，另一根手指可随时暂停，次要按钮高 76 单位；横屏，画面铺满长屏，读数和按钮避开刘海 |
| 新手 | 移动按键提示显示到借火人走满 12 单位或满 9 秒；底部依次显示出航台词、自动迎敌说明和拾星提示 |
| 音乐与音效 | 9 种场景，6 段海歌改编，46 个独立音效，12 句配音 |
| 减少动态效果 | `game.reducedMotion`，来自 Wing 的设置或系统偏好：镜头不动、铜印静止，不画放电电网、光环、星尾和击杀数字，灯塔不射光束，伤害数字不弹跳，不震屏、不顿帧 |
| 制作人员 | `credits` 表写明 AI，并为创作者留出署名 |
| 商店页 | `release.json`：版本 1.0.0、名称、简介、正文、每种语言六个关键词 |
| 统计 | 见下表 |

| 事件 | 时机 | 位置 |
| --- | --- | --- |
| `level_start` | 出航，附带种子 | `session.ts` 的 `launch` |
| `tutorial_step`、`tutorial_complete` | 借火人第一次走满 12 单位 | `completeMovementTutorial` |
| `upgrade` | 一张图纸存档成功 | `retryDraftSave` |
| `weapon_evolved` | 进化开始 | `scenes/field.ts` |
| `encounter_defeated` | 精英或钟鲸倒下 | `scenes/field.ts` |
| `level_win`、`level_lose` | 出具船票：靠岸，或迷航、熄灯 | `finishGame` |
| `purchase`、`loadout_selected` | 买下工位、借火人或海图；为下航选定借火人或海图 | `buyAtCamp`、`outfit` |

除 `weapon_evolved` 和 `encounter_defeated` 只带编号和航时外，其余事件都附带波次、航时、击退数、港区和借火人。续灯视频通过 `wing.commercial.rewardedAd` 播放，广告位为 `voyage_relight`；一次 200 杀的放电等里程碑经 `wing.emitEvent` 告知 Wing。

## 用到的新能力

这里挑出游戏里较新的几项引擎能力。每条说明它在哪个文件、为什么这样用、想改时动哪个数。

- **灯真的照亮海床。** `src/scenes/softLight.ts` 用 `game.browser.textureFromPixels` 做两张没有边的小图：`softSpot` 是一团柔光，用 `blendMode = 'add'` 把光加在石板上，换成深色、关掉 `light` 就是影子；`nightfall` 是中间透明、越往外越暗的夜色。`src/scenes/field.ts` 把它们铺在地面上，跟着借火人走，在敌人和盐星下面，不会挡住要看的东西。`softSpot` 后面的两个数字是光照到多宽、多高，`strength` 是最亮处有多亮；`nightfall` 的 130 和 700 是从哪里开始变暗、到哪里最暗。一张图不管放多大都只有四个角；安装包一帧能画的角有上限，所以战斗里反复出现的光用图，单独一处的光（标题、卡片、铜印）用渐变形状。
- **点亮的航标会射出光束。** `src/scenes/beaconView.ts` 的 `pool` 是脚下的一圈暖光，`beams` 是两道缓缓扫过海面的光：一道就是一个从亮到无的渐变形状，`smoothing = 8` 让边缘化开。`r.time*21` 里的 21 是每秒转过的度数。打开「减少晃动和闪光」，或敌人太多、手机吃力时，只留光圈。闪电也不再是一根根线：`field.ts` 用 `dischargeTrace` 把所有电弧画成一个网格，白芯外面带一圈柔和的青光，17 是连同柔光的宽度。
- **字自带描边。** `src/scenes/paper.ts` 的 `type` 最后一个参数是描边粗细；战场读数（`fieldHud.ts` 的 `label`）和标题（`screens.ts` 的 `face`）也都写了 `stroke`。描边和字画在同一张图里，不占一帧里有限的滤镜名额。字看得清了，底板就可以从实心方框换成向海面渐隐的一条。
- **伤害数字一次画好，反复使用。** `src/scenes/damageFigures.ts` 用 `createGlyphFont` 把 0 到 9、`×` 和 `+` 连同深色描边画成一张图，之后几十个数字一起跳也不用重新排字。`field.ts` 里两处 `numbers.show` 决定字号和颜色：越痛越大、越黄，一次扫清的「×230」最大。体力、盐星、击退、港币和钟鲸的体力几乎每一下都在变，`src/scenes/readings.ts` 用同样的办法：`readings.add` 放一个读数，之后只改它的 `text`，前面的文字是一张图，后面的数字换几个角就行，低端手机也不会因为数字跳动变慢。
- **一句话里，新数值最醒目。** `src/scenes/harborUi.ts` 的 `figures` 用 `textRuns` 把数字单独放大、加粗、换成琥珀色；像「伤害 18 → 26」这样的升级只突出箭头后面的新值。图纸、名册、海图和续灯面板都用 `marked` 写这样的句子。表格里的文字也可以自己标，直接写 `<b>` 或 `<font color="#a7d5cf">`。
- **修灯营地是一张真正的列表。** `src/scenes/workshop.ts` 用 `createSkinUi` 的 `ui.list`：手指可以上下拖，只建看得见的几行，按下会缩一缩，选中有金边。一行的样子在 `harborUi.ts` 的 `benchRow`，滚动条是 `cord`，购买后的提示是 `slip`。皮肤界面自己不管键盘，所以方向键、Tab 和手柄仍由 `update` 处理，再用 `scrollToItem` 把选中的行滚到中间。
- **选牌时，战场隔着一层毛玻璃。** `field.ts` 的 `frostOver` 给整片海面加上 `renderEffect = { blurRadius }`，在 0.16 秒内虚化到 `frostRadius`（现在是 6，最大 8），选完就取消，平时不占滤镜名额。上面还有一层深色底，安装包因为滤镜太多而省掉虚化时，字照样看得清。
- **进化的铜印自己会发光。** `src/scenes/evolutionView.ts` 的 `seal` 用 `renderEffect.glow` 沿图样的真实轮廓发光，背后的 `dawn` 是一片渐变的暖光。`blur` 是光的宽度（最大 16），`strength` 是亮度。
- **铺满任何形状的屏幕。** `src/main.ts` 写了 `fit: 'expand'`：960×540 的画面完整显示，长屏手机多看到左右的海面，平板多看到上下的海面；敌人在哪里出现、能走多远都不变，多出来的边上用渐变的雾遮住。加新界面时，背景用 `src/scenes/view.ts` 的 `backdrop` 或 `coverArt` 画到窗口边缘；贴边的读数和按钮放进 `edgeLayer`，它跟着 `game.safe` 避开刘海。战场上要判断一样东西看不看得见，用 `sight.ts` 的 `inSight`，不要拿 960 和 540 去算。

### 自己写的着色器

四个着色器都在 `src/shaders/`，一个文件一个，在 Wing 的着色器窗口里能直接拖滑杆试。`src/scenes/lampShaders.ts` 在标题页就把它们备好；哪台设备不支持，游戏就照原来的样子画，照样能玩。

- **海水在动**（`seaRipple.ts`，材质，穿在 `shore.ts` 的海床图上）：石纹轻轻摆，波光一片一片地亮；`sway` 是摆动的距离，`shimmer` 是波光的强弱，`pace` 是快慢。
- **受击一闪，仍看得出是谁**（`hitFlash.ts`，材质，`swarm.ts`）：所有近处的敌人共用这一个着色器，每只用自己的 `amount` 决定闪多亮；`lines` 越大，身上的暗线留得越清楚。
- **倒下的敌人化进雾里**（`mistFade.ts`，材质，`swarm.ts` 的 `fall` 和 `encounterView.ts`）：每个倒下的身影有自己的 `progress` 和 `seed`，所以一起倒下也不会一模一样；`grain` 是雾团大小。同屏最多 26 个，人多时 14 个。
- **灯火描出一圈边**（`lampRim.ts`，滤镜，`field.ts` 和 `encounterView.ts`）：借火人走进航标的庇护时，金边亮一下再收（`field.ts` 的 `rimSeconds`，现在 1.1 秒），强敌蓄力时描红边，蓄得越满越亮；它看的是整组画面，所以人和灯合成一个轮廓。`width` 是实线宽度，`glow` 是外面的柔光，滤镜要多画一遍，所以只在要紧的那一刻用。

开启「减少动态」后，海水不动，倒下的敌人直接消失，描边不再闪动。

## 用到的引擎功能

| API | 用途 | 位置 |
| --- | --- | --- |
| `wingPlay`（`@egret/wing/runtime`） | 舞台、背景、界面缩放、暂停按钮、`setup`、`update` | `main.ts` |
| `wing.scenes` | 七个画面，标题带 `front` | `main.ts`、`scenes/screens.ts`、`scenes/field.ts` |
| `wing.table`、`wing.tune` | 表格与滑杆 | `data.ts` |
| `wing.text`、`wing.language` | 双语 | 各画面 |
| `wing.progress`、`wing.save` | 带版本的存档点、船票存档 | `session.ts`、`rescueSession.ts`、`scenes/screens.ts` |
| `wing.ui.theme`、`wing.ui.button`、`wing.ui.toast` | 设计令牌、按角色区分的按钮、原因提示 | `main.ts`、`scenes/paper.ts`、各画面 |
| `wing.pause`、`wing.settings`、`wing.credits` | 暂停菜单、音量、从标题打开设置和制作人员 | `main.ts`、`audio.ts`、`music.ts`、`scenes/screens.ts` |
| `wing.slot2d`、`wing.asset`、`wing.act`、`wing.tag` | 可替换的演员和图片、演员动作、带名称的地标 | `actorArt.ts`、`artSlot.ts`、各画面 |
| `wing.say` | 台词配音 | `audio.ts` |
| `wing.commercial.track`、`wing.commercial.rewardedAd` | 统计、续灯视频 | `session.ts`、`rescueSession.ts`、`scenes/field.ts` |
| `wing.emitEvent`、`wing.state`、`wing.autoplay` | 事件、逐帧状态、自动试玩 | `scenes/field.ts`、`main.ts`、`session.ts` |
| `Mesh2D`、`createTexturedGeometry2D`、`createSharedMaterial2D` | 合批绘制敌群、掉落物、裂纹、电网和星河；闪白材质 | `scenes/swarm.ts`、`scenes/dischargeTrace.ts`、`scenes/starRiver.ts`、`scenes/encounterView.ts` |
| `createShader2D`、`createShaderMaterial2D`、`createShaderFilter2D`、`prepareShaders2D` | 海水、受击、化雾和描边 | `src/shaders/`、`scenes/lampShaders.ts`、`scenes/swarm.ts`、`scenes/shore.ts`、`scenes/encounterView.ts`、`scenes/field.ts` |
| `game.browser.loadTexture`、`game.browser.textureFromCanvas`、`Bitmap`、`game.image` | 预解码图片、烘焙特效纹理 | 各画面 |
| `game.browser.pointer`、`game.keys`、`game.pointer`、`game.onTap`、`game.hints` | 不抢点按的摇杆、按键与手柄、点按、按键提示 | `input.ts`、各画面、`scenes/fieldHud.ts` |
| `game.view`、`game.world`、`game.ui`、`clipRect` | 镜头、世界层与界面层、海床边缘 | `scenes/field.ts`、`scenes/shore.ts` |
| `game.tween`、`burst`、`shake`、`hitStop`、`flash`、`toast` | 动效与反馈 | 各画面 |
| `game.sfx`、`game.music` | 音效与音乐音量 | `audio.ts`、`music.ts` |
| `game.timeScale`、`game.random`、`game.reducedMotion` | 自动试玩速度、新航次的种子、减少动态效果 | `scenes/field.ts`、`session.ts` |
| `game.show` | 按舞台单位显示 Wing 对话框 | `scenes/shellViews.ts` |
| `createSkinUi`、`textRuns` | 修灯营地的列表和提示条、突出数字的句子 | `scenes/harborUi.ts`、`scenes/workshop.ts`、`scenes/draft.ts`、`scenes/harborOffice.ts`、`scenes/rescueView.ts` |
| `createGlyphFont` | 战场上的伤害数字和一直在变的读数 | `scenes/damageFigures.ts`、`scenes/readings.ts` |
| `textureFromPixels`、`blendMode` | 提灯、航标和影子的柔光小图 | `scenes/softLight.ts` |
| `beginRadialGradientFill`、`beginLinearGradientFill`、`smoothing` | 标题和铜印的光、光束、月光、雾带和渐隐的底板 | `scenes/screens.ts`、`scenes/field.ts`、`scenes/beaconView.ts`、`scenes/harborAir.ts`、`scenes/view.ts`、`scenes/fieldHud.ts` |
| `renderEffect`（`blurRadius`、`glow`） | 选牌时虚化战场，选中的图纸和铜印发光 | `scenes/field.ts`、`scenes/draft.ts`、`scenes/evolutionView.ts` |
| `fit: 'expand'`、`game.screen`、`game.safe`、`onScreenChange` | 铺满窗口、避开刘海 | `main.ts`、`scenes/view.ts`、`scenes/sight.ts` |
| `game.sprite`、`text`、`rect`、Graphics | 绘制 | 各画面 |

## 制作过程

首版记录。《雾港借火人》在 Egret Wing 工作室中由 AI 智能体制作，即在本机运行的 OpenAI Codex CLI（见 `wing.project.json` 的 `synthesizedBy`），依据保存在同一文件 `brief` 字段里的书面需求，基于 Egret Engine 7.0.6。智能体编写了设计文档（`design.md`）和九个里程碑的计划（`plan.json`，在 `wing.project.json` 中均已标记完成），每个里程碑都对照规则测试和平衡测试构建，并在浏览器试玩中检查（截图在 `.wing/shots/`）。`design.md` 的验收一节按时间记录了每个里程碑的实测结果，也写明了尚未完成的验收；`checks/` 保存了其中提到的素材、浏览器和设备检查。同一个智能体以风格板 `assets/style.jpg` 为基准绘制了图片，编写了首版音效和配乐配方，并合成了中英两种语言的十二句配音。代码、美术和文字与 Egret Wing 的其余部分一样，采用 Apache-2.0 许可。
