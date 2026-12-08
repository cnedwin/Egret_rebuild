import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './content.ts';
import {buildCourse,sampleCourse} from '../src/course.ts';
import {crossGate,stepRace} from '../src/rules.ts';
import {featuresFor,sampleLake} from '../src/course-features.ts';
import {createRace,restoreRace,serializeRace} from '../src/state.ts';
import {airborneStep,predictLakeLanding,updateCourseTriggers,type LakeLanding} from '../src/race-features.ts';
import {ensureItems} from '../src/items.ts';

test('第一辆车合法进入第三圈才升湖台，后车跨线和中途续赛均不会再升一次',()=>{
  const race=createRace(data),course=buildCourse(data.tracks[0]),dt=1/60;
  function cross(index:number,lap:number){
    const car=race.cars[index],finish=(lap+1)*course.lengthM;
    const before={...sampleCourse(course,finish-.1),stationM:finish-.1};
    Object.assign(car,sampleCourse(course,finish+.1),{stationM:finish+.1,completedLaps:lap,nextGate:7});
    crossGate(race,car,course,before,dt);
  }
  cross(0,0);assert.equal(race.rampRaisedAtS,undefined);
  race.elapsedS=39;cross(3,1);
  const raised=race.rampRaisedAtS;
  assert.ok(raised>=39 && raised<=39+dt);
  race.elapsedS=44;cross(0,1);
  assert.equal(race.rampRaisedAtS,raised);
  assert.equal(restoreRace(serializeRace(race),data)!.rampRaisedAtS,raised);
});

test('第二次离台从零量起，逐步累加水平轨迹，接岸封存，续赛仍保留该次航程',()=>{
  const race=createRace(data),car=race.cars[0],course=buildCourse(data.tracks[0]);
  const lip=course.lengthM*2+featuresFor(course).ramp;
  Object.assign(car,sampleLake(course,lip-.01),{completedLaps:2,stationM:lip+.01,speedMps:22,offsetM:0});
  Object.assign(car.feature,{lake:true,lastLakeLap:2,lastLaunchLap:0,landingCount:1,glideDistanceM:17});
  car.wheels.forEach(w=>w.grounded=false);
  updateCourseTriggers(race,car,course,data,lip-.01,1/60,undefined,{...car,grounded:12});
  assert.ok(car.feature.gliding);
  assert.equal(car.feature.glideDistanceM,0);
  let length=0;
  for(let i=0;i<240 && car.feature.gliding;i++){
    const {x,z}=car;
    airborneStep(car,course,data,i<40?1:-.5,1/60);
    length+=Math.hypot(car.x-x,car.z-z);
    assert.equal(car.feature.glideDistanceM,length);
  }
  assert.equal(car.feature.landingCount,2);
  assert.ok(length>20);
  updateCourseTriggers(race,car,course,data,car.stationM,1/60);
  assert.equal(restoreRace(serializeRace(race),data)!.cars[0].feature.glideDistanceM,length);
});

test('湖台坡脚只在给油时补速，刹过坡脚保留实速，一轮仍压坡唇不能展翼',()=>{
  const course=buildCourse(data.tracks[0]),lip=2*course.lengthM+featuresFor(course).ramp;
  for(const [speed,finalMask,expected] of [[11.99,0,false],[12,0,true],[14,0,true],[22,1,false]] as const){
    const race=createRace(data),car=race.cars[0];
    Object.assign(car,{completedLaps:2,stationM:lip-12.99,speedMps:8});
    updateCourseTriggers(race,car,course,data,lip-13.01,1/60,{throttle:1,brake:1});
    assert.equal(car.speedMps,8);
    car.stationM=lip-.5;
    updateCourseTriggers(race,car,course,data,lip-.8,1/60,{throttle:0,brake:1});
    car.stationM=lip+.1;car.speedMps=speed;
    car.wheels.forEach((wheel,i)=>{wheel.grounded=!!(finalMask&(1<<i));});
    updateCourseTriggers(race,car,course,data,lip-.1,1/60,{throttle:0,brake:1},{...car,grounded:1});
    assert.equal(car.feature.gliding,expected);
    if(expected)assert.equal(car.feature.launchSpeed,speed);
    else if(!finalMask){
      car.stationM+=1;car.speedMps=20;
      updateCourseTriggers(race,car,course,data,car.stationM-.3,1/60,{throttle:1,brake:0},{...car,grounded:0});
      assert.equal(car.feature.gliding,false);
    }
  }
});

