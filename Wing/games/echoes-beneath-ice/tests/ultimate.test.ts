import test from 'node:test';
import assert from 'node:assert/strict';
import { ring, frames } from './fixture.ts';
import { step } from '../src/rules.ts';
import { invincible } from '../src/swordplay.ts';

test('99气不能渡音，100气起招归零；第11帧36伤26架势，不回气，前16帧无敌', () => {
    const s=ring(); s.qi=99;
    assert.ok(step(s,{ultimate:true}).some(e=>e.kind==='deny'));
    assert.equal(s.qi,99);
    s.qi=100;
    assert.ok(step(s,{ultimate:true}).some(e=>e.kind==='ultimate'));
    assert.equal(s.qi,0);
    assert.equal(s.stamina,100);
    frames(s,9);
    assert.equal(s.bossHp,200);
    assert.ok(step(s).some(e=>e.kind==='hit' && e.amount===36));
    assert.equal(s.bossPosture,26);
    frames(s,5);
    assert.ok(invincible(s));
    step(s);
    assert.equal(invincible(s),false);
    frames(s,28);
    assert.equal(s.qi,0);
    assert.equal(s.comboNode,'idle');
});
test('挥剑时禁绝技，气满不扣；同帧闪身及合法新格先于绝技',()=>{
    for (const key of ['dodge','guard'] as const) {
        const s=ring(); s.qi=100;
        step(s,{[key]:true,ultimate:true});
        assert.equal(s.qi,100);
        assert.equal(s.defenseMode,key);
    }
    const s=ring();s.qi=100;step(s,{heavy:true});step(s,{ultimate:true});assert.equal(s.qi,100);
});
