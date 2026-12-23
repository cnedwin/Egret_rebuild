# From Egret 5 to this SDK: which call replaces which

English | [简体中文](../../Cns/docs/egret-api-migration.md)

A table for someone porting a game written for Egret Engine 5: the old call on the left, what to write now on the right, and what is not there. It is a map of the API, not a promise that a project converts by itself. The plan for whole-project conversion is in [legacy project migration](legacy-project-migration.md).

**How this page was made.** Each row on the right was checked against the sources and examples of this checkout. The left column is Egret 5's public API as its documentation gives it; no Egret 5 project was converted to make this page.

## What is different throughout

Five things change in every file. Knowing them saves most of the guessing.

1. **Nothing is global.** There is no `egret` object, no `RES`, no singleton stage. A game has an `Engine`, made by a call, and everything hangs from it: `engine.stage`, `engine.assets`, `engine.createTween`.
2. **Things are made by `create...` functions and ended by `dispose()`.** Display objects are still classes (`new Sprite()`), but inputs, tweens, text, sound and loaders are made by factories, and each has `dispose()`.
3. **A scope owns what you create.** `scope.use(new Sprite())` gives an object to a scope; `scope.dispose()` disposes all of it. This replaces removing listeners and children by hand when a screen closes. A sprite you dispose or a texture lease you release yourself leaves the scope at once, as do finished timers, delayed calls and tweens, so one scope can last a whole game.
4. **Events are typed values, not strings.** `sprite.on(pointer.events.begin, handler)` returns a function that removes the listener. There is no `addEventListener('touchTap', ...)`.
5. **Errors have codes and say what happened.** Every error is an `EgretError` with a `code`; the [error code reference](error-codes.md) lists them. A wrong value throws at the call that gave it.

## Starting up

