import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './content.ts';
import {buildCourse,sampleCourse} from '../src/course.ts';
import {wetSurface,tyreFootprint,featuresFor,sampleBranch,stripHalfWidth} from '../src/course-features.ts';
import {driftStep,resolvePackObstacles,updateCourseTriggers} from '../src/race-features.ts';
import {stepRace,roadGrip,coastAfterRace} from '../src/rules.ts';
import {createRace} from '../src/state.ts';
import {thumbSteer} from '../src/touch-driving.ts';
import {driveAI} from '../src/ai.ts';

const course=buildCourse(data.tracks[0]),dt=1/60;
test('左右半屏在十单位拖动门槛两侧连续，另一指按着漂移时仍能蓄火',()=>{
  for(const side of [-1,1]){
    const car=createRace(data).cars[0];car.speedMps=18;
    for(const distance of [0,9.999,10,10.001,11]){
      const turn=thumbSteer(side,-side*distance);
      assert.equal(Math.sign(turn),side);assert(Math.abs(turn-side*.78)<.015);
      driftStep(car,data,true,turn,.4);
    }
    assert.equal(car.feature.driftTier,3);
  }
});
test('直路高速交替打满方向仍不能蓄火，同向实际转弯第 111 步达到三级',()=>{
  const race=createRace(data),car=race.cars[0];race.cars=[car];race.countdownS=0;race.phase='racing';
  Object.assign(car,sampleCourse(course,0),{stationM:0,offsetM:0,speedMps:17,steer:0});
  for(let i=0;i<120;i++){
    stepRace(race,course,data,{throttle:.15,brake:0,steer:i%2?1:-1,drift:true},dt);
    assert.equal(car.feature.driftTier,0);
  }
  for(let i=0;i<110;i++)driftStep(car,data,true,.26,dt);
  assert.equal(car.feature.driftTier,2);driftStep(car,data,true,.26,dt);
  assert.equal(car.feature.driftTier,3);
  driftStep(car,data,true,0,.18);assert.equal(car.feature.driftTier,3);
  driftStep(car,data,true,-.4,dt);assert.equal(car.feature.driftTier,0);
});
test('后轮从织带侧面切入末段，只有接地的那只轮能触发一次',()=>{
  const race=createRace(data),car=race.cars[0],strip=featuresFor(course).stripStations[0],edge=stripHalfWidth(course);
  car.stationM=strip+3.1;car.offsetM=edge+.4;car.yaw=sampleCourse(course,car.stationM).yaw;
  const from={stationM:strip+2.8,offsetM:edge+1.1,yaw:car.yaw};
  car.wheels.forEach((w,i)=>w.grounded=i===0);
  updateCourseTriggers(race,car,course,data,from.stationM,dt,undefined,from);assert.equal(car.feature.stripBoostS,0);
  car.wheels[3].grounded=true;
  updateCourseTriggers(race,car,course,data,from.stationM,dt,undefined,from);assert.equal(car.feature.stripBoostS,.9);
  driftStep(car,data,false,0,.3);updateCourseTriggers(race,car,course,data,car.stationM,dt);
  assert(Math.abs(car.feature.stripBoostS-.6)<1e-9);
});
test('同一步先触障者保留 82% 速度，交换玩家与电脑的接近位置仍由早到者付代价',()=>{
  for(const earlySeat of [0,1]){
    const race=createRace(data),cars=race.cars.slice(0,2),ob=featuresFor(course).obstacles[0];
    const from=cars.map((car,i)=>{
      car.feature.branch=true;car.stationM=ob.stationM-1.25;car.offsetM=ob.offsetM+(i?.35:-.35);
      car.yaw=sampleBranch(course,car.stationM).yaw;car.speedMps=20;
      return {stationM:ob.stationM-(i===earlySeat?1.41:1.64),offsetM:car.offsetM,yaw:car.yaw};
    });
    resolvePackObstacles(race,course,data,cars,from);
    assert.deepEqual(race.brokenObstacles,[ob.id]);
    assert.equal(cars[earlySeat].speedMps,20*.82);assert.equal(cars[1-earlySeat].speedMps,20);
  }
});
test('第二道绢架两端均按整车宽度判定，斜车前角和车侧擦碰会破障，留出净空则通过',()=>{
  for(const side of [-1,1])for(const [offset,angle,strike] of [
    [1.30,0,true],[1.85,0,false],[1.92,.40,true],[2.23,.40,false]
  ] as const){
    const race=createRace(data),car=race.cars[0],ob=featuresFor(course).obstacles[1];
    const yaw=sampleBranch(course,ob.stationM).yaw+side*angle;
    car.feature.branch=true;car.speedMps=20;car.offsetM=ob.offsetM+side*offset;
    car.stationM=ob.stationM-2.5;car.yaw=yaw;
    for(let i=0;i<16;i++){
      const before={stationM:car.stationM,offsetM:car.offsetM,yaw};
      car.stationM+=20/60;
      resolvePackObstacles(race,course,data,[car],[before]);
    }
    assert.equal(race.brokenObstacles.includes(ob.id),strike,`${side}/${offset}/${angle}`);
    assert.equal(car.speedMps,strike?16.4:20);
  }
});
test('密集车列第二至第八名陆续越线，成绩锁定、蓄势归零、车身驶离条纹',()=>{
  const race=createRace(data),line=3*course.lengthM;
  race.phase='racing';race.countdownS=0;race.elapsedS=55;
  race.cars.forEach((car,i)=>{
    const s=line+1-i*2.9,off=i%2?.94:-.94;
    Object.assign(car,sampleCourse(course,s,off),{stationM:s,offsetM:off,legalDistanceM:s,speedMps:21,
      completedLaps:i?2:3,nextGate:i?7:0,gatesPassed:i?23:24,finishMs:i?null:54960,position:i+1});
    if(i){car.feature.driftHeld=true;car.feature.driftTier=2;car.feature.chargeS=1.22;}
  });
  for(let i=0;i<540&&race.phase==='racing';i++)
    stepRace(race,course,data,driveAI(race,race.cars[0],course,data),dt);
  assert.equal(race.phase,'finished');assert(race.cars.every(c=>c.finishMs!==null&&c.completedLaps===3));
  const finish=race.cars.map(c=>[c.finishMs,c.position]);
  for(let i=0;i<480;i++)coastAfterRace(race,course,data,dt);
  assert.deepEqual(race.cars.map(c=>[c.finishMs,c.position]),finish);
  for(const car of race.cars){
    assert(car.stationM>=line+19.9);assert.equal(car.feature.driftTier,0);assert.equal(car.feature.chargeS,0);
    for(const other of race.cars)if(other!==car)assert(Math.hypot(other.x-car.x,other.z-car.z)>1.45);
  }
});

