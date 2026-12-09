// SPDX-License-Identifier: Apache-2.0
// Links in rich text through the public paragraph entry: a run with an href is a link, its boxes come from the laid-out
// paragraph, and a tap on its text, delivered by a genuine pointer input on a genuine Engine, dispatches TextEvent.LINK
// on the paragraph once. The canvas provider runs over a stand-in 2D context whose letters have known widths: a Latin
// letter is half the size and a space a quarter. Real fonts and a real tap are checked in a browser separately.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Event, createEngine, createEventType } from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { TextEvent, createParagraph, createParagraphCache } from '@egret/engine/paragraph';
import { createCanvasParagraphProvider } from '@egret/engine/web/paragraph';
import { createUiSemantics } from '@egret/engine/ui/semantics';
import { host } from '../helpers/engine.mjs';

function standIn() {
  const createCanvas = () => {
    const context = {
      font: '10px sans-serif',
      fillStyle: '#000000',
      textBaseline: 'alphabetic',
      textAlign: 'left',
      measureText(text) {
        const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)[1]);
        let width = 0;
        for (const ch of text) width += ch === ' ' ? size / 4 : size / 2;
        return {
          width,
          actualBoundingBoxLeft: 0,
          actualBoundingBoxRight: width,
          actualBoundingBoxAscent: size * 0.7,
          actualBoundingBoxDescent: size * 0.1,
          fontBoundingBoxAscent: size * 0.8,
          fontBoundingBoxDescent: size * 0.2
        };
      },
      fillText() {},
      setTransform() {},
      clearRect() {},
      getImageData(x, y, w, h) {
        return { data: new Uint8ClampedArray(w * h * 4).fill(255) };
      }
    };
    return { width: 0, height: 0, getContext: () => context };
  };
  return { createCanvas };
}
// 60 wide at size 10: "Open the " on the first line, "north gate " on the second and "now" on the third, each 10 tall.
// The link "the north gate" starts on the first line and wraps onto the second.
const GATE = 'Open the north gate now';
const request = changes => ({
  text: GATE,
  width: 60,
  fontFamilies: ['sans-serif'],
  fontSize: 10,
  locale: 'en',
  direction: 'ltr',
  fillColor: 0xffffff,
  density: 1,
  runs: [{ start: 5, end: 19, href: 'event:gate' }],
  ...changes
});
async function fixture(t, provider = createCanvasParagraphProvider(standIn())) {
  const engine = await createEngine({ host: host().adapter });
  const scope = engine.createScope();
  t.after(async () => {
    scope.dispose();
    await engine.dispose();
  });
  const cache = createParagraphCache(engine.assets, { provider });
  const paragraph = createParagraph(engine, scope, cache);
  return { engine, scope, cache, paragraph };
}
let clock = 0;
function tapper(input) {
  return (x, y) => {
    const session = input.begin({
      pointerId: 1,
      pointerType: 'touch',
      globalX: x,
      globalY: y,
      buttons: 1,
      timestamp: ++clock
    });
    input.end(session, { globalX: x, globalY: y, buttons: 0, timestamp: ++clock });
  };
}

// Break caught: a wrapped link given one box across both lines, or only its first line; a link's box only as tall as
// its glyphs; two runs with one href reported as two links; a link shown before its image is.
test('PL01 a link has a box on every line it is laid out on, as tall as the line, and shows with its image', async t => {
  const { paragraph } = await fixture(t);
  paragraph.setRequest(
    request({
      text: GATE + ' or wait',
      runs: [
        { start: 5, end: 9, href: 'event:gate', fillColor: 0xffcc00 },
        { start: 9, end: 19, href: 'event:gate' },
        { start: 24, end: 26, href: 'event:or' }
      ]
    })
  );
  assert.deepEqual(paragraph.getLinks(), [], 'nothing is shown before a prepare');
  const metrics = await paragraph.prepare();
  assert.deepEqual(
    metrics.lines.map(line => [line.start, line.end, line.height]),
    [
      [0, 9, 10],
      [9, 20, 10],
      [20, 31, 10]
    ]
  );
  const [gate, or] = paragraph.getLinks();
  assert.equal(paragraph.getLinks().length, 2);
  assert.deepEqual(
    { href: gate.href, text: gate.text, start: gate.start, end: gate.end },
    { href: 'event:gate', text: 'the north gate', start: 5, end: 19 }
  );
  assert.deepEqual(gate.boxes, [
    { left: 22.5, top: 0, right: 40, bottom: 10 },
    { left: 0, top: 10, right: 47.5, bottom: 20 }
  ]);
  assert.deepEqual({ href: or.href, text: or.text }, { href: 'event:or', text: 'or' });
  assert.ok(Object.isFrozen(gate) && Object.isFrozen(gate.boxes) && Object.isFrozen(paragraph.getLinks()));
  // A link asks for the geometry it is found in.
  assert.ok(paragraph.getStatus().geometry !== undefined);
  // Points: half-open boxes, so an edge two links or two lines share is found once.
  assert.equal(paragraph.linkAt(30, 5), gate);
  assert.equal(paragraph.linkAt(10, 15), gate);
  assert.equal(paragraph.linkAt(22.5, 0), gate);
  assert.equal(paragraph.linkAt(40, 5), undefined);
  assert.equal(paragraph.linkAt(47.5, 15), undefined);
  assert.equal(paragraph.linkAt(5, 5), undefined);
  // "now or wait" is the third line: "or" runs from 17.5 to 27.5.
  assert.equal(paragraph.linkAt(5, 25), undefined);
  assert.equal(paragraph.linkAt(20, 25), or);
  assert.deepEqual(or.boxes, [{ left: 17.5, top: 20, right: 27.5, bottom: 30 }]);
  assert.throws(() => paragraph.linkAt(Number.NaN, 0), { code: 'PARAGRAPH_GEOMETRY_POINT_INVALID' });
  // A new request shows its links when its image is shown, and not before.
  paragraph.setRequest(request({ runs: [{ start: 0, end: 4, href: 'event:open' }] }));
  assert.equal(paragraph.getLinks()[0], gate);
  await paragraph.prepare();
  assert.deepEqual(
    paragraph.getLinks().map(link => [link.href, link.text]),
    [['event:open', 'Open']]
  );
});

