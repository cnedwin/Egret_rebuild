// SPDX-License-Identifier: Apache-2.0
// Builds one square tile of a tiled navigation mesh. The scene around the tile is
// sampled into columns of solid ground, places a body cannot stand are taken away,
// what is left is shrunk by the body's radius and covered with rectangles. Every
// number is worked out from world cell coordinates, never from the tile's own
// origin, so a place comes out the same whatever tile, or tile size, covers it.
// Stages follow the published design of voxel navigation meshes (M. Mononen,
// "Recast Navigation"); the code, the rectangle cover and the fill rule are our own.
import { World3DError } from './core3D.js';

/** What a tile is built with; the same for every tile of a mesh. */
export interface NavTileConfig3D {
  readonly cell: number;
  /** Cells along a side of a tile. */
  readonly cells: number;
  readonly radius: number;
  readonly height: number;
  /** The highest step between neighboring cells. */
  readonly climb: number;
  /** The least upward part of a walkable face's unit normal. */
  readonly minUp: number;
}
/** Triangles as a source gives them, shared by every place the same geometry stands. */
export interface NavTriangles3D {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}
interface NavSourceBase3D {
  readonly id: number;
  /** World bounds: least x, z and y, then greatest x, z and y. */
  readonly bounds: Float64Array;
  readonly walkable: boolean;
}
export interface NavMeshSource3D extends NavSourceBase3D {
  readonly kind: 'mesh';
  readonly triangles: NavTriangles3D;
  readonly matrix: ArrayLike<number> | undefined;
  /** Triangles sorted by square, for sources with many over several tiles; made once by `binNavSource3D`. */
  bins?: NavBins3D;
}
export interface NavFieldSource3D extends NavSourceBase3D {
  readonly kind: 'field';
  readonly columns: number;
  readonly rows: number;
  readonly width: number;
  readonly depth: number;
  readonly heights: Float32Array;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Ground below this world height is not walkable. */
  readonly floor: number;
}
/** An upright box turned about the vertical axis, or an upright cylinder when `depth` is 0. */
export interface NavBlockSource3D extends NavSourceBase3D {
  readonly kind: 'block';
  readonly x: number;
  readonly z: number;
  /** Half the width of a box, or the radius of a cylinder. */
  readonly width: number;
  readonly depth: number;
  readonly sin: number;
  readonly cos: number;
}
export type NavSource3D = NavMeshSource3D | NavFieldSource3D | NavBlockSource3D;
interface NavBins3D {
  readonly size: number;
  readonly x: number;
  readonly z: number;
  readonly columns: number;
  readonly rows: number;
  readonly start: Uint32Array;
  readonly items: Uint32Array;
}

/** A finished tile. Its arrays are never written again, so both ends of a port may read them. */
export interface NavTileData3D {
  readonly tx: number;
  readonly tz: number;
  readonly cells: number;
  /** Where each cell's standing places start, cell by cell along x and then z. */
  readonly cellStart: Uint32Array;
  readonly spanY: Float32Array;
  readonly spanPoly: Uint16Array;
  readonly polyCount: number;
  /** Four cell numbers a rectangle: x0, z0, x1, z1, the last two exclusive. */
  readonly rects: Uint16Array;
  /** Where each rectangle's openings to others of the tile start. */
  readonly linkStart: Uint32Array;
  /** Four numbers an opening: side, other rectangle, first cell and end cell along the side. */
  readonly links: Uint16Array;
  /** Standing places on the tile's four outer sides that lead on: where each side starts. */
  readonly borderStart: Uint32Array;
  readonly borderCell: Uint16Array;
  readonly borderPoly: Uint16Array;
  /** Height of the place on the other side, by which the neighboring tile is matched. */
  readonly borderY: Float32Array;
}

/** The sides of a rectangle, and the steps between cells: +x, +z, -x and -z. */
export const NAV_SIDE_X = [1, 0, -1, 0] as const;
export const NAV_SIDE_Z = [0, 1, 0, -1] as const;
/** Sources with more triangles than this, over more tiles than this, are sorted before the first tile reads them. */
const BINNED = 256,
  SPREAD = 4;
/**
 * The most cells along a side of a rectangle. A search knows only one place in each rectangle, so very wide ones hide
 * which way around is shorter; at this size paths came out as short as over ground four times as finely divided.
 */
const WIDEST = 16;
const WALK = 1,
  UP = 2,
  DOWN = 4,
  CENTER = 8;
const TINY = 1e-6;

/** Cells of raster around a tile that its own cells depend on. */
export function navTileBorder3D(config: NavTileConfig3D): number {
  return Math.ceil(config.radius / config.cell) + 3;
}
/**
 * True when a source that touches this many tiles must be sorted by `binNavSource3D` before they are built. A rock or
 * a house gains nothing from it, and thousands of them would each hold a table of their own.
 */
export function needsNavBins3D(source: NavSource3D, tiles: number): source is NavMeshSource3D {
  return (
    source.kind === 'mesh' &&
    source.bins === undefined &&
    tiles > SPREAD &&
    source.triangles.indices.length > BINNED * 3
  );
}

