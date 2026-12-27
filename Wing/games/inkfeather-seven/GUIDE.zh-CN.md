# 墨羽七斩 · Egret Wing 模板

**回翎斩**　盯住敌人的扑线。线转青时，迎着起扑的时机，向侧面移动并按 Shift 或点羽闪，横穿出扑线。成功时将一名扑击者的基础伤害返还给它。若用掉最后一次羽闪，本次回充还会缩短最多一秒。沿线闪避，或被墙挡住没能闪出扑线，都不会触发。

触屏设备可在独立试玩页点右上角「横屏全屏」。浏览器不支持锁定方向时，请手动横拿。左拇指控制走位，右拇指轻点羽闪或按住展翅，松开落地。可从标题页退出全屏，或使用系统返回手势。

欢迎来到 Egret Wing。Wing 是运行在你自己电脑上的游戏工作室：你用文字描述一款游戏，AI 代理在白鹭引擎 7（Egret Engine 7）上设计并搭建它，Wing 负责试玩、测试，并陪你一起打磨，直到可以发布。官方模板就是这样做出来、再按 Wing 的模板标准打磨过的完整游戏：你可以玩它、读懂它是怎么做的，也可以从它出发做自己的游戏。这份导读就是其中一款的地图。不必从头读到尾：先玩一局，再读「高光时刻」和「试玩与克隆」，想改什么的时候再回来查表。

《墨羽七斩》（Inkfeather Seven）是一款横屏 3D「割草」类动作肉鸽，用水墨画成，只有一种颜色的光。白鹭剑客在一座岛上走过七分钟，身边的墨魇越聚越多：剑招自动出手，玩家决定站在哪里、什么时候借无敌羽闪穿过缺口、什么时候展翅掠过地面，以及每次升阶从三张牌里学哪一张。五种武器装进翼上的五个环；练满的武器和被动合笔成进化招式；第三、五、七分钟各来一位首领，最后一位是墨渊。每次击杀都在地上留墨，每一步都留下一条线；墨渊倒下时，满地墨迹升上天空，聚成白鹭引擎 7 的标志，随后这一局铺展成一幅画。按文件清点：2 位剑客，2 座岛共 10 处地标，3 档难度，6 种武器分 4 阶，8 种被动，4 条进化配方，5 个翼节点，9 类墨魇（5 种普通、1 种精英、3 位首领）共 7 种首领招式，7 段墨潮，800 个阵位，4 项用墨晶兑换的解锁，3 档画质，3 档命中力度，50 种合成音色，4 首生成配乐，89 条双语界面词条，24 张内容表，8 个滑杆，21 个用 Wing 建模工具在代码里搭出的模型槽（其中 11 个可绑骨骼），48 个图片槽（其中 8 个是白鹭引擎 7 官方标志），46 个音效槽和 1 个配乐槽，7 个画面，外加三羽择艺、合笔谱、暂停、设置和制作人员几层浮层，以及 `plan.json` 的 16 个系统。舞台为 960×540 横屏，支持键鼠、手柄和触屏。

## 高光时刻

游戏的需求说明首先要求一个时刻，而且要在自动试玩里看得到：最终首领倒下后，玩家留在地上的墨迹升起，在天空中聚成白鹭引擎 7 的官方标志——先是墨色，再亮起青色的神经连线与节点，最后是青色的 7 带着泛光亮起；随后这一局以俯视的水墨画呈现。

- **一局的墨。** 每次击杀都在墨魇倒下的地方印一团墨，剑客每走 0.75 米、每次羽闪、每位倒下的首领都被记下。墨迹整局留在地上：回到旧岸边，墨还在。
- **升墨。** 墨渊一死，结果立即存档，战场隐去，镜头抬高 4.1 米、后拉 8.4 米。0.7 秒起，每团墨从自己的落点揭起，沿四股墨流飞上去；2.4 秒起，每团墨落到白鹭和 EGRET ENGINE 字样上属于自己的那个像素；3.08 秒起，印出的墨色淡入，青色连线与节点从左到右亮起；3.5 秒青色的 7 开始发光，4.03 秒全亮，叠在完整的原图之上，越过泛光阈值。5.8 秒一张纸幕合上天空，6.5 秒打开战报。
- **成画。** 战报从上方画出这座岛：岛的地图，每团墨各用自己的笔刷和飞溅，每次羽闪是一道飞白，行迹是一整条连续的线，首领落点是菱形，最后一步是青色圆环。旁边的用时、击倒、行程、最高连斩和墨晶从零计数到实值。「净画」收起操作栏，方便玩家截图。

| 环节 | 位置与时机 |
| --- | --- |
| 每次击杀一团墨 | `hit`（`src/arts.ts:62–98`）：击杀时累计连斩（`:76–79`），按 `rulesets` 取墨印半径（`ordinaryInkRadius` 0.36、`eliteInkRadius` 0.85、`bossInkRadius` 1.8 米，`:80`），由敌人编号和种子选出 0–7 号笔刷，从不动用刷怪器的随机数（`:82`），并把一个 `InkMark` 放进 `run.marks`（`:83`）；击杀首领还会记下一个 `bossFalls` 落点（`:92–95`）。`inkMark` 以毫米和毫弧度存储（`src/inkRecord.ts:8–10`），存档时每团墨压成四个整数（`packMark`，`:11–14`） |
| 行迹与羽闪 | `moveHero`（`src/movement.ts:124–133`）按受墙体约束后的实际位移，每 0.75 米（`routeSpacing`）记一个行迹点；每次羽闪记下一对 `from`/`to`，终点跟着剑客走到羽闪结束（`:78`、`:134–138`） |
| 地上的墨 | `groundInk`（`src/groundInk.ts:54–99`）给八种笔刷开若干页 `InstancedMesh3D`（每页 256 个实例；手机上每页 1024 个，相邻两种笔刷共用一种形状，`:57–65`），共用一种贴着 `ink-marks` 图集的无光照材质（`:70–77`）；`draw`（`:79–95`）把每团新墨只写一次，放在世界坐标里贴地略高的位置，并为终章保留它的实例行 `{mesh, at}`（`:93`）。`combatView` 每帧调用它（`src/combatView.ts:29–32`） |
| 击杀处的墨花 | `inkFlowers.bloom`（`src/inkFlowers.ts:32–62`）重启池中的一团 `createGpuParticles3D` 粒子，花瓣贴图随连斩档位张开（`petal`，`:9–22`），沿受斩方向，首领放大 1.6 倍 |
| 提前载入标志 | 第一位首领登场时，`combatView` 启动 `prepareSkyMark`（`combatView.ts:48–51`）。它经 `wing.asset` 读取四个竖版槽位，交给浏览器解码，只有四张尺寸完全一致才采用（`src/skyMark.ts:46–67`）；手机上按 640 像素宽解码（`:34`）。缺图或尺寸不符时退回 `brand` 词条 EGRET ENGINE 7，以墨色书写、7 为青色（`:14–27`、`:62–64`） |
| 最后一击 | 墨渊的击杀把 `outcome` 设为 `won`（`arts.ts:96`），`step` 随即停止推进（`src/rules.ts:18–19`）。战场里的 `commitResult`（`src/scenes/arena.ts:132–167`）经 `finish`（`src/session.ts:85–98`）结算：凭据、钱包和 `profile.lastPainting`（`settle`，`src/state.ts:232–250`）在一次存档中一起写入；存档失败时战局停在结算中，每 1.5 秒重试（`arena.ts:133–138`）。接着剑客欢呼，画面闪一下，战斗界面隐去，`skyFinale` 开始（`:141–162`） |
| 时间轴 | `rulesets.finale` 以秒记录各个节点：`release` 0.7、`gather` 2.4、`print` 3.08、`inkFade` 3.18、`light` 3.5、`fullLight` 4.03、`paper` 5.8、`end` 6.5。`finaleFrame`（`src/finaleRules.ts:35–50`）把时间换算成每一层读取的数值 |
| 抬镜 | `frameCamera`（`src/skyFinale.ts:44–47`）在 0–0.7 秒间把镜头抬高 4.1 米、后拉 8.4 米，视线上扬到天空 |
| 摆出标志 | 0.7 秒时 `release`（`skyFinale.ts:67–100`）把泛光阈值降到 0.51、饱和度设为 0.93（`:71–75`），播放 `finaleBreath`，并在定住的镜头前 9 米处铺开品牌各层的四边形，大小适配任意横屏比例（`:77–88`）：墨层（`:89`）、完整原图（`:90`）、按 7 最上一行像素以上切成十条竖带的青色层（`:91–97`）、由 7 模糊出的柔和光晕（`:98`），以及 7 本身——以原图透明度为发光口径的自发光材质，亮到足以泛光（`:99`、`:58–60`）。光晕由 `lightSpill` 生成（`skyMark.ts:70–86`），战场的回调隐去战斗，只留下景物和墨迹实例页（`arena.ts:151–156`） |
| 墨升起、聚拢 | `flightPaths`（`skyFinale.ts:101–119`）给每团记录下的墨在墨层的不透明像素上分配一个终点（每 5 像素取样、透明度高于 150），并在四股墨流之一里分配一个聚合点；`lift`（`:121–146`）让每个实例行在 0.7–2.4 秒间从地面沿弧线升入墨流（`rise`），2.4–3.5 秒间落到终点（`join`），途中转身、变细，并从 3.18 秒起淡去（`wash`） |
| 印面与连线 | 3.08–3.5 秒墨层淡入（`print`），十条青色竖带从左到右依次亮起，每条比前一条稍晚（`:166–169`）；飞行的实例在 3.5 秒隐去（`flyInk`，`:159–163`） |
| 青色的 7 | 3.5 秒响起 `finaleSeven`（`:173–176`），3.5–4.03 秒光晕和 7 逐渐亮起（`:170–171`）；全亮后，完整原图接替拼合的墨层和青色层，发光的 7 仍叠在最上面（`holdOriginal`，`:164–166`） |
| 合纸 | 5.8 秒出现「看画卷」按钮并响起 `finalePaper`；纸幕一直合到 6.5 秒，按钮、Enter、空格或手柄 A 可立即继续（`:177–182`）；随后战场切到 `end`（`arena.ts:76–79`） |
| 成画 | `end`（`src/scenes/screens.ts:210–240`）建出 `paintingReport`（`src/paintingReport.ts:10–130`），其中 `hangPainting`（`src/paintingView.ts:28–156`）在一张画布上作画：岛的 `map-<id>` 底图，墨越多底图越淡（`:30–31`）；每次羽闪用同一图集的飞白格子加一条细青线（`:69–78`）；每团墨用自己的笔刷格子加三点干溅（`:80–95`）；行迹是一条分两遍描的连续线，来回走过的地方不会越描越黑（`:97–110`）；首领落点画成菱形图钉，相互重叠时错开，最后一点画成青色圆环（`:111–148`）。画布最后变成一张位图（`:149–155`）。用时、击倒、行程、最高连斩和墨晶从零数到实值（`paintingReport.ts:110–127`） |
| 净画 | `scroll`（`screens.ts:242–276`）展示同一张画，没有操作栏，以横版标志和种子号落款（`paintingReport.ts:24–27`）；整幅画就是返回键（`screens.ts:259–266`） |
| 还没有画的时候 | 尚无存档画卷时打开战报或净画，会在雪岭古寺用种子 1、在一份临时档案上另跑一局（`examplePainting`，`src/examplePainting.ts:9–30`），战报标注「示范战报」 |
| 状态报告 | `main.ts:35–48` 把 `phase` 报为 `settling`、`finale`、`mounting` 和 `results`，终章另报 `finaleSeconds`、`finaleInkRows`、`finaleCamera`、`finaleGather` 和 `finaleLight`（`skyFinale.ts:183–184`） |

