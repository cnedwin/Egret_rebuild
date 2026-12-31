// SPDX-License-Identifier: Apache-2.0
// Water: a wavy, refracting, reflecting surface, and the mirror camera that
// gives any flat surface a true reflection of the scene. DOM-free; the same
// wave formula runs in both shading languages and on the CPU, so objects can
// float on what the player sees.
import { World3DError, requireCount3D, requireFinite3D, requirePositive3D } from './core3D.js';
import { GLSL_WIND, WGSL_WIND, windAngle } from './WaterWind3D.js';
import { Lod3D, terrainLodHooks3D } from './helpers3D.js';
import { Light3D } from './Light3D.js';
import { type DetailTier3D, detailTier3D, reflectionObservers3D } from './detail3D.js';
import { Camera3D } from './Camera3D.js';
import { Attribute3D, Geometry3D } from './Geometry3D.js';
import { MassInstances3D } from './MassInstances3D.js';
import { Material3D, createCustomShader3D, createStandardMaterial3D } from './Material3D.js';
import { Mesh3D } from './Mesh3D.js';
import { type Object3D, type Scene3D, transformPending3D } from './Object3D.js';
import { CubeTexture3D, RenderTarget3D, TEXTURE3D_LIMITS } from './Texture3D.js';
import { colorFromHex, mat4Multiply, mat4Invert, quatFromRotationMatrix } from './math3D.js';

/** Output and inclusion settings shared by reflection draws and program preparation. */
export interface PlanarReflectionPass3D {
  readonly target: RenderTarget3D;
  /**
   * Undefined uses the renderer's tone mapping, or none while the renderer post-processes: its chain then maps the
   * main view, the mirror included, once. The target still owns its color encoding.
   */
  readonly toneMapping: 'none' | 'reinhard' | 'aces' | undefined;
  readonly shadows: boolean;
  readonly layerMask: number;
  readonly hidden: readonly Object3D[];
}

/** Anything that can draw a scene into a render target: both first-party renderers qualify. */
export interface ReflectionRenderer3D {
  render(scene: Scene3D, camera: Camera3D, target?: RenderTarget3D): boolean;
  /** Allows renderers to label mirror draws separately in application-frame metrics. */
  renderReflection?(scene: Scene3D, camera: Camera3D, target: RenderTarget3D): boolean;
  /** Allows the renderer to verify and record reuse of the previous mirror result. */
  reuseReflection?(target: RenderTarget3D): boolean;
  /** Draw a configured mirror view without changing the main view settings. */
  renderReflectionPass?(scene: Scene3D, camera: Camera3D, pass: PlanarReflectionPass3D): boolean;
  /** When present, post-processing is switched off while the mirror image is drawn. */
  readonly postProcess?: { enabled: boolean };
  /** When present, shadows can be left out of the mirror image. */
  shadowsEnabled?: boolean;
}

const authoredIntervals = new WeakSet<PlanarReflection3D>();
const mirrorContents = new WeakSet<RenderTarget3D>();
const mirrorRevisions = new WeakMap<PlanarReflection3D, number>();

/** Each portable session compares against its own last acknowledged draw. */
export function reflectionRevision3D(mirror: PlanarReflection3D): number {
  return mirrorRevisions.get(mirror) ?? 0;
}

/** A new draw can overwrite the target without resizing it or advancing its version. */
export function invalidateReflection3D(target: RenderTarget3D): void {
  mirrorContents.delete(target);
}

/** Internal cadence shared with the portable frame encoder. Never resize or replace the game's target. */
export function reflectionInterval3D(mirror: PlanarReflection3D, tier: DetailTier3D): number {
  if (mirror.interval !== 1 || authoredIntervals.has(mirror)) return mirror.interval;
  return tier === 'low' ? 4 : tier === 'medium' ? 2 : 1;
}

// Only a known, small receiver and bounded static content authorize skipping a draw.
// Project the eight bounds corners. A sphere would classify a shallow floor as a full-screen mirror.
const receiverMatrix = new Float32Array(16);
function secondaryReceiver(mesh: Mesh3D, camera: Camera3D): boolean {
  const m = mat4Multiply(receiverMatrix, camera.viewProjectionMatrix, mesh.matrixWorld);
  const box = mesh.geometry.boundingBox;
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity;
  for (let i = 0; i < 8; i++) {
    const x = box[i & 1 ? 3 : 0]!,
      y = box[i & 2 ? 4 : 1]!,
      z = box[i & 4 ? 5 : 2]!;
    const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    if (!(w > 0)) return false;
    const u = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w;
    const v = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w;
    left = Math.min(left, u);
    right = Math.max(right, u);
    bottom = Math.min(bottom, v);
    top = Math.max(top, v);
  }
  // The full NDC rectangle has area four. Keep a quarter or more at full rate.
  return (right - left) * (top - bottom) < 1;
}

// Only these streams reach an unskinned built-in draw. A game can attach any
// number of unrelated attributes, so never enumerate them or inspect pixel or vertex data.
const mirrorStreams = ['position', 'normal', 'uv', 'tangent', 'color', 'uv1'] as const;

// Capture in the ordinary mirror list walk, including the roots of skipped subtrees.
// A reuse attempt compares only these bounded records. Never search a scene for a receiver.
class ReflectionGuard3D {
  readonly nodes: Object3D[];
  readonly values: unknown[];
  valid = true;
  receiver = false;
  checking = false;
  at = 0;

  constructor(
    readonly pass: PlanarReflectionPass3D,
    readonly camera: Camera3D,
    readonly scene: Scene3D,
    previous?: ReflectionGuard3D
  ) {
    this.nodes = previous?.nodes ?? [];
    this.values = previous?.values ?? [];
    this.nodes.length = this.values.length = 0;
    this.receiver = scene.numChildren === 0 && pass.hidden.length === 0;
    if (
      scene.overrideMaterial ||
      scene.numChildren >= 64 ||
      pass.hidden.length > 1 ||
      (!this.receiver && !pass.hidden.length)
    )
      this.valid = false;
  }

  private check(value: unknown): void {
    if (!this.checking) this.values.push(value);
    else if (this.values[this.at++] !== value) this.valid = false;
  }

  private color(value: ArrayLike<number>): void {
    this.check(value[0]);
    this.check(value[1]);
    this.check(value[2]);
  }

