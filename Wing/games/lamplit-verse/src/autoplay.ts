import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from './data.ts';
import { journalActions } from './scenes/journal.ts';
import { discardSelected, enterShop, moveCard, moveSeal, preview, scoreCards, submitSelected, toggleCard } from './rules.ts';
import { tableActions } from './scenes/table.ts';
import { checkpoint, depart, finishReceipt, navigate, purchaseBook, purchaseMaterial, purchaseSeal, startRun, visitShop } from './session.ts';
import { chooseTableTurn } from './turn-policy.ts';
import { shopActions } from './scenes/print-shop.ts';
import { chooseWares, multiplyLast, type ShoppingChoice } from './shop-policy.ts';
import { state } from './state.ts';

let sceneId: string | null = null;
let wait = 0;
let shopBeat:'browse'|'buy'|'pickSlip'|'mount'|'arrange'='browse';
let shopping:ShoppingChoice|undefined;
let pending: ReturnType<typeof chooseTableTurn> | undefined;
let chaptersRead=0;
let turnedLeaf=false;
let receiptReadableAt=0;

// Featured bills use the normal desk and its ordered sound and light cues.
let recitalSpeed = 1;
let shownFiveSealCrossing = false;
let preparedRecital = false;

function browseExhibitionShop(wing: WingContext, showNextDesk = true) {
  for (let stock=0; stock<state.shopOffers.length; stock++) {
    const item=chooseWares();
    if (!item) break;
    const paid=item.slot==='material' ? !!item.cardId && purchaseMaterial(wing,item.cardId)
      : item.slot==='book' ? purchaseBook(wing) : purchaseSeal(wing,item.slot);
    if (!paid) return;
    if (item.slot==='seal1'||item.slot==='seal2') {
      const order=multiplyLast();
      if(order) moveSeal(state.sealOrder[order.from],order.to);
    }
  }
  depart(wing,showNextDesk);
}

// Between featured recitals the receipt stays on the desk while the exhibition
// plays one legal hand per frame. The next purchase uses that seat's paid ledger.
function featureCrossing(bill: ReturnType<typeof preview>, seals: readonly string[]) {
  if (!bill || shownFiveSealCrossing || state.encounterIndex < Math.floor(data.encounters.length/2)
    || state.score + bill.total < state.target) return false;
  const active = bill.steps.filter(step=>step.kind==='seal' && !step.frozen && step.triggered!==false);
  return data.encounters[state.encounterIndex].stageId===data.stages.at(-1)?.id ||
    (seals.length===data.runRules[0].maxSeals && active.length===seals.length);
}

function playBetweenReceipts(wing: WingContext, turn=chooseTableTurn()) {
  const feature = turn.action==='play' && featureCrossing(scoreCards(turn.ids,turn.sealOrder),turn.sealOrder);
  turn.sealOrder.forEach((id,i)=>moveSeal(id,i));
  if (turn.action==='play') turn.ids.forEach((id,i)=>moveCard(id,i));
  turn.ids.forEach(toggleCard);
  if (feature) {
    preparedRecital=true;
    navigate(wing,'table');
    return;
  }
  if (turn.action==='discard') discardSelected();
  else if (submitSelected() && state.seatOutcome!=='playing') finishReceipt(wing);
  checkpoint(wing);
  if (state.phase==='end') navigate(wing,'end');
}

/** Only inspect public hand information. All changing actions are the same
 * commands as a tap, a drag, 出牌 or 弃牌. Keep the choice stable through its gestures. */
