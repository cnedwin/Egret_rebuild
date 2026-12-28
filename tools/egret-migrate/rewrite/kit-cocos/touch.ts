// Fingers and buttons as Cocos Creator 3.8 has them:
//
//   const start = ui.button({ in: root, centerX: 0, y: 400, width: 200, height: 80, skin: face('start'), onTap: begin });
//   press(frame, start, { scale: 1.2 });
//   onTouch(board, { start: ({ x, y }) => aim(x, y), move: ({ dx }) => turn(dx), end: shoot, cancel: rest });
//   letThrough(guide, ({ globalX, globalY }) => isOn(start, globalX, globalY));
//
// A finger belongs to the first part that it came down on, wherever it goes. The parts around that one hear of it too, but
// not of what a button, a slider, a field or something solid keeps for itself. One that came down where nothing takes
// touches is nobody's, also when it goes over a part. Whatever number of fingers is on a button, they are one: any of them
// holds it down, and the first that is lifted taps. What a button does under a finger goes on from frame to frame, evenly,
// from what is to be seen when it begins.
import {
  DisplayObject,
  Event,
  type PlayGame,
  type PointerContact,
  type PointerInput,
  type PointerSession,
  type Skin,
  type SkinBox,
  type SkinButton,
  type SkinPart,
  type SkinPlace,
  type SkinSize
} from '@egret/2d';
import { isShown, safely, type Frame } from './frame.ts';
import { picture, type PictureLook } from './picture.ts';
import { channels, colorOf } from './tween.ts';

export interface Spot {
  readonly x: number;
  readonly y: number;
}
/**
 * What the engine tells of a finger: `payload.globalX` and `globalY` are its place on the stage, and `payload.session` is the
 * same for one finger until it is lifted. After `stopPropagation()` no part further out hears of it.
 */
export type FingerEvent = Pick<Event<PointerContact>, 'target' | 'payload' | 'stopPropagation'>;
/** A place on the stage as one in a part, from its top left. In one that is shrunk to nothing all places are the same. */
export function placeIn(part: DisplayObject, x: number, y: number): Spot {
  try {
    return part.globalToLocal(x, y);
  } catch {
    return { x: 0, y: 0 };
  }
}
/** What lies under the mouse. */
export function partUnder({ browser }: PlayGame, { clientX, clientY }: MouseEvent): DisplayObject | undefined {
  const { x, y } = browser.toStage(clientX, clientY);
  return browser.stage.hitTest(x, y);
}
/** Has a part meet touches all over, as large as it is, while its `touchEnabled` is true. */
export function cover(part: SkinPart): void {
  const fit = ({ width, height }: SkinSize): void => void (part.hitArea = { x: 0, y: 0, width, height });
  fit(part.area);
  part.onSize(fit);
}
/** Whether a place on the stage is on a part, whether that takes touches or not, and nothing around that cuts it off there. */
export function isOn(part: DisplayObject, x: number, y: number): boolean {
  const covers = (one: DisplayObject, area = one.clipRect): boolean => {
    if (area === undefined) return true;
    const at = one.globalToLocal(x, y),
      [right, below] = [at.x - area.x, at.y - area.y];
    return right >= 0 && below >= 0 && right <= area.width && below <= area.height;
  };
  try {
    const { area } = part as Partial<SkinPart>;
    let one: DisplayObject | undefined = part;
    // One that takes none has no place for them. It is as large as it is.
    if (!covers(part, part.hitArea ?? (area && { x: 0, y: 0, width: area.width, height: area.height }))) return false;
    while ((one = one.parent) !== undefined) if (!covers(one)) return false;
    return true;
  } catch {
    // What is shrunk to nothing is nowhere.
    return false;
  }
}

