// SPDX-License-Identifier: Apache-2.0
// Which page textures a shared Host holds, for how long, and what each is charged. Metadata only: nothing here makes
// a native call, runs a callback of an application or keeps a source image alive. A Host makes, writes and deletes
// the textures and says what became of them; both shared Hosts follow the rules below, so they keep the same pages.
//
// A frame is never refused here. The budget is what the pages not in use may fill beside those in use: a page of the
// frame being planned, or of one that has not finished, is never let go, however much that is.

/** How the bytes of a source are held: as the premultiplied page every draw samples, or as they are given. */
export type SharedPageEncoding2D = 'page' | 'data';
/**
 * A page is planned as `converting`, `uploading` once its texture exists, `submitted` once a frame that wrote it is
 * submitted, when other frames may draw it, and `ready` once that frame has finished. `evicted` pages are no longer
 * found and wait for the last frame that draws them. A `failed` page never had a texture.
 */
export type SharedPageState2D = 'converting' | 'uploading' | 'submitted' | 'ready' | 'evicted' | 'failed';
/** How much of a page a device had room for: all of it, half its width and height, or nothing. */
export type SharedPageGrade2D = 'whole' | 'half' | 'none';

/** One page a frame draws from. `halfBytes` is what it costs at half its size, 0 for one that has no half. */
export interface SharedPageNeed2D {
  readonly index: number;
  readonly source: object;
  readonly encoding: SharedPageEncoding2D;
  /** Levels the texture has to hold: 1, or the page and each smaller copy of it. */
  readonly levels: number;
  readonly bytes: number;
  readonly halfBytes: number;
}
/** One texture of a page. Its Host reads it and writes `resource`; everything else is written here alone. */
export interface SharedPageEntry2D<R extends object> {
  readonly encoding: SharedPageEncoding2D;
  readonly levels: number;
  readonly grade: 'whole' | 'half';
  /** What the texture is charged, with its smaller copies: bytes of texels or of compressed blocks. */
  readonly bytes: number;
  readonly state: SharedPageState2D;
  /** Frames that draw it and have not finished. */
  readonly pins: number;
  resource: R | undefined;
  /** Which version of an image whose pixels change the texture shows. */
  version: number;
}
interface Entry<R extends object> extends SharedPageEntry2D<R> {
  grade: 'whole' | 'half';
  bytes: number;
  state: SharedPageState2D;
  pins: number;
  readonly slot: Slot<R>;
  readonly need: Pick<SharedPageNeed2D, 'bytes' | 'halfBytes'>;
  /** The generation it was made in: a page of an earlier one is gone with it. */
  readonly epoch: object;
  /** Whether the entry counts among the ready ones. */
  listed: boolean;
  allocated: boolean;
  /** Uploaded because a caller asked, and not drawn yet. */
  awaited: boolean;
  /** The last frame that drew it, or the one before it was ready. */
  usedIn: number;
  previous: Entry<R> | undefined;
  next: Entry<R> | undefined;
}
/** What is known of one source in one encoding. It outlives its textures and does not hold the source. */
interface Slot<R extends object> {
  held: Entry<R> | undefined;
  /** The most of it the device had room for when it was last made. */
  grade: SharedPageGrade2D;
  /** The frame it was let go in to keep to the budget. */
  evictedIn: number;
  /** Until which frame an image that could not be read is not asked again, and how long the last wait was. */
  unreadUntil: number;
  unreadWait: number;
}
/** What a frame takes from the residence and what it has to upload, by the index of the page in the frame. */
export interface SharedPagePlan2D<R extends object> {
  readonly hits: ReadonlyMap<number, SharedPageEntry2D<R>>;
  /** Pages to make for this frame, `whole` or `half` as their grade says. */
  readonly made: ReadonlyMap<number, SharedPageEntry2D<R>>;
  /** Pages the device has no room for at all: their draws are left out. */
  readonly missing: ReadonlySet<number>;
  /** Textures of lesser grade that stand for pages while the frame tries to make those again. */
  readonly standins: ReadonlyMap<number, SharedPageEntry2D<R>>;
  /**
   * A page to make beside those the frame draws from, for a Host that learns only after a frame whether the device
   * had room: the page the device refused before, whole again, or at half its size when it was left out. The frame
   * draws what stood for it until now.
   */
  readonly trial: { readonly index: number; readonly entry: SharedPageEntry2D<R> } | undefined;
  /** Pages not in use that make room. */
  readonly victims: readonly SharedPageEntry2D<R>[];
}
interface Plan<R extends object> extends SharedPagePlan2D<R> {
  readonly hits: Map<number, Entry<R>>;
  readonly made: Map<number, Entry<R>>;
  readonly missing: Set<number>;
  readonly victims: Entry<R>[];
  trial: { readonly index: number; readonly entry: Entry<R> } | undefined;
  readonly epoch: object;
  /** Pages held at half size while a whole one is tried in their place. */
  readonly standins: Map<number, Entry<R>>;
  readonly revision: number;
  bytes: number;
  working: number;
  retried: Slot<R> | undefined;
  reserved: number;
  /** The frame that took the plan. */
  frame: number;
  state: 'planned' | 'begun' | 'finished';
}
export interface SharedPageResidencyOptions2D<R extends object> {
  /** A limit the developer gave: the ready pages never pass it. Without one the budget is automatic. */
  readonly readyBytes?: number | undefined;
  /** What the automatic budget starts at. */
  readonly budgetBytes?: number | undefined;
  /** Whether the Host learns only after a frame that the device had no room for a texture of it. */
  readonly answersLater?: boolean | undefined;
  /** Told of each entry that is no longer found, before any texture of it is deleted. Metadata work only. */
  readonly detached?: ((entry: SharedPageEntry2D<R>) => void) | undefined;
}
/** Each number answers a question of its own; none stands in for another. */
export interface SharedPageResidencyStatus2D {
  /** What pages not in use may fill beside those in use, now: at most the developer's limit when there is one. */
  readonly budgetBytes: number;
  /** What the device was found to hold at most, or undefined while it has refused nothing. */
  readonly ceilingBytes: number | undefined;
  /** Pages the last frame drew from. */
  readonly workingBytes: number;
  /** The most any of the last 120 frames drew from. */
  readonly peakWorkingBytes: number;
  /** Pages the last frame had to make. */
  readonly madeBytes: number;
  /** Textures that exist, whatever their state. */
  readonly allocatedBytes: number;
  /** Textures begun frames have yet to make. */
  readonly reservedBytes: number;
  /** Textures no longer found, waiting for the last frame that draws them. */
  readonly releasingBytes: number;
  readonly readyBytes: number;
  readonly readyEntries: number;
  readonly pinnedReadyBytes: number;
  readonly pinnedReadyEntries: number;
  /** Pages found and pages made, over all frames. */
  readonly hits: number;
  readonly misses: number;
  /** Pages uploaded before a frame drew them. */
  readonly prepared: number;
  readonly evictions: number;
  /** Pages uploaded again within 300 frames of being let go. */
  readonly returns: number;
  /** Times the device had no room for a page. */
  readonly refusals: number;
  /** Pages of the last frame drawn at half size, and those left out. */
  readonly halved: number;
  readonly missing: number;
}

