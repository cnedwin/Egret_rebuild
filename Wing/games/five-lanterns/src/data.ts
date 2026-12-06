import type { WingContext } from '@egret/wing/runtime';
import { bundledTables, bundledParameters } from './bundled-defaults.ts';

export interface Card {
  slot: string;
  id: string;
  elem: number;
  tag: string;
  cost: number;
  value: number;
  kind: 'attack' | 'block';
  zh: string;
  en: string;
  hits: number;
  pierce: number;
  block: number;
  counter: number;
  chill: number;
  growth: number;
  heal: number;
  targets: number;
  growthFirst: boolean;
  descZh: string;
  descEn: string;
}

type DataSource = Pick<WingContext, 'table' | 'tune'>;
type Element = typeof bundledTables.elements.rows[number];
type Actor = typeof bundledTables.actors.rows[number];
type Stage = typeof bundledTables.stages.rows[number];
type Bond = typeof bundledTables.bonds.rows[number];
type Tuning = Record<'playerHp' | 'energyCap' | 'swapsPerTurn' | 'castsPerTurn', number>;

export let cards: Card[];
export let elementRules: Element[];
export let bondRules: { origin: Bond; chain: Bond };
export let starter: string[];
export let tuning: Tuning;
let actors: Actor[];
let foes: typeof bundledTables.foes.rows;
let stages: Stage[];
let rewards: typeof bundledTables.rewards.rows;

const fileData: DataSource = {
  table: (_id, defaults) => defaults ?? [],
  tune: (_key, value) => value
};

export function loadData(wing:DataSource=fileData, tables=bundledTables, parameters=bundledParameters):void {
  // Wing owns the edited rows and their order. Older rows inherit newly added columns by id.
  function inherit<R extends {id:string}>(active:R[], defaults:R[]):R[] {
    const byId=new Map(defaults.map(row=>[row.id,row]));
    return active.map(row=>({...byId.get(row.id),...row}));
  }
  cards = inherit(wing.table<Card>('cards', tables.cards.rows as Card[]), tables.cards.rows as Card[]);
  elementRules = inherit(wing.table('elements', tables.elements.rows), tables.elements.rows).sort((a,b) => a.index-b.index);
  const bonds = inherit(wing.table('bonds', tables.bonds.rows), tables.bonds.rows);
  bondRules = {origin: bonds.find(row => row.id === 'origin')!, chain: bonds.find(row => row.id === 'chain')!};
  starter = wing.table('starter', tables.starter.rows).flatMap(row => Array(Math.max(0,row.count)).fill(row.card));
  actors = wing.table('actors', tables.actors.rows);
  foes = wing.table('foes', tables.foes.rows);
  stages = inherit(wing.table('stages', tables.stages.rows), tables.stages.rows);
  rewards = wing.table('rewards', tables.rewards.rows);
  tuning = Object.fromEntries(parameters.map(({key,value}) =>
    [key, Math.max(1, Math.floor(wing.tune(key,value)))])) as Tuning;
}

// The pure rules and their tests can start before a Wing scene exists.
loadData();

export const stageAt = (index:number) => stages[index];
export const stageCount = () => stages.length;
export const isFinalStage = (index:number) => index === stages.length-1;
export const foeAt = (index:number) => foes.find(row => row.id === stageAt(index).foe)!;
export const rewardAt = (index:number) => rewards.find(row => row.id === stageAt(index).reward);
export const actorAt = (side:'player'|'foe', index=0) =>
  actors.find(row => row.id === (side === 'player' ? 'keeper' : stageAt(index).foe))!;
export const actorAffinity = (side:'player'|'foe', index=0) => actorAt(side,index).elem;
export function cardOf(id:string):Card | undefined { return cards.find(row => row.id === id); }
