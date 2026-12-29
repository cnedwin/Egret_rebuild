// SPDX-License-Identifier: Apache-2.0
// Indexed vertex data with named attributes, material groups, morph targets
// and cached bounds. Attribute arrays are caller-visible typed arrays: write
// into them, then call touch() on the attribute to schedule a GPU refresh.
import { Resource3D, World3DError, requireCount3D } from './core3D.js';
import { box3Empty, box3ExpandByPoint, sphereFromBox } from './math3D.js';

/** An array of vertex data. */
export type AttributeArray3D = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array | Int8Array;
/** How a geometry's vertices are joined: as triangles, lines, a strip of lines, or points. */
export type Topology3D = 'triangles' | 'lines' | 'line-strip' | 'points';
/** The most vertices, indices, morph targets and groups a geometry has. */
export const GEOMETRY3D_LIMITS = Object.freeze({
  maxVertices: 4194304,
  maxIndices: 12582912,
  maxMorphTargets: 256,
  maxGroups: 1024
} as const);

/** Well-known attribute names understood by the built-in materials. */
export const ATTRIBUTE_3D = Object.freeze({
  position: 'position',
  normal: 'normal',
  tangent: 'tangent',
  uv: 'uv',
  uv1: 'uv1',
  color: 'color',
  joints: 'joints',
  weights: 'weights'
} as const);

function requireFiniteAttribute(name: string, data: AttributeArray3D, size: number): void {
  if (
    data instanceof Uint16Array ||
    data instanceof Uint8Array ||
    data instanceof Uint32Array ||
    data instanceof Int16Array ||
    data instanceof Int8Array
  )
    return;
  let i = 0;
  if (data instanceof Float32Array) {
    // Eight finite Float32 values cannot overflow a JS Number. NaN or either infinity makes the
    // sum non-finite. Restart at the first suspect block to report the exact component in order.
    for (; i + 7 < data.length; i += 8) {
      const sum =
        data[i]! +
        data[i + 1]! +
        data[i + 2]! +
        data[i + 3]! +
        data[i + 4]! +
        data[i + 5]! +
        data[i + 6]! +
        data[i + 7]!;
      if (!Number.isFinite(sum)) break;
    }
  }
  for (; i < data.length; i++) {
    if (!Number.isFinite(Math.fround(data[i]!)))
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        `${name} at vertex ${Math.floor(i / size)}, component ${i % size} is not finite (${data[i]})`
      );
  }
}

function requirePrimitives(topology: Topology3D, count: number, indexed: boolean): void {
  if (topology === 'points' || topology === 'line-strip') return;
  if (topology !== 'triangles' && topology !== 'lines')
    throw new World3DError('WORLD3D_INPUT_INVALID', 'unknown topology');
  const triangle = topology === 'triangles',
    tail = count % (triangle ? 3 : 2);
  if (tail)
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      `incomplete ${triangle ? 'triangle' : 'line'} at ${indexed ? 'index' : 'vertex'} ${count - tail} (${count} entries)`
    );
}

// Check a list before narrowing: a large value could wrap onto an existing vertex. A 16-bit index also has a
// reserved restart value, even when the geometry has enough vertices for 65535 to be in range.
function requireIndices(data: ArrayLike<number>, vertexCount: number, copy?: Uint16Array | Uint32Array): void {
  const restart = !copy && data instanceof Uint16Array && vertexCount > 0xffff;
  for (let i = 0; i < data.length; i++) {
    const value = data[i]!;
    if (!Number.isSafeInteger(value) || value < 0)
      throw new World3DError('WORLD3D_INPUT_INVALID', `index ${i} must be a non-negative integer`);
    if (value >= vertexCount)
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        `index ${i}: index out of range (${value} for ${vertexCount} vertices)`
      );
    if (restart && value === 0xffff)
      throw new World3DError('WORLD3D_INPUT_INVALID', `index ${i}: 65535 is the 16-bit restart value`);
    if (copy) copy[i] = value;
  }
}

// Keep index limits and the last accepted view without retaining any owning mesh.
// An edit to a borrowed array cannot be rolled back. After a failed touch, check for that attribute before
// drawing, without reading any vertex data or keeping a private copy of each mesh.
interface IndexEditRule {
  vertices: number;
  readonly capacity: number;
  view: Uint16Array | Uint32Array;
}
interface VertexEditRule {
  name: string;
  view: AttributeArray3D;
}
const editRules = new WeakMap<Attribute3D, VertexEditRule | IndexEditRule>();
const rejectedEdits = new WeakMap<Attribute3D, unknown>();
// Separate wrappers, including morphs, may borrow overlapping views. Report the candidate storage
// on a rejected edit. Only a buffer with a prior failure needs to announce later repairs.
const suspectBuffers = new WeakMap<ArrayBufferLike, number>();
let rejectedRevision = 0,
  repairRevision = 0,
  oversizedMorphEdit = 0;

