// SPDX-License-Identifier: Apache-2.0
// Debug and authoring helpers: line geometries for grids, axes and bounds,
// plus level-of-detail switching by distance or by size on screen.
import { largeProjection3D, protectSize3D } from './detail3D.js';
import { Camera3D } from './Camera3D.js';
import { World3DError, requireCount3D, requireFinite3D, requirePositive3D, shareResource3D } from './core3D.js';
import { Attribute3D, Geometry3D } from './Geometry3D.js';
import { mat4Multiply } from './math3D.js';
import { Material3D } from './Material3D.js';
import type { ColorInput3D } from './Material3D.js';
import { InstancedMesh3D, MESH3D_LIMITS, Mesh3D } from './Mesh3D.js';
import { createPlaneGeometry3D } from './primitives3D.js';
import { Texture3D } from './Texture3D.js';
import type { TextureSource3D } from './Texture3D.js';
import { Object3D, cloneSubtree3D } from './Object3D.js';

function lineGeometry(positions: number[], colors?: number[]): Geometry3D {
  const geometry = new Geometry3D();
  geometry.topology = 'lines';
  geometry.setAttribute('position', new Attribute3D(new Float32Array(positions), 3));
  if (colors) geometry.setAttribute('color', new Attribute3D(new Float32Array(colors), 3));
  return geometry;
}

/** Square grid of lines on the XZ plane, centered at the origin. */
export function createGridGeometry3D(size = 10, divisions = 10): Geometry3D {
  requirePositive3D(size, 'size');
  const count = requireCount3D(divisions, 'divisions', 4096);
  if (count < 1) throw new World3DError('WORLD3D_INPUT_INVALID', 'divisions');
  const half = size / 2,
    step = size / count,
    positions: number[] = [];
  for (let i = 0; i <= count; i++) {
    const k = -half + i * step;
    positions.push(-half, 0, k, half, 0, k, k, 0, -half, k, 0, half);
  }
  return lineGeometry(positions);
}
/** Three colored segments from the origin along +X (red), +Y (green) and +Z (blue). */
export function createAxesGeometry3D(length = 1): Geometry3D {
  requirePositive3D(length, 'length');
  return lineGeometry(
    [0, 0, 0, length, 0, 0, 0, 0, 0, 0, length, 0, 0, 0, 0, 0, 0, length],
    [1, 0.05, 0.05, 1, 0.05, 0.05, 0.05, 1, 0.05, 0.05, 1, 0.05, 0.1, 0.25, 1, 0.1, 0.25, 1]
  );
}
/** The twelve edges of an axis-aligned box given as [minX, minY, minZ, maxX, maxY, maxZ]. */
export function createBoxEdgesGeometry3D(box: ArrayLike<number>): Geometry3D {
  if (!box || box.length !== 6) throw new World3DError('WORLD3D_INPUT_INVALID', 'box');
  const x0 = box[0]!,
    y0 = box[1]!,
    z0 = box[2]!,
    x1 = box[3]!,
    y1 = box[4]!,
    z1 = box[5]!;
  const corners = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1]
  ];
  const edges = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7],
    positions: number[] = [];
  for (const index of edges) positions.push(...corners[index]!);
  return lineGeometry(positions);
}
/** Unlit line or point material; pair it with a 'lines', 'line-strip' or 'points' geometry. */
export function createLineMaterial3D(color: ColorInput3D = 0xffffff, vertexColors = false): Material3D {
  const material = new Material3D('unlit', { color, vertexColors });
  material.fog = false;
  return material;
}
/** Ready-made grid node for editors and debug views. */
export function createGridHelper3D(size = 10, divisions = 10, color: ColorInput3D = 0x808080): Mesh3D {
  const mesh = new Mesh3D(createGridGeometry3D(size, divisions), createLineMaterial3D(color));
  mesh.castShadow = false;
  mesh.name = 'grid-helper';
  return mesh;
}
/** Ready-made axes node colored X red, Y green, Z blue. */
export function createAxesHelper3D(length = 1): Mesh3D {
  const mesh = new Mesh3D(createAxesGeometry3D(length), createLineMaterial3D(0xffffff, true));
  mesh.castShadow = false;
  mesh.name = 'axes-helper';
  return mesh;
}

