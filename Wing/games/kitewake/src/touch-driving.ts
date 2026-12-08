/** Keep the initial half-screen turn through the dead zone; beyond it, add only the excess drag. */
export function thumbSteer(side:number,drag:number){
  const adjustment=Math.sign(drag)*Math.max(0,Math.abs(drag)-10)/74;
  return Math.max(-1,Math.min(1,side*.78+adjustment));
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
