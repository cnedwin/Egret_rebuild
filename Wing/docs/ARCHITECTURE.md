# Egret Wing Architecture & Technical Reference

This document describes the directory layout, core subsystem responsibilities, HTTP/WebSocket/MCP endpoints, and cross-platform desktop packaging pipeline of **Egret Wing**.

---

## 1. Repository Structure

```text
Wing/
├── bin/
│   ├── egret-wing.mjs            # CLI entry point (--port / --no-open)
│   └── egret-wing-mcp.mjs        # Stdio MCP server entry point
├── server/
│   ├── index.mjs                 # Core HTTP + WebSocket + MCP server & router
│   ├── workspace-manager.mjs     # Project Hub, Copy-on-Write template isolation & ZIP backups
│   ├── ts-modular.mjs            # Modular TS scaffolding, live transpilation, syntax gate & diff patcher
│   ├── asset-pipeline.mjs        # Drag-and-drop asset importer (PNG/MP3/Spine 4.x) & Spine synthesizer
│   ├── atlas-baker.mjs           # Pure-Node PNG codec, SVG rasterizer & texture atlas packer
│   ├── weapp-adapter.mjs         # egret7-weapp-adapter.js generator, JSVM verifier & DevTools launcher
│   ├── exporter.mjs              # WeChat/Douyin subpackage ZIP, Playable Ad HTML & source ZIP exporter
│   ├── desktop-runtime.mjs       # Native OS file/folder dialogs, crash shield & SHA-256 OTA updater
│   ├── agent-orchestrator.mjs    # AI game synthesis, surgical iteration & silent auto-heal
│   ├── multimodal-byok.mjs       # 13-provider BYOK gateway & local CLI auto-detect/install manager
│   ├── memory-engine.mjs         # 4-layer living memory, @pinned locks & revision history
│   ├── legacy-migrator.mjs       # Egret 5.x (EXML/RES/EUI) project scanner & remaster pipeline
│   ├── codirector.mjs            # Proactive co-director & automated playtest card generator
│   ├── mcp-server.mjs            # Streamable HTTP (/mcp) JSON-RPC dispatcher
│   └── qr-svg.mjs                # Zero-dependency LAN QR SVG generator
├── src/
│   ├── App.tsx                   # React workbench UI (stage, companion dock, hub, desktop modal)
│   ├── main.tsx                  # Frontend mount entry
│   └── styles.css                # Egret 7 Visual Identity v1.0 dark & light themes
├── public/
│   ├── stage.html                # Isolated WebGL2 stage host (reticles, safe-area guide, scrub overlay)
│   ├── mobile-play.html          # Mobile scan-to-play companion (0ms WebSocket slider sync)
│   ├── runtime/wing-sdk.mjs      # Runtime SDK (Spine interpolator, UI prefabs, ad stubs, telemetry)
│   └── brand/                    # Official Egret 7 SVG/PNG brand assets & design tokens
├── games/                        # 5 read-only protected official showcase projects
├── vendor/egret2d/               # Egret Engine 7.0.6 runtime, type declarations & llms.txt
├── desktop/
│   ├── win32/                    # Native Win64 launcher (EgretWingLauncher.cs) & Setup (EgretWingSetup.cs)
│   ├── tauri/                    # Tauri v2 desktop shell (Windows NSIS & macOS Universal .dmg)
│   └── electron/                 # Electron + electron-builder cross-platform packaging config
├── scripts/
│   └── build-desktop.mjs         # Zero-environment Windows Setup.exe compiler pipeline
├── .github/workflows/
│   └── desktop-release.yml       # GitHub Actions Windows .exe & macOS .dmg build workflow
└── tests/
    └── wing-e2e.test.mjs         # 18-section end-to-end verification suite covering P0~P2
```

---

## 2. Key Architectural Decisions

1. **Copy-on-Write Template Isolation**: Built-in projects under `games/` are guarded (`protectTemplates: true`). Any mutation via the UI or MCP triggers `ensureWritableTarget()`, automatically forking a writable modular TypeScript copy into the user's workspace.
2. **Zero-Error Mini-Game Runtime Bridge**:
   - `egret7-weapp-adapter.js` reserves the first `wx.createCanvas()` call as `__WING_WEAPP_MAIN_CANVAS__`, normalizes `getContextAttributes()` / `getFramebufferAttachmentParameter()`, shims `DOMException` / `AbortController`, and maps `wx.onTouch*` events to `PointerEvent`.
   - `atlas-baker.mjs` pre-bakes all SVGs into `atlas-0.png` + `atlas-0.json` so zero `.svg` files remain in `subpackages/assets/`.
3. **Zero-Environment Desktop Packaging & Safe OTA Updates**:
   - `desktop/win32/EgretWingLauncher.cs` supervises the bundled `runtime/node.exe` sidecar and restarts it within `<0.6s` on unexpected termination.
   - `server/desktop-runtime.mjs` verifies SHA-256 digests before atomically applying OTA updates, rejects path traversal or writes under `games/`, and saves a `rollback.zip` snapshot before overwriting files.

---

## 3. Core API Surface

| Domain | Endpoints | Purpose |
| --- | --- | --- |
| Workspace & Hub | `GET /api/bootstrap`, `POST /api/projects/:id/fork`, `open-external`, `rename` | Manage user workspace, fork templates, mount disk folders |
| Modular TS | `GET/POST /api/projects/:id/files`, `POST /api/projects/:id/upgrade-modular` | Edit TypeScript modules with syntax guard & live transpilation |
| Assets & Atlas | `POST /api/projects/:id/assets/import`, `POST /api/projects/:id/bake-atlas` | Import PNG/MP3/Spine 4.x assets & bake PNG texture atlases |
| Mini-Game QA | `POST /api/projects/:id/verify-weapp`, `GET /api/devtools/status`, `launch-devtools` | Run isolated JSVM boot verification & launch local DevTools |
| Desktop & OTA | `GET /api/desktop/status`, `POST /api/desktop/pick-folder`, `check-update`, `apply-update`, `rollback-update` | Native OS dialogs, crash telemetry, and SHA-256 OTA updates |
| MCP | `POST /mcp` | Streamable HTTP JSON-RPC MCP endpoint |
