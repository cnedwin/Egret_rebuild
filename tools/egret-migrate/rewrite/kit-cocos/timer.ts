// Timers that ring in the same frames as those of Cocos Creator 3.8. A class takes its own from those of the game, and they
// rest while its view is hidden:
//
//   const own = timers.of(this.view);
//   own.once(() => this.close(), 0.35);
//   own.every(this.blink, 0.5);
//   own.stop(this.blink);
import type { DisplayObject } from '@egret/2d';
import { Group, Groups, safely, type Going } from './frame.ts';

/** What a timer calls, with the seconds since the last time. */
type Run = (seconds: number) => void;

/** When a timer rings. */
export interface TimerOptions {
  /** How often, or for ever unless given. The `repeat` of the original does not count the first time: its 3 is a 4 here. */
  readonly times?: number;
  /** The seconds before the first time. As many as between two others unless given. */
  readonly delay?: number;
}
/** A timer that was set, to hold or to stop. */
export interface Timer {
  paused: boolean;
  stop(): void;
}
interface Ring extends Timer, Going {
  readonly run: Run;
  seconds: number;
}

export class Timers {
  #groups = new Groups<Group<Ring>>();
  #group = new Group<Ring>();
  #view: DisplayObject | undefined;

  /** The timers of one class. They rest while its view is hidden or off the stage, and end with it. */
  of(view: DisplayObject): Timers {
    const own = new Timers();
    own.#groups = this.#groups;
    own.#view = view;
    return own;
  }

  /**
   * Calls a function whenever so many seconds are over, or in every frame without them. A function has a single timer:
   * for one that has it already only the seconds are changed, as in the original.
   */
  every(run: Run, seconds = 0, { times = Infinity, delay = 0 }: TimerOptions = {}): Timer {
    const known = this.#group.ones.find(ring => ring.run === run);
    if (known !== undefined) {
      known.seconds = seconds;
      return known;
    }
    const groups = this.#groups;
    if (!groups.list.includes(this.#group)) groups.list.push((this.#group = new Group(this.#view)));
    const group = this.#group;
    let left = times,
      wait = delay,
      passed: number | undefined;
    const ring: Ring = {
      run,
      seconds,
      paused: false,
      stop() {
        group.remove(ring);
        groups.drop(group);
      },
      step(since) {
        if (ring.paused) return true;
        // The first frame that it is in does not count.
        if (passed === undefined) {
          passed = 0;
          return true;
        }
        const sum = passed + since;
        passed = sum;
        if (sum < (wait || ring.seconds)) return true;
        // After the delay, what is over counts for the next time. Later on it does not.
        passed = wait && sum - wait;
        wait = 0;
        safely(() => run(sum));
        return --left > 0;
      }
    };
    group.ones.push(ring);
    return ring;
  }
  /** Calls a function once, after so many seconds, or in the next frame without them. */
  once(run: Run, seconds = 0): Timer {
    return this.every(run, 0, { times: 1, delay: seconds });
  }

  /** Stops the timer of a function. */
  stop(run: Run): void {
    this.#group.ones.find(ring => ring.run === run)?.stop();
  }
  /** Stops all timers of this class. */
  stopAll(): void {
    this.#groups.clear(this.#group);
  }

  /** `Frame` does this. */
  step(seconds: number): void {
    this.#groups.step(seconds);
  }
}
