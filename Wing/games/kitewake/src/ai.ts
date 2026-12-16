import {featuresFor,sampleBranch,sampleLake,sampleRoute} from './course-features.ts';
import {itemDecision,itemLane} from './items.ts';
import type {CarState,RaceState} from './state.ts';
import {randomValue} from './state.ts';
import {angleDelta,clamp,curvatureAt,wrap,type Course} from './course.ts';
import type {RaceData} from './defaults.ts';
import type {Drive} from './rules.ts';

export function maxYawRate(car:CarState, speed:number, grip:number,rules:RaceData['raceRules'][number]) {
  return car.turn*Math.PI/180*Math.min(rules.yawLimit,speed/rules.yawLowSpeed)*Math.sqrt(grip/rules.yawGripReference)/(1+speed*rules.yawSpeedFalloff);
}

export function rivalDriveFactor(gapM:number, startM:number, fullM:number, maxBonus:number) {
  return 1+clamp((gapM-startM)/Math.max(.001,fullM-startM),0,1)*maxBonus;
}

// A one-metre road sample gives every kart in that metre the same stopping-distance horizon.
const brakeCharts=new WeakMap<Course,Map<number,{rules:RaceData['raceRules'][number],limits:Float64Array}>>();
function brakingLimit(course:Course,car:CarState,rules:RaceData['raceRules'][number]){
  let station=car.stationM,index=0,chart:Float64Array|undefined;
  if(course.step===1){
    let charts=brakeCharts.get(course);
    if(!charts){charts=new Map();brakeCharts.set(course,charts);}
    let entry=charts.get(car.turn);
    if(!entry||entry.rules!==rules){
      entry={rules,limits:new Float64Array(course.points.length)};
      charts.set(car.turn,entry);
    }
    chart=entry.limits;index=Math.floor(wrap(station,course.lengthM));station=index;
    if(chart[index]>0)return chart[index];
  }
  let limit=Infinity;
  for(let ahead=2;ahead<=34;ahead+=3){
    const point=course.points[Math.floor(wrap(station+ahead,course.lengthM)/course.step)%course.points.length];
    const curve=Math.abs(point.curvature);
    if(curve<.083)continue;
    const turnSpeed=Math.min(Math.sqrt(19/curve),maxYawRate(car,14,rules.grip,rules)*.76/curve);
    limit=Math.min(limit,Math.sqrt(turnSpeed*turnSpeed+2*rules.brake*.66*Math.max(0,ahead-2)));
  }
  if(chart)chart[index]=limit;
  return limit;
}

