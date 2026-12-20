// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {snapshot, monitor} from '../deploy/console/monitor.mjs';
import {mailTransport} from '../deploy/console/mail.mjs';
import {serve} from '../deploy/console/serve.mjs';

function host(hostId, fields = {}) {
  return {
    hostId,online:true,ageMs:40,draining:false,reachable:true,warming:false,
    processes:2,activeRooms:6,reservedRooms:1,estimatedRooms:3,outstandingBookings:2,
    nodesAgeMs:80,guardAgeMs:90,activeLeases:6,routeRemaining:100,
    connections:16,routerConnections:19,players:13,ruleProcesses:5,queuedMessages:3,
    rulesQueued:0,ruleFailures:4,cpu:50,memory:60,freeMiB:700,maxNodes:3,
    pressure:false,canGrow:true,build:'a'.repeat(64),version:'0.8.0',
    endpoint:'sensitive',boot:'sensitive',privateView:{key:'sensitive'},...fields
  };
}

function report(...hosts) {
  return {
    version:1,activeRooms:6,connections:16,estimatedRooms:3,availableConnections:9,
    desiredNodes:2,maxNodes:3,auto:false,
    nodes:[{nodeId:'n',ready:true,queuedMessages:0,rulesQueued:0,playerSeats:13}],
    mesh:{hostId:'east',draining:false,drainRevision:7,routerConnections:19,truncated:false,
      secret:'sensitive',hosts:hosts.length ? hosts : [host('east'),host('west')]}
  };
}

function switchHost(raw, draining) {
  raw.mesh.draining = raw.mesh.hosts[0].draining = draining;
  raw.mesh.drainRevision++;
}

test('console separates local and mesh counts, trusts only projected values and net estimates', () => {
  const raw = report();
  const result = snapshot(raw);
  assert.equal(result.capacity.players,13);
  assert.equal(result.capacity.routerConnections,19);
  assert.equal(result.capacity.outstandingBookings,2);
  const group = result.cluster;
  assert.equal(group.players,26);
  assert.equal(group.connections,32);
  assert.equal(group.routerConnections,38);
  assert.equal(group.processes,4);
  assert.equal(group.ruleProcesses,10);
  assert.equal(group.reservedRooms,2);
  assert.equal(group.outstandingBookings,4);
  assert.equal(group.estimatedRooms,6);
  assert.equal(group.canDrain,true);
  assert.equal(group.status,'ok');
  assert.equal(result.mesh[0].local,true);
  assert.equal(result.mesh[1].state,'online');
  assert.equal(result.mesh[1].free,3);
  assert.equal(result.mesh[1].build,'a'.repeat(64));
  assert.equal(result.mesh[1].version,'0.8.0');
  assert.equal(result.mesh[1].freeMiB,700);
  assert.ok(!JSON.stringify(result).includes('sensitive'));

  Object.assign(raw.mesh.hosts[1], {players:null,build:'sensitive',version:'sensitive',
    ruleProcesses:-2,cpu:120,memory:'sensitive',rulesQueued:1,connections:2**53});
  const partial = snapshot(raw);
  for (const key of ['players','connections','ruleProcesses']) assert.equal(partial.cluster[key],null);
  for (const key of ['build','version','cpu','memory']) assert.equal(partial.mesh[1][key],null);
  assert.equal(partial.status,'ok');
  assert.equal(partial.cluster.status,'pressure');
  assert.ok(!JSON.stringify(partial).includes('sensitive'));
  assert.throws(() => snapshot(report(host('east'),host('east'))));
  assert.throws(() => snapshot(report(host('http://not-a-host'))));
});

