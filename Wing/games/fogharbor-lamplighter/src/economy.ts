import { data } from './data.ts';
import { state, voyageNumber, type Career, type Run, type Settlement } from './state.ts';

export type PersistCareer=(next:Career)=>boolean|void;
let saving=false;
export function commitCareer(candidate:Career,persist?:PersistCareer):boolean {
  if(saving)return false;
  saving=true;
  try{
    if(persist?.(candidate)===false)return false;
    state.career=candidate;return true;
  }catch{return false}finally{saving=false}
}

// The live field has a receipt writer. Headless rules runs bank directly in their own ledger.
const liveVoyages=new WeakSet<Run>();
export function requireSavedReceipt(r:Run):void {liveVoyages.add(r);}
export function receiptPending(r:Run):boolean {
  return r.phase==='end' && state.career.lastReceipt!==r.id && voyageNumber(r.id)>state.career.settledThrough;
}
export function receiptCareer(r:Run):Career {
  const c=state.career,serial=voyageNumber(r.id);
  if(r.outcome==='playing' || !receiptPending(r))return c;
  const receipt:Settlement={id:r.id,ground:r.groundCoins,card:r.cardCoins,legacy:r.legacyCoins,
    bonus:r.winBonus,total:r.coins+r.winBonus,outcome:r.outcome};
  return {...c,runs:c.runs+1,wins:c.wins+(r.outcome==='won'?1:0),
    bestTime:Math.max(c.bestTime,r.time),bestKills:Math.max(c.bestKills,r.kills),
    coins:c.coins+receipt.total,goldBanked:c.goldBanked+receipt.total,lastReceipt:r.id,
    lastSettlement:receipt,settledThrough:serial,revision:c.revision+1};
}
export function settleVoyage(r:Run):void {
  if(r.outcome==='playing')return;
  r.winBonus=r.outcome==='won'?data.rules.winBonus:0;
  if(!liveVoyages.has(r))state.career=receiptCareer(r);
}
export function closeVoyage(r:Run,reason:NonNullable<Run['endReason']>):void {
  r.endReason=reason;r.phase='end';r.outcome=reason==='berth'?'won':'lost';r.cards=[];
  settleVoyage(r);
}