/**
 * Shows exactly one child depending on the distance to the camera. Levels are
 * kept sorted by distance. An automatic render may shift the thresholds for its current detail tier.
 * Levels added with addScreenLevel() are chosen instead by the share of the
 * view's height the group covers, which follows the camera's field of view and
 * zoom as well as its distance.
 */
export class Lod3D extends Object3D {
  readonly #levels: { object: Object3D; distance: number; screenSize?: number }[] = [];
  /** Index of the level shown by the last select(), or -1 before the first. */
  currentLevel = -1;
  /**
   * Radius, in the group's own units, of the sphere around its origin whose size on screen chooses levels added with
   * addScreenLevel(). Undefined (the default) takes the smallest such sphere that holds the meshes of the first level.
   */
  radius: number | undefined;
  /**
   * The band around each threshold, as a share of it from 0 to 1, inside which select() keeps the level it showed
   * last, so a group near a threshold does not switch back and forth: with 0.1, a level that starts at 20 units is
   * taken beyond 21 and left again inside 19. Undefined (the default) is no band for distance levels, as before, and
   * 0.1 for screen levels.
   */
  hysteresis: number | undefined;
  constructor() {
    super('object');
  }
  get levels(): readonly { readonly object: Object3D; readonly distance: number; readonly screenSize?: number }[] {
    return this.#levels;
  }
  /** Show `object` once the camera is at least `distance` world units away. */
  addLevel(object: Object3D, distance = 0): this {
    if (!(distance >= 0) || !Number.isFinite(distance)) throw new World3DError('WORLD3D_INPUT_INVALID', 'distance');
    if (this.#levels[0]?.screenSize !== undefined)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'levels: all by distance or all by screen size');
    requireCount3D(this.#levels.length + 1, 'levels', 32);
    this.addChild(object);
    this.#levels.push({ object, distance });
    this.#levels.sort((a, b) => a.distance - b.distance);
    return this;
  }
  /**
   * Show `object` once the group covers at most `screenSize` of the view's height: the height of the sphere of
   * `radius` around its origin over the height the view shows at its distance. The first, most detailed level shows
   * whenever the group is larger than the next level's share, so 1 suits it. A group's levels are all added by
   * distance or all by screen size.
   */
  addScreenLevel(object: Object3D, screenSize = 1): this {
    if (typeof screenSize !== 'number' || !(screenSize > 0) || !Number.isFinite(screenSize))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'screenSize');
    if (this.#levels.length > 0 && this.#levels[0]!.screenSize === undefined)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'levels: all by distance or all by screen size');
    requireCount3D(this.#levels.length + 1, 'levels', 32);
    this.addChild(object);
    this.#levels.push({ object, distance: 0, screenSize });
    this.#levels.sort((a, b) => b.screenSize! - a.screenSize!);
    return this;
  }
  /**
   * The share of the view's height the group covers for a camera at world position (x, y, z) that projects as
   * `camera` does: the radius times the projection's vertical scale, divided by the distance in a perspective view.
   * An orthographic view shows the group at one size from any distance.
   */
  screenSizeFor(x: number, y: number, z: number, camera: Camera3D): number {
    if (!(camera instanceof Camera3D)) throw new World3DError('WORLD3D_INPUT_INVALID', 'camera');
    const radius = this.radius;
    if (radius !== undefined && (!(radius >= 0) || !Number.isFinite(radius)))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'radius');
    camera.updateProjectionMatrix();
    const m = this.matrixWorld,
      p = camera.projectionMatrix;
    const scale = Math.max(
      Math.hypot(m[0]!, m[1]!, m[2]!),
      Math.hypot(m[4]!, m[5]!, m[6]!),
      Math.hypot(m[8]!, m[9]!, m[10]!)
    );
    const extent = (radius === undefined ? this.#measuredRadius() : radius * scale) * Math.abs(p[5]!);
    if (p[11] === 0) return extent;
    const distance = Math.hypot(x - m[12]!, y - m[13]!, z - m[14]!);
    return distance > 0 ? extent / distance : extent > 0 ? Infinity : 0;
  }
  /**
   * The index of the level for a camera at world position (x, y, z), without showing it and without the band; -1
   * without levels. Screen levels need the `camera` whose projection the view uses.
   */
  levelFor(x: number, y: number, z: number, camera?: Camera3D): number {
    return chooseLod3D(this, x, y, z, camera, 1, false);
  }
  /**
   * Pick the level for a camera at world position (x, y, z): show it, hide the others and set `currentLevel`. Near a
   * threshold the band of `hysteresis` keeps the level shown last.
   */
  select(x: number, y: number, z: number, camera?: Camera3D): void {
    chooseLod3D(this, x, y, z, camera, 1, true);
  }
  /** The smallest sphere about the group's origin that holds the meshes of the first level. */
  #measuredRadius(): number {
    const m = this.matrixWorld;
    let radius = 0;
    this.#levels[0]?.object.traverse(node => {
      if (!(node instanceof Mesh3D)) return;
      const sphere = node.worldBoundingSphere;
      if (sphere[3]! >= 0)
        radius = Math.max(
          radius,
          Math.hypot(sphere[0]! - m[12]!, sphere[1]! - m[13]!, sphere[2]! - m[14]!) + sphere[3]!
        );
    });
    return radius;
  }
  override clone(): this {
    return cloneSubtree3D(() => {
      const copy = new Lod3D() as this;
      copy.copyFrom(this);
      copy.radius = this.radius;
      copy.hysteresis = this.hysteresis;
      for (const level of this.#levels)
        if (level.screenSize === undefined) copy.addLevel(level.object.clone(true), level.distance);
        else copy.addScreenLevel(level.object.clone(true), level.screenSize);
      return copy;
    });
  }
}

/** One authored distance level. The object can be a stable parent for asynchronously prepared meshes. */
export interface SparseLodLevel3D {
  readonly source: number;
  readonly object: Object3D;
  readonly distance: number;
  /** False until this object's contents are drawable. Defaults to true. */
  readonly ready?: boolean;
}

/** A request belongs to one group and one uninterrupted demand for a source. Keep the original object. */
export interface SparseLodRequest3D {
  readonly source: number;
}

class SparseSelection {
  readonly sources: number[] = [];
  readonly ready: boolean[] = [];
  wanted = -1;
  pending: SparseLodRequest3D | undefined;

