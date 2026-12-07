import type { Bill } from './state.ts';
import { evaluateVerse, type VerseContext } from './verse.ts';

export function recordedImpressions(bill:Bill) {
  return bill.steps.flatMap(step=>{
    if(step.kind!=='seal'||!step.sealId)return [];
    const gain=step.subtotal-step.beforeBase*step.beforeMultiplier;
    const triggered=step.triggered??(gain!==0);
    const status=step.frozen?'frozen':triggered?'struck':'inactive';
    return [{id:step.sealId,status,gain}];
  });
}

/** Keep the written line, its crafts, study, and host instruction identical.
 * Moving one impression swaps it with its immediate neighbour. */
export function onePlaceEarlier(bill:Bill,id:string,context:VerseContext) {
  const order=recordedImpressions(bill).map(mark=>mark.id);
  const i=order.indexOf(id);
  if(i<1)return;
  [order[i-1],order[i]]=[order[i],order[i-1]];
  return evaluateVerse(bill.cardIds,order,context)?.total;
}