/** What is known of a finger. */
export interface Finger {
  /** What it came down on, which has it until it is lifted. */
  readonly target: DisplayObject;
  /** Where it came down, where it was before it moved last, and where it is. */
  readonly from: Spot;
  before: Spot;
  at: Spot;
  /** Whether it is on what it came down on. */
  isThere: boolean;
  /** Who hears of what it does now: what it came down on and the parts around that, up to one that keeps it for itself. */
  reach: readonly DisplayObject[];
  /** The number of the last event of it: what is told of the finger again here has the same. */
  sequence: number;
}
const fingers = new WeakMap<PointerSession, Finger>(),
  watched = new WeakSet<PlayGame>();
/** The finger of an event, unless it came down where nothing takes touches. */
export const fingerOf = ({ payload }: FingerEvent): Finger | undefined => fingers.get(payload.session);
const isIn = (one: DisplayObject | undefined, part: DisplayObject): boolean =>
  one !== undefined && (one === part || isIn(one.parent, part));
/** Asked before anybody hears of a touch, since whoever does may take a part away, or switch it off. */
function reachOf(target: DisplayObject): DisplayObject[] {
  const reach: DisplayObject[] = [];
  let one = target as (Partial<Record<'solid' | 'enabled' | 'scrollY', unknown>> & DisplayObject) | undefined;
  for (; one !== undefined; one = one.parent) {
    reach.push(one);
    // What scrolls can be switched off too, and keeps nothing. A button says itself what it keeps.
    if (one.solid === true || (one.enabled === true && one.scrollY === undefined && !rules.has(one))) break;
  }
  return reach;
}
/** Follows the fingers in a game, and gives back their events. The stage hears of each before any part does. */
export function watch(game: PlayGame): PointerInput['events'] {
  const { pointer, stage } = game.browser,
    { events } = pointer!,
    { begin, move, end, cancel } = events,
    first = { capture: true },
    /** The last event of the finger on a part, until that is lifted or lost. */
    held = new Map<DisplayObject, PointerContact>(),
    known = new WeakSet<DisplayObject>(),
    lose = (target: DisplayObject, hears: DisplayObject | undefined = target.parent): void => {
      const contact = held.get(target);
      held.delete(target);
      if (contact === undefined || hears === undefined || hears.isDisposed) return;
      hears.dispatchEvent(new Event(cancel, { ...contact, reason: 'dispose' }));
    },
    follow =
      (isOver: boolean) =>
      ({ payload }: FingerEvent): void => {
        const finger = fingers.get(payload.session),
          { globalX: x, globalY: y, sequence } = payload;
        // A list that takes a finger tells of the same event again.
        if (finger === undefined || finger.sequence === sequence) return;
        const { target, at } = finger;
        Object.assign(finger, {
          before: at,
          at: { x, y },
          isThere: isOn(target, x, y),
          reach: reachOf(target),
          sequence
        });
        if (isOver) held.delete(target);
        else held.set(target, payload);
      };
  if (watched.has(game)) return events;
  watched.add(game);
  stage.on(
    begin,
    ({ target: on, payload }) => {
      const target = on as DisplayObject,
        { globalX: x, globalY: y, sequence } = payload,
        at = { x, y };
      fingers.set(payload.session, {
        target,
        from: at,
        before: at,
        at,
        isThere: true,
        reach: reachOf(target),
        sequence
      });
      held.set(target, payload);
      // A part that is gone for good hears of its finger no more. What is around it hears that the finger is lost.
      for (let one: DisplayObject | undefined = target; one !== undefined; one = one.parent) {
        const part = one;
        if (known.has(part)) continue;
        known.add(part);
        (part as Partial<SkinPart>).own?.(() => {
          for (const target of held.keys()) if (isIn(target, part)) lose(target);
        });
      }
    },
    first
  );
  stage.on(move, follow(false), first);
  stage.on(end, follow(true), first);
  stage.on(cancel, follow(true), first);
  // One that hides at once loses the finger, after all have heard of it.
  stage.on(begin, ({ target }) => {
    const part = target as DisplayObject;
    if (!isShown(part)) lose(part, part);
  });
  return events;
}

