import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { duelKey,formButtons,dodgePrompt,recoveryPrompt,ultimateInput,projectGuide,moveFromCamera } from '../src/actionBindings.ts';
import {guidedStep,primaryAction} from '../src/duelGuide.ts';
import {lockCamera} from '../src/lockCamera.ts';
import {catalog} from '../src/data.ts';
import { step } from '../src/rules.ts';
import { ring } from './fixture.ts';

test('点桩侧闪随锁敌镜头和落脚侧切换方向键，三种设备指向同一侧',()=>{
    const rows=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8')).strings.rows;
    for(const [yaw,foot,keys,arrow] of [[0,-.05,'S','↓'],[0,.05,'W','↑'],
        [-65,-.05,'D','→'],[65,-.05,'S+A','↙'],[65,.05,'W+D','↗']] as const){
        const s=ring();
        Object.assign(s,{heroX:foot,bossStage:'windup',bossMoveId:'pole-thrust',bossAimX:0,bossAimZ:-1,bossActionFrame:28});
        assert.equal(primaryAction(s),'dodge');
        const camera=lockCamera();
        camera.follow({hx:s.heroX,hz:s.heroZ,bx:s.bossX,bz:s.bossZ,height:0,yaw:yaw*Math.PI/180,
            pitch:0,title:false,gauge:false,reveal:0},1/60,.14);
        const safe=guidedStep(s),guide=projectGuide(safe,camera.bearing);
        assert.deepEqual([guide.keys,guide.arrow],[keys,arrow]);
        for(const lang of ['zh','en'] as const){
            const text=(key:string,vars:Record<string,string>={})=>rows.find((row:{id:string})=>row.id===key)[lang]
                .replace(/\{(\w+)\}/g,(_:string,k:string)=>vars[k]);
            const prompts=(['keyboard','gamepad','touch'] as const).map(device=>dodgePrompt(device,'line',0,guide,text));
            assert.deepEqual(prompts,lang==='en'?
                [keys+' + Space · Dodge sideways','Left stick '+arrow+' + B · Dodge sideways','Stick '+arrow+' + tap Dodge']:
                [keys+' + 空格 · 侧闪','左摇杆 '+arrow+' + B · 侧闪','摇杆 '+arrow+' + 点闪步']);
        }
        const right=Number(keys.includes('D'))-Number(keys.includes('A'));
        const down=Number(keys.includes('S'))-Number(keys.includes('W'));
        const move=moveFromCamera(right,down,camera.bearing);
        assert.ok(move.x*safe.x+move.z*safe.z>=Math.cos(Math.PI/8));
        const stick=moveFromCamera(Math.sin(guide.rotation*Math.PI/180),-Math.cos(guide.rotation*Math.PI/180),camera.bearing);
        assert.ok(Math.hypot(stick.x-safe.x,stick.z-safe.z)<1e-8);
        assert.ok(step(s,{...move,dodge:true}).some(e=>e.kind==='dodge'));
        for(let i=0;i<11;i++)step(s);
        assert.equal(s.playerHp,s.maxHp);
        assert.ok((s.heroX-foot)*safe.x>.8);
    }
});

test('双点渡第二点提示拍数和侧闪键，末响落环提示向外闪出',()=>{
    const rows=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8')).strings.rows;
    const t=(key:string,vars:Record<string,string>={})=>rows.find((row:{id:string})=>row.id===key).en
        .replace(/\{(\w+)\}/g,(_:string,name:string)=>vars[name]);
    const guide=projectGuide({x:0,z:-1},0);
    assert.equal(dodgePrompt('gamepad','line',2,guide,t),'Beat 2 · Left stick ↑ + B · Dodge sideways');
    assert.equal(dodgePrompt('keyboard','circle',3,guide,t),'Beat 3 · W + Space · Dodge out');
    assert.equal(dodgePrompt('touch','circle',3,guide,t),'Beat 3 · Stick ↑ + tap Dodge · Dodge out');
});

for (const source of ['U','RB','swipe'] as const) {
    test(source + ' 的99气与100气各走一次实战判定', () => {
        for (const qi of [99,100]) {
            const s=ring();
            s.qi=qi;
            const actions=step(s,ultimateInput(source,qi,100)).map(e=>e.kind);
            if (qi===100) {
                assert.deepEqual(actions,['ultimate']);
                assert.equal(s.qi,0);
                assert.equal(s.stamina,100);
            } else {
                assert.deepEqual(actions,source==='swipe'?['deny','heavy']:['deny']);
                assert.equal(s.qi,99);
                assert.equal(s.stamina,source==='swipe'?80:100);
            }
        }
    });
}

test('白茭埠三折按实际刀路及当前设备列出按法',()=>{
    const zh:Record<string,string>={duelLight:'轻击',duelHeavy:'重斩',duelGuard:'格挡',parryTitle:'完美弹反'};
    const forms=catalog.swordForms.filter(f=>f.bossId==='pole');
    for(const [device,l,h,g] of [['keyboard','J','K','L'],['gamepad','X','Y','LB'],['touch','轻击','重斩','格挡']] as const){
        const buttons=formButtons(device,key=>zh[key]);
        assert.deepEqual(forms.map(f=>buttons.sequence(f.node)),[l+' → '+l,'完美弹反 ('+g+') → '+l,l+' → '+h]);
    }
});

test('同一收势按剑路射程选轻或重，提示随键盘、手柄、触屏切换',()=>{
    const strings=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8')).strings.rows;
    const s=ring();
    Object.assign(s,{bossMoveId:'pole-sweep',bossStage:'recover',bossZ:3.2,
        lastNode:'L1',learnedForms:['measure'],chainUntil:s.frame+15});
    for(const language of ['zh','en'] as const){
        const t=(key:string,vars:Record<string,string>={})=>{
            const line=strings.find((row:{id:string})=>row.id===key)[language] as string;
            return line.replace(/\{(\w+)\}/g,(_,field)=>vars[field]);
        };
        for(const distance of [1.9,3.2]){
            s.bossZ=distance;
            const action=primaryAction(s);
            assert.ok(action==='light'||action==='heavy');
            const prompts=(['keyboard','gamepad','touch'] as const).map(d=>recoveryPrompt(d,action,false,t));
            const expected=language==='en'?
                (distance<2?['Press J for Light','Press X for Light','Tap Light']:['Press K for Heavy','Press Y for Heavy','Tap Heavy']):
                (distance<2?['按 J 轻击','按 X 轻击','点按轻击']:['按 K 重斩','按 Y 重斩','点按重斩']);
            assert.deepEqual(prompts,expected);
        }
    }
});

test('combat legends follow the device and name the separate ultimate binding', () => {
    const actions = ['light', 'heavy', 'guard', 'dodge', 'ultimate'] as const;
    assert.deepEqual(actions.map(action => duelKey('keyboard', action)), ['J', 'K', 'L', 'Space', 'U']);
    assert.deepEqual(actions.map(action => duelKey('gamepad', action)), ['X', 'Y', 'LB', 'B', 'RB']);
    assert.ok(actions.every(action => duelKey('touch', action) === ''));
});
