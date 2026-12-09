/** 按固定战步依次推进入岛战斗的各个系统，并裁决胜负。 */
import type { Content } from './content.ts';
import { forExpedition } from './content.ts';
import type { Run } from './state.ts';
import { moveHero, type MoveInput } from './movement.ts';
import type { CombatEvent } from './combat.ts';
import { tide } from './tides.ts';
import { holdSurroundSeat, musterSurround, separateCrowd } from './hordeGrid.ts';
import { advanceArts } from './arts.ts';
import { advanceGrowth, choose } from './growth.ts';
import { actEnemy, advanceHazards } from './hunt.ts';
export type { MoveInput } from './movement.ts';
export type { CombatEvent, CombatKind } from './combat.ts';

export function step(r: Run, c: Content, input: MoveInput): CombatEvent[] {
  if (r.mapId !== c.map.id || r.difficultyId !== c.normal.id) c = forExpedition(c, r.mapId, r.difficultyId);
  const events: CombatEvent[] = [];
  if (r.outcome !== 'playing')
    return events;
  if (r.offers.length) {
    if (input.pick) choose(r, c, input.pick);
    return events;
  }
  r.tick++;
  if (r.combo && r.tick > r.comboUntil) { r.combo = 0; r.comboTier = 0; }
  moveHero(r, c, input, events);
  tide(r, c, events);
  r.peakHordeSize = Math.max(r.peakHordeSize, r.enemies.length);
  musterSurround(r,c);
  for (const e of r.enemies)
    if (!r.surround?.active || !holdSurroundSeat(r,c,e)) actEnemy(r, c, e, events);
  separateCrowd(r,c);
  advanceHazards(r, c, events);
  advanceArts(r, c, events);
  if (r.hp <= 0 && r.outcome === 'playing')
    r.outcome = 'lost';
  if (r.outcome === 'playing') advanceGrowth(r, c, events);
  return events;
}
