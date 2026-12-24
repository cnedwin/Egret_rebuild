// SPDX-License-Identifier: Apache-2.0
// Uploads page textures before a frame draws them, a few milliseconds at a time between frames, so that the frame that
// first shows a picture finds it on the device. It decides what is uploaded next and how much of it; the residence
// says what there is room for, and the Host makes, writes and deletes the textures through the port it gives.
import { copyImageData2DPixels, isCompressedImageData2D, isImageData2D } from '@egret/contracts';
import type { CompressedImageData2D, ImageData2D } from '@egret/contracts';
import {
  copySharedPagePixels,
  copySharedPageRegion,
  copySharedPageRows,
  halveSharedPagePixels,
  premultiplySharedRows,
  sharedHalfPage2D,
  sharedPageChanges,
  sharedPageChainBytes2D,
  sharedPageLevelLayout2D,
  sharedPageLevels2D,
  sharedPageSourceBytes
} from '../../rendering/sharedColor2D.js';
import type { SharedTextureStatus } from './sharedDeviceSession.js';
import type {
  SharedPageEntry2D,
  SharedPageNeed2D,
  SharedPagePlan2D,
  SharedPageResidency2D
} from './sharedPageResidency2D.js';

/** How a Host uploads images ahead: with their smaller copies, and only in time and room to spare. */
export interface SharedImagePreparation {
  readonly mipmaps?: boolean;
  readonly ahead?: boolean;
}
type PageImage = ImageData2D | CompressedImageData2D;
/** Whole rows of one level of a page; of a compressed page, rows of blocks, each four rows of pixels high. */
export interface PageRows2D {
  readonly level: number;
  readonly width: number;
  /** Not zero for a rectangle of a page whose pixels were replaced. */
  readonly x: number;
  readonly y: number;
  readonly height: number;
  readonly bytesPerRow: number;
  readonly data: Uint8Array<ArrayBuffer>;
}
/** What a Host does for its preparation. Nothing here is called while the Host makes a frame, but for `finish`. */
export interface PagePreparationPort2D<R extends object> {
  /** Whether the device samples this image at all. */
  accepts(image: PageImage): boolean;
  /** Before the first call of a turn, or of a frame, that touches the device. */
  begin(): void;
  /** Makes a texture for the page. Undefined when there was no room; `answer` when that is only known later. */
  make(
    image: PageImage,
    size: { readonly width: number; readonly height: number; readonly levels: number },
    bytes: number
  ): { readonly resource: R; readonly answer?: Promise<boolean> } | undefined;
  write(resource: R, image: PageImage, rows: PageRows2D): void;
  /** Whether the device still has no error to tell, asked once a page is written between frames. */
  settled(): boolean;
  /** Deletes the texture of a page that is no longer found. */
  remove(entry: SharedPageEntry2D<R>): void;
  /** There may be work again. */
  wake(): void;
}

/** A call that waits until all its images are on the device, or known not to fit. */
interface Batch {
  readonly images: ReadonlySet<PageImage>;
  readonly mipmaps: boolean;
  left: number;
  all: boolean;
  readonly resolve: (all: boolean) => void;
}
interface Task<R extends object> {
  /** Held only for a call that waits: a picture loaded and let go again is not kept for this. */
  source: PageImage | WeakRef<PageImage>;
  readonly levels: number;
  readonly batches: Batch[];
  entry: SharedPageEntry2D<R> | undefined;
  /** The device has not said yet whether there was room. */
  asking: boolean;
  /** The bytes, where they cannot be read a few rows at a time, and whether they are converted already. */
  whole: Uint8Array<ArrayBuffer> | undefined;
  level: number;
  row: number;
}
const MiB = 1048576;
/** The most of one write, and what the first of a Host takes, before it is known how fast it writes. */
const MOST_BYTES = 4 * MiB,
  FIRST_BYTES = 256 * 1024;
/** Smaller images are left to the frame that draws them: it takes them in far less than a millisecond. */
const LEAST_AHEAD_BYTES = 65536;
/** The most images that wait to be uploaded ahead unasked; the oldest are dropped. */
const MOST_AHEAD = 1024;

/** New pages of one frame past this are sent over several, while the picture before it stays. */
const LARGE_FRAME_BYTES = 64 * MiB,
  /** With no more than this left, the frame sends it and is drawn. */
  LAST_BYTES = 16 * MiB,
  /** What a turn that draws nothing spends on them. */
  HOLD_TURN_MS = 12,
  /** How soon a picture may stay again. */
  HOLD_AGAIN_MS = 1000;