test('console excludes unproven placements and never synthesizes zero for expired samples', async () => {
  const raw = report(host('east'),host('down',{online:false}),host('old',{ageMs:6000}),
    host('link',{reachable:false}),host('first',{warming:true}),
    host('paused',{draining:true}),host('missing',{ageMs:null}));
  const {mesh,cluster} = snapshot(raw);
  assert.deepEqual(mesh.map(h=>h.state),
    ['online','expired','expired','unreachable','warming','draining','unknown']);
  assert.equal(cluster.estimatedRooms,3);
  assert.equal(cluster.eligibleHosts,1);
  assert.equal(cluster.activeRooms,null);
  assert.equal(cluster.expiredHosts,2);
  assert.equal(cluster.recommendHost,false);
  for (const h of mesh.slice(1)) assert.equal(h.free,null);
  for (const key of ['players','processes','active','pending','queuedMessages','cpu','canGrow','pressure'])
    assert.equal(mesh[2][key],null);

  const local = report(host('east',{ageMs:5999}));
  let clock = 1000;
  const pane = monitor(async()=>local,null,()=>clock);
  await pane.refresh();
  assert.equal(pane.view().cluster.canDrain,true);
  clock++;
  assert.equal(pane.view().cluster.canDrain,false);
  assert.equal(pane.view().cluster.estimatedRooms,null);
  assert.equal(pane.view().mesh[0].active,null);
  const legacy = report({hostId:'east',online:true,processes:1,activeRooms:0,reservedRooms:0,estimatedRooms:3});
  delete legacy.mesh.drainRevision;
  assert.equal(snapshot(legacy).cluster,null);
  assert.equal(snapshot(legacy).mesh[0].active,0);
  delete legacy.mesh;
  assert.equal(snapshot(legacy).mesh,null);
  assert.equal(snapshot(legacy).cluster,null);
});

function fullHost(id, fields = {}) {
  return host(id,{processes:3,estimatedRooms:0,canGrow:false,reservedRooms:0,
    outstandingBookings:0,...fields});
}

function fullReport(...hosts) {
  const raw = report(...hosts);
  raw.estimatedRooms = 0;
  raw.desiredNodes = 3;
  raw.nodes = ['a','b','c'].map(nodeId=>({...raw.nodes[0],nodeId,playerSeats:4}));
  return raw;
}

test('console recommends a physical host only for complete, stable capacity at the process ceiling', () => {
  const raw = fullReport(fullHost('east'),fullHost('west'));
  assert.equal(snapshot(raw).cluster.recommendHost,true);
  for (const change of [
    {estimatedRooms:1},{reservedRooms:1},{routeCapacity:{remaining:0}},{reason:'unavailable'},
    {desiredNodes:4},{maxNodes:4},{hostGuard:{blocked:'cpu',host:{ageMs:10}}},
    {nodes:[{ready:false},...raw.nodes.slice(1)]},{nodes:[{rulesQueued:1},...raw.nodes.slice(1)]}
  ]) assert.equal(snapshot({...raw,...change}).cluster.recommendHost,false,JSON.stringify(change));
  for (const change of [
    {estimatedRooms:1},{estimatedRooms:null},{canGrow:true},{canGrow:null},
    {processes:2},{processes:4},{maxNodes:null},{processes:0},{reachable:false},
    {online:false},{warming:true},{draining:true},{routeRemaining:0},{routeRemaining:null},
    {outstandingBookings:1},{outstandingBookings:null},{reservedRooms:1},{reservedRooms:null},
    {activeRooms:0,activeLeases:0},{activeLeases:7},{activeLeases:null},{activeRooms:null},
    {pressure:true},{pressure:null},{queuedMessages:32},{rulesQueued:1},{ruleFailures:null},
    {players:null},{connections:null},{routerConnections:null},{ruleProcesses:null},
    {cpu:100},{memory:100},{freeMiB:0},{cpu:null},{memory:null},{freeMiB:null},
    {guardAgeMs:6000},{nodesAgeMs:6000},{guardAgeMs:null},{nodesAgeMs:null}
  ]) {
    raw.mesh.hosts[1] = fullHost('west',change);
    assert.equal(snapshot(raw).cluster.recommendHost,false,JSON.stringify(change));
  }
  raw.mesh.hosts[1] = host('west',{draining:true});
  switchHost(raw,true);
  assert.equal(snapshot(raw).cluster.status,'draining');
  assert.equal(snapshot(raw).cluster.estimatedRooms,null);
});

