// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (resources, people, diplomacy) and reads the ones it needs.

export interface Faction {
  id: string;
  name: string;
  color: number;
  ai: boolean;
}

export interface Region {
  id: string;
  name: string;
  x: number;
  y: number;
  owner: string;
  food: number;
  troops: number;
  links: string[];
}

export interface Leader {
  id: string;
  name: string;
  faction: string;
  region: string;
  might: number;
}

/** A battle waiting to be fought: the battle scene reads it and writes its outcome back through the rules. */
export interface Battle {
  from: string;
  to: string;
  attacker: string;
  defender: string;
  attackers: number;
  defenders: number;
}

export interface GameState {
  turn: number;
  maxTurns: number;
  player: string;
  factions: Faction[];
  regions: Region[];
  leaders: Leader[];
  selected: string | null;
  battle: Battle | null;
  winner: string | null;
  log: string[];
}

export const state: GameState = {
  turn: 1,
  maxTurns: 30,
  player: '',
  factions: [],
  regions: [],
  leaders: [],
  selected: null,
  battle: null,
  winner: null,
  log: []
};

export function region(id: string | null): Region | undefined {
  return state.regions.find(entry => entry.id === id);
}

export function faction(id: string): Faction | undefined {
  return state.factions.find(entry => entry.id === id);
}

export function note(line: string): void {
  state.log = [line, ...state.log].slice(0, 6);
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  const owned = state.regions.filter(entry => entry.owner === state.player);
  return {
    turn: state.turn,
    regionsOwned: owned.length,
    regionsTotal: state.regions.length,
    food: owned.reduce((sum, entry) => sum + entry.food, 0),
    troops: owned.reduce((sum, entry) => sum + entry.troops, 0),
    factionsLeft: new Set(state.regions.map(entry => entry.owner)).size,
    winner: state.winner,
    outcome: state.winner ? (state.winner === state.player ? 'won' : 'lost') : 'playing'
  };
}
