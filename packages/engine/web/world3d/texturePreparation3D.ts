// SPDX-License-Identifier: Apache-2.0
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import type { Lod3D } from '../../rendering/world3d/helpers3D.js';
import type { Material3D } from '../../rendering/world3d/Material3D.js';
import type { Scene3D } from '../../rendering/world3d/Object3D.js';
import { LiveRayTexture3D } from '../../rendering/world3d/LiveRays3D.js';
import { StreamedTexture3D } from '../../rendering/world3d/StreamedTexture3D.js';
import {
  BLOCK_BYTES_3D,
  Texture3D,
  checkSource,
  isBlockPixels3D,
  isHalfFloatPixels3D,
  isTexturePixels3D,
  type BlockFormat3D
} from '../../rendering/world3d/Texture3D.js';
import { deviceSource3D } from './deviceSource3D.js';
import { yieldPreparationFrame3D } from './host3D.js';
import { inPreparationView3D, preparationDraws3D } from './pipelinePreparation3D.js';
import type { TextureImage3D, TextureStage3D } from './textureSlices3D.js';

/** Limits for one view's first material uploads. Every limit allows one row of pixels or blocks. */
export interface TexturePreparationOptions3D {
  /** CPU milliseconds per slice, 0.25 to 16. Defaults to 2. */
  budgetMs?: number;
  /** Bytes submitted per slice, excluding GPU mip generation. Defaults to 2 MiB. */
  maxBytesPerSlice?: number;
  /** Textures advanced per slice, 1 to 64. Defaults to 16. */
  maxPerSlice?: number;
  /** By default, resume in a task after the next animation callback. */
  yieldFrame?: () => Promise<void>;
  /** A custom yieldFrame must arrange its own cancellation while suspended. */
  signal?: AbortSignal;
}

interface TexturePort {
  readonly shadowsEnabled: boolean;
  check(): void;
  cached(texture: Texture3D): boolean;
  supported(format: BlockFormat3D, srgb: boolean): boolean;
  start(texture: Texture3D, image: TextureImage3D): TextureStage3D;
}

function* maps(material: Material3D): Generator<Texture3D | undefined> {
  yield material.normalMap;
  const splat = material.splat;
  if (splat) {
    yield splat.weights;
    yield* splat.layers;
  } else {
    yield material.map;
    yield material.metallicRoughnessMap;
    yield material.occlusionMap;
    yield material.emissiveMap;
    yield material.lightMap;
  }
  yield material.reflectionMap;
  const own = material.shader?.textures,
    extension = material.extension;
  if (own) for (const map of own) if (map instanceof Texture3D) yield map;
  if (extension)
    for (const { name } of extension.program.textures) {
      const map = extension.textures[name];
      if (map instanceof Texture3D) yield map;
    }
}

interface Pending {
  readonly texture: Texture3D;
  readonly version: number;
  readonly stage: TextureStage3D;
  readonly bytes: number;
  readonly unsubscribe: () => void;
  waits: number;
}

/** Track candidates outside the draw cache so a cancelled or partially written chain is never sampled. */
export class TexturePreparation3D {
  readonly #active = new Set<Pending>();
  #claims = new WeakMap<Texture3D, number>();

  constructor(
    readonly size: (image: TextureImage3D, mipmaps: boolean, width: number, height: number) => number,
    readonly account: (change: number) => void
  ) {}

  /** A loading view can keep drawing after one texture is ready but before its neighbours are. */
  holds(texture: Texture3D): boolean {
    return this.#claims.has(texture);
  }

