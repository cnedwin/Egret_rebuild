# @egret/engine

English | [简体中文](README.zh-CN.md)

For a browser game, start with `play` from `@egret/engine/play` or `play3d` from `@egret/engine/webgl2/world3d`. Use the DOM-free root entry for direct resource and display lifecycle control and import graphics hosts separately.

Read `llms.txt` in the installed package. From the game root run `node node_modules/@egret/engine/tools/guide-cli.mjs --card first-playable-world` for offline guidance. Replace the arguments with `init` to add local instructions to an existing game. Existing instructions are preserved.

The engineering previews below are historical. Check the installed `package.json` for the current version.

## Engineering preview 0.56.0 — recoverable Bitmap resource replacement

`Engine.createBitmapResourceSlot(scope, bitmap)` adds explicit asynchronous replacement for one persistent Bitmap through the existing `@egret/engine` root. The only added root names are the erased `BitmapResourceSlot` and `BitmapResourceSlotState` types; this increment adds no runtime export value, public subpath or dependency and retains the Host protocol. The initial binding remains borrowed; the slot owns only fresh replacement leases. Pending, failed and cancelled requests retain the prior usable binding, and only the latest accepted intent may commit. Cancellation and supersession reject the affected Promise; callers follow the specification for validation, conflict, lifetime and cleanup errors.

Read the [specification](../../knowledge-base/en/docs/bitmap-resource-slot-spec.md), [evidence](../../knowledge-base/en/docs/bitmap-resource-slot-evidence.md) and [composition example](../../examples/bitmap-resource-slot/README.md). A resolved replacement means a resource-live binding was committed. GPU presentation, multi-resource transactions and animation retargeting have separate obligations. Focused behavior, strict consumers and the recorded desktop Canvas/WebGPU composition have passed their bounded checks. Full local/public gates and repository delivery are recorded separately in the linked evidence; full UI and Spine remain OPEN.

## Engineering preview 0.55.0 — explicit local linear layout

The optional built `@egret/engine/layout` entry provides `planLinearLayout` and four erased interfaces. Callers supply numeric dimensions, select membership and apply local coordinates. The planner is DOM/Node-free, writes no scene, and adds no default API, dependency or SDK Host protocol; automatic EUI layout remains open. Read the [specification](../../knowledge-base/en/docs/local-linear-layout-spec.md), [evidence](../../knowledge-base/en/docs/local-linear-layout-evidence.md) and [two-button example](../../examples/linear-layout/README.md). Recorded desktop Canvas/WebGPU checks cover the fixed two-Button workflow; their environment and limits are in the evidence record.

## Engineering preview 0.52.0 — display anchor offsets

Existing display classes inherit finite-number `anchorOffsetX` and `anchorOffsetY`, default +0. The authored pivot places scale/rotation coherently across coordinates, logical bounds, clipping, explicit picking and frame capture, with original zero-offset bytes retained. Read the [current contract](../../knowledge-base/en/docs/display-anchor-offsets-contract.md) and [bounded evidence](../../knowledge-base/en/docs/display-anchor-offsets-evidence.md).

**Historical module notes below retain their earlier cutoffs, dated before 0.52.0.** Their earlier pending statements describe those editions; the linked current evidence defines today's accepted scope. Complete EUI/layout and full Spine remain OPEN.

DisplayObjectContainer.getChildIndex(child: DisplayObject): number is a read-only query of the exact current direct child. It scans the authoritative private order in O(n), with no list snapshot/cache, tree mutation, owner transfer, resource operation or display callback. Sprite/Stage inherit it; root values/types, subpaths, dependencies and protocol are unchanged. Read the [0.50 contract](../../knowledge-base/en/docs/container-child-index-contract.md).

`DisplayObjectContainer.removeChildren(): void` clears a display layer while keeping its nodes, descendants, resources and cleanup owners alive. It authenticates the genuine receiver, checks Engine before receiver lifetime even when empty, preflights every direct edge and commits without caller hooks. Sprite and Stage inherit the method; root values/types, profiles, dependencies and protocol remain unchanged. Read the [0.49 contract](../../knowledge-base/en/docs/container-remove-children-contract.md).

