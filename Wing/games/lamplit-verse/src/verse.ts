import { data, type Card, type CardEdits, type BookLevels, type Edit, type Edict, type Pattern, type Seal } from './data.ts';
import type { Bill, ScoreStep } from './state.ts';

export interface VerseContext {
  edict?: Edict;
  clueSeason?: string;
  firstPlay?: boolean;
  lastPlay?: boolean;
  usedDiscard?: boolean;
  cardEdits?: Readonly<CardEdits>;
  bookLevels?: Readonly<BookLevels>;
}

function matches(pattern: Pattern, cards: Card[]): boolean {
  if (pattern.count && cards.length !== pattern.count) return false;
  const first = cards[0];
  switch (pattern.condition) {
    case 'any': return true;
    case 'pair':
    case 'sameRank': return cards.every(card => card.rank === first.rank);
    case 'seasonSum': return cards.every(card => card.season === first.season)
      && cards.reduce((sum, card) => sum + card.rank, 0) === pattern.argument;
    case 'sumToLast': return cards[0].rank + cards[1].rank === cards[2].rank;
    case 'oneSeason': return cards.length >= pattern.argument && cards.every(card => card.season === first.season);
    case 'fourSeasons': return new Set(cards.map(card => card.season)).size === pattern.argument;
    case 'ascending':
    case 'seasonRun': {
      const consecutive = cards.every((card, i) => i === 0 || card.rank === cards[i - 1].rank + pattern.argument);
      return consecutive && (pattern.condition === 'ascending' || new Set(cards.map(card => card.season)).size === data.seasons.length);
    }
    case 'twoPairs':
    case 'threeAndTwo': {
      const counts = new Map<number, number>();
      for (const card of cards) counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
      // With exactly two ranks and fixed length 4 or 5, a pair determines the other group.
      return counts.size === 2 && [...counts.values()].includes(2);
    }
  }
}

/** All matching slips contribute to a single impression on the score ledger. */
function sealUnits(condition: Seal['condition'], cards: Card[], base: number, multiplier: number, context: VerseContext): number {
  if ('minCount' in condition && cards.length < condition.minCount) return 0;
  const first = cards[0];
  const last = cards[cards.length - 1];
  switch (condition.type) {
    case 'always': return 1;
    case 'length': return Number(cards.length === condition.count);
    case 'perSeason': return cards.filter(card => card.season === condition.season).length;
    case 'perRank': return cards.filter(card => card.rank >= condition.min && card.rank <= condition.max).length;
    case 'repeatedRank': return Number(new Set(cards.map(card => card.rank)).size < cards.length);
    case 'distinctRanks': return Number(new Set(cards.map(card => card.rank)).size === cards.length);
    case 'sameSeasonEnds': return Number(first.season === last.season);
    case 'differentSeasonEnds': return Number(first.season !== last.season);
    case 'sameRankEnds': return Number(first.rank === last.rank);
    case 'pairSum': return Number(cards.some((left, i) =>
      cards.some((right, j) => j > i && left.rank + right.rank === condition.sum)));
    case 'balancedParity': return Number(cards.filter(card => card.rank % 2 === 1).length * 2 === cards.length);
    case 'lastEven': return Number(last.rank % 2 === 0);
    case 'firstOdd': return Number(first.rank % 2 === 1);
    case 'increasing': return Number(cards.every((card, i) => i === 0 || cards[i - 1].rank < card.rank));
    case 'decreasing': return Number(cards.every((card, i) => i === 0 || cards[i - 1].rank > card.rank));
    case 'baseAtLeast': return Number(base >= condition.threshold);
    case 'multiplierAtLeast': return Number(multiplier >= condition.threshold);
    case 'firstPlay': return Number(context.firstPlay === true);
    case 'lastPlay': return Number(context.lastPlay === true);
    case 'usedDiscard': return Number(context.usedDiscard === true);
    case 'hasEditedSlip': return Number(cards.some(card => context.cardEdits?.[card.id]));
  }
}

/** Word points and multiplier use separate columns. Edicts subsequently affect only the word points. */
export function craftContribution(card: Card, edit?: Edit): { points: number; multiplier: number } {
  if (edit?.operation === 'addPoints') return { points: card.rank + edit.value, multiplier: 0 };
  if (edit?.operation === 'multiplyRank') return { points: card.rank * edit.value, multiplier: 0 };
  return { points: card.rank, multiplier: edit?.operation === 'addMultiplier' ? edit.value : 0 };
}

export function patternStats(pattern: Pattern, level: number) {
  const book = data.books.find(row => row.patternId === pattern.id);
  return { base: pattern.base + level * (book?.basePerLevel ?? 0),
    multiplier: pattern.multiplier + level * (book?.multiplierPerLevel ?? 0) };
}

