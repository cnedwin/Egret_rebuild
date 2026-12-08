import { data } from './data.ts';
import { quoteBook, quoteMaterial, quoteSeal, type ShopSlot } from './market.ts';
import { prospectiveScore } from './rules.ts';
import { state } from './state.ts';

/** Try additive seals before a multiplier so conditional bonuses can be doubled. */
export function multiplyLast(): {from:number,to:number}|undefined {
  const from=state.sealOrder.findIndex(id=>data.seals.find(s=>s.id===id)?.operation==='multiplyMultiplier');
  const to=state.sealOrder.length-1;
  if(from>=0 && from<to)return {from,to};
}

export interface ShoppingChoice { slot:ShopSlot; cardId?:string }

/** The two opening shelves are public lessons. Afterwards compare the actual
 * score of the last submitted line and keep two wen for the next gathering. */
export function chooseWares():ShoppingChoice|undefined {
  const last=state.lastBill;
  if(state.phase!=='shop'||!last)return;
  const opening=data.openingStalls.find(row=>row.encounterId===data.encounters[state.encounterIndex].id);
  if(opening && state.encounterIndex===0) {
    if(quoteSeal('seal1').ok)return {slot:'seal1'};
    const cardId=data.runRules[0].openingCards[0];
    if(quoteMaterial(cardId).ok)return {slot:'material',cardId};
    return;
  }
  if(opening && state.encounterIndex===1 && quoteBook().ok)return {slot:'book'};

  const previous=prospectiveScore(last.cardIds)?.total??0;
  let best:ShoppingChoice|undefined;
  let bestGain=0, bestCost=Infinity;
  function consider(choice:ShoppingChoice, price:number, score:number) {
    const gain=score-previous;
    if (gain>0 && (gain>bestGain || (gain===bestGain && price<bestCost))) {
      best=choice; bestGain=gain; bestCost=price;
    }
  }
  for(const offer of state.shopOffers) {
    if(offer.sold||state.feeBalance-offer.price<data.runRules[0].shopReserve)continue;
    if(offer.slot==='material') {
      for(const cardId of last.cardIds) {
        if(state.cardEdits[cardId] || !quoteMaterial(cardId).ok)continue;
        const edits={...state.cardEdits,[cardId]:offer.itemId};
        const score=prospectiveScore(last.cardIds,state.sealOrder,edits)?.total??0;
        consider({slot:offer.slot,cardId},offer.price,score);
      }
    } else if(offer.slot==='book') {
      if(!quoteBook().ok)continue;
      const book=data.books.find(row=>row.id===offer.itemId)!;
      const levels={...state.bookLevels,[book.patternId]:(state.bookLevels[book.patternId]??0)+1};
      const score=prospectiveScore(last.cardIds,state.sealOrder,state.cardEdits,levels)?.total??0;
      consider({slot:offer.slot},offer.price,score);
    } else {
      const quote=quoteSeal(offer.slot);
      if(quote.ok)consider({slot:offer.slot},offer.price,prospectiveScore(last.cardIds,quote.sealOrder)?.total??0);
    }
  }
  return best;
}
