import { data, type CardEdits, type BookLevels } from './data.ts';
import { discardAllowance, makeHostSample, replaceSlips, seatContext, shuffleIds } from './host.ts';
import { stockShelf, validMarket } from './market.ts';
import { evaluateVerse, legalLines, playLimit, type VerseContext } from './verse.ts';
import { emptyState, state, type Bill, type GameState, type Receipt } from './state.ts';

export function currentEncounter() { return data.encounters[state.encounterIndex]; }
export function currentStage() { return data.stages.find(row => row.id === currentEncounter()?.stageId)!; }
export function currentHost() { return data.hosts.find(row => row.id === currentStage()?.hostId)!; }
export function currentPlayLimit(): number {
  return playLimit(currentEncounter()?.hasEdict ? currentHost().edict : undefined);
}

/** The deal is derived from the run seed and seat, independent of time spent and previous draws. */
function seatSeed(seed: number, index: number): number {
  return (seed ^ Math.imul(index, 0x9e3779b1)) >>> 0;
}
function openEncounter(index: number): void {
  const rule = data.runRules[0];
  const encounter = data.encounters[index];
  const opening = index === 0 ? rule.openingCards : [];
  const seed = seatSeed(state.seed, index);
  const deck = shuffleIds(data.cards.map(c => c.id).filter(id => !opening.includes(id)), seed);
  const hostSample = makeHostSample(seed ^ 0x4b71a01d, encounter, state.sealOrder, state.cardEdits, state.bookLevels);
  Object.assign(state, {
    encounterIndex: index, seatSeconds: 0, phase: 'table', seatOutcome: 'playing', hostSample,
    shopOffers: stockShelf(state.seed, index, state.sealOrder, state.bookLevels),
    hand: [...opening, ...deck.splice(0, rule.handSize - opening.length)], deck,
    selected: [], spent: [], discarded: [], lastBill: null, lastHandScore: 0,
    score: 0, target: encounter.target, reward: 0, playsLeft: rule.plays, discardsLeft: discardAllowance(encounter)
  });
}
export function beginRun(seed: number): void {
  const rule = data.runRules[0];
  const record = { ...state.record };
  Object.assign(state, emptyState(), {
    record, seed: seed >>> 0, sealOrder: [...rule.startingSeals], feeBalance: rule.startingFee
  });
  openEncounter(0);
}

function playerContext(ledger: GameState): VerseContext {
  return seatContext(data.encounters[ledger.encounterIndex], ledger.hostSample!.clueSeason,
    ledger.playsLeft, ledger.discardsLeft, ledger.cardEdits, ledger.bookLevels);
}

/** Shop comparisons replay the submitted line at the instant it was scored. */
export function scoreCards(ids: readonly string[], sealIds: readonly string[] = state.sealOrder): Bill | null {
  const context = state.receipts[state.encounterIndex]?.context ?? (state.hostSample ? playerContext(state) : undefined);
  return evaluateVerse(ids, sealIds, context);
}
/** Compare the same submitted words under the current or a proposed collection.
 * Keep the edict, clue and turn allowances from when that line was actually written. */
export function prospectiveScore(ids: readonly string[], sealIds: readonly string[] = state.sealOrder,
  cardEdits: Readonly<CardEdits> = state.cardEdits, bookLevels: Readonly<BookLevels> = state.bookLevels): Bill | null {
  const context = state.receipts[state.encounterIndex]?.context ?? (state.hostSample ? playerContext(state) : {});
  return evaluateVerse(ids,sealIds,{...context, cardEdits, bookLevels});
}

function active(): boolean { return state.phase === 'table' && state.outcome === 'playing'; }

export function toggleCard(id: string): boolean {
  if (!active() || !state.hand.includes(id)) return false;
  if (state.selected.includes(id)) state.selected = state.selected.filter(other => other !== id);
  else {
    if (state.selected.length >= data.runRules[0].maxSelected) return false;
    state.selected = state.hand.filter(other => other === id || state.selected.includes(other));
  }
  return true;
}
function move(ids: string[], id: string, index: number): boolean {
  const from = ids.indexOf(id);
  if (from < 0 || !Number.isInteger(index) || index < 0 || index >= ids.length || index === from) return false;
  ids.splice(from, 1);
  ids.splice(index, 0, id);
  return true;
}
export function moveCard(id: string, index: number): boolean {
  if (!active() || !move(state.hand, id, index)) return false;
  state.selected = state.hand.filter(other => state.selected.includes(other));
  return true;
}
export function moveSeal(id: string, index: number): boolean {
  return (active() || (state.phase === 'shop' && state.outcome === 'playing')) && move(state.sealOrder, id, index);
}