  observe(node: Object3D): void {
    if (!this.valid) return;
    if (!this.checking) {
      if (this.nodes.length === 64) {
        this.valid = false;
        return;
      }
      this.nodes.push(node);
    }
    this.check(node.parent);
    this.check(node.numChildren);
    this.check(node.visible);
    this.check(node.layers);
    this.check(node.worldVersion);
    this.check(node.castShadow);
    this.check(node.receiveShadow);
    this.check(node.renderOrder);
    if (node === this.scene) {
      const scene = this.scene;
      this.check(scene.background);
      if (scene.background instanceof CubeTexture3D) {
        this.check(scene.background.version);
        this.check(scene.background.isDisposed);
      } else if (scene.background) this.color(scene.background);
      this.check(scene.backgroundIntensity);
      this.check(scene.environment);
      this.check(scene.environment?.version);
      this.check(scene.environment?.isDisposed);
      this.check(scene.environmentIntensity);
      if (scene.fog || scene.clippingPlanes.length) this.valid = false;
    }
    if (node instanceof Lod3D) this.valid = false;
    if (node instanceof Light3D) {
      this.check(node.intensity);
      this.check(node.range);
      this.check(node.angle);
      this.check(node.penumbra);
      this.color(node.color);
      if (node.lightType === 'hemisphere') this.color(node.groundColor);
      if (this.pass.shadows && node.castShadow) {
        const shadow = node.shadow;
        this.check(shadow.mapSize);
        this.check(shadow.bias);
        this.check(shadow.normalBias);
        this.check(shadow.near);
        this.check(shadow.far);
        this.check(shadow.extent);
        this.check(shadow.radius);
        this.check(shadow.cascades);
        this.check(shadow.cascadeDistance);
        this.check(shadow.cascadeLambda);
      }
    }
    if (!(node instanceof Mesh3D)) return;
    const material = node.material,
      geometry = node.geometry;
    if (
      Array.isArray(material) ||
      material.shader ||
      material.splat ||
      material.billboard ||
      material.screenSpace ||
      material.transmission > 0 ||
      material.alphaMode !== 'opaque' ||
      material.emissiveMap ||
      material.normalMap ||
      material.metallicRoughnessMap ||
      material.lightMap ||
      material.occlusionMap ||
      (material.reflectionMap && node !== this.pass.hidden[0]) ||
      (material.map &&
        (material.map.hasTransform ||
          material.map.source instanceof RenderTarget3D ||
          'videoWidth' in material.map.source ||
          'getContext' in material.map.source)) ||
      node.isInstanced ||
      node instanceof MassInstances3D ||
      node.skeleton ||
      geometry.morphTargets.length ||
      (node.beforeRender && node.beforeRender !== terrainLodHooks3D.get(node))
    ) {
      this.valid = false;
      return;
    }
    if (node === this.pass.hidden[0]) {
      if (
        material.reflectionMap !== this.pass.target.texture ||
        !material.visible ||
        !node.visible ||
        (node.layers & this.camera.layerMask) === 0 ||
        material.shading !== 'standard' ||
        (!this.checking && !secondaryReceiver(node, this.camera))
      )
        this.valid = false;
      this.receiver = true;
    }
    this.check(node.cullDistance);
    this.check(node.frustumCulled);
    this.check(geometry);
    this.check(geometry.topology);
    this.check(geometry.version);
    // Attribute.touch() changes the stream revision without touching the geometry layout.
    this.check(geometry.index?.version);
    for (const name of mirrorStreams) this.check(geometry.getAttribute(name)?.version);
    this.check(geometry.boundsVersion);
    this.check(geometry.isDisposed);
    this.check(material);
    this.check(material.visible);
    this.check(material.version);
    this.check(material.isDisposed);
    this.color(material.color);
    this.check(material.opacity);
    this.check(material.depthTest);
    this.check(material.depthWrite);
    this.check(material.toneMapped);
    this.check(material.wireframe);
    this.check(material.polygonOffset?.[0]);
    this.check(material.polygonOffset?.[1]);
    if (geometry.topology === 'points') this.check(material.pointSize);
    this.check(material.emissiveIntensity);
    this.color(material.emissive);
    this.check(material.map);
    if (material.map) {
      this.check(material.map.version);
      this.check(material.map.isDisposed);
    }
    // Scalar and colour edits take effect without a material revision.
    if (material.shading === 'standard') {
      this.check(material.roughness);
      this.check(material.metallic);
      this.check(material.environmentIntensity);
      this.check(material.clearcoat);
      if (material.clearcoat) this.check(material.clearcoatRoughness);
      this.check(material.sheen);
      if (material.sheen) {
        this.check(material.sheenRoughness);
        this.color(material.sheenColor);
      }
    } else if (material.shading === 'phong') {
      this.check(material.shininess);
      this.color(material.specular);
    } else if (material.shading === 'toon') this.check(material.toonSteps);
  }

  stable(): boolean {
    if (!this.valid || !this.receiver || this.scene.overrideMaterial) return false;
    this.at = 0;
    this.checking = true;
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i]!;
      if (transformPending3D(node)) return false;
      this.observe(node);
      if (!this.valid) return false;
    }
    return this.at === this.values.length;
  }
}

export function reflectionGuard3D(
  pass: PlanarReflectionPass3D,
  camera: Camera3D,
  scene: Scene3D,
  previous?: ReflectionGuard3D
): ReflectionGuard3D {
  const guard = new ReflectionGuard3D(pass, camera, scene, previous);
  if (guard.valid) reflectionObservers3D.set(pass, guard);
  return guard;
}

/**
 * A mirror camera and the target it draws into. Each frame, before the main
 * view, call `render` with the plane of the mirror; assign `texture` to a
 * standard material's `reflectionMap`. Whatever lies behind the plane is cut
 * away, so the ground under a lake does not show up in its reflection.
 */
export class PlanarReflection3D {
  readonly target: RenderTarget3D;
  readonly #perspectiveCamera = new Camera3D();
  readonly #orthographicCamera = new Camera3D('orthographic');
  #camera = this.#perspectiveCamera;
  get camera(): Camera3D {
    return this.#camera;
  }
  /** Moves the cutting plane back by this distance so geometry touching the mirror leaves no gap. */
  clipBias = 0.05;
  /** Set the draw interval explicitly to override adaptive reuse for stationary views. Setting 1 draws every time. */
  interval = 1;
  /** Set up reflection-only detail on actual draws. The returned cleanup runs synchronously, including on draw failure. */
  prepareDraw: ((scene: Scene3D, camera: Camera3D) => void | (() => void)) | undefined;
  /** Only objects on these layers appear in the mirror image: leave small or distant things out to save time. */
  layerMask = 0xffffffff;
  /** false leaves shadows out of the mirror image, which saves the shadow passes for it. */
  shadows = true;
  /**
   * Override tone mapping in the mirror only. Undefined inherits the renderer's setting; while the renderer
   * post-processes, the mirror is then drawn without the curve, which the main view's chain applies once. A curve set
   * here is applied in the mirror whatever the renderer does, and with post-processing the chain applies its own on top.
   */
  toneMapping: PlanarReflectionPass3D['toneMapping'] = undefined;
  #drawn:
    | {
        renderer: ReflectionRenderer3D;
        prepareDraw: PlanarReflection3D['prepareDraw'];
        scene: Scene3D;
        version: number;
        interval: number;
        age: number;
        guard: ReflectionGuard3D | undefined;
        view: Float32Array | undefined;
        exposure: unknown;
        toneMapping: string | undefined;
        shadows: boolean;
        layerMask: number;
        hidden: readonly Object3D[];
        plane: readonly number[];
        clipBias: number;
      }
    | undefined;
  readonly #projection = new Float32Array(16);
  readonly #perspectiveProjection = new Float32Array(16);
  readonly #orthographicProjection = new Float32Array(16);
  readonly #inverseProjection = new Float64Array(16);
  readonly #basis = new Float32Array(16);

