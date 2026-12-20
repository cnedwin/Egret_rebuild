// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { randomBytes } from 'node:crypto';
import { realmServer } from './world-fixture.mjs';

async function until(check) {
  for (let i = 0; i < 250; i++) {
    if (await check()) return;
    await wait(20);
  }
  assert.fail('Expected world event did not arrive');
}

test('map authority, scoped chat, cross-cell combat and live membership on real sockets', { timeout: 30000 }, async t => {
  const west = await realmServer(t, 'west', false, ['--chat', 'ext:trade']);
  const east = await realmServer(t, 'east', true);
  assert.equal((await west.post('tickets', { realm: 'west', player: 1 }, 'bad')).status, 401);
  assert.equal((await west.post('tickets', { realm: 'east', player: 1 })).status, 400);
  assert.equal((await west.post('tickets', { realm: 'west', player: 1, entry: [-1, 2] })).status, 400);
  const grant = { party: 5, mounted: true, broadcaster: true, channels: ['trade'], entry: [6240, 6240] };
  const ticket = await west.invite(1, grant);
  await assert.rejects(east.connect(ticket), /INVALID_TICKET/);
  const events = [];
  const a = await west.connect(ticket, msg => events.push(msg));
  await assert.rejects(west.connect(ticket), /INVALID_TICKET/);
  await assert.rejects(west.connect(await west.invite(1, grant)), /ALREADY_ONLINE/);
  const b = await west.connect(await west.invite(2, { entry: [6400, 6240], channels: ['trade'] }));
  const c = await west.connect(await west.invite(3, { entry: [44000, 44000] }));
  const d = await east.connect(await east.invite(1));
  await east.connect(await east.invite(2, { entry: [44000, 44000] }));
  await until(() => a.actors.size === 2 && d.actors.size === 2);
  assert.deepEqual([...c.actors.keys()], [3]);
  b.send({ op: 'say', channel: 'ext:trade', text: '补给已到' });
  await until(() => events.some(e => e.type === 'chat' && e.from === 2));
  a.send({ op: 'move', x: 1, y: 0, hp: 900 });
  await until(() => events.some(e => e.code === 'INVALID_COMMAND'));
  b.send({ op: 'move', x: 1, y: 0 });
  a.send({ op: 'pursue', target: 2 });
  await until(() => a.actors.get(1).pos.x >= 6400);
  a.send({ op: 'attack', target: 2, side: 'right' });
  await until(() => b.actors.get(2).hp === 75 && events.some(e => e.type === 'combat'));
  assert.equal(d.actors.get(2).hp, 100);
  assert.equal(events.filter(e => e.type === 'combat').length, 1);
  const request = { player: 1, ...a.mediaRequest('live') };
  assert.equal((await west.post('media', request).then(r => r.json())).role, 'host');
  assert.equal((await west.post('media', { ...request, player: 2 })).status, 403);
  assert.equal((await west.post('media', { player: 2, ...b.mediaRequest('voice') })).status, 403);
  a.close();
  b.close();
  await until(async () => (await west.status()).reserved === 2);
  assert.equal((await west.post('media', request)).status, 403);
  await assert.rejects(west.connect(await west.invite(2)), /STALE_MEMBERSHIP/);
  const rejoin = await west.connect(await west.invite(2, { channels: ['trade'] }));
  assert.equal(rejoin.actors.get(2).hp, 75);
  assert.ok(rejoin.actors.get(2).pos.x >= 6400);
});

