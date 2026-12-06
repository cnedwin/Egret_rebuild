// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { WingContext } from '@egret/wing/runtime';
import { type Card, type Foe, state } from './state.ts';

const CARDS: Card[] = [
  { id: 'strike', name: '斩击', cost: 1, kind: 'attack', value: 6, color: 0xc0392b },
  { id: 'guard', name: '格挡', cost: 1, kind: 'block', value: 5, color: 0x2e86c1 },
  { id: 'plan', name: '谋算', cost: 1, kind: 'draw', value: 2, color: 0x27ae60 },
  { id: 'cleave', name: '重劈', cost: 2, kind: 'attack', value: 13, color: 0x922b21 },
  { id: 'wall', name: '铁壁', cost: 2, kind: 'block', value: 12, color: 0x1b4f72 },
  { id: 'jab', name: '快刺', cost: 0, kind: 'attack', value: 3, color: 0xe67e22 }
];

const FOES: Foe[] = [
  {
    id: 'bandit',
    name: '山贼',
    hp: 30,
    color: 0x8e6e53,
    moves: [
      { kind: 'attack', value: 6 },
      { kind: 'attack', value: 8 },
      { kind: 'block', value: 6 }
    ]
  },
  {
    id: 'shaman',
    name: '巫祝',
    hp: 40,
    color: 0x6c3483,
    moves: [
      { kind: 'block', value: 8 },
      { kind: 'attack', value: 11 },
      { kind: 'attack', value: 5 }
    ]
  },
  {
    id: 'warlord',
    name: '军阀',
    hp: 56,
    color: 0x7b241c,
    moves: [
      { kind: 'attack', value: 9 },
      { kind: 'block', value: 10 },
      { kind: 'attack', value: 15 }
    ]
  }
];

/** The deck a run starts with: rows of a card and how many of it. */
const STARTER = [
  { card: 'strike', count: 5 },
  { card: 'guard', count: 4 },
  { card: 'plan', count: 1 }
];

/** Fills the state from the tables, as a new run starts; the record is kept across runs. */
export function loadData(wing: WingContext): void {
  state.cards = wing.table<Card>('cards', CARDS).map(row => ({ ...row }));
  state.foes = wing.table<Foe>('foes', FOES).map(row => ({ ...row, moves: row.moves.map(move => ({ ...move })) }));
  state.starter = wing
    .table<{ card: string; count: number }>('starter', STARTER)
    .flatMap(row => Array.from({ length: Math.max(0, row.count) }, () => row.card));
  state.handSize = wing.tune('handSize', 5);
  state.maxEnergy = wing.tune('energy', 3);
  state.maxHp = wing.tune('playerHp', 60);
  state.battles = Math.min(wing.tune('battles', 3), Math.max(1, state.foes.length));
  state.outcome = 'playing';
  state.log = [];
}
