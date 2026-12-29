// What a frame does, in the order of Cocos Creator 3.8: `start` of what is new, `update`, timers, clips, tweens,
// `lateUpdate`, and `start` of what came meanwhile. The game makes one frame and steps it from its own `update`:
//
//   const timers = new Timers(), clips = new Clips(), tweens = new Tweens(), frame = new Frame([timers, clips, tweens]);
//   play({ update: seconds => frame.step(seconds) });
//
// No class has to be of a certain kind for it. One that does something in every frame adds itself, and most do not.
import { Stage, type DisplayObject } from '@egret/2d';

/** Whether a view is on the stage, and neither it nor anything around it is hidden: `activeInHierarchy` of the original. */
export function isShown(view: DisplayObject): boolean {
  let one: DisplayObject | undefined = view;
  while (one?.visible && !(one instanceof Stage)) one = one.parent;
  return one instanceof Stage;
}
/** Throws an error where nothing catches it: the page shows it, and the game goes on, as Cocos goes on with the next frame. */
export function throwLater(error: unknown): void {
  setTimeout(() => {
    throw error;
  });
}
/** Calls what the game gave. An error in it ends the call alone. */
export function safely(call: () => void): void {
  try {
    call();
  } catch (error) {
    throwLater(error);
  }
}

/** What a class has the frame call. */
export interface Living {
  /** Its `executionOrder`: those with a lower one come first. 0 unless given. */
  readonly order?: number;
  /** Comes once, before the first `update`. */
  start?(): void;
  update?(seconds: number): void;
  lateUpdate?(seconds: number): void;
}
interface Entry {
  readonly one: Living;
  readonly view: DisplayObject | undefined;
  readonly order: number;
  /** How many were there before it. */
  readonly number: number;
}
const mayGoOn = ({ view }: Entry): boolean => view === undefined || isShown(view),
  comesBefore = (a: Entry, b: Entry): boolean =>
    a.order < b.order || (a.order === b.order && a.order !== 0 && a.number < b.number);

/** Those that have one of the calls, in their order. They may come and go while it is gone through. */
class Row {
  readonly #entries: Entry[] = [];
  /** Whose turn it is, or -1. */
  #at = -1;

