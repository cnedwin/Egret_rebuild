// The state of the whole game: everything its systems read and change. Scenes draw it; rules change it.
// A later system adds its own fields here (melds, flowers, a wall, bets) and reads the ones it needs.

/** A piece of the game: a card or a tile, of a suit and a rank. */
export interface Piece {
  suit: string;
  rank: number;
}

export interface Suit {
  id: string;
  name: string;
  color: number;
}

/** A seat at the table: the player's, or a computer player's with its style of play. */
export interface Seat {
  id: string;
  name: string;
  /**
   * How a computer player chooses: 'careful' sheds its highest first, 'eager' plays at once, 'collector' keeps one
   * suit. 'player' is the player's own seat, and how the game plays it when it plays itself.
   */
  style: 'player' | 'careful' | 'eager' | 'collector';
  color: number;
}

export interface GameState {
  seats: Seat[];
  suits: Suit[];
  ranks: number;
  handSize: number;
  deck: Piece[];
  hands: Piece[][];
  pile: Piece[];
  turn: number;
  dealer: number;
  scores: number[];
  hand: number;
  handsPerGame: number;
  played: number;
  drawn: number;
  /** Who emptied their hand in the hand just played, or -1 for a hand the deck ran out on. */
  lastWinner: number;
  /** Whether the hand is over, and its result waits to be shown. */
  handOver: boolean;
  record: { games: number; firsts: number; handsWon: number; best: number };
  outcome: 'playing' | 'won' | 'lost';
  log: string[];
}

export const state: GameState = {
  seats: [],
  suits: [],
  ranks: 9,
  handSize: 7,
  deck: [],
  hands: [],
  pile: [],
  turn: 0,
  dealer: 0,
  scores: [],
  hand: 1,
  handsPerGame: 4,
  played: 0,
  drawn: 0,
  lastWinner: -1,
  handOver: false,
  record: { games: 0, firsts: 0, handsWon: 0, best: 0 },
  outcome: 'playing',
  log: []
};

/** The piece on top of the pile, which the next must match. */
export function top(): Piece | undefined {
  return state.pile[state.pile.length - 1];
}

export function suitOf(piece: Piece): Suit | undefined {
  return state.suits.find(entry => entry.id === piece.suit);
}

export function note(line: string): void {
  state.log = [line, ...state.log].slice(0, 5);
}

/** What the game reports to Wing every frame: the numbers each system moves. */
export function report(): Record<string, unknown> {
  return {
    hand: state.hand,
    turn: state.turn,
    played: state.played,
    drawn: state.drawn,
    deckLeft: state.deck.length,
    playerPieces: state.hands[0]?.length ?? 0,
    playerScore: state.scores[0] ?? 0,
    handsWon: state.record.handsWon,
    outcome: state.outcome
  };
}
