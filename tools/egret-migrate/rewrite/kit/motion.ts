// Motion in time: numbers moved in steps, timers, and pictures shown one after another. All of it counts whole
// milliseconds from frame to frame, as Egret 5 does, so that the same frame shows the same values.
import { Bitmap, Sprite, type DisplayObject, type PlayGame, type SkinUi } from '@egret/2d';
import { look, type Art, type Look } from './picture.ts';

type Run = (milliseconds: number) => void;
/** When something is: in which frame, and after how many of the pictures that the screen shows in the time of one. */
export interface Moment {
  readonly frame: number;
  readonly step: number;
}
/** How a game goes on, for what it moves by itself in `update`: the figures of `actor.ts`. */
export interface Pace {
  readonly now: () => Moment;
  /**
   * Goes through the steps of this frame, and tells what passes in each: seconds of whole milliseconds. `seconds` are those
   * since the last frame, which a game may have made more or fewer. While the player is away there is no step.
   */
  readonly steps: (seconds: number, go: (seconds: number, step?: Moment) => void) => void;
}
interface Clock {
  /** What each move changes and belongs to; the newest is run first, so that of two on one thing the older has the last word. */
  readonly moves: Map<Run, readonly unknown[]>;
  readonly others: Set<Run>;
  /** The time in whole milliseconds: that of the frame while one is made, and that of the page between two frames. */
  readonly now: () => number;
  /** Lets something count from now on, and not from the last frame. */
  readonly begin: (run: Run) => Run;
  readonly hold: (away: boolean) => void;
  /** `game.restart` sets the time back, and calls everything off. */
  readonly renew: () => void;
  readonly pace: Pace;
}

/**
 * Throws an error where nothing catches it: the page shows it, its `error` listeners hear of it, and the game goes on,
 * as Egret 5 goes on with the next frame.
 */
export function throwLater(error: unknown): void {
  setTimeout(() => {
    throw error;
  });
}
/** Calls what the game gave. An error in it ends the call alone, and neither the motion nor the game. */
function safely(call: () => void): void {
  try {
    call();
  } catch (error) {
    throwLater(error);
  }
}

const clocks = new WeakMap<PlayGame, Clock>(),
  /** Whole milliseconds end where those of `Date.now()` do, by which Egret 5 counts. */
  whole = (milliseconds: number): number => Math.floor(milliseconds + (performance.timeOrigin % 1 || 0) + 0.001);
