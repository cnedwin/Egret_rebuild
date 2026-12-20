// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alerts, mailTransport } from '../deploy/console/mail.mjs';
import { monitor, snapshot } from '../deploy/console/monitor.mjs';

function sample() {
  return {
    version:1, activeRooms:1, connections:3, availableRooms:7, estimatedRooms:4,
    desiredNodes:1, maxNodes:4, auto:true, privateView:'sensitive',
    nodes:[{nodeId:'demo', activeRooms:1, playerSeats:2, queuedMessages:0, rulesQueued:0,
      ruleProcesses:{private:1,shared:2}, port:9876, credential:'sensitive'}],
    hostGuard:{canGrow:true,host:{ageMs:100,cpu:10,memory:30,freeMiB:8192},
      policy:{revision:3,cpu:80,memory:85,minFreeMiB:512,automatic:true}}
  };
}

test('console distinguishes missing counters, unavailable services, quotas and host pressure',()=>{
  const raw=sample(), value=snapshot(raw);
  assert.equal(value.mesh,null);
  raw.mesh={hostId:'east',routerConnections:5,hosts:[{hostId:'east',processes:1,activeRooms:2,
    reservedRooms:1,estimatedRooms:3,online:true,endpoint:'sensitive',boot:'sensitive'}]};
  const cluster=snapshot(raw);
  assert.equal(cluster.capacity.routerConnections,5);
  assert.deepEqual(cluster.mesh,[{id:'east',local:true,online:true,draining:false,
    processes:1,active:2,pending:1,free:3}]);
  assert.ok(!JSON.stringify(cluster).includes('sensitive'));
  assert.equal(value.status,'ok');
  assert.equal(value.nodes[0].ruleProcesses,3);
  assert.equal(value.capacity.availableRooms,4);
  assert.equal(value.capacity.players,2);
  assert.ok(!JSON.stringify(value).includes('sensitive'));
  assert.equal(snapshot({...raw,routeCapacity:{remaining:0}}).status,'limited');
  assert.equal(snapshot({...raw,reason:'unavailable'}).status,'unavailable');
  raw.nodes[0].layoutCapacity={remaining:0};
  assert.equal(snapshot(raw).status,'limited');
  raw.hostGuard.blocked='cpu';
  assert.equal(snapshot(raw).status,'pressure');
  raw.hostGuard.host.ageMs=6001;
  assert.equal(snapshot(raw).status,'warming');
  delete raw.hostGuard;
  delete raw.nodes[0].playerSeats;
  assert.equal(snapshot(raw).capacity.players,null);
  assert.throws(()=>snapshot({version:1}));
});

test('operator changes are serialized, revision checked and refused when stale',async()=>{
  const data=sample(),writes=[];
  let offline=false;
  const pane=monitor(async(path,b)=>{
    if(offline)throw Error('sensitive');
    if(path==='capacity')return data;
    writes.push({path,b});
    if(path==='host-policy'){
      data.hostGuard.policy={...b,revision:b.revision+1};
      data.auto=b.automatic;
    }
  },async()=>{});
  await pane.refresh();
  const config=pane.view().config;
  assert.equal(await pane.change('config',{...config,memory:99}),'invalid_policy');
  const saving=pane.change('config',{...config,automatic:false,mail:true});
  assert.equal(await pane.change('config',config),'busy');
  assert.equal(await saving,null);
  assert.equal(writes[0].b.revision,3);
  assert.equal(await pane.change('config',config),'refresh_required');
  data.hostGuard.canGrow=false;
  const {revision}=pane.view().config;
  assert.equal(await pane.change('scale',{revision,nodes:2}),'growth_deferred');
  offline=true;
  assert.equal(await pane.change('scale',{revision,nodes:2}),'refresh_required');
  assert.equal(await pane.change('mail',{revision:pane.view().config.revision,mail:false}),null);
  assert.equal(pane.view().config.mail,false);
  for(let i=0;i<125;i++)await pane.refresh();
  assert.equal(pane.view().history.length,120);
  assert.equal(pane.view().history.at(-1).rooms,null);
  assert.ok(!JSON.stringify(pane.view()).includes('sensitive'));
  assert.equal(writes.length,1);
});

test('sustained alerts deduplicate, escalate and retry without losing a subsequent outage',async()=>{
  const sent=[];
  const alarm=alerts(async(id,kind)=>{
    sent.push({id,kind});
    if(sent.length===1||sent.length===4)throw Error('offline');
  },()=>{});
  for (const [time,code] of [[0,'limited'],[29,'limited'],[30,'limited'],[89,'limited'],
    [90,'limited'],[200,'limited'],[203,'unavailable'],[233,'unavailable'],[234,'ok'],
    [264,'ok'],[270,'unavailable'],[300,'unavailable'],[303,'ok'],[333,'ok'],[444,'ok']])
    await alarm.observe(time*1000,code);
  assert.deepEqual(sent.map(m=>m.kind),['limited','limited','unavailable','recovered','unavailable','recovered']);
  assert.equal(sent[0].id,sent[1].id);
  assert.notEqual(sent[2].id,sent[4].id);
  alarm.reset();
  await alarm.observe(456000,'limited');
  alarm.reset();
  await alarm.observe(500000,'limited');
  assert.equal(sent.length,6);
});

test('mail uses a fixed destination, fixed provider and bounded condition vocabulary',async()=>{
  const env={EGS_MAIL_FROM:'a@example.invalid',EGS_MAIL_TO:'b@example.invalid',RESEND_API_KEY:'test-only'};
  assert.equal(mailTransport({}),null);
  assert.throws(()=>mailTransport({...env,EGS_MAIL_TO:'a@example.invalid,b@example.invalid'}));
  assert.throws(()=>mailTransport({...env,EGS_ADMIN_KEY:env.RESEND_API_KEY}));
  let requests=0;
  const send=mailTransport(env,async(url,init)=>{
    requests++;
    assert.equal(url,'https://api.resend.com/emails');
    assert.equal(init.redirect,'error');
    assert.deepEqual(JSON.parse(init.body).to,[env.EGS_MAIL_TO]);
    assert.equal(init.headers['idempotency-key'],'event');
    return new Response(null,{status:200});
  });
  await assert.rejects(send('event','arbitrary'));
  await send('event','test');
  assert.equal(requests,1);
});
