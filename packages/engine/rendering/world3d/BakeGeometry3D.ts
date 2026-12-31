// SPDX-License-Identifier: Apache-2.0
// The still triangles of a scene in one place, with the colour each sends light back in, and rays through them: what
// light probes are baked against. Built and traced on the CPU, a small piece at a time.
import { SkinnedInstancedMesh3D } from './AnimationTexture3D.js';
import { BatchedMesh3D } from './Batch3D.js';
import { Camera3D } from './Camera3D.js';
import { World3DError } from './core3D.js';
import type { Geometry3D } from './Geometry3D.js';
import { Lod3D, terrainLodHooks3D } from './helpers3D.js';
import { massRowPlace3D } from './massCull3D.js';
import { isMass3D, massSource3D } from './massSource3D.js';
import type { Material3D } from './Material3D.js';
import { mat4Determinant, mat4Multiply, srgbToLinear } from './math3D.js';
import { InstancedMesh3D, Mesh3D, activeInstances3D } from './Mesh3D.js';
import type { Object3D } from './Object3D.js';
import { isTexturePixels3D, type Texture3D } from './Texture3D.js';

/** The most triangles one bake looks at. */
export const BAKE3D_LIMITS = Object.freeze({ maxTriangles: 4194304 } as const);
/** A surface sends back no more than this share of the light, as nothing real is whiter. */
const WHITEST = 0.95;
const LEAF = 4,
  BINS = 12,
  /** Triangles handled between two pauses. */
  PIECE = 2048;

/** Which of a scene's meshes stop and return light in a bake. */
export interface BakeSceneOptions3D {
  /** Only meshes on these layers. */
  readonly layerMask?: number;
  /**
   * Return false to leave a mesh out: doors, furniture that moves, thin leaves, and props smaller than the distance
   * between probes, on which a probe that falls inside one draws an edge. Skinned and see-through meshes are
   * always left out. Of a `Lod3D` or a terrain the finest level alone counts, and of `MassInstances3D` the coarsest
   * model, at each of its instances.
   */
  readonly filter?: (mesh: Mesh3D) => boolean;
  /**
   * The linear colour a material sends light back in, for what the engine cannot tell by itself, such as a picture the
   * browser decoded or a custom shader. Return undefined to use the material's own colour.
   */
  readonly albedo?: (material: Material3D) => ArrayLike<number> | undefined;
}

const averages = new WeakMap<Texture3D, { version: number; color: readonly [number, number, number] }>();
/** The mean linear colour of a texture whose pixels the engine holds; white for any other. */
function averageColor(texture: Texture3D): readonly [number, number, number] {
  const known = averages.get(texture);
  if (known && known.version === texture.version) return known.color;
  const source = texture.source,
    sum: [number, number, number] = [0, 0, 0];
  if (!isTexturePixels3D(source)) return [1, 1, 1];
  const texels = source.width * source.height,
    // An odd stride keeps the samples from falling into the columns of a regular pattern.
    stride = Math.max(Math.floor(texels / 4096), 1) | 1;
  let count = 0;
  for (let i = 0; i < texels; i += stride, count++)
    for (let c = 0; c < 3; c++) {
      const value = source.data[i * 4 + c]! / 255;
      sum[c]! += texture.colorSpace === 'srgb' ? srgbToLinear(value) : value;
    }
  const color = Object.freeze([sum[0] / count, sum[1] / count, sum[2] / count] as const);
  averages.set(texture, { version: texture.version, color });
  return color;
}
function albedoOf(material: Material3D, options: BakeSceneOptions3D): readonly [number, number, number] {
  const given = options.albedo?.(material),
    map = given || !material.map ? undefined : averageColor(material.map),
    color = given ?? material.color;
  const channel = (c: number): number => {
    const value = color[c]! * (map ? map[c]! : 1);
    if (!Number.isFinite(value)) throw new World3DError('WORLD3D_INPUT_INVALID', 'bake albedo: three finite numbers');
    return Math.min(Math.max(value, 0), WHITEST);
  };
  return [channel(0), channel(1), channel(2)];
}

/** What a ray met; `BakeGeometry3D.trace` writes it. */
export interface BakeHit3D {
  distance: number;
  triangle: number;
  /** True when the ray met the side the surface faces away from: it started inside something solid. */
  back: boolean;
}

