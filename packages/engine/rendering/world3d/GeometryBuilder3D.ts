// SPDX-License-Identifier: Apache-2.0
// Puts many placed, coloured parts into one geometry: models made in code (a
// truck from boxes, a soldier from tapered limbs) and static scenery that
// should draw in one call. Each part is a copy of a geometry moved by a
// position, rotation and scale or by a matrix, with one colour written into the
// vertex colours. Colours are given the way they look on screen and stored as
// the linear values the renderer lights.
import { World3DError, requireCount3D, requireFinite3D, requirePositive3D } from './core3D.js';
import { signedArea2D, triangulateShape3D } from './Curves3D.js';
import type { Point2D } from './Curves3D.js';
import { Attribute3D, Geometry3D, createIndexArray3D } from './Geometry3D.js';
import { colorFromHex, mat3NormalFromMat4, mat4Compose, quatFromEuler, srgbToLinear } from './math3D.js';
import type { ColorInput3D } from './Material3D.js';
import { followTangents3D, placeTangents3D, readTangents3D } from './tangentSide3D.js';
import type { TangentPart3D } from './tangentSide3D.js';

/** One geometry added to a builder: where, turned and scaled how, and its color. */
export interface GeometryPart3D {
  /** Where the part goes; [0, 0, 0] by default. */
  readonly position?: readonly [number, number, number];
  /** Euler angles in radians, applied X then Y then Z, as `quatFromEuler`. Ignored when `quaternion` is given. */
  readonly rotation?: readonly [number, number, number];
  readonly quaternion?: readonly [number, number, number, number];
  /** One number for all three axes, or one per axis. */
  readonly scale?: number | readonly [number, number, number];
  /** A 4 x 4 column-major matrix that places the part, instead of position, rotation and scale. */
  readonly matrix?: ArrayLike<number>;
  /** A hex colour as seen on screen, or linear RGB; white by default. */
  readonly color?: ColorInput3D;
  /** Multiplies each vertex colour already in the part, as for shading baked into it. */
  readonly keepColors?: boolean;
}

/** Joins many geometries, each placed, into one. */
export interface GeometryBuilder3D {
  /** Parts added so far. */
  readonly parts: number;
  /** Vertices added so far. */
  readonly vertexCount: number;
  /** Adds a placed, coloured copy of `geometry`; the geometry itself is not changed. */
  add(geometry: Geometry3D, part?: GeometryPart3D): this;
  /**
   * One geometry with position, normal, uv (when every part has one) and colour; the builder is emptied. It has
   * tangents when a part has them and every part has normals and uv: the other parts get some that follow their uv.
   */
  build(): Geometry3D;
}

interface Piece {
  positions: Float32Array;
  normals: Float32Array | undefined;
  uvs: Float32Array | undefined;
  tangents: Float32Array | undefined;
  colors: Float32Array;
  indices: Uint32Array;
}

const UP_LIMIT = 4294967295;

function color3(input: ColorInput3D | undefined): Float32Array {
  const out = new Float32Array([1, 1, 1]);
  if (input === undefined) return out;
  if (typeof input === 'number') return colorFromHex(out, input) as Float32Array;
  if (Array.isArray(input) && input.length === 3 && input.every(Number.isFinite)) {
    out.set(input);
    return out;
  }
  throw new World3DError('WORLD3D_INPUT_INVALID', 'part color');
}

function triple(value: unknown, fallback: number, what: string): [number, number, number] {
  if (value === undefined) return [fallback, fallback, fallback];
  if (typeof value === 'number' && Number.isFinite(value)) return [value, value, value];
  if (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite))
    return value as [number, number, number];
  throw new World3DError('WORLD3D_INPUT_INVALID', what);
}

function placement(part: GeometryPart3D): Float32Array {
  const m = new Float32Array(16);
  if (part.matrix !== undefined) {
    if (!part.matrix || part.matrix.length !== 16 || !Array.from(part.matrix).every(Number.isFinite))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'part matrix');
    m.set(Array.from(part.matrix));
    return m;
  }
  const t = triple(part.position, 0, 'part position');
  const s = triple(part.scale, 1, 'part scale');
  let q: ArrayLike<number>;
  if (part.quaternion !== undefined) {
    if (!Array.isArray(part.quaternion) || part.quaternion.length !== 4 || !part.quaternion.every(Number.isFinite))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'part quaternion');
    q = part.quaternion;
  } else {
    const r = triple(part.rotation, 0, 'part rotation');
    q = quatFromEuler(new Float32Array(4), r[0], r[1], r[2]);
  }
  return mat4Compose(m, t, q, s) as Float32Array;
}

