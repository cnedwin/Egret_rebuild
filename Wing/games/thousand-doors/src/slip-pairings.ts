import { content } from './data.ts';
import { eligibleRecipes } from './fusion.ts';
import { previewUpgrade } from './rewards.ts';
import { state } from './state.ts';

/** Dry-run one offered upgrade. Don't spend it, deal again or count unrelated ready pairs. */
export function slipPairings(id:string) {
  const row=content.upgrades[id];
  if(!row || row.kind==='passive')return [];
  const target=row.target, after=previewUpgrade(id).after;
  const inventory={...state.inventory,[target]:after};
  const ready=eligibleRecipes({...state,inventory});
  return content.recipes.filter(r=>r.a===target || r.b===target).map(r=>{
    const partner=r.a===target?r.b:r.a;
    const pair=content.tubes[partner];
    const owned=(inventory[r.result]??0)>0;
    const steps=Math.max(0,content.rules.maxTubeLevel-after)+
      Math.max(0,content.rules.maxTubeLevel-(inventory[partner]??0));
    const blocked=!inventory[partner] && Object.keys(inventory).length>=content.rules.limitTubes;
    return {pair,blocked,result:content.tubes[r.result],owned,ready:ready.includes(r),steps};
  });
}