  constructor(options: { readonly width?: number; readonly height?: number } = {}) {
    const width = requireCount3D(options.width ?? 512, 'reflection width', TEXTURE3D_LIMITS.maxEdge),
      height = requireCount3D(options.height ?? 512, 'reflection height', TEXTURE3D_LIMITS.maxEdge);
    // An assignment of the default value is still an explicit request for full-rate updates.
    let interval = this.interval;
    Object.defineProperty(this, 'interval', {
      get: () => interval,
      set: (value: number) => {
        authoredIntervals.add(this);
        interval = value;
      }
    });
    this.target = new RenderTarget3D(width, height, { name: 'planar-reflection' });
    this.#perspectiveCamera.name = this.#orthographicCamera.name = 'reflection-camera';
  }
  get texture(): RenderTarget3D['texture'] {
    return this.target.texture;
  }
  /** Capture the reflection settings for this viewing camera and the excluded subtrees. */
  createPass(camera: Camera3D, hidden: readonly Object3D[] = []): PlanarReflectionPass3D {
    return {
      target: this.target,
      toneMapping: this.toneMapping,
      shadows: this.shadows,
      layerMask: camera.layerMask & this.layerMask,
      hidden: [...hidden]
    };
  }
  /** Refresh on the next call, for example after a camera cut or a skipped region. */
  invalidate(): void {
    mirrorRevisions.set(this, reflectionRevision3D(this) + 1);
    invalidateReflection3D(this.target);
    this.#drawn = undefined;
  }
  /**
   * Place the mirror camera for a viewing camera and a world plane given as
   * [nx, ny, nz, d] with unit normal, where n . p + d = 0 and the normal
   * points to the side the viewer is on. Returns false when the viewer is
   * behind the plane or the projection cannot represent a forward clip.
   */
  update(camera: Camera3D, plane: ArrayLike<number>): boolean {
    const nx = requireFinite3D(plane[0], 'plane'),
      ny = requireFinite3D(plane[1], 'plane'),
      nz = requireFinite3D(plane[2], 'plane'),
      d = requireFinite3D(plane[3], 'plane');
    if (Math.abs(Math.hypot(nx, ny, nz) - 1) > 1e-3)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'plane normal must have unit length');
    camera.updateViewMatrices();
    const from = camera.matrixWorld,
      basis = this.#basis;
    const orthographic = camera.projectionKind === 'orthographic';
    const mirror = orthographic ? this.#orthographicCamera : this.#perspectiveCamera;
    const height = from[12]! * nx + from[13]! * ny + from[14]! * nz + d;
    if (height <= 0) return false;
    // Reflect the camera's axes and position; flipping its X axis as well keeps it a proper rotation.
    for (let column = 0; column < 3; column++) {
      const x = from[column * 4]!,
        y = from[column * 4 + 1]!,
        z = from[column * 4 + 2]!,
        length = Math.hypot(x, y, z) || 1,
        along = 2 * (x * nx + y * ny + z * nz),
        sign = (column === 0 ? -1 : 1) / length;
      basis[column * 4] = (x - along * nx) * sign;
      basis[column * 4 + 1] = (y - along * ny) * sign;
      basis[column * 4 + 2] = (z - along * nz) * sign;
    }
    quatFromRotationMatrix(mirror.quaternion, basis);
    mirror.setQuaternion(mirror.quaternion[0]!, mirror.quaternion[1]!, mirror.quaternion[2]!, mirror.quaternion[3]!);
    mirror.setPosition(from[12]! - 2 * height * nx, from[13]! - 2 * height * ny, from[14]! - 2 * height * nz);
    mirror.fov = camera.fov;
    mirror.aspect = camera.aspect;
    mirror.near = camera.near;
    mirror.far = camera.far;
    mirror.zoom = camera.zoom;
    mirror.orthographicHeight = camera.orthographicHeight;
    mirror.layerMask = camera.layerMask;
    const p = this.#projection,
      inverse = this.#inverseProjection;
    p.set(camera.projectionMatrix);
    if (!mat4Invert(inverse, p)) return false;
    mirror.updateWorldMatrix();
    const world = mirror.matrixWorld;
    const cx = world[0]! * nx + world[1]! * ny + world[2]! * nz,
      cy = world[4]! * nx + world[5]! * ny + world[6]! * nz,
      cz = world[8]! * nx + world[9]! * ny + world[10]! * nz;
    const cw = world[12]! * nx + world[13]! * ny + world[14]! * nz + d + requireFinite3D(this.clipBias, 'clipBias');
    if (cw < 0 || orthographic) {
      // Transform the plane to clip space. Its furthest kept corner sets the scale;
      // replacing z + w clips against the plane while preserving the projected x and y.
      const clip = (column: number): number =>
        cx * inverse[column]! + cy * inverse[column + 1]! + cz * inverse[column + 2]! + cw * inverse[column + 3]!;
      const depth = clip(8),
        farSide = Math.abs(clip(0)) + Math.abs(clip(4)) + Math.abs(depth) + clip(12);
      if (depth === 0 || !Number.isFinite(farSide) || farSide <= 0) return false;
      // Orthographic rays share a direction. A tangent or backward plane
      // would make the replacement depth singular or reverse depth order.
      if (orthographic && depth / farSide <= 1e-7) return false;
      const scale = 2 / farSide;
      p[2] = cx * scale - p[3]!;
      p[6] = cy * scale - p[7]!;
      p[10] = cz * scale - p[11]!;
      p[14] = cw * scale - p[15]!;
    }
    const projection = orthographic ? this.#orthographicProjection : this.#perspectiveProjection;
    projection.set(p);
    mirror.customProjection = projection;
    mirror.updateViewMatrices();
    this.#camera = mirror;
    return true;
  }
  /**
   * Update the mirror camera and draw the scene into the target. Objects in
   * `hidden`, normally the mirror itself, are left out of the image.
   */
  render(
    renderer: ReflectionRenderer3D,
    scene: Scene3D,
    camera: Camera3D,
    plane: ArrayLike<number>,
    hidden: readonly Object3D[] = []
  ): boolean {
    const interval = requireCount3D(
      reflectionInterval3D(this, detailTier3D(renderer)),
      'reflection interval',
      Number.MAX_SAFE_INTEGER
    );
    if (interval === 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'reflection interval');
    if (this.target.isDisposed || !this.update(camera, plane)) {
      this.#drawn = undefined;
      return false;
    }
    const pass = this.createPass(camera, hidden);
    this.camera.layerMask = pass.layerMask;
    if (pass.toneMapping !== undefined && !renderer.renderReflectionPass)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'reflection tone mapping requires a pass-aware renderer');
    // The curve the mirror is drawn with, as a pass-aware renderer chooses it, so a change draws the image again.
    const inheritedTone = 'toneMapping' in renderer ? renderer.toneMapping : undefined;
    const chained = renderer.renderReflectionPass !== undefined && renderer.postProcess?.enabled === true;
    const toneMapping =
      pass.toneMapping ?? (chained ? 'none' : typeof inheritedTone === 'string' ? inheritedTone : undefined);
    const shadows = pass.shadows && renderer.shadowsEnabled !== false;
    // Explicit intervals may intentionally reuse across camera motion. Automatic reuse
    // requires the original projection, even when the mirror moves by a fraction of a pixel.
    const automatic = interval !== this.interval;
    const exposure = automatic && 'exposure' in renderer ? renderer.exposure : undefined;
    const drawn = this.#drawn;
    if (
      drawn?.renderer === renderer &&
      drawn.age + 1 < interval &&
      drawn.scene === scene &&
      drawn.prepareDraw === this.prepareDraw &&
      drawn.version === this.target.version &&
      drawn.interval === interval &&
      drawn.exposure === exposure &&
      (automatic ? drawn.view?.every((value, i) => value === this.camera.viewProjectionMatrix[i]) : !drawn.view) &&
      drawn.toneMapping === toneMapping &&
      drawn.shadows === shadows &&
      drawn.layerMask === pass.layerMask &&
      drawn.clipBias === this.clipBias &&
      drawn.plane.every((value, index) => value === plane[index]) &&
      drawn.hidden.length === pass.hidden.length &&
      drawn.hidden.every((object, index) => object === pass.hidden[index]) &&
      (!automatic || drawn.guard?.stable()) &&
      mirrorContents.has(this.target) &&
      (renderer.reuseReflection?.(this.target) ?? true)
    ) {
      drawn.age++;
      return true;
    }
    this.#drawn = undefined;
    // Reusing a reflection must skip the scene traversal a detail switch may perform.
    const view = automatic ? this.camera.viewProjectionMatrix.slice() : undefined;
    // The previous browser draw has retired. Native hosts retain independent acknowledged snapshots.
    const guard = automatic && !this.prepareDraw ? reflectionGuard3D(pass, camera, scene, drawn?.guard) : undefined;
    const prepareDraw = this.prepareDraw;
    const restore = prepareDraw?.(scene, this.camera);
    let result: boolean;
    try {
      result = renderer.renderReflectionPass
        ? renderer.renderReflectionPass(scene, this.camera, pass)
        : this.renderLegacy(renderer, scene, hidden);
    } catch (cause) {
      try {
        restore?.();
      } catch (cleanup) {
        throw new AggregateError([cause, cleanup], 'WORLD3D_REFLECTION_FAILED');
      }
      throw cause;
    }
    if (result && interval > 1) mirrorContents.add(this.target);
    restore?.();
    if (result && interval > 1 && mirrorContents.has(this.target)) {
      this.#drawn = {
        renderer,
        prepareDraw,
        scene,
        version: this.target.version,
        interval,
        age: 0,
        guard,
        view,
        exposure,
        toneMapping,
        shadows,
        layerMask: pass.layerMask,
        hidden: pass.hidden,
        plane: [plane[0]!, plane[1]!, plane[2]!, plane[3]!],
        clipBias: this.clipBias
      };
    }
    return result;
  }

  private renderLegacy(renderer: ReflectionRenderer3D, scene: Scene3D, hidden: readonly Object3D[]): boolean {
    const shadowsEnabled = renderer.shadowsEnabled,
      post = renderer.postProcess,
      postEnabled = post?.enabled;
    const disableShadows = !this.shadows && shadowsEnabled !== undefined;
    const shown = hidden.map(object => object.visible);
    let touchedShadows = false,
      touchedPost = false,
      touchedHidden = 0;
    let result = false,
      primary: { cause: unknown } | undefined,
      cleanupErrors: unknown[] | undefined;
    try {
      if (disableShadows) {
        touchedShadows = true;
        renderer.shadowsEnabled = false;
      }
      for (const object of hidden) {
        touchedHidden++;
        object.visible = false;
      }
      if (post) {
        touchedPost = true;
        post.enabled = false;
      }
      result = renderer.renderReflection
        ? renderer.renderReflection(scene, this.camera, this.target)
        : renderer.render(scene, this.camera, this.target);
    } catch (cause) {
      primary = { cause };
    }

    // Restore every owned setting, even when setup, rendering or another restoration fails.
    const restore = (action: () => void): void => {
      try {
        action();
      } catch (cause) {
        (cleanupErrors ??= []).push(cause);
      }
    };
    if (post && touchedPost)
      restore(() => {
        post.enabled = postEnabled!;
      });
    for (let i = touchedHidden - 1; i >= 0; i--)
      restore(() => {
        hidden[i]!.visible = shown[i]!;
      });
    if (touchedShadows)
      restore(() => {
        renderer.shadowsEnabled = shadowsEnabled!;
      });
    if (cleanupErrors) {
      const causes = primary ? [primary.cause, ...cleanupErrors] : cleanupErrors;
      if (causes.length === 1) throw causes[0];
      throw new AggregateError(causes, 'WORLD3D_REFLECTION_FAILED');
    }
    if (primary) throw primary.cause;
    return result;
  }
  dispose(): void {
    this.#drawn = undefined;
    this.target.dispose();
  }
}

