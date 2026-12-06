import { dropMoney } from './loot.ts';
import { data, enemyOf, type Encounter } from './data.ts';
import { makeFoe, resolvePosts } from './enemies.ts';
import type { Foe, Hazard, Point, Run } from './state.ts';
import type { CombatEvent } from './rules.ts';

const EPS=1e-8;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export function encounterFor(f:Foe):Encounter|undefined {
  return data.encounters.find(row=>row.id===f.encounterId);
}
function arrival(r:Run,row:Encounter):Point {
  const angle=row.spawnAngle*Math.PI/180,rad=enemyOf(row.enemy).radius;
  // Reflect the landing direction near a boundary to keep the reveal on the playable seabed.
  let dx=Math.cos(angle)*row.spawnDistance,dy=Math.sin(angle)*row.spawnDistance;
  if(Math.abs(r.x+dx)>r.halfWidth-rad)dx=-dx;
  if(Math.abs(r.y+dy)>r.halfHeight-rad)dy=-dy;
  const p={x:clamp(r.x+dx,rad-r.halfWidth,r.halfWidth-rad),y:clamp(r.y+dy,rad-r.halfHeight,r.halfHeight-rad)};
  resolvePosts(p,rad,r.ring);
  return p;
}
export function scheduleEncounters(r:Run,from:number,events:CombatEvent[]):void {
  const crossed=(time:number)=>from<=time+EPS && r.time>=time-EPS;
  for(const row of data.encounters) {
    if(row.warningAt<row.at && crossed(row.warningAt) && !r.encounterWarned.includes(row.id)) {
      r.encounterWarned.push(row.id);
      events.push({type:'encounterWarning',enemy:row.enemy,...arrival(r,row),value:row.at});
    }
    const catchup=row.rank==='boss' && r.pendingBossArrival;
    if ((!crossed(row.at) && !catchup) || r.encounterStarted.includes(row.id) || r.strongAlive>=data.rules.strongCap) continue;
    const p=arrival(r,row),f=makeFoe(r,row.enemy,p.x,p.y);
    f.rank=row.rank;f.encounterId=row.id;f.maxHp=f.hp;f.moveIndex=0;
    f.telegraph=row.appearance;f.nextAttack=r.time+row.appearance+row.interval;
    r.foes.push(f);r.encounterStarted.push(row.id);r.strongAlive++;
    if (!r.encounterWarned.includes(row.id)) r.encounterWarned.push(row.id);
    if(f.rank==='boss'){r.bossSpawned=true;r.bossHp=f.hp;r.pendingBossArrival=false}
    events.push({type:'encounterStart',enemy:row.enemy,targetId:f.id,x:f.x,y:f.y,value:f.hp});
  }
}
function startHazard(r:Run,f:Foe,row:Encounter,events:CombatEvent[]):void {
  const index=(f.moveIndex??0)%row.moves.length,move=row.moves[index];
  const x=r.x-f.x,y=r.y-f.y,d=Math.hypot(x,y);
  const h:Hazard={kind:move.kind,phase:'warn',x:f.x,y:f.y,dx:d>EPS?x/d:f.facing,dy:d>EPS?y/d:0,
    progress:0,previous:0,elapsed:0,windupDuration:move.windup,activeDuration:move.active,
    length:move.distance,width:move.width,gap:move.gap,angle:move.angle*Math.PI/180,
    radius:move.kind==='breath'?move.startRadius:move.radius,startRadius:move.startRadius,endRadius:move.radius,
    band:move.width,recover:move.recover,hit:false};
  f.hazard=h;f.moveIndex=(index+1)%row.moves.length;f.action='windup';f.actionLeft=h.windupDuration;
  f.targetX=r.x;f.targetY=r.y;if(Math.abs(h.dx)>.01)f.facing=Math.sign(h.dx);
  const interval=f.hp<(f.maxHp??f.hp)*data.rules.bossEnrageFraction?row.enragedInterval:row.interval;
  f.nextAttack=r.time+interval;
  events.push({type:'specialWindup',enemy:f.kind,targetId:f.id,x:f.x,y:f.y,value:move.windup});
}
export function advanceStrong(r:Run,f:Foe,dt:number,events:CombatEvent[]):void {
  const row=encounterFor(f);if(!row)return;
  if(f.action==='recover'||f.action==='exposed'){
    f.actionLeft=Math.max(0,(f.actionLeft??0)-dt);
    if(f.actionLeft>EPS)return;
    f.action='walk';
  }
  const h=f.hazard;
  if(h){
    if(h.phase==='active' && h.progress>=1-EPS) {
      f.hazard=undefined;
      f.action=h.recover>0?(h.kind==='roll'?'exposed':'recover'):'walk';
      f.actionLeft=h.recover;
      if(f.action==='exposed')events.push({type:'belly',enemy:f.kind,targetId:f.id,x:f.x,y:f.y,value:h.recover});
      return;
    }
    h.elapsed+=dt;
    if(h.phase==='warn'){
      h.progress=clamp(h.elapsed/h.windupDuration,0,1);f.actionLeft=Math.max(0,h.windupDuration-h.elapsed);
      if(h.progress<1-EPS)return;
      h.phase='active';h.elapsed=Math.max(0,h.elapsed-h.windupDuration);h.progress=0;f.action='dash';
      events.push({type:'specialStrike',enemy:f.kind,targetId:f.id,x:h.x,y:h.y,value:h.activeDuration});
    }
    h.previous=h.progress;h.progress=clamp(h.elapsed/h.activeDuration,0,1);f.actionLeft=Math.max(0,h.activeDuration-h.elapsed);
    if(h.kind==='breath')h.radius=h.startRadius+(h.endRadius-h.startRadius)*h.progress;
    if(h.kind==='ram'||h.kind==='roll'||h.kind==='lanes') {
      f.x=h.x+h.dx*h.length*h.progress;f.y=h.y+h.dy*h.length*h.progress;
      const rad=enemyOf(f.kind).radius;
      f.x=clamp(f.x,rad-r.halfWidth,r.halfWidth-rad);f.y=clamp(f.y,rad-r.halfHeight,r.halfHeight-rad);
      resolvePosts(f,rad,r.ring);
    }
    return;
  }
  if((f.nextAttack??0)<=r.time+EPS){startHazard(r,f,row,events);return}
  const dx=r.x-f.x,dy=r.y-f.y,dist=Math.hypot(dx,dy)||1,spec=enemyOf(f.kind);
  const q=Math.min(1,spec.speed*dt/dist);
  f.x+=dx*q;f.y+=dy*q;
  if(Math.abs(dx)>.1)f.facing=Math.sign(dx);
  resolvePosts(f,spec.radius,r.ring);
}
// Locked shapes are shared by contact rules, movement policy, and previews. Active charge fronts
// sweep the distance travelled in the step; the warning shows the whole announced corridor.
export function hazardContains(h:Hazard,p:Point,padding=0):boolean {
  const x=p.x-h.x,y=p.y-h.y,along=x*h.dx+y*h.dy,side=Math.abs(x*h.dy-y*h.dx);
  const d=Math.hypot(x,y);
  switch(h.kind){
    case 'claw':
      return d<=h.radius+padding && (d<=padding ||
        Math.atan2(side,along)<=h.angle/2+Math.asin(Math.min(1,padding/(d||1))));
    case 'hollow': return Math.abs(d-h.radius)<=h.band/2+padding;
    case 'breath': {
      const previous=h.startRadius+(h.endRadius-h.startRadius)*h.previous;
      const lo=h.phase==='warn'?h.startRadius:Math.min(previous,h.radius);
      const hi=h.phase==='warn'?h.endRadius:Math.max(previous,h.radius);
      return d>=lo-h.band/2-padding && d<=hi+h.band/2+padding;
    }
    default: {
      const charging=h.kind!=='sweep' && h.phase==='active';
      const front=charging?h.length*h.progress:h.length;
      const back=charging?h.length*h.previous:0;
      if(along<back-padding || along>front+padding)return false;
      if(h.kind==='lanes')return Math.abs(side-(h.gap+h.width)/2)<=h.width/2+padding;
      return side<=h.width/2+padding;
    }
  }
}
export function specialHit(r:Run):Foe|undefined {
  let best:Foe|undefined;
  if(!r.strongAlive || r.invulnerable>0)return;
  for(const f of r.foes) {
    const h=f.hazard;
    if(!f.rank||f.hp<=0||!h||h.phase!=='active'||h.hit||!hazardContains(h,r,data.rules.heroRadius))continue;
    h.hit=true;
    if(!best||enemyOf(f.kind).damage>enemyOf(best.kind).damage)best=f;
  }
  return best;
}
export function defeatedStrong(r:Run,f:Foe):void {
  const row=encounterFor(f);if(!row||r.defeatedEncounters.includes(row.id))return;
  r.defeatedEncounters.push(row.id);r.strongAlive=Math.max(0,r.strongAlive-1);
  if(row.rank==='boss'){r.bossDefeated=true;r.bossHp=0}else r.eliteKills++;
  dropMoney(r,f,row.rank,row.bagId);
}
