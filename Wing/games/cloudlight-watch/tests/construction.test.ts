import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh } from './fixture.ts';
import { build } from '../src/rules.ts';
test('箭塔 40 砂，重购、无效塔位及短缺均不扣款', () => {
    const r = fresh();
    assert.equal(build(r, c, 'unknown'), false);
    for (const site of c.plots.slice(0, 3)) {
        assert.ok(build(r, c, site.id));
        assert.equal(build(r, c, site.id), false);
    }
    assert.equal(r.sand, 15);
    assert.equal(r.towers.length, 3);
    assert.equal(build(r, c, c.plots[3].id), false);
    assert.equal(r.spent, 120);
});
