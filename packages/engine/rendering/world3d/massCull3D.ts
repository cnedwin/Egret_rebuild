// SPDX-License-Identifier: Apache-2.0
// Which of very many still instances a view sees, and at which level of detail. The instances lie in square blocks,
// their rows one block after another, so a block that is seen whole at one level costs one range of rows that are
// already on the GPU; only blocks on an edge of the view or of a level are looked at one instance at a time, and only
// their rows are written again. Nothing here allocates once the scratch arrays have grown to what a scene needs.

import { mat4Compose, rayIntersectBox, rayIntersectSphere, vec3Normalize } from './math3D.js';

/** Bytes and 32-bit words of one instance row. */
export const MASS_ROW_BYTES_3D = 32;
export const MASS_ROW_WORDS_3D = 8;
/** The most levels of one kind of instance. */
export const MASS_MAX_LEVELS_3D = 8;
/** Numbers of one range in `MassView3D.ranges`: level, 1 when it fades, 1 when its rows are picked, first row, rows. */
export const MASS_RANGE_STRIDE_3D = 5;

/** Instances in blocks. Rows and spheres are in one order, block after block. */
export interface MassBlocks3D {
  /** Rows of 32 bytes, as `packMassRow3D` writes them. */
  readonly rows: Uint32Array;
  /** Centre and radius of each row in the space of the node; a radius below 0 hides the row from single tests. */
  readonly spheres: Float32Array;
  /** Rows that lie in blocks. */
  readonly placed: number;
  readonly blocks: number;
  /** First row of each block, and the end of the last. */
  readonly starts: Uint32Array;
  /** Six numbers a block: the box around its centres. */
  readonly centers: Float32Array;
  /** Six numbers a block: the box around its spheres. */
  readonly bounds: Float32Array;
}

/**
 * Rings around the eye and the level each shows, nearest first. Distances run from the eye to an instance's centre, in
 * the space of the node. The picture has a ring for each level; a shadow map may have fewer.
 */
export interface MassBands3D {
  count: number;
  /** Where each ring ends. */
  readonly ends: Float64Array;
  /** Where each ring begins to give way to the next; equal to its end where it does not fade. */
  readonly fades: Float64Array;
  /** The level each ring shows, always above that of the ring before. */
  readonly shown: Uint8Array;
  /** Blocks of this level and beyond are drawn whole when they cross the edge of the view. */
  loose: number;
}
export function createMassBands3D(): MassBands3D {
  return {
    count: 0,
    ends: new Float64Array(MASS_MAX_LEVELS_3D),
    fades: new Float64Array(MASS_MAX_LEVELS_3D),
    shown: new Uint8Array(MASS_MAX_LEVELS_3D),
    loose: MASS_MAX_LEVELS_3D
  };
}
/** Add a ring out to `end`. One that is empty is left out, and one that shows what the ring before shows widens it. */
export function addMassBand3D(bands: MassBands3D, level: number, end: number, fade: number): void {
  const at = bands.count,
    before = at > 0 ? bands.ends[at - 1]! : 0;
  if (!(end > before)) return;
  const slot = at > 0 && bands.shown[at - 1] === level ? at - 1 : at;
  bands.shown[slot] = level;
  bands.ends[slot] = end;
  // A narrow ring fades within itself, so that no instance is between three levels.
  bands.fades[slot] =
    end === Infinity ? end : Math.max(slot > 0 ? bands.ends[slot - 1]! : 0, end * (1 - Math.max(0, fade)));
  bands.count = slot + 1;
}

/** What one view draws. `ranges` holds `rangeCount` groups of `MASS_RANGE_STRIDE_3D` numbers. */
export class MassView3D {
  ranges = new Uint32Array(64 * MASS_RANGE_STRIDE_3D);
  rangeCount = 0;
  /** First row of this view among the picked rows of the frame, and how many it has. */
  pickedFirst = 0;
  pickedCount = 0;
  /** Instances drawn, a fading one counted at both of its levels. */
  instances = 0;
  /** How near to the eye an instance of each level may stand at most, in the space of the node. */
  readonly nearest = new Float64Array(MASS_MAX_LEVELS_3D);
  /** The ranges of level `l` that do not fade are those from `starts[2 * l]` to `starts[2 * l + 1]`, the fading ones follow. */
  readonly starts = new Uint32Array(MASS_MAX_LEVELS_3D * 2 + 1);
  /** What the view was collected from, to find one that has not changed: 24 planes and the eye. */
  readonly key = new Float64Array(27).fill(Number.NaN);
  revision = -1;
  /** The frame it was last collected in. */
  frame = -2;
}

