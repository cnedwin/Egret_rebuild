import { content, type Corridor, type Point } from './data.ts';
import { state, type Projectile } from './state.ts';

const deg=Math.PI/180;
export function corridorReady():boolean {
  return state.turn>=state.corridorReadyTurn;
}
export function corridorAimAngle(c:Corridor=content.arena.corridor):number {
  return Math.atan2(c.entryX-content.rules.originX,content.rules.originY-c.entryY)/deg;
}
/** The tongue lies across the opening. Only crossing upwards can engage it:
 * merely overlapping the mouth while escaping a rail never redirects a ball. */
export function corridorCrossing(from:Point,to:Point,c:Corridor=content.arena.corridor):boolean {
  if(from.y<c.entryY || to.y>c.entryY || to.y>=from.y) return false;
  const x=from.x+(to.x-from.x)*(c.entryY-from.y)/(to.y-from.y);
  return Math.abs(x-c.entryX)<=c.entryWidth/2;
}
export function guidedVelocity(speed:number):Point {
  const x=speed/Math.hypot(1,content.rules.corridorSlope);
  return {x:x*content.arena.corridor.direction,y:-x*content.rules.corridorSlope};
}
export function enterCorridor(p:Projectile):boolean {
  if(!corridorReady() || p.guided || p.generation!==0 || p.vy>=0 || !state.shot?.projectiles.includes(p)) return false;
  const c=content.arena.corridor, v=guidedVelocity(Math.hypot(p.vx,p.vy));
  p.x=c.entryX; p.y=c.bottom-content.rules.radius-1;
  p.vx=v.x; p.vy=v.y; p.guided=true;
  state.corridorReadyTurn=state.turn+content.rules.corridorCooldown;
  return true;
}
/** Angles use screen coordinates (positive clockwise). Integrating the linear
 * decay makes a frame split at the end of the 0.8 s boost deterministic. */
function rotorAfter(dt:number) {
  const tuning=content.mechanisms.rotor;
  const deceleration=tuning.boostDegPerSecond!/tuning.decaySeconds!;
  const active=Math.min(dt,state.rotorBoost/deceleration);
  const extra=active*(state.rotorBoost-deceleration*active/2);
  const base=content.arena.rotor.baseDegPerSecond;
  const angle=state.rotorAngle+base*dt+Math.sign(base)*extra;
  return {angle:((angle%360)+360)%360,boost:Math.max(0,state.rotorBoost-deceleration*active)};
}
export function predictedRotorAngle(dt:number):number { return rotorAfter(dt).angle; }
export function advanceRotor(dt:number):void {
  const {angle,boost}=rotorAfter(dt);
  state.rotorAngle=angle;
  state.rotorBoost=boost;
}
export function strikeRotor():void { state.rotorBoost=content.mechanisms.rotor.boostDegPerSecond!; }

export interface Surface {
  distance:number; normal:Point; kind:'wall'|'drain'|'obstacle'|'enemy'|'entry'|'rotor'|'arch'; id:string; speedScale:number;
}
export function reflected(dir:Point,n:Point):Point {
  const dot=dir.x*n.x+dir.y*n.y;
  return {x:dir.x-2*dot*n.x,y:dir.y-2*dot*n.y};
}
/** Ray against an oriented box expanded by the projectile radius: four flats
 * and four circular corner quadrants, matching circle/box physics contacts. */
