// SPDX-License-Identifier: Apache-2.0
// One static scene, one perspective view and one sun. A host without the optional accelerator stays on raster.
import { captureLiveGeometry3D, type BakeSceneOptions3D } from './BakeGeometry3D.js';
import type { Camera3D } from './Camera3D.js';
import { requireFinite3D, requirePositive3D, World3DError } from './core3D.js';
import type { Light3D } from './Light3D.js';
import type { Material3D } from './Material3D.js';
import type { Object3D } from './Object3D.js';
import { Texture3D } from './Texture3D.js';

/** The optional EgretDesktop.liveRays bridge. Operations run on the configured device only. */
export interface LiveRayHost3D {
  probe(): { available: boolean; dedicatedMiB?: number; adapter?: string; reason?: string };
  open(positions: Float32Array, albedo: Float32Array, width: number, height: number): void;
  frame(view: Float32Array, out: Uint8Array): { gpuMs: number | null };
  close(): void;
}

/** Select receivers explicitly. Neither the world nor its material maps are changed on an unsupported host. */
export interface LiveRayOptions3D extends BakeSceneOptions3D {
  readonly host?: LiveRayHost3D;
  readonly sun: Light3D;
  /** A standard horizontal water surface with no planar mirror already assigned. */
  readonly water?: Material3D;
  /** Opaque materials with receiveShadow on the mesh. The selected sun must be the first directional light. */
  readonly receivers?: readonly Material3D[];
  readonly maxTier?: RayTier3D;
  readonly budgetMs?: number;
  /** Stopwatch in milliseconds. Include the native wait and readback even if GPU timestamps are unavailable. */
  readonly now: () => number;
  /** Half angle of the light disc in radians. Defaults to 0.012. */
  readonly sunRadius?: number;
  /** Maximum ray length in metres. Defaults to 100. */
  readonly distance?: number;
  /** Upper bound checked before upload. Defaults to 524288. */
  readonly maxTriangles?: number;
  /** Skip sun tests on deeply back-facing geometric normals. Leave off for strong normal maps or two-sided leaves. */
  readonly skipBackfaces?: boolean;
}

/** Change effects between views without rebuilding the static acceleration structure. */
export interface LiveRayView3D {
  readonly reflections?: boolean;
  readonly shadows?: boolean;
  readonly level?: number;
}

/** Live statistics. The same record is reused. Read or copy it after update, before the next view. */
export interface LiveRayStats3D {
  tier: RayTier3D;
  reason: string;
  width: number;
  height: number;
  samples: number;
  triangles: number;
  opens: number;
  frames: number;
  gpuMs: number | null;
  bridgeMs: number;
  active: boolean;
  reflections: boolean;
  shadows: boolean;
}

/** Owns one native static snapshot and one display texture. Recreate it after a device change. */
export interface LiveRays3D {
  readonly stats: Readonly<LiveRayStats3D>;
  /** Optionally build the static scene and reserve native resources while loading, after canvas setup. */
  prepare(camera: Camera3D): boolean;
  /** During loading, draw raster first and the selected ray variant second. Keep both draws off the visible timeline. */
  warmup(camera: Camera3D, draw: () => void, view?: LiveRayView3D): boolean;
  /** Immediately before the main render. Call again for each camera or sun change. */
  update(camera: Camera3D, view?: LiveRayView3D): boolean;
  /** Drop the old snapshot after static geometry, transforms or colours change. */
  invalidate(): void;
  dispose(): void;
}

const owners = new WeakSet<LiveRayHost3D>();
export class LiveRayTexture3D extends Texture3D {
  constructor(
    readonly widthPx: number,
    readonly heightPx: number,
    readonly pixels: Uint8Array
  ) {
    super(
      { width: widthPx, height: heightPx, data: pixels },
      { colorSpace: 'linear', flipY: false, mipmaps: false, wrapS: 'clamp', wrapT: 'clamp' }
    );
  }
}
interface Binding {
  readonly camera: Camera3D;
  readonly sun: Light3D;
  readonly texture: LiveRayTexture3D;
  readonly kind: 'water' | 'shadow';
}
const bindings = new WeakMap<Material3D, Binding>();
let active = 0;
/** Internal renderer lookup. A second camera, an auxiliary view or a conventional mirror retains its own lighting. */
export function liveBinding3D(material: Material3D, camera: Camera3D | undefined, sun: Light3D | undefined) {
  if (!active || !camera || material.reflectionMap) return;
  const bound = bindings.get(material);
  return bound && bound.camera === camera && bound.sun === sun && !bound.texture.isDisposed ? bound : undefined;
}
const emptyView: LiveRayView3D = {};
const invalid = (message: string) => new World3DError('WORLD3D_INPUT_INVALID', 'live rays: ' + message);

