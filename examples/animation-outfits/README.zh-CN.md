# 可编辑动画与换装参考场景

[English](README.md) | 简体中文

启动时同一个 Engine 渲染 20 个独立 Spine 播放实例，共享一份解析后的设置和两张图集页；另有 200 个独立序列控制器，共享一个片段和一张纹理。四行场景交错呈现 Spine 显示对象、序列 Bitmap 和 Engine 图形。DOM 仅提供控件、画布与状态外壳。此原创几何示例供 M3/M4 复用，不代表完整 M2.4 验收。

## 运行与编辑

准备仓库固定的 Node 26.7.0、pnpm 11.25.0 和 TypeScript 7.0.2 依赖后执行：

根目录的开发依赖 @egret/spine 让 pnpm 安装本示例及测试使用的公开入口链接，不会将 Spine 加入默认 Engine 依赖图。手工创建本地链接不是安装要求，也不能代替依赖声明。

    node tools/build.mjs
    node examples/animation-outfits/author.mjs
    node tools/serve-example.mjs --port 4173

打开 [WebGPU](http://127.0.0.1:4173/examples/animation-outfits/index.html?backend=webgpu) 或 [WebGL2](http://127.0.0.1:4173/examples/animation-outfits/index.html?backend=webgl2)。选择角色、服装、动作、循环或两次、速率与暂停状态，再点击应用。应用会推进一次共享的 1/60 秒时钟，让排队的 Spine 命令生效；单步推进 0.1 秒。预览在每次完成绘制后推进固定 1/60 秒模拟时间，不是墙钟播放或性能测量。重新加载或重试会在完整释放后重建场景，关闭也可取消正在进行的加载。

在 [content.mjs](content.mjs) 中编辑原创几何、皮肤、事件和序列帧，再次运行生成命令。生成器在忽略的 work/animation-outfits 下写入可复现的源文件、产物字节和经公开契约接纳的资源清单。这个有限清单生成器不是计划中的通用 Spine 内容导入器、缓存、增量构建或 Editor 工程导出器。

## 所有权与边界

现有清单 Spine 加载器持有元数据、校验完整性的 PNG 页和一份解析设置。序列清单组使用同一个 Engine AssetManager，以及现有字节和纹理提供器；没有额外资源管理器或渲染 Host。选定角色与火花共享替换 Scope，其余实例继续使用各自的 Scope。20 个 Spine 订阅和一个序列协调器使用 Engine 时钟。场景先释放显示对象与控制器，再释放数据、加载器、提供器和 Host。重复打开合并处理，之后的关闭会撤销尚未启动的打开操作；待处理绘制通过 Host 完成信号串行执行。

场景使用现有可选 Spine API，包括 setSkins 与 plays，不增加 SDK 导出。显式的 16 段播放器预算允许界面提供的双倍速 0.1 秒单步。序列控制器上限从 64 提升到既有的 256 个合并目标上限，两个执行点和精确的接纳、拒绝、复用测试同步更新。每控制器预算不变。每次协调器边界推导出的上限为 262,144 个事件和 11,228,160 次搜索迭代，不代表实测耗时或可接受的帧预算。参见[序列契约](../../knowledge-base/Cns/docs/sequence-controls.md)。

## 同时替换一个角色和一个火花

点击「替换第五个角色与首个火花」，示例会加载另一套 Spine 骨骼和两张图集页，以及另一份序列片段和图片。两个对象在绘制顺序中相邻，示例用一次子树替换准备新画面和 GPU 上传，等待时仍显示原组合。本操作采用 RESET。新角色从默认换装和动画开始，火花从第零帧开始。其余 19 个角色和 199 个序列保留原有状态与事件历史。

加载途中取消、关闭或资源请求失败时，两份候选一起释放。失败后可以再次点击重试。CPU 提交后，新组合归场景所有。如果此后呈现失败，调用方收到带原始原因的 `PAIR_POSTCOMMIT_FAILED`。设备可用时点击「前进」即可再次绘制当前组合；「重新加载」会重建初始场景。

Windows Edge 158 的 WebGL2 与 WebGPU 各检查了 242 个初始像素点。阻塞新火花的请求、取消、返回 HTTP 503 时，旧角色和旧火花均保持。重试后两处像素同时更新，相邻角色与火花维持原色，换回后原始像素恢复。加载中关闭场景后，Spine 实例、解析设置、资源组和序列控制器全部释放。

### Windows 可见窗口实测

每个后端使用新的浏览器上下文、本地 HTTP 和 640 × 400 的绘制缓冲。首次打开由导航自动触发，同页重开会重新获取内容。每次打开后在前台运行 240 个固定模拟步。末四列为重开后的分段 p95，单位毫秒。

| 后端 | 首次打开／同页重开（毫秒） | 动画 | 捕获 | 渲染提交 | 等待完成 |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGL2，RTX 5090 Laptop／ANGLE D3D11 | 1993.1／44.7 | 0.6 | 0.2 | 1.2 | 6.3 |
| 同一台 PC 上的 WebGPU | 394.9／48.7 | 0.8 | 0.3 | 0.8 | 3.4 |

打开计时到首帧 CPU 提交结束。渲染提交包含再次捕获，等待完成测量宿主完成信号返回的墙钟耗时。本次测量固定模拟步；实际呈现间隔、GPU 执行时间、公网冷启动需要单独采集。下方的 `verify.mjs` 和 `measure.mjs` 命令可复跑。[分段计时、回收与源文件记录](pair-hardware-summary.json)

## 验证与未覆盖范围

    node --test tests/animation/animation-outfits.test.mjs tests/animation/sequence-controller.test.mjs tests/animation/sequence-controller-lifecycle.test.mjs tests/animation/sequence-controller-integration.test.mjs
    node examples/animation-outfits/verify.mjs <Playwright-index.mjs-绝对路径> <证据目录绝对路径>

采集器使用 Playwright 1.62.1 或更新的 1.x 版本和默认有界面 Edge，不添加启动参数；覆盖两个后端，保存冻结输入指纹、原始 RGBA 和截图。每后端检查 242 个固定初始像素点，覆盖全部 20 个身体与头部和 200 个序列，并对照故意错误的默认颜色预期检查组合换装，还验证有限完成、独立暂停与速率、精确数量、关闭与重载、传输拒绝、挂起源文件的取消与迟到结束、重试。清理证据是逻辑所有权观测，不是物理内存测量。原创几何数据提供独立编写的预期，不构成对官方 Core 算法的独立认证。[验证摘要](verification-summary.json) 记录有限采集结果与修复。

更广范围的增量内容接纳、整个场景的兼容替换、完整 Spine 特性、Editor 导出资格、手机输入和正式性能仍待完成。Windows 固定 D60 验收在 [#55](https://github.com/cnedwin/Egret_rebuild/issues/55) 独立跟踪。完整 M2.4 与 [#86](https://github.com/cnedwin/Egret_rebuild/issues/86) 保持开放。运行库与美术权利详见[来源说明](PROVENANCE.zh-CN.md)。

### 恢复当前换装画面

WebGPU 示例启用设备自动获取。WebGL2 等待浏览器的上下文恢复事件。宿主就绪后，示例重新绘制当前场景，动画时钟保持原位。浏览器尚未恢复上下文时也可以关闭场景。

    node tools/build.mjs
    node examples/animation-outfits/verify-recovery.mjs <Playwright-index.mjs-绝对路径> <新输出目录>

在 Windows Edge 158 上，采集器替换了第五个角色和首个火花，并暂停了另一角色。WebGPU 原设备销毁并重新获取，WebGL2 收到可信的上下文丢失和恢复事件。双后端均恢复到代际 2，渲染回读及可见画布像素逐字节一致。场景、20 个角色、200 个序列控制器、时钟和 21 条已记录事件均保持一致。显式单步推进了恢复后的场景。第二次丢失后关闭时，两类资源传输归零，实例与解析设置全部释放。[恢复证据](recovery-hardware-summary.json)覆盖该桌面场景及暂停的预览。

## 一步的开销

    node examples/animation-outfits/measure.mjs <Playwright index.mjs 的绝对路径> <新的输出目录> [software]

`measure.mjs` 在新的浏览器上下文中打开场景，再在同一页面里重新打开一次，每次之后对 240 个 1/60 秒的步进计时。它分别报告一步中的每个部分：`animation` 是 Engine 推进 20 个 Spine 实例和 200 个序列控制器；`capture` 是采集共享帧；`render` 是再采集一次并由 Host 准备和提交；`settle` 是等到 Host 没有在途工作。不带 `software` 时，它和采集器一样使用已安装的有界面 Edge。结果写入 `measurement.json`。

以下是 2026 年 11 月 16 日对本次改动中的场景所做的两次运行。单位为毫秒，取每次运行中两轮测量的第二轮。

| 环境 | 部分 | p50 | p95 | 最大 |
| --- | --- | ---: | ---: | ---: |
| WebGPU，RTX 5090 Laptop，Claude 桌面应用内的 Chrome 156，面板隐藏 | animation | 0.5 | 1.3 | 6.7 |
| | capture | 0.2 | 0.5 | 2.8 |
| | render | 0.5 | 2.1 | 9.4 |
| | settle | 3.2 | 4.8 | 6.7 |
| 由处理器绘制的 WebGL2（SwiftShader），Chromium 153，Linux 容器 | animation | 1.3 | 2.5 | 9.5 |
| | capture | 0.4 | 0.7 | 6.3 |
| | render | 5.9 | 10.8 | 20.0 |
| | settle | 45.3 | 65.3 | 73.7 |

- 第一行来自显卡；第二行不是，也不能说明显卡上的情况。两者都不是预算验收：各只运行一次，没有固定窗口，机器上还有其他程序在运行。
- 在容器里，场景在新上下文中用 165 ms 打开，第二次用 266 ms。第二次并不更快，因为两次都以 `no-store` 取内容，只有模块是已加载的。在显卡上两次分别是 78 ms 和 82 ms，内容来自 CDN，所以这两个数与容器里的不可比。
- 240 步期间，JavaScript 堆在容器里从 19.6 MB 变为 26.6 MB，在显卡上从 27.9 MB 变为 25.2 MB。这是垃圾回收前后的单次读数，不是趋势。
- 关闭之后，没有留下任何 Spine 实例或序列控制器。

11 月 16 日这组测量没有运行显卡上的 WebGL2。在隐藏的面板里，WebGL2 Host 等待 GPU 时以 `WEBGL2_SYNC_TIMEOUT` 结束，所以这一行需要可见的窗口。同样没有运行：已安装的 Edge、手机、对真实服务器的冷 HTTP 缓存，以及内容构建的失效重建。
