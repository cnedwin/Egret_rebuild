# Egret Wing 工程架构与技术白皮书

本文档说明 **Egret Wing（白鹭引擎 7 AI-Native 游戏创作剧场）** 的目录结构、核心子系统职责、HTTP/WebSocket/MCP 接口约定与桌面跨端分发管线。

---

## 用语

界面借用剧场的说法：

- **剧场**（Theater）：创作者看到的整个 Wing。
- **舞台**（Stage）：中间运行游戏的区域，可以在这里暂停、点选和批注。
- **副导演台**（Co-director's desk）：右边的面板，放着副导演的建议，以及对话、体检、手感与配表、美术与音效、记忆与设定几个分页。
- **项目主页**（Project hub）：列出创作者的游戏、最近删除的项目和官方模板的页面。
- **导播台**（Director's desk）：副导演台下方的输入区，创作者在这里写要改什么、附图和提交批注。

代码中沿用原来的名字：workbench（`handleWorkbenchRequest`）、companion dock（`.companion-dock`）和 chat composer（`.chat-composer`）。

---

## 1. 仓库目录结构

```text
Wing/
├── bin/
│   ├── egret-wing.mjs            # CLI 启动入口（支持 --port / --no-open）
│   └── egret-wing-mcp.mjs        # Stdio MCP 入口（供 Cursor / Claude / Codex 接入）
├── server/
│   ├── workbench/                # HTTP、WebSocket、音效交付和退出协调
│   ├── project/                  # 提交、撤销、恢复和历史范围
│   │   └── revision-files.mjs    # 一个版本除了代码还存哪些文件，回退时怎样一起退
│   ├── workspace/                # 文件调度、归属和交付输入
│   ├── index.mjs                 # 核心 HTTP + WebSocket + MCP 服务与路由总线
│   ├── build-queue.mjs           # 这个主目录的全部构建：游戏、状态、步骤、用时和最新动态
│   ├── workspace-manager.mjs     # 项目主页、母版只读保护与 Copy-on-Write 克隆、快照备份
│   ├── ts-modular.mjs            # 多文件 TS 脚手架、实时 ES Module 转译、语法门禁与局部 Diff 补丁
│   ├── asset-pipeline.mjs        # 本地文件拖拽导入（PNG/MP3/Spine 4.x）
│   ├── spine-character.mjs       # MotionForge 主角骨骼与动作生成（motionforge/ 为同步副本）
│   ├── spine-runtime.mjs         # 哪些游戏带上官方 Spine 运行时，以及它的文件
│   ├── atlas-baker.mjs           # 纯 Node PNG 编解码、SVG 光栅化与合并图集预烘焙
│   ├── weapp-adapter.mjs         # egret7-weapp-adapter.js 生成器、JSVM 沙箱预检与开发者工具拉起
│   ├── exporter.mjs              # 微信/抖音小游戏分包 ZIP、单文件买量 HTML 与源码包导出
│   ├── desktop-runtime.mjs       # 原生系统文件对话框、异常防护盾与 SHA-256 原子 OTA 热更新
│   ├── agent-orchestrator.mjs    # 由谁、按什么顺序编写游戏或修改；静默自愈
│   ├── local-agents.mjs          # 运行本机 Agent，把它的事件读成创作者看到的进度说明
│   ├── creator-requests.mjs      # 从创作者的话里认出请求：做下一步、点名某一步、重新生成
│   ├── edit-merge.mjs            # AI 改动期间创作者也改过的内容，和 AI 的改动合到一起
│   ├── studio-replies.mjs        # 告诉创作者的话：回复和计划的各步
│   ├── builtin-edit.mjs          # 没有 AI 时 Wing 自己做的修改
│   ├── model-studio.mjs          # 通过 API 使用的模型在工作区里编写：Wing 替它执行动作
│   ├── game-brief.mjs            # 开工前的一页说明：读题、提问、画目标画面、定下来
│   ├── guided-creation.mjs       # 分步创作：设定文档、美术、角色、玩法与音乐的逐步选择
│   ├── design-folder.mjs         # 创作者开工前定下的东西（游戏的 design/），以及每张图各作什么用
│   ├── score-synth.mjs           # 把 AI 写的短乐谱演奏成循环 WAV
│   ├── canvas-marks.mjs          # 暂停画面上的批注：校验后随修改请求交给 AI
│   ├── game-studio.mjs           # 工作区：Agent 在自己的文件夹里写新游戏，经过检查和试玩
│   ├── step-cards.mjs            # 一个游戏怎样拆成里程碑：任务卡、每一步的请求、交接和留底
│   ├── game-design.mjs           # 游戏的设计文档：对照计划检查，以及其中列出的图
│   ├── game-tests.mjs            # 在受限的副本上运行游戏的规则测试，读出没通过的测试
│   ├── art-weight.mjs            # 玩家下载的美术：检查体积，交付前缩小
│   ├── commercial-readiness.mjs  # 可以上线的游戏该有的：双语、首页、存档、制作人员、新手提示
│   ├── game-review.mjs           # 对一版游戏的独立评审，以及按重要问题的打磨
│   ├── game-quality.mjs          # 对照代码阅读整个游戏、搭建留下的痕迹、上线准备的建议
│   ├── originality.mjs           # 游戏里带有的其他游戏的名字和标志性词语（originality-terms.json）
│   ├── wing-folder.mjs           # 让游戏的 .wing/ 只保留 Wing 自己写的文件
│   ├── release-kit.mjs           # 商店展示的游戏信息：release.json、图标、隐私说明和上架素材
│   ├── live-insights.mjs         # 读回玩家的上报：在哪里停下、输得最多的关卡、出错
│   ├── ui-design.mjs             # 游戏画面怎样引导玩家，在手机尺寸上实测；Wing 的界面范式
│   ├── agent-models.mjs          # Agent 每个阶段使用的模型和思考强度
│   ├── agent-environment.mjs     # 机器或账户的问题、处理办法、Codex 沙箱模式和沙箱检查
│   ├── studio-pictures.mjs       # 发给 Agent 的图片先缩成小 JPEG（jpeg-encoder.mjs）
│   ├── skeletons/                # 新游戏起步用的骨架，每类游戏一个，外加一个空白的
│   ├── engine-knowledge.mjs      # 交给 AI 阅读的引擎文档、指南卡片和示例游戏
│   ├── engine-versions.mjs       # 每个游戏的引擎版本：可选的发布版，下载、校验与缓存
│   ├── engine-packer.mjs         # 把发布版的软件包打包成 Wing 提供的 2D、3D 文件（esbuild）
│   ├── gameplay-genes.mjs        # 玩法基因：按适合的游戏类型分类的机制，作为建议提供给创作者
│   ├── playtest.mjs              # 在无界面的 Edge 或 Chrome 中试玩游戏并截图
│   ├── graphics-info.mjs         # 浏览器的版本、WebGL 渲染器和 WebGPU，在图形层拒绝启动游戏时报告
│   ├── kits/model3d.ts           # 每个 3D 游戏带的建模工具，即 src/kit/model3d.ts
│   ├── model-kit.mjs             # 把建模工具写进 3D 游戏
│   ├── first-look.mjs            # 从用户的想法推导第一个可玩画面的美术要求
│   ├── model-check.mjs           # 检查 3D 游戏的模型，画成一张设定图，并把游戏和风格图并排放
│   ├── model-surface.mjs         # 为检查计算模型两个部件的表面相距多远
│   ├── model-check-worker.mjs    # 在单独的线程里测量模型的形状
│   ├── model-look.mjs            # 模型预览台：Agent 制作 3D 游戏时随时查看单个模型（model-look-*.mjs）
│   ├── model-heroes.mjs          # 请评审看 3D 游戏主角模型的照片，请 AI 修改，留下更好的一版
│   ├── model-design.mjs          # 管理 Agent 预览草稿，确认后替换槽位
│   ├── model-code.mjs            # 请模型写建模代码，并在隔离的浏览器页面里运行
│   ├── parametric-model.mjs      # 校验部件描述，生成静态 GLB 网格
│   ├── model-cli.mjs             # 用 Tripo 或 Meshy 的命令行工具为槽位做模型
│   ├── multimodal-byok.mjs       # 13 家多模态厂商网关与本地 CLI 自动检测/安装管理器
│   ├── memory-engine.mjs         # 四层活体记忆、@pinned 手感锁与修订历史引擎
│   ├── egret5-check.mjs          # 一个白鹭 5 工程文件夹能不能导入，缺什么
│   ├── egret5-import.mjs         # 白鹭 5 游戏进入 Wing 的过程：看原作、建工程、重写、对照
│   ├── egret5-rewrite.mjs        # Agent 一轮轮重写游戏，每轮之后由 Wing 检查
│   ├── egret5-steps.mjs          # 在碰不到别处的进程里播放 Agent 写的步骤脚本
│   ├── migrate-tool.mjs          # Wing 怎样运行 Egret Migrate：用仓库里的，或者下载并核对
│   ├── codirector.mjs            # 主动副导演与三角色体检建议生成器
│   ├── mcp-server.mjs            # Streamable HTTP (/mcp) JSON-RPC 调度器
│   └── qr-svg.mjs                # 零依赖局域网扫码 SVG 二维码生成器
├── src/
│   ├── creation/                 # 开工前的一页说明、分步创作和路线图
│   ├── workbench/                # 窗口状态、历史和预览同步
│   ├── App.tsx                   # React 剧场主界面（舞台、副导演台、导播台、项目主页、桌面中心）
│   ├── ReleasePanel.tsx          # 发布面板里的商店介绍、版本号、图标和平台编号
│   ├── BuildQueue.tsx            # 跨项目的构建队列，以及构建结束或停滞时的提醒
│   ├── EngineVersionPicker.tsx   # 项目切换框旁的引擎菜单
│   ├── main.tsx                  # 前端挂载入口
│   └── styles.css                # 遵循《白鹭引擎 7 视觉规范 v1.0》的深/浅双主题样式表
├── public/
│   ├── stage.html                # WebGL2 隔离舞台容器（拖拽框、画面批注、安全区参考线、快照回溯）
│   ├── mobile-play.html          # 手机扫码触屏试玩伴侣页（WebSocket 同步手感与素材）
│   ├── runtime/wing-sdk.mjs      # 运行时 SDK（Spine 插值、UI 预制件、商业广告桩、遥测探针）
│   ├── runtime/spine-player.mjs  # 用官方 Spine Core 4.3.13 播放 Spine 4.3 角色，经 Mesh2D 绘制
│   ├── vendor/spine/             # 官方 Spine Core 4.3.13（从 npm 发行版同步）
│   └── brand/                    # 官方品牌 SVG/PNG 资产与 CSS 令牌
├── games/                        # 12 款只读保护的官方 2D/3D/竖屏标杆样板工程
├── vendor/egret2d/、egret3d/     # Wing 自带的引擎（7.7.0）：引擎文件、类型声明与 llms.txt
├── desktop/
│   ├── win32/                    # 原生 Win64 启动器 (EgretWingLauncher.cs) 与安装器 (EgretWingSetup.cs)
│   ├── tauri/                    # Tauri v2 跨平台桌面壳（支持 Windows NSIS & macOS Universal .dmg）
│   └── electron/                 # Electron + electron-builder 双端配置
├── scripts/
│   ├── build-desktop.mjs         # 免 Node 环境单文件 Setup.exe 一键编译打包管线
│   ├── browser-info.mjs          # 输出浏览器的版本、WebGL 渲染器和 WebGPU，供每台 CI 执行机打印
│   ├── studio-benchmark.mjs      # 用真实 Agent 测量工作区；会消耗它的额度，所以不属于测试
│   └── templates/                # 官方模板制作流程：打磨、缩小美术、检查和导入（见 README）
├── .github/workflows/
│   └── wing.yml                  # Wing 检查与 Windows x64 预览安装包
└── tests/
    └── wing-e2e.test.mjs         # 覆盖 P0~P2 全流程的 18 项端到端自动化测试套件
```

---

### 修改功能时从哪里入手

| 用户操作 | 模块职责与边界 | 优先运行的 `Wing/tests/` 回归 |
|---|---|---|
| 开工前把游戏定下来 | `src/creation/` 管理开工前的一页说明和分步创作。`game-brief.mjs` 读题并保存草稿，`design-folder.mjs` 管理跟着游戏走的那一份。 | `game-brief.test.mjs`、`brief-routes.test.mjs` 和 `guided-creation.test.mjs` |
| 创建游戏、查看里程碑 | `step-cards.mjs` 管理怎样拆步、每一步请 AI 做什么、计划里哪些能改；`game-studio.mjs` 负责一轮轮地执行，`creator-requests.mjs` 读懂创作者用话提的请求。`src/creation/` 管理路线图。`App.tsx` 负责选择工程和装配面板。 | `step-cards.test.mjs`、`creator-requests.test.mjs`、`step-by-step.test.mjs` 和 `game-studio.test.mjs` |
| 编辑文档、附图 | `src/workbench/` 管理窗口状态和本次选定的操作。`project-documents.ts` 处理读取顺序。`useBibleDocument.ts` 核对已存正文。草稿跟随实际工程目录。标签页存储可用时，页面重载最多可恢复 8 份设定集草稿，连同原文及 JSON 元数据合计不超过 262,144 个 UTF-16 码元。 | `editor-isolation.test.mjs` 和 `document-saves.test.mjs` |
| 替换素材 | `server/workbench/` 管理 HTTP 辅助函数、工作台私有连接、音效操作回执和实时交付。`public/stage.html` 把一个版本应用到对应的游戏。`server/play-preview.mjs` 提供只读手机预览。 | `sound-receipt.test.mjs` 和 `slot-delivery.test.mjs` |
| 提交或撤销编辑 | `server/project/` 管理有条件的变更、恢复、历史覆盖范围和最近一组可撤销的 Agent 修改。`edit-merge.mjs` 把 Agent 的改动和这期间创作者的改动合到一起。HTTP、制作流程和独立 MCP 应核对同一个物理工程。 | `project-commit.test.mjs`、`studio-concurrent.test.mjs`、`edit-merge.test.mjs` 和 `going-back.test.mjs` |
| 复制、导出、重启 | `server/workspace/` 管理文件任务容量、固定输入和归属记录。`workspace-worker.mjs` 处理文件操作，可调用 Rust 复制工具。`server/workbench/lifecycle.mjs` 核对任务状态和窗口是否可以关闭。 | `workspace-budget.test.mjs` 和 `workspace-delivery.test.mjs` |

命令行和桌面版仍启动同一个本地服务，无需额外的数据库进程或端口。游戏仍保存在可编辑的工程目录中。接入提交流程的写入方通过 Node 内置 SQLite 在 Wing 主目录（`~/.egret-wing`，或 `EGRET_WING_HOME` 指定的目录）的 `commits-v1/` 中按物理工程协调准备、恢复和回执。这些记录应保密，恢复期间需要保留。如果中断后发现的字节与新旧两版都不匹配，请保留目录和恢复记录，核对冲突后再写入。外部编辑器可以不遵守 Wing 的锁。进程中断测试不能证明物理断电时的持久性。

接入提交流程之外的 Wing 设置和记录（`workspace.json`、`providers.local.json`、口味档案与灵感、游戏 `.wing/` 下的锁定参数、对话等记录，以及更新状态），以及 Wing 整体替换的游戏 JSON 文档（`wing.project.json`、`tuning.json`、`slots.json`、`tables.json`、`layout.json`），都通过 `server/durable-file.mjs` 写入：先在同一目录中独占创建临时文件并落盘，再改名覆盖原文件，POSIX 上随后对目录落盘。设置和记录把上一版可读内容保留为 `<文件名>.bak`；密钥文件和游戏文档不保留。无法解析的文件绝不会被默认值覆盖：原字节保留为 `<文件名>.corrupt-<时间>-<随机串>`，有上一版时由上一版接替，服务在 `/api/bootstrap` 和 `/api/workspace` 的 `storageProblems` 中以及通过 `storage-problem` 事件报告这两个文件；下次启动时，服务会根据 Wing 主目录中保留的文件再次报告。因其他原因持续读取失败（例如另一个程序占用该文件）时按错误处理，不再当作默认值。服务进程和 MCP 进程同时修改 `workspace.json` 时，各自在持有该文件的锁（旁边的 `.workspace.json.lock`）期间完成读取、修改和写入。这把锁是空文件上的 SQLite 独占事务，和提交流程的守护锁相同；进程无论以何种方式结束，操作系统都会释放它。接连修改同一个文件的进程会不时停一下，让其他进程轮到。后到的一方等前一方完成，再在其结果上修改，两边的修改都会保留；等待超过五秒的修改以忙碌拒绝（`FILE_BUSY`），不写入任何内容。此前写入前只比较读到的字节，而备份、临时文件、落盘和改名都在比较之后，对方的修改可能在这段时间写入并丢失。`wing.project.json` 无法解析的游戏列入 `damagedProjects`，不再从列表中消失。`tests/durable-writes.test.mjs` 会拒绝 `server/` 下新增的、未在其中注明理由的直接写入。

