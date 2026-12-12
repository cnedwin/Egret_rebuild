// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, chooseBuzzerAction } from '../rules/index.ts';
import { createGameHost } from '../extensions/gameHost.ts';
import { createLiveGame } from '../extensions/liveGame.ts';
import { createDedicatedServer } from '../extensions/dedicatedServer.ts';

const hostId = 'presenter';
const players = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];
const live = (now, playerIds = players) => createLiveGame({ hostId, playerIds, now });

test('LiveGame has one host, seven private seats and a separate read-only projection', () => {
  const roster = [...players];
  const { table, spectator, votes } = live(() => 50, roster);
  roster[0] = 'viewer';
  assert.deepEqual(Object.keys(spectator), ['view']);
  assert.deepEqual(Object.keys(votes('viewer')), ['vote']);
  assert.throws(() => table('viewer'), /FORBIDDEN/);
  assert.throws(() => votes(hostId), /FORBIDDEN/);
  const host = table(hostId);
  assert.equal(host.seat, 'host');
  assert.deepEqual(spectator.view(), { message: '', poll: null });
  host.announce('Choose a path');
  const options = ['Lake', 'Forest'];
  const round = host.startPoll(options, 100);
  options[0] = 'Changed';
  const replies = players.map((_, i) => 'secret-' + i);
  players.forEach((id, index) => {
    const player = table(id);
    assert.equal(player.seat, 'p' + (index + 1));
    assert.equal(player.announce, undefined);
    assert.throws(() => votes(id), /FORBIDDEN/);
    player.reply(round, replies[index]);
    assert.throws(() => table(id).reply(round, 'duplicate'), /ALREADY_REPLIED/);
  });
  const expected = { message: 'Choose a path', poll: { round: 1, deadlineMs: 150, options: ['Lake', 'Forest'], counts: null } };
  assert.deepEqual(JSON.parse(JSON.stringify(spectator.view())), expected);
  assert.deepEqual(host.view(), { ...expected, replies });
  players.forEach((id, i) => assert.deepEqual(table(id).view(), { ...expected, reply: replies[i] }));
  assert.throws(() => { spectator.view().poll.options[0] = 'forged'; }, TypeError);
  assert.throws(() => { host.view().replies[0] = 'forged'; }, TypeError);
});

test('only valid bounded text and unique seat identities are accepted', () => {
  for (const roster of [players.slice(1), [...players, 'extra'], [...players.slice(1), hostId],
    [...players.slice(1), players[1]], new Array(7)]) assert.throws(() => live(undefined, roster));
  const { table, votes } = live();
  const host = table(hostId);
  assert.throws(() => votes(''), /INVALID_ID/);
  for (const text of ['  ', 'x\nx', 'x'.repeat(281), { seat: 'host' }]) assert.throws(() => host.announce(text), /INVALID_TEXT/);
  for (const labels of [['a'], ['a', ' a '], ['a', 'x'.repeat(65)], Array(2), Array(9).fill('x')]) {
    assert.throws(() => host.startPoll(labels, 1), /INVALID_POLL|INVALID_TEXT/);
  }
  for (const ms of [0, -10, 2.5, 60_001]) assert.throws(() => host.startPoll(['a', 'b'], ms), /INVALID_POLL/);
  assert.equal(host.startPoll(['a', 'b'], 60_000), 1);
});

test('independent votes deduplicate across reconnects, hide partial totals and stop at the deadline', () => {
  let tick = 1;
  const { table, votes, spectator } = live(() => tick);
  const host = table(hostId);
  const viewer = votes('viewer');
  const round = host.startPoll(['a', 'b'], 10);
  assert.throws(() => host.startPoll(['x', 'y'], 20), /POLL_OPEN/);
  for (const choice of [-1, 2, 1.5, '0', { seat: 'p1', command: 'reply' }]) {
    assert.throws(() => viewer.vote(round, choice), /INVALID_CHOICE/);
  }
  tick = 10;
  viewer.vote(round, 0);
  assert.throws(() => votes('viewer').vote(round, 1), /ALREADY_VOTED/);
  votes('other').vote(round, 1);
  votes('third').vote(round, 0);
  const open = spectator.view();
  assert.equal(open.poll.counts, null);
  tick = 11;
  assert.throws(() => votes('late').vote(round, 1), /POLL_CLOSED/);
  assert.throws(() => table('one').reply(round, 'late'), /POLL_CLOSED/);
  assert.deepEqual(spectator.view().poll, { round, deadlineMs: 11, options: ['a', 'b'], counts: [2, 1] });
  assert.equal(open.poll.counts, null);
  tick = 9;
  assert.throws(() => votes('late').vote(round, 0), /INVALID_CLOCK/);
  tick = 12;
  const next = host.startPoll(['x', 'y'], 20);
  assert.throws(() => viewer.vote(round, 1), /INVALID_ROUND/);
  assert.throws(() => table('two').reply(round, 'old'), /INVALID_ROUND/);
  viewer.vote(next, 1);
  tick = 32;
  assert.deepEqual(spectator.view().poll.counts, [0, 1]);
});

