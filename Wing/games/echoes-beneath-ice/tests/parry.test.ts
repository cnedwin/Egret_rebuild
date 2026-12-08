import test from 'node:test';
import assert from 'node:assert/strict';
import { ring, frames, incoming } from './fixture.ts';
import { step } from '../src/rules.ts';
import { fresh, restore, snapshot } from '../src/state.ts';
import {riposteFraction} from '../src/posture.ts';
import { catalog, enemyMove, bossFor, sword } from '../src/data.ts';

test('回剑条在开窗后每帧减少，32帧与折响44帧均在最后可出剑帧归零',()=>{
    const rules=catalog.duelRules[0], echo=catalog.swordForms.find(row=>row.id==='echo')!;
    for(const learned of [false,true]){
        const s=ring();
        const duration=rules.riposteWindow+(learned?echo.value:0);
        if(learned)s.learnedForms=[echo.id];
        incoming(s);step(s,{guard:true});
        assert.equal(s.riposteUntil-s.frame,duration);
        for(let elapsed=0;elapsed<duration;elapsed++){
            assert.equal(riposteFraction(s),(duration-elapsed)/duration);
            if(elapsed===duration-1){
                const last=snapshot(s);
                assert.ok(step(last,{light:true}).some(e=>e.kind==='riposte'));
            }
            step(s);
        }
        assert.equal(riposteFraction(s),0);
        assert.ok(!step(s,{light:true}).some(e=>e.kind==='riposte'));
    }
});

test('倒数0、7帧新起防弹反；第8帧仅普通挡，生命和体力分别结算', () => {
    const r = catalog.duelRules[0], p = catalog.playerStats[0];
    for (const lead of [0, r.parryWindow-1, r.parryWindow]) {
        const s = ring();
        frames(s, lead, { guard: true });
        incoming(s);
        const result = step(s, { guard: true });
        const parried = lead < r.parryWindow;
        assert.ok(result.some(e => e.kind === (parried ? 'parry' : 'block')));
        assert.equal(s.playerHp, p.hp);
        assert.equal(s.stamina, parried ? p.stamina : p.stamina-p.blockCost);
        assert.equal(s.qi, parried ? r.parryQi : r.blockQi);
        assert.equal(s.perfectParries, parried ? 1 : 0);
        assert.equal(s.bossPosture, parried ? r.parryPosture : 0);
        assert.equal(s.riposteBonusDamage, parried ? r.riposteDamage : 0);
    }
});

test('回剑可按住格或松格发起，L1只一次从9增至13，存续后结果相同', () => {
    for (const held of [true, false]) {
        const r = catalog.duelRules[0], first = sword('L1')!, next = sword(first.nextLight)!;
        const original = ring();
        incoming(original);
        step(original, { guard: true });
        const s = fresh();
        assert.ok(restore(snapshot(original), s));
        assert.ok(step(s, { guard: held, light: true }).some(e => e.kind === 'riposte'));
        assert.equal(s.riposteBonusDamage, 0);
        frames(s, first.windup, { guard: held });
        const hpAfterRiposte=s.maxBossHp-first.damage-r.riposteDamage;
        assert.equal(s.bossHp, hpAfterRiposte);
        assert.equal(s.bossPosture, r.parryPosture+first.posture);
        assert.equal(s.qi, r.parryQi+r.lightQi);
        frames(s, first.active+first.recovery+Math.floor(r.comboGrace/2), { guard: held });
        assert.equal(s.defenseMode, held?'guard':'idle');
        if(held)assert.equal(s.parryPressedFrame,-1);
        step(s, { light: true });
        frames(s, next.windup);
        assert.equal(s.bossHp, hpAfterRiposte-next.damage);
    }
});

test('回剑32帧含边界，逾时关闭；出空剑照扣8体并耗尽额外伤害', () => {
    const duration=catalog.duelRules[0].riposteWindow;
    for (const wait of [duration-1, duration]) {
        const s = ring();
        incoming(s);
        step(s, { guard: true });
        frames(s, wait);
        assert.equal(step(s, { light: true }).some(e => e.kind === 'riposte'), wait < duration);
    }
    const s = ring();
    incoming(s);
    step(s, { guard: true });
    s.bossZ = 5;
    step(s, { light: true });
    frames(s, 26);
    assert.equal(s.bossHp, s.maxBossHp);
    assert.equal(s.stamina, s.maxStamina-sword('L1')!.cost);
    assert.equal(s.riposteBonusDamage, 0);
});

test('按住一次格键不能连续弹反，重斩前摇按格不能预存弹反', () => {
    const s = ring();
    incoming(s);
    step(s, { guard: true });
    incoming(s);
    assert.ok(step(s, { guard: true }).some(e => e.kind === 'block'));
    assert.equal(s.qi, catalog.duelRules[0].parryQi+catalog.duelRules[0].blockQi);
    const t = ring();
    step(t, { heavy: true });
    frames(t, 5, { guard: true });
    incoming(t);
    step(t, { guard: true });
    const damage=Math.round(enemyMove(t.bossMoveId)!.damage*bossFor(t.bossId).damageFactor);
    assert.equal(t.playerHp, t.maxHp-damage);
    assert.equal(t.bossPosture, 0);
});
