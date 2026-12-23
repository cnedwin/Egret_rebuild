# Graphics: shapes, paths and lines

English | [简体中文](../../Cns/docs/graphics.md)

A `Sprite` draws with its `graphics`: filled rectangles, circles, ellipses and rounded rectangles, paths of lines and curves with holes, arcs, gradients, image fills, and lines of any width with round or square ends, round or flat corners, and dashes. The names and arguments are Egret's.

The original checks used Node and headless Chromium with software WebGL2. See the [Shared 2D hardware results](shared-2d-hardware-results.md) for the later native Windows and Android evidence and its workload limits.

[Starter and Graphics hardware results](starter-graphics-hardware.md) records the later Windows and Android checks and measurements.

## Use

```js
const g = sprite.graphics;
g.beginFill(0xe05050).drawCircle(60, 60, 40).endFill();
g.beginFill(0x2b3550).lineStyle(4, 0xf0c030).drawRoundRect(240, 30, 120, 60, 24).endFill();
g.lineStyle(4, 0x60d080).moveTo(150, 160).lineTo(220, 160).lineTo(220, 220);
g.beginFill(0x8040c0).moveTo(30, 150).lineTo(120, 150).lineTo(75, 185).endFill();
```

Every call returns the graphics, so calls chain. `clear()` removes everything drawn and ends the fill and the line.

## Calls

| Call | Draws |
| --- | --- |
| `beginFill(color, alpha = 1)` | Sets the fill of what is drawn next |
| `endFill()` | Ends the fill. A path drawn under it is filled as it stands |
| `beginLinearGradientFill(x0, y0, x1, y1, stops)` | A fill whose colour runs from one point to another |
| `beginRadialGradientFill(x, y, radius, stops, radiusY = radius)` | A fill whose colour runs from a centre out to a circle, or an ellipse |
| `beginGradientFill(type, colors, alphas, ratios, matrix?)` | A gradient fill as older code gives it |
| `beginBitmapFill(lease, matrix?, repeat = true)` | A fill of an image |
| `lineStyle(thickness, color = 0, alpha = 1, options?)` | Sets the line of what is drawn next. No thickness, or 0, ends the line. `options` are below |
| `lineLinearGradientStyle(x0, y0, x1, y1, stops)`, `lineRadialGradientStyle(x, y, radius, stops, radiusY = radius)` | Gives the line a gradient instead of its colour, as the fills of those names give one. Its width, ends, corners and dashes stay |
| `lineGradientStyle(type, colors, alphas, ratios, matrix?)` | The same, as older code gives it: the arguments of `beginGradientFill` |
| `drawRect(x, y, width, height)` | A rectangle |
| `drawCircle(x, y, radius)` | A circle round a centre |
| `drawEllipse(x, y, width, height)` | An ellipse inside the rectangle of that corner and size |
| `drawRoundRect(x, y, width, height, ellipseWidth, ellipseHeight = ellipseWidth)` | A rectangle with rounded corners. The last two are the whole width and height of a corner's ellipse |
| `moveTo(x, y)` | Starts a part of a path |
| `lineTo(x, y)` | A straight piece of the path |
| `curveTo(controlX, controlY, anchorX, anchorY)` | A curve to an anchor, bent towards one control point |
| `cubicCurveTo(controlX1, controlY1, controlX2, controlY2, anchorX, anchorY)` | A curve bent towards two control points |
| `drawArc(x, y, radius, startAngle, endAngle, anticlockwise = false)` | An arc in radians, as part of the path. A path already begun is joined to its start |

A shape needs a fill or a line: without either, `drawRect` and the others throw `GRAPHICS_FILL_REQUIRED`. A value that is not a finite number, or a negative size, throws `GRAPHICS_VALUE_INVALID`.

## Line ends, corners and dashes

The fourth argument of `lineStyle` is an object. Every part of it may be left out.

