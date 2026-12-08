import test from 'node:test';
import assert from 'node:assert/strict';
import { beginRun, chooseHand, discardSelected, isRestorable, moveCard, moveSeal, restore, submitSelected, toggleCard } from '../src/rules.ts';
import { state, report } from '../src/state.ts';
import { data } from '../src/data.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();

test('each seed deals eight unique slips from 48 with the opening in front, and can be replayed', () => {
  beginRun(75);
  const first = [...state.hand, ...state.deck];
  assert.equal(first.length,48);
  assert.equal(new Set(first).size,48);
  assert.deepEqual(state.hand.slice(0,3),data.runRules[0].openingCards);
  beginRun(75);
  assert.deepEqual([...state.hand,...state.deck],first);
  beginRun(76);
  assert.notDeepEqual([...state.hand,...state.deck],first);
});

test('replacing five of eight preserves other positions, costs one discard and never returns used slips', () => {
  beginRun(8);
  assert.equal(discardSelected(),false);
  const hand = [...state.hand];
  const drawn = state.deck.slice(0,5);
  hand.slice(0,5).forEach(toggleCard);
  assert.equal(toggleCard(hand[5]),false);
  assert.equal(discardSelected(),true);
  assert.deepEqual(state.hand,[...hand.slice(5),...drawn]);
  assert.deepEqual(state.discarded,hand.slice(0,5));
  assert.deepEqual(state.selected,[]);
  assert.equal(state.discardsLeft,1);
  assert.equal(state.playsLeft,4);
  toggleCard(state.hand[0]);
  assert.ok(discardSelected());
  toggleCard(state.hand[0]);
  assert.equal(discardSelected(),false);
  assert.equal(state.discardsLeft,0);
});

test('an exact target on the final play wins before exhaustion; one point short loses', () => {
  for (const [target,outcome] of [[200,'won'],[201,'lost']] as const) {
    beginRun(1);
    state.playsLeft = 1;
    state.target = target;
    chooseHand().forEach(toggleCard);
    assert.equal(submitSelected()?.total,200);
    assert.equal(state.seatOutcome,outcome);
    assert.equal(state.outcome,outcome === 'won' ? 'playing' : 'lost');
    assert.equal(state.clearedEncounters,Number(outcome==='won'));
    assert.equal(state.feeBalance,outcome==='won'?7:3);
    assert.equal(state.lastInscriptionId,outcome==='won'?'v01':'');
    assert.equal(state.playsLeft,0);
    assert.equal(submitSelected(),null);
  }
});

test('a player can exhaust four real submissions and reach the loss page from the untouched first encounter', () => {
  beginRun(14);
  moveSeal('s02',0);
  for (let n=0;n<4;n++) {
    const rank=(id:string)=>data.cards.find(c=>c.id===id)!.rank;
    const lowest = state.hand.reduce((a,b)=>rank(a)<=rank(b)?a:b);
    assert.ok(toggleCard(lowest));
    assert.ok(submitSelected());
  }
  assert.equal(state.outcome,'lost');
  assert.equal(state.phase,'end');
  assert.ok(state.score < 180);
});

test('rehydrating preserves selection, order, resources and an already awarded bill without paying twice', () => {
  beginRun(35);
  moveCard(state.hand[6],3);
  toggleCard(state.hand[0]);
  const snapshot = JSON.parse(JSON.stringify(state));
  beginRun(2);
  assert.ok(restore(snapshot));
  assert.deepEqual(state,snapshot);
  toggleCard(state.hand[1]); toggleCard(state.hand[2]);
  submitSelected();
  const completed = JSON.parse(JSON.stringify(state));
  assert.equal(completed.feeBalance,9);
  assert.ok(restore(completed));
  assert.equal(submitSelected(),null);
  assert.deepEqual(state,completed);
  assert.equal(state.lastBill?.steps.length,5);
  completed.hand[0] = 'unrelated';
  assert.notDeepEqual(completed.hand,state.hand);
  assert.equal(restore(completed),false);
  assert.equal(restore({hands:[[],[]]}),false);
  assert.equal(report().lastInscriptionId,'v01');
});

test('a save written for other tables is refused before the title reads it, and the check changes nothing', () => {
  beginRun(41);
  toggleCard(state.hand[0]);
  const saved = JSON.parse(JSON.stringify(state));
  assert.ok(isRestorable(saved));
  beginRun(42);
  const current = JSON.parse(JSON.stringify(state));
  // A clone with fewer seats, a renamed slip and a save that is no run at all.
  const beyond = {...saved, encounterIndex: data.encounters.length};
  const renamed = {...saved, hand: saved.hand.map((id: string, i: number) => i ? id : 'retired-slip')};
  for (const snapshot of [beyond, renamed, {phase: 'table', hand: null}, null, 'auto']) {
    assert.equal(isRestorable(snapshot), false);
    assert.equal(restore(snapshot), false);
  }
  assert.deepEqual(state, current);
});

test('the opening receipt pays six on all twelve public seeds', () => {
  for (let seed=1;seed<=12;seed++) {
    beginRun(seed);
    const suggested = chooseHand();
    assert.ok(suggested.every(id=>state.hand.includes(id)));
    suggested.forEach(toggleCard);
    submitSelected();
    assert.equal(state.seatOutcome,'won');
    assert.equal(state.outcome,'playing');
    assert.equal(state.clearedEncounters,1);
    assert.equal(state.reward,6);
    assert.equal(state.feeBalance,9);
  }
});
