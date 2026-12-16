import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './content.ts';
import {angleDelta,buildCourse,sampleCourse} from '../src/course.ts';
import {createRace,serializeRace,restoreRace} from '../src/state.ts';
import {driftStep,boostEnvelope,updateCourseTriggers,resolvePackObstacles,airborneStep} from '../src/race-features.ts';
import {featuresFor,sampleBank,sampleBranch,sampleLake,reedBarriersAhead,stripHalfWidth} from '../src/course-features.ts';
import {driveAI} from '../src/ai.ts';
import {stepRace} from '../src/rules.ts';

test('松手兑现 0.55/1.15/1.85 秒阈值；同时存在的三个加速源分别到期、取最高值',()=>{
  const rules=data.raceRules[0],wind=data.items.find(row=>row.effect==='boost')!;
  const tiers=[...data.driftTiers].sort((a,b)=>a.thresholdS-b.thresholdS);
  const cases=tiers.flatMap((tier,i)=>[
    {hold:tier.thresholdS-.001,row:tiers[i-1]},
    {hold:tier.thresholdS,row:tier}
  ]);
  for(const {hold,row} of cases){
    const level=row?.tier??0,duration=row?.durationS??0,factor=row?.topFactor??1,push=row?.extraAccel??0;
    const c=createRace(data).cars[0];c.speedMps=16;
    driftStep(c,data,true,.5,hold);assert.equal(c.feature.driftTier,level);
    driftStep(c,data,false,.5,0);assert.equal(c.feature.driftTier,0);
    assert.equal(c.feature.driftBoostS,duration);
    assert.deepEqual(boostEnvelope(c,data),{factor,push});
    c.feature.stripBoostS=rules.stripDurationS;
    assert.deepEqual(boostEnvelope(c,data,true),{factor:Math.max(factor,rules.stripTop,wind.topFactor),push:Math.max(push,rules.stripAccel,wind.extraAccel)});
    driftStep(c,data,false,0,2);assert.deepEqual(boostEnvelope(c,data),{factor:1,push:0});
  }
  const c=createRace(data).cars[0];c.speedMps=18;driftStep(c,data,true,.4,.8);
  driftStep(c,data,true,0,.18);assert.equal(c.feature.driftTier,1);
  driftStep(c,data,true,0,.001);assert.equal(c.feature.driftTier,0);
  c.wheels.forEach(w=>w.grounded=false);driftStep(c,data,true,.7,2);assert.equal(c.feature.driftTier,0);
});
test('六条岔道可从实体入口转入，内线物理长度更短；停在顺风带上不重复触发',()=>{
  for(const track of data.tracks){
    const course=buildCourse(track),f=featuresFor(course),race=createRace(data,1,{},track.id),c=race.cars[0];
    c.stationM=f.branchStart+.02;c.offsetM=f.branchSide*course.widthM*.30;
    updateCourseTriggers(race,c,course,data,f.branchStart-.1,.01);assert.equal(c.feature.branch,true);
    let distance=0,previous=sampleBranch(course,f.branchStart);
    for(let j=1;j<=60;j++){
      const p=sampleBranch(course,f.branchStart+(f.branchEnd-f.branchStart)*j/60);
      distance+=Math.hypot(p.x-previous.x,p.z-previous.z);previous=p;
    }
    assert.ok(distance<f.branchEnd-f.branchStart-1);
    c.stationM=f.branchEnd+.01;Object.assign(c,{x:previous.x,z:previous.z});
    updateCourseTriggers(race,c,course,data,f.branchEnd-.2,.01);assert.equal(c.feature.branch,false);
    c.stationM=f.stripStations[0]+.05;c.offsetM=0;
    updateCourseTriggers(race,c,course,data,c.stationM-.1,.01);assert.equal(c.feature.stripBoostS,.9);
    driftStep(c,data,false,0,.3);updateCourseTriggers(race,c,course,data,c.stationM,.3);
    assert.ok(Math.abs(c.feature.stripBoostS-.6)<1e-6);
  }
});
test('易碎物按全场共享，慢车弹开而 13m/s 撞碎后保留 82% 车速',()=>{
  const race=createRace(data),c=buildCourse(data.tracks[0]),ob=featuresFor(c).obstacles[0];
  const [first,second]=race.cars;
  for(const driver of [first,second]){
    driver.feature.branch=true;driver.stationM=ob.stationM;driver.offsetM=ob.offsetM;
  }
  first.speedMps=12;resolvePackObstacles(race,c,data,[first],[first]);assert.equal(first.wallHits,1);assert.equal(race.brokenObstacles.length,0);
  first.speedMps=13;resolvePackObstacles(race,c,data,[first],[first]);assert.equal(first.speedMps,13*.82);
  assert.deepEqual(race.brokenObstacles,[ob.id]);second.speedMps=19;resolvePackObstacles(race,c,data,[second],[second]);assert.equal(second.speedMps,19);
});
test('芦门路标只数近道两道障，破障读档仍有缺口，新赛恢复两道',()=>{
  const race=createRace(data),course=buildCourse(data.tracks[0]),driver=race.cars[0];
  const count=(r:typeof race)=>reedBarriersAhead(course,r.brokenObstacles);
  assert.equal(count(race),2);
  for(const obstacle of featuresFor(course).obstacles.filter(ob=>ob.branch)){
    driver.stationM=obstacle.stationM;driver.offsetM=obstacle.offsetM;
    driver.feature.branch=true;driver.speedMps=13;resolvePackObstacles(race,course,data,[driver],[driver]);
    assert.equal(count(race),2-race.brokenObstacles.length);
  }
  assert.equal(count(restoreRace(serializeRace(race),data)!),0);assert.equal(count(createRace(data)),2);
});
test('贴地压过织带边缘才获 0.9 秒顺风，越界、腾空及折返上一条织带均不续时',()=>{
  const race=createRace(data),course=buildCourse(data.tracks[0]),car=race.cars[0];
  const strips=featuresFor(course).stripStations,edge=stripHalfWidth(course);
  function cross(index:number,offset:number,grounded:boolean){
    car.stationM=strips[index]+.01;car.offsetM=offset;
    car.wheels.forEach(w=>w.grounded=grounded);
    updateCourseTriggers(race,car,course,data,car.stationM-.02,1/60);
  }
  cross(0,edge+1.2,true);assert.equal(car.feature.stripBoostS,0);
  cross(0,edge,false);assert.equal(car.feature.stripBoostS,0);
  cross(0,edge,true);assert.equal(car.feature.stripBoostS,.9);
  cross(1,0,true);driftStep(car,data,false,0,.4);
  cross(0,0,true);assert.equal(car.feature.stripBoostS,.5);
});
test('每站末圈飞行能修正落点、读档重演，普通圈走低岸',()=>{
  for(const track of data.tracks){
    const c=buildCourse(track),layout=featuresFor(c),race=createRace(data,1,{},track.id),p=race.cars[0];
    const toe=layout.ramp-28,base=2*c.lengthM;
    p.stationM=toe+.02;updateCourseTriggers(race,p,c,data,toe-.02,1/60);assert.equal(p.feature.lake,false);
    p.completedLaps=2;p.stationM=base+toe+.02;updateCourseTriggers(race,p,c,data,p.stationM-.04,1/60);
    assert.equal(p.feature.lake,true);
    p.stationM=base+layout.ramp-1;updateCourseTriggers(race,p,c,data,p.stationM-.3,1/60);
    Object.assign(p,sampleLake(c,base+layout.ramp-.005));p.stationM=base+layout.ramp+.02;p.speedMps=22;p.offsetM=0;
    p.wheels.forEach(w=>w.grounded=false);
    updateCourseTriggers(race,p,c,data,p.stationM-.04,1/60,undefined,{...p,grounded:12});assert.equal(p.feature.gliding,true);
    const restored=restoreRace(serializeRace(race),data)!;
    const simulate=(steer:number,driver:typeof p)=>{
      for(let i=0;driver.feature.gliding&&i<360;i++)airborneStep(driver,c,data,steer,1/60);
      assert.equal(driver.feature.landingCount,1);assert.ok(driver.feature.glideDistanceM>18);
      assert.ok(driver.wheels.filter(w=>w.grounded).length>=2);return [driver.x,driver.y,driver.z];
    };
    const replay=restoreRace(serializeRace(race),data)!;
    const a=simulate(1,p),b=simulate(1,restored.cars[0]),left=simulate(-1,replay.cars[0]);
    assert.deepEqual(a,b);assert.ok(Math.hypot(a[0]-left[0],a[2]-left[2])>2);
    assert.ok(Number.isFinite(sampleCourse(c,p.stationM).x));
  }
});
test('完整默认赛，正常驾驶指令获得满霞、破障、过合法岔路、飞湖与落地，八车过线',()=>{
  const race=createRace(data),course=buildCourse(data.tracks[0]),p=race.cars[0],tiers=new Set<number>();
  while(race.phase!=='finished'){
    stepRace(race,course,data,driveAI(race,p,course,data),1/60);tiers.add(p.feature.driftTier);
    if(p.feature.gliding&&p.feature.lake)assert.equal(p.completedLaps,2);
  }
  assert.deepEqual([...tiers].sort(),[0,1,2,3]);assert.equal(p.feature.lastTier,3);
  assert.ok(p.feature.landingCount>=1);assert.equal(p.feature.lastLaunchLap,2);assert.ok(p.feature.lastBranchLap>=0);
  assert.ok(race.brokenObstacles.length>0);assert.equal(p.gatesPassed,24);
  assert.ok(race.cars.every(c=>c.finishMs!==null));
});