/** Enable opt-in desktop reflections and sun shadows. Unavailable devices never capture or upload the scene. */
export function createLiveRays3D(root: Object3D, options: LiveRayOptions3D): LiveRays3D {
  const { host, sun, water, sunRadius = 0.012, distance = 100, now, maxTriangles = 524288 } = options;
  const receivers = [...new Set(options.receivers ?? [])];
  if (
    sun?.lightType !== 'directional' ||
    typeof now !== 'function' ||
    !Number.isFinite(sunRadius) ||
    sunRadius < 0 ||
    sunRadius > 0.25 ||
    !Number.isFinite(distance) ||
    distance <= 0 ||
    distance > 1000000 ||
    !Number.isInteger(maxTriangles) ||
    maxTriangles < 1 ||
    maxTriangles > 1048576
  )
    throw invalid('sun, clock or tracing range');
  if (water && (water.shading !== 'standard' || receivers.includes(water))) throw invalid('water material');
  let capability;
  try {
    if (host && options.maxTier !== 'raster' && (water || receivers.length > 0)) capability = host.probe();
  } catch {
    /* An optional native capability must not prevent first paint. */
  }
  const policy = createRayBudget3D({
    available: capability?.available === true,
    dedicatedMiB: capability?.dedicatedMiB ?? 0,
    ...(options.maxTier === undefined ? {} : { maxTier: options.maxTier }),
    ...(options.budgetMs === undefined ? {} : { budgetMs: options.budgetMs })
  });
  const stats: LiveRayStats3D = {
    tier: policy.tier,
    reason: capability?.reason || policy.reason,
    width: 0,
    height: 0,
    samples: 0,
    triangles: 0,
    opens: 0,
    frames: 0,
    gpuMs: null,
    bridgeMs: 0,
    active: false,
    reflections: false,
    shadows: false
  };
  let buffer: Uint8Array | undefined, image: LiveRayTexture3D | undefined;
  let capacityWidth = 0,
    capacityHeight = 0;
  let disposed = false,
    owned = false,
    warming = false,
    previous: Camera3D | undefined;
  const params = new Float32Array(24);
  const attached: Material3D[] = [];
  function detach() {
    for (const material of attached) {
      bindings.delete(material);
      active--;
      if (!material.isDisposed) material.touch();
    }
    attached.length = 0;
    stats.active = stats.reflections = stats.shadows = false;
    previous = undefined;
  }
  function release() {
    detach();
    if (owned && host) {
      owners.delete(host);
      owned = false;
      try {
        host.close();
      } catch {
        /* Device loss can also close the session. */
      }
    }
    image?.dispose();
    image = undefined;
    buffer = undefined;
    stats.width = stats.height = stats.samples = 0;
  }
  function attach(material: Material3D, binding: Binding) {
    if (material.reflectionMap || material.isDisposed || bindings.has(material)) throw invalid('occupied receiver');
    bindings.set(material, binding);
    active++;
    material.touch();
    attached.push(material);
  }
  function stop(reason: string) {
    policy.fail();
    release();
    stats.tier = 'raster';
    stats.reason = reason;
    return false;
  }
  function vector(index: number, matrix: Float32Array, offset: number, sign: number, w: number) {
    const x = matrix[offset]!,
      y = matrix[offset + 1]!,
      z = matrix[offset + 2]!;
    const mul = sign / Math.hypot(x, y, z);
    params[index] = x * mul;
    params[index + 1] = y * mul;
    params[index + 2] = z * mul;
    params[index + 3] = w;
  }
  function prepare(camera: Camera3D) {
    if (disposed) throw new World3DError('WORLD3D_DISPOSED', 'live rays');
    if (!host || policy.tier === 'raster') return false;
    if (
      camera.projectionKind !== 'perspective' ||
      camera.customProjection ||
      !Number.isFinite(camera.aspect) ||
      camera.aspect < 0.25 ||
      camera.aspect > 5
    ) {
      detach();
      stats.reason = 'unsupported-view';
      return false;
    }
    const width = Math.min(policy.width, Math.round(400 * camera.aspect));
    const height = Math.min(400, Math.round(width / camera.aspect));
    try {
      if (!buffer) {
        if (owners.has(host)) return stop('busy');
        const geometry = captureLiveGeometry3D(root, options, maxTriangles);
        stats.triangles = geometry.positions.length / 9;
        if (!stats.triangles) return stop('empty');
        capacityWidth = policy.width;
        capacityHeight = 400;
        host.open(geometry.positions, geometry.albedo, capacityWidth, capacityHeight);
        owners.add(host);
        owned = true;
        stats.opens++;
        buffer = new Uint8Array(capacityWidth * capacityHeight * 4);
      }
      if (!image || width !== stats.width || height !== stats.height) {
        detach();
        image?.dispose();
        image = new LiveRayTexture3D(width, height, buffer.subarray(0, width * height * 4));
        stats.width = width;
        stats.height = height;
      }
      return true;
    } catch (error) {
      return stop(error instanceof Error ? error.message : 'host-open');
    }
  }
  return {
    stats,
    prepare,
    warmup(camera, draw, view = emptyView) {
      if (warming || typeof draw !== 'function') throw invalid('warmup callback');
      if (!prepare(camera)) return false;
      warming = true;
      try {
        // Compile the fallback before first play. A budget drop must not pay for its first pipeline.
        detach();
        draw();
        if (!this.update(camera, view)) return false;
        draw();
        return true;
      } finally {
        warming = false;
        detach();
      }
    },
    update(camera, view = emptyView) {
      if (disposed) throw new World3DError('WORLD3D_DISPOSED', 'live rays');
      stats.gpuMs = null;
      stats.bridgeMs = 0;
      if (!host || policy.tier === 'raster') {
        if (owned) stop(policy.reason);
        return false;
      }
      const level = view.level ?? 0;
      if (!Number.isFinite(level)) throw invalid('water level');
      if (
        camera.projectionKind !== 'perspective' ||
        camera.customProjection ||
        !Number.isFinite(camera.aspect) ||
        camera.aspect < 0.25 ||
        camera.aspect > 5 ||
        !sun.visible ||
        sun.intensity <= 0
      ) {
        detach();
        stats.reason = 'unsupported-view';
        return false;
      }
      camera.updateWorldMatrix();
      const m = camera.matrixWorld;
      const reflect = !!water && !water.reflectionMap && view.reflections !== false && m[13]! > level;
      const shadow = receivers.length > 0 && view.shadows !== false;
      if (!reflect && !shadow) {
        detach();
        stats.reason = 'inactive';
        return false;
      }
      if (!prepare(camera) || !image || !buffer) return false;
      try {
        sun.updateWorldMatrix();
        params[0] = m[12]!;
        params[1] = m[13]!;
        params[2] = m[14]!;
        params[3] = level;
        vector(4, m, 8, -1, Math.tan((camera.fov * Math.PI) / 360) / camera.zoom);
        vector(8, m, 0, 1, camera.aspect);
        vector(12, m, 4, 1, distance);
        vector(16, sun.matrixWorld, 8, 1, sunRadius);
        params[20] = reflect ? 1 : 0;
        stats.samples = shadow ? policy.samples : 0;
        params[21] = stats.samples;
        params[22] = options.skipBackfaces ? 1 : 0;
        params[23] = stats.width + stats.height * 1024;
        const start = now();
        const result = host.frame(params, buffer);
        stats.bridgeMs = now() - start;
        stats.gpuMs = result.gpuMs;
        if (!warming) stats.frames++;
        stats.tier = policy.tier;
        stats.reason = policy.reason;
        image.touch();
        if (previous !== camera || reflect !== stats.reflections || shadow !== stats.shadows) {
          detach();
          if (reflect && water) attach(water, { camera, sun, kind: 'water', texture: image });
          if (shadow) {
            const record: Binding = { camera, sun, kind: 'shadow', texture: image };
            for (const material of receivers) attach(material, record);
          }
          previous = camera;
          stats.active = true;
          stats.reflections = reflect;
          stats.shadows = shadow;
        }
        // The native stopwatch includes the fence wait. Do not add dispatch time a second time.
        if (!warming) policy.record(Math.max(stats.bridgeMs, stats.gpuMs ?? 0));
        return true;
      } catch (error) {
        return stop(error instanceof Error ? error.message : 'host-failed');
      }
    },
    invalidate() {
      release();
      stats.triangles = 0;
    },
    dispose() {
      if (!disposed) {
        release();
        disposed = true;
      }
    }
  };
}

