// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSteering, hint, projectPoint } from '../board.mjs';
import { evaluate } from '../../rules/index.ts';

test('a keyboard and multiple fingers share one direction until the last release', () => {
  const moves = [];
  const steering = createSteering(value => moves.push(value));
  steering.press('ArrowRight', 'right');
  steering.press(7, 'right');
  steering.press(9, 'down');
  steering.release('ArrowRight');
  steering.release('ArrowRight');
  steering.press('KeyA', 'left');
  steering.release(9);
  steering.release('KeyA');
  steering.reset();
  steering.release(7);
  steering.reset();
  assert.deepEqual(moves, [
    { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
    { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }
  ]);
});

test('the full logical play area maps onto the inset court without clipping its edges', () => {
  assert.deepEqual(projectPoint({ x: 0, y: 0 }), { x: 36, y: 36 });
  assert.deepEqual(projectPoint({ x: 500, y: 500 }), { x: 360, y: 180 });
  assert.deepEqual(projectPoint({ x: 1000, y: 1000 }), { x: 684, y: 324 });
});

test('buzzer guidance follows the actual seat projection, including wrong and locked answers', () => {
  let state = null;
  let nowMs = 1;
  const step = (seat, type, payload = {}) => {
    const result = evaluate({
      game: 'buzzer', state, input: { seat, type, payload },
      ctx: { nowMs: nowMs++, seq: String(nowMs), seed: 49, config: { lockOnWrong: true } }
    });
    assert.ok(result.views, result.error);
    state = result.state;
    return result.views;
  };
  assert.match(hint(step('system', 'init').p2), /房主/);
  const first = step('p1', 'start');
  assert.match(hint(first.p2), /抢答/);
  assert.match(hint(first.spectator), /观战/);
  const locked = step('p2', 'buzz');
  assert.match(hint(locked.p1), /2 号/);
  assert.match(hint(locked.p2), /答案/);
  const [a, b] = first.p2.question.match(/\d+/g).map(Number);
  const choice = first.p2.choices.findIndex(x => x !== a + b);
  const wrong = step('p2', 'answer', { choice });
  assert.match(hint(wrong.p2), /下一题/);
  assert.doesNotMatch(hint(wrong.spectator), /答错/);
});
