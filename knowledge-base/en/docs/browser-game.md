# One call for a game in a page

English | [简体中文](../../Cns/docs/browser-game.md)

`@egret/engine/web/game` starts a 2D game in a page with one call, and has a panel that shows what the game takes. For a whole small game, with input, sound, text and timers ready to use, start at [`play`](play.md), which is built on this entry.

The initial [starter example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/starter/README.md) ran on software WebGL2 in headless Chromium. Node covers option handling and the statistics panel, and, with test-owned stand-ins for the browser's GPU interfaces, the choice of backend, a lost WebGL2 context and a holder of no size. The browser checks cover drawing, clicks, keys, taps, image loading and WebGL2 fallback when WebGPU or its adapter is unavailable.

[Starter and Graphics hardware results](starter-graphics-hardware.md) records the later Windows and Android checks and measurements.

## Use

```js
import { Sprite } from '@egret/engine';
import { createBrowserGame } from '@egret/engine/web/game';

const game = await createBrowserGame({
  canvas: document.querySelector('canvas'),
  width: 480, height: 270,          // the stage, in the game's own units
  update(seconds) { hero.x += 60 * seconds; },
});
const hero = game.stage.addChild(game.scope.use(new Sprite()));
hero.graphics.beginFill(0x4a7bd0).drawRect(0, 0, 24, 24).endFill();
```

That is a whole game: the square moves. `await game.dispose()` ends it.

## Three things to know first

**The loop starts when the call returns.** `update` is called on the next frame after `createBrowserGame` resolves, and on every frame after it, whatever the code below the call is still waiting for. A game that goes on to `await` its labels or sounds has `update` running meanwhile: a `let` or `const` declared further down is not there yet (`Cannot access 'state' before initialization`), and that error stops the loop. Make everything `update` reads before the first later `await`, or start the loop yourself when the setup is done:

```js
const game = await createBrowserGame({ canvas, width: 480, height: 270, autoStart: false, update });
const score = await game.createLabel({ text: '0' });   // update is not running yet
const state = { score: 0 };
game.loop.start();
```

**What the engine gives back is closed.** `game`, a label, input actions and the other objects the engine returns are frozen: `label.centre = () => …` throws `Cannot add property centre, object is not extensible`. Keep your own data in an object of your own beside them, such as `{ label, anchorX: 0.5 }`.

**An error's message ends with its cause.** What stops the loop is thrown where the console shows it, or given to `onError`. Its message reads from the outside in, `CLOCK_CALLBACK_FAILED: … Cause: DISPLAY_VALUE_INVALID: … Cause: RangeError: x was given NaN`; the last part is the first thing that went wrong. `error.code` is the outermost code and `error.cause` the next error in.

For the rest of a game: `animate` moves and fades display objects in a chain (`import { animate } from '@egret/engine'`, then `animate(game.engine, game.scope, sprite).to({ x: 100, alpha: 0 }, 0.3, 'quadOut').start()`; see the [API reference](api-reference.md)), the [2D camera](camera-2d.md) follows, zooms and shakes, the [game kit](game-kit.md) has input actions, sound cues, random numbers and saves, [audio](audio.md) plays and mixes, [Graphics](graphics.md) draws shapes, and there are [particles](particles.md) and [2D physics](physics-2d.md).

## What the call makes

| Part | On the game | Made as |
| --- | --- | --- |
| A Host that draws | `game.backend` is `'webgpu'` or `'webgl2'` | `createSharedWebGPUHost` or `createSharedWebGL2Host`, with only the chosen one's module loaded |
| An Engine and its stage | `game.engine`, `game.stage` | `createEngineForProfile({ host }, SHARED_FRAME_PROFILE_2D)` |
| A scope for what the game creates | `game.scope` | `engine.createScope()` |
| Touch, mouse and pen on display objects | `game.pointer` | `createBrowserPointerInput`, see [pointer input](multi-pointer-input.md) |
| The keyboard | `game.keyboard` | `createBrowserKeyboardInput`, see [keyboard input](keyboard-focus-input.md) |
| Hover and the mouse wheel, if asked for | `game.hover` | `createBrowserHoverInput`, see [hover input](pointer-hover.md); a scroll control's `wheel` takes it |
| The frame loop | `game.loop` | `createBrowserFrameLoop`, see [the frame loop](frame-loop.md) |
| The panel, if asked for | `game.stats` | `createBrowserStatsPanel`, below |

`await game.loadTexture(url)` loads an image and gives the lease of its texture, for `new Bitmap(lease)` or `graphics.beginBitmapFill(lease)`; the lease belongs to `game.scope`, and one address loaded twice is one texture. The bytes of the image say what it is, not its name: PNG, as below; JPEG, WebP, GIF and AVIF, which the browser decodes; or KTX2, with the [`ktx2` option](compressed-textures-2d.md). For source formats outside those, use the [content build](content-build-pipeline.md). `game.host` is the Host, for its status.

