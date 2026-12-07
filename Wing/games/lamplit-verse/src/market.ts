import { data, type BookLevels, type CardEdits } from './data.ts';
import { craftContribution, patternStats } from './verse.ts';
import { shuffleIds } from './host.ts';
import { state, type GameState } from './state.ts';

export type ShopSlot = 'seal1' | 'seal2' | 'material' | 'book';
export interface ShopOffer {
  slot: ShopSlot;
  itemId: string;
  price: number;
  sold: boolean;
}
export interface Purchase {
  encounterIndex: number;
  slot: ShopSlot;
  itemId: string;
  price: number;
  replacedId: string | null;
  cardId?: string;
}
type Reason = 'ready' | 'closed' | 'sold' | 'shortFunds' | 'chooseOld' | 'owned' | 'badSlot' | 'chooseCard' | 'sameEdit' | 'maxLevel';
export interface SealQuote { ok: boolean; reason: Reason; price: number; sealOrder: string[] }

/** Draw once when a seat opens. The seal, material and book draws use separate seeded streams. */
export function stockShelf(seed: number, index: number, owned: readonly string[], bookLevels: Readonly<BookLevels> = {}): ShopOffer[] {
  const encounter = data.encounters[index];
  const fixed = data.openingStalls.find(row => row.encounterId === encounter.id);
  const stream = seed ^ Math.imul(index + 1, 0x85ebca6b);
  const candidates = data.seals.map(row => row.id).filter(id => !owned.includes(id));
  const seals = fixed ? fixed.sealIds : shuffleIds(candidates, stream ^ 0xa428b92e).slice(0,2);
  const material = fixed?.editId ?? shuffleIds(data.edits.map(row => row.id), stream ^ 0x7b2dfe43)[0];
  const unread = data.books.filter(row => (bookLevels[row.patternId] ?? 0) < row.maxLevel).map(row => row.id);
  const book = fixed && unread.includes(fixed.bookId) ? fixed.bookId : (shuffleIds(unread, stream ^ 0x39d986cb)[0] ?? '');
  function offer(slot: ShopSlot, itemId: string, priceId: string): ShopOffer {
    return { slot, itemId, price: data.prices.find(row => row.id === priceId)!.amount, sold: false };
  }
  return [
    offer('seal1',seals[0],data.seals.find(row => row.id === seals[0])!.priceId),
    offer('seal2',seals[1],data.seals.find(row => row.id === seals[1])!.priceId),
    offer('material',material,data.edits.find(row=>row.id===material)!.priceId),
    offer('book',book,(data.books.find(row=>row.id===book) ?? data.books[0]).priceId)
  ];
}

export function quoteSeal(slot: ShopSlot, replaceIndex?: number): SealQuote {
  const offer = state.shopOffers.find(row => row.slot === slot);
  const order = [...state.sealOrder];
  function quote(reason: Reason): SealQuote {
    return { ok: reason === 'ready', reason, price: offer?.price ?? 0, sealOrder: order };
  }
  if (state.phase !== 'shop' || state.seatOutcome !== 'won' || state.outcome !== 'playing') return quote('closed');
  if (!offer) return quote('badSlot');
  if (slot === 'material' || slot === 'book') return quote('badSlot');
  if (offer.sold) return quote('sold');
  if (order.includes(offer.itemId)) return quote('owned');
  if (order.length === data.runRules[0].maxSeals) {
    if (replaceIndex === undefined || !Number.isInteger(replaceIndex) || replaceIndex < 0 || replaceIndex >= order.length) {
      return quote(state.feeBalance < offer.price ? 'shortFunds' : 'chooseOld');
    }
    order[replaceIndex] = offer.itemId;
  } else {
    if (replaceIndex !== undefined) return quote('badSlot');
    order.push(offer.itemId);
  }
  return quote(state.feeBalance < offer.price ? 'shortFunds' : 'ready');
}

/** The receipt, purse, shelf and case change together. A duplicate press sees a sold slot. */
export function buySeal(slot: ShopSlot, replaceIndex?: number): boolean {
  const quote = quoteSeal(slot, replaceIndex);
  if (!quote.ok) return false;
  const offer = state.shopOffers.find(row => row.slot === slot)!;
  const replacedId = replaceIndex === undefined ? null : state.sealOrder[replaceIndex];
  state.purchases.push({ encounterIndex: state.encounterIndex, slot, itemId: offer.itemId, price: quote.price, replacedId });
  state.feeBalance -= quote.price;
  state.sealOrder = quote.sealOrder;
  offer.sold = true;
  return true;
}

