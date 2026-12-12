// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseFireflyAction, evaluate } from '../index.ts';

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

test('a quest opens with a legal move and advances without showing the other seats any options', () => {
  const game = room('quest');
  game.init();
  const opening = game.start();
  const { choice } = opening.views.p1.choices[0];
  assert.deepEqual(opening.views.p2.choices, []);
  assert.deepEqual(opening.views.spectator.choices, []);
  game.send(1, 'p2', 'choose', { choice }, 'NOT_YOUR_TURN');
  game.send(1, 'p1', 'choose', { choice:4 }, 'INVALID_INPUT');
  const moved = game.send(1, 'p1', 'choose', { choice });
  assert.equal(moved.views.p1.choices.length, 0);
  assert.ok(moved.winner || moved.views.p2.choices.length > 0);
});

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

function party(config) {
  let frame;
  let seq = 0;
  return (seat, type, payload = {}, error, nowMs = seq) => {
    const request = {
      game: 'buzzer', state: frame?.state ?? null, input: { seat, type, payload },
      ctx: { config, seed: 42, nowMs, seq: String(seq) }
    };
    const before = JSON.stringify(request);
    const result = evaluate(request);
    assert.equal(JSON.stringify(request), before);
    if (error) {
      assert.deepEqual(result, { error });
      return frame;
    }
    assert.equal(result.error, undefined);
    const seats = Array.from({ length: config.playerCount }, (_, i) => 'p' + (i + 1));
    assert.deepEqual(Object.keys(result.views), [...seats, 'spectator']);
    assert.deepEqual(Object.keys(result.views.spectator.scores), seats);
    assert.deepEqual(result.views.spectator.actions, []);
    assert.ok(!Object.hasOwn(result.views.spectator, 'lastChoice'));
    frame = JSON.parse(JSON.stringify(result));
    seq++;
    return frame;
  };
}

test('explicit quiz sizes grant only the selected seats and preserve private answers', () => {
  for (const playerCount of [2, 3, 4, 12, 16]) {
    const send = party({ playerCount, lockOnWrong: true, targetScore: 1 });
    const last = 'p' + playerCount;
    const outside = 'p' + (playerCount + 1);
    assert.deepEqual(send('system', 'init').state.bots, []);
    const correct = solve(send('p1', 'start').views[last]);
    for (const seat of [outside, 'p00', 'p01', 'p0', 'p1 ', 'spectator']) send(seat, 'buzz', {}, 'FORBIDDEN');
    send('system', 'control', { seat: outside, bot: true }, 'INVALID_INPUT');
    send(last, 'buzz');
    const choice = (correct + 1) % 4;
    const { views } = send(last, 'answer', { choice });
    assert.equal(views[last].lastChoice, choice);
    for (const other of Object.keys(views)) {
      if (other !== last && other !== 'spectator') assert.equal(views[other].lastChoice, null);
    }
    send(last, 'buzz', {}, 'LOCKED');
    send('p1', 'buzz');
    assert.equal(send('p1', 'answer', { choice: correct }).winner, 'p1');
  }
});

test('equal teams add personal scores, detect either winner and keep answers private from teammates', () => {
  for (const [seats, winner] of [[['p1', 'p9'], 'teamA'], [['p2', 'p10'], 'teamB']]) {
    const send = party({ playerCount: 10, teamCount: 2, targetScore: 2 });
    const { views } = send('system', 'init');
    assert.deepEqual(Object.values(views.spectator.teams), Array(5).fill(['teamA', 'teamB']).flat());
    const active = send('p1', 'start');
    send(seats[0], 'buzz');
    const wrong = (solve(active.views[seats[0]]) + 1) % 4;
    const failed = send(seats[0], 'answer', { choice: wrong });
    assert.equal(failed.views[seats[1]].lastChoice, null);
    assert.deepEqual(failed.views.spectator.teamScores, { teamA: 0, teamB: 0 });
    let result;
    for (const seat of seats) {
      const choice = solve(send(seat, 'buzz').views[seat]);
      result = send(seat, 'answer', { choice });
    }
    assert.equal(result.winner, winner);
    for (const view of Object.values(result.views)) {
      assert.equal(view.winner, winner);
      assert.equal(view.teamScores[winner], 2);
      for (const seat of seats) assert.equal(view.scores[seat], 1);
      assert.deepEqual(view.actions, []);
    }
    send('p1', 'buzz', {}, 'FINISHED');
  }
});

