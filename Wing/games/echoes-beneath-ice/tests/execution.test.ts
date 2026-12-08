import test from 'node:test';
import assert from 'node:assert/strict';
import { frames, incoming, ring } from './fixture.ts';
import { step } from '../src/rules.ts';
import { fresh, snapshot, restore } from '../src/state.ts';
import { holdExecutionFall } from '../src/execution.ts';
import { catalog, phaseFor } from '../src/data.ts';
const rules=catalog.duelRules[0];

test('按住格挡弹反打破架势，继续按防并按重斩，在第31帧处决一次',()=>{
    const s=ring();
    s.bossPosture=s.maxBossPosture-rules.parryPosture;
    incoming(s);
    const contact=step(s,{guard:true});
    assert.ok(contact.some(e=>e.kind==='parry') && contact.some(e=>e.kind==='break'));
    frames(s,5,{guard:true});
    assert.equal(s.defenseMode,'guard');
    assert.deepEqual(step(s,{guard:true,heavy:true}).map(e=>e.kind),['execution']);
    assert.equal(s.defenseMode,'idle');
    const cuts=[];
    for(let frame=1;frame<=rules.executionFrames;frame++){
        if(step(s,{guard:true,heavy:true}).some(e=>e.kind==='executeHit'))cuts.push(frame);
    }
    assert.deepEqual(cuts,[rules.executionContact]);
    assert.equal(s.executionDamage,s.maxBossHp-Math.round(s.maxBossHp*phaseFor(s.bossId,1).hpFraction));
});

test('2.7米可零体处决，先于闪避与渡音；第31帧唯一接触，87帧后进换相或领谱', () => {
    for (const phase of [1,2]) {
        const s = ring();
        s.bossStage = 'broken';
        s.bossZ = rules.executionRange;
        s.bossPhase = phase;
        s.bossHp = phase === 1 ? 141 : 63;
        s.stamina = 0;
        s.qi = catalog.playerStats[0].qi;
        assert.deepEqual(step(s,{heavy:true,dodge:true,ultimate:true,guard:true}).map(e=>e.kind),['execution']);
        const before = s.bossHp;
        frames(s,rules.executionContact-1,{light:true});
        assert.equal(s.bossHp,before);
        const mid = fresh();
        assert.ok(restore(snapshot(s),mid));
        assert.deepEqual(step(mid),step(s));
        const floor=Math.round(s.maxBossHp*phaseFor(s.bossId,phase).hpFraction);
        assert.equal(s.executionDamage,before-floor);
        assert.equal(s.qi,catalog.playerStats[0].qi);
        const after = fresh();
        assert.ok(restore(snapshot(s),after));
        for (let i=rules.executionContact+1;i<=rules.executionFrames;i++) assert.deepEqual(step(s),step(after));
        assert.equal(s.executionDamage,before-floor);
        assert.equal(s.bossHp,floor);
        assert.equal(phase === 1 ? s.bossStage : s.campaignStage, phase === 1 ? 'submerged' : 'reward');
    }
});
test('2.71米外的重键仍是重斩，倒地的剑客与收剑前摇均不能处决', () => {
    const s = ring(); s.bossStage='broken'; s.bossZ=rules.executionRange+.01;
    assert.ok(step(s,{heavy:true}).some(e=>e.kind==='heavy'));
    s.bossZ=2;
    assert.ok(!step(s,{execute:true}).some(e=>e.kind==='execution'));
    const hurt=ring(); hurt.bossStage='broken'; hurt.defenseMode='hurt'; hurt.hurtLength=12;
    assert.ok(!step(hurt,{execute:true}).some(e=>e.kind==='execution'));
});

test('末相处决在第31帧落刀倒地，收势转入选谱仍保持，半血处决后普通剑击另判倒地',()=>{
    const s=ring();
    s.bossStage='broken';
    step(s,{heavy:true});
    let held=false;
    for(let i=1;i<=rules.executionFrames;i++){
        const events=step(s);
        held=holdExecutionFall(s,held,events);
        assert.equal(held,false);
    }
    assert.equal(s.bossStage,'submerged');
    frames(s,phaseFor(s.bossId,1).transitionFrames);
    const ordinary=snapshot(s);
    ordinary.bossHp=1;ordinary.bossReady=ordinary.frame+300;
    ordinary.heroX=ordinary.bossX;ordinary.heroZ=ordinary.bossZ+1.5;
    step(ordinary,{light:true});frames(ordinary,12);
    assert.equal(ordinary.campaignStage,'reward');
    assert.equal(holdExecutionFall(ordinary,false,[]),false);
    s.bossStage='broken';
    s.heroX=s.bossX;s.heroZ=s.bossZ+1.5;
    step(s,{heavy:true});
    for(let i=1;i<=rules.executionFrames;i++){
        const events=step(s);
        held=holdExecutionFall(s,held,events);
        assert.equal(held,i>=rules.executionContact);
        if(i===rules.executionContact){
            const loaded=fresh();assert.ok(restore(snapshot(s),loaded));
            assert.equal(holdExecutionFall(loaded,false,[]),true);
        }
        if(i===rules.executionFrames)assert.equal(holdExecutionFall(s,false,events),true);
    }
    assert.equal(s.campaignStage,'reward');
    for(let i=0;i<90;i++)assert.equal(holdExecutionFall(s,held,step(s)),true);
});