/** The images one Host uploads ahead. */
export class PagePreparation2D<R extends object> {
  private readonly tasks = new Set<Task<R>>();
  private readonly bySource = new WeakMap<object, Task<R>>();
  /** When the picture on the screen began to stay for a frame, and when it may again. */
  private heldSince: number | undefined;
  private holdAgainAt = -Infinity;
  /** The images nobody else waits for that it stays for. */
  private readonly heldFor = new Set<PageImage>();
  /** Bytes written in a millisecond, conversion included. */
  private rate: number | undefined;
  /** Bytes a frame wrote beside the pages it made: the rest of pages begun before it, and pixels replaced in others. */
  private frameBytes = 0;

  public constructor(
    private readonly residency: SharedPageResidency2D<R>,
    private readonly port: PagePreparationPort2D<R>,
    private readonly now: () => number
  ) {}

  /** Images not on the device yet, whether begun or not. */
  public get waiting(): number {
    return this.tasks.size;
  }
  /** Where the memory of images is, with what the Host tells of its targets and of what it keeps for reuse. */
  public status(targets: number, idle: number): SharedTextureStatus {
    const pages = this.residency.status();
    let sources = 0,
      waiting = 0;
    for (const image of this.residency.sources()) sources += sharedPageSourceBytes(image as PageImage);
    for (const task of this.tasks) {
      const image = read(task);
      if (image) waiting += bytesOf(image, task.levels);
    }
    return Object.freeze({
      bytes: Object.freeze({
        sources,
        drawn: pages.workingBytes,
        uploaded: pages.madeBytes + this.frameBytes,
        waiting,
        resident: pages.allocatedBytes - pages.releasingBytes,
        releasing: pages.releasingBytes,
        targets,
        idle
      }),
      budgetBytes: pages.budgetBytes,
      deviceLimitBytes: pages.ceilingBytes,
      peakDrawnBytes: pages.peakWorkingBytes,
      hits: pages.hits,
      misses: pages.misses,
      hitRate: pages.hits + pages.misses === 0 ? 1 : pages.hits / (pages.hits + pages.misses),
      waiting: this.tasks.size,
      prepared: pages.prepared,
      evictions: pages.evictions,
      returns: pages.returns,
      allocationFailures: pages.refusals,
      halved: pages.halved,
      missing: pages.missing
    });
  }

  /** Queues images. With `ahead` they wait for idle time and room, and nobody waits for them. */
  public add(images: readonly PageImage[], mipmaps: boolean, ahead: boolean): Promise<boolean> {
    let resolve!: (all: boolean) => void;
    const done = new Promise<boolean>(settle => (resolve = settle)),
      batch: Batch = { images: new Set(images), mipmaps, left: 1, all: true, resolve };
    for (const image of batch.images) {
      const levels = levelsOf(image, mipmaps);
      if (ahead && (image.byteLength < LEAST_AHEAD_BYTES || this.bySource.has(image))) continue;
      let task = this.bySource.get(image);
      if (task && task.levels < levels) {
        // Asked for with more than it is being uploaded with: it is begun again.
        const before = task.batches;
        this.drop(task);
        task = this.queue(image, levels, false);
        task.batches.push(...before);
      }
      task ??= this.queue(image, levels, ahead);
      if (ahead) continue;
      batch.left++;
      task.source = image;
      task.batches.push(batch);
    }
    this.count(batch, true);
    if (this.tasks.size > 0) this.port.wake();
    return done;
  }
  private queue(image: PageImage, levels: number, ahead: boolean): Task<R> {
    if (ahead && this.tasks.size >= MOST_AHEAD)
      for (const task of this.tasks)
        if (task.batches.length === 0 && task.entry === undefined) {
          this.forget(task);
          break;
        }
    const task: Task<R> = {
      source: ahead && typeof WeakRef === 'function' ? new WeakRef(image) : image,
      levels,
      batches: [],
      entry: undefined,
      asking: false,
      whole: undefined,
      level: 0,
      row: 0
    };
    this.tasks.add(task);
    this.bySource.set(image, task);
    return task;
  }
  private count(batch: Batch, held: boolean): void {
    if (!held) batch.all = false;
    if (--batch.left === 0) batch.resolve(batch.all);
  }
  private forget(task: Task<R>): void {
    this.tasks.delete(task);
    const image = read(task);
    if (image && this.bySource.get(image) === task) this.bySource.delete(image);
    task.whole = undefined;
  }
  private end(task: Task<R>, held: boolean): void {
    this.forget(task);
    for (const batch of task.batches.splice(0)) this.count(batch, held);
  }
  /** Lets go of what was written of a page, and tells nobody. */
  private drop(task: Task<R>): void {
    const { entry } = task;
    task.entry = undefined;
    this.forget(task);
    if (entry && this.residency.abandonPreparation(entry)) this.port.remove(entry);
  }