/** Triangles of a scene near a box, sorted into a tree of boxes. */
export class BakeGeometry3D {
  /** Per triangle: a corner and the two edges from it. */
  readonly #triangles: Float32Array;
  readonly #albedo: Float32Array;
  readonly #doubleSided: Uint8Array;
  /** Per node: least corner, first child or first triangle; greatest corner, 0 or the leaf's triangle count. */
  readonly #nodes: Float32Array;
  readonly triangleCount: number;
  readonly #stack = new Int32Array(96);

  constructor(
    triangles: Float32Array,
    albedo: Float32Array,
    doubleSided: Uint8Array,
    nodes: Float32Array,
    triangleCount: number
  ) {
    this.#triangles = triangles;
    this.#albedo = albedo;
    this.#doubleSided = doubleSided;
    this.#nodes = nodes;
    this.triangleCount = triangleCount;
  }
  /** Copy the sorted triangle soup for an external accelerator. Its primitive IDs match CPU hits. */
  copyPositions(): Float32Array {
    const out = new Float32Array(this.triangleCount * 9);
    for (let i = 0; i < out.length; i += 9) {
      for (let a = 0; a < 3; a++) {
        const origin = this.#triangles[i + a]!;
        out[i + a] = origin;
        out[i + 3 + a] = origin + this.#triangles[i + 3 + a]!;
        out[i + 6 + a] = origin + this.#triangles[i + 6 + a]!;
      }
    }
    return out;
  }
  albedo(triangle: number, channel: number): number {
    return this.#albedo[triangle * 3 + channel]!;
  }
  /** Writes the unit normal of the side the triangle faces. */
  normal(out: Float64Array, triangle: number): void {
    const t = this.#triangles,
      o = triangle * 9;
    const x = t[o + 4]! * t[o + 8]! - t[o + 5]! * t[o + 7]!,
      y = t[o + 5]! * t[o + 6]! - t[o + 3]! * t[o + 8]!,
      z = t[o + 3]! * t[o + 7]! - t[o + 4]! * t[o + 6]!,
      length = Math.hypot(x, y, z) || 1;
    out[0] = x / length;
    out[1] = y / length;
    out[2] = z / length;
  }
  /** Finds the nearest triangle along a unit direction and returns whether there is one; with `any`, stops at the first. */
  trace(
    hit: BakeHit3D,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    far: number,
    any: boolean
  ): boolean {
    hit.distance = far;
    hit.triangle = -1;
    if (this.triangleCount === 0) return false;
    const nodes = this.#nodes,
      triangles = this.#triangles,
      stack = this.#stack;
    // A zero component would make a box edge that the ray lies in into no number.
    const ix = 1 / (dx || 1e-12),
      iy = 1 / (dy || 1e-12),
      iz = 1 / (dz || 1e-12);
    let top = 0;
    stack[top++] = 0;
    while (top > 0) {
      let node = stack[--top]!;
      if (this.enter(node, ox, oy, oz, ix, iy, iz, hit.distance) === Infinity) continue;
      for (;;) {
        const o = node * 8,
          first = nodes[o + 3]!,
          count = nodes[o + 7]!;
        if (count > 0) {
          for (let i = first; i < first + count; i++) {
            const t = i * 9,
              e1x = triangles[t + 3]!,
              e1y = triangles[t + 4]!,
              e1z = triangles[t + 5]!,
              e2x = triangles[t + 6]!,
              e2y = triangles[t + 7]!,
              e2z = triangles[t + 8]!;
            // Moller and Trumbore, "Fast, Minimum Storage Ray/Triangle Intersection", 1997.
            const px = dy * e2z - dz * e2y,
              py = dz * e2x - dx * e2z,
              pz = dx * e2y - dy * e2x,
              det = e1x * px + e1y * py + e1z * pz;
            if (det > -1e-12 && det < 1e-12) continue;
            const inverse = 1 / det,
              sx = ox - triangles[t]!,
              sy = oy - triangles[t + 1]!,
              sz = oz - triangles[t + 2]!,
              u = (sx * px + sy * py + sz * pz) * inverse;
            if (u < 0 || u > 1) continue;
            const qx = sy * e1z - sz * e1y,
              qy = sz * e1x - sx * e1z,
              qz = sx * e1y - sy * e1x,
              v = (dx * qx + dy * qy + dz * qz) * inverse;
            if (v < 0 || u + v > 1) continue;
            const distance = (e2x * qx + e2y * qy + e2z * qz) * inverse;
            if (distance <= 1e-5 || distance >= hit.distance) continue;
            hit.distance = distance;
            hit.triangle = i;
            hit.back = det < 0 && this.#doubleSided[i] === 0;
            if (any) return true;
          }
          break;
        }
        const a = this.enter(first, ox, oy, oz, ix, iy, iz, hit.distance),
          b = this.enter(first + 1, ox, oy, oz, ix, iy, iz, hit.distance);
        if (a === Infinity && b === Infinity) break;
        node = a <= b ? first : first + 1;
        if (a !== Infinity && b !== Infinity) stack[top++] = a <= b ? first + 1 : first;
      }
    }
    return hit.triangle >= 0;
  }
  /** How far along a ray a node's box begins, or infinity when the ray misses it or it lies past `far`. */
  private enter(
    node: number,
    ox: number,
    oy: number,
    oz: number,
    ix: number,
    iy: number,
    iz: number,
    far: number
  ): number {
    const n = this.#nodes,
      o = node * 8;
    const x0 = (n[o]! - ox) * ix,
      x1 = (n[o + 4]! - ox) * ix,
      y0 = (n[o + 1]! - oy) * iy,
      y1 = (n[o + 5]! - oy) * iy,
      z0 = (n[o + 2]! - oz) * iz,
      z1 = (n[o + 6]! - oz) * iz;
    const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0),
      out = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), far);
    return near <= out ? near : Infinity;
  }
}