function clockOf(game: PlayGame): Clock {
  const known = clocks.get(game);
  if (known !== undefined) {
    known.renew();
    return known;
  }
  const moves: Clock['moves'] = new Map(),
    others: Clock['others'] = new Set(),
    /** How much of the frame was over when something began in the middle of it. */
    missed = new WeakMap<Run, number>(),
    played = (): number => game.engine.clock.elapsedSeconds * 1000,
    /** How many pictures the screen shows for one of the game. */
    pictures = (): number => Math.max(1, Math.round(60 / (game.frameRate ?? 60))),
    /** The seconds that pass in each step of this frame. */
    passes: number[] = [];
  let { time } = game,
    // By the clock of the page: the time of the last step, when its frame was made, and what it is ahead of the engine.
    at = performance.now(),
    seen = at,
    ahead = at - played(),
    // By the clock of the engine: when the last frame was, and how long this one is.
    last = played(),
    lasts = 0,
    // In whole milliseconds: the time of the last step, and the latest that the game has heard of.
    sum = whole(at),
    told = sum,
    isNew = true,
    isHeld = false,
    isFrame = false,
    // Whether all steps of this frame are known, and it is not over.
    isKnown = false,
    frame = 0,
    // The last step of a frame has the number of its pictures, also when a stall leaves the others out.
    step = 0,
    // What the clock went by before the player left.
    kept: [number, boolean] = [ahead, isNew];
  const pace: Pace = {
    now() {
      if (isFrame) return { frame, step };
      // Between two frames, the pictures count that the screen has shown since the last one.
      const shown = Math.floor(((performance.now() - seen) * 60) / 1000 + 0.1);
      return { frame: frame + 1, step: Math.min(shown, pictures() - 1) };
    },
    steps(seconds, go) {
      if (!isKnown || lasts <= 0) return go(seconds);
      passes.forEach((passed, i) => {
        step = pictures() - passes.length + i + 1;
        go((passed * seconds * 1000) / lasts, { frame, step });
      });
    }
  };
  const clock: Clock = {
    ...{ moves, others, pace },
    now() {
      // While the game stands still no more than a frame goes by.
      const since = isFrame ? 0 : Math.min(performance.now() - seen, 1000 / (game.frameRate ?? 60));
      return (told = Math.max(told, sum + whole(at + since) - whole(at)));
    },
    begin(run) {
      missed.set(run, clock.now() - sum);
      return run;
    },
    hold(away) {
      if (away && !isHeld) kept = [ahead, isNew];
      isHeld = away;
      // The next frame goes by the clock of the page, so it makes up for all that the engine leaves out. A game that is
      // paused stands still, and goes on from there.
      if (!away && game.paused) [ahead, isNew] = kept;
      else if (away) [ahead, isNew] = [Infinity, true];
    },
    renew() {
      if (game.time < time) [moves, others].forEach(runs => runs.clear());
      ({ time } = game);
    }
  };
  function goOn(to: number): void {
    clock.renew();
    if (isHeld) return;
    const passed = whole(to) - whole(at),
      go = (run: Run): void => {
        const before = Math.min(missed.get(run) ?? 0, passed);
        if (before > 0) missed.set(run, missed.get(run)! - before);
        if (before === 0 || before < passed) safely(() => run(passed - before));
      };
    at = to;
    // As Egret 5 takes one time in seconds from the other, with the same traces of rounding.
    passes.push((sum + passed) * 0.001 - sum * 0.001);
    sum += passed;
    // What is begun in here is moved from the next step on, and what is stopped in here moves no more.
    const rest = [...others];
    for (const run of [...moves.keys()].reverse()) if (moves.has(run)) go(run);
    for (const run of rest) if (others.has(run)) go(run);
  }
  clocks.set(game, clock);
  game.engine.clock.onTick(game.scope, () => {
    clock.renew();
    [lasts, last] = [played() - last, played()];
    passes.length = 0;
    frame++;
    void Promise.resolve().then(() => (isFrame = isKnown = false));
    if (isHeld) {
      isKnown = true;
      return;
    }
    seen = performance.now();
    // A clock that was made between two frames has not seen the whole of its first one.
    if (isNew) ahead = Math.min(ahead, seen - played());
    [isNew, isFrame] = [false, true];
    // Egret 5 moves things with every picture of the screen, also in a game that shows only 30 a second. So one frame of
    // such a game is two steps here, and a timer of 50 milliseconds rings as often as it did. A stall is a single step.
    const from = at,
      length = Math.max(0, played() + ahead - from),
      count = Math.round((length * 60) / 1000),
      steps = count > 1 && count <= pictures() ? count : 1;
    for (let i = 1; i <= steps; i++) {
      step = pictures() - steps + i;
      goOn(from + (length * i) / steps);
    }
    isKnown = true;
  });
  return clock;
}

/**
 * The time in whole milliseconds, as `egret.getTimer()` tells it: in a frame the time of the frame, and when a finger
 * comes between two frames, the time it comes. A rule that adds up the time from frame to frame comes out as in Egret 5
 * only with these: with parts of a millisecond, 700 of them take a frame longer now and then.
 */
export const timer = (game: PlayGame): number => clockOf(game).now();

/**
 * Holds every move, timer and clip while the player is away, and lets them go on when they are back. The next frame then
 * makes up for all of that time at once, as in Egret 5: what was moving stands where it would be by now.
 */
export const holdTime = (game: PlayGame, away: boolean): void => clockOf(game).hold(away);

/**
 * Has an interface move with every picture of the screen, as in Egret 5, and not only with those that a game of 30 frames a
 * second shows. A list reads the speed of a finger as it moves: read half as often, a quick throw goes a third less far.
 */
export function moveWithScreen(ui: SkinUi): void {
  const { game, time } = ui,
    follow = time.follow.bind(time);
  time.follow = step => {
    if (Math.round(60 / (game.frameRate ?? 60)) < 2) return follow(step);
    const begun = performance.now();
    let last = begun,
      // How much of the next frame has passed already, in the pictures before it.
      had = 0,
      isFrame = false,
      isOver = false;
    const go = (seconds: number): void => {
        if (seconds <= 0) return;
        try {
          step(seconds);
        } catch (error) {
          stop();
          ui.onError(error);
        }
      },
      move = follow(seconds => {
        // It may have begun in the middle of its first frame.
        const passed = Math.min(seconds, (performance.now() - begun) / 1000) - had;
        [had, isFrame] = [0, true];
        go(passed);
      }),
      stop = (): void => {
        isOver = true;
        move.stop();
      },
      show = (now: number): void => {
        if (isOver) return;
        requestAnimationFrame(show);
        // This picture showed a frame of the game, or it lies between two of them.
        const passed = isFrame ? 0 : Math.min(0.1, Math.max(0, now - last) / 1000);
        [last, isFrame] = [now, false];
        had += passed;
        go(passed);
      };
    requestAnimationFrame(show);
    return { stop };
  };
}

