# 灯湾夜市 · Egret Wing 模板

## 从开笼到第二位客人

点一下阿箬递来的青叶团，笼屉上方会出现两份合成后的点心。拖到另一份上，或再点另一份，即可合成。把竹笼双糕摆上摊，备一枚米团，给舟伯交单。开摊按钮上方留有白鹭引擎 7 的小落款。

从小票回到案板时，下一位客人的两种点单都要一份青叶团。先备两枚米团，合成青叶团。等客人入座，再按单子补足其他食材。已经够交单的份数要留着。提示不会自动扣体力，也不会替你合成。

改配方时，一起调整点心的 `next`、图像和双语名称，笼屉上的预览会跟着变化。试着把后续两张单子改成没有共同的青叶团。客人还没入座时，就不该提示提前备料。

## 开场蒸笼与素材

72 个可编辑图像槽位包括新绘的开场画、30 道点心、7 位人物、9 张摊面和账页等。风格参考图另存为 `assets/style.jpg`。开场两枚青叶团直接取自实际案板，读档不会再送一对。

配乐改编自传统曲《茉莉花》。旋律依据 John Barrow《Travels in China》1804 年版第 316 页的[《Moo-lee-wha》公版乐谱](https://www.gutenberg.org/files/28729/28729-h/images/i_mooleewha.png)。三个版本均在本地合成，未采样现成录音。

7.2.1 版在 Windows Edge 158 无头模式下核对了点选、拖合、键盘、取消、首单、重开和音乐进度。Galaxy Z Fold7（Android 17，Chrome 158，411 × 813 CSS 像素）用自动触控从开场拖合到交单。重开领取后保留一个招牌和 8 经验，50 铜钱含首单 48、营业 1 和离店 1。此处未做真人听感评测或长时帧率统计。

《灯湾夜市》（Lantern Bay Market）是一款竖屏合成放置经营游戏。阿箬在河湾夜市摆小吃摊：玩家在 7×9 的案板上把两件相同的菜拖到一起，合成下一级；点备料器（花 1 体力）产出一级原料；把三级以上的菜摆上摊位当招牌，按分钟进账；再给在摊前排队的街坊交单，换取金币和经验。经验让街灯一盏盏亮起，依次开放新食谱、新摊位和街饰，直到办成满街灯宴。按文件清点：1 条街、7 位人物（阿箬和 6 位顾客）、63 个案板格、3 条各 10 级的食谱（30 道菜）、3 个备料器、3 个摊位各 3 档（9 种立面）、8 个街级（8 盏灯）、18 种订单、3 件街饰、分 3 组的 9 项每日差事、7 页签到、4 步新手引导、最长 8 小时的离店收益（可看视频翻倍）、23 张内容表，以及 `plan.json` 中的 14 个系统。舞台为 450×800 竖屏，支持触屏、鼠标、键盘和手柄。

## 高光时刻

`wing.project.json` 的 `wow` 字段和 `design.md` 描述了两件事：案板上方一条活的街，以及高阶菜引发的烟花。

- **街会长大。** 案板上方那条横幅就是夜市本身。每升一个街级就多亮一盏灯，新灯一盏接一盏地亮起。街级越高，夜色越淡；摆了招牌的摊前会投下一圈暖光；翻新的摊位整面换新；六位顾客从桥头或埠头走进来，在摊前最多排三人，交单后拎着纸包离开。
- **烟花。** 合出五级及以上的菜时（首次和之后每一次都算），一颗金星从案板飞上屋脊，烟花沿着摊位一簇接一簇绽放，整条街和河面一起变暖，最后一簇的光在水面铺开。五、六级 2 簇，七、八级 3 簇，九、十级 4 簇。

| 环节 | 位置与时机 |
| --- | --- |
| 触发 | `src/feedback.ts` 的 `answer` 收到 `merge` 结果时；`src/rules/fireworks.ts` 的 `mergeBlooms` 从 `tiers.fireworks` 读取簇数 |
| 形式 | `celebrationMode`：常规为 `relay`，减少动态效果时为 `glow` |
| 路线 | `fireworkRoute` 把各簇均匀分布在 `streetLayouts.fireworks` 的地标上；倒影位于 `streetLayouts.reflection` |
| 演出 | `src/scenes/fireworks.ts` 的 `lightTheQuay`：0.04 秒顿帧和轻微震屏，`rocket` 音效；金星第一段飞行 0.46 秒，之后每拍按 `fireworkInterval`（0.36 秒，见 `tuning.json`）飞行。每簇 0.25 秒内绽开、0.52 秒内淡去，配一声逐簇升调的 `bloom`。第一簇时暖光在 0.22 秒内铺满，最后一簇后 0.64 秒内退去；倒影 0.26 秒铺开，0.72 秒内消散 |
| 街坊抬头 | `src/scenes/street.ts` 的 `watchFireworks` 让阿箬和等候的顾客经 `wing.act` 做出 `cheer` |
| 灯与立面 | `src/scenes/street.ts` 的 `buildStreet`：灯数取 `levels.lamps`，位置取 `streetLayouts.lamps`，每盏新灯在上一盏之后 0.19 秒开始、0.58 秒内亮起；`revealRenovation` 和 `revealInstall` 展示新立面和新街饰 |
| 升街级 | `src/main.ts` 的 `apply`：`lamp` 音效、短暂闪光、切换该级配乐并弹出提示 |
| 上报数值 | 经 `wing.state` 上报的 `highestMergedTier` 和 `marketLevel` |

**减少动态效果。** `game.reducedMotion` 打开时（Wing 设置中的「减少晃动和闪光」，或系统偏好），`celebrationMode` 返回 `glow`：街面和倒影原地亮起（0.26 秒亮起、停留 0.36 秒、0.45 秒退去），没有金星、烟花、粒子、震屏和顿帧。新灯直接点亮，行走和摆动幅度减小，升街级时不再闪光。

**自动试玩中。** Wing 自行试玩时，`src/autoplay.ts` 以正常速度展示第一次合出五级菜：两份四级菜先在案板上停 0.7 秒，一份滑向另一份（`previewDrop`），之后等烟花放完再继续。第一次重复合出时以两倍速播放，此后成批演示。

## 试玩与克隆

新摊开张，先别合成。直接点铜牌上的「开摊」。两枚青叶团还并排摆在第 5 行，体力仍是 40 点。

点选或拖起一份食材，玉色边框和加号会标出所有可合成的目标。满级食材不显示合成标记。开场点选第 5 行第 3、4 格的青叶团，或把一个拖到另一个上，均可合成三级点心。每格的点击区域固定，读屏名称再长也不会挡住相邻格。

| 操作 | 触屏或鼠标 | 键盘 | 手柄 |
| --- | --- | --- | --- |
| 合成或搬动 | 把菜拖到相同的菜或空格上，或依次点两格 | 方向键或 WASD 移动焦点，回车拿起、放下 | 方向键、A |
| 摆招牌 | 把菜拖到街上它的摊位，或选中后按「摆招牌」 | 焦点在操作带上时按回车 | A |
| 查看菜品 | 长按菜，或选中不可陈列的菜后按「看菜谱」 | | |
| 备料 | 底栏最宽的备料按钮 | 空格 | |
| 换食谱 | 备料按钮旁的箭头 | G | Y |
| 交单 | 订单条上的「交单」 | Tab 切到订单条，回车 | 肩键、A |
| 翻页 | 底栏的「订单」「摊位」「历页」；点街上的摊门 | Tab 在案板、订单、备料器、摊位、历页、操作带、食谱之间轮换；在账页上 Backspace 返回，左右键翻页签 | B、方向键 |
| 暂停（标题除外） | 右上角按钮 | Esc | Start |

新摊开张时，依次点选蒸笼里的两枚青叶团，或将一枚拖到另一枚上，即可合成三级竹笼双糕。选中双糕，点「摆招牌」，再点「备米团」和「交单」。舟伯付 48 铜钱，另得 8 经验。方向键或 Tab 切换开场焦点，回车确认，空格或「开摊」直接进案板。读档时点「继续营业」，若有离店收益会先到账页。

在 Egret Wing 的项目中心，模板卡片上有「试玩母版」「导读」（即本文）和「克隆为我的项目」。克隆会生成一个属于你自己的项目，模板本身保持原样。由于 `wing.project.json` 写明了 `"exampleOf": "management"`，从 `management` 骨架新建游戏时，Wing 会把本模板的 `src/`、`tests/`、`design.md`、`plan.json`、`tables.json`、`release.json` 和本导读交给智能体作为范例。

### 调整递餐动作

每位客人都是一幅完整的手绘图。在 `src/resident-motion.ts` 里以脚底为支点调整步幅、点头幅度和手持位置。单独控制叶包的移动。用正常速度看舟伯的第一单，阿箬探身递出蒸笼，舟伯低头接过叶包，阿箬顺势收回蒸笼。交单后约 0.29 秒暂停，确认叶包与阿箬的红围裙之间留有空隙。舟伯沿码头向左拐时，叶包应始终留在同一只手上。开启减少动态效果后重看，确认叶包立即出现在他手上，奖励仍然清楚。

## 架构图

| 模块 | 内容 |
| --- | --- |
| `src/main.ts` | 入口：以 450×800 启动 `wingPlay`，载入数据，第 6 版存档，十二个场景，统一的操作入口 `apply`，账单与视频流程，营业时钟，自动保存，埋点，每帧上报 `wing.state` |
| `src/stage.ts` | `W`、`H` |
| `src/content.ts` | `loadMarket`（经 `wing.table` 读表，缺表时读随包的 `tables.json`），`loadFeel` 与 `feel`（`tuning.json` 的四个手感值） |
| `src/data.ts` | 数据表类型，`loadData`（建立索引、按街级推出开放清单、校验引用），`MissingTable` |
| `src/state.ts` | `GameState`、`createState`、`restoreState`（迁移与离店记账）、`snapshotForSave`、`recoverEnergy`、`report` |
| `src/rules.ts` | `act`，唯一的事务入口：先用 `tick` 记时，再执行一个操作，最后调用 `sealFeast` |
| `src/rules/actions.ts` | `Action` 联合类型（14 种）、`Result`、`reject` |
| `src/rules/board.ts` | `generate`、`drop`（搬动或合成）、`discard`、`countItem` |
| `src/rules/stalls.ts` | `stock`、`unstock` |
| `src/rules/prices.ts` | `stallRate`、`rate`、`accrueSales`（精确保留零头） |
| `src/rules/clock.ts` | `tick`（顾客、体力、营业收入、换日），`nextEnergySeconds` |
| `src/rules/orders.ts` | `deliver`、`canDeliver`、`focusedTicket` |
| `src/rules/progression.ts` | `issueTicket`、`reconcileStreet`（街级与解锁）、`selectChain` |
| `src/rules/renovation.ts` | `renovationOffer`、`renovate`、`stallFacade` |
| `src/rules/guests.ts` | 街上人流：`advanceGuests`、`seatedGuest`、`depart`、`restoreQueuePlace` |
| `src/rules/opening.ts` | `recordOpeningAction`、`nextOpeningAction`（引导的下一步真实操作） |
| `src/rules/offline.ts` | `bookOffline`、`claimOffline`、`restoreLedger`、`counterRows` |
| `src/rules/calendar.ts` | `localDay`、`tasksForDay`、`recordDailyEvent`、`claimTask`、`signDay`、`advanceDay` |
| `src/rules/feast.ts` | `feastProgress`、`sealFeast`、`validFeast` |
| `src/rules/fireworks.ts` | `mergeBlooms`、`celebrationMode`、`fireworkRoute` |
| `src/saved-dishes.ts` | `migrateDishReferences`：旧存档里改过名的菜 |
| `src/market-events.ts` | `trackEntry`、`beforeAction`、`trackAction`（埋点） |
| `src/rewarded-bill.ts` | `createBillVideo`、`hasRewardedPlacement` |
| `src/autoplay.ts` | `createAutoplay`、`marketDecision`：自动试玩和平衡测试的决策 |
| `src/feedback.ts` | `answer`（按结果放音效、粒子和飘字）、`flyCoins`、`marketMusic`、`feastMusic`、`prepareSound` |
| `src/scene-art.ts` | `welcomeArt`、`openingArt`、`sceneArt`、`sceneTextures`：每个画面需要哪些图，在显示前先解码 |
| `src/art-registry.ts` | `artRegistry`：每个已声明图槽的字面挂载项，由 `tools/prepare-art.mjs` 写出 |
| `src/art-references.ts` | `checkArtReferences`：表中每张图都有已声明的图槽 |
| `src/scenes/theme.ts` | `marketTheme`，设计令牌 |
| `src/scenes/room.ts` | `room`、`arrange`、`fit`、`pageLayer`、`overlay`、`skyBar`、`shores`：市集在任何形状的窗口里站在哪里 |
| `src/scenes/pen.ts` | `finePen`：让所有手绘图形边缘平滑；`plainPen`：不带平滑边 |
| `src/scenes/stamps.ts` | `cutStamps`、`stamp`、`stampLayer`：把反复出现的小件画进一张小图，再贴到各处 |
| `src/scenes/widgets.ts` | `art`（挂载图槽）、`label`、`box`、`plate`、`brass`、`broad`、`buttonArea`、`namedButtonArea`、`fitPicture`、`star` |
| `src/scenes/skin.ts` | `marketUi`：全店共用的皮肤界面，以及页面打开的动作、进度条、滚动条和按字数缩放的单行字 |
| `src/scenes/page.ts` | `openPage`、`paperSheet`、`pageButton`、`counterBehind`：账页的底、纸、按钮和身后虚化的柜台 |
| `src/scenes/counter.ts` | `buildCounter`：资源栏、订单条、底栏、备料器、引导、键盘焦点区 |
| `src/scenes/board.ts` | `buildBoard`：格子、拖动、长按、合成回弹、可朗读的格名；`cellCenter` |
| `src/scenes/street.ts` | `buildStreet`、`revealRenovation`、`revealInstall`、`watchFireworks` |
| `src/shaders/` | 四个着色器：水面、灯光、热气、青花 |
| `src/scenes/market-shaders.ts`、`src/scenes/shader-shelf.ts` | 在标题页备好着色器；各画面从架子上取，架子空着就照原样画 |
| `src/scenes/fireworks.ts` | `lightTheQuay`、`fireworksPlaying` |
| `src/scenes/ledger.ts` | `buildLedger`：订单、摊位、小票、灯宴进度、菜品、食谱和街饰各页 |
| `src/scenes/bill.ts` | `buildBill`：离店账单 |
| `src/scenes/calendar.ts` | `buildCalendar`：今日差事与签到页 |
| `src/scenes/feast.ts` | `buildFeast`（灯宴合影）、`drawFeastRequirements` |
| `src/scenes/display-dish.ts` | `displayDish`：替换摊上招牌前的换菜报价 |
| `src/scenes/voices.ts` | `sayLine`、`greet` |

`game.mjs` 只负责导入 `src/main.ts`。代码旁还有两个工具：`tools/prepare-art.mjs` 核对美术并重新生成 `src/art-registry.ts`，`tools/check-opening.mjs` 在真实浏览器里跑一遍开局（见「质量标准」）。下文提到模块时写 `src/` 之下的路径。

**场景流转。** `main.ts` 注册 `title`（由 `welcome.ts` 构建的可操作蒸笼，以 `front` 注册，不可暂停）、`market` 和十个账页：`orders`、`stalls`、`calendar`、`receipt`、`goal`、`food`、`chains`、`decor`、`offline`、`feast`。标题和经营台共用 `buildCounter`；账页由 `buildLedger` 搭建，账单、历页和灯宴交给各自的模块。在标题上第一次合成或点「开摊」即进入经营台；有待领账单时先显示 `offline`。各账页返回经营台；首次交单 1.45 秒后打开 `receipt`；灯宴封存时打开 `feast`；暂停菜单里的「收摊离店」回到标题。每次切换前，`go` 先解码下一画面要用的图（`sceneArt`）。

**状态。** 一个 `GameState`（`state.ts`，第 6 版）存放案板、各摊招牌与档次、钱包、体力和经验、各时钟与零头、待领账单、历页、各摊票据、街上的顾客、街饰、引导、开张小票、灯宴留影，以及 `report()` 上报的计数。Wing 把 `snapshotForSave` 存进 `auto` 槽（自动试玩用 `slot3`）：每次操作成功后保存，前台至少每 `economy.autosaveMs`（10 秒）保存一次；页面隐藏时保存，重新显示时把离开的时间记账。

**规则与画面分离。** 所有输入、自动试玩和规则测试都走 `act(state, data, action, now)`：它先把营业收入和街上人流推进到 `now`，再执行一个操作，返回 `Result`，由 `answer` 转成声音和动效；音效和特效不会发钱。`data.ts`、`state.ts`、`rules.ts`、`rules/*`、`saved-dishes.ts`、`market-events.ts`、`rewarded-bill.ts`、`autoplay.ts` 不引入任何引擎值，测试可以直接加载。

**界面。** `scenes/theme.ts` 中的 `marketTheme` 存放 `design.md`「界面」一节定下的令牌，在 setup 时传给 `wing.ui.theme`。

| 令牌 | 取值 |
| --- | --- |
| `primary` / `onPrimary` | `0xf2b360` / `0x38261e` |
| `secondary` / `onSecondary` | `0x35584b` / `0xffedc6` |
| `danger` / `onDanger` | `0x964331` / `0xffedcf` |
| `surface` / `onSurface` / `muted` | `0x253b36` / `0xffedc6` / `0xd4c3a5` |
| `font` | 大标题 34、标题 26、正文 18、注释 16 |
| `radius`、`height` | 17；主按钮 64，次按钮和文字按钮 52 |

每个画面只有一个主操作。标题上是 332×69 的「开摊」/「继续营业」；经营台上是 218×54 的备料按钮，周围是换食谱箭头、「订单」「摊位」「历页」「交单」，以及选中菜后出现的操作带（「摆招牌」或「看菜谱」）。在账页上，第一个没有指定角色的命令成为底部的宽主按钮（`wing.ui.button`；空摊位页上是「摆招牌」），其余为次要或警示按钮。账单的主操作是「领取原额」，「看视频领双份」和「收起账单，回摊位」为次要；历页的主操作是「领取」或「盖今日戳」；灯宴的主操作是「回街经营」。带原因的按钮不可用，按下时会说明原因：翻新还差的铜钱或街级（`renFunds`、`opensAt`）、尚未开放的街饰或食谱、差事的进度、案板已满，或视频无法播放。订单页上，缺少的菜会列成一行，点按即回到案板并选中对应食谱的备料器。被拒绝的操作以提示条显示对应的 `err_` 文字；体力不足时，备料按钮显示距下一点体力的倒计时（`energyNext`）。点击区域至少 51×51（`buttonArea`），每个案板格都会读出行、列、菜名、品级和当下可做的操作。

## 系统

测试文件都在 `tests/` 下。

| `plan.json` 中的系统（检查键） | 代码 | 数据 | 测试 |
| --- | --- | --- | --- |
| 备料与回力（`prepEnergySpent`） | `generate`；`recoverEnergy`、`nextEnergySeconds` | `generators`、`chains`；`economy` 的体力字段 | `preparation.test.ts` |
| 双件合成（`highestMergedTier`） | `drop`；`buildBoard` | `items`、`tiers` | `board.test.ts`、`drops.test.ts`、`progression.test.ts` |
| 招牌摆摊（`stockedStalls`） | `stock`、`unstock`；`displayDish` | `stalls`、`tiers.displayable` | `stalls.test.ts` |
| 摊位流水（`onlineSalesGold`） | `stallRate`、`accrueSales`、`tick` | `stallRates`、`stallGrades`、`economy.salesDenominator` | `sales.test.ts`、`renovation.test.ts` |
| 街坊订单（`deliveredOrders`） | `deliver`、`issueTicket` | `orders` | `orders.test.ts`、`ticket-book.test.ts` |
| 开张引导（`openingReceiptValue`） | `recordOpeningAction`、`nextOpeningAction`；`buildCounter` 中的引导 | `tutorial`、`openingStock`、`economy.firstOrder`、`goals` | `opening.test.ts`、`balance.test.ts` |
| 街级解锁（`marketLevel`） | `reconcileStreet`、`selectChain`；`loadData` 中的开放清单 | `levels`；`chains`、`stalls`、`residents`、`decorations`、`orders` 的 `minLevel` | `progression.test.ts` |
| 铺面翻新（`renovationGoldSpent`） | `renovationOffer`、`renovate`；`revealRenovation` | `stalls.facades`、`stalls.renovationPrices`、`stallGrades` | `renovation.test.ts` |
| 街坊排队（`waitingGuests`） | `advanceGuests`、`depart`；`buildStreet` | `residents`、`streetLayouts`、`levels.guestCap`、`economy` 的来客字段 | `street-traffic.test.ts` |
| 街饰布置（`installedDecorCount`） | `rules.ts` 中的 `installDecor`；`revealInstall` | `decorations` | `decor.test.ts` |
| 离线收账（`offlineGoldClaimed`） | `bookOffline`、`claimOffline`；`restoreState`；`createBillVideo`；`buildBill` | `economy.offlineCapMs` | `offline.test.ts`、`rewarded-bill.test.ts`、`restore.test.ts` |
| 今日差事（`taskRewardGold`） | `tasksForDay`、`recordDailyEvent`、`claimTask`；`buildCalendar` | `dailyTasks` | `daily-tasks.test.ts` |
| 七日签到（`signedDays`） | `signDay`、`signable` | `checkInRewards` | `check-in.test.ts` |
| 满街灯宴（`outcome`） | `feastProgress`、`sealFeast`、`validFeast`；`buildFeast` | `goals`（`feast`） | `feast.test.ts` |

烟花由 `fireworks.test.ts` 覆盖。每个检查键都经 `wing.state` 逐帧上报（来自 `report()`，另加 `scene`）；Wing 的试玩会检查它是否按 `plan.json` 的预期变化或增长。

## 内容即数据

`tables.json` 共 23 张表，每张由 `label` 和 `rows` 组成。

| 表 | 行数 | 每行是 | 列 |
| --- | ---: | --- | --- |
| `boardLayouts` | 1 | 案板 | `id`、`columns`、`rows`、`x`、`y`、`cellWidth`、`cellHeight` |
| `openingStock` | 3 | 开局的一件菜（格坐标从 1 起） | `id`、`col`、`row`、`item` |
| `economy` | 1 | 营业规程 | `id`、`initialEnergy`、`initialGold`、`initialXp`、`energyCap`、`recoveryMs`、`salesDenominator`、`offlineCapMs`、`autosaveMs`、`firstOrder`、`firstCustomer`、`chain`、`guestIntervalMs`、`walkSpeed`、`queueCapacity` |
| `chains` | 3 | 一条食谱 | `id`、`zh`、`en`、`minLevel`、`generator`、`stall` |
| `tiers` | 10 | 一个品级 | `id`、`tier`、`displayable`、`fireworks` |
| `items` | 30 | 一道菜 | `id`、`chain`、`tier`、`zh`、`en`、`slot`、`next` |
| `generators` | 3 | 一个备料器 | `id`、`zh`、`en`、`item`、`cost`、`slot`、`sound` |
| `stalls` | 3 | 一个摊位 | `id`、`zh`、`en`、`chain`、`minLevel`、`facades`、`renovationPrices` |
| `stallGrades` | 3 | 一档铺面 | `id`、`zh`、`en`、`grade`、`minLevel`、`multiplier` |
| `stallRates` | 8 | 一档每分钟底价 | `id`、`tier`、`perMinute` |
| `levels` | 8 | 一个街级 | `id`、`level`、`xp`、`lamps`、`guestCap`、`music`、`intensity` |
| `orders` | 18 | 一种订单 | `id`、`zh`、`en`、`stall`、`minLevel`、`needs`（`item`、`qty`）、`gold`、`xp` |
| `residents` | 7 | 一位人物 | `id`、`zh`、`en`、`slot`、`minLevel`、`preferredStall`、`customer`、`entry`、`voice`（`id`、`event`、`zh`、`en`、`pitch`、`rate`） |
| `streetLayouts` | 1 | 街景（450×124） | `id`、`width`、`height`、`stalls`、`route`、`lamps`、`queue`、`fireworks`、`reflection`、`zh`、`en` |
| `tutorial` | 4 | 一步引导 | `id`、`action`、`item`、`zh`、`en` |
| `goals` | 2 | 开张小票与满街灯宴 | `id`、`zh`、`en`；灯宴另有 `goalLevel`、`stallIds`、`minGrade`、`signatureTier`、`decorIds`、`copy`、`voiceSlot`、`music`、`intensity` |
| `strings` | 104 | 一条界面文字 | `id`、`zh`、`en` |
| `credits` | 4 | 一行制作名单 | `id`、`role`、`name` |
| `decorations` | 3 | 一件街饰 | `id`、`zh`、`en`、`minLevel`、`slot`、`pictureWidth`、`pictureHeight`、`x`、`y`、`streetWidth`、`streetHeight`、`swaySpeed`、`swayAngle` |
| `dailyTasks` | 9 | 一项每日差事 | `id`、`group`、`zh`、`en`、`zhDetail`、`enDetail`、`event`、`target`、`gold`、`energy`、`slot` |
| `checkInRewards` | 7 | 一页签到 | `id`、`page`、`gold`、`energy`、`zh`、`en` |
| `sounds` | 22 | 一个合成音效 | `id`、`recipe` |
| `music` | 3 | 一段场景配乐 | `id`、`mood`、`seed`、`tempo`、`bars`、`volume` |

各行如何相连：菜的 `next` 指向下一级（留空为 `null` 时，按同链、下一品级自动补上）。食谱指向自己的备料器（其 `item` 是一级菜）和摊位。摊位每档一张立面，每升一档一个价格（`renovationPrices[0]` 买第二档）。一道菜的售价是其品级的 `stallRates.perMinute` 乘以铺面档次的 `multiplier`。食谱、摊位、人物和街饰的 `minLevel` 列合成每个街级的开放清单。订单所需的菜，其食谱必须在订单的 `minLevel` 时已开放。`levels.music` 和灯宴的 `music` 指向 `music` 行，`generators.sound` 指向 `sounds` 行。`streetLayouts` 中的位置是街景坐标，街景横幅从屏幕往下 50 单位处开始。`loadData` 读取除 `strings` 和 `credits` 之外的所有表，这两张由 Wing 读取，分别用于 `wing.text` 和制作名单面板。制作名单写明出自 AI，并请创作者换上自己的署名。

**预录配乐。** `music` 行的 `id` 指定场景配乐，`volume` 控制播放音量。修改 `mood`、`seed`、`tempo`、`bars` 或 `levels` 和 `goals` 中的 `intensity` 不会改变预录的循环音乐。要更换曲目，请替换对应的 `bay-*` 音频文件。

内容有误时，`loadData` 会拒绝载入，并在消息里指明出错的行：引用缺失、立面或翻新价的数量与档次不符、可陈列的品级没有底价、街级顺序不对、摊位锚点不在步道范围内，或已开放的摊位发不出任何常规订单。

| `tuning.json` 键 | 名称 | 值 | 范围 |
| --- | --- | ---: | --- |
| `mergePop` | 合成回弹幅度 | 1.12 | 1–1.3 |
| `mergeTime` | 合成回弹时长 | 0.18 | 0.1–0.45 |
| `coinFlight` | 铜钱飞行时长 | 0.45 | 0.2–0.8 |
| `fireworkInterval` | 烟花接力间隔 | 0.36 | 0.24–0.6 |

这几项只管手感，`feel` 经 `wing.tune` 实时读取；所有规则数值都在 `tables.json` 里。

**数据从哪里来。** `loadMarket` 经 `wing.table` 读取每张表；缺少某张表时，读取随包的 `tables.json`，`loadFeel` 对 `tuning.json` 也是如此。测试通过 `tests/market-fixture.ts` 直接读取 `tables.json`，因此游戏和测试用的是同一份文件。

**双语。** `wing.text(id, params)` 按当前语言返回 `strings` 中该行的 `zh` 或 `en`，并填入 `{n}` 之类的占位符；两列的占位符一一对应。内容的名称和描述放在各自的内容行上（`zh`/`en`、`zhDetail`/`enDetail`、灯宴的 `copy`），按 `wing.language` 选用。`release.json` 中的商店文案同样有中英两份。

## 改造指南

**移动开摊铜牌。** 在布局编辑器里挪动「开摊」，再拉高预览，按 Tab 直到焦点落到铜牌上。焦点环和字样都应跟着铜牌走，点新位置就能开摊。在 `src/scenes/welcome.ts` 里，把这三样都挂在 `start` 上。

### 新增一条食谱或一个品级

1. 食谱：加一行 `chains`（`minLevel`、`generator`、`stall`），一行 `generators`（`item` 是新的一级菜，另有 `cost`、`slot`、`sound`），十行 `items`，一行 `stalls`（三张 `facades`、两个 `renovationPrices`），并在 `streetLayouts.stalls` 中加一个锚点（`x` 须在步道两端之间）。还要给这个摊位至少一种在其开放街级就能发出的常规 `orders`。
2. 品级：加一行 `tiers`（`displayable`、`fireworks`）；若可陈列，再加一行 `stallRates`；每条食谱各加一行 `items`，上一级的 `next` 可以保持 `null`。若希望灯宴要求新品级，提高 `goals.feast.signatureTier`。
3. 在 `wing.game.json` 中把每张新图声明为 `sprite2d` 图槽（菜品、备料器、三张立面）；备料器若用新音效，也要声明。
4. 跑测试，再运行 `node tools/prepare-art.mjs --check`：`tests/progression.test.ts` 会在每条食谱上用 512 份一级原料合出十级菜；`tests/artwork.test.ts` 核对图槽。

### 新增一种订单

1. 加一行 `orders`：`stall`、`minLevel`、`needs`（`item`、`qty`）、`gold`、`xp`。每种所需菜的食谱都必须在 `minLevel` 时已开放。
2. `issueTicket` 从该摊符合条件的订单中等权抽取，能避开就不重复上一张；开张订单（`economy.firstOrder`）只发一次。
3. 跑 `tests/ticket-book.test.ts`（每种订单都会出现）和平衡测试。

### 新增摊位或翻新档次

1. 摊位：参照新增食谱的步骤，一行 `stalls` 加一个 `streetLayouts.stalls` 锚点（`x`、`y`、`width`、`height`）；排队位置按 `streetLayouts.queue` 相对锚点偏移。灯宴只统计 `goals.feast.stallIds` 中列出的摊位。
2. 翻新价：修改 `stalls.renovationPrices`。
3. 新档次：加一行 `stallGrades`（`grade`、`minLevel`、`multiplier`），并给每个摊位各多一张立面、多一个价格；数量不符时 `loadData` 会拒绝。
4. 跑 `tests/renovation.test.ts`：它核对每个价格、九张立面，并要求第一次之后的每次翻新都贵于一张 5,760 币的八小时账单。

### 新增一件街饰

1. 加一行 `decorations`：`minLevel`、`slot`、图片尺寸、街上的锚点 `x`、`y`、在街上的尺寸，以及 `swaySpeed`、`swayAngle`。
2. 把图片声明为 `sprite2d` 图槽。街饰手册会列出它，开放后免费挂上。
3. 若灯宴需要它，把 id 加进 `goals.feast.decorIds`。跑 `tests/decor.test.ts` 和 `tests/feast.test.ts`。

### 新增每日差事或签到奖励

1. 差事：加一行 `dailyTasks`，填 `group`、`event`（`generate`、`merge`、`deliver` 或 `sales`）、`target`、`gold`、`energy`、图槽 `slot` 和名称。各组按顺序每天轮换一组（日序对组数取余），新增一个组号就会拉长轮换周期。
2. 签到：加一行 `checkInRewards`，`page` 取下一个页号（页号须从 1 起连续），另填 `gold`、`energy` 和名称；历页每张显示七页。
3. 奖励的体力可以超过上限。跑 `tests/daily-tasks.test.ts`、`tests/check-in.test.ts` 和 `tests/template-content.test.ts`（后者会加一行差事并确认它生效）。

### 新增或替换图片、声音

1. 图片是 `wing.game.json` 中的 `sprite2d` 图槽，文件放在 `assets/`，由数据表指名使用（`items.slot`、`generators.slot`、`residents.slot`、`decorations.slot`、`dailyTasks.slot`、`stalls.facades`）。Wing 依据这些声明生成 `slots.json`，资源面板和预览都读取它。可以在资源面板里换文件，也可以用同名文件覆盖。
2. `scenes/widgets.ts` 的 `art` 从 `artRegistry` 挂载图槽；编辑器里新加的图槽则从 `wing.slots` 挂载，所以新菜一有数据行和图槽就能显示。`checkArtReferences`（由 `tests/artwork.test.ts` 运行）会指出哪一行引用了未声明的图槽。
3. 用 `node tools/prepare-art.mjs --check` 核对美术（需能直接运行 TypeScript 的 Node，如 Node 26；脚本会自己找到模板目录）。它确认数据表用到的每张图都已声明、每个已声明的文件都在模板目录内，且每张 PNG 只含 Wing 贴图加载器接受的数据块（`IHDR`、`IDAT`、`IEND`、`sRGB`、`gAMA`、`cHRM`），最后报出核对过的精灵声明数。不加 `--check` 时，它还会依据 `wing.game.json` 重写 `src/art-registry.ts`，为新图槽生成字面挂载项。游戏本身不靠这一步也能显示新图（见第 2 步）；字面索引供会静态扫描源码的模板目录使用。
4. 音效是 `sounds` 表中的配方，22 个音效各有槽位。给 `audio_sfx` 槽位放入文件，会替换该槽位 `sounds` 列出的音效：例如 `sfx-prep` 同时覆盖 `prep`、`prep-candy` 和 `prep-tea`，`sfx-ripples` 覆盖灯宴乐曲收尾时的水声。
5. 1–2 级播放 `bay-opening`（84 BPM），3 级起用 `bay-market`（108 BPM），终章用 `bay-feast`（120 BPM）。`theme-bgm` 可整体替换，若无法解码则切回场景曲。收据页将同一播放器音量降至原来的 52%，保留进度。
6. 语音：每位人物的 `voice` 指向一个 `audio_voice` 槽位，里面是随包的普通话 WAV。`sayLine` 优先播放替换后的录音，其次用当前语言的本地朗读嗓音，最后播放随包文件。街坊第一次到来或点单时，台词还会以字幕显示（`greet`）。

### 调整数值并验证

1. 规则数值在 `tables.json`，手感值在 `tuning.json`。Wing 读取这两份文件，测试以同样方式读取 `tables.json`。
2. 跑测试：Wing 在每个里程碑之后用 Node 的测试运行器执行；本地可在 Wing 目录下，用能直接运行 TypeScript 的 Node（此处为 Node 26）执行 `node --test games/lantern-bay-market/tests/*.test.ts`。
3. 查看各条 `balance {...}` 输出。和 `design.md` 的验收部分一样，有些测试保留了当前的算例：`tests/balance.test.ts` 中首张小票后剩 49 币、39 体力，`tests/renovation.test.ts` 中八小时账单为 5,760 币。有意改动时，两处都要更新。`tests/progression.test.ts` 还要求每个街级的 `lamps` 等于其级数，而 `streetLayouts.lamps` 只有八个位置，所以灯数始终跟街级绑定。

## 质量标准

**规则测试。** `tests/` 下有 24 个测试文件共 85 个测试，两个测试夹具（`market-fixture.ts`、`calendar-zone-fixture.ts`），以及三个测试运行器不会收集的浏览器辅助脚本（`capture-first-fireworks.mjs`、`new-dish-preview.mjs`、`phone-counter.mjs`），由 `tools/check-opening.mjs` 加载。当前版本在 Node 26 下 85 个全部通过。

| 方面 | 文件 |
| --- | --- |
| 案板、备料与体力 | `board.test.ts`、`drops.test.ts`、`preparation.test.ts` |
| 摊位、流水与翻新 | `stalls.test.ts`、`sales.test.ts`、`renovation.test.ts` |
| 订单与票号 | `orders.test.ts`、`ticket-book.test.ts` |
| 开张与街级 | `opening.test.ts`、`progression.test.ts` |
| 街景与街饰 | `street-traffic.test.ts`、`decor.test.ts`、`fireworks.test.ts` |
| 离店账单与视频 | `offline.test.ts`、`rewarded-bill.test.ts` |
| 历页 | `daily-tasks.test.ts`（含不同时区）、`check-in.test.ts` |
| 灯宴 | `feast.test.ts` |
| 存档 | `restore.test.ts`，以及其他文件中的迁移用例 |
| 内容与美术 | `template-content.test.ts`（表行数与 `plan.json` 一致、商店文案、编辑后的行优先）、`artwork.test.ts`、`opening-art.test.ts` |
| 整局 | `balance.test.ts`、`autoplay-campaign.test.ts` |

**平衡测试。** `tests/balance.test.ts` 用自动试玩的 `marketDecision` 以三种方式各跑十二个种子；`tests/autoplay-campaign.test.ts` 把自动试玩完整跑十二遍。

| 目标（`design.md` 验收） | 断言 | 当前版本打印 |
| --- | --- | --- |
| 第一手与第一件招牌 | 3 秒内第一手，10 秒内摆上第一件招牌 | |
| 第一张小票 | 10–120 秒内完成，钱包 49、体力 39 | 12 局均为 13.2 秒，每分钟 6 币 |
| 完成 | 每天 07:00、15:00、23:00 到店，每次至多 20 分钟，原额与双份账单两种领法都在第 3–7 天办成灯宴 | 24 局均在第 4 天 |
| 主动经营时间 | 中位数 20–55 分钟 | 两种领法均为 27.55 分钟 |
| 灯宴产率 | 每分钟至少 184 币 | 276 |
| 翻新 | 共六次，第一次 48 币；至少三次报价需要继续经营才付得起，至少三次后续付款各花掉当时钱包的四成以上 | |
| 灯宴之后 | 还能继续交单 | |
| 自动试玩 | 十二遍都办成灯宴并盖满七页签到，其中漏签一天 | 12 遍全部完成 |

**浏览器检查。** `tools/check-opening.mjs` 通过 Playwright 把模板交给无界面的 Chromium 运行，关闭缓存，并把网络限制在 2 Mbit/s、30 毫秒延迟。它等开局图片载入后核对体积预算：阻塞开局的图片合计不超过 320,000 字节，标题画面的全部图片和实际传输量各不超过 400,000 字节。随后它用真实触摸事件把两枚开局青叶团拖到一起，核对存档里的案板，并在出现任何页面错误或 Wing 警告时判为失败。三个参数会加载 `tests/` 中的辅助脚本：`--phone` 用中英两种语言做一遍手机检查（`tests/phone-counter.mjs`），`--new-dish` 在 Wing 的预览中检查新加的菜（`tests/new-dish-preview.mjs`），`--showcase` 截取自动试玩中的第一次烟花（`tests/capture-first-fireworks.mjs`）。运行时需要 `WING_STUDIO_ROOT`（Wing 安装目录）、`WING_RUNTIME_ROOT`（含 `runtime/` 和 `vendor/` 的 Wing 导出目录）和 Playwright。

**基础配置。**

| 项目 | 游戏中的实现 |
| --- | --- |
| 双语 | `strings`（104 行）、内容行上的 `zh`/`en`、`release.json`；语言在 Wing 设置中切换 |
| 标题 | 可操作的开张案板，「开摊」/「继续营业」，「设置」与「制作人员」 |
| 暂停 | `wingPlay` 的 `pauseButton`，Esc 和 Start，经 `wing.pause.items` 加入「保存营业进度」和「收摊离店」 |
| 存档 | `wing.progress.configure` 第 6 版，可从第 0–5 版迁移；每次操作成功后保存，每 10 秒自动保存，菜品改名的迁移 |
| 离店收账 | 最多记 8 小时，每张账单一个票号，领原额一次或看激励视频领双份 |
| 界面 | `marketTheme` 经 `wing.ui.theme` 生效，每个画面一个主操作，不可用的按钮说明原因 |
| 手机 | 拖动或依次点选，点击区域 51 单位，案板格 58×51，可朗读的格名 |
| 新手引导 | 四步引导配短签，高亮格子、操作带或备料器，开张小票 |
| 音乐与音效 | 3 段 OGG 场景曲，可用 `theme-bgm` 替换。22 个重制音效和 8 句原普通话配音。 |
| 减少动态 | 用暖光代替烟花，不震屏，灯直接亮起，动作幅度减小 |
| 制作名单 | `credits` 表写明出自 AI，并留出创作者署名的位置 |
| 商店页 | `release.json`：版本 1.0.0，名称、简介、详细描述，每种语言六个关键词 |
| 埋点 | 见下表 |

| 埋点 | 时机 | 位置 |
| --- | --- | --- |
| `level_start`、`level_resume` | 进入经营台 | `trackEntry` |
| `level_win`、`level_start` | 每升一级；灯宴开启时再记一次 `level_win` | `trackAction` |
| `tutorial_step`、`tutorial_complete` | 引导各步 | `trackAction` |
| `upgrade` | 翻新 | `trackAction` |
| `action_failed` | 任何被拒绝的操作及其原因 | `trackAction` |
| `order_complete` | 开张小票 | `main.ts` |
| `offline_claim`、`daily_task_claim`、`calendar_stamp`、`decoration_installed`、`feast_complete` | 对应时刻 | `main.ts` |

## 用到的新能力

这些做法来自引擎 7.3 到 7.5 的新接口。每条写明在哪里、为什么这样用、怎么调。

- **铺满手机屏幕**（`main.ts` 的 `fit: 'expand'`、`wholeWindow`，`scenes/room.ts` 的 `arrange`）：设计仍是 450×800，长屏多出来的高度给夜空和街景，柜台整体下移到拇指够得着的地方。资源条避开刘海，宽窗口两侧露出夜里的港湾。`room.ts` 的 `reach` 限定页面一端最多伸长多少。普通显示器上由 `room.ts` 的 `sharpness` 算出 `pixelRatio`，按屏幕的像素出图，大窗口里的字和菜不发虚；手机和高清屏本来就是每单位两个像素。这里不用 `'screen'`：4K 屏和带鱼屏上它给出的倍数不整齐，带投影的字会画不出来，虚化也会超出一帧的上限。
- **日历是一本翻开的册子**（`scenes/calendar.ts`、`scenes/skin.ts`）：用 `createSkinUi` 的弹窗、页签、翻页、滚动列表和进度条搭成，差事或签到天数加多了，列表自己会滚动，只建看得见的行。册子多高由 `album.height` 决定，打开和收起的动作在 `opening`。引擎的皮肤界面不管键盘焦点，方向键、回车和手柄由 `update` 接住。
- **封面自己长高**（`scenes/skin.ts` 的 `slices`）：`calendar-paper` 按九宫格拉伸，绳结、流苏和护角不变形。换封面后，把四个数改成新图四边不能拉伸的像素数。
- **身后的柜台虚化**（`scenes/page.ts` 的 `counterBehind`）：册子打开时，街景和案板用 `renderEffect` 的 `blurRadius` 慢慢失焦，合上时再对准。半径取 0 到 8 的整数，这里用 6。
- **合成时从背后亮一下**（`scenes/board.ts` 的 `shine`）：只给刚合成的那道菜加 `glow`，一次只亮一道，0.85 秒内收光。`blur` 管光晕多宽，`strength` 过大会变成硬边色块。
- **压在画上的字**（`scenes/street.ts`、`scenes/welcome.ts`、`scenes/counter.ts`、`feedback.ts`）：街名、标题、数值和飘字都用一份字加 `stroke`，标题再加 `shadow`。原生安装包只画描边，所以字色和描边的明暗差要先够用。
- **数字先进眼**（`scenes/counter.ts`、`scenes/calendar.ts`）：订单缺料的份数是红色，备齐后变绿并打勾；日历一行里的进度用混排，单独加大和换色。
- **光是渐变，不再叠圆圈**（`scenes/fireworks.ts`、`scenes/steamer.ts`、`scenes/street.ts`）：灯光和烟花用 `beginRadialGradientFill`，再设 `blendMode = 'add'`。颜色停靠点决定光从中心到边缘怎样变淡。
- **边缘平滑**（`scenes/pen.ts`）：`finePen` 给手绘图形设 `smoothing`，圆角和细线不再有锯齿。宽度取屏幕像素的 0.7 倍，最窄半个设计单位，改大会发虚。铺满屏幕、自己渐隐或由上百笔细线组成的图形，用 `widgets.ts` 的 `broad` 关掉它：平滑边要多画几倍的三角形，而安装包一帧能画的图形有上限。一直在动的小东西（渡船、蒸汽、花瓣）和页面背后虚化的柜台用 `plainPen`，也不带平滑边。
- **反复出现的小件共用一张小图**（`scenes/stamps.ts`）：每道菜的等级徽章和影子、案板的格子、青瓷碟、订单里的对勾各只画一次。启动时 `cutStamps` 按画布的清晰度把它们画进一张图（`game.browser.textureFromPixels`），再用 `Mesh2D` 贴到各处，每件只有四个角。页面里只要有一处在动，引擎就把整页的顶点重传一遍，顶点越少，每一帧越省。要改颜色或大小，改 `designs` 里那一件的 `coats`；要加一件，先在 `Stamp` 里加名字，再在 `designs` 里写它的样子。
- **案板上的夜港只画一次**（`scenes/bay-glaze.ts`）：标题还在的时候，`flattenBay` 把夜港的图形交给 `game.browser.textureFromStaticGraphics`，做成一张图。案板再贴这张图，约九千个顶点变成四个，图里的细线也都有平滑边。图还没做好时，以及在安装包里（还不能做这种图），夜港照旧直接画。两种都出自 `drawBay`，要改这幅画，改这一处就行。

打开「减少晃动和闪光」后，册子只淡入，背后虚化减半，合成光、印章落下和火星都不出现。

### 自己写的着色器

四个着色器都在 `src/shaders/`，一个文件一个，在 Wing 的着色器窗口里能直接拖滑杆试。`src/scenes/market-shaders.ts` 在标题页就把它们备好，画面从 `src/scenes/shader-shelf.ts` 取；哪台设备不支持，游戏就照原来的样子画，照样能玩。

- **湾里的水在动**（`bayRipple.ts`，材质，用在 `street.ts` 的河面和 `bay-glaze.ts` 的案板底图上）：同一个着色器，两张图各写各的数；`shore` 是水面从图的哪一高度开始，`sway` 是摆动的距离，`shimmer` 是灯影的亮度。案板上的水要写得很淡，免得抢了菜。
- **该点的地方有灯光扫过**（`lanternShine.ts`，材质）：开摊、备米团、交单、账页的主按钮和最高几级的菜共用这一个着色器，每个对象用自己的 `area`、`strength` 和 `delay`，所以不会一起亮。`period` 是隔几秒扫一次，`width` 是光带宽度。
- **新菜从热气里出来**（`steamRise.ts`，材质，`board.ts` 的 `steam`）：每盘菜有自己的 `progress` 和 `seed`，几盘一起出锅，热气也不一样；时长写在 `steam` 里，现在是 0.7 秒。
- **没开张的摊位是一张青花底稿**（`underglaze.ts`，滤镜，`ledger.ts` 和 `street.ts`）：它看的是整组画面，摊车和影子一起变成青花；新摊开张时，`fired` 从 0 走到 1，颜色从车脚往上出来。`ink` 是墨色，`paper` 是瓷底色。同屏最多一个。

开启「减少动态」后，水不动、灯光不扫、菜直接出现，新摊也直接上色；账页上的青花底稿本来就不动，照样保留。

## 用到的引擎功能

| 接口 | 用途 | 位置 |
| --- | --- | --- |
| `wingPlay`（`@egret/wing/runtime`） | 舞台、铺满窗口、底色、暂停按钮、`setup`、`update`、`arrange` | `main.ts`、`scenes/room.ts` |
| `createSkinUi` | 日历的弹窗、页签、列表、进度条 | `scenes/skin.ts`、`scenes/calendar.ts` |
| `renderEffect` | 背后虚化、合成发光 | `scenes/page.ts`、`scenes/board.ts` |
| `wing.scenes` | 十二个场景，标题的 `front` | `main.ts` |
| `wing.table`、`wing.tune` | 数据表与手感值 | `content.ts` |
| `wing.text`、`wing.language` | 双语 | 各场景、`main.ts` |
| `wing.progress` | 带版本和迁移的存档 | `main.ts`、`scenes/counter.ts` |
| `wing.ui.theme`、`wing.ui.button`、`wing.ui.toast` | 设计令牌、分角色的按钮、原因提示 | `main.ts`、`scenes/ledger.ts`、`scenes/bill.ts`、`scenes/calendar.ts`、`scenes/feast.ts` |
| `wing.pause`、`wing.settings`、`wing.credits` | 暂停菜单、设置、制作名单 | `main.ts`、`scenes/counter.ts`、`scenes/voices.ts` |
| `wing.slot2d`、`wing.slots`、`wing.asset`、`wing.act` | 可替换的图片及其动作 | `art-registry.ts`、`scenes/widgets.ts`、`scene-art.ts`、`scenes/street.ts`、`scenes/feast.ts` |
| `wing.say` | 随包和替换后的台词录音 | `scenes/voices.ts` |
| `wing.commercial.track`、`wing.commercial.rewardedAd` | 埋点、双份账单 | `market-events.ts`、`main.ts` |
| `wing.juice.popup`、`wing.emitEvent`、`wing.tag`、`wing.state`、`wing.autoplay` | 飘字、事件、命名部件、逐帧数值、自动试玩 | `feedback.ts`、`main.ts`、各场景 |
| `game.gestures`、`game.onTap`、`game.button`、`game.keys`、`game.hints` | 拖动与长按、点击、可朗读的按钮、按键、按键提示 | `scenes/board.ts`、`scenes/widgets.ts`、`scenes/counter.ts` |
| `game.confirm`、`game.toast` | 换菜与清菜确认、提示 | `scenes/display-dish.ts`、`scenes/ledger.ts`、`main.ts`、`feedback.ts` |
| `game.tween`、`after`、`burst`、`shake`、`hitStop`、`flash` | 动效与反馈 | 各场景、`feedback.ts`、`main.ts` |
| `game.sfx`、`bindScore` | 操作反馈、音乐切换与暂停 | `feedback.ts`、`score.ts`、`main.ts` |
| `game.browser.loadTexture` | 画面显示前先解码图片 | `scene-art.ts` |
| `game.browser.textureFromPixels`、`Mesh2D`、`createTexturedGeometry2D`、`createSharedMaterial2D` | 反复出现的小件 | `scenes/stamps.ts`、`main.ts` |
| `game.browser.textureFromStaticGraphics`、`Bitmap` | 案板上的夜港 | `scenes/bay-glaze.ts`、`main.ts` |
| `createShader2D`、`createShaderMaterial2D`、`createShaderFilter2D`、`prepareShaders2D` | 水面、灯光、热气和青花 | `src/shaders/`、`scenes/market-shaders.ts`、`scenes/shader-shelf.ts` |
| `game.reducedMotion`、`game.timeScale` | 减少动态、试玩速度 | 各场景、`main.ts` |
| `game.sprite`、`rect`、`circle`、`text`、Graphics、`clipRect` | 绘制 | 各场景 |

## 制作过程

**初版记录（7.0.6）**

《灯湾夜市》由 AI 智能体 OpenAI Codex CLI（见 `wing.project.json` 的 `synthesizedBy`）在 Egret Wing 的工作室中完成，依据的是同一文件 `brief` 字段里保存的书面需求，基于 Egret Engine 7.0.6。智能体先写出设计文档 `design.md` 和由七个里程碑组成的计划 `plan.json`（在 `wing.project.json` 中均已标记完成），再逐个里程碑开发，用规则测试和平衡测试把关，并在浏览器中试玩（截图保存在 `.wing/shots/`）。图片也出自同一个智能体，从风格稿 `assets/style.jpg` 起步；音效和配乐的配方由它编写，八句普通话配音也由它合成。代码、美术和文字与 Egret Wing 的其余部分一样，采用 Apache-2.0 许可。