function shopReason(offer: ShopOffer | undefined): Reason {
  if (state.phase !== 'shop' || state.seatOutcome !== 'won' || state.outcome !== 'playing') return 'closed';
  if (!offer) return 'badSlot';
  if (offer.sold) return 'sold';
  return state.feeBalance < offer.price ? 'shortFunds' : 'ready';
}

export function quoteMaterial(cardId?: string) {
  const offer = state.shopOffers.find(row => row.slot === 'material');
  const edit = data.edits.find(row => row.id === offer?.itemId);
  const card = data.cards.find(row => row.id === cardId);
  const previousEditId = card ? state.cardEdits[card.id] ?? null : null;
  const previous = data.edits.find(row => row.id === previousEditId);
  let reason = shopReason(offer);
  if (reason === 'ready') {
    if (!edit) reason = 'badSlot';
    else if (!card) reason = 'chooseCard';
    else if (previousEditId === edit.id) reason = 'sameEdit';
  }
  const column = edit?.operation === 'addMultiplier' ? 'multiplier' : 'points';
  const before = card ? craftContribution(card,previous) : {points:0,multiplier:0};
  const after = card ? craftContribution(card,edit) : {points:0,multiplier:0};
  return { ok: reason === 'ready', reason, price: offer?.price ?? 0, cardId, previousEditId,
    beforeValue: before[column], afterValue: after[column], before, after };
}

export function quoteBook() {
  const offer = state.shopOffers.find(row => row.slot === 'book');
  const book = data.books.find(row => row.id === offer?.itemId);
  const pattern = data.patterns.find(row => row.id === book?.patternId);
  let reason = shopReason(offer);
  const level = book ? state.bookLevels[book.patternId] ?? 0 : 0;
  if (reason === 'ready' || reason === 'shortFunds') {
    if (offer?.itemId === '' || (book && level >= book.maxLevel)) reason = 'maxLevel';
    else if (!book || !pattern) reason = 'badSlot';
  }
  const nextLevel = book ? Math.min(book.maxLevel,level + 1) : level;
  const current = pattern ? patternStats(pattern,level) : {base:0,multiplier:0};
  const next = pattern ? patternStats(pattern,nextLevel) : current;
  return {ok: reason === 'ready', reason, price: offer?.price ?? 0, level, nextLevel,
    base:current.base, nextBase:next.base, multiplier:current.multiplier, nextMultiplier:next.multiplier};
}

function recordUpgrade(offer: ShopOffer, replacedId: string | null, cardId?: string): void {
  state.purchases.push({encounterIndex:state.encounterIndex, slot:offer.slot, itemId:offer.itemId, price:offer.price,
    replacedId, ...(cardId ? {cardId} : {})});
  state.feeBalance -= offer.price;
  offer.sold = true;
}

export function buyMaterial(cardId: string): boolean {
  const quote = quoteMaterial(cardId);
  if (!quote.ok) return false;
  const offer = state.shopOffers.find(row => row.slot === 'material')!;
  state.cardEdits[cardId] = offer.itemId;
  recordUpgrade(offer,quote.previousEditId,cardId);
  return true;
}

export function buyBook(): boolean {
  const quote = quoteBook();
  if (!quote.ok) return false;
  const offer = state.shopOffers.find(row => row.slot === 'book')!;
  const book = data.books.find(row => row.id === offer.itemId)!;
  state.bookLevels[book.patternId] = quote.nextLevel;
  recordUpgrade(offer,null);
  return true;
}

function validPrice(price: number): boolean { return Number.isSafeInteger(price) && price >= 0; }

/** An issued offer fixes the item and price until departure. Future catalog editions
 * may extend and reprice the pool. Validate the actual shelf against the actual receipts. */
