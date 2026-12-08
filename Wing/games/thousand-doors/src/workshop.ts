import {content,type CraftRow} from './data.ts';
import {state,type GameState} from './state.ts';

export type ShopKind='hero'|'arena'|'craft';
function permits(kind:'hero'|'arena'):string[] {
  return kind==='hero'?state.ownedHeroes:state.ownedArenas;
}
export function rankOf(kind:ShopKind,id:string):number {
  return kind==='craft'?(state.craftRanks[id]??0):Number(permits(kind).includes(id));
}
export function nextPrice(kind:ShopKind,id:string):number|null {
  const rank=rankOf(kind,id);
  const rows=kind==='craft'?content.permanentUpgrades:kind==='arena'?content.arenas:content.heroes;
  if(!Object.hasOwn(rows,id)) return null;
  if(kind==='craft') return content.permanentUpgrades[id].prices[rank]??null;
  return rank?null:(kind==='hero'?content.heroes[id]:content.arenas[id]).price;
}
function openingCost():number {
  return (nextPrice('hero',content.rules.defaultHero)??0)+(nextPrice('arena',content.rules.defaultArena)??0);
}
/** Coins a purchase must leave in the purse: the default keeper and venue still to be
 * paid when the first run opens. Buying either of those two keeps nothing back. */
export function reserveFor(kind:ShopKind,id:string):number {
  const starter=(kind==='hero' && id===content.rules.defaultHero) || (kind==='arena' && id===content.rules.defaultArena);
  return starter?0:openingCost();
}
/** Coins still missing for the next rank, the reserve included: 0 when it can be bought, null when none is for sale. */
export function shortfall(kind:ShopKind,id:string):number|null {
  const price=nextPrice(kind,id);
  return price===null?null:Math.max(0,price+reserveFor(kind,id)-state.wallet);
}
/** Confirm against the displayed rank so stale or repeated taps cannot buy the next tier. */
export function purchase(kind:ShopKind,id:string,expectedRank:number):boolean {
  const price=nextPrice(kind,id);
  if(price===null || expectedRank!==rankOf(kind,id)) return false;
  if(shortfall(kind,id)!==0) return false;
  state.wallet-=price;
  if(kind==='craft') state.craftRanks[id]=expectedRank+1;
  else {
    permits(kind).push(id);
    state.ownedPermitCount=state.ownedArenas.length+state.ownedHeroes.length;
    state.profileOpened=openingCost()===0;
  }
  return true;
}
export function equip(kind:'hero'|'arena',id:string):boolean {
  if(!permits(kind).includes(id)) return false;
  if(kind==='hero') state.selectedHero=id;
  else state.selectedArena=id;
  return true;
}
export function openStarterPermits():boolean {
  const {defaultHero,defaultArena}=content.rules;
  if(state.wallet<openingCost()) return false;
  if(!rankOf('hero',defaultHero)) purchase('hero',defaultHero,0);
  if(!rankOf('arena',defaultArena)) purchase('arena',defaultArena,0);
  return state.profileOpened;
}
/** A street keeps a snapshot of its rank ledger even if the player visits the counter mid-flight. */
export function craftBonus(effect:CraftRow['effect'], ranks:Record<string,number>):number {
  return Object.entries(ranks).reduce((sum,[id,rank])=>{
    const craft=content.permanentUpgrades[id];
    return sum+(craft?.effect===effect ? craft.values[rank-1]??0 : 0);
  },0);
}
export const gateCapacity=(run=state)=>content.rules.gateHp+craftBonus('gateHp',run.runCraftRanks);
export const baseDamageBonus=(run=state)=>craftBonus('damage',run.runCraftRanks);
export const aimLength=(run=state)=>content.rules.aimLength+craftBonus('aimLength',run.runCraftRanks);
export const clearReward=(run=state)=>content.rules.waveReward+craftBonus('waveReward',run.runCraftRanks);

/** Select the data rows read by the shared geometry, scene and aiming adapters. */
export function bindStreet(hero:string,arena:string):void {
  content.hero=content.heroes[hero];
  content.tube=content.baseTubes[content.hero.tube];
  content.arena=content.arenas[arena];
}

/** Validate both ledgers and both loadouts before changing the live geometry or wallet. */
export function validWorkshopSave(run:GameState):boolean {
  function validPermits(list:string[],catalogue:object) {
    return Array.isArray(list) && list.every(id=>typeof id==='string' && Object.hasOwn(catalogue,id))
      && new Set(list).size===list.length;
  }
  function validRanks(ledger:Record<string,number>) {
    return !!ledger && typeof ledger==='object' && !Array.isArray(ledger) && Object.entries(ledger).every(([id,n])=>
      Object.hasOwn(content.permanentUpgrades,id) && Number.isSafeInteger(n) && n>0 && n<=content.permanentUpgrades[id].prices.length);
  }
  if(!validPermits(run.ownedHeroes,content.heroes) || !validPermits(run.ownedArenas,content.arenas)
    || run.ownedPermitCount!==run.ownedHeroes.length+run.ownedArenas.length
    || !validRanks(run.craftRanks) || !validRanks(run.runCraftRanks)) return false;
  if(Object.keys(run.runCraftRanks).some(id=>run.runCraftRanks[id]>(run.craftRanks[id]??0))) return false;
  const {defaultHero,defaultArena}=content.rules;
  const hasHero=run.ownedHeroes.includes(defaultHero),hasArena=run.ownedArenas.includes(defaultArena);
  if(run.profileOpened!==(hasHero && hasArena) || (!run.profileOpened && run.phase!=='front')) return false;
  const selectable=(id:string,list:string[],starter:string)=>list.includes(id) || (!run.profileOpened && id===starter);
  if(!selectable(run.selectedHero,run.ownedHeroes,defaultHero) || !selectable(run.activeHero,run.ownedHeroes,defaultHero)
    || !selectable(run.selectedArena,run.ownedArenas,defaultArena) || !selectable(run.activeArena,run.ownedArenas,defaultArena)) return false;
  const reserve=(hasHero?0:content.heroes[defaultHero].price)+(hasArena?0:content.arenas[defaultArena].price);
  return run.wallet>=reserve;
}
