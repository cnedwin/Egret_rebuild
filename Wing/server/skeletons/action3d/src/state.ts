// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (skills, gear, a boss) and reads the ones it needs.

export interface Wave {
  id: string;
  name: string;
  count: number;
  speed: number;
  hp: number;
}

export interface GameState {
  waves: Wave[];
  wave: number;
  hp: number;
  maxHp: number;
  score: number;
  defeated: number;
  outcome: 'playing' | 'won' | 'lost';
}

export const state: GameState = {
  waves: [],
  wave: 0,
  hp: 10,
  maxHp: 10,
  score: 0,
  defeated: 0,
  outcome: 'playing'
};

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    wave: state.wave + 1,
    waves: state.waves.length,
    hp: state.hp,
    score: state.score,
    defeated: state.defeated,
    outcome: state.outcome
  };
}