- **首次保存设定集。** 如果回执丢失，编辑器凭原工程标识和操作号读回一次已存文档。核对副本的工程标识和提交的正文后，原窗口才能跟随副本。编辑器请求的回执包含操作号、原工程标识、副本信息和已存正文。保存和核实都省去工作区目录与可玩工程包。打开副本时单独核对其物理目录标识并加载，编译出错也不会把已落盘的文档误报为保存失败。旧版客户端仍可获取完整结果。后台副本通知只刷新项目列表，不切换项目。核实失败时保留草稿。
- **专业模式源码编辑。** 普通保存期间可以继续输入。收到回执后更新已存版本，只有当前文本仍与提交稿相同才替换编辑框内容。拆分为多个 TypeScript 模块前核对工程标识和原始 `game.mjs` 字节。拆分期间，以及首次保存模板清单、切换到新副本标识时，源码编辑区暂时只读。保存成功只确认文件写入，舞台刷新另行判断。
- **局部与全局变更。** 改名只刷新标题。游戏可能在初始化时复制表格数据，所以保存配表可以重启当前游戏。历史舞台保留选定的修订。每次音效生成使用一个 `x-wing-operation`。响应丢失时读取 `GET /api/projects/{id}/operations/{operation}`。结果待定或未知时不得自动重发付费请求。舞台登记音效后，实际播放仍由游戏触发。
- **恢复。** 向 `POST /api/projects/{id}/rollback` 提交 `preview: true` 可查看还原范围。确认时带回预览返回的基线。缺少完整覆盖记录的旧历史只能在副本中查看。损坏的历史会被拒绝。除了代码还有哪些一起退、哪些留着，见[一步步把游戏做完整](#一步步把游戏做完整)。若最近一组 Agent 修改可撤销，调用 `POST /api/projects/{id}/agent-change` 时需携带工程键、操作号、方向和序号。单组最多 256 个文件；变更数据压缩后最多 8 MiB，对应的文件前后合计最多 128 MiB。目录校验最多覆盖 4,096 项和 32 MiB。超过这些限制仍能保存，但不提供整组撤销。只有游戏还是那次修改之后的样子时才提供撤销：之后又改过就不提供，改回原样又会提供。遇到冲突会停止操作，留待核对。
- **文件任务。** 大文件队列允许两个阶段并行，最多等待 24 项。输入预算按物理内存的 5% 计算，限制在 64–768 MiB。导出期间保留通过校验的固定输入，直至交付结束。只有归属记录与文件相符的 Wing 托管备份可以轮换。桌面版正常重启前，所有已连接工作台都要确认同一个请求。

移动模块后，在 `Wing/` 下运行 `node --test tests/workbench-boundaries.test.mjs`，检查浏览器依赖和基础服务。常规测试还会验证真实文件修改和浏览器交互。界面逻辑归入对应面板，文件操作归入工程服务。

### 本地 Git 版本

日常保存和 Wing 快照独立于 Git。点击**保存为版本**后，Wing 先等待编辑器保存草稿，再向本地服务提交工程 ID 和工作区标识。首次保存模板会创建个人工程。若草稿无效或多处草稿无法写入同一副本，请先处理再重试。CLI 复用同一服务，读取已保存到磁盘的文件。

请只使用可信的仓库。Wing 调用系统 Git，沿用本地钩子和签名设置，通过独立的 HEAD 和索引隔离候选提交。核对父提交和文件树后，Wing 会检查原分支是否仍指向预期的提交，再更新分支。钩子在隔离的引用副本中读取同名分支。post-commit 钩子可能在真实分支更新前执行，Wing 无法撤销它在外部产生的操作。如果生效配置有变化或文件仅部分暂存，请在 Git 中完成提交。Wing 不会主动推送。请将密钥放在工程之外，并检查忽略规则。按文件名排除无法识别源码中夹带的密钥。版本里有开工前的一页说明和为这款游戏画的图，不含创作者只给来参考的图：那可能是自己的照片（见[创作者定下的东西](#创作者定下的东西)）。

**历史**沿第一父提交列出最近影响本工程的至多 50 个版本。试玩时，Wing 将已提交的文件读到临时副本，在独立的本机来源中打开。最多同时试玩两个版本，每次最长 30 分钟。恢复时新建个人工程，当前分支和工作区文件保持原状。每个版本受工作区输入容量限制，最多包含 50,000 个文件，单文件必须小于 100 MiB。Git LFS 指针无法提供试玩需要的素材内容。

## 2. 核心设计原则与关键技术决策

1. **Template Copy-on-Write 隔离**：`games/` 下的官方标杆模板默认开启只读守卫（`protectTemplates: true`）。任何经由编辑器或 MCP 发起的写入操作，若目标为只读模板，服务端 `ensureWritableTarget()` 会自动将其克隆至用户工作区并脚手架化为多模块 TypeScript 工程后执行写入。
2. **微信/抖音小游戏真机零报错机制**：
   - `egret7-weapp-adapter.js` 抢先保留第一次 `wx.createCanvas()` 作为 `__WING_WEAPP_MAIN_CANVAS__`，确保 `egret2d` 内部创建文字测量画布时不抢占主屏显示顺位；
   - 完整实现 `Reflect.apply` 原型链属性描述符、`WebGLRenderingContext` 帧缓冲位深/精度归一化、`DOMException` / `AbortController` 文本中断和 `wx.onTouch* -> PointerEvent` 捕获映射；
   - 二维游戏按设计比例显示，避开平台的胶囊按钮，触点按同一个矩形换算。游戏写了 `wholeWindow` 时，`wingPlay` 让引擎在与窗口同样大的元素里创建画布，按游戏的 `fit` 摆放，并跟随窗口变化。这个元素、像素密度和 `game.safe` 用到的边距由 `exporter.mjs` 的 `installWechatHost` 给出。引擎沿用游戏启动时的像素密度，画布如果会超过单边 4096 像素，或大到容不下铺满画面的效果，这个元素就只取窗口中间的一块。平台没有给全胶囊和安全区信息时，适配层只为这种游戏补上；
   - 导出前自动预烘焙 `atlas-0.png` + `atlas-0.json`，保证 `subpackages/assets/` 内零 `.svg` 文件残留。
3. **免环境桌面端与热更新安全性**：
   - `desktop/win32/EgretWingLauncher.cs` 内嵌 Watchdog 守护线程，通过 `--no-open` 启动内嵌 `runtime/node.exe`，子进程崩溃后 `<0.6s` 自动重生并上报 `watchdogRestarts`；
   - 在受信任的 npm 源上核对 `@egret/wing` 的来源、包名和版本，校验 SHA-512 后再解包。完整包小于 256,000,000 字节，解压上限为 320 MiB，包含模板素材。增量 ZIP 保持 48 MiB 的下载上限，要求受信任的 Ed25519 清单签名和 SHA-256 校验。npm 完整包会更新引擎和官方模板。`packAppLayerHotUpdate` 生成的轻量 ZIP 不含 `vendor/` 和 `games/`，因此 `materializeOtaSlot` 会沿用基础安装中的这两个目录。两种方式均保留原有的 EGS 原生程序。更新写入用户目录下独立的版本槽位，保留安装底座和个人工程。试运行连续两次启动未通过检查后，下次启动回退。设置 `EGRET_WING_DISABLE_OTA=1` 可关闭安装和回滚。

---

## 3. 主要 API 端点速览

| 分类 | 方法与路径 | 说明 |
| --- | --- | --- |
| 工作区与项目 | `GET /api/bootstrap` / `GET /api/workspace` | 初始化剧场、项目目录与工作区配置 |
| | `POST /api/projects/:id/fork` / `open-external` / `rename` | 克隆母版副本、挂载本地磁盘工程、重命名 |
| | `POST /api/workspace/opened` | 记住最后打开的项目 |
| 回收站 | `POST /api/projects/:id/delete`、`GET /api/trash`、`POST /api/trash/:entry/restore`、`purge` | 把项目移入回收站、恢复或彻底删除 |
| 构建 | `GET /api/builds`、`POST /api/builds/:id/stop`、`POST /api/builds/:id/resume`、`GET /api/build-queue` | 进行中和已结束的构建；停止一次构建；让暂停的构建继续，或接管没做完的新游戏构建；这个主目录的全部构建列表 |
| 引擎版本 | `GET /api/engines?project=:id`、`POST /api/projects/:id/engine` | 游戏可用的发布版与它自己的选择；选择一个发布版或 Wing 自带引擎 |
| 白鹭 5 游戏 | `POST /api/egret5/check`、`GET`/`POST /api/egret5/imports`、`GET /api/egret5/imports/:id`、`POST /api/egret5/imports/:id/stop`、`resume`、`rewrite`、`review`、`remove`、`GET /api/egret5/imports/:id/files/…` | 检查旧工程的文件夹、导入、重写、和原作对照，读取画面和报告 |
| 体检 | `GET /api/projects/:id/health`、`POST /api/projects/:id/health/check`、`GET /api/health-summary` | 游戏的上线准备、搭建步骤、最近的试玩与评审、商店与玩家数据；项目主页的摘要 |
| 新建游戏 | `POST /api/projects/spark-create` | 按描述一次写出新游戏 |
| 开工前的一页说明 | `POST /api/briefs`、`GET`/`DELETE /api/briefs/:id`、`POST /api/briefs/:id/looks`、`revise`、`build`、`GET /api/briefs/:id/files/:name`、`GET /api/projects/:id/brief` | 把描述读成一页说明，画目标画面，修改它，按它开工，以后再看 |
| 分步创作 | `POST /api/guided`、`GET`/`DELETE /api/guided/:id`、`POST /api/guided/:id/generate`、`upload`、`pick`、`build`、`GET /api/guided/:id/files/:name` | 一步步确定新游戏的设定，再写出游戏 |
| 修改游戏 | `POST /api/projects/:id/iterate` | 按创作者的要求修改游戏，可附带暂停画面上的批注 |
| 路线图 | `POST /api/projects/:id/roadmap`、`GET /api/projects/:id/steps` | 挪动、先不做、放回来或添加游戏还没搭建的里程碑；查看某一步当时请 AI 做了什么、结果怎样 |
| 多模块 TS | `GET/POST /api/projects/:id/files` | 列出与保存模块（含 TS 语法门禁与快照） |
| | `POST /api/projects/:id/upgrade-modular` | 一键升级为四目录模块化 TypeScript 工程 |
| 资产与图集 | `POST /api/projects/:id/assets/import` | 拖拽导入图片/音频/Spine 4.x 资源 |
| | `POST /api/projects/:id/bake-atlas` | 烘焙标准 `atlas-0.png + atlas-0.json` 图集 |
| 小游戏真机 | `POST /api/projects/:id/verify-weapp` | 启动无 DOM 微信 `wx` JSVM 隔离沙箱预检 |
| | `GET /api/devtools/status` / `POST .../launch-devtools` | 探测并一键解包拉起微信/抖音开发者工具 |
| 桌面端与 OTA | `GET /api/desktop/status` | 获取桌面壳、守护自愈计数、快捷键与产物状态 |
| | `POST /api/desktop/pick-folder` / `pick-files` / `reveal` | 唤起系统原生目录/文件选择框与资源管理器 |
| | `POST /api/desktop/check-update` / `apply-update` / `rollback-update` | 查询、安装经校验的更新或回滚 |
| 无感 MCP | `POST /mcp` | 标准 Streamable HTTP MCP 服务端点 |

---

## 4. TypeScript 项目

工作台打开外部文件夹时发送 `upgradeModular: "if-empty"`。空目录可以初始化示例，只有 TypeScript 入口的工程通过检查后可以补上启动桥接文件。已有游戏保留原入口 `game.mjs`，Wing 可能补齐缺失的工程元数据。主动转换单文件工程时另建副本。内置模板目录及其子目录保持只读，通过目录链接进入也一样。

工程 ID 用来在当前工作区查找工程，两个文件夹可以有相同的 ID。打开文档或选取文件时记住目录对应的 `projectKey`，用 `X-Wing-Project-Key` 请求头提交，切换后丢弃旧结果。浏览器直接下载时通过查询参数携带同一个键。遇到 409 时保留草稿并重新读取目标工程。发布设置只提交改动字段及其原值，两个窗口可以各自修改不同的字段。

多模块源码 ZIP 中，`game.mjs` 保留工程的启动代码和自定义导入，`src/` 存放可编辑的 TypeScript 源码，`wing-web.mjs` 是导出时编译的网页代码。如果工程没有启动桥接文件，或旧版源码包的入口是编译快照，Wing 会生成桥接文件。浏览器加载 `index.html` 引用的模块。Wing 试玩从桥接文件进入 `src/main.ts`，在副本自己的素材目录下查找图集和各帧图片。打开旧版源码包时，Wing 同时核对自动生成的网页和指南，确认原入口是编译快照。

模块化项目按名称导入 Wing 运行时和引擎的类型：

```ts
import { wingPlay } from '@egret/wing/runtime';
import type { WingContext } from '@egret/wing/runtime';
import type { DisplayObject, PlayGame } from '@egret/2d';
```

- `types/egret/` 存放引擎自己的类型声明，复制自游戏所用引擎的 `egret2d` 和 `egret3d` 文件（见[游戏的引擎版本](#游戏的引擎版本)）。Wing 让它们始终与该版本引擎一致，不把它们列为项目文件；导出源码 ZIP 时会一并带上。
- `types/egret7-wing.d.ts` 声明 Wing 运行时：`wingPlay`、`wingPlay3d` 和 `WingContext`，类型基于引擎的 `PlayGame`、`Play3DGame`、`DisplayObject` 和 `Graphics`。`tsconfig.json` 把 `@egret/wing/runtime`、`@egret/2d` 和 `@egret/3d` 映射到这些文件，所以 `tsc --noEmit` 检查的就是项目实际运行的那个引擎。
- 在舞台上，Wing 从 `/runtime/wing-sdk.mjs` 加载 `@egret/wing/runtime`，从游戏所用的引擎加载从 `@egret/2d` 或 `@egret/3d` 导入的值。仍然导入 `/runtime/wing-sdk.mjs` 的项目照常可用。
- **World3D 游戏共用一份引擎。** 对于模块化游戏，`server/project-mode.mjs` 优先读取已记录的 `mode`。旧项目未声明模式时，Wing 从入口沿本地导入关系查找 `wingPlay3d`。预览历史版本时只查找该版本内的模块。在 3D 模式下，舞台把 `@egret/2d` 和受支持的 `@egret/engine` 导入指向 `egret3d.mjs`，二维界面和三维场景因而共用同一套构造函数。自动生成的 TypeScript 路径映射和浏览器导出也使用这一模式。
- Wing 运行时沿用引擎的约定：颜色是数字 `0xRRGGBB`，时长以秒计。`onTune` 和 `onTable` 返回结束订阅的函数，并接受 `{ signal }`，与引擎的订阅一致。
- 旧版 Wing 创建的项目会在下次打开时补上这些文件；如果它的 `types/egret7-wing.d.ts` 或 `tsconfig.json` 被改过，则保持原样。`EgretGraphics`、`EgretDisplayObject` 和 `EgretGameHandle` 作为已弃用的名称保留，分别对应 `Graphics`、`DisplayObject` 和 `PlayGame`。

### 游戏的引擎版本

每个游戏使用自己的引擎版本，在工作台项目切换框旁的引擎菜单里选择。菜单列出白鹭引擎最新的五个发布版（新版在前）和 Wing 自带的引擎。更换只影响这一个游戏；这款游戏正在搭建时，要等搭建结束才能换。

- **选择。** `wing.project.json` 里的 `engine` 是一个发布版，例如 `"7.0.7"`，或者 `"builtin"`，即 `vendor/` 里 Wing 自带的引擎。写明的发布版正好是 Wing 自带的那一版时，在下载它之前就用自带的这一份。没有这一项的游戏使用这台 Wing 已准备好的最新兼容发布版；在有这样的版本之前使用 Wing 自带引擎。打开引擎菜单时，如果有更新的兼容发布版，Wing 开始下载它。游戏的副本保留原来的选择。为只读模板选择引擎时，Wing 先把它复制到创作者的工作区，和修改模板的其他操作一样。
- **最低版本。** `server/engine-versions.mjs` 里的 `ENGINE_MINIMUM` 是 Wing 运行时能用的最早发布版，即 7.0.7：`public/runtime/wing-sdk.mjs` 用到 7.0.6 之后才合并的 CSS 字体列表与 `game.fontFamily`、`afterFrame`、模态界面下让位的触屏按键、3D 游戏重开时清理场景和音乐修复。更早的发布版以灰色列出并写明原因，不能选择，服务端也拒绝它们。打包之后，发布版还必须提供 Wing 打包的每个入口和 Wing 运行时读取的每个名称（`server/engine-packer.mjs` 里的 `WING_ENGINE_EXPORTS`），否则按缺少的部分判为不兼容。
- **版本列表。** 读取 npm 仓库里 `@egret/engine` 的文档，只取正式发布版，不取预发布版。连不上 npm 时，读取本仓库在 GitHub 上的发布：标签为 `v<版本>` 且附有引擎 npm 包的发布；其他产品的标签不算引擎发布。列表保存在 `<Wing 主目录>/engines/versions.json`，六小时内不重读；离线时无论多旧都照用。
- **下载。** 发布版的五个软件包（`@egret/contracts`、`runtime`、`engine`、`project`、`spine`）从 npm 下载，逐个按 npm 的 `dist.integrity` 校验。连不上 npm 时，从 GitHub 发布的 `npm-egret-*.tgz` 文件下载，逐个按 GitHub 给出的 SHA-256 摘要校验，没有摘要时按该发布的 `release.json` 校验。Wing 拒绝缺少校验值的文件，只复用已校验的下载。与记录不符的文件被拒绝，也不会改从别处再取。解包时不运行任何东西：没有生命周期脚本，不接受链接，不接受软件包以外的路径。引擎导入的第三方包（robust-predicates 3.0.3）使用 Wing 自己同一确切版本的副本，没有时从 npm 下载并同样校验。
- **打包。** `server/engine-packer.mjs` 在独立进程中运行，用 `contracts`、`runtime` 和 `engine` 生成 Wing 提供的文件：`egret2d/` 和 `egret3d/`，各含脚本、模块、类型声明和指南，与 `tools/pack-single-file.mjs --with studio` 生成 Wing 自带引擎的方式一致。软件包按仓库的结构解包（`packages/<名称>/`，并带一个严格模式的 `tsconfig.json`），因此同样的源码打包出的模块文件和类型声明与仓库打包工具逐字节相同；有测试保证两者一致。打包工具是 `esbuild`，作为 Wing 的依赖精确固定为 0.25.12，也就是打包 Wing 自带引擎文件时用的版本；桌面安装包带上它和对应平台的程序。每个文件旁的指南是 Wing 自己的 `llms.txt`：软件包里没有。
- **缓存。** 每个发布版保存一份，位于 `<Wing 主目录>/engines/<版本>/`：五个软件包、打包出的文件、引擎的许可证和声明、第三方许可证，以及 `engine.json`，记录每个软件包的来源、校验方式和发布版缺少的部分。发布版完整之后才保留：工作在 `.work-` 文件夹里进行，最后移到位。使用该发布版的所有游戏共用这一份。
- **进度与失败。** 每一步都通知打开的工作台（`engine-progress`）：下载中、校验中、构建中、已就绪，或失败及原因。发布版准备好之后游戏才换用它，舞台随之重新加载；失败时游戏保留原来的引擎。
- **随选择变化的部分。** 使用发布版的游戏，舞台页面带一个导入映射，把 `/vendor/egret/egret2d.mjs` 和 `egret3d.mjs` 指向 `/engines/<版本>/`，游戏和 Wing 运行时因而加载该发布版；使用 Wing 自带引擎的游戏得到原样的页面。单文件页面、微信和抖音小游戏包以及源码包都带上游戏所用的引擎及其声明。`types/egret/`（因而还有对生成代码的引擎检查）、Agent 任务里写的引擎版本和它阅读的指南也随之变化。游戏的体检页和 `GET /api/engines` 写明所用引擎，回退到 Wing 自带引擎时写明原因。
- **读取发布版的来源。** `bin/egret-wing.mjs`、`server/index.mjs` 和 Electron 外壳从环境变量读取来源：`EGRET_WING_NPM_REGISTRY` 指定另一个 npm 仓库（镜像），`EGRET_WING_ENGINE_RELEASES` 指定另一个 GitHub 发布地址，`EGRET_WING_ENGINE_OFFLINE=1` 表示不读取任何来源。不带 `engineSources` 创建的服务端（Wing 的测试就是这样创建的）不从网络读取任何东西。测试由本机上的替身 npm 和 GitHub 提供替身发布版（`tests/fixtures/engine-releases.mjs`）。
- **原生移动导出。** 设置 `EGRET_RSDK_ROOT` 后，`server/rsdk-project.mjs` 只检查该目录。未设置时依次查找源码目录、Wing 主目录下的 `rsdk/<platform>` 和 `rsdk`。引擎 7.7.0 配套 RSDK 1.4.1。官方 1.4.0 套件在原生准备阶段无法通过严格检查，2D 游戏也受影响。Wing 结合套件版本、引擎版本、`sourceCommit` 以及 `game-capabilities.mjs` 和 `native-world3d-helpers.mjs` 的摘要识别这些套件。自动查找时会跳过受影响的套件，避免仅凭版本号拒绝本地修补版。请保留原导出目录，重新导出到新目录，以更新工程内的 `wing-session.mjs` 副本。
- **桌面导出。** `server/pc-host.mjs` 按目标平台、版本和宿主源码摘要选择预编译播放器。使用 Studio 7.7.0 时，需要完整源码和桌面播放器 0.3.0。桌面 3D 仅支持可组合的 World3D 数据包（`E3DB`）。引擎 7.6.0 的工程继续使用移动套件 RSDK 1.3.1，PC 版保留 Studio 7.6.0 和桌面播放器 0.2.1。

### 复古模式的组件树

`layout.json` 沿用扁平的 `uiWidgets` 数组。可选的 `parentId` 指向同场景中的面板、皮肤容器或滚动容器。子项以滚动前的父容器中心为原点。弹窗位于根层。复古模式保存时检查布局基线、标识、引用和 8 层深度上限。舞台按父子关系挂载，不依赖文件中的先后顺序。滚动裁剪同时作用于绘制、点击和编辑选框。列表使用虚拟行。源码控件沿用带签名检查的覆盖属性。

SDK 从游戏选择的同一份引擎获取 Skin 和可选的显示接口。Wing 1.10.0 内置引擎 7.7.0 的标准 Studio 预设，不含 `@egret/engine/display`。编辑器检查所选引擎的实际能力。缺少这个模块时，仍会保留显示设置，按深度对同级组件做稳定排序。有显示模块时，独立的排序组避免改动游戏原有控件。属性面板用 `inspectOnly` 读取状态，查询缓存与事件不会重置试玩和滚动。纹理、蒙版、观察器与缓存随组件挂载，在替换草稿或切换场景时释放。一次挂载最多预览 16 张快照（长边不超过 384 像素）、32 张命中蒙版，两类各限 1,048,576 像素。布局只保存配置。若旧版引擎缺少 Skin 或指针支持，滚动控件会跳过并给出警告。

## 5. 错误码

剧场接口的每个错误都是 `{ code, error }`：`code` 是稳定的错误码，供程序判断；`error` 是给人看的说明。MCP 工具出错时，如有 Wing 错误码，会放在 JSON-RPC 的 `data.code` 中。两个 AI 错误还带有 `attempts`：每个选定或尝试过的 AI 各一项 `{ name, ran, detail }`。

| 错误码 | 状态码 | 含义 |
| --- | --- | --- |
| `PROJECT_NOT_FOUND` | 404 | 没有这个 ID 的项目。 |
| `PROJECT_DELETE_REFUSED` | 400 | 项目不能删除，说明中给出原因。 |
| `MODULE_PATH_INVALID` | 400 | 模块路径为空，或用 `..` 跳出了目录。 |
| `MODULE_PATH_OUTSIDE` | 400 | 模块路径指向项目之外。 |
| `MODULE_SYNTAX` | 400 | TypeScript 模块无法解析，说明中给出行号和列号。 |
| `PROMPT_EMPTY` | 400 | 新建游戏需要一句描述或一个参考文件；修改游戏需要一句话，或至少一个批注钉上的说明。 |
| `ATTACHMENT_UNSUPPORTED` | 400 | 附带了 PNG、JPEG、WebP 以外的东西；说明中写出它的名字，视频会请创作者先截几张图。 |
| `BODY_TOO_LARGE` | 413 | 请求超过了上限：可以附图或导入文件的请求最多 60 MB，往槽位里传一个文件最多 25 MB。提示里说的是文件在电脑上的大小，分别是 45 MB 和 18 MB。 |
| `MARKS_INVALID` | 400 | 修改请求附带的批注无法使用：截图不是它声明的 PNG 或 JPEG、批注钉超过 12 个，或者什么都没画。 |
| `REVISION_NOT_FOUND` | 404 | 项目没有这个历史版本。 |
| `SLOT_NOT_FOUND` | 404 | 项目没有这个资产槽位。 |
| `SLOT_KIND_INVALID` | 400 | 新槽位在这款游戏里不会显示：3D 游戏里的骨骼，或 2D 游戏里的 3D 模型。 |
| `UPLOAD_DATA_INVALID` | 400 | 上传内容不是 base64 data URL。 |
| `LAN_UNAVAILABLE` | 409 | 没有可用来共享预览的局域网地址。 |
| `LAN_PREVIEW_FAILED` | 409 | 局域网预览无法启动。 |
| `UPDATE_WRITES_DISABLED` | 403 | 应用或回滚桌面更新的功能已停用。 |
| `AI_UNAVAILABLE` | 503 | 选定用来编写游戏或修改的 AI 没有安装，或没有 API 密钥。 |
| `AI_GENERATION_FAILED` | 502 | 运行过的 AI 都没能写出游戏或修改。 |
| `BRIEF_NOT_FOUND` | 404 | 没有这一页说明；它的游戏可能已经做成，或者它已被放弃。 |
| `BRIEF_BUSY` | 409 | AI 还在回答同一页说明的上一个请求。 |
| `BRIEF_NOTES_EMPTY` | 400 | 要求重写这一页，但没有说要改什么。 |
| `BRIEF_LOOK_INVALID` | 400 | 这一页没有这张可选的画面。 |
| `GUIDED_NOT_FOUND` | 404 | 没有这个 ID 的分步创作；它可能已经生成了游戏，或已被放弃。 |
| `GUIDED_STEP_INVALID` | 400 | 分步创作没有这一步。 |
| `GUIDED_NOT_READY` | 409 | 前面的步骤还没有确定、这一步已被跳过，或在还有步骤未完成时要求生成游戏。 |
| `GUIDED_BUSY` | 409 | AI 还在回答同一个分步创作的上一个请求。 |
| `GUIDED_OPTION_INVALID` | 400 | 这一步没有这个选项；创作者自己上传的图只能在图片步骤中选用。 |
| `GUIDED_UPLOAD_EMPTY` | 400 | 上传到这一步的内容中没有 PNG、JPEG 或 WebP 图片。 |
| `GUIDED_DOC_EMPTY` | 400 | 确认的设定文档是空的。 |
| `ROADMAP_INVALID` | 400 | 路线图不能这样改：游戏没有路线图、给的序号没有对应的步骤、这一步已搭建、不能再往这个方向挪、新的一步没有标题或与已有的重名，或路线图已有 500 步。 |
| `ROADMAP_CHANGED` | 409 | 要改的那一步已经不在了：路线图在别处改过，例如另一个窗口。 |
| `BUILD_RUNNING` | 409 | 这款游戏正在构建：再开一次构建、删除、回退版本、换引擎版本和改路线图，都要等它结束。 |
| `PROJECT_CONFLICT` | 409 | 工程已经不是请求依据的样子，例如 Agent 工作期间两边都改了同一个模块；不写入任何内容。 |
| `TABLES_CONFLICT` | 409 | 配表已在别处改过，两边的改动合不到一起。 |
| `BUILD_STALLED` | 500 | Wing 结束了这次构建：超过卡住判定的时间没有任何动静；新游戏的文件夹保留下来，可以接着做。 |
| `BUILD_FAILED` | 500 | 构建工作时出现了没有被任何代码捕获的错误，构建因此结束；说明中给出这个错误。 |
| `BUILD_NOT_RESUMABLE` | 409 | 这次构建不能继续：它没有暂停、已经被接管过，或者它的文件夹或计划已经不在。 |
| `INTERNAL_ERROR` | 500 | 意外故障，说明中给出出错的环节。 |

## 6. AI 生成

新游戏和修改都由创作者的 AI 编写，顺序如下：

1. 本机 Agent，前提是「AI 模型中心」允许使用（`auto` 或 `local-cli`）。在「AI 模型中心」选定的 Agent 单独运行；选择 `auto` 时，已安装的 Agent 依次运行，直到其中一个写出游戏。每个 Agent 优先使用在「AI 模型中心」填写的路径；否则 Wing 在 `PATH` 中查找，在 Windows 上还会到 Codex 和 Claude 桌面应用安装 Agent 的位置查找，取最新的构建：
   - `%LOCALAPPDATA%\OpenAI\Codex\bin\<build>\codex.exe`
   - `%LOCALAPPDATA%\Claude-Data\<profile>\claude-code\<version>\<build>\claude.exe`

   新游戏，以及对模块化游戏的修改，由 Codex 和 Claude Code 在自己的文件夹里完成（见[工作区](#工作区)和[在工作区里修改](#在工作区里修改)）。其他 Agent 都以一条消息作答。这时 Codex 以 `codex exec --skip-git-repo-check --sandbox read-only --ephemeral --json --output-last-message <file> -` 运行：它从标准输入读取规格，不写项目里的任何文件，以事件流报告进展，并把答案留在一个临时文件中。Claude Code 以 `claude -p <instruction> --output-format stream-json --verbose --include-partial-messages --permission-mode dontAsk --tools Read,Glob,Grep,TodoWrite --setting-sources user --strict-mcp-config --settings <limits>` 运行（见[Agent 能读写和运行什么](#agent-能读写和运行什么)）。以一条消息作答的 Agent 在一个只属于它的空文件夹里工作，作答后这个文件夹即被删除：规格里已经有它需要的一切，单文件游戏的代码也在其中，Wing 不把创作者的任何游戏交给它。以补丁作答的修改读取的是 Wing 私下复制的模块。Agent 最多运行 30 分钟。
2. 配置了 API 密钥的模型。工作区开启时，它排在 Codex 和 Claude Code 之后，先在自己的文件夹里编写，除非「AI 模型中心」要求只用本机 Agent（见[工作区里的模型](#工作区里的模型)）。这样没有成功时，其他 Agent 和模型再以一条消息作答。

`GET /api/bootstrap` 在 `byokStatus.gameWriters` 中列出它们，新建游戏窗口在生成前会显示由谁来写。

**主模型**是配置了 API 密钥、在没有本机 Agent 可写时由它来写游戏的模型，分步创作、美术和声音也会用到它。`byokStatus.mainModel` 说明它是哪一个（`id`、`name`、`textModel`），以及上次测试的结果（`checked`：`ok`、`at`、`model`、`message`）。没有主模型时，它是 `{ configured: false, offline }`，`offline` 表示「AI 模型中心」选择了离线模板。

- **测试通过就保存。** 「AI 模型中心」里的"⚡ 测活"按卡片上填写的内容测试（`POST /api/byok/ping`）。测试通过时，立即把测试用的密钥、地址和模型连同测试结果保存到 Wing 主目录的 `providers.local.json`，创作者没有点保存就关掉「AI 模型中心」也不会丢。测试失败时什么都不保存，填错的密钥不会顶掉能用的那个；对已保存的密钥测试失败，会记下这次结果。改了某个服务的密钥、地址或模型，之前的测试结果随之作废。
- **环境变量中的密钥只留在环境变量里。** 没有保存密钥的服务使用其环境变量中的密钥（`GEMINI_API_KEY`、`OPENAI_API_KEY` 以及服务目录列出的其他变量），每次需要时读取，从不写入 `providers.local.json`；`byokStatus.providers.<id>.keySource` 说明当前使用的密钥是已保存的（`saved`）还是来自环境变量（`env`）。早先版本的 Wing 在保存其他设置时，会把这样的密钥一并写进文件。升级时 Wing 不会改写已有的文件：要移除这样保存下来的密钥，在「AI 模型中心」里该服务的卡片上点"清空"并保存，之后重新使用环境变量中的密钥；也可以从文件中删除该服务的 `apiKey`。
- **现行接口。** 每家服务都按它 2026 年 12 月 6 日的文档调用，Wing 的每个调用都逐一核对过：
  - **文本。** Claude 使用 API 版本 `2026-10-21`，最多 32000 个 token，因为现在的模型的思考也算在 `max_tokens` 里，回答只取文本块。Gemini 的密钥放在 `x-goog-api-key` 请求头里，不放进地址，也不再传温度。GPT-6 和 GPT-5 不传温度，OpenAI 的测活改用 `max_completion_tokens`。DeepSeek 的地址是 `https://api.deepseek.com`，不带 `/v1`。通义千问和豆包现在的模型都能看图。
  - **图片。** gpt-image 2.5 用透明背景，不传 `response_format`。Imagen 已停用，改由 generateContent 调用 Nano Banana：默认的 Nano Banana 3（2026 年 12 月 8 日发布）用透明背景（`imageConfig.background`），其他型号用深色背景；模型以 JPEG 返回的图片按 JPEG 保存。fal 上的 Recraft 和 FLUX.2 用 `image_size`，Recraft V3 画数字插画；FLUX 3.1（`blackforestlabs/flux-3.1/text-to-image`）用 `aspect_ratio`，并以 `output_format` 要求 PNG。Seedream 5.5 不加「AI 生成」水印，并以透明背景输出 PNG（`background: transparent`）；`ep-` 接入点可能对应 Seedream 5.0，不传这两项。万相 2.7 用 messages 提问，从任务的 choices 里取图。给[开工前的一页说明](#开工前的一页说明)画整屏画面时，要求不透明背景，尺寸取各家 2026 年 12 月 22 日文档中最接近 16:9 或 9:16 的一种（`screenPicture`）；画不成时不用内置图形代替。
  - **3D。** Tripo v3 和 Meshy 见绑骨骼一节。腾讯的 ai3d 用 TC3-HMAC-SHA256 签名，密钥写成 `SecretId:SecretKey`：极速版任务直接给 GLB，专业版 3.0 或 3.1 给一个压缩包，Wing 从中取出 GLB。Rodin 在 `api.hyper3d.com` 用表单提交，按任务的 key 跟踪，按任务 id 列出文件；拒绝可能以 HTTP 201 返回，正文里带 `error`。
  - **声音。** ElevenLabs 用 Sound Effects v3 做音效，用旗舰模型 Eleven v4 配音（支持中文在内的 90 多种语言；也可在「AI 模型中心」改选 v4 Turbo、v3 或 Flash v2.5），用 Eleven Music v2.5 配乐。MiniMax 在 `api.minimax.cn` 或 `api.minimax.io` 用 Speech 2.8 配音，每句台词按它的描述从该平台的音色列表里选音色（两份列表依据 2026 年 12 月 18 日的文档）；它的音乐生成自 2026 年 8 月 20 日起不再对新用户开放，被拒绝时改由 Wing 自己作曲。
  - **旧设置。** 以前的 Wing 存下的设置里，已停用或弃用的模型和地址，会被换成同类的现行模型和地址（`withoutRetiredSettings`），「AI 模型中心」的测活也一样。`tests/provider-apis.test.mjs` 检查 Wing 发给模拟服务的内容，模拟服务按文档里的样子作答；没有向任何真实服务发出请求。
- **提醒。** 没有主模型、主模型还没测试过（附一个测试按钮）、或上次测试没有通过时，Wing 在副导演台最上方提醒创作者，不论打开的是哪个标签页。点"稍后"，这条提醒在本次浏览器会话里不再出现。本机 Agent 能写、却没有模型可以接手时，新建游戏窗口也会提示；「AI 模型中心」顶部写明当前的主模型。在「AI 模型中心」选择离线模板是有意的选择，不算缺失，也不提醒。

生成或修改进行时，编辑器 WebSocket 的 `agent-progress` 消息说明进展。本机 Agent 开始工作时发出阶段 `cli`，其中 `agent` 是它的名称。工作期间，阶段 `cli-activity` 带有 `chars`（到目前为止写出的字符数）；它还不时带有 `note`（一行通俗的说明）和 `plan`（Agent 的计划步骤，每步有 `text` 和 `done`）：

- Codex 和 Claude Code 会被要求用各自的计划工具，以中文列出工作步骤，并在每一步前用一行中文说明在做什么。
- Agent 运行的命令只按用途描述，例如查阅资料、搜索资料或浏览文件夹；命令本身、所用的命令行程序和路径都不会显示。
- 用其他语言进行的思考显示为“正在构思玩法与画面”。
- Claude Code 的答案是流式写出的，Wing 会随之报告里程碑：游戏名、开始写代码、每写满 40 行、手感参数和可替换的美术。

新建游戏窗口和副导演台显示步骤、已用时间、移动的进度条、以清单形式呈现的 Agent 计划，以及它最近的几条说明。

新建游戏窗口把选项收在「更多设置（不选就由 AI 定）」里：平面还是立体，横着玩还是竖着玩，2D 游戏的「主角怎么动」（一张图、一帧一帧画的动作，或者能换装、换表情），以及「做多少」（「先做第一版给我试」或「一次做完」，见[工作区](#工作区)）。没有选的由 AI 定，「做多少」默认是先做第一版。新建 Spine 骨骼只有专业模式能选。请求以 `choices` 带上这些选择，编写者必须遵守。写出的游戏维度与所选不符时会被拒绝，并改由下一个编写者尝试。选了序列帧、能换装换表情或 Spine 时，Wing 会在游戏打开前为主角（第一个图片槽位）生成动画。没有 AI 时，离线玩法也会按所选的维度和方向生成。要做的是 3D 游戏（选了 3D，或描述里有让 Wing 按 3D 来写的词：3D、三维、立体、第一人称、第三人称；“山谷”和“世界”同样常见于平面游戏，所以不算；“不要 3D”说的是它不是什么），而没有启用云端 3D 服务时，窗口会说明 Agent 可以用代码制作曲面、材质和动作。「去设置」打开「AI 模型中心」，可以另选外部服务。

游戏由创作者的描述决定：题材、核心玩法、操作和描述中提到的每个系统。Wing 要求编写者做出一款小而完整的游戏：玩家能从开始一直玩到结束，有胜有负（轻松的游戏则有清楚的长期目标），世界经过设计，操作立即有反馈，对手按与玩家相同的规则行动，美术风格统一，并且有声音。

- **游戏类型。** 描述点名某类游戏或某款已有游戏（仿……、像……、like ……）时，游戏要有这类游戏应有的系统：策略游戏要有地图、回合、经济、人物和战斗，而不只是一场战斗。Wing 以前要求的是一个切片，结果一个"仿经典策略游戏"的请求只得到了一个战场。规模按这类游戏来定，分几个里程碑做到（见[工作区](#工作区)）。游戏是原创的：从点名的游戏只借用它的类型，历史和传说可以自由使用。
- **不额外叠加。** 只会让游戏更有深度的机制，例如首领、波次、三选一卡片或评级，描述没有点名就不加；除非懂这类游戏的人会说，少了它就不是这类游戏了：割草游戏的升级选择算已经说过，三消里的首领不算（见[怎样拆成里程碑](#怎样拆成里程碑)）。适合这款游戏的玩法基因改为作为建议提供给创作者（见[玩法基因](#玩法基因)），导播台上也不再放固定的机制按钮。

- **选定的 AI 不可用或失败。** 请求以 `AI_UNAVAILABLE` 或 `AI_GENERATION_FAILED` 失败，不创建也不修改任何内容。失败的 Agent 以它自己的原话报告，取自标准错误或标准输出。AI 回答了、内容却用不上的（补丁对不上、做成了另一种维度的游戏），就照实这样说：以前说成没有可用的 AI，创作者无从改起。
- **前面的 AI 失败，后面的 AI 写出了游戏。** 项目或修改带有 `notice`，说明前面每个 AI 失败的原因，以及这次由哪个 AI 编写。例如 Claude 桌面应用自带的 Claude Code 只在应用自己的会话中登录；单独运行时，它回复 `Not logged in · Please run /login`。
- **Agent 回复没有登录。** 只要「AI 模型中心」让 Wing 自己挑选 Agent（`auto`），并且还有别的 Agent 或模型能写，Wing 在 30 分钟内不再问这个 Agent，创作者只会被告知一次，而不是每次修改都看到同样的提示。在「AI 模型中心」保存设置或测试 Agent，会让 Wing 立即重新使用它。如果别的也都写不出，拒绝说明里会列出它。
- **完全没有连接 AI。** Wing 用六种离线玩法之一生成游戏。项目带有 `notice`，说明套用的玩法，并说明它不是所描述的游戏。没有 AI 时做的修改也带有 `notice`。
- **在「AI 模型中心」选择了离线模板。** Wing 直接使用这些玩法，不附加提示。

离线生成的游戏以描述第一句中的词语命名。

### 贴合白鹭引擎 7

模型对 three.js 等引擎远比对白鹭引擎 7 熟悉，不了解的地方会按那些引擎的习惯去填。曾有一个生成的游戏把 3D 外观写成 `{ fog: 0x233d56, fogNear: 28, fogFar: 75, ambient: 0.8 }`。引擎把 `fog` 读作空气的浓度，这个颜色值就让整个世界被背景色遮住了。Wing 分四步让生成的代码贴合引擎：

1. **引擎自带的指南，以及更深入的资料。** Wing 以所选版本的 `llms.txt` 为引擎调用依据。自动附加的指南片段包含资料摘录及适用的玩法或复测卡片，每段最多 5,000 个 UTF-16 代码单元。新游戏定计划的那一轮还不写代码，不附这一段，从第一个里程碑起才附。Wing 自己的编写说明只补充指南没有涵盖的内容，例如 3D `game.look` 的各项。在工作区里编写的 Agent 还能阅读 `play` 和 `play3d` 的完整文档、指南卡片和示例游戏（`server/engine-knowledge.mjs`）。所有游戏都会读到 `ui-views.md`，即用 `game.show` 以数据描述界面。3D 游戏还会读到 `world3d.md`，即 `play3d` 之外世界还能容纳的东西（粒子、动画片段、物理、寻路、水面、地形、渲染器的后期效果），以及手机适配、存档和绘图的文档，因为 `play3d` 接受 `play` 的全部选项；工作区的 README 说明 `play3d` 游戏怎样用到它们（`game.scene`、`game.app.renderer`、`findGridPath3D`）。Wing 提供的是浏览器游戏可以导入的完整引擎：`egret2d` 和 `egret3d` 两个文件都带有 `play` 之外的全部入口（UI 控件与界面、输入、手柄、悬停、位图字体、文本输入、段落、视频、资源、序列、布局、2D 相机、图块地图、粒子和 2D 物理），用 `node tools/pack-single-file.mjs --with studio` 打包。游戏可以从 `'@egret/2d'` 或 `'@egret/3d'` 导入，也可以按引擎文档的写法导入（`@egret/engine/ui`、`@egret/engine/web/gamepad` 等）：在舞台上这些名字都指向游戏所属模式的那个文件；导出时每个导入的名字从全局 `Egret` 绑定一次；项目的 `tsconfig.json` 让 `@egret/engine` 及其入口使用同一份类型声明。因此无论各模块用哪种写法，一个游戏只有一个引擎（`server/ts-modular.mjs`）。引擎检查会读取期望类型声明在哪里，所以给任何入口传了错误的选项，例如布局的 `axis: 'diagonal'`，即使 TypeScript 的提示只写出了取值，也会被拒绝。工作区里有这些入口的文档（先读 `entry-points.md`），以及每个入口的示例程序和 README；工作区的 README 说明示例自己创建的引擎、作用域和画布在游戏里对应 `game.engine`、`game.scope` 和 `game.canvas`，并说明相机要用一个自己的空 `game.sprite()` 作为它的世界，因为 `play` 每一帧都按 `game.view` 摆放 `game.world`。此前游戏只能用到 `play` 的工具和四个 2D 入口，而游戏案例库里的原作都会导入引擎的入口。工作室也不再限制游戏的规模：计划可以有数百个里程碑、系统和数据表，路线图随之增长。以一条消息编写新游戏的模型会收到适用的原型期指导。工作室试玩、独立评审和复核共用交付阶段选出的检查项。已提出的检查在实际执行前保持待验。
2. **按引擎的类型声明检查。** `server/engine-check.mjs` 用 TypeScript 7，按 `types/egret/` 和 `types/egret7-wing.d.ts` 中的声明检查 AI 写出的代码，只保留与引擎或 Wing 有关的问题：引擎没有的方法、引擎不认识的选项、参数不对的调用，以及类型无法拒绝的取值，例如大于 1 的 `fog`。游戏自己数据里的问题留给游戏本身；修改只对它新引入的问题负责。
3. **由原来的 AI 修正。** 问题连同代码和指南交回给写出这段代码的 AI，应用它给出的补丁后再检查一次，最多两轮。进度显示每次检查和每次修正。仍未解决的问题写在项目或修改的 `notice` 中。
4. **运行时。** 3D `game.look` 只把引擎认识的项传给引擎，舍弃 0 到 1 之外的 `fog`，并在舞台上报告舍弃了什么。三选一卡片按 `title`、`name` 或 `label` 显示名称，按 `desc`、`description` 或 `detail` 显示说明。

没有 TypeScript 时（例如安装时缺少运行时依赖），Wing 跳过检查和修正。

### 开工前的一页说明

多数想法到 Wing 手里只有一两句话。没说清的地方，以前由 AI 自己定；它把话理解成了什么，创作者要等游戏做出来才知道。现在 Wing 先把想法读成一页说明，创作者看过再开工（`server/game-brief.mjs`）。新建游戏窗口有一个开关「开工前先给我看一页说明」，默认打开，并记住上次的选择；没有连接能写游戏的 AI 时，开关不能用，直接开工。命令行、MCP 工具和批量构建也和以前一样直接开工。

这一页用平常的话写明：

- **这是什么游戏**，一句话；以及竖着玩还是横着玩，平面还是立体。
- **最要紧的一个问题**，给出 Wing 推荐的答案和一两个别的答案；原话已经说清楚时不问。问的是最能改变这款游戏的事：先是原话里能指好几种游戏的那个词；没有这样的词，就问玩家手上大部分时间在做什么；实在看不出来时，才问给谁玩、要多难。不回答就按推荐的来。一页最多问两个，连同改写之前已经答过的。
- **替创作者定的几件事**，能换的写明可以换成什么；以及**这次先不做的**，每样都可以改成这次就要。Wing 做不到的事也写在替创作者定的几件事里，并写上最接近的做法：浮在桌面上的窗口、真人配音，以及朋友各拿一台设备联机，这要创作者自己准备服务器。如果最要紧的问题问的就是这种事，就在问题里说明。
- **第一次能玩到什么**，其中只有人玩了才能判断的那一下，以及全部做完有多大：约几步、一局多久、全部玩完多久。步数只是估计，第一次能玩到什么则要照着做。要分几步做时，「做多少」在这里也能选：「先做第一版给我试」或「一次做完」。
- **可能是什么样子**，用画面来挑。

它是这样来的：

- **读题。** 创作者的 AI 按上文的顺序读这个想法，用的是以后拆计划的同一套规则（`server/step-cards.mjs` 里的 `readingRules`），最多五分钟。回答不能用时再问一次。没有 AI 写成时不留草稿：告诉创作者原因，可以再试，也可以不看说明直接开工。
- **画面。** 没有画风样板时，同一个游戏画面最多可以有三种画风。由 AI 模型中心的画图服务来画；没有画图服务，而 Wing 会先用的 AI 是 Codex 时，由 Codex 来画。画好一张就放上一张。都不能画时，这一页最多展示三张官方模板截图，只借它们的氛围，不照搬游戏。有一题的答案会改变画面内容时，先等创作者回答再画。画完以后又改了答案，图下会写明它是按哪个答案画的，创作者要求时再重画。
- **创作者附的图。** 每张图用来做四件事之一：游戏照它的画风（`style`），把里面的人或东西画进游戏（`subject`），只看玩法和布局（`layout`），原图放进游戏（`asset`）。前三种由 AI 判断，创作者点一下就能改。有一张 `style` 图时，样子已经定了，不再画。
- **修改。** 每个别的答案都附有 AI 写好的“选了它这一页怎么写”，所以换答案时这一页当场就变。创作者自己写了话，就由 AI 重写这一页；答过和说过的从此算数，不再问。画面里的游戏没变时，图跟着这一页留下来。
- **开工。** 这一页随游戏保存（`design/brief.md`），也写进制定计划的请求，开头先说明它算多重：创作者点过头的，和原话不同时以这一页为准；跳过没看的只是提议，以原话为准。创作者挑中的图就是游戏的样子，独立评审按它要求游戏。挑中以后又改了答案、内容已经不符的，只留作画风样板。没有挑、也没有附 `style` 图时，按三种画风里的第一种来定计划，也就是 AI 认为最合适的那一种。它的图还没画好、别的已经画好时，改用已经画好的头一张的画风。这一点写进替创作者定的事里，并写明还能换成哪两种。它的那张图以 `look-draft` 的名字留给画图的人参考，评审不按它要求。计划会拿到这种画风当时画图用的英文写法，游戏自己的图也照这个写法来画。开工时还没画完的接着画，还没画过图就开工的，在搭建的同时画，让画游戏的人有一张画面可以照着来：第一种画风的那张画好后，在下一个里程碑开始前送进游戏，别的不送。最后一个里程碑已经开始之后才画好的，赶不上，不会用到。
- **确认与恢复。** 选项改变首版玩法时，试玩提示也跟着换。没有新提示时，旧玩法的提示会收起。返回修改描述时可以勾选沿用之前的回答和改过的决定。停止画图后，刷新页面也不会自动重画。工作台请求画图、重写或开工时会带上说明的修订号。版本过期时接口返回 `409 BRIEF_CHANGED`，防止旧答案错选新选项。旧客户端可以省略修订号。
- **草稿。** 这一页保存在 Wing 主目录的 `briefs/` 下，直到游戏做成或创作者放弃，保留最近十份，仍在处理的旧稿也会暂时保留。`GET /api/projects/:id/brief` 可以重新读到一款游戏开工前的那一页。
- **点子。** 创作者提交过的每个点子都由浏览器存在本机（`src/creation/ideas.ts`），最多留最近 20 个：原话和选项、在说明页上改了还没提交的内容，以及 AI 正在为它做什么。关掉窗口、写第二个点子、刷新页面、再开一个窗口，每个点子都能接着来。浏览器支持 Web Locks 时，不同窗口会依次处理同一份写作结果，避免重复自动开工。如果服务器已清理旧说明，可找回浏览器保留的描述和未提交的补充。还没传给服务器的附图，刷新后需重新添加。新建窗口的第一屏列出还没做成游戏的点子，可以接着做，也可以不要；正在制作的不列在这里，在顶栏看。附的图随说明页提交过以后，刷新了也还在，因为那时由服务端保存。说明写好时怎样提醒，见[工作台](#8-工作台)。

### 分步创作

新建游戏窗口里的「分步创作」比这一页定得细得多，一次定一步，每一步都由创作者的 AI 按上文的顺序回答：

| 步骤 | AI 提供什么 | 创作者做什么 |
| --- | --- | --- |
| 设定文档 | 一份 Markdown 文档：卖点、世界观、核心玩法循环、操作、成长、角色、节奏、美术和声音。文档写明主角，以及至多三个其他主要角色。 | 修改游戏名和正文，或要求重写。 |
| 美术风格 | 五种风格，每种有配色和一张游戏画面样图。 | 选一种，或选自己上传的图。 |
| 主角 | 按选定风格画的三版主角。2D 游戏的主角图都是透明背景。 | 选一版，或选自己上传的图。 |
| 其他角色 | 三版其他主要角色的合影，比例与主角一致。文档中没有其他主要角色时跳过。 | 选一版，或选自己上传的图。 |
| 核心玩法 | 三到五种玩法，第一种是文档本身的玩法。 | 选一种。 |
| 音乐 | 三种主题音乐方向，每种都能试听。 | 选一种。 |

每一步，创作者都可以写下想改的地方、上传参考图，然后让 AI 重新给出这一步的内容；手改过的设定文档，从改过的那份接着重写。每个请求都带上之前已确定的设定，并附上选定的图片：Codex 通过 `--image` 收到图片；Claude Code 会被告知图片的位置，并可以读取所在文件夹；模型以附件形式收到图片。改选某一步会让依赖它的步骤重新给出：换美术风格会重新给出角色和音乐，换主角会重新给出其他角色，换核心玩法会重新给出音乐，修改设定文档会重新给出之后的所有步骤。

- **图片。** Codex 用它的图像生成工具画图，Wing 从 Codex 报告的保存位置取图；没有报告时，从 `CODEX_HOME/generated_images` 下该会话的文件夹中取。其他编写者会被要求给出 SVG，Wing 去掉其中的脚本、事件处理和外部链接后保存。如果配置了图像模型，则改由图像模型按每个选项的描述画图。图片在提供时带有沙箱化的 Content-Security-Policy。
- **音乐。** 每个方向都附有一段短乐谱，由 `server/score-synth.mjs` 演奏成循环的 WAV：主旋律、拨弦、钟琴、铺底、弦乐、贝斯和三种鼓，最长 40 秒。配置了 MiniMax 密钥时，改由 MiniMax 按该方向的描述作曲。
- **游戏。** 编写者会收到设定文档、每一步的选择和选定的图片，游戏以设定文档中的名字命名。透明背景的主角图会放进 2D 游戏主角的图片槽位，除非要为主角生成序列帧或骨骼，或者 Agent 自己已经给主角放了图。选定的音乐成为 `theme-bgm` 槽位。设定文档和选定的文件保存在游戏的 `design` 文件夹中（见[创作者定下的东西](#创作者定下的东西)），还有一页与[开工前的一页说明](#开工前的一页说明)同样格式的说明；设定文档同时成为它的作品设定集。如果选的核心玩法不是文档原来那一种，选中的玩法会写进文档，此前文档仍写着原来的那种。窗口里的「一次做完」对分步创作同样有效，此前它总是只做第一个里程碑。

分步创作保存在 Wing 主目录的 `guided/` 下，直到游戏写成或创作者放弃，最多留最近十份。分步创作需要 AI；没有 AI 时，请求以 `AI_UNAVAILABLE` 拒绝。

### 制作途中修改

AI 删除创作者刚修改的条目时，合并会保留创作者的修改。重新生成先在独立目录准备新版，在提交之前检查原工程在此期间是否又有改动。路线图标出完成步数和下一步。体检会分别列出跳过、待实现的测试和缺少依据的评审项。放置游戏中的正常等待、剧情中同样有效的不同结局，本身不算失败。

### 创作者定下的东西

创作者在开工前定下的东西放在游戏的 `design/` 文件夹里（`server/design-folder.mjs`）：一页说明（`brief.md`）、分步创作的设定文档（`design-doc.md`）和音乐，以及创作者给的图和选中的图。每张图按用途命名：`look`（选中的目标画面）、`look-draft`（为说明页画的、创作者没有选过的一张）、`style`、`hero` 和 `cast`、`mood`（只借感觉，不照着做）、`subject-1`（游戏要做的就是图里的东西）、`layout-1`（画面怎样布局）、`asset-1`（要直接放进游戏的图）和 `reference-1`。编写或修改游戏的 AI 会被告知每张图作什么用，哪些是创作者定下的、哪些只作参考，每个里程碑再看一遍，最多四张，分步创作定下的 SVG 另算。打不开这个文件夹的写手，会收到同样名字的同一批文件，并被告知每张作什么用（`attachedPicturesText`）。

- **它们不是游戏的美术。** 以前创作者附的图会存进游戏的 `assets/`，第一张还会变成主角：别的游戏的截图就这样成了新游戏的主角，并随游戏一起发布。现在由 Agent 另外画游戏自己的图，只有创作者说明要放进游戏里的那张才会进 `assets/`。导出的包都不带这个文件夹，源码包里的设定集也不提其中的文件。
- **图放到了哪里，会告诉创作者。** 用一条消息写完游戏的写手，要为每张该放进游戏的图指明槽位，由 Wing 放进去；没有指明时，2D 游戏的第一张给主角（`placePictures`）。回复会说明放在哪个槽位，或者还没有用上。在自己文件夹里工作的 Agent，则由 Wing 对比文件（`picturesInArt`）：该放进游戏的图没有原样出现在美术里，或者只供参考的图原样混了进去，回复都会提醒。保存 Git 版本和导出游戏时，如果所含文件和现存参考图的字节完全相同，即使改过文件名也会拦截。创作者可在开工时明确选择用原图，或手动上传到美术槽位。重绘、转码过的图片以及原参考图已经丢失的副本无法识别。
- **只收图片。** 图片的格式按数据来认，不看文件名（`checkAttachments`）。附的不是图片，或者图打不开时，请求会被拒绝，并写明是哪一个（`ATTACHMENT_UNSUPPORTED`）：以前视频会被悄悄略过，创作者并不知道游戏是在没看视频的情况下做的。服务端不收的格式（例如 GIF），剧场会先重画成 PNG，太大的图会先缩小再发送。
- **有的模型看不了图。** 通过 API 连接的模型中，有些只能读文字（`seesPictures`）：DeepSeek 的模型、通义千问的编程和推理模型，以及豆包较早的模型。这样的模型不会收到图片；请求里要它看图时，会同时说明它看不到（`WORDS_ONLY`）；回复也会告诉创作者，游戏是只按文字做的。开工前的说明页，以及分步创作的每一步，由这样的模型写成时也会说明。
- **以后还会读回来。** 接管中断的构建，或重新生成游戏时，都会用上这个文件夹里的内容（`settledDesign`），创作者定下的东西对新游戏仍然有效。从版本恢复出来的游戏有那一页说明和为它画的图，没有只供参考的图，因为版本里不存这些；说明里也不再提它们，AI 不会被叫去看已经不在的图（`readBrief`）。离线模板不看图：图留在文件夹里，回复会照实说明。

### 工作区

用一条消息交出整个游戏的 AI 是在盲写：它不能把游戏拆成模块，不能画素材，也不能运行游戏、看到画面。这样写出的游戏是一行很长的代码，所有角色都由基本形状拼成。所以 Codex 和 Claude Code 改为像开发者一样，在自己的文件夹里编写新游戏（`server/game-studio.mjs`）：

1. **文件夹。** 任务写在 `AGENTS.md` 中，给 Claude Code 的同一份写在 `CLAUDE.md` 中。任务包括描述、创作者的选择、创作者点过头的一页说明或分步创作确定的设定、Wing 记住的创作者偏好，以及完成标准。创作者定下的东西放在游戏的 `design/` 文件夹里，跟着游戏走，不随任何导出包发布（见[创作者定下的东西](#创作者定下的东西)）。`.wing/studio/` 下放着引擎的 `llms.txt`、文档、指南卡片和示例游戏（`engine/`），以及 Wing 的玩法基因（`genes.md`，末尾列出 24 个游戏类型的编号，`plan.json` 的 `kind` 用的就是它们）。告诉 Agent 的类型配方按游戏的类型来挑（`recipesFor`）：描述里认出的类型和骨架写明的类型排在前面；只凭描述里的一个词找到、又只适合 3D 的配方，不给平面游戏。此外还有引擎的类型声明和这类游戏的骨架（见[骨架](#骨架)）。
2. **Agent 先定计划，再编写。** Codex 在这个文件夹里以 `codex exec --skip-git-repo-check --sandbox workspace-write --json --output-last-message <file> -` 运行；Claude Code 以 `claude -p … --permission-mode acceptEdits --tools Read,Write,Edit,Glob,Grep,TodoWrite --setting-sources user --strict-mcp-config --settings <limits>` 运行，这些参数把它限制在它的工作目录里：这个文件夹、创作者参考图所在的文件夹，以及创作者自己的 Claude Code 设置列出的附加目录（见[Agent 能读写和运行什么](#agent-能读写和运行什么)）。两者都不在工具之外执行命令。每一轮都按所在阶段的模型和思考强度工作（`server/agent-models.mjs`）：新游戏的第一轮读引擎、写计划，是 `plan`；搭建一个里程碑或一次修改是 `build`；处理 Wing 查出的问题是 `fix`；一次试玩查出的只有模型和外观问题时用 `build`（`looksAlone`），因为重做主角的形状需要和搭建一样的思考强度。Codex 收到 `-c model="…"` 和 `-c model_reasoning_effort="…"`，Claude Code 收到 `--model` 和 `--effort`。除非「AI 模型中心」另有设置（`studioAgents`），规划用 `xhigh`，搭建用 `high`，修改用 `medium`；Codex 在每个阶段都用它自己的模型列表（它主目录里的 `models_cache.json`）中称为最强的模型，Claude Code 沿用它自己的模型。此前修改阶段沿用 Codex 配置里的旧模型，接手的是由新模型搭好的里程碑。思考强度更高的一轮有 60 分钟，而不是 30 分钟。此前 Wing 两者都没有传，Codex 按自己的设置工作：2026 年 12 月基准测试里的每个游戏，都是由它列表里称为上一代的模型、以 `low` 强度写出来的。每一轮实际用了什么会被读回来（Codex 会话日志里的 `turn_context`、Claude Code 启动时报出的模型），回复按阶段写成“模型与思考强度”。
   - **设计文档。** 第一轮只写 `design.md` 和 `plan.json`。`design.md` 是用中文写的游戏设计文档，分成 Wing 会读取的七节（`server/game-design.mjs`）：玩法（核心循环和每条规则及其数值）、内容（每类内容以及存放它的数据表）、画面（每个画面以及画面之间怎样切换）、界面（界面的样子，以及每个画面的主要操作和最先看到什么）、美术（风格，然后每张图或每个模型一行，写成 `- <槽位 id>：<画的是什么>`）、声音（音乐和每个音效）、验收（计划里的每个系统怎样确认在起作用）。Wing 拿它和计划对照一次，缺什么就请 Agent 补上：缺了某一节或某一节写得太少、图少于四张或声音少于三个、某个系统没有验收、计划计数的数据表在“内容”里没有说明。每个里程碑都要按它来做，游戏改了方向时也要改它，回复会说明它写了什么。游戏案例库里的原作都是照这样的文档做出来的；只有里程碑的计划，就只能让 Agent 一步一步地临时决定画面、内容和美术。
   - **计划。** `plan.json` 是 Wing 执行时使用的设计：游戏类型、规模（`{ text, counts }`：一句话，以及做完时 `tables.json` 每张表有多少行；只写一句话的旧计划照样能读）、各个系统（每个系统用 `connects` 说明它接在游戏的哪里），以及各个里程碑。每个里程碑是一张任务卡，写明玩家这时能做什么、怎样算过关（见[怎样拆成里程碑](#怎样拆成里程碑)），完成后游戏都能启动和运行。计划还可以写明一局和整个游戏大约多少分钟（`minutes`）、替创作者定了什么以及可以换成什么（`decided`），以及同类游戏里常见、这次先没有做的（`later`）。计划除了防止文件出错的上限（500 个里程碑、系统和数据表）以外不设限制：此前计划最多八个里程碑、二十四个系统和十二张数据表，商业规模的游戏都会超出。像策略游戏这样大小的游戏，一轮写不完；而 Agent 做完一个场景就以为完成了，也就停在了那里。系统的 `check` 要写只有这个系统才会改变的游戏自身数值：检查只数了反馈或自动试玩步数（`audioCues`、`sceneTransitions`、`autoplayDecisions`），或者两个系统期望同一个数值朝同一个方向变化、或一个只期望它变化而另一个系统会改变它的计划，会被退回改一次。名字按其中的单词来认：`ticketsSold` 和 `scenesUnlocked` 是游戏自己的数值，`sceneChanges` 不是。一次调查读了十二个游戏，其中四分之一的检查数的是这类计数，不管系统是否在运转都会上涨。
   - **规模。** 规模按描述来定；描述点名某类游戏或某款游戏时，按这类游戏来定：大战略游戏有一张地点众多的地图，有许多人物，每人一张头像。第一个里程碑可以只做世界的一部分，之后的里程碑把它补全。任务说明以前要求"小游戏"，并以六座城作为规模的示例：四次"仿经典大战略游戏"的请求，做出来都是六座城。现在的任务说明不给任何数字，每个里程碑都会被提醒计划的规模，骨架里的数字也注明只是占位。所有里程碑都搭建完、并且没有一个失败时，`scaleProblems` 拿 `counts` 和 `tables.json` 的行数（表的 `rows`，或直接是行的数组）对照，不够的游戏会被请求补足一次，之后再读回数据表检查：此前六个策略游戏都照搬了策略骨架的六个地区。只写在代码里、作为 `wing.table` 默认值的行算作缺少，因为创作者改不了它们。修改游戏时，只有搭建最后一个里程碑的那次修改才会对照规模，以免之后的修改被要求把创作者有意缩小的游戏补回去。描述里写明的数量，例如"十二波""十九个兵种""三张原创地图"（`briefNumbers`：数字加量词，且至少为二），会列在任务说明里，`counts` 中的每一项至少要有这么多。
   - **为生长而搭。** 游戏从第一个里程碑长起来，它单独就能从开始玩到出结果：策略游戏就是一场完整的战斗。从一开始就有一个集中保存游戏状态的模块，内容放在数据表里，规则与画面分开，这样后面的里程碑读写这些状态，而不是重写游戏（`GROW_SECTION`）。每个里程碑带来自己的画面。以前第一个里程碑会把整个游戏的界面流程都铺好，后面的画面先用占位，创作者把游戏给别人看时，别人就会走进写着“以后会有”的空画面。在此之前做的计划，仍会把已有的占位画面填上。
   - **先做核心。** 默认情况下（新建窗口里的「做多少」是「先做第一版给我试」，即 `choices.build` 为 `'core'`），Wing 这次只做第一个里程碑，其余的留给创作者以后逐步要求。选「一次做完」（`'whole'`）时，Wing 每轮做一个里程碑。两个里程碑之间，Wing 检查一次代码（修正一轮）并试玩一次，下一步的请求会带上看到的情况和上次检查没解决的问题，Codex 还会收到截图。不开分段会话时，某一步没有完成，搭建就此停止，游戏按做到的样子交付；开分段会话时见[会话与开发日志](#会话与开发日志)。只做了一部分的游戏，最后的试玩按已做的里程碑来评判。从第二个里程碑起，进度行会按已做各步的速度估计剩下的还要多久（`remainingTime`）：做完整个游戏要一个小时甚至更久，此前没有任何提示说明还剩多少。
   - **文件。** Agent 把游戏写成 `src/` 下的模块，把图画进 `assets/`，并在 `wing.game.json` 中说明游戏：名字、文案、游戏类型、适合的基因和槽位。`plan.json` 留在游戏里。项目把计划记为 `plan`（每个里程碑记录它要做什么、包含哪些系统、是否已搭建），把这次的选择记为 `build`。回复会列出规模、各个系统、已搭建（✅）和待搭建（⏭）的里程碑（用带圈数字编号，最多到 ⑩），以及下一步，并写明请创作者先试哪一下（任务卡的 `trial`）。新游戏的回复还会写明替创作者定了什么、有意先不做什么（`decidedLines`），以前创作者只能玩了才发现。回复会说明 Agent 在 `assets/` 里画了几张图，或者画面全部由代码绘制；此前一个完全由代码绘制的游戏，也被告知美术在 `assets/` 里。3D 游戏的回复还会列出没有模型文件的槽位数量，并根据所选路由说明如何精修代码模型，或列出 3D 服务可以做哪些槽位、等创作者在美术面板逐个点。创作者打开了自动生成时，则说明接下来由服务生成最多八个模型文件。
   - **没有计划时。** Agent 如果在第一轮就直接写完了游戏，就按写好的游戏接收。
3. **美术。** 每张图都是一个槽位（`{ id, label, kind, file, cutout? }`），代码用 `game.image(wing.asset(id), …)` 按需绘制任意多次。Codex 用它的图像工具画图；它画了但没存进文件夹的图，按画的顺序依次放进缺少文件的槽位。标记了 `cutout` 的槽位，图片纯洋红色的背景会被去掉。Claude Code 画 SVG，只保留其中的形状。
   - **统一风格。** 在画其他图之前，Agent 先画 `assets/style.png`：一张包含游戏世界、主角和配色的图（没有图像工具时画 `assets/style.svg`，即色板和一个按这种风格画的角色），之后的每张图都照它来画。风格图画好后，Codex 的每个请求都会附上它（分段会话时只随每个会话的第一个请求附上）。风格图只用来照着画，不在任何画面上显示：演示库里的一款车队游戏曾把它当作菜单背景，连色板一起给玩家看到；现在代码显示 `style` 槽位或 `assets/style.*` 时，会作为美术问题告诉 Agent（`slotProblems`）。
   - **代码自己加载的图。** 用相对路径 `game.image('assets/…')` 加载的图，从游戏的文件夹读取。加载不了的图画成灰色占位，并作为页面报错记录下来，试玩会把它交给 Agent；游戏不会因此停下。通过游戏自己的辅助函数使用的槽位，只要代码在 `.asset(` 附近写出它的 id，就会保留。
   - **3D 游戏。** 世界是模型：每一类人物、生物和建筑都有一个 `model3d` 槽位，带完整的描述，还有 Agent 用代码制作、可直接在游戏中使用的模型（见“在代码里建的模型”）。界面是图片：玩家要挑选、查看或对话的每个人物一张头像，还有图标、策略游戏的手绘地图和菜单底图，都是 `sprite2d` 槽位，用 `game.image` 绘制。Wing 以前告诉 Agent 3D 游戏不能有图片槽位，结果一个 3D 策略游戏没有头像也没有地图，界面全是文字。
   - **同一类东西。** 外观相同的东西共用它们那一类的槽位：每座城都是 `wing.slot3d('city-' + city.id, …)`，所有 `city-…` 都显示 `city` 槽位的模型，直到它自己的槽位有了模型；长得不一样的城，声明为 `city-capital` 并写上它自己的描述（见[资产槽位](#7-资产槽位)）。直接写在引号里的名字是一个独立的槽位，由 Agent 声明。一个名字可以摆放很多东西，比如同一种士兵都用 `soldier`。Agent 要在调用处写出槽位名；放在变量里的名字没法从代码里读出来。
4. **检查。** Wing 按引擎的类型声明检查代码，并把发现的问题接着交给同一个 Agent 会话，做法见[贴合白鹭引擎 7](#贴合白鹭引擎-7)。在这之前，游戏写好后，Wing 先把美术槽位和代码对照一遍，有对不上的就请 Agent 改一次：槽位调用的名字放在变量里，或者把东西的名字直接接在类名后面、中间没有分隔符；代码显示的槽位在 `wing.game.json` 里没有声明（引号里的名字要有自己的槽位，即使旁边有一个名字是它开头的槽位）；模型槽位的描述是空的或只有它的 id 或名称。修改游戏时，只问这次修改带来的问题：创作者留下的游戏里可能有 Wing 读不出的槽位，每次修改都再问一遍，每次都要多花一轮。
   - **规则测试。** Agent 为每个里程碑的规则用 Node 的测试运行器写 `tests/<系统>.test.ts`，针对 `src/` 里不依赖画面的规则和状态，每个测试对应设计里的一条规则及其数值（`server/game-tests.mjs`）。每个里程碑之后、最终试玩之前，Wing 运行这些测试，把没通过的测试连同提示、期望值与实际值、在游戏自己文件中的行号交回 Agent：里程碑之间修正一轮，最后修正两轮；还没有测试的游戏会被请求补写一次。测试运行在由 sucrase 生成的游戏 JavaScript 副本上，因为 Node 只去掉 TypeScript 的类型、不接受其中的枚举；运行时使用 `node --permission --allow-fs-read=<副本>`，测试只能读取这个副本，不能写文件，也不能启动进程。只看自动试玩时数值有没有变化，计分、定价或结局出错的系统也能通过；案例库里的游戏都带有规则测试。修改游戏时，已有的测试要继续通过，只有搭建里程碑时才补写测试；回复会说明通过了几个。任务卡里写明的偷懒玩法，会在同一个测试里和认真的打法对照，用同样的随机种子和规则（`policy: 'lazy'`，`step` 写里程碑的标题）：超过任务卡写的程度，测试就不通过。这时要改的是规则或数值，不是任务卡允许它到的程度；这一行也不会被当成一局的时长。
   - **设计里的图。** 所有里程碑都搭建完后，设计文档“美术”里列出、而游戏没有为它（或它所属的那一类）声明槽位的图，会请 Agent 补上一次（`undrawnArt`）。
5. **试玩。** Wing 在无界面的 Edge 或 Chrome 中按游戏的舞台尺寸试玩（`server/playtest.mjs`，由 `playwright-core` 驱动）。它截三张图：一张在任何操作之前；一张在按住方向键、WASD 和空格，并在舞台上点击和拖动时；一张在几秒之后，此前它先按回车，再逐个按下游戏里最多四个按钮（`game.button`），每个都在前一个按钮打开的画面上按。每秒画不到二十帧的游戏，拍每张图时都会先停住，3D 世界也一起停（`takePicture`），否则这张图要等浏览器把积压的帧都画完。停住的时间不算进它自己玩的时间。靠菜单操作的游戏，在方向键和画面中央的点击下几乎没有变化，它的 Agent 却被告知玩家可能看不出有任何响应；现在 Agent 会知道按了哪些按钮，以及按下哪些之后看不到任何变化。改设置或离开游戏的按钮（设置、语言、声音、存档、退出、重置、全屏，简体中文、繁体中文或英文；`settingButton`）不会被按：曾有一次试玩按到了游戏的语言按钮，Agent 从此看到的都是英文版的中文游戏；另一次试玩按的是一个繁体中文麻将游戏的「聲音」「儲存」和「設定」，没有去玩它。然后把这些截图接着交给同一个 Agent 会话：Codex 通过 `--image` 收到，Claude Code 从文件夹中读取。同时交去的还有页面报错、帧率、游戏通过 `wing.state` 报告的状态、它的事件，以及画面变化了多少。每张截图上，以及自动试玩中出现的每个画面上，它还按文字在舞台上的方框，找出游戏画在其他文字上面的文字（`game.text`），连同所在的截图一起告诉 Agent：一个麻将游戏曾把玩家的名牌画在标题上。同样的字画两遍（例如阴影）不算，隐藏的或不在舞台上的文字也不算。它还会列出画面上（文字和按钮上）告诉玩家"以后会有"的文字，例如"将在后续开放"或"敬请期待"，一次基准测试做的三个游戏在搭建过程中都显示过这类文字：现在每个里程碑带来自己的画面，并被要求不提还没有的东西。计划里没有任务卡的旧游戏，后面的里程碑仍有占位画面，要到全部搭建完才列出这类文字。最后一个里程碑会被要求去掉剩下的这类文字。截图之后，游戏会自己玩一段，Wing 看它的各个系统有没有运转起来（见[游戏自己玩](#游戏自己玩)）。Agent 修正看到的问题，或者回答 DONE。改到一半断了，或者把游戏的数据文件改坏、读不出来时，放回这一轮之前的样子，照常往下走（`touchUp`）；补齐上线准备的那一轮和评审之后的打磨也一样。补足规模、补画缺的图、修正美术槽位这三轮，读不出来时同样放回；只是断了的，改好的部分留着，因为后面还要查引擎接口、跑规则测试。按试玩修改和打磨没有改成时，回复会写明；其余几轮只在进度里说。每次修改后都重新试玩，默认 2 轮；「AI 模型中心」的设置可以用 `studioReviewRounds` 改为 0 到 4 轮，设为 0 时里程碑之间的试玩也一并跳过。Agent 在看过最后一次试玩后又改了游戏时，Wing 会再试玩一次，不再请 Agent 做什么（`checkOnly`，不计入 `rounds`），回复说的就是这次试玩看到的情况：此前三个游戏的回复都说自动试玩没有打到结局，说的却是 Agent 最后一次修改之前的版本。没有浏览器时跳过试玩，游戏按写好的样子显示。
   - **占位。** 试玩每截一张图，都会问舞台显示了哪些槽位，其中哪些还是占位：既没有它自己的、也没有它所属那一类的图片、序列帧、骨骼或模型（运行时的 `getSlotArt`；隐藏的不算）。3D 槽位由游戏代码建的模型算作美术资源。缺少模型时 Wing 提供的纯色方块才算占位。Agent 会被告知试玩中只以占位出现的槽位，回复也会说明显示的槽位里有多少已经画好：一款有 251 个槽位、只画了 92 个的恋爱游戏，此前通过了全部检查，其余都是纯色方块。
6. **游戏。** 这个文件夹去掉任务文件、`.wing/studio/` 以及 Agent 留在 `.wing/` 其他地方的东西（见[质量关卡](#质量关卡)）后成为项目。Agent 没有写完游戏时，Wing 在同一会话中再请它完成一次；仍未写完则不创建游戏，并删除它的文件夹。

Agent 编写期间，舞台以工作名 `studio-<id>` 运行这个文件夹，试玩打开的就是它。在「AI 模型中心」的设置中写 `"studio": false`，所有 Agent 都改为以一条消息作答。

- **按 Wing 能读的方式读文本。** Windows 上的 PowerShell 写文件时会加字节顺序标记（BOM），而 `JSON.parse` 不接受它：Codex 的一次真实运行就这样写出了 `plan.json`，Wing 没有读到计划，游戏是在没有计划的情况下做出来的。现在每一轮之后，Wing 都会去掉 Agent 可写的文本文件开头的 BOM。
- **创作者看到的。** 每次试玩的进度报告都带有试玩画面的小图（`shots`）和系统检查的一行结果，进度视图把它们显示在 Agent 的步骤下面。
- **设置。** 「AI 模型中心」的本机 Agent 面板可以设置是否启用工作区（`studio`）、试玩轮数（`studioReviewRounds`）、3D 游戏主角模型打磨几轮（`studioHeroRounds`，0 到 2，默认 0，主角模型打磨）、游戏自己玩的秒数（`studioAutoplaySeconds`）、是否让每部分工作各用一个会话（`studioFreshSessions`，默认关闭，见下文）、一次构建多久没有动静算卡住（`studioStallMinutes`，卡住判定），Windows 上 Codex 的沙箱模式（`codexSandbox`，Codex 沙箱模式；见[无人值守的构建](#无人值守的构建)），以及什么时候请评审对照代码阅读整个游戏（`studioConsistencyReview`，见[质量关卡](#质量关卡)）。
- **遗留的文件夹。** Wing 在 Agent 工作时停止，会留下工作区文件夹。下次启动时，Wing 删除其中超过六小时、不属于任何项目、没有正在运行的工作区使用、也不是可以继续的构建要保留的文件夹。

### 怎样拆成里程碑

以前 Wing 要求每个里程碑大约二十分钟，铺在整个游戏的结构上。八类游戏的八句描述，拆出来都是八到十一个里程碑，一分钟的小玩具和策略游戏一样多：第一个里程碑为后面的铺好空画面，而决定玩家会不会再玩一次的东西来得很晚，甚至没有。现在任务里给 Agent 的不是一张步骤表，而是一套判断的方法（`server/step-cards.mjs` 的 `splitSection`），有几个里程碑由这款游戏决定。

- **什么是一个里程碑。** 它解决一件坏了玩家就会走的事：别的都做好了，只有这件坏了，玩家会不会中途关掉，或者关掉后不再打开？Agent 先读原话，定下游戏的大小（小玩具、标准、长篇），再给会让玩家离开的事排队，留下最要命的三四件。任务列出十二种风险，包括重新打开游戏或重连时丢失进度。游戏类型只用来提醒，不规定步骤。有[开工前的一页说明](#开工前的一页说明)时，原话怎么理解、先做什么都已经定好，任务改为要求照这一页做：第一次能玩到什么以它为准，它写的步数只是估计。
- **第一个里程碑**解决最要命的那一件，并带上试出它所需的最少的东西：茶铺的账要两位伙计、三种茶和五天，落块游戏则一次做完整。它能从开始玩到出结果，主画面就是最终的质量。最要命的是一笔账时，先让规则测试里的数字成立，再精修画面。没有别的内容的小玩具（例如转盘），第一个里程碑就做完。
- **其余的**按坏了有多要命来排。内容按“对玩家来说新鲜的事”来数，一个里程碑最多三种新玩法，第一个也一样；只多几行数据、玩家不必换打法的，跟着它所属的玩法一起来。一句话说不出新鲜事的里程碑并进相邻的一个。最后一个里程碑只做收尾；游戏早就需要的提前做，例如节奏游戏的音乐；玩的就是慢慢攒起来的东西、一局有十分钟以上，或者开工前的说明写着会存档的，第一个里程碑就要能存档。
- **任务卡。** `plan.json` 的每个里程碑都用中文写给创作者看：玩家这时能做什么（`title`、`build`），两到四条 Wing 能看的过关条件（`pass`），最偷懒的打法和它最多能到哪（`lazy`），请创作者试哪一下、应该有什么感觉，这是程序判断不了的（`trial`），以及这一步不做什么（`leave`）。由 `readCard` 读取。除了 `title` 和 `build` 都可以没有：以前的计划照原样搭建，没有 `pass` 的里程碑会先请 Agent 写上再动手。谜底和剧情转折只写在 `design.md` 里，不写进任务卡、标题和 `decided`：创作者玩之前会先读到这些。
- **偷懒的玩法。** “偷懒就过不了关”只适合会输的游戏。现在写的是：在这款游戏里，不做它最想让人做的事，最多能走到哪；没有特别理由，就是认真玩的一半。没有好坏之分的（例如转盘），以及只收尾或只接网络的里程碑，可以不写。`LAZY_PLAYS` 收了 21 类游戏的例子。任务里只给这款游戏所属类型的那几条，以及描述里明说的几类（认字、双人同屏、联机），用来启发，不是照抄；看不出类型时，只给差别很大的两条。这份清单是草稿，只写在这一处。
- **联机游戏**从第一个里程碑起，每个操作就是一条命令，结果由一处裁定。创作者没有自己的服务器时，这一步先不联网：一个画面放得下两个人的，先让两个人在同一台电脑上玩；镜头跟着一个人走的，不左右分屏，接上网络之前由规则测试来扮另一个人。接上网络的那个里程碑，任务卡写明创作者要准备什么；任何时候都不用机器人冒充真人。Wing 启动时带着创作者自己的 EGS 工程（`EGS_PROJECT`）时，第一个里程碑就可以联机。
- **本机服务端的选择。** Wing 1.10.0 的 Windows 完整安装包内置 EGS 0.8.5。应用内更新保留原有运行环境与受管缓存。查找本地程序时，`server/egs-install.mjs` 按版本从高到低检查这两个位置的兼容版本，包括 Wing 1.9.0 随附的离线服务端 0.8.4 和 Wing 1.8.1 随附的 0.8.3。确认升级受管服务后，`server/egs-local.mjs` 先启动新服务，再关闭原房间。归档校验失败时，原房间继续运行。Wing 不会替换外部服务。
- **一个里程碑的请求**在轮到它时才写（`stepBlocks`），新游戏的搭建和「继续搭建」用同一套：任务卡和系统、创作者定下的图、`design.md` 的“验收”里点到这些系统的几条连同下面的细目、从文件里读出的游戏现状（`builtSoFar`：数据表的行、手感参数、美术、模块和测试），以及上次检查没解决的问题（`openProblems`：没通过的测试、没有运转起来的系统、评审还没解决的问题、手机上不好用的画面）。以前开了新会话的 Agent 会把已有的东西再写一遍。如果前面的里程碑已经把这一步要的都做好了，这一步不改玩法，只补任务卡要求的规则测试。最后一个里程碑不能这样带过：不管写手怎么说，整款游戏的检查照做。用补丁回答的写手会被告知它能改什么（给它看的模块和手感数值），不会被要求改数据表、图片或测试，并要说明哪些因此没能做。
- **交接。** 一个里程碑做好后，Agent 可以按做出来的样子改正后面几张任务卡，计划里的其他内容不能动。`holdPlan` 比较前后两份 `plan.json`，按标题对上里程碑，把其余的还原：标题、次序、数目、已搭建的里程碑、规模和时长。正在做的这张卡是它要达到的标准，所以只能补上空着的项。标题相同的里程碑会加上编号（“新关卡（2）”），因为 Wing 按标题认里程碑。回复会写明哪几张卡和这次搭建开始时说的不一样，不管是哪一轮改的，并列出前两张的过关条件原来是什么、现在是什么。Wing 没有收的改动按种类说明（`keptLines`）：正在做的这一步的过关条件，写出原来的和 AI 想改成的；步骤或规模的改动，就说是步骤或规模。只差空格的不算改动；计划文件写坏了、改了已搭建的卡，只告诉 AI。创作者在修改里要求去掉的系统，会从计划和当初搭建它的里程碑里一起去掉；后面的里程碑还要用到的系统，则会放回来。一致性检查之后的那次修改可以改正系统和规模，不能改里程碑。
- **留底。** 每个里程碑当时请 AI 做了什么、它怎么回答、Wing 检查看到了什么，保存在游戏的 `.wing/steps/` 里（`03.md`；此前搭建过第三步时是 `03-2.md`），每次请求都一样的引擎说明和文件约定不重复保存。路线图里点开就能看（`GET /api/projects/:id/steps`），导出包不带。
- **多长，以及还改了什么。** 这两条只报告，不返工。计划写了一局多长，又有规则测试打完过一局时，整款做完后两者相差一倍以上，回复会说明；测试把一款分关卡或分天的游戏从头玩到尾时，改和整款的时长比。后面还有里程碑时，只说现在一局多长、计划多长，已经比计划长就先不说。AI 改动了这一步之前就有的数据行或手感数值时，回复会逐项写明；给表格加一列、创作者锁定的数值，都不算改动。
- **新游戏的回复**先说创作者接下来做什么：怎么操作、先试哪一下、替他定了什么可以换、搭建步骤和下一步；然后是 Wing 看到了什么；最后才是怎样做出来的。游戏的设定集会告诉以后每一次修改，里面写着规模、系统和工程怎样搭，不写步骤。Wing 写的这几行和书名，跟着每次修改和改名更新，创作者自己写的内容保留；以前只写一次，会一直停在第一个里程碑。

### Agent 能读写和运行什么

Wing 启动的会话读写它自己的文件夹和 Wing 指定的文件夹，不执行任何命令或钩子，不连接 Wing 没有传入的服务，也不采用所在文件夹里的任何设置；这个文件夹里可能是一个并非 Wing 写的游戏（`server/local-agents.mjs`）。Claude Code 会话还可能触及创作者自己的 Claude Code 用户设置向它开放的内容，详见下文。带文件工具的 Claude Code 会话，无论是编写游戏的会话还是以一条消息作答的会话，都用 `--tools` 逐一列出它的工具：`Read`、`Glob`、`Grep` 和 `TodoWrite`，编写时再加上 `Write` 和 `Edit`，没有命令行，也没有网页抓取。制作或修改 3D 游戏的会话多一个工具，即模型预览台的 `look_at_model`：`--mcp-config` 只写明一个服务，它是 Wing 自己的文件（`server/model-look-mcp.mjs`），不做别的事；设置里放行的也只有 `mcp__wing__look_at_model`。其他会话的启动参数与原来相同。任何工具都不按裸工具名预先放行。此前编写会话以 `--allowedTools Read Write Edit MultiEdit Glob Grep LS` 启动；这样的规则在所有路径上放行该工具，会话因此能读取创作者账户能读到的任何文件，包括 Wing 保存的密钥，也能改动文件夹之外的文件。`--settings` 关闭钩子，让文件工具拒绝会话工作目录之外的一切路径，不论规则或权限模式是否允许（`blockReadsOutsideWorkingDirectories`、`blockWritesOutsideWorkingDirectories`），并拒绝 Wing 主目录顶层所有名称中含 `.json` 的文件，主目录按给定路径和解析后的路径各写一条规则（`Read(//<主目录>/*.json*)` 和 `Edit(//<主目录>/*.json*)`）：密钥文件 `providers.local.json`、`workspace.json` 和 Wing 的其他记录，以及持久写入辅助模块在它们旁边保留的每个副本，即 `.bak`、搁置的副本、被崩溃中断的写入留下的临时文件和锁文件。此前只按文件名拒绝 `providers.local.json` 和 `workspace.json`，旁边可能含有相同密钥的副本并未拒绝。这条规则不涵盖主目录本身，也不涵盖 Wing 在其中的文件夹（它们的名称都不含 `.json`），因为游戏可能就放在其中。工作目录是这个文件夹、创作者参考图所在的文件夹（`--add-dir`），以及创作者用户设置列出的附加目录。`--setting-sources user` 和 `--strict-mcp-config` 让文件夹里的设置和服务进不了会话。每个这样的会话都指明自己的权限模式：编写的会话用 `acceptEdits`，它在工作目录里的修改被接受；只读的会话用 `dontAsk`；两种模式下，需要询问的操作一律拒绝，因为没有人在场回答。`--settings` 写明同一个模式（`defaultMode`），并关闭绕过权限模式（`disableBypassPermissionsMode: "disable"`）。会话会加载创作者的用户设置，许多创作者的登录和模型服务设置就在那里；此前那里的 `defaultMode` 若是 `bypassPermissions`，只读的会话就以绕过权限模式运行，因为 Wing 没有为它指明模式。像模式这样的单个值，以命令行参数和 Wing 传入的设置为准，它们优先于用户设置；列表则会合并：创作者自己的放行规则（`permissions.allow`）和附加目录（`permissions.additionalDirectories`）对 Wing 启动的每个会话仍然生效。那里列出的目录，任何会话都可能读取，编写的会话还可能改动；Wing 既不移除也不检查它们。这些限制需要 Claude Code 2.1.314 或更新的版本，这是文件工具开始拒绝在工作文件夹之外写入的第一个版本（拒绝读取始于 2.1.257）。Wing 先读取 `claude --version`；版本更早或读不出版本时，Wing 不启动这样的会话，并告诉创作者本机装的是哪个版本、需要哪个版本，请他更新 Claude Code。Wing 从不改用更少的限制来启动会话。只以文字作答、不带任何工具的会话在任何版本上都能启动。修改用的副本不带各个 Agent 会从所在文件夹及其子文件夹读取的设置和说明，无论它们在游戏里的哪一层：`AGENTS.md`、`CLAUDE.md`、`.claude`、`.mcp.json`、`CLAUDE.local.md`、`.codex`、`.agents`、`AGENTS.override.md`、`.gemini`、`GEMINI.md`、`.qwen`、`QWEN.md`、`.opencode`、`opencode.json`、`opencode.jsonc`、`.codebuddy`、`CODEBUDDY.md` 和 `CODEBUDDY.local.md`，不论文件名的大小写，因为 macOS 和 Windows 的文件系统把 `claude.md` 当作 `CLAUDE.md` 读取。副本顶层的 `AGENTS.md` 和 `CLAUDE.md` 存放 Wing 的任务。此前只有顶层的这些文件不带，`GEMINI.md` 和 `QWEN.md` 连顶层都没有排除，所以游戏里的 `src/CLAUDE.md` 或 `src/AGENTS.md` 会到达 Agent。游戏自己的这些文件原样保留，Agent 在副本里写的这类文件也不会带回游戏（`server/game-studio.mjs`）。Codex 仍按它的沙箱运行，沙箱限制的是写入，不限制读取。用真实的 Claude Code 2.1.347 启动时，旧命令行带着全部工具，执行了文件夹里的钩子并启动了其中的服务；新命令行只有列出的工具，没有钩子，也没有服务（[`verification/wing-agent-confinement-20261218.json`](../../verification/wing-agent-confinement-20261218.json)）。那个版本没有登录，所以没有会话读写过文件。这份记录也早于模型预览台的工具：带 `--mcp-config` 的会话目前只用替身 Agent 启动过，真正的 Claude Code 是否提供这个工具、是否把图片交给模型，还有待验证。这份记录早于只读会话的权限模式，也早于写明模式、关闭绕过权限模式的两项设置；这些依据的是 `tests/agent-confinement.test.mjs` 检查的命令行，以及 2026 年 12 月 18 日查阅的 Claude Code 权限模式和设置优先级文档。仍待解决：Agent 继承 Wing 的环境变量；游戏自己的文件里可能有被 Agent 当作指令的文字；Gemini CLI、Qwen Code、OpenCode 和 CodeBuddy 按各自的默认设置运行；创作者自己的 Claude Code 用户设置仍然生效，包括其中的放行规则、附加目录和插件，因为许多创作者把登录和模型服务的设置放在那里。

### 会话与开发日志

此前一个 Agent 会话贯穿整次搭建，从计划一直到最后一轮打磨。Codex 把会话里看过的每张图片都记在会话日志里，其中包括每次请求都附上的风格图；2026 年 12 月的六次搭建中，日志涨到 130 至 600 MB。其中三次 Codex 因栈溢出而崩溃，有两次停在八个里程碑中的第一或第二个，因为某一步失败就会结束搭建。在「AI 模型中心」的设置里打开 `studioFreshSessions`（分段会话，默认关闭；`node scripts/studio-benchmark.mjs --fresh-sessions` 在一次测评里打开它，便于比较两种方式）后，Codex 和 Claude Code 的每个会话只承担一部分工作：

- **哪个会话。** 计划有自己的会话，对计划和 design.md 的检查接着这个会话。每个里程碑开一个新会话，之后的引擎检查和规则测试接着它。里程碑之后的每项检查各开一个新会话，只有它自己的修正接着它：游戏没写完、规模（以及随后对 tables.json 的回读）、缺的美术、美术槽位、几轮引擎检查、几轮规则测试，以及上线准备（和随后的检查）。试玩接着最后一个里程碑的会话（修改或没有计划的游戏则接着第一轮的会话），一轮接一轮。评审之后的每轮打磨各开一个新会话。评审仍是只读的新会话。通过 API 接入的模型在新会话里不会自己读任务文件，所以仍只用一个会话。
- **开发日志。** `.wing/journal.md` 把工作从一个会话交给下一个会话。它放在 Wing 会删除的 `.wing/studio/` 旁边，跟着游戏保留，以后的修改（包括"继续搭建"）也会读它：修改的副本带上它，改完再带回；重新生成的游戏带来自己的日志。任务说明要求 Agent 在每个会话开始时先读它，让第一节 `## The game` 始终属实（游戏是什么、怎样搭建、之后每个会话都要遵守的决定），并在每轮结束时在末尾加一条带日期的记录：做了什么、改了什么，之后要保留的决定，以及还没解决的问题。每个里程碑的请求都点名这个文件，其他开新会话的轮次也会得到提示。每轮之后 Wing 自己加一行 `## <日期> · Wing · <这一轮> · <结果>`，所以即使 Agent 忘了写，日志也存在，也记下了发生的事。超过 40 KB 时，Wing 保留开头（标题和 `## The game`）和最近的记录，并用一行说明删掉了多少条较早的记录。
- **图片。** 风格图只随每个会话的第一个请求发送，不再每次请求都发；试玩截图仍随试玩之后的那一轮发送。
- **崩溃的里程碑。** Agent 以错误退出、且不是因为没有登录时，回答里带 `crashed`。这个里程碑会在一个新会话里再做一次，请求会说明之前有个会话开始过这一步，要它先读日志和文件。仍然失败的里程碑连同原因被记下，搭建接着做下一个。回复在 ✅ 和 ⏭ 之外用 ❌ 标出它，并在"没有完成的步骤"里写明原因；它也是创作者接下来可以要求搭建的一步。不开分段会话时，某一步失败仍像以前一样结束搭建。

### Agent 启动的进程

Agent 运行的命令可能留下仍在运行的程序：游戏的服务器、监视程序、浏览器、沙箱的执行进程。一个 Agent 启动的舞台服务器比 Agent 活得更久，占住了游戏文件夹，Wing 无法把游戏移到位；还留下了六个 Codex 的 `codex-command-runner` 进程。现在 Agent 启动的一切都属于它的这一轮（`server/agent-processes.mjs`）：

- **Windows。** Agent 在一个作业对象（job object）里运行，作业关闭时其中的所有进程都会结束（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`）。Agent 启动的进程会加入这个作业，这些进程再启动的进程也一样，不论它们怎样脱离。Node 没有作业对象的接口，Wing 也不带原生模块，所以 Wing 用 Windows PowerShell 5.1 自带的 C# 编译器（`Add-Type -OutputType ConsoleApplication`）编译一个很小的辅助程序，只编译一次，按源码的摘要命名，放在临时文件夹里；每次运行先检查它一次，它必须原样传回退出码。辅助程序在一个新作业里以挂起状态启动 Agent，原样传递标准输入输出和命令行，等 Agent 结束后结束作业，并以 Agent 的退出码退出。启动它的 Wing 不在了时，它也会结束作业。编译约需一秒；通过辅助程序启动 Agent 多花约 70 毫秒。用真实的 `codex.exe`（提升权限的沙箱）试过：它的 `codex-command-runner` 和它用 `Start-Process` 启动的 PowerShell 都在作业里，命令照常运行，这个 PowerShell 随这一轮结束。辅助程序无法编译或不允许运行时，Agent 像以前一样不在作业里运行。
- **借给 Agent 的浏览器。** Agent 要在浏览器里检查自己的成果，而在 Codex 的 unelevated Windows 沙箱里，任何浏览器都启动不了：Chromium 的进程之间靠命名管道通信，沙箱的受限令牌被拒绝使用命名管道，所以 Chrome、Edge 和 Playwright 的无头浏览器都在第一个管道处结束（`mojo/public/cpp/platform/platform_channel.cc`，“Check failed: 拒绝访问”），以断点异常（0x80000003）退出。2026 年 12 月 8 日，39 个 Agent 会话里有 19 个遇到这种情况，四小时里在创作者桌面上留下 48 个错误框；而 12 月 7 日在 Codex 的 elevated 沙箱里，Agent 用了上千次浏览器，一次也没有失败。现在 Wing 在每次构建时自己在沙箱外启动浏览器（`server/agent-browser.mjs`）：用本机安装的 Edge 或 Chrome，无头且静音，在同一台电脑前的创作者看不到也听不到它，用临时文件夹里自己的配置目录，只在 127.0.0.1 上开放 Chrome DevTools Protocol，端口由浏览器自选。它除了 `localhost` 不解析任何域名（`--host-resolver-rules`），这样不会把 Agent 带到沙箱不让它访问的网络上；在 Linux 上它不启用 Chrome 自带的沙箱，与 Playwright 启动 Wing 试玩时一样，因为禁止非特权用户命名空间的执行机会让那个沙箱启动不了。Wing 把地址、游戏在舞台上的页面和 Wing 自带 Playwright 的文件夹写进 `.wing/studio/browser.json`，任务说明让 Agent 连接这个浏览器（`chromium.connectOverCDP`），不要自己启动浏览器。Claude Code 和通过 API 使用的模型不能运行程序，它们的任务说明改为告知：每一轮之后由 Wing 试玩游戏，并把画面发给它们。在这个沙箱里运行的 Playwright 连上后画出了 WebGL2，并在游戏文件夹里存下了截图。浏览器约 0.4 秒启动。它随构建结束：先通过协议请它关闭（`Browser.close`），没有关闭的进程按配置目录的名字结束；机器上没有浏览器时，构建照常进行，不借浏览器。
- **随时看一个模型。** Agent 用代码建模型时，过去只能在一轮试玩之后，从 Wing 画的设定图里看到它，一轮一次，而且很小。制作或修改 3D 游戏时，Wing 借给它一个模型预览台（`server/model-look.mjs`），在制作的任何阶段查看游戏里一个模块导出的模型：建模工具的一种模型、一个对象、一个几何体，或者返回它们的函数。
  - **得到什么。** 一张 JPEG，长边最多 960 像素，最多六个带标注的视角，可以按灯光、白模、部件分色或剪影来画；可以画整个模型、一个部件，或动作里某一刻的姿势。`zoom` 最多可以放大到八倍、缩小到四分之一，`at` 让画面对准模型上的任意一点；画面里看不到模型时，会明确告诉 Agent。随图给出尺寸、三角形、绘制次数、材质和构建用时，各部件的三角形，贴图的数量、尺寸和占用的显存，Wing 模型检查的结果，悬空的碎块，以及薄得立不住的表面。检查用的是模型所在槽位的三角形预算：和试玩之后一样按名称查找，也可以由槽位的 `source` 找到。有两件事不一定是问题，所以一次制作中只说一遍，明显变大之后才再说：表面有多少过薄，以及模型每次开局要花一秒以上来构建；后者还会指出时间主要花在游戏的哪个函数里。模块编译不过或运行出错时，直接给出它自己的文件和行号。`export` 把模型写成 `assets/` 里的 `.glb`，并说明文件里装不下什么。
  - **怎么用。** Codex 运行 `node .wing/studio/look.mjs src/models/knight.ts --views front,left`；Claude Code 没有命令行，有一个工具 `look_at_model`；通过 API 使用的模型有动作 `look`。美术说明只告诉每个 Agent 它自己的用法（`artSection`）。脚本和工具都把请求写成 `.wing/studio/look/` 下的文件，再等待回答，所以在各种 Agent 的沙箱里都能用。Wing 把请求当作不可信的输入：路径不能离开游戏的文件夹，也不能经由链接通到外面。每一轮有 24 张图，用完之后仍然给出数字。
  - **在哪里运行。** 模块是没有人读过的代码，所以在无界面浏览器的页面里运行；这个页面只能加载游戏所固定的引擎版本、预览台自己的文件和游戏的 `assets/`，别的都不行，无论用网页的哪种办法，也访问不到 Wing 在本机的地址。不会结束的模块在 20 秒后被停下，并告诉 Agent 它停在哪一行，之后仍可继续查看。电脑慢或正忙时，到时仍在工作的模块可以继续，直到用满 20 秒处理器时间，最长一分钟。到最后还在运行的是模块自己的代码时，Agent 会知道停在哪一行；只剩浏览器在忙时，它读到的是电脑慢，而不是模块卡住了。图片没来得及画完的模型，仍然给出数字。浏览器在第一次查看时启动，随这次制作一起关闭。本机没有浏览器时，模块仍会编译，并明确告诉 Agent 无法显示。
  - **要多久。** 在一台带显卡的 Windows 11 机器上，用建模工具做的 18,000 个三角形的模型，第一次查看用 2.7 秒（包含启动浏览器），之后每次 1.1 秒，其中一半用来找从哪一面都看不到的部件。两个同样大小、只用引擎制作的模型，自身构建就要 1.1 秒和 2.2 秒，每次查看用 1.6 秒和 2.7 秒。模型检查最多占用页面剩余时间的一半，因为在没有显卡的机器上，几个大模型就会用光全部时间；来不及检查的部分会明确告诉 Agent。
- **可选的主角打磨。** 默认关闭。在「AI 模型中心」选一轮或两轮后，额外的模型调用会消耗账号额度。已有设置继续生效。搭建整个游戏的 Agent 给主角的时间和给其他模块的一样多，还自己评判自己的截图。新的 3D 游戏搭完最后一个里程碑之后，或者修改搭建了里程碑之后，在检查和试玩之前，会有一两个模型得到专门的一轮（`server/model-heroes.mjs`）：角色为 `hero` 的槽位；没有时，选设计的第一个画面提到的人物里预算最大的。修改只打磨它改过模块的主角；由文件显示的槽位不参与。
  - **一轮做什么。** Wing 从显示这个槽位的调用找到制作模型的模块，在预览台上从四个方向拍照，一张带材质，一张是素模。评审在一个新会话里工作，它的文件夹里只有这些照片和风格图，最多列出八处看得见的毛病。照片拍到的明显是别的模型（比如主角的武器）时，评审会指出来，Wing 就换成调用里提到的下一个模型。游戏用设定图上色的主角只评判造型，因为预览台拍到的是上色之前的样子。负责搭建的 Agent 用一轮 `build` 阶段的工作修改，然后 Wing 再拍一次。最多两轮。
  - **留下更好的一版。** 新稿无法显示或外观完全没变时，Wing 会保留原稿。如果原稿完成了造型检查，新稿也必须查完，且问题数不能增加。成本方面的建议不计入问题数。两稿都没查完时，仍可按照片评判。新稿的三角形数如果比原稿更多且超过预算的两倍，Wing 也会保留原稿。原本就超出这一上限的模型可以分步降低三角形数。其余情况由评审比较两个版本，评审不知道哪个更新，先看哪一个由照片的摘要决定。只有评审明确选中新稿才会替换。平局、意见不明或没有回答时保留原稿，结束该模型的打磨。
  - **不动别的东西。** 每一轮之前 Wing 先复制整个游戏。这一轮只能修改仅由这个模型使用的模块，以及只被它导入的新模块；模型写在场景模块里时，只能修改这一个模块。其他文件都会改回原样，并告诉 Agent 和创作者改回了哪些。没有胜出的版本整个退回；Wing 在一轮中途被关闭时，接着制作之前也会先退回这一轮。恢复前，Wing 按当前轮次校验副本。若未能完整写回，构建会停止并保留副本，以便恢复。由文件加载的主角会提示跳过原因。接管中断的构建时不额外启动打磨。
  - **时间和选择。** 从开始算起 45 分钟之后不再开始新的一轮，评审者每次最多用 20 分钟。停止制作也就停止了打磨；在「AI 模型中心」把“主角模型打磨”关掉，手上这一轮结束就不再继续。没有浏览器时跳过，只说明一句。通过 API 调用的模型能看图时也参与：它可以评判这些照片，但仍然不评审整个游戏。结果里保留了挑出的毛病和每次的取舍（`heroes`），回复以“主角模型”概括。
- **错误框。** 作业里的程序崩溃时，不能停下来等创作者处理。作业已经告诉 Windows 直接结束这样的程序、不要询问（`JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION`），但 Codex unelevated 沙箱里的程序不遵守这一设置：错误框照样出现在桌面上，程序一直等到有人按下“确定”。现在 Agent 运行期间，辅助程序每秒查看四次有没有这样的错误框（属于 `csrss.exe` 的对话框，标题以程序的文件名开头）；框里点名的程序在它的作业里时，就按下“确定”（没有就按“中止”，再没有就按“取消”：只有“中止、重试、忽略”的框不能当作窗口关闭）。作业里弹出的错误框和这个沙箱里的崩溃，都在出现后约 0.06 秒内被处理掉。
- **其他系统。** Agent 带领自己的进程组（`detached`），进程组随这一轮结束：先请求结束，稍后强制结束。自己另开会话（session）的程序会离开这个进程组，不受约束。Wing 退出时，仍在运行的进程组都会结束。在终端里按一次 Ctrl-C，而 Wing 回答“请先保存窗口中的草稿并等待工作完成，然后再退出。”并继续运行时，正在工作的 Agent 也继续工作，以前会被这一下结束。Wing 里没有别的代码接手这类信号时，进程组随它结束。
- **一轮的结束。** 以前一轮要等 Agent 的输出关闭才算结束，而 Agent 留下的程序可能一直占着输出。现在 Agent 退出后，Wing 最多再用三秒读完它写的内容（`AGENT_EXIT_GRACE_MS`），不论管道是否还被占着，这一轮都会结束。停止构建或一轮超时，会结束 Agent 的进程树，连同它的作业或进程组。
- **读取回答。** 不论读取回答时遇到什么问题，这一轮都会结束。一个 600 MB 的 Codex 日志超出了字符串能容纳的长度：为了读出这一轮用的模型而整份读取它时，在结束这一轮的处理函数里抛出了异常，而这时这一轮的计时已经停了，一次搭建为一轮早已完成的工作等了三个小时。现在日志从末尾读起，每次读 1 MB。

### 无人值守的构建

一整款游戏要无人值守地搭建好几个小时。2026 年 12 月 7 日，结束 Agent 一轮的处理函数里抛出一个异常后，一次构建保持"进行中"整整三个小时：Wing 的崩溃防护记下了异常就继续运行，没有任何东西结束这次构建。当晚稍后，Codex 的 Windows 沙箱坏了（"setup helper exited with status Some(1)"）；从那以后，Codex 每一轮都回答"本机工作区启动失败 / 无法打开工程"，不改任何文件，而搭建步骤的一轮不论改没改东西都算完成，所以构建以一个个空的步骤"完成"。Wing 重启后构建就丢了，有两次是手工把做完的工作区文件夹救回来的；会话记录因为截图涨到 130 至 577 MB；失败只写着"运行失败（退出码 3221225477）"，原因要到 `~/.codex/.sandbox` 下的日志里去找。现在 Wing 让这样的构建继续走下去，或者明明白白地结束或暂停它（`server/build-jobs.mjs`、`server/agent-environment.mjs`、`server/game-studio.mjs`）：

- **不再悄悄卡住。** 构建工作时没有被任何代码捕获的错误（`uncaughtException`、`unhandledRejection`）带着它所在的构建（`AsyncLocalStorage`），崩溃防护会以这个错误结束那次构建（`failCurrentBuild`，状态 `failed`），构建面板和 `builds.json` 里都能看到，请求立即以 500 `BUILD_FAILED` 作答。不在任何构建里的错误仍像以前一样只记下来。每次构建都有心跳：每条进度、Agent 的每次输出、游戏文件夹里的每次变化（递归的 `fs.watch`，移动文件夹之前先停掉）。Wing 每 30 秒看一次所有构建：进行中的构建超过卡住判定的时间（`studioStallMinutes`，默认 20 分钟，0 表示不检测）没有心跳，就结束它的 Agent 这一轮，连同 Agent 的进程树和作业对象，这一轮以 `stalled` 作答；之后构建再有一个卡住判定的时间来恢复动静，仍然不动、而且是 Wing 自己的工作在等待（没有进行中的一轮）的构建，以 `stalled` 结束，请求以 500 `BUILD_STALLED` 作答，工作区文件夹保留下来以便继续。工作室里其他每一处等待都有期限（`STUDIO_DEADLINES`）：试玩（10 分钟，跳过这一轮）、引擎检查（10 分钟，记为没有检查）、规则测试（10 分钟），以及作为兜底的一轮 Agent 或一次评审（2 小时），它们各自原有的期限照旧。
- **什么都没改的一轮。** 搭建步骤、搭建或修正的一轮如果没有改动游戏的文件（`workFingerprint` 和 `plan.json`），就以"AI 没有改动任何文件"和 Agent 的回答记为失败（`judgeTurn`）：这一步不算搭建好，修正的循环就此结束。试玩之后的一轮可以回答 DONE，不搭建步骤的修改可以不改文件，新游戏的第一轮仍按它写了什么来读。
- **运行环境出错。** Agent 失败时说的话，以及什么都没改的回答，会被读出是不是机器或账户的问题（`environmentCause`）：Codex 的沙箱（`setup helper exited with status`、`orchestrator_helper_exit_nonzero`、`sandbox failed`）、打不开或启动不了工作区、没有登录、额度用完、限流、网络和磁盘已满。这样的一轮带着 `environment`（原因）和一段中文说明作答，说清发生了什么、该怎么办（`environmentMessage`）；它不算崩溃，也不按崩溃重试。栈溢出算崩溃，说明会写出它通常的来由（会话太大）和 Wing 会怎么做；卡住的一轮会写明多久没有动静。
- **检查运行环境。** 在工作室开始构建或修改之前，以及暂停的构建继续之前，Wing 不调用模型就检查 Codex 的沙箱（`preflightCodexSandbox`）：在 `.wing/studio/sandbox-probe/` 里通过作业辅助程序运行 `codex sandbox [-c windows.sandbox="<mode>"] -P :workspace -C <文件夹> -- cmd /d /c mkdir wing-sandbox-ok`（其他系统上只用 `mkdir`），限时 45 秒。沙箱失败或者进不了这个文件夹，构建立即带着说明结束，不运行任何一轮；无法这样询问的 Codex（较旧的版本、检查超时）交给之后的各轮去判断。构建进行中，因运行环境失败的一轮会再试一次，除非检查发现环境确实坏了；连续第二次失败，或者检查失败，构建就暂停（`paused`，`pauseBuild`），并写明原因和处理办法。构建面板显示这段说明和「继续这次制作」按钮；`POST /api/builds/:id/resume` 的作用相同。继续时 Wing 先再检查一次环境，环境仍然坏着就再次暂停，否则重做那一轮；暂停时被停止的构建就此停止。暂停的构建仍占着它的项目，也不会被判为卡住。构建的第一轮不重试，以便由另一个 Agent 来写这个游戏。
- **Codex 沙箱模式。** 「AI 模型中心」的「Codex 沙箱模式」（`codexSandbox`）可选 `auto`（Wing 不传任何参数，Codex 按它自己的 `config.toml`）、`unelevated` 和 `elevated`。在 Windows 上，只要不是 `auto`，Wing 启动的每个 `codex exec` 以及沙箱检查都会带上 `-c windows.sandbox="<mode>"`；Wing 从不改写 Codex 自己的配置。在沙箱坏掉的那台电脑上，Codex 桌面应用的沙箱服务配置好的设置是无界面的 `codex exec` 无法达到的：elevated 的检查立即以 `setup helper exited with status Some(1)` 失败，改成 `unelevated` 立即可用。沙箱失败的说明会建议改成 `unelevated`，并说明代价：隔离较弱，不使用单独的沙箱账户，也不用防火墙阻断网络。
- **继续一次构建。** 构建会记下它的工作在哪里（`noteCheckpoint`）：新游戏记下工作区文件夹、描述和选择、计划的步骤和已经做好的步骤；修改记下它的副本。Wing 启动时，`builds.json` 里还标着进行中的构建改为 `interrupted`；修改的副本被删除，构建说明游戏保持修改前的样子。被中断、卡住或失败的新游戏构建，如果它的文件夹还在，计划也在（文件夹里的 `plan.json`，或者 Wing 最后存下的那份），就是 `resumable`，清理遗留文件夹时也会保留它。在构建面板里点「继续这次制作」（点子的构建留下了做好的步骤时，新建窗口里也有），或者调用 `POST /api/builds/:id/resume`，会开始一次新构建。计划用 Wing 最后存下的那份，已经做好的步骤标为完成（`adoptStudioFolder`）。读不出的数据文件另存到 `.wing/unread/`，搭下一步时 AI 照着补回来，补好以后 Wing 清掉坏的那份。接着查一遍引擎接口，跑一遍规则测试。游戏用的是这个文件夹的一份复制，上次没停干净的 AI 写不进来；挂载游戏的还是完成的构建用的那段代码（`mountGame`），从这时起，游戏就是创作者的了。这次构建原本要搭建、还没搭好的步骤，接着像「继续搭建」那样一次修改搭建一步（`resumeStudioBuild`）；哪一步没做成，游戏就留在前面做好的样子。一次构建只能被接管一次（之后返回 409 `BUILD_NOT_RESUMABLE`）；如果接着做的这次还没建成游戏就又断了，原来那次还能再接。新游戏做好几步以后才失败的，不会换一个 AI 从头再做：文件夹留着，创作者可以这样接着做。
- **恢复制作的回执。** 面板接管中断的新游戏制作时发送 `x-wing-projection: receipt`。保存项目快照后，Wing 广播 `project-created`，只返回 `buildId`、`resumedFrom` 和 `projectId`。不带该请求头的调用方仍会收到完整项目、工程包和目录。暂停中的构建和错误响应保持原有行为。
- **会话大小。** 每一轮的回答带着它的会话记录的大小（`sessionBytes`：Codex 是 `sessions/` 下的 `rollout-…-<thread>.jsonl`，Claude Code 是 `projects/` 下的 `<session>.jsonl`）；构建面板显示最近一次的大小（会话记录），结果里列出每一轮的大小（`sessionLogs`）。要接着用的会话记录超过 200 MB（`STUDIO_SESSION_MAX_BYTES`）时，下一轮不论是否开了分段会话都改用新会话，通过开发日志交接，进度里也会说明；没开分段会话时，Wing 这时才开始写开发日志，先写下目前已经做好的部分。发给 Agent 的图片会先缩小（`pictureForAgent`）：超过 64 KB 或 960 像素的 PNG 转成长边不超过 960 像素、质量 80 的 JPEG（`server/jpeg-encoder.mjs`，Wing 自己的基线编码器），放在 `.wing/studio/agent-pictures/` 下；创作者的图片和游戏留作商店截图的画面保持原样。

### 骨架

一步步长成的游戏，从第一个里程碑起就需要能容纳整个游戏的结构；单独写出的第一个场景，会被后面的里程碑重写。所以工作区里的新游戏从这类游戏的骨架（`server/skeletons/`）或一个空白骨架开始，并按舞台尺寸调整：

| 骨架 | 游戏类型 | 包含什么 |
| --- | --- | --- |
| `strategy` | 策略 | 数据表里的势力、地区和武将；按回合进行的地图、战斗和结局；按与玩家相同的规则行动的对手（`ai.ts`）。 |
| `management` | 经营、放置 | 天数、金钱、库存和升级；准备、有顾客上门的店铺、每天的结算和结局。 |
| `adventure` | 角色扮演、剧情、探索 | 主角、地点、敌人和任务；可以行走的世界、战斗和结局。 |
| `tabletop` | 棋牌桌游 | 数据表里的座位和花色；一桌四个座位，玩家点手里的牌，中间有牌堆和牌墙，三位电脑牌友各有风格（谨慎、急进、收集同色），一局一局计分，最后排名并记战绩。占位玩法是同色或同点出牌，自动试玩时玩家那一家会比较手里的牌再出，不是见一张出一张；麻将或扑克把自己的规则写进 `rules.ts`。 |
| `deduction` | 推理断案 | 数据表里的案件，每案有摆在现场的线索和卷宗里的空；查看线索会把词收进词囊，有的线索还写着一句话，能排除某个空里的某个词；空只能填同色的词，填满一页才能核验，核验不说错在哪里，提示分三级、从不给答案，结案后打开下一案。自动试玩按线索能排除什么、每次核验说了什么来推，不读答案。 |
| `cardbattle` | 卡牌对战、卡组构筑 | 数据表里的卡牌、敌人和起手牌组；每回合从牌组摸一手牌，用能量打出攻击、格挡、摸牌；敌人的下一步行动先亮出来，回合结束时执行；赢下一场战斗后从三张牌里选一张加入牌组；所有战斗都赢下或生命耗尽，一局结束。此前一款卡牌对战加三消的游戏从 `tabletop` 的牌桌开始，只能把它拆掉。 |
| `romance` | 恋爱养成（约会、乙女、galgame） | 数据表里的人物、她们的章节、日程活动和礼物；每天分四段，每段用来做一项活动（提升属性或挣钱），或去她此刻所在的地方和她说话；好感够了，对话会讲到她的下一章，最后选择靠多近，她可能喜欢也可能不喜欢，还可以送礼物；最后一天之后是星空祭，玩家向最熟悉的人告白。自动试玩会从她的反应里学会她喜欢的方式。此前一款校园恋爱游戏被读成叙事和角色扮演，从带战斗的大地图开始。 |
| `survivors` | 割草、幸存者类肉鸽 | 数据表里的兵器和波次；放在图片槽位里的主角，用键盘、手指或鼠标移动，要撑过每一波的时间，敌人从画面外涌进来围上；兵器自动出手（射向最近敌人的飞弹、绕身旋转的兵器、震伤身边所有敌人的冲击）；击退的敌人掉下珍珠，主角靠近时会被吸过来；波与波之间进集市，再买一件已有的兵器就升一级，也可以花钱换一批货。同时在场的敌人数量受 `maxFoes` 限制。自动试玩会避开敌人，并从敌人之间穿过去拾珍珠。此前演示库里的一款割草游戏从 `strategy` 的回合制地图开始。 |
| `levels` | 其他类型的 2D 游戏 | 用图块地图画出的关卡，包括墙、玩家、可拾取物、危险、敌人和终点。 |
| `open` | 没说出类型的 2D 游戏，或读题时选了空白起点的 | 只有游戏的架子，没有任何一类玩法：标题、一屏玩法、带战绩的结果和再来一次，“继续”、暂停、设置和两种语言都有。占位玩法是在时间内点圆圈把进度条加满。 |
| `strategy3d` | 3D 策略 | `strategy` 的状态、数据表、规则和 AI，放在一片 3D 大地上：每个地区是 `city` 这一类里的一座城（`'city-' + id`），用建模工具建成，插着主人颜色的旗帜，有道路，相机俯瞰大地；选中的城显示在面板里，画了头像时附上守将的头像；战斗是两支由 `soldier` 替身组成的军队，阵亡的士兵会被移除。 |
| `action3d` | 其他所有 3D 游戏 | 一波波的竞技场、放在模型槽位里的主角、敌人和结局。 |
| `driving3d` | 3D 驾驶、竞速 | 数据表里的赛道关口和障碍，画成一条路；放在模型槽位里的车，有油门、刹车和转向，离开路面时只能开到三分之一的速度，撞上障碍会减速；按顺序穿过关口，一圈又一圈，有时间限制，记下最好成绩；相机跟在车后并随车转向（`follow` 的 `turn`）。自动试玩朝下一个关口开，绕开前方的障碍，急转弯前刹车。此前演示库里的一款 3D 车队越野游戏从 `action3d` 的竞技场开始。 |
| `shooter3d` | 3D 射击、第一人称 | 数据表里的目标点、掩体、敌人种类和波次；相机就是玩家的眼睛（先 `game.follow()` 不跟任何东西，再每帧设置 `game.camera` 的位置并用 `lookAt` 转向）；鼠标锁定或拖动来看；在箱子之间移动；弹匣和换弹；子弹打中视线上最近的敌人；敌人放在 `foe` 槽位里，在前方目标附近成波出现并还击；每个目标要守到完成，然后去撤离点。自动试玩以玩家的转身速度转向敌人，瞄准后才开火。此前演示库里的一款第一人称射击游戏拿到的是 `strategy3d` 的六角地图，否则也只会从 `action3d` 的第三人称竞技场开始。 |

每个骨架都能直接运行。`src/main.ts` 只加载一次数据表，注册各个场景并从标题画面开始；状态和它的 `report()` 在 `state.ts` 中，默认数据表在 `data.ts` 中，与画面分开的规则在 `rules.ts` 中，`autoplay.ts` 负责自动游玩。以移动为主的两副骨架 `levels` 和 `survivors`，东西怎么走、怎么撞、怎么受伤也写在规则里（`rules.ts` 的 `step`、`wave.ts` 的 `stepWave`）：场景只读输入、让规则推进这一刻、把结果画出来。所以规则测试不用画面就能玩完整局，一次用自动试玩的 `steer` 认真玩，一次用偷懒的玩法；`tests/skeleton-movement.test.mjs` 检查这两种玩法。骨架按描述的主要游戏类型选择（`skeletonFor`），项目把它记为 `skeleton`；排在后面、只由一个顺带的词读出的类型不参与选择。每副骨架的 `skeleton.json` 写明它带着什么（`holds`），读题写说明的 AI 据此挑起点：优先用它为这个维度选的骨架；平面游戏和哪一副都不像时，用空白的 `open`。看不出类型的 2D 游戏从 `open` 开始：以前一款点着玩的小玩具和一款桌面宠物都从平台跳跃骨架起步，一直带着它的跳跃。描述里排除的东西也不算类型：“没有敌人的塔防”是塔防，“不要塔防”不是。此前一款敌人是虾兵蟹将的割草游戏和一款敌人是步枪兵的第一人称射击游戏，因为一个“兵”字，分别拿到了 `strategy` 的回合制地图和 `strategy3d` 的六角地图：它们是这两款游戏的类型里第一个有骨架的。任务中的"The skeleton"一节说明每个文件的用途，并要求 Agent 在骨架上把游戏做大；骨架里有一半以上用不上时，先把用不上的清掉再动手。没有骨架的游戏从单个 `src/main.ts` 开始。在有 `strategy3d` 之前，所有 3D 策略游戏都从 `action3d` 的竞技场开始，地图、回合和 AI 全部从头重写。有一项测试按引擎的类型声明检查每个骨架，并逐一试玩。`tests/skeleton-choices.test.mjs` 用固定种子比较 `tabletop` 和 `deduction` 的认真打法与偷懒打法，并不开浏览器各玩一遍到结局。场景要等它的 setup 运行过才会更新：`wing.scenes.goto` 会为新场景重启游戏，而同一帧里的第二次切换会并入第一次的重启，这次重启只布置了第一个场景。桌游骨架的牌桌转到结算画面时，自动试玩在同一帧里又去了下一局；在较慢的 Ubuntu 运行器上，牌桌在做出它的文字之前就被更新了。现在这样的场景会单独再重启一次来布置；从不调用 `wing.scenes.start` 的游戏照旧更新。切换场景时，被这次切换结束的实体和图片槽位（`wing.slot2d`）也会被忘掉，每帧不再去动已经结束的图片槽位：此前一款割草游戏转到集市画面后，运行时还在调整上一个画面里主角的朝向，而主角的精灵已经被切换结束，游戏因此以 `OBJECT_DISPOSED` 停下；一款带人物肖像的麻将游戏也出过同样的错。

### 游戏自己玩

截图只能说明游戏画出来了，说明不了它的系统能不能运转。截图之后，试玩以 `?autoplay=1` 再次打开游戏。这时 `wing.autoplay` 为真，游戏的 `src/autoplay.ts` 以三倍速度替玩家玩：移动、拾取、战斗、结束回合。Wing 每半秒读取一次游戏通过 `wing.state` 报告的状态，最多 20 秒（`studioAutoplaySeconds`，0 到 60；0 表示跳过），直到报告说游戏已经结束（`outcome` 为 `won` 或 `lost`、出现 `winner`，或进入 `end` 场景）或时间用完，然后再截第四张图。游戏已经结束时，这张图会等画面稳定下来再截：最多等一秒半，直到相隔五分之一秒的两张图完全相同。一个麻将游戏的结束画面打开时会闪一下，此前最后一张图正好截在闪光里，整张都是暗的。游戏结束之后，Wing 还会再读四秒（`AFTER_END_MS`）；游戏报告 `phase: 'results'`（`resultsPhase`，任务说明给结算或局后画面约定的写法）期间，最多读到十秒（`RESULTS_MS`）。一个肉鸽游戏在结算画面上购买永久升级，自动试玩在分出胜负时就停下，从没看到 `permanentRanks` 变化，直到它的 Agent 把一次购买挪进了对局。第四张图仍是结局刚出现时的样子，胜负取最后一次报告的结局。游戏报告在状态某一部分里面的数值，比如按数据表的行保存状态的游戏报告的 `{ resources: { gold: 5 } }`，会按路径读取（`nested`，`nestedState`）：检查 `resources.gold`，或者只有一条路径以 `gold` 结尾时检查 `gold`，都能找到它。策略骨架的自动试玩每回合进攻一次，并在战斗画面上打这一仗，此前它从没显示过战斗画面。它还会在游戏头三个画面第一次出现时各截一张（按游戏报告的 `scene`，或 `wing.scenes.current`），列出用 `wing.scenes` 注册了却从没出现过的画面，并在帧率掉到 30 以下时说明。帧率按页面自己的帧数对照真实时间来数，因为游戏自己的帧率按加速后的游戏时间计算；截图后一秒内的帧率不计；自动试玩在读到帧率之前就结束时，结束后再补读一次。此前自动试玩只截到结局画面，策略游戏的大多数画面从没被看到过。游戏很长时，自动试玩要加速，而不是把游戏改短来赶时间：曾有 Agent 为了让自动试玩能走完，把一个餐馆游戏砍到只剩三天。自动试玩要像一个公平的玩家那样玩：遵守玩家的规则和限制，也会犯玩家会犯的错，这样才看得出游戏对玩家的要求。如果它赢了，而检查期望下降的数值却从没下降过，Wing 会告诉 Agent：自动试玩可能玩得比玩家还好，或者游戏要求太低。此前一个塔防游戏的自动试玩守住了十二波，一条命都没丢。

`plan.json` 中的系统可以写明 `check`：游戏报告的某个数值，以及游戏进行时它应当怎样变化：`increases`（增加）、`decreases`（减少）或 `changes`（变化）。`checkSystems` 拿看到的数值与之对照。Agent 会收到每个数值的变化、游戏是否结束，以及每项检查的 ✅ 或 ❌，并修正没有动起来的部分；给创作者的回复也用一行说明同样的结果。所有里程碑搭建完之前，没有任何已搭建的里程碑提到的系统不作评判（`laterSystems`）；创作者在路线图上跳过某一步时，只有那一步提到的系统会从计划里去掉：它显示为 ⏳，Agent 也会知道它之后才做；此前只做了核心的游戏，会被告知所有后续系统都失败了。已搭建的里程碑指这次运行做完的那些；修改游戏时，指项目记为已搭建的那些，加上这次修改要搭建的那一个。

### 可以上线

此前 Wing 做出的游戏系统都在运转，周围却什么都没有：没有设置，只有一种语言，没有存档，没有制作人员，也没有教新玩家怎么玩。创作者想发布，得先自己搭起这一层外壳。现在每个游戏都建立在运行时提供的一层基础上（`public/runtime/wing-sdk.mjs` 的 `createWingShell`）。它由引擎自己的组件拼成：工具包里的 `createSaveStore` 和 `browserSaveStorage`、`game.show`、`game.pause`，因此引擎能运行的地方它都能运行，小游戏也一样：

- **文字。** `wing.text('wave', { n: 3 })` 按所选语言读取 tables.json 的 `strings` 表，每行是 `{ id, zh, en }`。表里没有的键会原样显示键名；某一行缺少所选语言时，显示游戏的首要语言（wing.game.json 的 `language`，除非写明英文，否则是中文）。这两种情况都会报告出来。页面地址加上 `?lang=` 可以为试玩指定语言。
- **设置。** `wing.settings` 保存音乐、音效和语音音量、语言以及 `calm`（`game.reducedMotion`），按项目保存，并作用于游戏以及 Wing 自己的音乐、音效和语音槽位；这些槽位此前一直以固定音量播放。`open()` 在游戏上方打开设置，游戏会等它关闭。改了语言，当前画面会重新搭建。
- **存档。** `wing.progress` 把存档放在各个槽位里，每个槽位都是带版本的存储：`configure({ version, defaults, migrations })` 让旧存档在读取时升级到当前版本；读不出的存档会另外保留，不会丢失。`latest()` 供“继续”按钮使用。
- **暂停。** 在没有注册为 `pause: false` 的画面上，按 Esc 或手柄的 Start 键会打开暂停菜单：继续、设置、游戏自己的 `items`，以及确认后回到第一个画面。`wingPlay` 的 `pauseButton: true` 会为手机在画面上放一个暂停按钮。导出的游戏在页面隐藏或失去焦点时会自动暂停；Wing 里的舞台不会，因为创作者会一直在它周围点来点去。这个键先交给当前画面通过 `wing.pause.back(handler)` 登记的处理函数：处理函数关掉游戏自己的东西（一张单子、一幅地图）并返回 true，只有都返回 false 时才打开菜单。顿帧期间或 `timeScale` 为 0 时，引擎不调用 update，并在一帧结束时忘掉这一帧的按键，而 Wing 原先在游戏的 update 里读这两个键：这时按下的键就丢了，Echoes Beneath the Ice 只好在对决的慢动作招架期间自己在页面上监听 Esc。现在 Wing 在每一帧结束时（`play` 的 `afterFrame`）再读一次：在没有运行游戏 update 的帧里，没有被视图接走的 Esc 或刚按下的 Start 会交给 `pause.back` 处理函数或打开菜单，只开一次；游戏暂停期间或画面正在布置时则不会。问题框、对白框或游戏自己的模态 `game.show` 视图打开时，菜单不会盖上去，这个键归它们：此前 Lamplit Verse 每打开一张单子都要关掉暂停菜单，因为在单子上按 Esc 会把菜单开在它上面。标为 `leave: true` 的菜单项是游戏自己回到标题的方式，会顺带存档，它取代 Wing 自带的“回到标题”（后者不存档就离开）：此前好几个模板两个都显示。模态视图（例如这个菜单）打开期间，引擎会隐藏游戏的触控摇杆和按键，并让它们不接收触摸（见[画面的生命周期](#画面的生命周期)）。
- **首页。** 注册了 `front` 的画面，底部会加上“设置”和“制作人员”；有存档、并且 `front.resume` 说明了怎样回到游戏时，还会加上“继续”。每个骨架的标题页都是首页，标题页和结局页都不会暂停。`wing.credits()` 显示 `credits` 表、美术的制作者和引擎，标题是游戏在当前语言下的名字。舞台的启动数据带有游戏的名字、它在两种语言下的名字（来自 `release.json`，或字符串表的 `title` 行）、首要语言和美术的制作者（`bootMeta`），三种导出也都带有。此前英文的制作人员画面显示的是中文标题。
- **放得下的文字。** Wing 的暂停菜单、设置和制作人员面板，无论哪种语言、游戏用什么字体，文字都放得下。每段文字都按引擎绘制的样子量过：设置里标签那一列与最长的标签一样宽，部件里放不下的文字缩小字号；制作人员的某一行（角色加名字）放不下卡片时，每个角色都以较小、较暗的字放在名字上方，一行放不下的名字接到下一行。卡片都不比屏幕宽。此前在英文下，“Sound effects”会跑到音量的减号按钮下面，制作人员的一行会超出卡片。自己排版这些面板的游戏拿到的是同样的部件：卡片更宽的游戏可以把角色和名字重新放回一行。
- **按玩家的语言显示制作人员。** `credits` 表的一行可以在自己的文字旁边带上各语言的文字：`roleEn` 和 `nameEn`，`roleZh` 和 `nameZh`。制作人员面板按玩家选的语言显示这一行；某一行没有这种语言的文字时，显示 `role` 和 `name`。之前 Wing 只读 `role` 和 `name`，所以在 `roleEn` 里写了英文的模板，英文界面里仍显示中文，另有三个模板把两种语言各写成一行，两种语言下都同时显示。

任务说明的“基础”一节要求从第一个里程碑起就用上这些。`server/commercial-readiness.mjs` 检查游戏的十八项：双语（`strings` 表齐全，写死在画面代码里的文字很少，舞台没有要过缺失的键，切到英文后画面上不再有中文）、首页、能用手指玩和暂停、存档能继续、制作人员、新手提示、音乐、音效、手感、低端手机流畅、界面层次清楚、规则测试、数值平衡测试、设计文档、美术、下载体积（见[玩家下载的内容](#玩家下载的内容)）、上架信息和上线数据。手感和低端手机在试玩测过之后才计入。新游戏在最终试玩之前会被请求补上一次缺少的项：只做了一部分时只看基础的三项，做完整时看全部。回复会说明具备了几项（“上线准备”）；后面还有里程碑时，只列基础里还缺的，其余留给后面。不搭建里程碑的修改不会被这样要求。之后还有两项建议：原创性和搭建留下的痕迹（见[质量关卡](#质量关卡)），它们不计入任何一个数字，也从不在补齐上线准备的那一轮里要求。

Wing 的模板标准把游戏的内容和名字放在数据表里，用 `wing.table` 读取，而不是写在代码里；上线准备读这样的游戏，和读把名字直接写出来的游戏一样。放在变量里的名字，只要数据表的某一行写着它，或者试玩看到游戏用了它，就算数。运行时会记下游戏运行时用过的名字（`getUsedNames`）：通过 `wing.commercial.track` 发出的时刻及各自的次数、播放过的音效、说过的台词、注册的画面，以及注册为首页的画面。试玩在第一个页面和自动试玩结束时各读一次（`mergeNames`），最后一次试玩的报告把它们交给上线准备（`stageReport`）。一个放鞭炮的游戏通过 `wing.commercial.track(event, …)` 发出了全部十个时刻，上线准备此前只数引号里的名字，一个也没数到，直到它的 Agent 把每个名字都写了出来。现在时刻按引号里的名字计（包括条件表达式在几个名字之间挑选的情形），也按试玩看到发出的时刻计。还没有试玩时，把名字放在变量里的调用先等着（`pending`）：不会请 Agent 改写它，回复里这一项标为“待试玩”。试玩看到发出的时刻不足三个时，Agent 会被告知有几处调用把名字放在变量里，以及看到了哪些时刻。代码用变量里的名字播放音效时，音效按数据表里表示音效的列（`sound`、`hitSound`、`cue`），以及数据表里游戏自己定义或音效槽位替换的名字来计；试玩听到的音效也算数；放在变量里交给首页的设置，以及用变量里的名字注册的新手引导画面，在舞台上出现后就算数。

| 读取者 | 名字放在变量里时的盲区 | 现在 |
| --- | --- | --- |
| 图片和模型槽位（`slotCalls`、`reconcileSlots`） | 通过 `wing.asset(row.atlas)` 从某一行取用的槽位会被去掉；本次改动之前已按数据表里的词修复 | 不变 |
| 语音槽位（`wing.say`、`audio_voice`） | 通过 `wing.say(line.voice)` 说出的语音会被去掉，Agent 还会被要求把名字写进调用（`slotProblems`） | 数据表的某一行写着它的 id 时保留，也不再要求改写 |
| 音效槽位（`game.sfx.play`） | 无：某一行写到的音效会保留槽位 | 不变 |
| 上线准备“音效” | 只数引号里的名字 | 也数表示音效的列、定义的音效和试玩听到的音效 |
| 上线准备“上线数据”（`wing.commercial.track`） | 只数引号里的名字 | 也数条件表达式挑选的名字和试玩看到发出的时刻 |
| 上线准备“首页”和“新手引导” | `{ front }` 以及用变量注册的新手引导画面读作缺失 | 也看舞台上出现过的 |
| 手感参数（`wing.tune`）、数据表 id（`wing.table`）、`wing.tag` 的 id | 无：没有检查从代码里读它们 | 不变 |
| 画面（`wing.scenes.register`、`goto`） | 试玩里没有：试玩从舞台读 `sceneMeta` | 不变 |
| 系统检查（`checkSystems`） | 状态某一部分里面的数值，以及分出胜负之后才变化的数值，读作没有变化 | 按路径读取，结局之后也继续读 |

- **全流程。** 自动试玩之后，试玩会在同一个页面上把游戏走一遍，这样自动试玩留下的存档还在（Playwright 给每个新页面一份单独的存储）。它像回头的玩家那样看首页，打开并截下游戏注册的每个画面（`6-screen-N.png`），在第一个可玩的画面上按 Esc，再把游戏切到另一种语言（`7-language.png`），读出画面上仍是中文的文字。Agent 会收到自动试玩没走到的画面截图和英文画面截图，并被告知哪里有问题：从别的画面打不开的画面、按 Esc 不暂停、不在文字表里的文字、表里缺少的键。回复以“全流程”说明，上线准备也会算上舞台看到的情况。
- **每一位玩家。** 每个游戏都有引擎的语义树（`@egret/engine/ui/semantics` 的 `createUiSemantics`），`play` 每一帧发布它。在浏览器页面里，`@egret/engine/web/semantics` 的 `createBrowserSemantics` 把它铺在画布上，变成读屏软件能读的元素；小游戏没有页面，只保留语义树。`play` 只为界面视图的部件和带名字的点击命名，所以游戏自己的 `game.button` 此前对读屏软件是无声的；现在运行时把每个按钮都登记为语义树里的按钮（`describeForReaders`）：用它的文字命名，放在它画出的位置，不显示时略去，激活时等同于点击，按钮没了就移除。Wing 自己的首页按钮和暂停按钮也一样登记。全流程会在每个画面读取语义树（`getSemanticsReport`），告诉 Agent 哪些画面读屏软件一个也按不到，回复也会说明能按到多少个控件。
- **手感。** 静态截图看不出游戏是不是活的：一款割草游戏的敌人排成一列、主角一动不动，却通过了所有检查。运行时现在会统计游戏为回应玩家做了什么（`getFeelReport`）：补间、爆散、震屏、闪屏、顿帧、音效和音乐、Wing 的动效、角色的动作，以及作为槽位角色放置的东西和直接画出的图片。游戏的音效只包装一次，不论场景重新搭建多少次；此前每次搭建都会再包一层，每个音效都要穿过所有包装。音乐在开始响起时计数，不论游戏用什么方式播放：`game.music`、游戏自己的混音器（`createBrowserAudio`）、游戏自己的 Web Audio、页面上的媒体元素，或音乐槽位里的文件。此前只统计 `game.music.play`，A Stitch of Light 的配乐经由它自己的混音器播放，报告里的音乐是 0。在 Wing 的舞台上，运行时会在调用之后得知每个开始播放的 Web Audio 缓冲音源和每个被要求播放的媒体元素，调用本身照原样进行；导出游戏的页面保持原样。循环且长度不少于四秒、或长度不少于半分钟的声音算作音乐；一起开始的声音算一首，就像 `game.music` 的几个声部或一条曲子的几个分轨。被暂停挂起后继续的曲子、正在播放时又被要求播放的曲子不重复计数；游戏通过 `game.sfx` 播放或循环的声音永远不算音乐。被要求了却始终没有开始的曲子不计数。游戏自动试玩到五分之二、且最多第八秒时，试玩会把相隔六分之一秒的四个瞬间拼成一张图（`8-motion.png`）。此前这四个瞬间在自动试玩结束时才截，一款卡牌游戏的自动试玩已经走到结算画面，看起来就像画面一动不动；如果自动试玩在截图之前就结束了，截的是结算画面，这时画面变化不计入判断。试玩量出其中两两之间画面变化最多的比例，并按游戏自身时间算出每分钟的次数（`feelOf`）。每分钟的动效少于 20 次或音效少于 15 个，或者画面变化不到百分之零点五时，Agent 会被告知全是静止画面的游戏看起来没有做完。评审最先看到这四个瞬间，回复以“手感”说明，试玩看到之后上线准备也会把手感算进去。任务说明要求把角色作为槽位角色放置，Wing 会让它们呼吸、转向、行动和受击。
- **手机。** 此前所有检查看到的都是快速台式机上舞台尺寸的游戏。全流程结束时，页面会换成按游戏设计方向握持的手机尺寸（横握 844×390，竖握 390×844），截下当时所在的画面（`9-phone.png`），让评审看到手机上被截断或挤在一起的文字和按钮。随后把处理器放慢四倍（Chromium 的 `Emulation.setCPUThrottlingRate`），模拟低端手机，数出游戏两秒内画了多少帧，每秒最多算 60 帧，因为手机不会显示更多。低于 30 帧时，Agent 会被告知游戏会卡顿，以及应该少画些什么；回复在“全流程”里说明，测过之后上线准备也会算上“低端手机流畅”。无头页面没有手机的 GPU，所以这个数字反映的是处理器允许的速度。
- **数值平衡。** 游戏的平衡测试用游戏自己的 AI 玩完整个游戏的全部内容，跑十几个种子，检验 design.md 的“验收”定下的目标：一局多长、各方胜率多少。它用两种策略来玩，一种强、一种休闲，并断言强策略赢得更多；没有输赢的游戏，则断言它得分更多或更早遇到新东西。像打牌那样很看运气的游戏，十几局分不出两种打法，任务里要求打上一千局或更多。它为每种策略各打印一行测到的数值：`t.diagnostic('balance ' + JSON.stringify({ policy: 'strong', … }))`；只测游戏一部分的测试改用 `slice` 打印。Wing 从测试报告里读出这两种行（`readTap` 的 `balance` 和 `slices`），再用大白话告诉创作者每种打法打得怎样（“数值平衡”）：先列整局，再列片段并标明；只有代码才懂的字段不写。一个卡牌构筑游戏的回复此前按文件顺序列出前三行，显示“runs 12 · wins 12 · seats 6”，而这些测试只玩了 8 关里的前 2 关；它唯一的整局测试发现每一次失败都落在最后一场遭遇战上，难度陡增 1.73 倍，却被藏了起来；所有测试都只用了一种强策略。只测了片段，或者整局只用了一种策略、没有标明策略时，Wing 会告诉 AI（`balanceAdvice`），不告诉创作者，因为测试不归创作者写。后面还有里程碑时，有片段就算过；整款做完却没有整局的测量时，会请 AI 补上用两种策略玩完整局的平衡测试。试过偷懒的玩法不算平衡测量：每个里程碑都会要求它，以前算进来以后，最后一步就不再被要求测整局的平衡。

### 画面的生命周期

每次切换画面（`wing.scenes.goto`）、切换语言和重启，Wing 都会把整个游戏重新布置一遍：引擎的重启会拿走游戏通过 `game` 做出的东西，停掉它的定时器、补间、音乐和 `sfx.loop` 声音，Wing 会结束音效槽位代替它们播放的循环和音乐（见[资产槽位](#7-资产槽位)），然后在同一个游戏对象上再运行一次游戏的 `setup`。这里不会把同一个声音再停一次。各个模板发现了重启留下的东西，并各自绕开了它；现在这些东西在它们产生的地方就被清理（`public/runtime/wing-sdk.mjs`、`packages/engine/web/world3d/BrowserPlay3D.ts`、`packages/engine/web/play/playTouch.ts`）：

- **3D 世界。** 引擎的 3D 重启会拿走 `game.box`、`game.add`、`game.lamp` 做出的物体，却留下游戏自己加进 `game.scene` 的一切：此前 Kitewake 比赛结束后车库里还能看到赛道，比赛中途切换语言会把世界画两遍。现在重启会把这些节点全部移出场景，就像 2D 的重启会清空它的各层：只留下相机、天光、天气和碎块。这些节点不会被释放，它们的几何和材质仍归游戏。
- **画面的作用域。** `wing.scenes.scope` 是当前画面的引擎作用域：交给它的东西会被释放、它的 `signal` 会中止，时机是玩家离开这个画面或 Wing 重新布置它的时候，在重启拿走画面里的东西之前。画面把它在引擎之外启动的东西交给它（自己的音乐、页面的定时器、监听器）；`wing.settings.onChange`、`wing.onTune` 和 `wing.onTable` 都接受它的 signal。`game.scope` 的寿命和整个游戏一样长；此前 Kitewake 把自己的音乐交给了它，音乐在下一个画面下面一直响。
- **暂停菜单。** 切换画面时，菜单会忘掉上一个画面给它的菜单项、Esc 处理函数和被关掉的状态，也会忘掉重启已经拿走的 Wing 自己的面板。
- **角色的台词。** 用 `wing.say` 说的台词属于说出它的画面，此前会在下一个画面里继续说下去。现在 Wing 重新布置游戏时、以及游戏被拆除时（它的 `game.scope` 结束），会结束这句台词或还在加载的台词；新画面在布置时说的台词照常播放。
- **还在加载的图片。** 画面在图片加载期间结束时，引擎会拒绝放下这张图片；此前 Wing 会在下一个画面上用一个灰色方块代替它，还报告缺图。现在它哪里都不落：请求它的代码拿到一个不在任何层上的精灵，也不报告任何问题。
- **游戏方法的包装。** 一个 setup 包装游戏的某个方法时（例如为 Wing 的画面重新排版的游戏会包装 `game.show`），此前会把上一个 setup 的包装再包一层，每个画面多一层：The Last Fogbell 的制作人员画面被排版了两次，丢了内容。现在 setup 运行期间，它还没有设置过的方法，读出来用于包装时是游戏第一次拿到的方法（引擎的方法，或 Wing 对暂停和继续的包装），调用时是游戏最后设置的版本，所以只包一层。Wing 自己对游戏声音、音乐、暂停和继续的包装，无论布置多少次都只包一次。
- **面板下的触控。** 触控摇杆和触控按键在引擎的玻璃层上，位于打开视图的 `game.ui` 之上；此前压在 Wing 暂停菜单按钮上的触控键会抢走它的点按。现在模态视图打开期间，引擎会隐藏它们并让它们不接收触摸；按在上面的手指会松开对应的键，视图关闭后它们重新出现。

### 界面设计

Wing 做出的游戏画面可能看起来完成了，却仍让玩家去猜：订单画面上「交付」和「返回」两个按钮一样大、一样暗；手机上的字只有九像素；按钮在拇指够不着的地方。现在 Wing 会和游戏一起设计它的界面（`server/ui-design.mjs`），不依赖任何参考服务。

- **设计文档里的令牌和层次。** design.md 在画面之后有一节 `## 界面`：先是从美术风格里取出的令牌（按角色分的配色：主色、次要色、警示色和底色，以及各自上面文字的颜色；大标题、标题、正文和注释的字号；圆角；按钮的高度），再为每个画面写出唯一的主操作、次要操作，以及玩家先看什么、再看什么。
- **范式。** Agent 搭建画面之前，先读 Wing 自己写的 `.wing/studio/engine/ui-patterns.md`：每个画面一个主操作，次要操作退后一步，信息也分层级，相关的放在一起，拇指可达的区域，手机上的最小尺寸，不能用的控件要说明原因；用令牌统一外观；界面的手感（每次按下在十分之一秒内有回应，画面有进出场，数字滚动增长，奖励飞向计数，庆祝与成就相称）；以及大多数游戏都有的画面该怎么排：标题、战斗界面、胜利和失败、商店、升级、背包、三选一、对话、每日奖励、确认、设置、新手引导、抽卡、暂停和加载。
- **组件。** `wing.ui.theme(tokens)` 设定游戏的令牌，Wing 自己的暂停、设置、制作人员和首页按钮也跟着用，包括文字颜色。`wing.ui.button(words, { x, y, role, disabled, why }, tap)` 按角色画按钮：`primary` 最大最亮，主色的斜面按钮带呼吸的光晕；`secondary` 是描边按钮；`text` 只有文字；`danger` 用于警示。每个按钮按下时会回弹并发出点击声，都是语义树里的按钮；禁用时按下会说明原因。它的默认尺寸在按舞台方向握持的手机上，控件为 44 CSS 像素、文字为 13 像素，与舞台大小无关。`wing.ui.panel` 把相关内容放在一起，`wing.ui.toast` 显示简短提示。令牌里的 `fontFamily` 是 CSS 字体族列表，是 Wing 自己的文字以及游戏中没有指定字体的所有文字所用的字体：拉丁字母用无衬线字体，其后是各个系统的中文字体（`"Segoe UI", system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`），除非游戏用 `wing.ui.theme({ fontFamily })` 或 `wingPlay({ fontFamily })` 指定自己的字体；Wing 把它作为游戏的 `fontFamily` 交给引擎，引擎的按钮、视图和提示也用它。文字创建时就知道尺寸，被隐藏的文字仍保留画好的文字，所以画面可以用 `text.width` 让文字适配，被隐藏的面板显示时文字完整。
- **在手机上实测。** 全流程打开每个画面时，运行时会报告它的控件（来自语义树，带组件给的角色，Wing 自己的控件单独标出）以及显示的文字和字号（`getUiReport`）。Wing 按手机屏幕（390×844 CSS 像素，按舞台方向握持）来读，报告以下问题：两到五个控件一样醒目（看角色；没有角色时看面积）；有不止一个主操作；竖握时主操作在屏幕上半部；控件小于 44 像素；文字小于 12 像素；控件互相重叠，包括与 Wing 的暂停按钮重叠。超过五个相似控件的网格算作列表，相似是有意为之。每一处都会告诉 Agent；回复在“全流程”里说明有几个画面层次清楚；测过之后上线准备会算上“界面层次清楚”；评审也会判断每个画面是否把视线和拇指引向该做的事。

### 独立评审

搭建游戏的 Agent 自己评判自己的截图，总觉得已经做完了；游戏工作室会让别人来试玩这一版。新游戏的试玩之后，以及搭建里程碑的修改之后，Wing 会请一位评审（`server/game-review.mjs`）。评审由同一个本机 Agent 担任，在一个只能读取文件夹的新会话里工作（Codex 的 `--sandbox read-only --ephemeral`），使用 `review` 阶段的模型和思考强度；除非「AI 模型中心」另有设置，强度是 `high`。它被要求像付费玩家和发行商那样评判这一版：阅读创作者的描述、design.md 和代码，查看最后一轮试玩的最多八张截图（优先选自动试玩和动作画面，3D 构图复审时还会优先选取已有的独立高画质截图、风格对照图、模型设定图和手机视图），并得知 Wing 发现了什么：上线准备还缺的项，以及全流程遇到的问题。它还会被告知游戏做到了哪一步，以及这几个里程碑的任务卡向创作者承诺了什么（`reviewScope`）：后面里程碑才有的东西不列为问题；每条承诺都对照截图、测试、代码和 Wing 测到的结果核对（`measuredLines`：规则测试和它们的数值、帧率、游戏自己玩的情形）；没有依据判断的单独列出（`untold`），不算问题，回复里会转述。只有创作者能试的那一条不要求它核对。以前评审只看到整个计划，会把后面里程碑的内容列为缺失。创作者定下的图最多有两张和试玩截图放在一起，用来对照游戏的样子。它用一个 JSON 块回答：一句中文结论，以及最多十二个问题，每个标为 `blocker`、`major` 或 `minor`，写明位置和改法。评审评判的是游戏的当前版本：如果 Agent 在最后一次看到试玩之后又改过游戏，Wing 会先再试玩一次。搭建游戏的会话会收到阻断和重要的问题，按严重程度修改；之后再检查代码和测试，Wing 试玩打磨后的版本，评审对照自己提出的问题复核（`recheckPrompt`）：哪些问题玩家仍会遇到，以及打磨带来的或之前漏掉的阻断和重要问题，最多六个。仍未解决的问题会再交给搭建的会话修改一次，并再次复核，最多打磨两轮（`REVIEW_POLISHES`）。打磨没有改成时，和按试玩修改一样放回去。此前回复给出的是打磨之前的首评结论：一款五行卡牌游戏被说成因为八个问题暂缓发布，而这些问题打磨时已经修好了。现在回复以“独立评审”给出最后一次复核的结论、首评各类问题的数量、打磨了几轮、修好了几个问题，以及还有几个没解决或未确认。通过 API 调用的模型没有读取文件夹的工具，不参与评审，回复会照实说明（`uncheckedLine`）；用补丁写的里程碑没有试玩，回复同样会说明。不搭建里程碑的修改也不评审。只读的 Codex 现在在表示从标准输入读取提示的 `-` 之前收到截图，此前截图参数排在它之后。

### 质量关卡

2026 年 12 月搭建并打磨的六个官方模板通过了 Wing 的全部检查，一位独立审阅者读了它们的代码、数据、测试和文档，仍在每个模板里找出十到十二个真实问题。design.md 说风车有四片叶子，碰撞体却只有两片；演示速度写着“8–12×”，代码跑的是 24×；位图字体画的比文档说的少。测试标题声称了断言并没有检查的内容，plan.json 里的数量与数据表不符。有些列、文字和图片从没用到，调参里的数值又在代码里手写了一遍。从未发布过的游戏里有六代存档迁移，旁边还有一个旧字段、按里程碑命名的测试辅助函数，以及只给测试用的导出。一款诗词卡牌游戏用《小丑牌》（Balatro）的 “mult” 计分，尽管任务说明要求不使用其他游戏的词语。还有一个游戏的 `.wing/` 里堆了两百多个 Agent 的临时文件。现在 Wing 不靠人工审阅也能把这些问题挡住（`server/game-quality.mjs`、`server/originality.mjs`、`server/wing-folder.mjs`）。

- **一致性检查。** 整个游戏搭完、独立评审结束后，评审（同一个只能读取的新会话）会收到一份专门的提示。它对照代码阅读 design.md、plan.json（只看系统和规模，里程碑是搭建的记录，不改）、tables.json、tuning.json、wing.game.json 及其槽位、release.json，对照断言阅读测试标题，对照代码阅读文字，然后给出带文件和行号的修改清单，或者回答 NONE。它从 Wing 自己查到的事实出发（`consistencyFacts`）：`src/` 下没有模块提到的表、列和文字（Wing 自己读的 strings 和 credits 除外，按语言分的列也除外），plan.json 规模里与数据表行数不符的数量，没有槽位指向的素材，代码从不显示或播放的槽位，文件不存在的槽位，以及没有模块读取的调参；再加上下面所说的搭建痕迹和其他游戏的词语。之后搭建游戏的 Agent 在自己的一轮里按清单修改，改完再做一次引擎检查和规则测试。它可以认为清单上的都不用改；改到一半停下，或者把游戏的数据文件改坏、读不出来时，游戏会放回修改前的样子。这两种情况都不会让创作者丢掉已经搭好、测过的游戏。最多评审一次、修改一次；清单为空就什么都不要求。回复以“一致性检查”说明在哪些文件里发现了几处、Agent 改了什么，以及 Wing 自己的检查还剩几处提示。「AI 模型中心」的 `studioConsistencyReview`（一致性检查）可以设为整个游戏搭完后（`whole`，默认）、也包括搭建计划最后一步的修改之后（`all`），或者不检查（`off`）。和独立评审一样，通过 API 调用的模型不参与。
- **搭建留下的痕迹**（`leftoverFindings`）。从未发布过的游戏（没有商店链接、没有平台 ID、版本是 1.0.0，见 `hasShipped`）里的存档迁移（`migrateV1`、`v1ToV2`）和一级级比较存档版本的代码；与替代字段并存的 `legacy`、`deprecated`、`obsolete` 字段，以及在同一模块里与替代字段一起定义的 `old` 字段；以里程碑或步骤命名的文件、测试辅助函数和测试标题；`src/` 里只有测试用到的导出（游戏自己在 `tools/`、`checks/` 或 `scripts/` 下的工具用到的，或者被整个导入后以 `m.name` 读取的，都算用到）；以及 TODO 和 FIXME。最后一个里程碑的请求会要求 Agent 一个都不要留下（`LEFTOVERS_RULE`）。
- **原创性。** `server/originality-terms.json` 用中英两种语言列出 42 个知名游戏和系列的名字、角色、地名和标志性词语，其中包括《小丑牌》（它的 “mult”、“chips × mult”、Boss 盲注、星球牌和幻灵牌，以及与之同时出现的小丑、底注、盲注和塔罗牌）、《愤怒的小鸟》（弹弓和鸟同时出现）、宝可梦、马力欧、塞尔达、俄罗斯方块、我的世界、漫威、DC、哈利·波特、星球大战、鱿鱼游戏、原神、崩坏、英雄联盟、吸血鬼幸存者、空洞骑士、黑暗之魂与艾尔登法环、哈迪斯、星露谷物语、Among Us、植物大战僵尸、糖果传奇、部落冲突与皇室战争、Peggle 与 Peglin、怪物猎人、最终幻想、勇者斗恶龙、街头霸王、拳皇、合金弹头、星之卡比、索尼克、守望先锋和堡垒之夜。强词出现在哪里都标出。弱词同时也是普通词语，比如小丑也是一张扑克牌：只有和同一系列的强词一起出现，或者同一系列有足够多的弱词同时出现时才算数，而且只在数据指定的语境里算数，《小丑牌》的弱词只在卡牌游戏里算。同一个词的中英两种写法只算一次。英文词按整词匹配，去掉重音、把全角字母转成半角，并允许复数 `s`；中文词在出现的地方直接匹配，但不算它只是其中一部分的更长词语（`还原神态` 里没有“原神”）。Wing 读取数据表（包括 strings）、release.json、plan.json、design.md、wing.game.json 的标签和提示词、调参的标签以及素材的文件名，并说明每处命中在哪里。任务说明要求 Agent 一个都不要用，并列出这些系列。官方模板里一个都没有。
- **上线准备的建议。** “原创性”和“开发遗留清理”列在上线准备各项之后，附上查到的内容。它们不计入已具备的项数和总项数，也从不在补齐上线准备的那一轮里要求，而是交给一致性检查。回复把它们列为“建议检查”，游戏体检也会列出。它们读过的内容按文件夹缓存，直到其中某个文件改变，因为项目主页会读取每个游戏的上线准备。在官方模板里，它们查到了逐级比较的存档版本、一个旧字段和只给测试用的导出，这些都只作为建议保留。
- **`.wing/`。** 任务说明要求 Agent 把临时工作放在 `.wing/scratch/`。搭建或修改结束时，Wing 删掉这个文件夹，以及 Agent 留在 `.wing/` 其他地方的脚本、图片、声音、视频和日志，还有它安装的工具文件夹（`cleanWingFolder`）。Wing 自己写的都会保留：`studio/`、`shots/`（最后一轮试玩的前 24 张截图）、`steps/`（每个里程碑当时请 AI 做了什么、结果怎样）、`backups/`（通常保留最新的 10 份可核验自动快照，手动及无法核实的归档保留）、`live/`、`journal.md`、`health.json`、`revisions.json`，以及记忆用的 `bible.md`、`chat.json`、`genes.json`、`pins.json` 和 `sparks.json`。其他数据，无论是 JSON 还是 Markdown，都原样保留。

### 玩家下载的内容

游戏图片的体积，以及它们在网络上加载所需的时间，是玩家体验的一部分。工作室里的 AI 把每张图都存成 PNG，手绘风格的每一笔都无损保留：一张 1360×765 的背景就占 2.8 MB，十一个官方模板加起来有 247.6 MB。`server/art-weight.mjs` 让游戏的美术只保留玩家需要的部分：

- **交付哪些文件。** 玩家拿到的是 `assets/` 里被游戏用到的文件：插槽指向的文件，以及代码、数据表或页面按文件名或名字提到的文件（`shippedAssets`）。风格图 `assets/style.*` 和画图时参照的设定图属于项目：所有图片都照着它们画，它们以原尺寸留在项目里，但微信和抖音小游戏包不带它们，也不带任何没被提到的文件。源码包就是项目本身，会保留它们。
- **检查什么。** 上线准备新增第十八项「下载体积」（`weight`）。以下情况不通过：
  - 超过 300 KB 的不透明图片仍是 PNG；
  - 图片长边超过 2048 像素，并且超过舞台长边的两倍；
  - 所有图片合计超过 32 MB（大约是微信小游戏包的容量）；
  - 代码加载了风格图（检查时不读代码注释，因为建模工具的注释里提到了风格图）。

  单张图片超过 1 MB、图片合计超过 16 MB 时，Wing 给出建议，但不判为不通过。2026 年 12 月 8 日测得，十一个官方模板都通过；建议列出了其中五个模板里 1–2.3 MB 的单张 PNG，以及《一灯缀夜》合计 21.3 MB、《潮光显影》合计 19.2 MB。
- **Wing 会做什么。** 新游戏的搭建完成时，以及修改放回游戏之后，Wing 会缩小要交付的图片（`slimPictures`）：
  - 超过 300 KB 的不透明图片，用试玩用的浏览器转成同尺寸、质量 0.86 的 JPEG，游戏文本文件里提到它文件名的地方随之改名。
  - 图标和 `release.json` 列出的图片仍保留 PNG，因为商店只收 PNG。
  - 之后重跑游戏的规则测试，有一项不通过就把所有文件放回原样。
  - 其他 PNG 不重新存储。规则测试在不含 `assets/` 的副本上运行，看不到检查图片字节的测试：三个模板无损重存之后，一个记录下来的骨骼签名和两项 PNG 格式检查失效，只有模板自己的检查发现了问题。

  任务说明的美术一节把这些都告诉了 AI：图片按显示尺寸画；需要透明的图才保留透明；按插槽而不是扩展名引用图片；不加载风格图。
- **模板。** `scripts/templates/shrink-art.mjs` 先把风格图转成宽 1024 像素的 JPEG，再对模板做同样的处理。它还会把其余 PNG 无损重新存储：去掉完全不透明的透明通道，每一行选压缩效果最好的过滤方式，以 9 级压缩。只有更小、并且解码后像素完全相同时才替换。之后运行模板自己的检查，这些检查会读取美术文件。

### 上架发行

Wing 导出的游戏此前带着引擎的图标，标题里也是引擎的名字。小游戏用的是游客 AppID 和占位的广告单元，试玩广告的按钮会把玩家带到引擎的代码仓库，源码包里既没有游戏的美术和音效，也没有它的测试，还在游戏画面底部盖了一条引擎的署名。现在商店展示的游戏信息都是游戏自己的（`server/release-kit.mjs`）。

- **release.json。** 游戏的名字、一句话简介和商店详细介绍（中英文各一份）、关键词和版本号，由 Agent 在做完游戏时写好：上线准备会连同一个图片槽位 `icon` 一起要求它，修改时 Agent 写的 `release.json` 也会和其余改动一起带回。平台发给创作者的编号（微信和抖音的 AppID 与激励视频广告单元）、商店链接、隐私联系方式和游戏要访问的服务器属于创作者，在发布面板里填写（`src/ReleasePanel.tsx`，`GET`/`PUT /api/projects/:id/release`）。Agent 的修改不会抹掉它们；商店不接受的内容会被拒绝：不是三段数字的版本号、不是网址的链接、含有字母、数字、`-` 和 `_` 以外字符的编号、不以 `https://` 或 `wss://` 开头的服务器。文件里缺的项取自游戏本身：名字取自文字表的 `title` 行和 `wing.project.json`，简介取自 `wing.game.json`。
- **图标。** 槽位 `icon`（或 `app-icon`、`game-icon`）画好的图；没有时用游戏名的第一个字，配上由名字算出的颜色，生成一个 SVG 图标。
- **导出。** 试玩网页和源码包以游戏第一语言的名字作为标题，以简介作为描述，并使用游戏的图标和这种语言。试玩广告的按钮跳到商店链接，没有链接就不跳转。小游戏带上对应平台的 AppID 和广告单元：为抖音启动开发者工具时用抖音的。没有广告单元时不放广告，直接发放奖励；包里的 README 会写明上传前还差什么。源码包现在包含完整的游戏：`assets/`（序列帧表里的帧改用页面的相对地址）、每个槽位都指向自己文件的 `slots.json`、规则测试、design.md、plan.json 和 release.json。它的页面带有网页应用清单，手机可以把游戏添加到主屏幕；画面上不再盖任何东西，引擎的署名放在游戏的制作人员表和许可声明里。
- **浏览器模块打包。** 单文件 HTML 和源码 ZIP 的试玩页都用 esbuild 打包从 `src/main.ts` 引用到的模块，保留模块的私有作用域、导入别名和顶层 `await`。HTML 使用嵌入页面的所选引擎。通过 HTTP 打开源码 ZIP 的试玩页时，页面加载包内的引擎、Wing 运行时和素材。两种导出都会收录素材槽所指向的本地文件。
- **上架素材。** 源码包里除了游戏和它的 `design.md`、`plan.json`、设定集（`BIBLE.md`），`store/` 里还有中英文商店介绍、中英文隐私说明、图标，以及最后一轮试玩的截图：工作区清理时，游戏会把这些截图保存在 `.wing/shots/`（`keepShots`），拼成一张的动态瞬间图除外。隐私说明只写代码实际做的事：存档保存在设备上；代码联网时说明联网；播放广告时说明广告；以及创作者的联系方式。
- **网页里的广告。** 导出的网页不会出现舞台上那个激励视频的模拟窗口。网页定义了 `window.__WING_REWARDED_AD__({ placement, onReward, onSkip })` 时，用它播放自己广告平台的广告；没有定义时直接发放奖励。
- **上线之后。** 导出的游戏此前遇到让它停下的错误时，会停在最后一帧不动，制作者也无从得知玩家停在了哪里。`release.json` 给出上报地址（`analyticsUrl`：https，或用于试验的本机 http）时，导出的游戏会向它上报（运行时的 `createLiveReport`）：会话开始、玩家到达的每个画面（只报一次，重开不重复报）、游戏用 `wing.commercial.track` 记下的时刻，以及让游戏停下的错误和当时所在的画面。每一批都带上游戏的 id、版本号和一个随机的会话编号，以文本发送：网页里用 `sendBeacon`，小游戏里用 `request`；每 15 秒、每攒满 20 条、页面隐藏时各发一次，出错时立即发送。Wing 自己的舞台没有上报地址，什么也不发。错误让导出的游戏停下时，玩家会看到存档和设置都还在的说明，以及重新开始的按钮，点击后重新加载页面；小游戏会弹出平台的对话框，并请平台重启游戏。隐私说明会写明发送了什么、发给哪个主机，小游戏的 README 会提醒把这个主机加入 request 合法域名；对做完整的游戏，上线准备会要求至少记下三种时刻（“上线数据（记下关键时刻）”）：一关的开始、胜利和失败，新手引导的一步，一次购买。时刻的名字可以来自数据表；上线准备会计入试玩看到发出的时刻（见“上线准备”）。

发布面板会列出游戏在各个平台上架前还差什么；对做完整的游戏，上线准备也会算上“上架信息（商店介绍与图标）”。

### 玩家数据

导出的游戏会向制作者上报数据，但此前没有任何地方读取这些上报。现在 Wing 会把它们读回工作室（`server/live-insights.mjs`）。

- **收集或导入。** 上报地址设为 Wing 自己的地址（`/api/projects/:id/live`，发布面板里一个按钮就能填好，用于在本机试玩游戏）时，游戏把每批上报发给 Wing，Wing 保存在 `.wing/live/batches.jsonl` 里，保留最新的 8 MB。玩家数据上报到创作者自己服务器的，可以导入服务器存下的记录：批次的 JSON 列表、`{ batches }`，或每行一批。不是上报格式的批次会被拒绝；模板不保存玩家数据。
- **读取。** Wing 统计局数和版本，玩家到达的画面以及到达每个画面的局所占比例（按到达的先后排列），每局结束时所在的画面，每一关的开始、胜利、失败次数、胜率和用时（`level_start`、`run_win`、`stage_fail` 之类，按关卡编号或名字区分），让游戏停下的错误（按信息和画面归类），以及其他记下的时刻。
- **据此修改。** 发布面板按条列出发现：最多人停在哪里、到达各个画面的比例、玩家输得最多的关卡、出错情况。副导演把它作为一张卡片放在游戏的下一步之后，报错排在最前；卡片的按钮会请 AI 修改：先修好报错，再让玩家最常停下和输得最多的地方符合设计文档的目标。以玩家数据为依据的修改，会把完整的数据逐个画面、逐个关卡交给 Agent。

### 官方模板

Wing 最初自带的模板是几十 KB 的单场景示例，没有测试、美术和设计文档，离创作者能拿来起步做商业游戏的程度很远，也比不上 Wing 工作室现在能做出来的游戏。Wing 的官方模板是由工作室按书面需求完整做出、再打磨到模板标准的游戏（`games/<id>/`，列在 `server/workspace-manager.mjs` 的 `FEATURED_TEMPLATE_IDS` 中）。最初那批示例已从项目主页移除，因为它们展示的内容官方模板都已涵盖。其中四个作为 Wing 测试的夹具保留在 `tests/fixtures/games/`，代表早期 Wing 做出的项目。

- **标准**（`tests/templates.test.mjs`）。每个模板写明它是哪个骨架的范例（`wing.project.json` 的 `exampleOf`），以及中英文的惊艳点（`wow`）；带有设计文档、计划和数据表；内容从数据表读取，一关、一张牌、一个关卡就是表里的一行；规则测试和平衡测试全部通过；文字有中英两种；有商店介绍（`release.json`）和画好的图标；每个槽位都被代码用到，画出的每张图都有槽位；3D 表面不用正片叠底，因为安装后的应用会把它画成普通混合；文本里不留下制作机器的任何信息。设计文档有两个版本，章节相同：Wing 工作室写的中文原稿 `design.zh-CN.md`，以及英文的 `design.md`；Wing 读设计文档时，英文标题和中文标题都能认出对应的章节；创作者克隆的项目会把中文原稿拿回来作为自己的 `design.md`。模板为自己的检查准备的脚本（`tools/`、`checks/` 或 `scripts/`）随模板一起发布。做完之后的整理轮会提出这些要求，界面轮会让每个画面只有一个主操作（见“界面设计”）。
- **导读。** `GUIDE.md` 和 `GUIDE.zh-CN.md` 说明每个模块、系统和数据表，惊艳点是怎样做出来的，怎样加一张牌、一关、一组羁绊或一张图，以及模板达到的标准和用到的引擎功能。写导读时逐一对照模板的文件并运行它的测试；发现的不一致会先在模板里修好，再发布。
- **在项目主页里。** 项目主页为每个官方模板显示一张试玩画面（最后一轮试玩保存在 `.wing/shots/` 里的第一张，由 `/api/projects/:id/cover` 提供）、它的惊艳点，以及打开导读的按钮（`/api/projects/:id/guide`）。安装包和 npm 包为每个模板带上这一张画面，放在 `public/covers/<id>.png`（`templateCovers`），不带它的 `.wing/`（已安装的 Wing 会拒收含有 `.wing/` 的更新）：没有 AI 能画图时，[开工前的一页说明](#开工前的一页说明)用这些画面供创作者挑选。只更新程序的热更新包不带这些画面。Wing 打开时显示第一个官方模板，即白鹭引擎 7 的展示作《墨羽七斩》。克隆得到的是创作者自己的项目，美术随之一起复制。
- **同类游戏的范例。** 新游戏从某个骨架起步，而某个模板正是这个骨架的范例时，Wing 会把模板的模块、测试、设计文档、数据表和导读（不含美术）复制到 Agent 的 `.wing/studio/engine/template/<id>/`，任务说明要求 Agent 把它当作同类的完整游戏来读，不照搬它的名字、内容、数值和美术。同一个骨架有几个模板作范例时（物理弹射、解谜和横版闯关都从 `levels` 骨架起步），Wing 从新游戏的需求里读出它属于哪些类型，再看各模板的类型（模板的 `gameGenre`，以及从模板需求里读出的类型），哪个模板的类型在新游戏的类型里排得最靠前，就选哪个；一样接近，或者都不相关，就按模板名排序选第一个。

Wing 1.10.0 的 12 款官方模板都在 `wing.project.json` 中写明 `engine: "builtin"` 和 `engineVersion: "7.7.0"`。标准 Studio 构建使用正式发行的 contracts、runtime 和 engine 三个包。`vendor/studio-engine.json` 记录源码提交和文件摘要。

| 模板 | 类型 | 骨架范例 | 惊艳点 |
| --- | --- | --- | --- |
| 《墨羽七斩》（`inkfeather-seven`，Inkfeather Seven） | 横屏 3D 动作割草，两座水墨岛屿，一局七分钟、三位首领；白鹭引擎 7 的展示作，也是 Wing 打开时的模板 | `action3d` | 一局的墨迹升空，在天空中聚成白鹭引擎 7 的官方标志，青色的 7 最后亮起，随后整局化作一幅水墨画 |
| 《五行照夜》（`five-lanterns`，Lanterns of the Five） | 竖屏卡牌对战，双方共用一块三消珠盘 | `cardbattle` | 相生连携时的全屏五行演出 |
| 《灯湾夜市》（`lantern-bay-market`，Lantern Bay Market） | 竖屏合成放置经营，一条河湾夜市 | `management` | 棋盘上方活的街景，以及接力绽放的烟花 |
| 《雾港借火人》（`fogharbor-lamplighter`，Fogharbor Lamplighter） | 横屏割草幸存者，对抗数百只雾潮敌人 | `survivors` | 武器进化演出，以及一扫整片敌潮的连锁放电 |
| 《潮光显影》（`tidelight`，Tidelight） | 竖屏光路解谜，六十关，每关都由求解器测试证明有解 | `levels` | 光束本身，以及一章的棋盘拼成的完整画面 |
| 《云灯守望》（`cloudlight-watch`，Cloudlight Watch） | 横屏 3D 浮空岛塔防，所有模型都用 Wing 的建模工具搭成 | `action3d` | 连锁闪电、划出弧线的炮弹，以及负山鲸的倒下 |
| 《一响千门》（`thousand-doors`，A Thousand Doors） | 竖屏物理弹射肉鸽，庙会里用爆竹打纸年兽 | `levels` | 爆竹在响廊里一响高过一响，以及两种满级爆竹合成进化 |
| 《灯痕诗社》（`lamplit-verse`，Lamplit Verse） | 竖屏肉鸽计分牌组，诗笺与印章 | `tabletop` | 花笺依次亮起、印章按序落下，墨晕满桌，总分烧穿目标 |
| 《一灯缀夜》（`stitch-of-light`，A Stitch of Light） | 横屏 2D 皮影动作闯关，三位侠客走过三幕 | `levels` | 首领血量过半时油灯摇晃，以及三侠剪影越过幕布合击 |
| 《冰下还声》（`echoes-beneath-ice`，Echoes Beneath the Ice） | 横屏 3D 锁定对决，挑战冰湖的六位守关首领 | `action3d` | 时间几乎停住的完美弹反、首领换相时湖冰崩裂，以及侧面镜头的处决 |
| 《雾钟末班》（`last-fogbell`，The Last Fogbell） | 横屏俯视角 3D 单人撤离射击，雾中沉城 | `shooter3d` | 手电光柱切开浓雾，以及末钟十秒全城守卫涌向撤离光柱 |
| 《霞渡放鸢》（`kitewake`，Kitewake） | 横屏 3D 纸鸢卡丁车竞速，两座杯赛各三站 | `driving3d` | 最后一圈飞跃湖面大跳台、纸鸢张开，三级漂移加速，冲线时满天纸鸢 |

每个模板都由 OpenAI Codex CLI 在 Wing 工作室里按第一方书面需求完整做出，每个约三小时，用的是 AI 中心默认的思考强度；之后各做了一轮整理、一轮界面整理，以及按导读核对结果的最后一轮修正。导读和英文版设计文档由 Claude Code 根据模板文件写成。模板暴露出的 Wing 问题都在 Wing 里修好了：修改会带回 Agent 改过的文件夹和槽位，以及删掉的图片；数据表里某一行播放的音效会保留槽位；商店图标保留槽位；需求里写了“经营”的游戏从 `management` 骨架起步；3D 游戏自己搭的模型算作它的美术，不再导出成 `.glb` 放进槽位。

后六个模板于 2026 年 12 月 7 日和 8 日用同样的方式加入，每个都按整款游戏的需求做出。前四个在整理轮和界面轮之后，由 Claude Code 做了一次独立评审：对照需求、数据、测试和设计文档逐项阅读游戏，并写出最后一轮修正的要求；为了当天交付，《雾钟末班》改为只做一轮简短修正，处理 Wing 检查发现的三个问题，《霞渡放鸢》只做了模板标准整理。

这条流程的脚本放在 `scripts/templates/`，它的 [README](../scripts/templates/README.zh-CN.md) 列出了十个步骤：构建；整理轮和界面轮（`curate-requests.json`，由 `template-polish.mjs` 执行）；独立评审和最终一致性检查；在暂存副本上缩小美术；按标准检查；连同英文设计文档和导读导入游戏（可以先试运行）；加入 `FEATURED_TEMPLATE_IDS`；以及提交拉取请求。

### 从一句话到第一个可玩画面

用户可以只说“灯塔看守人要在星星落进海里之前接住它们”。Wing 保留原话。策划 Agent 先判断玩家做什么、画面会发生什么变化，再选机位、比例、姿态和辨识特征。比如侧视时，看守人举起的长柄网可以让玩家看清接星星的动作。改成俯视，就要把网圈和头部错开。这些选择都能修改，用户明确提出的要求和工程锁定项优先。

- **策划。** `first-look.mjs` 根据角色、动作、视角和手机显示条件选取简短的提示。Agent 根据完整语义判断谁承担主要动作，即使用户没有说“主角”。抽象解谜游戏可以只设计棋子和目标位置。策划沿用 `design.md` 的美术段落，为关键对象各写一行，例如 `- keeper：【主角】…` 和 `- star：【互动】…`。每行说明实玩视角、画面占比、动作、三个辨识特征、接触关系和一个需要避免的视觉问题。
- **制作。** 首次制作及其重试时，Wing 将每种标记下第一个互不重复的槽位描述作为设计数据传给制作 Agent，每条最多 360 个字符。Agent 据此制作模型或精灵，并填写可编辑的槽位提示词。未使用标记的工程沿用原有文档交接方式。整个流程不额外调用模型，也不增加确认步骤。修改已有角色时先查实际使用的资产和备用模型。
- **预览。** 美术面板新建 Agent 模型时也使用这套提示选择机制。槽位名称和描述与固定指引分开传递。继续使用原来的 JSON 配方、几何上限、本地预览和确认替换。局部精修仍只修改已有部件。改变拓扑结构要重新生成预览。
- **核对。** 普通 3D 自动试玩能采集到数据时，会记录一次已就绪和待加载的 glTF 槽位、备用对象以及最多三张画布的 CSS 尺寸和缓冲尺寸。等待替换时同一槽位可能也有备用对象。槽位状态不能证明物体出现在镜头内，也不覆盖任意直接绘制的网格。先核对实玩小图、常见转向和关键动作，再看特写。手机尺寸的浏览器视口不能证明真机性能。

### 在代码里建的模型

**从一句创意到会动的角色。** 创作者可以只说一句话。Wing 让策划先想清楚角色的情绪如何体现在动作上，比较两种轻重比例，选出游戏视距下值得保留的轮廓、连接方式和一处亮点。例如，赶路的信使转弯时，邮包可以慢半拍，从背后看也要让尾巴给信封留出空间。

1. 在 `design.md` 的美术段落里，主角和关键互动对象的描述可以加上 **【取景】**、**【动作】**、**【识别】**，分别写清镜头与轮廓、支点与收势，以及一种玩家能看到的失败情形。首次制作和重试都从工程读取这些信息。自动推断的选择可以改，旧工程没有这些标记也可继续使用。
2. 先定位主要体块和接触点。从实际镜头看动作两端以及肢体交叉时的前后遮挡。活动部件先找转轴，后加表面细节。脚掌撑地时，检查后摆幅度与这段时间角色前进的距离是否相符。设定需要静止或飞行时保留原意。
3. 普通 3D 自动试玩时，`server/action-study.mjs` 复用 `8-motion.png` 的四张原图。能追踪时，`8-motion-focus.png` 最多跟随两个投影锚点，每行一个对象，按从左到右的顺序查看。落脚、出画和命中前能往哪边躲要回到全景核对。局部图会带入背景，也可能截断大物体。没拍到的姿势仍待确认。

Wing 同时记录相机变化和截图前后的帧号。对于能唯一确定且不超过 256 个节点的代码角色，还会排除根节点，比较模型内部的局部变换。单个配件摆动也会改变这个信号，无法据此判定脚掌接地或节奏自然。切换场景、主体不稳定或资源切换时，对应行可能失效。没有可用局部时仍保留全景。制作和复核时都要求指出具体画面再提出修改。游戏运行时和截图次数保持不变。

工作室要求 Agent 为每类物体用代码制作完整的 3D 模型，即使没有画图工具或 3D 服务也要能直接使用。此前 Codex 把引擎的方块、球、圆柱和圆锥按猜出来的坐标堆在一起，每块都有自己的网格和材质。用 Wing 的检查去看 Codex 在 2026 年 12 月 5 日和 6 日工作室基准测试里做的四款 3D 游戏，51 类模型里有 16 类存在部件悬空、留缝、整个藏在别的部件里或超出三角形预算的问题；一类模型平均有 9.4 个网格，舞台上这些模型合计 1,346 次绘制（[`verification/wing-model-kit-baseline-20261207.json`](../../verification/wing-model-kit-baseline-20261207.json)）。

- **告诉 Agent 什么。** 美术说明列出三种造型方法和各自的用途：成批的场景、建筑和道具用建模工具的零件，动物和柔软的形体用距离场，主角和一切近看的东西用自己写的几何体。`m.mesh` 能把其中任何一种变成同一个模型的部件。说明只写目标、事实和限制，具体调用写在建模工具文件和指南卡片里。「让主角更精细一些」「make the hero finer」这类要求没有点名任何机制，以前选不到卡片。现在 3D 游戏遇到这类要求会附上代码建模的卡片：放得下就附全文，已有玩法配方和检查占着位置时只写出卡片名字（`studioGuidance`）。
- **建模工具。** 每个 3D 游戏都带有 Wing 的建模工具 `src/kit/model3d.ts`。Wing 在做出或修改 3D 游戏时从 `server/kits/model3d.ts` 写入（`writeModelKit`），Agent 改过的副本保持不动；这样的游戏在被修改时，会拿到更新的工具（见下文）。`defineModel(kind, m => { ... })` 用命名部件建一类模型：带倒角的方块、棱柱、收分柱、圆锥、多面球、穹顶、楔形、两点之间的肢体、旋转或挤出的轮廓、管子、随机切面的石块（`m.rock`），以及包住任意角点的实体（`m.hull`）。每个部件都贴着另一个部件摆放（`.ground()`、`.on(base)`、`.under()`、`.beside(other, side)`、`.alignTo()`、`.sink()`），可以镜像、排成一圈或一排，并且有名字。每类模型只建一次：它用到的每种材质（`matte`、`metal` 或 `gem`）各合成一个带顶点色、可用平面或平滑法线的网格，发光的部件另成一个；这一类的所有东西共用这些网格，`wing.slot3d` 的 fallback 返回 `kind.add(game, at)`。工具自己的名字都放在一个闭包里，因为导出时游戏的所有模块会合进同一个作用域。文件开头就是给 Agent 的说明，有一张“什么对象用什么工具”的表，附带一座塔、一个士兵和一个用自有几何体做的狐狸头三个示例，有测试按原样建出并检查它们。3D 骨架的初始模型也用它来建（`src/models.ts`）。
- **第 4 版的曲面。** `m.loft(sections, color, options)` 沿严格递增的 Y 轴连接 2–32 个椭圆截面 `[x, y, z, rx, rz]`，偏移 X 和 Z 就能弯曲造型。两个半径都应为正，只有首尾收尖时才可同时为零，且至少一个截面必须有宽度。默认参数为 `{ sides: 16, steps: 3, caps: true, smooth: true, budget: 8192 }`。每圈的 `sides` 为 3–48，每段的 `steps` 为 1–8。每次放样在分配曲面之前检查独立的三角形硬上限，取值 1–8192。整件模型默认的 3,000 个三角形是另一项复审阈值。`.smooth(degrees = 60)` 在各个部件内沿共享边平滑法线，角度阈值为 0–180°，设为零恢复平面着色。放样端盖保留硬边。
- **第 5 版：任意几何体。** 工具负责摆放、重复、上色和检查部件，而部件可以是任意几何体。`m.mesh(name, geometry, { color, material, smooth, uvs })` 接收游戏自己做的 `Geometry3D`，来源可以是 `createGeometry3D`、有向距离场、管子、合并结果或自己算出的数组。工具复制这份几何体，从不修改它；部件旋转、缩放、镜像和重复时，法线、顶点色和贴图坐标都会保留。使用同一个 `Material3D` 的部件共用一个网格；没有自带材质时，部件使用工具的材质，并入该材质的网格。自带贴图坐标或材质的部件不会被设定图上色，但仍计入人物轮廓。
  - `m.sweep(outline, path, colour, { twist, scale, closed })` 让轮廓沿曲线延伸，方向不会翻转。`m.extrude` 可带 `{ bevel, steps, holes }`，`m.ring` 可指定 `axis`。`part.onto(base, { from, at, sink, turn })` 从某一侧发出射线，把部件放到射线碰到的曲面上；什么都没碰到时会明确报错。
  - `.tint((point, normal, colour) => colour, { split })` 逐个顶点上色，图案需要时先把长三角形切开。在 `defineModel` 的选项里写 `{ occlusion: 0.6 }`，会在建模时一次性把缝隙处的顶点色压暗。工作量按次数而不是按时间计算，所以同一个模型在每台设备上看起来都一样；超过上限的模型保持原来的明暗，并写明原因。
  - 形状最多 96 边，球最高 4 级细分，石块最多 48 个角点。要求了却没有做到的内容记在 `kind.notes` 里。`.smooth()` 让一个部件变圆滑，`{ smooth: true }` 作用于整件模型的所有曲面部件。`.inside()` 标记本来就该放在另一个部件里面的部件。
- **材质与布光。** 根据画面占比、实例数量和帧率，可用 `defineModel` 的第三个参数给近景主体指定预算，例如 `{ budget: 18000 }`。也可以在 `wing.game.json` 的槽位里用 `role` 或 `budget` 说明（见下文的检查）。
- 可用 `.material('metal', { roughness: 0.28, metallic: 0.6 })` 区分表面质感。每种新材质可能增加绘制次数。小场地可在 `game.look` 后调用 `worldLook(game, { toneMapping: 'aces', exposure: 1, shadowExtent: 8, shadowRadius: 1.5, rim: { from: [4, 3, -6], color: 0x8acbff, intensity: 1.2 } })`。范围取单级阴影覆盖宽度的一半。切换画质或重启后再次调用。轮廓灯不投影，低档跳过。阴影和后处理由画质预设控制。
- **检查。** 游戏自己玩的时候，Wing 通过运行时的 `getStandIns()` 逐个画面读取尚未被文件替换的每个 3D 槽位的第一个本地模型，因为结束画面可能一个模型都不显示（`server/model-check.mjs`）。站在槽位里的东西都会读到：用工具建的模型按工具记下的部件来读，几类模型摆在一起时逐类读；游戏挂在上面的东西和其他本地模型按网格来读；一个网格有几种材质时按材质分开读，蒙皮按当前姿势读。游戏转动了工具模型的关节时，模型和挂在关节上的东西都按建成时的姿势读，设定图则画出当时的姿势。测量在工作线程里进行，Wing 可以继续响应，结果是一张部件之间的接触图。两个部件都填满自己的凸包时，用 GJK 方法算凸包之间的距离。碗、弯曲的放样这类部件，则借助包围盒树逐个三角形计算表面距离（`server/model-surface.mjs`）：悬在碗底上方的水果落在碗的凸包里，却什么也没碰到。
  - 不和任何部件相连的一组部件是 `FLOATING`（悬空）；站得最低的一组撑起模型，被点名的是另一组。定义时写了 `{ floats: true }` 的一类模型，可以悬在和它摆在一起的其他模型上方；
  - 模型尺寸 0.8% 到 3% 的缝隙是 `CRACK`（裂缝），比这更近的部件算作接触；
  - 从哪一面都看不见的部件是 `HIDDEN`（藏件），两个部件的角点全部重合、朝向也相同时，其中一个也是。Wing 在页面里画出每个模型，给每个部件涂上一种纯色，再数出它露出多少像素。一张图里能同时看到所有部件，绕模型一圈再加上从上方看的九张图，几乎就能看全。这九张图里没有露面的部件，再从 26 个方向和穿插其间的另外 54 个方向去找，最后凑近看。报告会说出它藏在哪个部件里；如果是几个部件合起来挡住的，例如六块木板拼成的箱子里的宝石，就说它被其他部件挡住了。沉到开口外壳下面、只能从下方看到一道边的部件也会报告。玻璃不遮挡后面的东西。在工具里标了 `.inside()` 的部件不会报告。只被几个部件合起来挡住的部件，有两种情况也不报告：一是同名的部件里有露在外面的，例如一排铆钉中被带子压住的那一颗；二是模型里有东西挂在关节上或自成一组，或者带有蒙皮、形变目标，换个姿势它可能就露出来了。页面画不出来时，Agent 会被告知哪些落在别的部件轮廓里的部件没有看过；
  - 装反的部件也是 `HIDDEN`，但修法不同。它的材质只画三角形的一面，而这一面朝里，玩家最多只能看到一道边，例如角点顺序写反了的铭牌。Agent 会被告知把角点的顺序倒过来，或者换用两面都画的材质；
  - 用工具建的模型底部偏离 y = 0 超过自身高度的 2% 是 `NOT_GROUNDED`（不着地），定义时写了 `{ floats: true }` 的除外；
  - 三角形超过预算是 `OVER_BUDGET`（超面数），只是建议。预算取工具模型自己的预算和 `wing.game.json` 里槽位预算中较大的一个：槽位可以用 `"budget"` 直接写三角形数，也可以用 `"role"` 说明角色，`hero` 为 18,000，`figure` 为 8,000，`prop` 为 3,000，`scenery` 为 1,500（`slotBudgets`）；都没有时为 3,000；
  - 未使用建模工具且网格超过八个的模型是 `MANY_MESHES`（网格过多）。

  单个模型最多读 200,000 个三角形，一个游戏最多读 80 个模型、合计 600,000 个三角形。没有检查的模型会连同原因一起列出。从文件加载的模型只报告尺寸、三角形数和绘制次数。几个槽位各用自己的名字显示同一个模型时，只检查一次。每个模型最多告诉 Agent 十个问题，连同部件和原因，其余的给出数量；Agent 还会听到模型在舞台上的开销，以及工具自己的提示。任何带有 `getStandIns()` 的页面都可以用 `checkModels(page)` 做同样的检查。

  在四个有 278 到 495 个部件的工具模型上，只按轮廓判断时有 85 个部件被说成藏件或重复绘制，看过之后只剩 9 个。另外八个 18,000 到 60,000 个三角形的模型由自建网格构成或从文件加载，过去只检查了其中两个，现在全部检查。在有显卡的机器上，检查和设定图合计每个模型不到 2 秒；检查一个 100,000 个三角形的模型时，Wing 停顿不到 0.1 秒。在同一台机器上，把一个游戏舞台上 54 个模型的所有部件找一遍用了半秒，不用显卡时用了一秒。Wing 自带的五个 3D 游戏里最慢的一个有 21 个模型，共 3,238 个部件，用显卡找一遍用了两秒。
- **设定图。** Wing 把模型画在一张图里，`6-models.png`：预算最高的排在最前，然后是有问题的，最多十二个，每个从四个方向看，放在它自己 y = 0 的地面上。这张图和试玩的其他图片一起交给 Agent。模型按游戏里的样子画，用它自己的几何、材质、贴图和着色器，光照不带颜色，天空浅、地面深，金属因此有东西可以反射。画不出来时改用角点的颜色来画，用逆转置矩阵把平滑法线变换到模型空间，图注会说明这一点。Wing 还在试玩的 `views/` 里单独存下排在最前的模型，960 像素见方（`<slot>-large.png`），以及最多八个模型的正面和背面，512 像素见方，3D 服务的命令行工具可以拿来做模型。
- **浏览器图形层拒绝的启动。** 在没有 GPU 的 Windows 执行机上，全新启动的无头 Edge 里，第一个启动 WebGL2 的页面有时会以 `WEBGL2_START_FAILED` 失败，而同一个游戏再试一次就能启动。试玩遇到这种启动时，会等一秒再试一次，并略去那次失败的消息（`openStage`），第一次的错误记在 `graphicsRetried` 里。游戏自己的错误不会重试；两次都被拒的启动会连同错误链里的每一层原因一起报告，舞台现在会记下这些原因；之后还附上浏览器图形层的情况（`server/graphics-info.mjs`）：浏览器版本，WebGL2 和 WebGL 的渲染器与厂商（浏览器提供 `WEBGL_debug_renderer_info` 时读取未遮蔽的名称），以及 WebGPU 能否拿到适配器。试玩报告和失败的测试显示的就是这条错误。每台 CI 执行机在运行测试之前，也会打印自己浏览器的这些信息（`scripts/browser-info.mjs`）。
- **风格。** 游戏有风格图时，Wing 在自动试玩中场上模型最多的那一刻截一张图，和风格图并排放进 `5-style.png`，两张图下面各有自己的色板：用 CIELAB 空间里的 k-means 聚出的颜色，按每种颜色在图里所占的比例排开。模型里与风格图每种颜色的距离都超过 24 的颜色（CIELAB，明度按一半计），会画在风格图里离它最近的颜色旁边；Agent 会听到这些颜色以及用到它们的部件和模型，所占面积大的排在前面。Wing 要求 Agent 说出与风格图最要紧的三处差别，涉及颜色、材质、造型、光照和画面里东西的大小，并改掉它们。
- **构图。** 普通试玩、手机视图检查和可选录制结束后，每轮带编号的 3D 试玩会在新的浏览器上下文中以 `quality=high&autoplay=1` 打开舞台（`captureComposition`）。2D 和里程碑之间的阶段性查看跳过这一步。Wing 在截图前后核对实际画质、是否绘制了三角形以及是否还有模型等待加载。`10-composition.png` 随试玩图一起交给 Agent，检查未通过时会注明缺图原因。搭建游戏的 Agent 和参与独立复审的 Agent 会对照普通试玩和可用的参考图检查轮廓、表面细节、光照、镜头和界面遮挡。性能数据仍来自原试玩，这张图无法证明真机的速度或画质。

方法来自对 Forma 的研究，它是用 Rust 写的面向 AI Agent 的建模引擎（[wrong-nebula/forma](https://github.com/wrong-nebula/forma)，提交 `e2c79480`，版本 0.4.5，GPL-3.0-or-later）：部件互相贴着摆放而不是按数字放，用一张部件接触图做确定性的检查、模型没问题时什么都不说，再把模型的视图交给能看图的 Agent。Wing 是 Apache-2.0，没有使用它的代码；建模工具、检查和设定图都是为 Wing 独立编写的。用同样的需求带着工具再做一遍，把模型的数字和设定图与这里对比，才是这次改动的衡量；这一轮要花 Agent 的额度，还没有做。

### 像这个游戏的模型

第五个官方模板「云灯守望」的每个模型都用工具来建，也都通过了检查；可是放在它的风格图旁边，看起来仍然像玩具。把同样的部件重画一遍，配上材质、底部压暗，再加上光晕和环境光遮蔽，效果好了一些：铜件像青铜，水晶会反光，夜色也更接近风格图。但它们看起来仍然像玩具。让它们和风格图拉开距离的是造型、比例和配色，平板一样的岛，以及东西在画面里画得太小。这些都是几何检查看不见的，也从来没有要求 Agent 去对比（[`verification/wing-model-look-20261207.json`](../../verification/wing-model-look-20261207.json)）。因此：

- **工具按风格来画。** 三种默认表面为哑光、`.material('metal')` 金属和 `.material('gem')` 宝石。同组中表面参数一致的兼容部件可以共用网格，细分材质可能增加绘制次数。早期一次实验把材质分为六种，模板的绘制次数从 74 次增至 212 次。模型底部比顶部暗（`{ shade }`，默认暗四分之一）。`m.rock(w, h, d, colour, { seed })` 与 `m.hull(corners, colour)` 用切面表现石头与水晶。`worldLook` 调节泛光、环境遮蔽、暗角、饱和度、对比度与曝光，不强制启用阴影贴图或后处理。额外灯光和材质的开销需在目标设备实测。
- **美术方向。** 建模前，Agent 参照创作者提供的参考和风格图（`assets/style.png` 或 `assets/style.svg`）确定镜头、造型、材质和光照，设置 `game.look` 和 `worldLook`。试玩后对比可用的视图，修正看得见的差异。
- **角色动作。** 工作室要求按实际镜头距离设计可辨认的姿势和轮廓，在轮廓转折处增加细节，活动部件绕关节转动。Agent 按目标设备分配细节，重复物体共享网格。有画图工具时可以参照设定图建模，没有时用几何造型、顶点色、材质和动作表现角色。外部模型可选。

这个模板的 Agent 曾自己扩展工具，加了用于悬崖的双面三角面和实例化道具。用到它们的模型，会在 Wing 覆盖工具后坏掉，所以 Agent 改过的工具仍归游戏自己所有（`server/model-kit.mjs`）：

- **版本。** 工具第二行写有 `// Kit version 5.`。只有 SHA-256 与已知原版一致的旧工具才会自动升级，包括第 4 版。判断是否提供新版时，没有版本行的工具按第 1 版处理。第 5 版之前的工具会把形状限制在 16 边、肢体 12 边、球 2 级细分、石块 24 个角点，而且不作说明。Wing 替换这类旧工具时，会在新工具里写入 `EARLIER_LIMITS = true`，所以仅仅升级不会改变任何模型的形状和三角形数，每类模型的说明会写出它原本要求的数值。只有最早那一版工具做的模型在升级后外观会变：那一版不压暗模型的底部，之后的每一版都会。只改这一行，不会让副本变成游戏自己的版本。
- **提供新版。** 修改一个自带旧版工具的游戏时，Wing 把自己的工具放在它旁边的 `.wing/studio/kit/model3d.ts`：游戏不从那里引用任何东西，修改结束时它也不会被带回游戏（`offerNewerKit`）。给 Agent 的任务会写明两样东西：新版多了什么，比如 `loft` 和 `smooth`；游戏的副本自己加了什么，比如 `facet` 和 `instance`。这两份名单根据各自导出的名字和类的方法读出。当这次修改涉及模型或世界的观感时，Agent 把新版功能合并到游戏的副本中，保留版本行和项目自己的扩展。合并后的工具写着新的版本号，在 Wing 的工具再次更新之前，不会再收到新版。

通过 Wing 的修改流程，先把这个游戏自带的工具换成这一版，再提出按风格图重做模型，Codex 用 36 分钟重做了「云灯守望」的模型（[`verification/wing-model-look-rebuild-20261207.json`](../../verification/wing-model-look-rebuild-20261207.json)）。它给部件设了 64 次材质，切了 60 个多面体石块和凸包。浮岛变成了青苔覆顶的深色多面体断崖，关门变成了石拱门，敌人变成了多面体的狐狸和披红鞍布的犀牛。模型里离风格图太远的颜色从六种减到两种，规则测试和自动试玩仍然通过。画出来的 18 类模型从 74 次绘制增加到 138 次，平均每个模型的三角形从 366 个增加到 598 个。它们仍然比风格图粗糙，在游戏的观看距离下也画得偏小。根据描述从头做出的游戏用上这套工具后的效果，还没有测量。

### 照设定图建的角色

用部件拼出的角色，试过材质、明暗、卡通分阶加墨线和整体画面调色之后，离风格图仍然很远。差在它的轮廓和画在身上的细节，这是平涂颜色给不了的。2026 年 12 月 9 日，用三种做法重做了「冰下还声」的第一个守关者，并在游戏的同一帧里对比（[`verification/wing-model-sheets-20261209.json`](../../verification/wing-model-sheets-20261209.json)）：

- **由 3D 服务生成。** 把风格图里的三视图重绘干净后，Tripo 用约三分钟、145 点做出带贴图、骨骼和四段动作的模型，贴图缩到 1024 后共 2.8 MB。它的造型最接近风格图，但动作不是游戏的：它叫 `hurt` 的动作是倒地后在地上停 13.9 秒，每次受击都会播；它没有桨，比替身矮，而且朝向 +x。
- **代码建模，按设定图上色。** Codex 用它的画图工具，参照风格图在 52 秒内画出守关者的设定图：正面、左侧、背面并排在纯色背景上，每个人物约 870 像素高。从三个方向叠到设定图上，原版模型的重合度（交集除以并集）是 0.567、0.539、0.576，检查还指出了问题在哪：斗笠宽 2.4 倍，胸和腰宽 1.8 到 2.1 倍，小腿粗 2.1 倍。把这些数字和叠图交给 Codex，它用 234 秒改好守关者，重合度变为 0.726、0.598、0.747。改用程序把模型往设定图上拉，只到 0.625、0.643、0.605，而且因为只动了网格、没动骨骼，跪下时小腿会和身体错开。Codex 改过的守关者按设定图上色后，就是设定图里那个草编竹节的角色，动作仍是游戏自己的。

于是：

- **设定图。** 对于画面里的重要角色，具备画图工具的 Agent 会绘制 `assets/<id>-sheet.png`：按风格图的画法把角色画三遍，并排放在纯色、平整的浅灰背景上，依次是正面、左侧（面朝画面左边）和背面，三者一样高、脚底在同一条线上，双臂稍离开身体，不画手持物、地面线、影子和文字。Agent 把它声明为 `sprite2d` 槽 `<id>-sheet`（不抠图），并按设定图的姿势和比例建模。
- **上色。** `kind.paint(wing.asset('<id>-sheet'))` 用设定图给同类模型上色，之前已加入场景的也一起上色（`server/kits/model3d.ts`，从工具第 3 版起提供）。工具先从设定图读出三个人物：和背景差得多的像素算人物，补上笔画间的小缝，填上画里的小洞、保留两腿之间的空隙，只留最大的一块。每个三角形在比夹角余弦 0.35 更正对它的视图里，选第一个能覆盖它中心的视图，按高度和人物像素与模型的中位列对齐后投上去；中位列不会被伸出的手臂拉偏。没有视图正对它、或它落在所有正对视图的人物之外时，整片只取中心那一点的颜色，否则会出现拉长的笔画或画错的图案。人物之外的像素取最近的人物像素的颜色，所以伸出轮廓的部件也拿到画上的颜色。四个视图拼成一张贴图；上色的网格得到贴图坐标，顶点里保留明暗（脚下更暗），材质也保持不变，所以游戏的受击闪白照常出现。会发光的部件和标了 `.held()` 的部件（设定图里不画的剑、桨等）保留原色，单独成网格。在页面里，用 1672×941 的设定图给模型上色用了 246 毫秒。自己搭角色网格的游戏（比如用骨骼绑定），用 `kind.painting` 拿到贴图，以及按骨骼偏移算出的三角形贴图坐标。页面读不了图片时，`paint` 返回 false，模型保持原色；设定图读不出三个人物时也不上色，错误会留给检查。
- **和设定图比对。** 试玩之后，Wing 从工具包读出每个已上色角色的设定图，从正面、左侧、背面画出模型的剪影（不含手持物），每张和设定图里的人物一样高（`server/model-check.mjs` 的 `readSheets`）。在 Node 里，两者按像素的中位列对齐后比较（`compareSheet`）：每个方向的重合度；把高度分成十六段，每段模型宽度与设定图宽度之比，以及那一高度最宽的部件；正面的三个高度：靠近顶部最宽的一行、它下面最窄的一行，以及两腿间开始分开的地方。三个方向的重合度都在 0.8 以上、且没有一段低于 0.8 或高于 1.25 的角色不会被提到。其余角色画进 `7-sheets.png`，每个一行，两者都有的地方是灰色，只有模型的是红色，只有设定图的是蓝色；Agent 会收到它们的重合度、基准高度和各段宽窄，以及点到的部件，并被要求按设定图的姿势移动、缩放这些部件，直到两者重合。读不出的设定图会连同错误一起被点名。
- **已经建好的角色。** 「冰下还声」的七个角色先建了模型、后画设定图，并且由游戏自己的骨骼驱动：每个动作都从模型的静止姿势转出来，而静止姿势里双臂是张开的。第一版设定图把双臂画成垂在身侧，上色时手臂就被涂成了衣服的颜色。按模型自己的姿势重画设定图（把姿势和风格图一起交给画图工具），再让模型贴合新设定图后，七个角色从三个方向和设定图的重合度都在 0.72 到 0.87 之间，手臂也拿到了袖子和手的颜色。所以每次试玩后，Wing 为每个用工具包建的角色画出姿势：槽位是角色（`wantsRig`），或者已经按设定图上色；同一类模型只画一个槽位，最多八个（`server/model-check.mjs` 的 `drawPoses`）。姿势图存为 `6-models.png` 所在文件夹里的 `views/<slot>-pose.png`，1280×720，画的是这类模型自己的部件、在设定图投影所用的坐标里，不含手持物；按设定图的排法画正面、左侧和背面，三者一样高、脚底在同一条线上，浅灰底上的灰色剪影。工作区的指引要求：已经建好的角色，设定图要按这个姿势画。Agent 会收到两类角色的姿势图路径：还没有设定图的，以及设定图和模型差得远或读不出的；后者如果设定图画的是另一种姿势，应重画设定图，而不是去挪动绑了骨骼的角色的部件（[`verification/wing-sheet-pose-20261209.json`](../../verification/wing-sheet-pose-20261209.json)）。
- **上色后的角色。** 工具包把已上色模型的贴图，以及部件顶点在贴图上的位置，记在 Wing 读取的模型信息里（`painting`，和 `sheet` 并列）。`6-models.png` 会把这类模型画成上色后的样子：既不发光也不是手持物的部件，按自己的顶点贴到图上，保留明暗（脚下更暗），和游戏里画出来的一样。它的标签和 Agent 读到的说明都会注明已上色。

### 工作区里的模型

通过 API 使用的模型不能打开文件、不能运行工具，所以过去只能以一条消息交出整个游戏。工作区开启时，在「AI 模型中心」配置了密钥的模型排在 Codex 和 Claude Code 之后，也在自己的文件夹里编写，除非「AI 模型中心」要求只用本机 Agent（`server/model-studio.mjs`）。它的每个回答都包含一个 `json` 代码块，列出要做的动作；Wing 在文件夹里执行这些动作，再把结果告诉它：

- **动作。** `list` 列出文件夹，`read` 读取文件（一次最多 60,000 个字符，可用 `offset` 和 `limit` 指明从哪一行起、读多少行），`search` 查找文字，`write` 写入整个文件，`edit` 修改文件中的一处（被替换的文字必须恰好出现一次），`look` 查看 3D 游戏的模型，`done` 用一行中文说明完成了什么。
- **范围。** 所有路径都限制在文件夹之内。它可以写 `src/` 下的 TypeScript 模块、`tests/` 下的规则测试、`assets/` 中的 SVG 图片和 JSON、`tuning.json`、`tables.json`、`wing.game.json`、`plan.json` 和 `design.md`；其他文件 Wing 一律拒绝，并告诉它原因。
- **轮数。** 一个请求最多 40 轮。每一轮完整发送请求和最近六条，更早的缩短：模型写过的文件只写明路径和行数，需要时再读一次。连续三个回答里都没有动作时，这个请求结束。
- **图片。** 如果所用的服务能读图，它会像 Codex 一样收到创作者的参考图、风格图和试玩截图，而且一个请求的每一轮都带上：每一轮都是单独的一次问答，只在第一轮给图时，它写代码的时候已经看不到图了。它在一个回答里查看模型得到的图片（最多最后四张）只随下一轮发送。


新游戏、修改和重新生成，它都与本机 Agent 走同样的计划、里程碑、检查和试玩，创作者看到的名称是"主模型 (服务名)"。

### 测量与回放工作区

`scripts/studio-benchmark.mjs` 用真实的 Agent，按一组描述、通过工作台自己的接口制作游戏。它为每个游戏计时，记录 Wing 的进度、试玩截图、试玩按过的按钮、画在其他文字上的文字、承诺以后再做的文字、自动游玩（包括出现过和没出现过的画面，以及最低帧率）和系统检查，并可以用 `--grow` 继续搭建后面的里程碑。它同时按字节和行数统计游戏的模块，因为 Agent 写的行很长：一个 63 KB 的游戏只数出了 366 行。它会消耗 Agent 的额度，所以不属于测试；结果里不出现输出文件夹以外的路径。它第一次用 Codex 运行，就发现了测试里的替身 Agent 没有暴露的三个问题：`plan.json` 开头的 BOM；用相对路径加载的图片，舞台无法提供，游戏因此停下；以及通过辅助函数使用的图片槽位被 Wing 去掉了。描述里可以给出原作的规模（`original`：字节数、模块数、测试数、素材数、引擎入口数），结果就会记下与原作的差距，并列出 Wing 运行游戏规则测试的结果、设计文档的美术清单、游戏导入的引擎入口和 Agent 使用的模型；`report.md` 把这些整理成一张表。

设置 `WING_STUDIO_RECORD`（测量脚本中用 `--record`）时，Wing 把 Agent 的每一轮录在每次工作区运行各自的文件夹里。它写的文本文件按仓库的文本规范保存；`turn-<n>.json` 记录它收到的请求、它的回答、它删除的文件、带 BOM 或用 CRLF 换行写出的文件，以及它画的图（只记名称和大小）。测试里的替身 Agent 可以回放这样的录制（`FAKE_AGENT_REPLAY`），这样真实 Agent 写出的游戏不需要 Agent 本身，也能在测试中走完整个工作区流程。

`scripts/studio-replay-fixture.mjs` 把一份录制整理成回放：新游戏整理为两轮，即它的计划，以及经过检查和试玩后 Agent 最终留下的游戏；之后搭建的一步整理为一轮。一项测试回放 `tests/fixtures/replays/` 下的每一份录制。
- **样例。** `autumn-fox` 是骨架与自动游玩改动之后那次测量中，Codex 写出并搭建了第二步的平台跳跃游戏。它搭建第二步时，有一个模块是带 BOM、用 CRLF 换行写出的。
- **记录。** 那次测量和改动之前的一次，记录在 [`verification/wing-studio-benchmark-20261205.json`](../../verification/wing-studio-benchmark-20261205.json)。
  - 改动之前，四个游戏中有三个在启动时就停下，策略游戏是在没读到计划的情况下做出来的。
  - 改动之后，四个都能启动；计划为每个系统都写了检查项，四个中有三个自己玩到了结局。
  - 经营游戏在 20 秒内没有过完一天。

### 在工作区里修改

以一条消息完成的修改，是对 Wing 为它挑出的几个模块做“查找并替换”的补丁。编写者既看不到补丁被应用，也看不到游戏运行；曾有编写者在 Wing 已经应用补丁之后，仍在总结里写“补丁尚未应用或进行游戏运行验证”。所以 Codex 和 Claude Code 修改模块化游戏时，也像编写新游戏一样，在游戏的副本上完成：

1. **副本。** Wing 把游戏复制到一个单独的文件夹，不带 Wing 自己的记录（`.wing/`，其中的开发日志和还没补回的数据文件除外）、`design` 文件夹、`wing.project.json`，也不带各个 Agent 会从所在文件夹及其子文件夹读取的设置和说明，无论它们在游戏里的哪一层（见[Agent 能读写和运行什么](#agent-能读写和运行什么)）。`design` 文件夹里的图和一页说明会带去给 Agent 看，但不放回来。副本中再加上任务、引擎资料、玩法基因、带批注的画面和附带的图片，以及列出游戏槽位的 `wing.game.json`，文件夹里的每张图都按文件标出。任务包括创作者的要求、在舞台上点选的对象、游戏最初的描述、Wing 对这个游戏和创作者的记忆，以及创作者锁定的手感参数。任务要求把要求的改动完整做出来，只改要求的部分，游戏的其余部分保持现在的玩法。
2. **Agent 修改副本**，使用的工具与编写新游戏时相同，最后用一行中文回答玩家能看到的变化。
3. **检查和试玩。** Wing 按引擎的类型声明检查代码（游戏原有的问题不算这次修改的），试玩一次副本，并把截图接着交给同一个 Agent 会话，问它改动有没有显示出来、能不能用，以及原来能用的地方有没有被改坏。「AI 模型中心」设置中的 `studioReviewRounds` 为 0 时跳过试玩。
4. **放回游戏。** 改动和新增的模块与规则测试、删除的模块与测试、`assets/` 中新增和改动的文件、`tuning.json`、`tables.json`、`plan.json` 和 `design.md` 放回游戏，Agent 新加的槽位并入游戏的槽位。锁定的手感参数保持原值。副本随后删除。Agent 没有改动任何文件时，不生成新的修订版本。
   - **这期间创作者也改了东西。** Agent 在副本里工作时，创作者可以照常改游戏。滑块、数据表的行、图片槽位、商店页和游戏名，会和 Agent 的改动合到一起（`server/edit-merge.mjs`）。同一处两边都改过的，以创作者的为准，回复会点名是哪些滑块、哪张数据表、哪些槽位、商店页的哪一项。同一个模块、同一个规则测试或 `design.md` 两边都改过，行没有编号的数据表两边都改过，或者这期间游戏换到了别的版本，就合不到一起，什么都不放回（409 `PROJECT_CONFLICT`，数据表是 `TABLES_CONFLICT`）。这时 Agent 的那份副本留在游戏旁边的隐藏文件夹 `.wing-conflict-…` 里，报错会写明位置，最多留最近五份。

回复先是 Agent 的那一行话，然后是 Wing 做了什么：放回了几个文件（列在回复下方）、引擎检查是否通过，以及最后一次试玩看到了什么，包括 Agent 在试玩后是否又改过游戏；改过的话，还有 Wing 再试玩改后的游戏时看到了什么。用补丁完成的修改，Wing 改完也会跑一遍游戏的规则测试；回复会补充说明改了哪些模块、测试结果怎样，以及这次没有试玩。两个 Agent 都失败时，其他 Agent 和模型照旧以补丁作答。

### 一步步把游戏做完整

计划里还有里程碑没搭建的游戏，通过修改一步步长成，每次一个里程碑：

- **路线图卡片。** 不论副导演的模式如何，副导演台都把下一个里程碑放在最前面，显示为“🧱 下一步 · 第 k/n 步”，并写明这一步要做什么、包含哪些系统；任务卡的其余内容在路线图里点开看。按钮“搭建这一步”会带上里程碑的序号 `milestone` 发出修改，创作者在导播台里已经写下的话、附的图、画的批注和选中的对象也一起带上。这时按钮会写明“带上这句话，做第 N 步”，只有批注或附图时写成“带上批注”或“带上附图”；等这一步搭好，写的内容才会从导播台里清掉。同一个按钮在游戏体检里也有（“搭建下一步”）；输入框上方也有一个（“做下一步”），旁边写着“先试这一下：…”，也就是最近搭好的那一步请创作者试的事。这张卡片不能作为偏好被忽略。以前导播台上给每个游戏都一样的固定按钮已经去掉。
- **用话说。** 「继续搭建」「做下一步」「下一步」或单独一句「继续做」，也表示要搭建下一个里程碑，写在一句话的开头或结尾都可以（`server/creator-requests.mjs`）：「敌人太快，继续搭建」会搭建下一步，并把「敌人太快」作为创作者自己的话交给 AI。后面跟上第几步或那一步的标题也能认，例如「继续搭建第 3 步」。问句和否定句（「要不要做下一步？」「先别继续搭建」）不算，因为创作者还没有决定要做；「继续做战斗的特效」仍按修改处理。有几种情况只照实回答，不动游戏，也不建任务：点名的那一步已经做好，排在还没做的步骤后面，或者已经不在路线图上；正在用不会写代码的内置模式。那一步已经做好、创作者还说了别的话时，那些话按修改来做。
- **路线图。** 卡片下方的“路线图”列出各步，每一步都能点开看任务卡：“做完你能玩到什么”（`build`）、“做到这些才算好”（`pass`）、“请你试”（`trial`）、“这一步先不做”（`leave`）和“最偷懒的打法最多能到哪”（`lazy`）。还没搭建的一步，可以和相邻的、同样没搭建的一步交换位置（↑ ↓），也可以先不做；还可以加一步，写上标题和要做什么（`POST /api/projects/:id/roadmap`，`action` 为 `up`、`down`、`skip`、`restore` 或 `add`）。先不做的一步连同任务卡和只有它才搭建的系统一起留着（`plan.aside`），随时能放回来；以前跳过就没有了。计划里写着以后再说的内容（`later`）列在旁边，加进路线图后就从那里去掉。最后一步还等着收尾时，加的一步排在它前面，否则排在最后。项目的 `plan` 和游戏的 `plan.json` 一起改，`plan.json` 中 Agent 写的其他内容保持不变；不能做的改动以 `ROADMAP_INVALID` 拒绝；要改的那一步已经不在了（例如在另一个窗口里收起来了），以 `ROADMAP_CHANGED` 拒绝。游戏正在搭建时，路线图不能改。在专业模式下，点开已搭建的一步还能看到它的记录：当时请 AI 做了什么、它怎么回答，以及 Wing 看到了什么（`GET /api/projects/:id/steps`）。路线图旁边的“开工前说好的”会打开游戏开工时依据的那一页说明（`GET /api/projects/:id/brief`）。
- **请求。** Agent 收到的内容和新游戏搭建一个里程碑时相同（见[怎样拆成里程碑](#怎样拆成里程碑)）：任务卡、它的系统和这些系统接在哪里、`design.md` 对它的要求、游戏现在有什么，以及上次检查没解决的问题；要求把它接进现有游戏：读写游戏状态，带上它需要的画面，保留之前里程碑做好的内容和创作者改过的地方。最后一个里程碑还要补完声音、新手引导、开始画面和结局。创作者自己的话附在后面，与任务卡不同时以创作者的话为准。这次修改和其他修改一样，在副本上完成，经过检查和试玩。以补丁作答的编写者会直接看到图片，不会被要求写测试，因为它写不了。
- **计划。** AI 写完这次修改后，这个里程碑就记为已搭建。项目的 `plan` 跟随修改后的 `plan.json` 更新：修改中加了系统，计划里也会加上；之前搭好的里程碑仍记为已搭建。搭建里程碑时，Agent 只能改后面几张任务卡，计划的其他内容不能动（`holdPlan`）；创作者在步骤之外要求的修改，可以按创作者的意思改计划，已搭建的仍记为已搭建。回复说明搭建了哪一步、请先试哪一下，列出各步，并写明下一步。不搭建里程碑的修改，回复不提要试哪一步。
- **退回去。** 不满意的一步，可以用「手感与配表」最下面的「撤销上次 AI 修改」一次退回：代码、画面、数据和路线图一起退；还能撤销时，回复会这样提示。只有真能退回去时才有这个按钮：之后游戏又改过，它就不显示；改回原样，它又会出现。撤销要用的记录压缩保存，所以源码有几百 KB、改过很多版的大游戏也能撤销。
- **回到某个版本。** 每一步也是一个修订版本。除了代码和手感参数，版本里还存着规则测试、数据表、设计文档、槽位、路线图和设定集里 Wing 写的几行（`server/project/revision-files.mjs`、`server/project/history.mjs`）。回退时它们一起退，后来的步骤带来的模块和测试也会去掉：以前从游戏里退掉的里程碑仍记为已搭建，再也不会被提出来。创作者自己加的步骤、收起来的步骤，以及上传或付费做的图、模型和声音都留着。舞台布局和商店页由创作者自己安排，只有中间重新生成过游戏时才一起退。旧版 Wing 存下的版本没有存全，没存的东西保持现在的样子，还原前的预览会说明（`roadmapStays`、`filesStay`）。游戏正在搭建时不能回退，但仍可以在副本里打开某个版本。

### 重新生成游戏

「重新生成这个游戏」「重做一遍」“regenerate”这类请求，在没有批注、没有点选、没有附件时，表示要重新生成整个游戏，而不是修改（`regenerateRequest`）。请求后面接着写的内容，例如「重新生成这个游戏，节奏快一点」，会一并带上；只重做某一部分的请求，例如「重新生成主角的图片」，仍按修改处理。

- **之前。** 工作台先为整个项目存一份快照，标签为“重新生成前”。
- **编写者**按编写新游戏的方式（优先在工作区里）来写，依据是游戏最初的描述、创作者开工前定下的东西（`design` 文件夹里的说明和图）、创作者之后提过的要求（最近 12 条；「继续搭建」这类请求只取其中创作者自己的话）、自己加的步骤、收起来的步骤、现在的名字和这次的补充。新版本的计划会接着记下自己加的和收起来的步骤，没有计划时先记在工程里，所以连着重新生成几次也不会丢。游戏保持原来的维度、横竖屏方向和 `build` 选择：先做核心的游戏，重新生成时也先做核心。
- **游戏**保留它的 id、名字、`assets/` 中的图片、锁定参数和 Wing 对它的记忆。新的模块、手感参数、数据表、槽位、设计文档、计划和规则测试替换旧的，商店页也用新的，其中创作者自己填的编号和链接保留；布局清空。以前旧的规则测试会留下来，然后因为模块已经不在而失败。设定集里记的规模、系统这类做法换成新游戏的，创作者自己写的内容保留。新版本是下一个修订版本，旧版本留在修订历史里。

没有 AI 时，请求以 `AI_UNAVAILABLE` 拒绝，不会用离线玩法顶替这个游戏。

### 白鹭 5 游戏

一次导入把 [Egret Migrate](../../tools/egret-migrate/README.zh-CN.md) 1.7.1 当命令来运行，每次都是一个单独的进程，停止时连同它的浏览器一起结束。旧工程的任何东西都不会载入服务端。Wing 主目录的 `imports/<id>/` 里，`import.json` 记着导入做到哪里，`study/` 放着画面，还有最近几次对照。中途关掉 Wing，再打开时这次导入是停下的状态，可以接着做。

- **工具**（`migrate-tool.mjs`）。在仓库里运行时用 `tools/egret-migrate`。装好的 Wing 从 npm 把 `@egret/migrate` 1.7.1 和 TypeScript 5.9.3 下载到主目录的 `tools/`，逐个按 `dist.integrity` 核对；编译器还要和迁移工具核对过的那一份摘要一致。新导入的工程使用引擎 7.7.0。Wing 自带的引擎版本匹配时直接使用，否则通过 `EngineVersions` 获取 7.7.0。每个工具都用路径写给命令，命令不会到旧工程里去找。
- **检查**（`egret5-check.mjs`）只读文件夹，不运行任何东西：是哪个工程，有没有源码和引擎模块，版本够不够新、能不能运行原作。工具后来自己拒绝的情况，也换成好懂的话，和它的原话放在一起。
- **看原作和建工程**（`egret5-import.mjs`）。`study` 在断网的无头浏览器里运行原作。运行不了的工程仍然可以建，但要等原作运行过、对照过，这次导入才会算作完成。每条命令都写进一个新的文件夹，Wing 意外退出后还在运行的旧命令因此弄不坏下一次的结果。`rewrite` 的文件夹 Wing 不会列出来，写完整了才变成工程。工程有第一个版本“白鹭 5 导入基线”，对话里的第一条说明游戏还没有重写。接着做时，只要旧工程文件的名字、大小和时间都没变，就沿用拍好的画面；它自己的工具生成的东西不算。没有画面时建好的工程，等原作运行过以后，画面会放进 `design/original/screens`，工程里别的东西不动。
- **一轮轮重写**（`egret5-rewrite.mjs`）。先留一个备份，Agent 就在工程文件夹里写；一次最多 40 轮，同一个会话最多五轮。请求里点明文件夹中的说明、计划和台账，说明在 Wing 里有什么不同（它自己不运行命令，步骤脚本放在 `design/steps`），再列出上一次检查的结果：类型错误、没通过的测试、工具不认的台账条目、对照的文字和差得最多的三个画面的图，以及还有条目没着落的文件。通过接口调用的模型，除了任何游戏里都能写的文件，在这里还可以写台账和步骤脚本。
- **每轮之后的检查**：类型检查、游戏的测试、导出网页版，再用全部步骤脚本运行 `egret-migrate review`。台账都有着落、画面也一致时，再换两种屏幕各对照一次。有条目有了着落、有画面更接近、有错误消失，这一轮就算有进展；连着两轮没有进展就停下。
- **步骤脚本**（`egret5-steps.mjs`）是 Agent 写的程序，而 Egret Migrate 会把要播放的文件载入自己。所以交给它的是 Wing 的文件，再由这个文件在带 `--permission` 的 Node 进程里运行 Agent 的脚本：那个进程只能读 `design/steps` 的一份副本，没有网络，读不了别的文件，不能启动进程，也看不到 Wing 的环境变量。播放器的调用走一条通道，要在页面里运行的函数以文本传过去。
- **完成**的意思是：台账每一条都有着落，最后一次对照连同另外两种屏幕都通过，而且对照的就是现在这个游戏，这由 `src/`、`assets/`、数据文件和台账的摘要判断。怎样算有着落由 Egret Migrate 决定：没写位置、写的位置不在游戏里，或者少了原因的条目，都算没有着落，工作台会列出来。工作台只看导入记录，不看 Agent 怎么说。没到这一步就结束的重写，算作没有做完的构建。
- **报告**在显示时带有内容策略，只允许它自己的样式和图片，不允许脚本。通过 Wing 只能读到导入的画面和报告，读不到旧游戏的网页。

### 玩法基因

[玩法基因](GAMEPLAY-GENES.zh-CN.md)介绍案例、适配条件和试玩方法。写作 Agent 最多选出四个已有标识，也可以不选。工作台还会根据当前操作、类型及入口可达模块审查这些建议。旧卡片接口使用同一排序的前两条。

- `gene-fit.mjs` 标记疑似已有的机制和缺少的前提。`gene-discovery.mjs` 在本机检查已支持的事件与状态写入。是否加入本机库由创作者决定。
- `GET /api/projects/:id` 返回 `geneLab`。向 `POST /api/projects/:id/iterate` 提交 `geneId`、`geneVersion` 和展示的提示。服务端复核当前建议，使用自身生成的任务说明，在工程副本上执行，并要求运行代码有变化。对照工程的引用包含与目录绑定的身份标记。
- `POST /api/projects/:id/gene-feedback` 使用相同的标识与版本，操作为 `hide`、`restore`、`learn`、`forget`、`keep` 或 `reject`。返回 409 时重新读取工程。明确保留或否决后才影响同类游戏的排序。工程隐藏记录与可复用标识写入 Wing 用户目录下的 `gene-notebook.json`。旧版 `.wing/genes.json` 的隐藏项可恢复，历史采用和全局票数不作为试玩凭据。

### 暂停画面上的批注

游戏暂停时，创作者可以用画笔圈出或指向画面上的东西，也可以用钉子工具放置编号批注钉，最多 12 个。导播台列出每个钉、它下面的对象，以及一个填写「这里要改什么」的输入框；批注可以逐笔撤销，也可以全部清除。按 Esc 退出画笔或钉子工具。批注只属于暂停的那一帧：游戏继续、重开或重新加载时会被清除。

从导播台带着批注发出的修改请求附带 `marks`：画上批注的那一帧（JPEG data URL）、它的尺寸和时间点、圈画的笔数，以及每个钉的舞台坐标、钉下的对象和说明。

- **画面。** 引擎不保留绘制缓冲，在两帧之间读取画布只会得到空白。舞台在动画帧回调中、引擎画完之后合成画面，取页面上的所有画布；3D 游戏的世界画在单独的一块画布上。时间轴快照和 Alt+Space 截取的灵感瞬间也按同样的方式截取。
- **请求。** `server/canvas-marks.mjs` 校验批注，并告诉 AI 这一帧在什么时间点标注，以及每个钉的位置、钉下的对象和说明。它还说明红线和编号钉是创作者加的标注，不是游戏内容。
- **图片。** 带批注的画面和这次修改附带的每张图片会写入为这次修改创建的临时文件夹。Codex 通过 `--image` 收到图片；Claude Code 会被告知图片的位置，并可以读取所在文件夹；模型以附件形式收到图片。修改写完后，临时文件夹即被删除。

修改请求需要一句话，或至少一个批注钉上的说明；无法使用的批注以 `MARKS_INVALID` 拒绝。这两项检查都在复制模板之前进行。

## 7. 资产槽位

项目的 `slots.json` 列出创作者可以在「🎨 换美术音效」面板中替换的美术和声音。每个槽位都由游戏以相同的 id 使用：

| 类型 | 游戏中的用法 | 替换后改变什么 |
| --- | --- | --- |
| `sprite2d`、`spine2d` | `wing.slot2d(id, …)`；需要多次绘制的图片用 `game.image(wing.asset(id), …)` | 槽位位置上绘制的图片、序列帧或 Spine 骨骼。通过 `wing.asset` 绘制的图片，舞台会重新加载来显示新图。 |
| `model3d` | `wing.slot3d(id, { fallback, … })`，每个东西调用一次 | 游戏先显示代码模型。可选的 `.glb` 或 `.gltf` 文件替换其外观后，原物体继续作为逻辑替身。Wing 把文件模型缩放到替身的包围盒内，跟随替身的位置、绕三个轴的转动、各轴的大小和 `visible`。游戏仍然移动替身、用替身做判定：替身是引擎的物体时，Wing 只隐藏它的绘制，所以会跳过隐藏物体的 `game.near`、`overlaps`、`hits` 和 `pushOut` 仍然能碰到它；它的 `visible` 仍由游戏决定，并随之显示或隐藏模型。游戏给替身设的点击（`game.onTap`）会转给它的模型：此前 3D 策略地图上的城池一旦有了模型就点不动了。模型自带动画片段时，每个副本各自播放，副本里的蒙皮网格会重新绑定到副本自己的骨骼上：替身站着时播放待机，走动时播放行走，`wing.act(thing, 'attack' | 'hit' | 'die' | 'jump' | 'cheer')` 要求的动作按同名片段播放；片段比这个动作应有的时长更长时会加速，在时限内播完（攻击 1.2 秒，受击 0.6 秒，跳跃 1 秒，欢呼和倒下 2 秒），因为服务的动作片段是为了展示做的，一段 6.6 秒的挥砍看上去就像站着不动。没有对应片段的模型自己做出这个动作（前冲、受击晃动、倒下、跳起），走动时上下起伏。用代码搭建的角色可以带自己的 `clips`：在文件模型占据位置之前，Wing 按同样的规则在它的骨骼上播放；没有对应片段的动作仍由游戏自己完成。带动作片段的模型（角色）按替身的高度缩放：替身的包围盒可能包含它拿着的武器，而角色模型本身没有，按包围盒缩放会让它矮一截。游戏在自己的替身里移动的零件无法传给别处生成的模型，所以任务说明要求 Agent 在移动零件的同时调用 `wing.act`。 |
| `audio_sfx` | `game.sfx.play(name)`、`game.sfx.loop(name)` | 播放该文件，代替槽位 `sounds` 中列出的每个声音，音量和音高按游戏的要求，并跟随玩家设置的音效音量；没有 `sounds` 的 `sfx-<name>` 槽位替换 `<name>`。其他声音不变。游戏循环播放的声音会把该文件一遍遍地播放，音量和音高按这个循环的设置，游戏播放中改了也跟着变，但没有左右声像。播放中给槽位放入文件或清空槽位时，它会在该文件和引擎自己的声音之间切换；游戏或舞台暂停时它也暂停；游戏停止它，或重启结束引擎的循环声音时，它就结束。Wing 此前只替换播放一次的声音，霞渡放鸢因此去掉了引擎声、漂移声和风声这三个循环声音的槽位。 |
| `audio_bgm` | `game.music.play(…)`、`game.music.stop(…)` 或场景自行播放 | 自动配乐槽以 `-bgm` 结尾。Wing 也兼容旧版以 `sfx-` 开头且类型明确为配乐的槽位。游戏请求音乐时循环播放该文件，没有音乐调用的游戏可以全程播放。清空后恢复游戏自己的音乐。场景自行播放时可在配乐槽设置 `"playback": "game"`，避免两路叠播。 |
| `audio_voice`，或 id 以 `voice-` 开头 | `wing.say('voice-<谁>-<什么>')` | 角色的一句台词：`line` 是说的话，`prompt` 是声音的样子。`wing.say` 播放该文件，打断之前正在说的那句，并返回是否播放了；台词随它的画面结束（见[画面的生命周期](#画面的生命周期)）。还没配音的台词不出声，所以游戏也会以文字显示。游戏做好后，「AI 模型中心」里配置的配音服务（ElevenLabs，所有台词用同一个音色；或 MiniMax，从所用平台的音色列表里按 prompt 选一个合适的音色）最多为 40 句台词配音（`fillVoiceSlots`），回复里会说明还有几句在等配音。代码说了却没在 `wing.game.json` 里声明的台词、名字放在变量里的台词，以及没写台词内容的槽位，都会告诉 Agent。演示库里的麻将游戏有 21 句语音；此前 Wing 没有办法让游戏里的角色开口说话。 |

舞台和网页导出共用 `slots`、`sounds`、`audioKinds`、`gameMusic` 和 `gameMusicSlots`。只有本地文件路径的音频槽可以从 `assets/` 加载。配乐类型还包括游戏自己管理的分轨，例如《霞渡放鸢》每条赛道的录音由游戏选择，菜单音乐应当在进入赛道时让位。

混批导入时，图集与配套图片一起处理，额外图片单独建槽。同名前缀且编号连续的图片可以合并，也可以分开导入。普通序列帧依次循环播放，四态动作需要对应的动画定义。手动替换或还原会清除旧帧和预览引用。后台配音返回时会重新核对槽位，若作者已上传新录音，晚到的结果保存在 `.wing/voice-candidates`。

声音可以是 MP3、WAV、OGG 或 M4A。放进槽位的文件按它的类型保留原来的格式，浏览器没有给出类型时按文件名判断；此前以 `audio/mp4` 或 `audio/x-m4a` 给出的 M4A 声音会被存成 PNG 图片，永远播放不出来。Wing 的服务器、它的导出、`egret verify`（`tools/verify-game.mjs`）和小游戏检查（`tools/wechat/check-minigame.mjs`）都按各自的类型提供这四种文件。

导出运行的是把游戏各模块打成一个的包（`bundleModularTsProject`），工作室也从这个包里读出游戏用到的槽位。模块的导入和导出按语法读取，无法解析的模块才逐行读取：曾有 Agent 把好几条导入写在同一行，逐行读取时一个 21 个模块的麻将游戏漏掉了 17 个模块，连同这些模块里用到的肖像和牌室图，回复因此说游戏没有图片素材，美术面板也换不了这些图。各模块的名字仍共用这个包的同一个作用域：两个模块声明了同名的顶层名字时，合在一起无法运行。槽位调用也可以是可选调用，例如 `w.asset?.('old-qin')`；代码按数据表里的名字读取的图，只要名字在代码里用引号写出，也保留它的槽位：一个推理游戏就是这样读图的，Wing 此前在它的 23 个图片槽位里只保留了 1 个。

槽位的格式是 `{ id, label, kind, prompt, sounds? }`。3D 游戏的世界用 `model3d` 槽位，界面上的图片用 `sprite2d` 槽位，另有声音槽位；`spine2d` 槽位属于 2D 游戏。AI 可能把槽位写成几种不同的形式，Wing 都能读懂：

- 写成 `type` 的类型和写成 `description` 的描述，分别按 `kind` 和 `prompt` 读取。
- 没有类型的槽位：如果列出了声音，或者名为 `sfx-…`、`…-bgm`，就是声音槽位；否则在 3D 游戏里是模型，在 2D 游戏里是图片。
- **同一类东西。** 槽位名后面接上某个东西自己的名字，比如 `city-luoyang`，就是 `city` 槽位（或早先游戏里的 `city-`）这一类里的一个。一个东西显示它自己槽位的文件；自己的槽位还没有文件时，显示它那一类的文件，有多个类时取名字最长、并且有所需那种文件的类：`wing.slot3d` 要模型文件，`wing.slot2d` 的角色和 `wing.asset` 要图片。只有代码拼过名字的类才会这样把文件给出去：在槽位调用里拼的（`'city-' + c.id`，或者同时属于两类的 `(u.side ? 'enemy-' : 'ally-') + u.kind`），或者在有槽位调用从变量取名字时，代码里任何以 `-` 结尾的字符串。所以除非代码拼过 `'player-' + …` 这样的名字，挨着 `player` 槽位的 `player-bullet` 不会显示成主角。舞台启动时以 `kinds` 收到这些类（从游戏代码里读出），导出的页面也一样。给一类换上新文件，这一类的所有东西会一起换上：模型就地换上；2D 图片要重新加载舞台，因为这些东西在创建时拿的是旧图。游戏还没摆出替身时到达的模型会等下一个替身，不会重新加载舞台。一个槽位名可以有很多替身，比如同一种士兵都用 `soldier`；每个替身跟着一份自己的模型副本，模型只加载一次，副本共用几何体和材质；游戏移除替身时，它的副本也一起移除。Codex 写过一个策略游戏，用 `'city-' + c.id` 摆放各座城，并给每座城都声明了带完整描述的槽位；Wing 却把这个调用读成一个名为 `city-`、描述也是 "city-" 的槽位，还把各座城自己的槽位丢掉了。
- 新建游戏时，槽位会与代码对齐。Wing 读每个 `wing.slot2d`、`wing.slot3d` 和 `wing.asset` 调用的第一个参数：引号里的名字就是那个槽位；名字用 `-` 或 `_` 接上东西自己的名字（`'city-' + city.id`、`` `city-${city.id}` ``），就是那一类的槽位。由几类的字符串拼出的名字，比如 `(u.side ? 'enemy-' : 'ally-') + u.kind`，按每一类各读一次；Codex 写过的一个战斗游戏就这样摆放兵种，Wing 此前把它声明的六个兵种槽位连同描述都丢掉了。中间没有分隔符的拼接，比如 `'tree' + i`，算作读不出，因为舞台分不清这些东西和别的槽位。注释里的内容不算；注释按 JavaScript 分词器的结果来认，正则表达式里的引号或斜杠不会把代码当成注释。图片或模型槽位的类型以代码中的用法为准。代码在引号里写出了槽位、显示了这一类的东西，或者槽位是代码显示的某一类里的一个东西，槽位就保留；代码拼出了某一类的名字，又把放在变量里的名字交给槽位调用时，这一类里各个东西的槽位也保留。数据表的某一行写到的图片或模型槽位，在代码通过变量里的名字调用槽位时也保留，就像表里某一行写到某个音效时，这个音效所在的槽位会保留一样：一个数据驱动的横版闯关游戏从表里读出每一幕的瓦片图集，Wing 此前把这三张图集都丢掉了。代码拼出的音效名字也保留它的槽位：代码把名字接在一个以 `-` 或 `_` 结尾的字符串后面（`'sfx-' + name`、`` `sfx-${name}` ``），后半部分是代码在引号里写出的名字、对象的键名，或者数据表某一行写着的名字。灯痕诗社用 `'sfx-' + name` 和 `sfx(game, 'open')` 播放音效，Wing 此前把它 20 个音效槽位中的 19 个都丢掉了。代码和数据表都没有写到后半部分名字的音效，不保留槽位。数据表的某一行写到的语音槽位，在代码通过变量里的名字说出台词时（`wing.say(line.voice)`）也保留；某一行写着已声明槽位的 id 时，也不再要求 Agent 把这条语音或这张图的名字写进调用（`slotProblems`）。代码没有用到的槽位会被去掉；代码用到却没有声明的槽位会被补上，一类东西补在类名下，除非这一类的东西都有自己的槽位。
- 在工作区里写成的游戏，用 `file` 指明每张图在 `assets/` 中的文件；以一条消息写成的游戏可以用 `svg` 给出图片，Wing 只保留其中的形状并存进 `assets/`。两种情况下，槽位都指向保存好的文件。
- **存成文件的模型。** Agent 可以在预览台上导出模型，并在 3D 槽位里写明 `file`（`assets/boat.glb`）和制作它的 `source`（`src/models/boat.ts`）。此后舞台显示这个文件，修改游戏时保留它，成品游戏也带着它；模块留在工程里。
  - 文件不存在、不是带网格的 glTF 2.0 `.glb`，或者超过 200,000 个三角形时，不会显示。槽位显示代码给出的内容，Wing 把原因告诉 Agent（`slotProblems`）。模型检查读不懂的 `role` 或 `budget` 也同样告知。
  - `slots.json` 在槽位旁保存 `exported`：文件，以及导出时 `source` 的 SHA-256。记在这里，是因为 `.wing/studio` 在搭建结束时会删除。模块在那之后有改动时，Wing 在试玩之前要求 Agent 重新导出（`slotProblems`），Agent 不处理时，一次搭建或修改里只问一遍。只看槽位写明的模块，不看它导入的模块。创作者放进槽位的模型没有 `source`；点「还原默认」会换回导出的文件，因为游戏代码里没有这个模型。
- 云端 3D 服务（Tripo、Meshy、腾讯混元 3D 或 Hyper3D Rodin）每做一个模型都要用创作者的点数，还会换掉代码里建的模型，所以只配置密钥不会自动生成。3D 游戏做好或改完后，进度和回复会列出还没有模型文件的槽位和可以做它们的服务，由创作者在美术面板逐个点**生成 3D 模型**。「AI 模型中心」3D 路由下的复选框，即设置 `autoFill3dModels`，让 Wing 不等点击就提交。它在创作者打开之前一直关闭，在有这个设置之前就配置了密钥的也一样；只有存下的 `true` 才算打开。中途关闭或改选别的服务，正在做的模型会做完，绑骨骼照样用点数，之后的不再提交。打开后，Wing 把槽位交给服务按描述生成，最多八个：先是代码摆放了其中东西的那些类的槽位，它们的模型会用在很多东西上；再是代码按名字摆放的槽位；最后是其余的。Wing 等每个任务完成（最多六分钟），把 `.glb` 存进 `assets/` 并放进槽位，再通知舞台，舞台用它替换代码模型或占位方块的外观。Wing 会跟踪这四家的任务，但只给 Tripo 和 Meshy 的模型绑骨骼。「AI 模型中心」的状态以 `modelService`（`{ id, name }` 或 null）给出这个服务，以 `autoFill3dModels` 给出这个设置。
- **由谁来做模型。** 由「AI 模型中心」的 3D 路由（`preferred3dProvider`）决定。单个槽位与批量生成的 `auto` 均按 Tripo、Meshy、腾讯混元 3D、Rodin 的顺序选择第一个已配置密钥的服务。`agent` 保留代码模型，即使有密钥并打开了自动生成，也不会自动请求 3D 服务。选某个服务的名字就用那个服务。`tripo-cli` 和 `meshy-cli` 用服务自己的命令行工具，即 Tripo 的 `tripo` 或 Meshy 的 `meshy`，由创作者自己安装并登录；Wing 不保存它的密钥（`server/model-cli.mjs`）。
  - 游戏做好后，Wing 不会用命令行工具自动去做模型。它只说明有多少个模型槽位在等，并用工具的试运行（不花点数）说明做一个大约要多少点数。创作者在美术面板里逐个为槽位做模型，这一下就是同意花费。
  - 交给工具的首先是这个槽位设定图的正面和背面：最近一次试玩按工具包读出的各人物位置，把它们从设定图上裁成 `views/<slot>-sheet-front.png` 和 `-sheet-back.png`（`readSheets`）；没有设定图时，交给最近一次试玩里游戏自己这个槽位模型的正面和背面（`tripo make front.png back.png`、`meshy make front.png`），让做出来的模型保留游戏原本的形状和颜色；两者都没有时，交给它槽位的描述。早期版本曾把粗略的替身交给服务，结果只是细节更多，比例没有改善。
  - 工具不经过 shell 运行，描述里的任何字都不会被当成命令。它的退出码会翻译成含义告诉创作者：没有登录、点数不足、被拒绝、任务失败。「AI 模型中心」会列出 PATH 上有哪些工具（`modelClis`）。
  - 这些命令依据两个工具的文档：tripo-cli 0.9.0 依据 2026 年 12 月 7 日的文档；meshy-cli 1.0 依据 2026 年 12 月 18 日的文档，它调用 Meshy 的 API v2，用 `--format json` 输出一个 JSON 文档（取代 0.8 的 `--json`），用 `make --dry-run` 预估点数，并在模型旁留下 `thumbnail.png`，美术面板会显示这张图。测试运行的是替身工具，没有向任何一个服务真正发出请求。
- Tripo 和 Meshy 可为人物、动物这类角色绑骨骼并配上动作。角色是指游戏声明了 `"rig": true` 的槽位，或者 id、标签里写着人物、动物或怪物的槽位（`骑兵`、`army-spear`、`enemyArcher`），声明了 `"rig": false` 的除外；任务说明要求 Agent 给每个模型槽位都写明是不是角色，并把角色描述成站立、手臂离开身体的样子。服务会先检查模型能不能绑骨骼、按哪种身体绑；这一步在 Tripo 上免费，在 Meshy 上花费很少，所以名字读错了也只多花一次检查。Tripo 给两足角色绑骨骼，并用一个重定向任务把预设动作 `idle`、`walk`、`slash`、`jump` 原地套上；它能绑的其他身体只配上行走动作。不要它的 `hurt`：那是倒地后在地上停 13.9 秒的动作，每次受击都会播；没有受击或倒下片段的角色会自己做出这个动作。Meshy 能绑两足和四足：两足角色会在一个文件里带上动作库中的 0 Idle、30 Casual_Walk、4 Attack、178 Hit_Reaction、8 Dead，四足角色用绑骨骼时自带的行走动作。每一步都和生成模型一样等待，最多六分钟。Wing 从存下的文件里读出动作片段的名字，连同身体类型存进槽位（`rigBody`、`clips`），美术面板和进度会说明模型带哪些动作。某一步做不成时，保留原来生成的模型，并由 `rigProblem` 说明原因。在舞台上，`wing.act` 按名字播放这些片段（见槽位表）。
- Wing 通过 Tripo 的 v3 接口（`https://openapi.tripo3d.ai/v3`：`/generation/text-to-model`、`/animations/rig-check`、`/animations/rig`、`/animations/retarget`、`/tasks/{id}`、`/account/balance`）跟踪任务，因为只有在那里生成的模型才能绑骨骼，而且 `v2.5-20250123` 模型已于 2026 年 12 月 1 日在那里停用；默认用 `v3.1-20260211` 生成，也可以在「AI 模型中心」选别的模型：`P2-20260801` 生成原生四边面，适合实时渲染的游戏；`P1-20260311` 面数最少，适合手游；或者 `v3.0-20250812`。自 2026 年 12 月 1 日起，Tripo 只保留任务文件 7 天；文件过期后再取回原任务，Wing 会立即说明文件已过期，模型需要重新生成。Tripo 中国站（developers.tripo3d.com）在 `https://openapi.tripo3d.com/v3` 提供同样的接口，可以在「AI 模型中心」改用这个地址。Meshy 通过 `/openapi/v2` 跟踪：`/text-to-3d` 一次生成，角色带贴图（`texture_model: meshy-7`），其他只要网格，取代已弃用的预览模式；之后是 `/rigging/check`、`/rigging`、`/animations` 和 `/tasks/{id}`。以前的 Wing 存下的设置，即 Tripo 的 v2 地址和服务不再列出的模型，会被换成它们的替代（`withoutRetiredSettings`）。这些接口依据 Tripo（developers.tripo3d.ai）2026 年 12 月 18 日和 Meshy（docs.meshy.ai）2026 年 12 月 6 日的文档；测试按文档里的样子作答，没有向任何一个服务真正发出请求。
- **自动替换后的复查。** 一批模型文件返回后，Wing 可单独截取高画质舞台画面。`getModelStatus()` 区分已加载的替换模型和仍在等待的实例。截图前后至少有一个本批请求的槽位持续处于已加载状态，Wing 还会核对槽位是否仍指向这一批返回的文件。美术面板显示确认加载的槽位或提示未取得画面。已加载的模型可能在镜头外。这张图供创作者复查，不能证明每个模型都已入镜或已由 Agent 审核。

新增一个在游戏里不会显示的槽位（3D 游戏里的骨骼，2D 游戏里的模型）会以 `SLOT_KIND_INVALID` 拒绝。面板只提供游戏能显示的类型（3D 游戏是 3D 模型和界面图片）；遇到游戏无法显示的槽位，会在该槽位上给出提示。

官方模板受保护。第一次修改会在工作区生成一份副本，修改写入副本，剧场切换到副本，之后的修改都写入同一份副本。

没有可用服务时，Wing 可以提供矢量图片或合成音效。只有明确允许示意模型的流程才会使用内置的 3D 占位模型。Agent 预览失败时保留当前模型。

### 单个模型的预览

- **Agent 路由。** 在美术面板给 `model3d` 槽位选择「Agent 建模」（`agent-model`）。槽位跟随全局 Agent 设置，或自动选择时没有可用的云端 3D 服务但有受支持的创作模型，也会进入预览。这个对话框专用于 Agent 建模，手动提交的云端任务和上传文件各走自己的流程。
- **数据约定。** 向 `POST /api/projects/:projectId/slots/:slotId/model-design` 发送 `action: "preview"` 和 1–4,000 个字符的描述 `prompt`。规划器把名称和描述作为文本，交给在空白临时目录里运行的 Codex 或 Claude Code 命令行，或交给已配置的主模型。首次请求不附带游戏文件和参考图。本机有浏览器时请求一个模块（见「代码建模」），否则请求下面说的部件。本机预览请求限时 10 分钟，xhigh、max 和 ultra 为 15 分钟。界面显示请求的搭建模型和强度，实际运行参数仍待会话记录确认。`server/parametric-model.mjs` 接受受限的 JSON 对象，`parts` 数组含 1–64 个命名部件。形状限于 `box`、`sphere`、`cylinder`、`cone` 和 `loft`，变换、颜色和材质参数有取值范围。Wing 校验字段和几何数据，拒绝可执行代码和外部资源引用。每个部件最多 8,192 个三角形，整件最多 32,768 个。`settleParts` 根据变换后的顶点把悬空的部件组移到相互接触，再让模型落地。响应用 `moved` 列出移动过的部件，预览里会显示。
- **代码建模。** `server/model-code.mjs` 请模型写一个 ES 模块 `export default function (E) { … }`，用 Wing 自带的引擎搭出资产。写代码的模型读过创作者的文字，所以这个模块按不可信代码运行：放在预览台以 `sealed` 方式打开的页面里，整个过程在一个单独的线程中进行，线程有自己的堆上限。页面的来源是不透明的，策略只允许加载它自己的脚本，没有存储、Worker、第二个窗口、WebAssembly 和 WebRTC。所有请求都由 Wing 应答或拒绝，满 40 秒就结束（电脑慢而模块仍在工作时，按处理器时间算，最长两分钟），堆和数组超过 1.5 GB，或者系统报告浏览器占用的内存（含画布和 WebGL）超过 3 GB，也会结束。Wing 只从页面取回字节。`checkModelFile` 只接受不超过 4 MB、不含外部地址的完整 GLB，再由第二个隔离页面打开这份文件，确认三角形不超过 32,768 个，测量实际网格。只有能交给模型做视觉复审的首稿，才会在这里绘制四视图。请求优先使用槽位的 `budget`，未设置时按 `role` 取值。两者都没有时，目标为 3,000 个三角形。
- **首稿复审。** 时间充足且所选模型未变时，`server/model-design.mjs` 会把源码和测量结果交回原模型复审一次。首次回答无效、经纠正后生成的首稿也可以参加复审。本机 Codex 和能看图的 API 模型可收到完整四视图。复审后生成的有效版本会替换首稿，否则仍保留首稿。复审或精修后的模型通过 GLB 检查后直接交给创作者，不再额外绘制一轮四视图。
- **用的是哪种方式。** 响应里的 `route` 是 `code` 或 `parts`。新模型改用部件拼装时，`instead` 说明原因：`browser` 表示没有找到浏览器或浏览器没能启动，`code` 表示写出的模块都没能做成模型。这时会另外请求一次部件方案。服务失败、未登录或取消时，仍像以前一样结束预览。
- **改正一次。** `plannedModel` 按编译时的规则检查回答。回答不是有效方案时，在第一次回答剩下的时间内，把原因和上一份回答作为数据发回同一个模型，只请求一次改正，成功后响应带有 `corrected`。第二份回答仍然无效时结束预览，并用中文告诉创作者具体原因。未登录、超时、服务失败、取消、模型认为没有适合的修改、剩余时间不足 30 秒或期间改选了其他模型时，都不再请求。整个过程不改用其他服务。
- **预览与应用。** 服务器编译 GLB，把文件保存在内存中，签发有效期最长 20 分钟的草稿令牌，可反复精修、仅能应用一次（`server/model-design.mjs`）。后续建模操作会清理过期记录。`src/ModelDesign.tsx` 的 WebGL2 视图显示部件数、三角形数和草稿自带的动作名称。拖动或按方向键旋转静止姿态，按 Home 复位。停止生成会保留上次预览。重新生成或精修后，在令牌有效期内可回到上一稿。预览或丢弃草稿都不改动项目。`apply` 核对原槽位没有变化，把预览用的同一份文件写入 `assets/`。个人项目保存失败后，只要令牌有效且槽位没有变化就可以重试，成功后令牌失效。新写的私有源码记录会带上 GLB 的摘要，避免外部替换模型后仍拿旧代码精修。草稿过期或同一槽位有新改动时，必须重新预览。对官方模板应用时会创建个人副本。新模型不会继承旧模型的骨骼和动画片段。需要关节动作时可保留代码模型，或选择支持绑骨骼的服务。
- **局部精修。** 服务器为每份预览保留模块，或校验后的部件参数。模型由代码建成时，发给规划器的是模块而不是部件方案，回答是完整的新模块，结构也可以改。`apply` 会把模块、描述和历次修改写入 `.wing/models/design-<id>.json`，与模型文件同名。复制项目时会一起带走，服务器不提供它，玩家和导出的游戏里也没有它。`open` 把这个模型作为草稿取回，之后的修改就从它的代码开始。Wing 的 Git 版本不收录这些文件，克隆出来的项目只有模型，没有代码。以下关于方案和部件的说明，只适用于用部件拼装的模型。`refine` 请求携带有效的草稿令牌和修改要求。默认向所选模型发送一份 JSON 数据，含槽位名称、最初的描述、之前的修改要求、当前方案和这次的要求。描述与历次要求合计不超过 4,000 个字符，每份草稿各自保存。使用本机 Codex 精修时可选择额外附上一张四视图，只随第一次请求发送，改正时不再附图。浏览器重新绘制正面、侧面、背面和斜视，拼成 1000 × 720 的不透明 RGBA 图并恢复相机。服务器接收 `views` 中定长的 base64 像素，检查四格是否有空白，重新编码 PNG，在独立临时目录里提供给命令行。切换到其他服务时在发图前拒绝请求。临时命令行使用只读沙箱设置，实际能力由命令行决定。提交的像素只供观察，无法替换服务器保留的模型数据。可选 `paint` 字段用 RGBA8 顶点色制作渐变，以及收边、条纹、流纹或斑点。`clearcoat` 与 `clearcoatRoughness` 控制 glTF 清漆层。Wing 只允许按完整名称修改 1 至 16 个已有部件，保留名称、形状类型和其他参数。新方案沿用相同的几何限制重新编译，并返回独立的预览令牌。精修不写入项目文件。编辑器先通过 `restore` 确认上一稿有效，才会放弃当前预览。服务器在内存中最多保留六个预览令牌。应用草稿后，同一轮建模产生的初稿和各次精修预览都会失效。
- **撤销。** 应用后会返回单独的 `undoToken`。`undo` 只恢复原槽位记录，保留其他槽位和资源文件。撤销令牌的有效期最长为 20 分钟。令牌失效、项目目录已更换或该槽位又有改动时，Wing 会拒绝撤销。

---

## 8. 工作台

在工作室里搭建一整款游戏要几个小时。2026 年 12 月对工作台的一次审计发现，创作者几乎看不到这个过程：三个与工作室阶段对不上的步骤、一行会被下一条进度替换的文字、没有时间估计，刷新页面后什么都不剩。构建的结果以一条会被顶走的聊天消息送达，评审发现的问题只剩一个计数。项目连同它的快照，点一下就会被删除，不经过任何确认。现在工作台把这些都放在眼前。

- **构建**（`server/build-jobs.mjs`）。每个调用 AI 的请求都是一次构建：开工前的一页说明（`brief`）和为它画的目标画面（`looks`）、新游戏（`create`）、修改（`edit`）、分步创作的一步（`guided`）和修复舞台报错（`heal`）。工作台给请求一个 `buildId`；构建进行时服务器一直记着它，所以刷新后、另一个窗口里或项目主页上都能看到。构建的工作在各次等待之间带着它（`AsyncLocalStorage`）：每条进度都记到它自己的构建上，按阶段归入准备、规划、搭建、检查与测试、试玩、评审与打磨、完成（`stageOf`）：规划的一轮属于规划，搭建步骤属于搭建，评审属于评审与打磨，修改属于要求修改的那个阶段。工作室的步骤进度带着这是第几步、所有步骤的标题，以及这次要搭建几步（`through`）。构建按已完成步骤的速度估计剩下的时间（`remainingMinutes`）；第二步开始之前，给出这台电脑上同类构建最近五次的平均用时。每一轮都写明是哪个 Agent、用的模型和思考强度，并保留 Agent 自己的说明和计划（最近八条）。构建的变化以 `build-updated` 告诉每个打开的工作台（阶段、步骤或状态变化时立即发送；Agent 只在写字时最多每秒两次），并连同最近结束的三十次存进 `<home>/builds.json`；Wing 关闭时还在进行的构建，下次打开时标为中断。同一个项目同时只有一个构建（`BuildBusy`，409 `BUILD_RUNNING`）。正在构建的项目不能删除，也不能回退版本、换引擎版本或改路线图。构建也可能 `paused`（因运行环境暂停，等「继续这次制作」）或以 `stalled`（卡住）结束，没做完的新游戏构建可以从它的文件夹接着做；Agent 的会话记录大小显示在它的轮次旁边（见[无人值守的构建](#无人值守的构建)）。
- **停止。** `POST /api/builds/:id/stop` 中止构建：它运行的 Agent 连同 Agent 启动的进程一起结束（Windows 上结束它的进程树和作业，其他系统上结束它的进程组，见 [Agent 启动的进程](#agent-启动的进程)），工作在下一步停下（`throwIfStopped`：在每一轮、每次试玩和评审的前后，以及任何替代方案之前）。不再尝试其他 Agent，也不会用离线模板代替；新游戏不会创建，它的工作文件夹被删除；修改则保持游戏开始前的样子。接着做上一次的构建时停止，游戏留着，做好的步骤都在。请求以 409 `BUILD_STOPPED` 作答。通过 API 调用的模型会把进行中的请求做完，但它的回答不会被使用。
- **看着构建进行**（`server/build-film.mjs`、`src/BuildFilm.tsx`）。最近一款官方模板用了 212 分钟、分十步做完，之后还有一到两小时的打磨；创作者看到的多是一行行文字，每一步结束才有一次试玩截图，间隔 12 到 25 分钟。构建在舞台上的游戏上进行时，舞台工具栏可以在「当前版本」和「制作中 · 第 N 步」之间切换。「制作中」在舞台上播放 Agent 正在修改的副本（`studioPage(studioId)`，带 `draft=1`），上方的横条写明是第几步，并说明这一版还没做完、存档不会保留。切换只改变创作者看到的画面：Agent、它的浏览器、副本和构建都照常进行。带 `draft=1` 时，舞台给游戏一份自己的 `localStorage`，存在这个标签页的 `sessionStorage` 里、以副本命名；游戏打开的 IndexedDB 数据库和 Cache API 缓存也改用自己的名字（`wing-draft:<副本>:<名字>`），对游戏仍以它起的名字相称，所以副本既不列出、不读，也不改游戏本身的存档和资源包缓存。舞台以游戏本身运行时，列不出也查不到副本的这些数据；载入另一个副本的制作中版本时，会删掉之前副本留下的。这只覆盖页面自己的存储；游戏自己启动的 Worker 仍使用浏览器原本的存储。创作者载入副本之后，Agent 又改了副本的 `src/`、`assets/`、配表或手感参数时，舞台上出现「AI 又改了 N 个文件 · 刷新看看」；舞台从不自己刷新。副本报的错只作为舞台下方的一行提示：不会触发修复，不记进游戏的体检，也不会改动游戏的布局和场景；舞台编辑（按钮、Alt+P 或时间线上的事件都一样）要切回「当前版本」再用，切回时当前版本照常运行。在副本上，「灵感」和 Alt+Space 只记文字，不截取未完成版本的画面。构建结束时，舞台切回当前版本（也就是新版本），并给出一句提示。正在创建的新游戏，可以在新建窗口里点「到舞台上玩制作中的版本」放到舞台上，窗口随之关闭。
- **构建的截图。** Wing 每 1.5 秒查看一次构建的副本，系统报告副本有变化时也会很快查看。副本 `.wing/scratch/`（Agent 自己检查时截的图）和 `.wing/studio/playtest/`（Wing 的试玩截图）里每出现一张新图（PNG、JPEG 或 WebP），等它的大小和修改时间 0.8 秒不再变化后收下；开始查看时已经在的图不收。大于 12 MB 的文件按大小直接略过、不读取，任何图片都不会读超过这个大小。下列图片会略过：短边不到 160 像素的；几乎空白的（灰度的标准差不到 255 的 4，或者 Wing 不解码的 JPEG、WebP 每像素不到 0.02 字节）；字节与已收下的图相同的；与最近三张几乎相同的（64 位差异哈希相差不超过 6 位，且 16 × 16 网格上的灰度平均相差不到 2.5：只看哈希时，一款集市游戏在同一条街上打开的新面板被当成了重复）。每张收下的图保留一份完整副本（较大的不透明 PNG 存为同尺寸的 JPEG）和一张长边不超过 320 像素的缩略图，记在这次构建的 `index.json` 里，形如 `{ at, step, caption, thumb, full }`：`caption` 是 Agent 当时最新的说明，试玩截图则写明它拍的是什么，`step` 是当时进行的那一步。图片的解码、判断和缩略图都在这次构建自己的工作线程里完成（`build-film-worker.mjs`），线程在第一张图时启动、随构建结束，所以工作台和舞台照常响应：放在服务器主线程上时，一张 960 × 540 的图会占住它 100 到 170 毫秒，1080 × 1920 的占 350 到 570 毫秒，而一次试玩会一下子留下十来张。工作线程无法启动或出错时，图片改在主线程处理，结果相同。一次构建最多保留 200 张、共 64 MB；超出时去掉拍得最密的那些，但保留每一步的第一张和最后一张。构建进行时这些文件放在 `<home>/films/<build>/`，构建结束后移进游戏的 `.wing/film/<build>/`，所以副本删除后仍然留着；每款游戏保留最近五次构建的，没有做出游戏的构建在 Wing 主目录里保留六次。删不掉的（例如其他程序正打开着其中的文件）先留着，至少十分钟后再试：Wing 启动时整理所有最近构建的文件、构建结束时通知工作台，都不会因此卡住或失败。`.wing/film/` 属于 Wing 自己（`cleanWingFolder` 会保留它），项目主页的快照和由这款游戏克隆出的新项目都不包含它，各种导出只取点名的文件、不含它，模板也只带 `.wing/shots/` 里点名的截图。
- **每一步的片段。** 每一步搭好后的第一次试玩，还会按舞台尺寸录下 8 秒游戏自动试玩（`autoplay=1`）的画面，存为 WebM，并取中间一帧作封面，放进这次构建的文件里：装有 Playwright 自带 ffmpeg 的电脑上用 Playwright 的 `recordVideo` 录制，否则在页面里录制游戏的画布（`captureStream` 和 `MediaRecorder`），因为没有安装 Playwright 浏览器的 Wing 没有 ffmpeg。每段不超过 6 MB，一次构建的片段合计不超过 48 MB。没有分步的修改只在第一次试玩时录一段。录制失败，或录制中页面崩溃、关闭，只会丢掉这段片段，绝不会让构建失败：录制的结果从开始那一刻就有人处理，本身没有时限的步骤（页面里的录制和视频的保存）都加了时限。
- **工作台收到的内容。** 构建的快照（`build-updated`）在副本被查看期间带着 `studioId`，还带着 `draft.changes`（副本每个文件最后一次改动的时间）、`film`（截图数量、最近十二张和全部片段），以及第一张截图出现之前的 `firstPicture`：这台电脑上同类构建最近几次第一张截图出现用了几分钟；步骤带着每一步开始的时间（`milestone.begun`）和 Agent 所说的这一步加了什么（`milestone.said`）。新截图和新片段会立即发出。`GET /api/builds/:id/film` 给出整次构建的截图和片段，`GET /api/builds/:id/film/{p,t,c}/<file>` 给出各个文件，片段支持按范围读取；Wing 已经不记得的构建，可以用 `?project=` 指明游戏后在游戏里找到。结束一次构建的对话回复会写明是哪次构建（`meta.buildId`）。
- **制作现场与成长回放。** 构建视图把最新一张截图放大显示，刚出现时带「新」标记，并配上说明（`刚刚 · 第 4 步 · …`）；下面是最近的截图，从新到旧，标着多久之前，两步之间有分隔线，窗口较窄时可以横向滑动并按张对齐；还有「全部 N 张」。点开任意一张进入查看器：← 和 → 翻页，Esc 关闭，显示所在步骤、时间和说明，可以「打开原图」，也可以「发到对话里让 AI 看」，把它作为参考图放进导播台，与创作者自己附上的图片一样。第一张截图出现之前，视图会说明第一张通常什么时候出现。步骤列表里，每一个已完成的步骤显示片段封面、▶ 和时长，点击后在这一步下方播放，并写明这一步用了几分钟；正在进行的那一步说明完成后才会录制。顶栏的构建标记显示最新一张截图。构建完成后，对话里的完成消息带一张卡片「看它是怎么做出来的 · 成长回放」，写明时长和段数；在「构建」列表和「构建队列」里的已完成构建上也能打开。播放器按顺序播放每一步的片段，上方是故事式的分段进度条，每段开头写明第几步、标题、这一步用了几分钟和加了什么，下方有上一步、暂停、下一步，一排封面，「翻看制作现场」和「保存视频」：后者把回放画进画布，在浏览器里录成 WebM（`MediaRecorder`）供下载。系统要求减少动态效果时，画面不会自己滑动或播放，回放也等创作者点击后才开始。
- **构建队列**（`server/build-queue.mjs`、`src/BuildQueue.tsx`）。2026-12-07 同时构建了六款游戏，每款两到四个小时，创作者只能不断询问进度，手动翻看 `builds.json` 和日志。构建队列在一个视图里列出这个 Wing 主目录的全部构建，从顶栏的「构建队列」和项目主页都能打开：游戏名，还没有项目时显示需求的标题；状态；阶段和第 `x/y` 步及这一步的标题；已用时间，以及按已完成步骤的速度（没有时按这台电脑上同类构建的用时）估计的剩余时间；Agent 最新的说明；以及打开游戏的按钮。写一页说明的构建带着那一页的编号（`briefId`），窗口关掉或刷新以后能靠它找回来。数据来自 `GET /api/build-queue`，进行中的构建排在前面。正在进行、但二十分钟没有任何进度的构建显示为没有进展（`STALL_MINUTES`）；队列不认识的状态（例如以后的 Wing 加入的暂停）按原名显示。事件流报告构建有变化时，视图会重新读取队列，最多每两秒一次；有构建进行时，每十五秒也读一次。
- **提醒。** 工作台看到正在进行的构建完成、失败、没有进展、暂停、中断，或进入它不认识的状态时，会在角落里显示一条提醒，可以直接打开游戏或构建队列；创作者自己停止的构建不提醒，为说明页画图也不提醒。开工前的一页说明写好了，或者分步创作的一步准备好了，同样提醒，点一下直接打开，顶栏上还有一个标记；新建窗口正看着它时，工作台里不再弹出提醒。工作台不在前台时，提醒还会作为系统通知发出：在 Electron 桌面版里经由主进程（`desktop/electron/preload.cjs`），在 Tauri 桌面版里经由通知插件（`desktop/tauri/capabilities/default.json` 允许工作台页面使用它），在浏览器里经由 Notification API；浏览器的通知权限只询问一次，在第一个构建开始时，或由创作者在构建队列里点按钮询问。同一个浏览器的多个页面，对同一个构建状态只发一次系统通知。
- **游戏体检**（`server/game-health.mjs`）。工作室构建把发现的情况存进游戏的 `.wing/health.json`：各阶段用的 Agent、模型和思考强度，规则测试，最近一次试玩（系统、手机帧率、每个画面的界面问题、手感）以及供上线准备读取的舞台报告，还有评审的结论、问题和复核。没有评审或试玩的修改，保留上一次构建的这些结果。撤销或回到某个版本之后，之前的测试、试玩和评审结果不再算数（`outdateHealth`）；重新生成的游戏从头记起。评审给每个问题写一行英文给搭建的 Agent，再写一行简短的中文给创作者（`zh`）。`GET /api/projects/:id/health` 用保存的结果，从游戏文件重新读出上线准备，逐项给出要求；只有试玩能判断的三项等待下一次试玩。`POST …/health/check` 重新运行规则测试；模板的结果只显示、不保存。体检还包括计划里的搭建步骤、各个商店还缺什么以及玩家数据。`GET /api/health-summary` 给项目主页提供每个游戏的搭建步骤、上线准备、待解决的评审问题和上次构建时间。
- **回收站。** 删除会把工作区里的项目连同快照移到 `<home>/trash/<entry>/project`；从磁盘其他位置打开的项目只从列表里移除。每一项保留 30 天（`TRASH_DAYS`），可以恢复到原来的位置（那里已经有同名项目时拒绝），也可以彻底删除。删除和彻底删除之前，工作台都会先确认。每一步执行之前都先写入该项的 `trash.json`。项目先在原处改名为旁边的 `.wing-trash-<hex>/project`，如果有文件正被其他程序占用，这次改名会被拒绝，并且不做任何改动；随后再改名移入回收站。回收站位于另一个卷时，项目在工作线程中以本次尝试独有的名称（`project.partial-<hex>`）复制过去，逐个文件核对、落盘、改名后再核对一次，之后才删除原目录；请求会等待复制完成，服务在此期间照常响应，回收站把这一项显示为 `moving`。复制失败时项目放回原处。恢复同样经由目标位置旁边的 `.wing-restore-<hex>/project` 完成。服务启动时以及回收站每次操作之前，恢复流程会完成或撤销中断进程留下的步骤；含有项目但没有可读 `trash.json` 的条目目录会重新列出，编号和时间取自目录名。恢复流程发起的复制失败后，最早一分钟后再试，此后每失败一次，等待时间加倍，最长一天；在此期间，条目记录中保存失败次数、最近一次错误和下次尝试的时间（`copyFailures`、`copyError`、`retryAt`）。对条目的每项操作，包括删除及其复制、恢复、彻底删除，以及每一轮恢复流程和过期整理，从第一步到最后一步都持有该条目的认领锁：`<home>/trash/.locks/` 中的一把锁，进程无论以何种方式结束，操作系统都会释放它。其他操作一律不碰已被认领的条目；恢复和彻底删除会等它一秒，然后答复这一项还在移动。彻底删除一个没有任何操作能完成的条目（复制一再失败的删除，或目标位置被占用的恢复）时，记录中指明的临时位置也会一并删除。此前只要记录中写明的进程号仍在运行，条目就被视为正在处理，所以进程已退出、进程号又被别的进程占用的条目永远不会完成；两个进程还可能同时恢复同一个条目，后一个会删掉前一个的副本。列出回收站不会删除任何内容：每天一次的整理会清空超过 30 天的条目，但最早要在首次发现过期一天之后。
- **找到的 AI 和服务**（`server/ai-services.mjs`）。「AI 模型中心」的状态带有 `services`：写游戏的 AI、作为备用的主模型，以及图片、3D 模型、配音和音乐服务，每一项是 `ok`、`warn`、`optional` 或 `missing`，写明用的是什么，缺少时游戏会怎样。「3D 模型」一行按「AI 模型中心」选的方式说明：创作者在美术面板逐个槽位调用的云端服务或服务命令行工具、创作者允许在游戏做好后自动生成模型的云端服务，或 Agent 在代码里建的模型；没有服务生成模型时，3D 游戏保留的也是这些代码里的模型。有本机 Agent 写游戏时，主模型是可选的；只有在没有任何 AI 能写游戏，或主模型测试没有通过时，副导演台才会提醒。
- **打开。** 工作区记住打开过的项目（`recentProjectIds`），Wing 打开最后一个仍然存在的项目。第一次打开、创作者还没有自己的项目时，打开项目主页，并显示找到了哪些 AI 和服务。
- **界面。** 项目主页是顶栏下方的一个页面，创作者自己的游戏排在最前。副导演台新增「体检」分页，显示游戏的体检结果，缺少的项目可以用一个请求交给 AI。每个画面只有一个主操作（工作台上是导播台的「发送」，项目主页是「新建游戏」，每个窗口是它自己的操作）；卡片上重要的次要操作用描边按钮。Wing 自己的界面不显示表情符号：进度、副导演卡片的标签和提示都去掉了它们。输入法正在组字时，导播台按回车不会发送，因为中文就是这样输入的。窗口窄于 1180 像素时，顶栏上最少用的按钮移进菜单；窄于 760 像素时，舞台在上，副导演台在下，整个页面可以滚动。
- **舞台检查。** 创作者从菜单的「快速试玩检查」发起时，舞台会用编造的输入把游戏玩四遍（新手、狂按、老手、不操作），每遍 150 帧，把看到的交给副导演（`runAutomatedAudit`）。游戏会保存这几遍玩出来的进度，也会停在这些输入带到的地方：2026 年 12 月 8 日，它让《云灯守望》多了一个可继续的航次，标题按钮下压着一座失守岛屿的战报，又让《雾港借火人》的标题页上 Wing 的前台按钮行盖住了游戏自己的按钮。现在舞台在检查前记下存储，检查后逐项放回，再重新载入（`public/stage.html` 的 `keptStorage`、`restoreStorage`），游戏回到创作者离开时的样子，原先暂停或显示安全区的，载入后照旧。打开项目时不再自动检查：之前每次舞台载入 0.7 秒后都会检查，创作者一打开就开始玩的话，游戏会被检查接管；检查后舞台重新载入，也会打断创作者或测试刚开始的操作。点画面标签、「重开」和「完成编辑，继续玩」之后，键盘交还给舞台（`focusStage`）：之前按键去了刚点的标签，游戏不动。画面标签按游戏自己的状态打开画面：需要航次进行中的画面，没有航次时会回到标题。
