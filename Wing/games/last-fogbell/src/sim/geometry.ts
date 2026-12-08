import { content } from '../data.ts';
import type { GameState, Guard, Spot } from '../state.ts';
interface StreetQueries {
  move(p:Spot,dx:number,dz:number,radius:number):boolean;
  routeLength(from:Spot,to:Spot):number;
  heading(from:Spot,to:Spot):Spot|undefined;
  ray(from:Spot,angle:number,range:number):number;
}
let streetQueries:StreetQueries|null=null;
export function setStreetQueries(queries:StreetQueries|null){streetQueries=queries;}
export const distance = (a: Spot, b: Spot) => Math.hypot(b.x - a.x, b.z - a.z);
export const angleTo = (a: Spot, b: Spot) => Math.atan2(b.x - a.x, b.z - a.z);
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
export function free(x: number, z: number, r = .36) {
  const b = content.map.bounds;
  return x >= b.left + r && x <= b.right - r && z >= b.top + r && z <= b.bottom - r && !content.map.walls.some(o => Math.abs(x - o.x) < o.w / 2 + r && Math.abs(z - o.z) < o.d / 2 + r);
}
// Slab 求交：墙体首交点也是射击在墙面产生弹孔的位置。
export function wallDistance(a: Spot, angle: number, range: number, expand = 0) {
  if(streetQueries && !expand && range>0) return streetQueries.ray(a,angle,range);
  let best = range;
  const dx = Math.sin(angle), dz = Math.cos(angle);
  for (const b of content.map.walls) {
    // Clip the ray against both slabs without allocating axis arrays per wall.
    const halfX=b.w/2+expand, halfZ=b.d/2+expand;
    let lo=0, hi=best;
    if(Math.abs(dx)<1e-8){
      if(a.x<b.x-halfX || a.x>b.x+halfX)continue;
    }else{
      const near=(b.x-halfX-a.x)/dx, far=(b.x+halfX-a.x)/dx;
      lo=Math.max(lo,Math.min(near,far));
      hi=Math.min(hi,Math.max(near,far));
      if(hi<lo)continue;
    }
    if(Math.abs(dz)<1e-8){
      if(a.z<b.z-halfZ || a.z>b.z+halfZ)continue;
    }else{
      const near=(b.z-halfZ-a.z)/dz, far=(b.z+halfZ-a.z)/dz;
      lo=Math.max(lo,Math.min(near,far));
      hi=Math.min(hi,Math.max(near,far));
    }
    if(hi>=lo)best=lo;
  }
  return best;
}
export function visible(a: Spot, b: Spot) {
  const d = distance(a, b);
  return wallDistance(a, angleTo(a, b), d) >= d - .0001;
}
export function slide(p: Spot, dx: number, dz: number, r = .36) {
  if(streetQueries?.move(p,dx,dz,r)) return;
  if (free(p.x + dx, p.z, r))
    p.x += dx;
  if (free(p.x, p.z + dz, r))
    p.z += dz;
}
// 地图小径的可见角点构成图。直线不通时找最短可通拐角，供守卫和自动走位共用。
let corners: Spot[] = [];
let next: number[][] = [];
let distances: number[][] = [];
let signature: unknown;
function graph() {
  if (signature === content.map.walls)
    return;
  signature = content.map.walls;
  corners = [];
  for (const w of content.map.walls)
    for (const dx of [-1, 1])
      for (const dz of [-1, 1]) {
        const p = { x: w.x + dx * (w.w / 2 + .65), z: w.z + dz * (w.d / 2 + .65) };
        if (free(p.x, p.z, .4))
          corners.push(p);
      }
  distances = corners.map((a, i) => corners.map((b, j) => i === j ? 0 : walkLine(a, b) ? distance(a, b) : Infinity));
  next = corners.map((_, i) => corners.map((__, j) => j));
  for (let k = 0; k < corners.length; k++)
    for (let i = 0; i < corners.length; i++)
      for (let j = 0; j < corners.length; j++) {
        const d = distances[i][k] + distances[k][j];
        if (d < distances[i][j]) {
          distances[i][j] = d;
          next[i][j] = next[i][k];
        }
      }
}
function walkLine(a: Spot, b: Spot) {
  const d = distance(a, b);
  return wallDistance(a, angleTo(a, b), d, .4) >= d - .0001;
}
function cornerRoute(a:Spot,b:Spot){
  let target=b;
  graph();
  let best = Infinity;
  const exits = corners.map((p, i) => ({ p, i })).filter(({ p }) => walkLine(p, b));
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i];
    if (!walkLine(a, p))
      continue;
    for (const end of exits) {
      const d = distance(a, p) + distances[i][end.i] + distance(end.p, b);
      if (d < best) {
        best = d;
        target = distance(a, p) < .05 ? corners[next[i][end.i]] : p;
      }
    }
  }
  return {target,length:best};
}
export function walkingDistance(a:Spot,b:Spot){
  if(walkLine(a,b))return distance(a,b);
  return streetQueries?streetQueries.routeLength(a,b):cornerRoute(a,b).length;
}
export function pathDirection(a: Spot, b: Spot): Spot {
  let target=b;
  if(!walkLine(a,b)){
    const heading=streetQueries?.heading(a,b);
    if(heading)return heading;
    target=cornerRoute(a,b).target;
  }
  const d = distance(a, target);
  return d > .001 ? { x: (target.x - a.x) / d, z: (target.z - a.z) / d } : { x: 0, z: 0 };
}


/** 实弹、示踪与右杆准星共用墙面或守卫的首个交点。 */
export function shotRay(s:GameState){
  const p=s.player;
  const dx = Math.sin(p.angle), dz = Math.cos(p.angle);
  let reach = wallDistance(p, p.angle, content.weapon.range);
  let victim:Guard|undefined;
  for (const g of s.guards) {
    if (g.hp <= 0)
      continue;
    const x = g.x - p.x, z = g.z - p.z, along = x * dx + z * dz, side = Math.abs(x * dz - z * dx);
    const radius = content.streetRules.hitRadius;
    if (along <= 0 || side > radius)
      continue;
    const near = Math.max(0, along - Math.sqrt(radius * radius - side * side));
    if (near < reach) {
      reach = near;
      victim = g;
    }
  }
  return {dx,dz,reach,victim};
}

export function firingPoint(s:GameState){
  const {dx,dz,reach}=shotRay(s),range=Math.min(5,reach);
  return [s.player.x+dx*range,s.stance==='crouch'?.77:1.05,s.player.z+dz*range];
}
