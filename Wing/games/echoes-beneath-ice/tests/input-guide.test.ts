import test from 'node:test';
import assert from 'node:assert/strict';
import { guideDevice,primaryAction,guidedStep,guardCue } from '../src/duelGuide.ts';
import { fresh, restore, snapshot } from '../src/state.ts';

import {step} from '../src/rules.ts';
import {ring} from './fixture.ts';
import {windupFor} from '../src/data.ts';
import {floodPush} from '../src/phase.ts';

test('满气持防遇到末响和钟轴水势，预告与实浪都只指引去静冰',()=>{
    const s=fresh(17,'bell');
    Object.assign(s,{bossPhase:2,bossHp:s.maxBossHp/2,bossMoveId:'bell-recall',bossStage:'windup',
        bossActionFrame:1,signatureBeat:2,heroX:.1,heroZ:1.5,bossX:0,bossZ:0,
        defenseMode:'guard',guardHeld:true,qi:100,floodStage:'warning',floodIndex:0,activeFloodZone:'bell-spine'});
    for(const stage of ['warning','active'] as const){
        s.floodStage=stage;
        assert.equal(primaryAction(s),'stick');
        assert.equal(guardCue(s),undefined);
        assert.deepEqual(guidedStep(s),{x:1,z:0});
    }
    s.floodStage='warning';
    for(let f=0;f<40 && floodPush(s,s.heroX,s.heroZ);f++){
        assert.equal(primaryAction(s),'stick');
        step(s,{guard:true,...guidedStep(s)});
    }
    assert.equal(floodPush(s,s.heroX,s.heroZ),null);
    assert.equal(s.playerHp,s.maxHp);
    assert.equal(s.qi,100);
    s.bossStage='recover';
    assert.notEqual(primaryAction(s),'ultimate');
    step(s);
    assert.equal(primaryAction(s),'ultimate');
    assert.ok(step(s,{ultimate:true}).some(e=>e.kind==='ultimate'));
});

test('第一桨起势即亮格挡，持键到触桨普通挡住；同场后续横扫才提示临刃点按',()=>{
    const s=ring();s.bossReady=0;
    const tell=step(s);
    assert.ok(tell.some(e=>e.kind==='telegraph'&&e.move==='pole-sweep'));
    assert.equal(s.bossActionFrame,1);
    assert.equal(primaryAction(s),'guard');
    const resumed=fresh();assert.ok(restore(snapshot(s),resumed));
    let blocked=false,contact=0;
    for(let f=0;f<windupFor('pole-sweep');f++){
        assert.equal(primaryAction(resumed),'guard');
        const events=step(resumed,{guard:true});
        contact+=events.filter(e=>e.kind==='bossStrike').length;
        blocked ||= events.some(e=>e.kind==='block');
        assert.ok(!events.some(e=>e.kind==='parry'));
    }
    assert.equal(contact,1);assert.ok(blocked);assert.equal(resumed.playerHp,resumed.maxHp);
    resumed.firstSweepLesson=false;resumed.bossStage='windup';resumed.bossActionFrame=1;
    assert.equal(primaryAction(resumed),'guard');
    assert.equal(guardCue(resumed),'guard');
});

test('白茭埠横扫前仅余5体力，亮摇杆退出扇面，强行持防会失足掉7生命',()=>{
    const s=ring();
    Object.assign(s,{bossStage:'windup',bossMoveId:'pole-sweep',bossActionFrame:1,
        bossAimZ:-1,firstSweepLesson:true,stamina:5,lastSpendFrame:s.frame});
    assert.equal(guardCue(s),undefined);
    assert.equal(primaryAction(s),'stick');
    const retreat=guidedStep(s);
    assert.ok(retreat.z<-.99);
    const held=structuredClone(s);
    let stumbled=false;
    for(let tick=0;tick<windupFor('pole-sweep');tick++){
        const events=step(held,{guard:true});
        stumbled ||= events.some(e=>e.kind==='stumble');
        const action=primaryAction(s);
        step(s,action==='stick'?guidedStep(s):{guard:action==='guard'});
    }
    assert.ok(stumbled);
    assert.equal(held.maxHp-held.playerHp,7);
    assert.equal(s.maxHp-s.playerHp,0);
});

test('横扫接触前只算已回的持防体力，临界14点能挡，差0.01点让开',()=>{
    for(const stamina of [12,12.01,11.99]){
        const s=ring(), ticks=11;
        Object.assign(s,{bossStage:'windup',bossMoveId:'pole-sweep',bossAimZ:-1,
            bossActionFrame:windupFor('pole-sweep')-ticks+1,stamina});
        assert.equal(primaryAction(s),stamina>=12?'guard':'stick');
        let blocked=false;
        for(let i=0;i<ticks;i++)blocked ||= step(s,{guard:true}).some(e=>e.kind==='block');
        assert.equal(blocked,stamina>=12);
    }
});

test('体力不足时仅在新起防距接触0至7帧能弹反，已按住或收防未毕则退出扇面',()=>{
    for(const ticks of [1,8,9]){
        const s=ring();
        Object.assign(s,{bossStage:'windup',bossMoveId:'pole-sweep',bossAimZ:-1,
            bossActionFrame:windupFor('pole-sweep')-ticks+1,stamina:5,lastSpendFrame:s.frame});
        assert.equal(primaryAction(s),ticks<=8?'guard':'stick');
        assert.equal(guardCue(s),ticks<=8?'parry':undefined);
        const held=structuredClone(s);
        Object.assign(held,{guardHeld:true,defenseMode:'guard',parryPressedFrame:-1});
        assert.equal(primaryAction(held),'stick');
        const cooldown=structuredClone(s);
        cooldown.guardReady=cooldown.frame+2;
        assert.equal(primaryAction(cooldown),'stick');
        if(ticks<=8){
            s.guardReady=s.frame+1;
            assert.equal(guardCue(s),'parry');
            let parried=false;
            for(let i=0;i<ticks;i++){
                if(i)assert.equal(guardCue(s),'parrying');
                const events=step(s,{guard:primaryAction(s)==='guard'});
                parried ||= events.some(e=>e.kind==='parry');
            }
            assert.equal(parried,true);
        }
    }
});