test('七米栈边只压到一侧的两轮；单轮探到木板时继续计程，第二轮接地才封存',()=>{
  const course=buildCourse(data.tracks[0]),s=2*course.lengthM+featuresFor(course).landingStart+5;
  function atPier(offset:number){
    const car=createRace(data).cars[0],deck=sampleLake(course,s,offset);
    Object.assign(car,deck,{stationM:s,offsetM:offset,speedMps:18});
    Object.assign(car.feature,{lake:true,gliding:true,launchY:deck.y+.5,launchSpeed:18,airS:1,wingOpen:1});
    car.wheels.forEach(wheel=>{wheel.grounded=false;wheel.compression=0;});
    return car;
  }
  const edge=atPier(3.18);
  airborneStep(edge,course,data,0,1/60);
  assert.equal(edge.feature.landingCount,1);
  assert.deepEqual(edge.wheels.map(w=>w.grounded),[false,true,false,true]);
  assert.ok(edge.wheels.filter(w=>!w.grounded).every(w=>w.compression===0));
  const car=atPier(0),deck=car.y;
  let casts=0;
  airborneStep(car,course,data,0,1/60,false,()=>++casts===1?deck:undefined);
  assert.equal(casts,4);assert.equal(car.feature.gliding,true);assert.equal(car.feature.landingCount,0);
  const partial=car.feature.glideDistanceM;
  airborneStep(car,course,data,0,1/60,false,()=>++casts%2===0?deck:undefined);
  assert.equal(casts,8);assert.equal(car.feature.landingCount,1);
  assert.deepEqual(car.wheels.map(w=>w.grounded),[false,true,false,true]);
  const sealed=car.feature.glideDistanceM;assert.ok(sealed>partial);
  airborneStep(car,course,data,0,1/60);
  assert.equal(car.feature.glideDistanceM,sealed);
});

test('越过坡唇不能代替车轮离地；落水或航程不足时回到最近合法门并重新走上跳台',()=>{
  const track=data.tracks[0],course=buildCourse({...track,gates:[.125,.25,.375,.5,.625,.86,.90,1]});
  const base=course.lengthM*2,layout=featuresFor(course),lip=base+layout.ramp;
  for(const shortGlide of [false,true]){
    const race=createRace(data),car=race.cars[0];
    race.phase='racing';race.countdownS=0;
    const pose=sampleLake(course,lip-.01),station=lip+.1;
    Object.assign(car,pose,{stationM:station,completedLaps:2,nextGate:5,gatesPassed:21,legalDistanceM:station,speedMps:17});
    Object.assign(car.feature,{lake:true,lastLakeLap:2,progressMarker:station});
    car.wheels.forEach(w=>w.grounded=false);
    updateCourseTriggers(race,car,course,data,lip-.2,1/60,undefined,{...car,grounded:0});
    assert.equal(car.feature.gliding,false);
    if(shortGlide){
      // A slow, already deployed kite takes an airborne item hit just off the lip.
      Object.assign(car.feature,{gliding:true,launchY:pose.y,launchSpeed:12,lastLaunchLap:2});
      car.speedMps=9.6;ensureItems(race,course,data).seats[0].pendingSpin=true;
      const forecast=predictLakeLanding(car,course,data,true);
      assert.equal(forecast?.kind,'water');
    }else car.speedMps=5;
    for(let i=0;i<360&&!car.rescues;i++)stepRace(race,course,data,{steer:0,brake:1,throttle:0},1/60);
    assert.equal(car.rescues,1);assert.equal(car.feature.gliding,false);assert.equal(car.feature.landingCount,0);
    assert.equal(car.gatesPassed,21);assert.equal(car.nextGate,5);assert.ok(car.stationM<lip);
  }
});

test('持续左打或右打时，落点按真实固定步重演到第一对承重轮；侧缘标在板面，预测不改存档',()=>{
  const course=buildCourse(data.tracks[0]),layout=featuresFor(course),base=course.lengthM*2,lip=base+layout.ramp;
  const offsets:number[]=[];
  for(const steer of [-1,1]){
    const race=createRace(data),car=race.cars[0],pose=sampleLake(course,lip-.01);
    Object.assign(car,pose,{stationM:lip+.01,offsetM:0,completedLaps:2,speedMps:22,steer});
    Object.assign(car.feature,{lake:true,gliding:true,launchY:pose.y,launchSpeed:22,lastLaunchLap:2});
    const snapshot=serializeRace(race);
    const projected=predictLakeLanding(car,course,data);
    assert.deepEqual(serializeRace(race),snapshot);
    assert.equal(projected?.kind,'deck');assert.ok(projected.stationM>=base+layout.landingStart);
    assert.ok(Math.abs(projected.offsetM)<=3.5);
    let actual:LakeLanding|undefined;
    for(let i=0;i<240&&!actual;i++)actual=airborneStep(car,course,data,steer,1/60);
    assert.deepEqual(projected,actual);
    assert.equal(car.feature.landingCount,1);assert.ok(car.wheels.filter(w=>w.grounded).length>=2);
    offsets.push(projected.offsetM);
  }
  assert.ok(offsets[1]-offsets[0]>4);
});

test('引擎悬挂采样优先于几何近似：预测只认两轮支撑，无支撑直接警示落水',()=>{
  const course=buildCourse(data.tracks[0]),start=course.lengthM*2+featuresFor(course).landingStart+2;
  const race=createRace(data),car=race.cars[0],deck=sampleLake(course,start);
  Object.assign(car,deck,{stationM:start,offsetM:0,speedMps:12});
  Object.assign(car.feature,{lake:true,gliding:true,launchY:deck.y+.5,launchSpeed:12,airS:1});
  assert.equal(predictLakeLanding(car,course,data,false,()=>undefined)?.kind,'water');
  let casts=0;
  const projected=predictLakeLanding(car,course,data,false,()=>++casts===1||casts===5||casts===6?deck.y:undefined);
  assert.equal(casts,8);assert.equal(projected?.kind,'deck');assert.equal(projected.y,deck.y);
});