function picked(): string[] {
  if (!active() || state.selected.length === 0 || state.selected.length > data.runRules[0].maxSelected) return [];
  const ids = state.hand.filter(id => state.selected.includes(id));
  return ids.length === state.selected.length ? ids : [];
}
export function preview(): Bill | null { return scoreCards(picked()); }

/** Try the same insertion as moveSeal on a copy. An empty or discard-only
 * draft can still rearrange the stones, but has no score to compare. */
export function previewSealMove(id: string, index: number) {
  const order = [...state.sealOrder];
  if (!active() || !move(order, id, index)) return null;
  const before = preview();
  const bill = before && scoreCards(before.cardIds, order);
  return { order, bill, delta: before && bill ? bill.total - before.total : null };
}

function replaceUsed(ids: string[], pile: string[]): void {
  state.hand = replaceSlips(state.hand, state.deck, ids, pile);
  state.selected = [];
}
export function discardSelected(): boolean {
  const ids = picked();
  if (!ids.length || state.discardsLeft <= 0) return false;
  state.discardsLeft--;
  state.discardsUsed++;
  replaceUsed(ids, state.discarded);
  return true;
}

function receipt(ledger: GameState, context: VerseContext): Receipt {
  const encounter = data.encounters[ledger.encounterIndex];
  const stage = data.stages.find(row => row.id === encounter.stageId)!;
  return { encounterId: encounter.id, stageId: stage.id, verseId: stage.verseId,
    score: ledger.score, target: ledger.target, reward: ledger.reward, bill: ledger.lastBill!,
    discardsUsed: discardAllowance(encounter) - ledger.discardsLeft,
    context: { ...context, cardEdits: {...context.cardEdits}, bookLevels: {...context.bookLevels} } };
}

/** Commit the ledger and pay once before any animation, navigation or checkpoint. */
export function submitSelected(): Bill | null {
  if (state.playsLeft <= 0) return null;
  const ids = picked();
  if (!ids.length) return null;
  const context = playerContext(state);
  const bill = evaluateVerse(ids, state.sealOrder, context);
  if (!bill) return null;
  replaceUsed(bill.cardIds, state.spent);
  state.playsLeft--;
  state.score += bill.total;
  state.lastBill = bill;
  state.lastHandScore = bill.total;
  state.record.best = Math.max(bill.total, state.record.best);
  if (state.score >= state.target) {
    state.phase = 'result';
    state.seatOutcome = 'won';
    state.clearedEncounters++;
    state.lastInscriptionId = currentStage().verseId;
    if (!state.verseIds.includes(state.lastInscriptionId)) state.verseIds.push(state.lastInscriptionId);
    state.reward = currentEncounter().fee + Math.min(state.playsLeft, data.runRules[0].remainingPlayBonusCap);
    state.feeBalance += state.reward;
    state.receipts.push(receipt(state, context));
  } else if (state.playsLeft === 0) {
    state.phase = 'end';
    state.seatOutcome = 'lost';
    state.outcome = 'lost';
    state.record.games++;
  }
  return bill;
}
export function enterShop(): boolean {
  if (state.phase !== 'result' || state.seatOutcome !== 'won') return false;
  state.phase = 'shop';
  return true;
}
export function leaveShop(): 'table' | 'end' | null {
  if (state.phase !== 'shop' || state.seatOutcome !== 'won' || state.outcome !== 'playing') return null;
  const next = state.encounterIndex + 1;
  if (next === data.encounters.length) {
    state.phase = 'end';
    state.outcome = 'won';
    state.record.games++;
    state.record.wins++;
    return 'end';
  }
  openEncounter(next);
  return 'table';
}

/** Choices use visible cards, public targets and remaining attempts only. The same decision
 * remains stable while the autoplayer carries out its drag and selection operations. */
export function chooseHand(): string[] {
  if (!active()) return [];
  const opening = data.runRules[0].openingCards;
  if (state.encounterIndex === 0 && !state.spent.length && opening.every(id => state.hand.includes(id))) return [...opening];
  const ranks = new Map(data.cards.map(card => [card.id,card.rank]));
  const salt = seatSeed(state.seed, state.encounterIndex + 1) ^ Math.imul(state.playsLeft * 5 + state.discardsLeft, 0x85ebca6b);
  type Choice = { ids: string[]; total: number; tie: number };
  let best: Choice | undefined;
  let second: Choice | undefined;
  function better(a: Choice, b?: Choice): boolean {
    return !b || a.total > b.total || (a.total === b.total && (a.ids.length < b.ids.length ||
      (a.ids.length === b.ids.length && a.tie > b.tie)));
  }
  const seen = new Set<string>();
  function consider(ids: string[]): void {
    const key = ids.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    const bill = scoreCards(ids);
    if (!bill) return;
    let tie = salt;
    for (let i = 0; i < key.length; i++) tie = Math.imul(tie ^ key.charCodeAt(i), 16777619);
    const choice = { ids, total: bill.total, tie: tie >>> 0 };
    if (better(choice,best)) { second = best; best = choice; }
    else if (better(choice,second)) second = choice;
  }
  const edict = currentEncounter().hasEdict ? currentHost().edict : undefined;
  for (const rack of legalLines(state.hand, undefined, edict)) {
    const sorted = [...rack].sort((a,b) => ranks.get(a)! - ranks.get(b)! || a.localeCompare(b));
    consider(rack);
    consider(sorted);
    consider([...sorted].reverse());
    if (rack.length > 2) {
      consider([...rack.slice(1),rack[0]]);
      consider([rack[rack.length - 1],...rack.slice(0,-1)]);
    }
  }
  return ((salt >>> 0) % data.runRules[0].alternateHandPeriod === 0 && second ? second : best)?.ids ?? [];
}