test('the per-round vote bound rejects overflow without changing the tally', () => {
  let tick = 0;
  const { table, votes, spectator } = live(() => tick);
  const round = table(hostId).startPoll(['a', 'b'], 1);
  for (let i = 0; i < 10_000; i++) votes('v' + i).vote(round, i % 2);
  assert.throws(() => votes('overflow').vote(round, 0), /POLL_FULL/);
  tick++;
  assert.deepEqual(spectator.view().poll.counts, [5000, 5000]);
});

test('dedicated allocation gates admission on readiness, seat, replacement and monotonic expiry', () => {
  let tick = 0;
  const { coordinator, server } = createDedicatedServer({ now: () => tick });
  for (const seats of [[], ['p1', 'p1'], Array(65).fill('p1')]) assert.throws(() => coordinator.request('demo', seats), /INVALID_ROSTER/);
  const seats = ['p1', 'p2'];
  const { allocationId: id } = coordinator.request('demo', seats);
  seats[0] = 'forged';
  assert.throws(() => coordinator.request('demo', seats), /ALREADY_REQUESTED/);
  assert.throws(() => coordinator.issueTicket(id, 'p1'), /NOT_READY/);
  assert.throws(() => server.ready('stale'), /UNKNOWN_ALLOCATION/);
  server.ready(id);
  assert.throws(() => coordinator.issueTicket(id, 'forged'), /UNKNOWN_SEAT/);
  const old = coordinator.issueTicket(id, 'p1');
  const grant = coordinator.issueTicket(id, 'p1');
  assert.ok(grant.ticket !== old.ticket);
  assert.equal(grant.expiresAtMs, 30_000);
  assert.throws(() => server.admit(id, 'p1', old.ticket), /INVALID_TICKET/);
  assert.throws(() => server.admit(id, 'p2', grant.ticket), /INVALID_TICKET/);
  assert.throws(() => server.admit('stale', 'p1', grant.ticket), /UNKNOWN_ALLOCATION/);
  tick = grant.expiresAtMs - 1;
  server.admit(id, 'p1', grant.ticket);
  assert.throws(() => server.admit(id, 'p1', grant.ticket), /ALREADY_ADMITTED/);
  assert.throws(() => coordinator.issueTicket(id, 'p1'), /ALREADY_ADMITTED/);
  const second = coordinator.issueTicket(id, 'p2');
  tick = second.expiresAtMs;
  assert.throws(() => server.admit(id, 'p2', second.ticket), /EXPIRED/);
  tick--;
  assert.throws(() => server.admit(id, 'p2', second.ticket), /INVALID_CLOCK/);
  tick++;
  server.admit(id, 'p2', coordinator.issueTicket(id, 'p2').ticket);
  assert.equal(server.reportResult(id, null).winner, null);
});

test('a dedicated result is scoped to a complete allocation and duplicate delivery returns its original receipt', () => {
  const { coordinator, server } = createDedicatedServer();
  const { allocationId: id } = coordinator.request('demo', ['p1', 'p2']);
  server.ready(id);
  assert.equal(coordinator.result(id), null);
  server.admit(id, 'p1', coordinator.issueTicket(id, 'p1').ticket);
  assert.throws(() => server.reportResult(id, 'p1'), /INCOMPLETE/);
  server.admit(id, 'p2', coordinator.issueTicket(id, 'p2').ticket);
  assert.throws(() => server.reportResult(id, 'viewer'), /INVALID_WINNER/);
  const receipt = server.reportResult(id, 'p2');
  assert.deepEqual(receipt, { allocationId: id, winner: 'p2' });
  assert.throws(() => { receipt.winner = 'p1'; }, TypeError);
  assert.equal(server.reportResult(id, 'p2'), receipt);
  assert.throws(() => server.reportResult(id, null), /RESULT_CONFLICT/);
  assert.throws(() => coordinator.issueTicket(id, 'p1'), /FINISHED/);
  assert.equal(coordinator.result(id), receipt);
});