Engineering preview 0.48.0 adds `NineSliceBitmap` and erased `NineSliceBitmapOptions` at the Runtime/Engine roots. It borrows a genuine Texture lease and resizes fixed-border NS1 content; both shared Hosts draw it. See the [contract](../../knowledge-base/en/docs/nine-slice-bitmap-contract.md) and [bounded evidence](../../knowledge-base/en/docs/nine-slice-bitmap-evidence.md).

The root facade exports type-only `BoundsQueryOptions` and inherited `getBounds`, reusing readonly `Rectangle2D`. Read the [receiver-local bounds contract](../../knowledge-base/en/docs/display-content-bounds-contract.md); layout and hit testing remain pending.

The root facade exports type-only `Point2D`/`CoordinateQueryOptions` and inherits `localToGlobal`/`globalToLocal` on display classes. Read the [coordinate contract](../../knowledge-base/en/docs/display-coordinate-query-contract.md).

## Public API and lifecycle

`createEngine` accepts an explicit `HostAdapter`, an optional positive-integer shutdown deadline and a diagnostic callback. It provides an `Engine`, its `Stage`, `Scope`, assets service and a single shutdown Promise. Internal assembly interfaces are not exported by the public facade.

`createEngine` reserves the surface before awaiting `host.start`; startup failure still enters cleanup. Shutdown starts immediately and waits for the current frame call to exit, then handles Scope, Stage and the CPU asset manager, stops the host and waits for `close` within bounds. Only successful close releases the reservation. Timeouts or rejection preserve isolation; late success may release it. Engine does not destroy borrowed surfaces or devices; this slice provides no forced-release or recovery entry.

Scope or Stage cleanup failures do not stop later steps. `EgretError` retains the original cause and cleanup errors collected in order.

## Display and frame execution

`DisplayObject` exposes `x`, `y`, `scaleX`, `scaleY`, `rotation`, `alpha`, `visible` and `clipRect`. `Sprite.graphics` owns rectangle fills. `Engine.captureSharedFrame` creates an immutable `SharedRenderFrame2D`; `renderSharedFrame` also submits it to the synchronous Host port that `createEngineForProfile` fixed at creation. An Engine made by `createEngine` has no render port: capture remains available, while rendering rejects. Frame reads and execution reject reentry; cleanup waits for the frame call to exit.

DOM types and execution stay in the two Host entries. Read the [shared render profile contract](../../knowledge-base/en/docs/shared-render-profile-contract.md) for exact behavior.

## WebGPU use

Supply an `HTMLCanvasElement` as `canvas`. Optional readback arms the next accepted frame; `renderSharedFrame` returns `undefined` synchronously. `result.bytes` is caller-owned premultiplied RGBA, rather than browser composition. `whenIdle` snapshots submitted work; only successful `close` proves safe return. Engine wrapping preserves the original cause.

```ts
import { createEngineForProfile, Sprite, SHARED_FRAME_PROFILE_2D } from '@egret/engine';
import { createSharedWebGPUHost } from '@egret/engine/webgpu';

const host = createSharedWebGPUHost({ canvas, enableReadback: true });
const engine = await createEngineForProfile({ host }, SHARED_FRAME_PROFILE_2D);
const rect = new Sprite();
rect.graphics.beginFill(0x00ff00).drawRect(4, 4, 16, 16);
engine.stage.addChild(rect);
const pixels = host.requestReadback();
engine.renderSharedFrame({ width: 48, height: 40, clearColor: 0, clearAlpha: 0 });
const result = await pixels;
await engine.dispose();
```

## Verification and scope

From the repository root, run `node tools/verify.mjs`, `node examples/headless.mjs` and `node examples/assets.mjs`. Affected rendering changes also require the corresponding real-browser gate described in the [collaboration agreement](../../AGENTS.md). Package guides describe interfaces; historical counts and delivery records live in the [knowledge base](../../knowledge-base/en/README.md) and its [changelog](../../knowledge-base/en/CHANGELOG.md).