test('console tracks PG leases through the booking-to-heartbeat gap and preserves older rows', () => {
  const raw = report(host('east',{activeRooms:0,activeLeases:1,reservedRooms:0,outstandingBookings:0}),
    host('west',{activeRooms:2,activeLeases:2,routeRemaining:0}));
  const {mesh,cluster,capacity} = snapshot(raw);
  assert.equal(capacity.activeLeases,1);
  assert.equal(mesh[0].active,0);
  assert.equal(mesh[0].activeLeases,1);
  assert.equal(cluster.activeLeases,3);
  assert.equal(cluster.activeRooms,2);
  assert.equal(mesh[1].routeRemaining,0);
  assert.equal(mesh[1].free,0);
  assert.equal(cluster.estimatedRooms,3);
  const legacy = fullHost('west');
  for (const key of ['activeLeases','routeRemaining','nodesAgeMs','guardAgeMs']) delete legacy[key];
  const older = fullReport(fullHost('east'),legacy);
  delete older.mesh.truncated;
  const mixed = snapshot(older);
  assert.equal(mixed.mesh[1].players,13);
  assert.equal(mixed.mesh[1].cpu,50);
  assert.equal(mixed.mesh[1].activeLeases,null);
  assert.equal(mixed.mesh[1].routeRemaining,null);
  assert.equal(mixed.cluster.activeLeases,null);
  assert.equal(mixed.cluster.truncated,false);
  assert.equal(mixed.cluster.recommendHost,false);
  assert.equal(mixed.cluster.canDrain,true);
});

test('console preserves boot-matched local PG totals and never borrows a previous boot', async () => {
  const raw = fullReport(fullHost('east'),fullHost('west'));
  let clock = 0;
  const pane = monitor(async()=>raw,null,()=>clock);
  Object.assign(raw.mesh,{activeLeases:null,outstandingBookings:null});
  await pane.refresh();
  clock++;
  assert.equal(pane.view().capacity.activeLeases,null);
  assert.equal(pane.view().capacity.outstandingBookings,null);
  assert.equal(pane.view().cluster.recommendHost,false);
  Object.assign(raw.mesh,{activeLeases:6,outstandingBookings:1});
  assert.equal(snapshot(raw).cluster.recommendHost,false);
  raw.mesh.hosts.shift();
  raw.mesh.truncated = true;
  await pane.refresh();
  clock++;
  assert.equal(pane.view().capacity.activeLeases,6);
  assert.equal(pane.view().capacity.outstandingBookings,1);
  assert.equal(pane.view().cluster.activeLeases,null);
  assert.equal(pane.view().cluster.canDrain,true);
  clock+=5999;
  assert.equal(pane.view().capacity.activeLeases,null);
  assert.equal(pane.view().capacity.outstandingBookings,null);
});

