import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './content.ts';
import {createRace} from '../src/state.ts';
import {buildCourse} from '../src/course.ts';
import {stepRace} from '../src/rules.ts';
import {driveAI} from '../src/ai.ts';

test('照绢渡 · 12 个完整三圈种子，七位对手都完赛，比赛产生胜负',t=>{
  const course=buildCourse(data.tracks[0]), dt=data.raceRules[0].fixedStepS;
  const results:{seed:number;position:number;ms:number;finishers:number}[]=[];
  for(let seed=1;seed<=12;seed++){
    const race=createRace(data,seed),driver=race.cars[0];
    assert.equal(new Set(race.cars.map(c=>c.driverId)).size,8);
    while(race.phase!=='finished'){
      const input=driveAI(race,driver,course,data);
      stepRace(race,course,data,input,dt);
    }
    assert.equal(driver.completedLaps,3);
    assert.equal(driver.gatesPassed,24);
    assert.equal(race.cars.filter(c=>c.finishMs!==null).length,8);
    assert.equal(race.outcome,driver.position<=3?'won':'lost');
    results.push({seed,position:driver.position,ms:driver.finishMs!,finishers:8});
  }
  const times=results.map(r=>r.ms/1000).sort((a,b)=>a-b);
  const medianSeconds=(times[5]+times[6])/2,wins=results.filter(r=>r.position<=3).length;
  t.diagnostic('slice '+JSON.stringify({runs:results.length,wins,medianSeconds,results}));
  assert.ok(medianSeconds>=52&&medianSeconds<=90);
  assert.ok(wins>=4&&wins<=8);
});
