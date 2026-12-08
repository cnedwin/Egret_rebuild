import { atShore } from './fixture.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, restore, snapshot } from '../src/state.ts';
import { advanceKeeper, crossedRuler, keeperContact } from '../src/keeper.ts';
import { step } from '../src/rules.ts';
import { previewInput } from '../src/autoplay.ts';
import { chooseForm, enterNextDuel, formChoices } from '../src/campaign.ts';

test('错刻第36、62帧出喙，两条4.5米尺线中点相交；第二刺沿原尺偏35度，换步与续行均不改轴',()=>{
    const s=atShore(17,'heron');
    Object.assign(s,{bossPhase:2,bossMoveId:'heron-crossmark',bossStage:'windup',bossActionFrame:1});
    for(let frame=2;frame<=36;frame++)advanceKeeper(s,[]);
    assert.equal(s.bossStage,'active');
    const first=crossedRuler(s,0);
    const pivot=[s.bossTargetX,s.bossTargetZ];
    while(!s.signatureBeat)advanceKeeper(s,[]);
    const second=crossedRuler(s,1);
    assert.ok(Math.abs(second.yaw-first.yaw-35*Math.PI/180)<1e-8);
    for(const axis of [first,second]){
        assert.ok(Math.hypot(axis.x+2.25*axis.dx-pivot[0],axis.z+2.25*axis.dz-pivot[1])<1e-8);
    }
    s.heroX=5;s.heroZ=-3;
    const copy=fresh();
    assert.ok(restore(snapshot(s),copy));
    for(let frame=41;frame<=62;frame++){
        advanceKeeper(s,[]);advanceKeeper(copy,[]);
        assert.deepEqual(copy,s);
        assert.equal(s.bossStage,frame===62?'active':'windup');
    }
    assert.deepEqual(crossedRuler(s,1),second);
    for(const [offset,hit] of [[.49,true],[.51,false]] as const){
        s.heroX=pivot[0]+second.dz*offset;
        s.heroZ=pivot[1]-second.dx*offset;
        assert.equal(keeperContact(s),hit);
    }
});

test('两岸连续实战，领谱前后均能续行，每份只收一折',()=>{
    const s=fresh(17);
    for(const [boss,options,after] of [
        ['pole',['pith','reed','nail'],'map/heron'],
        ['heron',['measure','echo','mark'],'map/winch']
    ] as const){
        assert.equal(s.bossId,boss);
        assert.deepEqual(formChoices(s),[]);
        for(let i=0;i<10000&&s.campaignStage==='duel';i++)step(s,previewInput(s));
        assert.equal(s.resumePoint,'reward/'+boss);
        const resumed=fresh();
        assert.ok(restore(snapshot(s),resumed));
        assert.deepEqual(formChoices(resumed).map(f=>f.id),options);
        assert.ok(chooseForm(resumed,options[0]));
        assert.ok(!chooseForm(resumed,options[1]));
        assert.ok(restore(snapshot(resumed),s));
        assert.equal(s.resumePoint,after);
        assert.ok(enterNextDuel(s));
    }
    assert.deepEqual(s.learnedForms,['pith','measure']);
    assert.deepEqual(s.defeatedBossIds,['pole','heron']);
});

test('第二刺中途续行保留已命中标记、挑芯和已锁下的尺线',()=>{
    const s=atShore(17,'heron');
    Object.assign(s,{bossPhase:2,bossHp:100,bossMoveId:'heron-crossmark',bossStage:'active',
        bossActionFrame:2,signatureBeat:1,bossYaw:Math.PI/2,bossAimX:1,bossAimZ:0,
        bossHit:true,bossX:-1,bossZ:2,bossTargetX:4,bossTargetZ:3,learnedForms:['pith'],
        defeatedBossIds:['pole'],resumePoint:'duel/heron'});
    const resumed=fresh();
    assert.ok(restore(snapshot(s),resumed));
    assert.deepEqual([resumed.bossTargetX,resumed.bossTargetZ],[4,3]);
    assert.deepEqual(resumed.learnedForms,['pith']);
    assert.equal(resumed.bossActionFrame,2);
    assert.ok(resumed.bossHit);
    assert.equal(keeperContact(resumed),false);
});
