// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process';
import { binary } from './support.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixture, url } from './cloud-fixture.mjs';

const options = {
  timeout: 20000,
  skip: (process.env.EGS_TEST_LOBBY !== '1' || !process.env.EGS_TEST_DATABASE_URL) &&
    'requires the lobby and a disposable local PostgreSQL database'
};
const identity = { provider: 'studio', subject: randomUUID() };
const another = { ...identity, provider: 'school' };
const links = [{ ...identity, playerId: 'a' }, { ...another, playerId: 'b' }];

test('a trusted identity exchange rotates one session, never delegates device administration and cannot be replayed', options, async t => {
  const { start, a, egs: { admin } } = await fixture(t);
  const off = await start();
  await off.post(admin, 'issueLogin', identity, 404);
  await off.stop();
  const { post, request, stop } = await start(undefined, undefined, links);
  const { session } = await post(a, 'login', {});
  const { roomId } = await post(session, 'create', { requestId: 'room' });
  await post(session, 'issueLogin', identity, 401);
  await post(a, 'issueLogin', identity, 401);
  await post(admin, 'issueLogin', { ...identity, playerId: 'b' }, 400);
  await post(admin, 'issueLogin', { ...identity, subject: 'missing' }, 404);
  const first = await post(admin, 'issueLogin', identity);
  const second = await post(admin, 'issueLogin', identity);
  assert.match(second.loginCode, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(second).sort(), ['expiresAt', 'loginCode']);
  assert.notEqual(first.loginCode, second.loginCode);
  await post(first.loginCode, 'claimLogin', {}, 401);
  await post(second.loginCode, 'claimLogin', { playerId: 'b' }, 400);
  await post(second.loginCode, 'login', {}, 401);
  const claims = await Promise.all([0, 1].map(() => request(url + '/claimLogin', second.loginCode, {})));
  assert.deepEqual(claims.map(x => x.status).sort(), [200, 401]);
  const rotated = claims.find(x => x.status === 200).data;
  assert.equal(rotated.playerId, 'a');
  assert.equal(rotated.rooms[0].roomId, roomId);
  await post(session, 'readSave', { slot: 0 }, 401);
  await post(rotated.session, 'linkDevice', {}, 403);
  await post(rotated.session, 'devices', {}, 403);
  await post(rotated.session, 'friendRequest', { playerId: 'b' });
  const { loginCode } = await post(admin, 'issueLogin', another);
  const other = await post(loginCode, 'claimLogin', {});
  assert.equal(other.playerId, 'b');
  assert.equal((await post(other.session, 'friends', {})).items[0].state, 'received');
  const issued = await post(admin, 'issueLogin', another);
  await stop();
  const replacement = await start(undefined, undefined, links);
  await replacement.post(issued.loginCode, 'claimLogin', {}, 401);
});

test('generated SDK exposes the player contract and exchanges codes for chat, progress and tournament play', options, async t => {
  const { start, b, egs: { admin }, project } = await fixture(t);
  const { client, post } = await start(undefined, undefined, links);
  const alice = client(), bob = client();
  const { egret: { services } } = JSON.parse(execFileSync(binary, ['--project', project, 'inspect'], { encoding: 'utf8' }));
  const methods = ['session', 'saves', 'devices', 'party', 'social', 'competition'].flatMap(k => services[k]);
  assert.equal(new Set(methods).size, methods.length);
  for (const action of methods) assert.equal(typeof alice[action], 'function', action);
  for (const action of Object.values(services.serverOnly).flat()) assert.ok(!(action in alice));
  const { loginCode } = await post(admin, 'issueLogin', identity);
  assert.equal((await alice.claimLogin(loginCode)).playerId, 'a');
  await bob.login(b);
  await alice.writeSave(0, '0', { level: 3 });
  await alice.friendRequest({ playerId: 'b' });
  await bob.friendAccept({ playerId: 'a' });
  assert.equal((await alice.friends({})).items[0].state, 'friend');
  const { guildId } = await alice.createGuild({ requestId: 'club', name: '白鹭' });
  await bob.joinGuild({ guildId });
  const { id } = await alice.sendMessage({ guildId, text: '准备好了', requestId: 'ready' });
  assert.deepEqual((await bob.messages({ guildId })).items, [{ id, text: '准备好了', senderId: 'a' }]);
  const notice = (await bob.inbox({})).items.find(row => row.messageId === id);
  await bob.readNotification({ id: notice.id });
  const key = { boardId: 'quiz', seasonId: 'winter' };
  await post(admin, 'createSeason', { ...key, startsAt: 1, endsAt: 4102444800, operator: 'sum',
    tournament: { joinFrom: 1, joinUntil: 4102444800, capacity: 16, maxAttempts: 2 } });
  assert.ok((await alice.joinTournament(key)).joined);
  await post(admin, 'recordScore', { ...key, playerId: 'a', eventId: 'round', score: 17 });
  assert.equal((await alice.leaderboard(key)).mine.score, 17);
  assert.equal((await bob.leaderboard(key)).mine, null);
  await post(admin, 'closeSeason', key);
  assert.ok((await alice.seasons({ boardId: 'quiz' })).seasons[0].closed);
  await bob.logout();
  await alice.logout();
});
