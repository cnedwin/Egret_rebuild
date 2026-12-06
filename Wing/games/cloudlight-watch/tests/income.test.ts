import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh } from './fixture.ts';
import { build, step } from '../src/rules.ts';
test('首波六次击杀共 18 砂，清波补给 10 砂且只结算一次', () => {
    const r = fresh();
    for (const i of [0, 2, 5])
        build(r, c, c.plots[i].id);
    for (let i = 0; i < 2500 && r.wave === 0; i++)
        step(r, c, c.rules.step);
    assert.equal(r.wave, 1);
    assert.equal(r.defeated, 6);
    assert.equal(r.earnedSand, 28);
    assert.equal(r.sand, 135 + 28 - 120);
    step(r, c, c.rules.step);
    assert.equal(r.earnedSand, 28);
});
