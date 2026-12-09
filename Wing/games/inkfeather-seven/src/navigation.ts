/** 岛上障碍、通行检测和绕墙追踪。 */
import type { Island, MapPoint as Point, Wall } from './content.ts';

export function walkable(map: Island, x: number, z: number, margin: number): boolean {
  if (Math.abs(x) > map.halfWidth - margin || Math.abs(z) > map.halfDepth - margin) return false;
  if (map.waterX && (x / (map.waterX + margin)) ** 2 + (z / (map.waterZ + margin)) ** 2 < 1 - 1e-10) return false;
  for (const wall of map.obstacles) {
    if (Math.abs(x - wall.x) < wall.halfWidth + margin - 1e-9 &&
        Math.abs(z - wall.z) < wall.halfDepth + margin - 1e-9) return false;
  }
  return true;
}

/** An actor slides along the nearer face. The movement and spawn code use identical extents. */
export function excludeWalls(p: Point, map: Island, margin: number): void {
  for (const wall of map.obstacles) {
    const x = p.x - wall.x, z = p.z - wall.z;
    const sx = wall.halfWidth + margin - Math.abs(x), sz = wall.halfDepth + margin - Math.abs(z);
    if (sx <= 0 || sz <= 0) continue;
    if (sx < sz) p.x = wall.x + (x < 0 ? -1 : 1) * (wall.halfWidth + margin);
    else p.z = wall.z + (z < 0 ? -1 : 1) * (wall.halfDepth + margin);
  }
}

/** Liang-Barsky slab intervals for a non-rotated gallery wall, inflated by the actor's radius. */
export function crossesWall(a: Point, b: Point, wall: Wall, margin: number): boolean {
  const hx = wall.halfWidth + margin - 1e-8, hz = wall.halfDepth + margin - 1e-8;
  const x = a.x - wall.x, z = a.z - wall.z, dx = b.x - a.x, dz = b.z - a.z;
  let begin = 0, end = 1;
  if (!dx) {
    if (Math.abs(x) >= hx) return false;
  } else {
    const t0 = (-hx - x) / dx, t1 = (hx - x) / dx;
    begin = Math.max(begin, Math.min(t0, t1));
    end = Math.min(end, Math.max(t0, t1));
    if (begin >= end) return false;
  }
  if (!dz) return Math.abs(z) < hz;
  const t0 = (-hz - z) / dz, t1 = (hz - z) / dz;
  return Math.max(begin, Math.min(t0, t1)) < Math.min(end, Math.max(t0, t1));
}

export function clearSegment(map: Island, a: Point, b: Point, margin: number): boolean {
  if (map.waterX) {
    const rx = map.waterX + margin, rz = map.waterZ + margin;
    const x = a.x / rx, z = a.z / rz, dx = (b.x - a.x) / rx, dz = (b.z - a.z) / rz;
    const t = Math.min(1, Math.max(0, -(x * dx + z * dz) / (dx * dx + dz * dz || 1)));
    if ((x + t * dx) ** 2 + (z + t * dz) ** 2 < 1 - 1e-9) return false;
  }
  for (const w of map.obstacles) if (crossesWall(a, b, w, margin)) return false;
  return true;
}

interface VisibilityGraph {
  corners: Point[]; distances: number[][]; goalCosts: number[];
  goalX: number; goalZ: number;
}
const graphs = new WeakMap<Island, Map<number, VisibilityGraph>>();
function graphFor(map: Island, margin: number): VisibilityGraph {
  let byRadius = graphs.get(map);
  if (!byRadius) { byRadius = new Map(); graphs.set(map, byRadius); }
  let graph = byRadius.get(margin);
  if (graph) return graph;
  const corners: Point[] = [];
  for (const wall of map.obstacles) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = wall.x + sx * (wall.halfWidth + margin + .04);
      const z = wall.z + sz * (wall.halfDepth + margin + .04);
      if (walkable(map, x, z, margin)) corners.push({x, z});
    }
  }
  if (map.waterX) {
    // A circumscribed twelve-sided ring keeps each chord clear of the water ellipse.
    const scale = 1.001 / Math.cos(Math.PI / 12);
    for (let i = 0; i < 12; i++) corners.push({ x: (map.waterX + margin) * scale * Math.cos(i * Math.PI / 6),
      z: (map.waterZ + margin) * scale * Math.sin(i * Math.PI / 6) });
  }
  const distances = corners.map(a => corners.map(b => clearSegment(map, a, b, margin) ? Math.hypot(b.x-a.x, b.z-a.z) : Infinity));
  for (let k = 0; k < corners.length; k++) for (let i = 0; i < corners.length; i++)
    for (let j = 0; j < corners.length; j++) distances[i][j] = Math.min(distances[i][j], distances[i][k] + distances[k][j]);
  graph = {corners, distances, goalCosts: [], goalX: NaN, goalZ: NaN};
  byRadius.set(margin, graph);
  return graph;
}

/** Every hunter sees the same hero this tick. Share destination costs across the entire pack. */
export function waypoint(map: Island, from: Point, to: Point, margin: number): Point {
  if (clearSegment(map, from, to, margin)) return to;
  const g = graphFor(map, margin);
  if (g.goalX !== to.x || g.goalZ !== to.z) {
    g.goalX = to.x; g.goalZ = to.z;
    const direct = g.corners.map(p => clearSegment(map, p, to, margin) ? Math.hypot(to.x-p.x, to.z-p.z) : Infinity);
    for (let i = 0; i < direct.length; i++) {
      let cost = direct[i];
      for (let j = 0; j < direct.length; j++) cost = Math.min(cost, g.distances[i][j] + direct[j]);
      g.goalCosts[i] = cost;
    }
  }
  let best = Infinity, next = to;
  for (let i = 0; i < g.corners.length; i++) {
    const p = g.corners[i], distance = Math.hypot(p.x-from.x, p.z-from.z);
    const cost = distance + g.goalCosts[i];
    if (distance > .00001 && cost < best && clearSegment(map, from, p, margin)) { next = p; best = cost; }
  }
  return next;
}
