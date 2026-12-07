import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { chooseHostLine, makeHostSample, seatContext, verseContext } from '../src/host.ts';
import { buyBook, buyMaterial, buySeal } from '../src/market.ts';
import { beginRun, chooseTurn, currentEncounter, currentHost, currentPlayLimit, discardSelected, enterShop,
  leaveShop, moveCard, moveSeal, preview, prospectiveScore, restore, submitSelected, toggleCard } from '../src/rules.ts';
import { chooseWares, multiplyLast } from '../src/shop-policy.ts';
import { report, state } from '../src/state.ts';
import { evaluateVerse } from '../src/verse.ts';
import { loadChapterSlice, loadTestTables } from './catalog.ts';

loadTestTables();

function writeTurn(): void {
  const choice = chooseTurn();
  if (choice.action === 'play') choice.ids.forEach((id,index) => moveCard(id,index));
  choice.ids.forEach(id => assert.ok(toggleCard(id)));
  if (choice.action === 'discard') assert.ok(discardSelected());
  else {
    const expected = preview();
    assert.ok(expected);
    assert.deepEqual(submitSelected(),expected);
  }
}

function browseShop(): void {
  for (let choice = chooseWares(); choice; choice = chooseWares()) {
    if (choice.slot === 'material') assert.ok(buyMaterial(choice.cardId!));
    else if (choice.slot === 'book') assert.ok(buyBook());
    else {
      assert.ok(buySeal(choice.slot));
      const move = multiplyLast();
      if (move) assert.ok(moveSeal(state.sealOrder[move.from],move.to));
    }
  }
}
function finishSeat(): void {
  while (state.phase === 'table') writeTurn();
  assert.ok(enterShop());
  browseShop();
  assert.ok(leaveShop());
}

test('the reed ferry has room for four written slips and five discarded slips', () => {
  beginRun(24);
  while (state.encounterIndex < 8) finishSeat();
  assert.equal(currentEncounter().id,'e09');
  assert.equal(currentPlayLimit(),4);
  const five = state.hand.slice(0,5);
  five.forEach(id => assert.ok(toggleCard(id)));
  const before = structuredClone(state);
  assert.equal(preview(),null);
  assert.equal(prospectiveScore(five),null);
  assert.equal(submitSelected(),null);
  assert.deepEqual(state,before);
  assert.ok(discardSelected());
  assert.deepEqual(state.discarded,five);
  assert.equal(state.discardsLeft,1);
  assert.equal(state.playsLeft,4);
  const four = state.hand.slice(0,4);
  four.forEach(id => assert.ok(toggleCard(id)));
  assert.ok(preview());
  assert.equal(submitSelected()?.cardIds.length,4);
  const line = ['spring1','summer2','autumn3','winter4','spring5'];
  const edict = verseContext(currentEncounter(),'spring');
  assert.equal(evaluateVerse(line,[],edict),null);
  assert.equal(evaluateVerse(line,[])?.patternId,'p12');
  const poem = chooseHostLine(line,line[0],currentEncounter(),[],edict);
  assert.equal(poem.cardIds[0],line[0]);
  assert.ok(poem.cardIds.length <= 4);
});

test('overlapping shadows subtract once after study and before slip craft and ordered impressions', () => {
  const edict = verseContext(data.encounters[11],'spring');
  const words = ['spring2','summer2'];
  const craft = data.edits.find(edit => edit.operation === 'addMultiplier')!;
  const context = {...edict, bookLevels:{p02:2}, cardEdits:{spring2:craft.id}};
  const poem = evaluateVerse(words,['s01','s02'],context)!;
  assert.equal(poem.patternId,'p02');
  assert.equal(poem.initialMultiplier,3);
  assert.deepEqual(poem.steps.map(step => step.multiplier),[4,4,6,12]);
  assert.equal(poem.total,(10+12+2+2)*12);
  const unpaired = ['spring1','summer3','winter6'];
  assert.deepEqual(evaluateVerse(unpaired,[],edict),evaluateVerse(unpaired,[]));
  const unformed = evaluateVerse(['spring2','summer2','winter7'],[],edict)!;
  assert.equal(unformed.patternId,'p01');
  assert.equal(unformed.initialMultiplier,1);
  const sample = makeHostSample(8,data.encounters[11],['s01','s02'],context.cardEdits,context.bookLevels);
  const hostContext = seatContext(data.encounters[11],sample.clueSeason,4,sample.discardsLeft,
    sample.cardEdits,sample.bookLevels);
  assert.deepEqual(evaluateVerse(sample.bill.cardIds,sample.sealOrder,hostContext),sample.bill);
});

