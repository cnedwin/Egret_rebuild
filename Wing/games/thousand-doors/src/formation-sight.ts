import { content,type Point } from './data.ts';
import type { Enemy } from './state.ts';

/** The rules commit an entire rank (including sidesteps) in one operation.
 * Compare visible feet to the committed cells, even on the very same tick. */
export function formationAtRest(enemies:readonly Enemy[],cell:(e:Enemy)=>Point,
  feet:(id:string)=>Point|undefined):boolean {
  return enemies.every(enemy=>{
    if(enemy.hp<=0) return true;
    const target=cell(enemy),printed=feet(enemy.id);
    return !!printed && Math.abs(printed.x-target.x)<.001 && Math.abs(printed.y-target.y)<.001;
  });
}

/** A short thumb motion steers the existing ray. By 64 stage pixels the drag
 * points directly along its stroke, retaining the full-length aiming gesture. */
export function thumbBearing(initial:number,dx:number,dy:number):number {
  const anchor=Math.max(0,content.rules.thumbAnchor-Math.hypot(dx,dy));
  const radians=initial*Math.PI/180;
  return Math.atan2(dx+Math.sin(radians)*anchor,-dy+Math.cos(radians)*anchor)*180/Math.PI;
}

/** A ray only predicts straight segments. Suppress certainty from the first segment
 * that can steer or touch the rotor at any phase, including a graze between ticks.
 * Keep the expert solver and the actual projectile motion independent of the HUD. */
export function sightGuide<T extends {points:Point[];dynamicFrom:number;dynamic:boolean}>(guide:T,tubeId:string):T {
  const tube=content.tubes[tubeId], rotor=content.arena.rotor;
  const reach=Math.hypot(rotor.width,rotor.height)/2+content.rules.radius;
  const steersAfter=tube?.seekRadius && tube.turnDegrees ? (content.evolvedTubes[tubeId]?0:1) : Infinity;
  for(let i=0;i+1<guide.points.length;i++){
    if(guide.dynamicFrom>=0 && i>=guide.dynamicFrom)break;
    const a=guide.points[i],b=guide.points[i+1];
    const dx=b.x-a.x,dy=b.y-a.y,rx=rotor.x-a.x,ry=rotor.y-a.y;
    const t=Math.max(0,Math.min(1,(dx*rx+dy*ry)/(dx*dx+dy*dy||1)));
    if(i>=steersAfter || Math.hypot(rx-t*dx,ry-t*dy)<=reach)
      return {...guide,dynamicFrom:i,dynamic:true};
  }
  return guide;
}

/** Keep the pointer on the first live body reached by the visible, deterministic part of the ray. */
export function paperTarget(guide:{enemyId:string|null;dynamic:boolean;entry:boolean}, enemies:readonly Enemy[]){
  if(!guide.enemyId||guide.dynamic||guide.entry)return;
  return enemies.find(enemy=>enemy.hp>0&&enemy.id===guide.enemyId);
}