/** How this game goes on: what moves by the hand of its rules can keep step with its timers. */
export const paceOf = (game: PlayGame): Pace => clockOf(game).pace;

type Curve = 'quad' | 'cubic' | 'quart' | 'quint' | 'sine' | 'circ' | 'back' | 'bounce' | 'elastic';
/**
 * How a move gathers and loses speed, by the names that Egret 5 has in `egret.Ease`; or a function of the share of time
 * that has passed.
 */
export type Ease = 'linear' | `${Curve}${'In' | 'Out' | 'InOut'}` | ((share: number) => number);
const back = (by: number) => (t: number) => t * t * ((by + 1) * t - by),
  elastic = (period: number) => (t: number) =>
    t <= 0 || t >= 1 ? t : -(2 ** (10 * t - 10)) * Math.sin(((t - 1 - period / 4) * 2 * Math.PI) / period),
  bounce = (t: number): number => {
    const u = (1 - t) * 2.75,
      [middle, floor] = u < 1 ? [0, 0] : u < 2 ? [1.5, 0.75] : u < 2.5 ? [2.25, 0.9375] : [2.625, 0.984375];
    return 1 - ((u - middle) ** 2 + floor);
  },
  STARTS: Record<string, (t: number) => number> = {
    quad: t => t ** 2,
    cubic: t => t ** 3,
    quart: t => t ** 4,
    quint: t => t ** 5,
    sine: t => 1 - Math.cos((t * Math.PI) / 2),
    circ: t => 1 - Math.sqrt(1 - t * t),
    back: back(1.7),
    bounce,
    elastic: elastic(0.3)
  };
/** The curve of such a name, for what knows no names or not this one. */
export function easeOf(ease: Ease): (share: number) => number {
  if (typeof ease === 'function') return ease;
  const [, name, kind] = /^(\w+?)(InOut|In|Out)$/.exec(ease) ?? [],
    start = STARTS[name ?? ''];
  if (start === undefined) return t => t;
  if (kind !== 'InOut') return kind === 'In' ? start : t => 1 - start(1 - t);
  const half = name === 'back' ? back(1.7 * 1.525) : name === 'elastic' ? elastic(0.45) : start;
  return t => (t < 0.5 ? half(2 * t) / 2 : 1 - half(2 - 2 * t) / 2);
}

/** Not only what is a number of the thing: of `this` in a class, TypeScript could not say which those are. */
type Numbered<Target> = { readonly [Name in keyof Target]?: number };
/** One step of a move: numbers brought somewhere, a wait, values set at once, or a function called. */
export type Step<Target> =
  | { readonly to: Numbered<Target>; readonly seconds: number; readonly ease?: Ease }
  | { readonly wait: number }
  | { readonly set: Partial<Target> }
  | { readonly call: () => void };
/**
 * What a move or a timer belongs to: it ends when that is removed from the game. Without it, a scene that closes has to
 * stop what still changes it, because writing to a removed node ends the game.
 */
interface Owned {
  readonly owner?: DisplayObject;
}
/** How a move goes on, and what hears of it. */
export interface MoveOptions extends Owned {
  /** Begins again at the end, for ever, from the values of the first time. */
  readonly loop?: boolean;
  /** Stops what else moves the same thing. What only belongs to it goes on. */
  readonly replace?: boolean;
  /** Hears of every frame in which it moved, for what is no number of the thing itself. */
  readonly onChange?: () => void;
}
/** A move that was begun, to hold or to stop. */
export interface Move {
  /** False once it has ended or was stopped. */
  readonly moving: boolean;
  paused: boolean;
  /** Stops it where it is. When one of its own calls does so, the numbers still finish the frame. */
  stop(): void;
}
/**
 * Moves numbers of a thing through steps, one after another: `move(game, node, [{ to: { x: 100 }, seconds: 0.3, ease:
 * 'backOut' }, { call: done }])`. It ends when its thing is removed; one that moves a plain object needs an `owner`.
 * A class that also has `set` change itself says its own name: `move<Lamp>(game, this, …)`.
 */
