# 实体 iPhone 运行时与 Safari 验证

[English](../../en/docs/iphone-safari-device-batches.md) | 简体中文

2026 年 11 月 29 日的首轮测试使用提交 `ff3b400b`，负数指针标识修复后的复测使用 `af03b682`。实体设备为搭载 Apple A17 Pro GPU 的 iPhone 15 Pro Max，系统为 iOS 27.2.1。浏览器用例使用 Safari 27.2。原生应用由 Xcode 27.2（27B52）及 iPhoneOS 27.2 SDK 构建。[首轮测试源码](https://github.com/cnedwin/Egret_rebuild/tree/ff3b400b36df8c1f1c560a1975e6ad88534a78c1)

## 开发签名的原生运行时

七个 arm64 场景构建共用一个开发应用标识，各自通过严格签名校验，均在手机上安装并启动。每个场景分别在两个进程中运行。对于会生成回执的场景，采集时先确认回执来自当次运行，再比对两次启动结果。手机截图记录最终合成画面，QA 帧缓冲读回另行核验。[构建及回执说明](https://github.com/cnedwin/Egret_rebuild/blob/ff3b400b36df8c1f1c560a1975e6ad88534a78c1/runtime-sdk/ios/README.zh-CN.md) · [原生结果、参数及原始文件摘要](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-runtime-device-20261129.json)

| 场景 | 真机观察 |
| --- | --- |
| 40 卡片 2D 场景 | 两次启动均通过现有 2D 校验器，覆盖绘制、资源读取、重建和私有存档。 |
| World3D、便携模型、蒙皮几何 | 三组双启动回执分别通过对应的 World3D 校验。便携模型首次取样时屏幕尚未稳定。使用同一签名二进制，等待合成画面稳定后重跑通过。 |
| 流式 SnowTemple 对战 | 两份回执均通过对战校验器，覆盖流式资源和渲染帧比对。 |
| 移动方块、打包资源 | 两个应用均成功启动并呈现预期画面。这两份游戏入口均无内置 QA 回执。 |

在独立的移动方块用例中，XCTest 通过系统发送点按和拖动操作。回到主屏幕后，应用实际进入后台，随后返回前台，再以新进程冷启动。拖动结束、返回前台和冷启动后三张截图中的方块边界一致，与独立读取的私有存档位置相符。首轮阻塞轮询漏掉了后台状态，重试改用 XCTest 的状态等待。2D 回执中的受控触点属于另一项验证。

## 实体 iPhone 上的 Safari

用例使用实测提交编译出的 SDK。最初通过私有 HTTP 连接打开示例，该来源无法使用 crypto.subtle 和 WebGPU。后续硬件测试通过私有 HTTPS 站点加载用例，仅由当次 WebDriver 会话接受临时证书。页面确认处于安全上下文，并取得 WebGL2 上下文与 WebGPU 适配器。手机上未安装证书描述文件。

BrowserGame、Play 和 World3D 叠加层在选定的屏幕像素上均呈现预期的 WebGL2 红、绿、蓝色，空闲帧保持原色。真机截图包含 Safari 工具栏。首次沿用桌面页面坐标，取到了工具栏像素。复验先用独立 CSS 参考图校准页面到屏幕的映射，再重新采样原有的 15 张图。World3D 在两个后端的采样帧均报告 13 次绘制。WebGL2 该帧有 11,958 个三角形，WebGPU 为 11,956 个。后续真机 Safari 测试中，手机保持竖屏，同源 iframe 在 393 × 852 和 852 × 393 CSS 像素之间切换。BrowserGame、Play 和 World3D 叠加层共 15 张合成截图，全部通过填充色、效果、混色、背景和尺寸断言。[真机 Safari 记录与原始样本标识](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-safari-browser-20261129.json)

Animation Outfits 在 WebGL2 和 WebGPU 上各有 242 个参考像素匹配，推进了十步动画，完成资源替换与还原。首次探针误将返回的版本名称与布尔值比较。复核真实返回值、邻近取样点和保存的 RGBA 后确认了替换与还原。另一个 Outfit Studio X-MTouch/2 恢复用例在每个后端交替让 World3D 背景和 SharedFrame2D 叠加层发生十次真实图形资源丢失，每次恢复后均提交了新帧。[场景与恢复实测](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-safari-browser-20261129.json)

在暂停动画姿态后，分别对两个后端各做一次背景丢失和一次叠加层丢失。四次恢复均与各自丢失前的图像逐字节相同。每次比对覆盖合成画布裁区的 2,575,356 个像素、同尺寸的独立背景，以及 589 个固定前景采样点。[逐层恢复和像素记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-safari-browser-20261129.json)

UI 与媒体批次对 18 个示例执行了 35 项主要检查。34 个图形组合均满足各自的启动和状态断言，且取得了所选后端的渲染表面。音频用例未观察到 Web Audio 进入运行态。两项额外的编辑器检查均收到可信点按，并聚焦到原生输入框，但 WebDriver 输入后两个后端的提交值仍为空。视频用例在两个后端均报告 160 × 90 的视频源处于播放中。[逐项断言、首次尝试与设备观察](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-ui-media-20261129.json)

在普通 Safari 中，XCTest 打开 iPhone 原生键盘，提交了预期的单行文本和带真实换行符的多行文本。VoiceOver 读出了用例的按钮标签和项目数量，随后测试恢复了原有的 VoiceOver 设置。一次可信点击启动了 Web Audio 时钟，从 0.117 秒推进至 5.325 秒，但运行中的 15 个音频样本的均方根振幅（RMS）均为零。实际出声和中日韩输入法候选操作仍待验证。[键盘、朗读和音频观测](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-screen-input-20261129.json)

另一个屏幕适配用例在两个后端分别检查了四种适配模式。八组逻辑舞台尺寸均与预期一致。向画布发送的八次点按均未触发按钮。竖屏时，screen-check 示例的 Pause 控件完全位于实测安全区内，Safari 在该布局下报告四边安全区内缩均为零。向 CoreDevice 请求横屏后，实测视口仍为 430 × 775 CSS 像素。[屏幕几何与输入观察](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-screen-input-20261129.json)

Safari 的两条定点触摸记录显示，带负数指针标识的可信事件已到达产品画布。实测版本的浏览器适配器遇到任意负数标识都会直接返回，因此这两条记录中的触点都没有进入场景路由。Pointer Events 规范为非指针设备产生的事件保留了 −1，其余标识由浏览器选择。这一结论限于已捕获的触点。[实测版本的浏览器适配器](https://github.com/cnedwin/Egret_rebuild/blob/ff3b400b36df8c1f1c560a1975e6ad88534a78c1/packages/engine/web/input/BrowserPointerInput.ts#L370-L386) · [指针标识规范](https://www.w3.org/TR/pointerevents3/#dom-pointerevent-pointerid)

在同一台 iPhone 的同一次 SafariDriver 会话中，用 Safari 实际分配的负数指针 ID 对比了原始和修复构建。Mobile 触点区域和 Outfit Studio 动作按钮在两个图形后端都复现了旧版漏掉回调的问题。修复后，负数 ID 在触点生命周期中保留原值。四个场景与后端组合均收到预期的触点通知或游戏动作，完成原生捕获与释放。另一次测试在两个后端各点击修复版 Outfit Studio 动作按钮 100 次。全部 200 个负数 ID 触点均完成原生捕获和释放，各自触发游戏动作并产生完成帧。从浏览器事件到完成帧的第 95 百分位耗时为 WebGL2 75 毫秒、WebGPU 76 毫秒。在修复版 World3D 场景中，两个后端均实测到单个负数 ID 的拖动移动网格并释放原生捕获。记录也保留了正数 ID 的尝试和未能加载测试资源的首次结果。[实测修复提交](https://github.com/cnedwin/Egret_rebuild/commit/af03b682886e407a87964d663ba1aec5f21f50b3) · [修复前后触摸实测](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-safari-pointer-retest-20261129.json)

另一组对照在普通 Safari 中使用 XCTest。旧版测试请求单指点按和系统捏合手势。修复版测试定位到有明确标识的产品画布，并增加了双指点按。旧版在两个后端的 DOM 各收到 3 个可信负数 ID，最多同时有 2 个触点，引擎收到 0 个。修复后，两个后端各有 6 个可信负数 ID 到达引擎，开始和结束事件均保留原 ID。DOM 和引擎的并发触点峰值都为 2，结束时均归零。此前未在画布观察到手势或 Safari 超时的尝试均已保留。[原生双触点对照](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-screen-input-20261129.json)

## 混合场景帧间隔

首轮版本的 Outfit Studio 用例含 6,000 个节点，其中 600 个可见，独立前景画布上有 8 个动画角色。下表每组均在前台预热 30 秒，再采集五个 60 秒窗口。数值取五个窗口中应用完成帧间隔相应百分位数的中位数。项目目标为 p95 不超过 16.7 毫秒、p99 不超过 33.4 毫秒。六种组合的 p95 均超出目标。

| 负载 | 每帧变更节点数 | WebGL2 p95 / p99（毫秒） | WebGPU p95 / p99（毫秒） |
| --- | ---: | ---: | ---: |
| 静态 | 0 | 31 / 35 | 29 / 30 |
| 稀疏更新 | 60 | 91 / 91 | 80 / 85 |
| 全部更新 | 6,000 | 121 / 124 | 99 / 106 |

稀疏更新场景还在 iPhone 前台连续运行了 30 分钟。WebGL2 在 1,800.074 秒内推进了 20,460 个完成帧，WebGPU 在 1,800.044 秒内推进了 22,200 个完成帧。两次运行各有 50 次状态采样，页面均可见且有焦点，结束时场景、后端和角色均已关闭。前一次 WebGPU 长测因需要腾出 USB 接口而暂停，暂停前最后一次已验证的前台采样为 752.876 秒。当次五个计时窗口和未跑满的时长单独保留。计时期间未录制视频。[分窗口数据与原始回执](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-safari-browser-20261129.json)

两个后端各有 25 个新文档成功替换并还原配色，另各有 25 个新文档成功取消在途清单加载并重试。配色测试在两个画布层均已呈现替换帧后才还原；较早一次 WebGL2 测试过早发出第二条命令，未能还原，已保留该次失败。两个后端又各用 25 个新文档处理服务端实际返回的 HTTP 503。全部 50 个文档均在重试后恢复。最后两次读取均显示 World3D 背景层和 2D 叠加层已关闭，受跟踪的字体与段落缓存用量、待办和租约均为零。应用在其中 16 个 WebGL2 文档和 14 个 WebGPU 文档中仍报告资源清理错误。因此 503 场景满足完整断言的数量分别为 9/25 和 11/25。[生命周期操作与原始失败](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-safari-browser-20261129.json)

首轮版本（`ff3b400b`）的普通 Safari 测试在两个后端各使用 25 个新文档，由 XCTest 实际按 Home，再返回同一个 Safari 进程。全部 50 个文档均记录了隐藏再可见、完成并合成新帧、活动触点归零和 8 个角色关闭。此前两个游戏先导文档和一个基础页面单独计数。[原生 Safari 生命周期观测](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/iphone-screen-input-20261129.json)

## Mac 上的 Safari 和系统 WebKit 视图

在 arm64 macOS 27.2.1 上，Safari 27.2 打开了为本轮生成的本地地址，页面返回带有当次标识的结果。按需渲染、尺寸调整、World3D 标记和延迟放置共十个用例均完成。WebGL2 帧缓冲的 55 个颜色采样点中，50 个与期望值完全一致，全部 55 个点的各通道误差均在 3 以内。Safari 页面报告可见且未获焦点，本次采集覆盖页面状态与帧缓冲。[桌面浏览器实测](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/macos-safari-browser-20261129.json)

在 Safari 应用中另测了历史共享目录里的 26 个二维 WebGPU 用例。沿用原有数值校验，在 309 个采样点完成 1,188 次指定通道比较，全部通过。26 个 Host 均已关闭。原采集器在入口检查时停止，因为该版本已没有两个历史 Scene3D 导出。适配用的私有用例副本删去了这两条未用于二维用例的导入。其余四个 Scene3D 用例及变异对照均在本项结果范围之外。[WebGPU 用例标识与整帧摘要](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/macos-safari-browser-20261129.json)

开启远程自动化后，Safari MCP 成功打开、读取并关闭专用测试标签页。桌面 SafariDriver 输入了预期文本、送达可信点击并截取页面。修复构建在两个后端都通过了 World3D 标记和延迟定位用例。六个渲染用例在原始截图的标称颜色断言上失败。将 30 张原图转换为 sRGB 后，75 个采样点中有 66 个与标称值的各通道误差不超过 3，全部 75 个点与同图 CSS 对照的各通道误差均不超过 1。[SafariDriver 输入、原始失败及颜色测量](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/macos-safari-browser-20261129.json)

另一组 AppKit 测试在独立窗口中加载系统 WKWebView，从 30 张窗口截图取了 75 个颜色样本。转换为 sRGB 后，66 个样本与标称颜色的各通道误差在 3 以内，全部 75 个样本与同窗 CSS 对照色的各通道误差均在 3 以内。按需渲染的 15 个点均与 CSS 对照色完全一致。与标称 RGBA 比较时，精确匹配数为零，按各通道误差不超过 3 计算则有 9 个点符合。AppKit 向测试窗口发送了 18 次原生鼠标按下操作。回执分别记录了可信浏览器输入和应用转发的事件。[窗口取样和输入回执](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/macos-safari-browser-20261129.json)

在指针修复提交上，还使用 macOS 上的无头 Playwright WebKit 26.5（Playwright 1.62.1，浏览器修订号 2336）运行了五个未改动的采集器。五项均通过，包含 15 个按需渲染样本、15 个二维尺寸调整样本、15 个 World3D 呈现场景、保留式数字文本以及三种可选宿主配置。早先的一次启动尝试缺少对应的浏览器可执行文件。[采集器结果与原始回执摘要](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/macos-safari-browser-20261129.json)

## 如何复测和解读结果

检出实测提交，按锁文件安装依赖并禁用生命周期脚本，完成仓库的开发环境设置，再构建 SDK。原生用例需用开发描述文件签名 arm64 真机构建，再使用每份回执中列出的场景专用校验器。浏览器用例需通过手机可访问的私有安全来源提供固定版本的示例、编译模块和声明的资源。在 SafariDriver 中选择 iOS 与实体设备。对比颜色或时序前先记录后端、视口和帧标识。机器记录中可查阅源码、测量方法、原始字节摘要和未成功的尝试。[开发环境设置](getting-started.md) · [原生设备操作说明](https://github.com/cnedwin/Egret_rebuild/blob/ff3b400b36df8c1f1c560a1975e6ad88534a78c1/runtime-sdk/ios/README.zh-CN.md)

Codex 协助编写了第一方测试工具，采集并核对数据，整理了双语报告。截图仅在选定检查点采集。真人手指操作、中日韩输入法候选词选择、从实际触摸到屏幕发光的延迟、系统能耗及其他机型均需独立测量。[指针及编辑器验收](https://github.com/cnedwin/Egret_rebuild/issues/89) · [混合场景验收](https://github.com/cnedwin/Egret_rebuild/issues/92)
