// Tweens that go as those of Cocos Creator 3.8: one shows its start for a frame, what is left of a frame goes into the next
// step, and the curves have the names and shapes that they have there. The numbers may be those of anything:
//
//   tween(view).to(0.3, { x: 100 }, { easing: 'backOut' }).call(() => this.open()).start(tweens);
//   tween(view).repeatForever(tween(view).by(1.2, { y: 4 }).by(1.2, { y: -4 })).start(tweens);
//
// A tween of a view rests while that is hidden or off the stage, and ends with it.
import { DisplayObject } from '@egret/2d';
import { Group, Groups, safely, type Going } from './frame.ts';

type Curve = 'quad' | 'cubic' | 'quart' | 'quint' | 'sine' | 'expo' | 'circ' | 'elastic' | 'back' | 'bounce';
/** How a tween gathers and loses speed, by the names of `cc.easing`; or a function of the share of time that has passed. */
export type Easing =
  | ('linear' | 'smooth' | 'fade' | 'constant' | `${Curve}${'In' | 'Out' | 'InOut' | 'OutIn'}`)
  | ((share: number) => number);
type Shape = (t: number) => number;
const back =
    (by: number): Shape =>
    t =>
      t * t * ((by + 1) * t - by),
  bounce: Shape = t => {
    const u = (1 - t) * 2.75,
      [middle, floor] = u < 1 ? [0, 0] : u < 2 ? [1.5, 0.75] : u < 2.5 ? [2.25, 0.9375] : [2.625, 0.984375];
    return 1 - ((u - middle!) ** 2 + floor!);
  },
  STARTS: Readonly<Record<Curve, Shape>> = {
    quad: t => t ** 2,
    cubic: t => t ** 3,
    quart: t => t ** 4,
    quint: t => t ** 5,
    sine: t => 1 - Math.cos((t * Math.PI) / 2),
    expo: t => (t === 0 ? 0 : 1024 ** (t - 1)),
    circ: t => 1 - Math.sqrt(1 - t * t),
    elastic: t => (t === 0 || t === 1 ? t : -(1024 ** (t - 1)) * Math.sin((t - 1.1) * 5 * Math.PI)),
    back: back(1.70158),
    bounce
  },
  WHOLE: Readonly<Record<string, Shape>> = {
    linear: t => t,
    smooth: t => t * t * (3 - 2 * t),
    fade: t => t ** 3 * (t * (6 * t - 15) + 10),
    constant: () => 0
  };
/** The curve of such a name. */
export function easeOf(easing: Easing): Shape {
  if (typeof easing === 'function') return easing;
  const [, name, kind] = /^(.+?)(InOut|OutIn|In|Out)$/.exec(easing) ?? [];
  if (name === undefined) return WHOLE[easing]!;
  const start = name === 'back' && kind === 'InOut' ? back(1.70158 * 1.525) : STARTS[name as Curve],
    end: Shape = t => 1 - start(1 - t);
  if (kind === 'In') return start;
  if (kind === 'Out') return end;
  const [first, second] = kind === 'InOut' ? [start, end] : [end, start];
  return t => (t < 0.5 ? first(2 * t) / 2 : second(2 * t - 1) / 2 + 0.5);
}

/** A step of a tween that goes on, or some of them as one. */
interface Act {
  /** 0 for what happens at once. */
  readonly seconds: number;
  /** Takes the numbers of the moment as its start. */
  begin(): void;
  /** Hears which share of its time has passed. */
  at(share: number): void;
  /** What is gone through again and again, if this goes on for ever. */
  readonly lap?: Act;
}
/** What takes no time takes this, and so ends in its second frame. */
const LEAST = 1.192092896e-7,
  wait = (seconds: number): Act => ({ seconds, begin() {}, at() {} }),
  atOnce = (run: () => void): Act => ({ ...wait(0), at: run }),
  backwards = (act: Act): Act => ({ ...act, at: share => act.at(1 - share) });

