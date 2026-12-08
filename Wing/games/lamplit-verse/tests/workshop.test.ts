import test from 'node:test';
import assert from 'node:assert/strict';
import { data, type BookLevels } from '../src/data.ts';
import { makeHostSample, seatContext } from '../src/host.ts';
import { buyBook, buyMaterial, quoteBook, quoteMaterial, stockShelf } from '../src/market.ts';
import { beginRun, chooseTurn, discardSelected, enterShop, leaveShop, moveCard, prospectiveScore,
  restore, scoreCards, submitSelected, toggleCard } from '../src/rules.ts';
import { report, state } from '../src/state.ts';
import { evaluateVerse } from '../src/verse.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();
const line = ['spring2','summer3','autumn4'];
const order = ['s01','s02'];

function reachShop() {
  while (state.phase === 'table') {
    const turn = chooseTurn();
    if (turn.action === 'play') turn.ids.forEach((id,i) => moveCard(id,i));
    turn.ids.forEach(id => assert.ok(toggleCard(id)));
    if (turn.action === 'play') assert.ok(submitSelected());
    else assert.ok(discardSelected());
  }
  assert.ok(enterShop());
}

test('three distinct crafts preserve pattern ranks, precede host deductions, and can raise the per-card multiplier', () => {
  assert.deepEqual(data.edits.map(row => row.value),[6,2,1]);
  const gold = evaluateVerse(line,order,{cardEdits:{spring2:'gold'}})!;
  const ink = evaluateVerse(line,order,{cardEdits:{spring2:'ink'}})!;
  const wick = evaluateVerse(line,order,{cardEdits:{spring2:'wick'}})!;
  assert.deepEqual([gold,ink,wick].map(bill => [bill.patternId,bill.total]),
    [['p04',248],['p04',216],['p04',250]]);
  const clipped = evaluateVerse(line,[],{cardEdits:{spring2:'gold'},edict:{operation:'seasonDeduct',value:2},clueSeason:'spring'})!;
  assert.equal(clipped.steps[0].base - clipped.initialBase,6);
  const rain = evaluateVerse(line,['s30'],{cardEdits:{spring2:'wick'},edict:{operation:'firstZero',value:0}})!;
  assert.deepEqual([rain.steps[0].base,rain.steps[0].beforeMultiplier,rain.steps[0].multiplier,rain.total],[16,2,3,138]);
  assert.equal(evaluateVerse(line,order,{cardEdits:{winter2:'gold'}})!.total,200);
});

test('four live offers use separate draws; a mastered title leaves the pool and an exhausted shelf has no sale', () => {
  const owned = ['s01','s02'];
  const mastered: BookLevels = Object.fromEntries(data.books.map(row => [row.patternId,row.maxLevel]));
  const onlyP11 = {...mastered,p11:2};
  const allMaterials = new Set<string>(), allBooks = new Set<string>();
  for (let seed = 1; seed <= 120; seed++) {
    const open = stockShelf(seed,2,owned);
    const restricted = stockShelf(seed,2,owned,onlyP11);
    assert.deepEqual(restricted.slice(0,3),open.slice(0,3));
    assert.equal(restricted[3].itemId,'p11');
    assert.equal(stockShelf(seed,2,owned,mastered)[3].itemId,'');
    allMaterials.add(open[2].itemId);
    allBooks.add(open[3].itemId);
  }
  assert.deepEqual([allMaterials.size,allBooks.size],[3,12]);
  beginRun(8);
  reachShop();
  state.bookLevels = mastered;
  state.shopOffers = stockShelf(8,0,owned,mastered);
  const before = structuredClone(state);
  assert.equal(quoteBook().reason,'maxLevel');
  assert.equal(buyBook(),false);
  assert.deepEqual(state,before);
});