/**
 * Gathers the still, solid triangles that touch a world-space box, `[minX, minY, minZ, maxX, maxY, maxZ]`, and sorts
 * them. World matrices are brought up to date first.
 */
export function* gatherBakeGeometry3D(
  root: Object3D,
  box: ArrayLike<number>,
  options: BakeSceneOptions3D = {}
): Generator<void, BakeGeometry3D, void> {
  const { corners, colors, doubles, count } = yield* gatherTriangles3D(root, box, options);
  return yield* sortTriangles(corners, colors, doubles, count);
}

/** Native ray tracing consumes plain positions. Stop before allocating another level or building a second CPU BVH. */
export function captureLiveGeometry3D(root: Object3D, options: BakeSceneOptions3D, limit: number) {
  const capture = gatherTriangles3D(
    root,
    [-Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity],
    options,
    limit
  );
  let result = capture.next();
  while (!result.done) result = capture.next();
  const { corners, colors, count } = result.value;
  return { positions: corners.subarray(0, count * 9), albedo: colors.subarray(0, count * 3) };
}

// As in RenderList3D and eachMassDraw3D, groups select ranges only for an array of materials.
// Receivers and the occluders traced against them must agree even for a partially drawn mesh.
export function bakeDraws3D(geometry: Geometry3D, materials: Mesh3D['material']) {
  const total = geometry.drawCount;
  const groups =
    Array.isArray(materials) && geometry.groups.length
      ? geometry.groups
      : [{ start: 0, count: total, materialIndex: 0 }];
  const draws: { start: number; end: number; material: Material3D }[] = [];
  for (const { start, count, materialIndex } of groups) {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(count) ||
      !Number.isSafeInteger(materialIndex) ||
      start < 0 ||
      count < 0 ||
      materialIndex < 0 ||
      start % 3 ||
      count % 3 ||
      start + count > total
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'bake material group');
    if (!count) continue;
    const material = Array.isArray(materials) ? (materials[materialIndex] ?? materials[0]) : materials;
    if (!material) throw new World3DError('WORLD3D_INPUT_INVALID', 'bake material group');
    if (material.visible) draws.push({ start, end: start + count, material });
  }
  return draws;
}

