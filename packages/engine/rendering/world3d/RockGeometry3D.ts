// SPDX-License-Identifier: Apache-2.0
// One indexed prototype per kind, seed and detail. No scene, material or global mesh cache.
import { World3DError } from './core3D.js';
import { hash3D, wander3D } from './cutsceneCurves3D.js';
import { createGeometry3D } from './Geometry3D.js';
import type { Geometry3D } from './Geometry3D.js';

/** Column joints, eroded beds, stream-rounded pebbles or fractured crystalline rock. */
export type RockKind3D = 'basalt' | 'sandstone' | 'cobble' | 'granite';

/** Shape of a shared prototype. Place, size and tint each instance separately. */
export interface RockGeometryOptions3D {
  /** Granite by default. */
  readonly kind?: RockKind3D;
  /** Unsigned 32-bit variation, default 1. Use the same seed for every detail of a rock. */
  readonly seed?: number;
  /** From a distant silhouette (0) to a close-up (3). Default 2. */
  readonly detail?: 0 | 1 | 2 | 3;
}

type Vector = [number, number, number];

function unit(x: number, y: number, z: number): Vector {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

// Work in direction space. Every edge has one midpoint, including the closing edge of each
// ring. Projecting each ray to a positive radius keeps the shell closed even at sharp joints.
function subdivide(rays: Vector[], faces: number[]): number[] {
  const edges = new Map<number, number>(),
    stride = rays.length;
  function midpoint(a: number, b: number): number {
    const key = Math.min(a, b) * stride + Math.max(a, b);
    const known = edges.get(key);
    if (known !== undefined) return known;
    const p = rays[a]!,
      q = rays[b]!,
      index = rays.length;
    rays.push(unit(p[0] + q[0], p[1] + q[1], p[2] + q[2]));
    edges.set(key, index);
    return index;
  }
  const next: number[] = [];
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i]!,
      b = faces[i + 1]!,
      c = faces[i + 2]!;
    const ab = midpoint(a, b),
      bc = midpoint(b, c),
      ca = midpoint(c, a);
    next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return next;
}

// Each plane is stored as n / distance. Along a ray, the largest dot product is the
// reciprocal distance to the first cut. Round only the junctions, leaving broad faces flat.
function envelope(planes: Vector[], x: number, y: number, z: number, rounding: number): number {
  let limit = 0.85;
  for (const plane of planes) {
    const cut = plane[0] * x + plane[1] * y + plane[2] * z;
    const blend = Math.max(0, rounding - Math.abs(limit - cut));
    limit = Math.max(limit, cut) + (blend * blend) / (4 * rounding);
  }
  return 1 / limit;
}

function centerAndScale(positions: number[]): void {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!,
      y = positions[i + 1]!,
      z = positions[i + 2]!;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  let radius = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const x = (positions[i] = positions[i]! - (x0 + x1) * 0.5);
    const y = (positions[i + 1] = positions[i + 1]! - (y0 + y1) * 0.5);
    const z = (positions[i + 2] = positions[i + 2]! - (z0 + z1) * 0.5);
    radius = Math.max(radius, Math.hypot(x, y, z));
  }
  for (let i = 0; i < positions.length; i++) positions[i] = positions[i]! / radius;
}

/**
 * A closed rock centred on its bounding box, with maximum radius one. Returns owned geometry
 * with smooth normals and linear RGB multipliers for minerals, bedding and sheltered grooves.
 * Enable vertex colours on the material. No UV seams or texture dependency.
 */
