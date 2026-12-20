// SPDX-License-Identifier: Apache-2.0
// Only fixed condition codes and counters reach the mail provider. No payload,
// player, credential, address or error text is interpolated from a live room.
import {randomUUID} from 'node:crypto';

export function mailTransport(env, send = fetch) {
  const {EGS_MAIL_FROM:from, EGS_MAIL_TO:to, RESEND_API_KEY:key} = env;
  if (!from && !to && !key) return null;
  if ([env.EGS_ADMIN_KEY,env.EGS_SECRET,env.EGS_CONSOLE_PASSWORD].includes(key) || !key || ![from, to].every(v => typeof v==='string' && /^[^\s,<>@]+@[^\s,<>@]+$/.test(v)))
    throw new Error('Set a sender, one recipient and the provider key together');
  const advice = {
    pressure:'Check CPU, memory and rule queues. Avoid adding processes to a saturated host.',
    limited:'Check route and layout quotas, process ceilings and available seats. Plan another host when local capacity is exhausted.',
    warming:'Check the Linux host sampler and cgroup visibility. Cold admissions are on hold.',
    unavailable:'Check the Fleet service, credentials and ready node count immediately.',
    recovered:'The local Fleet has returned to normal.',
    cluster_limited:'No estimated capacity for new rooms. Check reservations, draining hosts and process ceilings.',
    cluster_pressure:'Check peer reachability, host heartbeats, resource pressure and rule queues.',
    cluster_warming:'Cluster estimates are incomplete. Check fresh host samples and peer probes.',
    cluster_unavailable:'No healthy serving host is confirmed. Check the local router, peer links and heartbeats.',
    cluster_add_host:'No new rooms are available and existing hosts cannot grow. Plan another physical host.',
    cluster_recovered:'The monitored cluster has returned to normal.',
    test:'Delivery test from the local operator console.'
  };
  return async (incident, condition) => {
    if (!Object.hasOwn(advice,condition)) throw Error('Unknown condition');
    const response = await send('https://api.resend.com/emails', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(6000),
      headers:{authorization:'Bearer '+key,'content-type':'application/json','idempotency-key':incident},
      body:JSON.stringify({from,to:[to],subject:'EGS · '+condition,
        text:'EGS Fleet · '+condition+'\n'+advice[condition]})
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Delivery not accepted');
  };
}

// One incident per sustained failure. A more severe condition has its own
// delivery key, even if recovery of the previous incident failed.
export function alerts(send, log, prefix = '') {
  const severity = {ok:0, limited:1, pressure:2, warming:2, add_host:3, unavailable:4};
  let observed, since, delivered, retry, pending=false, lastTest=-Infinity, generation=0;
  function reset() {
    observed=delivered=retry=undefined;
    generation++;
  }
  async function notify(key, code) {
    pending=true;
    try {
      if (await send(key,prefix+code) === false) return false;
      log('info','Mail accepted · '+prefix+code);
      return true;
    } catch {
      log('error','Mail delivery failed · '+prefix+code);
      return false;
    } finally { pending=false; }
  }
  async function observe(now, status) {
    if (!send) return;
    if (observed!==status) {
      if (retry?.code==='recovered') delivered=undefined;
      observed=status;
      since=now;
      retry=undefined;
    }
    // Missing evidence and planned drains interrupt the debounce window.
    // Neither constitutes recovery of a previously delivered incident.
    if (status==null || pending || now-since<30000 || retry?.after>now) return;
    const recovery=status==='ok';
    if (recovery ? !delivered : severity[delivered]>=severity[status]) return;
    const code=recovery?'recovered':status;
    const id=retry?.id??randomUUID();
    const start=generation;
    const sent=await notify(id,code);
    if(start!==generation)return;
    if(!sent) {
      if(observed===status) retry={id,code,after:now+60000};
    }
    else {
      retry=undefined;
      delivered=recovery?undefined:status;
    }
  }
  return {observe,reset,async test(now) {
    if (!send || pending || now-lastTest<60000) return false;
    lastTest=now;
    return notify(randomUUID(),'test');
  }};
}