// Break caught: a tap on a link dispatched twice, or dispatched for text that is no link, or for a paragraph without a
// hit area; a second binding of the same tap doubling the event; a binding outliving its holders.
test('PL02 a tap on a link dispatches TextEvent.LINK on the paragraph once, by the hit area the paragraph has', async t => {
  const { engine, scope, paragraph } = await fixture(t);
  engine.stage.addChild(paragraph);
  paragraph.x = 100;
  paragraph.y = 50;
  paragraph.setRequest(request());
  await paragraph.prepare();
  const input = createPointerInput({ engine, scope, width: 320, height: 180 });
  const tap = tapper(input),
    seen = [];
  paragraph.on(TextEvent.LINK, event => {
    assert.equal(event.target, paragraph);
    seen.push([event.payload.href, event.payload.text]);
  });
  let bubbled = 0;
  engine.stage.on(TextEvent.LINK, () => bubbled++);
  const release = paragraph.activateLinksWith(input.events.tap);
  // Touch enabled without a hit area: the paragraph draws through a child, so nothing of it is picked.
  paragraph.touchEnabled = true;
  tap(130, 55);
  assert.deepEqual(seen, []);
  paragraph.hitArea = { x: 0, y: 0, width: 60, height: 30 };
  tap(130, 55);
  tap(110, 65);
  assert.deepEqual(seen, [
    ['event:gate', 'the north gate'],
    ['event:gate', 'the north gate']
  ]);
  seen.length = 0;
  // Text that is no link, a point past the link's end on its second line, and a point outside the hit area.
  tap(105, 55);
  tap(155, 65);
  tap(105, 75);
  tap(130, 90);
  assert.deepEqual(seen, []);
  // Another binding of the same type shares the one listener; the event still comes once a tap.
  const second = paragraph.activateLinksWith(input.events.tap);
  tap(130, 55);
  assert.equal(seen.length, 1);
  release();
  release();
  tap(130, 55);
  assert.equal(seen.length, 2, 'the other holder keeps it');
  second();
  tap(130, 55);
  assert.equal(seen.length, 2, 'no holder: no activation');
  assert.equal(bubbled, 0, 'the link event does not bubble');
  // A signal ends a binding as its function does; one already aborted binds nothing.
  const controller = new AbortController();
  paragraph.activateLinksWith(input.events.tap, { signal: controller.signal });
  tap(130, 55);
  controller.abort();
  tap(130, 55);
  assert.equal(seen.length, 3);
  paragraph.activateLinksWith(input.events.tap, { signal: AbortSignal.abort() });
  tap(130, 55);
  assert.equal(seen.length, 3);
  input.dispose();
});

