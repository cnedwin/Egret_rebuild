// SPDX-License-Identifier: Apache-2.0
// Backend-neutral frame preparation: refresh transforms, cull against the
// camera frustum, gather lights and produce sorted draw items. Item records
// are pooled so a steady scene allocates nothing per frame. Two things keep
// large scenes cheap: when the same items are visible as in the frame before,
// their sorted order is kept instead of sorted again; and runs of plain meshes
// that share a geometry and a material are handed to the backend as one
// instanced draw.
import { worldRenderSphere3D } from './AnimationTexture3D.js';
import type { Camera3D } from './Camera3D.js';
import { nextRenderBuild3D, renderBuilds3D, World3DError } from './core3D.js';
import {
  type DetailView3D,
  beginDetailView3D,
  detailSubjects3D,
  detailTier3D,
  largeProjection3D,
  reflectionObservers3D
} from './detail3D.js';
import type { Geometry3D } from './Geometry3D.js';
import { Lod3D, ScreenLayer3D, chooseLod3D, terrainLodHooks3D } from './helpers3D.js';
import { LIGHT3D_LIMITS, Light3D } from './Light3D.js';
import type { MassView3D } from './massCull3D.js';
import { MassInstances3D, eachMassDraw3D, massSource3D } from './MassInstances3D.js';
import type { Material3D } from './Material3D.js';
import { frustumIntersectsSphere } from './math3D.js';
import { InstancedMesh3D, Mesh3D } from './Mesh3D.js';
import type { Object3D, Scene3D } from './Object3D.js';

/** One thing to draw: its mesh, geometry and material, its range, its depth and order. */
export interface RenderItem3D {
  mesh: Mesh3D;
  geometry: Geometry3D;
  material: Material3D;
  /** First index (or vertex) and count of the range to draw. */
  start: number;
  count: number;
  /** View-space distance along the camera axis; larger is farther. */
  depth: number;
  /** Drawn before blended items, and the mesh's render order: kept on the item so sorting need not look them up. */
  opaque?: boolean;
  order?: number;
  /** What else must match for meshes to share an instanced draw: layers, receiving shadows, being instanceable at all. */
  group?: number;
  /** For one level of a mass of instances: what the view shows of it. */
  mass?: MassView3D | undefined;
  /** Twice the level, and 1 more for its instances that are fading. */
  massPart?: number;
}

/**
 * A later beforeRender hook may change a mesh already in the list. Read the geometry's validated
 * count again before uploading, including for shadow draws assembled outside the color list.
 */
export function requireDrawRange3D({ geometry, start, count }: RenderItem3D): void {
  const available = geometry.drawCount;
  if (start === 0 && count === available) return;
  const unit = geometry.index ? 'index' : 'vertex';
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(count) || count < 0)
    throw new World3DError('WORLD3D_INPUT_INVALID', `${unit} draw start and count must be non-negative integers`);
  if (count > available - start)
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      `${unit} draw from ${start} with count ${count} exceeds ${available}`
    );
  // A subrange can begin at any element. Only the count must form whole primitives.
  const size = geometry.topology === 'triangles' ? 3 : geometry.topology === 'lines' ? 2 : 1;
  const tail = count % size;
  if (tail)
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      `incomplete ${size === 3 ? 'triangle' : 'line'} at ${unit} ${start + count - tail} in draw range`
    );
}

/** What building a render list counted: nodes visited, culled, and lights dropped. */
export interface RenderStats3D {
  visited: number;
  culled: number;
  /** Point and spot lights past the renderer's limits that the last build left out. */
  lightsDropped: number;
}

function compareOpaque(a: RenderItem3D, b: RenderItem3D): number {
  // Group by material, then geometry, to minimize state changes; draw near
  // objects first within a group so early depth rejection saves shading.
  return (
    a.order! - b.order! ||
    a.material.id - b.material.id ||
    a.geometry.id - b.geometry.id ||
    a.start - b.start ||
    a.depth - b.depth
  );
}
function compareTransparent(a: RenderItem3D, b: RenderItem3D): number {
  // The parts of one mesh share its depth and id; their first index orders them, whatever order the groups were added in.
  return a.mesh.renderOrder - b.mesh.renderOrder || b.depth - a.depth || a.mesh.id - b.mesh.id || a.start - b.start;
}

/** Internal stand-in for ordinary draws. Its instance matrices are the original world transforms. */
export class AutoBatchMesh3D extends InstancedMesh3D {}

