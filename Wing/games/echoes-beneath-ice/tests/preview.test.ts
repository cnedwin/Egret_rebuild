import test from 'node:test';
import assert from 'node:assert/strict';
import { autoForm, previewBattleClock, previewInput, previewOutro, previewRate, previewSequence, watchPreviewBeat } from '../src/autoplay.ts';
import { chooseForm, enterNextDuel } from '../src/campaign.ts';
import { catalog } from '../src/data.ts';
import { keeperImmersion, lakeFrame } from '../src/phase.ts';
import { step } from '../src/rules.ts';
import { fresh } from '../src/state.ts';
import { tuneDefault } from '../src/tuning.ts';

const timing={combatRate:tuneDefault('previewCombatRate'),parryHold:tuneDefault('parryHoldSeconds'),
    repeatHold:tuneDefault('repeatParryHoldSeconds'),parrySpeed:tuneDefault('parryTimeScale')};

test('同一真实秒数逐帧跑完六岸，首岸留弧、沉湖与侧拍落刀依次可见，六次选中再确认', t=>{
    for(const hz of [6,15,60]){
        const dt=1/hz, pages=Math.ceil(tuneDefault('previewPageSeconds')/dt);
        const s=fresh(17), marks:string[]=[], awards:string[]=[];
        let displayTicks=1+pages, parryAt=-1,phaseAt=-1,cutAt=-1,contactAt=-1,cutEnd=-1;
        for(let shore=0;shore<catalog.bosses.length;shore++){
            const advance=previewBattleClock(s,timing);
            const signatures=new Set<number>();
            let rewards=0;
            for(let i=0;i<hz*20 && s.campaignStage==='duel' && s.outcome==='playing';i++){
                displayTicks++;
                const events=advance(dt);
                for(const e of events){
                    if(e.kind==='reward')rewards++;
                    if(e.kind==='bossStrike' && e.tap)signatures.add(e.tap.beat);
                    if(shore!==0)continue;
                    if(e.kind==='parry' && parryAt<0)parryAt=displayTicks*dt;
                    if(e.kind==='phaseBreak')phaseAt=displayTicks*dt;
                    if(e.kind==='execution')cutAt=displayTicks*dt;
                    if(e.kind==='executeHit')contactAt=displayTicks*dt;
                    if(e.kind==='executeEnd')cutEnd=displayTicks*dt;
                }
                if(shore===0 && s.bossStage==='submerged'){
                    const frame=lakeFrame(s),depth=keeperImmersion(frame);
                    const pose=depth===0?'ice':depth===1?'under':frame<48?'diving':'rising';
                    if(marks.at(-1)!==pose)marks.push(pose);
                }
            }
            const signature=catalog.bossMoves.find(m=>m.bossId===s.bossId && m.family==='signature')!;
            assert.deepEqual([...signatures],signature.beats!.map((_,i)=>i),s.bossId);
            assert.equal(rewards,1);
            assert.equal(s.campaignStage,'reward');
            displayTicks+=Math.max(1,Math.ceil(previewOutro(s)/dt));
            // 每个界面先画一帧，选谱与确认各走真实交互；第一谱另翻一次手迹。
            displayTicks+=1+pages;
            const selected=autoForm(s);
            assert.ok(chooseForm(s,selected));awards.push(selected);
            if(s.outcome!=='won'){
                if(shore===0)displayTicks+=1+pages;
                displayTicks+=1+pages;
                assert.ok(enterNextDuel(s));
            }
        }
        assert.equal(s.outcome,'won');
        assert.deepEqual(s.learnedForms,awards);
        assert.deepEqual(marks,['ice','diving','under','rising']);
        assert.ok(parryAt>0 && phaseAt>parryAt && cutAt>phaseAt);
        assert.ok(s.perfectParries>0);
        assert.ok(contactAt-cutAt>=.30 && cutEnd-contactAt>=.65);
        const seconds=displayTicks*dt;
        assert.ok(seconds<=18,'六岸规则和菜单用时 '+seconds+' 秒，刷新率 '+hz);
        t.diagnostic('slice '+JSON.stringify({policy:'preview',displayHz:hz,journeySeconds:+seconds.toFixed(2),rewards:awards.length}));
    }
});

test('后四岸加速仍依照玩家输入逐帧结算，尺线反击和解扣返体照常发生',()=>{
    const s=fresh(17);
    let learnedHit=false,refund=false;
    for(const boss of catalog.bosses){
        const seen=previewSequence();
        while(s.campaignStage==='duel' && s.outcome==='playing'){
            assert.ok(s.frame<12000,boss.id);
            const events=step(s,previewInput(s,seen));
            watchPreviewBeat(s,events,seen);
            if(seen.secondThrust && seen.learnedHitAt>=0)learnedHit=true;
            if(events.some(e=>e.formGain?.id==='knot'))refund=true;
        }
        assert.equal(s.campaignStage,'reward');
        assert.ok(chooseForm(s,autoForm(s)));
        if(s.outcome!=='won')assert.ok(enterNextDuel(s));
    }
    assert.ok(learnedHit && refund);
    assert.equal(s.outcome,'won');
});

test('连续渲染暂停不产生任何游戏输入或冷却消耗',()=>{
    const s=fresh(17),clock=previewBattleClock(s,timing);
    const before=JSON.stringify(s);
    assert.deepEqual(clock(0),[]);
    assert.equal(JSON.stringify(s),before);
    assert.ok(previewRate(s)>0);
});

test('种子 8 第五岸不会为等待未抽到的独招而放弃通关',()=>{
    const s=fresh(8);
    let waited=false;
    for(const boss of catalog.bosses){
        const seen=previewSequence();
        for(let i=0;i<12000 && s.campaignStage==='duel' && s.outcome==='playing';i++){
            const beat=step(s,previewInput(s,seen));
            watchPreviewBeat(s,beat,seen);
        }
        assert.equal(s.campaignStage,'reward',boss.id);
        if(boss.id==='eave'){
            assert.equal(seen.shoreSignatureSeen,false);
            assert.equal(seen.lastSignatureImpact,-1);
            waited=seen.signatureWait>=1200;
        }
        assert.ok(chooseForm(s,autoForm(s)));
        if(s.outcome!=='won')assert.ok(enterNextDuel(s));
    }
    assert.ok(waited);
    assert.equal(s.outcome,'won');
});