/** One after the other. */
function pair(first: Act, second: Act): Act {
  const seconds = first.seconds + second.seconds || LEAST,
    split = first.seconds / seconds;
  let last: Act | undefined;
  return {
    seconds,
    begin() {
      last = undefined;
    },
    at(share) {
      const now = share < split ? first : second;
      // The first one always comes to its end, even if no frame has seen it.
      if (now === second && last !== second) {
        if (last === undefined) first.begin();
        first.at(1);
      }
      if (now !== last) now.begin();
      else if (now.seconds === 0) return;
      now.at(now === first ? share / split : split === 1 ? 1 : (share - split) / (1 - split));
      last = now;
    }
  };
}

/** Both at the same time. */
function both(first: Act, second: Act): Act {
  const seconds = Math.max(first.seconds, second.seconds) || LEAST,
    acts = [first, second].map(act => (act.seconds < seconds ? pair(act, wait(seconds - act.seconds)) : act));
  let isOver = false;
  return {
    seconds,
    begin: () => acts.forEach(act => act.begin()),
    at(share) {
      // As in the original, it still counts as over when it begins again, and so misses its first frame.
      if (!isOver) for (const act of acts) act.at(share);
      isOver = share === 1;
    }
  };
}

/** Some acts as one, joined two by two with `pair` or `both`. As in the original, a single one is joined with nothing. */
const join = (two: typeof pair, [first = wait(0), ...rest]: readonly Act[]): Act =>
  (rest.length > 0 ? rest : [wait(0)]).reduce(two, first);

/** So many times, each from where the last one has ended. */
function repeated(act: Act, count: number): Act {
  const seconds = act.seconds * count || LEAST,
    lap = act.seconds / seconds,
    // As in the original, what happens at once happens once less.
    times = act.seconds === 0 ? count - 1 : count;
  let done = 0,
    next = lap;
  return {
    seconds,
    begin() {
      done = 0;
      next = lap;
      act.begin();
    },
    at(share) {
      if (share < next) return act.at((share * times) % 1);
      let end = next;
      while (share > end && done < times) {
        act.at(1);
        done++;
        act.begin();
        end += lap;
        next = Math.min(end, 1);
      }
      if (share >= 1 && done < times) {
        act.at(1);
        done++;
      }
      // As in the original, this is a share of the whole and not of one time: a jerk in the first frame of each.
      if (act.seconds > 0 && done < times) act.at(share - (end - lap));
    }
  };
}

/** Numbers of a thing, and those of an object in it: `{ x: 100, at: { y: 5 } }`. */
export type Goal<Target> = {
  readonly [Name in keyof Target]?: number | { readonly [Inner in keyof Target[Name]]?: number };
};
/** How a step goes, and what hears of it. */
export interface StepOptions {
  readonly easing?: Easing;
  readonly onStart?: () => void;
  /** Hears in every frame which share of the time has passed, not of the way. */
  readonly onUpdate?: (share: number) => void;
  readonly onComplete?: () => void;
}
/** What a tween belongs to. */
export interface TweenOptions {
  /** The view that the tween ends with, if it does not move that itself but something of it, such as its colour. */
  readonly owner?: DisplayObject;
  /**
   * The component of the view that the original tweens and not the node, by any name, such as `'UIOpacity'`. Such a tween
   * goes on while the view is hidden, and `tweens.stop(view)` leaves it alone: `tweens.stop(view, 'UIOpacity')` stops it.
   */
  readonly part?: string;
}
/** A tween that is stopped by its own call changes no more numbers in this frame, but still calls what is due in it. */
interface State {
  isStopped: boolean;
}
/** Makes a step, anew for each time that the tween is started. */
type Plan = (state: State) => Act;
const made = (plans: readonly Plan[], state: State): Act[] => plans.map(plan => plan(state));

const numbersOf = (target: object, goal: object): { holder: Record<string, number>; name: string; value: number }[] =>
  Object.entries(goal).flatMap(([name, value]) => {
    const holder = target as Record<string, any>;
    return typeof value === 'number' ? { holder, name, value } : numbersOf(holder[name], value);
  });

