// SPDX-License-Identifier: Apache-2.0
// Static light-map charts. The second UV set is independent of texture seams and leaves the source mesh intact.
import { requireCount3D, World3DError } from './core3D.js';
import { Attribute3D, type AttributeArray3D, Geometry3D } from './Geometry3D.js';
import {
  mat4Determinant,
  vec3Cross,
  vec3Dot,
  vec3Length,
  vec3Normalize,
  vec3Sub,
  type NumericArray3D
} from './math3D.js';

/** Unwrap a static triangle mesh for one square light map. */
export interface LightMapUvOptions3D {
  /** Side in texels, 1 to 2048. Defaults to 256. */
  readonly size?: number;
  /** Empty texels on each side of every chart, 0 to 32. Defaults to 2. */
  readonly padding?: number;
  /** Optional column-major world transform for lengths and angles. Output vertices stay in local space. */
  readonly matrixWorld?: ArrayLike<number>;
}

type Pair = [number, number];
type Triangle = [Pair, Pair, Pair];
interface Face {
  first: number;
  normal: NumericArray3D;
  area: number;
  neighbours: Face[];
  placed: boolean;
}
interface Chart {
  faces: { first: number; points: Triangle }[];
  u: number;
  v: number;
  left: number;
  right: number;
  bottom: number;
  top: number;
}
const invalid = (reason: string) => new World3DError('WORLD3D_INPUT_INVALID', 'light map UV: ' + reason);
const budget = (reason: string) => new World3DError('WORLD3D_BUDGET', 'light map UV: ' + reason);
const turn = (a: Pair, b: Pair, p: Pair) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

// Only counterclockwise triangles enter a chart. Each edge is a possible separating axis.
// A shared vertex or an entire shared edge is legal, a positive area of intersection is not.
function separates(a: Triangle, b: Triangle): boolean {
  for (let i = 0; i < 3; i++) {
    const p = a[i]!,
      q = a[(i + 1) % 3]!;
    if (turn(p, q, b[0]) <= 0 && turn(p, q, b[1]) <= 0 && turn(p, q, b[2]) <= 0) return true;
  }
  return false;
}

function charts(source: Geometry3D, corners: number[], matrix: ArrayLike<number> | undefined): Chart[] {
  const data = source.getAttribute('position')!.data;
  const vertices = new Map<number, NumericArray3D>();
  const welded = new Map<string, number>();
  const ids = new Map<number, number>();
  for (const index of corners) {
    if (vertices.has(index)) continue;
    const x = data[3 * index]!,
      y = data[3 * index + 1]!,
      z = data[3 * index + 2]!;
    // Join split edges by position for adjacency only. Normal, colour and UV seams keep independent vertices.
    const key = [x, y, z].join(',');
    if (!welded.has(key)) welded.set(key, welded.size);
    ids.set(index, welded.get(key)!);
    // Omit translation, which cannot affect chart density and can erase small edges far from the origin.
    vertices.set(
      index,
      matrix
        ? [
            matrix[0]! * x + matrix[4]! * y + matrix[8]! * z,
            matrix[1]! * x + matrix[5]! * y + matrix[9]! * z,
            matrix[2]! * x + matrix[6]! * y + matrix[10]! * z
          ]
        : [x, y, z]
    );
  }
  const point = (i: number) => vertices.get(corners[i]!)!;
  const edges = new Map<number, Face[]>();
  const faces: Face[] = [];
  for (let first = 0; first < corners.length; first += 3) {
    const a = point(first),
      b = point(first + 1),
      c = point(first + 2);
    const normal = vec3Cross([], vec3Sub([], b, a), vec3Sub([], c, a));
    const area = vec3Length(normal);
    if (!(area > 0 && Number.isFinite(area))) throw invalid('degenerate triangle ' + first / 3);
    const face: Face = { first, normal: vec3Normalize(normal, normal), area, neighbours: [], placed: false };
    faces.push(face);
    for (let k = 0; k < 3; k++) {
      const i = ids.get(corners[first + k]!)!,
        j = ids.get(corners[first + ((k + 1) % 3)]!)!;
      const key = Math.min(i, j) * welded.size + Math.max(i, j);
      const list = edges.get(key);
      if (list) list.push(face);
      else edges.set(key, [face]);
    }
  }
  // A non-manifold edge has no unique continuation, so keep a seam there.
  for (const list of edges.values())
    if (list.length === 2) {
      list[0]!.neighbours.push(list[1]!);
      list[1]!.neighbours.push(list[0]!);
    }

  const result: Chart[] = [];
  let comparisons = 0;
  for (const seed of faces.sort((a, b) => b.area - a.area || a.first - b.first)) {
    if (seed.placed) continue;
    if (result.length >= 2048) throw budget('more than 2048 charts');
    const a = point(seed.first),
      b = point(seed.first + 1),
      c = point(seed.first + 2);
    // The middle edge is a side rather than the diagonal on a triangulated rectangle.
    const sides = [vec3Sub([], b, a), vec3Sub([], c, b), vec3Sub([], a, c)];
    sides.sort((p, q) => vec3Length(q) - vec3Length(p));
    const u = vec3Normalize([], sides[1]!);
    const v = vec3Cross([], seed.normal, u);
    function project(i: number): Pair {
      const offset = vec3Sub([], point(i), a);
      return [vec3Dot(u, offset), vec3Dot(v, offset)];
    }
    const members: Chart['faces'] = [];
    const pending = new Set([seed]);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    // Grow from a fixed plane. Testing against the seed bounds distortion even on a long chain of gentle bends.
    visit: for (const face of pending) {
      if (face.placed || vec3Dot(seed.normal, face.normal) < 0.6) continue;
      const i = face.first;
      const points: Triangle = [project(i), project(i + 1), project(i + 2)];
      if (!(turn(...points) > 0)) throw invalid('unstable projection');
      for (const old of members) {
        if (++comparisons > 8_000_000) throw budget('split the mesh into smaller patches');
        if (!separates(old.points, points) && !separates(points, old.points)) continue visit;
      }
      face.placed = true;
      members.push({ first: i, points });
      for (const [x, y] of points) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
      for (const other of face.neighbours) pending.add(other);
    }
    if (!members.length) throw invalid('unstable chart');
    const [p, q, r] = members[0]!.points;
    const cx = (p[0] + q[0] + r[0]) / 3,
      cy = (p[1] + q[1] + r[1]) / 3;
    result.push({ faces: members, u: cx, v: cy, left: cx - x0, right: x1 - cx, bottom: cy - y0, top: y1 - cy });
  }
  return result;
}

