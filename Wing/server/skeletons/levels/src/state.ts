// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (power-ups, unlocks, a shop) and reads the ones it needs.

export interface Level {
  id: string;
  name: string;
  /** The level drawn in characters: # wall, P start, o pickup, x hazard, e enemy, G goal, . floor. */
  map: string[];
}

export interface GameState {
  levels: Level[];
  level: number;
  lives: number;
  score: number;
  picked: number;
  outcome: 'playing' | 'won' | 'lost';
}

export const state: GameState = {
  levels: [],
  level: 0,
  lives: 3,
  score: 0,
  picked: 0,
  outcome: 'playing'
};

export function currentLevel(): Level | undefined {
  return state.levels[state.level];
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    level: state.level + 1,
    levels: state.levels.length,
    lives: state.lives,
    score: state.score,
    picked: state.picked,
    outcome: state.outcome
  };
}
