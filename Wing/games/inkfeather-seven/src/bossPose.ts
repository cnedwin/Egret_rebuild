import type { Object3D, PlayThing3D } from '@egret/3d';
import type { FoeBehavior } from './content.ts';
import type { Enemy } from './state.ts';

interface BossRig {
  weapon?: Object3D;
  left?: Object3D;
  right?: Object3D;
  split?: Object3D;
  mask?: Object3D;
}
const rigs = new WeakMap<PlayThing3D, BossRig>();

/** Named pivots move the authored fallback. Whole-actor shifts and Wing's
 * attack/hit/die clips also carry the timing through a replaced model slot. */
export function poseBoss(body: PlayThing3D, e: Enemy, behavior: FoeBehavior, tick: number, time: number) {
  let rig = rigs.get(body);
  if (!rig) {
    const joint = (name: string) => body.node.getObjectByName(name) ?? undefined;
    rig = { weapon: joint('boss-weapon'), left: joint('boss-arm-left'), right: joint('boss-arm-right'), split: joint('boss-fissure'), mask: joint('boss-mask') };
    rigs.set(body, rig);
  }
  const ready = e.windup > 0, recovery = !ready && e.recoverUntil > tick;
  const phaseTwo = e.bossPhase === 2;
  const t = ready ? Math.max(0, Math.min(1, 1 - e.windup / Math.max(1, e.bossTellTicks ?? 1))) : 0;
  const raise = ready ? .19 + .81 * Math.sin(t * Math.PI * .51) : 0;
  const step = ready || recovery ? 0 : Math.sin(time * (behavior === 'reed' ? 5.6 : 3.7) + e.id);
  // During recovery the armour stays down and the body goes still. The slow
  // tilt into the windup is legible without rumble, screen flashes or sound.
  body.y = Math.abs(step) * (behavior === 'reed' ? .095 : .045);
  body.scaleY = recovery ? .91 : 1;
  body.rotationZ = step * (behavior === 'reed' ? 4.2 : 2.1);
  if (behavior === 'reed') {
    const back = e.bossMove === 'reedBack';
    body.rotationX = recovery ? 12 : -12 * raise;
    rig.weapon?.setRotation(recovery ? .86 : -.36 * raise, 0, (back ? -1 : 1) * (.15 + .30 * raise));
    rig.weapon?.setScale(phaseTwo ? 1.33 : 1, 1, phaseTwo ? 1.12 : 1);
  } else if (behavior === 'eave') {
    const dropping = e.bossMove === 'eaveDrop';
    body.rotationX = recovery ? 5 : -8 * raise;
    rig.weapon?.setRotation(recovery ? .22 : (dropping ? -.46 : -.31) * raise, 0, .052 * step);
    rig.weapon?.setScale(phaseTwo ? 1.12 : 1, phaseTwo ? 1.13 : 1, 1);
  } else {
    const slam = e.bossMove === 'inkstone';
    // Preserve the last part of the telegraph. Both hands arrive on the
    // damage tick, then the mask dips behind the sleeve during the recoil.
    const fall = slam && ready ? Math.max(0, 1 - e.windup / 6) : 0;
    const reach = raise * (1 - fall * fall * fall);
    const lean = ready ? Math.sin(t * Math.PI) : 0;
    body.rotationX = recovery ? 9 : -9 * reach + 4 * fall;
    rig.mask?.setRotation(recovery ? .17 : .076 * lean - .119 * reach,
      .031 * step - .071 * lean, -.023 * step + .095 * lean);
    for (const [side, arm] of [[-1, rig.left], [1, rig.right]] as const) {
      // Open the palms outside the mask before a slam, visible even from behind the hero.
      const throwOut = .075 + (slam ? .49 : .255) * reach + .079 * lean * side;
      arm?.setRotation(recovery ? .25 : -(slam ? 1.51 : .66) * reach + side * .16 * lean,
        side * (.18 * lean - .135 * reach), side * (throwOut + step * .029));
    }
    rig.split?.setScale(phaseTwo ? 1.96 : .81, phaseTwo ? 1.14 : .96, phaseTwo ? 1.13 : 1);
  }
}
