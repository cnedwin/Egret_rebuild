import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { chooseHostLine, makeHostSample, shuffleIds, verseContext } from '../src/host.ts';
import { evaluateVerse } from '../src/verse.ts';
import { loadChapterSlice, loadTestTables } from './catalog.ts';

loadTestTables();

test('four hosts invite the player to twelve independently seeded seats with the posted targets and fees', t => {
  loadChapterSlice(t, 4);
  assert.deepEqual(data.encounters.map(row => row.target), [180,330,470,620,810,1010,1040,1260,1460,1500,1740,1990]);
  assert.deepEqual(data.encounters.map(row => row.fee), [4,5,7,4,5,7,4,5,7,4,5,7]);
  assert.deepEqual(data.encounters.map(row => row.hasEdict), [false,false,true,false,false,true,false,false,true,false,false,true]);
  assert.deepEqual(data.stages.map(stage => data.hosts.find(host=>host.id === stage.hostId)?.zh), ['陶听芦','阮漪青','岑留白','杜量桂']);
  assert.deepEqual(data.stages.map(stage => data.verses.find(verse=>verse.id === stage.verseId)?.zh),
    ['灯从苔背照溪心','一叶收齐半榭声','苇花替我渡残书','廊将桂影折成笺']);
  const allCards = data.cards.map(card => card.id);
  const playerDeck = shuffleIds([...allCards], 318);
  const hands = new Set<string>();
  for (const seat of data.encounters) {
    const sample = makeHostSample(318, seat, ['s02','s01']);
    assert.deepEqual(makeHostSample(318, seat, ['s02','s01']), sample);
    assert.notDeepEqual(sample.initialHand, playerDeck.slice(0,8));
    assert.deepEqual(sample.sealOrder, ['s02','s01']);
    assert.equal(sample.initialHand.length, 8);
    assert.equal(sample.clueId, sample.initialHand[0]);
    assert.equal(sample.clueId, sample.bill.cardIds[0]);
    assert.equal(sample.clueSeason, data.cards.find(card => card.id === sample.clueId)?.season);
    assert.equal(sample.playsLeft, 3);
    assert.equal(sample.discardsLeft, 2 - sample.discardBatches.length);
    assert.equal(sample.hand.length, 8);
    assert.deepEqual(sample.spent, sample.bill.cardIds);
    assert.deepEqual([...sample.spent,...sample.hand,...sample.deck,...sample.discarded].sort(), [...allCards].sort());
    assert.deepEqual(sample.bill, evaluateVerse(sample.spent, sample.sealOrder, verseContext(seat,sample.clueSeason)));
    hands.add(sample.initialHand.join(','));
  }
  assert.equal(hands.size,12);
});

test('a low-scoring demonstration may redraw at most twice and never discards the clue or its chosen words', () => {
  const seat = { ...data.encounters[0], target: 1000000 };
  const sample = makeHostSample(79, seat, ['s01','s02']);
  assert.equal(sample.discardsLeft,0);
  assert.equal(sample.discardBatches.length,2);
  // A full refill introduces previously unseen words, even across two redrafts.
  const initial = sample.initialHand;
  const unseen = [...sample.discarded,...sample.spent,...sample.hand].filter(id => !initial.includes(id));
  assert.ok(unseen.length >= 6);
  assert.deepEqual(sample.discarded, sample.discardBatches.flat());
  assert.ok(!sample.discarded.includes(sample.clueId));
  const firstBill = chooseHostLine(initial, sample.clueId, seat, sample.sealOrder, verseContext(seat,sample.clueSeason));
  const ranks = new Map(data.cards.map(card => [card.id,card.rank]));
  const eligible = initial.filter(id => !firstBill.cardIds.includes(id)).sort((a,b) => ranks.get(a)! - ranks.get(b)!);
  assert.deepEqual(sample.discardBatches[0], eligible.slice(0,3));
  assert.ok(sample.discardBatches.every(batch => batch.length > 0 && batch.length <= 3));
});

test('small and middle seat style changes choice while the recorded payout excludes every preference point', () => {
  const rack = ['spring9','autumn1','spring3','autumn7','autumn4'];
  const small = chooseHostLine(rack, rack[0], data.encounters[0], [], {clueSeason:'spring'});
  const large = chooseHostLine(rack, rack[0], data.encounters[2], [], {clueSeason:'spring'});
  assert.equal(small.cardIds.length,3);
  assert.equal(large.cardIds.length,5);
  assert.ok(small.total < large.total);
  const winterRack = ['winter9','summer2','spring6','spring1','winter5','spring12','winter4','summer12'];
  const context = { clueSeason:'winter' };
  const middle = chooseHostLine(winterRack, winterRack[0], data.encounters[1], [], context);
  const plain = chooseHostLine(winterRack, winterRack[0], data.encounters[2], [], context);
  // Three winter slips earn a choice value of 48+36. The purely highest scoring line pays 54.
  assert.deepEqual(middle.cardIds,['winter9','winter5','spring12','winter4','summer12']);
  assert.equal(middle.total,48);
  assert.equal(plain.total,54);
  assert.equal(middle.total,evaluateVerse(middle.cardIds, [], context)?.total);
});

test('both large-seat edicts modify individual contributions and preserve form, seal order, and separate clue ownership', () => {
  const line = ['spring1','summer2','autumn3'];
  const base = evaluateVerse(line, ['s01','s02']);
  const light = evaluateVerse(line,['s01','s02'],verseContext(data.encounters[2],'summer'));
  const clipped = evaluateVerse(line,['s01','s02'],verseContext(data.encounters[2],'spring'));
  const rain = evaluateVerse(line,['s01','s02'],verseContext(data.encounters[5],'summer'));
  assert.equal(base?.total,240);
  assert.equal(light?.total,220);
  assert.equal(clipped?.total,230);
  assert.equal(rain?.total,230);
  for (const bill of [light,clipped,rain]) assert.equal(bill?.patternId,'p05');
  assert.deepEqual(rain?.steps.slice(0,3).map(step=>step.base-step.beforeBase), [0,2,3]);
  assert.deepEqual(light?.steps.slice(0,3).map(step=>step.base-step.beforeBase), [1,0,3]);
});
