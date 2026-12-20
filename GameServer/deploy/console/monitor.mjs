// SPDX-License-Identifier: Apache-2.0
// Only these aggregate fields may cross into the browser. Older nodes do not
// identify players or child counts. Null and zero have different meanings.
import {alerts} from './mail.mjs';

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function nodeRow(n) {
  const pool=n.ruleProcesses;
  const processes=count(pool?.private)!==null && count(pool?.shared)!==null
    ? pool.private+pool.shared : null;
  return {
    id:String(n.nodeId??'—').slice(0,64),pid:count(n.pid),ready:n.ready!==false,draining:n.draining===true,
    activeRooms:count(n.activeRooms),roomLimit:count(n.roomLimit),connections:count(n.connections),
    players:count(n.playerSeats),queuedMessages:count(n.queuedMessages),rulesQueued:count(n.rulesQueued),
    ruleProcesses:processes, ruleLatencyUs:count(n.ruleLatencyUs),ruleFailures:count(n.ruleFailures)
  };
}
export function snapshot(raw) {
  if(raw?.version!==1 || count(raw.activeRooms)===null || count(raw.connections)===null)
    throw new Error('Invalid report');
  // Forward only public counters to the operator page. Peer addresses,
  // internal placement records and the database incarnation stay private.
  const mesh=Array.isArray(raw.mesh?.hosts) ? raw.mesh.hosts.slice(0,256).map(row=>({
    id:String(row.hostId).slice(0,64),local:row.hostId===raw.mesh.hostId,
    online:row.online===true,draining:row.draining===true,processes:count(row.processes),
    active:count(row.activeRooms),pending:count(row.reservedRooms),free:count(row.estimatedRooms)
  })) : null;
  const fleet=Array.isArray(raw.nodes);
  const nodes=(fleet?raw.nodes:[raw]).map(nodeRow);
  const guard=raw.hostGuard, host=guard?.host;
  const fresh=host && count(host.ageMs)!==null && host.ageMs<=6000;
  const capacity={
    activeRooms:raw.activeRooms,connections:raw.connections,
    routerConnections:count(raw.mesh?.routerConnections),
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
    status='limited'; reason='Check node limits or add capacity · 检查进程上限或新增物理节点';
  } else if(nodes.some(n=>n.queuedMessages>=32 || n.rulesQueued>0 || !n.ready)) {
    status='pressure'; reason='Check node health and queues · 请检查节点健康和队列';
  }
  return {status,reason,capacity,nodes,mesh,mode:fleet?'fleet':'single',measured:!!fresh,
    host:fresh?{cpu:count(host.cpu),memory:count(host.memory),freeMiB:count(host.freeMiB)}:null};
}
const fallback={revision:0,automatic:false,cpu:80,memory:85,minFreeMiB:512};
const integer=(value,low,high)=>Number.isInteger(value)&&value>=low&&value<=high;

export function monitor(rpc, send, now = Date.now, enabled = false) {
  const history=[], events=[];
  let current, previous, seen, config, policyRevision, busy=false, inflight;
  if(enabled&&!send)throw Error('Configure a mail sender before enabling alerts');
  let revision=1, mail=enabled;
  function log(level,message){
    events.push({at:now(),level,message});
    if(events.length>100) events.shift();
  }
  const alert=alerts(send,log);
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
        if(old && old.ruleFailures<n.ruleFailures) log('warn','Rule failures · 规则异常 +'+(n.ruleFailures-old.ruleFailures));
      }
      if (next.mesh && previous?.mesh) {
        for (const h of next.mesh) {
          const old=previous.mesh.find(v=>v.id===h.id);
          if (h.online!==old?.online || h.draining!==old?.draining) {
            const label=!h.online?'Expired · 心跳过期':h.draining?'Draining · 排空中':'Online · 已接入';
            log(h.online?'info':'warn',label+' · '+h.id);
          }
        }
      }
      previous=next;
    }
    if(!current || current.online!==next.online || current.capacity.desiredNodes!==c.desiredNodes)
      revision++;
    current=next;
    history.push({at,rooms:next.online?c.activeRooms:null,connections:next.online?c.connections:null,
      queue:next.online && nodes.every(n=>n.queuedMessages!==null) ? nodes.reduce((s,n)=>s+n.queuedMessages,0):null,
      cpu:next.host?.cpu??null});
    if(history.length>120) history.shift();
    if(mail) void alert.observe(at,status);
  }
  async function read() {
    try {
      const raw=await rpc('capacity');
      const next=snapshot(raw);
      const policy=raw.hostGuard?.policy;
      if(policyRevision!==policy?.revision) revision++;
      policyRevision=policy?.revision;
      config=policy??fallback;
      seen=now();
      record({...next,online:true});
    } catch {
      record({online:false,status:'unavailable',reason:'EGS not reachable · 未连接 EGS',
        nodes:[],host:null,capacity:{},mode:previous?.mode??'single',measured:false});
    }
  }
  function refresh(){
    inflight??=read().finally(()=>{inflight=undefined;});
    return inflight;
  }
  function view() {
    const {automatic,cpu,memory,minFreeMiB}=config??fallback;
    return {...current,now:now(),ageMs:seen===undefined?null:now()-seen,history,events,
      config:{revision,automatic,cpu,memory,minFreeMiB,mail},mailReady:!!send,
      adjustable:policyRevision!==undefined};
  }
  async function change(path,body) {
    if (busy) return 'busy';
    busy=true;
    try {
      if(path==='test-mail') return await alert.test(now())?null:'mail_unavailable';
      // Recheck the real operator endpoint before a mutation, even if the
      // tab is showing a cached snapshot. Only one mutation at a time.
      await refresh();
      if(body.revision!==revision) return 'refresh_required';
      if(path==='mail'){
        if(!send||typeof body.mail!=='boolean')return 'mail_unavailable';
        if(mail!==body.mail)alert.reset();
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
        if(mail!==body.mail)alert.reset();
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
