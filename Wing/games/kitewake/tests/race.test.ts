import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCourse,projectCourse,sampleCourse} from '../src/course.ts';
import {featuresFor,sampleBranch} from '../src/course-features.ts';
import {updateCourseTriggers} from '../src/race-features.ts';
import {data} from './content.ts';
import {createRace,cutoffWarning,lastPlayerGate} from '../src/state.ts';
import {crossGate,stepRace} from '../src/rules.ts';

const course=buildCourse(data.tracks[0]);
const dt=data.raceRules[0].fixedStepS;
const straight={throttle:1,brake:0,steer:0};
test('150 秒限时从剩余 15 秒起提醒；第 8 道合法门是首圈终点，第 9 道是次圈首门',()=>{
  const race=createRace(data,11),player=race.cars[0];
  race.phase='racing';race.elapsedS=134.99;assert.equal(cutoffWarning(race,data.raceRules[0].cutoffWarningS),null);
  race.elapsedS=135;assert.equal(cutoffWarning(race,data.raceRules[0].cutoffWarningS),15);
  race.elapsedS=149.7;assert.equal(cutoffWarning(race,data.raceRules[0].cutoffWarningS),1);
  assert.equal(lastPlayerGate(race),null);
  player.gatesPassed=8;assert.deepEqual(lastPlayerGate(race),{lap:1,gate:8});
  player.gatesPassed=9;assert.deepEqual(lastPlayerGate(race),{lap:2,gate:1});
  player.finishMs=149700;assert.equal(cutoffWarning(race,data.raceRules[0].cutoffWarningS),null);
});
function start(){
  const race=createRace(data,11);
  race.countdownS=0;
  race.phase='racing';
  return race;
}

test('450 m closed course shares a continuous frame and lane coordinates across the finish',()=>{
  assert.deepEqual(sampleCourse(course,0),sampleCourse(course,450));
  for(const station of [-12,0,30,129,399,450,1001]) {
    const p=sampleCourse(course,station,2.1);
    const loc=projectCourse(course,p.x,p.z,station-0.3);
    assert.ok(Math.abs(loc.stationM-station)<0.06);
    assert.ok(Math.abs(loc.offsetM-2.1)<0.02);
  }
});

test('wrong-way, skipped and outside crossings are rejected; only 24 ordered gates finish three laps',()=>{
  const r=start(),car=r.cars[0],first=course.lengthM*course.track.gates[0];
  function cross(at:number,from:number,to:number,lane=0){
    const before={...sampleCourse(course,at+from,lane),stationM:at+from};
    const after=sampleCourse(course,at+to,lane);
    car.stationM=at+to;car.x=after.x;car.z=after.z;
    crossGate(r,car,course,before,dt);
  }
  cross(first,1,-1);cross(course.lengthM*course.track.gates[1],-1,1);cross(first,-1,1,6);
  assert.equal(car.gatesPassed,0);
  for(let lap=0;lap<3;lap++){
    for(const gate of course.track.gates)cross((lap+gate)*course.lengthM,-.1,.1);
    assert.equal(car.completedLaps,lap+1);
  }
  assert.ok(car.finishMs!==null);assert.equal(car.gatesPassed,24);
});

test('递风三站的主路与近道可按本地门序过线，分岔共用门号，汇流只记一次',()=>{
  const tracks=data.cups[0].tracks.map(id=>data.tracks.find(t=>t.id===id)!);
  assert.equal(new Set(tracks.map(t=>t.gates.join(','))).size,3);
  assert.equal(new Set(tracks.map(t=>JSON.stringify(t.branchBarriers))).size,3);
  for(const track of tracks){
    const c=buildCourse(track),f=featuresFor(c);
    assert.equal(track.gates.length,8);assert.equal(track.gates.at(-1),1);
    assert.ok(track.gates.every((v,i)=>v>(track.gates[i-1]??0)));
    for(const shortcut of [false,true]){
      const race=createRace(data,1,{},track.id),car=race.cars[0];
      let routedGates=0;
      const entry=shortcut?f.branchSide*c.widthM*.30:0;
      const events=[...track.gates.map(v=>({s:v*c.lengthM,kind:'gate'})),
        {s:f.branchStart,kind:'entry'},{s:f.branchEnd,kind:'exit'}].sort((a,b)=>a.s-b.s);
      for(const {s,kind} of events){
        const path=car.feature.branch?sampleBranch:sampleCourse,lane=kind==='entry'?entry:0;
        const before={...path(c,s-.12,lane),stationM:s-.12};
        Object.assign(car,path(c,s+.12,lane),{stationM:s+.12,offsetM:lane});
        updateCourseTriggers(race,car,c,data,before.stationM,dt);
        if(kind==='entry')assert.equal(car.feature.branch,shortcut);
        if(kind==='exit')assert.equal(car.feature.branch,false);
        const passed=car.gatesPassed;
        crossGate(race,car,c,before,dt);
        assert.equal(car.gatesPassed,passed+Number(kind==='gate'),track.id+'/'+kind);
        if(kind==='gate'&&car.feature.branch)routedGates++;
      }
      assert.equal(car.completedLaps,1);assert.equal(routedGates,shortcut?1:0);
    }
  }
});

test('third place wins, fourth place loses and a timeout places a DNF behind every finisher',()=>{
  for(const place of [3,4]){
    const r=start();
    r.cars.forEach((c,i)=>c.finishMs=(i+1)*1000);
    r.cars[0].finishMs=place*1000+1;
    stepRace(r,course,data,straight,dt);
    assert.equal(r.cars[0].position,place);assert.equal(r.outcome,place===3?'won':'lost');
  }
  const r=start();r.elapsedS=r.limitS-dt;r.cars[1].finishMs=90000;
  stepRace(r,course,data,straight,dt);
  assert.equal(r.outcome,'lost');assert.equal(r.cars[1].position,1);assert.equal(r.cars[0].finishMs,null);
  r.phase='racing';r.cars[0].finishMs=r.cars[1].finishMs;stepRace(r,course,data,straight,dt);
  assert.equal(r.cars[0].position<r.cars[1].position,r.cars[0].grid<r.cars[1].grid);
});
