import { maxFoeRadius, nearby, queryFoes } from './spatial.ts';
import { data, maxWeaponLevel, enemyOf, evolutionFor, weaponLevel, type Evolution, type Weapon, type WeaponLevel } from './data.ts';
import type { Point, Run, Foe, Ordnance } from './state.ts';
import type { CombatEvent } from './rules.ts';
import type { runStats } from './stats.ts';

type Stats = ReturnType<typeof runStats>;
type Strike = (r:Run, foe:Foe, damage:number, origin:Point, weapon:string, events:CombatEvent[]) => void;
interface Cell {x:number; y:number; n:number; distance:number; first:number}
const TAU = Math.PI*2;
const EPS = 1e-8;
const distance2 = (a:Point,b:Point) => (a.x-b.x)**2+(a.y-b.y)**2;
const active = (f:Foe) => f.hp>0 && f.telegraph<=0;

export function nearest(r:Run,origin:Point,range:number,excluded?:Set<number>):Foe|undefined {
  let best:Foe|undefined, min=range*range;
  for (const foe of nearby(r,origin.x,origin.y,range)) {
    if (!active(foe) || excluded?.has(foe.id)) continue;
    const d=distance2(origin,foe);
    if (d<min || (d===min && (!best || foe.id<best.id))) {best=foe;min=d}
  }
  return best;
}
function densest(r:Run,range:number,size:number,count:number):Point[] {
  // Hit the average position inside the chosen cell, so even an isolated target can be marked.
  const cells=new Map<string,Cell>();
  for (const f of nearby(r,r.x,r.y,range)) {
    const d=distance2(r,f);
    if (!active(f) || d>range*range) continue;
    const key=Math.floor(f.x/size)+','+Math.floor(f.y/size);
    let c=cells.get(key);
    if (!c) {c={x:0,y:0,n:0,distance:d,first:f.id};cells.set(key,c)}
    c.x+=f.x;c.y+=f.y;c.n++;
    if (d<c.distance || (d===c.distance && f.id<c.first)) {c.distance=d;c.first=f.id}
  }
  return [...cells.values()].sort((a,b)=>b.n-a.n || a.distance-b.distance || a.first-b.first)
    .slice(0,count).map(c=>({x:c.x/c.n,y:c.y/c.n}));
}
function attack(events:CombatEvent[],weapon:string,from:Point,to:Point,value?:number,targetId?:number):void {
  events.push({type:'attack',weapon,fromX:from.x,fromY:from.y,x:to.x,y:to.y,value,targetId});
}
function make(r:Run,w:Weapon,level:WeaponLevel,s:Stats,kind:Ordnance['kind'],at:Point):Ordnance {
  const id=r.nextId++;
  const o:Ordnance={id,weapon:w.id,kind,x:at.x,y:at.y,angle:0,radius:w.radius??0,age:0,duration:0,leg:'out',
    speed:w.speed??0,remaining:w.range*s.range,hits:[],pierce:level.targets,damage:Math.max(1,Math.floor(level.damage*s.damage)),
    volley:id,index:0,groupSize:1,interval:level.cooldown*s.cooldown};
  r.ordnance.push(o);
  return o;
}
function syncOrbit(r:Run,w:Weapon,lv:WeaponLevel,s:Stats,evo?:Evolution):void {
  let i=0;
  function configure(o:Ordnance) {
    o.index=i++;o.groupSize=lv.targets;
    o.radius=(w.radius??0)*s.area;
    o.remaining=(evo && o.index%2 ? evo.secondRadius : w.range)*s.area;
    o.interval=lv.cooldown*s.cooldown;
    o.damage=Math.max(1,Math.floor(lv.damage*s.damage));
    o.speed=(w.turnsPerSecond??0)*TAU;
  }
  for (const o of r.ordnance) if (o.kind==='orbit' && o.weapon===w.id) configure(o);
  while (i<lv.targets) configure(make(r,w,lv,s,'orbit',r));
}
function release(r:Run,w:Weapon,lv:WeaponLevel,s:Stats,events:CombatEvent[],strike:Strike,evo?:Evolution,force=false):boolean {
  const damage=Math.max(1,Math.floor(lv.damage*s.damage));
  const reach=w.range*s.range;
  if (w.kind==='ring') {
    const radius=(w.range+lv.extraRadius)*s.area;
    if (!force && !nearest(r,r,radius)) return false;
    attack(events,w.id,r,r,radius);
    for (const f of nearby(r,r.x,r.y,radius)) if (active(f) && distance2(f,r)<=radius**2) strike(r,f,damage,r,w.id,events);
    if (evo) {
      const echo=make(r,w,lv,s,'mark',r);
      echo.radius=radius;echo.duration=evo.interval;
    }
    return true;
  }
  if (w.kind==='mark') {
    const points=densest(r,reach,w.cellSize!,evo?.targets??1);
    for (const point of points) {
      const mark=make(r,w,lv,s,'mark',point);
      mark.duration=w.delay!;mark.radius=lv.extraRadius*s.area;
      attack(events,w.id,r,point,mark.radius);
    }
    return points.length>0;
  }
  const first=nearest(r,r,reach);
  if (!first && !force) return false;
  if (w.kind==='chain') {
    let origin:Point=r, target:Foe|undefined=first;
    const visited=new Set<number>();
    for (let jump=0;target && jump<lv.targets;jump++) {
      const point={x:target.x,y:target.y};
      attack(events,w.id,origin,point,undefined,target.id);
      visited.add(target.id);strike(r,target,damage,origin,w.id,events);
      origin=point;
      target=jump+1<lv.targets ? nearest(r,origin,(w.jumpRange+s.bonusJump)*s.range,visited):undefined;
    }
    if (!first) attack(events,w.id,r,{x:r.x+r.aimX*reach,y:r.y+r.aimY*reach});
    return true;
  }
  const heading=Math.atan2(r.aimY,r.aimX);
  if (w.kind==='net') {
    for (let i=0;i<lv.targets;i++) {
      // Lay a train of nets along the wake, with the nearest patch within immediate reach.
      const distance=evo ? (i%2 ? -1 : 1)*Math.min(reach,w.radius!) : Math.min(reach,(i+1)*w.radius!*data.rules.netSpacing);
      const at={x:r.x-Math.cos(heading)*distance,y:r.y-Math.sin(heading)*distance};
      const net=make(r,w,lv,s,'net',at);
      net.angle=heading;net.radius=w.radius!*s.area;net.duration=w.duration!;net.interval=w.interval!;
      if (!i || evo) attack(events,w.id,r,at,net.radius);
    }
    return true;
  }
  const throwAngle=w.kind==='return' || !first ? heading:Math.atan2(first.y-r.y,first.x-r.x);
  const count=w.kind==='fan' ? lv.targets:(evo?.lanes??1);
  const spread=(w.spreadDegrees??0)*Math.PI/180;
  const volley=r.nextId;
  attack(events,w.id,r,{x:r.x+Math.cos(throwAngle)*reach,y:r.y+Math.sin(throwAngle)*reach});
  for (let i=0;i<count;i++) {
    const kind=w.kind==='return'?'returning':w.kind==='pierce'?'bolt':'shard';
    const offset=(i-(count-1)/2)*(evo?.laneSpacing??0);
    const origin={x:r.x-Math.sin(throwAngle)*offset,y:r.y+Math.cos(throwAngle)*offset};
    const o=make(r,w,lv,s,kind,origin);
    o.angle=throwAngle+(w.kind==='return' ? i*Math.PI : count>1 ? spread*(i/(count-1)-.5) : 0);
    o.duration=reach/o.speed*(kind==='returning'?2:1);
    o.volley=volley;o.index=i;o.groupSize=count;
    if (evo) o.pierce=evo.pierce;
    else if (kind==='shard') o.pierce=1;
  }
  return true;
}
// Sweep circles along the full step. Sorting by entry distance makes pierce independent of spawn order.
function sweep(r:Run,o:Ordnance,end:Point,events:CombatEvent[],strike:Strike):void {
  if (o.hits.length>=o.pierce) return;
  const dx=end.x-o.x,dy=end.y-o.y,len=Math.hypot(dx,dy);
  if (len<EPS) return;
  const ux=dx/len,uy=dy/len;
  const margin=o.radius+maxFoeRadius;
  const candidates:{f:Foe;enter:number}[]=[];
  for (const f of queryFoes(r,Math.min(o.x,end.x)-margin,Math.min(o.y,end.y)-margin,Math.max(o.x,end.x)+margin,Math.max(o.y,end.y)+margin)) {
    if (!active(f) || o.hits.includes(f.id)) continue;
    const radius=o.radius+enemyOf(f.kind).radius;
    const fx=f.x-o.x,fy=f.y-o.y,along=fx*ux+fy*uy,across=fx*uy-fy*ux;
    if (Math.abs(across)>radius) continue;
    const half=Math.sqrt(Math.max(0,radius**2-across**2));
    if (along+half<0 || along-half>len) continue;
    candidates.push({f,enter:Math.max(0,along-half)});
  }
  candidates.sort((a,b)=>a.enter-b.enter || a.f.id-b.f.id);
  for (const {f} of candidates) {
    // Shards share one volley. Siblings may continue to seek another target after crossing its wake.
    if (o.kind==='shard' && o.pierce===1) {
      if(f.fanVolley===o.volley)continue;
      f.fanVolley=o.volley;
    }
    o.hits.push(f.id);
    strike(r,f,o.damage,o,o.weapon,events);
    if (o.hits.length>=o.pierce) break;
  }
}
function fly(r:Run,o:Ordnance,dt:number,events:CombatEvent[],strike:Strike):boolean {
  let travel=o.speed*dt;
  while (travel>EPS) {
    if (o.leg==='back') {
      const dx=r.x-o.x,dy=r.y-o.y;
      o.angle=Math.atan2(dy,dx);
      o.remaining=Math.hypot(dx,dy);
    }
    const delta=Math.min(travel,o.remaining);
    const end={x:o.x+Math.cos(o.angle)*delta,y:o.y+Math.sin(o.angle)*delta};
    sweep(r,o,end,events,strike);
    o.x=end.x;o.y=end.y;o.remaining-=delta;travel-=delta;
    if (o.kind!=='returning' && o.hits.length>=o.pierce) return false;
    if (o.remaining>EPS) return true;
    if (o.kind!=='returning' || o.leg==='back') return false;
    o.leg='back';o.hits=[];
    events.push({type:'return',weapon:o.weapon,x:o.x,y:o.y});
  }
  return true;
}
function advanceObject(r:Run,o:Ordnance,dt:number,events:CombatEvent[],strike:Strike):boolean {
  o.age+=dt;
  if (o.kind==='bolt' || o.kind==='shard' || o.kind==='returning') return fly(r,o,dt,events,strike);
  if (o.kind==='orbit') {
    o.angle=r.time*o.speed+TAU*o.index/o.groupSize;
    o.x=r.x+Math.cos(o.angle)*o.remaining;o.y=r.y+Math.sin(o.angle)*o.remaining;
    const reach=o.radius+maxFoeRadius;
    for (const f of nearby(r,o.x,o.y,reach)) {
      if (!active(f) || (f.orbitTimers?.[o.weapon]??f.wickReady??0)>r.time+EPS || distance2(o,f)>(o.radius+enemyOf(f.kind).radius)**2) continue;
      (f.orbitTimers??={})[o.weapon]=r.time+o.interval;
      attack(events,o.weapon,r,o,undefined,f.id);
      strike(r,f,o.damage,o,o.weapon,events);
    }
    return true;
  }
  const echo=o.kind==='mark' && data.weapons.find(w=>w.id===o.weapon)?.kind==='ring';
  if (echo) {o.x=r.x;o.y=r.y}
  if (o.kind==='mark' && o.age+EPS<o.duration) return true;
  if (echo) attack(events,o.weapon,r,r,o.radius);
  if (o.kind==='net' && o.age>o.duration+EPS) return false;
  let impacted=false;
  for (const f of nearby(r,o.x,o.y,o.radius)) {
    if (!active(f) || distance2(o,f)>o.radius**2) continue;
    if (o.kind==='net') {
      if ((f.netTimers?.[o.weapon]??f.netReady??0)>r.time+EPS) continue;
      (f.netTimers??={})[o.weapon]=r.time+o.interval;
    }
    strike(r,f,o.damage,o,o.weapon,events);
    impacted=true;
  }
  if (!echo && (impacted || o.kind==='mark')) events.push({type:'impact',weapon:o.weapon,x:o.x,y:o.y,value:o.radius});
  return o.kind==='net';
}

