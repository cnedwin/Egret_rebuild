# Multi-contact scene input

English | [简体中文](../../Cns/docs/multi-pointer-input.md)

M3.3 first implementation slice. The parent work package also owns focus, keyboard and native text editing; those capabilities are not supplied by this slice. Physical Android/iPhone acceptance remains OPEN.

## Public use

Use `createPointerInput` from `@egret/engine/input` for an application-supplied logical input stream, or `createBrowserPointerInput` from `@egret/engine/web/pointer` for the qualified browser Canvas profile. Both require a successfully started genuine Engine, one of its open Scopes and fixed positive logical width/height. Neither default Engine nor the old `@egret/engine/web/input` entry gains a new export. MI1 mouse/button semantics remain unchanged.

The browser factory obtains the authentic Engine surface through a private assembly binding. Do not install MI1 and the new bridge on the same surface. The runtime's optional `@egret/runtime/input` entry supplies the DOM-free state machine; ordinary game code uses the Engine entry, which retains Stage/Scope authority.

The two-region example (`examples/multi-pointer/index.html` in the repository) uses authored hit areas and simultaneous independent contacts. It is an input fixture, not a reusable joystick or a gesture recognizer.

## Taps, and what is hit

`input.events.tap` is dispatched after an `end` when the contact ends on the target it began on, no more than 12 stage units from where it began. It bubbles like the other pointer events. A contact that was cancelled, or that ended on another target, gives no tap.

```js
button.touchEnabled = true;
button.on(input.events.tap, () => start());
```

A display object with `touchEnabled` is a target where it is hit. With a `hitArea` that is the rectangle; without one it is what the object itself draws: a triangle of its shapes, one of its filled rectangles, or its bitmap's rectangle. So a drawn button needs no `hitArea`, a circle is not hit in the corners of its bounds, and an object that draws nothing is not hit. Earlier, an object without a `hitArea` was never hit.

## Sessions and routing

Each accepted down returns an opaque immutable session, with a bridge generation, monotonically increasing contact ID and the reported host pointer ID/type. Pointer IDs may be reused after termination; an older session cannot update a newer one. Mouse, touch and pen are admitted without filtering secondary fingers. Capacity defaults to 10 and accepts an explicit integer from 5 to 32. Overflow raises `POINTER_INPUT_CAPACITY` without replacing active contacts; the browser reports it and continues their input.