test('a delegated double-digit seat rejects stale actions after a controller change', () => {
  const send = party({ playerCount: 12, minPlayers: 10, targetScore: 1 });
  send('system', 'init');
  send('system', 'control', { seat: 'p10', bot: true });
  assert.deepEqual(send('system', 'control', { seat: 'p2', bot: true }).state.bots, ['p2', 'p10']);
  const choice = solve(send('p1', 'start').views.p10);
  send('p10', 'buzz', {}, 'FORBIDDEN');
  send('system', 'bot', { seat: 'p10', type: 'buzz' });
  send('system', 'control', { seat: 'p10', bot: false });
  send('system', 'bot', { seat: 'p10', type: 'answer', choice }, 'FORBIDDEN');
  assert.equal(send('p10', 'answer', { choice }).winner, 'p10');
});

test('invalid party settings, altered snapshots and out-of-template seats are rejected', () => {
  for (const config of [{ playerCount: 1 }, { playerCount: 17 }, { playerCount: 4.5 }, { playerCount: '12' },
    { playerCount: 2, teamCount: 2 }, { playerCount: 5, teamCount: 2 }, { playerCount: 12, teamCount: 1 },
    { playerCount: 10, minPlayers: 11 }, { playerCount: 10, minPlayers: 1 }, { teamCount: 2 }, { minPlayers: 2 }]) {
    party(config)('system', 'init', {}, 'INVALID_CONFIG');
  }
  const config = { playerCount: 10, teamCount: 2 };
  const { state } = party(config)('system', 'init');
  for (const patch of [{ bots: ['p11'] }, { bots: ['p9', 'p9'] }, { holder: 'p11' },
    { scores: { ...state.scores, p11: 0 } }, { scores: { ...state.scores, p10: 1.5 } },
    { options: { ...state.options, teamCount: 0 } }, { lastChoices: { ...state.lastChoices, p10: 4 } },
    { phase: 'finished', winner: 'p10' }, { phase: 'finished', winner: 'teamA' }]) {
    assert.deepEqual(evaluate({ game: 'buzzer', state: { ...state, ...patch },
      input: { type: 'start', seat: 'p1', payload: {} }, ctx: { nowMs: 1, seq: '1', seed: 42, config }
    }), { error: 'INVALID_STATE' });
  }
  for (const game of ['dribble', 'firefly', 'buzzer']) {
    const fixed = room(game);
    fixed.init();
    fixed.send(1, 'system', 'control', { seat: 'p10', bot: true }, 'INVALID_INPUT');
    fixed.send(1, 'p10', 'buzz', {}, 'FORBIDDEN');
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

// Keep the protocol fixtures stable when a new project selects different defaults.
function relay(config = {}) {
  return room('firefly', { length: 7, maxStep: 3, noRepeat: false, misere: false, ...config });
}

test('firefly alternates players and adjudicates the same final light under both win conditions', () => {
  for (const misere of [false, true]) {
    const { init, start, send } = relay({ misere });
    const waiting = init().views;
    assert.deepEqual(waiting.p1.actions, ['start']);
    assert.equal(waiting.p1.round, 0);
    assert.equal(waiting.p1.turn, null);
    send(0, 'p2', 'start', {}, 'FORBIDDEN');
    send(0, 'p1', 'light', { count: 2 }, 'NOT_STARTED');
    const first = start().views;
    assert.equal(first.p1.length, 7);
    assert.equal(first.p1.maxStep, 3);
    assert.equal(first.p1.noRepeat, false);
    assert.equal(first.p1.lastCount, null);
    assert.equal(first.p1.turn, 'p1');
    assert.deepEqual(first.p1.actions, ['light']);
    assert.deepEqual(first.p1.choices, [1, 2, 3]);
    for (const seat of ['p2', 'p3', 'p4', 'spectator']) {
      assert.deepEqual(first[seat].actions, []);
      assert.deepEqual(first[seat].choices, []);
    }
    send(1, 'p2', 'light', { count: 2 }, 'NOT_YOUR_TURN');
    const second = send(2, 'p1', 'light', { count: 2 }).views;
    assert.equal(second.spectator.lit, 2);
    assert.equal(second.p2.round, 2);
    assert.equal(second.p2.turn, 'p2');
    assert.deepEqual(second.p2.choices, [1, 2, 3]);
    send(2, 'p1', 'light', { count: 2 }, 'NOT_YOUR_TURN');
    const third = send(3, 'p2', 'light', { count: 3 }).views;
    assert.deepEqual(third.p1.choices, [1, 2]);
    assert.equal(third.p1.lastCount, 3);
    send(4, 'p1', 'light', { count: 3 }, 'INVALID_COUNT');
    const final = send(5, 'p1', 'light', { count: 2 });
    assert.equal(final.winner, misere ? 'p2' : 'p1');
    assert.deepEqual(final.events.map(e => e.type), ['light', 'finish']);
    for (const view of Object.values(final.views)) {
      assert.equal(view.phase, 'finished');
      assert.equal(view.lit, 7);
      assert.equal(view.round, 4);
      assert.equal(view.winner, final.winner);
      assert.equal(view.turn, null);
      assert.deepEqual(view.choices, []);
      assert.deepEqual(view.actions, []);
    }
    send(6, 'p1', 'light', { count: 1 }, 'FINISHED');
    send(7, 'system', 'tick', {}, 'IDLE');
  }
});

test('firefly refuses repeats but never blocks the only remaining light', () => {
  const { init, start, send } = relay({ length: 5, maxStep: 2, noRepeat: true });
  init();
  start();
  send(1, 'p1', 'light', { count: 3 }, 'INVALID_COUNT');
  assert.deepEqual(send(1, 'p1', 'light', { count: 1 }).views.p2.choices, [2]);
  send(2, 'p2', 'light', { count: 1 }, 'REPEATED_COUNT');
  assert.deepEqual(send(3, 'p2', 'light', { count: 2 }).views.p1.choices, [1]);
  assert.deepEqual(send(4, 'p1', 'light', { count: 1 }).views.p2.choices, [1]);
  assert.equal(send(5, 'p2', 'light', { count: 1 }).winner, 'p2');
});

test('firefly rejects forged actions, malformed settings and impossible snapshots', () => {
  for (const config of [{ length: 4 }, { length: 49 }, { maxStep: 1 }, { maxStep: 5 }, { noRepeat: 1 },
      { misere: 'true' }, { maxStep: 2.5 }, { length: '8' }, { score: 3 }]) {
    room('firefly', config).send(0, 'system', 'init', {}, 'INVALID_CONFIG');
  }
  const { init, start, send } = relay();
  init();
  const { state } = start();
  for (const payload of [null, {}, [], { count: 0 }, { count: 5 }, { count: -1 }, { count: '1' },
      { count: 1.5 }, { count: 2, seat: 'p2' }, { count: 3, winner: 'p1' }]) {
    send(1, 'p1', 'light', payload, 'INVALID_INPUT');
  }
  for (const seat of ['p3', 'p4', 'spectator', 'system']) send(1, seat, 'light', { count: 1 }, 'FORBIDDEN');
  send(1, 'p1', 'buzz', {}, 'INVALID_INPUT');
  send(1, 'p1', 'move', { x: 1, y: 1 }, 'INVALID_INPUT');
  send(1, 'system', 'bot', { seat: 'p1', type: 'buzz' }, 'INVALID_INPUT');
  for (const game of ['buzzer', 'dribble']) {
    const other = room(game);
    other.init();
    other.send(1, 'p1', 'light', { count: 1 }, 'INVALID_INPUT');
  }
  for (const patch of [{ lit: 7 }, { lit: -1 }, { round: 0 }, { round: 3 }, { lastCount: 1 }, { bots: ['p4'] }]) {
    assert.deepEqual(evaluate({
      game: 'firefly', state: { ...state, ...patch }, input: { type: 'tick', seat: 'system', payload: {} },
      ctx: { nowMs: 1, seed: 42, seq: '3', config: {} },
    }), { error: 'INVALID_STATE' });
  }
});

test('firefly bot strategies read a seat view and return control before the next tick', () => {
  for (const misere of [false, true]) {
    const { init, start, send } = relay({ length: 6, misere });
    init();
    const { p1, p2, spectator } = start().views;
    assert.equal(chooseFireflyAction(spectator), null);
    assert.equal(chooseFireflyAction(p2), null);
    assert.equal(chooseFireflyAction(p1, 'lowest').payload.count, 1);
    assert.equal(chooseFireflyAction(p1, 'highest').payload.count, 3);
    assert.equal(chooseFireflyAction(p1, 'winning').payload.count, misere ? 1 : 2);
    const bot = send(1, 'system', 'control', { seat: 'p1', bot: true });
    assert.deepEqual(bot.views.p1.choices, []);
    send(2, 'p1', 'light', { count: 2 }, 'FORBIDDEN');
    const played = send(100, 'system', 'tick');
    assert.equal(played.views.p2.turn, 'p2');
    assert.equal(played.views.p2.lit, chooseFireflyAction(p1).payload.count);
    send(101, 'system', 'control', { seat: 'p1', bot: false });
    send(102, 'p2', 'light', { count: 1 });
    send(200, 'system', 'tick', {}, 'IDLE');
    send(201, 'p1', 'light', { count: 1 });
  }
});

test('firefly fallback finishes at the largest board size without a model', () => {
  for (const noRepeat of [false, true]) for (const misere of [false, true]) {
    const { init, start, send } = room('firefly', { length: 48, maxStep: 4, noRepeat, misere });
    init();
    start();
    for (const seat of ['p1', 'p2']) send(0, 'system', 'control', { seat, bot: true });
    let result;
    for (let i = 1; i <= 48 && !result?.winner; i++) {
      const next = send(i * 100, 'system', 'tick');
      assert.ok(next.state.lit > (result?.state.lit ?? 0));
      if (noRepeat && next.state.lastCount === result?.state.lastCount) assert.equal(result.state.lit, 47);
      result = next;
    }
    assert.ok(['p1', 'p2'].includes(result.winner));
    assert.equal(result.state.lit, 48);
  }
});

test('all firefly settings finish and winning moves agree with an independent table', () => {
  const strategies = ['lowest', 'highest', 'winning'];
  for (const maxStep of [2, 3, 4]) for (const noRepeat of [false, true]) for (const misere of [false, true]) {
    // Compute the winning replies bottom up, independently of both rules and agent helpers.
    const table = [];
    for (let left = 1; left <= 48; left++) {
      table[left] = [];
      for (let prior = 0; prior <= maxStep; prior++) {
        const legal = [1, 2, 3, 4].filter(n => n <= maxStep && n <= left && (!noRepeat || n !== prior || left === 1));
        const wins = legal.filter(n => n === left ? !misere : !table[left - n][n].wins.length);
        table[left][prior] = { legal, wins };
      }
    }
    for (let length = 5; length <= 48; length++) for (const p1 of strategies) for (const p2 of strategies) {
      const config = { length, maxStep, noRepeat, misere };
      let state = null;
      let seq = 0;
      function apply(input) {
        const ctx = { seq: String(++seq), seed: 42, nowMs: seq, config };
        const frame = evaluate({ game: 'firefly', state, input, ctx });
        assert.equal(frame.error, undefined);
        state = frame.state;
        return frame;
      }
      apply({ type: 'init', seat: 'system', payload: {} });
      let frame = apply({ type: 'start', seat: 'p1', payload: {} });
      let left = length;
      let prior = 0;
      for (let turn = 1; left > 0; turn++) {
        const seat = turn % 2 ? 'p1' : 'p2';
        const strategy = seat === 'p1' ? p1 : p2;
        const { legal, wins } = table[left][prior];
        const view = frame.views[seat];
        assert.deepEqual(view.choices, legal);
        const action = chooseFireflyAction(view, strategy);
        const count = action.payload.count;
        if (strategy === 'winning' && wins.length) assert.ok(wins.includes(count));
        else assert.equal(count, strategy === 'lowest' ? legal[0] : legal.at(-1));
        frame = apply(action);
        prior = count;
        left -= count;
        assert.equal(frame.views.spectator.lit, length - left);
        const opponent = seat === 'p1' ? 'p2' : 'p1';
        assert.equal(frame.winner, left > 0 ? undefined : misere ? opponent : seat);
      }
    }
  }
});
