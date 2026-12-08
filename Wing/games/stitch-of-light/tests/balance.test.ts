import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from './fixture.ts';
test('十二组正常动作从出生走到幕穗，全程可拾三芯，三侠均能存活', t => {
  let wins = 0, totalTime = 0, totalWicks = 0, hurtRuns = 0, highestCombo = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { s, events, intents, peakCombo, minEnergy, maxEnergy } = run(['needle', 'anvil', 'reed'][(seed - 1) % 3], seed);
    assert.equal(s.outcome, 'won');
    wins++;
    totalTime += s.elapsed;
    totalWicks += s.pickedIds.length;
    hurtRuns += Number(s.damageTaken > 0);
    highestCombo = Math.max(highestCombo, peakCombo);
    assert.equal(s.pickedIds.length, 3);
    assert.ok(s.elapsed > 6 && s.elapsed < 32);
    assert.ok(minEnergy >= 0 && maxEnergy <= 100);
    assert.ok(peakCombo >= 2);
    for (const event of ['jump', 'attack', 'hit', 'death', 'anchor', 'wick', 'win'])
      assert.ok(events.has(event), event);
    for (const intent of ['patrol', 'chase', 'windup', 'recover'])
      assert.ok(intents.has(intent), intent);
  }
  assert.equal(highestCombo, 3);
  t.diagnostic('slice ' + JSON.stringify({ runs: 12, wins, losses: 12 - wins, meanSeconds: +(totalTime / 12).toFixed(2), wicksPerClear: totalWicks / 12, hurtRuns, highestCombo }));
});
