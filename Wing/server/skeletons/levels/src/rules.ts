// The rules: what a pickup is worth, what a hit costs, and what reaching the goal does.
import { state } from './state.ts';

export function pickUp(worth = 10): void {
  state.picked += 1;
  state.score += worth;
}

/** A hit costs a life; the last one ends the game. */
export function hurt(): boolean {
  state.lives -= 1;
  if (state.lives <= 0) {
    state.lives = 0;
    state.outcome = 'lost';
    return true;
  }
  return false;
}

/** Reaching the goal opens the next level, or wins the game after the last. */
export function reachGoal(): void {
  state.score += 50;
  if (state.level + 1 >= state.levels.length) state.outcome = 'won';
  else state.level += 1;
}