**PNGs of every kind.** `game.loadTexture(url)` and [Play](play.md)’s `game.image(url)` show any intact PNG: with a palette, in greys or in colours, with one transparent colour, with 1 to 16 bits a channel, interlaced, and with a colour profile, text, content credentials (`caBX`) or other chunks. The colours are those an `<img>` shows in the same browser, so the art of an Egret 5 game keeps its look. An animated PNG shows its first frame only. Loading a picture does not verify its credentials.

RGB and RGBA of 8 bits without such chunks go through [strict PNG decoding](browser-png-contract.md), which leaves the checksums to the browser; the browser decodes the others. A PNG that is too large is refused with `WEB_PNG_INPUT_LIMIT` before it is decoded: a file over 8 MiB or 1,024 chunks, or a picture over 4,096 pixels on an edge, as its header says. A damaged one is refused with `WEB_PNG_STRUCTURE_INVALID` when it is cut off, goes on after its end, lacks `IHDR`, `IDAT` or `IEND`, or holds a wrong checksum, and with `WEB_PNG_DECODE_FAILED` when it is the browser that finds the damage. Resource manifests and direct calls of the strict provider still read 8-bit RGB and RGBA only.

On 2026-12-23, in headless Edge 159 on a Mac, a game loaded 13,707 different PNGs of Egret 5 games, 12,526 of them of kinds refused until then. The textures were compared with those Egret 5 makes, an `<img>` given to WebGL with its alpha multiplied in: 13,677 were equal, and 30 with a colour profile or a gamma differed by 1 of 255 in some half clear pixels. `examples/play/verify-png-kinds.mjs` repeats the comparison for 22 kinds, on WebGL2 and WebGPU, with the picture on the screen as well. Safari, Firefox and phones were not run.

**Bounded image admission.** A game admits at most four distinct active image operations (fetch, encoded-byte checks, decode and retirement). Up to 256 additional operations wait in FIFO order without starting a fetch or holding decoded-image credits. A waiting operation is removed when the owning acquisition is canceled, and game disposal cancels remaining queued work through its Scope. An active canceled operation still occupies its slot until the original fetch/decode settles; cancellation is not an early refund of native work. If all waiting slots are occupied, another request rejects with a `WEB_PNG_JOB_LIMIT` asset failure cause (identifying the waiting limit). Per-image encoded/decoded bounds and the strict resource/manifest provider's separate admission policy are unchanged. The usual `await Promise.all(urls.map(url => game.loadTexture(url)))` works for ordinary groups of portraits without an application-written four-request throttle, subject to the finite queue and resource limits.

The queue regression in `tests/web/browser-game.test.mjs` holds actual loopback HTTP replies through the public BrowserGame API: the fifth and sixth transports enter only as slots are returned; queue overflow is bounded; disposal removes waiting acquisitions without starting their transports. The controlled fixture checks admission/lifetime, not native decoder pixels or a browser performance baseline.

**Textures painted in code.** `await game.textureFromCanvas(canvas)` gives the lease of a texture of what a canvas holds now — a particle dot, a splinter, a page of a bitmap font painted at start — and `await game.textureFromPixels(width, height, pixels)` one of RGBA bytes, rows from the top, alpha not multiplied in, as `ImageData` holds them. Each call is a texture of its own, its lease belongs to `game.scope`, and ending the lease ends the texture; a later texture takes the asset ID of one that has ended, so the IDs the Engine keeps are no more than the textures alive at once. A canvas drawn by WebGL is copied through a 2D canvas. At most 4,096 pixels on an edge; [`textureFromCanvas` of `@egret/engine/web/kit`](browser-images.md) scales larger pictures down and gives a bare texture instead of a lease.

**Text.** `const label = await game.createLabel({ text: '金币 0', fontSize: 14, color: 0xf0c030, locale: 'zh' })` makes a line of text; add `label.display` to the stage and place it, then set `label.text` whenever the words change. The new words are drawn when they are ready and the old ones stay until then; `await label.ready` waits for them. Any number of labels may be made or changed together: they are drawn two at a time and the rest wait their turn, and a label whose words change while it is drawn draws the newest next. After `ready`, `label.display.width` and `.height` are the size of the words, so `label.display.x = centre - label.display.width / 2` centres them. The fonts are the page's own: a system family, or one the page has loaded. A label is owned by `game.scope` unless `scope` names another: `game.createLabel({ text: 'Sound', scope: context.scope })` inside the `prepare` of a UI leaf's content makes a label the leaf can hold, which ends with that scope. The first label loads the page's text rasterizer, so the import map needs `@egret/engine/text`, `@egret/engine/web/text` and `@egret/runtime/text`.