**官方标志。** `assets/brand/` 里是白鹭引擎 7 的官方标志，原样取自 Wing 的 `public/brand/png/`（视觉识别 v1.0），下表写明了每个文件是什么。这些图片不得重画、改色、描边、裁切或仿制，只能按原比例缩放。游戏通过各自的 `sprite2d` 槽位读取它们，槽位里放的就是原始文件：

| 槽位 | 文件 | 用在 |
| --- | --- | --- |
| `egret7-horizontal-zh`、`egret7-horizontal-en` | 浅底用横版标志 | `horizontalBrand`（`src/brand.ts:6–48`），随语言切换：题屏（300×112 范围，`screens.ts:62`）、行前选卷和翼谱（184×52，`:160`、`:172`）、净画落款（204×64，`paintingReport.ts:24`） |
| `egret7-horizontal-zh-reverse`、`egret7-horizontal-en-reverse` | 深底用横版标志 | 墨晶匣（`screens.ts:183`） |
| `egret7-stacked-en-ink` | 竖版主标的墨色部分：白鹭和字样 | 飞墨的落点，以及印出的墨层（`skyFinale.ts:89`、`:102–106`） |
| `egret7-stacked-en-teal` | 竖版主标的青色部分：连线、五个节点和 7 | 墨落定后亮起的十条竖带；7 所在的行留给下一层（`:91–97`） |
| `egret7-stacked-en-seven` | 单独的 7 | 最后、最亮的一层及其光晕（`:98–99`） |
| `egret7-stacked-en` | 完整的竖版主标 | 7 全亮后整幅显示（`:90`、`:164–166`） |

三个分层与完整主标同尺寸（1600 × 1444），逐像素对齐，所以 `prepareSkyMark` 拒收尺寸不一的组合；创作者要替换其中一层，就要换上同一版本的整组源图。`horizontalBrand` 用浏览器自带的解码器按屏幕像素密度解码 PNG，小尺寸的标志也保持清晰（`brand.ts:16–39`），文件不存在时以文字写出 EGRET ENGINE 7（`:44–47`）。

**减少动态。** 开启 Wing 的「减少晃动和闪光」（`wing.settings.values.calm`）或系统的减少动态偏好（`game.reducedMotion`）时，镜头停在战斗结束的位置，墨不再飞起（地上的墨在 0.7 秒隐去），墨层在 0.7–2.4 秒间淡入，十条青色竖带一起亮起，7 仍在原来的时刻亮起（`finaleRules.ts:37–43`；`skyFinale.ts:152–155`、`:169`）；最后一击不闪屏（`arena.ts:142`）。设计文档「验收」一节提出的要求与此相同。

**自动试玩里。** Wing 自己试玩时（`wing.autoplay`），`menuPilot` 依次走过题屏、行前选卷、翼谱并返回，选中雪岭古寺后出征（`src/autoplay.ts:257–282`；`roster.ts:143–144`），种子为 1（`session.ts:67`）。战斗中剑客由 `steer`（`autoplay.ts:190–231`）驾驶，发出的正是玩家用的摇杆、羽闪、滑翔和选牌输入；战斗以 320 倍速推进，每帧最多花 4 毫秒计算战步（`arena.ts:187–194`、`:223`），只在 `previewHold`（`src/previewHold.ts:7–43`）要求的时刻放慢：每位首领登场按手动时长的三分之一，其首个预兆 0.16 秒，第五分钟和第六分钟各自的首次墨晶回充 1.3 秒，每种进化的第一笔 0.32 秒，首只墨犬 0.18 秒，首个精英、七斩、羽闪和起飞各 0.10 秒，墨渊体力降到 13% 时 0.22 秒。第一手牌保持可读 1 秒（`choiceView.ts:198–200`）；之后的手牌直接选定、不再展示（`arena.ts:206–209`）。终章以两倍速播放，共 3.25 秒（`arena.ts:160`）。之后试玩打开净画、返回，再打开墨晶匣，用本局所得把买得起的都买下，最后回到战报（`autoplay.ts:257–260`；`buyFirstAvailable`，`src/crystalCase.ts:103–109`）。

## 试玩与克隆

初次试玩，点墨痕上的「入岛」。到了竹林墨湖，左手推摇杆，右手按住「展翅」。只松开「展翅」，墨羽应当落地，继续往前走。

**角色试镜。** 在开场先看墨羽背面的青绦、翅上圆环和墨蚁的朱砂眼。变向时头部先转，青绦稍后跟随。墨渊举掌时，两侧留出面具轮廓。检查这些动作时保持相机、速度和碰撞不变。

模型分别在 `src/moyu.ts` 和 `src/ink-beasts.ts` 中生成，使用 `src/ink-surface.ts` 和本项目定制的 `src/kit/model3d.ts`。保留这两个文件的配套版本。主角和首领共享一张运行时生成的 256×128 飞白纹理。触屏战斗保留墨渊完整模型，普通墨蚁共用简化实例。高密度屏幕优先在 1.5 倍和 70 万像素范围内提高采样，若一组 36 次前台帧间隔中至少 6 次超过画质降档阈值，本场关闭额外采样。该上限只限制新增采样。

**墨羽的动作。** 用 WASD 变向，轻按 Shift 看收腿和掠翼，按住空格起飞，松开落地。60 Hz 下，墨羽从静止到全速需要五步，松开方向后四步收住。横扫时肩翼转向目标，双脚保留移动方向。命中点会闪过一道短促的白色锋芒，撞击声随目标位置偏向左右。开启减少动态会关闭这道亮光和命中回弹。

羽闪锁向或回充结束前 100 毫秒内按下按键，会在允许的第一步触发一次羽闪。按住不会连发，暂停、选招或窗口失焦会清除暂存。青色血条显示当前体力，朱色残影标出刚损失的部分。开启减少动态后，残影立即消失。

| 操作 | 键鼠 | 手柄 | 触屏 |
| --- | --- | --- | --- |
| 移动 | WASD 或方向键 | 左摇杆 | 左下角摇杆 |
| 羽闪（两枚充能） | Shift 或鼠标右键 | RB | 右下角「羽闪」键 |
| 滑翔 | 按住空格 | 按住 A | 按住「羽闪」旁的「展翅」键 |
| 攻击 | 自动 | 自动 | 自动 |
| 选牌 | 1 / 2 / 3、← → 或 Tab，Enter 习得；Q 打开合笔谱 | 十字键、A；Y 打开合笔谱 | 点牌，再点「习得此艺」 |
| 菜单 | 方向键或 Tab 移动，Enter 或空格使用，Esc 或退格返回 | 十字键、A、B | 点按 |
| 暂停、保存并离开 | Esc | Start | 右上角暂停键 |

战场在 `readControls`（`src/scenes/arena.ts:168–183`）中读取输入：键盘、手柄左摇杆和触屏摇杆都经 `game.keys.axis()` 汇成同一个方向轴；羽闪是一次按下，正好留给一个固定战步，所以比一个战步还短的点击也会生效（`:92–94`、`:198–199`）。触屏摇杆和两个按键在 `arenaHud` 中创建（`src/arenaHud.ts:262–286`），它们按下的就是 `shift` 和 `space` 两个键，每个触点各有自己的指针归属。触屏设备或手机大小的窗口会显示它们，并随最后使用的输入方式切换（`:288–315`）。底部的教学条依次提示移动、羽闪和滑翔（`:455–471`）。三羽择艺的按键在 `choiceView` 中读取（`src/choiceView.ts:202–206`），菜单的按键在 `menuKeys` 中读取（`src/interface.ts:183–196`）。

题屏是湖岸。「入岛」用存档里的剑客、岛屿和难度开一局，有未完行程时是「继续战斗」；旁边是「行前选卷」（选岛、剑客和难度，并可浏览翼谱和合笔谱）、「墨晶匣」、有未完行程时需要确认的「重新出征」、已有画卷时的最近画卷，以及 Wing 的设置和制作人员。一局结束于水墨战报，那里有「再入岛」、「净画」、墨晶匣和回题屏。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」、「导读」（就是这份文档）和「克隆为我的项目」。克隆会生成一个属于你的项目，模板本身保持不变。这款游戏基于 `action3d` 骨架搭建（`wing.project.json` 的 `skeleton`），类型是 `survivors`（`gameGenre`）。作为官方模板，它的 `wing.project.json` 用 `exampleOf` 写明自己是哪个骨架的范例。新游戏从这个骨架开始时，Wing 会把这款模板的 `src/`、`tests/`、两种语言的设计文档和这份导读、`plan.json`、`tables.json` 和 `release.json` 交给代理作为范例，但不包括美术；同一骨架有多个范例模板时，取自身类型在新需求说明的类型排序中最靠前的那一个（Wing 的 `server/game-studio.mjs` 中的 `templateFit` 和 `copyTemplateExample`）。

### 调整代码白鹭的动作

