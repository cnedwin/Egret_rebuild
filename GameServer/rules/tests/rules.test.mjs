// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate } from '../index.ts';

// Exercise the same JSON boundary as the runner, including the restoration of saved room state.
function room(game = 'buzzer', config = {}, seed = 42) {
  let result;
  let order = 0;
  function send(nowMs, seat, type, payload = {}, expectedError) {
    const ctx = { nowMs, seed, seq: String(order), config };
    const envelope = { game, state: result?.state ?? null, input: { seat, type, payload }, ctx };
    const before = JSON.stringify(envelope);
    const candidate = evaluate(envelope);
    assert.equal(JSON.stringify(envelope), before, 'the rule cannot mutate a committed snapshot');
    assert.equal(candidate.error, expectedError, JSON.stringify(envelope.input));
    if (expectedError !== undefined) {
      assert.deepEqual(candidate, { error: expectedError });
      return result;
    }
    assert.deepEqual(Object.keys(candidate.views).sort(), ['p1', 'p2', 'p3', 'p4', 'spectator']);
    assert.deepEqual(candidate.views.spectator.actions, []);
    assert.deepEqual(candidate, JSON.parse(JSON.stringify(candidate)));
    result = JSON.parse(JSON.stringify(candidate));
    order++;
    return result;
  }
  return { send, init: () => send(0, 'system', 'init'), start: () => send(0, 'p1', 'start') };
}

function solve(view) {
  const match = /^(\d+) \+ (\d+) = \?$/.exec(view.question);
  assert.ok(match);
  assert.equal(view.choices.length, 4);
  assert.equal(new Set(view.choices).size, 4);
  const index = view.choices.indexOf(Number(match[1]) + Number(match[2]));
  assert.notEqual(index, -1);
  return index;
}

test('only p1 can start, one seat wins the race, and only that seat can answer', () => {
  const { init, start, send } = room();
  const lobby = init().views;
  assert.deepEqual(lobby.p1.actions, ['start']);
  assert.deepEqual(lobby.p2.actions, []);
  assert.deepEqual(lobby.spectator.choices, []);
  send(0, 'p2', 'start', {}, 'FORBIDDEN');
  send(0, 'p2', 'buzz', {}, 'NOT_STARTED');
  send(0, 'system', 'tick', {}, 'IDLE');
  const active = start().views;
  assert.equal(active.p1.deadlineMs, 10_000);
  assert.equal(active.p1.targetScore, 5);
  assert.equal(active.p1.round, 1);
  assert.deepEqual(active.p1.actions, ['buzz']);
  send(0, 'p1', 'start', {}, 'ALREADY_STARTED');
  const buzz = send(1, 'p2', 'buzz');
  assert.equal(buzz.views.p1.holder, 'p2');
  assert.deepEqual(buzz.views.p1.actions, []);
  assert.deepEqual(buzz.views.p2.actions, ['answer']);
  send(1, 'p1', 'buzz', {}, 'BUZZ_TAKEN');
  send(1, 'p1', 'answer', { choice: 0 }, 'NOT_HOLDER');
  const next = send(2, 'p2', 'answer', { choice: solve(active.p2) });
  assert.equal(next.views.p1.round, 2);
  assert.deepEqual(next.views.p1.scores, { p1: 0, p2: 1, p3: 0, p4: 0 });
  send(2, 'p2', 'answer', { choice: 0 }, 'NOT_HOLDER');
});

test('wrong answers stay private and the configured lock has an observable first divergence', () => {
  for (const lockOnWrong of [false, true]) {
    const { init, start, send } = room('buzzer', { lockOnWrong });
    init();
    const correct = solve(start().views.p1);
    send(3, 'p1', 'buzz');
    const choice = (correct + 1) % 4;
    const { views } = send(4, 'p1', 'answer', { choice });
    assert.equal(views.p1.lastChoice, choice);
    assert.equal(views.p2.lastChoice, null);
    assert.equal(views.spectator.holder, null);
    assert.deepEqual(Object.keys(views.spectator).sort(), [
      'actions', 'bots', 'choices', 'deadlineMs', 'game', 'holder', 'nowMs', 'phase',
      'question', 'round', 'scores', 'seat', 'targetScore', 'winner'
    ]);
    for (const seat of ['p1', 'p2', 'p3', 'p4', 'spectator']) {
      const { lastChoice, actions, ...visible } = views[seat];
      const { actions: spectatorActions, ...publicView } = views.spectator;
      assert.deepEqual(visible, { ...publicView, seat });
    }
    assert.deepEqual(views.p2.actions, ['buzz']);
    assert.deepEqual(views.p1.actions, lockOnWrong ? [] : ['buzz']);
    if (lockOnWrong) {
      send(5, 'p1', 'buzz', {}, 'LOCKED');
      send(6, 'p2', 'buzz');
      assert.deepEqual(send(7, 'p2', 'answer', { choice: correct }).views.p1.actions, ['buzz']);
    } else {
      send(5, 'p1', 'buzz');
    }
  }
});

