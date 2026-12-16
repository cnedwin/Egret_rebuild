import {wetSurface,featuresFor,finishDrive,sampleBank,sampleRoute,projectRoute} from './course-features.ts';
import {wallVelocity,driftStep,boostEnvelope,featureWidth,airborneStep,tyreHeights,updateCourseTriggers,resolvePackObstacles,type TyreRay} from './race-features.ts';
import {itemBoxLayout,stepItems} from './items.ts';
import {restoreRace,serializeRace,type CarState,type RaceState,type WheelContact} from './state.ts';
import type {RaceData} from './defaults.ts';
import {angleDelta,clamp,projectCourse,sampleCourse,wrap,type Course} from './course.ts';
import {driveAI,maxYawRate,rivalDriveFactor} from './ai.ts';

export interface Drive {throttle:number; brake:number; steer:number;drift?:boolean;trim?:boolean;item?:boolean}
export interface VehiclePose {x:number; y:number; z:number; yaw:number; speedMps:number; wheels:WheelContact[];cap?:number;push?:number}
export interface ContactProvider {
  (car:CarState,drive:Drive,dt:number,candidate:VehiclePose):VehiclePose|void;
  tyreRay?:TyreRay;
}

export function roadGrip(data:RaceData,course:Course,stationM:number,offsetM:number,branch=false) {
  const rules=data.raceRules[0];
  if(!branch&&Math.abs(offsetM)>course.widthM/2)return rules.grassGrip;
  return wetSurface(course,stationM,offsetM,branch)?rules.wetGrip:rules.grip;
}

/** Maintain the legal order even when a car cuts across a bend or reverses over a timing plane. */
export function crossGate(race:RaceState, car:CarState, course:Course, before:{x:number;z:number;stationM:number}, dt:number) {
  if(car.finishMs!==null) return;
  if(car.feature.lake&&!car.feature.gliding&&car.feature.lastLaunchLap!==car.completedLaps){
    const f=featuresFor(course),s=wrap(car.stationM,course.lengthM);
    if(s>=f.ramp&&s<=f.landingStart+2)return;
  }
  const gates=course.track.gates;
  const required=(car.completedLaps+gates[car.nextGate])*course.lengthM;
  const last=(car.completedLaps+(car.nextGate===0 ? 0:gates[car.nextGate-1]))*course.lengthM;
  car.legalDistanceM=clamp(car.stationM,Math.min(0,last)-16,required-0.001);
  if(car.stationM<=before.stationM || Math.abs(car.stationM-required)>course.widthM+2) return;
  const gate=sampleRoute(course,car.feature,required);
  const from=(before.x-gate.x)*gate.tx+(before.z-gate.z)*gate.tz;
  const to=(car.x-gate.x)*gate.tx+(car.z-gate.z)*gate.tz;
  if(from>1e-8 || to<0 || to-from<1e-9) return;
  const fraction=clamp(-from/(to-from),0,1);
  const lateral=(before.x+(car.x-before.x)*fraction-gate.x)*gate.rx+(before.z+(car.z-before.z)*fraction-gate.z)*gate.rz;
  if(Math.abs(lateral)>(car.feature.branch?1.8:car.feature.lake?4.5:course.widthM/2)) return;
  delete car.recoveryGate;delete car.recoveryAttempts;
  car.gatesPassed++; car.nextGate++;
  car.legalDistanceM=car.stationM;
  if(car.nextGate!==gates.length) return;
  car.nextGate=0; car.completedLaps++;
  if(car.completedLaps===race.lapGoal-1)race.rampRaisedAtS??=race.elapsedS+dt*fraction;
  if(car.completedLaps===race.lapGoal) {
    car.finishMs=Math.round((race.elapsedS+dt*fraction)*1000);
    car.legalDistanceM=race.lapGoal*course.lengthM;
    finishDrive(car.feature);
  }
}

