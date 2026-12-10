export interface ViewPoint {x:number;y:number;z:number}
export interface SceneryBox extends ViewPoint {radius:number;height:number}

/** Set the pack camera from nearby traffic, with a quicker response when an item is approaching. */
export function packClearance(player:{x:number;z:number;y:number},rivals:ReadonlyArray<{x:number;z:number;y:number}>,warning:boolean){
  let traffic=0;
  for(const car of rivals){
    if(Math.abs(player.y-car.y)>3)continue;
    const separation=Math.hypot(player.x-car.x,player.z-car.z);
    traffic+=Math.min(1,Math.max(0,(10-separation)/5));
  }
  return Math.min(1,traffic/(warning?1.8:3.25));
}

/** A lane sample inside the kart's actual footprint must still read as occupied. */
export function underKart(x:number,z:number,car:{x:number;z:number;yaw:number}){
  const dx=x-car.x,dz=z-car.z,s=Math.sin(car.yaw),c=Math.cos(car.yaw);
  return Math.abs(dx*c-dz*s)<=1.24 && Math.abs(dx*s+dz*c)<=1.7;
}

/** Clip a viewing segment against an upright, padded roadside volume, including an eye inside it. */
export function obscures(eye:ViewPoint,target:ViewPoint,box:SceneryBox,margin=.65){
  let enter=0,exit=1;
  function clip(from:number,to:number,min:number,max:number){
    const delta=to-from;
    if(Math.abs(delta)<.00001)return from>=min&&from<=max;
    const a=(min-from)/delta,b=(max-from)/delta;
    enter=Math.max(enter,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));
    return enter<=exit;
  }
  const r=box.radius+margin;
  return clip(eye.x,target.x,box.x-r,box.x+r) &&
    clip(eye.z,target.z,box.z-r,box.z+r) &&
    clip(eye.y,target.y,box.y-margin,box.y+box.height+margin);
}

/** A nearby target gets equal screen weight to a distant one even when their depths differ greatly. */
export function framePair(eye:ViewPoint,near:ViewPoint,far:ViewPoint){
  const ax=near.x-eye.x,ay=near.y-eye.y,az=near.z-eye.z;
  const bx=far.x-eye.x,by=far.y-eye.y,bz=far.z-eye.z;
  const scale=Math.max(.1,Math.hypot(ax,ay,az))/Math.max(.1,Math.hypot(bx,by,bz));
  return {x:eye.x+(ax+bx*scale)*.5,y:eye.y+(ay+by*scale)*.5,z:eye.z+(az+bz*scale)*.5};
}

/** A tall pack camera looks past the rear axle at low speed. Limit its pitch
 * using the live vertical FOV so the rear tyre stays above the bottom hints.
 * Wider angles that already frame the kart retain their original look target. */
export function chaseAimHeight(eyeY:number, tyreY:number, rearRange:number, aimRange:number, desiredY:number, fov:number) {
  const tyrePitch = Math.atan2(tyreY-eyeY, Math.max(.1, rearRange));
  const safePitch = tyrePitch + Math.atan(.68 * Math.tan(fov * Math.PI / 360));
  return Math.min(desiredY, eyeY + Math.max(.1, aimRange) * Math.tan(safePitch));
}
