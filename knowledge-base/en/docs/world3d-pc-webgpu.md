# Running the browser's World3D renderer in the desktop host

English | [简体中文](../../Cns/docs/world3d-pc-webgpu.md)

The [desktop host](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/desktop/README.md) has a World3D renderer of its own. It draws the frames that Play sends it, with at most 56 bones in a model. A scene for large, realistic open worlds can bring the engine's `WebGPURenderer3D` instead: the host then gives its script WebGPU and the parts of a page that the renderer needs. What the browser renderer can draw, the host draws too, and a material, a post pass or a light added to it needs no second version.

This is a prototype and it is off by default. A scene that does not ask for it runs as before.

## Write, pack and run a scene

A scene is a module that exports `start(canvas)`. What it returns may have a `dispose()`.

```js
import { createBoxGeometry3D, createDirectionalLight3D, createHemisphereLight3D, createPerspectiveCamera3D, createStandardMaterial3D, Mesh3D, Scene3D } from '@egret/engine/world3d';
import { createWorld3DApp } from '@egret/engine/webgpu/world3d';

export async function start(canvas) {
  const app = await createWorld3DApp(canvas, { backend: 'webgpu', quality: 'high' });
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 45, near: 0.1, far: 100 });
  camera.setPosition(0, 1.5, 5).lookAt(0, 0, 0);
  const sun = createDirectionalLight3D({ intensity: 3 });
  sun.setPosition(3, 6, 4).lookAt(0, 0, 0);
  const box = new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({ color: 0xc86432 }));
  scene.addChild(sun);
  scene.addChild(createHemisphereLight3D({ intensity: 1 }));
  scene.addChild(box);
  let turn = 0;
  app.show(scene, camera, { onUpdate(delta) { box.setRotation(0.4, (turn += delta), 0); } });
  return app;
}
```

Build the engine and the host first. `--esbuild` names the folder of an installed esbuild 0.28 module.

```text
node runtime-sdk/desktop/webgpu/prepare.mjs --esbuild <esbuild> --entry game.mjs --assets files --title "My game" --id org.example.game --out packed
egret-desktop --scene packed
egret-desktop --scene packed --headless --frames 60 --fixed-step --screenshot frame.png --report frame.json
node runtime-sdk/desktop/package.mjs --scene packed --host egret-desktop --notices <notices> --name Game --out Game
```

`--example examples/open-world/courtyard.mjs` packs a scene of the open world examples in place of `--entry`.

| Setting | Where | Meaning |
| --- | --- | --- |
| `"renderer": "webgpu"` | `desktop-scene.json` | Give the script WebGPU. `webgpu/prepare.mjs` writes it. |
| `--renderer webgpu` | command line | The same for a scene that does not say so. `auto` is the default. |
| `"search"`, `--search "?name=value"` | both | What the scene reads from `location.search`. The command line wins. |
| `--audio-out mix.wav` | command line, headless | Record the native mixer for each frame. |
| `--lose-device FRAME` | command line, headless | Take the GPU device away before that frame, to test recovery. |

## What the script has

- **WebGPU**: the calls of the engine's renderer. Buffers, textures (also BC, ETC2 and ASTC 4x4), samplers, render pipelines made at once or asynchronously, render passes, copies, timestamp queries, `mapAsync` for reading, error scopes, `uncapturederror`, `device.lost`.
- **One main canvas** with `getContext('webgpu')`. Set its pixel dimensions separately from the window size. A headless run captures the canvas.
- **A page**: `requestAnimationFrame`, timers, `performance`, `fetch` for the files of `--assets`, `createImageBitmap` for PNG and JPEG, `URL`, `Blob`, pointer, mouse, wheel and key events, `navigator.getGamepads()`, `matchMedia`, `localStorage` in the save folder of the game.

A call that is missing throws `NotSupportedError` and names itself. Nothing is skipped silently. A lost device settles its open promises, and `WebGPURenderer3D.restoreDevice()` draws on with a new one.

## Read part of a packed file

Inside `start`, try `const r = await fetch('tiles.bin', { headers: { Range: 'bytes=0-79' } })`. For a file of at least 80 bytes under `--assets`, expect `r.status === 206` and `r.headers.get('Content-Range')` equal to `bytes 0-79/` followed by the file size. Only that slice crosses into the script. Read it with `await r.arrayBuffer()`.

