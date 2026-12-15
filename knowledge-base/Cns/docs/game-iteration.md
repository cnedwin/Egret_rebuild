# 游戏迭代实战指南

[English](../../en/docs/game-iteration.md) | 简体中文

塔的模型改高了，玩家点塔顶还能选中吗？伤害有没有变？最繁忙的一波要多花多少时间绘制？这三个问题需要三种不同的对照。

本指南取材于截至 2026-12-15 [#363](https://github.com/cnedwin/PortedGamesEgret/pull/363) 的 [26 款展示游戏](https://github.com/cnedwin/PortedGamesEgret/)，2D 和 3D 各 13 款。该版展示库使用白鹭 7.2.6，文中早期数据各自对应链接报告中的版本。数字用来说明测量方法，不能当作其他设备的性能目标。可先从[相近游戏的复测场景](#26-款游戏的复测场景)入手，也可在引擎源码目录运行 `node tools/egret-guide.mjs "游戏版本对照"`。

## 先定下哪些结果不能变

用一句话说明玩家接下来要做什么。改画面时，固定种子、输入、规则和镜头。调数值时，写清预期变化，同时覆盖临界条件两侧。升级引擎时，先用新引擎重建原游戏，再和修改后的游戏对比，分离游戏侧的影响。

[《汴京·漕运风云》#361](https://github.com/cnedwin/PortedGamesEgret/pull/361) 要让玩家看清四种塔各自的三级变化。[验收记录](https://github.com/cnedwin/PortedGamesEgret/blob/main/CanalWatch/QUALITY.md)分别回答了开头三个问题。

- **点选。** 平移、缩放或旋转后，根据可见塔身和铭牌重算热区。Edge 159 使用 Metal，在 430 × 775 和 775 × 430 模拟触屏，`plot-5` 的 45 个采样点全部命中，其中 42 个在旧热区外。还要试点空地和真正的拖动。
- **规则。** 对比 3 卷 × 2 档难度 × 4 种策略 × 4 个种子下的事件顺序和结算。只排除 `hit` 事件新增的 `level` 和 `from` 两个字段，127,510 条事件和 96 局结果均一致。只看输赢可能漏掉时机和收入的变化。
- **开销。** 如实记录新增成本。M4 Pro 上用 Edge 和 Metal 单测 WebGL2 河景层，第 4 波每帧 GPU 耗时从 1.421 升至 1.605 毫秒，绘制从 67 次增至 76 次。共 5 轮，每轮 64 帧，十座塔，无锣哨，缓冲区 793 × 1430，4× MSAA。手机整局另测。

有意改规则时，在两版跑相同策略，记录第一个分歧事件、消耗、距下次决策的时间和败因。既要有低成本获胜路线，也要保留会输的对照。[《武林天下》#23](https://github.com/cnedwin/PortedGamesEgret/pull/23) 只保护第一次满足条件的守城，即使取胜也消耗机会。调奖励前先试第二次围城和其他难度。

## 定位一帧中最贵的环节

1. 标记标题可操作、首次移动、特效首次出现、拥挤路段和重开。分别跑冷启动、热缓存和刷新。记录实际后端、画质切换、视口和缓冲区尺寸。结合[帧循环](frame-loop.md)与 `frame-budget` 卡片，分开看规则、界面、提交、可用的 GPU 计时和画面间隔。
2. 用总帧数除以总时长算吞吐量，合并原始帧间隔再算 p95。列出样本数、最长帧和超预算帧数。交错安排新旧版测试，把截图放在单独一轮。[《哪吒闹海》](https://github.com/cnedwin/PortedGamesEgret/blob/main/NezhaSea/QUALITY.md)在同一时刻分别做空操作和截图。一次首领战的追踪指向截图干扰，早前两次尖峰的归因仍属推断。
3. 结合画面检查时间序列。[《断流行动》HUD 对照](https://github.com/cnedwin/PortedGamesEgret/blob/main/FPS/QUALITY.md)使用引擎 `1c41ce58`，iPhone 15 Pro Max，Safari，局域网，932 × 320，高画质，种子 7。每版在同一标签跑三局，每局按脚本走 22 秒。合并 p95 从 113 降到 87 毫秒，吞吐量从 11.58 升至 14.82 FPS。新版 **979 帧中没有一帧** 在 33.33 毫秒内完成。新版先测，早测和追踪轮也有波动，报告中须保留未达 30 FPS 的结论。

### 实例少了，绘制次数可能更多

静态植被按空间分区，包围范围要留出最大形变余量，各区共享几何体和材质。检查近景、最宽镜头、跨地块和镜头外投影。将变换矩阵和颜色排序比较，防止漏掉植株。

[《风雪山神庙》7.2.5](https://github.com/cnedwin/PortedGamesEgret/blob/main/SnowTemple/QUALITY.md) 为风和人物拨草预留 1.05 米。高画质、36° 视野、932 × 430 宽高比，前视镜头从 15,100 丛降至 4,878 丛，绘制从一次增至四次。标题远景仍显示全部 15,100 丛，绘制从一次增至十二次。这些是渲染列表计数。决定分区大小前要实测最常用的镜头。[《九州烽烟》#323](https://github.com/cnedwin/PortedGamesEgret/pull/323) 还覆盖了距离和投影边界。

## 给启动和再次进入分配预算

- 从导航开始，依次标记标题可操作、首次行动和场景完整。尽早加载选中的画质档，其他房间先用占位物。限制每帧启动的工作量，调度器无法中断已经开始的同步解码。着色器变体准备与资源上传分开测，预热期间不推进模拟。
- [《茶马古道》#360](https://github.com/cnedwin/PortedGamesEgret/pull/360) 将初次请求从 406 个降至 40 个。[检测到可出发的时间](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/QUALITY.md)从旧版一次 12.171 秒变为新版两次 5.219–5.513 秒。同一台 iPhone 15 Pro Max，Safari，局域网，横屏，自动画质，计入转屏和自动化开销。茶园、浅滩和雪山都从指定里程起测。发热或内存增长要靠连续行驶另验。
- 分别记录[纹理驻留](world3d-residency.md)、待上传量、几何体、CPU 数组和进程内存。针对文档不会保留的 `pagehide`，[《断流行动》#349](https://github.com/cnedwin/PortedGamesEgret/pull/349) 和 [#352](https://github.com/cnedwin/PortedGamesEgret/pull/352) 处理了未完成任务和旧场景数据。先取消工作、关闭场景，再按底层存储去重，只回收游戏自有数据。保留用于后退导航的页面。[一次诊断](https://github.com/cnedwin/PortedGamesEgret/blob/main/FPS/QUALITY.md)释放 355 块缓冲区，共 257,876,588 字节，不能据此推算进程内存降幅。还要测试加载中断、连刷两次和可选资源缺失。

## 从手指追到规则变化

依次记录浏览器命中元素、有符号 `pointerId`、[引擎触点](multi-pointer-input.md)、映射后的位置、控件归属和规则变化。页面收到按下而引擎没有触点时，先查打包进去的适配器。捕获、取消和松开全程保留原 ID。浏览器把 `-1` 留给没有指针设备的事件。

- [《茶马古道》笔记 33](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/ENGINE-NOTES.md) 记录了 `82561d63` 丢弃可信负数 ID 的情况。[引擎修复](https://github.com/cnedwin/Egret_rebuild/commit/af03b682886e407a87964d663ba1aec5f21f50b3)后，同一 Safari 会话能出发、跳过开场和加速。[#325](https://github.com/cnedwin/PortedGamesEgret/pull/325) 和 [#326](https://github.com/cnedwin/PortedGamesEgret/pull/326) 把修复带进游戏。转屏后等画布边界稳定，按住油门，核对里程变化，松手后油门归零。
- 收到触点但弹窗打不开时，检查[安全区](screen-fit.md)。[《星旗战记》#337](https://github.com/cnedwin/PortedGamesEgret/pull/337) 在挂载前重排超高的横屏内容，控件仍保持 48 个单位高。带浏览器工具栏测试 932 × 320，出阵、取消、重新打开。实际热区另按 CSS 像素测量。
- 续播跳拍时，把实时谱面和迟到的敲击分开处理。[《锣鼓经》#359](https://github.com/cnedwin/PortedGamesEgret/pull/359) 拒用恢复前的输出时间戳，回退到延迟估算，把结果限制在恢复位置和已提交位置之间。只有实时谱面必须单调前进。[iPhone 15 Pro Max 的 Safari](https://github.com/cnedwin/PortedGamesEgret/blob/main/OperaDrums/QUALITY.md) 曾从 1.928 秒跳到 3.234 秒，64 毫秒内回落至 1.936 秒。修复后两次续播共 214 个采样无倒退。扬声器延迟还要另测。

## 核对美术、宿主和上线版本

固定机位对照修改前后的轮廓、脚底接触、朝向、文字可读性和动作时机。保留来源许可、变换、骨架和导出设置。对照前摇、接触和收势，再试一次落空。减弱动态效果后也要看得出预警。最后在实战中叠加所有效果，检查画面能否读懂。

角色出现重影或地表变色时，逐层排查。

1. **资产。** 固定一个姿势，在纯色背景上单独看模型，核对变换、蒙皮权重和材质槽，再放回场景。
2. **生命周期。** 记录每个可见实例属于哪个场景。在解码中途离开并立即返回，故意让旧请求最后完成。[《山海·夺天》的测试](https://github.com/cnedwin/PortedGamesEgret/blob/main/Shanhai/test/creatures.test.mjs)检查迟到资源是否丢弃、退出的网格和贴图是否释放。只看到双重轮廓，不能判定重复挂载。
3. **渲染。** 确认只有一个实例后，分开比较主通道、阴影和后处理。原生端偏色时，对照同一顶点打包前和解码后的值。《山海》将 0–16 的地表 RGB 标记除以 16 传输，在 [GLSL](rsdk-native-glsl-hooks.md) 和 [Metal](rsdk-native-metal-hooks.md) 路径恢复倍率。[同一共享材质连续测试两次](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/project/shanhai-surfaces.test.mjs)，防止重复放大。这一编码仅适用于该适配器。
4. **开销。** 给新特效设定容量和寿命。[《茶马古道》](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/src/play/wake.mjs)让车队共用一张尾迹网格和一个循环池，池容量按车辆数 × 4 条轨迹 × 24 个槽位计算。[检查](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/test/wake.test.mjs)泡沫是否向外扩散、停车消退、倒车仍可见、复位后清空。另在同一浅滩统计提交量和耗时。

[《风雪山神庙》#330](https://github.com/cnedwin/PortedGamesEgret/pull/330) 拆出了浏览器页面、资源和音频适配器，并记录[原生源码清单](https://github.com/cnedwin/PortedGamesEgret/blob/main/SnowTemple/native/source-lock.json)。规则和数据可共用。采用[可移植原生入口](native-portable-project.md)时，核实目标端的材质、声音和存档桥接能力。按项目涉及的平台，在浏览器、离线网页壳和原生运行时对照同一批检查点，注明实际宿主。Safari 中的引擎原生 UI 仍属于浏览器测试。

发布前用新环境测试默认启动包，核对清单、引擎版本、延迟资源与 Worker 地址。[《江湖侠客梦》#363](https://github.com/cnedwin/PortedGamesEgret/pull/363) 的开场对照中，增强平面模式触发失败。预乘透明度输出需要兼容的辉光混合方式。分别试[两种显示模式](https://github.com/cnedwin/PortedGamesEgret/blob/main/JY/QUALITY.md)，进入场景 70 并翻页。部署后从公网地址重走流程，核对实际返回的文件字节。区分本机、局域网和公网上的结果。

记下版本、设备、路线、首处分歧、遗留失败和回退条件。先保存证据，再关闭测试页、终止临时应用，恢复方向并核对清理结果。保留无关应用和存档。多款游戏需要同一绕过办法时，按主题对照[引擎笔记](https://github.com/cnedwin/PortedGamesEgret/blob/main/docs/ENGINE-GAPS.md)，缩减成一个公共接口复现样例，更新固定副本后复验。写进文档的绕过办法仍可能需要保留。

## 26 款游戏的复测场景

在全新检出的[游戏仓库](https://github.com/cnedwin/PortedGamesEgret/)中先还原一次共享引擎文件。在仓库根目录运行表中链接的测试。例如，可同时检查事件时序和触点路由。

```sh
node tools/engine-files.mjs hydrate
node --test --test-concurrency=1 OperaDrums/test/audio-host.test.mjs TeaHorseRoad/test/input-compat.test.mjs
```

测试链接指向当前源码，PR 标明设计决策的出处。Node 测试只覆盖相应逻辑，出包后还要重走可见交互。要记录首次操作、重开和再次操作，可参阅[自动试玩指南](agent-guide.md)。

### 规则、平衡与存档

| 游戏与测试 | 变更 | 如何复测 |
| --- | --- | --- |
| [`CanalWatch/test/campaign.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/CanalWatch/test/campaign.test.mjs) | [#361](https://github.com/cnedwin/PortedGamesEgret/pull/361) | 落闸拦住两路船，提前开闸放过粮船，冷却照常计算。波间选择冻结时钟，只结算一次。 |
| [`Wulin/test/first-defense.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/Wulin/test/first-defense.test.mjs) | [#23](https://github.com/cnedwin/PortedGamesEgret/pull/23) | 在满足保护条件的首次守城中分别取胜和落败。两者都消耗唯一一次保护机会，败局仍扣除兵力和资源。 |
| [`LubanBridge/test/rules.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/LubanBridge/test/rules.test.mjs) | [#247](https://github.com/cnedwin/PortedGamesEgret/pull/247) | 25 关都要试预算内参考解和无支撑桥面。前者须全车通过，后者须失败。 |
| [`SnowTemple/test/balance.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/SnowTemple/test/balance.test.mjs) | [#78](https://github.com/cnedwin/PortedGamesEgret/pull/78) | 让谨慎型脚本挑战第 2、3、4、5、7 档。无尽守院至少撑到第 3 波，最终仍应落败。 |
| [`NightWardens/test/rules.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/NightWardens/test/rules.test.mjs) | [#147](https://github.com/cnedwin/PortedGamesEgret/pull/147) | 按同一种子重放到升级，给出三个不同选项，选择前场上停止移动。 |
| [`SandScroll/test/unpaint.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/SandScroll/test/unpaint.test.mjs) | [#195](https://github.com/cnedwin/PortedGamesEgret/pull/195) | 逐色核对每次发桶的沙量。三只同色桶合并腾出两个格，传送带满时点按不能再上桶。 |
| [`PeachCreek/test/rules.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/PeachCreek/test/rules.test.mjs) | [#148](https://github.com/cnedwin/PortedGamesEgret/pull/148) | 长期离线后回来，检查离线收益上限和粮仓加成。待领税款和入库银两分开核算。 |
| [`Shanhai/test/origin-level.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/Shanhai/test/origin-level.test.mjs) | [#344](https://github.com/cnedwin/PortedGamesEgret/pull/344) | 丢弃试炼及其镜像资料。即便当前局缺失或损坏，真正的 45 级主线存档仍可玩。 |
| [`LoveElective/test/memory-scenes.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/LoveElective/test/memory-scenes.test.mjs) | [#189](https://github.com/cnedwin/PortedGamesEgret/pull/189) | 回忆重播不改存档分支。按场景、步骤和对白变体共同识别已读记录。 |
| [`OneScroll/test/album.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/OneScroll/test/album.test.mjs) | [#338](https://github.com/cnedwin/PortedGamesEgret/pull/338) | 重载印谱和最高评价。损坏印谱或禁用存储时，检查空印谱回退。 |

### 触控、布局与时钟

| 游戏与测试 | 变更 | 如何复测 |
| --- | --- | --- |
| [`TeaHorseRoad/test/input-compat.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/TeaHorseRoad/test/input-compat.test.mjs) | [#325](https://github.com/cnedwin/PortedGamesEgret/pull/325) · [#303](https://github.com/cnedwin/PortedGamesEgret/pull/303) | 以同一有符号 ID 按下、松开。移除可选手柄接口后，触屏和键盘仍可用。 |
| [`Rally/test/input.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/Rally/test/input.test.mjs) | [#284](https://github.com/cnedwin/PortedGamesEgret/pull/284) | 一指转向，另一指按漂移并滑出按钮。只让一指丢失捕获，检查另一指仍有效。 |
| [`LanternShadows/test/joystick.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/LanternShadows/test/joystick.test.mjs) | [#260](https://github.com/cnedwin/PortedGamesEgret/pull/260) | 测试死区、满行程和第二指争用。松开、取消和强制重置都要释放摇杆。 |
| [`NezhaSea/test/hud-stick.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/NezhaSea/test/hud-stick.test.mjs) | [#272](https://github.com/cnedwin/PortedGamesEgret/pull/272) | 按住浮动摇杆时改变视口，即使半径未变也要解除旧触点，再把暂停区映射到场地坐标。 |
| [`StarBanner/test/input.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/StarBanner/test/input.test.mjs) | [#276](https://github.com/cnedwin/PortedGamesEgret/pull/276) · [#239](https://github.com/cnedwin/PortedGamesEgret/pull/239) | 透过叠加层按下，拖镜头后在棋盘外松开。真实输入面保持捕获，选格和拖动分开处理。 |
| [`TaiwanMahjong/test/display.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/TaiwanMahjong/test/display.test.mjs) | [#273](https://github.com/cnedwin/PortedGamesEgret/pull/273) | 窄竖屏只转牌桌。再检查竖屏平板，以及刘海屏上手牌和副露是否挤占彼此。 |
| [`MechanismCity/test/trajectory.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/MechanismCity/test/trajectory.test.mjs) | [#97](https://github.com/cnedwin/PortedGamesEgret/pull/97) | 把预判的首次接触和模拟结果对照。只接受最先按下的手指在松开位置确认。 |
| [`OperaDrums/test/audio-host.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/OperaDrums/test/audio-host.test.mjs) | [#359](https://github.com/cnedwin/PortedGamesEgret/pull/359) | 重放过期音频采样、迟到的敲击、缺失时间戳和下一曲。事件判定与谱面推进分开检查。 |

### 美术、动作与渲染

| 游戏与测试 | 变更 | 如何复测 |
| --- | --- | --- |
| [`FengshenChronicle/test/tide-guide.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/FengshenChronicle/test/tide-guide.test.mjs) | [#166](https://github.com/cnedwin/PortedGamesEgret/pull/166) | 站在河岸，指引必须落在可达陆地。外圈来不及走完时改指安全的内圈。 |
| [`FivePhases/test/board-view.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/FivePhases/test/board-view.test.mjs) | [#90](https://github.com/cnedwin/PortedGamesEgret/pull/90) | 按事件顺序重放长连锁，略过接近零的几何体，复用精灵时恢复可见性。 |
| [`InquestScrolls/test/fonts.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/InquestScrolls/test/fonts.test.mjs) | [#243](https://github.com/cnedwin/PortedGamesEgret/pull/243) | 用实际剧本文字核对正文字体覆盖和磁盘清单，再目检线索排版。 |
| [`jelly-pandas/test/panda.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/jelly-pandas/test/panda.test.mjs) | [#30](https://github.com/cnedwin/PortedGamesEgret/pull/30) · [#285](https://github.com/cnedwin/PortedGamesEgret/pull/285) | 对照蓄力、压扁和回弹。重复受击，检查形变是否累积、模拟根节点是否位移。 |
| [`FiveRegiments/test/neutral-stop-transition.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/FiveRegiments/test/neutral-stop-transition.test.mjs) | [#324](https://github.com/cnedwin/PortedGamesEgret/pull/324) | 比较停步首帧和整个过渡中的最大姿态变化。拆分时间步后仍须回到同一待机姿势。 |
| [`JY/test/dream-interior.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/JY/test/dream-interior.test.mjs) | [#357](https://github.com/cnedwin/PortedGamesEgret/pull/357) | 进出客栈，再模拟启动失败。检查家具替换和释放，并验证竖屏镜头回到室外构图。 |
| [`FPS/test/station-rooms.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/FPS/test/station-rooms.test.mjs) | [#347](https://github.com/cnedwin/PortedGamesEgret/pull/347) | 中断加载到一半的房间，释放临时几何体，保留共享材质。成功时每个占位物只替换一次。 |
| [`NineProvinces/test/flora-spatial.test.mjs`](https://github.com/cnedwin/PortedGamesEgret/blob/main/NineProvinces/test/flora-spatial.test.mjs) | [#323](https://github.com/cnedwin/PortedGamesEgret/pull/323) | 跨越地块与细节层级边界。保留变换、颜色和镜头外的投影物，变化后重新计算可见性。 |
