# Play: a whole small game from one call

English | [简体中文](../../Cns/docs/play.md)

`@egret/engine/play` is where a game starts. One call makes the canvas, fits it to the page and runs the loop, and the game it gives back has the parts most games write for themselves: keys and a pointer to ask each frame, sound effects made in code, overlap tests, timers, text, tweens, bursts of particles, a shake, a flash and a hit stop. A game needs no image, sound or font file.

It is built from the public entries ([the browser game](browser-game.md), [audio](audio.md), [the game kit](game-kit.md), [Graphics](graphics.md)), which stay there for what it does not cover.

**What is checked.** Options, the sound effect recipes and their samples are checked in Node. In headless Chromium on software WebGL2, the game below started, drew, took keys and the pointer, broke bricks, played its effects and showed its centred text. That original full-game run did not cover hardware GPUs.

On November 18, 2026, the contract repairs based on main `ec17a5a2` passed on Windows Edge 157.0.4341.60 / RTX 5090 Laptop and Galaxy Z Fold7 / Android 17 / Chrome 157.0.8103.78 / Adreno 830, each with explicit WebGPU and WebGL2 and no software fallback. OS samples showed Edge in the foreground during capture; the phone stayed awake and unlocked during capture. Protocol mouse/touch on the actual devices changed the centre pixel from RGBA `255,32,64,255` to `32,255,96,255` on all four combinations. Pause, zero scale, half/eight-times scale, hit-stop, callback pause, loop stop/start and callback disposal passed in bounded public-SDK fixtures. Pending timers survived loop restart, and no chained callback ran after disposal. This does not qualify the complete games, audio audibility or performance.

## A game

```js
import { play } from '@egret/engine/play';

const W = 480, H = 320;
let paddle, ball, bricks = [], score = 0, label, vx = 150, vy = -180;

await play({
  width: W, height: H, background: 0x101828,
  setup(game) {
    paddle = game.rect(W / 2, H - 20, 70, 10, 0x8fa8ff);
    ball = game.circle(W / 2, H - 60, 6, 0xffffff);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 8; c++)
        bricks.push(game.rect(40 + c * 57, 40 + r * 20, 50, 14, [0xff4d6d, 0xffa64d, 0xffe14d, 0x7be069][r]));
    label = game.text('Score 0', { x: W / 2, y: 6, size: 18, align: 'center' });
  },
  update(dt, game) {
    paddle.x += game.keys.axis().x * 300 * dt;
    if (game.pointer.down) paddle.x = game.pointer.x;
    ball.x += vx * dt;
    ball.y += vy * dt;
    if (ball.x < 6 || ball.x > W - 6) { vx = -vx; game.sfx.play('bounce'); }
    if (ball.y < 6) { vy = -vy; game.sfx.play('bounce'); }
    if (vy > 0 && game.overlaps(ball, paddle)) { vy = -vy; game.sfx.play('jump'); }
    const hit = game.hits(ball, bricks);
    if (hit) {
      bricks = bricks.filter(brick => brick !== hit);
      game.burst(hit.x, hit.y, { color: 0xffe14d });
      game.remove(hit);
      vy = -vy;
      label.text = 'Score ' + (score += 10);
      game.sfx.play('coin');
      game.shake(4, 0.15);
    }
    if (ball.y > H) { ball.y = H - 60; vy = -180; game.flash(0xff2040); game.sfx.play('hurt'); }
  },
});
```

That is the whole game. `setup` builds it; `update` runs once a frame with the seconds since the last one. `update` is not called until `setup` has returned, or the promise it returns has resolved, so everything `setup` makes is there.

## Options

