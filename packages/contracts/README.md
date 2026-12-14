# @egret/contracts

English | [简体中文](README.zh-CN.md)

For coding agents, start with `llms.txt` in the installed package root. Its guide links are pinned to the release commit.

Egret's experimental type package defines `CancellationSignal`, `Disposable`/`Releasable`, `Diagnostic` and `HostAdapter` contracts from the lifecycle specification. It has no package or third-party runtime dependencies, DOM/Node environment globals, or host-initialization side effects.

The existing readonly `Rectangle2D` is reused by receiver-local content measurement. Read the [bounds contract](../../knowledge-base/en/docs/display-content-bounds-contract.md); no additional contract value or geometry class is introduced.

`Point2D` is a readonly type-only logical coordinate result. Read the [coordinate contract](../../knowledge-base/en/docs/display-coordinate-query-contract.md).

## Host and frame obligations

`HostAdapter.surface` denotes stable object identity; the host owns physical resources. `close()` resolves only after safely returning the surface and completing in-flight host work. If it rejects, Engine retains the exclusive reservation. The injected millisecond-deadline port should support synchronous cancellation. Type contracts do not verify a real host.

The [shared render profile contract](../../knowledge-base/en/docs/shared-render-profile-contract.md) defines `SharedRenderFrame2D`, its commands, pages and regions, `SharedFrameOptions2D` and `SharedRenderHostAdapter`; `Matrix2D`, `Rectangle2D` and `ClipRectangle2D` are the geometry they use. `renderSharedFrame` synchronously returns `undefined`; host `close` still proves completion of in-flight work. A CPU frame does not serve as a device completion fence.

Through the engine facade, `DisplayObject` provides `x`, `y`, `scaleX`, `scaleY`, `rotation`, `alpha`, `visible` and `clipRect`; `Sprite.graphics` owns rectangle fills, and `Engine.captureSharedFrame`/`renderSharedFrame` capture/submit immutable frames. The browser Hosts belong to the separate `@egret/engine/webgpu` and `@egret/engine/webgl2` entries; the root remains DOM-free.

## Verification and scope

From the repository root, run `node tools/verify.mjs` for strict compilation, declarations/import boundaries and positive/negative type samples. Design and version-bound evidence live in the [knowledge base](../../knowledge-base/en/README.md) and [display/frame implementation record](../../knowledge-base/en/docs/display-and-frame-implementation-record.md). Attribution is in the [source record](../../source-origin.json).

Interfaces remain experimental. Full text, texture, animation, UI and 3D execution, GPU/Native acceptance, target-device performance, editors, Agent services and complete migration remain separate obligations. Package version `0.0.0`, protocol `1.0` and `private: true` remain unchanged; accidental npm publication stays disabled. First-party code and this document use [Apache-2.0](../../LICENSE).