`src/models.ts` 为墨羽和雪羽造型分别建立左右翼关节 `pinion-left` 和 `pinion-right`。`src/wingMotionView.ts` 控制双翼和贴地投影。两种造型都要检查转身、冲刺、落地和受击，再开启减少动态效果复看。动作偏移不改变碰撞和伤害。带有 `moyu-rig` 的替换模型仍可使用自己的动画和挂点。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：960×540、带暂停键和纸色背景的 `wingPlay3d`。只做一次：`initialize`（数据表和存档）、合成音色、界面主题、外壳布局和各个画面。每帧：`wing.scenes.step`、切换语言时重建画面，以及用渲染与画质数据、`report`、当前画面、阶段和所选地图、角色、难度调用 `wing.state`（`:42–49`） |
| `src/stage.ts` | `W`、`H`（960、540），`phoneMedia` 和 `mobilePresentation`：触屏或不超过 900×500 的窗口 |
| `src/data.ts` | `loadContent`（经 `wing.table` 读取每张表）、`artUrl`（槽位文件，否则用包内文件；纸张、地图、牌面和肖像为 JPEG）、`groundWashUrl`、`headlandsUrl`、`localName` |
| `src/content.ts` | 每张表的行类型和 `Content`；`compileContent`（校验、解锁关联、卡面文字、按时间排序的波次与首领、首领别名、按行为划分的波次池、带地标的地图）；`forExpedition`，为一局绑定地图和难度 |
| `src/behaviorColumns.ts` | `validateBehaviorColumns`：每种武器、敌人、首领和进化行为所需的列，在载表时检查 |
| `src/state.ts` | `Run`、`Profile`、`Painting` 和 `Save` 数据模型；`newProfile`、`newRun`、`buyUnlock`、`canSelectCharacter`、`settle`（墨晶、凭据和画卷）、`snapshot`、`restore`（各部分分别校验）、`report`（发给 Wing 的数值） |
| `src/session.ts` | 唯一的 `session`（内容、战局、档案）；`initialize`、`save`、`finish`（先存档再公布结算）、`beginRun`、`start`、`resume`、`purchaseUnlock`、`selectCharacter`、`selectExpedition`、`completeTutorial`；统计事件的调用 |
| `src/runMoments.ts` | `runMetrics`（每个统计事件的字段）和 `learnedControls`（教学的四个动作） |
| `src/rules.ts` | `step(run, content, input)`：战斗唯一的固定步入口，战场、自动试玩和测试共用 |
| `src/movement.ts` | `moveHero`（奔跑、羽闪、滑翔、落地、行迹取样），`constrain` 和 `displace`（岸线、湖面和墙体） |
| `src/navigation.ts` | `walkable`、`excludeWalls`、`crossesWall`、`clearSegment`（视线与通行）和 `waypoint`（绕墙、绕湖的共享可见图） |
| `src/combat.ts` | `CombatEvent` 和 `makeEvent`：规则发给画面、声音和战报的事实 |
| `src/tides.ts` | `tide`：首领登场、本分钟的波次、开局冲阵、精英、预留席位、第一只墨犬和按小数累计的刷怪 |
| `src/formation.ts` | `claimSeat`：从存活名单重建，为每个新敌分配空闲阵位 |
| `src/hordeGrid.ts` | 3 米空间格：`nearbyFoes`、`separateCrowd`，以及围困时的 `musterSurround`、`holdSurroundSeat` |
| `src/hunt.ts` | 普通墨魇：`actEnemy`、`hunt`（追击、预告、扑击、砸地、射箭、精英双线）、`armHazard`、`advanceHazards`（弹道和爆圈） |
| `src/enemyContact.ts` | `chase`（绕湖绕墙，围困时前排各占接触点）和 `wound`（按攻击高度判定羽闪与滑翔免伤，受伤保护） |
| `src/bosses.ts` | `actBoss`（两阶段、招式顺序、预告、出手、收招），`bossGroundContains`（碰撞、绘制和试玩共用的同一个落点形状） |
| `src/arts.ts` | 六式武器：`advanceArts`、`nearest`、`hit`（伤害、击杀、连斩、墨印、掉羽、首领、胜利）、扇面、羽镖、青雷、墨旋涡、七斩与 `sevenStroke`，以及进化后的回扫、续穿、回拉和溅射 |
| `src/artStats.ts` | `passive`（同一效果的被动按行、按阶相加）、`rawPower` |
| `src/growth.ts` | `dropFeather`、`advanceGrowth`（拾取、升阶、满阶凝晶及其回充）、`xpNeeded`、`rank`、`evolutionProgress`、`choose` |
| `src/inkRecord.ts` | `inkMark`、`packMark`、`unpackMark`：墨印的整数编码 |
| `src/finaleRules.ts` | `FinaleTiming`、`advanceFinale`、`shouldShowFinale`、`finaleFrame`、`smooth` |
| `src/combatFeel.ts` | `impactFor`、`strikeWindows`（按 0.1 秒窗口归并命中）、`battleLayers`（音乐强度）、`adaptiveTier`（按帧时调整画质） |
| `src/battleReadability.ts` | `noticeChannel`（同一时刻只有一条题字，按优先级替换）、`damageSize`、`numberPosition` |
| `src/brushRules.ts` | `brushBudget`（各档残影数量）、`nibPressure`、`trailClock`、`foeTone`、`foeSize` |
| `src/autoplay.ts` | `pickArt` 和 `steer`（两种走法），`previewActions`（快进时普通命中、斩倒、拾羽、涡击、溅雷和穿羽各自每 90 毫秒最多演出一次，其他动作每类每帧至多两次，首领信号全部保留），`menuPilot`（自动试玩在各画面间的路线） |
| `src/previewHold.ts` | `previewHold`：自动试玩在哪里放慢 |
| `src/examplePainting.ts` | `examplePainting`：在第一局真实战报之前用于展示的示范局 |
| `src/scenes/screens.ts` | 注册 `title`、`chart`、`arts`、`case`、`end` 和 `scroll` |
| `src/scenes/arena.ts` | 注册 `arena`：岛屿、由累加器推进的固定战步、输入、命中反馈、慢动作、题字、存档、统计、结算和终章；`arenaRenderSnapshot` |
| `src/world.ts` | `makeHero`、`makeFoe`、`makeFeather`（模型槽）、`makeIsland`；湖岛：地形、水面、竹影倒映的波纹、景物，以及手机上景物的实例化 |
| `src/templeWorld.ts` | `makeTemple`：古寺的地形、台基、山门、回廊、钟亭、断阶，以及挡住视线的建筑的淡隐：从当前透明度起各用 0.42 秒淡出或淡入，名为 `temple-feet` 的柱础保持不透明（`templeWorld.ts:175–205`） |
| `src/models.ts` | 两位剑客、九类墨魇、经验羽、岩石、竹子、芦苇和湖岸山体的建模工具模型 |
| `src/templeModels.ts` | 山门、回廊、钟亭、断阶和古寺台基的建模工具模型；柱础是名为 `temple-feet` 的部件（`:9–12`、`:61–62`） |
| `src/kit/model3d.ts` | Wing 的建模工具：`defineModel`、部件构造器、`worldLook`；Wing 会把它写进自己的 3D 游戏 |
| `src/shorePainting.ts` | `weatheredStone`、`paintRidges`（远景长卷及其山脚）、`paintShingle`、`paintGroundStrokes`、`bankMist` |
| `src/paintedHeadlands.ts` | 从同一幅透明画中切出的三层墨色山峦，按米定位 |
| `src/landPigment.ts` | `groundWash`（固定在世界坐标上的颜料）、`mountainWashes`、`paperRepeat`（湖岛每 18 米、雪地每 21 米） |
| `src/terrainPaper.ts` | `terrainPaper`（立即可用的程序生成宣纸）和 `loadPaintedPaper`（加载后替换它的手绘地面） |
| `src/shoreCamera.ts` | `shoreCamera`（视角 50°、高 6.7 米、后 13.45 米、看向锚点上方 1.89 米）和七斩的中心 `groundCenterZ` |
| `src/combatView.ts` | `combatView`：把下面这些视图连起来，把事件分发给它们，负责命中反馈和标志的提前载入 |
| `src/crowdView.ts` | `crowdView`：每只墨魇的姿态（行走、预告、受击后仰、前倾），由其种类的 `slotField` 绘制 |
| `src/slotField.ts` | `slotField`：某一种类的内置模型按每页 256 个实例绘制；槽位放入替换模型后，每只墨魇改为独立角色 |
| `src/instanceRows.ts` | `InstanceRows`：本帧每个可见编号对应的实例行 |
| `src/bossPose.ts` | `poseBoss`：在预告和收招时转动首领模型的命名关节 |
| `src/threatView.ts` | `threatView`：地上的每种预兆（扑线箭头、砸地圈、弓线、精英双线、首领地线、瓦片、卷岸、落砚）、弹道、爆圈及其声音 |
| `src/weaponView.ts` | `weaponView`：六式武器及其进化的笔锋、羽镖尾迹、青雷电弧及其声音 |
| `src/wingMotionView.ts` | `wingMotionView`：翅膀姿态，刀尖和两侧翼尖的三条拖尾，影子，羽闪、滑翔、落地的飞溅和风声循环 |
| `src/growthView.ts` | `growthView`：经验羽（按槽位）、翼上的五个环、上行的拾取音和墨晶闪光 |
| `src/groundInk.ts` | `groundInk`：地上的实例化墨迹 |
| `src/inkFlowers.ts` | `inkFlowers`（击杀时按连斩档位的 GPU 墨花）和 `featherGlints` |
| `src/damageInk.ts` | `damageInk`：飘字 |
| `src/battleNotices.ts` | `battleNotices`：左侧状态栏与暂停键之间唯一的一条题字 |
| `src/bossPresentation.ts` | `closestBoss`、`bossPresentation`：首领配乐与强度、登场镜头、四周墨压、首领音效 |
| `src/bossEntrance.ts` | `shotFor`、`presentationShot`、`entranceFrame`：首领登场的推镜、停留和收回 |
| `src/arenaHud.ts` | `arenaHud`：体力、翼槽、经验、波次战钟、连斩、带招式提示的首领条、羽闪充能、触屏操作和教学条 |
| `src/arenaQuality.ts` | `arenaQuality`：按实测帧时调整画质档位及其像素比、阴影、泛光和水面；`arenaQualityTier`、`arenaQualitySnapshot` |
| `src/skyFinale.ts` | `skyFinale`：墨升起、聚成标志 |
| `src/skyMark.ts` | `prepareSkyMark`、`lightSpill`、`firstPaintedRow` |
| `src/brand.ts` | `horizontalBrand`：按屏幕像素密度显示的横版标志 |
| `src/paintingReport.ts` | `paintingReport`：战报和净画用的画纸 |
| `src/paintingView.ts` | `hangPainting`：俯视画卷 |
| `src/choiceView.ts` | `choiceView`：三羽择艺 |
| `src/recipeBook.ts` | `recipeBook`：盖在翼谱或三羽择艺上的合笔谱 |
| `src/roster.ts` | `roster`：行前选卷（岛屿、地标、剑客、难度、出征） |
| `src/artGallery.ts` | `prepareGallery`、`artGallery`：翼谱 |
| `src/galleryPage.ts` | `galleryPage`：图片全部就绪后才替换的翻页 |
| `src/illustration.ts` | `galleryIllustrations`、`illustration`：共用同一份解码贴图的图块 |
| `src/crystalCase.ts` | `crystalCase`：墨晶匣，以及供自动试玩用的 `buyFirstAvailable` |
| `src/interface.ts` | 调色板与 `theme`、`block`、`words`、`placeArt`、`action`、`confirmNewRun`、`menuKeys` |
| `src/shellLayout.ts` | `fitShell`：把 Wing 的暂停、设置和制作人员卡片排进游戏的版式 |
| `src/sound.ts` | `voices`（把 `sounds` 表交给 `game.sfx`）、`music`（把 `music` 的一行交给 `game.music`） |

`game.mjs` 只导入 `src/main.ts`。`types/` 存放引擎的类型声明，`tsconfig.json` 把导入映射到它们。下文提到模块时省略 `src/` 前缀。

**画面。** 共七个场景：`title`、`chart`（行前选卷）、`arts`（翼谱）、`case`（墨晶匣）、`arena`、`end`（战报）和 `scroll`（净画）。三羽择艺和合笔谱是战场和翼谱上的浮层；暂停、设置和制作人员由 Wing 提供，经 `fitShell` 排版。

