// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test as nodeTest } from 'node:test';
import { fixture, url } from './cloud-fixture.mjs';

const test = process.env.EGS_TEST_LOBBY === '1' && process.env.EGS_TEST_DATABASE_URL ? nodeTest : nodeTest.skip;
const empty = { items: [], next: null };
const ok = { ok: true };
const toA = { playerId: 'a' }, toB = { playerId: 'b' };
const decimal = /^[1-9][0-9]*$/;

async function login(lobby, secret) {
  const { session } = await lobby.post(secret, 'login', {});
  return (action, body = {}, expected) => lobby.post(session, action, body, expected);
}

test('social actions require a live session, a real target and an explicit response to a friend request',
  { timeout: 20000 }, async t => {
    const { start, a, b, phone } = await fixture(t);
    const lobby = await start();
    const alice = await login(lobby, a), bob = await login(lobby, b);
    await lobby.post(a, 'friends', {}, 401);
    await alice('friendRequest', toA, 400);
    await alice('friendRequest', { playerId: 'c' }, 403);
    await alice('friendRequest', { ...toB, senderId: 'b' }, 400);
    await alice('friendAccept', toB, 409);
    await bob('messages', toA, 403);
    assert.deepEqual(await alice('friendRequest', toB), ok);
    await alice('friendRequest', toB);
    await alice('friendAccept', toB, 409);
    await bob('friendRequest', toA, 409);
    const sent = await alice('friends'), received = await bob('friends');
    assert.match(sent.items[0].id, decimal);
    assert.deepEqual(sent.items, [{ ...toB, state: 'pending', id: sent.items[0].id }]);
    assert.deepEqual(received.items, [{ ...toA, state: 'received', id: received.items[0].id }]);
    const alerts = await bob('inbox');
    const { id } = alerts.items[0];
    assert.match(id, decimal);
    assert.deepEqual(alerts, { items: [{ id, kind: 'friendRequest', senderId: 'a' }], next: null });
    await alice('readNotification', { id });
    assert.deepEqual(await bob('inbox'), alerts);
    await bob('friendAccept', toA);
    await bob('friendAccept', toA);
    assert.deepEqual(await bob('inbox'), empty);
    assert.deepEqual((await alice('inbox')).items.map(x => x.kind), ['friendAccept']);
    assert.equal((await bob('friends')).items[0].state, 'friend');
    const again = await login(lobby, phone);
    await alice('friends', {}, 401);
    assert.equal((await again('friends')).items[0].state, 'friend');
    const disabled = await login(await start(undefined, 'b'), a);
    await disabled('sendMessage', { ...toB, requestId: 'disabled', text: 'hi' }, 403);
    await again('friendRemove', toB);
    assert.deepEqual(await bob('friends'), empty);
    await bob('messages', toA, 403);
    await bob('friendRequest', toA);
    await again('friendRemove', toB);
    assert.deepEqual(await bob('friends'), empty);
    assert.deepEqual(await again('inbox'), empty);
  });

test('independent lobbies share one send receipt and descending cursors survive concurrent writes',
  { timeout: 20000 }, async t => {
    const { start, a, b } = await fixture(t);
    const left = await start(), right = await start();
    const alice = await login(left, a), other = await login(right, a), bob = await login(left, b);
    const first = { ...toB, requestId: 'post1', text: '欢迎 🪷' };
    await alice('sendMessage', first, 403);
    await Promise.all([alice('friendRequest', toB), other('friendRequest', toB)]);
    await bob('friendAccept', toA);
    const receipts = await Promise.all([alice('sendMessage', first), other('sendMessage', first)]);
    assert.deepEqual(receipts[0], receipts[1]);
    const { id } = receipts[0];
    assert.match(id, decimal);
    await other('sendMessage', { ...first, text: 'changed' }, 409);
    const second = await bob('sendMessage', { ...toA, requestId: 'post1', text: 'hello' });
    const page = await bob('messages', { ...toA, limit: 1 });
    assert.deepEqual(page, { items: [{ ...second, senderId: 'b', text: 'hello' }], next: second.id });
    const third = await alice('sendMessage', { ...first, requestId: 'post2' });
    assert.deepEqual(await bob('messages', { ...toA, before: page.next, limit: 1 }),
      { items: [{ id, senderId: 'a', text: first.text }], next: null });
    const alerts = await bob('inbox', { limit: 1 });
    assert.deepEqual(alerts.items, [{ id: alerts.next, senderId: 'a', messageId: third.id, kind: 'message' }]);
    await bob('readNotification', { id: alerts.next });
    await bob('readNotification', { id: alerts.next });
    const remaining = await bob('inbox', { before: alerts.next });
    assert.deepEqual(remaining.items.map(x => x.messageId), [id]);
    assert.equal(remaining.next, null);
    const foreign = await login(await start(randomUUID()), b);
    assert.deepEqual(await foreign('friends'), empty);
    assert.deepEqual(await foreign('inbox'), empty);
    await foreign('messages', toA, 403);
    await left.stop();
    const restarted = await login(await start(), b);
    assert.deepEqual((await restarted('messages', toA)).items.map(x => x.id), [third.id, second.id, id]);
    await restarted('blockPlayer', toA);
    assert.deepEqual(await restarted('inbox'), empty);
    assert.equal((await restarted('friends')).items[0].state, 'blocked');
    assert.deepEqual(await other('friends'), empty);
    await other('friendRemove', toB);
    await other('friendRequest', toB, 403);
    await other('messages', toB, 403);
    await other('sendMessage', first, 403);
    await other('blockPlayer', toB);
    await restarted('unblockPlayer', toA);
    await restarted('friendRequest', toA, 403);
    await other('unblockPlayer', toB);
    await restarted('messages', toA, 403);
    await restarted('friendRequest', toA);
  });