test('nine coins buy one 4-fee craft and one 5-fee folio; fees, score history and host entry persist independently', () => {
  beginRun(89);
  reachShop();
  const receipt = structuredClone(state.receipts[0]);
  const oldSample = structuredClone(state.hostSample);
  assert.equal(quoteMaterial().reason,'chooseCard');
  assert.deepEqual([quoteMaterial('spring2').beforeValue,quoteMaterial('spring2').afterValue],[2,8]);
  assert.deepEqual([quoteBook().base,quoteBook().nextBase,quoteBook().multiplier,quoteBook().nextMultiplier],[16,22,2,3]);
  const pristine = structuredClone(state);
  assert.equal(buyMaterial('missingCard'),false);
  assert.deepEqual(state,pristine);
  assert.ok(buyMaterial('spring2'));
  assert.ok(buyBook());
  assert.deepEqual([state.feeBalance,report().modifiedCardCount,report().totalBookLevels],[0,1,1]);
  assert.deepEqual(state.receipts[0],receipt);
  assert.deepEqual(state.hostSample,oldSample);
  assert.deepEqual(scoreCards(line),receipt.bill);
  assert.equal(prospectiveScore(line)!.total,370);
  assert.equal(prospectiveScore(line,order,{}, {})!.total,200);
  assert.equal(prospectiveScore(line,['s30'],{}, {})!.steps.at(-1)!.triggered,false);
  const paid = structuredClone(state);
  assert.equal(buyMaterial('spring2'),false);
  assert.equal(buyBook(),false);
  assert.deepEqual(state,paid);
  beginRun(301);
  assert.ok(restore(paid));
  assert.deepEqual(state,paid);
  assert.equal(leaveShop(),'table');
  const entered = structuredClone(state);
  assert.deepEqual(state.hostSample!.cardEdits,{spring2:'gold'});
  assert.deepEqual(state.hostSample!.bookLevels,{p04:1});
  reachShop();
  const later = structuredClone(state);
  const same = state.shopOffers.find(row => row.slot === 'material')!;
  same.itemId = 'gold';
  assert.equal(quoteMaterial('spring2').reason,'sameEdit');
  assert.equal(buyMaterial('spring2'),false);
  assert.equal(state.feeBalance,later.feeBalance);
  assert.ok(restore(later));
  const overwrite = quoteMaterial('spring2');
  assert.deepEqual([overwrite.previousEditId,overwrite.before.points,overwrite.after.points,overwrite.after.multiplier],['gold',8,2,1]);
  assert.ok(buyMaterial('spring2'));
  assert.deepEqual(state.cardEdits,{spring2:'wick'});
  assert.equal(report().modifiedCardCount,1);
  assert.deepEqual(state.hostSample!.cardEdits,entered.hostSample!.cardEdits);
  assert.equal(state.purchases.at(-1)!.replacedId,'gold');
  const afterOverride = structuredClone(state);
  assert.ok(restore(afterOverride));
  for (const bad of [
    {...paid,cardEdits:{winter2:'gold'}}, {...paid,cardEdits:{spring2:'notAMaterial'}},
    {...paid,bookLevels:{p04:2}}, {...paid,bookLevels:{p04:4}},
    {...paid,shopOffers:paid.shopOffers.map(row => ({...row,sold:false}))},
    {...paid,purchases:paid.purchases.map(row => ({...row,cardId:'spring1'}))},
    {...paid,hostSample:{...paid.hostSample,bookLevels:{p04:1}}},
    {...paid,receipts:[{...receipt,context:{...receipt.context,bookLevels:{p04:1}}}]}
  ]) {
    assert.equal(restore(bad),false);
    assert.deepEqual(state,afterOverride);
  }
  beginRun(99);
  assert.deepEqual([state.cardEdits,state.bookLevels,report().modifiedCardCount,report().totalBookLevels],[{},{},0,0]);
});

test('a host scores the copied craft on its own clue and copies all twelve entry levels independently', () => {
  const seat = data.encounters[0];
  const plain = makeHostSample(81,seat,order);
  const crafts = {[plain.clueId]:'gold'};
  const levels = Object.fromEntries(data.books.map(row => [row.patternId,2]));
  const host = makeHostSample(81,seat,order,crafts,levels);
  const card = data.cards.find(row => row.id === host.clueId)!;
  assert.equal(host.bill.steps[0].base-host.bill.initialBase,card.rank+6);
  const ctx = seatContext(seat,host.clueSeason,4,2-host.discardBatches.length,
    host.cardEdits,host.bookLevels);
  assert.deepEqual(evaluateVerse(host.bill.cardIds,order,ctx),host.bill);
  crafts[host.clueId]='wick';
  levels[host.bill.patternId]=1;
  assert.equal(host.cardEdits[host.clueId],'gold');
  assert.equal(host.bookLevels[host.bill.patternId],2);
});

test('buying three consecutive volumes preserves each payment and removes that title from the next deal', () => {
  loadTestTables(tables => {
    tables.openingStalls.rows.push({...tables.openingStalls.rows[0],id:'third',encounterId:'e03'});
  });
  try {
    beginRun(12);
    for (let level=1;level<=3;level++) {
      reachShop();
      assert.equal(state.shopOffers[3].itemId,'p04');
      const quote = quoteBook();
      assert.deepEqual([quote.level,quote.nextLevel],[level-1,level]);
      const wallet = state.feeBalance;
      assert.ok(buyBook());
      assert.equal(state.feeBalance,wallet-5);
      assert.equal(buyBook(),false);
      assert.equal(state.bookLevels.p04,level);
      assert.ok(restore(structuredClone(state)));
      assert.equal(leaveShop(),'table');
    }
    assert.notEqual(state.shopOffers[3].itemId,'p04');
    reachShop();
    state.shopOffers[3].itemId='p04';
    const before=structuredClone(state);
    assert.equal(quoteBook().reason,'maxLevel');
    assert.equal(buyBook(),false);
    assert.deepEqual(state,before);
  } finally { loadTestTables(); }
});
