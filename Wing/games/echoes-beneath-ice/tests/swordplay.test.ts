import test from 'node:test';
import assert from 'node:assert/strict';
import { ring } from './fixture.ts';
import { step } from '../src/rules.ts';
import { fighterYaw,committedSwing } from '../src/swordplay.ts';

test('重斩十九帧起势与五帧刀弧守住出剑方向，横穿刀外无伤，第25帧收势转身',()=>{
    const s=ring();
    step(s,{heavy:true});
    for(let frame=2;frame<=24;frame++){
        const angle=Math.min(1,(frame-1)/18)*Math.PI/2;
        s.bossX=1.9*Math.sin(angle);s.bossZ=1.9*Math.cos(angle);
        step(s);
        assert.ok(committedSwing(s));
        assert.equal(fighterYaw(s),0);
        assert.equal(s.bossHp,200);
    }
    step(s);
    assert.equal(committedSwing(s),false);
    assert.equal(fighterYaw(s),s.heroYaw);
    assert.ok(fighterYaw(s)>1.56);
});
test('轻轻重在最后八帧缓存后继，三次合法命中共43伤、耗体38', () => {
    const s = ring(), moves: string[] = [], hits: number[] = [];
    let spent = 0;
    for (let f = 0; f < 100; f++) {
        const i = { light: f === 0 || s.comboNode === 'L1' && s.heroActionFrame === 20, heavy: s.comboNode === 'L2' && s.heroActionFrame === 19 };
        const stamina = s.stamina;
        for (const e of step(s, i)) {
            if (e.kind === 'light' || e.kind === 'heavy') {
                moves.push(e.move!);
                spent += stamina - s.stamina;
            }
            if (e.kind === 'hit')
                hits.push(e.amount!);
        }
    }
    assert.deepEqual(moves, ['L1', 'L2', 'LLH']);
    assert.deepEqual(hits, [9, 11, 23]);
    assert.equal(s.bossHp, 157);
    assert.equal(spent, 38);
});
test('确认命中就收下一刀，保持原出招间隔，挥空不额外缓存', () => {
    for (const landed of [true, false]) {
        const s = ring();
        if (!landed) s.bossZ = 5;
        const starts: number[] = [];
        for (let frame = 1; frame <= 48; frame++) {
            const events = step(s, { light: frame === 1 || frame === 9, heavy: frame === 35 });
            if (events.some(e => e.kind === 'light' || e.kind === 'heavy')) starts.push(frame);
            if (frame === 9) assert.equal(s.queuedNode, landed ? 'L2' : '');
            if (frame === 35 && landed) assert.equal(s.queuedNode, 'LLH');
            if (!landed && frame === 26) break;
        }
        assert.deepEqual(starts, landed ? [1, 26] : [1]);
    }
});
test('重剑起手时不能架防，打空仍消耗20体', () => {
    const s = ring();
    s.bossZ = 5;
    assert.equal(step(s, { heavy: true })[0].kind, 'heavy');
    assert.equal(s.stamina, 80);
    let miss = 0;
    for (let f = 0; f < 50; f++)
        miss += step(s, { guard: true }).filter(e => e.kind === 'miss').length;
    assert.equal(miss, 1);
    assert.equal(s.bossHp, 200);
    assert.equal(s.defenseMode, 'guard');
    assert.equal(s.parryPressedFrame,-1);
});
const nodes = {
    L1:  { key: 'light', windup: 7, active: 4, recovery: 14, cost: 8,  damage: 9,  posture: 3 },
    L2:  { key: 'light', windup: 8, active: 4, recovery: 13, cost: 9,  damage: 11, posture: 4 },
    L3:  { key: 'light', windup: 10,active: 5, recovery: 18, cost: 11, damage: 14, posture: 6 },
    H:   { key: 'heavy', windup: 19,active: 5, recovery: 24, cost: 20, damage: 18, posture: 21 },
    LH:  { key: 'heavy', windup: 15,active: 4, recovery: 19, cost: 16, damage: 17, posture: 18 },
    LLH: { key: 'heavy', windup: 16,active: 5, recovery: 22, cost: 21, damage: 23, posture: 24 }
} as const;

for (const route of [['H'], ['L1', 'LH'], ['L1', 'L2', 'L3'], ['L1', 'L2', 'LLH']] as const) {
    test(route.join('→') + ' 每一剑起手扣体、有效首帧单次命中，空挥仍可续接', () => {
        for (const miss of [false, true]) {
            const s = ring();
            if (miss) s.bossZ = 6;
            for (const id of route) {
                const row = nodes[id];
                const { stamina, bossHp, bossPosture } = s;
                const start = step(s, { [row.key]: true });
                assert.ok(start.some(e => e.kind === row.key && e.move === id), id);
                assert.equal(s.stamina, stamina - row.cost, id);
                let misses = 0;
                for (let f = 2; f <= row.windup + row.active + row.recovery; f++) {
                    const events = step(s, { guard: f === 2 });
                    assert.equal(s.comboNode, id);
                    assert.equal(s.defenseMode, 'idle');
                    const hits = events.filter(e => e.kind === 'hit');
                    const expected = !miss && f === row.windup + 1;
                    assert.equal(hits.length, expected ? 1 : 0, id + ' ' + f);
                    if (expected) assert.equal(hits[0].amount, row.damage);
                    if (events.some(e => e.kind === 'miss')) {
                        misses++;
                        assert.equal(f, row.windup + row.active + 1);
                    }
                }
                assert.equal(misses, miss ? 1 : 0);
                assert.equal(s.bossHp, bossHp - (miss ? 0 : row.damage));
                assert.equal(s.bossPosture, bossPosture + (miss ? 0 : row.posture));
            }
            step(s);
            assert.equal(s.comboNode, 'idle');
        }
    });
}
