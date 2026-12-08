import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from '../src/data.ts';
import { evaluateVerse, type VerseContext } from '../src/verse.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();

function verifySeal(seal: string, ids: string[], baseDelta: number, multiplierDelta: number, triggered: boolean, context: VerseContext = {}): void {
  const unmarked = evaluateVerse(ids, [], context)!;
  const marked = evaluateVerse(ids, [seal], context)!;
  const step = marked.steps.at(-1)!;
  assert.deepEqual(marked.steps.slice(0, -1), unmarked.steps);
  assert.deepEqual(step, {
    kind: 'seal', sealId: seal, triggered, beforeBase: unmarked.base, beforeMultiplier: unmarked.multiplier,
    base: unmarked.base + baseDelta, multiplier: unmarked.multiplier + multiplierDelta,
    subtotal: (unmarked.base + baseDelta) * (unmarked.multiplier + multiplierDelta)
  }, seal + ' on ' + ids.join(','));
  assert.equal(marked.total, step.subtotal);
}

test('the two society seals always stamp, adding 2 or doubling the live multiplier', () => {
  const verse = ['spring2','summer3','autumn4'];
  verifySeal('s01', verse, 0, 2, true);
  verifySeal('s02', verse, 0, 2, true);
  assert.equal(evaluateVerse(verse, ['s01','s02'])!.total, 200);
  assert.equal(evaluateVerse(verse, ['s02','s01'])!.total, 150);
});

test('four seasonal seals stamp once for all matching slips at 5 base each, and skip an absent season', () => {
  for (const [seal,season,other] of [
    ['s03','spring','winter'], ['s04','summer','autumn'],
    ['s05','autumn','spring'], ['s06','winter','summer']
  ]) {
    verifySeal(seal, [season + '1', other + '1', season + '12'], 10, 0, true);
    verifySeal(seal, [other + '1'], 0, 0, false);
  }
});

test('Low Eaves and High Ridge include both rank endpoints and award 6 per matching slip', () => {
  verifySeal('s07', ['spring1','spring4','spring5'], 12, 0, true);
  verifySeal('s07', ['spring5','summer12'], 0, 0, false);
  verifySeal('s08', ['autumn8','autumn9','winter12'], 12, 0, true);
  verifySeal('s08', ['autumn8','summer1'], 0, 0, false);
});

test('four length seals trigger only for their exact number of slips', () => {
  const ids = ['spring1','spring2','summer3','winter4','autumn5'];
  for (const [seal,length,base,mult] of [
    ['s09',1,24,0], ['s10',2,0,3], ['s11',3,16,0], ['s12',4,0,3]
  ] as const) {
    for (let n = 1; n <= 5; n++) {
      verifySeal(seal, ids.slice(0,n), n === length ? base : 0, n === length ? mult : 0, n === length);
    }
  }
});

test('a five-position mixed ledger keeps every intermediate value including a skipped seal', () => {
  const ids = ['spring2','summer3','autumn4'];
  const bill = evaluateVerse(ids, ['s01','s06','s03','s02','s11'])!;
  const impressions = bill.steps.filter(step => step.kind === 'seal');
  assert.deepEqual(impressions.map(s => [s.sealId,s.triggered,s.beforeBase,s.base,s.beforeMultiplier,s.multiplier,s.subtotal]), [
    ['s01',true,25,25,2,4,100],
    ['s06',false,25,25,4,4,100],
    ['s03',true,25,30,4,4,120],
    ['s02',true,30,30,4,8,240],
    ['s11',true,30,46,8,8,368]
  ]);
  assert.equal(bill.total, 368);
  assert.equal(evaluateVerse(ids, ['s02','s06','s03','s01','s11'])!.total, 276);
  assert.equal(evaluateVerse(ids, ['s01','s02','s03','s04','s05','s06']), null);
  assert.equal(evaluateVerse(ids, ['s01','s01']), null);
});

test('seal catalog exposes unique art, bilingual short effects, and the five published price classes', () => {
  const required = Array.from({length:30}, (_,i) => 's' + String(i + 1).padStart(2,'0'));
  const prices = Object.fromEntries(data.prices.map(price => [price.id,price.amount]));
  assert.deepEqual(prices, { sealSmall:5, sealMedium:8, sealFar:11, edit:4, book:5 });
  assert.deepEqual(data.seals.map(seal => seal.id), required);
  assert.deepEqual(data.seals.map(seal => prices[seal.priceId]), [
    5,11,5,5,5,5,5,5,8,5,8,8,8,8,8,8,5,11,8,8,5,5,8,8,11,11,8,11,8,11
  ]);
  assert.ok(data.seals.every(seal => seal.slot === 'seal-' + seal.id && seal.shortZh && seal.shortEn
    && seal.descriptionZh && seal.descriptionEn));
  // Each seal's own picture slot is declared with a file of its own.
  const slots = JSON.parse(readFileSync(new URL('../wing.game.json', import.meta.url), 'utf8')).slots as {id: string, file?: string}[];
  const files = data.seals.map(seal => slots.find(slot => slot.id === seal.slot)?.file);
  assert.ok(files.every(file => file?.startsWith('assets/')));
  assert.equal(new Set(files).size, data.seals.length);
  assert.deepEqual(data.openingStalls.map(s => [s.encounterId,s.sealIds,s.editId,s.bookId]), [
    ['e01',['s03','s09'],'gold','p04'], ['e02',['s10','s12'],'wick','p04']
  ]);
});

test('Full Sheet adds 18 for exactly five slips', () => {
  const line = ['spring1','spring2','summer3','winter4','autumn5'];
  verifySeal('s13', line, 18, 0, true);
  verifySeal('s13', line.slice(0,4), 0, 0, false);
});

