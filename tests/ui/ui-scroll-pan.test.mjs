// SPDX-License-Identifier: Apache-2.0
// Panning the content of a scroll view with a finger on a genuine Engine: the slop that keeps taps, rows of a managed
// list, nested viewports, drags of other controls, the ends of the range, and what the wheel and the keys still do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, DisplayObjectContainer, Sprite } from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createHoverInput } from '@egret/engine/input/hover';
import { createActionControl, createRangeControl, createScrollControl, createUiRoot } from '@egret/engine/ui';
import { spawnSync } from 'node:child_process';
import { host } from '../helpers/engine.mjs';

const coded = code => error => error?.code === code;
// A viewport of 100 by 100 at the origin, holding content whose button covers 0..100 by 40..60.
async function fixture(run) {
  const engine = await createEngine({ host: host().adapter }),
    scope = engine.createScope();
  const make = (parent, x, y, width, height) => {
    const node = scope.use(new DisplayObjectContainer());
    node.x = x;
    node.y = y;
    node.hitArea = { x: 0, y: 0, width, height };
    node.touchEnabled = true;
    parent.addChild(node);
    return node;
  };
  const viewport = make(engine.stage, 0, 0, 100, 100);
  viewport.clipRect = { x: 0, y: 0, width: 100, height: 100 };
  const content = scope.use(new DisplayObjectContainer());
  viewport.addChild(content);
  const button = make(content, 0, 40, 100, 20);
  const input = createPointerInput({ engine, scope, width: 300, height: 300 }),
    hover = createHoverInput({ engine, scope, width: 300, height: 300 });
  let clock = 0;
  const down = (x, y, pointerType = 'touch', id = 1) =>
    input.begin({ pointerId: id, pointerType, globalX: x, globalY: y, buttons: 1, timestamp: ++clock });
  const drag = (session, x, y) => input.move(session, { globalX: x, globalY: y, buttons: 1, timestamp: ++clock });
  const up = (session, x, y) => input.end(session, { globalX: x, globalY: y, buttons: 0, timestamp: ++clock });
  try {
    await run({ engine, scope, make, viewport, content, button, input, hover, down, drag, up, tick: () => ++clock });
  } finally {
    hover.dispose();
    input.dispose();
    await engine.dispose();
  }
}

test('SP01 a finger pans the content once it has gone past the slop, and the content follows it without a jump', async () =>
  fixture(({ viewport, content, input, down, drag, up }) => {
    const changes = [];
    const scroll = createScrollControl({
      viewportLength: 100,
      contentLength: 400,
      offset: 100,
      pan: { input, target: viewport },
      onScroll: offset => {
        content.y = -offset;
      },
      onPanChange: panning => changes.push(panning)
    });
    const contact = down(50, 80);
    drag(contact, 50, 72);
    assert.deepEqual([scroll.offset, scroll.panning], [100, false], 'eight units is still a press');
    drag(contact, 50, 66);
    assert.deepEqual([scroll.offset, scroll.panning], [100, true], 'past twelve it pans, from where the finger is');
    drag(contact, 50, 46);
    assert.equal(scroll.offset, 120, 'the content follows the finger up');
    drag(contact, 53, 76);
    assert.equal(scroll.offset, 90, 'and down, sideways movement aside');
    // Past the start the content stays, and it moves again as soon as the finger turns back.
    drag(contact, 53, 200);
    assert.equal(scroll.offset, 0);
    drag(contact, 53, 190);
    assert.equal(scroll.offset, 10);
    drag(contact, 53, -500);
    assert.equal(scroll.offset, 300);
    up(contact, 53, -500);
    assert.deepEqual([scroll.offset, scroll.panning, changes], [300, false, [true, false]]);
    assert.equal(content.y, -300);
  }));

