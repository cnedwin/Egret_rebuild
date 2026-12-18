# Sequence controls and committed events

English | [中文](../../Cns/docs/sequence-controls.md)

This profile extends sequence animation within M2.2. It adds independently controlled instances over the existing immutable clips, shared texture leases and Engine clock. Complete Spine playback, animation replacement and the complete M2.2 milestone remain open. The bounded sequence implementation has behavioral and actual desktop browser results described below; these do not establish performance or phone qualification.

## Use and ownership

The optional `@egret/engine/animation` entry exports `createSequenceController` and its TypeScript contracts. Create a controller from an authentic Engine, its open Scope, a genuine Bitmap and SequenceClip, with `profile: 'egret.sequence-control/1'`. Existing `SequencePlayer.applyAt`, `Engine.createSequencePlayback` and root exports retain their contracts. The optional controller and numerical implementation are absent from the default entry's runtime dependency graph.

Each controller owns playback state and borrows its exact target binding. Creation is idle and does not alter the Bitmap. New and legacy playback profiles share target claims: one live claim per Bitmap and at most 256 combined claims per Engine. A historical stopped handle cannot release a later claim. Direct Bitmap writes and independent SequencePlayer instances remain possible; the shared claims govern the two cooperating playback profiles only.

One lazy coordinator uses the genuine Engine clock for at most 256 new controllers. Its internal Scope belongs to the Engine, independently of application Scopes. Closing one application's Scope cannot remove another controller's clock registration. The last live controller releases that registration and internal Scope. Scope cancellation and Engine shutdown revoke pending delivery before ordinary reverse cleanup.

Terminal cleanup releases the claim, player borrow, callback, markers, queue and active owner references. The Bitmap and texture remain application-owned. Terminal handles retain only inert status and sample data. Scope may retain historical adopted handles until it closes; logical release does not prove physical garbage collection.

## Playback and seek

Use `start()`, `pause()`, `resume()`, `setRate(rate)`, `seek(request)`, `stop()`, `dispose()` and `getStatus()`. Methods require their original receiver. Status and event envelopes are immutable snapshots.

- `start()` applies time zero once. A positive rate enters running; zero enters paused. There is no restart operation on an existing handle.
- Rate is finite from 0 through 16, default 1. Setting zero pauses after settling the old running interval. Setting a positive rate while paused does not resume implicitly; call `resume()` afterward. Resuming with rate zero is refused.
- `totalPlays` defaults to 1 and counts all plays. It accepts an integer from 1 through 1,000,000, or `'infinite'`. Finite completion shows the final frame of the final play and releases the controller's active borrows.
- `seek({timeSeconds})` silently replaces absolute sequence time, resets the clock baseline and emits no events, including when it completes. Backward silent seek is supported.
- `seek({timeSeconds, replayEvents: true})` allows forward movement only and emits occurrences after the previous time through the requested time. A request beyond a finite endpoint is refused rather than clamped.
- Stop and dispose are immediate and idempotent. Completion, stop and fault are terminal; create another controller to replay. Stop does not invent final markers or completion events.

Ordinary running controls settle any interval since the last observed genuine clock time. This preserves an interval that an earlier public clock callback prevented the coordinator from receiving. Paused time and background wall time are not inferred. The public GameClock's own first-error and maximum-delta behavior remain unchanged.

## Playing part of a clip

Engine 7.1.0 adds `range` to the controller options, so that one clip can hold several actions, such as an idle loop, a run and a jump, and a controller plays one of them. `range.start` is a frame index, from the moment that frame begins, or the id of one of the controller's `markers`; `range.end` is a frame index, taking in the whole of that frame, or a marker id. Either may be left out for the start or the end of the clip. `SequencePlayer.frameStartSeconds(clip, index)` gives the moment a frame begins, and `clip.frameCount` as the index gives the end of the last frame, for placing markers on frames.

```js
const run = createSequenceController(engine, scope, bitmap, clip, {
  profile: 'egret.sequence-control/1',
  totalPlays: 'infinite',
  markers: [{ id: 'step', timeSeconds: SequencePlayer.frameStartSeconds(clip, 6) }],
  range: { start: 4, end: 9 }
});
```

