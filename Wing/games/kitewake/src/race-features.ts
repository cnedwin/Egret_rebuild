import type {CarState,RaceState} from './state.ts';
import type {RaceData} from './defaults.ts';
import {angleDelta,clamp,wrap,sampleCourse,type Course} from './course.ts';
import {featuresFor,sampleRoute,projectRoute,lakeDeckWidth,sampleBank,stripHalfWidth,type FeatureState} from './course-features.ts';

export function boostEnvelope(car:CarState,data:RaceData,wind:boolean|string=false){
  const f=car.feature,r=data.raceRules[0],tier=f.driftBoostS>0?data.driftTiers.find(row=>row.tier===f.lastTier):undefined;
  const reed=wind?data.items.find(row=>wind===true?row.effect==='boost':row.id===wind):undefined;
  return {factor:Math.max(tier?.topFactor??1,f.stripBoostS>0?r.stripTop:1,reed?.topFactor??1),
    push:Math.max(tier?.extraAccel??0,f.stripBoostS>0?r.stripAccel:0,reed?.extraAccel??0)};
}
export function driftStep(car:CarState,data:RaceData,held:boolean,turn:number,dt:number,spin=false,trim=false){
  const f=car.feature,r=data.raceRules[0];
  f.driftBoostS=Math.max(0,f.driftBoostS-dt);f.stripBoostS=Math.max(0,f.stripBoostS-dt);
  const ground=car.wheels.filter(w=>w.grounded).length>=2;
  const eligible=!f.gliding&&!spin&&ground&&car.speedMps>=r.driftMinSpeed;
  if(!held && f.driftHeld && f.driftTier>0 && eligible){
    const tier=data.driftTiers.find(row=>row.tier===f.driftTier);
    if(tier){f.lastTier=tier.tier;f.driftBoostS=tier.durationS;f.driftReleased++;}
  }
  if(held&&eligible&&!trim&&Math.abs(turn)>=r.driftSteer){
    const side=Math.sign(turn);
    if(f.driftSide && side!==f.driftSide)f.chargeS=0;
    f.driftSide=side;
    f.chargeS+=dt;f.driftGraceS=0;
    f.driftTier=data.driftTiers.reduce((v,row)=>f.chargeS+1e-9>=row.thresholdS?Math.max(v,row.tier):v,0);
  } else {
    f.driftGraceS=Math.min(r.driftGraceS+1,f.driftGraceS+dt);
    // A thumb can still be holding drift as the shoulder guard unwinds the wheel.
    // Bank only an earned tier. No extra charge or extended partial progress.
    const grace=trim&&f.driftTier>0?r.driftGraceS*3:r.driftGraceS;
    if(!held||!eligible||f.driftGraceS>grace+1e-9){f.chargeS=0;f.driftTier=0;f.driftSide=0;}
  }
  f.driftHeld=held;
}
export function featureWidth(c:Course,f:FeatureState,data:RaceData){
  return f.branch?data.raceRules[0].branchWidthM:f.lake?9:c.widthM;
}
export interface RoadPose {stationM:number;offsetM:number;yaw:number;grounded?:number}
// First fraction of a swept segment inside a rectangle in route coordinates.
function entryTime(s:number,d:number,endS:number,endD:number,near:number,far:number,left:number,right:number){
  let enter=0,leave=1;
  for(const [start,delta,min,max] of [[s,endS-s,near,far],[d,endD-d,left,right]]){
    if(Math.abs(delta)<1e-9){if(start<min||start>max)return Infinity;continue;}
    const a=(min-start)/delta,b=(max-start)/delta;
    enter=Math.max(enter,Math.min(a,b));leave=Math.min(leave,Math.max(a,b));
  }
  return enter<=leave?enter:Infinity;
}
function footprint(p:RoadPose,heading:number,forward:number,side:number){
  const sin=Math.sin(p.yaw-heading),cos=Math.cos(p.yaw-heading);
  return [p.stationM+forward*cos-side*sin,p.offsetM+forward*sin+side*cos];
}
export function updateCourseTriggers(race:RaceState,car:CarState,c:Course,data:RaceData,previous:number,dt:number,drive?:{throttle:number;brake:number},before?:RoadPose){
  const f=car.feature,layout=featuresFor(c),s=wrap(car.stationM,c.lengthM),r=data.raceRules[0];
  const lap=car.completedLaps,base=lap*c.lengthM;
  const cross=(station:number)=>previous<=base+station && car.stationM>=base+station && car.stationM>previous;
  if(cross(layout.branchStart)&&lap!==f.lastBranchLap){
    const entry=layout.branchSide*c.widthM*.30;
    if(Math.abs(car.offsetM-entry)<=r.branchWidthM*.5){
      f.branch=true;f.lastBranchLap=lap;car.offsetM-=entry;
    }
  }
  if(f.branch&&s>=layout.branchEnd-.15){
    f.branch=false;const p=sampleCourse(c,car.stationM);
    car.offsetM=(car.x-p.x)*p.rx+(car.z-p.z)*p.rz;
  }
  if(lap===race.lapGoal-1 && s>=layout.ramp-28 && s<layout.ramp && car.stationM>=base){
    f.lake=true;
    if(s>=layout.ramp-6&&car.wheels.some(w=>w.grounded))f.lastLakeLap=lap;
  }
  const stalledOnRamp=s>=layout.ramp-13&&s<layout.ramp&&car.speedMps<r.recoverySpeed&&drive&&drive.throttle>.3&&drive.brake===0;
  if(f.lake&&!f.gliding&&car.wheels.some(w=>w.grounded)&&drive&&drive.throttle>.3&&drive.brake===0&&
     (cross(layout.ramp-13)||stalledOnRamp))car.speedMps=Math.max(r.glideRampMin,car.speedMps);
  const bank=lap<race.lapGoal-1&&!f.branch&&!f.lake&&Math.abs(car.offsetM-layout.bankLane)<=layout.bankHalfWidth &&
    s>=layout.ramp-layout.bankRun && s<=layout.ramp+r.wheelbase+2;
  if(!bank||f.gliding)f.bankArmed=false;
  else if(s<layout.ramp && car.wheels.some(w=>w.grounded))f.bankArmed=true;
  // The suspension can unload on the crest before the axle passes the timing station.
  // Carry that measured contact-to-air edge to the lip, discarding it on any renewed contact.
  const lipZone=f.lake&&!f.gliding&&f.lastLakeLap===lap&&s>=layout.ramp-6&&s<layout.landingStart;
  if(!lipZone||car.wheels.some(w=>w.grounded))f.lakeDetached=false;
  else if(before?.grounded)f.lakeDetached=true;
  const lakeDeparture=f.lakeDetached&&s>=layout.ramp;
  const lakeLaunch=lakeDeparture&&car.speedMps>=r.ordinaryGlideMin;
  if(lakeDeparture)f.lakeDetached=false;
  const bankLaunch=f.bankArmed&&s>=layout.ramp-r.wheelbase/2&&car.speedMps>=r.ordinaryGlideMin&&car.wheels.every(w=>!w.grounded);
  if(!f.gliding&&f.lastLaunchLap!==lap&&(lakeLaunch||bankLaunch)){
    // Carry a live drift release over the low timber. Its ordinary timer still ticks
    // in flight. Only a supported landing pays out the same tailwind as a weave.
    if(bankLaunch&&f.driftBoostS>0)f.bankWind=true;
    else delete f.bankWind;
    f.lastLaunchLap=lap;
    f.gliding=true;f.bankArmed=false;f.launchY=car.y;f.launchSpeed=car.speedMps;
    f.glideDistanceM=0;f.airS=0;f.wingOpen=0;f.chargeS=0;f.driftTier=0;
  }
  if(f.lake&&!f.gliding&&s>layout.ramp+layout.gap+25)f.lake=false;
  if(!f.gliding&&car.wheels.filter(w=>w.grounded).length>=2)f.wingOpen=Math.max(0,f.wingOpen-dt/r.glideFoldS);
  if(f.gliding||f.branch||!car.wheels.some(w=>w.grounded))return;
  layout.stripStations.forEach((station,index)=>{
    const id=lap*layout.stripStations.length+index;
    const at=base+station,half=stripHalfWidth(c);
    if(f.lastStrip>=id||Math.max(previous,car.stationM)<at-2||Math.min(previous,car.stationM)>at+5)return;
    const from=before??{...car,stationM:previous};
    const h0=sampleRoute(c,f,previous).yaw,h1=sampleRoute(c,f,car.stationM).yaw;
    const hit=car.wheels.some((wheel,i)=>{
      if(!wheel.grounded)return false;
      const along=(i<2?1:-1)*r.wheelbase/2,side=(i%2===0?1:-1)*.65;
      const [x,y]=footprint(car,h1,along,side);
      const [a,b]=before?.grounded!==undefined && !(before.grounded&(1<<i))?[x,y]:footprint(from,h0,along,side);
      const t=entryTime(a,b,x,y,at,at+3,-half,half);
      if(!Number.isFinite(t))return false;
      // The low-bank takeoff overlaps the weave in plan view; tyres on its higher timber miss the weave below.
      if(!f.lake && index===1){
        const station=a+(x-a)*t,offset=b+(y-b)*t;
        if(sampleBank(c,station,offset).y>sampleCourse(c,station).y+.15)return false;
      }
      return true;
    });
    if(hit){f.lastStrip=id;f.stripBoostS=r.stripDurationS;}
  });
}
// In the rack's own frame, test both rack normals AND both kart normals. Advancing
// by separating distance / maximum closing speed cannot step past first contact.
function bodyEntry(x:number,z:number,dx:number,dz:number,yaw:number,rotation:number,
  width:number,length:number,rackWidth:number,rackDepth:number){
  const angularSpeed=Math.abs(rotation)*Math.hypot(width,length);
  let t=0;
  for(let i=0;i<60 && t<=1;i++){
    const a=yaw+t*rotation,cs=Math.cos(a),sn=Math.sin(a);
    let advance=0;
    for(const [nx,nz] of [[1,0],[0,1],[cs,-sn],[sn,cs]]){
      const position=(x+t*dx)*nx+(z+t*dz)*nz;
      const radius=rackWidth*Math.abs(nx)+rackDepth*Math.abs(nz)+
        width*Math.abs(cs*nx-sn*nz)+length*Math.abs(sn*nx+cs*nz);
      const gap=Math.abs(position)-radius;
      if(gap<=1e-7)continue;
      const closing=-Math.sign(position)*(dx*nx+dz*nz)+angularSpeed;
      if(closing<=0)return Infinity;
      advance=Math.max(advance,gap/closing);
    }
    if(!advance)return t;
    t+=advance;
  }
  return Infinity;
}
export function resolvePackObstacles(race:RaceState,c:Course,data:RaceData,cars:readonly CarState[],before:readonly RoadPose[]){
  const r=data.raceRules[0],touch=new Map<CarState,string>();
  for(const ob of featuresFor(c).obstacles){
    if(race.brokenObstacles.includes(ob.id))continue;
    const impacts:{car:CarState;time:number}[]=[];
    cars.forEach((car,i)=>{
      const f=car.feature,from=before[i],at=car.completedLaps*c.lengthM+ob.stationM;
      if(car.finishMs!==null||f.gliding||f.lake||f.branch!==ob.branch||Math.max(from.stationM,car.stationM)<at-8||Math.min(from.stationM,car.stationM)>at+8)return;
      const rack=sampleRoute(c,f,at,ob.offsetM),a=sampleRoute(c,f,from.stationM,from.offsetM),b=sampleRoute(c,f,car.stationM,car.offsetM);
      const x=a.x-rack.x,z=a.z-rack.z,dx=b.x-a.x,dz=b.z-a.z;
      const time=bodyEntry(x*rack.rx+z*rack.rz,x*rack.tx+z*rack.tz,dx*rack.rx+dz*rack.rz,dx*rack.tx+dz*rack.tz,
        from.yaw-rack.yaw,angleDelta(car.yaw,from.yaw),r.halfKartWidthM,r.halfKartLengthM,ob.halfWidth,ob.halfDepth);
      if(Number.isFinite(time))impacts.push({car,time});
    });
    impacts.sort((a,b)=>a.time-b.time||a.car.grid-b.car.grid);
    for(const {car} of impacts){
      const f=car.feature,local=wrap(car.stationM,c.lengthM);
      touch.set(car,ob.id);
      if(car.speedMps>=r.breakMinSpeed||f.driftBoostS>0||f.stripBoostS>0||!!race.items?.seats[car.rivalIndex+1]?.boostS){
        car.speedMps*=r.breakRetention;race.brokenObstacles.push(ob.id);break;
      }
      // Low-speed contact stops the nose and nudges it back toward the open side of the passage.
      if(f.obstacleTouch!==ob.id){car.speedMps*=r.restitution;car.wallHits++;car.sideSpeed+=(car.offsetM>=ob.offsetM?1:-1)*2;}
      if(local<ob.stationM && Math.abs(car.offsetM-ob.offsetM)<.92){
        car.speedMps=Math.min(car.speedMps,.4);
      }
    }
  }
  for(const car of cars)car.feature.obstacleTouch=touch.get(car)??'';
}
/** Real races cast against the same mesh as the suspension. Rules-only races use its route and board boundaries. */
export type TyreRay=(car:CarState,x:number,z:number,top:number,bottom:number)=>number|undefined;
export interface LakeLanding {kind:'deck'|'water';x:number;y:number;z:number;yaw:number;stationM:number;offsetM:number}
function tyrePosition(i:number,wheelbase:number,x:number,z:number,sn:number,cs:number){
  const along=(i<2?1:-1)*wheelbase/2,side=(i%2===0?1:-1)*.65;
  return {x:x+along*sn+side*cs,z:z+along*cs-side*sn};
}
export function tyreHeights(car:CarState,c:Course,data:RaceData,station:number,x:number,z:number,yaw:number,top:number,bottom:number,ray?:TyreRay){
  const r=data.raceRules[0],sn=Math.sin(yaw),cs=Math.cos(yaw);
  return car.wheels.map((_,i)=>{
    const {x:wx,z:wz}=tyrePosition(i,r.wheelbase,x,z,sn,cs);
    if(ray)return ray(car,wx,wz,top,bottom);
    const p=projectRoute(c,car.feature,wx,wz,station);
    const width=car.feature.lake?lakeDeckWidth(c,p.stationM):c.widthM+2*(r.shoulderM+4);
    if(!width||Math.abs(p.offsetM)>width/2)return undefined;
    const height=car.feature.lake||car.feature.branch?p.y:sampleRoute(c,car.feature,p.stationM,p.offsetM).y;
    return height<=top&&height>=bottom?height:undefined;
  });
}
export function airborneStep(car:CarState,c:Course,data:RaceData,steer:number,dt:number,hitInAir=false,ray?:TyreRay):LakeLanding|undefined{
  const f=car.feature,r=data.raceRules[0],prevX=car.x,prevY=car.y,prevZ=car.z;
  if(!f.gliding)return;
  f.airS+=dt;f.wingOpen=Math.min(1,f.airS/r.glideUnfoldS);
  car.speedMps=Math.max(f.launchSpeed*r.glideMinSpeedFactor*(hitInAir?r.itemAirRetention:1),car.speedMps-.45*dt);
  const p=sampleRoute(c,f,car.stationM),q=sampleRoute(c,f,car.stationM+.1);
  const scale=Math.max(.4,Math.hypot(q.x-p.x,q.z-p.z)/.1);
  car.stationM+=car.speedMps*dt/scale;
  const sideLimit=f.lake?3.2:c.widthM/2+r.shoulderM-r.halfKartWidthM;
  car.offsetM=clamp(car.offsetM+clamp(steer,-1,1)*r.glideSideMps*dt,-sideLimit,sideLimit);
  const next=sampleRoute(c,f,car.stationM,car.offsetM);
  car.x=next.x;car.z=next.z;car.yaw=next.yaw+steer*.06;car.steer=steer;
  f.glideDistanceM+=Math.hypot(car.x-prevX,car.z-prevZ);
  car.y=f.launchY+r.glideKick*f.airS-.5*r.glideGravity*f.airS*f.airS;
  if(f.airS*r.glideGravity<=r.glideKick)return;
  const reach=r.springTravel/3,heights=tyreHeights(car,c,data,car.stationM,car.x,car.z,car.yaw,prevY+r.radius,car.y-reach,ray);
  car.wheels.forEach((wheel,i)=>{
    const h=heights[i];wheel.grounded=h!==undefined;
    wheel.compression=h===undefined?0:clamp(h+reach-car.y,0,r.springTravel);
  });
  const hits=heights.filter((h):h is number=>h!==undefined);
  if(hits.length)car.y=Math.max(car.y,...hits);
  if(hits.length>=2){
    if(f.bankWind&&!f.lake&&!hitInAir){
      f.stripBoostS=Math.max(f.stripBoostS,r.stripDurationS);
      f.tailwindLanding=true;
    }else delete f.tailwindLanding;
    delete f.bankWind;
    f.gliding=false;f.bankFallMps=0;f.landingCount++;
    delete car.suspension;
    // At the nose or side of the pier the chassis centre can still be over the lake.
    // Place the sight between the actual supported tyres, directly on their contact plane.
    let x=0,z=0;
    heights.forEach((height,i)=>{
      if(height===undefined)return;
      const tyre=tyrePosition(i,r.wheelbase,car.x,car.z,Math.sin(car.yaw),Math.cos(car.yaw));
      x+=tyre.x;z+=tyre.z;
    });
    x/=hits.length;z/=hits.length;
    const mark=projectRoute(c,f,x,z,car.stationM);
    return {kind:'deck',x,y:hits.reduce((sum,h)=>sum+h,0)/hits.length,z,stationM:mark.stationM,offsetM:mark.offsetM,yaw:mark.yaw};
  }
  if(f.lake&&car.y<next.y-1.5)return {kind:'water',x:car.x,y:car.y,z:car.z,yaw:car.yaw,stationM:car.stationM,offsetM:car.offsetM};
}

/** The sight holds the current steering input and replays the race's fixed steps on a private copy. */
export function predictLakeLanding(car:CarState,c:Course,data:RaceData,hitInAir=false,ray?:TyreRay):LakeLanding|undefined{
  if(!car.feature.gliding||!car.feature.lake)return;
  const flight={...car,feature:{...car.feature},wheels:car.wheels.map(w=>({...w}))};
  const dt=data.raceRules[0].fixedStepS;
  for(let steps=0;steps<Math.ceil(8/dt);steps++){
    const result=airborneStep(flight,c,data,car.steer,dt,hitInAir,ray);
    if(result)return result;
  }
}

export function wallVelocity(tangent:number,normal:number,data:RaceData) {
  const r=data.raceRules[0];
  return {tangent:tangent*r.wallRetention,normal:-normal*r.restitution};
}
