// SPDX-License-Identifier: Apache-2.0
// One renderer and device generation own the material cache. Never retain a second CPU image.
import { detailMaterial3D, detailMip3D, detailTexture3D, detailTier3D } from '../../rendering/world3d/detail3D.js';
import type { Renderer3DInfo } from './frame3D.js';
import type { Material3D } from '../../rendering/world3d/Material3D.js';
import { StreamedTexture3D } from '../../rendering/world3d/StreamedTexture3D.js';
import {
  TextureStreaming3D,
  type StreamAllocation3D,
  type StreamBackend3D,
  type TextureStreamingSettings3D
} from './textureStreaming3D.js';
import type { RenderList3D } from '../../rendering/world3d/RenderList3D.js';
import {
  COMPRESSED_BLOCK_BYTES_3D,
  isCompressedPixels3D,
  Texture3D,
  type CompressedPixels3D
} from '../../rendering/world3d/Texture3D.js';

// These are logical material allocations, not a guess at free physical memory. Leave room for both copies.
const MiB = 1024 * 1024;
const pressure = 64 * MiB;
const release = 48 * MiB;
const peakLimit = 96 * MiB;
const uploadLimit = 8 * MiB;

export interface TextureAllocation3D extends StreamAllocation3D {
  bytes: number;
  firstMip: number;
  revision: number;
}

/** Native work can become ready asynchronously. Only a later render can publish the candidate. */
export interface TextureReplacement3D {
  poll(): 'pending' | 'ready' | 'failed';
  finish(commit: boolean): void;
}

interface Page {
  readonly texture: Texture3D;
  readonly entry: TextureAllocation3D;
  readonly full: number;
  readonly width: number;
  readonly height: number;
  readonly levels: number;
  readonly format: CompressedPixels3D['format'];
  seen: number;
  protectedUntil: number;
  retry: number;
}

interface Transfer {
  page: Page;
  first: number;
  bytes: number;
  candidate: TextureReplacement3D;
  started: number;
}

function byteSize(width: number, height: number, levels: number, source: Texture3D['source']): number {
  const compressed = isCompressedPixels3D(source);
  const edge = compressed ? 4 : 1;
  const block = compressed ? COMPRESSED_BLOCK_BYTES_3D[source.format] : 4;
  let bytes = 0;
  for (let level = 0; level < levels; level++) {
    bytes += Math.ceil(width / edge) * Math.ceil(height / edge) * block;
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
  }
  return bytes;
}

// Replacements must be reversible within one upload allowance. Whole base blocks after either drop
// keep the authored dimensions and UVs identical on both backends. Updates opt out for this texture's life.
function recoverable(texture: Texture3D, bytes: number): boolean {
  const source = texture.source;
  return (
    texture.version === 1 &&
    bytes <= uploadLimit &&
    !texture.flipY &&
    detailTexture3D(texture) &&
    isCompressedPixels3D(source) &&
    source.levels.length > 1 &&
    source.width >= 512 &&
    source.height >= 512 &&
    source.width % 16 === 0 &&
    source.height % 16 === 0
  );
}

// Verify again at publication and eviction. The owner can detach a level after staging,
// and a shared or resizable view cannot guarantee a later full-resolution upload.
function sourceIntact(page: Page): boolean {
  const source = page.texture.source;
  if (
    !isCompressedPixels3D(source) ||
    source.width !== page.width ||
    source.height !== page.height ||
    source.format !== page.format ||
    source.levels.length !== page.levels
  )
    return false;
  for (let i = 0; i < page.levels; i++) {
    const data = source.levels[i];
    if (
      !(data instanceof Uint8Array) ||
      !(data.buffer instanceof ArrayBuffer) ||
      ('resizable' in data.buffer && data.buffer.resizable === true) ||
      data.byteLength !== byteSize(Math.max(1, page.width >> i), Math.max(1, page.height >> i), 1, source)
    )
      return false;
  }
  return true;
}

// The material policy also receives the view whose projected sizes it can use.
const adaptiveMaterial: (material: Material3D, view: RenderList3D) => boolean = detailMaterial3D;

