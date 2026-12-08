import test from 'node:test';
import assert from 'node:assert/strict';
import {data} from './content.ts';
import {buildCourse,sampleCourse} from '../src/course.ts';
import {createRace,serializeRace,restoreRace} from '../src/state.ts';
import {drawItem} from '../src/item-data.ts';
import {ensureItems,itemBoxLayout,itemDecision,rearPursuer,stepItems} from '../src/items.ts';
import {driveAI} from '../src/ai.ts';
import {stepRace} from '../src/rules.ts';

function fixture(){
  const course=buildCourse(data.tracks[0]),race=createRace(data,113);
  race.phase='racing';race.countdownS=0;
  race.cars.slice(2).forEach(c=>{c.finishMs=69000;c.completedLaps=3;});
  function place(i:number,s:number,lane=0){
    const c=race.cars[i],p=sampleCourse(course,s,lane);
    Object.assign(c,{stationM:s,offsetM:lane,x:p.x,y:p.y,z:p.z,yaw:p.yaw});
  }
  place(0,3);place(1,12);
  const world=ensureItems(race,course,data);
  function tick(n=1,buttons:number[]=[]){
    for(let j=0;j<n;j++){
      stepItems(race,course,data,race.cars.map((_,i)=>({item:j===0&&buttons.includes(i)})),1/60);
      race.elapsedS+=1/60;
    }
  }
  function use(i:number,id:string){world.seats[i].heldItemId=id;tick(1,[i]);}
  return {race,world,course,data,tick,place,use};
}
test('八件风匣按三段名次权重抽取，每列一百张签',()=>{
  assert.ok(data.items.length>=8);
  const rules=data.raceRules[0];
  for(const [g,pos] of [rules.frontItemRank,rules.middleItemRank,rules.fieldSize].entries()){
    const counts:Record<string,number>={};
    const total=data.items.reduce((sum,row)=>sum+row.weights[g],0);
    for(let t=0;t<total;t++){const id=drawItem(data.items,pos,(t+.5)/total,data.raceRules[0]);counts[id]=(counts[id]??0)+1;}
    for(const row of data.items)assert.equal(counts[row.id]??0,row.weights[g]);
  }
});
test('地面拾取为单格，箱向所有车冷却四秒；空中不能拾箱，出手后等待 0.35 秒',()=>{
  const {world,course,data,race,tick,place,use}=fixture(),boxes=itemBoxLayout(course,data);
  assert.equal(boxes.length,6);
  place(0,boxes[0].station,boxes[0].lane);place(1,boxes[0].station,boxes[0].lane);tick();
  const held=world.seats[0].heldItemId;assert.ok(held);assert.equal(world.seats[1].heldItemId,'');assert.equal(world.boxes[0],4);
  place(0,boxes[4].station,boxes[4].lane);tick();assert.equal(world.seats[0].heldItemId,held);assert.equal(world.boxes[4],0);
  use(0,'seal');tick(20);assert.equal(world.seats[0].heldItemId,'');tick(2);assert.ok(world.seats[0].heldItemId);
  race.cars[1].feature.gliding=true;tick(240);assert.equal(world.seats[1].heldItemId,'');
  race.cars[1].feature.gliding=false;tick();assert.ok(world.seats[1].heldItemId);
});
for(const id of ['crackle','whorl','seeker','ink','bobbin']){
  test(id+' 预警后命中首车，打转 0.75 秒，保留 55% 速度，自身豁免',()=>{
    const {world,race,tick,place,use}=fixture();
    place(1,id==='bobbin'?0:id==='ink'?-1:9);
    const moving=id==='whorl'||id==='crackle',speed=id==='whorl'?8:20;
    race.cars[1].speedMps=speed;use(0,id);
    let warning=-1,hit=-1;
    for(let frame=1;frame<160;frame++){
      const seat=world.seats[1];
      if(warning<0&&seat.warningId)warning=frame;
      if(seat.hits){hit=frame;break;}
      if(moving)place(1,race.cars[1].stationM+speed/60);
      tick();
    }
    assert.ok(warning>=0&&hit-warning>=20,JSON.stringify({warning,hit}));
    assert.equal(world.seats[1].spinS,.75);assert.equal(race.cars[1].speedMps,speed*.55);
    assert.equal(race.cars[1].protectionS,1.2);assert.equal(world.seats[0].hits,0);
  });
}
test('来袭警示后换道脱离阈值可避开节响签',()=>{
  const {world,tick,place,use}=fixture();use(0,'crackle');
  for(let i=0;i<30&&!world.seats[1].warningId;i++)tick();
  assert.equal(world.seats[1].warningId,'crackle');
  place(1,12,-4);tick(110);assert.equal(world.seats[1].hits,0);assert.equal(world.active.length,0);
});
test('错音扣先于护符消耗，下一击由护符抵消，再下一击打转；免疫阻止重复受击',()=>{
  const {world,race,tick,use,place}=fixture();
  place(1,15);use(1,'seal');use(1,'bell');use(0,'seeker');tick(35);
  assert.equal(world.seats[1].blocks,1);assert.ok(world.seats[1].shieldS>0);assert.equal(world.seats[1].decoyS,0);
  use(0,'crackle');tick(35);assert.equal(world.seats[1].blocks,2);assert.equal(world.seats[1].shieldS,0);
  use(0,'seeker');tick(35);assert.equal(world.seats[1].hits,1);assert.ok(race.cars[1].protectionS>0);
  use(0,'seeker');tick(35);assert.equal(world.seats[1].hits,1);
});
test('苇息囊持续 1.2 秒，加速倍率与推力读表；空中追击保留八成速度，落地一次旋身',()=>{
  const {world,race,data,tick,use}=fixture();
  use(1,'reed');assert.equal(world.seats[1].boostS,1.2);
  const reed=data.items.find(r=>r.effect==='boost')!;assert.equal(reed.topFactor,1.15);assert.equal(reed.extraAccel,6);
  race.cars[1].feature.gliding=true;race.cars[1].speedMps=20;use(1,'ink');assert.equal(world.seats[1].heldItemId,'ink');
  use(0,'seeker');tick(43);assert.equal(race.cars[1].speedMps,16);assert.equal(world.seats[1].spinS,0);
  assert.ok(world.seats[1].pendingSpin);race.cars[1].feature.gliding=false;tick();assert.equal(world.seats[1].spinS,.75);
  tick(74);assert.equal(world.seats[1].spinS,0);assert.equal(world.seats[1].hits,1);assert.equal(world.seats[1].boostS,0);
});
test('电脑先按相同规则拿到可使用的道具，按难度复判；在途物体与随机序列可续存',()=>{
  const {world,race,data,course,tick,place,use}=fixture();
  const rival=race.cars[1];assert.equal(itemDecision(race,rival,course,data),false);
  place(1,3);place(0,12);world.seats[1].heldItemId='seeker';
  assert.equal(itemDecision(race,rival,course,data),true);tick(1,[1]);
  const restored=restoreRace(serializeRace(race),data)!;
  assert.deepEqual(restored.items,world);assert.equal(restored.randomState,race.randomState);
  assert.equal(world.active[0].owner,1);race.cars[0].feature.branch=true;tick();assert.equal(world.active.length,0);
  use(1,'bell');assert.equal(world.seats[1].lastUseId,'bell');assert.equal(world.seats[1].heldItemId,'');
});