/** Sort a large source's triangles by the square of ground they touch, a slice at a time. */
export function* binNavSource3D(source: NavMeshSource3D, size: number, margin: number): Generator<void, void> {
  const { positions: local, indices } = source.triangles,
    m = source.matrix,
    bounds = source.bounds;
  let positions = local;
  if (m) {
    positions = new Float32Array(local.length);
    for (let i = 0; i < local.length; i += 3) {
      const x = local[i]!,
        y = local[i + 1]!,
        z = local[i + 2]!;
      positions[i] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      positions[i + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      positions[i + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      if (i % 3072 === 0) yield;
    }
  }
  // Coarser squares keep the table small for a source that covers a very wide area.
  let square = size;
  while (((bounds[3]! - bounds[0]!) / square + 3) * ((bounds[4]! - bounds[1]!) / square + 3) > 65536) square *= 2;
  const x0 = Math.floor((bounds[0]! - margin) / square),
    z0 = Math.floor((bounds[1]! - margin) / square),
    columns = Math.floor((bounds[3]! + margin) / square) - x0 + 1,
    rows = Math.floor((bounds[4]! + margin) / square) - z0 + 1;
  const start = new Uint32Array(columns * rows + 1),
    count = indices.length / 3;
  let items = new Uint32Array(0);
  for (let pass = 0; pass < 2; pass++) {
    for (let t = 0; t < count; t++) {
      const a = indices[t * 3]! * 3,
        b = indices[t * 3 + 1]! * 3,
        c = indices[t * 3 + 2]! * 3;
      const ax = positions[a]!,
        bx = positions[b]!,
        cx = positions[c]!,
        az = positions[a + 2]!,
        bz = positions[b + 2]!,
        cz = positions[c + 2]!;
      const c0 = Math.floor((Math.min(ax, bx, cx) - margin) / square) - x0,
        c1 = Math.floor((Math.max(ax, bx, cx) + margin) / square) - x0,
        r0 = Math.floor((Math.min(az, bz, cz) - margin) / square) - z0,
        r1 = Math.floor((Math.max(az, bz, cz) + margin) / square) - z0;
      for (let r = Math.max(r0, 0); r <= r1 && r < rows; r++)
        for (let k = Math.max(c0, 0); k <= c1 && k < columns; k++) {
          const at = r * columns + k;
          // The first pass counts; the second fills from each square's end down to its start.
          if (pass === 0) start[at + 1]!++;
          else items[--start[at + 1]!] = t;
        }
      if (t % 512 === 0) yield;
    }
    if (pass === 0) {
      for (let i = 1; i < start.length; i++) start[i]! += start[i - 1]!;
      items = new Uint32Array(start[start.length - 1]!);
    } else {
      // Filling moved every end to its start, which leaves the table one place to the right.
      start.copyWithin(0, 1);
      start[start.length - 1] = items.length;
    }
    yield;
  }
  source.bins = { size: square, x: x0, z: z0, columns, rows, start, items };
}

/** Height of a field's surface at a place inside it: the same two triangles a cell as the terrain draws. */
function fieldHeight(f: NavFieldSource3D, x: number, z: number): number {
  const columns = f.columns,
    h = f.heights;
  let gx = ((x - f.x) / f.width + 0.5) * (columns - 1),
    gz = ((z - f.z) / f.depth + 0.5) * (f.rows - 1);
  gx = gx < 0 ? 0 : gx > columns - 1 ? columns - 1 : gx;
  gz = gz < 0 ? 0 : gz > f.rows - 1 ? f.rows - 1 : gz;
  const c = Math.min(gx | 0, columns - 2),
    r = Math.min(gz | 0, f.rows - 2),
    fx = gx - c,
    fz = gz - r,
    at = r * columns + c;
  const a = h[at]!,
    b = h[at + 1]!,
    d = h[at + columns]!,
    e = h[at + columns + 1]!;
  return f.y + (fx + fz <= 1 ? a + (b - a) * fx + (d - a) * fz : e + (d - e) * (1 - fx) + (b - e) * (1 - fz));
}

const grown = <T extends Int32Array | Float64Array | Uint8Array>(
  array: T,
  length: number,
  make: (size: number) => T
): T => {
  if (array.length >= length) return array;
  const next = make(Math.max(length, array.length * 2, 1024));
  next.set(array as never);
  return next;
};
const ints = (n: number): Int32Array<ArrayBuffer> => new Int32Array(n);
const reals = (n: number): Float64Array<ArrayBuffer> => new Float64Array(n);
const bytes = (n: number): Uint8Array<ArrayBuffer> => new Uint8Array(n);

/** Builds tiles one after another, keeping its working arrays between them. */
export class NavTileBuilder3D {
  readonly #config: NavTileConfig3D;
  readonly #border: number;
  /** Cells along a side of the raster: the tile and its border. */
  readonly #side: number;
  #ox = 0;
  #oz = 0;
  /** Cells touched since the last pause, by which a slice of work is measured. */
  #work = 0;
  // Pieces of solid found in each column, as linked lists.
  readonly #head: Int32Array;
  #count = 0;
  #next = ints(0);
  #low = reals(0);
  #high = reals(0);
  #stand = reals(0);
  #flags = bytes(0);
  #owner = ints(0);
  #source = 0;
  // One column being worked out.
  #order = ints(256);
  // Solids of every column, lowest first, with a body's height or more free above each.
  readonly #columnStart: Int32Array;
  readonly #columnLow: Float64Array;
  #solids = 0;
  #top = reals(0);
  #ceiling = reals(0);
  #surface = reals(0);
  #walk = bytes(0);
  #reach = ints(0);
  #distance = ints(0);
  #spanOf = ints(0);
  #lead = ints(0);
  #run = ints(0);
  #even = ints(0);
  // The row of a triangle being cut.
  readonly #clipX = new Float64Array(12);
  readonly #clipY = new Float64Array(12);
  readonly #clipZ = new Float64Array(12);
  readonly #cutX = new Float64Array(12);
  readonly #cutY = new Float64Array(12);
  readonly #t = new Float64Array(9);

  constructor(config: NavTileConfig3D) {
    this.#config = config;
    this.#border = navTileBorder3D(config);
    this.#side = config.cells + this.#border * 2;
    const columns = this.#side * this.#side;
    this.#head = new Int32Array(columns);
    this.#columnStart = new Int32Array(columns + 1);
    this.#columnLow = new Float64Array(columns);
  }

  /** Build one tile from the sources that touch it, pausing often; the result does not depend on their order. */
  *build(tx: number, tz: number, sources: readonly NavSource3D[]): Generator<void, NavTileData3D> {
    const side = this.#side;
    this.#ox = tx * this.#config.cells - this.#border;
    this.#oz = tz * this.#config.cells - this.#border;
    this.#head.fill(-1);
    this.#count = 0;
    this.#work = 0;
    for (let s = 0; s < sources.length; s++) {
      const source = sources[s]!;
      this.#source = s;
      if (source.kind === 'mesh') yield* this.#mesh(source);
      else {
        const { cell } = this.#config,
          r0 = Math.max(Math.floor(source.bounds[1]! / cell + TINY) - this.#oz, 0),
          r1 = Math.min(Math.ceil(source.bounds[4]! / cell - TINY) - this.#oz, side);
        for (let r = r0; r < r1; r++) {
          if (source.kind === 'field') this.#fieldRow(source, r);
          else this.#blockRow(source, r);
          if (this.#work > 256) yield this.#rest();
        }
      }
    }
    yield;
    this.#solids = 0;
    for (let r = 0; r < side; r++) {
      this.#columnsRow(r);
      if (r % 2 === 1) yield;
    }
    this.#columnStart[side * side] = this.#solids;
    const solids = this.#solids;
    this.#reach = grown(this.#reach, solids * 4, ints);
    this.#distance = grown(this.#distance, solids, ints);
    this.#spanOf = grown(this.#spanOf, solids, ints);
    for (let r = 0; r < side; r++) {
      this.#neighborsRow(r);
      if (r % 2 === 1) yield;
    }
    // Taking ledges away waits until every row was looked at, so one ledge cannot make the next.
    const walk = this.#walk;
    for (let i = 0; i < solids; i++) if (walk[i] === 3) walk[i] = 0;
    for (let r = 0; r < side; r++) {
      this.#edgesRow(r);
      if (r % 8 === 7) yield;
    }
    for (let r = 0; r < side; r++) {
      this.#spreadRow(r);
      if (r % 4 === 3) yield;
    }
    for (let r = side - 1; r >= 0; r--) {
      this.#gatherRow(r);
      if (r % 4 === 0) yield;
    }
    return yield* this.#cover(tx, tz);
  }
  #rest(): void {
    this.#work = 0;
  }

  #add(column: number, low: number, high: number, stand: number, flags: number): void {
    const i = this.#count++;
    if (i >= this.#next.length) {
      this.#next = grown(this.#next, i + 1, ints);
      this.#low = grown(this.#low, i + 1, reals);
      this.#high = grown(this.#high, i + 1, reals);
      this.#stand = grown(this.#stand, i + 1, reals);
      this.#flags = grown(this.#flags, i + 1, bytes);
      this.#owner = grown(this.#owner, i + 1, ints);
    }
    this.#next[i] = this.#head[column]!;
    this.#head[column] = i;
    this.#low[i] = low;
    this.#high[i] = high;
    this.#stand[i] = stand;
    this.#flags[i] = flags;
    this.#owner[i] = this.#source;
  }

  // ---- sampling ------------------------------------------------------------------
  *#mesh(source: NavMeshSource3D): Generator<void, void> {
    const bins = source.bins,
      m = source.matrix,
      { positions, indices } = source.triangles,
      { cell } = this.#config,
      t = this.#t;
    // A mirrored placement turns faces inside out; exchanging two corners turns them back.
    const mirrored =
      m !== undefined &&
      m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) -
        m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) +
        m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!) <
        0;
    const x0 = this.#ox * cell,
      z0 = this.#oz * cell,
      x1 = x0 + this.#side * cell,
      z1 = z0 + this.#side * cell;
    let from = 0,
      to = indices.length / 3;
    const middle = (this.#border + this.#config.cells / 2) * cell;
    if (bins) {
      const column = Math.floor((x0 + middle) / bins.size) - bins.x,
        row = Math.floor((z0 + middle) / bins.size) - bins.z;
      if (column < 0 || row < 0 || column >= bins.columns || row >= bins.rows) return;
      from = bins.start[row * bins.columns + column]!;
      to = bins.start[row * bins.columns + column + 1]!;
    }
    for (let i = from; i < to; i++) {
      const triangle = bins ? bins.items[i]! : i;
      for (let k = 0; k < 3; k++) {
        const v = indices[triangle * 3 + (mirrored && k > 0 ? 3 - k : k)]! * 3,
          x = positions[v]!,
          y = positions[v + 1]!,
          z = positions[v + 2]!;
        if (m) {
          t[k * 3] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
          t[k * 3 + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
          t[k * 3 + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
        } else {
          t[k * 3] = x;
          t[k * 3 + 1] = y;
          t[k * 3 + 2] = z;
        }
      }
      this.#work += 4;
      const lowX = Math.min(t[0]!, t[3]!, t[6]!),
        highX = Math.max(t[0]!, t[3]!, t[6]!),
        lowZ = Math.min(t[2]!, t[5]!, t[8]!),
        highZ = Math.max(t[2]!, t[5]!, t[8]!);
      if (highX > x0 && lowX < x1 && highZ > z0 && lowZ < z1) {
        const ux = t[3]! - t[0]!,
          uy = t[4]! - t[1]!,
          uz = t[5]! - t[2]!,
          vx = t[6]! - t[0]!,
          vy = t[7]! - t[1]!,
          vz = t[8]! - t[2]!;
        const nx = uy * vz - uz * vy,
          ny = uz * vx - ux * vz,
          nz = ux * vy - uy * vx,
          length = Math.hypot(nx, ny, nz);
        if (length > 1e-12) {
          const up = ny / length,
            flags = up > 1e-3 ? UP | (source.walkable && up >= this.#config.minUp ? WALK : 0) : up < -1e-3 ? DOWN : 0;
          const first = Math.floor(lowZ / cell + TINY),
            last = Math.max(Math.ceil(highZ / cell - TINY) - 1, first);
          for (let gz = Math.max(first, this.#oz); gz <= last && gz < this.#oz + this.#side; gz++) {
            this.#triangleRow(gz, nx, ny, nz, flags);
            if (this.#work > 256) yield this.#rest();
          }
        }
      }
      if (this.#work > 256) yield this.#rest();
    }
  }
  /** The ground a line of constant z crosses inside the triangle, as an interval of x; empty when low > high. */
  #rowLow = 0;
  #rowHigh = 0;
  #crossing(z: number): void {
    const t = this.#t;
    let low = Infinity,
      high = -Infinity;
    for (let k = 0; k < 3; k++) {
      const a = k * 3,
        b = ((k + 1) % 3) * 3,
        az = t[a + 2]!,
        bz = t[b + 2]!;
      if ((az < z && bz < z) || (az > z && bz > z)) continue;
      if (az === bz) {
        low = Math.min(low, t[a]!, t[b]!);
        high = Math.max(high, t[a]!, t[b]!);
        continue;
      }
      const x = t[a]! + ((t[b]! - t[a]!) * (z - az)) / (bz - az);
      if (x < low) low = x;
      if (x > high) high = x;
    }
    this.#rowLow = low;
    this.#rowHigh = high;
  }
  #triangleRow(gz: number, nx: number, ny: number, nz: number, flags: number): void {
    const { cell } = this.#config,
      t = this.#t,
      z0 = gz * cell,
      z1 = (gz + 1) * cell,
      row = (gz - this.#oz) * this.#side;
    // Cut the triangle to the row: first above z0, then below z1.
    const px = this.#clipX,
      py = this.#clipY,
      pz = this.#clipZ,
      qx = this.#cutX,
      qy = this.#cutY;
    let n = 0;
    for (let k = 0; k < 3; k++) {
      const a = k * 3,
        b = ((k + 1) % 3) * 3,
        da = t[a + 2]! - z0,
        db = t[b + 2]! - z0;
      if (da >= 0) {
        px[n] = t[a]!;
        py[n] = t[a + 1]!;
        pz[n++] = t[a + 2]!;
      }
      if (da >= 0 !== db >= 0) {
        const s = da / (da - db);
        px[n] = t[a]! + (t[b]! - t[a]!) * s;
        py[n] = t[a + 1]! + (t[b + 1]! - t[a + 1]!) * s;
        pz[n++] = z0;
      }
    }
    let count = 0,
      lowX = Infinity,
      highX = -Infinity;
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1,
        da = z1 - pz[i]!,
        db = z1 - pz[j]!;
      if (da >= 0) {
        qx[count] = px[i]!;
        qy[count++] = py[i]!;
      }
      if (da >= 0 !== db >= 0) {
        const s = da / (da - db);
        qx[count] = px[i]! + (px[j]! - px[i]!) * s;
        qy[count++] = py[i]! + (py[j]! - py[i]!) * s;
      }
    }
    if (count === 0) return;
    for (let i = 0; i < count; i++) {
      if (qx[i]! < lowX) lowX = qx[i]!;
      if (qx[i]! > highX) highX = qx[i]!;
    }
    const first = Math.floor(lowX / cell + TINY),
      last = Math.max(Math.ceil(highX / cell - TINY) - 1, first),
      from = Math.max(first, this.#ox),
      to = Math.min(last, this.#ox + this.#side - 1);
    if (from > to) return;
    this.#work += to - from + 2;
    // Cells whose four corners lie inside the triangle need no cutting: the face's plane gives their heights.
    const flat = Math.abs(ny) > 1e-9;
    let innerLow = Infinity,
      innerHigh = -Infinity,
      dx = 0,
      dz = 0;
    if (flat) {
      this.#crossing(z0);
      const low = this.#rowLow,
        high = this.#rowHigh;
      this.#crossing(z1);
      innerLow = Math.max(low, this.#rowLow);
      innerHigh = Math.min(high, this.#rowHigh);
      dx = -nx / ny;
      dz = -nz / ny;
    }
    const zc = (gz + 0.5) * cell,
      half = ((Math.abs(dx) + Math.abs(dz)) * cell) / 2;
    this.#crossing(zc);
    const centerLow = this.#rowLow,
      centerHigh = this.#rowHigh;
    for (let gx = from; gx <= to; gx++) {
      const x0 = gx * cell,
        x1 = (gx + 1) * cell,
        xc = (gx + 0.5) * cell,
        column = row + gx - this.#ox,
        plane = flat ? t[1]! + dx * (xc - t[0]!) + dz * (zc - t[2]!) : 0;
      if (x0 >= innerLow && x1 <= innerHigh) {
        this.#add(column, plane - half, plane + half, plane, flags | CENTER);
        continue;
      }
      let low = Infinity,
        high = -Infinity;
      for (let i = 0; i < count; i++) {
        const j = i + 1 === count ? 0 : i + 1,
          ax = qx[i]!,
          ay = qy[i]!,
          bx = qx[j]!,
          by = qy[j]!;
        if (ax >= x0 && ax <= x1) {
          if (ay < low) low = ay;
          if (ay > high) high = ay;
        }
        // Where the outline crosses either wall of the cell.
        if (ax < x0 !== bx < x0) {
          const y = ay + ((by - ay) * (x0 - ax)) / (bx - ax);
          if (y < low) low = y;
          if (y > high) high = y;
        }
        if (ax > x1 !== bx > x1) {
          const y = ay + ((by - ay) * (x1 - ax)) / (bx - ax);
          if (y < low) low = y;
          if (y > high) high = y;
        }
      }
      if (low > high) continue;
      if (flat && xc >= centerLow && xc <= centerHigh) this.#add(column, low, high, plane, flags | CENTER);
      else this.#add(column, low, high, flat ? Math.min(Math.max(plane, low), high) : high, flags);
    }
  }
  #fieldRow(f: NavFieldSource3D, r: number): void {
    const { cell, minUp } = this.#config,
      gz = r + this.#oz,
      zc = (gz + 0.5) * cell,
      halfW = f.width / 2,
      halfD = f.depth / 2;
    // A cell belongs to the field its middle lies over, so fields laid edge to edge never both claim it.
    if (zc < f.z - halfD || zc >= f.z + halfD) return;
    const from = Math.max(Math.ceil((f.x - halfW) / cell - 0.5), this.#ox),
      to = Math.min(Math.ceil((f.x + halfW) / cell - 0.5), this.#ox + this.#side);
    if (from >= to) return;
    this.#work += (to - from) * 2;
    let h00 = fieldHeight(f, from * cell, gz * cell),
      h01 = fieldHeight(f, from * cell, (gz + 1) * cell);
    for (let gx = from; gx < to; gx++) {
      const h10 = fieldHeight(f, (gx + 1) * cell, gz * cell),
        h11 = fieldHeight(f, (gx + 1) * cell, (gz + 1) * cell),
        middle = fieldHeight(f, (gx + 0.5) * cell, zc),
        sx = (h10 + h11 - h00 - h01) / (2 * cell),
        sz = (h01 + h11 - h00 - h10) / (2 * cell);
      const walkable = f.walkable && middle >= f.floor && 1 / Math.sqrt(1 + sx * sx + sz * sz) >= minUp;
      this.#add(
        r * this.#side + gx - this.#ox,
        Math.min(h00, h01, h10, h11, middle),
        Math.max(h00, h01, h10, h11, middle),
        middle,
        UP | CENTER | (walkable ? WALK : 0)
      );
      h00 = h10;
      h01 = h11;
    }
  }
  #blockRow(b: NavBlockSource3D, r: number): void {
    const { cell } = this.#config,
      z0 = (r + this.#oz) * cell,
      zc = z0 + cell / 2,
      low = b.bounds[2]!,
      high = b.bounds[5]!,
      flags = UP | CENTER | (b.walkable ? WALK : 0),
      from = Math.max(Math.floor(b.bounds[0]! / cell + TINY), this.#ox),
      to = Math.min(Math.ceil(b.bounds[3]! / cell - TINY), this.#ox + this.#side),
      reach = (cell / 2) * (Math.abs(b.cos) + Math.abs(b.sin)) - TINY;
    this.#work += to > from ? to - from : 0;
    for (let gx = from; gx < to; gx++) {
      const x0 = gx * cell;
      if (b.depth === 0) {
        const dx = Math.max(x0 - b.x, 0, b.x - x0 - cell),
          dz = Math.max(z0 - b.z, 0, b.z - z0 - cell);
        if (dx * dx + dz * dz >= b.width * b.width) continue;
      } else {
        const dx = x0 + cell / 2 - b.x,
          dz = zc - b.z;
        if (
          Math.abs(dx * b.cos - dz * b.sin) >= b.width + reach ||
          Math.abs(dx * b.sin + dz * b.cos) >= b.depth + reach
        )
          continue;
      }
      this.#add(r * this.#side + gx - this.#ox, low, high, high, flags);
    }
  }

  // ---- columns -------------------------------------------------------------------
  /** Sort the pieces of one column: by source and height, or by where they start. */
  #sort(n: number, byOwner: boolean): void {
    const order = this.#order,
      owner = this.#owner,
      flags = this.#flags,
      key = byOwner ? this.#high : this.#low;
    // Of two faces at one height the one looking up counts as the upper, so a sheet with two sides stays a sheet.
    const lift = byOwner ? 1e-4 : 0;
    let gap = 1;
    while (gap < n / 9) gap = gap * 3 + 1;
    for (; gap > 0; gap = (gap / 3) | 0)
      for (let i = gap; i < n; i++) {
        const item = order[i]!,
          value = key[item]! + (flags[item]! & UP ? lift : 0),
          group = byOwner ? owner[item]! : 0;
        let j = i;
        while (j >= gap) {
          const other = order[j - gap]!,
            otherGroup = byOwner ? owner[other]! : 0;
          if (otherGroup < group) break;
          if (otherGroup === group && key[other]! + (flags[other]! & UP ? lift : 0) <= value) break;
          order[j] = other;
          j -= gap;
        }
        order[j] = item;
      }
  }
  /**
   * Turn each column's pieces into solids with room to stand between them. Pieces closer than a body's height join
   * into one, whose top decides whether it can be walked.
   */
  #columnsRow(r: number): void {
    const side = this.#side,
      { height, climb } = this.#config;
    this.#top = grown(this.#top, this.#solids + this.#count + side, reals);
    if (this.#ceiling.length < this.#top.length) {
      this.#ceiling = grown(this.#ceiling, this.#top.length, reals);
      this.#surface = grown(this.#surface, this.#top.length, reals);
      this.#walk = grown(this.#walk, this.#top.length, bytes);
    }
    const low = this.#low,
      high = this.#high,
      stand = this.#stand,
      flags = this.#flags,
      next = this.#next,
      owner = this.#owner;
    for (let c = r * side; c < (r + 1) * side; c++) {
      this.#columnStart[c] = this.#solids;
      let n = 0,
        hollow = false;
      if (this.#head[c]! < 0) {
        this.#columnLow[c] = Infinity;
        continue;
      }
      for (let i = this.#head[c]!; i >= 0; i = next[i]!) {
        if (n === this.#order.length) this.#order = grown(this.#order, n + 1, ints);
        this.#order[n++] = i;
        if (flags[i]! & DOWN) hollow = true;
      }
      const order = this.#order;
      if (hollow && n > 1) {
        // A closed shape is solid from a face that looks down to the next face above that looks up.
        this.#sort(n, true);
        let up = -1;
        for (let k = n - 1; k >= 0; k--) {
          const i = order[k]!;
          if (flags[i]! & UP) up = i;
          else if (flags[i]! & DOWN && up >= 0 && owner[up] === owner[i] && low[i]! < low[up]!) low[up] = low[i]!;
        }
      }
      if (n > 1) this.#sort(n, false);
      this.#columnLow[c] = low[order[0]!]!;
      for (let k = 0; k < n; ) {
        const first = k;
        let top = high[order[k++]!]!;
        while (k < n && low[order[k]!]! < top + height) {
          const y = high[order[k++]!]!;
          if (y > top) top = y;
        }
        // Walkable when its top is, or when a walkable face lies no more than a step under the top.
        let walkTop = -Infinity,
          surface = -Infinity;
        for (let j = first; j < k; j++) {
          const i = order[j]!;
          if (!(flags[i]! & WALK) || high[i]! < top - climb - 1e-9) continue;
          if (high[i]! > walkTop) walkTop = high[i]!;
          if (flags[i]! & CENTER && stand[i]! > surface) surface = stand[i]!;
        }
        const walkable = walkTop > -Infinity;
        if (walkable && surface === -Infinity)
          for (let j = first; j < k; j++) {
            const i = order[j]!;
            if (flags[i]! & WALK && high[i]! >= top - climb - 1e-9 && stand[i]! > surface) surface = stand[i]!;
          }
        const s = this.#solids++;
        this.#top[s] = top;
        this.#ceiling[s] = k < n ? low[order[k]!]! : Infinity;
        this.#surface[s] = walkable ? surface : top;
        this.#walk[s] = walkable ? 1 : 0;
      }
    }
  }
  /** Find where each walkable place leads on its four sides, and mark (3) those beside a drop. */
  #neighborsRow(r: number): void {
    const side = this.#side,
      { height, climb } = this.#config,
      start = this.#columnStart,
      top = this.#top,
      ceiling = this.#ceiling,
      walk = this.#walk,
      reach = this.#reach;
    for (let x = 0; x < side; x++) {
      const c = r * side + x;
      for (let i = start[c]!; i < start[c + 1]!; i++) {
        const y = top[i]!,
          roof = ceiling[i]!;
        let drop = false;
        for (let d = 0; d < 4; d++) {
          reach[i * 4 + d] = -1;
          if (!walk[i]) continue;
          const nx = x + NAV_SIDE_X[d]!,
            nr = r + NAV_SIDE_Z[d]!;
          if (nx < 0 || nr < 0 || nx >= side || nr >= side) continue;
          const o = nr * side + nx;
          // Open air under the neighbor's lowest solid, or nothing there at all.
          if (Math.min(roof, this.#columnLow[o]!) - y >= height) drop = true;
          for (let j = start[o]!; j < start[o + 1]!; j++) {
            const floor = top[j]!;
            if (Math.min(roof, ceiling[j]!) - Math.max(y, floor) < height) continue;
            if (floor < y - climb - 1e-9) drop = true;
            else if (floor <= y + climb + 1e-9) reach[i * 4 + d] = j;
          }
        }
        if (drop) walk[i] = 3;
      }
    }
  }
  // Distance to the nearest place without ground, in half cells: 2 straight, 3 across a corner. It runs from edge to
  // edge, so a cell that touches such a place has none, were it only by a corner.
  #edgesRow(r: number): void {
    const side = this.#side,
      walk = this.#walk,
      reach = this.#reach;
    for (let i = this.#columnStart[r * side]!; i < this.#columnStart[(r + 1) * side]!; i++) {
      let edge = !walk[i];
      for (let d = 0; d < 4 && !edge; d++) {
        const j = reach[i * 4 + d]!;
        if (j < 0 || !walk[j]) edge = true;
      }
      for (let d = 0; d < 4 && !edge; d++) {
        // The cell across the corner between two sides, reached by either.
        const e = (d + 1) % 4,
          one = reach[reach[i * 4 + d]! * 4 + e]!,
          two = reach[reach[i * 4 + e]! * 4 + d]!;
        if ((one < 0 || !walk[one]) && (two < 0 || !walk[two])) edge = true;
      }
      this.#distance[i] = edge ? 0 : 1 << 20;
    }
  }
  #spreadRow(r: number): void {
    const side = this.#side,
      distance = this.#distance,
      reach = this.#reach;
    for (let i = this.#columnStart[r * side]!; i < this.#columnStart[(r + 1) * side]!; i++) {
      let best = distance[i]!;
      if (best === 0) continue;
      const west = reach[i * 4 + 2]!,
        north = reach[i * 4 + 3]!;
      best = Math.min(best, distance[west]! + 2, distance[north]! + 2);
      const northWest = reach[west * 4 + 3]!,
        northEast = reach[north * 4]!;
      if (northWest >= 0) best = Math.min(best, distance[northWest]! + 3);
      if (northEast >= 0) best = Math.min(best, distance[northEast]! + 3);
      distance[i] = best;
    }
  }
  #gatherRow(r: number): void {
    const side = this.#side,
      distance = this.#distance,
      reach = this.#reach;
    for (let i = this.#columnStart[(r + 1) * side]! - 1; i >= this.#columnStart[r * side]!; i--) {
      let best = distance[i]!;
      if (best === 0) continue;
      const east = reach[i * 4]!,
        south = reach[i * 4 + 1]!;
      best = Math.min(best, distance[east]! + 2, distance[south]! + 2);
      const southEast = reach[east * 4 + 1]!,
        southWest = reach[south * 4 + 2]!;
      if (southEast >= 0) best = Math.min(best, distance[southEast]! + 3);
      if (southWest >= 0) best = Math.min(best, distance[southWest]! + 3);
      distance[i] = best;
    }
  }

  // ---- rectangles ----------------------------------------------------------------
  /** Cover the tile's own standing places with rectangles and record the openings between them. */
  *#cover(tx: number, tz: number): Generator<void, NavTileData3D> {
    const { cells, cell, radius } = this.#config,
      side = this.#side,
      border = this.#border,
      start = this.#columnStart,
      walk = this.#walk,
      distance = this.#distance,
      spanOf = this.#spanOf,
      reach = this.#reach,
      surface = this.#surface;
    const cellStart = new Uint32Array(cells * cells + 1);
    let spans = 0;
    const kept = (i: number): boolean => walk[i] === 1 && distance[i]! * 0.5 * cell >= radius - 1e-9;
    spanOf.fill(-1, 0, this.#solids);
    for (let z = 0; z < cells; z++) {
      for (let x = 0; x < cells; x++) {
        const c = (z + border) * side + x + border;
        cellStart[z * cells + x] = spans;
        for (let i = start[c]!; i < start[c + 1]!; i++) if (kept(i)) spanOf[i] = spans++;
      }
      if (z % 8 === 7) yield;
    }
    cellStart[cells * cells] = spans;
    const spanY = new Float32Array(spans),
      spanPoly = new Uint16Array(spans).fill(65535);
    // Where each place leads within the tile; -1 for nowhere and -2 for a place in a neighboring tile.
    const lead = (this.#lead = grown(this.#lead, spans * 4, ints));
    const borderCell: number[] = [],
      borderPlace: number[] = [],
      borderY: number[] = [],
      sides: number[][] = [[], [], [], []];
    for (let z = 0; z < cells; z++) {
      for (let x = 0; x < cells; x++) {
        const c = (z + border) * side + x + border;
        for (let i = start[c]!; i < start[c + 1]!; i++) {
          const s = spanOf[i]!;
          if (s < 0) continue;
          spanY[s] = surface[i]!;
          for (let d = 0; d < 4; d++) {
            const j = reach[i * 4 + d]!,
              nx = x + NAV_SIDE_X[d]!,
              nz = z + NAV_SIDE_Z[d]!;
            lead[s * 4 + d] = j < 0 ? -1 : spanOf[j]!;
            if (j >= 0 && (nx < 0 || nz < 0 || nx >= cells || nz >= cells) && kept(j)) {
              lead[s * 4 + d] = -2;
              sides[d]!.push(d % 2 === 0 ? z : x, s, surface[j]!);
            }
          }
        }
      }
      if (z % 4 === 3) yield;
    }
    // How many places in a row lie free to the +x side, and how many of those also lead on toward +z side by side.
    const run = (this.#run = grown(this.#run, spans, ints)),
      even = (this.#even = grown(this.#even, spans, ints));
    for (let s = spans - 1; s >= 0; s--) {
      const right = lead[s * 4]!,
        down = lead[s * 4 + 1]!;
      run[s] = right >= 0 ? run[right]! + 1 : 1;
      even[s] =
        down < 0
          ? 0
          : right >= 0 && lead[right * 4 + 1]! >= 0 && lead[down * 4] === lead[right * 4 + 1]
            ? even[right]! + 1
            : 1;
      if (s % 2048 === 0) yield;
    }
    const rects: number[] = [],
      corner: number[] = [];
    let c = 0,
      polys = 0,
      work = 0;
    for (let s = 0; s < spans; s++) {
      while (cellStart[c + 1]! <= s) c++;
      if (spanPoly[s] !== 65535) continue;
      let width = Math.min(run[s]!, WIDEST),
        rows = 1,
        bestWidth = width,
        bestRows = 1;
      for (let row = s; rows < WIDEST; ) {
        const down = lead[row * 4 + 1]!;
        if (down < 0 || spanPoly[down] !== 65535) break;
        width = Math.min(width, even[row]!, run[down]!);
        rows++;
        row = down;
        if (width * rows > bestWidth * bestRows) {
          bestWidth = width;
          bestRows = rows;
        }
      }
      if (polys === 65535)
        throw new World3DError(
          'WORLD3D_BUDGET',
          'a navigation tile needs more than 65535 rectangles; use smaller tiles or larger cells'
        );
      const x = c % cells,
        z = (c / cells) | 0;
      rects.push(x, z, x + bestWidth, z + bestRows);
      corner.push(s);
      for (let row = s, k = 0; k < bestRows; k++, row = lead[row * 4 + 1]!) {
        for (let at = row, i = 0; i < bestWidth; i++, at = lead[at * 4]!) spanPoly[at] = polys;
        // Places to the left now have fewer free ones beside them.
        for (let at = lead[row * 4 + 2]!, free = 1; at >= 0 && spanPoly[at] === 65535; at = lead[at * 4 + 2]!)
          run[at] = free++;
      }
      polys++;
      work += bestWidth * bestRows + rows;
      if (work > 1024) {
        work = 0;
        yield;
      }
    }
    const linkStart = new Uint32Array(polys + 1),
      links: number[] = [];
    for (let p = 0; p < polys; p++) {
      linkStart[p] = links.length / 4;
      const x0 = rects[p * 4]!,
        z0 = rects[p * 4 + 1]!,
        width = rects[p * 4 + 2]! - x0,
        rows = rects[p * 4 + 3]! - z0;
      for (let d = 0; d < 4; d++) {
        // The first place of the side, then along +z on the sides that face x and along +x on the others.
        let at = corner[p]!;
        if (d === 0) for (let i = 1; i < width; i++) at = lead[at * 4]!;
        else if (d === 1) for (let i = 1; i < rows; i++) at = lead[at * 4 + 1]!;
        const along = d % 2 === 0 ? 1 : 0,
          first = along ? z0 : x0,
          length = along ? rows : width;
        let open = -1,
          from = 0;
        for (let i = 0; i <= length; i++) {
          const other = i < length ? lead[at * 4 + d]! : -1,
            poly = other >= 0 ? spanPoly[other]! : -1;
          if (poly !== open) {
            if (open >= 0) links.push(d, open, first + from, first + i);
            open = poly;
            from = i;
          }
          if (i + 1 < length) at = lead[at * 4 + along]!;
        }
        work += width + rows;
      }
      if (work > 1024) {
        work = 0;
        yield;
      }
    }
    linkStart[polys] = links.length / 4;
    const borderStart = new Uint32Array(5);
    for (let d = 0; d < 4; d++) {
      const list = sides[d]!;
      for (let i = 0; i < list.length; i += 3) {
        borderCell.push(list[i]!);
        borderPlace.push(spanPoly[list[i + 1]!]!);
        borderY.push(list[i + 2]!);
      }
      borderStart[d + 1] = borderCell.length;
    }
    return {
      tx,
      tz,
      cells,
      cellStart,
      spanY,
      spanPoly,
      polyCount: polys,
      rects: Uint16Array.from(rects),
      linkStart,
      links: Uint16Array.from(links),
      borderStart,
      borderCell: Uint16Array.from(borderCell),
      borderPoly: Uint16Array.from(borderPlace),
      borderY: Float32Array.from(borderY)
    };
  }
}
