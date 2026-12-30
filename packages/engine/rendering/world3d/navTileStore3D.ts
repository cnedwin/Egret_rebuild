// SPDX-License-Identifier: Apache-2.0
// The tiles of a navigation mesh that are in memory, joined at their edges, and
// every question asked of them: the nearest place, a straight walk, a move that
// slides along edges, and a path that may use jumps, ladders and teleports. A
// page and its worker each hold one, fed with the same tiles in the same order.
// Corners are pulled tight with the published funnel method (M. Mononen, "Simple
// Stupid Funnel Algorithm"); the search is A* over rectangles.
import { World3DError } from './core3D.js';
import { NAV_SIDE_X, NAV_SIDE_Z, type NavTileConfig3D, type NavTileData3D } from './navTileBuild3D.js';

/** A connection as it is sent between the two ends of a port. */
export interface NavLinkRecord3D {
  readonly id: number;
  readonly from: readonly [number, number, number];
  readonly to: readonly [number, number, number];
  readonly twoWay: boolean;
  readonly cost: number;
  readonly ability: string;
  readonly snap: number;
  readonly enabled: boolean;
}
/** A found path in the form it is sent: x, y, z for each point. */
export interface NavFoundPath3D {
  readonly points: number[];
  readonly complete: boolean;
  /** The goal lies over a tile that is not in memory, and the path leads to where the ground, or a connection, goes on. */
  readonly beyond: boolean;
  readonly cost: number;
  /** For each connection used: the point it starts at, its id, and 1 when taken from `to` to `from`. */
  readonly links: number[];
  /** Keys of the tiles the path crosses. */
  readonly tiles: number[];
}
export interface NavSearch3D {
  readonly start: readonly [number, number, number];
  readonly end: readonly [number, number, number];
  readonly snap: number;
  readonly abilities: readonly string[] | undefined;
  readonly followSurface: boolean;
}

interface End {
  tile: Tile | undefined;
  poly: number;
  x: number;
  y: number;
  z: number;
}
interface Link {
  record: NavLinkRecord3D;
  readonly from: End;
  readonly to: End;
}
/** Openings across one side of a tile: own rectangle, other rectangle, first and end cell. */
type Seam = number[];
interface Tile {
  data: NavTileData3D;
  readonly key: number;
  readonly slot: number;
  readonly x: number;
  readonly z: number;
  readonly near: (Tile | undefined)[];
  readonly seams: Seam[];
  readonly ends: { link: Link; end: End }[];
}

export const NAV_TILE_HALF_RANGE = 32768;
const WORLD = NAV_TILE_HALF_RANGE;
/** The number a tile is known by; tiles run from -32768 to 32767 along both axes. */
export const navTileKey3D = (tx: number, tz: number): number => (tx + WORLD) * 65536 + tz + WORLD;
export const navTileX3D = (key: number): number => Math.floor(key / 65536) - WORLD;
export const navTileZ3D = (key: number): number => (key % 65536) - WORLD;
/** How far inside an opening's ends a path passes, which keeps it off the exact edge of the ground. */
const INSET = 1e-3;
const EDGE = 1e-6;
/** Enough to be on one side of an edge, and so little that a walk from there still counts as along the edge. */
const HAIR = 1e-9;
/** Up to this many connections cheaper than the ground they skip, a search knows where each may lead. */
const CHEAP = 48;
const end = (): End => ({ tile: undefined, poly: 0, x: 0, y: 0, z: 0 });

/** Turn from a to b as seen from o: above zero when b lies to the right of a. */
const turn = (ox: number, oz: number, ax: number, az: number, bx: number, bz: number): number =>
  (ax - ox) * (bz - oz) - (az - oz) * (bx - ox);

export class NavTileStore3D {
  readonly config: NavTileConfig3D;
  readonly tiles = new Map<number, Tile>();
  readonly #links = new Map<number, Link>();
  readonly #slots: (Tile | undefined)[] = [];
  readonly #free: number[] = [];
  readonly #size: number;
  #last: Tile | undefined;
  /** Rectangles and bytes held, kept as tiles come and go. */
  polygons = 0;
  bytes = 0;

  /** Where the latest question ended: written by `locate`, `nearest`, `trace` and `move`. */
  outTile: Tile | undefined;
  outPoly = 0;
  outX = 0;
  outY = 0;
  outZ = 0;
  /** Whether an edge stopped the latest `move`. */
  blocked = false;
  #visited: Set<number> | undefined;

  constructor(config: NavTileConfig3D) {
    this.config = config;
    this.#size = config.cell * config.cells;
  }

