import { atShore } from './fixture.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceKeeper, keeperContact, keeperDamage } from '../src/keeper.ts';
import { fresh, restore, snapshot } from '../src/state.ts';
import { enemyMove } from '../src/data.ts';
import { autoForm,chooseInput } from '../src/autoplay.ts';
import { chooseForm,enterNextDuel,retryDuel,beginPractice } from '../src/campaign.ts';
import { step } from '../src/rules.ts';
import type { CombatEvent } from '../src/duelInput.ts';

test('错檐同轴分扫，第39与67帧各扫半面，过袖后站回旧半面能避开第二袖',()=>{
    const s=atShore(4,'eave');
    Object.assign(s,{bossStage:'windup',bossMoveId:'eave-halves',bossActionFrame:1,bossPhase:2,bossX:0,bossZ:0,heroX:0,heroZ:2});
    let firstAxis=0;
    const strikes:number[]=[];
    for(let frame=2;frame<=70;frame++){
        const events:CombatEvent[]=[];
        advanceKeeper(s,events);
        if(!events.some(e=>e.kind==='bossStrike'))continue;
        strikes.push(frame);
        if(frame===39){
            firstAxis=s.bossYaw;
            s.heroX=2*Math.sin(firstAxis);s.heroZ=2*Math.cos(firstAxis);
            assert.ok(keeperContact(s));
        }else{
            assert.ok(Math.cos(s.bossYaw-firstAxis)<-.99999);
            assert.equal(keeperContact(s),false);
        }
        assert.equal(keeperDamage(s,s.bossMoveId),frame===39?19:21);
        assert.equal(events[0].tap?.beat,s.signatureBeat);
        const resumed=fresh();
        assert.ok(restore(snapshot(s),resumed));
        assert.deepEqual(resumed,s);
    }
    assert.deepEqual(strikes,[39,67]);
});

test('十二种种子均能带齐六式归岸，逐关续读与末式试剑沿用本趟种子',()=>{
    for(let seed=1;seed<=12;seed++){
        const s=fresh(seed);
        for(let shore=0;shore<6;shore++){
            const before=snapshot(s);
            // 每一趟都从当前关首重走一次，以实战确认所学、气力和抽招游标。
            if(shore===seed%6){
                for(let i=0;i<12000 && s.outcome==='playing';i++)step(s);
                assert.equal(s.outcome,'lost');
                assert.ok(retryDuel(s));
                assert.deepEqual([s.seed,s.qi,s.rng,s.learnedForms],[seed,before.qi,before.rng,before.learnedForms]);
            }
            for(let attempt=0;attempt<8;attempt++){
                // 重试时稍晚进身，仍由首领的距离、体力与同一游标决定第一招。
                for(let i=0;i<12000 && s.campaignStage==='duel' && s.outcome==='playing';i++)
                    step(s,i<attempt*11?{}:chooseInput(s,true));
                if(s.outcome!=='lost')break;
                assert.ok(retryDuel(s));
            }
            assert.equal(s.campaignStage,'reward',s.bossId+' / '+seed);
            const copy=fresh();
            assert.ok(restore(snapshot(s),copy));
            assert.ok(chooseForm(copy,autoForm(copy)));
            assert.ok(restore(snapshot(copy),s));
            assert.equal(s.learnedForms.length,shore+1);
            if(shore<5)assert.ok(enterNextDuel(s));
        }
        const ending=snapshot(s);
        assert.equal(ending.outcome,'won');
        assert.ok(beginPractice(s));
        assert.deepEqual([s.bossId,s.bossPhase,s.seed,s.learnedForms],['bell',1,seed,ending.learnedForms]);
        for(let i=0;i<12000 && s.outcome==='playing';i++)step(s,chooseInput(s,true));
        assert.ok(s.outcome==='won'||s.outcome==='lost');
        assert.deepEqual(s.learnedForms,ending.learnedForms);
        assert.ok(restore(ending,s));
        assert.equal(s.resumePoint,'ending');assert.equal(s.practice,false);
    }
});

test('归六声扇、线、环各有独立触冰点及固定伤害，末环锁定后可走出，末响后空门52帧',()=>{
    const s=fresh(9,'bell'),move=enemyMove('bell-recall')!;
    Object.assign(s,{bossStage:'windup',bossMoveId:move.id,bossActionFrame:1,bossPhase:2,bossX:0,bossZ:0,heroX:0,heroZ:2});
    const hits:number[]=[],damage:number[]=[];
    for(let frame=2;frame<=165;frame++){
        if(frame===103)s.heroX+=2;
        const events:CombatEvent[]=[];
        advanceKeeper(s,events);
        const impact=events.find(e=>e.kind==='bossStrike');
        if(impact){
            hits.push(frame);damage.push(keeperDamage(s,move.id));
            assert.equal(impact.tap?.beat,s.signatureBeat);
            if(s.signatureBeat===2){
                assert.deepEqual(impact.tap,{x:0,z:2,beat:2});
                assert.equal(keeperContact(s),false);
            }
        }
        if(frame>=113&&frame<=164)assert.equal(s.bossStage,'recover');
    }
    assert.deepEqual(hits,[48,76,109]);assert.deepEqual(damage,[14,17,20]);
    assert.equal(s.bossStage,'approach');
});
