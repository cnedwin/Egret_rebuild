import { atShore } from './fixture.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, snapshot, restore } from '../src/state.ts';
import { step } from '../src/rules.ts';
import { guidedStep,primaryAction } from '../src/duelGuide.ts';
import { chooseForm, enterNextDuel } from '../src/campaign.ts';

function signature(boss: 'winch' | 'cup') {
    const s = atShore(17, boss);
    Object.assign(s,{bossPhase:2,bossHp:s.maxBossHp/2,bossMoveId:boss==='winch'?'winch-haul':'cup-shower',
        bossStage:'windup',bossActionFrame:1,frame:1,heroX:0,heroZ:2,bossX:0,bossZ:0,nextFloodFrame:9999});
    return s;
}

test('收空网穿过守势；横移出网后螯退半身，第79帧沿原方向扫，身后留空',()=>{
    for(const caught of [true,false]){
        const s=signature('winch'), strikes:number[]=[];
        while(s.frame<84){
            if(!caught && s.frame===40)s.heroX=1.55;
            if(!caught && s.frame===52){s.heroX=0;s.heroZ=-2;}
            const events=step(s,{guard:caught});
            if(events.some(e=>e.kind==='bossStrike'))strikes.push(s.frame);
        }
        assert.deepEqual(strikes,caught?[48]:[48,79]);
        assert.equal(s.playerHp,caught?86:110);
        if(!caught){assert.ok(s.bossZ<-.5);assert.ok(s.bossAimZ>.99);}
    }
});

test('倒盏雨锁住第一圈后，三片沿同一条横轴依次落下；圈间静冰可站，读档不重投',()=>{
    const s=signature('cup'), taps:unknown[]=[];
    while(s.frame<35)step(s);
    for(const x of [-2.3,0,2.3]){
        s.heroX=x;
        assert.ok(['stick','dodge'].includes(primaryAction(s)!));
        assert.ok(Math.hypot(guidedStep(s).x,guidedStep(s).z)>.99);
    }
    s.heroX=-1.15;
    while(s.frame<46){
        assert.equal(primaryAction(s),'hold');
        assert.deepEqual(guidedStep(s),{x:0,z:0});
        for(const e of step(s))if(e.kind==='bossStrike')taps.push([s.frame,e.tap]);
    }
    const resumed=fresh();
    assert.ok(restore(snapshot(s),resumed));
    while(s.frame<89){
        if(s.bossStage==='windup'||s.bossStage==='active'){
            assert.equal(primaryAction(s),'hold');
            assert.deepEqual(guidedStep(s),{x:0,z:0});
        }
        const events=step(s);
        assert.deepEqual(step(resumed),events);
        for(const e of events)if(e.kind==='bossStrike')taps.push([s.frame,e.tap]);
    }
    assert.deepEqual(taps,[[44,{x:0,z:2,beat:0}],[64,{x:-2.3,z:2,beat:1}],[84,{x:2.3,z:2,beat:2}]]);
    assert.equal(s.playerHp,110);
    assert.deepEqual(s,resumed);
});

test('普通格挡消耗中盏后即可松杆停在原圈，第64与84帧都安全',()=>{
    const s=signature('cup');
    while(s.frame<35)step(s,{guard:true});
    let blocked=false;
    while(s.frame<44)blocked=step(s,{guard:true,x:-1}).some(e=>e.kind==='block')||blocked;
    assert.ok(blocked && s.bossHit);
    while(s.frame<87){
        assert.equal(primaryAction(s),'hold');
        assert.deepEqual(guidedStep(s),{x:0,z:0});
        step(s);
    }
    assert.equal(s.playerHp,s.maxHp);
});

