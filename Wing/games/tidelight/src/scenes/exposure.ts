import type { Trace } from '../rules.ts';

export type Incident={dir:number; mask:number; depth:number; back?:number};
export const clamp01=(v:number)=>Math.max(0,Math.min(1,v));

/** Sample the same edges the light field draws. A receiver can have more
 * than one incident colour. Keep the first direction but collect all bits. */
export function indexExposure(trace:Trace) {
  const hits=new Map<number,Incident>();
  for(const edge of trace.segments){
    if(edge.kind==='portal' || edge.to<0)continue;
    const current=hits.get(edge.to);
    const depth=edge.sourceDepth+1;
    if(!current){
      hits.set(edge.to,{dir:edge.dir,mask:edge.color,depth,back:edge.returnDepth});
      continue;
    }
    current.mask|=edge.color;
    if(depth<current.depth){
      current.depth=depth;
      current.dir=edge.dir;
    }
    if(edge.returnDepth!==undefined && (current.back===undefined || edge.returnDepth<current.back)){
      current.back=edge.returnDepth;
    }
  }
  return hits;
}

/** Same spacing in cell units as the crest in beam.ts. No extra clock. */
export const crestSpacing=2.55;
export function sampleOptic(hit:Incident|undefined,forward:number,back:number,calm:boolean){
  if(!hit || calm)return 0;
  if(back>=0){
    if(hit.back===undefined)return 0;
    return clamp01(1-Math.abs(back-hit.back)*1.65)**2;
  }
  const phase=(forward-hit.depth)/crestSpacing;
  return clamp01(1-Math.abs(phase-Math.round(phase))*crestSpacing*2.15)**2;
}

/** A held exposure cracks the casing open. Only a confirmed solution
 * springs past the stop. Cancelling closes it on the very next draw. */
export function facePhase(lit:boolean,trial:boolean,age:number,calm:boolean,from=0){
  if(!lit)return 0;
  const rest=trial ? .62 : 1;
  if(calm || age>=.38)return rest;
  const open=1-(1-clamp01(age/.19))**3;
  const spring=trial?0:.14*Math.sin(Math.PI*clamp01((age-.07)/.31));
  return from+(rest-from)*open+spring;
}