test('guild membership gates history, notifications, removals, re-entry and closure across processes',
  { timeout: 20000 }, async t => {
    const { start, a, b } = await fixture(t);
    const first = await start(), second = await start();
    const alice = await login(first, a), other = await login(second, a), bob = await login(second, b);
    const create = { name: '百花会', requestId: 'create1' };
    const [guild, replay] = await Promise.all([alice('createGuild', create), other('createGuild', create)]);
    assert.match(guild.guildId, decimal);
    assert.deepEqual(replay, guild);
    await alice('createGuild', { ...create, name: '别名' }, 409);
    const foreign = await login(await start(randomUUID()), b);
    await foreign('joinGuild', guild, 403);
    await bob('guildMembers', guild, 403);
    await bob('messages', guild, 403);
    const message = { ...guild, requestId: 'g1', text: '私密' };
    await bob('sendMessage', message, 403);
    await alice('sendMessage', message);
    await bob('joinGuild', guild);
    await bob('joinGuild', guild);
    assert.deepEqual(await bob('messages', guild), empty);
    const joined = await bob('guilds');
    assert.deepEqual(joined.items, [{ ...guild, id: joined.items[0].id, name: create.name, ownerId: 'a' }]);
    const members = await alice('guildMembers', { ...guild, limit: 1 });
    assert.equal(members.items[0].playerId, 'b');
    assert.equal((await bob('guildMembers', { ...guild, before: members.next })).items[0].playerId, 'a');
    await bob('removeGuildMember', { ...guild, ...toA }, 403);
    await alice('removeGuildMember', { ...guild, ...toA }, 400);
    await other('leaveGuild', guild, 409);
    const sent = await bob('sendMessage', message);
    assert.deepEqual((await alice('messages', guild)).items[0], { ...sent, senderId: 'b', text: message.text });
    const inbox = await alice('inbox');
    assert.deepEqual(inbox.items, [{ ...guild, id: inbox.items[0].id, senderId: 'b', kind: 'guildMessage', messageId: sent.id }]);
    await alice('blockPlayer', toB);
    await bob('sendMessage', { ...message, requestId: 'g2' });
    assert.deepEqual(await alice('inbox'), empty);
    assert.deepEqual((await alice('messages', guild)).items.map(x => x.senderId), ['a']);
    await bob('leaveGuild', guild);
    await bob('joinGuild', guild, 403);
    await alice('unblockPlayer', toB);
    await bob('joinGuild', guild);
    assert.deepEqual(await bob('messages', guild), empty);
    await alice('sendMessage', { ...message, requestId: 'g3' });
    await other('removeGuildMember', { ...guild, ...toB });
    assert.deepEqual((await bob('inbox')).items.map(x => x.kind), ['guildRemove']);
    assert.deepEqual(await bob('guilds'), empty);
    await bob('joinGuild', guild, 403);
    await bob('messages', guild, 403);
    await bob('sendMessage', message, 403);
    await alice('leaveGuild', guild);
    assert.deepEqual(await other('guilds'), empty);
    await alice('createGuild', create, 409);
    await bob('joinGuild', guild, 403);
  });

