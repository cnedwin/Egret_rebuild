// SPDX-License-Identifier: Apache-2.0
// Run only against the three local deployment ports with an ephemeral admin key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connect,request } from './support.mjs';

test('container gateways agree on one room and one accepted buzz', {timeout:20000},async t=>{
  const urls=[8787,8788,8789].map(port=>'http://127.0.0.1:'+port);
  const health=await Promise.all(urls.map(async url=>(await fetch(url+'/healthz')).json()));
  assert.deepEqual(health.map(x=>x.nodeId),['node1','node2','node3']);
  assert.equal(new Set(health.map(x=>x.buildHash)).size,1);
  const response=await fetch(urls[0]+'/v1/rooms',{method:'POST',
    headers:{Authorization:'Bearer '+process.env.EGS_ADMIN_KEY},
    body:JSON.stringify({roomId:randomUUID()})});
  assert.ok(response.ok);
  const issued=await response.json();
  const first=await connect(t,{...issued,url:urls[0]},'p1');
  const second=await connect(t,{...issued,url:urls[1]},'p2');
  const observer=await connect(t,{...issued,url:urls[2]},'spectator');
  assert.ok((await first.send(request(first,'start'))).accepted);
  await second.until(x=>x.view.phase==='playing');
  const receipts=await Promise.all([first,second].map(p=>p.send(request(p,'buzz'))));
  assert.equal(receipts.filter(x=>x.accepted).length,1);
  const live=await observer.until(x=>x.view.holder!==null);
  assert.equal(live.view.holder,receipts[0].accepted?'p1':'p2');
  assert.deepEqual(live.view.actions,[]);
});
