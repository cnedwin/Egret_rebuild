import type {Course} from './course.ts';
import {featuresFor,sampleLake} from './course-features.ts';

export const lakeLevelY=-1.38;

function smoothstep(a:number,b:number,v:number){
  const t=Math.max(0,Math.min(1,(v-a)/Math.max(1e-6,b-a)));
  return t*t*(3-2*t);
}

/** Landscape uses mirrored world X. Carve the channel wider than a terrain cell
 * on both sides so even the highest hairpin leaves open water under the wings. */
export function shoreHeightSampler(course:Course){
  const {ramp,landingStart}=featuresFor(course);
  const channel=[];
  for(let s=ramp-2;s<=landingStart+3;s+=1)channel.push(sampleLake(course,s));
  const halfRoad=course.widthM*.5+2.1;
  return (x:number,z:number)=>{
    let near=course.points[0]!,best=Infinity;
    for(let i=0;i<course.points.length;i+=2){
      const p=course.points[i]!,d=(x+p.x)**2+(z-p.z)**2;
      if(d<best){near=p;best=d;}
    }
    const dist=Math.sqrt(best),outer=(-x-near.x)*near.rx+(z-near.z)*near.rz;
    const sideMix=smoothstep(-halfRoad*.85,halfRoad*.95,outer);
    const away=Math.max(0,dist-halfRoad);
    const waves=.46*Math.sin(x*.078+.3*Math.cos(z*.06))*Math.cos(z*.072)+.22*Math.sin((x-z)*.045);
    const hillRise=smoothstep(1.2,22,away)*(4.8+3.1*Math.sin(z*.052+.8)+1.9*Math.cos(x*.048-.4));
    const seaDrop=smoothstep(26,64,away)*12.5;
    const innerBank=near.y-.52-smoothstep(0,18,Math.max(0,dist-halfRoad*.72))*8.2;
    const outerBank=near.y-.46+hillRise-seaDrop+waves*smoothstep(1.5,14,away);
    const bank=innerBank*(1-sideMix)+outerBank*sideMix;
    let nearest=Infinity;
    for(const p of channel)nearest=Math.min(nearest,(x+p.x)**2+(z-p.z)**2);
    const channelFloor=lakeLevelY-.92+smoothstep(13.4,28,Math.sqrt(nearest))*14.5;
    return Math.min(bank,channelFloor);
  };
}
