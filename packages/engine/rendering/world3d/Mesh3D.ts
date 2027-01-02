// SPDX-License-Identifier: Apache-2.0
// Renderable nodes: meshes with optional skinning, morphing and instancing,
// plus bones, skeletons and camera-facing sprites.
import { World3DError, requireCount3D, shareResource3D } from './core3D.js';
import { composeAt3D } from './composeAt3D.js';
import { Geometry3D } from './Geometry3D.js';
import { Material3D, createSpriteMaterial3D } from './Material3D.js';
import { DEFAULT_MORPH_INFLUENCES_3D, MAX_MORPH_INFLUENCES_3D, askManyMorphs3D } from './morphInfluences3D.js';
import type { SpriteMaterialOptions3D } from './Material3D.js';
import {
  box3Empty,
  box3ExpandByPoint,
  mat4Copy,
  mat4Identity,
  mat4Invert,
  mat4Multiply,
  sphereFromBox,
  sphereTransform
} from './math3D.js';
import { Object3D, WORLD3D_LIMITS, afterClone3D, cloneSubtree3D } from './Object3D.js';
import { createQuadGeometry3D } from './primitives3D.js';
import { turnOf3D } from './turn3D.js';

/** The most bones, instances and materials a mesh has. See MAX_MORPH_INFLUENCES_3D for blending. */
export const MESH3D_LIMITS = Object.freeze(
  Object.defineProperty({ maxBones: 1024, maxInstances: 1048576, maxMaterials: 64 } as const, 'maxMorphInfluences', {
    value: MAX_MORPH_INFLUENCES_3D
  })
);

/** A bone of a skeleton. */
export class Bone3D extends Object3D {
  constructor() {
    super('bone');
  }
}

/** Ordered bones with their inverse bind matrices; one instance may drive many meshes. */
export class Skeleton3D {
  readonly bones: readonly Object3D[];
  /** 16 floats per bone: bind-pose mesh space to bone space. */
  readonly inverseBindMatrices: Float32Array;
  /** 16 floats per bone: boneWorld * inverseBind, refreshed by update(). */
  readonly boneMatrices: Float32Array;
  /** Increases on every update(); backends compare it before re-uploading. */
  version = 0;
  #lastFrame = -1;

