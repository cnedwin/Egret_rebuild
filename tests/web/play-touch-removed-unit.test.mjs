// SPDX-License-Identifier: Apache-2.0
// UNIT: Play's touch controls when the game removes one, with a finger on it or not. A test-owned game makes genuine
// public Sprites under a layer on a genuine Engine Stage, and a test-owned port records, in order, every key the
// controls hold and let go and every place of the stick. The only private import is the built
// packages/engine/dist/web/play/playTouch.js. Pointer events are plain objects given to the module, so these cases
// establish its release order and what it writes to an ended node, not browser input:
// examples/play/verify-touch-removed.mjs drives the same removals through the public play() in a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as egret from '@egret/engine';
import { createPlayTouch } from '../../packages/engine/dist/web/play/playTouch.js';
import { host } from '../helpers/engine.mjs';

const A = { x: 50, y: 50, radius: 24, key: 'space', always: true },
  B = { x: 130, y: 50, radius: 24, key: 'z', always: true },
  STICK = { x: 70, y: 125, radius: 40, always: true },
  PUSHED = { x: 110, y: 125 },
  ELSEWHERE = { x: 230, y: 160 };
const finger = (pointerId, place) => ({ pointerType: 'touch', pointerId, clientX: place.x, clientY: place.y });
/** What an action gave, or the code of what it threw: a write to an ended node throws OBJECT_DISPOSED. */
const outcome = action => {
  try {
    return action();
  } catch (cause) {
    return cause instanceof egret.EgretError ? cause.code : 'THROWN: ' + cause?.message;
  }
};

/** The controls of one game on a genuine Engine Stage, with the port that records what they tell the game. */
async function playTouch(t) {
  const engine = await egret.createEngine({ host: host().adapter });
  const scope = engine.createScope();
  const layer = new egret.Sprite(),
    ui = new egret.Sprite();
  engine.stage.addChild(ui);
  engine.stage.addChild(layer);
  const told = [];
  let modal = false;
  const game = {
    browser: { pointer: undefined, stage: engine.stage },
    scope,
    safe: { x: 0, y: 0, width: 320, height: 180 },
    ui,
    sprite(draw, parent) {
      const node = new egret.Sprite();
      draw?.(node.graphics);
      parent.addChild(node);
      return node;
    },
    // The words of a button are not what these cases read: a genuine Sprite stands for them.
    text(_words, options) {
      const label = new egret.Sprite();
      options.layer.addChild(label);
      return label;
    }
  };
  const touch = createPlayTouch(game, {
    hold: key => told.push(['hold', key]),
    letGo: key => told.push(['letGo', key]),
    stick: (x, y) => told.push(['stick', x, y]),
    toStage: (x, y) => ({ x, y }),
    cssScale: () => ({ x: 1, y: 1 }),
    allowFloating: () => true,
    modal: () => modal,
    failed: cause => told.push(['failed', cause?.code ?? String(cause)]),
    layer
  });
  t.after(async () => {
    scope.dispose();
    await engine.dispose();
    for (const node of [layer, ui]) if (!node.isDisposed) node.dispose();
  });
  return {
    touch,
    /** What the port was told since the last read. */
    told: () => told.splice(0),
    setModal: value => {
      modal = value;
    },
    /** `game.remove` in an update: off the stage at once, and ended when the step is over. */
    takeOff: node => node.parent?.removeChild(node),
    /** The end of a step, as Play ends it: what was removed is ended, then the controls follow. */
    endStep(...removed) {
      for (const node of removed) node.dispose();
      touch.sync();
    }
  };
}

test('UNIT PT01 a control that is not removed holds and lets go its key, and gives way to a modal view', async t => {
  const { touch, told, setModal } = await playTouch(t);
  const a = touch.button('A', A);
  assert.equal(touch.claim(finger(1, A)), true);
  assert.equal(touch.end(finger(1, A)), true);
  assert.deepEqual(told(), [
    ['hold', 'space'],
    ['letGo', 'space']
  ]);
  touch.claim(finger(2, A));
  setModal(true);
  touch.sync();
  assert.deepEqual(told(), [
    ['hold', 'space'],
    ['letGo', 'space']
  ]);
  assert.equal(a.visible, false);
  assert.equal(touch.claim(finger(3, A)), false, 'a hidden control takes no touch');
  setModal(false);
  touch.sync();
  assert.equal(a.visible, true);
  assert.equal(touch.end(finger(2, A)), false, 'the modal view already let the finger go');
  assert.deepEqual(told(), []);
});

