// SPDX-License-Identifier: Apache-2.0
// Public behavior: how long a shape mask lasts. A node that is disposed no longer takes its mask, so the mask is drawn
// again where it is on the stage once nothing else takes it. A mask that is disposed no longer masks: the frame is still
// captured, and each node it masked draws as if its mask had been taken away. examples/vector-mask/verify.mjs draws the
// pixels of masks; these cases read the commands of captured frames.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as egret from '@egret/engine';

const RED = 0xff0000,
  GREEN = 0x00ff00,
  BLUE = 0x0000ff;
const hasCode = code => error => error?.code === code;
const host = () => ({ surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} });
async function scene(body) {
  const engine = await egret.createEngine({ host: host() }),
    scope = engine.createScope();
  try {
    await body({
      engine,
      scope,
      /** A sprite of one coloured square, owned by `owner` and added to `parent` unless that is null. */
      sprite(color, parent = engine.stage, owner = scope) {
        const node = owner.use(new egret.Sprite());
        node.graphics.beginFill(color).drawRect(0, 0, 40, 40).endFill();
        if (parent !== null) parent.addChild(node);
        return node;
      },
      capture: () => engine.captureSharedFrame({ width: 128, height: 128 })
    });
  } finally {
    scope.dispose();
    await engine.dispose();
  }
}
/** How many squares of a colour a frame draws. */
const drawsOf = (frame, color) => frame.commands.filter(c => c.kind === 'rect' && c.fillColor === color).length;
const effectsOf = frame => frame.commands.filter(c => c.kind === 'barrier' && c.reason === 'effect-enter');

// Break caught: leave a mask hidden for good once the node it masked is disposed.
test('SML01 a disposed node gives its mask back: the mask is drawn again where it is on the stage', () =>
  scene(async f => {
    const content = f.sprite(RED),
      mask = f.sprite(GREEN);
    content.renderEffect = { shapeMask: mask };
    let frame = f.capture();
    assert.equal(drawsOf(frame, GREEN), 0, 'a mask is not drawn while it masks');
    assert.equal(effectsOf(frame).length, 1);
    content.dispose();
    frame = f.capture();
    assert.equal(drawsOf(frame, GREEN), 1, 'the mask masks nothing now and is drawn');
    assert.equal(drawsOf(frame, RED), 0);
    assert.equal(effectsOf(frame).length, 0);
    // A disposed node holds no effect and no mask.
    assert.equal(content.renderEffect, undefined);
    assert.equal(content.mask, undefined);
    // The mask can mask another node, and is drawn again when that one lets it go.
    const other = f.sprite(BLUE);
    other.mask = mask;
    assert.equal(drawsOf(f.capture(), GREEN), 0);
    other.mask = null;
    assert.equal(drawsOf(f.capture(), GREEN), 1);
  }));

// Break caught: count a disposed node among a mask's users, or skip the nodes a container or a Scope disposes.
test('SML02 a mask taken by several nodes is drawn again once none of them takes it, however they are disposed', () =>
  scene(async f => {
    const mask = f.sprite(GREEN);
    const first = f.sprite(RED),
      holder = f.scope.use(new egret.DisplayObjectContainer());
    f.engine.stage.addChild(holder);
    const second = f.sprite(RED, holder),
      inner = f.engine.createScope(),
      third = f.sprite(BLUE, f.engine.stage, inner);
    for (const node of [first, second, third]) node.renderEffect = { shapeMask: mask };
    assert.equal(drawsOf(f.capture(), GREEN), 0);
    first.dispose();
    assert.equal(drawsOf(f.capture(), GREEN), 0, 'two nodes still take it');
    // A container disposes the child it owns with it.
    holder.dispose();
    assert.equal(second.isDisposed, true);
    assert.equal(drawsOf(f.capture(), GREEN), 0, 'one node still takes it');
    inner.dispose();
    assert.equal(third.isDisposed, true);
    const frame = f.capture();
    assert.equal(drawsOf(frame, GREEN), 1);
    assert.equal(effectsOf(frame).length, 0);
  }));

