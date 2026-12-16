import { bossOf, enemyOf, heroOf, ultimateOf } from './data.ts';
import { damageBoss } from './boss.ts';
import { DT } from './movement.ts';
import type { FrameEvent } from './rules.ts';
import type { GameState } from './state.ts';

// The stage, combat and checkpoint all use this one clock. Bounds are measured
// from the cast's planted foot, even when the projection crosses the screen.
export function startUltimate(s: GameState, move: number, events: FrameEvent[]) {
  const p = s.player, art = ultimateOf(heroOf(s.heroId).ultimateId);
  if (s.ultimate || p.energy !== art.cost) return;
  p.energy -= art.cost;
  p.facing = Math.sign(move) || p.facing;
  s.ultimate = {id: art.id, age: 0, nextHit: 0, x: p.x, y: p.y, facing: p.facing};
  s.lastUltimateId = art.id;
  p.attack = null;
  p.dodgeTime = 0;
  delete p.liftTick;
  p.push = p.vx = p.vy = 0;
  p.jumpBuffer = 0;
  events.push({type: 'ultimate', id: art.id, kind: s.heroId, x: p.x, y: p.y});
}

export function advanceUltimate(s: GameState, events: FrameEvent[]) {
  const cast = s.ultimate;
  if (!cast) return;
  const art = ultimateOf(cast.id);
  cast.age += DT;
  while (cast.nextHit < art.pulses.length && cast.age + 1e-9 >= art.pulses[cast.nextHit].at) {
    const pulse = art.pulses[cast.nextHit++];
    const targets = s.boss ? [...s.foes, s.boss] : s.foes;
    for (const foe of targets) {
      if (foe.hp <= 0) continue;
      const body = 'kind' in foe ? enemyOf(foe.kind) : bossOf(foe.id), dx = (foe.x - cast.x) * cast.facing;
      if (dx + body.width / 2 < -art.back || dx - body.width / 2 > art.front ||
          foe.y < cast.y - art.height || foe.y - body.height > cast.y) continue;
      if (!('kind' in foe)) {
        const amount = damageBoss(s, pulse.damage, 0, events);
        if (amount > 0) {
          const impact = {id:foe.id, kind:foe.id, x:foe.x, y:foe.y, amount, combo:cast.nextHit};
          events.push({type:'trioHit',...impact});
          if (foe.hp === 0) events.push({type:'trioShred',...impact});
        }
        continue;
      }
      const amount = Math.min(foe.hp, pulse.damage);
      foe.hp -= amount;
      const impact = {id: foe.id, kind: foe.kind, x: foe.x, y: foe.y, amount, combo: cast.nextHit};
      events.push({type: 'trioHit', ...impact});
      if (foe.hp === 0) {
        foe.intent = 'dead';
        events.push({type: 'trioShred', ...impact});
      }
    }
  }
  if (cast.age + 1e-9 >= art.duration) s.ultimate = null;
}

/** Static prints and fewer paper chips keep all three damage beats readable. */
export function trioMotion(reduced: boolean) {
  return { travel: !reduced, chips: reduced ? 6 : 18 };
}
