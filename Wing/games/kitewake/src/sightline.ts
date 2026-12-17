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

/**
 * A kart immediately behind the player can fill the lower half of the screen even when
 * its centre misses every visibility ray. Rise above its driver before clipping the body.
 * Use the camera heading in render space (course X is mirrored) so a drift or a glance
 * moves the protected corridor with the player's view.
 */
export function rearPressure(player:ViewPoint,rivals:readonly ViewPoint[],cameraYaw:number,distance:number,weights?:Float32Array){
  const sin=Math.sin(cameraYaw), cos=Math.cos(cameraYaw);
  let pressure=0;
  for(let i=0;i<rivals.length;i++){
    const car=rivals[i]!;
    if(weights)weights[i]=0;
    const dx=player.x-car.x, dz=car.z-player.z;
    const behind=-dx*sin-dz*cos;
    if(behind<=.75 || behind>=distance+2.5)continue;
    const cross=Math.abs(dx*cos-dz*sin);
    const score=Math.min(1, (behind-.75)/1.4, (distance+2.5-behind)/2, (3.15-cross)/1.8,
                         (2.8-Math.abs(car.y-player.y))/1.4);
    if(score<=0)continue;
    const weight=score*score*(3-2*score);
    if(weights)weights[i]=weight;
    pressure=Math.max(pressure,weight);
  }
  return pressure;
}

/** A second threshold stops an overtaking rival flickering at the edge of the sight line. */
export function blocksChase(weight:number,wasHidden:boolean){
  return weight>(wasHidden?.29:.49);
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

/** The camera can pan across the next lane. Only cull a car behind the rear axle in course space. */
export function followsKart(player:ViewPoint & {yaw:number},other:ViewPoint){
  return (player.x-other.x)*Math.sin(player.yaw)+(player.z-other.z)*Math.cos(player.yaw)>1.15;
}

interface RaceOutput {
  readonly backend:string;
  readonly quality:string;
  readonly renderer:{readonly postProcess:{enabled:boolean}};
}

// A WebGL2 race may start on the direct colour path. Adopt a
// new output pipeline only when changing scenes. Resolution, shadow detail
// and the effects inside a running post chain still use adaptive quality.
// Explicit quality changes still take effect through app.setQuality. The
// first frame has no timing sample, so do not use qualityStats at setup.
const stagedOutput=new WeakSet<RaceOutput>();
export function selectRaceOutput(app:RaceOutput){
  if(app.backend!=='webgl2')return;
  const post=app.renderer.postProcess;
  if(app.quality==='low'&&!post.enabled)stagedOutput.add(app);
  if(stagedOutput.has(app))post.enabled=app.quality!=='low';
}