- One play runs from the start of the range to its end. `totalPlays` counts plays of the range, and plays loop inside it: the target never shows a frame outside it. Status `elapsedSeconds` and `seek({ timeSeconds })` measure the plays of the range, from 0 to `totalPlays` times its length; status `positionSeconds` and the sample are places in the clip.
- Only markers from the start to the end of the range, both included, are told. A marker at the start is told when the controller starts and at the start of each later play; a marker at the end is told at the end of each play, before the next play's start markers. An event's `positionSeconds` is the marker's own time in the clip, and its `timelineSeconds` the controller's time.
- Finite completion leaves the target on the last frame inside the range, the frame that holds the moment just before its end, and status `positionSeconds` at the end of the range. A range that ends with the clip completes on the clip's last frame, as without a range. A range of the whole clip behaves exactly as no range.
- A range must go forward: a frame index from 0 to `frameCount - 1`, a marker id the controller has, and a start before the end. Anything else fails `ANIMATION_OPTIONS_INVALID` before the Bitmap is claimed. One frame, `{ start: 2, end: 2 }`, is a range.
- A reset slot's RESET successor plays the range of the request's `playback`. A controller with a range is not carried over by `requestPreserving`, which refuses it with `SEQUENCE_RESET_PRESERVE_STATE`.