test('each game selects chat independently of the simulation and user grants', { timeout: 15000 }, async t => {
  const none = await realmServer(t, 'solo');
  const group = await realmServer(t, 'team', false, ['--chat', 'room,party,ext:trade']);
  const area = await realmServer(t, 'area', true, ['--chat', 'nearby', '--nearby-meters', '5']);
  const grant = { party: 7, room: 'pass', guilds: ['sun'], channels: ['trade', 'hidden'] };
  const soloEvents = [], groupEvents = [], inRange = [], outOfRange = [];
  const solo = await none.connect(await none.invite(1, grant), m => soloEvents.push(m));
  const captain = await group.connect(await group.invite(1, grant), m => groupEvents.push(m));
  const reader = await group.connect(await group.invite(2, { party: 7, muted: true }));
  assert.deepEqual(solo.chat.channels, []);
  assert.equal((await none.post('media', { player: 1, ...solo.mediaRequest('voice') })).status, 200);
  assert.deepEqual(captain.chat, { channels: ['room','party','ext:trade'], muted: false });
  assert.deepEqual(reader.chat, { channels: ['party'], muted: true });
  for (const channel of ['world', 'nearby', 'guild', 'room', 'party', 'ext:trade']) {
    solo.send({ op: 'say', channel, text: 'not enabled' });
  }
  for (const channel of ['guild', 'world', 'ext:hidden']) {
    captain.send({ op: 'say', channel, text: 'not enabled' });
  }
  captain.send({ op: 'say', channel: 'room', text: 'ready' });
  await until(() => soloEvents.filter(e => e.code === 'FORBIDDEN').length === 6);
  await until(() => groupEvents.some(e => e.text === 'ready'));
  assert.equal(groupEvents.filter(e => e.code === 'FORBIDDEN').length, 3);
  assert.equal(groupEvents.filter(e => e.type === 'chat').length, 1);
  const origin = await area.connect(await area.invite(1, { entry: [6200, 500] }));
  assert.equal(origin.chat.nearbyMeters, 5);
  await area.connect(await area.invite(2, { entry: [6700, 500] }), m => inRange.push(m));
  const far = await area.connect(await area.invite(3, { entry: [6701, 500] }), m => outOfRange.push(m));
  origin.send({ op: 'say', channel: 'nearby', text: 'at the gate' });
  await until(() => inRange.some(e => e.text === 'at the gate'));
  far.send({ op: 'say', channel: 'nearby', text: 'barrier' });
  await until(() => outOfRange.some(e => e.text === 'barrier'));
  assert.deepEqual(outOfRange.filter(e => e.type === 'chat').map(e => e.text), ['barrier']);
});

test('developer-defined map, visibility, chat and replication cadence are independent', { timeout: 15000 }, async t => {
  const host = await realmServer(t, 'plains', false, ['--map-width-meters', '30000',
    '--map-height-meters', '8000', '--view-meters', '135', '--sync-hz', '4',
    '--chat', 'nearby', '--nearby-meters', '200']);
  const events = [];
  const grant = (id, x) => ({ realm: 'plains', player: id, entry: [x, 799999] });
  assert.equal((await host.post('tickets', grant(4, 3000000))).status, 400);
  assert.equal((await host.post('tickets', { ...grant(4, 300), entry: [0, 800000] })).status, 400);
  const spot = 2024990;
  const eye = await host.connect(await host.invite(1, grant(1, spot)), msg => events.push(msg));
  const visible = await host.connect(await host.invite(2, grant(2, spot + 13500)));
  const distant = await host.connect(await host.invite(3, grant(3, spot + 13501)));
  assert.deepEqual(eye.map, { widthMeters: 30000, heightMeters: 8000, global: false,
    viewMeters: 135, overviewMeters: null, syncHz: 4 });
  assert.deepEqual((await host.status()).map, eye.map);
  assert.equal(eye.chat.nearbyMeters, 200);
  distant.send({ op: 'say', channel: 'nearby', text: 'hills' });
  await until(() => eye.actors.has(2) && events.some(e => e.text === 'hills'));
  assert.equal(eye.actors.has(3), false);
  eye.send({ op: 'pursue', target: 3 });
  await until(() => events.some(e => e.code === 'INVALID_TARGET'));
  visible.send({ op: 'move', x: 1, y: 0 });
  distant.send({ op: 'move', x: -1, y: 0 });
  await until(() => !eye.actors.has(2) && eye.actors.has(3));
  assert.equal(events.some(e => e.overview), false);
  assert.ok(events.filter(e => e.type === 'delta').every(e => e.tick % 5 === 0));
});