**状态。** 一局就是一个 `Run`（`state.ts:102–146`）：地图、难度、角色、出发时已拥有的解锁、种子和随机状态、战步计数、体力、位置与速度、羽闪和滑翔状态、等级、经验、经验羽、手牌、武器及其阶位、被动、进化、在飞的武器、墨魇与危险物、波次、阵位与围困、连斩、各项计数，以及画卷记录（`route`、`marks`、`dashes`、`bossFalls`）。`Profile` 保存钱包、累计墨晶、解锁、下一局的选择、按出战编号存放的凭据和 `lastPainting`。`session.ts` 经 `wing.progress` 把两者存进 `auto` 存档（第 1 版）：出发时、每 15 个战斗秒、发牌时、首领登场、半血和倒下时、「保存并返回题屏」时、结算时和购买时（`arena.ts:61–72`、`:210–213`、`:390–404`；`session.ts:25–34`）。`restore` 分别读取档案、最近画卷和战局，某一部分损坏只会丢掉它自己（`state.ts:318–346`）。

**规则与视图。** 所有输入、自动试玩和测试都经过 `step`（`rules.ts:15–39`），每步 1/60 秒：有待选手牌时等待选牌；否则依次推进连斩计时、`moveHero`、`tide`、围困、每只墨魇的 `actEnemy`、敌群间距、危险物、`advanceArts`，体力耗尽即判负，最后是 `advanceGrowth`。规则模块不加载任何引擎对象，测试可以直接导入。视图只读取战局和每一步的事件：战场用累加器推进战步（`arena.ts:184–228`），再把事件交给 `combatView`。

## 系统

测试文件在 `tests/` 下；`tests/fixture.ts` 为它们从 `tables.json` 编译内容。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 行走与生还（`travelMeters`） | `moveHero`、`constrain`（`movement.ts`）；`wound`（`enemyContact.ts`）；`readControls`（`scenes/arena.ts`）；`session.ts` 中的存档 | `characters`（`speed`、`accelSeconds`、`brakeSeconds`、`hp`）、`rulesets`（`heroRadius`、`protection`）、`maps` | `movement-survival.test.ts`、`settlement.test.ts` |
| 自动剑招（`weaponDamage`） | `advanceArts`、`nearest`、`hit`、`fan`（`arts.ts`）；`rawPower` | `weapons`、`weaponRanks` | `auto-sweep.test.ts`、`arts.test.ts`、`chain.test.ts` |
| 战果结算（`lifetimeCrystalsEarned`） | `settle`、`crystalReward`（`state.ts:224–250`）；`finish`（`session.ts`）；`commitResult`（`scenes/arena.ts`） | `rulesets`（`antsPerCrystal`、`eliteCrystals`、`bossCrystals`、`victoryCrystals`）、`difficulties.reward` | `settlement.test.ts`、`painting.test.ts` |
| 双蓄羽闪（`dashCharges`） | `moveHero`（`movement.ts:55–58`、`:77–87`）；`canReceiveHit`（`enemyContact.ts:33–36`）；`wingMotionView`；`arenaHud` 中的充能刻度 | `mobility`（`chargeCount`、`dashMeters`、`dashSeconds`、`dashImmuneSeconds`、`rechargeSeconds`）、`recharge` 被动 | `wing-motion.test.ts` |
| 展翅滑翔（`glideMeters`） | `moveHero`（`movement.ts:60–98`）；`canReceiveHit`（地面攻击打不中，高位弹能打中） | `mobility`（`holdSeconds`、`glideSeconds`、`glideHeight`、`glideSpeed`、`landingCooldown`、`liftSeconds`、`settleSeconds`） | `wing-motion.test.ts` |
| 七分钟墨潮（`pressurePerMinute`） | `tide`、`spawn`（`tides.ts`）；`claimSeat` | `waves`、`openingRush`、`formationSeats`、`difficulties.spawn`、`rulesets`（`spawnInner`、`spawnOuter`、`formation*`、`spawnClearance`） | `seven-tides.test.ts`、`movement-survival.test.ts` |
| 墨魇围猎（`incomingDamage`） | `actEnemy`、`hunt`、`armHazard`、`advanceHazards`（`hunt.ts`）；`chase`、`wound`；`threatView` | `enemies`、`difficulties.damage` | `ink-hunt.test.ts` |
| 吸羽成长（`xpCollected`） | `dropFeather`、`advanceGrowth`、`xpNeeded`（`growth.ts`）；`growthView` | `enemies.xp`、`rulesets`（`xpBase`、`xpStep`、`maxLevel`、`pickupRadius`、`pickupSpeed`、`bundleThreshold`、`bundleCell`、`overflowXpPerCrystal`、`overflowChargeSeconds`、`pickupMusic`） | `growth.test.ts` |
| 五节点择艺（`occupiedNodes`） | `offerNext`、`eligible`、`choose`（`growth.ts:47–105`）；`choiceView`；`growthView` 中的翼环；`arenaHud` 中的槽位 | `wingNodes`、`weapons`、`passives`、`rulesets.pickCount` | `growth.test.ts`、`template-content.test.ts` |
| 墨晶解锁（`ownedUnlocks`） | `buyUnlock`、`canSelectCharacter`、`newRun` 中的起式（`state.ts:185–207`）；`purchaseUnlock`；`crystalCase`；`roster` | `unlocks`、`characters` | `unlocks.test.ts` |
| 合笔进化（`evolvedWeapons`） | `evolutionProgress`、`readyRecipes`、`choose`（`growth.ts`）；`arts.ts` 中的进化分支；`recipeBook`；`weaponView` | `evolutions` | `evolutions.test.ts`、`evolved-arts.test.ts`、`evolution-pilot.test.ts` |
| 三关首领（`bossesDefeated`） | `tide` 中的首领登场（`tides.ts:57–68`）；`actBoss`、`bossGroundContains`（`bosses.ts`）；`bossPresentation`、`bossEntrance`、`bossPose` | `bosses`、`bossMoves`，`enemies` 中的 `reed`、`eave` 和 `abyss` 行 | `three-bosses.test.ts`、`finale.test.ts` |
| 双岛出征（`activeMapId`） | `forExpedition`（`content.ts:451–461`）、`selectExpedition`、`newRun`；`roster`；`makeIsland`、`makeTemple`；`navigation.ts` | `maps`、`landmarks`、`difficulties` | `islands.test.ts`、`land-pigment.test.ts` |
| 百敌同阵（`peakHordeSize`） | `tide` 中的上限；`claimSeat`；`hordeGrid.ts`；`crowdView`、`slotField`、`InstanceRows`；`arenaQuality` | `waves`（`cap`、`desktopCap`）、`formationSeats`、`qualityTiers`、`rulesets`（`crowd*`、`surround*`、`attackSeats`、`attackRelaySeconds`） | `formation.test.ts`、`instance-rows.test.ts`、`brush-presentation.test.ts` |
| 连斩留墨（`bestCombo`） | `hit` 中的连斩与墨印（`arts.ts:74–86`）；`groundInk`、`inkFlowers`；`combatFeel` | `rulesets`（`comboSeconds`、`comboThresholds`、`*InkRadius`、`comboSounds`）、`impacts` | `combo-ink.test.ts`、`combat-feel.test.ts`、`battle-readability.test.ts` |
| 战迹成画（`lastPaintingId`） | `settle`、`snapshot`、`restore`（`state.ts`）；`skyFinale`、`skyMark`；`paintingReport`、`paintingView`；`examplePainting` | `rulesets`（`finale`、`routeSpacing`）、`maps.chart` | `painting.test.ts`、`finale.test.ts` |

每个检查键都由 `main.ts:42–49` 每帧发送：`report`（`state.ts:347–367`）带上 `travelMeters`、`weaponDamage`、`lifetimeCrystalsEarned`、`dashCharges`、`glideMeters`、`pressurePerMinute`、`incomingDamage`、`xpCollected`、`occupiedNodes`、`ownedUnlocks`、`evolvedWeapons`、`bossesDefeated`、`activeMapId`、`peakHordeSize`、`bestCombo` 和 `lastPaintingId`，以及胜负、等级、体力、钱包、墨魇、危险物、连斩和羽闪状态；`main.ts` 再补上当前画面、`phase` 以及渲染和画质数据。`outcome` 在战斗分出胜负之前、以及结算尚未存档时都保持 `playing`。Wing 的试玩会检查每个键是否按 `plan.json` 的预期变化或增加。另有两个横跨各系统的测试：`behavior-columns.test.ts`（缺列时在载表阶段指出）和 `gallery-page.test.ts`（翼谱在图片加载期间保留原页）。

## 内容即数据

`tables.json` 有 24 张表，每张由 `label` 和 `rows` 组成。`loadContent`（`data.ts:23–25`）逐张向 `wing.table` 读取，`compileContent`（`content.ts:365–447`）据此建出所有模块读取的 `Content`；在 Wing 中编辑过的行就是 `wing.table` 返回的内容。测试从 `tables.json` 建出同样的 `Content`（`tests/fixture.ts:4–5`）。

