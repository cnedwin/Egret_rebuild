import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCourse,sampleCourse} from '../src/course.ts';
import {data} from './content.ts';
import {createRace,serializeRace,restoreRace,resumeCourse} from '../src/state.ts';
import {featuresFor} from '../src/course-features.ts';
import {crossGate,stepRace} from '../src/rules.ts';
import {driveAI} from '../src/ai.ts';

const course=buildCourse(data.tracks[0]);
const dt=data.raceRules[0].fixedStepS;
function start(){
  const race=createRace(data,11);
  race.countdownS=0;
  race.phase='racing';
  return race;
}

test('saving mid-race restores the identical eight-car continuation and rejects an incomplete roster',()=>{
  const original=start();
  while(original.cars[0].completedLaps<1&&original.phase!=='finished') stepRace(original,course,data,driveAI(original,original.cars[0],course,data),dt);
  assert.equal(original.cars[0].completedLaps,1);
  const saved=serializeRace(original),restored=restoreRace(saved,data);
  assert.ok(restored);assert.ok(saved.savedRaceDistanceM>=450);assert.equal(original.savedRaceDistanceM,0);
  original.savedRaceDistanceM=saved.savedRaceDistanceM;
  for(let i=0;i<240;i++){
    stepRace(original,course,data,driveAI(original,original.cars[0],course,data),dt);
    stepRace(restored,course,data,driveAI(restored,restored.cars[0],course,data),dt);
  }
  assert.deepEqual(original,restored);
  assert.equal(restoreRace({...saved,cars:[]},data),null);
});

test('分站沿发车时的门位续赛，破障和门序保留，新发车采用本站布置',()=>{
  const track=data.tracks[1],saved=serializeRace(createRace(data,11,{},track.id));
  saved.routeLayout={gates:[.125,.25,.375,.5,.625,.75,.875,1],branchBarriers:[[.2,0],[.7,0]]};
  saved.brokenObstacles=['branch-front'];
  const driver=saved.cars[0];
  Object.assign(driver,{nextGate:3,gatesPassed:11,completedLaps:1});
  const loaded=restoreRace(saved,data)!;
  const oldCourse=resumeCourse(track,loaded),car=loaded.cars[0],next=track.lengthM*1.5;
  const before={...sampleCourse(oldCourse,next-.2),stationM:next-.2};
  Object.assign(car,sampleCourse(oldCourse,next+.2),{stationM:next+.2});
  crossGate(loaded,car,oldCourse,before,dt);
  assert.equal(car.gatesPassed,12);assert.equal(car.nextGate,4);
  assert.deepEqual(loaded.brokenObstacles,['branch-front']);
  const fresh=resumeCourse(track,createRace(data,12,{},track.id));
  assert.notDeepEqual(featuresFor(oldCourse).obstacles,featuresFor(fresh).obstacles);
  assert.deepEqual(fresh.track.gates,track.gates);
  assert.deepEqual(resumeCourse(track,restoreRace(serializeRace(loaded),data)!).track.gates,oldCourse.track.gates);
});
