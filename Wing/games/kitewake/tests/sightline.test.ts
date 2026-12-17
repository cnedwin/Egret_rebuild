import test from 'node:test';
import assert from 'node:assert/strict';
import {chaseAimHeight,framePair,obscures,packClearance,rearPressure,blocksChase,followsKart,selectRaceOutput,underKart} from '../src/sightline.ts';

test('十米内六车并行时镜头完全抬升，单车靠近时来袭预警增加俯视幅度',()=>{
  const player={x:0,y:0,z:0};
  const rivals=[[-.32,-2.7],[2.7,-.25],[-2.6,2.2],[-1.2,5],[1.45,5.8]].map(([x,z])=>({x,y:0,z}));
  assert.equal(packClearance(player,rivals,false),1);
  assert.ok(packClearance(player,rivals.slice(0,1),true)>packClearance(player,rivals.slice(0,1),false));
  assert.equal(packClearance(player,[{x:0,y:4,z:0},{x:0,y:0,z:11}],true),0);
});

test('侧向净空探点随对手车身转动，已占用的路面不触发让视',()=>{
  const car={x:2,z:4,yaw:0};
  assert.equal(underKart(2,5.6,car),true);
  assert.equal(underKart(3.5,4,car),false);
  car.yaw=Math.PI/2;
  assert.equal(underKart(2,5.6,car),false);
  assert.equal(underKart(3.5,4,car),true);
});

test('树冠进入追车镜头至座舱的视线时让开，退出视线后可恢复',()=>{
  const eye={x:0,y:3,z:-7},driver={x:0,y:1.4,z:0};
  const crown={x:0,y:1,z:-4,radius:2,height:3};
  assert.ok(obscures(eye,driver,crown));
  assert.ok(obscures(eye,driver,{...crown,z:-7}));
  assert.equal(obscures(eye,driver,{...crown,x:8}),false);
  assert.equal(obscures(eye,driver,{...crown,y:6}),false);
  assert.equal(obscures(eye,driver,{...crown,z:5}),false);
});
test('飞跃取景平分近处鸢翼和远处栈头的视角',()=>{
  const eye={x:0,y:0,z:0},kite={x:3,y:2,z:8},deck={x:-8,y:-4,z:28};
  const aim=framePair(eye,kite,deck);
  const cos=(p:typeof kite)=>(aim.x*p.x+aim.y*p.y+aim.z*p.z)/(Math.hypot(aim.x,aim.y,aim.z)*Math.hypot(p.x,p.y,p.z));
  assert.ok(Math.abs(cos(kite)-cos(deck))<1e-8);
  assert.ok(cos(kite)>Math.cos(30*Math.PI/180));
});

test('拥挤起跑时车尾留在屏幕内，宽视角下不改变原取景',()=>{
  const eye=7.7, rearRange=6, aimRange=10, target=1.02;
  const y=chaseAimHeight(eye, 0, rearRange, aimRange, target, 42);
  const pitch=Math.atan2(y-eye,aimRange);
  const rear=(1+Math.tan(pitch-Math.atan2(-eye,rearRange))/Math.tan(21*Math.PI/180))/2;
  assert.ok(rear<=.85 && rear>.82);
  assert.equal(chaseAimHeight(eye,0,rearRange,aimRange,target,75),target);
  assert.equal(chaseAimHeight(eye,0,rearRange,aimRange,y,42),y);
});

test('追车镜头只为同层后车让位，随转弯转动，不叠加升高',()=>{
  const hero={x:0,y:0,z:0};
  const rear={x:0,y:0,z:-3.5};
  const lift=(rivals:typeof hero[],angle=0)=>rearPressure(hero,rivals,angle,5.1);
  assert.equal(lift([rear]),1);
  assert.equal(lift([rear,rear]),1);
  assert.equal(lift([{...rear,x:2.4}])>0,true);
  assert.equal(lift([{...rear,x:2.4}])<1,true);
  assert.equal(lift([rear],Math.PI/2),0);
  assert.equal(lift([{x:3.5,y:0,z:0}],Math.PI/2),1);
  assert.equal(lift([{...rear,z:3.5},{...rear,y:3},{...rear,x:3.5},{...rear,z:-9}]),0);
});

test('后车贴近视线边缘时不闪烁，并排、超越或换层后清除旧权重',()=>{
  const leader={x:0,y:0,z:0},behind={x:0,y:0,z:-3};
  const weights=new Float32Array(2);
  rearPressure(leader,[behind,{...behind,x:2.35}],0,5,weights);
  assert.equal(blocksChase(weights[0]!,false),true);
  assert.equal(blocksChase(weights[1]!,false),false);
  assert.equal(blocksChase(weights[1]!,true),true);
  for(const pos of [{x:2,z:0},{x:0,z:3},{x:0,z:-10}]){
    rearPressure(leader,[{...behind,...pos},{...behind,y:4}],0,5,weights);
    assert.equal(blocksChase(weights[0]!,true),false);
    assert.equal(blocksChase(weights[1]!,true),false);
  }
});

test('环视同排车不整车隐藏，旋转赛道上也只过滤真正跟车的对手',()=>{
  const player={x:0,y:0,z:0,yaw:0},next={x:2.5,y:0,z:0};
  const weights=new Float32Array(1);
  rearPressure(player,[next],.78,5.1,weights);
  assert.equal(blocksChase(weights[0]!,false),true);
  assert.equal(followsKart(player,next),false);
  assert.equal(followsKart(player,{...next,x:0,z:-3}),true);
  assert.equal(followsKart({...player,yaw:Math.PI/2},next),false);
  assert.equal(followsKart({...player,yaw:-Math.PI/2},next),true);
});

test('WebGL2 低档开局只在换场时启用自动升档后的后处理，保留其他后端和既有设置',()=>{
  for(const backend of ['webgl2','webgpu']){
    let writes=0,enabled=false;
    const post={get enabled(){return enabled;},set enabled(v:boolean){enabled=v;writes++;}};
    const app={backend,quality:'low',renderer:{postProcess:post}};
    selectRaceOutput(app);
    app.quality='medium';
    assert.equal(enabled,false);
    selectRaceOutput(app);
    assert.equal(enabled,backend==='webgl2');
    app.quality='low';
    selectRaceOutput(app);
    assert.equal(enabled,false);
    assert.equal(writes,backend==='webgl2'?3:0);
    selectRaceOutput({...app,quality:'medium'});
    assert.equal(enabled,false);
  }
});