/** Rows picked one by one for every view of a frame, one view after another. */
export class MassPicked3D {
  rows = new Uint32Array(1024 * MASS_ROW_WORDS_3D);
  halves = new Int16Array(this.rows.buffer);
  used = 0;
  /** Increases whenever the rows of the frame differ from those of the frame before. */
  version = 0;
  frame = 0;
  /** Views are collected anew after this, in any order; one that comes in its old place unchanged keeps its rows. */
  begin(): void {
    this.used = 0;
    this.frame++;
  }
}

// Shared by every kind of instance: collecting one view never runs inside another.
let picks = new Uint32Array(4096),
  pickFades = new Float32Array(4096),
  pickBuckets = new Uint8Array(4096);
const bucketCounts = new Uint32Array(MASS_MAX_LEVELS_3D * 2),
  bucketAt = new Uint32Array(MASS_MAX_LEVELS_3D * 2);
const levelRanges: Uint32Array[] = Array.from({ length: MASS_MAX_LEVELS_3D }, () => new Uint32Array(0));
const levelRangeCounts = new Uint32Array(MASS_MAX_LEVELS_3D);
const repacked = new Uint32Array(MASS_MAX_LEVELS_3D);
const endsSquared = new Float64Array(MASS_MAX_LEVELS_3D),
  fadesSquared = new Float64Array(MASS_MAX_LEVELS_3D);
const planes = new Float64Array(24);

function growPicks(needed: number): void {
  let size = picks.length;
  while (size < needed) size *= 2;
  const rows = new Uint32Array(size),
    fades = new Float32Array(size),
    buckets = new Uint8Array(size);
  rows.set(picks);
  fades.set(pickFades);
  buckets.set(pickBuckets);
  picks = rows;
  pickFades = fades;
  pickBuckets = buckets;
}

const clampUnit = (value: number) => (value < -1 ? -1 : value > 1 ? 1 : value);
const floats = new Float32Array(4),
  floatWords = new Uint32Array(floats.buffer);

/**
 * One instance as 32 bytes: place and scale as four floats, the turn as four signed 16-bit shares, `tint` as
 * `packMassTint3D` gives it, and two signed 16-bit shares: how far the row has faded, written when it is picked, and a
 * number of its own from 0 to 1.
 */
export function packMassRow3D(
  rows: Uint32Array,
  row: number,
  x: number,
  y: number,
  z: number,
  scale: number,
  qx: number,
  qy: number,
  qz: number,
  qw: number,
  tint: number,
  own: number
): void {
  const o = row * MASS_ROW_WORDS_3D;
  floats[0] = x;
  floats[1] = y;
  floats[2] = z;
  floats[3] = scale;
  rows[o] = floatWords[0]!;
  rows[o + 1] = floatWords[1]!;
  rows[o + 2] = floatWords[2]!;
  rows[o + 3] = floatWords[3]!;
  const a = Math.round(clampUnit(qx) * 32767) & 65535,
    b = Math.round(clampUnit(qy) * 32767) & 65535,
    c = Math.round(clampUnit(qz) * 32767) & 65535,
    d = Math.round(clampUnit(qw) * 32767) & 65535;
  rows[o + 4] = (a | (b << 16)) >>> 0;
  rows[o + 5] = (c | (d << 16)) >>> 0;
  rows[o + 6] = tint >>> 0;
  rows[o + 7] = ((Math.round(clampUnit(own) * 32767) & 65535) << 16) >>> 0;
}