test('Twin Boughs adds 3 once for repeats and Lone Characters needs three distinct ranks', () => {
  const repeats = ['spring1','summer1','spring4','winter4'];
  const distinct = ['spring1','summer4','winter8'];
  verifySeal('s14', repeats, 0, 3, true);
  verifySeal('s14', distinct, 0, 0, false);
  verifySeal('s15', distinct, 0, 3, true);
  verifySeal('s15', distinct.slice(0,2), 0, 0, false);
  verifySeal('s15', repeats, 0, 0, false);
});

test('Willow Banks and Across the Curtain compare the end seasons, with two or more slips', () => {
  const same = ['spring3','summer2','spring5'];
  const different = ['spring3','spring5','summer2'];
  verifySeal('s16', same, 0, 3, true);
  verifySeal('s16', different, 0, 0, false);
  verifySeal('s16', ['spring3'], 0, 0, false);
  verifySeal('s17', different, 12, 0, true);
  verifySeal('s17', same, 0, 0, false);
  verifySeal('s17', ['spring3'], 0, 0, false);
});

test('Echo Well doubles only if at least three slips start and end on the same rank', () => {
  verifySeal('s18', ['spring3','winter2','summer3'], 0, 1, true);
  verifySeal('s18', ['spring3','summer3'], 0, 0, false);
  verifySeal('s18', ['spring3','summer3','winter2'], 0, 0, false);
});

test('Opposite Shore searches all pairs and grants 4 only once', () => {
  verifySeal('s19', ['spring1','summer2','autumn12','winter11'], 0, 4, true);
  verifySeal('s19', ['spring1','summer2','autumn9'], 0, 0, false);
});

test('Even Ink grants 22 for equal counts of odd and even ranks', () => {
  verifySeal('s20', ['spring1','winter12'], 22, 0, true);
  verifySeal('s20', ['spring1','winter12','spring3','summer2'], 22, 0, true);
  verifySeal('s20', ['spring1','winter12','spring3'], 0, 0, false);
  verifySeal('s20', ['winter12'], 0, 0, false);
});

test('Gathered Sunset reads the last rank and Moss Dots reads the first rank', () => {
  const line = ['spring3','summer4'];
  const reverse = [...line].reverse();
  verifySeal('s21', line, 0, 2, true);
  verifySeal('s21', reverse, 0, 0, false);
  verifySeal('s22', line, 11, 0, true);
  verifySeal('s22', reverse, 0, 0, false);
  verifySeal('s21', ['winter12'], 0, 2, true);
  verifySeal('s22', ['winter1'], 11, 0, true);
});

test('Thin Stream and Sparse Plum accept gaps, require two slips and reject equal ranks', () => {
  const up = ['spring1','summer4','autumn12'];
  const down = [...up].reverse();
  verifySeal('s23', up, 0, 3, true);
  verifySeal('s24', down, 20, 0, true);
  verifySeal('s23', down, 0, 0, false);
  verifySeal('s24', up, 0, 0, false);
  for (const seal of ['s23','s24']) {
    verifySeal(seal, ['spring1'], 0, 0, false);
    verifySeal(seal, ['spring3','summer3'], 0, 0, false);
    verifySeal(seal, ['spring2','summer5','autumn3'], 0, 0, false);
  }
});

test('Closed Casement checks 49/50 base and Ink Eye checks 5/6 multiplier inclusively', () => {
  verifySeal('s25', ['spring1','spring3','spring5','spring10'], 0, 0, false);
  verifySeal('s25', ['spring1','spring3','spring5','spring11'], 0, 4, true);
  verifySeal('s26', data.patterns.find(row => row.id === 'p10')!.exampleIds, 0, 0, false);
  verifySeal('s26', data.patterns.find(row => row.id === 'p11')!.exampleIds, 30, 0, true);
});

test('a multiplier rise can unlock Ink Eye, which then unlocks Closed Casement on the same line', () => {
  const ids = ['spring1','spring3','spring5','spring10'];
  const ordered = evaluateVerse(ids, ['s01','s26','s25'])!;
  assert.deepEqual(ordered.steps.filter(step => step.kind === 'seal').map(step =>
    [step.triggered,step.beforeBase,step.base,step.beforeMultiplier,step.multiplier,step.subtotal]), [
    [true,49,49,4,6,294], [true,49,79,6,6,474], [true,79,79,6,12,948]
  ]);
  const reversed = evaluateVerse(ids, ['s25','s26','s01'])!;
  assert.equal(reversed.total,294);
  assert.deepEqual(reversed.steps.slice(-3).map(step => step.triggered), [false,false,true]);
});

test('opening, final and discard seals read the acting seat before this play is spent', () => {
  const line = ['spring2','summer3','autumn4'];
  verifySeal('s27', line, 18, 0, true, {firstPlay:true, usedDiscard:true});
  verifySeal('s28', line, 0, 2, true, {lastPlay:true});
  verifySeal('s29', line, 0, 3, true, {usedDiscard:true});
  for (const seal of ['s27','s28','s29']) {
    verifySeal(seal, line, 0, 0, false);
    verifySeal(seal, line, 0, 0, false, {firstPlay:false, lastPlay:false, usedDiscard:false});
  }
});

test('Mended Sky doubles once for an edited slip in the submitted line', () => {
  const line = ['spring2','summer3','autumn4'];
  verifySeal('s30', line, 0, 2, true, {cardEdits:{summer3:'gold',autumn4:'gold'}});
  verifySeal('s30', line, 0, 0, false, {cardEdits:{summer4:'gold'}});
  verifySeal('s30', line, 0, 0, false);
});
