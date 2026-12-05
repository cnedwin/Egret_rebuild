// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (staff, recipes, reputation) and reads the ones it needs.

export interface Item {
  id: string;
  name: string;
  cost: number;
  price: number;
  color: number;
}

export interface Upgrade {
  id: string;
  name: string;
  cost: number;
  /** What a level of it adds: more customers a day, more stock held, or more paid per sale. */
  kind: 'customers' | 'storage' | 'price';
  amount: number;
}

export interface GameState {
  day: number;
  maxDays: number;
  money: number;
  goal: number;
  items: Item[];
  upgrades: Upgrade[];
  stock: Record<string, number>;
  levels: Record<string, number>;
  served: number;
  missed: number;
  earnedToday: number;
  outcome: 'playing' | 'won' | 'lost';
  log: string[];
}

export const state: GameState = {
  day: 1,
  maxDays: 10,
  money: 0,
  goal: 0,
  items: [],
  upgrades: [],
  stock: {},
  levels: {},
  served: 0,
  missed: 0,
  earnedToday: 0,
  outcome: 'playing',
  log: []
};

export function item(id: string): Item | undefined {
  return state.items.find(entry => entry.id === id);
}

export function level(id: string): number {
  return state.levels[id] || 0;
}

/** What an upgrade of a kind adds, over all its levels. */
export function bonus(kind: Upgrade['kind']): number {
  return state.upgrades.filter(entry => entry.kind === kind).reduce((sum, entry) => sum + level(entry.id) * entry.amount, 0);
}

export function note(line: string): void {
  state.log = [line, ...state.log].slice(0, 5);
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    day: state.day,
    money: state.money,
    goal: state.goal,
    stock: Object.values(state.stock).reduce((sum, count) => sum + count, 0),
    served: state.served,
    missed: state.missed,
    upgrades: Object.values(state.levels).reduce((sum, count) => sum + count, 0),
    outcome: state.outcome
  };
}
