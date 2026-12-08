# Egret Outfit Studio

English | [简体中文](README.zh-CN.md)

On November 18, 2026 the mixed route on a Galaxy Z Fold7 reached the first frame on both WebGPU and WebGL2 after its import map was updated for the World3D entries. The original page stopped during module resolution, before either layer drew. The fixed workload and scene contents are unchanged.

The default compact view of Outfit Studio joins an editable character roster, two Spine instances, a sequence effect, a two-panel backdrop and a native rename dialog in one Engine. The two characters start on the same atlas pages and carry independent outfits and playback state.

From the repository root, run `pnpm setup:dev` and then `node examples/outfit-studio/serve.mjs`. Open the printed local address and select WebGPU or WebGL2. The desktop view uses a 960 × 520 logical surface with pixel ratio 1. Use the mouse or Tab and Enter to choose a character and apply an outfit. Open Details, choose Rename, and select the field to edit it. Save checks the name against the scene's font set and commits it to the project. A refused name keeps the dialog open for a new draft. Cancel discards the draft. A mouse action requires release within the pressed row.

Swap palette stages a new Spine asset through the shared scene Host. The previous frame stays visible during loading. If loading or staging fails, the current character and project remain usable and the same row can retry the change. Each successful swap starts the chosen actor's animation through the existing RESET policy. Close releases the view, playback, fonts, asset groups and Host. Reload opens the authored project again.

Edit `project.json` and restart the server to see the change. The two stable entity IDs identify the characters and their `name`, `outfit` and `palette` fields. `Export project` downloads the current committed snapshot. Open it in the running page, or run `node examples/outfit-studio/serve.mjs --project <path-to-snapshot>` to use it at startup. Playback time, selection and the draft belong to the current session. The sample reuses the existing project store and shared resource manager. [Example project](project.json)

`Open project` opens an exported snapshot in the running Studio. The file is admitted on a copy of the live project and written as one edit transaction. Each new palette is then loaded and taken by the Host while the previous frame stays on screen. After staging, the Studio applies the project, actor and roster changes together. The Open button shows **Presenting project…** and stays disabled until the first draw settles.

- **Same characters.** The file must hold the characters of the running project, by their stable IDs and in the same order, with the same version pins. Their `name`, `outfit` and `palette`, and the project's name, are taken from the file. The fixed routes add their six reference actors to a two-character export, as the server does at start-up.
- **Cancel before publication.** `Cancel opening` is available while the Studio prepares the file. Cancellation or refusal during preparation preserves the live project, actors and playback. The same file can be chosen again. If the first draw fails after publication, the project is already open and the Studio asks you to refresh the preview.
- **An actor whose palette changes starts its animation again**, through the same RESET policy as Swap palette. The other actors keep playing where they were. The initial Spine resource group for a palette stays alive until its last original actor is replaced. The group then releases its leases under the existing loader limit.
- **A file is at most 64 KiB.** A longer one is refused before it is read.

The Studio uses the original programmatic Spine and sequence sources from `animation-outfits`. The second palette exchanges the two existing page colors and builds a fresh manifest identity. The studio code and original scene geometry are Apache-2.0. [Animation provenance](../animation-outfits/PROVENANCE.md) · [CanvasKit and Noto assets](../paragraph-panel/vendor/README.md) · [Spine runtime terms](../../third-party/spine-core-4.3.13.LICENSE) · [JSONC parser attribution](../../third-party/jsonc-parser-3.3.1.LICENSE)

Run `node examples/outfit-studio/verify.mjs <absolute-Playwright-package> <new-absolute-output-directory>` with Playwright 1.62.1 or newer within 1.x and installed Edge. The batch exercises both actual browser backends, mouse and keyboard, rejected names, drag-out releases, palette failure and retry, export and reopen, and cleanup. It records three cold HTTP samples per backend through the first completed frame with interaction enabled. The recorded transfer is uncompressed loopback HTTP. [Verification summary](verification-summary.json)

