import { data, evolutionFor, maxWeaponLevel } from './data.ts';
import { cameraCenter } from './tides.ts';
import type { Run, Gem, Foe, Point, Pulse } from './state.ts';
import type { CombatEvent } from './rules.ts';

const EPS=1e-8;
// The serialized target IDs remain authoritative. A loaded cast reconstructs this transient lookup once.
const bodiesByCast=new WeakMap<Pulse,Map<number,Foe>>();
const d2=(a:Point,b:Point)=>(a.x-b.x)**2+(a.y-b.y)**2;
const inside=(p:Point,c:Point)=>Math.abs(p.x-c.x)<=480 && Math.abs(p.y-c.y)<=270;

export function checkRecipes(r:Run):void {
  for(const weapon of Object.keys(r.owned)) {
    const evo=data.evolutions.find(e=>e.weapon===weapon);
    if(!evo || r.evolved[weapon] || r.owned[weapon]!==maxWeaponLevel(weapon) || !(r.passives[evo.passive]>=1))continue;
    r.evolved[weapon]=evo.id;r.evolutionQueue.push(weapon);
    // Outgoing kit effects finish when that exact weapon is replaced; other items keep their timers.
    r.ordnance=r.ordnance.filter(o=>o.weapon!==weapon);
  }
}
export function blocksDraft(r:Run):boolean {
  return !!(r.evolutionScene || r.evolutionQueue.length || r.discharge || r.galaxy);
}
export function beginPresentation(r:Run,events:CombatEvent[]):void {
  if(r.evolutionScene || r.discharge || r.galaxy || !r.evolutionQueue.length)return;
  const weapon=r.evolutionQueue.shift()!;
  r.evolutionScene={weapon,evolution:r.evolved[weapon],elapsed:0,firstReleased:false};
  events.push({type:'evolutionStart',weapon,evolution:r.evolved[weapon],x:r.x,y:r.y});
}
function cast(r:Run,weapon:string,first:boolean):Pulse {
  const c=cameraCenter(r);
  return {id:++r.pulseCounter,weapon,evolution:r.evolved[weapon],first,mode:data.weapons.find(w=>w.id===weapon)?.kind==='chain'?'chain':'wave',
    stage:first?'sweep':'windup',elapsed:0,centerX:c.x,centerY:c.y,originX:r.x,originY:r.y,targets:[],cursor:0,kills:0};
}
function targets(r:Run,p:Pulse):Pulse['targets'] {
  const center={x:p.centerX,y:p.centerY};
  const points=r.foes.filter(f=>f.hp>0 && f.telegraph<=0 && inside(f,center) &&
    (p.mode==='chain'||d2(f,center)<=data.rules.pressureRadius**2)).map(f=>({id:f.id,x:f.x,y:f.y}));
  if(p.mode==='wave')return points.sort((a,b)=>d2(a,center)-d2(b,center)||a.id-b.id);
  const order:Pulse['targets']=[],taken=new Uint8Array(points.length);
  let origin:Point={x:p.originX,y:p.originY};
  while(order.length<points.length){
    let best=-1,min=Infinity;
    for(let i=0;i<points.length;i++)if(!taken[i]){
      const d=d2(points[i],origin);
      if(d<min || (d===min && points[i].id<points[best].id)){best=i;min=d}
    }
    taken[best]=1;origin=points[best];order.push(points[best]);
  }
  return order;
}
export function markStar(r:Run,gem:Gem,added?:number):void {
  const g=r.galaxy;if(!g)return;
  if(gem.flight?.cast===g.castId){g.value+=added??0;return}
  // A deterministic stagger and an alternating arc keep the return stream legible as the lamp moves.
  const remaining=Math.max(1/30,data.rules.galaxySeconds-g.elapsed);
  const stagger=.58+.42*((Math.abs(gem.id)*17)%47)/46;
  gem.flight={cast:g.castId,fromX:gem.x,fromY:gem.y,elapsed:0,duration:remaining*stagger,
    bend:(gem.id%2?1:-1)*Math.min(68,Math.sqrt(d2(gem,r))*.17)};
  gem.pulling=true;g.value+=gem.value;g.pending++;
}
export function flyStar(r:Run,gem:Gem,wall:number):boolean {
  const f=gem.flight!;
  f.elapsed=Math.min(f.duration,f.elapsed+wall);
  const t=f.elapsed/f.duration, smooth=t*t*(3-2*t);
  const dx=r.x-f.fromX,dy=r.y-f.fromY,d=Math.hypot(dx,dy)||1,bow=Math.sin(t*Math.PI)*f.bend;
  gem.x=f.fromX+dx*smooth-dy/d*bow;gem.y=f.fromY+dy*smooth+dx/d*bow;
  if(t<1-EPS)return false;
  if(r.galaxy?.castId===f.cast)r.galaxy.pending--;
  return true;
}
function release(r:Run,p:Pulse,events:CombatEvent[]):void {
  const c=cameraCenter(r);
  p.centerX=c.x;p.centerY=c.y;p.originX=r.x;p.originY=r.y;
  p.targets=targets(r,p);p.elapsed=0;p.stage='sweep';
  r.galaxy={castId:p.id,value:0,credited:0,pending:0,elapsed:0};
  for(const gem of r.gems)if(inside(gem,c))markStar(r,gem);
  events.push({type:'pulseRelease',castId:p.id,weapon:p.weapon,evolution:p.evolution,x:c.x,y:c.y,
    fromX:r.x,fromY:r.y,value:p.targets.length});
}
type Strike=(r:Run,f:Foe,damage:number,origin:Point,weapon:string,events:CombatEvent[],castId?:number)=>void;
export function advanceEvolution(r:Run,wall:number,dt:number,events:CombatEvent[],strike:Strike,firstAttack:(weapon:string)=>void):void {
  if(r.galaxy)r.galaxy.elapsed+=wall;
  const scene=r.evolutionScene;
  let sweepStep=wall,startedCharge='';
  if(scene){
    scene.elapsed+=wall;
    if(!scene.firstReleased && scene.elapsed+EPS>=data.rules.evolutionReleaseAt) {
      scene.firstReleased=true;const evo=evolutionFor(scene.weapon)!;
      sweepStep=Math.max(0,scene.elapsed-data.rules.evolutionReleaseAt);
      if(evo.chargeSeconds>0){r.charges[scene.weapon]=sweepStep*data.rules.evolutionSlow;startedCharge=scene.weapon}
      events.push({type:'evolutionFirst',weapon:scene.weapon,evolution:scene.evolution,x:r.x,y:r.y});
      r.discharge=cast(r,scene.weapon,true);
      release(r,r.discharge,events);
    }
    if(scene.elapsed+EPS>=data.rules.evolutionEnd){
      events.push({type:'evolutionEnd',weapon:scene.weapon,evolution:scene.evolution,x:r.x,y:r.y});
      r.evolutionScene=null;
    }
  }
  for(const weapon in r.charges){
    const evo=evolutionFor(weapon)!;
    if(weapon!==startedCharge)r.charges[weapon]=Math.min(evo.chargeSeconds,r.charges[weapon]+dt);
    if(r.charges[weapon]+EPS<evo.chargeSeconds || r.discharge || r.evolutionScene || r.galaxy)continue;
    const c=cameraCenter(r);
    let ordinary=0,urgent=false;
    for(const f of r.foes){
      if(f.hp<=0 || f.telegraph>0)continue;
      if(f.rank){if(d2(f,r)<=data.rules.chargeStrongRange**2)urgent=true}
      else if(inside(f,c))ordinary++;
    }
    if(!urgent && ordinary<data.rules.chargeThreshold)continue;
    const p=cast(r,weapon,false);
    r.charges[weapon]=0;r.discharge=p;
    events.push({type:'pulseWindup',castId:p.id,weapon,evolution:p.evolution,x:r.x,y:r.y,value:ordinary});
    sweepStep=0;
  }
  const p=r.discharge;if(!p)return;
  if(p.stage==='windup'){
    p.elapsed+=sweepStep;
    if(p.elapsed+EPS<data.rules.chargeWindup)return;
    sweepStep=Math.max(0,p.elapsed-data.rules.chargeWindup);
    release(r,p,events);
  }
  const evo=evolutionFor(p.weapon)!;
  p.elapsed+=sweepStep;
  const fraction=Math.min(1,(p.elapsed+EPS)/data.rules.chargeSweep);
  const end=Math.min(p.targets.length,1+Math.floor(Math.max(0,p.targets.length-1)*fraction));
  let living=bodiesByCast.get(p);
  if(!living){
    living=new Map();
    for(const foe of r.foes)living.set(foe.id,foe);
    bodiesByCast.set(p,living);
  }
  while(p.cursor<end){
    const point=p.targets[p.cursor++];
    const f=living.get(point.id);if(!f || f.id!==point.id || f.hp<=0)continue;
    const origin=p.mode==='chain'?{x:p.lastX??p.originX,y:p.lastY??p.originY}:{x:p.centerX,y:p.centerY};
    const damage=f.rank?evo.strongDamage:evo.firstDamage;
    events.push({type:'pulseHit',castId:p.id,weapon:p.weapon,evolution:p.evolution,targetId:f.id,x:f.x,y:f.y,
      fromX:origin.x,fromY:origin.y,value:damage});
    p.lastX=f.x;p.lastY=f.y;
    strike(r,f,damage,origin,p.weapon,events,p.id);
    if(f.hp<=0)p.kills++;
  }
  if(p.cursor===p.targets.length) {
    r.bestDischargeKills=Math.max(r.bestDischargeKills,p.kills);
    events.push({type:'pulseEnd',castId:p.id,weapon:p.weapon,evolution:p.evolution,value:p.kills,x:p.centerX,y:p.centerY});
    r.discharge=null;
    bodiesByCast.delete(p);
    if(p.first)firstAttack(p.weapon);
  }
}
export function finishGalaxy(r:Run,events:CombatEvent[]):void {
  const g=r.galaxy;if(!g || g.pending || r.discharge?.id===g.castId)return;
  r.lastGalaxyValue=g.value;r.lastGalaxyCredited=g.credited;r.galaxy=null;
  events.push({type:'galaxyEnd',castId:g.castId,value:g.credited,x:r.x,y:r.y});
}

// Only the camera reads the accessibility setting. Both modes advance the same combat clock.
export function evolutionCamera(elapsed:number,calm:boolean):{zoom:number;focus:number} {
  if(calm)return {zoom:1,focus:0};
  const clamp=(n:number)=>Math.max(0,Math.min(1,n));
  const rise=1-(1-clamp(elapsed/data.rules.evolutionZoomAt))**3;
  const focus=rise*(1-clamp((elapsed-(data.rules.evolutionReleaseAt-.24))/.24));
  return {zoom:1+(data.rules.evolutionZoom-1)*focus,focus};
}