function markBuffer(data: unknown, rejected: boolean): void {
  if (!ArrayBuffer.isView(data)) return;
  if (rejected) suspectBuffers.set(data.buffer, ++rejectedRevision);
  // A successful update can unblock a failed view. Never make a healthy static mesh check its
  // data again just because a different stream in the same buffer keeps animating.
  else if (suspectBuffers.has(data.buffer)) repairRevision++;
}

function changedSince(view: AttributeArray3D, revision: number): boolean {
  return (suspectBuffers.get(view.buffer) ?? 0) > revision;
}

function checkAttribute(name: string, attribute: Attribute3D, data: AttributeArray3D): void {
  if (data.length !== attribute.count * attribute.itemSize)
    throw new World3DError('WORLD3D_INPUT_INVALID', name + ' length changed, replace the attribute');
  requireFiniteAttribute(name, data, attribute.itemSize);
}

function markMorphChanges(targets: readonly MorphTarget3D[], rejected: boolean): void {
  // Avoid walking an over-budget list. Other owners will check their own bounded lists once.
  if (!Array.isArray(targets) || targets.length > GEOMETRY3D_LIMITS.maxMorphTargets) {
    oversizedMorphEdit = ++rejectedRevision;
    return;
  }
  for (const target of targets) {
    markBuffer(target?.position, rejected);
    markBuffer(target?.normal, rejected);
  }
}

/** One attribute of a geometry, such as positions: its data, how many numbers each vertex has, and whether they are normalized. */
export class Attribute3D {
  readonly data: AttributeArray3D;
  readonly itemSize: number;
  /** Integer data is mapped to [0, 1] or [-1, 1] when sampled as float. */
  readonly normalized: boolean;
  /** Hint that data changes often, so the backend picks a streaming buffer. */
  dynamic = false;
  #count: number;
  #version = 1;
  constructor(data: AttributeArray3D, itemSize: number, normalized = false) {
    if (!ArrayBuffer.isView(data) || data instanceof DataView)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'attribute data');
    if (!Number.isSafeInteger(itemSize) || itemSize < 1 || itemSize > 4 || data.length % itemSize !== 0)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'attribute itemSize');
    this.data = data;
    this.#count = data.length / itemSize;
    this.itemSize = itemSize;
    this.normalized = normalized;
  }
  get count(): number {
    return this.#count;
  }
  get version(): number {
    return this.#version;
  }
  touch(): void {
    const rule = editRules.get(this);
    let data: AttributeArray3D | undefined;
    try {
      data = this.data;
      if (rule && 'vertices' in rule) {
        // Older JS cullers swap the active index view before touch(). Accept a bounded
        // replacement of the same width, never an implicit resize of the bound view.
        if (data !== rule.view) {
          if (
            !(data instanceof Uint16Array || data instanceof Uint32Array) ||
            data.BYTES_PER_ELEMENT !== rule.view.BYTES_PER_ELEMENT
          )
            throw new World3DError('WORLD3D_INPUT_INVALID', 'index type changed, use setIndex');
          if (data.length > rule.capacity)
            throw new World3DError('WORLD3D_INPUT_INVALID', 'index length exceeds capacity, use setIndex');
        } else if (data.length !== this.#count) {
          throw new World3DError('WORLD3D_INPUT_INVALID', 'index length changed, use setIndex');
        }
        requireIndices(data, rule.vertices);
        rule.view = data as Uint16Array | Uint32Array;
        this.#count = data.length;
      } else {
        checkAttribute(rule?.name ?? 'attribute', this, data);
        if (rule) rule.view = data;
      }
    } catch (error) {
      rejectedEdits.set(this, error);
      rejectedRevision++;
      markBuffer(data, true);
      throw error;
    }
    if (rejectedRevision) {
      if (rejectedEdits.delete(this)) repairRevision++;
      markBuffer(data, false);
    }
    this.#version++;
  }
}

/**
 * A new index array for a geometry of `vertexCount` vertices: 16-bit while every index stays below the 16-bit
 * primitive restart value 0xFFFF, that is up to 65535 vertices, and 32-bit beyond.
 */
