// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { evaluate } from '../index.ts';

// Read the installed manifest so a renamed action is exercised end to end.
const { game, config } = JSON.parse(readFileSync(new URL('../../game.json', import.meta.url), 'utf8'));
const { name, field } = config.turnActionV1;

test('each seat can place twice, with private choices and a shared final result', () => {
  let frame;
  let seq = 0;
  function send(seat, type, payload = {}) {
    const ctx = { nowMs: seq * 100, seed: 7, seq: String(seq), config };
    const state = frame?.state ?? null;
    const result = evaluate({ game, state, input: { seat, type, payload }, ctx });
    assert.equal(result.error, undefined);
    frame = JSON.parse(JSON.stringify(result));
    ++seq;
  }
  send('system', 'init');
  send('p1', 'start');
  for (let i = 0; i < 16; ++i) {
    const active = 'p' + (1 + i % 8);
    assert.equal(frame.views.spectator.turn, active);
    assert.equal(Object.keys(frame.views).length, 9);
    for (const [seat, view] of Object.entries(frame.views)) {
      assert.deepEqual(view.actions, seat === active ? [name] : []);
      if (seat !== active) assert.deepEqual(view.choices, []);
    }
    const choices = frame.views[active].choices;
    assert.equal(choices.length, 16 - i);
    send(active, name, { [field]: choices[0].choice });
  }
  assert.ok(frame.winner);
  for (const view of Object.values(frame.views)) {
    assert.equal(view.phase, 'finished');
    assert.equal(view.winner, frame.winner);
    assert.deepEqual(view.actions, []);
    assert.deepEqual(view.scores, frame.views.spectator.scores);
  }
});
