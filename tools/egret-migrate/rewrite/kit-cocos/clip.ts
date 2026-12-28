// Plays the animation clips of Cocos Creator 3.8 that `src/data/clips/` holds, frame by frame as the original does. The
// game makes one `Clips` for its `Frame`. `''` is the thing that plays a clip, and the others are the parts that it moves,
// by the paths of their nodes in the original:
//
//   playClip(clips, buy, { '': view, 'main/light': view.light }, { onMark: name => this.told(name), onEnd: () => this.close() });
//
// Where a box moves and a picture in it changes, both are named: `{ '': [box, picture] }`.
//
// The first frame shows the start, and at its end a clip stays where it is. A thing plays one clip at a time: the next takes
// the place of the last. A clip rests while the thing that plays it is hidden or off the stage, and ends with it.
//
// Places are those of the original: they count from the `anchor` of the box that holds a part, or from its middle if it has
// none. In a plain sprite they count from 0, so a window that comes in as a whole is a box in `ui.screen()`, and not that
// itself. A part that is moved stands by its `pivot` or its `anchor`, or by its middle with `centerX` and `centerY`. Edges that hold it,
// as `left` and `bottom` do, place it when a clip begins and after another size of its box, but not on the way.
import type { DisplayObject, SkinPart, SkinPlace } from '@egret/2d';
import { isShown, safely } from './frame.ts';
import { channels, colorOf, easeOf, type Easing } from './tween.ts';

/** The two points in the middle of a curve, as shares of the way from one key to the next: across in time, up in value. */
type Points = readonly [x1: number, y1: number, x2: number, y2: number];
/**
 * A value, and how it goes on to the next one: straight unless given, not at all, by a curve with a name, or by one with
 * two points. Between two equal values those say how much is added on the way.
 */