| 表 | 行数 | 一行是 | 列 | 读取者 |
| --- | ---: | --- | --- | --- |
| `characters` | 2 | 一位剑客 | `id`、`zh`、`en`、`model`、`portrait`、`hp`、`speed`、`accelSeconds`、`brakeSeconds`、`weapon` | `newRun`、`moveHero`、`makeHero`、`roster`、战报、墨晶回充 |
| `unlocks` | 4 | 墨晶匣中的一项 | `id`、`zh`、`en`、`descriptionZh`、`descriptionEn`（含 `{amount}`、`{hp}`、`{speed}`）、`price`、`kind`（`weapon`、`passive`、`character`）、`target`、`icon` | `compileContent`（关联与文字）、`buyUnlock`、`newRun`、`eligible`、`crystalCase`、`roster` |
| `maps` | 2 | 一座岛 | `id`、`zh`、`en`、`terrain`（`lake`、`temple`）、`halfWidth`、`halfDepth`、`waterX`、`waterZ`、`startX`、`startZ`、`chart`、`firstAnt`、`entrances`、`obstacles`、`routes`、`pilotRoute` | `forExpedition`、`movement.ts`、`navigation.ts`、`tides.ts`、`makeIsland`、`autoplay.ts`、`hangPainting`、`roster` |
| `landmarks` | 10 | 一处地名 | `id`、`map`、`x`、`z`、`zh`、`en`、`scenery` | `compileContent`（挂到所属地图）、湖岛景物（`world.ts:235–268`）、古寺建筑（`templeWorld.ts:136–161`）、钟声（`arena.ts:86`）、行前选卷的图钉 |
| `difficulties` | 3 | 一档墨色浓淡 | `id`、`zh`、`en`、`hp`、`damage`、`spawn`、`reward` | `forExpedition` → `spawn`（体力）、`wound`（伤害）、`tide`（速率）、`crystalReward`（收益）；`roster` |
| `weapons` | 6 | 一式自动剑招 | `id`、`zh`、`en`、`icon`、`descriptionZh`、`descriptionEn`、`behavior`、`damage`、`range`、`cooldown`、`minLevel`、`strongPriority`、`casualPriority`，以及按行为所需的 `arc`、`shots`、`speed`、`lifetime`、`radius`、`interval`、`ticks`、`jumps`、`jumpRange`、`retention`、`knockback`、`segmentSeconds`、`strokeWidth`、`path` | `advanceArts`、`rawPower`、`eligible`、`pickArt`、`choiceView`、`artGallery`、战报 |
| `evolutions` | 4 | 一条合笔配方 | `id`、`zh`、`en`、`icon`、`main`、`support`、`passive`、`descriptionZh`、`descriptionEn`、`detailZh`、`detailEn`、`params` | `readyRecipes`、`choose`、`advanceArts`、`recipeBook`、`choiceView`、战报 |
| `weaponRanks` | 4 | 一个阶位 | `id`、`rank`、`multiplier` | `rawPower`，`eligible` 和 `evolutionProgress`（取最高阶），`choiceView` |
| `passives` | 8 | 一种被动 | `id`、`zh`、`en`、`icon`、`descriptionZh`、`descriptionEn`、`effect`、`amount`、`maxRank`、`unit`、`strongPriority`、`casualPriority` | `passive`（`artStats.ts:5–9`）、`eligible`、`choose`、`choiceView`、`artGallery` |
| `wingNodes` | 5 | 翼上的一个环 | `id`、`order`、`x`、`y`、`z`、`hudX`、`hudY` | `eligible`（槽位数）、`growthView` 中的翼环、`arenaHud` 中的槽位、`choiceView` 中牌飞回的位置 |
| `mobility` | 1 | 双翼 | `id`、`chargeCount`、`dashMeters`、`dashSeconds`、`dashImmuneSeconds`、`rechargeSeconds`、`holdSeconds`、`glideSeconds`、`glideHeight`、`glideSpeed`、`landingCooldown`、`liftSeconds`、`settleSeconds` | `moveHero`、`newRun`、`arenaHud`、`wingMotionView` |
| `openingRush` | 4 | 第一列中的一只 | `id`、`enemy`、`offsetX`、`offsetZ`，前锋另有 `rush`、`tellSeconds`、`reach`、`speed` | 第一个战步的 `tide`（`tides.ts:75–87`） |
| `enemies` | 9 | 一类墨魇 | `id`、`zh`、`en`、`model`、`behavior`、`hp`、`speed`、`damage`、`xp`，以及按行为所需的 `reach`、`castRange`、`tell`、`range`、`rushSpeed`、`recovery`、`attackEvery`、`armor`、`rearArc`、`pushFactor`、`projectileRadius`、`projectileSpeed`、`keepAway`、`width`、`offset`、`defeatLine` | `hunt.ts`、`enemyContact.ts`、`bosses.ts`、`tides.ts`、`hit`、`crowdView`、`threatView`、战报 |
| `bosses` | 3 | 一次首领登场 | `id`、`enemy`、`second`、`final`、`phaseAt`、`tell`、`secondaryTell`、`fanTell`、`attackEvery`、`recovery`、`castRange`、`length`、`width`、`radius`、`gap`、`spread`、`fanShots`、`projectileSpeed`、`projectileRadius`、`shot`、`arrival`、`change`、`score` | `tide`、`actBoss`、`bossPresentation`、`bossEntrance`、`arenaHud`、`previewHold` |
| `waves` | 7 | 墨潮的一分钟 | `id`、`zh`、`en`、`second`、`rate`、`cap`、`desktopCap`、`weights`（按行为）、`elites`，第一波另有 `openingEnemy`、`introEnemy`、`introSecond` | `tide`、`claimSeat`（取最后一波的上限）、`holdSurroundSeat`、波次战钟 |
| `formationSeats` | 800 | 敌群中的一个阵位 | `id`、`direction`、`entryX`、`entryZ`、`denseX`、`denseZ` | `claimSeat`、`spawn`、`separateCrowd`、`holdSurroundSeat`、`crowdView` |
| `rulesets` | 1 | 规则 | `id` 及另外 60 列：战步，默认地图、难度和角色，两种走法，经验与等级，满阶凝晶，选牌，拾取，受伤保护，墨晶收益，刷怪，连斩与墨印，画质阈值，敌群与围困，终章节点，教学，命中窗口，减少动态的下限，音乐，存档间隔 | 所有规则模块、视图和自动试玩 |
| `strings` | 89 | 一条界面词句 | `id`、`zh`、`en` | `wing.text` |
| `credits` | 3 | 一条署名 | `id`、`role`、`roleZh`、`roleEn`、`nameZh`、`nameEn` | Wing 的制作人员面板；创作者可以在这里写上自己的名字 |
| `bossMoves` | 7 | 一式首领招式的提示 | `id`、`zh`、`en` | 首领条上的招式提示（`arenaHud.ts:195`） |
| `qualityTiers` | 3 | 一档画质 | `id`、`pixelRatio`、`reflectionSize`、`reflectionInterval`、`particles`、`damageLabels`、`shadow`，低档另有 `phone`，即手机改用的数值（`arenaQuality.ts:43`） | `arenaQuality`、`inkFlowers`、`damageInk`、湖面 |
| `impacts` | 3 | 一档伤害 | `id`、`damage`、`shake`、`freeze`、`fontSize` | `impactFor`、`damageSize`、`damageInk` |
| `sounds` | 50 | 一种合成音色 | `id`、`patch`（一个配方或多层配方） | `voices`（`sound.ts:4–6`） |
| `music` | 4 | 一首生成配乐 | `id`、`mood`、`seed`、`tempo`、`bars`、`intensity`、`highIntensity`、`choiceIntensity` | `music`（`sound.ts:8–12`）、`bossPresentation`、战场的选牌 |

| 武器（`id`，`behavior`） | I 阶 | 冷却 | 说明 |
| --- | --- | --- | --- |
| 笔锋横扫（`brush`） | 3.4 米、150° 扇面，19 点 | 0.78 秒 | 墨羽的起手招；只打看得见的敌人 |
| 追踪羽镖（`dart`） | 两镖各 11 点，16 米/秒，12 米 | 0.88 秒 | 霁翎的起手招；可换靶一次；会被墙挡住 |
| 墨旋涡（`vortex`） | 每 0.4 秒 8 点，共 6 跳，半径 2.4 米 | 3.6 秒 | 落在 8 米内最密的敌群脚下 |
| 青雷连锁（`chain`） | 24 点，至多 4 敌，跳距 3.4 米，每跳 ×0.8 | 1.7 秒 | 购得雷谱前锁定 |
| 鹤翼风压（`gust`） | 5 米、100° 扇面，13 点，推开 2.6 米 | 2.2 秒 | 墨卫推一半，首领不推（`pushFactor`） |
| 七斩（`seven`） | 70 点，两笔各宽 2 米、各 0.16 秒 | 8 秒 | 5 级起；在地上写出一个 7 |

阶位把伤害乘以 1、1.35、1.7 和 2.1。砚骨每阶伤害 +10%，回锋冷却 −6%，蓄墨范围 +10%，听潮索敌和雷跳距 +12%，轻翮跑速 +6%，引羽吸附 +0.8 米，护纸体力 +15，留风回充 −0.35 秒，各有三阶。淡墨、普通、浓墨把墨魇体力乘以 0.8、1、1.25，伤害乘以 0.75、1、1.25，刷怪速率乘以 0.85、1、1.2，墨晶乘以 0.85、1、1.25。雷谱 4 晶，引羽起式 90 晶，护纸起式 150 晶，霁翎 212 晶。

**各行如何关联。** 角色的 `weapon` 是它的起手武器，`model` 是模型槽，`portrait` 是肖像图片槽。解锁的 `target` 按 `kind` 指向一种武器、被动或角色；`compileContent` 把解锁编号写到那个武器或角色上（`content.ts:375–380`）。进化的 `main`、`support` 和 `passive` 指向 `weapons` 和 `passives` 的行；其 `params` 按主武器的行为读取。敌人的 `behavior` 决定它的规则、内置模型以及它分得的波次权重：一波给某种行为的权重，在该行为的各类敌人之间平分（`content.ts:405–413`）。首领行的 `enemy` 指向一行敌人；首领行若另起编号，就以新名字复用那类敌人（`:398–402`），并且恰有一行首领标为 `final`（`:403–404`）。波次的 `elites` 写明一类敌人和秒数。地标的 `map` 指向所属岛屿，`scenery` 指向放在那里的建筑或岩石。地图的 `chart` 是其图片槽，`pilotRoute` 是其 `routes` 中的一条。武器、被动、进化和解锁的 `icon` 是图片槽。卡面文字用同一行的数值填入 `{amount}`、`{hp}`、`{speed}` 和各个 `params`（`describeCard`，`content.ts:356–363`）。

**滑杆。** `tuning.json` 有 8 个数值，用 `wing.tune` 读取；它们只改变手感和呈现，从不改变规则。剑客带有 `impactStrength`、`brushTrailSeconds` 和 `featherTrailSeconds` 三个标签，选中剑客时 Wing 会提供这三个滑杆（`arena.ts:29`）。

| 分组 | 键（默认值） | 读取位置 |
| --- | --- | --- |
| 笔锋 | `impactStrength`（1）、`impactShakeSeconds`（0.1） | `combatView.ts:20`、`:55` |
| 笔锋 | `brushTrailSeconds`（0.3） | `weaponView.ts:369` |
| 笔锋 | `killTimeScale`（0.55）、`bossSlowSeconds`（0.42）、`eliteSlowSeconds`（0.24） | `scenes/arena.ts:275–279` |
| 羽闪 | `featherTrailSeconds`（0.31） | `wingMotionView.ts:57`、`:73–76` |
| 择艺 | `choiceTimeScale`（0.72） | `scenes/arena.ts:267` |

**两种语言。** `wing.text(id, params)` 返回 `strings` 一行的 `zh` 或 `en`。名称以 `zh`/`en` 成对写在各自的内容行上（角色、地图、地标、难度、武器、被动、进化、解锁、墨魇、波次、首领招式，以及首领的 `arrival` 和 `change` 提示），由 `localName` 按语言选取（`data.ts:13–15`）。切换语言会重建当前画面，战局保持不变（`main.ts:27–32`）。`release.json` 和 `store/` 提供两种语言的商店文字；`template-content.test.ts` 逐字核对每个商店页面正是 `release.json` 的名称、一句话和介绍。

## 手感从何而来

手感由一连串短促、易读的反馈构成，每一项都回应规则里真实发生的事件，并且都走呈现时钟，从不改变结果。