export function createIndexArray3D(vertexCount: number, length: number): Uint16Array | Uint32Array {
  return vertexCount > 0xffff ? new Uint32Array(length) : new Uint16Array(length);
}
/** `indices` in the format createIndexArray3D chooses for `vertexCount`: `indices` itself when it already has it. */
export function toIndexArray3D(indices: ArrayLike<number>, vertexCount: number): Uint16Array | Uint32Array {
  if (vertexCount > 0xffff) return indices instanceof Uint32Array ? indices : Uint32Array.from(indices);
  return indices instanceof Uint16Array ? indices : Uint16Array.from(indices);
}
/** A copy of `data`, `size` numbers a vertex, for `vertexCount` vertices followed by copies of the vertices `copies`. */
function withCopies(
  data: AttributeArray3D,
  size: number,
  vertexCount: number,
  copies: readonly number[]
): AttributeArray3D {
  const out = new (data.constructor as new (length: number) => AttributeArray3D)((vertexCount + copies.length) * size);
  out.set(data.subarray(0, vertexCount * size));
  for (let i = 0; i < copies.length; i++)
    out.set(data.subarray(copies[i]! * size, copies[i]! * size + size), (vertexCount + i) * size);
  return out;
}

/** A range of a geometry's indices drawn with one of its mesh's materials. */
export interface GeometryGroup3D {
  readonly start: number;
  readonly count: number;
  readonly materialIndex: number;
}
/** A morph target: the positions, and normals, it moves a geometry toward. */
export interface MorphTarget3D {
  readonly name: string;
  /** Per-vertex deltas relative to the base attribute. */
  readonly position?: Float32Array;
  readonly normal?: Float32Array;
}

// Internal to the GLB writer. It reports stale morph lengths and emits an inert replacement.
export let glbCornerCount3D: (geometry: Geometry3D) => number;

/** The vertices of a mesh: its attributes and indices, its groups and morph targets, and calls that compute normals and tangents. */
export class Geometry3D extends Resource3D {
  topology: Topology3D = 'triangles';
  readonly #attributes = new Map<string, Attribute3D>();
  #index: Attribute3D | undefined;
  #indexedVertices = 0;
  #checkedRevision = rejectedRevision;
  #checkedLayout = 0;
  #editFailure: { revision: number; repair: number; layout: number; error: unknown } | undefined;
  #invalidIndex: { version: number; error: unknown } | undefined;
  #groups: GeometryGroup3D[] = [];
  #morphTargets: MorphTarget3D[] = [];
  #boundingBox: Float32Array | undefined;
  #boundingSphere: Float32Array | undefined;
  /** Structure version: attribute set, index or morph targets changed. */
  #layoutVersion = 1;

  get attributes(): ReadonlyMap<string, Attribute3D> {
    return this.#attributes;
  }
  get index(): Attribute3D | undefined {
    return this.#index;
  }
  get groups(): readonly GeometryGroup3D[] {
    return this.#groups;
  }
  get morphTargets(): readonly MorphTarget3D[] {
    return this.#morphTargets;
  }
  get layoutVersion(): number {
    return this.#layoutVersion;
  }
  get vertexCount(): number {
    return this.#attributes.get('position')?.count ?? 0;
  }
  static {
    glbCornerCount3D = geometry => geometry.#validatedCount(true);
  }