| Option | Values | Without it |
| --- | --- | --- |
| `caps` | `'none'`: an open line ends flat at its last point. `'round'`: in a half circle. `'square'`: in a half square | `'none'` |
| `joints` | `'miter'`: the outside of a corner is a point. `'round'`: an arc. `'bevel'`: a flat cut | `'miter'` |
| `miterLimit` | A mitre longer than this many half-widths is cut flat, like a bevel. At least 1 | 4 |
| `dash` | Up to 16 lengths in the sprite's units: a dash, a gap, a dash, and so on. An odd count is taken twice over | A solid line |

```js
sprite.graphics.lineStyle(6, 0xffffff, 1, { caps: 'round', joints: 'round', dash: [16, 12] }).moveTo(20, 20).lineTo(200, 20).lineTo(200, 120);
```

- Two pieces of a line meet in one point on the inside of their corner, so a translucent line is not darker at a corner. Where a line is wider than the curve it follows is tight, its pieces do lie over each other.
- The pattern of dashes runs on round corners. Each dash is a line of its own, with the ends that `caps` gives. A dash of no length is not drawn, even with round ends.
- A closed outline, such as `drawRect` or a path that returns to its start, has a corner where it closes and no ends.

## Gradients

A gradient is a fill. Its colours are given as stops: `{ offset, color, alpha }`, with `offset` from 0 at the start to 1 at the end and `alpha` 1 unless given. Two to sixteen stops, in the order of their offsets.

```js
// From red at x = 20 to half transparent blue at x = 120. Left of 20 is red, right of 120 is that blue.
sprite.graphics.beginLinearGradientFill(20, 0, 120, 0, [{ offset: 0, color: 0xff0000 }, { offset: 1, color: 0x0000ff, alpha: 0.5 }]).drawRect(0, 0, 140, 40).endFill();
// White at the centre, green halfway out, black on the circle of radius 40 and beyond.
sprite.graphics.beginRadialGradientFill(50, 50, 40, [{ offset: 0, color: 0xffffff }, { offset: 0.5, color: 0x00ff00 }, { offset: 1, color: 0 }]).drawCircle(50, 50, 48).endFill();
```

- Colours between two stops are mixed as sRGB values, as a canvas mixes them. Before the first stop a shape has the first colour, and after the last stop the last. Two stops at one offset change the colour there at once.
- A gradient is drawn as the colours of the corners of triangles. The shape is cut across a linear gradient, and along rings and rays about the centre of a radial one, until the colour between corners is within a few parts in 255 of the gradient. The cuts follow the colours, so a gradient much smaller than its shape, or off to one side of it, comes out as close as a large one. A fill takes at most 16,384 triangles; one that would need more is cut more coarsely all over.
- What that comes to, for two strong colours: a linear gradient is 18 to 24 triangles over a 200 by 100 rectangle, along a side or the diagonal, and 34 to 40 over a rounded button of 200 by 60. A radial gradient costs more, because it is cut round the circle as well as outward: 540 to 740 triangles for a disc of radius 40 and not many more for a larger one. Three colours are 40 to 48 triangles over that rectangle and 1,464 to 1,752 for a disc of radius 200. A glow of one colour that fades out takes 32 to 100. The cutting takes a few milliseconds at most for the busiest of these and is done when the shape is drawn, not each frame. An image costs two triangles, so prefer one where many sprites each have a radial gradient of several colours.
- `beginGradientFill` takes what older code passes: `'linear'` or `'radial'`, colours, alphas, ratios from 0 to 255, and a matrix `{ a, b, c, d, tx, ty }` that places the gradient's own square, 1638.4 units wide and centred on the origin, in the sprite. For a box of a width and height at a corner, with no rotation, that matrix is `{ a: width / 1638.4, b: 0, c: 0, d: height / 1638.4, tx: x + width / 2, ty: y + height / 2 }`. `new Matrix().createGradientBox(width, height, rotation, x, y)` sets it, with a rotation in radians as well: at `Math.PI / 2` a linear gradient runs from the top of the box to its bottom.
- A line takes a gradient too, after its `lineStyle`: `lineLinearGradientStyle`, `lineRadialGradientStyle`, or `lineGradientStyle` with the arguments of `beginGradientFill`. It is drawn and cut as a fill of the gradient is, and its colours and alphas are the gradient's. With no line set it does nothing; the next `lineStyle` ends it.

