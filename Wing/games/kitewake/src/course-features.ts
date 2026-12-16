import {clamp, curvatureAt, sampleCourse, wrap, type Course, type RoadSample} from './course.ts';

/** Surface under a tyre, measured along and across its current route. */
export function wetSurface(c:Course,station:number,lane:number,branch:boolean){
  const u=wrap(station,c.lengthM)/c.lengthM;
  if(!branch)return Math.abs(lane)<=c.widthM/2&&c.track.wetZones.some(([a,b])=>u>=a&&u<=b);
  const patch=c.track.wetBranch;
  return !patch||u>=patch[0]&&u<=patch[1]&&lane>=patch[2]&&lane<=patch[3];
}
export function tyreFootprint(index:number,wheelbase:number,delta:number){
  const along=(index<2?1:-1)*wheelbase/2,lateral=index%2===0?.65:-.65;
  const cs=Math.cos(delta),sn=Math.sin(delta);
  return {along:along*cs-lateral*sn,across:along*sn+lateral*cs};
}


interface FeatureLayout {
  branchEntry:RoadSample; branchExit:RoadSample; branchHandle:number; lipY:number;
  branchStart:number; branchEnd:number; branchSide:number; ramp:number; gap:number;
  landingStart:number; waterwardX:number; waterwardZ:number; bankLane:number; bankHalfWidth:number; bankRun:number; bankHeight:number;
  stripStations:number[]; obstacles:{id:string;kind:string;stationM:number;offsetM:number;branch:boolean;halfWidth:number;halfDepth:number}[];
}
const layouts=new WeakMap<Course,FeatureLayout>();
export function featuresFor(c:Course):FeatureLayout {
  const cached=layouts.get(c); if(cached)return cached;
  const [a,b]=c.track.branch, [toe,gap]=c.track.ramp;
  const begin=a*c.lengthM,end=b*c.lengthM,ramp=toe*c.lengthM;
  const p=sampleCourse(c,begin),q=sampleCourse(c,end),mid=sampleCourse(c,(begin+end)/2);
  const side=Math.sign(((p.x+q.x)/2-mid.x)*mid.rx+((p.z+q.z)/2-mid.z)*mid.rz)||-1;
  const [lane,width,run,height]=c.track.bankRamp;
  const [front,back]=c.track.branchBarriers;
  const heading=sampleCourse(c,ramp+gap*.35),reach=c.track.lakeReachM;
  const kinds=c.track.barrierKinds;
  function barrier(index:number,id:string,stationM:number,offsetM:number){
    const kind=kinds[index];
    return {id,kind,stationM,offsetM,branch:index<2,halfWidth:kind==='basket'?.68:1.07,halfDepth:kind==='basket'?.52:.14};
  }
  const branchEntry=sampleCourse(c,begin,side*c.widthM*.30),branchExit=sampleCourse(c,end,side*c.widthM*.27);
  const branchHandle=Math.min((end-begin)*.23,Math.hypot(branchExit.x-branchEntry.x,branchExit.z-branchEntry.z)*.30);
  const val={branchEntry,branchExit,branchHandle,lipY:sampleCourse(c,ramp).y,waterwardX:-reach*heading.rx,waterwardZ:-reach*heading.rz,landingStart:ramp+gap,branchStart:begin,branchEnd:end,branchSide:side,ramp,gap,bankLane:lane*c.widthM,bankHalfWidth:width/2,
    bankRun:run,bankHeight:height,stripStations:[end+5,ramp-11],obstacles:[
    barrier(0,'branch-front',begin+(end-begin)*front[0],front[1]),
    barrier(1,'branch-back',begin+(end-begin)*back[0],back[1]),
    barrier(2,'main-outer',.46*c.lengthM,2.5)]};
  layouts.set(c,val);
  // Measure the clear water in world metres. Curved lake lanes can be much shorter than their timing stations.
  let metres=0,previous=sampleLake(c,ramp);
  for(let at=ramp+.25;at<=ramp+gap+12;at+=.25){
    const q=sampleLake(c,at);
    metres+=Math.hypot(q.x-previous.x,q.z-previous.z);previous=q;
    if(metres>=20){val.landingStart=at;break;}
  }
  return val;
}
function routeCenter(c:Course,f:FeatureLayout,at:number,kind:'branch'|'lake'){
  const from=kind==='branch'?f.branchStart:f.ramp-28;
  const end=kind==='branch'?f.branchEnd:f.ramp+f.gap+25;
  if(kind==='branch'){
    const a=f.branchEntry,b=f.branchExit;
    // The shortcut is physically the chord across the bend. Its timing stations interpolate
    // between the same entry and exit as the long route, independently of physical length.
    if(at<from||at>end){
      const bound=at<from?a:b,dist=at-(at<from?from:end);
      return {x:bound.x+dist*bound.tx,z:bound.z+dist*bound.tz,y:bound.y+.08};
    }
    const t=clamp((at-from)/(end-from),0,1),handle=f.branchHandle;
    const u=1-t, m=u*u*u+3*u*u*t,n=3*u*t*t+t*t*t;
    return {x:m*a.x+n*b.x+3*u*u*t*handle*a.tx-3*u*t*t*handle*b.tx,
      z:m*a.z+n*b.z+3*u*u*t*handle*a.tz-3*u*t*t*handle*b.tz,y:a.y+(b.y-a.y)*t+.08};
  }
  // All stations route the final lap onto the lake-facing side of the causeway.
  const smooth=(v:number)=>{const u=clamp(v,0,1);return u*u*(3-2*u);};
  const p=sampleCourse(c,at),safeWidth=Math.min(12,.55/Math.max(.001,Math.abs(p.curvature)));
  const across=smooth((at-from)/28)*smooth((end-at)/25);
  const side=-safeWidth*across;
  // Push the lip past the shallow shelf, then merge along a longer arc so the
  // driver has room to straighten before the next bend.
  const offshoreBlend=smooth((at-from)/28)*smooth((end-at)/(25+f.gap*.7));
  const yLip=f.lipY;
  const deck=yLip-.74;
  const height=at<f.ramp ? p.y+3.60*smooth((at-(f.ramp-14))/14) :
    deck+(p.y-deck)*smooth((at-f.ramp-f.gap)/25);
  return {x:p.x+side*p.rx+f.waterwardX*offshoreBlend,z:p.z+side*p.rz+f.waterwardZ*offshoreBlend,y:height};
}
function routeSample(c:Course,station:number,offset:number,kind:'branch'|'lake'):RoadSample{
  const f=featuresFor(c),s=wrap(station,c.lengthM);
  const from=kind==='branch'?f.branchStart:f.ramp-28,end=kind==='branch'?f.branchEnd:f.ramp+f.gap+25;
  if(s<from-8||s>end+8)return sampleCourse(c,station,offset);
  const p=routeCenter(c,f,s,kind),a=routeCenter(c,f,s-.12,kind),b=routeCenter(c,f,s+.12,kind);
  const yaw=Math.atan2(b.x-a.x,b.z-a.z), tx=Math.sin(yaw),tz=Math.cos(yaw);
  return {x:p.x+tz*offset,z:p.z-tx*offset,y:p.y,tx,tz,rx:tz,rz:-tx,yaw,curvature:curvatureAt(c,s)};
}
export const sampleBranch=(c:Course,s:number,d=0)=>routeSample(c,s,d,'branch');
export const sampleLake=(c:Course,s:number,d=0)=>routeSample(c,s,d,'lake');
/** Only these two strips contain timber. The interpolated route over the water is a steering guide. */
export function lakeDeckWidth(c:Course,station:number){
  const f=featuresFor(c),s=wrap(station,c.lengthM);
  if(s>=f.ramp-30&&s<f.ramp)return 9;
  if(s>=f.landingStart&&s<=f.ramp+f.gap+27)return 7;
  return 0;
}
export function stripHalfWidth(course:Course){return course.widthM*.35;}