function* gatherTriangles3D(root: Object3D, box: ArrayLike<number>, options: BakeSceneOptions3D, nativeLimit = 0) {
  const meshes: Mesh3D[] = [],
    mask = options.layerMask ?? 0xffffffff,
    eye = new Camera3D('perspective');
  root.updateWorldMatrix();
  root.updateWorldMatrices();
  const visit = (object: Object3D): void => {
    if (
      object instanceof Mesh3D &&
      object.skeleton === undefined &&
      !(object instanceof SkinnedInstancedMesh3D) &&
      (object.layers & mask) !== 0 &&
      object.geometry.topology === 'triangles' &&
      object.geometry.getAttribute('position') &&
      (options.filter === undefined || options.filter(object))
    )
      meshes.push(object);
    // Which level of detail is visible is the last camera's affair: from afar it would be a coarse one, or none.
    const levels = object instanceof Lod3D ? object.levels : [];
    for (const child of object.children) {
      const level = levels.findIndex(entry => entry.object === child);
      if (level < 0 ? child.visible : level === 0) visit(child);
    }
  };
  if (root.visible) visit(root);

  let capacity = 4096,
    count = 0,
    corners = new Float32Array(capacity * 9),
    colors = new Float32Array(capacity * 3),
    doubles = new Uint8Array(capacity),
    work = 0;
  const world = new Float32Array(16),
    place = new Float32Array(16),
    p = new Float64Array(9);
  for (const mesh of meshes) {
    // Light spreads too softly to show which model of a mass it came from, and there may be thousands of them near.
    const mass = isMass3D(mesh) ? massSource3D(mesh) : undefined,
      // Live opaque queries would turn every alpha leaf card into a rectangular occluder.
      // Prefer the author's solid shadow-only mesh, when available, over the coarsest visible model.
      proxy = nativeLimit ? mass?.parts.find(part => !part.pictured && !part.impostor) : undefined,
      model = proxy ?? mass?.parts.filter(part => part.pictured && !part.impostor).pop();
    if (mass && !model) continue;
    // A batch joins its shapes when it is first drawn, which may be long after the bake.
    if (mesh instanceof BatchedMesh3D) mesh.flush();
    const geometry = model?.geometry ?? finest(mesh, eye, box),
      positions = geometry.getAttribute('position')!.data,
      index = geometry.index?.data,
      draws = bakeDraws3D(geometry, model?.material ?? mesh.material),
      instances = mesh instanceof InstancedMesh3D ? activeInstances3D(mesh) : isMass3D(mesh) ? mesh.capacity : 1;
    const tint = nativeLimit && mesh instanceof InstancedMesh3D ? mesh.instanceColors : undefined;
    const tintSize = mesh instanceof InstancedMesh3D ? mesh.instanceColorSize : 3;
    const colorsAtVertices = nativeLimit ? geometry.getAttribute('color') : undefined;
    if (!draws.length) continue;
    const parts = draws.map(({ start, end, material }) => {
      return {
        start,
        end,
        solid:
          !material.isDisposed &&
          (nativeLimit ? material.alphaMode === 'opaque' : material.alphaMode !== 'blend') &&
          !(material.transmission > 0) &&
          !material.billboard &&
          !material.screenSpace,
        side: material.side,
        vertex:
          material.vertexColors && colorsAtVertices?.data instanceof Float32Array && colorsAtVertices.itemSize >= 3
            ? colorsAtVertices
            : undefined,
        color: albedoOf(material, options)
      };
    });
    for (let instance = 0; instance < instances; instance++) {
      if (mass || mesh instanceof InstancedMesh3D) {
        const shown = mass
          ? massRowPlace3D(place, mass.rows, instance) && place
          : (mesh as InstancedMesh3D).instanceMatrices.subarray(instance * 16, instance * 16 + 16);
        if (shown) mat4Multiply(world, mesh.matrixWorld, shown);
        if (!shown || !sphereNear(geometry.boundingSphere, world, box)) {
          if ((++work & 255) === 0) yield;
          continue;
        }
      } else {
        world.set(mesh.matrixWorld);
        if (!sphereNear(geometry.boundingSphere, world, box)) continue;
      }
      const mirrored = mat4Determinant(world) < 0;
      for (const part of parts) {
        if (!part.solid) continue;
        const flip = mirrored !== (part.side === 'back');
        for (let i = part.start; i + 2 < part.end; i += 3) {
          for (let k = 0; k < 3; k++) {
            const v = (index ? index[i + k]! : i + k) * 3,
              x = positions[v]!,
              y = positions[v + 1]!,
              z = positions[v + 2]!,
              to = (flip && k > 0 ? 3 - k : k) * 3;
            p[to] = world[0]! * x + world[4]! * y + world[8]! * z + world[12]!;
            p[to + 1] = world[1]! * x + world[5]! * y + world[9]! * z + world[13]!;
            p[to + 2] = world[2]! * x + world[6]! * y + world[10]! * z + world[14]!;
          }
          if (++work >= PIECE) {
            work = 0;
            yield;
          }
          let near = true;
          for (let a = 0; a < 3 && near; a++)
            near =
              Math.max(p[a]!, p[a + 3]!, p[a + 6]!) >= box[a]! && Math.min(p[a]!, p[a + 3]!, p[a + 6]!) <= box[a + 3]!;
          if (!near) continue;
          if (nativeLimit && count >= nativeLimit)
            throw new World3DError('WORLD3D_BUDGET', 'live rays: geometry-budget');
          if (count === capacity) {
            if (count >= BAKE3D_LIMITS.maxTriangles)
              throw new World3DError(
                'WORLD3D_BUDGET',
                `bake: more than ${BAKE3D_LIMITS.maxTriangles} triangles near the probes; leave small meshes out with filter`
              );
            capacity *= 2;
            corners = grown(corners, capacity * 9);
            colors = grown(colors, capacity * 3);
            const wider = new Uint8Array(capacity);
            wider.set(doubles);
            doubles = wider;
          }
          for (let a = 0; a < 3; a++) {
            corners[count * 9 + a] = p[a]!;
            corners[count * 9 + 3 + a] = nativeLimit ? p[a + 3]! : p[a + 3]! - p[a]!;
            corners[count * 9 + 6 + a] = nativeLimit ? p[a + 6]! : p[a + 6]! - p[a]!;
            let value = part.color[a]!;
            if (tint) value *= tint[instance * tintSize + a]!;
            if (part.vertex) {
              const { data, itemSize } = part.vertex;
              value *=
                (data[(index ? index[i]! : i) * itemSize + a]! +
                  data[(index ? index[i + 1]! : i + 1) * itemSize + a]! +
                  data[(index ? index[i + 2]! : i + 2) * itemSize + a]!) /
                3;
            }
            colors[count * 3 + a] = value;
          }
          doubles[count++] = part.side === 'double' ? 1 : 0;
        }
      }
    }
  }
  return { corners, colors, doubles, count };
}