test('SP02 touch pans by default; a mouse or a pen pans only when named, and a cancelled contact ends the pan', async () =>
  fixture(({ viewport, input, down, drag, up }) => {
    const touch = createScrollControl({ viewportLength: 100, contentLength: 400, pan: { input, target: viewport } });
    let contact = down(50, 80, 'mouse');
    drag(contact, 50, 20);
    up(contact, 50, 20);
    contact = down(50, 80, 'pen', 2);
    drag(contact, 50, 20);
    up(contact, 50, 20);
    assert.equal(touch.offset, 0, 'neither a mouse nor a pen pans a touch view');
    touch.dispose();
    const mouse = createScrollControl({
      viewportLength: 100,
      contentLength: 400,
      pan: { input, target: viewport, pointerTypes: ['mouse'], slop: 4 }
    });
    contact = down(50, 80, 'mouse');
    drag(contact, 50, 75);
    assert.equal(mouse.panning, true, 'a slop of four is passed at five');
    drag(contact, 50, 45);
    assert.equal(mouse.offset, 30);
    input.cancel(contact, 'pointercancel');
    assert.deepEqual([mouse.panning, mouse.offset], [false, 30]);
    contact = down(50, 80);
    drag(contact, 50, 20);
    up(contact, 50, 20);
    assert.equal(mouse.offset, 30, 'that view leaves a finger alone');
  }));

test('SP03 a tap on a button inside the view presses it; a drag that pans lets the press go and activates nothing', async () =>
  fixture(({ viewport, button, input, down, drag, up }) => {
    const log = [];
    createActionControl({
      input,
      target: button,
      onActivate: () => log.push('activate'),
      onPressChange: pressed => log.push(pressed ? 'press' : 'release')
    });
    const scroll = createScrollControl({ viewportLength: 100, contentLength: 400, pan: { input, target: viewport } });
    let contact = down(50, 50);
    drag(contact, 52, 58);
    up(contact, 52, 58);
    assert.deepEqual(log, ['press', 'release', 'activate'], 'a tap that wobbles is still a tap');
    assert.equal(scroll.offset, 0);
    log.length = 0;
    contact = down(50, 50);
    drag(contact, 50, 30);
    assert.deepEqual(log, ['press', 'release'], 'the press ends the moment the pan takes the contact');
    drag(contact, 50, 10);
    // Back where it began, the release still presses nothing.
    drag(contact, 50, 50);
    up(contact, 50, 50);
    assert.deepEqual(log, ['press', 'release']);
    assert.equal(scroll.panning, false);
  }));

test('SP04 a swipe across the axis does not pan, and nested views take the contact innermost first', async () =>
  fixture(({ make, viewport, content, input, down, drag, up }) => {
    // A sideways strip inside the content of the vertical view, 0..100 by 0..30.
    const strip = make(content, 0, 0, 100, 30);
    const outer = createScrollControl({ viewportLength: 100, contentLength: 400, pan: { input, target: viewport } });
    const inner = createScrollControl({
      axis: 'x',
      viewportLength: 100,
      contentLength: 300,
      pan: { input, target: strip }
    });
    let contact = down(50, 70);
    drag(contact, 20, 66);
    drag(contact, 20, 10);
    up(contact, 20, 10);
    assert.equal(outer.offset, 0, 'a contact that went across first is not a pan of this view');
    // On the strip, a sideways drag pans the strip and an upward one pans the view around it.
    contact = down(80, 15);
    drag(contact, 60, 14);
    drag(contact, 30, 14);
    up(contact, 30, 14);
    assert.deepEqual([inner.offset, outer.offset], [30, 0]);
    contact = down(50, 20);
    drag(contact, 49, 0);
    drag(contact, 49, -30);
    up(contact, 49, -30);
    assert.deepEqual([inner.offset, outer.offset], [30, 30]);
  }));

test('SP05 a view at its end hands a drag that way to a view outside it that can still move', async () =>
  fixture(({ make, viewport, content, input, down, drag, up }) => {
    const inner = make(content, 10, 10, 80, 50);
    const outer = createScrollControl({
        viewportLength: 100,
        contentLength: 400,
        offset: 50,
        pan: { input, target: viewport }
      }),
      nested = createScrollControl({ viewportLength: 50, contentLength: 200, pan: { input, target: inner } });
    // The inner view is at its start: a finger going down cannot move it, so the outer view takes the drag.
    let contact = down(50, 30);
    drag(contact, 50, 50);
    drag(contact, 50, 60);
    up(contact, 50, 60);
    assert.deepEqual([nested.offset, outer.offset], [0, 40]);
    // Going up it can move, and it is the inner view that pans.
    contact = down(50, 30);
    drag(contact, 50, 10);
    drag(contact, 50, 0);
    up(contact, 50, 0);
    assert.deepEqual([nested.offset, outer.offset], [10, 40]);
    // Alone, a view at its end still keeps the drag, so that releasing it presses nothing.
    outer.dispose();
    nested.scrollTo(0);
    contact = down(50, 30);
    drag(contact, 50, 60);
    assert.equal(nested.panning, true);
    up(contact, 50, 60);
    assert.equal(nested.offset, 0);
  }));

