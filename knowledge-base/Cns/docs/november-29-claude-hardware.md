# 11 月 29 日近期引擎改动真机验收

[English](../../en/docs/november-29-claude-hardware.md) | 简体中文

本轮核查主干第一父提交历史中 `claude/` 来源分支从 [#520](https://github.com/cnedwin/Egret_rebuild/pull/520) 到 [#580](https://github.com/cnedwin/Egret_rebuild/pull/580) 的 21 个 PR。冻结引擎为 [`fdf5783f`](https://github.com/cnedwin/Egret_rebuild/commit/fdf5783fd63261b43afc7de832abddd96588c774)。上一轮 [11 月 27 日验收](november-27-claude-hardware.md) 已记录 #516，本轮便携夹具再次验证视图级缩放。#517 属于排版调整。#579 及后续主干变化不在本轮冻结输入范围。三角网格包围体校验、可选图层程序预准备两项修复分别基于冻结输入和对应的候选修改验证。

[测量记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/november-29-claude-hardware.json) 保留提交身份、PR 对应验收、观察结果、原记录摘要及剩余条件。

## 设备与方法

- Windows 前台 Edge 158.0.4370.45，RTX 5090 Laptop GPU，WebGL2 为 ANGLE D3D11，WebGPU 使用非回退的 NVIDIA Blackwell 适配器。浏览器自动化鼠标输入产生可信 `pointerdown`／`pointerup` 事件。真人物理鼠标操作仍有独立验收口径。
- Android 为 Galaxy Z Fold7（SM-F966U1）、Chrome 158、DPR 2.625。iPhone 为实体 iPhone16,2、iOS 27.2.1、Safari 27.2、DPR 3。两部手机均经 USB 控制运行专用浏览器夹具，分别指定两个后端。控件收到可信的浏览器触摸事件。本轮无需真人手指操作。浏览器会话与自制测试边距有其坐标范围。调整夹具父容器至横竖屏形态可以核对叠加层及输入映射，真实刘海识别与系统旋转过程仍属于独立验收；本次会话报告的 CSS 安全区边距均为零。
- 每台设备每个后端用两个固定场景，对比 24 × 20 回读画面的缓存与直接绘制。手机四组缓存图层验收全部通过，缓存与直接绘制逐字节相符，移动时额外图像写入为零，图形代际 1 → 2，失效图层需要重建，释放后驻留字节为零。另一个独立手机验收矩阵 20/20 通过，包括十二项控件／视图／叠加层、两项真实 Worker、两项修复后的 WebGL2 图层特效与就绪，以及四项资源状态检查。另有四组手机密集标签在实际截图中逐格检测像素。

## PR 清单与观察结果

| PR | 范围与证据 |
| --- | --- |
| [#520](https://github.com/cnedwin/Egret_rebuild/pull/520) | World3D 叠加层在横竖比例的父容器中覆盖场景，遵循自制安全区边距并移动暂停按钮。三端双后端均记录两次 UI 按下、两次空白区域穿透到场景以及屏幕变化回调。 |
| [#524](https://github.com/cnedwin/Egret_rebuild/pull/524) | Worker 构建的三角网格完成转移与零复制接管。复现并修复包围体校验缺口，详见下文。 |
| [#525](https://github.com/cnedwin/Egret_rebuild/pull/525) | WebGL2 着色程序并行编译与可选的缓存图层程序就绪修复。iPhone 覆盖扩展路径，Fold7 覆盖逐个创建的回退路径。 |
| [#551](https://github.com/cnedwin/Egret_rebuild/pull/551) | 默认捕获释放保持兼容；`releaseInside` 拒绝在外释放、接受移回内部后释放，选择组采用同样策略；tap 策略拒绝超过容差后返回的滑动。三端双后端通过，Windows 另验证程序调用切换及选择。 |
| [#554](https://github.com/cnedwin/Egret_rebuild/pull/554) | Windows 双后端按住右键 0.8 秒后只产生 `onSecondaryTap`；右键拖动、移出再返回和中键均无手势；两次右键后左键点击得到 secondary、secondary、tap。主键拖动保留 start/end。 |
| [#556](https://github.com/cnedwin/Egret_rebuild/pull/556) | 鼠标专用输入与位图按钮标记弃用，现有兼容测试依然适用。没有增加或改变设备相关能力。 |
| [#558](https://github.com/cnedwin/Egret_rebuild/pull/558) | 两种 2D 几何工厂共用准入。原生图层与特效夹具覆盖渲染消费者，工厂的拒绝顺序与数值规则仍由既有测试覆盖。 |
| [#559](https://github.com/cnedwin/Egret_rebuild/pull/559) | 指针与悬停共享目标准入及清理。真机控件和叠加层路由覆盖消费者链路；异常与重入行为沿用指针和悬停测试。 |
| [#561](https://github.com/cnedwin/Egret_rebuild/pull/561) | 消除 Bitmap 与捕获模块循环导入。缓存、直接绘制的图像与 Windows 密集标签场景覆盖新的捕获链路。 |
| [#564](https://github.com/cnedwin/Egret_rebuild/pull/564) | 消除显示状态模块循环依赖。缓存图层、输入控件与叠加层释放消费者运行通过，详细状态契约沿用原测试。 |
| [#565](https://github.com/cnedwin/Egret_rebuild/pull/565) | 拆分发布测试，适用原有工具检查。 |
| [#566](https://github.com/cnedwin/Egret_rebuild/pull/566) | 输入边界以行为测试替换精确源码文本规则。既有输入测试与本轮可信指针检查分别覆盖相应范围。 |
| [#568](https://github.com/cnedwin/Egret_rebuild/pull/568) | Runtime 导入边界改为分层规则，适用源码、编译产物导入及工具检查。 |
| [#571](https://github.com/cnedwin/Egret_rebuild/pull/571) | Engine 导入边界改为分层规则，适用源码、编译产物导入及工具检查。 |
| [#572](https://github.com/cnedwin/Egret_rebuild/pull/572) | 统一 sRGB 查找表。原生缓存与直接绘制像素逐字节一致；桌面特效着色器的规定采样点最大通道差为 1 字节。 |
| [#573](https://github.com/cnedwin/Egret_rebuild/pull/573) | 统一资源诊断。手机四个后端组合中，就绪、烘焙、移动、恢复、图层释放的状态均被冻结且未饱和，移动后图像页写入保持 1 → 1。Windows 缓存图层释放后驻留字节也归零。 |
| [#575](https://github.com/cnedwin/Egret_rebuild/pull/575) | 共享帧准入和特效遍历。Windows 原生特效采集器每个后端两个 backing 比例各 15 项通过，另有每后端 11 项 UI／特效检查；手机覆盖范围为缓存图层调色、特效及恢复链路。 |
| [#576](https://github.com/cnedwin/Egret_rebuild/pull/576) | WebGPU 缓存图层。三端双后端均通过缓存、像素、丢失、重建与释放检查。Windows 的公开 `play` 静态图层在初始、镜头移动和替换三个状态与直接绘制像素一致；夹具记录 33 条直接显示命令对应一次图层放置。该命令计数不用于判断实际速度。 |
| [#577](https://github.com/cnedwin/Egret_rebuild/pull/577) | BrowserGame 标签拆分。Windows 双后端两页均显示 48 个文字和 48 个语义名称，更新下一波标签并激活操作，图集使用一页。手机四个后端组合均有 48 个绘制就绪标签、48 个语义名称，真机截图中 48/48 格可见白色文字，更新为 `Next wave $49` 且一次受控触摸成功。65 次标签请求准入 64 个，预算拒绝后重试恢复 `ready`，释放后绘制及排队计数归零。 |
| [#578](https://github.com/cnedwin/Egret_rebuild/pull/578) | BrowserGame 贴图与画布适配拆分。Windows WebGL2 覆盖 WebP、PNG、非法 PNG 拒绝、有界队列、失败重试及取消。手机四个后端组合各解码 24 × 16 PNG、36 × 24 WebP，注入 404 后返回 `ASSET_LOAD_FAILED / WEB_PNG_READ_FAILED`，两次尝试后恢复 48 × 32。排队读取在释放前准入四次，释放后第五次开始，五张图均为 12 × 8；关闭无诊断。三端双后端均覆盖适配与映射。手机实际读取中途取消仍另行验收。 |
| [#580](https://github.com/cnedwin/Egret_rebuild/pull/580) | BrowserGame 选项准入与帧用量拆分。Windows 公开宿主、图像队列、渲染准入及适配实测通过，手机双后端覆盖正常适配消费者。无效选项、预算拒绝的详细断言保留原测试口径。 |

#516 的 `uiScale: false` 视图在桌面游戏缩放 1.5 和 0.5 时均与世界位置对齐。地图块从 105 × 60 变为 35 × 20 CSS 像素，独立缩放的菜单从 72 × 36 变为 54 × 27。两部手机采用游戏缩放 1.2 和 0.5，地图块分别为 84 × 48 和 35 × 20 CSS 像素。所有后端组合的菜单和世界区域各收到两次点击。这些跟随世界比例的区域尺寸不是移动端最小触控区建议。

## 发现与修复

### 接管的网格包围体

原主干会接受一个表面结构合法、位于 `[10, 10, 10, 11, 11, 11]` 的叶节点包围体，即使其索引指向原点附近的三角形。相同查询可从原形状及正确接管后的形状找到该三角形，而错误包围体让查询结果为空。修复检查叶节点逐个包含所索引三角形的顶点，父节点逐轴包含两个子节点的包围体。沿用已有 Float32 坐标、保守放大的包围体、零复制接管和原层次结构。

候选在 Windows、Fold7 与 iPhone 的真实 module Worker 夹具中通过。18,432 个三角形完成转移，原数组分离，接管数组及包围体一致，查询数量 `[18432, 3, 32, 0]`、射线命中 `[true, true, true, true, false]`。错位叶节点及无法包含子节点的父节点均被 `WORLD3D_INPUT_INVALID` 拒绝；保守放大的包围体可以接管。这些数据证明 CPU 碰撞正确性，没有测量物理吞吐量。

### WebGL2 缓存图层程序就绪

原主干在 iPhone 的 KHR 探针中，初始与恢复两个代际合计链接十次，其中八次此前已有 `COMPLETION_STATUS_KHR` 检查，两个按需创建的图层程序直接查询 `LINK_STATUS`，此前无完成证明。该观察定位了查询顺序，没有测量等待时长。

共享 WebGL2 Host 新增 `prepareLayerPrograms: true` 选项，把普通图层程序以及启用特效时的图层特效程序纳入原有就绪批次；`createBrowserGame({ staticLayers: true })` 自动启用。直接创建 Host 默认保留原按需路径。没有 KHR 扩展时，选择预准备的程序在启动及恢复中逐个链接，并在 Host 就绪前完成，期间按原机制让出线程。选择该契约后，首次放置无需新建图层程序。

启用特效的候选夹具在两部手机上都测得初始就绪时十次链接，初次放置普通及特效图层后仍为十次，恢复就绪时二十次，重建并放置后仍为二十次。iPhone 的 KHR 路径有 57 次完成状态查询，链接结果查询前均已有完成证明；Fold7 无扩展，完成状态查询为零。两设备通过既有颜色及特效判定、五项非法特效拒绝，重建画面摘要一致，图层驻留字节从 72 降为 0。程序准备成本与数量取决于具体变体。原始观察和修复后的特效夹具采用不同准入程序集合，本轮没有进行启动时间的成对比较。

## 复跑与剩余验收

以冻结主干和 Node 26.7.0 走普通构建准备流程。固定采集器包括 `tools/verify-webgl2-layer-cache.mjs`、`tools/verify-webgpu-layer-cache.mjs`、`tools/verify-webgl2-layer-light.mjs`、`examples/paragraph-panel/verify-effects.mjs`、`examples/play/verify-screen-fit.mjs`、`examples/world3d/verify-overlay.mjs`，以及 `tests/world3d/world3d-mesh-transfer.test.mjs`、`tests/rendering/shared-webgl2-controls.test.mjs`、`tests/ui/ui-state-controls.test.mjs` 和 `tests/input/gestures.test.mjs` 的聚焦契约。真机采集在前台硬件浏览器使用同一公开 API、固定颜色与查询判定，保存设备、控制器及夹具身份。

Windows 原 WebGPU 采集器严格比较 DPR，实际请求 2 时报告为 2.0000000596046448；保留原记录，复验只对 DPR 报告采用 1e-6 容差，backing 及像素断言不变。旧图像辅助测试预期第五次读取立即拒绝，现有四读取 FIFO 在释放前等待且随后继续。保留原失败与修正后的观察，并覆盖真实 HTTP 失败和取消。首个 Worker 测试在不透明空白页来源失败，同一包在本地安全来源通过。以上是采集工具层的发现。

首轮 Windows CI 另发现 `tests/rendering/shared-webgl2-private.test.mjs` 的完整选项预期尚未包含新字段。修正覆盖新字段默认值、单次有序读取、原 getter 异常保留和严格布尔准入。九项私有契约测试本地全部通过，最终保护分支检查仍需执行。

本轮确认有限范围的浏览器真机功能。真人手指、物理鼠标、实体折叠／旋转／刘海、输入法与无障碍、更广机型／Firefox／微信、手机实际图像读取中途取消以及长期功耗、GPU 执行与帧时目标各自保留专门验收。#55 和 #92 的正式性能阈值继续沿用既有验收记录。