/** What a mesh shows from close by: a piece of terrain near the box, seen from its middle, is at its finest. */
function finest(mesh: Mesh3D, eye: Camera3D, box: ArrayLike<number>): Geometry3D {
  const pick = terrainLodHooks3D.get(mesh);
  if (!pick || !sphereNear(mesh.geometry.boundingSphere, mesh.matrixWorld, box)) return mesh.geometry;
  const [x = 0, y = 0, z = 0] = mesh.worldBoundingSphere;
  eye.setPosition(x, y, z).updateWorldMatrix();
  return pick(eye, 1, false);
}
function grown(data: Float32Array, length: number): Float32Array<ArrayBuffer> {
  const next = new Float32Array(length);
  next.set(data);
  return next;
}
function sphereNear(sphere: ArrayLike<number>, m: Float32Array, box: ArrayLike<number>): boolean {
  const [x = 0, y = 0, z = 0, radius = 0] = [sphere[0], sphere[1], sphere[2], sphere[3]],
    scale = Math.sqrt(
      Math.max(
        m[0]! ** 2 + m[1]! ** 2 + m[2]! ** 2,
        m[4]! ** 2 + m[5]! ** 2 + m[6]! ** 2,
        m[8]! ** 2 + m[9]! ** 2 + m[10]! ** 2
      )
    );
  for (let a = 0; a < 3; a++) {
    const center = m[a]! * x + m[4 + a]! * y + m[8 + a]! * z + m[12 + a]!;
    if (center + radius * scale < box[a]! || center - radius * scale > box[a + 3]!) return false;
  }
  return true;
}