| Option | Meaning | Without it |
| --- | --- | --- |
| `width`, `height` | The size of the stage in the game's own units: whole numbers above 0. The canvas is scaled to fit and keeps this shape | Required |
| `background` | The colour a frame is cleared to, and that behind the canvas of a stage that fills the window | Black |
| `transparent` | `true` clears a frame to nothing, so what the page has under the canvas shows through | The background is drawn |
| `passThroughTo` | With `transparent: true`, the canvas underneath that receives pointer events in empty areas | Play keeps browser input |
| `audio` | Built-in effects and music. `true` requires Web Audio; `false` leaves sound to the game | Automatic when a live Web Audio constructor is available |
| `setup(game)` | Builds the game; may be `async` | Nothing is built |
| `update(seconds, game)` | One step of the game | No step |
| `parent` | An element to put the canvas in. It fills the element's width; an element with no height of its own takes the stage's shape | The game fills the window |
| `canvas` | A canvas of the page to draw on, left where it is | One is made |
| `onError(error)` | Told of what stopped the game | It is thrown where the console shows it |
| `onWarning(warning)` | Told of a frame near its limit of images, a frame not drawn for holding more, words not drawn, and text, shapes or sprites that `update` made in each of the last 60 frames (`PLAY_MADE_EVERY_FRAME`); see [the browser game](browser-game.md) | Not told |
| `onFrameTiming(sample)` | Optional CPU timing observer of the actual Play loop: update, decision, Host admission, preparation, rendering and `submitted`, `refused`, `retained`, `backpressure` or other outcomes; see [browser timing](browser-game.md) | No measurement |
| `afterFrame()` | Synchronous work after the actual 2D browser turn, including retained/refused frames; for independent presentation surfaces | Not called |
| `frameRate` | The most updates and frames a second, from 10 to 1000; `game.frameRate` changes it later. See [Fewer frames a second](#fewer-frames-a-second) | Every frame of the display |
| `seed` | The seed of `game.random` | A new one each time |
| `saveKey` | The name `game.save` keeps its values under | The page's path |
| `semantics` | A tree from `createUiSemantics` of `@egret/engine/ui/semantics`: views of `game.show` add their named parts to it, and it is published at the end of every frame, for a [UI tester](ui-testing.md) and for assistive technology | No tree |
| `backend` | `'auto'`, `'webgpu'` or `'webgl2'` | `'auto'` |
| `webgl2PageBatching` | WebGL2 2D batching: `'single-page'` skips the multi-page shader entirely during startup and rendering. Preserves draw order and effects, but can submit more draws across texture pages. Ignored on WebGPU; choose after measuring startup and frames. | `'multi-page'` |
| `pixelRatio` | Positive multiplier for the 2D drawing buffer. The stage, layout, input and semantic bounds use the same logical units at every density. `'screen'` draws as many pixels for a unit as it covers on the screen when the game begins, rounded up, so words and pictures stay sharp in a large window. A very large screen gets a little less, so that an effect on the whole stage still fits a frame. On a `canvas` of the page it is as when not given | Browser device pixel ratio, capped at 2 |
| `inputMaxNodes` | The most display nodes the pointer input may visit to find what a contact is over, a whole number from 1 to 65,536: the [browser game](browser-game.md)'s `inputMaxNodes`. A contact over more is reported and reaches nothing, and the input goes on | 65,536 |
| `blendSpace` | How translucent things mix: `'srgb'` as a 2D canvas and Egret 5 do, so white at 10% over a dark ground is a faint white; `'linear'` mixes light, and the same white looks stronger | `'srgb'` |
| `fit` | `'expand'` fills the window: the same scale, and the stage reaches past `width` × `height` to the edges. `'fixedWidth'`, `'fixedHeight'`, `'fixedNarrow'` and `'fixedWide'` fill it as Egret 5 did. See [Screens of any shape](#screens-of-any-shape) | `'contain'`: bars where the window has another shape |
| `wholeScale` | `true` for pixel art: a unit is a whole number of device pixels, drawn at `pixelRatio` 1 and enlarged sharply. Only for a canvas of `play`'s own | `false` |
| `uiScale` | `{ min, max }`: the CSS pixels a unit that the views of `game.show`, `confirm`, `hints` and `loading` keep, apart from the game. A large design on a small phone gets larger views, a phone design on a desktop smaller ones; `game.uiScale` says how much, and a view with `uiScale: false` keeps the game's scale. See [Views at their own size](ui-views.md#views-at-their-own-size) | The game's own scale |
| `portrait` | `{ width, height }`: the stage while the window is taller than wide | `width` × `height` either way |
| `orientation` | `'landscape'` or `'portrait'` for a game made for one of them. A phone held the other way shows the game a quarter turned, filling the screen; beside a mouse it stays upright, in the middle. See [A game made for one orientation](screen-fit.md#a-game-made-for-one-orientation) | `'any'` |
| `insets` | `{ top, right, bottom, left }` in CSS pixels: what a notch, rounded corners or a home bar cover | The page's `safe-area-inset` values |
| `arrange(game)` | Places what depends on the screen: called after `setup` and whenever the window changes size or turns | Nothing moves |

Options that cannot make a game are refused with `PLAY_OPTIONS_INVALID`; the message ends with which one.

`onFrameTiming` receives a frozen sample per active browser callback, even for retained or refused 2D frames. The observer does not control the loop: exceptions in it are ignored. CPU submission is not GPU completion or display presentation. Avoid costly work in the observer.

For layered World3D and 2D, `afterFrame` can submit an independent 3D canvas after Play makes its 2D decision without creating a separate RAF. Advance animations, particles and marker projection on the normal clock; do not run simulation here. The callback executes on the active Play loop only; keep it synchronous and honor scene cancellation yourself. Unlike diagnostic `onFrameTiming`, errors stop the loop. `afterFrameMs` reports its CPU time separately from 2D `renderMs`, only when configured.

## Retaining a static 2D frame

```js
const game = await play({ width: 1280, height: 800, renderMode: 'on-demand', setup });
game.invalidate();
```

On-demand drawing retains the last submitted frame when the display tree and canvas are unchanged. Mouse, touch and keyboard input and canvas resizing request a fresh draw. A game starts with one frame: the first notice of the canvas's size, which is the size that frame was drawn at, requests none. Asynchronous images and prepared text appear when ready. Call `game.invalidate()` when a source outside the display tree changes. The clock, input and the application's `update` run at the normal cadence. A moving sprite or a tween draws as it changes. Continuous drawing is the default for `play` and remains the drawing mode for `play3d`.

Build the workspace and run `node examples/play/verify-demand-render.mjs <Playwright index.mjs> <new output.json> [webgl2|webgpu] [Chromium executable] [software|hardware]`. The fixture measures submitted frames and checks the first frame, input, resize, asynchronous resources, text and tween pause and resume. A window that should be idle is measured once the loop has stopped drawing and putting off frames: a frame asked for while the Host was busy is drawn later, and a slow Host can put it off for many animation frames. With `webgpu`, the fixture first screenshots a plain WebGPU canvas. A browser that shows none, such as headless Chromium on SwiftShader, still has every frame case checked, and the run ends `INCOMPLETE` rather than passing.

On Windows Chrome for Testing 157.0.8103.6, with a 1280 × 800 browser viewport and a 640 × 400 design, the fixture recorded 31 submissions in a 30-interval idle window with continuous drawing and zero in on-demand mode. Both windows had 31 engine steps. This held on SwiftShader WebGL2 and the NVIDIA Blackwell WebGPU adapter. Mouse, touch, Space, resize, explicit redraw, texture readiness and text readiness each brought back drawing. A paused tween produced zero submissions and resumed to its target. The synthetic software WebGL2 idle P95 was 4.2 ms in both modes. The title-screen workload of an external game, phone browsers and software WebGPU performance require separate measurements.

## Fewer frames a second

```js
const game = await play({ width: 720, height: 1280, frameRate: 30, setup, update });
// 30 or 60, as the player chose it in the game's settings:
game.frameRate = game.load('frameRate', 30);
```

Without `frameRate` the game steps and draws on every frame of the display, 120 times a second on a 120 Hz phone. With `frameRate: 30` it takes at most 30 of them a second, which spares the battery and keeps the phone cooler. Engine 7.5.0 and later have it.

- **The game goes as fast as before.** `update(seconds)` is given the time since the update before, and tweens, timers and sound go by the clock. What moves by a fixed amount an update goes half as fast at 30 as at 60: multiply by `seconds`.
- **It is a setting, not a part of a round.** Set `game.frameRate` at any time; `undefined` is no limit, and `game.restart()` keeps it. What is not a number from 10 to 1000 is refused with `PLAY_OPTIONS_INVALID`.
- **Input does not wait.** A press or a drag is handled as it comes, and a press shorter than the time between two updates is still in the next one. A gamepad is read once an update.
- **Menus keep their pace.** Those of [`createSkinUi`](skin-ui.md) go by their own time, also while the game is paused.
- **It goes with `renderMode: 'on-demand'`.** The clock and `update` run as often as the limit allows, and a frame is drawn when something has changed.

[`play3d`](play3d.md#options) takes no `frameRate`: its world is drawn on every frame of the display. A native player of the Runtime SDK goes by [`nativeFrameRate`](rsdk-native-full-runtime.md#r6-native-frame-target) in the project's manifest; there `game.frameRate` keeps what it is given and changes nothing. [The frame loop](frame-loop.md#fewer-frames-a-second) tells which frames are taken, and what was measured.

## Screens of any shape

A phone is held either way, a window is any shape, and a notch or a home bar covers part of the screen. Three rules cover these, the same for every game:

1. **The design is always whole.** `width` × `height` is shown at the scale that fits it, whatever the window's shape. With `fit: 'expand'` the stage then reaches to the window's edges, so a wider phone shows more of the stage at the sides rather than bars; `(0, 0)` stays the design's corner, so a game laid out for its size stays in the middle.
2. **A portrait size for a tall window.** With `portrait: { width: 1080, height: 1920 }` beside `width: 1920, height: 1080`, the stage takes the portrait size while the window is taller than wide. The two share their short side, so a button is as large on the screen held either way.
3. **Edges come from the safe part.** `game.screen` is what the window shows and `game.safe` the part of it nothing covers, both in the game's units. What belongs at an edge (a score, a pause button, a stick) is placed from `game.safe` in `arrange`, which is called after `setup` and again whenever the window changes size, the phone turns or the safe part moves.

```js
const game = await play({
  width: 1920, height: 1080, portrait: { width: 1080, height: 1920 }, fit: 'expand',
  setup(g) {
    score = g.text('0', { size: 48 });
    pause = g.button('II', { x: 0, y: 0, width: 96, height: 96 }, () => g.pause());
  },
  arrange(g) {
    score.x = g.safe.x + 32; score.y = g.safe.y + 24;
    pause.x = g.safe.x + g.safe.width - 64; pause.y = g.safe.y + 64;
  }
});
```

**Pins hold a node there without `arrange`.** `game.pin(node, { right: 16, top: 16 })` holds a node of the `ui` layer against the edges of `game.safe`, or of `game.screen` with `{ area: 'screen' }`:

```js
setup(g) {
  g.pin(g.text('0', { size: 48 }), { left: 32, top: 24 });
  g.pin(g.button('II', { x: 0, y: 0, width: 96, height: 96 }, () => g.pause()), { right: 16, top: 16 });
  g.pin(g.rect(0, 0, 600, 12, 0x88ccff, g.ui), { bottom: 0, centerX: 0 }, { area: 'screen' });
}
```

- **A pin per axis.** On each axis it takes one of `left`, `right` and `centerX` across, and one of `top`, `bottom` and `centerY` down: a distance in from that edge or from the middle. An axis without one is left as it is.
- **The box is what is placed.** The node's box, children, scale and turn included, is placed at once. It is placed again when the screen changes or the box changes size, as when a score's words grow.
- **Between, the game may move it.** A bounce or a slide is not undone until the next change.
- **The handle.** `pin.set(edges)` holds the node elsewhere at once, and `pin.dispose()` lets it go. A node that ends is let go by itself.

The same arithmetic, for a game of its own, is `pinBox` in [Fitting a stage to a screen](screen-fit.md#pinning-a-box-to-the-edges).

**A game that works one way only** takes `orientation: 'landscape'` or `'portrait'` in place of a second design. On a phone held the other way it is shown a quarter turned, and the player turns the phone. `game.screen`, `game.safe`, the pointer, the sticks, buttons, views and text fields are turned with it, and `arrange` is called; HTML of the page's own over the game is not turned. [A game made for one orientation](screen-fit.md#a-game-made-for-one-orientation) has the rules.

`game.orientation` is `'portrait'` or `'landscape'`, and `game.width` and `game.height` are the design that applies now. Boxes of words, menus, notices and the touch stick are placed in `game.safe` on their own. A page gives `safe-area-inset` values only when its viewport meta tag says `viewport-fit=cover`; `insets` gives them where a page or a host knows better. [Fitting a stage to a screen](screen-fit.md) has the arithmetic, for a game that fits its own stage.

## Embedding a game alongside page controls

Pass `parent` or a page-owned `canvas` to give the game its own keyboard focus. Click the canvas or Tab to it to play. By default Tab and Shift+Tab continue through the page, and a focused HTML button gets its normal Space or Enter activation. Leaving the canvas releases held keyboard keys, even if the key is released later over another element. When neither option is supplied, the game keeps its window-wide keyboard shortcuts, including Tab.

A game can explicitly claim a browser shortcut for gameplay: `const release = game.keys.claim('Tab', () => playing)`. While the predicate is true and the game has keyboard focus, the shortcut is admitted to the gameplay key snapshot rather than a nonmodal view or page navigation. An active modal or question takes precedence. When the predicate is false, native view focus and ordinary embedded page navigation are unchanged. The returned function removes this claim; a restart or disposal removes the game's registrations.

An embedded canvas with no `tabindex` gets `0` while the game is open. An explicit value such as `-1` is respected. For a decorative stage whose interaction is entirely in HTML, mark its container `inert`. With `transparent: true`, both the rendered surface and the engine-created holder let the page show through. A caller-provided canvas keeps its own styles.

In a browser, `transparent: true` alone leaves input with Play. To let a player drag a scene through gaps in the interface, position the Play canvas over the scene canvas. Set `PlayOptions.passThroughTo` to that lower canvas. It must be a different `HTMLCanvasElement` already connected to the same document.

```js
const game = await play({
  width: 960, height: 540, canvas: uiCanvas,
  transparent: true, passThroughTo: sceneCanvas
});
```

A press in empty space over the scene goes to the lower canvas. A press on a control stays with Play. The layer that received the press keeps the drag even when the pointer crosses a button. Play dialogs also block input to the scene. Forwarded events are copies with `isTrusted === false`. Use an original user gesture for browser actions that require one.

Omit this option on [native desktop WebGPU](world3d-pc-webgpu.md). Its overlay already routes empty areas to the main canvas. Mini games, `play3d` and `play3dAttached` reject the option.

For a fixed-ratio game, use `fit: 'contain'` and pass the logical stage width and height to `createBrowserSemantics({ semantics, canvas: game.canvas, width, height })` from `@egret/engine/web/semantics`. The projection measures the fitted canvas inside the letterbox. Positive axis-aligned CSS scaling and translation on its ancestors are supported. Call `projection.sync()` after changing an ancestor’s CSS transform without resizing it. Surfaces that the page rotates, skews, reflects or shows in perspective are refused. A canvas that the engine turns for [`orientation`](screen-fit.md#a-game-made-for-one-orientation) is followed.

Run `pnpm example:browser --port 4173` and open `/examples/play/index.html?game=semantic-letterbox` on the local server for the fixed-ratio workshop example in `examples/play/semantic-letterbox.mjs`. The sample uses a 640 × 360 stage and a 480 × 270 drawing buffer. In `play3d`, `pixelRatio` controls the foreground UI. The 3D background uses its own quality settings.

## Retained GPU backgrounds

For a scene with static background chunks, `staticLayers: true` gives `game.browser.staticLayers`, on WebGL2 and WebGPU alike. Bake a transparent Engine capture once, detach its live source nodes and set the placements. This composes the retained GPU textures beneath the ordinary world and UI; camera movement can change the placements without rebuilding the background. Setting placements, including after a completed replacement bake, wakes on-demand rendering. See [the browser game layer contract](browser-game.md#retained-gpu-backgrounds-opt-in) for the limits, fallback and lifecycle. Play without the option keeps its existing path.

## Drawing

| Call | Gives |
| --- | --- |
| `game.rect(x, y, width, height, color, layer?)` | A filled rectangle whose **middle** is at (x, y) |
| `game.circle(x, y, radius, color, layer?)` | A filled circle whose middle is at (x, y) |
| `game.sprite(g => …)` | A sprite with what the function draws: `g` is its [Graphics](graphics.md), as in `g.beginFill(0xff0000).drawRoundRect(-20, -10, 40, 20, 6).endFill()` |
| `game.text(words, { x, y, size, color, align, bold, stroke })` | A line of text; see below |
| `game.button(words, { x, y, width, height, color }, onTap)` | A button in the `ui` layer, its middle at (x, y), with its words centred on it; `button.label.text` changes them |
| `game.remove(sprite)` | Takes it, and what is in it, off the stage at once and ends it when the update is over. Removing it twice does nothing |
| `game.toFront(sprite)` | Puts it in front of the others of its layer |

Each gives a sprite. Set `x`, `y`, `rotation` (degrees, clockwise), `scaleX`, `scaleY`, `alpha` (0 to 1) and `visible` on it at any time, read its `width` and `height`, and add properties of your own (`enemy.hp = 3`). A colour is a number, `0xRRGGBB`. A removed sprite may still be set until the update it was removed in is over, so a loop that still holds it does not fail; after that, setting it throws `OBJECT_DISPOSED`, and `sprite.isDisposed` is true.

A sprite turns and scales about its own origin: the middle of a `rect` or a `circle`, and the point (0, 0) of what a `game.sprite` draws. So a card flips about its middle by tweening `scaleX` to 0 and back. Sprites are drawn in the order they were made, later ones in front. To change what a sprite looks like, draw it again: `sprite.graphics.clear().beginFill(0x00ff00).drawRect(-10, -10, 20, 20).endFill()`.

`game.world` is the layer these are drawn in. `game.ui` is a layer over it that stays put; pass it as the last argument, as in `game.rect(240, 20, 480, 40, 0x000000, game.ui)`, for a bar or a panel. Any sprite can be given as the layer: what is made in it moves, turns, fades and is removed with it. `game.view.x` and `game.view.y` say which part of the world is seen, so a level wider than the stage scrolls by `game.view.x = hero.x - game.width / 2`.

**Text.** `const score = game.text('Score 0', { x: 240, y: 8, align: 'center' })` is drawn in the `ui` layer and can be used at once; set `score.text = 'Score ' + n` (a number is taken as it is) whenever it changes. `align` says which part of the words `x` is: `'left'`, `'center'` or `'right'`. `size` is 24 and `color` white unless given; `score.color` and `score.size` change them later. `y` is the top of the words, or their middle with `baseline: 'middle'`. A `\n` in the words starts a new line. `{ layer: 'world' }` puts a text in the world, as for a number that floats up from a hit, and `{ layer: tile, align: 'center', baseline: 'middle' }` puts it on a sprite, at the sprite's origin, to move with it. A text is a sprite, so it can be moved, faded, tweened and removed like one. The letters are the page's own fonts, which have Chinese, Japanese and Korean where the device does. The words of all texts are drawn on a few shared pages, so a hundred short texts on one screen are within what a frame may hold. `{ vertical: true }` writes the words top to bottom, in columns from right to left, for a title or a seal. Marks such as `，。（）《》「」` turn to their upright forms, a `\n` starts a new column, and `{ vertical: { column: 4 } }` puts at most four characters in a column. `align` and `baseline` place the whole block, and `text` stays the words as given. This is the simple form: one character under another, in straight columns for Chinese and Japanese, whose characters are of one width. Latin letters stand upright and are not turned, and a paragraph does not yet lay out vertical text or give its columns' geometry. `verticalPlayWords(words, column)` gives the rows the text draws.

Use `fontFamily`, `fontWeight` (1–1000; takes precedence over `bold`) and `italic` to style the short raster text. `fontFamily` is a CSS font family list, such as `'Georgia, "Times New Roman", serif'`: each character is drawn by the first family the device has that draws it, and a generic family such as `sans-serif` is the browser's own face. A text that names none takes `game.fontFamily`, which the option `fontFamily` of `play` gives (`'sans-serif'` unless given) and which the game may change; buttons, views, hints and questions take it too, and a text keeps the font it was made with. A text's `width` and `height` are its words' from the moment it is made, measured in its font as the words will be drawn, so `score.scaleX = 120 / score.width` fits it at once; until its words are drawn, a child that is never drawn stands where they will be. A text hidden on the stage, by `visible` or by an `alpha` of 0 on it or on what holds it, keeps its words drawn, so a panel shows them on the frame it is shown; the hidden texts keep at most 1,048,576 device pixels of words (4 MiB), those last shown first, and the others give theirs back until they are shown. A text taken off the stage gives its words back and draws them again when it is put back. `await score.ready` waits for the current text/color/size revision to be ready; read the promise again after an update. A pending revision superseded or removed before completion rejects with `AbortError`, as does one of a text that gives its words back. Build the workspace, then run `node examples/play/verify-text-size.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute Chromium executable>`: at pixel ratios 1 and 2 it reads each frame back as it is submitted and checks that a text measures its words when it is made as when they are drawn, that the default face is the generic `sans-serif` and a list draws in its first face, that a text fitted as it is made stays in its box, that an outline and a shadow count in the size, stay with new words and leave the letters in place, that a panel hidden by `visible` or `alpha` shows its words on the frame it is shown, the budget of hidden texts, and a text taken off the stage and put back. Readiness is not a presented frame fence. Axis-aligned UI label raster origins are aligned to backing pixels; the authored sprite positions and world text remain continuous.

`stroke` draws an outline that reaches that many stage units past the letters, from 0 to 512, in `strokeColor`, black unless given: `game.text('Lv. 12', { bold: true, color: 0xffe8a0, stroke: 3, strokeColor: 0x5a2a10 })` stays readable over a busy picture. It is what `stroke` is on a `TextField` of Egret 5. `shadow: { color, alpha, offsetX, offsetY, blur }` puts a shadow under the letters and their outline; only `color` must be given, and a `blur` without an offset is a glow. New words, another colour and another size keep both, and `label.stroke`, `label.strokeColor` and `label.shadow` change them later, `undefined` taking a shadow away. Both count in `width` and `height`, and neither moves the letters, whatever `align` and `baseline` are. They are part of the picture of the words and cost no extra draw. The iOS, Android, HarmonyOS and desktop hosts draw the outline and leave the shadow out.

For a non-actionable HUD readout, `game.text(0, { retainLastText: true })` keeps its last committed glyphs while the next words are rasterized. The atlas has one request in flight per text; late assignments coalesce to the latest words, so a continuously changing number can make intermediate visible progress instead of all revisions cancelling one another. The visible words may briefly lag the current `text` property. The current revision’s `ready` still refers to the latest assignment, not the old pixels, and an older pending promise still rejects with `AbortError`. Empty words, a change of color, size, outline or shadow, a text that gives its words back or is removed, and an unrecoverable preparation error do not retain the old picture. Do not enable this option for text that describes an action or a safety-critical status. Ordinary text and button captions retain strict replacement; readouts that change every frame may also use the [generated fixed glyph font](browser-game.md).

## Input

| Ask | Answer |
| --- | --- |
| `game.keys.down('left', 'a')` | Whether any of these keys is held |
| `game.keys.pressed('space')` | Whether it went down since the last update |
| `game.keys.released('space')` | Whether it came up since the last update |
| `game.keys.axis()` | The arrows and WASD as `{ x, y }`, each from -1 to 1, y down, of length 1 at most; a gamepad's left stick counts as well |
| `game.keys.look()` | A gamepad's right stick as `{ x, y }`, for looking or aiming; 0 and 0 without a pad |
| `game.keys.gamepad()` | The first connected controller from Play's latest successful active sample, as the read-only live `GamepadPad` from [Gamepads](gamepad.md). Returns `undefined` before a sample, with no controller, after a failed read, while hidden or blurred, or after disposal |
| `game.pointer.x`, `.y` | Where the mouse or finger is, in the game's units (those of the `ui` layer); it follows the mouse with no button held |
| `game.toStage(x, y)`, `game.fromStage(x, y)` | A place in the game's units as a place on the stage, as `localToGlobal`, `globalToLocal` and hover events give it, and back. With `fit: 'expand'` they differ by where the design is on the stage: on a 390 × 844 phone, a 720 × 1280 design starts 139 units down |
| `game.pointer.down`, `.pressed`, `.released` | Whether a button or finger is down, went down, or came up |
| `game.pointer.buttons`, `.pressedButtons`, `.releasedButtons` | The mouse button bitmasks on the game surface: 1 primary, 2 secondary, 4 auxiliary, with edge bits retained until the next update |
| `game.pointer.swipe` | `'left'`, `'right'`, `'up'` or `'down'` in the update after a swipe ends |
| `game.pointer.over(sprite)` | Whether the pointer is over what the sprite draws |
| `game.pointer.dx`, `.dy` | How far the mouse moved since the last update, in pixels of the screen, also while it is locked |
| `game.pointer.wheel` | The turns of the mouse wheel since the last update, above 0 towards the player. The page does not scroll under the game |
| `game.pointer.lock(options?)`, `.unlock()`, `.locked`, `.lockPending` | Requests pointer lock on the canvas from a trusted gesture; `lock` returns a Promise whose result has `status: 'locked' | 'denied' | 'canceled' | 'unavailable'`. `unlock` cancels and releases it; Escape gives the mouse back |
| `game.onTap(sprite, () => …, { name })` | Calls the function when the sprite is tapped or clicked. Where sprites overlap, the one in front gets the tap. A sprite with children and no `hitArea` of its own is hit anywhere in its bounds, its children included, as they move; one that draws itself and has no children is hit on what it draws. With `name`, the sprite is also a button of that name in `semantics`, where it is drawn, left out while it is hidden, gone with it; activating it there taps it. The function may be `async`; what it throws, at once or later, stops the game as what `update` throws does |
| `game.gestures(sprite, { hold, doubleTap, drag, swipe, pinch })` | A long press, a double tap, a drag with its steps, a swipe and a two-finger pinch on the sprite, each told once, in game units; returns a function that stops them. A press that became a drag or a long press is no tap. A sprite with children and no `hitArea` is hit in its bounds, as for `onTap`. [Gestures](gestures.md) has the thresholds |
| `game.show(description, { state, bind })` | A screen described as data: panels, rows and columns of texts, buttons, bars and toggles, placed in `game.safe` and again when the screen changes, with portrait parts for a phone held upright. `bind` keeps named parts to `state`, read every frame, and answers presses. Returns the view: `get(name)`, `rect(name)`, `show()`, `hide()`, `close()`. [Screens as data](ui-views.md) has the parts and the bindings |
| `game.confirm(question, { yes, no, title, skin, noColor })`, `game.hints(list)`, `game.loading(tasks)`, `game.badges`, `game.compact(n)`, `game.request(send)`, `game.device` | A question answered yes or no, with wrapping safe-area text and optional theme, a bar naming keys in the words of the player's device, counted loading, red dots that add up, short numbers (12.3K, 1.2万) and a request a button cannot send twice. See [Parts most screens need](ui-views.md#parts-most-screens-need) |
| `game.dragAndDrop()` | `.source(sprite, { data, ghost })` and `.target(sprite, { drop, accepts, hover })`, each returning its removal, and `.dragging`. The dragged sprite stays put while the picture `ghost` makes follows the finger over everything; the innermost target that accepts the data takes it |

A tap callback can accept a `PlayTapActivation`. It provides pointer `source`, `pointerId`, real Stage coordinates, local coordinates where invertible, and the original display-object `target` and listener `currentTarget`. Semantic activation has no pointer coordinates. Tap events still bubble by default; call `stopPropagation()` synchronously to prevent further ancestors from receiving the tap. See [declarative view activations](ui-views.md#bindings) for the corresponding view binding.

A key is `'left'`, `'right'`, `'up'`, `'down'`, `'space'`, `'enter'`, `'escape'`, `'shift'`, a letter, a digit, or a `KeyboardEvent.code` such as `'KeyQ'`. The arrows and Space do not scroll the page while the game runs. Before the mouse has moved, the pointer is at the middle of the stage. `game.pointer.pressed` is true for a press on the stage that no button and no sprite with `onTap` is under: a press on one of those is theirs alone, so a game that places something wherever the stage is pressed does not place it under its own buttons. `game.pointer.down` stays true while the owning pointer is held, including a press on a button. The mouse bitmasks also report simultaneous mouse buttons and independent releases, including while locked. They are the mouse's alone: the mouse events a browser sends after a finger's tap or a pen's press, for pages that know only the mouse, leave them unchanged, so a tap is one press, in `pressed`, and not also a press of the primary button. Until December 10, 2026 those events set the primary bit as well, and a game that read both was pressed twice by one tap. PL14 of `tests/web/play.test.mjs` checks this in Node with events in the order a touch screen's browser sends them; no phone or tablet has been run for it. A lock transition, pointer cancellation, window blur, or hidden page clears the button snapshot. These are input facts, not a second UI activation.

Call `pointer.lock({ unadjustedMovement: true, signal })` directly inside a trusted user action when raw movement is explicitly requested; omitting the option keeps the browser's default policy. It does not retry with a different policy on denial. The promise reports `locked` only when this canvas actually owns pointer lock; `unlock()` or aborting the first pending request’s signal cancels that request. Concurrent calls share the first request’s promise and policy; later options or signals do not replace them. A canceled host request is not overlapped by a new request: a late grant is released and a terminal result lets another gesture try again. Use `locked` to observe later loss.

The first pointer pressed on the Play canvas owns `game.pointer` until it lifts or is cancelled. Other fingers can tap independent UI controls during a drag. They leave the owner's position, swipe origin and release edge alone. An already-held finger does not take over after the owner lifts. On Galaxy Z Fold7 (Android 17, Chrome 157), browser-protocol touch on WebGL2 and WebGPU verified both release orders, the owner's swipe, a separate UI tap and cancellation.

## Sound

If your game owns its audio, pass `audio: false` to `play` or `play3d`. For the lifetime of the game, Play creates no audio context or audio-unlock listeners and skips synthesis and decoding of all 14 presets. Calling `sfx.define`, `sfx.play`, `sfx.loop` or `music.play` later keeps built-in audio off. A loop handle is already stopped and can be safely stopped again. The game owns pause, resume and cleanup for its own mixer. If `setup` also runs on restart, reuse that mixer across calls.

With `audio: true`, Play requires a live Web Audio constructor and prepares the presets before `setup`. Omit the option to choose sound automatically: if neither standard `AudioContext` nor legacy WebKit `webkitAudioContext` is available, the same game starts silently without creating a fake clock or mixer. If a live constructor is present, the normal sound path is unchanged; errors on a present host are not silently swallowed. An audio-critical game can require `true` and handle `AUDIO_HOST_UNAVAILABLE`. Use `game.sfx.muted` to mute the mixer temporarily.

`game.sfx.play('coin')` plays an effect made in code. The names are `jump`, `coin`, `hit`, `hurt`, `explosion`, `shoot`, `powerup`, `bounce`, `pop`, `click`, `hum`, `wind`, `win` and `lose`. `game.sfx.play('coin', { volume: 0.5, pitch: 1.2 })` changes one play. A name that is not there is refused with `PLAY_SFX_UNKNOWN`, and the message lists the names.

**Sounds that go on.** `const engine = game.sfx.loop('hum', { volume: 0.5 })` plays an effect again and again until `engine.stop()`, which fades it over a tenth of a second, or over the seconds given. Set `engine.pitch = 1 + speed / 20` as a car speeds up, and `volume` and `pan` likewise while it plays. `hum` and `wind` are made to be looped; a tune defined with `define` loops as music, and a tone with `seamless: true` joins itself without a click when it is whole waves long. A pause holds every loop, and `restart` and `dispose` stop them. A loop of an effect that `define` is still making starts when the effect is made, with the volume, pitch and pan it has then, unless it was stopped first.

A browser plays no sound until the player has pressed a key or clicked; effects asked for before that are not heard, and the game goes on.

`game.sfx.define('zap', { wave: 'saw', from: 1200, to: 200, seconds: 0.15 })` adds an effect. A tone has a `wave` (`'sine'`, `'square'`, `'saw'`, `'triangle'` or `'noise'`), a pitch `from` and optionally `to` in hertz, `seconds`, and optionally `volume` (0 to 1), `decay` (0 holds, 4 is a pluck, 10 a tick) and `noise` (0 to 1 mixed in). A list of tones plays one after another, which makes a jingle. Defining an effect again with the same recipe, as a `setup` that runs on every restart does, makes nothing new; a new recipe replaces the effect, and the samples it replaces are given back once the voices playing them have ended. `game.sfx.volume` and `game.sfx.muted` act on every effect.

### Windows startup measurements

On Windows with Chrome 157 and an RTX 5090 Laptop GPU, a WebGL2 page started Play on a click and created its own mixer in `setup`. Each run used a fresh browser process and profile. Five of six alternating pairs stayed in the foreground throughout. With built-in audio enabled, the page created two contexts and decoded 14 presets. With `audio: false`, it created one context and decoded zero presets. Median time from the launch click to the first coloured pixel in a browser-composited frame was 2726.4 ms and 2602.7 ms respectively. The first in-game click changed that pixel in 9.4 ms and 9.3 ms. The first in-game click triggered no context construction or preset decoding in either configuration.

Three further pairs ran the first wave of *Nezha Stirs the Sea* locally on WebGPU. Median navigation-to-actionable-title time fell from 830.8 ms to 717.7 ms. The median from clicking Start to the return of the first GPU submission for an advancing simulation step was 72.6 ms and 72.2 ms respectively. The game decoded its own 23 sounds in both configurations. Its mixer still does some of that work after Start.

## Overlap

| Ask | Answer |
| --- | --- |
| `game.overlaps(a, b)` | Whether what two sprites draw overlaps, taken as upright boxes on the stage |
| `game.hits(a, list)` | The first sprite of the list that overlaps `a`, or `undefined` |
| `game.hitsAll(a, list)` | Every sprite of the list that overlaps `a` |
| `game.near(a, b, distance)` | Whether the middles of the two are within `distance`: a test of circles, as `game.near(bullet, enemy, 6 + 14)` for radii 6 and 14 |
| `game.pushOut(a, b)` | How far to move `a` so it no longer overlaps `b`, by the shorter way out: `{ x, y }` with one of them 0, or `undefined` when they do not overlap |

A third argument of `overlaps`, `hits` and `hitsAll` takes that many units off every side of both, for a more forgiving hit. A sprite that is hidden with `visible = false`, removed or draws nothing overlaps nothing; one with `alpha` 0 still overlaps. A sprite never hits itself, so the list may hold it.

A level of tiles is one call: `const map = game.tiles(['##########', '#........#', '##########'], { size: 32, x: 0, y: 0, colors: { '#': 0x445566 } })` draws the rows as one sprite, `map.sprite`, with the top left corner at `x`, `y`. `#` is solid unless `solid` gives the solid characters, and a character without a colour is not drawn. `map.pushOut(hero)` is how far to move a sprite out of the solid tiles it overlaps, `{ x, y }` or `undefined`, out of the most overlapped tile first; `map.solidAt(x, y)` and `map.cellAt(x, y)` read a point of the layer, `map.at(column, row)` a cell, and `map.set(column, row, '.')` changes one and draws the map again. `game.mix(a, b, t)` is the colour a fraction `t` of the way from `a` to `b`, both `0xRRGGBB`.

`pushOut` is how a character stands on a platform and stops at a wall:

```js
hero.y += vy * dt;
for (const block of blocks) {
  const push = game.pushOut(hero, block);
  if (!push) continue;
  hero.x += push.x;
  hero.y += push.y;
  if (push.y < 0) { vy = 0; onGround = true; }   // pushed up: it landed
  if (push.y > 0) vy = 0;                         // pushed down: it hit its head
}
```

## Time

| Call | Does |
| --- | --- |
| `game.after(seconds, fn)` | Calls `fn` once, after that much play. It returns a function that calls it off |
| `game.every(seconds, fn)` | Calls `fn` again and again, that much play apart, once for every time it falls due. It returns a function that ends it |
| `game.tween(sprite).to({ x: 100, alpha: 0 }, 0.3, 'quadOut')` | Moves numbers of an object over time, from what they are. It starts by itself. Chain `.to`, `.wait(seconds)`, `.call(fn)`, `.loop(times)` and `.onFinish(fn)`. Easings: `linear`, `quadIn`, `quadOut`, `quadInOut`, `cubicOut`, `backOut`, `elasticOut`, `bounceOut` and the rest of [`animate`](api-reference.md)'s |
| `await game.tween(sprite).to({ y: 200 }, 0.2).done` | Waits for a tween to finish, so steps can follow one another in an `async` function |
| `await game.wait(seconds)` | Waits for that much play |
| `game.time` | Seconds of play so far |
| `game.timeScale = 0.5` | Slow motion; 1 is as played |
| `game.frameRate = 30` | The most updates and frames a second, at the same speed; `undefined` is no limit. See [Fewer frames a second](#fewer-frames-a-second) |
| `game.pause()`, `game.resume()`, `game.paused` | Stops and starts updates and timers. `update` is not called while paused; a button's `onTap` still is, which is how a paused game is resumed |
| `game.restart()` | Removes everything in the world and the `ui` layer, calls off timers and tweens, and runs `setup` again |

Use these and not `setTimeout`: they stop with a pause, a hit stop and a hidden tab, as the game does.

### Repeats in a long step

A timer is called in the step in which its time comes, after the tweens and before `update`. One step can hold several calls of a repeat: at a `timeScale` of 8 a frame of a sixtieth of a second is more than a tenth of a second of play, and a frame that took long is played as one step of up to a tenth of a second, times the time scale. The repeat is then called once for each time it fell due, in order, and the next call keeps its phase, so the calls keep pace with `game.time`. At most 1,000 calls of one repeat are made in one step, which no step of play reaches; past that, the calls due are left out and the next comes in phase. A timer made in a callback waits for the next step. A callback that pauses the game or stops it with `hitStop` ends the calls of that step, and those still due come when play goes on; one that restarts or closes the game ends them for good.

Until December 9, 2026, a repeat was called at most once a step and began its next interval from the end of that step, so at a high time scale or after a long frame it lost calls and drifted from its phase. Build the workspace and run `node tests/web/play-timers-browser.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute browser executable>`. The fixture starts Play in a real browser, with the browser's own frames, and counts the calls of a repeat at the end of every step against the times that fell due: at a time scale of 8, and after updates that hold the page a quarter of a second. It also checks that a timer made in a callback is called in the next step, and that a repeat that ends itself, restarts the game or closes it is called no more. On December 9, 2026, headless Chromium 156 with SwiftShader WebGL2 on Windows, driven by Playwright 1.65.0, passed all 12 checks. With the engine before this change the first check failed: at a time scale of 8 the repeat of a hundredth of a second was called once a step, 39 times in 39 steps, and after a long frame no step held more than one call.

## Effects of a hit

| Call | Does |
| --- | --- |
| `game.shake(amount = 6, seconds = 0.25)` | Shakes the world by up to that many units; the `ui` layer stays put. Nothing while `game.reducedMotion` is on |
| `game.reducedMotion` | Less motion for a player who asks for it: no shakes and faint flashes. Follows the system's `prefers-reduced-motion` unless the `reducedMotion` option or a settings menu sets it |
| `game.flash(color = 0xffffff, seconds = 0.15)` | Covers the stage with a colour that fades away |
| `game.hitStop(seconds = 0.06)` | Stops play for a moment: no updates and no timers |
| `game.burst(x, y, { color, count, speed, life, size, gravity })` | Throws pieces out from a point of the world. 12 white pieces unless said otherwise |

Tweens, timers and `update` use the same gameplay seconds. Pause and a zero `timeScale` hold their progress; `hitStop` holds it for its duration. Drawing and input continue, so an interface can resume a paused game. A callback that pauses, restarts or closes the game prevents the old update from continuing. The active loop is `game.browser.loop`. Closing the game stops pending motions, and repeated `dispose()` calls wait for the same cleanup.

Repeated calls to `game.restart()` during setup return the same Promise and run setup once. Gameplay updates resume when setup succeeds. If setup throws or rejects, the Promise reports that error, the partial round is cleaned up and another call to `restart()` retries. A setup callback must finish before its own restart Promise can resolve. Await that Promise from the caller outside setup.

During initial setup or restart, `game.dispose()` closes the game even if an application load is still pending. The interrupted startup or restart rejects with `SCOPE_CLOSED`. If the load later finishes, it cannot attach game objects through the closed SDK handle or resume updates. Applications own cancellation of their external downloads.

## Pictures

`await game.image(url, { x, y, width, height, smooth, layer })` reads a picture and places its middle at `x`, `y` on the world layer by default. It shows [any intact PNG](browser-game.md), whatever its kind, and the first frame of an animated one. JPEG, WebP, GIF and AVIF use the browser decoder when the browser supports them. The encoded bytes select the decoder. Each game admits up to four simultaneous image loads, with an 8 MiB encoded limit per image. Disposing the game aborts pending fetches and releases any decoded result returned after cancellation. The sprite lets go of the picture's texture when it ends: when `game.remove` takes it or a sprite that holds it, when that sprite is disposed, when the round restarts and when the game ends. The sprite and its picture belong to no scope, so they end with the sprite that holds them whether `play` made that sprite or not: a plain `new Sprite()` or a sprite of another scope takes them along when disposed, as a sprite of `play` does. Before 7.3 they belonged to `game.scope`: such a sprite only took them off, and the texture stayed until the game ended. A picture that is still shown keeps it, and the same address asked for again is the same texture.

Give only `width` or `height` to preserve the picture's shape, or omit both to use its original size. The default uses [smaller copies](shared-render-profile-contract.md) when scaling down. Set `smooth: false` for sharp pixel art. Repeated loads of the same address share a texture while it is leased.

An unsuccessful HTTP status keeps the error chain `ASSET_LOAD_FAILED` → `WEB_PNG_READ_FAILED` → `BROWSER_GAME_IMAGE_FAILED`. The URL can be retried. In the Chromium 157 software WebGL2 check, the first request to a `.png` URL returned 404. The second request to the same URL returned WebP bytes with a PNG media type and produced a 48 × 32 image.

## Words, menus and bars

A story, a title screen and a health bar are the parts most games draw for themselves. Play has them, made of the game's own sprites and texts on the ui layer, so a restart takes them away and each plays by keyboard, pointer and finger.

```js
async setup(game) {
  hp = game.bar({ x: 12, y: 12, width: 140, value: 4, max: 4, color: 0xef4444 });
  if ((await game.menu(['Start', 'Quiet start'], { title: 'The Night Yard' })) === 1) game.sfx.muted = true;
  const answer = await game.say('Will you light the lanterns?', { who: 'Keeper', choices: ['I will.', 'Why?'] });
},
update(seconds, game) {
  if (game.asking) return; // a box of words or a menu is open
  // ...
  hp.value -= 1;           // the bar slides down and leaves a pale trail
  game.toast('Lantern lit');
}
```

- `game.bar({ x, y, width = 120, height = 12, value, max = 1, color, back, layer })` is a sprite whose `x` and `y` are its top left. Setting `value` slides it there, within 0 and `max`.
- `game.toast(words, { seconds = 2, color })` still shows a notice at the top that fades; several stack. The returned handle has `active`, `bounds` (the visible card in stage units), and `close()`.
- A placed toast uses the safe area and passively follows its anchor when the screen or view scale changes. For example, `game.toast('Saved', { color: 0xf3edde, background: 0x284e3d, backgroundAlpha: 1, borderColor: 0x88612f, placement: { anchor: 'top-right', offsetX: 8, offsetY: 64, maxWidth: 240, fontSize: 16, foreground: true } })`. Placement offsets and sizes are in UI units unless `units: 'stage'`. The six anchors (top/bottom, left/center/right) keep a card in the safe area. Foreground means above ordinary Play UI views, not above the transition cover; a notice never changes focus or intercepts a pointer. Text wraps inside the card; the newest notices are displayed first if a stack does not fit. Placed notices use UI frame time even while gameplay is paused. Use `persistent: true` and close the handle when a status message is replaced; the queue admits at most sixteen placed notices, and wraps at most twelve lines, retaining explicit bounded work. Existing unplaced notices retain their old appearance and timing.
- `await game.say(words, { who, choices, color, speed = 40 })` opens a box at the bottom whose words appear `speed` letters a second, wrapped to its width. Space, Enter, Z or a tap shows the rest; another closes it, and it gives `undefined`. With `choices` the answers appear once the words have; the arrows or W and S and a stick move between them, Enter, Space, Z or a tap takes one, and it gives its index. A box asked for while one is open waits its turn. Words longer than a box holds go on in further boxes, each closed by a press; the answers come with the last.
- `await game.menu(items, { title, x, y, width, color })` opens a list in the middle of the stage, or around `x`, `y`, and gives the index chosen in the same ways. A new menu closes the one open, which then gives nothing.
- `game.asking` is whether a box or a menu is open.

They answer while the game is paused, and `setup` may await them: frames are drawn while it waits, though `update`, timers and tweens begin only when it has finished. A restart takes them away; what was being awaited is then not answered. The words of a box are drawn once, line by line, and uncovered letter by letter: a box does not draw its words again each frame. `examples/play/story.mjs` uses every one.

## Phones, pads and music

A game written for the keyboard is played on a phone by adding controls on the glass, and on a gamepad without changing anything:

```js
game.touchStick();                                            // counts in game.keys.axis()
game.touchButton('A', { x: 430, y: 230, key: 'space' });      // holds Space while a finger is on it
if (game.keys.pressed('space', 'pad:a')) jump();              // the pad's lower face button
game.music.play('mystery');
game.music.intensity = lanterns / 3;                          // parts come in as it rises
```

- `game.touchStick({ x, y, radius = 48, always })` and `game.touchButton(words, { x, y, key = 'space', radius = 32, color, always })` are drawn over the ui layer, so a box of words does not hide them, once a finger has touched the stage, or at once with `always`. Each finger keeps the control it started on until it lifts, so a thumb on the stick and another on a button work together. A finger that starts elsewhere is the game's pointer as before. While a modal view is open, such as a pause menu made with `game.show`, they are hidden and take no touch, so that none covers one of its buttons or takes its tap; a finger on one lets its key go, and they come back when the view closes. A control the game removes while a finger is on it lets its key go, and a removed stick no longer counts in `keys.axis()`.
- The buttons of the first gamepad in the standard layout are keys named `pad:a`, `pad:b`, `pad:x`, `pad:y`, `pad:l1`, `pad:r1`, `pad:l2`, `pad:r2`, `pad:select`, `pad:start`, `pad:l3`, `pad:r3` and `pad:up`, `pad:down`, `pad:left`, `pad:right`: `down`, `pressed` and `released` take them. The d-pad counts in `keys.axis()`, and `pad:a` and the d-pad answer boxes of words and menus.
- `keys.gamepad()` exposes the same controller Play has already sampled once during its update, without another browser poll. For a standard pad, `pad.value('l2')` is how far the trigger is pulled, and `pad.axis(0)` is the host's raw axis, before the existing normalized stick dead zone. Read the face again each update, check `pad.standard` before using standard button names, and use numeric button/axis indexes on a nonstandard pad. This is hardware state, not the UI's ownership decision; use Play's routed button edges for digital actions and respect modal/pause ownership for custom analog commands. Play does not invent a digital trigger threshold or change its existing stick normalization. After blur or a failed read the old values are released; held digital presses do not become new edges merely by recovery.
- `game.music.play(mood)` writes a piece in code (`'calm'`, `'mystery'`, `'tense'`, `'battle'` or `'triumph'`), or from `{ mood, seed, tempo, bars }`, as four parts of one length: held chords, a bass, drums and a tune. It loops them together, and a piece already playing fades out. `game.music.intensity` (0 to 1) brings in the bass, then the drums, then the tune, over about a second and a half. `volume` is 0.6 unless set, and the effects' volume and mute apply too. `stop(seconds)` fades it out. A pause holds it; a restart stops it. The three pieces asked for last stay made, so a game that goes back and forth between its screens, or sets itself up again on each, does not write and decode them again; an older piece is given back once it has faded out. `composeMusic` and `musicMix` are exported for a game that wants the samples.

A menu or a box of words that the first `setup` awaits starts the frames as it opens, so it is seen and answered. Otherwise the frames start when `setup` has finished, as before.

### A long session of music

Until December 8, 2026, a game that sets itself up again for every screen, as the games made in Egret Wing do, lost its music after about eight screens. Each `setup` made its effects again and each screen made its piece anew, and nothing made was given back, so the mixer reached its 256 sounds. Before the first press the output is locked and its clock stands still, so the parts fading out never ended and held all 32 voices. Now an effect defined again with the same recipe, or a piece asked for again, is not made again. What is no longer kept is given back once it is silent, and a voice that is fading out gives its place first.

Build the workspace, then run `node tests/web/play-music-browser.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute browser executable>`. The fixture starts Play in a real browser. Its own subclass of `AudioContext` counts the decodes and the looped parts started, stopped and ended. It changes the screen 30 times before the first press, while the output is locked. It then presses beside the stage and changes the screen 60 more times, asking for another piece within every sixth screen, and then plays 70 new pieces one after another. Every change must begin the four parts of its piece, and no more than 32 parts may be alive. The 20 effects that every `setup` defines must be decoded once, and once the fades have ended only the four parts of the last piece may play. On December 8, 2026, headless Edge 158 on Windows passed all 336 checks. With the engine before this change, the eighth screen began no part. The fixture counts what the page starts; what a person hears is not checked.

### Floating touch stick

Pass `floating` to let the player set the stick's center by touching anywhere in a battlefield region. This example leaves the top-right pause button available to normal input.

```js
game.button('Pause', { x: 444, y: 28, width: 64, height: 48 }, () => game.pause());
game.touchStick({
  radius: 48,
  floating: {
    area: { x: 0, y: 0, width: 480, height: 270 },
    deadZonePx: 8,
    exclude: (x, y) => x >= 412 && y <= 52,
  },
});
```

`area` and `exclude(x, y)` use the same game coordinates as `game.button()`. Pass a function returning the area when it follows a responsive layout. `radius` controls the stick's reach in game units. `deadZonePx` defaults to 8 and is measured in CSS pixels from the starting point, so canvas scaling and device pixel ratio leave the dead zone the same size on the page. Read the result through `game.keys.axis()`.

The ring appears during an owned touch. The first eligible touch keeps steering outside the canvas, and a second touch can operate a separate control. Lifting the owner, canceling its contact, or pausing clears the stick's contribution immediately. Opening a modal, dialogue or menu clears it before the next input step. After the game resumes or the modal closes, movement requires a fresh touch. Omit `floating` to use the fixed stick with `x`, `y` and `always`.

Build the workspace, then run `node examples/play/verify-floating-stick.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute Chromium executable> [webgl2|webgpu]`. The fixture uses Chromium's touch input protocol to check the CSS dead zone on a scaled canvas, ownership, capture outside the canvas, pause and resume, and stationary touch retirement when a modal or menu opens.

### A touch pad for custom controls

For a game that draws its own stick and buttons, `createPlayTouchPad` reads the existing pointer stream. This example uses a 960 × 480 stage. Check that `game.browser.pointer` is present when using a browser game with optional pointer input. The pad observes touch sessions only. It leaves picking, other listeners and `game.keys.axis()` unchanged. Avoid assigning a second handler to the same action.

```js
import { createPlayTouchPad, replayPlayTouchTrace } from '@egret/engine/play';

const pad = game.scope.use(createPlayTouchPad(game.browser.pointer, {
  radius: 48,
  deadZone: 8,
  handoff: 12,
  pinch: true,
  pick(x, y) {
    if (y < 60) return undefined;
    if (x < 400) return 'stick';
    if (x > 740 && y > 280) return { button: 'skill' };
    return 'field';
  }
}));

const stop = pad.record();
function update() {
  const { x, y, origin, pressed, held, scale } = pad.read();
  hero.move(x, y);
  if (pressed.includes('skill')) hero.cast();
  camera.zoom *= scale;
}
```

- `pick` assigns a role at touch down in stage coordinates. Return `undefined` for unrelated UI. A stick starts at that point and `origin` gives its centre for drawing the ring. The defaults are 8 stage units of dead zone and another 48 to reach full speed. Positive y points down. `held` contains current button names. Each read consumes `pressed` and the incremental zoom factor `scale`.
- Both gestures are opt-in. With `handoff: 12`, a second stick finger must drag 12 stage units to take over while the first is down. With `pinch: true`, a field touch can zoom with another field touch or with a stick still inside its dead zone. When the field finger lifts, the surviving stick resumes at neutral around its current point. An active drag keeps steering and a separate button can stay held.
- While waiting for assets, call `pad.setLoading(true)` and pair it with `pad.setLoading(false)` in `finally`. Reads stay neutral during the wait. The stick follows movement, release and cancellation, including a new stick touch. No queued skill or zoom is replayed afterward. For an explicit pause, level change or modal, call `pad.reset()` and return `undefined` from `pick` until play resumes. Leave disposal to the scope or call `pad.dispose()`.
- Recording is optional. Start on an idle pad with no active pointers. Call the returned `stop()` after the session. The JSON trace contains stage positions, logical and signed device IDs, contact times, chosen roles, cancellation reasons, loading transitions, resets and read boundaries. `replayPlayTouchTrace(trace)` gives the sequence of frames without calling `pick` again or issuing browser events. This checks control logic only. The default limit is 4096 steps, configurable from 1 to 65536. When `trace.truncated` is true only the retained prefix can be replayed.

Run `node --test tests/input/play-touch-pad.test.mjs` after building. The floating-stick browser fixture above also sends simultaneous touches, samples the pad and checks the replay against those samples.

## Chance and saves

`game.random` gives numbers that repeat for the same `seed`: `int(1, 6)`, `range(0, 1)`, `chance(0.25)`, `pick(list)`, and `shuffle(list)`, which gives a new list and leaves the one it was given.

`game.save('best', score)` keeps a value in the page's storage, as JSON, and `game.load('best', 0)` reads it back, or gives the second argument when there is none. Where the page has no storage the value is kept for the visit. A save of the value the storage already holds under its name, as the game last saved or loaded it there, is not written again, and finding that out reads nothing: a WeChat mini game's storage writes synchronously, and a game that saves its state every frame writes only when the state changes. When another page of the origin changes the storage, the window's `storage` event says so, and the next save of what changed is written.

## The page

```html
<!doctype html>
<meta charset="utf-8">
<script type="importmap">{ "imports": { "@egret/engine/play": "…/web/play.js", … } }</script>
<script type="module">
  import { play } from '@egret/engine/play';
  await play({ width: 480, height: 270, setup(game) { … }, update(dt, game) { … } });
</script>
```

Nothing else is needed: `play` makes the canvas and fills the window with it, keeping the stage's shape with bars where the window's differs.

A page can also take the engine as [one file](single-file.md), with no import map: `<script src="egret2d.js"></script>`, then `const { play } = Egret;`. Three whole games are in the [play example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/play/README.md).

## Keeping the screen awake

A game that the player watches more than touches, such as an idle game, a replay or a long scene, lets the phone's screen dim and lock unless it asks otherwise:

```js
game.keepAwake(true);                                         // in setup, or when the long scene starts
if (game.wakeLock === 'denied') game.toast('The screen may dim');
game.keepAwake(false);                                        // when the scene ends
```

`game.keepAwake(on)` asks for the page's screen wake lock (`navigator.wakeLock`) within the call, so a call from a tap is made within the tap. Asking again while the lock is held or asked for asks nothing. A browser lets the lock go while the page is hidden, and Play asks for it again when the page is shown. The promise gives what came of it once the platform has answered, and `game.wakeLock` reads it at any time: `'held'`, `'pending'` while the platform has not answered or, just after the page is shown again, before the lock is asked for again, `'hidden'`, `'denied'` when the platform refused the lock or took it back, `'unavailable'` on a page without the lock (a browser without it, or a page served over plain HTTP from a host other than `localhost`), and `'off'`. Nothing is thrown into the game; without the lock the screen dims as the system decides. A restart leaves the lock as it is, and `dispose` lets it go. In a [WeChat mini game](wechat-minigame.md) the same call keeps the screen on through `wx.setKeepScreenOn`, and in the [app packages of Wing](wing-mobile-builds.md) through the system of the phone. A game made without `play` uses `createBrowserWakeLock` of the [browser kit](game-kit.md).

`tests/web/browser-wake-lock.test.mjs` and `tests/native/wechat-keep-awake.test.mjs` run in Node against a page and a `wx` that the tests own: they check what is asked of the wake lock and of `wx`, and when. Build the workspace, then run `node tests/web/play-keep-awake-browser.mjs <absolute Playwright index.mjs> <new absolute output directory> <absolute browser executable>`. The fixture starts Play in a real browser with a wake lock it scripts in place of the page's own, and checks what Play asks of it from `keepAwake`, `restart` and `dispose`. Neither shows that a phone's screen stays on; Android Chrome, iOS Safari and WeChat on a phone are checked on the phone.

## In three dimensions

[`play3d`](play3d.md) is this with a world of boxes, balls and a ground under it, a camera that follows and a sun: the keys, the pointer, sound, time, text and buttons are the same.

## When a game outgrows it

`game.canvas` is the canvas `play` draws on: the one given as `canvas`, or the one it made inside `parent` or the page. `game.browser` is the [browser game](browser-game.md) this is built on, which has no canvas of its own, and `game.engine` and `game.scope` its Engine and scope. From there every entry is open: images and atlases, [the 2D camera](camera-2d.md), [tilemaps](tilemap.md), [particles](particles.md) with textures, [2D physics](physics-2d.md), [the interface controls](ui-controls.md), [input by action with gamepads](game-kit.md) and [World3D](world3d.md). What they make can be added to `game.world` and `game.ui` beside what `play` made.

## November 27 device follow-up

November 27 follow-up: selected physical 2D cases cover both Windows and Fold7 GPUs for 100 short labels, image-budget recovery, 500-label parent removal, view/input and vertical CJK title. See the recorded exact scope and the retained view-helper assertion. [Device observations and remaining coverage](november-27-claude-hardware.md). The separately tested #516 opt-out preserves world coordinates under independently scaled views on both physical devices and APIs.

## Optional Canvas text work budget

A new menu with many uncached labels can do all Canvas text measurement and raster readback in the microtasks of a single input event. Set `textWorkBudgetMs` on `play` (or `createBrowserGame`) to cooperatively admit Canvas work across display frames. For a caller-owned rich-text cache, share the same game-owned scheduler:

```js
const game = await play({
  width: 960, height: 540, textWorkBudgetMs: 4,
  setup(game) {
    const provider = createCanvasParagraphProvider({ schedule: game.browser.scheduleTextWork });
    const cache = createParagraphCache(game.engine.assets, { provider });
    // Pass this one cache to every game.show() with rich paragraphs.
  }
});
```

Omit the option to keep the immediate, existing path. The budget is a positive finite number no greater than 16 milliseconds; it bounds admission between whole synchronous Canvas jobs, not the duration of a single indivisible job. FIFO and a small job-count limit also hold when the clock is coarse. Hidden documents use a later browser task because display frames may be suspended. Cancelling a queued request or disposing its owner removes queued work without waiting for a frame.

To pace only a known expensive view or loading phase, provide `textWorkBudgetWhen: () => state.page === "map"` alongside the numeric budget. The optional predicate is read once for each new Canvas job, including individual measurement and raster work. `true` admits the job under the existing budget; `false` starts that job immediately. Previously queued jobs still follow their original bounded admission, even when this predicate has changed. Omitting it retains all-job pacing. It requires the numeric budget; a callback that throws or returns a non-boolean rejects its job. Cancellation and owner disposal retain their original checks.

This does not change text keys, cache/lease ownership, hit areas, focus, or the meaning of label/view readiness. A newly visible uncached word can become ready over several frames. Measure the time to the new page's important words and all visible words (including paragraphs) as well as maximum frame time; make sure the work was not simply moved to another long frame. `view.textReady(name)` is available for ordinary named labels. The cache's existing admission limits, and the cost of a single paragraph, still apply.
