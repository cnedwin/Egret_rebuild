import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { RaceData } from './defaults.ts';

type SourceRows = Omit<RaceData,'cups'> & {cups:Omit<RaceData['cups'][number],'tracks'>[]};
export type PackagedTables = {[K in keyof SourceRows]?: {rows:SourceRows[K]}};
export interface RacePackage {tables?:PackagedTables; tuning?:Record<string,number>}

// Wing packages the editor JSON in boot.json on the stage and embeds it in standalone games.
export async function readRacePackage():Promise<RacePackage> {
  const inline=(globalThis as typeof globalThis & {__WING_INLINE_BOOT__?:RacePackage}).__WING_INLINE_BOOT__;
  if(inline)return inline;
  const params=new URLSearchParams(location.search),id=params.get('project');
  if(!id)return {};
  const url=new URL('/games-live/'+encodeURIComponent(id)+'/boot.json',location.href);
  if(params.has('rev'))url.searchParams.set('rev',params.get('rev'));
  try {
    const response=await fetch(url);
    return response.ok?await response.json():{};
  } catch {return {};}
}

export function loadData(wing:Pick<WingContext<Play3DGame>,'table'>, packaged:PackagedTables={}):RaceData {
  function rows<K extends keyof SourceRows>(id:K):SourceRows[K] {
    const base=packaged[id]?.rows??[];
    const live=wing.table<{id:string}>(id,base);
    if(live===base)return live as SourceRows[K];
    const byId=new Map<string,{id:string}>(base.map(row=>[row.id,row] as const));
    return live.map(row=>({...byId.get(row.id),...row})) as SourceRows[K];
  }
  const tracks=rows('tracks');
  const cups=rows('cups').map(cup=>({...cup,tracks:tracks.filter(t=>t.cupId===cup.id).map(t=>t.id)}));
  return {
    drivers:rows('drivers'), vehicles:rows('vehicles'), parts:rows('parts'), rivals:rows('rivals'),
    difficulties:rows('difficulties'), tracks, cups, items:rows('items'),
    driftTiers:rows('driftTiers'), raceRules:rows('raceRules'), placingPoints:rows('placingPoints'),
    cupRewards:rows('cupRewards'), banks:rows('banks'), shoreScenery:rows('shoreScenery'),
    duskSites:rows('duskSites'), groves:rows('groves'), sounds:rows('sounds'), menuMusic:rows('menuMusic')
  };
}