  // ---- tiles ---------------------------------------------------------------------
  /** Put a tile in, or in place of the one that is there. */
  put(data: NavTileData3D): void {
    const key = navTileKey3D(data.tx, data.tz);
    let tile = this.tiles.get(key);
    if (tile) {
      this.#count(tile.data, -1);
      tile.data = data;
    } else {
      const slot = this.#free.pop() ?? this.#slots.length;
      tile = {
        data,
        key,
        slot,
        x: data.tx * this.#size,
        z: data.tz * this.#size,
        near: [undefined, undefined, undefined, undefined],
        seams: [[], [], [], []],
        ends: []
      };
      this.#slots[slot] = tile;
      this.tiles.set(key, tile);
      for (let d = 0; d < 4; d++) {
        const other = this.tiles.get(navTileKey3D(data.tx + NAV_SIDE_X[d]!, data.tz + NAV_SIDE_Z[d]!));
        tile.near[d] = other;
        if (other) other.near[(d + 2) % 4] = tile;
      }
    }
    this.#count(data, 1);
    for (let d = 0; d < 4; d++) this.#stitch(tile, d);
    this.#attachNear(tile);
  }
  drop(key: number): void {
    const tile = this.tiles.get(key);
    if (!tile) return;
    this.tiles.delete(key);
    this.#count(tile.data, -1);
    this.#slots[tile.slot] = undefined;
    this.#free.push(tile.slot);
    if (this.#last === tile) this.#last = undefined;
    this.outTile = undefined;
    for (let d = 0; d < 4; d++) {
      const other = tile.near[d];
      if (!other) continue;
      other.near[(d + 2) % 4] = undefined;
      other.seams[(d + 2) % 4]!.length = 0;
    }
    this.#attachNear(tile);
  }
  #count(data: NavTileData3D, sign: number): void {
    this.polygons += data.polyCount * sign;
    this.bytes +=
      sign *
      (data.cellStart.byteLength +
        data.spanY.byteLength +
        data.spanPoly.byteLength +
        data.rects.byteLength +
        data.linkStart.byteLength +
        data.links.byteLength +
        data.borderCell.byteLength * 2 +
        data.borderY.byteLength);
  }
  /** Join one side of a tile to its neighbor: places match when each tile knows the other's height there. */
  #stitch(tile: Tile, d: number): void {
    const other = tile.near[d],
      seam = tile.seams[d]!;
    seam.length = 0;
    if (!other) return;
    const back = other.seams[(d + 2) % 4]!,
      { borderStart, borderCell, borderPoly, borderY } = tile.data,
      o = other.data,
      n = tile.data.cells;
    back.length = 0;
    for (let i = borderStart[d]!; i < borderStart[d + 1]!; i++) {
      const at = borderCell[i]!,
        column = d === 0 ? at * n : d === 1 ? at : d === 2 ? at * n + n - 1 : (n - 1) * n + at,
        y = borderY[i]!;
      let poly = -1;
      for (let s = o.cellStart[column]!; s < o.cellStart[column + 1]!; s++)
        if (Math.abs(o.spanY[s]! - y) < 1e-3) poly = o.spanPoly[s]!;
      if (poly < 0) continue;
      const own = borderPoly[i]!,
        k = seam.length - 4;
      if (k >= 0 && seam[k] === own && seam[k + 1] === poly && seam[k + 3] === at) {
        seam[k + 3] = at + 1;
        back[k + 3] = at + 1;
      } else {
        seam.push(own, poly, at, at + 1);
        back.push(poly, own, at, at + 1);
      }
    }
  }

  // ---- connections ---------------------------------------------------------------
  setLink(record: NavLinkRecord3D): void {
    const known = this.#links.get(record.id);
    if (known) {
      known.record = record;
      this.#detach(known);
      this.#attach(known);
      return;
    }
    const link: Link = { record, from: end(), to: end() };
    this.#links.set(record.id, link);
    this.#attach(link);
  }
  deleteLink(id: number): void {
    const link = this.#links.get(id);
    if (!link) return;
    this.#detach(link);
    this.#links.delete(id);
  }
  /** True when both ends of a connection stand on ground that is in memory. */
  isLinkAttached(id: number): boolean {
    const link = this.#links.get(id);
    return link?.from.tile !== undefined && link.to.tile !== undefined;
  }
  #detach(link: Link): void {
    for (const place of [link.from, link.to]) {
      const ends = place.tile?.ends;
      if (ends) for (let i = ends.length - 1; i >= 0; i--) if (ends[i]!.end === place) ends.splice(i, 1);
      place.tile = undefined;
    }
  }
  #attach(link: Link): void {
    const { from, to, snap } = link.record;
    for (let i = 0; i < 2; i++) {
      const point = i === 0 ? from : to,
        place = i === 0 ? link.from : link.to;
      if (!this.nearest(point[0], point[1], point[2], snap)) continue;
      const tile = this.outTile!;
      place.tile = tile;
      place.poly = this.outPoly;
      place.x = this.outX;
      place.y = this.outY;
      place.z = this.outZ;
      // In the order of their numbers, not of their arrival: of two ways at one price a search takes the first it meets.
      let at = tile.ends.length;
      while (at > 0 && tile.ends[at - 1]!.link.record.id > link.record.id) at--;
      tile.ends.splice(at, 0, { link, end: place });
    }
  }
  /** Find the ground again for every connection with an end on or beside a tile that changed. */
  #attachNear(tile: Tile): void {
    if (this.#links.size === 0) return;
    for (const link of this.#links.values()) {
      const { from, to, snap } = link.record,
        // An end just short of the tile takes part of its height from the tile's first cells.
        reach = snap + this.config.cell;
      if (
        link.from.tile === tile ||
        link.to.tile === tile ||
        this.#beside(tile, from[0], from[2], reach) ||
        this.#beside(tile, to[0], to[2], reach)
      ) {
        this.#detach(link);
        this.#attach(link);
      }
    }
  }
  #beside(tile: Tile, x: number, z: number, reach: number): boolean {
    const size = this.#size;
    return x > tile.x - reach && x < tile.x + size + reach && z > tile.z - reach && z < tile.z + size + reach;
  }

  // ---- places --------------------------------------------------------------------
  #tileAt(tx: number, tz: number): Tile | undefined {
    const last = this.#last;
    if (last && last.data.tx === tx && last.data.tz === tz) return last;
    if (tx < -WORLD || tx >= WORLD || tz < -WORLD || tz >= WORLD) return undefined;
    const tile = this.tiles.get(navTileKey3D(tx, tz));
    if (tile) this.#last = tile;
    return tile;
  }
  /** True when a tile in memory covers any of these world cells. */
  #anyTile(x0: number, z0: number, x1: number, z1: number): boolean {
    const { cells } = this.config,
      firstX = Math.max(-WORLD, Math.floor(x0 / cells)),
      firstZ = Math.max(-WORLD, Math.floor(z0 / cells)),
      lastX = Math.min(WORLD - 1, Math.floor(x1 / cells)),
      lastZ = Math.min(WORLD - 1, Math.floor(z1 / cells));
    for (let tz = firstZ; tz <= lastZ; tz++)
      for (let tx = firstX; tx <= lastX; tx++) if (this.tiles.has(navTileKey3D(tx, tz))) return true;
    return false;
  }
  /** The standing place over or under a point, no farther up or down than `reach`. */
  locate(x: number, y: number, z: number, reach: number): boolean {
    const { cell, cells } = this.config,
      gx = Math.floor(x / cell),
      gz = Math.floor(z / cell),
      tx = Math.floor(gx / cells),
      tz = Math.floor(gz / cells),
      tile = this.#tileAt(tx, tz);
    if (!tile) return false;
    const data = tile.data,
      column = (gz - tz * cells) * cells + gx - tx * cells;
    let best = -1,
      distance = reach;
    for (let s = data.cellStart[column]!; s < data.cellStart[column + 1]!; s++) {
      const dy = Math.abs(data.spanY[s]! - y);
      if (dy <= distance) {
        distance = dy;
        best = s;
      }
    }
    if (best < 0) return false;
    this.outTile = tile;
    this.outPoly = data.spanPoly[best]!;
    this.outX = x;
    this.outZ = z;
    this.outY = this.#smooth(data.spanY[best]!, x, z);
    return true;
  }
  /** The standing place nearest a point within `reach`, measured straight through the air. */
  nearest(x: number, y: number, z: number, reach: number): boolean {
    const { cell, cells } = this.config,
      gx = Math.floor(x / cell),
      gz = Math.floor(z / cell),
      rings = Math.ceil(reach / cell);
    // Far from every tile in memory there is nothing to go through cell by cell.
    if (!this.#anyTile(gx - rings, gz - rings, gx + rings, gz + rings)) return false;
    let best = reach * reach,
      bestTile: Tile | undefined,
      bestSpan = -1,
      bestX = 0,
      bestZ = 0;
    // Square rings of cells outward; a ring farther than the best place found ends the search.
    for (let ring = 0; ring <= rings; ring++) {
      const least = Math.max(ring - 1, 0) * cell;
      if (least * least > best) break;
      for (let j = -ring; j <= ring; j++) {
        const step = Math.abs(j) === ring ? 1 : ring * 2;
        for (let i = -ring; i <= ring; i += step || 1) {
          const cx = gx + i,
            cz = gz + j,
            tx = Math.floor(cx / cells),
            tz = Math.floor(cz / cells),
            tile = this.#tileAt(tx, tz);
          if (!tile) continue;
          const px = Math.min(Math.max(x, cx * cell + EDGE), (cx + 1) * cell - EDGE),
            pz = Math.min(Math.max(z, cz * cell + EDGE), (cz + 1) * cell - EDGE),
            flat = (px - x) * (px - x) + (pz - z) * (pz - z);
          if (flat > best) continue;
          const data = tile.data,
            column = (cz - tz * cells) * cells + cx - tx * cells;
          for (let s = data.cellStart[column]!; s < data.cellStart[column + 1]!; s++) {
            const dy = data.spanY[s]! - y,
              distance = flat + dy * dy;
            if (distance < best || (distance === best && bestSpan < 0)) {
              best = distance;
              bestTile = tile;
              bestSpan = s;
              bestX = px;
              bestZ = pz;
            }
          }
        }
      }
    }
    if (!bestTile) return false;
    this.outTile = bestTile;
    this.outPoly = bestTile.data.spanPoly[bestSpan]!;
    this.outX = bestX;
    this.outZ = bestZ;
    this.outY = this.#smooth(bestTile.data.spanY[bestSpan]!, bestX, bestZ);
    return true;
  }
  /** Height of the ground in a cell close to `y`, or `y` itself where there is none within a step. */
  #heightNear(gx: number, gz: number, y: number): number {
    const { cells, climb } = this.config,
      tx = Math.floor(gx / cells),
      tz = Math.floor(gz / cells),
      tile = this.#tileAt(tx, tz);
    if (!tile) return y;
    const data = tile.data,
      column = (gz - tz * cells) * cells + gx - tx * cells;
    let best = y,
      distance = climb;
    for (let s = data.cellStart[column]!; s < data.cellStart[column + 1]!; s++) {
      const dy = Math.abs(data.spanY[s]! - y);
      if (dy <= distance) {
        distance = dy;
        best = data.spanY[s]!;
      }
    }
    return best;
  }
  /** Blend the heights of the four cells whose middles surround a place; `y` is that of the place's own cell. */
  #smooth(y: number, x: number, z: number): number {
    const { cell } = this.config,
      gx = Math.floor(x / cell),
      gz = Math.floor(z / cell),
      fx = x / cell - gx - 0.5,
      fz = z / cell - gz - 0.5,
      sx = fx < 0 ? -1 : 1,
      sz = fz < 0 ? -1 : 1,
      wx = Math.abs(fx),
      wz = Math.abs(fz);
    const across = this.#heightNear(gx + sx, gz, y),
      along = this.#heightNear(gx, gz + sz, y),
      both = this.#heightNear(gx + sx, gz + sz, y);
    return (y * (1 - wx) + across * wx) * (1 - wz) + (along * (1 - wx) + both * wx) * wz;
  }
  /** Height of one rectangle's own ground at a place in or at the edge of it. */
  #heightIn(tile: Tile, poly: number, x: number, z: number): number {
    const { cell } = this.config,
      { rects, cells, cellStart, spanPoly, spanY } = tile.data,
      p = poly * 4,
      cx = Math.min(Math.max(Math.floor((x - tile.x) / cell), rects[p]!), rects[p + 2]! - 1),
      cz = Math.min(Math.max(Math.floor((z - tile.z) / cell), rects[p + 1]!), rects[p + 3]! - 1),
      column = cz * cells + cx;
    for (let s = cellStart[column]!; s < cellStart[column + 1]!; s++)
      if (spanPoly[s] === poly) return this.#smooth(spanY[s]!, x, z);
    return 0;
  }

  // ---- walking -------------------------------------------------------------------
  #nextTile: Tile | undefined;
  #nextPoly = 0;
  /** What lies across one side of a rectangle at a cell position along it. */
  #cross(tile: Tile, poly: number, d: number, at: number): boolean {
    const { rects, cells, linkStart, links } = tile.data,
      p = poly * 4,
      limit = d === 0 ? rects[p + 2]! : d === 1 ? rects[p + 3]! : d === 2 ? rects[p]! : rects[p + 1]!;
    if (d < 2 ? limit === cells : limit === 0) {
      const seam = tile.seams[d]!;
      for (let i = 0; i < seam.length; i += 4)
        if (seam[i] === poly && at >= seam[i + 2]! - EDGE && at <= seam[i + 3]! + EDGE) {
          this.#nextTile = tile.near[d];
          this.#nextPoly = seam[i + 1]!;
          return true;
        }
      return false;
    }
    for (let i = linkStart[poly]! * 4; i < linkStart[poly + 1]! * 4; i += 4)
      if (links[i] === d && at >= links[i + 2]! - EDGE && at <= links[i + 3]! + EDGE) {
        this.#nextTile = tile;
        this.#nextPoly = links[i + 1]!;
        return true;
      }
    return false;
  }
  /** The side the latest `trace` was stopped at. */
  #wall = 0;
  /**
   * Walk straight over the ground from a place in a known rectangle. Returns the share of the way that is open, and
   * leaves the place reached in `out`.
   */
  trace(from: Tile, fromPoly: number, px: number, pz: number, tx: number, tz: number): number {
    const { cell } = this.config,
      dx = tx - px,
      dz = tz - pz,
      sideX = dx > 0 ? 0 : 2,
      sideZ = dz > 0 ? 1 : 3;
    let tile = from,
      poly = fromPoly,
      at = 0,
      swaps = 0;
    this.#visited?.add(tile.key);
    for (let guard = 0; guard < 65536; guard++) {
      const { rects } = tile.data,
        p = poly * 4;
      const wallX = tile.x + (dx > 0 ? rects[p + 2]! : rects[p]!) * cell,
        wallZ = tile.z + (dz > 0 ? rects[p + 3]! : rects[p + 1]!) * cell,
        toX = dx === 0 ? Infinity : (wallX - px) / dx,
        toZ = dz === 0 ? Infinity : (wallZ - pz) / dz,
        first = Math.min(toX, toZ);
      if (first >= 1) {
        at = 1;
        break;
      }
      if (first > at) at = first;
      const x = px + dx * at,
        z = pz + dz * at,
        alongX = (x - tile.x) / cell,
        alongZ = (z - tile.z) / cell;
      let d = toX <= toZ ? sideX : sideZ,
        open = this.#cross(tile, poly, d, d === sideX ? alongZ : alongX);
      // Through a corner either side will do.
      if (!open && Math.abs(toX - toZ) * (Math.abs(dx) + Math.abs(dz)) < EDGE) {
        const other = d === sideX ? sideZ : sideX;
        open = this.#cross(tile, poly, other, other === sideX ? alongZ : alongX);
        if (open) d = other;
      }
      // Along the very edge of a rectangle the ground beside it may go on where this one ends.
      if (!open && swaps < 8) {
        const lower = d === sideX ? rects[p + 1]! : rects[p]!,
          upper = d === sideX ? rects[p + 3]! : rects[p + 2]!,
          here = d === sideX ? alongZ : alongX;
        if (Math.abs(here - lower) < EDGE)
          open = this.#cross(tile, poly, d === sideX ? 3 : 2, d === sideX ? alongX : alongZ);
        else if (Math.abs(here - upper) < EDGE)
          open = this.#cross(tile, poly, d === sideX ? 1 : 0, d === sideX ? alongX : alongZ);
        if (open) swaps++;
      }
      if (!open) {
        this.#wall = d;
        break;
      }
      if (tile !== this.#nextTile) this.#visited?.add(this.#nextTile!.key);
      tile = this.#nextTile!;
      poly = this.#nextPoly;
    }
    this.outTile = tile;
    this.outPoly = poly;
    this.outX = px + dx * at;
    this.outZ = pz + dz * at;
    return at;
  }
  /** Walk toward a ground position, sliding along edges; false when the start is not on the mesh. */
  move(x: number, y: number, z: number, tx: number, tz: number): boolean {
    this.blocked = false;
    if (!this.locate(x, y, z, this.config.height)) return false;
    let px = x,
      pz = z,
      goalX = tx,
      goalZ = tz;
    for (let slide = 0; slide < 4; slide++) {
      if (this.trace(this.outTile!, this.outPoly, px, pz, goalX, goalZ) >= 1) break;
      this.blocked = true;
      // Keep the part of the move that runs along the edge, a hair inside it.
      const inside = NAV_SIDE_X[this.#wall]! + NAV_SIDE_Z[this.#wall]! > 0 ? -1e-4 : 1e-4;
      if (this.#wall % 2 === 0) goalX = px = this.outX + inside;
      else goalZ = pz = this.outZ + inside;
      if (this.#wall % 2 === 0) pz = this.outZ;
      else px = this.outX;
    }
    this.#keepIn(this.outX, this.outZ, EDGE);
    this.outY = this.#heightIn(this.outTile!, this.outPoly, this.outX, this.outZ);
    return true;
  }
  /** Put `out` at a place just inside its rectangle: rounding must not leave it in the next cell, which may be closed. */
  #keepIn(x: number, z: number, inset: number): void {
    const tile = this.outTile!,
      { cell } = this.config,
      { rects } = tile.data,
      p = this.outPoly * 4;
    this.outX = Math.min(Math.max(x, tile.x + rects[p]! * cell + inset), tile.x + rects[p + 2]! * cell - inset);
    this.outZ = Math.min(Math.max(z, tile.z + rects[p + 1]! * cell + inset), tile.z + rects[p + 3]! * cell - inset);
  }

  // ---- search --------------------------------------------------------------------
  // Nodes of the running search. A rectangle becomes a node when it is first reached.
  #nodes = 0;
  #room = 0;
  #where = new Float64Array(0);
  #cost = new Float64Array(0);
  #nodeX = new Float64Array(0);
  #nodeZ = new Float64Array(0);
  #parent = new Int32Array(0);
  #chain = new Int32Array(0);
  #side = new Uint8Array(0);
  #low = new Uint16Array(0);
  #high = new Uint16Array(0);
  #closed = new Uint8Array(0);
  #via: (Link | undefined)[] = [];
  #buckets = new Int32Array(4096);
  #heapNode = new Int32Array(1024);
  #heapScore = new Float64Array(1024);
  #heap = 0;
  // Connections cheaper than the ground they skip, and the least left to pay after taking each.
  readonly #cheap: { x: number; z: number; ex: number; ez: number; cost: number; rest: number }[] = [];
  #cheapCount = 0;
  /** The least part of the straight distance that has to be paid; 1 unless there are very many cheap connections. */
  #least = 1;
  #goalX = 0;
  #goalZ = 0;

  #node(tile: Tile, poly: number): number {
    const where = tile.slot * 65536 + poly;
    let bucket = ((Math.imul(tile.slot, 0x9e3779b1) ^ Math.imul(poly, 0x85ebca6b)) >>> 8) & (this.#buckets.length - 1);
    for (let i = this.#buckets[bucket]!; i >= 0; i = this.#chain[i]!) if (this.#where[i] === where) return i;
    const node = this.#nodes++;
    if (node === this.#room) this.#grow();
    if (node > this.#buckets.length) {
      this.#buckets = new Int32Array(this.#buckets.length * 4).fill(-1);
      const mask = this.#buckets.length - 1;
      for (let i = 0; i < node; i++) {
        const key = this.#where[i]!,
          at = ((Math.imul(Math.floor(key / 65536), 0x9e3779b1) ^ Math.imul(key % 65536, 0x85ebca6b)) >>> 8) & mask;
        this.#chain[i] = this.#buckets[at]!;
        this.#buckets[at] = i;
      }
      bucket = ((Math.imul(tile.slot, 0x9e3779b1) ^ Math.imul(poly, 0x85ebca6b)) >>> 8) & mask;
    }
    this.#where[node] = where;
    this.#cost[node] = Infinity;
    this.#closed[node] = 0;
    this.#chain[node] = this.#buckets[bucket]!;
    this.#buckets[bucket] = node;
    return node;
  }
  #grow(): void {
    const room = (this.#room = Math.max(this.#room * 2, 2048));
    const real = (a: Float64Array): Float64Array<ArrayBuffer> => {
        const b = new Float64Array(room);
        b.set(a);
        return b;
      },
      whole = (a: Int32Array): Int32Array<ArrayBuffer> => {
        const b = new Int32Array(room);
        b.set(a);
        return b;
      },
      short = (a: Uint16Array): Uint16Array<ArrayBuffer> => {
        const b = new Uint16Array(room);
        b.set(a);
        return b;
      },
      byte = (a: Uint8Array): Uint8Array<ArrayBuffer> => {
        const b = new Uint8Array(room);
        b.set(a);
        return b;
      };
    this.#where = real(this.#where);
    this.#cost = real(this.#cost);
    this.#nodeX = real(this.#nodeX);
    this.#nodeZ = real(this.#nodeZ);
    this.#parent = whole(this.#parent);
    this.#chain = whole(this.#chain);
    this.#side = byte(this.#side);
    this.#closed = byte(this.#closed);
    this.#low = short(this.#low);
    this.#high = short(this.#high);
  }
  #push(node: number, score: number): void {
    let i = this.#heap++;
    if (i === this.#heapNode.length) {
      const nodes = new Int32Array(i * 2),
        scores = new Float64Array(i * 2);
      nodes.set(this.#heapNode);
      scores.set(this.#heapScore);
      this.#heapNode = nodes;
      this.#heapScore = scores;
    }
    const nodes = this.#heapNode,
      scores = this.#heapScore;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (scores[parent]! <= score) break;
      nodes[i] = nodes[parent]!;
      scores[i] = scores[parent]!;
      i = parent;
    }
    nodes[i] = node;
    scores[i] = score;
  }
  #pop(): number {
    const nodes = this.#heapNode,
      scores = this.#heapScore,
      top = nodes[0]!,
      size = --this.#heap,
      node = nodes[size]!,
      score = scores[size]!;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= size) break;
      if (child + 1 < size && scores[child + 1]! < scores[child]!) child++;
      if (scores[child]! >= score) break;
      nodes[i] = nodes[child]!;
      scores[i] = scores[child]!;
      i = child;
    }
    nodes[i] = node;
    scores[i] = score;
    return top;
  }
  /** Never more than what is left to pay, teleports included, so the first time the goal is taken is the cheapest. */
  #left(x: number, z: number): number {
    let left = Math.hypot(x - this.#goalX, z - this.#goalZ) * this.#least;
    for (let i = 0; i < this.#cheapCount; i++) {
      const c = this.#cheap[i]!,
        way = Math.hypot(x - c.x, z - c.z) + c.rest;
      if (way < left) left = way;
    }
    return left;
  }
  #usable(link: Link, abilities: readonly string[] | undefined): boolean {
    return (
      link.record.enabled &&
      link.from.tile !== undefined &&
      link.to.tile !== undefined &&
      (abilities === undefined || abilities.includes(link.record.ability))
    );
  }
  #findCheap(abilities: readonly string[] | undefined): void {
    this.#cheapCount = 0;
    this.#least = 1;
    let count = 0,
      least = 1;
    const add = (a: End, b: End, cost: number): void => {
      const length = Math.hypot(a.x - b.x, a.z - b.z);
      if (cost >= length) return;
      least = Math.min(least, cost / length);
      if (++count > CHEAP) return;
      const c = (this.#cheap[this.#cheapCount++] ??= { x: 0, z: 0, ex: 0, ez: 0, cost: 0, rest: 0 });
      c.x = a.x;
      c.z = a.z;
      c.ex = b.x;
      c.ez = b.z;
      c.cost = cost;
      c.rest = cost + Math.hypot(b.x - this.#goalX, b.z - this.#goalZ);
    };
    for (const link of this.#links.values()) {
      if (!this.#usable(link, abilities)) continue;
      add(link.from, link.to, link.record.cost);
      if (link.record.twoWay) add(link.to, link.from, link.record.cost);
    }
    // Weighing each against each would take longer than the search. No way costs less than its length times the best
    // price per length among them, which is a poorer guide and still never too much.
    if (count > CHEAP) {
      this.#cheapCount = 0;
      this.#least = least;
      return;
    }
    // One cheap connection may lead to another; repeat until nothing gets shorter.
    for (let changed = this.#cheapCount > 1; changed; ) {
      changed = false;
      for (let i = 0; i < this.#cheapCount; i++) {
        const a = this.#cheap[i]!;
        for (let j = 0; j < this.#cheapCount; j++) {
          const b = this.#cheap[j]!,
            rest = a.cost + Math.hypot(a.ex - b.x, a.ez - b.z) + b.rest;
          if (rest < a.rest - 1e-9) {
            a.rest = rest;
            changed = true;
          }
        }
      }
    }
  }
  #offer(from: number, tile: Tile, poly: number, d: number, low: number, high: number, link: Link | undefined): void {
    const node = this.#node(tile, poly);
    if (this.#closed[node]) return;
    const fx = this.#nodeX[from]!,
      fz = this.#nodeZ[from]!;
    let x: number,
      z: number,
      cost = this.#cost[from]!;
    if (link) {
      const a = d === 0 ? link.from : link.to,
        b = d === 0 ? link.to : link.from;
      cost += Math.hypot(a.x - fx, a.z - fz) + link.record.cost;
      x = b.x;
      z = b.z;
    } else {
      // Pass the opening where the way from here to the goal through it is shortest.
      const { cell } = this.config,
        p = poly * 4,
        { rects } = tile.data,
        facingX = d % 2 === 0,
        wall = facingX
          ? tile.x + (d === 0 ? rects[p]! : rects[p + 2]!) * cell
          : tile.z + (d === 1 ? rects[p + 1]! : rects[p + 3]!) * cell,
        origin = facingX ? tile.z : tile.x,
        near = Math.abs(wall - (facingX ? fx : fz)),
        far = Math.abs(wall - (facingX ? this.#goalX : this.#goalZ)),
        a = facingX ? fz : fx,
        b = facingX ? this.#goalZ : this.#goalX,
        best = near + far < 1e-9 ? a : a + ((b - a) * near) / (near + far),
        at = Math.min(Math.max(best, origin + low * cell), origin + high * cell);
      x = facingX ? wall : at;
      z = facingX ? at : wall;
      cost += Math.hypot(x - fx, z - fz);
    }
    if (cost >= this.#cost[node]!) return;
    this.#cost[node] = cost;
    this.#nodeX[node] = x;
    this.#nodeZ[node] = z;
    this.#parent[node] = from;
    this.#side[node] = d;
    this.#low[node] = low;
    this.#high[node] = high;
    this.#via[node] = link;
    this.#push(node, cost + this.#left(x, z));
  }

  /** True where a rectangle's ground goes on into a tile that is not in memory. */
  #atFrontier(tile: Tile, poly: number): boolean {
    const { rects, cells, borderStart, borderPoly } = tile.data,
      p = poly * 4;
    for (let d = 0; d < 4; d++) {
      if (tile.near[d] || (d < 2 ? rects[p + 2 + d]! !== cells : rects[p + d - 2]! !== 0)) continue;
      for (let i = borderStart[d]!; i < borderStart[d + 1]!; i++) if (borderPoly[i] === poly) return true;
    }
    return false;
  }
  /** True when a connection could be taken from this end but for its far end lying over a tile not in memory. */
  #leadsOn(link: Link, place: End, abilities: readonly string[] | undefined): boolean {
    const { record } = link,
      out = place === link.from,
      far = out ? link.to : link.from,
      [x, , z] = out ? record.to : record.from,
      { cell, cells } = this.config;
    return (
      far.tile === undefined &&
      record.enabled &&
      (out || record.twoWay) &&
      (abilities === undefined || abilities.includes(record.ability)) &&
      !this.#tileAt(Math.floor(Math.floor(x / cell) / cells), Math.floor(Math.floor(z / cell) / cells))
    );
  }
  /** Find a path, pausing often. Tiles and connections must stay as they are until it is done. */
  *search(ask: NavSearch3D): Generator<void, NavFoundPath3D | undefined> {
    const { start, end: goal, abilities } = ask;
    const { cell, cells } = this.config,
      found = this.nearest(goal[0], goal[1], goal[2], ask.snap),
      beyond =
        !found &&
        !this.#tileAt(Math.floor(Math.floor(goal[0] / cell) / cells), Math.floor(Math.floor(goal[2] / cell) / cells));
    if (!found && !beyond) return undefined;
    const goalTile = found ? this.outTile : undefined,
      goalPoly = this.outPoly,
      goalY = found ? this.outY : goal[1];
    this.#goalX = found ? this.outX : goal[0];
    this.#goalZ = found ? this.outZ : goal[2];
    if (!this.nearest(start[0], start[1], start[2], ask.snap)) return undefined;
    const startX = this.outX,
      startY = this.outY,
      startZ = this.outZ;
    this.#findCheap(abilities);
    this.#nodes = 0;
    this.#heap = 0;
    this.#buckets.fill(-1);
    const first = this.#node(this.outTile!, this.outPoly);
    this.#cost[first] = 0;
    this.#nodeX[first] = startX;
    this.#nodeZ[first] = startZ;
    this.#parent[first] = -1;
    this.#via[first] = undefined;
    this.#push(first, 0);
    let nearest = first,
      nearestDistance = Infinity,
      complete = false,
      leadsOn = false,
      steps = 0;
    while (this.#heap > 0) {
      const node = this.#pop();
      if (this.#closed[node]) continue;
      this.#closed[node] = 1;
      const where = this.#where[node]!,
        tile = this.#slots[Math.floor(where / 65536)]!,
        poly = where % 65536;
      if (tile === goalTile && poly === goalPoly) {
        nearest = node;
        complete = true;
        break;
      }
      if (beyond && this.#atFrontier(tile, poly)) {
        nearest = node;
        leadsOn = true;
        break;
      }
      const { rects, linkStart, links } = tile.data,
        p = poly * 4,
        dx = Math.max(tile.x + rects[p]! * cell - this.#goalX, 0, this.#goalX - tile.x - rects[p + 2]! * cell),
        dz = Math.max(tile.z + rects[p + 1]! * cell - this.#goalZ, 0, this.#goalZ - tile.z - rects[p + 3]! * cell),
        distance = dx * dx + dz * dz;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = node;
      }
      for (let i = linkStart[poly]! * 4; i < linkStart[poly + 1]! * 4; i += 4)
        this.#offer(node, tile, links[i + 1]!, links[i]!, links[i + 2]!, links[i + 3]!, undefined);
      for (let d = 0; d < 4; d++) {
        const other = tile.near[d];
        if (!other || (d < 2 ? rects[p + 2 + d]! !== cells : rects[p + d - 2]! !== 0)) continue;
        const seam = tile.seams[d]!;
        for (let i = 0; i < seam.length; i += 4)
          if (seam[i] === poly) this.#offer(node, other, seam[i + 1]!, d, seam[i + 2]!, seam[i + 3]!, undefined);
      }
      for (let i = 0; i < tile.ends.length; i++) {
        const { link, end: place } = tile.ends[i]!;
        if (place.poly !== poly) continue;
        if (beyond && !leadsOn) leadsOn = this.#leadsOn(link, place, abilities);
        if (!this.#usable(link, abilities)) continue;
        if (place === link.from) this.#offer(node, link.to.tile!, link.to.poly, 0, 0, 0, link);
        else if (link.record.twoWay) this.#offer(node, link.from.tile!, link.from.poly, 1, 0, 0, link);
      }
      if (++steps % 32 === 0) yield;
    }
    // Where the path ends: the goal, or the place nearest it on the nearest ground that can be reached.
    let endX = this.#goalX,
      endY = goalY,
      endZ = this.#goalZ;
    const lastTile = this.#slots[Math.floor(this.#where[nearest]! / 65536)]!,
      lastPoly = this.#where[nearest]! % 65536;
    if (!complete) {
      const { rects } = lastTile.data,
        p = lastPoly * 4;
      endX = Math.min(Math.max(endX, lastTile.x + rects[p]! * cell + INSET), lastTile.x + rects[p + 2]! * cell - INSET);
      endZ = Math.min(
        Math.max(endZ, lastTile.z + rects[p + 1]! * cell + INSET),
        lastTile.z + rects[p + 3]! * cell - INSET
      );
      endY = this.#heightIn(lastTile, lastPoly, endX, endZ);
    }
    const chain: number[] = [];
    for (let node = nearest; node >= 0; node = this.#parent[node]!) chain.push(node);
    chain.reverse();
    const points: number[] = [startX, startY, startZ],
      used: number[] = [];
    let portals: number[] = [],
      fromX = startX,
      fromZ = startZ,
      cost = 0;
    for (let i = 1; i <= chain.length; i++) {
      const node = i < chain.length ? chain[i]! : -1,
        link = node >= 0 ? this.#via[node] : undefined;
      if (node >= 0 && !link) {
        const where = this.#where[node]!,
          tile = this.#slots[Math.floor(where / 65536)]!,
          { rects } = tile.data,
          poly = where % 65536,
          p = poly * 4,
          d = this.#side[node]!,
          low = this.#low[node]! * cell + INSET,
          high = this.#high[node]! * cell - INSET;
        // Left and right as a walker crossing the opening sees them.
        if (d % 2 === 0) {
          const x = tile.x + (d === 0 ? rects[p]! : rects[p + 2]!) * cell,
            left = tile.z + (d === 0 ? low : high),
            right = tile.z + (d === 0 ? high : low);
          portals.push(x, left, x, right, node);
        } else {
          const z = tile.z + (d === 1 ? rects[p + 1]! : rects[p + 3]!) * cell,
            left = tile.x + (d === 1 ? high : low),
            right = tile.x + (d === 1 ? low : high);
          portals.push(left, z, right, z, node);
        }
        continue;
      }
      let toX = endX,
        toY = endY,
        toZ = endZ;
      if (link) {
        const leave = this.#side[node] === 0 ? link.from : link.to;
        toX = leave.x;
        toY = leave.y;
        toZ = leave.z;
      }
      const section = points.length - 3;
      this.#pull(points, portals, fromX, fromZ, toX, toY, toZ);
      yield;
      yield* this.#shorten(points, section);
      if (ask.followSurface) this.#follow(points, section);
      for (let k = section + 3; k < points.length; k += 3)
        cost += Math.hypot(points[k]! - points[k - 3]!, points[k + 2]! - points[k - 1]!);
      if (link) {
        const reversed = this.#side[node]!,
          land = reversed ? link.from : link.to;
        used.push(points.length / 3 - 1, link.record.id, reversed);
        points.push(land.x, land.y, land.z);
        cost += link.record.cost;
        fromX = land.x;
        fromZ = land.z;
        portals = [];
      }
    }
    // The tiles the finished path lies on: a change to any of them may close it.
    const visited = new Set<number>();
    this.#visited = visited;
    for (let i = 0, k = 0; i + 3 < points.length; i += 3) {
      if (used[k] === i / 3) k += 3;
      else if (this.locate(points[i]!, points[i + 1]!, points[i + 2]!, this.config.height))
        this.trace(this.outTile!, this.outPoly, points[i]!, points[i + 2]!, points[i + 3]!, points[i + 5]!);
    }
    this.#visited = undefined;
    return { points, complete, beyond: leadsOn, cost, links: used, tiles: [...visited] };
  }
  /** Pull a string through the openings of a section and append its corners. */
  #pull(
    points: number[],
    portals: number[],
    fromX: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number
  ): void {
    const count = portals.length / 5;
    let apexX = fromX,
      apexZ = fromZ,
      leftX = fromX,
      leftZ = fromZ,
      rightX = fromX,
      rightZ = fromZ,
      leftAt = -1,
      rightAt = -1;
    const corner = (x: number, z: number, at: number): void => {
      const n = points.length;
      if (Math.abs(points[n - 3]! - x) < 1e-9 && Math.abs(points[n - 1]! - z) < 1e-9) return;
      const where = this.#where[portals[at * 5 + 4]!]!;
      points.push(x, this.#heightIn(this.#slots[Math.floor(where / 65536)]!, where % 65536, x, z), z);
    };
    for (let i = 0; i <= count; i++) {
      const last = i === count,
        lx = last ? toX : portals[i * 5]!,
        lz = last ? toZ : portals[i * 5 + 1]!,
        rx = last ? toX : portals[i * 5 + 2]!,
        rz = last ? toZ : portals[i * 5 + 3]!;
      if (turn(apexX, apexZ, rightX, rightZ, rx, rz) <= 0) {
        if ((rightX === apexX && rightZ === apexZ) || turn(apexX, apexZ, leftX, leftZ, rx, rz) > 0) {
          rightX = rx;
          rightZ = rz;
          rightAt = i;
          // The end itself lies between both sides: a straight walk from here reaches it.
          if (last) break;
        } else {
          // The right side crossed the left: the left end is a corner, and the string starts again from it.
          corner(leftX, leftZ, leftAt);
          apexX = rightX = leftX;
          apexZ = rightZ = leftZ;
          i = rightAt = leftAt;
          continue;
        }
      }
      if (turn(apexX, apexZ, leftX, leftZ, lx, lz) >= 0) {
        if ((leftX === apexX && leftZ === apexZ) || turn(apexX, apexZ, rightX, rightZ, lx, lz) < 0) {
          leftX = lx;
          leftZ = lz;
          leftAt = i;
        } else {
          corner(rightX, rightZ, rightAt);
          apexX = leftX = rightX;
          apexZ = leftZ = rightZ;
          i = leftAt = rightAt;
        }
      }
    }
    const n = points.length;
    if (Math.abs(points[n - 3]! - toX) > 1e-9 || Math.abs(points[n - 1]! - toZ) > 1e-9) points.push(toX, toY, toZ);
  }
  /** Leave out corners of a section that a straight walk makes needless. */
  *#shorten(points: number[], section: number): Generator<void, void> {
    const kept: number[] = [points[section]!, points[section + 1]!, points[section + 2]!];
    let steps = 0;
    for (let i = section; i + 3 < points.length; ) {
      let next = i + 3;
      for (let j = Math.min(points.length - 3, i + 72); j > i + 3; j -= 3) {
        if (++steps % 16 === 0) yield;
        if (this.isStraight(points, i, j)) {
          next = j;
          break;
        }
      }
      kept.push(points[next]!, points[next + 1]!, points[next + 2]!);
      i = next;
    }
    points.length = section;
    for (let i = 0; i < kept.length; i++) points.push(kept[i]!);
  }
  /** True when the ground is open in a straight line between two points of a list. */
  isStraight(points: ArrayLike<number>, i: number, j: number): boolean {
    const { height, climb } = this.config;
    if (!this.locate(points[i]!, points[i + 1]!, points[i + 2]!, height)) return false;
    if (this.trace(this.outTile!, this.outPoly, points[i]!, points[i + 2]!, points[j]!, points[j + 2]!) < 1)
      return false;
    return Math.abs(this.#heightIn(this.outTile!, this.outPoly, points[j]!, points[j + 2]!) - points[j + 1]!) <= climb;
  }
  /** Add points where the ground between two corners rises or falls away from the straight line. */
  #follow(points: number[], section: number): void {
    const { cell } = this.config,
      source = points.slice(section);
    points.length = section + 3;
    for (let i = 0; i + 3 < source.length; i += 3) {
      const ax = source[i]!,
        az = source[i + 2]!,
        dx = source[i + 3]! - ax,
        dz = source[i + 5]! - az,
        steps = Math.max(Math.ceil(Math.hypot(dx, dz) / cell), 1),
        heights: number[] = [source[i + 1]!],
        xs: number[] = [ax],
        zs: number[] = [az];
      // Walk from step to step and stay in the rectangles walked over: a line along the very edge of the ground lies as
      // much over the closed cells beside it.
      let open = this.locate(ax, source[i + 1]!, az, this.config.height);
      for (let k = 1; k < steps; k++) {
        const x = ax + (dx * k) / steps,
          z = az + (dz * k) / steps;
        open &&= this.trace(this.outTile!, this.outPoly, xs[k - 1]!, zs[k - 1]!, x, z) >= 1;
        if (open) this.#keepIn(x, z, HAIR);
        xs.push(open ? this.outX : x);
        zs.push(open ? this.outZ : z);
        heights.push(open ? this.#heightIn(this.outTile!, this.outPoly, this.outX, this.outZ) : heights[k - 1]!);
      }
      heights.push(source[i + 4]!);
      xs.push(source[i + 3]!);
      zs.push(source[i + 5]!);
      for (let from = 0; from < steps; ) {
        // Reach as far as the straight line stays within a few centimeters of the ground.
        let to = from + 1;
        while (to < steps && to - from < 64) {
          const slope = (heights[to + 1]! - heights[from]!) / (to + 1 - from);
          let fits = true;
          for (let k = from + 1; k <= to && fits; k++)
            fits = Math.abs(heights[from]! + slope * (k - from) - heights[k]!) < 0.05;
          if (!fits) break;
          to++;
        }
        points.push(xs[to]!, heights[to]!, zs[to]!);
        from = to;
      }
    }
  }

  // ---- drawing -------------------------------------------------------------------
  /**
   * Positions for showing the mesh: triangles of the ground, or lines around the rectangles, of the tiles within
   * `reach` of a place.
   */
  draw(x: number, z: number, reach: number, lift: number, lines: boolean): number[] {
    const { cell } = this.config,
      positions: number[] = [];
    for (const tile of this.tiles.values()) {
      if (!this.#beside(tile, x, z, reach)) continue;
      const { rects, polyCount } = tile.data;
      for (let p = 0; p < polyCount; p++) {
        const x0 = rects[p * 4]!,
          z0 = rects[p * 4 + 1]!,
          x1 = rects[p * 4 + 2]!,
          z1 = rects[p * 4 + 3]!;
        const at = (cx: number, cz: number): void => {
          const px = tile.x + cx * cell,
            pz = tile.z + cz * cell;
          positions.push(px, this.#heightIn(tile, p, px, pz) + lift, pz);
        };
        const STEP = 4;
        if (lines) {
          for (let cx = x0; cx < x1; cx += STEP) {
            const nx = Math.min(cx + STEP, x1);
            at(cx, z0);
            at(nx, z0);
            at(cx, z1);
            at(nx, z1);
          }
          for (let cz = z0; cz < z1; cz += STEP) {
            const nz = Math.min(cz + STEP, z1);
            at(x0, cz);
            at(x0, nz);
            at(x1, cz);
            at(x1, nz);
          }
        } else
          for (let cz = z0; cz < z1; cz += STEP)
            for (let cx = x0; cx < x1; cx += STEP) {
              const nx = Math.min(cx + STEP, x1),
                nz = Math.min(cz + STEP, z1);
              at(cx, cz);
              at(cx, nz);
              at(nx, cz);
              at(nx, cz);
              at(cx, nz);
              at(nx, nz);
            }
        if (positions.length > 6e6)
          throw new World3DError('WORLD3D_BUDGET', 'navigation debug geometry; ask for a smaller radius');
      }
    }
    return positions;
  }
}