- **顿帧与震动。** 首个命中帧按该帧最重一击立即反馈。`impacts` 分成 20 以下、20–49、50 及以上三档，对应镜头震动 0.035、0.09、0.18 米，顿帧 12、28、45 毫秒。`impactStrength` 控制震幅，`impactShakeSeconds` 控制时长。`hitWindowSeconds` 默认 100 毫秒，期间后续命中继续按目标合并伤害数字，不追加顿帧。
- **慢动作。** 斩杀精英或首领的一击，让画面以 0.55 倍速走过 0.24 或 0.42 秒真实时间（`arena.ts:272–280`、`:356–359`）。手牌展开时画面放缓到 0.72 倍（`:265–271`）；规则本身则停在原地，直到选定一张牌。
- **飞墨。** 每次击杀都沿受斩方向炸开一团 GPU 墨花，按画质档位各 28、16 或 8 瓣，手机上 5 瓣，首领更大（`inkFlowers.ts:32–62`），并在地上留下一团墨，直到这局结束（`groundInk.ts`）。花瓣随连斩变化：先是圆形溅点，再是开叉的笔锋，最后是长长的飞白（`inkFlowers.ts:9–22`）。墨魇受击会后仰，出手时会前倾（`crowdView.ts:78–87`）。
- **连斩。** 距上一次击杀不到 1.8 秒的击杀让连斩加一（`arts.ts:76–79`）。开局四秒后状态栏显示连斩，下方一条细线表示剩余时间，到 24 连斩变成纸白色，每跨一档都会轻轻一弹（`arenaHud.ts:105–130`）。8、24、64 连斩把击杀音从 `splash` 换成 `splashPaper`、`splashRim` 和 `splashDrum`，每个配方都是在前一个上加一层（`inkFlowers.ts:70–74`；`rulesets.comboSounds`）。
- **上行的拾取音。** 每收到一束经验羽，`featherChime` 就在十级音阶上升高一级（0、2、4、7、9、12、14、16、19、21 个半音）；0.06 秒内相继到达的经验羽合成根音、五度和八度的和弦；0.6 秒没有拾取，音阶从头开始（`growthView.ts:114–126`、`:164–174`；`rulesets.pickupMusic`）。学到新武器时，对应翼环随 `ringAwake` 亮起并闪光（`:131–135`）。
- **伤害数字。** 数字取自同一张带深色描边的斜体字形图集（`damageInk.ts:18–21`），同一目标的伤害合并显示（`:48–53`），按 `impacts` 分档用 20、26 或 34 号字，按画质档位同屏最多 4、7 或 10 个（手机上 3 个），0.55 秒内上浮 23 像素，并避开状态栏（`:35–66`）。显示题字或手牌时数字隐去（`arena.ts:348`、`:380`）。
- **同一时刻只有一条题字。** 教学、进化、奖励、首领题名和系统提示共用一条题字；高优先级替换低优先级，过时的读招直接丢弃，绝不排队（`battleReadability.ts:3–19`；`battleNotices.ts`）。
- **预兆。** 每次攻击落下之前，都会在地上用带深色边的纸白色先画出来；首领的落点形状和碰撞判定是同一个函数（`threatView.ts`；`bosses.ts:12–21`）。读招也能听到，离得越远越轻（`threatView.ts:218–224`）。
- **首领登场。** 首领登场时镜头从它那一侧推近，墨色从画面边缘渗进来，题名写在题字的位置（`bossEntrance.ts`；`bossPresentation.ts:29–50`、`:78–82`）。它的专曲接管音乐（`:53–59`）。
- **随战局起伏的音乐。** 10 米内有 20 只墨魇或连斩达到 24 时，战斗曲加入鼓与旋律，安静 2 秒后回落（`combatFeel.ts:42–54`；`bossPresentation.ts:63–74`）。
- **减少动态。** 开启「减少晃动和闪光」或系统的减少动态偏好后，没有震动，每次顿帧只有 0.008 秒（`combatFeel.ts:6`）；斩杀慢动作不慢于 0.94 倍、最长 0.1 秒，选牌放缓不慢于 0.95 倍（`arena.ts:268`、`:276–279`）；终局不闪屏；墨花最多五瓣、缩小到 0.64（`inkFlowers.ts:39`、`:57–59`）；招式使用最低档的残影预算（`brushRules.ts:8–10`）；拖尾更淡（`wingMotionView.ts:101`）；首领登场保留题名和减淡的墨压，镜头不动（`bossEntrance.ts:26–31`）；牌在原位出现（`choiceView.ts:168–172`）；状态栏不弹动（`arenaHud.ts:84`、`:119`）；题屏插画也不漂移（`screens.ts:151`）。

## 改造指南

**换题屏上的题字。** `src/frontispiece.ts` 里的 `brushAction` 给主按钮的笔锋留了 90 个单位的宽度。换一句较长的英文，看看文字和右侧三道笔锋之间是否还有空隙，再点笔锋试试能否入岛。

### 新增武器

1. 在 `weapons` 中加一行，选六种 `behavior` 之一，并填上该行为需要的列：`brush` 要 `arc`；`dart` 要 `shots`、`speed`、`lifetime`；`vortex` 要 `radius`、`interval`、`ticks`；`chain` 要 `jumps`、`jumpRange`、`retention`；`gust` 要 `arc`、`knockback`；`seven` 要 `segmentSeconds`、`strokeWidth` 和三个点的 `path`。每行还都需要 `damage`、`range`、`cooldown`、`minLevel` 和两种走法的优先级。缺列时载表会停下，并指出表、行和列（`behaviorColumns.ts:37–66`）。
2. 写上名称、说明和 `icon`：在 `wing.game.json` 和 `slots.json` 中新建一个 `art-<id>` 图片槽，JPEG 放进 `assets/`（`artUrl`，`data.ts:17–21`），或沿用已有图标。
3. 它从 `minLevel` 起立即进入候选（`eligible`，`growth.ts:47–54`），习得后占一个翼环；武器槽数等于 `wingNodes` 的行数。若要放进墨晶匣出售，再加一行 `kind` 为 `weapon`、`target` 为它的 `unlocks`。
4. 它的笔锋和出招声来自它的行为（`weaponView.ts:263–305`）。新的行为需要写代码：`content.ts:49` 中的类型、`behaviorColumns.ts` 中的列、`advanceArts` 中的分支（`arts.ts:308–320`），以及 `weaponView.ts` 中的笔锋和声音。
5. 调高 `plan.json` 中的 `weapons`（`scale.counts`）：`template-content.test.ts` 会把每个计数与 `tables.json` 核对，它还会新增一种同类武器，抽到、装备并核对伤害。把它加进设计文档的武器表。若存档里的武器编号已不在表中，这个战局会被舍弃（`restore`，`state.ts:309–316`）。

### 新增被动

1. 在 `passives` 中加一行，选八种 `effect` 之一（`damage`、`cooldown`、`area`、`range`、`speed`、`pickup`、`health`、`recharge`），写上每阶的 `amount`、`maxRank`、`unit`（`percent`、`meters`、`seconds`、`hp`，用于卡面的「当前 → 下一阶」，`choiceView.ts:44–51`）、优先级、`icon`，以及带 `{amount}` 或 `{amount%}` 的说明。
2. 同一效果的各行会相加（`passive`，`artStats.ts:5–9`），所以已有效果的新行不需要代码。新的效果需要写代码：`content.ts:100` 中的类型，以及在需要它的地方调用 `passive(r, c, '<effect>')`；`health` 还会在选牌时生效（`growth.ts:93–97`）。
3. 开局起式是一行 `kind` 为 `passive` 的 `unlocks`：出征时直接带上它的 I 阶（`state.ts:205–207`）。
4. 调高 `plan.json` 中的 `passives`；`template-content.test.ts` 会新增一种被动并核对卡面文字和效果。

### 新增进化

1. 在 `evolutions` 中加一行：`main`、`support`（两种不同的武器）、`passive`、名称、`icon`、说明、带 `{param}` 或 `{param%}` 的 `detailZh`/`detailEn`，以及按主武器行为填写的 `params`：`brush` 要 `arc`、`returnDelay`、`returnFactor`；`dart` 要 `shots`、`pierces`、`pierceFactor`；`vortex` 要 `radiusFactor`、`ticks`、`pull`；`chain` 要 `jumps`、`retention`、`splashRadius`、`splashFactor`（`behaviorColumns.ts:23–26`）。以 `gust` 或 `seven` 为主武器的进化需要写代码。
2. 主武器和辅武器都到最高阶、被动到 `maxRank`、且都未锁定时，它就会出现在候选中（`evolutionProgress`，`growth.ts:16–27`）；刚刚凑齐的配方优先入牌（`:66–70`、`:99–101`）；选中后把主武器记为已进化，保留原来的翼环（`:86–88`）。此后 `advanceArts` 读取它的 `params`（`arts.ts:297`、`:309–319`）。
3. 它的笔锋和声音（`returnBrush`、`pierceWhistle`、`tideDraw`、`cloudThunder`）按行为来自 `weaponView.ts`；再给它一张 `art-<id>` 图。
4. `evolutions.test.ts` 会逐条测试表中的每个配方：每一项差一阶、前置锁定和重复选择；为新行为补一个 `evolved-arts.test.ts` 用例，调高 `plan.json` 中的 `evolutions`，并写进设计文档。

### 新增墨魇

1. 在 `enemies` 中加一行，选 `ant`、`hound`、`guard`、`archer`、`burst` 或 `elite` 之一作为行为，写上数值和该行为需要的列（`behaviorColumns.ts:12–17`）、名称、可选的 `defeatLine`，以及 `model` 槽位编号。
2. 它会加入每一波给该行为分了权重的墨潮，与同一行为的其他敌人平分权重（`content.ts:405–413`）；`elite` 只在某一波的 `elites` 点名时出现。`seven-tides.test.ts` 会新增一行墨弓，核对它按自己的数值出现、瞄准和造成伤害。
3. 它的内置模型是该行为的建模工具模型（`foeKinds`，`world.ts:33–44`）。在 `wing.game.json` 和 `slots.json` 中新建同名的 `model3d` 槽，创作者就能给它换上专属模型。
4. 新的行为需要写代码：`FoeBehavior`（`content.ts:121`）、它的列、`hunt` 中的分支（`hunt.ts:47–123`）、`crowdView` 中的姿态、`threatView` 中的预兆、`models.ts` 和 `foeKinds` 中的模型，以及 `arena.ts:82–85` 中的读招词条。
5. 调高 `plan.json` 中的 `enemies`，并加进设计文档的敌表。

### 新增或修改波次

1. `waves` 的一行就是一分钟：`second`、`rate`（每秒只数）、`cap` 和 `desktopCap`、按行为的 `weights`，以及 `elites`。各行按 `second` 排序（`content.ts:384`），到最终首领的秒数即停止刷怪（`tides.ts:65–68`）。
2. 最后一行的上限决定用到多少阵位（`claimSeat`，`formation.ts:9–10`）：`formationSeats` 有 800 行，即二十个来向、各 40 席，排列方式使前 300 席恰好每个来向各取 15 席。若把桌面上限提到 800 以上，需要补充阵位行。
3. 状态栏的波次战钟为每一行画一格（`arenaHud.ts:92–99`），并显示该波的 `zh`/`en` 名称。
4. `seven-tides.test.ts` 核对配额、上限和预留席位，`movement-survival.test.ts` 核对整分钟换潮。同步更新 `plan.json`、设计文档的波次表和平衡（见下文）。

### 新增首领

