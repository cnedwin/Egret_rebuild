// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateQuest } from './density/table.ts';

const config = Object.freeze({
  playerCount: 4, minPlayers: 4, teamCount: 0, fullRounds: true, turnLimit: 32, lampMs: 8000,
});
const seats = ['p1', 'p2', 'p3', 'p4'];
// Synthetic test values only. A live client independently generates 16 random bytes per seat.
const marker = (seat, table = 0) => (table * 16 + seats.indexOf(seat) + 10).toString(16).padStart(32, '0');
const move = (seat, choice, table) => ({ choice, marker: marker(seat, table) });
function resolve(state) {
  const { choice, intentSeq } = state.refereeV1.pending;
  return { op: 'resolve', requestId: 'r_' + intentSeq, expectedSeq: state.seq, intentSeq, choice };
}

function table(seed = 2) {
  let last, seq = 0;
  function step(seat, type, payload = {}, error, nowMs = seq) {
    const previous = last?.state ?? null;
    const before = JSON.stringify(previous);
    const result = evaluateQuest(previous, { seat, type, payload }, { config, seed, seq: String(seq + 1), nowMs });
    assert.ok(JSON.stringify(previous) === before, 'previous commit changed');
    if (error) {
      assert.deepEqual(result, { error });
      return last;
    }
    assert.ok(result.state, result.error);
    assert.equal(result.state.seq, String(++seq));
    assert.equal(result.state.refereeV1.timer, null);
    // Exercise the JSON boundary between successive stateless worker calls.
    last = JSON.parse(JSON.stringify(result));
    return last;
  }
  const initial = step('system', 'init');
  return { initial, step };
}

function verifyViews(frame, count, scores, tableId, cards, pending = null) {
  const { views, state, events } = frame;
  const round = Math.min(count + 1, 32);
  const hand = Math.ceil(round / 4);
  const turn = seats[(round - 1) % 4];
  const phase = count === 32 ? 'finished' : state.seq === '1' ? 'waiting' : 'playing';
  const winner = count === 32 ? seats.reduce((a, b) => scores[b] > scores[a] ? b : a) : null;
  assert.equal(frame.winner ?? null, winner);
  assert.deepEqual(state.refereeV1, { pending, timer: null });
  assert.deepEqual(Object.keys(views).sort(), [...seats, 'spectator']);
  assert.deepEqual(events, [{ type: pending ? 'intent' : count ? 'resolve' : phase === 'waiting' ? 'init' : 'start' }]);
  for (const [seat, view] of Object.entries(views)) {
    const active = phase === 'playing' && seat === turn && !pending;
    const { private: personal, ...board } = view;
    assert.deepEqual(board, {
      game: 'quest', seat, phase, nowMs: state.nowMs, bots: [], scores, winner, round, hand, turn,
      awaitingRuling: !!pending, dueMs: null,
      actions: phase === 'waiting' && seat === 'p1' ? ['start'] : active ? ['choose'] : [],
      choices: active ? [0, 1, 2, 3].map(choice => ({ choice })) : [],
    });
    if (seat === 'spectator') {
      assert.ok(!('private' in view));
      continue;
    }
    assert.deepEqual(Object.keys(personal).sort(), ['hand', 'marker', 'submitted']);
    const bound = seats.indexOf(seat) < count + Number(!!pending);
    assert.ok(personal.marker === (bound ? marker(seat, tableId) : null), 'wrong marker projection');
    assert.equal(personal.submitted, pending?.seat === seat ? pending.choice : null);
    assert.equal(personal.hand.length, 4);
    const key = hand + '/' + seat;
    const encoded = JSON.stringify(personal.hand);
    if (cards.has(key)) assert.ok(cards.get(key) === encoded, 'hand changed during play');
    else cards.set(key, encoded);
  }
}

function play(seed, tableId) {
  const { initial, step } = table(seed);
  const scores = { p1: 0, p2: 0, p3: 0, p4: 0 };
  const cards = new Map();
  verifyViews(initial, 0, scores, tableId, cards);
  let frame = step('p1', 'start');
  verifyViews(frame, 0, scores, tableId, cards);
  for (let i = 0; i < 32; ++i) {
    const seat = seats[i % 4];
    const choice = (Math.floor(i / 4) + i) % 4;
    const card = frame.views[seat].private.hand[choice];
    if (i === 4) step(seat, 'choose', move(seat, choice, tableId + 1), 'INVALID_INPUT');
    const intent = step(seat, 'choose', move(seat, choice, tableId));
    verifyViews(intent, i, scores, tableId, cards, { seat, choice, intentSeq: String(3 + 2 * i) });
    const action = resolve(intent.state);
    frame = step('system', 'referee', action);
    scores[seat] += 1 + card % 8;
    verifyViews(frame, i + 1, scores, tableId, cards);
    if (i === 3) assert.equal(frame.views.p1.hand, 2);
    if (i === 31) step('system', 'referee', action, 'FINISHED');
  }
  step('p4', 'choose', move('p4', 3, tableId), 'FINISHED');
  assert.equal(frame.state.seq, '66');
  assert.equal(cards.size, 32);
  const dealt = [...cards.values()].flatMap(row => JSON.parse(row));
  assert.equal(new Set(dealt).size, 128);
  assert.ok(dealt.every(n => Number.isInteger(n) && n >= 0 && n < 128));
  return { frame, scores, dealt };
}

