import {content,enemyKind} from '../data.ts';
import { interrupt } from './packing.ts';
import type {GameState,Guard,Spot} from '../state.ts';
import {angleDiff,angleTo,distance,visible,wallDistance} from './geometry.ts';

/** 同一个三角扇同时作为地面警示与落击判区。在障碍拐角两侧插入射线，保留墙后阴影。 */
export function strikeOutline(g:Guard):Spot[]{
  const kind=enemyKind(g.kind),radius=g.pulse?kind.pulseRange:kind.range+.24;
  const half=(g.pulse?360:kind.strikeArc)*Math.PI/360,axis=g.aimAngle??g.angle;
  const steps=Math.ceil(half*2/(Math.PI/60));
  const angles=Array.from({length:steps+1},(_,i)=>-half+2*half*i/steps);
  for(const wall of content.map.walls){
    for(const x of [wall.x-wall.w/2,wall.x+wall.w/2])for(const z of [wall.z-wall.d/2,wall.z+wall.d/2]){
      if(Math.hypot(x-g.x,z-g.z)>radius)continue;
      const a=angleDiff(angleTo(g,{x,z}),axis);
      for(const offset of [-.0001,0,.0001])if(Math.abs(a+offset)<half)angles.push(a+offset);
    }
  }
  return angles.sort((a,b)=>a-b).map(a=>{
    const bearing=axis+a,length=wallDistance(g,bearing,radius);
    return {x:Math.sin(bearing)*length,z:Math.cos(bearing)*length};
  });
}
function insideStrike(g:Guard,target:Spot){
  const points=strikeOutline(g),x=target.x-g.x,z=target.z-g.z;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],area=b.x*a.z-b.z*a.x;
    if(area<=1e-10)continue;
    const u=b.x*z-b.z*x,v=x*a.z-z*a.x;
    if(u>=-1e-9 && v>=-1e-9 && u+v<=area+1e-9)return true;
  }
  return false;
}

/** Called at impact and while the wind-up is visible in the notebook. */
export function strikeReaches(g:Guard,target:Spot){
  if(g.hp<=0)return false;
  const k=enemyKind(g.kind),d=distance(g,target);
  if(d>(g.pulse?k.pulseRange:k.range+.24))return false;
  if(k.strikeArc)return insideStrike(g,target);
  if(d>=k.sight || !visible(g,target))return false;
  return !k.aimWidth || Math.abs(angleDiff(angleTo(g,target),g.aimAngle??g.angle))<=Math.atan2(k.aimWidth,Math.max(.01,d));
}

export function damagePlayer(s: GameState, amount: number): boolean {
  const p = content.salvager;
  if (s.stance === 'roll' && s.rollAge >= p.immuneStart && s.rollAge < p.immuneEnd)
    return false;
  s.player.hp = Math.max(0, s.player.hp - Math.ceil(amount*(100-s.fieldGear.armor)/100));
  interrupt(s);
  return true;
}
