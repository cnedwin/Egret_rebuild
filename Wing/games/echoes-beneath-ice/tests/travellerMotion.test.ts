import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog, sword, windupFor } from '../src/data.ts';
import type { MotionCue, Pose } from '../src/rig.ts';
import { step } from '../src/rules.ts';
import { createTravellerMotion, type Stride } from '../src/travellerMotion.ts';
import { incoming, ring } from './fixture.ts';

const dt=1/catalog.duelRules[0].fps;
const focus={x:0,y:1.23,z:1.42,weight:1};
const near=(a:number,b:number,tolerance=.0001)=>assert.ok(Math.abs(a-b)<tolerance,`${a} vs ${b}`);

// Wing's game tests run without the renderer. Supply fresh mixer samples
// and measure the outsole through both joints in model space.
class Joint {
  position=[0,0,0];
  quaternion=[0,0,0,1];
  setPosition(x:number,y:number,z:number){this.position=[x,y,z];}
  setQuaternion(x:number,y:number,z:number,w:number){this.quaternion=[x,y,z,w];}
  transform([a,b,c]:number[]){
    const [x,y,z,w]=this.quaternion,[i,j,k]=this.position;
    const u=2*(y*c-z*b),v=2*(z*a-x*c),t=2*(x*b-y*a);
    return [i+a+w*u+y*t-z*v,j+b+w*v+z*u-x*t,k+c+w*t+x*v-y*u];
  }
}

function fighter(kind:'hero'|'pole'){
  const names=['root','spine','head','armL','handL','elbowR','handR','thighR','shinR','thighL','shinL','ribbon','mantle','sash'];
  const joints=Object.fromEntries(names.map(id=>[id,new Joint()]));
  const apply=createTravellerMotion(kind,new Map(Object.entries(joints)) as unknown as Parameters<typeof createTravellerMotion>[1]);
  let elapsed=0;
  function toe(side:'L'|'R'){
    const sign=side==='R'?-1:1;
    const end=joints['shin'+side].transform([sign*.031,-.47,.015+(kind==='pole'?.136:.145)*.98]);
    return joints.root.transform(joints['thigh'+side].transform(end));
  }
  return (pose:Pose,phase:number,y:number,z:number,cue:MotionCue={},delta=dt,stride?:Stride)=>{
    for(const joint of Object.values(joints))joint.setQuaternion(0,0,0,1);
    joints.root.setPosition(0,y,z);
    joints.thighR.setPosition(-.14,.03,0);
    joints.thighL.setPosition(.14,.03,0);
    joints.shinR.setPosition(-.02,-.4,.025);
    joints.shinL.setPosition(.02,-.4,.025);
    // Non-identity chest and grip rotations from the L1 contact key.
    joints.spine.setQuaternion(.105447,.151603,-.026146,.982453);
    joints.handR.setQuaternion(.42260,-.00791,-.00369,.90627);
    const chest=joints.spine.quaternion.slice(),grip=joints.handR.quaternion.slice();
    elapsed+=delta;
    apply(pose,phase,elapsed,delta,cue,0,stride);
    const rotations=Object.values(joints).map(b=>b.quaternion);
    for(const q of rotations)near(Math.hypot(...q),1,.0002);
    return {right:toe('R'),left:toe('L'),root:joints.root.position,rotations,
      chestHeld:chest.every((v,i)=>v===joints.spine.quaternion[i]),
      gripHeld:grip.every((v,i)=>v===joints.handR.quaternion[i])};
  };
}

test('回剑在首个有效帧落脚，瞄准链保留原姿态，支撑脚不随髋部滑动',()=>{
  const s=ring(),sample=fighter('hero');
  incoming(s);
  assert.ok(step(s,{guard:true}).some(e=>e.kind==='parry'));
  const bind=sample('bind',.36,.709,-.041);
  const release=sample('bind',.83,.785,.052);
  near(bind.right[2],release.right[2]);
  near(bind.left[2],release.left[2]);
  assert.ok(bind.root[1]<.709&&release.root[1]>.78);
  assert.ok(step(s,{light:true}).some(e=>e.kind==='riposte'));
  const move=sword(s.comboNode)!;
  assert.equal(move.pose,'light');
  const load=sample('light',.21,.775,-.074);
  const stride=sample('light',.315,.765,.028);
  assert.ok(load.right[1]>.01&&stride.right[1]>.03&&stride.right[2]>load.right[2]);
  for(let i=0;i<move.windup-1;i++)assert.ok(!step(s).some(e=>e.kind==='hit'));
  const hit=step(s).find(e=>e.kind==='hit');
  assert.equal(hit?.amount,move.damage+catalog.duelRules[0].riposteDamage);
  assert.equal(s.heroActionFrame,move.windup+1);
  const contact=sample('light',.42,.744,.154,{phase:.42,focus});
  const follow=sample('light',.515,.735,.165,{phase:.515,focus});
  const brake=sample('light',.72,.767,.104);
  const ready=sample('light',1,.801,0);
  for(const frame of [contact,follow]){
    assert.ok(frame.chestHeld&&frame.gripHeld);
    near(frame.right[1],0);
    near(frame.right[2],contact.right[2]);
  }
  assert.deepEqual(contact.root,[0,.744,.154]);
  assert.ok(brake.right[1]>.02&&brake.root[1]<.767);
  near(ready.right[2],release.right[2]);
  for(const frame of [load,stride,contact,follow,brake,ready]){
    near(frame.left[2],bind.left[2]);
    near(frame.left[1],0);
  }
});

