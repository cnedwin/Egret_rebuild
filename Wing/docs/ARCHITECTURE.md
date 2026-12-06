# Egret Wing Architecture & Technical Reference

This document describes the directory layout, core subsystem responsibilities, HTTP/WebSocket/MCP endpoints, and cross-platform desktop packaging pipeline of **Egret Wing**.

---

## Terms

The interface uses the language of a theater:

- **Theater** (剧场): the whole of Wing as the creator sees it.
- **Stage** (舞台): the middle, where the game plays and is paused, inspected and marked.
- **Co-director's desk** (副导演台): the panel on the right, with the co-director's suggestions and the tabs for feel and tables, art and sound, and memory.
- **Director's desk** (导播台): the input at the foot of the co-director's desk, where the creator writes what to change, attaches pictures and submits marks.

The code keeps its earlier names: the workbench (`handleWorkbenchRequest`), the companion dock (`.companion-dock`) and the chat composer (`.chat-composer`).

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
│   ├── agent-orchestrator.mjs    # Who writes a game or an edit and in what order; auto-heal
│   ├── local-agents.mjs          # Runs a local agent and reads its events as the creator's progress notes
│   ├── studio-replies.mjs        # What the creator is told: replies, the plan's steps, requests for a step or a game anew
│   ├── builtin-edit.mjs          # The edit Wing makes itself when no AI is available
│   ├── model-studio.mjs          # A model reached by its API, working in the studio through actions Wing does for it
│   ├── guided-creation.mjs       # Step-by-step creation: design document, art, characters, play and music picks
│   ├── score-synth.mjs           # Plays a short score an AI wrote as a looping WAV
│   ├── canvas-marks.mjs          # Marks drawn on the paused stage, checked and handed to the AI with an edit
│   ├── game-studio.mjs           # The studio: an agent writes a new game in a folder of its own, checked and playtested
│   ├── game-design.mjs           # A game's design document, read against its plan; the pictures it lists
│   ├── game-tests.mjs            # Runs a game's rule tests on a sandboxed copy and reads what failed
│   ├── agent-models.mjs          # The model and effort an agent works with, phase by phase
│   ├── skeletons/                # The skeleton a new game starts from, one for each kind of game
│   ├── engine-knowledge.mjs      # The engine's documents, guide cards and example games an AI reads
│   ├── gameplay-genes.mjs        # Gameplay genes: mechanics tied to the kinds of game they suit, offered to the creator
│   ├── playtest.mjs              # Plays a game in a headless Edge or Chrome and keeps pictures of it
│   ├── multimodal-byok.mjs       # 13-provider BYOK gateway & local CLI auto-detect/install manager
│   ├── memory-engine.mjs         # 4-layer living memory, @pinned locks & revision history
│   ├── legacy-migrator.mjs       # Egret 5.x (EXML/RES/EUI) project scanner & remaster pipeline
│   ├── codirector.mjs            # Proactive co-director & automated playtest card generator
│   ├── mcp-server.mjs            # Streamable HTTP (/mcp) JSON-RPC dispatcher
│   └── qr-svg.mjs                # Zero-dependency LAN QR SVG generator
├── src/
│   ├── App.tsx                   # React theater UI (stage, co-director's desk, director's desk, hub, desktop modal)
│   ├── main.tsx                  # Frontend mount entry
│   └── styles.css                # Egret 7 Visual Identity v1.0 dark & light themes
├── public/
│   ├── stage.html                # Isolated WebGL2 stage host (reticles, marks, safe-area guide, scrub overlay)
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
│   ├── build-desktop.mjs         # Zero-environment Windows Setup.exe compiler pipeline
│   └── studio-benchmark.mjs      # Measures the studio with a real agent; spends its quota, so not a test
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
   - Update discovery is read-only. The local service refuses online apply and rollback writes while trusted publisher signing is unavailable. Offline fixtures exercise digest verification and rollback.

---

## 3. Core API Surface

| Domain | Endpoints | Purpose |
| --- | --- | --- |
| Workspace & Hub | `GET /api/bootstrap`, `POST /api/projects/:id/fork`, `open-external`, `rename` | Manage user workspace, fork templates, mount disk folders |
| New games | `POST /api/projects/spark-create` | Write a new game from a description in one go |
| Guided creation | `POST /api/guided`, `GET`/`DELETE /api/guided/:id`, `POST /api/guided/:id/generate`, `upload`, `pick`, `build`, `GET /api/guided/:id/files/:name` | Settle a new game step by step, then write it |
| Edits | `POST /api/projects/:id/iterate` | Change a game as the creator asks, with what they marked on the paused stage |
| Roadmap | `POST /api/projects/:id/roadmap` | Move, skip or add a milestone the game has not built |
| Modular TS | `GET/POST /api/projects/:id/files`, `POST /api/projects/:id/upgrade-modular` | Edit TypeScript modules with syntax guard & live transpilation |
| Assets & Atlas | `POST /api/projects/:id/assets/import`, `POST /api/projects/:id/bake-atlas` | Import PNG/MP3/Spine 4.x assets & bake PNG texture atlases |
| Mini-Game QA | `POST /api/projects/:id/verify-weapp`, `GET /api/devtools/status`, `launch-devtools` | Run isolated JSVM boot verification & launch local DevTools |
| Desktop & OTA | `GET /api/desktop/status`, `POST /api/desktop/pick-folder`, `check-update` | Native dialogs, watchdog status and read-only update discovery |
| MCP | `POST /mcp` | Streamable HTTP JSON-RPC MCP endpoint |

---

## 4. TypeScript projects

A modular project imports Wing's runtime and the engine's types by name:

```ts
import { wingPlay } from '@egret/wing/runtime';
import type { WingContext } from '@egret/wing/runtime';
import type { DisplayObject, PlayGame } from '@egret/2d';
```

- `types/egret/` holds the engine's own declarations, copied from the `egret2d` and `egret3d` bundles Wing serves. Wing keeps them as that engine and does not list them among the project's files; the source ZIP carries them.
- `types/egret7-wing.d.ts` declares Wing's runtime: `wingPlay`, `wingPlay3d` and `WingContext`, typed with the engine's `PlayGame`, `Play3DGame`, `DisplayObject` and `Graphics`. `tsconfig.json` maps `@egret/wing/runtime`, `@egret/2d` and `@egret/3d` to these files, so `tsc --noEmit` checks a project against the engine it runs on.
- On the stage, Wing loads `@egret/wing/runtime` from `/runtime/wing-sdk.mjs`, and a value imported from `@egret/2d` or `@egret/3d` from its own copy of the engine. A project that imports `/runtime/wing-sdk.mjs` keeps working.
- Wing's runtime follows the engine's terms. A colour is a number, `0xRRGGBB`; a duration is in seconds. `onTune` and `onTable` return a function that ends the subscription and accept `{ signal }`, as the engine's subscriptions do.
- A project made by an earlier Wing gets these files when it is next opened, unless its `types/egret7-wing.d.ts` or `tsconfig.json` was edited. `EgretGraphics`, `EgretDisplayObject` and `EgretGameHandle` remain as deprecated names for `Graphics`, `DisplayObject` and `PlayGame`.

## 5. Errors

Every error of the theater's API is `{ code, error }`: `code` is stable and meant for programs, `error` is a sentence for people. An MCP tool error carries a Wing code as its JSON-RPC `data.code` when there is one. The two AI errors also carry `attempts`, one `{ name, ran, detail }` for each AI that was chosen or tried.

