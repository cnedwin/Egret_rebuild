// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (weapons to switch, grenades, loot by rarity, crouching and sprinting) and
// reads the ones it needs.

/** A place on the ground: x across, z away from the start (less is further). */
export interface Spot {
  x: number;
  z: number;
}

/** An objective: a place to reach and hold until it is done, as a terminal downloads. */
export interface Objective extends Spot {
  name: string;
}

/** Cover on the ground: a crate the player cannot walk through. */
export interface Cover extends Spot {
  size: number;
}

/** A kind of foe: its health, how fast it comes, and how it fires back. */
export interface FoeKind {
  id: string;
  name: string;
  hp: number;
  speed: number;
  damage: number;
  range: number;
  cooldown: number;
  color: number;
}

/** Foes that come at a time of the mission, near the objective the player makes for then. */
export interface Wave {
  at: number;
  kind: string;
  count: number;
}

export interface GameState {
  objectives: Objective[];
  cover: Cover[];
  foeKinds: FoeKind[];
  waves: Wave[];
  start: Spot;
  exit: Spot;
  /** How many objectives are done, and the seconds the next has been held. */
  done: number;
  held: number;
  holdSeconds: number;
  hp: number;
  maxHp: number;
  ammo: number;
  clip: number;
  kills: number;
  shots: number;
  hits: number;
  time: number;
  outcome: 'playing' | 'won' | 'lost';
  record: { runs: number; wins: number; best: number };
}

export const state: GameState = {
  objectives: [],
  cover: [],
  foeKinds: [],
  waves: [],
  start: { x: 0, z: 12 },
  exit: { x: 0, z: -52 },
  done: 0,
  held: 0,
  holdSeconds: 3,
  hp: 100,
  maxHp: 100,
  ammo: 30,
  clip: 30,
  kills: 0,
  shots: 0,
  hits: 0,
  time: 0,
  outcome: 'playing',
  record: { runs: 0, wins: 0, best: 0 }
};

/** Where the player makes for now: the next objective, or the exit once every objective is done. */
export function goal(): Spot {
  return state.objectives[state.done] ?? state.exit;
}

export function foeKindOf(id: string): FoeKind | undefined {
  return state.foeKinds.find(kind => kind.id === id);
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    done: state.done,
    held: Math.round(state.held * 10) / 10,
    kills: state.kills,
    shots: state.shots,
    hits: state.hits,
    hp: state.hp,
    ammo: state.ammo,
    time: Math.round(state.time),
    outcome: state.outcome
  };
}