  /** Whether anything waits for a call rather than for idle time. */
  public get isAwaited(): boolean {
    for (const task of this.tasks) if (task.batches.length > 0) return true;
    return false;
  }
  /** Uploads for about `ms`. Returns whether there is more to do now. */
  public step(ms: number, awaitedOnly = false): boolean {
    const end = this.now() + ms;
    let begun = false;
    for (;;) {
      const task = this.next(awaitedOnly);
      if (task === undefined) return false;
      if (!begun) this.port.begin();
      begun = true;
      try {
        if (!this.advance(task, end, true) || this.now() >= end) return this.next(awaitedOnly) !== undefined;
      } catch (cause) {
        // The context went while the page was written: `restart` was called, and the next one is sent the whole page.
        if (task.entry === undefined && this.tasks.has(task)) throw cause;
        this.drop(task);
        this.end(task, false);
        if ((cause as { code?: unknown } | undefined)?.code !== 'IMAGE_DATA_UNREADABLE') throw cause;
      }
    }
  }
  private next(awaitedOnly: boolean): Task<R> | undefined {
    let first: Task<R> | undefined;
    for (const task of this.tasks) {
      if (task.asking) continue;
      if (task.batches.length > 0) return task;
      if (!awaitedOnly) first ??= task;
    }
    return first;
  }
  /**
   * A frame draws from these pages now. One that is partly written is finished at once, and one the device has not
   * answered for is left to the frame.
   */
  public finish(needs: readonly SharedPageNeed2D[]): void {
    this.frameBytes = 0;
    if (this.tasks.size === 0) return;
    let begun = false;
    for (const need of needs) {
      const task = need.encoding === 'page' ? this.bySource.get(need.source) : undefined;
      if (task?.entry === undefined) continue;
      if (!begun) this.port.begin();
      begun = true;
      const { batches } = task;
      if (!task.asking && task.levels >= need.levels)
        try {
          this.advance(task, Infinity, false);
          continue;
        } catch {
          /* The frame asks for the image itself, and tells what is wrong with it. */
        }
      this.drop(task);
      for (const batch of batches.splice(0)) this.count(batch, true);
    }
  }
  /**
   * Whether a frame should wait, up to `waitMs`, because its new pages are more than one frame should send: some are
   * sent now, and the frame that is asked for next sends more. The frame that is drawn at last sends the rest.
   */
  public holds(needs: readonly SharedPageNeed2D[], waitMs: number): boolean {
    if (waitMs === 0) return false;
    if (this.heldSince === undefined) {
      // Most frames name less than that in all, whatever of it is new.
      let named = 0;
      for (const need of needs) named += need.bytes;
      if (named <= LARGE_FRAME_BYTES) return false;
    }
    const now = this.now(),
      missing = needs.filter(need => need.encoding === 'page' && this.residency.lacks(need));
    let bytes = 0;
    for (const need of missing) bytes += need.bytes;
    if (this.heldSince === undefined) {
      if (bytes <= LARGE_FRAME_BYTES || now < this.holdAgainAt) return false;
      this.heldSince = now;
    }
    this.leave(needs);
    if (bytes > LAST_BYTES && now - this.heldSince < waitMs) {
      const batch: Batch = { images: new Set(), mipmaps: false, left: Infinity, all: true, resolve: () => undefined };
      for (const { source, levels } of missing) {
        const image = source as PageImage;
        let task = this.bySource.get(image);
        if (task && task.levels < levels) {
          this.drop(task);
          for (const waiting of task.batches.splice(0)) this.count(waiting, true);
          task = undefined;
        }
        task ??= this.queue(image, levels, false);
        if (task.batches.length === 0) {
          task.batches.push(batch);
          this.heldFor.add(image);
        }
      }
      this.step(HOLD_TURN_MS, true);
      if (missing.some(({ source }) => this.bySource.has(source))) return true;
    }
    this.heldSince = undefined;
    this.heldFor.clear();
    this.holdAgainAt = this.now() + HOLD_AGAIN_MS;
    return false;
  }
  /** Images a picture stayed for that this frame does not draw wait like any others: another scene is shown. */
  private leave(needs: readonly SharedPageNeed2D[]): void {
    if (this.heldFor.size === 0) return;
    const drawn = new Set(needs.map(need => need.source));
    for (const image of this.heldFor) {
      if (drawn.has(image)) continue;
      this.heldFor.delete(image);
      this.residency.forgo(image);
      const task = this.bySource.get(image);
      if (task === undefined) continue;
      // The batch of a picture that stays has no images of its own, and nobody is told of it.
      task.batches.splice(0, task.batches.length, ...task.batches.filter(batch => batch.images.size > 0));
      if (task.batches.length === 0 && typeof WeakRef === 'function') task.source = new WeakRef(image);
    }
  }
  /** Returns false when the time is over or the device has to answer first. */
  private advance(task: Task<R>, end: number, ask: boolean): boolean {
    const image = read(task);
    if (image === undefined || !this.port.accepts(image)) {
      this.drop(task);
      this.end(task, false);
      return true;
    }
    if (task.entry === undefined) {
      const room = this.residency.prepare(
        {
          index: 0,
          source: image,
          encoding: 'page',
          levels: task.levels,
          bytes: bytesOf(image, task.levels),
          halfBytes: 0
        },
        task.batches.length > 0
      );
      if (typeof room === 'string') {
        this.end(task, room === 'held');
        return true;
      }
      const { entry } = room;
      task.entry = entry;
      for (const victim of room.victims) this.port.remove(victim);
      const made = this.port.make(
        image,
        { width: image.width, height: image.height, levels: task.levels },
        entry.bytes
      );
      if (made === undefined) {
        this.refused(task);
        return true;
      }
      this.residency.prepared(entry, made.resource);
      entry.version = sharedPageChanges(image, 0)?.version ?? 0;
      if (made.answer) {
        task.asking = true;
        void made.answer.then(room => {
          if (task.entry !== entry) return;
          task.asking = false;
          if (!room) this.refused(task);
          this.port.wake();
        });
        return true;
      }
    }
    const entry = task.entry,
      compressed = isCompressedImageData2D(image),
      layout = sharedPageLevelLayout2D(image.width, image.height, task.levels);
    let last = this.now();
    while (task.level < layout.length) {
      const { width, height, offset } = layout[task.level]!,
        bytesPerRow = compressed ? image.bytesPerBlockRow : 4 * width,
        rows = compressed ? height / 4 : height,
        left = end === Infinity ? MOST_BYTES : this.rate === undefined ? FIRST_BYTES : this.rate * (end - last),
        count = Math.max(1, Math.min(rows - task.row, Math.floor(Math.min(MOST_BYTES, left) / bytesPerRow)));
      const data = this.rows(task, image, offset, bytesPerRow, count);
      this.port.write(entry.resource!, image, {
        level: task.level,
        width,
        x: 0,
        y: compressed ? 4 * task.row : task.row,
        height: compressed ? 4 * count : count,
        bytesPerRow,
        data
      });
      if (!ask) this.frameBytes += data.byteLength;
      task.row += count;
      if (task.row === rows) {
        task.level++;
        task.row = 0;
      }
      const now = this.now();
      if (now > last && data.byteLength >= FIRST_BYTES) {
        const rate = data.byteLength / (now - last);
        this.rate = this.rate === undefined ? rate : 0.75 * this.rate + 0.25 * rate;
      }
      last = now;
      if (now >= end && task.level < layout.length) return false;
    }
    if (ask && !this.port.settled()) {
      this.refused(task);
      return true;
    }
    task.entry = undefined;
    if (!this.residency.finishPreparation(entry, task.batches.length > 0)) this.port.remove(entry);
    this.end(task, true);
    return true;
  }
  /**
   * The pages this frame draws whose pixels were replaced since they were sent: what was written is sent now, before the
   * frame that shows it. The frames submitted already are drawn before the device takes these writes.
   */
  public refresh(needs: readonly SharedPageNeed2D[], plan: SharedPagePlan2D<R>): void {
    let begun = false;
    for (const { index, source, encoding } of needs) {
      const made = plan.made.get(index),
        entry = made ?? plan.hits.get(index) ?? plan.standins.get(index),
        change = entry && sharedPageChanges(source, entry.version);
      if (entry === undefined || change === undefined || entry.version === change.version) continue;
      const image = source as ImageData2D;
      // One that is made for this frame takes the pixels as they are now.
      if (made === undefined) {
        const { resource } = entry;
        if (resource === undefined) continue;
        if (!begun) this.port.begin();
        begun = true;
        const { rects } = change;
        if (rects !== undefined && entry.levels === 1 && entry.grade === 'whole')
          for (const rect of rects) this.update(resource, image, 0, rect, copySharedPageRegion(image, rect, encoding));
        else {
          // Smaller copies are made of the whole page.
          const whole = copySharedPagePixels(image, undefined, entry.levels, encoding),
            half = entry.grade === 'half' ? sharedHalfPage2D(image, entry.levels) : undefined,
            size = half ?? { width: image.width, height: image.height, levels: entry.levels },
            chain = half ? halveSharedPagePixels(whole, image.width, image.height, entry.levels) : whole;
          for (const [level, { width, height, offset }] of sharedPageLevelLayout2D(
            size.width,
            size.height,
            size.levels
          ).entries())
            this.update(
              resource,
              image,
              level,
              { x: 0, y: 0, width, height },
              chain.subarray(offset, offset + 4 * width * height)
            );
        }
      }
      entry.version = change.version;
    }
  }
  private update(
    resource: R,
    image: ImageData2D,
    level: number,
    rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
    data: Uint8Array<ArrayBuffer>
  ): void {
    this.port.write(resource, image, { level, ...rect, bytesPerRow: 4 * rect.width, data });
    this.frameBytes += data.byteLength;
  }
  /** The next rows of a level, converted. */
  private rows(
    task: Task<R>,
    image: PageImage,
    offset: number,
    stride: number,
    count: number
  ): Uint8Array<ArrayBuffer> {
    const converted = task.levels > 1 || isCompressedImageData2D(image);
    if (task.whole === undefined) {
      if (!converted) {
        const rows = copySharedPageRows(image, task.row, count);
        if (rows) return rows;
      }
      // Smaller copies are made of the whole page, and an image that keeps no pixels is read once.
      task.whole = converted ? copySharedPagePixels(image, undefined, task.levels) : copyImageData2DPixels(image);
    }
    const start = offset + task.row * stride,
      rows = task.whole.subarray(start, start + count * stride);
    if (!converted) premultiplySharedRows(rows);
    return rows;
  }
  private refused(task: Task<R>): void {
    this.residency.refusePreparation();
    this.drop(task);
    this.end(task, false);
  }
  /**
   * The system wants memory back. What nobody asked for and is partly written is let go, and what a call waits for and
   * is not begun is left to the frames that draw it.
   */
  public giveUp(): void {
    for (const task of [...this.tasks])
      if (task.batches.length === 0) {
        if (task.entry !== undefined) this.drop(task);
      } else if (task.entry === undefined) this.end(task, false);
  }
  /** Every texture is gone with its context or device: what was begun begins again on the next one. */
  public restart(): void {
    for (const task of this.tasks) {
      task.entry = undefined;
      task.asking = false;
      task.whole = undefined;
      task.level = task.row = 0;
    }
    // Whoever still waits for some waits for those again that were there already.
    for (const batch of new Set([...this.tasks].flatMap(task => task.batches)))
      for (const image of batch.images) {
        const task = this.bySource.get(image) ?? this.queue(image, levelsOf(image, batch.mipmaps), false);
        if (task.batches.includes(batch)) continue;
        batch.left++;
        task.batches.push(batch);
      }
  }
  /** The Host ends. What was begun is deleted here: the device may be the application's, and live on. */
  public close(): void {
    for (const task of [...this.tasks]) {
      try {
        this.drop(task);
      } catch {
        /* The Host has noted a texture it could not delete, and whoever waits is told all the same. */
      }
      this.end(task, false);
    }
  }
}
function read({ source }: { source: PageImage | WeakRef<PageImage> }): PageImage | undefined {
  return typeof WeakRef === 'function' && source instanceof WeakRef ? source.deref() : (source as PageImage);
}
const levelsOf = (image: PageImage, mipmaps: boolean): number =>
  mipmaps && !isCompressedImageData2D(image) ? sharedPageLevels2D(image.width, image.height) : 1;