test('同一步抢同匣按车到匣的距离裁定，四轮腾空不能先取',()=>{
  const {world,race,course,data,place,tick}=fixture();
  const b=itemBoxLayout(course,data)[4];
  place(0,b.station-1,b.lane);place(1,b.station,b.lane);
  tick();assert.equal(world.seats[1].pickups,1);assert.equal(world.seats[0].pickups,0);
  const next=itemBoxLayout(course,data)[0];
  place(0,next.station,next.lane);race.cars[0].wheels.forEach(w=>w.grounded=false);
  tick();assert.equal(world.boxes[0],0);
  race.cars[0].wheels[0].grounded=true;tick();assert.equal(world.seats[0].pickups,1);
});

test('七个电脑席均能在自己的复判间隔内用错音扣接住逼近的问路线鸢',()=>{
  for(let i=1;i<=7;i++){
    const {race,world,data,course,place,use,tick}=fixture();
    race.cars.forEach((car,k)=>{car.finishMs=k===0||k===i?null:0;});
    place(i,8,.4);
    const seat=world.seats[i];seat.heldItemId='bell';seat.nextChoiceS=10;
    assert.equal(itemDecision(race,race.cars[i],course,data),false);
    use(0,'seeker');
    for(let j=0;j<60&&world.active.length;j++){
      const guard=itemDecision(race,race.cars[i],course,data);
      if(guard){assert.equal(seat.warningId,'seeker');assert.equal(seat.warningSide,-1);}
      tick(1,guard?[i]:[]);
    }
    assert.equal(seat.lastBlockId,'bell');assert.equal(seat.hits,0);assert.equal(seat.blocks,1);
    assert.equal(seat.heldItemId,'');
  }
});

