import { data, type Encounter, type CardEdits, type BookLevels } from './data.ts';
import type { Bill } from './state.ts';
import { evaluateVerse, legalLines, type VerseContext } from './verse.ts';

export interface HostSample {
  hostId: string;
  clueId: string;
  clueSeason: string;
  sealOrder: string[];
  cardEdits: CardEdits;
  bookLevels: BookLevels;
  initialHand: string[];
  hand: string[];
  deck: string[];
  discarded: string[];
  spent: string[];
  discardBatches: string[][];
  playsLeft: number;
  discardsLeft: number;
  bill: Bill;
}

export function shuffleIds(ids: string[], seed: number): string[] {
  let cursor = seed >>> 0;
  for (let i = ids.length - 1; i > 0; i--) {
    cursor = (cursor + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(cursor ^ cursor >>> 15, cursor | 1);
    bits ^= bits + Math.imul(bits ^ bits >>> 7, bits | 61);
    const j = Math.floor(((bits ^ bits >>> 14) >>> 0) / 0x100000000 * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

/** Both seats retain the other words' order and can draw only what remains in their own pile. */
export function replaceSlips(hand: string[], deck: string[], ids: readonly string[], pile: string[]): string[] {
  pile.push(...ids);
  const kept = hand.filter(id => !ids.includes(id));
  return kept.concat(deck.splice(0, Math.max(0, data.runRules[0].handSize - kept.length)));
}

export function verseContext(encounter: Encounter, clueSeason: string): VerseContext {
  const stage = data.stages.find(row => row.id === encounter.stageId)!;
  const host = data.hosts.find(row => row.id === stage.hostId)!;
  return encounter.hasEdict ? { clueSeason, edict: { ...host.edict } } : { clueSeason };
}

/** 惜纸 grants one redraft to each desk independently. Ordinary seats keep their full allowance. */
export function discardAllowance(encounter: Encounter): number {
  const usual = data.runRules[0].discards;
  if (!encounter.hasEdict) return usual;
  const { edict } = verseContext(encounter, '');
  return edict?.operation === 'discardLimit' ? Math.min(usual, edict.value) : usual;
}

/** Evaluate the submitting poet's remaining allowances before charging this line. */
export function seatContext(encounter: Encounter, clueSeason: string, playsLeft: number, discardsLeft: number,
  cardEdits: Readonly<CardEdits> = {}, bookLevels: Readonly<BookLevels> = {}): VerseContext {
  const rule = data.runRules[0];
  return { ...verseContext(encounter, clueSeason), firstPlay: playsLeft === rule.plays,
    lastPlay: playsLeft === 1, usedDiscard: discardsLeft < discardAllowance(encounter), cardEdits, bookLevels };
}

/** The comparison includes the seat's tastes. The returned bill contains only actual word and seal scores. */
export function chooseHostLine(hand: readonly string[], clueId: string, encounter: Encounter,
  sealOrder: readonly string[], context: VerseContext): Bill {
  let best: Bill | undefined;
  let high = -Infinity;
  for (const line of legalLines(hand, clueId, context.edict)) {
    const bill = evaluateVerse(line, sealOrder, context);
    if (!bill) continue;
    const sharedSeason = encounter.seasonBonus ? line.filter(id =>
      data.cards.find(card => card.id === id)?.season === context.clueSeason).length : 0;
    const preference = (line.length <= encounter.shortLimit ? encounter.shortBonus : 0) + sharedSeason * encounter.seasonBonus;
    if (bill.total + preference > high) {
      best = bill;
      high = bill.total + preference;
    }
  }
  if (!best) throw new Error('主人手架中没有合法示句');
  return best;
}

export function makeHostSample(seed: number, encounter: Encounter, sealOrder: readonly string[],
  cardEdits: Readonly<CardEdits> = {}, bookLevels: Readonly<BookLevels> = {}): HostSample {
  // A separate deterministic stream for each host/seat, independent of the player's shuffled deck.
  let hostSeed = (seed ^ 0x48535431) >>> 0;
  for (const letter of encounter.id) hostSeed = Math.imul(hostSeed ^ letter.charCodeAt(0), 16777619) >>> 0;
  const deck = shuffleIds(data.cards.map(card => card.id), hostSeed);
  const rule = data.runRules[0];
  let hand = deck.splice(0, rule.handSize);
  const initialHand = [...hand];
  const clueId = hand[0];
  const clueSeason = data.cards.find(row => row.id === clueId)!.season;
  const stage = data.stages.find(row => row.id === encounter.stageId)!;
  const seals = [...sealOrder];
  const crafts = {...cardEdits};
  const levels = {...bookLevels};
  const discarded: string[] = [];
  const discardBatches: string[][] = [];
  const allowance = discardAllowance(encounter);
  const evaluateHand = () => chooseHostLine(hand, clueId, encounter, seals,
    seatContext(encounter, clueSeason, rule.plays, allowance - discardBatches.length, crafts, levels));
  let bill = evaluateHand();
  while (bill.total * rule.hostThresholdDivisor < encounter.target && discardBatches.length < allowance) {
    const removed = hand.filter(id => id !== clueId && !bill.cardIds.includes(id))
      .sort((a, b) => data.cards.find(card => card.id === a)!.rank - data.cards.find(card => card.id === b)!.rank)
      .slice(0, Math.min(rule.maxSelected, rule.hostDiscardBatch));
    if (!removed.length) break;
    hand = replaceSlips(hand, deck, removed, discarded);
    discardBatches.push(removed);
    bill = evaluateHand();
  }
  const spent: string[] = [];
  hand = replaceSlips(hand, deck, bill.cardIds, spent);
  return { hostId: stage.hostId, clueId, clueSeason, sealOrder: seals, cardEdits: crafts, bookLevels: levels, initialHand, hand, deck, discarded, spent,
    discardBatches, playsLeft: rule.plays - 1, discardsLeft: allowance - discardBatches.length, bill };
}
