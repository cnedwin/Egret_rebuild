# The frame loop

English | [简体中文](../../Cns/docs/frame-loop.md)

`@egret/engine/web/loop` runs a game in a page: on each frame the display shows, it moves the Engine's clock, steps the game and draws one frame.

**What is checked and what is not.** The loop is checked in Node with a display the test drives, with stand-ins and with a real Engine and its clock. The [starter example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/starter/README.md) runs on it and is checked in headless Chromium with software WebGL2. WebGPU was not run.

## Use

```js
import { createBrowserFrameLoop } from '@egret/engine/web/loop';

const loop = createBrowserFrameLoop({
  engine, host,
  frame: { width: 480, height: 270, clearColor: 0x1b1f2a, clearAlpha: 1 },
  update(seconds) { hero.x += 120 * seconds; },
  onError(error) { console.error(error.code, error.cause); },
});
loop.start();
```

`loop.stop()` pauses it and `loop.start()` starts it again. `loop.dispose()` ends it. `loop.snapshot()` gives its state, the steps taken, the frames drawn and the frames skipped.

## What it does on each frame

1. **It moves the Engine's clock** with `engine.advanceTime`. Tweens and frame sequences run on that clock: without this call they stand still.
2. **It calls `update(seconds)`** with the seconds since the step before: 0 on the first frame.
3. **It draws** with `engine.renderSharedFrame(frame)`. `frame` may be a function that is called for each frame drawn.

## What it takes care of

A loop written by hand with `requestAnimationFrame` meets three things sooner or later. This one handles them.

| What happens | By hand | With the loop |
| --- | --- | --- |
| The tab was hidden for a minute | The next step is a minute long, and `engine.advanceTime` refuses it with `CLOCK_DELTA_LIMIT` | The step is `maxStepSeconds` long, 0.1 by default, and never more than the clock takes |
| The device draws slower than the display refreshes | The Host holds two unfinished frames and refuses a third; the Engine throws `FRAME_RENDER_FAILED`, whose cause is `WEBGL2_BACKPRESSURE` or `WEBGPU_BACKPRESSURE` | The frame is skipped and counted. The game still took its step |
| The loop was stopped and started again | The time spent stopped arrives as one step | The first step after a start is 0 |

To skip frames the loop reads `host.getStatus().pendingFrames`, so give it the Host the Engine was made with. A Host made with another `maxPendingFrames` needs the same number given to the loop. A frame that is refused for backpressure all the same, or because the device had no memory for it (a cause ending in `_OUT_OF_MEMORY`), is skipped and counted too, with or without a Host; the Engine has by then reported the refusal as a diagnostic. Any other refusal stops the loop.

## When something fails

A failure in `update` or in drawing stops the loop. Its state becomes `failed` and `snapshot().failure` holds the error. `onError` is told once; without it the error is thrown from the display's callback, where the page's console shows it. `start()` runs the loop again.

## Options

