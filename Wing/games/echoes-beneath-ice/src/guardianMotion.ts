import type { Bone3D } from '@egret/3d';
import type { FigureJoint } from './guardians.ts';
import type { MotionCue, Pose } from './rig.ts';

const attacks = new Set<Pose>(['beakStrike','light','backhand','thrust','drop','crush','cast','clasp','lowSweep','highSweep']);
const draw = new Set<Pose>(['foldNeck','windThrust','windSweep','windGrab','windCharge','windLeap','windShot','lowSleeve','highSleeve']);

// A hinge follows the carrier with finite inertia. Use substeps for the short impact and long recovery alike.
function spring(frequency:number,damping:number){
  let x=0,speed=0;
  return (goal:number,dt:number)=>{
    const n=Math.ceil(dt*100);
    for(let i=0;i<n;i++){
      const h=dt/n;
      speed+=h*((goal-x)*frequency*frequency-2*damping*frequency*speed);
      x+=h*speed;
    }
    return x;
  };
}

/** Runs after the action mixer. All offsets are local to this frame's sampled joint, in degrees. */
export function createGuardianMotion(kind:string,bones:ReadonlyMap<string,Bone3D>){
  const follow=spring(11,.49),weight=spring(7,.61),feather=spring(16,.5);
  const sideways=spring(10,.53);
  let rotation=0,steps=0,guard=1,gait=0,pace=0;
  const turn=(name:FigureJoint,pitch:number,yaw=0,roll=0)=>{
    const bone=bones.get(name)!;
    const k=Math.PI/360;
    const x=Math.sin(pitch*k),y=Math.sin(yaw*k),z=Math.sin(roll*k);
    const c=Math.cos(pitch*k),d=Math.cos(yaw*k),e=Math.cos(roll*k);
    const i=x*d*e+c*y*z,j=c*y*e-x*d*z,h=c*d*z+x*y*e,r=c*d*e-x*y*z;
    const [a,b,f,g]=bone.quaternion;
    bone.setQuaternion(a*r+g*i+b*h-f*j,b*r+g*j+f*i-a*h,f*r+g*h+a*j-b*i,g*r-a*i-b*j-f*h);
  };
  const legs=(name:FigureJoint,degrees:number)=>{
    const bone=bones.get(name)!;
    const pitch=degrees*Math.PI/360;
    const [x,y,z,w]=bone.quaternion;
    const a=x*(1-gait)+Math.sin(pitch)*gait,b=y*(1-gait),c=z*(1-gait),d=w*(1-gait)+Math.cos(pitch)*gait;
    const k=1/Math.hypot(a,b,c,d);
    bone.setQuaternion(a*k,b*k,c*k,d*k);
  };
  return (pose:Pose,phase:number,elapsed:number,dt:number,cue:MotionCue,wet:number)=>{
    const tick=Math.min(.1,Math.max(0,dt)),t=Math.max(0,Math.min(1,phase));
    const rest=pose==='idle',walking=pose==='walk';
    const lift=draw.has(pose)?t*t*(3-2*t):0;
    const swing=attacks.has(pose)?Math.sin(Math.PI*t):0;
    const stagger=pose==='parried'?Math.sin(Math.PI*.8*t):pose==='hit'?Math.sin(Math.PI*t):cue.recoil??0;
    const locomotion=rest||walking,forward=cue.forward??0,sideSpeed=cue.side??0;
    const speed=walking?Math.min(4,Math.hypot(forward,sideSpeed)):0;
    guard+=((locomotion?1:0)-guard)*(1-Math.exp(-(locomotion?13:31)*tick));
    gait+=((walking?1:0)-gait)*(1-Math.exp(-32*tick));
    pace+=(Math.min(1,speed/1.7)-pace)*(1-Math.exp(-16*tick));
    const moving=pace*gait;
    const settling=pose==='die'||pose==='severed'?1-t:pose==='kneel'?1-.92*t:1;
    const breath=Math.sin(elapsed*3.65)*settling;
    const effort=lift-1.38*swing+.76*stagger;
    const lag=follow(effort,tick),heavy=weight(effort,tick),tip=feather(effort,tick);
    const drift=settling*Math.sin(elapsed*4.8-.9)*(1-.4*wet);
    // Travel drives the step clock. A long heron stride, a short shuffle under the bell, and low gliding tiles.
    const reach=kind==='heron' ? .68 : kind==='bell' ? .47 : kind==='winch' ? .29 : kind==='cup' ? .54 : .58;
    steps=(steps+tick*speed*Math.PI/reach)%(2*Math.PI);
    if(locomotion&&gait>.001&&kind!=='winch'){
      const arc=kind==='heron'?22:kind==='bell'?16:kind==='cup'?19:14;
      const tuck=kind==='heron'?24:kind==='bell'?14:kind==='cup'?18:8;
      for(const side of ['R','L'] as const){
        const d=side==='R'?-1:1;
        const air=Math.max(0,d*Math.sin(steps))**2*pace;
        const travel=d*Math.cos(steps)*pace;
        const length=arc*travel*forward/Math.max(.1,speed);
        legs(`thigh${side}`,-length-tuck*air);
        legs(`shin${side}`,length*.56+tuck*air*1.39);
        turn(`thigh${side}`,0,0,12*travel*sideSpeed/Math.max(.1,speed));
      }
      turn('spine',moving*(kind==='bell'?9:3),0,Math.sin(steps)*moving*(kind==='eave'?1:4));
    }
    if(kind==='heron'){
      const dart=pose==='beakStrike'?Math.max(0,1-2*t):0;
      // Latch the moving mandible against the rigid measuring edge at full extension.
      turn('bill',1.4*breath+7*(lift+dart)-6*swing);
      turn('crest',6*drift+19*lag,6*breath);
      turn('tail',9*moving+6*drift-23*heavy,10*drift+8*lag);
      const sight=attacks.has(pose)?0:guard;
      turn('neck',sight*(7+4*breath),4*sight*drift);
      turn('head',sight*(-6-5*breath),-3*sight*drift,2*sight*breath);
      for(const side of ['R','L'] as const){
        const d=side==='R'?-1:1;
        const fan=4*settling+3*breath+6*moving+17*swing+8*lift;
        turn(`arm${side}`,4*lag,0,d*fan);
        turn(`elbow${side}`,7*tip,d*4*lag,d*(3+11*tip));
        turn(`hand${side}`,6*heavy,d*3*breath,d*5*heavy);
      }
    }else if(kind==='winch'){
      // Pay out on release, taking the cable back in during the wind-up.
      rotation=(rotation+tick*(85*moving+270*lift-550*swing))%360;
      turn('drum',rotation+5*drift);
      turn('head',-9*tip+3*breath);
      for(const side of ['R','L'] as const){
        const d=side==='R'?-1:1;
        const stride=d*moving*Math.sin(steps),up=d*moving*Math.cos(steps);
        // Front and rear lift together while the opposite middle foot joins them in a tripod.
        turn(`fore${side}`,18*stride,0,d*14*Math.max(0,up));
        turn(`hind${side}`,15*stride,0,d*16*Math.max(0,up));
        if(locomotion&&gait>.001){
          legs(`thigh${side}`,-15*stride);
          legs(`shin${side}`,2*stride);
          turn(`thigh${side}`,0,0,d*18*Math.max(0,-up));
        }
        turn(`jaw${side}`,0,d*(guard*(8+5*breath+3*stride)+4*lag));
        turn(`elbow${side}`,guard*(-6*breath-9*moving),d*6*drift*guard);
      }
    }else if(kind==='cup'){
      turn('plume',18*lag+7*drift,-14*tip,9*breath-23*heavy);
      turn('knot',-6-6*drift-12*moving+11*lag,6*breath,13*heavy);
      turn('head',-3*breath+7*tip,-8*lag);
      // The empty hand counts the bowls while the ladle turns at the wrist.
      turn('handL',-12*breath-29*lag,8*lag,18*tip);
      turn('elbowL',guard*(-18-7*breath),-14*guard,-5*guard);
      const pour=pose==='windShot'||pose==='cast'?31*(lift-swing):0;
      turn('handR',guard*(22+5*breath),guard*4*drift,guard*12*drift+pour);
    }else if(kind==='eave'){
      const crossed=pose==='highSweep'||pose==='highSleeve'||pose==='backhand'?-1:1;
      const sweep=sideways(crossed*effort,tick);
      turn('head',2*breath+6*lag,8*sweep,-3*drift);
      for(const side of ['R','L'] as const){
        const d=side==='R'?-1:1;
        turn(`pendant${side}`,11*drift-18*tip,0,4*breath+34*sweep);
        turn(`tiles${side}`,5+3*drift+11*moving,9*sweep,d*(5+3*breath+14*Math.abs(lag)));
        turn(`arm${side}`,-5*guard*breath,d*7*guard,d*guard*(7+3*drift));
        turn(`hand${side}`,guard*(d*17+15),9*d*guard,d*13*drift*guard);
      }
    }else if(kind==='bell'){
      // The base track counter-rotates the yoke with the spine. This delayed excursion settles after the blow.
      turn('bellYoke',2*breath-8*heavy,4*lag,3*drift+4*heavy);
      turn('knot',-5-7*drift-13*moving+13*lag,4*breath,-17*heavy);
      turn('head',3*breath-4*tip);
      turn('armR',guard*(11-3*breath),0,-8*guard);
      turn('handR',guard*(24+5*drift),-13*guard,6*guard);
      turn('armL',guard*(-24+5*breath),11*guard,14*guard);
      turn('elbowL',guard*(-24-6*breath)-8*lag,-16*guard,11*lag);
    }
  };
}
