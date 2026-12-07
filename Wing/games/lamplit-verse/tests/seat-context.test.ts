import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { makeHostSample } from '../src/host.ts';
import { buyMaterial } from '../src/market.ts';
import { beginRun, discardSelected, enterShop, leaveShop, preview, restore, scoreCards,
  submitSelected, toggleCard } from '../src/rules.ts';
import { state, type Bill } from '../src/state.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();

function stamps(bill: Bill) {
  return bill.steps.filter(step => step.kind === 'seal').map(step => step.triggered);
}

test('opening, closing, exchange and repaired-word seals use the submitting poet’s own pre-play allowances', () => {
  loadTestTables(tables => {
    tables.runRules.rows[0].startingSeals = ['s27','s28','s29','s30'];
    tables.encounters.rows[0].target = 1;
    tables.encounters.rows[1].target = 10000;
    tables.encounters.rows[1].hasEdict = true;
  });
  try {
    beginRun(79);
    assert.ok(toggleCard(state.hand[0]));
    assert.ok(submitSelected());
    assert.ok(enterShop());
    const finalWord = 'summer6';
    assert.ok(buyMaterial(finalWord));
    assert.equal(leaveShop(),'table');
    const opening = state.hand[0];
    assert.ok(state.hand.includes(finalWord));
    assert.ok(toggleCard(opening));
    const first = preview()!;
    assert.deepEqual(stamps(first), [true,false,false,false]);
    assert.deepEqual(submitSelected(),first);
    assert.ok(toggleCard(state.hand.at(-1)!));
    assert.ok(discardSelected());
    for (let i = 0; i < 2; i++) {
      assert.ok(toggleCard(state.hand.find(id => id !== finalWord)!));
      assert.deepEqual(stamps(submitSelected()!),[false,false,true,false]);
    }
    assert.ok(toggleCard(finalWord));
    const last = preview()!;
    assert.deepEqual(stamps(last),[false,true,true,true]);
    state.target = state.score + last.total;
    assert.deepEqual(submitSelected(),last);
    assert.ok(enterShop());
    const saved = structuredClone(state);
    const order = ['s30','s29','s28','s27'];
    const comparison = scoreCards(last.cardIds,order)!;
    assert.deepEqual(stamps(comparison),[true,true,true,false]);
    assert.deepEqual(state,saved);
    // A new edit or a new edition of the edict cannot change a previously issued receipt.
    delete state.cardEdits[finalWord];
    state.hand.reverse();
    data.hosts[0].edict.operation = 'firstZero';
    assert.deepEqual(scoreCards(last.cardIds,order),comparison);
    beginRun(3);
    assert.ok(restore(saved));
    assert.deepEqual(scoreCards(last.cardIds),last);
    assert.deepEqual(scoreCards(last.cardIds,order),comparison);
    assert.equal(leaveShop(),'table');
    assert.deepEqual(state.hostSample!.cardEdits,{[finalWord]:'gold'});
    delete state.cardEdits[finalWord];
    assert.deepEqual(state.hostSample!.cardEdits,{[finalWord]:'gold'});
  } finally { loadTestTables(); }
});

test('a host scores its first offered line and its own redraw, preserving entry edits independently', () => {
  const order = ['s27','s28','s29','s30'];
  const encounter = { ...data.encounters[0], target: 100000 };
  const clue = makeHostSample(82,encounter,order).clueId;
  const edited = { [clue]: 'gold' };
  const opening = makeHostSample(82,{ ...encounter, target: 1 },order,edited);
  const redrafted = makeHostSample(82,encounter,order,edited);
  delete edited[clue];
  assert.equal(opening.discardBatches.length,0);
  assert.deepEqual(stamps(opening.bill),[true,false,false,true]);
  assert.ok(redrafted.discardBatches.length > 0);
  assert.deepEqual(stamps(redrafted.bill),[true,false,true,true]);
  assert.deepEqual(redrafted.cardEdits,{[clue]:'gold'});
});
