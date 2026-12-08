import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { discardAllowance, makeHostSample, seatContext, verseContext } from '../src/host.ts';
import { beginRun, currentEncounter, discardSelected, enterShop, leaveShop, moveCard, moveSeal,
  preview, prospectiveScore, restore, submitSelected, toggleCard } from '../src/rules.ts';
import { state } from '../src/state.ts';
import { chooseTableTurn } from '../src/turn-policy.ts';
import { evaluateVerse } from '../src/verse.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();

/** Low targets isolate travel and persistence here. The balance suite uses production targets. */
function loadTravelFixture() {
  loadTestTables(tables => {
    tables.encounters.rows = tables.encounters.rows.map(row => ({ ...row, target: 1 }));
  });
}
function accept() {
  assert.ok(toggleCard(state.hand[0]));
  assert.deepEqual(submitSelected(), state.lastBill);
  assert.ok(enterShop());
}
function travelTo(index: number) {
  beginRun(17);
  while (state.encounterIndex < index) {
    accept();
    assert.equal(leaveShop(), 'table');
  }
}

test('惜纸 opens with one real exchange for each side and charges exactly the exchange taken', t => {
  t.after(() => loadTestTables());
  loadTravelFixture();
  travelTo(14);
  const encounter = currentEncounter();
  assert.equal(discardAllowance(encounter), 1);
  assert.equal(state.discardsLeft, 1);
  assert.equal(seatContext(encounter,'spring',4,1).usedDiscard, false);
  const host = makeHostSample(70,{...encounter,target: 1_000_000}, state.sealOrder);
  assert.equal(host.discardBatches.length, 1);
  assert.equal(host.discardsLeft, 0);
  assert.deepEqual(host.spent,host.bill.cardIds);
  assert.ok(toggleCard(state.hand[0]));
  assert.ok(discardSelected());
  assert.equal(state.discardsLeft,0);
  assert.equal(state.hostSample!.discardsLeft,1);
  assert.ok(toggleCard(state.hand[0]));
  assert.equal(discardSelected(),false);
  assert.ok(submitSelected());
  assert.equal(state.receipts[14].discardsUsed,1);
  assert.equal(state.receipts[14].context!.usedDiscard,true);
  assert.ok(restore(structuredClone(state)));
  assert.ok(enterShop());
  assert.equal(leaveShop(),'table');
  assert.equal(state.discardsLeft,2);
  assert.equal(state.discardsUsed,1);
});

test('闭竹 removes the crafted word points of every matching season but keeps its form and wick', () => {
  const words = ['spring2','summer2','autumn2'];
  const edict = verseContext(data.encounters[17],'spring');
  for (const [craft, firstMultiplierGain] of [['gold',0],['ink',0],['wick',1]] as const) {
    const poem = evaluateVerse(words,[],{...edict,cardEdits:{spring2:craft,summer2:'gold'}})!;
    assert.equal(poem.patternId,'p06');
    assert.deepEqual(poem.steps.map(step => step.base-step.beforeBase),[0,8,2]);
    assert.equal(poem.steps[0].multiplier-poem.initialMultiplier,firstMultiplierGain);
  }
});

test('收烟 caps the finished word column at 65 before seals add new base and test thresholds', () => {
  const words = ['spring8','summer9','autumn10','winter11','spring12'];
  const edict = verseContext(data.encounters[20],'autumn');
  const poem = evaluateVerse(words,['s03','s01'],{...edict,cardEdits:{spring12:'ink'},bookLevels:{p12:1}})!;
  const lastWord = poem.steps[4];
  assert.ok(lastWord.base > 65);
  assert.deepEqual(poem.preSealBaseCap,{beforeBase:lastWord.base,base:65,multiplier:lastWord.multiplier,subtotal:65*lastWord.multiplier});
  assert.equal(poem.steps[5].beforeBase,65);
  assert.equal(poem.steps[5].base,75);
  assert.equal(poem.total,75*(lastWord.multiplier+2));
  const simple = evaluateVerse(['spring1'],[],edict)!;
  assert.equal(simple.preSealBaseCap,undefined);
  assert.deepEqual(simple,evaluateVerse(['spring1'],[]));
});

test('封灯 follows the rightmost impression through reorder, preview, purchase comparison and a paid save', t => {
  t.after(() => loadTestTables());
  loadTravelFixture();
  travelTo(23);
  const id = state.hand[0];
  assert.ok(toggleCard(id));
  const first = preview()!;
  assert.deepEqual(first.steps.filter(step => step.frozen).map(step => step.sealId),['s02']);
  assert.ok(moveSeal('s02',0));
  const reordered = preview()!;
  assert.deepEqual(reordered.steps.filter(step => step.frozen).map(step => step.sealId),['s01']);
  assert.equal(reordered.steps.at(-1)!.triggered,false);
  assert.equal(reordered.steps.at(-1)!.subtotal,reordered.steps.at(-2)!.subtotal);
  assert.notEqual(first.total,reordered.total);
  assert.deepEqual(submitSelected(),reordered);
  assert.ok(enterShop());
  assert.deepEqual(prospectiveScore([id],['s01','s02']),first);
  const saved = structuredClone(state);
  assert.ok(restore(saved));
  assert.deepEqual(state.receipts[23].bill,reordered);
  assert.deepEqual(state,saved);
  assert.equal(state.verseIds.length,8);
  assert.equal(state.outcome,'playing');
  assert.equal(leaveShop(),'end');
  assert.equal(state.outcome,'won');
  assert.equal(leaveShop(),null);
});

test('the visiting poet places the least valuable visible impression under the final seal', t => {
  t.after(() => loadTestTables());
  loadTravelFixture();
  travelTo(23);
  state.sealOrder = ['s01','s03','s02'];
  const before = structuredClone(state);
  const choice = chooseTableTurn();
  assert.deepEqual(state,before);
  state.deck.reverse();
  assert.deepEqual(chooseTableTurn(),choice);
  assert.equal(choice.action,'play');
  const original = prospectiveScore(choice.ids,state.sealOrder)!;
  const planned = prospectiveScore(choice.ids,choice.sealOrder)!;
  const all = state.sealOrder.flatMap(a => state.sealOrder.filter(b => b !== a).map(b =>
    [a,b,state.sealOrder.find(c => c !== a && c !== b)!]));
  assert.equal(planned.total,Math.max(...all.map(order => prospectiveScore(choice.ids,order)!.total)));
  assert.ok(planned.total > original.total);
  assert.notEqual(choice.sealOrder.at(-1),'s02');
  choice.sealOrder.forEach((id,i) => moveSeal(id,i));
  choice.ids.forEach((id,i) => moveCard(id,i));
  choice.ids.forEach(id => toggleCard(id));
  assert.deepEqual(submitSelected(),planned);
});

test('each late host uses its own rack, clue, allowances and the same score ledger as the player', () => {
  const seals = ['s03','s01','s02'];
  for (const index of [14,17,20,23]) {
    const encounter = data.encounters[index];
    const sample = makeHostSample(229,encounter,seals,{spring2:'wick'},{p01:1});
    const context = seatContext(encounter,sample.clueSeason,4,sample.discardsLeft,sample.cardEdits,sample.bookLevels);
    assert.deepEqual(evaluateVerse(sample.bill.cardIds,seals,context),sample.bill);
    assert.equal(sample.bill.cardIds[0],sample.initialHand[0]);
    assert.equal(sample.playsLeft,3);
    assert.equal(sample.discardBatches.length+sample.discardsLeft,discardAllowance(encounter));
    assert.equal(new Set([...sample.hand,...sample.deck,...sample.spent,...sample.discarded]).size,48);
  }
});