The host accepts a single byte range, including `bytes=80-` and `bytes=-4`. The end clips at EOF. An invalid, empty or multiple range returns 416, a missing file 404 and a successful read without `Range` 200. There is no network access. Aborting the request stops the script waiting but may leave a disk read in progress.

## Run navigation in a worker

Bundle an entry that imports `serveNavigation3D` from `@egret/engine/world3d` and calls `serveNavigation3D(self)`. Put the single classic script (IIFE) in `--assets` as `navigation.js`. A module URL from a browser example cannot be used directly.

```js
import { createTiledNavMesh3D } from '@egret/engine/world3d';

async function openNavigation() {
  const response = await fetch('navigation.js');
  if (!response.ok) throw new Error('Cannot load navigation.js');
  const url = URL.createObjectURL(new Blob([await response.text()], { type: 'text/javascript' }));
  let worker;
  try {
    worker = new Worker(url);
    const mesh = createTiledNavMesh3D({ port: worker });
    return { mesh, dispose() { mesh.dispose(); worker.terminate(); } };
  } catch (error) {
    worker?.terminate();
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
}
```

Call `await openNavigation()` in `start`. Add the ground, set the focus with `mesh.update(focus)` and schedule `mesh.whenLoaded().then(() => mesh.requestPath(a, b))`. Keep updating the mesh each animation frame while both promises are pending. An early request can give a partial route. In a fixed-step run, a tight timer loop can time out before the worker replies. Check `mesh.stats.mode === 'worker'` after the path completes to catch fallback to the main thread.

Call the returned object's `dispose()` when the scene ends. The mesh does not terminate its worker.

Up to eight classic Blob workers can run at once. Use `postMessage` with typed arrays. A successful transfer detaches the sender's `ArrayBuffer`. Workers have no page, GPU, `fetch` or `importScripts`.

## Turn the camera with the mouse

Read `document.hasFocus()` at startup and listen for `focus` and `blur` on the window. A visible window can open in the background. `canvas.focus()` only selects the input target. Headless scripts start focused, so check foreground behavior in a real window.

In a focused window, call `await canvas.requestPointerLock()` on a press. Handle rejection and `pointerlockerror`, including in headless runs. While `document.pointerLockElement === canvas`, use `movementX` and `movementY` from one stream of move events. The host combines relative motion between deliveries. Listen for `pointerlockchange` on `document`. Losing focus, Escape or `document.exitPointerLock()` releases the pointer. After Escape, wait for a new press.

## Switch the window to full screen

Check `document.fullscreenEnabled`. In a focused, visible window, `await canvas.requestFullscreen()` makes the main canvas borderless on the current monitor. Listen for `fullscreenchange` and check `document.fullscreenElement === canvas`. Handle a rejected request and `fullscreenerror`. A headless run cannot enter full screen.

Use `await document.exitFullscreen()` to leave. Escape exits full screen and releases the pointer. Losing focus releases the pointer but the window manager decides the window mode. Bind any other shortcuts in the game.

## Investigate startup stalls

On Windows a DX12 or Vulkan window can show the game title on a temporary loading card during adapter selection. Parsing and execution stay on the page thread. Once the canvas has a device, the player can configure the window surface during loading. The card takes no game input and adds no game updates or game frames. Existing loading callbacks and clocks keep running. It retires on the first presentation of a written main canvas. If three seconds pass after readiness without a successful presentation of the main canvas, the card yields the window so a game waiting for input can proceed. A window with a control channel keeps the existing background policy.

Headless runs have no reveal cost. Explicit DX12 and Vulkan runs on Windows can overlap device selection and script parsing. Automatic selection retains the original fallback order. A game that skips its loading screen still needs to [draw its first picture during loading](world3d-app.md) to upload its own scene resources early. Record time from process start to the first game picture, usable input and audiovisual readiness separately. Intervals alone miss some of this work.

Alternate runs of the same scene, input sequence, backend and dimensions. Keep first visits separate from repeat visits. Keep executable paths and caches stable throughout a comparison. A WebGPU player's `--report` includes the following measurements.

