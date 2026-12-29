// SPDX-License-Identifier: Apache-2.0
// How finely a draw shows its textures: how many pixels of the output one unit of its texture coordinates spans where
// the draw comes nearest to the camera. The level a texture needs follows from it.
import { SkinnedInstancedMesh3D } from './AnimationTexture3D.js';
import type { Camera3D } from './Camera3D.js';
import type { Geometry3D } from './Geometry3D.js';
import { GpuParticles3D } from './GpuParticles3D.js';
import { InstancedMesh3D } from './Mesh3D.js';
import type { RenderItem3D } from './RenderList3D.js';

/** Triangles measured for one geometry, spread over all of it. */
const TRIANGLES = 1024;
/** Instances measured in one frame; a mesh of more is gone through over several frames. */
const INSTANCES = 1024;

interface Density {
  uv: ArrayLike<number> | undefined;
  index: ArrayLike<number> | undefined;
  layout: number;
  /** Units of texture coordinates per unit of length on the surface. */
  value: number;
}
interface Sweep {
  next: number;
  /** The best of the pass under way and of the last whole pass. */
  running: number;
  last: number;
}
const densities = [new WeakMap<Geometry3D, Density>(), new WeakMap<Geometry3D, Density>()] as const;
const sweeps = new WeakMap<InstancedMesh3D, Sweep>();

/** Units of texture coordinates per unit of length, over a sample of the geometry's triangles. */
export function uvDensity3D(geometry: Geometry3D, channel: 0 | 1): number {
  const uv = geometry.getAttribute(channel === 1 ? 'uv1' : 'uv') ?? geometry.getAttribute('uv'),
    index = geometry.index?.data,
    known = densities[channel].get(geometry);
  if (known && known.uv === uv?.data && known.index === index && known.layout === geometry.layoutVersion)
    return known.value;
  const value = measure(geometry, channel);
  densities[channel].set(geometry, { uv: uv?.data, index, layout: geometry.layoutVersion, value });
  return value;
}
function measure(geometry: Geometry3D, channel: 0 | 1): number {
  const uv = geometry.getAttribute(channel === 1 ? 'uv1' : 'uv') ?? geometry.getAttribute('uv'),
    position = geometry.getAttribute('position');
  // Without coordinates every point reads one texel.
  if (!uv || !position) return 0;
  const p = position.data,
    ps = position.itemSize,
    t = uv.data,
    ts = uv.itemSize,
    index = geometry.index?.data;
  if (geometry.topology === 'triangles') {
    const count = index ? index.length : position.count,
      total = Math.floor(count / 3),
      step = Math.max(1, Math.floor(total / TRIANGLES)),
      unit = uv.normalized
        ? 1 / (t instanceof Uint8Array ? 255 : t instanceof Int8Array ? 127 : t instanceof Int16Array ? 32767 : 65535)
        : 1;
    let surface = 0,
      covered = 0;
    for (let i = 0; i < total; i += step) {
      const at = i * 3,
        a = index ? index[at]! : at,
        b = index ? index[at + 1]! : at + 1,
        c = index ? index[at + 2]! : at + 2;
      const ax = p[a * ps]!,
        ay = p[a * ps + 1]!,
        az = ps > 2 ? p[a * ps + 2]! : 0,
        ux = p[b * ps]! - ax,
        uy = p[b * ps + 1]! - ay,
        uz = (ps > 2 ? p[b * ps + 2]! : 0) - az,
        vx = p[c * ps]! - ax,
        vy = p[c * ps + 1]! - ay,
        vz = (ps > 2 ? p[c * ps + 2]! : 0) - az;
      surface += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      const s = t[a * ts]!,
        r = t[a * ts + 1]!;
      covered += Math.abs((t[b * ts]! - s) * (t[c * ts + 1]! - r) - (t[b * ts + 1]! - r) * (t[c * ts]! - s));
    }
    if (surface > 0) return Math.sqrt(covered / surface) * unit;
  }
  // Points, lines and flat triangles: one picture over the whole shape.
  const radius = geometry.boundingSphere[3]!;
  return radius > 0 ? 1 / (2 * radius) : 0;
}

function median(a: number, b: number, c: number): number {
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
}

const place = new Float64Array(12);
/** Writes the upper three rows of `a * b`, matrices of sixteen floats in columns, to `place`. */
function compose(a: ArrayLike<number>, b: ArrayLike<number>, at: number): void {
  for (let column = 0; column < 4; column++) {
    const x = b[at + column * 4]!,
      y = b[at + column * 4 + 1]!,
      z = b[at + column * 4 + 2]!,
      w = b[at + column * 4 + 3]!;
    for (let row = 0; row < 3; row++)
      place[column * 3 + row] = a[row]! * x + a[4 + row]! * y + a[8 + row]! * z + a[12 + row]! * w;
  }
}

/** The view that textures are measured for. */
export class TextureView3D {
  readonly #eye = new Float64Array(3);
  #pixels = 0;
  #near = 0;
  #flat = false;
  /** Take the camera of the draws measured next, whose picture is `height` pixels tall. */
  set(camera: Camera3D, height: number): void {
    const world = camera.matrixWorld;
    this.#eye[0] = world[12]!;
    this.#eye[1] = world[13]!;
    this.#eye[2] = world[14]!;
    this.#near = Math.max(camera.near, 1e-6);
    this.#flat = camera.projectionKind === 'orthographic';
    this.#pixels = Math.abs(camera.projectionMatrix[5]!) * height * 0.5;
  }

