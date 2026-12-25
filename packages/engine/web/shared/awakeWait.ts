// SPDX-License-Identifier: Apache-2.0

/** The most of the time between two looks at a wait that counts toward it: a page that ran would have looked sooner. */
const LONGEST_STEP_MS = 1000;
/** A loop without an end holds a graphics device this long at least before the device is given up. */
export const HELD_DEVICE_MS = 1500;

/** Whether the page of a canvas is out of view. A canvas without a page, as in a worker, never is. */
const isOutOfView = (surface: object): boolean =>
  (surface as { readonly ownerDocument?: { readonly visibilityState?: unknown } | null }).ownerDocument
    ?.visibilityState === 'hidden';

/**
 * A time limit toward which only the time of a running page in view counts. A phone stops the pages of an app its player
 * leaves and may take their GPU away, and a computer put to sleep stops everything. However far the clock has moved on
 * since, nothing was waited for in that time: no frame could finish, and a browser gives a lost context back to a page
 * only when it is seen again. A game that failed for it could not be played on after a phone call.
 */
export class AwakeWait {
  private waited = 0;
  private seen: number;

  public constructor(
    private readonly surface: object,
    private readonly limitMs: number,
    private readonly now: () => number
  ) {
    this.seen = now();
  }

  /** Whether the limit is reached. Each look counts the time since the last one, a second of it at most. */
  public isOver(): boolean {
    const now = this.now();
    if (!isOutOfView(this.surface)) this.waited += Math.min(now - this.seen, LONGEST_STEP_MS);
    this.seen = now;
    return this.waited >= this.limitMs;
  }

  /** In how many milliseconds to look again at the latest, so that all the time of a running page counts. */
  public get nextLookMs(): number {
    return Math.max(0, Math.min(this.limitMs - this.waited, LONGEST_STEP_MS));
  }

  /** Looks by itself and calls `over` once the limit is reached, unless `isDone` says before that nothing waits. */
  public watch(schedule: (run: () => void, delayMs: number) => void, isDone: () => boolean, over: () => void): void {
    schedule(() => {
      if (isDone()) return;
      if (this.isOver()) over();
      else this.watch(schedule, isDone, over);
    }, this.nextLookMs);
  }
}