/** Where a finger is, from the top left of the part that hears of it. */
export interface Touched extends Spot {
  /** How far it went since the last time, in units of the stage. */
  readonly dx: number;
  readonly dy: number;
  /** Where it came down, from the top left of the part as that stands now. */
  readonly fromX: number;
  readonly fromY: number;
  readonly event: FingerEvent;
}
type Hears = (touched: Touched) => void;
export interface Touching {
  /** A finger comes down on the part. */
  readonly start?: Hears;
  /** The finger moves, on the part or not. */
  readonly move?: Hears;
  /** It is lifted on what it came down on. */
  readonly end?: Hears;
  /** It is lifted elsewhere, or something else takes it. */
  readonly cancel?: Hears;
}
/** Tells of the fingers on a part and on what is in it, and gives back what ends that. */
function hear(
  part: SkinPart,
  tell: (what: keyof Touching, event: FingerEvent, finger: Finger) => void
): (() => void)[] {
  const { begin, move, end, cancel } = watch(part.shared.game),
    of =
      (kind: keyof Touching) =>
      (event: FingerEvent): void => {
        const finger = fingerOf(event);
        if (finger === undefined) return;
        const what = kind === 'end' && !finger.isThere ? 'cancel' : kind;
        // A finger that is lost is told to all, also one that was kept from the part before.
        if (what === 'cancel' || finger.reach.includes(part)) tell(what, event, finger);
      };
  return [
    part.on(begin, of('start')),
    part.on(move, of('move')),
    part.on(end, of('end')),
    part.on(cancel, of('cancel'))
  ];
}
/** How many hear of touches on a part that takes them for no other reason. */
const hearers = new WeakMap<SkinPart, number>();
/**
 * Tells what fingers do on a part and on what is in it, and returns what ends that. While somebody hears of it, nothing under
 * the part is touched where it is.
 */
export function onTouch(part: SkinPart, hears: Touching): () => void {
  const ends = hear(part, (what, event, { from, before, at }) => {
      const { x: fromX, y: fromY } = placeIn(part, from.x, from.y);
      safely(() =>
        hears[what]?.({ ...placeIn(part, at.x, at.y), dx: at.x - before.x, dy: at.y - before.y, fromX, fromY, event })
      );
    }),
    count = (more: number): void => {
      const all = hearers.get(part);
      if (all === undefined || part.isDisposed) return;
      hearers.set(part, all + more);
      part.touchEnabled = all + more > 0;
    };
  // A button, or what is solid, takes touches anyway.
  if (!part.touchEnabled && !hearers.has(part)) {
    hearers.set(part, 0);
    cover(part);
  }
  count(1);
  return () => {
    if (ends.length > 0) count(-1);
    for (const stop of ends.splice(0)) stop();
  };
}

/**
 * Lets the fingers that come down in some places of a part go to what is under it, as those of the original do with
 * `event.preventSwallow`: a guide has a hole where the player is to press. A place is told from the top left of the part and
 * on the stage. The part does not hear of these fingers. Returns what ends that. Where a mask that is inverted has its hole,
 * fingers go through it anyway.
 */
export function letThrough(
  part: SkinPart,
  isHole: (at: Spot & Pick<PointerContact, 'globalX' | 'globalY'>) => boolean
): () => void {
  const { browser } = part.shared.game;
  let isOpen = false;
  const close = (): void => {
      if (isOpen) part.touchEnabled = true;
      isOpen = false;
    },
    meet = ({ clientX, clientY }: PointerEvent): void => {
      close();
      const { x, y } = browser.toStage(clientX, clientY);
      isOpen = part.touchEnabled && isHole({ ...placeIn(part, x, y), globalX: x, globalY: y });
      if (isOpen) part.touchEnabled = false;
    },
    // The engine has found out by then what the finger is on.
    stop = browser.pointer!.observe(({ kind }) => void (kind === 'begin' && close())),
    end = (): void => {
      close();
      stop();
      window.removeEventListener('pointerdown', meet, true);
    };
  window.addEventListener('pointerdown', meet, true);
  part.own(end);
  return end;
}