// The host supplies capabilities and measured costs. No timers, hardware probes or graphics device are needed here.

/** Highest to lowest ray workload. Raster uses no rays. */
export type RayTier3D = 'high' | 'medium' | 'low' | 'raster';

/** Initial limits and the time allowed for the ray work alone. */
export interface RayBudgetOptions3D {
  /** True when the host can actually trace rays for this effect. */
  readonly available: boolean;
  /** Dedicated video memory in MiB. Missing or zero starts at low when tracing is available. */
  readonly dedicatedMiB?: number;
  /** An application can lower the hardware ceiling, never raise it. */
  readonly maxTier?: RayTier3D;
  /** Positive millisecond budget. Defaults to 3. */
  readonly budgetMs?: number;
}

/** A one-way budget for one effect. Create a new one when the device or workload changes. */
export interface RayBudget3D {
  readonly tier: RayTier3D;
  readonly samples: 0 | 4 | 8 | 16;
  readonly width: number;
  /** Why this tier was selected: unavailable, unknown-memory, memory, max-tier, budget or failed. */
  readonly reason: string;
  /** Record one completed measurement in milliseconds. Returns true only on a tier change. */
  record(costMs: number): boolean;
  /** Stop tracing immediately after a failure. An already terminal choice retains its reason. */
  fail(): void;
}