/**
 * Wald, "On fast Construction of SAH-based Bounding Volume Hierarchies", 2007: each node is cut where the two halves
 * promise the least work, tried at a few places along its longest side.
 */
function* sortTriangles(
  corners: Float32Array,
  colors: Float32Array,
  doubles: Uint8Array,
  count: number
): Generator<void, BakeGeometry3D, void> {
  if (count === 0)
    return new BakeGeometry3D(new Float32Array(0), new Float32Array(0), new Uint8Array(0), new Float32Array(8), 0);
  const order = new Uint32Array(count),
    bounds = new Float32Array(count * 6);
  let work = 0;
  for (let i = 0; i < count; i++) {
    order[i] = i;
    for (let a = 0; a < 3; a++) {
      const base = corners[i * 9 + a]!,
        one = base + corners[i * 9 + 3 + a]!,
        two = base + corners[i * 9 + 6 + a]!;
      bounds[i * 6 + a] = Math.min(base, one, two);
      bounds[i * 6 + 3 + a] = Math.max(base, one, two);
    }
    if (++work >= PIECE) {
      work = 0;
      yield;
    }
  }
  const nodes = new Float32Array(Math.max(2 * count, 2) * 8);
  let used = 1;
  const stack = [0, 0, count];
  const binBox = new Float64Array(BINS * 6),
    binCount = new Uint32Array(BINS),
    right = new Float64Array(BINS);
  while (stack.length > 0) {
    const end = stack.pop()!,
      start = stack.pop()!,
      node = stack.pop()!,
      size = end - start;
    let x0 = Infinity,
      y0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity,
      z1 = -Infinity;
    const low = [Infinity, Infinity, Infinity],
      high = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) {
      const b = order[i]! * 6;
      x0 = Math.min(x0, bounds[b]!);
      y0 = Math.min(y0, bounds[b + 1]!);
      z0 = Math.min(z0, bounds[b + 2]!);
      x1 = Math.max(x1, bounds[b + 3]!);
      y1 = Math.max(y1, bounds[b + 4]!);
      z1 = Math.max(z1, bounds[b + 5]!);
      for (let a = 0; a < 3; a++) {
        const middle = bounds[b + a]! + bounds[b + 3 + a]!;
        if (middle < low[a]!) low[a] = middle;
        if (middle > high[a]!) high[a] = middle;
      }
      if (++work >= PIECE) {
        work = 0;
        yield;
      }
    }
    nodes.set([x0, y0, z0, start, x1, y1, z1, size], node * 8);
    if (size <= LEAF) continue;
    const spans = [high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!],
      axis = spans[0]! >= spans[1]! && spans[0]! >= spans[2]! ? 0 : spans[1]! >= spans[2]! ? 1 : 2,
      scale = BINS / (spans[axis]! || 1);
    let middle = start;
    if (spans[axis]! > 0) {
      binCount.fill(0);
      for (let i = 0; i < BINS * 6; i++) binBox[i] = i % 6 < 3 ? Infinity : -Infinity;
      for (let i = start; i < end; i++) {
        const b = order[i]! * 6,
          bin = Math.min(Math.floor((bounds[b + axis]! + bounds[b + 3 + axis]! - low[axis]!) * scale), BINS - 1);
        binCount[bin]!++;
        for (let a = 0; a < 3; a++) {
          binBox[bin * 6 + a] = Math.min(binBox[bin * 6 + a]!, bounds[b + a]!);
          binBox[bin * 6 + 3 + a] = Math.max(binBox[bin * 6 + 3 + a]!, bounds[b + 3 + a]!);
        }
        if (++work >= PIECE) {
          work = 0;
          yield;
        }
      }
      const cut = bestCut(binBox, binCount, right);
      // Move the triangles of the lower bins to the front.
      let j = end;
      while (middle < j) {
        const triangle = order[middle]!,
          b = triangle * 6,
          bin = Math.min(Math.floor((bounds[b + axis]! + bounds[b + 3 + axis]! - low[axis]!) * scale), BINS - 1);
        if (bin <= cut) middle++;
        else {
          order[middle] = order[--j]!;
          order[j] = triangle;
        }
        if (++work >= PIECE) {
          work = 0;
          yield;
        }
      }
    }
    if (middle === start || middle === end) middle = start + (size >> 1);
    const child = used;
    used += 2;
    nodes[node * 8 + 3] = child;
    nodes[node * 8 + 7] = 0;
    stack.push(child, start, middle, child + 1, middle, end);
  }
  // Triangles in the order of the leaves lie together in memory.
  const sorted = new Float32Array(count * 9),
    sortedColors = new Float32Array(count * 3),
    sortedDoubles = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const from = order[i]!;
    for (let k = 0; k < 9; k++) sorted[i * 9 + k] = corners[from * 9 + k]!;
    for (let k = 0; k < 3; k++) sortedColors[i * 3 + k] = colors[from * 3 + k]!;
    sortedDoubles[i] = doubles[from]!;
    if (++work >= PIECE) {
      work = 0;
      yield;
    }
  }
  return new BakeGeometry3D(sorted, sortedColors, sortedDoubles, nodes.slice(0, used * 8), count);
}

