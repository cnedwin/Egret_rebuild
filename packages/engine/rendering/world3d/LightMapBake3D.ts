// SPDX-License-Identifier: Apache-2.0
// CPU diffuse light for static surfaces. The same acceleration structure and reflectances serve probes and maps.
import { bakeDraws3D, gatherBakeGeometry3D, type BakeGeometry3D, type BakeSceneOptions3D } from './BakeGeometry3D.js';
import { BakeTask3D } from './BakeTask3D.js';
import { BatchedMesh3D } from './Batch3D.js';
import { World3DError, requireCount3D, requirePositive3D } from './core3D.js';
import { hash3D } from './cutsceneCurves3D.js';
import { floatToHalf3D } from './EnvironmentMap3D.js';
import type { ProbeSun3D } from './LightProbes3D.js';
import { isMass3D } from './massSource3D.js';
import { mat4Determinant, vec3TransformMat4 } from './math3D.js';
import { InstancedMesh3D, Mesh3D } from './Mesh3D.js';
import { Object3D } from './Object3D.js';
import { Texture3D } from './Texture3D.js';

/** Static triangle receiver. Scene filters and albedo overrides apply to the traced geometry. */
export interface LightMapBakeOptions3D extends BakeSceneOptions3D {
  /** Square texture edge, 1 to 2048. Default 256. */
  readonly size?: number;
  /** UV set, default 1. Use 0 only for a non-overlapping primary layout. */
  readonly channel?: 0 | 1;
  /** Empty texels filled beyond a chart, 0 to 32. Reserve this much space on each side. Default 2. */
  readonly padding?: number;
  /** Cosine-weighted rays per covered texel, 1 to 1024. Default 32. */
  readonly rays?: number;
  /** Unsigned 32-bit seed. Default 1. */
  readonly seed?: number;
  /** Maximum length of each ray in metres. Default 40. */
  readonly reach?: number;
  /** Uniform linear RGB radiance. Defaults to white. Leave this light out of the runtime ambient term. */
  readonly sky?: ArrayLike<number>;
  /** Distant light reflected by other surfaces only. The receiver still needs its live direct light. */
  readonly sun?: ProbeSun3D;
  /** Zero for visible sky alone or one (default) for diffuse colour transfer as well. */
  readonly bounces?: 0 | 1;
}

/** A linear RGBA16F light map, ready to assign to a lit material and owned by the caller. */
export interface LightMapBakeResult3D {
  /** Assign to material.lightMap, call material.touch() and dispose the texture when no longer needed. */
  readonly texture: Texture3D;
  /** UV-covered centres, before padding. */
  readonly coveredTexels: number;
  /** Additional texels filled from the edges. */
  readonly paddedTexels: number;
  /** Scene triangles in the ray acceleration structure. */
  readonly triangleCount: number;
  /** Actual primary, secondary and sun visibility rays traced. */
  readonly rayCount: number;
}

type Triple = [number, number, number];
const invalid = (what: string) => new World3DError('WORLD3D_INPUT_INVALID', 'light map ' + what);
const budget = (what: string) => new World3DError('WORLD3D_BUDGET', 'light map ' + what);

function triple(value: ArrayLike<number>, color: boolean): Triple {
  if (!value || value.length !== 3) throw invalid('expected three numbers');
  const out: Triple = [value[0]!, value[1]!, value[2]!];
  if (!out.every(x => Number.isFinite(x) && (!color || (x >= 0 && x <= 65504)))) throw invalid('light components');
  if (!color) {
    const length = Math.hypot(...out);
    if (!length || !Number.isFinite(length)) throw invalid('sun direction');
    for (let i = 0; i < 3; i++) out[i]! /= length;
  }
  return out;
}

interface Corner {
  u: number;
  v: number;
  p: Triple;
}
interface Face {
  corners: [Corner, Corner, Corner];
  normal: Triple;
  area: number;
  left: number;
  right: number;
  low: number;
  high: number;
}

function edge(a: Corner, b: Corner, u: number, v: number): number {
  return (b.u - a.u) * (v - a.v) - (b.v - a.v) * (u - a.u);
}

// Separating axes for two CCW triangles. Equal edges may touch. Centre-only coverage tests
// would miss overlaps smaller than a texel, including two charts sharing a narrow sliver.
function separated(a: Face, b: Face): boolean {
  for (let i = 0; i < 3; i++) {
    const p = a.corners[i]!,
      q = a.corners[(i + 1) % 3]!;
    if (b.corners.every(r => edge(p, q, r.u, r.v) <= 0)) return true;
  }
  return false;
}

