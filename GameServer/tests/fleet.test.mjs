// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { binary, connect, request } from './support.mjs';

import { serve } from '../deploy/console/serve.mjs';

const invoke = promisify(execFile);
// One room before and one after joining a second physical-host router. Both
// run on loopback here. PostgreSQL is real and the two admin keys differ.
const meshOptions = {timeout:60_000,skip:!process.env.EGS_TEST_DATABASE_URL && 'needs disposable PostgreSQL'};
async function meshFixture(t) {
  const database = process.env.EGS_TEST_DATABASE_URL;
  assert.equal(new URL(database).hostname,'127.0.0.1');
  const env = {EGS_DATABASE_URL:database, EGS_SECRET:randomBytes(32).toString('hex')};
  const start = (name, extra={}, args=[]) => fixture(t, ['--mesh', name==='west'?'127.0.0.2:0':'127.0.0.1:0','--host-id',name,
    '--rooms-per-node','4',...args], {...env,...extra});
  const admin = (router,path,data,key=router.env.EGS_ADMIN_KEY) => fetch(router.url+path,{
    method:'POST',headers:{authorization:'Bearer '+key},body:data && JSON.stringify(data)
  });
  return {start, admin};
}

async function waitLink(router,hostId,expected) {
  for(let i=0;i<45;++i) {
    const host=(await router.cli('capacity')).mesh.hosts.find(h=>h.hostId===hostId);
    if(host && expected(host)) return host;
    await wait(175);
  }
  assert.fail('Missing reachability transition for '+hostId);
}