function validShelf(shelf: ShopOffer[], issuedTo: Set<string>, paid: Map<ShopSlot,Purchase>, seals: Set<string>, entryLevels: BookLevels): boolean {
  const slots: ShopSlot[] = ['seal1','seal2','material','book'];
  return slots.every((slot,index) => {
    const offer = shelf[index];
    if (!offer || offer.slot !== slot || !validPrice(offer.price)) return false;
    const purchase = paid.get(slot);
    if (offer.sold !== Boolean(purchase) || (purchase && (offer.price !== purchase.price || offer.itemId !== purchase.itemId))) return false;
    if (slot === 'material') return data.edits.some(row => row.id === offer.itemId);
    if (slot === 'book') {
      const eligible = data.books.filter(row => (entryLevels[row.patternId] ?? 0) < row.maxLevel);
      return eligible.length ? eligible.some(row => row.id === offer.itemId) : offer.itemId === '' && !offer.sold;
    }
    return seals.has(offer.itemId) && !issuedTo.has(offer.itemId) && (index === 0 || shelf[0].itemId !== offer.itemId);
  });
}

function sameEntries<T>(a: Record<string,T>, b: Readonly<Record<string,T>>): boolean {
  return !!b && Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key,value]) => b[key] === value);
}

/** Replay the prices written on the receipts and the replacement history. Free dragging
 * changes positions independently, so the final inventory is compared by membership. */
export function validMarket(saved: GameState): boolean {
  const rule = data.runRules[0];
  if (!Array.isArray(saved.shopOffers) || saved.shopOffers.length !== 4 || !Array.isArray(saved.purchases)) return false;
  const seals = new Set(data.seals.map(row => row.id));
  const owned = new Set(rule.startingSeals);
  const edits: CardEdits = {};
  const levels: BookLevels = {};
  let wallet = rule.startingFee;
  let cursor = 0;
  for (let index = 0; index <= saved.encounterIndex; index++) {
    const issuedTo = new Set(owned);
    const entryLevels = {...levels};
    if (index === saved.encounterIndex && (!sameEntries(edits,saved.hostSample!.cardEdits)
      || !sameEntries(levels,saved.hostSample!.bookLevels))) return false;
    const paid = new Map<ShopSlot,Purchase>();
    const seat = saved.receipts[index];
    if (seat) {
      if (!sameEntries(edits,seat.context.cardEdits!) || !sameEntries(levels,seat.context.bookLevels!)) return false;
      wallet += seat.reward;
    }
    while (cursor < saved.purchases.length) {
      const purchase = saved.purchases[cursor];
      if (!purchase || !Number.isSafeInteger(purchase.encounterIndex) || purchase.encounterIndex < index) return false;
      if (purchase.encounterIndex !== index) break;
      if (!seat || (index === saved.encounterIndex && saved.phase === 'result')) return false;
      if (paid.has(purchase.slot) || !validPrice(purchase.price) || wallet < purchase.price) return false;
      if (purchase.slot === 'material') {
        const card = data.cards.find(row => row.id === purchase.cardId);
        if (!card || !data.edits.some(row => row.id === purchase.itemId)
          || (edits[card.id] ?? null) !== purchase.replacedId || edits[card.id] === purchase.itemId) return false;
        edits[card.id] = purchase.itemId;
      } else if (purchase.slot === 'book') {
        const book = data.books.find(row => row.id === purchase.itemId);
        if (!book || purchase.replacedId !== null || purchase.cardId !== undefined) return false;
        const level = levels[book.patternId] ?? 0;
        if (level >= book.maxLevel) return false;
        levels[book.patternId] = level + 1;
      } else {
        if (!['seal1','seal2'].includes(purchase.slot) || purchase.cardId !== undefined ||
          !seals.has(purchase.itemId) || issuedTo.has(purchase.itemId) || owned.has(purchase.itemId)) return false;
        if (owned.size === rule.maxSeals) {
          if (!owned.delete(purchase.replacedId!)) return false;
        } else if (purchase.replacedId !== null) return false;
        owned.add(purchase.itemId);
      }
      wallet -= purchase.price;
      paid.set(purchase.slot,purchase);
      cursor++;
    }
    if (index === saved.encounterIndex && !validShelf(saved.shopOffers,issuedTo,paid,seals,entryLevels)) return false;
  }
  return cursor === saved.purchases.length && wallet === saved.feeBalance && owned.size === saved.sealOrder.length
    && saved.sealOrder.every(id => owned.has(id)) && sameEntries(edits,saved.cardEdits) && sameEntries(levels,saved.bookLevels);
}