// Four waves share one formula: each is turned from the main direction,
// shorter and lower than the one before. Deep-water waves travel at
// sqrt(g * wavelength / 2 pi), so the short ones run slower.
const WAVE_TURN = [0, 0.63, -0.94, 1.71],
  WAVE_LENGTH = [1, 0.62, 0.37, 0.23],
  WAVE_HEIGHT = [1, 0.55, 0.3, 0.16];
const glslWaves = (filtered: boolean) => /* glsl */ `
const float WATER_TURN[4] = float[4](0.0, 0.63, -0.94, 1.71);
const float WATER_LENGTH[4] = float[4](1.0, 0.62, 0.37, 0.23);
const float WATER_HEIGHT[4] = float[4](1.0, 0.55, 0.3, 0.16);
// Returns the sideways pull in xz and the height in y; writes the surface slope.
vec3 waterWaves(vec2 p, out vec2 slope) {
    vec4 a = uCustom[0], b = uCustom[1];
    vec3 moved = vec3(0.0);
    slope = vec2(0.0);
    float heading = atan(b.y, b.x);
    for (int i = 0; i < 4; i++) {
        float angle = heading + WATER_TURN[i], wavelength = a.z * WATER_LENGTH[i], k = 6.2831853 / wavelength, height = a.y * WATER_HEIGHT[i];
        vec2 d = vec2(cos(angle), sin(angle));
        float phase = k * dot(d, p) - sqrt(9.81 * k) * a.w * a.x;
        ${filtered ? 'height *= 1.0 - smoothstep(0.25, 0.5, max(abs(d.x) * uCustom[2].z, abs(d.y) * uCustom[2].w) / wavelength);\n        ' : ''}moved.y += height * sin(phase);
        moved.xz -= d * (b.z * height * cos(phase));
        slope += d * (height * k * cos(phase));
    }
    return moved;
}
`;
const glslVertex = (filtered: boolean) =>
  glslWaves(filtered) +
  /* glsl */ `
vec3 customVertex(vec3 worldPosition, vec3 localPosition, vec3 normal, vec2 uv, vec4 color) {
    vec2 slope;
    vec3 moved = waterWaves(worldPosition.xz, slope);
    return worldPosition + vec3(moved.x, moved.y, moved.z);
}
`;
const GLSL_VERTEX = /* @__PURE__ */ glslVertex(false);
const GLSL_FILTERED_VERTEX = /* @__PURE__ */ glslVertex(true);
const glslNormal = () =>
  glslWaves(false) +
  /* glsl */ `
vec3 customNormal(vec3 normal, vec3 worldPosition, vec2 uv) {
    vec2 slope;
    waterWaves(worldPosition.xz, slope);
    // Fine ripples: short waves that fade with distance so they do not shimmer far away.
    vec4 a = uCustom[0], b = uCustom[1], c = uCustom[2];
    float fade = b.w / (1.0 + distance(uCameraPosition.xyz, worldPosition) * c.y);
    for (int i = 0; i < 5; i++) {
        float angle = 1.3 + float(i) * 2.399963, k = 6.2831853 / (c.x * (1.0 + float(i) * 0.37));
        vec2 d = vec2(cos(angle), sin(angle));
        slope += d * (fade * cos(k * dot(d, worldPosition.xz) - sqrt(9.81 * k) * a.w * a.x + float(i) * 1.7));
    }
    return vec3(-slope.x, 1.0, -slope.y);
}
`;
const GLSL_NORMAL = /* @__PURE__ */ glslNormal();
const wgslVertex = (filtered: boolean) => /* wgsl */ `
struct WaterWaves { moved: vec3f, slope: vec2f }
fn waterWaves(p: vec2f) -> WaterWaves {
    var turn = array<f32, 4>(0.0, 0.63, -0.94, 1.71);
    var lengths = array<f32, 4>(1.0, 0.62, 0.37, 0.23);
    var heights = array<f32, 4>(1.0, 0.55, 0.3, 0.16);
    let a = material.custom[0];
    let b = material.custom[1];
    var out: WaterWaves;
    out.moved = vec3f(0.0);
    out.slope = vec2f(0.0);
    let heading = atan2(b.y, b.x);
    for (var i = 0; i < 4; i++) {
        let angle = heading + turn[i];
        let k = 6.2831853 / (a.z * lengths[i]);
        let height = a.y * heights[i];
        let d = vec2f(cos(angle), sin(angle));
        let phase = k * dot(d, p) - sqrt(9.81 * k) * a.w * a.x;
        ${filtered ? 'let weight = 1.0 - smoothstep(0.25, 0.5, max(abs(d.x) * material.custom[2].z, abs(d.y) * material.custom[2].w) / (a.z * lengths[i]));\n        ' : ''}out.moved.y += height * sin(phase)${filtered ? ' * weight' : ''};
        let pull = d * (b.z * height * cos(phase)${filtered ? ' * weight' : ''});
        out.moved.x -= pull.x;
        out.moved.z -= pull.y;
        out.slope += d * (height * k * cos(phase));
    }
    return out;
}
fn customVertex(worldPosition: vec3f, localPosition: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f {
    return worldPosition + waterWaves(worldPosition.xz).moved;
}
`;
const WGSL_VERTEX = /* @__PURE__ */ wgslVertex(false);
const WGSL_FILTERED_VERTEX = /* @__PURE__ */ wgslVertex(true);
const WGSL_NORMAL = /* wgsl */ `
fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec3f {
    var slope = waterWaves(worldPosition.xz).slope;
    let a = material.custom[0];
    let b = material.custom[1];
    let c = material.custom[2];
    let fade = b.w / (1.0 + distance(frame.cameraPosition.xyz, worldPosition) * c.y);
    for (var i = 0; i < 5; i++) {
        let angle = 1.3 + f32(i) * 2.399963;
        let k = 6.2831853 / (c.x * (1.0 + f32(i) * 0.37));
        let d = vec2f(cos(angle), sin(angle));
        slope += d * (fade * cos(k * dot(d, worldPosition.xz) - sqrt(9.81 * k) * a.w * a.x + f32(i) * 1.7));
    }
    return vec3f(-slope.x, 1.0, -slope.y);
}
`;