/** How a button looks under fingers. */
interface Look {
  /** Goes to how it is now. */
  go(): void;
  /** Is at once as nothing holds it. */
  drop(): void;
  /** The finger that holds it has moved: on it, or beside it. */
  move(isInside: boolean): void;
}
interface Rule {
  isPressed: boolean;
  isOff: boolean;
  readonly looks: Look[];
}
/** What buttons do under fingers. */
const rules = new WeakMap<DisplayObject, Rule>();
/**
 * Has a button meet touches as one of the original does, for a skin of its own: `face` and `press` do so themselves. All
 * fingers on it are one. A finger taps where it came down on the button and is lifted from there, whatever lies over it by
 * then, unless a button in this one, a list or something solid has it. Switched off, the button taps no more, but still
 * keeps touches from what is under it, and leaves them to what is around it.
 */
export function meetTouches(root: SkinBox): void {
  ruleOf(root as SkinButton);
}
function ruleOf(button: SkinButton): Rule {
  const before = rules.get(button);
  // Another skin finds the button as it was.
  if (before !== undefined) return before;
  const rule: Rule = { isPressed: false, isOff: false, looks: [] },
    { game, time } = button.shared,
    { end } = watch(game),
    { tap } = button,
    go = (): void => {
      for (const look of rule.looks) look.go();
    },
    drop = (): void => {
      rule.isPressed = false;
      for (const look of rule.looks) look.drop();
    };
  let isMuted = false,
    wasShown = true;
  rules.set(button, rule);
  button.touchChildren = true;
  Object.defineProperty(button, 'touchEnabled', {
    configurable: true,
    get: () => Reflect.get(DisplayObject.prototype, 'touchEnabled', button) as boolean,
    // The engine writes it whenever it is told whether the button is on.
    set(isTouched: boolean) {
      const isOff = !button.enabled;
      Reflect.set(DisplayObject.prototype, 'touchEnabled', isTouched || isOff, button);
      if (isOff === rule.isOff) return;
      rule.isOff = isOff;
      if (isOff) drop();
      else go();
    }
  });
  button.touchEnabled = button.enabled;
  // The engine taps with the first finger alone, and only where nothing lies over the button, so what it does as one is
  // lifted does not count. A button that can be held longer, which the original has not, is left to it.
  button.tap = () => {
    if (!isMuted) tap.call(button);
  };
  button.on(end, () => void (isMuted = button.onHold === undefined), { priority: 1 });
  button.on(end, () => void (isMuted = false));
  hear(button, (what, _, finger) => {
    const { at, reach } = finger;
    if (rule.isOff || (what === 'move' && !rule.isPressed)) return;
    if (what !== 'cancel') finger.reach = reach.slice(0, reach.indexOf(button) + 1);
    if (what === 'move') {
      const isInside = isOn(button, at.x, at.y);
      for (const look of rule.looks) look.move(isInside);
      return;
    }
    if (what === 'end' && rule.isPressed && button.onHold === undefined) button.tap();
    if (button.isDisposed) return;
    rule.isPressed = what === 'start';
    go();
  });
  const { stop } = time.follow(() => {
    const isThere = isShown(button);
    // What is hidden is held by no finger, also when it is seen again before that is lifted.
    if (wasShown && !isThere) drop();
    wasShown = isThere;
  });
  button.own(stop);
  return rule;
}
/**
 * The skin of a button that is a picture as large as it is, or nothing to see. What else is put in the button lies over
 * that, and may take touches itself. Switched off, the button still keeps them from what is under it.
 */
export function face(name?: string, look: PictureLook & Pick<SkinPlace, 'alpha'> = {}): Skin {
  return (ui, root) => {
    const icon = picture(ui, {
      ...{ in: root, loose: true, left: 0, right: 0, top: 0, bottom: 0 },
      ...{ picture: name, ...look }
    });
    meetTouches(root);
    return { icon };
  };
}