/** Both routes share the race's damaged props. Only barriers on the chord belong on its sign. */
export function reedBarriersAhead(course:Course,broken:readonly string[]){
  return featuresFor(course).obstacles.filter(ob=>ob.branch&&!broken.includes(ob.id)).length;
}
/** The low-bank jump has an approach, a lip and a lower, continuous runout.
 * The same heights generate the painted boards, tyre-ray mesh and headless contacts. */
export function sampleBank(c:Course,s:number,d=0):RoadSample{
  const p=sampleCourse(c,s,d),f=featuresFor(c),rel=wrap(s,c.lengthM)-f.ramp;
  if(Math.abs(d-f.bankLane)>f.bankHalfWidth+.0001 || rel < -f.bankRun || rel>f.bankRun)return p;
  if(rel<0)p.y+=f.bankHeight*(1+rel/f.bankRun);
  else p.y+=f.bankHeight*.17*(1-rel/f.bankRun);
  return p;
}
export interface FeatureState {
  driftSide:number;
  bankWind?:boolean;
  /** Outcome of the last touchdown, shared by live play and replay. */
  tailwindLanding?:boolean;
  bankArmed:boolean; bankFallMps:number;lakeDetached:boolean;
  branch:boolean; lake:boolean; driftTier:number; chargeS:number; driftGraceS:number; driftHeld:boolean;
  driftBoostS:number; lastTier:number; stripBoostS:number; lastStrip:number;
  gliding:boolean; airS:number; wingOpen:number; glideDistanceM:number; launchY:number; launchSpeed:number;
  lastBranchLap:number; lastLakeLap:number; lastLaunchLap:number; progressMarker:number; noProgressS:number; obstacleTouch:string; driftReleased:number; landingCount:number;
}
export function newFeatures():FeatureState{
  return {driftSide:0,bankArmed:false,bankFallMps:0,lakeDetached:false,branch:false,lake:false,driftTier:0,chargeS:0,driftGraceS:0,driftHeld:false,driftBoostS:0,lastTier:0,
    stripBoostS:0,lastStrip:-1,gliding:false,airS:0,wingOpen:0,glideDistanceM:0,launchY:0,launchSpeed:0,
    lastBranchLap:-1,lastLakeLap:-1,lastLaunchLap:-1,progressMarker:-16,noProgressS:0,obstacleTouch:'',driftReleased:0,landingCount:0};
}
export function finishDrive(f:FeatureState){
  f.chargeS=0;f.driftTier=0;f.driftSide=0;f.driftHeld=false;f.driftGraceS=0;
  delete f.bankWind;
  f.driftBoostS=0;f.stripBoostS=0;
}
export function sampleRoute(c:Course,f:FeatureState,s:number,d=0){
  return f.branch?sampleBranch(c,s,d):f.lake?sampleLake(c,s,d):sampleBank(c,s,d);
}
export function projectRoute(c:Course,f:FeatureState,x:number,z:number,previous:number){
  // A short Newton projection keeps steering and drift in world coordinates, including on the chord.
  const layout=featuresFor(c),kind=f.branch?'branch':'lake';
  const from=kind==='branch'?layout.branchStart:layout.ramp-28,end=kind==='branch'?layout.branchEnd:layout.ramp+layout.gap+25;
  function center(at:number){
    const s=wrap(at,c.lengthM);
    return (f.branch||f.lake)&&s>=from-8&&s<=end+8?routeCenter(c,layout,s,kind):sampleCourse(c,at);
  }
  let station=previous;
  for(let i=0;i<3;i++){
    const p=center(station),next=center(station+.08);
    const dx=(next.x-p.x)/.08,dz=(next.z-p.z)/.08;
    station+=clamp(((x-p.x)*dx+(z-p.z)*dz)/Math.max(.015,dx*dx+dz*dz),-2,2);
  }
  const p=sampleRoute(c,f,station);
  return {...p,stationM:station,offsetM:(x-p.x)*p.rx+(z-p.z)*p.rz};
}
