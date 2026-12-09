/** 通过空间分格梳理密集敌群的位置和间距。 */
import type { Content } from './content.ts';
import type { Enemy, Point, Run } from './state.ts';
import { constrain } from './movement.ts';
import { isBossKind } from './content.ts';

// Buckets live for the run and are refilled on demand. A projectile-only step with no local
// search does no grid work. The fixed-size cells cover the islands, including negative ground.
interface Cell { foes: Enemy[]; sumX: number; sumZ: number }
interface Grid { tick: number; source: Enemy[]; count: number; cells: Map<number,Cell>; active: Cell[] }
const grids = new WeakMap<Run,Grid>();
const cellWidth = 3;
const key = (x: number,z: number) => (x + 32768) * 65536 + z + 32768;
function index(r: Run): Grid {
  let g = grids.get(r);
  if (!g) {
    g = {tick:-1,source:r.enemies,count:0,cells:new Map(),active:[]};
    grids.set(r,g);
  }
  if (r.tick === g.tick && r.enemies === g.source && r.enemies.length === g.count) return g;
  for (const b of g.active) { b.foes.length=0; b.sumX=0; b.sumZ=0; }
  g.active.length=0;
  g.source=r.enemies; g.count=r.enemies.length; g.tick=r.tick;
  for (const e of r.enemies) {
    if (e.hp <= 0) continue;
    const hash=key(Math.floor(e.x/cellWidth),Math.floor(e.z/cellWidth));
    let b=g.cells.get(hash);
    if (!b) { b={foes:[],sumX:0,sumZ:0}; g.cells.set(hash,b); }
    if (!b.foes.length) g.active.push(b);
    b.foes.push(e); b.sumX+=e.x; b.sumZ+=e.z;
  }
  return g;
}
/** A displacement during a combat step invalidates any previously queried bounds. */
export function movedFoes(r: Run): void {
  const g=grids.get(r);
  if (g) g.tick=-1;
}
/** Broad phase only. Attack shapes and body radii are still tested at the actual coordinates. */
export function nearbyFoes(r: Run, at: Point, radius: number): Enemy[] {
  if (r.enemies.length < 96 || radius > 16) return r.enemies;
  const cells=index(r).cells, result: Enemy[]=[];
  const lastX=Math.floor((at.x+radius)/cellWidth), lastZ=Math.floor((at.z+radius)/cellWidth);
  for (let x=Math.floor((at.x-radius)/cellWidth); x<=lastX; x++) {
    for (let z=Math.floor((at.z-radius)/cellWidth); z<=lastZ; z++) {
      const b=cells.get(key(x,z));
      if (b) for (const e of b.foes) result.push(e);
    }
  }
  return result;
}

/** Gentle personal space in packed 3 m cells. Telegraphs, bosses and charging dogs keep their
 * exact contact geometry. The occupied seat supplies a stable side even for coincident bodies. */
export function separateCrowd(r: Run, c: Content): void {
  if (r.surround?.active || r.enemies.length < c.rules.crowdSpacingFrom || r.tick % c.rules.crowdSpacingTicks) return;
  const g=index(r);
  let moved=false;
  for (const b of g.active) {
    const n=b.foes.length;
    if (n < c.rules.crowdCellPressure) continue;
    const x=b.sumX/n, z=b.sumZ/n;
    for (const e of b.foes) {
      if (e.seat === undefined || e.windup || e.rushSpeed || c.species[e.kind].behavior !== 'ant' && c.species[e.kind].behavior !== 'burst') continue;
      const seat=c.formationSeats[e.seat];
      const dx=x+seat.denseX*.45-e.x, dz=z+seat.denseZ*.45-e.z;
      const distance=Math.hypot(dx,dz);
      const scale=Math.min(1,c.rules.crowdSpacingStep/(distance || 1));
      e.x+=dx*scale; e.z+=dz*scale;
      constrain(e,c.map,c.rules.heroRadius);
      moved=true;
    }
  }
  if (moved) movedFoes(r);
}

/** At a stationary siege the front row attacks in relays. Check for the actual local crush;
 * a large population elsewhere on the island does not make a formation around the hero. */
export function musterSurround(r: Run,c: Content): void {
  const rules=c.rules;
  if (r.enemies.length<rules.surroundCount || r.vx*r.vx+r.vz*r.vz>1) {
    if (r.surround) delete r.surround;
    return;
  }
  if (r.tick % rules.crowdSpacingTicks) return;
  if (r.surround && (r.x-r.surround.x)**2+(r.z-r.surround.z)**2>.8**2) delete r.surround;
  if (r.surround?.active) return;
  // Evaluate the movable bodies before their step. Do not retain this pre-movement grid.
  const local=nearbyFoes(r,r,rules.surroundRadius);
  let count=0;
  for (const e of local) {
    if ((e.x-r.x)**2+(e.z-r.z)**2 <= rules.surroundRadius**2 && ++count>=rules.surroundCount) break;
  }
  movedFoes(r);
  if (count<rules.surroundCount) { delete r.surround; return; }
  r.surround ??= {x:r.x,z:r.z,since:r.tick,active:false};
  if (r.tick-r.surround.since >= rules.surroundSeconds*rules.ticksPerSecond) r.surround.active=true;
}
export function holdSurroundSeat(r: Run,c: Content,e: Enemy): boolean {
  const ring=r.surround;
  if (!ring?.active || e.seat===undefined || isBossKind(c, e.kind) || c.species[e.kind].behavior==='elite' ||
      e.windup || e.rushSpeed || e.recoverUntil>r.tick) return false;
  const spec=c.species[e.kind], rules=c.rules;
  const limit=r.crowdTier==='desktop' ? c.waves.at(-1)!.desktopCap : c.waves.at(-1)!.cap;
  const phase=Math.floor((r.tick-ring.since)/(rules.attackRelaySeconds*rules.ticksPerSecond));
  const relative=(e.seat-phase*rules.attackSeats%limit+limit)%limit;
  // A bow that has a shot and every previously committed attack use the regular attack logic.
  if (relative<rules.attackSeats || spec.behavior==='archer' && r.tick>=e.readyAt &&
      (r.x-e.x)**2+(r.z-e.z)**2 <= spec.castRange!**2) return false;
  const seat=c.formationSeats[e.seat];
  // The islands' long frontage is spread across the camera, with a little more room on the far bank.
  const x=ring.x+seat.denseX*1.18, z=ring.z-2.1+seat.denseZ*1.15;
  const dx=x-e.x, dz=z-e.z, length=Math.hypot(dx,dz);
  if (length>.025) {
    const weight=Math.min(1,spec.speed/(rules.ticksPerSecond*length));
    e.x+=dx*weight; e.z+=dz*weight; e.facing=Math.atan2(dx,dz);
    constrain(e,c.map,rules.heroRadius);
  } else e.facing=Math.atan2(r.x-e.x,r.z-e.z);
  return true;
}
