import type { BossDef } from './data.ts';

// A single pendulum drives the oil pan, light mask and every projected silhouette.
// Fractions of the flip duration mark the gust, the reverse swing and the two settling peaks.
const swing=[[0,0],[.16,1],[.39,-.83],[.59,.57],[.78,-.38],[1,0]];
export function lampMotion(age:number,def:BossDef,reduced:boolean) {
  if(age<0) return {angle:0,stretch:1,tilt:0};
  const {peak,stretch,tilt,residual}=def.lamp;
  const time=age/def.flipTime;
  let angle=0;
  if(reduced) angle=peak;
  else if(time>=1) angle=residual*Math.sin((age-def.flipTime)*5.8);
  else {
    const end=swing.findIndex(k=>k[0]>=time);
    if(end>0) {
      const [a,b]=[swing[end-1],swing[end]];
      const mix=(1-Math.cos(Math.PI*(time-a[0])/(b[0]-a[0])))/2;
      angle=peak*(a[1]+(b[1]-a[1])*mix);
    }
  }
  const fraction=angle/peak;
  const settled=.22*Math.min(1,time);
  return {angle,stretch:1+(stretch-1)*(settled+(1-settled)*Math.abs(fraction)),tilt:tilt*fraction};
}
