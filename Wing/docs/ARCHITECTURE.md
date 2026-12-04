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
│   ├── guided-creation.mjs       # Step-by-step creation: design document, art, characters, play and music picks
│   ├── score-synth.mjs           # Plays a short score an AI wrote as a looping WAV
│   ├── canvas-marks.mjs          # Marks drawn on the paused stage, checked and handed to the AI with an edit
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
   - Update discovery is read-only. The local service refuses online apply and rollback writes while trusted publisher signing is unavailable. Offline fixtures exercise digest verification and rollback.

---

## 3. Core API Surface

| Domain | Endpoints | Purpose |
| --- | --- | --- |
| Workspace & Hub | `GET /api/bootstrap`, `POST /api/projects/:id/fork`, `open-external`, `rename` | Manage user workspace, fork templates, mount disk folders |
| New games | `POST /api/projects/spark-create` | Write a new game from a description in one go |
| Guided creation | `POST /api/guided`, `GET`/`DELETE /api/guided/:id`, `POST /api/guided/:id/generate`, `upload`, `pick`, `build`, `GET /api/guided/:id/files/:name` | Settle a new game step by step, then write it |
| Edits | `POST /api/projects/:id/iterate` | Change a game as the creator asks, with what they marked on the paused stage |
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

Every error of the workbench API is `{ code, error }`: `code` is stable and meant for programs, `error` is a sentence for people. An MCP tool error carries a Wing code as its JSON-RPC `data.code` when there is one. The two AI errors also carry `attempts`, one `{ name, ran, detail }` for each AI that was chosen or tried.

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
| `SLOT_KIND_INVALID` | 400 | The new slot would show nothing in this game: a picture or skeleton in a 3D game, or a model in a 2D one. |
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
| `INTERNAL_ERROR` | 500 | An unexpected failure; the message says what failed. |

## 6. AI generation

A new game and an edit are written by the creator's AI, in this order:

1. The local agents, when AI Center allows them (`auto` or `local-cli`). An agent chosen in AI Center runs alone; with `auto`, every installed agent runs in turn until one writes the game. For each agent, a path set in AI Center comes first. Otherwise Wing looks on `PATH` and, on Windows, where the Codex and Claude desktop apps install their agents, newest build first:
   - `%LOCALAPPDATA%\OpenAI\Codex\bin\<build>\codex.exe`
   - `%LOCALAPPDATA%\Claude-Data\<profile>\claude-code\<version>\<build>\claude.exe`

   Codex runs as `codex exec --skip-git-repo-check --sandbox read-only --ephemeral --json --output-last-message <file> -`: it reads the specification on standard input, writes no files of the project, streams its events and leaves its answer in a temporary file. Claude Code runs as `claude -p <instruction> --output-format stream-json --verbose --include-partial-messages`. An agent has 30 minutes.
2. A model with an API key.

`GET /api/bootstrap` lists them as `byokStatus.gameWriters`, and the new-game window names them before anything is made.

While a creation or an edit runs, the editor socket's `agent-progress` messages say where it is. A local agent's turn begins with phase `cli`, which names the `agent`. While it works, phase `cli-activity` carries `chars`, the characters it has written so far. From time to time it also carries `note`, a line in plain words, and `plan`, the agent's steps, each with `text` and `done`:

- Codex and Claude Code are asked to lay out their work as a plan in Chinese with their plan tools, and to say each step in one Chinese line.
- A command an agent runs is described by what it does, such as reading a document, searching or looking through a folder. The command, its shell and its paths are never shown.
- Thinking in another language reads as "正在构思玩法与画面".
- Claude Code streams its answer, and Wing tells its milestones as they arrive: the game's name, the code begun, every 40 lines of it, the feel settings and the replaceable art.

The new-game window and the chat show the steps, the time taken, a moving bar, the agent's plan as a checklist and its latest lines.

The new-game window also offers picks: 2D or 3D, landscape or portrait, and for a 2D game how its main character moves (a still picture, four frames or a Spine skeleton). The request carries them as `choices`, and the writer is told to follow them. A game of the other dimension than the one picked is refused, and the next writer tries. With frames or Spine, Wing makes the animation for the main character, the first picture slot, before the game opens. Without AI, the offline genres follow the dimension and orientation picked.

The creator's description defines the game: its setting, its controls and every system it names. The depth Wing asks for (growth, feedback, game feel) is added where it fits that game.

- **The chosen AI is missing or fails.** The request fails with `AI_UNAVAILABLE` or `AI_GENERATION_FAILED` and makes or changes nothing. A failed agent is reported in its own words, from standard error or standard output.
- **An earlier AI fails and a later one writes the game.** The project or edit carries a `notice` that says why each earlier AI failed and which one wrote it. The Claude Code inside the Claude desktop app, for one, is signed in only for the app's own sessions; run on its own, it answers `Not logged in · Please run /login`.
- **No AI is connected at all.** Wing makes a game from one of its six offline genres. The project carries `notice`, which names the genre and says it is not the game described. An edit made without AI carries a `notice` too.
- **Offline templates are chosen in AI Center.** Wing uses the genres without a notice.