test('strict bodies, decimal cursors, UTF-8 text and capacity limits fail before writing',
  { timeout: 20000 }, async t => {
    const { start, a, b } = await fixture(t);
    const lobby = await start();
    const alice = await login(lobby, a), bob = await login(lobby, b);
    for (const body of [[], null, { playerId: 'a' }, { unknown: true }, { before: null }, { limit: null }]) {
      await alice('inbox', body, 400);
    }
    for (const limit of [0, -1, 1.1, 51, '1']) await alice('friends', { limit }, 400);
    for (const before of [1, '0', '01', '-1', ' 1', '+1', '9223372036854775808']) {
      await alice('guilds', { before }, 400);
      await alice('readNotification', { id: before }, 400);
      await alice('joinGuild', { guildId: before }, 400);
    }
    for (const name of [' ', 'a\nb', '雪'.repeat(17)]) await alice('createGuild', { requestId: 'new', name }, 400);
    const guild = await alice('createGuild', { requestId: 'new', name: '雪'.repeat(16) });
    await alice('friendRequest', toB);
    await bob('friendAccept', toA);
    const valid = { ...toB, requestId: 'first', text: '🌌'.repeat(40) };
    for (const patch of [{ text: valid.text + 'a' }, { text: ' ' }, { text: 'a\u0000b' }, { requestId: '' },
      { senderId: 'b' }, { guildId: null }, guild, { playerId: undefined }]) {
      await alice('sendMessage', { ...valid, ...patch }, 400);
    }
    await alice('messages', {}, 400);
    await alice('messages', { ...toB, ...guild }, 400);
    await alice('guildMembers', {}, 400);
    assert.deepEqual(await bob('inbox'), empty);
    await alice('sendMessage', valid);
    await alice('sendMessage', { ...guild, requestId: valid.requestId, text: valid.text }, 409);
    for (let i = 1; i < 8; ++i) await alice('createGuild', { requestId: 'new' + i, name: 'Club' });
    await alice('createGuild', { requestId: 'ninth', name: 'Club' }, 429);
    assert.equal((await alice('guilds')).items.length, 8);
  });

test('crossed requests require a recipient decision and a racing block always revokes access',
  { timeout: 20000 }, async t => {
    const { start, a, b } = await fixture(t);
    const left = await start(), right = await start();
    const alice = (await left.post(a, 'login', {})).session, bob = (await right.post(b, 'login', {})).session;
    const requests = await Promise.all([
      left.request(url + '/friendRequest', alice, toB),
      right.request(url + '/friendRequest', bob, toA)
    ]);
    assert.deepEqual(requests.map(r => r.status).sort(), [200, 409]);
    if (requests[0].status === 200) await right.post(bob, 'friendAccept', toA);
    else await left.post(alice, 'friendAccept', toB);
    const [send] = await Promise.all([
      left.request(url + '/sendMessage', alice, { ...toB, requestId: 'pending', text: 'hi' }),
      right.post(bob, 'blockPlayer', toA)
    ]);
    assert.ok([200, 403].includes(send.status));
    await left.post(alice, 'messages', toB, 403);
    assert.deepEqual(await left.post(alice, 'inbox', {}), empty);
    assert.deepEqual(await right.post(bob, 'inbox', {}), empty);
    assert.equal((await right.post(bob, 'friends', {})).items[0].state, 'blocked');
  });

test('the per-account write budget covers multiple lobby processes and exempts message retries',
  { timeout: 20000 }, async t => {
    const { start, a, b } = await fixture(t);
    const left = await start(), right = await start();
    const alice = (await left.post(a, 'login', {})).session, other = (await right.post(a, 'login', {})).session;
    const bob = await login(left, b);
    await bob('friendRequest', toA);
    await left.post(alice, 'friendAccept', toB);
    const first = { ...toB, text: 'hi', requestId: 'm0' };
    const receipt = await left.post(alice, 'sendMessage', first);
    // The test may straddle one minute boundary. Either side allows at most 30 writes.
    let count = 1;
    while (count <= 60) {
      const [lobby, token] = count % 2 ? [right, other] : [left, alice];
      const { status } = await lobby.request(url + '/sendMessage', token, { ...first, requestId: 'm' + count });
      if (status === 429) break;
      assert.equal(status, 200);
      ++count;
    }
    assert.ok(count >= 30 && count <= 60);
    assert.deepEqual(await right.post(other, 'sendMessage', first), receipt);
    const latest = await bob('messages', { ...toA, limit: 50 });
    const older = latest.next ? await bob('messages', { ...toA, before: latest.next }) : empty;
    assert.equal(latest.items.length + older.items.length, count);
    await bob('sendMessage', { ...toA, text: 'hello', requestId: 'm0' });
  });
