import test from 'node:test';
import assert from 'node:assert/strict';
import { InstanceRows } from '../src/instanceRows.ts';
import { tide } from '../src/tides.ts';
import { content, start } from './fixture.ts';

for (const tier of ['mobile', 'desktop'] as const) {
  test((tier === 'mobile' ? 300 : 800) + ' 个敌人 ID 的帧内行号复用，以及下一帧按提交顺序重新分配', () => {
    const run = start(19);
    run.crowdTier = tier;
    for (run.tick = 1; run.tick <= 420 * content.rules.ticksPerSecond; run.tick++) tide(run, content, []);
    const cap = tier === 'mobile' ? 300 : 800, rows = new InstanceRows();
    assert.equal(run.enemies.length, cap);
    for (const [index, foe] of run.enemies.entries()) {
      assert.equal(rows.claim(foe.id), index);
      assert.equal(rows.claim(foe.id), index);
    }
    assert.equal(rows.byId.size, cap);
    const removed = run.enemies.shift()!.id;
    const offscreen = run.enemies[0].id;
    const visible = run.enemies.slice(1).reverse();
    rows.begin();
    for (const [index, foe] of visible.entries()) assert.equal(rows.claim(foe.id), index);
    assert.equal(rows.byId.has(removed), false);
    assert.equal(rows.byId.has(offscreen), false);
    assert.equal(rows.claim(offscreen), cap - 2);
    assert.equal(rows.byId.size, cap - 1);
  });
}