/** All eight seats use ordinary pedals and steering. Targets stay local to the legal lane. */
export function driveAI(race: RaceState, car: CarState, course: Course, data: RaceData,showBank=false): Drive {
  if(car.finishMs!==null) return {throttle:0,brake:1,steer:0};
  const rules=data.raceRules[0], profile=data.rivals[Math.max(0,car.rivalIndex)%data.rivals.length];
  // Keep the demonstration driver's steering and corner speed fixed across the three fields.
  const skill=race.difficulty, demonstration=car.rivalIndex<0;
  const aim=demonstration?rules.aimLookaheadM:skill.aim;
  const aimError=demonstration?rules.aimErrorM:skill.aimErrorM;
  const epoch=Math.floor(race.elapsedS/rules.reactionS), phase=race.elapsedS/rules.reactionS-epoch;
  const noiseKey=race.seed*353+car.grid*104729;
  const jitter=randomValue(noiseKey+epoch)*(1-phase)+randomValue(noiseKey+epoch+1)*phase;
  const localCurve=Math.abs(curvatureAt(course,car.stationM));
  let look=aim+.12*car.speedMps;
  look=Math.min(look,Math.max(3.8,.52/Math.max(.002,localCurve)));
  let lane=profile.lane+car.laneBias+(jitter*2-1)*aimError;
  let traffic=false;
  for(const other of race.cars) {
    if(other===car || other.finishMs!==null) continue;
    // 套圈相遇也要让线。避让看同一路面上的车距，追赶仍只认可过门确认的总里程。
    if(other.feature.branch!==car.feature.branch || other.feature.lake!==car.feature.lake ||
      other.feature.gliding!==car.feature.gliding)continue;
    const delta=other.stationM-car.stationM;
    const ahead=delta<0 || delta>=course.lengthM ? wrap(delta,course.lengthM) : delta;
    if(ahead<=0 || ahead>rules.avoidanceM+2 || Math.abs(other.offsetM-lane)>1.65) continue;
    lane=other.offsetM+ (other.offsetM>0 ? -2.15:2.15);
    traffic=ahead<3 && Math.abs(other.offsetM-car.offsetM)<1.25;
    break;
  }
  lane=clamp(lane,-course.widthM/2+1.2,course.widthM/2-1.2);
  const f=car.feature,layout=featuresFor(course),s=wrap(car.stationM,course.lengthM);
  const wantsBranch=car.rivalIndex<0||profile.takeShortcut;
  const approachBranch=wantsBranch && !f.branch && s>=layout.branchStart-24 && s<layout.branchStart;
  const approachLake=car.completedLaps===race.lapGoal-1&&s>=layout.ramp-46&&s<layout.ramp-28;
  lane=itemLane(race,car,course,data,lane);
  if(localCurve>.075 && !f.branch)lane*=.35;
  if(approachBranch)lane=layout.branchSide*course.widthM*.30;
  if(f.branch)lane=clamp(profile.lane*.3,-.7,.7);
  if(f.lake||approachLake)lane=0;
  if(f.lake&&!f.gliding)look=Math.min(look,6);
  const retry=car.recoveryGate===car.nextGate && !f.branch && !f.lake;
  if(retry && !approachBranch)lane*=.45;
  // After repeatedly missing a gate, sight the road immediately ahead and keep the rear tyres planted.
  const preciseRetry=retry&&(car.recoveryAttempts??0)>=2;
  if(preciseRetry&&!approachBranch&&!approachLake){look=Math.min(look,aim*.67);lane=0;}
  // Allow one steering sweep to change lanes before the timber. With a drift boost,
  // sight far enough ahead to unwind the wheel before the rear tyres leave the lip.
  const sweepM=showBank?car.speedMps/rules.steerRate:0;
  const bank=showBank&&demonstration&&!retry&&!f.branch&&!f.lake&&car.completedLaps===0&&
    s>=layout.ramp-2*layout.bankRun-sweepM&&(f.gliding||s<=layout.ramp+3&&f.lastLaunchLap!==0);
  if(bank){lane=layout.bankLane;look=Math.max(9,2*sweepM);}
  car.aimStationM=car.stationM+look;
  let target=sampleRoute(course,f,car.aimStationM,lane);
  if(approachBranch&&s+look>=layout.branchStart)target=sampleBranch(course,car.aimStationM);
  if(approachLake&&s+look>=layout.ramp-28)target=sampleLake(course,car.aimStationM);
  const future=curvatureAt(course,car.stationM+look*1.9);
  const angle=Math.atan2(target.x-car.x,target.z-car.z);
  const distance=Math.max(3,Math.hypot(target.x-car.x,target.z-car.z));
  const needed=2*car.speedMps*Math.sin(angleDelta(angle,car.yaw))/distance;
  let steer=clamp(needed/Math.max(.12,maxYawRate(car,car.speedMps,rules.grip,rules)),-1,1);
  const curvature=Math.max(.002,Math.abs(target.curvature),Math.abs(future)*.8);
  const braking=demonstration?1:profile.braking;
  const cornerPace=demonstration?rules.cornerPace:skill.cornerPace;
  let safe=Math.min(Math.sqrt(21/curvature),maxYawRate(car,car.speedMps,rules.grip,rules)*.79/curvature)*cornerPace/braking;
  // A sharp reverse bend may sit between two steering targets. Look through the whole
  // stopping distance and work backwards from its safe speed using the available brake.
  if(!f.branch&&!f.lake){
    safe=Math.min(safe,brakingLimit(course,car,rules));
  }
  const pace=car.pace*(demonstration?rules.demonstrationPace:1+(skill.cornerPace-rules.cornerPace)*(skill.cornerPace>rules.cornerPace?1.65:.42));
  const cornerGoal=Math.min(car.top,safe)*pace*(traffic?0.86:1)*(retry?Math.max(.72,1-.06*(car.recoveryAttempts??1)):1);
  // Keep the run-up powered through the lip. It still uses the same pedals, contacts and launch speed as the player.
  const runUp=f.lake&&!f.gliding&&s>=layout.ramp-14&&s<layout.landingStart;
  const goal=runUp?Math.max(cornerGoal,rules.glideRampMin+3):cornerGoal;
  const error=goal-car.speedMps;
  // Hold ordinary steering input while cross-sliding. Correct small alternating yaw errors
  // through the steering wheel, then release the highest earned tier on a clear exit.
  if(bank&&f.gliding)steer=clamp(-car.offsetM,-1,1);
  const drift=!bank&&!preciseRetry&&!f.gliding&&!f.lake&&!f.branch&&!approachBranch&&!approachLake&&car.speedMps>=rules.driftMinSpeed&&
    (f.driftHeld?f.driftTier<3 && (f.chargeS>0 || Math.abs(steer)>.22):Math.abs(steer)>.28&&f.driftBoostS<.1);
  if(drift&&Math.abs(steer)<rules.driftSteer+.015)
    steer=(Math.sign(steer)||Math.sign(target.curvature)||1)*(rules.driftSteer+.015);
  return {steer,drift,item:itemDecision(race,car,course,data),throttle:clamp(0.45+error*0.65,0,1),brake:clamp((-error-.18)*.36,0,.9)};
}

export function driveDemo(race:RaceState,course:Course,data:RaceData,openingRound:boolean,showcaseRelease:number):Drive {
  const car=race.cars[0];
  const input=driveAI(race,car,course,data,openingRound&&race.trackId==='silk');
  const seat=race.items?.seats[0];
  if(seat?.heldItemId&&!seat.warningId&&seat.pickups===1&&race.elapsedS-seat.pickedAtS<.5)input.item=false;
  // Carry the first full charge through the last fraction of the bend using ordinary held input.
  if(openingRound && !showcaseRelease && car.feature.driftTier===3 && car.feature.driftGraceS===0 &&
    Math.abs(input.steer)>=data.raceRules[0].driftSteer){
    const top=data.driftTiers.find(t=>t.tier===3);
    if(top && car.feature.chargeS<top.thresholdS+.28)input.drift=true;
  }
  return input;
}