test('带松漂余速离开小台才有落地顺风，空中续赛一致，受击或旧档不补发',()=>{
  const course=buildCourse(data.tracks[0]),f=featuresFor(course),r=data.raceRules[0],dt=r.fixedStepS;
  const race=createRace(data),car=race.cars[0],lip=f.ramp;
  Object.assign(car,sampleBank(course,lip-.4,f.bankLane),{stationM:lip-.4,offsetM:f.bankLane,speedMps:21});
  driftStep(car,data,true,-.32,.68);
  driftStep(car,data,false,0,dt);
  updateCourseTriggers(race,car,course,data,lip-.8,dt);
  car.stationM=lip+1;car.wheels.forEach(w=>w.grounded=false);
  updateCourseTriggers(race,car,course,data,lip-.1,dt);
  assert.equal(car.feature.bankWind,true);assert.equal(car.feature.stripBoostS,0);
  for(const mode of ['boost','hit','old']){
    const saved=serializeRace(race);
    if(mode==='old')delete saved.cars[0].feature.bankWind;
    const p=restoreRace(saved,data)!.cars[0];
    for(let i=0;i<180&&p.feature.gliding;i++){
      driftStep(p,data,false,0,dt);
      airborneStep(p,course,data,-.5,dt,mode==='hit');
    }
    assert.equal(p.feature.landingCount,1);assert.equal(p.feature.bankWind,undefined);
    assert.equal(Boolean(p.feature.tailwindLanding),mode==='boost');
    assert.equal(p.feature.stripBoostS,mode==='boost'?r.stripDurationS:0);
    assert.equal(boostEnvelope(p,data).push,mode==='boost'?r.stripAccel:0);
  }
});

