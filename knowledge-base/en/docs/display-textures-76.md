# Save a 2D picture and reuse a still panel

English | [简体中文](../../Cns/docs/display-textures-76.md)

In 7.6, an outfit preview can keep the appearance you chose. A shop panel can follow the live tree. Import either feature from `@egret/engine/display` with a scope and a WebGL2 or WebGPU browser host of the same engine. A host without this capability refuses explicit snapshots with `RENDER_TARGET_UNSUPPORTED`. The cache reports `unsupported` and keeps drawing the live panel.

RSDK resolves `@egret/engine/display` to the host-neutral engine code on Android, iOS, HarmonyOS and desktop. Use `observeDisplay`, `setZIndex` and `enablePixelHit` through this same entry. The native players have no snapshot target, so `createRenderTexture2D` fails before readback and `cacheAsBitmap` keeps drawing live. Importing a browser host still fails strict mobile packaging.

When building a single file for the browser, add `--with display` to `node tools/pack-single-file.mjs`. Projects that use the `studio` preset can pass `--with studio,display`. Import these functions from the same `egret2d.mjs` or `egret3d.mjs` as the game. Classic scripts use the global `Egret` object. The default bundle and the `studio` preset alone keep their existing entries.

## Save a picture

Here `game` comes from `createBrowserGame` and a scope of this game already owns `actor`.

```ts
import { createRenderTexture2D, getDisplayTextureStats } from '@egret/engine/display'

const preview = createRenderTexture2D(game.engine, game.scope)
await preview.draw(actor, {
  rect: { x: -64, y: -96, width: 128, height: 160 },
  scale: 2
})
preview.display.scaleX = preview.display.scaleY = 0.5
game.stage.addChildAt(preview.display, 0)

const counters = getDisplayTextureStats(game.engine)
const rgba = await preview.readPixels()
```

Call `preview.dispose()` when the preview closes. Keep the target alive after reading pixels if the picture stays on screen.

- Pass a live root even with an explicit rectangle. A missing root fails with `FRAME_STAGE_INVALID` and preserves the last successful revision.
- When lending a WebGPU device, wait for successful engine disposal before reusing it. Closing waits for the cleanup of pending snapshot reads, including any mappings and pinned textures. A failed cleanup cannot confirm safe return.
- The rectangle is local to the root. Its origin may be negative. Its right and bottom edges are excluded. The root's placement, scale and pivot in its parent are ignored. Its opacity, visibility, clipping and children's transforms still apply. The node can be on or off the stage. Capturing it leaves its parent, stage and game clock alone.
- For plain content the default is its local bounds. Give a rectangle large enough for group effects, filters and their spread. Keep a local mask inside the subtree. Wait for text and local shaders to be ready. Screen and clock dependencies cannot be baked. Keep the borrowed display on the default material. An explicit or inherited shared material, a non-default blend mode or a direct custom shader gives `RENDER_TARGET_SHADER_UNSUPPORTED`.
- Multiply each extent by `scale` and round up, up to 2048 pixels per side. The screen pixel ratio is not applied a second time. The example displays a 256 × 320 picture at half size. The borrowed `display` can be transformed, sorted and drawn into another target. Displaying it needs no CPU copy. To make a button that lets pointer input through its holes, see [pixel picking](display-picking-76.md). Bind the matching mask again after a new draw.
- Only one update may be pending on this target. Pass a `signal` to cancel it. Self-sampling, sampling an unfinished input, foreign engines, missing images, temporary downsampling and budget overruns refuse the update. Success advances `revision`. Failure leaves any valid previous result in place. Keep input leases until the update completes. The published result then lives independently.
- `readPixels()` returns a private copy of straight-alpha sRGB RGBA8 bytes from left to right and top to bottom. Transparent black is four zeros. An explicit export shares the host's readback budget. Closing the target during export rejects the request. Previously exported bytes stay with the caller.
- The states are `empty`, `updating`, `ready`, `stale` after device loss and `disposed` after release. A scene skips a stale picture. Draw again from the source you choose after recovery. The old references and captures cannot be replayed. Disposing the node, target or scope ends the target.

## Cache a panel you can redraw

```ts
import { cacheAsBitmap } from '@egret/engine/display'

const cache = cacheAsBitmap(game.engine, game.scope, shopPanel, { stableFrames: 3 })
```

Let the panel draw for a few frames before checking `cache.hits`, `cache.rebuilds` and `cache.reason`. Call `cache.refresh()` to request a rebuild and `cache.dispose()` when the panel closes.

`stableFrames` must be a positive safe integer. If `cacheAsBitmap()` throws `RENDER_TARGET_BOUNDS`, check this value or omit it to use the default of 3.

Pure `captureSharedFrame` preserves the live drawing commands without queuing a build. The original tree still controls layout, picking, events and resource ownership. By default a build starts after three stable draws. Changes and pending work use live drawing. `refresh()` drops the old result and requests another attempt on the next eligible draw. Disposing the cache leaves the tree alone. An on-demand loop does not wake up just to reach the stable frame count.

Use ordinary rectangles, bitmaps and committed text. Translation by whole device pixels can reuse the result. Child transforms, image changes, text publication, order and structure invalidate it. Writable pages track the source rectangles in use. Cache hits still check leases and logical costs. Keep counters that change every frame outside the panel.

If an icon moves every frame, expect direct draws while it moves. Watch `cache.rebuilds` during the animation, then let the panel draw unchanged for the stability interval and allow the capture to finish. On an eligible panel, later draws should increase `cache.hits`. Calling `cache.refresh()` every frame defeats this check.

| Last decision | Meaning |
| --- | --- |
| `hit`, `ready` | The frame used a picture, or a new one is ready |
| `changed`, `updating` | An input changed or work is pending |
| `transform`, `subpixel` | Scale, rotation, fractional placement, opacity or a parent effect could change blending |
| `budget` | Draw directly for dense frames, a subtree over 4095 drawing units or a frame whose cached draws and barriers would exceed the host command limit. This bypass does not count as a hit. |
| `dependency`, `nested` | Draw clips, masks, complex paths, meshes, shaders and other snapshots live. An inner cache takes precedence over an outer one |
| `pressure`, `session`, a host error code | Reclamation, session change or allocation failure. Rebuild from the current tree when possible |

## Diagnostics and limits

`getDisplayTextureStats(engine)` returns a frozen snapshot. Inspect `updates`, `failures`, `pendingWrites` and `readbacks` for successful explicit updates, write failures, outstanding submissions and export requests. `cacheHits`, `cacheRebuilds` and `cacheBypasses` count reuse, successful rebuilds and direct draws. `residentBytes` and `peakResidentBytes` read the current and sampled peak logical bytes of shared retained layers. Driver memory and process memory are separate measurements.

Retained layers share a 32 MiB limit subject to stricter device limits. Two 1024² RGBA8 images take 8 MiB together. Updates of equal size reuse back buffers. Explicit requests reclaim automatic caches and unused back buffers first. Old generations stay alive until the last frame that samples them completes. Temporary effects and readback keep the host's own budgets.

A frame that samples targets carries the negotiated `targetProfile` extension `egret.target2d/1`. Its references are local to the session. Do not copy, serialize or manufacture them. Ordinary shared frames retain their original contract. Native and mini-game support needs separate verification.

Run the picture, pressure, recovery and soak cases in `tools/verify-display76.mjs`. For a browser import map, see the public entry and companion internal mapping in `examples/large-pictures/textures.html`. See also the [display lifecycle](display-lifecycle-76.md).
