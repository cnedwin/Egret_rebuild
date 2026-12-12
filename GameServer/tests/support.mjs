// SPDX-License-Identifier: Apache-2.0
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
export const binary=process.env.EGS_BIN || fileURLToPath(new URL('../../work/cargo-target/debug/egs'+(process.platform==='win32'?'.exe':''),import.meta.url));

export async function startService(t, game = 'buzzer', secret = randomBytes(32).toString('hex'), env = {}, args = []) {
  const admin = randomBytes(32).toString('hex');
  const child = spawn(binary, ['serve', '--port', '0', '--game', game, ...args], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env, EGS_SECRET: secret, EGS_ADMIN_KEY: admin },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  const exit = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exit;
  });
  const [line] = await Promise.race([once(createInterface({ input: child.stdout }), 'line'),
    exit.then(() => { throw new Error('EGS failed to start'); })]);
  assert.ok(!/grant|secret|ticket|admin/i.test(line), 'Unexpected credential field on startup');
  return { url: 'http://127.0.0.1:' + JSON.parse(line).port, game, admin, child, exit };
}

export async function server(t,args=[],env={}) {
  const child=spawn(binary,['dev','--port','0',...args],{stdio:['ignore','pipe','inherit'],
    env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,...env}});
  const exit=once(child,'exit');
  t.after(async()=>{if (child.exitCode===null && !child.signalCode) child.kill(); await exit;});
  const stream=createInterface({input:child.stdout});
  const text=await Promise.race([once(stream,'line').then(([s])=>s),exit.then(()=>{throw Error('No EGS startup message')})]);
  const result=JSON.parse(text);
  return {...result,child,exit,url:'http://127.0.0.1:'+result.port};
}
export function request(p,type,payload={}) {
  const {roomId,matchId,epoch,view}=p.current;
  return {version:1,roomId,matchId,commandId:randomUUID(),epoch,turnOrTick:String(view.round??view.tick),type,payload};
}
export async function connect(t,run,seat,extra={}) {
  const ws=new WebSocket(run.url.replace('http','ws')+'/v1/socket');
  t.after(()=>ws.close());
  const frames=[];
  const client={ws,frames,async until(predicate) {
    for(let n=0;n<500;n++) {
      if(client.current && predicate(client.current))return client.current;
      await wait(10);
    }
    throw Error('View deadline '+JSON.stringify(client.current));
  },async send(message){
    const start=frames.length;
    ws.send(JSON.stringify(message));
    for(let n=0;n<400;n++){
      const reply=frames.slice(start).find(row=>row.type==='receipt'&&row.commandId===message.commandId);
      if(reply)return reply;
      await wait(10);
    }
    throw Error('No receipt for '+message.type);
  }};
  ws.onmessage=e=>{
    const row=JSON.parse(e.data);
    frames.push(row);
    if(row.type==='view'||row.type==='error')client.current=row;
  };
  await once(ws,'open');
  ws.send(JSON.stringify({version:1,type:'join',roomId:run.roomId,game:run.game,ticket:run.tickets[seat],...extra}));
  await client.until(()=>true);
  return client;
}