- In `startupMs`, `beforeReveal`, `afterReveal`, `loadingCard`, `firstPresent` and `loadingCardEnd` are milliseconds since process start. Unused stages can be absent. Neither a window call returning nor submission proves scan-out.
- `parallelParse`, `gpuOpen`, `prepareSurface`, `preparePipeline` and `readyToDraw` are durations. Device selection and parsing can overlap. Do not add them. `readyToDraw` is the time between host readiness and the first ready callback starting.
- `frameIntervalsMs` retains the first 8192 intervals in order. `intervalMs` covers the entire run. A window with loading callbacks includes the transition to the first ready callback. In headless mode interval i starts at frame i and ends at the next frame start, counting from zero.
- With `--report` and no interactive controller, `webgpu.beforeFrame` records the first ready frame, largest pre-frame upload, reveal interval and 16 slowest callback intervals. Match `intervalIndex` to the raw series. `frame` is the ending frame. `crossedShowWindow` marks the host show call only. It cannot establish scan-out. `pacedSleepMs` covers intentional headless sleep only. `timerMs` includes microtasks and is part of `pumpMs`. `timerSamples` keeps the first eight callbacks and the maximum covers all. `pageTurnMs` can include asynchronous completions. Native times can overlap timer durations. `writtenBytes` counts supplied bridge data including possible padding. Frames here start at zero. Window `windowPresents.recent.frame` starts at one.
- Headless `fixedStepWaitMs` summarizes waits for background results before advancing virtual time. The wait before frame i remains in the previous real interval. Keep this cost in the trace and measure interactive cadence separately.

After a paced WebGPU headless frame on the real clock, with no controller and at least 1 ms remaining before the next deadline, the player runs at most one already due timer before sleeping for the remaining time. The report identifies that call with `beforeSleepTimerId`. Its cost is included in `timerMs` and the measured interval. The original deadline check still runs. A short timer scheduled by the early callback may also be due by then, so both can run before the same animation callback. Windowed, fixed-step and unpaced runs keep their existing scheduling.

On an interactive Windows desktop add `--startup-window` to `runtime-sdk/desktop/webgpu/verify.mjs` to check the handoff in a visible window. The default headless tests check static preparation, subsequent input, frame counts and agreement between the raw trace and the summary.

### Input timing and background saves

The desktop WebGPU player offers `EgretDesktop.saveCommitAsync(key, value, expected)` on the ordinary clock. Check for the method before using it on older hosts, in fixed-step playback or on other platforms. Existing synchronous APIs remain available. While asynchronous commits are pending in a store, synchronous reads return a `save-pending` error and writes and removals return false to keep the caller off the same lock.

Pass 1–8 distinct `[key, previousStringOrNull]` pairs in `expected`, including the target. Null requires an absent slot. An empty string requires an existing empty value. Use valid Unicode, 1–256 UTF-16 code units per key and at most 1 MiB of UTF-8 per value. Each session allows at most eight outstanding requests and 8 MiB total including serialized conditions. Prefer serial submission and keep the last confirmed snapshot.

```js
const result = await EgretDesktop.saveCommitAsync("next", snapshot, [
  ["current", previous], ["next", oldNext]
]);
if (result === "saved") markDurable();
```

One background writer checks the prior values, writes and syncs the journal, atomically replaces the slot and reopens it for verification under the same lock. Only `saved` confirms success. Resolve a `conflict` by reloading and reconciling concurrent changes. After `failed`, keep the last confirmed state. Reread before retrying because replacement may already have occurred. Defer synchronous recovery until contention ends, for example during the next load. Never block the receipt callback with a synchronous read. Handle `invalid` as a bad request and `busy` as queue pressure. Never show success early. Stop submitting dependent snapshots after a failure. Await the game's own chain before closing. Normal shutdown drains accepted work. Submissions from final receipts after the queue closes return `failed`. Each background request has three seconds from submission to acquire its locks, including queue time. Expiry returns `failed` before writing. Once locked, a transaction completes verification even if shutdown has to wait. An explicit `EgretDesktop.fail` in the last receipt also fails the run. Forced termination can still lose unconfirmed changes.

