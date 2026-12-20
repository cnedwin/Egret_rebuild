// SPDX-License-Identifier: Apache-2.0
// Only these aggregate fields may cross into the browser. Older nodes do not
// identify players or child counts. Null and zero have different meanings.
import {alerts} from './mail.mjs';

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
const heartbeatMs = 6000;
const flag = value => typeof value === 'boolean' ? value : null;
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) ? value : null;
const percentage = value => count(value) !== null && value <= 100 ? value : null;
const semver = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const counters = ['players','connections','routerConnections','ruleProcesses',
  'queuedMessages','rulesQueued','ruleFailures','outstandingBookings'];
const metrics = [...counters,'processes','maxNodes','freeMiB','routeRemaining'];
const nodeMetrics = ['active','players','connections','ruleProcesses','queuedMessages',
  'rulesQueued','ruleFailures','free','pressure','canGrow'];
const guardMetrics = ['cpu','memory','freeMiB','canGrow','pressure'];
const advance = (age, elapsed) => count(age) === null ? null : count(age + elapsed);
const freshAge = age => count(age) !== null && age < heartbeatMs;

function total(rows, key) {
  if (!rows.length || rows.some(h => count(h[key]) === null)) return null;
  return count(rows.reduce((sum, h) => sum + h[key], 0));
}

// The database returns greatest(0, free - issued). Outstanding bookings
// include confirmed holds as well, and must not be subtracted a second time.
function hostRow(row, localId, elapsed) {
  const id = identifier(row?.hostId);
  if (!id) throw Error('Invalid mesh host');
  const host = {
    id, local:id === localId, online:flag(row.online), ageMs:count(row.ageMs),
    draining:flag(row.draining), reachable:flag(row.reachable), warming:flag(row.warming),
    pressure:flag(row.pressure), canGrow:flag(row.canGrow),
    active:count(row.activeRooms), pending:count(row.reservedRooms), free:count(row.estimatedRooms),
    activeLeases:count(row.activeLeases),
    cpu:percentage(row.cpu), memory:percentage(row.memory),
    build:typeof row.build === 'string' && /^[a-fA-F0-9]{64}$/.test(row.build) ? row.build : null,
    version:typeof row.version === 'string' && row.version.length <= 64 && semver.test(row.version)
      ? row.version : null
  };
  for (const key of metrics) host[key] = count(row[key]);
  // Old heartbeats have no separate sample clocks. Preserve their display
  // without treating them as evidence for buying more physical capacity.
  if (['nodesAgeMs','guardAgeMs','activeLeases','routeRemaining'].some(key => Object.hasOwn(row,key))) {
    host.nodesAgeMs = count(row.nodesAgeMs);
    host.guardAgeMs = count(row.guardAgeMs);
  }
  return ageHost(host, elapsed);
}

// A response can cross the heartbeat boundary between two console polls.
function ageHost(host, elapsed, reportAge = elapsed) {
  const ageMs = advance(host.ageMs, elapsed);
  const h = {...host, ageMs};
  // Lease counts come directly from the PG read, not the last heartbeat.
  // A booking can become a lease before the room appears in activeRooms.
  if (!freshAge(reportAge)) h.activeLeases = null;
  if (Object.hasOwn(host,'nodesAgeMs')) {
    // Both ages already include heartbeat time. Add only transport and cache time.
    h.nodesAgeMs = advance(host.nodesAgeMs,elapsed);
    h.guardAgeMs = advance(host.guardAgeMs,elapsed);
    if (!freshAge(h.nodesAgeMs)) {
      for (const key of nodeMetrics) h[key] = null;
    }
    if (!freshAge(h.guardAgeMs)) {
      for (const key of guardMetrics) h[key] = null;
    }
  }
  if (h.online === false || ageMs !== null && ageMs >= heartbeatMs) h.online = false;
  if (h.online !== true || ageMs === null) {
    h.state = h.online === false ? 'expired' : 'unknown';
    for (const key of [...metrics,'active','pending','free','cpu','memory','canGrow',
      'pressure','reachable','warming','draining']) h[key] = null;
    return h;
  }
  if (h.draining) h.state = 'draining';
  else if (h.reachable === false) h.state = 'unreachable';
  else if (h.warming) h.state = 'warming';
  else if (h.reachable && h.draining === false && h.warming === false) h.state = 'online';
  else h.state = 'unknown';
  if (h.state !== 'online') h.free = null;
  else if (h.routeRemaining === 0 && h.free !== null) h.free = 0;
  return h;
}

