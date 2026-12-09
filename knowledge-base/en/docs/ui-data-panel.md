# Committed UI data panels

English | [中文](../../Cns/docs/ui-data-panel.md)

M3.1 provides a resizable panel with variable-height rows, stable data keys and explicit preparation. The checks below cover the layout contract. The [editable catalogue](https://github.com/cnedwin/Egret_rebuild/tree/main/examples/text-editing) exercises late font and theme changes with a native text field inside the list.

## What the 50,000-row checks cover

| Question | How to reproduce the check |
| --- | --- |
| Does the original layout API still work? | The [linear layout cases](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/display/linear-layout.test.mjs) cover numeric placement and alignment. The input and API suites cover the 4,096-item boundary. Managed layout separately checks intrinsic sizes, min/max constraints and cycles. |
| Do drawing, picking and row placement agree? | The [virtual-list cases](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-virtual-list.test.mjs) compare row edges to a simple linear scan. The [panel example](https://github.com/cnedwin/Egret_rebuild/tree/main/examples/ui-data-panel) checks the displayed pixels and actual pointer hits on each shared backend. |
| What stays resident when the list scrolls? | The [lifecycle cases](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-lifecycle.test.mjs) scroll to the far end of 50,000 records, count realized rows and check retained rows on return. The semantic tree exposes the visible rows with their positions in the entire list. |
| What happens to the scroll anchor after an edit? | The [height-index cases](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-height-index-unit.test.mjs) check inserts, reorders, height changes and deletion of the anchor, including an empty list. A separate reference array supplies the expected offsets. |
| Can a delayed bind change a recycled row? | The lifecycle cases interrupt pending work, reuse keys, reenter during cleanup and dispose one root while another remains active. They check which binding receives each result and which owner releases it. |
| Does a static panel repeat layout or raster work? | [Layout counters](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-layout-unit.test.mjs) count measured leaves. [Theme](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-theme.test.mjs) and [editor-row](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-editor-row-integration.test.mjs) cases check paint-only changes and paragraph preparation. Physical frame time has its own measurement. |

The 25 legacy layout cases and 94 managed layout, lifecycle, theme, editor-row and semantics cases passed on the 7.0.3 source commit. These checks use logical geometry and work counters. [Source revision](https://github.com/cnedwin/Egret_rebuild/commit/a1d6bc6215ce1fd9af1e9361286525ae737ad347)

## Ownership and publication

The optional `@egret/engine/ui` entry provides `createUiRoot` and its TypeScript contracts. An authentic Engine and an open Scope own each root. The root mounts directly under the original Stage; existing siblings retain their order. Separate roots prepare independently. Existing manual display APIs and `planLinearLayout` retain their contracts.

The component tree admits leaves, rows, columns and one virtual list. Layout uses explicit/minimum/maximum dimensions, padding, gaps and cross-axis alignment. Leaves may measure synchronously or paint a solid fill through the existing graphics implementation. Fills use the familiar RGB integer and alpha representation. The root viewport is explicit; intrinsic stretch cycles, unknown properties and unsupported layout modes are rejected.

Call setters or `invalidate`, await `prepare()`, then call `commit(token)` outside frame capture and input delivery. Preparation constructs detached content and complete geometry. Until publication, the previous image, clip, row identities and hit regions remain authoritative. A root without a previous commit presents an empty, noninteractive placeholder.

A ready token belongs to one root and is single-use. An unchanged token performs no layout or binding work. A pending token indicates bounded row-window completion; explicitly prepare again instead of committing it. Superseded results never update current geometry. Failures before publication preserve the previous commit. Direct errors from input reconciliation or unbind after publication appear in `postCommitErrors`; Scope-owned cleanup failures continue through existing diagnostics.

Managed root, shell and row wrappers reject direct geometry, hit-region, reparenting and disposal writes. Update them through their owner. Custom row content remains owned by its binding Scope; a new content version replaces it. The logical Stage must have an identity transform at admission and publication. Ordinary Stage transform changes remain possible, but that interval is outside this qualified UI profile.

## Responsive ordinary trees and attachment

The original one-argument `root.setTree(tree)` keeps its strict identity/kind-set contract. Use `root.setTree(tree, { responsive: true })` to add, remove, reorder or change the kind of ordinary layout nodes (for example switching a column into a row at a width breakpoint). An already-declared virtual list may move, but its identity must remain exactly the one declared at root creation; adding, removing or replacing it is refused. Use a separate root when a virtual list itself must have a different lifetime. The existing node, depth, list, retention and geometry budgets still apply.

This is still a staged layout change: until a fresh ready token commits, the old content, scope registrations, hit regions and popup anchors stay committed. Reused leaf bindings keep identity and their registered controls where their source, revision, measured width, density and theme remain compatible. Removed/replaced leaves close their old scopes as part of successful publication. Superseded or failed preparation never attaches new content. Changing the source's prepare or attachment callback without advancing its revision is refused just as a changed preparer was before.

An ordinary `UiLeafContent` may supply a synchronous `onAttach(context)` alongside `prepare(context)`. The prepare callback must still return genuine detached content and its height. The attachment callback runs **after** successful publication and old binding cleanup, once for each newly committed binding (not for reused, superseded, or unchanged bindings). It receives the same owning Scope, cancellation signal, width, density and theme, plus the actual attached `content` and `committedRevision`. Register keyboard/pointer controls using this Scope; their registrations then end with the leaf. If the callback throws, its error is in `postCommitErrors`: the published revision has already committed, so this is not a transactional rollback. If a callback closes the root, later callbacks will not run. Do not try to start a second prepare/commit during the callback; stage any further intent and prepare it after this commit returns. Replaced input registrations do not implicitly transfer focus to a new authored target; restore focus explicitly where that is the screen's policy.

```js
const actionLeaf = {
  revision: 0,
  prepare(context) {
    const view = context.scope.use(new DisplayObjectContainer());
    view.hitArea = { x: 0, y: 0, width: context.width, height: 48 };
    view.touchEnabled = true;
    return { content: view, measuredHeight: 48 };
  },
  onAttach({ scope, content }) {
    scope.use(keyboard.registerTarget({ id: 'action', target: content }));
  }
};
root.setTree(nextLayout, { responsive: true });
const prepared = await root.prepare();
// For a pending list window, keep preparing until ready as usual.
if (prepared.status !== 'pending') root.commit(prepared);
```

The public SDK regression `tests/ui/ui-responsive-root.test.mjs` covers growing/shrinking/rearranging a tree, retaining compatible leaf focus, scope cleanup, callback replacement, stale/refused proposals, committed popup anchoring, post-commit errors and virtual-list identity boundaries. These are deterministic controlled-host tests, not a native display or accessibility-device claim.

## Data, preparation and recycling

A source supplies an immutable revision with unique string keys, content versions, estimated heights and values, plus a paired `bind`/`unbind`. A binding receives a genuine Scope, cancellation signal, key, generation, width and density. It returns detached, fully ready content and a measured height. It also receives `target`, the display object of its row: what a press on the row and a pointer over it reach once the row is committed, and the `target` of its pointer notifications. A control of the application may listen on it, so a row is [pointed at, held and activated](ui-controls.md#rows-of-a-managed-list) as a drawn button is. It belongs to the root: add nothing to it, and do not move or dispose it. A row that is bound again has another. Existing text and image owners remain responsible for raster preparation and resource leases; UI adds no asset manager.

A setter may accept a newer desired revision, finish retiring staged rows, then throw `UI_CLEANUP_FAILED` for directly observed cleanup failures. That error does not roll back accepted intent; the previously committed presentation remains unchanged. An interrupted preparation rejects `UI_STALE` with its cleanup causes.

The captured bind/unbind pair and receiver stay attached to each binding. Every entered bind receives exactly one unbind, including failure. Replacing the adapter or index-dependent painted data requires appropriate source and content-version changes. Reorder follows the stable key; a binding-time index is advisory.

The list preserves the top visible key and its within-row offset. If the key disappears, it selects the next surviving key in the previous order, then the nearest previous key. Explicit scroll intent overrides anchor preservation; final scroll is clamped once. A scroll to the offset the list is already at is no change while nothing else waits to be committed; said after a source replacement in the same turn it is an intent like any other, and holds the list at that offset instead of following the anchor. A table that is sorted again and should show its top therefore calls `setSource` and then `setScrollOffset(0)`. Height lookup and sparse point updates use a Fenwick index. Structural and width/density changes rebuild bounded numeric state in linear time; they are not logarithmic edits.

A finger, and a mouse where the application allows it, pans the list through a [scroll control](ui-controls.md#panning-the-content) whose pan target is `list.target`, the display object that holds the rows. A press on a row reaches it on its way to the stage, and it stays where it is while the rows scroll. The control's `onScroll` calls `setScrollOffset` and publishes the root; a tap on a row still activates the row. A released pan [glides on](ui-controls.md#gliding-after-a-pan), and each step of the glide is published through `onScroll` in the same way. The target belongs to the root: listen on it, and add nothing to it, move it or dispose it.

Only the live window has display objects. Noninteractive shells may be reused, but each binding gets a fresh interactive target. After a complete new revision is published, the existing pointer router reconciles retired targets. A held contact cannot become a contact on another data key. A detached target may receive no routed cancel; the existing contact observer and unbind provide terminal notification.

Required asynchronous work keeps the previous complete presentation visible. Cancellation promptly ends the public preparation promise; a provider that ignores cancellation still occupies the outstanding-call budget until it actually settles. This distinction prevents an unbounded queue without pretending native work has stopped.

## Input and retained rows

An optional genuine PointerInput from the same Engine supplies the existing events and capture operations. Row notifications carry the original event, committed key/index, binding generation and layout revision. UI layout changes do not change the host viewport revision. Same-Engine pointer observers and routed events, including the legacy mouse route, exclude concurrent UI publication.

An input switch requires the previous bridge to be closed or idle and the new bridge to be active and idle. It never cancels an unrelated contact to force adoption. The first profile keeps host logical Canvas dimensions fixed; resizing the internal panel is distinct from recreating the browser mapping.

Retention tokens reserve already realized rows for later focus/composition integration. Offscreen retained rows remain bound but are hidden and noninteractive. Delete or rebind of a retained row is refused until release. These ownership tokens do not establish keyboard focus or IME behavior.

## Bounds and evidence

| Limit | First profile |
| --- | --- |
| Logical records | 50,000 |
| Layout nodes / depth | 4,096 / 64 |
| Viewport / density | Up to 16,384 logical pixels per axis / 8 |
| Row height / total extent | 1–1,048,576 / at most 2^40 logical pixels |
| Resident shells | Default 128; configurable up to 2,048 |
| Overscan | Default 2 per side; up to 32 |
| Retained-only rows / tokens | Default 2, at most 8 rows / 16 tokens |
| Binding content | At most 32 display nodes, depth 8 |
| Range completion | At most eight explicit preparation rounds per intent |

Counters describe logical records, bindings, shells, measurements and outstanding calls. Numeric index bytes exclude JavaScript heap, GPU memory and caller-retained snapshots. Arbitrary adapter resource ownership cannot be inferred from object counts; unavailable demand/lease totals remain unavailable.

The integrated UI/input regression passed 158 tests with no failures, cancellations or skips. Real desktop verification on Windows 10.0.26300, Node 26.7.0, Playwright 1.62.1 and default headless Edge 155.0.4283.62 passed separately on WebGPU and WebGL2. Each backend checked 177 exact pixels, 35 actual mouse positions and ten raw-frame captures, including unchanged complete pixels during delayed replacement and byte-identical replay of the retained original frame. All 52 entered bindings received exactly one terminal callback; cache, scope, input, font and provider cleanup observations passed. These are functional and logical ownership observations, not physical reclamation or timing evidence.

`examples/ui-data-panel/verification-summary.json` is a public projection with the original receipt hash; it does not replace the retained raw evidence. Earlier example-capacity, missing-dimension and sandbox-launch failures are preserved separately. Protected CI and main delivery have separate outcomes. At the time of that first panel run, integrated layout, phone input and performance qualification were still pending. See the [M3 plan](m3-ui-text-input-plan.md) and `examples/ui-data-panel/README.md`.

## Managed virtual-row keyboard focus

A root may borrow an existing same-Engine keyboard channel through `keyboard: {input, idPrefix}`. It creates no native listeners and never closes the borrowed channel. The prefix is 1–48 UTF-16 units without NUL; the resulting `prefix + ':' + key` must fit the keyboard channel's 128-unit ID limit. Use distinct namespaces across panels and external targets. Invalid keys are refused before replacing the source. Registering a conflicting ID or exhausting channel capacity produces `UI_KEYBOARD_SYNC_FAILED` in `postCommitErrors`: that panel releases its own registrations and disables its keyboard association; unrelated targets remain owned by their callers. Recreate the panel with corrected configuration.

Only visible committed rows are registered. `root.list(id).focus(key, {reason, visible})` addresses a realized visible row; `focus(undefined)` clears this panel's focus only. `getFocus()` returns immutable `{key, focusVisible}`. IDs remain stable across reorder and same-key replacement. Traversal uses positive indices in committed visible order; existing keyboard rules determine ordering with other controls. Native Tab leaves the canvas at the traversal boundary. This profile does not navigate all 50,000 offscreen records. Row content receives existing typed keyboard events; the application owns activation and visible focus painting. Pointer callbacks may explicitly transfer focus with `reason: 'pointer'`.

`keyboard: {input, idPrefix, tabStop}` makes the rows one stop of the keyboard instead: `tabStop` is its index among the stops of the channel, 0 to 32,767, and anything else is refused with `UI_KEYBOARD_STOP_INVALID`. Tab then enters the list at the row that last held the focus, or at the first that shows, and leaves the list from there, as it enters and leaves a native list box. The other rows that show stay registered and are reached by the application with `focus(key)`, usually from the arrow keys. The stop follows the focus: to the row the application focuses, and at a commit to the row that holds the focus then. A stop that scrolls away goes to the first row that shows. Give the other controls of the screen explicit indices as well when the place of the list among them matters, because stops of index 0 are visited in the order they were registered, and rows are registered as they come into view.

Pending or failed preparation preserves the committed image, geometry, registrations and held keys. Before hiding, removing or replacing a focused target, the owner cancels held keys while the old target is still attached. Cancellation callbacks observe the old complete revision; if they mutate or close the UI, the obsolete proposal cannot commit. A successful same-key visible replacement restores logical focus and its visible flag after complete layout publication, without replaying held keys. A row leaving the viewport explicitly transfers focus to no target before recycling; there is no implicit hidden-row retention or scroll-to-focus. Existing manual retention limits are unchanged. Hidden/disabled content follows the existing channel eligibility and explicit `sync()` policy.

Root/Scope disposal removes only owned registrations before detachment. Keyboard registration retirement is idempotent even during owner shutdown or cancellation notification; it admits no new target and cannot redirect keys. The responsive UI and paragraph examples use native Tab/Shift+Tab, Enter/Space selection and a gold focus outline. Native editing/IME, modal controls, automatic offscreen traversal, assistive technology and real-phone qualification remain open. This first-party integration adds no third-party code or assets.

## Key-directed reveal

`list.reveal(key, {align})` stages navigation to a key in the current desired source; it returns synchronously without moving the committed display or changing focus. The optional erased `VirtualListRevealOptions` admits `nearest` (default), `start`, `center` and `end`. Alignment is against the list's authored inner viewport, not a larger root or ancestor clip. Start/end align the corresponding row edge; center aligns midpoints. Nearest leaves a fully visible short row or a tall row covering the viewport unchanged; otherwise it chooses the smaller absolute offset change (start wins a tie). All results clamp to the available extent. Tall rows, end clamping and ancestor clipping do not promise full visibility. Zero-sized list viewports remain invalid under the existing layout contract.

Explicit `prepare()` calls use the existing key map, prefix-height index and staged measurements to recompute alignment after each binding round. Unmeasured records retain their authored estimates; navigation does not measure all 50,000 records. A ready token has complete bindings for its final window; `pending` requires another explicit preparation, and the existing eight-round limit can reject unstable layouts. The operation introduces no hidden retained rows, second layout engine, animation, physics or automatic offscreen Tab traversal.

A later reveal supersedes the previous intent. `reveal(undefined)` cancels an uncommitted reveal and restores ordinary committed-anchor preservation; it does not undo an already published scroll or change focus. `setScrollOffset` supersedes a reveal even when its number equals the committed offset. An accepted source replacement cancels the reveal, including reorder or same-key content changes; a no-op same-source revision does not. Same-source tree resizing, viewport/density changes and height updates invalidate old tokens and recompute the current reveal. Successful publication consumes the intent. Preparation failure preserves the committed image and focus; retry explicitly or cancel the still-desired intent. Close cancels outstanding preparation and rejects later reveal calls before reading caller options.

Unknown keys throw `UI_UNKNOWN_KEY`; invalid keys/options throw `UI_VALUE_INVALID`. Only plain options with the optional `align` field are admitted; cancellation takes no options. Validation finishes before intent mutation. Getter reentry that changes or closes the root cannot overwrite the newer state. As with other setters, cleanup errors can follow accepted intent and do not roll it back. Held-key cancellation during commit still observes the old attached row; a callback that navigates, replaces the source or closes the root makes that candidate stale or closed before publication.

Focus remains a separate synchronous action. After a successful commit, check that the root is open, the committed revision still matches the desired revision, `postCommitErrors` is empty and the requested row is visible, then call the existing `focus(key, {visible: true})`. Application navigation can also keep its own intent identity across awaits. A stale/pending/closed result is not permission to focus. Missing/closed keyboard association or hidden/disabled row content retains its existing refusal; successful reveal alone does not grant keyboard eligibility. There is no queued focus request that could later steal focus.

The public fixture (`examples/ui-key-navigation/README.md`) and `examples/ui-key-navigation/verification-summary.json` record 14 navigation behavior cases, four exact unsuppressed type refusals and five checks on each default Edge WebGPU/WebGL2 backend, including raw literal pixels, native Space cancellation and Enter delivery. The focused combined regression run contains 30 passing cases. Full integrated checks, independent review and remote CI/delivery remain separate. This M3.1 increment remains within Issue #87 and the existing eleven work packages; native editing/IME, accessibility, physical-device and performance acceptance remain open.

The key-reveal browser record is reused after the parent repaired its optional Spine development dependency. Its original 470-input identity receipt remains tied to the originally reviewed source: 468 inputs, including all 160 executable JavaScript files, are unchanged; only the root package declaration and lock entry differ. Spine is absent from this UI browser closure. The public verification summary records both old and new declaration hashes; original inputs and raw results are preserved, and no new browser run is claimed.

Source admission treats the nine changed UI source, declaration and implementation identities as one exact revision. SpriteSheet, PNG and atlas-import checks retain their previous complete graphs and reject mixed or altered revisions. These source checks do not rerun or qualify browser behavior; the existing key-reveal browser evidence retains its original input identities.

Synthetic boundary fixtures preserve the same type-only `UiHeightView` import as the SDK source and declaration. Their complete healthy baseline precedes the existing scene and sequence refusal cases; they qualify import policy, not UI execution.
