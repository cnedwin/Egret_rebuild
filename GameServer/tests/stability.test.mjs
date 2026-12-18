// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { once } from 'node:events';
import { binary, connect, request, server } from './support.mjs';
import { pathToFileURL } from 'node:url';

test('a private view that exceeds the wire budget cannot pass simulation or commit', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'egs-budget-'));
  t.after(() => rm(temp, {recursive:true, force:true}));
  const src = join(temp, 'sample');
  const run = (...args) => execFileSync(binary, args, {
    env: {PATH:process.env.PATH, SystemRoot:process.env.SystemRoot}, stdio:['ignore','pipe','pipe']
  });
  run('new', src, '--template', 'buzzer');
  const path = join(src, 'rules/buzzer.ts');
  const text = await readFile(path, 'utf8');
  const anchor = 'question: item.question, choices: item.choices,';
  assert.ok(text.includes(anchor));
  await writeFile(path, text.replace(anchor, anchor +
    '\n    ...(seat === "p1" && phase === "playing" ? { hints: "云".repeat(22000) } : {}),'));
  assert.throws(() => run('--project',src,'test'), /VIEW_TOO_LARGE/);
  assert.throws(() => run('--project',src,'build','--output',join(temp,'dist')), /VIEW_TOO_LARGE/);
  const game = await server(t,['--project',src]);
  const p = await connect(t,game,'p1');
  const b = await connect(t,game,'p2');
  const seq = p.current.seq;
  const cmd = request(p,'start');
  const r = await p.send(cmd);
  assert.equal(r.error,'VIEW_TOO_LARGE');
  assert.deepEqual(await p.send(cmd),r);
  const rejoin = await connect(t,game,'p1');
  for (const c of [b,rejoin]) {
    assert.equal(c.current.seq,seq);
    assert.equal(c.current.view.phase,'waiting');
  }
});

test('observe returns a single public view without touching a player session', async t=>{
  const game=await server(t);
  const p=await connect(t,game,'p1');
  const observation={type:'observe'};
  assert.equal((await connect(t,game,'p1',observation)).current.error,'FORBIDDEN');
  assert.equal((await connect(t,game,'spectator',{...observation,ticket:'bad'})).current.error,'INVALID_TICKET');
  const read=await connect(t,game,'spectator',observation);
  if(read.ws.readyState!==WebSocket.CLOSED) await once(read.ws,'close',{signal:AbortSignal.timeout(3000)});
  assert.equal(read.frames.length,1);
  assert.equal(read.current.seat,'spectator');
  assert.deepEqual(read.current.view.actions,[]);
  assert.equal(read.current.matchId,p.current.matchId);
  assert.equal(read.current.seq,p.current.seq);
  assert.equal(p.ws.readyState,WebSocket.OPEN);
  assert.equal(p.frames.length,1);
});

test('movement has a bounded connection window and cannot revive an older direction', async t => {
  const game = await server(t,['--game','dribble']);
  const a = await connect(t,game,'p1');
  const b = await connect(t,game,'p2');
  assert.ok((await a.send(request(a,'start'))).accepted);
  await b.until(f=>f.view.phase==='playing');
  assert.equal(a.current.inputWindow,32);
  const input = i => ({...request(a,'move',{x:0,y:i%2}),commandId:'~'+a.current.connectionId+'-'+i});
  const first = input(1);
  const original = await a.send(first);
  assert.ok(original.accepted);
  assert.deepEqual(await a.send(first),original);
  assert.equal((await a.send({...first,payload:{x:1,y:0}})).error,'COMMAND_CONFLICT');
  const skipped = input(2);
  for(let i=3;i<=36;i++) assert.ok((await a.send(input(i))).accepted);
  assert.equal((await a.send(first)).error,'STALE_INPUT');
  assert.equal((await a.send(skipped)).error,'STALE_INPUT');
  assert.equal((await b.send(first)).error,'STALE_INPUT');
  const inFlight = input(37);
  const newer=await connect(t,game,'p1');
  assert.equal((await newer.send(inFlight)).error,'STALE_INPUT');
  const ordinary = request(newer,'move',{x:0,y:0});
  assert.ok((await newer.send(ordinary)).accepted);
  const again=await connect(t,game,'p1');
  assert.ok((await again.send(ordinary)).accepted);
});