test('远处先近身，体力或冷却不足不教闪步，刀路进行中不催出剑',()=>{
    const s=fresh();
    assert.equal(primaryAction(s),'stick');
    s.heroZ=s.bossZ+2;
    assert.equal(primaryAction(s),'light');
    s.stamina=7;assert.equal(primaryAction(s),undefined);
    s.comboNode='H';assert.equal(primaryAction(s),undefined);
    s.comboNode='idle';s.bossMoveId='pole-thrust';s.bossStage='windup';
    s.bossAimX=0;s.bossAimZ=1;
    s.bossActionFrame=windupFor(s.bossMoveId)-7;
    s.stamina=17;assert.equal(primaryAction(s),'stick');
    s.stamina=18;s.dodgeReady=20;assert.equal(primaryAction(s),'stick');
    s.dodgeReady=0;assert.equal(primaryAction(s),'dodge');
    s.bossMoveId='pole-charge';s.bossActionFrame=windupFor(s.bossMoveId)-5;
    s.guardReady=12;assert.equal(primaryAction(s),'stick');
});
test('正常速度跟随第一次亮键：等三拍后弹反，迎突刺时沿垂直于水线的箭头侧闪',()=>{
    for(const move of ['pole-charge','pole-thrust']){
        const s=ring();s.bossStage='windup';s.bossMoveId=move;s.bossActionFrame=1;
        s.bossAimX=0;s.bossAimZ=-1;
        const guard=move==='pole-charge';
        const defense=guard?'guard':'dodge';
        if(guard)assert.equal(guardCue(s),'guard');
        else assert.notEqual(primaryAction(s),defense);
        let acted=false,contact=false;
        const end=windupFor(move);
        for(let t=0;t<end+8;t++){
            const cue=primaryAction(s);
            const press=!acted && cue===defense && (!guard||guardCue(s)==='parry');
            const dir=guidedStep(s);
            if(press){
                assert.ok(end-s.bossActionFrame+1<=(guard?8:9));
                if(!guard)assert.ok(Math.abs(dir.x*s.bossAimX+dir.z*s.bossAimZ)<1e-7);
                acted=true;
            }
            const events=step(s,guard?{guard:acted}:{dodge:press,...(press?dir:{})});
            if(events.some(e=>e.kind===(guard?'parry':'bossStrike')))contact=true;
        }
        assert.ok(acted && contact,move);
        assert.equal(s.playerHp,s.maxHp);
        if(!guard)assert.ok(Math.abs(s.heroX)>0.35);
    }
});

test('收势时按下一剑的实际射程指路，量岸加长的重剑能从侧面够到守关者',()=>{
    const s=ring();
    Object.assign(s,{bossStage:'recover',bossMoveId:'pole-thrust',bossX:3.2,bossZ:0,
        heroX:0,heroZ:0,lastNode:'L1',chainUntil:s.frame+15});
    assert.equal(primaryAction(s),'stick');
    assert.deepEqual(guidedStep(s),{x:1,z:0});
    s.learnedForms=['measure'];
    assert.equal(primaryAction(s),'heavy');
    s.stamina=1;assert.equal(primaryAction(s),'stick');
    s.bossX=1.9;s.stamina=100;assert.equal(primaryAction(s),'light');
});

test('贴身1.2米跟随双点渡的摇杆和亮键，留闪避第二点，收势中轻击命中',()=>{
    const s=ring();
    s.bossZ=1.2;s.bossPhase=2;s.bossHp=90;s.openingSweep=false;
    s.bossMoveId='pole-double';s.bossStage='windup';s.bossActionFrame=1;
    s.bossAimZ=-1;
    const taps:number[]=[],dodges:number[]=[];
    let recoveryHit=false;
    for(let frame=2;frame<102;frame++){
        const cue=primaryAction(s),beat=s.signatureBeat;
        const move=cue==='stick'||cue==='dodge'?guidedStep(s):{};
        const recovering=s.bossStage==='recover';
        const events=step(s,{...move,dodge:cue==='dodge',light:cue==='light'});
        if(events.some(e=>e.kind==='bossStrike'))taps.push(frame);
        if(events.some(e=>e.kind==='dodge'))dodges.push(beat);
        if(recovering&&events.some(e=>e.kind==='hit')){recoveryHit=true;break;}
    }
    assert.deepEqual(taps,[38,60]);
    assert.equal(s.playerHp,s.maxHp);
    assert.deepEqual(dodges,[1],'唯一一次闪步留给第二点');
    assert.ok(recoveryHit,'能在第二点收势中还击');
});

test('未操作时按当前横屏尺寸或触控能力给出提示', () => {
    assert.equal(guideDevice(undefined, false, 1280, 720), 'keyboard');
    assert.equal(guideDevice(undefined, false, 844, 390), 'touch');
    assert.equal(guideDevice(undefined, true, 1280, 720), 'touch');
});

test('实际输入优先于屏幕尺寸和指针能力', () => {
    for (const device of ['keyboard', 'gamepad', 'touch'] as const) {
        assert.equal(guideDevice(device, true, 844, 390), device);
        assert.equal(guideDevice(device, false, 1280, 720), device);
    }
});
