import { content, type Level } from './data.ts';
import type { GameState } from './state.ts';

export interface ResultRating {
  levelId: string;
  attempt: number;
  seconds: number;
  damage: number;
  wicks: number;
  timeMet: boolean;
  damageMet: boolean;
  wicksMet: boolean;
  stars: number;
  previousBest: number;
  gained: number;
}

export function bestStarsTotal(s: Pick<GameState, 'bestStars'>): number {
  return Object.values(s.bestStars).reduce((total, stars) => total + stars, 0);
}

/** Only the curtain's win transition commits this attempt. Checkpointed pickups stay local to the run. */
export function recordVictory(s: GameState, level: Level): void {
  if (s.outcome !== 'won' || s.levelId !== level.id || s.lastRating) return;
  const rule = content.ratings.find(row => row.levelId === level.id)!;
  const picked = level.wicks.filter(wick => s.pickedIds.includes(wick.id));
  const timeMet = s.elapsed <= rule.seconds;
  const damageMet = s.damageTaken <= rule.damage;
  const wicksMet = picked.length >= rule.wicks;
  const goals = Number(timeMet) + Number(damageMet) + Number(wicksMet);
  const stars = goals >= rule.threeGoals ? 3 : goals >= rule.twoGoals ? 2 : 1;
  const previousBest = s.bestStars[level.id] ?? 0;
  const best = Math.max(stars, previousBest);
  s.lastRating = { levelId: level.id, attempt: s.attempt, stars, previousBest, gained: best - previousBest,
    seconds: s.elapsed, damage: s.damageTaken, wicks: picked.length, timeMet, damageMet, wicksMet };
  s.bestStars[level.id] = best;
  const owned = new Set([...(s.wickBook[level.id] ?? []), ...picked.map(wick => wick.id)]);
  s.wickBook[level.id] = level.wicks.filter(wick => owned.has(wick.id)).map(wick => wick.id);
}