## Image fills

`beginBitmapFill(lease, matrix, repeat)` fills with an image. `lease` is the lease of a texture, as a `Bitmap` takes.

```js
// Each pixel of the image two units wide, the image starting at (140, 104) and repeating across the shape.
sprite.graphics.beginBitmapFill(lease, { a: 2, b: 0, c: 0, d: 2, tx: 140, ty: 104 }).drawRoundRect(140, 104, 96, 32, 16).endFill();
```

- `matrix` places the image in the sprite: its pixel (x, y) is drawn at `a·x + c·y + tx`, `b·x + d·y + ty`. Without it a pixel is one unit and the image starts at the sprite's origin.
- The image repeats in both directions. With `repeat` false its edge pixels go on outwards instead; it is not cut off at its edge.
- The texture may be a whole image or a part of an atlas: a crop made by `createTexture(image, rect)`, or a view made by `createTextureView` with trimmed margins and a quarter turn. A part repeats with the period of its untrimmed size, `logicalWidth` by `logicalHeight`, and nothing of the atlas around it shows. Its trimmed margins are transparent in every tile, as Egret's `BitmapFillMode.REPEAT` draws a trimmed frame. With `repeat` false a part goes on outwards as its untrimmed edge, which is transparent where a margin was trimmed.
- A repeating image or part is drawn no farther than 8,192 of its own untrimmed pixels from where it starts. A shape that reaches beyond that is refused with `GRAPHICS_BUDGET`.
- The sprite's material chooses the filter, as for any image: nearest by default, or `linear` through `sharedMaterial`, which mixes texels across the edges of tiles as they would mix inside one image.

```js
// A frame of an atlas, 6 by 5 untrimmed with a margin of one texel, tiled across a 240 by 40 strip.
const frame = createTextureView(atlas, {
  packed: { x: 5, y: 3, width: 4, height: 3 }, logicalWidth: 6, logicalHeight: 5, trimX: 1, trimY: 1, quarterTurn: 0
});
// ...lease `frame` as any texture, then:
sprite.graphics.beginBitmapFill(frameLease).drawRect(0, 0, 240, 40).endFill();
```
- Keep the lease for as long as the drawing is shown. A frame with a drawing whose lease was released is refused.
- An image fills, it does not line.

## How fills, lines and paths go together

- A shape is drawn with the fill and the line that are set when it is drawn. Its line is centred on its outline and drawn over its fill.
- A path is everything from a `moveTo` up to the next `beginFill`, `endFill`, `lineStyle` or `draw...` shape. It takes the fill and line that were set when it began.
- A filled path is closed for the fill: its last point is joined to its first. Its line is closed only where its ends meet.
- The parts of one path, each begun with `moveTo`, are filled together by the non-zero rule, as a canvas fills them. A part drawn the other way round inside another is a hole. Parts that overlap, and an outline that crosses itself, are painted once. Shapes drawn with `drawRect`, `drawCircle` and the others are each filled by themselves.
- A path is drawn as soon as it has enough points. A line needs no `endFill`.
- Shapes are drawn in the order of the calls, later ones over earlier ones.

## What a frame carries

A sprite that draws only filled rectangles keeps them as rectangles, as before. Any other shape, or any line, turns the sprite's whole drawing into one mesh of coloured triangles, in drawing order, with one white pixel as its texture. An image fill is a mesh of its own over its image, so a sprite that draws a colour, then an image, then a colour is three meshes in that order; at most 16. It follows the sprite's position, scale, rotation, alpha, clip, blend mode and filters like any other content.

- **Curves are straight pieces**, each within a quarter of a unit of the true curve: 16 for a circle of radius 10, 32 for radius 40, at most 128. A circle scaled up many times shows its corners; draw it larger instead. Under a `smoothing` below 1 the pieces are finer, see below.
- **Edges are stepped unless `smoothing` is set.** A slanted or curved edge is a stair at the size of a pixel. `graphics.smoothing = 1` makes every shape and line drawn after it fade to nothing over one unit at its edge; see below.
- **A path with several parts, or one that crosses itself,** takes more triangles than a simple outline: it is cut into bands at every corner and crossing.