/** A builder that merges placed, coloured parts into one geometry. */
export function createGeometryBuilder3D(): GeometryBuilder3D {
  let pieces: Piece[] = [],
    vertices = 0;
  const builder: GeometryBuilder3D = {
    get parts() {
      return pieces.length;
    },
    get vertexCount() {
      return vertices;
    },
    add(geometry: Geometry3D, part: GeometryPart3D = {}): GeometryBuilder3D {
      if (!(geometry instanceof Geometry3D) || geometry.isDisposed)
        throw new World3DError('WORLD3D_INPUT_INVALID', 'geometry');
      if (geometry.topology !== 'triangles') throw new World3DError('WORLD3D_INPUT_INVALID', 'part topology');
      if (typeof part !== 'object' || part === null) throw new World3DError('WORLD3D_INPUT_INVALID', 'part');
      const position = geometry.getAttribute('position');
      if (!position || position.itemSize !== 3) throw new World3DError('WORLD3D_INPUT_INVALID', 'part position data');
      const count = position.count;
      if (vertices + count > UP_LIMIT) throw new World3DError('WORLD3D_BUDGET', 'vertices');
      const m = placement(part);
      const n = mat3NormalFromMat4(new Float32Array(9), m);
      const tint = color3(part.color);
      const src = position.data;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const x = src[i * 3]!,
          y = src[i * 3 + 1]!,
          z = src[i * 3 + 2]!;
        positions[i * 3] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        positions[i * 3 + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        positions[i * 3 + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      }
      let normals: Float32Array | undefined;
      const normal = geometry.getAttribute('normal');
      if (normal && normal.itemSize === 3) {
        normals = new Float32Array(count * 3);
        const d = normal.data;
        for (let i = 0; i < count; i++) {
          const x = d[i * 3]!,
            y = d[i * 3 + 1]!,
            z = d[i * 3 + 2]!;
          const nx = n[0]! * x + n[3]! * y + n[6]! * z,
            ny = n[1]! * x + n[4]! * y + n[7]! * z,
            nz = n[2]! * x + n[5]! * y + n[8]! * z;
          const length = Math.hypot(nx, ny, nz) || 1;
          normals[i * 3] = nx / length;
          normals[i * 3 + 1] = ny / length;
          normals[i * 3 + 2] = nz / length;
        }
      }
      let uvs: Float32Array | undefined;
      const uv = geometry.getAttribute('uv');
      if (uv && uv.itemSize === 2) uvs = Float32Array.from(uv.data as ArrayLike<number>);
      const colors = new Float32Array(count * 3);
      const own = part.keepColors ? geometry.getAttribute('color') : undefined;
      for (let i = 0; i < count; i++)
        for (let c = 0; c < 3; c++)
          colors[i * 3 + c] = tint[c]! * (own ? (own.data[i * own.itemSize + c] as number) : 1);
      // A mirrored placement turns triangles inside out; their winding is flipped back.
      const det =
        m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) -
        m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) +
        m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!);
      const index = geometry.index;
      const indices = index
        ? Uint32Array.from(index.data as ArrayLike<number>)
        : Uint32Array.from({ length: count }, (_, i) => i);
      if (det < 0)
        for (let i = 0; i + 2 < indices.length; i += 3) {
          const a = indices[i + 1]!;
          indices[i + 1] = indices[i + 2]!;
          indices[i + 2] = a;
        }
      const framed = readTangents3D(geometry),
        tangents = framed && new Float32Array(framed.length);
      if (tangents) placeTangents3D(tangents, 0, framed!, m, det < 0);
      pieces.push({ positions, normals, uvs, tangents, colors, indices });
      vertices += count;
      return builder;
    },
    build(): Geometry3D {
      if (pieces.length === 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'no parts');
      const withNormals = pieces.every(piece => piece.normals),
        withUvs = pieces.every(piece => piece.uvs),
        withTangents = withNormals && withUvs && pieces.some(piece => piece.tangents);
      if (withTangents) {
        for (const piece of pieces)
          if (!piece.tangents) piece.colors = followTangents3D(piece as TangentPart3D, piece.colors)!;
        vertices = pieces.reduce((sum, piece) => sum + piece.positions.length / 3, 0);
      }
      const indexTotal = pieces.reduce((sum, piece) => sum + piece.indices.length, 0);
      const positions = new Float32Array(vertices * 3),
        colors = new Float32Array(vertices * 3),
        normals = withNormals ? new Float32Array(vertices * 3) : undefined,
        uvs = withUvs ? new Float32Array(vertices * 2) : undefined,
        tangents = withTangents ? new Float32Array(vertices * 4) : undefined,
        indices = vertices > 65535 ? new Uint32Array(indexTotal) : new Uint16Array(indexTotal);
      let v = 0,
        k = 0;
      for (const piece of pieces) {
        positions.set(piece.positions, v * 3);
        colors.set(piece.colors, v * 3);
        if (normals) normals.set(piece.normals!, v * 3);
        if (uvs) uvs.set(piece.uvs!, v * 2);
        if (tangents) tangents.set(piece.tangents!, v * 4);
        for (let i = 0; i < piece.indices.length; i++) indices[k + i] = piece.indices[i]! + v;
        v += piece.positions.length / 3;
        k += piece.indices.length;
      }
      const geometry = new Geometry3D();
      geometry.setAttribute('position', new Attribute3D(positions, 3));
      if (normals) geometry.setAttribute('normal', new Attribute3D(normals, 3));
      if (uvs) geometry.setAttribute('uv', new Attribute3D(uvs, 2));
      if (tangents) geometry.setAttribute('tangent', new Attribute3D(tangents, 4));
      geometry.setAttribute('color', new Attribute3D(colors, 3));
      geometry.setIndex(indices);
      if (!normals) geometry.computeNormals();
      pieces = [];
      vertices = 0;
      return geometry;
    }
  };
  return builder;
}

