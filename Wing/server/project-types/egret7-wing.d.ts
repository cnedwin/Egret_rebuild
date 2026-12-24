// Types for an Egret Wing game, written by Egret Wing. Import them as `@egret/wing/runtime`.
// The engine's own types are imported from `@egret/2d` and `@egret/3d`: Wing copies the engine's declarations into
// types/egret/ and tsconfig.json maps both names there. Wing replaces this file only while it is as Wing wrote it.
import type { CancellationSignal, DisplayObject, Graphics, PlayGame, PlayOptions, Scope, Sprite } from '@egret/2d';
import type { Play3DGame, Play3DOptions, PlayThing3D } from '@egret/3d';

/** One masked bone overlay on an Egret Bones actor. Clocks are in seconds. */
export interface WingAnimationLayer {
  readonly animation: string;
  /** Omit to affect all bones. Named roots include descendants unless explicitly disabled. */
  readonly mask?: readonly string[];
  readonly descendants?: boolean;
  readonly weight?: number;
  readonly additive?: boolean;
  readonly loop?: boolean;
  readonly speed?: number;
  readonly time?: number;
}

export type WingBonePoint = readonly [number, number];
/** Skeleton coordinates have Y up. Angles are degrees and weights are in [0, 1]. */
export type WingBoneConstraint = Readonly<{ bone: string; weight?: number }> &
  (
    | Readonly<{ type: 'offset'; x?: number; y?: number; rotate?: number; scaleX?: number; scaleY?: number }>
    | Readonly<{ type: 'limit'; min: number; max: number }>
    | Readonly<{ type: 'spring'; frequency?: number; damping?: number; strength?: number; limit?: number }>
    | (Readonly<{ type: 'ik'; child: string; x: number; y: number; bend?: -1 | 1 }> &
        (Readonly<{ tip: string; length?: never; axis?: never }> | Readonly<{ tip?: never; length?: number; axis?: number }>))
    | Readonly<{ type: 'follow'; target: string; x?: number; y?: number; rotate?: number; position?: boolean; orient?: boolean; scale?: boolean }>
    | Readonly<{ type: 'path'; points: readonly WingBonePoint[]; t: number; orient?: boolean; rotate?: number }>
    | Readonly<{ type: 'surface'; points: readonly [WingBonePoint, WingBonePoint, WingBonePoint, WingBonePoint]; u: number; v: number; orient?: boolean; rotate?: number }>
  );

export interface WingAnimationStateOptions {
  /** Defaults to true. A non-looping state holds its final frame until changed or cleared. */
  readonly loop?: boolean;
  /** Transition duration in seconds. Defaults to 0.12. */
  readonly mix?: number;
  readonly restart?: boolean;
}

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
  /** Where the code is that made it, as `src/home/HomeScene.ts:50`. Omit for the line that calls `tag`. */
  readonly source?: string;
  readonly [field: string]: unknown;
}

/** A replaceable art slot: a placeholder drawn until the workbench gives the slot an image or a Spine rig. */
export interface WingSlotOptions extends WingEntityMeta {
  /** Fit the first Bones idle pose to both axes, centered on the actor. Omit for legacy height scaling. */
  readonly fitRig?: 'contain';
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly layer?: Sprite;
  readonly fallbackDraw?: (graphics: Graphics) => void;
}

/**
 * A clip of a figure built in code: the engine's `AnimationClip3D`, as `rig.clip(name, seconds, poses)` of
 * `createSdfRig3D` or `createAnimationClip3D` makes one, whichever engine the game runs on. One written out by hand
 * does not play: give its tracks to `createAnimationClip3D`.
 */
export interface WingClip3D {
  readonly name: string;
  /** Seconds. */
  readonly duration: number;
  readonly tracks: readonly {
    /** The name of the bone or part it moves. */
    readonly targetName: string;
    readonly path: 'position' | 'quaternion' | 'scale' | 'weights';
    readonly times: Float32Array;
    readonly values: Float32Array;
    readonly interpolation: 'step' | 'linear' | 'cubic';
    /** Numbers a key. */
    readonly size: number;
  }[];
}

