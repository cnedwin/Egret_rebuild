import {content} from '../data.ts';
/** Visibility belongs to the scene. Perception, collisions, hits and calls keep their own rules. */
export function fogSight(meters:number, clear:boolean, inBeam:boolean, reach:number, rally:boolean){
  const {eyeRange,rallyEyeRange,nearBody,fadeMeters}=content.streetRules;
  const near=Math.max(0,Math.min(1,(nearBody-meters)/fadeMeters));
  const lit=inBeam?Math.max(0,Math.min(1,(reach-meters)/fadeMeters)):0;
  return {body:clear?Math.max(near,lit):0,eyes:clear && meters<=(rally?rallyEyeRange:eyeRange)};
}