export type Key = readonly [
  frame: number,
  value: number | string | boolean,
  how?: 'hold' | Exclude<Easing, (share: number) => number> | Points
];
/** What a clip can move. A place counts from the point of what holds the part: its `anchor`, or its middle without one. */
export type ClipProperty =
  | ('x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'alpha' | 'visible' | 'tint' | 'picture' | 'text')
  | ('width' | 'height' | 'anchorX' | 'anchorY');
/** What is told on a frame: a name, and what goes with it. */
type Mark = readonly [frame: number, name: string, ...given: unknown[]];
/** How a clip goes on at its end. */
type Mode = 'once' | 'loop' | 'pingPong';
export interface ClipData {
  /** Frames in a second. */
  readonly rate: number;
  readonly frames: number;
  readonly speed?: number;
  /** `'once'` unless given. */
  readonly mode?: Mode;
  /** Whether it goes from its last frame to its first. */
  readonly reverse?: boolean;
  /** Whether its places, turns and scales come between those of other clips that say so, and not after them. */
  readonly blend?: boolean;
  /** By the names of the parts. `anchorX` and `anchorY` are shares of the size, from the top left. */
  readonly tracks: Readonly<Record<string, { readonly [Name in ClipProperty]?: readonly Key[] }>>;
  readonly marks?: readonly Mark[];
}

/** What a part has to be for a clip that moves it. */
type Moved<Track> = DisplayObject &
  (Track extends { readonly width: unknown } | { readonly height: unknown } ? SkinPart : unknown) &
  (Track extends { readonly anchorX: unknown } | { readonly anchorY: unknown } ? SkinPart : unknown);
/** What it has to be for one that changes what it shows. */
type Shown<Track> = DisplayObject &
  (Track extends { readonly text: unknown } ? { text: unknown } : unknown) &
  (Track extends { readonly picture: unknown } ? { picture: unknown } : unknown) &
  (Track extends { readonly tint: unknown } ? { color: number } | { set(look: { tint: number }): void } : unknown);
type PartFor<Track> =
  | (Moved<Track> & Shown<Track>)
  | readonly [box: Moved<Track> | undefined, look: Shown<Track> | undefined];
/** The parts that a clip moves, by their names in it. One that the view does without is `undefined`. */
export type ClipParts<Clip extends ClipData> = {
  readonly '': DisplayObject | readonly [box: DisplayObject, look: DisplayObject | undefined];
} & { readonly [Name in keyof Clip['tracks']]: PartFor<Clip['tracks'][Name]> | undefined };
/** How a clip is played, over what it says itself. */
export interface ClipOptions {
  readonly mode?: Mode;
  readonly reverse?: boolean;
  readonly speed?: number;
  /** How often: once, or for ever if it goes round. There and back are two times. */
  readonly times?: number;
  readonly onMark?: (name: string, ...given: any[]) => void;
  /** Hears when it has come to its end, and not when it was stopped. */
  readonly onEnd?: () => void;
}
/** A clip that plays. */
export interface ClipPlay {
  /** False once it has come to its end, or was stopped. */
  readonly isPlaying: boolean;
  /** It stands still where it is while this is true, and also while what plays it is hidden. */
  paused: boolean;
  /** 1 is as fast as it was made, and less than 0 goes backwards. */
  speed: number;
  /** Seconds of the clip since its start. The next frame shows another time that is set, without the marks on the way. */
  time: number;
  /** Seconds that one round of it takes, as fast as it was made. */
  readonly duration: number;
  /** Ends it where it is. */
  stop(): void;
}

/** A curve from 0 to `end` that two points draw to themselves. */
const curve = (t: number, first: number, second: number, end: number): number =>
  t * (3 * (1 - t) * ((1 - t) * first + t * second) + t * t * end);
/** What a number has become on its way to the next one, of which it has gone a share. */
function between(from: number, to: number, how: Key[2], share: number): number {
  if (how === 'hold') return from;
  if (how === undefined) return from + (to - from) * share;
  if (typeof how === 'string') return from + (to - from) * easeOf(how)(share);
  const [x1, y1, x2, y2] = how,
    way = to - from,
    bend = x1 * x1 - x1 * x2 + x2 * x2 - x1;
  let low = 0,
    high = 1;
  // With points outside of the two keys it may turn back in time and on again. The last part counts, as in the original.
  if ((x1 > 1 || x2 < 0) && bend > 0) {
    const turn = (sign: number): number => (2 * x1 - x2 + sign * Math.sqrt(bend)) / (3 * (x1 - x2) + 1);
    if (curve(turn(1), x1, x2, 1) <= share) low = turn(1);
    else high = turn(-1);
  }
  for (let i = 0; i < 32; i++) {
    const t = (low + high) / 2;
    if (curve(t, x1, x2, 1) < share) low = t;
    else high = t;
  }
  return from + curve(low, y1, y2, way === 0 ? 0 : 1) * (way || 1);
}
/** What a track has come to on a frame, or between two. Colours are numbers here. */
function valueAt(keys: readonly Key[], frame: number, isColor: boolean): Key[1] {
  let i = keys.length - 1;
  while (i > 0 && keys[i]![0] > frame) i--;
  const [at, from, how] = keys[i]!,
    next = keys[i + 1];
  if (next === undefined || at >= frame || typeof from !== 'number') return from;
  const to = next[1] as number,
    share = (frame - at) / (next[0] - at);
  if (!isColor) return between(from, to, how, share);
  const [a, b] = [channels(from), channels(to)];
  return colorOf({
    r: between(a.r, b.r, how, share),
    g: between(a.g, b.g, how, share),
    b: between(a.b, b.b, how, share)
  });
}

/** A key of a colour, as a number. */
const asNumber = ([at, color, how]: Key): Key => [at, Number.parseInt((color as string).slice(1), 16), how];

const isPart = (one: DisplayObject | undefined): one is SkinPart => one !== undefined && 'spot' in one,
  /** Whether it keeps its point by itself when it gets another size, as a `picture` and a `label` with a `pivot` do. */
  hasPivot = (part: SkinPart): part is SkinPart & { pivot: readonly [x: number, y: number] } =>
    'pivot' in part && part.pivot !== undefined,
  points = new WeakMap<SkinPart, { x: number; y: number } | undefined>(),
  /** How far from the point of what holds it clips have put something, and where that was. */
  places = new WeakMap<
    DisplayObject,
    { readonly [Side in 'x' | 'y']?: { readonly far: number; readonly at: number } }
  >(),
  /** By which edges of its box a part stood until a clip moved it, and what share of that it took. */
  rules = new WeakMap<DisplayObject, SkinPlace>();
/**
 * The point of a part, as shares of its size, by which it stands, turns and grows, and from which the places of what is in
 * it count: its `anchor`, or its middle without one. It stays where it is in the part when that gets another size.
 */
function pointOf(part: SkinPart): { x: number; y: number } {
  const known = points.get(part);
  if (known !== undefined) return known;
  const { anchor } = part.spot,
    { width, height } = part.area,
    [x, y] = hasPivot(part)
      ? part.pivot
      : [anchor && width ? anchor[0] / width : 0.5, anchor && height ? anchor[1] / height : 0.5],
    point = { x, y };
  if (!points.has(part)) part.onSize(() => settle(part));
  // What is still on its way has no size of which its `anchor` could be a share.
  points.set(part, anchor && !hasPivot(part) && width + height === 0 ? undefined : point);
  return point;
}
/** Where the point of what holds something is, from the corner of that. */
const pointAround = ({ parent }: DisplayObject, side: 'x' | 'y'): number =>
  isPart(parent) ? pointOf(parent)[side] * parent.area[side === 'x' ? 'width' : 'height'] : 0;
/** Puts something so far from the point of what holds it. */
function put(one: DisplayObject, side: 'x' | 'y', far: number): void {
  const at = pointAround(one, side) + far;
  places.set(one, { ...places.get(one), [side]: { far, at } });
  one[side] = at;
}
const SIDES = [
  { side: 'x', scale: 'scaleX', size: 'width', near: 'left', far: 'right', middle: 'centerX' },
  { side: 'y', scale: 'scaleY', size: 'height', near: 'top', far: 'bottom', middle: 'centerY' }
] as const;
/** After another size or point of a part: it stands by that again, and what clips have put in it is as far from it as before. */
function settle(part: SkinPart): void {
  const { x, y } = pointOf(part),
    { spot, area } = part;
  if (hasPivot(part)) part.pivot = [x, y];
  else if (spot.anchor !== undefined) part.place({ anchor: [x * area.width, y * area.height] });
  for (let i = 0; i < part.numChildren; i++) {
    const child = part.getChildAt(i),
      before = rules.get(child);
    // As in the original, the edges that have held it place it anew then, or as they have been changed since.
    if (isPart(child) && before) {
      child.place({ ...before, ...rulesOf(child) });
      free(child);
    }
    for (const { side, near, far, middle } of SIDES) {
      const place = places.get(child)?.[side];
      if (!place || (before?.[near] ?? before?.[far] ?? before?.[middle]) !== undefined) continue;
      // What has gone elsewhere since stays there.
      if (Math.abs(child[side] - place.at) < 1e-6) put(child, side, place.far);
    }
  }
}
/** The edges that hold a part, and the share that it takes of its box, if there are any. */
function rulesOf({ spot }: SkinPart): SkinPlace | undefined {
  const held = Object.entries(spot).filter(
    ([rule, value]) => SIDES.some(({ near, far }) => rule === near || rule === far) || String(value).endsWith('%')
  );
  return held.length > 0 ? Object.fromEntries(held) : undefined;
}
/**
 * Has a part stand by its point alone, as large as it is: what an edge holds would grow from there, and what fills its box
 * not at all. Before that its edges place it once more, by the scale that is given.
 */
function free(part: SkinPart, given: { readonly scaleX?: number; readonly scaleY?: number } = {}): void {
  const { spot, scaleX, scaleY } = part,
    held = rulesOf(part);
  for (const { scale, size, near, far } of SIDES) {
    const isFull = typeof spot[size] === 'string' || (spot[near] !== undefined && spot[far] !== undefined);
    // What fills its box does so at any scale but 0.
    if (isFull || (spot[near] ?? spot[far]) !== undefined)
      part[scale] = (given[scale] ?? part[scale]) || Number(isFull);
  }
  const { width, height } = part.area;
  if (spot.anchor === undefined) part.place({ anchor: [width / 2, height / 2] });
  // With a place of its own it lets go of the edges, and if it was between two of them it has the size that they gave it.
  const { x, y } = part;
  Object.assign(part, { x, y });
  for (const { side, middle } of SIDES)
    if (typeof spot[middle] === 'number') put(part, side, part[side] - pointAround(part, side));
  if (held) {
    part.place({ ...(held.width && { width }), ...(held.height && { height }) });
    rules.set(part, held);
    // `settle` is to hear of another size of the box.
    if (isPart(part.parent)) pointOf(part.parent);
  }
  Object.assign(part, { scaleX, scaleY });
}
/** Readies a part for a clip that moves it by its point. As in the original, its edges go by the scale of the first frame. */
function take(part: SkinPart, name: string, track: ClipData['tracks'][string], frame: number): void {
  const { spot } = part,
    first = (keys?: readonly Key[]): number | undefined => keys && (valueAt(keys, frame, false) as number);
  if (spot.anchor === undefined) {
    if ((spot.x ?? spot.y) !== undefined)
      throw new Error(
        `A clip moves ${name ? `\`${name}\`` : 'what plays it'}, which stands by its corner. Give it the point that its node has in Cocos, as a \`pivot\` or an \`anchor\`, and the place of that, or hold it by its middle with \`centerX\` and \`centerY\`.`
      );
    // What was put nowhere stands at the top left.
    for (const { near, far, middle } of SIDES)
      if ((spot[near] ?? spot[far] ?? spot[middle]) === undefined) part.place({ [near]: 0 });
  }
  free(part, { scaleX: first(track.scaleX), scaleY: first(track.scaleY) });
}

