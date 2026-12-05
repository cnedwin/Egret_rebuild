// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (items, companions, dialogue flags) and reads the ones it needs.

export interface Place {
  id: string;
  name: string;
  x: number;
  y: number;
  links: string[];
  /** The foe met here, if any. */
  foe: string;
}

export interface Foe {
  id: string;
  name: string;
  hp: number;
  attack: number;
  xp: number;
  gold: number;
  color: number;
}

export interface Quest {
  id: string;
  name: string;
  /** The foe to defeat to finish it; the last quest ends the game. */
  foe: string;
}

export interface Hero {
  name: string;
  hp: number;
  maxHp: number;
  attack: number;
  level: number;
  xp: number;
  gold: number;
}

export interface GameState {
  hero: Hero;
  place: string;
  places: Place[];
  foes: Foe[];
  quests: Quest[];
  done: string[];
  /** The foe being fought, with what is left of it. */
  fight: { foe: string; hp: number } | null;
  outcome: 'playing' | 'won' | 'lost';
  log: string[];
}

export const state: GameState = {
  hero: { name: '', hp: 0, maxHp: 0, attack: 0, level: 1, xp: 0, gold: 0 },
  place: '',
  places: [],
  foes: [],
  quests: [],
  done: [],
  fight: null,
  outcome: 'playing',
  log: []
};

export function place(id: string): Place | undefined {
  return state.places.find(entry => entry.id === id);
}

export function foe(id: string): Foe | undefined {
  return state.foes.find(entry => entry.id === id);
}

export function note(line: string): void {
  state.log = [line, ...state.log].slice(0, 5);
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    place: state.place,
    level: state.hero.level,
    hp: state.hero.hp,
    xp: state.hero.xp,
    gold: state.hero.gold,
    questsDone: state.done.length,
    questsTotal: state.quests.length,
    fighting: Boolean(state.fight),
    outcome: state.outcome
  };
}
