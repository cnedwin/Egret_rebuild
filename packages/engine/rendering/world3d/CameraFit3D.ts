// SPDX-License-Identifier: Apache-2.0
import type { Camera3D } from './Camera3D.js';
import { World3DError, requireFinite3D, requirePositive3D } from './core3D.js';
import { box3IsEmpty, mat4LookAt } from './math3D.js';

type Triple = readonly [number, number, number];

/** Frame a world-space box and optional landmarks in the part of the screen left clear by the application. */
export interface CameraFitOptions3D {
  /** World bounds [minX, minY, minZ, maxX, maxY, maxZ]. */
  readonly bounds: ArrayLike<number>;
  /** Additional world points, including any outside the box. */
  readonly points?: readonly ArrayLike<number>[];
  /** From the eye toward the subject. Length does not matter. */
  readonly direction: ArrayLike<number>;
  /** As in lookAt. Defaults to world +Y. */
  readonly up?: ArrayLike<number>;
  /** [left, bottom, right, top] in worldToScreenPoint coordinates, from -1 to 1 with Y up. */
  readonly visible: ArrayLike<number>;
  /** Inset on each edge in the same coordinates. Defaults to zero. */
  readonly padding?: number;
  /** Minimum eye-to-target distance in world units. */
  readonly minDistance?: number;
  /** Maximum eye-to-target distance in world units. */
  readonly maxDistance?: number;
}

/** One landmark or corner outside the usable rectangle or depth range of the proposed shot. */
export interface CameraClip3D {
  readonly kind: 'corner' | 'point';
  /** Input point index or box corner. Bits 1, 2 and 4 select the high X, Y and Z respectively. */
  readonly index: number;
  readonly edges: readonly ('left' | 'bottom' | 'right' | 'top' | 'near' | 'far' | 'behind' | 'empty')[];
}

/** Proposed world pose. When it cannot fit, the pose and clipped points explain the limiting shot. */
export interface CameraFit3D {
  readonly fits: boolean;
  readonly position: Triple;
  readonly target: Triple;
  readonly distance: number;
  readonly clipped: readonly CameraClip3D[];
  /** Width and height limits occur with fixed orthographic magnification. */
  readonly reasons: readonly ('empty' | 'maxDistance' | 'far' | 'width' | 'height')[];
}

function invalid(detail: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', 'fitCamera3D: ' + detail);
}

// Equalities at an exact fit (for example tan(45°) against a hard distance cap) can differ by a few ulps.
function exceeds(a: number, b: number): boolean {
  return a > b + 1e-12 * Math.max(1, Math.abs(b));
}

function check(values: ArrayLike<number>, size: number, name: string): void {
  if (values?.length !== size) invalid(name);
  for (let i = 0; i < size; i++) requireFinite3D(values[i], name);
}

/**
 * Solve a fixed-direction shot without changing the camera. The target lies in the plane through the box
 * centre perpendicular to the view. Use setPosition(...position).lookAt(...target, up) on an unparented
 * camera if the result suits the scene. No obstruction, motion or screen layout is inferred.
 *
 * Uses the camera's perspective or orthographic parameters and zoom. Custom projections are unsupported.
 * Allow a little padding for the float precision of the camera matrices, especially far from the origin.
 */
