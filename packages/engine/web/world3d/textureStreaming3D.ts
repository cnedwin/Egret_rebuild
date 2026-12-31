// SPDX-License-Identifier: Apache-2.0
// Keeps the levels of streamed textures that the picture shows, within a budget. Owned by TextureResidency3D, which
// passes on every texture event; the renderer supplies the uploads. The files are read through StreamedTexture3D.
import type { Camera3D } from '../../rendering/world3d/Camera3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import { detailMip3D } from '../../rendering/world3d/detail3D.js';
import type { RenderItem3D, RenderList3D } from '../../rendering/world3d/RenderList3D.js';
import { StreamedTexture3D } from '../../rendering/world3d/StreamedTexture3D.js';
import { isCompressedPixels3D, type Texture3D, type TextureBase3D } from '../../rendering/world3d/Texture3D.js';
import { TextureView3D } from '../../rendering/world3d/textureDemand3D.js';

const MiB = 1024 * 1024;
/** Bytes of one upload call: small enough to stop close to the limits of a frame. */
const SLICE_BYTES = MiB / 4;
/** Frames in which a finer level that is no longer asked for keeps its claim, once or twice over. */
const HOLD_FRAMES = 20;
/** Most levels a texture gains at once, so that a far-off full size does not hold up a first improvement. */
const STEP = 2;
const MAX_SHRINKS = 4;
const STALE_FRAMES = 2400;
// Leave room to retry one stuck read and to keep other textures moving even if that retry also stalls.
const READS_PER_PAGE = 2;

/** What the renderer keeps for a streamed texture; `fade` holds sampling at a coarser level while it eases in. */
export interface StreamAllocation3D {
  fade?: number;
}
/** A chain being filled on the device. It replaces the one in use when finished. */
export interface StreamUpload3D {
  /** Write whole rows of blocks of a level of the new chain. */
  write(level: number, data: Uint8Array, row: number, rows: number): void;
  /** Called once, after the last write. */
  seal(): void;
  poll(): 'pending' | 'ready' | 'failed';
  finish(commit: boolean): void;
}
/** How a renderer uploads streamed levels. */
export interface StreamBackend3D {
  /** Whether levels that are on the device already are copied there, rather than read again. */
  readonly copies: boolean;
  streams(texture: StreamedTexture3D): boolean;
  /** Make a chain that starts at `first`; where the device copies, levels from `kept` on come from the present one. */
  begin(texture: StreamedTexture3D, first: number, present: number, kept: number): StreamUpload3D;
}

