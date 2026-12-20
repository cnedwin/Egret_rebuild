// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { evaluateQuest } from '../examples/referee/quest.ts';

const { config } = JSON.parse(readFileSync(new URL('../examples/referee/game.json', import.meta.url)));
function table() {
  let frame = null, seq = 0;
  function play(nowMs, seat, type, payload = {}, refusal) {
    const before = structuredClone(frame);
    const result = evaluateQuest(frame?.state ?? null, { seat, type, payload },
      { config, seed: 228, nowMs, seq: String(seq + 1) });
    assert.deepEqual(frame, before, 'rules must not mutate the previous commit');
    if (refusal) {
      assert.deepEqual(result, { error: refusal });
      return frame;
    }
    assert.ok(result.state, result.error);
    ++seq;
    frame = result;
    return result;
  }
  play(0, 'system', 'init');
  play(0, 'p2', 'start', {}, 'FORBIDDEN');
  play(0, 'p1', 'start');
  return play;
}
const ruling = (expectedSeq, intentSeq, choice) => ({ op: 'resolve', expectedSeq, requestId: 'judge_' + expectedSeq, intentSeq, choice });
const bell = (expectedSeq, timerId) => ({ op: 'timer', expectedSeq, requestId: 'timer_' + expectedSeq, timerId });

test('private intentions survive a controller change, without granting player authority', () => {
  const play = table();
  play(0, 'p2', 'choose', { choice: 0 }, 'NOT_YOUR_TURN');
  play(0, 'p1', 'choose', { choice: 1, seat: 'p4' }, 'INVALID_INPUT');
  play(0, 'p1', 'choose', { choice: 4 }, 'INVALID_INPUT');
  const { views } = play(1, 'p1', 'choose', { choice: 1 });
  assert.deepEqual(views.p1.private, { tone: 0, certified: null, submitted: 1 });
  for (const [seat, view] of Object.entries(views)) {
    assert.deepEqual(view.actions, []);
    assert.deepEqual(view.choices, []);
    for (const key of ['tones', 'refereeV1', 'intentSeq', 'timerId', 'pending']) assert.ok(!(key in view));
    if (seat === 'spectator') assert.ok(!('private' in view));
    else if (seat !== 'p1') assert.equal(view.private.submitted, null);
  }
  play(2, 'p1', 'choose', { choice: 2 }, 'LOCKED');
  play(2, 'p1', 'referee', ruling('3', '3', 2), 'FORBIDDEN');
  play(2, 'spectator', 'referee', bell('3', 'bell_2'), 'FORBIDDEN');
  play(2, 'system', 'control', { seat: 'p1', bot: true });
  play(2, 'system', 'referee', ruling('3', '3', 2), 'STALE_SEQ');
  play(2, 'system', 'referee', ruling('4', '4', 2), 'STALE_INTENT');
  play(2, 'system', 'referee', ruling('4', '3', 4), 'INVALID_INPUT');
  const next = play(3, 'system', 'referee', ruling('4', '3', 0));
  assert.equal(next.views.p1.private.certified, 0);
  assert.equal(next.views.spectator.scores.p1, 4);
  assert.equal(next.state.refereeV1.pending, null);
  play(3, 'system', 'referee', ruling('5', '3', 2), 'STALE_INTENT');
});

test('a late return cannot offer an expired choice', () => {
  const play = table();
  const away = play(1, 'system', 'control', { seat: 'p1', bot: true });
  const end = away.state.refereeV1.timer.dueMs;
  const back = play(end, 'system', 'control', { seat: 'p1', bot: false });
  assert.deepEqual(back.views.p1.actions, []);
  play(end, 'p1', 'choose', { choice: 0 }, 'EXPIRED');
});

test('only a matching business timer can settle a due turn, with or without an intent', () => {
  const play = table(), due = config.lampMs;
  play(1, 'p1', 'choose', { choice: 2 });
  play(due - 1, 'system', 'referee', bell('3', 'bell_2'), 'TOO_EARLY');
  play(due, 'system', 'tick', {}, 'IDLE');
  play(due, 'system', 'referee', ruling('3', '3', 1), 'EXPIRED');
  const fired = play(due, 'system', 'referee', bell('3', 'bell_2'));
  assert.equal(fired.views.p1.private.certified, 2);
  play(2 * due, 'p2', 'choose', { choice: 2 }, 'EXPIRED');
  play(2 * due, 'system', 'referee', bell('4', 'bell_2'), 'STALE_TIMER');
  const skipped = play(2 * due, 'system', 'referee', bell('4', 'bell_4'));
  assert.equal(skipped.views.spectator.scores.p2, 0);
  assert.equal(skipped.views.spectator.turn, 'p3');
});

test('all four seats can submit once, ties and the terminal projection replay exactly', () => {
  function game() {
    const play = table();
    let last;
    for (let i = 0; i < 4; i++) {
      const intent = play(i, 'p' + (i + 1), 'choose', { choice: i });
      const seq = intent.state.refereeV1.pending.intentSeq;
      last = play(i, 'system', 'referee', ruling(seq, seq, i));
    }
    play(5, 'system', 'referee', bell('10', 'bell_8'), 'FINISHED');
    assert.equal(last.winner, 'p1');
    assert.deepEqual(last.views.spectator.scores, { p1: 4, p2: 4, p3: 4, p4: 4 });
    assert.deepEqual(last.state.refereeV1, { pending: null, timer: null });
    for (const view of Object.values(last.views)) {
      assert.equal(view.phase, 'finished');
      assert.deepEqual(view.actions, []);
    }
    return last;
  }
  assert.deepEqual(game(), game());
});