  choose(index: number, current: number, show: boolean): number {
    if (show) {
      if (index !== this.wanted) this.pending = undefined;
      this.wanted = index;
      if (!this.ready[index]) this.pending ??= Object.freeze({ source: this.sources[index]! });
    }
    if (this.ready[index]) return index;
    // Retain the last drawable level across even a large camera jump. Before the first choice,
    // prefer a finer ready source, then the first coarser one. At least one must be ready.
    if (this.ready[current]) return current;
    for (let i = index - 1; i >= 0; --i) if (this.ready[i]) return i;
    return this.ready.indexOf(true, index + 1);
  }
}
const sparseSelections = new WeakMap<Lod3D, SparseSelection>();

/**
 * Distance levels whose original source numbers can have gaps. Supply distinct objects in increasing
 * source and distance order starting at zero. At least one must be drawable. The loader owns the
 * contents and lifetime of each object. Keep the level roots attached and collision shapes separate.
 */
export class SparseLod3D extends Lod3D {
  readonly #state = new SparseSelection();

  constructor(levels: readonly SparseLodLevel3D[]) {
    super();
    if (!Array.isArray(levels) || !levels.length) throw new World3DError('WORLD3D_INPUT_INVALID', 'levels');
    requireCount3D(levels.length, 'levels', 32);
    const { sources, ready } = this.#state;
    const objects = new Set<Object3D>();
    let previous = -1;
    for (const level of levels) {
      if (
        !level ||
        !(level.object instanceof Object3D) ||
        level.object.kind === 'scene' ||
        objects.has(level.object) ||
        !Number.isSafeInteger(level.source) ||
        !Number.isFinite(level.distance) ||
        (sources.length
          ? level.source <= sources[sources.length - 1]! || level.distance <= previous
          : level.source !== 0 || level.distance !== 0) ||
        (level.ready !== undefined && typeof level.ready !== 'boolean')
      )
        throw new World3DError('WORLD3D_INPUT_INVALID', 'sparse level');
      previous = level.distance;
      objects.add(level.object);
      sources.push(level.source);
      ready.push(level.ready !== false);
    }
    const first = ready.indexOf(true);
    if (first < 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'no drawable level');
    // Validate the complete plan before reparenting any object.
    for (const [i, level] of levels.entries()) {
      super.addLevel(level.object, level.distance);
      level.object.visible = i === first;
    }
    sparseSelections.set(this, this.#state);
  }

  override addLevel(_object: Object3D, _distance = 0): this {
    throw new World3DError('WORLD3D_INPUT_INVALID', 'sparse levels are fixed');
  }
  override addScreenLevel(_object: Object3D, _screenSize = 1): this {
    throw new World3DError('WORLD3D_INPUT_INVALID', 'sparse levels are fixed');
  }

  /** Greatest authored source number at or below the requested number, regardless of readiness. */
  sourceFor(source: number): number {
    requireCount3D(source, 'source', Number.MAX_SAFE_INTEGER);
    const { sources } = this.#state;
    for (let i = sources.length - 1; i > 0; --i) if (sources[i]! <= source) return sources[i]!;
    return 0;
  }
  /** The source actually shown, or -1 before selection. The inherited currentLevel is its compact index. */
  get currentSource(): number {
    return this.#state.sources[this.currentLevel] ?? -1;
  }
  /** The main view's desired source, or -1 before selection. */
  get wantedSource(): number {
    return this.#state.sources[this.#state.wanted] ?? -1;
  }
  get pending(): SparseLodRequest3D | undefined {
    return this.#state.pending;
  }
  /** Mark a prepared object drawable on the next selection. Stale or foreign requests do nothing. */
  commit(request: SparseLodRequest3D): boolean {
    if (!this.cancel(request)) return false;
    this.#state.ready[this.#state.wanted] = true;
    return true;
  }
  /** Forget a load. The next selection can request the same source with a fresh ticket. */
  cancel(request: SparseLodRequest3D): boolean {
    if (!this.#state.pending || this.#state.pending !== request) return false;
    this.#state.pending = undefined;
    return true;
  }
  /** Mark a ready source unavailable. Never remove the current or only drawable level. Frees no resources. */
  evict(source: number): boolean {
    const { sources, ready } = this.#state;
    const i = sources.indexOf(source);
    if (!ready[i] || i === this.currentLevel || !ready.some((value, j) => value && j !== i)) return false;
    ready[i] = false;
    if (this.currentLevel < 0) {
      const first = ready.indexOf(true);
      for (const [j, level] of this.levels.entries()) level.object.visible = j === first;
    }
    return true;
  }
  override clone(): this {
    return cloneSubtree3D(() => {
      const copy = new SparseLod3D(
        this.levels.map((level, i) => ({
          source: this.#state.sources[i]!,
          distance: level.distance,
          object: level.object.clone(true),
          ready: this.#state.ready[i]!
        }))
      ) as this;
      copy.copyFrom(this);
      copy.radius = this.radius;
      copy.hysteresis = this.hysteresis;
      return copy;
    });
  }
}

// Only remember a shifted choice. A different renderer or a manual selection must never
// keep a stale level just because the camera falls inside the new threshold's band.
const shownScale3D = new WeakMap<Lod3D, number>();

/** A secondary view chooses without the band and never writes the level, visibility or scale. */
export function chooseLod3D(
  lod: Lod3D,
  x: number,
  y: number,
  z: number,
  camera: Camera3D | undefined,
  scale: number,
  show: boolean,
  near?: WeakSet<object>
): number {
  const levels = lod.levels;
  if (levels.length === 0) return -1;
  const screen = levels[0]!.screenSize !== undefined;
  if (screen && !camera) throw new World3DError('WORLD3D_INPUT_INVALID', 'camera');
  // Reuse the existing screen measurement, which can include a whole authored subtree.
  // Distance groups get no extra traversal. An unbounded group keeps its authored thresholds.
  const size = screen ? lod.screenSizeFor(x, y, z, camera!) : 0;
  if (scale > 1 && camera && near) {
    const first = levels[0]!.object;
    if (screen) {
      // Screen thresholds use radial distance. A subject near the side of a wide view
      // can cover much more than that, so use its axial depth for protection alone.
      let coverage = size;
      if (camera.projectionKind === 'perspective') {
        const m = lod.matrixWorld,
          v = camera.viewMatrix;
        const depth = -(v[2]! * m[12]! + v[6]! * m[13]! + v[10]! * m[14]! + v[14]!);
        const distance = Math.hypot(x - m[12]!, y - m[13]!, z - m[14]!);
        coverage = depth > 0 ? (size * distance) / depth : Infinity;
      }
      if (protectSize3D(near, lod, coverage)) scale = 1;
    } else if (
      !(first instanceof Mesh3D) ||
      first.numChildren ||
      first.skeleton ||
      first.isInstanced ||
      first.geometry.morphTargets.length ||
      first.beforeRender ||
      largeProjection3D(camera, first.worldBoundingSphere, near, lod)
    )
      scale = 1;
  }
  const previous = show ? (shownScale3D.get(lod) ?? 1) : 1;
  const sparse = sparseSelections.get(lod);
  // Anchor the band to intent while loading. A distant fallback must not move the threshold.
  const from = show && previous === scale ? (sparse?.wanted ?? lod.currentLevel) : -1;
  const band = lod.hysteresis ?? (screen ? 0.1 : 0),
    half = from >= 0 && from < levels.length && band > 0 ? Math.min(band, 1) / 2 : 0;
  // Cross the next threshold earlier, without skipping a level or rewriting authored values.
  let chosen = 0;
  if (screen) {
    for (let i = 1; i < levels.length; i++)
      if (size / scale <= levels[i]!.screenSize! * (i <= from ? 1 + half : 1 - half)) chosen = i;
  } else {
    const m = lod.matrixWorld,
      distance = Math.hypot(x - m[12]!, y - m[13]!, z - m[14]!) * scale;
    for (let i = 1; i < levels.length; i++)
      if (distance >= levels[i]!.distance * (i <= from ? 1 - half : 1 + half)) chosen = i;
  }
  if (sparse) chosen = sparse.choose(chosen, lod.currentLevel, show);
  if (show) {
    for (let i = 0; i < levels.length; i++) levels[i]!.object.visible = i === chosen;
    lod.currentLevel = chosen;
    if (scale !== previous) {
      if (scale === 1) shownScale3D.delete(lod);
      else shownScale3D.set(lod, scale);
    }
  }
  return chosen;
}

// Only these built-in hooks understand the distance scale. Do not change beforeRender's public calling convention.
export const terrainLodHooks3D = new WeakMap<
  Mesh3D,
  (camera: Camera3D, scale?: number, show?: boolean, near?: WeakSet<object>) => Geometry3D
>();

/** A screen layer to make: its order and opacity, whether it updates itself, and which way its rows run. */
export interface ScreenLayerOptions3D {
  /** 'overlay' draws after the scene with blending; 'underlay' draws first and is covered by it. */
  readonly order?: 'overlay' | 'underlay';
  /** Multiplies the layer's alpha. */
  readonly opacity?: number;
  /** Re-upload the source every frame. Disable for layers that change rarely and call refreshSource() instead. */
  readonly autoUpdate?: boolean;
  /** Source rows start at the top, as canvases and images do. Defaults to true. */
  readonly topRowFirst?: boolean;
}
let layerGeometry: Geometry3D | undefined;
/**
 * Full-screen image drawn in the same pass as the 3D scene, typically the
 * canvas of a 2D stage. An overlay is composited above the scene and an
 * underlay beneath it, so interface, scene and backdrop share one surface.
 */
export class ScreenLayer3D extends Mesh3D {
  readonly texture: Texture3D;
  autoUpdate: boolean;
  constructor(source: TextureSource3D, options: ScreenLayerOptions3D = {}) {
    const overlay = (options.order ?? 'overlay') === 'overlay';
    const texture = new Texture3D(source, {
      mipmaps: false,
      wrapS: 'clamp',
      wrapT: 'clamp',
      flipY: options.topRowFirst ?? true
    });
    const material = new Material3D('unlit', {
      map: texture,
      alphaMode: overlay ? 'blend' : 'opaque',
      depthTest: false,
      depthWrite: false,
      opacity: options.opacity ?? 1
    });
    material.screenSpace = true;
    material.fog = false;
    material.toneMapped = false;
    super((layerGeometry ??= shareResource3D(createPlaneGeometry3D({ width: 2, height: 2 }))), material);
    this.texture = texture;
    this.autoUpdate = options.autoUpdate ?? true;
    this.name = overlay ? 'screen-overlay' : 'screen-underlay';
    this.castShadow = false;
    this.receiveShadow = false;
    this.frustumCulled = false;
    // Far outside the range applications use, so layers bracket the whole scene.
    this.renderOrder = overlay ? 1e6 : -1e6;
  }
  /** Schedule a new upload of the source pixels. */
  refreshSource(): void {
    if (!this.texture.isDisposed) this.texture.touch();
  }
  /** Release the layer's texture and material. The shared quad geometry stays alive. */
  dispose(): void {
    (this.material as Material3D).dispose();
    this.texture.dispose();
  }
  override clone(): this {
    throw new World3DError(
      'WORLD3D_INPUT_INVALID',
      'a screen layer cannot be cloned; create a new one from the same source'
    );
  }
}
/** Makes a picture drawn over the whole screen, above or below the scene. */
export function createScreenLayer3D(source: TextureSource3D, options: ScreenLayerOptions3D = {}): ScreenLayer3D {
  return new ScreenLayer3D(source, options);
}

/** One soft ground shadow, in the batch's local units. */
export interface ContactShadowOptions3D {
  /** Radii at ground contact. Both default to 0.35. */
  readonly radiusX?: number;
  readonly radiusZ?: number;
  /** Radians about the ground normal. */
  readonly yaw?: number;
  /** Ground normal with a positive Y component. Defaults to [0,1,0]. */
  readonly normal?: ArrayLike<number>;
  /** Distance of the caster above this point. At maxHeight (default 1) the shadow disappears. */
  readonly height?: number;
  readonly maxHeight?: number;
  /** Opacity at the centre when grounded, 0 to 1. Defaults to 0.45. */
  readonly opacity?: number;
  /** Offset above the receiver to avoid flicker. Defaults to 0.003. */
  readonly lift?: number;
}

/** One instanced draw of soft ellipses under feet, characters or props, even without shadow maps.
 * Add the batch to the scene. Clear it and add the visible contacts before drawing each frame.
 * Each contact lies on a single tangent plane. The caller chooses the receiver, for example by raycast.
 */
export class ContactShadows3D extends InstancedMesh3D {
  readonly #transform = new Float32Array(16);
  readonly #clip = new Float32Array(16);
  #pixelScale = 0;
  readonly #texture: Texture3D;
  constructor(capacity: number, color: ColorInput3D = 0x0b101e) {
    if (!requireCount3D(capacity, 'capacity', MESH3D_LIMITS.maxInstances))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'capacity');
    const edge = 64,
      data = new Uint8Array(edge * edge * 4).fill(255);
    for (let y = 0; y < edge; y++)
      for (let x = 0; x < edge; x++) {
        const u = (2 * x + 1) / edge - 1,
          v = (2 * y + 1) / edge - 1;
        data[(y * edge + x) * 4 + 3] = Math.round(255 * Math.max(0, 1 - u * u - v * v) ** 3);
      }
    const map = new Texture3D(
      { width: edge, height: edge, data },
      { wrapS: 'clamp', wrapT: 'clamp', colorSpace: 'linear' }
    );
    const material = new Material3D('unlit', { map, color, alphaMode: 'blend', depthWrite: false });
    super(createPlaneGeometry3D({ width: 2, height: 2 }), material, capacity, 4);
    this.#texture = map;
    this.castShadow = this.receiveShadow = this.pickable = false;
    this.name = 'contact-shadows';
    this.renderOrder = -1;
    this.#transform[15] = 1;
    this.clear();
  }

  /** Start a new set without replacing the geometry, texture or instance buffers. */
  clear(): void {
    this.count = 0;
    this.visible = false;
    this.#pixelScale = 0;
  }
  /** Clear and set a pixel budget for this view. Pass the current scene target's height
   * in physical pixels, including any dynamic resolution scaling. Fade contacts across
   * the band from minRadiusPixels to twice that estimated radius. */
  beginFrame(camera: Camera3D, renderHeight: number, minRadiusPixels = 1): void {
    if (!(camera instanceof Camera3D)) throw new World3DError('WORLD3D_INPUT_INVALID', 'camera');
    const ratio =
      requirePositive3D(renderHeight, 'render height') /
      (2 * requirePositive3D(minRadiusPixels, 'minimum pixel radius'));
    camera.updateViewMatrices();
    this.updateWorldMatrix();
    this.clear();
    const m = this.#clip;
    mat4Multiply(m, camera.viewProjectionMatrix, this.matrixWorld);
    this.#pixelScale = Math.hypot(m[1]!, m[5]!, m[9]!) * ratio;
  }
  /** Stamp a soft shadow at the receiver, widening and fading it as its caster rises.
   * Returns false for an invisible contact, which consumes no instance.
   */
  addContact(x: number, y: number, z: number, options: ContactShadowOptions3D = {}): boolean {
    if (this.geometry.isDisposed || this.#texture.isDisposed || this.materialAt(0).isDisposed)
      throw new World3DError('WORLD3D_DISPOSED', 'contact shadows');
    requireFinite3D(x, 'x');
    requireFinite3D(y, 'y');
    requireFinite3D(z, 'z');
    const height = requireFinite3D(options.height ?? 0, 'height'),
      limit = requirePositive3D(options.maxHeight ?? 1, 'maxHeight'),
      opacity = requireFinite3D(options.opacity ?? 0.45, 'opacity'),
      lift = requireFinite3D(options.lift ?? 0.003, 'lift'),
      rx = requirePositive3D(options.radiusX ?? 0.35, 'radiusX'),
      rz = requirePositive3D(options.radiusZ ?? 0.35, 'radiusZ'),
      angle = requireFinite3D(options.yaw ?? 0, 'yaw'),
      n = options.normal;
    if (height < 0 || lift < 0 || opacity < 0 || opacity > 1)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'contact shadow');
    let nx = n === undefined ? 0 : requireFinite3D(n[0], 'normal.x'),
      ny = n === undefined ? 1 : requirePositive3D(n[1], 'normal.y'),
      nz = n === undefined ? 0 : requireFinite3D(n[2], 'normal.z');
    if (height >= limit || opacity === 0) return false;
    let visibility = 1;
    if (this.#pixelScale > 0) {
      const p = this.#clip,
        w = p[3]! * x + p[7]! * y + p[11]! * z + p[15]!;
      if (w <= 0) return false;
      const fade = (Math.max(rx, rz) * this.#pixelScale) / w - 1;
      if (fade <= 0) return false;
      if (fade < 1) visibility = fade * fade * (3 - 2 * fade);
    }
    if (this.count >= this.capacity) throw new World3DError('WORLD3D_BUDGET', 'contact shadows');
    const length = requirePositive3D(Math.hypot(nx, ny, nz), 'normal');
    nx /= length;
    ny /= length;
    nz /= length;
    // Shortest rotation from +Y to the receiver normal. The plane's local Y points along -Z on flat ground.
    const k = 1 / (1 + ny),
      xx = 1 - k * nx * nx,
      xz = -k * nx * nz,
      zz = 1 - k * nz * nz;
    const t = height / limit,
      s = Math.sin(angle),
      c = Math.cos(angle),
      width = rx * (1 + t * 0.5),
      depth = rz * (1 + t * 0.5),
      m = this.#transform;
    m[0] = (xx * c - xz * s) * width;
    m[1] = (-nx * c + nz * s) * width;
    m[2] = (xz * c - zz * s) * width;
    m[4] = (-xx * s - xz * c) * depth;
    m[5] = (nx * s + nz * c) * depth;
    m[6] = (-xz * s - zz * c) * depth;
    m[8] = nx;
    m[9] = ny;
    m[10] = nz;
    m[12] = x + nx * lift;
    m[13] = y + ny * lift;
    m[14] = z + nz * lift;
    this.setMatrixAt(this.count, m);
    this.setColorAt(this.count, 1, 1, 1, opacity * visibility * (1 - t) * (1 - t));
    this.count++;
    this.visible = true;
    return true;
  }

  /** Retire the private plane, map and material. */
  dispose(): void {
    this.clear();
    try {
      this.geometry.dispose();
    } finally {
      try {
        this.materialAt(0).dispose();
      } finally {
        this.#texture.dispose();
      }
    }
  }
  override clone(): this {
    throw new World3DError('WORLD3D_INPUT_INVALID', 'create a separate contact shadow batch');
  }
}
