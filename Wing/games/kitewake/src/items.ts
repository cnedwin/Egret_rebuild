import type {RaceData} from './defaults.ts';
import type {CarState,RaceState} from './state.ts';
import {clamp,sampleCourse,wrap,type Course} from './course.ts';
import {featuresFor,projectRoute,sampleBranch,sampleLake} from './course-features.ts';
import {drawItem,type ItemRow} from './item-data.ts';

export interface ThreatMarker {serial:number; id:string; side:-1|0|1; front:boolean; first:boolean; remaining:number}
export interface ToolResult {at:number; id:string; target:number; result:'hit'|'block'; serial:number}
export interface ItemSeat {
  warnings?:ThreatMarker[]; results?:ToolResult[];
  boostId?:string; shieldId?:string; decoyId?:string;
  heldItemId:string; spinS:number; shieldS:number; decoyS:number; boostS:number; inkS:number;
  pickupLockS:number; nextChoiceS:number; pendingSpin:boolean; warningSide:-1|0|1; warningId:string; warningSerial?:number; noTargetSerial?:number;
  warningFront?:boolean; warningUrgencyS?:number; lastBlockId?:string; pickedAtS?:number; lastUseAtS?:number;
  lastUseId:string; lastUseSerial:number; pickups:number; hits:number; blocks:number;
}
export interface ActiveTool {
  serial:number; id:string; owner:number; target:number; station:number; lane:number;
  x:number; z:number; yaw:number; age:number; moved:number; branch:boolean; lake:boolean;
  warnedAt:Record<number,number>; approachSides?:Record<number,-1|1>;
}
export interface ItemRaceState {seats:ItemSeat[]; boxes:number[]; active:ActiveTool[]; serial:number}
const boxLayouts=new WeakMap<Course,{rules:object,boxes:{station:number,lane:number}[]}>();
export function itemBoxLayout(course:Course,data:RaceData) {
  const r=data.raceRules[0];
  const cached=boxLayouts.get(course);
  if(cached?.rules===r)return cached.boxes;
  const boxes=r.boxRowFractions.flatMap(u=>r.boxLaneFractions.map(v=>({station:u*course.lengthM,lane:v*course.widthM})));
  boxLayouts.set(course,{rules:r,boxes});
  return boxes;
}
export function ensureItems(race:RaceState,course:Course,data:RaceData):ItemRaceState {
  if(!race.items) race.items={serial:0,active:[],boxes:itemBoxLayout(course,data).map(()=>0),seats:race.cars.map(()=>({
    heldItemId:'',spinS:0,shieldS:0,decoyS:0,boostS:0,inkS:0,pickupLockS:0,nextChoiceS:0,
    pendingSpin:false,warningSide:0,warningId:'',lastUseId:'',lastUseSerial:0,pickups:0,hits:0,blocks:0,
  }))};
  return race.items;
}
const ahead=(s:number,from:number,c:Course)=>wrap(s-from+c.lengthM*.5,c.lengthM)-c.lengthM*.5;
const flying=(c:CarState)=>Boolean(c.feature?.gliding);
const branch=(c:CarState)=>Boolean(c.feature?.branch);
export function itemPosition(c:Course,t:{branch:boolean;lake:boolean;station:number;lane:number}){
  return (t.branch?sampleBranch:t.lake?sampleLake:sampleCourse)(c,t.station,t.lane);
}
export function frontTarget(race:RaceState,i:number,c:Course,row:ItemRow) {
  const car=race.cars[i];let best=row.range||row.speed*row.duration,found=-1;
  race.cars.forEach((other,k)=>{
    if(k===i||other.finishMs!==null||branch(other)!==branch(car)||other.feature.lake!==car.feature.lake)return;
    const delta=ahead(other.stationM,car.stationM,c);
    if(delta>0&&delta<=best){best=delta;found=k;}
  });
  return found;
}
/** Shared sightline for a rear trap. Distances wrap across the start stripe. */
export function rearPursuer(race:RaceState,car:CarState,course:Course,data:RaceData){
  if(flying(car)||car.finishMs!==null||!car.wheels.some(w=>w.grounded))return;
  let found:{index:number;distance:number;side:number}|undefined;
  for(const [index,other] of race.cars.entries()){
    if(other===car||other.finishMs!==null||flying(other)||!other.wheels.some(w=>w.grounded)||
       branch(other)!==branch(car)||other.feature.lake!==car.feature.lake)continue;
    const distance=ahead(car.stationM,other.stationM,course);
    if(distance<=0||distance>=data.raceRules[0].itemTrapLookaheadM||found&&distance>=found.distance)continue;
    const lateral=other.offsetM-car.offsetM;
    found={index,distance,side:Math.abs(lateral)<.55?0:Math.sign(lateral)};
  }
  return found;
}
/** AI considers the same visible warnings, held item and track geometry as a human. */
export function itemDecision(race:RaceState,car:CarState,course:Course,data:RaceData):boolean {
  if(!race.items||car.finishMs!==null)return false;
  const i=race.cars.indexOf(car),seat=race.items.seats[i];
  if(!seat?.heldItemId||seat.spinS>0)return false;
  const row=data.items.find(r=>r.id===seat.heldItemId);if(!row)return false;
  // A visible, imminent threat can interrupt a planned cast. Harder drivers react sooner.
  const seekerWarning=(seat.warnings??[{id:seat.warningId}]).some(w=>data.items.find(r=>r.id===w.id)?.effect==='homing');
  const guard=row.effect==='shield'||row.effect==='decoy'&&seekerWarning;
  if(guard&&seat.warningId&&(seat.warningUrgencyS??Infinity)<=
      data.raceRules[0].itemWarningS/(1+race.difficulty.itemIntervalS))return true;
  if(race.elapsedS<seat.nextChoiceS)return false;
  seat.nextChoiceS=race.elapsedS+race.difficulty.itemIntervalS;
  switch(row.effect){
    case 'decoy':return seekerWarning;
    case 'shield':return !!seat.warningId||race.cars.some((c,k)=>k!==i&&c.finishMs===null&&
      branch(c)===branch(car)&&c.feature.lake===car.feature.lake&&Math.abs(ahead(c.stationM,car.stationM,course))<10);
    case 'boost':return Math.abs(sampleCourse(course,car.stationM+3).curvature)<.055;
    case 'ink':case 'tripwire':return !!rearPursuer(race,car,course,data);
    default:{
      const t=frontTarget(race,i,course,row);
      return t>=0&&(row.effect==='homing'||Math.abs(race.cars[t].offsetM-car.offsetM)<row.radius);
    }
  }
}
export function itemLane(race:RaceState,car:CarState,course:Course,data:RaceData,normalLane:number):number {
  if(!race.items)return normalLane;
  const idx=race.cars.indexOf(car),s=race.items.seats[idx];
  if(!s||s.shieldS>0||s.decoyS>0&&data.items.find(r=>r.id===s.warningId)?.effect==='homing')return normalLane;
  if(s.warningId)return clamp(car.offsetM-(s.warningSide||1)*2.8,1-course.widthM*.5,course.widthM*.5-1);
  if(s.heldItemId||flying(car))return normalLane;
  const boxes=itemBoxLayout(course,data);
  let best=Infinity,lane=normalLane;
  boxes.forEach((b,k)=>{
    const distance=ahead(b.station,car.stationM,course);
    if(race.items!.boxes[k]>0||distance<0||distance>12)return;
    const score=Math.abs(b.lane-normalLane)+distance*.1;
    if(score<best){best=score;lane=b.lane;}
  });
  return lane;
}
function useItem(race:RaceState,i:number,course:Course,data:RaceData) {
  const world=race.items!,car=race.cars[i],seat=world.seats[i],row=data.items.find(r=>r.id===seat.heldItemId);
  if(!row||seat.spinS>0||car.finishMs!==null)return;
  if((row.effect==='tripwire'||row.effect==='ink')&&(flying(car)||!car.wheels.some(w=>w.grounded)))return;
  const target=row.effect==='homing'?frontTarget(race,i,course,row):-1;
  if(row.effect==='homing'&&target<0){
    seat.noTargetSerial=(seat.noTargetSerial??0)+1;
    return;
  }
  seat.heldItemId='';seat.pickupLockS=data.raceRules[0].itemPickupLockS;
  seat.lastUseId=row.id;seat.lastUseSerial=++world.serial;seat.lastUseAtS=race.elapsedS;
  switch(row.effect){
    case 'boost':seat.boostId=row.id;seat.boostS=row.duration;return;
    case 'shield':seat.shieldId=row.id;seat.shieldS=row.duration;return;
    case 'decoy':seat.decoyId=row.id;seat.decoyS=row.duration;return;
  }
  const station=car.stationM-(row.effect==='tripwire'?row.range:0),p=itemPosition(course,{...car.feature,station,lane:car.offsetM});
  world.active.push({serial:world.serial,id:row.id,owner:i,target,station,lane:car.offsetM,x:p.x,z:p.z,
    yaw:car.yaw,branch:branch(car),lake:car.feature.lake,age:0,moved:0,warnedAt:{}});
}
function applyHit(race:RaceState,k:number,row:ItemRow,data:RaceData) {
  const car=race.cars[k],seat=race.items!.seats[k],r=data.raceRules[0];
  if(row.effect==='homing'&&seat.decoyS>0){seat.decoyS=0;seat.lastBlockId=seat.decoyId??data.items.find(r=>r.effect==='decoy')?.id;seat.blocks++;return 'block' as const;}
  if(seat.shieldS>0){seat.shieldS=0;seat.lastBlockId=seat.shieldId??data.items.find(r=>r.effect==='shield')?.id;seat.blocks++;return 'block' as const;}
  if(car.protectionS>0||seat.spinS>0||seat.pendingSpin)return;
  seat.hits++;seat.inkS=Math.max(seat.inkS,row.splashS);car.protectionS=r.itemImmunityS;
  if(flying(car)){car.speedMps*=r.itemAirRetention;seat.pendingSpin=true;}
  else {seat.spinS=r.itemSpinS;car.speedMps*=r.itemHitRetention;}
  return 'hit' as const;
}
function expose(tool:ActiveTool,k:number,race:RaceState,front:boolean,arrivalS:number,noticeS:number) {
  const seat=race.items!.seats[k],car=race.cars[k];
  const sides=tool.approachSides??={};
  const delta=tool.lane-car.offsetM;
  if(Math.abs(delta)>.08 || !sides[k])sides[k]=delta<0?-1:1;
  const first=tool.warnedAt[k]===undefined;
  if(first){tool.warnedAt[k]=tool.age;seat.warningSerial=(seat.warningSerial??0)+1;}
  const remaining=Math.max(0,arrivalS,noticeS-(tool.age-tool.warnedAt[k]));
  (seat.warnings??=[]).push({serial:tool.serial,id:tool.id,side:Math.abs(delta)<.08?0:sides[k],front,first,remaining});
  if(seat.warningId && remaining>=seat.warningUrgencyS)return;
  seat.warningFront=front;seat.warningUrgencyS=remaining;
  seat.warningId=tool.id;seat.warningSide=sides[k];
}
function stepTool(tool:ActiveTool,race:RaceState,course:Course,data:RaceData,dt:number):boolean {
  const row=data.items.find(r=>r.id===tool.id);if(!row)return false;
  const r=data.raceRules[0], homing=row.effect==='homing',straight=row.effect==='straight';
  const trap=row.effect==='ink'||row.effect==='tripwire';tool.age+=dt;
  const oldS=tool.station;
  let travel=row.speed*dt;
  if(homing){
    const t=race.cars[tool.target];
    if(!t||t.finishMs!==null||branch(t)!==tool.branch||t.feature.lake!==tool.lake)return false;
    const d=ahead(t.stationM,tool.station,course);
    if(d < -row.radius || d>row.range)return false;
    travel=Math.min(travel,Math.max(0,d));
    tool.lane+=clamp(t.offsetM-tool.lane,-r.seekerLateralMps*dt,r.seekerLateralMps*dt);
  }
  if(straight){
    tool.x+=Math.sin(tool.yaw)*row.speed*dt;tool.z+=Math.cos(tool.yaw)*row.speed*dt;
    const p=projectRoute(course,{...race.cars[tool.owner].feature,branch:tool.branch,lake:tool.lake},tool.x,tool.z,tool.station);
    tool.station=p.stationM;tool.lane=p.offsetM;
    if(Math.abs(tool.lane)>course.widthM/2+.5)return false;
  }else if(row.effect==='ink'){
    tool.station-=Math.min(row.speed*dt,Math.max(0,row.range-tool.moved));
  }else if(!trap)tool.station+=travel;
  tool.moved+=straight?row.speed*dt:Math.abs(tool.station-oldS);
  if(homing && featuresFor(course).obstacles.some(o=>o.branch===tool.branch&&!race.brokenObstacles.includes(o.id)
    &&Math.abs(ahead(o.stationM,tool.station,course))<.8&&Math.abs(o.offsetM-tool.lane)<1.1))return false;
  if((!trap&&row.range>0&&tool.moved>row.range)||(row.duration>0&&tool.age>row.duration+(trap?row.delay+(row.effect==='ink'?row.range/row.speed:0):0)))return false;
  // Notice follows each moving footprint independently until contact or escape.
  const toolStationSpeed=!trap&&dt>0?(tool.station-oldS)/dt:0;
  const contacts:{k:number; distance:number}[]=[];
  for(let k=0;k<race.cars.length;k++){
    const car=race.cars[k];
    if(k===tool.owner||car.finishMs!==null||branch(car)!==tool.branch||car.feature.lake!==tool.lake||homing&&k!==tool.target||!homing&&flying(car)){
      delete tool.warnedAt[k];continue;
    }
    const d=ahead(car.stationM,tool.station,course),side=car.offsetM-tool.lane;
    const distance=Math.hypot(d,side);
    // d is signed from the tool to the kart. A faster kart can close a gap from behind.
    const closingSpeed=Math.sign(d)*(toolStationSpeed-car.speedMps);
    const halfLength=row.effect==='tripwire'?.65:row.radius;
    const gap=Math.max(0,Math.abs(d)-halfLength);
    const arrivalS=gap===0?0:closingSpeed>0?gap/closingSpeed:Infinity;
    const withinWarning=Math.abs(side)<row.radius+r.itemWarningMarginM&&arrivalS<=r.itemWarningS+.18;
    const cross=row.effect==='tripwire'?Math.abs(d)<=.65&&Math.abs(side)<=row.radius:distance<=row.radius;
    const visible=cross||withinWarning||homing&&distance<row.radius+row.speed*(r.itemWarningS+.18);
    if(visible){
      expose(tool,k,race,d<=0,Number.isFinite(arrivalS)?arrivalS:Math.max(0,distance-row.radius)/Math.max(1,row.speed),r.itemWarningS);
    }else delete tool.warnedAt[k];
    if(cross&&tool.age-tool.warnedAt[k]+1e-9>=r.itemWarningS&&tool.age>=row.delay&&(row.effect!=='ink'||tool.moved>=row.range-1e-6))contacts.push({k,distance});
  }
  if(!contacts.length)return true;
  const k=contacts.sort((a,b)=>a.distance-b.distance)[0].k;
  const result=applyHit(race,k,row,data);
  if(result){
    const owner=race.items!.seats[tool.owner];
    (owner.results??=[]).push({serial:tool.serial,id:tool.id,target:k,result,at:race.elapsedS});
  }
  return false;
}
export function stepItems(race:RaceState,course:Course,data:RaceData,inputs:ReadonlyArray<{item?:boolean}>,dt:number) {
  const world=ensureItems(race,course,data),r=data.raceRules[0],boxes=itemBoxLayout(course,data);
  for(let k=0;k<world.boxes.length;k++)world.boxes[k]=Math.max(0,world.boxes[k]-dt);
  for(let i=0;i<race.cars.length;i++){
    const car=race.cars[i],s=world.seats[i];
    for(const key of ['spinS','shieldS','decoyS','boostS','inkS','pickupLockS'] as const)s[key]=Math.max(0,s[key]-dt);
    (s.warnings??=[]).length=0;
    if(s.results?.length)s.results=s.results.filter(result=>race.elapsedS-result.at<2);
    s.warningId='';s.warningSide=0;s.warningUrgencyS=0;s.warningFront=false;
    if(s.pendingSpin&&!flying(car)){s.spinS=r.itemSpinS;s.pendingSpin=false;car.protectionS=r.itemImmunityS;}
    if(car.finishMs!==null)continue;
    if(inputs[i]?.item)useItem(race,i,course,data);
  }
  // Resolve shared and overlapping baskets together. One chassis can fill only one slot.
  const claims:{i:number;k:number;distance:number}[]=[];
  for(const [i,car] of race.cars.entries()){
    const s=world.seats[i];
    if(car.finishMs!==null||flying(car)||!car.wheels.some(w=>w.grounded)||s.heldItemId||s.pickupLockS>0||s.spinS>0)continue;
    for(const [k,b] of boxes.entries()){
      if(world.boxes[k]>0||Math.abs(ahead(car.stationM,b.station,course))>r.boxRadiusM+.5)continue;
      const p=sampleCourse(course,b.station,b.lane),distance=Math.hypot(car.x-p.x,car.z-p.z);
      if(distance<=r.boxRadiusM&&Math.abs(car.y-p.y)<=r.boxRadiusM)claims.push({i,k,distance});
    }
  }
  claims.sort((a,b)=>a.distance-b.distance||race.cars[a.i].grid-race.cars[b.i].grid||a.k-b.k);
  for(const {i,k} of claims){
    const s=world.seats[i],car=race.cars[i];
    if(world.boxes[k]>0||s.heldItemId)continue;
    race.randomState=(Math.imul(1664525,race.randomState)+1013904223)>>>0;
    s.heldItemId=drawItem(data.items,car.position,race.randomState/4294967296,r);
    s.pickups++;s.pickedAtS=race.elapsedS;world.boxes[k]=r.boxCooldownS;
  }
  world.active=world.active.filter(tool=>stepTool(tool,race,course,data,dt));
}