export class TextureResidency3D {
  /** Textures read level by level from their files. They have a budget and counters of their own. */
  readonly streaming: TextureStreaming3D;
  readonly #pages = new Map<Texture3D, Page>();
  #pending: Transfer | undefined;
  #frame = 0;
  #observationFrame = 0;
  #revision = 0;
  #underPressure = false;
  readonly #counts = {
    residentBytes: 0,
    fullBytes: 0,
    pendingBytes: 0,
    peakBytes: 0,
    replacementUploadBytes: 0,
    replacements: 0,
    failures: 0,
    evictions: 0
  };

  constructor(
    readonly owner: object,
    readonly prepare: (texture: Texture3D, source: CompressedPixels3D) => TextureReplacement3D,
    readonly evict: (texture: Texture3D) => void,
    stream: StreamBackend3D,
    settings: TextureStreamingSettings3D
  ) {
    this.streaming = new TextureStreaming3D(owner, stream, settings);
  }

  get info(): NonNullable<Renderer3DInfo['textureResidency']> {
    const counts = this.#counts;
    return Object.freeze({
      get residentBytes() {
        return counts.residentBytes;
      },
      get fullBytes() {
        return counts.fullBytes;
      },
      get peakBytes() {
        return counts.peakBytes;
      },
      get pendingBytes() {
        return counts.pendingBytes;
      },
      get replacementUploadBytes() {
        return counts.replacementUploadBytes;
      },
      get replacements() {
        return counts.replacements;
      },
      get failures() {
        return counts.failures;
      },
      get evictions() {
        return counts.evictions;
      }
    });
  }

  register(texture: Texture3D, entry: TextureAllocation3D, width: number, height: number, levels: number): void {
    if (entry.bytes) this.release(texture, entry);
    if (texture instanceof StreamedTexture3D) {
      entry.revision = ++this.#revision;
      this.streaming.register(texture, entry);
      return;
    }
    entry.bytes = byteSize(width, height, levels, texture.source);
    entry.firstMip = 0;
    entry.revision = ++this.#revision;
    const counts = this.#counts;
    counts.residentBytes += entry.bytes;
    counts.fullBytes += entry.bytes;
    counts.peakBytes = Math.max(counts.peakBytes, counts.residentBytes + counts.pendingBytes);
    if (recoverable(texture, entry.bytes) && isCompressedPixels3D(texture.source)) {
      this.#pages.set(texture, {
        texture,
        entry,
        full: entry.bytes,
        width,
        height,
        levels,
        format: texture.source.format,
        seen: this.#frame,
        protectedUntil: -1,
        retry: 0
      });
    }
  }

  /** A streamed chain took the place of another: bindings made for the old one are out of date. */
  revise(entry: TextureAllocation3D): void {
    entry.revision = ++this.#revision;
  }

  release(texture: Texture3D, entry: TextureAllocation3D): void {
    this.streaming.release(texture);
    if (this.#pending?.page.texture === texture) this.finish(false);
    const page = this.#pages.get(texture);
    this.#counts.fullBytes -= page?.full ?? entry.bytes;
    this.#counts.residentBytes -= entry.bytes;
    this.#pages.delete(texture);
    entry.bytes = 0;
  }

  /** A lost device owns its old handles. Late promises only update their detached proof, never this cache. */
  clear(lost: boolean): void {
    this.streaming.clear(lost);
    if (!lost) this.finish(false);
    this.#pending = undefined;
    this.#pages.clear();
    this.#underPressure = false;
    const counts = this.#counts;
    for (const name of Object.keys(counts) as (keyof typeof counts)[]) counts[name] = 0;
  }

  /** Read every consumer before a shadow, colour or overlay binding can use the replacement. */
  begin(view: RenderList3D, main: boolean): void {
    if (!this.#pages.size) return;
    const counts = this.#counts;
    if (counts.fullBytes <= release) this.#underPressure = false;
    else if (counts.residentBytes > pressure) this.#underPressure = true;
    if (
      !this.#pending &&
      counts.residentBytes === counts.fullBytes &&
      (counts.residentBytes <= pressure || detailTier3D(this.owner) === 'high')
    )
      return;
    // Main draws own the transfer budget. Offscreen demands must survive until the
    // next main draw even when that draw does not use the texture itself.
    this.#observationFrame = this.#frame + 1;
    if (main) this.#frame++;
    for (const item of view.opaque) this.observe(item.material, view);
    for (const item of view.transparent) this.observe(item.material, view);
    for (const caster of view.shadowCasters) {
      const material = caster.material;
      if (Array.isArray(material)) {
        for (const part of material) this.observe(part, view);
      } else this.observe(material as Material3D, view);
    }
    if (!main) return;
    if (this.#pending) {
      const { page, first, started, candidate } = this.#pending;
      if (
        page.seen !== this.#frame ||
        this.desired(page) !== first ||
        counts.residentBytes + counts.pendingBytes > peakLimit
      )
        this.finish(false);
      else {
        let status: ReturnType<TextureReplacement3D['poll']>;
        try {
          status = candidate.poll();
        } catch {
          status = 'failed';
        }
        if (status === 'pending' && this.#frame - started < 120) return;
        if (status === 'ready' && !sourceIntact(page)) status = 'failed';
        if (status !== 'ready') this.failed(page);
        this.finish(status === 'ready');
      }
    }
    let chosen: Page | undefined;
    let first = 0;
    for (const page of this.#pages.values()) {
      if (page.seen !== this.#frame) {
        if (
          this.#underPressure &&
          this.#frame - page.seen > 120 &&
          page.retry <= this.#frame &&
          page.texture.version === 1
        ) {
          if (!sourceIntact(page)) {
            page.retry = this.#frame + 120;
            continue;
          }
          this.evict(page.texture);
          counts.evictions++;
          return;
        }
        continue;
      }
      if (page.retry > this.#frame) continue;
      const level = this.desired(page);
      if (level === page.entry.firstMip) continue;
      const restoring = level < page.entry.firstMip;
      if (!restoring && counts.residentBytes <= pressure) continue;
      if (restoring || !chosen || page.full > chosen.full) {
        chosen = page;
        first = level;
        if (restoring) break;
      }
    }
    if (chosen) this.start(chosen, first);
  }

  private observe(material: Material3D, view: RenderList3D): void {
    const adaptive = adaptiveMaterial(material, view);
    this.use(material.map, adaptive);
    this.use(material.normalMap, adaptive);
    this.use(material.metallicRoughnessMap, adaptive);
    this.use(material.occlusionMap, adaptive);
    this.use(material.emissiveMap, adaptive);
    this.use(material.lightMap, adaptive);
    this.use(material.reflectionMap, false);
    if (material.splat) {
      for (const layer of material.splat.layers) this.use(layer, adaptive);
      this.use(material.splat.weights, false);
    }
    const own = material.shader?.textures;
    if (own) for (const texture of own) if (texture instanceof Texture3D) this.use(texture, false);
    const extension = material.extension;
    if (extension)
      for (const { name, kind } of extension.program.textures)
        if (kind === '2d') this.use(extension.textures[name] as Texture3D | undefined, false);
  }
  private use(texture: Texture3D | undefined, adaptive: boolean): void {
    if (!texture) return;
    const page = this.#pages.get(texture);
    if (!page) return;
    page.seen = this.#observationFrame;
    // A later, less demanding draw (including another camera) cannot revoke this claim.
    if (!adaptive) page.protectedUntil = this.#observationFrame + 8;
  }

  private desired(page: Page): number {
    const { texture, entry, full } = page;
    if (texture.version !== 1 || texture.isDisposed) return entry.firstMip;
    const source = texture.source;
    if (
      !this.#underPressure ||
      this.#frame <= page.protectedUntil ||
      !recoverable(texture, full) ||
      !isCompressedPixels3D(source)
    )
      return 0;
    return detailMip3D(this.owner, source.width, source.height, source.levels.length - 1);
  }

  private start(page: Page, first: number): void {
    const source = page.texture.source;
    if (!isCompressedPixels3D(source)) return;
    const counts = this.#counts;
    const width = source.width >> first,
      height = source.height >> first;
    const bytes = byteSize(width, height, source.levels.length - first, source);
    if (bytes > uploadLimit || counts.residentBytes + bytes > peakLimit) return;
    if (!sourceIntact(page)) {
      this.failed(page);
      return;
    }
    try {
      const candidate = this.prepare(page.texture, {
        width,
        height,
        levels: source.levels.slice(first),
        format: source.format
      });
      counts.pendingBytes = bytes;
      counts.peakBytes = Math.max(counts.peakBytes, counts.residentBytes + bytes);
      counts.replacementUploadBytes += bytes;
      this.#pending = { page, first, bytes, candidate, started: this.#frame };
    } catch {
      this.failed(page);
    }
  }
  private failed(page: Page): void {
    this.#counts.failures++;
    page.retry = this.#frame + 120;
  }
  private finish(commit: boolean): void {
    if (!this.#pending) return;
    const { page, first, bytes, candidate } = this.#pending;
    this.#pending = undefined;
    const counts = this.#counts;
    counts.pendingBytes = 0;
    candidate.finish(commit);
    if (commit) {
      counts.residentBytes += bytes - page.entry.bytes;
      page.entry.bytes = bytes;
      page.entry.firstMip = first;
      page.entry.revision = ++this.#revision;
      counts.replacements++;
    }
  }
}
