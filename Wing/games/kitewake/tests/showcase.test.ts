import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './content.ts';
import {createRace} from '../src/state.ts';
import {raceShowcase} from '../src/showcase.ts';
import {driftStep} from '../src/race-features.ts';
import {buildCourse,sampleCourse} from '../src/course.ts';
import {crossGate} from '../src/rules.ts';

test('三级蓄满仍在蓄势，只有松手后有效期内才出现彩火和速度线',()=>{
  const race=createRace(data),c=race.cars[0],rules=data.raceRules[0];
  c.speedMps=rules.driftMinSpeed;
  for(const row of data.driftTiers){
    driftStep(c,data,true,rules.driftSteer,row.thresholdS);
    assert.equal(raceShowcase(race,false).speedLines,false);
    driftStep(c,data,false,0,0);
    assert.equal(raceShowcase(race,false).speedLines,row.tier===3);
    assert.equal(raceShowcase(race,true).speedLines,false);
    assert.equal(c.feature.driftBoostS,row.durationS);
    driftStep(c,data,false,0,row.durationS);
    assert.equal(raceShowcase(race,false).surge,false);
  }
});

test('只有末圈湖线上离台才进入飞湖演出，低动态保留滑翔与落点',()=>{
  const race=createRace(data),c=race.cars[0];
  c.feature.lake=true;c.feature.gliding=true;
  assert.equal(raceShowcase(race,false).flight,false);
  c.completedLaps=race.lapGoal-1;
  c.feature.lake=false;assert.equal(raceShowcase(race,false).flight,false);
  c.feature.lake=true;c.feature.gliding=false;assert.equal(raceShowcase(race,false).flight,false);
  c.feature.gliding=true;
  assert.equal(raceShowcase(race,false).flight,true);
  assert.equal(raceShowcase(race,true).flight,true);
  assert.equal(raceShowcase(race,true).lakeCamera,false);
});

test('合法末门记下玩家冲线时间才放鸢，超时不放，低动态展示静态鸢阵',()=>{
  const race=createRace(data),track=data.tracks[0],course=buildCourse(track),c=race.cars[0];
  race.phase='finished';assert.equal(raceShowcase(race,false).festival,false);
  race.phase='racing';race.elapsedS=42;c.completedLaps=track.laps-1;
  const line=track.laps*track.lengthM,before={...sampleCourse(course,line-.2),stationM:line-.2};
  Object.assign(c,sampleCourse(course,line+.2),{stationM:line+.2,nextGate:0});
  crossGate(race,c,course,before,data.raceRules[0].fixedStepS);
  assert.equal(raceShowcase(race,false).festival,false);
  c.nextGate=track.gates.length-1;
  crossGate(race,c,course,before,data.raceRules[0].fixedStepS);
  assert.equal(raceShowcase(race,false).movingKites,true);
  assert.equal(raceShowcase(race,true).festival,true);
  assert.equal(raceShowcase(race,true).movingKites,false);
});
