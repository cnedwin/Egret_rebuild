# Egret Wing 工程架构与技术白皮书

本文档说明 **Egret Wing（白鹭引擎 7 AI-Native 游戏创作工作台）** 的目录结构、核心子系统职责、HTTP/WebSocket/MCP 接口约定与桌面跨端分发管线。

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
│   ├── agent-orchestrator.mjs    # AI 创意合成、局部迭代与静默自愈编排器
│   ├── multimodal-byok.mjs       # 13 家多模态厂商网关与本地 CLI 自动检测/安装管理器
│   ├── memory-engine.mjs         # 四层活体记忆、@pinned 手感锁与修订历史引擎
│   ├── legacy-migrator.mjs       # Egret 5.x (EXML/RES/EUI) 工程扫描与升维迁移器
│   ├── codirector.mjs            # 主动副导演与三角色体检建议生成器
│   ├── mcp-server.mjs            # Streamable HTTP (/mcp) JSON-RPC 调度器
│   └── qr-svg.mjs                # 零依赖局域网扫码 SVG 二维码生成器
├── src/
│   ├── App.tsx                   # React 工作台主界面（舞台中心、伴侣坞、项目主页、桌面中心）
│   ├── main.tsx                  # 前端挂载入口
│   └── styles.css                # 遵循《白鹭引擎 7 视觉规范 v1.0》的深/浅双主题样式表
├── public/
│   ├── stage.html                # WebGL2 隔离舞台容器（拖拽框、安全区参考线、快照回溯）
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
│   └── build-desktop.mjs         # 免 Node 环境单文件 Setup.exe 一键编译打包管线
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
   - `server/desktop-runtime.mjs` 的 OTA 热更新强制校验 `SHA-256`，禁止路径穿越与覆盖 `games/` 用户/模板目录，并在覆写前自动打包 `rollback.zip` 供一键回滚。

---

## 3. 主要 API 端点速览

| 分类 | 方法与路径 | 说明 |
| --- | --- | --- |
| 工作区与项目 | `GET /api/bootstrap` / `GET /api/workspace` | 初始化工作台、项目目录与工作区配置 |
| | `POST /api/projects/:id/fork` / `open-external` / `rename` | 克隆母版副本、挂载本地磁盘工程、重命名 |
| 多模块 TS | `GET/POST /api/projects/:id/files` | 列出与保存模块（含 TS 语法门禁与快照） |
| | `POST /api/projects/:id/upgrade-modular` | 一键升级为四目录模块化 TypeScript 工程 |
| 资产与图集 | `POST /api/projects/:id/assets/import` | 拖拽导入图片/音频/Spine 4.x 资源 |
| | `POST /api/projects/:id/bake-atlas` | 烘焙标准 `atlas-0.png + atlas-0.json` 图集 |
| 小游戏真机 | `POST /api/projects/:id/verify-weapp` | 启动无 DOM 微信 `wx` JSVM 隔离沙箱预检 |
| | `GET /api/devtools/status` / `POST .../launch-devtools` | 探测并一键解包拉起微信/抖音开发者工具 |
| 桌面端与 OTA | `GET /api/desktop/status` | 获取桌面壳、守护自愈计数、快捷键与产物状态 |
| | `POST /api/desktop/pick-folder` / `pick-files` / `reveal` | 唤起系统原生目录/文件选择框与资源管理器 |
| | `POST /api/desktop/check-update` / `apply-update` / `rollback-update` | 检查、SHA-256 校验应用与回滚 OTA 热更新 |
| 无感 MCP | `POST /mcp` | 标准 Streamable HTTP MCP 服务端点 |
