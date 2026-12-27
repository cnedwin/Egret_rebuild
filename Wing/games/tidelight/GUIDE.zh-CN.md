# 潮光显影 · Egret Wing 模板

## 按住镜子试光

轻点镜子就能转动。按住约 0.3 秒，银线会留下原来的光路，新光沿着试转后的镜面前进，下方纸带显示预计点亮的晶体数。滑出镜面可以放弃，留在镜面上松手才计一步。试光时不会发星、改写存档或增加撤销记录。键盘选中镜子后长按 Enter 或空格，按 Esc 放弃。手柄长按 A，按 B 放弃。

首张海图上的白鹭 7 折纸鸟由 `src/scenes/paper-wake.ts` 绘制。`src/turn-preview.ts` 用本关的规则计算光路。调整关卡后，先试光，再松手核对结果，最后撤销这一步。

## 前两关的玩法与美术素材

点海面上唯一的斜镜，让金光照到晶体。灯塔随之转向，三颗航星飞向右上角，月亮的第一块画片归入航图。第二关出现网格。先转下方的活动镜，再转上方那面。转错可撤销，已解关卡重新打开时可点「查看航星」回到结算。

海港的远景由剪纸叠出，珊瑚红镜托标出可转动的银镜。首关保留真实格位，只隐藏底板。更换章画时，将 480×800 的画分成三列五行，按 panels 表中的行列切出 160×160 方片。四章共 60 块，按坐标拼回时已逐像素核对解码后的四幅底图。

