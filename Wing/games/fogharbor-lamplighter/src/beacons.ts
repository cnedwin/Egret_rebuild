import type { CombatEvent } from './rules.ts';
import type { Run } from './state.ts';

// Inside the original low-water mark of both harbors, clear of every solid post.
// East catches the first horizontal run. The two longer detours can be saved for trouble.
export const beacons = [{x:192,y:20},{x:-306,y:-70},{x:18,y:170}] as const;
export const borrowRadius = 56;
export const crossingSeconds = 4.8;
const guardSeconds = 1.6;

export function litCount(r:Run):number {
  const [a,b,c]=r.litAt;
  return Number(a>0)+Number(b>0)+Number(c>0);
}

export function guardLeft(r:Run):number {
  const [a,b,c]=r.litAt;
  const last=Math.max(a,b,c);
  if (!last) return 0;
  return Math.max(0,last+(a && b && c ? crossingSeconds : guardSeconds)-r.time);
}

// A carried light protects the keeper on the step that enters the circle.
// A star that arrives later in that step can also kindle a cold beacon, never revive a fallen keeper.
export function borrowFire(r:Run,events:CombatEvent[]):void {
  if (!r.ember || r.hp<=0) return;
  for (let i=0;i<beacons.length;i++) {
    const {x,y}=beacons[i];
    if (r.litAt[i] || (r.x-x)**2+(r.y-y)**2>borrowRadius**2) continue;
    r.ember=false;
    r.litAt[i]=r.time;
    r.invulnerable=Math.max(r.invulnerable,guardLeft(r));
    events.push({type:'beacon',x,y,value:litCount(r),fromX:r.x,fromY:r.y});
    return;
  }
}
