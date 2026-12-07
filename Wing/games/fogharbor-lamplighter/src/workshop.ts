import { data } from './data.ts';
import { state, type Career } from './state.ts';
import { campBonuses } from './stats.ts';
import { commitCareer, type PersistCareer } from './economy.ts';

function previewStat(id:string,rank:number):number {
  const row=data.metaUpgrades.find(x=>x.id===id)!;
  const amount=campBonuses({...state.career.campRanks,[id]:rank})[row.stat];
  switch(row.stat){
    case 'hp':return data.rules.hp+amount;
    case 'speed':return Math.min(data.rules.maxWalkSpeed,data.rules.walkSpeed*(1+amount));
    case 'damage':case 'xp':return 1+amount;
    case 'cooldown':return Math.max(data.rules.minCooldownFactor,1-amount);
    case 'pickup':return data.rules.pickRadius+amount;
    default:return amount;
  }
}
export function previewUpgrade(id:string) {
  const row=data.metaUpgrades.find(x=>x.id===id);if(!row)return;
  const rank=state.career.campRanks[id]??0,nextRank=Math.min(rank+1,row.maxRank),maxed=rank>=row.maxRank;
  const cost=maxed?0:row.basePrice*(rank+1);
  return {id,rank,nextRank,cost,current:previewStat(id,rank),next:previewStat(id,nextRank),maxed,
    affordable:!maxed && state.career.coins>=cost};
}
export function purchaseUpgrade(id:string,expectedRank:number,persist?:PersistCareer):boolean {
  const p=previewUpgrade(id);if(!p || !p.affordable || p.rank!==expectedRank)return false;
  const c=state.career;
  const next:Career={...c,campRanks:{...c.campRanks,[id]:p.nextRank},coins:c.coins-p.cost,revision:c.revision+1};
  return commitCareer(next,persist);
}
