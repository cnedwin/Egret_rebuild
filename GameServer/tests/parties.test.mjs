// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test as nodeTest } from 'node:test';
import { setup } from './lobby-fixture.mjs';

const test = process.env.EGS_TEST_LOBBY === '1' ? nodeTest : nodeTest.skip;

async function assemble({ post, sessions }, start, count) {
  const { partyId, code, leader, status } = await post(sessions[start], 'createParty', { requestId: 'create' });
  assert.equal(leader, true);
  assert.equal(status, 'forming');
  assert.match(code, /^[0-9A-F]{16}$/);
  for (let i = start + 1; i < start + count; ++i) {
    const member = await post(sessions[i], 'joinParty', { requestId: 'join', code });
    assert.equal(member.size, i - start + 1);
    assert.equal(member.partyId, partyId);
    assert.equal(member.leader, false);
    assert.ok(!('code' in member));
  }
  return { partyId, code };
}

test('party ownership, code rotation, stale receipts and relogin protect the current roster',
  { timeout: 15000 }, async t => {
    const fixture = await setup(t, 6);
    const { post, sessions: [leader, member, outsider], login } = fixture;
    assert.deepEqual(await post(leader, 'partyStatus', {}), { status: 'idle' });
    for (const extra of [{ playerId: 'user0' }, { partyId: null }, { seat: 'p1' }, { mode: 'solo' }]) {
      await post(leader, 'createParty', { requestId: 'create', ...extra }, 400);
    }
    const { partyId, code } = await assemble(fixture, 0, 2);
    const party = { partyId };
    const search = { ...party, requestId: 'queue' };
    await post(outsider, 'partyStatus', party, 403);
    await post(outsider, 'partyStatus', { ...party, playerId: 'user0' }, 400);
    await post(member, 'createParty', { requestId: 'new' }, 409);
    for (const action of ['matchParty', 'cancelParty', 'disbandParty']) {
      await post(member, action, search, 403);
      await post(outsider, action, search, 403);
    }
    await post(leader, 'leaveParty', search, 403);
    for (const extra of [{ mode: null }, { region: '' }, { mode: 'z'.repeat(33) }, { region: '@' }, { size: 3 }]) {
      await post(leader, 'matchParty', { ...search, ...extra }, 400);
    }
    const queued = await post(leader, 'matchParty', search);
    assert.equal(queued.status, 'queued');
    assert.ok(!('roomId' in queued) && !('code' in queued));
    assert.deepEqual(await post(leader, 'matchParty', search), queued);
    await post(leader, 'matchParty', { ...search, region: 'eu' }, 409);
    await post(outsider, 'joinParty', { requestId: 'join', code }, 403);
    await post(member, 'grant', { roomId: partyId }, 403);
    const fresh = (await login(1)).session;
    await post(member, 'partyStatus', {}, 401);
    assert.deepEqual(await post(fresh, 'partyStatus', {}), { ...queued, leader: false });
    const cancel = { ...party, requestId: 'stop' };
    const reset = await post(leader, 'cancelParty', cancel);
    assert.equal(reset.status, 'forming');
    assert.notEqual(reset.code, code);
    await post(outsider, 'joinParty', { requestId: 'join', code }, 403);
    assert.deepEqual(await post(leader, 'matchParty', search), reset);
    await post(leader, 'matchParty', { ...search, requestId: 'next' });
    assert.equal((await post(leader, 'cancelParty', cancel)).status, 'queued');
    const leave = { ...party, requestId: 'leave' };
    assert.deepEqual(await post(fresh, 'leaveParty', leave), { ...party, status: 'left' });
    assert.equal((await post(fresh, 'joinParty', { requestId: 'join', code })).status, 'closed');
    await post(fresh, 'partyStatus', party, 403);
    const alone = await post(leader, 'partyStatus', party);
    assert.equal(alone.status, 'forming');
    assert.equal(alone.size, 1);
    await post(leader, 'matchParty', { ...search, requestId: 'alone' }, 409);
    await post(fresh, 'joinParty', { requestId: 'rejoin', code: alone.code });
    await post(fresh, 'leaveParty', leave);
    assert.equal((await post(fresh, 'partyStatus', party)).size, 2);
    const disband = { ...party, requestId: 'disband' };
    assert.deepEqual(await post(leader, 'disbandParty', disband), { ...party, status: 'disbanded' });
    await post(fresh, 'partyStatus', party, 403);
    assert.equal((await post(leader, 'createParty', { requestId: 'create' })).status, 'closed');
    assert.deepEqual(await post(leader, 'partyStatus', {}), { status: 'idle' });
  });

