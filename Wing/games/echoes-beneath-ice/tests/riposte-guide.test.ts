import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, openingSword, loadData } from '../src/data.ts';
import { projectGuide, ripostePrompt } from '../src/actionBindings.ts';
import { riposteNotes } from '../src/audio.ts';
import { guidedStep, primaryAction, riposteCue } from '../src/duelGuide.ts';
import { step } from '../src/rules.ts';
import { fresh, snapshot } from '../src/state.ts';
import { frames, incoming, ring } from './fixture.ts';

function parry(distance:number) {
    const s=ring();
    s.bossZ=distance;
    incoming(s);
    assert.ok(step(s,{guard:true}).some(e=>e.kind==='parry'));
    return s;
}

test('首桨接触前松开会撤防，保持到命中才能弹反',()=>{
    for (const guard of [false,true]) {
        const s=ring();
        step(s,{guard:true});
        incoming(s);
        const events=step(s,{guard});
        assert.equal(events.some(event=>event.kind==='parry'),guard);
        assert.equal(s.perfectParries,guard?1:0);
    }
});

test('第一桨：站定回剑挥空，沿提示踏入剑距才亮轻击，按住或松开格挡都打出13',()=>{
    const s=parry(2.8);
    const cue=riposteCue(s);
    assert.equal(cue?.kind,'step');
    assert.ok(Math.abs(cue!.gap-.7)<1e-8);
    assert.equal(primaryAction(s),'stick');
    const early=snapshot(s);
    step(early,{light:true});
    frames(early,12);
    assert.equal(early.bossHp,200);
    for(const guard of [false,true]){
        const copy=snapshot(s);
        while(copy.frame<copy.riposteUntil && primaryAction(copy)==='stick')
            step(copy,{...guidedStep(copy),guard});
        assert.equal(riposteCue(copy)?.kind,'ready');
        assert.equal(primaryAction(copy),'light');
        assert.ok(step(copy,{light:true,guard}).some(e=>e.kind==='riposte'));
        assert.equal(riposteCue(copy),undefined);
        frames(copy,12,{guard});
        assert.equal(copy.bossHp,187);
    }
});

test('提示与同帧轻击的真实有效段一致，覆盖滑行、借檐、临界射程，预判不改存档',()=>{
    const m=openingSword('light');
    for(const [distance,velocity,advance,ready] of [
        [m.range,0,false,true],[m.range+.0001,0,false,false],
        [m.range+.25,4.6,false,true],[m.range-.1,-4.6,false,false],
        [m.range+.44,0,true,true],[m.range+.46,0,true,false]
    ] as const){
        const s=parry(distance);
        s.heroVz=velocity;
        if(advance)s.learnedForms=['eaves'];
        const before=snapshot(s);
        assert.equal(riposteCue(s)?.kind,ready?'ready':'step');
        assert.equal(primaryAction(s),ready?'light':'stick');
        assert.deepEqual(s,before);
        step(s,{guard:true,light:true});
        frames(s,m.windup+m.active-1);
        assert.equal(s.bossHp<s.maxBossHp,ready);
    }
});

test('末帧仍可回剑，过期、调息、破势、浪区与出招中不亮回剑',()=>{
    const s=parry(1.6);
    frames(s,s.riposteUntil-s.frame-1,{guard:true});
    assert.equal(riposteCue(s)?.kind,'ready');
    step(s,{guard:true});
    assert.equal(riposteCue(s),undefined);
    assert.notEqual(primaryAction(s),'light');
    const tired=parry(1.6);
    tired.stamina=openingSword('light').cost-.01;
    assert.equal(riposteCue(tired)?.kind,'rest');
    assert.equal(primaryAction(tired),undefined);
    tired.stamina=openingSword('light').cost;
    assert.equal(riposteCue(tired)?.kind,'ready');
    tired.bossStage='broken';
    assert.equal(riposteCue(tired),undefined);
    assert.equal(primaryAction(tired),'heavy');
    const bell=fresh(17,'bell');
    Object.assign(bell,{bossStage:'parried',bossPhase:2,heroX:0,heroZ:1.5,bossX:0,bossZ:0,
        floodStage:'warning',floodIndex:0,activeFloodZone:'bell-spine',
        riposteUntil:catalog.duelRules[0].riposteWindow,riposteBonusDamage:4});
    assert.equal(riposteCue(bell),undefined);
    assert.equal(primaryAction(bell),'stick');
    const busy=parry(1.6);
    step(busy,{heavy:true});
    assert.equal(riposteCue(busy),undefined);
});