test('首站演示沿真实赛道瞄准木台，仍须通过坡唇和下一道计时门',()=>{
  const race=createRace(data,1,{driverId:'lin',difficultyId:'gale'}),p=race.cars[0];
  const c=buildCourse(data.tracks[0]),layout=featuresFor(c),station=layout.ramp-26;
  Object.assign(p,sampleCourse(c,station,-.5),{stationM:station,offsetM:-.5,speedMps:24,
    legalDistanceM:station,nextGate:5,gatesPassed:5});
  race.phase='racing';race.countdownS=0;race.cars=[p];
  let detached=false;
  for(let i=0;i<270&&p.feature.landingCount===0;i++){
    stepRace(race,c,data,driveAI(race,p,c,data,true),data.raceRules[0].fixedStepS);
    if(p.feature.gliding&&!detached){
      assert.ok(p.wheels.every(w=>!w.grounded));assert.ok(p.feature.launchSpeed>=12);
      assert.equal(p.feature.bankWind,undefined);detached=true;
    }
  }
  assert.equal(detached,true);assert.equal(p.feature.landingCount,1);
  assert.equal(p.gatesPassed,6);assert.equal(p.wallHits,0);
});

test('低岸小台须先压坡且四轮离地，12 m/s 展翼；11.99 m/s 与仍接地的车保持收翼',()=>{
  for(const [speed,grounded,expected] of [[11.99,false,false],[12,true,false],[12,false,true]] as const){
    const race=createRace(data),p=race.cars[0],c=buildCourse(data.tracks[0]),f=featuresFor(c);
    p.offsetM=f.bankLane;p.speedMps=speed;p.stationM=f.ramp-.5;
    updateCourseTriggers(race,p,c,data,p.stationM-.2,1/60);
    p.stationM=f.ramp+1;p.wheels.forEach(w=>w.grounded=grounded);
    updateCourseTriggers(race,p,c,data,p.stationM-.2,1/60);
    assert.equal(p.feature.gliding,expected);assert.equal(p.feature.lake,false);
  }
});

test('末圈坡脚助推可带动坡中重新给油的慢车；踩着刹车、松开油门或在台外均保持原速',()=>{
  for(const [relative,speed,throttle,brake,expected] of [
    [-6,0,1,0,16],[-6,4.99,.31,0,16],[-6,5,1,0,5],[-6,2,.3,0,2],[-6,2,1,.01,2],[-6,2,1,1,2],[-14,2,1,0,2]
  ]){
    const race=createRace(data),course=buildCourse(data.tracks[0]),driver=race.cars[0];
    driver.completedLaps=2;driver.feature.lake=true;driver.feature.lastLakeLap=2;
    driver.stationM=2*course.lengthM+featuresFor(course).ramp+relative;driver.speedMps=speed;
    updateCourseTriggers(race,driver,course,data,driver.stationM-.01,1/60,{throttle,brake});
    assert.equal(driver.speedMps,expected);
  }
});