test('SP06 a slider or a scrollbar inside the view keeps its own drag, and a view whose content fits does not pan', async () =>
  fixture(({ make, viewport, content, input, down, drag, up }) => {
    const track = make(content, 0, 70, 100, 20);
    const slider = createRangeControl({ input, target: track, length: 100 });
    const bar = make(content, 90, 0, 10, 60);
    const scroll = createScrollControl({
      viewportLength: 100,
      contentLength: 400,
      thumb: { input, target: bar, trackLength: 60 },
      pan: { input, target: viewport }
    });
    let contact = down(20, 80);
    drag(contact, 20, 40);
    up(contact, 20, 40);
    assert.equal(scroll.offset, 0, 'the slider has the contact');
    assert.equal(slider.dragging, false);
    contact = down(95, 10);
    drag(contact, 95, 40);
    assert.deepEqual([scroll.dragging, scroll.panning], [true, false], 'the thumb drags, the content does not pan');
    up(contact, 95, 40);
    slider.setEnabled(false);
    const at = scroll.offset;
    contact = down(20, 80);
    drag(contact, 20, 40);
    drag(contact, 20, 0);
    up(contact, 20, 0);
    assert.equal(scroll.offset, at + 40, 'a disabled slider is content like any other');
    const fits = createScrollControl({ viewportLength: 100, contentLength: 80, pan: { input, target: viewport } });
    scroll.dispose();
    contact = down(50, 80);
    drag(contact, 50, 20);
    assert.equal(fits.panning, false);
    up(contact, 50, 20);
  }));

test('SP07 disabling or disposing a view ends its pan; the contact stays taken; the wheel and the keys still scroll', async () =>
  fixture(({ viewport, button, input, hover, down, drag, up, tick }) => {
    const log = [];
    createActionControl({ input, target: button, onActivate: () => log.push('activate') });
    const changes = [];
    const scroll = createScrollControl({
      viewportLength: 100,
      contentLength: 400,
      wheel: { hover, target: viewport, lineLength: 20 },
      pan: { input, target: viewport },
      onPanChange: panning => changes.push(panning)
    });
    let contact = down(50, 50);
    drag(contact, 50, 30);
    drag(contact, 50, 20);
    scroll.setEnabled(false);
    assert.deepEqual([scroll.panning, changes], [false, [true, false]]);
    drag(contact, 50, 0);
    up(contact, 50, 50);
    assert.deepEqual([scroll.offset, log], [10, []], 'nothing moved after, and the release pressed nothing');
    scroll.setEnabled(true);
    hover.wheel({ globalX: 50, globalY: 50, deltaX: 0, deltaY: 1, unit: 'line', timestamp: tick() });
    assert.equal(scroll.offset, 30);
    assert.equal(scroll.page(1), true);
    assert.equal(scroll.offset, 110);
    contact = down(50, 50);
    drag(contact, 50, 30);
    scroll.dispose();
    assert.deepEqual([scroll.panning, changes], [false, [true, false, true, false]]);
    up(contact, 50, 30);
    assert.deepEqual(log, []);
  }));