const seconds = Number(process.env.EGS_WORLD_LOAD_SECONDS ?? 0);
if (seconds > 0) test('two separate world owners with 100 clients each', { timeout: 60000 + seconds * 1000 }, async t => {
  const realms = await Promise.all([realmServer(t, 'north'), realmServer(t, 'south', true)]);
  const results = await Promise.all(realms.map(async (host, index) => {
    const observed = [];
    let bytes = 0;
    let count = 0;
    let measuring = false;
    let peak = 0;
    let binary = 0, expanded = 0;
    for (let base = 0; base < 100; base += 10) {
      await Promise.all(Array.from({ length: base === 90 ? 9 : 10 }, async (_, i) => {
        const player = base + i + 1;
        const group = (player - 1) % 4;
        const ticket = await host.invite(player, { mounted: true, entry: [20000 + group * 32000, 20000] });
        return host.connect(ticket, record(player));
      }));
    }
    function record(player) {
      return (msg, actors, payload) => {
        if (!measuring || msg.type !== 'delta') return;
        if (typeof payload !== 'string') binary++;
        expanded += Buffer.byteLength(JSON.stringify(msg));
        if (player === 1) observed.push(performance.now());
        const size = Buffer.byteLength(payload);
        peak = Math.max(peak, size);
        bytes += size;
        count++;
      };
    }
    // Two fresh invitations race for the one remaining slot. Count on
    // admission, even when both callers read the same free-space report.
    const last = await Promise.all([100, 101].map(id => host.invite(id, { mounted: true, entry: [116000, 20000] })));
    const race = await Promise.allSettled(last.map(ticket => host.connect(ticket, record(100))));
    assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(race.find(r => r.status === 'rejected').reason.message, 'REALM_FULL');
    const visible = index ? 100 : 25;
    await until(() => host.clients.every(c => c.actors.size === visible));
    return { host, observe: v => { measuring = v; }, report() {
      const gaps = observed.slice(1).map((time, n) => time - observed[n]).sort((a,b) => a-b);
      return { count, bytes, expanded, binary, peak, samples: gaps.length, p95: gaps[Math.ceil(gaps.length * 0.95)-1], max: gaps.at(-1) };
    }};
  }));
  for (const result of results) result.observe(true);
  const start = performance.now();
  for (let i = 0; i < seconds * 2; i++) {
    for (const { host } of results) {
      for (const player of host.clients) player.send({ op: 'move', x: i % 8 < 4 ? 1 : -1, y: 0 });
    }
    await wait(500);
  }
  const elapsed = performance.now() - start;
  for (const { host, observe, report } of results) {
    observe(false);
    const status = await host.status();
    assert.equal(status.online, 100);
    assert.ok(host.clients.every(c => c.actors.size === (status.global ? 100 : 25)));
    assert.ok(report().samples > seconds);
    if (process.env.EGS_WORLD_JSON_ONLY !== '1') {
      assert.equal(report().binary, report().count);
      assert.ok(report().bytes < report().expanded);
    }
    console.log(JSON.stringify({ ...status, ...report(), elapsed }));
  }
});

if (seconds > 0) test('100 clients receive only the selected chat audiences under fan-out', { timeout: 20000 }, async t => {
  const host = await realmServer(t, 'harbor', false, ['--chat', 'world,party']);
  const inboxes = new Map();
  let errors = 0;
  let duplicates = 0;
  for (let base = 0; base < 100; base += 10) {
    await Promise.all(Array.from({ length: 10 }, async (_, i) => {
      const id = base + i + 1;
      const inbox = { world: new Set(), party: new Set() };
      inboxes.set(id, inbox);
      await host.connect(await host.invite(id, { party: (id % 20) + 1 }), msg => {
        if (msg.type === 'error') errors++;
        if (msg.type !== 'chat') return;
        const senders = inbox[msg.channel];
        if (senders.has(msg.from)) duplicates++;
        senders.add(msg.from);
      });
    }));
  }
  const durations = {};
  for (const channel of ['world', 'party']) {
    if (channel === 'party') await wait(550);
    const start = performance.now();
    for (const client of host.clients) client.send({ op: 'say', channel, text: 'x'.repeat(512) });
    await until(() => [...inboxes.values()].every(box => box[channel].size >= (channel === 'world' ? 100 : 5)));
    durations[channel] = performance.now() - start;
  }
  for (const [id, box] of inboxes) {
    assert.equal(box.world.size, 100);
    assert.equal(box.party.size, 5);
    for (const sender of box.party) assert.equal(sender % 20, id % 20);
  }
  assert.equal(errors, 0);
  assert.equal(duplicates, 0);
  const { online, ownerStepUs } = await host.status();
  assert.equal(online, 100);
  console.log(JSON.stringify({ online, deliveries: { world: 10000, party: 500 }, durations, ownerStepUs }));
});

