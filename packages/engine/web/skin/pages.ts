// SPDX-License-Identifier: Apache-2.0
// Pages of which one is seen, tabs that turn them, and motions that a skin describes.
import type { Motion, MotionEasing } from '@egret/engine';
import { SkinBox, type SkinBoxOptions } from './box.js';
import type { SkinAmong, Skin } from './button.js';
import { SkinList, type SkinListOptions, type SkinRowParts } from './list.js';
import type { SkinLayout } from './layout.js';
import type { SkinPart, SkinPlace } from './part.js';
import type { SkinUi } from './ui.js';

/** Which page is seen. */
export interface SkinPagesLook {
  /** The index of the page that is seen: the first one unless given. */
  readonly selected?: number | undefined;
}
/** With what pages are made. */
export interface SkinPagesOptions extends SkinBoxOptions, SkinPagesLook {
  /** Called when another page is seen, whether a tab or the game turned to it. */
  readonly onTurn?: ((index: number) => void) | undefined;
}
/** Holds pages, each a part in it, and shows one of them. */
export class SkinPages extends SkinBox {
  /** Called when another page is seen, whether a tab or the game turned to it. */
  onTurn: ((index: number) => void) | undefined;
  /** Told when pages come or go, and when another one is seen: tabs follow it. */
  readonly watchers = new Set<() => void>();
  protected readonly ui: SkinUi;
  #selected: number;
  #seen: SkinPart | undefined;
  #known: readonly SkinPart[] = [];
  constructor(ui: SkinUi, options: SkinPagesOptions) {
    super(ui, options, false);
    this.ui = ui;
    this.#selected = options.selected ?? 0;
    this.onTurn = options.onTurn;
    this.begin(options);
  }
  /** Its pages, in their order. */
  get pages(): readonly SkinPart[] {
    return Array.from({ length: this.numChildren }, (_, i) => this.getChildAt(i) as SkinPart);
  }
  /** The index of the page that is seen. Setting it turns to another one. */
  get selected(): number {
    return this.#selected;
  }
  set selected(index: number) {
    if (index === this.#selected) return;
    this.#selected = index;
    this.turn();
  }
  /** Changes which page is seen, or its place; what is left out stays. */
  override set(changes: SkinPagesLook & SkinPlace & SkinLayout): void {
    super.set(changes);
    if (changes.selected !== undefined) this.selected = changes.selected;
  }
  private turn(): void {
    const { pages } = this,
      before = this.#seen,
      seen = (this.#seen = pages[this.#selected]);
    this.together(() => pages.forEach(page => page.place({ visible: page === seen, collapse: true })));
    for (const told of this.watchers) told();
    if (before !== undefined && before !== seen) this.ui.call(this.onTurn, this.#selected);
  }
  protected override childChanged(child: SkinPart): void {
    const { pages } = this,
      seen = this.#seen;
    if (pages.length !== this.#known.length || pages.some((page, index) => page !== this.#known[index])) {
      this.#known = pages;
      // The page that is seen stays, wherever it stands now. Once it is gone the first one is seen.
      if (seen !== undefined) this.#selected = Math.max(0, pages.indexOf(seen));
      this.turn();
    }
    super.childChanged(child);
  }
}

/** With what tabs are made. */
export interface SkinTabsOptions<Item, Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>>
  extends SkinListOptions<Item, Parts> {
  /** The pages that its tabs turn. Without `items` it has a tab for each of them, which shows the name of the page. */
  readonly pages?: SkinPages | undefined;
}
/** A row of tabs of which one is always selected. */
export class SkinTabs<
  Item = unknown,
  Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>
> extends SkinList<Item, Parts> {
  readonly #named: boolean;
  #pages: SkinPages | undefined;
  constructor(ui: SkinUi, options: SkinTabsOptions<Item, Parts>) {
    super(ui, {
      ...options,
      layout: options.layout ?? 'row',
      needsSelection: options.needsSelection ?? true,
      item: options.item ?? (ui.skins.tab as Skin<Parts>)
    });
    this.#named = options.items === undefined;
    this.own(() => this.#pages?.watchers.delete(this.#follow));
    this.pages = options.pages;
  }
  readonly #follow = (): void => {
    const pages = this.#pages!;
    if (this.#named) this.items = pages.pages.map(page => page.name) as readonly unknown[] as readonly Item[];
    this.mark([pages.selected]);
  };
  /** The pages that its tabs turn. A page that the game turns to selects its tab. */
  get pages(): SkinPages | undefined {
    return this.#pages;
  }
  set pages(pages: SkinPages | undefined) {
    this.#pages?.watchers.delete(this.#follow);
    this.#pages = pages;
    if (pages === undefined) return;
    pages.watchers.add(this.#follow);
    this.#follow();
  }
  override get allSelected(): readonly number[] {
    return super.allSelected;
  }
  override set allSelected(indexes: readonly number[]) {
    this.mark(indexes);
    if (this.#pages !== undefined) this.#pages.selected = this.selected;
  }
  protected override tapped(): void {
    if (this.#pages !== undefined) this.#pages.selected = this.selected;
    super.tapped();
  }
}

/** One step of a motion: to some values over seconds, or at once without them; or a wait. */
export interface SkinMotionStep {
  /** The properties of the part, such as `x`, `alpha`, `scaleX` or `right`, and what they become. */
  readonly to?: Readonly<Record<string, number | string | boolean>> | undefined;
  /** How long that takes. Without it the values are there at once. */
  readonly seconds?: number | undefined;
  /** How it runs from its start to its end: evenly unless given. */
  readonly ease?: MotionEasing | undefined;
  /** How many seconds nothing happens. */
  readonly wait?: number | undefined;
}
/** What one part does in a motion: its steps, one after another, and whether they begin again at the end, each time with what the part had at first. */
export type SkinMotionTrack = readonly [
  target: SkinPart,
  steps: readonly SkinMotionStep[],
  options?: { readonly loop?: boolean | undefined }
];
/** Several parts that move together, as a skin describes them. */
export class SkinMotion {
  /** Called when the last part has come to rest. */
  onEnd: (() => void) | undefined;
  readonly #ui: SkinUi;
  readonly #tracks: readonly SkinMotionTrack[];
  /** Of each track, what it changes of its part: as that was before the motion, and as the motion left it. */
  readonly #before: Readonly<Record<string, unknown>>[] = [];
  readonly #after: Readonly<Record<string, unknown>>[] = [];
  #running: Pick<Motion<object>, 'state' | 'pause' | 'resume' | 'stop'>[] = [];
  constructor(ui: SkinUi, tracks: readonly SkinMotionTrack[]) {
    this.#ui = ui;
    this.#tracks = tracks;
  }
  /** Whether a part of it still moves, or will once `resume` lets it. */
  get isPlaying(): boolean {
    return this.#running.length > 0;
  }
  /** Holds everything where it is until `resume`. */
  pause(): void {
    for (const motion of this.#running) motion.pause();
  }
  /** Goes on from where `pause` held it. */
  resume(): void {
    for (const motion of this.#running) motion.resume();
  }
  /**
   * Runs all of it from the start; resolves when the last part has come to rest. Played again, it begins with what its
   * parts had before the first time, except for what something else has changed since the last.
   */
  play(): Promise<void> {
    this.stop();
    let left = this.#tracks.length;
    if (left === 0) return Promise.resolve();
    return new Promise(resolve => {
      const motions = this.#tracks.map(([target, steps, options], index) => {
        const motion = this.#ui.time.animate(target as unknown as Record<string, number>),
          before = this.begin(index);
        if (options?.loop === true) {
          let isRound = false;
          motion.loop().call(() => {
            // It would go round for ever without its part.
            if (target.isDisposed) motion.stop();
            else if (isRound) Object.assign(target, before);
            isRound = true;
          });
        }
        for (const { to, seconds, ease, wait } of steps) {
          if (wait !== undefined) motion.wait(wait);
          if (to === undefined) continue;
          if (seconds === undefined || seconds <= 0)
            motion.call(() => void (target.isDisposed || Object.assign(target, to)));
          else motion.to(to as Record<string, number>, seconds, ease ?? 'linear');
        }
        return motion.onFinish(() => {
          this.#after[index] = this.seen(index);
          if (--left > 0) return;
          this.#running = [];
          resolve();
          this.#ui.call(this.onEnd);
        });
      });
      this.#running = motions;
      for (const motion of motions) motion.start();
    });
  }
  /** Ends it where it is. */
  stop(): void {
    for (const [index, motion] of this.#running.splice(0).entries()) {
      if (motion.state === 'finished') continue;
      motion.stop();
      this.#after[index] = this.seen(index);
    }
  }
  /** What a track changes of its part, as the part has it now. */
  private seen(index: number): Readonly<Record<string, unknown>> {
    const [target, steps] = this.#tracks[index]!,
      now = target as unknown as Readonly<Record<string, unknown>>;
    if (target.isDisposed) return {};
    return Object.fromEntries(steps.flatMap(({ to = {} }) => Object.keys(to).map(name => [name, now[name]])));
  }
  /** Gives the part of a track back what it had before, unless something else has changed it by now, and tells what it begins with. */
  private begin(index: number): Readonly<Record<string, unknown>> {
    const now = this.seen(index),
      before = this.#before[index],
      after = this.#after[index],
      back =
        before === undefined || after === undefined
          ? {}
          : Object.fromEntries(
              Object.entries(before).filter(([name]) => name in now && Object.is(now[name], after[name]))
            );
    Object.assign(this.#tracks[index]![0], back);
    return (this.#before[index] = { ...now, ...back });
  }
}