  add(entry: Entry): void {
    let i = this.#entries.length;
    while (i > 0 && comesBefore(entry, this.#entries[i - 1]!)) i--;
    this.#entries.splice(i, 0, entry);
    if (i <= this.#at) this.#at++;
  }
  /** As in the original, the last one of order 0 comes to the place of another that goes. */
  remove(entry: Entry): void {
    const i = this.#entries.indexOf(entry);
    if (i < 0) return;
    const last = entry.order === 0 ? this.#entries.map(({ order }) => order).lastIndexOf(0) : i;
    this.#entries[i] = this.#entries[last]!;
    this.#entries.splice(last, 1);
    if (i <= this.#at) this.#at--;
  }
  /** Whether it had its turn already, and others are still to have theirs. */
  isPast(entry: Entry): boolean {
    const i = this.#entries.indexOf(entry);
    return i >= 0 && i < this.#at;
  }
  each(call: (entry: Entry) => void): void {
    for (this.#at = 0; this.#at < this.#entries.length; this.#at++) call(this.#entries[this.#at]!);
    this.#at = -1;
  }
  takeAll(): Entry[] {
    return this.#entries.splice(0);
  }
}

export class Frame {
  readonly #between: readonly { step(seconds: number): void }[];
  readonly #starts = new Row();
  readonly #updates = new Row();
  readonly #lates = new Row();
  /** Those added in the middle of a frame, and those whose view is hidden. */
  readonly #waiting = new Row();
  readonly #entries = new WeakMap<Living, Entry>();
  readonly #started = new WeakSet<Living>();
  readonly #discarded = new Set<DisplayObject>();
  #count = 0;
  #isBusy = false;

  /** `between` has its turn after every `update` and before every `lateUpdate`: timers, clips and tweens, in this order. */
  constructor(between: readonly { step(seconds: number): void }[]) {
    this.#between = between;
  }

  /**
   * Adds one, and returns what stops it. What is added in the middle of a frame starts at the end of it, and has its
   * first `update` in the next. One that was stopped may be added again: it comes last, and does not start a second time.
   * With a `view` it rests while that is hidden or off the stage, and ends with it.
   */
  add(one: Living, view?: DisplayObject): () => void {
    const before = this.#entries.get(one),
      entry = { one, view, order: one.order ?? 0, number: before?.number ?? this.#count++ };
    if (before !== undefined) this.#remove(before);
    this.#entries.set(one, entry);
    if (this.#isBusy || !mayGoOn(entry)) this.#waiting.add(entry);
    else this.#enter(entry);
    return () => this.#remove(entry);
  }

  /**
   * Takes a view away for good. It is hidden at once, but disposed of only when the frame is over: whatever else has to do
   * with it in this frame still may.
   */
  discard(view: DisplayObject): void {
    if (view.isDisposed) return;
    view.visible = false;
    this.#discarded.add(view);
  }

  step(seconds: number): void {
    this.#isBusy = true;
    this.#start();
    // What the first ones have added starts in the same frame, and what those add at the end of it.
    this.#start();
    this.#each(this.#updates, one => one.update!(seconds));
    for (const part of this.#between) safely(() => part.step(seconds));
    this.#each(this.#lates, one => one.lateUpdate!(seconds));
    this.#isBusy = false;
    this.#start();
    for (const view of this.#discarded) safely(() => view.dispose());
    this.#discarded.clear();
  }

  #start(): void {
    for (const entry of this.#waiting.takeAll())
      if (mayGoOn(entry)) this.#enter(entry);
      else if (!entry.view!.isDisposed) this.#waiting.add(entry);
    this.#each(this.#starts, one => {
      this.#started.add(one);
      one.start!();
    });
    // One that comes before the one that has just added it is still to start, with the next frame.
    for (const entry of this.#starts.takeAll()) if (!this.#started.has(entry.one)) this.#starts.add(entry);
  }
  #each(row: Row, call: (one: Living) => void): void {
    row.each(entry => {
      if (mayGoOn(entry)) return safely(() => call(entry.one));
      this.#remove(entry);
      this.#waiting.add(entry);
    });
  }
  #enter(entry: Entry): void {
    const { one } = entry;
    if (one.start !== undefined && !this.#started.has(one)) this.#starts.add(entry);
    if (one.update !== undefined) this.#updates.add(entry);
    if (one.lateUpdate !== undefined) this.#lates.add(entry);
  }
  #remove(entry: Entry): void {
    for (const row of [this.#waiting, this.#updates, this.#lates]) row.remove(entry);
    // As in the original, one that has started keeps its place among those that start: no other comes to it.
    if (!this.#starts.isPast(entry)) this.#starts.remove(entry);
  }
}

/** Something that goes on from frame to frame. `step` tells whether it is not over yet. */
export interface Going {
  step(seconds: number): boolean;
}

/**
 * What goes on with one thing: the timers of a class, or the tweens of a node. With a view it rests while that is hidden or
 * off the stage, and ends with it.
 */
export class Group<One extends Going> {
  readonly ones: One[] = [];
  readonly #view: DisplayObject | undefined;
  /** Whose turn it is. */
  #at = 0;
  #isShown: boolean;
  #isResting: boolean;

  constructor(view?: DisplayObject, isResting = false) {
    this.#view = view;
    this.#isShown = view !== undefined && isShown(view);
    this.#isResting = isResting;
  }
  /** Takes one out. In the middle of a step, the others still have their turn. */
  remove(one: One): void {
    const i = this.ones.indexOf(one);
    if (i < 0) return;
    this.ones.splice(i, 1);
    if (i <= this.#at) this.#at--;
  }
  step(seconds: number): void {
    const view = this.#view;
    if (view !== undefined && !view.isDisposed) {
      const shown = isShown(view);
      // Only a change counts, as in the original: what begins while its view is hidden may go on.
      if (shown !== this.#isShown) this.#isResting = !shown;
      this.#isShown = shown;
      if (this.#isResting) return;
    }
    for (this.#at = 0; this.#at < this.ones.length && !view?.isDisposed; this.#at++) {
      const one = this.ones[this.#at]!;
      let goesOn = false;
      // One with an error of its own is over, and does not keep the others from going on.
      safely(() => {
        goesOn = one.step(seconds);
      });
      if (!goesOn) this.remove(one);
    }
    if (view?.isDisposed) this.ones.length = 0;
  }
}

/** All groups in which something goes on, in the order in which they began. */
export class Groups<Kind extends Group<Going>> {
  readonly list: Kind[] = [];
  #current: Kind | undefined;

  /** Drops a group in which nothing is left. One in the middle of its step stays until that is over. */
  drop(group: Kind): boolean {
    const i = this.list.indexOf(group);
    if (i < 0 || group.ones.length > 0 || group === this.#current) return false;
    this.list.splice(i, 1);
    return true;
  }
  /** Stops all in a group. What comes to it in the same step has its first turn in the next frame. */
  clear(group: Kind): void {
    group.ones.length = 0;
    this.drop(group);
  }
  step(seconds: number): void {
    for (let i = 0; i < this.list.length; i++) {
      const group = this.list[i]!;
      this.#current = group;
      group.step(seconds);
      this.#current = undefined;
      // As in the original, `i` does not mind another group that went meanwhile: after an earlier one, the next group
      // misses this frame.
      if (this.drop(group)) i--;
    }
  }
}
