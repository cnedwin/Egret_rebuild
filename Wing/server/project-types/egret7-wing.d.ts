// Types for an Egret Wing game, written by Egret Wing. Import them as `@egret/wing/runtime`.
// The engine's own types are imported from `@egret/2d` and `@egret/3d`: Wing copies the engine's declarations into
// types/egret/ and tsconfig.json maps both names there. Wing replaces this file only while it is as Wing wrote it.
import type { CancellationSignal, DisplayObject, Graphics, PlayGame, PlayOptions, Sprite } from '@egret/2d';
import type { Play3DGame, Play3DOptions, PlayThing3D } from '@egret/3d';

/** A value a tuning parameter holds. */
export type WingTuneValue = number | string | boolean;

/** Ends a subscription when the signal aborts, as the engine's subscriptions do. */
export interface WingSubscriptionOptions {
  readonly signal?: CancellationSignal;
}

/** What the workbench shows for an object it can select and tune. */
export interface WingEntityMeta {
  readonly id?: string;
  readonly label?: string;
  readonly role?: string;
  readonly kind?: string;
  readonly tunableKeys?: readonly string[];
  readonly [field: string]: unknown;
}

/** A replaceable art slot: a placeholder drawn until the workbench gives the slot an image or a Spine rig. */
export interface WingSlotOptions extends WingEntityMeta {
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly layer?: Sprite;
  readonly fallbackDraw?: (graphics: Graphics) => void;
}

/**
 * A replaceable 3D model. The game moves and tests the stand-in; a .glb or .gltf model put in the slot is fitted into
 * the stand-in's box, stands on its ground and follows its place, turn, size and `visible`. It plays the clips it
 * carries: its idle and its walk as the stand-in stands or goes, and the moves `act` asks of it.
 */
export interface WingSlot3dOptions extends WingEntityMeta {
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  /** The size of the box that stands in when there is no `fallback`, in world units; 1 unless given. */
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  /** The box's colour as a number, 0xRRGGBB. */
  readonly color?: number;
  /** Makes the stand-in from the game's own shapes, such as a group, in place of the box. */
  readonly fallback?: () => PlayThing3D;
}

export interface WingPopupOptions {
  /** A colour as a number, 0xRRGGBB. */
  readonly color?: number;
  readonly size?: number;
  readonly scale?: number;
  readonly rise?: number;
  /** Where a 3D game shows the text on screen. */
  readonly screenX?: number;
  readonly screenY?: number;
}

export interface WingTrailOptions {
  readonly color?: number;
  readonly alpha?: number;
  readonly radius?: number;
  /** Seconds. */
  readonly life?: number;
}

export interface WingDraftCard {
  readonly id: string;
  readonly icon?: string;
  readonly title?: string;
  readonly name?: string;
  readonly desc: string;
}

export interface WingRank {
  readonly rank: string;
  readonly label: string;
  readonly color: number;
}

export interface WingJuice {
  popup(x: number, y: number, text: string, options?: WingPopupOptions): void;
  squash(node: DisplayObject, scaleX?: number, scaleY?: number, seconds?: number): void;
  trail(x: number, y: number, options?: WingTrailOptions): void;
  telegraphRing(x: number, y: number, radius?: number, durationSeconds?: number, onFire?: () => void): void;
  telegraphBeam(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationSeconds?: number,
    onFire?: () => void
  ): void;
  /** `accentColor` is a number, 0xRRGGBB; a CSS colour string is still read. */
  banner(title: string, subtitle?: string, accentColor?: number | string, holdSeconds?: number): void;
  /** Each card comes back to `onSelect` as it was given, with any fields of its own. */
  draftCards<Card extends WingDraftCard>(
    title: string,
    cards: readonly Card[],
    onSelect?: (card: Card, index: number) => void
  ): void;
  rankFromScore(score: number, parScore?: number, healthPercent?: number): WingRank;
}

export interface WingScene<Game = PlayGame> {
  readonly label?: string;
  readonly icon?: string;
  setup?(game: Game, wing: WingContext<Game>): void | Promise<void>;
  update?(seconds: number, game: Game, wing: WingContext<Game>): void;
}

export interface WingSceneSummary {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
}

export interface WingScenes<Game = PlayGame> {
  register(id: string, scene: WingScene<Game>): void;
  start(defaultSceneId: string, game?: Game): Promise<void>;
  goto(sceneId: string): Promise<void>;
  step(seconds: number, game?: Game): void;
  readonly current: string | null;
  list(): WingSceneSummary[];
}

export interface WingSave {
  get<T = number>(key: string, fallback?: T): T;
  set<T>(key: string, value: T): T;
  add(key: string, delta?: number, fallback?: number): number;
  all(): Record<string, unknown>;
  reset(): void;
}

export interface WingRewardedAdOptions {
  readonly placement?: string;
  readonly rewardText?: string;
  readonly onReward?: () => void;
  readonly onSkip?: () => void;
}