// A negative canGrow can also mean that a process is starting or a guard
// has stopped growth. Require real occupancy at the configured ceiling.
function atHostLimit(h) {
  return h.free === 0 && h.routeRemaining > 0 && h.pending === 0 && h.outstandingBookings === 0
    && h.active > 0 && h.activeLeases === h.active
    && h.processes > 0 && h.processes === h.maxNodes && h.canGrow === false
    && h.pressure === false && freshAge(h.nodesAgeMs) && freshAge(h.guardAgeMs)
    && counters.every(key => h[key] !== null) && h.players <= h.connections
    && h.cpu !== null && h.cpu < 100 && h.memory !== null && h.memory < 100 && h.freeMiB > 0;
}

function summarize(mesh, control, fleet, rising = false, reportAge = 0) {
  const {hostId, draining, drainRevision, truncated} = control;
  const local = mesh.find(h => h.local);
  const eligible = mesh.filter(h => h.state === 'online');
  const number = state => mesh.filter(h => h.state === state).length;
  const eligibleHosts = eligible.length, hostCount = mesh.length;
  const drainingHosts = number('draining'), expiredHosts = number('expired');
  const unreachableHosts = number('unreachable'), warmingHosts = number('warming');
  const onlineHosts = mesh.filter(h => h.online).length;
  const estimatedRooms = total(eligible, 'free');
  // The controller identity and CAS come from the local RPC. A truncated
  // host list may omit this machine, but a conflicting local row still vetoes it.
  const canDrain = !!(fleet && hostId && freshAge(reportAge) && draining !== null && drainRevision !== null
    && (local ? local.online && freshAge(local.ageMs) && local.draining === draining : truncated));
  const fault = !local || expiredHosts || unreachableHosts || eligible.some(h => h.processes === 0);
  const pressure = rising || eligible.some(h => h.pressure || h.queuedMessages >= 32 || h.rulesQueued > 0);
  // Repair lost peers, finish maintenance or grow existing hosts first.
  // A cached view may withdraw advice, but only a new read may enable it.
  const recommendHost = control.recommendHost && !truncated && !fault && !pressure && eligibleHosts === hostCount &&
    estimatedRooms === 0 && eligible.every(atHostLimit);
  let status = 'ok', reason = '';
  if (truncated) {
    status = expiredHosts || unreachableHosts || pressure ? 'pressure' : 'warming';
    reason = 'Partial host list. Cluster totals unavailable · 主机列表已截断，集群总数未知';
  } else if (fault) {
    status = eligible.some(h => h.processes > 0) ? 'pressure' : 'unavailable';
    reason = 'Check host heartbeats and peer links · 请检查主机心跳、进程和跨机连接';
  } else if (drainingHosts === hostCount) {
    status = 'draining';
    reason = 'All hosts draining · 全部主机主动排空，暂停新桌';
  } else if (recommendHost) {
    status = 'limited';
    reason = 'Add a physical host · 集群暂无空桌，现有主机无法扩容，建议新增物理机';
  } else if (pressure) {
    status = 'pressure';
    reason = 'Check host resources and rule queues · 请检查集群主机资源、规则队列与异常';
  } else if (warmingHosts || number('unknown') || estimatedRooms === null) {
    status = 'warming';
    reason = 'Waiting for host samples or probes · 等待集群采样或连通探测';
  } else if (estimatedRooms === 0) {
    status = 'limited';
    reason = 'Check reservations and growth limits · 请核对预订、排空状态和可扩进程数';
  }
  const totals = {hostCount,onlineHosts,eligibleHosts,drainingHosts,expiredHosts,unreachableHosts,
    warmingHosts,estimatedRooms,activeRooms:total(mesh,'active'),reservedRooms:total(mesh,'pending')};
  for (const key of [...counters,'processes','activeLeases']) totals[key] = total(mesh,key);
  if (truncated) for (const key of Object.keys(totals)) totals[key] = null;
  return {hostId,draining,drainRevision,canDrain,truncated,status,reason,recommendHost,...totals};
}

