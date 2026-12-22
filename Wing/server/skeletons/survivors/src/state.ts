// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (forms of the hero, sea states, treasures, fusions of weapons) and reads the
// ones it needs.

/**
 * A weapon that fires by itself: 'bolt' shoots at the nearest foe in range, 'orbit' circles the hero and strikes what
 * it touches, 'nova' strikes every foe near the hero at once.
 */
export interface Weapon {
  id: string;
  name: string;
  kind: 'bolt' | 'orbit' | 'nova';
  damage: number;
  /** Seconds between shots, or between strikes on one foe for an orbit. */
  cooldown: number;
  range: number;
  price: number;
  color: number;
}

/** A wave: how many foes come in its time, how hard they are, and whether a boss leads it. */
export interface Wave {
  name: string;
  count: number;
  hp: number;
  speed: number;
  boss: boolean;
}

/** A weapon the hero carries, at its level: buying it again raises the level. */
export interface Owned {
  id: string;
  level: number;
}

/** A place on the field, in the stage's units. */
export interface Spot {
  x: number;
  y: number;
}

export interface Foe extends Spot {
  hp: number;
  speed: number;
  boss: boolean;
  /** When each orbiting weapon may strike this foe again, by the wave's time. */
  struck: Record<string, number>;
}

/** A shot on its way: how far it goes in a second, and the seconds it still flies. */
export interface Bolt extends Spot {
  dx: number;
  dy: number;
  damage: number;
  color: number;
  life: number;
}

/** A wave as it is fought: the hero, and what is on the field with it now. */
export interface Field {
  hero: Spot;
  /** The seconds for which nothing hurts the hero yet. */
  safeFor: number;
  foes: Foe[];
  /** How many of the wave's foes have come so far. */
  spawned: number;
  /** The seconds until each weapon carried may fire again. */
  ready: Record<string, number>;
  bolts: Bolt[];
  /** The orbiting weapons carried, each where it is on its way round the hero. */
  orbits: (Spot & { id: string; color: number })[];
  pearls: Spot[];
}

export interface GameState {
  weapons: Weapon[];
  waves: Wave[];
  starter: string;
  owned: Owned[];
  /** The wave fought, from 0, and the seconds it has run of its length. */
  wave: number;
  waveTime: number;
  waveLength: number;
  field: Field;
  /** How fast the hero goes, in the stage's units a second, and how many foes may be on the field at once. */
  speed: number;
  maxFoes: number;
  hp: number;
  maxHp: number;
  pearls: number;
  kills: number;
  picked: number;
  bought: number;
  /** The weapons the market offers between waves, by id, and what a new offer costs. */
  offers: string[];
  rerollPrice: number;
  record: { runs: number; wins: number; furthest: number };
  outcome: 'playing' | 'won' | 'lost';
  log: string[];
}

export const state: GameState = {
  weapons: [],
  waves: [],
  starter: '',
  owned: [],
  wave: 0,
  waveTime: 0,
  waveLength: 15,
  field: { hero: { x: 0, y: 0 }, safeFor: 0, foes: [], spawned: 0, ready: {}, bolts: [], orbits: [], pearls: [] },
  speed: 180,
  maxFoes: 120,
  hp: 0,
  maxHp: 100,
  pearls: 0,
  kills: 0,
  picked: 0,
  bought: 0,
  offers: [],
  rerollPrice: 2,
  record: { runs: 0, wins: 0, furthest: 0 },
  outcome: 'playing',
  log: []
};

export function weaponOf(id: string): Weapon | undefined {
  return state.weapons.find(weapon => weapon.id === id);
}

export function note(line: string): void {
  state.log = [line, ...state.log].slice(0, 5);
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    wave: state.wave + 1,
    waveTime: Math.round(state.waveTime * 10) / 10,
    kills: state.kills,
    picked: state.picked,
    pearls: state.pearls,
    bought: state.bought,
    power: state.owned.reduce((sum, weapon) => sum + weapon.level, 0),
    alive: state.field.foes.length,
    hp: state.hp,
    outcome: state.outcome
  };
}