/** Resolve in the wall's local frame, preserving tangent speed and reflecting the incoming normal. */
function pinToCourse(car:CarState,course:Course,stationM:number,offsetM:number,keepHeight=false) {
  const p=sampleRoute(course,car.feature,stationM,offsetM);
  car.x=p.x;if(!keepHeight)car.y=p.y;car.z=p.z;car.stationM=stationM;car.offsetM=offsetM;
}
function coastFinisher(car:CarState,course:Course,dt:number,fieldSize:number){
  // Earlier finishers take the far bays, leaving a free approach to each following bay.
  const finish=car.completedLaps*course.lengthM,stop=finish+20+(fieldSize-car.position)*3.2;
  const left=Math.max(0,stop-car.stationM);
  if(left<.02){car.speedMps=0;return;}
  const speed=Math.min(Math.sqrt(2*7*left),Math.max(4,car.speedMps-2.5*dt));
  const distance=Math.min(left,speed*dt),lane=(car.position%2?1:-1)*(course.widthM/2-1.05);
  const offset=car.offsetM+clamp(lane-car.offsetM,-distance*.19,distance*.19);
  pinToCourse(car,course,car.stationM+distance,offset);
  car.yaw=sampleCourse(course,car.stationM).yaw;car.speedMps=distance>=left?0:speed;car.steer=0;
}
export function coastAfterRace(race:RaceState,course:Course,data:RaceData,dt:number){
  for(const car of race.cars)if(car.finishMs!==null)coastFinisher(car,course,dt,data.raceRules[0].fieldSize);
  carContacts(race,course,data);
}
function rescue(race:RaceState,car:CarState,course:Course,data:RaceData) {
  const r=data.raceRules[0], gates=course.track.gates;
  const previous=(car.completedLaps+(car.nextGate===0?0:gates[car.nextGate-1]))*course.lengthM;
  const f=car.feature,layout=featuresFor(course),base=car.completedLaps*course.lengthM;
  let local=previous-base+.45;
  delete f.bankWind;
  f.branch=false;f.gliding=false;f.lake=false;f.wingOpen=0;f.bankArmed=false;f.bankFallMps=0;f.lakeDetached=false;
  if(car.completedLaps===race.lapGoal-1){
    // A checkpoint may lie on the approach, or even in the unsupported part of the crossing.
    // Keep its gate credit, but place a kart from the latter on the last supported approach.
    const flown=local>=layout.ramp&&f.lastLaunchLap===car.completedLaps;
    if(!flown&&local>=layout.ramp)local=layout.ramp-13.5;
    // Once the flight is complete the supported low-bank lane also services these timing gates.
    f.lake=!flown && local>=layout.ramp-28 && local<layout.ramp+layout.gap+25;
    if(local<layout.ramp){f.lastLaunchLap=-1;f.lastLakeLap=-1;}
  }
  f.progressMarker=base+local;f.noProgressS=0;
  pinToCourse(car,course,base+local,clamp(car.laneBias,-1,1));
  car.yaw=sampleRoute(course,f,car.stationM).yaw;car.speedMps=r.recoverySpeed;
  car.sideSpeed=0;car.blockedS=0;car.protectionS=r.protectionS;car.wallSide=0;car.rescues++;
  car.recoveryAttempts=(car.recoveryGate===car.nextGate?(car.recoveryAttempts??1):0)+1;car.recoveryGate=car.nextGate;
}
function advanceVehicle(race:RaceState,car:CarState,course:Course,data:RaceData,drive:Drive,dt:number,contact?:ContactProvider) {
  const r=data.raceRules[0],f=car.feature,width=featureWidth(course,f,data);
  const seat=race.items?.seats[car.rivalIndex+1];
  const spin=(seat?.spinS??0)>0;
  if(spin)drive={...drive,steer:0,throttle:0,brake:0,drift:false};
  car.steer+=clamp(drive.steer-car.steer,-dt*r.steerRate,dt*r.steerRate);
  driftStep(car,data,!!drive.drift,car.steer,dt,spin,drive.trim);
  car.protectionS=Math.max(0,car.protectionS-dt);
  if(f.gliding){
    const landing=airborneStep(car,course,data,drive.steer,dt,seat?.pendingSpin,contact?.tyreRay);
    if(landing?.kind==='water'){
      f.lastLaunchLap=-1;rescue(race,car,course,data);
    }
    return;
  }
  const boost=boostEnvelope(car,data,(seat?.boostS??0)>0&&(seat.boostId??true));
  const grass=Math.abs(car.offsetM)>width/2;
  car.offRoadS=grass?car.offRoadS+dt:0;
  const grip=roadGrip(data,course,car.stationM,car.offsetM,f.branch);
  const cap=car.top*boost.factor*(car.offRoadS>=r.grassGraceS?r.grassTop:1);
  const throttle=clamp(drive.throttle,0,1), brake=clamp(drive.brake,0,1);
  const acceleration=car.accel*car.driveFactor*throttle+boost.push-r.brake*brake-(throttle===0?r.coast:0);
  let speed=Math.max(0,car.speedMps+acceleration*dt);
  if(speed>cap) speed=Math.max(cap,car.speedMps-(r.brake*r.overSpeedBrake+brake*r.brake)*dt);
  const yawRate=car.steer*maxYawRate(car,speed,grip,r), yaw=car.yaw+yawRate*dt;
  const vel=(speed+car.speedMps)*.5, midYaw=(car.yaw+yaw)*.5;
  car.sideSpeed*=Math.exp(-grip*(f.chargeS>0?r.driftRearGrip:1)*r.sideDamping*dt);
  if(f.chargeS>0)car.sideSpeed-=yawRate*speed*r.driftSlide*dt;
  const x=car.x+(Math.sin(midYaw)*vel+Math.cos(midYaw)*car.sideSpeed)*dt;
  const z=car.z+(Math.cos(midYaw)*vel-Math.sin(midYaw)*car.sideSpeed)*dt;
  const previousRoad=sampleRoute(course,f,car.stationM);
  const nextRoad=sampleRoute(course,f,car.stationM+vel*dt*Math.cos(angleDelta(midYaw,previousRoad.yaw)));
  const wheels=car.wheels.map((_,i)=>({
    grounded:true,compression:clamp(r.springTravel/3+(i%2===0?-1:1)*yawRate*speed*r.rollLoad+(i<2?-1:1)*acceleration*r.pitchLoad,0,r.springTravel)
  }));
  const candidate:VehiclePose={x,y:nextRoad.y,z,yaw,speedMps:speed,wheels,cap,push:boost.push};
  const layout=featuresFor(course);
  const local=wrap(car.stationM,course.lengthM);
  if(!contact&&f.lake&&local>=layout.ramp-3){
    const station=car.stationM+vel*dt*Math.cos(angleDelta(midYaw,previousRoad.yaw));
    const heights=tyreHeights(car,course,data,station,x,z,yaw,car.y+r.radius,-Infinity);
    f.bankFallMps+=r.gravity*dt;
    const fall=car.y-f.bankFallMps*dt,support=Math.max(...heights.map(h=>h??-Infinity));
    candidate.y=Math.max(fall,support);
    if(support>=fall)f.bankFallMps=0;
    wheels.forEach((wheel,i)=>{
      const h=heights[i];wheel.grounded=h!==undefined&&candidate.y-h<=r.springTravel;
      if(!wheel.grounded)wheel.compression=0;
    });
  }
  if(!contact&&!f.branch&&!f.lake&&Math.abs(wrap(car.stationM,course.lengthM)-layout.ramp)<layout.bankRun+2&&
    Math.abs(car.offsetM-layout.bankLane)<layout.bankHalfWidth+1){
    const station=car.stationM+vel*dt*Math.cos(angleDelta(midYaw,previousRoad.yaw));
    const heights=wheels.map((_,i)=>sampleBank(course,station+(i<2?1:-1)*r.wheelbase/2,car.offsetM+(i%2===0?-.65:.65)).y);
    f.bankFallMps+=r.gravity*dt;
    const support=Math.max(...heights),fall=car.y-f.bankFallMps*dt;
    candidate.y=Math.max(fall,support);
    if(fall<=support)f.bankFallMps=0;
    wheels.forEach((wheel,i)=>{wheel.grounded=candidate.y-heights[i]!<=r.springTravel;});
  }
  const measured=contact?.(car,drive,dt,candidate);
  const p=measured||candidate;
  car.x=p.x;car.y=p.y;car.z=p.z;car.yaw=p.yaw;car.speedMps=p.speedMps;car.wheels=p.wheels;
  const road=f.branch||f.lake?projectRoute(course,f,car.x,car.z,car.stationM):projectCourse(course,car.x,car.z,car.stationM);
  car.stationM=road.stationM; car.offsetM=road.offsetM;
  const border=width/2+((f.branch||f.lake) ? .08:r.shoulderM)-r.halfKartWidthM;
  const wallSide=Math.abs(car.offsetM)>border?Math.sign(car.offsetM):0;
  if(wallSide) {
    pinToCourse(car,course,car.stationM,wallSide*border,f.lake);
    if(wallSide!==car.wallSide) {
      const delta=angleDelta(car.yaw,road.yaw), v=wallVelocity(Math.cos(delta)*car.speedMps,Math.sin(delta)*car.speedMps,data);
      car.speedMps=Math.hypot(v.tangent,v.normal);
      car.yaw=road.yaw+Math.atan2(v.normal,v.tangent);car.sideSpeed=0;car.wallHits++;
    }
    car.wallSide=wallSide;
  } else if(Math.abs(car.offsetM)<border-.12) car.wallSide=0;
  const required=(car.completedLaps+course.track.gates[car.nextGate])*course.lengthM;
  const stalled=car.speedMps<.8&&throttle>.7&&brake<.1;
  // A misaligned kart can turn circles at speed on the low landing pier. A stalled
  // route is measured by forward ground gained, independently of wheel rotation.
  if(car.stationM>=f.progressMarker+1 || ((brake>.4||throttle<=.1)&&car.speedMps<1)){
    f.progressMarker=car.stationM;f.noProgressS=0;
  }else if(!spin&&(throttle>.3||car.speedMps>2))f.noProgressS+=dt;
  const missed=car.stationM>required+2;
  const inverted=car.wheels.every(w=>!w.grounded)&&car.y<road.y-.7;
  const missedPier=f.lake&&local>=layout.ramp&&((inverted&&car.y<road.y-1.5)||
    (f.lastLaunchLap!==car.completedLaps&&local>=layout.landingStart));
  car.blockedS=stalled||missed||inverted?car.blockedS+dt:0;
  if((missedPier||car.blockedS>=r.recoveryDelayS||f.noProgressS>=r.recoveryDelayS)&&car.finishMs===null) rescue(race,car,course,data);
}

