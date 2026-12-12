// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSteering, fireflyPath, hint, projectPoint } from '../board.mjs';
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

test('every relay layout keeps the wings and next light pointer inside the board', () => {
  for (let length = 5; length <= 48; length++) {
    const path = fireflyPath(length);
    assert.equal(path.length, length);
    for (const [i, { x, y, radius }] of path.entries()) {
      assert.ok(x - radius * 1.4 >= 0 && x + radius * 1.4 <= 720);
      assert.ok(y - radius * 1.6 - 16 >= 0 && y + radius <= 360);
      for (const other of path.slice(i + 1)) {
        assert.ok(Math.hypot(x - other.x, y - other.y) > 1.4 * (radius + other.radius));
      }
    }
  }
});

test('Firefly Relay hints follow the permitted counts and the server winner in reverse play', () => {
  let state = null;
  let turn = 0;
  function step(seat, type, payload = {}) {
    const result = evaluate({
      game: 'firefly', state, input: { seat, type, payload },
      ctx: { nowMs: ++turn, seq: String(turn), seed: 41, config: { length: 5, noRepeat: true, misere: true } }
    });
    assert.ok(result.views, result.error);
    state = result.state;
    return result.views;
  }
  assert.match(hint(step('system', 'init').p1), /房主/);
  const start = step('p1', 'start');
  assert.match(hint(start.p1), /1、2、3$/);
  assert.match(hint(start.p2), /等待 1 号/);
  assert.match(hint(start.spectator), /观战/);
  const next = step('p1', 'light', { count: 3 });
  assert.match(hint(next.p2), /1、2$/);
  const last = step('p2', 'light', { count: 1 });
  assert.match(hint(last.p1), /数字键 1$/);
  const end = step('p1', 'light', { count: 1 });
  assert.match(hint(end.p2), /恭喜/);
  assert.match(hint(end.spectator), /2 号玩家赢/);
});

test('the result identifies the winning team for players on both sides and for observers', () => {
  const view = { phase: 'finished', winner: 'teamB', teams: { p1: 'teamA', p10: 'teamB' } };
  assert.match(hint({ ...view, seat: 'p10' }), /你所在的 B 队/);
  assert.equal(hint({ ...view, seat: 'p1' }), 'B 队赢下本局');
  assert.equal(hint({ ...view, seat: 'spectator' }), 'B 队赢下本局');
  assert.equal(hint({ phase: 'finished', winner: 'p12', seat: 'p1' }), '12 号玩家赢下本局');
});