/** What a clip moves, and what it changes the look of. */
const bothOf = <One extends DisplayObject | undefined>(
  part: DisplayObject | readonly [box: One, look: DisplayObject | undefined]
): readonly [box: One | DisplayObject, look: DisplayObject | undefined] => ('isDisposed' in part ? [part, part] : part);

/** Gives a part a value. `ClipParts` has seen to it that the part can take it. */
const WRITES: { readonly [Name in ClipProperty]: (part: any, value: any) => void } = {
  x: (part, far) => put(part, 'x', far),
  y: (part, far) => put(part, 'y', far),
  scaleX: (part, scale) => (part.scaleX = scale),
  scaleY: (part, scale) => (part.scaleY = scale),
  rotation: (part, degrees) => (part.rotation = degrees),
  alpha: (part, alpha) => (part.alpha = Math.min(1, Math.max(0, alpha))),
  visible: (part, visible) => (part.visible = Boolean(visible)),
  tint: (part, color) => ('color' in part ? (part.color = color) : part.set({ tint: color })),
  picture: (part, name) => (part.picture = name || undefined),
  text: (part, text) => (part.text = text),
  width: (part, width) => part.place({ width }),
  height: (part, height) => part.place({ height }),
  anchorX(part, share) {
    pointOf(part).x = share;
    settle(part);
  },
  anchorY(part, share) {
    pointOf(part).y = share;
    settle(part);
  }
};
const BLENDS: readonly ClipProperty[] = ['x', 'y', 'scaleX', 'scaleY', 'rotation'],
  LOOKS: readonly ClipProperty[] = ['tint', 'picture', 'text'],
  /** What goes by the point of a part. */
  BY_POINT: readonly ClipProperty[] = [...BLENDS, 'width', 'height', 'anchorX', 'anchorY'];