  constructor(bones: readonly Object3D[], inverseBindMatrices?: Float32Array) {
    requireCount3D(bones.length, 'bones', MESH3D_LIMITS.maxBones);
    if (inverseBindMatrices && inverseBindMatrices.length !== bones.length * 16)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'inverseBindMatrices');
    this.bones = Object.freeze([...bones]);
    this.boneMatrices = new Float32Array(bones.length * 16);
    if (inverseBindMatrices) this.inverseBindMatrices = inverseBindMatrices;
    else {
      // Without explicit data, the current pose becomes the bind pose.
      this.inverseBindMatrices = new Float32Array(bones.length * 16);
      bones.forEach((bone, index) => {
        bone.updateWorldMatrix();
        const view = this.inverseBindMatrices.subarray(index * 16, index * 16 + 16);
        if (!mat4Invert(view, bone.matrixWorld)) mat4Identity(view);
      });
    }
  }
  /** Recompute skinning matrices once per frame id; later calls in the same frame are free. */
  update(frame: number): void {
    if (frame === this.#lastFrame) return;
    this.#lastFrame = frame;
    const bones = this.bones,
      out = this.boneMatrices,
      inverse = this.inverseBindMatrices;
    // Written out in place: a view per bone per frame would be thousands of short-lived objects.
    for (let i = 0; i < bones.length; i++) {
      const o = i * 16,
        a = bones[i]!.matrixWorld;
      const a00 = a[0]!,
        a01 = a[1]!,
        a02 = a[2]!,
        a10 = a[4]!,
        a11 = a[5]!,
        a12 = a[6]!,
        a20 = a[8]!,
        a21 = a[9]!,
        a22 = a[10]!,
        a30 = a[12]!,
        a31 = a[13]!,
        a32 = a[14]!;
      for (let column = 0; column < 4; column++) {
        const c = o + column * 4,
          b0 = inverse[c]!,
          b1 = inverse[c + 1]!,
          b2 = inverse[c + 2]!,
          b3 = inverse[c + 3]!;
        out[c] = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
        out[c + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
        out[c + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
        // Bone and bind matrices are affine, so the last row stays 0 0 0 1.
        out[c + 3] = b3;
      }
    }
    this.version++;
  }
}

/** A geometry drawn with materials, with its morph weights and skeleton. */
export class Mesh3D extends Object3D {
  /** Optional hook the render list calls once per frame before the mesh is culled and sorted. */
  beforeRender?(camera: import('./Camera3D.js').Camera3D): void;
  geometry: Geometry3D;
  /** false leaves the mesh out of ray picking, as for effects whose drawn shape is not their geometry. */
  pickable = true;
  /**
   * The render-list build that last drew this mesh, in a view or into a shadow map, counted as `RenderList3D.builds`
   * counts; 0 before it is first drawn. Render lists and shadow plans write it; a copy starts again at 0.
   */
  lastDrawnBuild = 0;
  /** One material, or one per geometry group addressed by materialIndex. */
  material: Material3D | Material3D[];
  /** Weight per geometry morph target; resized automatically to the target count. */
  morphWeights: Float32Array = new Float32Array(0);
  #maxMorphInfluences: number = DEFAULT_MORPH_INFLUENCES_3D;
  skeleton: Skeleton3D | undefined;
  /** Mesh-space to skeleton-space matrix captured at bind time. */
  readonly bindMatrix = mat4Identity(new Float32Array(16)) as Float32Array;
  readonly #worldSphere = new Float32Array(4);
  #sphereGeometry: Geometry3D | undefined;
  // Whether this is exactly a Mesh3D, and whether its transform keeps the winding: asked for every mesh on every frame.
  #exact = false;
  #windingWorld = -1;
  #winding = true;
  #sphereVersion = -1;
  #sphereWorld = -1;

  constructor(geometry: Geometry3D = new Geometry3D(), material: Material3D | Material3D[] = new Material3D('unlit')) {
    super('mesh');
    this.#exact = new.target === Mesh3D;
    if (!(geometry instanceof Geometry3D)) throw new World3DError('WORLD3D_INPUT_INVALID', 'geometry');
    const list = Array.isArray(material) ? material : [material];
    if (
      list.length === 0 ||
      list.length > MESH3D_LIMITS.maxMaterials ||
      !list.every(item => item instanceof Material3D)
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'material');
    this.geometry = geometry;
    this.material = material;
    this.castShadow = true;
    this.syncMorphWeights();
  }
  get isInstanced(): boolean {
    return false;
  }
  /**
   * True when an instanced draw could stand in for this mesh: it is a plain
   * Mesh3D without skinning or morphing, and its transform is not mirrored.
   * The renderer uses it to fold repeated meshes into one draw.
   */
  get canInstance(): boolean {
    if (!this.#exact || this.skeleton !== undefined || this.geometry.morphTargets.length > 0) return false;
    const version = this.worldVersion;
    if (version !== this.#windingWorld) {
      this.#winding = turnOf3D(this.matrixWorld) > 0;
      this.#windingWorld = version;
    }
    return this.#winding;
  }
  /** Material for a geometry group index, falling back to the first slot. */
  materialAt(index: number): Material3D {
    return Array.isArray(this.material) ? (this.material[index] ?? this.material[0]!) : this.material;
  }
  /**
   * How many morph targets this mesh blends at once: a whole number from 8, the default, to 32. While more targets than
   * that have a weight, the largest weights are drawn and the rest are left out. Above 8 a mesh with more than 8
   * targets is drawn by a shader of its own, chosen by this number and never by how many targets move, so set it when
   * the model is loaded; `preparePipelines` on WebGPU and `preparePrograms` on WebGL2 then have the shader ready.
   * Targets at 0 cost nothing.
   */
  get maxMorphInfluences(): number {
    return this.#maxMorphInfluences;
  }
  set maxMorphInfluences(value: number) {
    if (!Number.isInteger(value) || value < DEFAULT_MORPH_INFLUENCES_3D || value > MAX_MORPH_INFLUENCES_3D)
      throw new World3DError(
        'WORLD3D_INPUT_INVALID',
        'maxMorphInfluences is ' +
          String(value) +
          '; it must be a whole number from ' +
          DEFAULT_MORPH_INFLUENCES_3D +
          ' to ' +
          MAX_MORPH_INFLUENCES_3D
      );
    if (value > DEFAULT_MORPH_INFLUENCES_3D) askManyMorphs3D();
    this.#maxMorphInfluences = value;
  }
  /** Keep the weight array the same length as the geometry's morph target list. */
  syncMorphWeights(): void {
    const count = this.geometry.morphTargets.length;
    if (this.morphWeights.length !== count) {
      const next = new Float32Array(count);
      next.set(this.morphWeights.subarray(0, Math.min(count, this.morphWeights.length)));
      this.morphWeights = next;
    }
  }
  /** Attach a skeleton; the current world matrix becomes the bind matrix. */
  bind(skeleton: Skeleton3D, bindMatrix?: ArrayLike<number>): this {
    this.skeleton = skeleton;
    if (bindMatrix) mat4Copy(this.bindMatrix, bindMatrix);
    else {
      this.updateWorldMatrix();
      mat4Copy(this.bindMatrix, this.matrixWorld);
    }
    return this;
  }
  /**
   * World-space bounding sphere [x, y, z, radius], cached per geometry and
   * world version. Skinned meshes are bounded by their bones instead.
   */
  get worldBoundingSphere(): Float32Array {
    if (this.skeleton) return this.skinnedBounds();
    // Compared as numbers: this runs for every mesh on every frame.
    const geometry = this.geometry,
      // A geometry whose points moved in place (cloth, a rope, a trail) has new bounds without a new structure.
      version = geometry.version * 4294967296 + geometry.boundsVersion,
      world = this.worldVersion;
    if (geometry !== this.#sphereGeometry || version !== this.#sphereVersion || world !== this.#sphereWorld) {
      sphereTransform(this.#worldSphere, geometry.boundingSphere, this.matrixWorld);
      this.#sphereGeometry = geometry;
      this.#sphereVersion = version;
      this.#sphereWorld = world;
    }
    return this.#worldSphere;
  }
  private skinnedBounds(): Float32Array {
    const box = box3Empty(new Float32Array(6));
    for (const bone of this.skeleton!.bones)
      box3ExpandByPoint(box, bone.matrixWorld[12]!, bone.matrixWorld[13]!, bone.matrixWorld[14]!);
    sphereFromBox(this.#worldSphere, box);
    // Pad by the rest-pose radius so skin extending beyond joints stays visible.
    const rest = this.geometry.boundingSphere[3]!;
    if (this.#worldSphere[3]! >= 0 && rest > 0) this.#worldSphere[3]! += rest * 0.5;
    return this.#worldSphere;
  }
  override clone(recursive = true): this {
    return cloneSubtree3D(() => {
      const copy = new Mesh3D(this.geometry, this.material) as this;
      copy.copyFrom(this);
      if (recursive) for (const child of this.children) copy.addChild(child.clone(true));
      return copy;
    });
  }
  protected override copyFrom(source: this): void {
    super.copyFrom(source);
    this.morphWeights = source.morphWeights.slice();
    this.#maxMorphInfluences = source.maxMorphInfluences;
    const skeleton = (this.skeleton = source.skeleton);
    this.bindMatrix.set(source.bindMatrix);
    // Skinned vertices follow the bones, not this node: bones copied in the same clone must drive the copy.
    if (skeleton)
      afterClone3D(copies => {
        if (this.skeleton === skeleton) this.skeleton = copiedSkeleton(skeleton, copies);
      });
  }
}

// The skeleton each source skeleton became in one clone, kept per clone so meshes that shared one still do.
const copiedSkeletons = new WeakMap<ReadonlyMap<Object3D, Object3D>, Map<Skeleton3D, Skeleton3D>>();
/** A skeleton on the copies of the bones a clone copied; the source skeleton itself when it copied none. */
function copiedSkeleton(skeleton: Skeleton3D, copies: ReadonlyMap<Object3D, Object3D>): Skeleton3D {
  let made = copiedSkeletons.get(copies);
  if (!made) copiedSkeletons.set(copies, (made = new Map()));
  let copy = made.get(skeleton);
  if (!copy) {
    let moved = false;
    const bones = skeleton.bones.map(bone => {
      const copied = copies.get(bone);
      if (copied) moved = true;
      return copied ?? bone;
    });
    // The bind data stays shared, as geometry is; the bone list and its matrices belong to the copy.
    copy = moved ? new Skeleton3D(bones, skeleton.inverseBindMatrices) : skeleton;
    made.set(skeleton, copy);
  }
  return copy;
}

const identityRotation = [0, 0, 0, 1] as const;
const scratchScale = new Float32Array(3);
interface InstanceStreamRevisions {
  observed: number;
  matrices: number;
  colors: number;
  /** A bounded, non-consuming log. Each renderer has its own last uploaded revision. */
  edits: number[];
  bulk: number;
}

const EDIT_LIMIT = 64;
const readInstanceStreamRevisions = Symbol('instanceStreamRevisions3D');

/** Changed fields since the two uploaded revisions, or undefined when a full refresh is needed. */
export function instanceEdits3D(
  revisions: Readonly<InstanceStreamRevisions>,
  matrices: number,
  colors: number
): Set<number> | undefined {
  const previous = matrices + colors,
    current = revisions.matrices + revisions.colors;
  if (previous < revisions.bulk || current - previous > EDIT_LIMIT) return;
  const fields = new Set<number>();
  for (let i = previous + 1; i <= current; i++) fields.add(revisions.edits[i % EDIT_LIMIT]!);
  return fields;
}

/** Reconcile legacy bulk edits before a renderer checks either instance stream. */
export function instanceStreamRevisions3D(mesh: InstancedMesh3D): Readonly<InstanceStreamRevisions> {
  return mesh[readInstanceStreamRevisions]();
}

/**
 * How many of a mesh's instances are drawn, bounded, picked and saved: `count` as a whole number from 0 to `capacity`,
 * and no more than the instance matrices and colors hold. A larger count, `Infinity` included, counts as `capacity`, a
 * fraction as its whole part, and a negative value or `NaN` as 0; a caller may assign a shorter `instanceColors`, and
 * the rows past its end are not drawn. `count` stays a plain field, as it always was, so every reader takes it through
 * this one function.
 */
export function activeInstances3D(mesh: InstancedMesh3D): number {
  const count = mesh.count,
    colors = mesh.instanceColors,
    held = Math.min(
      Math.floor(mesh.instanceMatrices.length / 16),
      colors ? Math.floor(colors.length / mesh.instanceColorSize) : Number.POSITIVE_INFINITY
    );
  return count > 0 ? Math.min(Math.trunc(count), mesh.capacity, held) : 0;
}

/** Draw one geometry many times in a single call with per-instance transforms and colors. */
export class InstancedMesh3D extends Mesh3D {
  readonly capacity: number;
  /**
   * Number of instances drawn; at most `capacity`. It keeps what is written: a draw, the bounds and picking take a
   * larger value as `capacity`, a fraction as its whole part, and a negative value or `NaN` as 0, and they stop at the
   * last row `instanceColors` holds.
   */
  count: number;
  /** 16 floats per instance, relative to this node. */
  readonly instanceMatrices: Float32Array;
  /** Optional linear RGB (or RGBA) per instance, created on first setColorAt(). */
  instanceColors: Float32Array | undefined;
  /** Components per instance color: 3 for RGB, 4 when instances also carry opacity. */
  readonly instanceColorSize: 3 | 4;
  /** Bump after editing instance arrays directly. */
  instanceVersion = 1;
  readonly #streamRevisions: InstanceStreamRevisions = { observed: 1, matrices: 1, colors: 1, edits: [], bulk: 2 };
  /** Multiplies each instance's bounding radius, for instances that move beyond the geometry, such as animated ones. */
  boundsScale = 1;
  #boundsVersion = 0;
  #boundsCount = -1;
  #boundsGeometry: unknown = undefined;
  #boundsShape = -1;
  readonly #instanceSphere = new Float32Array(4);

  constructor(
    geometry: Geometry3D,
    material: Material3D | Material3D[],
    capacity: number,
    instanceColorSize: 3 | 4 = 3
  ) {
    super(geometry, material);
    if (instanceColorSize !== 3 && instanceColorSize !== 4)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'instanceColorSize');
    this.instanceColorSize = instanceColorSize;
    this.capacity = requireCount3D(capacity, 'capacity', MESH3D_LIMITS.maxInstances);
    this.count = this.capacity;
    this.instanceMatrices = new Float32Array(this.capacity * 16);
    // The new stream is zero-filled. Only the four diagonal elements need writing.
    for (let at = 0; at < this.instanceMatrices.length; at += 16) {
      this.instanceMatrices[at] =
        this.instanceMatrices[at + 5] =
        this.instanceMatrices[at + 10] =
        this.instanceMatrices[at + 15] =
          1;
    }
  }
  override get isInstanced(): boolean {
    return true;
  }
  setMatrixAt(index: number, matrix: ArrayLike<number>): void {
    if (!Number.isSafeInteger(index) || index < 0 || index >= this.capacity)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'instance index');
    for (let i = 0; i < 16; i++) this.instanceMatrices[index * 16 + i] = matrix[i]!;
    this.touchInstanceStream('matrices', index);
  }
  setTransformAt(
    index: number,
    position: ArrayLike<number>,
    quaternion: ArrayLike<number> = identityRotation,
    scale: ArrayLike<number> | number = 1
  ): void {
    if (!Number.isSafeInteger(index) || index < 0 || index >= this.capacity)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'instance index');
    const s =
      typeof scale === 'number' ? ((scratchScale[0] = scratchScale[1] = scratchScale[2] = scale), scratchScale) : scale;
    composeAt3D(this.instanceMatrices, index * 16, position, quaternion, s);
    this.touchInstanceStream('matrices', index);
  }
  setColorAt(index: number, r: number, g: number, b: number, a = 1): void {
    if (!Number.isSafeInteger(index) || index < 0 || index >= this.capacity)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'instance index');
    const size = this.instanceColorSize,
      colors = (this.instanceColors ??= new Float32Array(this.capacity * size).fill(1));
    colors[index * size] = r;
    colors[index * size + 1] = g;
    colors[index * size + 2] = b;
    if (size === 4) colors[index * size + 3] = a;
    this.touchInstanceStream('colors', index);
  }

  [readInstanceStreamRevisions](): InstanceStreamRevisions {
    const revisions = this.#streamRevisions;
    if (revisions.observed !== this.instanceVersion) {
      revisions.observed = this.instanceVersion;
      revisions.matrices++;
      revisions.colors++;
      revisions.bulk = revisions.matrices + revisions.colors;
    }
    return revisions;
  }

  private touchInstanceStream(stream: 'matrices' | 'colors', index: number): void {
    // A raw write can precede a narrow setter before either stream reaches a renderer.
    const revisions = this[readInstanceStreamRevisions]();
    revisions.observed = ++this.instanceVersion;
    revisions[stream]++;
    // One revision per setter. A raw revision advances both streams and invalidates earlier sparse history.
    revisions.edits[(revisions.matrices + revisions.colors) % EDIT_LIMIT] = index * 2 + (stream === 'colors' ? 1 : 0);
  }
  /** Sphere enclosing every instance, in world space. */
  override get worldBoundingSphere(): Float32Array {
    const sphere = this.#instanceSphere;
    const shape = this.geometry.version * 4294967296 + this.geometry.boundsVersion,
      active = activeInstances3D(this);
    if (
      this.#boundsVersion !== this.instanceVersion ||
      this.#boundsCount !== active ||
      this.#boundsGeometry !== this.geometry ||
      this.#boundsShape !== shape
    ) {
      const base = this.geometry.boundingSphere,
        box = box3Empty(new Float32Array(6)),
        m = this.instanceMatrices;
      let radius = 0;
      for (let i = 0; i < active; i++) {
        const o = i * 16,
          x = base[0]!,
          y = base[1]!,
          z = base[2]!;
        box3ExpandByPoint(
          box,
          m[o]! * x + m[o + 4]! * y + m[o + 8]! * z + m[o + 12]!,
          m[o + 1]! * x + m[o + 5]! * y + m[o + 9]! * z + m[o + 13]!,
          m[o + 2]! * x + m[o + 6]! * y + m[o + 10]! * z + m[o + 14]!
        );
        const scale = Math.sqrt(
          Math.max(
            m[o]! ** 2 + m[o + 1]! ** 2 + m[o + 2]! ** 2,
            m[o + 4]! ** 2 + m[o + 5]! ** 2 + m[o + 6]! ** 2,
            m[o + 8]! ** 2 + m[o + 9]! ** 2 + m[o + 10]! ** 2
          )
        );
        radius = Math.max(radius, base[3]! * scale * this.boundsScale);
      }
      sphereFromBox(this.localSphere, box);
      if (this.localSphere[3]! >= 0) this.localSphere[3]! += radius;
      this.#boundsVersion = this.instanceVersion;
      this.#boundsCount = active;
      this.#boundsGeometry = this.geometry;
      this.#boundsShape = shape;
    }
    return sphereTransform(sphere, this.localSphere, this.matrixWorld) as Float32Array;
  }
  private readonly localSphere = new Float32Array(4);
  override clone(): this {
    const copy = new InstancedMesh3D(this.geometry, this.material, this.capacity, this.instanceColorSize) as this;
    copy.copyFrom(this);
    copy.count = this.count;
    copy.instanceMatrices.set(this.instanceMatrices);
    if (this.instanceColors) copy.instanceColors = this.instanceColors.slice();
    return copy;
  }
}

let sharedQuad: Geometry3D | undefined;
/** Camera-facing textured quad. Scale the node to size it; all sprites share one quad geometry. */
export class Sprite3D extends Mesh3D {
  constructor(material: Material3D = createSpriteMaterial3D()) {
    super((sharedQuad ??= shareResource3D(createQuadGeometry3D())), material);
    this.castShadow = false;
    this.receiveShadow = false;
  }
  override get worldBoundingSphere(): Float32Array {
    // A billboard may rotate to any orientation: bound it by its diagonal.
    const sphere = super.worldBoundingSphere;
    return sphere;
  }
  override clone(): this {
    const copy = new Sprite3D(this.material as Material3D) as this;
    copy.copyFrom(this);
    return copy;
  }
}
/** Makes a sprite: a picture that always faces the camera. */
export function createSprite3D(options: SpriteMaterialOptions3D = {}): Sprite3D {
  return new Sprite3D(createSpriteMaterial3D(options));
}

/** One detached, exclusively owned part. Geometry, textures and materials may still be shared. */
export interface CharacterPart3D {
  readonly node: Object3D;
  /** Attach a rigid prop in this named bone's local space. */
  readonly joint?: string;
  /** Bind a single mesh to the live skeleton, without recapturing the animated pose. */
  readonly skin?: boolean;
  /** Bind pose in skeleton space. Defaults to the mesh's saved bind matrix. */
  readonly bindMatrix?: ArrayLike<number>;
  /** Supply the authored bone order to reject an incompatible skeleton. */
  readonly jointNames?: readonly string[];
  /** Slots to conceal while this part is visible. */
  readonly hide?: readonly string[];
  /** Return a detached part to its owner, including abandoned loads. */
  release?(): void;
}

/** A null part removes the slot. Loaders can stop expensive work early when cancelled() becomes true. */
export type CharacterSource3D =
  | CharacterPart3D
  | null
  | ((request: {
      readonly slot: string;
      cancelled(): boolean;
    }) => CharacterPart3D | null | PromiseLike<CharacterPart3D | null>);

/** Slot changes commit together. They resolve false when superseded and reject on failure. */
export interface CharacterAssembly3D {
  /** Last synchronous error from a release hook. Cleanup never changes the outcome of a swap. */
  readonly lastReleaseError: unknown;
  get(slot: string): Object3D | undefined;
  equip(slot: string, source: CharacterSource3D): Promise<boolean>;
  apply(changes: Readonly<Record<string, CharacterSource3D>>): Promise<boolean>;
  /** Cancel pending loads and detach every part. Does not dispose the skeleton or shared resources. */
  dispose(): void;
}

interface WornPart {
  node: Object3D;
  parent: Object3D;
  visible: boolean;
  hide: readonly string[];
  release: CharacterPart3D['release'];
  skin?: { mesh: Mesh3D; previous: Skeleton3D | undefined; original: Float32Array; bind: Float32Array };
}

const slotLimit = 128;
function invalidPart(reason: string): never {
  throw new World3DError('WORLD3D_INPUT_INVALID', 'character ' + reason);
}
function checkSlot(name: string): void {
  if (typeof name !== 'string' || !name.trim() || name.length > WORLD3D_LIMITS.maxNameLength) invalidPart('slot');
}
function under(node: Object3D, root: Object3D): boolean {
  for (let cursor: Object3D | undefined = node; cursor; cursor = cursor.parent) if (cursor === root) return true;
  return false;
}

// Check influences once on arrival. Even a zero-weight lane can be indexed in a vertex shader.
function checkSkin(mesh: Mesh3D, skeleton: Skeleton3D, part: CharacterPart3D): NonNullable<WornPart['skin']> {
  const order = part.jointNames;
  if (
    order &&
    (!Array.isArray(order) ||
      order.length !== skeleton.bones.length ||
      skeleton.bones.some((bone, i) => bone.name !== order[i]))
  )
    invalidPart('bone order');
  const g = mesh.geometry,
    j = g.getAttribute('joints'),
    w = g.getAttribute('weights');
  if (
    g.isDisposed ||
    !j ||
    !w ||
    j.itemSize !== 4 ||
    w.itemSize !== 4 ||
    j.normalized ||
    !g.vertexCount ||
    j.count !== g.vertexCount ||
    w.count !== j.count
  )
    invalidPart('skin attributes');
  const unit =
    !w.normalized || w.data instanceof Float32Array
      ? 1
      : w.data instanceof Uint8Array
        ? 255
        : w.data instanceof Uint16Array
          ? 65535
          : w.data instanceof Int8Array
            ? 127
            : w.data instanceof Int16Array
              ? 32767
              : 4294967295;
  for (let i = 0; i < j.count * 4; i += 4) {
    let total = 0;
    for (let lane = i; lane < i + 4; lane++) {
      const index = j.data[lane]!,
        weight = w.data[lane]!;
      if (!Number.isInteger(index) || index < 0 || index >= skeleton.bones.length || !(weight >= 0 && weight <= unit))
        invalidPart('skin influence');
      total += weight;
    }
    if (Math.abs(total / unit - 1) > 0.0001) invalidPart('weight sum');
  }
  const matrix = part.bindMatrix ?? mesh.bindMatrix;
  if (matrix.length !== 16) invalidPart('bind matrix');
  const bind = Float32Array.from(matrix);
  if (!bind.every(Number.isFinite) || !mat4Invert(new Float32Array(16), bind)) invalidPart('bind matrix');
  return { mesh, previous: mesh.skeleton, original: mesh.bindMatrix.slice(), bind };
}

// A hidden layer does not hide another one. Evaluate covering layers first, regardless of load order.
function layerVisibility(outfit: ReadonlyMap<string, WornPart>): Map<string, boolean> {
  const covers = new Map<string, string[]>(),
    visible = new Map<string, boolean>(),
    visiting = new Set<string>();
  for (const [name, part] of outfit)
    for (const key of part.hide) {
      let above = covers.get(key);
      if (!above) covers.set(key, (above = []));
      above.push(name);
    }
  function visit(name: string): boolean {
    const known = visible.get(name);
    if (known !== undefined) return known;
    if (visiting.has(name)) invalidPart('hide cycle');
    visiting.add(name);
    let show = outfit.get(name)!.visible;
    for (const parent of covers.get(name) ?? []) if (visit(parent)) show = false;
    visiting.delete(name);
    visible.set(name, show);
    return show;
  }
  for (const name of outfit.keys()) visit(name);
  return visible;
}
function detachPart(item: WornPart): void {
  item.node.removeFromParent();
  item.node.visible = item.visible;
  if (item.skin) {
    item.skin.mesh.skeleton = item.skin.previous;
    item.skin.mesh.bindMatrix.set(item.skin.original);
  }
}
// A loaded node has one owner even while a sibling is still loading. A returned lease is spent.
// Reuse pooled nodes with a fresh part descriptor.
const reservedParts = new WeakSet<Object3D>();
const returnedParts = new WeakSet<CharacterPart3D>();

/** Assemble clothing and props on one existing character. No per-frame work or additional skeleton is required. */
export function createCharacterAssembly3D(root: Object3D, skeleton: Skeleton3D): CharacterAssembly3D {
  function checkRig() {
    if (
      !(root instanceof Object3D) ||
      !(skeleton instanceof Skeleton3D) ||
      !skeleton.bones.length ||
      !skeleton.inverseBindMatrices.every(Number.isFinite) ||
      skeleton.bones.some(bone => !(bone instanceof Object3D) || !under(bone, root))
    )
      invalidPart('skeleton');
  }
  checkRig();
  let disposed = false,
    worn = new Map<string, WornPart>();
  let lastReleaseError: unknown;
  const pending = new Map<string, () => void>();
  function giveBack(part: CharacterPart3D): void {
    reservedParts.delete(part.node);
    if (part.release) {
      returnedParts.add(part);
      try {
        part.release();
      } catch (error) {
        lastReleaseError = error;
      }
    }
  }
  function prepare(part: CharacterPart3D): WornPart {
    const node = part.node;
    if (!(node instanceof Object3D) || node.parent || under(root, node)) invalidPart('detached part');
    let parent = root;
    if (part.joint !== undefined) {
      checkSlot(part.joint);
      const matches = skeleton.bones.filter(bone => bone.name === part.joint);
      if (matches.length !== 1 || part.skin) invalidPart('joint');
      parent = matches[0]!;
    }
    if (!part.skin && (part.bindMatrix !== undefined || part.jointNames !== undefined)) invalidPart('missing skin');
    const hide = part.hide ?? [];
    if (!Array.isArray(hide) || hide.length > slotLimit) invalidPart('hide');
    for (const key of hide) checkSlot(key);
    const item: WornPart = { node, parent, visible: node.visible, hide: [...hide], release: () => giveBack(part) };
    if (part.skin) {
      if (!(node instanceof Mesh3D)) invalidPart('skin mesh');
      item.skin = checkSkin(node, skeleton, part);
    }
    return item;
  }
  async function apply(changes: Readonly<Record<string, CharacterSource3D>>): Promise<boolean> {
    if (disposed) invalidPart('disposed');
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) invalidPart('changes');
    const entries = Object.entries(changes);
    if (entries.length > slotLimit) invalidPart('slots');
    for (const [slot] of entries) checkSlot(slot);
    let cancelled = false,
      finished = false,
      signal!: () => void;
    const stopped = new Promise<null>(resolve => {
      signal = () => resolve(null);
    });
    const cancel = () => {
      cancelled = true;
      signal();
    };
    for (const [slot] of entries) {
      pending.get(slot)?.();
      pending.set(slot, cancel);
    }
    const incoming: CharacterPart3D[] = [];
    let published = false;
    async function load([slot, source]: [string, CharacterSource3D]): Promise<CharacterPart3D | null> {
      const part =
        typeof source === 'function' ? await source({ slot, cancelled: () => cancelled || disposed }) : source;
      if (part === null) return null;
      if (!part || !(part.node instanceof Object3D) || part.node.parent || under(root, part.node))
        invalidPart('detached part');
      if (reservedParts.has(part.node) || returnedParts.has(part)) invalidPart('duplicate node');
      reservedParts.add(part.node);
      if (finished || cancelled || disposed) giveBack(part);
      else incoming.push(part);
      return part;
    }
    try {
      // Each resolved part is claimed immediately. Cancellation can complete before a slow loader returns.
      const results = await Promise.race([Promise.all(entries.map(load)), stopped]);
      if (!results || cancelled || disposed) return false;
      checkRig();
      const next = new Map(worn),
        previous: WornPart[] = [],
        fresh: WornPart[] = [];
      results.forEach((result, i) => {
        const slot = entries[i]![0],
          old = worn.get(slot);
        if (old) previous.push(old);
        if (result === null) next.delete(slot);
        else {
          if (!result) invalidPart('source');
          const item = prepare(result);
          next.set(slot, item);
          fresh.push(item);
        }
      });
      if (next.size > slotLimit) invalidPart('slots');
      const visibility = layerVisibility(next);
      if (cancelled || disposed) return false;
      // Keep all old nodes attached until the last incoming node has passed the scene's hierarchy checks.
      try {
        for (const item of fresh) {
          item.parent.addChild(item.node);
          if (item.skin) item.skin.mesh.bind(skeleton, item.skin.bind);
          if (cancelled || disposed) {
            for (const other of fresh) detachPart(other);
            return false;
          }
        }
      } catch (error) {
        for (const item of fresh) detachPart(item);
        throw error;
      }
      for (const item of previous) detachPart(item);
      for (const [key, show] of visibility) next.get(key)!.node.visible = show;
      worn = next;
      published = true;
      for (const old of previous) old.release?.();
      return true;
    } catch (error) {
      if (cancelled || disposed) return false;
      cancelled = true;
      throw error;
    } finally {
      finished = true;
      for (const [slot] of entries) if (pending.get(slot) === cancel) pending.delete(slot);
      if (!published) for (const part of incoming) giveBack(part);
    }
  }
  return {
    get lastReleaseError() {
      return lastReleaseError;
    },
    get: slot => worn.get(slot)?.node,
    equip: async (slot, source) => {
      checkSlot(slot);
      return apply({ [slot]: source });
    },
    apply,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const cancel of pending.values()) cancel();
      pending.clear();
      const all = worn;
      worn = new Map();
      for (const item of all.values()) detachPart(item);
      for (const item of all.values()) item.release?.();
    }
  };
}

// Picking and draw compaction share this live-row mask without importing playback.
const liveRows = new WeakMap<InstancedMesh3D, Set<number>>();

export function liveCrowdRows3D(mesh: InstancedMesh3D): ReadonlySet<number> | undefined {
  return liveRows.get(mesh);
}

export function setCrowdLive3D(mesh: InstancedMesh3D, index: number, live: boolean): void {
  let active = liveRows.get(mesh);
  if (live) {
    if (!active) liveRows.set(mesh, (active = new Set()));
    active.add(index);
  } else if (active?.delete(index) && active.size === 0) liveRows.delete(mesh);
}
