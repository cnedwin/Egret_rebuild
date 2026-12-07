import test from 'node:test';
import assert from 'node:assert/strict';
import { buyBook, buyMaterial, buySeal } from '../src/market.ts';
import { chooseWares, multiplyLast } from '../src/shop-policy.ts';
import { beginRun, chooseTurn, discardSelected, enterShop, leaveShop, moveCard,
  moveSeal, restore, submitSelected, toggleCard } from '../src/rules.ts';
import { report, state } from '../src/state.ts';
import { loadChapterSlice } from './catalog.ts';

test('six seats fund the opening seal and gilding, then the Crossing folio, with every purchase recoverable',t=>{
  loadChapterSlice(t, 2);
  const runs=[];
  for(let seed=1;seed<=12;seed++){
    beginRun(seed);
    let plays=0;
    while(state.phase!=='end'){
      while(state.phase==='table'){
        const turn=chooseTurn();
        if(turn.action==='play')turn.ids.forEach((id,i)=>moveCard(id,i));
        turn.ids.forEach(id=>assert.ok(toggleCard(id)));
        if(turn.action==='discard')assert.ok(discardSelected());
        else{assert.ok(submitSelected());plays++;}
      }
      assert.ok(enterShop());
      const seat=state.encounterIndex;
      for(let choice=chooseWares();choice;choice=chooseWares()){
        if(choice.slot==='material')assert.ok(buyMaterial(choice.cardId!));
        else if(choice.slot==='book')assert.ok(buyBook());
        else{
          assert.ok(buySeal(choice.slot));
          const move=multiplyLast();
          if(move)assert.ok(moveSeal(state.sealOrder[move.from],move.to));
        }
        const snapshot=structuredClone(state);
        assert.ok(restore(snapshot));
        assert.deepEqual(state,snapshot);
      }
      if(seat===0){
        assert.equal(state.feeBalance,0);
        assert.equal(state.cardEdits.spring2,'gold');
        assert.deepEqual(state.purchases.map(p=>p.slot),['seal1','material']);
      }
      if(seat===1)assert.equal(state.bookLevels.p04,1);
      assert.ok(leaveShop());
    }
    const earned=state.receipts.reduce((n,row)=>n+row.reward,0);
    const spent=state.purchases.reduce((n,row)=>n+row.price,0);
    assert.equal(state.outcome,'won');
    assert.equal(state.clearedEncounters,6);
    assert.ok(plays>=6 && plays<=12 && state.discardsUsed>=1);
    assert.ok(earned>=32 && earned<=44 && spent>=14 && spent<=earned+3);
    assert.equal(3+earned-spent,state.feeBalance);
    assert.ok(Number(report().modifiedCardCount)>=1 && Number(report().totalBookLevels)>=1);
    runs.push({seed,outcome:state.outcome,seats:state.clearedEncounters,plays,earned,spent,modified:report().modifiedCardCount,levels:report().totalBookLevels});
  }
  t.diagnostic('slice '+JSON.stringify({runs:runs.length,wins:runs.filter(row=>row.outcome==='won').length,
    seats:Math.max(...runs.map(row=>row.seats)),observations:runs}));
});