1. 在 `bosses` 中加一行，`enemy` 指向行为为 `reed`、`eave` 或 `abyss` 的一行敌人；写上 `second`、`phaseAt`、招式的时序和形状（`behaviorColumns.ts:19–22`）、登场镜头 `shot`（`seconds`、`focus`、`side`、`fov`、`ink`）、`arrival` 和 `change` 提示，以及配乐 `score`。它的招式由敌人的行为决定（`bosses.ts:85–87`），每一式的提示是 `bossMoves` 的一行。
2. 恰有一行标为 `final`：击杀它即获胜并开启终章（`content.ts:403–404`；`arts.ts:96`）。每位尚未登场的首领都预留一个席位（`tides.ts:98–100`）。`three-bosses.test.ts` 会新增一行复用已有首领的登场，核对只有最终首领的倒下才判胜。
3. 新的形体是一行带专属 `model` 槽的敌人，加上 `models.ts` 中的模型和 `foeKinds` 中的分支；新的招式组需要在 `bosses.ts`、`threatView.ts`、`bossPresentation.ts`、`bossPose.ts` 和 `autoplay.ts`（`fanDanger`）中写代码，并新增 `bossMoves` 行。
4. 首领登场时刻固定写在 `three-bosses.test.ts`（10800、18000、25200 战步）和设计文档中；改动时一并修改，并调高 `plan.json` 中的 `bosses`。

### 新增地图

1. 在 `maps` 中加一行，`terrain` 为 `lake`（环绕椭圆湖的岸，`waterX`/`waterZ`）或 `temple`（`obstacles` 中的墙体和 `entrances` 中的入口），写上大小、出生点、第一只墨蚁、`routes`（两条闭合环线；带 `orbit` 的湖岸环线是自动试玩的跑道）、古寺用的 `pilotRoute`，以及 `chart`——一个画着俯视图的 `map-<id>` 图片槽。
2. 加上它的五处 `landmarks`，每处的 `scenery` 必须是岛屿构建代码认识的：湖岛有 `west-shore`、`north-gate`、`east-stone`、`south-shallows`、`southwest-reeds`（`world.ts:235–268`），古寺有 `temple-gate`、`west-gallery`、`upper-court`、`east-bell`、`broken-steps`（`templeWorld.ts:136–161`）；`east-bell` 还会敲响钟声（`arena.ts:86`、`:283–290`）。新的地形或景物需要在 `world.ts` 或 `templeWorld.ts` 中写代码。
3. 行前选卷会列出它（`roster.ts`），战报用同一套坐标轴在它的底图上作画（`paintingView.ts:46–48`），它的序号就是统计事件中的 `level`（`runMetrics`）。
4. `islands.test.ts` 固定了两张地图、每张五处地标和两条可走通的环线，并让每位首领在所有地标之间追击；修改这个测试，调高 `plan.json` 中的 `maps` 和 `landmarks`，平衡测试会自动跑每张地图。

### 新增角色

1. 在 `characters` 中加一行：`model`（一个可绑骨骼的 `model3d` 槽）、`portrait`（图片槽）、`hp`、`speed`、`accelSeconds`、`brakeSeconds` 和起手 `weapon`。
2. 模型文件缺失或加载失败时，槽位为 `hero-jiling` 时用霁翎，其他槽位一律用墨羽，在雪岭古寺换用飞羽更长的版本（`makeHero`，`world.ts:29–32`；`snowHeroModel`，`models.ts:114`）；专属模型要在 `models.ts` 中用 `defineModel` 写出，并在那里加一个分支。翼环挂在墨羽模型的 `moyu-pinion-right` 或后备模型的 `pinion-right` 关节上。
3. 若要出售，加一行 `kind` 为 `character` 的 `unlocks`，说明里用 `{hp}` 和 `{speed}`；购买前它是锁定的（`canSelectCharacter`，`state.ts:195–199`），行前选卷会把玩家带到墨晶匣（`roster.ts:130–133`）。
4. 平衡测试会跑每一位角色（`balance.test.ts:20`）。调高 `plan.json` 中的 `characters`；`unlocks.test.ts` 固定了四次兑换及其合计 456 晶。

### 新增解锁

1. 在 `unlocks` 中加一行：`kind` 为 `weapon`、`passive` 或 `character`，以及 `target`、`price`、`icon` 和带占位符的说明。它会列在墨晶匣里（`crystalCase.ts`），用 `buyUnlock` 购买（`state.ts:185–194`），先存档再显示新余额（`purchaseUnlock`，`session.ts:42–50`），并从下一局起生效——每局出发时复制当时已拥有的解锁（`state.ts:213`）。
2. `unlocks.test.ts` 固定了各项价格及其合计；设计文档中的价格和平衡中的墨晶收益（`victoryCrystals`、`antsPerCrystal`）要一起调整。

### 调整难度并用平衡测试验证

1. 可调的有 `difficulties` 的倍率、`enemies` 的数值、`waves` 的速率和上限、武器和被动，以及 `rulesets` 中的经验曲线和墨晶收益。
2. 在模板文件夹中用 Node 的测试运行器运行测试，需要能直接运行 TypeScript 的 Node（Node 26）：`node --test tests/*.test.ts`，或单独一个文件，例如 `node --test tests/balance.test.ts`。
3. `balance.test.ts` 先用熟练走法打完整一局，核对它获胜且至少带回 48 晶。随后熟练和入门两种走法各在普通难度跑种子 1–12，平均分配到两座岛和两位剑客，每局都打到真实的胜负（`balance-runs.ts`），并在每座岛、每位剑客上各用熟练走法打一局淡墨和浓墨。它断言熟练赢 9–12 局、入门赢 2–7 局且熟练多于入门，决战中位数 8–35 秒，终局等级中位数 18–30，墨晶至少 48，后段压力上升，胜局首次升级在 25 秒内，胜局用时在 420 到 465 秒之间，并且淡墨胜局不少于浓墨、浓墨至少赢一局。每种走法打印一行 `balance`。
4. 设置 `INKFEATHER_FULL_BALANCE=1` 后，它会在工作线程中用种子 1–12 跑遍每座岛、每位剑客、每档难度和每种走法，共 288 局，普通难度各组沿用上面的断言，总体要求淡墨 ≥ 普通 ≥ 浓墨。把打印出的数字与设计文档「验收」中的表格对照，并用新数字更新它们。

### 替换模型、图片或声音

