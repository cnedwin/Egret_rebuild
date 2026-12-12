// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { server, connect, request, binary } from './support.mjs';

test('authoritative quiz, private views, retries, fail-closed admission and replay', { timeout: 20000 }, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'egs-match-'));
  t.after(() => rm(folder, { recursive:true, force:true }));
  const run = await server(t, ['--record-dir',folder]);
  const health = await fetch(run.url + '/healthz');
  assert.equal((await health.json()).version, 1);
  for (const route of ['/rules/index.ts','/worker.mjs','/game.json','/src/main.rs','/.env','/client/engine.mjs.map']) {
    assert.equal((await fetch(run.url + route)).status, 404, route);
  }
  assert.equal((await fetch(run.url+'/v1/rooms',{method:'POST',body:'{}'})).status,401);
  const invalid=await connect(t,run,'p1',{ticket:run.tickets.p2+'x'});
  assert.equal(invalid.current.error,'INVALID_TICKET');
  const p1=await connect(t,run,'p1');
  const p2=await connect(t,run,'p2');
  const spectator=await connect(t,run,'spectator');
  assert.equal((await spectator.send(request(spectator,'start'))).error,'FORBIDDEN');
  const start=request(p1,'start');
  const ack=await p1.send(start);
  assert.equal(ack.accepted,true);
  await p2.until(x=>x.view.phase==='playing');
  assert.deepEqual(await p1.send(start),ack);
  assert.equal((await p1.send({...start,type:'buzz'})).error,'COMMAND_CONFLICT');
  assert.equal((await p1.send({...request(p1,'buzz'),epoch:'0'})).error,'STALE_EPOCH');
  assert.equal((await p1.send({...request(p1,'buzz'),turnOrTick:'0'})).error,'STALE_TURN');
  const attempts=[p1,p2].map(p=>request(p,'buzz'));
  const race=await Promise.all([p1,p2].map((p,i)=>p.send(attempts[i])));
  assert.equal(race.filter(r=>r.accepted).length,1);
  const first=race[0].accepted?p1:p2;
  const second=first===p1?p2:p1;
  await first.until(x=>x.view.holder===x.seat);
  const solve=v=>v.choices.indexOf(v.question.split(' ').filter(x=>/^\d+$/.test(x)).map(Number).reduce((a,b)=>a+b));
  const wrong=(solve(first.current.view)+1)%4;
  const wrongAck=await first.send(request(first,'answer',{choice:wrong}));
  assert.ok(wrongAck.accepted);
  for (const p of [first,second,spectator]) await p.until(x=>x.seq===wrongAck.seq);
  const refused=first===p1?1:0;
  assert.deepEqual(await second.send(attempts[refused]),race[refused]);
  assert.equal(first.current.view.lastChoice,wrong);
  assert.notEqual(second.current.view.lastChoice,wrong);
  assert.ok(!Object.hasOwn(spectator.current.view,'lastChoice'));
  await new Promise(resolve=>setTimeout(resolve,125));
  const rejoined=await connect(t,run,'p1');
  assert.equal(rejoined.current.seq,wrongAck.seq);
  assert.ok(rejoined.current.serverNowMs-rejoined.current.view.nowMs>=100,'a reconnect must not restart the clock');
  assert.deepEqual(await rejoined.send(start),ack);
  for (let n=1;n<=5;n++) {
    const buzz=await rejoined.send(request(rejoined,'buzz'));
    assert.ok(buzz.accepted,JSON.stringify(buzz));
    await rejoined.until(x=>x.seq===buzz.seq);
    const cmd=request(rejoined,'answer',{choice:solve(rejoined.current.view)});
    const receipt=await rejoined.send(cmd);
    assert.ok(receipt.accepted);
    assert.deepEqual(await rejoined.send(cmd),receipt);
    await spectator.until(x=>x.seq===receipt.seq);
    assert.equal(spectator.current.view.scores.p1,n);
  }
  assert.equal(spectator.current.view.winner,'p1');
  for(const p of [p1,p2,rejoined,spectator]) {
    for(const frame of p.frames) assert.doesNotMatch(JSON.stringify(frame),/"(?:lastChoices|answerKey|seed|botReadyMs|state|ticket)"/);
  }
  const [file]=await readdir(folder);
  assert.equal(JSON.parse(execFileSync(binary,['replay',join(folder,file)])).winner,'p1');
});
