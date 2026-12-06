// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { WingContext } from '@egret/wing/runtime';
import { type Seat, state, type Suit } from './state.ts';

const SEATS: Seat[] = [
  { id: 'you', name: '你', style: 'player', color: 0xe9c46a },
  { id: 'de', name: '阿德', style: 'careful', color: 0x2a9d8f },
  { id: 'mei', name: '小美', style: 'eager', color: 0xe76f51 },
  { id: 'chen', name: '老陈', style: 'collector', color: 0x8ab17d }
];

const SUITS: Suit[] = [
  { id: 'red', name: '红', color: 0xc0392b },
  { id: 'jade', name: '青', color: 0x16a085 },
  { id: 'gold', name: '金', color: 0xd4a017 },
  { id: 'ink', name: '墨', color: 0x34495e }
];

/** Fills the state from the tables, as a new game starts; the record is kept across games. */
export function loadData(wing: WingContext): void {
  state.seats = wing.table<Seat>('seats', SEATS).map(row => ({ ...row }));
  state.suits = wing.table<Suit>('suits', SUITS).map(row => ({ ...row }));
  state.ranks = wing.tune('ranks', 9);
  state.handSize = wing.tune('handSize', 7);
  state.hands = [];
  state.scores = state.seats.map(() => 0);
  state.hand = 1;
  state.dealer = 0;
  state.outcome = 'playing';
  state.log = [];
  state.played = 0;
  state.drawn = 0;
  state.lastWinner = -1;
  state.handsPerGame = wing.tune('handsPerGame', 4);
}