function boxContact(pos:Point,dir:Point,center:Point,w:number,h:number,angle:number,r:number) {
  const co=Math.cos(angle*deg),si=Math.sin(angle*deg);
  const rx=pos.x-center.x,ry=pos.y-center.y;
  const x=rx*co+ry*si,y=-rx*si+ry*co;
  const dx=dir.x*co+dir.y*si,dy=-dir.x*si+dir.y*co;
  let best:{distance:number;normal:Point}|null=null;
  function accept(d:number,nx:number,ny:number) {
    if(d<-.00001 || !Number.isFinite(d) || nx*dx+ny*dy>=-1e-7 || (best && d>=best.distance)) return;
    best={distance:Math.max(d,0),normal:{x:nx*co-ny*si,y:nx*si+ny*co}};
  }
  for(const sign of [-1,1]){
    const vertical=(sign*(w/2+r)-x)/dx;
    if(Math.abs(y+dy*vertical)<=h/2) accept(vertical,sign,0);
    const horizontal=(sign*(h/2+r)-y)/dy;
    if(Math.abs(x+dx*horizontal)<=w/2) accept(horizontal,0,sign);
  }
  for(const sx of [-1,1]) for(const sy of [-1,1]){
    const cx=x-sx*w/2, cy=y-sy*h/2, along=cx*dx+cy*dy;
    const disc=along*along-(cx*cx+cy*cy-r*r);
    if(disc<0 || along>=0) continue;
    const d=-along-Math.sqrt(disc),nx=(cx+d*dx)/r,ny=(cy+d*dy)/r;
    if(nx*sx>=0 && ny*sy>=0) accept(d,nx,ny);
  }
  return best;
}
export function nextSurface(pos:Point,dir:Point,ignore:string|null,allowEntry:boolean,rotorAngle:number,ignoreEnemies=false,struck?:readonly string[]):Surface|null {
  const {arena,rules}=content;
  let closest:Surface|null=null;
  function offer(distance:number,nx:number,ny:number,kind:Surface['kind'],id:string,speedScale=1) {
    if(distance<-.00001 || !Number.isFinite(distance) || (closest && distance>=closest.distance)) return;
    closest={distance:Math.max(0,distance),normal:{x:nx,y:ny},kind,id,speedScale};
  }
  function box(center:Point,w:number,h:number,angle:number,kind:Surface['kind'],id:string){
    const h1=boxContact(pos,dir,center,w,h,angle,rules.radius);
    if(h1) offer(h1.distance,h1.normal.x,h1.normal.y,kind,id,content.mechanisms[kind]?.speedScale??1);
  }
  if(dir.x<-.0000001) offer((arena.left+rules.radius-pos.x)/dir.x,1,0,'wall','west');
  if(dir.x>.0000001) offer((arena.right-rules.radius-pos.x)/dir.x,-1,0,'wall','east');
  if(dir.y<-.0000001) offer((arena.top+rules.radius-pos.y)/dir.y,0,1,'wall','roof');
  if(dir.y>.0000001) offer((arena.drain-pos.y)/dir.y,0,-1,'drain','drain');
  function circle(center:Point,r:number,kind:'obstacle'|'enemy',id:string,speedScale=1) {
    const dx=pos.x-center.x,dy=pos.y-center.y,along=dx*dir.x+dy*dir.y;
    if(along>=0) return;
    const disc=along*along-(dx*dx+dy*dy-r*r);
    if(disc<0) return;
    const distance=Math.max(0,-along-Math.sqrt(disc));
    const nx=dx+dir.x*distance,ny=dy+dir.y*distance,length=Math.hypot(nx,ny);
    if(length>0) offer(distance,nx/length,ny/length,kind,id,speedScale);
  }
  for(const o of arena.obstacles) circle(o,o.radius+rules.radius,'obstacle',o.id,content.mechanisms[o.kind].speedScale);
  const c=arena.corridor;
  if(allowEntry && dir.y<0 && pos.y>=c.entryY){
    const d=(c.entryY-pos.y)/dir.y;
    if(Math.abs(pos.x+dir.x*d-c.entryX)<=c.entryWidth/2) offer(d,0,1,'entry','tongue');
  }
  const railY=(c.top+c.bottom)/2, thickness=c.wallThickness;
  box({x:c.left-thickness/2,y:railY},thickness,c.bottom-c.top,0,'arch','rail-left');
  box({x:c.right+thickness/2,y:railY},thickness,c.bottom-c.top,0,'arch','rail-right');
  box(arena.arch,arena.arch.width,arena.arch.height,arena.arch.angle,'arch','lintel');
  box(arena.rotor,arena.rotor.width,arena.rotor.height,rotorAngle,'rotor','rotor');
  if(!ignoreEnemies) for(const e of state.enemies) if(e.id!==ignore && !struck?.includes(e.id)) {
    const center={x:rules.columnX[e.col],y:rules.rowY+e.row*rules.rowPitch};
    circle(center,rules.enemyRadius+rules.radius,'enemy',e.id);
  }
  return closest;
}