const glslFragment = (wind: boolean) => /* glsl */ `
vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
    vec4 a = uCustom[0], look = uCustom[3];
    float gap = sceneDistance - surfaceDistance;
    // Without a depth image there is no telling how deep the water is here.
    if (gap > 1.0e8 || gap < 0.0) return vec4(color.rgb, 1.0);
    float clock = a.x * a.w;
    // Foam: a band along the shore, broken up by two crossing ripples that drift.
    float edge = 1.0 - smoothstep(0.0, max(look.x, 0.0001), gap);
    float broken = 0.5 + 0.5 * sin(dot(worldPosition.xz, vec2(1.7, 2.3)) * 2.0 + clock * 1.5) * sin(dot(worldPosition.xz, vec2(-2.1, 1.3)) * 1.6 - clock);
    float foam = smoothstep(0.35, 0.8, edge * (0.6 + 0.8 * broken)) * ${wind ? '(look.x > 0.0 ? 1.0 : 0.0)' : 'look.y'};
    // Caustics: light gathered by the waves, drawn on the bottom where it is seen through shallow water.
    vec3 ray = normalize(worldPosition - uCameraPosition.xyz);
    float facing = max(dot(ray, -vec3(uView[0].z, uView[1].z, uView[2].z)), 0.05);
    vec3 bottom = worldPosition + ray * (gap / facing);
    float web = sin(bottom.x * 2.1 + sin(bottom.z * 1.7 + clock)) + sin(bottom.z * 2.3 + sin(bottom.x * 1.9 - clock * 1.3));
    float light = pow(1.0 - abs(web) * 0.5, 6.0) * look.z * exp(-gap / max(look.w, 0.0001));
    vec3 lit = color.rgb + vec3(0.85, 1.0, 0.9) * light;
    return vec4(mix(lit, vec3(0.92), foam), 1.0 - foam);
}
`;
const wgslFragment = (wind: boolean) => /* wgsl */ `
fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f {
    let a = material.custom[0];
    let look = material.custom[3];
    let gap = sceneDistance - surfaceDistance;
    // Without a depth image there is no telling how deep the water is here.
    if (gap > 1.0e8 || gap < 0.0) { return vec4f(color.rgb, 1.0); }
    let clock = a.x * a.w;
    // Foam: a band along the shore, broken up by two crossing ripples that drift.
    let edge = 1.0 - smoothstep(0.0, max(look.x, 0.0001), gap);
    let broken = 0.5 + 0.5 * sin(dot(worldPosition.xz, vec2f(1.7, 2.3)) * 2.0 + clock * 1.5) * sin(dot(worldPosition.xz, vec2f(-2.1, 1.3)) * 1.6 - clock);
    let foam = smoothstep(0.35, 0.8, edge * (0.6 + 0.8 * broken)) * ${wind ? 'select(0.0, 1.0, look.x > 0.0)' : 'look.y'};
    // Caustics: light gathered by the waves, drawn on the bottom where it is seen through shallow water.
    let ray = normalize(worldPosition - frame.cameraPosition.xyz);
    let facing = max(dot(ray, -vec3f(frame.view[0].z, frame.view[1].z, frame.view[2].z)), 0.05);
    let bottom = worldPosition + ray * (gap / facing);
    let web = sin(bottom.x * 2.1 + sin(bottom.z * 1.7 + clock)) + sin(bottom.z * 2.3 + sin(bottom.x * 1.9 - clock * 1.3));
    let light = pow(1.0 - abs(web) * 0.5, 6.0) * look.z * exp(-gap / max(look.w, 0.0001));
    let lit = color.rgb + vec3f(0.85, 1.0, 0.9) * light;
    return vec4f(mix(lit, vec3f(0.92), foam), 1.0 - foam);
}
`;

const GLSL_FRAGMENT = /* @__PURE__ */ glslFragment(false);
const WGSL_FRAGMENT = /* @__PURE__ */ wgslFragment(false);
const WIND_GLSL_FRAGMENT = /* @__PURE__ */ glslFragment(true);
const WIND_WGSL_FRAGMENT = /* @__PURE__ */ wgslFragment(true);
const windNormal = () => glslWaves(false) + GLSL_WIND;
const WIND_GLSL_NORMAL = /* @__PURE__ */ windNormal();

/** True only for the unmodified first-party water shader source. The native
 * renderer uses a separate typed path; a matching key by itself has no authority. */
export function isBuiltinWaterMaterial3D(material: Material3D): boolean {
  const shader = material.shader;
  return (
    !material.reflectionMask &&
    !material.reflectionBlur &&
    !material.refractionDepthTest &&
    shader !== undefined &&
    shader.key === 'world3d-water' &&
    shader.glslVertex === GLSL_VERTEX &&
    shader.wgslVertex === WGSL_VERTEX &&
    shader.glslNormal === GLSL_NORMAL &&
    shader.wgslNormal === WGSL_NORMAL &&
    shader.glsl === GLSL_FRAGMENT &&
    shader.wgsl === WGSL_FRAGMENT
  );
}