const tintByte = (value: number) => Math.round(Math.sqrt(value > 0 ? (value < 1 ? value : 1) : 0) * 255);
/** Three linear shares of light in one word, as square roots: eight bits then tell dark tints apart too. */
export function packMassTint3D(red: number, green: number, blue: number): number {
  return (tintByte(red) | (tintByte(green) << 8) | (tintByte(blue) << 16) | 0xff000000) >>> 0;
}

/** Six inward planes of `projection * place`, so that instances can be tested in the space of their node. */
export function massPlanes3D(out: Float64Array, projection: ArrayLike<number>, place: ArrayLike<number>): Float64Array {
  let o = 0;
  for (let axis = 0; axis < 3; axis++)
    for (let sign = 1; sign >= -1; sign -= 2) {
      // The last row of the matrix with this row added or taken away, times each column of the node's.
      const a = projection[3]! + sign * projection[axis]!,
        b = projection[7]! + sign * projection[4 + axis]!,
        c = projection[11]! + sign * projection[8 + axis]!,
        d = projection[15]! + sign * projection[12 + axis]!;
      const x = a * place[0]! + b * place[1]! + c * place[2]!,
        y = a * place[4]! + b * place[5]! + c * place[6]!,
        z = a * place[8]! + b * place[9]! + c * place[10]!,
        w = a * place[12]! + b * place[13]! + c * place[14]! + d;
      const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      out[o++] = x * scale;
      out[o++] = y * scale;
      out[o++] = z * scale;
      out[o++] = w * scale;
    }
  return out;
}

/**
 * Collect what a view draws. `frustum` holds six inward planes and `eye` the main camera, both in the space of the
 * node: a shadow map passes its own planes and the main camera's eye, so that a shadow has the level its caster shows.
 * `revision` changes with the instances and the bands. Returns false when the view would draw exactly what it drew the
 * last time.
 */
