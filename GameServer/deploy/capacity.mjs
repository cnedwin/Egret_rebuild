// SPDX-License-Identifier: Apache-2.0
// Short opt-in capacity check. Only loopback services and fresh, randomly
// named rooms are used. This does not model a sustained internet workload.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { connect, request, startService } from '../tests/support.mjs';

const db = process.env.EGS_TEST_DATABASE_URL;
if (db) {
  const url = new URL(db);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol) &&
    url.hostname === '127.0.0.1' && !url.search && !url.hash,
  'Expected a disposable PostgreSQL database on 127.0.0.1 without URL options');
}

async function sample(game, count, rooms) {
  const cleanup = [];
  const t = { after: callback => cleanup.push(callback) };
  try {
    const env = db ? { EGS_DATABASE_URL:db } : {};
    const args = game === 'buzzer' ? ['--players',String(count)] : [];
    const host = await startService(t, game, undefined, env, args);
    const health = await (await fetch(host.url+'/healthz')).json();
    const start = performance.now();
    const all = [];
    for (let first=0; first<rooms; first+=8) {
      const batch = await Promise.all(Array.from({length:Math.min(8,rooms-first)},async()=>{
        const roomId = randomUUID();
        const response = await fetch(host.url+'/v1/rooms', {
          method:'POST', headers:{authorization:'Bearer '+host.admin}, body:JSON.stringify({roomId})
        });
        assert.equal(response.status,200);
        const room = { ...await response.json(), url:host.url };
        const players = await Promise.all(Array.from({length:count},(_,i)=>connect(t,room,'p'+(i+1))));
        const matchId = players[0].current.matchId;
        for (const [i,p] of players.entries()) {
          assert.equal(p.current.seat,'p'+(i+1));
          assert.equal(p.current.roomId,roomId);
          assert.equal(p.current.matchId,matchId);
        }
        return players;
      }));
      all.push(...batch);
    }
    const readyMs=Math.round(performance.now()-start);
    assert.equal(new Set(all.map(row=>row[0].current.matchId)).size,rooms);
    await Promise.all(all.map(async players=>{
      const first = players[0];
      const command = request(first,'start');
      const receipt = await first.send(command);
      assert.ok(receipt.accepted);
      assert.deepEqual(await first.send(command),receipt);
      await Promise.all(players.map(p=>p.until(f=>f.view?.phase==='playing')));
    }));
    const clients = all.flat();
    const result = {game,storage:db?'postgres':'memory',rooms,players:clients.length,
      workerLimit:health.ruleWorkers,readyMs};
    if (game === 'buzzer') {
      for (const p of clients) assert.equal(p.current.view.bots.length,0);
      const replies=await Promise.all(clients.map(p=>p.send(request(p,'buzz'))));
      assert.equal(replies.filter(r=>r.accepted).length,1);
      result.receipts=replies.length;
    } else {
      const initial = clients.map(p=>p.current.view.tick);
      const time = performance.now();
      const input = async (p,serial,y) => {
        const cmd = {...request(p,'move',{x:0,y}),commandId:'~'+p.current.connectionId+'-'+serial};
        const ack = await p.send(cmd);
        assert.ok(ack.accepted,ack.error);
      };
      await Promise.all(clients.map((p,i)=>input(p,1,i%2?-1:1)));
      await wait(5000);
      await Promise.all(clients.map(p=>input(p,2,0)));
      result.elapsedMs=Math.round(performance.now()-time);
      const progress = clients.map((p,i)=>p.current.view.tick-initial[i]);
      result.minTicks=Math.min(...progress);
      result.maxTicks=Math.max(...progress);
      assert.ok(result.minTicks>0);
    }
    for(const p of clients) {
      assert.equal(p.ws.readyState,WebSocket.OPEN);
      assert.equal(p.current.view.phase,'playing');
      assert.ok(p.frames.every(f=>f.type!=='error' && (f.type!=='view' ||
        (f.seat===p.current.seat && f.matchId===p.current.matchId))));
    }
    console.log(JSON.stringify(result));
  } finally {
    for (const finish of cleanup.reverse()) await finish();
  }
}

for (const count of [12,16]) await sample('buzzer',count,1);
await sample('dribble',2,64);