test('种子 1–5 五场三圈实跑合计，七名对手都曾抢匣出手，车阵里发生过格挡',()=>{
  const course=buildCourse(data.tracks[0]),casters=new Set<number>();
  let blocks=0;
  for(let seed=1;seed<=5;seed++){
    const race=createRace(data,seed);
    while(race.phase!=='finished'){
      const drive=driveAI(race,race.cars[0],course,data);
      stepRace(race,course,data,drive,data.raceRules[0].fixedStepS);
    }
    race.items!.seats.slice(1).forEach((seat,i)=>{
      if(seat.lastUseSerial){assert.ok(seat.pickups>0);casters.add(i);}
      blocks+=seat.blocks;
    });
  }
  assert.equal(casters.size,7);assert.ok(blocks>0);
});

test('砚雨轮预警内纵向驶过墨面不会在干地打转，墨面还能拦住下一辆车',()=>{
  const {world,race,tick,place,use}=fixture();
  place(1,-1);use(0,'ink');tick(20);
  assert.equal(world.seats[1].warningId,'ink');
  for(let j=0;j<15;j++){place(1,-1+(j+1)*.5);tick();}
  assert.equal(world.seats[1].hits,0);assert.equal(world.active.length,1);
  race.cars[2].finishMs=null;place(2,-1);tick(23);
  assert.equal(world.seats[2].hits,1);assert.equal(world.seats[0].results.at(-1).target,2);
});
test('左右两件梭同时有方向预兆，各满 0.35 秒才可结算，格挡与命中分别回给出手者',()=>{
  const {race,world,tick,place,use}=fixture();
  race.cars[2].finishMs=null;place(0,13,-.9);place(2,13,.9);place(1,10);
  use(1,'seal');world.seats[0].heldItemId=world.seats[2].heldItemId='bobbin';tick(1,[0,2]);
  for(let j=0;j<21;j++){
    assert.deepEqual(world.seats[1].warnings.map(m=>m.side),[-1,1]);
    assert.equal(world.seats[1].hits+world.seats[1].blocks,0);tick();
  }
  tick(8);
  assert.equal(world.seats[0].results.at(-1).result,'block');
  assert.equal(world.seats[2].results.at(-1).result,'hit');
});
test('后置道具与电脑共用 22 米的同路追车视野，过线可见，岔路与空中车不显示',()=>{
  const {race,world,course,data,place}=fixture();
  place(0,3,.1);place(1,course.lengthM-10,-1);
  const marker=()=>rearPursuer(race,race.cars[0],course,data);
  assert.deepEqual(marker(),{index:1,distance:13,side:-1});
  world.seats[0].heldItemId='ink';assert.equal(itemDecision(race,race.cars[0],course,data),true);
  race.cars[1].feature.branch=true;assert.equal(marker(),undefined);race.cars[1].feature.branch=false;
  race.cars[1].feature.gliding=true;assert.equal(marker(),undefined);race.cars[1].feature.gliding=false;
  place(1,-19);assert.equal(marker(),undefined);
});