interface Placement {
  chart: Chart;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Put a texel centre inside the seed triangle even for a small isolated chart. All charts use the same
// texels per world unit. Reserve the padding on both sides before placing the rectangles on shelves.
function pack(list: Chart[], size: number, padding: number, scale: number): Placement[] | undefined {
  const span = (length: number) => Math.ceil(length * scale - 0.5) + padding;
  const placed = list.map(chart => {
    const x = span(chart.left) + 0.5,
      y = span(chart.bottom) + 0.5;
    return { chart, x, y, width: x + 0.5 + span(chart.right), height: y + 0.5 + span(chart.top) };
  });
  placed.sort((a, b) => b.height - a.height || b.width - a.width);
  let used = 0;
  const shelves: { x: number; y: number }[] = [];
  for (const rect of placed) {
    if (rect.width > size) return;
    let shelf = shelves.find(s => s.x + rect.width <= size);
    if (!shelf) {
      if (used + rect.height > size) return;
      shelf = { x: 0, y: used };
      shelves.push(shelf);
      used += rect.height;
    }
    rect.x += shelf.x;
    rect.y += shelf.y;
    shelf.x += rect.width;
  }
  return placed;
}

function layout(list: Chart[], size: number, padding: number) {
  if (!pack(list, size, padding, 0)) throw budget('increase the map size or reduce the padding');
  let low = 0,
    high = Infinity;
  for (const c of list) high = Math.min(high, size / Math.max(c.left + c.right, c.bottom + c.top));
  let placed: Placement[] | undefined;
  for (let step = 0; step < 24; step++) {
    const scale = (low + high) / 2;
    const attempt = pack(list, size, padding, scale);
    if (attempt) {
      low = scale;
      placed = attempt;
    } else high = scale;
  }
  if (!placed) throw budget('no positive texel density');
  return { placed, scale: low };
}

function remap(source: Geometry3D, corners: number[], list: Chart[], size: number, padding: number): Geometry3D {
  const { placed, scale } = layout(list, size, padding);
  // Preserve original vertex numbers. Only a second chart using a vertex needs a new copy.
  const indices = new Array<number>(corners.length),
    assigned = new Uint8Array(source.vertexCount);
  const from = Array.from({ length: source.vertexCount }, (_, i) => i);
  const uv = new Array<number>(2 * source.vertexCount).fill(0.5);
  for (const { chart, x, y } of placed) {
    const copies = new Map<number, number>();
    const done: Triangle[] = [];
    for (const face of chart.faces) {
      const points = face.points;
      for (let k = 0; k < 3; k++) {
        const corner = face.first + k,
          original = corners[corner]!;
        let index = copies.get(original);
        const p = points[k]!;
        p[0] = Math.fround((x + (p[0] - chart.u) * scale) / size);
        p[1] = Math.fround((y + (p[1] - chart.v) * scale) / size);
        if (index === undefined) {
          index = assigned[original] ? from.push(original) - 1 : original;
          assigned[original] = 1;
          copies.set(original, index);
          uv[2 * index] = p[0];
          uv[2 * index + 1] = p[1];
        }
        indices[corner] = index;
      }
      // Quantisation can collapse a sliver or close a gap. Check the numbers that will actually be sampled.
      // The receiver treats a signed double area of 1e-14 or less as degenerate.
      if (!(turn(...points) > 1e-14)) throw budget('triangle below UV precision');
      for (const previous of done) {
        if (!separates(previous, points) && !separates(points, previous)) throw budget('overlap at UV precision');
      }
      done.push(points);
    }
  }

  const output = new Geometry3D();
  output.name = source.name;
  for (const [name, attr] of source.attributes) {
    if (name === 'uv1') continue;
    const { data, itemSize, normalized } = attr;
    const copy = new (data.constructor as new (length: number) => AttributeArray3D)(from.length * itemSize);
    for (let i = 0; i < from.length; i++) {
      const start = from[i]! * itemSize;
      copy.set(data.subarray(start, start + itemSize), i * itemSize);
    }
    const attribute = new Attribute3D(copy, itemSize, normalized);
    attribute.dynamic = attr.dynamic;
    output.setAttribute(name, attribute);
  }
  output.setAttribute('uv1', new Attribute3D(Float32Array.from(uv), 2));
  if (source.index) output.setIndex(indices);
  for (const g of source.groups) output.addGroup(g.start, g.count, g.materialIndex);
  return output;
}

/**
 * Make an independently owned static mesh with a new second UV set. Original corner order and material groups
 * are preserved. Only chart seams split shared vertices. The new uv1 replaces any previous second set on the copy.
 */
export function createLightMapGeometry3D(source: Geometry3D, options: LightMapUvOptions3D = {}): Geometry3D {
  if (!(source instanceof Geometry3D) || !options || typeof options !== 'object' || Array.isArray(options))
    throw invalid('geometry or options');
  if (source.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'light map geometry');
  const { size = 256, padding = 2, matrixWorld: matrix } = options;
  if (!requireCount3D(size, 'light map size', 2048)) throw invalid('size');
  requireCount3D(padding, 'light map padding', 32);
  if (matrix !== undefined) {
    if (
      !matrix ||
      matrix.length !== 16 ||
      !Array.from(matrix).every(Number.isFinite) ||
      matrix[3] !== 0 ||
      matrix[7] !== 0 ||
      matrix[11] !== 0 ||
      matrix[15] !== 1 ||
      !Number.isFinite(mat4Determinant(matrix)) ||
      mat4Determinant(matrix) === 0
    )
      throw invalid('invertible affine matrix');
  }
  if (
    source.topology !== 'triangles' ||
    source.morphTargets.length ||
    source.getAttribute('joints') ||
    source.getAttribute('weights')
  )
    throw invalid('static triangles required');
  const position = source.getAttribute('position');
  if (!position || position.itemSize !== 3 || position.normalized || !(position.data instanceof Float32Array))
    throw invalid('expected float positions');
  const count = requireCount3D(source.drawCount, 'light map triangle count', 65536 * 3);
  if (!count) throw invalid('empty geometry');
  for (const { start, count: length, materialIndex } of source.groups) {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(length) ||
      !Number.isSafeInteger(materialIndex) ||
      start < 0 ||
      length < 0 ||
      materialIndex < 0 ||
      start % 3 ||
      length % 3 ||
      start + length > count
    )
      throw invalid('material group');
  }
  requireCount3D(source.vertexCount, 'light map vertex count', 196608);
  let stride = 8;
  for (const [name, attribute] of source.attributes) {
    if (attribute.count !== source.vertexCount) throw invalid(name + ' vertex count');
    if (name !== 'uv1') stride += attribute.itemSize * attribute.data.BYTES_PER_ELEMENT;
  }
  const corners = Array.from({ length: count }, (_, i) => source.index?.data[i] ?? i);
  const unused = source.index ? source.vertexCount - new Set(corners).size : 0;
  if (stride * (count + unused) > 64 * 1024 * 1024) throw budget('vertex data exceeds 64 MiB before sharing');
  return remap(source, corners, charts(source, corners, matrix), size, padding);
}