test('普通圈沿近岸木坡起落，恢复空中存档可重演，低速继续沿缓坡驶下',()=>{
  for(const speed of [9,18]){
    const c=buildCourse(data.tracks[0]),f=featuresFor(c),race=createRace(data),p=race.cars[0],station=f.ramp-f.bankRun-3;
    race.countdownS=0;race.phase='racing';
    const pose=sampleBank(c,station,f.bankLane);
    Object.assign(p,{x:pose.x,y:pose.y,z:pose.z,yaw:pose.yaw,speedMps:speed,stationM:station,offsetM:f.bankLane,
      legalDistanceM:station,nextGate:5,gatesPassed:5});
    let airborne=false,detached=false;
    for(let i=0;i<400&&p.stationM<f.ramp+28;i++){
      const target=sampleBank(c,p.stationM+5,f.bankLane),yaw=Math.atan2(target.x-p.x,target.z-p.z);
      stepRace(race,c,data,{steer:Math.max(-1,Math.min(1,3*angleDelta(yaw,p.yaw))),throttle:.1,brake:0},1/60);
      detached ||= p.wheels.every(w=>!w.grounded);
      if(p.feature.gliding&&!airborne){
        const saved=serializeRace(race),left=restoreRace(saved,data)!,right=restoreRace(saved,data)!,replay=restoreRace(saved,data)!;
        const land=(copy:typeof race,steer:number)=>{
          const driver=copy.cars[0];
          while(driver.feature.gliding)stepRace(copy,c,data,{steer,throttle:0,brake:0},1/60);
          return [driver.offsetM,driver.stationM,driver.y,driver.feature.landingCount];
        };
        const a=land(left,-1),b=land(right,1);assert.deepEqual(a,land(replay,-1));assert.ok(b[0]-a[0]>2);
        assert.equal(a[3],1);assert.ok(a[1]>f.ramp&&a[1]<f.ramp+40);
        airborne=true;
      }
    }
    assert.equal(detached,true);assert.equal(airborne,speed>=12);assert.equal(p.feature.lake,false);
    assert.ok(p.wheels.some(w=>w.grounded));
  }
});

test('末圈救援重新驶上湖台，含入口前与入口、坡唇之间的合法回位门；读档仍可展鸢落岸',()=>{
  for(const track of data.tracks){
    const c=buildCourse(track),layout=featuresFor(c),base=2*c.lengthM;
    for(const checkpoint of [layout.ramp-34,layout.ramp-16]){
      const edited={...track,gates:[.1,.2,.3,.4,.5,checkpoint/c.lengthM,.9,1]},course=buildCourse(edited);
      const race=createRace(data,5,{},track.id),p=race.cars[0];race.countdownS=0;race.phase='racing';
      const station=base+layout.ramp-5,where=sampleLake(course,station);
      Object.assign(p,{x:where.x,y:where.y,z:where.z,yaw:where.yaw,stationM:station,offsetM:0,completedLaps:2,nextGate:6,
        gatesPassed:22,legalDistanceM:station,blockedS:2,speedMps:0});
      Object.assign(p.feature,{lake:true,lastLakeLap:2,progressMarker:station,noProgressS:2});
      stepRace(race,course,data,{steer:0,throttle:1,brake:0},1/60);
      assert.equal(p.rescues,1);assert.equal(p.nextGate,6);assert.equal(p.feature.lake,checkpoint>=layout.ramp-28);
      const replay=restoreRace(serializeRace(race),data)!;
      for(const run of [race,replay]){
        const k=run.cars[0];
        for(let frame=0;k.feature.landingCount===0&&frame<1200;frame++)
          stepRace(run,course,data,driveAI(run,k,course,data),1/60);
        assert.equal(k.feature.lastLaunchLap,2,track.id);assert.equal(k.feature.landingCount,1,track.id);
      }
      assert.deepEqual(race.cars[0],replay.cars[0]);
    }
  }
});

test('展鸢时续赛保留空中位置、转向、翼态与门序',()=>{
  const race=createRace(data),course=buildCourse(data.tracks[0]),car=race.cars[0];
  const station=2*course.lengthM+featuresFor(course).ramp+4,point=sampleLake(course,station,.4);
  Object.assign(car,{stationM:station,offsetM:.4,x:point.x,z:point.z,y:point.y+4.8,yaw:point.yaw+.04});
  Object.assign(car.feature,{gliding:true,lake:true,wingOpen:1,airS:.4});
  assert.deepEqual(restoreRace(serializeRace(race),data)!.cars,race.cars);
});