/** A hex colour as seen on screen in the linear RGB the renderer lights, for vertex colours written by hand. */
export function linearColor3D(hex: number): [number, number, number] {
  if (!Number.isInteger(hex) || hex < 0 || hex > 0xffffff) throw new World3DError('WORLD3D_INPUT_INVALID', 'hex');
  return [
    srgbToLinear(((hex >> 16) & 255) / 255),
    srgbToLinear(((hex >> 8) & 255) / 255),
    srgbToLinear((hex & 255) / 255)
  ];
}

/** Where a world point falls in a viewport, for labels, markers and pointers drawn over the picture. */
export interface ViewportPoint3D {
  /** Pixels from the viewport's left and top edges. */
  x: number;
  y: number;
  /** Normalized depth, -1 at the near plane and 1 at the far plane. */
  depth: number;
  /** False when the point is behind the camera; x and y then point the way it lies, mirrored back. */
  inFront: boolean;
  /** True when the point is in front of the camera and inside the viewport. */
  onScreen: boolean;
}

/**
 * Projects a world point into a viewport of `width` by `height` pixels through `camera`. Call
 * `camera.updateViewMatrices()` first, or use it after the frame was drawn.
 */
export function projectToViewport3D(
  camera: { readonly viewProjectionMatrix: ArrayLike<number> },
  point: ArrayLike<number>,
  width: number,
  height: number,
  out: ViewportPoint3D = { x: 0, y: 0, depth: 0, inFront: false, onScreen: false }
): ViewportPoint3D {
  if (!camera?.viewProjectionMatrix || !(width > 0) || !(height > 0))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'viewport');
  const m = camera.viewProjectionMatrix,
    x = point[0]!,
    y = point[1]!,
    z = point[2]!;
  const cx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    cy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    cz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
    cw = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
  const inFront = cw > 1e-6;
  // Behind the camera the division flips the point; dividing by |w| keeps it on the side where it lies.
  const w = Math.abs(cw) > 1e-6 ? Math.abs(cw) : 1e-6;
  const nx = cx / w,
    ny = cy / w;
  out.x = (nx * 0.5 + 0.5) * width;
  out.y = (0.5 - ny * 0.5) * height;
  out.depth = cz / w;
  out.inFront = inFront;
  out.onScreen = inFront && nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1 && out.depth <= 1;
  return out;
}