function checkLayout(faces: Face[]): void {
  const active: Face[] = [];
  let work = 0;
  for (const face of faces.slice().sort((a, b) => a.left - b.left)) {
    let kept = 0;
    for (const previous of active) {
      if (++work > 32_000_000) throw budget('UV comparisons: split the receiver');
      if (previous.right <= face.left) continue;
      active[kept++] = previous;
      if (previous.high <= face.low || previous.low >= face.high) continue;
      if (!separated(previous, face) && !separated(face, previous)) throw invalid('overlapping UV triangles');
    }
    active.length = kept;
    active.push(face);
  }
}

function receiver(mesh: Mesh3D, channel: 0 | 1, box: number[], reach: number): Face[] {
  if (
    !(mesh instanceof Mesh3D) ||
    mesh instanceof InstancedMesh3D ||
    mesh instanceof BatchedMesh3D ||
    isMass3D(mesh) ||
    mesh.skeleton ||
    mesh.geometry.morphTargets.length ||
    mesh.geometry.topology !== 'triangles'
  )
    throw invalid('receiver must be a single static triangle mesh');
  const geometry = mesh.geometry;
  if (geometry.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'light map geometry');
  if (geometry.getAttribute('joints') || geometry.getAttribute('weights')) throw invalid('skinned receiver');
  const count = geometry.drawCount;
  const uv = geometry.getAttribute(channel ? 'uv1' : 'uv'),
    position = geometry.getAttribute('position');
  if (
    !uv ||
    uv.itemSize !== 2 ||
    uv.normalized ||
    !(uv.data instanceof Float32Array) ||
    !count ||
    !position ||
    position.itemSize !== 3 ||
    position.normalized ||
    !(position.data instanceof Float32Array)
  )
    throw invalid('receiver needs float positions and two-component ' + (channel ? 'uv1' : 'uv'));
  const draws = bakeDraws3D(geometry, mesh.material);
  if (!draws.length) throw invalid('no receiver triangles');
  if (draws.reduce((sum, draw) => sum + (draw.end - draw.start), 0) > 3 * 131072)
    throw budget('more than 131072 receiver triangles');
  mesh.updateWorldMatrix();
  const world = mesh.matrixWorld,
    det = mat4Determinant(world);
  if (!det || !Number.isFinite(det)) throw invalid('singular receiver transform');
  const index = geometry.index?.data;
  function vertex(corner: number): Corner {
    const i = index ? index[corner]! : corner;
    const u = uv!.data[2 * i]!,
      v = uv!.data[2 * i + 1]!;
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) throw invalid('UV outside [0,1]');
    const p: Triple = [position!.data[i * 3]!, position!.data[i * 3 + 1]!, position!.data[i * 3 + 2]!];
    vec3TransformMat4(p, p, world);
    for (let k = 0; k < 3; k++) {
      // A secondary hit may itself be up to reach away from the first point.
      box[k] = Math.min(box[k]!, p[k]! - 2 * reach);
      box[k + 3] = Math.max(box[k + 3]!, p[k]! + 2 * reach);
    }
    return { u, v, p };
  }
  const back = draws[0]!.material.side === 'back';
  const faces: Face[] = [];
  for (const { start, end, material } of draws) {
    if (material.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'light map material');
    if (material.billboard || material.screenSpace) throw invalid('view-dependent receiver');
    if ((material.side === 'back') !== back) throw invalid('mixed receiver sides');
    for (let i = start; i < end; i += 3) appendFace(i);
  }
  function appendFace(i: number): void {
    const a = vertex(i),
      b = vertex(i + 1),
      c = vertex(i + 2);
    const signed = edge(a, b, c.u, c.v);
    if (Math.abs(signed) <= 1e-14) throw invalid('degenerate UV triangle ' + i / 3);
    const x = b.p[0] - a.p[0],
      y = b.p[1] - a.p[1],
      z = b.p[2] - a.p[2];
    const r = c.p[0] - a.p[0],
      s = c.p[1] - a.p[1],
      t = c.p[2] - a.p[2];
    const nx = y * t - z * s,
      ny = z * r - x * t,
      nz = x * s - y * r;
    const length = Math.hypot(nx, ny, nz);
    if (!length || !Number.isFinite(length)) throw invalid('degenerate surface triangle ' + i / 3);
    // Mirroring a transform or a UV island must not move the receiving hemisphere inside the mesh.
    const scale = (det < 0 !== back ? -1 : 1) / length;
    faces.push({
      corners: signed > 0 ? [a, b, c] : [a, c, b],
      normal: [nx * scale, ny * scale, nz * scale],
      area: Math.abs(signed),
      left: Math.min(a.u, b.u, c.u),
      right: Math.max(a.u, b.u, c.u),
      low: Math.min(a.v, b.v, c.v),
      high: Math.max(a.v, b.v, c.v)
    });
  }
  checkLayout(faces);
  return faces;
}

