import type { Bone3D } from '@egret/3d';
import type { MotionCue, Pose } from './rig.ts';

// Critically damped return in real seconds. A held frame freezes both displacement and velocity.
function spring(rate:number){
  let value=0,velocity=0;
  return (target:number,dt:number)=>{
    if(dt<=0)return value;
    const decay=Math.exp(-rate*dt),offset=value-target,travel=(velocity+rate*offset)*dt;
    velocity=(velocity-rate*travel)*decay;
    value=target+(offset+travel)*decay;
    return value;
  };
}

// Compose a local turn with the clip sampled on this frame. Directions are in the model's bind space.
function turn(bone:Bone3D,pitch:number,yaw:number,roll:number){
  const k=Math.PI/360,s=Math.sin,c=Math.cos;
  const x=s(k*pitch),y=s(k*yaw),z=s(k*roll),a=c(k*pitch),b=c(k*yaw),d=c(k*roll);
  const i=x*b*d+a*y*z,j=a*y*d-x*b*z,h=a*b*z+x*y*d,r=a*b*d-x*y*z;
  const [u,v,w,t]=bone.quaternion;
  bone.setQuaternion(u*r+t*i+v*h-w*j,v*r+t*j+w*i-u*h,w*r+t*h+u*j-v*i,t*r-u*i-v*j-w*h);
}

export function createTravellerMotion(kind:string,bones:ReadonlyMap<string,Bone3D>){
  const pole=kind==='pole',ribbon=bones.get('ribbon')!,mantle=bones.get('mantle')!,sash=bones.get('sash')!;
  const spine=bones.get('spine')!,head=bones.get('head')!,freeArm=bones.get('armL')!;
  const forearm=bones.get('elbowR')!,grip=bones.get('handR')!,palm=bones.get('handL')!;
  const lift=spring(14),tail=spring(11),cloth=spring(pole?13:18),silk=spring(22);
  let rest=1,previousYaw=0;
  return (pose:Pose,phase:number,elapsed:number,dt:number,cue:MotionCue,wet:number)=>{
    const s=Math.sin,breath=s(elapsed*2.42),breeze=s(elapsed*3.63)+.36*s(elapsed*7.87+.6);
    const step=Math.min(.1,Math.max(0,dt));
    const moving=pose==='walk',calm=moving||pose==='idle';
    const speed=Math.min(1,Math.hypot(cue.forward??0,cue.side??0)/4.6);
    const side=Math.max(-1,Math.min(1,(cue.side??0)/4.6));
    const cut=pose==='light'||pose==='backhand'||pose==='heavy'||pose==='thrust'||pose==='ultimate'||pose==='finishCut';
    const surge=cut?Math.max(0,1-Math.abs(phase-.43)*3.6):pose==='dodge'?s(Math.PI*phase):0;
    const recoil=cue.recoil??0;
    rest+=((calm?1:0)-rest)*(1-Math.exp(-step*(calm?12:31)));
    // Keep the traveller low with the free hand behind the sleeve. The ferryman hangs off the raised shoulder.
    // During contact the wrist and torso belong entirely to the authored stroke and the rig's aim correction.
    const weight=cue.focus||cut?0:rest;
    if(pole){
      turn(spine,weight*(6+1.6*breath),-7*weight,weight*(6+wet*3));
      turn(head,weight*(-7-breath),weight*(8+2*breeze),-4*weight);
      turn(freeArm,weight*(21+4*breath),14*weight,9*weight);
      turn(forearm,weight*(13+1.7*breath),16*weight,-8*weight);
      turn(grip,weight*(11+2*breeze),12*weight,21*weight);
    }else{
      turn(spine,2*weight,-6*weight,-1.5*weight);
      turn(head,-2*weight,6*weight,weight*breath);
      turn(freeArm,weight*(14-2*breath),7*weight,4*weight);
      turn(grip,weight*(14+2*breath),-4*weight,9*weight);
    }
    turn(palm,-9*rest-12*surge,14*surge,(pole?16:-14)*rest+7*breath);

    // Different settling times keep the light silk ahead of the soaked cape. Sample the chest before wrist IK.
    const yaw=spine.quaternion[1];
    const spin=step>0?Math.max(-1,Math.min(1,(yaw-previousYaw)/step*.24)):0;
    previousYaw=yaw;
    const drag=lift(13*speed+17*surge+8*recoil,step);
    const turnWake=spin*18+side*13;
    const silkYaw=silk(turnWake+7*breeze,step);
    const coatYaw=cloth(turnWake*.51+2*breath,step);
    const beltYaw=tail(turnWake*1.37+6*s(elapsed*4.3-1),step);
    turn(ribbon,5*breeze+.81*drag,-silkYaw,(pole?1:-1)*(6*breath+3*breeze)-7*recoil);
    turn(mantle,(1-.28*wet)*(1.8*breeze+.51*drag),-coatYaw,1.4*breath-.16*coatYaw);
    turn(sash,(pole?.58:1)*(4+.66*drag+4*s(elapsed*3.93)),beltYaw,-.61*beltYaw);
  };
}
