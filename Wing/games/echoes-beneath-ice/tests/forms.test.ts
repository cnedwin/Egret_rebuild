import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, sword } from '../src/data.ts';
import { step } from '../src/rules.ts';
import { chooseForm, enterNextDuel, formChoices, retryDuel } from '../src/campaign.ts';
import { fresh, restore, snapshot, type GameState } from '../src/state.ts';
import { frames, incoming, ring } from './fixture.ts';

type Form = typeof catalog.swordForms[number];

function learned(id: string) {
    const s = ring();
    if (id) s.learnedForms = [id];
    s.stamina = s.maxStamina / 2;
    s.lastSpendFrame = 0;
    return s;
}

function hit(id: string, node: string, setup?: (s: GameState) => void) {
    const s = learned(id);
    s.comboNode = node;
    s.heroActionFrame = sword(node)!.windup;
    s.swordYaw = 0;
    s.bossStage = 'parried'; // 硬直的一帧内双方不走位，可测到剑尖真正的距离边界。
    setup?.(s);
    step(s);
    return s;
}

function parry(id: string) {
    const s = learned(id);
    s.bossZ = 1.8;
    incoming(s);
    assert.ok(step(s, {guard: true}).some(e => e.kind === 'parry'));
    return s;
}

// 两次通过同一实战入口，唯一差别是剑式是否已学；测试按触发节点选择出招时机。
function measure(form: Form, id: string): number {
    const {effect, node} = form;
    if (node === 'parry') {
        const s = parry(id);
        if (effect === 'window') return s.riposteUntil - s.frame;
        if (effect === 'refund') return s.stamina;
        if (effect === 'gainQi') return s.qi;
    }
    if (node === 'riposte') {
        const s = parry(id);
        assert.ok(step(s, {light: true}).some(e => e.kind === 'riposte'));
        if (effect === 'advance') return s.heroZ;
        frames(s, sword(s.comboNode)!.windup);
        if (effect === 'posture') return s.bossPosture;
        if (effect === 'damage') return s.maxBossHp - s.bossHp;
    }
    const move = sword(node);
    assert.ok(move, '剑式触发节点 ' + node);
    if (effect === 'cost') {
        const s = learned(id), before = s.stamina;
        const previous = catalog.playerMoves.find(m => m.nextLight === node || m.nextHeavy === node);
        if (previous) {
            s.lastNode = previous.id;
            s.chainUntil = s.frame + catalog.duelRules[0].comboGrace;
        }
        step(s, {[move.kind]: true});
        assert.equal(s.comboNode, node);
        return before - s.stamina;
    }
    if (effect === 'grace' || effect === 'recovery') {
        const s = learned(id);
        s.comboNode = node;
        s.heroActionFrame = 1;
        const limit = move.windup + move.active + move.recovery + Math.abs(form.value) + 1;
        for (let i = 0; i <= limit && s.comboNode !== 'idle'; i++) step(s);
        assert.equal(s.comboNode, 'idle');
        return effect === 'grace' ? s.chainUntil - s.frame + 1 : s.frame;
    }
    const s = hit(id, node);
    switch (effect) {
        case 'hitQi': return s.qi;
        case 'posture': return s.bossPosture;
        case 'damage': return s.maxBossHp - s.bossHp;
        case 'refund': return s.stamina;
        default: assert.fail('未验证的剑式效果 ' + effect + ' / ' + node);
    }
}

function verifyForm(form: Form) {
    const move = sword(form.node);
    if (move && (form.effect === 'range' || form.effect === 'arc')) {
        const key = form.effect;
        for (const id of ['', form.id]) {
            const threshold = move[key] + (id ? form.value : 0);
            for (const offset of [-.001, .001]) {
                const s = hit(id, form.node, state => {
                    if (key === 'range') state.bossZ = threshold + offset;
                    else state.swordYaw = (threshold + offset) * Math.PI / 360;
                });
                assert.equal(s.swordHit, offset < 0, form.id + ' / ' + key + ' / ' + id);
            }
        }
        return;
    }
    const base = measure(form, '');
    let expected = base + form.value;
    if (form.effect === 'cost') expected = Math.max(0, expected);
    if (form.effect === 'recovery' && move) expected = Math.max(move.windup + move.active, expected);
    const actual = measure(form, form.id);
    assert.ok(Math.abs(actual - expected) < 1e-8, form.id + ' 实测 ' + actual + '，预期 ' + expected);
}