/** Numbers that go to those of a goal, or by so much. */
function change(target: object, seconds: number, goal: object, isBy: boolean, options: StepOptions, state: State): Act {
  const { easing = 'linear', onStart, onUpdate, onComplete } = options,
    ease = easeOf(easing);
  let numbers: { holder: Record<string, number>; name: string; from: number; to: number }[] = [];
  return {
    seconds: seconds || LEAST,
    begin() {
      numbers = numbersOf(target, goal).map(({ holder, name, value }) => {
        const from = holder[name]!;
        return { holder, name, from, to: isBy ? from + value : value };
      });
      if (onStart !== undefined) safely(onStart);
    },
    at(share) {
      if (state.isStopped) return;
      const eased = ease(share);
      for (const { holder, name, from, to } of numbers) holder[name] = from + (to - from) * eased;
      if (onUpdate !== undefined) safely(() => onUpdate(share));
      if (share === 1 && onComplete !== undefined) safely(onComplete);
    }
  };
}
const isGone = (thing: object | undefined): boolean =>
  (thing as Partial<DisplayObject> | undefined)?.isDisposed === true;

/** Some steps, one after another. They are only told here: `start` lets them go. */
export class Tween<Target extends object> {
  paused = false;
  readonly #target: Target;
  readonly #options: TweenOptions;
  #plans: Plan[] = [];
  #scale = 1;
  #end: (() => void) | undefined;

  constructor(target: Target, options: TweenOptions) {
    this.#target = target;
    this.#options = options;
  }

  /** Moves numbers to others, from where they are when their turn comes. */
  to(seconds: number, goal: Goal<Target>, options: StepOptions = {}): this {
    return this.#add(state => change(this.#target, seconds, goal, false, options, state));
  }
  /** Moves numbers by so much. */
  by(seconds: number, goal: Goal<Target>, options: StepOptions = {}): this {
    return this.#add(state => change(this.#target, seconds, goal, true, options, state));
  }
  /** Sets values of any kind at once. */
  set(values: Partial<Target>): this {
    return this.#add(state => atOnce(() => void (state.isStopped || Object.assign(this.#target, values))));
  }
  delay(seconds: number): this {
    return this.#add(() => wait(seconds || LEAST));
  }
  call(run: () => void): this {
    return this.#add(() => atOnce(() => safely(run)));
  }
  /** Goes through other tweens, one after another. */
  sequence(...tweens: Tween<object>[]): this {
    return this.#take(tweens, pair);
  }
  /** Goes through other tweens at the same time. The next step waits for the longest. */
  parallel(...tweens: Tween<object>[]): this {
    return this.#take(tweens, both);
  }
  /** Makes one of all steps so far, which `repeat` and `reverseTime` then take as the last. */
  union(): this {
    this.#plans = [this.#whole()];
    return this;
  }
  /** Goes through another tween, or the last step, so many times. */
  repeat(times: number, tween?: Tween<object>): this {
    return times === Infinity ? this.repeatForever(tween) : this.#turn(tween, act => repeated(act, times));
  }
  /** Goes through another tween, or the last step, for ever. */
  repeatForever(tween?: Tween<object>): this {
    return this.#turn(tween, act => {
      const lap = pair(act, wait(0));
      return { ...repeated(lap, Number.MAX_SAFE_INTEGER), lap };
    });
  }
  /** Goes through another tween, or the last step, from its end to its start. */
  reverseTime(tween?: Tween<object>): this {
    return this.#turn(tween, backwards);
  }
  /** Goes so many times as fast. It may change on the way. Of one within another, only `sequence` and `parallel` mind it. */
  timeScale(scale: number): this {
    this.#scale = scale;
    return this;
  }

  /** Lets it go, from its first step and from where the numbers are now, also when it was started before. */
  start(tweens: Tweens): this {
    this.stop();
    this.paused = false;
    const state = { isStopped: false },
      acts = made(this.#plans, state),
      // Nothing comes after what goes on for ever.
      lap = acts[0]?.lap,
      act = lap ?? join(pair, acts);
    let passed = -1;
    const run: Going = {
        step: seconds => {
          if (this.#isGone) return false;
          if (this.paused || this.#scale === 0) return true;
          // The first frame shows the start.
          passed = passed < 0 ? 0 : passed + seconds * this.#scale;
          act.at(Math.min(1, passed / act.seconds));
          if (passed < act.seconds) return true;
          if (lap === undefined) return false;
          // The next time begins in the same frame. What is left of that is lost, as in the original.
          passed = 0;
          act.begin();
          act.at(0);
          return true;
        }
      },
      group = tweens.add(run, this.#target, this.#options.part);
    act.begin();
    this.#end = () => {
      state.isStopped = true;
      group.remove(run);
    };
    return this;
  }
  /** Stops it where it is. */
  stop(): void {
    this.#end?.();
  }

  get #isGone(): boolean {
    return isGone(this.#target) || isGone(this.#options.owner);
  }
  /** Adds a step. It does nothing more once its thing is gone. */
  #add(plan: Plan): this {
    this.#plans.push(state => {
      const act = plan(state);
      return { ...act, at: share => void (this.#isGone || act.at(share)) };
    });
    return this;
  }
  #whole(): Plan {
    const plans = [...this.#plans];
    return state => join(pair, made(plans, state));
  }
  #take(tweens: readonly Tween<object>[], two: typeof pair): this {
    const plans = tweens.map(tween => {
      const plan = tween.#whole(),
        scale = tween.#scale;
      return (state: State): Act => {
        const act = plan(state);
        return { ...act, seconds: act.seconds / scale };
      };
    });
    // As in the original, a tween that stops itself is heard of in here with the next frame only.
    return this.#add(() => join(two, made(plans, { isStopped: false })));
  }
  #turn(tween: Tween<object> | undefined, make: (act: Act) => Act): this {
    const plan = tween === undefined ? this.#plans.pop() : tween.#whole();
    return plan === undefined ? this : this.#add(state => make(plan(state)));
  }
}
/** A tween of the numbers of a thing. */
export const tween = <Target extends object>(target: Target, options: TweenOptions = {}): Tween<Target> =>
  new Tween(target, options);

