import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './content.ts';
import {buildCourse,sampleCourse} from '../src/course.ts';
import {createRace,reportRace} from '../src/state.ts';
import {driveAI} from '../src/ai.ts';
import {stepRace,crossGate} from '../src/rules.ts';

test('三档电脑瞄点和追赶倍率取自开赛配置，接近领跑者时动力回落',()=>{
  const course=buildCourse(data.tracks[0]);
  for(const [index,skill] of data.difficulties.entries()){
    const race=createRace(data,5,{difficultyId:skill.id});
    race.phase='racing';
    race.countdownS=0;
    const rival=race.cars[1],human=race.cars[0];
    rival.speedMps=0;
    driveAI(race,rival,course,data);
    assert.equal(rival.aimStationM-rival.stationM,[7,10,13][index]);
    assert.equal(race.difficulty.itemIntervalS,[1.4,1,.65][index]);
    for(const [gap,fraction] of [[10,0],[32.5,.5],[55,1],[90,1],[5,0]]){
      for(const car of race.cars)car.legalDistanceM=100-gap;
      human.legalDistanceM=100;
      stepRace(race,course,data,{throttle:1,steer:0,brake:0},data.raceRules[0].fixedStepS);
      assert.equal(reportRace(race).rivalDriveFactor,1+fraction*[.05,.09,.115][index]);
      assert.equal(human.driveFactor,1);
    }
  }
});

test('救援后重过下一道合法门即恢复正常油门，三档追赶加成分别封顶 5%、9%、11.5%',()=>{
  const course=buildCourse(data.tracks[0]);
  for(const [i,d] of data.difficulties.entries()){
    const race=createRace(data,5,{difficultyId:d.id}),r=race.cars[1];
    race.phase='racing';race.countdownS=0;
    r.rescues=4;r.recoveryGate=r.nextGate;
    const gate=course.track.gates[0]*course.lengthM,after=sampleCourse(course,gate+.1);
    r.stationM=gate+.1;r.x=after.x;r.z=after.z;
    crossGate(race,r,course,{...sampleCourse(course,gate-.1),stationM:gate-.1},1/60);
    assert.equal(r.nextGate,1);assert.equal(r.recoveryGate,undefined);
    r.speedMps=20;const recovered=driveAI(race,r,course,data);
    r.rescues=0;assert.deepEqual(driveAI(race,r,course,data),recovered);
    race.cars[0].legalDistanceM=r.legalDistanceM+75;
    stepRace(race,course,data,{throttle:0,steer:0,brake:0},1/60);
    assert.equal(r.driveFactor,1+[.05,.09,.115][i]);
  }
});