const MiB = 1048576;
/** The most a developer may give for the pages of one frame, and for those kept ready. */
export const SHARED_PAGE_LIMITS_2D = Object.freeze({ maxFramePageBytes: 1024 * MiB, maxReadyPageBytes: 4096 * MiB });
/** What the automatic budget starts at. */
export const SHARED_PAGE_BUDGET_2D = 128 * MiB;
/**
 * What it starts at on a device with this many GiB of memory, where that is told. It is what stays for the next scene,
 * never what a frame may draw from, so it changes no picture.
 */
export const sharedPageBudget2D = (memory: number | undefined): number =>
  memory === undefined
    ? SHARED_PAGE_BUDGET_2D
    : memory >= 8
      ? 2 * SHARED_PAGE_BUDGET_2D
      : memory <= 2
        ? SHARED_PAGE_BUDGET_2D / 2
        : SHARED_PAGE_BUDGET_2D;
/** How far pages that keep coming back may raise it. A scene in use may hold more. */
const BUDGET_GROWTH_LIMIT = 512 * MiB;
/** Refusals never lower the ceiling below this. */
const LEAST_CEILING = 32 * MiB;
/** Textures kept at most, however small: past it the oldest not in use go. */
const MOST_ENTRIES = 8192;
/** Frames the working set is remembered for. */
const WINDOW = 120;
/** A page made again within this many frames of being let go has come back too soon. */
const RETURN_FRAMES = 300;
/** Frames for which pages a caller had uploaded count as in use before one draws them: a minute at 60 a second. */
const AWAITED_FRAMES = 3600;
/** Pages that come back too soon before the budget grows by a quarter. */
const RETURNS_TO_GROW = 4;
/** Frames before a page the device refused is tried whole again; each failure doubles them. */
const RETRY_FRAMES = 120,
  LONGEST_RETRY_FRAMES = 7680;
/** Frames before an image that could not be read is asked again; each failure doubles them. Reading may cost much. */
const UNREAD_FRAMES = 30,
  LONGEST_UNREAD_FRAMES = 3840;
/** The longest wait before a ceiling that makes pages come back too soon is raised again. */
const LONGEST_CEILING_FRAMES = 15360;
/** Frames without trouble before a ceiling is raised by a quarter: a minute at 60 a second. Doubled each time it was too soon. */
const QUIET_FRAMES = 3600,
  LONGEST_QUIET_FRAMES = 57600;
/** What a page out of view keeps for its return, beside what it drew. */
const HIDDEN_BYTES = 32 * MiB;
/** A context that is lost within this many frames while it holds much is taken to have run out of memory. */
const SHORT_GENERATION_FRAMES = 600,
  HEAVY_GENERATION_BYTES = 64 * MiB;

/** The largest of the last `WINDOW` numbers. */
class RecentPeak {
  private readonly values = new Float64Array(WINDOW);
  private at = 0;
  public peak = 0;
  public push(value: number): void {
    const leaving = this.values[this.at]!;
    this.values[this.at] = value;
    this.at = (this.at + 1) % WINDOW;
    if (value >= this.peak) this.peak = value;
    else if (leaving === this.peak) {
      let peak = 0;
      for (let i = 0; i < WINDOW; i++) peak = Math.max(peak, this.values[i]!);
      this.peak = peak;
    }
  }
  public clear(): void {
    this.values.fill(0);
    this.peak = 0;
  }
}

