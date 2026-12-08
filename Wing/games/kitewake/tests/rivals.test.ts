import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCourse} from '../src/course.ts';
import {data} from './content.ts';
import {createRace} from '../src/state.ts';
import {stepRace} from '../src/rules.ts';
import {driveAI} from '../src/ai.ts';

const course=buildCourse(data.tracks[0]);
const dt=data.raceRules[0].fixedStepS;
function start(){
  const race=createRace(data,11);
  race.countdownS=0;
  race.phase='racing';
  return race;
}

test('seven AI runners advance their own aim points and take the finish with a stationary human',()=>{
  const race=start(),firstAim=race.cars[1].aimStationM;
  while(race.phase!=='finished') stepRace(race,course,data,{throttle:0,brake:1,steer:0},dt);
  assert.equal(race.cars[0].completedLaps,0);
  assert.equal(race.elapsedS,150);assert.equal(race.outcome,'lost');
  assert.ok(race.cars[1].aimStationM>firstAim+800);
  assert.ok(race.cars.slice(1).every(c=>c.completedLaps===3));
});

test('相隔一圈但前方两米有车时照常让线，分开走主路和汊道时互不挡路',()=>{
  const race=start(), rival=race.cars[1], traffic=race.cars[0];
  race.cars.slice(2).forEach(car=>car.finishMs=1000);
  rival.speedMps=18;
  rival.stationM+=course.lengthM;
  traffic.stationM=rival.stationM+2;
  traffic.offsetM=data.rivals[0].lane;
  const sameLap=driveAI(race,rival,course,data);
  traffic.stationM-=course.lengthM;
  assert.deepEqual(driveAI(race,rival,course,data),sameLap);
  traffic.feature.branch=true;
  const separate=driveAI(race,rival,course,data);
  assert.notEqual(separate.steer,sameLap.steer);
  traffic.finishMs=1000;
  assert.deepEqual(driveAI(race,rival,course,data),separate);
});