function quiz() {
  let state = null;
  let seq = 0;
  function send(nowMs, seat, type, payload = {}) {
    const ctx = { seed: 42, nowMs, seq: String(seq++), config: { targetScore: 1 } };
    const result = evaluate({ game: 'buzzer', state, input: { seat, type, payload }, ctx });
    assert.equal(result.error, undefined);
    state = result.state;
    return result.views;
  }
  const lobby = send(0, 'system', 'init').spectator;
  const first = send(1, 'p1', 'start').spectator;
  const action = chooseBuzzerAction(send(2, 'p1', 'buzz').p1);
  const wrong = send(3, 'p1', 'answer', { choice: (action.payload.choice + 1) % 4 });
  const next = send(first.deadlineMs, 'system', 'tick').spectator;
  const answer = chooseBuzzerAction(send(first.deadlineMs + 1, 'p2', 'buzz').p2);
  const winner = send(first.deadlineMs + 2, 'p2', 'answer', answer.payload).spectator;
  return { lobby, first, wrong, next, winner };
}

test('the host uses real spectator views, keeps replies private and gives a tone selector only a cue and signal', async () => {
  const { lobby, first, wrong, next, winner } = quiz();
  const { table, spectator } = live();
  const calls = [];
  const host = createGameHost({
    announce: table(hostId).announce, language: 'zh-CN',
    chooseTone(...args) { calls.push(args); return 'upbeat'; },
  });
  await host.update(lobby);
  assert.equal(spectator.view().message, '准备好了吗？抢答准备，先得 1 分者获胜。');
  await host.update(first);
  assert.equal(spectator.view().message, '开动脑筋！抢答开始！第 1 题，' + first.question);
  assert.notEqual(wrong.p1.lastChoice, null);
  await assert.rejects(host.update(wrong.p1), /INVALID_SPECTATOR_VIEW/);
  await host.update(wrong.spectator);
  await host.update({ ...next, ticket: 'private', answer: 0 });
  assert.equal(spectator.view().message, '开动脑筋！第 2 题，' + next.question);
  await host.update(winner);
  assert.equal(spectator.view().message, '精彩！p2 获胜！');
  assert.deepEqual(calls.map(args => args[0]), ['opening', 'question', 'question', 'winner']);
  for (const args of calls) {
    assert.equal(args.length, 2);
    assert.ok(args[1] instanceof AbortSignal);
  }
});

test('the rule line survives errors, markup and attempts to change the result', async () => {
  const { lobby, first, next, winner } = quiz();
  const lines = [];
  const host = createGameHost({
    announce: line => lines.push(line),
    chooseTone(cue) {
      if (cue === 'opening') throw new Error('offline');
      if (cue === 'winner') return { winner: 'p1', tone: 'upbeat' };
      return lines.length === 2 ? Promise.reject(new Error('network')) : '<b>new question</b>';
    },
  });
  await assert.rejects(host.update({ ...first, question: '<html>' }), /INVALID_SPECTATOR_VIEW/);
  for (const view of [lobby, first, next, winner]) await host.update(view);
  assert.deepEqual(lines, ['First to 1 wins.', 'Game on! Question 1. ' + first.question, 'Question 2. ' + next.question, 'p2 wins!']);
});

test('new questions and disposal cancel outstanding tones and stale completions cannot replace the current line', async () => {
  const { first, next, winner } = quiz();
  const lines = [];
  const pending = [];
  const host = createGameHost({
    announce: line => lines.push(line),
    chooseTone(_, signal) {
      const job = Promise.withResolvers();
      pending.push({ signal, ...job });
      return job.promise;
    },
  });
  const previous = host.update(first);
  const latest = host.update(next);
  await previous;
  assert.ok(pending[0].signal.aborted);
  pending[0].resolve('upbeat');
  await host.update(first);
  pending[1].resolve('upbeat');
  await latest;
  const final = host.update(winner);
  host.dispose();
  await final;
  assert.ok(pending[2].signal.aborted);
  pending[2].resolve('upbeat');
  await host.update(first);
  const question = 'Question 2. ' + next.question;
  assert.deepEqual(lines, ['Game on! Question 1. ' + first.question, question, 'Think fast! ' + question, 'p2 wins!']);
});

test('a slow model times out without delaying or replacing the announcement', async () => {
  const { winner } = quiz();
  const lines = [];
  const job = Promise.withResolvers();
  let request;
  const host = createGameHost({
    announce: line => lines.push(line), timeoutMs: 5,
    chooseTone(_, signal) { request = signal; return job.promise; },
  });
  const done = host.update(winner);
  assert.deepEqual(lines, ['p2 wins!']);
  await done;
  assert.ok(request.aborted);
  job.resolve('upbeat');
  await job.promise;
  assert.deepEqual(lines, ['p2 wins!']);
});