test('照绢渡同速驶入近道中段，左线比右侧湿石更快收住横滑',()=>{
  function pass(lane:number){
    const race=createRace(data,3),car=race.cars[0],station=course.lengthM*.29;
    const p=sampleBranch(course,station,lane);
    Object.assign(car,{x:p.x,y:p.y,z:p.z,yaw:p.yaw,stationM:station,offsetM:lane,speedMps:18,sideSpeed:.6});
    car.feature.branch=true;race.phase='racing';race.countdownS=0;
    for(let i=0;i<6;i++)stepRace(race,course,data,{throttle:1,brake:0,steer:0},dt);
    assert.ok(car.feature.branch);
    return Math.abs(car.sideSpeed);
  }
  assert.ok(pass(-1)<pass(1));
});
test('四轮经过照绢渡湿石时依次起水，左右轮分别对应干湿抓地',()=>{
  const r=data.raceRules[0],start=course.lengthM*.25,end=course.lengthM*.33;
  function contacts(station:number,lane:number){
    return [0,1,2,3].map(i=>{
      const tyre=tyreFootprint(i,r.wheelbase,0),s=station+tyre.along,d=lane+tyre.across;
      const wet=wetSurface(course,s,d,true);
      assert.equal(roadGrip(data,course,s,d,true),wet?r.wetGrip:r.grip);
      return wet;
    });
  }
  const dry=[false,false,false,false];
  for(const lane of [-1,0,1]){
    assert.deepEqual(contacts(start-r.wheelbase,lane),dry);
    assert.deepEqual(contacts(end+r.wheelbase,lane),dry);
  }
  assert.deepEqual(contacts((start+end)/2,-1),dry);
  assert.deepEqual(contacts(start,0),[true,false,false,false]);
  assert.deepEqual(contacts((start+end)/2,0),[true,false,true,false]);
  assert.deepEqual(contacts(end,0),[false,false,true,false]);
});