## Smoothed edges

```js
const g = sprite.graphics;
g.smoothing = 1;
g.beginFill(0xe05050).drawCircle(60, 60, 40).endFill();
```

- `smoothing` is a width in the sprite's units, from 0 to 8; it is 0 at first. It applies to what is drawn after it is set, until it is set again; `clear()` leaves it as it is.
- A band of triangles that wide is added around the shape, fading from the shape's colour at its edge to nothing. The shape is that much larger: its bounds, and where it is hit, include the band. Two triangles are added for each side of the outline, so a circle of 64 sides has 128 more.
- One unit suits a shape shown at the size it is drawn. A sprite scaled to three times its size has a band three pixels wide; draw it with a third of a unit.
- For a screen with more than one pixel to the unit, set one divided by their number, `1 / (game.canvas.width / game.screen.width)`. The band is then a pixel wide, and from the engine after 7.4.0 on curves are finer too: each piece is within a quarter of the band's width of the true curve, so a circle shows no corners. With `smoothing = 0.5`, a circle of radius 20 has 32 sides instead of 20.
- A fill that has a line has no band of its own, since its edge is under the line; the line has one on each side and at its ends.
- A sprite of filled rectangles alone stays rectangles and has no band. An image fill has no band.
- Where a shape crosses itself, or a line crosses itself, the bands lie over each other and that place is a little more opaque.

## Limits

| Limit | Value | What happens beyond it |
| --- | --- | --- |
| Different drawings in one frame | 4,096 | The frame is refused with `FRAME_BUDGET_EXCEEDED` |
| Triangles in one frame, of all meshes | 65,536 | The frame is refused with `FRAME_BUDGET_EXCEEDED` |
| Points of one path being drawn | 8,192 | The call throws `GRAPHICS_BUDGET` and the sprite keeps what it had |
| Width of a line | 1,024 | `GRAPHICS_VALUE_INVALID` |
| Meshes of one sprite: each change between an image fill and anything else begins one | 16 | The call throws `GRAPHICS_BUDGET` and the sprite keeps what it had |
| Dashes of one line | 16,384 | The call throws `GRAPHICS_BUDGET` and the sprite keeps what it had |
| Triangles of one fill with holes or crossings | 16,384 | `GRAPHICS_BUDGET` when the path is finished, by `endFill` or the next fill, line or shape. The path is dropped and what was drawn before it stays |

Sprites that draw exactly the same thing share one drawing, however many they are: 300 bullets drawn as the same circle count once. Sprites that each draw something different count each. In practice the triangles are what runs out first: 65,536 in a frame is some 2,000 circles of radius 40, or 500 of radius 600. A drawing is counted once however many sprites show it, but its triangles are counted for each sprite that shows it.

`getBounds()` covers the shapes and the width of their lines. A sprite with `touchEnabled` and no `hitArea` is hit on its drawing: inside a triangle of its shapes, so a circle is not hit in the corners of its bounds and a hole is not hit at all. With a `hitArea` that rectangle is used instead.

## Preparing a static texture for a large drawing

For a dense, mostly static native drawing such as a board inside a modal, `game.browser.textureFromStaticGraphics` prepares an ordinary engine texture from the existing authored Graphics. It is separate from the retained GPU **background** layers: it does CPU raster preparation once, and the resulting Bitmap participates in the normal display tree, clips, order and image budgets. It creates neither a Canvas2D drawing nor another renderer.

```js
const drawingScope = game.engine.createScope();
const drawing = drawingScope.use(new Sprite()); // genuine, bound to this Engine, never attached
drawing.graphics.beginFill(0x557760).drawRoundRect(0, 0, 800, 470, 12).endFill();
const abort = new AbortController();
let lease;
try {
  lease = await game.browser.textureFromStaticGraphics(drawing, {
    width: 800, height: 470, density: 1.5, signal: abort.signal
  });
} finally {
  drawingScope.dispose();
}
const bitmap = game.scope.use(new Bitmap(lease));
bitmap.scaleX = bitmap.scaleY = 1 / 1.5;
panel.addChild(bitmap);
```

