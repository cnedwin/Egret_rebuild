import { content, enemyKind } from '../data.ts';
import type { GameState, Guard, Spot, SimEvent } from '../state.ts';
import { angleDiff, angleTo, distance, free, pathDirection, slide, visible } from './geometry.ts';
import {damagePlayer,strikeReaches} from './strikes.ts';
import {claspPosition} from './pendulum.ts';
export function hear(s: GameState, source: Spot, radius: number) {
  for (const g of s.guards) {
    if (g.hp <= 0 || g.mode === 'engage' || g.mode === 'rally')
      continue;
    if (distance(g, source) <= radius * enemyKind(g.kind).hearing * (visible(g, source) ? 1 : content.streetRules.occludedHearing)) {
      g.mode = 'investigate';
      g.memory = { x:source.x,z:source.z };
      delete g.approach;
      g.searchTime = 0;
    }
  }
}
const steering = new WeakMap<Guard, {
  until: number;
  target: Spot;
  dir: Spot;
}>();
function advanceGuard(g: Guard, target: Spot, elapsed: number, speed: number, dt: number) {
  const dist = distance(g, target);
  if (dist < .12)
    return;
  let memo = steering.get(g);
  if (!memo || elapsed >= memo.until || distance(memo.target, target) > 1.2) {
    memo = { until: elapsed + .24, target: { ...target }, dir: pathDirection(g, target) };
    steering.set(g, memo);
  }
  const len = Math.min(dist, speed * dt);
  g.angle = Math.atan2(memo.dir.x, memo.dir.z);
  slide(g, len * memo.dir.x, len * memo.dir.z, .34);
}
export function guardStep(s: GameState, dt: number, events: SimEvent[]) {
  const exit = content.exits.find(e => e.id === s.rallyExitId);
  const watch=content.map.berthWatch;
  const berth=watch && content.exits.find(e=>e.id===watch.exit);
  const changingWatch=berth && s.elapsed>=berth.start-watch.lead && s.elapsed<berth.end;
  for (let index = 0; index < s.guards.length; index++) {
    const g = s.guards[index];
    if (g.hp <= 0)
      continue;
    const k=enemyKind(g.kind);
    const dist = distance(g, s.player), line = dist < k.sight && visible(g, s.player);
    const inView = line && (dist < content.streetRules.nearSight && !(k.rearCargo && s.crouched) || Math.abs(angleDiff(angleTo(g, s.player), g.angle)) <= k.fov * Math.PI / 360);
    g.cooldown = Math.max(0, g.cooldown - dt);
    if (g.windup > 0) {
      g.windup = Math.max(0, g.windup - dt);
      if (!g.windup) {
        if(g.pulse)events.push({type:'pulse',id:g.id,x:g.x,z:g.z});
        if(k.aimWidth)events.push({type:'enemyshot',id:g.id,x:g.x,z:g.z});
        const searching=!!s.searchId;
        if(strikeReaches(g,s.player) && damagePlayer(s,g.pulse?k.pulseDamage:k.damage))
          events.push({type:'hurt',id:g.id,kind:searching?'search':undefined,x:s.player.x,z:s.player.z});
      }
    }
    let target: Spot, speed = k.speed;
    const heardBell=!!exit && g.mode!=='rally';
    if (exit) {
      g.mode = 'rally';
      delete g.approach;g.pauseUntil=0;
      const a = index * 2.4;
      const berth = { x: exit.x + Math.sin(a) * 3, z: exit.z + Math.cos(a) * 3 };
      target = free(berth.x,berth.z,.4)?berth:exit;
      if(heardBell){
        g.windup=0;
        steering.delete(g);
        advanceGuard(g,target,s.elapsed,speed,dt);
        continue;
      }
    }
    else {
      if (g.mode === 'rally') {
        g.mode = 'search';
        g.memory = { x: g.x, z: g.z };
        g.searchTime = 0;
      }
      g.awareness = inView ? g.awareness + dt : Math.max(0, g.awareness - 2 * dt);
      const noticed = g.awareness >= (dist < content.streetRules.nearNoticeRange ? content.streetRules.nearNotice : s.crouched ? content.streetRules.crouchNotice : content.streetRules.walkNotice);
      if ((noticed && inView) || (g.mode === 'engage' && line)) {
        g.mode = 'engage';
        delete g.approach;
        g.memory = { x: s.player.x, z: s.player.z };
        g.lastSeen = s.elapsed;
        if (s.elapsed - g.lastCall >= content.streetRules.callInterval) {
          g.lastCall = s.elapsed;
          events.push({ type: 'call', id: g.id, x: g.x, z: g.z });
          let responders=0;
          for (const mate of s.guards) {
            if (mate !== g && mate.hp > 0 && mate.mode !== 'engage' && distance(g, mate) <= content.streetRules.callRange) {
              mate.mode = 'investigate';
              mate.memory = { x: s.player.x, z: s.player.z };
              mate.searchTime = 0;
              // 第二名响应者取视线的侧路。只用呼号中的最后坐标，不追踪墙后玩家。
              responders++;delete mate.approach;
              if(responders%2===0){
                const doors=content.map.sideDoors.filter(p=>distance(p,s.player)<=content.streetRules.callRange && distance(p,mate)>1);
                doors.sort((a,b)=>(distance(a,g.memory)+distance(a,mate)*.25)-(distance(b,g.memory)+distance(b,mate)*.25));
                mate.approach=doors[0];
              }
            }
          }
        }
      }
      if (g.mode === 'engage' && !line && s.elapsed - g.lastSeen > content.streetRules.lostSightSeconds) {
        g.mode = 'search';
        g.searchTime = 0;
      }
      if (g.mode === 'patrol') {
        const route=changingWatch && g.id===watch.guard?watch.route:g.route;
        target=route[g.waypoint%route.length];
        speed *= content.streetRules.patrolFactor;
        if (distance(g, target) < .6) {
          if(k.inspectionPause)g.pauseUntil=s.elapsed+k.inspectionPause;
          g.waypoint = (g.waypoint + 1) % route.length;
          target = route[g.waypoint];
        }
      }
      else if (g.mode === 'search') {
        target = g.memory;
        if(g.searchTime>0 || distance(g,g.memory)<.7){
          g.searchTime += dt;
          const probe={x:g.memory.x+(g.searchTime<3?1:-1),z:g.memory.z};
          if(free(probe.x,probe.z,.4))target=probe;
        }
        speed *= content.streetRules.searchFactor;
        if (g.searchTime >= content.streetRules.searchSeconds)
          g.mode = 'patrol';
      }
      else {
        if(g.approach&&distance(g,g.approach)<.6)delete g.approach;
        target = g.approach??g.memory;
        if (g.mode === 'investigate' && distance(g, target) < .6) {
          g.mode = 'search';
          if(k.listenPause)g.pauseUntil=s.elapsed+k.listenPause;
          g.searchTime = 0;
        }
      }
    }
    if(k.flankDistance && g.mode==='engage' && dist>2){
      const angle=angleTo(g,s.player)+(index%2?1:-1)*Math.PI/2;
      const offset=Math.min(k.flankDistance,dist*.25);
      const side={x:target.x+Math.sin(angle)*offset,z:target.z+Math.cos(angle)*offset};
      if(free(side.x,side.z,.4))target=side;
    }
    if(k.retreatDistance && g.mode==='engage' && dist<k.retreatDistance && !g.windup){
      const lanes=content.map.sideDoors.filter(p=>distance(p,s.player)>dist+1);
      lanes.sort((a,b)=>distance(a,g)-distance(b,g));
      if(lanes[0]){advanceGuard(g,lanes[0],s.elapsed,speed,dt);continue;}
    }
    if ((g.mode === 'rally' || g.mode === 'engage') && dist <= k.range && line) {
      if(!g.windup)g.angle = angleTo(g, s.player);
      if (g.cooldown <= 0 && g.windup <= 0) {
        g.aimAngle=g.angle;
        g.swingCount=(g.swingCount??0)+1;
        g.pulse=!!k.pulseEvery && g.swingCount%k.pulseEvery===0;
        g.windup = g.pulse?k.pulseTell:k.windup;
        g.cooldown = k.cooldown;
        events.push({ type: 'tell', id: g.id, x: g.x, z: g.z });
      }
    }
    if (!g.windup && s.elapsed >= (g.pauseUntil??0) && (g.mode!=='engage' || !line || dist>k.range))
      advanceGuard(g, target, s.elapsed, speed, dt);
  }
  // Report the order still in force even if the first guard on the roster has fallen.
  s.guardAlert = s.guards.find(g=>g.hp>0 && g.id===s.litThreatId)?.mode ??
    s.guards.find(g=>g.hp>0 && g.mode!=='patrol')?.mode ??
    s.guards.find(g=>g.hp>0)?.mode ?? 'patrol';
  if(s.currentDistrictId==='foundry'){
    const clasp=s.crates.find(c=>c.carrierId);
    const guard=clasp && s.guards.find(g=>g.id===clasp.carrierId);
    if(guard)Object.assign(clasp!,claspPosition(guard));
  }
}
