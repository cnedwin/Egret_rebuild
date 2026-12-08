import type {Course} from './course.ts';
import {featuresFor,sampleLake} from './course-features.ts';

export const lakeLevelY=-1.38;

/** Landscape uses mirrored world X. Carve the channel wider than a terrain cell
 * on both sides so even the highest hairpin leaves open water under the wings. */
export function shoreHeightSampler(course:Course){
  const {ramp,landingStart}=featuresFor(course);
  const channel=[];
  for(let s=ramp-2;s<=landingStart+3;s+=1)channel.push(sampleLake(course,s));
  return (x:number,z:number)=>{
    let near=course.points[0],best=Infinity;
    for(let i=0;i<course.points.length;i+=4){
      const p=course.points[i],d=(x+p.x)**2+(z-p.z)**2;
      if(d<best){near=p;best=d;}
    }
    const dist=Math.sqrt(best),outer=(-x-near.x)*near.rx+(z-near.z)*near.rz;
    const waves=.6*Math.sin(x*.10)*Math.cos(z*.083);
    const crest=Math.min(11,Math.max(0,dist-9)*.26)*(1+.43*Math.sin(z*.074));
    const coast=Math.max(0,dist-31)*.89;
    const bank=outer<0?near.y-.53-Math.max(0,dist-4)*.58:near.y-.6+crest-coast+waves*Math.min(1,dist/15);
    let nearest=Infinity;
    for(const p of channel)nearest=Math.min(nearest,(x+p.x)**2+(z-p.z)**2);
    return Math.min(bank,lakeLevelY-.85+Math.max(0,Math.sqrt(nearest)-13)*1.15);
  };
}
