import type { Bone3D } from '@egret/3d';
import type { MotionCue, Pose } from './rig.ts';

// Reuse the stride clock which also triggers the footfall sound.
export interface Stride {
  phase:number;
  length:number;
  strength:number;
  forward:number;
  side:number;
}

function ease(t:number){
  return t<=0?0:t>=1?1:t*t*(3-2*t);
}

function pulse(age:number,peak:number,end:number){
  return ease(age<peak?age/peak:(end-age)/(end-peak));
}

// The boot is carved into the shin. Solve to the front of its outsole, not
// the ankle. Roll the whole bending plane outwards to keep the knee over it.
function boot(root:Bone3D,thigh:Bone3D,shin:Bone3D,pole:boolean,right:boolean){
  const sign=right?-1:1;
  const depth=(pole?.136:.145)*.98, width=(pole?.073:.077)*.97;
  const toe=.015+depth, upper=Math.hypot(.4,.025), lower=Math.hypot(.47,toe);
  const hipOffset=Math.atan2(.025,.4),ankleOffset=Math.atan2(toe,.47);
  const lateral=sign*.051;
  const mark=right?(pole?.256:.27):(pole?-.109:-.08);
  let lastX=0,lastY=0,lastZ=0,wasAirborne=false;

  return (reach:number,lift:number,stride:Stride|undefined,settle:number,stepHeight:number)=>{
    let x=sign*.29,z=mark+reach,y=lift;
    if(stride){
      // Travel backwards at the speed of the body during support. Match
      // that velocity at both ends of the airborne half of the step.
      const half=stride.phase/Math.PI;
      const air=right?half>=1:half<1;
      const t=half>=1?half-1:half;
      const travel=(air?2*ease(t)-t-.5:.5-t)*stride.length;
      const blend=stride.strength;
      // Open the stance during a sidestep so the two boots cannot cross.
      const narrow=.045*Math.max(0,1-2*Math.abs(stride.side));
      x+=blend*(Math.max(-.18,Math.min(.18,travel*stride.side))-sign*narrow);
      z+=blend*(.065+travel*stride.forward-z);
      const arc=4*t*(1-t);
      y=air?stepHeight*arc*arc*blend:0;
      lastX=x;lastY=y;lastZ=z;wasAirborne=air;
    }else if(settle>0){
      // Finish the airborne foot first. Keep weight on the other boot
      // until it can take its own small step back into guard.
      const t=wasAirborne?(1-settle)*2:1-settle*2;
      const blend=1-ease(t);
      const adjust=Math.min(1,Math.abs(lastZ-z)*5);
      y+=(lastY-y)*blend+.35*stepHeight*adjust*pulse(t,.5,1);
      x+=(lastX-x)*blend;
      z+=(lastZ-z)*blend;
    }

    const p=root.position;
    const dx=x-p[0]-thigh.position[0],height=p[1]+thigh.position[1]-y;
    let roll=0,pitch=0,knee=0,edge=0;
    // When the sole is nearly flat its inner edge can be below the toe.
    // Account for the adjacent corners of the octagonal sole once.
    for(let pass=0;pass<2;pass++){
      const down=height-edge;
      const h=Math.sqrt(down*down+dx*dx-lateral*lateral);
      roll=Math.atan2(dx,down)-Math.atan2(lateral,h);
      const flat=toe+Math.sqrt(Math.max(0,upper*upper-(h-.47)**2));
      const dz=Math.min(flat,z-p[2]);
      const cosine=(h*h+dz*dz-upper*upper-lower*lower)/(2*upper*lower);
      const bend=Math.acos(Math.max(-1,Math.min(.9998,cosine)));
      pitch=hipOffset-Math.atan2(dz,h)-Math.atan2(lower*Math.sin(bend),upper+lower*Math.cos(bend));
      knee=bend-hipOffset+ankleOffset;
      if(pass||y>.022)break;
      const across=width*Math.abs(Math.sin(roll)),along=depth*Math.sin(pitch+knee)*Math.cos(roll);
      edge=Math.max(across,(across+along)*Math.SQRT1_2)-along;
      if(edge<=.0001)break;
    }
    const a=Math.sin(pitch*.5),b=Math.cos(pitch*.5),c=Math.sin(roll*.5),d=Math.cos(roll*.5);
    thigh.setQuaternion(d*a,c*a,c*b,d*b);
    shin.setQuaternion(Math.sin(knee*.5),0,0,Math.cos(knee*.5));
  };
}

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
  if(!pitch&&!yaw&&!roll)return;
  const k=Math.PI/360,s=Math.sin,c=Math.cos;
  const x=s(k*pitch),y=s(k*yaw),z=s(k*roll),a=c(k*pitch),b=c(k*yaw),d=c(k*roll);
  const i=x*b*d+a*y*z,j=a*y*d-x*b*z,h=a*b*z+x*y*d,r=a*b*d-x*y*z;
  const q=bone.quaternion,u=q[0],v=q[1],w=q[2],t=q[3];
  bone.setQuaternion(u*r+t*i+v*h-w*j,v*r+t*j+w*i-u*h,w*r+t*h+u*j-v*i,t*r-u*i-v*j-w*h);
}

