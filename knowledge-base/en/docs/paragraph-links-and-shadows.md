# Links and shadows in paragraphs

English | [简体中文](../../Cns/docs/paragraph-links-and-shadows.md)

Egret games put links in rich text: a `TextField` whose `textFlow` or parsed HTML holds `<a href="event:open">`, and a listener for `TextEvent.LINK` that opens a panel, starts a quest or shows a tip. In Engine 7.1.0 a paragraph run can carry an `href`. A tap or a click on its text dispatches `TextEvent.LINK` on the paragraph, with the href and the text of the link. The same release lets paragraphs and the labels of a browser game cast the shadow that text rasters already cast.

## Links

### A run with an href

A link is a styled run of [`@egret/engine/paragraph`](paragraph-styled-runs.md) with an `href`: a string of 1 to 2,048 UTF-16 units with no control characters. A run may be only a link, or a link with its own family, size or colour. Runs next to each other with the same href are one link, so a link whose words have two colours is still one link with one text. A paragraph does not colour or underline a link by itself: give the run a `fillColor` when the link should look like one.

```js
import { TextEvent, createParagraph, createParagraphCache } from '@egret/engine/paragraph';
import { createBrowserPointerInput } from '@egret/engine/web/pointer';

const paragraph = createParagraph(engine, scope, cache);
paragraph.setRequest({
  text: 'Open the north gate now, or wait by the river.',
  width: 240, fontFamilies: ['sans-serif'], fontSize: 20, locale: 'en', direction: 'ltr',
  fillColor: 0xffffff, density: devicePixelRatio,
  runs: [{ start: 5, end: 19, href: 'event:gate', fillColor: 0xffcc00 }],
});
const metrics = await paragraph.prepare();
engine.stage.addChild(paragraph);

// The paragraph is picked where its hit area is, as every node is.
paragraph.touchEnabled = true;
paragraph.hitArea = { x: 0, y: 0, width: metrics.width, height: metrics.height };

const input = createBrowserPointerInput({ engine, scope, width: 480, height: 320 });
paragraph.activateLinksWith(input.events.tap);
paragraph.on(TextEvent.LINK, event => {
  if (event.payload.href === 'event:gate') openGate(); // event.payload.text is 'the north gate'
});
```

The engine never opens an href. It is a value of the game: `event:gate`, a quest id or a URL that the game opens itself. Providers never see it, and it is not part of the cache key: two paragraphs of the same text and style with different links share one image.

### Where a link is

`paragraph.getLinks()` returns the links of the request whose image is shown, in source order. Each has `href`, `text`, `start` and `end` (UTF-16 offsets of the source text) and `boxes` in the paragraph's own units. A link has one box for each line it is laid out on: as wide as its characters on that line and as tall as the line, so a finger between the glyphs of a line still finds it. A link that wraps has a box on each of its lines; a link that a line cap hides has none. `paragraph.linkAt(x, y)` returns the link at a point in the paragraph's units. A box holds its left and top edges and not its right and bottom ones, so an edge two links or two lines share belongs to one of them.

The boxes come from the paragraph's [text geometry](paragraph-text-geometry.md). A request with a link always asks its provider for geometry, so the provider needs `capabilities.textGeometry`; without it the request is refused with `PARAGRAPH_FEATURE_UNSUPPORTED`. The canvas and CanvasKit providers both have it. `getStatus().geometry` is present for such a request.

Links change with the image. After `setRequest`, the old links stay until the new image is shown; a request that is refused or superseded leaves the image, the metrics, the geometry and the links that were shown together.

### Activation

`paragraph.activateLinksWith(type)` takes an event type that carries a stage point, `globalX` and `globalY`. Both `events.tap` of a pointer input and `events.activate` of a mouse input carry one. When an event of that type reaches the paragraph as its target, the paragraph finds the link under that point and dispatches `TextEvent.LINK` on itself, once. For a tap, the point is where the contact ended, within 12 stage units of where it began. The link event carries the `ParagraphLink` and does not bubble, as Egret's did not.

The rules of picking are unchanged. A paragraph draws through a child image that is not touch enabled, so it is picked only where it is touch enabled and has an authored `hitArea`. Without one, a tap on its text reaches no paragraph and activates nothing. An event whose target is another node is not the paragraph's activation, even when it passes through the paragraph.

One listener serves every call that gives the same type, so the event still comes once a tap however many parts of a game ask for it. Each call returns a function that ends its hold; the listener ends when every hold has ended, by its function or by the abort of the `signal` given with it, or when the paragraph is disposed. Give one activation type for each way a player activates: a mouse that drives both a pointer input and a mouse input of the same canvas would activate twice.

### Keys and assistive technology

A paragraph holds no keyboard focus, and Tab does not move between its links. A game that lets keys reach a link keeps the focus itself, as it does for its other drawn controls, and calls `paragraph.activateLink(link)` with a link of `getLinks()`. That dispatches the same event once. A link that the paragraph no longer shows, such as one read before a later layout or a copy of one, returns `false` and dispatches nothing.

For assistive technology, describe each link as a node of [UI semantics](ui-semantics.md). Its accessible name is `link.text`. The semantic set has no link role, and an `event:` link performs an action in the game rather than opening a page, so `button` is the role that says what it does:

```js
const [gate] = paragraph.getLinks();
semantics.add({
  id: 'gate', role: 'button',
  describe: () => {
    const box = gate.boxes[0], corner = paragraph.localToGlobal(box.left, box.top);
    return { name: gate.text, bounds: { x: corner.x, y: corner.y, width: box.right - box.left, height: box.bottom - box.top } };
  },
  onActivate: () => paragraph.activateLink(gate),
});
```