For headless `--report` without interactive control, `webgpu.beforeFrame.keyFrames` retains the first 256 frames with scripted keys. Check `keyFrameCount` and `longestKey` for the total and the largest aggregate dispatch. Match ending `frame` with raw `intervalIndex`. The `dispatch.inputMs` total includes key dispatch and logging. `audioAdvanceMs` is separate. Synchronous storage and microtasks can overlap inside `keyDispatchMs`, and file stages belong to the storage calls. Do not add nested costs. In `webgpu.saveCommits`, `maxReplyMs` includes queuing and waiting for the next poll. `shutdownWaitMs` records the separate wait at exit.

## Check window presentation and sound

Only a windowed report includes `webgpu.windowPresents`. It counts `queue.present` calls (`calls`), first presentations after a canvas update (`fresh`), repeats (`repeats`) and calls before startup completes (`beforeReady`). A new or cleared canvas texture, a render pass, a write or a copy to it counts as an update even if the pixels look identical. A failed surface acquisition adds no call.

`recent` keeps up to 256 entries with the call number (`call`), loop frame (`frame`), frame of the last canvas update (`sourceFrame`) and repeat flag (`repeated`). Frames before the scene is ready have a null frame number. These counters cannot tell when the GPU finished or the monitor displayed a frame.

For a WAV file under `--assets`, the desktop script can call `EgretDesktop.audioPlay('signal.wav', 0, 0, true, 1, 0)` to loop it. A positive return value identifies the voice. In a window the host pauses audio while the game is minimized or reported occluded.

```text
egret-desktop --scene packed --headless --fixed-step --frames 60 --audio-out mix.wav --report mix.json
```

The host records one frame interval of the game's native mix per frame, up to 20 minutes, as 48 kHz stereo 16-bit PCM. At 60 frames per second the command records one second. In the report check `audio.output` for `capture`, then `audio.capture.frames`, `audibleFrames` and `truncated`.

## Control a development player

For automated input, frame checks and captures, use the matching development host from a trusted source checkout. At the repository root run `node runtime-sdk/desktop/control.mjs --host <player> --scene <prepared-dir> --out <new-dir> --fixed-step --audio`. Choose a fresh output directory outside the scene. The same commands work with `node Wing/bin/egret-wing.mjs player`. The player starts paused after frame 1. Send one JSON object per line.

For foreground keyboard tests in window mode, send `keyFocused` and match the returned `keyId` to `report.controlKeys.recent` after advancing. A focus change can invalidate an accepted press. Verify the resulting game state as well. Keep plain `key` for background and headless replay. Read the final report outside timing windows.

```jsonl
{"op":"input","action":"tap","value":"200:120"}
{"op":"advance","frames":4}
{"op":"screenshot"}
{"op":"check","expect":{"frame":5}}
{"op":"inspect"}
{"op":"stop"}
```

For a visible window replace `--fixed-step --audio` with `--mode window`. A visible background window can receive input. Prefer headless for unattended runs. `record` and `endRecord` produce an AVI and PNGs. The headless mix is a separate WAV. Check `ok`, truncation and the exit status. Missing counters are null. Measured speed includes pauses and capture costs. Verify display timing and physical audio separately.

## Display Play controls over World3D

Wait for the main WebGPU renderer to finish starting, then call `const menu = await showMenu(onContinue)`. One transparent Play layer shares the world's device. Each layer keeps its latest submitted picture. The host composites the two for presentation and screenshots without writing into the world.

```js
import { play } from '@egret/engine/play';
import { createSkinUi } from '@egret/engine/web/skin';

export async function showMenu(onContinue) {
  return play({
    width: 800, height: 480, fit: 'expand',
    transparent: true, backend: 'webgpu', audio: false,
    renderMode: 'on-demand',
    setup(game) {
      const ui = createSkinUi(game);
      const root = ui.screen();
      ui.button({ in: root, centerX: 0, centerY: 0, width: 260, height: 72,
        text: '继续 / Continue', onTap: onContinue });
      ui.input({ in: root, centerX: 0, centerY: 100, width: 280, height: 60, maxLength: 20 });
    }
  });
}
```