/** Limits and habits of texture streaming, changed at any time. A value out of range throws where it is set. */
export class TextureStreamingSettings3D {
  #budgetBytes = 256 * MiB;
  #uploadBytesPerFrame = 4 * MiB;
  #uploadMsPerFrame = 1;
  #maxReads = 4;
  #readTimeoutMs = 30000;
  #fadeSeconds = 0.3;
  #detailBias = 0;
  /**
   * Bytes that streamed textures may hold on the graphics card, replacements under way included; 256 MiB by default.
   * The levels a texture is opened with are never given up for it: a texture that comes into sight brings them at once,
   * and room is made for them after.
   */
  get budgetBytes(): number {
    return this.#budgetBytes;
  }
  set budgetBytes(value: number) {
    this.#budgetBytes = within(value, 'budgetBytes', 0, 2 ** 40);
  }
  /** Bytes uploaded in one frame at most, or one row of blocks where a row takes more; 4 MiB by default. */
  get uploadBytesPerFrame(): number {
    return this.#uploadBytesPerFrame;
  }
  set uploadBytesPerFrame(value: number) {
    this.#uploadBytesPerFrame = within(value, 'uploadBytesPerFrame', 4096, 2 ** 30);
  }
  /** Milliseconds of a frame after which no further upload begins; 1 by default. */
  get uploadMsPerFrame(): number {
    return this.#uploadMsPerFrame;
  }
  set uploadMsPerFrame(value: number) {
    this.#uploadMsPerFrame = within(value, 'uploadMsPerFrame', 0, 1000);
  }
  /** Textures whose levels are read or wait for their upload at the same time; 4 by default. 0 begins no more reads. */
  get maxReads(): number {
    return this.#maxReads;
  }
  set maxReads(value: number) {
    this.#maxReads = Math.floor(within(value, 'maxReads', 0, 64));
  }
  /**
   * How long to wait for a requested level range, in milliseconds of streaming. Defaults to 30000.
   * Each frame counts at most 100 ms, so a suspended view does not spend its whole allowance.
   * Zero disables the deadline. Time waiting for upload or a GPU fence does not count.
   */
  get readTimeoutMs(): number {
    return this.#readTimeoutMs;
  }
  set readTimeoutMs(value: number) {
    this.#readTimeoutMs = within(value, 'readTimeoutMs', 0, Number.MAX_SAFE_INTEGER);
  }
  /** Seconds in which a new level eases in, for each level; 0.3 by default, 0 shows it at once. */
  get fadeSeconds(): number {
    return this.#fadeSeconds;
  }
  set fadeSeconds(value: number) {
    this.#fadeSeconds = within(value, 'fadeSeconds', 0, 60);
  }
  /** Levels every texture is coarser (above 0) or finer (below 0) than the screen shows; 0 by default. */
  get detailBias(): number {
    return this.#detailBias;
  }
  set detailBias(value: number) {
    this.#detailBias = within(value, 'detailBias', -14, 14);
  }
}
function within(value: number, name: string, low: number, high: number): number {
  if (!(typeof value === 'number' && value >= low && value <= high))
    throw new World3DError('WORLD3D_INPUT_INVALID', 'textureStreaming.' + name + ' is ' + low + ' to ' + high);
  return value;
}

/** What texture streaming holds and has done on this device. The numbers are live. */
export interface TextureStreamingInfo3D {
  /** Streamed textures on the device. */
  readonly textures: number;
  /** Of them, those whose format the device cannot draw: they are shown at their small levels, decoded. */
  readonly unsupported: number;
  readonly residentBytes: number;
  /** Bytes of replacements under way, which exist beside the chains they replace. */
  readonly pendingBytes: number;
  /** The most the two have been together. */
  readonly peakBytes: number;
  /** Textures seen lately that are still coarser than they should be, or easing in. 0 when all is as sharp as the budget allows. */
  readonly waiting: number;
  readonly loading: number;
  /** Levels by which every texture is kept coarser than the screen shows, so that the budget holds. */
  readonly budgetBias: number;
  readonly uploadedBytes: number;
  /** Bytes and CPU milliseconds of uploads in the last frame, and the longest such time. */
  readonly frameUploadBytes: number;
  readonly frameUploadMs: number;
  readonly peakUploadMs: number;
  /** Reads and uploads that failed. Each is tried again after a pause. */
  readonly failures: number;
  readonly lastError: string;
}
type Counts = { -readonly [Name in keyof TextureStreamingInfo3D]: TextureStreamingInfo3D[Name] };

interface Page {
  readonly texture: StreamedTexture3D;
  readonly entry: StreamAllocation3D;
  /** Bytes of the chain that starts at each level. */
  readonly chain: readonly number[];
  readonly streams: boolean;
  /** The level the chain on the device starts at. */
  first: number;
  /** Finest level asked for in this span of frames and in the one before; Infinity when not seen. */
  wanted: number;
  before: number;
  target: number;
  transfer: Transfer | undefined;
  /** Levels by which sampling is held back now, and where that is heading. */
  fade: number;
  goal: number;
  retryAt: number;
  misses: number;
  unsettled: number;
}
interface Transfer {
  readonly page: Page;
  readonly first: number;
  /** Levels from here on need no upload. */
  readonly kept: number;
  readonly bytes: number;
  readonly shrinks: boolean;
  readonly abort: AbortController;
  readMs: number;
  levels: readonly Uint8Array[] | undefined;
  error: unknown;
  upload: StreamUpload3D | undefined;
  /** Next level and row of blocks to write. */
  level: number;
  row: number;
  sealed: number;
}