// A secondary view can use a different cached terrain level. Keep its bounds and
// depth caster on this list, while the color item still identifies the original mesh.
class TerrainView3D extends Mesh3D {
  readonly members: readonly [Mesh3D];
  constructor(source: Mesh3D, geometry: Geometry3D) {
    super(geometry, source.material);
    this.members = [source];
  }
  override get worldVersion(): number {
    return this.members[0].worldVersion;
  }
}

/** Point a pooled record at nothing; it is filled again before it is next read. */
function forget(item: RenderItem3D): void {
  item.mesh = undefined!;
  item.geometry = undefined!;
  item.material = undefined!;
  item.mass = undefined;
}

interface Batch {
  mesh: InstancedMesh3D;
  geometry: Geometry3D;
  material: Material3D;
  role: number;
  frame: number;
  stamp: number;
}
function opaqueMaterial(material: Material3D): boolean {
  return !(material.isTransparent || material.transmission > 0);
}
function foldable(material: Material3D): boolean {
  return (
    !material.billboard &&
    !material.screenSpace &&
    !material.wireframe &&
    // The storage an extension reads of each draw belongs to its mesh.
    !material.extension?.program.drawData.length
  );
}

/** Whether a representative draw can acquire a matrix-only batch when enough meshes enter view. */
export function canAutoInstance3D(mesh: Mesh3D, material: Material3D, shadow: boolean): boolean {
  return (
    mesh.canInstance &&
    foldable(material) &&
    (shadow ? !Array.isArray(mesh.material) && material.id < 4194304 : opaqueMaterial(material))
  );
}

/** What a camera sees, sorted for drawing: opaque and transparent items, shadow casters and lights. */
export class RenderList3D {
  readonly opaque: RenderItem3D[] = [];
  readonly transparent: RenderItem3D[] = [];
  /** Visible-to-light meshes; shadow passes cull these against each light volume. */
  readonly shadowCasters: Mesh3D[] = [];
  readonly directionalLights: Light3D[] = [];
  readonly pointLights: Light3D[] = [];
  readonly spotLights: Light3D[] = [];
  /**
   * Point lights past the eight a frame lights directly, nearest first: they are lit through the tiled light
   * list instead, each only where its range reaches. Lights with no range are not among them.
   */
  readonly tiledPointLights: Light3D[] = [];
  /** Whether lights past the eight go to the tiled list (the renderer sets this) or are dropped. */
  tiledLights = true;
  /** Summed ambient radiance, plus hemisphere sky and ground radiance. */
  readonly ambient = new Float32Array(3);
  readonly hemisphereSky = new Float32Array(3);
  readonly hemisphereGround = new Float32Array(3);
  readonly stats: RenderStats3D = { visited: 0, culled: 0, lightsDropped: 0 };
  /**
   * Runs of at least this many plain meshes with the same geometry and
   * material are drawn as one instanced draw; shadow casters are grouped the
   * same way. 0 draws every mesh on its own.
   */
  autoInstanceThreshold = 8;
  /** Whether the renderer draws the pictures of impostors; without them the coarsest model stands in their place. */
  impostors = true;
  /** Set while the pass writes how far things moved: a mesh that moved is drawn on its own, as a batch cannot say so. */
  motion: { moved(mesh: Mesh3D): boolean } | undefined;
  /** How many instanced draws automatic instancing made in the last build, and how many meshes they stand for. */
  readonly instancing = { batches: 0, meshes: 0 };
  #pool: RenderItem3D[] = [];
  // Opaque items in sorted order, before runs are folded into instanced draws.
  readonly #sorted: RenderItem3D[] = [];
  #same = true;
  #lastUsed = -1;
  readonly #batches = new Map<number, Batch[]>();
  readonly #batchItems: RenderItem3D[] = [];
  #batchItemsUsed = 0;
  #collectShadows = true;
  readonly #casters: Mesh3D[] = [];
  readonly #members: Mesh3D[] = [];
  readonly #kinds: number[] = [];
  readonly #sizes: number[] = [];
  readonly #casterGroups = new Map<number, Mesh3D[]>();
  // Every lit point and spot light found this build, before the nearest are kept.
  readonly #pointFound: Light3D[] = [];
  readonly #spotFound: Light3D[] = [];
  readonly #scores: number[] = [];
  #used = 0;
  // Pool records and batch items up to these counts may still hold meshes from an earlier build.
  #held = 0;
  #batchHeld = 0;
  // The members each shadow-casting stand-in of this build draws for.
  readonly #casterMembers = new Map<Mesh3D, readonly Mesh3D[]>();
  #frame = 0;
  #build = 0;
  #choosesLevels = true;
  #lodScale = 1;
  #detail: DetailView3D | undefined;
  #subjects: ReturnType<typeof detailSubjects3D.get>;
  #observer: ReturnType<typeof reflectionObservers3D.get>;
  #terrainViews: WeakMap<Mesh3D, TerrainView3D> | undefined;