**Many short labels.** Each label of `createLabel` is a texture of its own and holds a place in the text cache while it is shown. The cache holds at most 64 different texts, 128 labels and 16 MiB of their pictures at four bytes a pixel, so a board of a hundred word tags passes those limits. `await game.createAtlasLabel({ text: '仵作' })` takes the same options and is placed the same way: `label.display` is a sprite, `label.bounds` the box of the words (`label.display.x = centre - label.bounds.width / 2`), and `text`, `set`, `ready`, `setRasterActive` and `dispose` are as above. Its words are drawn by the same cache, copied onto a page shared with the words drawn with them, and the cache's place is given back at once. On November 26, 2026, in headless Chromium, 100 different texts of two characters were all drawn from one page; with labels of `createLabel` 13 of them were not drawn, and nothing said so. `game.text` of [play](play.md) draws its words this way. When the shared pages number 16, every label's words are packed again onto as few as hold them. Words placed on a page take the asset ID of words that have ended, so the IDs the Engine keeps are no more than the words shown at once. A page is made once the labels drawn together have given their words, or after a quarter of a second.

**Wrapped labels and explicit font candidates.** `createParagraphLabel` is the native paragraph path rather than a sequence of separately guessed short labels. Give its wrapping `width` in stage units, optional `lineHeight`, alignment (`textAlign`) and `maxLines`. The existing Canvas paragraph provider measures and wraps the actual font, including Chinese/Japanese and English line breaks; a line cap uses its fixed ellipsis. After `await label.ready`, `label.metrics` is the committed paragraph metrics (including lines and, with a cap, `truncated`) and `label.bounds` is its logical width and height. While a new request is pending the previous image and metrics stay together. Re-read `ready` after a change; a superseded promise rejects with `PARAGRAPH_STALE`. Use `set({ maxLines: undefined })` to remove the cap. The label owns the same native Paragraph display, uses a game-local paragraph cache and ends with the supplied scope (game.scope by default). It supports the existing Canvas provider's left-to-right, normal-weight paragraph style; use a configured paragraph provider for other shaping or rich typography. No HTML text is added. All three kinds of label take `shadow: { color, alpha, offsetX, offsetY, blur }` in stage units, drawn at the game's pixel ratio; `set({ shadow: undefined })` takes it away. See [links and shadows in paragraphs](paragraph-links-and-shadows.md#labels-of-a-browser-game).

```js
const description = await game.createParagraphLabel({
  text: 'Choose a charm · 选择法宝', width: 180, fontSize: 14,
  fontFamilies: ['Noto Sans SC', 'Arial', 'sans-serif'], locale: 'zh', maxLines: 2
});
game.stage.addChild(description.display);
await description.ready;
description.set({ width: 120 });
await description.ready;
```

A candidate is one name, not a CSS expression; use the ordered `fontFamilies` array, or the single-name `fontFamily`, not both. The `fontFamily` of `createLabel` and `createAtlasLabel` is a CSS font family list instead, such as `'Georgia, "Times New Roman", serif'`: its names are quoted as the canvas takes them and its generic families, such as `sans-serif`, stay the browser's own faces; one name without a comma is that one family, as before. Font family selection uses the browser's actual font system; it does not prove glyph coverage or load fonts for an application. Add `@egret/engine/paragraph` and `@egret/runtime/paragraph` to a browser import map when using this path. The provider and cache load only when the first paragraph label is asked for.

**Changing numbers without changing their font texture.** Build one reusable, fixed-advance glyph page during setup, then use ordinary [bitmap text](bitmap-font.md). Each character is measured in the selected browser font and drawn once, with white fill, optional stroke and clear guard pixels. The atlas accepts 1–64 distinct Unicode code points, a pixel font size of 1–128 and optional ordered `fontFamilies`, `fontWeight`, `italic`, `strokeWidth` and `strokeColor`. It refuses an excessive page or repeated characters. Independent code points suit numbers, timers and similar short symbols, not scripts requiring contextual shaping. The returned `font` and `pages` are passed directly to `createBitmapText`. Subsequent text changes build only that existing bitmap-text mesh geometry; neither new font rasterization nor new font texture allocation is required. Different counters share the one immutable page. The page belongs to the specified scope (default game.scope); dispose all bitmap text borrowers before releasing the font with `dispose()` or ending its scope. The bitmap text's tint also tints its stroke. Pixel size is an atlas resolution, so scale the display to the needed stage size.

```js
import { createBitmapText } from '@egret/engine/bitmapfont';
const counters = await game.createGlyphFont({
  characters: '0123456789:/+-', fontFamilies: ['Arial', 'sans-serif'],
  fontSize: 32, fontWeight: 700, strokeWidth: 1, strokeColor: 0x182238
});
const score = game.scope.use(createBitmapText({ ...counters, text: '0/100' }));
score.display.scaleX = score.display.scaleY = 0.5;
game.stage.addChild(score.display);
score.text = '37/100'; // uses the same page
```

This opt-in path needs `@egret/engine/bitmapfont` in the import map. The controlled public regression in `tests/web/browser-game-text.test.mjs` checks measured wrap/clamp, family ordering and scope/intent behavior, legacy literal font spelling and 120 counter updates with no additional font rasterization. It is a behavior and resource-lifetime control, not a claim about native font coverage or hardware frame rate.

**Labels end with their display.** A label whose `display` is disposed, or taken off a parent that is then disposed, is ended at the next frame: its place in the text cache is given back. A display owned by another scope than its parent is taken off, not disposed, when the parent is disposed; that is the case this covers. `game.getLabelStatus()` ends such labels before it counts. After 500 labels under one parent were removed, the cache held no label's place, only the 31 rasters it keeps for reuse.

<<<<<<< HEAD
**A frame's images.** A frame draws from at most 4,096 different rectangles of images, of 1 GiB in all. How many of them the device holds at once is decided for you: images drawn before stay there and are not uploaded again, and one that does not fit is drawn at half its size, or left out, while the rest of the frame is drawn (see [page textures](shared-render-profile-contract.md#page-textures)). `game.getFrameUsage()` gives what the last frame drew from: `pages`, `regions`, `imageBytes`, the `limits`, and `refusedFrames`. A frame that holds more is not drawn, and the loop goes on: the last frame stays on the screen until one fits. With `onWarning`, the game is told when a frame comes within a fifth of a limit (`FRAME_IMAGES_NEAR_LIMIT`) and when a frame that holds more is not drawn (`FRAME_IMAGE_BUDGET`). A frame of more than 32 masks and other [render effects](filters.md#how-many-a-frame-draws), or of effects nested more than four deep, is not drawn either: it is told as `FRAME_EFFECT_BUDGET` and counted in `refusedFrames`. So is a frame with too many shapes, told as `FRAME_BUDGET_EXCEEDED`: more than 65,536 triangles, nodes or commands, 4,096 different drawings or 256 materials, shapes inside so many clips that it cannot cut them all, or effects over an area that needs more than 64 MiB of pixels. The warning's `cause` tells which. A frame the Host has no room for yet, or the device no memory, is skipped and drawn on a later beat. Through 7.4.0 a refused frame stopped the loop; a game that wants that can stop it in `onWarning`. The game is also told when labels hold four fifths of the text cache (`LABEL_CACHE_NEAR_LIMIT`) and when a label's words could not be drawn (`LABEL_NOT_DRAWN`). `play` also tells `PLAY_MADE_EVERY_FRAME` when its `update` made a text, a shape or a sprite in each of the last 60 frames, which should be made once and changed. With `backend: 'auto'`, `BACKEND_FALLBACK` tells that WebGPU is present but could not be used, so WebGL2 draws (see [how `'auto'` chooses](#how-auto-chooses)). `SHADER2D_COMPILE_FAILED` tells that a [custom shader](custom-shaders-2d.md) is wrong, so its objects are drawn without it. Each warning is told when it begins, not on every frame, and the engine writes nothing to the console. `game.drawFrame(frame)` draws a frame this way for a loop of the game's own.
=======
**A frame's images.** A frame draws from at most 4,096 different rectangles of images, of 1 GiB in all. How many of them the device holds at once is decided for you: images drawn before stay there and are not uploaded again, and one that does not fit is drawn at half its size, or left out, while the rest of the frame is drawn (see [how 2D textures are kept](2d-textures.md)). `game.prepareTextures(textures)` has pictures there before a frame draws them, `game.createWritableTexture(width, height)` gives one whose parts you replace, and `game.host.getTextureStatus?.()` tells where the memory is. A frame with more than 64 MiB of new pictures waits for up to 250 ms while they are sent: the last frame stays, and `drawFrame()` returns `undefined`. With `onWarning`, `TEXTURE_MEMORY_SHORT` tells that the device had no room. `game.getFrameUsage()` gives what the last frame drew from: `pages`, `regions`, `imageBytes`, the `limits`, and `refusedFrames`. A frame that holds more is not drawn, and the loop goes on: the last frame stays on the screen until one fits. With `onWarning`, the game is told when a frame comes within a fifth of a limit (`FRAME_IMAGES_NEAR_LIMIT`) and when a frame that holds more is not drawn (`FRAME_IMAGE_BUDGET`). A frame of more than 32 masks and other [render effects](filters.md#how-many-a-frame-draws), or of effects nested more than four deep, is not drawn either: it is told as `FRAME_EFFECT_BUDGET` and counted in `refusedFrames`. So is a frame with too many shapes, told as `FRAME_BUDGET_EXCEEDED`: more than 65,536 triangles, nodes or commands, 4,096 different drawings or 256 materials, shapes inside so many clips that it cannot cut them all, or effects over an area that needs more than 64 MiB of pixels. The warning's `cause` tells which. A frame the Host has no room for yet, or the device no memory, is skipped and drawn on a later beat. Through 7.4.0 a refused frame stopped the loop; a game that wants that can stop it in `onWarning`. The game is also told when labels hold four fifths of the text cache (`LABEL_CACHE_NEAR_LIMIT`) and when a label's words could not be drawn (`LABEL_NOT_DRAWN`). `play` also tells `PLAY_MADE_EVERY_FRAME` when its `update` made a text, a shape or a sprite in each of the last 60 frames, which should be made once and changed. With `backend: 'auto'`, `BACKEND_FALLBACK` tells that WebGPU is present but could not be used, so WebGL2 draws (see [how `'auto'` chooses](#how-auto-chooses)). Each warning is told when it begins, not on every frame, and the engine writes nothing to the console. `game.drawFrame(frame)` draws a frame this way for a loop of the game's own.
>>>>>>> engine/texture-residency

**Warnings for a tool.** A page whose `globalThis.__egretAgent` has a `warning(warning)` function is told every warning as well, whether or not the game gave `onWarning`. `tools/verify-game.mjs` puts one there before the game starts and lists what it was told as `engineWarnings` in its report, so an agent sees a frame near its limit, or text made every frame, that the game itself never asked to hear about. What that function throws is the tool's own and is not told.

**Insets and controls for a tool.** A page whose `globalThis.__egretAgent` has `insets` (`{ top, right, bottom, left }`, in CSS pixels of the window) has its game take them as the window's safe-area insets in place of the page's own, unless the game gave `insets`. A headless browser has no notch; `tools/verify-screens.mjs` stands in for one this way. A `play` game also calls the object's `controls(controls, { safe, canvas })`, about four times a second, with each node it takes taps on that is shown: its name and its rectangle on the page in CSS pixels. A node over the whole canvas, such as a modal view's backdrop, is left out, and so is each node it is drawn over. `safe` and `canvas` are rectangles of the page too. What either function throws is the tool's own.

**Fitting the canvas.** With `fit`, the game sizes the canvas inside its element now and whenever that element changes size, centred. The element needs a size of its own: one that takes its height from the canvas has nothing to fit to. With `'cover'` the canvas is larger than the element, which should hide what overflows. With `'cover'` and `'stretch'` the stage keeps its width and height in its own units. With `'contain'`, `'expand'` and the fixed modes of Egret 5 it follows [the plan of the screen](screen-fit.md): `game.screen` is the plan now, `game.onScreenChange(listener)` tells of a new one, and the stage takes the portrait size or, with `'expand'` and the fixed modes, fills the element. With `wholeScale: true` each unit is a whole number of device pixels, for pixel art. With `orientation`, a game made for one orientation is [shown a quarter turned](screen-fit.md#a-game-made-for-one-orientation) on a phone held the other way. Pointer places follow the canvas in every mode. While the element has no size, because it or an ancestor is hidden or it is not laid out yet, the canvas is left as it was in every mode, and it is fitted again when the element has a size.
 `game.frame` is the frame the loop draws, and `game.toStage(clientX, clientY)` turns a place on the page, as a pointer event of the page gives it, into a place on the stage.

**Touch targets.** A finger needs about 44 CSS pixels. `game.unitsPerCssPixel` is how many stage units one CSS pixel is as the canvas is shown now, and `game.padHitArea(node, cssPixels = 44)` gives a node a hit area at least that size, centred on what it draws and never smaller, so a 20-unit icon on a scaled-down phone canvas is still easy to press. The target includes the requested CSS square under ancestor scaling, reflection or rotation. Call it again after changing node or ancestor transforms, the drawn bounds, or the canvas size. A collapsed transform has no two-dimensional hit area on screen.

## Options

| Option | Meaning | Without it |
| --- | --- | --- |
| `canvas` | The canvas to draw on. The page gives it its size on the screen | Required |
| `width`, `height` | The size of the stage in the game's own units: whole numbers above 0 | Required |
| `backend` | `'auto'`, `'webgpu'` or `'webgl2'` | `'auto'` |
| `pixelRatio` | Canvas pixels for each unit of the canvas's own width | The device's ratio, at most 2; 1 with `wholeScale`, which takes no other |
| `clearColor`, `clearAlpha` | What a frame is cleared to | `0x000000` and 1 |
| `update(seconds)` | One step of the game, before each frame | No step |
| `onWarning(warning)` | Told of a frame near its limit of images, a frame not drawn for holding more images, effects or shapes than a frame may, labels near the limit of the text cache, words not drawn, and with `'auto'`, a WebGPU that could not be used: `{ code, message, usage?, cause? }` | Not told |
| `onError(error)` | Told of what stopped the loop, and of an error the Engine can only report, such as a listener of a tap that threw and so ended pointer input, or a listener of `onContextChange` that threw | The failure is thrown, or reported to the page, where the console shows it |
| `pointer`, `keyboard` | `false` leaves that input out | Both are made |
| `hover` | `true` makes hover and wheel input, as `game.hover`; its module is loaded only then | No hover input |
| `inputMaxNodes` | The most display nodes the pointer and hover input may visit to find what a contact is over, from 1 to 65,536: their `maxNodes`. A contact over more is reported and reaches nothing, and the input goes on | 65,536 |
| `stats` | `true` shows the panel | No panel |
| `fit`, `fitTo` | How the canvas fills an element: `'contain'` whole inside it, `'cover'` covering it, `'stretch'` to its shape, `'expand'` filling it with a stage that grows around the design, or as Egret 5's `'fixedWidth'`, `'fixedHeight'`, `'fixedNarrow'` and `'fixedWide'`. `fitTo` is that element | `'none'`, and the canvas's parent |
| `portrait`, `insets` | With a fit other than `'none'`, `'cover'` and `'stretch'`: the stage's size while the element is taller than wide, and what covers its edges in CSS pixels. See [Fitting a stage to a screen](screen-fit.md) | `width` × `height`, and the page's `safe-area-inset` values |
| `orientation` | With a fit other than `'none'`: `'landscape'` or `'portrait'` for a game made for one of them. A phone held the other way shows the game a quarter turned; beside a mouse it stays upright, in the middle of the element. See [A game made for one orientation](screen-fit.md#a-game-made-for-one-orientation) | `'any'` |
| `wholeScale` | With the same fits: a unit is a whole number of device pixels, the canvas is drawn at a pixel a unit and enlarged sharply, and the rest is bars | `false` |
| `autoStart` | `false` leaves the loop for `game.loop.start()` to start | The loop starts at once |
| `frameRate` | The most steps and frames a second, from 10 to 1000, from Engine 7.5.0 on; `game.frameRate` reads and changes it later. See [the frame loop](frame-loop.md#fewer-frames-a-second) | Every frame of the display |

What is not a valid option is refused with `BROWSER_GAME_OPTIONS_INVALID` before anything is made.

### How `'auto'` chooses

WebGPU when the browser has `navigator.gpu`, gives an adapter and makes a device of it; WebGL2 otherwise. This is asked before the canvas is touched, because a canvas holds one kind of context for good. The device made to ask is destroyed again at once, and the Host makes its own. Both ask the adapter for each block compression feature it offers (`texture-compression-astc`, `-bc` and `-etc2`), which [compressed 2D textures](compressed-textures-2d.md) use, so a device the Host could not make is found before the canvas is given to WebGPU. The answer is waited for at most three seconds, so a page whose request never settles, as in some embedded web views, starts on WebGL2 instead of waiting for ever. A WebGPU Host that then fails before it takes the canvas, because the browser's canvas format is not one it draws to or the canvas gives it no context, leaves the canvas to WebGL2 too.

When WebGPU is present and cannot be used in one of these ways (reading `navigator.gpu` throws, an adapter or device is refused or not given in time, or the Host fails before it takes the canvas), `onWarning` is told once, as the game is made, with `BACKEND_FALLBACK` and what went wrong as `cause`, and `game.backend` is `'webgl2'`. A page without `navigator.gpu` or without an adapter is not warned. The wait, and a WebGPU Host that fell back, count in `game.getStartupTiming().backendSelectMs`.

A WebGPU failure after the Host has taken the canvas, of its own device, its limits or its pipelines, still fails the call with the Host's error, since that canvas can no longer be given to WebGL2. `backend: 'webgpu'` asks nothing first and falls back from nothing: what fails is the call's failure. Where there is no adapter (a headless browser, for one), the browser itself may write "No available adapters." to the console while it is asked; the page did nothing wrong. A check that fails on any console error should give `backend: 'webgl2'`.

### A lost context or device

The browser can take a game's WebGL2 context or WebGPU device away: a driver reset, a restarted GPU process or a phone short of memory does. The WebGL2 Host restores its context when the browser gives it back. The WebGPU Host of a game makes a new device itself: the game owns the device, and its Host is made with [automatic recovery](resource-recovery-contract.md#stable-host-and-generation-recovery) wherever the page has the `GPUDevice` interface that recovery reads, as every browser with WebGPU has.

Meanwhile the loop goes on. Time, `update` and input advance and nothing is drawn; the browser may show the canvas empty until the Host is back. `onFrameTiming` reports such a turn as `retained`, and a frame that was being drawn as the loss came as `refused`, without an error. The first frame after the restoration is drawn whole, with its images uploaded again from the copies the Engine keeps, in `renderMode: 'on-demand'` too. On WebGL2, pointer and hover input wait from the loss until that frame: the pointer adapter suspends its input for the Host, the hover adapter leaves what is hovered with reason `viewport` and drops events, and the game ends both once it has drawn on the restored context. An input the application suspended itself with `setInteractive(false)` stays suspended. Kept layers become stale, as [below](#retained-gpu-backgrounds-opt-in). A loss that is not restored, because the WebGL2 Host's restore deadline passes or the WebGPU Host's one attempt to make a device fails, is told to `onError` as the failure of the next frame, and stops the loop.

**A page its player left.** The Hosts wait ten seconds for a lost context or device, and a WebGL2 Host waits thirty for a frame at the GPU to finish, before they give up and the game stops. Only the time the page runs in view counts. A player who was in another app, or whose computer slept, for however long, comes back to a game that goes on.

`game.onContextChange(listener)` tells of both ends: `'lost'` when the game's loop, or a frame the game is asked to draw, first finds the context or device gone, and `'restored'` once the game has drawn the first frame on the one its Host made again, with pointer and hover input resumed. A loss that ends before the game finds it is told with its restoration, `'lost'` just before `'restored'`. Kept layers are stale by then, and a game that places them bakes them again there. The call returns the listener's removal, and the listeners end with the game. A listener that throws is told to `onError`, or to the page, and the other listeners and the game go on. When `onError` throws as well, the page is told of both.

## The panel

```text
webgl2
fps 60.0  longest 17.1 ms
commands 6  draws 2  triangles 12
geometries 0  pages 0
pending 0  drawn 1204  skipped 3
```

| Line | Shows |
| --- | --- |
| `fps`, `longest` | Frames of the display a second, and the longest time between two of them, since the text last changed |
| `commands`, `triangles` | What the last drawn frame holds: its draw commands and the triangles they draw. A rectangle or an image is two triangles |
| `draws` | The draw calls the Host made for its last frame, from `host.getFrameDrawCalls()`: its batches, a pass for each effect and one to copy the frame to the canvas. Batching makes it smaller than `commands` |
| `geometries`, `pages` | The different mesh geometries and the different images of that frame |
| `pending` | Frames the Host holds that it has not finished |
| `drawn`, `skipped` | Frames the loop has drawn, and frames it skipped because the Host held two |

- **Commands are not draw calls.** A Host joins commands that follow each other on one image and one material into one draw. `commands` is what the Engine asked for; `draws` is how many draws the Host made of it.
- The text changes twice a second. The panel lies over the top left corner of the canvas and does not take the pointer: what is under it is still pressed.
- `game.stats.snapshot()` gives the same numbers to a program.

Without `createBrowserGame`, make the panel and tell it once for each frame of the display:

```js
import { createBrowserStatsPanel } from '@egret/engine/web/game';
const panel = createBrowserStatsPanel({ canvas, label: 'my game' });
// in the game's step:
panel.sample({ frame: lastDrawnFrame, pendingFrames: host.getStatus().pendingFrames, ...loop.snapshot() });
```

## When a game outgrows it

Everything the call makes is what the separate entries make. A game that needs a Host with its own limits, readback, several scopes, or a loop of its own makes those itself, as [what to import](entry-points.md) lists them, and does not use this entry. Nothing else in the Engine depends on it.

In a page without a bundler, the import map needs `@egret/engine/web/game` and what it loads: copy the map of the [starter](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/starter/index.html).

## Retained GPU backgrounds (opt-in)

Pass `staticLayers: true` to `createBrowserGame` or `play`. The game exposes `game.staticLayers` (under `game.browser.staticLayers` in Play) on WebGL2 and on WebGPU alike. It is absent without the option; keep the ordinary painter as a fallback. On WebGL2 this uses the Host's real [cached layer targets](webgl2-executor-contract.md#cached-2d-layers). On WebGPU the game makes its Host with `enableLayers`, and the Host keeps [the same layers](shared-render-profile-contract.md#kept-layers). Neither is a CPU canvas or a texture upload for each placement.

Use an Engine capture of a chunk or a static draw group, with transparent clear and no dynamic actors. The Host only accepts its documented layer recipe. For example, during initial setup with an isolated background on the stage:

```js
const cache = game.browser.staticLayers; // Play with staticLayers: true
if (cache) {
  const layer = cache.createLayer();
  const source = game.engine.captureSharedFrame({
    width: 128, height: 64, clearColor: 0, clearAlpha: 0,
    outputAlpha: 'premultiplied'
  });
  await layer.update(source);
  // Only after readiness: detach the source's display nodes from the live stage.
  game.world.removeChild(backgroundSource);
  cache.setPlacements([{ layer, x: 0, y: 0, width: 128, height: 64 }]);
}
```

The layers are composited in the array's painter order **before all ordinary stage draws**, at stage coordinates. Keep actors, interleaved occluders, UI and hit targets in the ordinary display tree. The cached layer is not a touch object and does not automatically follow camera/world transforms. On a camera move update only the placements. When a chunk changes, rebake that chunk using a new genuine capture, await `layer.update`, then reapply `setPlacements` (even if the positions stayed the same). A replacement retains the old ready texture until completion. Setting placements copies coordinates/effects, validates ready handles created by this cache, and wakes on-demand Play. See the Host contract for effect, blend, clipping, extent, placement and memory limits. An effect requires the game's effects option.

Before disposal, clear a layer from placements. On native context or device loss the layer becomes stale, and the game stops drawing it: at its next frame the placement is dropped and `revision` changes, and the game draws on without the layer. Rebake it from the retained source recipe once `game.onContextChange` tells `'restored'`, or after `cache.whenReady()`, and place it again. The game closes its Host and all its retained layers. No automatic display-tree snapshotting, arbitrary z-interleaving or partial framebuffer redraw is claimed by this bridge.

The public fixture `node tools/verify-play-static-layers.mjs <playwright-root> <chrome> <new-output>` compares initial, moved and edited cached pixels against direct rendering. The controlled browser game test also compares ordinary frame commands and upload bytes. These are scoped acceptance checks, not a phone frame-rate claim.

## Separate frame and Host observations

`createBrowserGame({ ..., onFrameTiming })` forwards the [frame-loop CPU timing](frame-loop.md) sample and distinguishes a `submitted` SDK frame from one `refused` for holding too much; the other outcome names are unchanged. On-demand retained frames continue advancing the simulation/clock without drawing. With `measureSharedFrames: true`, a WebGL2 game also enables its existing bounded native Host timing samples; read `game.host.getSharedFrameTiming()` after narrowing to the WebGL2 Host. That report contains native phase/serial timing, including submission, fence polling and retirement, not GPU execution duration. WebGPU does not provide that WebGL2-specific report. The diagnostic options do not change Host admission, resolution, update frequency or render policy. Use a short synchronous observer and retain a bounded history. Browser compositor scheduling and actual presentation need separate browser tracing.

**How much of a HUD was rebuilt?** Set `measureSharedFrames: true` on `createBrowserGame`, `play` or `createWorld3DOverlay`. Both WebGL2 and WebGPU expose a frozen `preparation` on each submitted `onFrameTiming` sample. Other outcomes omit it, including retained turns. For manual draws, `game.getFrameUsage().preparation` holds the last successful submission. It is absent before the first submission and when disabled.

- `cacheHits` and `cacheMisses` count individual geometry decisions. Each miss has one reason. A matching record may have dropped its geometry after repeated changes (`cacheMissDynamic`) or exceeded the replay budget (`cacheMissBudget`). Otherwise compare the predicted slot in order. It may lack an available record (`cacheMissAbsent`), have a different transform (`cacheMissTransform`), have different clipping (`cacheMissClip`) or differ in another input such as a texture or fill (`cacheMissChanged`). An insertion can shift the predicted slot. These counts describe lookup decisions and cannot identify changed scene nodes.
- `rebuiltVertices` counts freshly generated vertex rows, excluding copied rows. `batches` counts planned drawable batches including singletons. `reusedBatches` counts reused multi-draw buffers, even when some rows changed. Layer bakes, effect passes and presentation are outside these counts. The counters measure CPU preparation, independent of GPU execution time.
- Low-level shared Hosts also offer `const read = host.observeSharedPreparation?.()`. Calling it enables sampling for that Host's lifetime. `read?.()` returns the counts for the last completed ordinary batch plan, if available. Later submission can still fail. Use the browser game's timing outcome to attribute counts to submitted frames.

**Retained WebKit presentation.** WebGL2 on-demand games (including Play and the transparent World3D overlay) request `preserveDrawingBuffer: true` on WebKit browsers. A Windows Playwright WebKit sample presented the previous frame after a one-off draw with the default discard attribute, even though the SDK submission was accepted and GL reported no error. With the retained buffer, first paint and a later awaited texture are visible without a redundant draw; idle turns still submit nothing. Continuous rendering keeps the original discard attribute; WebGPU and non-WebKit browsers are unchanged. Retention can cost buffer memory/bandwidth; this screenshot regression does not measure physical iPhone performance. Low-level hosts keep the opt-in [attribute contract](webgl2-executor-contract.md).

**Stable WebKit resize.** In the same browser sample, resizing a visible WebGL2 backing made its presented canvas permanently blank despite subsequent successful submissions. WebKit BrowserGame, Play and transparent overlays in either render mode now keep the first admitted visible backing, while fit, portrait, input and the working texture follow the current logical frame. A size mismatch uses the existing GPU resolve in its selected color space, not a second pass or CPU readback. CSS stretches to the current screen dimensions; after a large aspect/size change, the original backing can limit final screen sharpness, until a new game creates a new backing. On-demand still submits only changed frames. Low-level hosts default to direct resizing and may explicitly choose stable resizing without exact-size readback.

`createBrowserGame({ ..., afterFrame })` forwards the synchronous frame-end hook to its own loop. It runs after the primary frame decision/submission, even when the current picture is retained or the Host is busy; `afterFrameMs` appears in configured timing samples. Manual `game.drawFrame()` is not a browser loop turn.

**Browser label compatibility.** `createLabel` and `createAtlasLabel` use the Canvas text provider with `{ compatibility: 'game-labels' }`. On browsers that omit optional Canvas state properties, a fresh canvas uses the standard defaults; the element language is set from the label locale. Missing alpha or color-space reporting is accepted only for the default transparent sRGB surface, while an explicit incompatible report still fails. The provider retains native measurements and exact RGBA byte checks. This mode has a separate cache identity; the default low-level `createCanvasTextRasterProvider()` keeps strict WC1 state validation. Font availability and glyph coverage remain the caller's responsibility.
