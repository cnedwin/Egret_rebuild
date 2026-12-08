import type { TrackRow } from './defaults.ts';

export interface RoadSample {
  x: number; y: number; z: number; tx: number; tz: number; rx: number; rz: number;
  yaw: number; curvature: number;
}
export interface Course { track: TrackRow; lengthM: number; widthM: number; step: number; points: RoadSample[]; yawSteps:Float64Array }
export function wrap(n:number,size:number){
  const remainder=n>=0&&n<size?n:n%size;
  const shifted=remainder+size;
  if(shifted===2*size)return 0;
  return shifted>=size?shifted-size:shifted;
}
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
function spline(a: number, b: number, c: number, d: number, t: number) {
  return b + .5 * t * (c-a + t*(2*a-5*b+4*c-d + t*(3*b-3*c+d-a)));
}

/** Re-sample a closed Catmull–Rom by horizontal arc length. The same mesh centerline feeds all consumers. */
export function buildCourse(track: TrackRow): Course {
  const knots = track.anchors, dense: number[][] = [], lengths = [0];
  for (let i = 0; i < knots.length; i++) {
    const [a,b,c,d] = [-1,0,1,2].map(k => knots[wrap(i+k,knots.length)]);
    for (let j=0;j<48;j++) dense.push(b.map((_, k) => spline(a[k],b[k],c[k],d[k],j/48)));
  }
  dense.push([...dense[0]]);
  for (let i=1;i<dense.length;i++) lengths.push(lengths[i-1]+Math.hypot(dense[i][0]-dense[i-1][0],dense[i][2]-dense[i-1][2]));
  const total = lengths[lengths.length-1], scale = track.lengthM/total;
  const count = Math.ceil(track.lengthM), step = track.lengthM/count, points: RoadSample[]=[];
  let edge = 0;
  for (let i=0;i<count;i++) {
    const s = total*i/count;
    while (edge+1 < dense.length-1 && lengths[edge+1]<s) edge++;
    const t = (s-lengths[edge])/(lengths[edge+1]-lengths[edge]);
    const [x,y,z] = dense[edge].map((v,k)=>v+(dense[edge+1][k]-v)*t);
    points.push({x:x*scale,y,z:z*scale,tx:0,tz:0,rx:0,rz:0,yaw:0,curvature:0});
  }
  for (let i=0;i<count;i++) {
    const a=points[wrap(i-1,count)], b=points[wrap(i+1,count)], p=points[i];
    const len=Math.hypot(b.x-a.x,b.z-a.z);
    p.tx=(b.x-a.x)/len; p.tz=(b.z-a.z)/len; p.rx=p.tz; p.rz=-p.tx; p.yaw=Math.atan2(p.tx,p.tz);
  }
  for (let i=0;i<count;i++) points[i].curvature=angleDelta(points[wrap(i+1,count)].yaw,points[wrap(i-1,count)].yaw)/(2*step);
  const yawSteps=Float64Array.from(points,(p,i)=>angleDelta(points[(i+1)%count].yaw,p.yaw));
  return {track,lengthM:track.lengthM,widthM:track.widthM,points,step,yawSteps};
}

export function sampleCourse(c: Course, stationM: number, offsetM=0): RoadSample {
  const q=wrap(stationM,c.lengthM)/c.step, i=Math.floor(q), t=q-i;
  const index=i===c.points.length?0:i;
  const a=c.points[index], b=c.points[index+1]??c.points[0];
  const yaw=a.yaw+c.yawSteps[index]*t, tx=Math.sin(yaw), tz=Math.cos(yaw);
  return {x:a.x+(b.x-a.x)*t+offsetM*tz,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t-offsetM*tx,
    tx,tz,rx:tz,rz:-tx,yaw,curvature:a.curvature+(b.curvature-a.curvature)*t};
}
export function curvatureAt(c:Course,stationM:number){
  const q=wrap(stationM,c.lengthM)/c.step,i=Math.floor(q),t=q-i;
  const index=i===c.points.length?0:i;
  const a=c.points[index],b=c.points[index+1]??c.points[0];
  return a.curvature+(b.curvature-a.curvature)*t;
}

/** Project onto the nearby branch and unwrap station against the last frame, including reverse travel. */
export function projectCourse(c: Course,x: number,z: number,previousStationM: number) {
  const center=Math.floor(previousStationM/c.step), count=c.points.length;
  let least=Infinity, stationM=previousStationM;
  function search(start:number,end:number){
    let index=wrap(start,count);
    for(let i=start;i<=end;i++){
      const a=c.points[index];
      if(++index===count)index=0;
      const b=c.points[index],dx=b.x-a.x,dz=b.z-a.z;
      const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
      const ex=x-a.x-dx*t,ez=z-a.z-dz*t,dist=ex*ex+ez*ez;
      if(dist<least){least=dist;stationM=(i+t)*c.step;}
    }
  }
  search(center-3,center+3);
  if(least>(c.widthM+4)**2) search(center-Math.floor(count/2),center+Math.ceil(count/2)-1);
  const sample=sampleCourse(c,stationM);
  return {...sample, stationM, offsetM:(x-sample.x)*sample.rx+(z-sample.z)*sample.rz};
}