export interface WingCommercial {
  track(eventName: string, props?: Record<string, unknown>): void;
  rewardedAd(options?: WingRewardedAdOptions): void;
}

/** What Wing gives a game beside the engine's game: tuning, tables, scenes, saves and feedback effects. */
export interface WingContext<Game = PlayGame> {
  readonly mode: '2d' | '3d';
  /**
   * Whether Wing is playing the game by itself to check it (the stage was opened with `autoplay=1`). The game then
   * plays itself, faster: the player's side decides by a simple policy or the game's own AI, and menus and
   * confirmations are taken, so that one run shows every system at work and reaches an end.
   */
  readonly autoplay: boolean;
  readonly slots: Readonly<Record<string, string | null>>;
  /**
   * The file a slot holds, to draw as often as the game needs with `game.image`; null for an empty slot. A name built
   * as `'portrait-' + person.id` is one of the things of the slot `portrait`, and gives that slot's picture until its
   * own slot holds one; a name written out in quotes is declared as a slot of its own.
   */
  asset(slotId: string): string | null;
  tune<T extends WingTuneValue = number>(key: string, fallback?: T): T;
  onTune(key: string, listener: (value: WingTuneValue) => void, options?: WingSubscriptionOptions): () => void;
  table<Row = Record<string, unknown>>(tableId: string, fallbackRows?: Row[]): Row[];
  onTable<Row = Record<string, unknown>>(
    tableId: string,
    listener: (rows: Row[]) => void,
    options?: WingSubscriptionOptions
  ): () => void;
  tag<Node extends object>(node: Node, meta?: WingEntityMeta): Node;
  /** A replaceable picture or skeleton actor. Write the slot's name in the call, as `asset` reads it. */
  slot2d(slotId: string, options?: WingSlotOptions): Sprite;
  /**
   * A replaceable model: the stand-in the game moves and tests, which the slot's model follows. Call it for every
   * thing in the world, many times with one name if they look alike. `'city-' + city.id` places one of the things of
   * the slot `city`, which shows that slot's model until its own slot holds one. Write the name in the call, in
   * quotes or joined so with a string ending in `-`; Wing cannot read a name held in a variable. Stand-ins of one model
   * share one load of it, and a stand-in removed with `game.remove` takes its model with it.
   */
  slot3d(slotId: string, options?: WingSlot3dOptions): PlayThing3D;
  /**
   * Says a character's line: plays the file of the voice slot (`audio_voice`, its words in `line`), cutting off the
   * line said before it. Returns whether a file played; a slot not voiced yet is silent, so show the line as text too.
   * Write the slot's name in the call, as `wing.say('voice-mei-pong')`.
   */
  say(slotId: string, options?: { readonly volume?: number }): boolean;
  /**
   * What a thing does now: `'attack'`, `'hit'`, `'die'`, `'jump'`, `'cheer'`, or a move of the game's own. The game
   * still animates its own stand-in; a model in its place plays its clip of that name when it has one, and otherwise
   * makes the move by itself: a lunge, a flinch, a fall, a hop. `'die'` leaves a model fallen until `'idle'`. Walking
   * and standing come from how the stand-in moves. A 2D slot's picture or skeleton plays its action, or its hurt.
   */
  act(thing: PlayThing3D | Sprite, action: string): void;
  emitEvent(kind: string, label?: string, extra?: Record<string, unknown>): void;
  state(patch: Record<string, unknown>): void;
  readonly juice: WingJuice;
  readonly scenes: WingScenes<Game>;
  readonly save: WingSave;
  readonly commercial: WingCommercial;
}

export interface WingPlayOptions extends Omit<PlayOptions, 'width' | 'height' | 'setup' | 'update'> {
  /** 960 unless given. */
  readonly width?: number;
  /** 540 unless given. */
  readonly height?: number;
  readonly setup?: (game: PlayGame, wing: WingContext<PlayGame>) => void | Promise<void>;
  readonly update?: (seconds: number, game: PlayGame, wing: WingContext<PlayGame>) => void;
}

export interface WingPlay3dOptions extends Omit<Play3DOptions, 'width' | 'height' | 'setup' | 'update'> {
  readonly width?: number;
  readonly height?: number;
  readonly setup?: (game: Play3DGame, wing: WingContext<Play3DGame>) => void | Promise<void>;
  readonly update?: (seconds: number, game: Play3DGame, wing: WingContext<Play3DGame>) => void;
}

/** The engine's `play`, with Wing's context passed beside the game. */
export function wingPlay(options: WingPlayOptions): Promise<PlayGame>;
/** The engine's `play3d`, with Wing's context passed beside the game. */
export function wingPlay3d(options: WingPlay3dOptions): Promise<Play3DGame>;

/** @deprecated Import `Graphics` from `@egret/2d`. */
export type EgretGraphics = Graphics;
/** @deprecated Import `DisplayObject` from `@egret/2d`. */
export type EgretDisplayObject = DisplayObject;
/** @deprecated Import `PlayGame` from `@egret/2d`. */
export type EgretGameHandle = PlayGame;