test('调整轻击距离、扇角与有效段后，提示跟随实战，不固定为第一帧剑距',()=>{
    const first=openingSword('light');
    function retune(arc:number){
        loadData({table:(id,rows)=>id==='playerMoves'?rows.map(row=>
            (row as typeof first).id===first.id?{...row,range:1.65,windup:1,active:8,arc}:row):rows});
    }
    try{
        for(const arc of [85,1]){
            retune(arc);
            const s=parry(1.82);
            s.heroVz=4;s.heroVx=1;
            assert.equal(riposteCue(s)?.kind,arc===85?'ready':'step');
            step(s,{light:true});
            step(s);
            assert.equal(s.bossHp,s.maxBossHp);
            frames(s,7);
            assert.equal(s.bossHp<s.maxBossHp,arc===85);
        }
    }finally{
        loadData({table:(_id,rows)=>rows});
    }
});

test('折响延长至守关者起身后，实际命中才亮剑，下一招起势就交还防守提示',()=>{
    const s=parry(2.4);
    s.learnedForms=['echo'];
    s.riposteUntil+=catalog.swordForms.find(f=>f.id==='echo')!.value;
    frames(s,catalog.duelRules[0].parryStun);
    assert.equal(s.bossStage,'approach');
    assert.equal(riposteCue(s)?.kind,'step');
    s.bossZ=1.9;
    assert.equal(riposteCue(s)?.kind,'ready');
    incoming(s);
    assert.equal(riposteCue(s),undefined);
    assert.equal(primaryAction(s),'guard');
});

test('镜头转向后切换实际步向；中英三种设备只提示本机的按法，极小缺口不显示零米',()=>{
    const s=parry(2.8),cue=riposteCue(s)!;
    const east=projectGuide(guidedStep(s),-Math.PI/2);
    const west=projectGuide(guidedStep(s),Math.PI/2);
    for(const lang of ['zh','en'] as const){
        const t=(key:string,values:Record<string,string>={})=>catalog.strings.find(r=>r.id===key)![lang]
            .replace(/\{(\w+)\}/g,(_,name)=>values[name]);
        assert.match(ripostePrompt('keyboard',cue,east,t),/D →.*0\.7/);
        assert.match(ripostePrompt('keyboard',cue,west,t),/A ←.*0\.7/);
        assert.match(ripostePrompt('gamepad',cue,west,t),/左摇杆 ←|Left stick ←/);
        assert.match(ripostePrompt('touch',{kind:'step',gap:.002},east,t),/→.*<0\.1/);
        for(const [device,suffix] of [['keyboard',' (J)'],['gamepad',' (X)'],['touch','']] as const){
            assert.equal(ripostePrompt(device,{kind:'ready',gap:0},undefined,t),t('riposteNow')+suffix);
            assert.equal(ripostePrompt(device,{kind:'rest',gap:0},undefined,t),t('lowStamina'));
        }
    }
});

test('踏声避开触刃，远近各响一次；重复绘制、往返越线、收剑和调息不连响',()=>{
    const note=riposteNotes(),far=riposteCue(parry(2.8)),near=riposteCue(parry(1.7));
    assert.equal(note(1,'pole',far,.12),undefined);
    assert.equal(note(1,'pole',far,.08),'iceStep');
    assert.equal(note(1,'pole',far,.12),undefined);
    assert.equal(note(1,'pole',near,.01),'iceAnswer-pole');
    for(const cue of [far,near,undefined])assert.equal(note(1,'pole',cue,.1),undefined);
    assert.equal(note(2,'bell',near,.1),undefined);
    assert.equal(note(2,'bell',{kind:'rest',gap:0},.1),undefined);
    assert.equal(note(2,'bell',near,.1),'iceAnswer-bell');
});