// A reader can ignore cancellation. Keep counting it until it actually settles,
// separately from reservations for replacement textures and active uploads.
interface Readers {
  grows: number;
  shrinks: number;
}
async function readRange(transfer: Transfer, end: number, readers: Readers): Promise<void> {
  const { page, abort } = transfer;
  const kind = transfer.shrinks ? 'shrinks' : 'grows';
  readers[kind]++;
  page.unsettled++;
  try {
    const levels = await page.texture.readLevels(transfer.first, end, abort.signal);
    if (page.transfer === transfer && !abort.signal.aborted) transfer.levels = levels;
  } catch (error) {
    if (page.transfer === transfer && !abort.signal.aborted) transfer.error = error ?? 'read failed';
  } finally {
    page.unsettled--;
    readers[kind]--;
  }
}

function clampLevel(level: number, low: number, high: number): number {
  return level < low ? low : level > high ? high : Math.floor(level);
}

export class TextureStreaming3D {
  readonly #pages = new Map<Texture3D, Page>();
  readonly #transfers: Transfer[] = [];
  readonly #readers: Readers = { grows: 0, shrinks: 0 };
  readonly #view = new TextureView3D();
  readonly #counts: Counts = {
    textures: 0,
    unsupported: 0,
    residentBytes: 0,
    pendingBytes: 0,
    peakBytes: 0,
    waiting: 0,
    loading: 0,
    budgetBias: 0,
    uploadedBytes: 0,
    frameUploadBytes: 0,
    frameUploadMs: 0,
    peakUploadMs: 0,
    failures: 0,
    lastError: ''
  };
  #frame = 0;
  #time = 0;

  constructor(
    readonly owner: object,
    readonly backend: StreamBackend3D,
    readonly settings: TextureStreamingSettings3D
  ) {}

  /** Live counters. */
  get info(): TextureStreamingInfo3D {
    return this.#counts;
  }

  /** A streamed texture is on the device with its small levels. */
  register(texture: StreamedTexture3D, entry: StreamAllocation3D): void {
    this.release(texture);
    const chain = Array.from({ length: texture.tailLevel + 1 }, (_, level) => texture.chainBytes(level)),
      streams = this.backend.streams(texture),
      page: Page = {
        texture,
        entry,
        chain,
        streams,
        first: texture.tailLevel,
        wanted: Infinity,
        before: Infinity,
        target: texture.tailLevel,
        transfer: undefined,
        fade: 0,
        goal: 0,
        retryAt: 0,
        misses: 0,
        unsettled: 0
      };
    entry.fade = 0;
    this.#pages.set(texture, page);
    const counts = this.#counts;
    counts.textures++;
    if (!streams) counts.unsupported++;
    counts.residentBytes += chain[page.first]!;
    this.#peak();
  }
  release(texture: Texture3D): void {
    const page = this.#pages.get(texture);
    if (!page) return;
    if (page.transfer) this.#end(page.transfer, false);
    this.#pages.delete(texture);
    this.#counts.textures--;
    if (!page.streams) this.#counts.unsupported--;
    this.#counts.residentBytes -= page.chain[page.first]!;
    // Without a texture no frame is planned, so nothing else would say that there is nothing to wait for.
    if (this.#pages.size === 0) this.#counts.waiting = this.#counts.loading = this.#counts.budgetBias = 0;
  }
  /** Forget everything. Uploads of a lost device are left as they are. */
  clear(lost: boolean): void {
    for (const transfer of this.#transfers) {
      transfer.abort.abort();
      transfer.page.transfer = undefined;
      if (!lost) transfer.upload?.finish(false);
    }
    this.#transfers.length = 0;
    this.#pages.clear();
    const counts = this.#counts;
    counts.textures = counts.unsupported = counts.residentBytes = counts.pendingBytes = counts.peakBytes = 0;
    counts.waiting = counts.loading = counts.budgetBias = 0;
  }

  /** Note what a list of draws shows, for a picture `height` pixels tall. */
  observe(list: RenderList3D, camera: Camera3D, height: number): void {
    if (this.#pages.size === 0) return;
    this.#view.set(camera, height);
    for (const item of list.opaque) this.#item(item);
    for (const item of list.transparent) this.#item(item);
  }
  #item(item: RenderItem3D): void {
    const { material } = item,
      map = material.map,
      // Every slot that reads the first set of coordinates takes the colour map's transform.
      repeat = map ? Math.sqrt(Math.abs(map.repeat[0]! * map.repeat[1]!)) : 1;
    this.#use(map, item, 0, repeat);
    this.#use(material.normalMap, item, 0, repeat);
    this.#use(material.metallicRoughnessMap, item, 0, repeat);
    this.#use(material.occlusionMap, item, material.occlusionMap?.channel ?? 0, repeat);
    this.#use(material.emissiveMap, item, material.emissiveMap?.channel ?? 0, repeat);
    this.#use(material.lightMap, item, material.lightMap?.channel ?? 0, repeat);
    // How a shader lays its own pictures out is not known here: they count as laid out like the colour map.
    const own = material.shader?.textures,
      extension = material.extension;
    if (own) for (const texture of own) this.#use(texture, item, 0, repeat);
    if (extension)
      for (const { name } of extension.program.textures) this.#use(extension.textures[name], item, 0, repeat);
    const splat = material.splat;
    if (!splat) return;
    this.#use(splat.weights, item, 0, repeat);
    for (let i = 0; i < splat.layers.length; i++)
      this.#use(splat.layers[i], item, 0, repeat * Math.abs(splat.repeat[i] ?? 1));
  }
  #use(texture: TextureBase3D | undefined, item: RenderItem3D, channel: 0 | 1, repeat: number): void {
    if (!(texture instanceof StreamedTexture3D)) return;
    const page = this.#pages.get(texture);
    if (!page?.streams) return;
    const pixels = this.#view.pixelsPerUv(item, channel);
    // Texels that fall on a pixel, as a level: 0 is the largest level one to one, and what a draw of unknown size gets.
    // Counted as closer than that, it would keep its largest level while everything else is held back.
    let level =
      Math.log2(
        (Math.sqrt(texture.width * texture.height) * (channel === 1 ? 1 : repeat)) / (pixels * texture.detailScale)
      ) + this.settings.detailBias;
    if (pixels === Infinity) level = this.settings.detailBias - Math.log2(texture.detailScale);
    // A finite number stands for a draw that reads one texel, so that it counts as seen.
    if (!(level >= page.wanted)) page.wanted = Number.isNaN(level) ? 0 : Math.min(Math.max(level, -16), 32);
  }

  /** A view of the picture is about to be drawn; `opens` says that it is the first of its frame. */
  frame(opens: boolean): void {
    const now = performance.now();
    // Without a view that clears, as when a page draws under the scene, frames are told apart by time.
    if (opens || now - this.#time > 12) this.advance(now);
  }
  /** Move the work on by one frame. */
  advance(now: number): void {
    const counts = this.#counts;
    counts.frameUploadBytes = counts.frameUploadMs = 0;
    const elapsedMs = Math.min(Math.max(now - this.#time, 0), 100);
    this.#time = now;
    if (this.#pages.size === 0) return;
    this.#frame++;
    this.#plan();
    this.#ease(elapsedMs / 1000);
    this.#settle(now, elapsedMs);
    this.#upload();
    this.#begin(now);
    counts.loading = this.#transfers.length;
    if (this.#frame % HOLD_FRAMES === 0)
      for (const page of this.#pages.values()) {
        page.before = page.wanted;
        page.wanted = Infinity;
      }
  }

  // ---- what each texture should hold -------------------------------------------
  #seen(page: Page): boolean {
    return page.wanted < Infinity || page.before < Infinity;
  }
  /** The level a page should start at when every texture is `bias` levels coarser. */
  #level(page: Page, bias: number): number {
    const tail = page.texture.tailLevel;
    if (!page.streams || !this.#seen(page)) return tail;
    const { width, height, levelCount } = page.texture;
    return clampLevel(
      Math.min(page.wanted, page.before) + bias,
      Math.min(tail, detailMip3D(this.owner, width, height, levelCount - 1)),
      tail
    );
  }
  #sum(bias: number): number {
    let bytes = 0;
    for (const page of this.#pages.values()) bytes += page.chain[this.#level(page, bias)]!;
    return bytes;
  }
  #plan(): void {
    // Room for the largest replacement, which lives beside the chain it replaces.
    let largest = 0;
    for (const page of this.#pages.values()) largest = Math.max(largest, page.chain[this.#level(page, 0)]!);
    const budget = this.settings.budgetBytes,
      usable = Math.max(budget - largest, budget / 2);
    let bias = this.#counts.budgetBias;
    if (bias > 0 && this.#sum(bias - 0.25) <= usable * 0.95) bias -= 0.25;
    while (bias < 16 && this.#sum(bias) > usable) bias += 0.25;
    this.#counts.budgetBias = bias;
    let waiting = 0;
    for (const page of this.#pages.values()) {
      page.target = this.#level(page, bias);
      if (page.target < page.first || page.fade > page.goal) waiting++;
    }
    this.#counts.waiting = waiting;
  }

  // ---- fading -------------------------------------------------------------------
  #ease(elapsed: number): void {
    const { fadeSeconds } = this.settings,
      step = fadeSeconds > 0 ? elapsed / fadeSeconds : Infinity;
    for (const page of this.#pages.values()) {
      if (page.fade === page.goal) continue;
      if (!this.#seen(page)) page.fade = page.goal;
      else if (page.fade < page.goal) page.fade = Math.min(page.goal, page.fade + step);
      else page.fade = Math.max(page.goal, page.fade - step);
      // Whole eighths, since each value is a sampler of its own on one of the two backends.
      page.entry.fade = Math.ceil(page.fade * 8) / 8;
    }
  }

  // ---- replacements -------------------------------------------------------------
  #settle(now: number, elapsedMs: number): void {
    const { readTimeoutMs } = this.settings;
    for (let i = this.#transfers.length - 1; i >= 0; i--) {
      const transfer = this.#transfers[i]!,
        { page } = transfer;
      if (transfer.error !== undefined) {
        this.#failed(page, now, transfer.error);
        this.#end(transfer, false);
        continue;
      }
      // What was asked for is no longer wanted: a level that would be given up at once, or one that is needed again.
      if (
        transfer.shrinks ? page.target < transfer.first : page.target >= page.first && transfer.upload === undefined
      ) {
        this.#end(transfer, false);
        continue;
      }
      if (!transfer.sealed) {
        if (transfer.levels === undefined) {
          transfer.readMs = readTimeoutMs ? transfer.readMs + elapsedMs : 0;
          if (readTimeoutMs && transfer.readMs >= readTimeoutMs) {
            this.#failed(page, now, `read timed out after ${readTimeoutMs} ms`);
            this.#end(transfer, false);
          }
        }
        continue;
      }
      let state: ReturnType<StreamUpload3D['poll']>;
      try {
        state = transfer.upload!.poll();
      } catch {
        state = 'failed';
      }
      if (state === 'pending' && this.#frame - transfer.sealed < STALE_FRAMES) continue;
      if (state !== 'ready') {
        this.#failed(page, now, 'the device refused ' + transfer.bytes + ' bytes');
        this.#end(transfer, false);
      } else if (transfer.shrinks) {
        // The picture softens first, and the memory goes when nothing shows the finer level.
        page.goal = transfer.first - page.first;
        if (page.fade >= page.goal || !this.#seen(page)) this.#end(transfer, true);
      } else this.#end(transfer, true);
    }
  }
  #failed(page: Page, now: number, error: unknown): void {
    page.misses++;
    page.retryAt = now + Math.min(30000, 500 * 2 ** page.misses);
    this.#counts.failures++;
    this.#counts.lastError =
      (page.texture.name ? page.texture.name + ': ' : '') + String((error as Error)?.message ?? error);
  }
  #end(transfer: Transfer, commit: boolean): void {
    const { page, first } = transfer,
      counts = this.#counts;
    this.#transfers.splice(this.#transfers.indexOf(transfer), 1);
    page.transfer = undefined;
    transfer.abort.abort();
    counts.pendingBytes -= transfer.bytes;
    transfer.upload?.finish(commit);
    if (commit) {
      counts.residentBytes += transfer.bytes - page.chain[page.first]!;
      // Sampling stays where it was: the clamp counts from the new largest level.
      page.fade = this.#seen(page) ? Math.max(0, page.fade + page.first - first) : 0;
      page.first = first;
      page.misses = 0;
    }
    page.goal = 0;
    page.entry.fade = Math.ceil(page.fade * 8) / 8;
  }

  #upload(): void {
    const { uploadBytesPerFrame, uploadMsPerFrame } = this.settings,
      counts = this.#counts,
      started = performance.now();
    let left = uploadBytesPerFrame,
      worked = false;
    for (const transfer of this.#transfers) {
      if (transfer.sealed || transfer.error !== undefined || !transfer.levels) continue;
      if (worked && (left <= 0 || performance.now() - started >= uploadMsPerFrame)) break;
      worked = true;
      try {
        if (!transfer.upload) {
          const { page, first, kept } = transfer;
          transfer.upload = this.backend.begin(page.texture, first, page.first, kept);
          // Making a large texture is a frame's work by itself.
          if (transfer.kept > first) break;
        }
        left = this.#write(transfer, transfer.upload, left, started + uploadMsPerFrame, left === uploadBytesPerFrame);
        if (transfer.level < transfer.first) {
          transfer.upload.seal();
          transfer.levels = undefined;
          transfer.sealed = this.#frame;
        }
      } catch (error) {
        transfer.error = error;
      }
    }
    if (!worked) return;
    counts.frameUploadBytes = uploadBytesPerFrame - left;
    counts.uploadedBytes += counts.frameUploadBytes;
    counts.frameUploadMs = performance.now() - started;
    counts.peakUploadMs = Math.max(counts.peakUploadMs, counts.frameUploadMs);
  }
  /**
   * Writes rows until the chain is full, `left` bytes are used or the time is over; gives back the bytes left. The
   * first write of a frame is made whatever its size, so that every frame gets something done.
   */
  #write(transfer: Transfer, upload: StreamUpload3D, left: number, until: number, first: boolean): number {
    const { texture } = transfer.page,
      { tailLevel } = texture,
      tail = texture.source;
    while (transfer.level >= transfer.first) {
      const { level } = transfer,
        data =
          level >= tailLevel
            ? isCompressedPixels3D(tail)
              ? tail.levels[level - tailLevel]!
              : undefined
            : transfer.levels![level - transfer.first];
      if (!data) throw new World3DError('WORLD3D_RESOURCE_FAILED', 'level ' + level + ' is missing');
      const total = Math.ceil(Math.max(1, texture.height >> level) / 4),
        rowBytes = data.byteLength / total,
        most = Math.floor(Math.min(SLICE_BYTES, left) / rowBytes);
      if (most < 1 && !first) return left;
      if (!first && performance.now() >= until) return left;
      const rows = Math.min(total - transfer.row, Math.max(1, most));
      upload.write(level - transfer.first, data, transfer.row, rows);
      first = false;
      left -= rows * rowBytes;
      transfer.row += rows;
      if (transfer.row >= total) {
        transfer.row = 0;
        transfer.level--;
      }
    }
    return left;
  }

  /** Begins reads for the textures that are furthest from what the screen shows, and makes room for them. */
  #begin(now: number): void {
    const { budgetBytes, maxReads } = this.settings,
      counts = this.#counts;
    let reads = 0,
      shrinks = 0,
      // What is held once every shrink under way is done.
      settled = counts.residentBytes + counts.pendingBytes;
    for (const transfer of this.#transfers)
      if (transfer.shrinks) {
        shrinks++;
        settled -= transfer.page.chain[transfer.page.first]!;
      } else if (!transfer.sealed) reads++;
    let limit = budgetBytes,
      over = settled > limit;
    if (!over && reads < maxReads) {
      let blocked = false;
      while (reads < maxReads && !blocked && this.#readers.grows < maxReads + READS_PER_PAGE) {
        let best: Page | undefined;
        for (const page of this.#pages.values())
          if (
            page.target < page.first &&
            !page.transfer &&
            page.unsettled < READS_PER_PAGE &&
            page.retryAt <= now &&
            (!best || page.first - page.target > best.first - best.target)
          )
            best = page;
        if (!best) break;
        const first = Math.max(best.target, best.first - STEP),
          bytes = best.chain[first]!,
          // A shrink needs a small chain before it frees a large one, so uploads leave room for it.
          room = budgetBytes - bytes / 4;
        if (counts.residentBytes + counts.pendingBytes + bytes <= room) {
          this.#start(best, first);
          settled += bytes;
          reads++;
        } else {
          blocked = true;
          limit = room;
          settled += bytes;
          over = settled > limit;
        }
      }
    }
    while (over && shrinks < MAX_SHRINKS) {
      let best: Page | undefined,
        most = 0;
      for (const page of this.#pages.values()) {
        if (page.transfer || page.target <= page.first || page.retryAt > now) continue;
        // Shrinks on a copy-capable backend or straight to the resident tail need no reader.
        if (
          !this.backend.copies &&
          page.target < page.texture.tailLevel &&
          (page.unsettled >= READS_PER_PAGE || this.#readers.shrinks >= MAX_SHRINKS + READS_PER_PAGE)
        )
          continue;
        // Textures out of sight go before any that is seen.
        const freed = (page.chain[page.first]! - page.chain[page.target]!) * (this.#seen(page) ? 1 : 1024);
        if (freed > most) {
          most = freed;
          best = page;
        }
      }
      if (!best) return;
      const old = best.chain[best.first]!,
        bytes = best.chain[best.target]!;
      if (counts.residentBytes + counts.pendingBytes + bytes > budgetBytes && shrinks > 0) return;
      this.#start(best, best.target);
      settled += bytes - old;
      shrinks++;
      over = settled > limit;
    }
  }
  #start(page: Page, first: number): void {
    const { texture } = page,
      { tailLevel, levelCount } = texture,
      { copies } = this.backend,
      bytes = page.chain[first]!,
      kept = copies ? Math.max(first, page.first) : levelCount,
      abort = new AbortController(),
      transfer: Transfer = {
        page,
        first,
        kept,
        bytes,
        shrinks: first > page.first,
        abort,
        readMs: 0,
        levels: undefined,
        error: undefined,
        upload: undefined,
        level: kept - 1,
        row: 0,
        sealed: 0
      };
    page.transfer = transfer;
    this.#transfers.push(transfer);
    this.#counts.pendingBytes += bytes;
    this.#peak();
    const end = Math.min(kept, tailLevel);
    if (end <= first) transfer.levels = [];
    else void readRange(transfer, end, this.#readers);
  }
  #peak(): void {
    const counts = this.#counts;
    counts.peakBytes = Math.max(counts.peakBytes, counts.residentBytes + counts.pendingBytes);
  }
}

/**
 * The streaming work of one drawn view, before its first binding. The view that opens a frame moves the work on; a
 * view drawn over it, such as the second half of a split screen, only says what it shows.
 */
export function streamTextures3D(
  streaming: TextureStreaming3D,
  list: RenderList3D,
  camera: Camera3D,
  height: number,
  renderer: { readonly viewport: readonly number[] | undefined; readonly autoClear: boolean },
  main: boolean
): void {
  streaming.observe(list, camera, height * (main ? (renderer.viewport?.[3] ?? 1) : 1));
  if (main) streaming.frame(renderer.autoClear);
}
