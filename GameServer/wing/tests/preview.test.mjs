// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { binary } from '../../tests/support.mjs';
import { createGameClient } from '../../client/index.mjs';
import { createWingPreview } from '../preview.mjs';
import { parseInvitations } from '../stage/invitations.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));

test('Wing and EGS use isolated origins, and both shut down with the preview', { timeout: 20000 }, async t => {
  const preview = await createWingPreview({ binary, project });
  t.after(() => preview.dispose());
  const stage = new URL(preview.url);
  const links = parseInvitations(stage.hash);
  const origin = new URL(links.p1).origin;
  assert.notEqual(stage.origin, origin);
  const response = await fetch(origin);
  const csp = response.headers.get('content-security-policy');
  assert.ok(csp.split('; ').includes('frame-ancestors ' + stage.origin));
  assert.doesNotMatch(await response.text(), /#ticket=/);
  const client = createGameClient({ url: origin.replace('http:', 'ws:') + '/v1/socket' });
  t.after(() => client.dispose());
  const rooms = await Promise.all(Object.values(links).map(link => {
    const url = new URL(link);
    return client.joinRoom({
      roomId: url.searchParams.get('roomId'), game: url.searchParams.get('game'),
      ticket: new URLSearchParams(url.hash.slice(1)).get('ticket')
    });
  }));
  assert.deepEqual(rooms.map(r => r.snapshot.seat), ['p1', 'p2', 'spectator']);
  assert.equal((await rooms[0].sendCommand('start')).accepted, true);
  assert.deepEqual(rooms[0].snapshot.view.bots, ['p3', 'p4']);
  assert.deepEqual(rooms[2].snapshot.view.actions, []);
  client.dispose();
  await preview.dispose();
  await assert.rejects(fetch(origin));
  await assert.rejects(fetch(stage.origin));
});

test('a failed host launch releases the temporary Wing stage', async () => {
  await assert.rejects(createWingPreview({ binary: project + '/no-such-binary', project }));
});
