import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh, play } from './fixture.ts';
import { step } from '../src/rules.ts';
test('掠风兽漏 1、铁背犀漏 2，二者都不给赏金', () => {
    const r = fresh();
    r.phase = 'march';
    r.spawned = [0];
    r.waveTime = -10;
    for (const [id, type] of ['runner', 'armor'].entries())
        r.foes.push({ id, type, route: 'A', hp: 1, maxHp: 1, travel: c.routes.A.length, x: 0, z: 0, yaw: 0 });
    step(r, c, c.rules.step);
    assert.equal(r.hp, 17);
    assert.equal(r.earnedSand, 0);
});
test('空防在第 3 波失败，最后一次漏敌后不发清波补给', () => {
    const r = play(fresh(), false);
    assert.equal(r.hp, 0);
    assert.equal(r.wave, 2);
    assert.equal(r.outcome, 'lost');
    assert.equal(r.earnedSand, 20);
});
