import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { currentLevel, startRun } from '../src/state.ts';
import { step } from '../src/rules.ts';
test('普通关第 59 列收穗，留敌时可过，重演不重复登记通关', () => {
  const s = fresh();
  for (let attempt = 0; attempt < 2; attempt++) {
    Object.assign(s.player, currentLevel(s).goal);
    assert.equal(Math.floor(s.player.x / 32), 59);
    assert.ok(step(s, { move: 0 }).some(e => e.type === 'win'));
    assert.equal(s.outcome, 'won');
    assert.deepEqual(s.clearedIds, ['drying']);
    if (!attempt)
      startRun('reed', s);
  }
});
