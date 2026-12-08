import {featuresFor, sampleBank, sampleBranch, sampleLake, sampleRoute} from './course-features.ts';
import {PhysicsWorld3D, TriangleMeshShape3D, createVehicle3D} from '@egret/3d';
import type {CarState} from './state.ts';
import {type RaceData} from './defaults.ts';
import {clamp, sampleCourse, type Course} from './course.ts';
import {tyreFootprint} from './course-features.ts';
import {roadGrip, type ContactProvider} from './rules.ts';

/** 从赛道样条生成车轮可探测的三角面，八辆车共用一份路面形状，法线朝 +Y。 */
function driveSurface(course:Course,extraWidth:number,route:'road'|'branch'|'lake'){
  const positions:number[]=[],indices:number[]=[],n=Math.ceil(course.lengthM/2);
  if(route==='road')for(let i=0;i<n;i++){
    for(const sign of [-1,1]){
      const p=sampleCourse(course,i*course.lengthM/n,sign*(course.widthM/2+extraWidth));
      positions.push(p.x,p.y,p.z);
    }
    const a=i*2,b=((i+1)%n)*2;
    indices.push(a,b,a+1,a+1,b,b+1);
  }
  const f=featuresFor(course);
  function bridge(start:number,end:number,width:number,route:typeof sampleBranch,lane=0){
    const segments=Math.ceil(end-start),base=positions.length/3;
    for(let j=0;j<=segments;j++){
      for(const side of [-1,1]){
        const p=route(course,start+(end-start)*j/segments,lane+width*side/2);
        positions.push(p.x,p.y,p.z);
      }
      if(j<segments){const a=base+j*2;indices.push(a,a+2,a+1,a+1,a+2,a+3);}
    }
  }
  if(route==='branch')bridge(f.branchStart-2,f.branchEnd+2,3.6,sampleBranch);
  if(route==='road'){
    bridge(f.ramp-f.bankRun,f.ramp-.001,f.bankHalfWidth*2,sampleBank,f.bankLane);
    bridge(f.ramp+.001,f.ramp+f.bankRun,f.bankHalfWidth*2,sampleBank,f.bankLane);
  }
  if(route==='lake'){
    bridge(f.ramp-30,f.ramp-.005,9,sampleLake);
    bridge(f.landingStart,f.ramp+f.gap+27,7,sampleLake);
  }
  return new TriangleMeshShape3D(positions,indices);
}
/**
 * 每车使用独立的悬挂求解器，避免八辆车的更新顺序影响轮载。
 * createVehicle3D 以前轮转向、后轮驱动，四根轮下射线连续探测路面。
 * 每个固定步先更新油门、制动和抓地，再执行 vehicle.update 和 world.step。
 * 车间冲量与护栏回弹在 rules.ts 中统一计算，下一步把结果带回底盘。
 */