const bytesOf = (image: PageImage, levels: number): number =>
  levels === 1 ? image.byteLength : sharedPageChainBytes2D(image.width, image.height, levels);

/** What the turns of a Host's preparation ask of it. */
export interface PreparationHost {
  /** Whether it can upload now, may later, or never again. */
  state(): 'active' | 'waiting' | 'ended';
  isBusy(): boolean;
  isHidden(): boolean;
  /** Runs the work as a turn of the Host, in which it makes no frame, and answers for what the work throws. */
  turn(work: () => void): void;
  later(run: () => void, ms: number): () => void;
}
/** A frame that long ago says nothing of the next one: the page is loading, or draws only when something changes. */
const DRAWING_MS = 100;
/** How often a Host without a device is asked whether it still waits for one, while a call waits for pictures. */
const LOOK_MS = 1000;
/** How long pictures wait after the system was short of memory. */
const PAUSE_MS = 10000;
/**
 * When a Host uploads ahead, and for how long: once after each frame, for four milliseconds, or two where the game
 * misses frames already; and for twelve at a time while no frame is drawn, as on a loading screen at rest.
 */
export class PreparationTurns<R extends object> {
  private drawnAt = -Infinity;
  private gap = 16;
  private pausedUntil = -Infinity;
  private cancel: (() => void) | undefined;

