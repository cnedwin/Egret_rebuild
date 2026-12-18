// SPDX-License-Identifier: Apache-2.0
// Pointer and hover input on stages near their node budgets, through the built public entries: a pick
// that the budget refuses refuses one sample, and a stage that a frame can draw can be touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, DisplayObjectContainer, EgretError, Sprite } from '@egret/engine';
import { createPointerInput } from '@egret/engine/input';
import { createHoverInput } from '@egret/engine/input/hover';
import { host } from '../helpers/engine.mjs';

const refusal = error =>
  error instanceof EgretError &&
  error.code === 'POINTER_INPUT_CALLBACK_FAILED' &&
  error.cause instanceof EgretError &&
  error.cause.code === 'HIT_TEST_TREE_LIMIT';
const hoverRefusal = error =>
  error instanceof EgretError &&
  error.code === 'HOVER_INPUT_CALLBACK_FAILED' &&
  error.cause instanceof EgretError &&
  error.cause.code === 'HIT_TEST_TREE_LIMIT';
const down = (id, x, timestamp) => ({
  pointerId: id,
  pointerType: 'touch',
  globalX: x,
  globalY: 10,
  buttons: 1,
  timestamp
});
const to = (x, timestamp, buttons = 1) => ({ globalX: x, globalY: 10, buttons, timestamp });
const over = (x, timestamp) => ({ pointerId: 1, pointerType: 'mouse', globalX: x, globalY: 10, timestamp });

// A button of 50 by 50 at the origin, a second one at x 100, and a map of hidden pooled sprites beside them.
async function scene(run, pooled) {
  const engine = await createEngine({ host: host().adapter });
  const scope = engine.createScope();
  const buttons = [0, 100].map(x => {
    const button = scope.use(new DisplayObjectContainer());
    button.x = x;
    button.hitArea = { x: 0, y: 0, width: 50, height: 50 };
    button.touchEnabled = true;
    engine.stage.addChild(button);
    return button;
  });
  const map = scope.use(new DisplayObjectContainer());
  engine.stage.addChild(map);
  const fill = count => {
    for (let i = 0; i < count; i++) {
      const sprite = new Sprite();
      sprite.visible = false;
      map.addChild(sprite);
    }
  };
  fill(pooled);
  try {
    await run({ engine, scope, buttons, map, fill });
  } finally {
    await engine.dispose();
  }
}

test('LIMIT pointer a begin the budget refuses admits nothing and leaves the input active', () =>
  scene(({ engine, scope, buttons: [button], map }) => {
    const notices = [];
    const input = createPointerInput({
      engine,
      scope,
      width: 200,
      height: 100,
      maxNodes: 4096,
      onContact: n => notices.push(n)
    });
    let taps = 0;
    button.on(input.events.tap, () => taps++);
    assert.throws(() => input.begin(down(1, 10, 1)), refusal);
    assert.equal(input.state, 'active');
    assert.equal(input.contacts.length, 0);
    assert.deepEqual(notices, []);
    // The same pointer may press again: nothing of the refused down is held.
    assert.throws(() => input.begin(down(1, 10, 1)), refusal);
    map.removeChildren();
    const session = input.begin(down(1, 10, 1));
    assert.equal(notices.at(-1).target, button);
    assert.equal(input.end(session, to(10, 2, 0)), true);
    assert.equal(taps, 1);
    assert.equal(input.state, 'active');
  }, 4200));

test('LIMIT pointer a released contact whose pick is refused ends alone with error while a held one goes on', () =>
  scene(({ engine, scope, buttons: [first, second], fill }) => {
    const notices = [];
    const input = createPointerInput({
      engine,
      scope,
      width: 200,
      height: 100,
      maxNodes: 4096,
      onContact: n => notices.push(n)
    });
    const held = input.begin(down(1, 110, 1)),
      released = input.begin(down(2, 10, 1));
    assert.equal(input.releaseCapture(released), true);
    fill(4200);
    assert.throws(() => input.move(released, to(20, 2)), refusal);
    assert.equal(input.state, 'active');
    assert.deepEqual(
      input.contacts.map(contact => contact.session),
      [held]
    );
    assert.deepEqual([notices.at(-1).kind, notices.at(-1).reason, notices.at(-1).target], ['cancel', 'error', first]);
    // A captured contact does not pick: it moves and ends on its target while the stage is over the budget.
    assert.equal(input.move(held, to(115, 3)), true);
    assert.equal(input.end(held, to(115, 4, 0)), true);
    assert.deepEqual(
      notices.slice(-2).map(n => [n.kind, n.target]),
      [
        ['move', second],
        ['end', second]
      ]
    );
    assert.equal(input.end(released, to(20, 5, 0)), false);
    assert.equal(input.state, 'active');
  }, 0));

test('LIMIT hover a sample the budget refuses leaves what was hovered and keeps the input active', () =>
  scene(({ engine, scope, buttons: [button], map, fill }) => {
    const notices = [];
    const input = createHoverInput({
      engine,
      scope,
      width: 200,
      height: 100,
      maxNodes: 4096,
      onHover: n => notices.push(n)
    });
    assert.equal(input.sample(over(10, 1)), button);
    fill(4200);
    assert.throws(() => input.sample(over(12, 2)), hoverRefusal);
    assert.equal(input.state, 'active');
    assert.deepEqual(input.hovers, []);
    assert.deepEqual(
      notices.map(n => [n.kind, n.reason]),
      [
        ['enter', undefined],
        ['leave', 'error']
      ]
    );
    assert.throws(
      () => input.wheel({ globalX: 10, globalY: 10, deltaX: 0, deltaY: 1, unit: 'pixel', timestamp: 3 }),
      hoverRefusal
    );
    assert.equal(input.state, 'active');
    map.removeChildren();
    assert.equal(input.sample(over(14, 4)), button);
    assert.deepEqual(notices.at(-1).kind, 'enter');
  }, 0));

test('LIMIT the defaults touch a stage of 4,200 nodes, as the audit script does', () =>
  scene(({ engine, scope, buttons: [button] }) => {
    const pointer = createPointerInput({ engine, scope, width: 200, height: 100 });
    const hover = createHoverInput({ engine, scope, width: 200, height: 100 });
    let taps = 0;
    button.on(pointer.events.tap, () => taps++);
    const session = pointer.begin(down(1, 10, 1));
    assert.equal(pointer.end(session, to(10, 2, 0)), true);
    assert.equal(hover.sample(over(10, 3)), button);
    assert.equal(taps, 1);
    assert.equal(pointer.state, 'active');
    assert.equal(hover.state, 'active');
  }, 4200));

// A frame takes up to 65,536 nodes, the Stage included: input with its default budget picks the same stage.
test('LIMIT the defaults touch a stage of exactly 65,536 nodes and refuse one more without closing', () =>
  scene(({ engine, scope, buttons: [button], fill }) => {
    const pointer = createPointerInput({ engine, scope, width: 200, height: 100 });
    const hover = createHoverInput({ engine, scope, width: 200, height: 100 });
    let taps = 0;
    button.on(pointer.events.tap, () => taps++);
    const session = pointer.begin(down(1, 10, 1));
    assert.equal(pointer.end(session, to(10, 2, 0)), true);
    assert.equal(hover.sample(over(10, 3)), button);
    assert.equal(taps, 1);
    fill(1);
    assert.throws(() => pointer.begin(down(2, 10, 4)), refusal);
    assert.throws(() => hover.sample(over(12, 5)), hoverRefusal);
    assert.equal(pointer.state, 'active');
    assert.equal(hover.state, 'active');
    assert.equal(pointer.contacts.length, 0);
  }, 65536 - 4));