六段配乐取材于贝多芬第九交响曲第四乐章的[《欢乐颂》主题](https://imslp.org/wiki/Symphony_No.9%2C_Op.125_%28Beethoven%2C_Ludwig_van%29)，依据 Schott 1826 年版（版号 2322）改编，另有 19 个操作音效。使用公版乐谱，未采样商业录音。

2026-12-10 在 Windows Edge 158 无头浏览器检查 7.2.1 版独立文件，并在 Galaxy Z Fold7、Android 17、Chrome 158 上自动触控。两关共 6 星、2 块画片。第二关撤销后步数回到 0。刷新后回到结算再进入第三关。392 个间隔中，最长 99.4 ms，出现在首关转入结算时。前台帧回调每轮约 6.8 秒，P95 为 16.7 ms。该短测不覆盖 GPU 执行时间、全流程或真人听感。

## 玩法

《潮光显影》（Tidelight）是一款竖屏光路解谜游戏。玩家在玻璃灯桌上转动、安装和移动银镜与分光棱镜，沿石槽推开盐石，让彩色的光穿过颜色滤镜和成对的潮门，直到每颗晶体都恰好收到自己的颜色。红、绿、蓝按位混合，所以金晶需要红和绿，且不能多出别的颜色。最后一颗晶体亮起时，光沿供光的路线回流，整块棋盘显影成一块方形玻璃画片，画片归入本章的画中；十五块画片拼成一幅画，四幅画组成终章的四联画。关卡没有倒计时，也没有生命数：求解器证明每一关的最短解，这个步数就是三星标准。按文件清点：4 章、60 关（每章 15 关）、60 块画片、4 幅全画与 4 张远景、180 颗航星、8 种棋具（灯座、晶体、银镜、棱镜、颜色滤镜、潮门、盐石、礁墙）、7 种光色、5×5 到 7×7 的棋盘、9 张内容表，以及 `plan.json` 中的 12 个系统。舞台为 450×800 竖屏，支持触屏、鼠标、键盘和手柄。

## 高光时刻

`wing.project.json` 的需求说明写明了这一刻：光束本身就是主角，有柔和的辉光、折射和混色；点亮最后一颗晶体时，光沿路径回流，整块棋盘被点亮成一幅图案，每章的关卡图案拼成一幅完整的画。

- **光束。** 每束光有三层柔边：玻璃上宽而淡的辉光、中间饱和的光束和芯里浅色的光丝，颜色就是该光谱的真实颜色。镜子和棱镜接到光时，周围的玻璃也会亮起来。每条边上都有一颗亮光点在跑，按这条边离灯座的远近定时，光的方向始终看得清。棱镜处能看到两个彩色出口；两种原色汇到同一条边时，各自的线先并排走一小段，再合成混色。
- **回流与成画。** 走出制胜的一手后，棋盘先静一拍，随后一道光头从每颗晶体出发，逆着真正供光的边往回走，在岔口汇合，穿过潮门跳回。光回到灯座时，铜边沿棋盘描一圈，棋盘显影成这一关的玻璃画片，制胜的光路像银箔一样留在画上，画片再飞进章画里属于它的那一格。

| 环节 | 位置与时机 |
| --- | --- |
| 光 | `src/rules.ts` 的 `trace` 按灯座、按原色逐边（格子加方向）传播，颜色按位或合并，所以镜环和门环都会终止。它记录每条边的颜色、各灯座的分量和离灯座的距离（`sourceDepth`） |
| 光束绘制 | `src/scenes/beam.ts` 的 `createLightField`：辉光的半宽是 `glowWidth`（14）的 1.85 倍，光束是 0.36 倍，光丝再取光束的 0.36 倍，底下垫一条暗带，让光在浅色海面上也看得清；每层光是一个 `Mesh2D`，都贴着 `src/scenes/light.ts` 画的同一张柔光图；每个灯座出口一条染色的 `beam-ribbon`；每条边上的光点以每 `pulsePeriod`（0.65 秒）一格的速度前进；垂直光束在空格中交叉处留一小段缺口；同一轨道上颜色不同的两束错开 2.4 单位；新混色的边先显示各原色分量，持续 `mixDuration`（0.2 秒） |
| 一手的反馈 | `src/scenes/level.ts` 的 `createBoard` 比较新旧光路：新分叉播放 `split`，新混色播放 `blend`，被颜色滤镜挡下的光播放 `sieve`，新的潮门跃迁播放 `ferry`，新点亮的晶体播放 `kindle`（音高取光色的 `hz`），并迸出光屑、让晶体 `cheer` |
| 制胜一手 | `src/scenes/desk.ts` 的 `submit`：`crystalStop`（0.035 秒）顿帧，`crystalShake`（0.75）震屏 `shakeDuration`（0.12 秒），弹出星数，上报 `level_win` |
| 回流顺序 | `src/rules.ts` 的 `scheduleReturn` 给每条为亮晶供光的边一个 `returnDepth`，从晶体往回数：岔口等最后一支回到再继续，反馈环整体只扫一次（用 Kosaraju 法分组）。只有晶体真正用到的分量才会回流 |
| 回流绘制 | `returnLead`（0.16 秒）后播放 `return-wave`，光头在 `returnDuration`（0.9 秒）内往回走：头部是 `beam-tip` 图片和一团柔光，穿过潮门占 3.5 拍，走完的边一次性画进单独的图层 |
| 显影 | 在 `developDuration`（0.55 秒）内，常亮的光束淡去，画片从棋盘下浮现，制胜的边以回流色留作箔光，铜边沿棋盘顺时针描一圈；播放 `develop` |
| 归片 | `plateHold`（1.08 秒）后进入 `result` 画面，画片飞进章画中的格子（0.65 秒），星星依次亮起并播放 `star` |
| 章画 | 本章最后一块画片归入后，`chapter` 画面播放 `daybreak` 乐曲：十五块玻璃从左上角沿对角线依次落座（`paneExposure`），接缝在 1.4 秒内淡去；每章的 `paintEffect` 为画添上活的光（`src/scenes/painting-light.ts`：灯塔扫过海湾的光、帆索上的晨星、花瓣上的闪光、渡船的灯）；播放 `bind` 并上报 `chapter_complete` |
| 四联画 | 第 60 关之后进入 `end` 画面，展出四幅画，每页至多四幅，一道光扫过；`landfallChord` 让乐曲落到 G 大三和弦，并上报 `campaign_complete` |
| 上报 | `litCrystals`、`levelSolved` 和 `albumTiles` 经 `wing.state` 每帧上报 |

第 19 关是第一次合出金光，`src/demo-timing.ts` 的 `goldExposure` 让合成的光束至少显示 `mixLead`（1.85 秒），并在金光到达晶体后再停 `mixRest`（0.18 秒），然后才开始回流。

**减少动态效果。** `game.reducedMotion` 打开时（来自 Wing 的「减少晃动和闪光」或系统偏好），没有光点、光头、震屏、顿帧和光屑；回流按深度逐段原地亮起，棋盘以亮度显影、边框静止，章画的玻璃保持原大小和原位置。

**自动试玩。** Wing 自行游玩（`wing.autoplay`）时，`src/autoplay.ts` 使用与玩家相同的点格入口，大多沿求解器的路线走。`demo` 为 `first`、`mix`、`portal` 或 `final` 的关（01、19、46、60）放慢到能看清光的速度；其余关以 12 倍速运行，`presentationSeconds` 也会加快显影与归片。第 2 关演示撤销与重来，第 3 关演示视频提示（在 Wing 预览中先跳过一次，再领取），第 7 关演示推石后撤回再推。

## 试玩与克隆

初次打开海图，按住「转镜」等银线出现，滑出按钮再松手，镜面应留在原位。再轻点同一按钮，在标题页的灯桌上就能一步点亮晶体。

| 操作 | 触屏或鼠标 | 键盘 | 手柄 |
| --- | --- | --- | --- |
| 转动银镜或棱镜 | 点它，或按「转镜」 | 方向键移动焦点，回车或空格 | 十字键、A |
| 从镜盘安装 | 点「镜盘」（多件时带编号），再点空镜位；或把它拖到棋盘上 | Tab 切到镜盘，回车，再选镜位 | 肩键、A |
| 移动已装的棋具 | 拖到另一个镜位或拖回镜盘，也可以先在镜盘选「移位」再点目标 | Tab 到镜盘选中棋具，再到目标按回车 | 用肩键切到镜盘，用 A 选择和确认 |
| 推盐石 | 沿石槽拖一格，或先点石再点目标格 | 在石上回车，再在目标格上回车 | A |
| 查看棋格 | 点灯座、晶体、颜色滤镜或潮门读出颜色 | 在格上回车 | A |
| 撤销、重来、提示、航图 | 底部四个按键 | Z、R、H、M | X、—、Y、— |
| 在航图里选片 | 上下滑，点画片或「观全画」；点页签换章 | 方向键、回车；Page Up、Page Down 换章 | 十字键、A；L2、R2 |
| 取消选择 | | Backspace | B |
| 暂停 | 右上角按钮 | Esc | Start |

标题画面就是第 1 关的灯桌：点银镜或按「转镜」，第一手就会点亮晶体并开始回流。关卡还没解开时，先按「继续修灯」。已经解开的关卡可以从这里查看航星。标题底部有「设置」和「制作人员」。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」三个按钮。克隆会生成一个属于你的项目，模板本身保持不变。`wing.project.json` 写明 `"exampleOf": "levels"` 时，新游戏从 `levels` 骨架起步，Wing 会把本模板的 `src/`、`tests/`、`design.md`、`plan.json`、`tables.json`、`release.json` 和本导读交给智能体作为范例。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：在 450×800 上调用 `wingPlay`，铺满窗口并带暂停按钮，加载数据，存档（版本 1），注册画面，每帧调用 `wing.state` |
| `src/stage.ts` | `W`、`H` |
| `src/content.ts` | `prepareContent`（经 `wing.table` 读表、经 `wing.tune` 读滑杆，缺失时回退到启动数据或随附的 `tables.json` 与 `tuning.json`）、`rowsOf`、`setting`、`optic` |
| `src/data.ts` | `loadLevels`：复制每行关卡，检查潮门（至多两对，每对两个空闲且在盘内的端点），按章序和关序排序 |
| `src/rules.ts` | 谜题本身：`Level`、`initialBoard`、`applyAction`、`legalActions`、`stoneDestinations`、`trace`（光）、`scheduleReturn`、`solve`（最短路求解器）、`boardKey`、`starsFor` |
| `src/state.ts` | `GameState`；`perform`、`undo`、`restart`、`openLevel`、`nextLevel`；每关的成绩与草稿、布局版本、`snapshot`、`initialize`（读档与迁移）、提示邀请（`beginHint`、`grantHint`、`cancelHint`、`invalidateHint`）、`galleryReady`、`report` |
| `src/assembly.ts` | 画片与章画：`chapterPlates`、`paneSlot`、`fitPainting`、`gallerySpread`、`chapterNumeral`、`paneExposure` |
| `src/reveal.ts` | `startsReturn`、`returnFront` |
| `src/spectrum-reading.ts` | `readComponents`：晶体已有、缺少或多出哪些原色 |
| `src/demo-timing.ts` | `goldExposure`、`demonstrationTurn` |
| `src/autoplay.ts` | `autoplay`、`presentationSeconds` |
| `src/audio.ts`、`src/chapter-score.ts`、`src/morning-score.ts`、`src/score-player.ts` | 音效与乐曲：`setupAudio`、`music`、`sound`、`landfallChord`；`encodeScore` 把乐谱的音符渲染成双声道 PCM，由 `startScorePlayer` 在引擎的音乐总线上播放 |
| `src/credits.ts` | `bindCredits`：按当前语言显示署名 |
| `src/scenes/screens.ts` | 注册 `title` 和 `level`；`go`、`playLevel`、`advance` |
| `src/scenes/desk.ts` | `createDesk`：灯桌的标题栏、提示行、镜盘、主按钮、四个按键、输入，`saveGame` |
| `src/scenes/level.ts` | `createBoard`：玻璃、镜位、石槽、棋具、晶体及其色标、读数、提示标记、胜局流程 |
| `src/scenes/beam.ts` | `createLightField`：光束、光点、混色、回流光头 |
| `src/scenes/filter.ts`、`portal.ts`、`spectrum-badge.ts` | 颜色滤镜、潮门对、色标 |
| `src/scenes/hint.ts` | `createHintDialog`、`hintInstruction` |
| `src/scenes/chart.ts` | `createChart`：可滚动的航图，每章一扇玻璃窗 |
| `src/scenes/folio.ts` | 注册 `map`、`result`、`chapter` 和 `end`：航图、结算、章画、四联画 |
| `src/scenes/chrome.ts` | `theme`、`art`、`tablePrint`、`paintPlate`、`boardPlate`、`backdrop`、`label`、`button`、`pageButton`，以及卡片、金框、状态条和纸带（`glass`、`gilt`、`pill`、`ribbon`） |
| `src/scenes/room.ts` | `arrange`、`fit`、`deckLayer`、`headLayer`：窗口里哪里放标题，哪里放灯桌 |
| `src/scenes/light.ts`、`painting-light.ts` | `paintLights`、`createLamp`、`dye`：柔光图和各层光；`paintingLights`：完成的画里的光 |
| `src/scenes/sheet.ts` | `createSheet`：弹窗升起与落下，背后虚化；弹窗里的内容到第一次打开时才建 |
| `src/scenes/pen.ts`、`words.ts` | `finePen`、`broad`：图形的软边；`paragraph`：按量出的宽度换行 |
| `src/scenes/art-slots.ts` | `mountArt`：按字面槽名、`plate-` 美术组或 `wing.slots` 挂图 |
| `src/scenes/presentation.ts`、`pause-inlay.ts` | 无空白帧的画面切换（`holdFrame`、`prepareFrame`）；装饰过的暂停键 |

`game.mjs` 只导入 `src/main.ts`。`scripts/check-release-art.mjs` 是一个发布检查，模板中没有任何地方调用它（见「质量标准」）。下文的模块路径均从 `src/` 算起。

**画面。** `title`（第 1 关的灯桌或存档中的棋盘，带 `front`，不可暂停）与 `level` 共用 `createDesk`。过关后进入 `result`；同一章内接着下一关，本章最后一块画片之后进入 `chapter`；最后一章之后是 `end`。`map`（航图）可从灯桌的「航图」键、暂停菜单（「保存并回航图」）和结算页打开；航图和结算页按整个战役从 1 到 60 给画片编号（「镜港 · 第 1 关」）。切换前，`go` 让旧画面留在屏幕上，直到新画面的图片和文字准备好。

**状态。** `GameState` 包含关卡列表、当前关、棋盘（一个棋具数组：先按表中顺序放银镜和棱镜，再放盐石）、动作历史、步数、当前的 `trace`、提示，以及每关的成绩（最高星数、每个布局版本的最少步数）和草稿（走过的动作）。`wing.progress` 以版本 1 把 `snapshot()` 存入 `auto` 槽（自动试玩写入 `preview`）：每次合法动作、撤销和重来之后，打开关卡时，打开航图时。保存失败会提示，游戏照常进行。读档时会重放每关的草稿，所以光路是重新计算的，而不是存下来的。

**规则与表现。** 所有输入、自动试玩和测试都经由 `perform`、`undo`、`restart` 和 `openLevel`，其下是 `rules.ts` 中的纯函数：接收关卡和棋盘，返回新棋盘或光路。`src/` 顶层的模块除 `main.ts` 外都不从引擎导入值，测试可以直接加载。

**界面。** `scenes/chrome.ts` 的 `theme` 保存 `design.md` 界面一节的设计令牌，交给 `wing.ui.theme`。

| 令牌 | 值 |
| --- | --- |
| `primary` / `onPrimary` | `0xffb376` / `0x231e48` |
| `secondary` / `onSecondary` | `0x204775` / `0xfff7df` |
| `danger` / `onDanger` | `0x924937` / `0xfff1df` |
| `surface` / `onSurface` / `muted` | `0x132754` / `0xfff7df` / `0xbfeaff` |
| `font` | 大标题 36，标题 26，正文 20，注释 17 |
| `radius`、`height` | 12；主按钮 68，次要 57，文字 62 |

每个画面只有一个主操作。灯桌上是镜盘旁的宽按钮，文字随焦点变化：「转镜」「装镜」「移位」、盐石的「推石」、「镜盘」或「查看棋格」，标题有存档时为「继续修灯」。目标不合法（「这件棋具不能移到这里。」）或尚未选择（「先选中棋具或镜位。」）时，按钮变灰并说明原因；回流和显影期间，按键会提示「正在显影，请等画片归册」。结算页的主操作是「下一关」或「观全画」，旁边是「再试一次」和「航图」。

## 系统

测试文件位于 `tests/`。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 银镜布阵（`forwardSlashMirrors`） | `applyAction`、`legalActions`；`desk.ts` 的 `pressCell`、`chooseTray`、`movePiece` | `levels.mirrors`、`sockets` | `optics.test.ts`、`harbor-design.test.ts` |
| 晶体受光（`litCrystals`） | `trace`；`level.ts` 中的晶体与色标 | `levels.sources`、`targets`、`spectra` | `optics.test.ts`、`spectrum-reading.test.ts` |
| 撤销与重来（`canUndo`） | `undo`、`restart`；`rewind`、`requestReset` | | `progress.test.ts`、`salt-stone.test.ts` |
| 最短解与星评（`totalStars`） | `solve`、`starsFor`、`recordResult` | `levels.par`、`previousPars`；`twoStarSlack`、`searchLimit` | `campaign.test.ts`、`optics.test.ts` |
| 航图与续玩（`highestOpenLevel`） | `openLevel`、`highestOpenLevel`、`snapshot`、`initialize`；`map` 画面 | `chapters` | `progress.test.ts`、`campaign.test.ts` |
| 回流显影（`albumTiles`） | `scheduleReturn`、`startsReturn`、`returnFront`；`createLightField`；`result`、`chapter` | `chapters`、`panels`、`levels.panel` | `reveal.test.ts`、`assembly.test.ts`、`gallery-extension.test.ts` |
| 盐石让光（`firstStoneCell`） | `stoneDestinations`、`applyAction`（`push`） | `levels.stones`、`rails` | `salt-stone.test.ts` |
| 棱镜分光（`activeForks`） | `trace`（`kind: 'prism'`） | 带 `kind` 的 `levels.mirrors`、`prismSockets` | `prism.test.ts`、`dock-design.test.ts` |
| 色光汇流（`mixedReceivers`） | `trace`（`mixedCells`）；`beam.ts` 中的混色 | `spectra` | `prism.test.ts`、`dock-design.test.ts` |
| 视频一步提示（`hintCell`） | `beginHint`、`grantHint`；`createHintDialog`、`hintInstruction` | `strings`（`adOffer`、`watch`、`hintTurn`、`hintMove`、`hintPush`） | `hints.test.ts` |
| 滤窗取色，即颜色滤镜（`filteredSpectrum`） | `trace`（`filterInput`、`filterOutput`）；`createFilterView` | `levels.filters` | `filter.test.ts`、`salt-garden-design.test.ts` |
| 双门接航（`litPortalPairs`） | `trace`（潮门跃迁）；`copyPortals`；`createPortalPair` | `levels.portals` | `portal.test.ts`、`tide-station-design.test.ts`、`station-finale.test.ts` |

每个检查键都由 `state.ts` 的 `reportForScene` 经 `wing.state` 逐帧上报：`report()` 加上 `scene` 和 `outcome`。只有在 `end` 画面、且每章的画都已完成时，`outcome` 才是 `won`；其他画面一律是 `playing`，解开一关时也一样。Wing 的试玩按 `plan.json` 的约定检查每个键是否变化或增加。

## 内容即数据

`tables.json` 共 9 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 一行是 | 列 |
| --- | ---: | --- | --- |
| `chapters` | 4 | 一章及其画 | `id`、`order`、`zh`、`en`、`paintingZh`、`paintingEn`、`verseZh`、`verseEn`、`art`、`backdrop`、`music`、`cols`、`rows`、`headerZh`、`headerEn`、`returnZh`、`returnEn`、`developZh`、`developEn`、`paintEffect`；最后一章另有 `galleryTitleZh`、`galleryTitleEn`、`galleryCaptionZh`、`galleryCaptionEn`、`galleryOpenZh`、`galleryOpenEn` |
| `levels` | 60 | 一关 | `id`、`chapter`、`order`、`zh`、`en`、`size`、`sources`、`targets`、`mirrors`、`sockets`、`walls`、`par`、`panel`、`tutorial`；可选 `prismSockets`、`stones`、`rails`、`filters`、`portals`、`previousPars`、`tutorialZh`、`tutorialEn`、`teaches`、`demo`、`panelSlot` |
| `panels` | 60 | 一块画片的位置 | `id`、`level`、`chapter`、`col`、`row`；可选 `slot` |
| `optics` | 8 | 一种棋具 | `id`、`zh`、`en`、`slot`，以及该棋具的读法用词（`darkZh`/`darkEn`、`missingZh`/`missingEn`、`excessZh`/`excessEn`、`fixedZh`/`fixedEn`、`socketZh`/`socketEn`、`risingZh`/`risingEn`、`fallingZh`/`fallingEn`、`passZh`/`passEn`、`inputZh`/`inputEn`、`outputZh`/`outputEn`、`pairZh`/`pairEn`、`exitZh`/`exitEn`、`railZh`/`railEn`、`pushZh`/`pushEn`）；`socketSlot`（棱镜）、`shellSlots`（潮门） |
| `spectra` | 7 | 一种光色 | `mask`、`zh`、`en`、`hex`、`marks`、`hz` |
| `strings` | 64 | 一条界面文字 | `id`、`zh`、`en` |
| `credits` | 4 | 一条署名 | `role`、`roleEn`、`name`、`nameEn` |
| `sounds` | 19 | 一个合成音效 | `id`、`recipe` |
| `music` | 6 | 一段乐曲 | `id`、`play`（`mood`、`seed`、`tempo`、`bars`）、`intensity`、`notes`（`beat`、`length`、`midi`、`voice`、`strength`、`pan`）、`ending`、`finale`、`fittings` |

**一行关卡。** 格子从左上角的 0 起逐行编号，即 `row × size + column`；方向 0 为北、1 为东、2 为南、3 为西；颜色是位掩码，红 1、绿 2、蓝 4。

| 列 | 内容 |
| --- | --- |
| `size` | 棋盘边长：5、6 或 7 |
| `sources` | 灯座：`cell`、`dir`、`color` |
| `targets` | 晶体：`cell`、`color`（需要的确切颜色） |
| `mirrors` | 棋具：`cell`（`-1` 表示在镜盘中）、`slash`（`true` 为 `/`）、`portable`，可选 `fixed`（铆死）和 `kind: "prism"` |
| `sockets`、`prismSockets` | 可安装活动银镜或活动棱镜的空格 |
| `walls` | 截光的礁墙格 |
| `stones`、`rails` | 盐石；石槽边 `[a, b]` 连接相邻两格，盐石每推一次沿槽移动一格 |
| `filters` | `cell`、`color`（允许通过的颜色） |
| `portals` | 至多两对潮门 `[a, b]` |
| `par` | 求解器给出的最少步数；以此步数为三星 |
| `previousPars` | 这一行早先各版布局的三星步数，从旧到新 |
| `panel`、`panelSlot` | 画片编号（为空时取关卡 `id`）和可选的图片槽 |
| `tutorial`、`tutorialZh`、`tutorialEn` | 本关的一句提示：一个 `strings` 编号，或本行自带的双语文字 |
| `teaches`、`demo` | `tutorial_complete` 上报的教学内容；自动试玩的特殊处理（`first`、`undo`、`hint`、`stone`、`mix`、`portal`、`final`） |

各表的连接方式：关卡的 `chapter` 指向一章，章的 `art` 和 `backdrop` 指向图片槽、`music` 指向 `music` 的一行；`panels` 的一行把关卡的画片（`panel`）放进本章网格，没有这一行时，画片按 `order` 取格（从左到右、自上而下，每行 `cols` 格）。晶体的色标和读出的颜色名来自 `spectra`，提示句来自 `strings`。`strings` 和 `credits` 由 Wing 读取，用于 `wing.text` 和制作人员面板；英文界面下，`bindCredits` 换用 `roleEn` 和 `nameEn`。四行署名（策划、编写、绘制、作曲与音效）用两种语言写明 AI；创作者可把 `name` 和 `nameEn` 换成自己的名字。

**滑杆。** `tuning.json` 有 19 个值，由 `prepareContent` 经 `wing.tune` 读取。

| 分组 | 键（默认值） |
| --- | --- |
| 灯桌与光 | `glowWidth`（14）、`pulsePeriod`（0.65）、`returnLead`（0.16）、`returnDuration`（0.9）、`developDuration`（0.55）、`plateHold`（1.08）、`mixLead`（1.85）、`mixRest`（0.18）、`mixDuration`（0.2） |
| 棋具 | `turnDuration`（0.14）、`moveDuration`（0.16）、`pushDuration`（0.22）、`seatDuration`（0.18） |
| 反馈 | `crystalStop`（0.035）、`crystalShake`（0.75）、`shakeDuration`（0.12）、`sfxGain`（0.82） |
| 谜题规则 | `twoStarSlack`（2）、`searchLimit`（32,768） |

**数据从哪里来。** `prepareContent` 逐张表、逐个滑杆向 `wing.table` 和 `wing.tune` 询问。有缺失时，它读取导出包内嵌的启动数据、Wing 的 `boot.json` 或随附的 `tables.json` 与 `tuning.json`，编辑器已提供的值仍然优先。测试通过 `tests/studio-data.ts` 直接读取 `tables.json` 和 `tuning.json`。

**双语。** `wing.text(id, params)` 返回 `strings` 中对应行的 `zh` 或 `en`，并填入 `{n}` 之类的占位符。名称、画名、题记、棋具用词和每关的提示句都写在各自的内容行上，按 `wing.language` 取用；`release.json` 存放双语商店文案。

## 改造指南

**调整转镜键大小。** `src/scenes/desk.ts` 的 `turns.bind` 判定范围要与 `src/scenes/chrome.ts` 里 `pageButton` 的宽高一致。拉高窗口，按住按钮一端试光，滑出取消。再轻点原处，光路应与刚才的预览一致。

### 用一行数据新增一关

1. 复制本章的一行 `levels`，填上新的 `id`、`chapter`、下一个 `order`、名称和棋盘（见「一行关卡」）。每个棋具各占一格，石槽只连相邻两格。
2. `par` 先随便填，然后运行测试：这一关的 `最短解证书` 测试会打印一行 `certificate`，其中的 `minimum` 就是真正的三星步数；`par` 与之不等时测试会失败。把这个数填回去。
3. 画片会自动生成：没有 `panels` 行时，这一关取本章画中的下一格，需要时章画自动加一行。没有单独的画片图片时，`paintPlate` 从章画中裁出这一格。
4. 给它一句提示：一个 `tutorial` 字符串编号，或 `tutorialZh` 与 `tutorialEn`。
5. 调大 `plan.json` 计数里的 `levels`（若在 `panels` 加了行，也调大 `panels`）；`tests/release.test.ts` 会把计数和表格比对。`tests/gallery-extension.test.ts` 追加这样一行，检查它能进入、能解、能归片并解锁。
6. 修改已发布关卡的布局时，把旧的 `par` 追加到 `previousPars`。已存的最佳成绩按布局版本分别保留，该关的旧草稿从新棋盘重新开始。

`tests/campaign.test.ts` 对已发布的 01～60 关做细致检查（格子不重叠、边长 5～7、1～3 盏灯座和 1～4 颗晶体、每章三列五行的画片网格）；其他编号的行同样会得到证书，并加入十二组种子的平衡测试。

### 像各章那样新增一种元素

第一章之后，每章各带来一种元素，接入方式都相同。第三章的颜色滤镜可作范例：

1. **数据。** 在关卡行和 `rules.ts` 的 `Level` 类型中加一个可选列（`filters: [{cell, color}]`），并在 `loadLevels` 中复制它。
2. **规则。** `vacant` 让这些格子不被其他棋具占用；`trace` 决定光在那里怎么走（颜色滤镜让 `allowed & primary` 直行，并记录 `filterInput` 和 `filterOutput`）。玩家可移动的棋具还需要 `legalActions`、`applyAction`，并在 `boardKey` 中占一位（盐石就是这样接入的）。
3. **上报。** 在 `report()` 中为新系统加一个字段（`filteredSpectrum`），并在 `plan.json` 中加一个以它为检查键的系统。
4. **画面与声音。** 一行 `optics`（名称和读法用词）、一个带文件的图片槽、`mountArt`（`scenes/art-slots.ts`）中的一个字面分支、一个接入 `createBoard` 的视图模块（`scenes/filter.ts`）、`sounds` 中的一个配方及其 `sfx-` 槽，以及 `createBoard` 中的触发（`sieve`）。
5. **教学。** 一个只要求一次新观察的入门关，设置 `teaches` 供统计，并写好它自己的 `tutorialZh` 与 `tutorialEn`。
6. **测试。** 为元素写规则测试（`tests/filter.test.ts`），为本章关卡写设计测试（`tests/salt-garden-design.test.ts`）；其余由求解器证书覆盖。

### 使用求解器：证明有解并给出三星步数

1. `rules.ts` 的 `solve(level, board)` 是广度优先搜索，每个合法动作算一步，所以从队列中取出的第一个获胜棋盘就是最短解。棋盘的键是每个棋具的格子和斜向（`boardKey`），与历史和动画无关。状态数超过 `searchLimit`（32,768）时报错停止。
2. 测试逐关独立证明。`tests/campaign.test.ts` 的 `verifyBounds` 枚举从初盘出发能到达的所有棋盘，记下最先获胜的深度（即最少步数），再从所有获胜棋盘往回走，确认每个能到达的棋盘都仍可解：任何一步都不会走进死局。证书测试随后断言 `par` 等于这个最少步数，用 `applyAction` 重放 `solve` 给出的路径，确认只有最后一步才全亮，并打印 `minimum`、`examined`、`reachable` 和路径。
3. 游戏运行时也用同一个 `solve`：提示（取当前棋盘的第一步）和自动试玩。
4. 星评：`starsFor` 在步数不超过 `par` 时给三星，不超过 `par + twoStarSlack`（2）时给两星，再多给一星。首通开启下一关；重玩只会提高星数。

### 新增一章及其画

1. 在 `chapters` 中加一行：`id`、下一个 `order`、名称、画名 `paintingZh`/`paintingEn` 与题记 `verseZh`/`verseEn`、`art`（整幅画的图片槽）、`backdrop`（远景槽）、`music`（`music` 的编号）、网格 `cols` 和 `rows`、章标题与回流、显影的提示语，以及 `paintEffect`（`beacon`、`sails`、`petals` 或 `ferry` 为画添一处活的光，或不填）。最后一章的 `galleryTitle…`、`galleryCaption…` 和 `galleryOpen…` 用于装点四联画。
2. 加入以该 `chapter` 为章的关卡。画片有自己的图片时用自己的（`panels.slot`、`levels.panelSlot` 或与画片同名的槽），没有时用章画中对应的一格，所以起步只需一幅画。
3. 把画和远景声明为带文件的 `sprite2d` 槽。不在 `mountArt` 字面列表中的名字会经 `wing.slots` 加载。
4. 新加一行 `music`，或指向已有的一行；`tests/release.test.ts` 检查每章的 `music` 都存在。
5. 航图、章画画面和四联画都读章表，所以第五章会在三处同时出现；四联画每页至多四幅。`tests/gallery-extension.test.ts` 在一份已通关的存档上加入三列两行、五关的第五章。
6. 调大 `plan.json` 里的 `chapters`。前四章的设计测试要求每章十五关。

### 修改提示

1. 提示永远是从当前棋盘出发的一条最短解的第一步。`state.ts` 的 `beginHint` 在邀请前求出这一步并保密；只有对应的奖励到达时，`grantHint` 才把它公开为 `hintAction` 和 `hintCell`；棋盘的任何变动、重来、换关或读档都会让它失效。提示不算步数，也不改变星数。
2. 邀请和视频在 `scenes/hint.ts`：「提示」（或 H）打开邀请（`adOffer`），「观看视频」以广告位 `puzzle_hint` 调用 `wing.commercial.rewardedAd`；跳过、关闭视频或没有广告服务时，棋盘保持原样（`adUnavailable`）。每一步都上报 `hint_video` 及其状态。若想不看视频就给提示，可以不启动广告，直接用邀请的令牌调用 `grantHint`。
3. 棋盘在 `scenes/level.ts` 的 `drawHint` 中显示提示：在棋具和目标上画双圈、画箭头或转向标记；提示行用 `hintTurn`、`hintMove` 或 `hintPush` 加 `hintCoord`（行与列）写明这一步，并播放 `guide`。
4. `tests/hints.test.ts` 检查奖励只高亮一步最短解、照着走后剩余距离恰好减一，以及过期或重复的回调不会发放提示。

### 新增或替换图片、声音

1. 图片是 `wing.game.json` 中的 `sprite2d` 槽，文件放在 `assets/`；Wing 据此写出 `slots.json`，即素材面板和预览读取的列表。用同名文件替换，或在素材面板里替换。
2. `scenes/art-slots.ts` 的 `mountArt` 把每个固定槽写成字面量，并把画片作为 `plate-` 美术组处理（`plate` 槽是该组的默认图片），因为 Wing 按字面槽名和美术组前缀建立索引。其他已声明的名字从 `wing.slots` 加载。`node scripts/check-release-art.mjs` 检查每张图都是 PNG、图标是正方形，以及 `src/` 中每次 `slot2d` 调用都指向已声明的槽或美术组。
3. `tests/release.test.ts` 检查每张远景、整画、画片、棋具和固定标记都有已声明的 PNG。
4. 音效是 `sounds` 表中的 19 个配方，每个都有一个 `sfx-<id>` 槽，其 `sounds` 列表写着它；在槽里放文件即替换对应的合成音。`music` 行的 `fittings` 可以让某个音效在这段乐曲播放时换一个配方。`sfxGain` 控制音效音量。
5. 灯桌播放本章的 music 行，航图与结算播放 folio，章画与四联画播放 daybreak。默认只播放 encodeScore 渲染的双声道 PCM。设置 theme-bgm 会替换全程配乐。解码失败时仍可游玩。

### 调整数值并验证

1. 规则与内容在 `tables.json`；时长、反馈、`twoStarSlack` 和 `searchLimit` 在 `tuning.json`。Wing 读这两个文件，测试也读同样的文件。
2. 运行测试：Wing 在每个里程碑后用 Node 的测试运行器跑一遍；在本地，从 Wing 文件夹运行 `node --test "<template folder>/tests/*.test.ts"`，Node 需能直接运行 TypeScript（这里用的是 Node 26）。
3. 看输出里的 `certificate`、`balanceRun` 和 `balance` 行。改动棋盘会改变它的证书；`par` 必须随之修改，`design.md` 验收一节的三星步数表也要同步。

## 质量标准

**规则测试。** `tests/` 中有 22 个测试文件、169 个测试（其中 60 个是逐关证书）和一个夹具 `studio-data.ts`。在当前版本，Node 26 下 169 个测试全部通过，用时不到一秒。

| 方面 | 文件 |
| --- | --- |
| 光与棋具 | `optics.test.ts`、`prism.test.ts`、`filter.test.ts`、`portal.test.ts`、`salt-stone.test.ts`、`spectrum-reading.test.ts` |
| 各章设计 | `harbor-design.test.ts`、`dock-design.test.ts`、`salt-garden-design.test.ts`、`tide-station-design.test.ts`、`station-finale.test.ts` |
| 进度与存档 | `progress.test.ts`、`campaign.test.ts`（布局版本、旧存档） |
| 回流与成画 | `reveal.test.ts`、`assembly.test.ts`、`gallery-extension.test.ts` |
| 提示 | `hints.test.ts` |
| 内容、发布与声音 | `content.test.ts`、`release.test.ts`、`foundation.test.ts`、`morning-score.test.ts` |
| 自动试玩 | `demonstration.test.ts` |
| 全程 | `campaign.test.ts`：60 关的证书和十二组种子的整局测试 |

**证书。** 每一关的最少步数都等于它的 `par`，且每个能到达的棋盘都仍可解。四章三星步数之和依次为 40、40、45、52，共 177 步；搜索规模最大的是第 60 关（384 个棋盘，8 步）。

**平衡测试。** `tests/campaign.test.ts` 从空存档开始，按顺序把 60 关完整走十二遍（种子 1～12），一遍沿最短路线，一遍先随机走至多两步再由求解器收尾，都经由与玩家相同的 `perform` 入口。

| 目标（`design.md` 验收） | 断言 | 当前版本输出 |
| --- | --- | --- |
| 最短路线 | 每关步数等于 `par`，180 颗星，60 块画片 | 12/12：177 步，180 颗星 |
| 试错路线 | 走完 60 关，星数 120～180，每章 15 块画片 | 12/12：196～216 步，157～167 颗星 |
| 折算用时 | 每块棋盘读 8 秒、每步 4 秒、每块画片 2.2 秒：18～55 分钟 | 23.27～24.60 分钟，中位数 23.97 |

`balance` 行上报 `winRate`（1，即 12 局全胜），旁边的 `optimalWins` 和 `trialWins` 是局数，测试对三者都做断言。

**发布检查。** `node scripts/check-release-art.mjs`（可在任意目录运行，它自己找到模板文件夹）在当前版本输出「Verified 104 picture slots, including the square store icon.」。模板中没有任何地方调用它。

**基础功能。**

| 项目 | 游戏中的实现 |
| --- | --- |
| 双语 | `strings`（63 行）、内容行上的 `zh`/`en`、英文署名、`release.json`；语言在 Wing 设置中切换 |
| 标题 | 第 1 关的灯桌，或带「继续修灯」的存档棋盘；「设置」和「制作人员」 |
| 暂停 | `wingPlay` 的 `pauseButton`，以 `ui-pause` 嵌片装饰，Esc 和 Start；经 `wing.pause.items` 加入「保存并回航图」 |
| 存档 | `wing.progress.configure` 版本 1，每次动作后存档，每关保留草稿，每个布局版本分别记录最少步数，保存失败时提示 |
| 界面 | `theme` 经 `wing.ui.theme` 生效，每个画面一个主操作，不可用的按钮说明原因，每个格子都有读屏名称 |
| 手机 | 竖屏 450×800，海湾铺满任何长宽比的屏幕，标题和暂停键避开刘海，按键靠拇指一侧，每种动作都可拖动或两次点按完成 |
| 新手 | 第 1 关只有一面可转的银镜和一句「点一下镜子，让金光照进晶体。」；每章第一关只教一件事 |
| 音乐与音效 | 六段渲染配乐、19 个各有槽位的音效、一个用于全程配乐的 `theme-bgm` |
| 减少动态效果 | `game.reducedMotion`：没有光点、光头、震屏、顿帧和光屑；回流与画片原地亮起 |
| 制作人员 | `credits` 表按职责用两种语言写明 AI；创作者可替换 `name` 和 `nameEn` |
| 商店页 | `release.json`：版本 1.0.0、名称、简介、正文、每种语言六个关键词 |
| 统计 | 见下表 |

| 事件 | 时机 | 位置 |
| --- | --- | --- |
| `level_start` | 灯桌打开一块未解的棋盘时，以及确认重来之后 | `screens.ts`、`desk.ts` |
| `level_win` | 解开一关 | `desk.ts` 的 `submit` |
| `tutorial_complete` | 首次通过带 `teaches` 的关卡 | `submit` |
| `upgrade` | 首通开启下一关，或重玩获得更多星 | `submit` |
| `level_lose` | 确认重来 | `requestReset` |
| `hint_video` | 提示视频的请求、获奖、跳过或不可用 | `scenes/hint.ts` |
| `chapter_complete`、`campaign_complete` | 一幅章画揭开；四联画打开 | `scenes/folio.ts` |

## 用到的新能力

这些做法来自引擎 7.3 到 7.5 的新接口。每条写明在哪里、为什么这样用、怎么调。

- **铺满窗口**（`main.ts`、`scenes/room.ts`）。`fit: 'expand'` 让海湾铺满任何屏幕，`wholeWindow: true` 让小游戏用上整块屏幕，`arrange` 在窗口变化时重新摆放。设计尺寸仍是 450×800，棋盘不会变形。长屏多出的高度放在标题和棋盘之间，按键留在拇指够得到的下方，标题和暂停键按 `game.safe` 避开刘海。上下各能挪多远由 `room.ts` 的 `reach`（150）决定。普通显示器上由 `room.ts` 的 `sharpness` 算出 `pixelRatio`，按屏幕的像素出图，大窗口里的字和画不发虚；手机和高清屏本来就是每单位两个像素。这里不用 `'screen'`：4K 屏和带鱼屏上它给出的倍数不整齐，带投影的字会画不出来，虚化也会超出一帧的上限。
- **柔光**（`scenes/light.ts`、`scenes/beam.ts`、`scenes/level.ts`）。启动时用 `game.browser.textureFromPixels` 画一张 512×256 的白色图，里面有圆光、星芒、光带、光束和光环。每处光只是 `Mesh2D` 里贴着它的一个四边形，颜色写在顶点上，所以一层里有上百处光也只画一次，电脑和手机的安装包也放得下。光的宽窄调 `glowWidth`，边缘有多软改 `light.ts` 的 `strength`。
- **晶体绽放**（`scenes/level.ts`）。晶体刚点亮的 0.6 秒加上 `renderEffect` 的 `glow`，随后取下，所以平时只有给晶体染色的几处滤镜。强弱改 `blur`（14）和 `strength`（2.4）。没有滤镜时，光晕和星芒照样亮起。
- **弹窗背后的虚化**（`scenes/sheet.ts`）。提示和重来的弹窗升起时，灯桌的 `blurRadius` 逐级加到 5，关掉时再清晰回来。`blurRadius` 只收 0 到 8 的整数。虚化加在 `game.world` 上，换页时它不会重建，所以每一页都用 `wing.scenes.scope.use` 登记收尾：无论谁换的页，弹窗先收掉，画面先变清晰。窗口的像素多到一帧放不下虚化时，`canBlur` 让弹窗只压暗背景。
- **可滚动的航图**（`scenes/chart.ts`）。`createSkinUi` 把四章六十块画片放进一个列表，只创建看得见的几排。页签跳到各章，右侧的光条显示还有多长。画片、星星和锁用的是模板原有的图，新增章节会自动排进去。进度里的数字用 `TextRun` 放大。这个列表不管键盘和读屏，所以 `folio.ts` 把方向键交给航图的 `move`、`leaf` 和 `press`，让白框停在画片或「观全画」上，每一处另有一个透明的命名按钮。
- **玻璃按键与金框**（`scenes/chrome.ts`、`scenes/pen.ts`）。按键、卡片和画框用渐变填充，`Graphics.smoothing` 给圆角一条软边。按键的亮边是垫在下面的一块，不是描线，因为带软边的线要多用两倍的三角形。铺满窗口的渐变和自己会淡出的形状用 `broad`，不加软边。
- **压在画面上的字**（`scenes/chrome.ts` 的 `label`、`scenes/words.ts`）。标题和按键上的字用 `stroke` 与 `shadow`，在亮处暗处都看得清。描边宽度取四分之一的倍数。`breakLines` 按量出的宽度换行，居中的几行长短接近，中英文都不会出框。关名太长时字号缩小，不压到暂停键。
- **完成的画**（`scenes/painting-light.ts`、`scenes/folio.ts`）。灯塔的光、晨星、露珠和船灯取自同一张柔光图。长屏上画片会放大，用满标题和按键之间的高度。

打开「减少晃动和闪光」后，光点停下，弹窗原地淡入，虚化减到 2，晶体不再绽放，画里的活光也收起。

## 用到的引擎功能

| API | 用途 | 位置 |
| --- | --- | --- |
| `wingPlay`（`@egret/wing/runtime`） | 舞台、铺满窗口（`fit`、`arrange`、`orientation`、`wholeWindow`、`pixelRatio`）、暂停按钮、帧时序、`setup`、`update` | `main.ts`、`scenes/room.ts` |
| `wing.scenes` | 六个画面，标题带 `front` | `main.ts`、`scenes/screens.ts`、`scenes/folio.ts` |
| `wing.table`、`wing.tune` | 表格与滑杆 | `content.ts` |
| `wing.text`、`wing.language` | 双语 | 各画面、`credits.ts` |
| `wing.progress` | 带版本的存档 | `main.ts`、`scenes/desk.ts`、`scenes/screens.ts` |
| `wing.theme`、`wing.ui.theme`、`wing.ui.button`、`wing.ui.toast` | 设计令牌、按角色区分的按钮、原因提示 | `main.ts`、各画面 |
| `wing.pause`、`wing.settings`、`wing.credits` | 暂停菜单、语言切换、标题上的设置和制作人员 | `scenes/desk.ts`、`credits.ts`、`scenes/screens.ts` |
| `wing.slot2d`、`wing.slots`、`wing.asset`、`wing.act`、`wing.tag` | 可替换的图片、晶体的 `cheer`、带名称的部件 | `scenes/art-slots.ts`、`scenes/level.ts`、`scenes/beam.ts` |
| `wing.commercial.track`、`wing.commercial.rewardedAd` | 统计、提示视频 | 各画面 |
| `wing.juice.popup`、`wing.emitEvent`、`wing.state`、`wing.autoplay` | 飘字、事件、逐帧状态、自动试玩 | `scenes/desk.ts`、`main.ts`、`autoplay.ts` |
| `game.gestures`、`game.onTap`、`game.button`、`game.keys`、`game.hints` | 拖动、点按、按键、按键提示 | `scenes/desk.ts`、`scenes/level.ts`、`scenes/folio.ts` |
| `game.tween`、`after`、`burst`、`shake`、`hitStop` | 动效与反馈 | 各画面 |
| `createSkinUi`、`TextRun` | 滚动列表、页签、按钮、滚动条，字大小不一的一行 | `scenes/chart.ts` |
| `game.browser.textureFromPixels`、`Mesh2D`、`createTexturedGeometry2D`、`createSharedMaterial2D` | 柔光图，贴着它的各层光，染色的图片 | `scenes/light.ts`、`main.ts` |
| Graphics 渐变、`smoothing`、`blendMode`、`clipRect`、`game.mix` | 玻璃按键与金框、软边、扫过画的光、裁切的画片、颜色混合 | `scenes/chrome.ts`、`scenes/pen.ts`、`scenes/folio.ts` |
| `renderEffect` 的 `colorMatrix`、`glow`、`blurRadius` | 晶体的颜色与绽放、弹窗背后的虚化 | `scenes/level.ts`、`scenes/sheet.ts` |
| `game.sfx`、`game.music`、`createBrowserAudio` | 音效、自定义配乐、在音乐总线上播放的渲染乐谱 | `audio.ts`、`score-player.ts` |
| `game.browser.loadTexture`、`game.image` | 在画面显示前解码图片 | `scenes/screens.ts`、`scenes/presentation.ts`、`scenes/art-slots.ts` |
| `game.reducedMotion`、`game.timeScale` | 减少动态效果、自动试玩速度 | 各画面、`autoplay.ts` |
| `game.sprite`、`text`、`rect`、Graphics | 绘制 | 各画面 |

## 制作过程

原项目基于白鹭 7.0.6。初版需求和里程碑保存在 wing.project.json 与 plan.json 中。7.2.0 版使用 OpenAI 图像生成制作新插画，结合程序绘制的界面与效果。模板代码、插画和配乐改编按 Apache-2.0 提供。