function bestCut(boxes: Float64Array, counts: Uint32Array, right: Float64Array): number {
  const box = [0, 0, 0, 0, 0, 0];
  const reset = (): void => {
    for (let a = 0; a < 6; a++) box[a] = a < 3 ? Infinity : -Infinity;
  };
  const area = (bin: number): number => {
    for (let a = 0; a < 3; a++) {
      box[a] = Math.min(box[a]!, boxes[bin * 6 + a]!);
      box[a + 3] = Math.max(box[a + 3]!, boxes[bin * 6 + 3 + a]!);
    }
    const x = box[3]! - box[0]!,
      y = box[4]! - box[1]!,
      z = box[5]! - box[2]!;
    return x >= 0 ? x * y + y * z + z * x : 0;
  };
  reset();
  let held = 0;
  for (let bin = BINS - 1; bin > 0; bin--) {
    held += counts[bin]!;
    right[bin] = area(bin) * held;
  }
  reset();
  held = 0;
  let best = Infinity,
    cut = 0;
  for (let bin = 0; bin < BINS - 1; bin++) {
    held += counts[bin]!;
    const cost = area(bin) * held + right[bin + 1]!;
    if (held > 0 && cost < best) {
      best = cost;
      cut = bin;
    }
  }
  return cut;
}

/** A frozen scene for offline ray queries. Indices refer to this snapshot alone. */
export interface RayScene3D {
  /** Nine floats per world-space triangle. Changing this copy cannot affect the CPU reference. */
  readonly positions: Float32Array;
  /** Linear diffuse RGB per primitive, in the same order. */
  readonly albedo: Float32Array;
  /** Intersect both sides, returning the nearest forward hit, or undefined. */
  intersect(origin: ArrayLike<number>, direction: ArrayLike<number>, reach: number): BakeHit3D | undefined;
}

/** Gather the same static geometry used by probe baking for offline CPU and native ray queries. */
export function captureRayScene3D(root: Object3D, options: BakeSceneOptions3D = {}): RayScene3D {
  const gather = gatherBakeGeometry3D(root, [-Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity], options);
  let step = gather.next();
  while (!step.done) step = gather.next();
  const scene = step.value;
  const albedo = new Float32Array(scene.triangleCount * 3);
  for (let t = 0; t < scene.triangleCount; t++) {
    for (let c = 0; c < 3; c++) albedo[3 * t + c] = scene.albedo(t, c);
  }
  return {
    positions: scene.copyPositions(),
    albedo,
    intersect(origin, direction, reach) {
      const x = origin?.[0]!,
        y = origin?.[1]!,
        z = origin?.[2]!;
      const a = direction?.[0]!,
        b = direction?.[1]!,
        c = direction?.[2]!;
      if (![x, y, z, a, b, c, reach].every(Number.isFinite) || reach <= 0 || Math.abs(Math.hypot(a, b, c) - 1) > 0.0001)
        throw new World3DError('WORLD3D_INPUT_INVALID', 'ray scene: origin, unit direction and positive distance');
      const hit = { distance: reach, triangle: -1, back: false };
      return scene.trace(hit, x, y, z, a, b, c, reach, false) ? hit : undefined;
    }
  };
}