test('mesh browser reconnects automatically on a configured second ingress',
  {...meshOptions,skip:meshOptions.skip || (!process.env.EGS_BROWSER && 'requires Chromium')},async t=>{
  const {start}=await meshFixture(t);
  const a=await start('east');
  const room=await a.issue();
  const b=await start('west',{},['--game-origin',a.url]);
  const {chromium}=await import('../../Wing/node_modules/playwright-core/index.mjs');
  const browser=await chromium.launch({executablePath:process.env.EGS_BROWSER,headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.goto(a.url+'/healthz');
  const before=await page.evaluate(async({backup,roomId,ticket})=>{
    const {createGameClient}=await import('/client/index.mjs');
    const client=createGameClient({url:'ws://'+location.host+'/v1/socket',
      fallbackUrls:[backup],reconnectTimeoutMs:22000});
    window.live=await client.joinRoom({roomId,ticket,game:'buzzer'});
    return window.live.snapshot;
  },{backup:b.url.replace('http','ws')+'/v1/socket',roomId:room.roomId,ticket:room.tickets.p1});
  await a.stop();
  await page.waitForFunction(old=>window.live.state==='ready' &&
    BigInt(window.live.snapshot.epoch)>BigInt(old),before.epoch,{timeout:26000});
  const after=await page.evaluate(()=>window.live.snapshot);
  assert.equal(after.matchId,before.matchId);
  assert.equal(after.seat,before.seat);
  assert.ok(BigInt(after.seq)>=BigInt(before.seq));
  assert.equal((await b.cli('capacity')).activeRooms,1);
});

test('mesh quarantines a stalled peer before registration expires and ramps recovery',
  {...meshOptions,skip:meshOptions.skip || (process.platform!=='linux' && 'Linux process pause')},async t=>{
  const {start,admin}=await meshFixture(t);
  const a=await start('east');
  const active=await a.issue();
  const first=await connect(t,active,'p1');
  const b=await start('west');
  await waitLink(a,'west',h=>h.reachable && !h.warming);
  process.kill(b.pid,'SIGSTOP');
  try {
    const isolated=await waitLink(a,'west',h=>!h.reachable);
    assert.equal(isolated.online,true);
    assert.equal(isolated.estimatedRooms,0);
    assert.equal((await admin(a,'/v1/admin/host-drain',{draining:true})).status,200);
    await a.issue(randomUUID(),503);
    assert.equal((await connect(t,active,'p2')).current.matchId,first.current.matchId);
  } finally {
    process.kill(b.pid,'SIGCONT');
  }
  const warming=await waitLink(a,'west',h=>h.reachable && h.warming);
  assert.equal(warming.estimatedRooms,1);
  assert.equal((await connect(t,await a.issue(),'p1')).current.type,'view');
  await waitLink(a,'west',h=>h.reachable && !h.warming);
  assert.equal(first.ws.readyState,WebSocket.OPEN);
});

test('mesh assigns new rooms across hosts without moving players or grants',meshOptions,async t=>{
  const {start,admin}=await meshFixture(t);
  const a=await start('east');
  const current=await a.issue();
  const p=await connect(t,current,'p1');
  assert.equal(p.current.type,'view');
  const b=await start('west');
  await Promise.all([waitLink(a,'west',h=>h.reachable),waitLink(b,'east',h=>h.reachable)]);
  const capacity=await a.cli('capacity');
  assert.deepEqual(capacity.mesh.hosts.map(h=>h.hostId),['east','west']);
  assert.ok(!JSON.stringify(capacity.mesh).includes(current.roomId));
  assert.equal((await admin(a,'/v1/admin/host-drain',{draining:true},b.env.EGS_ADMIN_KEY)).status,401);
  const id=randomUUID();
  const [one,two]=await Promise.all([a.issue(id),b.issue(id)]);
  assert.equal(one.port,a.port);
  const first=await connect(t,one,'p1');
  const second=await connect(t,two,'p2');
  assert.equal(first.current.type,'view');
  assert.equal(first.current.matchId,second.current.matchId);
  assert.equal((await b.cli('capacity')).activeRooms,1);
  assert.equal((await a.cli('capacity')).activeRooms,1);
  assert.equal(p.ws.readyState,WebSocket.OPEN);
  const original=await connect(t,{...current,url:b.url},'p2');
  assert.equal(original.current.matchId,p.current.matchId);
  assert.equal((await admin(b,'/v1/admin/host-drain',{draining:true})).status,200);
  const res=await admin(a,'/v1/grants',{roomId:id,seat:'p3'});
  assert.equal(res.status,200);
  const {grant}=await res.json();
  const exchange=key=>admin(a,'/v1/session',undefined,key);
  assert.equal((await exchange(grant+'x')).status,401);
  const session=await exchange(grant);
  assert.equal(session.status,200);
  const third=await connect(t,one,'p3',{ticket:(await session.json()).ticket});
  assert.equal(third.current.matchId,first.current.matchId);
  const fourth=await connect(t,two,'p4');
  assert.equal(fourth.current.matchId,first.current.matchId);
  assert.ok((await first.send(request(first,'start'))).accepted);
  const before=first.current.matchId;
  first.ws.close();
  const again=await connect(t,await a.issue(id),'p1');
  assert.equal(again.current.matchId,before);
  assert.ok((await again.send(request(again,'buzz'))).accepted);
  await waitLink(b,'east',h=>h.reachable && h.estimatedRooms>0);
  const next=await connect(t,await b.issue(),'p1');
  assert.equal(next.current.type,'view');
  assert.equal((await a.cli('capacity')).activeRooms,2);
  assert.equal((await b.cli('capacity')).activeRooms,1);
  assert.equal((await admin(a,'/v1/admin/host-drain',{draining:true})).status,200);
  await a.issue(randomUUID(),503);
  assert.equal((await connect(t,one,'p2')).current.matchId,before);
  assert.equal((await admin(a,'/v1/admin/host-drain',{draining:false})).status,200);
});

test('mesh honors a pre-drain ticket and reports a relay-only ingress',meshOptions,async t=>{
  const {start,admin}=await meshFixture(t);
  const a=await start('east');
  const held=await a.issue();
  await wait(1200); // Include a registration round before the first actor.
  const b=await start('west');
  for(const host of [a,b])
    assert.equal((await admin(host,'/v1/admin/host-drain',{draining:true})).status,200);
  await b.issue(randomUUID(),503);
  const p=await connect(t,{...held,url:b.url},'p1');
  assert.equal(p.current.type,'view');
  const summary=await b.cli('capacity');
  assert.equal(summary.connections,0);
  assert.equal(summary.mesh.routerConnections,1);
  assert.equal((await a.cli('capacity')).activeRooms,1);
  p.ws.close();
  await once(p.ws,'close');
  for(let i=0;i<10 && (await b.cli('capacity')).mesh.routerConnections;++i) await wait(50);
  assert.equal((await b.cli('capacity')).mesh.routerConnections,0);
});

test('mesh excludes incompatible hosts and recovers the last committed room after owner loss',meshOptions,async t=>{
  const {start,admin}=await meshFixture(t);
  const a=await start('east');
  const original=await a.issue();
  const players=[];
  for (const seat of ['p1','p2','p3','p4']) players.push(await connect(t,original,seat));
  const command=request(players[0],'start');
  const receipt=await players[0].send(command);
  assert.ok(receipt.accepted);
  const b=await start('west');
  const other=await start('unrelated',{EGS_SECRET:randomBytes(32).toString('hex')});
  assert.equal((await b.cli('capacity')).mesh.hosts.length,2);
  await other.issue(original.roomId,503);
  assert.equal((await other.cli('capacity')).mesh.hosts.length,1);
  const different=await start('different',{},['--seed','92571']);
  assert.equal((await different.cli('capacity')).mesh.hosts.length,1);
  await different.issue(original.roomId,503);
  // There is spare capacity elsewhere, but it cannot accept this build.
  for(const host of [a,b])
    assert.equal((await admin(host,'/v1/admin/host-drain',{draining:true})).status,200);
  await b.issue(randomUUID(),503);
  assert.equal((await admin(b,'/v1/admin/host-drain',{draining:false})).status,200);
  await a.stop();
  // A registration is not proof of a committed owner. Wait for both clocks.
  await wait(6600);
  const recovered=await connect(t,{...original,url:b.url},'p1');
  assert.equal(recovered.current.type,'view');
  assert.equal(recovered.current.matchId,players[0].current.matchId);
  assert.ok(BigInt(recovered.current.epoch)>BigInt(command.epoch));
  assert.deepEqual(await recovered.send(command),receipt);
  assert.ok((await recovered.send(request(recovered,'buzz'))).accepted);
  assert.equal((await b.cli('capacity')).activeRooms,1);
});

async function fixture(t, args = [], overrides={}, game = 'buzzer', players = '12') {
  const key = () => randomBytes(32).toString('hex');
  const env = { PATH:process.env.PATH, SystemRoot:process.env.SystemRoot, EGS_SECRET:key(), EGS_ADMIN_KEY:key(),...overrides };
  const child = spawn(binary, ['fleet','--port','0','--max-nodes','3','--game',game,'--players',players, ...args],
    { env, stdio:['ignore','pipe','inherit'] });
  const exit = once(child, 'exit');
  const stop=async () => { if (child.exitCode === null && !child.signalCode) child.kill(); await exit; };
  t.after(stop);
  const [line] = await Promise.race([once(createInterface({input:child.stdout}), 'line'),
    exit.then(()=>{throw Error('fleet unavailable');})]);
  assert.ok(!line.includes(env.EGS_ADMIN_KEY) && !line.includes(env.EGS_SECRET));
  const port = JSON.parse(line).port, url = 'http://127.0.0.1:' + port;
  const cli = async (...args) => {
    const result = await invoke(binary, [...args, '--json', '--port',String(port)], { env, timeout:20000 });
    assert.ok(!result.stdout.includes(env.EGS_ADMIN_KEY) && !result.stdout.includes(env.EGS_SECRET));
    return JSON.parse(result.stdout);
  };
  const issue = async (roomId=randomUUID(), code=200) => {
    const r = await fetch(url+'/v1/rooms',{method:'POST',headers:{authorization:'Bearer '+env.EGS_ADMIN_KEY},
      body:JSON.stringify({roomId,room:{playerCount:4,minPlayers:4}})});
    assert.equal(r.status,code);
    if (code===200) return {...await r.json(),url};
  };
  return {url,port,cli,issue,env,stop,pid:child.pid};
}
test('fleet routes a room as a unit and drains without interrupting play or reconnect', {timeout:60000}, async t=>{
  const {url,port,cli,issue,env}=await fixture(t);
  assert.equal((await fetch(url+'/v1/admin/capacity')).status,401);
  assert.equal((await fetch(url+'/v1/admin/scale',{method:'POST',body:'{"nodes":2}'})).status,401);
  assert.equal((await fetch(url+'/v1/rooms',{method:'POST',body:'{}'})).status,401);
  assert.equal((await fetch(url+'/healthz')).status,200);
  assert.equal((await cli('capacity')).nodes.length,1);
  await assert.rejects(cli('scale','--nodes','4'));
  assert.equal((await cli('scale','--nodes','2')).nodes.length,2);
  const rooms=[];
  for (let i=0;i<2;i++) {
    const r=await issue();assert.equal(r.port,port);
    const ps=await Promise.all([1,2,3,4].map(j=>connect(t,r,'p'+j)));
    assert.ok((await ps[0].send(request(ps[0],'start'))).accepted);
    rooms.push({r,ps});
  }
  const before=await cli('capacity');
  assert.deepEqual(before.nodes.map(n=>n.activeRooms),[1,1]);
  assert.equal(before.connections,8);
  const after=await cli('scale','--nodes','1');
  assert.equal(after.nodes.filter(n=>n.draining).length,1);
  for(const {r,ps} of rooms) {
    const matchId=ps[0].current.matchId;
    assert.ok(matchId);
    const repeat=await issue(r.roomId);
    const again=await connect(t,repeat,'p1');
    assert.equal(again.current.matchId,matchId);
    assert.ok((await again.send(request(again,'buzz'))).accepted);
  }
  assert.equal((await cli('scale','--nodes','2')).nodes.filter(n=>n.draining).length,0);
  const fail=await fetch(url+'/v1/admin/scale',{method:'POST',headers:{authorization:'Bearer '+env.EGS_ADMIN_KEY},body:'{"nodes":0}'});
  assert.equal(fail.status,400);
});
test('fleet auto growth is bounded and duplicate admissions reserve a single room', {timeout:45000}, async t=>{
  const {cli,issue}=await fixture(t,['--auto','--rooms-per-node','2']);
  const id=randomUUID();
  await Promise.all([issue(id),issue(id),issue(id)]);
  assert.equal((await cli('capacity')).reservedRooms,1);
  await issue();
  for (let i=0;i<30;i++) {
    if ((await cli('capacity')).nodes.length>1) break;
    await wait(250);
  }
  assert.equal((await cli('capacity')).nodes.length,2);
});

test('a stopped node does not delay players of rooms on another node', {skip:process.platform==='win32',timeout:60000}, async t=>{
  const {url,cli,issue,env,pid}=await fixture(t);
  const room=await issue();
  await connect(t,room,'p1');
  const children=async()=>(await invoke('pgrep',['-P',String(pid)])).stdout.trim().split('\n').map(Number);
  const before=new Set(await children());
  assert.equal((await cli('scale','--nodes','2')).nodes.length,2);
  const [stopped]=(await children()).filter(p=>!before.has(p));
  process.kill(stopped,'SIGSTOP');
  const latencies=[];
  try {
    for (let i=0;i<3;i++) {
      // Sampling the stopped node lasts until its deadline.
      const sampling=fetch(url+'/v1/admin/capacity',{headers:{authorization:'Bearer '+env.EGS_ADMIN_KEY}});
      await wait(100);
      const start=performance.now();
      const viewer=await connect(t,room,'spectator');
      latencies.push(performance.now()-start);
      assert.equal(viewer.current.type,'view');
      viewer.ws.close();
      await sampling;
    }
  } finally {
    process.kill(stopped,'SIGCONT');
  }
  assert.ok(Math.min(...latencies)<300,'the healthy room waited '+latencies.map(Math.round).join(', ')+' ms');
});

test('a node retires only after pending tickets are handed off or admitted', {timeout:40000}, async t=>{
  const {cli,issue}=await fixture(t,['--nodes','2','--rooms-per-node','1']);
  const first=await issue(), second=await issue();
  const result=await cli('scale','--nodes','1');
  assert.equal(result.availableRooms,0);
  assert.equal(result.nodes.filter(n=>n.draining).length,1);
  await issue(randomUUID(),503);
  await cli('capacity');
  for (const r of [first,second]) {
    const player=await connect(t,r,'p1');
    assert.equal(player.current.type,'view');
  }
  assert.equal((await cli('capacity')).activeRooms,2);
});

test('a persisted grant and socket ticket survive replacement of the local fleet',
  {skip:!process.env.EGS_TEST_DATABASE_URL,timeout:60000},async t=>{
    const original=await fixture(t,[],{EGS_DATABASE_URL:process.env.EGS_TEST_DATABASE_URL});
    const r=await original.issue(), key=original.env.EGS_ADMIN_KEY;
    const response=await fetch(original.url+'/v1/grants',{method:'POST',headers:{authorization:'Bearer '+key},
      body:JSON.stringify({roomId:r.roomId,seat:'p2'})});
    assert.equal(response.status,200);
    const grant=await response.json();
    assert.ok(!Object.keys(grant).some(k=>k.startsWith('managed')));
    const player=await connect(t,r,'p1');
    const id=player.current.matchId;
    assert.ok(id);
    await original.stop();
    const next=await fixture(t,[],original.env);
    const exchange=async credential=>fetch(next.url+'/v1/session',{method:'POST',headers:{authorization:'Bearer '+credential}});
    assert.equal((await exchange(grant.grant+'a')).status,401);
    assert.equal((await next.cli('capacity')).reservedRooms,0);
    const restored=await connect(t,{...r,url:next.url},'p1');
    if(restored.current.type==='error') {
      assert.equal(restored.current.error,'ROOM_UNAVAILABLE');
      await wait(7500);
    }
    let result=await exchange(grant.grant);
    for(let attempt=0;attempt<12&&result.status===503;attempt++){await wait(500);result=await exchange(grant.grant);}
    assert.equal(result.status,200);
    const again=await connect(t,{...r,url:next.url},'p1');
    assert.equal(again.current.matchId,id);
    const view=await connect(t,{...r,url:next.url,tickets:{p2:(await result.json()).ticket}},'p2');
    assert.equal(view.current.matchId,id);
});

test('a cold ticket keeps its original layout and consumes fresh capacity after drain',
  {skip:process.env.EGS_TEST_RESERVATION_EXPIRY!=='1',timeout:100000},async t=>{
    const {url,env,cli,issue}=await fixture(t,['--nodes','2','--rooms-per-node','1']);
    const alpha=await issue(), beta=await issue();
    const grant=async r=>(await (await fetch(url+'/v1/grants',{method:'POST',
      headers:{authorization:'Bearer '+env.EGS_ADMIN_KEY},body:JSON.stringify({roomId:r.roomId,seat:'p1'})})).json()).grant;
    const tickets=await Promise.all([grant(alpha),grant(beta)]);
    const exchange=async i=>fetch(url+'/v1/session',{method:'POST',headers:{authorization:'Bearer '+tickets[i]}});
    await cli('scale','--nodes','1');
    await wait(62000);
    const cold=await cli('capacity');
    assert.equal(cold.nodes.length,1);
    assert.equal(cold.reservedRooms,0);
    const response=await exchange(1);
    assert.equal(response.status,200);
    assert.equal((await exchange(0)).status,503);
    await cli('scale','--nodes','2');
    const replay=await fetch(url+'/v1/rooms',{method:'POST',headers:{authorization:'Bearer '+env.EGS_ADMIN_KEY},body:JSON.stringify({roomId:alpha.roomId})});
    assert.equal(replay.status,200);
    assert.equal((await replay.json()).room.playerCount,4);
    assert.equal((await exchange(0)).status,200);
    const player=await connect(t,beta,'p1');
    assert.equal(player.current.type,'view');
});

test('concurrent sampling cannot erase a fresh reservation for an older ID',
  {skip:process.env.EGS_TEST_RESERVATION_EXPIRY!=='1',timeout:100000},async t=>{
    const {url,env,cli,issue}=await fixture(t,['--rooms-per-node','24']);
    const rooms=await Promise.all(Array.from({length:24},()=>issue()));
    await wait(62000);
    assert.equal((await cli('capacity')).reservedRooms,0);
    for(const r of rooms){
      const headers={authorization:'Bearer '+env.EGS_ADMIN_KEY};
      const [a,b]=await Promise.all([
        fetch(url+'/v1/rooms',{method:'POST',headers,body:JSON.stringify({roomId:r.roomId})}),
        fetch(url+'/v1/admin/capacity',{headers})]);
      assert.equal(a.status,200);
      assert.equal((await a.json()).room.playerCount,4);
      assert.ok((await b.json()).nodes.length);
    }
    const now=await cli('capacity');
    assert.equal(now.reservedRooms,24);
    assert.equal(now.availableRooms,0);
    await issue(randomUUID(),503);
});

async function questFleetArgs(t, mode) {
  if (mode === 'legacy') return [];
  const root = mkdtempSync(join(tmpdir(), 'egs-fleet-rounds-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = join(root, 'quest');
  const design = { title: 'Island', energy: 1, targetScore: 7, palette: 'ocean', strategy: 'greedy',
    scenes: [{ name: 'Port', moves: [
      { label: 'Rest', points: 0, energy: 1, next: 0 }, { label: 'Sail', points: 1, energy: 0, next: 0 }
    ] }] };
  if (mode === 'explicit') design.turnLimit = 24;
  if (mode === 'fixed') design.fullRounds = false;
  await invoke(binary, ['new', project, '--design', JSON.stringify(design), '--players', '12'],
    { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot } });
  return ['--project', project];
}

function questPost(fleet, action, data) {
  return fetch(fleet.url + '/v1/' + action, {
    method: 'POST', headers: { authorization: 'Bearer ' + fleet.env.EGS_ADMIN_KEY },
    body: JSON.stringify(data)
  });
}

for (const mode of ['automatic', 'fixed', 'legacy', 'explicit']) {
  test('Quest fleet rejects four seats in two teams before scheduling in ' + mode + ' mode',
    { timeout: 30000 }, async t => {
      const args = await questFleetArgs(t, mode);
      const fleet = await fixture(t, [...args, '--rooms-per-node', '1'], {}, 'quest');
      const health = await (await fetch(fleet.url + '/healthz')).json();
      assert.equal(health.fullRoundLimit, mode === 'explicit' ? 24 : undefined);
      const roomId = randomUUID(), room = { playerCount: 4, minPlayers: 4, teamCount: 2 };
      const reject = async () => {
        for (const action of ['rooms', 'grants']) {
          const response = await questPost(fleet, action, { roomId, room, ...(action === 'grants' && { seat: 'p1' }) });
          assert.equal(response.status, 400);
          assert.equal(await response.text(), '');
        }
      };
      await reject();
      assert.equal((await fleet.cli('capacity')).reservedRooms, 0);
      // On a full fleet a request reaching the scheduler would return 503.
      // The same path would start another node if auto scaling were enabled.
      await fleet.issue();
      await fleet.issue(randomUUID(), 503);
      await reject();
      const capacity = await fleet.cli('capacity');
      assert.equal(capacity.reservedRooms, 1);
      assert.equal(capacity.nodes.length, 1);
      assert.equal(capacity.desiredNodes, 1);
    });
}

test('Quest fleet restores a cold five-seat grant across a turn budget change',
  { timeout: 45000, skip: !process.env.EGS_TEST_DATABASE_URL && 'requires EGS_TEST_DATABASE_URL' }, async t => {
    const database = process.env.EGS_TEST_DATABASE_URL;
    const address = new URL(database);
    assert.ok(address.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => address.searchParams.has(k)));
    const args = await questFleetArgs(t, 'explicit');
    const original = await fixture(t, [], { EGS_DATABASE_URL: database }, 'quest');
    const roomId = randomUUID(), room = { playerCount: 5, minPlayers: 2, teamCount: 0 };
    const grant = { roomId, room, seat: 'p5' };
    const created = await questPost(original, 'rooms', { roomId, room });
    assert.equal(created.status, 200);
    const issued = await created.json();
    const owner = await connect(t, { ...issued, url: original.url }, 'p1');
    assert.equal(owner.current.view.turnLimit, 12);
    const old = await questPost(original, 'grants', grant);
    assert.equal(old.status, 200);
    const previous = await old.json();

    const next = await fixture(t, args, original.env, 'quest');
    const exchange = token => fetch(next.url + '/v1/session', {
      method: 'POST', headers: { authorization: 'Bearer ' + token }
    });
    assert.equal((await exchange(previous.grant + 'x')).status, 401);
    assert.equal((await questPost(next, 'grants', { ...grant, roomId: randomUUID() })).status, 400);
    assert.equal((await next.cli('capacity')).reservedRooms, 0);
    const restored = await exchange(previous.grant);
    assert.equal(restored.status, 200);
    assert.equal((await questPost(next, 'grants', { roomId, seat: 'p5' })).status, 200);
    const renewed = await questPost(next, 'grants', grant);
    assert.equal(renewed.status, 200);
    const response = await exchange((await renewed.json()).grant);
    assert.equal(response.status, 200);
    const { ticket } = await response.json();
    const guest = await connect(t, { ...issued, url: next.url, tickets: { p5: ticket } }, 'p5');
    assert.equal(guest.current.matchId, owner.current.matchId);
    assert.equal(guest.current.view.turnLimit, 12);
  });

test('a fixed roster fleet relays a cold grant only to a live prior owner',
  { timeout: 45000, skip: !process.env.EGS_TEST_DATABASE_URL && 'requires EGS_TEST_DATABASE_URL' }, async t => {
    const database = process.env.EGS_TEST_DATABASE_URL;
    const address = new URL(database);
    assert.ok(address.hostname === '127.0.0.1' && !['host', 'hostaddr', 'port'].some(k => address.searchParams.has(k)));
    const root = mkdtempSync(join(tmpdir(), 'egs-roster-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const project = join(root, 'board'), seed = join(root, 'seed');
    await invoke(binary, ['new', seed, '--template', 'quest', '--players', '8', '--min-players', '8']);
    await invoke(process.execPath, ['examples/tiles/install.mjs', seed, project]);
    const original = await fixture(t, [], { EGS_DATABASE_URL: database }, 'quest');
    // Four divides 16. Only the roster check prevents a new four-player room.
    const roomId = randomUUID(), room = { playerCount: 4, minPlayers: 2, teamCount: 0 };
    const issued = await (await questPost(original, 'rooms', { roomId, room })).json();
    const owner = await connect(t, { ...issued, url: original.url }, 'p1');
    const grant = { roomId, room, seat: 'p4' };
    const previous = await (await questPost(original, 'grants', grant)).json();
    const next = await fixture(t, ['--project', project], original.env, 'quest', '8');
    assert.equal((await questPost(next, 'grants', { ...grant, roomId: randomUUID() })).status, 400);
    assert.equal((await next.cli('capacity')).reservedRooms, 0);
    const token = await fetch(next.url + '/v1/session', {
      method: 'POST', headers: { authorization: 'Bearer ' + previous.grant }
    });
    assert.equal(token.status, 200);
    const ticket = (await token.json()).ticket;
    const guest = await connect(t, { ...issued, url: next.url, tickets: { p4: ticket } }, 'p4');
    assert.equal(guest.current.matchId, owner.current.matchId);
    for (const fields of [{ room }, {}]) {
      assert.equal((await questPost(next, 'grants', { roomId, seat: 'p4', ...fields })).status, 200);
    }
  });

test('Quest fleet checks the turn budget before scheduling even when every node is full',
  { timeout: 45000 }, async t => {
    const args = await questFleetArgs(t, 'explicit');
    const { url, env, cli, issue } = await fixture(t,
      [...args, '--nodes', '2', '--rooms-per-node', '1'], {}, 'quest');
    const health = await (await fetch(url + '/healthz')).json();
    assert.equal(health.fullRoundLimit, 24);
    const invalid = async (action, roomId) => {
      const response = await fetch(url + '/v1/' + action, {
        method: 'POST', headers: { authorization: 'Bearer ' + env.EGS_ADMIN_KEY },
        body: JSON.stringify({ roomId, room: { playerCount: 5, minPlayers: 2 },
          ...(action === 'grants' && { seat: 'p1' }) })
      });
      assert.equal(response.status, 400);
      assert.equal(await response.text(), '');
    };
    const id = randomUUID();
    await invalid('rooms', id);
    await invalid('grants', id);
    assert.equal((await cli('capacity')).reservedRooms, 0);
    await issue(id);
    await issue();
    assert.equal((await cli('capacity')).reservedRooms, 2);
    await issue(randomUUID(), 503);
    await invalid('rooms', randomUUID());
    await invalid('grants', randomUUID());
    assert.equal((await cli('capacity')).reservedRooms, 2);
  });

test('fleet reports layout capacity per node separately from its route table', async t => {
  const { cli, issue, url } = await fixture(t, ['--nodes', '2', '--rooms-per-node', '1']);
  const first = await issue(), second = await issue();
  await issue(first.roomId);
  const player = await connect(t, first, 'p1');
  assert.equal(player.current.type, 'view');
  const report = await cli('capacity');
  assert.equal(report.activeRooms, 1);
  assert.equal(report.reservedRooms, 1);
  assert.deepEqual(report.routeCapacity,
    { used: 2, limit: 12288, remaining: 12286, rejected: 0, reason: null });
  assert.equal(report.nodes.length, 2);
  for (const node of report.nodes) {
    assert.deepEqual(node.layoutCapacity, { storage: 'memory', used: 1, limit: 4096, remaining: 4095,
      rejected: 0, reason: null, recommendation: 'use_postgresql' });
    assert.ok(!Object.hasOwn(node, 'managedRoutes'));
  }
  for (const value of [first.roomId, second.roomId, player.current.matchId, first.tickets.p1]) {
    assert.ok(!JSON.stringify(report).includes(value));
  }
  const health = await (await fetch(url + '/healthz')).json();
  for (const field of ['layoutCapacity', 'routeCapacity', 'nodes']) assert.ok(!Object.hasOwn(health, field));
});

test('Wing projects only validated layout capacity and independent route totals', async t => {
  const node = { nodeId: 'node-a', activeRooms: 0, roomLimit: 64, connections: 0, connectionLimit: 512,
    availableRooms: 64, availableConnections: 512, draining: false, queuedMessages: 0,
    ruleWorkers: 1, rulesBusy: 0, rulesQueued: 0 };
  const report = { version: 1, game: 'buzzer', buildHash: 'a'.repeat(64), nodes: [node],
    activeRooms: 0, connections: 0, availableRooms: 64, availableConnections: 512, estimatedRooms: 39,
    recommendedNodes: 1, desiredNodes: 1, maxNodes: 3, reason: 'steady' };
  const key = randomBytes(32).toString('hex'), privateId = randomUUID();
  const server = createServer((req, res) => {
    if (req.url !== '/v1/admin/capacity' || req.headers.authorization !== 'Bearer ' + key) {
      return res.writeHead(403).end();
    }
    res.end(JSON.stringify(report));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const read = async () => {
    const { stdout } = await invoke(process.execPath,
      [fileURLToPath(new URL('../wing/egs-wing.mjs', import.meta.url)), 'capacity', '--json'],
      { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
        EGS_ADMIN_KEY: key, EGS_FLEET_PORT: String(server.address().port) }, timeout: 10000 });
    assert.ok(!stdout.includes(key) && !stdout.includes(privateId));
    return JSON.parse(stdout);
  };
  assert.deepEqual(await read(), report);
  const full = { storage: 'memory', used: 4096, limit: 4096, remaining: 0, rejected: 2,
    reason: 'layout_id_limit', recommendation: 'use_postgresql' };
  const routes = { used: 7, limit: 12288, remaining: 12281, rejected: 0, reason: null };
  report.routeCapacity = { ...routes, roomId: privateId };
  for (const capacity of [full, { storage: 'legacy' }, { storage: 'postgresql' }]) {
    node.layoutCapacity = { ...capacity, roomId: privateId, secret: key };
    const result = await read();
    assert.deepEqual(result.nodes[0].layoutCapacity, capacity);
    assert.deepEqual(result.routeCapacity, routes);
  }
  const invalid = error => error.code === 1 && error.stderr.includes('EGS_CAPACITY_INVALID')
    && !error.stderr.includes(key) && !error.stderr.includes(privateId);
  for (const override of [{ rejected: -1 }, { storage: privateId }, { remaining: 1 },
    { limit: 4097, remaining: 1 }, { reason: null }, { recommendation: key }, { storage: 'legacy' }]) {
    node.layoutCapacity = { ...full, ...override };
    await assert.rejects(read(), invalid);
  }
  node.layoutCapacity = { ...full, used: 1, remaining: 4095, reason: null, rejected: 0 };
  report.routeCapacity = { ...routes, used: routes.limit, remaining: 0, rejected: 1, reason: 'route_limit' };
  const saturated = await read();
  assert.deepEqual(saturated.nodes[0].layoutCapacity, node.layoutCapacity);
  assert.deepEqual(saturated.routeCapacity, report.routeCapacity);
  report.routeCapacity = { ...routes, reason: privateId };
  await assert.rejects(read(), invalid);
});

test('operator console shows real seats and isolates administration from gameplay', {timeout:30000}, async t=>{
  const {port,env,issue}=await fixture(t);
  const room=await issue();
  await connect(t,room,'p1');
  const password=randomBytes(32).toString('hex');
  const app=await serve({...env,EGS_FLEET_PORT:port,EGS_CONSOLE_PORT:0,EGS_CONSOLE_PASSWORD:password});
  t.after(()=>app.close());
  const post=(path,body,token='',origin=app.url)=>fetch(app.url+'/api/'+path,{
    method:'POST',headers:{origin,'x-egs-console':'1','content-type':'application/json',
      authorization:'Bearer '+token},body:JSON.stringify(body)
  });
  const read=token=>fetch(app.url+'/api/overview',{headers:{authorization:'Bearer '+token}});
  assert.equal((await read('')).status,401);
  assert.equal((await post('login',{password},'','https://example.invalid')).status,403);
  assert.equal((await post('login',{password:'incorrect'})).status,401);
  const {token}=await (await post('login',{password})).json();
  const first=await (await read(token)).json();
  assert.equal(first.capacity.players,1);
  assert.equal(first.nodes.length,1);
  assert.ok(first.nodes[0].pid>0);
  assert.equal(first.adjustable,false);
  for(const value of [room.roomId,env.EGS_ADMIN_KEY,env.EGS_SECRET,token,password])
    assert.ok(!JSON.stringify(first).includes(value));
  const revision=first.config.revision;
  assert.equal((await post('scale',{revision,nodes:2},token)).status,200);
  assert.equal((await post('scale',{revision,nodes:1},token)).status,409);
  assert.equal((await (await read(token)).json()).nodes.length,2);
  assert.equal((await post('logout',{},token)).status,200);
  assert.equal((await read(token)).status,401);
});

// Exercise real cgroup v2 in an isolated Linux installation. Trigger the
// reserve using configuration alone, without inducing system memory pressure.
test('adaptive fleet protects active rooms across policy changes', {
  timeout:30000,skip:process.platform!=='linux'||process.env.EGS_TEST_HOST_GUARD!=='1'
},async t=>{
  const {url,env,issue}=await fixture(t,['--adaptive']);
  const rpc=async (action,body,status=200)=>{
    const r=await fetch(url+'/v1/admin/'+action,{method:body?'POST':'GET',
      headers:{authorization:'Bearer '+env.EGS_ADMIN_KEY},body:body&&JSON.stringify(body)});
    assert.equal(r.status,status);
    if(status===200)return r.json();
  };
  const ready=async()=>{
    for(let i=0;i<25;i++){
      const sample=await rpc('capacity');
      if(sample.hostGuard.canGrow)return sample.hostGuard;
      await wait(400);
    }
    assert.fail('No healthy Linux host sample');
  };
  const {policy}=await ready();
  assert.equal((await rpc('capacity')).auto,true);
  await rpc('scale',{nodes:2},503);
  const room=await issue();
  await connect(t,room,'p1');
  const freeze={...policy,automatic:false,minFreeMiB:1048576};
  const result=await rpc('host-policy',freeze);
  assert.equal(result.blocked,'memory');
  await rpc('host-policy',freeze,409);
  await rpc('scale',{nodes:2},503);
  await issue(randomUUID(),503);
  await issue(room.roomId);
  await rpc('host-policy',{...policy,revision:result.policy.revision,automatic:false});
  await ready();
  await rpc('scale',{nodes:3},503);
  await rpc('scale',{nodes:2});
  await issue();
});
