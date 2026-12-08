import test from 'node:test';
import assert from 'node:assert/strict';
import { ring, frames, incoming } from './fixture.ts';
import { step } from '../src/rules.ts';
import { invincible } from '../src/swordplay.ts';
import { report } from '../src/state.ts';

test('一次普通格挡和一次成功闪步各计一次防守，完美弹反单独计数', () => {
    const s = ring();
    assert.equal(report(s).defenseCount, 0);
    incoming(s);
    assert.ok(step(s, { guard: true }).some(e => e.kind === 'parry'));
    assert.equal(report(s).defenseCount, 0);
    assert.equal(s.perfectParries, 1);

    frames(s, 14, { guard: true });
    incoming(s);
    assert.ok(step(s, { guard: true }).some(e => e.kind === 'block'));
    assert.equal(report(s).defenseCount, 1);
    assert.ok(step(s, { dodge: true }).some(e => e.kind === 'dodge'));
    assert.equal(report(s).defenseCount, 2);
});
test('正面守势接荡茭耗14不扣血；缺体则实扣7并僵直28帧', () => {
    const s = ring();
    frames(s, 14, { guard: true });
    incoming(s);
    assert.ok(step(s, { guard: true }).some(e => e.kind === 'block'));
    assert.equal(s.stamina, 86);
    assert.equal(s.playerHp, 110);
    s.stamina = 10;
    incoming(s);
    step(s, { guard: true });
    assert.equal(s.stamina, 0);
    assert.equal(s.playerHp, 103);
    assert.equal(s.hurtLength, 28);
});
test('闪步第3、4、14、15帧，结果否、是、是、否', () => {
    const s = ring();
    step(s, { dodge: true });
    frames(s, 2);
    assert.equal(invincible(s), false);
    step(s);
    assert.equal(invincible(s), true);
    frames(s, 10);
    assert.equal(invincible(s), true);
    step(s);
    assert.equal(invincible(s), false);
});
test('松格后12帧才能再起防', () => {
    const s = ring();
    step(s, { guard: true });
    step(s);
    step(s, { guard: true });
    assert.equal(s.defenseMode, 'idle');
    frames(s, 10);
    step(s, { guard: true });
    assert.equal(s.defenseMode, 'guard');
});
test('剑末、闪步末和冷却末提前按住格键，首个合法帧普通格挡，不开启弹反',()=>{
    for(const delay of ['sword','dodge','cooldown']){
        const s=ring();
        if(delay==='sword'){s.comboNode='L1';s.heroActionFrame=24;}
        if(delay==='dodge'){s.defenseMode='dodge';s.defenseFrame=23;}
        if(delay==='cooldown')s.guardReady=s.frame+2;
        step(s,{guard:true});
        assert.notEqual(s.defenseMode,'guard');
        incoming(s);
        const events=step(s,{guard:true});
        assert.equal(s.defenseMode,'guard');
        assert.equal(s.parryPressedFrame,-1);
        assert.ok(events.some(e=>e.kind==='block'));
        assert.equal(s.riposteBonusDamage,0);
    }
});
test('挽客的双钩越过新起防；闪步第4帧能从钩中脱身', () => {
    for (const dodge of [false, true]) {
        const s = ring();
        if (dodge) {
            step(s, { dodge: true });
            frames(s, 2);
        }
        incoming(s);
        s.bossMoveId = 'pole-grab';
        s.bossActionFrame = 51;
        step(s, { guard: true });
        assert.equal(s.playerHp, dodge ? 110 : 89);
        assert.equal(s.bossPosture, 0);
        assert.equal(s.qi, 0);
    }
});

test('从正面飞来的苇镖能弹反，已绕到身后的苇镖按来向穿过守势', () => {
    for (const front of [true, false]) {
        const s = ring();
        s.shotMoveId = 'pole-shot';
        s.shotZ = front ? .2 : -.2;
        s.shotDirZ = front ? -1 : 1;
        s.shotRemaining = 4;
        const events = step(s, { guard: true });
        assert.ok(events.some(e => e.kind === (front ? 'parry' : 'hurt') && e.move === 'pole-shot'));
        assert.equal(s.playerHp, front ? 110 : 98);
        assert.equal(s.shotMoveId, '');
    }
});