/** Positional separation and normal impulse use the same mass for a human and each opponent. */
function carContacts(race:RaceState,course:Course,data:RaceData) {
  const r=data.raceRules[0], active:string[]=[];
  for(let i=0;i<race.cars.length;i++) for(let j=i+1;j<race.cars.length;j++) {
    const a=race.cars[i], b=race.cars[j];
    if(a.feature.branch!==b.feature.branch||a.feature.lake!==b.feature.lake||a.feature.gliding||b.feature.gliding) continue;
    const along=wrap(a.stationM-b.stationM+course.lengthM/2,course.lengthM)-course.lengthM/2;
    const across=a.offsetM-b.offsetM;
    const longitudinal=2*r.halfKartLengthM-Math.abs(along), lateral=2*r.halfKartWidthM-Math.abs(across);

    // Separate touching bodies by a millimetre, but release a contact only after
    // the two bumpers have cleared each other. A sustained rub sounds just once.
    if(longitudinal<=0||lateral<=0) {
      if(longitudinal>-.28 && lateral>-.28){
        const key=i+'-'+j;
        if(race.pairContacts.includes(key))active.push(key);
      }
      continue;
    }
    const key=i+'-'+j, mass=a.mass+b.mass;
    active.push(key);
    const side=lateral<longitudinal;
    const direction=side ? Math.sign(across||1):Math.sign(along||1);
    const depth=(side?lateral:longitudinal)+.001;
    const da=direction*depth*b.mass/mass, db=-direction*depth*a.mass/mass;
    pinToCourse(a,course,a.stationM+(side?0:da),a.offsetM+(side?da:0),a.feature.lake);
    pinToCourse(b,course,b.stationM+(side?0:db),b.offsetM+(side?db:0),b.feature.lake);
    if(race.pairContacts.includes(key)) continue;
    const axis=sampleCourse(course,a.stationM), nx=side?axis.rx:axis.tx, nz=side?axis.rz:axis.tz;
    const av=(Math.sin(a.yaw)*nx+Math.cos(a.yaw)*nz)*a.speedMps;
    const bv=(Math.sin(b.yaw)*nx+Math.cos(b.yaw)*nz)*b.speedMps;
    const closing=(bv-av)*direction;
    if(closing<=0) continue;
    const impulse=closing*(1+r.restitution)/(1/a.mass+1/b.mass);
    if(side) {a.sideSpeed+=direction*impulse/a.mass;b.sideSpeed-=direction*impulse/b.mass;}
    else {a.speedMps=Math.max(0,a.speedMps+direction*impulse/a.mass);b.speedMps=Math.max(0,b.speedMps-direction*impulse/b.mass);}
    a.bodyHits++;b.bodyHits++;
  }
  race.pairContacts=active;
}
function rankCars(race:RaceState) {
  const sorted=[...race.cars].sort((a,b)=>{
    if(a.finishMs!==null || b.finishMs!==null) return (a.finishMs??Infinity)-(b.finishMs??Infinity)||a.grid-b.grid;
    return b.legalDistanceM-a.legalDistanceM || a.grid-b.grid;
  });
  sorted.forEach((c,i)=>c.position=i+1);
}
export function stepRace(race:RaceState,course:Course,data:RaceData,drive:Drive,dt:number,contact?:ContactProvider):void {
  if(race.phase==='finished'||!Number.isFinite(dt)||dt<=0) return;
  if(race.countdownS>0) {
    race.cars[0].steer=clamp(drive.steer,-1,1);
    const spent=Math.min(race.countdownS,dt);
    race.countdownS-=spent;dt-=spent;
    if(race.countdownS<1e-8) {race.countdownS=0;race.phase='racing';}
    if(dt<1e-8) return;
  }
  const step=Math.min(dt,race.limitS-race.elapsedS);
  const previous=race.cars.map(c=>({x:c.x,z:c.z,stationM:c.stationM,offsetM:c.offsetM,yaw:c.yaw,rescues:c.rescues,
    grounded:c.wheels.reduce((mask,w,i)=>w.grounded?mask|(1<<i):mask,0)}));
  const leaderM=Math.max(...race.cars.map(c=>c.legalDistanceM)), rules=data.raceRules[0];
  for(const car of race.cars){
    car.driveFactor=car.rivalIndex<0 || car.finishMs!==null ? 1 : rivalDriveFactor(
      leaderM-car.legalDistanceM,rules.catchupStartM,rules.catchupFullM,race.difficulty.catchupMax);
  }
  const inputs=race.cars.map((c,i)=>i===0?drive:driveAI(race,c,course,data));
  stepItems(race,course,data,inputs,step);
  race.cars.forEach((c,i)=>{
    if(c.finishMs!==null){coastFinisher(c,course,step,rules.fieldSize);return;}
    advanceVehicle(race,c,course,data,inputs[i],step,contact);
    if(c.rescues!==previous[i].rescues)Object.assign(previous[i],{x:c.x,z:c.z,stationM:c.stationM,offsetM:c.offsetM,yaw:c.yaw});
    updateCourseTriggers(race,c,course,data,previous[i].stationM,step,inputs[i],previous[i]);
  });
  resolvePackObstacles(race,course,data,race.cars,previous);
  carContacts(race,course,data);
  // An impact can push a nose across the stripe. Judge the complete physics step once.
  race.cars.forEach((c,i)=>crossGate(race,c,course,previous[i],step));
  race.elapsedS+=step;
  rankCars(race);
  if(race.elapsedS>=race.limitS-1e-7 || race.cars.every(c=>c.finishMs!==null)) {
    race.phase='finished';
    race.outcome=race.cars[0].finishMs!==null&&race.cars[0].position<=data.raceRules[0].podiumRank?'won':'lost';
  }
}

