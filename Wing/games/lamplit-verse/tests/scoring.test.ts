import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestTables } from './catalog.ts';
import { data } from '../src/data.ts';
import { beginRun, preview, previewSealMove, scoreCards, toggleCard, moveCard, moveSeal, submitSelected } from '../src/rules.ts';
import { forecastInk } from '../src/verse.ts';
import { state } from '../src/state.ts';

const opening = ['spring2','summer3','autumn4'];
loadTestTables();

test('the public catalog matches the four living seasons, eight-card hand and five poem positions', () => {
  assert.equal(data.cards.length, 48);
  for (const season of data.seasons) {
    const cards = data.cards.filter(card => card.season === season.id);
    assert.deepEqual(cards.map(c => c.rank), Array.from({length:12}, (_,i) => i+1));
    assert.ok(cards.every(c => c.zh.length === 1 && c.en));
  }
  assert.equal(data.playSlots.length, 5);
  assert.equal(data.patterns.length, 12);
  assert.equal(data.seals.length, 30);
});

test('five forms score a real hand at their fixed base and multiplier, with one winning interpretation', () => {
  for (const [ids, id, base, mul, total] of [
    [['spring1'],'p01',6,1,7],
    [['spring7','summer7'],'p02',10,2,48],
    [['autumn1','autumn12'],'p03',14,2,54],
    [opening,'p04',16,2,50],
    [['spring5','summer5','autumn5'],'p06',26,4,164]
  ] as const) {
    const bill = scoreCards(ids, []);
    assert.ok(bill);
    assert.deepEqual([bill.patternId,bill.initialBase,bill.initialMultiplier,bill.total], [id,base,mul,total]);
  }
  for (const ids of [['spring5','summer5','autumn6'], ['spring1','summer12'], ['autumn1','autumn11'], ['spring11','spring12','summer1'], [...opening].reverse()]) {
    assert.equal(scoreCards(ids, [])?.patternId,'p01');
  }
  assert.equal(scoreCards(['spring1','spring1'], []),null);
  assert.equal(scoreCards(['spring13'], []),null);
  assert.equal(scoreCards([], []),null);
  assert.equal(scoreCards(data.cards.slice(0,6).map(c=>c.id), []),null);
});

test('seal order reads the prior multiplier, resulting in 200 or 150 on the same three cards', () => {
  beginRun(4);
  for (const id of [...opening].reverse()) assert.ok(toggleCard(id));
  const original = preview()!;
  assert.deepEqual(original.cardIds,opening);
  assert.deepEqual(original.steps.map(step=>step.subtotal),[36,42,50,100,200]);
  assert.deepEqual(original.steps.map(step=>step.cardId || step.sealId),[...opening,'s01','s02']);
  assert.equal(state.score,0);
  assert.ok(moveSeal('s02',0));
  const reversed = preview()!;
  assert.deepEqual(reversed.steps.map(step=>step.multiplier),[2,2,2,4,6]);
  assert.equal(reversed.total,150);
  assert.ok(moveCard('autumn4',0));
  assert.equal(preview()!.patternId,'p01');
  assert.ok(moveCard('autumn4',2));
  assert.deepEqual(submitSelected(), reversed);
  assert.equal(state.lastHandScore,150);
  assert.equal(state.outcome,'playing');
});


test('lifting a seal previews both directions without spending, saving or moving anything', () => {
  beginRun(4);
  assert.deepEqual(previewSealMove('s01',1),{order:['s02','s01'],bill:null,delta:null});
  for (const id of [...opening].reverse()) assert.ok(toggleCard(id));
  const untouched = structuredClone(state);
  const less = previewSealMove('s01',1)!;
  assert.deepEqual([less.bill?.base,less.bill?.multiplier,less.bill?.total,less.delta],[25,6,150,-50]);
  assert.deepEqual(previewSealMove('s02',0),less);
  for (const index of [-1,0,.5,2]) assert.equal(previewSealMove('s01',index),null);
  assert.equal(previewSealMove('missing',1),null);
  assert.deepEqual(state,untouched);

  assert.ok(moveSeal('s01',1));
  assert.deepEqual(preview(),less.bill);
  const more = previewSealMove('s01',0)!;
  assert.deepEqual([more.bill?.multiplier,more.bill?.total,more.delta],[8,200,50]);
  assert.deepEqual(state.sealOrder,less.order);
  assert.ok(moveSeal('s01',0));
  assert.deepEqual(submitSelected(),more.bill);
  assert.equal(previewSealMove('s01',1),null);
});

