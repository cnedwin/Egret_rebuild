import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {data} from './content.ts';
import {buildCourse} from '../src/course.ts';
import {featuresFor,lakeDeckWidth,sampleLake} from '../src/course-features.ts';
import {shoreHeightSampler,lakeLevelY} from '../src/shoreline.ts';
import {driveAI} from '../src/ai.ts';
import {createRace} from '../src/state.ts';
import {stepRace} from '../src/rules.ts';

const tables=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8'));
const slots=JSON.parse(readFileSync(new URL('../wing.game.json',import.meta.url),'utf8')).slots;
for(const [index,stock] of data.tracks.entries()){
  test(stock.zh+'：赛程图、沿岸人群与末圈实飞均对应同一站',t=>{
    const track=tables.tracks.rows.find(row=>row.id===stock.id);
    const course=buildCourse(track),layout=featuresFor(course);
    const map=slots.find(s=>s.id==='map-'+track.art);
    assert.equal(map?.kind,'sprite2d');
    assert.ok(map.file?.trim(), '赛程图卡须绑定图片');
    for(const lang of ['zh','en']){
      assert.ok(track.shortcutName[lang]&&track.shortcutRisk[lang]&&track[lang]);
    }
    assert.ok(slots.some(s=>s.id===track.gateModel&&s.kind==='model3d'));
    const heights=course.points.map(p=>p.y);
    const knots=track.anchors.map(a=>a[1]);
    assert.ok(Math.abs((Math.max(...heights)-Math.min(...heights))-(Math.max(...knots)-Math.min(...knots)))<2);
    const local=data.banks.filter(b=>b.track===track.id);
    const banks=local.length?local:data.banks.filter(b=>!b.track);
    for(const trees of [true,false])assert.ok(banks.filter(b=>b.trees===trees).reduce((a,b)=>a+b.count,0)>=40);
    const terrain=shoreHeightSampler(course);
    for(let s=layout.ramp+.5;s<layout.landingStart;s+=.5){
      assert.equal(lakeDeckWidth(course,s),0);
      for(const lane of [-3.2,0,3.2]){
        const p=sampleLake(course,s,lane);
        // The four actual heightfield vertices around the flight line must all stay submerged.
        const step=330/48,ix=Math.floor((-p.x+165)/step),iz=Math.floor((p.z+165)/step);
        for(const dx of [0,1])for(const dz of [0,1])
          assert.ok(terrain((ix+dx)*step-165,(iz+dz)*step-165)<lakeLevelY);
      }
    }
    const race=createRace(data,index+1,{},track.id),car=race.cars[0];
    let flew=false,landed=0,sealed=0,openWater=false;
    while(race.phase!=='finished'){
      const airborne=car.feature.gliding&&car.feature.lake;
      const contacts=car.feature.landingCount;
      stepRace(race,course,data,driveAI(race,car,course,data),data.raceRules[0].fixedStepS);
      if(car.feature.lake){
        assert.equal(car.completedLaps,2);
        if(car.feature.gliding){
          flew=true;
          if(!lakeDeckWidth(course,car.stationM)&&car.feature.wingOpen>.5)openWater=true;
        }
      }
      if(airborne&&car.feature.landingCount>contacts){
        landed++;sealed=car.feature.glideDistanceM;
        assert.ok(car.wheels.filter(w=>w.grounded).length>=2);
      }
    }
    assert.ok(flew&&openWater);
    assert.equal(landed,1);
    assert.ok(sealed>=19&&sealed===car.feature.glideDistanceM);
    assert.ok(race.cars.every(c=>c.completedLaps===3&&c.finishMs!==null));
    t.diagnostic(track.zh+' · 接岸航程 '+sealed.toFixed(1)+' 米 · 八车完赛');
  });
}