Controllers run on the Engine clock: its [time scale](game-clock-contract.md#time-scale) slows, holds and speeds them up with everything else, and a controller's rate multiplies it.

## Culling

Engine 7.1.0 adds culling to the controllers, off unless asked for, for crowds of sequences and loops beyond the play area whose frames need not change while nobody can see them. A culled clock tick moves the controller's time on, tells its markers and its completion at the same ticks and times as ever, and leaves the bitmap's frame as it was:

```js
import { createSequenceController, createSequenceCullView } from '@egret/engine/animation';

const screen = createSequenceCullView({ x: 0, y: 0, width: 640, height: 360 }, 32);
const flags = bitmaps.map(bitmap =>
  createSequenceController(engine, scope, bitmap, clip, {
    profile: 'egret.sequence-control/1',
    totalPlays: 'infinite',
    markers: [{ id: 'flap', timeSeconds: 0.5 }],
    cull: screen
  })
);
screen.set({ x: 0, y: 0, width: 960, height: 540 }, 32);   // after a resize: every flag judges against it
screen.set(undefined);                                       // culls nothing until set again
```

`createSequenceCullView(view?, margin = 0)` makes a view: `view` is a rectangle of the stage in stage units, normally the area the host draws, `{ x: 0, y: 0, width, height }` of the frame, and `margin` widens it on every side; the Stage has no size of its own to judge by. Many controllers may share one view. `set(view?, margin = 0)` changes it, and each controller that uses it judges against the new one from its next tick; undefined makes it cull nothing. `view` and `margin` read it back, the rectangle as a frozen copy. The `cull` option takes such a view and nothing else.

At each clock tick that would change the frame, a culling controller asks whether its bitmap can be seen. It cannot when:

- the bitmap, or a container above it, has `visible` false;
- the bitmap is not on a Stage; or
- its bounds (`getBounds()`), carried to the stage through every transform above it with `localToGlobal`, miss the widened view. A bitmap that touches the edge of the view, or that is partly in it, can be seen. A `Camera2D` places the world container, so a camera that looks away is taken into account without being named.

A tick that finds the bitmap out of view commits the controller's time, position, play and events as usual and does not apply the frame; status `culled` is then true, and `lastSample` stays the sample the bitmap shows. The first tick that finds the bitmap in view again shows the frame of the place reached, so it is in the right place the moment it can be seen. A completion always shows the frame it ends on, seen or not. A command made outside a tick, such as `seek`, `pause` or `setRate`, applies the frame of its place as before; a queued command does so at the first tick that finds the bitmap in view. A tick that has no frame to change, as while paused, is not culled.

The judgement uses the bitmap's frame as it was last shown, the same as the [culling of a Spine display](spine-follow-and-cull.md#culling); frames of different sizes are judged by the one left on screen, so widen the margin by the difference if it matters. The test walks once up to the stage and maps four corners per tick. A bitmap that cannot be measured counts as seen, so its next update runs and reports what is wrong with it.

A view must be an object of own data fields `x`, `y`, `width` and `height`, finite, with a positive width and height and every value within ±10⁹; `margin` is from 0 to 10⁹. Anything else, a getter included, fails `ANIMATION_OPTIONS_INVALID` and leaves a view as it was; so does a `cull` option that is not a view made by `createSequenceCullView`, before the bitmap is claimed. A reset slot's RESET successor culls against the view of the request's `playback`; `requestPreserving` does not carry a view over. [`Engine.createSequencePlayback`](sequence-playback-contract.md) keeps its contract and does not cull.

`tests/animation/sequence-cull.test.mjs`, 8 cases, checks culling on a genuine Engine in Node 26.7.0 through the built public entries: a culled controller tells the same markers and completion at the same ticks and times as a twin in view while its frame waits; each condition of being seen, a container moved as a camera moves, margins and edges; one view shared by three controllers and set again; culling off by default; commands; refused views and options; a RESET successor; and a strict TypeScript consumer. The frame a bitmap shows is read from its crop. Pixels in a browser and any measured saving of time were not checked.

## Events and callback ordering

Markers are separately authored controller metadata; they do not change the `egret.sequence/1` content format. Each marker has a unique ASCII ID matching `[A-Za-z][A-Za-z0-9_.-]{0,63}` and a finite time from zero through clip duration. At most 64 markers are retained. Equal-time markers preserve authored order and report their original index.

Start emits initial zero markers once. Ordinary movement emits occurrences in `(oldTime, newTime]`. At a shared cycle boundary, end markers from the ending play precede zero markers from the next play. At final finite completion, omit the nonexistent next play's zero markers and append one completion event. A silent seek consumes its destination boundary; a later advance cannot repeat that boundary's events.

The coordinator first prepares and commits all eligible controllers in creation order, then dispatches their committed event batches in that order. An invalid binding or listener on one new-profile controller does not stop unrelated new-profile controllers. This isolation does not suppress an error from an earlier unrelated public or legacy clock callback.

During any genuine clock callback or this profile's event/diagnostic delivery, ordinary controls enter a bounded queue. They become eligible strictly after the current clock tick. At that boundary, settle the old running interval first, then apply queued commands in order, publishing one final target sample. A queued pause therefore takes effect at the next boundary; use stop/dispose for immediate cancellation. Argument-getter reentry is refused rather than treated as a callback command. A listener of a direct command can advance the clock during that command's delivery; the tick this causes commits nothing for these controllers, and the next tick settles the interval. A batch is therefore delivered whole and in order, and a stop during it still revokes its remaining events.

Outside delivery, ordinary controls are synchronous. They cannot overtake queued commands: only a silent seek may replace that pending intent, with an `ANIMATION_COMMANDS_REPLACED` diagnostic. Stop/dispose discard pending work immediately. If normal advancement completes before queued controls, completion wins and reports `ANIMATION_TERMINAL_COMMAND`; the handle is never revived.

The listener must return `undefined`. Throws and other returns do not roll back committed pixels, time or delivered events. Remaining events continue unless disposal or cancellation revokes them. Rejected asynchronous returns are observed without awaiting. Diagnostic callbacks run after commitment under the same delivery guard; the first callback failure is reported once per affected controller boundary.

## Numeric and work limits

For duration D, the length of the clip or of its range, cycle boundaries are the binary64 values `B(k) = k * D`. Bounded integer searches select the cycle and count marker occurrences. Exact computed boundaries map to local zero, except finite completion, which maps to the final play at local D. The profile never uses raw remainder or division as the cycle authority; it does not change the original loop sampler.

For example, with D = 0.2, time 1 is B(5) and selects play 5 at local zero. Literal 0.6 is less than B(3) = 0.6000000000000001 and remains inside play 2. There is no epsilon snapping. Unrepresentable interior positions or marker occurrences refuse before publication. Positive subnormal durations remain valid for representable admitted requests; a request beyond the cycle bound of one transition is refused before event expansion. The bound applies to each transition, not to the whole run: an infinite loop keeps counting its cycles in `playIndex` while it advances fewer than 1,000,000 cycles at a time, and a silent seek back to an earlier time is always within it.

| Bound | Value |
| --- | --- |
| New controllers / combined target claims per Engine | 256 / 256 |
| Markers / copied ID bytes per controller | 64 / 4,096 |
| Rate | Finite 0–16 |
| Finite total plays | 1–1,000,000 |
| Clip duration and elapsed sequence time | Positive duration and nonnegative time, each at most 2 ** 32 seconds |
| Cycles one transition advances | Fewer than 1,000,000 |
| Cycle index of an infinite loop | Less than 2 ** 53 |
| Queued scalar commands per controller | 16 |
| Events per whole transition, including completion | 1,024 |
| Controllers / events per coordinator boundary | 256 / 262,144 |

Finite total duration must be positive, representable and within the time bound. Preflight safe event-sequence arithmetic even when no listener exists. Event counts are checked before allocation or target writes. The extreme admitted compound transition can perform 43,520 marker-search and 340 cycle-search iterations per controller, or 11,228,160 combined iterations across 256 controllers. On an infinite loop that has left its first cycle, each marker adds one boundary check to each planned interval, and a silent seek back to an earlier cycle searches the cycles before the current one in at most 53 iterations; there the extremes are 44,608 marker-search and 868 cycle-search iterations per controller, or 11,506,688 combined iterations across 256 controllers. These are finite work limits, not measured performance guarantees.

## Failure and publication

Pure planning stages the whole elapsed interval plus eligible commands. A successful transition writes the target once, then publishes status and its event batch. Prevalidation refusal changes neither the previous live presentation nor committed time/events; pending commands remain available for explicit recovery or replacement. A controller that has not started has no such replacement: a refused boundary of its queue is reported once with `ANIMATION_COMMAND_INVALID`, the commands of that boundary are dropped, and the controller stays idle and can still be started; commands queued for a later boundary keep it. The latest issue may change.

A refused clock interval is not consumed in parts: each later tick plans the whole, longer interval again and is refused again with a diagnostic, and `pause()` and `setRate()`, which settle that interval first, are refused with it. To recover from `ANIMATION_TIME_LIMIT` or `ANIMATION_EVENT_LIMIT`, seek silently, for example to the current `elapsedSeconds`, which keeps the place and resets the clock baseline, or stop the controller.

An invalid borrowed binding is terminal `faulted` with `ANIMATION_BINDING_INVALID`. An unexpected target apply failure is terminal `faulted` with `ANIMATION_APPLY_FAILED`. Neither publishes the failed transition's events or new controller time. Cleanup attempts all remaining releases and records its own failure separately. A retained sample does not restore a released texture, disposed Bitmap or externally replaced binding; those failures do not promise renderable old pixels. Previously captured immutable render frames retain their separate rendering contract.

## Verification and scope

The behavioral reference uses an original four-color shared atlas and two independently controlled instances. The acceptance matrix covers literal frame/time/event order, canonical non-binary duration boundaries, rate/pause/seek, old/new target claims, limits, cancellation, callback ordering and failure isolation. Actual WebGPU and WebGL2 checks additionally compare pixels, clipping and retained-frame replay without advancing playback. Current execution and result evidence must establish each claim before acceptance.

The [runnable example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/sequence-controls/README.md) builds its original PNG/atlas/sequence inputs through the real content pipeline. The [saved result summary](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/sequence-controls/verification-summary.json) records Node 26.7.0, default headless Edge 155.0.4283.62 and Playwright 1.62.1 on Windows. WebGPU and WebGL2 each passed 15 fixed checks and 185 exact pixel comparisons across 11 scheduled transitions, with complete event records, decimal-boundary controls, failure isolation and a 96,000-byte retained-frame comparison. The collection retained 40 original RGBA and 28 PNG artifacts, frozen identities for 677 actual inputs, and successful source/snapshot integrity and cleanup observations. After controller retirement, all 256 public clock subscription slots were available and the 257th refused; all five owned leases were released. These are observed logical lifecycle and finite browser results, not physical memory or speed measurements.

This profile provides sequence controls. It does not qualify complete Spine, a universal animation scheduler, physical memory behavior, native phone input or frame-time targets. M1.2 full-dirty 10.3 ms against 8 ms remains open. See the [M2 plan](m2-spine-content-plan.md), [original playback contract](sequence-playback-contract.md), [clock contract](game-clock-contract.md) and [content build contract](content-build-pipeline.md).