const tiers = ['high', 'medium', 'low', 'raster'] as const;
const samples = [16, 8, 4, 0] as const;
const widths = [512, 384, 256, 0] as const;
const windowSize = 60;
const tolerated = windowSize - Math.ceil(windowSize * 0.95);
const invalidBudget = (field: string) => new World3DError('WORLD3D_INPUT_INVALID', 'ray budget ' + field);

/**
 * Start at most at high for 12 GiB or more, medium for 8 GiB or more, otherwise low.
 * Two consecutive, non-overlapping windows of 60 measurements over budget at P95 lower one tier.
 * Each tier starts with a fresh window. A cheaper frame or a quiet scene never promotes the effect.
 */
export function createRayBudget3D(options: RayBudgetOptions3D): RayBudget3D {
  if (!options || typeof options.available !== 'boolean') throw invalidBudget('availability');
  const { available, dedicatedMiB = 0, maxTier = 'high', budgetMs = 3 } = options;
  if (requireFinite3D(dedicatedMiB, 'dedicated MiB') < 0) throw invalidBudget('dedicated MiB');
  requirePositive3D(budgetMs, 'ray budget in milliseconds');
  const ceiling = tiers.indexOf(maxTier);
  if (ceiling < 0) throw invalidBudget('maximum tier');
  const hardware = dedicatedMiB >= 12288 ? 0 : dedicatedMiB >= 8192 ? 1 : 2;
  const raster = tiers.length - 1;
  let level = available ? Math.max(hardware, ceiling) : raster;
  let reason = !available
    ? 'unavailable'
    : ceiling > hardware
      ? 'max-tier'
      : dedicatedMiB
        ? 'memory'
        : 'unknown-memory';
  let count = 0,
    over = 0,
    slowWindows = 0;
  const budget: RayBudget3D = {
    get tier() {
      return tiers[level]!;
    },
    get samples() {
      return samples[level]!;
    },
    get width() {
      return widths[level]!;
    },
    get reason() {
      return reason;
    },
    record(costMs) {
      if (requireFinite3D(costMs, 'ray cost in milliseconds') < 0) throw invalidBudget('negative cost');
      if (level === raster) return false;
      // The nearest-rank P95 is the 57th smallest of 60 costs. It exceeds the limit exactly when
      // at least four measurements exceed it. Count those instead of allocating and sorting a sample array.
      if (costMs > budgetMs) over++;
      if (++count < windowSize) return false;
      slowWindows = over > tolerated ? slowWindows + 1 : 0;
      count = over = 0;
      if (slowWindows < 2) return false;
      slowWindows = 0;
      level++;
      reason = 'budget';
      return true;
    },
    fail() {
      if (level === raster) return;
      level = raster;
      reason = 'failed';
    }
  };
  return Object.freeze(budget);
}