test('节响签在近车预警中仍前飞，越过近车后只命中仍在弹道里的车',()=>{
  const {race,world,place,use,tick}=fixture();
  place(1,5);race.cars[2].finishMs=null;place(2,17);
  use(0,'crackle');tick(38);
  assert.equal(world.seats[1].hits,0);assert.equal(world.seats[2].hits,1);
  assert.equal(world.seats[0].results.at(-1).target,2);
});
test('墨面在途时续赛，预警与命中时刻和连续驾驶一致',()=>{
  const {race,course,data,place,use,tick}=fixture();
  place(1,-1);use(0,'ink');tick(19);
  const resumed=restoreRace(serializeRace(race),data)!;
  for(let i=0;i<60;i++){
    stepItems(resumed,course,data,[],1/60);resumed.elapsedS+=1/60;tick();
    assert.deepEqual(resumed.items,race.items);
  }
  assert.equal(resumed.items!.seats[1].hits,1);
});

test('32 m/s 同线从后方追上 18 m/s 的绞风轴，在 2.2 米外亮足 0.35 秒预兆',()=>{
  for(const response of ['hold','dodge','block']){
    const {race,world,place,use,tick}=fixture();
    place(0,27);place(1,13);race.cars[1].speedMps=32;use(0,'whorl');
    let warned=-1,firstGap=0,previous=13;
    for(let i=0;i<93;i++){
      previous+=32/60;place(1,previous,response==='dodge'&&warned>=0?4:0);
      if(response==='block'&&i===warned+1&&warned>=0)use(1,'seal');else tick();
      const seat=world.seats[1];
      if(warned<0&&seat.warningId==='whorl'){
        warned=i;firstGap=world.active[0].station-previous;assert.equal(seat.warningFront,true);
      }
      if(seat.hits||seat.blocks){assert.ok(i-warned>=21);break;}
    }
    assert.ok(firstGap>2.2+14*.35,'first warning gap '+firstGap);
    assert.equal(world.seats[1].hits,response==='hold'?1:0);
    assert.equal(world.seats[1].blocks,response==='block'?1:0);
  }
});
test('问路线鸢在后车、支路车和射程外不脱手，有同路前车进入 45 米才首次出手',()=>{
  const {world,race,course,place,tick}=fixture(),seat=world.seats[0];
  place(0,course.lengthM-4);seat.heldItemId='seeker';
  function miss(){
    const previous=seat.noTargetSerial??0;tick(1,[0]);
    assert.equal(seat.noTargetSerial,previous+1);assert.equal(seat.heldItemId,'seeker');
    assert.equal(seat.lastUseSerial,0);assert.equal(seat.lastUseId,'');assert.equal(seat.pickupLockS,0);
    assert.equal(world.active.length,0);
  }
  place(1,course.lengthM-12);miss();place(1,41.1);miss();place(1,41);
  race.cars[1].feature.branch=true;miss();race.cars[1].feature.branch=false;
  race.cars[1].feature.lake=true;miss();race.cars[1].feature.lake=false;
  race.cars[1].finishMs=1;miss();race.cars[1].finishMs=null;tick(1,[0]);
  assert.equal(world.active[0].target,1);assert.equal(seat.heldItemId,'');
  assert.ok(seat.lastUseSerial>0);assert.equal(seat.lastUseId,'seeker');assert.equal(seat.noTargetSerial,5);
});