Full text, texture, animation, UI and 3D execution, Native SDKs, target-device performance, editors, Agent services and complete legacy-project migration have separate acceptance obligations. Internal CPU scene, sequence and conversion work does not make those capabilities public or complete.

Package version `0.0.0`, protocol `1.0` and experimental API status remain unchanged. `private: true` prevents accidental npm publication. See the [source record](../../source-origin.json) for attribution and [publication guide](../../PUBLICATION.md) for delivery policy. First-party code and this document use [Apache-2.0](../../LICENSE).

## Explicit sequence animation

`createSequenceClip` owns validated atlas timing; `SequencePlayer` applies caller-supplied absolute seconds to one Bitmap and exact borrowed lease. Construction changes no crop; disposal releases no caller resource. There is no automatic scheduler. See the [contract and acceptance scope](../../knowledge-base/en/docs/sequence-player-contract.md) and public `examples/sequence-player` / `tools/sequence-player` guides.

## Owned binary reading

The root exports `ByteReader` and the frozen `BYTE_READER_LIMITS`, plus type-only `ByteOrder`. Readers copy an eligible fixed ordinary Uint8Array payload, default to bigEndian, and support bounded atomic scalar/copy reads. Returned bytes are independent copies; disposal clears owned references. Existing Scope may own a reader through its disposable shape. Read the [BR1 contract](../../knowledge-base/en/docs/byte-reader-br1-contract.md) and [recorded verification scope](../../knowledge-base/en/docs/byte-reader-br1-evidence.md). No binary format, text encoding or legacy ByteArray compatibility is promised. The Main integration and publication checks remain pending at this preparation cutoff.

<!-- NS1-DOC-0.41.0-BEGIN -->
## Engineering preview 0.41.0 — nine-slice stretch geometry NS1

**S094 / V045. Finite CPU, types, policy and browser observations accepted; complete publication gates and delivery remain PENDING.** Fixed-border stretch geometry reuses the existing Mesh2D texture lease; resizing replaces geometry. Runtime/engine roots expose one factory and two readonly types while retaining the original owned geometry identity.

Actual CPU checks passed 27/27: 11 NS groups, 6 Mesh groups and 10 geometry checks including nested cases. Positive type diagnostics were 0; the two intentional negative streams contained 41/35 actual diagnostics, totaling 76 precise location records. Strict type and policy guards exited 0; assigned policy controls passed 13/13. The actual browser completed 2 frames and 96 color-channel comparisons with verified cleanup; see the evidence for the exact environment and scope.

The original NSP09 13/12/1 failure and its finite test-input correction remain separate.

ByteWriter 0.40.0 merged through [PR #27](https://github.com/cnedwin/Egret_rebuild/pull/27), with Main `8e1509878252cc2a9295fcc56d7597877d023c85` and tree `ca1f2f176713e388e09016ae22d610c5c1b95201` read back. The mandatory push hook exited 0 with 63 publication and 2724 core checks. Zero remote statuses/check runs do not establish remote CI PASS. Earlier PENDING cutoffs and failure records remain preserved.

[contract](../../knowledge-base/en/docs/nine-slice-geometry-ns1-contract.md) / [evidence](../../knowledge-base/en/docs/nine-slice-geometry-ns1-evidence.md).

This bounded geometry increment contributes to complex 2D UI; it establishes no complete UI/EUI, layout, full Spine, migration, phone energy/performance or native SDK/PC acceptance.
<!-- NS1-DOC-0.41.0-END -->

<!-- BW1-DOC-0.40.0-BEGIN -->
## Owned binary authoring

The root exposes the original `ByteWriter` and frozen `BYTE_WRITER_LIMITS`: fixed capacity, strict integer domains and native IEEE floating conversion. `toUint8Array()` copies only the committed prefix; `Scope.use(writer)` uses existing lifetime ownership. ByteOrder stays type-only and optional host entries add no writer. See the [contract](../../knowledge-base/en/docs/byte-writer-bw1-contract.md) and [evidence](../../knowledge-base/en/docs/byte-writer-bw1-evidence.md) for the complete scope and separate acceptance stages. Package version, experimental status and npm publication conventions remain unchanged.
<!-- BW1-DOC-0.40.0-END -->
