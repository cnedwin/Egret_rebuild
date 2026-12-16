import {angleDelta,clamp,sampleCourse,type Course} from './course.ts';
import type {CarState} from './state.ts';

/** Keep the initial half-screen turn through the dead zone; beyond it, add only the excess drag. */
export function thumbSteer(side:number,drag:number){
  const adjustment=Math.sign(drag)*Math.max(0,Math.abs(drag)-10)/74;
  return Math.max(-1,Math.min(1,side*.78+adjustment));
}

/** Shape the player's input before recording it. A held key or an unmoved thumb used to
 * turn the kart by nearly a right angle before the first charge. Leave room to tighten
 * with a drag, and unwind a turn that is already pointing through the shoulder. */
export function manualSteer(car:CarState,course:Course,turn:number,drift:boolean,driftSteer:number,autoStart=false){
  if(car.feature.gliding||car.feature.lake||car.feature.branch||car.speedMps<6)return turn;
  // The starting grid is on a bend. While the touch driver has yet to steer,
  // follow its heading only, with no lane target or help past the first gate.
  if(autoStart&&!turn&&!drift&&!car.gatesPassed){
    const heading=sampleCourse(course,car.stationM+3).yaw;
    return clamp(2.8*angleDelta(heading,car.yaw),-.30,.30);
  }
  if(!turn&&!car.feature.driftBoostS&&!car.feature.chargeS)return 0;
  const road=sampleCourse(course,car.stationM);
  const delta=angleDelta(car.yaw,road.yaw);
  if(!turn)return clamp(-delta*2,-.65,.65);
  const side=Math.sign(turn),amount=Math.abs(turn);
  const bend=clamp(side*road.curvature*car.speedMps,0,1);
  const limit=driftSteer+.006+.07*clamp((amount-.78)/.22,0,1)+.50*Math.max(0,bend-.36);
  // Preserve a deliberate turn through thumb trim. Never promote a sub-threshold
  // gesture, and let the shoulder guard below take precedence over charging.
  const request=drift?Math.min(amount,limit):amount*(.68+.32*bend);
  const heading=delta*side;
  const room=course.widthM/2-side*car.offsetM;
  const travel=car.speedMps*.28*Math.sin(heading);
  const danger=clamp((travel-room+.55)/1.5,0,1);
  const catchTurn=clamp(heading*1.55,0,.67);
  const softened=request*(1-danger)-catchTurn*danger;
  return turn+(side*softened-turn)*clamp((car.speedMps-6)/5,0,1);
}

/** A correction can hold a release, never earn one or hide a deliberate reversal. */
export function thumbTrim(raw:number,steer:number,driftSide:number,threshold:number){
  if(raw*driftSide<=-threshold)return false;
  return Math.abs(raw)<threshold||Math.sign(raw)*steer<threshold;
}

/** A connected controller owns the pedals only after an actual driving gesture. */
export class DrivingSource {
  private padDriving=false;
  private padWasActive=false;

  touchDown(){this.padDriving=false;}
  samplePad(connected:boolean,active:boolean,touchHeld:boolean){
    if(!connected)this.padDriving=false;
    else if(active && !this.padWasActive && !touchHeld)this.padDriving=true;
    this.padWasActive=active;
  }
  get pad(){return this.padDriving;}
  touchLayout(available:boolean){return available && !this.padDriving;}
  throttle(available:boolean,automatic:boolean,pedal:number,brake:number){
    if(brake>.05)return 0;
    return this.touchLayout(available) && automatic?1:pedal;
  }
}