type State = 'up' | 'over' | 'down' | 'disabled';
/** One of each state of a button. `over` is that under a mouse. */
export type States<Value> = { readonly [Name in State]?: Value };
export interface Press {
  /** How many times as large it grows while a finger is on it, around its point, which is its middle unless it has an anchor. */
  readonly scale?: number;
  /** What it is multiplied by: white, light grey under a mouse, and grey when it is off, unless given. */
  readonly colors?: States<number>;
  /** The names of its pictures. In a state without one it keeps the one that it had before. */
  readonly pictures?: States<string>;
  /** How long it takes to grow, or to change its colour: 0.1 unless given. */
  readonly seconds?: number;
  /** What grows, or is another picture or colour: the button itself unless given. */
  readonly target?: SkinPart;
}
/** What a finger changes. */
interface Change {
  /** Goes to a state, from what is to be seen now. */
  to(state: State): void;
  /** The finger that is held down has moved: on the button, or beside it. */
  move(isInside: boolean): void;
  /** Is at once as nothing holds it. */
  rest(isOff: boolean): void;
  step?(seconds: number): void;
}
/** Does under a finger, or a mouse, what a `Button` with such a `transition` does. */
export function press(frame: Frame, button: SkinButton, options: Press): void {
  const { scale, colors, pictures, seconds = 0.1, target = button } = options,
    shown = target === button ? button.parts.icon : target,
    change =
      scale !== undefined
        ? growing(target, scale, seconds)
        : pictures !== undefined
          ? swapping(shown as Partial<Pictured>, pictures)
          : tinting(shown as Partial<Tinted>, colors ?? {}, seconds),
    rule = ruleOf(button);
  let isUnderMouse = false;
  const go = (): void => change.to(rule.isOff ? 'disabled' : rule.isPressed ? 'down' : isUnderMouse ? 'over' : 'up'),
    drop = (): void => {
      isUnderMouse = false;
      go();
      change.rest(rule.isOff);
    };
  change.rest(rule.isOff);
  rule.looks.push({ go, drop, move: isInside => change.move(isInside) });
  button.own(
    underMouse(button.shared.game, button, isIn => {
      // What has no picture for it does not mind the mouse.
      if (isIn && (rule.isOff || rule.isPressed || (pictures !== undefined && pictures.over === undefined))) return;
      if (isIn === isUnderMouse) return;
      isUnderMouse = isIn;
      go();
    })
  );
  button.own(frame.add({ order: 110, update: passed => change.step?.(passed) }, button));
}

/** Numbers that go to others evenly, in a time. */
class Way {
  readonly #seconds: number;
  readonly #show: (numbers: readonly number[]) => void;
  #from: readonly number[] = [];
  #to: readonly number[] = [];
  #time = 0;
  isGoing = false;