/** The tweens of one thing, or of one part of it. */
class Moves extends Group<Going> {
  readonly target: object;
  readonly part: string | undefined;

  constructor(target: object, part: string | undefined) {
    const view = part === undefined && target instanceof DisplayObject ? target : undefined;
    // As in the original, what begins waits for a view that is hidden itself, and not for one in something hidden.
    super(view, view !== undefined && !view.visible);
    this.target = target;
    this.part = part;
  }
}
/** All tweens that go on. */
export class Tweens {
  readonly #groups = new Groups<Moves>();

  /** Stops the tweens of a thing, or of a part of it, where they are. */
  stop(target: object, part?: string): void {
    const group = this.#find(target, part);
    if (group !== undefined) this.#groups.clear(group);
  }
  stopAll(): void {
    for (const group of [...this.#groups.list]) this.#groups.clear(group);
  }
  /** `start` of a tween does this. */
  add(run: Going, target: object, part: string | undefined): Moves {
    let group = this.#find(target, part);
    if (group === undefined) this.#groups.list.push((group = new Moves(target, part)));
    group.ones.push(run);
    return group;
  }
  /** `Frame` does this. */
  step(seconds: number): void {
    this.#groups.step(seconds);
  }
  #find(target: object, part: string | undefined): Moves | undefined {
    return this.#groups.list.find(group => group.target === target && group.part === part);
  }
}

/** The parts of a colour, which can be tweened: `const color = channels(0xffcc00)`. */
export const channels = (color: number): { r: number; g: number; b: number } => ({
  r: color >> 16,
  g: (color >> 8) & 255,
  b: color & 255
});
/** The colour of such parts, each rounded, as the original does in every frame. */
export const colorOf = ({ r, g, b }: { r: number; g: number; b: number }): number =>
  [r, g, b].reduce((color, part) => color * 256 + Math.min(255, Math.max(0, Math.round(part))), 0);
