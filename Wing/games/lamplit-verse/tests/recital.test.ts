import test from 'node:test';
import assert from 'node:assert/strict';
import { poemFrame, scoreRecital, recitalPitch } from '../src/recital.ts';
import { evaluateVerse } from '../src/verse.ts';
import { data } from '../src/data.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();
const {openingCards:words, startingSeals:starter} = data.runRules[0];
const openingInk = data.encounters[0].bloomMultiplier;

test('the opening recital strikes three slips and two seals by 1000 ms, then burns the 180-point target', () => {
  const r = scoreRecital(evaluateVerse(words, starter)!, 0, 180, openingInk);
  assert.deepEqual(r.beats.map(b => b.at), [220, 390, 560, 780, 1000]);
  assert.deepEqual(r.beats.map(b => b.entry.subtotal), [36, 42, 50, 100, 200]);
  assert.deepEqual(r.beats.map(b => b.note), [0, 1, 2, 3, 4]);
  assert.deepEqual(r.beats.filter(b => b.bloom).map(b => b.at), [1000]);
  assert.deepEqual([r.burnAt, r.poemReadableAt, r.doneAt], [1230, 1830, 3030]);
  assert.ok(r.doneAt - r.poemReadableAt! >= 1200);
});

test('the fire and scroll share the reveal interval, with a still final frame for reduced motion', () => {
  const complete = {fire:.6,unfurled:1};
  for (const duration of [250,600,1200]) {
    assert.deepEqual(poemFrame(0,duration,false),{fire:0,unfurled:0});
    assert.equal(poemFrame(duration*.2,duration,false).unfurled,0);
    const halfway = poemFrame(duration*.5,duration,false);
    assert.equal(halfway.fire,.3);
    assert.ok(halfway.unfurled>0 && halfway.unfurled<1);
    assert.ok(poemFrame(duration-1,duration,false).unfurled<1);
    assert.deepEqual(poemFrame(duration,duration,false),complete);
    assert.deepEqual(poemFrame(duration+750,duration,false),complete);
    assert.deepEqual(poemFrame(0,duration,true),complete);
  }
  assert.equal(poemFrame(130,600,false).unfurled,0);
  assert.equal(poemFrame(131,600,false).unfurled>0,true);
});

test('a dormant winter stamp and a sealed right edge take their places without sounding or advancing the scale', () => {
  const bill = evaluateVerse(words, ['s06', 's01', 's02'], { edict: { operation: 'freezeRightSeal', value: 1 } })!;
  const beats = scoreRecital(bill, 0, 180, openingInk).beats;
  assert.deepEqual(beats.map(b => b.note), [0, 1, 2, null, 3, null]);
  assert.deepEqual(beats.map(b => b.entry.subtotal), [36, 42, 50, 50, 100, 100]);
  assert.equal(bill.steps[3].triggered, false);
  assert.equal(bill.steps[5].frozen, true);
  assert.ok(beats.every(b => !b.bloom));
  const pitches = Array.from({length: 10}, (_, i) => recitalPitch(i));
  assert.equal(pitches[0], 1);
  assert.equal(pitches[5], 2);
  assert.ok(pitches.every((n,i) => !i || n > pitches[i-1]));
});

test('burn starts only after settlement on the first crossing, including tied and multi-hand goals', () => {
  const bill = evaluateVerse(words, starter)!;
  const crossing = scoreRecital(bill, 80, 280, openingInk);
  assert.equal(crossing.burnAt, 1230);
  assert.equal(crossing.finalScore, 280);
  for (const [prior, goal] of [[80, 281], [280, 280], [281, 280]]) {
    const r = scoreRecital(bill, prior, goal, openingInk);
    assert.equal(r.burnAt, null);
    assert.equal(r.poemReadableAt, null);
    assert.equal(r.doneAt, 1470);
  }
});

test('an initial eightfold verse blooms once; the mirror cap is silent and holds 380 ms before stamping', () => {
  const line = ['spring8', 'summer9', 'autumn10', 'winter11', 'spring12'];
  const bill = evaluateVerse(line, ['s03', 's01'], {
    edict: { operation: 'preSealBaseCap', value: 65 }, bookLevels: { p12: 1 }
  })!;
  const r = scoreRecital(bill, 0, 800, openingInk);
  assert.equal(r.initialBloom, true);
  assert.ok(r.beats.every(b => !b.bloom));
  const cap = r.beats[5];
  assert.equal(cap.entry, bill.preSealBaseCap);
  assert.equal(cap.entry.base, 65);
  assert.equal(cap.note, null);
  assert.equal(r.beats[6].at - cap.at, 380);
  assert.equal(r.beats[6].note, 5);
  assert.equal(r.beats.at(-1)?.entry.subtotal, bill.total);
});

test('the opening eightfold verse blooms only at the first seat; later ink thresholds preserve notes and timing', () => {
  assert.deepEqual(data.encounters.map(seat => seat.bloomMultiplier), [
    8,14,14, 18,18,18, 22,22,22, 22,22,22, 22,22,22, 24,24,24, 24,24,24, 24,24,24
  ]);
  const bill = evaluateVerse(words, starter)!;
  const target = data.encounters[0].target;
  const baseline = scoreRecital(bill,0,target,openingInk);
  const higher = scoreRecital(bill,0,target,data.encounters[1].bloomMultiplier);
  assert.equal(higher.initialBloom,false);
  assert.ok(higher.beats.every(beat=>!beat.bloom));
  assert.deepEqual(higher.beats.map(b=>b.note),baseline.beats.map(b=>b.note));
  assert.equal(higher.poemReadableAt,baseline.poemReadableAt);
});