  constructor(seconds: number, show: (numbers: readonly number[]) => void) {
    this.#seconds = seconds;
    this.#show = show;
  }
  begin(from: readonly number[], to: readonly number[]): void {
    this.#time = 0;
    this.goOn(from, to);
  }
  /** As if it had been on this way for the time that it has gone already. */
  goOn(from: readonly number[], to: readonly number[]): void {
    [this.#from, this.#to, this.isGoing] = [from, to, true];
  }
  end(): void {
    [this.#time, this.isGoing] = [0, false];
  }
  step(seconds: number): void {
    if (!this.isGoing) return;
    this.#time += seconds;
    const share = this.#time < this.#seconds ? this.#time / this.#seconds : 1;
    this.#show(share === 1 ? this.#to : this.#to.map((to, i) => this.#from[i]! + (to - this.#from[i]!) * share));
    this.isGoing = share < 1;
  }
}

const SIDES = ['scaleX', 'scaleY'] as const;
/**
 * Grows and shrinks a part. Boxes that place it, and whoever else asks, are told the size that it has at rest, so that nothing
 * around it moves; one that is written while it is on its way does not last, as in the original.
 */
function growing(target: SkinPart, times: number, seconds: number): Change {
  const rest: [number, number] = [target.scaleX, target.scaleY],
    grown = (): number[] => rest.map(one => one * times),
    own: object = Object.getPrototypeOf(target);
  let shown: readonly number[] = rest;
  const show = (scale: readonly number[]): void => {
      const { spot, area } = target,
        // By how much of its half it moves, so that its middle stays.
        [across, down] = SIDES.map((name, i) => {
          Reflect.set(DisplayObject.prototype, name, scale[i], target);
          return scale[i] === 0 ? 1 : 1 - rest[i]! / scale[i]!;
        }) as [number, number];
      if (spot.anchor === undefined)
        [target.anchorOffsetX, target.anchorOffsetY] = [(area.width / 2) * across, (area.height / 2) * down];
      shown = [...scale];
    },
    way = new Way(seconds, show),
    stay = (): void => {
      show(rest);
      way.end();
    };
  for (const [i, name] of SIDES.entries())
    Object.defineProperty(target, name, {
      configurable: true,
      get: () => rest[i],
      set: (scale: number) => {
        if (way.isGoing) return show(shown.map((one, side) => (side === i ? scale : one)));
        rest[i] = scale;
        Reflect.set(own, name, scale, target);
        show(rest);
      }
    });
  return {
    to: state => (state === 'down' ? way.begin(rest, grown()) : way.begin(shown, rest)),
    // Back on the button it begins anew, and a finger that only moves there changes nothing.
    move: isInside => (isInside ? way.goOn(rest, grown()) : stay()),
    rest: stay,
    step: passed => way.step(passed)
  };
}

interface Pictured {
  picture: unknown;
}
function swapping(shown: Partial<Pictured> | undefined, pictures: States<string>): Change {
  const to = (state: State): void => {
    if (shown !== undefined && pictures[state] !== undefined) shown.picture = pictures[state];
  };
  return { to, move: isInside => to(isInside ? 'down' : 'up'), rest() {} };
}

type Tinted = Record<'tint' | 'color', number>;
const COLORS: Required<States<number>> = { up: 0xffffff, over: 0xd3d3d3, down: 0xffffff, disabled: 0x7c7c7c };
function tinting(shown: Partial<Tinted> | undefined, colors: States<number>, seconds: number): Change {
  // Words have a colour, and a picture is tinted.
  const name = shown !== undefined && 'color' in shown ? 'color' : 'tint',
    parts = (color: number): number[] => Object.values(channels(color)),
    of = (state: State): number[] => parts(colors[state] ?? COLORS[state]),
    show = ([r, g, b]: readonly number[]): void => {
      if (shown !== undefined) shown[name] = colorOf({ r: r!, g: g!, b: b! });
    },
    way = new Way(seconds, show),
    be = (state: State): void => {
      show(of(state));
      way.end();
    },
    to = (state: State): void =>
      state === 'disabled' ? be(state) : way.begin(parts(shown?.[name] ?? 0xffffff), of(state));
  return {
    to,
    move: isInside => to(isInside ? 'down' : 'up'),
    rest: isOff => (isOff ? way.end() : be('up')),
    step: passed => way.step(passed)
  };
}

type Meets = (isIn: boolean) => void;
const mice = new WeakMap<PlayGame, Map<DisplayObject, Meets>>();
/** Tells when a mouse comes on a part, and when it leaves it or something else lies between. Returns what ends that. */
function underMouse(game: PlayGame, part: DisplayObject, meets: Meets): () => void {
  let parts = mice.get(game);
  if (parts === undefined) {
    const known = (parts = new Map<DisplayObject, Meets>());
    let last: DisplayObject | undefined;
    mice.set(game, known);
    // Not every place where a game runs has a mouse.
    game.canvas.addEventListener?.('pointermove', event => {
      if (event.pointerType !== 'mouse') return;
      let one = partUnder(game, event);
      while (one !== undefined && !known.has(one)) one = one.parent;
      if (one === last) return;
      if (last !== undefined) known.get(last)?.(false);
      last = one;
      if (one !== undefined) known.get(one)!(true);
    });
  }
  const all = parts;
  all.set(part, meets);
  return () => void all.delete(part);
}