export function chooseTurn(ids = chooseHand(), seals: readonly string[] = state.sealOrder): { action: 'play' | 'discard'; ids: string[] } {
  if (!ids.length || !state.discardsLeft || !state.deck.length) return { action: 'play', ids };
  const bill = scoreCards(ids,seals)!;
  const needed = Math.ceil((state.target - state.score) / state.playsLeft);
  const demonstration = state.encounterIndex === 1 && !state.discarded.length && !state.spent.length;
  if (demonstration || bill.total < needed) {
    const ranks = new Map(data.cards.map(card => [card.id,card.rank]));
    const spares = state.hand.filter(id => !ids.includes(id)).sort((a,b) => ranks.get(a)! - ranks.get(b)!);
    if (spares.length) return { action: 'discard', ids: spares.slice(0, demonstration ? 1 : data.runRules[0].discardBatch) };
  }
  return { action: 'play', ids };
}
function allIds(value: unknown, allowed: Set<string>): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === 'string' && allowed.has(id)) && new Set(value).size === value.length;
}
function natural(value: unknown): value is number { return Number.isSafeInteger(value) && Number(value) >= 0; }
function isObject(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object'; }

function validUpgrades(edits: unknown, levels: unknown, cards: Set<string>): boolean {
  if (!isObject(edits) || Array.isArray(edits) || !isObject(levels) || Array.isArray(levels)) return false;
  return Object.entries(edits).every(([id,value]) => cards.has(id)
    && data.edits.some(row => row.id === value)) && Object.entries(levels).every(([id,value]) => {
    const book = data.books.find(row => row.patternId === id);
    return book && natural(value) && value > 0 && value <= book.maxLevel;
  });
}

function validContext(context: VerseContext, cards: Set<string>): boolean {
  return context && data.seasons.some(row => row.id === context.clueSeason)
    && [context.firstPlay,context.lastPlay,context.usedDiscard].every(value => typeof value === 'boolean')
    && validUpgrades(context.cardEdits,context.bookLevels,cards)
    && (!context.edict || (['firstZero','seasonDeduct','maxPlayCards','duplicateMultiplierDeduct',
      'discardLimit','seasonZero','preSealBaseCap','freezeRightSeal'].includes(context.edict.operation)
      && natural(context.edict.value)));
}

function validBill(bill: Bill, cards: Set<string>, seals: Set<string>): boolean {
  return !!bill && allIds(bill.cardIds, cards) && bill.cardIds.length > 0 && bill.cardIds.length <= data.runRules[0].maxSelected
    && data.patterns.some(row => row.id === bill.patternId)
    && [bill.initialBase, bill.initialMultiplier,bill.base,bill.multiplier,bill.total].every(natural)
    && bill.base * bill.multiplier === bill.total && Array.isArray(bill.steps)
    && bill.steps.every(step => step && [step.base, step.multiplier, step.subtotal, step.beforeBase, step.beforeMultiplier].every(natural)
      && (step.kind === 'card' ? cards.has(step.cardId) : step.kind === 'seal' && seals.has(step.sealId)));
}
function completeDeck(piles: unknown[], cards: Set<string>): boolean {
  if (!piles.every(ids => allIds(ids, cards))) return false;
  const inPlay = (piles as string[][]).flat();
  return inPlay.length === cards.size && new Set(inPlay).size === cards.size;
}

/** Whether a save holds together against the tables loaded now, without touching the run in progress. The title
 * reads a save only after this check, so a save written by another edition of the tables cannot break it. */
export function isRestorable(snapshot: unknown): snapshot is GameState {
  try {
    return holdsTogether(snapshot);
  } catch {
    return false;
  }
}

function holdsTogether(snapshot: unknown): boolean {
  if (!isObject(snapshot)) return false;
  const saved = snapshot as unknown as GameState;
  if (!Number.isFinite(saved.seatSeconds) || saved.seatSeconds < 0) return false;
  const cards = new Set(data.cards.map(card => card.id));
  const seals = new Set(data.seals.map(seal => seal.id));
  const rule = data.runRules[0];
  if (saved.version !== 1 || !natural(saved.encounterIndex) || saved.encounterIndex >= data.encounters.length) return false;
  const allowance = discardAllowance(data.encounters[saved.encounterIndex]);
  if (!['table','result','shop','end'].includes(saved.phase) || !['playing','won','lost'].includes(saved.outcome)
    || !['playing','won','lost'].includes(saved.seatOutcome)
    || !completeDeck([saved.hand,saved.deck,saved.spent,saved.discarded], cards)
    || !allIds(saved.selected,cards) || saved.selected.some(id => !saved.hand.includes(id)) || saved.selected.length > rule.maxSelected
    || !validUpgrades(saved.cardEdits,saved.bookLevels,cards) || !allIds(saved.sealOrder, seals) || saved.sealOrder.length > rule.maxSeals || !saved.record
    || ![saved.seed,saved.score,saved.target,saved.playsLeft,saved.discardsLeft,saved.discardsUsed,saved.reward,saved.feeBalance,
      saved.lastHandScore,saved.clearedEncounters,saved.record.best,saved.record.games,saved.record.wins].every(natural)
    || saved.playsLeft > rule.plays || saved.discardsLeft > allowance || saved.hand.length > rule.handSize) return false;
  const settled = saved.phase === 'shop' || saved.phase === 'result' || (saved.phase === 'end' && saved.outcome === 'won');
  if (saved.seatOutcome !== (settled ? 'won' : saved.phase === 'end' ? 'lost' : 'playing')
    || (saved.phase === 'end' ? saved.outcome === 'playing' : saved.outcome !== 'playing')
    || (saved.outcome === 'won' && saved.encounterIndex !== data.encounters.length - 1)
    || (settled && saved.score < saved.target)
    || !Array.isArray(saved.receipts) || saved.receipts.length !== saved.clearedEncounters
    || saved.clearedEncounters !== saved.encounterIndex + Number(settled)
    || !saved.receipts.every((r,i) => r && r.encounterId === data.encounters[i]?.id && r.stageId === data.encounters[i]?.stageId
      && r.verseId === data.stages.find(stage => stage.id === r.stageId)?.verseId
      && [r.score,r.target,r.reward,r.discardsUsed].every(natural) && r.discardsUsed <= discardAllowance(data.encounters[i])
      && validContext(r.context,cards)
      && r.score >= r.target && validBill(r.bill,cards,seals))) return false;
  const spentDiscards = saved.receipts.slice(0,saved.encounterIndex).reduce((sum,row) => sum+row.discardsUsed,0)
    + allowance-saved.discardsLeft;
  if (saved.discardsUsed !== spentDiscards || (settled &&
    saved.receipts[saved.encounterIndex].discardsUsed !== allowance-saved.discardsLeft)) return false;
  const verses = Array.from(new Set(saved.receipts.map(row => row.verseId)));
  if (!Array.isArray(saved.verseIds) || verses.length !== saved.verseIds.length || verses.some((id,i) => saved.verseIds[i] !== id)
    || saved.lastInscriptionId !== (verses.at(-1) ?? '')) return false;
  if (saved.lastBill === null ? saved.lastHandScore !== 0 : !validBill(saved.lastBill,cards,seals) || saved.lastBill.total !== saved.lastHandScore) return false;
  const sample = saved.hostSample;
  if (!sample || !cards.has(sample.clueId) || sample.clueSeason !== data.cards.find(row => row.id === sample.clueId)?.season
    || sample.hostId !== data.stages.find(row => row.id === data.encounters[saved.encounterIndex].stageId)?.hostId
    || !Array.isArray(sample.discardBatches) || !sample.discardBatches.every(batch => allIds(batch,cards))
    || !allIds(sample.initialHand,cards) || sample.initialHand.length !== rule.handSize || sample.initialHand[0] !== sample.clueId
    || !completeDeck([sample.hand,sample.deck,sample.spent,sample.discarded],cards)
    || !validUpgrades(sample.cardEdits,sample.bookLevels,cards) || !allIds(sample.sealOrder,seals) || !natural(sample.playsLeft) || !natural(sample.discardsLeft)
    || sample.discardBatches.length + sample.discardsLeft !== allowance
    || !validBill(sample.bill,cards,seals) || sample.bill.cardIds[0] !== sample.clueId) return false;
  return validMarket(saved);
}

/** Rehydrate row ids and immutable receipts. Never award, reselect a model line or open another desk on load. */
export function restore(snapshot: unknown): boolean {
  if (!isRestorable(snapshot)) return false;
  Object.assign(state, JSON.parse(JSON.stringify(snapshot)) as GameState);
  return true;
}
