/** Several fixed physics steps, or an entire autoplay volley, can precede one
 * paint. Keep damage exact while grouping the ink and sound for that paint. */
export interface ImpactReadout {
  id:string; x:number; y:number; damage:number; killed:boolean; salvo:boolean
}

export function impactFrame() {
  const targets=new Map<string,ImpactReadout>();
  return {
    add(hit:ImpactReadout) {
      const previous=targets.get(hit.id);
      targets.set(hit.id,previous ? {...hit, damage:previous.damage+hit.damage,
        killed:previous.killed||hit.killed, salvo:previous.salvo&&hit.salvo} : hit);
    },
    take() {
      const hits=Array.from(targets.values());
      targets.clear();
      return hits;
    }
  };
}

export const inkLimits={rosettes:4,weaponMarks:3,damageLabels:8,sparks:[4,5,6,7,8,10,12,14],paper:36} as const;

/** Keep the centre legible even when all particles in that tier are in flight. */
export function contactInk(bounces:number,limit:number) {
  const n=Math.max(1,Math.min(bounces,limit));
  const tier=Math.min(7,Math.floor((n-1)*8/Math.max(1,limit)));
  return {tier,count:Math.min(2+n,inkLimits.sparks[tier]),
    diameter:3+7*(n-1)/Math.max(1,limit-1)};
}