test('console ages child and guard readings independently during RPC and between polls', async () => {
  let clock = 1000;
  const raw = fullReport(fullHost('east',{ageMs:300,nodesAgeMs:5900,guardAgeMs:400}),
    fullHost('west',{ageMs:200,nodesAgeMs:350,guardAgeMs:5900}));
  raw.hostGuard = {canGrow:true,host:{ageMs:5900,cpu:50,memory:30,freeMiB:400}};
  let delay = 99;
  const pane = monitor(async()=>{clock+=delay;return raw;},null,()=>clock);
  await pane.refresh();
  const initial = pane.view();
  assert.equal(initial.ageMs,99);
  assert.equal(initial.mesh[0].ageMs,399);
  assert.equal(initial.mesh[0].nodesAgeMs,5999);
  assert.equal(initial.mesh[1].guardAgeMs,5999);
  assert.equal(initial.cluster.recommendHost,true);
  assert.equal(initial.host.cpu,50);
  clock++;
  function expired(view) {
    const [east,west] = view.mesh;
    assert.equal(east.nodesAgeMs,6000);
    assert.equal(west.guardAgeMs,6000);
    for (const key of ['active','free','players','connections','ruleProcesses','queuedMessages',
      'rulesQueued','ruleFailures','pressure']) assert.equal(east[key],null,key);
    for (const key of ['cpu','memory','freeMiB','canGrow','pressure']) assert.equal(west[key],null,key);
    assert.equal(east.cpu,50);
    assert.equal(west.active,6);
    assert.equal(east.routerConnections,19);
    assert.equal(view.cluster.activeLeases,12);
    assert.equal(view.cluster.activeRooms,null);
    assert.equal(view.cluster.estimatedRooms,null);
    assert.equal(view.cluster.recommendHost,false);
    assert.equal(view.cluster.canDrain,true);
    assert.equal(view.measured,false);
    assert.equal(view.host,null);
  }
  expired(pane.view());
  // The round trip alone can invalidate samples before the first view.
  delay = 100;
  await pane.refresh();
  expired(pane.view());
  assert.equal(raw.mesh.hosts[0].nodesAgeMs,5900);
  assert.equal(raw.mesh.hosts[1].guardAgeMs,5900);
  clock+=5900;
  assert.equal(pane.view().cluster.activeLeases,null);
  assert.equal(pane.view().cluster.canDrain,false);
});

test('console suppresses all truncated totals while keeping CAS local and usable', async () => {
  const raw = fullReport(fullHost('east'),fullHost('west'));
  raw.mesh.truncated = true;
  assert.doesNotMatch(snapshot(raw).reason,/add capacity|新增物理/);
  const writes = [];
  const pane = monitor(async (path,body)=>{
    if(path==='capacity') return raw;
    writes.push(body);
    switchHost(raw,body.draining);
  },null,()=>123);
  await pane.refresh();
  const {mesh,cluster} = pane.view();
  assert.equal(cluster.truncated,true);
  assert.equal(cluster.recommendHost,false);
  assert.equal(cluster.canDrain,true);
  assert.match(cluster.reason,/truncated|partial/i);
  for (const key of ['hostCount','onlineHosts','eligibleHosts','expiredHosts','unreachableHosts',
    'warmingHosts','drainingHosts','activeRooms','activeLeases','reservedRooms','estimatedRooms',
    'players','connections','routerConnections','outstandingBookings','ruleProcesses','processes',
    'queuedMessages','rulesQueued','ruleFailures']) assert.equal(cluster[key],null,key);
  assert.equal(mesh[0].activeLeases,6);
  const request = {hostId:'east',revision:7,draining:true};
  assert.equal(await pane.change('host-drain',{...request,hostId:'west'}),'refresh_required');
  assert.equal(await pane.change('host-drain',request),null);
  assert.deepEqual(writes,[request]);
  const large = report(...Array.from({length:257},(_,i)=>fullHost('host'+i)));
  large.mesh.hosts[256] = fullHost('east');
  const capped = snapshot(large);
  assert.equal(capped.mesh.length,256);
  assert.equal(capped.cluster.truncated,true);
  assert.equal(capped.cluster.canDrain,true);
  assert.equal(capped.cluster.hostCount,null);
  assert.equal(capped.cluster.recommendHost,false);
});

