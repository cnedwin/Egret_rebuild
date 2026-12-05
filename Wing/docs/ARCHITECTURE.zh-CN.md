# Egret Wing 工程架构与技术白皮书

本文档说明 **Egret Wing（白鹭引擎 7 AI-Native 游戏创作剧场）** 的目录结构、核心子系统职责、HTTP/WebSocket/MCP 接口约定与桌面跨端分发管线。

---

## 用语

界面借用剧场的说法：

- **剧场**（Theater）：创作者看到的整个 Wing。
- **舞台**（Stage）：中间运行游戏的区域，可以在这里暂停、点选和批注。
- **副导演台**（Co-director's desk）：右边的面板，放着副导演的建议，以及手感与配表、美术音效、记忆几个分页。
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
│   ├── index.mjs                 # 核心 HTTP + WebSocket + MCP 服务与路由总线
│   ├── workspace-manager.mjs     # 项目主页、母版只读保护与 Copy-on-Write 克隆、快照备份
│   ├── ts-modular.mjs            # 多文件 TS 脚手架、实时 ES Module 转译、语法门禁与局部 Diff 补丁
│   ├── asset-pipeline.mjs        # 本地文件拖拽导入（PNG/MP3/Spine 4.x）与 Agent 骨骼合成
│   ├── atlas-baker.mjs           # 纯 Node PNG 编解码、SVG 光栅化与合并图集预烘焙
│   ├── weapp-adapter.mjs         # egret7-weapp-adapter.js 生成器、JSVM 沙箱预检与开发者工具拉起
│   ├── exporter.mjs              # 微信/抖音小游戏分包 ZIP、单文件买量 HTML 与源码包导出
│   ├── desktop-runtime.mjs       # 原生系统文件对话框、异常防护盾与 SHA-256 原子 OTA 热更新
│   ├── agent-orchestrator.mjs    # 由谁、按什么顺序编写游戏或修改；静默自愈
│   ├── local-agents.mjs          # 运行本机 Agent，把它的事件读成创作者看到的进度说明
│   ├── studio-replies.mjs        # 告诉创作者的话：回复、计划的各步，以及"下一步""重新生成"这类请求
│   ├── builtin-edit.mjs          # 没有 AI 时 Wing 自己做的修改
│   ├── model-studio.mjs          # 通过 API 使用的模型在工作区里编写：Wing 替它执行动作
│   ├── guided-creation.mjs       # 分步创作：设定文档、美术、角色、玩法与音乐的逐步选择
│   ├── score-synth.mjs           # 把 AI 写的短乐谱演奏成循环 WAV
│   ├── canvas-marks.mjs          # 暂停画面上的批注：校验后随修改请求交给 AI
│   ├── game-studio.mjs           # 工作区：Agent 在自己的文件夹里写新游戏，经过检查和试玩
│   ├── skeletons/                # 新游戏起步用的骨架，每类游戏一个
│   ├── engine-knowledge.mjs      # 交给 AI 阅读的引擎文档、指南卡片和示例游戏
│   ├── gameplay-genes.mjs        # 玩法基因：按适合的游戏类型分类的机制，作为建议提供给创作者
│   ├── playtest.mjs              # 在无界面的 Edge 或 Chrome 中试玩游戏并截图
│   ├── multimodal-byok.mjs       # 13 家多模态厂商网关与本地 CLI 自动检测/安装管理器
│   ├── memory-engine.mjs         # 四层活体记忆、@pinned 手感锁与修订历史引擎
│   ├── legacy-migrator.mjs       # Egret 5.x (EXML/RES/EUI) 工程扫描与升维迁移器
│   ├── codirector.mjs            # 主动副导演与三角色体检建议生成器
│   ├── mcp-server.mjs            # Streamable HTTP (/mcp) JSON-RPC 调度器
│   └── qr-svg.mjs                # 零依赖局域网扫码 SVG 二维码生成器
├── src/
│   ├── App.tsx                   # React 剧场主界面（舞台、副导演台、导播台、项目主页、桌面中心）
│   ├── main.tsx                  # 前端挂载入口
│   └── styles.css                # 遵循《白鹭引擎 7 视觉规范 v1.0》的深/浅双主题样式表
├── public/
│   ├── stage.html                # WebGL2 隔离舞台容器（拖拽框、画面批注、安全区参考线、快照回溯）
│   ├── mobile-play.html          # 手机扫码触屏试玩伴侣页（0ms WebSocket 同步滑块）
│   ├── runtime/wing-sdk.mjs      # 运行时 SDK（Spine 插值、UI 预制件、商业广告桩、遥测探针）
│   └── brand/                    # 官方品牌 SVG/PNG 资产与 CSS 令牌
├── games/                        # 5 款只读保护的官方 2D/3D/竖屏标杆样板工程
├── vendor/egret2d/               # Egret Engine 7.0.6 运行时、类型声明与 llms.txt
├── desktop/
│   ├── win32/                    # 原生 Win64 启动器 (EgretWingLauncher.cs) 与安装器 (EgretWingSetup.cs)
│   ├── tauri/                    # Tauri v2 跨平台桌面壳（支持 Windows NSIS & macOS Universal .dmg）
│   └── electron/                 # Electron + electron-builder 双端配置
├── scripts/
│   ├── build-desktop.mjs         # 免 Node 环境单文件 Setup.exe 一键编译打包管线
│   └── studio-benchmark.mjs      # 用真实 Agent 测量工作区；会消耗它的额度，所以不属于测试
├── .github/workflows/
│   └── desktop-release.yml       # GitHub Actions Windows .exe + macOS .dmg 双端发版流水线
└── tests/
    └── wing-e2e.test.mjs         # 覆盖 P0~P2 全流程的 18 项端到端自动化测试套件