test('以全速跑向两侧窄缝，在脚心尚未出中圈时收到松杆提示，滑停后避过三盏',()=>{
    for(const side of [-1,1]){
        const s=signature('cup');
        while(s.frame<35)step(s);
        Object.assign(s,{heroX:side*.42,heroVx:side*4.6,dodgeReady:200});
        let released=false;
        while(s.frame<87){
            const cue=primaryAction(s);
            if(cue==='hold'&&!released){
                assert.ok(s.frame<44 && Math.abs(s.heroX)<1 && Math.abs(s.heroVx)>4);
                released=true;
            }
            if(released)assert.equal(cue,'hold');
            step(s,released?{}:guidedStep(s));
        }
        assert.ok(released && Math.abs(s.heroX)>1 && Math.abs(s.heroX)<1.3);
        assert.equal(s.heroVx,0);
        assert.equal(s.playerHp,s.maxHp);
    }
});

test('同在左缝中央，已站稳能松杆，向左疾行则须回身避开未落的左盏',()=>{
    const s=signature('cup');
    while(s.frame<44)step(s,{guard:true});
    s.heroX=-1.15;
    assert.equal(primaryAction(s),'hold');
    s.heroVx=-4.6;
    assert.equal(primaryAction(s),'stick');
    assert.ok(guidedStep(s).x>.99);
    while(s.frame<87){
        const cue=primaryAction(s);
        step(s,cue==='stick'||cue==='dodge'?{...guidedStep(s),dodge:cue==='dodge'}:{});
    }
    assert.equal(s.playerHp,s.maxHp);
});

test('盏庭从首圈追到脚下开始依次跟随走位、闪步或站定指引，三次落盏均能避开',()=>{
    const s=signature('cup'),contacts:number[]=[];
    while(s.frame<88){
        const action=primaryAction(s);
        const moving=action==='stick'||action==='dodge';
        const events=step(s,moving?{...guidedStep(s),dodge:action==='dodge'}:{});
        if(events.some(e=>e.kind==='bossStrike'))contacts.push(s.frame);
    }
    assert.deepEqual(contacts,[44,64,84]);
    assert.equal(s.playerHp,s.maxHp);
});

test('在沉缆洲胜后领谱，读档进入盏庭，解扣和牵梢只在对应剑命中时生效',()=>{
    for(const form of ['knot','tow']){
        const s=fresh();
        for(const choice of ['pith','measure',form]){
            s.bossPhase=2;s.bossHp=0;step(s);
            assert.ok(chooseForm(s,choice));
            const saved=snapshot(s);
            assert.ok(restore(saved,s)&&enterNextDuel(s));
        }
        assert.equal(s.bossId,'cup');
        Object.assign(s,{heroZ:0,bossZ:1.6,bossReady:9999,stamina:50,lastSpendFrame:0,swordYaw:0});
        if(form==='knot'){
            s.comboNode='LLH';s.heroActionFrame=16;
            assert.deepEqual(step(s).find(e=>e.kind==='hit')?.formGain,{id:'knot',amount:6});
            assert.ok(!step(s).some(e=>e.formGain));
            assert.equal(s.stamina,56);
        }else{
            Object.assign(s,{bossMoveId:'cup-sweep',bossStage:'windup',bossActionFrame:36,bossAimZ:-1});
            step(s,{guard:true});step(s,{light:true});
            for(let i=0;i<6;i++)step(s);
            assert.deepEqual(step(s).find(e=>e.kind==='hit')?.formGain,{id:'tow',amount:8});
            assert.equal(s.bossPosture,43);
            assert.equal(s.bossHp,283);
        }
    }
});

test('中盏触冰前一帧起防，截断后两盏；继续按格出轻剑只领一次回剑',()=>{
    const s=signature('cup');
    while(s.frame<42)step(s);
    step(s,{guard:true});
    assert.ok(step(s,{guard:true}).some(e=>e.kind==='parry'));
    assert.equal(s.riposteBonusDamage,4);
    assert.ok(step(s,{guard:true,light:true}).some(e=>e.kind==='riposte'));
    assert.equal(s.riposteBonusDamage,0);
    while(s.frame<86)assert.ok(!step(s).some(e=>e.move==='cup-shower' && e.kind==='bossStrike'));
});