export function fitCamera3D(camera: Camera3D, options: CameraFitOptions3D): CameraFit3D {
  const { bounds, points = [], visible, direction, up = [0, 1, 0] } = options;
  check(bounds, 6, 'bounds');
  check(visible, 4, 'visible');
  check(direction, 3, 'direction');
  check(up, 3, 'up');
  if (box3IsEmpty(bounds)) invalid('bounds');
  if (!Array.isArray(points)) invalid('points');
  if (Math.hypot(direction[0]!, direction[1]!, direction[2]!) === 0) invalid('direction');
  if (Math.hypot(up[0]!, up[1]!, up[2]!) === 0) invalid('up');
  if (
    visible[0]! < -1 ||
    visible[1]! < -1 ||
    visible[2]! > 1 ||
    visible[3]! > 1 ||
    visible[0]! > visible[2]! ||
    visible[1]! > visible[3]!
  )
    invalid('visible');
  const padding = requireFinite3D(options.padding ?? 0, 'padding');
  const minimum = requireFinite3D(options.minDistance ?? 0, 'minDistance');
  const maximum = options.maxDistance === undefined ? Infinity : requirePositive3D(options.maxDistance, 'maxDistance');
  if (padding < 0 || minimum < 0 || maximum < minimum) invalid('padding or distance range');
  const left = visible[0]! + padding,
    right = visible[2]! - padding;
  const bottom = visible[1]! + padding,
    top = visible[3]! - padding;
  const empty = left >= right || bottom >= top;

  if (camera.customProjection) invalid('custom projection');
  const perspective = camera.projectionKind === 'perspective';
  const near = requireFinite3D(camera.near, 'camera.near');
  const far = requireFinite3D(camera.far, 'camera.far');
  if (near >= far || (perspective && near <= 0)) invalid('camera depth range');
  const zoom = requirePositive3D(camera.zoom, 'camera.zoom');
  if (perspective && camera.fov >= 180) invalid('camera.fov');
  const ky = perspective
    ? Math.tan((requirePositive3D(camera.fov, 'camera.fov') * Math.PI) / 360) / zoom
    : requirePositive3D(camera.orthographicHeight, 'camera.orthographicHeight') / (2 * zoom);
  const kx = ky * requirePositive3D(camera.aspect, 'camera.aspect');

  // Coordinates on the same right, up and back axes as lookAt, relative to the box centre.
  const basis = mat4LookAt(new Float64Array(16), [0, 0, 0], direction, up);
  const centre = [0, 1, 2].map(i => (bounds[i]! + bounds[i + 3]!) / 2);
  let minZ = Infinity,
    maxZ = -Infinity;
  let lowX = -Infinity,
    highX = Infinity,
    lowY = -Infinity,
    highY = Infinity;
  const samples: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < points.length + 8; i++) {
    const p: ArrayLike<number> =
      i < 8 ? [bounds[i & 1 ? 3 : 0]!, bounds[i & 2 ? 4 : 1]!, bounds[i & 4 ? 5 : 2]!] : points[i - 8]!;
    if (i >= 8) check(p, 3, 'point');
    const dx = p[0]! - centre[0]!,
      dy = p[1]! - centre[1]!,
      dz = p[2]! - centre[2]!;
    const x = dx * basis[0]! + dy * basis[1]! + dz * basis[2]!;
    const y = dx * basis[4]! + dy * basis[5]! + dz * basis[6]!;
    const z = -(dx * basis[8]! + dy * basis[9]! + dz * basis[10]!);
    samples.push({ x, y, z });
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
    // At distance d the horizontal shift must lie in [x - right*kx*(d+z), x - left*kx*(d+z)].
    // The d terms are common to every point. Intersect all limits in one pass; the same holds for Y.
    const scale = perspective ? z : 1;
    lowX = Math.max(lowX, x - right * kx * scale);
    highX = Math.min(highX, x - left * kx * scale);
    lowY = Math.max(lowY, y - top * ky * scale);
    highY = Math.min(highY, y - bottom * ky * scale);
  }

  const reasons: CameraFit3D['reasons'][number][] = [];
  let required = near - minZ;
  if (empty) reasons.push('empty');
  else if (perspective) {
    required = Math.max(required, (lowX - highX) / (kx * (right - left)), (lowY - highY) / (ky * (top - bottom)));
  } else {
    if (exceeds(lowX, highX)) reasons.push('width');
    if (exceeds(lowY, highY)) reasons.push('height');
  }
  const limit = far - maxZ;
  if (exceeds(required, maximum)) reasons.push('maxDistance');
  if (exceeds(Math.max(minimum, required), limit) || limit <= 0) reasons.push('far');
  // Spend a little free depth on roundoff at the edge, never exceeding either hard limit.
  const desired = required > 0 ? required * (1 + 1e-5) : 1;
  const distance = Math.max(minimum, Math.min(desired, maximum, limit > 0 ? limit : Infinity));
  const shiftX = empty ? 0 : (lowX + highX - (perspective ? (left + right) * kx * distance : 0)) / 2;
  const shiftY = empty ? 0 : (lowY + highY - (perspective ? (bottom + top) * ky * distance : 0)) / 2;
  const coord = (axis: number) => centre[axis]! + basis[axis]! * shiftX + basis[4 + axis]! * shiftY;
  const target: Triple = [coord(0), coord(1), coord(2)];
  const position: Triple = [
    target[0] + basis[8]! * distance,
    target[1] + basis[9]! * distance,
    target[2] + basis[10]! * distance
  ];
  check(position, 3, 'shot out of range');

  const clipped: CameraClip3D[] = [];
  for (const [i, { x, y, z }] of samples.entries()) {
    const depth = distance + z;
    const edges: CameraClip3D['edges'][number][] = [];
    if (exceeds(near, depth)) edges.push('near');
    if (exceeds(depth, far)) edges.push('far');
    if (empty) edges.push('empty');
    else if (perspective && depth <= 0) edges.push('behind');
    else {
      const scale = perspective ? depth : 1;
      const sx = (x - shiftX) / (kx * scale);
      const sy = (y - shiftY) / (ky * scale);
      if (exceeds(left, sx)) edges.push('left');
      if (exceeds(sx, right)) edges.push('right');
      if (exceeds(bottom, sy)) edges.push('bottom');
      if (exceeds(sy, top)) edges.push('top');
    }
    if (edges.length) clipped.push({ kind: i < 8 ? 'corner' : 'point', index: i < 8 ? i : i - 8, edges });
  }
  return { fits: reasons.length === 0 && clipped.length === 0, position, target, distance, clipped, reasons };
}
