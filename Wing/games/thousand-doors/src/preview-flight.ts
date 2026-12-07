import type { TubeRow } from './data.ts';

// A corridor salute is a separate performance. Only an ordinary impact
// can sign off a firing pattern for the rest of this preview session.
export const shownPatterns=new Set<string>();
export const patternOf=(tube:TubeRow)=>tube.inkPattern??tube.id;

export function firstFlightPace(shown:Set<string>) {
  let tube:TubeRow|undefined;
  let visibleSeconds=0,visibleFrames=0;
  let effect=false, curved=false, settling=false, rest=0, frames=0;
  return {
    begin(row:TubeRow,opening:boolean){
      tube=!opening && !shown.has(patternOf(row))?row:undefined;
      visibleSeconds=visibleFrames=0;
      effect=curved=settling=false;rest=frames=0;
    },
    active:()=>!!tube,
    // Once the actual split, turn or echo has been visible for several frames,
    // stray fragments finish on the ordinary clock; settlement keeps its own hold.
    slowFlight:()=>!!tube && !settling && (visibleSeconds<.34 || visibleFrames<6),
    curved(){curved=true;},
    impact(stage:'impact'|'echo',children:boolean,continues:boolean,branches:number,bounces:number){
      if(!tube)return;
      if(tube.echoDelay) effect ||= stage==='echo';
      else if(tube.children) effect ||= children;
      else if(tube.seekRadius) effect ||= curved && (!tube.pierceTargets || continues);
      else if(tube.pierceTargets || tube.returns) effect ||= continues;
      else if(tube.chainJumps || tube.falls) effect ||= branches>0;
      else if(tube.bouncesPerBead) effect ||= bounces>=tube.bouncesPerBead;
      else effect=true;
    },
    settled(){if(tube){settling=true;rest=.23;frames=5;}},
    frame(real:number){
      if(effect && !settling){visibleSeconds+=real;visibleFrames++;}
      if(!settling)return;
      rest-=real;frames--;
      if(rest<=0 && frames<=0){
        if(effect && tube)shown.add(patternOf(tube));
        tube=undefined;settling=false;
      }
    },
    // Children and delayed echoes use the same clock as the launch.
    seconds(real:number,rate:number){
      if(curved || effect)return Math.min(real*Math.min(rate,.8),1/60);
      return Math.min(real*rate,1/30);
    }
  };
}
