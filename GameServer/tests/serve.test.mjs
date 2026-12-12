// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { binary, connect, request } from './support.mjs';

test('serve issues seat tickets only to the administrator and binds them to the room', {timeout:15000},async t=>{
  const key=randomBytes(32).toString('hex');
  const child=spawn(binary,['serve','--port','0'],{
    stdio:['ignore','pipe','inherit'],env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,
      EGS_ADMIN_KEY:key,EGS_SECRET:randomBytes(32).toString('hex')}
  });
  const exit=once(child,'exit');
  t.after(async()=>{child.kill();await exit;});
  const [line]=await once(createInterface({input:child.stdout}),'line');
  assert.doesNotMatch(line,/ticket|secret|admin/i);
  const url='http://127.0.0.1:'+JSON.parse(line).port;
  const issue=(roomId,credential=key)=>fetch(url+'/v1/rooms',{
    method:'POST',headers:{Authorization:'Bearer '+credential},body:JSON.stringify({roomId})
  });
  assert.equal((await issue('demo',key+'0')).status,401);
  assert.equal((await issue('../private')).status,400);
  assert.equal((await issue('z'.repeat(2048))).status,413);
  const response=await issue('demo');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const game={...await response.json(),url};
  const wrong=await connect(t,game,'p1',{roomId:'other'});
  assert.equal(wrong.current.error,'INVALID_TICKET');
  const forged=await connect(t,game,'p1',{seat:'p2'});
  assert.equal(forged.current.error,'INVALID_JOIN');
  const player=await connect(t,game,'p1');
  assert.equal((await player.send(request(player,'start'))).error,'NEED_PLAYERS');
  await connect(t,game,'p2');
  assert.ok((await player.send(request(player,'start'))).accepted);
});