export function autoplay(dt: number, game: PlayGame, wing: WingContext): void {
  if (!wing.autoplay || wing.pause.paused) return;
  const scene = wing.scenes.current;
  const first = state.encounterIndex === 0;
  if (scene !== sceneId) {
    sceneId=scene;
    pending=undefined;
    wait=scene==='title' ? .4 : scene==='result' && first ? .75 : .16;
    // Give the opening receipt real reading time even when the exhibition clock
    // advances several game seconds per second of visible screen time.
    if(scene==='result') receiptReadableAt=performance.now()+(first?400:70);
    if(scene==='shop') { shopBeat='browse'; shopping=undefined; }
    if(scene==='journal') turnedLeaf=false;
  }
  const reading = scene === 'journal' || (first && scene === 'shop');
  const exhibitionSpeed = first && scene === 'table' ? 1 : state.encounterIndex < 3 ? 8 : 14;
  game.timeScale = scene === 'table' && tableActions.reciting() ? recitalSpeed : reading ? 5 : exhibitionSpeed;
  wait-=dt;
  if(wait>0)return;
  wait=first ? .14 : .08;
  if(scene==='title'){
    chaptersRead=0;
    shownFiveSealCrossing=false;
    preparedRecital=false;
    return startRun(game,wing);
  }
  if(scene==='result'){
    if(performance.now()<receiptReadableAt)return;
    if(state.phase==='table') return playBetweenReceipts(wing);
    if(state.phase==='end') return navigate(wing,'end');
    const count=state.verseIds.length;
    if(count>chaptersRead && count===2 && journalActions.open(wing)){
      chaptersRead=count;
      return;
    }
    // Between host recitals the receipt doubles as the exhibition's shop stop.
    // Settle every ordinary offer and purchase before advancing the deck.
    if (state.encounterIndex>=1) {
      if (state.phase==='result') enterShop();
      if (state.phase==='shop') browseExhibitionShop(wing,false);
      return;
    }
    return visitShop(wing);
  }
  if(scene==='journal'){
    if(!turnedLeaf && journalActions.previous()){turnedLeaf=true;wait=.65;}
    else journalActions.close();
    return;
  }
  if(scene==='shop') {
    if (!shopActions.ready) return;
    if (state.encounterIndex>=2) {browseExhibitionShop(wing);return;}
    // Leave time to read the quote, see the sale, and watch the case settle.
    if(shopBeat==='browse') {
      shopping=chooseWares();
      if(!shopping){shopActions.leave();return;}
      if(shopActions.select(shopping.slot)) {shopBeat='buy';wait=first ? .56 : .35;}
    } else if(shopBeat==='buy') {
      if(shopping?.slot==='material'){
        if(shopActions.openWorkshop())shopBeat='pickSlip';
      } else if(shopping?.slot==='book'){
        void shopActions.buyBook();shopBeat='browse';
      } else {
        void shopActions.buy();shopBeat='arrange';
      }
      wait=first ? .62 : .4;
    } else if(shopBeat==='pickSlip') {
      if(shopping?.cardId && shopActions.chooseCard(shopping.cardId))shopBeat='mount';
      wait=first ? 1.2 : .4;
    } else if(shopBeat==='mount') {
      void shopActions.applyEdit();
      shopBeat='browse';wait=first ? .7 : .45;
    } else if(shopBeat==='arrange') {
      const move=multiplyLast();
      if(move)shopActions.move(move.from,move.to);
      shopBeat='browse';wait=.48;
    }
    return;
  }
  if(scene!=='table'||!tableActions.ready())return;
  if(state.seatOutcome!=='playing')return;
  if (preparedRecital) {
    recitalSpeed=3;
    game.timeScale=recitalSpeed;
    if (tableActions.play()) {shownFiveSealCrossing=true;preparedRecital=false;}
    return;
  }
  if(!pending) pending=chooseTableTurn();
  if(!pending.ids.length)return;
  if (state.encounterIndex===1 && pending.action==='play' &&
      state.score+(scoreCards(pending.ids,pending.sealOrder)?.total ?? 0)>=state.target) {
    // The opening recital has demonstrated settlement. After the visible
    // redraft, carry this winning hand directly to its paid receipt.
    playBetweenReceipts(wing,pending);
    pending=undefined;
    navigate(wing,state.phase);
    return;
  }
  if(pending.action==='play') {
    const sealSlot=pending.sealOrder.findIndex((id,i)=>id!==state.sealOrder[i]);
    if(sealSlot>=0) {
      tableActions.swap('seal',pending.sealOrder[sealSlot],sealSlot);
      return;
    }
    // Preserve the rest of the rack. Reorder only when the chosen line isn't already in hand order.
    const inRack=state.hand.filter(id=>pending!.ids.includes(id));
    const mismatch=inRack.findIndex((id,i)=>id!==pending!.ids[i]);
    if(mismatch>=0) {
      tableActions.swap('card',pending.ids[mismatch],state.hand.indexOf(inRack[mismatch]));
      return;
    }
  }
  // After the teaching seat the demonstrator may tap several visible slips
  // together. The desk still checks each tap and plays the complete scored line.
  if(!first && !state.selected.length && pending.ids.length>1){
    tableActions.draft(pending.ids);
    return;
  }
  const extra=state.selected.find(id=>!pending!.ids.includes(id));
  if(extra){tableActions.select(extra);return;}
  const missing=pending.ids.find(id=>!state.selected.includes(id));
  if(missing){tableActions.select(missing);return;}
  if(pending.action==='discard') tableActions.discard();
  else {
    const bill = preview();
    const laterFullRack = featureCrossing(bill,state.sealOrder);
    recitalSpeed = first ? 1 : laterFullRack ? 3 : 8;
    game.timeScale = recitalSpeed;
    if (tableActions.play() && laterFullRack) shownFiveSealCrossing = true;
  }
  pending=undefined;
}