// The evolved weapon keeps its original slot, aim and visual family. The snapshot only needs the recipe ID.
const profiles = new WeakMap<Evolution,{weapon:Weapon;level:WeaponLevel}>();
function evolvedProfile(base:Weapon,evo:Evolution) {
  let profile=profiles.get(evo);
  if (!profile) {
    const weapon={...base,range:evo.range};
    if (base.kind==='net') {weapon.radius=evo.radius;weapon.interval=evo.interval;weapon.duration=evo.duration}
    const level:WeaponLevel={id:evo.id,weapon:base.id,level:maxWeaponLevel(base.id),damage:evo.damage,cooldown:evo.cooldown,
      targets:evo.targets,extraRadius:base.kind==='mark'?evo.radius:0};
    profile={weapon,level};
    profiles.set(evo,profile);
  }
  return profile;
}

export function releaseEvolvedFirst(r:Run,baseId:string,s:Stats,events:CombatEvent[],strike:Strike):void {
  const base=data.weapons.find(w=>w.id===baseId),evo=evolutionFor(baseId);
  if(!evo || !base)return;
  const {weapon,level}=evolvedProfile(base,evo);
  if(weapon.kind==='orbit') {
    syncOrbit(r,weapon,level,s,evo);
    attack(events,baseId,r,r,evo.secondRadius*s.area);
  } else release(r,weapon,level,s,events,strike,evo,true);
  r.cooldowns[baseId]=evo.cooldown*s.cooldown;
}

export function fire(r:Run,dt:number,s:Stats,events:CombatEvent[],strike:Strike):void {
  for (const base of data.weapons) {
    const rank=r.owned[base.id];
    if (!rank) continue;
    const evo=r.evolved?.[base.id] ? evolutionFor(base.id) : undefined;
    if(evo && (r.evolutionQueue.includes(base.id) ||
      r.evolutionScene?.weapon===base.id && !r.evolutionScene.firstReleased || r.discharge?.weapon===base.id))continue;
    const profile=evo ? evolvedProfile(base,evo) : undefined;
    const w=profile?.weapon??base,lv=profile?.level??weaponLevel(w.id,rank)!;
    if (w.kind==='orbit') {syncOrbit(r,w,lv,s,evo);continue}
    r.cooldowns[w.id]=Math.max(0,(r.cooldowns[w.id]??0)-dt);
    if (r.cooldowns[w.id]<=EPS && release(r,w,lv,s,events,strike,evo)) r.cooldowns[w.id]=lv.cooldown*s.cooldown;
  }
  let write=0;
  for (const o of r.ordnance) if (advanceObject(r,o,dt,events,strike)) r.ordnance[write++]=o;
  r.ordnance.length=write;
}