test('only equivalent queue keys pair whole teams and never fill a solo queue',
  { timeout: 15000 }, async t => {
    const fixture = await setup(t, 10);
    const { sessions, post } = fixture;
    const solo = await post(sessions[12], 'match', { requestId: 'solo', room: { playerCount: 4, teamCount: 2 } });
    const queue = async (i, size, region, mode) => {
      const { partyId } = await assemble(fixture, i, size);
      return post(sessions[i], 'matchParty', { partyId, region, mode, requestId: 'queue' });
    };
    for (const [start, size, region, mode] of [[0, 2, 'ap', 'ranked'], [2, 2, 'eu', 'ranked'],
      [4, 2, 'ap', 'casual'], [6, 3, 'ap', 'ranked']]) {
      const result = await queue(start, size, region, mode);
      assert.equal(result.status, 'queued');
      assert.equal(result.region, region);
      assert.equal(result.mode, mode);
    }
    const matched = await queue(9, 2, 'ap', 'ranked');
    assert.notEqual(matched.roomId, solo.roomId);
    assert.equal(matched.status, 'matched');
    assert.deepEqual(matched.room, { playerCount: 4, minPlayers: 4, teamCount: 2 });
    const earlier = await post(sessions[0], 'partyStatus', {});
    assert.equal(earlier.roomId, matched.roomId);
    assert.equal(earlier.seat, 'p1');
    assert.equal(matched.seat, 'p2');
    for (const i of [2, 4, 6]) assert.equal((await post(sessions[i], 'partyStatus', {})).status, 'queued');
    await post(sessions[2], 'grant', { roomId: matched.roomId }, 403);
    await post(sessions[9], 'cancelParty', { partyId: matched.partyId, requestId: 'stop' }, 409);
    await post(sessions[0], 'disbandParty', { partyId: earlier.partyId, requestId: 'disband' }, 409);
    await post(sessions[1], 'leaveParty', { partyId: earlier.partyId, requestId: 'leave' }, 409);
  });

test('8v8 parallel requests allocate one match, exchange all grants and keep odd and even teammates together',
  { timeout: 30000 }, async t => {
    const fixture = await setup(t, 16);
    const { post, sessions, enter, login } = fixture;
    const left = await assemble(fixture, 0, 8);
    const right = await assemble(fixture, 8, 8);
    await post(sessions[16], 'joinParty', { requestId: 'join', code: left.code }, 403);
    const queue = (i, { partyId }) => post(sessions[i], 'matchParty', { requestId: 'start', partyId });
    const replies = await Promise.all([queue(0, left), queue(8, right), queue(8, right)]);
    const first = replies[0].status === 'queued' ? 0 : 8;
    const match = await queue(0, left);
    assert.ok(replies.every(r => r.status === 'queued' || r.roomId === match.roomId));
    assert.deepEqual(match.room, { playerCount: 16, minPlayers: 16, teamCount: 2 });
    const connections = await Promise.all(sessions.slice(0, 16).map(async (token, i) => {
      const status = await post(token, 'partyStatus', { partyId: (i < 8 ? left : right).partyId });
      const odd = (i < 8) === (first === 0);
      const seat = 'p' + (2 * (i % 8) + (odd ? 1 : 2));
      assert.equal(status.roomId, match.roomId);
      assert.equal(status.seat, seat);
      assert.ok(!('code' in status));
      const room = await enter(token, match.roomId, seat);
      assert.equal(room.snapshot.view.teams[seat], odd ? 'teamA' : 'teamB');
      return room;
    }));
    assert.equal(new Set(connections.map(room => room.snapshot.matchId)).size, 1);
    assert.ok((await connections[first].sendCommand('start')).accepted);
    const fresh = await login(15);
    assert.equal(fresh.rooms.length, 1);
    assert.equal(fresh.rooms[0].roomId, match.roomId);
    assert.equal(fresh.rooms[0].seat, connections[15].snapshot.seat);
  });

test('a captain at the room limit cannot block the pool before or after joining it',
  { timeout: 20000 }, async t => {
    const f = await setup(t, 6);
    const { post, sessions } = f;
    const enter = (i, party, status = 200) => post(sessions[i], 'matchParty', {
      partyId: party.partyId, requestId: 'queue'
    }, status);
    const fill = async i => {
      for (let j = 0; j < 16; j++) await post(sessions[i], 'create', { requestId: 'private-' + j });
    };
    const a = await assemble(f, 0, 2), b = await assemble(f, 2, 2);
    const c = await assemble(f, 4, 2), d = await assemble(f, 6, 2);
    await fill(0);
    await enter(0, a, 429);
    assert.equal((await enter(2, b)).status, 'queued');
    await fill(2);
    assert.equal((await enter(4, c)).status, 'queued');
    const former = await post(sessions[2], 'partyStatus', {});
    assert.equal(former.status, 'forming');
    assert.notEqual(former.code, b.code);
    assert.equal((await enter(6, d)).status, 'matched');
    assert.equal((await post(sessions[4], 'partyStatus', {})).status, 'matched');
});

test('the public cloud SDK recovers a matched party and obtains the same seat grant', { timeout: 20000 }, async t => {
  const f = await setup(t, 4);
  const members = await Promise.all([0, 1, 2, 3].map(async i => (await f.recover(i)).cloud));
  for (const i of [0, 2]) {
    const { code, partyId } = await members[i].createParty({ requestId: 'new' });
    await members[i + 1].joinParty({ requestId: 'join', code });
    const result = await members[i].matchParty({ requestId: 'pair', partyId, region: 'ap', mode: 'quiz' });
    assert.equal(result.status, i === 0 ? 'queued' : 'matched');
  }
  for (const [i, cloud] of members.entries()) {
    const status = await cloud.partyStatus({});
    assert.equal(status.status, 'matched');
    assert.equal(status.seat, ['p1','p3','p2','p4'][i]);
    assert.equal((await cloud.getRoomGrant(status.roomId)).seat, status.seat);
  }
});