- Width and height are positive logical units starting at (0,0); density is 0.25 to 4 (1 unless given). Physical dimensions round up to pixels and are at most 2,048 on each side and 2,097,152 pixels, with up to 8 MiB of returned straight RGBA data and 32 MiB of working float accumulation (excluding capture, temporary geometry, and other asset copies). Choose the Bitmap's actual logical dimensions explicitly if the rounded pixel extent differs.
- The drawing is a genuine detached same-Engine display tree; each node is still authenticated and charged against the normal 65,536 captured-mesh-triangle and other capture limits. The Engine-owned private capture produces an immutable detached snapshot with the root's own transform and no Stage/ancestor state. It does not attach or render the source; the public Engine type is unchanged. Bake captures after the requesting action returns; keep the source live and detached until the preparation settles.
- Solid native fills, colored geometry, lines, gradients, smoothing, nested transforms/alpha and rectangular clipping follow the actual prepared polygons and normal source-over material in the selected blend space. Sampled images, bitmap fills, other meshes, non-normal blending and display effects are explicitly refused; hidden nodes are still admitted by capture. Rasterization uses pixel centers and the selected density, so scaled or antialiased edges can differ from fresh GPU drawing. The baked subtree is already composed: a later group alpha is not the same as applying that alpha separately to each originally overlapping draw.
- One bake is admitted per BrowserGame; another request rejects with `STATIC_GRAPHICS_PENDING`. Abort the optional signal, or dispose the game, to cancel (`STATIC_GRAPHICS_CANCELED`); no new lease is returned. Preparation and scanline work yield cooperatively between bounded steps, using the browser task scheduler where supported or a timer otherwise. A capture or single preparation step is not interruptible, and the approximately 4 ms yielding threshold is not a frame-time guarantee. Large shapes are prepared in up to 2,048-triangle pieces; the complete source capture and total prepared vertices (1,048,576), clipping predicates (16,777,216), tuple comparisons (8,388,608), and raster pixel candidates (48 Mi) are bounded. Budget refusals identify draw/part and category where relevant; normal live-frame protections remain unchanged.
- This is not automatic cache invalidation: when art or density changes, request another texture, publish the accepted new lease, release the replaced lease after use, and release the final lease on view disposal. The game scope also owns all returned leases. Keep real controls, hit areas and changing markers separate from cached pixels. No source display is kept alive by the resulting texture.

The original [308-cell board browser fixture](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/play/verify-static-graphics.mjs) compares direct native Graphics, this bake and an equivalent Canvas2D reference inside an ordinary Play modal. In an actual local Edge 158 WebGL2 SwiftShader run, 20,068 captured triangles exceeded the live Host's preparation budget (not its capture triangle cap), with zero submissions; the cached version retained 32 triangles including its dynamic and UI content, produced a visible 1,200 × 705 texture (3,384,000 RGBA bytes) and submitted frames without geometry failures. An initial matched interior pixel agreed exactly with the Canvas reference. The earlier 1.8 s software sample had a native bake of 208.8 ms after 10.7 ms of authoring, versus 157.1 ms after 3.4 ms for the Canvas reference. In the final 4 s sample, native authoring/bake took 11.9/253.3 ms and the first submitted callback arrived after 392.3 ms; Canvas took 4.2/148.0 ms and 284.7 ms. The first available screenshot was captured after four accepted frames in each cached mode, not an assertion about the literal first frame. The native/Canvas RAF p95/max were both about 45.9/75.0 ms (106/112 intervals); the same rendered-frame CPU p95 was 46.1/46.2 ms, and the Long Tasks observer recorded one qualifying task of 76/77 ms during each pan. The pre-pan task maxima of 246/250 ms include setup, first rendering and screenshot activity; they are not attributed solely to the bake. These bounded software-host observations include first preparation and texture lease admission; they show improved admission over direct Graphics, a slower first native bake than Canvas, and no established steady-state speedup over Canvas. This is not a GPU-resident render target. Actual GPU timing, physical phones, and automatic cache recovery on other hosts are not established by this fixture.
