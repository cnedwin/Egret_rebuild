import { data, type CardEdits, type BookLevels } from './data.ts';
import type { HostSample } from './host.ts';
import type { Purchase, ShopOffer } from './market.ts';
import type { VerseContext } from './verse.ts';

/** The durable accounting model. Motion, pointer capture and elapsed animation time stay in the views. */
export interface ScoreStep {
  kind: 'card' | 'seal';
  cardId?: string;
  sealId?: string;
  triggered?: boolean;
  frozen?: boolean;
  beforeBase: number;
  beforeMultiplier: number;
  base: number;
  multiplier: number;
  subtotal: number;
}
export interface Bill {
  cardIds: string[];
  patternId: string;
  initialBase: number;
  initialMultiplier: number;
  /** 镜阁 settles this adjustment after all word crafts and before the first impression. */
  preSealBaseCap?: { beforeBase: number; base: number; multiplier: number; subtotal: number };
  base: number;
  multiplier: number;
  total: number;
  steps: ScoreStep[];
}

export interface RecordBook { best: number; games: number; wins: number }
export interface Receipt {
  encounterId: string;
  stageId: string;
  verseId: string;
  score: number;
  target: number;
  reward: number;
  discardsUsed: number;
  bill: Bill;
  context: VerseContext;
}
export interface GameState {
  version: 1;
  seed: number;
  phase: 'table' | 'result' | 'shop' | 'end';
  outcome: 'playing' | 'won' | 'lost';
  seatOutcome: 'playing' | 'won' | 'lost';
  encounterIndex: number;
  seatSeconds: number;
  hostSample: HostSample | null;
  receipts: Receipt[];
  verseIds: string[];
  hand: string[];
  deck: string[];
  spent: string[];
  discarded: string[];
  selected: string[];
  sealOrder: string[];
  cardEdits: CardEdits;
  bookLevels: BookLevels;
  shopOffers: ShopOffer[];
  purchases: Purchase[];
  score: number;
  target: number;
  playsLeft: number;
  discardsLeft: number;
  discardsUsed: number;
  feeBalance: number;
  reward: number;
  lastHandScore: number;
  lastBill: Bill | null;
  clearedEncounters: number;
  lastInscriptionId: string;
  record: RecordBook;
}
export function emptyState(): GameState {
  return {
    version: 1, seed: 0, phase: 'table', outcome: 'playing', seatOutcome: 'playing',
    encounterIndex: 0, seatSeconds: 0, hostSample: null, receipts: [], verseIds: [], hand: [], deck: [],
    spent: [], discarded: [], selected: [], sealOrder: [], cardEdits: {}, bookLevels: {}, shopOffers: [], purchases: [], score: 0, target: 0,
    playsLeft: 0, discardsLeft: 0, discardsUsed: 0, feeBalance: 0, reward: 0, lastHandScore: 0,
    lastBill: null, clearedEncounters: 0, lastInscriptionId: '',
    record: { best: 0, games: 0, wins: 0 }
  };
}
export const state = emptyState();

export function report(): Record<string, unknown> {
  const opened = state.hostSample !== null;
  const encounter = data.encounters[state.encounterIndex];
  return {
    phase: state.phase, outcome: state.outcome, score: state.score, target: state.target,
    seatOutcome: state.seatOutcome, encounterIndex: state.encounterIndex,
    encounterId: encounter?.id, stageId: encounter?.stageId,
    activeEdictId: opened && state.phase !== 'end' && encounter?.hasEdict
      ? data.hosts.find(host => host.id === state.hostSample!.hostId)?.edict.operation ?? '' : '',
    hostSampleScore: state.hostSample?.bill.total ?? 0,
    playsLeft: opened ? state.playsLeft : data.runRules[0]?.plays,
    discardsLeft: opened ? state.discardsLeft : data.runRules[0]?.discards,
    discardsUsed: state.discardsUsed,
    lastHandScore: state.lastHandScore,
    sealOrder: state.sealOrder.join(','), clearedEncounters: state.clearedEncounters,
    lastInscriptionId: state.lastInscriptionId, feeBalance: state.feeBalance,
    modifiedCardCount: Object.keys(state.cardEdits).length,
    totalBookLevels: Object.values(state.bookLevels).reduce((sum,level) => sum + level,0),
    ownedSeals: state.sealOrder.length, purchases: state.purchases.length,
    shopOffers: state.phase === 'shop' ? state.shopOffers.map(row => ({...row})) : [],
    deckLeft: state.deck.length, handSize: state.hand.length, selected: [...state.selected],
    best: state.record.best
  };
}
