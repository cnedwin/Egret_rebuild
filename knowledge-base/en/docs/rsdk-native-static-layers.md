# Native retained 2D layer protocol

English | [简体中文](../../Cns/docs/rsdk-native-static-layers.md)

**Status:** wire, source-side planner, shared decoder/ownership contract and Metal target executor source. GLES3 and actual game-host capability negotiation still require integration. The protected Apple job must run the new real GPU fixture before its native pixel acceptance is claimed.

The existing browser `staticLayers` contract deliberately bakes transparent, integer-sized, normal/source-over rectangles and images into a retained GPU target. Native admission follows the same scope and original 512 handles/placements, 2048 pixels per side and 32 MiB live-target limits. There is no mesh, isolated filter effect, CPU bake, readback, or additional texture manager in a bake. Existing EGR2–7 draw packets still encode the real geometry, atlas pages, materials and applicable clipping; the Rust layer decoder validates the nested frame before resource admission. A foreground retains the existing standalone opaque-clear profile and may use its existing advanced effects. This slice is standalone 2D: a World3D packet with cached HUD/background layers is refused until the main/mirror/HUD ordering and target budget are explicitly integrated; no E3DB payload masquerades as ordinary 2D.

## Bounded wire

All fields are little-endian, exact lengths, positive 32-bit layer IDs/revisions unless noted. No unknown flags are admitted.

| Message | Header and payload | Meaning |
| --- | --- | --- |
| `LBK1` | 24-byte header: tag, total bytes, id, revision, body bytes, reserved zero; then transparent EGR2/3/5/7 payload | Bake or replace one immutable layer target; nested frame ID must equal revision. |
| `LRL1` | 16-byte header: tag, total bytes, id, current confirmed revision (zero for an empty/refused first use) | Release only the acknowledged revision; an old release cannot retire newer content. |
| `LFR1` | 24-byte header: tag, total bytes, foreground bytes, placement count, two reserved zeros; ordered 72-byte placement rows, then opaque-clear EGR2–7 foreground | Composite cached GPU layer textures in painter order between the foreground's clear and its draws. No-placement route keeps the old foreground bytes unchanged. |

Each placement row is 16 bytes of id/revision/effect bit/reserved zero, logical `x,y,width,height` (16 bytes), optional effect bounds `x,y,width,height` (16), RGB multiply (12), RGB add (12). Absent effect suffix is canonical zero. Multiply lies in [0,4], add [0,1]. The shared decoder converts logical placement and effect to the actual physical axes, clips the effect against the frame and placement, and refuses unbounded/nonfinite values. Actual compositing uses the existing browser layer's linear-premultiplied color recipe and half-open pixel-center bounds; Metal samples its private BGRA8 sRGB target using nearest/clamp, after the foreground clear and before foreground draws. There is no CPU conversion or production readback.

## Ownership and recovery

`createNativeStaticLayers` is a host-neutral planner. `prepareBake` captures a real `SharedRenderFrame2D` with the existing page owner before `submitBake`. `submitBake` and `releaseNative` must acknowledge the exact `{id,revision,epoch}` after the actual native operation and safe retirement of superseded readers. No next-frame placeholder or optimistic `ready` state is allowed; an initial update may be awaited by setup before ordinary frames begin. Replacement keeps the previous ready revision until acknowledgement. Placement lists own exact handle identity; foreign, disposed, stale or never-ready handles refuse. Plain 2D capture and old APIs remain unchanged.

The native Rust ledger records committed, pending and retired revisions. Replacement or explicit release moves an old target into the retired set; its charge is removed only on actual GPU-fence completion. The 32 MiB peak includes all three states and the existing backend texture residency cap also includes layer bytes (64 MiB in Metal, at most 256 MiB in GLES); later ordinary page allocation must honor that combined total. There is no automatic eviction of a still-referenced target. Up to 1024 revision metadata records and 16 MiB of immutable JavaScript recovery packets are bounded separately. Unknown/old IDs and late revision acknowledgements cannot resurrect released targets. A refused first use retires its empty identity before allocating another.

On actual native context loss, the host resets the native ledger and invalidates the planner epoch. Late results cannot publish; old handles become stale. Source page identities remain the existing page owner's responsibility. `recover()` re-establishes the original page slots and rebakes the retained immutable captures, in assigned identity order, only after native owner readiness. Missing source authority leaves that handle stale; it must be explicitly updated with a new admitted capture after owner recovery. Stale referenced layers never render a transparent substitute. Closing or disposing during bake/recovery cancels the operation and retires even a late accepted revision if the epoch is still live.

## Verification boundary

Run the focused `node --test runtime-sdk/scene/project-static-layers.test.mjs` and the native crate tests. Six JavaScript tests (including genuine engine capture with controlled owner acknowledgements) and five native decoder/ledger/Apple-adoption tests pass; the neighboring project-frame/affine-clip/scene suite is 31 tests total and the native crate is 119 tests total. These are protocol, lifecycle and bounded-admission results. The protected Metal check now consumes `writeStaticLayerFixtures`, a 25-operation actual GPU scenario with five expected successful GPU bakes, source-page retirement, independently authored pixel probes through tint/overlap, failed replacement retaining old output, stale placement refusal, and byte-exact fresh recovery. This fixture is prepared locally but cannot execute Metal on Windows. GLES3, actual host negotiation, physical-device timings and game-specific acceptance remain required.