  /**
   * Pixels that one unit of the texture coordinates spans where `item` is nearest; Infinity when that is not known,
   * 0 when the draw reads one texel.
   */
  pixelsPerUv(item: RenderItem3D, channel: 0 | 1): number {
    const { mesh, geometry, material } = item;
    if (material.screenSpace || mesh instanceof GpuParticles3D) return Infinity;
    const density = uvDensity3D(geometry, channel);
    if (!(density > 0)) return 0;
    if (mesh.skeleton) {
      const sphere = mesh.worldBoundingSphere,
        bone = mesh.skeleton.boneMatrices,
        away = Math.max(
          Math.hypot(sphere[0]! - this.#eye[0]!, sphere[1]! - this.#eye[1]!, sphere[2]! - this.#eye[2]!) - sphere[3]!,
          this.#near
        ),
        // A pose that has not been worked out holds zeros.
        scale = Math.hypot(bone[0]!, bone[1]!, bone[2]!) || 1;
      return (this.#pixels * scale) / (density * (this.#flat ? 1 : away));
    }
    if (!(mesh instanceof InstancedMesh3D)) {
      const world = mesh.matrixWorld;
      for (let column = 0; column < 4; column++)
        for (let row = 0; row < 3; row++) place[column * 3 + row] = world[column * 4 + row]!;
      return this.#nearest(geometry) / density;
    }
    const count = mesh instanceof SkinnedInstancedMesh3D ? mesh.total : mesh.count;
    let sweep = sweeps.get(mesh);
    if (!sweep) sweeps.set(mesh, (sweep = { next: 0, running: 0, last: 0 }));
    if (sweep.next >= count) sweep.next = 0;
    const end = Math.min(count, sweep.next + INSTANCES);
    for (let i = sweep.next; i < end; i++) {
      compose(mesh.matrixWorld, mesh.instanceMatrices, i * 16);
      sweep.running = Math.max(sweep.running, this.#nearest(geometry));
    }
    const best = Math.max(sweep.running, sweep.last);
    if (end >= count) {
      sweep.last = sweep.running;
      sweep.running = 0;
      sweep.next = 0;
      return (count <= INSTANCES ? sweep.last : best) / density;
    }
    sweep.next = end;
    return best / density;
  }

  /** Pixels that one unit of the geometry's own length spans at the nearest point of its box, placed by `place`. */
  #nearest(geometry: Geometry3D): number {
    const m = place,
      box = geometry.boundingBox;
    const scale = median(
      Math.hypot(m[0]!, m[1]!, m[2]!),
      Math.hypot(m[3]!, m[4]!, m[5]!),
      Math.hypot(m[6]!, m[7]!, m[8]!)
    );
    if (this.#flat) return this.#pixels * scale;
    const dx = this.#eye[0]! - m[9]!,
      dy = this.#eye[1]! - m[10]!,
      dz = this.#eye[2]! - m[11]!;
    // Rows of the inverse, before the division by the determinant.
    const ax = m[4]! * m[8]! - m[5]! * m[7]!,
      ay = m[5]! * m[6]! - m[3]! * m[8]!,
      az = m[3]! * m[7]! - m[4]! * m[6]!,
      det = m[0]! * ax + m[1]! * ay + m[2]! * az;
    let away: number;
    if (Math.abs(det) > 1e-30) {
      const x = (ax * dx + ay * dy + az * dz) / det,
        y =
          ((m[2]! * m[7]! - m[1]! * m[8]!) * dx +
            (m[0]! * m[8]! - m[2]! * m[6]!) * dy +
            (m[1]! * m[6]! - m[0]! * m[7]!) * dz) /
          det,
        z =
          ((m[1]! * m[5]! - m[2]! * m[4]!) * dx +
            (m[2]! * m[3]! - m[0]! * m[5]!) * dy +
            (m[0]! * m[4]! - m[1]! * m[3]!) * dz) /
          det;
      const ox = x - Math.min(Math.max(x, box[0]!), box[3]!),
        oy = y - Math.min(Math.max(y, box[1]!), box[4]!),
        oz = z - Math.min(Math.max(z, box[2]!), box[5]!);
      away = Math.hypot(
        m[0]! * ox + m[3]! * oy + m[6]! * oz,
        m[1]! * ox + m[4]! * oy + m[7]! * oz,
        m[2]! * ox + m[5]! * oy + m[8]! * oz
      );
    } else {
      // Squashed flat along an axis: from the middle, less the reach of the box.
      const sphere = geometry.boundingSphere,
        reach = Math.max(
          Math.hypot(m[0]!, m[1]!, m[2]!),
          Math.hypot(m[3]!, m[4]!, m[5]!),
          Math.hypot(m[6]!, m[7]!, m[8]!)
        );
      away =
        Math.hypot(
          m[0]! * sphere[0]! + m[3]! * sphere[1]! + m[6]! * sphere[2]! - dx,
          m[1]! * sphere[0]! + m[4]! * sphere[1]! + m[7]! * sphere[2]! - dy,
          m[2]! * sphere[0]! + m[5]! * sphere[1]! + m[8]! * sphere[2]! - dz
        ) -
        sphere[3]! * reach;
    }
    return (this.#pixels * scale) / Math.max(away, this.#near);
  }
}