export function createTravellerMotion(kind:string,bones:ReadonlyMap<string,Bone3D>){
  const pole=kind==='pole',ribbon=bones.get('ribbon')!,mantle=bones.get('mantle')!,sash=bones.get('sash')!;
  const spine=bones.get('spine')!,head=bones.get('head')!,freeArm=bones.get('armL')!;
  const forearm=bones.get('elbowR')!,grip=bones.get('handR')!,palm=bones.get('handL')!;
  const lift=spring(14),tail=spring(11),cloth=spring(pole?13:18),silk=spring(22);
  const root=bones.get('root')!;
  const front=boot(root,bones.get('thighR')!,bones.get('shinR')!,pole,true);
  const rear=boot(root,bones.get('thighL')!,bones.get('shinL')!,pole,false);
  const shuffle:Stride={phase:0,length:.32,strength:0,forward:1,side:0};
  let rest=1,previousYaw=0,blockAge=1,landing=.154,settle=0;
  let lastHipX=0,lastHipY=0;
  return (pose:Pose,phase:number,elapsed:number,dt:number,cue:MotionCue,wet:number,stride?:Stride)=>{
    const s=Math.sin,breath=s(elapsed*2.42),breeze=s(elapsed*3.63)+.36*s(elapsed*7.87+.6);
    const step=Math.min(.1,Math.max(0,dt));
    const moving=pose==='walk',calm=moving||pose==='idle';
    const velocity=Math.hypot(cue.forward??0,cue.side??0);
    const speed=Math.min(1,velocity/4.6);
    const side=Math.max(-1,Math.min(1,(cue.side??0)/4.6));
    const stroke=pose==='light'||pose==='backhand'||pose==='heavy'||pose==='thrust'||pose==='ultimate';
    const cut=stroke||pose==='finishCut';
    const wind=pole&&(pose==='windSweep'||pose==='windThrust');
    const bind=pose==='bind',parried=pose==='parried',hit=pose==='hit';
    const react=cue.quiet?0:1;
    const surge=cut?pulse(phase,.42,.72):pose==='dodge'?s(Math.PI*phase):0;
    const flinch=hit?pulse(phase,.31,.9):0;
    const catchBeat=bind?pulse(phase,.36,.73):parried?pulse(phase,.32,.78):0;
    const recoil=cue.recoil??0;

    // Only a confirmed block loads the forearm. The guard itself can be held.
    if(pose!=='guard')blockAge=1;
    else if(cue.blocked)blockAge=0;
    else blockAge+=step;
    const stop=!pole?react*(pulse(blockAge,.055,.136)-.28*pulse(blockAge-.115,.059,.145)):0;
    if(stop){
      turn(spine,-8*stop,-6*stop,4*stop);
      turn(head,6*stop,4*stop,-2*stop);
      turn(forearm,-13*stop,-6*stop,4*stop);
      turn(grip,10*stop,8*stop,-6*stop);
      turn(freeArm,-11*stop,4*stop,-9*stop);
    }

    // A sweep/thrust enters the keeper's attack clip directly at .42, or
    // goes straight to parried. Carry the same lead footprint into either.
    let reach=0,clearance=0,shift=0,sink=0;
    if(wind||stroke){
      const point=pose==='windThrust'||pose==='thrust';
      const heavy=pose==='heavy';
      const span=point ? (wind ? .236 : pole ? .304 : .264) :
        heavy ? .216 : pose==='ultimate' ? .18 : .154;
      // The pole's point still travels on the last wind frame. Finish
      // setting that boot on contact once the mixer has advanced the hip.
      const out=wind ? (point ? (phase-.80)/.224 : (phase-.77)/.19) :
        heavy ? (phase-.22)/.19 : (phase-.16)/.24;
      const back=wind?0:(phase-.61)/.32;
      reach=span*(ease(out)-ease(back));
      clearance=.053*pulse(out,.5,1)+.036*pulse(back,.5,1);
      if(pole)landing=span;
    }else if(parried){
      const back=(phase-.07)/.225;
      reach=landing*(1-ease(back));
      clearance=.039*pulse(back,.5,1);
    }else landing=.154;

    // Keep the contact chain and the root track untouched while the rig
    // aims the wrist. Elsewhere the hips lead and the free shoulder trails.
    if(react&&stroke){
      // The eyes stay on the opponent until the cutting shoulder passes.
      const pass=pulse(phase-.3,.235,.4)*(pose==='backhand'?-1:1);
      turn(head,1.5*pass,-5*pass,2*pass);
      turn(freeArm,5*pass,2*pass,3*pass);
    }
    if(react&&!cue.focus){
      if(wind){
        const load=pulse(phase,.72,.96);
        shift=.028*load;
        sink=.018*load;
        turn(spine,1.5*load,3*load,-2*load);
        turn(head,-2*load,-4*load,2*load);
        turn(freeArm,-5*load,3*load,4*load);
      }else if(stroke){
        const direction=pose==='backhand'?-1:1;
        const load=pulse(phase,.19,.29),brake=pulse(phase-.61,.075,.26);
        const gather=pulse(phase-.72,.13,.28);
        const twist=direction*(load-brake);
        shift=.023*twist;
        sink=.014*load+.016*brake;
        turn(spine,2*load-3*brake+2*gather,4*twist,-2*twist);
        turn(head,-2*load+2*brake,-5*twist,2*twist);
        turn(freeArm,-6*load+6*brake-4*gather,3*twist,4*(load+brake));
      }else if(bind||parried||hit||stop||recoil){
        // The chest takes the impulse before the legs compress. Let the
        // head catch up on release. A confirmed push already leans the rig.
        const catchLoad=bind?pulse(phase,.24,.5):parried?pulse(phase,.15,.35):flinch;
        const recover=bind ? pulse(phase-.42,.27,.58) : parried ? pulse(phase-.44,.25,.56) :
          hit ? pulse(phase-.43,.26,.57) : 0;
        const nod=bind?pulse(phase-.12,.24,.5):parried?pulse(phase-.08,.18,.34):flinch;
        const twist=catchLoad-recover;
        shift=.024*(catchBeat+flinch+stop+recoil)-.016*recover;
        sink=.019*(catchBeat+flinch+stop)+.016*recoil;
        turn(spine,-4*twist,-3*twist,2*twist);
        turn(head,5*catchLoad-3*nod-3*recover,4*twist,-3*twist);
        turn(freeArm,-6*twist,4*twist,5*(catchLoad+recoil));
        if(bind||parried){
          turn(forearm,-5*twist,2*twist,0);
          turn(grip,4*twist,-2*twist,0);
        }
      }
    }
    // Keep the top of the idle breath inside the planted leg's reach.
    if(pose==='idle')sink+=Math.max(0,root.position[1]-.8)*.63;
    // Guard can move without playing walk. Give it short, quiet steps
    // without advancing the rig's walk clock or emitting extra footfalls.
    if(pose==='guard'&&velocity>.08){
      const scale=root.parent?.scale[0]||1.15;
      shuffle.phase=(shuffle.phase+velocity*dt*Math.PI/(shuffle.length*scale))%(2*Math.PI);
      shuffle.strength+=Math.min(1,step*16)*(Math.min(1,velocity)-shuffle.strength);
      shuffle.forward=(cue.forward??0)/velocity;
      shuffle.side=(cue.side??0)/velocity;
      stride=shuffle;
    }else shuffle.strength=0;

    const p=root.position;
    if(stride){
      settle=1;
      lastHipX=p[0]+shift;lastHipY=p[1]-sink;
    }else if(settle){
      settle=Math.max(0,settle-step/(stroke?.12:.16));
      if(stroke)settle=Math.min(settle,1-ease(phase/.39));
      if(!cue.focus&&(calm||wind||pose==='guard'||stroke&&phase<.29)){
        const weight=ease(settle)*(stroke?1-ease(phase/.29):1);
        shift+=(lastHipX-p[0]-shift)*weight;
        sink+=(p[1]-sink-lastHipY)*weight;
      }
    }
    if(shift||sink)root.setPosition(p[0]+shift,p[1]-sink,p[2]);
    if(calm||stroke||wind||pose==='guard'||bind||parried||hit){
      const height=(pose==='guard'?.052:.105)*(cue.quiet?.62:1);
      front(reach,clearance*(cue.quiet?.45:1),stride,settle,height);
      rear(0,0,stride,settle,height);
    }else settle=0;
    const impact=recoil+react*(flinch+.83*catchBeat)+stop;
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
    if(step>0)previousYaw=yaw;
    // The two silhouettes answer each other: the traveller's short coat
    // lifts first, the keeper's heavier rushes drag behind the brim.
    const drag=lift(13*speed+17*surge+16*impact+(wind?6*react*pulse(phase,.81,1):0),step);
    const turnWake=spin*18+side*13;
    const silkYaw=silk(turnWake+7*breeze,step);
    const coatYaw=cloth(turnWake*.51+2*breath,step);
    const beltYaw=tail(turnWake*1.37+6*s(elapsed*4.3-1),step);
    turn(ribbon,5*breeze+.81*drag,-silkYaw,(pole?1:-1)*(6*breath+3*breeze)-13*impact);
    turn(mantle,(1-.28*wet)*(1.8*breeze+.61*drag),-coatYaw,1.4*breath-.16*coatYaw+(pole?-5:6)*impact);
    turn(sash,(pole?.58:1)*(4+.8*drag+4*s(elapsed*3.93)),beltYaw,-.61*beltYaw);
  };
}
