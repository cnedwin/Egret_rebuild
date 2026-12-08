import {content,type UpgradeRow,type PassiveRow} from './data.ts';
import {baseDamageBonus,gateCapacity} from './workshop.ts';
import {state,type GameState} from './state.ts';

export function passiveValue(effect:PassiveRow['effect'],run=state):number {
  return Object.entries(run.passives).reduce((sum,[id,n])=> {
    const item=content.passives[id];
    return sum+(item?.effect===effect?n*item.value:0);
  },0);
}
export function turnCapacity(run=state):number {
  return content.rules.ammo+passiveValue('capacity',run)+passiveValue('turnAmmo',run);
}
export function consumeEffect(effect:PassiveRow['effect']):void {
  for(const id of Object.keys(state.passives)) if(content.passives[id].effect===effect) delete state.passives[id];
}
export function finishBlessings():void {
  for(const id of Object.keys(state.passives)) if(content.passives[id].repeat) delete state.passives[id];
}
export function legalUpgrade(card:UpgradeRow,run:GameState=state):boolean {
  if(card.kind!=='passive' && !Object.hasOwn(content.baseTubes,card.target)) return false;
  const rank=run.inventory[card.target]??0;
  if(card.kind==='new') return !rank && Object.keys(run.inventory).length<content.rules.limitTubes;
  if(card.kind==='level') return rank>0 && rank<content.rules.maxTubeLevel;
  const item=content.passives[card.target];
  return !!item && (!!item.repeat || (run.passives[item.id]??0)<(item.cap??0));
}
/** Recipe order is also the order in which the shop prints possible partners. */
export function partnersOf(id:string):string[] {
  return content.recipes.filter(r=>r.a===id||r.b===id).map(r=>r.a===id?r.b:r.a);
}
/** Hash the immutable run seed and wave. Generating previews never consumes RNG. */
function cardOrder(id:string):number {
  let h=Math.imul(state.wave+1,2654435761)^state.seed;
  for(const c of id){h=Math.imul(h^c.charCodeAt(0),16777619);h^=h>>>13;}
  return h>>>0;
}
export function dealOffers():string[] {
  const pool=Object.values(content.upgrades).filter(card=>legalUpgrade(card)).sort((a,b)=>cardOrder(a.id)-cardOrder(b.id));
  const partners=partnersOf(state.selectedTube);
  const preferred=new Set([state.selectedTube,partners.find(id=>state.inventory[id])]);
  // Odd waves advertise a recipe. Even waves display a seed-rotated open tube
  // so a four-slot bag can discover the whole catalogue over successive runs.
  const pursuingDiscovery=state.wave===2 && state.selectedTube!==content.hero.tube
    && state.selectedTube!==partnersOf(content.hero.tube)[0];
  const partner=state.wave%2||pursuingDiscovery?partners.find(id=>!state.inventory[id]):undefined;
  const catalogue=Object.values(content.upgrades).filter(c=>c.kind==='new'&&legalUpgrade(c));
  const discovery=catalogue.length?catalogue[(state.seed+Math.floor(state.wave/2))%catalogue.length]:undefined;
  const levels=pool.filter(c=>c.kind==='level').sort((a,b)=>
    Number(preferred.has(b.target))-Number(preferred.has(a.target))
    ||state.inventory[a.target]-state.inventory[b.target]
    ||Number(b.target===state.selectedTube)-Number(a.target===state.selectedTube));
  const slots=[
    catalogue.find(c=>c.target===partner)??discovery,
    levels[0],pool.find(c=>c.kind==='passive')
  ];
  // On a return visit the first stall can also show a different school of
  // fireworks. Equipping it puts its missing companion in wave two's window.
  if(state.runId>1 && state.wave===1) {
    const alternatives=catalogue.filter(card=>card.id!==slots[0]?.id);
    if(alternatives.length) slots[2]=alternatives[state.seed%alternatives.length];
  }
  const chosen=slots.slice(0,content.rules.draftSize);
  const reserved=new Set(chosen.filter(c=>c!==undefined).map(c=>c.id));
  for(let i=0;i<content.rules.draftSize;i++){
    if(chosen[i]) continue;
    const fallback=pool.find(c=>!reserved.has(c.id));
    if(!fallback) throw new Error('花签池不足三张');
    chosen[i]=fallback;
    reserved.add(fallback.id);
  }
  return chosen.map(c=>c.id);
}
export function previewUpgrade(id:string):{before:number;after:number} {
  const card=content.upgrades[id];
  const before=(card.kind==='passive'?state.passives:state.inventory)[card.target]??0;
  return {before,after:before+1};
}
/** All quantities printed on the stall come from this run and its loaded rows. */
export function slipDetails(id:string,lang:'zh'|'en'):string {
  const card=content.upgrades[id],tube=content.tubes[card.target];
  const text=lang==='zh'?card.descriptionZh:card.descriptionEn;
  const {before,after}=previewUpgrade(id);
  const values:Record<string,number>={};
  if(tube) {
    for(const [key,n] of Object.entries(tube)) if(typeof n==='number') values[key]=n;
    const hit=(level:number)=>level?tube.damage+baseDamageBonus()+(level-1)*content.rules.levelDamage+passiveValue('turnDamage'):0;
    const ratio=tube.childDamageScale??tube.fallScale??tube.chainScale??0;
    const a=hit(before),b=hit(after);
    Object.assign(values,{a,b,subA:Math.ceil(a*ratio),subB:Math.ceil(b*ratio),
      maxA:a?a+(tube.maxBeads??0):0,maxB:b+(tube.maxBeads??0),radius:(tube.blastRadius??0)+passiveValue('radius')});
  } else {
    const item=content.passives[card.target];
    values.value=item.value;
    values.cap=item.cap??0;
    values.hpA=state.hp;
    values.hpB=Math.min(gateCapacity(),state.hp+(item.heal??0));
  }
  return text.replace(/\{(\w+)\}/g,(_,key)=>String(values[key]));
}
export function applyUpgrade(card:UpgradeRow):void {
  if(!legalUpgrade(card)) return;
  const ledger=card.kind==='passive'?state.passives:state.inventory;
  ledger[card.target]=(ledger[card.target]??0)+1;
  const heal=card.kind==='passive'?content.passives[card.target].heal:0;
  if(heal) state.hp=Math.min(gateCapacity(),state.hp+heal);
}