export function collectMassView3D(
  data: MassBlocks3D,
  bands: MassBands3D,
  revision: number,
  frustum: ArrayLike<number>,
  eye: ArrayLike<number>,
  view: MassView3D,
  picked: MassPicked3D,
  maxRepackRows = 0
): boolean {
  // Read here rather than passed one by one: a number with a fraction handed to a function may cost an object.
  const key = view.key,
    eyeX = eye[0]!,
    eyeY = eye[1]!,
    eyeZ = eye[2]!;
  // A view left out of a frame may have had its rows written over by the views before it.
  let same = view.revision === revision && view.pickedFirst === picked.used && view.frame === picked.frame - 1;
  view.frame = picked.frame;
  for (let i = 0; i < 24; i++) {
    const value = (planes[i] = frustum[i]!);
    if (key[i] !== value) {
      key[i] = value;
      same = false;
    }
  }
  if (key[24] !== eyeX || key[25] !== eyeY || key[26] !== eyeZ) {
    key[24] = eyeX;
    key[25] = eyeY;
    key[26] = eyeZ;
    same = false;
  }
  if (same) {
    picked.used += view.pickedCount;
    return false;
  }
  view.revision = revision;

  const { count, shown } = bands,
    last = count - 1,
    limitSquared = count > 0 ? bands.ends[last]! * bands.ends[last]! : 0;
  for (let band = 0; band < count; band++) {
    const level = shown[band]!;
    endsSquared[band] = bands.ends[band]! * bands.ends[band]!;
    fadesSquared[band] = bands.fades[band]! * bands.fades[band]!;
    levelRangeCounts[level] = 0;
    if (levelRanges[level]!.length < data.blocks * 2) levelRanges[level] = new Uint32Array(data.blocks * 2);
    bucketCounts[level * 2] = bucketCounts[level * 2 + 1] = 0;
  }
  const { bounds, centers, starts, spheres } = data;
  let found = 0,
    instances = 0,
    closest = Infinity;

  for (let block = 0; block < data.blocks; block++) {
    const o = block * 6;
    // The distance to the box around the centres bounds the distance to each of them.
    const x0 = centers[o]! - eyeX,
      y0 = centers[o + 1]! - eyeY,
      z0 = centers[o + 2]! - eyeZ,
      x1 = centers[o + 3]! - eyeX,
      y1 = centers[o + 4]! - eyeY,
      z1 = centers[o + 5]! - eyeZ;
    const nx = x0 > 0 ? x0 : x1 < 0 ? x1 : 0,
      ny = y0 > 0 ? y0 : y1 < 0 ? y1 : 0,
      nz = z0 > 0 ? z0 : z1 < 0 ? z1 : 0;
    const nearest = nx * nx + ny * ny + nz * nz;
    if (nearest >= limitSquared) continue;

    const cx = (bounds[o]! + bounds[o + 3]!) * 0.5,
      cy = (bounds[o + 1]! + bounds[o + 4]!) * 0.5,
      cz = (bounds[o + 2]! + bounds[o + 5]!) * 0.5;
    const ex = bounds[o + 3]! - cx,
      ey = bounds[o + 4]! - cy,
      ez = bounds[o + 5]! - cz;
    let crossing = 0,
      outside = false;
    for (let p = 0; p < 24; p += 4) {
      const a = planes[p]!,
        b = planes[p + 1]!,
        c = planes[p + 2]!;
      const middle = a * cx + b * cy + c * cz + planes[p + 3]!,
        half = (a < 0 ? -a : a) * ex + (b < 0 ? -b : b) * ey + (c < 0 ? -c : c) * ez;
      if (middle + half < 0) {
        outside = true;
        break;
      }
      // Which planes cut the block, so that its instances are tested against those alone.
      if (middle < half) crossing |= 1 << (p >> 2);
    }
    if (outside) continue;
    if (nearest < closest) closest = nearest;

    const fx = Math.max(-x0, x1),
      fy = Math.max(-y0, y1),
      fz = Math.max(-z0, z1);
    const farthest = fx * fx + fy * fy + fz * fz;
    let near = 0;
    while (near < last && nearest >= endsSquared[near]!) near++;
    const first = starts[block]!,
      end = starts[block + 1]!;
    const whole = farthest <= fadesSquared[near]! && farthest < limitSquared,
      nearLevel = shown[near]!;

    if (whole && (crossing === 0 || nearLevel >= bands.loose)) {
      const list = levelRanges[nearLevel]!,
        at = levelRangeCounts[nearLevel]! * 2;
      if (at > 0 && list[at - 2]! + list[at - 1]! === first) list[at - 1]! += end - first;
      else {
        list[at] = first;
        list[at + 1] = end - first;
        levelRangeCounts[nearLevel]!++;
      }
      instances += end - first;
      continue;
    }

    if (found + (end - first) * 2 > picks.length) growPicks(found + (end - first) * 2);
    for (let row = first; row < end; row++) {
      const s = row * 4,
        radius = spheres[s + 3]!;
      if (radius < 0) continue;
      const x = spheres[s]!,
        y = spheres[s + 1]!,
        z = spheres[s + 2]!;
      if (crossing !== 0) {
        let hidden = false;
        for (let p = 0, bits = crossing; bits !== 0; p += 4, bits >>= 1)
          if ((bits & 1) !== 0 && planes[p]! * x + planes[p + 1]! * y + planes[p + 2]! * z + planes[p + 3]! < -radius) {
            hidden = true;
            break;
          }
        if (hidden) continue;
      }
      if (whole) {
        picks[found] = row;
        pickFades[found] = 0;
        pickBuckets[found++] = nearLevel * 2;
        bucketCounts[nearLevel * 2]!++;
        continue;
      }
      const dx = x - eyeX,
        dy = y - eyeY,
        dz = z - eyeZ,
        distance = dx * dx + dy * dy + dz * dz;
      if (distance >= limitSquared) continue;
      let band = near;
      while (band < last && distance >= endsSquared[band]!) band++;
      const bucket = shown[band]! * 2;
      if (distance <= fadesSquared[band]!) {
        picks[found] = row;
        pickFades[found] = 0;
        pickBuckets[found++] = bucket;
        bucketCounts[bucket]!++;
        continue;
      }
      const start = bands.fades[band]!,
        fade = (Math.sqrt(distance) - start) / (bands.ends[band]! - start);
      picks[found] = row;
      pickFades[found] = fade;
      pickBuckets[found++] = bucket + 1;
      bucketCounts[bucket + 1]!++;
      if (band < last) {
        // Below 0: the level that comes in, which shows the pixels the other has given up.
        const next = shown[band + 1]! * 2 + 1;
        picks[found] = row;
        pickFades[found] = -fade;
        pickBuckets[found++] = next;
        bucketCounts[next]!++;
      }
    }
  }

  // Ranges, nearest level first, so that what is close hides what is far before it is shaded.
  let total = 0;
  for (let band = 0; band < count; band++) {
    total += levelRangeCounts[shown[band]!]! + 2;
    view.nearest[shown[band]!] = Math.max(Math.sqrt(closest), band > 0 ? bands.fades[band - 1]! : 0);
  }
  if (view.ranges.length < total * MASS_RANGE_STRIDE_3D)
    view.ranges = new Uint32Array(total * 2 * MASS_RANGE_STRIDE_3D);
  const { ranges, starts: rangeStarts } = view,
    base = picked.used;
  let at = 0,
    next = base,
    band = 0;
  for (let level = 0; level < MASS_MAX_LEVELS_3D; level++) {
    rangeStarts[level * 2] = rangeStarts[level * 2 + 1] = at / MASS_RANGE_STRIDE_3D;
    if (band >= count || shown[band] !== level) continue;
    band++;
    const list = levelRanges[level]!,
      runs = levelRangeCounts[level]!;
    // Gather complete opaque runs only when this removes at least one submission. Never
    // join levels, fading rows, cameras or shadow passes. Charge the whole level or none.
    let extra = 0;
    if (maxRepackRows > 0 && runs > (bucketCounts[level * 2]! ? 0 : 1)) {
      for (let i = 0; i < runs && extra <= maxRepackRows; i++) extra += list[i * 2 + 1]!;
      if (extra > maxRepackRows) extra = 0;
      maxRepackRows -= extra;
    }
    repacked[level] = extra;
    for (let i = 0; !extra && i < runs; i++) {
      ranges[at] = level;
      ranges[at + 1] = 0;
      ranges[at + 2] = 0;
      ranges[at + 3] = list[i * 2]!;
      ranges[at + 4] = list[i * 2 + 1]!;
      at += MASS_RANGE_STRIDE_3D;
    }
    for (let fading = 0; fading < 2; fading++) {
      const bucket = level * 2 + fading,
        size = bucketCounts[bucket]! + (fading ? 0 : extra);
      bucketAt[bucket] = next;
      if (fading === 1) rangeStarts[bucket] = at / MASS_RANGE_STRIDE_3D;
      if (size === 0) continue;
      ranges[at] = level;
      ranges[at + 1] = fading;
      ranges[at + 2] = 1;
      ranges[at + 3] = next;
      ranges[at + 4] = size;
      at += MASS_RANGE_STRIDE_3D;
      next += size;
    }
  }
  view.rangeCount = rangeStarts[MASS_MAX_LEVELS_3D * 2] = at / MASS_RANGE_STRIDE_3D;
  view.pickedFirst = base;
  view.pickedCount = next - base;
  view.instances = instances + found;

  if (next * MASS_ROW_WORDS_3D > picked.rows.length) {
    let size = picked.rows.length;
    while (size < next * MASS_ROW_WORDS_3D) size *= 2;
    const grown = new Uint32Array(size);
    grown.set(picked.rows);
    picked.rows = grown;
    picked.halves = new Int16Array(grown.buffer);
  }
  const from = data.rows,
    to = picked.rows,
    halves = picked.halves;
  // Keep the original raster order, including coincident surfaces. The first part of
  // each non-fading bucket contains its original complete ranges, before individually picked rows.
  if (next - base !== found) {
    for (let b = 0; b < count; b++) {
      const level = shown[b]!;
      if (!repacked[level]) continue;
      const list = levelRanges[level]!;
      let dest = bucketAt[level * 2]! * MASS_ROW_WORDS_3D;
      for (let i = 0; i < levelRangeCounts[level]!; i++) {
        const start = list[i * 2]! * MASS_ROW_WORDS_3D,
          end = start + list[i * 2 + 1]! * MASS_ROW_WORDS_3D;
        for (let j = start; j < end; j++) to[dest++] = from[j]!;
      }
      bucketAt[level * 2] = dest / MASS_ROW_WORDS_3D;
    }
  }
  for (let i = 0; i < found; i++) {
    const bucket = pickBuckets[i]!,
      target = bucketAt[bucket]!,
      s = picks[i]! * MASS_ROW_WORDS_3D,
      t = target * MASS_ROW_WORDS_3D;
    bucketAt[bucket] = target + 1;
    to[t] = from[s]!;
    to[t + 1] = from[s + 1]!;
    to[t + 2] = from[s + 2]!;
    to[t + 3] = from[s + 3]!;
    to[t + 4] = from[s + 4]!;
    to[t + 5] = from[s + 5]!;
    to[t + 6] = from[s + 6]!;
    to[t + 7] = from[s + 7]!;
    // A fading row never holds 0, which stands for one that does not fade.
    const fade = pickFades[i]!;
    if (fade !== 0) {
      // Rounded without its sign: both levels of an instance must part the pixels at the very same share.
      const share = Math.max(1, Math.round((fade < 0 ? -fade : fade) * 32767));
      halves[t * 2 + 14] = fade < 0 ? -share : share;
    }
  }
  picked.used = next;
  picked.version++;
  return true;
}