/** An edict can limit the words written. Redrafting still uses the rack's normal selection allowance. */
export function playLimit(edict?: Edict): number {
  const maximum = data.runRules[0].maxSelected;
  return edict?.operation === 'maxPlayCards' ? Math.min(maximum, edict.value) : maximum;
}

/** Reads the ordered selection as one whole line. Both seats, preview and the glossary use this ledger. */
export function evaluateVerse(ids: readonly string[], sealIds: readonly string[], context: VerseContext = {}): Bill | null {
  if (!ids.length || ids.length > playLimit(context.edict) || new Set(ids).size !== ids.length) return null;
  if (sealIds.length > data.runRules[0].maxSeals || new Set(sealIds).size !== sealIds.length) return null;
  const cards = ids.map(id => data.cards.find(row => row.id === id));
  if (cards.some(card => !card)) return null;
  let pattern: Pattern | undefined;
  for (const row of data.patterns) {
    if ((!pattern || row.priority > pattern.priority) && matches(row, cards)) pattern = row;
  }
  if (!pattern) return null;
  const initial = patternStats(pattern, context.bookLevels?.[pattern.id] ?? 0);
  if (context.edict?.operation === 'duplicateMultiplierDeduct'
    && new Set(cards.map(card => card.rank)).size < cards.length) {
    initial.multiplier = Math.max(1, initial.multiplier - context.edict.value);
  }
  let { base, multiplier } = initial;
  const steps: ScoreStep[] = [];
  for (const [index, card] of cards.entries()) {
    const beforeBase = base;
    const beforeMultiplier = multiplier;
    const craft = craftContribution(card, context.cardEdits?.[card.id]
      ? data.edits.find(row => row.id === context.cardEdits![card.id]) : undefined);
    let points = craft.points;
    multiplier += craft.multiplier;
    if ((context.edict?.operation === 'firstZero' && index === 0)
      || (context.edict?.operation === 'seasonZero' && card.season === context.clueSeason)) points = 0;
    if (context.edict?.operation === 'seasonDeduct' && card.season === context.clueSeason) {
      points = Math.max(0, points - context.edict.value);
    }
    base += points;
    steps.push({ kind: 'card', cardId: card.id, beforeBase, beforeMultiplier, base, multiplier, subtotal: base * multiplier });
  }
  let preSealBaseCap: Bill['preSealBaseCap'];
  if (context.edict?.operation === 'preSealBaseCap' && base > context.edict.value) {
    const beforeBase = base;
    base = context.edict.value;
    preSealBaseCap = { beforeBase, base, multiplier, subtotal: base * multiplier };
  }
  for (const [index, id] of sealIds.entries()) {
    const seal = data.seals.find(row => row.id === id);
    if (!seal) return null;
    const frozen = context.edict?.operation === 'freezeRightSeal' && index >= sealIds.length - context.edict.value;
    const units = frozen ? 0 : sealUnits(seal.condition, cards, base, multiplier, context);
    const beforeBase = base;
    const beforeMultiplier = multiplier;
    if (units > 0) {
      switch (seal.operation) {
        case 'addBase': base += seal.value * units; break;
        case 'addMultiplier': multiplier += seal.value * units; break;
        case 'multiplyMultiplier': multiplier *= seal.value; break;
      }
    }
    steps.push({ kind: 'seal', sealId: id, triggered: units > 0, ...(frozen ? { frozen: true } : {}), beforeBase, beforeMultiplier,
      base, multiplier, subtotal: base * multiplier });
  }
  return { cardIds: [...ids], patternId: pattern.id, initialBase: initial.base, initialMultiplier: initial.multiplier,
    base, multiplier, total: base * multiplier, steps, ...(preSealBaseCap ? { preSealBaseCap } : {}) };
}

/** Only visible rack-order choices are legal. Pinned opening words must occupy the first verse position. */
export function* legalLines(hand: readonly string[], requiredFirst?: string, edict?: Edict): Generator<string[]> {
  const pin = requiredFirst === undefined ? -1 : hand.indexOf(requiredFirst);
  if (requiredFirst !== undefined && pin < 0) return;
  const limit = playLimit(edict);
  const prefix = pin < 0 ? [] : [requiredFirst!];
  function* append(start: number): Generator<string[]> {
    if (prefix.length) yield [...prefix];
    if (prefix.length >= limit) return;
    for (let i = start; i < hand.length; i++) {
      prefix.push(hand[i]);
      yield* append(i + 1);
      prefix.pop();
    }
  }
  yield* append(pin + 1);
}

/** The brush extends the booked score only as far as the current target. No ink means no playable line. */
export function forecastInk(score:number,target:number,line:number) {
  if (line<=0 || score>=target || target<=0) return null;
  return {from:score/target, to:Math.min(1,(score+line)/target), qualifies:score+line>=target};
}