/** Rehydrate each playback with its own wheel integrators. Only the course and rule tables are shared. */
export function raceReplay<T extends ContactProvider|undefined>(live:RaceState,course:Course,data:RaceData,contacts:()=>T){
  type Copy={race:RaceState;contacts:T};
  const stepSeconds=data.raceRules[0].fixedStepS;
  const layout=(r:RaceState)=>JSON.stringify([r.trackId,r.difficultyId,r.routeLayout.gates,r.routeLayout.branchBarriers,
    r.lakeReachM,r.lapGoal,r.limitS,r.cars.map(c=>[c.driverId,c.vehicleId,c.partId])]);
  return {
    id:'kite/v1/'+live.trackId+'/'+live.difficultyId,
    stepSeconds,
    capture:(copy?:Copy)=>serializeRace(copy?.race??live),
    restore(raw:unknown):Copy{
      const race=restoreRace(raw,data);
      const items=race?.items;
      if(!race||layout(race)!==layout(live)||(race.phase==='finished')!==(race.outcome!=='playing')||
        !items||!Array.isArray(items.seats)||items.seats.length!==live.cars.length||
        !Array.isArray(items.boxes)||items.boxes.length!==itemBoxLayout(course,data).length||
        !items.boxes.every(Number.isFinite)||!Array.isArray(items.active)||
        !items.active.every(t=>Number.isInteger(t?.owner)&&race.cars[t.owner]&&data.items.some(row=>row.id===t.id)))
        throw Error('Incompatible race checkpoint');
      return {race,contacts:contacts()};
    },
    advance(copy:Copy,input:Drive&{look?:number}){
      if(!input||typeof input!=='object'||Array.isArray(input)||
        ![input.throttle,input.brake].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||
        !Number.isFinite(input.steer)||Math.abs(input.steer)>1||
        !Object.entries(input).every(([key,v])=>key==='look'?Number.isFinite(v)&&Math.abs(v)<=1:
          key==='item'||key==='drift'||key==='trim'?typeof v==='boolean':['throttle','brake','steer'].includes(key)))
        throw Error('Invalid race input');
      if(copy.race.phase==='finished')coastAfterRace(copy.race,course,data,stepSeconds);
      else stepRace(copy.race,course,data,input,stepSeconds,copy.contacts);
      return input.look??0;
    }
  };
}