if (seconds > 0) test('100 players in one hotspot send four volleys and recover', { timeout: 40000 }, async t => {
  const host = await realmServer(t, 'pass');
  const impacts = new Map();
  const gaps = [];
  let last = 0;
  let bytes = 0;
  let counting = false;
  let errors = 0;
  let envelopes = 0;
  const bytesByType = {};
  for (let base = 0; base < 100; base += 10) {
    await Promise.all(Array.from({ length: 10 }, async (_, i) => {
      const player = base + i + 1;
      await host.connect(await host.invite(player), (msg, actors, payload) => {
        if (!counting) return;
        const size = Buffer.byteLength(payload);
        bytes += size;
        bytesByType[msg.type] = (bytesByType[msg.type] ?? 0) + size;
        if (msg.type === 'error') errors++;
        if (msg.type === 'combat') {
          envelopes++;
          impacts.set(player, (impacts.get(player) ?? 0) + msg.impacts.length);
        }
        if (msg.type === 'delta' && player === 1) {
          const now = performance.now();
          if (last) gaps.push(now - last);
          last = now;
        }
      });
    }));
  }
  await until(() => host.clients.every(c => c.actors.size === 100));
  counting = true;
  const start = performance.now();
  for (let volley = 1; volley <= 4; volley++) {
    for (const client of host.clients) {
      const target = client.player % 2 ? client.player + 1 : client.player - 1;
      client.send({ op: 'attack', side: 'right', target });
    }
    await until(() => host.clients.every(c => c.actors.get(c.player)?.hp === 100 - 25 * volley));
    if (volley < 4) await wait(800);
  }
  await until(() => impacts.size === 100 && [...impacts.values()].every(n => n === 400));
  const elapsed = performance.now() - start;
  counting = false;
  assert.equal(errors, 0);
  const { online, ownerStepUs } = await host.status();
  assert.equal(online, 100);
  assert.ok(envelopes < 40000);
  gaps.sort((a,b) => a-b);
  console.log(JSON.stringify({ hotspot: true, players: 100, elapsed, bytes, bytesByType, envelopes, ownerStepUs, samples: gaps.length,
    p95: gaps[Math.ceil(0.95 * gaps.length) - 1], max: gaps.at(-1), impactsPerPlayer: 400 }));
  await until(() => host.clients.every(c => c.tick >= c.actors.get(c.player).readyAt));
  for (const client of host.clients) client.send({ op: 'respawn' });
  await until(() => host.clients.every(c => c.actors.get(c.player)?.hp === 100));
});

if (process.env.EGS_AGORA_BUILDER) test('Agora AccessToken2 local role and scope round trip', async t => {
  const { createRequire } = await import('node:module');
  const { createWorldMediaIssuer } = await import('../extensions/agoraIssuer.mjs');
  const rtc = createRequire(import.meta.url)(process.env.EGS_AGORA_BUILDER);
  const host = await realmServer(t, 'vale');
  const certificate = randomBytes(16).toString('hex');
  const appId = randomBytes(16).toString('hex');
  const issue = createWorldMediaIssuer({ ...host.backend, appId, certificate, rtc, cohostEnabled: true });
  const one = await host.connect(await host.invite(1, { party: 9, broadcaster: true }));
  const two = await host.connect(await host.invite(2, { party: 9, muted: true }));
  for (const [client, kind, privileges] of [[one, 'voice', [1,2]], [one, 'live', [1,2,3]], [two, 'voice', [1]], [two, 'live', [1]]]) {
    const grant = await issue(client.player, { ...client.mediaRequest(kind), role: 'host', channel: 'other' });
    const parsed = new rtc.AccessToken2();
    parsed.from_string(grant.token);
    assert.equal(parsed.verifySignature(certificate), true);
    const [service] = parsed.getServices(rtc.kRtcServiceType);
    assert.equal(service.__uid.toString(), String(client.player));
    assert.equal(service.__channel_name.toString(), kind === 'voice' ? 'egs-vale-party-9' : 'egs-vale-live');
    assert.deepEqual(Object.keys(service.__privileges).map(Number), privileges);
    assert.ok(Object.values(service.__privileges).every(v => v === 90));
    assert.equal(parsed.expire, 90);
  }
  await assert.rejects(issue(2, one.mediaRequest('live')), /MEDIA_REFUSED/);
});