test('operator drain pins the local host and revision across refresh, races and uncertain delivery', async () => {
  const raw = report(), writes = [];
  let conflict = false, ignore = false;
  const rpc = async (path,body) => {
    if (path==='capacity') return raw;
    assert.equal(path,'host-drain');
    writes.push(body);
    if (conflict) throw Object.assign(Error('sensitive'),{status:409});
    if (!ignore) switchHost(raw,body.draining);
    return {draining:body.draining,secret:'sensitive'};
  };
  const pane = monitor(rpc,null);
  await pane.refresh();
  const revision = pane.view().config.revision;
  const request = {hostId:'east',revision:7,draining:true};
  const change = body=>pane.change('host-drain',body);
  assert.equal(await change({...request,hostId:'west'}),'refresh_required');
  assert.equal(await change({...request,revision}),'refresh_required');
  assert.equal(await change({...request,draining:1}),'invalid_drain');
  assert.equal(await change({...request,key:'sensitive'}),'invalid_drain');
  assert.equal(writes.length,0);
  const first = change(request);
  assert.equal(await change(request),'busy');
  assert.equal(await first,null);
  assert.equal(await change(request),'refresh_required');
  assert.equal(pane.view().cluster.draining,true);
  assert.equal(pane.view().config.revision,revision);
  const resume = {...request,revision:8,draining:false};
  conflict = true;
  assert.equal(await change(resume),'refresh_required');
  conflict = false;
  ignore = true;
  assert.equal(await change(resume),'operation_failed');
  ignore = false;
  assert.equal(await change(resume),null);
  assert.deepEqual(writes,[request,resume,resume,resume]);
  assert.equal(pane.view().cluster.draining,false);
  assert.ok(!JSON.stringify(pane.view()).includes('sensitive'));
  delete raw.mesh.drainRevision;
  assert.equal(await change({...request,revision:9}),'refresh_required');
  assert.equal(writes.length,4);
});

test('sustained cluster alerts debounce, retry once per key, escalate and require healthy recovery', async () => {
  let now = 0;
  const raw = report(), sent = [];
  const peer = raw.mesh.hosts[1];
  const pane = monitor(async()=>raw,async (id,code)=>{
    sent.push({id,code});
    if (sent.length===1) throw Error('sensitive');
  },()=>now,true);
  async function sample(seconds) {
    now = seconds*1000;
    await pane.refresh();
    await setImmediate();
  }
  await sample(0);
  peer.draining = true;
  await sample(1);
  await sample(33);
  peer.draining = false;
  peer.reachable = false;
  await sample(34);
  await sample(63);
  assert.equal(sent.length,0);
  await sample(64);
  await sample(123);
  assert.equal(sent.length,1);
  await sample(124);
  assert.equal(sent[0].id,sent[1].id);
  raw.mesh.hosts[0].reachable = false;
  await sample(125);
  await sample(155);
  for (const h of raw.mesh.hosts) Object.assign(h,{draining:true,reachable:true});
  switchHost(raw,true);
  await sample(156);
  await sample(200);
  assert.deepEqual(sent.map(e=>e.code),['cluster_pressure','cluster_pressure','cluster_unavailable']);
  switchHost(raw,false);
  peer.draining = false;
  await sample(201);
  await sample(230);
  assert.equal(sent.length,3);
  await sample(231);
  await sample(300);
  assert.equal(sent.at(-1).code,'cluster_recovered');
  Object.assign(raw,fullReport(fullHost('east'),fullHost('west')));
  raw.mesh.truncated = true;
  await sample(301);
  raw.mesh.truncated = false;
  await sample(320);
  await sample(331);
  assert.deepEqual(sent.slice(4).map(e=>e.code),['limited']);
  await sample(350);
  assert.deepEqual(sent.slice(4).map(e=>e.code),['limited','cluster_add_host']);
  assert.ok(pane.view().events.some(e=>e.message.includes('Unreachable')));
  assert.ok(!JSON.stringify(pane.view()).includes('sensitive'));

  const submit = mailTransport({EGS_MAIL_FROM:'a@example.invalid',EGS_MAIL_TO:'b@example.invalid',
    RESEND_API_KEY:'test-only'},async (_url,init)=>{
      assert.ok(!/east|west|sensitive/.test(init.body));
      return new Response(null,{status:200});
    });
  for (const {id,code} of sent) await submit(id,code);
});