export function move<Target extends object>(
  game: PlayGame,
  target: Target,
  steps: readonly Step<Target>[],
  options: MoveOptions = {}
): Move {
  type Numbers = Record<string, number>;
  const { loop = false, replace = false, owner, onChange } = options,
    { moves, begin } = clockOf(game);
  if (replace) for (const [run, [moved]] of moves) if (moved === target) moves.delete(run);
  const told = steps.map(step => ('to' in step ? step.to : 'set' in step ? step.set : {})) as Numbers[],
    names = [...new Set(told.flatMap(Object.keys))].filter(name => typeof (target as Numbers)[name] === 'number'),
    // Each part of the time, with every number before and after it. A call and a set take no time.
    parts: { start: number; length: number; from: Numbers; to: Numbers; ease: (share: number) => number; act?: () => void }[] = [];
  let stand = Object.fromEntries(names.map(name => [name, (target as Numbers)[name]!])),
    lap = 0;
  steps.forEach((step, i) => {
    const from = 'set' in step ? { ...stand, ...told[i] } : stand,
      length = Math.round(('to' in step ? step.seconds : 'wait' in step ? step.wait : 0) * 1000),
      act = 'call' in step ? step.call : 'set' in step ? () => void Object.assign(target, step.set) : undefined;
    stand = 'to' in step ? { ...stand, ...told[i] } : from;
    parts.push({ start: lap, length, from, to: stand, ease: easeOf(('to' in step && step.ease) || 'linear'), ...(act && { act }) });
    lap += length;
  });
  let total = 0,
    last = -1,
    paused = false;
  const gone = (): boolean => {
      const ended = [target, owner].some(thing => (thing as { readonly isDisposed?: boolean } | undefined)?.isDisposed);
      if (ended) moves.delete(run);
      return ended;
    },
    run: Run = passed => {
      if (gone() || paused) return;
      total += passed;
      let at = loop && lap > 0 ? total % lap : Math.min(total, lap),
        told = true;
      // A lap always shows its end; what is left of the frame counts for the next.
      if (loop && ((at === 0 && total > 0) || (at < last && last < lap))) at = lap;
      if (loop && last === lap) last = -1;
      const before = last,
        ended = !loop && at === lap,
        tell = (): void => {
          if (onChange !== undefined && !told && (ended || moves.has(run))) safely(onChange);
          told = true;
        };
      if (ended) moves.delete(run);
      last = at;
      // The steps are gone through one by one, so that what is called finds the numbers of its own moment.
      for (const { start, length, from, to, ease, act } of parts) {
        if (start > at || (length > 0 ? start === at || start + length <= before : start <= before)) continue;
        if (act !== undefined) {
          tell();
          // What it tells may remove the thing as well.
          if (gone()) return;
          safely(act);
          if (gone()) return;
          continue;
        }
        const share = length > 0 ? Math.min(1, (at - start) / length) : 1,
          eased = ease(share);
        for (const name of names) (target as Numbers)[name] = share === 1 ? to[name]! : from[name]! + (to[name]! - from[name]!) * eased;
        told = false;
      }
      tell();
    };
  moves.set(begin(run), [target, owner]);
  return {
    get moving() {
      return moves.has(run);
    },
    get paused() {
      return paused;
    },
    set paused(value) {
      paused = value;
    },
    stop: () => void moves.delete(run)
  };
}
/** Stops what moves a thing or belongs to it, or all moves when none is given. The numbers stay where they are. */
export function stopMoves(game: PlayGame, target?: object): void {
  const { moves } = clockOf(game);
  for (const [run, things] of moves) if (target === undefined || things.includes(target)) moves.delete(run);
}

/** How often a timer calls, and what. */
export interface RepeatOptions extends Owned {
  readonly seconds: number;
  /** For ever unless given, or when it is 0, as for the Timer of Egret 5. */
  readonly times?: number;
  readonly call: (count: number) => void;
}
/**
 * Calls again and again, once a picture of the screen at most and never sooner than `seconds` after the last call, as
 * the Timer of Egret 5: 0.036 comes to 0.05, at 60 pictures a second. Call what it returns to stop.
 */
export function repeat(game: PlayGame, { seconds, times = 0, owner, call }: RepeatOptions): () => void {
  const { others, begin } = clockOf(game),
    interval = Math.round(seconds * 1000);
  let since = 0,
    count = 0;
  const run: Run = passed => {
    if (owner?.isDisposed) return void others.delete(run);
    since += passed;
    if (since < interval) return;
    since = 0;
    count++;
    if (times > 0 && count >= times) others.delete(run);
    safely(() => call(count));
  };
  others.add(begin(run));
  return () => void others.delete(run);
}