/**
 * A replaceable 3D model. The game moves and tests the stand-in; a .glb or .gltf model put in the slot is fitted into
 * the stand-in's box, stands on its ground and follows its place, turn, size and `visible`. It plays the clips it
 * carries: its idle and its walk as the stand-in stands or goes, and the moves `act` asks of it. A stand-in built in
 * code with bones of its own does the same with its `clips`.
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
  /**
   * The clips of the figure `fallback` makes, or a function of the stand-in that returns them, as
   * `{ fallback: () => game.add(rig.root), clips: () => [idle, walk, attack, die] }`. While no loaded model takes its
   * place, Wing plays them on the stand-in as it plays a loaded model's, faded one into the next:
   * - the clip named `idle` (or stand, rest) while it stands and `walk` (or run, move) while the game moves it, going
   *   round: end them as they begin. Without an idle it stands as it was built;
   * - the clip of each move `act` asks for, once, then back to standing or walking. A longer one plays faster, to end
   *   within 1.2 seconds for an attack, 0.6 for a hit, 1 for a jump, 2 for a fall or a cheer and 1.5 for any other.
   *   `'die'` stays at its last frame until `'idle'`; another move that has a clip gets it up too, so ask a fallen
   *   figure for none. A move it has no clip of is the game's to make, with the place, turn and size of the stand-in.
   *
   * The place, turn and size of the stand-in itself stay the game's, whatever a clip says of them. The bones the clips
   * name are Wing's: each frame, after the game's update, one that no clip moves then goes back as it was built. Do not
   * turn them by hand or run a mixer of your own on them. For many of a kind, give each stand-in a copy of one rig that
   * is not in the world, `rig.root.clone(true)`, and the same clips.
   */
  readonly clips?: readonly WingClip3D[] | ((standIn: PlayThing3D) => readonly WingClip3D[] | null | undefined);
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
  /** False on a screen where pausing means nothing, such as a title or an end: Escape there is the game's own. */
  readonly pause?: boolean;
  /**
   * The game's front, its title: Wing adds Settings and Credits along its foot, and Continue when a save exists and
   * `resume` says how to go back into it, as `{ resume: (game, wing) => { load(wing.progress.load('auto')); void wing.scenes.goto('map'); } }`.
   */
  readonly front?: boolean | {
    readonly y?: number;
    /** The game supplies its own settings, credits and optional continue buttons, including their callbacks. */
    readonly customControls?: boolean;
    resume?(game: Game, wing: WingContext<Game>): void;
  };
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
  /**
   * The scope of the screen shown now: what is given to it with `use` is disposed, and its `signal` aborts, when the
   * player leaves the screen or Wing sets it up again (a change of language, a restart), before the screen's things
   * are taken away. Give it what a screen starts outside the engine (its own music, a timer of the page, a listener),
   * and pass its signal to `onTune`, `onTable` and `settings.onChange` for a listener of one screen. `game.scope`
   * lasts as long as the whole game.
   */
  readonly scope: Scope;
  list(): WingSceneSummary[];
}

/** The player's settings, saved for the next visit. */
export interface WingSettingsValues {
  /** Music volume, 0 to 1. */
  readonly music: number;
  /** Sound effects volume, 0 to 1. */
  readonly sfx: number;
  /** Voice volume, 0 to 1. */
  readonly voice: number;
  /** The language the game is shown in. */
  readonly language: 'zh' | 'en';
  /** Less shaking and fainter flashes (`game.reducedMotion`). */
  readonly calm: boolean;
}

export interface WingSettings {
  readonly values: WingSettingsValues;
  /** Changes settings, saves and applies them; volumes go in steps of 0.1. */
  set(patch: Partial<WingSettingsValues>): WingSettingsValues;
  /** Shows Wing's settings screen over the game, which waits until it closes. A changed language sets the screen up again. */
  open(): boolean;
  /**
   * Told after each change, with whether the language changed. Returns a function that stops listening; `signal`, as
   * `wing.scenes.scope.signal`, stops it too.
   */
  onChange(
    listener: (values: WingSettingsValues, change: { readonly languageChanged: boolean }) => void,
    options?: WingSubscriptionOptions
  ): () => void;
}