| Egret 5 | Now | Notes |
| --- | --- | --- |
| `egret.runEgret({ ... })` and a `Main` document class | `await createBrowserGame({ canvas, width, height, update })` from `@egret/engine/web/game` | See [one call for a game in a page](browser-game.md) |
| `this.stage` | `game.stage`, or `engine.stage` | One stage for an Engine |
| `stage.stageWidth`, `stage.stageHeight` | The `width` and `height` you gave | The stage has a fixed size in its own units |
| `scaleMode` in `index.html` | `fit` of `createBrowserGame`: `'contain'` (showAll), `'cover'` (noBorder), `'stretch'` (exactFit), and `'fixedWidth'`, `'fixedHeight'`, `'fixedNarrow'`, `'fixedWide'` by the same names | With the fixed modes the stage's size follows the window: read `game.screen` and listen with `game.onScreenChange`. `noScale` is not there. See [Fitting a stage to a screen](screen-fit.md) |
| `data-orientation` in `index.html` | `orientation` of `play` or `createBrowserGame`: `'landscape'`, `'portrait'`, and `'any'` for `auto` | A phone held the other way shows the game turned the same way as in Egret 5. Beside a mouse the game stays upright, in the middle of the window. `landscapeFlipped` is not there: `'landscape'` turns the other way. See [A game made for one orientation](screen-fit.md#a-game-made-for-one-orientation) |
| `egret.startTick(fn)`, `Event.ENTER_FRAME` | `update(seconds)` of `createBrowserGame` or of [the frame loop](frame-loop.md) | `seconds` is the time since the step before, at most 0.1 |
| `data-frame-rate` in `index.html`, `stage.frameRate` | `frameRate` of `play` or `createBrowserGame`, and `game.frameRate` while it runs, in engines after 7.4.0 | The most frames a second, from 10 to 1000. Without it the game steps on every frame of the display, 120 times a second on a 120 Hz phone, so give the number the old page had. Code that moved something by a fixed amount in each `ENTER_FRAME` should go by `seconds`. See [Fewer frames a second](play.md#fewer-frames-a-second) |
| `new egret.Timer(1000, 5)` with `TimerEvent.TIMER` and `TIMER_COMPLETE` | `createTimer(engine, scope, 1, 5).onTimer(count => …).onComplete(() => …).start()` | From `@egret/engine`. Seconds, not milliseconds. It runs on the Engine's clock, so it holds while the clock is paused, and ends with its scope. `stop`, `reset`, `delay`, `repeatCount`, `currentCount` and `running` are there. A frame longer than the delay makes every call it owes |
| `egret.setTimeout(fn, this, 500)`, `egret.clearTimeout(key)` | `const later = after(engine, scope, 0.5, fn)`; `later.cancel()` | From `@egret/engine`, on the Engine's clock |
| `egret.getTimer()` | `performance.now()`, or sum the `seconds` of `update` | |
| `egret.log` | `console.log` | |

## Display objects

| Egret 5 | Now | Notes |
| --- | --- | --- |
| `egret.DisplayObjectContainer` | `DisplayObjectContainer` | `addChild`, `addChildAt`, `removeChild`, `removeChildren`, `getChildAt`, `getChildIndex`, `setChildIndex`, `numChildren` are there |
| `egret.Sprite`, `egret.Shape` | `Sprite`, or `Shape`, which is the same class | A `Sprite` has `graphics` and can hold children |
| `x`, `y`, `scaleX`, `scaleY`, `rotation`, `alpha`, `visible`, `anchorOffsetX`, `anchorOffsetY` | The same names | `rotation` is in degrees, as before |
| `width`, `height` | The same names | The size on the parent: what the object and its children draw, times the scale. Setting one sets `scaleX` or `scaleY`; an object that draws nothing refuses a size (`DISPLAY_SIZE_UNAVAILABLE`). Whatever one frame can draw has a size; a tree of more than 65,536 nodes, the object included, or of more than 262,144 primitives refuses with `BOUNDS_TREE_LIMIT` or `BOUNDS_CONTENT_LIMIT`. Each read walks the whole tree under the object, so keep the value of a large container rather than reading it every frame |
| `skewX`, `skewY` | The same names, in degrees | |
| `name`, `getChildByName` | The same names | `getChildByName` looks at direct children |
| `removeChildAt`, `swapChildren`, `contains` | `removeChild(getChildAt(i))`; `setChildIndex`; walk `parent` | |
| `mask = rectangle`, `scrollRect` | `clipRect = { x, y, width, height }` | A rectangle in the object's own units |
| `mask = displayObject` | The same, or `renderEffect = { shapeMask: sprite }` | The sprite's Graphics masks the node, faded where they are translucent: where it is on the stage, or placed as if it were a child of the node when it is off the stage. `mask = rectangle` sets `clipRect`. While it masks it is not drawn, as before. It needs a host with effects on, as [filters](filters.md) do |
| `blendMode` | `blendMode`: `'normal'`, `'add'`, `'multiply'`, `'screen'`, `'erase'` | See [blend modes](blend-modes.md) |
| `filters = [new egret.GlowFilter(...)]` | `renderEffect` | See [filters](filters.md) for which effects there are |
| `cacheAsBitmap` | Not there | |
| `touchEnabled`, `touchChildren` | The same names | A touch enabled object is hit on what it draws: its shapes' triangles, its rectangles, its bitmap's rectangle. `hitArea`, when set, is used instead |
| `hitTestPoint` | `stage.hitTest(x, y)` | |
| `localToGlobal`, `globalToLocal` | The same names | They return `{ x, y }` |
| `egret.Point`, `egret.Rectangle`, `egret.Matrix` | `Point`, `Rectangle`, `Matrix` from `@egret/engine` | Their methods as before: `clone`, `distance`, `polar`, `contains`, `intersection`, `union`, `concat`, `invert`, `rotate`, `transformPoint`, `createGradientBox` and the rest. Only `append` and `prepend` of a matrix have changed places: `append` now adds a change after the ones that are there, as `concat` does, and `prepend` adds it before them. Angles in radians. Each is also a plain object the engine takes, `{ x, y }`, `{ x, y, width, height }` or `{ a, b, c, d, tx, ty }`, so it can be passed where one is asked for |

## Drawing

| Egret 5 | Now | Notes |
| --- | --- | --- |
| `graphics.beginFill`, `endFill`, `clear` | The same | |
| `drawRect`, `drawCircle`, `drawEllipse`, `drawRoundRect`, `drawArc` | The same | |
| `moveTo`, `lineTo`, `curveTo`, `cubicCurveTo` | The same | |
| `lineStyle(thickness, color, alpha, pixelHinting, scaleMode, caps, joints, miterLimit, lineDash)` | `lineStyle(thickness, color, alpha, { caps, joints, miterLimit, dash })` | The fourth argument is an object. Without it a line has flat ends and mitred corners. Where the old line had round ends or corners, pass `{ caps: 'round', joints: 'round' }` |
| `beginGradientFill(type, colors, alphas, ratios, matrix)` | The same call, or `beginLinearGradientFill` and `beginRadialGradientFill` | `matrix` is a plain `{ a, b, c, d, tx, ty }` |
| `beginBitmapFill(bitmapData, matrix, repeat)` | `beginBitmapFill(lease, matrix, repeat)` | It takes the lease of a texture that is a whole image. With `repeat` false the edge pixels go on outwards |
| `lineGradientStyle` | The same call, or `lineLinearGradientStyle` and `lineRadialGradientStyle` | After `lineStyle`, as before |

Edges are not smoothed, and a curve is drawn as straight pieces. See the [graphics guide](graphics.md).

## Images and resources

| Egret 5 | Now | Notes |
| --- | --- | --- |
| `new egret.Bitmap(texture)` | `new Bitmap(lease)` | A bitmap takes a lease on a texture, got from `engine.assets.acquire` |
| `RES.getRes('name')`, `RES.getResAsync` | `await engine.assets.acquire(ref, { signal: scope.signal })` | A ref names a type and a key: `createAssetRef(type, key)`. Give the lease to a scope with `scope.use` |
| `RES.loadConfig`, `RES.loadGroup`, group progress events | A content loader over a built manifest: `createContentLoader` from `@egret/engine/resources`, with `@egret/engine/web/resources` in a page | See [the content build](content-build-pipeline.md) and [resource groups](resource-acquisition-groups.md) |
| `default.res.json` | A manifest written by the content build | [Legacy RES declarations](legacy-res-declarations.md) describes the analyzer that reads an old one |
| Loading one image by URL | `await game.loadTexture(url)` | PNG. Without `createBrowserGame`: `createBrowserTextureProvider` from `@egret/engine/web/image` |
| `egret.SpriteSheet`, a texture atlas | Atlases through the content loader; a bitmap shows a region | See [atlas frames](atlas-frame-layout-contract.md) |
| `bitmap.scale9Grid` | `NineSliceBitmap` | See [nine-slice bitmaps](nine-slice-bitmap-contract.md) |
| `bitmap.fillMode = REPEAT` | Not as a property of a bitmap | A `Sprite` with `graphics.beginBitmapFill(lease)` and a `drawRect` draws a tiled image. The lease may be of a whole image or of a part of an atlas, which repeats with its untrimmed size, its trimmed margins transparent in every tile. Egret Migrate draws an EXML or game-code `fillMode="repeat"` this way |
| `RES.destroyRes` | `lease.release()`, or dispose the scope that holds it | A texture is released when its last lease is |

## Input

| Egret 5 | Now | Notes |
| --- | --- | --- |
| `egret.TouchEvent.TOUCH_BEGIN`, `TOUCH_MOVE`, `TOUCH_END` | `pointer.events.begin`, `.move`, `.end`, with `pointer` from `game.pointer` or `createBrowserPointerInput` | Mouse, touch and pen. See [pointer input](multi-pointer-input.md) |
| `TOUCH_RELEASE_OUTSIDE`, `TOUCH_CANCEL` | `pointer.events.cancel`, with its `reason` | |
| `TOUCH_TAP` | `pointer.events.tap` | After an end on the object the contact began on, within 12 stage units of where it began |
| `event.stageX`, `event.stageY`, `event.localX` | `event.payload.globalX`, `event.payload.globalY`; `target.globalToLocal(x, y)` for the object's own units | |
| Mouse over, mouse wheel | `createBrowserHoverInput` from `@egret/engine/web/hover` | See [hover](pointer-hover.md) |
| Keyboard (`document.addEventListener('keydown')` in Egret projects) | `game.keyboard` or `createBrowserKeyboardInput` | See [keyboard input](keyboard-focus-input.md) |
| Gamepads | `createBrowserGamepadInput` from `@egret/engine/web/gamepad` | |

## Motion

| Egret 5 | Now | Notes |
| --- | --- | --- |
| `egret.Tween.get(obj).to({ x: 100, alpha: 0 }, 500, egret.Ease.quadOut)` | `animate(engine, scope, obj).to({ x: 100, alpha: 0 }, 0.5, 'quadOut').start()` | From `@egret/engine`. Seconds, not milliseconds, and it runs once `start()` is called |
| `.to(...).wait(200).call(fn).to(...)` | The same chain: `.to(...).wait(0.2).call(fn).to(...)` | Steps are added before `start()` |
| `{ loop: true }` | `.loop()`, or `.loop(3)` for three runs | |
| `egret.Ease.*` | A name: `'linear'`, `'quadIn'`, `'quadOut'`, `'quadInOut'`, and the same for `cubic`, `quart`, `sine`, `expo`, `back`; `'elasticOut'`, `'bounceOut'`; or a function from 0–1 to 0–1 | |
| `egret.Tween.removeTweens(obj)` | Keep the motion and call `stop()`, or dispose its scope | A motion also stops when its object is disposed |
| One number with a callback | `engine.createTween(scope, { from, to, durationSeconds, easing, onUpdate }).start()` | The scalar tween that `animate` is built on |
| `egret.MovieClip` | A frame sequence: `createSequenceController` from `@egret/engine/animation` | See [sequence controls](sequence-controls.md). [Legacy MovieClip](legacy-movieclip-contract.md) describes reading old data |
| DragonBones | Not supported | Spine is: `@egret/spine`, JSON or binary. See [Spine support](spine-animation-support-and-acceptance.md) |
| Particles (`particle.GravityParticleSystem`) | `createParticleEmitter` from `@egret/engine/particles` | See [particles](particles.md) |

## Text

| Egret 5 | Now | Notes |
| --- | --- | --- |
| `new egret.TextField()`, `.text = ...` | `const label = await game.createLabel({ text, fontSize, color })`, then `label.text = ...` | `label.display` is the object on the stage. Underneath: `createTextField` from `@egret/engine/text`, with `setRequest` and `prepare` |
| `textFlow`, mixed styles, wrapping | `createParagraph` from `@egret/engine/paragraph` | See [paragraphs](paragraph-layout-controls.md) |
| `<a href="event:...">` and `TextEvent.LINK`; a `DropShadowFilter` on a `TextField` | A run with `href`, `paragraph.activateLinksWith(input.events.tap)` and `TextEvent.LINK` from `@egret/engine/paragraph`; `shadow` on a text, paragraph or label request | See [links and shadows](paragraph-links-and-shadows.md) |
| `egret.BitmapText` | `createBitmapText` from `@egret/engine/bitmapfont` | See [bitmap fonts](bitmap-font.md) |
| `type = egret.TextFieldType.INPUT` | `createBrowserTextInput` from `@egret/engine/web/text-input` | A platform text field over the stage |

## UI, sound and the rest

| Egret 5 | Now | Notes |
| --- | --- | --- |
| `eui.Button`, `eui.ToggleButton`, `eui.HSlider`, `eui.Scroller`, `eui.List` | Controls of `@egret/engine/ui`: `createActionControl`, `createToggleControl`, `createRangeControl`, `createScrollControl`, lists | See [UI controls](ui-controls.md). Controls give behaviour; you draw their look |
| EXML skins, `eui.Skin`, `eui.Group` with its layouts, `eui.List`, `eui.ViewStack` | `createSkinUi` from `@egret/engine/web/skin`: controls wear skins, and boxes place what they hold | See [the skin UI](skin-ui.md#coming-from-eui) for what each control and attribute becomes. There is no data binding: write a value where it changes |
| `eui.Group` with `HorizontalLayout`, `VerticalLayout` | `planLinearLayout` from `@egret/engine/layout` | |
| `eui.UILayer`, popups | `createUiLayerManager` | See [UI layers](ui-layers.md) |
| `egret.Sound`, `SoundChannel` | `createAudioMixer` from `@egret/engine/audio`, played by `createBrowserAudio` from `@egret/engine/web/audio` | See [audio](audio.md) |
| `egret.Video` | `createVideo` and `createBrowserVideo` | See [video](video.md) |
| `egret.HttpRequest`, `egret.ImageLoader` | The page's `fetch` | |
| `egret.ByteArray` | `ByteReader`, `ByteWriter` | |
| `egret.localStorage` | The page's `localStorage` | |
| `egret.WebSocket` | The page's `WebSocket` | |
| Tiled maps (`tiled.TMXTilemap`) | `importTiledMap` and `createTileMap` from `@egret/engine/tilemap` | See [tile maps](tilemap.md) |
| Physics (p2, Box2D bindings) | `createPhysicsWorld` from `@egret/engine/physics2d` | See [physics](physics-2d.md). Not the same solver |

## A screen, before and after

Egret 5:

```ts
class Menu extends egret.DisplayObjectContainer {
  constructor() {
    super();
    const button = new egret.Shape();
    button.graphics.beginFill(0x4a7bd0); button.graphics.drawRoundRect(0, 0, 160, 48, 16); button.graphics.endFill();
    button.touchEnabled = true;
    button.addEventListener(egret.TouchEvent.TOUCH_TAP, this.onStart, this);
    this.addChild(button);
    egret.Tween.get(button).to({ alpha: 0.5 }, 300);
  }
}
```

Now:

```js
function createMenu(game, onStart) {
  const scope = game.engine.createScope(), menu = scope.use(new DisplayObjectContainer());
  const button = menu.addChild(scope.use(new Sprite()));
  button.graphics.beginFill(0x4a7bd0).drawRoundRect(0, 0, 160, 48, 16).endFill();
  button.touchEnabled = true;
  button.on(game.pointer.events.tap, onStart);
  animate(game.engine, scope, button).to({ alpha: 0.5 }, 0.3).start();
  game.stage.addChild(menu);
  // Closing the screen: one call removes the button, its listeners and its tween.
  return () => scope.dispose();
}
```

The second names its Engine where the first leaned on globals, and nothing in it has to be removed by hand.