test('篙衣横扫与点桩在前摇后直接接弹开，承重后退步并回稳',()=>{
  for(const sweep of [true,false]){
    const sample=fighter('pole');
    const frames=windupFor(sweep?'pole-sweep':'pole-thrust',1);
    const pose=sweep?'windSweep':'windThrust';
    const load=sample(pose,.74,.751,-.092);
    const wind=sample(pose,frames/(frames+1),.750,sweep?.086:.080);
    const catchFrame=sample('parried',.03,.740,.132);
    const hold=sample('parried',.06,.724,.136);
    const retreat=sample('parried',.18,.738,.037);
    const balance=sample('parried',.38,.801,-.072);
    const ready=sample('parried',1,.801,0);
    assert.ok(load.root[1]<.74);
    assert.ok(wind.right[2]>load.right[2]+.12);
    near(catchFrame.right[2],hold.right[2]);
    assert.ok(retreat.right[1]>.025&&retreat.right[2]<hold.right[2]);
    near(balance.right[2],ready.right[2]);
    near(ready.right[2],load.right[2]);
    for(const frame of [wind,catchFrame,hold,retreat,balance,ready]){
      near(frame.left[2],load.left[2]);
      near(frame.left[1],0);
      assert.ok(frame.right[0]<-.18&&frame.left[0]>.18);
    }
  }
});

test('冻结再采样不积累偏移，普通挡只在确认后承压，低动态不叠加反冲',()=>{
  const sample=fighter('hero');
  sample('guard',1,.768,.022,{blocked:true});
  const pressure=sample('guard',1,.768,.022,{},.055);
  assert.ok(pressure.root[1]<.76);
  for(let i=0;i<4;i++)assert.deepEqual(sample('guard',1,.768,.022,{},0),pressure);
  sample('guard',1,.768,.022,{},.1);
  sample('guard',1,.768,.022,{},.1);
  near(sample('guard',1,.768,.022).root[1],.768);
  const quiet=fighter('hero');
  quiet('guard',1,.768,.022,{blocked:true,quiet:true});
  assert.deepEqual(quiet('guard',1,.768,.022,{quiet:true},.055).root,[0,.768,.022]);
  assert.deepEqual(quiet('bind',.36,.709,-.041,{quiet:true}).root,[0,.709,-.041]);
  const stagger=sample('hit',.3,.732,-.112);
  assert.ok(stagger.root[1]<.732);
  assert.deepEqual(sample('hit',.3,.732,-.112,{},0),stagger);
});

test('行进半步中支撑脚抵消身位位移，另一脚越过冰面',()=>{
  for(const kind of ['hero','pole'] as const){
    const sample=fighter(kind);
    const length=kind==='hero'?.76:.44;
    for(const half of [0,1]){
      let mark:number|undefined;
      for(let i=1;i<10;i++){
        const t=i/10,phase=(half+t)*Math.PI;
        const frame=sample('walk',0,.746-.027*Math.cos(phase)**2,.013,{forward:4},dt,
          {phase,length,forward:1,side:0,strength:1});
        const support=half?frame.left:frame.right;
        const free=half?frame.right:frame.left;
        const at=support[2]+length*t;
        mark??=at;
        near(at,mark);
        near(support[1],0,.01);
        if(i===5)assert.ok(free[1]>.075);
      }
    }
  }
});

test('侧移换脚保留两靴间隙，移动格挡不推进冻结帧，停步后站定',()=>{
  const sample=fighter('hero');
  for(let i=0;i<32;i++){
    const phase=i*Math.PI/16;
    const frame=sample('walk',0,.73,.013,{side:4.6},dt,
      {phase,length:.76,forward:0,side:1,strength:1});
    assert.ok(frame.left[0]-frame.right[0]>.19);
  }
  let lifted=false;
  for(let i=0;i<24;i++){
    const guard=sample('guard',1,.768,.022,{forward:1.8});
    assert.deepEqual(sample('guard',1,.768,.022,{forward:1.8},0),guard);
    lifted ||= Math.max(guard.right[1],guard.left[1])>.03;
  }
  assert.ok(lifted);
  for(let i=0;i<10;i++)sample('guard',1,.768,.022);
  const stopped=sample('guard',1,.768,.022);
  const rest=sample('idle',0,.801,0);
  near(stopped.right[2],rest.right[2]);
  near(stopped.left[2],rest.left[2]);
});