// The local scheduler can already disagree with its last published heartbeat.
function localAllowsAdvice(report, local, elapsed) {
  const {mesh, nodes, hostGuard} = report;
  if (!local || !nodes?.length || report.reason === 'unavailable' || report.routeCapacity?.remaining === 0 ||
      report.reservedRooms > 0 || report.estimatedRooms > 0 || hostGuard?.blocked ||
      (hostGuard && !freshAge(advance(hostGuard.host?.ageMs,elapsed)))) return false;
  if (Object.hasOwn(mesh,'activeLeases') && count(mesh.activeLeases) !== local.active) return false;
  if (Object.hasOwn(mesh,'outstandingBookings') && mesh.outstandingBookings !== 0) return false;
  return local.processes === nodes.length
    && (report.maxNodes === undefined || report.maxNodes === nodes.length)
    && (report.desiredNodes === undefined || report.desiredNodes === nodes.length)
    && nodes.every(n => n.ready !== false && !n.draining && n.layoutCapacity?.remaining !== 0
      && !(n.queuedMessages >= 32 || n.rulesQueued > 0));
}

function projectMesh(report, fleet, elapsed) {
  const raw = report.mesh;
  if (!Array.isArray(raw?.hosts)) return {mesh:null,cluster:null};
  const hostId = identifier(raw.hostId);
  const hosts = raw.hosts.slice(0,256);
  const truncated = raw.truncated === true || raw.hosts.length > hosts.length ||
    (raw.truncated !== false && hosts.length === 256);
  // Keep the exact legacy row shape and never offer the old unversioned POST.
  if (!Object.hasOwn(raw,'drainRevision') && !hosts.some(h => h?.ageMs !== undefined)) {
    const mesh = hosts.map(h => {
      const id = identifier(h?.hostId);
      if (!id) throw Error('Invalid mesh host');
      const online = h.online === true;
      const serving = online && !h.draining && !h.warming && h.reachable !== false;
      return {id,local:id === hostId,online,draining:h.draining === true,
        processes:online ? count(h.processes) : null,active:online ? count(h.activeRooms) : null,
        pending:online ? count(h.reservedRooms) : null,free:serving ? count(h.estimatedRooms) : null};
    });
    return {mesh,cluster:null};
  }
  const mesh = hosts.map(h => hostRow(h,hostId,elapsed));
  if (new Set(mesh.map(h => h.id)).size !== mesh.length)
    throw Error('Ambiguous mesh report');
  const control = {hostId,truncated,draining:flag(raw.draining),drainRevision:count(raw.drainRevision)};
  // The switch and heartbeat are read separately. Withhold a stale local
  // capacity and the action until their drain states agree again.
  const local = mesh.find(h => h.local);
  if (local?.online && control.draining !== null && control.draining !== local.draining) {
    local.state = 'unknown';
    local.draining = null;
    local.free = null;
  }
  control.recommendHost = fleet && localAllowsAdvice(report,local,elapsed);
  return {mesh,cluster:summarize(mesh,control,fleet,false,elapsed)};
}

