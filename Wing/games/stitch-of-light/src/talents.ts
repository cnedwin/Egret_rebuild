import { content, heroOf, strikeOf } from './data.ts';

// Stars belong to the troupe. Each run freezes its opening total so a checkpoint
// always resumes with the same attack power, movement and dodge timing.
export function talentStats(heroId: string, stars: number) {
  const hero = heroOf(heroId);
  const stats = {
    hp: hero.hp,
    light: hero.light,
    heavy: hero.heavy,
    speed: hero.speed,
    heavyEnergy: strikeOf('heavy').energy,
    dodgeCooldown: content.rules.dodge.dodgeCooldown
  };
  for (const row of content.talents) {
    if (row.heroId === heroId && stars >= row.stars) stats[row.stat] = row.to;
  }
  return stats;
}

export function unlockedTalentCount(stars: number) {
  return content.talents.filter(row => stars >= row.stars).length;
}
