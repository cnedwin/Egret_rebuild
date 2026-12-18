// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { binary, connect, request } from './support.mjs';

const invoke = promisify(execFile);
async function fixture(t, args = [], overrides={}) {
  const key = () => randomBytes(32).toString('hex');
  const env = { PATH:process.env.PATH, SystemRoot:process.env.SystemRoot, EGS_SECRET:key(), EGS_ADMIN_KEY:key(),...overrides };
  const child = spawn(binary, ['fleet','--port','0','--max-nodes','3','--game','buzzer','--players','12', ...args],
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