export function createRockGeometry3D(options: RockGeometryOptions3D = {}): Geometry3D {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'rock options');
  const { kind = 'granite', seed = 1, detail = 2 } = options;
  if (kind !== 'basalt' && kind !== 'sandstone' && kind !== 'cobble' && kind !== 'granite')
    throw new World3DError('WORLD3D_INPUT_INVALID', 'rock kind');
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'rock seed');
  if (!Number.isInteger(detail) || detail < 0 || detail > 3)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'rock detail');

  const column = kind === 'basalt',
    bed = kind === 'sandstone',
    pebble = kind === 'cobble';
  const sides = column ? 6 : 8;
  const angle = (2 * Math.PI) / sides,
    turn = hash3D(0, seed, 0) * 2 * Math.PI;
  const vary = (i: number, channel: number): number => hash3D(i, seed, channel) * 2 - 1;
  const rays: Vector[] = [
    [0, -1, 0],
    [0, 1, 0]
  ];
  let faces: number[] = [];
  const planes: Vector[] = [
    [vary(0, 1) * 0.26, 1.12 + vary(0, 2) * 0.1, vary(0, 3) * 0.28],
    [vary(1, 1) * 0.13, -1.17 + vary(1, 2) * 0.09, vary(1, 3) * 0.12]
  ];

  // Shoulder rings place even the coarsest samples near the rim of each tilted end cap.
  for (let i = 0; i < sides; i++) {
    const theta = turn + i * angle;
    const x = Math.cos(theta),
      z = Math.sin(theta);
    rays.push(unit(x, -0.79, z), [x, 0, z], unit(x, 0.79, z));
    const a = 2 + i * 3,
      b = 2 + ((i + 1) % sides) * 3;
    faces.push(0, a, b, 1, b + 2, a + 2);
    for (let j = 0; j < 2; j++) {
      const p = a + j,
        q = b + j;
      faces.push(p, p + 1, q, q, p + 1, q + 1);
    }

    // Near-vertical column joints or more strongly tilted blocks. Oblique breaks remove
    // alternating shoulders and corners rather than simply roughening a round boulder.
    const joint = theta + angle * (0.5 + vary(i, 4) * 0.13);
    const width = 1.17 + vary(i, 5) * (column ? 0.09 : 0.19);
    planes.push([Math.cos(joint) * width, vary(i, 6) * (column ? 0.06 : 0.24), Math.sin(joint) * width]);
    const slope = (i % 2 ? -1 : 1) * (0.48 + 0.37 * hash3D(i, seed, 7));
    const cut = (column ? 0.93 : 1.04) + vary(i, 8) * (column ? 0.08 : 0.16);
    const side = Math.sqrt(1 - slope * slope) * cut;
    planes.push([x * side, slope * cut, z * side]);
  }
  for (let level = 0; level < detail; level++) faces = subdivide(rays, faces);

  const positions: number[] = [],
    colors: number[] = [];
  const dip = vary(0, 9) * 0.24,
    strike = vary(1, 9) * 0.18;
  const rounding = pebble ? 0.32 : column ? 0.028 : bed ? 0.105 : 0.065;
  const roughness = pebble ? 0.18 : column ? 0.62 : bed ? 0.78 : 1;
  for (const [u, v, w] of rays) {
    const shell = envelope(planes, u, v, w, rounding);
    const distance = pebble ? 0.72 + 0.28 * shell : shell;
    const x = u * distance,
      y = v * distance,
      z = w * distance;
    // Sample the undeformed solid so beds cross many faces continuously. Wear removes more
    // of the weak layers on walls than on the bed tops. Granite has a separate mineral seam.
    const warp = wander3D(x + 0.4 * z, 1.8, seed, 10) + wander3D(z - 0.3 * y, 2, seed, 11);
    const layer = y + x * dip + z * strike + warp * 0.045;
    const bands = wander3D(layer, 5.4, seed, 12);
    const groove = bed ? Math.max(0, -bands) * (1 - v * v) : 0;
    const vein = Math.max(0, 1 - 15 * Math.abs(layer + 0.45 * x - 0.19));
    const grain = wander3D(0.9 * x + y - z, 5, seed, 13) * wander3D(z + 0.75 * y, 6, seed, 14);
    const weather = warp * 0.036 + grain * 0.046 + 0.03 * wander3D(x - y + z, 2.9, seed, 15);
    const size = 1 + weather * roughness - groove * 0.11;
    positions.push(x * size, y * size, z * size);

    const mineral = kind === 'granite' ? vein * 0.17 + grain * 0.36 : grain * 0.13;
    const tone = 0.82 + 0.055 * warp + mineral + (bed ? bands * 0.19 : 0) - groove * 0.2;
    const shade = Math.max(0.27, Math.min(1, tone)) * (1 + 0.22 * Math.min(0, v));
    const warmth = bed ? 0.08 * (1 - bands) : 0;
    colors.push(shade, shade * (1 - 0.45 * warmth), shade * (1 - warmth));
  }
  centerAndScale(positions);
  return createGeometry3D({ positions, indices: faces, colors });
}