  /**
   * How many times render lists have been built, counting every list, so a mesh's stamp compares across renderers.
   * Each build takes the next number; see `Mesh3D.lastDrawnBuild`.
   */
  static get builds(): number {
    return renderBuilds3D();
  }
  /** Monotonic frame id, used to update each skeleton once per frame. */
  get frame(): number {
    return this.#frame;
  }
  /** The number `RenderList3D.builds` gave this list's latest build, 0 before the first. */
  get lastBuild(): number {
    return this.#build;
  }
  /**
   * Record that this build drew `mesh`, as a shadow pass does for each caster it draws. A stand-in that draws many
   * meshes as one records each of them.
   */
  stampDrawn(mesh: Mesh3D): void {
    const members = this.#casterMembers.get(mesh);
    if (!members) mesh.lastDrawnBuild = this.#build;
    else for (let i = 0; i < members.length; i++) members[i]!.lastDrawnBuild = this.#build;
  }

  build(
    scene: Scene3D,
    camera: Camera3D,
    filter?: { readonly layerMask: number; readonly hidden: readonly Object3D[] },
    collectShadows = true
  ): void {
    // A shadow-free pass still visits meshes and chooses LOD, but needs no shadow-only instance batches.
    this.#collectShadows = collectShadows;
    this.#override = scene.overrideMaterial && !scene.overrideMaterial.isDisposed ? scene.overrideMaterial : undefined;
    this.#frame++;
    this.#build = nextRenderBuild3D();
    // A reflection, or a camera that leaves the choice to another, draws its own levels without choosing them.
    this.#choosesLevels = filter === undefined && camera.choosesLevels;
    const tier = detailTier3D(this);
    this.#lodScale = tier === 'low' ? 1.6 : tier === 'medium' ? 1.25 : 1;
    this.#detail = tier === 'high' ? undefined : beginDetailView3D(this, camera);
    this.#casterMembers.clear();
    this.#used = 0;
    this.#same = true;
    this.#batchItemsUsed = 0;
    this.instancing.batches = this.instancing.meshes = 0;
    this.opaque.length = this.transparent.length = this.shadowCasters.length = this.#casters.length = 0;
    this.directionalLights.length = this.pointLights.length = this.spotLights.length = 0;
    this.ambient.fill(0);
    this.hemisphereSky.fill(0);
    this.hemisphereGround.fill(0);
    this.stats.visited = this.stats.culled = this.stats.lightsDropped = 0;
    scene.updateWorldMatrices();
    camera.updateViewMatrices();
    this.#pointFound.length = this.#spotFound.length = 0;
    this.#subjects = this.#detail && detailSubjects3D.get(scene);
    this.#observer = filter && reflectionObservers3D.get(filter);
    if (filter && this.#observer) reflectionObservers3D.delete(filter);
    try {
      this.visit(scene, camera, filter?.layerMask ?? camera.layerMask, filter?.hidden);
    } finally {
      this.#observer = undefined;
      this.#subjects = undefined;
    }
    this.tiledPointLights.length = 0;
    this.keepLights(
      this.#pointFound,
      this.pointLights,
      LIGHT3D_LIMITS.maxPoint,
      camera,
      this.tiledLights ? this.tiledPointLights : undefined
    );
    this.keepLights(this.#spotFound, this.spotLights, LIGHT3D_LIMITS.maxSpot, camera);
    // The same items as last frame, in the same roles: last frame's order still groups them by material and geometry.
    if (!this.#same || this.#used !== this.#lastUsed) {
      const sorted = this.#sorted,
        pool = this.#pool;
      sorted.length = 0;
      for (let i = 0; i < this.#used; i++) if (pool[i]!.opaque) sorted.push(pool[i]!);
      sorted.sort(compareOpaque);
    }
    this.#lastUsed = this.#used;
    this.transparent.sort(compareTransparent);
    this.fold();
    this.groupCasters();
    this.release();
    if (this.#frame % 256 === 0) this.retire();
  }
  /**
   * Let go of what earlier builds held and this one does not: pooled records keep their objects, so a steady scene
   * allocates nothing, but no longer point at meshes, geometries and materials that may have left the scene.
   */
  private release(): void {
    const pool = this.#pool,
      items = this.#batchItems;
    for (let i = this.#used; i < this.#held; i++) forget(pool[i]!);
    for (let i = this.#batchItemsUsed; i < this.#batchHeld; i++) forget(items[i]!);
    this.#held = this.#used;
    this.#batchHeld = this.#batchItemsUsed;
    this.#members.length = 0;
    // Without folding, the caster groups are not refilled; empty them here instead.
    if (!(this.autoInstanceThreshold > 1)) for (const list of this.#casterGroups.values()) list.length = 0;
  }
  /** Copy the sorted opaque items out, replacing each long enough run of like meshes with one instanced item. */
  private fold(): void {
    const sorted = this.#sorted,
      out = this.opaque,
      least = this.autoInstanceThreshold;
    if (!(least > 1)) {
      for (let i = 0; i < sorted.length; i++) out.push(sorted[i]!);
      return;
    }
    const members = this.#members,
      kinds = this.#kinds,
      sizes = this.#sizes;
    for (let i = 0; i < sorted.length; ) {
      // A span: neighbours in sorted order that draw the same range of the same geometry with the same material.
      const first = sorted[i]!;
      let end = i + 1;
      while (end < sorted.length) {
        const next = sorted[end]!;
        if (
          next.material !== first.material ||
          next.geometry !== first.geometry ||
          next.start !== first.start ||
          next.count !== first.count ||
          next.order !== first.order
        )
          break;
        end++;
      }
      if (end - i < least || !foldable(first.material)) {
        for (; i < end; i++) out.push(sorted[i]!);
        continue;
      }
      // Within a span, meshes fold together only when layers and shadow reception match and each can be instanced.
      let kindCount = 0;
      for (let k = i; k < end; k++) {
        const group = sorted[k]!.group!;
        let at = 0;
        while (at < kindCount && kinds[at] !== group) at++;
        if (at === kindCount) {
          kinds[kindCount] = group;
          sizes[kindCount] = 0;
          kindCount++;
        }
        sizes[at] = sizes[at]! + 1;
      }
      for (let kind = 0; kind < kindCount; kind++) {
        const group = kinds[kind]!;
        if (group < 8589934592 || sizes[kind]! < least) continue;
        members.length = 0;
        let lead: RenderItem3D | undefined;
        for (let k = i; k < end; k++)
          if (sorted[k]!.group === group) {
            members.push(sorted[k]!.mesh);
            lead ??= sorted[k]!;
          }
        const batch = this.batch(
          first.geometry,
          first.material,
          lead!.mesh.receiveShadow ? 1 : 0,
          members.length,
          k => members[k]!
        );
        // Layers travel with the stand-in: outlines and masks select meshes by them.
        batch.mesh.castShadow = false;
        batch.mesh.layers = lead!.mesh.layers;
        let item = this.#batchItems[this.#batchItemsUsed];
        if (!item)
          this.#batchItems[this.#batchItemsUsed] = item = {
            mesh: batch.mesh,
            geometry: first.geometry,
            material: first.material,
            start: first.start,
            count: first.count,
            depth: lead!.depth,
            opaque: true,
            order: first.order!,
            group
          };
        else {
          item.mesh = batch.mesh;
          item.geometry = first.geometry;
          item.material = first.material;
          item.start = first.start;
          item.count = first.count;
          item.depth = lead!.depth;
          item.order = first.order!;
          item.group = group;
        }
        this.#batchItemsUsed++;
        out.push(item);
        this.instancing.batches++;
        this.instancing.meshes += members.length;
        sizes[kind] = -1;
      }
      // What was not folded keeps its front-to-back order.
      for (let k = i; k < end; k++) {
        const group = sorted[k]!.group!;
        let at = 0;
        while (kinds[at] !== group) at++;
        if (sizes[at] !== -1) out.push(sorted[k]!);
      }
      i = end;
    }
  }
  /** Shadow casters that share a geometry and a material are drawn into the shadow maps as one instanced mesh. */
  private groupCasters(): void {
    const casters = this.#casters,
      out = this.shadowCasters,
      least = this.autoInstanceThreshold,
      groups = this.#casterGroups;
    if (!(least > 1)) {
      for (let i = 0; i < casters.length; i++) out.push(casters[i]!);
      return;
    }
    for (const list of groups.values()) list.length = 0;
    for (let i = 0; i < casters.length; i++) {
      const mesh = casters[i]!,
        material = mesh.material;
      if (Array.isArray(material) || !canAutoInstance3D(mesh, material, true)) {
        out.push(mesh);
        continue;
      }
      const key = mesh.geometry.id * 4194304 + material.id;
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push(mesh);
    }
    for (const list of groups.values()) {
      if (list.length === 0) continue;
      if (list.length < least) {
        for (let i = 0; i < list.length; i++) out.push(list[i]!);
        continue;
      }
      const batch = this.batch(list[0]!.geometry, list[0]!.material as Material3D, 2, list.length, k => list[k]!);
      batch.mesh.castShadow = true;
      this.#casterMembers.set(batch.mesh, list);
      out.push(batch.mesh);
    }
  }
  /** The instanced stand-in for a run of meshes, with their world matrices as its instances. */
  private batch(
    geometry: Geometry3D,
    material: Material3D,
    role: number,
    count: number,
    at: (index: number) => Mesh3D
  ): Batch {
    const key = geometry.id * 4194304 + (material.id % 4194304);
    let slots = this.#batches.get(key);
    if (!slots) this.#batches.set(key, (slots = []));
    // One stand-in per role (receiving shadows or not, casting) and per run within a frame.
    let found: Batch | undefined;
    for (const slot of slots)
      if (
        slot.role === role &&
        slot.frame !== this.#frame &&
        slot.material === material &&
        slot.geometry === geometry
      ) {
        found = slot;
        break;
      }
    if (!found || found.mesh.capacity < count) {
      const capacity = Math.max(16, 2 ** Math.ceil(Math.log2(count)));
      const mesh = new AutoBatchMesh3D(geometry, material, capacity);
      mesh.name = 'auto-instances';
      mesh.pickable = false;
      mesh.frustumCulled = false;
      if (found) {
        found.mesh = mesh;
        found.stamp = -1;
      } else slots.push((found = { mesh, geometry, material, role, frame: 0, stamp: -1 }));
    }
    found.frame = this.#frame;
    const mesh = found.mesh;
    mesh.receiveShadow = role === 1;
    // Rewrite the matrices only when a member changed or moved since they were last written.
    let stamp = count;
    for (let k = 0; k < count; k++) {
      const member = at(k);
      stamp = (Math.imul(stamp, 31) + member.id + Math.imul(member.worldVersion, 131)) | 0;
    }
    if (stamp !== found.stamp || mesh.count !== count) {
      const matrices = mesh.instanceMatrices;
      for (let k = 0; k < count; k++) matrices.set(at(k).matrixWorld, k * 16);
      mesh.count = count;
      mesh.instanceVersion++;
      found.stamp = stamp;
    }
    return found;
  }
  /** Forget stand-ins that have not been used for a while. */
  private retire(): void {
    for (const [key, slots] of this.#batches) {
      for (let i = slots.length - 1; i >= 0; i--) if (this.#frame - slots[i]!.frame > 256) slots.splice(i, 1);
      if (slots.length === 0) this.#batches.delete(key);
    }
    for (const [key, list] of this.#casterGroups) if (list.length === 0) this.#casterGroups.delete(key);
  }
  private visit(
    object: Object3D,
    camera: Camera3D,
    layerMask: number,
    hidden: readonly Object3D[] | undefined,
    shown = object.visible,
    subject = false
  ): void {
    this.#observer?.observe(object);
    if (!shown || hidden?.includes(object)) return;
    if (this.#subjects && !subject) subject = object === this.#subjects.followed || this.#subjects.taps.has(object);
    if (object instanceof Lod3D) {
      const scale = subject ? 1 : this.#lodScale;
      const eye = camera.matrixWorld;
      const x = eye[12]!,
        y = eye[13]!,
        z = eye[14]!;
      if (this.#choosesLevels) {
        if (scale === 1 || object.select !== Lod3D.prototype.select) object.select(x, y, z, camera);
        else chooseLod3D(object, x, y, z, camera, scale, true, this.#detail!.near);
      } else {
        // Draw the level that suits this camera and leave the levels' visibility as the choosing camera set it.
        const index =
          scale === 1 || object.levelFor !== Lod3D.prototype.levelFor
            ? object.levelFor(x, y, z, camera)
            : chooseLod3D(object, x, y, z, camera, scale, false, this.#detail!.near);
        const levels = object.levels,
          chosen = levels[index]?.object;
        for (const child of object.children) {
          if (child === chosen) this.visit(child, camera, layerMask, hidden, true, subject);
          else if (!levels.some(level => level.object === child))
            this.visit(child, camera, layerMask, hidden, child.visible, subject);
        }
        return;
      }
    }
    if (object.kind === 'mesh') this.addMesh(object as Mesh3D, camera, layerMask, subject);
    else if (object.kind === 'light') this.addLight(object as Light3D);
    const children = object.children;
    for (let i = 0; i < children.length; i++)
      this.visit(children[i]!, camera, layerMask, hidden, children[i]!.visible, subject);
  }
  private addLight(light: Light3D): void {
    const intensity = light.intensity;
    if (!(intensity > 0)) return;
    const color = light.color;
    switch (light.lightType) {
      case 'ambient':
        for (let i = 0; i < 3; i++) this.ambient[i]! += color[i]! * intensity;
        break;
      case 'hemisphere':
        for (let i = 0; i < 3; i++) {
          this.hemisphereSky[i]! += color[i]! * intensity;
          this.hemisphereGround[i]! += light.groundColor[i]! * intensity;
        }
        break;
      case 'directional':
        if (this.directionalLights.length < LIGHT3D_LIMITS.maxDirectional) this.directionalLights.push(light);
        break;
      case 'point':
        this.#pointFound.push(light);
        break;
      case 'spot':
        this.#spotFound.push(light);
        break;
    }
  }
  /**
   * Keeps at most `limit` of the lights found, the ones that matter most to the camera: a light that reaches
   * what the camera sees before one that does not, then the brightest at the camera's distance. A point light
   * reaches when its range takes in the camera; a spot light when its lit cone, cut off at its range, meets the
   * camera's frustum. A light that casts a shadow, or has no range, counts as reaching. Kept lights stay in scene
   * order, so a frame with no more lights than the limit is unchanged.
   */
  private keepLights(
    found: readonly Light3D[],
    kept: Light3D[],
    limit: number,
    camera: Camera3D,
    rest?: Light3D[]
  ): void {
    if (found.length <= limit) {
      for (let i = 0; i < found.length; i++) kept.push(found[i]!);
      return;
    }
    const eye = camera.matrixWorld,
      scores = this.#scores;
    scores.length = found.length;
    for (let i = 0; i < found.length; i++) {
      const light = found[i]!,
        m = light.matrixWorld,
        dx = m[12]! - eye[12]!,
        dy = m[13]! - eye[13]!,
        dz = m[14]! - eye[14]!,
        distanceSq = dx * dx + dy * dy + dz * dz,
        c = light.color,
        brightness = light.intensity * Math.max(c[0]!, c[1]!, c[2]!),
        reaches =
          light.castShadow ||
          light.range <= 0 ||
          (light.lightType === 'spot' ? this.coneMeetsView(light, camera) : distanceSq <= light.range * light.range);
      // Reaching lights score above every other; within each group, brightness falls off with distance squared.
      scores[i] = (reaches ? 1 : 0) + Math.min(0.999999, brightness / (1 + distanceSq) / (1 + brightness));
    }
    const threshold = scores.slice().sort((a, b) => b - a)[limit - 1]!;
    // Keep everything above the threshold, then lights equal to it in scene order until the limit is met.
    let above = 0;
    for (let i = 0; i < found.length; i++) if (scores[i]! > threshold) above++;
    let ties = limit - above;
    const others: number[] = [];
    for (let i = 0; i < found.length; i++) {
      const score = scores[i]!;
      if (score > threshold || (score === threshold && ties-- > 0)) kept.push(found[i]!);
      else if (rest && found[i]!.range > 0) others.push(i);
    }
    if (rest) {
      // The rest, best first, up to what the tiled list holds.
      others.sort((a, b) => scores[b]! - scores[a]!);
      for (const i of others) {
        if (rest.length >= LIGHT3D_LIMITS.maxTiledPoint) break;
        rest.push(found[i]!);
      }
    }
    this.stats.lightsDropped += found.length - limit - (rest?.length ?? 0);
  }
  readonly #coneSphere = new Float32Array(4);
  /**
   * Whether a spot light's lit cone, cut off at its range, can light anything in the camera's frustum: the smallest
   * sphere around the cone is tested against the frustum's planes. The sphere is a little larger than the cone, so a
   * cone that only grazes the frustum may count as meeting it, never the other way.
   */
  private coneMeetsView(light: Light3D, camera: Camera3D): boolean {
    const m = light.matrixWorld,
      range = light.range,
      // Lights shine along their local negative Z axis; the cone's half angle is clamped as the frame block clamps it.
      length = Math.hypot(m[8]!, m[9]!, m[10]!) || 1,
      half = Math.min(Math.max(light.angle, 0.001), Math.PI / 2),
      cos = Math.cos(half);
    // A narrow cone fits a sphere through its apex and rim; a wide one, the sphere around its rim's circle.
    const along = half <= Math.PI / 4 ? range / (2 * cos) : range * cos,
      radius = half <= Math.PI / 4 ? along : range * Math.sin(half),
      sphere = this.#coneSphere;
    sphere[0] = m[12]! - (m[8]! / length) * along;
    sphere[1] = m[13]! - (m[9]! / length) * along;
    sphere[2] = m[14]! - (m[10]! / length) * along;
    sphere[3] = radius;
    return frustumIntersectsSphere(camera.frustum, sphere);
  }
  private prepareMesh(
    mesh: Mesh3D,
    camera: Camera3D,
    prepare: NonNullable<Mesh3D['beforeRender']>,
    subject: boolean
  ): Mesh3D {
    const terrain = this.#choosesLevels && this.#lodScale === 1 ? undefined : terrainLodHooks3D.get(mesh);
    if (!terrain || prepare !== terrain) {
      prepare.call(mesh, camera);
      return mesh;
    }
    const selected = terrain(camera, subject ? 1 : this.#lodScale, this.#choosesLevels, this.#detail?.near);
    if (selected === mesh.geometry) return mesh;
    const views = (this.#terrainViews ??= new WeakMap<Mesh3D, TerrainView3D>());
    let view = views.get(mesh);
    if (!view) {
      view = new TerrainView3D(mesh, selected);
      views.set(mesh, view);
    }
    view.matrixWorld.set(mesh.matrixWorld);
    view.geometry = selected;
    view.material = mesh.material;
    view.frustumCulled = mesh.frustumCulled;
    view.layers = mesh.layers;
    if (this.#collectShadows && mesh.castShadow) this.#casterMembers.set(view, view.members);
    return view;
  }
  private addMesh(mesh: Mesh3D, camera: Camera3D, layerMask: number, subject: boolean): void {
    if (mesh instanceof MassInstances3D) return this.addMass(mesh, camera, layerMask);
    // Meshes that build their geometry on demand (batches, camera-facing lines) do it here.
    const prepare = mesh.beforeRender;
    const shape = prepare ? this.prepareMesh(mesh, camera, prepare, subject) : mesh;
    const geometry = shape.geometry;
    if (geometry.isDisposed || geometry.drawCount === 0) return;
    this.stats.visited++;
    if (mesh.skeleton) mesh.skeleton.update(this.#frame);
    if (mesh instanceof ScreenLayer3D && mesh.autoUpdate) mesh.refreshSource();
    // Too far to be seen: neither drawn nor casting a shadow.
    if (mesh.cullDistance < Infinity) {
      const bounds = worldRenderSphere3D(shape);
      if (bounds && bounds[3]! >= 0) {
        const eye = camera.matrixWorld,
          away = Math.hypot(bounds[0]! - eye[12]!, bounds[1]! - eye[13]!, bounds[2]! - eye[14]!) - bounds[3]!;
        if (away > mesh.cullDistance) {
          this.stats.culled++;
          return;
        }
      }
    }
    if (this.#collectShadows && mesh.castShadow) this.#casters.push(shape);
    if ((mesh.layers & layerMask) === 0) return;
    const sphere = worldRenderSphere3D(shape);
    if (mesh.frustumCulled && sphere && sphere[3]! >= 0 && !frustumIntersectsSphere(camera.frustum, sphere)) {
      this.stats.culled++;
      return;
    }
    mesh.lastDrawnBuild = this.#build;
    // Use the batch origin when no posed bound is available.
    const sortOrigin = sphere ?? mesh.matrixWorld,
      offset = sphere ? 0 : 12;
    const view = camera.viewMatrix;
    const depth = -(
      view[2]! * sortOrigin[offset]! +
      view[6]! * sortOrigin[offset + 1]! +
      view[10]! * sortOrigin[offset + 2]! +
      view[14]!
    );
    const protectedDepth =
      this.#detail &&
      (subject ||
        !sphere ||
        mesh.skeleton ||
        geometry.morphTargets.length ||
        largeProjection3D(camera, sphere, this.#detail.near, mesh, depth))
        ? Math.max(0.000001, camera.near, depth + (sphere?.[3] ?? Infinity))
        : 0;
    const groups = geometry.groups;
    if (Array.isArray(mesh.material) && groups.length > 0) {
      for (let i = 0; i < groups.length; i++) {
        const group = groups[i]!;
        this.push(
          mesh,
          geometry,
          mesh.materialAt(group.materialIndex),
          group.start,
          group.count,
          depth,
          protectedDepth
        );
      }
    } else this.push(mesh, geometry, mesh.materialAt(0), 0, geometry.drawCount, depth, protectedDepth);
  }
  /** A mass of instances: an item for each level the camera sees, and one more for those of it that are fading. */
  private addMass(mesh: MassInstances3D, camera: Camera3D, layerMask: number): void {
    const source = massSource3D(mesh),
      eye = camera.matrixWorld;
    mesh.beforeRender?.(camera);
    this.stats.visited++;
    const sphere = mesh.worldBoundingSphere;
    if (!(sphere[3]! >= 0)) return;
    if (
      mesh.cullDistance < Infinity &&
      Math.hypot(sphere[0]! - eye[12]!, sphere[1]! - eye[13]!, sphere[2]! - eye[14]!) - sphere[3]! > mesh.cullDistance
    ) {
      this.stats.culled++;
      return;
    }
    // A material that stands in for all others does not draw the pictures of an impostor.
    if (!source.begin(eye, this.#lodScale, this.#override !== undefined || !this.impostors)) return;
    if (this.#collectShadows && mesh.castShadow) this.#casters.push(mesh);
    if ((mesh.layers & layerMask) === 0) return;
    if (mesh.frustumCulled && !frustumIntersectsSphere(camera.frustum, sphere)) {
      this.stats.culled++;
      return;
    }
    const seen = source.collect(0, camera.viewProjectionMatrix);
    if (seen.rangeCount === 0) {
      this.stats.culled++;
      return;
    }
    mesh.lastDrawnBuild = this.#build;
    const view = camera.viewMatrix,
      depth = -(view[2]! * sphere[0]! + view[6]! * sphere[1]! + view[10]! * sphere[2]! + view[14]!);
    eachMassDraw3D(mesh, seen, (geometry, material, start, count, part) =>
      // What stands nearest keeps its fine maps on a low quality tier.
      this.push(mesh, geometry, material, start, count, depth, part < 2 && this.#detail ? camera.near : 0, seen, part)
    );
  }
  #override: Material3D | undefined;
  private push(
    mesh: Mesh3D,
    geometry: Geometry3D,
    own: Material3D,
    start: number,
    count: number,
    depth: number,
    protectedDepth: number,
    mass?: MassView3D,
    massPart = 0
  ): void {
    // An invisible material still hides its mesh when the scene overrides materials.
    if (!own.visible) return;
    const material = this.#override ?? own;
    if (!material.visible || material.isDisposed || count === 0) return;
    if (protectedDepth && this.#detail) {
      this.#detail.materials.set(material, this.#detail.frame);
      if (
        this.#collectShadows &&
        mesh.castShadow &&
        this.#choosesLevels &&
        !material.screenSpace &&
        !material.billboard
      )
        this.#detail.shadowDepth = Math.max(protectedDepth, this.#detail.shadowDepth);
    }
    // A transmitting surface shows what was drawn before it, so it waits for the opaque pass like blended ones.
    const opaque = opaqueMaterial(material),
      order = mesh.renderOrder;
    // Layers are a 32-bit mask; the two flags ride above it.
    const group =
      (mesh.layers >>> 0) +
      (mesh.receiveShadow ? 4294967296 : 0) +
      (opaque && mesh.canInstance && !this.motion?.moved(mesh) ? 8589934592 : 0);
    let item = this.#pool[this.#used];
    if (!item) {
      this.#pool[this.#used] = item = {
        mesh,
        geometry,
        material,
        start,
        count,
        depth,
        opaque,
        order,
        group,
        mass,
        massPart
      };
      this.#same = false;
    } else {
      if (
        item.mesh !== mesh ||
        item.material !== material ||
        item.geometry !== geometry ||
        item.start !== start ||
        item.count !== count ||
        item.opaque !== opaque ||
        item.order !== order ||
        item.group !== group
      )
        this.#same = false;
      item.mesh = mesh;
      item.geometry = geometry;
      item.material = material;
      item.start = start;
      item.count = count;
      item.depth = depth;
      item.opaque = opaque;
      item.order = order;
      item.group = group;
      item.mass = mass;
      item.massPart = massPart;
    }
    this.#used++;
    if (!opaque) this.transparent.push(item);
  }
  /** Drop pooled references so retired scene content can be collected. */
  clear(): void {
    this.#pool = [];
    this.#used = this.#held = this.#batchHeld = this.#batchItemsUsed = 0;
    this.#lastUsed = -1;
    this.#sorted.length = this.#casters.length = this.#batchItems.length = this.#members.length = 0;
    this.#batches.clear();
    this.#terrainViews = undefined;
    this.#casterGroups.clear();
    this.#casterMembers.clear();
    this.opaque.length = this.transparent.length = this.shadowCasters.length = 0;
    this.directionalLights.length = this.pointLights.length = this.spotLights.length = 0;
    this.tiledPointLights.length = 0;
    this.#pointFound.length = this.#spotFound.length = 0;
  }
}