/** The frame lists of Egret 5: clips by name, and where each picture lies on the sheet. */
export interface ClipFile {
  readonly mc: Readonly<Record<string, ClipFrames>>;
  readonly res: Readonly<Record<string, { readonly x: number; readonly y: number; readonly w: number; readonly h: number }>>;
}
interface ClipFrames {
  readonly frameRate?: number;
  /** Stretches of frames, from 1. */
  readonly labels?: readonly { readonly name: string; readonly frame: number; readonly end?: number }[];
  /** Marks on frames, from 1. */
  readonly events?: readonly { readonly name: string; readonly frame: number }[];
  readonly frames: readonly { readonly res?: string; readonly x?: number; readonly y?: number; readonly duration?: number }[];
}
/** Which clip is shown, where, and what hears of it. */
export interface ClipOptions extends Look {
  readonly file: ClipFile;
  /** Which clip of the file. */
  readonly name: string;
  /** The sheet. */
  readonly art: Art;
  readonly x?: number;
  readonly y?: number;
  /** `game.ui` unless given. */
  readonly layer?: Sprite;
  /** Hears the marks of frames, even of those passed over. */
  readonly onLabel?: (label: string) => void;
  readonly onLap?: () => void;
  readonly onEnd?: () => void;
}
/** A clip on the stage, to play and to stop. */
export interface Clip {
  /** Move, scale and tint this. Its corner is the origin of the clip. */
  readonly view: Sprite;
  /** The frame that is shown, from 1. */
  readonly frame: number;
  readonly frames: number;
  /** Frames a second. */
  rate: number;
  /**
   * Plays from a frame, a label or where it is: `times` times, or for ever when that is -1. Without `times` it plays as
   * often as the last call left it to, and once when nothing is left, as in Egret 5. A label is played to its own end.
   */
  play(from?: number | string, times?: number): void;
  /** Stands still at a frame, a label or where it is. */
  stop(at?: number | string): void;
}
/** Puts a clip of a sheet on the stage, still at its first frame. */
export function clip(game: PlayGame, given: ClipOptions): Clip {
  const { file, name, art, x = 0, y = 0, layer = game.ui, onLabel, onLap, onEnd, ...looks } = given,
    { frameRate = 24, labels = [], events = [], frames } = file.mc[name]!,
    list = frames.flatMap(frame => Array.from({ length: frame.duration ?? 1 }, () => frame)),
    { others, begin } = clockOf(game),
    view = layer.addChild(new Sprite()),
    picture = new Bitmap(art),
    // Where the sheet lies on its page, if it shares one.
    sheet = art.value.sourceRect;
  let rate = frameRate,
    at = 0,
    first = 0,
    end = list.length - 1,
    left = 0,
    passed = 0;
  const show = (index: number): void => {
      at = index;
      if (view.isDisposed) return;
      const { res = '', x: dx = 0, y: dy = 0 } = list[at]!,
        rect = file.res[res];
      picture.visible = rect !== undefined;
      if (rect !== undefined) picture.sourceRect = { x: sheet.x + rect.x, y: sheet.y + rect.y, width: rect.w, height: rect.h };
      picture.x = dx;
      picture.y = dy;
      if (onLabel !== undefined) for (const event of events) if (event.frame === at + 1) safely(() => onLabel(event.name));
    },
    run: Run = milliseconds => {
      if (view.isDisposed) others.delete(run);
      if (!others.has(run)) return;
      const interval = 1000 / rate;
      let laps = 0;
      passed += milliseconds;
      let count = Math.floor(passed / interval);
      passed %= interval;
      while (count-- > 0 && others.has(run)) {
        if (at < end) show(at + 1);
        else if (left > 0 && --left === 0) {
          others.delete(run);
          if (onEnd !== undefined) safely(onEnd);
          return;
        } else {
          laps++;
          show(first);
        }
      }
      while (onLap !== undefined && laps-- > 0) safely(onLap);
    },
    // A label is a stretch of its own; a number only says where to begin.
    go = (to: number | string | undefined): void => {
      passed = 0;
      if (to === undefined) return;
      const label = typeof to === 'string' ? labels.find(one => one.name === to) : undefined;
      if (typeof to === 'string' && label === undefined) throw new Error(`The clip ${name} has no label ${to}.`);
      first = (label?.frame ?? 1) - 1;
      end = (label?.end ?? list.length) - 1;
      show(label === undefined ? Math.max(1, Math.min(list.length, to as number)) - 1 : first);
    };
  view.x = x;
  view.y = y;
  picture.sharedMaterial = look(looks);
  view.addChild(picture);
  go(1);
  return {
    view,
    frames: list.length,
    get frame() {
      return at + 1;
    },
    get rate() {
      return rate;
    },
    set rate(value) {
      rate = value;
    },
    play(from, times = 0) {
      left = times || left || 1;
      if (!others.has(run)) others.add(begin(run));
      go(from);
    },
    stop(to) {
      others.delete(run);
      go(to);
    }
  };
}
