import { drumBeat, drumWindow, frontRank } from './projectiles.ts';
import { content } from './data.ts';
import type { Enemy, Projectile } from './state.ts';

export const clamp=(v:number)=>Math.min(1,Math.max(0,v));
export function smooth(v:number){
  const u=clamp(v);
  return u*u*(3-2*u);
}

// 这几个量只驱动剪纸，不写回弹体。读档进鼓窗也能还原举槌和收身，不重放敲鼓。
export function rhythm(p:Projectile|undefined,enemies:Enemy[],celebrating:boolean){
  const count=p?.guided && p.generation===0?p.bounces:0;
  const ready=!!p && drumWindow(p) && enemies.length>0;
  const locked=ready && p.drumRow!==undefined;
  return {
    count:celebrating?content.rules.maxBounces:count,
    tension:ready&&!locked?1:.62*smooth(count/drumBeat())*Number(!locked),
    row:ready?(p.drumRow??frontRank(enemies)):-1,
    locked
  };
}
export type Rhythm=ReturnType<typeof rhythm>;

// 前几帧压紧，再反向回弹，让出满响原有的逐列抛物线。正值代表压缩。
export function paperImpact(age:number){
  if(age<0 || age>=.32) return 0;
  if(age<.054) return .38+.62*smooth(age/.054);
  if(age<.145) return 1-1.45*smooth((age-.054)/.091);
  return -.45*(1-smooth((age-.145)/.175));
}

// 存活的纸偶在原有落地帧收回横向位移与转角，脚底不会从抛物线末端跳回格位。
export function landingTurn(age:number,turn:number){
  const {apexUntil,fall}=content.rules.signature;
  return turn*(1-smooth((age-apexUntil)/fall));
}

// 每边各四枚，分组跟随真实响数。木叶只在栏杆厚度内伸展。
export const flowerStops=8;
export function railPetal(i:number,progress:number,limit:number){
  const fraction=clamp((progress*flowerStops)/Math.max(1,limit)-i);
  return smooth(fraction);
}