/** The pages of one Host, over all its context or device generations. */
export class SharedPageResidency2D<R extends object> {
  private readonly readyLimit: number | undefined;
  private readonly answersLater: boolean;
  private readonly detached: ((entry: SharedPageEntry2D<R>) => void) | undefined;
  private epoch: object = {};
  private slots = new WeakMap<object, { page?: Slot<R>; data?: Slot<R> }>();
  // Ready pages, the one drawn longest ago first.
  private oldest: Entry<R> | undefined;
  private newest: Entry<R> | undefined;
  private readonly startBudget: number;
  private budget: number;
  private ceiling = Infinity;
  /** The frame a ceiling that has given no trouble is raised in, and how long the next one waits. */
  private quietAt = 0;
  private quietWait = QUIET_FRAMES;
  /** The frame the ceiling may be raised from, how long the next one that proves too high holds, and the last raise. */
  private raiseAt = 0;
  private raiseWait = SHORT_GENERATION_FRAMES;
  private raisedAt = -Infinity;
  private readonly recent = new RecentPeak();
  /** Pages another texture of theirs took the place of, which nothing draws: the next frame to finish gives them. */
  private readonly replaced: Entry<R>[] = [];
  private revision = 0;
  private frame = 0;
  private generationFrame = 0;
  /** The latest frame when pages were last let go for want of memory, until a later frame is drawn. */
  private relievedAt: number | undefined;
  private retryAt = 0;
  private retryWait = RETRY_FRAMES;
  private soon = 0;
  private soonSince = 0;
  private entries = 0;
  private allocatedBytes = 0;
  private reservedBytes = 0;
  private releasing = 0;
  private readyBytes = 0;
  private readyEntries = 0;
  private pinnedBytes = 0;
  private pinnedEntries = 0;
  private working = 0;
  private hits = 0;
  private misses = 0;
  private preparedPages = 0;
  private madeBytes = 0;
  /** Every image that was asked for and may still be in memory. Those that are gone are dropped as the list doubles. */
  private known: WeakRef<object>[] = [];
  private readonly isKnown = new WeakSet<object>();
  private knownLimit = 256;
  private awaitedBytes = 0;
  private awaitedUntil = 0;
  private evictions = 0;
  private returns = 0;
  private refusals = 0;
  private halved = 0;
  private missing = 0;

  public constructor(options: SharedPageResidencyOptions2D<R> = {}) {
    this.readyLimit = options.readyBytes;
    this.budget = this.startBudget = options.budgetBytes ?? SHARED_PAGE_BUDGET_2D;
    this.answersLater = options.answersLater === true;
    this.detached = options.detached;
  }

