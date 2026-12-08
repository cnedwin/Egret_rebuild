import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCourse,sampleCourse} from '../src/course.ts';
import {data} from './content.ts';
import {createRace} from '../src/state.ts';
import {roadGrip,stepRace} from '../src/rules.ts';

import {wallVelocity} from '../src/race-features.ts';

const course=buildCourse(data.tracks[0]);
const dt=data.raceRules[0].fixedStepS;
const straight={throttle:1,brake:0,steer:0};
function start(){
  const race=createRace(data,11);
  race.countdownS=0;
  race.phase='racing';
  return race;
}

test('the standing start opens after 1.5 s; brake stops a rolling kart with four grounded tyres',()=>{
  const r=createRace(data), p=r.cars[0];
  // Isolate the brake from the pack's rear-end impulses.
  r.cars.slice(1).forEach(c=>c.finishMs=50000);
  for(let i=0;i<90;i++) stepRace(r,course,data,straight,dt);
  assert.equal(r.phase,'racing');assert.equal(p.speedMps,0);
  stepRace(r,course,data,straight,dt);
  assert.ok(p.speedMps>0);assert.equal(p.wheels.filter(w=>w.grounded).length,4);
  for(let i=0;i<60;i++) stepRace(r,course,data,{throttle:0,brake:1,steer:0},dt);
  assert.equal(p.speedMps,0);
});

test('road, wet brick and grass have distinct grip; wall keeps 78% tangent and reverses 28% normal',()=>{
  assert.equal(roadGrip(data,course,40,0),1.25);
  assert.equal(roadGrip(data,course,270,0),1);
  assert.equal(roadGrip(data,course,40,6),.78);
  const bounced=wallVelocity(10,5,data);
  assert.ok(Math.abs(bounced.tangent-7.8)<1e-8);
  assert.ok(Math.abs(bounced.normal+1.4)<1e-8);
});

test('grass has a quarter-second grace; a wall rebounds the kart only once for the same contact',()=>{
  const race=start(),car=race.cars[0],station=18;
  race.cars.slice(1).forEach(c=>c.finishMs=50000);
  const grass=sampleCourse(course,station,5.9);
  Object.assign(car,{x:grass.x,y:grass.y,z:grass.z,stationM:station,offsetM:5.9,speedMps:23,yaw:grass.yaw});
  const keepGrass=(c,drive,step,p)=>{
    const point=sampleCourse(course,c.stationM+step*p.speedMps,5.9);
    return {...p,x:point.x,z:point.z,y:point.y,yaw:point.yaw};
  };
  for(let i=0;i<14;i++) stepRace(race,course,data,straight,dt,keepGrass);
  assert.ok(car.speedMps>23);
  for(let i=0;i<80;i++) stepRace(race,course,data,straight,dt,keepGrass);
  assert.ok(Math.abs(car.speedMps-car.top*.62)<.01);
  const hit=(c,drive,step,p)=>{
    const point=sampleCourse(course,c.stationM+step*4,7.1);
    return {...p,x:point.x,z:point.z,y:point.y,yaw:point.yaw+.55};
  };
  for(let i=0;i<4;i++) stepRace(race,course,data,straight,dt,hit);
  assert.equal(car.wallHits,1);assert.ok(car.offsetM<7);
});

test('a rear impact pushing the leading kart over a gate counts exactly once',()=>{
  const race=start(),at=course.track.gates[0]*course.lengthM;
  race.cars.slice(2).forEach(c=>c.finishMs=50000);
  [at-.05,at-2].forEach((station,index)=>{
    const c=race.cars[index],p=sampleCourse(course,station);
    Object.assign(c,{x:p.x,y:p.y,z:p.z,yaw:p.yaw,stationM:station,offsetM:0,speedMps:index*5});
  });
  const hold={throttle:0,brake:1,steer:0};
  stepRace(race,course,data,hold,dt);
  assert.equal(race.cars[0].nextGate,1);
  assert.equal(race.cars[0].bodyHits,1);
  assert.ok(race.cars[0].speedMps>0);
  stepRace(race,course,data,hold,dt);
  assert.equal(race.cars[0].gatesPassed,1);
});