/** Water to make: its size and detail, its waves and ripples, its colors and clarity, its reflections, foam and caustics. */
export interface WaterOptions3D {
  /** Size of the surface along X and Z. Defaults: 100 each. */
  readonly width?: number;
  readonly depth?: number;
  /** Grid cells per side; waves need vertices to move. Default 96. */
  readonly segments?: number;
  /** Cells on each axis, from 1 to 1024. Each omitted axis uses segments. */
  readonly segmentsX?: number;
  readonly segmentsZ?: number;
  /** Filter vertex waves by spacing on a unit-scale grid. Defaults on for per-axis grids only. */
  readonly filterWaves?: boolean;
  /** Attenuate the planar reflection under foam. Off by default. */
  readonly reflectionMask?: boolean;
  /** Soften the planar reflection according to roughness. Off by default. */
  readonly reflectionBlur?: boolean;
  /** Reject offset refraction taps that would sample a foreground object. Off by default. */
  readonly refractionDepthTest?: boolean;
  /** Tint of the water, 0xRRGGBB. */
  readonly color?: number;
  /** Height of the largest wave above and below the rest level. Default 0.15. */
  readonly amplitude?: number;
  /** Crest-to-crest distance of the largest wave. Default 9. */
  readonly wavelength?: number;
  /** Multiplies how fast the waves travel. Default 1. */
  readonly speed?: number;
  /** Direction the main wave travels in, as [x, z]. */
  readonly direction?: readonly [number, number];
  /** Optional short wind waves in the shading normal. Swell direction and heights remain independent. */
  readonly windDirection?: readonly [number, number];
  /** 0 gives rounded swells, 1 pulls crests into sharper peaks. Default 0.5. */
  readonly steepness?: number;
  /** Strength of the fine surface ripples. Default 0.12. */
  readonly rippleStrength?: number;
  /** Length of the shortest ripple. Default 0.9. */
  readonly rippleLength?: number;
  readonly roughness?: number;
  /** How strongly the view through the water is bent, as a travelled distance. Default 0.5. */
  readonly thickness?: number;
  /** 0 to 1: how much of what is under the water shows through. Default 0.85. */
  readonly clarity?: number;
  /** Edge of the square mirror image in pixels; 0 disables true reflections and leaves the sky's. Default 512. */
  readonly reflectionSize?: number;
  /** Color the water takes on where it is deep, 0xRRGGBB. Default: a darker shade of `color`. */
  readonly deepColor?: number;
  /** Depth over which the view through the water fades to the deep color. Default 6. */
  readonly depthFade?: number;
  /** Width of the foam band along shores, as water depth; 0 for none. Default 0.5. */
  readonly foamWidth?: number;
  /** Strength of the light patterns on the bottom of shallow water, 0 for none. Default 0.5. */
  readonly caustics?: number;
}

// A power of two is unnecessary. Both axes must respect the existing per-edge budget.
function waterGrid(options: WaterOptions3D) {
  const width = requirePositive3D(options.width ?? 100, 'width'),
    depth = requirePositive3D(options.depth ?? 100, 'depth'),
    segments = requireCount3D(options.segments ?? 96, 'segments', 1024),
    columns = requireCount3D(options.segmentsX ?? segments, 'segmentsX', 1024),
    rows = requireCount3D(options.segmentsZ ?? segments, 'segmentsZ', 1024);
  if (!segments || !columns || !rows) throw new World3DError('WORLD3D_INPUT_INVALID', 'segments');
  return { width, depth, columns, rows };
}

function filtersGrid(options: WaterOptions3D): boolean {
  return options.filterWaves ?? (options.segmentsX !== undefined || options.segmentsZ !== undefined);
}

// The projected step in either direction limits the wave. Fade geometry from four
// samples per period to zero at two. The fragment normal keeps the continuous slope.
function gridVertex(u: Float32Array, x: number, z: number, out: Float64Array, at: number): void {
  const heading = Math.atan2(u[5]!, u[4]!);
  let px = x,
    pz = z,
    height = 0;
  for (let i = 0; i < 4; i++) {
    const angle = heading + WAVE_TURN[i]!,
      dx = Math.cos(angle),
      dz = Math.sin(angle),
      length = u[2]! * WAVE_LENGTH[i]!,
      step = Math.max(Math.abs(dx) * u[10]!, Math.abs(dz) * u[11]!),
      t = Math.min(1, Math.max(0, (4 * step) / length - 1));
    if (t === 1) continue;
    const amplitude = u[1]! * WAVE_HEIGHT[i]! * (1 - t * t * (3 - 2 * t)),
      k = (2 * Math.PI) / length,
      phase = k * (dx * x + dz * z) - Math.sqrt(9.81 * k) * u[3]! * u[0]!,
      pull = u[6]! * amplitude * Math.cos(phase);
    px -= dx * pull;
    pz -= dz * pull;
    height += amplitude * Math.sin(phase);
  }
  out[at] = px;
  out[at + 1] = height;
  out[at + 2] = pz;
}

class WaterGridSampler {
  readonly vertices = new Float64Array(9);
  constructor(readonly grid: ReturnType<typeof waterGrid>) {}

  // Walk the projected triangles near the requested point instead of reading
  // the mesh back from the GPU. Bounded even when extreme steepness folds a cell.
  height(u: Float32Array, centerX: number, centerZ: number, x: number, z: number): number {
    const { width, depth, rows, columns } = this.grid,
      v = this.vertices;
    // Sum of relative band heights bounds the maximum sideways displacement.
    const maySkipCells = Math.abs(u[1]! * u[6]!) * 2.01 > 4 * Math.min(u[10]!, u[11]!);
    const gx = ((x - centerX) / width + 0.5) * columns,
      gz = ((z - centerZ) / depth + 0.5) * rows;
    let ix = Math.max(0, Math.min(columns - 1, Math.floor(gx))),
      iz = Math.max(0, Math.min(rows - 1, Math.floor(gz))),
      far = gx - ix + (gz - iz) > 1;
    for (let pass = 0; pass < 16; pass++) {
      const ox = far ? ix + 1 : ix,
        oz = far ? iz + 1 : iz,
        sign = far ? -1 : 1,
        ax = centerX + Math.fround((ox / columns - 0.5) * width),
        az = centerZ + Math.fround((oz / rows - 0.5) * depth);
      gridVertex(u, ax, az, v, 0);
      gridVertex(u, centerX + Math.fround(((ox + sign) / columns - 0.5) * width), az, v, 3);
      gridVertex(u, ax, centerZ + Math.fround(((oz + sign) / rows - 0.5) * depth), v, 6);
      const bx = v[3]! - v[0]!,
        bz = v[5]! - v[2]!,
        cx = v[6]! - v[0]!,
        cz = v[8]! - v[2]!,
        det = bx * cz - bz * cx;
      if (Math.abs(det) < 1e-15) break;
      const b = ((x - v[0]!) * cz - (z - v[2]!) * cx) / det,
        c = ((z - v[2]!) * bx - (x - v[0]!) * bz) / det;
      if (b >= -1e-7 && c >= -1e-7 && b + c <= 1.0000001) return v[1]! * (1 - b - c) + v[4]! * b + v[7]! * c;
      // A resolved swell can move across many narrow cells. Take a bounded
      // number of longer steps, then walk adjacent faces to avoid oscillation.
      if (maySkipCells && pass < 4 && Math.max(Math.abs(b), Math.abs(c)) > 1.5) {
        const nextX = ox + sign * b,
          nextZ = oz + sign * c;
        ix = Math.max(0, Math.min(columns - 1, Math.floor(nextX)));
        iz = Math.max(0, Math.min(rows - 1, Math.floor(nextZ)));
        far = nextX - ix + (nextZ - iz) > 1;
        continue;
      }
      // Cross the edge opposite the most negative barycentric weight. The
      // intersection with an extended steep plane can skip the right cell.
      const a = 1 - b - c;
      if (b < a && b <= c) ix -= sign;
      else if (c < a) iz -= sign;
      far = !far;
      ix = Math.max(0, Math.min(columns - 1, ix));
      iz = Math.max(0, Math.min(rows - 1, iz));
    }
    // Outside the finite grid there is no visible triangle. Continue the
    // filtered wave field, as the original analytic query did at the boundary.
    gridVertex(u, x, z, v, 0);
    return v[1]!;
  }
}