test('guild, party and room membership changes take effect without reconnecting', { timeout: 15000 }, async t => {
  const host = await realmServer(t, 'river', false, ['--chat', 'world,guild,party,room,nearby']);
  const aEvents = [], bEvents = [];
  const a = await host.connect(await host.invite(10, {
    guilds: ['dawn', 'dusk'], room: 'bridge', party: 1,
  }), event => aEvents.push(event));
  const b = await host.connect(await host.invite(11, {
    guilds: ['dawn'], room: 'bridge', party: 1,
  }), event => bEvents.push(event));
  a.send({ op: 'say', channel: 'guild', text: 'ambiguous' });
  a.send({ op: 'say', channel: 'guild', guild: 'other', text: 'forged' });
  a.send({ op: 'say', channel: 'room', room: 'other', text: 'forged room' });
  a.send({ op: 'say', channel: 'guild', guild: 'dawn', text: '集合' });
  await until(() => bEvents.some(e => e.type === 'chat' && e.guild === 'dawn'));
  await until(() => aEvents.filter(e => e.type === 'error').length === 3);
  assert.deepEqual(aEvents.filter(e => e.type === 'error').map(e => e.code), ['FORBIDDEN','FORBIDDEN','INVALID_COMMAND']);
  const old = await host.invite(11, { room: 'bridge', party: 1 });
  const oldVoice = b.mediaSignal;
  assert.deepEqual(b.chat.channels, ['world', 'guild', 'party', 'room', 'nearby']);
  assert.deepEqual(b.chat.guilds, ['dawn']);
  const revoke = { realm: 'river', player: 11, revision: 2 };
  assert.equal((await host.post('membership', revoke, 'bad')).status, 401);
  assert.equal((await host.post('membership', revoke)).status, 204);
  assert.equal((await host.post('membership', revoke)).status, 204);
  assert.equal((await host.post('membership', { ...revoke, revision: 1, party: 1 })).status, 409);
  await assert.rejects(host.connect(old), /INVALID_TICKET/);
  assert.equal((await host.post('media', { player: 11, ...b.mediaRequest('voice') })).status, 403);
  b.send({ op: 'say', channel: 'guild', guild: 'dawn', text: 'old' });
  b.send({ op: 'say', channel: 'party', text: 'old' });
  b.send({ op: 'say', channel: 'room', text: 'old' });
  await until(() => bEvents.filter(e => e.code === 'FORBIDDEN').length === 3);
  assert.equal(oldVoice.aborted, true);
  assert.equal(b.mediaSignal.aborted, false);
  assert.deepEqual(b.chat.channels, ['world', 'nearby']);
  assert.equal(bEvents.filter(e => e.type === 'membership').length, 1);
  // The final world message is an ordered barrier for the removed recipient.
  for (const channel of ['room', 'party', 'guild', 'world']) {
    await wait(550);
    a.send({ op: 'say', channel, text: channel, ...(channel === 'guild' ? { guild: 'dawn' } : {}) });
    await until(() => aEvents.some(e => e.type === 'chat' && e.text === channel));
  }
  await until(() => bEvents.some(e => e.type === 'chat' && e.channel === 'world'));
  assert.deepEqual(bEvents.filter(e => e.type === 'chat').map(e => e.text), ['集合', 'world']);
});
