# Shared WebGL2 lifetime checks

English | [简体中文](../../Cns/docs/shared-webgl2-lifetime.md)

Run this standalone check after building the workspace. It covers four fresh Edge contexts. The [shared WebGL2 pixel suite](webgl2-executor-contract.md#reproducing-the-finite-pixel-matrix) has a separate schedule and controls.

```text
node --test tests/rendering/shared-webgl2-lifetime.test.mjs
node tools/verify-shared-webgl2-lifetime.mjs --playwright <absolute-playwright-directory> --channel msedge --output <fresh-absolute-directory>
```

Use the installed `playwright` package with its matching `playwright-core` and an existing output parent outside the checkout and dependencies. The collector starts headless Edge with no additional flags. It requires the unmasked renderer and rejects known software rasterizers. Read `result.json` together with the per-case records and six top-first RGBA files. An incomplete run cannot establish a pixel result.

## What each case checks

| Case | Required observations |
| --- | --- |
| L01 | Contaminate GL state, submit A and B before A settles, then compare A’s delayed ticket, B’s default buffer in the same task and B’s fresh ticket. |
| L02 | Verify an empty opaque overlay and its genuine Host ticket. After idle and safe close, give the same context to World3D and check clipping, both draw orders and the exact near and far planes. |
| L03 | Use `WEBGL_lose_context` with work pending. Require rejection of the old ticket and idle promise, capture while lost, then replay saved A and draw live B in generation 2. Check clock continuity and the ordinary timer. |
| L04 | Close before requesting restoration. Require the trusted restoration event, a closed Host still at generation 1, and refusal of late readiness, readback and drawing. |

Both loss cases require a trusted, cancelled loss followed by exactly one trusted restoration within the original 10-second deadline. Checks continue through cleanup, including diagnostics, resource ownership and pending operations.

## Reading the depth result

Only L02 loads `@egret/engine/world3d` and `@egret/engine/webgl2/world3d`. A height-2 orthographic camera with near 1 and far 3 views ten ordered, unlit quads. CPU frustum culling is off so the GPU receives all 20 triangles per pass. The 256 × 256 `rgba8` target uses SRGB8_ALPHA8 and D24. Its readback carries the renderer frame number. The Host frame ID, serial and generation belong to the separate overlay ticket.

The fixed catalog describes the retired reverse-depth comparison. World3D uses forward depth and `LEQUAL`. First, clearing depth to 1 must show blue at (56, 212), proving that the exact far patch was drawn. Then clearing to `1 - 2^-24` selects the preceding D24 code. The same patch must leave black, while the exact near patch remains green and both overlap orders leave red. Only this second pass supplies the nine fixed depth samples. This preserves the original pixel expectations without claiming that World3D implements reverse `GREATER` or the retired combined scene Host.

## Windows run on 2026-12-11 (UTC+8)

The old collector first missed the hoisted `robust-predicates` dependency. After resolving that path it failed before browser launch when reading the removed `./scene3d` export. The repaired collector verifies the engine’s actual dependency entry and version 3.0.3, uses the shared WebGL2 public entry map and restricts private aliases to their named importers. The 361-module graph fits the shared limit of 512 modules and 8 MiB.

Two runs with identical inputs passed on Edge 158.0.4370.61, NVIDIA GeForce RTX 5090 Laptop GPU (ANGLE Direct3D 11), Node 26.7.0 and Playwright 1.63.0. All six retained arrays matched byte for byte across runs. Each run checked 24 points and 96 channels at zero tolerance. The input record SHA-256 was `a099e2c94b66bad55d8a5db2ccf06d4b9692497f025dafc1f8fb679738659953`.

### Separate clipping rerun on 2026-12-11 (UTC+8)

The strict cutoff would also hide a red fragment incorrectly clamped to the far plane. L02 now checks the first readback with depth cleared to 1 at both positions. The exact far patch at (56, 212) returned blue `[0, 0, 255, 255]`. The patch beyond it at (56, 132) returned opaque black `[0, 0, 0, 255]` (`BEYOND_FAR_CLIPPED_AT_ONE`).

All four cases passed again in the same environment. The extra assertion uses the existing first pass. All six retained arrays matched both prior runs byte for byte, with the same 24 fixed points and 96 zero-tolerance channels.

- Input record SHA-256 `851389efdefdacf12f4c96e56976ba75e75da784edb5fcb9dc99d50dcf0e0f5f`
- Supplemental `result.json` SHA-256 `071fd8e32480cddeadd30b1ed73b5ee5fea9379c96613b30f975c2726ca141e9`

This finite check does not establish sustained recovery, physical device loss, other hardware or performance. The catalog’s wrong-model descriptions are historical references. No product mutants were run. Independent review and integration checks remain separate.