// Corresponding points on successive rings form the sides. Only creases,
// the UV seam and cap boundaries need separate vertices.
/** One closed ring. Give either a circle/ellipse radius or a simple polygon. */
export interface LoftSection3D {
  /** Position in all three axes. Changing the transverse coordinates offsets this ring. */
  readonly center: readonly [number, number, number];
  /** Radius or pair of semi-axes. Sampling starts at the positive first axis. */
  readonly radius?: number | readonly [number, number];
  /** Local counterclockwise points, without repeating the first. Match points by index between rings. */
  readonly contour?: readonly (readonly [number, number])[];
  /** A hex colour or linear RGB. White by default. */
  readonly color?: ColorInput3D;
  /** One colour per contour point, in place of color. */
  readonly colors?: readonly ColorInput3D[];
  /** Split the side normals across this ring. The caps always have their own normals. */
  readonly hard?: boolean;
  /** Side V coordinate, by default from 0 to 1 in equal steps across the rings. */
  readonly v?: number;
}

/** Topology and shading choices shared by the rings of a loft. */
export interface LoftGeometryOptions3D {
  /** Section planes for x, y (default), z use local axes (Y,Z), (X,-Z), (X,Y), respectively. */
  readonly axis?: 'x' | 'y' | 'z';
  /** Points per ring, inferred from a custom contour or 16. From 3 to 256. */
  readonly segments?: number;
  /** Flat ends with UVs fitted to the projected bounds. Both by default. */
  readonly caps?: 'both' | 'start' | 'end' | 'none';
  /** Split normals along the edges joining these point indices from ring to ring. */
  readonly hardCorners?: 'all' | readonly number[];
}

function invalid(field: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', `loft ${field}`);
}

function finite(value: number): number {
  return requireFinite3D(Math.fround(requireFinite3D(value, 'loft value')), 'loft value');
}

function rgb(color: ColorInput3D): readonly number[] {
  if (typeof color === 'number') return linearColor3D(color);
  if (!Array.isArray(color) || color.length !== 3) invalid('color');
  return [finite(color[0]), finite(color[1]), finite(color[2])];
}

// Adjacent edges meet by design. Non-adjacent edges must neither cross nor touch.
function side(a: Point2D, b: Point2D, c: Point2D): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function simple(points: Point2D[]): void {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i]!,
      b = points[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue;
      const c = points[j]!,
        d = points[(j + 1) % n]!;
      if (
        Math.max(a[0], b[0]) < Math.min(c[0], d[0]) ||
        Math.max(c[0], d[0]) < Math.min(a[0], b[0]) ||
        Math.max(a[1], b[1]) < Math.min(c[1], d[1]) ||
        Math.max(c[1], d[1]) < Math.min(a[1], b[1])
      )
        continue;
      if (side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0) invalid('crossing contour');
    }
  }
}

// Validate the whole input and count crease copies before allocating the mesh buffers.
function layout(sections: readonly LoftSection3D[], options: LoftGeometryOptions3D) {
  if (!Array.isArray(sections) || sections.length < 2) invalid('sections');
  if (!options || typeof options !== 'object' || Array.isArray(options)) invalid('options');
  const rows = requireCount3D(sections.length, 'loft sections', 2048);
  const { axis = 'y', caps = 'both', hardCorners = [] } = options;
  if (axis !== 'x' && axis !== 'y' && axis !== 'z') invalid('axis');
  if (caps !== 'both' && caps !== 'start' && caps !== 'end' && caps !== 'none') invalid('caps');
  const top = caps === 'end' || caps === 'both',
    bottom = caps === 'start' || caps === 'both';
  const count =
    options.segments === undefined ? (sections.find(row => row?.contour)?.contour?.length ?? 16) : options.segments;
  const n = requireCount3D(count, 'loft segments', 256);
  if (n < 3) invalid('segments');
  requireCount3D(n * rows, 'loft points', 65536);
  const hard = new Uint8Array(n);
  if (hardCorners === 'all') hard.fill(1);
  else {
    if (!Array.isArray(hardCorners) || hardCorners.length > n) invalid('corners');
    for (const i of hardCorners) {
      if (!Number.isInteger(i) || i < 0 || i >= n) invalid('corner');
      hard[i] = 1;
    }
  }
  // The two ends of side j are at column[j] and column[j] + 1.
  const column = new Uint16Array(n);
  for (let j = 1; j < n; j++) column[j] = column[j - 1]! + 1 + hard[j]!;
  const width = column[n - 1]! + 2;
  let bands = rows;
  for (let i = 0; i < rows; i++) {
    const s = sections[i];
    if (
      !s ||
      !Array.isArray(s.center) ||
      s.center.length !== 3 ||
      (s.radius === undefined) === (s.contour === undefined) ||
      (s.contour !== undefined && (!Array.isArray(s.contour) || s.contour.length !== n)) ||
      (s.colors !== undefined && (s.color !== undefined || !Array.isArray(s.colors) || s.colors.length !== n)) ||
      (s.hard !== undefined && typeof s.hard !== 'boolean')
    )
      invalid('section');
    for (const c of s.center) finite(c);
    if (s.hard && i > 0 && i < rows - 1) bands++;
  }
  const a = axis === 'x' ? 1 : 0,
    b = axis === 'z' ? 1 : 2,
    h = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  if (finite(sections[rows - 1]!.center[h]) <= finite(sections[0]!.center[h])) invalid('direction');
  return { rows, axis, top, bottom, n, hard, column, width, bands, a, b, h } as const;
}