  /** Number of indices, or vertices when the geometry is not indexed. */
  get drawCount(): number {
    return this.#validatedCount(false);
  }
  #validatedCount(exporting: boolean): number {
    const count = this.#cornerCount();
    // Check the layout once after assembly. Deriving a replacement normal or tangent must remain
    // possible while the old attribute still has the previous vertex count.
    if (this.#checkedLayout !== this.#layoutVersion) {
      const vertices = this.vertexCount;
      for (const [name, attribute] of this.#attributes) {
        if (attribute.count !== vertices && Object.hasOwn(ATTRIBUTE_3D, name))
          throw new World3DError('WORLD3D_INPUT_INVALID', name + ' vertex count does not match position');
      }
      if (exporting) return count;
      this.#checkMorphTargets(this.#morphTargets, false);
      this.#checkedLayout = this.#layoutVersion;
    }
    return count;
  }
  #reviewEdits(): void {
    const revision = rejectedRevision;
    const previous = this.#checkedRevision;
    const failure = this.#editFailure;
    if (failure?.revision === revision && failure.repair === repairRevision && failure.layout === this.#layoutVersion)
      throw failure.error;
    try {
      const index = this.#index;
      if (index) {
        if (rejectedEdits.has(index)) throw rejectedEdits.get(index);
        const view = editRules.get(index)!.view;
        if (changedSince(view, previous)) {
          if (view.length !== index.count)
            throw new World3DError('WORLD3D_INPUT_INVALID', 'index length changed, use setIndex');
          requireIndices(view, this.vertexCount);
          this.#invalidIndex = undefined;
          this.#indexedVertices = this.vertexCount;
        }
      }
      for (const [name, attribute] of this.#attributes) {
        if (rejectedEdits.has(attribute)) throw rejectedEdits.get(attribute);
        const view = editRules.get(attribute)!.view;
        if (changedSince(view, previous)) checkAttribute(name, attribute, view);
      }
      for (const { position, normal } of this.#morphTargets) {
        if (position && (oversizedMorphEdit > previous || changedSince(position, previous))) {
          this.#checkedLayout = 0;
          requireFiniteAttribute('morph position', position, 3);
        }
        if (normal && (oversizedMorphEdit > previous || changedSince(normal, previous))) {
          this.#checkedLayout = 0;
          requireFiniteAttribute('morph normal', normal, 3);
        }
      }
    } catch (error) {
      // Keep the last fully checked revision. Removing this view may reveal another damaged one.
      this.#editFailure = { revision, repair: repairRevision, layout: this.#layoutVersion, error };
      throw error;
    }
    this.#checkedRevision = revision;
    this.#editFailure = undefined;
  }
  #cornerCount(): number {
    const index = this.#index;
    const count = index ? index.count : this.vertexCount;
    if (this.#checkedRevision !== rejectedRevision) this.#reviewEdits();
    requirePrimitives(this.topology, count, !!index);
    // Positions and indices can be replaced in either order. Check a changed vertex limit once, at use.
    if (index && this.#indexedVertices < 0) {
      if (this.#invalidIndex?.version === index.version) throw this.#invalidIndex.error;
      try {
        requireIndices(index.data, this.vertexCount);
      } catch (error) {
        this.#invalidIndex = { version: index.version, error };
        throw error;
      }
      this.#invalidIndex = undefined;
      this.#indexedVertices = this.vertexCount;
    }
    return count;
  }

  #positionsChanged(count: number): void {
    this.invalidateBounds();
    if (this.#index && this.#indexedVertices !== count) {
      this.#indexedVertices = -1;
      this.#invalidIndex = undefined;
      const rule = editRules.get(this.#index);
      if (rule && 'vertices' in rule) rule.vertices = count;
    }
  }

  setAttribute(name: string, attribute: Attribute3D): this {
    this.assertLive();
    if (!(attribute instanceof Attribute3D) || typeof name !== 'string' || name.length === 0)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'attribute');
    const data = attribute.data;
    try {
      requireCount3D(attribute.count, 'vertex count', GEOMETRY3D_LIMITS.maxVertices);
      checkAttribute(name, attribute, data);
      if (rejectedEdits.has(attribute)) throw rejectedEdits.get(attribute);
    } catch (error) {
      markBuffer(data, true);
      throw error;
    }
    if (rejectedRevision) markBuffer(data, false);
    const rule = editRules.get(attribute);
    if (!rule || !('vertices' in rule)) editRules.set(attribute, { name, view: data });
    this.#attributes.set(name, attribute);
    if (name === 'position') this.#positionsChanged(attribute.count);
    this.#layoutVersion++;
    this.touch();
    return this;
  }
  getAttribute(name: string): Attribute3D | undefined {
    return this.#attributes.get(name);
  }
  removeAttribute(name: string): this {
    if (this.#attributes.delete(name)) {
      if (name === 'position') this.#positionsChanged(0);
      this.#layoutVersion++;
      this.touch();
    }
    return this;
  }
  /**
   * Set the indices, checked against the vertices the geometry has now, so set positions first. A Uint16Array or
   * Uint32Array is kept as it is; a list, or any other array, is copied into 16 bits for up to 65535 vertices and into
   * 32 bits beyond.
   */
  setIndex(index: Uint16Array | Uint32Array | readonly number[] | undefined): this {
    this.assertLive();
    if (index === undefined) this.#index = undefined;
    else {
      const vertexCount = this.vertexCount;
      if (!(Array.isArray(index) || ArrayBuffer.isView(index)) || index instanceof DataView)
        throw new World3DError('WORLD3D_INPUT_INVALID', 'index');
      let data: Uint16Array | Uint32Array;
      try {
        requireCount3D(index.length, 'index count', GEOMETRY3D_LIMITS.maxIndices);
        const keep = index instanceof Uint16Array || index instanceof Uint32Array;
        data = keep ? index : createIndexArray3D(vertexCount, index.length);
        requireIndices(index, vertexCount, keep ? undefined : data);
        requirePrimitives(this.topology, data.length, true);
      } catch (error) {
        markBuffer(index, true);
        throw error;
      }
      if (rejectedRevision) markBuffer(index, false);
      this.#index = new Attribute3D(data, 1);
      this.#indexedVertices = vertexCount;
      editRules.set(this.#index, { vertices: vertexCount, capacity: data.length, view: data });
    }
    this.#invalidIndex = undefined;
    this.#layoutVersion++;
    this.touch();
    return this;
  }
  /** Assign a material slot to an index (or vertex) range. */
  addGroup(start: number, count: number, materialIndex = 0): this {
    requireCount3D(this.#groups.length + 1, 'groups', GEOMETRY3D_LIMITS.maxGroups);
    this.#groups.push(Object.freeze({ start, count, materialIndex }));
    return this;
  }
  clearGroups(): this {
    this.#groups = [];
    return this;
  }
  #checkMorphTargets(targets: readonly MorphTarget3D[], values = true): void {
    requireCount3D(targets.length, 'morph targets', GEOMETRY3D_LIMITS.maxMorphTargets);
    const expected = this.vertexCount * 3;
    for (const target of targets) {
      if (
        (target.position && target.position.length !== expected) ||
        (target.normal && target.normal.length !== expected)
      ) {
        throw new World3DError('WORLD3D_INPUT_INVALID', 'morph target length');
      }

      if (!values) continue;
      if (target.position) requireFiniteAttribute('morph position', target.position, 3);
      if (target.normal) requireFiniteAttribute('morph normal', target.normal, 3);
    }
  }
  setMorphTargets(targets: readonly MorphTarget3D[]): this {
    this.assertLive();
    try {
      this.#checkMorphTargets(targets);
    } catch (error) {
      markMorphChanges(targets, true);
      throw error;
    }
    if (rejectedRevision) markMorphChanges(targets, false);
    this.#morphTargets = targets.map(target => Object.freeze({ ...target }));
    this.invalidateBounds();
    this.#layoutVersion++;
    this.touch();
    return this;
  }

  // ---- bounds ------------------------------------------------------------
  /** Local-space [minX, minY, minZ, maxX, maxY, maxZ], cached until positions change. */
  get boundingBox(): Float32Array {
    if (this.#boundingBox) return this.#boundingBox;
    const box = box3Empty(new Float32Array(6)) as Float32Array;
    const position = this.#attributes.get('position');
    if (position) {
      const data = position.data,
        size = position.itemSize;
      for (let i = 0; i < data.length; i += size)
        box3ExpandByPoint(box, data[i]!, data[i + 1]!, size > 2 ? data[i + 2]! : 0);
      // Morph deltas can move vertices outside the base bounds.
      if (this.#morphTargets.length) {
        const grow = new Float32Array(3);
        for (const target of this.#morphTargets) {
          const delta = target.position;
          if (!delta) continue;
          let x = 0,
            y = 0,
            z = 0;
          for (let i = 0; i < delta.length; i += 3) {
            x = Math.max(x, Math.abs(delta[i]!));
            y = Math.max(y, Math.abs(delta[i + 1]!));
            z = Math.max(z, Math.abs(delta[i + 2]!));
          }
          grow[0]! += x;
          grow[1]! += y;
          grow[2]! += z;
        }
        box[0]! -= grow[0]!;
        box[1]! -= grow[1]!;
        box[2]! -= grow[2]!;
        box[3]! += grow[0]!;
        box[4]! += grow[1]!;
        box[5]! += grow[2]!;
      }
    }
    return (this.#boundingBox = box);
  }
  /** Local-space [x, y, z, radius]; radius is negative for an empty geometry. */
  get boundingSphere(): Float32Array {
    return (this.#boundingSphere ??= sphereFromBox(new Float32Array(4), this.boundingBox) as Float32Array);
  }
  #boundsVersion = 0;
  /** Counts `invalidateBounds` calls: what a mesh's world bounds are kept by, beside the structure version. */
  get boundsVersion(): number {
    return this.#boundsVersion;
  }
  /** Call after editing position data in place. Meshes of this geometry find their world bounds again. */
  invalidateBounds(): void {
    this.#boundingBox = undefined;
    this.#boundingSphere = undefined;
    this.#boundsVersion++;
  }

  // ---- derived attributes ------------------------------------------------
  // The caller owns the arrays and may derive new data before calling touch(). Recheck the actual sources
  // on explicit recomputation, including indices changed in place. An ordinary draw never calls this path.
  #checkSource(name: string, attribute: Attribute3D): void {
    try {
      checkAttribute(name, attribute, attribute.data);
    } catch (error) {
      markBuffer(attribute.data, true);
      throw error;
    }
  }
  #triangleCorners(position: Attribute3D): number {
    // An explicit derivation may follow a repair before touch(). Only ordinary draws reuse a cached refusal.
    this.#editFailure = undefined;
    const count = this.#cornerCount();
    if (position.itemSize !== 3) throw new World3DError('WORLD3D_INPUT_INVALID', 'position needs 3 components');
    this.#checkSource('position', position);
    if (this.#index) {
      try {
        if (this.#index.data.length !== count)
          throw new World3DError('WORLD3D_INPUT_INVALID', 'index length changed, use setIndex');
        requireIndices(this.#index.data, position.count);
      } catch (error) {
        markBuffer(this.#index.data, true);
        throw error;
      }
    }
    return count;
  }

  /** Area-weighted smooth normals for triangle geometry. */
  computeNormals(): this {
    const position = this.#attributes.get('position');
    if (!position || this.topology !== 'triangles') return this;
    const corners = this.#triangleCorners(position),
      p = position.data,
      index = this.#index?.data,
      normals = new Float32Array(position.count * 3);
    for (let k = 0; k < corners; k += 3) {
      const a = (index ? index[k]! : k) * 3,
        b = (index ? index[k + 1]! : k + 1) * 3,
        c = (index ? index[k + 2]! : k + 2) * 3;
      const e1x = p[b]! - p[a]!,
        e1y = p[b + 1]! - p[a + 1]!,
        e1z = p[b + 2]! - p[a + 2]!;
      const e2x = p[c]! - p[a]!,
        e2y = p[c + 1]! - p[a + 1]!,
        e2z = p[c + 2]! - p[a + 2]!;
      const nx = e1y * e2z - e1z * e2y,
        ny = e1z * e2x - e1x * e2z,
        nz = e1x * e2y - e1y * e2x;
      for (const v of [a, b, c]) {
        normals[v]! += nx;
        normals[v + 1]! += ny;
        normals[v + 2]! += nz;
      }
    }
    for (let i = 0; i < normals.length; i += 3) {
      const length = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
      normals[i]! /= length;
      normals[i + 1]! /= length;
      normals[i + 2]! /= length;
    }
    return this.setAttribute('normal', new Attribute3D(normals, 3));
  }
  /**
   * Per-vertex tangents from positions, normals and UVs: xyz along increasing u, made perpendicular to the normal, and
   * w the handedness, the sign of dot(cross(normal, tangent), direction of increasing v). Triangles whose texture
   * mapping is mirrored against their neighbours', as on either side of a mirrored seam, have the opposite handedness.
   * A vertex that triangles of both handedness share keeps the positive side and is copied, with everything it carries,
   * for the negative side, so that each side keeps its own frame; the geometry then has more vertices, and its
   * attributes, morph targets and index are new arrays.
   */
  computeTangents(): this {
    const position = this.#attributes.get('position'),
      normal = this.#attributes.get('normal'),
      uv = this.#attributes.get('uv');
    if (!position || !normal || !uv || this.topology !== 'triangles') return this;
    const p = position.data,
      n = normal.data,
      t = uv.data,
      vertexCount = position.count;
    const index = this.#index?.data,
      corners = this.#triangleCorners(position);
    if (normal.itemSize !== 3 || normal.count !== vertexCount)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'normal needs 3 components and the position vertex count');
    if (uv.itemSize !== 2 || uv.count !== vertexCount)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'uv needs 2 components and the position vertex count');
    this.#checkSource('normal', normal);
    this.#checkSource('uv', uv);
    // Each triangle's tangent and bitangent, and its handedness at each corner's normal: 0 where its mapping is flat.
    const faces = new Float32Array(corners * 2),
      signs = new Int8Array(corners),
      // Per vertex: 1 when a triangle uses it with positive handedness, 2 with negative, 3 with both.
      seen = new Uint8Array(vertexCount);
    for (let k = 0; k < corners; k += 3) {
      const a = index ? index[k]! : k,
        b = index ? index[k + 1]! : k + 1,
        c = index ? index[k + 2]! : k + 2;
      const e1x = p[b * 3]! - p[a * 3]!,
        e1y = p[b * 3 + 1]! - p[a * 3 + 1]!,
        e1z = p[b * 3 + 2]! - p[a * 3 + 2]!;
      const e2x = p[c * 3]! - p[a * 3]!,
        e2y = p[c * 3 + 1]! - p[a * 3 + 1]!,
        e2z = p[c * 3 + 2]! - p[a * 3 + 2]!;
      const du1 = t[b * 2]! - t[a * 2]!,
        dv1 = t[b * 2 + 1]! - t[a * 2 + 1]!,
        du2 = t[c * 2]! - t[a * 2]!,
        dv2 = t[c * 2 + 1]! - t[a * 2 + 1]!;
      const determinant = du1 * dv2 - du2 * dv1;
      if (determinant === 0) continue;
      const r = 1 / determinant;
      const tx = (e1x * dv2 - e2x * dv1) * r,
        ty = (e1y * dv2 - e2y * dv1) * r,
        tz = (e1z * dv2 - e2z * dv1) * r;
      const bx = (e2x * du1 - e1x * du2) * r,
        by = (e2y * du1 - e1y * du2) * r,
        bz = (e2z * du1 - e1z * du2) * r;
      faces[k * 2] = tx;
      faces[k * 2 + 1] = ty;
      faces[k * 2 + 2] = tz;
      faces[k * 2 + 3] = bx;
      faces[k * 2 + 4] = by;
      faces[k * 2 + 5] = bz;
      for (let j = 0; j < 3; j++) {
        const v = j === 0 ? a : j === 1 ? b : c,
          nx = n[v * 3]!,
          ny = n[v * 3 + 1]!,
          nz = n[v * 3 + 2]!;
        const sign = (ny * tz - nz * ty) * bx + (nz * tx - nx * tz) * by + (nx * ty - ny * tx) * bz < 0 ? -1 : 1;
        signs[k + j] = sign;
        seen[v]! |= sign > 0 ? 1 : 2;
      }
    }
    // Without an index every vertex belongs to one triangle, so only indexed vertices can be used both ways.
    const copies: number[] = [],
      twin = new Int32Array(index ? vertexCount : 0);
    for (let v = 0; v < twin.length; v++) {
      if (seen[v] === 3) {
        twin[v] = vertexCount + copies.length;
        copies.push(v);
      } else twin[v] = -1;
    }
    const total = vertexCount + copies.length;
    if (copies.length > 0) requireCount3D(total, 'vertex count', GEOMETRY3D_LIMITS.maxVertices);
    const remapped = copies.length > 0 ? createIndexArray3D(total, index!.length) : undefined;
    if (remapped) remapped.set(index!);
    const tan = new Float32Array(total * 3),
      bitan = new Float32Array(total * 3),
      handed = new Int8Array(total),
      out = new Float32Array(total * 4);
    for (let corner = 0; corner < corners; corner++) {
      const sign = signs[corner]!;
      if (sign === 0) continue;
      let v = index ? index[corner]! : corner;
      if (remapped && sign < 0 && twin[v]! >= 0) remapped[corner] = v = twin[v]!;
      const f = (corner - (corner % 3)) * 2;
      for (let i = 0; i < 3; i++) {
        tan[v * 3 + i]! += faces[f + i]!;
        bitan[v * 3 + i]! += faces[f + 3 + i]!;
      }
      handed[v] = sign;
    }
    for (let v = 0; v < total; v++) {
      const from = v < vertexCount ? v : copies[v - vertexCount]!,
        nx = n[from * 3]!,
        ny = n[from * 3 + 1]!,
        nz = n[from * 3 + 2]!;
      let tx = tan[v * 3]!,
        ty = tan[v * 3 + 1]!,
        tz = tan[v * 3 + 2]!;
      // Gram-Schmidt orthogonalization against the normal.
      const d = nx * tx + ny * ty + nz * tz;
      tx -= nx * d;
      ty -= ny * d;
      tz -= nz * d;
      let length = Math.hypot(tx, ty, tz);
      if (length === 0) {
        // No mapping to follow: any direction across the normal.
        const ax = Math.abs(nx) < 0.9 ? 1 : 0,
          ay = 1 - ax,
          along = nx * ax + ny * ay;
        tx = ax - nx * along;
        ty = ay - ny * along;
        tz = -nz * along;
        length = Math.hypot(tx, ty, tz) || 1;
      }
      tx /= length;
      ty /= length;
      tz /= length;
      const cx = ny * tz - nz * ty,
        cy = nz * tx - nx * tz,
        cz = nx * ty - ny * tx;
      out[v * 4] = tx;
      out[v * 4 + 1] = ty;
      out[v * 4 + 2] = tz;
      out[v * 4 + 3] =
        handed[v] !== 0
          ? handed[v]!
          : cx * bitan[v * 3]! + cy * bitan[v * 3 + 1]! + cz * bitan[v * 3 + 2]! < 0
            ? -1
            : 1;
    }
    if (remapped) {
      // Reject arithmetic overflow and stale copy sources before replacing even the first attribute.
      requireFiniteAttribute('tangent', out, 4);
      try {
        this.#checkMorphTargets(this.#morphTargets);
      } catch (error) {
        markMorphChanges(this.#morphTargets, true);
        throw error;
      }
      for (const [name, attribute] of this.#attributes) {
        if (name === 'tangent') continue;
        if (attribute.count !== vertexCount) throw new World3DError('WORLD3D_INPUT_INVALID', name + ' vertex count');
        this.#checkSource(name, attribute);
      }
      // Every attribute and morph target reaches the copies before the index names them.
      for (const [name, attribute] of [...this.#attributes]) {
        if (name === 'tangent') continue;
        const grown = new Attribute3D(
          withCopies(attribute.data, attribute.itemSize, vertexCount, copies),
          attribute.itemSize,
          attribute.normalized
        );
        grown.dynamic = attribute.dynamic;
        this.setAttribute(name, grown);
      }
      if (this.#morphTargets.length > 0)
        this.setMorphTargets(
          this.#morphTargets.map(target => ({
            name: target.name,
            ...(target.position
              ? { position: withCopies(target.position, 3, vertexCount, copies) as Float32Array }
              : {}),
            ...(target.normal ? { normal: withCopies(target.normal, 3, vertexCount, copies) as Float32Array } : {})
          }))
        );
      this.setIndex(remapped);
    }
    return this.setAttribute('tangent', new Attribute3D(out, 4));
  }
}

/** A geometry to make: its positions, and its normals, texture coordinates, colors and indices where given. */
export interface GeometryInput3D {
  readonly positions: ArrayLike<number>;
  readonly normals?: ArrayLike<number>;
  readonly uvs?: ArrayLike<number>;
  readonly colors?: ArrayLike<number>;
  readonly indices?: ArrayLike<number>;
  readonly topology?: Topology3D;
}
/** Build a geometry from plain arrays; missing normals are computed for triangles. */
export function createGeometry3D(input: GeometryInput3D): Geometry3D {
  if (!input || typeof input !== 'object' || !input.positions || input.positions.length % 3 !== 0)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'positions');
  const geometry = new Geometry3D();
  geometry.topology = input.topology ?? 'triangles';
  const vertexCount = input.positions.length / 3;
  requireCount3D(vertexCount, 'vertex count', GEOMETRY3D_LIMITS.maxVertices);
  if (!input.indices) requirePrimitives(geometry.topology, vertexCount, false);
  geometry.setAttribute('position', new Attribute3D(Float32Array.from(input.positions), 3));
  if (input.uvs) {
    if (input.uvs.length !== vertexCount * 2) throw new World3DError('WORLD3D_INPUT_INVALID', 'uvs');
    geometry.setAttribute('uv', new Attribute3D(Float32Array.from(input.uvs), 2));
  }
  if (input.colors) {
    const size = input.colors.length / vertexCount;
    if (size !== 3 && size !== 4) throw new World3DError('WORLD3D_INPUT_INVALID', 'colors');
    geometry.setAttribute('color', new Attribute3D(Float32Array.from(input.colors), size));
  }
  if (input.indices) {
    requireCount3D(input.indices.length, 'index count', GEOMETRY3D_LIMITS.maxIndices);
    const indices = createIndexArray3D(vertexCount, input.indices.length);
    requireIndices(input.indices, vertexCount, indices);
    geometry.setIndex(indices);
  }
  if (input.normals) {
    if (input.normals.length !== vertexCount * 3) throw new World3DError('WORLD3D_INPUT_INVALID', 'normals');
    geometry.setAttribute('normal', new Attribute3D(Float32Array.from(input.normals), 3));
  } else if (geometry.topology === 'triangles') geometry.computeNormals();
  return geometry;
}