test('expiration takes priority at the exact deadline and idle ticks do not commit', () => {
  const { init, start, send } = room();
  init();
  start();
  send(100, 'system', 'tick', {}, 'IDLE');
  send(9999, 'p1', 'buzz');
  send(10_000, 'p1', 'answer', { choice: 0 }, 'EXPIRED');
  const next = send(10_000, 'system', 'tick');
  assert.equal(next.views.p1.round, 2);
  assert.equal(next.views.p1.deadlineMs, 20_000);
  assert.equal(next.views.p1.holder, null);
  send(10_000, 'system', 'tick', {}, 'IDLE');
});

test('a seeded match replays through five correct answers, then rejects new scoring', () => {
  function run(seed) {
    const { init, start, send } = room('buzzer', {}, seed);
    const trace = [init(), start()];
    for (let round = 1; round <= 5; round++) {
      const buzz = send(round * 10, 'p1', 'buzz');
      const score = send(round * 10 + 1, 'p1', 'answer', { choice: solve(buzz.views.p1) });
      trace.push(buzz, score);
      assert.equal(score.views.p1.scores.p1, round);
      assert.equal(score.winner, round < 5 ? undefined : 'p1');
    }
    assert.equal(trace.at(-1).views.spectator.phase, 'finished');
    assert.equal(trace.at(-1).views.spectator.winner, 'p1');
    assert.deepEqual(trace.at(-1).views.p1.actions, []);
    send(55, 'p1', 'buzz', {}, 'FINISHED');
    send(60, 'system', 'tick', {}, 'IDLE');
    return trace;
  }
  const trace = run(42);
  assert.deepEqual(run(42), trace);
  assert.notDeepEqual(run(43)[1].views.p1.choices, trace[1].views.p1.choices);
});

test('bot seats use legal inputs, model-free fallback scores, and humans can reclaim control', () => {
  const { init, start, send } = room();
  init();
  const correct = solve(start().views.p3);
  send(1, 'p3', 'buzz');
  send(2, 'p3', 'answer', { choice: correct });
  send(3, 'p1', 'control', { seat: 'p2', bot: true }, 'FORBIDDEN');
  assert.ok(send(3, 'system', 'control', { seat: 'p2', bot: true }).views.p2.bots.includes('p2'));
  send(4, 'p2', 'buzz', {}, 'FORBIDDEN');
  assert.deepEqual(send(5, 'system', 'control', { seat: 'p2', bot: false }).views.p2.bots, ['p3', 'p4']);
  const result = send(4002, 'system', 'tick');
  assert.ok(['p3', 'p4'].includes(result.views.spectator.holder));
  const next = send(4802, 'system', 'tick');
  assert.equal(next.views.spectator.round, 3);
  assert.equal(Object.values(next.views.p1.scores).reduce((a, b) => a + b), 2);
});