/** How a game's saves are kept: the version it writes, a new game's data, and the steps from older versions. */
export interface WingProgressOptions<T = Record<string, unknown>> {
  readonly version?: number;
  readonly defaults?: () => T;
  /** `migrations[n]` turns a save of version n into version n + 1. */
  readonly migrations?: Readonly<Record<number, (data: unknown) => unknown>>;
}

/** Saves in slots ('auto', 'slot1', …), each kept by version; a save that cannot be read is kept aside, not lost. */
export interface WingProgress {
  configure<T = Record<string, unknown>>(options: WingProgressOptions<T>): void;
  /** Saves an object in a slot; false when the storage refused. */
  save<T extends object>(slot: string, data: T): boolean;
  /** The save of a slot, brought to the current version, or null when the slot holds none. */
  load<T = Record<string, unknown>>(slot: string): T | null;
  has(slot: string): boolean;
  /** The slots that hold a save, the newest first. */
  list(): { readonly slot: string; readonly savedAt: number }[];
  /** The newest save, for a Continue button; null when there is none. */
  latest(): { readonly slot: string; readonly savedAt: number } | null;
  erase(slot: string): void;
}

/** The pause menu: Continue, Settings, the game's own items, and back to the first screen. */
export interface WingPause {
  /** False turns the pause menu off until it is set true again, or another screen is set up. */
  enabled: boolean;
  readonly paused: boolean;
  /**
   * Up to four items of the game's own, as `{ text: wing.text('save'), tap: () => save() }`, for the screen shown now.
   * Mark the game's own way back to its title `leave: true` (as `{ text: wing.text('saveExit'), leave: true, tap }`,
   * which saves and goes to the title): Wing then leaves out its own Title screen, which leaves without saving.
   */
  items(list: { readonly text: string; readonly leave?: boolean; tap(): void }[]): void;
  /**
   * What Escape and a pad's Start do first on the screen shown now: `handler` closes something of the game's own (a
   * sheet, a map, a card held up) and returns true, and the pause menu opens only when every handler returns false.
   * Use it rather than reading Escape in `update`. A modal `game.show` view of the game's own has Escape already.
   * The screen's handlers end with it; the function returned ends this one sooner.
   */
  back(handler: () => boolean): () => void;
  open(): boolean;
  close(): void;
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

/** A control's place in its screen's hierarchy: the one action to take next, the others, words alone, a warning. */
export type WingUiRole = 'primary' | 'secondary' | 'text' | 'danger';

/** The tokens of a game's look: colours by role (0xRRGGBB), sizes of words and buttons in stage units, the radius. */
export interface WingUiTokens {
  readonly palette: {
    readonly primary: number;
    readonly onPrimary: number;
    readonly secondary: number;
    readonly onSecondary: number;
    readonly danger: number;
    readonly onDanger: number;
    readonly surface: number;
    readonly onSurface: number;
    readonly muted: number;
  };
  readonly font: { readonly display: number; readonly title: number; readonly body: number; readonly caption: number };
  /**
   * The font of the game's words and of Wing's own screens, a CSS family list: Wing's sans faces for Latin letters
   * and Chinese unless the game sets its own. It is the game's `fontFamily`. `wing.ui.tokens` always gives it; a
   * game's own tokens may leave it out.
   */
  readonly fontFamily?: string;
  readonly radius: number;
  readonly height: { readonly primary: number; readonly secondary: number; readonly text: number };
}

/** Some of a game's tokens, each part optional. */
export interface WingUiTheme {
  readonly palette?: Partial<WingUiTokens['palette']>;
  readonly font?: Partial<WingUiTokens['font']>;
  /** A CSS font family list, such as `'Georgia, "Times New Roman", serif'`. */
  readonly fontFamily?: string;
  readonly radius?: number;
  readonly height?: Partial<WingUiTokens['height']>;
}

export interface WingUiButtonOptions {
  readonly x: number;
  readonly y: number;
  /** `secondary` unless given. */
  readonly role?: WingUiRole;
  readonly width?: number;
  readonly height?: number;
  /** The size of its words. */
  readonly size?: number;
  /** Where it is drawn: `game.ui` unless given. */
  readonly layer?: Sprite;
  readonly disabled?: boolean;
  /** What a press says while it is disabled. */
  readonly why?: string;
}

/** A button of `wing.ui`: its words can change, and it can be disabled with a reason. */
export interface WingUiButton {
  readonly role: WingUiRole;
  readonly sprite: Sprite;
  readonly disabled: boolean;
  readonly why: string;
  text: string;
  disable(why?: string): void;
  enable(): void;
  remove(): void;
}

/** The interface kit: the game's tokens, and controls that carry their place in a screen's hierarchy. */
export interface WingUi {
  /** Sets some of the tokens, which Wing's own screens take too, and returns them all. */
  theme(next?: WingUiTheme): WingUiTokens;
  readonly tokens: WingUiTokens;
  button(words: string, options: WingUiButtonOptions, onTap?: () => void): WingUiButton;
  /** A surface that groups what belongs together, its middle at (x, y). */
  panel(options?: {
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly tone?: 'surface' | 'raised';
    readonly layer?: Sprite;
  }): Sprite | null;
  /** A short message near the bottom of the screen, gone after a moment. */
  toast(words: string, options?: { readonly seconds?: number }): Sprite | null;
}

/** What Wing gives a game beside the engine's game: tuning, tables, scenes, saves and feedback effects. */
export interface WingContext<Game = PlayGame> {
  /** The released game's public EGS endpoints. No private credentials or preview tickets. */
  readonly egs?: Readonly<{ protocol: 1; lobbyUrl: string; sessionUrl: string; socketUrl: string }>;
  /** Bind before the first fixed step of each scene. Record resolved intents before applying them.
   * Restore and advance an isolated copy only. Drawing the copy must never save, send or mutate live rules. */
  readonly replay?: {
    bind<State, Action, Result>(adapter: {
      id: string;
      stepSeconds: number;
      capture(copy?: State): unknown;
      restore(data: unknown): State;
      advance(copy: State, intent: Action): Result;
      draw(copy: State, dt: number, events: Result): void;
      finish?(): void;
    }): (intent: Action) => void;
  };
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
  /** Subscribe to a named event emitted by an authored UI control. */
  onUiEvent(name: string, listener: (event: { widgetId: string; sceneId: string | null }) => void, options?: WingSubscriptionOptions): () => void;
  onTune(key: string, listener: (value: WingTuneValue) => void, options?: WingSubscriptionOptions): () => void;
  table<Row = Record<string, unknown>>(tableId: string, fallbackRows?: Row[]): Row[];
  onTable<Row = Record<string, unknown>>(
    tableId: string,
    listener: (rows: Row[]) => void,
    options?: WingSubscriptionOptions
  ): () => void;
  tag<Node extends object>(node: Node, meta?: WingEntityMeta): Node;
  /** Each call creates a separate actor. Reusing a slot name updates every live actor when its artwork changes. */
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
   * What a thing does now: `'attack'`, `'hit'`, `'die'`, `'jump'`, `'cheer'`, or a move of the game's own. A 3D
   * stand-in with `clips` plays its clip of that name; the game still animates one without. A model in its place plays
   * its clip of that name when it has one, and otherwise makes the move by itself: a lunge, a flinch, a fall, a hop.
   * `'die'` leaves a figure fallen until `'idle'`. Walking and standing come from how the stand-in moves. A 2D slot's
   * picture or skeleton plays its action, or its hurt.
   */
  act(thing: PlayThing3D | Sprite, action: string): void;
  /** Listen to the actual actor's animation markers. Time is in clip seconds. */
  onAnimationEvent(thing: Sprite, listener: (event: { name: string; clip: string | null; time: number; int: number; float: number; string: string }) => void, options?: WingSubscriptionOptions): () => void;
  /** Choose a skin. Returns true when applied. An early request is held until the rig loads. */
  setSkin(thing: Sprite, name: string): boolean;
  /**
   * Pin an Egret Bones attachment on this actor, overriding the slot's display keys. Use null to hide it,
   * or undefined to resume the current animation. Looks in the selected skin, then the default skin.
   * Returns true when applied. Requests during loading are held and return false.
   */
  setAttachment(thing: Sprite, slotName: string, attachmentName?: string | null): boolean;
  /**
   * Overlay one named Egret Bones expression while the current action continues. An optional positive
   * duration uses game seconds. Clear with null or omit the name to restore the underlying pose and wardrobe.
   * Returns true when applied. The last request during loading is held and returns false.
   */
  setExpression(thing: Sprite, name?: string | null, durationSeconds?: number): boolean;
  /**
   * Replace up to 32 ordered constraints, or clear with null. Path and IK targets use skeleton space.
   * Surface corners are top left, top right, bottom left, bottom right. Follow offsets use target-local axes.
   * This and the animation controls return true on application. During loading the last request is held and returns false.
   */
  setBoneConstraints(thing: Sprite, list: readonly WingBoneConstraint[] | null): boolean;
  /** Replace up to eight masked bone layers. Null clears them. Base actions own events and attachments. */
  setAnimationLayers(thing: Sprite, list: readonly WingAnimationLayer[] | null): boolean;
  /** Hold an exact base clip. Null restores automatic locomotion. Calling act also leaves this state. */
  setAnimationState(thing: Sprite, clip: string | null, options?: WingAnimationStateOptions): boolean;
  emitEvent(kind: string, label?: string, extra?: Record<string, unknown>): void;
  state(patch: Record<string, unknown>): void;
  readonly juice: WingJuice;
  readonly scenes: WingScenes<Game>;
  readonly save: WingSave;
  readonly commercial: WingCommercial;
  /** The player's settings: volumes, language and calm, saved and applied to the game and Wing's sounds. */
  readonly settings: WingSettings;
  /**
   * A word of the game in the language chosen, from the `strings` table of tables.json, rows `{ id, zh, en }`:
   * `wing.text('wave', { n: 3 })` fills `{n}`. A key without a row shows the key and is reported by playtests.
   */
  text(key: string, params?: Readonly<Record<string, string | number>>): string;
  /** The language the game is shown in now. */
  readonly language: 'zh' | 'en';
  /** Saves in versioned slots, with migrations, and the newest one for Continue. */
  readonly progress: WingProgress;
  /** The pause menu Escape and a pad's Start open, with the game's own items. */
  readonly pause: WingPause;
  /** Shows the credits: the `credits` table's rows `{ role, name }`, the art's makers and the engine. */
  credits(): boolean;
  /** The colours of Wing's own screens (pause, settings, credits), to match the game's. */
  theme(theme: {
    readonly panel?: number;
    readonly accent?: number;
    readonly onAccent?: number;
    readonly onPanel?: number;
  }): { readonly panel: number; readonly accent: number; readonly onAccent: number; readonly onPanel: number };
  /** The interface kit: the game's design tokens and controls that carry their place in a screen's hierarchy. */
  readonly ui: WingUi;
}

export interface WingPlayOptions extends Omit<PlayOptions, 'width' | 'height' | 'setup' | 'update'> {
  /** A pause button on the screen, for a phone: true at the top right, or where given. */
  readonly pauseButton?: boolean | { readonly x?: number; readonly y?: number };
  /**
   * In a WeChat or Douyin mini-game, take the whole window for `fit`, as in a page, and follow it when it changes.
   * `game.safe` then keeps clear of the platform's own button too. Without it the game keeps the shape of its design
   * and stands clear of that button. The game keeps the pixels a unit it started with, so a window that becomes much
   * longer or wider can have bars. It makes no difference in a page or an app.
   */
  readonly wholeWindow?: boolean;
  /** 960 unless given. */
  readonly width?: number;
  /** 540 unless given. */
  readonly height?: number;
  readonly setup?: (game: PlayGame, wing: WingContext<PlayGame>) => void | Promise<void>;
  readonly update?: (seconds: number, game: PlayGame, wing: WingContext<PlayGame>) => void;
}

export interface WingPlay3dOptions extends Omit<Play3DOptions, 'width' | 'height' | 'setup' | 'update'> {
  readonly pauseButton?: boolean | { readonly x?: number; readonly y?: number };
  /** For `wingPlay`. It has no effect here: in a mini-game a 3D game stands clear of the platform's own button. */
  readonly wholeWindow?: boolean;
  /** 960 unless given. */
  readonly width?: number;
  /** 540 unless given. */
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
