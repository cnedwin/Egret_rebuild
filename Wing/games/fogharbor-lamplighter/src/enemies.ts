import { data, enemyOf } from './data.ts';
import type { Foe, Run, Point } from './state.ts';
import type { CombatEvent } from './rules.ts';
import { maxFoeRadius, nearby } from './spatial.ts';
import { advanceStrong, specialHit } from './encounters.ts';

const PI2=Math.PI*2;
interface FoePool { byKind:Map<string,Foe[]>; count:number }
const freeFoes=new WeakMap<Run,FoePool>();

// Only compacted deaths enter these lists. Replacing the Run (including on restore) starts a fresh pool.
export function recycleFoe(r:Run,f:Foe):void {
  let pool=freeFoes.get(r);
  if (!pool) { pool={byKind:new Map(),count:0};freeFoes.set(r,pool) }
  if (pool.count>=data.rules.foeCap) return;
  const kind=f.kind??data.rules.openingEnemy;
  let list=pool.byKind.get(kind);
  if (!list) {list=[];pool.byKind.set(kind,list)}
  f.formationAt=undefined;f.slotIndex=undefined;
  f.targetX=undefined;f.targetY=undefined;f.dashX=undefined;f.dashY=undefined;
  f.orbitTimers=undefined;f.netTimers=undefined;
  f.wickReady=undefined;f.netReady=undefined;f.fanVolley=undefined;
  f.rank=undefined;f.encounterId=undefined;f.maxHp=undefined;f.moveIndex=undefined;f.hazard=undefined;
  list.push(f);pool.count++;
}
export function makeFoe(r:Run,kind:string,x:number,y:number):Foe {
  const row=enemyOf(kind);
  const pool=freeFoes.get(r),reused=pool?.byKind.get(kind)?.pop();
  if (reused) pool!.count--;
  const f=reused??{} as Foe;
  f.kind=kind;f.id=r.nextId++;f.x=x;f.y=y;f.hp=row.hp;f.facing=x>r.x?-1:1;
  f.telegraph=row.telegraph;f.flash=0;f.action='walk';f.actionLeft=0;
  f.nextAttack=r.time+row.telegraph+(row.interval??0);
  return f;
}
export function resolvePosts(p:Point,radius:number,ring:number):void {
  for (const post of data.landmarks) {
    if (!post.radius || post.ring>ring) continue;
    const dx=p.x-post.x,dy=p.y-post.y,limit=post.radius+radius,d2=dx*dx+dy*dy;
    if (d2>=limit*limit) continue;
    if (d2===0) {p.x=post.x+limit;continue}
    const scale=limit/Math.sqrt(d2);
    p.x=post.x+dx*scale;p.y=post.y+dy*scale;
  }
}
export function advanceFoes(r:Run,dt:number,events:CombatEvent[]):void {
  for (const f of r.foes) {
    if (f.flash>0) f.flash=Math.max(0,f.flash-dt);
    if (f.telegraph>0) {f.telegraph=Math.max(0,f.telegraph-dt);continue}
    if (f.rank) {advanceStrong(r,f,dt,events);continue}
    const spec=enemyOf(f.kind);
    let moveTime=dt;
    const dx=r.x-f.x,dy=r.y-f.y,dist=Math.sqrt(dx*dx+dy*dy)||.0001;
    if (f.action==='shell' || f.action==='windup') {
      const rest=Math.max(0,f.actionLeft??0);
      f.actionLeft=Math.max(0,rest-dt);
      if (f.actionLeft>1e-8) continue;
      moveTime=Math.max(0,dt-rest);
      if (f.action==='windup' && spec.behaviorId==='gull') {
        f.action='dash'; f.actionLeft=spec.dashDuration!;
      } else {
        if (f.action==='windup') {
          const v=spec.shotSpeed!;
          r.shots.push({id:r.nextId++,x:f.x,y:f.y,vx:f.dashX!*v,vy:f.dashY!*v,radius:spec.shotRadius!,
            life:spec.shotRange!/v,damage:spec.damage});
          events.push({type:'hostileShot',targetId:f.id,x:f.targetX!,y:f.targetY!,fromX:f.x,fromY:f.y,value:spec.shotRange!/v});
        }
        f.action='walk';
      }
    }
    if (f.action==='dash') {
      const duration=Math.min(moveTime,f.actionLeft??0);
      f.x+=f.dashX!*spec.dashSpeed!*duration;f.y+=f.dashY!*spec.dashSpeed!*duration;
      if (Math.abs(f.dashX!)>.01) f.facing=Math.sign(f.dashX!);
      f.actionLeft=Math.max(0,(f.actionLeft??0)-duration);
      resolvePosts(f,spec.radius,r.ring);
      if (f.actionLeft<=1e-8) f.action='walk';
      continue;
    }
    if (Math.abs(dx)>.1) f.facing=Math.sign(dx);
    let ux=dx/dist,uy=dy/dist;
    if (spec.behaviorId==='gull' || spec.behaviorId==='jelly') {
      f.nextAttack ??= r.time+spec.interval!;
      if (spec.behaviorId==='gull' || dist<=spec.closeRange!) {
        if (f.nextAttack<=r.time+1e-8) {
          f.action='windup'; f.actionLeft=spec.windup;f.targetX=r.x;f.targetY=r.y;
          f.dashX=dist<.001?f.facing:ux;f.dashY=dist<.001?0:uy;f.nextAttack=r.time+spec.interval!;
          events.push({type:'windup',targetId:f.id,fromX:f.x,fromY:f.y,x:r.x,y:r.y,value:spec.windup});
          continue;
        }
        if (spec.behaviorId==='jelly') continue;
      }
    }
    const travel=Math.min(dist,spec.speed*moveTime);
    if (spec.behaviorId==='crab' && dist>spec.closeRange!) {
      const angle=spec.flankDegrees!*Math.PI/180*(f.id%2?1:-1);
      const x=ux*Math.cos(angle)-uy*Math.sin(angle);
      uy=ux*Math.sin(angle)+uy*Math.cos(angle);ux=x;
    } else if (spec.behaviorId==='fish') {
      const omega=PI2/spec.period!,phase=f.id*2.399963;
      const lateral=spec.amplitude!*(Math.sin(omega*r.time+phase)-Math.sin(omega*(r.time-moveTime)+phase));
      f.x-=uy*lateral;f.y+=ux*lateral;
    }
    f.x+=ux*travel;f.y+=uy*travel;
    resolvePosts(f,spec.radius,r.ring);
  }
}
export function receiveHits(r:Run,dt:number,armor:number,events:CombatEvent[],revealing=false):void {
  let damage=0,impact:Point=r,id=0;
  const source=specialHit(r);
  if(source){damage=enemyOf(source.kind).damage;impact=source;id=source.id}
  if (r.invulnerable<=0) {
    const reach=data.rules.heroRadius+maxFoeRadius;
    for(const f of nearby(r,r.x,r.y,reach)) {
      if (f.hp<=0 || f.telegraph>0 || f.action==='windup' || f.action==='shell') continue;
      if (f.rank && f.action!=='walk') continue;
      const spec=enemyOf(f.kind);
      if ((f.x-r.x)**2+(f.y-r.y)**2>(data.rules.heroRadius+spec.radius)**2) continue;
      if (spec.damage>damage || (damage===spec.damage && f.id<id)) {damage=spec.damage;impact=f;id=f.id}
    }
  }
  let write=0;
  for(const shot of r.shots) {
    const seconds=Math.min(dt,shot.life);
    const dx=shot.vx*seconds,dy=shot.vy*seconds;
    const fraction=Math.max(0,Math.min(1,((r.x-shot.x)*dx+(r.y-shot.y)*dy)/(dx*dx+dy*dy||1)));
    const sx=shot.x+dx*fraction,sy=shot.y+dy*fraction;
    if ((r.x-sx)**2+(r.y-sy)**2<=(shot.radius+data.rules.heroRadius)**2) {
      if (r.invulnerable<=0 && shot.damage>damage) {damage=shot.damage;impact=shot;id=shot.id}
      continue;
    }
    shot.x+=dx;shot.y+=dy;shot.life-=seconds;
    if (shot.life>1e-8) r.shots[write++]=shot;
  }
  r.shots.length=write;
  // Hazards and shots still advance while the engraving covers their warnings.
  if (damage<=0 || revealing) return;
  const amount=Math.max(1,damage-armor);
  r.hp=Math.max(0,r.hp-amount);r.invulnerable=data.rules.contactGrace;
  events.push({type:'hurt',x:r.x,y:r.y,fromX:impact.x,fromY:impact.y,targetId:id,value:amount});
}
