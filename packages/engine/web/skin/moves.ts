// SPDX-License-Identifier: Apache-2.0
// What moves by itself: bars, windows, notes, what was thrown. All of it goes by the time of whoever looks at the screen: a
// menu moves while the game behind it is paused, and at its own pace while the game is slowed down.
import type { PlayGame } from '../play/BrowserPlay.js';
import { animate } from '@egret/engine';
import type { Engine, Motion, MotionEasing, Scope, TweenOptions } from '@egret/engine';
import type { SkinPart } from './part.js';

/** Something that moves by itself, and can be stopped where it is. */
export interface Move {
  /** Leaves it where it is. */
  stop(): void;
}
/** The longest step in seconds: what moved while the page was hidden goes on from where it was. */
const LONGEST = 0.1;

/** The time that an interface goes by. */
export class Time {
  readonly #game: PlayGame;
  readonly #onError: (error: unknown) => void;
  readonly #steps = new Set<(seconds: number) => void>();
  #ticks: { dispose(): void } | undefined;
  constructor(game: PlayGame, onError: (error: unknown) => void) {
    this.#game = game;
    this.#onError = onError;
  }
  /** Calls back in every frame, with the seconds since the last one, until it is stopped or throws. */
  follow(step: (seconds: number) => void): Move {
    this.#steps.add(step);
    this.#ticks ??= this.begin();
    return { stop: () => this.leave(step) };
  }
  private leave(step: (seconds: number) => void): void {
    this.#steps.delete(step);
    if (this.#steps.size > 0) return;
    this.#ticks?.dispose();
    this.#ticks = undefined;
  }
  /** Moves the numbers of something step after step, as `animate` of the engine does. */
  animate<Target extends object>(target: Target): Motion<Target> {
    // It asks the engine for nothing but tweens. What a step took too long by counts for the next one, so that many steps,
    // and many rounds of them, take the time that was asked for.
    const over = { seconds: 0 },
      engine = { createTween: (_: Scope, options: TweenOptions) => this.tween(options, over) } as unknown as Engine;
    return animate(engine, this.#game.scope, target);
  }
  private tween(
    { durationSeconds, onUpdate, onComplete }: TweenOptions,
    over: { seconds: number }
  ): {
    start(): void;
    pause(): void;
    resume(): void;
    dispose(): void;
  } {
    let gone = over.seconds,
      move: Move | undefined;
    over.seconds = 0;
    const go = (): void => {
        move = this.follow(seconds => {
          gone += seconds;
          const isOver = gone >= durationSeconds;
          if (isOver) {
            move?.stop();
            over.seconds = gone - durationSeconds;
          }
          onUpdate(isOver ? 1 : gone / durationSeconds);
          if (isOver) onComplete?.();
        });
      },
      hold = (): void => move?.stop();
    return { start: go, pause: hold, resume: go, dispose: hold };
  }
  private step(seconds: number): void {
    // What begins in this frame moves from the next one on.
    for (const step of [...this.#steps]) {
      if (!this.#steps.has(step)) continue;
      try {
        step(Math.min(LONGEST, seconds));
      } catch (error) {
        // It would throw in every frame, and stop the clock of the game.
        this.leave(step);
        this.#onError(error);
      }
    }
  }
  private begin(): { dispose(): void } {
    const { engine, scope } = this.#game,
      { clock } = engine,
      ticks = clock.onTick(scope, ({ deltaSeconds }) => {
        // The scale is 0 if this very frame has stopped the game.
        this.step(deltaSeconds / (this.#game.timeScale || 1));
        return undefined;
      });
    // The clock of the engine stands still while the game is paused or held by a hit. The frames of the page go on; in a
    // host that has no page, menus wait with the game.
    if (typeof requestAnimationFrame !== 'function') return ticks;
    let tick = -1,
      taken: number | undefined,
      last = 0;
    const frame = (now: number): void => {
      if (ticks.isDisposed) return;
      // A frame that `frameRate` leaves out is no standing still: its time is in the next step of the game. The loop of
      // a native host leaves none out, and has no count of its steps.
      const { loop } = this.#game.browser,
        steps = loop.frameRate !== undefined && loop.state === 'running' ? loop.snapshot?.().steps : undefined;
      if (steps === undefined || steps !== taken) {
        if (clock.tickId === tick) this.step((now - last) / 1000);
        tick = clock.tickId;
        taken = steps;
        last = now;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    return ticks;
  }
}

/** Shows every share of a way, from 0 to 1, over some seconds, and tells when it has arrived. It ends with its part. */
export function run(
  part: SkinPart,
  seconds: number,
  easing: MotionEasing,
  show: (share: number) => void,
  arrived?: () => void
): Move {
  const way = {
      get isDisposed() {
        return part.isDisposed;
      },
      get share() {
        return 0;
      },
      set share(share: number) {
        show(share);
      }
    },
    motion = part.shared.time.animate(way).to({ share: 1 }, seconds, easing);
  if (arrived !== undefined) motion.onFinish(arrived);
  return motion.start();
}
/** Calls something back after some seconds, unless it is stopped or its part is gone by then. */
export const wait = (part: SkinPart, seconds: number, done: () => void): Move =>
  run(part, seconds, 'linear', () => {}, done);