```

---

## 2. 核心设计原则与关键技术决策

1. **Template Copy-on-Write 隔离**：`games/` 下的官方标杆模板默认开启只读守卫（`protectTemplates: true`）。任何经由编辑器或 MCP 发起的写入操作，若目标为只读模板，服务端 `ensureWritableTarget()` 会自动将其克隆至用户工作区并脚手架化为多模块 TypeScript 工程后执行写入。
2. **微信/抖音小游戏真机零报错机制**：
   - `egret7-weapp-adapter.js` 抢先保留第一次 `wx.createCanvas()` 作为 `__WING_WEAPP_MAIN_CANVAS__`，确保 `egret2d` 内部创建文字测量画布时不抢占主屏显示顺位；
   - 完整实现 `Reflect.apply` 原型链属性描述符、`WebGLRenderingContext` 帧缓冲位深/精度归一化、`DOMException` / `AbortController` 文本中断和 `wx.onTouch* -> PointerEvent` 捕获映射；
   - 导出前自动预烘焙 `atlas-0.png` + `atlas-0.json`，保证 `subpackages/assets/` 内零 `.svg` 文件残留。
3. **免环境桌面端与热更新安全性**：
   - `desktop/win32/EgretWingLauncher.cs` 内嵌 Watchdog 守护线程，通过 `--no-open` 启动内嵌 `runtime/node.exe`，子进程崩溃后 `<0.6s` 自动重生并上报 `watchdogRestarts`；
   - 更新查询为只读。可信发布者签名就绪前，本机服务会拒绝在线安装与回滚写入。离线测试覆盖摘要校验与回滚。

---

## 3. 主要 API 端点速览

| 分类 | 方法与路径 | 说明 |
| --- | --- | --- |
| 工作区与项目 | `GET /api/bootstrap` / `GET /api/workspace` | 初始化剧场、项目目录与工作区配置 |
| | `POST /api/projects/:id/fork` / `open-external` / `rename` | 克隆母版副本、挂载本地磁盘工程、重命名 |
| 新建游戏 | `POST /api/projects/spark-create` | 按描述一次写出新游戏 |
| 分步创作 | `POST /api/guided`、`GET`/`DELETE /api/guided/:id`、`POST /api/guided/:id/generate`、`upload`、`pick`、`build`、`GET /api/guided/:id/files/:name` | 一步步确定新游戏的设定，再写出游戏 |
| 修改游戏 | `POST /api/projects/:id/iterate` | 按创作者的要求修改游戏，可附带暂停画面上的批注 |
| 路线图 | `POST /api/projects/:id/roadmap` | 挪动、跳过或添加游戏还没搭建的里程碑 |
| 多模块 TS | `GET/POST /api/projects/:id/files` | 列出与保存模块（含 TS 语法门禁与快照） |
| | `POST /api/projects/:id/upgrade-modular` | 一键升级为四目录模块化 TypeScript 工程 |
| 资产与图集 | `POST /api/projects/:id/assets/import` | 拖拽导入图片/音频/Spine 4.x 资源 |
| | `POST /api/projects/:id/bake-atlas` | 烘焙标准 `atlas-0.png + atlas-0.json` 图集 |
| 小游戏真机 | `POST /api/projects/:id/verify-weapp` | 启动无 DOM 微信 `wx` JSVM 隔离沙箱预检 |
| | `GET /api/devtools/status` / `POST .../launch-devtools` | 探测并一键解包拉起微信/抖音开发者工具 |
| 桌面端与 OTA | `GET /api/desktop/status` | 获取桌面壳、守护自愈计数、快捷键与产物状态 |
| | `POST /api/desktop/pick-folder` / `pick-files` / `reveal` | 唤起系统原生目录/文件选择框与资源管理器 |
| | `POST /api/desktop/check-update` | 只读查询可用的更新 |
| 无感 MCP | `POST /mcp` | 标准 Streamable HTTP MCP 服务端点 |

---

## 4. TypeScript 项目

模块化项目按名称导入 Wing 运行时和引擎的类型：

```ts
import { wingPlay } from '@egret/wing/runtime';
import type { WingContext } from '@egret/wing/runtime';
import type { DisplayObject, PlayGame } from '@egret/2d';
```

- `types/egret/` 存放引擎自己的类型声明，复制自 Wing 所用的 `egret2d` 和 `egret3d` 发行包。Wing 让它们始终与该版本引擎一致，不把它们列为项目文件；导出源码 ZIP 时会一并带上。
- `types/egret7-wing.d.ts` 声明 Wing 运行时：`wingPlay`、`wingPlay3d` 和 `WingContext`，类型基于引擎的 `PlayGame`、`Play3DGame`、`DisplayObject` 和 `Graphics`。`tsconfig.json` 把 `@egret/wing/runtime`、`@egret/2d` 和 `@egret/3d` 映射到这些文件，所以 `tsc --noEmit` 检查的就是项目实际运行的那个引擎。
- 在舞台上，Wing 从 `/runtime/wing-sdk.mjs` 加载 `@egret/wing/runtime`，从自带的引擎副本加载从 `@egret/2d` 或 `@egret/3d` 导入的值。仍然导入 `/runtime/wing-sdk.mjs` 的项目照常可用。
- Wing 运行时沿用引擎的约定：颜色是数字 `0xRRGGBB`，时长以秒计。`onTune` 和 `onTable` 返回结束订阅的函数，并接受 `{ signal }`，与引擎的订阅一致。
- 旧版 Wing 创建的项目会在下次打开时补上这些文件；如果它的 `types/egret7-wing.d.ts` 或 `tsconfig.json` 被改过，则保持原样。`EgretGraphics`、`EgretDisplayObject` 和 `EgretGameHandle` 作为已弃用的名称保留，分别对应 `Graphics`、`DisplayObject` 和 `PlayGame`。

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
| `MARKS_INVALID` | 400 | 修改请求附带的批注无法使用：截图不是它声明的 PNG 或 JPEG、批注钉超过 12 个，或者什么都没画。 |
| `REVISION_NOT_FOUND` | 404 | 项目没有这个历史版本。 |
| `SLOT_NOT_FOUND` | 404 | 项目没有这个资产槽位。 |
| `SLOT_KIND_INVALID` | 400 | 新槽位在这款游戏里不会显示：3D 游戏里的图片或骨骼，或 2D 游戏里的 3D 模型。 |
| `UPLOAD_DATA_INVALID` | 400 | 上传内容不是 base64 data URL。 |
| `LAN_UNAVAILABLE` | 409 | 没有可用来共享预览的局域网地址。 |
| `LAN_PREVIEW_FAILED` | 409 | 局域网预览无法启动。 |
| `UPDATE_WRITES_DISABLED` | 403 | 应用或回滚桌面更新的功能已停用。 |
| `AI_UNAVAILABLE` | 503 | 选定用来编写游戏或修改的 AI 没有安装，或没有 API 密钥。 |
| `AI_GENERATION_FAILED` | 502 | 运行过的 AI 都没能写出游戏或修改。 |
| `GUIDED_NOT_FOUND` | 404 | 没有这个 ID 的分步创作；它可能已经生成了游戏，或已被放弃。 |
| `GUIDED_STEP_INVALID` | 400 | 分步创作没有这一步。 |
| `GUIDED_NOT_READY` | 409 | 前面的步骤还没有确定、这一步已被跳过，或在还有步骤未完成时要求生成游戏。 |
| `GUIDED_BUSY` | 409 | AI 还在回答同一个分步创作的上一个请求。 |
| `GUIDED_OPTION_INVALID` | 400 | 这一步没有这个选项；创作者自己上传的图只能在图片步骤中选用。 |
| `GUIDED_UPLOAD_EMPTY` | 400 | 上传到这一步的内容中没有 PNG、JPEG、WebP 或 GIF 图片。 |
| `GUIDED_DOC_EMPTY` | 400 | 确认的设定文档是空的。 |
| `ROADMAP_INVALID` | 400 | 路线图不能这样改：游戏没有路线图、这一步已搭建或不存在、不能再往这个方向挪、新的一步没有标题，或路线图已有五步。 |
| `INTERNAL_ERROR` | 500 | 意外故障，说明中给出出错的环节。 |

## 6. AI 生成

新游戏和修改都由创作者的 AI 编写，顺序如下：

1. 本机 Agent，前提是「AI 模型中心」允许使用（`auto` 或 `local-cli`）。在「AI 模型中心」选定的 Agent 单独运行；选择 `auto` 时，已安装的 Agent 依次运行，直到其中一个写出游戏。每个 Agent 优先使用在「AI 模型中心」填写的路径；否则 Wing 在 `PATH` 中查找，在 Windows 上还会到 Codex 和 Claude 桌面应用安装 Agent 的位置查找，取最新的构建：
   - `%LOCALAPPDATA%\OpenAI\Codex\bin\<build>\codex.exe`
   - `%LOCALAPPDATA%\Claude-Data\<profile>\claude-code\<version>\<build>\claude.exe`

   新游戏，以及对模块化游戏的修改，由 Codex 和 Claude Code 在自己的文件夹里完成（见[工作区](#工作区)和[在工作区里修改](#在工作区里修改)）。其他 Agent 都以一条消息作答。这时 Codex 以 `codex exec --skip-git-repo-check --sandbox read-only --ephemeral --json --output-last-message <file> -` 运行：它从标准输入读取规格，不写项目里的任何文件，以事件流报告进展，并把答案留在一个临时文件中。Claude Code 以 `claude -p <instruction> --output-format stream-json --verbose --include-partial-messages` 运行。Agent 最多运行 30 分钟。
2. 配置了 API 密钥的模型。工作区开启时，它排在 Codex 和 Claude Code 之后，先在自己的文件夹里编写，除非「AI 模型中心」要求只用本机 Agent（见[工作区里的模型](#工作区里的模型)）。这样没有成功时，其他 Agent 和模型再以一条消息作答。

`GET /api/bootstrap` 在 `byokStatus.gameWriters` 中列出它们，新建游戏窗口在生成前会显示由谁来写。

**主模型**是配置了 API 密钥、在没有本机 Agent 可写时由它来写游戏的模型，分步创作、美术和声音也会用到它。`byokStatus.mainModel` 说明它是哪一个（`id`、`name`、`textModel`），以及上次测试的结果（`checked`：`ok`、`at`、`model`、`message`）。没有主模型时，它是 `{ configured: false, offline }`，`offline` 表示「AI 模型中心」选择了离线模板。

- **测试通过就保存。** 「AI 模型中心」里的"⚡ 测活"按卡片上填写的内容测试（`POST /api/byok/ping`）。测试通过时，立即把测试用的密钥、地址和模型连同测试结果保存到 Wing 主目录的 `providers.local.json`，创作者没有点保存就关掉「AI 模型中心」也不会丢。测试失败时什么都不保存，填错的密钥不会顶掉能用的那个；对已保存的密钥测试失败，会记下这次结果。改了某个服务的密钥、地址或模型，之前的测试结果随之作废。
- **提醒。** 没有主模型、主模型还没测试过（附一个测试按钮）、或上次测试没有通过时，Wing 在副导演台最上方提醒创作者，不论打开的是哪个标签页。点"稍后"，这条提醒在本次浏览器会话里不再出现。本机 Agent 能写、却没有模型可以接手时，新建游戏窗口也会提示；「AI 模型中心」顶部写明当前的主模型。在「AI 模型中心」选择离线模板是有意的选择，不算缺失，也不提醒。

生成或修改进行时，编辑器 WebSocket 的 `agent-progress` 消息说明进展。本机 Agent 开始工作时发出阶段 `cli`，其中 `agent` 是它的名称。工作期间，阶段 `cli-activity` 带有 `chars`（到目前为止写出的字符数）；它还不时带有 `note`（一行通俗的说明）和 `plan`（Agent 的计划步骤，每步有 `text` 和 `done`）：

- Codex 和 Claude Code 会被要求用各自的计划工具，以中文列出工作步骤，并在每一步前用一行中文说明在做什么。
- Agent 运行的命令只按用途描述，例如查阅资料、搜索资料或浏览文件夹；命令本身、所用的命令行程序和路径都不会显示。
- 用其他语言进行的思考显示为“正在构思玩法与画面”。
- Claude Code 的答案是流式写出的，Wing 会随之报告里程碑：游戏名、开始写代码、每写满 40 行、手感参数和可替换的美术。

新建游戏窗口和副导演台显示步骤、已用时间、移动的进度条、以清单形式呈现的 Agent 计划，以及它最近的几条说明。

新建游戏窗口还提供几个选项：2D 或 3D，横屏或竖屏，2D 游戏还可以选主角的动画方式（静态图、四态序列帧或 Spine 骨骼）。请求以 `choices` 带上这些选择，编写者必须遵守。写出的游戏维度与所选不符时会被拒绝，并改由下一个编写者尝试。选择序列帧或 Spine 时，Wing 会在游戏打开前为主角（第一个图片槽位）生成动画。没有 AI 时，离线玩法也会按所选的维度和方向生成。

游戏由创作者的描述决定：题材、核心玩法、操作和描述中提到的每个系统。Wing 要求编写者做出一款小而完整的游戏：玩家能从开始一直玩到结束，有胜有负（轻松的游戏则有清楚的长期目标），世界经过设计，操作立即有反馈，对手按与玩家相同的规则行动，美术风格统一，并且有声音。

- **游戏类型。** 描述点名某类游戏或某款已有游戏（仿……、像……、like ……）时，游戏要有这类游戏应有的系统，规模可以小：策略游戏要有地图、回合、经济、人物和战斗，而不只是一场战斗。Wing 以前要求的是一个切片，结果一个"仿经典策略游戏"的请求只得到了一个战场。游戏是原创的：从点名的游戏只借用它的类型，历史和传说可以自由使用。
- **不额外叠加。** 只会让游戏更有深度的机制，例如首领、波次、三选一卡片或评级，描述没有点名就不加。适合这款游戏的玩法基因改为作为建议提供给创作者（见[玩法基因](#玩法基因)），导播台上也不再放固定的机制按钮。

- **选定的 AI 不可用或失败。** 请求以 `AI_UNAVAILABLE` 或 `AI_GENERATION_FAILED` 失败，不创建也不修改任何内容。失败的 Agent 以它自己的原话报告，取自标准错误或标准输出。
- **前面的 AI 失败，后面的 AI 写出了游戏。** 项目或修改带有 `notice`，说明前面每个 AI 失败的原因，以及这次由哪个 AI 编写。例如 Claude 桌面应用自带的 Claude Code 只在应用自己的会话中登录；单独运行时，它回复 `Not logged in · Please run /login`。
- **Agent 回复没有登录。** 只要「AI 模型中心」让 Wing 自己挑选 Agent（`auto`），并且还有别的 Agent 或模型能写，Wing 在 30 分钟内不再问这个 Agent，创作者只会被告知一次，而不是每次修改都看到同样的提示。在「AI 模型中心」保存设置或测试 Agent，会让 Wing 立即重新使用它。如果别的也都写不出，拒绝说明里会列出它。
- **完全没有连接 AI。** Wing 用六种离线玩法之一生成游戏。项目带有 `notice`，说明套用的玩法，并说明它不是所描述的游戏。没有 AI 时做的修改也带有 `notice`。
- **在「AI 模型中心」选择了离线模板。** Wing 直接使用这些玩法，不附加提示。

离线生成的游戏以描述第一句中的词语命名。

### 贴合白鹭引擎 7

模型对 three.js 等引擎远比对白鹭引擎 7 熟悉，不了解的地方会按那些引擎的习惯去填。曾有一个生成的游戏把 3D 外观写成 `{ fog: 0x233d56, fogNear: 28, fogFar: 75, ambient: 0.8 }`。引擎把 `fog` 读作空气的浓度，这个颜色值就让整个世界被背景色遮住了。Wing 分四步让生成的代码贴合引擎：

1. **引擎自带的指南，以及更深入的资料。** 每次请 AI 编写或修改游戏，都附上引擎自带的 `llms.txt`（随 Wing 所用的引擎一同发布），作为一切引擎调用的依据。Wing 自己的编写说明只补充指南没有涵盖的内容，例如 3D `game.look` 的各项。在工作区里编写的 Agent 还能阅读 `play` 和 `play3d` 的完整文档、指南卡片和示例游戏（`server/engine-knowledge.mjs`）；以一条消息编写新游戏的模型会收到这类游戏的配方卡片，以及配方要求先读的卡片。
2. **按引擎的类型声明检查。** `server/engine-check.mjs` 用 TypeScript 7，按 `types/egret/` 和 `types/egret7-wing.d.ts` 中的声明检查 AI 写出的代码，只保留与引擎或 Wing 有关的问题：引擎没有的方法、引擎不认识的选项、参数不对的调用，以及类型无法拒绝的取值，例如大于 1 的 `fog`。游戏自己数据里的问题留给游戏本身；修改只对它新引入的问题负责。
3. **由原来的 AI 修正。** 问题连同代码和指南交回给写出这段代码的 AI，应用它给出的补丁后再检查一次，最多两轮。进度显示每次检查和每次修正。仍未解决的问题写在项目或修改的 `notice` 中。
4. **运行时。** 3D `game.look` 只把引擎认识的项传给引擎，舍弃 0 到 1 之外的 `fog`，并在舞台上报告舍弃了什么。三选一卡片按 `title`、`name` 或 `label` 显示名称，按 `desc`、`description` 或 `detail` 显示说明。

没有 TypeScript 时（例如安装时缺少运行时依赖），Wing 跳过检查和修正。

### 分步创作

写好描述后，新建游戏窗口会询问游戏怎么生成。**一键生成**按上文的方式直接写出游戏。**分步选择**先一步步确定设定，每一步都由创作者的 AI 按上文的顺序回答：

| 步骤 | AI 提供什么 | 创作者做什么 |
| --- | --- | --- |
| 设定文档 | 一份 Markdown 文档：卖点、世界观、核心玩法循环、操作、成长、角色、节奏、美术和声音。文档写明主角，以及至多三个其他主要角色。 | 修改游戏名和正文，或要求重写。 |
| 美术风格 | 五种风格，每种有配色和一张游戏画面样图。 | 选一种，或选自己上传的图。 |
| 主角 | 按选定风格画的三版主角。2D 游戏的主角图都是透明背景。 | 选一版，或选自己上传的图。 |
| 其他角色 | 三版其他主要角色的合影，比例与主角一致。文档中没有其他主要角色时跳过。 | 选一版，或选自己上传的图。 |
| 核心玩法 | 三到五种玩法，第一种是文档本身的玩法。 | 选一种。 |
| 音乐 | 三种主题音乐方向，每种都能试听。 | 选一种。 |

每一步，创作者都可以写下想改的地方、上传参考图，然后让 AI 重新给出这一步的内容。每个请求都带上之前已确定的设定，并附上选定的图片：Codex 通过 `--image` 收到图片；Claude Code 会被告知图片的位置，并可以读取所在文件夹；模型以附件形式收到图片。改选某一步会让依赖它的步骤重新给出：换美术风格会重新给出角色和音乐，换主角会重新给出其他角色，换核心玩法会重新给出音乐，修改设定文档会重新给出之后的所有步骤。

- **图片。** Codex 用它的图像生成工具画图，Wing 从 Codex 报告的保存位置取图；没有报告时，从 `CODEX_HOME/generated_images` 下该会话的文件夹中取。其他编写者会被要求给出 SVG，Wing 去掉其中的脚本、事件处理和外部链接后保存。如果配置了图像模型，则改由图像模型按每个选项的描述画图。图片在提供时带有沙箱化的 Content-Security-Policy。
- **音乐。** 每个方向都附有一段短乐谱，由 `server/score-synth.mjs` 演奏成循环的 WAV：主旋律、拨弦、钟琴、铺底、弦乐、贝斯和三种鼓，最长 40 秒。配置了 MiniMax 密钥时，改由 MiniMax 按该方向的描述作曲。
- **游戏。** 编写者会收到设定文档、每一步的选择和选定的图片，游戏以设定文档中的名字命名。透明背景的主角图会成为 2D 游戏的第一个图片槽位，除非要为主角生成序列帧或骨骼。选定的音乐成为 `theme-bgm` 槽位。设定文档和选定的文件保存在游戏的 `design` 文件夹中，设定文档同时成为它的作品设定集。

分步创作保存在 Wing 主目录的 `guided/` 下，直到游戏写成或创作者放弃。分步创作需要 AI；没有 AI 时，请求以 `AI_UNAVAILABLE` 拒绝。

### 工作区

用一条消息交出整个游戏的 AI 是在盲写：它不能把游戏拆成模块，不能画素材，也不能运行游戏、看到画面。这样写出的游戏是一行很长的代码，所有角色都由基本形状拼成。所以 Codex 和 Claude Code 改为像开发者一样，在自己的文件夹里编写新游戏（`server/game-studio.mjs`）：

1. **文件夹。** 任务写在 `AGENTS.md` 中，给 Claude Code 的同一份写在 `CLAUDE.md` 中。任务包括描述、创作者的选择、分步创作确定的设定、Wing 记住的创作者偏好，以及完成标准。`.wing/studio/` 下放着引擎的 `llms.txt`、文档、指南卡片和示例游戏（`engine/`），Wing 的玩法基因（`genes.md`），以及创作者的参考图。此外还有引擎的类型声明和这类游戏的骨架（见[骨架](#骨架)）。
2. **Agent 先定计划，再编写。** Codex 在这个文件夹里以 `codex exec --skip-git-repo-check --sandbox workspace-write --json --output-last-message <file> -` 运行；Claude Code 以 `claude -p … --permission-mode acceptEdits --allowedTools Read Write Edit MultiEdit Glob Grep LS` 运行。两者都不在工具之外执行命令。
   - **计划。** 第一轮只写 `plan.json`：游戏类型、一句话说明的规模、各个系统（每个系统用 `connects` 说明它接在游戏的哪里），以及两到五个里程碑，每个里程碑完成后游戏都能启动和运行。像策略游戏这样大小的游戏，一轮写不完；而 Agent 做完一个场景就以为完成了，也就停在了那里。
   - **为生长而搭。** 游戏从核心长起来。第一个里程碑是游戏的核心，单独就能从开始玩到出结果：策略游戏就是一场完整的战斗。它搭在整个游戏的骨架上：完整的界面流程（后面里程碑的界面先用占位）、集中保存游戏状态的模块、放在数据表里的内容，以及与画面分开的规则。后面的里程碑读写这些状态、填上自己的占位界面，而不是重写游戏。
   - **先做核心。** 默认情况下（新建窗口里"搭建"选"先做核心玩法"，即 `choices.build` 为 `'core'`），Wing 这次只做第一个里程碑，其余的留给创作者以后逐步要求。选"一次做完整个游戏"（`'whole'`）时，Wing 每轮做一个里程碑，最多五个。两个里程碑之间，Wing 检查一次代码（修正一轮）并试玩一次，下一步的请求会带上看到的情况，Codex 还会收到截图。某一步没有完成时，搭建就此停止，游戏按做到的样子交付。只做了一部分的游戏，最后的试玩按已做的里程碑来评判。
   - **文件。** Agent 把游戏写成 `src/` 下的模块，把图画进 `assets/`，并在 `wing.game.json` 中说明游戏：名字、文案、游戏类型、适合的基因和槽位。`plan.json` 留在游戏里。项目把计划记为 `plan`（每个里程碑记录它要做什么、包含哪些系统、是否已搭建），把这次的选择记为 `build`。回复和作品设定集会列出规模、各个系统、已搭建（✅）和待搭建（⏭）的里程碑，以及下一步。
   - **没有计划时。** Agent 如果在第一轮就直接写完了游戏，就按写好的游戏接收。
3. **美术。** 每张图都是一个槽位（`{ id, label, kind, file, cutout? }`），代码用 `game.image(wing.asset(id), …)` 按需绘制任意多次。Codex 用它的图像工具画图；它画了但没存进文件夹的图，按画的顺序依次放进缺少文件的槽位。标记了 `cutout` 的槽位，图片纯洋红色的背景会被去掉。Claude Code 画 SVG，只保留其中的形状。
   - **统一风格。** 在画其他图之前，Agent 先画 `assets/style.png`：一张包含游戏世界、主角和配色的图（没有图像工具时画 `assets/style.svg`，即色板和一个按这种风格画的角色），之后的每张图都照它来画。风格图画好后，Codex 的每个请求都会附上它。
   - **代码自己加载的图。** 用相对路径 `game.image('assets/…')` 加载的图，从游戏的文件夹读取。加载不了的图画成灰色占位，并作为页面报错记录下来，试玩会把它交给 Agent；游戏不会因此停下。通过游戏自己的辅助函数使用的槽位，只要代码在 `.asset(` 附近写出它的 id，就会保留。
4. **检查。** Wing 按引擎的类型声明检查代码，并把发现的问题接着交给同一个 Agent 会话，做法见[贴合白鹭引擎 7](#贴合白鹭引擎-7)。
5. **试玩。** Wing 在无界面的 Edge 或 Chrome 中按游戏的舞台尺寸试玩（`server/playtest.mjs`，由 `playwright-core` 驱动）。它截三张图：一张在任何操作之前；一张在按住方向键、WASD 和空格，并在舞台上点击和拖动时；一张在几秒之后。然后把这些截图接着交给同一个 Agent 会话：Codex 通过 `--image` 收到，Claude Code 从文件夹中读取。同时交去的还有页面报错、帧率、游戏通过 `wing.state` 报告的状态、它的事件，以及画面变化了多少。截图之后，游戏会自己玩一段，Wing 看它的各个系统有没有运转起来（见[游戏自己玩](#游戏自己玩)）。Agent 修正看到的问题，或者回答 DONE。每次修改后都重新试玩，默认 2 轮；「AI 模型中心」的设置可以用 `studioReviewRounds` 改为 0 到 4 轮，设为 0 时里程碑之间的试玩也一并跳过。没有浏览器时跳过试玩，游戏按写好的样子显示。
6. **游戏。** 这个文件夹去掉任务文件和 `.wing/studio/` 后成为项目。Agent 没有写完游戏时，Wing 在同一会话中再请它完成一次；仍未写完则不创建游戏，并删除它的文件夹。

Agent 编写期间，舞台以工作名 `studio-<id>` 运行这个文件夹，试玩打开的就是它。在「AI 模型中心」的设置中写 `"studio": false`，所有 Agent 都改为以一条消息作答。

- **按 Wing 能读的方式读文本。** Windows 上的 PowerShell 写文件时会加字节顺序标记（BOM），而 `JSON.parse` 不接受它：Codex 的一次真实运行就这样写出了 `plan.json`，Wing 没有读到计划，游戏是在没有计划的情况下做出来的。现在每一轮之后，Wing 都会去掉 Agent 可写的文本文件开头的 BOM。
- **创作者看到的。** 每次试玩的进度报告都带有试玩画面的小图（`shots`）和系统检查的一行结果，进度视图把它们显示在 Agent 的步骤下面。
- **设置。** 「AI 模型中心」的本机 Agent 面板可以设置是否启用工作区（`studio`）、试玩轮数（`studioReviewRounds`）和游戏自己玩的秒数（`studioAutoplaySeconds`）。
- **遗留的文件夹。** Wing 在 Agent 工作时停止，会留下工作区文件夹。下次启动时，Wing 删除其中超过六小时、不属于任何项目、也没有正在运行的工作区使用的文件夹。

### 骨架

一步步长成的游戏，从第一个里程碑起就需要能容纳整个游戏的结构；单独写出的第一个场景，会被后面的里程碑重写。所以工作区里的新游戏从这类游戏的骨架（`server/skeletons/`）开始，并按舞台尺寸调整：

| 骨架 | 游戏类型 | 包含什么 |
| --- | --- | --- |
| `strategy` | 策略 | 数据表里的势力、地区和武将；按回合进行的地图、战斗和结局；按与玩家相同的规则行动的对手（`ai.ts`）。 |
| `management` | 经营、放置 | 天数、金钱、库存和升级；准备、有顾客上门的店铺、每天的结算和结局。 |
| `adventure` | 角色扮演、剧情、探索 | 主角、地点、敌人和任务；可以行走的世界、战斗和结局。 |
| `levels` | 其他所有 2D 游戏 | 用图块地图画出的关卡，包括墙、玩家、可拾取物、危险、敌人和终点。 |
| `action3d` | 所有 3D 游戏 | 一波波的竞技场、放在模型槽位里的主角、敌人和结局。 |

每个骨架都能直接运行。`src/main.ts` 只加载一次数据表，注册各个场景并从标题画面开始；状态和它的 `report()` 在 `state.ts` 中，默认数据表在 `data.ts` 中，与画面分开的规则在 `rules.ts` 中，`autoplay.ts` 负责自动游玩。骨架按描述所属的游戏类型选择（`skeletonFor`），项目把它记为 `skeleton`。任务中的"The skeleton"一节说明每个文件的用途，并要求 Agent 在骨架上把游戏做大：第一个里程碑填上核心，后面里程碑的占位原样保留。没有骨架的游戏从单个 `src/main.ts` 开始。

### 游戏自己玩

截图只能说明游戏画出来了，说明不了它的系统能不能运转。截图之后，试玩以 `?autoplay=1` 再次打开游戏。这时 `wing.autoplay` 为真，游戏的 `src/autoplay.ts` 以三倍速度替玩家玩：移动、拾取、战斗、结束回合。Wing 每半秒读取一次游戏通过 `wing.state` 报告的状态，最多 20 秒（`studioAutoplaySeconds`，0 到 60；0 表示跳过），直到报告说游戏已经结束（`outcome` 为 `won` 或 `lost`、出现 `winner`，或进入 `end` 场景）或时间用完，然后再截第四张图。

`plan.json` 中的系统可以写明 `check`：游戏报告的某个数值，以及游戏进行时它应当怎样变化：`increases`（增加）、`decreases`（减少）或 `changes`（变化）。`checkSystems` 拿看到的数值与之对照。Agent 会收到每个数值的变化、游戏是否结束，以及每项检查的 ✅ 或 ❌，并修正没有动起来的部分；给创作者的回复也用一行说明同样的结果。

### 工作区里的模型

通过 API 使用的模型不能打开文件、不能运行工具，所以过去只能以一条消息交出整个游戏。工作区开启时，在「AI 模型中心」配置了密钥的模型排在 Codex 和 Claude Code 之后，也在自己的文件夹里编写，除非「AI 模型中心」要求只用本机 Agent（`server/model-studio.mjs`）。它的每个回答都包含一个 `json` 代码块，列出要做的动作；Wing 在文件夹里执行这些动作，再把结果告诉它：

- **动作。** `list` 列出文件夹，`read` 读取文件（前 60,000 个字符），`search` 查找文字，`write` 写入整个文件，`done` 用一行中文说明完成了什么。
- **范围。** 所有路径都限制在文件夹之内。它可以写 `src/` 下的 TypeScript 模块、`assets/` 中的 SVG 图片和 JSON、`tuning.json`、`tables.json`、`wing.game.json` 和 `plan.json`；其他文件 Wing 一律拒绝，并告诉它原因。
- **轮数。** 一个请求最多 40 轮。每一轮完整发送请求和最近六条，更早的缩短：模型写过的文件只写明路径和行数，需要时再读一次。连续三个回答里都没有动作时，这个请求结束。
- **图片。** 如果所用的服务能读图，它会像 Codex 一样收到创作者的参考图、风格图和试玩截图。

新游戏、修改和重新生成，它都与本机 Agent 走同样的计划、里程碑、检查和试玩，创作者看到的名称是"主模型 (服务名)"。

### 测量与回放工作区

`scripts/studio-benchmark.mjs` 用真实的 Agent，按一组描述、通过工作台自己的接口制作游戏。它为每个游戏计时，记录 Wing 的进度、试玩截图、自动游玩和系统检查，并可以用 `--grow` 继续搭建后面的里程碑。它会消耗 Agent 的额度，所以不属于测试；结果里不出现输出文件夹以外的路径。它第一次用 Codex 运行，就发现了测试里的替身 Agent 没有暴露的三个问题：`plan.json` 开头的 BOM；用相对路径加载的图片，舞台无法提供，游戏因此停下；以及通过辅助函数使用的图片槽位被 Wing 去掉了。

设置 `WING_STUDIO_RECORD`（测量脚本中用 `--record`）时，Wing 把 Agent 的每一轮录在每次工作区运行各自的文件夹里。它写的文本文件按仓库的文本规范保存；`turn-<n>.json` 记录它收到的请求、它的回答、它删除的文件、带 BOM 或用 CRLF 换行写出的文件，以及它画的图（只记名称和大小）。测试里的替身 Agent 可以回放这样的录制（`FAKE_AGENT_REPLAY`），这样真实 Agent 写出的游戏不需要 Agent 本身，也能在测试中走完整个工作区流程。

`scripts/studio-replay-fixture.mjs` 把一份录制整理成回放：新游戏整理为两轮，即它的计划，以及经过检查和试玩后 Agent 最终留下的游戏；之后搭建的一步整理为一轮。一项测试回放 `tests/fixtures/replays/` 下的每一份录制。
- **样例。** `autumn-fox` 是骨架与自动游玩改动之后那次测量中，Codex 写出并搭建了第二步的平台跳跃游戏。它搭建第二步时，有一个模块是带 BOM、用 CRLF 换行写出的。
- **记录。** 那次测量和改动之前的一次，记录在 [`verification/wing-studio-benchmark-20261205.json`](../../verification/wing-studio-benchmark-20261205.json)。
  - 改动之前，四个游戏中有三个在启动时就停下，策略游戏是在没读到计划的情况下做出来的。
  - 改动之后，四个都能启动；计划为每个系统都写了检查项，四个中有三个自己玩到了结局。
  - 经营游戏在 20 秒内没有过完一天。

### 在工作区里修改

以一条消息完成的修改，是对 Wing 为它挑出的几个模块做“查找并替换”的补丁。编写者既看不到补丁被应用，也看不到游戏运行；曾有编写者在 Wing 已经应用补丁之后，仍在总结里写“补丁尚未应用或进行游戏运行验证”。所以 Codex 和 Claude Code 修改模块化游戏时，也像编写新游戏一样，在游戏的副本上完成：

1. **副本。** Wing 把游戏复制到一个单独的文件夹，不带 Wing 自己的记录（`.wing/`）、`design` 文件夹和 `wing.project.json`。副本中再加上任务、引擎资料、玩法基因、带批注的画面和附带的图片，以及列出游戏槽位的 `wing.game.json`，文件夹里的每张图都按文件标出。任务包括创作者的要求、在舞台上点选的对象、游戏最初的描述、Wing 对这个游戏和创作者的记忆，以及创作者锁定的手感参数。任务要求把要求的改动完整做出来，只改要求的部分，游戏的其余部分保持现在的玩法。
2. **Agent 修改副本**，使用的工具与编写新游戏时相同，最后用一行中文回答玩家能看到的变化。
3. **检查和试玩。** Wing 按引擎的类型声明检查代码（游戏原有的问题不算这次修改的），试玩一次副本，并把截图接着交给同一个 Agent 会话，问它改动有没有显示出来、能不能用，以及原来能用的地方有没有被改坏。「AI 模型中心」设置中的 `studioReviewRounds` 为 0 时跳过试玩。
4. **放回游戏。** 改动和新增的模块、删除的模块、`assets/` 中新增和改动的文件、`tuning.json`、`tables.json` 和 `plan.json` 放回游戏，Agent 新加的槽位并入游戏的槽位。锁定的手感参数保持原值。副本随后删除。Agent 没有改动任何文件时，不生成新的修订版本。

回复先是 Agent 的那一行话，然后是 Wing 做了什么：放回了几个文件（列在回复下方）、引擎检查是否通过，以及最后一次试玩看到了什么，包括 Agent 在试玩后是否又改过游戏。用补丁完成的修改会补充说明 Wing 改了哪些模块，以及这次没有试玩。两个 Agent 都失败时，其他 Agent 和模型照旧以补丁作答。

### 一步步把游戏做完整

计划里还有里程碑没搭建的游戏，通过修改一步步长成，每次一个里程碑：

- **路线图卡片。** 不论副导演的模式如何，副导演台都把下一个里程碑放在最前面，显示为"🧱 下一步 · 第 k/n 步"，并写明这一步要做什么、包含哪些系统。按钮"🧱 搭建这一步"会带上里程碑的序号 `milestone` 发出修改；这张卡片不能作为偏好被忽略。以前导播台上给每个游戏都一样的固定按钮已经去掉。
- **用话说。** 「继续搭建」「做下一步」「下一步」或单独一句「继续做」，也表示要搭建下一个里程碑（`nextStepRequest`）；「继续做战斗的特效」仍按修改处理。
- **路线图。** 卡片下方的"📋 路线图"列出各步。还没搭建的一步，可以和相邻的、同样没搭建的一步交换位置（↑ ↓），也可以跳过（✕）；还可以在最后加一步并写上标题，最多五步（`POST /api/projects/:id/roadmap`，`action` 为 `up`、`down`、`skip` 或 `add`）。项目的 `plan` 和游戏的 `plan.json` 一起改，`plan.json` 中 Agent 写的其他内容保持不变；不能做的改动以 `ROADMAP_INVALID` 拒绝。
- **请求。** Agent 收到的是 `plan.json` 中描述的这个里程碑，包括它的系统和这些系统接在哪里，要求把它接进现有游戏：读写游戏状态，填上它的占位界面，保留之前里程碑做好的内容。最后一个里程碑还要补完美术、声音、开始画面和结局。创作者自己的话附在后面。这次修改和其他修改一样，在副本上完成，经过检查和试玩。
- **计划。** AI 写完这次修改后，这个里程碑就记为已搭建。项目的 `plan` 跟随修改后的 `plan.json` 更新：修改中加了系统，计划里也会加上；之前搭好的里程碑仍记为已搭建。回复说明搭建了哪一步，列出各步，并写明下一步。每一步都是一个修订版本，不满意可以回滚。

### 重新生成游戏

「重新生成这个游戏」「重做一遍」“regenerate”这类请求，在没有批注、没有点选、没有附件时，表示要重新生成整个游戏，而不是修改（`regenerateRequest`）。请求后面接着写的内容，例如「重新生成这个游戏，节奏快一点」，会一并带上；只重做某一部分的请求，例如「重新生成主角的图片」，仍按修改处理。

- **之前。** 工作台先为整个项目存一份快照，标签为“重新生成前”。
- **编写者**按编写新游戏的方式（优先在工作区里）来写，依据是游戏最初的描述、创作者之后提过的要求（最近 12 条，不含"继续搭建"这类请求）和这次的补充。游戏保持原来的维度、横竖屏方向和 `build` 选择：先做核心的游戏，重新生成时也先做核心。
- **游戏**保留它的 id、名字、`assets/` 中的图片、锁定参数和 Wing 对它的记忆。新的模块、手感参数、数据表和槽位替换旧的，布局清空。新版本是下一个修订版本，旧版本留在修订历史里。

没有 AI 时，请求以 `AI_UNAVAILABLE` 拒绝，不会用离线玩法顶替这个游戏。

### 玩法基因

Wing 的玩法基因（`server/gameplay-genes.mjs`）是能加深游戏的机制，每个都标明适合哪些游戏类型。完美弹反、擦弹回能、反弹连锁、连击狂热、视野诱敌和环绕武器来自 Wing 的离线玩法；三幕递进、首领决战、三选一构筑、图鉴、稀有度、升级、委托、分支选择等是相应类型游戏的常见机制。

- 不经创作者同意，不把任何基因写进游戏。编写游戏的 AI 挑出最适合的两到四个，并逐一说明理由；项目把它们存为 `genes`，把游戏类型存为 `gameGenre`。
- 副导演台每次提供两个建议。编写者挑的排在前面，然后是描述所属游戏类型的基因。
- 点「一键试做」会把这个基因作为一次修改发出。这款游戏不再推荐它，创作者的偏好中这个基因加一票。
- 忽略一个基因，会把它从这款游戏的建议中移除，并减一票。累计两票反对的基因，在所有游戏中都不再推荐。

票数存在偏好档案的 `geneVotes` 中；每个项目采用和忽略过的基因存在项目的 `.wing/genes.json` 中。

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
| `model3d` | `wing.slot3d(id, { fallback, … })` | `.glb` 或 `.gltf` 模型，缩放到替身的包围盒内并跟随替身。游戏仍然移动替身、用替身做判定。 |
| `audio_sfx` | `game.sfx.play(name)` | 播放该文件，代替槽位 `sounds` 中列出的每个声音；没有 `sounds` 的 `sfx-<name>` 槽位替换 `<name>`。其他声音不变。 |
| `audio_bgm`，或 id 以 `-bgm` 结尾 | — | 背景音乐，游戏打开后循环播放；浏览器要求玩家先操作时，在第一次点击、触摸或按键时开始播放。 |

舞台启动数据带有 `slots`（每个槽位的文件；模型槽位给出模型本身，而不是模型的预览图）和 `sounds`（每个音效槽位替换的声音）。可试玩导出带有同样的数据，每个文件按自己的类型内联，例如 `audio/wav` 或 `model/gltf-binary`。

槽位的格式是 `{ id, label, kind, prompt, sounds? }`。3D 游戏使用 `model3d` 槽位和声音槽位；`sprite2d` 和 `spine2d` 槽位属于 2D 游戏。AI 可能把槽位写成几种不同的形式，Wing 都能读懂：

- 写成 `type` 的类型和写成 `description` 的描述，分别按 `kind` 和 `prompt` 读取。
- 没有类型的槽位：如果列出了声音，或者名为 `sfx-…`、`…-bgm`，就是声音槽位；否则在 3D 游戏里是模型，在 2D 游戏里是图片。
- 新建游戏时，槽位会与代码对齐：图片或模型槽位的类型以代码中的用法为准，代码没有用到的槽位会被去掉，代码用到却没有声明的槽位会被补上。
- 在工作区里写成的游戏，用 `file` 指明每张图在 `assets/` 中的文件；以一条消息写成的游戏可以用 `svg` 给出图片，Wing 只保留其中的形状并存进 `assets/`。两种情况下，槽位都指向保存好的文件。
- 3D 游戏做好或改完后，如果「AI 模型中心」配置了 Tripo 或 Meshy 的密钥，还没有模型的模型槽位会交给它按描述生成，最多四个。Wing 等每个任务完成（最多六分钟），把 `.glb` 存进 `assets/` 并放进槽位，再通知舞台，舞台用它替换替身显示。混元 3D 和 Rodin 暂时还不用于这一步。

新增一个在游戏里不会显示的槽位（3D 游戏里的图片或骨骼，2D 游戏里的模型）会以 `SLOT_KIND_INVALID` 拒绝。面板只提供游戏能显示的类型；遇到游戏无法显示的槽位，会在该槽位上给出提示。

官方模板受保护。第一次修改会在工作区生成一份副本，修改写入副本，剧场切换到副本，之后的修改都写入同一份副本。

没有连接美术或声音服务时，Wing 按槽位名称生成示意素材：矢量图片、合成音效或参数化模型。剧场把示意素材放上舞台时会说明这一点。