An offline game is named in the words of the description's first clause.

### Keeping to Egret Engine 7

Models know three.js and other engines far better than Egret Engine 7, and fill what they do not know with those habits. One generated game wrote its 3D look as `{ fog: 0x233d56, fogNear: 28, fogFar: 75, ambient: 0.8 }`. The engine reads `fog` as the thickness of the air, so the colour hid the whole world behind the background. Wing keeps generated code to the engine in four steps:

1. **The engine's own guide.** Every request to write or edit a game carries the engine's `llms.txt`, shipped with the engine Wing serves, as the authority for every engine call. Wing's own contract only adds what the guide does not cover, such as the parts of a 3D `game.look`.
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

### Marks on the paused stage

While the game is paused, the creator can circle or point at things with the pen, and put numbered pins with the pin tool, up to 12. The chat lists each pin with the object it stands on and a field for what should change there; marks can be undone one at a time or cleared. Escape leaves either tool. Marks belong to the paused frame: they are cleared when the game runs on, restarts or reloads.

An edit sent from the chat with marks carries `marks`: the frame with the marks drawn into it as a JPEG data URL, its size and time, the number of strokes, and for each pin its stage coordinates, the object under it and its note.

- **The frame.** The engine does not keep its drawing buffer, so a canvas read between frames is blank. The stage draws the frame in an animation frame callback, after the engine has drawn, from every canvas of the page; a 3D game draws its world on a canvas of its own. The timeline's pictures and the moment captured with Alt+Space are drawn the same way.
- **The request.** `server/canvas-marks.mjs` checks the marks and tells the AI when the frame was marked and, pin by pin, where the pin stands, what it stands on and what its note says. It also says that the lines and pins are the creator's marks, not part of the game.
- **The pictures.** The marked frame and each picture attached to the edit are written to a temporary folder for the edit. Codex receives them with `--image`, Claude Code is told where they are and may read their folder, and a model receives them as attachments. The folder is removed once the edit is written.

An edit needs a sentence or a note on at least one pin, and marks that cannot be used are refused with `MARKS_INVALID`. Both are checked before a template is copied to be changed.

## 7. Asset slots

A project's `slots.json` lists the art and sound a creator can replace from the "🎨 换美术音效" panel. Every slot is used by the game under the same id:

| Kind | Used by the game as | What replacing it changes |
| --- | --- | --- |
| `sprite2d`, `spine2d` | `wing.slot2d(id, …)` | The picture, frame sheet or Spine rig drawn in the slot's place. |
| `model3d` | `wing.slot3d(id, { fallback, … })` | A `.glb` or `.gltf` model, fitted into the stand-in's box and following it. The game keeps moving and testing the stand-in. |
| `audio_sfx` | `game.sfx.play(name)` | The file plays instead of each sound in the slot's `sounds`; a slot `sfx-<name>` without `sounds` replaces `<name>`. Other sounds are unchanged. |
| `audio_bgm`, or an id ending in `-bgm` | — | Background music, looped from when the game opens. A browser that waits for the player starts it at the first click, touch or key. |

The stage boot carries `slots` (each slot's file; for a model slot, its model rather than the model's preview picture) and `sounds` (the sounds each audio slot names). A playable export carries the same, each file inlined under its own type, such as `audio/wav` or `model/gltf-binary`.

A slot is `{ id, label, kind, prompt, sounds? }`. A 3D game uses `model3d` slots and sounds; `sprite2d` and `spine2d` slots belong to 2D games. Wing reads a slot in a few forms an AI might write it:

- A kind written as `type` and a prompt written as `description` are read as `kind` and `prompt`.
- A slot of no kind is a sound when it names sounds or is called `sfx-…` or `…-bgm`; otherwise it is a model in a 3D game and a picture in a 2D one.
- When a game is created, its slots are made to agree with its code. A picture or model slot takes the kind the code uses it as, a slot the code does not use is dropped, and a slot the code uses without declaring it is added.

Adding a slot that would show nothing in the game, a picture or skeleton in a 3D game or a model in a 2D one, is refused with `SLOT_KIND_INVALID`. The panel offers only the kinds the game can show, and warns at a slot whose kind the game cannot show.

An official template is protected. Its first change makes one copy in the workspace; the change lands there and the workbench switches to the copy, so later changes go to the same copy.

Without an art or sound service, Wing makes a placeholder from the slot's name: a vector picture, a synthesized sound or a parametric model. The workbench says so when it puts the placeholder on the stage.