// Break caught: an activation type of another input refused, or its event taken from a node the paragraph contains.
test('PL03 any event type that carries a stage point activates links, only with the paragraph as its target', async t => {
  const { engine, paragraph } = await fixture(t);
  engine.stage.addChild(paragraph);
  paragraph.setRequest(request());
  await paragraph.prepare();
  const click = createEventType('game.click', { bubbles: true });
  const seen = [];
  paragraph.on(TextEvent.LINK, event => seen.push(event.payload.href));
  paragraph.activateLinksWith(click);
  paragraph.dispatchEvent(new Event(click, { globalX: 30, globalY: 5 }));
  assert.deepEqual(seen, ['event:gate']);
  // An event aimed at the stage passes no paragraph; one without a finite point activates nothing.
  engine.stage.dispatchEvent(new Event(click, { globalX: 30, globalY: 5 }));
  paragraph.dispatchEvent(new Event(click, { globalX: Number.NaN, globalY: 5 }));
  paragraph.dispatchEvent(new Event(click, null));
  assert.deepEqual(seen, ['event:gate']);
  assert.throws(() => paragraph.activateLinksWith(null), { code: 'PARAGRAPH_REQUEST_INVALID' });
  paragraph.dispose();
  assert.deepEqual(paragraph.getLinks(), []);
  assert.throws(() => paragraph.activateLinksWith(click), { code: 'PARAGRAPH_DISPOSED' });
});

// Break caught: a key or an assistive action that cannot reach a link, a stale link activated after a new layout, or
// a link without an accessible name.
test('PL04 activateLink serves keys and assistive actions: once for a shown link, never for a stale one', async t => {
  const { engine, paragraph } = await fixture(t);
  engine.stage.addChild(paragraph);
  paragraph.setRequest(request());
  await paragraph.prepare();
  const seen = [];
  paragraph.on(TextEvent.LINK, event => seen.push(event.payload.text));
  const [gate] = paragraph.getLinks();
  // An assistive tree names the link by its text and performs it through the paragraph.
  const semantics = createUiSemantics();
  semantics.add({
    id: 'gate',
    role: 'button',
    describe: () => {
      const box = gate.boxes[0];
      const corner = paragraph.localToGlobal(box.left, box.top);
      return { name: gate.text, bounds: { x: corner.x, y: corner.y, width: box.right - box.left, height: 10 } };
    },
    onActivate: () => paragraph.activateLink(gate)
  });
  const snapshot = semantics.publish();
  assert.equal(snapshot.nodes[0].name, 'the north gate');
  assert.equal(semantics.perform('gate', 'activate'), true);
  assert.deepEqual(seen, ['the north gate']);
  assert.equal(paragraph.activateLink(gate), true);
  assert.equal(seen.length, 2);
  // The same text laid out again gives new links; the old one is no longer shown.
  paragraph.setRequest(request({ width: 200 }));
  await paragraph.prepare();
  assert.equal(paragraph.activateLink(gate), false);
  assert.equal(paragraph.activateLink({ ...paragraph.getLinks()[0] }), false, 'a copy is not a link it shows');
  assert.equal(seen.length, 2);
  assert.equal(paragraph.activateLink(paragraph.getLinks()[0]), true);
  assert.equal(seen.length, 3);
  semantics.dispose();
});

// Break caught: an href sent to the provider or made part of the cache key, a link-only run sent as a style, a
// request with a link prepared without geometry, or a bad href admitted.
test('PL05 providers never see an href; links share the image of the same text, and bad hrefs are refused', async t => {
  const asked = [];
  const canvas = createCanvasParagraphProvider(standIn());
  const provider = {
    identity: 'recording',
    capabilities: canvas.capabilities,
    prepare(value, context) {
      asked.push(value);
      return canvas.prepare(value, context);
    }
  };
  const { engine, scope, cache, paragraph } = await fixture(t, provider);
  paragraph.setRequest(
    request({
      runs: [
        { start: 5, end: 19, href: 'event:gate' },
        { start: 20, end: 23, fillColor: 1 }
      ]
    })
  );
  await paragraph.prepare();
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].runs, [{ start: 20, end: 23, fillColor: 1 }]);
  assert.equal(asked[0].textGeometry, true);
  assert.ok(!JSON.stringify(asked[0]).includes('event:'));
  // Another href on the same text draws nothing new.
  const other = createParagraph(engine, scope, cache);
  other.setRequest(
    request({
      runs: [
        { start: 5, end: 19, href: 'event:wall' },
        { start: 20, end: 23, fillColor: 1 }
      ]
    })
  );
  await other.prepare();
  assert.equal(asked.length, 1);
  assert.equal(cache.getStatus().entries, 1);
  assert.equal(other.getLinks()[0].href, 'event:wall');
  // A run that is only a link styles nothing.
  other.setRequest(request());
  await other.prepare();
  assert.equal(asked[1].runs, undefined);
  for (const href of ['', 'a'.repeat(2049), 'event:\nx', 7, null])
    assert.throws(() => paragraph.setRequest(request({ runs: [{ start: 5, end: 19, href }] })), {
      code: 'PARAGRAPH_REQUEST_INVALID'
    });
  // A provider without geometry cannot place a link.
  const plain = await fixture(t, { identity: 'plain', capabilities: { styledRuns: true }, prepare: canvas.prepare });
  plain.paragraph.setRequest(request());
  await assert.rejects(plain.paragraph.prepare(), { code: 'PARAGRAPH_FEATURE_UNSUPPORTED' });
});
