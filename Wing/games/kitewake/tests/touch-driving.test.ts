import test from 'node:test';
import assert from 'node:assert/strict';
import {DrivingSource,manualSteer,thumbSteer,thumbTrim} from '../src/touch-driving.ts';
import {data} from './content.ts';
import {buildCourse,sampleCourse} from '../src/course.ts';
import {driftStep} from '../src/race-features.ts';
import {createRace} from '../src/state.ts';

test('回拖 37 单位仍能入漂，靠边纠偏保留已得一级，松手只兑现一次',()=>{
  const course=buildCourse(data.tracks[0]),car=createRace(data).cars[0],r=data.raceRules[0];
  const raw=thumbSteer(-1,37),dt=r.fixedStepS;
  Object.assign(car,{stationM:24,offsetM:-1.2,speedMps:18,yaw:sampleCourse(course,24).yaw});
  const turn=manualSteer(car,course,raw,true,r.driftSteer);
  assert.ok(turn<=-r.driftSteer);
  assert.ok(Math.abs(manualSteer(car,course,-.19,true,r.driftSteer))<r.driftSteer);
  for(let i=0;i<57;i++)driftStep(car,data,true,turn,dt);
  const earned=car.feature.chargeS;
  assert.equal(car.feature.driftTier,1);
  car.offsetM=-4.1;car.yaw-=.27;
  const corrected=manualSteer(car,course,raw,true,r.driftSteer);
  assert.ok(corrected>0);
  const trim=thumbTrim(raw,corrected,car.feature.driftSide,r.driftSteer);
  assert.equal(trim,true);
  for(let i=0;i<17;i++)driftStep(car,data,true,corrected,dt,false,trim);
  assert.equal(car.feature.chargeS,earned);
  driftStep(car,data,false,0,dt);driftStep(car,data,false,0,dt);
  assert.equal(car.feature.lastTier,1);assert.equal(car.feature.driftReleased,1);
  assert.ok(car.feature.driftBoostS>0);
});

test('纠偏不能凭空攒火，主动反向、超时、离地、打转和低速清空',()=>{
  const r=data.raceRules[0];
  for(const reason of ['partial','reverse','timeout','air','spin','slow']){
    const car=createRace(data).cars[0];car.speedMps=18;
    driftStep(car,data,true,-.3,reason==='partial'?.5:.95);
    if(reason==='air')car.wheels.forEach(w=>w.grounded=false);
    if(reason==='slow')car.speedMps=11;
    const raw=reason==='reverse'?.4:-.4;
    const trim=thumbTrim(raw,.4,car.feature.driftSide,r.driftSteer);
    driftStep(car,data,true,.4,reason==='timeout'?.56:.21,reason==='spin',trim);
    car.speedMps=18;car.wheels.forEach(w=>w.grounded=true);
    driftStep(car,data,false,0,r.fixedStepS);
    assert.equal(car.feature.driftReleased,0,reason);
  }
});

test('手机配对闲置手柄仍自动起步，刹车松开后再加速',()=>{
  const source=new DrivingSource();
  source.samplePad(true,false,false);
  assert.equal(source.touchLayout(true),true);
  assert.equal(source.throttle(true,true,0,0),1);
  source.touchDown();
  assert.equal(source.throttle(true,true,0,1),0);
  source.samplePad(true,false,false);
  assert.equal(source.throttle(true,true,0,0),1);
  assert.equal(source.throttle(true,false,0,0),0);
});

test('实际操作手柄接管油门；再触屏时仍按屏上模式驾驶',()=>{
  const source=new DrivingSource();
  source.samplePad(true,true,false);
  assert.equal(source.touchLayout(true),false);
  assert.equal(source.throttle(true,true,.4,0),.4);
  source.touchDown();
  source.samplePad(true,true,true);
  assert.equal(source.touchLayout(true),true);
  assert.equal(source.throttle(true,true,0,0),1);
  source.samplePad(false,false,false);
  assert.equal(source.touchLayout(false),false);
});

test('键盘松开方向后自动回正不变成反向起漂，松开空格才能兑现',()=>{
  const course=buildCourse(data.tracks[0]),car=createRace(data).cars[0],r=data.raceRules[0];
  Object.assign(car,{stationM:54,offsetM:-1,speedMps:18,yaw:sampleCourse(course,54).yaw-.32});
  driftStep(car,data,true,-.3,.65);
  const straight=manualSteer(car,course,0,true,r.driftSteer);
  assert.ok(straight>r.driftSteer);
  const trim=thumbTrim(0,straight,car.feature.driftSide,r.driftSteer);
  for(let i=0;i<20;i++)driftStep(car,data,true,straight,r.fixedStepS,false,trim);
  assert.equal(car.feature.driftSide,-1);
  assert.equal(car.feature.chargeS,.65);
  assert.equal(car.feature.driftReleased,0);
  driftStep(car,data,false,straight,r.fixedStepS);
  assert.equal(car.feature.lastTier,1);
  assert.equal(car.feature.driftReleased,1);
});