// Cosine density cancels the Lambertian cosine / pi term. One unobstructed white sky therefore
// gives exactly one, independent of sample count. Use a local frame stable at both poles.
function cosine(out: Triple, nx: number, ny: number, nz: number, area: number, turn: number): void {
  const ax = Math.abs(ny) < 0.9 ? nz : 0,
    ay = Math.abs(ny) < 0.9 ? 0 : -nz;
  const az = Math.abs(ny) < 0.9 ? -nx : ny,
    inv = 1 / Math.hypot(ax, ay, az);
  const theta = 2 * Math.PI * turn,
    a = Math.sqrt(area) * Math.cos(theta) * inv;
  const b = Math.sqrt(area) * Math.sin(theta) * inv,
    c = Math.sqrt(1 - area);
  out[0] = a * ax + b * (ny * az - nz * ay) + c * nx;
  out[1] = a * ay + b * (nz * ax - nx * az) + c * ny;
  out[2] = a * az + b * (nx * ay - ny * ax) + c * nz;
}

function sampler(
  scene: BakeGeometry3D,
  seed: number,
  rays: number,
  reach: number,
  bounce: number,
  sky: Triple,
  sun: Triple | undefined,
  color: Triple | undefined
) {
  const hasSky = sky.some(c => c > 0);
  const hit = { distance: 0, triangle: -1, back: false };
  const normal = new Float64Array(3),
    d: Triple = [0, 0, 0],
    rgb: Triple = [0, 0, 0];
  let rayCount = 0;
  function sample(data: Uint16Array, pixel: number, x: number, y: number, z: number, n: Triple): void {
    const turn = hash3D(pixel, seed, 0);
    const bias = Math.max(2e-5, 2e-7 * Math.max(Math.abs(x), Math.abs(y), Math.abs(z)));
    x += n[0] * bias;
    y += n[1] * bias;
    z += n[2] * bias;
    rgb.fill(0);
    for (let i = 0; i < rays; i++) {
      cosine(d, n[0], n[1], n[2], (i + 0.5) / rays, turn + i * 0.61803398875);
      rayCount++;
      if (!scene.trace(hit, x, y, z, d[0], d[1], d[2], reach, !bounce)) {
        for (let k = 0; k < 3; k++) rgb[k]! += sky[k]!;
        continue;
      }
      if (!bounce || hit.back) continue;
      const triangle = hit.triangle;
      scene.normal(normal, triangle);
      const sign = normal[0]! * d[0] + normal[1]! * d[1] + normal[2]! * d[2] > 0 ? -1 : 1;
      const nx = normal[0]! * sign,
        ny = normal[1]! * sign,
        nz = normal[2]! * sign;
      const px = x + d[0] * hit.distance + nx * bias,
        py = y + d[1] * hit.distance + ny * bias;
      const pz = z + d[2] * hit.distance + nz * bias;
      let open = false;
      if (hasSky) {
        cosine(d, nx, ny, nz, hash3D(pixel, seed, 2 * i + 1), hash3D(pixel, seed, 2 * i + 2));
        rayCount++;
        open = !scene.trace(hit, px, py, pz, d[0], d[1], d[2], reach, true);
      }
      let direct = 0;
      if (sun) {
        const facing = nx * sun[0] + ny * sun[1] + nz * sun[2];
        if (facing > 0) {
          rayCount++;
          if (!scene.trace(hit, px, py, pz, sun[0], sun[1], sun[2], reach, true)) direct = facing;
        }
      }
      for (let k = 0; k < 3; k++)
        rgb[k]! += scene.albedo(triangle, k) * ((open ? sky[k]! : 0) + direct * (color?.[k] ?? 0));
    }
    for (let k = 0; k < 3; k++) data[pixel * 4 + k] = floatToHalf3D(rgb[k]! / rays);
    data[pixel * 4 + 3] = floatToHalf3D(1);
  }
  return { sample, count: () => rayCount };
}

