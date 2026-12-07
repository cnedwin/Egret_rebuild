import type { WingContext } from '@egret/wing/runtime';

export interface NamedRow { id: string; zh: string; en: string }
export interface Card extends NamedRow { season: string; rank: number; slotId: string }
export interface Pattern extends NamedRow {
  priority: number;
  condition: 'any' | 'pair' | 'seasonSum' | 'ascending' | 'sumToLast' | 'sameRank'
    | 'twoPairs' | 'oneSeason' | 'fourSeasons' | 'threeAndTwo' | 'seasonRun';
  exampleIds: string[];
  count: number;
  argument: number;
  base: number;
  multiplier: number;
  descriptionZh: string;
  descriptionEn: string;
}
export interface Seal extends NamedRow {
  sample: {
    cardIds: string[]; sealIds: string[];
    firstPlay?: boolean; lastPlay?: boolean; usedDiscard?: boolean; cardEdits?: CardEdits;
  };
  condition: { type: 'always' } | { type: 'perSeason'; season: string }
    | { type: 'perRank'; min: number; max: number } | { type: 'length'; count: number }
    | { type: 'repeatedRank' | 'lastEven' | 'firstOdd' | 'firstPlay' | 'lastPlay' | 'usedDiscard' | 'hasEditedSlip' }
    | { type: 'distinctRanks' | 'sameSeasonEnds' | 'differentSeasonEnds' | 'sameRankEnds'
        | 'balancedParity' | 'increasing' | 'decreasing'; minCount: number }
    | { type: 'pairSum'; sum: number } | { type: 'baseAtLeast' | 'multiplierAtLeast'; threshold: number };
  operation: 'addBase' | 'addMultiplier' | 'multiplyMultiplier';
  value: number;
  priceId: string;
  slot: string;
  shortZh: string;
  shortEn: string;
  descriptionZh: string;
  descriptionEn: string;
}
export interface Edit extends NamedRow {
  slot: string; priceId: string; bandColor: number; operation: 'addPoints' | 'multiplyRank' | 'addMultiplier'; value: number;
  descriptionZh: string; descriptionEn: string;
}
export interface Book extends NamedRow {
  patternId: string; slot: string; priceId: string; maxLevel: number; basePerLevel: number; multiplierPerLevel: number;
}
export type CardEdits = Record<string,string>;
export type BookLevels = Record<string,number>;

export interface Price { id: string; amount: number }
export interface OpeningStall {
  id: string; encounterId: string; sealIds: string[]; editId: string; bookId: string;
}

interface SlottedRow extends NamedRow { slot: string }
interface PlaySlot { id: string; order: number; x: number; y: number }
export interface Stage extends NamedRow {
  hostId: string; verseId: string; view: string;
  windowLight?: {shape:'ripple'|'rain'|'down'|'petal'|'silver'|'snow'|'smoke'|'ember';
    x:number; y:number; dx:number; dy:number; tint:number};
}
export interface Edict {
  operation: 'seasonDeduct' | 'firstZero' | 'maxPlayCards' | 'duplicateMultiplierDeduct'
    | 'discardLimit' | 'seasonZero' | 'preSealBaseCap' | 'freezeRightSeal';
  value: number;
}
export interface Host extends SlottedRow {
  gesture?: { reach:number; bow:number; lift:number };
  edict: Edict;
  edictZh: string; edictEn: string;
  lineZh: string; lineEn: string;
  sampleZh: string; sampleEn: string;
}
export interface Encounter {
  id: string; stageId: string; seat: 'small' | 'middle' | 'large'; target: number; fee: number; bloomMultiplier: number;
  shortLimit: number; shortBonus: number; seasonBonus: number; hasEdict: boolean;
}
interface RunRules {
  id: string;
  handSize: number;
  maxSelected: number;
  maxSeals: number;
  shopReserve: number;
  discardBatch: number;
  alternateHandPeriod: number;
  plays: number;
  discards: number;
  startingFee: number;
  remainingPlayBonusCap: number;
  openingCards: string[];
  startingSeals: string[];
  hostThresholdDivisor: number;
  hostDiscardBatch: number;
}
interface Catalog {
  seasons: (NamedRow & { color: number })[];
  cards: Card[];
  patterns: Pattern[];
  seals: Seal[];
  edits: Edit[];
  books: Book[];
  prices: Price[];
  openingStalls: OpeningStall[];
  playSlots: PlaySlot[];
  stages: Stage[];
  encounters: Encounter[];
  hosts: Host[];
  verses: NamedRow[];
  runRules: RunRules[];
}

// Only tables.json owns content. Keep array identities out of rules and views so a
// single successful load can replace every table together, including in headless tests.
export const data: Catalog = {
  edits: [], books: [], seasons: [], cards: [], patterns: [], seals: [], prices: [], openingStalls: [], playSlots: [],
  stages: [], encounters: [], hosts: [], verses: [], runRules: []
};

function validateReferences(catalog: Catalog): void {
  function references<K extends keyof Catalog>(table: K, field: keyof Catalog[K][number],
    target: keyof Catalog, many = false): void {
    const ids = new Set(catalog[target].map(row => row.id));
    catalog[table].forEach((row, index) => {
      const value = (row as Catalog[K][number])[field];
      const values = many && Array.isArray(value) ? value : [value];
      if ((many && !Array.isArray(value)) || values.some(id => typeof id !== 'string' || !ids.has(id))) {
        throw new Error(`tables.json ${table} 第 ${index + 1} 行（${row.id}）字段 ${String(field)} 引用了无效的 ${target} 标识：${JSON.stringify(value)}`);
      }
    });
  }
  references('cards', 'season', 'seasons');
  references('encounters', 'stageId', 'stages');
  references('stages', 'hostId', 'hosts');
  references('stages', 'verseId', 'verses');
  references('seals', 'priceId', 'prices');
  references('edits', 'priceId', 'prices');
  references('books', 'priceId', 'prices');
  references('books', 'patternId', 'patterns');
  references('openingStalls', 'encounterId', 'encounters');
  references('openingStalls', 'sealIds', 'seals', true);
  references('openingStalls', 'editId', 'edits');
  references('openingStalls', 'bookId', 'books');
  references('patterns', 'exampleIds', 'cards', true);
  references('runRules', 'openingCards', 'cards', true);
  references('runRules', 'startingSeals', 'seals', true);
}

export function loadData(wing: Pick<WingContext, 'table'>): void {
  function requireRows<K extends keyof Catalog>(key: K): Catalog[K] {
    const rows = wing.table<Catalog[K][number]>(key, []);
    if (!Array.isArray(rows) || !rows.length) {
      throw new Error('tables.json 缺少内容，请检查表 ' + key);
    }
    return rows as Catalog[K];
  }
  const catalog: Catalog = {
    edits: requireRows('edits'), books: requireRows('books'),
    seasons: requireRows('seasons'), cards: requireRows('cards'),
    patterns: requireRows('patterns'), seals: requireRows('seals'),
    prices: requireRows('prices'), openingStalls: requireRows('openingStalls'),
    playSlots: requireRows('playSlots'), stages: requireRows('stages'),
    encounters: requireRows('encounters'), hosts: requireRows('hosts'),
    verses: requireRows('verses'), runRules: requireRows('runRules')
  };
  validateReferences(catalog);
  catalog.playSlots = [...catalog.playSlots].sort((a,b) => a.order-b.order);
  Object.assign(data, catalog);
}