test('UNIT PT02 a button removed in an update under a finger lets its key go when the step ends, and the other finger keeps its button', async t => {
  const { touch, told, takeOff, endStep } = await playTouch(t);
  const a = touch.button('A', A);
  touch.button('B', B);
  assert.equal(touch.claim(finger(1, A)), true);
  assert.equal(touch.claim(finger(2, B)), true);
  told();
  takeOff(a);
  assert.equal(
    outcome(() => endStep(a)),
    undefined
  );
  assert.deepEqual(told(), [['letGo', 'space']]);
  assert.equal(
    outcome(() => touch.move(finger(1, ELSEWHERE))),
    undefined
  );
  assert.equal(
    outcome(() => touch.end(finger(1, A))),
    false,
    'the lift of that finger has no control left'
  );
  assert.deepEqual(told(), []);
  assert.equal(touch.end(finger(2, B)), true);
  assert.deepEqual(told(), [['letGo', 'z']]);
});

test('UNIT PT03 a fixed stick removed in an update under a finger comes back when the step ends', async t => {
  const { touch, told, takeOff, endStep } = await playTouch(t);
  const stick = touch.stick(STICK);
  assert.equal(touch.claim(finger(1, STICK)), true);
  touch.move(finger(1, PUSHED));
  assert.deepEqual(told(), [
    ['stick', 0, 0],
    ['stick', 1, 0]
  ]);
  takeOff(stick);
  assert.equal(
    outcome(() => endStep(stick)),
    undefined
  );
  assert.deepEqual(told(), [['stick', 0, 0]]);
  assert.equal(
    outcome(() => touch.move(finger(1, { x: 120, y: 140 }))),
    undefined
  );
  assert.equal(
    outcome(() => touch.end(finger(1, PUSHED))),
    false
  );
  assert.deepEqual(told(), []);
});

test('UNIT PT04 removed by game.remove between two steps, a held control lets go when the step ends and a fresh finger does not take it', async t => {
  const { touch, told, takeOff, endStep } = await playTouch(t);
  const a = touch.button('A', A),
    b = touch.button('B', B),
    stick = touch.stick(STICK);
  touch.claim(finger(1, A));
  touch.claim(finger(2, STICK));
  touch.move(finger(2, PUSHED));
  told();
  for (const node of [a, b, stick]) takeOff(node);
  assert.equal(touch.claim(finger(3, B)), false, 'a control off the stage takes no fresh touch');
  assert.equal(touch.claim(finger(4, ELSEWHERE)), false);
  assert.deepEqual(told(), []);
  assert.equal(
    outcome(() => endStep(a, b, stick)),
    undefined
  );
  assert.deepEqual(told(), [
    ['letGo', 'space'],
    ['stick', 0, 0]
  ]);
  for (const id of [1, 2, 3, 4])
    assert.equal(
      outcome(() => touch.end(finger(id, ELSEWHERE))),
      false
    );
  assert.deepEqual(told(), []);
});

test('UNIT PT05 ended between two steps, a held control lets go at the next lift, move or landing of a finger', async t => {
  {
    const { touch, told } = await playTouch(t);
    const a = touch.button('A', A);
    touch.claim(finger(1, A));
    told();
    a.dispose();
    assert.equal(
      outcome(() => touch.end(finger(1, A))),
      true,
      'the lift is still the control finger'
    );
    assert.deepEqual(told(), [['letGo', 'space']]);
  }
  {
    const { touch, told } = await playTouch(t);
    const stick = touch.stick(STICK);
    touch.claim(finger(1, STICK));
    touch.move(finger(1, PUSHED));
    told();
    stick.dispose();
    assert.equal(
      outcome(() => touch.move(finger(1, { x: 115, y: 130 }))),
      undefined
    );
    assert.deepEqual(told(), [['stick', 0, 0]]);
    assert.equal(
      outcome(() => touch.end(finger(1, PUSHED))),
      false
    );
    assert.deepEqual(told(), []);
  }
  {
    const { touch, told } = await playTouch(t);
    const a = touch.button('A', A);
    touch.claim(finger(1, A));
    told();
    a.dispose();
    assert.equal(
      outcome(() => touch.claim(finger(2, ELSEWHERE))),
      false
    );
    assert.deepEqual(told(), [['letGo', 'space']]);
    assert.equal(
      outcome(() => touch.claim(finger(3, A))),
      false,
      'a fresh finger on the ended button takes nothing'
    );
    assert.equal(
      outcome(() => touch.end(finger(1, A))),
      false
    );
    assert.deepEqual(told(), []);
  }
});