function nodeRow(n) {
  const pool=n.ruleProcesses;
  const processes=count(pool?.private)!==null && count(pool?.shared)!==null
    ? pool.private+pool.shared : null;
  return {
    id:identifier(n.nodeId)??'—',pid:count(n.pid),ready:n.ready!==false,draining:n.draining===true,
    activeRooms:count(n.activeRooms),roomLimit:count(n.roomLimit),connections:count(n.connections),
    players:count(n.playerSeats),queuedMessages:count(n.queuedMessages),rulesQueued:count(n.rulesQueued),
    ruleProcesses:processes, ruleLatencyUs:count(n.ruleLatencyUs),ruleFailures:count(n.ruleFailures)
  };
}
export function snapshot(raw, elapsed = 0) {
  if(raw?.version!==1 || count(raw.activeRooms)===null || count(raw.connections)===null)
    throw new Error('Invalid report');
  const fleet=Array.isArray(raw.nodes);
  const {mesh,cluster}=projectMesh(raw,fleet,elapsed);
  const local=mesh?.find(h=>h.local);
  // A boot-matched PG total takes precedence over a row with a reused host ID.
  // Explicit null means the current incarnation was not found.
  function localCount(key) {
    if (!cluster || !freshAge(elapsed)) return null;
    return Object.hasOwn(raw.mesh,key) ? count(raw.mesh[key]) : local?.[key] ?? null;
  }
  const nodes=(fleet?raw.nodes:[raw]).map(nodeRow);
  const guard=raw.hostGuard, host=guard?.host;
  const fresh=host && freshAge(advance(host.ageMs,elapsed));
  const capacity={
    activeRooms:raw.activeRooms,connections:raw.connections,
    routerConnections:count(raw.mesh?.routerConnections),
    outstandingBookings:localCount('outstandingBookings'),
    activeLeases:localCount('activeLeases'),
    players:nodes.length && nodes.every(n=>n.ready && n.players!==null)
      ? nodes.reduce((s,n)=>s+n.players,0) : null,
    availableRooms:count(raw.estimatedRooms??raw.availableRooms),availableConnections:count(raw.availableConnections),
    reservedRooms:count(raw.reservedRooms),desiredNodes:count(raw.desiredNodes),
    maxNodes:count(raw.maxNodes),recommendedNodes:count(raw.recommendedNodes),auto:raw.auto===true&&!guard,canGrow:!guard||Boolean(fresh&&guard.canGrow)
  };
  let status='ok',reason='';
  if(raw.reason==='unavailable'||!nodes.some(n=>n.ready&&!n.draining)) {
    status='unavailable'; reason='Missing serving process · 请检查未就绪或缺失的游戏进程';
  } else if(guard && !fresh) {
    status='warming'; reason='Host sample unavailable · 主机采样尚不可用';
  } else if(guard?.blocked) {
    status='pressure';
    const metric=guard.blocked==='cpu'?'CPU':'RAM';
    reason=metric+' · New rooms paused. Check host capacity. 暂停新开房，请检查物理节点余量';
  } else if(raw.routeCapacity?.remaining===0 || (raw.nodes??[raw]).some(n=>n.layoutCapacity?.remaining===0)){
    status='limited'; reason='ID quota reached · 新房号配额已满，请检查路由、布局和持久化设置';
    capacity.availableRooms=null;
  } else if(raw.reason==='limit' || raw.availableRooms===0 || raw.estimatedRooms===0 || raw.availableConnections===0) {
    status='limited';
    reason=cluster ? 'Check local process and seat limits · 检查本机进程和席位上限'
      : 'Check node limits or add capacity · 检查进程上限或新增物理节点';
  } else if(nodes.some(n=>n.queuedMessages>=32 || n.rulesQueued>0 || !n.ready)) {
    status='pressure'; reason='Check node health and queues · 请检查节点健康和队列';
  }
  return {status,reason,capacity,nodes,mesh,cluster,mode:fleet?'fleet':'single',measured:!!fresh,
    host:fresh?{cpu:count(host.cpu),memory:count(host.memory),freeMiB:count(host.freeMiB)}:null};
}
const fallback={revision:0,automatic:false,cpu:80,memory:85,minFreeMiB:512};
const integer=(value,low,high)=>Number.isInteger(value)&&value>=low&&value<=high;

