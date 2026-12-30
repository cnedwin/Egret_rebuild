// SPDX-License-Identifier: Apache-2.0
// Long work cut into small pieces, so that a game can bake light between frames without a stall.
import { World3DError, requirePositive3D } from './core3D.js';

/** How far a task has come: the share done of the stage it is in, 0 to 1. */
export interface BakeProgress3D {
  done: number;
  total: number;
}

/**
 * Work that runs a few milliseconds at a time. Call `step(milliseconds, now)` once a frame until it returns true, or
 * `finish()` to do all that is left at once, as a loading screen can.
 */
export class BakeTask3D<T> {
  #work: Generator<void, T, void> | undefined;
  readonly #progress: BakeProgress3D;
  #result: T | undefined;
  #failure: { readonly error: unknown } | undefined;

  constructor(work: Generator<void, T, void>, progress: BakeProgress3D) {
    this.#work = work;
    this.#progress = progress;
  }
  /** True once the result is there. */
  get done(): boolean {
    return this.#result !== undefined;
  }
  /** True after `cancel()`, or after the work failed. */
  get stopped(): boolean {
    return this.#work === undefined && this.#result === undefined;
  }
  /** From 0 to 1. */
  get progress(): number {
    if (this.done) return 1;
    return this.#progress.total > 0 ? Math.min(this.#progress.done / this.#progress.total, 1) : 0;
  }
  /** What was made, once `done`. */
  get result(): T | undefined {
    return this.#result;
  }
  /**
   * Works until about `milliseconds` have passed by the clock `now`, such as `() => performance.now()`, and returns
   * whether the task is finished. It overruns by one small piece at most.
   */
  step(milliseconds: number, now: () => number): boolean {
    requirePositive3D(milliseconds, 'bake milliseconds');
    if (typeof now !== 'function') throw new World3DError('WORLD3D_INPUT_INVALID', 'bake clock: pass a function');
    const end = now() + milliseconds;
    do this.advance();
    while (!this.done && now() < end);
    return this.done;
  }
  /** Does all the work that is left and returns the result. */
  finish(): T {
    while (!this.done) this.advance();
    return this.#result!;
  }
  /** Stops the work and lets go of what it held. */
  cancel(): void {
    if (this.done) return;
    this.#work?.return(undefined as T);
    this.#work = undefined;
  }
  private advance(): void {
    if (this.#result !== undefined) return;
    if (this.#failure) throw this.#failure.error;
    if (!this.#work) throw new World3DError('WORLD3D_INPUT_INVALID', 'the bake was cancelled: start it again');
    try {
      const next = this.#work.next();
      if (!next.done) return;
      this.#result = next.value;
      this.#work = undefined;
    } catch (error) {
      this.#failure = { error };
      this.#work = undefined;
      throw error;
    }
  }
}
