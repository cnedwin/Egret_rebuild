import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { beginRun, chooseTurn, currentEncounter, currentHost, currentStage, discardSelected,
  enterShop, leaveShop, moveCard, moveSeal, preview, restore, submitSelected, toggleCard } from '../src/rules.ts';
import { report, state } from '../src/state.ts';
import { loadChapterSlice } from './catalog.ts';

function takeTurn() {
  const choice = chooseTurn();
  assert.ok(choice.ids.length && choice.ids.every(id => state.hand.includes(id)));
  choice.ids.forEach((id,i) => { if (choice.action === 'play') moveCard(id,i); });
  choice.ids.forEach(id => assert.ok(toggleCard(id)));
  if (choice.action === 'discard') assert.ok(discardSelected());
  else assert.deepEqual(submitSelected()?.cardIds,choice.ids);
  return choice;
}

test('six consecutive public seats start from a fresh deck, keep fees and add each chapter poem once', t => {
  loadChapterSlice(t, 2);
  const runs = [];
  for (let seed = 1; seed <= 12; seed++) {
    beginRun(seed);
    let earned = 0;
    let plays = 0;
    let discards = 0;
    let entered = 0;
    while (state.phase !== 'end') {
      const encounter = currentEncounter();
      assert.equal(state.encounterIndex,entered++);
      assert.equal(currentStage().hostId,currentHost().id);
      assert.equal(state.target,encounter.target);
      assert.equal(state.target,[180,330,470,620,810,1010][state.encounterIndex]);
      assert.equal(state.score,0);
      assert.deepEqual([state.hand.length,state.deck.length,state.spent.length,state.discarded.length],[8,40,0,0]);
      assert.deepEqual([state.playsLeft,state.discardsLeft],[4,2]);
      assert.equal(report().hostSampleScore,state.hostSample!.bill.total);
      const hostLedger = structuredClone(state.hostSample);
      assert.ok(restore(structuredClone(state)));
      while (state.phase === 'table') {
        const choice = takeTurn();
        choice.action === 'play' ? plays++ : discards++;
      }
      assert.deepEqual(state.hostSample,hostLedger);
      if (state.outcome === 'lost') {
        assert.equal(state.playsLeft,0);
        assert.ok(state.score < state.target);
        break;
      }
      assert.equal(state.phase,'result');
      assert.equal(state.seatOutcome,'won');
      assert.equal(state.outcome,'playing');
      assert.equal(state.reward,encounter.fee + Math.min(2,state.playsLeft));
      earned += state.reward;
      assert.equal(state.feeBalance,3+earned);
      assert.deepEqual(state.receipts.at(-1)?.bill,state.lastBill);
      assert.ok(restore(structuredClone(state)));
      assert.equal(leaveShop(),null);
      assert.ok(enterShop());
      assert.equal(enterShop(),false);
      assert.ok(restore(structuredClone(state)));
      assert.equal(leaveShop(),entered === 6 ? 'end' : 'table');
      assert.equal(leaveShop(),null);
    }
    assert.equal(state.feeBalance,3+earned);
    assert.ok(restore(structuredClone(state)));
    if (state.outcome === 'won') {
      assert.equal(state.clearedEncounters,6);
      assert.deepEqual(state.verseIds,data.stages.map(row => row.verseId));
      // 4+5+7 per chapter; each of six clearances also pays at most two for unused turns.
      assert.ok(earned >= 32 && earned <= 44);
    }
    assert.equal(state.receipts.length,state.clearedEncounters);
    runs.push({seed,outcome:state.outcome,cleared:state.clearedEncounters,earned,plays,discards});
  }
  assert.equal(runs.length,12);
  assert.ok(runs.every(row => row.outcome === 'won' && row.cleared === 6));
  assert.ok(runs.every(row => row.plays >= 6 && row.plays <= 12 && row.discards >= 1 && row.discards <= 12));
  t.diagnostic('slice ' + JSON.stringify({runs:runs.length,seats:Math.max(...runs.map(row=>row.cleared)),wins:runs.filter(row=>row.outcome === 'won').length,results:runs}));
});

test('host snapshots keep the seal order from entry, and later seats copy the current player order', t => {
  loadChapterSlice(t, 2);
  beginRun(25);
  const first = structuredClone(state.hostSample);
  assert.ok(moveSeal('s02',0));
  assert.deepEqual(state.hostSample,first);
  while (state.phase === 'table') takeTurn();
  assert.ok(enterShop());
  assert.equal(leaveShop(),'table');
  assert.deepEqual(state.hostSample!.sealOrder,['s02','s01']);
  assert.notEqual(state.hostSample!.sealOrder,state.sealOrder);
});

test('each large seat applies its host instruction to the player preview and the committed entry', t => {
  loadChapterSlice(t, 2);
  beginRun(7);
  for (let index=0; index<6; index++) {
    const sample = state.hostSample!;
    if (currentEncounter().hasEdict) {
      const card = state.hand.map(id => data.cards.find(row => row.id === id)!)
        .find(row => index === 5 || row.season === sample.clueSeason)!;
      assert.ok(toggleCard(card.id));
      const bill = preview()!;
      assert.equal(bill.steps[0].base-bill.initialBase,index === 2 ? Math.max(0,card.rank-2) : 0);
      assert.deepEqual(submitSelected(),bill);
    }
    while (state.phase === 'table') takeTurn();
    assert.ok(enterShop());
    leaveShop();
  }
  assert.equal(state.outcome,'won');
});

test('choosing a turn is read-only and independent of concealed draw-pile order', t => {
  loadChapterSlice(t, 2);
  beginRun(43);
  takeTurn();
  enterShop();
  leaveShop();
  const before = structuredClone(state);
  const decision = chooseTurn();
  assert.deepEqual(state,before);
  state.deck.reverse();
  assert.deepEqual(chooseTurn(),decision);
});

test('the middle-seat exchange spends one of two allowances and remains in the run ledger after the next deal', t => {
  loadChapterSlice(t, 2);
  beginRun(43);
  takeTurn();
  enterShop();
  leaveShop();
  assert.deepEqual([report().discardsLeft,report().discardsUsed],[2,0]);
  assert.equal(discardSelected(),false);
  assert.equal(takeTurn().action,'discard');
  assert.deepEqual([report().discardsLeft,report().discardsUsed],[1,1]);
  const before = structuredClone(state);
  assert.ok(restore(before));
  assert.deepEqual(state,before);
  while (state.phase === 'table') takeTurn();
  assert.equal(state.receipts.at(-1)?.discardsUsed,1);
  enterShop();
  leaveShop();
  assert.deepEqual([report().discardsLeft,report().discardsUsed],[2,1]);
});