// Break caught: fail the whole frame when a mask is disposed under a node, or keep the disposed mask in the effect.
test('SML03 a disposed mask no longer masks: the frame is captured and the node draws as unmasked', () =>
  scene(async f => {
    const content = f.sprite(RED),
      mask = f.sprite(GREEN);
    content.mask = mask;
    assert.equal(drawsOf(f.capture(), RED), 1);
    assert.equal(effectsOf(f.capture()).length, 1);
    mask.dispose();
    assert.equal(content.mask, undefined);
    assert.equal(content.renderEffect, undefined);
    const frame = f.capture();
    assert.equal(effectsOf(frame).length, 0, 'nothing is left of the effect');
    assert.equal(drawsOf(frame, RED), 1);
    assert.equal(drawsOf(frame, GREEN), 0);
    // A disposed mask cannot be given again.
    assert.throws(() => (content.renderEffect = { shapeMask: mask }), hasCode('OBJECT_DISPOSED'));
    assert.throws(() => (content.mask = mask), hasCode('OBJECT_DISPOSED'));
    assert.equal(content.renderEffect, undefined);
    // Nor can one disposed by the descriptor's own getters after it was read: the effect before stays.
    const late = f.sprite(GREEN);
    content.renderEffect = { blurRadius: 1 };
    const disposing = {
      shapeMask: late,
      get glow() {
        late.dispose();
        return undefined;
      }
    };
    assert.throws(() => (content.renderEffect = disposing), hasCode('OBJECT_DISPOSED'));
    assert.deepEqual({ ...content.renderEffect }, { blurRadius: 1 });
    assert.equal(effectsOf(f.capture()).length, 1);
  }));

// Break caught: drop the rest of an effect with its mask, or keep an effect group that does nothing.
test('SML04 the rest of an effect stays when its mask is disposed, and an effect of nothing else goes', () =>
  scene(async f => {
    const matrix = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0];
    const blurred = f.sprite(RED),
      plain = f.sprite(BLUE),
      // A mask need not be on the stage.
      mask = f.sprite(GREEN, null);
    blurred.renderEffect = { shapeMask: mask, blurRadius: 2, colorMatrix: matrix };
    plain.renderEffect = { shapeMask: mask, blurRadius: 0 };
    assert.equal(effectsOf(f.capture()).length, 2);
    mask.dispose();
    assert.deepEqual({ ...blurred.renderEffect }, { blurRadius: 2, colorMatrix: matrix });
    assert.ok(Object.isFrozen(blurred.renderEffect));
    assert.equal(blurred.mask, undefined);
    assert.equal(plain.renderEffect, undefined);
    const effects = effectsOf(f.capture());
    assert.equal(effects.length, 1);
    assert.equal(effects[0].effect.blurRadius, 2);
    assert.equal(effects[0].effect.maskPageIndex, undefined);
    assert.equal(effects[0].effect.maskRect, undefined);
    assert.deepEqual(effects[0].effect.colorMatrix, matrix);
  }));

// Break caught: leave a mask of a disposed mask hidden, or fail a frame when a mask and its node go together.
test('SML05 masks and the nodes they mask disposed together, in either order or in a chain, leave nothing behind', () =>
  scene(async f => {
    // A chain: `top` masks `middle`, which masks `content`. Disposing `middle` lets `content` draw and `top` be drawn.
    const content = f.sprite(RED),
      middle = f.sprite(BLUE),
      top = f.sprite(GREEN);
    content.renderEffect = { shapeMask: middle };
    middle.renderEffect = { shapeMask: top };
    let frame = f.capture();
    assert.deepEqual([drawsOf(frame, RED), drawsOf(frame, BLUE), drawsOf(frame, GREEN)], [1, 0, 0]);
    middle.dispose();
    frame = f.capture();
    assert.deepEqual([drawsOf(frame, RED), drawsOf(frame, BLUE), drawsOf(frame, GREEN)], [1, 0, 1]);
    assert.equal(effectsOf(frame).length, 0);
    // A Scope disposes in the reverse order of acquisition: once the mask first, once the masked node first.
    for (const maskFirst of [true, false]) {
      const scope = f.engine.createScope();
      const masked = maskFirst ? f.sprite(RED, f.engine.stage, scope) : undefined,
        mask = f.sprite(GREEN, f.engine.stage, scope),
        late = maskFirst ? undefined : f.sprite(RED, f.engine.stage, scope);
      (masked ?? late).renderEffect = { shapeMask: mask };
      assert.equal(effectsOf(f.capture()).length, 1);
      scope.dispose();
      frame = f.capture();
      assert.equal(effectsOf(frame).length, 0);
      assert.deepEqual([drawsOf(frame, RED), drawsOf(frame, GREEN)], [1, 1], 'what was there before the Scope');
    }
  }));