| Code | Status | Meaning |
| --- | --- | --- |
| `PROJECT_NOT_FOUND` | 404 | No project has that ID. |
| `PROJECT_DELETE_REFUSED` | 400 | The project cannot be deleted; the message says why. |
| `MODULE_PATH_INVALID` | 400 | The module path is empty or climbs out with `..`. |
| `MODULE_PATH_OUTSIDE` | 400 | The module path resolves outside the project. |
| `MODULE_SYNTAX` | 400 | The TypeScript module does not parse; the message names the line and column. |
| `PROMPT_EMPTY` | 400 | A new game needs a sentence or a reference file; an edit needs a sentence or a note on a pin. |
| `MARKS_INVALID` | 400 | The marks of an edit cannot be used: the picture is not the PNG or JPEG it says, there are more than 12 pins, or nothing is drawn. |
| `REVISION_NOT_FOUND` | 404 | The project has no such revision. |
| `SLOT_NOT_FOUND` | 404 | The project has no such asset slot. |
| `SLOT_KIND_INVALID` | 400 | The new slot would show nothing in this game: a skeleton in a 3D game, or a model in a 2D one. |
| `UPLOAD_DATA_INVALID` | 400 | An upload is not a base64 data URL. |
| `LAN_UNAVAILABLE` | 409 | No local network address can share the preview. |
| `LAN_PREVIEW_FAILED` | 409 | The network preview could not start. |
| `UPDATE_WRITES_DISABLED` | 403 | Applying or rolling back a desktop update is disabled. |
| `AI_UNAVAILABLE` | 503 | The AI chosen to write a game or an edit is not installed or has no API key. |
| `AI_GENERATION_FAILED` | 502 | Every AI that ran failed to write the game or the edit. |
| `GUIDED_NOT_FOUND` | 404 | No guided creation has that ID; it may have written its game or been abandoned. |
| `GUIDED_STEP_INVALID` | 400 | A guided creation has no such step. |
| `GUIDED_NOT_READY` | 409 | An earlier step is not settled, the step is skipped, or a step is still open when the game is asked for. |
| `GUIDED_BUSY` | 409 | The AI is still answering an earlier request of the same guided creation. |
| `GUIDED_OPTION_INVALID` | 400 | The step has no such option; the creator's own pictures can be picked only in picture steps. |
| `GUIDED_UPLOAD_EMPTY` | 400 | An upload to a step held no PNG, JPEG, WebP or GIF picture. |
| `GUIDED_DOC_EMPTY` | 400 | The design document was confirmed empty. |
| `ROADMAP_INVALID` | 400 | The roadmap cannot change so: the game has none, the step is built or not there, it cannot move that way, a new step has no title, or the roadmap holds eight steps. |
| `INTERNAL_ERROR` | 500 | An unexpected failure; the message says what failed. |

## 6. AI generation

A new game and an edit are written by the creator's AI, in this order:

