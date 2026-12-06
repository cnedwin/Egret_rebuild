import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh, play } from './fixture.ts';
import { build, step } from '../src/rules.ts';
import { snapshot, restore } from '../src/state.ts';
test('带在途箭矢的波中存档精确续玩，结束后不重复领奖', () => {
    const r = fresh();
    build(r, c, c.plots[0].id);
    for (let i = 0; i < 900 && !r.arrows.length; i++)
        step(r, c, c.rules.step);
    assert.ok(r.arrows.length);
    r.camera.yaw = 92;
    r.speed = 2;
    const loaded = restore(JSON.parse(JSON.stringify(snapshot(r, 17))), c)!;
    assert.deepEqual(play(loaded), play(r));
    const amount = loaded.sand;
    step(loaded, c, c.rules.step);
    assert.equal(loaded.sand, amount);
});