test('console loopback drain requires a session and same origin and never proxies a peer or its credentials', async t => {
  const raw = report(), requests = [];
  const admin = 'local-test-admin-'.repeat(3), password = 'test-password-'.repeat(3);
  const mock = createServer(async (req,res)=>{
    let text = '';
    for await (const part of req) text += part;
    res.setHeader('content-type','application/json');
    if (req.headers.authorization !== 'Bearer '+admin) {
      res.writeHead(401);
      return res.end('{}');
    }
    if (req.method==='GET' && req.url==='/v1/admin/capacity') return res.end(JSON.stringify(raw));
    requests.push({path:req.url,method:req.method,body:JSON.parse(text)});
    switchHost(raw,requests.at(-1).body.draining);
    res.end(JSON.stringify({draining:raw.mesh.draining,other:'sensitive'}));
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(()=>{mock.close();mock.closeAllConnections();});
  const app = await serve({EGS_CONSOLE_PASSWORD:password,EGS_ADMIN_KEY:admin,
    EGS_FLEET_PORT:String(mock.address().port),EGS_CONSOLE_PORT:'0'});
  t.after(()=>app.close());
  const headers = {origin:app.url,'content-type':'application/json','x-egs-console':'1'};
  const post = (path,body,overrides={})=>fetch(app.url+'/api/'+path,{
    method:'POST',headers:{...headers,...overrides},body:JSON.stringify(body)
  });
  const payload = {hostId:'east',revision:7,draining:true};
  const change = (body,extra)=>post('host-drain',body,extra);
  assert.equal((await change(payload)).status,401);
  const {token} = await (await post('login',{password})).json();
  headers.authorization = 'Bearer '+token;
  assert.equal((await change(payload,{origin:'https://example.invalid'})).status,403);
  assert.equal((await change(payload,{'x-egs-console':'0'})).status,403);
  assert.equal((await change({...payload,hostId:'west'})).status,409);
  assert.equal((await change({...payload,url:'https://example.invalid'})).status,409);
  assert.equal(requests.length,0);
  const reply = await change(payload);
  assert.equal(reply.status,200);
  assert.deepEqual(await reply.json(),{});
  assert.deepEqual(requests,[{path:'/v1/admin/host-drain',method:'POST',body:payload}]);
  const text = await (await fetch(app.url+'/api/overview',{headers})).text();
  for (const secret of [admin,password,token,'sensitive']) assert.ok(!text.includes(secret));
  assert.equal(JSON.parse(text).cluster.draining,true);
  await post('logout',{});
  assert.equal((await change({...payload,draining:false,revision:8})).status,401);
});

test('operator waits for the local switch and heartbeat to agree and rejects a stale snapshot', async () => {
  const raw = report();
  raw.mesh.draining = true;
  const writes = [];
  const pane = monitor(async (path,body)=>{
    if (path==='capacity') return raw;
    writes.push({path,body});
  },null);
  await pane.refresh();
  const {cluster,mesh} = pane.view();
  assert.equal(cluster.canDrain,false);
  assert.equal(mesh[0].state,'unknown');
  assert.equal(mesh[0].free,null);
  assert.equal(cluster.estimatedRooms,3);
  const resume = {hostId:'east',revision:7,draining:false};
  assert.equal(await pane.change('host-drain',resume),'refresh_required');
  raw.mesh.hosts[0].draining = true;
  raw.mesh.hosts[0].ageMs = 6000;
  assert.equal(await pane.change('host-drain',resume),'refresh_required');
  assert.equal(pane.view().capacity.outstandingBookings,null);
  assert.equal(writes.length,0);
});

test('console disabling mail invalidates a queued cluster incident without parallel delivery', async () => {
  const raw = report(), sent = [];
  raw.nodes[0].rulesQueued = raw.mesh.hosts[1].rulesQueued = 1;
  let now = 0;
  const blocked = Promise.withResolvers();
  const pane = monitor(async()=>raw,async (_id,code)=>{
    sent.push(code);
    await blocked.promise;
  },()=>now,true);
  await pane.refresh();
  now = 30000;
  await pane.refresh();
  await setImmediate();
  assert.deepEqual(sent,['pressure']);
  for (const mail of [false,true]) {
    assert.equal(await pane.change('mail',{revision:pane.view().config.revision,mail}),null);
  }
  blocked.resolve();
  await setImmediate();
  assert.deepEqual(sent,['pressure']);
  assert.ok(!pane.view().events.some(e=>e.message.includes('cluster_pressure')));
});
