# Observing display tree changes in 7.6

English | [简体中文](../../Cns/docs/display-lifecycle-76.md)

Use `observeDisplay` from `@egret/engine/display` to watch the future changes of one live node. For example, start work on `addedToStage`, pause it on `removedFromStage` and release resources on `disposed`. A node can return to the stage after removal. Its cleanup owner stays the same.

## A small example

```ts
import { Sprite } from '@egret/engine';
import { observeDisplay, getDisplayLifecycleStats } from '@egret/engine/display';

const child = new Sprite();
const parent = new Sprite();
const log: string[] = [];
const stop = observeDisplay(child, {
  attached(event) { log.push(event.kind); },
  detached(event) { log.push(event.kind); },
  disposed(event) { log.push(event.kind); }
});
parent.addChild(child);
parent.removeChild(child);
child.dispose();
stop();
parent.dispose();
console.log(log, getDisplayLifecycleStats().pending);
```

This prints `attached`, `detached`, `disposed` and a pending count of zero in an isolated runtime. Neither sprite was on a stage. Register at least one synchronous handler. Pass an optional third argument `{ signal }` to cancel a group of subscriptions. Calling `stop()` repeatedly is safe.

## What changes and in which order

| Operation | Notifications |
| --- | --- |
| Attach an offstage subtree to a live stage | The root receives `attached`. Then `addedToStage` visits the root before its children in logical child order |
| Remove that subtree | `removedFromStage` visits children before their parent in logical child order. The root receives `detached` last |
| Move to another parent on the same stage with a single add | Only the direct child receives `detached` and then `attached` |
| Call remove and add separately | Two commits, including a real departure and return |
| Call `removeChildren()` | One commit. Observers see the empty parent and receive each subtree's departure in logical order |
| Commit prepared content or UI | Compare the old and proposed trees. The ticket has been consumed and the new state is visible when handlers run |
| Dispose a node, close a scope or close the Engine | Each destroyed node receives `disposed` once as its final event. A subtree owned elsewhere can leave intact |

Reordering siblings, changing depth, drawing a snapshot, reusing a cache and restoring the graphics device produce no structural notification. A failed validation, rejected cross-engine transfer, preview or cancelled ticket does not publish that change.

## Handling another change during a callback

Each event is frozen and contains `kind`, `node`, `oldParent`, `newParent`, `oldStage`, `newStage`, `reason` and `commit`. Absent parents and stages are `undefined`. A commit number groups the observed changes of one publication. The references describe that change, even if a previous observer has already edited the live tree. Events stay on the node and do not bubble.

Callbacks run in registration order after the outer operation releases its locks. Further edits take effect immediately and append their events after the current batch. New observers see only future commits. Cancellation skips even a queued callback. An exception produces a `DISPLAY_OBSERVER_FAILED` diagnostic on the associated Engine and leaves the change committed. Long chains yield to a microtask. The runtime refuses further edits with `DISPLAY_OBSERVER_LIMIT` if feedback persists. Fix the loop in the handler. Already committed notifications and disposal still run.

`getDisplayLifecycleStats()` returns a frozen snapshot for this runtime. `notifications` counts callback calls, `errors` counts failures, and `pending` and `queuePeak` count queued node events. A disposed node drops its subscriptions. For a long-lived detached node, cancel the subscription when the work ends. Without observers the runtime adds no tree walk, per-node queue or frame broadcast.

The [lifecycle tests](../../../tests/display/display-lifecycle-76.test.mjs) check ordering, ticket and UI commits, reentry and ownership. The examples and tests were prepared with AI assistance from the repository implementation. Release review is pending.