test('UNIT PT06 a button the game takes off the stage takes no touch, and takes one again when put back', async t => {
  const { touch, told } = await playTouch(t);
  const a = touch.button('A', A);
  const layer = a.parent;
  layer.removeChild(a);
  touch.sync();
  assert.equal(touch.claim(finger(1, A)), false);
  assert.equal(touch.end(finger(1, A)), false);
  layer.addChild(a);
  touch.sync();
  assert.equal(touch.claim(finger(2, A)), true);
  assert.equal(touch.end(finger(2, A)), true);
  assert.deepEqual(told(), [
    ['hold', 'space'],
    ['letGo', 'space']
  ]);
});

test('UNIT PT07 only the knob of a held stick removed lets the stick go, and a fresh finger on its ring takes nothing', async t => {
  const { touch, told, takeOff, endStep } = await playTouch(t);
  const stick = touch.stick(STICK);
  const knob = stick.getChildAt(0);
  touch.claim(finger(1, STICK));
  touch.move(finger(1, PUSHED));
  told();
  takeOff(knob);
  assert.equal(
    outcome(() => endStep(knob)),
    undefined
  );
  assert.deepEqual(told(), [['stick', 0, 0]]);
  assert.equal(
    outcome(() => touch.move(finger(1, { x: 120, y: 140 }))),
    undefined
  );
  assert.equal(
    outcome(() => touch.end(finger(1, PUSHED))),
    false
  );
  assert.equal(
    outcome(() => touch.claim(finger(2, STICK))),
    false
  );
  assert.deepEqual(told(), []);
});

test('UNIT PT08 a blur, a modal view and a reset let an ended control go through the port and write nothing to it', async t => {
  {
    const { touch, told } = await playTouch(t);
    const a = touch.button('A', A);
    touch.button('B', B);
    touch.claim(finger(1, A));
    touch.claim(finger(2, B));
    told();
    a.dispose();
    assert.equal(
      outcome(() => touch.cancel()),
      undefined
    );
    assert.deepEqual(told(), [
      ['letGo', 'space'],
      ['letGo', 'z']
    ]);
  }
  {
    const { touch, told, setModal } = await playTouch(t);
    const a = touch.button('A', A),
      b = touch.button('B', B);
    touch.claim(finger(1, A));
    told();
    a.dispose();
    setModal(true);
    assert.equal(
      outcome(() => touch.sync()),
      undefined
    );
    assert.deepEqual(told(), [['letGo', 'space']]);
    assert.equal(b.visible, false);
    setModal(false);
    touch.sync();
    assert.equal(b.visible, true);
  }
  {
    const { touch, told } = await playTouch(t);
    const a = touch.button('A', A);
    touch.claim(finger(1, A));
    told();
    a.dispose();
    assert.equal(
      outcome(() => touch.reset()),
      undefined
    );
    assert.deepEqual(told(), [['letGo', 'space']]);
  }
});

test('UNIT PT09 a control made, or a modal view opened, after a control ended writes nothing to the ended one', async t => {
  const { touch, told, setModal } = await playTouch(t);
  const a = touch.button('A', A);
  touch.stick(STICK).dispose();
  a.dispose();
  const b = outcome(() => touch.button('B', B));
  assert.ok(b instanceof egret.Sprite, 'a button made after: ' + b);
  assert.equal(b.visible, true);
  const stick = outcome(() => touch.stick(STICK));
  assert.ok(stick instanceof egret.Sprite, 'a stick made after: ' + stick);
  setModal(true);
  assert.equal(
    outcome(() => touch.sync()),
    undefined
  );
  assert.deepEqual([b.visible, stick.visible], [false, false]);
  setModal(false);
  touch.sync();
  assert.deepEqual([b.visible, stick.visible], [true, true]);
  assert.equal(touch.claim(finger(1, B)), true);
  assert.equal(touch.end(finger(1, B)), true);
  assert.deepEqual(told(), [
    ['hold', 'z'],
    ['letGo', 'z']
  ]);
});