interface UnderwaterFogOverride3D {
  readonly scene: Scene3D;
  readonly previous: Scene3D['fog'];
  readonly installed: NonNullable<Scene3D['fog']>;
}
// A scene has one fog slot; another water node waits until its owner releases it.
const underwaterFogOwners = new WeakMap<Scene3D, UnderwaterFogOverride3D>();

/**
 * A horizontal water surface. Waves move its vertices and its shading
 * normal; what is under the surface is seen bent through it; the sky reflects
 * from the scene's environment map, and the scene itself after each
 * `renderReflection`. Keep the mesh unrotated: the mirror plane is its world
 * height.
 */
export class Water3D extends Mesh3D {
  readonly reflection: PlanarReflection3D | undefined;
  readonly #uniforms: Float32Array;
  #clock = 0;
  #wind: { from: number; delta: number; start: number; duration: number } | undefined;
  readonly #sampler: WaterGridSampler | undefined;
  readonly #plane = [0, 1, 0, 0];
  #fogOverride: UnderwaterFogOverride3D | undefined;

  constructor(options: WaterOptions3D = {}) {
    const grid = waterGrid(options),
      { width, depth, columns, rows } = grid,
      side = columns + 1,
      vertices = side * (rows + 1),
      positions = new Float32Array(vertices * 3),
      normals = new Float32Array(vertices * 3),
      uvs = new Float32Array(vertices * 2),
      indices = vertices > 65535 ? new Uint32Array(columns * rows * 6) : new Uint16Array(columns * rows * 6);
    for (let iz = 0, at = 0; iz <= rows; iz++) {
      for (let ix = 0; ix < side; ix++, at++) {
        positions[at * 3] = (ix / columns - 0.5) * width;
        positions[at * 3 + 2] = (iz / rows - 0.5) * depth;
        normals[at * 3 + 1] = 1;
        uvs[at * 2] = ix / columns;
        uvs[at * 2 + 1] = iz / rows;
      }
    }
    for (let iz = 0, at = 0; iz < rows; iz++) {
      for (let ix = 0; ix < columns; ix++) {
        const a = iz * side + ix,
          b = a + 1,
          d = a + side,
          e = d + 1;
        indices[at++] = a;
        indices[at++] = d;
        indices[at++] = b;
        indices[at++] = b;
        indices[at++] = d;
        indices[at++] = e;
      }
    }
    const geometry = new Geometry3D();
    geometry.setAttribute('position', new Attribute3D(positions, 3));
    geometry.setAttribute('normal', new Attribute3D(normals, 3));
    geometry.setAttribute('uv', new Attribute3D(uvs, 2));
    geometry.setIndex(indices);
    const material = createWaterMaterial3D(options);
    super(geometry, material);
    this.name = 'water';
    this.castShadow = false;
    this.#uniforms = material.shader!.uniforms;
    if (options.windDirection) this.#wind = { from: windAngle(options.windDirection), delta: 0, start: 0, duration: 0 };
    this.#sampler = filtersGrid(options) ? new WaterGridSampler(grid) : undefined;
    const size = requireCount3D(options.reflectionSize ?? 512, 'reflectionSize', TEXTURE3D_LIMITS.maxEdge);
    if (size > 0) {
      this.reflection = new PlanarReflection3D({ width: size, height: size });
      material.reflectionMap = this.reflection.texture;
    }
  }
  /** Seconds the waves have been running; set it to keep several clients in step. */
  get time(): number {
    const seconds = this.#uniforms[0]!;
    // A game may also seek by writing the public uniform directly.
    return (this.#wind || this.#sampler) && Math.fround(this.#clock) === seconds ? this.#clock : seconds;
  }
  set time(value: number) {
    this.#uniforms[0] = requireFinite3D(value, 'time');
    this.#clock = value;
    if (this.#wind) this.#sampleWind();
  }
  /** Turn short waves along the shortest arc in simulation seconds. Supply windDirection at construction. */
  turnWind(direction: readonly [number, number], seconds: number): void {
    if (!this.#wind || requireFinite3D(seconds, 'wind transition') < 0)
      throw new World3DError('WORLD3D_INPUT_INVALID', 'windDirection and non-negative seconds required');
    const from = Math.atan2(this.#uniforms[13]!, this.#uniforms[9]!),
      delta = windAngle(direction) - from;
    this.#wind.from = from;
    this.#wind.delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    this.#wind.duration = seconds;
    this.#wind.start = this.time;
    this.#sampleWind();
  }
  #sampleWind(): void {
    const wind = this.#wind!;
    const k = wind.duration > 0 ? Math.min(1, Math.max(0, (this.time - wind.start) / wind.duration)) : 1;
    const angle = wind.from + wind.delta * k * k * (3 - 2 * k);
    this.#uniforms[9] = Math.cos(angle);
    this.#uniforms[13] = Math.sin(angle);
  }
  get amplitude(): number {
    return this.#uniforms[1]!;
  }
  set amplitude(value: number) {
    this.#uniforms[1] = requireFinite3D(value, 'amplitude');
  }
  /** Advance the waves by a time step in seconds. */
  update(deltaSeconds: number): void {
    const dt = requireFinite3D(deltaSeconds, 'deltaSeconds');
    // Quantize only when uploading, never when accumulating a long-running wind transition.
    if (this.#wind || this.#sampler) this.time = this.time + dt;
    else this.#uniforms[0] = this.#uniforms[0]! + dt;
  }
  /** World height at a world point. The legacy analytic surface ignores sideways pull. */
  heightAt(x: number, z: number): number {
    return this.#sampleHeight(x, z, this.matrixWorld[13]!);
  }
  /** Height relative to still water. Filtered grids sample displaced triangles at unit scale. */
  waveHeightAt(x: number, z: number): number {
    return this.#sampleHeight(x, z, 0);
  }
  // Keep the legacy world query's order of addition at nonzero elevations.
  #sampleHeight(x: number, z: number, height: number): number {
    if (this.#sampler)
      return height + this.#sampler.height(this.#uniforms, this.matrixWorld[12]!, this.matrixWorld[14]!, x, z);
    const u = this.#uniforms,
      heading = Math.atan2(u[5]!, u[4]!);
    for (let i = 0; i < 4; i++) {
      const angle = heading + WAVE_TURN[i]!,
        k = (Math.PI * 2) / (u[2]! * WAVE_LENGTH[i]!);
      height +=
        u[1]! *
        WAVE_HEIGHT[i]! *
        Math.sin(k * (Math.cos(angle) * x + Math.sin(angle) * z) - Math.sqrt(9.81 * k) * u[3]! * u[0]!);
    }
    return height;
  }
  /**
   * Draw the scene's mirror image for this frame; call it before rendering
   * the main view. Returns false, and draws nothing, when the camera is under
   * the surface or true reflections are disabled.
   */
  renderReflection(renderer: ReflectionRenderer3D, scene: Scene3D, camera: Camera3D): boolean {
    if (!this.reflection) return false;
    this.updateWorldMatrix();
    this.#plane[3] = -this.matrixWorld[13]!;
    return this.reflection.render(renderer, scene, camera, this.#plane, [this]);
  }
  /** Test the horizontal wave height at a point, including beyond the rendered mesh edges. */
  isUnderwater(point: ArrayLike<number>): boolean {
    this.updateWorldMatrix();
    return point[1]! < this.heightAt(point[0]!, point[2]!);
  }
  /**
   * Give the scene the look of being under water while the camera is below
   * the surface: thick fog in the water's color. The scene's own fog is put
   * back when the camera comes up. Call it each frame; it returns whether the
   * camera is under water, where there is no mirror image to draw.
   */
  updateUnderwater(scene: Scene3D, camera: Camera3D, density = 0.06): boolean {
    camera.updateWorldMatrix();
    const eye = camera.matrixWorld,
      under = this.isUnderwater([eye[12]!, eye[13]!, eye[14]!]);
    if (!under || this.#fogOverride?.scene !== scene) this.restoreUnderwaterFog();
    if (under && !this.#fogOverride && !underwaterFogOwners.has(scene)) {
      density = requireFinite3D(density, 'density');
      if (density < 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'density');
      const tint = (this.material as Material3D).attenuationColor;
      const installed: NonNullable<Scene3D['fog']> = {
        kind: 'exponential',
        color: [tint[0]! * 1.6, tint[1]! * 1.6, tint[2]! * 1.6],
        density
      };
      const override = { scene, previous: scene.fog, installed };
      scene.fog = installed;
      underwaterFogOwners.set(scene, override);
      this.#fogOverride = override;
    }
    return under;
  }
  private restoreUnderwaterFog(): void {
    const override = this.#fogOverride;
    this.#fogOverride = undefined;
    if (!override || underwaterFogOwners.get(override.scene) !== override) return;
    underwaterFogOwners.delete(override.scene);
    // A later scene edit has already superseded our temporary value.
    if (override.scene.fog === override.installed) override.scene.fog = override.previous;
  }
  /** Release the geometry, the material and the mirror image. */
  dispose(): void {
    this.restoreUnderwaterFog();
    this.geometry.dispose();
    (this.material as Material3D).dispose();
    this.reflection?.dispose();
  }
}
/** Makes a water surface with waves, reflections and foam. */
export function createWater3D(options: WaterOptions3D = {}): Water3D {
  return new Water3D(options);
}

/**
 * The material Water3D uses, for a water surface on your own geometry: a
 * standard material that refracts, with the wave hooks attached. Advance
 * `material.shader.uniforms[0]`, the time in seconds, every frame.
 */
export function createWaterMaterial3D(options: WaterOptions3D = {}): Material3D {
  const amplitude = requireFinite3D(options.amplitude ?? 0.15, 'amplitude'),
    wavelength = requirePositive3D(options.wavelength ?? 9, 'wavelength'),
    speed = requireFinite3D(options.speed ?? 1, 'speed');
  const direction = options.direction ?? [1, 0.35],
    dx = requireFinite3D(direction[0], 'direction'),
    dz = requireFinite3D(direction[1], 'direction'),
    length = Math.hypot(dx, dz);
  if (length < 1e-6) throw new World3DError('WORLD3D_INPUT_INVALID', 'direction');
  const steepness = requireFinite3D(options.steepness ?? 0.5, 'steepness'),
    ripple = requireFinite3D(options.rippleStrength ?? 0.12, 'rippleStrength'),
    rippleLength = requirePositive3D(options.rippleLength ?? 0.9, 'rippleLength');
  const clarity = requireFinite3D(options.clarity ?? 0.85, 'clarity');
  if (steepness < 0 || steepness > 1 || clarity < 0 || clarity > 1)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'steepness and clarity are 0 to 1');
  const material = createStandardMaterial3D({
    color: options.color ?? 0x2f7f9f,
    roughness: options.roughness ?? 0.06,
    metallic: 0
  });
  const grid = filtersGrid(options) ? waterGrid(options) : undefined;
  const wind = options.windDirection === undefined ? undefined : windAngle(options.windDirection);
  const key = grid ? 'world3d-water-grid' : 'world3d-water';
  material.reflectionMask = options.reflectionMask ?? false;
  material.reflectionBlur = options.reflectionBlur ?? false;
  material.refractionDepthTest = options.refractionDepthTest ?? false;
  material.transmission = clarity;
  material.ior = 1.33;
  material.thickness = requireFinite3D(options.thickness ?? 0.5, 'thickness');
  const tint = colorFromHex(new Float32Array(3), options.color ?? 0x2f7f9f);
  if (options.deepColor === undefined) {
    material.attenuationColor[0] = tint[0]! * 0.25;
    material.attenuationColor[1] = tint[1]! * 0.35;
    material.attenuationColor[2] = tint[2]! * 0.45;
  } else colorFromHex(material.attenuationColor, options.deepColor);
  const depthFade = requirePositive3D(options.depthFade ?? 6, 'depthFade'),
    foamWidth = requireFinite3D(options.foamWidth ?? 0.5, 'foamWidth'),
    caustics = requireFinite3D(options.caustics ?? 0.35, 'caustics');
  material.attenuationDistance = depthFade;
  // Asking for the depth of the solid scene: shore, foam and caustics all depend on how deep the water is.
  material.softness = 1;
  // The underside is drawn too, for a camera below the surface.
  material.side = 'double';
  material.shader = createCustomShader3D({
    key: wind === undefined ? key : key + '-wind',
    glslVertex: grid ? GLSL_FILTERED_VERTEX : GLSL_VERTEX,
    wgslVertex: grid ? WGSL_FILTERED_VERTEX : WGSL_VERTEX,
    glslNormal: wind === undefined ? GLSL_NORMAL : WIND_GLSL_NORMAL,
    wgslNormal: wind === undefined ? WGSL_NORMAL : WGSL_WIND,
    glsl: wind === undefined ? GLSL_FRAGMENT : WIND_GLSL_FRAGMENT,
    wgsl: wind === undefined ? WGSL_FRAGMENT : WIND_WGSL_FRAGMENT,
    uniforms: [
      0,
      amplitude,
      wavelength,
      speed,
      dx / length,
      dz / length,
      steepness,
      ripple,
      rippleLength,
      wind === undefined ? 0.03 : Math.cos(wind),
      grid ? grid.width / grid.columns : 0,
      grid ? grid.depth / grid.rows : 0,
      foamWidth,
      wind === undefined ? (foamWidth > 0 ? 1 : 0) : Math.sin(wind),
      caustics,
      depthFade * 0.5
    ]
  });
  return material;
}