| Option | Meaning |
| --- | --- |
| `engine` | The Engine. Required |
| `frame` | What `renderSharedFrame` takes, or a function that gives it. Required |
| `host` | The Host, read to skip frames while it is busy |
| `maxPendingFrames` | How many unfinished frames the Host takes. Defaults to 2 |
| `update` | One step of the game, with the seconds since the step before |
| `maxStepSeconds` | The longest step. Defaults to 0.1 |
| `catchUpSeconds` | How much of a long frame is played back as several steps of at most `maxStepSeconds` before one draw. Defaults to 0: one step of the longest length |
| `frameRate` | The most frames a second, from 10 to 1000. See [Fewer frames a second](#fewer-frames-a-second). Without it, every frame of the display |
| `onError` | Told once of what stopped the loop |
| `requestFrame`, `cancelFrame` | The display's frame callback and its cancellation, for a test or another scheduler. `requestAnimationFrame` and `cancelAnimationFrame` by default |

## Fewer frames a second

A screen of 120 Hz asks for 120 frames a second. A phone that draws them all gets warmer and uses more of its battery, and for many games 30 are enough. Engine 7.5.0 and later take `frameRate`, the most frames a second:

```js
const loop = createBrowserFrameLoop({ engine, host, frame, update, frameRate: 30 });
loop.frameRate = 60; // at any time; undefined is no limit
```

- **It sets how often the game steps, not how fast it goes.** The next step is as long as the time that has passed, so tweens, timers and skeletons keep their pace. A callback of the display that is left out does nothing at all: the clock, `update`, `afterFrame` and `onFrameTiming` wait for the next one, and `snapshot()` does not count it.
- **Frames are spread evenly.** Each falls due one interval after the last, and the callback of the display nearest to that moment takes it. On 60 Hz, 30 is every other callback, also where callbacks come a millisecond or two early or late, and 45 is three of every four.
- **It is the most, not a promise.** The average does not go above the limit. A screen of 60 Hz gives all its frames to a limit of 60; one that is slightly faster, at 60.02 Hz, leaves out a frame about every 50 seconds. After a stall the loop goes on at its pace and does not draw the frames it missed; after a long stretch of frames too heavy for the limit, one or two come a little sooner.
- **The longest step still holds.** A `maxStepSeconds` shorter than the time between two frames slows the game, as 1/60 does at 30, unless `catchUpSeconds` splits the frame into several steps. The default of 0.1 is long enough for every limit, though only just for 10: where the frames of the display come unevenly, the game can go a per cent or two slower there.
- **It is a number from 10 to 1000.** Anything else is refused with `FRAME_LOOP_OPTIONS_INVALID`; `undefined` is no limit. The setting stays through `stop()` and `start()`.

Input does not wait for a frame: a press or a drag is handled as the browser gives it.

`tests/time/frame-loop.test.mjs` runs limits of 10, 30, 45, 50 and 60 for 40 seconds each on eight simulated displays from 59.94 to 144 Hz, with even callbacks, with times in whole milliseconds and with callbacks up to 2 ms early or late. For a real browser, build the workspace and run `node tests/web/play-frame-rate-browser.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute browser executable> [software|hardware]`: it counts a small game for three seconds at a time. On December 24, 2026, headless Edge 159 on macOS, at 60 Hz with SwiftShader WebGL2, drew 60.0 frames a second without a limit and at 60, and 30.0 at 30, 33.2 to 33.5 ms apart. A turn meant to take one second took one second each time. On the same day Edge 159 on Windows 11, in a window on a display of 240 Hz with an NVIDIA graphics card, drew 240.0 frames a second without a limit, 60.0 at 60 and 30.0 at 30. No display of 90, 120 or 144 Hz was measured, nor the heat and the battery of a phone.

## Limits

The loop takes one step for each frame the display shows, or for as many as `frameRate` allows, of the length that passed. With `catchUpSeconds` a frame longer than `maxStepSeconds` is given as several steps, so a device that draws at 8 frames a second still plays at full speed, up to that many seconds a frame; the rest of a longer gap is dropped. It has no fixed-rate step: physics that needs one divides the seconds it is given. It does not pause by itself when the page is hidden; the browser stops calling it, and the first step afterwards is the longest length.

### Presentation work and bounded render recovery

Use optional `beforeRender()` to prepare presentation-only data after `update`, `shouldRender` and the Host pending-frame check, just before capture. It is not run for a clean or pending-limit frame; the Host may still reject a provisionally admitted attempt. Do not advance gameplay, clocks or semantic animation events here.

Use optional synchronous `afterFrame()` for another independent presentation surface on the same browser callback: after primary submission, or a retained, backpressured or explicitly recoverable retry turn, and before requesting the next RAF. It runs once per valid display turn, not once per catch-up step. Stop, disposal, restart or a fatal failure before this point suppresses it. Exceptions from `afterFrame` stop the loop through its normal error path; it is not a diagnostic observer. It does not bypass Host admission, wait for GPU completion or promise actual display presentation. Keep gameplay updates before rendering.

By default errors still stop the loop. With `renderRetry: { maxConsecutive: 2, shouldRetry(error, consecutiveFailure) { ... } }` a game can explicitly accept specific render-call errors and try on a later display frame. The maximum is an integer from 1 through 8; only a successful render call or an explicit restart resets the streak. Time and updates are never replayed; errors in update, frame construction or preparation remain fatal. Returning false, throwing or exhausting the bound stops the loop. The configured snapshot adds `recoveredRenderFailures`, separate from Host-backpressure `skipped`. BrowserGame and Play forward both options; existing Engine diagnostics are still delivered. Use only for independently understood recoverable render failures.

## Opt-in callback timing

When `afterFrame` is configured, the sample also contains `afterFrameMs` (zero if not reached), separate from `renderMs`. This time is CPU callback wall duration; it does not include waiting for GPU presentation.

Pass `onFrameTiming(sample)` to `createBrowserFrameLoop` to observe one immutable sample per running browser callback. The per-loop `id` is monotonic; `rafTimestampMs` is the supplied animation-frame timestamp, and `callbackStartMs` / `callbackEndMs` use the browser's performance time origin. They can be compared with another loop in the same page without treating them as display presentation.

The CPU wall intervals `updateMs`, `decisionMs`, `hostCheckMs`, `prepareMs`, and `renderMs` describe clock plus update, the wanted-frame decision, the actual Host admission check, presentation preparation, and the render call. A phase not entered is zero. `pendingFrames` is present only if the existing admission check observed it; a retained frame makes no additional Host check. Outcomes are `retained`, `backpressure`, `rendered` (the render call returned, not GPU completion), `retry`, `interrupted`, or `failed`. Existing step, frame and skip counters are unchanged. Diagnostic callbacks run after the sample is measured: keep them short and synchronous, retain a bounded history, and do not await them. Synchronous observer exceptions do not affect the loop. With no observer, no per-callback timing sample is allocated.
