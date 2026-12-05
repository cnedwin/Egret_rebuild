// The rules: what a hit does to a foe and to the hero, and what clearing a wave does.
import { state, type GameState } from './state.ts';

/** A foe struck: it loses a point, and one at none is defeated. */
export function strike(foe: { hp: number }): boolean {
  foe.hp -= 1;
  if (foe.hp > 0) return false;
  state.defeated += 1;
  state.score += 10;
  return true;
}

/** The hero struck: the last point ends the game. */
export function wound(): boolean {
  state.hp -= 1;
  if (state.hp > 0) return false;
  state.hp = 0;
  state.outcome = 'lost';
  return true;
}

/** A wave cleared opens the next, or wins the game after the last; what the game's outcome is then. */
export function clearWave(): GameState['outcome'] {
  state.score += 50;
  if (state.wave + 1 >= state.waves.length) state.outcome = 'won';
  else state.wave += 1;
  return state.outcome;
}
