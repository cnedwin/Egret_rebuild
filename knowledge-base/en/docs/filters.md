# Filters

English | [简体中文](../../Cns/docs/filters.md)

A render effect can now change what a subtree draws in the ways Egret's filters did: a colour matrix, a glow, a drop shadow and an inner glow, and an outline. They run in the existing effect group — the subtree drawn into a target of its own — after its blur and before its mask and clips, on both shared hosts, WebGL2 and WebGPU. Like the blur, they need a host made with `enableEffects: true`.

The original checks used Node and headless Chromium with software WebGL2. See the [Shared 2D hardware results](shared-2d-hardware-results.md) for the later native Windows and Android evidence and its workload limits.

## Built in, or a shader?

Use these effects for a grey or tinted subtree, a blur, and a glow, shadow or outline that keeps its color. They need no source. Use a [custom 2D shader](custom-shaders-2d.md) when the effect moves over the picture, eats it away, bends it or shows something else through it. A flash, a shine, a dissolve or ice is then a material, which is drawn with the object and opens no effect group. The [table of effects](shader-effects-2d.md#does-it-need-a-shader) decides case by case.

## Use

```js
const host = createSharedWebGL2Host({ canvas, enableEffects: true });

icon.renderEffect = { colorMatrix: GREY };                                    // Egret's ColorMatrixFilter
title.renderEffect = { glow: { color: 0xffc040, blur: 6, strength: 2 } };      // GlowFilter
card.renderEffect = { glow: { color: 0, alpha: 0.7, blur: 3, strength: 1, offsetX: 6, offsetY: 6 } }; // DropShadowFilter
button.renderEffect = { outline: { color: 0xe04040, width: 3 } };
gem.renderEffect = { glow: { color: 0xffffff, blur: 4, inner: true } };
ghost.renderEffect = { glow: { color: 0x40ff80, knockout: true } };
```

| Part | Fields | Defaults and limits |
| --- | --- | --- |
| `colorMatrix` | Twenty numbers: rows of red, green, blue and alpha, each four factors and an offset of 0 to 255, as Egret's | Applied to colour as it is seen, without its alpha multiplied in, so a matrix from an Egret project gives the same colours |
| `glow` | `color`, `alpha`, `blur`, `strength`, `inner`, `knockout`, `offsetX`, `offsetY` | alpha 1, blur 6 (0–16 logical pixels), strength 2 (0–255), offsets 0 (±256 logical pixels): Egret's defaults |
| `outline` | `color`, `width`, `alpha` | width 1–8 logical pixels; alpha 1 |

One effect has a glow or an outline, not both: nest two effects for both. A drop shadow is a glow with an offset; Egret's distance and angle are `offsetX = distance·cos(angle)` and `offsetY = distance·sin(angle)`. Offsets and spreads are in pixels of the surface, multiplied by the host's pixel ratio, and do not turn or scale with the object.

## Masks of shapes

`renderEffect = { shapeMask: sprite }` masks a node by a shape, as Egret's `mask = displayObject` did: what the node and its children draw shows only where the sprite's Graphics covers, and partly where its fill is translucent.

```js
const window = scope.use(new Sprite());
window.graphics.beginFill(0xffffff).drawCircle(80, 80, 60).endFill();
picture.renderEffect = { shapeMask: window };     // picture shows through the circle
window.x = 40;                                    // the mask moves; the next frame shows it
```

- A mask on the stage with the masked node masks where it is on the stage, as Egret places a mask on the display list. One off the stage is placed as if it were a child of the masked node. Either way its `x`, `y`, scale, rotation and skew count; its alpha and visibility do not. Only its own drawing counts, not its children's.
- `node.mask = sprite`, as Egret 5 code writes it, sets this effect and keeps the rest of the node's effect; `node.mask = { x, y, width, height }` sets `clipRect` instead, and `node.mask = null` takes either away. `play` games have effects on.
- It need not be on the stage. If it is, it is not drawn there while it masks, as in Egret; once no node takes it as a mask it is drawn again. A node that is disposed no longer takes its mask.
- A mask that is disposed stops masking. It is taken out of every effect that holds it, as if the mask had been taken away: each of those effects keeps its other parts, and one with nothing else goes. The nodes it masked draw as unmasked, and the frame is captured as usual. A disposed mask cannot be given again. Before 7.0.8, disposing a masked node left its mask hidden for good, and disposing a mask still in use made every later frame be refused.
- An `alphaMask` Bitmap is different: it borrows a texture lease, and disposing it or releasing the lease still prevents a new capture, as [shared UI masks and blur](shared-ui-effects.md) describes.
- It is drawn on the CPU as an image of its alpha, at twice the size the masked node is seen at, up to 2,048 pixels a side, and that image masks as an `alphaMask` does. It is drawn again when the mask's drawing changes, when the mask is turned or stretched one way, when it grows or shrinks evenly by more than an eighth of an octave (about 9%) from the image it has, or when the node's size on the screen changes by more than a step of a fifth or so. A mask that only moves keeps its image, placed where it is now, and one that grows or shrinks evenly a little keeps it stretched.
- **What a mask costs.** Drawing the image is CPU work in proportion to its pixels: a full-screen mask is millions of samples, and under software rendering it took seconds a frame before images were kept across moves and small changes of size. A mask growing from a point to the whole screen is now drawn again some 8 times for each doubling of its size, not every frame, but each of those is still a full drawing. A mask whose drawing is redrawn every frame costs a new image every frame. For a transition, a veil of a colour fading in or out costs nothing of the kind; for a rectangle, `node.mask = { x, y, width, height }` is a clip and draws no image.
- One effect has an `alphaMask` or a `shapeMask`. It can share the effect with a blur, a colour matrix, a glow or an outline. A mask that draws nothing hides everything.
- `createBrowserGame({ effects: true })` makes a game's host with effects on.

## How many a frame draws

A node with a `renderEffect` (a mask, a blur, a colour matrix, a glow or an outline) or with [`filters` of your own](custom-shaders-2d.md) is an effect group. A frame has at most 32, nested at most four deep. A node off the screen counts; a hidden one does not.

- **A frame with more is not drawn, and the game goes on.** `play` and `createBrowserGame` tell `onWarning` when it begins, with `FRAME_EFFECT_BUDGET`, keep the last frame on the screen, and draw again as soon as a frame fits. `engine.captureSharedFrame` throws an `EgretError` with that code, for a loop of your own to catch.
- **Nodes that share an effect can share a group.** Put the grey icons in one container and give the container the matrix. Put a row of round pictures in one container and mask it by one sprite that draws a circle for each.
- **A shape mask costs more than its group.** It is drawn on the CPU when it first shows: 32 circles of 96 units took 0.6 s on a Mac with an M4 Pro. It is also an image of its own, which takes memory of the device. A circle filled with the picture, `graphics.beginBitmapFill(lease, …).drawCircle(…)`, needs neither a group nor a mask; its edge is stepped.
- Up to 7.4.0 a frame had at most eight groups, and a ninth stopped the frame loop. The native players of the Runtime SDK still take eight.

## How it is drawn

In linear premultiplied colour, for the group's colour `c` and alpha field `A`:

- **Spread.** One pass spreads `A`, read from where the offset moves it from, across into the group's scratch target, as an average for a glow or a maximum for an outline; the composite spreads it down the same way. The radius is `ceil(blur × ratio)` for a glow and `round(width × ratio)` for an outline, at most 16 backing pixels, as the blur's. An outline is square at its corners.
- **Colour matrix.** `v = (encode(c.rgb / c.a), c.a)`; the output is `clamp(M·v + offset/255)`, decoded and premultiplied again.
- **Glow.** `k = min(1, g·strength)·alpha` (for an outline `k = g·alpha`); the glow `(colour·k, k)` goes under the group: `c + glow·(1 − c.a)`, or `glow·(1 − c.a)` with knockout.
- **Inner glow.** `k = min(1, (1 − g)·strength)·alpha` inside the group: `c.rgb·(1 − k) + colour·k·c.a`, the alpha kept; with knockout the inner glow alone.

The group then takes its mask and clips and is drawn over its parent with normal source-over, as before. A group's uniform grows from 448 to 576 bytes; the limits of four levels and two targets a level are unchanged. Groups side by side share the two targets of their level, as wide as the widest of them and as high as the highest, so more groups add no target. A WebGPU device needs three sampled textures a stage for effects.

## Errors

| Code | When |
| --- | --- |
| `DISPLAY_EFFECT_INVALID` | A matrix not of twenty finite numbers, a glow or outline outside its limits, or both in one effect |
| `FRAME_EFFECT_BUDGET` | A frame of more than 32 effect groups, or of groups nested more than four deep |

## What was run

| What | Where | Result |
| --- | --- | --- |
| Descriptors copied and frozen with Egret's defaults, every limit refused one at a time, what a frame carries for each kind of effect, the uniform of each group (matrix rows and offsets, spread in backing pixels, colour in linear light, offsets rounded, the 16-pixel cap), and both hosts' shader sources | Node, [`tests/rendering/filters.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/rendering/filters.test.mjs) | 4 cases |
| The effect tests already in the repository, with the larger uniform | Node | 323 cases |
| The example: sixteen places around each of six tiles — inside, at each side, a corner and further out — against values worked out independently from the equations, within 2 of 255; and the same places with the effects removed | Headless Chromium 153, software WebGL2 | 2 scenarios |
| Hardware WebGPU and WebGL2, including multiple groups and native device recovery | Windows and Android evidence | [Shared 2D hardware results](shared-2d-hardware-results.md) |
| 32 groups in a frame, each with its own values, and a 33rd refused until one is taken off | Node with test-owned GPU ports, [`tests/rendering/shared-effect-groups.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/rendering/shared-effect-groups.test.mjs) | 2 cases |
| 32 different circle masks, colour matrices, blurs, glows and outlines in one frame, side by side and four deep, against each of them drawn alone, in 16 scenes on each backend | Headless Edge 159 on a Mac (Apple M4 Pro), 2026-12-24 | Equal in every byte on WebGPU. On WebGL2 one row of pixels of one outline differs in two scenes, where its samples fall exactly between two texels; a frame of only two effects shows the same |
| The time of a frame with 0, 8, 16 and 32 groups among 40 moving icons of 96 × 96, on a surface of 1,440 × 2,560 | The same Mac, with other work running | WebGPU: 0.2, 0.4, 0.5 and 0.7 ms of the main thread, 0.5, 1.1, 1.6 and 2.8 ms of the GPU. WebGL2: 0.6, 2.7, 4.8 and 8.2 ms, and 0.9, 1.8, 2.6 and 5.5 ms. No phone was measured |

## Not in this slice

- Shaders of your own, which [custom 2D shaders](custom-shaders-2d.md) draw; backdrop blur; a blur of different width across and down (Egret's `blurX` and `blurY` are one `blur` here); quality levels; a glow that turns with its object.