五枚青环由游戏挂接，换模型时无需烘入网格。[早期 Tripo P1 模型](https://github.com/cnedwin/Egret_rebuild/blob/4a908e089dff06acbe8dbaec4a7e343ca988d769/contributions/egret-wing.json#L2637)及本地制作的蒙皮和片段仅供追溯，当前模板不再随附。

1. **模型。** 21 个 `model3d` 槽默认使用 `models.ts` 或 `templeModels.ts` 中的代码模型。放进槽里的 `.glb` 或 `.gltf` 会替换它，并适配到槽位的尺寸框中。两位剑客和九类墨魇标为 `rig: true`，会收到带 `attack`、`hit`、`die`、`idle` 和 `cheer` 的 `wing.act`。同类墨魇平时以内置模型分页实例化绘制；一旦它的槽位或所属的家族槽位（例如 `foe-ant` 的 `foe`）放了文件，这一类的每只墨魇都改为独立角色（`slotField.ts:28–30`、`:51–55`）。手机上内置墨魇、经验羽和湖岸景物都使用简化的版本（`world.ts:42`、`:47`、`:197`）。
2. 要在代码里改模型，编辑 `models.ts` 或 `templeModels.ts`；部件用建模工具相互贴合摆放（`.on`、`.beside`、`.sink`、`m.mirror`），并逐一命名。建模工具的说明在 `kit/model3d.ts` 的开头。
3. **图片**是 `wing.game.json` 和 `slots.json` 中的 48 个 `sprite2d` 槽，文件在 `assets/`：纸张、地图、肖像和牌面为 JPEG，图标、状态栏和墨印图集为 PNG（`artUrl`，`data.ts:17–21`）。`assets/style.jpg` 是绘制美术时参照的风格稿，没有槽位使用它。八个 `egret7-` 槽放的是官方标志（见「高光时刻」）；只能换成官方文件。
4. **声音**是 `sounds` 中的 50 个配方，用 `game.sfx.define` 定义（`sound.ts:4–6`）。46 个 `audio_sfx` 槽各自列出它替换的配方；槽里放入文件，就替换其中的全部配方。滑翔时持续的 `wind` 是引擎自带的循环，列在 `sfx-glide` 中。
5. **音乐**由引擎按 `music` 和首领的 `score` 生成；`theme-bgm` 槽里放入文件即可替代。

### 新增按键绑定

1. 键位在 `readControls`（`scenes/arena.ts:168–183`）中读取：羽闪是 `shift`、`pad:r1` 和鼠标右键，滑翔是按住的 `space` 和 `pad:a`；移动来自 `game.keys.axis()`。把新键加进对应的 `pressed` 或 `down` 调用即可。
2. 触屏按键按下的是 `shift` 和 `space`（`arenaHud.ts:283–286`）；新的触屏键就在那里再加一个 `wingKey`。
3. 选牌在 `choiceView.ts:202–206`，菜单在 `menuKeys`（`interface.ts:183–196`），净画在 `screens.ts:268`。
4. 操作说明还写在 `arenaKeys`、`arenaPad`、`arenaTouch`、`dashKey`、`glideKey` 和 `padKey` 词条，`wing.project.json` 与 `wing.game.json` 的 `controls`，`release.json`、商店页面以及设计文档的「玩法」里；改动时保持一致。

## 质量标准

| 检查 | 结果 |
| --- | --- |
| 规则测试 | 2026-12-09 用 `scripts/templates/check-template.mjs` 运行：28 个文件中 120 项通过；两种走法各输出一行 `balance` |
| 完整平衡 | 设置 `INKFEATHER_FULL_BALANCE=1` 后，平衡测试为 24 种配置各加一个子测试，共 288 局；设计文档记录了 144 项测试全部通过，每档难度 96 局中淡墨胜 94、普通胜 58、浓墨胜 40，普通难度熟练走法 48 局胜 45、入门胜 13 |
| 模板标准 | `release.json` 两种语言齐全，图标已绘制，卡片有试玩截图，89 条词条均为双语，每个槽位都被代码使用、每张绘制的图都有槽位，没有本机路径，引擎类型检查没有误用 |
| Wing 的试玩（2026-12-09，最后一轮） | 上线准备 18/18；自动试玩打到结尾、零报错；暂停能停住战斗；绘制的 16 个模型检查无误。Wing 自带的手机检查在岛屿刚打开时、于 844×390 横屏和 CPU 四倍减速下计数两秒，当时机器上还有别的任务在跑，为 39 帧；同一天又把这一版和最后一轮之前的版本交替各测两次，四次都是 60 帧。这项检查在限速的 CPU 上计帧，机器上的其他任务会拉低它 |
| 密阵（设计文档的实测） | 手机模拟（844×390、CPU 四倍减速、手机档）在墨潮高峰 6:05 起停步，在场 299–300 敌，连续采样 60 秒并包括最后一位首领入场：两轮平均 124.5 和 130.1 帧，P95 帧时 16.3 和 15.6 毫秒，达到 18.5 毫秒的目标；桌面 6:30 的画面逐像素不变。此前还绘制过桌面 800 敌、手机 300 敌的固定阵列。真机手机和其他显卡尚未实测 |

各测试文件检查的内容：

| 范围 | 文件 |
| --- | --- |
| 移动、羽闪与滑翔 | `movement-survival.test.ts`（起速、岸线、受伤保护、整分钟换潮与三次登场），`wing-motion.test.ts`（两枚充能、顺序回充、无敌战步、滑翔高度与时长、落地回气、羽闪中存档；自动试玩的菜单路线） |
| 剑招 | `auto-sweep.test.ts`、`arts.test.ts`（羽镖、墨旋涡、风压、七斩、叠加、被动）、`chain.test.ts`、`evolved-arts.test.ts`、`evolutions.test.ts`、`evolution-pilot.test.ts` |
| 墨魇、波次与首领 | `ink-hunt.test.ts`（墨犬、墨卫、墨弓、爆墨、皴面使）、`seven-tides.test.ts`（配额、上限、预留席位、开局、新增敌人行）、`three-bosses.test.ts`（登场、招式、阶段、续档、新增首领行）、`formation.test.ts`（阵位、间距、围困）、`islands.test.ts`（墙体、路径、难度） |
| 成长、墨晶与存档 | `growth.test.ts`、`unlocks.test.ts`、`settlement.test.ts`（同步死亡、存档后逐步重放、存档失败、坏手牌）、`painting.test.ts`、`combo-ink.test.ts` |
| 呈现规则 | `finale.test.ts`（终章何时开始、6.5 秒时序、减少动态形态、首领登场镜头）、`combat-feel.test.ts`、`battle-readability.test.ts`、`brush-presentation.test.ts`、`instance-rows.test.ts`、`land-pigment.test.ts`、`gallery-page.test.ts` |
| 内容与平衡 | `template-content.test.ts`（Wing 的表、`plan.json` 中的计数、商店页面与 `release.json` 的核对、新增武器和被动行、卡面文字、教学）、`behavior-columns.test.ts`、`balance.test.ts`（配合 `balance-runs.ts`；另有一整局的逐步重放） |

`store/screenshots.test.mjs` 检查两种语言的商店页面展示的正是 `release.json` 指定的截图，且为 960×540 的 PNG；它不在 `tests/` 下，Wing 不会把它和规则测试一起运行。

## 用到的新能力

这里挑出游戏里较新的几项引擎能力。每条说明它在哪个文件、为什么这样用、想改时动哪个数。

- **头颈是一笔捏成的。** `src/moyu.ts` 的 `head` 用 `sdfSweep` 沿一条曲线扫出脖颈，再用 `sdfUnion` 把头和喙根融进去，颈根到头顶看不到接缝。想让脖子更细或更弯，改那串半径和坐标；想让轮廓更圆，加大 `resolution` 和 `triangles`，面数也会随之增加。
- **一件衣服里从白到墨。** 同一文件的 `mantle` 用 `sdfPattern` 的 `gradient` 给鹭身上色，胸口是纸白，腰下是墨色。改 `from` 和 `to` 两个高度，就能上下移动分界。
- **羽毛是写出来的。** `src/ink-surface.ts` 的 `bristle` 是一次运笔：几根笔毛从一处起笔，途中分开，先后写干。`bristles` 是笔毛的根数，`part` 是分开的程度，`dry` 是从哪里开始枯，`spread` 是收笔张得多开。
- **一笔里自带浓淡。** `src/weaponView.ts` 的 `sheet` 让每个顶点带四个颜色分量，第四个是不透明度。所以一道剑气只有一层面，中间是白芯，边上化成青色，最外沿收成墨线。`blade`、`wet`、`thread` 和 `swirl` 四张表从一侧到另一侧写明颜色和浓度，改表就能换一种笔锋。
- **字自带描边和投影。** 状态栏（`src/arenaHud.ts` 的 `label`）和战场题字（`src/battleNotices.ts`）用 `game.text` 的 `stroke`、`strokeColor` 和 `shadow`。它们和字画在同一张图里，不占一帧里有限的滤镜名额，底板因此可以淡到露出战场。描边粗细是 `stroke`；安装包里只画描边、不画投影，所以可读性要靠描边。
- **一句话里，数字最醒目。** `src/interface.ts` 的 `figures` 把一句话里的数字单独放大、加粗、换色；像「19 → 26」这样的升级，只突出箭头后面的新值。选牌、合笔谱、行前选卷和翼谱都用它。`grow` 是放大的倍数，`accent` 是颜色。
- **铺满任何形状的屏幕。** `src/main.ts` 写了 `fit: 'expand'`：960×540 的画面完整显示，长屏手机多出左右两边，平板多出上下两边。新加一页时，背景用 `backdrop` 或 `coverArt` 画到 `game.screen` 的边缘，贴边的按钮放进 `edgeLayer`，它会跟着 `game.safe` 避开刘海。题屏的画在长屏上由 `src/frontispiece.ts` 的 `coverPainting` 接上一张左右翻转的同一幅画。
- **墨从纸边渗进来。** 首领登场时两侧的墨由 `src/bossPresentation.ts` 的 `beginLinearGradientFill` 画成：一片由浓到无，另一片在边缘留一道浅浅的水痕。改 `alpha` 调整浓淡，改两个倍数（1.5 和 0.8）调整渗进来的深度。
- **斜边和圆弧不再有锯齿。** 状态栏的笔触底、充能刻度、触屏按键和题屏按钮都先设 `graphics.smoothing = .5`，再画形状。这个数是边缘淡出的宽度，越大越柔。

## 用到的引擎功能

| API | 用途 | 位置 |
| --- | --- | --- |
| `wingPlay3d`（`@egret/wing/runtime`） | 舞台、背景、暂停键、`setup`、`update` | `main.ts:14–51` |
| `defineModel`（Wing 的建模工具）、`wing.slot3d` | 剑客、墨魇、经验羽、岩石、竹子、芦苇、岸山和古寺建筑，各自是可替换槽位的替身 | `models.ts`、`templeModels.ts`；`world.ts:25–49`、`:195–222`；`templeWorld.ts:110–123` |
| `InstancedMesh3D` | 按材质每页 256 个实例绘制的敌群（`slotField.ts:93–125`）、地上的墨（`groundInk.ts:79–95`）、手机上重复的景物（`world.ts:275–296`）、笔锋、预兆和翼环（`weaponView.ts:177`、`threatView.ts:194`、`growthView.ts:47`） | 见左 |
| `frustumIntersectsSphere`、`mat4Compose`、`quatFromEuler` | 墨魇占用实例行之前先做视锥剔除，并组合矩阵 | `slotField.ts:59–64`、`:88–91` |
| `createGpuParticles3D` | 击杀时的墨花，经验羽和墨晶的闪光 | `inkFlowers.ts:43–48`、`:89–92` |
| `createTrail3D` | 羽闪和滑翔时刀尖与两侧翼尖的拖尾 | `wingMotionView.ts:59–72` |
| `renderer.postProcess`（泛光、层级、SSAO、阈值、饱和度）、自发光材质 | 按画质档位开关泛光；终章降低阈值、发光的 7 | `arenaQuality.ts:51–55`；`skyFinale.ts:58–60`、`:71–75` |
| `game.look`、`worldLook` | 纸白天光与雾；建模工具的调色，含泛光、环境光遮蔽、暗角、饱和度和对比度 | `world.ts:303–305`；`templeWorld.ts:70–74` |
| `createHeightField3D`、`createTerrain3D` | 湖岸和古寺台地，分块细节层次（手机上为单块、单层），顶点颜色来自 `groundWash`，再铺上手绘宣纸 | `world.ts:74–97`；`templeWorld.ts:77–95`；`terrainPaper.ts` |
| `createWater3D`、`renderReflection` | 墨湖的波纹和竹影的平面倒映，尺寸和刷新间隔随画质档位调整（手机上每 24 帧一次） | `world.ts:103–119`、`:320–335` |
| `game.follow`、镜头 | 跟随镜头、向最近首领的偏移、登场镜头，以及终章的抬镜 | `scenes/arena.ts:33–41`、`:229–262`；`skyFinale.ts:15–19`、`:44–47` |
| `game.app.setQuality`、`renderer.resizeToDisplaySize`、阴影 | 按实测帧时切换设备画质档位：像素比、阴影、泛光、水面 | `arenaQuality.ts:17–93`；`combatFeel.ts:59–75` |
| `game.shake`、`game.hitStop`、`game.timeScale`、`game.flash`、`game.burst` | 命中反馈、慢动作、最后一闪、小团的飞墨与光点 | `combatView.ts:53–57`；`scenes/arena.ts:142`、`:263–281`；`threatView.ts`、`weaponView.ts`、`wingMotionView.ts:120–133` |
| `createBitmapText`、`browser.createGlyphFont`、`projectToViewport3D` | 飘动的伤害数字 | `damageInk.ts:18–21`、`:51–54` |
| `browser.textureFromCanvas`、`Bitmap`、`loadTexture3D`、`browser.loadTexture` | 按屏幕像素密度显示的标志、画卷、墨印图集和手绘地面 | `brand.ts:31–33`；`paintingView.ts:13`、`:149–155`；`groundInk.ts:72`；`terrainPaper.ts:9` |
| `createGeometry3D`、`createUnlitMaterial3D`、`createStandardMaterial3D`、`Mesh3D` | 品牌四边形、山脊、雾、波纹、影子和笔锋 | `skyFinale.ts:52–66`；`paintedHeadlands.ts`；`world.ts:179–186` |
| `game.sfx`、`game.music` | 来自 `sounds` 的 50 个配方、风声循环、生成配乐及其强度 | `sound.ts`；`wingMotionView.ts:139–143`；`bossPresentation.ts:53–74` |
| `game.touchStick`、`game.touchButton`、`game.hints`、`game.keys`、`game.pointer` | 触屏操作、教学条、键盘、手柄和鼠标右键 | `arenaHud.ts:263–292`；`scenes/arena.ts:168–183` |
| `wing.scenes`、`wing.progress`、`wing.pause`、`wing.ui`、`game.show` | 七个画面；带版本号的存档；暂停菜单的保存项；主题、按钮和提示；由游戏排版的 Wing 卡片 | `scenes/`；`session.ts:13–34`；`scenes/arena.ts:67–72`；`main.ts:19`；`shellLayout.ts` |
| `wing.table`、`wing.tune`、`wing.text`、`wing.language`、`wing.asset` | 数据表、滑杆、两种语言、可替换的图片 | `data.ts`；`combatView.ts:20`；各处 |
| `wing.act`、`wing.tag` | 剑客和替换模型的动作；带标签的剑客 | `combatView.ts:65–84`；`slotField.ts:73`、`:158`；`scenes/arena.ts:29`、`:141` |
| `wing.commercial.track`、`wing.emitEvent`、`wing.state`、`wing.autoplay`、`wing.settings`、`wing.credits` | `level_start`、`level_win`/`level_lose`、`wave_start`、`tutorial_step`、`tutorial_complete`、`upgrade`、`purchase`；`hit`、`miss`、`milestone`、`win`、`fail`；每帧数值；自动试玩；减少动态；制作人员 | `session.ts`；`scenes/arena.ts:297–337`；`main.ts:42–49`；`autoplay.ts` |

## 署名

`credits` 表把策划、编写、绘制与作曲署名为 Egret Wing 工作室的 AI（OpenAI Codex），引擎为 Egret Engine 7，创作环境为 Egret Wing；克隆这款游戏的创作者可以把自己的名字写在那里。`assets/brand/` 中的标志是白鹭引擎 7 的官方标志，原样使用。