A session keeps the host pointer ID, including its sign, through native capture, release and cancellation. Browser pointer IDs use signed 32-bit integers. The value `-1` is reserved for events generated without a pointing device. An application-supplied logical stream may also use nonnegative safe integers above the browser range. [W3C Pointer Events](https://www.w3.org/TR/pointerevents3/#dom-pointerevent-pointerid)

Every immutable contact snapshot carries its session, sequence, observation timestamp, logical coordinates, buttons and viewport revision. Pressure and contact size are optional reported values, not physical precision claims. Coordinates must be finite; timestamps must be nonnegative and nondecreasing for accepted observations; buttons are integers from 0 to 65535, pressure is 0–1 and size is nonnegative. Invalid samples do not partially mutate contacts. Unknown or stale sessions return false before reading an update.

Down picks current committed scene geometry with the existing explicit hit-area and clip rules. An empty pick still admits a session for the global observer. A hit target receives implicit logical capture; explicit capture/release is per contact. Released contacts pick their current point, while the initial owner's eligibility remains required. A released contact, like one that began on nothing, is not owned by a target it passes over: that target may hide, disable or remove itself, even inside its own listener, and the contact goes on to whatever is under it next. A cancel names the target a released contact was last over only while that target is still eligible. Capture is independent of native browser capture and keyboard focus. Reparenting uses the current genuine route; removal, hiding, disabling or suppressed ancestor children cancel ownership. Call `sync()` after a committed scene/UI mutation; delivery also reconciles ownership before and after callbacks.

The `onContact` observer runs synchronously before a target route and receives begin/move/end/cancel. It receives terminal cleanup even after a target is detached or disposed. Target events use existing capture/target/bubble dispatch, with contact data in `event.payload`; cancel also has `reason`. Cancelling or closing during the observer cannot produce a later begin/move on the target. Terminal state is removed before callbacks, so loss-of-capture after up cannot terminate twice. The raw input layer does not synthesize click, tap or gameplay activation.

Reentrant begin/move/end is refused; capture/release and cancellation are permitted during callbacks. An observer or routed-event failure closes the input, cancels remaining contacts and preserves the initiating failure plus cleanup errors. Other Engine subsystems are not closed. Consumers must handle cancel as release of held game actions. No mutable contact scratch objects are retained in public events.

A pick is a query of the scene, not a callback that failed. When it refuses, as `HIT_TEST_TREE_LIMIT` does on a stage of more nodes than `maxNodes`, only that sample is refused and nothing else changes: a down admits no session, and a move or an end of a contact that is not captured cancels that one contact with reason `error`. The error is still `POINTER_INPUT_CALLBACK_FAILED` with the refusal as its `cause`, but the input stays `active`, the other contacts go on, and a captured contact, which does not pick, is not affected. An omitted `maxNodes` admits every stage a frame can draw; an explicit value keeps its meaning. A failure of the eligibility check, of the observer or of a routed listener still closes the input.

Listeners added later with `observe` are told of every contact and own nothing. One that throws closes nothing: the page is told with `reportError`, where there is one, and the other listeners and the input go on.

The cost of a pick follows the size of the stage: a pick admits the whole current stage first, hidden nodes included, so `maxNodes` bounds the work of one sample. The default is 65,536 nodes, the most a frame can draw. The median time of one pick on a stage whose every node is visible and touchable, measured through the public SDK under Node 26.7.0 on an Apple M4 Pro in December 2026, was about 13 ms for 4,096 nodes, about 55 ms for 16,384 and about 228 ms for 65,536 (about 3.5 microseconds per node). Times on phones and slower machines will be longer; they were not measured. A game that picks on every movement, with a stage near the default, should lower the budget: pass `maxNodes` to `createPointerInput` and `createBrowserPointerInput` so that an oversized stage is refused at once, and `inputMaxNodes` (from 1 to 65,536, default 65,536) to `BrowserGame`, which hands it to its pointer and hover input.

## Mapping, interruption and ownership

A viewport revision change cancels all current sessions under the old revision before publishing the new mapping. A new down is required afterward. `setInteractive(false)` suspends admission and cancels active contacts; `setInteractive(true)` does not replay input. Applications connect device readiness to this switch: WebGL context loss suspends the browser bridge, and the application resumes only after the rendering host is ready. A browser game does this itself: it gives up the host's suspension once it has drawn the first frame on the restored context. WebGPU and other hosts must wire their actual loss/readiness notifications explicitly.

A suspension has a holder: the application, through `setInteractive(false)`; the rendering host, after a lost WebGL context; or the page, while the browser adapter cannot map it. `state` reads `suspended` while any holder remains. `setInteractive(true)` gives up the application's and the host's suspension, so the resume after a lost context works as before, but it does not resume a page that cannot be mapped, and a page that can be mapped again does not resume an application's own suspension.

The browser profile requires a connected same-realm Canvas, ordinary ancestors that are at most moved and scaled by positive amounts (centring with `transform: translate(-50%, -50%)` is accepted; rotation, skew, mirroring and perspective are refused, except the quarter turn that the engine gives a canvas for [`orientation`](screen-fit.md#a-game-made-for-one-orientation)), normal zoom, zero Canvas border/padding and object-fit fill. Creation refuses a page outside this profile with `POINTER_INPUT_SURFACE_INVALID`, and its message ends with the rule that was broken. Positive CSS bounds map once to logical coordinates; DPR affects rendering, not input. Resize, scroll, orientation and visual-viewport changes cancel contacts before using the new mapping. Once the input is open, a page that cannot be mapped is a state, not a failure: when the canvas has no box (it or an element around it is hidden, or it is not laid out), is taken out of the document, or comes under CSS outside the profile, the adapter cancels the contacts with `viewport`, suspends the input for the page and keeps its listeners and `touch-action`. CSS outside the profile is reported once, as `POINTER_INPUT_HOST_FAILED` with the refusal as `cause`; a canvas that is merely not shown is not reported. The next down, resize, scroll, orientation or visual-viewport change measures the page again; when it can be mapped, the suspension ends, the viewport revision is raised and the down is admitted. The adapter applies `touch-action: none` only to its Canvas before contact begins and restores the prior inline declaration on cleanup. It listens only to Pointer Events, avoiding a second compatibility-mouse activation path.

The adapter passes each native event to the logical input through one helper. When that call refuses the event, as a pointer too many or a pick over the node budget does, the adapter reports the refusal through the Engine's diagnostics as `POINTER_INPUT_HOST_FAILED` with the refusal as `cause`, and keeps listening. An event whose coordinates, buttons, pressure or size are not finite is dropped and reported the same way. A native up always ends its contact: when its sample is refused, the contact is cancelled with `error`. Timestamps are passed on through a clock that never steps back, so the events of two pointers that arrive out of order do not refuse each other. Only a closed logical input, or a failure of the adapter's own native work, such as a listener or a pointer capture that cannot be set, removes the listeners and reports the failure.

While this Canvas owns browser Pointer Lock, mouse contacts remain logical owners and are routed to the existing window move/up listeners without calling native `setPointerCapture`. A change into or out of that lock cancels only current mouse contacts as `lostcapture`; independent touch and pen contacts retain their usual native capture lifecycle.

Window blur, hidden documents, pagehide, pointercancel and loss of an active native capture clear contacts. Scope disposal and Engine close retire the bridge and its listeners; Engine close starts this cleanup before awaiting host completion. Reconnection requires fresh downs. Native editing focus changes do not count as window-focus loss. Hover and wheel have their own optional entries and [guide](pointer-hover.md), and share the canvas with this bridge. Mini-game/native adapters and browser keyboard/IME integration retain their separate M3.3 qualification rows.

## Evidence and remaining acceptance

Focused tests cover runtime schedules, genuine Engine routing/lifetimes and controlled browser ports. Controlled browser tests do not establish WebIDL/native capture or physical touch. Actual desktop browser collection must report its browser/version, source identities, injected versus physical events, cleanup and results separately. A successful build or CI is not device or performance acceptance.

The focused regression passes 176 tests: 41 runtime, 13 Engine, 24 controlled browser and 98 existing mouse/button cases. The raw desktop receipt (`examples/multi-pointer/browser-verification.json` in the repository) records Windows x64, Node 26.7.0, Playwright 1.62.1 and headless Edge 155.0.4283.62 without extra flags. Ten checks pass plus one partial-release observation; all 91 served files and 105 source/tool/configuration rows match their frozen bytes, with successful context/browser/server cleanup. Native capture, outside movement, two independent contacts, five injected contacts, cancellation, resize mapping, Engine close and authored region pixels have a separate desktop evidence scope. Injected events do not establish physical fingers or phone qualification.

Earlier collection attempts failed on partial-release assumptions; those failures remain separate from the corrected run. This Edge build removes the supplied contact IDs for nonempty CDP touchEnd; the collector records that version restriction. A runner attempt also stopped before browser launch because the native TypeScript package lacks the older AST API. The final runner uses the existing bounded literal reader; tooling failures are not product passes.

To reproduce after a complete pinned build, use an installed Playwright module, 1.62.1 or newer within 1.x, and local Microsoft Edge. The output parent must exist; output must be a new absolute directory outside the checkout:

~~~text
node tools/verify-multi-pointer.mjs --playwright <absolute-playwright-module-directory> --output <new-absolute-output-directory>
~~~

The collector freezes its served dependency closure before launch, saves raw results and a screenshot, and fails on assertion, cleanup or snapshot drift. A different browser version is a new observation. Full repository gates, CI and protected integration are separate from this receipt. Existing source/type checks admit only the exact reviewed optional package entries and private close-port revision; historical source inventories and compiler observations remain intact.

Android Chrome/iPhone Safari, real pen, mobile keyboard/IME, gesture arbitration, full controls and X-MTouch/1 remain OPEN. M1.2's existing full-dirty 10.3 ms result against the 8 ms target remains OPEN. This input implementation does not change those results or claim an input latency budget.

The implementation is original Apache-2.0 Egret code, authored with AI assistance and subject to independent review. Browser semantics were checked against [W3C Pointer Events Level 3](https://www.w3.org/TR/pointerevents3/); no upstream implementation code is copied. No new runtime dependency is added.