Read `getLinks()` again after each `prepare` and describe the links it returns; a node that keeps an old link activates nothing.

Out of scope: focus rings and a Tab order among links, a pointer cursor over a link, visited styles, underlines (paragraph runs have no decoration), and opening URLs.

### From Egret

| Egret | Here |
| --- | --- |
| `{ text: 'gate', style: { href: 'event:gate' } }` in `textFlow`, or `<a href="event:gate">` through `HtmlTextParser` | a run `{ start, end, href: 'event:gate' }` |
| `textField.touchEnabled = true` | `touchEnabled = true`, a `hitArea`, and `activateLinksWith(input.events.tap)` |
| `TextEvent.LINK` | `TextEvent.LINK` of `@egret/engine/paragraph` |
| `event.text`: the href after `event:` | `event.payload.href`: the whole href, `event:` included; `event.payload.text`: the link's text |

[Egret Migrate](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.md) does not drop links. Its compatible `TextField` lays out a migrated `textFlow`, keeps every `event:` link and dispatches the legacy `TextEvent.LINK` with the part after `event:`, as before; `tests/cli/egret-migrate-legacy-web.test.mjs` taps those links. It does not convert a text flow into a paragraph, so this change leaves it as it is.

## Shadows

### A paragraph's shadow

A paragraph request takes `shadow: { color, alpha, offsetX, offsetY, blur }` with the meaning of a [text raster's shadow](text-raster-t1-contract.md): the colour as 0xRRGGBB; an alpha from 0 to 1, 1 by default; an offset from −512 to 512 stage units on each axis, 0 by default; and a blur from 0 to 128 stage units, 0 by default, which is a Gaussian whose standard deviation is half of it. A shadow that is not sound is refused with `PARAGRAPH_REQUEST_INVALID` when the request is set. Omitted fields take their defaults before the request is keyed, so `{ color }` and the same shadow written in full share one image, and a change to any field makes another. A shadow of alpha 0 is no shadow and keys as none.

A provider draws a shadow only when it says so with `capabilities.shadow`. The cache refuses a shadow for any other provider with `PARAGRAPH_FEATURE_UNSUPPORTED`, before it reserves a slot or calls the provider. The canvas provider of `@egret/engine/web/paragraph` says so when its 2D context can draw one canvas on another (`drawImage` and `fillRect`), as the contexts of a page and of a WeChat mini game can. The CanvasKit provider does not cast shadows.

The shadow is part of the image and of nothing else. The canvas provider widens the ink by the shadow's offset and by three deviations of its blur, 1.5 × `blur`, so the image, its two guard pixels, its byte charge and its offset hold the shadow. The metrics, the lines and the geometry stay those of the text, so a shadow moves no layout and no link.

Its distances are stage units, and it looks the same at every density. The provider draws the glyphs opaque on a mask canvas of the image's size. It then draws the mask once, a whole image to the left, with a canvas shadow thrown back by that distance, its offset and blur multiplied by the density because a canvas shadow ignores the drawing transform. Only the shadow reaches the image, blurred as one shape: glyphs drawn one by one would each cast their own, and those would be lighter where they overlap. The opaque shadow is then brought to its alpha by keeping the image under a rectangle drawn at that alpha, and the glyphs follow without a shadow.

### Labels of a browser game

`createLabel`, `createAtlasLabel` and `createParagraphLabel` of [the browser game](browser-game.md) take the same `shadow`. It is drawn at the game's pixel ratio, and `label.set({ shadow: undefined })` takes it away.

```js
const title = await game.createLabel({ text: '第一章', fontSize: 32, shadow: { color: 0x000000, alpha: 0.6, offsetX: 2, offsetY: 2, blur: 3 } });
const story = await game.createParagraphLabel({ text, width: 280, shadow: { color: 0x101820, offsetY: 1 } });
```

## What was checked

- `tests/text/paragraph-links.test.mjs`: five cases on a genuine Engine with the canvas provider over a stand-in context whose letters have known widths. They cover the boxes of a link that wraps, links shown with their image, a tap delivered by a genuine pointer input that dispatches once and only through a hit area, shared and released bindings, activation by any event type with a stage point, `activateLink` from a UI semantics action, stale links, and providers that never see an href.
- `tests/text/paragraph-shadow.test.mjs`: four cases over a recording stand-in. They cover the image and placement at densities 1 and 2, the single cast and its canvas state, fading, keys and defaults, and refusals.
- `tests/web/browser-game-shadow.test.mjs`: a label, an atlas label and a paragraph label of a genuine BrowserGame at pixel ratio 2 cast their shadow and lose it.
- `tests/text/paragraph-links-types.test.mjs`: a strict consumer of the new types and six actual compiler refusals.

On December 9, 2026, a scratch page loaded the built public entries in installed Microsoft Edge 158.0.4370.61, headless, driven by Playwright 1.65.2 under Node 26.7.0 on Windows 11. A paragraph with a link that wraps was drawn by the WebGL2 Host with a pointer input of `@egret/engine/web/pointer`. A mouse click and a touch tap on each line of the link each dispatched one `TextEvent.LINK`; a click and a tap on text before the link, and a click outside the paragraph, dispatched none. White text with a red shadow was read back from the prepared image at densities 1 and 2: the right and bottom edges of a sharp shadow lay 6 to 7 and 4 stage units past those of the glyphs for an offset of (6, 4); an alpha of 0.5 gave 127; a blur of 4 reached 11.5 to 12 units past the glyphs; and no pixel touched the image's edge.

Not checked: Safari, Firefox and phones, a WeChat mini game, a person at a real mouse or touch screen, and any screen reader or other assistive technology.
