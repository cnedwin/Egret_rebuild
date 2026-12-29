// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWingStage } from '../stage.mjs';
import { parseInvitations } from '../stage/invitations.mjs';

const port = 13797;
const seats = ['p1', 'p2', 'spectator'];
function links(changes = {}) {
  return {
    ...Object.fromEntries(seats.map(seat => [
      seat, 'http://127.0.0.1:' + port + '/?roomId=test&game=buzzer#ticket=' + seat + '.private'
    ])),
    ...changes
  };
}

test('the real Wing stage exposes a fixed project and no credentials or server modules', async t => {
  const stage = await createWingStage(4);
  t.after(() => stage.dispose());
  const entry = stage.invite(links());
  const url = new URL(entry);
  assert.equal(url.origin, stage.origin);
  assert.equal(url.pathname, '/stage.html');
  assert.equal(url.search, '?project=egs');
  assert.deepEqual(parseInvitations(url.hash), links());
  const boot = await fetch(stage.origin + '/games-live/egs/boot.json');
  assert.equal((await boot.json()).onlineChecks, 4);
  // The seats share its process. In another one, a click right after a change of seats goes to the seat shown before.
  assert.equal((await fetch(entry)).headers.get('origin-agent-cluster'), null);
  for (const asset of [entry, '/games-live/egs/game.mjs', '/games-live/egs/invitations.mjs']) {
    const response = await fetch(new URL(asset, entry));
    assert.equal(response.status, 200);
    assert.doesNotMatch(await response.text(), /\.private/);
  }
  // The shared stage imports this module even outside the editor. Other runtime files stay private.
  const shaders = await fetch(stage.origin + '/runtime/wing-shaders.mjs');
  assert.equal(shaders.status, 200);
  assert.match(shaders.headers.get('content-type'), /^text\/javascript\b/);
  assert.match(await shaders.text(), /export function installWingShaders\(/);
  for (const route of ['/runtime/wing-sdk.mjs', '/games-live/egs/rules/buzzer.ts', '/games-live/egs/project.json',
    '/games-live/other/game.mjs', '/games-live/egs/egs-wing.mjs', '/games-live/egs/.wing/health.json']) {
    assert.equal((await fetch(stage.origin + route)).status, 404);
  }
  // Wing's stage page loads this module at every start. If it were missing, the console would show an error.
  assert.match(await (await fetch(entry)).text(), /await import\('\.\/runtime\/wing-shaders\.mjs'\)/);
  // What only the workbench uses stays there.
  assert.equal((await fetch(stage.origin + '/runtime/editor-preview-3d.mjs')).status, 404);
  await stage.dispose();
  await assert.rejects(fetch(entry));
});

test('the stage accepts a complete Firefly Relay invitation and refuses mixed games', () => {
  const relay = Object.fromEntries(seats.map(seat => [seat, links()[seat].replace('buzzer', 'firefly')]));
  const hash = entries => '#' + new URLSearchParams(entries);
  assert.deepEqual(parseInvitations(hash(relay)), relay);
  assert.throws(() => parseInvitations(hash({ ...relay, spectator: links().spectator })), /Invalid local/);
});

test('the stage rejects mixed rooms, missing seats and navigation away from the same loopback service', () => {
  const hash = overrides => '#' + new URLSearchParams(links(overrides));
  for (const p1 of [
    '', links().p2, 'https://example.invalid/', 'javascript:alert(1)',
    links().p1.replace('test', 'other'), links().p1.replace('13797', '13799'),
    links().p1.replace('127.0.0.1', '127.0.0.1@example.invalid'),
    links().p1.replace('/?', '/other?'), links().p1.replace('buzzer', 'dribble'),
    links().p1.replace('#ticket=', '&ticket=')
  ]) assert.throws(() => parseInvitations(hash({ p1 })), /Invalid local/);
});