  /** What pages may fill while frames draw from `working` bytes, on a device that has refused nothing. */
  private wanted(working: number): number {
    return (
      this.readyLimit ??
      Math.max(
        this.budget,
        1.25 * Math.max(this.recent.peak, working),
        this.awaitedBytes === 0 ? 0 : Math.min(BUDGET_GROWTH_LIMIT, 1.25 * (working + this.awaitedBytes))
      )
    );
  }
  /** What they may fill on this one. A limit the developer gave does not make a device hold it. */
  private allowance(working: number): number {
    return Math.min(this.ceiling, this.wanted(working));
  }
  private slot(need: SharedPageNeed2D): Slot<R> {
    let slots = this.slots.get(need.source);
    if (slots === undefined) {
      this.slots.set(need.source, (slots = {}));
      // What is known of a source is forgotten with its device; the source itself is listed once.
      if (typeof WeakRef === 'function' && !this.isKnown.has(need.source)) {
        this.isKnown.add(need.source);
        this.known.push(new WeakRef(need.source));
        if (this.known.length > this.knownLimit) this.knownLimit = Math.max(256, 2 * [...this.sources()].length);
      }
    }
    return (slots[need.encoding] ??= {
      held: undefined,
      grade: 'whole',
      evictedIn: -Infinity,
      unreadUntil: 0,
      unreadWait: 0
    });
  }
  private entry(slot: Slot<R>, need: SharedPageNeed2D, grade: 'whole' | 'half'): Entry<R> {
    return {
      encoding: need.encoding,
      levels: need.levels,
      grade,
      bytes: grade === 'whole' ? need.bytes : need.halfBytes,
      state: 'converting',
      pins: 0,
      resource: undefined,
      version: 0,
      slot,
      need: { bytes: need.bytes, halfBytes: need.halfBytes },
      epoch: this.epoch,
      listed: false,
      allocated: false,
      awaited: false,
      usedIn: this.frame,
      previous: undefined,
      next: undefined
    };
  }
  /**
   * What a frame that draws from these pages finds, makes and lets go. It changes nothing; `begin` does, and only
   * while nothing else has. With `borrow` false only ready pages are found, not those of a frame that has not finished,
   * and a Host that is answered later tries no page again.
   */
  public plan(needs: readonly SharedPageNeed2D[], borrow = true): SharedPagePlan2D<R> {
    const hits = new Map<number, Entry<R>>(),
      made = new Map<number, Entry<R>>(),
      missing = new Set<number>(),
      standins = new Map<number, Entry<R>>(),
      used = new Set<Entry<R>>();
    let bytes = 0,
      working = 0,
      retried: Slot<R> | undefined,
      trial: Plan<R>['trial'];
    for (const need of needs) {
      if (hits.has(need.index) || made.has(need.index) || missing.has(need.index)) continue;
      const slot = this.slot(need);
      let held = slot.held;
      if (held !== undefined && (held.levels < need.levels || (held.state !== 'ready' && !borrow))) held = undefined;
      let grade = slot.grade;
      if (this.frame < slot.unreadUntil) {
        if (held === undefined) grade = 'none';
      } else if (
        grade !== 'whole' &&
        retried === undefined &&
        this.frame >= this.retryAt &&
        (borrow || !this.answersLater)
      ) {
        retried = slot;
        if (this.answersLater) {
          // One left out is asked for at half its size first: a device with room for no more would never show it.
          trial = {
            index: need.index,
            entry: this.entry(slot, need, grade === 'none' && need.halfBytes > 0 ? 'half' : 'whole')
          };
          bytes += trial.entry.bytes;
        } else {
          grade = 'whole';
          if (held !== undefined) {
            standins.set(need.index, held);
            used.add(held);
            held = undefined;
          }
        }
      }
      if (held !== undefined) {
        hits.set(need.index, held);
        used.add(held);
        working += held.bytes;
        continue;
      }
      if (grade === 'half' && need.halfBytes === 0) grade = 'none';
      if (grade === 'none') {
        missing.add(need.index);
        continue;
      }
      const entry = this.entry(slot, need, grade);
      made.set(need.index, entry);
      bytes += entry.bytes;
      working += entry.bytes;
    }
    // Only ready pages can go. The developer's limit is kept to exactly; the automatic budget goes a little below
    // itself, so that a scene that hovers at it does not let one page go in every frame.
    const allowed = this.allowance(working),
      victims: Entry<R>[] = [];
    let held = this.allocatedBytes + this.reservedBytes + bytes,
      count = this.entries + made.size + (trial ? 1 : 0);
    if (held > allowed || count > MOST_ENTRIES) {
      const goal = this.readyLimit === undefined ? Math.floor(0.95 * allowed) : allowed;
      // Pages a caller waits for go last: a scene that is being prepared is not undone by the one still drawn.
      choose: for (const awaited of [false, true])
        for (let entry = this.oldest; entry !== undefined; entry = entry.next) {
          if (entry.awaited !== awaited) continue;
          if (held <= goal && count <= MOST_ENTRIES) break choose;
          if (entry.pins !== 0 || used.has(entry)) continue;
          victims.push(entry);
          held -= entry.bytes;
          count--;
        }
    }
    const plan: Plan<R> = {
      hits,
      made,
      missing,
      victims,
      trial,
      epoch: this.epoch,
      standins,
      revision: this.revision,
      bytes,
      working,
      retried,
      reserved: 0,
      frame: 0,
      state: 'planned'
    };
    return plan;
  }
  /**
   * The image of a page this plan makes could not be read: what is held of it is drawn, or its draws are left out,
   * and it is asked again some frames later. Called before `begin`; the plan stays current.
   */
  public unread(input: SharedPagePlan2D<R>, index: number): void {
    const plan = input as Plan<R>,
      made = plan.made.get(index),
      entry = made ?? (plan.trial?.index === index ? plan.trial.entry : undefined);
    if (plan.state !== 'planned' || entry === undefined) return;
    const { slot } = entry;
    slot.unreadWait = Math.min(LONGEST_UNREAD_FRAMES, Math.max(UNREAD_FRAMES, 2 * slot.unreadWait));
    slot.unreadUntil = this.frame + 1 + slot.unreadWait;
    entry.state = 'failed';
    plan.bytes -= entry.bytes;
    if (made === undefined) {
      plan.trial = undefined;
      return;
    }
    plan.made.delete(index);
    plan.working -= entry.bytes;
    const standin = plan.standins.get(index);
    if (standin === undefined) {
      plan.missing.add(index);
      return;
    }
    plan.standins.delete(index);
    plan.hits.set(index, standin);
    plan.working += standin.bytes;
  }
  /** Whether nothing has changed since `plan` was made. */
  public isCurrent(plan: SharedPagePlan2D<R>): boolean {
    return (plan as Plan<R>).state === 'planned' && (plan as Plan<R>).revision === this.revision;
  }
  /** Takes the plan: its pages are held for the frame, and its victims are no longer found. The Host deletes those. */
  public begin(input: SharedPagePlan2D<R>): void {
    const plan = input as Plan<R>;
    if (!this.isCurrent(plan)) throw new TypeError('stale page plan');
    plan.state = 'begun';
    this.revision++;
    plan.frame = ++this.frame;
    if (this.ceiling !== Infinity && this.frame >= this.quietAt) this.easeCeiling();
    if (this.awaitedBytes > 0 && this.frame >= this.awaitedUntil)
      for (let entry = this.oldest; entry !== undefined; entry = entry.next) this.arrived(entry);
    for (const entry of plan.hits.values()) this.pin(entry);
    for (const entry of plan.standins.values()) this.pin(entry);
    if (plan.trial) {
      plan.trial.entry.pins++;
      this.entries++;
    }
    for (const entry of plan.made.values()) {
      entry.pins++;
      this.entries++;
      if (this.frame - entry.slot.evictedIn <= RETURN_FRAMES) this.cameBack();
      entry.slot.evictedIn = -Infinity;
    }
    for (const entry of plan.victims) {
      this.detach(entry);
      entry.slot.evictedIn = this.frame;
      this.evictions++;
    }
    if (plan.retried !== undefined) this.retryAt = this.frame + this.retryWait;
    this.reservedBytes += plan.reserved = plan.bytes;
    this.recent.push(plan.working);
    this.working = plan.working;
    this.madeBytes = plan.bytes;
    this.hits += plan.hits.size;
    this.misses += plan.made.size;
    this.countShort(plan);
  }
  private countShort(plan: Plan<R>): void {
    this.missing = plan.missing.size;
    this.halved = 0;
    for (const entry of plan.hits.values()) if (entry.grade === 'half') this.halved++;
    for (const entry of plan.made.values()) if (entry.grade === 'half') this.halved++;
  }
  private cameBack(): void {
    this.returns++;
    if (this.frame - this.soonSince > RETURN_FRAMES) {
      this.soonSince = this.frame;
      this.soon = 0;
    }
    if (++this.soon < RETURNS_TO_GROW) return;
    this.soon = 0;
    this.soonSince = this.frame;
    if (this.ceiling < this.wanted(0)) {
      // What a device had no room for once it may have now, and one loss may have had another cause. Pages written
      // again and again cost more than asking: a refusal lowers the ceiling again, and is waited on twice as long.
      if (this.frame < this.raiseAt) return;
      this.raiseCeiling();
      return;
    }
    this.budget = Math.max(this.budget, Math.min(BUDGET_GROWTH_LIMIT, 1.25 * this.budget));
  }
  private raiseCeiling(): void {
    this.ceiling = Math.floor(1.25 * this.ceiling);
    this.raisedAt = this.frame;
    this.quietAt = this.frame + this.quietWait;
  }
  /**
   * Nothing went wrong for a long while. Memory another program held may be free again: a little more is kept, until
   * the device refuses again or the ceiling is past anything the budget asks for.
   */
  private easeCeiling(): void {
    this.raiseCeiling();
    if (this.ceiling < Math.max(BUDGET_GROWTH_LIMIT, this.wanted(0))) return;
    this.ceiling = Infinity;
    this.quietWait = QUIET_FRAMES;
  }
  private pin(entry: Entry<R>): void {
    this.arrived(entry);
    entry.usedIn = this.frame;
    if (entry.listed) {
      if (entry.pins === 0) {
        this.pinnedBytes += entry.bytes;
        this.pinnedEntries++;
      }
      // Drawn now: the last to go.
      this.unlink(entry);
      this.append(entry);
    }
    entry.pins++;
  }
  /** Takes one frame's hold off a page; true when the page is no longer found and nothing draws it. */
  private unpin(entry: Entry<R>): boolean {
    entry.pins--;
    if (entry.listed && entry.pins === 0) {
      this.pinnedBytes -= entry.bytes;
      this.pinnedEntries--;
    }
    return entry.pins === 0 && entry.state === 'evicted' && entry.allocated;
  }
  private append(entry: Entry<R>): void {
    entry.previous = this.newest;
    entry.next = undefined;
    if (this.newest) this.newest.next = entry;
    else this.oldest = entry;
    this.newest = entry;
  }
  private unlink(entry: Entry<R>): void {
    if (entry.previous) entry.previous.next = entry.next;
    else this.oldest = entry.next;
    if (entry.next) entry.next.previous = entry.previous;
    else this.newest = entry.previous;
    entry.previous = entry.next = undefined;
  }
  private list(entry: Entry<R>): void {
    entry.listed = true;
    this.append(entry);
    this.readyBytes += entry.bytes;
    this.readyEntries++;
    if (entry.pins > 0) {
      this.pinnedBytes += entry.bytes;
      this.pinnedEntries++;
    }
  }
  private unlist(entry: Entry<R>): void {
    if (!entry.listed) return;
    this.arrived(entry);
    entry.listed = false;
    this.unlink(entry);
    this.readyBytes -= entry.bytes;
    this.readyEntries--;
    if (entry.pins > 0) {
      this.pinnedBytes -= entry.bytes;
      this.pinnedEntries--;
    }
  }
  /** Whether a frame would have to upload the page whole, and it could be uploaded before. */
  public lacks({ source, encoding, levels }: SharedPageNeed2D): boolean {
    const slot = this.slots.get(source)?.[encoding];
    if (slot === undefined) return true;
    return (
      !(slot.held !== undefined && slot.held.levels >= levels) &&
      slot.grade === 'whole' &&
      this.frame >= slot.unreadUntil
    );
  }
  /** Nothing waits for the page any more. */
  private arrived(entry: Entry<R>): void {
    if (!entry.awaited) return;
    entry.awaited = false;
    this.awaitedBytes -= entry.bytes;
  }
  /**
   * Takes room for a page to upload before a frame draws it. `held` when it is there already, `full` when there is
   * no room it may take: a page nobody asked for takes only that of pages no frame drew lately; one that is `awaited`
   * that of any page not in use, and more than the budget, as the scene it is for would.
   */
  public prepare(
    need: SharedPageNeed2D,
    awaited: boolean
  ): 'held' | 'full' | { readonly entry: SharedPageEntry2D<R>; readonly victims: readonly SharedPageEntry2D<R>[] } {
    const slot = this.slot(need),
      { held } = slot;
    if (held !== undefined && held.levels >= need.levels) {
      if (awaited) this.await(held);
      return 'held';
    }
    if (slot.grade !== 'whole' || this.frame < slot.unreadUntil || this.entries >= MOST_ENTRIES) return 'full';
    const scene = Math.min(BUDGET_GROWTH_LIMIT, this.recent.peak + this.awaitedBytes + need.bytes),
      allowed =
        awaited && this.readyLimit === undefined
          ? Math.min(this.ceiling, Math.max(this.wanted(0), scene))
          : this.allowance(0);
    const victims: Entry<R>[] = [];
    let total = this.allocatedBytes + this.reservedBytes + need.bytes;
    for (let entry = this.oldest; entry !== undefined && total > allowed; entry = entry.next) {
      if (entry.pins !== 0 || entry.awaited || (!awaited && this.frame - entry.usedIn < RETURN_FRAMES)) continue;
      victims.push(entry);
      total -= entry.bytes;
    }
    if (total > allowed) return 'full';
    for (const entry of victims) {
      this.detach(entry);
      entry.slot.evictedIn = this.frame;
      this.evictions++;
    }
    const entry = this.entry(slot, need, 'whole');
    entry.pins = 1;
    this.entries++;
    this.reservedBytes += entry.bytes;
    this.revision++;
    return { entry, victims };
  }
  /** Its texture exists. */
  public prepared(input: SharedPageEntry2D<R>, resource: R): void {
    const entry = input as Entry<R>;
    if (entry.epoch !== this.epoch) return;
    entry.resource = resource;
    entry.allocated = true;
    entry.state = 'uploading';
    this.reservedBytes -= entry.bytes;
    this.allocatedBytes += entry.bytes;
  }
  /** It is written: frames find it. False when the page was made meanwhile, and the Host deletes this one. */
  public finishPreparation(input: SharedPageEntry2D<R>, awaited: boolean): boolean {
    const entry = input as Entry<R>;
    if (entry.epoch !== this.epoch) return true;
    this.publish(entry);
    entry.pins = 0;
    if (entry.state !== 'submitted') {
      this.detach(entry);
      return false;
    }
    entry.state = 'ready';
    entry.usedIn = this.frame;
    entry.slot.evictedIn = -Infinity;
    this.list(entry);
    if (awaited) this.await(entry);
    this.preparedPages++;
    this.revision++;
    return true;
  }
  /** It is not uploaded after all. Returns whether there is a texture for the Host to delete. */
  public abandonPreparation(input: SharedPageEntry2D<R>): boolean {
    const entry = input as Entry<R>;
    if (entry.epoch !== this.epoch) return false;
    entry.pins = 0;
    if (entry.allocated) {
      this.detach(entry);
      return true;
    }
    this.reservedBytes -= entry.bytes;
    entry.state = 'failed';
    this.entries--;
    this.revision++;
    return false;
  }
  /** The device had no room for a page nobody draws yet. The page is asked for again by the frame that does. */
  public refusePreparation(): void {
    this.refusals++;
    this.lowerCeiling(this.recent.peak);
  }
  /** Nobody waits for the page of this image any more: it stays as long as any other. */
  public forgo(source: object): void {
    const held = this.slots.get(source)?.page?.held;
    if (held !== undefined) this.arrived(held);
  }
  private await(entry: Entry<R>): void {
    this.awaitedUntil = this.frame + AWAITED_FRAMES;
    if (entry.awaited || !entry.listed || entry.pins > 0) return;
    entry.awaited = true;
    this.awaitedBytes += entry.bytes;
  }
  /** The page is no longer found. Its texture stays until the Host says it is deleted. */
  private detach(entry: Entry<R>): void {
    if (entry.state === 'evicted' || entry.state === 'failed') return;
    this.unlist(entry);
    if (entry.slot.held === entry) entry.slot.held = undefined;
    entry.state = 'evicted';
    if (entry.allocated) this.releasing += entry.bytes;
    this.revision++;
    this.detached?.(entry);
  }
  /** The texture of a page this frame makes exists, and is charged until it is `deleted` or `withdrawn`. */
  public allocated(input: SharedPagePlan2D<R>, made: SharedPageEntry2D<R>, resource: R): void {
    const plan = input as Plan<R>,
      entry = made as Entry<R>;
    if (plan.epoch !== this.epoch) return;
    entry.resource = resource;
    entry.allocated = true;
    entry.state = 'uploading';
    plan.reserved -= entry.bytes;
    this.reservedBytes -= entry.bytes;
    this.allocatedBytes += entry.bytes;
  }
  /** Its texture was deleted because the device had no room; the page may be made again for the same frame. */
  public withdrawn(input: SharedPagePlan2D<R>, made: SharedPageEntry2D<R>): void {
    const plan = input as Plan<R>,
      entry = made as Entry<R>;
    if (plan.epoch !== this.epoch || !entry.allocated) return;
    entry.allocated = false;
    entry.resource = undefined;
    entry.state = 'converting';
    this.allocatedBytes -= entry.bytes;
    plan.reserved += entry.bytes;
    this.reservedBytes += entry.bytes;
  }
  /**
   * The device had no room for a page this frame makes, and its texture is withdrawn. Returns what stands for the page
   * now: the smaller texture already held, `half` when the same entry is to be made at half its size, or `none` when
   * its draws are left out.
   */
  public refuse(input: SharedPagePlan2D<R>, index: number): 'standin' | 'half' | 'none' {
    const plan = input as Plan<R>,
      entry = plan.made.get(index)!,
      standin = plan.standins.get(index);
    this.wasRefused(plan, entry.slot);
    if (standin === undefined && entry.grade === 'whole' && entry.need.halfBytes > 0) {
      entry.slot.grade = entry.grade = 'half';
      plan.reserved -= entry.bytes - entry.need.halfBytes;
      this.reservedBytes -= entry.bytes - entry.need.halfBytes;
      entry.bytes = entry.need.halfBytes;
      this.countShort(plan);
      return 'half';
    }
    this.abandon(plan, entry);
    plan.made.delete(index);
    if (standin !== undefined) {
      plan.standins.delete(index);
      plan.hits.set(index, standin);
      this.countShort(plan);
      return 'standin';
    }
    // Detail goes before a picture does: another page of the frame is made smaller, and this one is asked for again.
    // While a texture waits for the last frame that draws it, its room is about to come and nothing more is given up.
    entry.slot.grade =
      entry.need.halfBytes > 0 && (this.releasing > 0 || this.shrinkLargest(plan) > 0) ? 'half' : 'none';
    plan.missing.add(index);
    this.countShort(plan);
    return 'none';
  }
  /** The device had no room for the page on trial, and its texture is withdrawn. */
  public refuseTrial(input: SharedPagePlan2D<R>): void {
    const plan = input as Plan<R>;
    if (plan.epoch !== this.epoch || plan.trial === undefined) return;
    const { entry } = plan.trial;
    plan.trial = undefined;
    this.wasRefused(plan, entry.slot);
    this.abandon(plan, entry);
  }
  /**
   * The device ran out of memory somewhere in this frame, and there is no telling what was too much: a page, or a
   * target or buffer beside the pages, which may all have been held already. A page tried again is taken for it.
   * Otherwise the largest pages are made smaller from the next frame on, until a quarter of what the frame draws from
   * is saved, and once none can be smaller the largest are left out. Returns whether there was a page to give up.
   */
  public refuseLargest(input: SharedPagePlan2D<R>): boolean {
    const plan = input as Plan<R>;
    if (plan.epoch !== this.epoch || plan.hits.size + plan.made.size === 0) return false;
    if (plan.retried !== undefined) {
      this.wasRefused(plan, plan.retried);
      return true;
    }
    const drawn = [...plan.hits.values(), ...plan.made.values()].sort((a, b) => b.bytes - a.bytes),
      goal = drawn.reduce((sum, entry) => sum + entry.bytes, 0) / 4;
    let saved = 0;
    for (const entry of drawn) {
      if (saved >= goal) break;
      if (entry.grade !== 'whole' || entry.slot.grade !== 'whole' || entry.need.halfBytes === 0) continue;
      this.giveUp(plan, entry, 'half');
      saved += entry.bytes - entry.need.halfBytes;
    }
    if (saved > 0) return true;
    for (const entry of drawn) {
      if (saved >= goal) break;
      this.giveUp(plan, entry, 'none');
      saved += entry.bytes;
    }
    return true;
  }
  private giveUp(plan: Plan<R>, entry: Entry<R>, grade: 'half' | 'none'): void {
    entry.slot.grade = grade;
    this.wasRefused(plan, entry.slot);
    // Held until the frames that draw it end, and found by no other.
    if (entry.allocated) this.detach(entry);
  }
  /**
   * Lets the largest page the frame draws whole go when the frame ends, to be made at half its size by the next one.
   * Returns the bytes that saves, or 0 when no page of the frame can be smaller.
   */
  private shrinkLargest(plan: Plan<R>): number {
    let largest: Entry<R> | undefined;
    for (const pages of [plan.hits, plan.made])
      for (const entry of pages.values())
        if (
          entry.slot.grade === 'whole' &&
          entry.grade === 'whole' &&
          entry.allocated &&
          entry.need.halfBytes > 0 &&
          entry.bytes > (largest?.bytes ?? 0)
        )
          largest = entry;
    if (largest === undefined) return 0;
    largest.slot.grade = 'half';
    this.detach(largest);
    return largest.bytes - largest.need.halfBytes;
  }
  private wasRefused(plan: Plan<R>, slot: Slot<R>): void {
    this.refusals++;
    this.revision++;
    if (plan.retried === slot) {
      plan.retried = undefined;
      this.retryWait = Math.min(LONGEST_RETRY_FRAMES, 2 * this.retryWait);
    }
    this.retryAt = this.frame + this.retryWait;
  }
  /** The page is not made after all. */
  private abandon(plan: Plan<R>, entry: Entry<R>): void {
    plan.reserved -= entry.bytes;
    this.reservedBytes -= entry.bytes;
    entry.state = 'failed';
    entry.pins = 0;
    this.entries--;
  }
  /** Every page this frame makes is written and in the order of the device: other frames may draw them. */
  public submitted(input: SharedPagePlan2D<R>): void {
    const plan = input as Plan<R>;
    if (plan.epoch !== this.epoch || plan.state !== 'begun') return;
    for (const entry of plan.made.values()) this.publish(entry);
    this.revision++;
  }
  private publish(entry: Entry<R>): void {
    if (entry.state !== 'uploading') return;
    const { slot } = entry,
      held = slot.held;
    // Another frame made the same page meanwhile. The one that serves less goes.
    if (held !== undefined && held.levels >= entry.levels && (held.grade === 'whole' || entry.grade === 'half')) return;
    if (held !== undefined) {
      this.detach(held);
      if (held.pins === 0) this.replaced.push(held);
    }
    slot.held = entry;
    slot.unreadWait = 0;
    entry.state = 'submitted';
    if (slot.grade === 'none' || (entry.grade === 'whole' && slot.grade !== 'whole')) {
      slot.grade = entry.grade;
      this.retryWait = RETRY_FRAMES;
      this.retryAt = this.frame + 1;
    }
  }
  /**
   * The frame has finished, or never will. With `kept` its pages are ready, as far as a developer's limit has room;
   * without, those it made are gone. Returns every page no longer found that nothing draws any more: the Host deletes
   * their textures.
   */
  public finish(input: SharedPagePlan2D<R>, kept: boolean): SharedPageEntry2D<R>[] {
    const plan = input as Plan<R>,
      gone: Entry<R>[] = [];
    const begun = plan.state === 'begun' && plan.epoch === this.epoch;
    plan.state = 'finished';
    if (!begun) return gone;
    if (kept && this.wasRelieved(plan)) this.relievedAt = undefined;
    this.revision++;
    this.reservedBytes -= plan.reserved;
    plan.reserved = 0;
    const release = (entry: Entry<R>): void => {
      if (this.unpin(entry)) gone.push(entry);
    };
    for (const entry of plan.hits.values()) release(entry);
    for (const entry of plan.standins.values()) release(entry);
    const made = [...plan.made.values()];
    if (plan.trial) {
      made.push(plan.trial.entry);
    }
    // A page no other frame could draw until now: one on trial, or of a Host that waits for its frame to end.
    if (kept) for (const entry of made) this.publish(entry);
    gone.push(...this.replaced.splice(0));
    for (const entry of made) {
      if (!entry.allocated) {
        entry.pins--;
        entry.state = 'failed';
        this.entries--;
        continue;
      }
      if (
        kept &&
        entry.state === 'submitted' &&
        (this.readyLimit === undefined || this.readyBytes + entry.bytes <= this.readyLimit)
      ) {
        entry.state = 'ready';
        this.list(entry);
      } else this.detach(entry);
      release(entry);
    }
    return gone;
  }
  /** The texture of a page no longer found is deleted. One whose deletion is not known to have worked stays charged. */
  public deleted(input: SharedPageEntry2D<R>): void {
    const entry = input as Entry<R>;
    if (entry.epoch !== this.epoch || !entry.allocated) return;
    entry.allocated = false;
    entry.resource = undefined;
    this.entries--;
    this.allocatedBytes -= entry.bytes;
    if (entry.state === 'evicted') this.releasing -= entry.bytes;
  }
  /**
   * The device ran out of memory, or the system asks for some back: what it holds from now on is held against what
   * it held then. Returns every page not in use, which the Host deletes. None of them has come back too soon.
   */
  public relieve(): SharedPageEntry2D<R>[] {
    this.relievedAt = this.frame;
    this.lowerCeiling();
    const gone = this.takeReady(false);
    this.evictions += gone.length;
    return gone;
  }
  /**
   * The system wants memory back, or with `pressed` false the page went out of view: what no frame has drawn lately
   * goes, the oldest first, and what the last frames drew stays, so that the next one uploads nothing. Pressure also
   * lowers what is kept from now on. Returns the pages the Host deletes.
   */
  public shrink(pressed: boolean): SharedPageEntry2D<R>[] {
    const drawn = this.recent.peak,
      kept = pressed ? drawn : Math.max(drawn, HIDDEN_BYTES),
      gone: Entry<R>[] = [];
    if (pressed) {
      this.budget = Math.min(this.budget, this.startBudget);
      if (this.allocatedBytes > 0) this.lowerCeiling(drawn);
    }
    let held = this.readyBytes;
    for (let entry = this.oldest; entry !== undefined && held > kept; ) {
      const { next } = entry;
      if (entry.pins === 0) {
        held -= entry.bytes;
        this.detach(entry);
        gone.push(entry);
      }
      entry = next;
    }
    this.evictions += gone.length;
    return gone;
  }
  /**
   * Whether room was made since the last frame that was drawn, and before this one was planned. Refused all the same,
   * a frame is not helped by making room again: its pages must be fewer or smaller.
   */
  public wasRelieved(plan: SharedPagePlan2D<R>): boolean {
    return this.relievedAt !== undefined && (plan as Plan<R>).frame > this.relievedAt;
  }
  /** Lets every ready page go, those of frames not finished too, for a Host that ends: it deletes what this returns. */
  public release(): SharedPageEntry2D<R>[] {
    return this.takeReady(true);
  }
  private takeReady(pinned: boolean): Entry<R>[] {
    const gone: Entry<R>[] = [];
    for (let entry = this.oldest; entry !== undefined; ) {
      const next = entry.next;
      if (pinned || entry.pins === 0) {
        this.detach(entry);
        gone.push(entry);
      }
      entry = next;
    }
    this.revision++;
    return gone;
  }
  /**
   * The context or device is gone, and every texture with it: `clear` follows. What was learned of the device stays,
   * and one lost soon after it was made, while it held much, is taken to have run out of memory.
   */
  public noteLoss(): void {
    const since = Math.max(this.generationFrame, this.raisedAt);
    if (this.frame - since < SHORT_GENERATION_FRAMES && this.allocatedBytes >= HEAVY_GENERATION_BYTES)
      this.lowerCeiling();
    this.generationFrame = this.frame;
  }
  private lowerCeiling(least = 0): void {
    // It is told more than once of one shortage: only one that follows a raise makes the next raise wait longer.
    if (this.raisedAt !== -Infinity) {
      this.raiseWait = Math.min(LONGEST_CEILING_FRAMES, 2 * this.raiseWait);
      this.quietWait = Math.min(LONGEST_QUIET_FRAMES, 2 * this.quietWait);
    }
    this.raisedAt = -Infinity;
    this.raiseAt = this.frame + this.raiseWait;
    this.quietAt = this.frame + this.quietWait;
    this.ceiling = Math.min(this.ceiling, Math.max(LEAST_CEILING, least, Math.floor(0.75 * this.allocatedBytes)));
  }
  /** Forgets every page. What becomes of the frames begun before changes nothing here. */
  public clear(): void {
    for (let entry = this.oldest; entry !== undefined; ) {
      const next = entry.next;
      entry.listed = false;
      entry.previous = entry.next = undefined;
      entry.state = 'evicted';
      entry.allocated = false;
      entry.resource = undefined;
      entry = next;
    }
    this.oldest = this.newest = undefined;
    this.awaitedBytes = 0;
    this.epoch = {};
    this.replaced.length = 0;
    this.slots = new WeakMap();
    this.entries = this.allocatedBytes = this.reservedBytes = this.releasing = 0;
    this.readyBytes = this.readyEntries = this.pinnedBytes = this.pinnedEntries = 0;
    this.retryAt = 0;
    this.retryWait = RETRY_FRAMES;
    this.recent.clear();
    this.revision++;
  }
  /** Every ready page, the one drawn longest ago first. */
  public *ready(): IterableIterator<SharedPageEntry2D<R>> {
    for (let entry = this.oldest; entry !== undefined; entry = entry.next) yield entry;
  }
  /** The images that were asked for and are still in memory. */
  public *sources(): Generator<object> {
    this.known = this.known.filter(known => known.deref() !== undefined);
    for (const known of this.known) {
      const source = known.deref();
      if (source !== undefined) yield source;
    }
  }
  public status(): SharedPageResidencyStatus2D {
    return Object.freeze({
      budgetBytes: Math.floor(this.allowance(0)),
      ceilingBytes: this.ceiling === Infinity ? undefined : this.ceiling,
      workingBytes: this.working,
      peakWorkingBytes: this.recent.peak,
      madeBytes: this.madeBytes,
      allocatedBytes: this.allocatedBytes,
      reservedBytes: this.reservedBytes,
      releasingBytes: this.releasing,
      readyBytes: this.readyBytes,
      readyEntries: this.readyEntries,
      pinnedReadyBytes: this.pinnedBytes,
      pinnedReadyEntries: this.pinnedEntries,
      hits: this.hits,
      misses: this.misses,
      prepared: this.preparedPages,
      evictions: this.evictions,
      returns: this.returns,
      refusals: this.refusals,
      halved: this.halved,
      missing: this.missing
    });
  }
}