export function createVehicleContactProvider(course:Course,data:RaceData):ContactProvider {
  const r=data.raceRules[0]!,surfaces=['road','branch','lake'].map(route=>driveSurface(course,r.shoulderM+4,route as 'road'|'branch'|'lake'));
  function rig(c:CarState){
    const world=new PhysicsWorld3D({gravity:[0,-r.gravity,0],fixedStep:r.fixedStepS,maxSubSteps:1,allowSleep:false,iterations:4});
    surfaces.forEach((mesh,index)=>world.createBody({type:'static',shape:{type:'mesh',mesh},friction:r.grip,layer:1<<index}));
    const ride=r.radius+r.springRest-r.springTravel/3;
    const chassis=world.createBody({type:'dynamic',mass:c.mass,shape:{type:'box',halfExtents:[.68,.16,1.05]},
      position:[c.x,c.y+ride,c.z],linearDamping:0,angularDamping:r.bodyAngularDamping,friction:r.bodyFriction,restitution:r.restitution,layer:8,mask:1});
    const wheels=[[-.65,-r.wheelbase/2],[.65,-r.wheelbase/2],[-.65,r.wheelbase/2],[.65,r.wheelbase/2]].map(([x,z])=>({
      position:[x!,0,z!] as [number,number,number],radius:r.radius,restLength:r.springRest,travel:r.springTravel,
      steered:z!<0,driven:z!>0,grip:r.grip
    }));
    const vehicle=createVehicle3D(world,chassis,{wheels,engineForce:c.mass*c.accel,brakeForce:c.mass*r.brake,
      maxSteer:c.turn*Math.PI/180,topSpeed:c.top,rollInfluence:r.rollInfluence,mask:1});
    const saved=c.suspension;
    if(saved && [saved.x,saved.y,saved.z,saved.verticalMps].every(Number.isFinite) &&
       Array.isArray(saved.lengths) && saved.lengths.length===4 && saved.lengths.every(Number.isFinite) &&
       Array.isArray(saved.spins) && saved.spins.length===4 && saved.spins.every(Number.isFinite)){
      chassis.setPosition(saved.x,saved.y,saved.z);
      chassis.setLinearVelocity(0,saved.verticalMps,0);
      vehicle.wheels.forEach((wheel,i)=>{wheel.length=saved.lengths[i]!;wheel.spin=saved.spins[i]!;});
    }
    return {world,chassis,vehicle,ride};
  }
  const rigs=new Map<string,ReturnType<typeof rig>>();
  const contact:ContactProvider=(c,input,dt,candidate)=>{
    let kit=rigs.get(c.driverId);if(!kit||!c.suspension){kit=rig(c);rigs.set(c.driverId,kit);}
    const {chassis,world,vehicle,ride}=kit;
    // Overlapping sections are on independent collision layers: a high parallel causeway
    // must never catch a wheel or stop a chassis progressing on the lower wooden crossing.
    chassis.mask=vehicle.mask=c.feature.branch?2:c.feature.lake?4:1;
    const cappedTop=candidate.cap??c.top;
    const s=Math.sin(candidate.yaw),z=Math.cos(candidate.yaw);
    const heading=candidate.yaw+Math.PI;
    // Resynchronise XZ on the road plane after a pair impulse, wall rebound or restored save.
    // +Z is the league's forward direction. Egret Vehicle3D drives the chassis's local -Z.
    const floor=sampleRoute(course,c.feature,c.stationM,c.offsetM).y;
    let y=chassis.position[1]!;
    const f=featuresFor(course),rel=(c.stationM%course.lengthM)-f.ramp;
    const crossingLip=c.feature.lake&&rel>=-3&&rel<f.landingStart-f.ramp+2;
    const onBank=!c.feature.lake&&!c.feature.branch&&Math.abs(rel)<f.bankRun+2&&Math.abs(c.offsetM-f.bankLane)<f.bankHalfWidth+1;
    const reset=Math.hypot(chassis.position[0]!-c.x,chassis.position[2]!-c.z)>.9||(!crossingLip&&Math.abs(y-floor-ride)>(onBank?f.bankHeight+1:.7));
    if(reset){y=(crossingLip?c.y:floor)+ride;chassis.setLinearVelocity(0,0,0);}
    chassis.setPosition(c.x,y,c.z);
    // Apply the road's longitudinal attitude before casting suspension rays. On a mountain
    // climb, a permanently horizontal chassis can leave both driven rear wheels above reach.
    // Isolated planks and their lip are still handled by the individual wheel contacts.
    const roadSample=c.feature.branch?sampleBranch:c.feature.lake?sampleLake:sampleCourse;
    const yawDelta=candidate.yaw-roadSample(course,c.stationM).yaw;
    const forward=r.wheelbase*.5*Math.cos(yawDelta),side=r.wheelbase*.5*Math.sin(yawDelta);
    const onLakeSlope=c.feature.lake&&rel>=-15&&rel<0;
    const lip=c.stationM-rel-.006;
    const back=roadSample(course,onLakeSlope?Math.min(lip,c.stationM-forward):c.stationM-forward,c.offsetM-side);
    const front=roadSample(course,onLakeSlope?Math.min(lip,c.stationM+forward):c.stationM+forward,c.offsetM+side);
    const rise=front.y-back.y;
    const steepGround=(onLakeSlope||(!c.feature.lake&&!c.feature.branch))&&Math.abs(rise)>1.5*r.springTravel;
    const pitch=steepGround?Math.atan2(rise,Math.max(.1,Math.hypot(front.x-back.x,front.z-back.z))):0;
    const sy=Math.sin(heading/2),cy=Math.cos(heading/2),sp=Math.sin(pitch/2),cp=Math.cos(pitch/2);
    chassis.setQuaternion(cy*sp,sy*cp,-sy*sp,cy*cp);
    // 操控辅助沿共享规则的航向放置接地点，保留上一步碰撞带来的侧向速度。
    const baseSpeed=Math.max(0,c.speedMps+((candidate.push??0)-(input.throttle===0?r.coast:0))*dt);
    chassis.setLinearVelocity(s*baseSpeed+z*c.sideSpeed,chassis.linearVelocity[1]!,z*baseSpeed-s*c.sideSpeed);
    chassis.setAngularVelocity(0,0,0);
    vehicle.throttle=clamp(input.throttle,0,1);vehicle.brake=clamp(input.brake,0,1);
    vehicle.steering=c.steer;vehicle.topSpeed=cappedTop;
    vehicle.engineForce=c.mass*c.accel*c.driveFactor;
    vehicle.wheels.forEach((wheel,i)=>{
      const footprint=tyreFootprint(i,r.wheelbase,yawDelta);
      const tyreGrip=roadGrip(data,course,c.stationM+footprint.along,c.offsetM+footprint.across,c.feature.branch);
      wheel.grip=tyreGrip*(!wheel.steered&&c.feature.chargeS>0?r.driftRearGrip:1);
    });
    vehicle.update(dt);world.step(dt);
    let speed=Math.max(0,chassis.linearVelocity[0]!*s+chassis.linearVelocity[2]!*z);
    // Above the off-road cap the same prescribed retarding force applies in both rule paths.
    if(c.speedMps>cappedTop)speed=Math.min(speed,Math.max(cappedTop,c.speedMps-r.brake*.7*dt));
    if(input.throttle===0&&c.speedMps<.1)speed=0;
    // Preserve the integrator as well as its displayed pose. Even centimetres of lost spring
    // motion on resume can change the order in which a close pack reaches the next bend.
    const saved=c.suspension ?? {x:0,y:0,z:0,verticalMps:0,lengths:[0,0,0,0],spins:[0,0,0,0]};
    saved.x=chassis.position[0]!;saved.y=chassis.position[1]!;saved.z=chassis.position[2]!;
    saved.verticalMps=chassis.linearVelocity[1]!;
    vehicle.wheels.forEach((w,i)=>{saved.lengths[i]=w.length;saved.spins[i]=w.spin;});c.suspension=saved;
    // A chassis strike can leave warm-start impulses in Egret's private manifold cache.
    // Carry the solved velocity and springs forward through exactly the same checkpoint used
    // on load. Ordinary tyre-ray contact produces no manifold and reuses the existing rig.
    if(world.contactCount>0)rigs.delete(c.driverId);
    const wheels=vehicle.wheels.map(w=>({grounded:w.grounded,compression:clamp(w.restLength-w.length,0,w.travel)}));
    return {x:chassis.position[0]!,y:chassis.position[1]!-ride,z:chassis.position[2]!,yaw:candidate.yaw,speedMps:speed,wheels};
  };
  contact.tyreRay=(c,x,z,top,bottom)=>{
    let kit=rigs.get(c.driverId);if(!kit){kit=rig(c);rigs.set(c.driverId,kit);}
    const hit=kit.world.raycast([x,top,z],[0,-1,0],top-bottom,c.feature.lake?4:1);
    return hit?.point[1];
  };
  return contact;
}