test('SDK direction input remains playable past the old room limit and survives reconnect', {timeout:60000}, async t=>{
  // An extracted kit has no workspace packages. Exercise the same public
  // client and bundled engine that a newly authored game will load.
  const temp=await mkdtemp(join(tmpdir(),'egs-direction-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const project=join(temp,'game');
  execFileSync(binary,['new',project,'--template','dribble'],{stdio:'pipe'});
  const {createGameClient}=await import(pathToFileURL(join(project,'client/index.mjs')).href);
  const game = await server(t,['--project',project]);
  const client = createGameClient({url:game.url.replace('http','ws')+'/v1/socket'});
  t.after(()=>client.dispose());
  const args = {roomId:game.roomId,game:'dribble'};
  const p = await client.joinRoom({...args,ticket:game.tickets.p1});
  await client.joinRoom({...args,ticket:game.tickets.p2});
  assert.ok((await p.sendCommand('start')).accepted);
  for (let i=0;i<4100;i++) {
    const r = await p.setDirection(0,i%2?-1:1);
    assert.ok(r.accepted);
    assert.match(r.commandId,/^~/);
  }
  assert.ok((await p.setDirection(0,0)).accepted);
  const was = p.snapshot.connectionId;
  p.pause();
  await p.resume();
  assert.notEqual(p.snapshot.connectionId,was);
  assert.ok((await p.setDirection(0,0)).accepted);
});

test('a rule that throws on a player command refuses it durably and the room keeps playing', {timeout:60000}, async t=>{
  const temp=await mkdtemp(join(tmpdir(),'egs-rules-fault-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const project=join(temp,'game');
  execFileSync(binary,['new',project,'--template','buzzer'],{stdio:'pipe'});
  const rules=join(project,'rules/index.ts');
  const anchor='  if (game === "quest") return evaluateQuest(state, request.input, ctx);\n';
  const source=await readFile(rules,'utf8');
  assert.equal(source.split(anchor).length,2);
  await writeFile(rules,source.replace(anchor,anchor+
    '  if (isRecord(request.input) && request.input.type === "buzz" && request.input.seat === "p2") throw new Error("rule defect");\n'));
  const game=await server(t,['--project',project]);
  const p1=await connect(t,game,'p1'), p2=await connect(t,game,'p2');
  assert.ok((await p1.send(request(p1,'start'))).accepted);
  await p2.until(view=>view.view.phase==='playing');
  const buzz=request(p2,'buzz');
  const refused=await p2.send(buzz);
  assert.equal(refused.accepted,false);
  assert.equal(refused.error,'RULES_FAILED');
  // A retry with the same ID receives the recorded receipt.
  assert.deepEqual(await p2.send(buzz),refused);
  assert.ok((await p1.send(request(p1,'buzz'))).accepted);
  for (const player of [p1,p2]) assert.equal(player.current.type,'view');
});

test('replacement starts neutral even if the old socket never sent a stop', async t=>{
  const game=await server(t,['--game','dribble']);
  const player=await connect(t,game,'p1');
  await connect(t,game,'p2');
  assert.ok((await player.send(request(player,'start'))).accepted);
  const move = {...request(player,'move',{x:0,y:1}),commandId:'~'+player.current.connectionId+'-1'};
  assert.ok((await player.send(move)).accepted);
  const replacement=await connect(t,game,'p1');
  const initial=replacement.current.view;
  const next=await replacement.until(f=>f.view.tick>=initial.tick+6);
  assert.deepEqual(next.view.ball,initial.ball);
  assert.equal((await replacement.send(move)).error,'STALE_INPUT');
  assert.equal(player.current.error,'SESSION_REPLACED');
});