test('eight hands, 32 pending intents, 32 single settlements and exact private projections', () => {
  const game = play(2, 0);
  assert.deepEqual(game.scores, { p1: 27, p2: 35, p3: 35, p4: 40 });
  assert.equal(game.frame.winner, 'p4');
  assert.ok(JSON.stringify(game) === JSON.stringify(play(2, 0)), 'replay diverged');
});

test('a different seed deals different cards and a final tie goes to the earlier seat', () => {
  const game = play(24, 1);
  assert.deepEqual(game.scores, { p1: 33, p2: 35, p3: 37, p4: 37 });
  assert.equal(game.frame.winner, 'p3');
  const other = play(2, 1);
  assert.ok(game.dealt.some((value, i) => value !== other.dealt[i]));
});

test('a committed score cannot be recalculated with a different seed mid-match', () => {
  const { step } = table(2);
  step('p1', 'start');
  const intent = step('p1', 'choose', move('p1', 0));
  const { state } = step('system', 'referee', resolve(intent.state));
  const next = { seat: 'p2', type: 'choose', payload: move('p2', 1) };
  const ctx = { config, seed: 2, seq: '5', nowMs: 4 };
  assert.deepEqual(evaluateQuest({ ...state, seed: 24 }, next, ctx), { error: 'INVALID_STATE' });
  assert.deepEqual(evaluateQuest(state, next, { ...ctx, seed: 24 }), { error: 'INVALID_STATE' });
  assert.equal(step(next.seat, next.type, next.payload).views.p1.scores.p1, 4);
});

test('interleaved tables isolate markers and rulings even with identical seeds, sequences and request IDs', () => {
  const a = table(2), b = table(2);
  const startA = a.step('p1', 'start');
  const startB = b.step('p1', 'start');
  assert.deepEqual(startA.views, startB.views);
  const first = a.step('p1', 'choose', move('p1', 0, 1));
  const second = b.step('p1', 'choose', move('p1', 1, 2));
  const left = resolve(first.state), right = resolve(second.state);
  assert.equal(left.requestId, right.requestId);
  assert.equal(left.expectedSeq, right.expectedSeq);
  a.step('system', 'referee', right, 'INVALID_INPUT');
  b.step('system', 'referee', left, 'INVALID_INPUT');
  const doneB = b.step('system', 'referee', right);
  const doneA = a.step('system', 'referee', left);
  for (const [id, intent, done, action] of [[1, first, doneA, left], [2, second, doneB, right]]) {
    assert.equal(done.views.p1.scores.p1, 1 + intent.views.p1.private.hand[action.choice] % 8);
    for (const frame of [intent, done]) {
      assert.equal(frame.views.p1.private.marker, marker('p1', id));
      assert.ok(!JSON.stringify(frame).includes(marker('p1', 3 - id)), 'cross-table marker');
      for (const seat of ['p2', 'p3', 'p4', 'spectator'])
        assert.ok(!JSON.stringify(frame.views[seat]).includes(marker('p1', id)), 'cross-seat marker');
    }
  }
});