- Set `transparent: true` and omit `parent` and `canvas`. The desktop layer fills the window with `expand`, also the default for this layer. Follow the window orientation and leave `wholeScale` off. The initial density uses the screen and a budget of about 5.5 million UI pixels. An explicit `pixelRatio` takes precedence. Window changes update layout while retaining that density.
- Release pointer lock before showing a menu. The layer hit on press owns the gesture. Empty space leaves the world interactive. An input shows the draft, inserts committed text once and receives typing keys during editing. The native field supports typing and backspace at the end. Check system candidate placement in a real window.
- Call `await menu.dispose()` before opening another layer or disposing the world. After device loss, close the old UI and reopen it when the replacement device is ready. Use matching host and engine builds and repack the scene. Add `--overlay-only` to `runtime-sdk/desktop/webgpu/verify.mjs` to test reopening, hits, Chinese input, an idle world and pixels after closing.

## Draw a text label

Keep WebGPU on the main canvas. In the scene script use `new OffscreenCanvas(width, height)` or a detached `document.createElement('canvas')` for a small 2D text layer.

```js
function makeLabel() {
  const label = new OffscreenCanvas(256, 64);
  const ctx = label.getContext('2d');
  ctx.font = 'bold 34px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f0a830';
  ctx.fillText('白鹭 Egret', 128, 32);
  return label;
}
```

Upload the layer to a 256 × 64 RGBA8 texture with `device.queue.copyExternalImageToTexture({ source: label }, { texture }, [256, 64])`, where `label` is the result of `makeLabel()`. Glyph edges contain partially transparent pixels in straight RGBA. A direct copy to an opaque surface without blending can make edges look jagged. Use a material with alpha blending or paint an opaque background on the layer first.

- Limit each side to 4096 and the area to 1,048,576 pixels. Assigning either dimension resets the pixels and drawing state. A zero dimension releases the backing pixels.
- Use installed fonts, sizes from 1 to 512 px, an optional weight and italic. Each line holds at most 4096 UTF-16 code units. `measureText` and `fillText` use the host's font fallback. Available baselines are top, middle, alphabetic and bottom.
- Use solid fills (hexadecimal, numeric `rgb()` or `rgba()`), `globalAlpha`, `save`, `restore`, `fillRect`, `clearRect` and `getImageData` with integer pixel rectangles. For text, `setTransform(d, 0, 0, d, x, y)` supports positive uniform scale and translation. Paths, rotation, shear, strokes and `drawImage` are unavailable.
- `await createImageBitmap(label)` copies the pixels. `label.transferToImageBitmap()` moves them from an OffscreenCanvas and leaves a blank layer. Close the bitmap after use.

## Handle Chinese input

For a field drawn on the main canvas, focus the visible window and canvas, then call `canvas.setTextInput({ x, y, width, height })`. Give the caret rectangle in CSS pixels from the top left of the canvas with positive width and height. Call again to move the candidate window.

Use `compositionstart`, `compositionupdate` and `compositionend` to preview text. Updates give `selectionStart` and `selectionEnd` in UTF-16 code units. Insert the committed `event.data` only once, on `input`. Calling `preventDefault()` on `beforeinput` cancels insertion. Check `isComposing` on key events. The game still handles ordinary keys.

Call `canvas.setTextInput(null)` before switching fields. Losing focus, hiding or closing the window cancels composition. Enable input again on return.

## Limits

- No compute, storage textures, indirect draws, render bundles, occlusion queries or stencil operations: the engine does not use them yet. `mapAsync` reads and does not write.
- No HTML forms or browser Web Audio. Draw the controls in the scene.
- Pictures are PNG or JPEG with sides up to 4096. The KTX2 Basis transcoder needs `importScripts` and `fetch` in its worker, so these files still require conversion before packing.
- Only the D3D12, Vulkan and Metal tiers. The GL tier refuses such a scene.
- `play3d` draws with WebGL2, so Play games keep the built-in renderer.
- Modules cannot use `await` outside a function; put it in `start`.
- Timestamp queries are offered only where the GPU counts in nanoseconds.
- The host keeps no compiled pipelines between runs. On Metal the system does. On D3D12 each start may compile again.

## Check it

```text
node --test runtime-sdk/desktop/webgpu/webgpu.test.mjs
node runtime-sdk/desktop/webgpu/verify.mjs --host <egret-desktop> --esbuild <esbuild> --backends metal --out checks
node runtime-sdk/desktop/webgpu/compare.mjs --host <egret-desktop> --scene packed --playwright <playwright> --browser <Edge or Chrome> --time-frames 400 --out compared
```

