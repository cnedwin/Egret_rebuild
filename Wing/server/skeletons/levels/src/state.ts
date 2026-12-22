// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (power-ups, unlocks, a shop) and reads the ones it needs.

export interface Level {
  id: string;
  name: string;
  /** The level drawn in characters: # wall, P start, o pickup, x hazard, e enemy, G goal, . floor. */
  map: string[];
}

/** A point of a level, in tiles from its top left corner: the middle of its first tile is 0.5, 0.5. */
export interface Spot {
  x: number;
  y: number;
}

/** A thing of a level, as the upright square it takes up, a round one too: its middle, and half of its side. */
export interface Thing extends Spot {
  half: number;
}

/** A level as it is played: its map, and where everything stands now. */
export interface Board {
  map: string[];
  player: Thing;
  /** Where the player starts, and comes back to when hurt. */
  start: Spot;
  pickups: Thing[];
  hazards: Thing[];
  /** An enemy goes right while its `way` is 1, and left while it is -1. */
  enemies: (Thing & { way: number })[];
  goal: Thing | null;
  /** The seconds for which nothing hurts the player yet. */
  safeFor: number;
}

export interface GameState {
  levels: Level[];
  level: number;
  board: Board;
  /** How fast the player goes, in tiles a second. */
  speed: number;
  lives: number;
  score: number;
  picked: number;
  outcome: 'playing' | 'won' | 'lost';
}

export const state: GameState = {
  levels: [],
  level: 0,
  board: {
    map: [],
    player: { x: 0, y: 0, half: 0 },
    start: { x: 0, y: 0 },
    pickups: [],
    hazards: [],
    enemies: [],
    goal: null,
    safeFor: 0
  },
  speed: 4,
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