1. The local agents, when AI Center allows them (`auto` or `local-cli`). An agent chosen in AI Center runs alone; with `auto`, every installed agent runs in turn until one writes the game. For each agent, a path set in AI Center comes first. Otherwise Wing looks on `PATH` and, on Windows, where the Codex and Claude desktop apps install their agents, newest build first:
   - `%LOCALAPPDATA%\OpenAI\Codex\bin\<build>\codex.exe`
   - `%LOCALAPPDATA%\Claude-Data\<profile>\claude-code\<version>\<build>\claude.exe`

   A new game, and an edit of a game written in modules, is written by Codex and Claude Code in a folder of their own (see [The studio](#the-studio) and [Edits in the studio](#edits-in-the-studio)). Every other agent answers in one message. Codex then runs as `codex exec --skip-git-repo-check --sandbox read-only --ephemeral --json --output-last-message <file> -`: it reads the specification on standard input, writes no files of the project, streams its events and leaves its answer in a temporary file. Claude Code runs as `claude -p <instruction> --output-format stream-json --verbose --include-partial-messages`. An agent has 30 minutes.
2. A model with an API key. While the studio is on, it first works in a folder of its own after Codex and Claude Code, unless AI Center asks for local agents only (see [A model in the studio](#a-model-in-the-studio)). If that fails, the other agents and the model answer in one message.

`GET /api/bootstrap` lists them as `byokStatus.gameWriters`, and the new-game window names them before anything is made.

**The main model** is the model with an API key that writes when no local agent does, and that guided creation, pictures and sound also use. `byokStatus.mainModel` says which it is (`id`, `name`, `textModel`) and how it last tested (`checked`: `ok`, `at`, `model`, `message`). It is `{ configured: false, offline }` when there is none, where `offline` means AI Center asks for the offline templates.

- **Testing keeps what works.** ⚡ 测活 in AI Center tests a provider with what its card holds (`POST /api/byok/ping`). A test that passes saves the key, address and models it tested at once, with the test, in `providers.local.json` in Wing's home, so a creator who closes AI Center without saving keeps them. A test that fails saves nothing, so a mistyped key does not replace a working one; a failed test of the key already saved is recorded. Changing a provider's key, address or model drops its earlier test.
- **Current interfaces.** Each provider is asked as its documentation stood on 6 December 2026, read for Wing's calls one by one:
  - **Text.** Claude speaks API version `2026-10-21` with up to 32000 tokens, as current models think within `max_tokens`, and only its text blocks are the answer. Gemini takes its key in `x-goog-api-key`, out of the address, and no temperature. GPT-6 and GPT-5 take no temperature, and OpenAI's test asks with `max_completion_tokens`. DeepSeek is `https://api.deepseek.com` without `/v1`. Qwen's and Doubao's current models see pictures.
  - **Pictures.** gpt-image 2.5, with a transparent background and no `response_format`. Nano Banana by generateContent, as Imagen is shut down. Recraft and FLUX on fal with `image_size`, Recraft V3 as a digital illustration. Seedream 5.5 without its "AI 生成" watermark. Wan 2.7 asked in messages and read from its task's choices.
  - **3D.** Tripo v3 and Meshy as the rigging section says. Tencent's ai3d signed by TC3-HMAC-SHA256 with the key written `SecretId:SecretKey`, a rapid job giving a GLB and a professional one of 3.0 or 3.1 a zip from which Wing takes the GLB. Rodin on `api.hyper3d.com` by form, its jobs followed by their key and its files listed by its id; a refusal can come as HTTP 201 with an `error` in its body.
  - **Sound.** ElevenLabs makes effects with Sound Effects v3, voices with Eleven v3, and music with Eleven Music v2.5. MiniMax speaks with Speech 2.8 at `api.minimax.cn` (or `api.minimax.io`, with a voice of its international list). Its music, closed to new users since 20 August 2026, falls back to Wing's own composition when refused.
  - **Saved settings.** Settings an earlier Wing saved that name a retired or deprecated model or address are read as the current one of the same kind (`withoutRetiredSettings`), in AI Center's tests too. `tests/provider-apis.test.mjs` keeps what Wing sends to stand-ins that answer as the documents show; no request was made to a real service.
- **The reminder.** First on the co-director's desk, whichever tab is open, Wing reminds the creator when there is no main model, when it has not been tested (with a button that tests it) and when its last test failed. 稍后 puts off that reminder until the browser session ends. The new-game window says so too when a local agent would write but no model could take over, and AI Center states the main model at its top. Offline templates chosen in AI Center are no omission and bring no reminder.

While a creation or an edit runs, the editor socket's `agent-progress` messages say where it is. A local agent's turn begins with phase `cli`, which names the `agent`. While it works, phase `cli-activity` carries `chars`, the characters it has written so far. From time to time it also carries `note`, a line in plain words, and `plan`, the agent's steps, each with `text` and `done`:

- Codex and Claude Code are asked to lay out their work as a plan in Chinese with their plan tools, and to say each step in one Chinese line.
- A command an agent runs is described by what it does, such as reading a document, searching or looking through a folder. The command, its shell and its paths are never shown.
- Thinking in another language reads as "正在构思玩法与画面".
- Claude Code streams its answer, and Wing tells its milestones as they arrive: the game's name, the code begun, every 40 lines of it, the feel settings and the replaceable art.

The new-game window and the co-director's desk show the steps, the time taken, a moving bar, the agent's plan as a checklist and its latest lines.

The new-game window also offers picks: 2D or 3D, landscape or portrait, and for a 2D game how its main character moves (a still picture, four frames or a Spine skeleton). The request carries them as `choices`, and the writer is told to follow them. A game of the other dimension than the one picked is refused, and the next writer tries. With frames or Spine, Wing makes the animation for the main character, the first picture slot, before the game opens. Without AI, the offline genres follow the dimension and orientation picked. For a 3D game, picked or named in the description by the words that make Wing write it in 3D (3D, 三维, 立体, 第一人称, 第三人称, 山谷, 世界), when AI Center has no 3D service in use that can make its models (Tripo or Meshy, with a key, picked or first in line), the window says that its people and buildings will be stand-ins built from shapes until one is, and 去设置 opens AI Center at its specialist services.

The creator's description defines the game: its setting, its core loop, its controls and every system it names. The writer is asked for a complete small game: one a player can start, play through and finish, with a win and a loss or, in a calm game, a clear long goal, a crafted world, controls that answer at once, a side that acts by the same rules as the player, art in one style, and sound.

- **The kind of game.** When the description names a kind of game or an existing game (仿…, 像…, like …), the game has the systems games of that kind are made of: a strategy game its map, turns, economy, people and battles, not a battle alone. Wing asked for a vertical slice before, and a request for a game in the manner of a classic strategy game came back as one battlefield. Its scale is that of games of the kind, reached over the milestones (see [The studio](#the-studio)). The game is original: nothing is taken from a named game but its kind, while history and legend are free to use.
- **Nothing laid on top.** Mechanics that would only deepen the game, such as a boss, waves, pick-of-three cards or a score rank, are not added unless the description names them. The gameplay genes that fit the game are offered to the creator instead (see [Gameplay genes](#gameplay-genes)), and the director's desk offers no fixed mechanics of its own.

- **The chosen AI is missing or fails.** The request fails with `AI_UNAVAILABLE` or `AI_GENERATION_FAILED` and makes or changes nothing. A failed agent is reported in its own words, from standard error or standard output.
- **An earlier AI fails and a later one writes the game.** The project or edit carries a `notice` that says why each earlier AI failed and which one wrote it. The Claude Code inside the Claude desktop app, for one, is signed in only for the app's own sessions; run on its own, it answers `Not logged in · Please run /login`.
- **An agent says it is not logged in.** While AI Center leaves the choice of agent to Wing (`auto`) and another agent or a model can write, Wing does not ask that agent again for 30 minutes, so the creator is told once rather than at every edit. Saving AI Center's settings or testing an agent there asks it again at once. When nothing else writes either, the refusal names it.
- **No AI is connected at all.** Wing makes a game from one of its six offline genres. The project carries `notice`, which names the genre and says it is not the game described. An edit made without AI carries a `notice` too.
- **Offline templates are chosen in AI Center.** Wing uses the genres without a notice.

An offline game is named in the words of the description's first clause.

### Keeping to Egret Engine 7

Models know three.js and other engines far better than Egret Engine 7, and fill what they do not know with those habits. One generated game wrote its 3D look as `{ fog: 0x233d56, fogNear: 28, fogFar: 75, ambient: 0.8 }`. The engine reads `fog` as the thickness of the air, so the colour hid the whole world behind the background. Wing keeps generated code to the engine in four steps:

1. **The engine's own guide, and beyond it.** Every request to write or edit a game carries the engine's `llms.txt`, shipped with the engine Wing serves, as the authority for every engine call. Wing's own contract only adds what the guide does not cover, such as the parts of a 3D `game.look`. An agent in the studio also reads the documents of `play` and `play3d` in full, the guide's cards and example games (`server/engine-knowledge.mjs`). Every game reads `ui-views.md`, screens as data with `game.show`. A 3D game also reads `world3d.md`, what its world can hold beyond `play3d` (particles, animation clips, physics, paths, water, terrain, the renderer's effects), and the documents of phones, saves and drawing, as `play3d` takes what `play` takes; the workspace's README says how a `play3d` game reaches them (`game.scene`, `game.app.renderer`, `findGridPath3D`). The engine Wing serves is the whole engine a browser game may import: each of its two files, `egret2d` and `egret3d`, holds every entry beyond `play` (UI controls and screens, input, gamepads, hover, bitmap fonts, text input, paragraphs, video, resources, sequences, layout, the 2D camera, tile maps, particles and 2D physics), packed with `node tools/pack-single-file.mjs --with studio`. A game imports them from `'@egret/2d'` or `'@egret/3d'`, or as the engine's documents name them (`@egret/engine/ui`, `@egret/engine/web/gamepad`, …): on the stage every such name is the file of the game's mode, in an export each imported name is bound once from the global `Egret`, and the project's `tsconfig.json` types `@egret/engine` and its entries from the same declarations, so a game holds one engine whatever names its modules use (`server/ts-modular.mjs`). The engine check reads where an expected type was declared, so a wrong option to any entry, such as a layout's `axis: 'diagonal'`, is refused even when TypeScript's message names only the values. The workspace holds the documents of the entries, `entry-points.md` first, and a program of each with its README; the workspace's README says that `game.engine`, `game.scope` and `game.canvas` stand for what an example makes for itself, and that a camera takes an empty `game.sprite()` of its own as its world, because `play` places `game.world` from `game.view` every frame. Earlier a game reached only the kits of `play` and four 2D entries, while the originals of the game library import the engine's entries. Nothing in the studio caps a game's size either: a plan may hold hundreds of milestones, systems and tables, and the roadmap grows with it. A model writing a new game in one message gets the recipe card of the game's kind and the cards that recipe says to read first.
2. **A check against the engine's declarations.** `server/engine-check.mjs` checks what the AI wrote with TypeScript 7 against the declarations in `types/egret/` and `types/egret7-wing.d.ts`. It keeps the problems that concern the engine or Wing: a method the engine does not have, an option it does not read, a call with the wrong arguments, and values the types cannot refuse, such as a `fog` above 1. Problems in a game's own data are left to the game, and an edit answers only for the problems it adds.
3. **Repair by the same writer.** The problems go back to the AI that wrote the code, with the code and the guide, and its patches are applied and checked again, for up to two rounds. The progress shows each check and each repair. What remains is named in the project's or the edit's `notice`.
4. **The runtime.** A 3D `game.look` passes the engine only the parts it reads and leaves out any `fog` outside 0 to 1; the stage reports what it left out. A draft card is shown by `title`, `name` or `label`, and `desc`, `description` or `detail`.

Without TypeScript, as in an installation without its runtime dependencies, Wing skips the check and the repair.

### Guided creation

After the description, the new-game window asks how the game is made. **One-click** writes it at once, as above. **Step by step** settles it first, one step at a time, each answered by the creator's AI in the order above:

| Step | What the AI offers | What the creator does |
| --- | --- | --- |
| Design document | A Markdown document: selling point, world, core loop, controls, progression, characters, pacing, art and sound. It names the main character and up to three other main characters. | Edits the title and text, or asks for a rewrite. |
| Art style | Five styles, each with a palette and a sample picture of a moment of the game. | Picks one, or their own picture. |
| Main character | Three versions in the chosen style. In a 2D game, each is drawn on a transparent background. | Picks one, or their own picture. |
| Other characters | Three versions of the other main characters together, at the main character's scale. Skipped when the document names none. | Picks one, or their own picture. |
| Core play | Three to five ways to play; the first is the document's own. | Picks one. |
| Music | Three directions for the theme, each to be heard. | Picks one. |

At every step the creator may write what they want changed and add pictures, and have the step offered again. Each request carries what was settled before it, and the chosen pictures go with it: Codex receives them with `--image`, Claude Code is told where they are and may read their folder, and a model receives them as attachments. Picking differently sends back the steps that depend on the pick: a new style sends back the characters and the music, a new main character the other characters, a new core play the music, and an edited document everything after it.

- **Pictures.** Codex draws them with its image generation tool, and Wing takes each from where Codex says it kept it or, failing that, from the session's folder under `CODEX_HOME/generated_images`. Another writer is asked for SVG, which Wing keeps without scripts, event handlers or outside links. A configured picture model draws from each option's prompt instead. Pictures are served with a sandboxing Content-Security-Policy.
- **Music.** Each direction comes with a short score, which `server/score-synth.mjs` plays as a looping WAV: lead, pluck, bell, pad, strings, bass and three drums, at most 40 seconds. With a MiniMax key, MiniMax composes from the direction's prompt instead.
- **The game.** The writer is given the document, every pick and the chosen pictures, and the game takes the document's title. A main character drawn on a transparent background becomes a 2D game's first picture slot, unless frames or a skeleton are to be made for it. The music becomes the `theme-bgm` slot. The document and the chosen files are kept in the game's `design` folder, and the document becomes its living bible.

A guided creation is kept under `guided/` in Wing's home, until its game is written or the creator abandons it. It needs an AI: with none, it is refused with `AI_UNAVAILABLE`.

### The studio

An AI that answers with a whole game in one message writes blind: it cannot split the game into modules, draw its art, run it or see it. Its games came out as one long line of code with every figure made of plain shapes. So Codex and Claude Code write a new game in a folder of their own, as a developer would (`server/game-studio.mjs`):

1. **The folder.** It holds the task as `AGENTS.md`, and as `CLAUDE.md` for Claude Code. The task carries the description, the creator's picks, a guided creation's settled design, Wing's memory of the creator's taste, and what done means. Under `.wing/studio/` lie the engine's `llms.txt`, its documents, the guide's cards and example games (`engine/`), Wing's gameplay genes (`genes.md`) and the creator's reference pictures. The engine's type declarations and the skeleton of the game's kind complete it (see [Skeletons](#skeletons)).
2. **The agent plans, then writes.** Codex runs as `codex exec --skip-git-repo-check --sandbox workspace-write --json --output-last-message <file> -` in the folder; Claude Code as `claude -p … --permission-mode acceptEdits --allowedTools Read Write Edit MultiEdit Glob Grep LS`. Neither runs commands outside its tools. Each turn works with the model and the effort of its phase (`server/agent-models.mjs`): `plan` for a new game's first turn, which reads the engine and writes the plan, `build` for a milestone or an edit, `fix` for what Wing found. Codex is passed `-c model="…"` and `-c model_reasoning_effort="…"`, Claude Code `--model` and `--effort`. Unless AI Center's settings choose otherwise (`studioAgents`), planning works at `xhigh`, building at `high` and fixing at `medium`, and Codex plans and builds with the model its own list (`models_cache.json` in its home) calls the most capable; a fix, and Claude Code, keep the agent's own model. A deeper effort has 60 minutes for a turn rather than 30. Wing had passed neither, and Codex worked with its own settings: every game of the benchmarks of December 2026 was written by a model its list calls the previous generation, at `low`. What each turn worked with is read back (from the `turn_context` of the Codex session's log, from the model Claude Code names as it starts) and the reply says it, phase by phase, as `模型与思考强度`.
   - **The design.** Its first turn writes `design.md` and `plan.json` and nothing else. `design.md` is the game's design document in Chinese, under six headings Wing reads (`server/game-design.mjs`): 玩法 (the core loop and every rule with its numbers), 内容 (each kind of content and the table holding it), 画面 (every screen and the way between them), 美术 (the style, then every picture or model as `- <slot id>：<what it shows>`), 声音 (the music and every sound) and 验收 (how each system of the plan is known to work). Wing reads it against the plan once and asks for what is missing: a section left out or thin, fewer than four pictures or three sounds, a system with no 验收, a table the plan counts that 内容 does not describe. Every milestone is asked to build to it and to change it where the game takes another way, and the reply says what it holds. The games of the library were made from such documents; a plan of milestones alone left an agent to decide the screens, the content and the art one milestone at a time.
   - **The plan.** `plan.json` is the design as Wing runs it: the kind of game, its scale (`{ text, counts }`: a sentence, and how many rows each table of `tables.json` holds when the game is done; a sentence alone is still read), its systems (each with where it `connects` to the rest of the game), and as many milestones as the scale needs, each leaving a game that starts and runs. Nothing caps a plan below a guard against a broken file (500 milestones, systems and tables): it had been held to eight milestones, twenty-four systems and twelve tables, which a commercial game outgrows. One turn could not hold a game the size of a strategy game, and an agent that thought itself done after one scene stopped there. A system's `check` names a value of the game's own state that only it moves: a plan whose check watches a count of feedback or of the self-play's steps (`audioCues`, `sceneTransitions`, `autoplayDecisions`), or one two systems expect to move the same way, or that one only expects to change while another moves it, is sent back once. The key is read word by word: `ticketsSold` and `scenesUnlocked` are the game's own, `sceneChanges` is not. A quarter of the checks in twelve games a survey read watched such counts, which rise whether or not the system works.
   - **The scale.** The scale is the description's and, when it names a kind of game or a game, that of games of the kind: a grand strategy game has a map of many places and many people, each with a portrait. The first milestone may hold a part of the world, and the later ones fill it. The task once asked for a small game and gave a scale of six cities as its example: four requests for a game in the manner of a classic grand strategy game came back with six cities each. The task now gives no numbers, every milestone is reminded of the plan's scale, and the skeleton's numbers are named as stand-ins. Once every milestone is built and none has failed, `scaleProblems` compares `counts` with the rows of `tables.json` (a table's `rows`, or its rows alone), and a game short of them is asked once to fill them, its tables read back afterwards: six strategy games had all planned the six regions of the strategy skeleton. Rows the code holds only as the defaults of `wing.table` count as missing, as the creator could not change them. An edit is held to it only when it builds the last milestone, so that a later change is not asked to refill a game the creator made smaller. Amounts the description names, such as 十二波, 十九个兵种 or 三张原创地图 (`briefNumbers`: a number and a measure word, two or more), are listed in the task, and `counts` holds at least as many of each.
   - **Built to grow.** The game grows from its core. The first milestone is the heart of the game, playable on its own from start to a result: in a strategy game, one whole battle. It is built on the skeleton of the whole game: the flow of its screens with stand-ins for the later milestones, one module holding the game's state, content in tables and rules apart from the view. A later milestone reads and changes that state and fills its stand-in, instead of rewriting the game.
   - **The core first.** By default (搭建：先做核心玩法 in the new-game window, `choices.build` `'core'`), Wing builds the first milestone now and leaves the rest for the creator to ask for. With 一次做完整个游戏 (`'whole'`), it builds every milestone, one turn each. Between two milestones, Wing checks the code (one repair round) and plays the game once, and the next milestone carries what it saw, with the pictures for Codex. A milestone whose turn fails ends the building, and the game is taken as far as it got. The final playtest of a game built only in part judges it as the milestones built so far. From the second milestone on, its progress line says how long the rest may take at the pace of those built so far (`remainingTime`): a whole game took an hour or more, with nothing saying how much was left.
   - **The files.** The agent writes the game as modules under `src/`, draws its pictures into `assets/` and describes the game in `wing.game.json`: its title, words, kind of game, the genes that fit it and its slots. `plan.json` stays with the game. The project keeps the plan as `plan` (each milestone with what it builds, its systems and whether it is built) and the choice as `build`. The reply and the living bible list the scale, the systems, the milestones built (✅) and to come (⏭), each by its circled number up to ⑩, and the next one. The reply says how many pictures the agent drew into `assets/`, or that the code draws every picture; a game drawn in code had been told its art was in `assets/`. For a 3D game it says how many model slots have no model yet, and that the cloud 3D service makes up to eight of them next or that AI Center is where to pick Tripo or Meshy.
   - **Without a plan.** An agent that writes the game in its first turn instead is taken as it is.
3. **The art.** Each picture is a slot (`{ id, label, kind, file, cutout? }`), drawn in code with `game.image(wing.asset(id), …)` as often as needed. Codex draws with its image tool. A picture it drew and did not save in the folder takes the next slot whose file is missing, in the order drawn. A slot marked `cutout` loses its flat magenta background. Claude Code writes SVG, which keeps its shapes only.
   - **One style.** Before any other picture, the agent draws `assets/style.png`, one picture of the game's world, its main character and its palette (`assets/style.svg`, swatches and a figure, without an image tool), and every later picture follows it. Codex is given the style picture with every request once it exists. It is a sheet to draw from, and no screen shows it: a caravan game of the demo library had shown it as the backdrop of its menus, swatches and all, and code that shows the `style` slot or `assets/style.*` is now named to the agent among the art problems (`slotProblems`).
   - **A picture the code loads itself.** `game.image('assets/…')` with a relative path loads from the game's folder. A picture that cannot be loaded is drawn as a grey stand-in and reported as an error of the page, which the playtest shows the agent; the game does not stop. A slot reached through a helper of the game's own keeps its place when the code names its id near `.asset(`.
   - **A 3D game.** Its world is models: each kind of character, creature and building has a `model3d` slot with a full prompt and a stand-in the agent builds from the engine's shapes. Its interface is pictures: a portrait for each person the player chooses, reads about or talks to, icons, the painted map of a strategy game and the backdrop of menus, as `sprite2d` slots drawn with `game.image`. Wing once told the agent that a 3D game has no picture slots, and a 3D strategy game came back with no portraits and no map, its interface all text.
   - **Things of a kind.** Things that look alike share the slot of their kind: each city is `wing.slot3d('city-' + city.id, …)`, and every `city-…` shows the model of the slot `city` until its own slot holds one; a city that looks its own is declared as `city-capital`, with a prompt of its own (see [Asset slots](#7-asset-slots)). A name written out in quotes is a slot of its own, which the agent declares. One name may place many things, every soldier of a kind as `soldier`. The agent writes the slot's name in the call; a name held in a variable cannot be read from the code.
4. **Checks.** Wing checks the code against the engine's declarations and continues the agent's session with what it found, as in [Keeping to Egret Engine 7](#keeping-to-egret-engine-7). Before that, once the game is written, Wing compares its art slots with its code and asks the agent once to fix what does not match: a slot call given its name in a variable, or joining a thing's name to its kind's with nothing between, a slot the code shows that `wing.game.json` does not declare (a name in quotes needs its own slot, even beside a slot whose name begins it), and a model slot whose prompt is empty or only its id or label. An edit is asked only about the problems it brought: a game the creator keeps may have slots Wing cannot read, and asking again at every edit would cost a turn each time.
   - **Rule tests.** The agent writes `tests/<system>.test.ts` with Node's test runner for the rules of each milestone, against the pure rules and state of `src/`, each test one rule of the design with its numbers (`server/game-tests.mjs`). After each milestone and before the final playtests, Wing runs them and sends back the failures, each with its message, the values and its line in the game's own file, for a round between milestones and two at the end; a game with none is asked once to write them. They run on a JavaScript copy of the game made by sucrase, as Node takes only the types off TypeScript and refuses its enums, with `node --permission --allow-fs-read=<copy>`: the tests read the copy and nothing else, write nothing and start no process. A self-play that moves a value had passed systems that scored, priced or ended wrongly; the library's games carry tests of their rules. An edit keeps the tests there are passing and writes them only when it builds a milestone, and the reply says how many passed.
   - **The design's pictures.** Once every milestone is built, a game is asked once for each picture its design's 美术 lists that it declares no slot for, its own or its kind's (`undrawnArt`).
5. **Playtests.** Wing plays the game in a headless Edge or Chrome (`server/playtest.mjs`, driven by `playwright-core`) at its stage size. It keeps a picture before any input, one while arrow keys, WASD and space are held and the stage is tapped and dragged, and one a few seconds later, after it has pressed Enter and up to four of the game's buttons (`game.button`) one by one, each on the screen the one before led to. A game played through menus barely changed under arrows and a tap in the middle, and its agent was told the player might not see anything answer; it now hears which buttons it pressed and after which nothing it could see changed. Buttons that change a setting or leave the game (its settings, language, sound, saves, quitting, resetting, the full screen, in Simplified or Traditional Chinese or in English; `settingButton`) are passed over: a playtest pressed a game's language button, and its agent saw its Chinese game in English from then on, and another pressed a Traditional-Chinese mahjong game's 聲音, 儲存 and 設定 rather than play it. It continues the agent's session with the pictures (Codex receives them with `--image`; Claude Code reads them from the folder), the page's errors, the frame rate, what the game reported through `wing.state`, its events and how much the picture changed. On each picture, and on each screen the self-play shows, it also reads which texts (`game.text`) the game draws over other texts, by their boxes on the stage, and names each pair with its picture: a mahjong game had drawn a player's nameplate over its title. The same words twice, as a shadow is drawn, are no pair, nor is a text that is hidden or off the stage. Once every milestone is built, it also names the words on the screen, texts and buttons, that still tell the player of work to come, such as 将在后续开放 or "coming soon": the stand-ins of later milestones say what will come there, and all three games of a benchmark showed such words while they were built. The last milestone is asked to fill every stand-in and take such words out. After the pictures, the game plays itself and Wing reads whether its systems move (see [The game plays itself](#the-game-plays-itself)). The agent fixes what it saw, or answers DONE. The game is played again after each change, for 2 rounds unless AI Center's settings give `studioReviewRounds` (0 to 4); at 0, the looks between milestones are skipped too. When the agent changed the game after the last playtest it was shown, Wing plays it once more and asks the agent nothing of it (`checkOnly`, not counted in `rounds`), and the reply tells of that play: the replies of three games had said their self-play never reached an end, of the version before the agent's last fix. Without a browser, the playtests are skipped and the game shows as written.
   - **Stand-ins.** Each picture the playtest takes, it asks the stage which slots it shows and which of them still show their stand-in, with no picture, sheet, rig or model of their own or of their kind (`getSlotArt` of the runtime; a hidden one is not counted). The agent is told of those it saw only as stand-ins, and the reply says how many of the slots shown were drawn: a romance game of 251 slots with 92 drawn had passed every check, the rest plain boxes.
6. **The game.** The folder becomes the project, without the task files and `.wing/studio/`. An agent that leaves the game unwritten is asked once more in the same session; if it still has not written it, no game is made and its folder is removed.

While the agent writes, the stage plays the folder under a working name, `studio-<id>`, which the playtests open. `"studio": false` in AI Center's settings has every agent answer in one message instead.

- **Text as Wing reads it.** PowerShell on Windows writes a byte order mark, and `JSON.parse` refuses one: a first Codex run wrote `plan.json` so, and Wing built the game without its plan. Wing takes the mark off every text file the agent may write after each turn.
- **What the creator sees.** Each playtest's progress report carries small pictures of what it saw (`shots`) and the line of system checks, and the progress view shows them under the agent's steps.
- **Settings.** AI Center's local-agent panel sets whether the studio is on (`studio`), the playtest rounds (`studioReviewRounds`) and the seconds a game plays itself (`studioAutoplaySeconds`).
- **Left folders.** A studio folder left by a Wing that stopped while an agent worked is removed when Wing next starts, once it is six hours old, holds no project and no running studio uses it.

### Skeletons

A game that grows step by step needs a structure that holds the whole game from the first milestone; a first scene written on its own was rewritten by the milestones after it. A new game in the studio therefore starts from the skeleton of its kind (`server/skeletons/`), sized to its stage:

| Skeleton | Kinds of game | What it holds |
| --- | --- | --- |
| `strategy` | strategy | Factions, regions and leaders in tables; a map played in turns, a battle and an end; a side that plays by the player's rules (`ai.ts`). |
| `management` | management, idle | Days, money, stock and upgrades; preparing, the shop with its customers, the day's summary and an end. |
| `adventure` | RPG, story, exploration | A hero, places, foes and quests; a world to walk, battles and an end. |
| `tabletop` | tabletop | Four seats at a table in tables of seats and suits; the player's hand to tap, a pile and a deck, three computer players each with a style (careful, eager, a collector), hands scored into a game, standings and a record. Its stand-in game is matching a colour or a number; a mahjong or a poker game puts its own rules in `rules.ts`. |
| `deduction` | detective, deduction | Cases in a table, each with clues placed in a scene and blanks; examining a clue puts its word in the pouch, a blank takes a word of its colour, a full page is checked without saying which blank is wrong, three levels of hint never give the answer, and a sealed case opens the next. |
| `cardbattle` | cards (card battler, deckbuilder) | Cards, foes and the starting deck in tables; each turn a hand drawn from the deck and energy to spend on its cards (attacks, blocks, draws), the foe's next move shown and made when the turn ends, one of three cards for the deck after a won battle, and a run that ends when every battle is won or the player's health is gone. A card battler over a match-three board had started from the table of `tabletop` and torn it out. |
| `romance` | romance (dating sim, otome, galgame) | People, their chapters, activities and gifts in tables; days of four parts, each spent on an activity that raises a stat or earns money, or on a talk with a person found where she is; a talk shows her next chapter once her affection reaches it and ends on a choice of how near to stand, which she takes well or not, and a gift; at the festival after the last day the player confesses to the person they know best. Its self-play learns which tone pleases her. A campus romance had been read as a story and an RPG and started from a world map with battles. |
| `survivors` | survivors-like, roguelite horde | Weapons and waves in tables; a hero in a picture slot, moved by keys, a finger or the mouse, who survives each wave's time while its foes come in from beyond the edges and close in; weapons that fire by themselves (a bolt at the nearest foe, an orbit round the hero, a nova at every foe near); pearls that defeated foes drop, drawn in as the hero comes near; and a market between waves where a carried weapon bought again rises a level and the offers can be changed for a price. Foes on the field at once are capped by `maxFoes`. Its self-play keeps away from the foes and takes pearls when none is near. A survivors-like of the demo library had started from the turn-based map of `strategy`. |
| `levels` | every other 2D game | Levels drawn as tile maps, with walls, the player, pickups, hazards, foes and a goal. |
| `strategy3d` | 3D strategy | The state, tables, rules and AI of `strategy` on a 3D land: each region a city of the kind `city` (`'city-' + id`) built from the engine's shapes, with a banner in its owner's colour, roads and the camera over the land; the picked city in a panel with its leader's portrait when one is drawn; a battle of two armies of `soldier` stand-ins, a fallen soldier removed. |
| `action3d` | every other 3D game | An arena in waves, a hero in a model slot, foes and an end. |
| `driving3d` | 3D driving, racing | The gates of a course and its hazards in tables, drawn as a road; the car in a model slot, with throttle, brake and steering, held to a third of its speed off the road and slowed by a hazard; the gates driven through in order, lap after lap, against a time limit, with the best time kept; a chase camera that turns with the car (`follow` with `turn`). Its self-play steers for the next gate, round a hazard ahead, and brakes into a sharp turn. A 3D caravan drive of the demo library had started from the arena of `action3d`. |
| `shooter3d` | 3D shooter, first person | Objectives, cover, kinds of foe and waves in tables; the camera as the player's eyes (`game.follow()` with nothing, then `game.camera` placed and turned with `lookAt` each frame), mouse look with pointer lock or a drag, movement round the crates, a clip and reloading, rounds that strike the nearest foe on the line of sight, foes in the slot `foe` that come in waves near the objective ahead and fire back, objectives held until they are done, and the exit. Its self-play turns to a foe at a player's speed of turning and fires once on target. A first-person shooter of the demo library had been given the hex map of `strategy3d`, and would otherwise have started from the third-person arena of `action3d`. |

Each runs as it is. `src/main.ts` loads the tables once, registers the scenes and starts the title; the state lives in `state.ts` with its `report()`, the default tables in `data.ts`, the rules apart from the view in `rules.ts`, and `autoplay.ts` plays the game. The kind is the description's leading genre (`skeletonFor`), and the project records it as `skeleton`; a genre further down, read from a passing word, does not choose it. A survivors-like whose foes were 虾兵蟹将 and a first-person shooter of 步枪兵 had been given the turn-based map of `strategy` and the hex map of `strategy3d`, by their 兵, as the first of their genres with a skeleton. The task's section *The skeleton* says what each file is for and asks the agent to grow the game on it: the first milestone fills the core and leaves the stand-ins of later milestones where they are. A game made without a skeleton starts from a single `src/main.ts`. Every 3D strategy game made before `strategy3d` started from the arena of `action3d` and rebuilt its map, turns and AI from nothing. A test checks every skeleton against the engine's declarations, and plays each. A scene is updated only once its setup has run: `wing.scenes.goto` restarts the game for the new scene, and a second change in the frame of the first joined that restart, which set up only the first. The tabletop skeleton's table went to its result while its self-play went on to the next hand, and on the slower Ubuntu runner the table was updated before it had made its texts. Such a scene is now set up by a restart of its own; a game that never calls `wing.scenes.start` is updated as before. A change of screen also forgets the entities and picture slots (`wing.slot2d`) whose objects it ended, and the frame no longer moves an ended picture slot: the runtime had gone on turning the hero of a survivors-like on its market screen, after the change of screen ended its sprite, and the game stopped with `OBJECT_DISPOSED`, as a mahjong game with portraits had.

### The game plays itself

A picture shows that a game draws, not that its systems work. After its pictures, a playtest opens the game again with `?autoplay=1`. `wing.autoplay` is then true, and the game's `src/autoplay.ts` plays it at three times its speed: it moves, takes, fights and ends turns as a player would. For up to 20 seconds (`studioAutoplaySeconds`, 0 to 60; 0 skips it), Wing reads what the game reports through `wing.state` every half second, until the report says the game has ended (`outcome` `won` or `lost`, a `winner`, or the `end` scene) or the time is up, and keeps a fourth picture. When the game ended, that picture waits, for up to a second and a half, until two pictures a fifth of a second apart are the same: a mahjong game's end screen flashed as it opened, and its last picture had been taken under the flash, dim all over. The strategy skeletons' self-play attacks once a turn and fights that battle on the battle screen, which it had never shown. It also keeps a picture of each of the first three screens the game shows the first time it shows it (by the `scene` it reports, or `wing.scenes.current`), names the screens registered with `wing.scenes` that it never showed, and says so when the frame rate fell below 30. The rate is the page's own frames counted against the clock, as the game's own runs on its sped-up time, and it is read only a second after a picture, or once after the self-play when it ended before such a reading. The self-play once showed only the end screen, and most screens of a strategy game were never seen. A long game is sped up rather than made shorter to end within the time: an agent had cut a restaurant game to three days so that its self-play could finish. The self-play plays as a fair player would, by the player's rules and limits and with a player's mistakes, so that what the game asks of a player shows. One that wins while the values its checks expect to fall never fell is told it may play better than a player can, or that the game asks too little: a tower defence's self-play had won twelve waves without losing a life.

A system of `plan.json` may name a `check`: a value the game reports and what it should do while the game plays, `increases`, `decreases` or `changes`. `checkSystems` holds the values seen against it. The agent receives how each value moved, whether the game ended and each check with ✅ or ❌, and fixes what did not move; the reply to the creator says the same in a line. Until every milestone is built, a system that no built milestone names is not judged (`laterSystems`); a step the creator skips from the roadmap takes the systems only it named out of the plan: it shows as ⏳ and the agent hears it comes later, as a game of its core alone was told every later system had failed. The milestones built are those of the run, or for an edit those the project marks built and the one the edit builds.

### A model in the studio

A model reached by its API cannot open files or run tools, so it answered with the whole game in one message. While the studio is on, a model with a key in AI Center works in a folder of its own after Codex and Claude Code, unless AI Center asks for local agents only (`server/model-studio.mjs`). Each of its answers holds a `json` block of actions, which Wing does in the folder before answering with what came of them:

- **Actions.** `list` a folder, `read` a file (its first 60,000 characters), `search` for a text, `write` a whole file, and `done` with a line in Chinese.
- **Bounds.** Every path stays inside the folder. It may write TypeScript modules under `src/`, rule tests under `tests/`, SVG pictures and JSON in `assets/`, `tuning.json`, `tables.json`, `wing.game.json`, `plan.json` and `design.md`; Wing refuses anything else and says so.
- **Rounds.** One request may take 40 rounds. Each round sends the request whole and the latest six entries in full; earlier ones are shortened, with a file the model wrote named by its path and length, to be read again. Three answers in a row without actions end the request.
- **Pictures.** It is shown the creator's references, the style picture and the playtests' pictures as Codex is, when its provider reads pictures.

It goes through the same plan, milestones, checks and playtests as a local agent, for a new game, an edit and a game made anew, and the creator sees it named as 主模型 (provider).

### Measuring and replaying the studio

`scripts/studio-benchmark.mjs` makes games from a list of descriptions with a real agent, through the workbench's own route. It times each, keeps Wing's progress, the playtests' pictures, the buttons they pressed, the words they found over other words and those that promise work to come, the self-play (with the screens it showed and missed and its lowest frame rate) and the system checks, and builds further milestones with `--grow`. It counts a game's modules in bytes as well as lines, as agents write long lines: a game of 63 KB had counted 366 lines. It spends the agent's quota and is not a test; its results name no path outside its output folder. Its first run with Codex found three faults the tests' stand-in agents had not shown: the byte order mark on `plan.json`, pictures loaded by a relative path, which the stage did not serve and which stopped the game, and picture slots reached through a helper, which Wing dropped. A brief may give its original's size (`original`: bytes, modules, tests, assets, engine entries): each result then holds its gap to it, beside the game's rule tests as Wing ran them, its design's art list, the engine entries it imports and the models its agent worked with, and `report.md` sets them out as a table.

With `WING_STUDIO_RECORD` set (`--record` in the benchmark), Wing records each turn of an agent in a folder per studio run. The text files it wrote are kept as the repository keeps text, and `turn-<n>.json` holds what it was asked, its answer, the files it removed, those written with a byte order mark or CRLF line ends, and the pictures it drew, by name and size. The tests' stand-in agent replays such a recording (`FAKE_AGENT_REPLAY`), so a game a real agent wrote runs through the studio in the test suite without the agent.

`scripts/studio-replay-fixture.mjs` folds a recording into a replay: a new game as two turns, its plan and the game as the agent left it after its checks and playtests, and a step built later as one. A test plays every replay under `tests/fixtures/replays/`.
- **The fixture.** `autumn-fox` is the platformer Codex wrote and grew in the run measured after the skeleton and self-play change. Its growth step holds a module written with a byte order mark and CRLF line ends.
- **The record.** That run and the one before the change are recorded in [`verification/wing-studio-benchmark-20261205.json`](../../verification/wing-studio-benchmark-20261205.json).
  - Before the change, three of four games stopped at boot, and the strategy game was built without its plan.
  - After it, all four started; their plans named a check for every system, and three of the four played themselves to an end.
  - The management game did not reach the end of a day in 20 seconds.

### Edits in the studio

An edit answered in one message is a set of search-and-replace patches to the few modules Wing picked for it. The writer never sees the patches applied or the game played, and one wrote in its summary that its patch was "not yet applied or tested" after Wing had applied it. So Codex and Claude Code change a game written in modules the way they write a new one, on a copy of it:

1. **The copy.** Wing copies the game into a folder of its own, without Wing's records (`.wing/`), the `design` folder and `wing.project.json`. It adds the task, the engine's knowledge, the genes, the marked frame and attached pictures, and `wing.game.json` with the game's slots, each picture in the folder named by its file. The task carries the creator's request, the object picked on the stage, the game's first description, Wing's memory of the game and the creator, and the tuning keys the creator pinned. It asks for the whole change, kept to what was asked, with the rest of the game as it plays now.
2. **The agent changes it**, with the same tools as for a new game, and answers in one Chinese line what changed for the player.
3. **Checks and a playtest.** Wing checks the code against the engine's declarations (the problems the game had before are not the edit's), plays the copy once and continues the agent's session with the pictures, asked whether the change shows and works and whether anything that worked is now broken. `studioReviewRounds` 0 in AI Center's settings skips the playtest.
4. **Back to the game.** The changed and new modules and rule tests, removed modules and tests, new and changed files of `assets/`, `tuning.json`, `tables.json`, `plan.json` and `design.md` are brought back, and the slots the agent added join the game's. Pinned tuning keys keep their values. The copy is removed. An agent that changed no file makes no new revision.

The reply is the agent's line, then what Wing did: how many files came back (listed below the reply), whether the engine check passed and what the last playtest saw, including whether the agent changed the game again after it and, if so, what Wing saw when it played the changed game. An edit answered with patches adds which modules Wing patched and that it was not played. If both agents fail, the other agents and the models answer with patches as before.

### Growing a game step by step

A game whose plan has milestones still to build grows by edits, one milestone at a time:

- **The roadmap card.** The co-director's desk shows the next milestone first, whatever its mode, as 🧱 下一步 · 第 k/n 步 with what it builds and its systems. Its button 🧱 搭建这一步 sends the edit with `milestone`, the milestone's index; the card cannot be dismissed as a taste. The fixed buttons the director's desk offered every game are gone.
- **In words.** 「继续搭建」, 「做下一步」, 「下一步」 or a bare 「继续做」 ask for the next milestone too (`nextStepRequest`); 「继续做战斗的特效」 stays an edit.
- **The roadmap.** Under the card, 📋 路线图 lists the steps. A step not yet built moves past a neighbour not yet built (↑ ↓) or is skipped (✕), and a step can be added at the end with its title, up to eight steps (`POST /api/projects/:id/roadmap` with `action` `up`, `down`, `skip` or `add`). The project's `plan` and the game's `plan.json` change together, keeping what else the agent wrote in the plan; a change that cannot be made is refused with `ROADMAP_INVALID`.
- **The request.** The agent is asked for the milestone as `plan.json` describes it, with its systems and where they connect, to plug it into the game as built: read and change the game state, fill its stand-in screen, keep what earlier milestones built. The last milestone also finishes the art, the sound, the first screen and the end. The creator's own words follow. The edit runs as any other, on a copy, checked and played.
- **The plan.** Once an AI has written the edit, the milestone is built. The project's `plan` follows `plan.json` as the edit left it, so an edit that adds a system adds it to the plan, and keeps the milestones built before. The reply says which step was built, lists the steps, and names the next. Each step is a revision, so one the creator does not like can be rolled back.

### Making a game anew

「重新生成这个游戏」, 「重做一遍」, "regenerate" and the like, with nothing marked, picked or attached, ask for the game anew rather than an edit (`regenerateRequest`). What follows the request, as in 「重新生成这个游戏，节奏快一点」, is added to it; a request to redo a part, as in 「重新生成主角的图片」, stays an edit.

- **Before.** The workbench saves a snapshot of the whole project, labelled 重新生成前.
- **The writer** writes it as it writes a new game, studio first, from the game's first description, the creator's requests since (the last 12, without requests for the next step) and what they add now. The game keeps its dimension, its orientation and its `build` choice: a game built core first is made anew core first.
- **The game** keeps its id, its name, its pictures in `assets/`, its pins and Wing's memory of it. The new modules, tuning, tables and slots replace the old; the layout starts empty. The new version is the next revision, and the old one stays in the revisions.

Without an AI, it is refused with `AI_UNAVAILABLE`: no offline genre takes the game's place.

### Gameplay genes

Wing's gameplay genes (`server/gameplay-genes.mjs`) are mechanics that deepen a game. Each is tied to the kinds of game it suits: perfect parry, graze, ricochet chains, combo fever, a vision-cone lure and orbiting weapons come from Wing's offline genres; three acts, a boss, a pick of three, a collection book, rarity tiers, an upgrade shop, quests, branching choices and more are common to games of their kinds.

- No gene is built into a game unasked. The AI that writes a game picks two to four that fit it, each with a reason, and the project keeps them as `genes` with its kind of game as `gameGenre`.
- The co-director's desk offers two at a time. The writer's picks come first, then the genes of the game's kinds as its description names them.
- A game's kinds are read from its description (`classifyGenres`), and they pick its skeleton, its `gameGenre` and these genes. Each word of a kind counts as often as the description says it, a single character such as 牌 or 兵 once, and a word that names the kind outright (麻将, 塔防, 推理, 赛车) as ten. Tabletop games (`tabletop`) and detective games (`deduction`) are kinds of their own, as the guide has recipes for them. So are romances (`romance`), named by 恋爱, 乙女, galgame or dating sim and worded with 好感, 告白 or 约会: a campus romance of the demo library had been read as a story and an RPG. A mahjong game whose players 重防守 and 看准时机 had been read as a timing game and a tower defence, each word counting once, and a Song-dynasty detective game as no kind at all.
- Trying one sends its change as an edit. The game is not offered it again, and the gene gains a vote in the creator's taste.
- Dismissing one removes it from this game's suggestions and costs it a vote. A gene at two votes against is offered in no game.

The votes are `geneVotes` in the taste profile; a project's adopted and dismissed genes are kept in its `.wing/genes.json`.

### Marks on the paused stage

While the game is paused, the creator can circle or point at things with the pen, and put numbered pins with the pin tool, up to 12. The director's desk lists each pin with the object it stands on and a field for what should change there; marks can be undone one at a time or cleared. Escape leaves either tool. Marks belong to the paused frame: they are cleared when the game runs on, restarts or reloads.

An edit sent from the director's desk with marks carries `marks`: the frame with the marks drawn into it as a JPEG data URL, its size and time, the number of strokes, and for each pin its stage coordinates, the object under it and its note.

- **The frame.** The engine does not keep its drawing buffer, so a canvas read between frames is blank. The stage draws the frame in an animation frame callback, after the engine has drawn, from every canvas of the page; a 3D game draws its world on a canvas of its own. The timeline's pictures and the moment captured with Alt+Space are drawn the same way.
- **The request.** `server/canvas-marks.mjs` checks the marks and tells the AI when the frame was marked and, pin by pin, where the pin stands, what it stands on and what its note says. It also says that the lines and pins are the creator's marks, not part of the game.
- **The pictures.** The marked frame and each picture attached to the edit are written to a temporary folder for the edit. Codex receives them with `--image`, Claude Code is told where they are and may read their folder, and a model receives them as attachments. The folder is removed once the edit is written.

An edit needs a sentence or a note on at least one pin, and marks that cannot be used are refused with `MARKS_INVALID`. Both are checked before a template is copied to be changed.

## 7. Asset slots

A project's `slots.json` lists the art and sound a creator can replace from the "🎨 换美术音效" panel. Every slot is used by the game under the same id:

| Kind | Used by the game as | What replacing it changes |
| --- | --- | --- |
| `sprite2d`, `spine2d` | `wing.slot2d(id, …)`, or `game.image(wing.asset(id), …)` for a picture drawn as often as needed | The picture, frame sheet or Spine rig drawn in the slot's place. For a picture drawn through `wing.asset`, the stage loads again to show it. |
| `model3d` | `wing.slot3d(id, { fallback, … })`, one call for each thing | A `.glb` or `.gltf` model, fitted into each stand-in's box and following its place, its turn about all three axes, its size along each and its `visible`. The game keeps moving and testing the stand-ins: of a stand-in that is a thing of the engine Wing hides only the drawing, so `game.near`, `overlaps`, `hits` and `pushOut`, which pass over a hidden thing, still meet it, and its `visible` stays the game's, showing or hiding the model. What the game asked of a stand-in's taps (`game.onTap`) passes to its model: a 3D strategy map's cities could no longer be picked once their model was made. A model that carries clips plays them on each copy, whose skinned meshes are bound again to the copy's own bones: its idle while the stand-in stands, its walk while it goes, and the move `wing.act(thing, 'attack' | 'hit' | 'die' | 'jump' | 'cheer')` asks for, by the clip of that name. A model without the clip makes the move by itself (a lunge, a flinch, a fall, a hop) and bobs as it goes. The parts a game moves inside its own stand-in cannot pass to a model made elsewhere, and the task tells the agent to call `wing.act` beside them. |
| `audio_sfx` | `game.sfx.play(name)` | The file plays instead of each sound in the slot's `sounds`; a slot `sfx-<name>` without `sounds` replaces `<name>`. Other sounds are unchanged. |
| `audio_bgm`, or an id ending in `-bgm` | — | Background music, looped from when the game opens, in place of the music the game writes with `game.music`, which stays silent while the slot holds a file and comes back when it is emptied, or when the file cannot be played, unless the game stopped it. It goes on through the game's scenes and pauses with the stage. A browser that waits for the player starts it at the first click, touch or key. |
| `audio_voice`, or an id starting with `voice-` | `wing.say('voice-<who>-<what>')` | A character's line: its words in `line`, how the voice sounds in `prompt`. `wing.say` plays the file, cutting off the line said before, and returns whether one played; a line not voiced is silent, and the game shows it as text too. After a game is made, the voice service AI Center has (ElevenLabs, in one voice for every line, or MiniMax in a voice of its international list that the prompt fits) says up to 40 lines (`fillVoiceSlots`), and the reply counts the lines waiting. A line the code says that `wing.game.json` does not declare, one whose name is in a variable, and one with no words are told to the agent. The mahjong game of the demo library speaks 21 lines; Wing had no way for a game's characters to speak. |

The stage boot carries `slots` (each slot's file; for a model slot, its model rather than the model's preview picture) and `sounds` (the sounds each audio slot names). A playable export carries the same, each file inlined under its own type, such as `audio/wav` or `model/gltf-binary`.

An export runs the game's modules bundled into one (`bundleModularTsProject`), and the studio reads the slots a game shows from that bundle. A module's imports and exports are read by its syntax, and those of a module that does not parse, line by line: an agent wrote several imports to a line, and the reading line by line had left 17 of a 21-module mahjong game's modules out, with the portraits and the room its modules showed, so that the reply said the game had no pictures and the art panel could not change them. Each module's names still share the bundle's one scope: two modules that declare the same top-level name do not run as one. A slot call may be optional, as `w.asset?.('old-qin')`, and a picture the code reads by a name its tables hold keeps its slot when the name is quoted: a detective game read its pictures so, and Wing had kept 1 of its 23 picture slots.

A slot is `{ id, label, kind, prompt, sounds? }`. A 3D game uses `model3d` slots for its world, `sprite2d` slots for the pictures of its interface, and sounds; `spine2d` slots belong to 2D games. Wing reads a slot in a few forms an AI might write it:

- A kind written as `type` and a prompt written as `description` are read as `kind` and `prompt`.
- A slot of no kind is a sound when it names sounds or is called `sfx-…` or `…-bgm`; otherwise it is a model in a 3D game and a picture in a 2D one.
- **Things of a kind.** A slot id joined to a thing's own name, `city-luoyang`, is one of the things of the slot `city` (or of `city-`, as earlier games named it). A thing shows its own slot's file, and until that holds one the file of its kind, the longest kind holding a file of the sort it shows: a model for a `wing.slot3d` stand-in, a picture for a `wing.slot2d` actor and for `wing.asset`. Only a kind whose names the code builds gives its file so: one joined in a slot call (`'city-' + c.id`, or `(u.side ? 'enemy-' : 'ally-') + u.kind` for two kinds), or, when a slot call takes its name from a variable, a string ending in `-` anywhere in the code. A `player-bullet` beside a slot `player` therefore never shows the player unless the code builds `'player-' + …` names. The stage boots with these kinds as `kinds`, read from the game's code, as does an exported page. A new file for a kind reaches every thing of it at once: a model in place, and a 2D picture by loading the stage again, as the things took the old one when they were made. A model that arrives before the game places a stand-in for it waits for one, without loading the stage again. A slot id may have many stand-ins, as every soldier of a kind may share `soldier`; each follows its own copy of the model, loaded once and sharing its geometries and materials, and a stand-in the game removes takes its copy with it. A strategy game Codex wrote placed its cities as `'city-' + c.id` and declared a slot with a full prompt for each city; Wing read the call as one slot named `city-` described as "city-", and dropped the cities' own slots.
- When a game is created, its slots are made to agree with its code. Wing reads the first argument of each `wing.slot2d`, `wing.slot3d` and `wing.asset` call: a name in quotes is that slot, and a name joined to the thing's own with `-` or `_` (`'city-' + city.id`, `` `city-${city.id}` ``) is the slot of the kind. A name joined from strings of several kinds, `(u.side ? 'enemy-' : 'ally-') + u.kind`, is read as a call of each; a battle game Codex wrote placed its units so, and Wing had dropped the six unit slots it declared with their prompts. A name joined with nothing between, `'tree' + i`, is read as unknown, as the stage could not tell its things from other slots. Comments are left out, as the JavaScript tokenizer finds them, so that a quote or slash in a regular expression hides no code. A picture or model slot takes the kind the code uses it as. A slot is kept when the code names it in quotes, or shows the things of its kind, or it is one of the things of a kind the code shows; a slot of a thing is also kept when the code builds names of its kind and passes a slot call a name in a variable. A slot the code does not use is dropped, and a slot the code uses without declaring it is added, a kind's under the kind's name unless its things have slots of their own.
- A game written in the studio names each picture's `file` in `assets/`. A game written in one message may give a picture as `svg`, which Wing saves in `assets/` with its shapes only. Either way the slot points at the saved file.
- In a 3D game, the model slots still without a model after the game is made or changed are sent to the 3D service AI Center has a key for (Tripo, Meshy, Tencent's Hunyuan 3D or Hyper3D's Rodin), up to eight, each with its prompt: first the slots of kinds whose things the code places, whose models reach many things, then those the code places by name, then the rest. Wing waits for each task, six minutes at most, keeps the `.glb` in `assets/`, puts it in the slot and tells the stage, which shows it in place of the stand-ins. Wing follows the tasks of all four; it rigs the models of Tripo and Meshy alone. AI Center's status names the service as `modelService` (`{ id, name }`, or null).
- The model of a figure is rigged and given moves. A figure is a slot the game declares `"rig": true`, or one whose id or label names a person, an animal or a creature (`骑兵`, `army-spear`, `enemyArcher`), unless it is declared `"rig": false`; the task asks the agent to declare each model slot either way and to describe a figure standing, arms apart from its body. The service first checks whether the model can be rigged and as what body, which costs nothing on Tripo and little on Meshy, so a name read wrongly costs a check alone. Tripo rigs a biped and puts its presets `idle`, `walk`, `slash`, `hurt` and `fall` on it in one retarget task, in place; another body it can rig gets its walk. Meshy rigs a biped or a quadruped; a biped gets the moves 0 Idle, 30 Casual_Walk, 4 Attack, 178 Hit_Reaction and 8 Dead of its library in one file, a quadruped the walk its rigging comes with. Each step waits as the model does, six minutes at most. Wing reads the names of the clips from the file it keeps, keeps them and the body in the slot (`rigBody`, `clips`), and the art panel and the progress say which moves a model has. When a step cannot be done the model as made is kept, and `rigProblem` says why. On the stage `wing.act` plays the clips by their names (see the slot table).
- Wing follows Tripo through its v3 interface (`https://openapi.tripo3d.ai/v3`: `/generation/text-to-model`, `/animations/rig-check`, `/animations/rig`, `/animations/retarget`, `/tasks/{id}`, `/account/balance`), as only a model made there can be rigged, and its model `v2.5-20250123` was retired there on 1 December 2026; it makes with `v3.1-20260211` unless AI Center picks `v3.0-20250812`. Meshy it follows through `/openapi/v2`: `/text-to-3d` in one call, textured for a figure (`texture_model: meshy-7`) and a bare mesh otherwise, in place of the deprecated preview mode, then `/rigging/check`, `/rigging`, `/animations` and `/tasks/{id}`. Settings an earlier Wing saved, Tripo's v2 address and the models the services no longer list, are read as their successors (`withoutRetiredSettings`). The interfaces are as Tripo's (developers.tripo3d.ai) and Meshy's (docs.meshy.ai) documentation described them on 6 December 2026; the tests answer as those documents show, and no request was made to either service.

Adding a slot that would show nothing in the game, a skeleton in a 3D game or a model in a 2D one, is refused with `SLOT_KIND_INVALID`. The panel offers only the kinds the game can show (in a 3D game, 3D models and 界面图片), and warns at a slot whose kind the game cannot show.

An official template is protected. Its first change makes one copy in the workspace; the change lands there and the theater switches to the copy, so later changes go to the same copy.

Without an art or sound service, Wing makes a placeholder from the slot's name: a vector picture, a synthesized sound or a parametric model. The theater says so when it puts the placeholder on the stage.