  clear(lost: boolean): void {
    this.#claims = new WeakMap();
    for (const job of this.#active) this.#end(job, false, lost);
  }

  #end(job: Pending, commit: boolean, lost = false): void {
    if (!this.#active.delete(job)) return;
    job.unsubscribe();
    this.account(-job.bytes);
    if (!lost) job.stage.finish(commit);
  }

  async run(
    owner: object,
    scene: Scene3D,
    camera: Camera3D,
    options: TexturePreparationOptions3D,
    port: TexturePort
  ): Promise<void> {
    if (scene?.kind !== 'scene' || camera?.kind !== 'camera' || !options || typeof options !== 'object')
      throw new World3DError('WORLD3D_INPUT_INVALID', 'texture preparation options');
    const { budgetMs = 2, maxBytesPerSlice = 2097152, maxPerSlice = 16, signal, yieldFrame } = options;
    if (
      !Number.isFinite(budgetMs) ||
      budgetMs < 0.25 ||
      budgetMs > 16 ||
      !Number.isSafeInteger(maxBytesPerSlice) ||
      maxBytesPerSlice < 1 ||
      !Number.isInteger(maxPerSlice) ||
      maxPerSlice < 1 ||
      maxPerSlice > 64 ||
      (yieldFrame !== undefined && typeof yieldFrame !== 'function') ||
      (signal !== undefined &&
        (!signal ||
          typeof signal.aborted !== 'boolean' ||
          typeof signal.addEventListener !== 'function' ||
          typeof signal.removeEventListener !== 'function'))
    )
      throw new World3DError('WORLD3D_INPUT_INVALID', 'texture preparation options');
    const claims = this.#claims;
    const check = (): void => {
      port.check();
      if (claims !== this.#claims) throw new World3DError('WORLD3D_CONTEXT_LOST', 'texture preparation');
      if (signal?.aborted)
        throw new World3DError('WORLD3D_RESOURCE_FAILED', 'texture preparation cancelled', signal.reason);
    };
    const pause = yieldFrame ?? (() => yieldPreparationFrame3D(signal));
    const jobs = new Set<Pending>(),
      visited = new Set<Material3D>(),
      seen = new Map<Texture3D, number>();
    const checkVersion = (texture: Texture3D, version: number): void => {
      if (texture.isDisposed) throw new World3DError('WORLD3D_DISPOSED', 'texture preparation input');
      if (texture.version !== version)
        throw new World3DError('WORLD3D_RESOURCE_FAILED', 'texture changed during preparation');
    };
    let deadline = 0,
      steps = 0,
      left = 0,
      slots = 0;
    const resume = async (): Promise<void> => {
      await pause();
      check();
      deadline = performance.now() + budgetMs;
      steps = 0;
      left = maxBytesPerSlice;
      slots = maxPerSlice;
      for (const job of jobs) {
        const { texture, version, stage } = job;
        checkVersion(texture, version);
        const state = stage.poll();
        if (state === 'writing' || (state === 'pending' && ++job.waits < 120)) continue;
        if (state !== 'ready') throw new World3DError('WORLD3D_RESOURCE_FAILED', 'texture upload refused or timed out');
        checkSource(texture.source);
        // A normal render or another preparation may already have made this exact version available.
        this.#end(job, !port.cached(texture));
        jobs.delete(job);
      }
    };
    check();
    if (!scene.children.length) return;
    await resume();
    const levels = new Map<Lod3D, Set<number>>();
    camera.updateViewMatrices();
    try {
      for (const draw of preparationDraws3D(scene, camera, 'canvas', undefined, port.shadowsEnabled, 0)) {
        if (++steps >= 256 || performance.now() >= deadline) await resume();
        if (!draw) continue;
        const { mesh, material } = draw.item;
        if (visited.has(material) || !inPreparationView3D(owner, mesh, camera, draw.kind === 'depth', levels)) continue;
        visited.add(material);
        for (const texture of maps(material)) {
          if (!texture || texture instanceof LiveRayTexture3D || seen.has(texture)) continue;
          const version = texture.version;
          seen.set(texture, version);
          claims.set(texture, (claims.get(texture) ?? 0) + 1);
          checkVersion(texture, version);
          if (port.cached(texture)) continue;
          if (!slots || left <= 0 || performance.now() >= deadline) await resume();
          while (jobs.size >= maxPerSlice) await resume();
          checkVersion(texture, version);
          if (port.cached(texture)) continue;
          const image = deviceSource3D(
            texture.source,
            format => port.supported(format, texture.colorSpace === 'srgb'),
            texture instanceof StreamedTexture3D
          );
          // Browser images, render targets and video have no portable source rows to slice.
          if (!isBlockPixels3D(image) && !isHalfFloatPixels3D(image) && !isTexturePixels3D(image)) continue;
          // A row that does not fit in an empty slice may run on its own, never on another texture's remainder.
          const firstRow = isBlockPixels3D(image)
            ? Math.ceil(image.width / 4) * BLOCK_BYTES_3D[image.format]
            : image.width * 4 * image.data.BYTES_PER_ELEMENT;
          if (left < maxBytesPerSlice && left < firstRow) {
            await resume();
            checkVersion(texture, version);
            if (port.cached(texture)) continue;
          }
          check();
          const stage = port.start(texture, image);
          const bytes =
            texture instanceof StreamedTexture3D ? 0 : this.size(image, texture.mipmaps, stage.width, stage.height);
          const job: Pending = {
            texture,
            version,
            stage,
            bytes,
            waits: 0,
            unsubscribe: texture.onDispose(() => this.#end(job, false))
          };
          this.account(bytes);
          this.#active.add(job);
          jobs.add(job);
          do {
            // A microtask can retire this job after resume polls it and before this continuation runs.
            check();
            checkVersion(texture, version);
            const used = stage.advance(left, deadline);
            left -= used;
            slots--;
            if (stage.poll() !== 'writing') break;
            await resume();
          } while (true);
        }
      }
      // Do not stack the first draw on the last upload, or publish ahead of a device check.
      while (jobs.size) await resume();
      check();
      for (const [texture, version] of seen) checkVersion(texture, version);
    } finally {
      // Concurrent preparations can share a hit. A late completion only updates its own device generation.
      for (const texture of seen.keys()) {
        const count = claims.get(texture)!;
        if (count === 1) claims.delete(texture);
        else claims.set(texture, count - 1);
      }
      for (const job of jobs) this.#end(job, false);
    }
  }
}