test('twelve real seats visit four hosts, bind four leaves, and stamp every cleared seat exactly once', t => {
  loadChapterSlice(t, 4);
  const operations = ['seasonDeduct','firstZero','maxPlayCards','duplicateMultiplierDeduct'];
  const hosts = ['reed','rain','ferry','osmanthus'];
  const results = [];
  for (let seed = 1; seed <= 12; seed++) {
    beginRun(seed);
    let plays = 0;
    let shops = 0;
    for (const [index,encounter] of data.encounters.entries()) {
      const chapter = Math.floor(index/3);
      assert.equal(state.encounterIndex,index);
      assert.equal(currentEncounter().id,encounter.id);
      assert.equal(currentHost().id,hosts[chapter]);
      assert.equal(report().activeEdictId,index%3 === 2 ? operations[chapter] : '');
      const sample = state.hostSample!;
      assert.ok(sample.bill.cardIds.length <= currentPlayLimit());
      assert.equal(sample.initialHand[0],sample.bill.cardIds[0]);
      while (state.phase === 'table') {
        const previous = state.playsLeft;
        writeTurn();
        plays += previous - state.playsLeft;
      }
      assert.equal(state.seatOutcome,'won');
      assert.equal(state.receipts.length,index+1);
      assert.equal(state.verseIds.length,chapter+1);
      assert.deepEqual(state.verseIds,data.stages.slice(0,chapter+1).map(row => row.verseId));
      const stamps = state.receipts.filter(row => row.stageId === encounter.stageId);
      assert.equal(stamps.length,index%3+1);
      assert.deepEqual(stamps.map(row => row.encounterId),
        data.encounters.slice(chapter*3,index+1).map(row => row.id));
      const settled = structuredClone(state);
      assert.ok(restore(settled));
      assert.deepEqual(state,settled);
      assert.equal(submitSelected(),null);
      assert.ok(enterShop());
      shops++;
      browseShop();
      assert.equal(leaveShop(),index === 11 ? 'end' : 'table');
    }
    const revenue = state.receipts.reduce((sum,seat) => sum+seat.reward,0);
    const spent = state.purchases.reduce((sum,item) => sum+item.price,0);
    assert.deepEqual([state.outcome,state.clearedEncounters,shops],['won',12,12]);
    assert.ok(plays >= 12 && plays <= 48);
    assert.ok(state.discardsUsed >= 1 && revenue >= 64 && revenue <= 88);
    assert.equal(state.feeBalance,3 + revenue - spent);
    assert.ok(restore(structuredClone(state)));
    results.push({seed,outcome:state.outcome,seats:state.clearedEncounters,plays,redrafts:state.discardsUsed,revenue,spent});
  }
  t.diagnostic('slice '+JSON.stringify({runs:results.length,wins:results.filter(row=>row.outcome==='won').length,
    seats:Math.max(...results.map(row=>row.seats)),results}));
});

test('a ferry-table loss leaves the earlier eight seat marks and paid ledger intact', () => {
  beginRun(12);
  while (state.encounterIndex < 8) {
    while (state.phase === 'table') writeTurn();
    assert.ok(enterShop());
    assert.equal(leaveShop(),'table');
  }
  const leaves = [...state.verseIds];
  const receipts = structuredClone(state.receipts);
  const wallet = state.feeBalance;
  const startingPlays = state.playsLeft;
  const rank = (id: string) => data.cards.find(card => card.id === id)!.rank;
  for (let spent = 0; spent < startingPlays; spent++) {
    const lowest = state.hand.reduce((low,id)=>rank(id)<rank(low)?id:low);
    assert.ok(toggleCard(lowest));
    assert.ok(submitSelected());
  }
  assert.equal(state.outcome,'lost');
  assert.equal(state.target,1460);
  assert.equal(state.playsLeft,0);
  assert.ok(state.score < state.target);
  assert.equal(state.clearedEncounters,8);
  assert.deepEqual(state.verseIds,leaves);
  assert.deepEqual(state.receipts,receipts);
  assert.equal(state.feeBalance,wallet);
  const loss = structuredClone(state);
  assert.ok(restore(loss));
  assert.deepEqual(state,loss);
  assert.equal(enterShop(),false);
  assert.equal(leaveShop(),null);
});