  public constructor(
    private readonly pages: PagePreparation2D<R>,
    private readonly host: PreparationHost,
    private readonly now: () => number
  ) {}
  private get isDrawing(): boolean {
    return this.now() - this.drawnAt < DRAWING_MS;
  }
  /** A frame was handed to the device: the time until the next is idle. */
  public drawn(): void {
    const now = this.now(),
      gap = now - this.drawnAt;
    if (gap < DRAWING_MS) this.gap += (gap - this.gap) / 8;
    this.drawnAt = now;
    if (this.pages.waiting === 0) return;
    this.cancel?.();
    this.cancel = undefined;
    this.schedule(0);
  }
  /** The Host can upload, for the first time or again. */
  public resume(): void {
    this.cancel?.();
    this.cancel = undefined;
    this.schedule();
  }
  /** Sees to it that a turn comes while images wait. */
  public schedule(ms = this.isDrawing ? DRAWING_MS / 2 : 4): void {
    if (this.pages.waiting === 0 || this.cancel !== undefined) return;
    const state = this.host.state();
    if (state === 'ended') this.stop();
    if (state === 'ended' || (state === 'waiting' && !this.pages.isAwaited)) return;
    this.cancel = this.host.later(
      () => {
        this.cancel = undefined;
        this.run();
      },
      state === 'active' ? ms : LOOK_MS
    );
  }
  private run(): void {
    if (this.host.state() !== 'active' || this.host.isBusy()) {
      this.schedule();
      return;
    }
    // Unasked, nothing is uploaded for a page out of view or while the system is short of memory.
    const awaitedOnly = this.now() < this.pausedUntil || this.host.isHidden();
    let more = false;
    if (!awaitedOnly || this.pages.isAwaited)
      this.host.turn(() => {
        more = this.pages.step(this.isDrawing ? (this.gap > 22 ? 2 : 4) : 12, awaitedOnly);
      });
    // A turn that failed ends the Host, and whoever waits is told.
    if (more || this.host.state() !== 'active') this.schedule();
    else if (awaitedOnly) this.schedule(1000);
  }
  /** The system is short of memory: nothing is uploaded ahead for ten seconds, and nobody waits for it meanwhile. */
  public pause(): void {
    this.pausedUntil = this.now() + PAUSE_MS;
    this.pages.giveUp();
  }
  /** The Host ends: whoever waits is told. */
  public stop(): void {
    this.cancel?.();
    this.cancel = undefined;
    this.pages.close();
  }
}
/** Whether images were given as a list of what a frame can draw. */
export const arePageImages = (images: unknown): images is readonly PageImage[] =>
  Array.isArray(images) && images.every(image => isImageData2D(image) || isCompressedImageData2D(image));
