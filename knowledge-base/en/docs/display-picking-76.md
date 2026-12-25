# Control 2D draw order and clicks on transparent pixels

English | [简体中文](../../Cns/docs/display-picking-76.md)

In 7.6, opt in to sorting and pixel picking through `@egret/engine/display`. Suppose `panel` is a container on the stage, its children have depth zero and `button` is one of them, a `Bitmap` with a resident RGBA texture. This example brings the button to the front and lets it receive clicks where the source alpha is at least 128.

```ts
import {
  setSortableChildren, setZIndex, getDrawOrder, getDrawOrderStatus,
  enablePixelHit, createPixelHitMask
} from '@egret/engine/display'

setSortableChildren(panel, true)
setZIndex(button, 1)
button.touchEnabled = true
const picking = enablePixelHit(button, { threshold: 128 })

const order = getDrawOrder(panel)
const stats = getDrawOrderStatus(panel)
```

## Keep drawing and picking in the same order

- Sorting is off by default. Enable it to draw direct children in ascending depth order. Ties follow the current logical indices, lowest first. A pick searches from the front even before the next frame. An active pointer keeps its captured route.
- `getZIndex(node)` defaults to 0. `setZIndex` takes a finite number, including a negative number. NaN and infinities raise `DISPLAY_VALUE_INVALID` and leave the old value intact. Depth compares siblings only. Changing the logical index breaks ties.
- `getChildAt`, `getChildIndex`, layout and disposal still use logical order. Call `setSortableChildren(panel, false)` to restore it for drawing immediately. The children keep their depth values. Depth changes cause no [stage notifications](display-lifecycle-76.md). These functions add no properties to the display object prototype.
- Ordinary frames, [offscreen pictures and caches](display-textures-76.md), subtree previews and picks share a sorted index. A relevant depth change invalidates an outstanding preview ticket. Batch writes before the first read to update only the affected parent's index once. Writing the same value has no effect.
- `getDrawOrder` returns a frozen back-to-front snapshot. Each call copies the list, so use it for inspection. `getDrawOrderStatus` reports cumulative `sorts` and `sortedChildren` since sorting was enabled. An already ordered list needs no sort. Reading the counters does not sort.

## Choose the source for picking

The existing rectangle and geometry rules apply by default. An explicit `hitArea` takes priority even when empty. Stage membership, visibility, `touchEnabled`, `touchChildren`, clipping and the budget for the entire tree still apply. Children are tested before their parent. For a control using one local mask on its parent, set the parent's `touchChildren = false` as well.

- A resident RGBA image costs one source pixel sample. The threshold is an integer from 1 to 255, default 1. Equality is a hit. Writable texture edits apply in the same frame. Only source alpha counts. Ancestor opacity, linear filtering and a glow around the control do not change it.
- The engine first transforms the point to local coordinates and maps trim, atlas rotation and `sourceRect` back to a source texel. Left and top edges are inclusive, right and bottom exclusive. Coordinates round down. Trimmed margins and transparent pixels let the pick continue behind the object.
- Compressed pages, images decoded on demand and GPU-only results need a prepared mask. Use the full page's pixel dimensions for an atlas. Frames on that page can share a mask. For a render texture's `display`, wait for the first successful draw and match the result's pixel dimensions. A regular container uses a local mask starting at (0, 0), with one bit per unit.
- A pick never decodes, copies a page or reads back from the GPU. A cache changes drawing only. Input still walks the live tree. Prepare masks at load time, outside input callbacks.

## Make and update a mask

Each bit records whether a pixel meets a fixed threshold. Pack pixels in rows from the top left, low bit first, without padding between rows. This 3 × 3 map admits only (0, 1) and (2, 2). Here `icon` is an interactive container or a bitmap using a page of that size.

```ts
const mask = createPixelHitMask({
  width: 3, height: 3, threshold: 128,
  bits: Uint8Array.of(0b00001000, 0b00000001)
})
const binding = enablePixelHit(icon, { mask })
```

`createPixelHitMask` copies the input and returns an immutable `PixelHitMask`. Width and height are integers from 1 to 4096. Supply exactly `Math.ceil(width * height / 8)` bytes. A 1024 × 1024 mask takes 128 KiB, reported as `mask.byteLength`. The binding defaults to the mask's threshold. Changing it requires a matching mask.

| Diagnostic | What to do |
| --- | --- |
| `HIT_TEST_THRESHOLD_INVALID` or `HIT_TEST_MASK_INVALID` | Check the threshold, dimensions and byte count. Use a mask from the factory and match its threshold |
| `HIT_TEST_PIXEL_UNAVAILABLE` while binding | Prepare a valid source, a ready render result and a matching mask where needed. A failed replacement leaves the previous binding intact |
| `binding.state` becomes `unavailable` | Read `binding.reason`. Check the content for `missing-source`, the lease for `invalid-lease`, the need for a mask for `mask-required`, its dimensions for `mask-size` and the page identity or revision for `stale-mask` |
| `disposed` | The node was disposed, the binding was replaced or you called `binding.dispose()`. Disposing an old binding again leaves any replacement intact |

Reuse the same mask when changing frames within a page. Bind a matching mask after replacing a page, writing to it or updating a render result. Unavailable candidates are skipped. Block any sensitive controls behind them while preparing the replacement. Disposing the current binding on a live node restores its previous picking rules.

## Check mask memory

Call `getPixelHitStats(engine.stage)` from `@egret/engine/display` for a frozen `PixelHitStats` snapshot. For reliable counts, call `scope.use(node)` before binding. Nodes without a scope at bind time are excluded because they may be collected without a disposal event. Rebind after taking ownership to include them.

- `active` counts managed bindings, including detached and temporarily unavailable nodes. Replacement, explicit disposal and node termination retire the previous binding immediately.
- `bytes` counts each distinct mask object once per engine. Two identical but separately created masks count twice. Sampling resident alpha directly adds no mask bytes.
- `invalidations` counts transitions from ready to unavailable observed by a pick or a binding status read. A repeated failure adds nothing until the source is observed ready again. Reading the counters neither probes sources nor walks the tree.

After building the repository, run `node --test tests/display/display-picking-76.test.mjs` to check order, atlas coordinates, transparent pixels and pointer capture.