/** Sort rows into square blocks of `blockSize`. Rows whose radius was never set stay behind the last block. */
export function buildMassBlocks3D(
  rows: Uint32Array,
  spheres: Float32Array,
  rowOf: Uint32Array,
  set: Uint8Array,
  blockSize: number
): MassBlocks3D {
  const total = rowOf.length;
  let placed = 0,
    x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (let i = 0; i < total; i++) {
    if (set[i] === 0) continue;
    placed++;
    const o = rowOf[i]! * 4,
      x = spheres[o]!,
      z = spheres[o + 2]!;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const outRows = new Uint32Array(rows.length),
    outSpheres = new Float32Array(spheres.length);
  if (placed === 0) {
    const none = new Float32Array(0);
    outRows.set(rows);
    outSpheres.set(spheres);
    return {
      rows: outRows,
      spheres: outSpheres,
      placed,
      blocks: 0,
      starts: new Uint32Array(1),
      centers: none,
      bounds: none
    };
  }
  // A few instances over a very wide place would leave the grid all but empty: its blocks grow instead.
  let size = blockSize,
    columns = 1,
    lines = 1;
  for (;;) {
    columns = Math.floor((x1 - x0) / size) + 1;
    lines = Math.floor((z1 - z0) / size) + 1;
    if (columns * lines <= placed + 1024) break;
    size *= 2;
  }
  const cells = columns * lines,
    cellStarts = new Uint32Array(cells + 1),
    cellOf = new Uint32Array(total);
  for (let i = 0; i < total; i++) {
    if (set[i] === 0) continue;
    const o = rowOf[i]! * 4,
      column = Math.min(columns - 1, Math.floor((spheres[o]! - x0) / size)),
      line = Math.min(lines - 1, Math.floor((spheres[o + 2]! - z0) / size)),
      cell = line * columns + column;
    cellOf[i] = cell;
    cellStarts[cell + 1]!++;
  }
  let blocks = 0;
  for (let cell = 0; cell < cells; cell++) {
    if (cellStarts[cell + 1]! > 0) blocks++;
    cellStarts[cell + 1]! += cellStarts[cell]!;
  }
  const starts = new Uint32Array(blocks + 1),
    centers = new Float32Array(blocks * 6),
    bounds = new Float32Array(blocks * 6);
  let block = 0;
  for (let cell = 0; cell < cells; cell++)
    if (cellStarts[cell + 1]! > cellStarts[cell]!) starts[block++] = cellStarts[cell]!;
  starts[blocks] = placed;
  let behind = placed;
  for (let i = 0; i < total; i++) {
    const old = rowOf[i]!,
      row = set[i] === 0 ? behind++ : cellStarts[cellOf[i]!]!++;
    for (let word = 0; word < MASS_ROW_WORDS_3D; word++)
      outRows[row * MASS_ROW_WORDS_3D + word] = rows[old * MASS_ROW_WORDS_3D + word]!;
    for (let axis = 0; axis < 4; axis++) outSpheres[row * 4 + axis] = spheres[old * 4 + axis]!;
    rowOf[i] = row;
  }
  const data = { rows: outRows, spheres: outSpheres, placed, blocks, starts, centers, bounds };
  for (block = 0; block < blocks; block++) {
    centers.fill(Infinity, block * 6, block * 6 + 3).fill(-Infinity, block * 6 + 3, block * 6 + 6);
    bounds.fill(Infinity, block * 6, block * 6 + 3).fill(-Infinity, block * 6 + 3, block * 6 + 6);
    for (let row = starts[block]!; row < starts[block + 1]!; row++) growMassBlock3D(data, block, row);
  }
  return data;
}

/** Widen a block so that it still holds a row whose sphere has changed. */
export function growMassBlock3D(data: MassBlocks3D, block: number, row: number): void {
  const { spheres, centers, bounds } = data,
    o = block * 6,
    radius = Math.max(0, spheres[row * 4 + 3]!);
  for (let axis = 0; axis < 3; axis++) {
    const at = spheres[row * 4 + axis]!;
    if (at < centers[o + axis]!) centers[o + axis] = at;
    if (at > centers[o + 3 + axis]!) centers[o + 3 + axis] = at;
    // Rounded outward: the box holds 32-bit numbers, and may not lose the edge of a sphere to one.
    const slack = 1e-6 * (Math.abs(at) + radius) + 1e-6;
    if (at - radius - slack < bounds[o + axis]!) bounds[o + axis] = at - radius - slack;
    if (at + radius + slack > bounds[o + 3 + axis]!) bounds[o + 3 + axis] = at + radius + slack;
  }
}

/** Writes the matrix that places a row in the space of its node; false for a row that is hidden or was never placed. */
export function massRowPlace3D(out: Float32Array, rows: Uint32Array, row: number): boolean {
  const at = row * MASS_ROW_WORDS_3D,
    place = new Float32Array(rows.buffer, rows.byteOffset + at * 4, 4),
    turn = new Int16Array(rows.buffer, rows.byteOffset + at * 4 + 16, 4),
    scale = place[3]!,
    length = Math.hypot(turn[0]!, turn[1]!, turn[2]!, turn[3]!);
  if (!(scale > 0)) return false;
  mat4Compose(
    out,
    place.subarray(0, 3),
    Array.from(turn, value => value / length),
    [scale, scale, scale]
  );
  return true;
}

/**
 * Name the rows whose sphere a ray meets, with the matrix that places each: 16 numbers that are written over for the
 * next. The ray lies in the space of the node; its direction may have any length.
 */
export function castMassRows3D(
  data: MassBlocks3D,
  origin: ArrayLike<number>,
  direction: ArrayLike<number>,
  visit: (row: number, place: ArrayLike<number>) => void
): void {
  // Copies: whoever is told of a row may use the ray's arrays for something else.
  const from = [origin[0]!, origin[1]!, origin[2]!],
    way = vec3Normalize([0, 0, 0], direction),
    place = new Float32Array(16);
  for (let block = 0; block < data.blocks; block++) {
    if (rayIntersectBox(from, way, data.bounds.subarray(block * 6, block * 6 + 6)) < 0) continue;
    for (let row = data.starts[block]!; row < data.starts[block + 1]!; row++) {
      const sphere = data.spheres.subarray(row * 4, row * 4 + 4);
      if (sphere[3]! < 0 || rayIntersectSphere(from, way, sphere) < 0) continue;
      if (massRowPlace3D(place, data.rows, row)) visit(row, place);
    }
  }
}

/** The block a row lies in. */
export function massBlockOf3D(data: MassBlocks3D, row: number): number {
  let low = 0,
    high = data.blocks - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (data.starts[middle]! <= row) low = middle;
    else high = middle - 1;
  }
  return low;
}