/**
 * Join 2 to 2048 rings (at most 65536 input points). End farther along the axis
 * than the start. Intermediate rings can turn back, for example inside a rim.
 * Keep corresponding edges aligned so the surface does not fold through itself.
 * Side U runs once around each ring and splits at point zero.
 */
export function createLoftGeometry3D(
  sections: readonly LoftSection3D[],
  options: LoftGeometryOptions3D = {}
): Geometry3D {
  const { rows, axis, top, bottom, n, hard, column, width, bands, a, b, h } = layout(sections, options);
  const ends = Number(top) + Number(bottom);
  const vertices = bands * width + n * ends;
  const positions = new Float32Array(vertices * 3),
    normals = new Float64Array(vertices * 3),
    colors = new Float32Array(vertices * 3),
    uvs = new Float32Array(vertices * 2),
    indices = createIndexArray3D(vertices, 6 * n * (rows - 1) + 3 * (n - 2) * ends);
  let next = 0;

  function face(i: number, j: number, k: number): [number, number, number] {
    const x = positions[3 * j]! - positions[3 * i]!,
      y = positions[3 * j + 1]! - positions[3 * i + 1]!,
      z = positions[3 * j + 2]! - positions[3 * i + 2]!;
    const u = positions[3 * k]! - positions[3 * i]!,
      v = positions[3 * k + 1]! - positions[3 * i + 1]!,
      w = positions[3 * k + 2]! - positions[3 * i + 2]!;
    const normal: [number, number, number] = [y * w - z * v, z * u - x * w, x * v - y * u];
    if (!normal[0] && !normal[1] && !normal[2]) invalid('collapsed triangle');
    indices[next++] = i;
    indices[next++] = j;
    indices[next++] = k;
    return normal;
  }

  function cap(points: Point2D[], first: number, end: boolean): void {
    // Work in UV space so a small prop and a large one use the same clipping tolerance.
    const xs = points.map(p => p[0]),
      ys = points.map(p => p[1]);
    const x = Math.min(...xs),
      y = Math.min(...ys),
      dx = Math.max(...xs) - x,
      dy = Math.max(...ys) - y;
    const base = bands * width + (end && bottom ? n : 0);
    for (let j = 0; j < n; j++) {
      const src = (first + column[j]!) * 3,
        dst = (base + j) * 3;
      positions.copyWithin(dst, src, src + 3);
      colors.copyWithin(dst, src, src + 3);
      normals[dst + h] = end ? 1 : -1;
      const p = points[j]!;
      p[0] = (p[0] - x) / dx;
      p[1] = (p[1] - y) / dy;
      uvs[(base + j) * 2] = p[0];
      uvs[(base + j) * 2 + 1] = p[1];
    }
    const tris = triangulateShape3D(points).indices;
    if (tris.length !== 3 * (n - 2)) invalid('cap');
    for (let j = 0; j < tris.length; j += 3) {
      const x = base + tris[j]!,
        y = base + tris[j + 1]!,
        z = base + tris[j + 2]!;
      if (face(x, end ? y : z, end ? z : y)[h]! * (end ? 1 : -1) <= 0) invalid('cap winding');
    }
  }

  function ring(s: LoftSection3D, row: number, first: number): void {
    const { center, radius, contour } = s,
      points: Point2D[] = [];
    let rx = 0,
      ry = 0;
    if (radius !== undefined) {
      if (typeof radius === 'number') {
        rx = requirePositive3D(radius, 'loft radius');
        ry = rx;
      } else {
        if (!Array.isArray(radius) || radius.length !== 2) invalid('radius');
        rx = requirePositive3D(radius[0], 'loft radius');
        ry = requirePositive3D(radius[1], 'loft radius');
      }
    }
    const tint = rgb(s.color === undefined ? 0xffffff : s.color);
    const v = s.v === undefined ? row / (rows - 1) : finite(s.v);
    for (let j = 0; j < n; j++) {
      const angle = (j * 2 * Math.PI) / n;
      const p = contour ? contour[j] : [rx * Math.cos(angle), ry * Math.sin(angle)];
      if (!Array.isArray(p) || p.length !== 2) invalid('point');
      const x = finite(center[a] + requireFinite3D(p[0], 'loft point'));
      const y = finite(center[b] + (axis === 'y' ? -1 : 1) * requireFinite3D(p[1], 'loft point'));
      points.push([x, axis === 'y' ? -y : y]);
      const i = first + column[j]!;
      positions[i * 3 + a] = x;
      positions[i * 3 + b] = y;
      positions[i * 3 + h] = center[h];
      colors.set(s.colors ? rgb(s.colors[j]!) : tint, i * 3);
      uvs[i * 2] = j / n;
      uvs[i * 2 + 1] = v;
      if (!j || hard[j]) {
        const twin = j ? i - 1 : first + width - 1;
        positions.copyWithin(3 * twin, 3 * i, 3 * i + 3);
        colors.copyWithin(3 * twin, 3 * i, 3 * i + 3);
        uvs[twin * 2] = j ? j / n : 1;
        uvs[twin * 2 + 1] = v;
      }
    }
    if (signedArea2D(points) <= 0) invalid('contour winding');
    if (contour) simple(points);
    if ((!row && bottom) || (row === rows - 1 && top)) cap(points, first, row > 0);
  }

  let first = 0;
  for (let row = 0; row < rows; row++) {
    const s = sections[row]!;
    ring(s, row, first);
    if (row) {
      for (const offset of column) {
        const i = first + offset - width,
          j = i + width;
        const p = face(i, i + 1, j),
          q = face(j, i + 1, j + 1);
        // Give the two triangles equal influence at all four corners, independent of the diagonal.
        for (let c = 0; c < 3; c++) {
          const value = p[c]! + q[c]!;
          const left = 3 * i + c,
            right = 3 * j + c;
          normals[left] = normals[left]! + value;
          normals[left + 3] = normals[left + 3]! + value;
          normals[right] = normals[right]! + value;
          normals[right + 3] = normals[right + 3]! + value;
        }
      }
    }
    if (row && row < rows - 1 && s.hard) {
      positions.copyWithin(3 * (first + width), 3 * first, 3 * (first + width));
      colors.copyWithin(3 * (first + width), 3 * first, 3 * (first + width));
      uvs.copyWithin(2 * (first + width), 2 * first, 2 * (first + width));
      first += width;
    }
    first += width;
  }
  if (!hard[0]) {
    for (let i = 0; i < bands * width; i += width) {
      for (let c = 0; c < 3; c++) {
        const from = 3 * i + c,
          to = 3 * (i + width - 1) + c;
        normals[from] = normals[from]! + normals[to]!;
        normals[to] = normals[from]!;
      }
    }
  }
  for (let i = 0; i < bands * width * 3; i += 3) {
    const length = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!);
    if (!length) invalid('folded surface');
    for (let c = 0; c < 3; c++) normals[i + c] = normals[i + c]! / length;
  }
  return new Geometry3D()
    .setAttribute('position', new Attribute3D(positions, 3))
    .setAttribute('normal', new Attribute3D(Float32Array.from(normals), 3))
    .setAttribute('uv', new Attribute3D(uvs, 2))
    .setAttribute('color', new Attribute3D(colors, 3))
    .setIndex(indices);
}

/** Append one loft to the same geometry as other parts. Preserve vertex colours unless keepColors is false. */
export function appendLoft3D(
  builder: GeometryBuilder3D,
  sections: readonly LoftSection3D[],
  options?: LoftGeometryOptions3D,
  part: GeometryPart3D = {}
): GeometryBuilder3D {
  if (!builder || typeof builder.add !== 'function' || !part || typeof part !== 'object') invalid('builder or part');
  const geometry = createLoftGeometry3D(sections, options);
  try {
    return builder.add(geometry, { keepColors: true, ...part });
  } finally {
    geometry.dispose();
  }
}