test('only the active seat can bind its marker and submit a single choice', () => {
  const { step } = table();
  step('p2', 'start', {}, 'FORBIDDEN');
  step('p1', 'choose', move('p1', 1), 'NOT_STARTED');
  step('p1', 'start', null);
  step('p1', 'start', {}, 'ALREADY_STARTED');
  step('spectator', 'choose', move('p1', 1), 'FORBIDDEN');
  step('p2', 'choose', move('p2', 1), 'NOT_YOUR_TURN');
  for (const choice of [-1, 4, 1.5, '1', null]) step('p1', 'choose', move('p1', choice), 'INVALID_INPUT');
  for (const bad of [null, 2, 'a'.repeat(31), 'a'.repeat(33), 'A'.repeat(32), 'g'.repeat(32)])
    step('p1', 'choose', { choice: 1, marker: bad }, 'INVALID_INPUT');
  step('p1', 'choose', { choice: 1 }, 'INVALID_INPUT');
  step('p1', 'choose', { ...move('p1', 1), seat: 'p1' }, 'INVALID_INPUT');
  const first = step('p1', 'choose', move('p1', 0));
  step('p1', 'choose', move('p1', 0), 'LOCKED');
  step('p1', 'choose', move('p1', 1), 'LOCKED');
  const action = resolve(first.state);
  for (const seat of ['p1', 'spectator']) step(seat, 'referee', action, 'FORBIDDEN');
  for (const op of ['publish', 'timer']) step('system', 'referee', { ...action, op }, 'INVALID_INPUT');
  for (const extra of [{ choice: 1 }, { choice: 4 }, { requestId: '' }, { extra: true }])
    step('system', 'referee', { ...action, ...extra }, 'INVALID_INPUT');
  const next = step('system', 'referee', action);
  step('system', 'referee', action, 'STALE_SEQ');
  step('system', 'referee', { ...action, expectedSeq: next.state.seq }, 'STALE_INTENT');
  step('p1', 'choose', move('p1', 0), 'NOT_YOUR_TURN');
  step('p2', 'choose', move('p1', 0), 'INVALID_INPUT');
  const second = resolve(step('p2', 'choose', move('p2', 1)).state);
  step('system', 'referee', { ...second, requestId: action.requestId }, 'REQUEST_CONFLICT');
  step('system', 'referee', { ...second, intentSeq: action.intentSeq }, 'STALE_INTENT');
  assert.equal(step('system', 'referee', second).views.p1.round, 3);
});

test('control changes keep the seat and pending intent, with no clock-driven settlement', () => {
  const { step } = table();
  step('p1', 'start');
  const offline = { seat: 'p1', bot: true };
  step('p2', 'control', offline, 'FORBIDDEN');
  const away = step('system', 'control', offline);
  assert.deepEqual(away.views.p1.bots, ['p1']);
  assert.deepEqual(away.views.p1.actions, []);
  step('p1', 'choose', move('p1', 2), 'NOT_YOUR_TURN');
  step('system', 'tick', null, 'IDLE', 60000);
  const back = step('system', 'control', { ...offline, bot: false }, undefined, 60000);
  assert.deepEqual(back.views.p1.actions, ['choose']);
  const intent = step('p1', 'choose', move('p1', 2), undefined, 60001);
  const stale = resolve(intent.state);
  const held = step('system', 'control', offline, undefined, 60002);
  assert.deepEqual(held.state.refereeV1, intent.state.refereeV1);
  assert.equal(held.views.p1.private.marker, marker('p1'));
  assert.equal(held.views.p1.private.submitted, 2);
  assert.equal(held.views.p2.private.submitted, null);
  step('system', 'tick', {}, 'IDLE', 120000);
  step('system', 'referee', stale, 'STALE_SEQ', 120000);
  const current = resolve(held.state);
  step('system', 'referee', { ...current, intentSeq: current.expectedSeq }, 'STALE_INTENT', 120000);
  const done = step('system', 'referee', current, undefined, 120000);
  assert.equal(done.views.p2.round, 2);
  assert.equal(done.views.p1.private.submitted, null);
  assert.equal(done.views.p1.private.marker, marker('p1'));
});

test('reject invalid configuration, malformed prior states and nonconsecutive sequence numbers', () => {
  const { initial, step } = table();
  const ctx = { config, nowMs: 1, seed: 2, seq: '2' };
  const start = { seat: 'p1', type: 'start', payload: {} };
  const check = (state, overrides, error) =>
    assert.deepEqual(evaluateQuest(state, start, { ...ctx, ...overrides }), { error });
  for (const patch of [{ fullRounds: false }, { turnLimit: 4 }, { minPlayers: 2 }, { lampMs: 0 }])
    check(initial.state, { config: { ...config, ...patch } }, 'INVALID_CONFIG');
  for (const seq of ['02', '0', 2, '18446744073709551616']) check(initial.state, { seq }, 'INVALID_CONTEXT');
  for (const seq of ['1', '3']) check(initial.state, { seq }, 'INVALID_STATE');
  step('p1', 'start');
  const { state } = step('p1', 'choose', move('p1', 2));
  const { pending } = state.refereeV1;
  for (const patch of [
    { nowMs: 4 }, { markers: [null, null, null, null] }, { bots: ['p1', 'p1'] },
    { refereeV1: { pending, timer: {} } }, { refereeV1: { pending: { ...pending, seat: 'p3' }, timer: null } },
    { refereeV1: { pending: { ...pending, intentSeq: '4' }, timer: null } },
  ]) check({ ...state, ...patch }, { seq: '4', nowMs: 3 }, 'INVALID_STATE');
});
