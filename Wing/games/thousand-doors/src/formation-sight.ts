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