/** Times add up with a rest: what is a hair beside a frame is on it. */
const near = (frame: number): number => (Math.abs(frame - Math.round(frame)) < 1e-4 ? Math.round(frame) : frame);

/** How far a clip has come, lap by lap. */
class Course {
  /** The frames that have gone by since the start. They are less than 0 when it has gone backwards from there. */
  gone = 0;
  /** Which lap it is in. The first is 0, and -1 the one before the start. */
  lap = 0;
  readonly #frames: number;
  readonly #marks: readonly Mark[];
  readonly #isPingPong: boolean;
  readonly #isReverse: boolean;
  /** How far it goes in all. */
  readonly #end: number;

  constructor({ frames, marks = [] }: ClipData, mode: Mode, reverse: boolean, times: number) {
    this.#frames = frames;
    this.#marks = marks;
    this.#isPingPong = mode === 'pingPong';
    this.#isReverse = reverse;
    this.#end = times === Infinity ? Infinity : frames * times;
  }
  /** Whether a lap goes from the last frame to the first while time goes on. */
  #isBack(lap: number): boolean {
    return (this.#isPingPong && (lap < 0 ? ~lap : lap) % 2 === 1) !== this.#isReverse;
  }
  get frame(): number {
    const over = near(this.gone) - this.lap * this.#frames;
    return this.#isBack(this.lap) ? this.#frames - over : over;
  }
  get isOver(): boolean {
    return Math.abs(near(this.gone)) >= this.#end;
  }
  /** Goes on by so many frames, or back, and gives the marks that it comes by. */
  go(by: number): Mark[] {
    const frames = this.#frames,
      from = near(this.gone),
      gone = Math.min(this.#end, Math.max(-this.#end, this.gone + by)),
      to = near(gone),
      way = frames && Math.sign(to - from),
      passed: { readonly at: number; readonly mark: Mark }[] = [];
    this.gone = gone;
    for (let last = from, isJump = false; way !== 0; ) {
      const start = this.lap * frames,
        isBack = this.#isBack(this.lap),
        edge = way > 0 ? start + frames : start,
        over = way * (to - edge);
      for (const mark of this.#marks) {
        const at = start + (isBack ? frames - mark[0] : mark[0]);
        if (way * (to - at) >= 0 && (way * (at - last) > 0 || (isJump && at === last))) passed.push({ at, mark });
      }
      // On its way out it is in the next lap as soon as this one is over, and on its way back once it goes on from there.
      if (over < 0 || (over === 0 && (way * to <= 0 || this.isOver))) break;
      this.lap += way;
      // Where it turns, the marks on the edge were passed just now.
      isJump = this.#isBack(this.lap) === isBack;
      last = edge;
    }
    // As in the original, no frame tells of more than a lap, however long it took.
    return passed
      .sort((a, b) => way * (a.at - b.at))
      .slice(-this.#marks.length)
      .map(({ mark }) => mark);
  }
}

/** The clips of a game that play. */
export class Clips {
  readonly #plays = new Set<Play>();
  /** Those that have a turn in every frame, in their order: all but the ones that rest. */
  readonly #turns: Play[] = [];
  /** Whose turn it is, or -1. */
  #at = -1;
  readonly #calls: (() => void)[] = [];
  readonly #blended = new Map<DisplayObject, Map<ClipProperty, number[]>>();

  /** `Frame` does this. */
  step(seconds: number): void {
    this.look();
    for (this.#at = 0; this.#at < this.#turns.length; this.#at++) this.#turns[this.#at]!.step(seconds);
    this.#at = -1;
    for (const [part, moves] of this.#blended)
      for (const [property, values] of moves)
        WRITES[property](part, values.reduce((sum, value) => sum + value) / values.length);
    this.#blended.clear();
    for (const call of this.#calls.splice(0)) safely(call);
  }
  /** Ends the clip that a thing plays, or all, where they are. */
  stop(thing?: DisplayObject): void {
    for (const play of this.#plays) if (thing === undefined || play.thing === thing) play.stop();
  }

  /** A clip does this when it begins, and when it goes on: its turn comes after those of the others. */
  enter(play: Play): void {
    this.#plays.add(play);
    this.#turns.push(play);
  }
  /** A clip does this when it rests, and when it ends. As in the original, the last one comes to its place. */
  leave(play: Play): void {
    const i = this.#turns.indexOf(play);
    if (i < 0) return;
    const last = this.#turns.pop()!;
    if (last !== play) this.#turns[i] = last;
    if (i <= this.#at) this.#at--;
  }
  /** Lets clips rest whose thing is hidden now, and go on when it is shown. A clip that hides or shows something does this too. */
  look(): void {
    for (const play of this.#plays)
      if (play.isPlaying) play.look();
      else this.#plays.delete(play);
  }
  /** A clip does this with what is to be told when all of them have had their turn. */
  tell(call: () => void): void {
    this.#calls.push(call);
  }
  /** A clip does this with a value that comes between those of others. */
  blend(part: DisplayObject, property: ClipProperty, value: number): void {
    const moves = this.#blended.get(part) ?? new Map<ClipProperty, number[]>();
    this.#blended.set(part, moves.set(property, [...(moves.get(property) ?? []), value]));
  }
}

class Play implements ClipPlay {
  readonly thing: DisplayObject;
  speed: number;
  readonly #clips: Clips;
  readonly #clip: ClipData;
  readonly #options: ClipOptions;
  readonly #isLoop: boolean;
  readonly #course: Course;
  readonly #moves: (readonly [part: DisplayObject, property: ClipProperty, keys: readonly Key[]])[] = [];
  #isPlaying = true;
  #isPaused = false;
  #isShown: boolean;
  /** Whether it has not been seen since it began, or was given another time. */
  #isNew = true;

  constructor(clips: Clips, clip: ClipData, parts: ClipParts<ClipData>, options: ClipOptions) {
    const { mode = clip.mode ?? 'once', reverse = clip.reverse ?? false, speed = clip.speed ?? 1 } = options;
    [this.thing] = bothOf(parts['']);
    this.speed = speed;
    this.#clips = clips;
    this.#clip = clip;
    this.#options = options;
    this.#isLoop = mode === 'loop';
    this.#course = new Course(clip, mode, reverse, options.times ?? (mode === 'once' ? 1 : Infinity));
    this.#isShown = isShown(this.thing);
    for (const [name, track] of Object.entries(clip.tracks)) {
      const given: PartFor<unknown> | undefined = parts[name];
      if (given === undefined) continue;
      const [part, look] = bothOf(given),
        moves = Object.entries(track) as [ClipProperty, readonly Key[]][];
      if (part !== undefined && isPart(part)) {
        pointOf(part);
        if (moves.some(([property]) => BY_POINT.includes(property))) take(part, name, track, this.#course.frame);
      }
      for (const [property, keys] of moves) {
        const one = LOOKS.includes(property) ? look : part;
        if (one !== undefined) this.#moves.push([one, property, property === 'tint' ? keys.map(asNumber) : keys]);
      }
    }
    clips.enter(this);
  }
  get isPlaying(): boolean {
    return this.#isPlaying;
  }
  get paused(): boolean {
    return this.#isPaused;
  }
  set paused(paused: boolean) {
    if (paused === this.#isPaused || !this.#isPlaying) return;
    this.#isPaused = paused;
    if (paused) this.#clips.leave(this);
    else this.#clips.enter(this);
  }
  get time(): number {
    return this.#course.gone / this.#clip.rate;
  }
  get duration(): number {
    return this.#clip.frames / this.#clip.rate;
  }
  set time(seconds: number) {
    this.#course.gone = this.#course.lap = 0;
    this.#course.go(seconds * this.#clip.rate);
    this.#isNew = true;
  }
  stop(): void {
    this.#isPlaying = false;
    this.#clips.leave(this);
  }

  /** Only a change counts, as in the original: a clip that begins while its thing is hidden goes on. */
  look(): void {
    if (this.thing.isDisposed) return this.stop();
    const shown = isShown(this.thing);
    if (shown !== this.#isShown) this.paused = !shown;
    this.#isShown = shown;
  }
  step(seconds: number): void {
    const { rate, blend, marks = [] } = this.#clip,
      { onMark, onEnd } = this.#options,
      course = this.#course,
      { lap } = course,
      isNew = this.#isNew,
      passed = isNew ? marks.filter(([at]) => at === course.frame) : course.go(seconds * rate * this.speed),
      { frame, isOver } = course;
    this.#isNew = false;
    for (const [part, property, keys] of this.#moves) {
      if (part.isDisposed) continue;
      const value = valueAt(keys, frame, property === 'tint');
      if (blend && BLENDS.includes(property)) this.#clips.blend(part, property, value as number);
      else WRITES[property](part, value);
    }
    if (this.#moves.some(([, property]) => property === 'visible')) this.#clips.look();
    if (isOver) this.stop();
    // As in the original, the marks of the first frame do not wait for the other clips to have had their turn, and neither
    // does the only one of a clip that goes round, when it does.
    const isAtOnce =
      isNew || (this.#isLoop && lap !== course.lap && marks.every(([at], _, [first]) => at === first![0]));
    if (onMark !== undefined)
      for (const [, name, ...given] of passed) {
        const call = (): void => onMark(name, ...given);
        if (isAtOnce) safely(call);
        else this.#clips.tell(call);
      }
    if (isOver && onEnd !== undefined) this.#clips.tell(onEnd);
  }
}

/** Lets a thing play a clip. What it has played until now ends where it is. */
export function playClip<Clip extends ClipData>(
  clips: Clips,
  clip: Clip,
  parts: ClipParts<Clip>,
  options: ClipOptions = {}
): ClipPlay {
  clips.stop(bothOf(parts[''])[0]);
  return new Play(clips, clip, parts, options);
}