test('a long drag inserts across neighbours and freezes the new rightmost seal, even at equal scores', t => {
  t.after(() => loadTestTables());
  loadTestTables(tables => {
    tables.runRules.rows[0].startingSeals = ['s01','s06','s03','s02','s11'];
    tables.encounters.rows[0].hasEdict = true;
    tables.hosts.rows[0].edict = {operation:'freezeRightSeal',value:1};
  });
  beginRun(4);
  opening.forEach(toggleCard);
  const original = structuredClone(state);
  assert.equal(previewSealMove('s06',2)?.delta,0);
  const trial = previewSealMove('s01',4)!;
  assert.deepEqual(trial.order,['s06','s03','s02','s11','s01']);
  assert.equal(trial.bill?.steps.at(-1)?.frozen,true);
  assert.equal(trial.bill?.steps.at(-1)?.sealId,'s01');
  assert.equal(trial.delta,trial.bill!.total-preview()!.total);
  assert.deepEqual(state,original);
  assert.ok(moveSeal('s01',4));
  assert.deepEqual(submitSelected(),trial.bill);
});

test('a discard-only draft has no misleading seal total', t => {
  t.after(() => loadTestTables());
  loadTestTables(tables => {
    tables.encounters.rows[0].hasEdict = true;
    tables.hosts.rows[0].edict = {operation:'maxPlayCards',value:2};
  });
  beginRun(4);
  opening.forEach(toggleCard);
  assert.deepEqual(previewSealMove('s02',0),{order:['s02','s01'],bill:null,delta:null});
  assert.equal(submitSelected(),null);
});

test('editing only the poem base in tables changes both the preview and the committed score', () => {
  try {
    loadTestTables(tables => {
      const form = tables.patterns.rows.find(row => row.id === 'p04')!;
      form.base = 21;
    });
    beginRun(1);
    opening.forEach(toggleCard);
    assert.equal(preview()?.total, 240);
    assert.equal(submitSelected()?.total, 240);
  } finally {
    loadTestTables();
  }
});

test('missing required rows identify the table and leave the last complete catalog usable', () => {
  const loadedCards = data.cards;
  assert.throws(() => loadTestTables(tables => { tables.encounters.rows = []; }), /tables\.json.*encounters/);
  assert.equal(data.cards, loadedCards);
  assert.equal(scoreCards(opening, [])?.total, 50);
});

test('broken references identify the table, one-based row and field before replacing the catalog', () => {
  const previous = data.encounters;
  for (const [table, field, value] of [
    ['encounters','stageId','missing'], ['stages','hostId','missing'], ['stages','verseId','missing'],
    ['seals','priceId','missing'], ['edits','priceId','missing'], ['books','priceId','missing'],
    ['books','patternId','missing'], ['openingStalls','encounterId','missing'], ['openingStalls','editId','missing'],
    ['openingStalls','bookId','missing'], ['openingStalls','sealIds',['s01','missing']],
    ['patterns','exampleIds',['missing']], ['runRules','openingCards','spring2'], ['runRules','startingSeals',['missing']]
  ] as const) {
    const index = table === 'runRules' ? 0 : 1;
    assert.throws(() => loadTestTables(tables => { tables[table].rows[index][field] = value; }),
      new RegExp(table + ' 第 ' + (index + 1) + ' 行.*' + field));
    assert.equal(data.encounters, previous);
  }
});

test('a stroke starts at earned points and seals only a line reaching the target',()=>{
  assert.deepEqual(forecastInk(0,180,200),{from:0,to:1,qualifies:true});
  assert.deepEqual(forecastInk(20,180,159),{from:20/180,to:179/180,qualifies:false});
  assert.deepEqual(forecastInk(20,180,160),{from:20/180,to:1,qualifies:true});
  assert.equal(forecastInk(0,180,0),null);
  assert.equal(forecastInk(180,180,36),null);
});