test('SP08 a finger pans a managed list from one of its rows, and a tap on a row still activates it', async () => {
  const engine = await createEngine({ host: host().adapter }),
    scope = engine.createScope();
  const input = createPointerInput({ engine, scope, width: 200, height: 200 });
  const log = [],
    controls = new Map();
  try {
    const root = createUiRoot({
      engine,
      scope,
      id: 'panel',
      viewport: { width: 100, height: 60 },
      density: 1,
      origin: { x: 10, y: 10 },
      input,
      tree: {
        id: 'list',
        kind: 'virtualList',
        explicitWidth: 100,
        explicitHeight: 60,
        source: {
          revision: 1,
          records: Array.from({ length: 30 }, (_, index) => ({
            key: 'k' + index,
            contentVersion: 0,
            estimatedHeight: 20,
            value: index
          })),
          bind(context) {
            const content = context.scope.use(new DisplayObjectContainer()),
              back = content.addChild(context.scope.use(new Sprite()));
            back.graphics.beginFill(1).drawRect(0, 0, context.width, 20).endFill();
            controls.set(
              context.key,
              createActionControl({ input, target: context.target, onActivate: () => log.push(context.key) })
            );
            return { content, measuredHeight: 20 };
          },
          unbind({ key }) {
            controls.get(key)?.dispose();
            controls.delete(key);
          }
        }
      },
      limits: { overscan: 1, residentCap: 16 }
    });
    const list = root.list('list');
    const commit = async () => {
      for (let round = 0; round < 8; round++) {
        const token = await root.prepare();
        if (token.status !== 'pending') return root.commit(token);
      }
      throw Error('Unstable fixture');
    };
    await commit();
    assert.equal(typeof list.target.on, 'function');
    assert.equal(list.target, list.target, 'the handle keeps one target');
    let publishing = Promise.resolve();
    const scroll = createScrollControl({
      viewportLength: 60,
      contentLength: 600,
      pan: { input, target: list.target },
      onScroll: offset => {
        list.setScrollOffset(offset);
        publishing = publishing.then(commit);
      }
    });
    let clock = 0;
    const down = (x, y) =>
      input.begin({ pointerId: 1, pointerType: 'touch', globalX: x, globalY: y, buttons: 1, timestamp: ++clock });
    const drag = async (contact, x, y) => {
      input.move(contact, { globalX: x, globalY: y, buttons: 1, timestamp: ++clock });
      await publishing;
    };
    const up = (contact, x, y) => input.end(contact, { globalX: x, globalY: y, buttons: 0, timestamp: ++clock });
    // A tap on the second row activates it.
    let contact = down(50, 35);
    up(contact, 50, 35);
    assert.deepEqual(log, ['k1']);
    // A drag up from the third row scrolls the list by the distance the finger went after the slop.
    contact = down(50, 65);
    await drag(contact, 50, 50);
    await drag(contact, 50, 20);
    assert.equal(scroll.panning, true);
    assert.equal(scroll.offset, 30);
    assert.equal(list.snapshot().scrollOffset, 30);
    await drag(contact, 50, 15);
    // The finger rests a fifth of a second before it lifts, so the list does not glide on.
    clock += 200;
    up(contact, 50, 15);
    assert.equal(scroll.gliding, false);
    assert.deepEqual([scroll.offset, list.snapshot().scrollOffset, log], [35, 35, ['k1']], 'the row was not activated');
    // The row now under the finger is the one a tap reaches.
    contact = down(50, 12);
    up(contact, 50, 12);
    assert.deepEqual(log, ['k1', 'k1'], 'the second row shows from 10 to 15, its last five units');
    contact = down(50, 30);
    up(contact, 50, 30);
    assert.deepEqual(log, ['k1', 'k1', 'k2']);
    scroll.dispose();
    root.dispose();
  } finally {
    input.dispose();
    await engine.dispose();
  }
});

test('SP09 options of a pan that are not sound are refused', async () =>
  fixture(({ viewport, input }) => {
    const good = { viewportLength: 100, contentLength: 200 };
    for (const pan of [
      null,
      {},
      { target: viewport },
      { input, target: {} },
      { input: {}, target: viewport },
      { input, target: viewport, slop: -1 },
      { input, target: viewport, slop: Number.NaN },
      { input, target: viewport, pointerTypes: [] },
      { input, target: viewport, pointerTypes: ['finger'] },
      { input, target: viewport, pointerTypes: ['touch', 'touch'] },
      { input, target: viewport, pointerTypes: 'touch' }
    ])
      assert.throws(() => createScrollControl({ ...good, pan }), coded('UI_CONTROL_OPTIONS'), JSON.stringify(pan));
    assert.throws(() => createScrollControl({ ...good, onPanChange: 1 }), coded('UI_CONTROL_OPTIONS'));
    const scroll = createScrollControl({ ...good, pan: { input, target: viewport, slop: 0 } });
    assert.equal(scroll.panning, false);
  }));

test('SP10 a strict consumer compiles against the pan and the target of a list, and four misuses are refused', () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/ui-scroll-pan.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
