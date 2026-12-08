import test from 'node:test';
import assert from 'node:assert/strict';
import { ring, frames } from './fixture.ts';
import { step } from '../src/rules.ts';
test('闪步100→82，三十帧蓄息后半秒回12；低于18拒绝起闪', () => {
    const s = ring();
    step(s, { dodge: true });
    assert.equal(s.stamina, 82);
    frames(s, 30);
    assert.equal(s.stamina, 82);
    frames(s, 30);
    assert.ok(Math.abs(s.stamina - 94) < 1e-7);
    s.stamina = 17;
    const denied=step(s, { dodge: true })[0];
    assert.equal(denied.kind, 'deny');assert.equal(denied.shortage,'stamina');
    assert.equal(s.defenseMode, 'idle');
});
test('闪步冷却中的拒绝不提示体力不足，未蓄满的渡音提示气力',()=>{
    const s=ring();s.dodgeReady=100;
    const cooldown=step(s,{dodge:true})[0];
    assert.equal(cooldown.kind,'deny');assert.equal(cooldown.shortage,undefined);
    const qi=step(s,{ultimate:true})[0];
    assert.equal(qi.kind,'deny');assert.equal(qi.shortage,'qi');
});
test('格挡恢复减半，每秒12', () => {
    const s = ring();
    s.stamina = 50;
    frames(s, 60, { guard: true });
    assert.ok(Math.abs(s.stamina - 62) < 1e-8);
});