// Fill one ring at a time. The first writer wins an equal-distance tie and never replaces a covered texel.
function dilate(data: Uint16Array, size: number, padding: number): number {
  if (!padding) return 0;
  const queue = new Uint32Array(size * size);
  let end = 0,
    start = 0;
  for (let i = 0; i < queue.length; i++) if (data[i * 4 + 3]) queue[end++] = i;
  const covered = end;
  for (let step = 0; step < padding && start < end; step++) {
    const stop = end;
    while (start < stop) {
      const from = queue[start++]!,
        x = from % size,
        y = Math.floor(from / size);
      for (let j = Math.max(y - 1, 0); j <= Math.min(y + 1, size - 1); j++) {
        for (let i = Math.max(x - 1, 0); i <= Math.min(x + 1, size - 1); i++) {
          const to = j * size + i;
          if (data[to * 4 + 3]) continue;
          data.copyWithin(to * 4, from * 4, from * 4 + 4);
          queue[end++] = to;
        }
      }
    }
  }
  return end - covered;
}

/**
 * Bake visible sky and diffuse interreflection on the triangle fronts of one static mesh. Synchronous CPU work
 * for authoring or loading. Uses geometric normals. The receiver's material and scene lights are not changed.
 * The supplied sun contributes only after a bounce. Do not add the baked sky a second time at runtime.
 */
export function bakeLightMap3D(
  mesh: Mesh3D,
  root: Object3D,
  options: LightMapBakeOptions3D = {}
): LightMapBakeResult3D {
  if (!(root instanceof Object3D) || !options || typeof options !== 'object' || Array.isArray(options))
    throw invalid('root and options');
  const {
    channel = 1,
    rays = 32,
    size = 256,
    padding = 2,
    reach = 40,
    seed = 1,
    bounces = 1,
    sky: ambient = [1, 1, 1],
    sun: source,
    filter,
    albedo,
    layerMask
  } = options;
  if (channel !== 0 && channel !== 1) throw invalid('channel');
  if (bounces !== 0 && bounces !== 1) throw invalid('bounces');
  if (filter !== undefined && typeof filter !== 'function') throw invalid('filter');
  if (albedo !== undefined && typeof albedo !== 'function') throw invalid('albedo');
  if (layerMask !== undefined && (!Number.isInteger(layerMask) || layerMask < -0x80000000 || layerMask > 0xffffffff))
    throw invalid('layer mask');
  if (!requireCount3D(size, 'light map size', 2048) || !requireCount3D(rays, 'light map rays', 1024))
    throw invalid('positive size and ray count');
  requireCount3D(padding, 'light map padding', 32);
  requirePositive3D(reach, 'light map reach');
  requireCount3D(seed, 'light map seed', 0xffffffff);
  const sky = triple(ambient, true);
  if (source !== undefined && (!source || typeof source !== 'object')) throw invalid('sun');
  const sun = source && triple(source.direction, false),
    color = source && triple(source.color, true);
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const faces = receiver(mesh, channel, box, reach);
  const scene = new BakeTask3D(gatherBakeGeometry3D(root, box, options), { done: 0, total: 1 }).finish();
  const tracer = sampler(scene, seed, rays, reach, bounces, sky, sun, color);
  const data = new Uint16Array(size * size * 4);
  let coveredTexels = 0,
    checks = 0;
  for (const face of faces) {
    const [a, b, c] = face.corners;
    const start = Math.ceil(face.left * size - 0.5),
      end = Math.floor(face.right * size - 0.5);
    const low = Math.ceil(face.low * size - 0.5),
      high = Math.floor(face.high * size - 0.5);
    checks += (end - start + 1) * (high - low + 1);
    if (checks > 64_000_000) throw budget('texel comparisons: split the receiver');
    for (let j = low; j <= high; j++) {
      const v = (j + 0.5) / size;
      for (let i = start; i <= end; i++) {
        const pixel = j * size + i,
          u = (i + 0.5) / size;
        if (data[pixel * 4 + 3]) continue;
        const l = edge(b, c, u, v) / face.area,
          m = edge(c, a, u, v) / face.area;
        const r = edge(a, b, u, v) / face.area;
        if (Math.min(l, m, r) < -1e-10) continue;
        coveredTexels++;
        tracer.sample(
          data,
          pixel,
          a.p[0] * l + b.p[0] * m + c.p[0] * r,
          a.p[1] * l + b.p[1] * m + c.p[1] * r,
          a.p[2] * l + b.p[2] * m + c.p[2] * r,
          face.normal
        );
      }
    }
  }
  if (!coveredTexels) throw invalid('no texel centres covered');
  const paddedTexels = dilate(data, size, padding);
  const texture = new Texture3D(
    { width: size, height: size, data },
    {
      channel,
      colorSpace: 'linear',
      mipmaps: false,
      wrapS: 'clamp',
      wrapT: 'clamp',
      flipY: false
    }
  );
  return { texture, coveredTexels, paddedTexels, triangleCount: scene.triangleCount, rayCount: tracer.count() };
}