for (const form of catalog.swordForms) {
    test(form.nameZh + '在' + form.node + '触发' + form.effect + '效果', () => verifyForm(form));
}

test('增加新剑式行后，其名字和数值都按新行在实战生效', () => {
    const originals = catalog.swordForms.slice();
    const extra = originals.map((row, i) => ({
        ...row, id: 'test-form-' + i, nameZh: '试式' + i,
        value: row.value + Math.sign(row.value) * (Number.isInteger(row.value) ? 1 : .05)
    }));
    catalog.swordForms.push(...extra);
    try {
        for (const form of extra) verifyForm(form);
    } finally {
        catalog.swordForms.splice(originals.length, extra.length);
    }
});

test('两代剑式对同一次过舷加算', () => {
    const move = sword('L3')!;
    const forms = catalog.swordForms.filter(f => f.node === move.id && f.effect === 'damage');
    assert.ok(forms.length >= 2);
    const s = hit('', move.id, state => { state.learnedForms = forms.map(f => f.id); });
    assert.equal(s.maxBossHp - s.bossHp, move.damage + forms.reduce((sum, f) => sum + f.value, 0));
});
function resolveL2(s: GameState, qi: number, distance = 1.5) {
    Object.assign(s,{heroX:0,heroZ:0,bossX:0,bossZ:distance,bossReady:9999,
        comboNode:'L2',heroActionFrame:sword('L2')!.windup,swordYaw:0,swordHit:false,qi});
    return step(s).filter(e=>e.kind==='pithQi');
}

const pith=catalog.swordForms.find(row=>row.id==='pith')!;
const qiCapacity=catalog.playerStats[0].qi, baseQi=catalog.duelRules[0].lightQi;
test('掬冰只在挑芯额外回气确实到账时提示；临近气满只报到账值',()=>{
    for(const room of [qiCapacity,baseQi+pith.value-1,baseQi+1,baseQi,baseQi-1,0]) {
        const initial=qiCapacity-room,bonus=Math.max(0,Math.min(pith.value,room-baseQi));
        const s=learned(pith.id);
        const events=resolveL2(s,initial);
        assert.equal(s.qi,Math.min(qiCapacity,initial+baseQi+pith.value));
        assert.deepEqual(events,bonus?[{kind:'pithQi',move:pith.node,qiGain:{base:baseQi,bonus}}]:[]);
        assert.equal(s.pithQiShown,bonus>0);
    }
    const plain=learned('');
    assert.deepEqual(resolveL2(plain,0),[]);
    assert.equal(plain.qi,baseQi);
    const miss=learned(pith.id);
    assert.deepEqual(resolveL2(miss,0,sword(pith.node)!.range+1),[]);
    assert.equal(miss.qi,0);
    assert.equal(miss.pithQiShown,false);
});

test('挑芯的首次收益随行程续读、败后重试和转岸保留',()=>{
    const s=fresh();
    s.bossPhase=2;s.bossHp=0;step(s);
    assert.ok(chooseForm(s,pith.id) && enterNextDuel(s));
    const resumed=fresh();
    assert.ok(restore(snapshot(s),resumed));
    assert.deepEqual(resolveL2(resumed,qiCapacity),[]);
    assert.equal(resolveL2(resumed,0).length,1);
    assert.ok(restore(JSON.parse(JSON.stringify(snapshot(resumed))),s));
    assert.deepEqual(resolveL2(s,0),[]);
    assert.equal(s.qi,baseQi+pith.value);
    s.playerHp=0;step(s);
    assert.ok(retryDuel(s));
    assert.deepEqual(resolveL2(s,0),[]);
    s.bossPhase=2;s.bossHp=0;step(s);
    assert.ok(chooseForm(s,formChoices(s)[0].id) && enterNextDuel(s));
    assert.deepEqual(resolveL2(s,0),[]);
    assert.equal(s.qi,baseQi+pith.value);
});