export function monitor(rpc, send, now = Date.now, enabled = false) {
  const history=[], events=[];
  let current, previous, seen, received, guardAge, config, policyRevision, busy=false, inflight;
  if(enabled&&!send)throw Error('Configure a mail sender before enabling alerts');
  let revision=1, mail=enabled;
  function log(level,message){
    events.push({at:now(),level,message});
    if(events.length>100) events.shift();
  }
  // Local and mesh incidents debounce independently but share one serial
  // delivery queue, the mail switch, event ring and fixed provider.
  let sending = Promise.resolve(), rising = false, mailEpoch = 0;
  const deliver = send && ((key,code) => {
    const epoch = mailEpoch;
    const attempt = sending.then(() => {
      // Turning mail off invalidates queued incidents, even after a quick re-enable.
      if (code !== 'test' && epoch !== mailEpoch) return false;
      return send(key,code);
    });
    sending = attempt.catch(() => {});
    return attempt;
  });
  const alert = alerts(deliver,log);
  const clusterAlert = alerts(deliver,log,'cluster_');
  function resetAlerts() {
    mailEpoch++;
    alert.reset();
    clusterAlert.reset();
  }
  function recordHosts(next) {
    const before = new Map(previous?.mesh?.map(h => [h.id,h]));
    rising = false;
    for (const h of next.mesh ?? []) {
      const old = before.get(h.id);
      before.delete(h.id);
      const state = h.state ?? (!h.online ? 'expired' : h.draining ? 'draining' : 'online');
      if (previous?.mesh && (h.state !== old?.state || h.online !== old?.online || h.draining !== old?.draining)) {
        const labels = {expired:'Expired · 心跳过期',draining:'Draining · 主动排空',
          online:'Online · 已接入',unreachable:'Unreachable · 不可达',
          warming:'Probing · 探测中',unknown:'Unknown · 未采集'};
        log(['online','draining'].includes(state)?'info':'warn',labels[state]+' · '+h.id);
      }
      if (old?.ruleFailures != null && h.ruleFailures !== null && old.ruleFailures < h.ruleFailures) {
        if (state === 'online') rising = true;
        log('warn','Host rule failures · 主机规则异常 '+h.id+' +'+(h.ruleFailures-old.ruleFailures));
      }
    }
    if (next.mesh && !next.cluster?.truncated) for (const h of before.values())
      log('warn','Host no longer listed · 主机已移出列表 '+h.id);
    if (!next.cluster) return;
    if (rising) next.cluster = summarize(next.mesh,next.cluster,next.mode==='fleet',true);
    const {status,reason} = next.cluster;
    if (status !== previous?.cluster?.status || reason !== previous?.cluster?.reason) {
      const level = status==='unavailable' ? 'error' : ['ok','draining'].includes(status) ? 'info' : 'warn';
      log(level,'Cluster · 集群 · '+(reason || 'Healthy · 正常'));
    }
  }
  function record(next) {
    const at=now();
    const {status,reason,capacity:c,nodes}=next;
    if(current?.status!==status || current.reason!==reason)
      log(status==='ok'?'info':status==='unavailable'?'error':'warn',reason || 'Healthy · 正常');
    if(next.online) {
      if(previous && previous.nodes.length!==nodes.length)
        log('info','Game processes · 游戏进程 '+previous.nodes.length+' → '+nodes.length);
      for(const n of nodes) {
        const old=previous?.nodes.find(o=>o.id===n.id);
        if(old?.ruleFailures!=null && n.ruleFailures!==null && old.ruleFailures<n.ruleFailures) log('warn','Rule failures · 规则异常 +'+(n.ruleFailures-old.ruleFailures));
      }
      recordHosts(next);
      previous=next;
    }
    if(!current || current.online!==next.online || current.capacity.desiredNodes!==c.desiredNodes)
      revision++;
    current=next;
    history.push({at,rooms:next.online?c.activeRooms:null,connections:next.online?c.connections:null,
      queue:next.online && nodes.every(n=>n.queuedMessages!==null) ? nodes.reduce((s,n)=>s+n.queuedMessages,0):null,
      cpu:next.host?.cpu??null});
    if(history.length>120) history.shift();
    if(mail) {
      const group = next.cluster;
      void alert.observe(at, group?.draining && status==='limited' ? null : status);
      const condition = !group || group.status==='draining' ? null :
        group.recommendHost ? 'add_host' : group.status;
      void clusterAlert.observe(at,condition);
    }
  }
  async function read() {
    try {
      // The PG read may happen at any point in the RPC. Age from the
      // request start so a slow response cannot refresh an old measurement.
      const started=now();
      const raw=await rpc('capacity');
      const ended=now();
      const next=snapshot(raw,Math.max(0,ended-started));
      const policy=raw.hostGuard?.policy;
      if(policy && (count(policy.revision)===null || flag(policy.automatic)===null ||
        [policy.cpu,policy.memory,policy.minFreeMiB].some(v=>count(v)===null))) throw Error('Invalid policy');
      if(policyRevision!==policy?.revision) revision++;
      policyRevision=policy?.revision;
      config=policy??fallback;
      seen=started;
      received=ended;
      guardAge=count(raw.hostGuard?.host?.ageMs);
      record({...next,online:true});
    } catch {
      record({online:false,status:'unavailable',reason:'EGS not reachable · 未连接 EGS',
        nodes:[],host:null,mesh:null,cluster:null,capacity:{},mode:previous?.mode??'single',measured:false});
    }
  }
  function refresh(){
    inflight??=read().finally(()=>{inflight=undefined;});
    return inflight;
  }
  function view() {
    const {automatic,cpu,memory,minFreeMiB}=config??fallback;
    const at=now(), ageMs=seen===undefined?null:Math.max(0,at-seen);
    let mesh=current?.mesh, cluster=current?.cluster;
    const elapsed=Math.max(0,at-received);
    if(cluster && elapsed>0) {
      mesh=mesh.map(h=>ageHost(h,elapsed,ageMs));
      cluster=summarize(mesh,cluster,current.mode==='fleet',rising,ageMs);
    }
    const capacity={...current?.capacity};
    if(cluster && !freshAge(ageMs)) {
      capacity.outstandingBookings=null;
      capacity.activeLeases=null;
    }
    const measured=!!current?.measured && freshAge(advance(guardAge,ageMs));
    if(current?.measured && !measured) capacity.canGrow=false;
    return {...current,capacity,mesh,cluster,measured,host:measured?current.host:null,now:at,ageMs,history,events,
      config:{revision,automatic,cpu,memory,minFreeMiB,mail},mailReady:!!send,
      adjustable:policyRevision!==undefined};
  }
  async function drain(body) {
    if (!body || Object.keys(body).length !== 3 || !identifier(body.hostId) ||
        count(body.revision) === null || typeof body.draining !== 'boolean') return 'invalid_drain';
    const {hostId,revision,draining} = body;
    const local = current.cluster;
    if (!current.online || !local?.canDrain || local.hostId !== hostId ||
        local.drainRevision !== revision || local.draining === draining) return 'refresh_required';
    try {
      // No address, peer admin key or user-selected RPC can cross this boundary.
      await rpc('host-drain',{hostId,revision,draining});
    } catch (error) {
      if (error?.status !== 409) throw error;
      await refresh();
      return 'refresh_required';
    }
    // A timer read may have started while the POST was outstanding.
    if (inflight) await inflight;
    await refresh();
    const after = current.cluster;
    if (!after?.canDrain || after.hostId !== hostId || after.draining !== draining ||
        after.drainRevision === revision) throw Error('Unconfirmed host switch');
    log('info',draining?'Local drain enabled · 本机暂停接新桌':'Local drain cleared · 本机恢复接新桌');
    return null;
  }
  async function change(path,body) {
    if (busy) return 'busy';
    busy=true;
    try {
      if(path==='test-mail') return await alert.test(now())?null:'mail_unavailable';
      // Recheck the real operator endpoint before a mutation, even if the
      // tab is showing a cached snapshot. Only one mutation at a time.
      await refresh();
      if(path==='host-drain') return await drain(body);
      if(body.revision!==revision) return 'refresh_required';
      if(path==='mail'){
        if(!send||typeof body.mail!=='boolean')return 'mail_unavailable';
        if(mail!==body.mail)resetAlerts();
        mail=body.mail;
        revision++;
        log('info',mail?'Mail alerts on · 已开启邮件告警':'Mail alerts off · 已关闭邮件告警');
        return null;
      }
      if(!current.online) return 'refresh_required';
      if(path==='scale') {
        const c=current.capacity;
        if(current.mode!=='fleet'||c.auto||config.automatic||!integer(body.nodes,1,c.maxNodes)) return 'invalid_scale';
        if (body.nodes>c.desiredNodes && (!c.canGrow || (policyRevision && body.nodes>c.desiredNodes+1))) return 'growth_deferred';
        await rpc('scale',{nodes:body.nodes});
        log('info','Target processes · 目标进程 '+body.nodes);
      } else if(path==='config') {
        const {automatic,cpu,memory,minFreeMiB}=body;
        if(typeof automatic!=='boolean'||typeof body.mail!=='boolean'||(body.mail&&!send)||
          !integer(cpu,50,95)||!integer(memory,50,95)||!integer(minFreeMiB,128,1048576)) return 'invalid_policy';
        if(automatic!==config.automatic || cpu!==config.cpu || memory!==config.memory || minFreeMiB!==config.minFreeMiB) {
          if(!policyRevision || current.capacity.auto || (automatic && !current.measured))return 'host_guard_required';
          await rpc('host-policy',{revision:policyRevision,automatic,cpu,memory,minFreeMiB});
        }
        if(mail!==body.mail)resetAlerts();
        mail=body.mail;
        log('info','Settings updated · 已更新设置');
      } else return 'invalid_action';
      revision++;
      await refresh();
      return null;
    } catch {
      await refresh();
      log('error','Result uncertain · 操作未确认，请核对实际状态');
      return 'operation_failed';
    } finally { busy=false; }
  }
  return {view,change,refresh,log};
}
