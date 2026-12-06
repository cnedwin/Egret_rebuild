import { data, characterFor } from './data.ts';
import type { Run } from './state.ts';

export function campBonuses(ranks:Record<string,number>) {
  const result={hp:0,speed:0,damage:0,cooldown:0,armor:0,pickup:0,xp:0,regen:0};
  for(const row of data.metaUpgrades)result[row.stat]+=(ranks[row.id]??0)*row.amount;
  return result;
}

/** Read the actual loadout. Factors on reach, radius, damage and cooldown multiply the weapon table. */
export function runStats(run: Run) {
  const camp=campBonuses(run.campRanks);
  const c=characterFor(run.characterId);
  const moving=c.movingBonus && run.movingSeconds+1e-8>=c.movingDelay?c.movingBonus:0;
  const bonus = { ...camp,range:0,area:c.bonusArea,speed:camp.speed+moving,cooldown:-camp.cooldown };
  for (const passive of data.passives) {
    const rank = run.passives[passive.id] ?? 0;
    bonus[passive.stat] += rank * passive.amount;
  }
  return {
    bonusJump:c.bonusJump,
    hp: data.rules.hp+camp.hp,
    xp: 1+camp.xp,
    range: 1 + bonus.range,
    area: 1 + bonus.area,
    damage: 1 + bonus.damage,
    cooldown: Math.max(data.rules.minCooldownFactor, 1 + bonus.cooldown),
    walkSpeed: Math.min(data.rules.maxWalkSpeed, data.rules.walkSpeed * (1 + bonus.speed)),
    regen: bonus.regen,
    armor: bonus.armor,
    pickRadius: data.rules.pickRadius + bonus.pickup
  };
}