`verify.mjs` runs without a window by default. It checks the answers of WebGPU and the page, input, the same picture twice, a lost device, a change of size, and that a long run keeps its number of GPU objects. `compare.mjs` draws the same bundle in the host and in a headless browser. It writes both pictures, their difference eightfold, and timings.

## What was measured

On 2026-12-30, on an Apple M4 Pro with other work on the machine, against headless Edge 159. Each frame timing was taken twice, and the table gives both. Memory was read once.

| | Host | Edge |
| --- | --- | --- |
| Courtyard, 1280 × 720: script time of a frame | 1.4 and 2.0 ms | 0.9 and 0.7 ms |
| of which native WebGPU work | 0.8 and 1.1 ms | in another process |
| 2,000 separate draws: script time | 4.5 and 4.6 ms | 3.6 and 3.2 ms |
| 10,000 separate draws: script time | 15.7 and 16.3 ms | 10.3 and 11.0 ms |
| of which native WebGPU work | 6.4 and 6.3 ms | in another process |
| First frame, shaders never compiled before | 1.05 to 1.13 s | 3.07 to 3.26 s |
| First frame, shaders known to the system | 0.39 s | 0.40 s |
| Memory with the courtyard, GPU included | 569 MB | 733 MB |

The draws of a pass cross from the script to the host in one block of words, so 10,000 draws take 116 native calls. The script itself runs as fast as in Edge; the rest is wgpu checking and encoding the commands, which Edge does in its GPU process.

Of the 921,600 pixels of the courtyard, 54 differ, by at most 5 of 255. With shadows, post chain, fog, people and things switched off, none do. With only the shadows off, the largest difference is 1. The likely cause is that the two sides translate WGSL with different compilers, naga and Tint, which can round differently; this was inferred, not traced to an instruction.

The table covers Metal. On Windows, the earlier headless test passed one device loss on D3D12 and Vulkan but failed at 80. D3D12 ran out of memory requesting another device. Vulkan private memory grew from 1179 to 1493 MiB.

After the host began retiring views and textures on device loss, a debug build ran the same 40-frame recovery check on an NVIDIA GeForce RTX 5090 Laptop GPU (621.47). Each loss count was tested in a separate process. The table gives its final private memory. The increase must stay below 128 MiB.

| Backend | 1 loss | 80 losses | Change |
| --- | --- | --- | --- |
| D3D12 | 1726.6 MiB | 1578.1 MiB | −148.5 MiB |
| Vulkan | 1279.2 MiB | 1193.5 MiB | −85.7 MiB |

Both passed. On each backend the two screenshots matched byte for byte, live resource counts matched and no device was still draining. This check does not measure peak memory. Run `verify.mjs` with `--backends dx12,vulkan` for the full Windows suite.

A later complete run of the script on the same GPU with the final debug build passed all seven checks per backend. The difference in process private memory between 80 losses and one was −11.63 MiB on D3D12 and +39.16 MiB on Vulkan, below 128 MiB in both cases. Each backend reported 407 live objects after 60 frames and 405 after 1,200 frames. Forced losses in a short run cannot establish long-term memory stability in a game.

In a separate 12-frame headless test, both backends returned 206 for a 64 MiB slice of a generated file. Every byte matched. An out-of-range request returned 416. The worker sent 16 tiles and a complete path. This test did not decode or draw a 4K texture.

At 60 frames per second, each backend recorded 60 frames of a single tone and 60 frames of silence. The one-second WAV files for each case matched byte for byte across backends. Pointer lock and full screen were checked with a stand-in window.

On the same Windows GPU both backends read back all 65,536 bytes of the 256 × 64 Chinese label correctly, both directly and from a snapshot. The 300 × 150 main canvas screenshots matched. Compositing on a dark opaque background at 640 × 360 also gave identical screenshots. The 1,179 partially covered edge pixels yielded 222 intermediate shades with the expected channel values. A separate headless input replay on each backend delivered six composition and commit commands. The field received “你好” and “，” once each and skipped the cancelled “ming”. Check physical keys, the system candidate window, mouse, gamepad, display and speaker playback separately in an interactive window.