test('only system can submit a quiz action on behalf of a currently delegated seat', () => {
  const { init, start, send } = room();
  init();
  const choice = solve(start().views.p2);
  const buzz = { seat: 'p2', type: 'buzz' };
  const answer = { seat: 'p2', type: 'answer', choice };
  send(1, 'system', 'bot', buzz, 'FORBIDDEN');
  send(2, 'system', 'control', { seat: 'p2', bot: true });
  send(3, 'p1', 'bot', buzz, 'FORBIDDEN');
  send(3, 'p2', 'buzz', {}, 'FORBIDDEN');
  for (const data of [null, { ...buzz, seat: 'p3' }, { ...buzz, choice }, { ...answer, choice: 4 },
    { ...answer, score: 1 }, { ...buzz, type: 'start' }]) {
    send(3, 'system', 'bot', data, 'INVALID_INPUT');
  }
  send(3, 'system', 'bot', answer, 'NOT_HOLDER');
  assert.equal(send(4, 'system', 'bot', buzz).views.p2.holder, 'p2');
  send(5, 'system', 'control', { seat: 'p2', bot: false });
  send(6, 'system', 'bot', answer, 'FORBIDDEN');
  assert.equal(send(6, 'p2', 'answer', { choice }).views.p2.scores.p2, 1);
  const dribble = room('dribble');
  dribble.init();
  dribble.start();
  dribble.send(1, 'system', 'control', { seat: 'p2', bot: true });
  dribble.send(2, 'system', 'bot', buzz, 'INVALID_INPUT');
});

test('malformed payloads, invented seats, forged clocks, and unexpected config values are refused', () => {
  const { init, start, send } = room();
  init();
  start();
  send(5, 'spectator', 'buzz', {}, 'FORBIDDEN');
  send(5, '__proto__', 'buzz', {}, 'FORBIDDEN');
  send(5, 'p1', 'tick', {}, 'FORBIDDEN');
  send(5, 'p1', 'buzz', { score: 5 }, 'INVALID_INPUT');
  send(5, 'p1', 'buzz', { seat: 'p4' }, 'INVALID_INPUT');
  send(5, 'p1', 'buzz', null);
  send(4, 'p1', 'answer', { choice: 1 }, 'INVALID_CONTEXT');
  for (const data of [null, [], {}, '1', { choice: -1 }, { choice: 4 }, { choice: 1.5 }, { choice: '1' },
      { choice: 1, scores: { p1: 5 } }, JSON.parse('{"choice":1,"__proto__":{}}')]) {
    send(6, 'p1', 'answer', data, 'INVALID_INPUT');
  }
  for (const config of [{ targetScore: 0 }, { lockOnWrong: 0 }, { questionMs: 0 }, { botDelayMs: -1 }]) {
    room('buzzer', config).send(0, 'system', 'init', {}, 'INVALID_CONFIG');
  }
  for (const invalid of [null, [], {}, { input: null }, { game: 'buzzer', input: {}, ctx: null }]) {
    assert.ok(evaluate(invalid).error);
  }
});

test('dribble merges input on 50 ms boundaries and ignores repeated empty ticks', () => {
  const { init, start, send } = room('dribble');
  init();
  start();
  send(1, 'p1', 'move', { x: 1, y: -1 });
  send(2, 'p2', 'move', { x: 1, y: 1 });
  send(49, 'system', 'tick', {}, 'IDLE');
  let next = send(50, 'system', 'tick').views;
  assert.deepEqual(next.p1.ball, { x: 116, y: 500 });
  assert.equal(next.p1.tick, 1);
  send(50, 'system', 'tick', {}, 'IDLE');
  next = send(150, 'system', 'tick').views;
  assert.deepEqual(next.p1.ball, { x: 148, y: 500 });
  assert.equal(next.p1.tick, 3);
  send(151, 'p3', 'move', { x: 1, y: 1 }, 'FORBIDDEN');
  for (const move of [null, [], { x: 1 }, { x: 2, y: 0 }, { x: -0.5, y: 1 }, { x: 1, y: 0, z: 1 }]) {
    send(152, 'p1', 'move', move, 'INVALID_INPUT');
  }
  for (let i = 4; i < 48; i++) send(i * 50, 'system', 'tick');
  const result = send(2400, 'system', 'tick');
  assert.equal(result.winner, 'team');
  assert.equal(result.views.p1.tick, 48);
  send(2500, 'p1', 'move', { x: 0, y: 0 }, 'FINISHED');
});

test('disconnect steering is released when a human takes back a dribble seat', () => {
  const { init, start, send } = room('dribble');
  init();
  start();
  send(10, 'p1', 'move', { x: -1, y: 0 });
  send(15, 'system', 'control', { seat: 'p1', bot: true });
  assert.equal(send(50, 'system', 'tick').views.spectator.ball.x, 108);
  send(70, 'system', 'control', { seat: 'p1', bot: false });
  assert.equal(send(100, 'system', 'tick').views.spectator.ball.x, 108);
});
