// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (relics, statuses, a map of fights, the elements of a board) and reads the
// ones it needs.

/** A card: what it costs, what it does and how much. */
export interface Card {
  id: string;
  name: string;
  cost: number;
  /** 'attack' deals its value, 'block' stops that much of the next blows, 'draw' draws that many cards. */
  kind: 'attack' | 'block' | 'draw';
  value: number;
  color: number;
}

/** A foe's move: what it does on its turn, and how much. */
export interface Move {
  kind: 'attack' | 'block';
  value: number;
}

/** A foe: its health and its moves, made in turn. */
export interface Foe {
  id: string;
  name: string;
  hp: number;
  moves: Move[];
  color: number;
}

export interface GameState {
  cards: Card[];
  foes: Foe[];
  /** The cards a run starts its deck with, by id. */
  starter: string[];
  /** The player's deck, by id: a reward adds a card to it. */
  deck: string[];
  drawPile: string[];
  hand: string[];
  discard: string[];
  handSize: number;
  energy: number;
  maxEnergy: number;
  hp: number;
  maxHp: number;
  block: number;
  foe: Foe | null;
  foeHp: number;
  foeBlock: number;
  /** Which of its moves the foe makes next: the player sees it as the foe's intent. */
  move: number;
  battle: number;
  battles: number;
  turn: number;
  played: number;
  dealt: number;
  taken: number;
  /** The cards offered after a won battle: one may be taken into the deck. */
  rewards: string[];
  /** Whether the battle is over, won or lost, and its screen waits to move on. */
  battleOver: boolean;
  record: { runs: number; wins: number; furthest: number };
  outcome: 'playing' | 'won' | 'lost';
  log: string[];
}

export const state: GameState = {
  cards: [],
  foes: [],
  starter: [],
  deck: [],
  drawPile: [],
  hand: [],
  discard: [],
  handSize: 5,
  energy: 0,
  maxEnergy: 3,
  hp: 0,
  maxHp: 60,
  block: 0,
  foe: null,
  foeHp: 0,
  foeBlock: 0,
  move: 0,
  battle: 1,
  battles: 3,
  turn: 0,
  played: 0,
  dealt: 0,
  taken: 0,
  rewards: [],
  battleOver: false,
  record: { runs: 0, wins: 0, furthest: 0 },
  outcome: 'playing',
  log: []
};

export function cardOf(id: string): Card | undefined {
  return state.cards.find(card => card.id === id);
}

/** The move the foe makes on its next turn. */
export function intent(): Move | undefined {
  const moves = state.foe?.moves ?? [];
  return moves.length ? moves[state.move % moves.length] : undefined;
}

export function note(line: string): void {
  state.log = [line, ...state.log].slice(0, 5);
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    battle: state.battle,
    turn: state.turn,
    played: state.played,
    dealt: state.dealt,
    taken: state.taken,
    hp: state.hp,
    foeHp: state.foeHp,
    energy: state.energy,
    deckSize: state.deck.length,
    outcome: state.outcome
  };
}