Run `node examples/outfit-studio/verify-open.mjs <absolute-Playwright-package> <new-absolute-output-directory>` for opening a project. For each backend it exports twice through the page, opens the exports through the page's file field, fails one load, cancels one, retries, offers seven files that must be refused, and opens a compact export on the fixed desktop route. The fixed desktop route also changes all eight palettes and reopens the original export while checking that Cancel is unavailable during a deliberately delayed first draw. A third argument, `software`, uses the browser bundled with Playwright and software rendering in place of installed Edge. On 2026-11-14 the WebGL2 rows passed that way in headless Chromium 153: eight checks on the compact route and one on the fixed route. The follow-up passed ten checks per backend on Windows Edge 157 using the installed browser on an NVIDIA RTX 5090 Laptop GPU. On physical Galaxy Z Fold7 with Chrome 157 and Adreno 830, five focused checks passed per backend in X-MTouch/1. A tap cancelled a delayed import, the same file retried, and the eight actors returned to the original project with stable IDs. The committed preview disabled Open until the first draw settled. The browser test supplied a File to the page input. Android's system file chooser remains outside this check.

## Fixed scene profiles

Use the same server and choose **Fixed desktop** or **Mobile touch**. The default address keeps the compact project. The fixed routes expand the original two-character snapshot with six stable reference actors. All eight can be selected through the catalogue. The command-line verifier reopens the exported fixed snapshot and checks the IDs and authored edits. The browser can also open a snapshot with the same fixed-route character IDs and version pins. [#91](https://github.com/cnedwin/Egret_rebuild/issues/91) [Fixed workload and layout](workload.mjs)

| Profile | Logical surface and render ratio | Initial catalogue |
| --- | --- | --- |
| X-D60/1, `?profile=x-d60&backend=webgpu` | 1024 × 768 at 1 | 32 visible rows, at most 48 containers |
| X-MTouch/1, `?profile=x-mtouch&backend=webgl2` | 360 × 640 portrait or 640 × 360 landscape at 2 | 8 visible rows, at most 24 containers |
| X-D60/2, `?profile=x-d60-2&backend=webgpu` | 1024 × 768 at 1 | 32 visible rows, at most 48 containers |
| X-MTouch/2, `?profile=x-mtouch-2&backend=webgl2` | 360 × 640 portrait or 640 × 360 landscape at 2 | 8 visible rows, at most 24 containers |

Each route accepts `backend=webgpu` or `backend=webgl2`. The `/1` routes on the current host use two flat panels for component checks. The `/2` routes use an opaque World3D canvas and a transparent SharedFrame2D canvas at the same size, with a common layout revision. Both canvases follow mobile orientation changes.

Each fixed scene has 6,000 ordered authored display nodes, 600 visible UI nodes including active row descendants, eight nested clips, an alpha mask, a radius-two blur and 50,000 variable-height catalogue records. The eight Spine instances each use 120 bones, 96 slots, 2,000 weighted mesh vertices and two active tracks. They share the initial two atlas pages. The scene also uses eighty independently phased sequences. The form uses the existing CanvasKit/Noto set for English, Chinese, Arabic and the admitted 🆕 glyph. [Original weighted geometry](author-x.mjs)

On a phone, hold **+** to move and use a second contact on **■** to act. Drag the scene with one finger or pan, pinch and rotate with two. The map keeps two gesture owners and refuses an additional map contact. Swipe the catalogue to scroll or tap the committed record to select. A drag at its edge can move the drawer by up to 12 logical pixels. Opening a modal cancels held contacts. Rotation rebinds the view and closes its transient draft while keeping the authored snapshot, catalogue position and animation state. The keyboard resizes the fitted view at the current logical orientation. CSS safe-area insets and letterboxing map to the logical surface independently of the render ratio.

### Dual-canvas mixed profiles

World3D draws the original two indexed opaque quads at different depths. Its unlit materials use the pinned vertex colours and depth tests, with a fixed orthographic projection across the logical viewport. The browser composites the premultiplied 2D overlay over the backdrop. Clipping, the alpha mask, blur, focus and input stay with the overlay. Depth is local to the 3D canvas. The display path needs no pixel readback or texture transfer between the two renderers.

The Studio coordinates the surfaces under one application loop and lifetime. A failure during startup retires any renderer that started. During graphics loss it pauses submission and input, invalidates outstanding work and resumes after the current backdrop submits and the matching overlay frame completes. Each WebGL2 canvas has its own context. On WebGPU the overlay uses the shared Host's manual recovery and World3D is recreated on its own device loss. Authored state, selection and playback remain in the existing Studio and Engine. A completed overlay frame and a background submission are separate observations. Visible layer order requires a browser-composited screenshot.

## Fixed profile verification

For a `/1` flat desktop component check with installed Edge and Playwright 1.62.1 or newer within 1.x, run `node examples/outfit-studio/verify-fixed.mjs <absolute-Playwright-package> <new-output-directory> --check`. To record timings, use `--timing` with a fresh output directory. Each backend/state warms for 30 seconds before five 60-second windows. The advancing states move the first 60 or all 6,000 ordered nodes by alternating 0 and 0.25 logical pixels, then advance one 1/60-second clock tick. The static state holds its initial pose.

### Current mixed-scene verification

The selected [#91](https://github.com/cnedwin/Egret_rebuild/issues/91) scenarios were exercised on the application and engine at `a1d6bc62`. Both hardware backends passed each row below. The [functional results](mixed-functional-summary.json) identify the example files, composed screenshots, actual scroll distances, project revisions and recovered generations.

| Route | WebGPU and WebGL2 coverage |
| --- | --- |
| Windows Edge 158, RTX 5090 Laptop, X-D60/2 at 1024 × 768 | Tab visited both characters, skin, palette and details. Enter opened details and the rename modal. Escape twice returned focus through the opener on each layer. The next Tab reached Pause, Enter toggled playback twice, and Shift+Tab returned to the canvas. |
| Fold7, Android 17 / Chrome 157, Adreno 830, X-MTouch/2 at 640 × 360 and 360 × 640 | Each physical orientation covered two-contact map input, catalogue scroll, modal action blocking, project cancellation and retry, recovery of each graphics layer and close. Both backends also covered simultaneous movement and action in the advancing sparse load, followed by Android Home during a fresh held movement. On return there were zero held contacts and no repeated action. |
| All six rows | The clear, far and overlap pixels matched the depth fixture. The browser composition showed the transparent areas, actor, UI, clip, mask and blur. Cancelling while the alternate palette manifest was held kept the project at revision 0. Opening the changed file and the original export then produced revisions 1 and 2 with all eight actor IDs. The two graphics layers recovered independently and the scope closed with zero cached image bytes and font editor leases. Windows also sampled the composed pixels after recovery. |
| Windows, an outstanding manifest during background-device loss | Tested **Open project** and **Swap palette** separately on fresh pages for each backend. The scene recovered while the HTTP response was still held, retained the original project and pose, and committed exactly once on retry. |

To repeat the desktop keyboard check with installed Edge and Playwright 1.62.1 or newer within 1.x, run `node examples/outfit-studio/verify-fixed.mjs <absolute-Playwright-package> <fresh-output-directory> --mixed-focus`. The JSON records the visited controls for both backends. For the phone, select the mobile mixed route, try both orientations, pinch the map and scroll the catalogue. Open Rename, tap the covered action, dismiss the modal and check that the action count stayed fixed. Use `load=sparse` to exercise the advancing clock, hold **+** and press **■**, release, then hold **+** again and return to the Android home screen. Resume Chrome and check that movement has ended.

Phone contacts were injected into Chrome on the physical Fold7. File import used the browser File interface, and the hardware loss was deliberately induced. Human touch and system file-picker usability require separate evidence. The full-frame performance and long-run gates remain with [#55](https://github.com/cnedwin/Egret_rebuild/issues/55) and [#92](https://github.com/cnedwin/Egret_rebuild/issues/92).

#### November 14 checks

X-D60/2 passed the selected checks in Windows Edge 157 on an NVIDIA GeForce RTX 5090 Laptop GPU with WebGPU and WebGL2. Browser-composited screenshots and layer readbacks confirmed the two depths, transparent regions, actor and UI order, mask, blur and clipping. Controlled mouse and keyboard input exercised the catalogue and modal. Tab reached the overlay canvas. With the public Pause control focused separately, Enter toggled preview playback. While the test held the palette manifest request, Cancel left the project and pose unchanged. Reopening the same file changed one selected character's palette. Reopening the original export restored all eight IDs and authored values. The test separately induced background and overlay loss, using WebGPU device destruction and WebGL2 context loss and restoration. Both backends resumed with the CPU scene state retained, matched the recovered screenshot pixels and closed cleanly. In a separate WebGPU case, the background recovered while the palette manifest was still held. This interrupted Swap palette operation left the authored state unchanged and succeeded on retry. The separate file-open checks used a controlled browser file. The November 28 run also tested background loss during an outstanding file open.

X-MTouch/2 passed on a physical Galaxy Z Fold7 with Android 17, Chrome 157 and Adreno 830, on both backends. In the final run, landscape covered composed pixels, single and two-contact input, scrolling, modal routing and induced loss of each layer. A tap cancelled a held palette manifest without changing the authored values or poses. The same file then reopened with one changed palette, and reopening the original export restored all eight actor IDs and values. With Android rotated to portrait, both backends passed the aligned canvas sizes, composition pixels and input checks. An earlier candidate ran the full portrait project-open and loss cases. The original rotation settings and the test session were restored. Touch was injected through CDP on the phone and project import used a controlled browser file.

These are functional checks. The [#92](https://github.com/cnedwin/Egret_rebuild/issues/92) formal campaign retains the historical workload, thresholds and misses.

To check the mixed routes manually, start the Studio, open a `/2` route on each backend and compare the clear background, far-only quad and overlap. Confirm that the actor and catalogue appear above the backdrop. Select a character, check that the modal prevents the scene action, dismiss it and scroll the catalogue. Export the project, swap one palette, open the original export and check the original selection and outfit. On mobile, repeat after rotating and try the two-contact map gesture. These steps cover visual and interactive behaviour; the recorded native-loss checks used a separate controlled browser run.

### Historical mixed-scene results

The table and Android results came from the original two depth quads on the retired Host. The current `/1` flat component routes and `/2` dual-canvas routes have separate evidence.

| Backend | State | Synchronous elapsed p95 (ms) | Host-inclusive p95 (ms) | Completed-frame interval p95 (ms) | p99 (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| WebGPU | static | 33.9 | 30.1 | 41.1 | 76.8 |
| WebGPU | sparse | 75 | 35.1 | 82.4 | 89 |
| WebGPU | full | 74 | 34.6 | 82.2 | 88.6 |
| WebGL2 | static | 37.9 | 34.4 | 46.3 | 85.4 |
| WebGL2 | sparse | 80.7 | 40.5 | 87.5 | 91.4 |
| WebGL2 | full | 87.8 | 38.9 | 96 | 104 |

The table uses medians of the per-window percentiles. Each synchronous elapsed sample sums animation, capture and the synchronous Host span for one frame. The Host span includes preparation, packing and submission. Driver waits or preemption can contribute to elapsed time, so the 8 ms comparison is diagnostic. The completed-frame interval targets were missed. Formal whole-engine CPU, preparation and GPU timing remain open. The raw traces keep UI elapsed and fixture mutation separate. The startup record uses uncompressed loopback transport.

On physical Android Chrome, both backends completed 100 controlled touch responses and the multi-contact, scroll, modal, system keyboard, rotation and Home/resume cases. The response p95 was 412.4 ms on WebGPU and 383.6 ms on WebGL2 against the 100 ms target. The test injects touch contacts through CDP and observes matching completed frames. Human touch and CJK composition, iPhone Safari, compressed startup and the sustained lifecycle campaign remain open. [Recorded evidence and source hashes](fixed-verification-summary.json) · [M4 acceptance plan](../../knowledge-base/en/docs/m4-core-acceptance-plan.md)
