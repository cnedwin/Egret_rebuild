import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './content.ts';
import {driveDemo} from '../src/ai.ts';
import {buildCourse} from '../src/course.ts';
import {featuresFor} from '../src/course-features.ts';
import {stepRace} from '../src/rules.ts';
import {createRace} from '../src/state.ts';

test('照绢渡自动整备八车发车，首圈首次压台展翼、过门并落地接顺风',()=>{
  // The garage advances three drivers, one frame, one part and one difficulty.
  const race=createRace(data,1,{driverId:'tong',vehicleId:'ferry',partId:'fin',difficultyId:'gale'},'silk');
  const course=buildCourse(data.tracks.find(t=>t.id===race.trackId)!),bank=featuresFor(course);
  const rules=data.raceRules[0],p=race.cars[0],f=p.feature;
  assert.equal(race.cars.length,8);
  assert.equal(p.mass,206);
  let release=0,armed=false,launched=false,opened=false,landed=false;
  for(let i=0;i<40/rules.fixedStepS&&p.completedLaps===0;i++){
    const drive=driveDemo(race,course,data,true,release);
    stepRace(race,course,data,drive,rules.fixedStepS);
    if(!release&&f.lastTier===3&&f.driftBoostS>0)release=f.driftReleased;
    if(f.bankArmed&&p.wheels.some(w=>w.grounded))armed=true;
    if(f.gliding&&!launched){
      assert.ok(armed&&p.wheels.every(w=>!w.grounded));
      assert.equal(f.lake,false);
      assert.equal(f.lastLaunchLap,0);
      assert.equal(f.bankWind,true);
      assert.ok(f.launchSpeed>=rules.ordinaryGlideMin);
      assert.ok(Math.abs(p.offsetM-bank.bankLane)<=bank.bankHalfWidth);
      assert.equal(p.gatesPassed,5);
      launched=true;
    }
    if(p.stationM>bank.ramp+rules.wheelbase+2)assert.ok(launched,'错过首次木台');
    if(f.wingOpen===1)opened=true;
    if(f.landingCount&&!landed){
      assert.ok(opened&&p.wheels.filter(w=>w.grounded).length>=2);
      assert.equal(f.stripBoostS,rules.stripDurationS);
      landed=true;
    }
  }
  assert.ok(launched&&landed);
  assert.equal(p.rescues,0);
  assert.equal(p.gatesPassed,course.track.gates.length);
  assert.equal(p.completedLaps,1);
});
