/** 从武器阶位和被动强化计算战斗属性。 */
import type { Content, Passive } from './content.ts';
import type { Run } from './state.ts';

export function passive(r: Pick<Run,'passives'>, c: Content, effect: Passive['effect']): number {
  let total = 0;
  for (const row of c.passiveEffects[effect] ?? []) total += (r.passives[row.id] || 0) * row.amount;
  return total;
}

export function rawPower(r: Run, c: Content, weapon: string): number {
  const rank = r.weapons[weapon];
  const multiplier = c.weaponRanks.find(row => row.rank === rank)!.multiplier;
  return c.weapons[weapon].damage * multiplier * (1 + passive(r, c, 'damage'));
}
