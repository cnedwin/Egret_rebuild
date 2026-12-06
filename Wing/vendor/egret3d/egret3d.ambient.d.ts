declare module '__egret_types_egret3d__/packages/engine/dist/web/play.d.ts' {
export { play, PlayText } from '__egret_types_egret3d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
export type { ScreenPin } from '__egret_types_egret3d__/packages/engine/dist/web/screen.d.ts';
export type { PlayActivationSource, PlayTapActivation, PlayViewActivation } from '__egret_types_egret3d__/packages/engine/dist/web/play/playActivation.d.ts';
export type { PlayBurstOptions, PlayButton, PlayButtonOptions, PlayGame, PlayImageOptions, PlayKeys, PlayMusic, PlayMotion, PlayOptions, PlayPin, PlayPinOptions, PlayUiScale, PlayPointer, PlayPointerLockOptions, PlayPointerLockResult, PlaySfx, PlayTextOptions, PlayTiles, PlayTilesOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
export { PlayBar, verticalPlayWords, wrapPlayWords } from '__egret_types_egret3d__/packages/engine/dist/web/play/playWidgets.d.ts';
export type { PlayBarOptions, PlayMenuOptions, PlaySayOptions, PlayToastOptions, PlayToastPlacement, PlayToastHandle } from '__egret_types_egret3d__/packages/engine/dist/web/play/playWidgets.d.ts';
export { SFX_PRESETS, isSfxRecipe, synthesizeSfx } from '__egret_types_egret3d__/packages/engine/dist/web/play/playSfx.d.ts';
export { MUSIC_MOODS, MUSIC_PARTS, composeMusic, musicMix } from '__egret_types_egret3d__/packages/engine/dist/web/play/playMusic.d.ts';
export type { MusicMood, MusicOptions, MusicPart, MusicPiece } from '__egret_types_egret3d__/packages/engine/dist/web/play/playMusic.d.ts';
export type { PlayFloatingStickOptions, PlayStickOptions, PlayTouchButtonOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playTouch.d.ts';
export type { SfxRecipe, SfxTone, SfxWave } from '__egret_types_egret3d__/packages/engine/dist/web/play/playSfx.d.ts';
export type { PlayViewEditOptions, PlaySelectChoice, PlaySelectOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playView.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/BrowserPlay.d.ts' {
import { Sprite } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { DisplayObject, Engine, Graphics, Motion, Scope } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { Random } from '__egret_types_egret3d__/packages/engine/dist/kit.d.ts';
import type { BrowserGamepadInput } from '__egret_types_egret3d__/packages/engine/dist/web/gamepad.d.ts';
import type { ScreenPin } from '__egret_types_egret3d__/packages/engine/dist/web/screen.d.ts';
import type { BrowserGame, BrowserGameBackend, BrowserGameOptions, BrowserGameWarning } from '__egret_types_egret3d__/packages/engine/dist/web/game.d.ts';
import { PlayText } from '__egret_types_egret3d__/packages/engine/dist/web/play/playText.d.ts';
import type { PlayTextOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playText.d.ts';
import type { PlayStickOptions, PlayTouchButtonOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playTouch.d.ts';
import type { PlayTiles, PlayTilesOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playOverlap.d.ts';
import type { PlayMusic, PlaySfx } from '__egret_types_egret3d__/packages/engine/dist/web/play/playAudio.d.ts';
import type { PlayBar, PlayBarOptions, PlayMenuOptions, PlaySayOptions, PlayToastOptions, PlayToastHandle } from '__egret_types_egret3d__/packages/engine/dist/web/play/playWidgets.d.ts';
import type { PlayConfirmOptions, PlayHint, PlayHints, PlayLoadingOptions, PlaySelectChoice, PlaySelectOptions, PlayView, PlayViewOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playView.d.ts';
import type { Badges, CompactOptions, Request } from '__egret_types_egret3d__/packages/engine/dist/web/play/viewParts.d.ts';
import type { ViewDescription } from '__egret_types_egret3d__/packages/engine/dist/web/view.d.ts';
import type { UiSemantics } from '__egret_types_egret3d__/packages/engine/dist/semantics.d.ts';
import type { GestureDrag, GesturePinch, GesturePoint, GestureSwipe } from '__egret_types_egret3d__/packages/engine/dist/web/gestures.d.ts';
import type { PlayTapActivation } from '__egret_types_egret3d__/packages/engine/dist/web/play/playActivation.d.ts';
/** The size on the screen that play's views keep: at least `min` and at most `max` CSS pixels a unit of theirs. */
export interface PlayUiScale {
    readonly min?: number;
    readonly max?: number;
}
/** What a node is pinned to: the safe part, unless given, or the whole screen. */
export interface PlayPinOptions {
    readonly area?: 'safe' | 'screen';
}
/** A node held against the edges of the screen: `set` holds it otherwise, `dispose` lets it go. */
export interface PlayPin {
    readonly pin: ScreenPin;
    set(pin: ScreenPin): void;
    dispose(): void;
}
/** A whole small game to start: its size and background, where it goes on the page, its setup and update, its seed, backend and save key. */
export interface PlayOptions {
    /**
     * The size of the stage, in the game's own units: whole numbers above 0. The canvas is scaled to fit, and this much
     * of the stage is always shown whole.
     */
    readonly width: number;
    readonly height: number;
    /**
     * `'contain'` unless given: the stage is `width` × `height`, with bars where the window is of another shape.
     * `'expand'`: the same scale, and the stage reaches to the edges of the window, so `game.screen` is larger than
     * `width` × `height` on two sides. `(0, 0)` stays the corner of the design, so a game laid out for its size stays in
     * the middle; place what belongs at an edge from `game.screen` or `game.safe`, in `arrange`. `'fixedWidth'`,
     * `'fixedHeight'`, `'fixedNarrow'` and `'fixedWide'` fill the window as the stage scale modes of Egret 5 did; with
     * them `game.screen` may be smaller than the design on one side (see `planScreen` of `@egret/engine/web/screen`).
     */
    readonly fit?: 'contain' | 'expand' | 'fixedWidth' | 'fixedHeight' | 'fixedNarrow' | 'fixedWide';
    /**
     * When true, a game unit covers a whole number of the device's pixels, the canvas is drawn at a pixel a unit and
     * enlarged without smoothing, and what that leaves of the window is bars: for pixel art. `pixelRatio` is then 1.
     * Only for a canvas of play's own. False unless given.
     */
    readonly wholeScale?: boolean;
    /**
     * Keeps the views of `game.show`, `confirm`, `hints` and `loading` within a size on the screen, apart from the
     * game: `min` and `max` CSS pixels a unit of theirs. Where the screen shows the game at less than `min` pixels a
     * unit (a large design on a small phone) the views are drawn larger, and above `max` (a phone design on a desktop)
     * smaller; `game.uiScale` is how much. Views drawn at the game's own scale unless given.
     */
    readonly uiScale?: PlayUiScale;
    /**
     * The stage while the window is taller than it is wide: whole numbers above 0. `width` and `height` then follow the
     * window's shape, and `arrange` is called when it turns.
     */
    readonly portrait?: {
        readonly width: number;
        readonly height: number;
    };
    /**
     * What covers the edges of the window, in CSS pixels: a notch, rounded corners, a home bar. The page's own
     * `safe-area-inset` values unless given, which a page has when its viewport meta tag says `viewport-fit=cover`.
     */
    readonly insets?: {
        readonly top: number;
        readonly right: number;
        readonly bottom: number;
        readonly left: number;
    };
    /**
     * Places what depends on the size and shape of the screen: called after `setup`, and again whenever the window
     * changes size, the phone turns or the safe part moves. Move things here; make them in `setup`.
     */
    readonly arrange?: (game: PlayGame) => void;
    /**
     * A semantic tree from `createUiSemantics` of `@egret/engine/ui/semantics`. Views of the game add what they hold
     * to it, and it is published at the end of every frame: a tester of `@egret/engine/ui/testing` then finds their
     * parts by name, and `@egret/engine/web/semantics` shows them to assistive technology.
     */
    readonly semantics?: UiSemantics;
    /** What a frame is cleared to. Black unless given. */
    readonly background?: number;
    /** Clears a frame to nothing, so that what the page has under the canvas shows through. `background` is then not drawn. */
    readonly transparent?: boolean;
    /** Where the canvas goes. Without it the game fills the window. */
    readonly parent?: HTMLElement;
    /** A canvas of the page to draw on, as it is placed there. Without it one is made and fitted. */
    readonly canvas?: HTMLCanvasElement;
    /** Omitted: enable built-in sound when the host provides Web Audio. True requires it; false skips the context and sound preparation. */
    readonly audio?: boolean;
    /** Builds the game. Updates begin when it has returned, or when the promise it returns has resolved. */
    readonly setup?: (game: PlayGame) => void | Promise<void>;
    /** One step of the game, with the seconds since the step before. */
    readonly update?: (seconds: number, game: PlayGame) => void;
    /** Presentation-only work after a wanted frame passes the Host pending-frame check. */
    readonly beforeRender?: BrowserGameOptions['beforeRender'];
    /** Presentation work after Play's primary 2D submission or retention, on the same browser turn. */
    readonly afterFrame?: BrowserGameOptions['afterFrame'];
    /** Optional bounded retry policy for render failures; does not retry the simulation update. */
    readonly renderRetry?: BrowserGameOptions['renderRetry'];
    /** Observes CPU phases and the outcome of each actual Play browser callback without changing the loop. */
    readonly onFrameTiming?: BrowserGameOptions['onFrameTiming'];
    /**
     * Continuous draws each display frame (the default). On-demand retains a static 2D frame until the scene, input
     * or canvas size changes. The clock and update still run on each display frame.
     */
    readonly renderMode?: 'continuous' | 'on-demand';
    /** Opt-in budget for Canvas label and paragraph work; omitted keeps the existing immediate path. */
    readonly textWorkBudgetMs?: number;
    /** With a text budget, pace new Canvas jobs only while this predicate returns true. */
    readonly textWorkBudgetWhen?: () => boolean;
    /** Told of what stopped the game. Without it the failure is thrown where the console shows it. */
    readonly onError?: (error: unknown) => void;
    /**
     * Told of what the game should know before it shows: a frame near its limit of images, a frame not drawn for holding
     * more, words that could not be drawn. Without it they are not told; the engine writes nothing to the console.
     */
    readonly onWarning?: (warning: BrowserGameWarning) => void;
    /** The seed of `game.random`. A different one each time unless given. */
    readonly seed?: number | string;
    /** `'auto'` unless given. */
    readonly backend?: 'auto' | BrowserGameBackend;
    /** WebGL2-only 2D batching policy: 'multi-page' by default; 'single-page' skips the paged shader at startup,
     * keeping draw order and effects but potentially submitting more draws. Ignored on WebGPU. */
    readonly webgl2PageBatching?: BrowserGameOptions['webgl2PageBatching'];
    /** WebGL2-only 2D sampling policy: 'exact' by default; 'hardware' uses GPU SRGB8_ALPHA8 textures and TMU filtering. */
    readonly webgl2Sampling?: BrowserGameOptions['webgl2Sampling'];
    /** Opt into explicit retained GPU backgrounds, on WebGL2 or WebGPU (game.browser.staticLayers). */
    readonly staticLayers?: boolean;
    /** Render pixels per stage unit. Layout, input and semantic bounds stay in stage units. */
    readonly pixelRatio?: number;
    /**
     * How translucent things mix with what is under them. `'srgb'` unless given: as a 2D canvas and Egret 5 mix
     * them, so a white at 10% over a dark ground is a faint white. `'linear'` mixes light as it is, as the engine
     * does by default; translucent light colours then look stronger.
     */
    readonly blendSpace?: 'linear' | 'srgb';
    /** Under what name `game.save` keeps its values in the page's storage. The page's path unless given. */
    readonly saveKey?: string;
    /**
     * Less motion for a player who asks for it: shakes are left out and flashes are faint. The system's
     * `prefers-reduced-motion` unless given, followed as the player changes it; `game.reducedMotion` changes it later.
     */
    readonly reducedMotion?: boolean;
}
export { PlayText } from '__egret_types_egret3d__/packages/engine/dist/web/play/playText.d.ts';
export type { PlayTextOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playText.d.ts';
export type { PlayLoop, PlayMusic, PlaySfx } from '__egret_types_egret3d__/packages/engine/dist/web/play/playAudio.d.ts';
export type { PlayTiles, PlayTilesOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playOverlap.d.ts';
type PlayGamepad = BrowserGamepadInput['input']['pads'][number];
/** The keyboard of a play game: what is held, pressed and released, and axes from the arrow and WASD keys. */
export interface PlayKeys {
    /** Own a browser shortcut only when the given gameplay predicate is true; release the returned registration. */
    claim(name: string, when: () => boolean): () => void;
    /** Whether any of the keys is held. A key is `'left'`, `'right'`, `'up'`, `'down'`, `'space'`, `'enter'`, `'escape'`, `'shift'`, a letter, a digit, or a `KeyboardEvent.code`. */
    down(...keys: string[]): boolean;
    /** Whether any of the keys went down since the last update. */
    pressed(...keys: string[]): boolean;
    /** Whether any of the keys came up since the last update. */
    released(...keys: string[]): boolean;
    /**
     * The arrows and WASD as a direction: x and y from -1 to 1, y down, of length 1 at most. The left stick of a
     * gamepad counts as well, as far as it is pushed.
     */
    axis(): {
        x: number;
        y: number;
    };
    /** The right stick of a gamepad, for looking or aiming: x and y from -1 to 1, y down; 0 and 0 without one. */
    look(): {
        x: number;
        y: number;
    };
    /**
     * The first connected pad from Play's latest successful active sample, or undefined without one.
     * Read its raw axis and trigger values without polling again. This read-only live face represents
     * hardware, not UI routing: use `pressed`/`down` on PlayKeys for routed digital commands.
     */
    gamepad(): PlayGamepad | undefined;
}
/** The pointer of a play game: where it is, what it pressed, swipes, wheel and pointer lock. */
export interface PlayPointerLockOptions {
    /** Opt into raw, unadjusted movement when the browser supports it. */
    readonly unadjustedMovement?: boolean;
    /** Cancel a pending acquisition, without falling back to another request. */
    readonly signal?: AbortSignal;
}
export interface PlayPointerLockResult {
    readonly status: 'locked' | 'denied' | 'canceled' | 'unavailable';
}
export interface PlayPointer {
    /** Where the mouse, pen or finger is, on the stage. It follows the mouse whether or not a button is held. */
    readonly x: number;
    readonly y: number;
    /** Whether a button or a finger is down. */
    readonly down: boolean;
    /** Whether it went down, or came up, since the last update. */
    readonly pressed: boolean;
    readonly released: boolean;
    /** Mouse buttons on this surface, in the browser bitmask (1 primary, 2 secondary, 4 auxiliary). */
    readonly buttons: number;
    /** Mouse button bits that went down or up since the last update. */
    readonly pressedButtons: number;
    readonly releasedButtons: number;
    /** The way of a swipe that ended since the last update. */
    readonly swipe: 'left' | 'right' | 'up' | 'down' | undefined;
    /** Whether the pointer is over what a sprite draws, taken as an upright box. */
    over(node: DisplayObject): boolean;
    /**
     * How far the mouse moved since the last update, in pixels of the screen: for looking about with the mouse. It
     * goes on counting at the edge of the screen while the pointer is locked.
     */
    readonly dx: number;
    readonly dy: number;
    /**
     * Hides the cursor and keeps the mouse to the game, for looking about. A browser allows it only after a click, so
     * call it from a tap or from an update where `pressed` is true; Escape gives the mouse back.
     */
    lock(options?: PlayPointerLockOptions): Promise<PlayPointerLockResult>;
    /** Whether this surface is awaiting a native lock result. */
    readonly lockPending: boolean;
    /** Cancels a pending acquisition and gives the mouse back. */
    unlock(): void;
    /** Whether the pointer is locked to the game. */
    readonly locked: boolean;
    /** The turn of the mouse wheel since the last update: above 0 towards the user. */
    readonly wheel: number;
}
/** A tween of `game.tween`: a motion that can be waited for. */
export type PlayMotion<T extends object> = Motion<T> & {
    /** Resolves when the motion has finished or been stopped: `await game.tween(s).to({ x: 9 }, 0.2).done`. */
    readonly done: Promise<void>;
};
/** An image to show: where, how large, whether smoothed, and its layer. */
export interface PlayImageOptions {
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly smooth?: boolean;
    readonly layer?: 'ui' | 'world' | Sprite;
}
/** A button to show: where, how large, its colors, text size and layer. */
export interface PlayButtonOptions {
    readonly x: number;
    readonly y: number;
    /** 160 by 44 unless given. */
    readonly width?: number;
    readonly height?: number;
    readonly color?: number;
    readonly textColor?: number;
    /** The height of the letters; 0.45 of the button's height unless given. */
    readonly size?: number;
    /** `game.ui` unless given. */
    readonly layer?: Sprite;
}
/** A button: a sprite whose middle is at (x, y), with its words in `label`. */
export type PlayButton = Sprite & {
    readonly label: PlayText;
};
/** A burst of particles: its color and count, how fast and how long they fly, their size and gravity. */
export interface PlayBurstOptions {
    readonly color?: number;
    /** How many pieces; 12 unless given. */
    readonly count?: number;
    /** How fast they fly, in units a second; 160 unless given. */
    readonly speed?: number;
    /** How long they last, in seconds; 0.5 unless given. */
    readonly life?: number;
    /** Their radius; 3 unless given. */
    readonly size?: number;
    /** How hard they fall, in units a second each second; 0 unless given. */
    readonly gravity?: number;
}
/**
 * The listener the Engine is given for a tap. A listener of the Engine runs to its end and returns nothing, and one
 * that returns a promise is refused, which ends pointer input; so what the game's function returns is not handed on.
 * When it is a promise, as an `async` function returns, its failure is told as the function's own would be.
 */
export function tapListener(callback: () => unknown, fail: (cause: unknown) => void): () => void;
/** What a sprite does with gestures. Places are in the game's units; `localX` and `localY` are the sprite's own. */
export interface PlayGestures {
    readonly doubleTap?: (at: GesturePoint) => void;
    /** A still press of half a second. */
    readonly hold?: (at: GesturePoint) => void;
    /** A press that moved: `phase` is `'start'`, `'move'`, `'end'` or `'cancel'`; `dx`, `dy` the step and `totalX`, `totalY` all of it. */
    readonly drag?: (drag: GestureDrag) => void;
    /** A drag that ended fast: its `direction`, `speed` and how far it went. */
    readonly swipe?: (swipe: GestureSwipe) => void;
    /** Two fingers: `scale` against how far apart they started, `rotation` in degrees, and their middle. */
    readonly pinch?: (pinch: GesturePinch) => void;
}
/** Drag and drop: what can be dragged, and where it can be let go. Each registration returns its removal. */
export interface PlayDragAndDrop<T> {
    /** A sprite whose `data()` is carried, and a picture of it, made by `ghost(data)`, that follows the finger. */
    source(node: DisplayObject, options: {
        readonly data: () => T | undefined;
        readonly ghost?: (data: T) => DisplayObject;
    }): () => void;
    /** A sprite that takes what is let go over it; the innermost of several does. */
    target(node: DisplayObject, options: {
        readonly drop: (data: T) => void;
        readonly accepts?: (data: T) => boolean;
        readonly hover?: (data: T, over: boolean) => void;
    }): () => void;
    /** What is being dragged now, if anything. */
    readonly dragging: T | undefined;
}
/** Everything a small game is given: its world, UI and view, keys and pointer, sound and random numbers, and calls that make, move, test and time things. */
export interface PlayGame {
    /** Requests a draw on the next display frame in on-demand mode. Use it for data outside the display tree. */
    invalidate(): void;
    /** The size of the design: `width` × `height` as given, or the portrait size while the window is taller than wide. */
    readonly width: number;
    readonly height: number;
    /** `'portrait'` while the window is taller than it is wide, `'landscape'` otherwise. */
    readonly orientation: 'landscape' | 'portrait';
    /**
     * What the window shows, in the game's units: `(0, 0, width, height)` with `fit: 'contain'`; with `'expand'` it
     * reaches past the design to the edges, so `screen.x` is below 0 on a wider window. The `ui` layer's units.
     */
    readonly screen: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    };
    /**
     * The part of `screen` that no notch, rounded corner or home bar covers: where buttons, scores and messages go.
     * Boxes of words, menus, notices and touch controls are placed in it.
     */
    readonly safe: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    };
    /** Seconds of play so far: it stands still while the game is paused or stopped by `hitStop`. */
    readonly time: number;
    /** The layer the game is drawn in. It moves with `view` and shakes. */
    readonly world: Sprite;
    /** A layer over the world that stays put: scores, buttons, messages. */
    readonly ui: Sprite;
    /** Which part of the world is seen: the world's point (`view.x`, `view.y`) is drawn at the stage's corner. */
    readonly view: {
        x: number;
        y: number;
    };
    readonly keys: PlayKeys;
    readonly pointer: PlayPointer;
    readonly sfx: PlaySfx;
    /** Random numbers that repeat for the same `seed`: `int(1, 6)`, `range(0, 1)`, `chance(0.25)`, `pick(list)`. */
    readonly random: Random;
    /** 1 as played; 0.5 is slow motion. */
    timeScale: number;
    /** A new sprite in the world (or in `layer`), with what `draw` draws in it. */
    sprite(draw?: (graphics: Graphics) => void, layer?: Sprite): Sprite;
    /** A filled rectangle whose middle is at (x, y), in the world or in `layer`. */
    rect(x: number, y: number, width: number, height: number, color: number, layer?: Sprite): Sprite;
    /** A filled circle whose middle is at (x, y), in the world or in `layer`. */
    circle(x: number, y: number, radius: number, color: number, layer?: Sprite): Sprite;
    /** A button with words on it, in the `ui` layer. `onTap` is called when it is tapped or clicked. */
    button(words: string, options: PlayButtonOptions, onTap: () => void): PlayButton;
    /** Puts a sprite in front of the others of its layer. Sprites are otherwise drawn in the order they were made. */
    toFront(node: DisplayObject): void;
    /** A line of text. It appears a moment after it is made; nothing has to wait for it. */
    text(text: string | number, options?: PlayTextOptions): PlayText;
    /** Takes a sprite off the stage and ends it. */
    remove(node: DisplayObject): void;
    /**
     * Calls a function when the sprite is tapped or clicked. A sprite with children and no hit area of its own is hit
     * anywhere in its bounds, its children's drawing included, as they move; a sprite with no children is hit on what it
     * draws, as before. With `name`, the sprite is also a button of that name in the semantic tree of `semantics`: where
     * it is drawn, hidden while it is not shown, gone with it, and activating it there taps it. The optional callback
     * argument tells its source, target, stage/local pointer coordinates, and can stop propagation.
     */
    onTap(node: DisplayObject, callback: (activation: PlayTapActivation) => void, options?: {
        readonly name?: string;
    }): void;
    /**
     * A place in the game's units (those of `pointer.x` and `.y` and of the `ui` layer) as a place on the stage, as
     * `localToGlobal` gives it and hover events tell it. With `fit: 'expand'` the two differ by where the design is.
     */
    toStage(x: number, y: number): {
        x: number;
        y: number;
    };
    /** A place on the stage as a place in the game's units: the other way from `toStage`. */
    fromStage(x: number, y: number): {
        x: number;
        y: number;
    };
    /**
     * Long presses, double taps, drags, swipes and two-finger pinches on a sprite, each told once. A press that is
     * a drag or a long press is no tap. Returns a function that stops them.
     */
    gestures(node: DisplayObject, handlers: PlayGestures): () => void;
    /** Drag and drop: the dragged sprite stays put while a picture of it follows the finger, over everything. */
    dragAndDrop<T>(): PlayDragAndDrop<T>;
    /**
     * Shows a screen described as data, drawn on the ui layer in a skin and placed in the safe part of the screen
     * again whenever it changes. `bind` names the parts that follow `state`, read every frame, or answer a press.
     */
    show<S>(description: ViewDescription, options?: PlayViewOptions<S>): PlayView<S>;
    /** Whether what two sprites draw overlaps, taken as upright boxes. `shrink` takes that much off every side of both. */
    overlaps(a: DisplayObject, b: DisplayObject, shrink?: number): boolean;
    /** The first of the sprites that overlaps `a`, or undefined. */
    hits<T extends DisplayObject>(a: DisplayObject, others: readonly T[], shrink?: number): T | undefined;
    /** Every one of the sprites that overlaps `a`. */
    hitsAll<T extends DisplayObject>(a: DisplayObject, others: readonly T[], shrink?: number): T[];
    /**
     * How far to move `a` so that it no longer overlaps `b`, by the shorter way out: `{ x, y }`, one of them 0, or
     * undefined when they do not overlap. A `y` below 0 means `a` was pushed up, onto `b`.
     */
    pushOut(a: DisplayObject, b: DisplayObject): {
        x: number;
        y: number;
    } | undefined;
    /** Whether the middles of what two sprites draw are within `distance` of each other: a test of circles. */
    near(a: DisplayObject, b: DisplayObject, distance: number): boolean;
    /**
     * A map of tiles from rows of characters, drawn as one sprite: `game.tiles(['#####', '#...#', '#####'], { size: 32 })`.
     * `#` is solid unless `solid` says which characters are; `colors` gives each character its colour.
     */
    tiles(rows: readonly string[], options?: PlayTilesOptions): PlayTiles;
    /** The colour a fraction `t` of the way from `a` to `b`, both `0xRRGGBB`: `game.mix(0x000000, 0xffffff, 0.5)`. */
    mix(a: number, b: number, t: number): number;
    /** Moves numbers of an object over time: `game.tween(s).to({ x: 100, alpha: 0 }, 0.3, 'quadOut')`. It starts by itself. */
    tween<T extends object>(target: T): PlayMotion<T>;
    /** Calls a function once, after seconds of play. The function returned calls it off. */
    after(seconds: number, callback: () => void): () => void;
    /** A promise that resolves after seconds of play: `await game.wait(0.3)`. */
    wait(seconds: number): Promise<void>;
    /** Calls a function again and again, seconds of play apart. The function returned ends it. */
    every(seconds: number, callback: () => void): () => void;
    /** Whether shakes are left out and flashes faint, for a player who asks for less motion. A settings menu may change it. */
    reducedMotion: boolean;
    /** Shakes the world by up to `amount` units for `seconds`. Nothing while `reducedMotion` is on. */
    shake(amount?: number, seconds?: number): void;
    /** Covers the stage with a colour that fades away over `seconds`; faintly while `reducedMotion` is on. */
    flash(color?: number, seconds?: number): void;
    /** Stops play for a moment, as a hard hit does: no updates and no timers for `seconds`. */
    hitStop(seconds?: number): void;
    /** Throws pieces out from a point of the world. */
    burst(x: number, y: number, options?: PlayBurstOptions): void;
    /** Keeps a value in the page's storage, as JSON, and reads one back. */
    save(key: string, value: unknown): void;
    load<T>(key: string, fallback: T): T;
    /** Stops updates and timers; `update` is not called while paused. The keys and the pointer can still be asked from a tap or a timer of the page. */
    pause(): void;
    resume(): void;
    readonly paused: boolean;
    /**
     * Starts the game again: everything in the world and the `ui` layer is removed, timers and tweens are called
     * off, and `setup` runs again. Concurrent requests share one promise. Updates resume on success; a failed setup can be retried.
     */
    restart(): Promise<void>;
    /**
     * A picture from an address (a PNG beside the page, say), its middle at `x`, `y`, scaled to `width` and `height`.
     * Given one of the two, it keeps its shape; given neither, its own size. It is smooth, and drawn from its smaller
     * copies when small, unless `smooth: false`, which keeps every texel sharp, for pixel art. It goes on the world
     * layer unless given another, and is a sprite to move, turn, fade and remove.
     */
    image(url: string, options?: PlayImageOptions): Promise<Sprite>;
    /** A bar of health, time or power, on the ui layer unless given another; set its `value` and it slides there. */
    bar(options: PlayBarOptions): PlayBar;
    /** A short notice at the top of the stage that fades after `seconds`; several stack. */
    toast(words: string, options?: PlayToastOptions): PlayToastHandle;
    /**
     * A box of words at the bottom of the stage, shown letter by letter, with a name above it when `who` is given. A
     * press of Space, Enter or Z or a tap shows the rest, and another closes it. With `choices` it gives the index of
     * the answer chosen by the arrows and Enter or by a tap; without, it gives undefined. Boxes asked for while one is
     * open wait their turn. A restart closes it, and the promise is then not answered.
     */
    say(words: string, options?: PlaySayOptions): Promise<number | undefined>;
    /** A list to choose from in the middle of the stage, with a title when given; it gives the index chosen. */
    menu(items: readonly string[], options?: PlayMenuOptions): Promise<number>;
    /** Whether a box of words, a menu or a question of `confirm` is open: an update can then leave the game alone. */
    readonly asking: boolean;
    /**
     * What the player used last: `'keyboard'`, `'gamepad'`, `'touch'` or `'mouse'`. Before any input, `'touch'` on a
     * screen whose main pointer is a finger and `'keyboard'` elsewhere.
     */
    readonly device: 'keyboard' | 'gamepad' | 'touch' | 'mouse';
    /**
     * Asks a question with two buttons over everything else, one at a time: true for `yes`, false for `no`.
     * Enter, Space and a pad's A activate the focused action, initially Yes when available. Escape and B answer no.
     */
    confirm(question: string, options?: PlayConfirmOptions): Promise<boolean>;
    /** A scrollable native modal of valued choices; Escape, Back or Cancel resolves undefined. */
    select<T extends string | number>(choices: readonly PlaySelectChoice<T>[], options?: PlaySelectOptions<T>): Promise<T | undefined>;
    /** True while a named view part has a browser-native editing session. */
    readonly editing: boolean;
    /**
     * A bar at the bottom of the safe part naming what keys do, in the words of what the player uses: `Space Jump` on a
     * keyboard, `A Jump` on a pad, and `touch` words on a touch screen. It changes when the player changes.
     */
    hints(list: readonly PlayHint[]): PlayHints;
    /**
     * Holds a node against the edges of `game.safe`, or of `game.screen` with `area: 'screen'`: `{ right: 16, top: 16 }`
     * for a score, `{ bottom: 12, centerX: 0 }` for a bar. Its box, children included, is placed now, and again when
     * the screen changes or the box changes size; between, the game may move it. For nodes of the `ui` layer.
     */
    pin(node: DisplayObject, pin: ScreenPin, options?: PlayPinOptions): PlayPin;
    /**
     * How much larger than the game's units the views of `game.show`, `confirm`, `hints` and `loading` are drawn now:
     * 1 without `uiScale`, and otherwise what keeps them within its pixels on this screen.
     */
    readonly uiScale: number;
    /**
     * Shows `Loading 3 / 10` and a bar over everything while promises, or functions that return them, finish; gives
     * what they gave, in order. Functions run `atOnce` at a time. A failure closes it and is thrown.
     */
    loading<T>(tasks: readonly (Promise<T> | (() => T | Promise<T>))[], options?: PlayLoadingOptions): Promise<T[]>;
    /** Red dots that add up: `badges.set('mail/system', 3)` shows 3 on `mail` too. Bind them to parts with `badge`. A restart clears them. */
    readonly badges: Badges;
    /** A number written short: 12.3K, 4.5M; with `{ locale: 'zh' }` 1.2万, 3.4亿. The page's language unless given. */
    compact(value: number, options?: CompactOptions): string;
    /** Wraps what a button sends so it is sent once at a time: `run()`, and `busy`, `result` and `error` to show. */
    request<A extends unknown[], R>(send: (...args: A) => R | Promise<R>): Request<A, R>;
    /**
     * A stick on the glass, near the bottom left unless placed, that counts in `keys.axis()`. It is shown once a finger
     * has touched the stage, or at once with `always`. Set `floating.area` to start at each admitted fresh touch.
     */
    touchStick(options?: PlayStickOptions): Sprite;
    /** A round button on the glass that holds a key while a finger is on it: `keys.down('space')` sees it. */
    touchButton(words: string, options: PlayTouchButtonOptions): Sprite;
    /** Music made in code, in a mood, whose parts come in as `intensity` rises. */
    readonly music: PlayMusic;
    /** The game `play` is built on: its Engine, scope, loop and input, for what this entry does not cover. */
    readonly browser: BrowserGame;
    readonly engine: Engine;
    readonly scope: Scope;
    readonly canvas: HTMLCanvasElement;
    /** Ends the game and takes away the canvas `play` made. */
    dispose(): Promise<void>;
}
/** Internal companion admission. A setup or restart remains pending through arrange and cleanup. */
export function playSetupReady(game: PlayGame): boolean;
/**
 * Where the pointer of a game of `play` last went down, on its stage; undefined for a game `play` did not make. A
 * mouse can move on between a press and the next update, so what is found at that update is found where it went down.
 */
export function playPressOrigin(game: PlayGame): {
    readonly x: number;
    readonly y: number;
} | undefined;
/** Starts a game in the page. See the guide `play.md`. */
export function play(options: PlayOptions): Promise<PlayGame>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/index.d.ts' {
export { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
export type { EngineOptions } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
export type { GameClockOptions, GameClockState, GameClockTick, GameClockHandler, GameClock, GameClockSubscription } from '__egret_types_egret3d__/packages/engine/dist/time/gameClockTypes.d.ts';
export type { Tween, TweenState, TweenOptions, TweenEasing } from '__egret_types_egret3d__/packages/engine/dist/time/tweenTypes.d.ts';
export type { AssetGroup, AssetGroupState, AssetGroupOptions } from '__egret_types_egret3d__/packages/engine/dist/assets/assetGroupTypes.d.ts';
export { createEngine } from '__egret_types_egret3d__/packages/engine/dist/core/createEngine.d.ts';
export { createEngineForProfile } from '__egret_types_egret3d__/packages/engine/dist/core/createEngineForProfile.d.ts';
export { animate } from '__egret_types_egret3d__/packages/engine/dist/time/motion.d.ts';
export type { Motion, MotionEasing, MotionEasingName, MotionState } from '__egret_types_egret3d__/packages/engine/dist/time/motion.d.ts';
export { describeErrorCode, setErrorLanguage, getErrorLanguage } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { ErrorLanguage } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export { CancellationController, EgretError, Event, createEventType, EventDispatcher, DisplayObject, DisplayObjectContainer, Scope, Stage } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { EgretErrorOptions, EventType, EventTypeOptions, EventPhase, EventListenerOptions, ScopeState } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { CoordinateQueryOptions } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { BoundsQueryOptions } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { HitTestOptions } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { Point2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export type { CancellationListener, CancellationSignal, Disposable, Releasable, ScopeValue, Diagnostic, DiagnosticHandler, HostAdapter } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export { AssetManager, AssetLease, createAssetType, createAssetRef } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { AssetProvider, AssetAcquireOptions, AssetLoadContext, AssetType, AssetRef } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export { Sprite, Graphics, Shape, Point, Rectangle, Matrix } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { RectangleLike, MatrixLike } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export { createTimer, after } from '__egret_types_egret3d__/packages/engine/dist/time/timer.d.ts';
export { gameDragRuntime } from '__egret_types_egret3d__/packages/engine/dist/input/gameDragDrop.d.ts';
export type { DropTarget, DragSource, DragAndDropOptions, DragAndDrop } from '__egret_types_egret3d__/packages/engine/dist/input/gameDragDrop.d.ts';
export type { Timer, Delayed } from '__egret_types_egret3d__/packages/engine/dist/time/timer.d.ts';
export type { Matrix2D, Rectangle2D, ClipRectangle2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export { IMAGE_LIMITS_2D, createImageData2D, isImageData2D, copyImageData2DPixels } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export type { ImageData2DInput, ImageData2D, TextureRegion2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export { createTexturedGeometry2D, isTexturedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export type { TexturedFloatArray2D, TexturedIndexArray2D, TexturedGeometry2DInput, TexturedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export { createSharedMaterial2D, createSharedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export type { SharedMaterialInput2D, SharedMaterial2D, SharedFloatArray2D, SharedIndexArray2D, SharedGeometryInput2D, SharedGeometry2D, TextureViewRegionInput2D, TextureViewRegion2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export { SHARED_FRAME_PROFILE_2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export type { SharedFrameProfile2D, SharedOutputAlpha2D, SharedBlendSpace2D, SharedFrameOptions2D, SharedPage2D, SharedRegion2D, SharedDrawState2D, SharedRectangleCommand2D, SharedImageCommand2D, SharedMeshCommand2D, SharedBarrierCommand2D, SharedEffect2D, SharedGlow2D, SharedRenderCommand2D, SharedRenderFrame2D, SharedRenderHostAdapter } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export { Texture, createTexture, createTextureView, isTexture, Bitmap, Mesh2D } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export { createSequenceClip, SequencePlayer } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { SequenceFrameInput, SequenceClipInput, SequenceClip, SequenceRegion, SequenceSample, SequencePlaybackMode } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export { ByteReader, BYTE_READER_LIMITS } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { ByteOrder } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export { ByteWriter, BYTE_WRITER_LIMITS } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export { createNineSliceGeometry2D } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { NineSliceInsets2D, NineSliceGeometry2DOptions } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export { NineSliceBitmap } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { NineSliceBitmapOptions } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { SequencePlayback, SequencePlaybackState, SequencePlaybackOptions } from '__egret_types_egret3d__/packages/engine/dist/sequence/sequencePlaybackTypes.d.ts';
export { createSpriteSheet } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { SpriteSheet, SpriteSheetFrameInput } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { BitmapResourceSlot, BitmapResourceSlotState } from '__egret_types_egret3d__/packages/engine/dist/assets/bitmapResourceSlot.d.ts';
export type { BitmapBindingTicket } from '__egret_types_egret3d__/packages/engine/dist/assets/bitmapBindingTicket.d.ts';
export type { AtlasFrameLayout } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export type { DisplaySubtreeTicket } from '__egret_types_egret3d__/packages/engine/dist/core/displaySubtreeTicket.d.ts';
export type { RenderEffect2D, RenderGlow2D, RenderOutline2D } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts' {
import type { DisplaySubtreeTicket } from '__egret_types_egret3d__/packages/engine/dist/core/displaySubtreeTicket.d.ts';
import type { DisplayObject, DisplayObjectContainer } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { SharedFrameProfile2D, SharedFrameOptions2D, SharedRenderFrame2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { DiagnosticHandler, HostAdapter } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { AssetManager, AssetRef, Scope, Stage } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { BitmapResourceSlot } from '__egret_types_egret3d__/packages/engine/dist/assets/bitmapResourceSlot.d.ts';
import type { BitmapBindingTicket } from '__egret_types_egret3d__/packages/engine/dist/assets/bitmapBindingTicket.d.ts';
import type { AdmittedGameClockOptions } from '__egret_types_egret3d__/packages/engine/dist/time/gameClock.d.ts';
import type { GameClock, GameClockOptions, GameClockTick } from '__egret_types_egret3d__/packages/engine/dist/time/gameClockTypes.d.ts';
import type { Tween, TweenOptions } from '__egret_types_egret3d__/packages/engine/dist/time/tweenTypes.d.ts';
import type { AssetGroup, AssetGroupOptions } from '__egret_types_egret3d__/packages/engine/dist/assets/assetGroupTypes.d.ts';
import type { ManifestAssetGroup, ManifestBinding, ManifestGroupOptions } from '__egret_types_egret3d__/packages/engine/dist/assets/manifestResourceTypes.d.ts';
import type { AdmittedResourceManifest } from '__egret_types_egret3d__/packages/contracts/dist/resources/index.d.ts';
import type { SequencePlayback, SequencePlaybackOptions } from '__egret_types_egret3d__/packages/engine/dist/sequence/sequencePlaybackTypes.d.ts';
import type { Bitmap, SequenceClip } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export interface EngineOptions {
    readonly host: HostAdapter;
    readonly shutdownTimeoutMs?: number;
    readonly onDiagnostic?: DiagnosticHandler;
    readonly clock?: GameClockOptions;
}
export interface CapturedEngineFramePorts {
    readonly shared: ((frame: SharedRenderFrame2D) => unknown) | undefined;
    readonly sharedProfile: SharedFrameProfile2D | undefined;
}
export let constructEngine: (options: EngineOptions, timeoutMs: number, surface: object, releaseSurface: () => void, ports: CapturedEngineFramePorts, clockOptions: AdmittedGameClockOptions) => Engine;
type DisplayRevisionWatch = {
    readonly revision: number;
    dispose(): void;
};
/** One headless run. Construct with createEngine(), not directly. */
export class Engine {
    #private;
    private frameBusy;
    private nextFrameId;
    private frameIdle;
    private releaseFrame;
    private readonly sharedRenderer;
    private readonly scopes;
    private readonly cleanupErrors;
    private closePromise;
    private readonly host;
    private readonly timeoutMs;
    private readonly onDiagnostic;
    private readonly releaseSurface;
    readonly stage: Stage;
    readonly assets: AssetManager;
    readonly sharedFrameProfile: SharedFrameProfile2D | undefined;
    readonly clock: GameClock;
    private constructor();
    advanceTime(sourceSeconds: number): GameClockTick | undefined;
    captureSharedFrame(options: SharedFrameOptions2D): SharedRenderFrame2D;
    /** Capture a prepared binding view without publishing it to the live scene. */
    capturePreparedSharedFrame(ticket: BitmapBindingTicket, options: SharedFrameOptions2D): SharedRenderFrame2D;
    /**
     * Prepare one borrowed detached root as the target container's new sole child.
     * Uses authenticated already-bound private state, not fresh subclass hooks/getters.
     * Run application semantic guards before preparation; Scope ownership is not their approval.
     */
    prepareDisplaySubtree(scope: Scope, target: DisplayObjectContainer, candidate: DisplayObject): DisplaySubtreeTicket;
    /** Immutable candidate snapshot; the live Stage remains unchanged. */
    capturePreparedDisplaySharedFrame(ticket: DisplaySubtreeTicket, options: SharedFrameOptions2D): SharedRenderFrame2D;
    renderSharedFrame(options: SharedFrameOptions2D): SharedRenderFrame2D;
    /** Busy precedes all external reads; cleanup waits for the finally barrier. */
    private executeSharedFrame;
    createScope(): Scope;
    createTween(scope: Scope, options: TweenOptions): Tween;
    /** @internal Browser scheduling reads this scope-owned observation before submitting a frame. */
    watchDisplayRevision(scope: Scope): DisplayRevisionWatch;
    /** Create an idle, Scope-owned sequence controller without rendering or ticking. */
    createSequencePlayback(scope: Scope, bitmap: Bitmap, clip: SequenceClip, options?: SequencePlaybackOptions): SequencePlayback;
    /** Preserve the current image while an explicitly requested replacement loads. */
    createBitmapResourceSlot(scope: Scope, bitmap: Bitmap): BitmapResourceSlot;
    /** Capture exact Bitmap bindings before asynchronously preparing a borrowed group. */
    captureBitmapBindings(scope: Scope, targets: readonly Bitmap[]): BitmapBindingTicket;
    createAssetGroup<T>(scope: Scope, refs: readonly AssetRef<T>[], options?: AssetGroupOptions): AssetGroup<T>;
    /** Acquire an admitted dependency closure with independent group-owned leases. */
    createManifestGroup(scope: Scope, manifest: AdmittedResourceManifest, roots: readonly string[], bindings: readonly ManifestBinding[], options?: ManifestGroupOptions): ManifestAssetGroup;
    /** Every caller shares one close promise, including reentrant cleanup callbacks. */
    dispose(): Promise<void>;
    private runClose;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/core/displaySubtreeTicket.d.ts' {
import { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { DisplayObject, DisplayObjectContainer, EngineContext } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
const displaySubtreeTicketBrand: unique symbol;
/** Borrows all nodes/resources; disposal only revokes this candidate publication. */
export interface DisplaySubtreeTicket {
    readonly [displaySubtreeTicketBrand]: true;
    commit(): void;
    dispose(): void;
}
type Operations = Parameters<NonNullable<EngineContext['registerPreparedDisplayOperations']>>[0];
interface Context {
    assertOpen(): void;
    isEngineScope(scope: unknown): scope is Scope;
    isBusy(): boolean;
}
/** One Engine's authentic handles close over its genuine Stage operations. */
export function createDisplaySubtreeTickets(context: Context, operations: Operations): Readonly<{
    prepare(scope: Scope, target: DisplayObjectContainer, candidate: DisplayObject): DisplaySubtreeTicket;
    read(ticket: unknown): Readonly<{
        validate(): void;
        captureContent(): import("__egret_types_egret3d__/packages/runtime/dist/index.d.ts").CapturedSharedContent2D;
    }>;
}>;
export {};
}
declare module '__egret_types_egret3d__/packages/runtime/dist/index.d.ts' {
export { CancellationController } from "__egret_types_egret3d__/packages/runtime/dist/CancellationController.d.ts";
export { EgretError } from "__egret_types_egret3d__/packages/runtime/dist/EgretError.d.ts";
export { describeErrorCode, setErrorLanguage, getErrorLanguage } from "__egret_types_egret3d__/packages/runtime/dist/errorHelp.d.ts";
export type { ErrorLanguage } from "__egret_types_egret3d__/packages/runtime/dist/errorHelp.d.ts";
export type { EgretErrorOptions } from "__egret_types_egret3d__/packages/runtime/dist/EgretError.d.ts";
export { Scope, createScope } from "__egret_types_egret3d__/packages/runtime/dist/Scope.d.ts";
export type { ScopeState } from "__egret_types_egret3d__/packages/runtime/dist/Scope.d.ts";
export { Event, createEventType } from "__egret_types_egret3d__/packages/runtime/dist/Event.d.ts";
export type { EventType, EventTypeOptions, EventPhase } from "__egret_types_egret3d__/packages/runtime/dist/Event.d.ts";
export { EventDispatcher } from "__egret_types_egret3d__/packages/runtime/dist/EventDispatcher.d.ts";
export type { EventListenerOptions } from "__egret_types_egret3d__/packages/runtime/dist/EventDispatcher.d.ts";
export { DisplayObject } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts";
export type { CoordinateQueryOptions } from "__egret_types_egret3d__/packages/runtime/dist/displayCoordinates.d.ts";
export type { BoundsQueryOptions } from "__egret_types_egret3d__/packages/runtime/dist/displayBounds.d.ts";
export type { HitTestOptions } from "__egret_types_egret3d__/packages/runtime/dist/displayHitTest.d.ts";
export { DisplayObjectContainer } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts";
export { Stage, createStage } from "__egret_types_egret3d__/packages/runtime/dist/Stage.d.ts";
export type { EngineContext } from "__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts";
export { reportDiagnostic } from "__egret_types_egret3d__/packages/runtime/dist/diagnostics.d.ts";
export { AssetManager, createAssetManager } from "__egret_types_egret3d__/packages/runtime/dist/AssetManager.d.ts";
export type { AssetProvider, AssetAcquireOptions, AssetLoadContext } from "__egret_types_egret3d__/packages/runtime/dist/AssetManager.d.ts";
export type { AssetGroupOperations } from "__egret_types_egret3d__/packages/runtime/dist/assetManagerOwnerState.d.ts";
export { AssetLease } from "__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts";
export { createAssetType, createAssetRef } from "__egret_types_egret3d__/packages/runtime/dist/AssetRef.d.ts";
export type { AssetType, AssetRef } from "__egret_types_egret3d__/packages/runtime/dist/AssetRef.d.ts";
export { Sprite } from "__egret_types_egret3d__/packages/runtime/dist/Sprite.d.ts";
export { Sprite as Shape } from "__egret_types_egret3d__/packages/runtime/dist/Sprite.d.ts";
export { Point, Rectangle, Matrix } from "__egret_types_egret3d__/packages/runtime/dist/geometry.d.ts";
export type { RectangleLike, MatrixLike } from "__egret_types_egret3d__/packages/runtime/dist/geometry.d.ts";
export { Graphics } from "__egret_types_egret3d__/packages/runtime/dist/Graphics.d.ts";
export type { LineStyleOptions, GradientColorStop, GradientBoxMatrix } from "__egret_types_egret3d__/packages/runtime/dist/Graphics.d.ts";
export { collectSharedFrameContent } from "__egret_types_egret3d__/packages/runtime/dist/sharedFrameCapture.d.ts";
export type { CapturedSharedContent2D } from "__egret_types_egret3d__/packages/runtime/dist/sharedFrameCapture.d.ts";
export { Texture, createTexture, createTextureView, isTexture } from "__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts";
export { Bitmap } from "__egret_types_egret3d__/packages/runtime/dist/Bitmap.d.ts";
export { Mesh2D } from "__egret_types_egret3d__/packages/runtime/dist/Mesh2D.d.ts";
export { createSequenceClip } from "__egret_types_egret3d__/packages/runtime/dist/sequenceClip.d.ts";
export type { SequenceFrameInput, SequenceClipInput, SequenceClip, SequenceRegion, SequenceSample, SequencePlaybackMode } from "__egret_types_egret3d__/packages/runtime/dist/sequenceClip.d.ts";
export { SequencePlayer } from "__egret_types_egret3d__/packages/runtime/dist/SequencePlayer.d.ts";
export { ByteReader, BYTE_READER_LIMITS } from "__egret_types_egret3d__/packages/runtime/dist/ByteReader.d.ts";
export type { ByteOrder } from "__egret_types_egret3d__/packages/runtime/dist/ByteReader.d.ts";
export { createDisplayInputOperations } from "__egret_types_egret3d__/packages/runtime/dist/displayInputOperations.d.ts";
export type { DisplayInputOperations } from "__egret_types_egret3d__/packages/runtime/dist/displayInputOperations.d.ts";
export { ByteWriter, BYTE_WRITER_LIMITS } from "__egret_types_egret3d__/packages/runtime/dist/ByteWriter.d.ts";
export { createNineSliceGeometry2D } from "__egret_types_egret3d__/packages/runtime/dist/NineSliceGeometry2D.d.ts";
export type { NineSliceInsets2D, NineSliceGeometry2DOptions } from "__egret_types_egret3d__/packages/runtime/dist/NineSliceGeometry2D.d.ts";
export { NineSliceBitmap } from "__egret_types_egret3d__/packages/runtime/dist/NineSliceBitmap.d.ts";
export type { NineSliceBitmapOptions } from "__egret_types_egret3d__/packages/runtime/dist/NineSliceBitmap.d.ts";
export { createSpriteSheet } from "__egret_types_egret3d__/packages/runtime/dist/spriteSheet.d.ts";
export type { SpriteSheet, SpriteSheetFrameInput } from "__egret_types_egret3d__/packages/runtime/dist/spriteSheet.d.ts";
export type { AtlasFrameLayout } from "__egret_types_egret3d__/packages/runtime/dist/atlasFrameLayout.d.ts";
export type { RenderEffect2D, RenderGlow2D, RenderOutline2D } from "__egret_types_egret3d__/packages/runtime/dist/renderEffect.d.ts";
}
declare module '__egret_types_egret3d__/packages/runtime/dist/CancellationController.d.ts' {
import type { CancellationSignal, DiagnosticHandler } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
/** Owns the mutable signal; consumers receive the read-only cancellation port. */
export class CancellationController {
    private readonly mutableSignal;
    private readonly onDiagnostic;
    readonly signal: CancellationSignal;
    constructor(onDiagnostic?: DiagnosticHandler);
    abort(reason?: unknown): void;
}
}
declare module '__egret_types_egret3d__/packages/contracts/dist/index.d.ts' {
export type { CancellationListener, CancellationSignal } from '__egret_types_egret3d__/packages/contracts/dist/CancellationSignal.d.ts';
export type { Disposable, Releasable, ScopeValue } from '__egret_types_egret3d__/packages/contracts/dist/Disposable.d.ts';
export type { Diagnostic, DiagnosticHandler } from '__egret_types_egret3d__/packages/contracts/dist/Diagnostic.d.ts';
export type { HostAdapter } from '__egret_types_egret3d__/packages/contracts/dist/HostAdapter.d.ts';
export type { Point2D } from '__egret_types_egret3d__/packages/contracts/dist/Point2D.d.ts';
export type { Matrix2D, Rectangle2D, ClipRectangle2D } from '__egret_types_egret3d__/packages/contracts/dist/RenderFrame2D.d.ts';
export { IMAGE_LIMITS_2D, createImageData2D, isImageData2D, copyImageData2DPixels } from '__egret_types_egret3d__/packages/contracts/dist/ImageData2D.d.ts';
export type { ImageData2DInput, ImageData2D, TextureRegion2D } from '__egret_types_egret3d__/packages/contracts/dist/ImageData2D.d.ts';
export { createTexturedGeometry2D, isTexturedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/TexturedGeometry2D.d.ts';
export type { TexturedFloatArray2D, TexturedIndexArray2D, TexturedGeometry2DInput, TexturedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/TexturedGeometry2D.d.ts';
export { createSharedMaterial2D, isSharedMaterial2D } from '__egret_types_egret3d__/packages/contracts/dist/SharedMaterial2D.d.ts';
export type { SharedMaterialInput2D, SharedMaterial2D } from '__egret_types_egret3d__/packages/contracts/dist/SharedMaterial2D.d.ts';
export { createSharedGeometry2D, isSharedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/SharedGeometry2D.d.ts';
export type { SharedFloatArray2D, SharedIndexArray2D, SharedGeometryInput2D, SharedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/SharedGeometry2D.d.ts';
export type { TextureViewRegionInput2D, TextureViewRegion2D } from '__egret_types_egret3d__/packages/contracts/dist/TextureViewRegion2D.d.ts';
export { SHARED_FRAME_PROFILE_2D } from '__egret_types_egret3d__/packages/contracts/dist/SharedRenderFrame2D.d.ts';
export { decodeSRGBByte } from '__egret_types_egret3d__/packages/contracts/dist/srgbBytes.d.ts';
export type { SharedFrameProfile2D, SharedOutputAlpha2D, SharedBlendSpace2D, SharedFrameOptions2D, SharedPage2D, SharedRegion2D, SharedDrawState2D, SharedRectangleCommand2D, SharedImageCommand2D, SharedMeshCommand2D, SharedBarrierCommand2D, SharedRenderCommand2D, SharedRenderFrame2D, SharedRenderHostAdapter } from '__egret_types_egret3d__/packages/contracts/dist/SharedRenderFrame2D.d.ts';
export type { ProjectId, EntityId, FileId, TransactionId, ProjectRevision, Sha256, JsonValue, JsonObject, ProjectVersionPins, ProjectReference, ProjectEntity, ProjectFileRole, ProjectFile, ProjectSnapshot, ProjectTransactionSource, ProjectTransactionScope, ProjectOperation, ProjectEditTransaction, ProjectRestoreTransaction, ProjectTransaction, ProjectHistory } from '__egret_types_egret3d__/packages/contracts/dist/ProjectFormat.generated.d.ts';
export type { SharedEffect2D, SharedGlow2D } from '__egret_types_egret3d__/packages/contracts/dist/SharedRenderFrame2D.d.ts';
}
declare module '__egret_types_egret3d__/packages/contracts/dist/CancellationSignal.d.ts' {
/** A DOM-free cancellation listener; it receives no host Event object. */
export type CancellationListener = () => void;
/** One-way cancellation state. A late subscriber must inspect aborted itself. */
export interface CancellationSignal {
    readonly aborted: boolean;
    readonly reason: unknown;
    addEventListener(type: "abort", listener: CancellationListener, options?: {
        readonly once?: boolean;
    }): void;
    removeEventListener(type: "abort", listener: CancellationListener): void;
}
}
declare module '__egret_types_egret3d__/packages/contracts/dist/Disposable.d.ts' {
/** Synchronous terminal cleanup. Scope catches failures and continues cleanup. */
export interface Disposable {
    dispose(): void;
}
/** Releases a lease; resource ownership and disposal remain with its provider. */
export interface Releasable {
    release(): void;
}
/** Scope prefers dispose() when a value implements both cleanup protocols. */
export type ScopeValue = Disposable | Releasable;
}
declare module '__egret_types_egret3d__/packages/contracts/dist/Diagnostic.d.ts' {
/** Diagnostics describe this headless lifecycle slice only. */
export interface Diagnostic {
    readonly code: string;
    readonly phase: "cancellation" | "scope" | "display-tree" | "engine" | "assets" | "graphics";
    readonly severity: "error" | "warning";
    readonly cause?: unknown;
    readonly cleanupErrors?: readonly unknown[];
}
/** Observation only: throwing cannot change cleanup or cancellation progress. */
export type DiagnosticHandler = (diagnostic: Diagnostic) => void;
}
declare module '__egret_types_egret3d__/packages/contracts/dist/HostAdapter.d.ts' {
/** Host owns the surface and any borrowed device. Core never destroys them. */
export interface HostAdapter {
    /** Stable identity used to prevent concurrent engines borrowing one surface. */
    readonly surface: object;
    /** Startup may be asynchronous; createEngine returns only after it succeeds. */
    start?(): void | Promise<void>;
    /** Stops new work synchronously; close still proves completion of pending work. */
    stop?(): void;
    /** Resolves only after safe return of the surface and completion of host work.
     * Rejection does not prove safe return; core keeps that surface quarantined.
     * This prototype provides no force-release/recovery override.
     */
    close(): Promise<void>;
    /** Milliseconds. Cancellation must be synchronous and idempotent. */
    setTimeout(callback: () => void, delayMs: number): () => void;
}
}
declare module '__egret_types_egret3d__/packages/contracts/dist/Point2D.d.ts' {
/** An owned logical-coordinate value; query results are frozen at runtime. */
export interface Point2D {
    readonly x: number;
    readonly y: number;
}
}
declare module '__egret_types_egret3d__/packages/contracts/dist/RenderFrame2D.d.ts' {
/** Immutable logical-coordinate values shared by CPU capture and render hosts. */
export interface Matrix2D {
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly tx: number;
    readonly ty: number;
}
/** An axis-aligned rectangle in its own coordinate space. */
export interface Rectangle2D {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** A clip rectangle together with the matrix that places it on the frame. */
export interface ClipRectangle2D {
    readonly matrix: Matrix2D;
    readonly rect: Rectangle2D;
}
}
declare module '__egret_types_egret3d__/packages/contracts/dist/ImageData2D.d.ts' {
const imageData2DBrand: unique symbol;
/** The size and pixels of an image to copy: sRGB RGBA, eight bits a channel, rows top to bottom. */
export interface ImageData2DInput {
    readonly width: number;
    readonly height: number;
    readonly pixels: Uint8Array<ArrayBuffer>;
    readonly format?: 'rgba8unorm';
    readonly colorSpace?: 'srgb';
    readonly alphaMode?: 'straight';
    readonly origin?: 'top-left';
}
/** Immutable CPU byte identity; the brand conveys no asset or GPU authority. */
export interface ImageData2D {
    readonly [imageData2DBrand]: true;
    readonly width: number;
    readonly height: number;
    readonly bytesPerRow: number;
    readonly byteLength: number;
    readonly format: 'rgba8unorm';
    readonly colorSpace: 'srgb';
    readonly alphaMode: 'straight';
    readonly origin: 'top-left';
}
/** A rectangle of an image in whole pixels, from its top left corner. */
export interface TextureRegion2D {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** The largest image accepted: its longest edge and its number of pixels. */
export const IMAGE_LIMITS_2D: Readonly<{
    readonly maxSourceEdge: 4096;
    readonly maxSourcePixels: 4194304;
    readonly maxImagesPerFrame: 64;
    readonly maxViewsPerFrame: 128;
    readonly maxImageTableBytes: 16777216;
    readonly maxProjectionBytes: 16777216;
    readonly maxImageScratchBytes: 33554432;
    readonly maxPendingTextureBytes: 33554432;
}>;
/** Copies the pixels into an image this module owns; a wrong size or pixel count is refused with a TypeError. */
export function createImageData2D(input: ImageData2DInput): ImageData2D;
/** Whether a value is an image made by `createImageData2D`, without reading any of its properties. */
export function isImageData2D(value: unknown): value is ImageData2D;
/** A fresh copy of an image's pixels, which the caller owns. */
export function copyImageData2DPixels(image: ImageData2D): Uint8Array<ArrayBuffer>;
export {};
}
declare module '__egret_types_egret3d__/packages/contracts/dist/TexturedGeometry2D.d.ts' {
const texturedGeometry2DBrand: unique symbol;
/** A float array of a textured geometry, in single or double precision. */
export type TexturedFloatArray2D = Float32Array<ArrayBuffer> | Float64Array<ArrayBuffer>;
/** An index array of a textured geometry, in 16 or 32 bits. */
export type TexturedIndexArray2D = Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
/** The positions, texture coordinates and triangle indices of a textured mesh to copy. */
export interface TexturedGeometry2DInput {
    readonly positions: TexturedFloatArray2D;
    readonly uvs: TexturedFloatArray2D;
    readonly lightColors: TexturedFloatArray2D;
    readonly indices: TexturedIndexArray2D;
}
/** Immutable CPU geometry identity; the brand grants no asset or GPU authority. */
export interface TexturedGeometry2D {
    readonly [texturedGeometry2DBrand]: true;
    readonly vertexCount: number;
    readonly indexCount: number;
    readonly triangleCount: number;
    readonly logicalByteLength: number;
    readonly positions: readonly number[];
    readonly uvs: readonly number[];
    readonly lightColors: readonly number[];
    readonly indices: readonly number[];
}
/** Copies and checks a textured mesh; malformed arrays are refused with a TypeError. */
export function createTexturedGeometry2D(input: TexturedGeometry2DInput): TexturedGeometry2D;
/** Whether a value is a geometry made by `createTexturedGeometry2D`, without reading any of its properties. */
export function isTexturedGeometry2D(value: unknown): value is TexturedGeometry2D;
export {};
}
declare module '__egret_types_egret3d__/packages/contracts/dist/SharedMaterial2D.d.ts' {
const sharedMaterial2DBrand: unique symbol;
type Blend = 'normal' | 'add-accumulate' | 'add-preserve' | 'multiply-factor' | 'screen' | 'erase';
type Domain = 'page' | 'region';
type Filter = 'nearest' | 'linear';
type Address = 'clamp-to-edge' | 'repeat' | 'mirror-repeat';
type Isolation = 'bounded' | 'strict';
/** `linear` samples a texture drawn smaller than it is from its smaller copies, blended between the two nearest. */
type MipmapFilter = 'none' | 'linear';
/** The colors, blend, sampling and addressing of a material for shared meshes, as plain values to check. */
export interface SharedMaterialInput2D {
    readonly light?: readonly number[] | undefined;
    readonly dark?: readonly number[] | undefined;
    readonly blend?: Blend | undefined;
    readonly samplingDomain?: Domain | undefined;
    readonly filter?: Filter | undefined;
    readonly addressU?: Address | undefined;
    readonly addressV?: Address | undefined;
    readonly regionIsolation?: Isolation | undefined;
    readonly mipLevel?: number | undefined;
    readonly minFilter?: Filter | undefined;
    readonly magFilter?: Filter | undefined;
    readonly maxAnisotropy?: number | undefined;
    readonly mipmapFilter?: MipmapFilter | undefined;
}
/** A checked material for shared meshes; only `createSharedMaterial2D` makes one. */
export interface SharedMaterial2D {
    readonly [sharedMaterial2DBrand]: true;
    readonly light: readonly [number, number, number, number];
    readonly dark: readonly [number, number, number];
    readonly blend: Blend;
    readonly samplingDomain: Domain;
    readonly filter: Filter;
    readonly addressU: Address;
    readonly addressV: Address;
    readonly regionIsolation: Isolation;
    readonly mipLevel: 0;
    readonly minFilter: Filter;
    readonly magFilter: Filter;
    readonly maxAnisotropy: 1;
    readonly mipmapFilter: MipmapFilter;
}
/** Checks and freezes a material for shared meshes; values out of range are refused. */
export function createSharedMaterial2D(input: SharedMaterialInput2D): SharedMaterial2D;
export function isSharedMaterial2D(value: unknown): value is SharedMaterial2D;
export {};
}
declare module '__egret_types_egret3d__/packages/contracts/dist/SharedGeometry2D.d.ts' {
const sharedGeometry2DBrand: unique symbol;
/** A float array of a shared geometry, in single or double precision. */
export type SharedFloatArray2D = Float32Array<ArrayBuffer> | Float64Array<ArrayBuffer>;
/** An index array of a shared geometry, in 16 or 32 bits. */
export type SharedIndexArray2D = Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
/** The positions, texture coordinates, light and dark colors and triangle indices of a mesh to share with a renderer. */
export interface SharedGeometryInput2D {
    readonly positions: SharedFloatArray2D;
    readonly uvs: SharedFloatArray2D;
    readonly lightColors: SharedFloatArray2D;
    readonly darkColors: SharedFloatArray2D;
    readonly indices: SharedIndexArray2D;
}
/** Immutable CPU geometry identity; the brand grants no asset or GPU authority. */
export interface SharedGeometry2D {
    readonly [sharedGeometry2DBrand]: true;
    readonly vertexCount: number;
    readonly indexCount: number;
    readonly triangleCount: number;
    readonly logicalByteLength: number;
    readonly positions: readonly number[];
    readonly uvs: readonly number[];
    readonly lightColors: readonly number[];
    readonly darkColors: readonly number[];
    readonly indices: readonly number[];
}
/** Copies and checks a mesh into a shared geometry that renderers can draw; malformed arrays are refused. */
export function createSharedGeometry2D(input: SharedGeometryInput2D): SharedGeometry2D;
export function isSharedGeometry2D(value: unknown): value is SharedGeometry2D;
export {};
}
declare module '__egret_types_egret3d__/packages/contracts/dist/TextureViewRegion2D.d.ts' {
import type { TextureRegion2D } from '__egret_types_egret3d__/packages/contracts/dist/ImageData2D.d.ts';
/** A packed page rectangle and its unrotated logical, top-left region. */
export interface TextureViewRegionInput2D {
    readonly packed: TextureRegion2D;
    readonly logicalWidth: number;
    readonly logicalHeight: number;
    readonly trimX: number;
    readonly trimY: number;
    readonly quarterTurn: 0 | 1 | 2 | 3;
}
/** Owned immutable metadata. Packed coordinates never stand in for logical size. */
export interface TextureViewRegion2D {
    readonly packed: TextureRegion2D;
    readonly logicalWidth: number;
    readonly logicalHeight: number;
    readonly trimX: number;
    readonly trimY: number;
    readonly quarterTurn: 0 | 1 | 2 | 3;
}
}
declare module '__egret_types_egret3d__/packages/contracts/dist/SharedRenderFrame2D.d.ts' {
import type { HostAdapter } from '__egret_types_egret3d__/packages/contracts/dist/HostAdapter.d.ts';
import type { ImageData2D } from '__egret_types_egret3d__/packages/contracts/dist/ImageData2D.d.ts';
import type { Matrix2D, Rectangle2D, ClipRectangle2D } from '__egret_types_egret3d__/packages/contracts/dist/RenderFrame2D.d.ts';
import type { TexturedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/TexturedGeometry2D.d.ts';
import type { SharedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/SharedGeometry2D.d.ts';
import type { SharedMaterial2D } from '__egret_types_egret3d__/packages/contracts/dist/SharedMaterial2D.d.ts';
import type { TextureViewRegion2D } from '__egret_types_egret3d__/packages/contracts/dist/TextureViewRegion2D.d.ts';
/** The name of the shared 2D frame profile that hosts and the engine agree on. */
export const SHARED_FRAME_PROFILE_2D = "egret.shared-frame2d/1";
/** The type of the shared frame profile name. */
export type SharedFrameProfile2D = typeof SHARED_FRAME_PROFILE_2D;
/** How a frame's output alpha is given: premultiplied, or opaque with alpha ignored. */
export type SharedOutputAlpha2D = 'premultiplied' | 'opaque';
/**
 * Where translucent draws mix with what is under them. `linear` mixes light as it is (the engine's default);
 * `srgb` mixes the stored colour codes, as a 2D canvas and Egret 5 do, so a faint white over a dark ground stays
 * faint. The colour of each draw is the same in both; only the mixing differs.
 */
export type SharedBlendSpace2D = 'linear' | 'srgb';
/** The size of a frame to capture, the color it is cleared to, and how its alpha is given. */
export interface SharedFrameOptions2D {
    readonly width: number;
    readonly height: number;
    readonly clearColor?: number;
    readonly clearAlpha?: number;
    readonly outputAlpha?: SharedOutputAlpha2D;
}
/** One image that a frame's commands sample from, with how its pixels are represented. */
export interface SharedPage2D {
    /** Present only for the capture-owned opaque white texel used to fill vector paths. */
    readonly builtin?: 'solid-white';
    readonly source: ImageData2D;
    readonly sourceRepresentation: 'egret.srgb-straight-rgba8/1';
    readonly canonicalRepresentation: 'egret.alpha8-capped-srgb-pma8/1';
}
/** A region of a page, by the page's index in the frame. */
export interface SharedRegion2D extends TextureViewRegion2D {
    readonly pageIndex: number;
}
/** What every draw command carries: its order, its material, its matrix, its opacity and its clips. */
export interface SharedDrawState2D {
    readonly ordinal: number;
    readonly occurrenceId: number;
    readonly materialIndex: number;
    readonly matrix: Matrix2D;
    readonly opacity: number;
    readonly clips: readonly ClipRectangle2D[];
}
/** A draw command that fills a rectangle with one color. */
export interface SharedRectangleCommand2D extends SharedDrawState2D {
    readonly kind: 'rect';
    readonly rect: Rectangle2D;
    readonly fillColor: number;
    readonly fillAlpha: number;
}
/** A draw command that draws a region of a page. */
export interface SharedImageCommand2D extends SharedDrawState2D {
    readonly kind: 'image';
    readonly rect: Rectangle2D;
    readonly regionIndex: number;
}
/** A draw command that draws a textured or colored mesh. */
export interface SharedMeshCommand2D extends SharedDrawState2D {
    readonly kind: 'mesh';
    readonly regionIndex: number;
    readonly geometryIndex: number;
}
/** Frozen effect inputs captured with the same frame and image ownership. */
export interface SharedEffect2D {
    readonly blurRadius: number;
    /** Egret's twenty numbers, applied to colour as it is seen after the blur. */
    readonly colorMatrix?: readonly number[];
    /** A glow or a hard outline from the alpha of the group, in logical pixels. */
    readonly glow?: SharedGlow2D;
    readonly maskPageIndex: number | undefined;
    readonly maskRect: Rectangle2D | undefined;
    readonly matrix: Matrix2D;
    readonly clips: readonly ClipRectangle2D[];
}
/** A glow or outline drawn around what an effect layer holds. */
export interface SharedGlow2D {
    readonly kind: 'glow' | 'outline';
    readonly color: number;
    readonly alpha: number;
    /** How far it spreads: the blur of a glow, the width of an outline. */
    readonly spread: number;
    readonly strength: number;
    readonly inner: boolean;
    readonly knockout: boolean;
    readonly offsetX: number;
    readonly offsetY: number;
}
/** A command that ends or begins an effect layer: what came before is finished before what comes after is drawn. */
export interface SharedBarrierCommand2D {
    readonly effect?: SharedEffect2D;
    readonly kind: 'barrier';
    readonly ordinal: number;
    readonly occurrenceId: number;
    readonly boundaryId: number;
    readonly reason: 'explicit-enter' | 'explicit-exit' | 'clip-enter' | 'clip-exit' | 'empty' | 'effect-enter' | 'effect-exit';
}
/** Any command of a shared frame. */
export type SharedRenderCommand2D = SharedRectangleCommand2D | SharedImageCommand2D | SharedMeshCommand2D | SharedBarrierCommand2D;
const sharedRenderFrame2DBrand: unique symbol;
/** One captured frame: its size, clear color and color recipe, its commands in draw order, and the pages, regions, materials and geometries they use. */
export interface SharedRenderFrame2D {
    readonly [sharedRenderFrame2DBrand]: true;
    readonly profile: SharedFrameProfile2D;
    readonly colorRecipe: 'egret.linear-srgb-pma/1' | 'egret.srgb-pma/1';
    readonly targetRepresentation: 'egret.srgb-pma8-target/1' | 'egret.encoded-srgb-pma8-target/1';
    readonly outputRepresentation: 'egret.srgb-premultiplied-unorm8/1' | 'egret.srgb-opaque-unorm8/1';
    readonly frameId: number;
    readonly width: number;
    readonly height: number;
    readonly clearColor: number;
    readonly clearAlpha: number;
    readonly outputAlpha: SharedOutputAlpha2D;
    readonly commands: readonly SharedRenderCommand2D[];
    readonly pages: readonly SharedPage2D[];
    readonly regions: readonly SharedRegion2D[];
    readonly materials: readonly SharedMaterial2D[];
    readonly geometries: readonly (TexturedGeometry2D | SharedGeometry2D)[];
}
/** A host that draws shared frames of this profile. */
export interface SharedRenderHostAdapter extends HostAdapter {
    readonly sharedFrameProfile: SharedFrameProfile2D;
    /** The blend space the renderer was made for, `linear` when absent. An Engine's frames record it. */
    readonly sharedBlendSpace?: SharedBlendSpace2D;
    renderSharedFrame(frame: SharedRenderFrame2D): undefined;
}
export {};
}
declare module '__egret_types_egret3d__/packages/contracts/dist/srgbBytes.d.ts' {
/** The linear-light value of an sRGB byte; only the low eight bits of `code` are read. */
export function decodeSRGBByte(code: number): number;
}
declare module '__egret_types_egret3d__/packages/contracts/dist/ProjectFormat.generated.d.ts' {
const projectIdBrand: unique symbol;
const entityIdBrand: unique symbol;
const fileIdBrand: unique symbol;
const transactionIdBrand: unique symbol;
export type ProjectId = string & {
    readonly [projectIdBrand]: true;
};
export type EntityId = string & {
    readonly [entityIdBrand]: true;
};
export type FileId = string & {
    readonly [fileIdBrand]: true;
};
export type TransactionId = string & {
    readonly [transactionIdBrand]: true;
};
export type ProjectRevision = number;
export type Sha256 = string;
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};
export type JsonObject = {
    readonly [key: string]: JsonValue;
};
export interface ProjectVersionPins {
    readonly engineVersion: string;
    readonly resourceFormatVersion: string;
    readonly toolProtocolVersion: "1.0";
}
export type ProjectReference = {
    readonly slot: string;
    readonly target: "entity";
    readonly id: EntityId;
    readonly expectedKind: string;
} | {
    readonly slot: string;
    readonly target: "file";
    readonly id: FileId;
    readonly expectedRole: ProjectFileRole;
};
export interface ProjectEntity {
    readonly id: EntityId;
    readonly kind: string;
    readonly dataSchemaVersion: string;
    readonly name: string;
    readonly data: JsonObject;
    readonly references: readonly ProjectReference[];
}
export type ProjectFileRole = "source" | "asset" | "configuration" | "legacy-original" | "other";
export interface ProjectFile {
    readonly id: FileId;
    readonly path: string;
    readonly role: ProjectFileRole;
    readonly mediaType: string;
    readonly sha256: Sha256;
    readonly byteLength: number;
}
export interface ProjectSnapshot {
    readonly projectSchemaVersion: "1.0";
    readonly projectId: ProjectId;
    readonly revision: ProjectRevision;
    readonly name: string;
    readonly versions: ProjectVersionPins;
    readonly roots: readonly EntityId[];
    readonly entities: readonly ProjectEntity[];
    readonly files: readonly ProjectFile[];
    readonly retiredEntityIds: readonly EntityId[];
    readonly retiredFileIds: readonly FileId[];
}
export interface ProjectTransactionSource {
    readonly actorId: string;
    readonly actorKind: "creator" | "agent" | "legacy-converter" | "tool";
    readonly toolId: string;
    readonly toolVersion: string;
    readonly intent: string;
}
export interface ProjectTransactionScope {
    readonly entityIds: readonly EntityId[];
    readonly fileIds: readonly FileId[];
    readonly metadata: boolean;
    readonly roots: boolean;
}
export type ProjectOperation = {
    readonly op: "putEntity";
    readonly entity: ProjectEntity;
} | {
    readonly op: "removeEntity";
    readonly id: EntityId;
} | {
    readonly op: "putFile";
    readonly file: ProjectFile;
} | {
    readonly op: "removeFile";
    readonly id: FileId;
} | {
    readonly op: "setMetadata";
    readonly name: string;
    readonly versions: ProjectVersionPins;
} | {
    readonly op: "setRoots";
    readonly roots: readonly EntityId[];
};
export interface ProjectEditTransaction {
    readonly command: "edit";
    readonly toolProtocolVersion: "1.0";
    readonly projectId: ProjectId;
    readonly transactionId: TransactionId;
    readonly baseRevision: ProjectRevision;
    readonly source: ProjectTransactionSource;
    readonly scope: ProjectTransactionScope;
    readonly operations: readonly ProjectOperation[];
}
export interface ProjectRestoreTransaction {
    readonly command: "restore";
    readonly toolProtocolVersion: "1.0";
    readonly projectId: ProjectId;
    readonly transactionId: TransactionId;
    readonly baseRevision: ProjectRevision;
    readonly source: ProjectTransactionSource;
    readonly targetRevision: ProjectRevision;
}
export type ProjectTransaction = ProjectEditTransaction | ProjectRestoreTransaction;
export interface ProjectHistory {
    readonly historySchemaVersion: "1.0";
    readonly baseline: ProjectSnapshot;
    readonly transactions: readonly ProjectTransaction[];
}
export {};
}
declare module '__egret_types_egret3d__/packages/runtime/dist/EgretError.d.ts' {
/** What an EgretError can carry besides its code: the error or value that caused it. */
export interface EgretErrorOptions {
    readonly cause?: unknown;
    readonly cleanupErrors?: readonly unknown[];
}
/** Stable machine-readable code, original cause, and associated cleanup failures. The message is for people and may change. */
export class EgretError extends Error {
    readonly code: string;
    readonly cleanupErrors: readonly unknown[];
    constructor(code: string, options?: EgretErrorOptions);
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/errorHelp.d.ts' {
/** The languages an error's sentence can be in. */
export type ErrorLanguage = 'en' | 'zh';
/**
 * The language of the sentence in the message of every error made from now on: English unless set. The code of an
 * error is the same in every language.
 */
export function setErrorLanguage(value: ErrorLanguage): void;
/** The language error messages are written in. */
export function getErrorLanguage(): ErrorLanguage;
/**
 * A sentence for an error code: what went wrong and, for the codes a game meets most, what to do. It is in the
 * language given, or the one set by `setErrorLanguage`. A code this SDK does not know gives an empty string.
 */
export function describeErrorCode(code: string, inLanguage?: ErrorLanguage): string;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/Scope.d.ts' {
import type { CancellationSignal, ScopeValue } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
import type { EngineContext } from "__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts";
/** Whether a scope is open, disposing what it owns, or closed. */
export type ScopeState = "open" | "closing" | "closed";
export let createScope: (engine: EngineContext, onClosed: (scope: Scope) => void) => Scope;
/** Runtime-private identity for owner-chain lifetime validation. */
export function isScope(value: object): value is Scope;
/** Synchronous ownership boundary. Use Engine.createScope() to obtain one. */
export class Scope {
    #private;
    readonly signal: CancellationSignal;
    private constructor();
    get state(): ScopeState;
    /** Accept one cleanup owner after callback-free validation of the current tree. */
    use<T extends ScopeValue>(value: T): T;
    /** Cancel first, then clean up in reverse acquisition order despite failures. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts' {
import type { AssetLease } from '__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture } from '__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts';
import type { Bitmap } from '__egret_types_egret3d__/packages/runtime/dist/Bitmap.d.ts';
import type { Stage } from '__egret_types_egret3d__/packages/runtime/dist/Stage.d.ts';
import type { CapturedSharedContent2D } from '__egret_types_egret3d__/packages/runtime/dist/sharedFrameCapture.d.ts';
import type { Diagnostic } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export { engineOf } from '__egret_types_egret3d__/packages/runtime/dist/engineAffinity.d.ts';
import type { CapturedInsertionNode, PreparedInsertionTree } from '__egret_types_egret3d__/packages/runtime/dist/displayTreeState.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/Scope.d.ts';
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts';
import type { AssetGroupOperations } from '__egret_types_egret3d__/packages/runtime/dist/assetManagerOwnerState.d.ts';
/** Internal instance port; runtime never imports the Engine implementation. */
export interface EngineContext {
    /** @internal Optional stage-owned visual observation for a host that skips clean frames. */
    readonly registerDisplayRevision?: (watch: () => {
        readonly revision: number;
        dispose(): void;
    }) => void;
    /** @internal Registered once by the genuine Stage; never a caller scene callback. */
    readonly registerPreparedDisplayOperations?: (operations: Readonly<{
        captureDetached(root: DisplayObject): CapturedSharedContent2D;
        prepare(target: DisplayObjectContainer, candidate: DisplayObject): object;
        validate(token: object): void;
        capture(token: object): CapturedSharedContent2D;
        commit(token: object): void;
        dispose(token: object): void;
    }>) => void;
    /** @internal Genuine Bitmap assembly; no runtime root forwards these operations. */
    readonly registerBitmapResourceTarget?: (bitmap: Bitmap, operations: Readonly<{
        capture(bitmap: Bitmap, expected?: object): object;
        prepare(bitmap: Bitmap, lease: AssetLease<Texture>): object;
        commit(bitmap: Bitmap, expected: object, prepared: object): void;
        claim(bitmap: Bitmap, lease: AssetLease<Texture>, owner: object): void;
        release(lease: AssetLease<Texture>): void;
        clearIfCurrent(bitmap: Bitmap, expected: object): boolean;
        captureBatch(targets: readonly Bitmap[]): object;
        prepareBatch(captured: object, members: readonly AssetLease<Texture>[]): object;
        commitBatch(captured: object, prepared: object): object;
        capturePreparedSharedContent(stage: Stage, captured: object, prepared: object): CapturedSharedContent2D;
        clearBatchIfCurrent(publication: object): void;
    }>) => void;
    assertOpen(): void;
    report(diagnostic: Diagnostic): void;
    captureCleanup(cause: unknown): void;
    /** @internal Optional explicit-text assembly; ordinary runtime contexts need not supply it. */
    readonly registerTextFieldCache?: (cache: object, construct: (scope: Scope) => DisplayObject, kind?: 'explicit-lines' | 'paragraph') => void;
    /** @internal Optional group assembly; ordinary runtime contexts remain unchanged. */
    readonly registerAssetGroupOperations?: (operations: AssetGroupOperations) => void;
}
export const OWNERSHIP_CHILDREN: unique symbol;
export const ASSERT_BINDABLE: unique symbol;
export const ASSERT_ATTACHABLE: unique symbol;
export function ownerOf(value: object): object | undefined;
export function claimOwner(value: object, owner: object): void;
export function engineInSubtree(value: object): EngineContext | undefined;
/** Validate every descendant before touching any owner, binding, or parent. */
export function preflightBinding(value: object, engine: EngineContext): readonly object[];
/** Callback-free final validation uses the current tree and binding authority. */
export function validateBinding(value: object, engine: EngineContext): readonly object[];
/** Commit only values returned by callback-free validation, without intervening hooks. */
export function commitBinding(values: readonly object[], engine: EngineContext): void;
export function bind(value: object, engine: EngineContext): void;
/** Enrol every Stage's engine in visual observation only when that engine asks for a watch. */
export function registerStageDisplayRevision(engine: EngineContext): void;
interface CapturedInsertionAffinity {
    readonly record: CapturedInsertionNode;
    readonly engine: EngineContext | undefined;
}
/** This plan stays inside runtime-private modules and is consumed once by addChildAt. */
export interface PreparedChildInsertion {
    readonly tree: PreparedInsertionTree;
    readonly receiverAffinities: readonly CapturedInsertionAffinity[];
    readonly incomingAffinities: readonly CapturedInsertionAffinity[];
    readonly engine: EngineContext | undefined;
    readonly stagedBindings: readonly DisplayObject[];
}
/** One post-last-hook capture supplies Engine selection, validation and all preparation. */
export function prepareChildInsertion(receiver: DisplayObjectContainer, child: DisplayObject, index: number): PreparedChildInsertion;
/** Straight-line commit has no hook, validation, explicit allocation or ownership write. */
export function publishPreparedChildInsertion(plan: PreparedChildInsertion): void;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts' {
import type { EngineContext } from "__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts";
const LEASE_VALUE: unique symbol;
export let createAssetLease: <T>(engine: EngineContext, leaseId: number, generation: number, read: () => T, release: () => void) => AssetLease<T>;
/** One independently revocable CPU-value borrow, bound to its originating Engine. */
export class AssetLease<T> {
    readonly [LEASE_VALUE]?: (value: T) => T;
    readonly leaseId: number;
    readonly resourceGeneration: number;
    private constructor();
    get value(): T;
    /** Revoke before invoking the manager so disposer reentry sees a released lease. */
    release(): void;
}
/** Manager shutdown revokes all leases before any external cleanup callback. */
export function revokeAssetLease(lease: AssetLease<unknown>): void;
/** Install one cache-owned, counter-only retirement observer without changing the lease. */
export function observeAssetLeaseRetirement(lease: unknown, onRetired: () => void): boolean;
/** Runtime-private identity guard; proxies and lookalikes cannot supply entitlement. */
export function isAssetLease(value: unknown): value is AssetLease<unknown>;
/** Read the manager-owned value, without overridable getters or descriptor callbacks. */
export function readAssetLeaseValue(value: unknown): unknown;
export {};
}
declare module '__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts' {
import type { ImageData2D, TextureRegion2D, TextureViewRegionInput2D, TextureViewRegion2D } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
/** An immutable CPU image view with a separate, terminal wrapper lifetime. */
export class Texture {
    private readonly textureBrand;
    private constructor();
    get imageData(): ImageData2D;
    get sourceRect(): TextureRegion2D;
    get viewRegion(): TextureViewRegion2D | null;
    get width(): number;
    get height(): number;
    get isDisposed(): boolean;
    /** Drop only the wrapper reference; saved image values keep their own pixels. */
    dispose(): void;
}
/** A texture of a whole image or of a rectangle of it. */
export function createTexture(image: ImageData2D, sourceRect?: TextureRegion2D): Texture;
/** Create an explicit logical view over an authentic straight CPU image. */
export function createTextureView(image: ImageData2D, region: TextureViewRegionInput2D): Texture;
/** Brand-only: disposal does not change the identity of a Texture. */
export function isTexture(value: unknown): value is Texture;
export interface TextureSnapshot2D {
    readonly image: ImageData2D;
    readonly sourceRect: TextureRegion2D;
    readonly viewRegion: TextureViewRegion2D | null;
}
/** The image alone, under the checks of `readTextureSnapshot` and without a record of its own. */
export function readTextureImage(texture: Texture): ImageData2D;
/** Runtime-private authority; never consult subclass-overridable getters. */
export function readTextureSnapshot(texture: Texture): TextureSnapshot2D;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/Bitmap.d.ts' {
import type { SequenceRegion } from "__egret_types_egret3d__/packages/runtime/dist/sequenceClip.d.ts";
import type { TextureRegion2D } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
import { AssetLease } from "__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts";
import { DisplayObject } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts";
import type { BitmapCaptureState } from "__egret_types_egret3d__/packages/runtime/dist/bitmapDisplayState.d.ts";
export type { BitmapCaptureState } from "__egret_types_egret3d__/packages/runtime/dist/bitmapDisplayState.d.ts";
export { readBitmapImage, readBitmapSource } from "__egret_types_egret3d__/packages/runtime/dist/bitmapImage.d.ts";
import type { Texture } from "__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts";
/** Internal-only original Bitmap operations; neither public root forwards this port. */
export let spriteSheetBitmapOperations: Readonly<{
    construct(lease: AssetLease<Texture>): Bitmap;
    setCrop(bitmap: Bitmap, region: TextureRegion2D): void;
    dispose(bitmap: Bitmap): void;
}>;
/** A leaf borrowing one exact lease; engine affinity outlives clearing its slot. */
export class Bitmap extends DisplayObject {
    constructor(textureLease: AssetLease<Texture>);
    get textureLease(): AssetLease<Texture> | undefined;
    set textureLease(value: AssetLease<Texture> | undefined);
    /** Cached metadata remains readable without granting live image entitlement. */
    get sourceRect(): TextureRegion2D | undefined;
    set sourceRect(value: TextureRegion2D | undefined);
    get naturalWidth(): number;
    get naturalHeight(): number;
    /** Drop the borrow before base cleanup/reentry; the caller still owns the lease. */
    dispose(): void;
}
/** Brand and slot only: geometry may be validated before any lease read. */
export function bitmapCaptureState(node: DisplayObject): BitmapCaptureState | undefined;
/** Internal binding authority; a cleared slot remains distinguishable from retirement. */
export function readBitmapBinding(node: Bitmap): BitmapCaptureState | undefined;
/** Private complete-frame bridge; public crop setters deliberately ignore layout. */
export function applyBitmapAtlasFrame(bitmap: Bitmap, region: SequenceRegion): void;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/sequenceClip.d.ts' {
import type { AtlasFrameLayout } from '__egret_types_egret3d__/packages/runtime/dist/atlasFrameLayout.d.ts';
/** One frame of a sequence to make: its rectangle on the atlas, how long it shows, and its trim and rotation. */
export interface SequenceFrameInput {
    readonly layout?: AtlasFrameLayout;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly durationSeconds: number;
}
/** The atlas size and the frames of a sequence to make. */
export interface SequenceClipInput {
    readonly atlasWidth: number;
    readonly atlasHeight: number;
    readonly frames: readonly SequenceFrameInput[];
}
/** Whether a sequence plays once and stops on its last frame, or loops. */
export type SequencePlaybackMode = 'once' | 'loop';
/** Public immutable sequence metadata; authentic values come from createSequenceClip. */
export interface SequenceClip {
    readonly atlasWidth: number;
    readonly atlasHeight: number;
    readonly frameCount: number;
    readonly durationSeconds: number;
}
/** The rectangle of the atlas a sequence shows at one moment, with its trim and rotation. */
export interface SequenceRegion {
    readonly layout?: AtlasFrameLayout;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** What a sequence shows at a position: its frame and region, and whether it has reached its end or stopped. */
export interface SequenceSample {
    readonly frameIndex: number;
    readonly region: SequenceRegion;
    readonly positionSeconds: number;
    readonly atEnd: boolean;
    readonly stopped: boolean;
}
/** Checks and freezes a sequence from its atlas size and frames; malformed input is refused. */
export function createSequenceClip(input: unknown, profile?: 'trim-rotation-v1'): SequenceClip;
export function sampleSequenceClip(clip: SequenceClip, elapsedSeconds: number, options: {
    readonly mode: 'once' | 'loop';
    readonly stopAtSeconds?: number;
}): SequenceSample;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/atlasFrameLayout.d.ts' {
/** Logical canvas and unpacked placement of a clockwise-packed atlas rectangle. */
export interface AtlasFrameLayout {
    readonly sourceWidth: number;
    readonly sourceHeight: number;
    readonly trimX: number;
    readonly trimY: number;
    readonly packedRotation: 0 | 90;
}
interface Field {
    readonly present: boolean;
    readonly value: unknown;
}
interface CapturedLayout {
    readonly fields?: readonly Field[];
}
/** Capture only; each factory owns its staging and semantic scheduling. */
export function captureAtlasFrameLayout(frame: object, read: (source: object, key: string) => Field, operation: <T>(callback: () => T) => T): CapturedLayout;
/** Validate scalars and allocate a frozen owned copy, retaining no caller graph. */
export function copyAtlasFrameLayout(captured: CapturedLayout, width: number, height: number, reject: (kind: 'shape' | 'region') => never): AtlasFrameLayout;
export {};
}
declare module '__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts' {
import type { RenderEffect2D } from '__egret_types_egret3d__/packages/runtime/dist/renderEffect.d.ts';
import type { Point2D, Rectangle2D, SharedMaterial2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { BoundsQueryOptions } from '__egret_types_egret3d__/packages/runtime/dist/displayBounds.d.ts';
import type { CoordinateQueryOptions } from '__egret_types_egret3d__/packages/runtime/dist/displayCoordinates.d.ts';
import { EventDispatcher } from '__egret_types_egret3d__/packages/runtime/dist/EventDispatcher.d.ts';
import { ASSERT_ATTACHABLE, ASSERT_BINDABLE, OWNERSHIP_CHILDREN } from '__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
/** A live display node; detach and terminal dispose are separate operations. */
export class DisplayObject extends EventDispatcher {
    constructor();
    /** Explicit input regions are separate from rendering content and opacity. */
    get touchEnabled(): boolean;
    set touchEnabled(value: boolean);
    get hitArea(): Rectangle2D | undefined;
    set hitArea(value: Rectangle2D | undefined);
    get x(): number;
    set x(value: number);
    get y(): number;
    set y(value: number);
    /** Local pivot in logical pixels; finite values are stored without coercion. */
    get anchorOffsetX(): number;
    set anchorOffsetX(value: number);
    /** The pivot remains readable after disposal; writes obey node/Engine life. */
    get anchorOffsetY(): number;
    set anchorOffsetY(value: number);
    get scaleX(): number;
    set scaleX(value: number);
    get scaleY(): number;
    set scaleY(value: number);
    get rotation(): number;
    set rotation(value: number);
    /** Degrees by which the y axis is turned beyond the rotation, so that upright lines lean. 0 unless set. */
    get skewX(): number;
    set skewX(value: number);
    /** Degrees by which the x axis is turned beyond the rotation, so that level lines slope. 0 unless set. */
    get skewY(): number;
    set skewY(value: number);
    /** A name the application gives the object, for `getChildByName`. Empty unless set; it changes nothing that is drawn. */
    get name(): string;
    set name(value: string);
    /**
     * The width the object takes on its parent: the width of what it and its children draw, in its own units, times its
     * scaleX without the sign. Setting it sets scaleX, keeping its sign, so that the width becomes the value; an object
     * that draws nothing has no width to scale and refuses any but 0.
     */
    get width(): number;
    set width(value: number);
    /** As `width`, down the object and with scaleY. */
    get height(): number;
    set height(value: number);
    get alpha(): number;
    set alpha(value: number);
    get visible(): boolean;
    set visible(value: boolean);
    /** A complete material value overrides the nearest inherited value. */
    get sharedMaterial(): SharedMaterial2D | null;
    set sharedMaterial(value: SharedMaterial2D | null);
    /**
     * How what this object and its children draw is combined with what is under it, by Egret's names: `add` brightens,
     * `multiply` darkens, `screen` lightens softly and `erase` takes away by its alpha. It is the blend of `sharedMaterial`:
     * setting it keeps the material's tints and replaces only its blend, and a child with a material of its own keeps that.
     */
    get blendMode(): 'normal' | 'add' | 'multiply' | 'screen' | 'erase';
    set blendMode(value: 'normal' | 'add' | 'multiply' | 'screen' | 'erase');
    /** Shared backends execute effects; legacy captures explicitly refuse them. */
    get renderEffect(): RenderEffect2D | undefined;
    set renderEffect(value: RenderEffect2D | undefined);
    /**
     * Egret's `mask`. A display object masks this one with its Graphics, as `renderEffect = { shapeMask }`, and is not
     * drawn while it masks; a rectangle in this object's own units clips it, as `clipRect`. `undefined` or `null` takes
     * either away. Reading it gives the shape mask, else the clip rectangle. Setting a shape mask keeps the effect's other
     * parts and replaces an image mask.
     */
    get mask(): DisplayObject | Rectangle2D | undefined;
    set mask(value: DisplayObject | Rectangle2D | null | undefined);
    /** An ordering boundary is metadata, not another display or resource owner. */
    get renderBoundary(): 'none' | 'isolate';
    set renderBoundary(value: 'none' | 'isolate');
    get clipRect(): Rectangle2D | undefined;
    set clipRect(value: Rectangle2D | undefined);
    get parent(): DisplayObjectContainer | undefined;
    get isDisposed(): boolean;
    /** Map logical coordinates through the actual root, including its transform. */
    localToGlobal(localX?: number, localY?: number, options?: CoordinateQueryOptions): Point2D;
    /** Solve the stored world matrix and return one owned, frozen point. */
    globalToLocal(globalX?: number, globalY?: number, options?: CoordinateQueryOptions): Point2D;
    /** Measure descendant-transformed content in this node's local coordinates. */
    getBounds(options?: BoundsQueryOptions): Rectangle2D;
    protected assertUsable(): void;
    protected eventParent(): EventDispatcher | undefined;
    [ASSERT_BINDABLE](): void;
    [ASSERT_ATTACHABLE](): void;
    [OWNERSHIP_CHILDREN](): readonly object[];
    /** Mark terminal before removing listeners, so callback reentry sees disposal. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/renderEffect.d.ts' {
import type { Rectangle2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Bitmap } from '__egret_types_egret3d__/packages/runtime/dist/Bitmap.d.ts';
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts';
/** Render-only subtree effect. The mask borrows its Bitmap's existing texture lease.
 * maskRect is in the affected node's local coordinates; mask display transforms
 * and opacity do not apply. The mask is not removed from its own display tree. */
export interface RenderEffect2D {
    readonly blurRadius?: number;
    readonly alphaMask?: Bitmap;
    readonly maskRect?: Rectangle2D;
    /**
     * A mask of vector shapes, as Egret's `mask = displayObject`: what the node draws shows only where this Sprite's
     * Graphics covers, faded where they are translucent. On the stage with the node it masks where it is, as in Egret;
     * off the stage it is placed as if it were a child of the node. Only its own drawing counts, not its children's, and
     * its alpha and visibility do not. On the stage it is not drawn while it masks, as in Egret. One effect has an alpha
     * mask or a shape mask.
     */
    readonly shapeMask?: DisplayObject;
    /**
     * Twenty numbers, as Egret's ColorMatrixFilter: four rows of red, green, blue and alpha, each four factors and an
     * offset from 0 to 255. Applied to colour as it is seen, without its alpha multiplied in, after the blur.
     */
    readonly colorMatrix?: readonly number[];
    /** A glow from the alpha of what is drawn, as Egret's GlowFilter; with an offset it is a drop shadow. */
    readonly glow?: RenderGlow2D;
    /** A hard line of a colour around what is drawn, a few pixels wide. One effect has a glow or an outline. */
    readonly outline?: RenderOutline2D;
}
/** A glow around a node's picture, or, moved by an offset, a drop shadow. */
export interface RenderGlow2D {
    /** 0xRRGGBB. */
    readonly color: number;
    /** 0 to 1; defaults to 1. */
    readonly alpha?: number;
    /** How far it spreads, 0 to 16 logical pixels; defaults to 6, as Egret's. */
    readonly blur?: number;
    /** What its spread alpha is multiplied by, 0 to 255; defaults to 2, as Egret's. */
    readonly strength?: number;
    /** Glow inside the edge instead of outside it. */
    readonly inner?: boolean;
    /** Show the glow alone, without what it glows around. */
    readonly knockout?: boolean;
    /** Where the glow is moved to, in logical pixels of the surface, -256 to 256: a drop shadow. */
    readonly offsetX?: number;
    readonly offsetY?: number;
}
/** An outline around a node's picture: its color, width and alpha. */
export interface RenderOutline2D {
    /** 0xRRGGBB. */
    readonly color: number;
    /** 1 to 8 logical pixels. */
    readonly width: number;
    /** 0 to 1; defaults to 1. */
    readonly alpha?: number;
}
export function setRenderEffect(node: DisplayObject, input: RenderEffect2D | undefined): void;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/displayBounds.d.ts' {
import type { Rectangle2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** Receiver-inclusive node and content budgets for logical local measurement. */
export interface BoundsQueryOptions {
    readonly maxNodes?: number;
    readonly maxPrimitives?: number;
}
/** Private state only: no display-class value import, resource lookup or public hook. */
export function queryDisplayBounds(receiver: unknown, options: unknown): Rectangle2D;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/displayCoordinates.d.ts' {
import type { Point2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** Receiver-inclusive ancestor budget; omitted maxNodes defaults to 4096. */
export interface CoordinateQueryOptions {
    readonly maxNodes?: number;
}
/** Private identity/state authority excludes getters and subclass hooks. */
export function queryDisplayPoint(receiver: unknown, x: unknown, y: unknown, options: unknown, inverse: boolean): Point2D;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/EventDispatcher.d.ts' {
import type { CancellationSignal } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
import { Event } from "__egret_types_egret3d__/packages/runtime/dist/Event.d.ts";
import type { EventType } from "__egret_types_egret3d__/packages/runtime/dist/Event.d.ts";
export interface EventListenerOptions {
    readonly signal?: CancellationSignal;
    readonly capture?: boolean;
    readonly once?: boolean;
    readonly priority?: number;
}
/** Internal caller has admitted this complete route through private display state. */
export function dispatchDisplayInputEvent<T>(target: EventDispatcher, event: Event<T>, ancestors: readonly EventDispatcher[]): boolean;
/** Synchronous typed listeners with a frozen route and per-dispatch candidates. */
export class EventDispatcher {
    constructor();
    protected assertUsable(): void;
    protected eventParent(): EventDispatcher | undefined;
    /** Async handlers are excluded by types and rejected if returned at runtime. */
    on<T, H extends (event: Event<T>) => unknown>(type: EventType<T>, handler: H & (Extract<ReturnType<H>, PromiseLike<unknown>> extends never ? unknown : never), options?: EventListenerOptions): () => void;
    private candidates;
    /** Ordinary public dispatch retains subclass preflight and route hooks. */
    dispatchEvent<T>(event: Event<T>): boolean;
    protected clearListeners(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/Event.d.ts' {
import type { EventDispatcher } from "__egret_types_egret3d__/packages/runtime/dist/EventDispatcher.d.ts";
const PAYLOAD_TYPE: unique symbol;
/** Descriptor identity and invariant payload type belong together. */
export interface EventType<T> {
    readonly key: string;
    readonly bubbles: boolean;
    readonly cancelable: boolean;
    readonly [PAYLOAD_TYPE]?: (payload: T) => T;
}
/** How events of a type travel: whether they bubble and whether they can be cancelled. */
export interface EventTypeOptions {
    readonly bubbles?: boolean;
    readonly cancelable?: boolean;
}
/** Matching uses descriptor object identity; equal key strings do not alias types. */
export function createEventType<T>(key: string, options?: EventTypeOptions): EventType<T>;
/** Where an event is on its way: going down to its target, at it, or coming back up. */
export type EventPhase = "capturing" | "atTarget" | "bubbling";
interface DispatchState {
    active: boolean;
    stopped: boolean;
    immediate: boolean;
    prevented: boolean;
    target: EventDispatcher | undefined;
    currentTarget: EventDispatcher | undefined;
    phase: EventPhase | undefined;
}
/** One typed payload with synchronous dispatch state; concurrent reuse is rejected. */
export class Event<T> {
    readonly type: EventType<T>;
    readonly payload: T;
    constructor(type: EventType<T>, payload: NoInfer<T>);
    get target(): EventDispatcher | undefined;
    get currentTarget(): EventDispatcher | undefined;
    get eventPhase(): EventPhase | undefined;
    get defaultPrevented(): boolean;
    stopPropagation(): void;
    stopImmediatePropagation(): void;
    preventDefault(): void;
}
/** Package-internal state operations, omitted from @egret/engine exports. */
export function beginDispatch(event: object, target: EventDispatcher): DispatchState;
export function visitDispatch(event: object, current: EventDispatcher, phase: EventPhase): void;
/** Keep target/defaultPrevented for inspection; clear transient dispatch pointers. */
export function endDispatch(event: object): void;
export {};
}
declare module '__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts' {
import { DisplayObject } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts";
import { OWNERSHIP_CHILDREN } from "__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts";
/** Ordered display children with atomic reparenting and ownership-aware cleanup. */
export class DisplayObjectContainer extends DisplayObject {
    constructor();
    /** Suppressed descendants never implicitly retarget to this container. */
    get touchChildren(): boolean;
    set touchChildren(value: boolean);
    get numChildren(): number;
    [OWNERSHIP_CHILDREN](): readonly object[];
    /** Subclass hooks run in preflight; final binding and reparenting use internal state. */
    addChild<T extends DisplayObject>(child: T): T;
    /** Insert at an inclusive index; subclass callbacks finish before one private plan. */
    addChildAt<T extends DisplayObject>(child: T, index: number): T;
    /** Detach without disposing or transferring the cleanup owner. */
    removeChild<T extends DisplayObject>(child: T): T;
    /** Detach every direct child without disposing nodes or transferring owners. */
    removeChildren(): void;
    /** The first child with this name, or undefined. Children's own children are not looked at. */
    getChildByName(name: string): DisplayObject | undefined;
    getChildAt(index: number): DisplayObject;
    /** Return a genuine direct child's current zero-based index without mutation. */
    getChildIndex(child: DisplayObject): number;
    setChildIndex(child: DisplayObject, index: number): void;
    private validateIndex;
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/bitmapDisplayState.d.ts' {
import type { AtlasFrameLayout } from '__egret_types_egret3d__/packages/runtime/dist/atlasFrameLayout.d.ts';
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts';
import type { AssetLease } from '__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture } from '__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts';
import type { TextureRegion2D, TextureViewRegion2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export interface BitmapCaptureState {
    readonly layout?: AtlasFrameLayout;
    readonly lease: AssetLease<Texture>;
    readonly sourceRect: TextureRegion2D;
    readonly viewRegion: TextureViewRegion2D | null;
    readonly width: number;
    readonly height: number;
}
/** Call-local internal read view; it grants no lease or published-state authority. */
export interface BitmapCaptureView {
    read(node: DisplayObject): BitmapCaptureState | undefined;
}
/** A registered cleared slot remains different from an unregistered receiver. */
export function hasBitmapState(value: unknown): boolean;
/** Read cached metadata only; this port grants no live image entitlement. */
export function readBitmapState(node: DisplayObject): BitmapCaptureState | undefined;
/** Bitmap alone writes its slot, preserving existing mutation/lifetime guards. */
export function writeBitmapState(node: DisplayObject, value: BitmapCaptureState | undefined): void;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/bitmapImage.d.ts' {
import type { ImageData2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { AssetLease } from '__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture, TextureSnapshot2D } from '__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts';
/** Exact entitlement precedes value/live checks; public value getters are not authority. */
export function readBitmapImage(lease: AssetLease<Texture>): TextureSnapshot2D;
/**
 * The image of a lease that `readBitmapImage` has admitted before: the same entitlement, value and live
 * checks with the same refusals, and no record made. A lease stays a lease, so that one check is not repeated.
 */
export function readBitmapSource(lease: AssetLease<Texture>): ImageData2D;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/Stage.d.ts' {
import { DisplayObjectContainer } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts";
import type { DisplayObject } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts";
import type { HitTestOptions } from "__egret_types_egret3d__/packages/runtime/dist/displayHitTest.d.ts";
import { ASSERT_ATTACHABLE } from "__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts";
import type { EngineContext } from "__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts";
export let createStage: (engine: EngineContext) => Stage;
/** Created and bound by Engine; there is no implicit global stage. */
export class Stage extends DisplayObjectContainer {
    private constructor();
    /** Pick one authored input area after complete structural/arithmetic admission. */
    hitTest(globalX: number, globalY: number, options?: HitTestOptions): DisplayObject | undefined;
    [ASSERT_ATTACHABLE](): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/displayHitTest.d.ts' {
import type { Point2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts';
/** Receiver-inclusive whole-tree admission precedes all hit arithmetic. */
export interface HitTestOptions {
    readonly maxNodes?: number;
}
/**
 * Whether a point, in a node's own units, is on what the node itself draws: one of its filled rectangles, a triangle
 * of its shapes, or its bitmap's rectangle. A node that is touch enabled and has no hit area is hit by this.
 */
export function containsOwnPaint(node: DisplayObject, point: Point2D): boolean;
/** Private state only; all active arithmetic completes before a borrowed result. */
export function queryDisplayHit(receiver: unknown, x: unknown, y: unknown, options: unknown): DisplayObject | undefined;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/sharedFrameCapture.d.ts' {
import type { SharedGeometry2D, SharedMaterial2D, SharedPage2D, SharedRegion2D, SharedRenderCommand2D, TexturedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Stage } from '__egret_types_egret3d__/packages/runtime/dist/Stage.d.ts';
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import type { BitmapCaptureView } from '__egret_types_egret3d__/packages/runtime/dist/bitmapDisplayState.d.ts';
export interface CapturedSharedContent2D {
    readonly commands: readonly SharedRenderCommand2D[];
    readonly pages: readonly SharedPage2D[];
    readonly regions: readonly SharedRegion2D[];
    readonly materials: readonly SharedMaterial2D[];
    readonly geometries: readonly (TexturedGeometry2D | SharedGeometry2D)[];
}
/**
 * Iterative capture. All mutable owners stay inside this invocation, except what each node keeps of its own
 * derived records.
 */
export function collectSharedFrameContent(stage: Stage): CapturedSharedContent2D;
/** Runtime-private Stage-owned detached capture; never forwarded from the runtime root. */
export function collectDetachedSharedFrameContent(stage: Stage, root: DisplayObject): CapturedSharedContent2D;
/** The same capture with nothing kept read or written: every record is derived anew. Never forwarded by a package root. */
export function collectFreshSharedFrameContent(stage: Stage): CapturedSharedContent2D;
/** Runtime-private fixed Bitmap assembly; never forwarded by a package root. */
export function collectPreparedSharedFrameContent(stage: Stage, view: BitmapCaptureView): CapturedSharedContent2D;
/** Private single-edge overlay; ordinary capture always uses the unchanged live readers. */
export function collectSubtreeSharedFrameContent(stage: Stage, target: DisplayObjectContainer, candidate: DisplayObject): CapturedSharedContent2D;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/engineAffinity.d.ts' {
import type { EngineContext } from '__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts';
export const engines: WeakMap<object, EngineContext>;
export function engineOf(value: object): EngineContext | undefined;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/displayTreeState.d.ts' {
import type { DisplayObject } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts";
import type { DisplayObjectContainer } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts";
export { assertLive, childAtOf, childCountOf, childrenOf, isDisplayNode, isStageRoot, isTerminated, parentOf } from "__egret_types_egret3d__/packages/runtime/dist/displayNodeState.d.ts";
export function registerNode(node: DisplayObject): void;
export function registerContainer(node: DisplayObjectContainer): void;
/** Authenticate an actual registered container without inspecting its shape. */
export function assertContainer(value: object): void;
export function markStageRoot(node: DisplayObject): void;
/** Read the exact direct-child index in O(n), without a snapshot or callbacks. */
export function childIndexOf(parent: DisplayObjectContainer, child: DisplayObject): number;
export function assertAttachable(node: DisplayObject): void;
export function assertNoCycle(parent: DisplayObjectContainer, child: DisplayObject): void;
export function detachNode(child: DisplayObject): void;
/** Caller has completed validation; mutation has no subclass callbacks. */
export function attachNode(parent: DisplayObjectContainer, child: DisplayObject): void;
export function removeNode(parent: DisplayObjectContainer, child: DisplayObject): void;
/** Preflight every direct edge, then detach the batch without user callbacks. */
export function detachChildren(parent: DisplayObjectContainer): void;
export function setNodeIndex(parent: DisplayObjectContainer, child: DisplayObject, index: number): void;
export function terminateNode(node: DisplayObject): void;
/** Runtime-private records preserve ordered refusals until after Engine selection. */
export interface CapturedInsertionNode {
    readonly node: DisplayObject | undefined;
    readonly actualParent: DisplayObjectContainer | undefined;
    readonly children: readonly DisplayObject[] | undefined;
    readonly genuine: boolean;
    readonly terminated: boolean;
    readonly stageRoot: boolean;
    readonly repeated: boolean;
    readonly edgeAgrees: boolean;
}
export interface CapturedChildInsertion {
    readonly receiver: DisplayObjectContainer;
    readonly child: DisplayObject;
    readonly receiverTree: readonly CapturedInsertionNode[];
    readonly incomingTree: readonly CapturedInsertionNode[];
    readonly receiverAncestors: readonly DisplayObject[];
    readonly repeatedAncestor: boolean;
    readonly targetChildren: readonly DisplayObject[];
    readonly oldParent: DisplayObjectContainer | undefined;
    readonly sourceChildren: readonly DisplayObject[] | undefined;
    readonly sourceEdges: readonly CapturedInsertionNode[];
    readonly sourceContainerGenuine: boolean;
    readonly oldIndex: number;
}
/** The publication port receives fully allocated replacements, never public tokens. */
export interface PreparedInsertionTree {
    readonly capture: CapturedChildInsertion;
    readonly effectiveIndex: number;
    readonly targetReplacement: DisplayObject[] | undefined;
    readonly sourceReplacement: DisplayObject[] | undefined;
    readonly parentChanged: boolean;
}
/** Capture the complete posthook authority once, without semantic refusals or hooks. */
export function captureChildInsertion(receiver: DisplayObjectContainer, child: DisplayObject): CapturedChildInsertion;
/** Inclusive index checks never coerce boxed, string or other caller values. */
export function assertChildInsertionIndex(receiver: DisplayObjectContainer, index: number): void;
/** Engine openness is checked by ownership before these ordered root semantics. */
export function validateCapturedInsertionRoots(capture: CapturedChildInsertion, index: number): void;
/** Identity, life and edge checks precede the corresponding recorded affinity check. */
export function validateCapturedInsertionNode(record: CapturedInsertionNode): void;
/** Validate every current distinct-source direct edge, including unrelated siblings. */
export function validateCapturedInsertionSource(capture: CapturedChildInsertion): void;
/** Build both replacements solely from the validated capture; no mapping writes occur. */
export function prepareCapturedInsertionTree(capture: CapturedChildInsertion, index: number): PreparedInsertionTree;
/** Publication uses captured native writes only: source, target, then moved parent. */
export function publishCapturedInsertionTree(plan: PreparedInsertionTree): void;
/** UI-only preallocated list replacement, after complete private validation. */
export interface UiTreeReplacement {
    readonly parent: DisplayObjectContainer;
    readonly previous: readonly DisplayObject[];
    readonly next: DisplayObject[];
}
export function captureUiChildren(parent: DisplayObjectContainer): DisplayObject[];
export function validateUiChildren(parent: DisplayObjectContainer, expected: readonly DisplayObject[]): boolean;
export function publishUiTree(replacements: readonly UiTreeReplacement[]): void;
/** One validated borrowed-child replacement; all storage was allocated in preparation. */
export function publishPreparedChildren(parent: DisplayObjectContainer, previous: readonly DisplayObject[], next: DisplayObject[]): void;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/displayNodeState.d.ts' {
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import type { Stage } from '__egret_types_egret3d__/packages/runtime/dist/Stage.d.ts';
export const nodes: WeakSet<object>;
export const terminated: WeakSet<object>;
export const roots: WeakSet<object>;
export const parents: WeakMap<DisplayObject, DisplayObjectContainer>;
export const childLists: WeakMap<DisplayObjectContainer, DisplayObject[]>;
/** Identity-only authentication never reads a forged or proxied Stage. */
export function isStageRoot(value: unknown): value is Stage;
export function isDisplayNode(value: object): value is DisplayObject;
export function isTerminated(node: DisplayObject): boolean;
export function parentOf(node: DisplayObject): DisplayObjectContainer | undefined;
/** Return a snapshot so callers cannot mutate the authoritative child list. */
export function childrenOf(node: DisplayObject): readonly DisplayObject[];
/** Callback-free O(1) readers for budgeted traversal; never clone the list. */
export function childCountOf(node: DisplayObject): number;
export function childAtOf(node: DisplayObject, index: number): DisplayObject | undefined;
export function assertLive(node: DisplayObject): void;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/assetManagerOwnerState.d.ts' {
import type { AssetAcquireOptions, AssetProvider } from "__egret_types_egret3d__/packages/runtime/dist/AssetManager.d.ts";
import type { AssetLease } from "__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts";
import type { AssetRef, AssetType } from "__egret_types_egret3d__/packages/runtime/dist/AssetRef.d.ts";
import type { EngineContext } from "__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts";
/** @internal Narrow immutable group assembly; no manager or owner lookup escapes. */
export interface AssetGroupOperations {
    readonly admitGroupRefs: (refs: readonly unknown[]) => void;
    readonly acquire: <T>(ref: AssetRef<T>, options?: AssetAcquireOptions) => Promise<AssetLease<T>>;
    readonly claimGroupLease: (lease: unknown, group: object) => void;
    readonly releaseGroupLease: (lease: unknown) => void;
}
/** Private authority installed only by authentic AssetManager construction. */
interface AssetManagerOwner {
    readonly context: EngineContext;
    readonly assertOpen: () => void;
    readonly register: <T>(type: AssetType<T>, provider: AssetProvider<NoInfer<T>>) => void;
    readonly acquire: <T>(ref: AssetRef<T>, options?: AssetAcquireOptions) => Promise<AssetLease<T>>;
    readonly invalidate: <T>(ref: AssetRef<T>) => void;
}
/** Called once from the manager constructor; no cache or provider import is needed. */
export function registerAssetManagerOwner(manager: object, owner: AssetManagerOwner): void;
/** Return the immutable intrinsic operations, never a structural caller port. */
export function requireAssetManagerOwner(value: unknown): AssetManagerOwner;
/** Only pre-commit preparation can be retried; the release callback is idempotent. */
export function beginTextCacheCreation(manager: object): () => void;
/** Consume the sole lifetime before provider registration or the fixed 32 ref IDs. */
export function commitTextCacheLifetime(manager: object, closeCache: () => void): void;
/** Make the manager unavailable without invoking any cache or external callback. */
export function markAssetManagerOwnerClosed(manager: object): void;
/** Consume first; trusted cache close handles and diagnoses its own cleanup faults. */
export function closeOwnedTextCache(manager: object): void;
/** One additional fixed paragraph profile shares the same manager and shutdown boundary. */
export function beginParagraphCacheCreation(manager: object): () => void;
export function commitParagraphCacheLifetime(manager: object, close: () => void): void;
export {};
}
declare module '__egret_types_egret3d__/packages/runtime/dist/AssetManager.d.ts' {
import type { CancellationSignal } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
import { AssetLease } from "__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts";
import type { AssetRef, AssetType } from "__egret_types_egret3d__/packages/runtime/dist/AssetRef.d.ts";
import type { EngineContext } from "__egret_types_egret3d__/packages/runtime/dist/ownership.d.ts";
import type { AssetLoadContext } from "__egret_types_egret3d__/packages/runtime/dist/assetState.d.ts";
export type { AssetLoadContext } from "__egret_types_egret3d__/packages/runtime/dist/assetState.d.ts";
/** Loads the value an asset reference names, and disposes of it when it is no longer held. */
export interface AssetProvider<T> {
    load(ref: AssetRef<T>, context: AssetLoadContext): Promise<T>;
    dispose(value: T): void;
}
/** Options of one acquisition: a signal that cancels it. */
export interface AssetAcquireOptions {
    readonly signal?: CancellationSignal;
}
export let createAssetManager: (engine: EngineContext) => AssetManager;
/** CPU acquisition only: demand retains values; completed unused values are evicted. */
export class AssetManager {
    #private;
    private closed;
    private taskId;
    private leaseId;
    private readonly providers;
    private readonly identities;
    private readonly current;
    private readonly entries;
    private constructor();
    private assertOpen;
    /** Snapshot method identity and receiver once, including getter reentry checks. */
    register<T>(type: AssetType<T>, provider: AssetProvider<NoInfer<T>>): void;
    /** The executor commits an entry and its first waiter before any loader callback. */
    acquire<T>(ref: AssetRef<T>, options?: AssetAcquireOptions): Promise<AssetLease<T>>;
    private identityFor;
    /** Authenticate all positions without reserving identity or creating demand. */
    private admitGroupRefs;
    /** Lease identity, affinity and one cleanup owner are checked before publication. */
    private claimGroupLease;
    /** Invalidation changes future routing, while old demand keeps its own entry. */
    invalidate<T>(ref: AssetRef<T>): void;
    private installSignal;
    /** Mark local subscription inert before adapter removal; throws retain diagnostics. */
    private detach;
    private start;
    private receive;
    private deliver;
    private failWaiter;
    private failEntry;
    /** Remove only this entry: old-generation cleanup cannot delete its replacement. */
    private markTerminal;
    private isTerminal;
    private retireUnused;
    /** One attempted disposal per successful result, even if the disposer throws. */
    private cleanup;
    private diagnose;
    /** Close the gate and revoke every local demand before the first external hook. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/AssetRef.d.ts' {
const ASSET_VALUE: unique symbol;
/** Factory identity prevents equal names from aliasing; the phantom is invariant. */
export interface AssetType<T> {
    readonly name: string;
    readonly is: (value: unknown) => value is T;
    readonly [ASSET_VALUE]?: (value: T) => T;
}
/** A stable manager-local identity paired with its invariant value descriptor. */
export interface AssetRef<T> {
    readonly type: AssetType<T>;
    readonly id: string;
}
/** Makes an asset type from a name and a check that a loaded value is of that type. */
export function createAssetType<T>(name: string, is: (value: unknown) => value is T): AssetType<T>;
/** Keep the caller's valid ID byte-for-byte; whitespace is not normalization. */
export function createAssetRef<T>(type: AssetType<T>, id: string): AssetRef<T>;
export function assertAssetType(type: unknown): asserts type is AssetType<never>;
/** Authentication checks happen before reading any structural lookalike getter. */
export function assertAssetRef(ref: unknown): asserts ref is AssetRef<never>;
export {};
}
declare module '__egret_types_egret3d__/packages/runtime/dist/assetState.d.ts' {
import type { CancellationSignal } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
import type { AssetLease } from "__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts";
import type { AssetRef } from "__egret_types_egret3d__/packages/runtime/dist/AssetRef.d.ts";
import type { CancellationController } from "__egret_types_egret3d__/packages/runtime/dist/CancellationController.d.ts";
/** Erased callbacks stay inside the manager; public generics remain invariant. */
export interface ProviderBinding {
    readonly load: (ref: AssetRef<never>, context: AssetLoadContext) => Promise<unknown>;
    readonly dispose: (value: unknown) => void;
}
/** What a provider is given with each load: the signal that tells it the load is no longer wanted. */
export interface AssetLoadContext {
    readonly signal: CancellationSignal;
    readonly resourceGeneration: number;
    readonly taskId: number;
}
export interface Identity {
    readonly type: object;
    generation: number;
}
/** Installing is a transaction: detach waits until addEventListener has returned. */
export interface Waiter {
    pending: boolean;
    installing: boolean;
    listening: boolean;
    readonly signal: CancellationSignal | undefined;
    readonly listener: () => void;
    readonly resolve: (lease: AssetLease<unknown>) => void;
    readonly reject: (cause: unknown) => void;
    readonly entry: Entry;
}
export interface Entry {
    readonly ref: AssetRef<never>;
    readonly provider: ProviderBinding;
    readonly controller: CancellationController;
    readonly generation: number;
    readonly taskId: number;
    readonly waiters: Set<Waiter>;
    readonly leases: Set<AssetLease<unknown>>;
    state: "loading" | "ready" | "terminal";
    started: boolean;
    hasValue: boolean;
    cleanupAttempted: boolean;
    value: unknown;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/diagnostics.d.ts' {
import type { Diagnostic, DiagnosticHandler } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
/** Observer failures have no authority to interrupt cancellation or cleanup. */
export function reportDiagnostic(handler: DiagnosticHandler | undefined, diagnostic: Diagnostic): void;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/Sprite.d.ts' {
import { DisplayObjectContainer } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import { Graphics } from '__egret_types_egret3d__/packages/runtime/dist/Graphics.d.ts';
/** Stable drawing facade; a Sprite never shares or rebinds its Graphics. */
export class Sprite extends DisplayObjectContainer {
    readonly graphics: Graphics;
    constructor();
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/Graphics.d.ts' {
import type { DisplayObject } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts";
import type { AssetLease } from "__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts";
import type { Texture } from "__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts";
import type { LineCaps, LineJoints } from "__egret_types_egret3d__/packages/runtime/dist/graphicsShape.d.ts";
/** How a line's ends and corners are drawn, and its dashes. */
export interface LineStyleOptions {
    /** The ends of an open line: flat at the point ("none", as before), a half circle, or a half square. */
    readonly caps?: LineCaps;
    /** The outside of a corner: a point ("miter", as before), an arc, or a flat cut. */
    readonly joints?: LineJoints;
    /** A mitre longer than this many half-widths is cut flat. 4 unless given; at least 1. */
    readonly miterLimit?: number;
    /** The lengths of a dash and of a gap, in turn, in the node's units. An odd count is taken twice over. */
    readonly dash?: readonly number[];
}
/** A colour of a gradient: where it is, from 0 at the start to 1 at the end, its colour, and its alpha, 1 unless given. */
export interface GradientColorStop {
    readonly offset: number;
    readonly color: number;
    readonly alpha?: number;
}
/** The matrix of an older gradient call: it places a square 1638.4 units wide, centred on the origin, in the node. */
export interface GradientBoxMatrix {
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly tx: number;
    readonly ty: number;
}
/**
 * Drawing state belongs to one node; every shape snapshots its fill and its line. A node that draws only filled
 * rectangles keeps them as rectangles. Any other shape, and any line, makes the node's drawing one list of triangles
 * in drawing order, and a curve is drawn as straight pieces within a quarter unit of it. Edges are a stair of pixels
 * unless `smoothing` is set.
 */
export class Graphics {
    private readonly owner;
    private fill;
    private line;
    private soft;
    constructor(owner: DisplayObject);
    /**
     * How far, in the node's units, the edge of each shape and line drawn from now on fades to nothing: 0, which it is
     * at first, to 8. One unit smooths an edge at the size it was drawn. A band of triangles is added around the shape,
     * which is that much larger. A fill under a line has no band of its own. Filled rectangles alone stay rectangles,
     * and an image fill has no band.
     */
    get smoothing(): number;
    set smoothing(value: number);
    private edged;
    beginFill(value: number, alpha?: number): this;
    /** The line of the shapes drawn after it: its width in the node's units, colour and alpha. No width, or 0, ends the line. */
    lineStyle(thickness?: number, value?: number, alpha?: number, options?: LineStyleOptions): this;
    /** A fill whose colour runs along the line from one point to another, and stays the end colours beyond them. */
    beginLinearGradientFill(x0: number, y0: number, x1: number, y1: number, stops: readonly GradientColorStop[]): this;
    /** A fill whose colour runs from a centre out to a circle, or to an ellipse when `radiusY` is given, and stays the last colour beyond it. */
    beginRadialGradientFill(x: number, y: number, radius: number, stops: readonly GradientColorStop[], radiusY?: number): this;
    /**
     * A gradient fill as older code gives it: "linear" or "radial", colours, alphas, ratios from 0 to 255, and a matrix
     * that places the gradient's square of 1638.4 units, centred on the origin, in the node. Without a matrix that
     * square is where it is.
     */
    beginGradientFill(type: "linear" | "radial", colors: readonly number[], alphas: readonly number[], ratios: readonly number[], matrix?: GradientBoxMatrix): this;
    /**
     * Gives the line set by `lineStyle` a gradient instead of its colour, as older code gives it: the arguments of
     * `beginGradientFill`. Its width, ends, corners and dashes stay; its colours and alphas are the gradient's. It does
     * nothing while there is no line, and the next `lineStyle` ends it.
     */
    lineGradientStyle(type: "linear" | "radial", colors: readonly number[], alphas: readonly number[], ratios: readonly number[], matrix?: GradientBoxMatrix): this;
    /** Gives the line a gradient along the line from one point to another, as `beginLinearGradientFill` gives a fill. */
    lineLinearGradientStyle(x0: number, y0: number, x1: number, y1: number, stops: readonly GradientColorStop[]): this;
    /** Gives the line a gradient from a centre outwards, as `beginRadialGradientFill` gives a fill. */
    lineRadialGradientStyle(x: number, y: number, radius: number, stops: readonly GradientColorStop[], radiusY?: number): this;
    drawRect(x: number, y: number, width: number, height: number): this;
    drawCircle(x: number, y: number, radius: number): this;
    /** An ellipse inside the rectangle of this corner and size. */
    drawEllipse(x: number, y: number, width: number, height: number): this;
    /** A rectangle whose corners are quarter ellipses: `ellipseWidth` and `ellipseHeight` are the whole widths and heights of those ellipses. */
    drawRoundRect(x: number, y: number, width: number, height: number, ellipseWidth: number, ellipseHeight?: number): this;
    /** Starts a new part of the path at a point. A path is filled and lined with the fill and line it was begun under. */
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    /** A curve from where the path is to an anchor, bent towards one control point. */
    curveTo(controlX: number, controlY: number, anchorX: number, anchorY: number): this;
    /** A curve from where the path is to an anchor, bent towards two control points. */
    cubicCurveTo(controlX1: number, controlY1: number, controlX2: number, controlY2: number, anchorX: number, anchorY: number): this;
    /** An arc of a circle, in radians from the positive x axis, clockwise on the screen unless `anticlockwise`. A path already begun is joined to its start by a line. */
    drawArc(x: number, y: number, radius: number, startAngle: number, endAngle: number, anticlockwise?: boolean): this;
    /** Ends the fill. A path drawn under it is filled as it stands. */
    endFill(): this;
    /** Removes everything drawn and ends the fill and the line. Returns the graphics, so drawing can follow at once. */
    clear(): this;
    /**
     * A fill of an image. `lease` is the lease of a texture that is a whole image, not a part of an atlas. `matrix`
     * places the image in the node: its pixel (x, y) is drawn at `a·x + c·y + tx`, `b·x + d·y + ty`; without it a pixel
     * is one unit and the image starts at the node's origin. The image repeats unless `repeat` is false, and then its
     * edge pixels go on outwards. Keep the lease for as long as the drawing is shown.
     */
    beginBitmapFill(lease: AssetLease<Texture>, matrix?: GradientBoxMatrix, repeat?: boolean): this;
    private gradient;
    private lineGradient;
    private paintRequired;
    /** The node's triangles, begun with the rectangles it has drawn so far. */
    private shape;
    private path;
    /** The part of the path being drawn; a path that was not begun with moveTo begins at the origin. */
    private current;
    /** A path becomes triangles when its fill or line ends, or another shape is drawn over it. */
    private finishPath;
    private outline;
    /** What the node's drawing is before a shape or a point is added, so that one that does not fit can be taken back. */
    private mark;
    /** Refuses a drawing one geometry could not hold, leaving the node as it was, then publishes the change. */
    private changed;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/graphicsShape.d.ts' {
import type { ImageData2D, Matrix2D, Rectangle2D, SharedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { ShapeGradient } from '__egret_types_egret3d__/packages/runtime/dist/graphicsFill.d.ts';
import type { AssetLease } from '__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture } from '__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts';
/**
 * An image as a fill: the lease of its texture, whether it repeats, and the map from a node's units to the image, in
 * which 0 to 1 is once across it: `u = a·x + c·y + tx` and `v = b·x + d·y + ty`.
 */
export interface ShapeBitmap {
    readonly lease: AssetLease<Texture>;
    readonly repeat: boolean;
    readonly width: number;
    readonly height: number;
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly tx: number;
    readonly ty: number;
}
/** `feather` is how far, in the node's units, the edge of what is painted fades to nothing; none when it is not there. */
export interface ShapePaint {
    readonly color: number;
    readonly alpha: number;
    readonly gradient?: ShapeGradient | undefined;
    readonly bitmap?: ShapeBitmap | undefined;
    readonly feather?: number | undefined;
}
export type LineCaps = 'none' | 'round' | 'square';
export type LineJoints = 'miter' | 'round' | 'bevel';
/** A line: its width, how its ends and corners are drawn, and the lengths of its dashes and gaps in turn, if it is dashed. */
export interface ShapeLine extends ShapePaint {
    readonly width: number;
    readonly caps: LineCaps;
    readonly joints: LineJoints;
    readonly miterLimit: number;
    readonly dash: readonly number[] | undefined;
}
/** A path being drawn with moveTo and lineTo: its paints, and each subpath as x, y pairs. */
export interface ShapePath {
    readonly fill: ShapePaint | undefined;
    readonly line: ShapeLine | undefined;
    readonly subpaths: number[][];
}
/**
 * Triangles that are drawn together: x, y of each vertex; linear-light r, g, b and alpha of each vertex; where each
 * vertex is in its image; three vertex numbers for each triangle. They are over one white pixel, or over an image.
 */
export interface ShapeBatch {
    positions: number[];
    colors: number[];
    uvs: number[];
    indices: number[];
    bitmap: ShapeBitmap | undefined;
}
/** A drawing in order: the batches that are finished, and the one being added to. A fill of another image begins a batch. */
export interface ShapeDrawing extends ShapeBatch {
    done: ShapeBatch[];
}
export interface ShapeState extends ShapeDrawing {
    path: ShapePath | undefined;
    /** What the lists and the path give, made when capture or bounds first ask after a change. */
    resolved: ResolvedShape | undefined;
}
/** One geometry for each batch that has a triangle, in drawing order, with the image it is drawn over if it has one. */
export interface ResolvedPart {
    readonly geometry: SharedGeometry2D;
    readonly bitmap: ShapeBitmap | undefined;
}
export interface ResolvedShape {
    readonly parts: readonly ResolvedPart[];
    readonly bounds: Rectangle2D;
}
/** The most one node's shapes may hold: what one shared geometry takes. */
export const GRAPHICS_SHAPE_LIMITS: Readonly<{
    maxVertices: 65536;
    maxIndices: 196608;
    maxLogicalBytes: 4980736;
    maxPathPoints: 8192;
    maxLineWidth: 1024;
    maxDashes: 16384;
    maxGradientStops: 16;
    maxFillTriangles: 16384;
    maxBatches: 16;
    maxRepeatPixels: 8192;
}>;
/** The one white pixel every shape samples: its colour is the colour of its vertices. */
export const SHAPE_PAGE: ImageData2D;
export const SHAPE_REGION: Readonly<{
    packed: Readonly<{
        x: 0;
        y: 0;
        width: 1;
        height: 1;
    }>;
    logicalWidth: 1;
    logicalHeight: 1;
    trimX: 0;
    trimY: 0;
    quarterTurn: 0;
}>;
export function createShapeState(): ShapeState;
/** A copy that can be drawn on without changing the drawing it was made from. */
export function copyDrawing(from: ShapeDrawing): ShapeDrawing;
type Target = ShapeDrawing;
/** A convex outline as a fan from its first corner. */
export function fillConvex(target: Target, outline: readonly number[], color: ShapePaint): void;
/** Any simple outline, by cutting ears. An outline that crosses itself is filled without a promise about where. */
export function fillPolygon(target: Target, outline: readonly number[], color: ShapePaint): void;
/**
 * What closed outlines cover, filled. One outline that does not cross itself is cut into ears; several, or one that
 * crosses itself, are filled by the non-zero rule, so an outline drawn the other way round inside another is a hole.
 * A gradient is given as the colours of the corners, with triangles cut until that is close enough.
 * False when the fill would take more triangles than one fill may.
 */
export function fillOutlines(target: Target, outlines: readonly (readonly number[])[], convex: boolean, color: ShapePaint, edge?: boolean): boolean;
/**
 * A line of a width along points. Two pieces meet at a corner in one point on its inside, so a translucent line is not
 * darker there; its outside is a mitre, cut to a bevel when longer than `miterLimit` half-widths, a bevel or an arc.
 * An open line ends flat, in a half square or in a half circle. False when its dashes are more than a line may have.
 */
export function strokeLine(target: Target, line: readonly number[], closed: boolean, style: ShapeLine): boolean;
/** How many straight pieces a curve of this radius is drawn with: each is within a quarter unit of the curve. */
export function curveSegments(radius: number): number;
/** An ellipse as an outline, starting at its right and going on through its bottom. */
export function ellipseOutline(cx: number, cy: number, rx: number, ry: number): number[];
/** A rectangle whose corners are quarter ellipses of the two radii. */
export function roundRectOutline(x: number, y: number, width: number, height: number, rx: number, ry: number): number[];
/** The points of an arc after its first, which the caller has already placed. */
export function arcPoints(cx: number, cy: number, radius: number, start: number, end: number, anticlockwise: boolean): number[];
/** The points of a curve of two or three control points after its first, which is `from`. */
export function bezierPoints(from: readonly [number, number], controls: readonly number[], to: readonly [number, number]): number[];
/** A shape drawn at once: its fill under its line. False when it is more than a fill or a line may be. */
export function addOutline(target: Target, outline: readonly number[], convex: boolean, fill: ShapePaint | undefined, line: ShapeLine | undefined): boolean;
/** The triangles of a path: its parts filled together as closed outlines, then each lined, closed only where its ends meet. */
export function addPath(target: Target, path: ShapePath): boolean;
/** Whether a drawing of this many vertices and indices is one a node may hold. */
export function shapeFits(vertices: number, indices: number): boolean;
/** Whether a drawing is one a node may hold: every batch within what one geometry takes, and no more batches than a node has. */
export function drawingFits(drawing: ShapeDrawing): boolean;
/** The geometries and bounds of a node's shapes, or undefined while they hold no triangle. */
export function resolveShape(shape: ShapeState): ResolvedShape | undefined;
/** The image of a mask, the region of it that is whole, and where it lies in the masked node's units. */
export interface ShapeMaskImage {
    readonly image: ImageData2D;
    readonly region: {
        readonly packed: Rectangle2D;
        readonly logicalWidth: number;
        readonly logicalHeight: number;
        readonly trimX: 0;
        readonly trimY: 0;
        readonly quarterTurn: 0;
    };
    readonly rect: Rectangle2D;
}
/** The most pixels a side of a mask's image has, and how many samples a pixel takes on each side. */
export const SHAPE_MASK_LIMITS: Readonly<{
    maxEdge: 2048;
    samples: 4;
}>;
/**
 * The image of what a mask draws, its filled rectangles and its drawing placed by `matrix` in the masked node's units,
 * at `scale` pixels to a unit of that node. `mask` is what the image is kept for.
 */
export function shapeMaskImage(mask: object, primitives: readonly {
    readonly rect: Rectangle2D;
    readonly alpha: number;
}[], shape: ResolvedShape | undefined, matrix: Matrix2D, scale: number): ShapeMaskImage;
export {};
}
declare module '__egret_types_egret3d__/packages/runtime/dist/graphicsFill.d.ts' {
export interface GradientStop {
    readonly offset: number;
    readonly color: number;
    readonly alpha: number;
}
/**
 * A gradient as the map from a node's units to its own: `u = a·x + c·y + tx` and `v = b·x + d·y + ty`. A linear gradient
 * runs from u = 0 to u = 1; a radial one from the point u = v = 0 to the circle of radius 1.
 */
export interface ShapeGradient {
    readonly radial: boolean;
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly tx: number;
    readonly ty: number;
    readonly stops: readonly GradientStop[];
}
/** The linear-light red, green and blue and the alpha of a gradient at a point. Stops are mixed as sRGB values, as a canvas mixes them. */
export function gradientColor(gradient: ShapeGradient, x: number, y: number, out: number[], at?: number): void;
/** Whether an outline, taken as closed, has two sides that cross. */
export function outlineCrosses(points: readonly number[]): boolean;
/**
 * The triangles of what closed outlines cover by the non-zero rule, as x, y of each corner, three corners to a
 * triangle; undefined when there would be more than `maxTriangles`. The plane is cut into bands at every corner and
 * crossing; in a band no two sides cross, so what is inside lies between pairs of sides. Triangles that meet along a
 * band's edge share every corner on it, so no seam opens between bands under any transform.
 */
export function fillNonZero(outlines: readonly (readonly number[])[], maxTriangles: number): number[] | undefined;
/**
 * Cuts triangles until the colours of their corners, mixed across each side, stay within the tolerance of the gradient.
 * A side's test depends on its endpoints. The triangle budget can still stop adjacent subdivisions at different depths.
 * When supplied, boundary masks are replaced in the output order. Only the children of an original boundary inherit it.
 */
export function refineForGradient(triangles: readonly number[], gradient: ShapeGradient, maxTriangles: number, boundary?: number[]): number[];
}
declare module '__egret_types_egret3d__/packages/runtime/dist/geometry.d.ts' {
/** A place: `x` and `y`. */
export class Point {
    x: number;
    y: number;
    constructor(x?: number, y?: number);
    /** The distance from the origin. */
    get length(): number;
    setTo(x: number, y: number): this;
    clone(): Point;
    copyFrom(source: {
        readonly x: number;
        readonly y: number;
    }): void;
    equals(other: {
        readonly x: number;
        readonly y: number;
    }): boolean;
    /** A new point that is this one moved by another. */
    add(other: {
        readonly x: number;
        readonly y: number;
    }): Point;
    /** A new point that is this one less another. */
    subtract(other: {
        readonly x: number;
        readonly y: number;
    }): Point;
    /** Moves it by an amount. */
    offset(dx: number, dy: number): void;
    /** Scales it to a length, keeping its direction. A point at the origin stays there. */
    normalize(thickness: number): void;
    toString(): string;
    static distance(a: {
        readonly x: number;
        readonly y: number;
    }, b: {
        readonly x: number;
        readonly y: number;
    }): number;
    /** The point a fraction `f` of the way from `b` to `a`: `a` at 1, `b` at 0, as Egret's. */
    static interpolate(a: {
        readonly x: number;
        readonly y: number;
    }, b: {
        readonly x: number;
        readonly y: number;
    }, f: number): Point;
    /** The point at a length and an angle in radians from the origin. */
    static polar(length: number, angle: number): Point;
}
/** A rectangle: its top left corner `x`, `y`, and its `width` and `height`. */
export class Rectangle {
    x: number;
    y: number;
    width: number;
    height: number;
    constructor(x?: number, y?: number, width?: number, height?: number);
    get left(): number;
    /** Moves the left side, keeping the right side where it is. */
    set left(value: number);
    get right(): number;
    set right(value: number);
    get top(): number;
    /** Moves the top side, keeping the bottom side where it is. */
    set top(value: number);
    get bottom(): number;
    set bottom(value: number);
    get topLeft(): Point;
    set topLeft(value: {
        readonly x: number;
        readonly y: number;
    });
    get bottomRight(): Point;
    set bottomRight(value: {
        readonly x: number;
        readonly y: number;
    });
    setTo(x: number, y: number, width: number, height: number): this;
    clone(): Rectangle;
    copyFrom(source: RectangleLike): void;
    equals(other: RectangleLike): boolean;
    /** Whether it has no area. */
    isEmpty(): boolean;
    setEmpty(): void;
    /** Whether a point is inside it: its left and top sides count, its right and bottom do not. */
    contains(x: number, y: number): boolean;
    containsPoint(point: {
        readonly x: number;
        readonly y: number;
    }): boolean;
    /** Whether another rectangle lies wholly inside it. An empty one lies nowhere. */
    containsRect(other: RectangleLike): boolean;
    /** Whether the two share some area. */
    intersects(other: RectangleLike): boolean;
    /** The area the two share, or an empty rectangle. */
    intersection(other: RectangleLike): Rectangle;
    /** The least rectangle holding both. An empty one adds nothing. */
    union(other: RectangleLike): Rectangle;
    /** Grows it by `dx` on the left and on the right, and `dy` at the top and at the bottom. */
    inflate(dx: number, dy: number): void;
    inflatePoint(point: {
        readonly x: number;
        readonly y: number;
    }): void;
    offset(dx: number, dy: number): void;
    offsetPoint(point: {
        readonly x: number;
        readonly y: number;
    }): void;
    toString(): string;
}
/** Anything with a rectangle's x, y, width and height. */
export interface RectangleLike {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/**
 * A matrix of the plane, as Egret's and a canvas's: a point (x, y) goes to (a·x + c·y + tx, b·x + d·y + ty).
 * `concat`, `rotate`, `scale` and `translate` add a change after the ones it has; `prepend` adds one before them.
 */
export class Matrix {
    a: number;
    b: number;
    c: number;
    d: number;
    tx: number;
    ty: number;
    constructor(a?: number, b?: number, c?: number, d?: number, tx?: number, ty?: number);
    setTo(a: number, b: number, c: number, d: number, tx: number, ty: number): this;
    clone(): Matrix;
    copyFrom(source: MatrixLike): this;
    equals(other: MatrixLike): boolean;
    identity(): void;
    /** Adds another matrix's change after this one's. */
    concat(other: MatrixLike): void;
    /** The same as `concat`. */
    append(a: number, b: number, c: number, d: number, tx: number, ty: number): this;
    /** Adds a change before this one's. */
    prepend(a: number, b: number, c: number, d: number, tx: number, ty: number): this;
    /** Turns it into its inverse. One with no inverse becomes what Egret made of it: no scale, and its move reversed. */
    invert(): void;
    /** Adds a turn by an angle in radians. */
    rotate(angle: number): void;
    scale(sx: number, sy: number): void;
    translate(dx: number, dy: number): void;
    /** Where a point goes. */
    transformPoint(x: number, y: number, result?: Point): Point;
    /** Where a direction goes: the change without its move. */
    deltaTransformPoint(point: {
        readonly x: number;
        readonly y: number;
    }): Point;
    /** Sets it to scale, then turn by an angle in radians, then move. */
    createBox(scaleX: number, scaleY: number, rotation?: number, tx?: number, ty?: number): void;
    /**
     * Sets it to the matrix `beginGradientFill` takes for a box of a width and height at `tx`, `ty`, turned by an
     * angle in radians: the gradient's own square of 1638.4 units fitted to the box.
     */
    createGradientBox(width: number, height: number, rotation?: number, tx?: number, ty?: number): void;
    toString(): string;
}
/** Anything with a 2D matrix's six numbers. */
export interface MatrixLike {
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly tx: number;
    readonly ty: number;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/Mesh2D.d.ts' {
import type { TexturedGeometry2D, SharedGeometry2D } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
import type { AssetLease } from "__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts";
import { DisplayObject } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts";
import type { Texture } from "__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts";
/** A display leaf borrowing an exact lease and an immutable owned geometry. */
export class Mesh2D<G extends TexturedGeometry2D | SharedGeometry2D = TexturedGeometry2D> extends DisplayObject {
    /** Opaque producer binding: scene traversal exposes neither its borrowed lease nor a content writer. */
    static createBinding<G extends TexturedGeometry2D | SharedGeometry2D>(textureLease: AssetLease<Texture>, geometry: G): {
        readonly node: DisplayObject;
        prepare(lease: AssetLease<Texture>, geometry: G): {
            commit(): void;
            abort(): void;
        };
        beginDispose(): () => void;
        dispose(): void;
    };
    constructor(textureLease: AssetLease<Texture>, geometry: G);
    /** Cached identity-only reads remain valid after clear or terminal disposal. */
    get textureLease(): AssetLease<Texture> | undefined;
    get geometry(): G | undefined;
    setContent(textureLease: AssetLease<Texture>, geometry: G): void;
    /** Clearing drops only cached content; Engine affinity and caller borrows stay. */
    clear(): void;
    /** Drop the slot before base cleanup; terminal callback reentry sees no content. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/SequencePlayer.d.ts' {
import { Bitmap } from '__egret_types_egret3d__/packages/runtime/dist/Bitmap.d.ts';
import type { SequenceClip, SequencePlaybackMode, SequenceSample } from '__egret_types_egret3d__/packages/runtime/dist/sequenceClip.d.ts';
/** Explicit absolute-time selection borrowing a target and its exact current lease. */
export class SequencePlayer {
    constructor(bitmap: Bitmap, clip: SequenceClip, mode?: SequencePlaybackMode);
    applyAt(elapsedSeconds: number): SequenceSample;
    get lastSample(): SequenceSample | undefined;
    get isDisposed(): boolean;
    /** Drop every borrow; the last owned immutable sample is safe to retain. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/ByteReader.d.ts' {
import type { Disposable } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
/** The order of the bytes of a multi-byte number. */
export type ByteOrder = "bigEndian" | "littleEndian";
/** The largest snapshot a ByteReader reads, in bytes. */
export const BYTE_READER_LIMITS: Readonly<{
    readonly maxBytes: 16777216;
}>;
/** Read-only owned binary snapshot. Explicit Scope.use() can own its lifetime. */
export class ByteReader implements Disposable {
    private readonly byteReaderBrand;
    constructor(source: Uint8Array<ArrayBuffer>, endian?: ByteOrder);
    get length(): number;
    get position(): number;
    get bytesAvailable(): number;
    get disposed(): boolean;
    get endian(): ByteOrder;
    set endian(value: ByteOrder);
    seek(position: number): void;
    skip(count: number): void;
    readByte(): number;
    readUnsignedByte(): number;
    readShort(): number;
    readUnsignedShort(): number;
    readInt(): number;
    readUnsignedInt(): number;
    readFloat(): number;
    readDouble(): number;
    readBytes(count?: number): Uint8Array<ArrayBuffer>;
    /** Terminal release drops both storage references without claiming zeroization. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/displayInputOperations.d.ts' {
import type { DisplayObject } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts";
import type { Event } from "__egret_types_egret3d__/packages/runtime/dist/Event.d.ts";
import type { Stage } from "__egret_types_egret3d__/packages/runtime/dist/Stage.d.ts";
/** Engine assembly port; absent from the public Engine and browser entries. */
export interface DisplayInputOperations {
    pick(x: number, y: number, maxNodes: number): DisplayObject | undefined;
    isAttached(target: DisplayObject, maxNodes: number): boolean;
    dispatch<T>(target: DisplayObject, event: Event<T>, maxNodes: number): boolean;
}
/** Bind only a genuine Stage and its existing private Engine affinity. */
export function createDisplayInputOperations(stage: Stage): DisplayInputOperations;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/ByteWriter.d.ts' {
import type { Disposable } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
import type { ByteOrder } from "__egret_types_egret3d__/packages/runtime/dist/ByteReader.d.ts";
/** The largest capacity a ByteWriter has, in bytes. */
export const BYTE_WRITER_LIMITS: Readonly<{
    readonly maxBytes: 16777216;
}>;
/** Fixed-capacity owned binary appends. Scope.use() can own the writer's lifetime. */
export class ByteWriter implements Disposable {
    private readonly byteWriterBrand;
    constructor(capacity: number, endian?: ByteOrder);
    get capacity(): number;
    get length(): number;
    get remainingCapacity(): number;
    get disposed(): boolean;
    get endian(): ByteOrder;
    set endian(value: ByteOrder);
    writeByte(value: number): void;
    writeUnsignedByte(value: number): void;
    writeShort(value: number): void;
    writeUnsignedShort(value: number): void;
    writeInt(value: number): void;
    writeUnsignedInt(value: number): void;
    writeFloat(value: number): void;
    writeDouble(value: number): void;
    writeBytes(source: Uint8Array<ArrayBuffer>): void;
    toUint8Array(): Uint8Array<ArrayBuffer>;
    /** Terminal release drops storage references; prior snapshots stay independent. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/NineSliceGeometry2D.d.ts' {
import type { TexturedGeometry2D } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
/** Border widths in the same units as the unrotated source crop. */
export interface NineSliceInsets2D {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}
/** The size of a nine-slice picture, the size to stretch it to, and the insets whose corners are not stretched. */
export interface NineSliceGeometry2DOptions {
    readonly sourceWidth: number;
    readonly sourceHeight: number;
    readonly targetWidth: number;
    readonly targetHeight: number;
    readonly insets: NineSliceInsets2D;
}
/** Create an owned immutable stretch grid for an existing Mesh2D texture lease. */
export function createNineSliceGeometry2D(options: NineSliceGeometry2DOptions): TexturedGeometry2D;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/NineSliceBitmap.d.ts' {
import type { AssetLease } from "__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts";
import { DisplayObject } from "__egret_types_egret3d__/packages/runtime/dist/DisplayObject.d.ts";
import type { NineSliceInsets2D } from "__egret_types_egret3d__/packages/runtime/dist/NineSliceGeometry2D.d.ts";
import type { Texture } from "__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts";
/** Required local panel dimensions and fixed source-crop borders. */
export interface NineSliceBitmapOptions {
    readonly width: number;
    readonly height: number;
    readonly insets: NineSliceInsets2D;
}
/** A resizable stretch-only leaf borrowing one exact, caller-owned Texture lease. */
export class NineSliceBitmap extends DisplayObject {
    private readonly nineSliceBitmapBrand;
    constructor(textureLease: AssetLease<Texture>, options: NineSliceBitmapOptions);
    /** Identity-only borrow metadata conveys no live resource entitlement. */
    get textureLease(): AssetLease<Texture> | undefined;
    get targetWidth(): number;
    get targetHeight(): number;
    get insets(): NineSliceInsets2D;
    resize(width: number, height: number): void;
    /** Drop the borrow before base terminal cleanup; the caller still owns it. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/spriteSheet.d.ts' {
import type { Disposable, TextureRegion2D } from "__egret_types_egret3d__/packages/contracts/dist/index.d.ts";
import type { AssetLease } from "__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts";
import type { Bitmap } from "__egret_types_egret3d__/packages/runtime/dist/Bitmap.d.ts";
import type { Texture } from "__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts";
import type { AtlasFrameLayout } from "__egret_types_egret3d__/packages/runtime/dist/atlasFrameLayout.d.ts";
type AtlasRegion = TextureRegion2D & {
    readonly layout?: AtlasFrameLayout;
};
const SPRITE_SHEET_BRAND: unique symbol;
/** One packed absolute rectangle, indexed by its exact UTF-16 name. */
export interface SpriteSheetFrameInput {
    readonly layout?: AtlasFrameLayout;
    readonly name: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** Immutable metadata plus a separately revocable borrow of one original lease. */
export interface SpriteSheet extends Disposable {
    readonly [SPRITE_SHEET_BRAND]: void;
    readonly frameCount: number;
    readonly names: readonly string[];
    readonly atlasWidth: number;
    readonly atlasHeight: number;
    readonly isDisposed: boolean;
    getRegion(name: string): AtlasRegion;
    createBitmap(name: string): Bitmap;
    dispose(): void;
}
/** Build one exact-name table from a genuine full-image lease without acquiring another resource. */
export function createSpriteSheet(atlasLease: AssetLease<Texture>, frames: readonly SpriteSheetFrameInput[], profile?: "trim-rotation-v1"): SpriteSheet;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/assets/bitmapResourceSlot.d.ts' {
import { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { AssetGroupOperations, AssetRef, Bitmap, EngineContext, Texture } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Diagnostic } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** Whether a bitmap resource slot is idle, loading a replacement, ready, failed, conflicted or disposed. */
export type BitmapResourceSlotState = 'idle' | 'pending' | 'ready' | 'failed' | 'conflicted' | 'disposed';
/** Owns only replacement leases; the exact initial Bitmap binding remains borrowed. */
export interface BitmapResourceSlot {
    readonly state: BitmapResourceSlotState;
    replace(ref: AssetRef<Texture>): Promise<void>;
    cancel(reason?: unknown): void;
    dispose(): void;
}
type Operations = Parameters<NonNullable<EngineContext['registerBitmapResourceTarget']>>[1];
export interface BitmapResourceSlotContext {
    assertOpen(): void;
    isEngineScope(scope: unknown): scope is Scope;
    report(diagnostic: Diagnostic): void;
    captureCleanup(cause: unknown): void;
}
export interface BitmapResourceSlotOwner {
    create(scope: unknown, bitmap: unknown): BitmapResourceSlot;
    close(): void;
}
export function createBitmapResourceSlotOwner(context: BitmapResourceSlotContext, acquisitions: AssetGroupOperations, targets: WeakMap<Bitmap, Operations>): BitmapResourceSlotOwner;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/assets/bitmapBindingTicket.d.ts' {
import { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { AssetLease, Bitmap, CapturedSharedContent2D, EngineContext, Stage, Texture } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
/** Publishes borrowed group members once; owns no initial or candidate lease. */
export interface BitmapBindingTicket {
    prepare(members: readonly AssetLease<Texture>[]): void;
    commit(): void;
    dispose(): void;
}
type Operations = Parameters<NonNullable<EngineContext['registerBitmapResourceTarget']>>[1];
export interface BitmapBindingContext {
    assertOpen(): void;
    isEngineScope(scope: unknown): scope is Scope;
}
export interface BitmapBindingOwner {
    capture(scope: unknown, targets: unknown): BitmapBindingTicket;
    readPreparedForCapture(ticket: unknown): Readonly<{
        validate(): void;
        captureContent(stage: Stage): CapturedSharedContent2D;
    }>;
    close(): void;
}
export function createBitmapBindingOwner(context: BitmapBindingContext, targets: WeakMap<Bitmap, Operations>): BitmapBindingOwner;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/time/gameClock.d.ts' {
import type { Diagnostic } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { GameClock, GameClockTick } from '__egret_types_egret3d__/packages/engine/dist/time/gameClockTypes.d.ts';
export interface AdmittedGameClockOptions {
    readonly maxDeltaSeconds: number;
}
export interface GameClockContext {
    assertOpen(): void;
    isEngineScope(scope: unknown): scope is Scope;
    isFrameBusy(): boolean;
    report(diagnostic: Diagnostic): void;
}
export interface GameClockOwner {
    readonly clock: GameClock;
    advance(sourceSeconds: unknown): GameClockTick | undefined;
    close(): void;
    isBusy(): boolean;
    whenIdle(): Promise<void>;
}
/** Admission retains only a frozen scalar, never the caller's option object. */
export function admitGameClockOptions(value: unknown): AdmittedGameClockOptions;
/** Private owner; public facades supply observation and receiver-checked service. */
export function createGameClockOwner(context: GameClockContext, options: AdmittedGameClockOptions): GameClockOwner;
}
declare module '__egret_types_egret3d__/packages/engine/dist/time/gameClockTypes.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
/** The longest step the game clock takes in one tick, in seconds. */
export interface GameClockOptions {
    readonly maxDeltaSeconds?: number;
}
/** Whether the game clock is running, paused or closed. */
export type GameClockState = 'running' | 'paused' | 'closed';
/** One tick of the game clock: its number, the seconds so far and the seconds since the last tick. */
export interface GameClockTick {
    readonly tickId: number;
    readonly elapsedSeconds: number;
    readonly deltaSeconds: number;
}
/** Called on each tick of the game clock. */
export type GameClockHandler = (tick: GameClockTick) => undefined;
const clockBrand: unique symbol;
const subscriptionBrand: unique symbol;
/** A handler's place on the game clock; disposing it stops the calls. */
export interface GameClockSubscription extends Disposable {
    readonly [subscriptionBrand]: true;
    readonly isDisposed: boolean;
    dispose(): void;
}
/** The Engine's game clock: it ticks while running, and handlers are called on each tick. */
export interface GameClock {
    readonly [clockBrand]: true;
    readonly state: GameClockState;
    readonly elapsedSeconds: number;
    readonly tickId: number;
    readonly maxDeltaSeconds: number;
    onTick(scope: Scope, handler: GameClockHandler): GameClockSubscription;
    pause(): void;
    resume(): void;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/time/tweenTypes.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** The easing a tween uses. */
export type TweenEasing = 'linear' | 'quadIn' | 'quadOut' | 'quadInOut';
/** Whether a tween is idle, running, paused, completed, stopped or failed. */
export type TweenState = 'idle' | 'running' | 'paused' | 'completed' | 'stopped' | 'failed';
/** A tween to make: from and to which number, for how long, with which easing, and what it calls. */
export interface TweenOptions {
    readonly from: number;
    readonly to: number;
    readonly durationSeconds: number;
    readonly easing?: TweenEasing;
    readonly onUpdate: (value: number) => undefined;
    readonly onComplete?: () => undefined;
}
const tweenBrand: unique symbol;
/** A number tweened on the game clock: start, pause, resume and stop it, and read its value. */
export interface Tween extends Disposable {
    readonly [tweenBrand]: true;
    readonly state: TweenState;
    readonly isDisposed: boolean;
    readonly elapsedSeconds: number;
    readonly progress: number;
    readonly value: number;
    start(): void;
    pause(): void;
    resume(): void;
    stop(): void;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/assets/assetGroupTypes.d.ts' {
import type { AssetLease } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
const assetGroupBrand: unique symbol;
/** Whether an asset group is loading, ready, failed or disposed. */
export type AssetGroupState = 'pending' | 'ready' | 'failed' | 'disposed';
/** How many of a group's assets load at once. */
export interface AssetGroupOptions {
    readonly concurrency?: number;
}
/** One opaque cleanup owner; members remain borrowed genuine invariant leases. */
export interface AssetGroup<T> {
    readonly [assetGroupBrand]: true;
    readonly state: AssetGroupState;
    readonly ready: Promise<readonly AssetLease<T>[]>;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/assets/manifestResourceTypes.d.ts' {
import type { AssetLease, AssetRef } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
const manifestBindingBrand: unique symbol;
const manifestBindingValue: unique symbol;
const manifestGroupBrand: unique symbol;
/** Immutable resource metadata; only the optional binding factory creates it. */
export interface ManifestBinding {
    readonly [manifestBindingBrand]: true;
}
/** A genuine invariant ref paired with one exact admitted manifest entry. */
export interface ManifestAssetBinding<T> extends ManifestBinding {
    readonly ref: AssetRef<T>;
    readonly [manifestBindingValue]?: (value: T) => T;
}
/** How urgently a manifest group loads: for what is needed now, or in the background. */
export interface ManifestGroupOptions {
    readonly priority?: 'interactive' | 'background';
}
/** Scope-owned dependency group. Member leases are borrowed, never transferred. */
export interface ManifestAssetGroup {
    readonly [manifestGroupBrand]: true;
    readonly ready: Promise<void>;
    get<T>(binding: ManifestAssetBinding<T>): AssetLease<T>;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret3d__/packages/contracts/dist/resources/index.d.ts' {
export { validateResourceBuildPlanDescription, evaluateResourceBuildKeys, validateResourceBuildDescription, admitResourceManifest, buildResourceManifest, serializeResourceManifest, isAdmittedResourceManifest, getResourceManifestIdentityInputs } from '__egret_types_egret3d__/packages/contracts/dist/resources/manifestAdmission.d.ts';
export type { ResourceBuildSourceEntry, ResourceBuildPlanDescription, ResourceBuildKeyEntry, ResourceBuildKeyPlan, ResourceBuildEntry, ResourceBuildDescription, ResourceManifestEntry, AdmittedResourceManifest, ResourceManifestDiagnosticCode, ResourceManifestDiagnostic, ResourceManifestResult, ResourceManifestIdentityInputs } from '__egret_types_egret3d__/packages/contracts/dist/ResourceManifest.d.ts';
export { inspectFontArtifact } from '__egret_types_egret3d__/packages/contracts/dist/resources/fontArtifact.d.ts';
}
declare module '__egret_types_egret3d__/packages/contracts/dist/resources/manifestAdmission.d.ts' {
import type { AdmittedResourceManifest, ResourceBuildDescription, ResourceBuildPlanDescription, ResourceBuildKeyPlan, ResourceManifestIdentityInputs, ResourceManifestResult } from '__egret_types_egret3d__/packages/contracts/dist/ResourceManifest.d.ts';
export function validateResourceBuildPlanDescription(input: unknown): ResourceManifestResult<ResourceBuildPlanDescription>;
export function evaluateResourceBuildKeys(description: ResourceBuildPlanDescription): ResourceManifestResult<ResourceBuildKeyPlan>;
export function validateResourceBuildDescription(input: unknown): ResourceManifestResult<ResourceBuildDescription>;
export function buildResourceManifest(description: ResourceBuildDescription): ResourceManifestResult<AdmittedResourceManifest>;
export function admitResourceManifest(value: unknown): ResourceManifestResult<AdmittedResourceManifest>;
export function isAdmittedResourceManifest(value: unknown): value is AdmittedResourceManifest;
export function serializeResourceManifest(manifest: AdmittedResourceManifest): ResourceManifestResult<string>;
export function getResourceManifestIdentityInputs(manifest: AdmittedResourceManifest, id: string): ResourceManifestIdentityInputs;
}
declare module '__egret_types_egret3d__/packages/contracts/dist/ResourceManifest.d.ts' {
import type { EntityId, JsonObject, ProjectFile, ProjectId, ProjectVersionPins } from '__egret_types_egret3d__/packages/contracts/dist/ProjectFormat.generated.d.ts';
const admittedManifestBrand: unique symbol;
export interface ResourceBuildSourceEntry {
    readonly id: EntityId;
    readonly resourceKind: string;
    readonly source: ProjectFile;
    readonly importer: {
        readonly id: string;
        readonly version: string;
    };
    readonly settings: JsonObject;
    readonly artifactFormatVersion: string;
    readonly targetProfile: string;
    readonly dependencies: readonly EntityId[];
    readonly provenance: JsonObject;
}
export interface ResourceBuildEntry extends ResourceBuildSourceEntry {
    readonly artifact: ProjectFile;
}
export interface ResourceBuildPlanDescription {
    readonly format: 'egret.resource-build-plan/1';
    readonly projectId: ProjectId;
    readonly targetProfile: string;
    readonly versions: ProjectVersionPins;
    readonly entries: readonly ResourceBuildSourceEntry[];
}
export interface ResourceBuildKeyEntry extends ResourceBuildSourceEntry {
    readonly buildKey: string;
}
export interface ResourceBuildKeyPlan {
    readonly format: 'egret.resource-build-keys/1';
    readonly projectId: ProjectId;
    readonly targetProfile: string;
    readonly versions: ProjectVersionPins;
    readonly entries: readonly ResourceBuildKeyEntry[];
}
export interface ResourceBuildDescription {
    readonly format: 'egret.resource-build/1';
    readonly projectId: ProjectId;
    readonly targetProfile: string;
    readonly versions: ProjectVersionPins;
    readonly entries: readonly ResourceBuildEntry[];
}
export interface ResourceManifestEntry extends ResourceBuildEntry {
    readonly buildKey: string;
    readonly runtimeIdentity: string;
}
export interface AdmittedResourceManifest {
    readonly [admittedManifestBrand]: true;
    readonly format: 'egret.resource-manifest/1';
    readonly projectId: ProjectId;
    readonly targetProfile: string;
    readonly versions: ProjectVersionPins;
    readonly entries: readonly ResourceManifestEntry[];
}
export type ResourceManifestDiagnosticCode = 'RESOURCE_INPUT_INVALID' | 'RESOURCE_LIMIT_EXCEEDED' | 'RESOURCE_FORMAT_UNSUPPORTED' | 'RESOURCE_DEPENDENCY_INVALID' | 'RESOURCE_ID_DUPLICATE' | 'RESOURCE_KEY_MISMATCH' | 'RESOURCE_FILE_MISMATCH' | 'RESOURCE_PATH_INVALID';
export interface ResourceManifestDiagnostic {
    readonly code: ResourceManifestDiagnosticCode;
    readonly pointer: string;
    readonly message: string;
}
export type ResourceManifestResult<T> = {
    readonly ok: true;
    readonly value: T;
    readonly diagnostics: readonly [];
} | {
    readonly ok: false;
    readonly diagnostics: readonly [ResourceManifestDiagnostic];
};
export interface ResourceManifestIdentityInputs {
    readonly build: string;
    readonly runtime: string;
}
export {};
}
declare module '__egret_types_egret3d__/packages/contracts/dist/resources/fontArtifact.d.ts' {
/** Bounded SFNT container admission; native decoding still owns glyph/font semantics. */
export function inspectFontArtifact(bytes: Uint8Array): Readonly<{
    format: 'truetype' | 'opentype';
    byteLength: number;
    tables: number;
}>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/sequence/sequencePlaybackTypes.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { SequencePlaybackMode, SequenceSample } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
/** Whether a sequence playback is idle, running, paused, completed, stopped or failed. */
export type SequencePlaybackState = 'idle' | 'running' | 'paused' | 'completed' | 'stopped' | 'failed';
/** Whether a sequence plays once or loops. */
export interface SequencePlaybackOptions {
    readonly mode?: SequencePlaybackMode;
}
const sequencePlaybackBrand: unique symbol;
/** A sequence playing on the game clock: start, pause, resume and stop it, and read its last sample. */
export interface SequencePlayback extends Disposable {
    readonly [sequencePlaybackBrand]: true;
    readonly state: SequencePlaybackState;
    readonly isDisposed: boolean;
    readonly elapsedSeconds: number;
    readonly lastSample: SequenceSample | undefined;
    start(): void;
    pause(): void;
    resume(): void;
    stop(): void;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/core/createEngine.d.ts' {
import type { Engine, EngineOptions } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
/**
 * An Engine without a render port: it captures frames and does not render them.
 * Reserve the surface before startup; failed startup uses the normal close path.
 */
export function createEngine(options: EngineOptions): Promise<Engine>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/core/createEngineForProfile.d.ts' {
import type { SharedFrameProfile2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Engine, EngineOptions } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
/** Exact negotiation completes all successful port reads before semantics. */
export function createEngineForProfile(options: EngineOptions, profile: SharedFrameProfile2D): Promise<Engine>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/time/motion.d.ts' {
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
/** How a step runs from its start to its end: a name, or a function from 0–1 to 0–1 (it may pass both on the way). */
export type MotionEasing = MotionEasingName | ((fraction: number) => number);
/** The name of an easing a motion step can use. */
export type MotionEasingName = 'linear' | 'quadIn' | 'quadOut' | 'quadInOut' | 'cubicIn' | 'cubicOut' | 'cubicInOut' | 'quartIn' | 'quartOut' | 'quartInOut' | 'sineIn' | 'sineOut' | 'sineInOut' | 'expoIn' | 'expoOut' | 'expoInOut' | 'backIn' | 'backOut' | 'backInOut' | 'elasticOut' | 'bounceOut';
/** Whether a motion is idle, running, paused, finished or stopped. */
export type MotionState = 'idle' | 'running' | 'paused' | 'finished' | 'stopped';
/** A chain of steps for one object. Steps are added before `start`; the calls return the motion, so they chain. */
export interface Motion<T extends object> {
    readonly state: MotionState;
    /** Moves the named numbers of the object from what they are when the step begins to these values, over seconds. */
    to(values: {
        readonly [K in keyof T]?: number;
    }, seconds: number, easing?: MotionEasing): this;
    /** Holds for seconds. */
    wait(seconds: number): this;
    /** Calls a function when the chain reaches it. */
    call(callback: () => void): this;
    /** Runs the chain this many times in all; without a number, until it is stopped. */
    loop(times?: number): this;
    /** Called once when the last step of the last run has ended. */
    onFinish(callback: () => void): this;
    start(): this;
    pause(): void;
    resume(): void;
    /** Ends the motion where it is. The object keeps the values it has. */
    stop(): void;
}
/**
 * A motion of one object: `animate(engine, scope, sprite).to({ x: 100, alpha: 0.5 }, 0.5, 'quadOut').wait(0.2).to({ x: 0 }, 0.5).start()`.
 * It runs on the Engine's clock, like a tween, and ends with its scope.
 */
export function animate<T extends object>(engine: Engine, scope: Scope, target: T): Motion<T>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/time/timer.d.ts' {
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
/** Calls a function every `delay` seconds, `repeatCount` times or until it is stopped, as Egret's Timer. */
export interface Timer {
    /** Seconds between calls. It can be changed while it runs; the next call comes that long after the last. */
    delay: number;
    /** How many calls in all before it completes; 0 for no end. */
    repeatCount: number;
    /** How many calls there have been since it was made or reset. */
    readonly currentCount: number;
    readonly running: boolean;
    /** Called each time, with the count so far. Several can be added; they are called in the order they were. */
    onTimer(callback: (count: number) => void): this;
    /** Called once, after the last call of a timer with a `repeatCount`. */
    onComplete(callback: () => void): this;
    start(): this;
    /** Stops it, keeping its count; `start` waits a whole delay again before the next call, as Egret's did. */
    stop(): this;
    /** Stops it and sets its count back to 0. */
    reset(): this;
}
/** A call to come: `cancel` takes it back if it has not been made. */
export interface Delayed {
    readonly done: boolean;
    cancel(): void;
}
/**
 * A timer: `createTimer(engine, scope, 1, 5).onTimer(n => …).onComplete(() => …).start()`. A frame longer than the
 * delay makes as many calls as the delay fits into it, so a count of seconds stays right however the frames fall.
 */
export function createTimer(engine: Engine, scope: Scope, delay: number, repeatCount?: number): Timer;
/** Calls a function once, `seconds` from now on the Engine's clock, as Egret's setTimeout. */
export function after(engine: Engine, scope: Scope, seconds: number, callback: () => void): Delayed;
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/gameDragDrop.d.ts' {
import { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { DisplayObjectContainer, Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
import type { PointerInput } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInputTypes.d.ts';
export interface GesturePoint {
    readonly x: number;
    readonly y: number;
    readonly localX: number;
    readonly localY: number;
}
/** A place something can be dropped, and what it does with what is dropped on it. */
export interface DropTarget<T> {
    readonly node: DisplayObject;
    /** Whether it takes this. Everything unless given. */
    readonly accepts?: (data: T) => boolean;
    /** Something was let go over it. */
    readonly drop: (data: T, at: GesturePoint) => void;
    /** Something is dragged over it (true) or away from it (false), for a highlight. */
    readonly hover?: (data: T, over: boolean) => void;
}
/** Something that can be dragged: what it carries, and the picture that follows the finger. */
export interface DragSource<T> {
    readonly node: DisplayObject;
    /** What is carried; undefined when there is nothing to carry now, such as an empty slot. */
    readonly data: () => T | undefined;
    /** The picture that follows the finger, made when a drag starts and removed when it ends. */
    readonly ghost?: (data: T) => DisplayObject;
}
/** Drag and drop to make: its engine, scope and input, and the layer the picture that follows the finger is drawn in. */
export interface DragAndDropOptions {
    readonly engine: Engine;
    readonly scope: Scope;
    readonly input: PointerInput;
    /** Where the picture that follows the finger goes: a layer over everything it is dragged across. */
    readonly layer: DisplayObjectContainer;
    /** As for gestures: how far a contact moves before it is a drag. 12 unless given. */
    readonly slop?: number;
    /** Optional owning view policy; legacy callers retain their existing geometric target behavior. */
    readonly sourceAllowed?: (node: DisplayObject) => boolean;
    readonly targetAt?: (node: DisplayObject, x: number, y: number) => boolean;
    /** Native one-finger ownership ignores additional contacts even on the same source. */
    readonly ignoreAdditionalContacts?: boolean;
    /** Host-owned ghost admission and retirement; the legacy browser does not supply these callbacks. */
    readonly admitGhost?: (ghost: DisplayObject) => void;
    readonly retireGhost?: (ghost: DisplayObject, reason: 'detached' | 'abandoned') => void;
}
/** Sources and targets of drag and drop. Each registration returns its removal. */
export interface DragAndDrop<T> {
    source(source: DragSource<T>): () => void;
    target(target: DropTarget<T>): () => void;
    /** What is being dragged now, if anything. */
    readonly dragging: T | undefined;
    dispose(): void;
}
/** Host owner extension; the original public DragAndDrop contract remains unchanged. */
export interface GameDragOwner<T> extends DragAndDrop<T> {
    /** Retire a carry when its owning view is no longer interactive. */
    sync(): void;
}
/** One exact source/contact owns a drag until release, cancellation or source retirement. */
export function createDragAndDrop<T>(options: DragAndDropOptions): GameDragOwner<T>;
/** Existing browser gestures resolve the same owner through the already required Engine root import. */
export const gameDragRuntime: Readonly<{
    createDragAndDrop: typeof createDragAndDrop;
}>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/pointerInputTypes.d.ts' {
import type { DisplayObject, EventType, Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { PointerCancelReason, PointerContact, PointerEventKind, PointerRouter } from '__egret_types_egret3d__/packages/runtime/dist/input/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
export type { PointerCancelReason, PointerContact, PointerEventKind, PointerSample, PointerSession, PointerType, PointerUpdate, PointerRouterState } from '__egret_types_egret3d__/packages/runtime/dist/input/index.d.ts';
/** A pointer contact and the target it went to, and why it was cancelled. */
export interface PointerNotification {
    readonly kind: PointerEventKind;
    readonly contact: PointerContact;
    readonly target: DisplayObject | undefined;
    readonly reason?: PointerCancelReason;
    /** Present on a terminal `end`: whether the event was actually dispatched to a target path. */
    readonly delivered?: boolean;
}
/** Pointer input to make: its engine and scope, the surface's size, its limits, and what is called. */
export interface PointerInputOptions {
    readonly engine: Engine;
    readonly scope: Scope;
    readonly width: number;
    readonly height: number;
    /**
     * For a stage whose size changes, as one fitted with `planScreen` does when the screen turns: its size now. A host
     * that maps the page to the stage reads it for each event; `width` and `height` unless given.
     */
    readonly size?: () => {
        readonly width: number;
        readonly height: number;
    };
    readonly maxNodes?: number;
    readonly capacity?: number;
    readonly onContact?: (notification: PointerNotification) => void;
}
/** The event types pointer input dispatches: begin, move, end, cancel and tap. */
export interface PointerInputEvents {
    readonly begin: EventType<PointerContact>;
    readonly move: EventType<PointerContact>;
    readonly end: EventType<PointerContact>;
    readonly cancel: EventType<PointerContact & {
        readonly reason: PointerCancelReason;
    }>;
    /** After an `end` on the target its contact began on, no more than 12 stage units from where it began. */
    readonly tap: EventType<PointerContact>;
}
/** Scope-owned input for an explicitly supplied logical host stream. */
export interface PointerInput extends PointerRouter<DisplayObject> {
    readonly events: PointerInputEvents;
    /** Terminal and contact observations after creation, without adding a host input path. */
    observe(listener: (notification: PointerNotification) => void): () => void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/input/index.d.ts' {
export { createPointerRouter } from "__egret_types_egret3d__/packages/runtime/dist/input/PointerRouter.d.ts";
export type { PointerType, PointerEventKind, PointerRouterState, PointerCancelReason, PointerSession, PointerSample, PointerUpdate, PointerContact, PointerRouterOptions, PointerRouter } from "__egret_types_egret3d__/packages/runtime/dist/input/types.d.ts";
}
declare module '__egret_types_egret3d__/packages/runtime/dist/input/PointerRouter.d.ts' {
import type { PointerRouter, PointerRouterOptions } from "__egret_types_egret3d__/packages/runtime/dist/input/types.d.ts";
/** Independent simultaneous contacts, with no host access or retained event history. */
export function createPointerRouter<T extends object>(options: PointerRouterOptions<T>): PointerRouter<T>;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/input/types.d.ts' {
/** What made a pointer: a mouse, a finger or a pen. */
export type PointerType = "mouse" | "touch" | "pen";
/** What happened to a pointer: it went down, moved, went up or was cancelled. */
export type PointerEventKind = "begin" | "move" | "end" | "cancel";
/** Whether a pointer router passes input on, holds it, or has closed. */
export type PointerRouterState = "active" | "suspended" | "closed";
/** Why a pointer was cancelled. */
export type PointerCancelReason = "pointercancel" | "lostcapture" | "blur" | "hidden" | "pagehide" | "viewport" | "owner" | "suspended" | "dispose" | "error";
const sessionIdentity: unique symbol;
/** Only the creating router admits this frozen identity; host IDs may be reused. */
export interface PointerSession {
    readonly [sessionIdentity]: true;
    readonly generation: number;
    readonly id: number;
    readonly pointerId: number;
    readonly pointerType: PointerType;
}
/** Where a pointer is on the stage, which buttons it holds, and when, with its pressure and size where the device gives them. */
export interface PointerUpdate {
    readonly globalX: number;
    readonly globalY: number;
    readonly buttons: number;
    readonly timestamp: number;
    readonly pressure?: number;
    readonly width?: number;
    readonly height?: number;
}
/** One pointer's state at one moment: which pointer it is, what made it and where it is. */
export interface PointerSample extends PointerUpdate {
    readonly pointerId: number;
    readonly pointerType: PointerType;
}
/** A retained value: sequence orders all contacts on this router. */
export interface PointerContact extends PointerUpdate {
    readonly session: PointerSession;
    readonly sequence: number;
    readonly viewportRevision: number;
}
export interface PointerRouterOptions<T extends object> {
    readonly capacity?: number;
    readonly viewportRevision?: number;
    readonly pick: (globalX: number, globalY: number) => T | undefined;
    readonly eligible: (target: T) => boolean;
    readonly dispatch: (kind: PointerEventKind, contact: PointerContact, target: T | undefined, reason?: PointerCancelReason) => void;
}
/** DOM-free routing kernel; the owner supplies picking and eligibility authority. */
export interface PointerRouter<T extends object> {
    readonly state: PointerRouterState;
    readonly contacts: readonly PointerContact[];
    readonly viewportRevision: number;
    begin(sample: PointerSample): PointerSession | undefined;
    move(session: PointerSession, update: PointerUpdate): boolean;
    end(session: PointerSession, update: PointerUpdate): boolean;
    cancel(session: PointerSession, reason: PointerCancelReason): boolean;
    cancelAll(reason: PointerCancelReason): void;
    capture(session: PointerSession, target: T): boolean;
    releaseCapture(session: PointerSession): boolean;
    sync(): void;
    setViewportRevision(revision: number): void;
    setInteractive(interactive: boolean): void;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/kit.d.ts' {
/** DOM-free parts a game builds on: named input actions, versioned saves, repeatable random numbers, sound cues, asset bundles and a table of words in each language. */
export { createInputActions, describeInputBinding } from '__egret_types_egret3d__/packages/engine/dist/input/inputActions.d.ts';
export type { InputActionDefinition, InputActionKind, InputActionMap, InputActions, InputBinding, InputBindingSlot, InputBindingsSave, InputVector } from '__egret_types_egret3d__/packages/engine/dist/input/inputActions.d.ts';
export { createMemorySaveStorage, createSaveStore } from '__egret_types_egret3d__/packages/engine/dist/kit/saveStore.d.ts';
export type { SaveProblem, SaveProblemKind, SaveStorage, SaveStore, SaveStoreOptions } from '__egret_types_egret3d__/packages/engine/dist/kit/saveStore.d.ts';
export { shapeOf } from '__egret_types_egret3d__/packages/engine/dist/kit/saveShape.d.ts';
export type { SaveRule, SaveShape } from '__egret_types_egret3d__/packages/engine/dist/kit/saveShape.d.ts';
export { createRandom, hashSeed } from '__egret_types_egret3d__/packages/engine/dist/kit/random.d.ts';
export type { Random, RandomState } from '__egret_types_egret3d__/packages/engine/dist/kit/random.d.ts';
export { createAudioCues, encodeWav } from '__egret_types_egret3d__/packages/engine/dist/audio/audioCues.d.ts';
export type { AudioCueDefinition, AudioCuePlayOptions, AudioCues, AudioCuesOptions } from '__egret_types_egret3d__/packages/engine/dist/audio/audioCues.d.ts';
export { ASSET_BUNDLE_HEADER_BYTES, assetBundleCheck, planAssetBundleRanges, readAssetBundleHeader, readAssetBundleIndex, sliceAssetBundle, writeAssetBundle } from '__egret_types_egret3d__/packages/engine/dist/assets/assetBundle.d.ts';
export type { AssetBundleEntry, AssetBundleIndex, AssetBundleInput } from '__egret_types_egret3d__/packages/engine/dist/assets/assetBundle.d.ts';
export { QUALITY_TIERS, pickQualityFiles, pickQualityVariant, runHeadless } from '__egret_types_egret3d__/packages/engine/dist/kit/gameRun.d.ts';
export type { HeadlessGame, HeadlessRunOptions, HeadlessRunResult, QualityTier } from '__egret_types_egret3d__/packages/engine/dist/kit/gameRun.d.ts';
export { createTextTable, pickLanguage } from '__egret_types_egret3d__/packages/engine/dist/kit/textTable.d.ts';
export type { TextTable, TextTableOptions, TextTableWords } from '__egret_types_egret3d__/packages/engine/dist/kit/textTable.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/inputActions.d.ts' {
/**
 * One physical control, written as a short string:
 * `Key:KeyW` (a `KeyboardEvent.code`), `Mouse:0` (a button number), `Pad:a` or `Pad:7` (a standard gamepad button
 * name or number), `Pad:leftStick` / `Pad:rightStick` (a stick, for vector actions), `Pad:leftStickX+` (one half of a
 * stick axis, for buttons and axes), and `Touch:<name>` for an on-screen control.
 */
export type InputBinding = string;
/** Whether an action is a button, one axis, or a vector of two. */
export type InputActionKind = 'button' | 'axis' | 'vector';
/** An action and the controls that drive it. */
export interface InputActionDefinition {
    /** `button` (the default) is pressed or not; `axis` runs from -1 to 1; `vector` is a direction of length up to 1. */
    readonly kind?: InputActionKind;
    /** For a button: any of these presses it. */
    readonly bindings?: readonly InputBinding[];
    /** For an axis: controls that push it negative and positive. */
    readonly negative?: readonly InputBinding[];
    readonly positive?: readonly InputBinding[];
    /** For a vector: controls for each direction, and sticks or touch sticks that give the whole vector. */
    readonly up?: readonly InputBinding[];
    readonly down?: readonly InputBinding[];
    readonly left?: readonly InputBinding[];
    readonly right?: readonly InputBinding[];
    readonly sticks?: readonly InputBinding[];
    /** Analog input below this is taken as nothing. Defaults to 0.2. */
    readonly deadZone?: number;
}
/** Actions by name, with the controls that drive each. */
export type InputActionMap = Readonly<Record<string, InputActionDefinition>>;
/** A slot of an action that a binding can be put in: `bindings`, `negative`, `positive`, `up`, ... */
export type InputBindingSlot = 'bindings' | 'negative' | 'positive' | 'up' | 'down' | 'left' | 'right' | 'sticks';
/** The value of a vector action, each axis -1 to 1. */
export interface InputVector {
    readonly x: number;
    readonly y: number;
}
/** Named actions driven by keys, buttons and sticks: what is pressed now, values, rebinding and saving. */
export interface InputActions {
    /** The names of the actions, in the order they were defined. */
    readonly names: readonly string[];
    /** A control was pressed, or moved to `value` (0 to 1). Unknown controls are ignored. */
    press(binding: InputBinding, value?: number): void;
    release(binding: InputBinding): void;
    /** A stick or touch stick points at x, y (each -1 to 1, y down). */
    setStick(binding: InputBinding, x: number, y: number): void;
    /** Lets every control go, as when the page loses focus. */
    releaseAll(): void;
    /** True while a button action is held. */
    pressed(action: string): boolean;
    /** True on the frame a button action went down, or up. */
    justPressed(action: string): boolean;
    justReleased(action: string): boolean;
    /** An axis action from -1 to 1, or a button action as 0 or 1. */
    value(action: string): number;
    /** A vector action, of length at most 1; y is down. */
    vector(action: string): InputVector;
    /** Ends the frame: the "just" states are cleared. Call once a frame after the game read its input. */
    endFrame(): void;
    /** The controls of one slot of an action. */
    bindingsOf(action: string, slot?: InputBindingSlot): readonly InputBinding[];
    /** Puts `binding` at `index` of a slot (appending when `index` is the slot's length) and takes it off any other action. */
    rebind(action: string, binding: InputBinding, options?: {
        readonly slot?: InputBindingSlot;
        readonly index?: number;
    }): void;
    /** Back to the bindings the map was made with. */
    resetBindings(): void;
    /** The bindings that differ from the map, as plain data to save. */
    saveBindings(): InputBindingsSave;
    /** Applies saved bindings; unknown actions and malformed entries are skipped. */
    loadBindings(saved: unknown): void;
    /** Told after each press or release that changed an action, with the action's name. */
    subscribe(listener: (action: string, pressed: boolean) => void): () => void;
    /** The control last pressed, for a "press a key" rebinding screen; undefined after `endFrame` until another. */
    readonly lastPressed: InputBinding | undefined;
}
/** Bindings as saved, to load back with `loadBindings`. */
export interface InputBindingsSave {
    readonly version: 1;
    readonly actions: Readonly<Record<string, Partial<Record<InputBindingSlot, readonly InputBinding[]>>>>;
}
/** Makes the actions of `map`. */
export function createInputActions(map: InputActionMap): InputActions;
/** A readable name for a binding, for settings screens: `Key:KeyW` is `W`, `Mouse:0` is `Left button`. */
export function describeInputBinding(binding: InputBinding): string;
}
declare module '__egret_types_egret3d__/packages/engine/dist/kit/saveStore.d.ts' {
/** Where a save is kept: strings by key. Browser storage is one; `createMemorySaveStorage` is another. */
export interface SaveStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}
/** A save to keep: its key and version, its defaults and migrations, its check and its storage. */
export interface SaveStoreOptions<T> {
    /** The key the save is kept under. */
    readonly key: string;
    /** The version this build writes; a whole number from 1. */
    readonly version: number;
    /** The data of a new game; also what a missing or unreadable save becomes. */
    readonly defaults: () => T;
    /**
     * Steps from an older version: `migrations[n]` turns data of version n into version n + 1. A save older than
     * the oldest step, or newer than this build, starts again from the defaults and is kept aside under
     * `<key>.unread` so nothing is lost.
     */
    readonly migrations?: Readonly<Record<number, (data: unknown) => unknown>>;
    /** Checks loaded data; a save that fails it starts from the defaults. Defaults to accepting any object. */
    readonly validate?: (data: unknown) => data is T;
    readonly storage: SaveStorage;
    /** Told of every load or write that did not go as planned. */
    readonly onProblem?: (problem: SaveProblem) => void;
}
/** What went wrong with a save: unreadable, invalid, too new or too old, or a migration or write that failed. */
export type SaveProblemKind = 'unreadable' | 'invalid' | 'too-new' | 'too-old' | 'migration-failed' | 'write-failed';
/** A problem with a save: what kind, which key, and its cause. */
export interface SaveProblem {
    readonly kind: SaveProblemKind;
    readonly key: string;
    readonly cause?: unknown;
}
/** A saved value: read it, change it and save it, reset or remove it, export or import it. */
export interface SaveStore<T> {
    /** The data now: loaded, migrated, or the defaults. */
    readonly data: T;
    /** The version the loaded save had before migration, or undefined for a new game. */
    readonly loadedVersion: number | undefined;
    /**
     * Replaces the data and writes it. Returns false when the storage refused, as when it is full, or when the new
     * data fails `validate`: then it is reported as `invalid` and the data stays as it was.
     */
    save(data?: T): boolean;
    /**
     * Changes the data with `change`, which may edit it in place or return new data, then writes it. What it returns,
     * other than `undefined`, replaces the data only if it passes `validate`, so `data => (data.coins = 5)`, which
     * returns 5, is reported as `invalid` and keeps the save; write such a change as a block, `data => { data.coins = 5; }`.
     * Data edited in place that no longer passes `validate` is reported and not written.
     *
     * `change` is given a copy of the data, and the copy becomes the data only once it passes: a refused change, or one
     * that throws, leaves `data` exactly as it was. So `save.data` is a new object after an update; read it again rather
     * than keeping the old one.
     */
    update(change: (data: T) => T | void): boolean;
    /** Back to the defaults, written. */
    reset(): boolean;
    /** Takes the save out of the storage. The data stays as it was in memory. */
    remove(): void;
    /** The save as a string, for an export button. */
    export(): string;
    /** Loads an exported string, migrating it like a stored save. Returns false and changes nothing when it cannot. */
    import(text: string): boolean;
}
export function createSaveStore<T>(options: SaveStoreOptions<T>): SaveStore<T>;
/** Storage kept in memory: for tests, for a page without browser storage, or for a game played once. */
export function createMemorySaveStorage(initial?: Readonly<Record<string, string>>): SaveStorage & {
    readonly entries: ReadonlyMap<string, string>;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/kit/saveShape.d.ts' {
/**
 * What a field must be beyond the type of its default: one of a list of values, a number in a range (`int` for a whole
 * number), or a check of one's own.
 */
export type SaveRule = readonly (string | number | boolean | null)[] | {
    readonly int?: boolean;
    readonly min?: number;
    readonly max?: number;
} | ((value: unknown) => boolean);
/** The check and the fill of a save of the shape of its defaults. */
export interface SaveShape<T> {
    /** Fills `data` (see `fill`) and says whether it then has the shape and keeps the rules: a save store's `validate`. */
    readonly validate: (data: unknown) => data is T;
    /** Gives `data`, in place, every field of the defaults it lacks, at any depth, and returns it. */
    readonly fill: (data: unknown) => unknown;
    /** Where `data` does not have the shape or breaks a rule, as `path: what it should be`; empty when it is good. */
    readonly problems: (data: unknown) => string[];
}
/**
 * The check and the fill of a save whose new game is `defaults` (the data, or the function a save store is given).
 * `rules` are keyed by the path of a field, its names joined by dots, with `*` for every element of a list or every
 * field of a table: `'settings.language': ['zh', 'en']`, `'best.normal': { int: true, min: 0, max: 3 }`,
 * `'nights.*': night => …`. A field whose default is `null` may hold anything its rule allows, or anything without one.
 *
 *     const shape = shapeOf(freshSave, { 'settings.language': ['zh', 'en'] });
 *     createSaveStore({ key: 'my-game', version: 1, defaults: freshSave, storage, validate: shape.validate });
 */
export function shapeOf<T>(defaults: T | (() => T), rules?: Readonly<Record<string, SaveRule>>): SaveShape<T>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/kit/random.d.ts' {
/** Random numbers from a seed, repeatable: numbers, ranges, choices, shuffles and normal values. */
export interface Random {
    /** A number in [0, 1). */
    next(): number;
    /** A number in [min, max). */
    range(min: number, max: number): number;
    /** A whole number from min to max, both included. */
    int(min: number, max: number): number;
    /** True with probability `chance`, 0.5 by default. */
    chance(chance?: number): boolean;
    /** One item of a non-empty list. */
    pick<T>(items: readonly T[]): T;
    /** One item of a list, each as likely as its weight. */
    weighted<T>(items: readonly T[], weights: readonly number[]): T;
    /** The list in a new random order; the list itself is not changed. */
    shuffle<T>(items: readonly T[]): T[];
    /** A number around `mean` with the given spread, from a normal distribution. */
    normal(mean?: number, deviation?: number): number;
    /** A new generator seeded from this one, so one part of the game cannot change another's numbers. */
    fork(): Random;
    /** The state, to save and give to `createRandom` later. */
    state(): RandomState;
}
/** Four 32-bit words. */
export type RandomState = readonly [number, number, number, number];
/** Turns a string or number into a 32-bit seed. */
export function hashSeed(seed: string | number): number;
/** A generator from a seed (a number or string) or a saved state. */
export function createRandom(seed?: number | string | RandomState): Random;
}
declare module '__egret_types_egret3d__/packages/engine/dist/audio/audioCues.d.ts' {
import type { AudioMixer, AudioSound, AudioVoice } from '__egret_types_egret3d__/packages/engine/dist/audio/audioTypes.d.ts';
/** A named sound effect: its takes, its bus and volume, and how often and how many at once it plays. */
export interface AudioCueDefinition {
    /** The takes; one is chosen each time. */
    readonly sounds: readonly AudioSound[];
    /** Defaults to the mixer's effects bus. */
    readonly bus?: string;
    /** Volume, as one number or a range that each play picks within. Defaults to 1. */
    readonly volume?: number | readonly [number, number];
    /** Rate (pitch and speed), as one number or a range. Defaults to 1. */
    readonly rate?: number | readonly [number, number];
    /** Seconds that must pass before the cue sounds again; plays inside it are skipped. Defaults to 0. */
    readonly cooldown?: number;
    /** At most this many voices of the cue at once; the oldest gives its place. Defaults to 4. */
    readonly maxVoices?: number;
}
/** How one play of a cue differs: its volume, pan and rate. */
export interface AudioCuePlayOptions {
    /** Multiplies the cue's volume, as for distance. */
    readonly volume?: number;
    readonly pan?: number;
    /** Multiplies the chosen rate. */
    readonly rate?: number;
}
/** Sound effects by name, each with its takes, cool-down and voice limit. */
export interface AudioCues {
    /** Plays a take of the cue, or nothing when it is cooling down. */
    play(name: string, options?: AudioCuePlayOptions): AudioVoice | undefined;
    /** Stops every voice of a cue. */
    stop(name: string, fade?: number): void;
    readonly names: readonly string[];
}
/** The clock and the random numbers cues choose by; give your own for tests and replays. */
export interface AudioCuesOptions {
    /** Seconds now; `performance.now()` by default. Tests and replays give their own clock. */
    readonly now?: () => number;
    /** Numbers from 0 to 1 for choosing takes and ranges; `Math.random` by default. */
    readonly random?: () => number;
}
/** Names the sound effects of a game over `mixer`. */
export function createAudioCues(mixer: AudioMixer, cues: Readonly<Record<string, AudioCueDefinition>>, options?: AudioCuesOptions): AudioCues;
/**
 * 16-bit PCM WAV bytes from channels of samples between -1 and 1, all the same length. The mixer decodes them
 * like a file, so sounds a game synthesised can be played, mixed and limited like recorded ones.
 */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/audio/audioTypes.d.ts' {
/**
 * Whether sound comes out. A closed mixer stays closed. A locked one waits for its host: a page
 * may not start its output before the person has touched it. A suspended one was asked to be
 * silent, by the game or by the host, and says by whom in its snapshot.
 */
export type AudioMixerState = 'running' | 'suspended' | 'locked' | 'closed';
/**
 * Why a voice is over: it reached its end; it was stopped; it gave its place to a newer voice; no
 * place could be made for it; it was asked for while nothing could be heard; its sound was
 * released; or the mixer was disposed.
 */
export type AudioEndReason = 'finished' | 'stopped' | 'stolen' | 'limit' | 'silent' | 'released' | 'closed';
/** Whether a voice is playing, paused, fading out to stop, or has ended. */
export type AudioVoiceState = 'playing' | 'paused' | 'stopping' | 'ended';
/** Decoded samples held by the host, or a file it plays as it reads it. */
export interface AudioBackendSound {
    /** Seconds. */
    readonly duration: number;
    readonly channels: number;
    readonly sampleRate: number;
    /** Played as it is read: it has one place, so one voice at a time. */
    readonly streamed?: boolean;
    release(): void;
}
/** One gain on the way to the output. */
export interface AudioBackendBus {
    /** Reaches the value in a straight line over the seconds given, from where the gain is now. */
    setGain(value: number, seconds: number): void;
    release(): void;
}
/** What the mixer asks a backend to start: the sound, its bus, where and how it plays. */
export interface AudioBackendStart {
    readonly sound: AudioBackendSound;
    readonly bus: AudioBackendBus;
    /** Seconds into the sound. */
    readonly offset: number;
    readonly loop: boolean;
    readonly rate: number;
    readonly gain: number;
    /** A balance: -1 is the left side alone, 1 the right side alone, 0 the sound as it is. */
    readonly pan: number;
    /** Seconds over which the gain rises from nothing. */
    readonly fadeIn: number;
}
/** One sound being played once. */
export interface AudioBackendVoice {
    setGain(value: number, seconds: number): void;
    setRate(value: number): void;
    setPan(value: number): void;
    /** Stops after the seconds given. The end is told as any other end is. */
    stop(seconds: number): void;
    /** Seconds into the sound, where the host knows better than the clock of the output does. */
    position?(): number;
}
/**
 * What a host gives the mixer. Its clock stands still while its output is suspended or has not
 * been let start, and a voice started while it stands still begins when it moves again.
 */
export interface AudioBackend {
    /** Seconds on the clock of the output. */
    readonly time: number;
    /** The bytes of one encoded file. They are the caller's and stay unchanged. */
    decode(bytes: Uint8Array): Promise<AudioBackendSound>;
    /** A file the host plays as it reads it, where it can. The sound it gives says `streamed`. */
    openStream?(url: string): Promise<AudioBackendSound>;
    /** Without a parent it feeds the output. The mixer supplies each bus's name, including master. */
    createBus(parent: AudioBackendBus | undefined, name?: string): AudioBackendBus;
    /** `ended` is called once, later, when the voice has stopped sounding for any reason. */
    start(request: AudioBackendStart, ended: () => void): AudioBackendVoice;
    suspend(): void;
    resume(): void;
    close(): void;
}
/** A bus to make: its name, its volume and whether it is muted. */
export interface AudioBusOptions {
    readonly name: string;
    /** 0 to 1. Defaults to 1. */
    readonly volume?: number;
    readonly muted?: boolean;
}
/** A mixer to make: its backend and buses, and how many voices, sounds and decoded bytes it holds. */
export interface AudioMixerOptions {
    readonly backend: AudioBackend;
    /** Named volumes under the master one. Defaults to 'music' and 'effects'. */
    readonly buses?: readonly (string | AudioBusOptions)[];
    /** The master volume, 0 to 1. Defaults to 1. */
    readonly volume?: number;
    readonly muted?: boolean;
    /** The host has not let the output start yet. */
    readonly locked?: boolean;
    /** Voices that are not over, 1 to 256. Defaults to 32. */
    readonly maxVoices?: number;
    /** Sounds that are not released, 1 to 4096. Defaults to 256. */
    readonly maxSounds?: number;
    /** Decoded samples held at once, as bytes of 32-bit samples. Defaults to 128 MiB. */
    readonly maxDecodedBytes?: number;
}
/** How long a change of volume takes. */
export interface AudioFade {
    /** Seconds, 0 to 60. Defaults to 0. */
    readonly fade?: number;
}
/** A group of voices with one volume and one mute, such as music or effects. */
export interface AudioBus {
    readonly name: string;
    readonly volume: number;
    readonly muted: boolean;
    /** Voices on this bus that are not over. */
    readonly voices: number;
    setVolume(value: number, options?: AudioFade): void;
    setMuted(muted: boolean): void;
}
/** A sound the mixer can play: its length, channels and rate, and whether it is decoded or streamed. */
export interface AudioSound {
    readonly duration: number;
    readonly channels: number;
    readonly sampleRate: number;
    /** What the decoded samples are counted as against the budget of the mixer. Nothing for a stream. */
    readonly decodedBytes: number;
    /** Played as it is read. It has one place: a new voice of it ends the one before. */
    readonly streamed: boolean;
    readonly state: 'ready' | 'released';
    /** Ends its voices and gives the samples back. A scope can own a sound through this. */
    release(): void;
}
/** How a sound is played: its bus, volume, rate, pan, loop, start and fade. */
export interface AudioPlayOptions {
    /** Defaults to 'effects' when the mixer has that bus, otherwise to the first bus. */
    readonly bus?: string;
    /** 0 to 1. Defaults to 1. */
    readonly volume?: number;
    /** Speed and pitch together, 0.25 to 4. Defaults to 1. */
    readonly rate?: number;
    /** A balance: -1 is the left side alone, 1 the right side alone. Defaults to 0, the sound as it is. */
    readonly pan?: number;
    readonly loop?: boolean;
    /** Seconds into the sound, below its duration. Defaults to 0. */
    readonly offset?: number;
    /** Seconds, 0 to 60. Defaults to 0. */
    readonly fadeIn?: number;
    /** At most this many voices of this sound: the oldest gives its place. */
    readonly maxInstances?: number;
    /**
     * What happens when nothing can be heard: 'drop' ends the voice at once, 'start' starts it
     * so that it is heard when the output runs again. Defaults to 'drop'.
     */
    readonly whileSilent?: 'drop' | 'start';
}
/** How music is played: its bus, volume, fade, loop and start, and whether the same piece restarts. */
export interface AudioMusicOptions {
    /** Defaults to 'music' when the mixer has that bus, otherwise to the first bus. */
    readonly bus?: string;
    readonly volume?: number;
    /** Seconds over which the new music rises and the old one falls. Defaults to 0. */
    readonly fade?: number;
    /** Defaults to true. */
    readonly loop?: boolean;
    readonly offset?: number;
    /** Start again even when this sound is already the music. */
    readonly restart?: boolean;
}
/** One sound playing: its state and position, and the calls that change or stop it. */
export interface AudioVoice {
    readonly id: number;
    readonly sound: AudioSound;
    readonly bus: string;
    readonly state: AudioVoiceState;
    readonly endReason: AudioEndReason | undefined;
    readonly volume: number;
    readonly rate: number;
    readonly pan: number;
    readonly loop: boolean;
    /** Seconds into the sound, by the clock of the output. */
    readonly position: number;
    /** Settles when the voice is over. It never rejects. */
    readonly ended: Promise<AudioEndReason>;
    setVolume(value: number, options?: AudioFade): void;
    setRate(value: number): void;
    setPan(value: number): void;
    pause(): void;
    resume(): void;
    stop(options?: AudioFade): void;
}
/** A bus as it is now: its name, volume, mute and voices. */
export interface AudioBusSnapshot {
    readonly name: string;
    readonly volume: number;
    readonly muted: boolean;
    readonly voices: number;
}
/** The mixer as it is now: its state, buses, voices, sounds, decoded bytes and music. */
export interface AudioMixerSnapshot {
    readonly state: AudioMixerState;
    readonly locked: boolean;
    /** Who asked for silence, in the order they asked. */
    readonly suspendedBy: readonly string[];
    readonly master: AudioBusSnapshot;
    readonly buses: readonly AudioBusSnapshot[];
    readonly voices: number;
    readonly sounds: number;
    readonly decodedBytes: number;
    /** The id of the voice that is the music. */
    readonly music: number | undefined;
    /** Voices started since the mixer was made, and those that were over before they sounded or gave their place. */
    readonly started: number;
    readonly dropped: {
        readonly silent: number;
        readonly limit: number;
        readonly stolen: number;
    };
}
/** Plays sounds and music on buses through a backend, within its limits of voices and memory. */
export interface AudioMixer {
    readonly state: AudioMixerState;
    readonly master: AudioBus;
    readonly buses: readonly AudioBus[];
    /** The music now, while it is not being stopped. */
    readonly music: AudioVoice | undefined;
    bus(name: string): AudioBus;
    /** Decodes one encoded file. The bytes stay the caller's. */
    decode(bytes: Uint8Array | ArrayBuffer): Promise<AudioSound>;
    /**
     * Opens a file to be played as it is read, without its samples in memory: for long music.
     * A host that cannot do this refuses.
     */
    stream(url: string): Promise<AudioSound>;
    play(sound: AudioSound, options?: AudioPlayOptions): AudioVoice;
    /** One music at a time: the one before it is stopped over the same fade. */
    playMusic(sound: AudioSound, options?: AudioMusicOptions): AudioVoice;
    stopMusic(options?: AudioFade): void;
    /** Stops every voice, or every voice of one bus. */
    stopAll(options?: AudioFade & {
        readonly bus?: string;
    }): void;
    /** Asks for silence under a name. Every name that asked has to let go before sound returns. */
    suspend(reason?: string): void;
    resume(reason?: string): void;
    /** For the host: whether it lets the output start. */
    setLocked(locked: boolean): void;
    /** Told the new state each time it changes. */
    subscribe(listener: (state: AudioMixerState) => void): () => void;
    snapshot(): AudioMixerSnapshot;
    /** Ends every voice, releases every sound and closes the backend. A scope can own the mixer through this. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/assets/assetBundle.d.ts' {
/** One file to put in a bundle. */
export interface AssetBundleInput {
    /** A path-like name, unique in the bundle: `models/hero-high.glb`. */
    readonly name: string;
    readonly bytes: Uint8Array;
    /** A media type, kept for the reader: `model/gltf-binary`, `image/webp`. */
    readonly type?: string;
    /** Free labels a game can filter by, such as a quality tier or a level. */
    readonly tags?: readonly string[];
}
/** One file in an asset bundle: its name, where its bytes are, its type and tags, and its check. */
export interface AssetBundleEntry {
    readonly name: string;
    /** Bytes from the start of the bundle file. */
    readonly offset: number;
    readonly size: number;
    readonly type: string;
    readonly tags: readonly string[];
    /** FNV-1a 32-bit of the bytes, as eight hex digits: a quick check that a range came back whole. */
    readonly check: string;
}
/** The table of an asset bundle: its size, where its data begins, and its entries. */
export interface AssetBundleIndex {
    readonly version: 1;
    /** Bytes of the whole file. */
    readonly size: number;
    /** Bytes before the first entry: the header and the index. */
    readonly dataOffset: number;
    readonly entries: readonly AssetBundleEntry[];
}
/** FNV-1a over the bytes, as eight hex digits. */
export function assetBundleCheck(bytes: Uint8Array): string;
/** One file holding every input, in the order given, each starting at a multiple of four bytes. */
export function writeAssetBundle(inputs: readonly AssetBundleInput[]): Uint8Array<ArrayBuffer>;
/** How many bytes from the start must be read to know the index's length: the header. */
export const ASSET_BUNDLE_HEADER_BYTES = 12;
/** The index length a header gives, so a reader can ask for exactly the bytes of the index. */
export function readAssetBundleHeader(head: Uint8Array): {
    readonly indexBytes: number;
};
/** The index of a bundle from its first bytes: at least the header and the index. */
export function readAssetBundleIndex(head: Uint8Array): AssetBundleIndex;
/**
 * The bytes of one entry from bytes of the bundle that start at `start` (0 for the whole file), checked against
 * the index. The result shares memory with `bytes`.
 */
export function sliceAssetBundle(index: AssetBundleIndex, name: string, bytes: Uint8Array, start?: number): Uint8Array;
/** Ranges of the file that hold the named entries, joined where they touch or lie within `gap` bytes. */
export function planAssetBundleRanges(index: AssetBundleIndex, names: readonly string[], gap?: number): {
    readonly start: number;
    readonly end: number;
    readonly names: readonly string[];
}[];
}
declare module '__egret_types_egret3d__/packages/engine/dist/kit/gameRun.d.ts' {
/** Quality tiers from lowest to highest, as World3D names them. */
export const QUALITY_TIERS: readonly ["low", "medium", "high"];
/** One of the quality tiers, from the lowest to the highest. */
export type QualityTier = (typeof QUALITY_TIERS)[number];
/**
 * Of several variants of one asset, the one for `quality`: an exact tier, or else the nearest below, or else the
 * nearest above. `variants` maps tiers to anything: a URL, a bundle entry name, a loaded model.
 */
export function pickQualityVariant<T>(variants: Partial<Record<QualityTier, T>>, quality: QualityTier): T;
/**
 * Names of the form `<base>-<tier>.<ext>` grouped by base and chosen for `quality`, as a bundle or a folder lists
 * them: `hero-high.glb`, `hero-low.glb` and `hall.webp` give `hero-low.glb` (for `medium`) and `hall.webp`.
 */
export function pickQualityFiles(names: readonly string[], quality: QualityTier): string[];
/** What a headless run needs of a game: its state and one step of its rules. */
export interface HeadlessGame<Input> {
    /** One step of `seconds` with the stand-in player's input. */
    update(seconds: number, input: Input): void;
}
/** A game run without a screen: the game and player to make for each seed, when it is done, and the step. */
export interface HeadlessRunOptions<G extends HeadlessGame<Input>, Input> {
    /** A new game for a seed. */
    readonly createGame: (seed: number) => G;
    /** The stand-in player for that game: given the game and a step, it returns the input. */
    readonly createPlayer: (game: G, seed: number) => (seconds: number) => Input;
    /** True when the run is over, as when the game is won or lost. */
    readonly done: (game: G) => boolean;
    /** The seeds to play: a count from 1, or a list. Defaults to 1. */
    readonly seeds?: number | readonly number[];
    /** Seconds a step. Defaults to 1/60. */
    readonly step?: number;
    /** Game seconds after which a run is stopped as unfinished. Defaults to 1200. */
    readonly maxSeconds?: number;
    /** What to record of a finished game, such as its outcome and score. */
    readonly summary?: (game: G) => Record<string, unknown>;
    /** Milliseconds now; `performance.now()` by default. */
    readonly now?: () => number;
}
/** What one seed's headless run did: whether it finished, its seconds and steps, its timings and its summary. */
export interface HeadlessRunResult {
    readonly seed: number;
    /** False when the run reached `maxSeconds` without `done`. */
    readonly finished: boolean;
    readonly seconds: number;
    readonly steps: number;
    /** Milliseconds per step: the average and the slowest. */
    readonly averageMs: number;
    readonly slowestMs: number;
    readonly summary: Record<string, unknown>;
}
/** Plays the game once per seed with the stand-in player and reports each run. */
export function runHeadless<G extends HeadlessGame<Input>, Input>(options: HeadlessRunOptions<G, Input>): HeadlessRunResult[];
}
declare module '__egret_types_egret3d__/packages/engine/dist/kit/textTable.d.ts' {
/** The words of one language, by key. A value may name `{placeholders}`. */
export type TextTableWords = Readonly<Record<string, string>>;
/** A text table to make: the words of each language, the language to start in and the one to fall back to. */
export interface TextTableOptions<L extends string> {
    /** One set of words per language, such as `{ zh: { start: '开始' }, en: { start: 'Start' } }`. */
    readonly languages: Readonly<Record<L, TextTableWords>>;
    /** The language to start in. The first that `languages` names unless given. */
    readonly language?: L;
    /** Where a word missing from the current language is taken from. The first language unless given. */
    readonly fallback?: L;
    /** Told of a key missing from the current language, once per key and language: for a check in development. */
    readonly onMissing?: (key: string, language: L) => void;
}
/** A game's words in its languages: the current one, a word by key, and who is told when the language changes. */
export interface TextTable<L extends string> {
    readonly languages: readonly L[];
    /** The current language. */
    readonly language: L;
    /** Changes the language and tells every listener, which redraws the words it shows. */
    setLanguage(language: L): void;
    /**
     * The word for `key` in the current language, else in the fallback, else the key itself, with each `{name}` replaced
     * by `values[name]`.
     */
    text(key: string, values?: Readonly<Record<string, string | number>>): string;
    /** Whether the current language has its own word for `key`. */
    has(key: string): boolean;
    /** Calls `listener` whenever the language changes. The function returned stops it. */
    onChange(listener: (language: L) => void): () => void;
    /** The keys some language has and another lacks, by language: for a test that every word is in every language. */
    missing(): Readonly<Record<L, readonly string[]>>;
}
/** Makes a table of a game's words in its languages. */
export function createTextTable<L extends string>(options: TextTableOptions<L>): TextTable<L>;
/**
 * The language of `languages` that best matches what the player's browser or system asks for (`navigator.languages`,
 * given here as a list, such as `['zh-CN', 'en']`): an exact match first, then the same main language (`zh-TW` asks
 * for `zh`). The first of `languages` when none matches.
 */
export function pickLanguage<L extends string>(languages: readonly L[], wanted: readonly string[]): L;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/gamepad.d.ts' {
export { createBrowserGamepadInput } from '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserGamepadInput.d.ts';
export type { BrowserGamepadInput, BrowserGamepadInputOptions, GamepadRumble } from '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserGamepadInput.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserGamepadInput.d.ts' {
import type { GamepadInput, GamepadInputOptions } from '__egret_types_egret3d__/packages/engine/dist/gamepad.d.ts';
/** Browser gamepad input to make: what is called on an error. */
export interface BrowserGamepadInputOptions extends GamepadInputOptions {
    /** With optional input, an absent or permission-blocked Gamepad host has no connected pads. Defaults to false. */
    readonly optional?: boolean;
    /**
     * Told what failed where nothing could be returned: in a listener of the page, or when a pad
     * was asked to shake. Without it the failure is reported to the page.
     */
    readonly onError?: (cause: unknown) => void;
}
/** A rumble to play: how long, and how strong its weak and strong motors run. */
export interface GamepadRumble {
    /** Milliseconds, up to 5000. Defaults to 200. */
    readonly duration?: number;
    /** The light, fast motor, 0 to 1. Defaults to 0.5. */
    readonly weak?: number;
    /** The heavy, slow motor, 0 to 1. Defaults to 0.5. */
    readonly strong?: number;
}
/** Gamepads read from the browser: poll them each frame, and make one rumble. */
export interface BrowserGamepadInput {
    readonly input: GamepadInput;
    /**
     * Looks at the pads of the page once. A game calls it once a frame. The timestamp is the frame's,
     * in milliseconds; without it the clock of the page is read. A hidden page is not looked at.
     */
    poll(timestamp?: number): void;
    /** Shakes a pad that can be shaken. Says whether the pad was asked to. */
    rumble(pad: number, options?: GamepadRumble): boolean;
    /** The same as disposing the input. A scope can own the pads of a game through this. */
    dispose(): void;
}
/**
 * The pads of a page. A browser tells nothing when a button goes down: it has to be asked, so the
 * game asks once a frame through `poll`. Buttons are let go when the page is hidden or the window
 * loses the person, because what happens to a pad then is not told either.
 */
export function createBrowserGamepadInput(options?: BrowserGamepadInputOptions): BrowserGamepadInput;
}
declare module '__egret_types_egret3d__/packages/engine/dist/gamepad.d.ts' {
/** Optional gamepad input, free of the DOM; importing it reads no device and starts no work. */
export { createGamepadInput } from '__egret_types_egret3d__/packages/engine/dist/input/gamepadInput.d.ts';
export { bindGamepadKeys } from '__egret_types_egret3d__/packages/engine/dist/input/gamepadKeys.d.ts';
export type { GamepadButtonChange, GamepadButtonName, GamepadButtonSample, GamepadConnectionChange, GamepadInput, GamepadInputOptions, GamepadKeyAction, GamepadKeys, GamepadKeysOptions, GamepadKeyTarget, GamepadPad, GamepadSample, GamepadStick, GamepadStickName } from '__egret_types_egret3d__/packages/engine/dist/input/gamepadTypes.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/gamepadInput.d.ts' {
import type { GamepadInput, GamepadInputOptions } from '__egret_types_egret3d__/packages/engine/dist/input/gamepadTypes.d.ts';
/** Pads as a stream of samples a host gives it: what is held, how far a stick is pushed, and what changed since the last look. */
export function createGamepadInput(options?: GamepadInputOptions): GamepadInput;
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/gamepadTypes.d.ts' {
/** The buttons of a pad in the standard layout, by where they are: `a` is the lower face button. */
export type GamepadButtonName = 'a' | 'b' | 'x' | 'y' | 'l1' | 'r1' | 'l2' | 'r2' | 'select' | 'start' | 'l3' | 'r3' | 'up' | 'down' | 'left' | 'right' | 'home';
/** Which stick of a gamepad: the left or the right. */
export type GamepadStickName = 'left' | 'right';
/** A gamepad button now: whether it is pressed, and how far, 0 to 1. */
export interface GamepadButtonSample {
    readonly pressed: boolean;
    /** 0 to 1: how far a trigger is pulled. A plain button says 0 or 1. */
    readonly value: number;
}
/** What a host says of one pad at one moment. */
export interface GamepadSample {
    readonly index: number;
    readonly id: string;
    /** 'standard' when the host has arranged the buttons and axes in the standard layout. */
    readonly mapping: string;
    readonly buttons: readonly GamepadButtonSample[];
    /** -1 to 1 each. In the standard layout: left stick x and y, right stick x and y; down and right are positive. */
    readonly axes: readonly number[];
}
/** Where a stick points, each axis -1 to 1, with the dead zone taken out. */
export interface GamepadStick {
    readonly x: number;
    readonly y: number;
}
/** A pad that is connected, as of the last sample. */
export interface GamepadPad {
    readonly index: number;
    readonly id: string;
    /** Whether the names of buttons and sticks mean anything for this pad. */
    readonly standard: boolean;
    readonly buttonCount: number;
    readonly axisCount: number;
    /** By name in the standard layout, or by number for any pad. A button the pad does not have is not pressed. */
    pressed(button: GamepadButtonName | number): boolean;
    value(button: GamepadButtonName | number): number;
    /** One axis as the host gave it. */
    axis(index: number): number;
    /** A stick with the dead zone taken out: nothing inside it, and the rest stretched to reach 1. */
    stick(name: GamepadStickName): GamepadStick;
}
/** A button that was pressed or released: on which pad, which button, how far and when. */
export interface GamepadButtonChange {
    readonly pad: number;
    /** The number of the button on its pad. */
    readonly index: number;
    /** Its name, when the pad is in the standard layout and the button has one. */
    readonly name: GamepadButtonName | undefined;
    readonly pressed: boolean;
    readonly value: number;
    readonly timestamp: number;
}
/** A gamepad that was connected or disconnected: its pad, id, mapping and time. */
export interface GamepadConnectionChange {
    readonly pad: number;
    readonly id: string;
    readonly connected: boolean;
    readonly standard: boolean;
    readonly timestamp: number;
}
/** How gamepads are read: the dead zone, how many pads, and what is called on buttons and connections. */
export interface GamepadInputOptions {
    /** The part of a stick around its middle that counts as the middle, 0 to 0.9. Defaults to 0.15. */
    readonly deadZone?: number;
    /** Pads followed at once, 1 to 8. Others are left out. Defaults to 4. */
    readonly maxPads?: number;
    readonly onButton?: (change: GamepadButtonChange) => void;
    readonly onConnection?: (change: GamepadConnectionChange) => void;
}
/**
 * Pads as a stream of samples. It reads no device: a host gives it what every connected pad says,
 * each time it looks, and it tells what changed between one look and the next.
 */
export interface GamepadInput {
    readonly state: 'active' | 'closed';
    /** The pads that are connected, by index. */
    readonly pads: readonly GamepadPad[];
    pad(index: number): GamepadPad | undefined;
    /**
     * Everything that is connected now. A pad that is not among the samples has been taken away:
     * its buttons are let go first. The timestamp is in milliseconds and does not go back.
     */
    sample(samples: readonly (GamepadSample | null | undefined)[], timestamp: number): void;
    /** Lets every button go, as when the page loses the person's attention. The pads stay. */
    release(): void;
    /** Told each press and each letting go, after `onButton`. */
    subscribe(listener: (change: GamepadButtonChange) => void): () => void;
    /** Told after each sample has been taken in, with its timestamp. */
    onSample(listener: (timestamp: number) => void): () => void;
    /** Lets every button go and forgets the pads. A scope can own the input through this. */
    dispose(): void;
}
/** The part of a keyboard input that a pad drives. The logical keyboard input of the Engine is one. */
export interface GamepadKeyTarget {
    keyDown(sample: {
        readonly code: string;
        readonly key: string;
        readonly repeat?: boolean;
    }): boolean;
    keyUp(sample: {
        readonly code: string;
        readonly key: string;
    }): boolean;
    moveFocus(direction: 'next' | 'previous', wrap?: boolean): string | undefined;
}
/**
 * What a button does: a key, with the way the focus moves when nobody took the key; or a move of
 * the focus alone.
 */
export type GamepadKeyAction = {
    readonly key: string;
    readonly code?: string;
    readonly otherwise?: 'next' | 'previous';
} | {
    readonly focus: 'next' | 'previous';
};
/** How a gamepad presses keyboard keys: which pad, the map of buttons and stick to keys, and the repeat. */
export interface GamepadKeysOptions {
    readonly gamepad: GamepadInput;
    readonly keyboard: GamepadKeyTarget;
    /** Only this pad. Without it every pad drives the keys. */
    readonly pad?: number;
    /** Replaces the usual action of a button, or takes it away with `null`. */
    readonly map?: Partial<Record<GamepadButtonName, GamepadKeyAction | null>>;
    /** The stick that also counts as the four directions. Defaults to 'left'; `false` for none. */
    readonly stick?: GamepadStickName | false;
    /** Whether the focus goes round from the last stop to the first. A pad has nowhere else to go: defaults to true. */
    readonly wrap?: boolean;
    /** How far the stick has to be pushed to count, 0.1 to 1. Defaults to 0.5. */
    readonly threshold?: number;
    /** Milliseconds a direction is held before it repeats, and between repeats. Default to 400 and 100. */
    readonly repeatDelay?: number;
    readonly repeatInterval?: number;
}
/** Keyboard keys held by a gamepad; dispose of it to release them. */
export interface GamepadKeys {
    /** The keys held down now. */
    readonly held: readonly string[];
    /** Lets the held keys go and stops listening to the pads. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/gamepadKeys.d.ts' {
import type { GamepadKeys, GamepadKeysOptions } from '__egret_types_egret3d__/packages/engine/dist/input/gamepadTypes.d.ts';
/** Drives a keyboard input from the pads: the keys a UI already answers, held and repeated as a pad holds them. */
export function bindGamepadKeys(options: GamepadKeysOptions): GamepadKeys;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/screen.d.ts' {
/** A width and a height above 0. */
export interface ScreenSize {
    readonly width: number;
    readonly height: number;
}
/** How far in from each edge a notch, rounded corners or a home bar reach, in the pixels of the space given. */
export interface ScreenInsets {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
}
/** A rectangle in stage units. */
export interface ScreenRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** Bounds on the screen's CSS pixels per unit of an independently laid-out interface. */
export interface ScreenUiScale {
    readonly min?: number;
    readonly max?: number;
}
/** What to fit: the space on the screen, the designs, how they fit and what covers the edges. */
export interface ScreenPlanOptions {
    /** The space the stage may take, in the screen's pixels (CSS pixels on a page). */
    readonly box: ScreenSize;
    /** The base design before any fixed-fit crop or independent UI scale bound. */
    readonly design: ScreenSize;
    /** The design while the space is taller than it is wide. `design` unless given. */
    readonly portrait?: ScreenSize;
    /**
     * `'contain'` unless given: the stage is the design, scaled to fit and centred, with bars where the shapes differ.
     * `'expand'`: the same scale, and the stage grows to fill the space, so the screen shows the design whole and more
     * of the stage on two sides. The other four fill the space too, and are the stage scale modes of Egret 5:
     * `'fixedWidth'` scales the design's width to the space's and the stage's height follows the space, more or less
     * than the design's; `'fixedHeight'` is the same with height; `'fixedNarrow'` is `'expand'`; `'fixedWide'` scales
     * the design until it covers the space and the stage is what the space shows of it, less than the design on one side.
     */
    readonly fit?: ScreenFit;
    /**
     * Optional bounds on CSS pixels per stage unit. Only for a fit that fills its space, and not with
     * wholeScale. When a bound changes the scale, the logical stage follows the available space on both axes
     * (the design may no longer fit whole). Layout from the returned width, height and safe rectangle.
     */
    readonly uiScale?: ScreenUiScale;
    /** What covers the edges of the space, in its pixels. None unless given. */
    readonly insets?: ScreenInsets;
    /**
     * When true, a stage unit covers a whole number of the device's pixels wherever the space holds the design at one or
     * more of them: the scale is rounded down to the step below, and what that leaves of the space is bars, for pixel
     * art. Below one device pixel a unit the scale is as the fit makes it. False unless given.
     */
    readonly wholeScale?: boolean;
    /** The device's pixels in a pixel of the space (`devicePixelRatio` on a page), for `wholeScale`. 1 unless given. */
    readonly pixelRatio?: number;
}
/** How a stage fills a space: see `ScreenPlanOptions.fit`. */
export type ScreenFit = 'contain' | 'expand' | 'fixedWidth' | 'fixedHeight' | 'fixedNarrow' | 'fixedWide';
/** Where the stage goes, and what of it is shown and safe to touch. */
export interface ScreenPlan {
    /** `'portrait'` while the space is taller than it is wide, `'landscape'` otherwise. */
    readonly orientation: 'landscape' | 'portrait';
    /** The design that applies: `portrait` while the space is taller than wide and one was given, `design` otherwise. */
    readonly design: ScreenSize;
    /**
     * The size of the stage, in stage units, whole numbers: the design's with `'contain'`, at least the design's with
     * `'expand'`, and on one side less than the design's with `'fixedWide'`, or with `'fixedWidth'` and `'fixedHeight'`
     * where the space is of the other shape.
     */
    readonly width: number;
    readonly height: number;
    /** The screen's pixels in a stage unit. */
    readonly scale: number;
    /** Where the stage's top left corner is in the space, in its pixels: above 0 where bars are left. */
    readonly left: number;
    readonly top: number;
    /**
     * Where the design lies on the stage, centred: all of it with `'contain'`, its middle with `'expand'`, and reaching
     * past the stage where the stage is smaller than the design, which is then not all shown.
     */
    readonly designRect: ScreenRect;
    /** The part of the stage that is shown and that nothing covers, in stage units. */
    readonly safe: ScreenRect;
}
/**
 * Fits a stage to a space on a screen. With `'contain'` and `'expand'` the scale keeps the whole design in the space
 * whatever its shape; with `'expand'` the stage takes the rest of the space, so an edge of the screen is at `0` or
 * `width` of the stage and the design lies in its middle. The fixed modes choose the scale from one side and fill the
 * space as Egret 5 did. `safe` is the stage less what the insets cover. Recompute it whenever the space or the insets
 * change, as they do when a phone turns.
 */
export function planScreen(options: ScreenPlanOptions): ScreenPlan;
/**
 * Where a box is held in an area: on each axis a distance in from one edge, or from the middle. `left`, `right` and
 * `centerX` place it across, `top`, `bottom` and `centerY` down; at most one of each three, and an axis with none is
 * left as it is. A distance in from an edge is 0 or more for the box to be inside.
 */
export interface ScreenPin {
    readonly left?: number;
    readonly right?: number;
    readonly centerX?: number;
    readonly top?: number;
    readonly bottom?: number;
    readonly centerY?: number;
}
/** Whether `pin` is a pin: only its six names, finite numbers, and at most one of each axis. */
export function isScreenPin(pin: unknown): pin is ScreenPin;
/**
 * Where `box` goes in `area` by `pin`: the place of its top left corner, in the units of both. The rectangle of the
 * safe part of a plan, or of the whole stage, held against its edges: a score at `{ right: 16, top: 16 }`, a bar at
 * `{ bottom: 0, centerX: 0 }`. Place again whenever the area or the box's size changes, as `onScreenChange` tells.
 */
export function pinBox(area: ScreenRect, box: ScreenRect, pin: ScreenPin): {
    readonly x: number;
    readonly y: number;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/game.d.ts' {
export { createBrowserGame } from '__egret_types_egret3d__/packages/engine/dist/web/game/BrowserGame.d.ts';
export type { StaticGraphicsTextureOptions } from '__egret_types_egret3d__/packages/engine/dist/web/shared/staticGraphicsTexture.d.ts';
export type { BrowserGame, BrowserGameAtlasLabel, BrowserGameBackend, BrowserGameFit, BrowserGameFrameUsage, BrowserGameFrameTiming, BrowserGameLabel, BrowserGameLabelCreateOptions, BrowserGameLabelOptions, BrowserGameOptions, BrowserGameRenderMode, BrowserGameStartupTiming, BrowserGameWarning } from '__egret_types_egret3d__/packages/engine/dist/web/game/BrowserGame.d.ts';
export type { BrowserGameParagraphLabel, BrowserGameParagraphLabelCreateOptions, BrowserGameParagraphLabelOptions } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameParagraph.d.ts';
export type { BrowserGameGlyphFont, BrowserGameGlyphFontOptions } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameGlyphFont.d.ts';
export { createBrowserStatsPanel } from '__egret_types_egret3d__/packages/engine/dist/web/game/BrowserStatsPanel.d.ts';
export type { BrowserStatsPanel, BrowserStatsPanelOptions, BrowserStatsSample, BrowserStatsSnapshot } from '__egret_types_egret3d__/packages/engine/dist/web/game/BrowserStatsPanel.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/game/BrowserGame.d.ts' {
import type { AssetLease, DisplayObject, DiagnosticHandler, Engine, Scope, Stage, SharedFrameOptions2D, SharedRenderFrame2D, Texture } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { CanvasWorkSchedule } from '__egret_types_egret3d__/packages/engine/dist/web/text/browserTextWork.d.ts';
import type { BrowserGameStaticLayers } from '__egret_types_egret3d__/packages/engine/dist/web/shared/browserStaticLayers.d.ts';
import type { BrowserGameFrameUsage, BrowserGameWarning } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameFrameUsage.d.ts';
import type { StaticGraphicsTextureOptions } from '__egret_types_egret3d__/packages/engine/dist/web/shared/staticGraphicsTexture.d.ts';
import type { TextRasterCache } from '__egret_types_egret3d__/packages/engine/dist/text.d.ts';
import type { BrowserGameAtlasLabel, BrowserGameLabel, BrowserGameLabelCreateOptions } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameLabels.d.ts';
import type { BrowserGameParagraphLabel, BrowserGameParagraphLabelCreateOptions } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameParagraph.d.ts';
import type { BrowserGameGlyphFont, BrowserGameGlyphFontOptions } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameGlyphFont.d.ts';
import type { BrowserFrameLoop, BrowserFrameLoopOptions, BrowserFrameTiming } from '__egret_types_egret3d__/packages/engine/dist/web/loop.d.ts';
import type { PointerInput } from '__egret_types_egret3d__/packages/engine/dist/web/pointer.d.ts';
import type { KeyboardInput } from '__egret_types_egret3d__/packages/engine/dist/web/keyboard.d.ts';
import type { createBrowserHoverInput } from '__egret_types_egret3d__/packages/engine/dist/web/hover.d.ts';
/** The hover and wheel input of the page, as `createBrowserHoverInput` of `@egret/engine/web/hover` makes it. */
type BrowserGameHoverInput = ReturnType<typeof createBrowserHoverInput>;
import type { BrowserStatsPanel } from '__egret_types_egret3d__/packages/engine/dist/web/game/BrowserStatsPanel.d.ts';
import type { ScreenFit, ScreenInsets, ScreenPlan, ScreenSize, ScreenUiScale } from '__egret_types_egret3d__/packages/engine/dist/web/screen.d.ts';
import type { SharedWebGL2StartupTiming, SharedWebGL2PageBatching } from '__egret_types_egret3d__/packages/engine/dist/web/webgl2.d.ts';
export type { BrowserGameAtlasLabel, BrowserGameLabel, BrowserGameLabelCreateOptions, BrowserGameLabelOptions } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameLabels.d.ts';
export type { BrowserGameFrameUsage, BrowserGameWarning } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameFrameUsage.d.ts';
/** Which GPU interface a browser game draws with. */
export type BrowserGameBackend = 'webgpu' | 'webgl2';
/**
 * How the canvas fills the element it is in: not at all, whole inside it, covering it, stretched to it, filling it with
 * a stage that grows around the design (`'expand'`), or filling it as the stage scale modes of Egret 5 did
 * (`'fixedWidth'`, `'fixedHeight'`, `'fixedNarrow'`, `'fixedWide'`; see `planScreen` of `@egret/engine/web/screen`).
 */
export type BrowserGameFit = 'none' | 'cover' | 'stretch' | ScreenFit;
/** A browser game to make: its canvas and size, its backend and colors, its update, its input and stats, and how it fits the page. */
/** Continuous presentation or a retained frame, with the same simulation clock in either mode. */
export type BrowserGameRenderMode = 'continuous' | 'on-demand';
/** Wall-clock preparation durations, and the first accepted SDK submission (not GPU completion or presentation). */
export interface BrowserGameStartupTiming {
    readonly backendSelectMs: number;
    readonly backendModuleMs: number;
    readonly hostCreateMs: number;
    readonly engineOpenMs: number;
    readonly setupMs: number;
    readonly readyMs: number;
    readonly firstSubmitMs?: number;
    readonly webgl2?: SharedWebGL2StartupTiming;
}
/** A loop sample with the game's image-budget refusal distinguished from a submitted frame. */
export interface BrowserGameFrameTiming extends Omit<BrowserFrameTiming, 'outcome'> {
    readonly outcome: Exclude<BrowserFrameTiming['outcome'], 'rendered'> | 'submitted' | 'refused';
}
export interface BrowserGameOptions {
    /** The canvas the game is drawn on. The page gives it its size on the screen. */
    readonly canvas: HTMLCanvasElement;
    /** The size of the stage, in the game's own units, whatever the size of the canvas on the page. */
    readonly width: number;
    readonly height: number;
    /** "auto", unless given: WebGPU where the browser gives an adapter, WebGL2 otherwise. */
    readonly backend?: 'auto' | BrowserGameBackend;
    /**
     * Canvas pixels for each unit of the canvas's own width. The device's ratio unless given, and then never more than 2;
     * 1 with `wholeScale`, which takes no other.
     */
    readonly pixelRatio?: number;
    /**
     * With a fit other than "none", "cover" and "stretch": a stage unit covers a whole number of the device's pixels, the
     * canvas is drawn at a pixel a unit and enlarged without smoothing, and what the whole steps leave of the element is
     * bars. For pixel art. False unless given.
     */
    readonly wholeScale?: boolean;
    /** What a frame is cleared to before the stage is drawn: 0x000000 and 1 unless given. */
    readonly clearColor?: number;
    readonly clearAlpha?: number;
    /**
     * Where translucent draws mix with what is under them: "linear" light unless given, or the stored "srgb"
     * codes, as a 2D canvas and Egret 5 mix them, so a faint white over a dark ground stays faint.
     */
    readonly blendSpace?: 'linear' | 'srgb';
    /**
     * Whether render effects are drawn: blurs, colour matrices, glows, outlines, and masks of images or of shapes.
     * Off unless given; a frame with an effect is refused without it.
     */
    readonly effects?: boolean;
    /** Opt into explicit retained GPU background placements, on either backend. */
    readonly staticLayers?: boolean;
    /** On demand retains the last frame until visual, screen, native-generation or explicit invalidation changes. */
    readonly renderMode?: BrowserGameRenderMode;
    /** Opt-in Canvas text work budget (milliseconds between display frames, > 0 and <= 16). */
    readonly textWorkBudgetMs?: number;
    /** With a budget, pace new Canvas jobs only while this predicate returns true. */
    readonly textWorkBudgetWhen?: () => boolean;
    /** Opt-in CPU frame timing; submitted does not mean GPU complete or presented. */
    readonly onFrameTiming?: (sample: BrowserGameFrameTiming) => void;
    /** Enable the existing bounded shared WebGL2 Host phase samples (available on game.host). */
    readonly measureSharedFrames?: boolean;
    /** WebGL2-only: single-page omits the multi-page shader at startup, trading extra draws across pages. */
    readonly webgl2PageBatching?: SharedWebGL2PageBatching;
    /** WebGL2-only: `'hardware'` uses GPU `SRGB8_ALPHA8` page textures and TMU filtering; `'exact'` is the default. */
    readonly webgl2Sampling?: 'exact' | 'hardware';
    /** One step of the game, called before each frame with the seconds since the step before. */
    readonly update?: (deltaSeconds: number) => void;
    /** Presentation-only work after frame admission, before capture. */
    readonly beforeRender?: BrowserFrameLoopOptions<unknown>['beforeRender'];
    /** Synchronous presentation work after this turn's primary submission or retention. */
    readonly afterFrame?: BrowserFrameLoopOptions<unknown>['afterFrame'];
    /** Optional bounded recovery of a render failure. Game logic and preparation errors still stop the loop. */
    readonly renderRetry?: BrowserFrameLoopOptions<unknown>['renderRetry'];
    /** Told once of what stopped the game's loop. Without it the failure is thrown where the console shows it. */
    readonly onError?: (error: unknown) => void;
    /**
     * Told of what a game should know before it shows: a frame near its limit of images, a frame not drawn for holding
     * more, a label whose words could not be drawn. Each is told when it begins, not on every frame. Without it they are
     * not told: the engine writes nothing to the console.
     */
    readonly onWarning?: (warning: BrowserGameWarning) => void;
    /** Touch, mouse and pen on display objects, and the keyboard. Both are made unless false is given. */
    readonly pointer?: boolean;
    readonly keyboard?: boolean;
    /**
     * Hover and the mouse wheel over display objects, as `createBrowserHoverInput` makes them: what a scroll control's
     * `wheel` and a button's hover look need. Made only when true is given; its module is loaded only then.
     */
    readonly hover?: boolean;
    /** A panel over the canvas with frames a second, what a frame holds and how busy the Host is. Not made unless true is given. */
    readonly stats?: boolean;
    /**
     * "none" unless given. The canvas is sized inside `fitTo`, or its parent element, and again whenever that changes
     * size. With "expand" the stage keeps the scale at which `width` × `height` fits whole and grows to fill the element,
     * so `game.screen` gives a stage at least that size, and the design in its middle.
     */
    readonly fit?: BrowserGameFit;
    readonly fitTo?: HTMLElement;
    /**
     * The stage's size while the element is taller than it is wide, with a fit other than "none", "cover" and
     * "stretch". `width` × `height` otherwise. The stage changes size when the element changes shape;
     * `game.onScreenChange` tells of it.
     */
    readonly portrait?: ScreenSize;
    /**
     * What covers the edges of the element, in CSS pixels, for `game.screen.safe`. The page's own `safe-area-inset`
     * values unless given, which the page has when its viewport meta tag says `viewport-fit=cover`. A page whose
     * `globalThis.__egretAgent` has `insets` (`{ top, right, bottom, left }`, CSS pixels of the window) takes those as the
     * window's instead: a tool stands in that way for the notch and the home bar of a phone a headless browser lacks.
     */
    readonly insets?: ScreenInsets;
    /** Bounds CSS pixels per interface unit for the filling fits. The stage and all input follow the new plan. */
    readonly uiScale?: ScreenUiScale;
    /** The loop starts at once unless false is given; then `game.loop.start()` starts it. */
    readonly autoStart?: boolean;
}
/** A game in a canvas: its Engine, host and stage, its frame loop and input, and calls that load textures and make labels. */
export interface BrowserGame {
    /** Request a new frame in on-demand mode; useful for presentation data outside the display tree. */
    invalidate(): void;
    getStartupTiming(): BrowserGameStartupTiming;
    readonly backend: BrowserGameBackend;
    readonly engine: Engine;
    /** The Host that draws: its status says what it holds and what last went wrong. It ends with the game. */
    readonly host: {
        getStatus(): {
            readonly pendingFrames: number;
        };
        whenIdle(): Promise<void>;
    };
    /** Available only on opted-in games, on WebGL2 and WebGPU alike. Other games keep their original rendering path. */
    readonly staticLayers?: BrowserGameStaticLayers;
    /** The stage of the Engine: what is added to it is drawn. */
    readonly stage: Stage;
    /** A scope for what the game creates. It is disposed with the game. */
    readonly scope: Scope;
    /** The frame the loop draws: the stage's size and what it is cleared to. */
    readonly frame: SharedFrameOptions2D;
    /**
     * Where the stage is on the screen now: its size in stage units, the scale, the design's place on it and the part
     * no notch or home bar covers. With a fit other than "none", "cover" and "stretch" it follows the element;
     * otherwise the stage is `width` × `height` and all of it is safe.
     */
    readonly screen: ScreenPlan;
    /** Calls `listener` with the new plan after the stage size, CSS scale or safe part changes. Returns its removal. */
    onScreenChange(listener: (screen: ScreenPlan) => void): () => void;
    readonly loop: BrowserFrameLoop;
    readonly pointer: PointerInput | undefined;
    readonly keyboard: KeyboardInput | undefined;
    /** The hover and wheel input, when `hover: true` was given. */
    readonly hover: BrowserGameHoverInput | undefined;
    readonly stats: BrowserStatsPanel | undefined;
    /**
     * Loads a PNG, JPEG, WebP, GIF or AVIF image and gives the lease of its texture, for `new Bitmap(lease)` or
     * `graphics.beginBitmapFill(lease)`. The lease belongs to the game's scope. The same address loaded twice is one texture.
     */
    loadTexture(url: string): Promise<AssetLease<Texture>>;
    /**
     * The lease of a texture of pixels painted in code: `width` × `height` pixels of 4 bytes each, red, green, blue and
     * alpha, rows from the top, alpha not multiplied in (as `ImageData` holds them). The bytes are copied, so the array can
     * be changed after. At most 4,096 pixels on an edge and 4,194,304 in all. The lease belongs to the game's scope; each
     * call is a texture of its own, ended with its lease.
     */
    textureFromPixels(width: number, height: number, pixels: Uint8Array | Uint8ClampedArray): Promise<AssetLease<Texture>>;
    /**
     * The lease of a texture of what a canvas holds now, as `textureFromPixels` of its pixels. A canvas with a 2D context,
     * or none yet, is read with that context; one drawn by WebGL or WebGPU is copied through a 2D canvas first. To scale
     * down a larger picture, or read an image or bitmap, `textureFromCanvas` of `@egret/engine/web/kit` gives a texture.
     */
    textureFromCanvas(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<AssetLease<Texture>>;
    /** Bake a genuine detached solid Graphics tree into an independent texture lease. One pending bake per game. */
    textureFromStaticGraphics(root: DisplayObject, options: StaticGraphicsTextureOptions): Promise<AssetLease<Texture>>;
    /** A line of text for the stage. The first call loads the page's text rasterizer. */
    createLabel(options?: BrowserGameLabelCreateOptions): Promise<BrowserGameLabel>;
    /**
     * A line of text drawn on a page of images it shares with other such labels, so that many short labels on one screen
     * take a few of the 64 images a frame may hold, and give back their place in the text cache once drawn. The words
     * are drawn as `createLabel` draws them. A label's display, its parent or an ancestor disposed ends it.
     */
    createAtlasLabel(options?: BrowserGameLabelCreateOptions): Promise<BrowserGameAtlasLabel>;
    /** The same optional budget for a caller-owned Canvas paragraph provider; owned by the game. */
    readonly scheduleTextWork?: CanvasWorkSchedule;
    /** Measured, width-wrapped text using the existing Canvas paragraph provider and cache. */
    createParagraphLabel(options: BrowserGameParagraphLabelCreateOptions): Promise<BrowserGameParagraphLabel>;
    /** Build one reusable immutable page of fixed-advance glyphs for ordinary BitmapText counters. */
    createGlyphFont(options: BrowserGameGlyphFontOptions): Promise<BrowserGameGlyphFont>;
    /** What the last frame drawn held of a frame's images. */
    getFrameUsage(): BrowserGameFrameUsage;
    /**
     * Draws one frame as the game's loop draws it, for a loop of the game's own: it ends labels whose display is gone,
     * measures what the frame holds, and leaves a frame of more images than a frame may hold undrawn, with a warning, and
     * gives undefined for it. Other failures are thrown.
     */
    drawFrame(frame: SharedFrameOptions2D): SharedRenderFrame2D | undefined;
    /**
     * Text scheduler and logical cache accounting. Available before the first label is prepared. A label whose display
     * was disposed, or taken off a parent that was then disposed, is ended first, so its place in the cache is counted
     * as given back.
     */
    getLabelStatus(): Readonly<{
        drawing: number;
        queued: number;
        refusals: number;
        releasedRasters: number;
        cache: ReturnType<TextRasterCache['getStatus']> | undefined;
        /** Labels of `createAtlasLabel` that are drawn, the shared pages that hold them, and those still being drawn. */
        atlasLabels: number;
        atlasPages: number;
        atlasPending: number;
    }>;
    /**
     * Stage units in one CSS pixel as the canvas is shown now, the larger of across and down: `44 * game.unitsPerCssPixel`
     * is a touch target a finger can hit. 1 before the canvas is laid out.
     */
    readonly unitsPerCssPixel: number;
    /**
     * Gives a display object a hit area at least `cssPixels` (44 unless given) square as the canvas is shown now, centred
     * on what it draws and never smaller than it, so a small icon is as easy to press as a finger needs. Call it again
     * after the node, its ancestors or the canvas change transform or size. Returns the area, in the node's own units.
     */
    padHitArea(node: DisplayObject, cssPixels?: number): {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    };
    /** A place in the page, as a pointer event gives it in `clientX` and `clientY`, as a place on the stage. */
    toStage(clientX: number, clientY: number): {
        x: number;
        y: number;
    };
    /** Stops the loop and ends the input, the scope, the Engine and its Host. */
    dispose(): Promise<void>;
}
/**
 * What a game does with the diagnostics of its Engine. An error the Engine can only report, such as a listener of
 * pointer input that threw, which ends that input, is told as a failure of the loop is: to `onError`, or to the page,
 * where the console shows it. Without this it was told to no one, and the game went on without its input.
 */
export function gameDiagnostics(onError: ((error: unknown) => void) | undefined): DiagnosticHandler;
/**
 * Makes a game ready to draw: `await createBrowserGame({ canvas, width, height, update })`, then add display objects
 * to `game.stage`. Everything it makes is what the separate entries make; a game that outgrows it takes them apart.
 */
export function createBrowserGame(options: BrowserGameOptions): Promise<BrowserGame>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/text/browserTextWork.d.ts' {
import type { CancellationSignal } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** Schedule one complete synchronous piece of Canvas work, without changing its result. */
export type CanvasWorkSchedule = <T>(job: () => T, signal: CancellationSignal) => Promise<Awaited<T>>;
/** Optional budget between display frames; a single Canvas operation cannot be interrupted. */
export function createBrowserTextWork(budgetMs: number, budgetWhen?: () => boolean): {
    schedule: CanvasWorkSchedule;
    dispose(): void;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/shared/browserStaticLayers.d.ts' {
import type { SharedRenderFrame2D, SharedRenderHostAdapter } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/**
 * Structural public surface of a genuine retained layer. Kept here so the
 * BrowserGame entry depends on neither optional Host module or its types.
 */
export interface BrowserGameStaticLayer {
    readonly state: 'empty' | 'ready' | 'stale' | 'disposed';
    update(frame: SharedRenderFrame2D): Promise<void>;
    dispose(): void;
}
type RGB = readonly [number, number, number];
export interface BrowserGameStaticLayerEffect {
    readonly bounds: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    };
    readonly multiply?: RGB;
    readonly add?: RGB;
}
export interface BrowserGameStaticLayerPlacement {
    readonly layer: BrowserGameStaticLayer;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly effect?: BrowserGameStaticLayerEffect;
}
export interface BrowserGameStaticLayerStatus {
    readonly residentBytes: number;
    readonly readyLayers: number;
    readonly pendingLayers: number;
}
interface StaticLayerHost extends SharedRenderHostAdapter {
    start(): Promise<void>;
    stop(): void;
    whenReady(): Promise<void>;
    createSharedLayer2D(): BrowserGameStaticLayer;
    getSharedLayerStatus(): BrowserGameStaticLayerStatus;
    renderSharedFrameWithLayers(frame: SharedRenderFrame2D, placements: readonly BrowserGameStaticLayerPlacement[]): undefined;
}
export interface BrowserGameStaticLayers {
    /** A genuine layer of the game's Host. Await its first update before placing it. */
    createLayer(): BrowserGameStaticLayer;
    /**
     * Replace the background placements, in stage coordinates and painter order.
     * A successful call, including after a replacement bake, requests a new image.
     */
    setPlacements(placements: readonly BrowserGameStaticLayerPlacement[]): void;
    /** Logical retained target bytes, and ready/pending layer counts. */
    getStatus(): BrowserGameStaticLayerStatus;
    /** Resolves when the Host can accept a rebake after context restoration. */
    whenReady(): Promise<void>;
    /** Changes when placements are explicitly replaced; on-demand Play observes it. */
    readonly revision: number;
}
/** Keep the original Host's surface, lifecycle and profile; only select its explicit renderer. */
export function createBrowserStaticLayers(host: StaticLayerHost): {
    readonly api: BrowserGameStaticLayers;
    readonly adapter: SharedRenderHostAdapter;
};
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameFrameUsage.d.ts' {
import type { SharedRenderFrame2D } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
/** What the last frame drawn held of a frame's images, against what one frame may hold. */
export interface BrowserGameFrameUsage {
    /** Different images (pages) the frame drew from. A frame holds at most 64. */
    readonly pages: number;
    /** Different rectangles of those images. A frame holds at most 4,096. */
    readonly regions: number;
    /** Bytes of those images. A frame holds at most 64 MiB. */
    readonly imageBytes: number;
    readonly limits: {
        readonly pages: number;
        readonly regions: number;
        readonly imageBytes: number;
    };
    /** Frames not drawn because they held more images than that, since the game began. The loop went on after each. */
    readonly refusedFrames: number;
}
/**
 * Something to know before it shows: `FRAME_IMAGES_NEAR_LIMIT` when a frame holds four fifths of what a frame may hold
 * of images, `FRAME_IMAGE_BUDGET` when a frame held more and was not drawn (the loop goes on), `LABEL_NOT_DRAWN` when a
 * label's words could not be drawn, `LABEL_CACHE_NEAR_LIMIT` when the labels hold four fifths of the text cache, and from
 * `play`, `PLAY_MADE_EVERY_FRAME` when `update` made a text, a shape or a sprite in each of the last 60 frames.
 *
 * A page whose `globalThis.__egretAgent` has a `warning` function is told every warning as well, whether or not the
 * game asked for them: a tool that runs the game for an agent (tools/verify-game.mjs) puts it there before the game
 * starts. What that function throws is the tool's, and is not told.
 */
export interface BrowserGameWarning {
    readonly code: 'FRAME_IMAGES_NEAR_LIMIT' | 'FRAME_IMAGE_BUDGET' | 'LABEL_NOT_DRAWN' | 'LABEL_CACHE_NEAR_LIMIT' | 'PLAY_MADE_EVERY_FRAME';
    readonly message: string;
    readonly usage?: BrowserGameFrameUsage;
    readonly cause?: unknown;
}
/** What a game's frames held, kept as each frame is drawn or refused. */
export interface GameFrameUsage {
    /** What the last frame drawn held, and the frames not drawn since the game began. */
    current(): BrowserGameFrameUsage;
    /** A frame drawn: what it held, told once when it first comes near a limit. */
    measure(frame: SharedRenderFrame2D): void;
    /** A frame not drawn for holding more images than a frame may: counted, and told once until a frame is drawn. */
    refuse(cause: unknown): void;
}
/** The usage of a game's frames, telling its warnings to `warn`. */
export function createGameFrameUsage(warn: (warning: BrowserGameWarning) => void): GameFrameUsage;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/shared/staticGraphicsTexture.d.ts' {
import type { CancellationSignal, SharedRenderFrame2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export interface StaticGraphicsTextureOptions {
    /** Logical bounds of the authored detached drawing, from (0,0). */
    readonly width: number;
    readonly height: number;
    /** Texture pixels per logical unit, from .25 to 4; default 1. */
    readonly density?: number;
    readonly signal?: CancellationSignal;
}
interface RasterExtent {
    readonly width: number;
    readonly height: number;
    readonly density: number;
    readonly pixelWidth: number;
    readonly pixelHeight: number;
    readonly signal: CancellationSignal | undefined;
}
export function admitStaticGraphicsTextureOptions(options: StaticGraphicsTextureOptions): RasterExtent;
/**
 * Rasterize the captured solid geometry into ordinary top-down straight sRGB pixels. The target is a linear-light
 * or code-space premultiplied accumulator matching the captured material's blend space, not an offscreen canvas.
 * Capture quotas apply before this code; bounded slices of existing prepared polygons never relax live-frame quotas.
 */
export function rasterizeStaticGraphics(frame: SharedRenderFrame2D, extent: RasterExtent, cancelled: () => boolean): Promise<Uint8Array<ArrayBuffer>>;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/text.d.ts' {
/** Share the explicit runtime entry's factory and owned public type identities. */
export { createTextRasterCache } from '__egret_types_egret3d__/packages/runtime/dist/text/index.d.ts';
export type * from '__egret_types_egret3d__/packages/runtime/dist/text/index.d.ts';
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { TextRasterMetrics, TextRasterRequestInput } from '__egret_types_egret3d__/packages/runtime/dist/text/index.d.ts';
export { createTextField } from '__egret_types_egret3d__/packages/engine/dist/text/textField.d.ts';
const textFieldBrand: unique symbol;
/** Where a text field is: unprepared, ready or disposed, its revisions and its metrics. */
export interface TextFieldStatus {
    readonly state: 'unprepared' | 'ready' | 'disposed';
    readonly desiredRevision: number;
    readonly committedRevision: number | undefined;
    readonly pending: boolean;
    readonly metrics: TextRasterMetrics | undefined;
}
/** Factory-produced noneditable leaf; the brand has no runtime value. */
export interface TextField extends DisplayObject {
    readonly [textFieldBrand]: true;
    setRequest(input: TextRasterRequestInput): void;
    prepare(): Promise<TextRasterMetrics>;
    /** Drop the raster and cancel pending preparation. The latest request can be prepared again. */
    releaseRaster(): void;
    getStatus(): TextFieldStatus;
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/runtime/dist/text/index.d.ts' {
/** Opt-in text orchestration; the default runtime entry stays unchanged. */
export { createTextRasterCache } from '__egret_types_egret3d__/packages/runtime/dist/text/TextRasterCache.d.ts';
export type * from '__egret_types_egret3d__/packages/runtime/dist/text/types.d.ts';
}
declare module '__egret_types_egret3d__/packages/runtime/dist/text/TextRasterCache.d.ts' {
import type { AssetManager } from '__egret_types_egret3d__/packages/runtime/dist/AssetManager.d.ts';
import type { TextRasterCache, TextRasterCacheOptions } from '__egret_types_egret3d__/packages/runtime/dist/text/types.d.ts';
/** Explicit CPU text orchestration; this entry owns no browser font or drawing surface. */
export function createTextRasterCache(assets: AssetManager, options: TextRasterCacheOptions): TextRasterCache;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/text/types.d.ts' {
import type { CancellationSignal, ImageData2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { AssetLease } from '__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture } from '__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts';
const requestBrand: unique symbol;
const planBrand: unique symbol;
const cacheBrand: unique symbol;
export interface TextRasterRequestInput {
    readonly text: string;
    readonly fontFamily: string;
    readonly fontSize: number;
    readonly fontWeight: number;
    readonly fontStyle: 'normal' | 'italic';
    readonly lineHeight: number;
    readonly locale: string;
    readonly direction: 'ltr' | 'rtl';
    readonly density: number;
    readonly fillColor: number;
    /** Outline radius in stage units. Zero draws only the fill. */
    readonly strokeWidth?: number;
    readonly strokeColor?: number;
}
/** UTF-16 ranges [start, end) omit a delimiter; [end, breakEnd) preserves it. */
export interface TextSourceLine {
    readonly start: number;
    readonly end: number;
    readonly breakEnd: number;
}
/** Frozen cache-owned request; its private identity authenticates plan creation. */
export interface TextRasterRequest extends TextRasterRequestInput {
    readonly [requestBrand]: true;
    readonly profile: 'canvas-explicit-lines-v1';
    readonly providerIdentity: string;
    readonly fontGeneration: number;
    readonly sourceLines: readonly TextSourceLine[];
}
export interface TextBounds2D {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** Advance is nonnegative; signed baseline-relative ink may extend beyond the advance. */
export interface TextLineMetricsInput {
    readonly advance: number;
    readonly hasInk: boolean;
    readonly inkLeft: number;
    readonly inkTop: number;
    readonly inkRight: number;
    readonly inkBottom: number;
}
export interface TextPlanInput {
    readonly baselineOffset: number;
    readonly lines: readonly TextLineMetricsInput[];
}
export interface TextLineMetrics {
    readonly source: TextSourceLine;
    readonly advance: number;
    readonly baselineY: number;
    readonly inkBounds: TextBounds2D | undefined;
}
export interface TextRasterPlacement {
    readonly pixelLeft: number;
    readonly pixelTop: number;
    readonly width: number;
    readonly height: number;
    readonly byteLength: number;
    readonly density: number;
    readonly x: number;
    readonly y: number;
    readonly logicalWidth: number;
    readonly logicalHeight: number;
}
export interface TextRasterMetrics {
    readonly logicalBounds: TextBounds2D;
    readonly inkBounds: TextBounds2D | undefined;
    readonly contentBounds: TextBounds2D;
    readonly lines: readonly TextLineMetrics[];
    readonly raster: TextRasterPlacement | undefined;
}
/** Frozen plan issued for this measure invocation; a matching shape supplies no authority. */
export interface TextRasterPlan {
    readonly [planBrand]: true;
    readonly request: TextRasterRequest;
    readonly metrics: TextRasterMetrics;
}
export interface TextRasterLimits {
    readonly maxSourceCodeUnits: 8192;
    readonly maxLines: 64;
    readonly maxFontFamilyCodeUnits: 256;
    readonly maxLocaleCodeUnits: 64;
    readonly maxProviderIdentityCodeUnits: 64;
    readonly maxSourceEdge: 4096;
    readonly maxSourcePixels: 1048576;
    readonly maxMetricMagnitude: 1048576;
    readonly antialiasGuardPixels: 2;
}
export interface TextMeasureContext {
    readonly signal: CancellationSignal;
    readonly fontGeneration: number;
    readonly limits: TextRasterLimits;
    readonly createPlan: (input: TextPlanInput) => TextRasterPlan;
}
export interface TextRasterContext {
    readonly signal: CancellationSignal;
    readonly fontGeneration: number;
    readonly limits: TextRasterLimits;
    readonly reservedImageBytes: number;
    readonly reservedScratchBytes: number;
}
export interface TextRasterProvider {
    /** Advertise only when both ink measurement and painting account for outlines. */
    readonly supportsStroke?: true;
    readonly identity: string;
    readonly profile: 'canvas-explicit-lines-v1';
    /** Return this invocation's exact context.createPlan result. */
    measure(request: TextRasterRequest, context: TextMeasureContext): Promise<TextRasterPlan>;
    /** Runs after image/scratch reservation; return matching ImageData2D, or undefined for inkless work. */
    rasterize(plan: TextRasterPlan, context: TextRasterContext): Promise<ImageData2D | undefined>;
    /** Attempted once after measure and raster uses settle, including cancelled work. */
    release(plan: TextRasterPlan): void;
}
/** Logical limits bound retained work and byte charges; physical memory is not measured. */
export interface TextRasterCacheOptions {
    readonly provider: TextRasterProvider;
    readonly maxGenerations?: number;
    readonly maxPendingJobs?: number;
    readonly maxWaiters?: number;
    readonly maxCallerLeases?: number;
    readonly maxResidentEntries?: number;
    readonly maxMetadataBytes?: number;
    readonly maxLogicalImageBytes?: number;
    readonly maxPendingRasterBytes?: number;
}
export interface TextRasterAcquireOptions {
    readonly signal?: CancellationSignal;
}
export type PreparedTextRaster = {
    readonly kind: 'empty';
    readonly request: TextRasterRequest;
    readonly metrics: TextRasterMetrics;
} | {
    readonly kind: 'image';
    readonly request: TextRasterRequest;
    readonly metrics: TextRasterMetrics;
    readonly lease: AssetLease<Texture>;
};
/** Logical charges include retained and quarantined work, which may survive cache close. */
export interface TextRasterCacheStatus {
    readonly closed: boolean;
    readonly fontGeneration: number;
    readonly occupiedSlots: number;
    readonly currentGenerations: number;
    readonly retiredGenerations: number;
    readonly quarantinedGenerations: number;
    readonly pendingJobs: number;
    readonly pendingWaiters: number;
    readonly callerLeaseSlots: number;
    readonly activeCallerLeases: number;
    readonly residentEntries: number;
    readonly residentBytes: number;
    readonly liveImageBytes: number;
    readonly reservedImageBytes: number;
    readonly pendingRasterBytes: number;
    readonly quarantinedImageBytes: number;
    readonly quarantinedRasterBytes: number;
    readonly metadataBytes: number;
    readonly idleWaiters: number;
    readonly cleanupFailureCount: number;
    readonly lateProviderFailureCount: number;
}
export interface TextRasterCache {
    readonly [cacheBrand]: true;
    readonly profile: 'canvas-explicit-lines-v1';
    acquire(request: TextRasterRequestInput, options?: TextRasterAcquireOptions): Promise<PreparedTextRaster>;
    invalidate(): void;
    getStatus(): TextRasterCacheStatus;
    /** Wait for outstanding work/delivery actors and report recorded cleanup failure.
     * Caller/resident leases and quarantined charges may remain after settlement.
     */
    whenIdle(): Promise<void>;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/text/textField.d.ts' {
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
import type { TextField, TextRasterCache } from '__egret_types_egret3d__/packages/engine/dist/text.d.ts';
/** Public explicit entry; shape, proxies and borrowed identities grant no authority. */
export function createTextField(engine: Engine, scope: Scope, cache: TextRasterCache): TextField;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameLabels.d.ts' {
import { Sprite } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { AssetLease, Engine, Scope, Texture } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { TextField, TextRasterCache } from '__egret_types_egret3d__/packages/engine/dist/text.d.ts';
import type { CanvasWorkSchedule } from '__egret_types_egret3d__/packages/engine/dist/web/text/browserTextWork.d.ts';
import type { BrowserGameParagraphLabel, BrowserGameParagraphLabelCreateOptions, createGameParagraphs } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameParagraph.d.ts';
import type { BrowserGameGlyphFont, BrowserGameGlyphFontOptions, buildGameGlyphFont } from '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameGlyphFont.d.ts';
/** A text label to make: its text, font, size and weight, line height, color, locale and direction. */
export interface BrowserGameLabelOptions {
    readonly text?: string;
    /** A font the page has: a family of the system, or one the page loaded. "sans-serif" unless given. */
    readonly fontFamily?: string;
    /** In stage units: 24 unless given. */
    readonly fontSize?: number;
    readonly fontWeight?: number;
    readonly italic?: boolean;
    /** In stage units: a quarter more than the font size unless given. */
    readonly lineHeight?: number;
    /** 0xffffff unless given. */
    readonly color?: number;
    /** Outline radius in stage units, from 0 to 512. Zero draws only the fill. */
    readonly strokeWidth?: number;
    /** Outline RGB color. Defaults to black. */
    readonly strokeColor?: number;
    /** The language of the text, such as "zh" or "en": "en" unless given. */
    readonly locale?: string;
    readonly direction?: 'ltr' | 'rtl';
}
/** A label to make: its words and style, and the scope that owns it. */
export interface BrowserGameLabelCreateOptions extends BrowserGameLabelOptions {
    /**
     * The scope that owns the label's display object. Defaults to `game.scope`. Give the `context.scope` of a UI leaf to
     * use the label as that leaf's content; the label then ends with that scope.
     */
    readonly scope?: Scope;
}
/** A line of text on the stage whose words can be set like a value. */
export interface BrowserGameLabel {
    /** The text on the stage: place it with `display.x` and `display.y`, add it where it belongs. */
    readonly display: TextField;
    /** Setting it draws the new words when they are ready; until then the old ones stay. */
    text: string;
    /** Settles when the words last set are on the stage, and rejects if they could not be drawn. */
    readonly ready: Promise<void>;
    /** Changes any of the options; what is left out stays. */
    set(options: BrowserGameLabelOptions): void;
    /** Hidden pages can release their label raster while keeping the label's text and style. */
    setRasterActive(active: boolean): void;
    dispose(): void;
}
/** A line of text drawn on a page of images shared with other such labels. */
export interface BrowserGameAtlasLabel {
    /**
     * A sprite holding the words: place it with `x` and `y` and add it where it belongs, as a label's display. Its origin
     * is where a label's is, and the words are drawn where a label draws them.
     */
    readonly display: Sprite;
    /** Setting it draws the new words when they are ready; until then the old ones stay. */
    text: string;
    /** Settles when the words last set are on the stage, and rejects if they could not be drawn. */
    readonly ready: Promise<void>;
    /** The box of the words in the display's units, as a label's display measures it: its width and height place it. */
    readonly bounds: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    };
    /** Changes any of the options; what is left out stays. */
    set(options: BrowserGameLabelOptions): void;
    /** Hidden pages can give back their place on the shared page while keeping the words and style. */
    setRasterActive(active: boolean): void;
    dispose(): void;
}
/** What the labels tell the game: words not drawn, and a text cache nearly full. */
interface GameLabelWarning {
    readonly code: 'LABEL_NOT_DRAWN' | 'LABEL_CACHE_NEAR_LIMIT';
    readonly message: string;
    readonly cause?: unknown;
}
/** What the labels of a game are made from. The game loads the optional text modules; the labels never do. */
export interface GameLabelsContext {
    readonly engine: Engine;
    /** The game's scope: labels belong to it unless given another, and its end ends them. */
    readonly scope: Scope;
    readonly pixelRatio: number;
    readonly scheduleTextWork: CanvasWorkSchedule | undefined;
    /** The page whose fonts glyph fonts are drawn with, as it is when one is asked for. */
    readonly page: () => Document;
    readonly warn: (warning: GameLabelWarning) => void;
    readonly leasePixels: (width: number, height: number, pixels: Uint8Array | Uint8ClampedArray, owner: Scope) => Promise<AssetLease<Texture>>;
    /** Opens the game's one text cache with the page's rasterizer, giving it to `adopt` as soon as it is made. */
    readonly openTextCache: (adopt: (cache: TextRasterCache) => void) => Promise<TextRasterCache>;
    readonly loadParagraphs: () => Promise<{
        readonly createGameParagraphs: typeof createGameParagraphs;
    }>;
    readonly loadGlyphFont: () => Promise<{
        readonly buildGameGlyphFont: typeof buildGameGlyphFont;
    }>;
}
/** The labels of a game, and what its frames and its end do with them. */
export interface GameLabels {
    createLabel(options?: BrowserGameLabelCreateOptions): Promise<BrowserGameLabel>;
    createAtlasLabel(options?: BrowserGameLabelCreateOptions): Promise<BrowserGameAtlasLabel>;
    createParagraphLabel(options: BrowserGameParagraphLabelCreateOptions): Promise<BrowserGameParagraphLabel>;
    createGlyphFont(options: BrowserGameGlyphFontOptions): Promise<BrowserGameGlyphFont>;
    /** Ends the labels whose display is gone, and tells of a nearly full cache and of words not drawn. */
    sweep(): void;
    /** Counts a frame for the words that wait for their shared page. */
    waitAtlas(): void;
    /** What the labels hold now, after a sweep. */
    status(): Readonly<{
        drawing: number;
        queued: number;
        refusals: number;
        releasedRasters: number;
        cache: ReturnType<TextRasterCache['getStatus']> | undefined;
        atlasLabels: number;
        atlasPages: number;
        atlasPending: number;
    }>;
    /** After the game's scope has ended: the text cache and the paragraph labels end. */
    close(): Promise<void>;
}
export function createGameLabels(context: GameLabelsContext): GameLabels;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameParagraph.d.ts' {
import type { Paragraph, ParagraphMetrics, ParagraphTextAlign } from '__egret_types_egret3d__/packages/engine/dist/paragraph.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { CanvasWorkSchedule } from '__egret_types_egret3d__/packages/engine/dist/web/text/browserTextWork.d.ts';
/** Style and width for a wrapped native label. A single family is one literal name; use fontFamilies for a list. */
export interface BrowserGameParagraphLabelOptions {
    readonly text?: string;
    readonly width?: number;
    readonly fontFamily?: string;
    readonly fontFamilies?: readonly string[];
    readonly fontSize?: number;
    readonly lineHeight?: number | undefined;
    readonly color?: number;
    readonly locale?: string;
    readonly direction?: 'ltr' | 'rtl';
    readonly textAlign?: ParagraphTextAlign | undefined;
    /** Optional line cap; overflow ends with the paragraph provider's ellipsis. */
    readonly maxLines?: number | undefined;
}
/** The initial wrapping width is required; ownership defaults to the game's scope. */
export interface BrowserGameParagraphLabelCreateOptions extends BrowserGameParagraphLabelOptions {
    readonly width: number;
    readonly scope?: Scope;
}
export interface BrowserGameParagraphLabel {
    readonly display: Paragraph;
    text: string;
    /** Rejects when preparation fails or this request is superseded; read again after changing the text. */
    readonly ready: Promise<void>;
    /** Metrics of the last committed image, not an estimate of a pending request. */
    readonly metrics: ParagraphMetrics | undefined;
    readonly bounds: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    };
    set(options: BrowserGameParagraphLabelOptions): void;
    dispose(): void;
}
export function createGameParagraphs(engine: Engine, schedule?: CanvasWorkSchedule): {
    create(scope: Scope, given: BrowserGameParagraphLabelOptions, density: number, onFailure: (cause: unknown) => void): BrowserGameParagraphLabel;
    dispose(): void;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/paragraph.d.ts' {
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
import type { Paragraph, ParagraphCache } from '__egret_types_egret3d__/packages/runtime/dist/paragraph/index.d.ts';
export { createParagraphCache } from '__egret_types_egret3d__/packages/runtime/dist/paragraph/index.d.ts';
export type * from '__egret_types_egret3d__/packages/runtime/dist/paragraph/index.d.ts';
/** Optional paragraph assembly authenticates Engine, Scope and exact cache profile. */
export function createParagraph(engine: Engine, scope: Scope, cache: ParagraphCache): Paragraph;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/paragraph/index.d.ts' {
export { createParagraphCache } from '__egret_types_egret3d__/packages/runtime/dist/paragraph/ParagraphCache.d.ts';
export type * from '__egret_types_egret3d__/packages/runtime/dist/paragraph/types.d.ts';
}
declare module '__egret_types_egret3d__/packages/runtime/dist/paragraph/ParagraphCache.d.ts' {
import type { AssetManager } from '__egret_types_egret3d__/packages/runtime/dist/AssetManager.d.ts';
import type { ParagraphCache, ParagraphCacheOptions } from '__egret_types_egret3d__/packages/runtime/dist/paragraph/types.d.ts';
/**
 * A fixed optional profile shares Engine/AssetManager leases and their shutdown authority. An asset manager has one
 * paragraph cache for its whole life: a second is refused with PARAGRAPH_CACHE_ALREADY_CREATED. Make it once and pass
 * it to every paragraph, UI leaf and text editor of the Engine.
 */
export function createParagraphCache(assets: AssetManager, options: ParagraphCacheOptions): ParagraphCache;
}
declare module '__egret_types_egret3d__/packages/runtime/dist/paragraph/types.d.ts' {
import type { CancellationSignal, ImageData2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { AssetLease } from '__egret_types_egret3d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture } from '__egret_types_egret3d__/packages/runtime/dist/Texture.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret3d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
export type ParagraphTextAffinity = 'upstream' | 'downstream';
export interface ParagraphTextBox {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}
export interface ParagraphTextCluster extends ParagraphTextBox {
    readonly start: number;
    readonly end: number;
    readonly lineIndex: number;
    readonly direction: 'ltr' | 'rtl';
}
export interface ParagraphTextLine extends ParagraphTextBox {
    readonly start: number;
    readonly end: number;
}
/** Provider data is copied before it acquires cache or committed-display authority. */
export interface ParagraphTextGeometryData {
    readonly lines: readonly ParagraphTextLine[];
    readonly clusters: readonly ParagraphTextCluster[];
}
export interface ParagraphTextCaret {
    readonly offset: number;
    readonly affinity: ParagraphTextAffinity;
    readonly lineIndex: number;
    readonly x: number;
    readonly top: number;
    readonly bottom: number;
}
export interface ParagraphTextHit extends ParagraphTextCaret {
    readonly inside: boolean;
}
export interface ParagraphTextSelection extends ParagraphTextBox {
    readonly start: number;
    readonly end: number;
    readonly lineIndex: number;
    readonly direction: 'ltr' | 'rtl';
}
/** Detached logical coordinates, independent of raster guards and density. */
export interface ParagraphTextGeometry extends ParagraphTextGeometryData {
    readonly text: string;
    readonly storageBytes: number;
    hitTest(x: number, y: number): ParagraphTextHit | undefined;
    getCaret(offset: number, affinity?: ParagraphTextAffinity): ParagraphTextCaret | undefined;
    getSelectionRects(start: number, end: number): readonly ParagraphTextSelection[];
}
export type ParagraphTextAlign = 'left' | 'right' | 'center' | 'start' | 'end' | 'justify';
/** Explicit opt-in: older providers continue to accept the original requests. */
export interface ParagraphProviderCapabilities {
    readonly fontSets?: boolean;
    readonly styledRuns?: boolean;
    readonly textAlign?: boolean;
    readonly textGeometry?: boolean;
    readonly maxLines?: boolean;
}
/** Sorted, nonoverlapping UTF-16 [start, end); omitted fields inherit paragraph defaults. */
export interface ParagraphStyleRun {
    readonly start: number;
    readonly end: number;
    readonly fontFamilies?: readonly string[];
    readonly fontSize?: number;
    readonly fillColor?: number;
}
export interface ParagraphRequestInput {
    /** Immutable session key from a font-set provider; omission preserves fixed-font APIs. */
    readonly fontSet?: string;
    /** At most 256 nonempty ranges; gaps use paragraph defaults. Empty arrays are omitted. */
    readonly runs?: readonly ParagraphStyleRun[];
    readonly text: string;
    readonly width: number;
    readonly fontFamilies: readonly string[];
    readonly fontSize: number;
    /** Optional minimum logical line height; larger natural font metrics still win. */
    readonly lineHeight?: number;
    readonly locale: string;
    readonly direction: 'ltr' | 'rtl';
    readonly fillColor: number;
    readonly density: number;
    /** Omission preserves physical left alignment; start/end follow base direction. */
    readonly textAlign?: ParagraphTextAlign;
    /** At most this many lines; overflowing text uses the fixed U+2026 marker. */
    readonly maxLines?: number;
    /** Opt in to source hit/selection/caret geometry; omission keeps the old cache key. */
    readonly textGeometry?: boolean;
}
export interface ParagraphRequest extends ParagraphRequestInput {
}
/** Source ranges are UTF16 [start, end), never glyph or UTF8 byte indices. */
export interface ParagraphLine {
    readonly start: number;
    readonly end: number;
    readonly baseline: number;
    readonly ascent: number;
    readonly descent: number;
    readonly height: number;
    readonly width: number;
}
export interface ParagraphMetrics {
    /** Logical wrapping width and layout height, independent of raster guards/density. */
    readonly width: number;
    readonly height: number;
    readonly lines: readonly ParagraphLine[];
    /** Present for a maxLines request; observed from the prepared native layout. */
    readonly truncated?: boolean;
}
export interface ParagraphRaster {
    readonly metrics: ParagraphMetrics;
    readonly geometry?: ParagraphTextGeometryData;
    readonly image: ImageData2D | undefined;
    /** Logical placement of the density-scaled image, including signed ink bearings. */
    readonly offsetX: number;
    readonly offsetY: number;
}
export interface ParagraphProvider {
    /** Immutable backend identity. Fixed providers also include their immutable fonts. */
    readonly identity: string;
    readonly capabilities?: ParagraphProviderCapabilities;
    /** Required with fontSets; retired keys refuse even warm-cache demand. */
    hasFontSet?(key: string): boolean;
    prepare(request: ParagraphRequest, context: Readonly<{
        signal: CancellationSignal;
    }>): Promise<ParagraphRaster>;
}
export interface ParagraphCacheOptions {
    readonly provider: ParagraphProvider;
    /** Cached/current unique request slots, 1–128; defaults to 32. */
    readonly maxEntries?: number;
    readonly maxImageBytes?: number;
    /** Logical metadata accounting; independent from raster image bytes. */
    readonly maxGeometryBytes?: number;
    /** Concurrent provider preparations, 1–128; defaults to 32. */
    readonly maxPendingJobs?: number;
}
/** The genuine lease may be used by Bitmap; release it once the display retires. */
export interface PreparedParagraph {
    readonly lease: AssetLease<Texture>;
    readonly geometry?: ParagraphTextGeometry;
    readonly metrics: ParagraphMetrics;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly density: number;
}
const cacheBrand: unique symbol;
export interface ParagraphCache {
    readonly [cacheBrand]: true;
    readonly profile: 'readonly-paragraph-v1';
    acquire(request: ParagraphRequestInput, options?: Readonly<{
        signal?: CancellationSignal;
    }>): Promise<PreparedParagraph>;
    /** Retire cached generations without invalidating already borrowed images. */
    invalidate(): void;
    getStatus(): Readonly<{
        closed: boolean;
        generation: number;
        entries: number;
        imageBytes: number;
        geometryBytes: number;
        pendingJobs: number;
        callerLeases: number;
    }>;
    dispose(): void;
}
const paragraphBrand: unique symbol;
export interface ParagraphStatus {
    readonly state: 'unprepared' | 'ready' | 'disposed';
    readonly desiredRevision: number;
    readonly committedRevision: number | undefined;
    readonly pending: boolean;
    readonly metrics: ParagraphMetrics | undefined;
    readonly geometry?: ParagraphTextGeometry;
}
/** Scope-owned, readonly display container. UI bindings prepare it while detached. */
export interface Paragraph extends DisplayObjectContainer {
    readonly [paragraphBrand]: true;
    setRequest(request: ParagraphRequestInput): void;
    prepare(): Promise<ParagraphMetrics>;
    getStatus(): ParagraphStatus;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/game/browserGameGlyphFont.d.ts' {
import type { BitmapFont } from '__egret_types_egret3d__/packages/engine/dist/bitmapfont.d.ts';
import type { AssetLease, Scope, Texture } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
export interface BrowserGameGlyphFontOptions {
    /** One to 64 distinct Unicode code points drawn separately (no line breaks or contextual shaping). */
    readonly characters: string;
    readonly fontFamily?: string;
    readonly fontFamilies?: readonly string[];
    /** Font size in page pixels, from 1 to 128; 32 by default. Scale a BitmapText display to the required stage size. */
    readonly fontSize?: number;
    readonly fontWeight?: number;
    readonly italic?: boolean;
    /** Stroke radius in page pixels, from 0 to 16; 0 by default. */
    readonly strokeWidth?: number;
    readonly strokeColor?: number;
    /** The scope owning the shared page, game.scope by default. */
    readonly scope?: Scope;
}
/** Spread font and pages into createBitmapText; retire all borrowers before releasing the shared page. */
export interface BrowserGameGlyphFont {
    readonly font: BitmapFont;
    readonly pages: readonly AssetLease<Texture>[];
    dispose(): void;
}
export function buildGameGlyphFont(document: Document, options: BrowserGameGlyphFontOptions, leasePixels: (width: number, height: number, pixels: Uint8ClampedArray) => Promise<AssetLease<Texture>>): Promise<BrowserGameGlyphFont>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/bitmapfont.d.ts' {
/** Optional bitmap fonts: BMFont and Egret fonts read, text laid out in them, and drawn as one mesh for each page. */
export { parseBitmapFont } from '__egret_types_egret3d__/packages/engine/dist/text/bitmapFontParse.d.ts';
export { createBitmapText, layoutBitmapText } from '__egret_types_egret3d__/packages/engine/dist/text/bitmapText.d.ts';
export type { BitmapFont, BitmapGlyph, BitmapText, BitmapTextGlyph, BitmapTextLayout, BitmapTextLayoutOptions, BitmapTextLine, BitmapTextOptions } from '__egret_types_egret3d__/packages/engine/dist/text/bitmapFontTypes.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/text/bitmapFontParse.d.ts' {
import type { BitmapFont } from '__egret_types_egret3d__/packages/engine/dist/text/bitmapFontTypes.d.ts';
/** Whether a value is a font this entry read. */
export const isBitmapFont: (value: unknown) => value is BitmapFont;
/**
 * Reads a bitmap font: the text, XML or JSON forms of BMFont (from AngelCode's generator, Hiero, Glyph Designer, Littera and the like),
 * or Egret's own JSON of frames. A string is read as XML when it starts with `<`, as JSON when it starts with `{`, and as text otherwise;
 * white space and a byte order mark before it are left out.
 */
export function parseBitmapFont(source: string | object): BitmapFont;
}
declare module '__egret_types_egret3d__/packages/engine/dist/text/bitmapFontTypes.d.ts' {
import type { AssetLease, DisplayObjectContainer, Mesh2D, Texture } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
/** One character of a bitmap font: where it is on its page, where it is drawn from the pen, and how far the pen goes on. */
export interface BitmapGlyph {
    /** The Unicode code point. */
    readonly id: number;
    /** Its rectangle on its page, in pixels. */
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** Where it is drawn from the pen: across, and down from the top of the line. */
    readonly xOffset: number;
    readonly yOffset: number;
    /** How far the pen moves on after it. */
    readonly xAdvance: number;
    /** The index of its page. */
    readonly page: number;
}
/** A bitmap font read from a file: frozen, with its characters and the kerning between pairs of them. */
export interface BitmapFont {
    /** The name of the face, where the file says it. */
    readonly face: string;
    /** The size it was made at, where the file says it. */
    readonly size: number;
    /** From the top of one line to the top of the next. */
    readonly lineHeight: number;
    /** From the top of a line to the baseline. */
    readonly base: number;
    /** The file names of the pages, in the order of their indices. */
    readonly pages: readonly string[];
    /** Every character, in the order of their code points. */
    readonly glyphs: readonly BitmapGlyph[];
    /** The format the font was read from. */
    readonly format: 'text' | 'xml' | 'json' | 'egret';
    glyph(codePoint: number): BitmapGlyph | undefined;
    /** What is added to the advance of `first` when `second` follows it; 0 for a pair it does not name. */
    kerning(first: number, second: number): number;
}
/** How bitmap text is laid out: its width, alignment, spacing and kerning, and the character to fall back on. */
export interface BitmapTextLayoutOptions {
    /** Lines are broken to fit this width: after spaces, and between ideographs. A word wider than it is broken between its characters. */
    readonly maxWidth?: number;
    /** Where each line lies within the widest line, or within `maxWidth` when there is one. Defaults to `left`. */
    readonly align?: 'left' | 'center' | 'right';
    /** Added after each character but the last of a line. Defaults to 0. */
    readonly letterSpacing?: number;
    /** Added between lines. Defaults to 0. */
    readonly lineSpacing?: number;
    /** Whether the kerning of the font is used. Defaults to true. */
    readonly kerning?: boolean;
    /** The character drawn for one the font does not have; none draws nothing and moves the pen by nothing. Defaults to `?` where the font has it. */
    readonly fallback?: string | null;
}
/** One character placed: its rectangle in the text and its rectangle on its page. */
export interface BitmapTextGlyph {
    readonly codePoint: number;
    readonly page: number;
    readonly line: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly sourceX: number;
    readonly sourceY: number;
}
/** One laid out line of bitmap text: its characters, width and place. */
export interface BitmapTextLine {
    readonly text: string;
    /** From the left of its first character's advance to the end of its last, spaces at its end left out. */
    readonly width: number;
    /** Where it starts across, as aligned, and the top of it. */
    readonly x: number;
    readonly y: number;
}
/** Text laid out in a font, from its top left. */
export interface BitmapTextLayout {
    /** The widest line, or `maxWidth` when there is one. */
    readonly width: number;
    readonly height: number;
    readonly lines: readonly BitmapTextLine[];
    readonly glyphs: readonly BitmapTextGlyph[];
    /** Characters the font does not have, the fallback drawn for them or not. */
    readonly missing: number;
}
/** Bitmap text to make: its font, pages, text and color, and how it is laid out. */
export interface BitmapTextOptions extends BitmapTextLayoutOptions {
    readonly font: BitmapFont;
    /** A leased texture for each page of the font, in the order of its pages. */
    readonly pages: readonly AssetLease<Texture>[];
    readonly text?: string;
    /** The tint the texture is multiplied by, 0xRRGGBB as it is seen: white in the pages shows as this colour. Defaults to white. */
    readonly color?: number;
}
/** Text drawn in a bitmap font, as one mesh for each page it uses. */
export interface BitmapText {
    readonly state: 'active' | 'closed';
    readonly display: DisplayObjectContainer;
    text: string;
    color: number;
    maxWidth: number | undefined;
    align: 'left' | 'center' | 'right';
    letterSpacing: number;
    lineSpacing: number;
    readonly width: number;
    readonly height: number;
    /** The layout as last drawn. */
    readonly layout: BitmapTextLayout;
    /** The meshes, one for each page used, in the order of the pages. */
    readonly meshes: readonly Mesh2D[];
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/text/bitmapText.d.ts' {
import type { BitmapFont, BitmapText, BitmapTextLayout, BitmapTextLayoutOptions, BitmapTextOptions } from '__egret_types_egret3d__/packages/engine/dist/text/bitmapFontTypes.d.ts';
/** Lays text out in a bitmap font without drawing it: its lines, where each character goes, and its size. */
export function layoutBitmapText(font: BitmapFont, text: string, options?: BitmapTextLayoutOptions): BitmapTextLayout;
/** Draws text in a bitmap font as one mesh for each page it uses, laid out again whenever what it shows changes. */
export function createBitmapText(options: BitmapTextOptions): BitmapText;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/loop.d.ts' {
export { createBrowserFrameLoop } from '__egret_types_egret3d__/packages/engine/dist/web/platform/BrowserFrameLoop.d.ts';
export type { BrowserFrameLoop, BrowserFrameLoopOptions, BrowserFrameLoopSnapshot, BrowserFrameTiming, BrowserFrameLoopState, FrameLoopEngine, FrameLoopHost } from '__egret_types_egret3d__/packages/engine/dist/web/platform/BrowserFrameLoop.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/platform/BrowserFrameLoop.d.ts' {
/** What the loop asks of an Engine: its clock's limit, time and frames. `F` is what `renderSharedFrame` takes. */
export interface FrameLoopEngine<F> {
    readonly clock: {
        readonly maxDeltaSeconds: number;
    };
    advanceTime(sourceSeconds: number): unknown;
    renderSharedFrame(options: F): unknown;
}
/** What the loop asks of a Host: how many frames it holds that it has not finished. Both shared Hosts have it. */
export interface FrameLoopHost {
    getStatus(): {
        readonly pendingFrames: number;
    };
}
/** An observational CPU sample for one browser callback. Render return is not GPU completion or presentation. */
export interface BrowserFrameTiming {
    readonly id: number;
    readonly rafTimestampMs: number;
    readonly callbackStartMs: number;
    readonly callbackEndMs: number;
    readonly updateMs: number;
    readonly decisionMs: number;
    readonly hostCheckMs: number;
    readonly prepareMs: number;
    readonly renderMs: number;
    /** CPU duration of afterFrame, present only when that callback is configured. */
    readonly afterFrameMs?: number;
    /** Observed only when the loop actually checked Host admission. */
    readonly pendingFrames?: number;
    readonly outcome: 'retained' | 'backpressure' | 'rendered' | 'retry' | 'interrupted' | 'failed';
}
/** A frame loop to run: its engine, frame and host, its update, how long a step and a catch-up may be, and its frame requests. */
export interface BrowserFrameLoopOptions<F> {
    readonly engine: FrameLoopEngine<F>;
    /** The frame to draw: its size and clear colour. A function is called for each frame that is drawn. */
    readonly frame: F | (() => F);
    /** The Host the Engine draws with. With it, a frame is skipped while the Host holds `maxPendingFrames`, instead of being refused. */
    readonly host?: FrameLoopHost;
    /** How many unfinished frames a Host takes; 2, as both shared Hosts take unless they are made with another number. */
    readonly maxPendingFrames?: number;
    /** One step of the game, called before each frame with the seconds since the step before: 0 at first, never more than `maxStepSeconds`. */
    readonly update?: (deltaSeconds: number) => void;
    /** After the update, return false to retain the frame already displayed. Time and input still advance. */
    readonly shouldRender?: () => boolean;
    /** Optional presentation-only preparation after the wanted-frame and Host admission checks. The Host may still refuse the attempt. */
    readonly beforeRender?: () => void;
    /** Synchronous presentation work at the end of each live display turn, after the primary frame decision/submission. */
    readonly afterFrame?: () => void;
    /** Opt-in bounded recovery of a failed render call, never of clock/update/preparation errors. */
    readonly renderRetry?: {
        readonly maxConsecutive: number;
        readonly shouldRetry: (error: unknown, consecutiveFailure: number) => boolean;
    };
    /** The longest step, in seconds. A tab that was hidden comes back with one step of this length. Defaults to 0.1, and is never more than the Engine's clock takes. */
    readonly maxStepSeconds?: number;
    /**
     * How much of a long gap is played back. A frame that took longer than `maxStepSeconds` is given as several
     * steps of at most that length, up to this many seconds in all, before one frame is drawn; the rest of the gap
     * is dropped. 0, the default, gives one step of the longest length, so a slow device plays slower instead of
     * jumping. A tab that comes back from being hidden still loses the time it was hidden beyond this.
     */
    readonly catchUpSeconds?: number;
    /** Opt-in CPU timings on the browser time origin. Observer exceptions do not affect the loop. */
    readonly onFrameTiming?: (sample: BrowserFrameTiming) => void;
    /** Told once of what stopped the loop. Without it the failure is thrown from the display's callback, where the console shows it. */
    readonly onError?: (error: unknown) => void;
    /** The display's frame callback and its cancellation; `requestAnimationFrame` and `cancelAnimationFrame` by default. */
    readonly requestFrame?: (callback: (milliseconds: number) => void) => number;
    readonly cancelFrame?: (handle: number) => void;
}
/** Whether a frame loop is idle, running, failed or closed. */
export type BrowserFrameLoopState = 'idle' | 'running' | 'failed' | 'closed';
/** A frame loop as it is now: its state, its steps, frames and skipped frames, its seconds and any failure. */
export interface BrowserFrameLoopSnapshot {
    readonly state: BrowserFrameLoopState;
    /** Steps taken, frames drawn, and frames skipped because the Host was busy. */
    readonly steps: number;
    readonly frames: number;
    readonly skipped: number;
    /** The seconds of game time the loop has given the Engine's clock. */
    readonly seconds: number;
    readonly failure: unknown;
    /** Number of render failures explicitly accepted for retry, present only with a configured policy. */
    readonly recoveredRenderFailures?: number;
}
/** Steps the Engine and draws a frame on each animation frame of the browser. */
export interface BrowserFrameLoop {
    readonly state: BrowserFrameLoopState;
    /** Starts, or starts again after `stop`. The time spent stopped is not played back. */
    start(): void;
    stop(): void;
    snapshot(): BrowserFrameLoopSnapshot;
    dispose(): void;
}
/**
 * The frame loop of a game in a page. On each frame the display shows, it advances the Engine's clock, which moves
 * tweens and sequences, calls `update`, and draws one frame. It keeps a step short after the page was hidden, and it
 * skips a frame, without failing, while the Host has not finished the frames it holds.
 */
export function createBrowserFrameLoop<F>(options: BrowserFrameLoopOptions<F>): BrowserFrameLoop;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/pointer.d.ts' {
export { createBrowserPointerInput } from '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserPointerInput.d.ts';
export type { PointerInput, PointerInputOptions } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInput.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserPointerInput.d.ts' {
import { bindPointerSurface } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInput.d.ts';
import type { PointerInput, PointerInputOptions } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInput.d.ts';
/** Private Play control arbitration on the existing browser pointer surface. */
export function claimBrowserPointerBegin(input: PointerInput, callback: Parameters<ReturnType<typeof bindPointerSurface>['claimBegin']>[0]): () => void;
export function wasBrowserPointerDownClaimed(event: PointerEvent): boolean;
export type { PointerCancelReason, PointerSample, PointerSession } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInput.d.ts';
/** Pointer Events adapter for the explicit connected, untransformed Canvas profile. */
export function createBrowserPointerInput(options: PointerInputOptions): PointerInput;
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/pointerInput.d.ts' {
export { screenControlFor, screenOccludersFor } from '__egret_types_egret3d__/packages/engine/dist/internal/uiControlReportState.d.ts';
import type { PointerInput, PointerInputOptions, PointerNotification, PointerSample, PointerSession } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInputTypes.d.ts';
export type { PointerInput, PointerInputOptions, PointerInputEvents, PointerNotification, PointerCancelReason, PointerContact, PointerEventKind, PointerSample, PointerSession, PointerType, PointerUpdate, PointerRouterState } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInputTypes.d.ts';
type BrowserBeginClaim = (sample: PointerSample, target: PointerNotification['target']) => PointerNotification['target'];
interface SurfaceBinding {
    readonly surface: object;
    report(cause: unknown): void;
    onClose(callback: () => void): () => void;
    begin(sample: PointerSample, claimed: () => void): PointerSession | undefined;
    claimBegin(callback: BrowserBeginClaim): () => void;
}
/** Private browser assembly authority; never exported by the optional public entry. */
export function bindPointerSurface(input: PointerInput): SurfaceBinding;
/** Pointer input for the stage: touches, mouse buttons and pens become contacts delivered to the nodes under them. */
export function createPointerInput(options: PointerInputOptions): PointerInput;
}
declare module '__egret_types_egret3d__/packages/engine/dist/internal/uiControlReportState.d.ts' {
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { PointerInput } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInputTypes.d.ts';
/** Private observation of the real engine control bindings, not another input route. */
export type ScreenControlKind = 'action' | 'range' | 'movement' | 'scroll';
/** The owner registers after it acquires its real subscriptions and removes this alongside them. */
export function trackScreenControl(input: PointerInput, target: DisplayObject, kind: ScreenControlKind, enabled: () => boolean): () => void;
/** The native screen verifier sees only the current status of controls on its own pointer surface. */
export function screenControlFor(input: PointerInput, target: DisplayObject): {
    readonly kind: ScreenControlKind;
    readonly enabled: boolean;
} | undefined;
export interface ScreenOccluderRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
export interface ScreenOccluderOptions {
    readonly name: string | (() => string);
    /** The authored painted face in the target's local coordinates, not a container's aggregate bounds. */
    readonly rect: ScreenOccluderRect | (() => ScreenOccluderRect);
}
export interface ScreenOccluder {
    dispose(): void;
}
interface OcclusionClaim {
    readonly name: string;
    readonly rect: ScreenOccluderRect;
}
/**
 * Name a genuinely painted UI face that may cover a control without taking its
 * input. The verifier observes this local rectangle in the real display tree;
 * it never changes drawing, picking, or semantic focus. Dispose the handle
 * when that face is retired. Functions permit responsive, translated faces.
 */
export function registerScreenOccluder(target: DisplayObject, options: ScreenOccluderOptions): ScreenOccluder;
/** Only the live, registered author's rectangles, retrieved by the native screen reporter. */
export function screenOccludersFor(target: DisplayObject): readonly OcclusionClaim[];
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/keyboard.d.ts' {
export { createBrowserKeyboardInput } from '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserKeyboardInput.d.ts';
export type { KeyboardSample, KeyboardCancelReason, KeyboardKeyPayload, KeyboardCancelPayload, KeyboardFocusPayload, KeyboardFocusChange, KeyboardInputOptions, KeyboardTargetOptions, KeyboardTargetRegistration, KeyboardInputSnapshot, KeyboardInputEvents, KeyboardFocusOptions, KeyboardInput } from '__egret_types_egret3d__/packages/engine/dist/input/keyboardInput.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserKeyboardInput.d.ts' {
import type { KeyboardInput, KeyboardInputOptions } from '__egret_types_egret3d__/packages/engine/dist/input/keyboardInput.d.ts';
/** Canvas-local native keyboard bridge. Canvas focus remains application-owned. */
export function createBrowserKeyboardInput(options: KeyboardInputOptions): KeyboardInput;
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/keyboardInput.d.ts' {
import type { KeyboardInput, KeyboardInputOptions } from '__egret_types_egret3d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
export type * from '__egret_types_egret3d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
interface Binding {
    readonly surface: object;
    report(cause: unknown): void;
    onClose(callback: () => void): () => void;
    onInteractive(callback: (active: boolean) => void): () => void;
}
/** Private browser binding reuses the genuine eager Engine authority. */
export function bindKeyboardSurface(input: KeyboardInput): Binding;
/** Keyboard input for the stage: key events go to the focused target, and focus moves with Tab. */
export function createKeyboardInput(options: KeyboardInputOptions): KeyboardInput;
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/keyboardInputTypes.d.ts' {
import type { DisplayObject, EventType, Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
/** One key as the host gives it: its code and key, whether it repeats, and the modifiers held. */
export interface KeyboardSample {
    readonly code: string;
    readonly key: string;
    readonly repeat?: boolean;
    readonly altKey?: boolean;
    readonly ctrlKey?: boolean;
    readonly metaKey?: boolean;
    readonly shiftKey?: boolean;
}
/** Why a held key was let go of without its key up. */
export type KeyboardCancelReason = 'focus' | 'rebind' | 'removed' | 'owner' | 'suspended' | 'dispose' | 'blur' | 'hidden' | 'pagehide' | 'error';
/** A key event and the target it went to. */
export interface KeyboardKeyPayload extends Required<KeyboardSample> {
    readonly targetId: string;
}
/** A key that was let go of without its key up, and why. */
export interface KeyboardCancelPayload extends KeyboardKeyPayload {
    readonly reason: KeyboardCancelReason;
}
/** A target that gained or lost focus, the other target, why, and whether focus is shown. */
export interface KeyboardFocusPayload {
    readonly targetId: string;
    readonly relatedId: string | undefined;
    readonly reason: string;
    readonly focusVisible: boolean;
}
/** Focus that moved: from which target to which, why, and whether it is shown. */
export interface KeyboardFocusChange {
    readonly previousId: string | undefined;
    readonly focusedId: string | undefined;
    readonly reason: string;
    readonly focusVisible: boolean;
}
/** Keyboard input to make: its engine and scope, its limits, and what is called when focus moves. */
export interface KeyboardInputOptions {
    readonly engine: Engine;
    readonly scope: Scope;
    readonly maxTargets?: number;
    readonly maxKeys?: number;
    readonly maxNodes?: number;
    readonly onFocusChange?: (change: KeyboardFocusChange) => void;
}
/** A target to register: its id, its display object, its place in Tab order and whether it is disabled. */
export interface KeyboardTargetOptions {
    readonly id: string;
    readonly target: DisplayObject;
    readonly tabIndex?: number;
    readonly disabled?: boolean;
}
/** A registered target: change it, or dispose of it to take it out. */
export interface KeyboardTargetRegistration {
    update(options: Partial<Omit<KeyboardTargetOptions, 'id'>>): void;
    dispose(): void;
}
/** Keyboard input as it is now: its state, the focused target, and the keys held. */
export interface KeyboardInputSnapshot {
    readonly state: 'active' | 'suspended' | 'closed';
    readonly focusedId: string | undefined;
    readonly focusVisible: boolean;
    readonly pressedKeys: readonly string[];
    readonly targetCount: number;
}
/** The event types keyboard input dispatches: key down and up, cancel, and focus in and out. */
export interface KeyboardInputEvents {
    readonly keyDown: EventType<KeyboardKeyPayload>;
    readonly keyUp: EventType<KeyboardKeyPayload>;
    readonly cancel: EventType<KeyboardCancelPayload>;
    readonly focusIn: EventType<KeyboardFocusPayload>;
    readonly focusOut: EventType<KeyboardFocusPayload>;
}
/** How focus is given: whether it is shown, and why it moved. */
export interface KeyboardFocusOptions {
    readonly visible?: boolean;
    readonly reason?: 'programmatic' | 'keyboard' | 'pointer';
}
/** Synchronous logical focus; text editing and IME are outside this channel. */
export interface KeyboardInput {
    readonly events: KeyboardInputEvents;
    registerTarget(options: KeyboardTargetOptions): KeyboardTargetRegistration;
    focus(id: string | undefined, options?: KeyboardFocusOptions): void;
    moveFocus(direction: 'next' | 'previous', wrap?: boolean): string | undefined;
    keyDown(sample: KeyboardSample): boolean;
    keyUp(sample: KeyboardSample): boolean;
    cancel(reason?: KeyboardCancelReason): void;
    sync(): void;
    setInteractive(value: boolean): void;
    getSnapshot(): KeyboardInputSnapshot;
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/hover.d.ts' {
export { createBrowserHoverInput } from '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserHoverInput.d.ts';
export type { BrowserHoverInputOptions, WheelPagePolicy } from '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserHoverInput.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserHoverInput.d.ts' {
import type { HoverInput, HoverInputOptions } from '__egret_types_egret3d__/packages/engine/dist/hover.d.ts';
/**
 * Whether a wheel over the canvas also scrolls the page: only when nothing consumed it, never
 * (the canvas owns the wheel), or always (the listener is passive and cannot hold the page).
 */
export type WheelPagePolicy = 'unconsumed' | 'never' | 'always';
/** Browser hover input to make: its canvas, how far a page of wheel scrolls, and what is called on an error. */
export interface BrowserHoverInputOptions extends HoverInputOptions {
    /** The canvas the Engine draws on. Its CSS rectangle is mapped to the logical width and height. */
    readonly canvas: HTMLCanvasElement;
    /** Defaults to 'unconsumed'. */
    readonly wheelPage?: WheelPagePolicy;
    /**
     * For a stage whose size changes, as one fitted with `planScreen` does when the screen turns: its size now, read for
     * each event. `width` and `height` unless given.
     */
    readonly size?: () => {
        readonly width: number;
        readonly height: number;
    };
    /**
     * Told when the adapter has stopped because a callback or an event failed. The input is closed
     * by then. Without it the failure is reported to the page as an uncaught error.
     */
    readonly onError?: (cause: unknown) => void;
}
/**
 * Hover and wheel of the page for the canvas of a started Engine, in the same connected,
 * untransformed profile as the pointer adapter. It captures no pointer and sets no style, so it
 * shares the canvas with that adapter.
 */
export function createBrowserHoverInput(options: BrowserHoverInputOptions): HoverInput;
}
declare module '__egret_types_egret3d__/packages/engine/dist/hover.d.ts' {
/** Optional hover and wheel routing: no browser listener or renderer is loaded by this entry. */
export { createHoverInput } from '__egret_types_egret3d__/packages/engine/dist/input/hoverInput.d.ts';
export type { HoverInput, HoverInputEvents, HoverInputOptions, HoverInputState, HoverLeaveReason, HoverNotification, HoverPoint, HoverPointerType, HoverSample, HoverState, HoverTransition, WheelNotification, WheelPoint, WheelSample, WheelUnit } from '__egret_types_egret3d__/packages/engine/dist/input/hoverInputTypes.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/hoverInput.d.ts' {
import type { HoverInput, HoverInputOptions } from '__egret_types_egret3d__/packages/engine/dist/input/hoverInputTypes.d.ts';
export type { HoverInput, HoverInputEvents, HoverInputOptions, HoverInputState, HoverLeaveReason, HoverNotification, HoverPoint, HoverPointerType, HoverSample, HoverState, HoverTransition, WheelNotification, WheelPoint, WheelSample, WheelUnit } from '__egret_types_egret3d__/packages/engine/dist/input/hoverInputTypes.d.ts';
/**
 * Hover and wheel routing over the display tree of a started Engine. It holds no contact: a press
 * belongs to the pointer input, and a pointer that presses stops hovering until it is released.
 */
export function createHoverInput(options: HoverInputOptions): HoverInput;
}
declare module '__egret_types_egret3d__/packages/engine/dist/input/hoverInputTypes.d.ts' {
import type { DisplayObject, EventType, Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
/** Pointers that can be over the scene without pressing it. A finger cannot. */
export type HoverPointerType = 'mouse' | 'pen';
/** Whether hover input passes input on, holds it, or has closed. */
export type HoverInputState = 'active' | 'suspended' | 'closed';
/**
 * Why a target stopped being hovered: the pointer went to another target or to none, left the
 * surface, pressed, or was cancelled by the platform; the target stopped being a possible target;
 * the mapping of the surface changed; the window or the page went away; or the input was
 * suspended, disposed or failed.
 */
export type HoverLeaveReason = 'target' | 'outside' | 'contact' | 'pointercancel' | 'owner' | 'viewport' | 'blur' | 'hidden' | 'pagehide' | 'suspended' | 'dispose' | 'error';
/** What a wheel's deltas count: pixels, lines or pages. */
export type WheelUnit = 'pixel' | 'line' | 'page';
/** A pointer moving over the surface without a press: which pointer, where and when. */
export interface HoverSample {
    readonly pointerId: number;
    readonly pointerType: HoverPointerType;
    readonly globalX: number;
    readonly globalY: number;
    readonly timestamp: number;
}
/** A retained value: sequence orders every hover and wheel observation of this input. */
export interface HoverPoint extends HoverSample {
    readonly sequence: number;
    readonly viewportRevision: number;
}
/** A point of an enter or a leave, with the other end of the movement when there is one. */
export interface HoverTransition extends HoverPoint {
    /** On an enter, what the pointer left in the same movement. On a leave, what it is going to. */
    readonly related?: DisplayObject;
}
/** A turn of a wheel: where the pointer is, how far it turned in each axis, in what unit and when. */
export interface WheelSample {
    readonly globalX: number;
    readonly globalY: number;
    readonly deltaX: number;
    readonly deltaY: number;
    readonly deltaZ?: number;
    /** What one unit of the deltas is. The host reports it; nothing is converted. */
    readonly unit: WheelUnit;
    readonly timestamp: number;
    /** The platform's zoom modifier was held, as a pinch on a trackpad also reports. */
    readonly zoom?: boolean;
}
/** A wheel sample in order, with the viewport it was taken in. */
export interface WheelPoint extends WheelSample {
    readonly sequence: number;
    readonly viewportRevision: number;
}
/** A target that a pointer entered, moved over or left, and why it left. */
export interface HoverNotification {
    readonly kind: 'enter' | 'move' | 'leave';
    readonly point: HoverPoint;
    /** On a leave, the object that is no longer hovered, even when it has left the stage. */
    readonly target: DisplayObject;
    readonly reason?: HoverLeaveReason;
    /** On an enter, what the pointer left in the same movement. On a leave, what it is going to. */
    readonly related?: DisplayObject;
}
/** A wheel turn and the target it went to, and whether that target took it. */
export interface WheelNotification {
    readonly point: WheelPoint;
    readonly target: DisplayObject | undefined;
    /** A listener on the target path prevented the default. */
    readonly consumed: boolean;
}
/** Hover input to make: its engine and scope, the surface's size, its limits, and what is called. */
export interface HoverInputOptions {
    readonly engine: Engine;
    readonly scope: Scope;
    readonly width: number;
    readonly height: number;
    readonly maxNodes?: number;
    /** Pointers that may hover at once. Defaults to 4. */
    readonly capacity?: number;
    /** Runs before the target path of each enter, move and leave. */
    readonly onHover?: (notification: HoverNotification) => void;
    /** Runs after the target path of a wheel. Returning true consumes a wheel nothing else consumed. */
    readonly onWheel?: (notification: WheelNotification) => boolean | void;
}
/** The event types hover input dispatches: enter, move, leave and wheel. */
export interface HoverInputEvents {
    readonly enter: EventType<HoverTransition>;
    readonly move: EventType<HoverPoint>;
    readonly leave: EventType<HoverTransition & {
        readonly reason: HoverLeaveReason;
    }>;
    readonly wheel: EventType<WheelPoint>;
}
/** Where a pointer hovers and the target under it. */
export interface HoverState {
    readonly point: HoverPoint;
    readonly target: DisplayObject | undefined;
}
/** Scope-owned hover and wheel routing for an explicitly supplied logical host stream. */
export interface HoverInput {
    readonly state: HoverInputState;
    readonly events: HoverInputEvents;
    readonly width: number;
    readonly height: number;
    readonly viewportRevision: number;
    /** One entry for each pointer that is over the surface, in order of arrival. */
    readonly hovers: readonly HoverState[];
    /** Where an unpressed pointer is. Returns what it is over now. */
    sample(sample: HoverSample): DisplayObject | undefined;
    leave(pointerId: number, reason: HoverLeaveReason): boolean;
    leaveAll(reason: HoverLeaveReason): void;
    /** Routes one wheel step. Returns whether it was consumed. */
    wheel(sample: WheelSample): boolean;
    /** Picks again where each pointer rests, after the scene changed under it. */
    sync(): void;
    setViewportRevision(revision: number): void;
    setInteractive(interactive: boolean): void;
    /**
     * Every enter, move and leave from now on, each after its target path has run. A failure of
     * the listener is kept from the input and from the other listeners. Returns a function that
     * removes it.
     */
    observe(listener: (notification: HoverNotification) => void): () => void;
    /**
     * Runs the listener once when the input has closed, after what was hovered has been left. A
     * listener added later runs at once. Returns a function that removes it.
     */
    onClose(listener: () => void): () => void;
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/game/BrowserStatsPanel.d.ts' {
import type { SharedRenderFrame2D } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
/** What a game knows at one frame of the display. Every part may be left out; its line then shows a dash. */
export interface BrowserStatsSample {
    /** The time of the display's frame in milliseconds; `performance.now()` unless given. */
    readonly now?: number;
    /** The frame that was drawn since the last sample, if one was. */
    readonly frame?: SharedRenderFrame2D;
    /** Frames the Host holds that it has not finished: `host.getStatus().pendingFrames`. */
    readonly pendingFrames?: number;
    /** Frames drawn and frames skipped so far, as a frame loop's `snapshot()` gives them. */
    readonly frames?: number;
    readonly skipped?: number;
    /**
     * The draw calls the Host made for its last frame, `host.getFrameDrawCalls()`: fewer than the
     * frame's commands when they are batched, more when effects need passes of their own.
     */
    readonly drawCalls?: number;
}
/** The numbers the panel shows, as of its last refresh. */
export interface BrowserStatsSnapshot {
    /** Frames of the display a second, and the longest time between two of them, in milliseconds, since the refresh before. */
    readonly fps: number;
    readonly longestFrameMs: number;
    /** Of the last frame drawn: its commands, the triangles they draw, its different geometries and its pages. */
    readonly commands: number;
    readonly triangles: number;
    readonly geometries: number;
    readonly pages: number;
    readonly pendingFrames: number;
    readonly frames: number;
    readonly skipped: number;
    /** The draw calls the Host made for the last frame, or 0 when they were not given. */
    readonly drawCalls: number;
}
/** A stats panel to make: the canvas it sits over, its label, and how often it updates. */
export interface BrowserStatsPanelOptions {
    /** The canvas the panel lies over: it is placed at the canvas's top left corner. */
    readonly canvas: HTMLCanvasElement;
    /** A line at the top of the panel, such as the backend's name. */
    readonly label?: string;
    /** How often the text changes, in milliseconds. 500 unless given; at least 100. */
    readonly intervalMs?: number;
}
/** A panel over the canvas showing frame rate and frame times: sample each frame. */
export interface BrowserStatsPanel {
    /** The panel's element, a child of the page's body. */
    readonly element: HTMLElement;
    /** Called once for each frame of the display. */
    sample(sample?: BrowserStatsSample): void;
    snapshot(): BrowserStatsSnapshot;
    /** Removes the panel from the page. */
    dispose(): void;
}
/** Puts a panel over the canvas that shows frame rate and frame times. */
export function createBrowserStatsPanel(options: BrowserStatsPanelOptions): BrowserStatsPanel;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/webgl2.d.ts' {
export { createSharedWebGL2Host } from '__egret_types_egret3d__/packages/engine/dist/web/webgl2/WebGL2Host.d.ts';
export type { SharedWebGL2HostOptions, SharedWebGL2PageBatching } from '__egret_types_egret3d__/packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts';
export type { SharedWebGL2Host, SharedLayerWebGL2Host, SharedWebGL2Layer2D, SharedWebGL2LayerEffect2D, SharedWebGL2LayerPlacement2D, SharedWebGL2LayerStatus, SharedWebGL2HostStatus, SharedWebGL2Readback, WebGL2HostState, WebGL2HostErrorCode, WebGL2HostFailure, WebGL2HostDiagnostic, WebGL2HostStatus } from '__egret_types_egret3d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts';
export type { SharedWebGL2FrameTiming, SharedWebGL2TimingPhase, SharedWebGL2TimingSample, SharedWebGL2StartupTiming } from '__egret_types_egret3d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts';
export type { SharedDeviceSessionState, SharedDeviceSessionStatus, SharedHostResourceStatus } from '__egret_types_egret3d__/packages/engine/dist/web/shared/sharedDeviceSession.d.ts';
export type { SharedFrameUploadOptions, SharedFrameUploadReady, SharedFrameSubmission, SharedFrameUpload } from '__egret_types_egret3d__/packages/engine/dist/web/shared/sharedFrameUpload.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/webgl2/WebGL2Host.d.ts' {
import type { SharedWebGL2HostOptions } from '__egret_types_egret3d__/packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts';
import type { SharedLayerWebGL2Host } from '__egret_types_egret3d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts';
/** Explicit compatibility backend; the Engine retains the original shared-frame contract. */
export function createSharedWebGL2Host(options: SharedWebGL2HostOptions): SharedLayerWebGL2Host;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts' {
import type { SharedPreparationOptions2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
import type { SharedStorageLimits2D } from '__egret_types_egret3d__/packages/engine/dist/web/shared/sharedSubmissionStorage2D.d.ts';
import type { WebGL2HostDiagnostic } from '__egret_types_egret3d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts';
/** Same-page batches still merge. The single-page path omits the multi-page program completely. */
export type SharedWebGL2PageBatching = 'multi-page' | 'single-page';
export interface SharedWebGL2Configuration extends SharedPreparationOptions2D, SharedStorageLimits2D {
    /** Distinct regions one frame may name; at most the profile's 4,096. */
    readonly maxFrameRegions: number;
    /** Bytes of distinct pages one frame may name; at most the profile's 64 MiB. */
    readonly maxFramePageBytes: number;
    /** Bytes of page textures kept ready between frames; at most 128 MiB. */
    readonly maxReadyPageBytes: number;
    readonly maxBackingPixels: number;
    readonly enableReadback: boolean;
    readonly enableEffects: boolean;
    readonly outputAlpha: 'premultiplied' | 'opaque';
    readonly restoreTimeoutMs: number;
    /** Where translucent draws mix: `linear` light (the default) or the stored `srgb` codes, as a 2D canvas does. */
    readonly blendSpace: 'linear' | 'srgb';
    readonly pageBatching: SharedWebGL2PageBatching;
    /** Retain the default drawing buffer between presentations. Defaults to false. */
    readonly preserveDrawingBuffer: boolean;
    /** Retain the first admitted canvas backing, while rendering logical frame sizes to a working texture. */
    readonly presentationResize: 'direct' | 'stable';
    /** Prepare kept-layer composition programs at startup and on restore. Defaults to false. */
    readonly prepareLayerPrograms: boolean;
    /**
     * How sampled 2D draws read page textures: `'exact'` (the default) fetches integer texels and decodes sRGB in the
     * shader; `'hardware'` stores pages as `SRGB8_ALPHA8` and filters with the GPU texture unit.
     */
    readonly sampling: 'exact' | 'hardware';
}
/** A shared WebGL2 host to make: its canvas, what it reports to, and whether it measures frames. */
export interface SharedWebGL2HostOptions extends Partial<SharedWebGL2Configuration> {
    readonly canvas: HTMLCanvasElement;
    readonly onDiagnostic?: (diagnostic: WebGL2HostDiagnostic) => unknown;
    /** Collect bounded CPU elapsed timings for shared frames. Defaults to false. */
    readonly measureSharedFrames?: boolean;
}
/** Capture all successful reads before semantics; preserve the first thrown getter value. */
export function admitSharedWebGL2Options(input: SharedWebGL2HostOptions): {
    surface: HTMLCanvasElement;
    configuration: SharedWebGL2Configuration;
    callback: ((diagnostic: WebGL2HostDiagnostic) => unknown) | undefined;
    measureSharedFrames: boolean;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts' {
import type { PreparedEffects2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/sharedEffects2D.d.ts';
import type { SharedRenderFrame2D, SharedRenderCommand2D, SharedMaterial2D, SharedRegion2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import { TexturedPreparationBudget2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/texturedPreparationBudget2D.d.ts';
import type { TexturedPreparationLimits2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/texturedPreparationBudget2D.d.ts';
import type { RetainedSharedDraw2D, SharedPreparationRetention2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/sharedPreparationRetention2D.d.ts';
import { type SharedContainedQuad2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/sharedContainedQuad2D.d.ts';
export class SharedPreparationError extends Error {
    readonly reason: 'frame' | 'profile' | 'precision' | 'budget';
    constructor(reason: 'frame' | 'profile' | 'precision' | 'budget');
}
export function sharedFailure(reason: SharedPreparationError['reason']): never;
export interface SharedPoint2D {
    readonly x: number;
    readonly y: number;
    readonly u: number;
    readonly v: number;
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly a: number;
    readonly dr: number;
    readonly dg: number;
    readonly db: number;
}
export type SharedDrawCommand2D = Exclude<SharedRenderCommand2D, {
    kind: 'barrier';
}>;
export interface PreparedSharedDraw2D {
    readonly kind: 'draw';
    readonly command: SharedDrawCommand2D;
    readonly material: SharedMaterial2D;
    readonly region: SharedRegion2D | undefined;
    readonly pageIndex: number | undefined;
    readonly polygons: readonly (readonly SharedPoint2D[])[];
    readonly vertexReservation: number;
}
export interface PreparedSharedBarrier2D {
    readonly kind: 'barrier';
    readonly ordinal: number;
    readonly occurrenceId: number;
}
class PreparedContainedQuad2D implements PreparedSharedDraw2D {
    #private;
    readonly command: SharedDrawCommand2D;
    readonly material: SharedMaterial2D;
    readonly region: SharedRegion2D | undefined;
    readonly pageIndex: number | undefined;
    readonly kind = "draw";
    readonly vertexReservation = 6;
    constructor(issuer: symbol, command: SharedDrawCommand2D, material: SharedMaterial2D, region: SharedRegion2D | undefined, pageIndex: number | undefined, quad: SharedContainedQuad2D);
    get polygons(): PreparedSharedDraw2D['polygons'];
    static has(draw: PreparedSharedDraw2D): boolean;
    static write(draw: PreparedSharedDraw2D, rows: Float32Array<ArrayBuffer>, offset: number, slot: number, opacity: number): void;
}
export const isPreparedContainedQuad: typeof PreparedContainedQuad2D.has;
export const writePreparedContainedQuad: typeof PreparedContainedQuad2D.write;
export type PreparedSharedEntry2D = PreparedSharedDraw2D | PreparedSharedBarrier2D;
/** What one shared frame may hold at most, whatever a Host is configured to admit. */
export const SHARED_FRAME_REGIONS_2D = 4096, SHARED_FRAME_PAGE_BYTES_2D = 67108864;
/** A Host option may lower the two frame ceilings; an absent one leaves the profile's own. */
export interface SharedPreparationOptions2D extends TexturedPreparationLimits2D {
    readonly enableEffects?: boolean;
    readonly pixelRatio: number;
    readonly maxCommands: number;
    readonly maxClipRectangles: number;
    readonly maxFrameGeometryBytes: number;
    readonly maxFrameRegions?: number;
    readonly maxFramePageBytes?: number;
}
/**
 * `retention` is the Host's kept draws, when the frame was prepared with them, and `retained` names for each
 * entry the kept draw that packing may take its rows from or give them to.
 */
export interface PreparedSharedFrame2D {
    readonly effects: PreparedEffects2D;
    readonly frame: SharedRenderFrame2D;
    readonly width: number;
    readonly height: number;
    readonly entries: readonly PreparedSharedEntry2D[];
    readonly budget: TexturedPreparationBudget2D;
    readonly geometryBytes: number;
    readonly pageBytes: number;
    /** For each page of the frame, how many levels it is uploaded with: 1, or all of them when a draw samples its smaller copies. */
    readonly pageLevels: readonly number[];
    readonly upload: number;
    readonly retention?: SharedPreparationRetention2D;
    readonly retained?: readonly (RetainedSharedDraw2D | undefined)[];
}
/** What address qualification reads of a draw: the same for each of its corners, so it is found once a draw. */
export interface SharedUVDomain2D {
    readonly width: number;
    readonly height: number;
    readonly limit: number;
}
/** Undefined for a draw without a page, whose corners are not qualified. */
export function sharedUVDomain(draw: Pick<PreparedSharedDraw2D, 'region' | 'material' | 'pageIndex'>, frame: SharedRenderFrame2D): SharedUVDomain2D | undefined;
/** Check one corner using the resolved draw domain and f32 preparation without clamping or wrapping authored UVs. */
export function qualifySharedUVIn(pointU: number, pointV: number, domain: SharedUVDomain2D): void;
/**
 * Authentic completion is checked by Host; this helper still defends all table references. With `retention`,
 * a draw whose every input is the same as in the last frame takes the geometry kept for it, once the charges
 * recorded with that geometry fit what is left of the budget; any other draw is prepared here and kept.
 * The frame's tables, every command's own numbers and every frame-wide charge are checked for every frame.
 */
export function prepareSharedDraws2D(frame: SharedRenderFrame2D, width: number, height: number, options: SharedPreparationOptions2D, retention?: SharedPreparationRetention2D, engineOwned?: boolean): PreparedSharedFrame2D;
/**
 * The backing pixels a Host draws a frame into at its pixel ratio, or undefined when either side is not a positive
 * 32-bit extent or the area passes the Host's limit.
 */
export function sharedBackingExtent2D(frame: {
    readonly width: number;
    readonly height: number;
}, pixelRatio: number, maxBackingPixels: number): {
    readonly width: number;
    readonly height: number;
} | undefined;
/** The browser Host consumes these private representations synchronously during submission. */
export function prepareSharedDrawsForSubmission2D(frame: SharedRenderFrame2D, width: number, height: number, options: SharedPreparationOptions2D, retention?: SharedPreparationRetention2D): PreparedSharedFrame2D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/sharedEffects2D.d.ts' {
import type { SharedRenderFrame2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** A schedule contains no native handles and borrows only immutable captured data. */
/** `spread` is the radius in backing pixels of a glow or outline, whose alpha a pass spreads into the group's scratch target, or -1 for neither. */
export interface PreparedEffect2D {
    readonly enter: number;
    readonly exit: number;
    readonly depth: number;
    readonly maskPageIndex: number | undefined;
    readonly radius: number;
    readonly spread: number;
    readonly uniform: Float32Array<ArrayBuffer>;
}
/** The bytes of one group's uniform: 36 vectors of four floats. */
export const EFFECT_UNIFORM_BYTES = 576;
export interface PreparedEffects2D {
    readonly groups: readonly PreparedEffect2D[];
    readonly depth: number;
    readonly targetCount: number;
    readonly uniformBytes: number;
}
/** All admission precedes target/buffer allocation. Clips execute at group composition. */
export function prepareEffects2D(frame: SharedRenderFrame2D, ratio: number, enabled: boolean): PreparedEffects2D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/texturedPreparationBudget2D.d.ts' {
import type { PreparedStageCost2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/prepareRectangles2D.d.ts';
import type { PreparationBudget2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/prepareRectangles2D.d.ts';
export interface TexturedPreparationLimits2D {
    readonly maxSourceTriangles: number;
    readonly maxPreparedVertices: number;
    readonly maxClipEdgeTests: number;
    readonly maxTupleComparisons: number;
}
export interface TexturedPreparationSnapshot2D {
    readonly sourceTrianglesCharged: number;
    readonly preparedVerticesCharged: number;
    readonly predicatesCharged: number;
    readonly tupleComparisonsCharged: number;
}
/** One private frame ledger is shared by preparation and represented packing. */
export class TexturedPreparationBudget2D implements PreparationBudget2D {
    #private;
    constructor(limits: TexturedPreparationLimits2D);
    admitSourceTriangles(count: number): void;
    admitPreparedVertices(count: number): void;
    admitPredicate(): void;
    admitTupleComparison(): void;
    /** The three charges a stage replays, as they stand; a stage's cost is their difference across it. */
    get preparedVerticesCharged(): number;
    get predicatesCharged(): number;
    get tupleComparisonsCharged(): number;
    /** A rejected replay changes no dimension; the original stage then decides its first error. */
    tryReplayStageCost(cost: PreparedStageCost2D): boolean;
    snapshot(): Readonly<TexturedPreparationSnapshot2D>;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/prepareRectangles2D.d.ts' {
import type { ClipRectangle2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
export interface PreparedPoint2D {
    readonly x: number;
    readonly y: number;
}
/** Private structural seam; the opted-in dispatcher supplies one first-party ledger. */
export interface PreparationBudget2D {
    admitPreparedVertices(count: number): void;
    admitPredicate(): void;
    tryReplayStageCost?(cost: PreparedStageCost2D): boolean;
}
/** Private polygon policy; omission retains the legacy XY cache and corner limit. */
export interface PolygonClipPolicy2D<P extends PreparedPoint2D> {
    readonly maxCorners: number;
    before(first: P, second: P): boolean;
    sameTuple(first: P, second: P): boolean;
    assertAppend(currentLength: number): void;
}
/** What a clip already prepared in this call would have cost; replaying it charges the same budget. */
export interface PreparedStageCost2D {
    readonly preparedVertices: number;
    readonly predicates: number;
    readonly tupleComparisons: number;
}
export interface RectanglePreparationOptions {
    readonly pixelRatio: number;
    readonly maxPreparedVertices: number;
    readonly maxClipEdgeTests: number;
}
interface ClipRectanglePreparationEntry2D {
    readonly polygon: readonly PreparedPoint2D[];
    readonly predicates: number;
}
interface ContainedClipStackBounds2D {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly count: number;
}
/** Call-local scratch supplied only by the opted-in ordinary TEXTURED dispatcher. */
export interface ClipRectanglePreparationContext2D {
    readonly options: RectanglePreparationOptions;
    readonly budget: PreparationBudget2D;
    active: boolean;
    entries: Map<ClipRectangle2D, ClipRectanglePreparationEntry2D> | undefined;
}
/** Drop all clip references before packing, including on an original preparation failure. */
export function clearClipRectangleContext2D(context: ClipRectanglePreparationContext2D | undefined): void;
/** Adapter-owned mapping keeps these numeric errors private to preparation. */
export class GeometryPreparationError extends Error {
    readonly reason: 'range' | 'precision' | 'budget';
    constructor(reason: 'range' | 'precision' | 'budget', cause?: unknown);
}
export const POLYGON_LIMIT = 1024;
export function coordinate(value: number): number;
export function same(a: PreparedPoint2D, b: PreparedPoint2D): boolean;
export function before(a: PreparedPoint2D, b: PreparedPoint2D): boolean;
export class Preparation {
    private readonly options;
    private readonly budget?;
    private readonly containedClipping;
    edgeTests: number;
    private readonly reuseContainedSubjects;
    constructor(options: RectanglePreparationOptions, budget?: PreparationBudget2D | undefined, containedClipping?: boolean, clipContext?: ClipRectanglePreparationContext2D);
    private determinant;
    /**
     * The output of a real cut has qualified attributes. For a strict triangle or
     * quadrilateral, equal nonzero cyclic turns prove that every corner is distinct.
     * Replay the exact original comparisons and turns before accepting that proof.
     */
    tryFinishClippedMesh<P extends PreparedPoint2D>(points: P[]): P[] | undefined;
    /** Intersect only already qualified canonical clip bounds, with the viewport last. */
    containedClipStackBounds(clips: readonly (readonly PreparedPoint2D[])[], viewport: readonly PreparedPoint2D[], minimumClips?: number): ContainedClipStackBounds2D | undefined;
    /** Charge a wholly contained stack at once without merging any actual cuts. */
    tryContainedClipStack(subject: readonly PreparedPoint2D[], bounds: ContainedClipStackBounds2D | undefined, normalization: 'rectangle' | 'image' | 'mesh'): boolean;
    /** Pay a consecutive run of mesh half-planes proved to contain the current polygon. */
    tryReplayContainedMeshEdges(corners: number, edges: number): boolean;
    /** Only the ordinary TEXTURED Host enables this for its own normalized polygons and ledger. */
    tryContainedClip<P extends PreparedPoint2D>(subject: P[], clip: readonly PreparedPoint2D[], normalization: 'rectangle' | 'image' | 'mesh'): P[] | undefined;
    /** Known first-party normalization may skip one unchanged canonical half-plane. */
    tryContainedEdge<P extends PreparedPoint2D>(subject: P[], clip: readonly PreparedPoint2D[], edge: number, normalization: 'rectangle' | 'image' | 'mesh'): P[] | undefined;
    /** Use exact comparisons for the classification stage of an owned axis edge. */
    classifyOwnedAxisEdge(subject: readonly PreparedPoint2D[], a: PreparedPoint2D, b: PreparedPoint2D): number[] | undefined;
    sign(a: PreparedPoint2D, b: PreparedPoint2D, c: PreparedPoint2D): number;
    normalize(input: readonly PreparedPoint2D[]): PreparedPoint2D[];
    corners(input: ClipRectangle2D): PreparedPoint2D[];
    rectangle(input: ClipRectangle2D): PreparedPoint2D[];
    /** Reuse only successful first-party clip rectangles, never the subject or viewport. */
    clipRectangle(input: ClipRectangle2D, context?: ClipRectanglePreparationContext2D): readonly PreparedPoint2D[];
    crossing<P extends PreparedPoint2D>(a: PreparedPoint2D, b: PreparedPoint2D, first: P, second: P, attach: CrossingAttributes<P>, policy?: PolygonClipPolicy2D<P>): P;
    intersect(subject: PreparedPoint2D[], clip: readonly PreparedPoint2D[], normalized?: boolean): PreparedPoint2D[];
}
/** Policy wrappers keep their collinear/duplicate rules; this finish preserves sign order and full points. */
export function finishPolygonWinding2D<P extends PreparedPoint2D>(preparation: Preparation, points: P[]): P[];
export type CrossingAttributes<P extends PreparedPoint2D> = (p: P, q: P, weight: number, complementary: boolean, x: number, y: number) => P;
/** Shared traversal preserves determinant order; callers own attribute normalization. */
export function clipPolygon2D<P extends PreparedPoint2D>(preparation: Preparation, subject: P[], clip: readonly PreparedPoint2D[], normalize: (preparation: Preparation, input: P[]) => P[], attach: CrossingAttributes<P>, policy?: PolygonClipPolicy2D<P>, normalization?: 'rectangle' | 'image' | 'mesh', onlyEdge?: number): P[];
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/sharedPreparationRetention2D.d.ts' {
import type { ImageData2D, SharedGeometry2D, SharedMaterial2D, SharedRegion2D, TexturedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { PreparedStageCost2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/prepareRectangles2D.d.ts';
import type { PreparedSharedDraw2D, SharedDrawCommand2D, SharedPoint2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
import type { PackedSharedDraw2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/packSharedDraws2D.d.ts';
/**
 * What one Host keeps of the last frame it prepared, so that a draw which is the same in the next frame is
 * not clipped and packed again, and a batch that takes the same draws is not joined again: only the rows of
 * its draws that changed are written. A kept result is used only for a draw whose every input is the same
 * value, and only after its recorded charges fit the frame's budget, so a frame prepared with kept results
 * has the same geometry, rows, batches, charges and refusals as one prepared without them.
 *
 * The limits are logical: a record counts 32 bytes and 8 for each field, an array 24 and 8 for each element,
 * a typed array its byte length, and every kept draw 256 for itself. A frame the largest limits admit keeps
 * less than the byte limit; a Host is given no other.
 */
export const SHARED_RETAINED_DRAWS_2D = 65536, SHARED_RETAINED_BYTES_2D = 50331648;
type Geometry = TexturedGeometry2D | SharedGeometry2D;
/**
 * One draw of the last frame. `polygons` is absent in a draw that changed twice running; it is kept again once it rests.
 * `prepared` is the record preparation gave for the draw, and `rested` says that the frame being prepared was given
 * that same record again. `packed` is the packed record of a draw that rested; its rows are `rows`.
 */
export interface RetainedSharedDraw2D {
    command: SharedDrawCommand2D;
    material: SharedMaterial2D;
    region: SharedRegion2D | undefined;
    page: ImageData2D | undefined;
    geometry: Geometry | undefined;
    polygons: readonly (readonly SharedPoint2D[])[] | undefined;
    vertexReservation: number;
    geometryCost: PreparedStageCost2D | undefined;
    rows: Float32Array<ArrayBuffer> | undefined;
    vertexCount: number;
    rowsCost: PreparedStageCost2D | undefined;
    prepared: PreparedSharedDraw2D | undefined;
    rested: boolean;
    packed: PackedSharedDraw2D | undefined;
    changes: number;
    bytes: number;
    frame: number;
}
/**
 * A batch joined out of several draws: the place in the frame of its first draw, what is held of each draw in
 * order, and the draw that joins them. `lengths` are the numbers of f32 values each draw has in the rows of
 * `joined`, one draw after another, and `pages` their pages, -1 for none. `members` holds the packed record of
 * a draw only where that keeps nothing else alive; the first is always a record, which may stand for the draw's.
 * The batches of a later frame write all of these: see `prepareSharedBatches2D`.
 */
export interface RetainedSharedBatch2D {
    readonly ordinal: number;
    readonly members: (PackedSharedDraw2D | undefined)[];
    readonly lengths: Uint32Array<ArrayBuffer>;
    readonly pages: Int32Array<ArrayBuffer>;
    joined: PackedSharedDraw2D;
    readonly bytes: number;
}
export class SharedPreparationRetention2D {
    #private;
    /** `maxBytes` may only lower the limit on what is kept. */
    constructor(maxBytes?: number);
    /** The logical bytes and the draws kept now. */
    get bytes(): number;
    /** The batches kept now. */
    get batches(): number;
    get draws(): number;
    /** Everything kept is dropped; a frame being prepared keeps nothing. */
    clear(): void;
    /** Starts a frame. Results kept for another size, pixel ratio or set of limits are dropped first. */
    begin(commands: number, width: number, height: number, ratio: number, options: object): void;
    /**
     * The kept draw that has every input of this one, if the last frame had it at this place or up to two places
     * to either side of where the draw before it was found, so that a draw or two added or removed do not part
     * every later draw from its result. After eight draws running that were not found, only this place is
     * looked at until one is found again: a frame in which everything changed is not searched in vain.
     * A kept draw answers one draw of a frame.
     */
    find(ordinal: number, command: SharedDrawCommand2D, material: SharedMaterial2D, region: SharedRegion2D | undefined, page: ImageData2D | undefined, geometry: Geometry | undefined): RetainedSharedDraw2D | undefined;
    /**
     * The record the last frame was given for a kept draw, to be given again: while the command is the same
     * object and the draw's page has the same place among the frame's pages. Then the draw has rested.
     */
    rest(entry: RetainedSharedDraw2D, command: SharedDrawCommand2D, pageIndex: number | undefined): PreparedSharedDraw2D | undefined;
    /** The new record of a kept draw that did not rest. A packed record kept for its old one is dropped. */
    give(entry: RetainedSharedDraw2D, prepared: PreparedSharedDraw2D): void;
    /** A kept draw found for this frame stays kept, under the records of this frame. */
    carry(ordinal: number, entry: RetainedSharedDraw2D, command: SharedDrawCommand2D, region: SharedRegion2D | undefined): void;
    /**
     * Keeps the geometry a draw of this frame was just given, with the three charges it was given, and the record
     * `prepared` that holds it. `found` is
     * the kept draw with the same inputs, when there was one without geometry. A draw whose place held another
     * draw twice running is kept without its geometry until it is found the same once; a record without
     * geometry that stood at its place is written over, so a draw that changes in every frame allocates nothing here.
     */
    keep(ordinal: number, found: RetainedSharedDraw2D | undefined, command: SharedDrawCommand2D, material: SharedMaterial2D, region: SharedRegion2D | undefined, page: ImageData2D | undefined, geometry: Geometry | undefined, prepared: PreparedSharedDraw2D, preparedVertices: number, predicates: number, tupleComparisons: number): RetainedSharedDraw2D | undefined;
    /** The geometry of the frame is complete: what it kept replaces what was kept before. */
    commit(): void;
    /** A frame that did not complete its geometry leaves what was kept before as it was. */
    abandon(): void;
    /** Keeps a copy of the rows a kept draw was just given, while there is room. */
    keepRows(entry: RetainedSharedDraw2D, rows: Float32Array<ArrayBuffer>, vertexCount: number, cost: PreparedStageCost2D): void;
    /**
     * Keeps the packed record of a draw that rested, while there is room. The rows of the record become the
     * kept rows of the draw: they are the same rows, with the place of the region and the opacity of this frame.
     */
    keepPacked(entry: RetainedSharedDraw2D, packed: PackedSharedDraw2D): boolean;
    /** Starts the batches of a frame. Until they are complete, the batches kept before stay kept. */
    beginBatches(): void;
    /** The kept batch whose first draw was at this place in its frame. */
    findBatch(ordinal: number): RetainedSharedBatch2D | undefined;
    /** A kept batch that is a batch of this frame stays kept. */
    carryBatch(batch: RetainedSharedBatch2D): void;
    /** Whether there is room to keep a batch of this many draws with these joined rows. */
    roomForBatch(draws: number, joinedBytes: number): boolean;
    /** Keeps a batch this frame joined. The caller has asked whether there is room. */
    keepBatch(members: (PackedSharedDraw2D | undefined)[], lengths: Uint32Array<ArrayBuffer>, pages: Int32Array<ArrayBuffer>, joined: PackedSharedDraw2D): void;
    /** The batches of the frame are complete: what it kept replaces what was kept before. */
    commitBatches(): void;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/packSharedDraws2D.d.ts' {
import type { PreparedSharedDraw2D, PreparedSharedFrame2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
/**
 * `regionWindow` is the window of the region table this draw's region is in, or -1 for a draw without a region.
 * `pages` are the pages of the frame the draw samples, in the order of the texture units that hold them: the
 * one page of a draw as it is packed, up to eight for a batch, none for a draw without a region.
 * Nothing of a record is written once it is given, except the rows of a batch a Host keeps between frames:
 * see `prepareSharedBatches2D`. Draws next to each other may share one `uniform`, and one `pages`.
 */
export interface PackedSharedDraw2D {
    readonly prepared: PreparedSharedDraw2D;
    readonly data: Float32Array<ArrayBuffer>;
    readonly vertexCount: number;
    readonly uniform: Uint8Array<ArrayBuffer>;
    readonly regionWindow: number;
    readonly pages: readonly number[];
}
export type PackedSharedEntry2D = PackedSharedDraw2D | {
    readonly barrier: true;
    readonly ordinal: number;
};
/**
 * One vertex is thirteen f32 values: x y u v r g b a dr dg db slot opacity. `slot` is the place of the
 * draw's region in its window of the region table, and `opacity` the opacity of the draw; both are the
 * same at every vertex of a draw, so that draws which differ only in them share a batch.
 */
export const SHARED_VERTEX_BYTES_2D = 52;
/**
 * The region table holds twelve u32 values for every region of a frame, in frame order: logical width and
 * height, trim x and y; content width and height, packed x and y; quarter turn, the index of the region's
 * page in the frame, and the width and height of that page. A draw reads it through a window of 341
 * consecutive regions, the most that fit the 16,384 bytes every WebGL2 context gives one uniform block.
 */
export const SHARED_REGION_WINDOW_2D = 341, SHARED_REGION_WINDOW_BYTES_2D = 16368;
/**
 * A batch samples at most this many pages. Words 12 to 19 of its block name them: the word of a texture
 * unit is the index in the frame of the page that unit holds, and 0xffffffff for a unit that holds none.
 * A vertex finds its page's unit by the page index in its region's row of the region table.
 */
export const SHARED_BATCH_PAGES_2D = 8, SHARED_NO_PAGE_2D = 4294967295;
/** The region table of one frame. Every region is written, whether or not a draw of the frame uses it. */
export function packSharedRegions2D(frame: PreparedSharedFrame2D['frame']): Uint32Array<ArrayBuffer>;
/**
 * Backing coordinates stay backing coordinates until the fixed vertex shader. A draw whose geometry was kept
 * from the last frame takes the rows kept with it, once the charges recorded with those rows fit: the rows of
 * a draw depend on its geometry alone, except the place of its region and its opacity, which are written anew.
 * A kept draw that rested, whose record preparation gave again, is packed once and its packed record kept:
 * the next frame is given that record, while the draw goes on resting, for the charges alone.
 */
export function packSharedDraws2D(prepared: PreparedSharedFrame2D): PackedSharedEntry2D[];
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/sharedContainedQuad2D.d.ts' {
import type { SharedPoint2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
/** A placed, unclipped solid-colour quad with the ordinary four unit UV corners. */
export interface SharedContainedQuad2D {
    readonly x0: number;
    readonly x1: number;
    readonly y0: number;
    readonly y1: number;
    readonly reversed: boolean;
    readonly red: number;
    readonly green: number;
    readonly blue: number;
    readonly alpha: number;
}
/** The general polygon representation is needed only by a caller that actually retains or inspects it. */
export function expandSharedContainedQuad2D(quad: SharedContainedQuad2D): SharedPoint2D[][];
/** Writes the same two positively oriented represented triangles as the generic polygon fan. */
export function writeSharedContainedQuad2D(quad: SharedContainedQuad2D, rows: Float32Array<ArrayBuffer>, offset: number, slot: number, opacity: number): void;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/shared/sharedSubmissionStorage2D.d.ts' {
import type { PreparedSharedFrame2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
import type { SharedPageCopyDiagnostics2D } from '__egret_types_egret3d__/packages/engine/dist/rendering/sharedColor2D.d.ts';
import type { ProjectionPlan2D } from '__egret_types_egret3d__/packages/engine/dist/web/shared/imageProjections2D.d.ts';
/** Private logical limits; native capabilities remain in each concrete wrapper. */
export interface SharedStorageLimits2D {
    readonly maxUploadBytes: number;
    readonly maxPendingUploadBytes: number;
    readonly maxPendingFrames: number;
    readonly maxReadbackBytes: number;
    readonly maxPendingGeometryBytes: number;
    /** Absent in a caller that predates the option: the profile's own 64 MiB. */
    readonly maxFramePageBytes?: number;
}
export class SharedStorageError2D extends Error {
    readonly reason: 'budget' | 'device' | 'backpressure' | 'serial';
    constructor(reason: 'budget' | 'device' | 'backpressure' | 'serial');
}
export interface SharedOwnerSnapshot2D {
    readonly pendingFrames: number;
    readonly pendingUploadBytes: number;
    readonly pendingReadbackBytes: number;
    readonly pendingTextureBytes: number;
    readonly pendingGeometryBytes: number;
    readonly pendingColorBytes: number;
    readonly pendingCanonicalBytes: number;
    readonly serial: number;
}
export interface SharedStorageFees2D {
    readonly prepared: PreparedSharedFrame2D;
    readonly options: SharedStorageLimits2D;
    readonly upload: number;
    readonly colorBytes: number;
    readonly effectBytes: number;
}
/** Concrete amounts authored by the backend after the shared logical fee check. */
export interface SharedReadbackLayout2D {
    readonly rowPitch: number;
    readonly staging: number;
    readonly output: number;
}
export interface SharedStoragePlan2D extends SharedStorageFees2D, SharedReadbackLayout2D {
}
export interface SharedSubmissionStorage2D extends SharedStoragePlan2D {
    readonly projectionPlan: ProjectionPlan2D;
}
/** Joint logical fees precede readback layout, native limits, pending checks and payloads. */
export function planSharedStorageFees2D(prepared: PreparedSharedFrame2D, options: SharedStorageLimits2D): SharedStorageFees2D;
/** No allocator or callback is accepted; the caller supplies its already computed layout. */
export function withSharedReadbackLayout2D(fees: SharedStorageFees2D, layout: SharedReadbackLayout2D): SharedStoragePlan2D;
export function checkSharedCapacity2D(storage: SharedStoragePlan2D, owner: SharedOwnerSnapshot2D, canonicalBytes?: number, sourceCopy?: number): void;
/** Only current READY identities authorize omitted whole-page copies. */
export function materializeSharedPages2D(storage: SharedSubmissionStorage2D, cold: ReadonlySet<number>, owner: SharedOwnerSnapshot2D, diagnostics?: SharedPageCopyDiagnostics2D): {
    projections: (Uint8Array<ArrayBuffer> | undefined)[];
    canonicalBytes: number;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/sharedColor2D.d.ts' {
import type { ImageData2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** Selected sRGB transfer. Alpha and tint coefficients are never gamma converted. */
export function decodeSharedSRGB(value: number): number;
/** The linear-light value of an sRGB byte, from the written table: the same number in every JavaScript engine. */
export function decodeSharedSRGBByte(code: number): number;
/** The recipe and target a frame records for each blend space. */
export const SHARED_BLEND_RECIPES_2D: Readonly<{
    linear: Readonly<{
        readonly colorRecipe: 'egret.linear-srgb-pma/1';
        readonly targetRepresentation: 'egret.srgb-pma8-target/1';
    }>;
    srgb: Readonly<{
        readonly colorRecipe: 'egret.srgb-pma/1';
        readonly targetRepresentation: 'egret.encoded-srgb-pma8-target/1';
    }>;
}>;
/** The blend space of a frame whose recipe and target agree, or undefined. */
export function sharedBlendSpace2D(frame: {
    readonly colorRecipe: string;
    readonly targetRepresentation: string;
}): 'linear' | 'srgb' | undefined;
/**
 * Why a Host refuses a frame for its blend space and output alpha: `profile` when the frame was made for another
 * target, `invalid` when an opaque frame clears to less than full alpha, or undefined when it draws the frame.
 */
export function sharedFrameProfileRefusal2D(frame: {
    readonly colorRecipe: string;
    readonly targetRepresentation: string;
    readonly outputAlpha: string;
    readonly outputRepresentation: string;
    readonly clearAlpha: number;
}, blendSpace: 'linear' | 'srgb', outputAlpha: 'premultiplied' | 'opaque'): 'profile' | 'invalid' | undefined;
/**
 * The 0-to-1 value a target of the blend space holds for a channel byte of a colour: its linear light, or the
 * byte as it is written in a target that mixes the codes.
 */
export function sharedTargetChannel2D(space: 'linear' | 'srgb', code: number): number;
export function encodeSharedSRGB(value: number): number;
/**
 * How many levels a page of this size has when it carries its smaller copies: the page itself, then each copy
 * half as large, rounded down and never below one texel, down to one texel.
 */
export function sharedPageLevels2D(width: number, height: number): number;
/** The size of each level of a page, and where its bytes start in the page's bytes. */
export function sharedPageLevelLayout2D(width: number, height: number, levels: number): {
    width: number;
    height: number;
    offset: number;
}[];
/** The bytes of a page with `levels` levels: the page's own, then those of each smaller copy after it. */
export function sharedPageChainBytes2D(width: number, height: number, levels: number): number;
/** Plain Host-owned observation only; no allocator, callback or resource authority. */
export interface SharedPageCopyDiagnostics2D {
    canonicalBytes: number;
    scratchBytes: number;
    highCanonicalBytes: number;
    highScratchBytes: number;
    highTemporaryBytes: number;
    saturated: boolean;
}
/** One actual source copy and one tight canonical output; callers reserve that peak first. */
export function copySharedPagePixels(image: ImageData2D, diagnostics?: SharedPageCopyDiagnostics2D, levels?: number): Uint8Array<ArrayBuffer>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/shared/imageProjections2D.d.ts' {
import type { ImageData2D, TextureRegion2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** One uploaded crop of one source image, as the shared WebGPU Host plans its uploads. */
export interface ProjectionView2D {
    readonly image: ImageData2D;
    readonly region: TextureRegion2D;
    readonly byteLength: number;
    /** Levels uploaded: 1, or the page and each smaller copy of it. `byteLength` counts them all. Absent is 1. */
    readonly levels?: number;
}
export interface ProjectionPlan2D {
    readonly views: readonly ProjectionView2D[];
    readonly commandViews: readonly (number | undefined)[];
    readonly projectionBytes: number;
    readonly scratchBytes: number;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts' {
import type { SharedRenderFrame2D, SharedRenderHostAdapter } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { SharedDeviceSessionStatus, SharedHostResourceStatus } from '__egret_types_egret3d__/packages/engine/dist/web/shared/sharedDeviceSession.d.ts';
import type { SharedFrameUpload, SharedFrameUploadOptions } from '__egret_types_egret3d__/packages/engine/dist/web/shared/sharedFrameUpload.d.ts';
/** Where a WebGL2 host is: new, starting, active, lost, restoring, stopped, failed, closing or closed. */
export type WebGL2HostState = 'new' | 'starting' | 'active' | 'lost' | 'restoring' | 'stopped' | 'failed' | 'closing' | 'closed';
/** What went wrong in a WebGL2 host. */
export type WebGL2HostErrorCode = 'WEBGL2_OPTIONS_INVALID' | 'WEBGL2_CONTEXT_UNAVAILABLE' | 'WEBGL2_CONTEXT_ATTRIBUTES_UNSUPPORTED' | 'WEBGL2_FORMAT_UNSUPPORTED' | 'WEBGL2_START_FAILED' | 'WEBGL2_START_CANCELLED' | 'WEBGL2_NOT_STARTED' | 'WEBGL2_STOPPED' | 'WEBGL2_CLOSED' | 'WEBGL2_FAILED' | 'WEBGL2_REENTRANT' | 'WEBGL2_FRAME_PROFILE_UNSUPPORTED' | 'WEBGL2_FRAME_INVALID' | 'WEBGL2_BACKING_LIMIT' | 'WEBGL2_GEOMETRY_RANGE' | 'WEBGL2_PRECISION_UNSUPPORTED' | 'WEBGL2_FRAME_BUDGET' | 'WEBGL2_BACKPRESSURE' | 'WEBGL2_CONTEXT_LIMIT' | 'WEBGL2_SERIAL_EXHAUSTED' | 'WEBGL2_GENERATION_EXHAUSTED' | 'WEBGL2_RENDER_FAILED' | 'WEBGL2_VALIDATION' | 'WEBGL2_OUT_OF_MEMORY' | 'WEBGL2_CONTEXT_LOST' | 'WEBGL2_CONTEXT_RESTORING' | 'WEBGL2_RESTORE_FAILED' | 'WEBGL2_RESTORE_TIMEOUT' | 'WEBGL2_READBACK_DISABLED' | 'WEBGL2_READBACK_PENDING' | 'WEBGL2_READBACK_FAILED' | 'WEBGL2_SYNC_FAILED' | 'WEBGL2_SYNC_TIMEOUT' | 'WEBGL2_DIAGNOSTIC_CALLBACK_FAILED' | 'WEBGL2_CLOSE_UNSAFE' | 'WEBGL2_UPLOAD_INVALID' | 'WEBGL2_UPLOAD_OPTIONS_INVALID' | 'WEBGL2_UPLOAD_NOT_READY' | 'WEBGL2_UPLOAD_USED' | 'WEBGL2_UPLOAD_DISPOSED' | 'WEBGL2_UPLOAD_ABORTED' | 'WEBGL2_UPLOAD_EXPIRED' | 'WEBGL2_UPLOAD_STALE' | 'WEBGL2_LAYER_EFFECT_INVALID' | 'WEBGL2_LAYER_INVALID' | 'WEBGL2_LAYER_BUDGET' | 'WEBGL2_LAYER_NOT_READY' | 'WEBGL2_LAYER_PENDING' | 'WEBGL2_LAYER_DISPOSED';
/** A failure of a WebGL2 host: its code, the frame and context generation it happened at, the phase, and its cause. */
export interface WebGL2HostFailure {
    readonly code: WebGL2HostErrorCode;
    readonly serial: number | null;
    readonly generation: number;
    readonly phase: 'startup' | 'frame' | 'readback' | 'context' | 'restore' | 'cleanup' | 'callback';
    readonly cause: unknown;
}
/** Something a WebGL2 host reports: a failure, with how serious it is. */
export interface WebGL2HostDiagnostic extends WebGL2HostFailure {
    readonly severity: 'error';
}
/** A WebGL2 host as it is now: its state and generation, frames and bytes pending, and its failures. */
export interface WebGL2HostStatus {
    readonly state: WebGL2HostState;
    readonly generation: number;
    readonly lastSerial: number;
    readonly pendingFrames: number;
    readonly pendingUploadBytes: number;
    readonly pendingReadbackBytes: number;
    readonly firstFailure: WebGL2HostFailure | null;
    readonly generationFailure: WebGL2HostFailure | null;
    readonly callbackFailureCount: number;
    readonly lastCallbackFailure: WebGL2HostFailure | null;
    readonly cleanupOutcome: 'not-started' | 'pending' | 'safe' | 'unsafe';
}
/** The pixels of a shared frame read back: its generation and frame, size, format, color space, alpha and bytes. */
export interface SharedWebGL2Readback {
    readonly generation: number;
    readonly serial: number;
    readonly frameId: number;
    readonly width: number;
    readonly height: number;
    readonly format: 'rgba8unorm';
    readonly sourceFormat: 'rgba8unorm';
    readonly colorSpace: 'srgb';
    readonly alphaMode: 'premultiplied' | 'opaque';
    readonly bytes: Uint8Array;
}
/** A shared WebGL2 host as it is now: its resources, host status, bytes pending and retention. */
export interface SharedWebGL2HostStatus {
    readonly resources: SharedHostResourceStatus;
    readonly host: WebGL2HostStatus;
    readonly pendingGeometryBytes: number;
    readonly pendingColorBytes: number;
    readonly pendingCanonicalBytes: number;
    readonly retention: {
        readonly idleBytes: number;
        readonly idleEntries: number;
        readonly reservedBytes: number;
        readonly reservedEntries: number;
        readonly unknownBytes: number;
        readonly unknownEntries: number;
        readonly unknownNativeBytes: number;
        readonly unknownNativeObjects: number;
    };
}
/** A layer drawn once and kept on the GPU: update it, or dispose of it. */
export interface SharedWebGL2Layer2D {
    readonly state: 'empty' | 'ready' | 'stale' | 'disposed';
    /** Bake a transparent Engine capture. The current revision remains usable until the replacement completes. */
    update(frame: SharedRenderFrame2D): Promise<void>;
    dispose(): void;
}
type LayerRGB = readonly [number, number, number];
/** How a kept layer is tinted when it is placed: its bounds and its multiplied and added color. */
export interface SharedWebGL2LayerEffect2D {
    /** Half-open rectangle in logical frame coordinates. */
    readonly bounds: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    };
    readonly multiply?: LayerRGB;
    readonly add?: LayerRGB;
}
/** Where a kept layer is placed in a frame, how large, and with what effect. */
export interface SharedWebGL2LayerPlacement2D {
    readonly layer: SharedWebGL2Layer2D;
    /** Destination bounds in logical frame coordinates, before the host pixel ratio. */
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly effect?: SharedWebGL2LayerEffect2D;
}
/** The kept layers of a host: the bytes they hold, and how many are ready and pending. */
export interface SharedWebGL2LayerStatus {
    /** Logical RGBA8 bytes for live targets, including pending and pinned superseded revisions. */
    readonly residentBytes: number;
    readonly readyLayers: number;
    readonly pendingLayers: number;
}
/** A phase of drawing a shared frame that the host can time. */
export type SharedWebGL2TimingPhase = 'texture-prepare' | 'texture-upload' | 'working-framebuffer-validation' | 'default-framebuffer-validation' | 'submit' | 'fence-poll' | 'completion-error-query' | 'retire' | 'sync-delete-error-query';
/** One timed phase of a frame: its generation and frame, the phase, when it began and how long it took. */
export interface SharedWebGL2TimingSample {
    readonly generation: number;
    /** Null before a frame is assigned a submission serial. */
    readonly serial: number | null;
    readonly phase: SharedWebGL2TimingPhase;
    readonly startMs: number;
    readonly durationMs: number;
}
/** The timings of a host's frames: totals by phase, the recent samples and how many were dropped. */
export interface SharedWebGL2FrameTiming {
    readonly totals: Readonly<Record<SharedWebGL2TimingPhase, {
        readonly count: number;
        readonly totalMs: number;
        readonly maxMs: number;
    }>>;
    /** Latest 2,048 samples in completion order. Staged samples without a serial are generation-only. */
    readonly recent: readonly SharedWebGL2TimingSample[];
    readonly dropped: number;
}
/** A host that draws shared frames with WebGL2: start and stop it, stage frames, read them back, time them and recover a lost context. */
/** Elapsed startup phases in the current successful WebGL2 generation, not GPU execution timers. */
export interface SharedWebGL2StartupTiming {
    readonly generation: number;
    readonly contextMs: number;
    /** True when the native parallel program extension accepted the batch. */
    readonly parallelPrograms: boolean;
    /** Elapsed common preparation; per-program fields then measure retrieval/bindings (or sequential creation). */
    readonly programPreparationMs: number;
    readonly sampledMs: number;
    readonly solidMs: number;
    readonly resolveMs: number;
    readonly effectsMs: number;
    readonly pagedMs: number;
    readonly finishMs: number;
    readonly totalMs: number;
}
export interface SharedWebGL2Host extends SharedRenderHostAdapter {
    getStartupTiming(): SharedWebGL2StartupTiming | undefined;
    readonly surface: HTMLCanvasElement;
    start(): Promise<void>;
    stop(): void;
    close(): Promise<void>;
    whenIdle(): Promise<void>;
    whenReady(): Promise<void>;
    requestReadback(): Promise<SharedWebGL2Readback>;
    getStatus(): WebGL2HostStatus;
    getSharedStatus(): SharedWebGL2HostStatus;
    /** Draw calls of the last frame drawn: its batches, a pass for each effect, kept layers and the copy to the canvas. */
    getFrameDrawCalls(): number;
    /** Bounded CPU elapsed timings, or null when measurement is disabled. */
    getSharedFrameTiming(): SharedWebGL2FrameTiming | null;
    getSessionStatus(): SharedDeviceSessionStatus<WebGL2HostFailure>;
    stageSharedFrame(frame: SharedRenderFrame2D, options?: SharedFrameUploadOptions): SharedFrameUpload;
    setTimeout(callback: () => void, delayMs: number): () => void;
}
/** A shared WebGL2 host that also draws kept layers. */
export interface SharedLayerWebGL2Host extends SharedWebGL2Host {
    createSharedLayer2D(): SharedWebGL2Layer2D;
    renderSharedFrameWithLayers(frame: SharedRenderFrame2D, layers: readonly SharedWebGL2LayerPlacement2D[]): undefined;
    getSharedLayerStatus(): SharedWebGL2LayerStatus;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/shared/sharedDeviceSession.d.ts' {
/** Shared Host lifecycle metadata. Native ownership remains in each Host. */
export type SharedDeviceSessionState = 'new' | 'starting' | 'ready' | 'stopped' | 'lost' | 'restoring' | 'failed' | 'closing' | 'closed';
/** A frozen observation of one Host, with historical and current failures separate. */
export interface SharedDeviceSessionStatus<Failure> {
    readonly state: SharedDeviceSessionState;
    readonly generation: number;
    readonly attempt: number;
    readonly firstFailure: Failure | null;
    readonly generationFailure: Failure | null;
}
/** Logical ownership gauges. Credits and overlapping subsets are not additive memory. */
interface SharedHostResourceCurrent {
    readonly pending: {
        readonly frames: number;
        readonly uploadCreditBytes: number;
        readonly pageCreditBytes: number;
        readonly readbackCreditBytes: number;
        readonly geometryCreditBytes: number;
        readonly colorCreditBytes: number;
    };
    readonly cpu: {
        readonly canonicalBytes: number;
        readonly scratchBytes: number;
        readonly temporaryBytes: number;
    };
    readonly images: {
        readonly readyBytes: number;
        readonly readyEntries: number;
        readonly pinnedReadyBytes: number;
        readonly pinnedReadyEntries: number;
        readonly allocatedLogicalBytes: number;
        readonly reservedCreditBytes: number;
    };
    readonly reusable: {
        readonly idleBytes: number;
        readonly idleEntries: number;
        readonly leasedBytes: number;
        readonly leasedEntries: number;
        readonly reservedBytes: number;
        readonly reservedEntries: number;
        readonly detachedBytes: number;
        readonly detachedEntries: number;
        readonly unknownBytes: number;
        readonly unknownEntries: number;
    };
    readonly unknownNative: {
        readonly knownLogicalBytes: number;
        readonly objects: number;
    };
}
/** Fresh immutable data; reads do no native work. Lifetime maxima may peak at different times. */
export interface SharedHostResourceStatus {
    readonly current: SharedHostResourceCurrent;
    readonly highWater: SharedHostResourceCurrent;
    readonly totals: {
        readonly pageWriteCalls: number;
        readonly pageWriteBytes: number;
        readonly readyCapacityEvictions: number;
    };
    /** A saturated lifetime observation cannot prove an exact quantitative row. */
    readonly saturated: boolean;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/shared/sharedFrameUpload.d.ts' {
import type { CancellationSignal } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** Cancellation revokes an unsubmitted upload without releasing unsettled work. */
export interface SharedFrameUploadOptions {
    readonly signal?: CancellationSignal;
}
/** Upload completion does not imply that this frame has been presented. */
export interface SharedFrameUploadReady {
    readonly generation: number;
    readonly frameId: number;
}
/** Native draw completion is separate from pixel readback and final retirement. */
export interface SharedFrameSubmission extends SharedFrameUploadReady {
    readonly serial: number;
    readonly completed: Promise<void>;
}
const sharedFrameUploadBrand: unique symbol;
/** A single-use authority over the existing Host-owned pending frame record. */
export interface SharedFrameUpload {
    readonly [sharedFrameUploadBrand]: true;
    readonly ready: Promise<SharedFrameUploadReady>;
    submit(): SharedFrameSubmission;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playText.d.ts' {
import { Sprite } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { DisplayObject, Scope } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { BrowserGame } from '__egret_types_egret3d__/packages/engine/dist/web/game.d.ts';
/** Text to show: where, how large, its color and alignment, whether bold, its layer, baseline and locale. */
export interface PlayTextOptions {
    readonly x?: number;
    readonly y?: number;
    /** The height of the letters, in stage units. 24 unless given. */
    readonly size?: number;
    /** White unless given. */
    readonly color?: number;
    /** Which part of the words `x` is: their left end (the default), their middle or their right end. */
    readonly align?: 'left' | 'center' | 'right';
    readonly bold?: boolean;
    /** One literal installed font family, as for BrowserGame labels. */
    readonly fontFamily?: string;
    /** An integer from 1 to 1000. Overrides bold when supplied. */
    readonly fontWeight?: number;
    readonly italic?: boolean;
    /**
     * Where the text goes. `'ui'` (the default) stays put over the game; `'world'` moves with `game.view` and the
     * shake; a sprite makes the text its child, so the two move, turn, fade and go together, and `x` and `y` are
     * then measured from the sprite's own origin.
     */
    readonly layer?: 'ui' | 'world' | Sprite;
    /** Which part of the words `y` is: their top (the default) or their middle. */
    readonly baseline?: 'top' | 'middle';
    /** The language of the words, as `'zh'` or `'en'`. Chosen from the words unless given. */
    readonly locale?: string;
    /** For non-actionable readouts only: keep the last committed raster until the next text is ready. Defaults to false. */
    readonly retainLastText?: boolean;
    /**
     * Top to bottom, in columns from right to left, one character under another: for titles and seals. Marks such as
     * `，。（）《》「」` turn to their upright forms. A `\n` starts a new column, and with `{ column }` that many
     * characters at most make one. `align` and `baseline` place the whole block. Characters of one width, as Chinese
     * and Japanese are, stand in straight columns.
     */
    readonly vertical?: boolean | {
        readonly column?: number;
    };
}
/** A line of text: a sprite to place, fade, tween and remove like any other, with words that can be changed. */
export class PlayText extends Sprite {
    #private;
    constructor(text: string, changed: (text: string) => void, color?: number, size?: number, styled?: (style: {
        readonly color?: number;
        readonly size?: number;
    }) => void, readReady?: () => Promise<void>, ended?: () => void);
    /** The current words/style are installed on the display when this resolves. Read again after a change.
     * A superseded, hidden or removed pending revision rejects with AbortError; raster failures reject too.
     * This is not a promise that the GPU has presented a frame.
     */
    get ready(): Promise<void>;
    dispose(): void;
    get text(): string;
    set text(value: string | number);
    /** The colour of the words, `0xRRGGBB`. What is not a colour is not taken. */
    get color(): number;
    set color(value: number);
    /** The size of the words. What is not a size above 0 is not taken. */
    get size(): number;
    set size(value: number);
}
/** What a game's texts are made with. */
export interface PlayTextsContext {
    readonly browser: BrowserGame;
    /** The game's pixel ratio, to which a text in the UI is snapped. */
    readonly density: number;
    readonly scope: Scope;
    readonly stage: DisplayObject;
    readonly world: Sprite;
    readonly ui: Sprite;
    readonly glass: Sprite;
    readonly cover: Sprite;
    /** How `game.remove` ends a node it took off the stage. */
    readonly removers: WeakMap<object, () => void>;
    /** The round of the game: a text made in one round is ended when the game restarts. */
    readonly generation: () => number;
    readonly disposed: () => boolean;
    /** Notes that `update` made something, to warn of what it makes in every frame. */
    readonly made: (call: string) => void;
}
/** The texts of a game. */
export interface PlayTexts {
    text(given: string | number, options?: PlayTextOptions): PlayText;
    /** Shows the texts on the stage and hides the rest: at the end of each frame. */
    syncVisibility(): void;
}
/** Makes `game.text` for a game. */
export function createPlayTexts(context: PlayTextsContext): PlayTexts;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playTouch.d.ts' {
import { Sprite } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { PointerCancelReason } from '__egret_types_egret3d__/packages/engine/dist/web/input/BrowserPointerInput.d.ts';
import type { PlayGame } from '__egret_types_egret3d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import type { ViewRect } from '__egret_types_egret3d__/packages/engine/dist/web/view.d.ts';
/** A floating stick starts under a fresh touch in this part of the Play design. */
export interface PlayFloatingStickOptions {
    /** A rectangle in game units, or a function that reads the current layout for each new touch. */
    readonly area: ViewRect | (() => ViewRect);
    /** Movement ignored around the origin, in CSS pixels. Defaults to 8. */
    readonly deadZonePx?: number;
    /** Reserve part of the rectangle for other controls. Called with game coordinates. */
    readonly exclude?: (x: number, y: number) => boolean;
}
/** A touch stick to show: where, how large, and whether it shows without touch. */
export interface PlayStickOptions {
    /** The middle of the stick. Near the bottom left of the stage unless given. */
    readonly x?: number;
    readonly y?: number;
    /** How far the knob moves; 48 unless given. */
    readonly radius?: number;
    /** Show a fixed stick before any finger has touched the stage. */
    readonly always?: boolean;
    /** Use a touch origin instead of the fixed position. Its ring is visible only during an owned touch. */
    readonly floating?: PlayFloatingStickOptions;
}
/** A touch button to show: where, the key it presses, how large, its color, and whether it shows without touch. */
export interface PlayTouchButtonOptions {
    readonly x: number;
    readonly y: number;
    /** The key it holds while a finger is on it: `'space'` unless given. Any name `keys.down` takes. */
    readonly key?: string;
    readonly radius?: number;
    readonly color?: number;
    readonly always?: boolean;
}
/** What the controls tell the game: keys held and let go, and where the stick is. */
export interface PlayTouchPort {
    hold(key: string): void;
    letGo(key: string): void;
    stick(x: number, y: number): void;
    /** A stage place for a place of the page. */
    toStage(clientX: number, clientY: number): {
        x: number;
        y: number;
    };
    /** CSS pixels per frame unit, independently for each axis. */
    cssScale(): {
        x: number;
        y: number;
    };
    allowFloating(): boolean;
    failed(cause: unknown): void;
    /** The layer the controls are drawn on: over the ui, so a box of words does not hide them. */
    readonly layer: Sprite;
}
/** The controls of one game. `claim` is asked first for each press: a press it takes is not the game's pointer. */
export function createPlayTouch(game: PlayGame, port: PlayTouchPort): {
    stick(options?: PlayStickOptions): Sprite;
    button(words: string, options: PlayTouchButtonOptions): Sprite;
    claim(event: PointerEvent): boolean;
    move(event: PointerEvent): void;
    end(event: PointerEvent): boolean;
    sync(): void;
    cancelFloating(reason?: PointerCancelReason): void;
    cancel(): void;
    reset(): void;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/view.d.ts' {
import type * as Shared from '__egret_types_egret3d__/packages/engine/dist/ui/gameView.d.ts';
export type { Badges, CompactOptions, Request, ViewAnchor, ViewSize, ViewParagraphStyle, ViewPanel, ViewText, ViewButton, ViewBar, ViewToggle, ViewSpace, ViewImage, ViewPart, ViewSkin, ViewDescription, ViewRect, ViewFrame, ViewVariant, ViewPlannedPart, ViewPlan } from '__egret_types_egret3d__/packages/engine/dist/ui/gameView.d.ts';
/** A dark skin shared by all view hosts. */
export const DEFAULT_VIEW_SKIN: typeof Shared.DEFAULT_VIEW_SKIN;
/** Shorter screen side in CSS pixels that selects a tablet view variant. */
export const TABLET_SHORT_SIDE: typeof Shared.TABLET_SHORT_SIDE;
/** Validate a view description and its named parts. */
export const checkView: typeof Shared.checkView;
/** Plan the rectangles of a view's selected layout. */
export const planView: typeof Shared.planView;
/** Make a tree of red dots and aggregate badge counts. */
export const createBadges: typeof Shared.createBadges;
/** Wrap an asynchronous request with one-in-flight behavior. */
export const createRequest: typeof Shared.createRequest;
/** Format a number compactly for the selected locale. */
export const formatCompact: typeof Shared.formatCompact;
/** Give the label for a keyboard or gamepad key. */
export const keyCap: typeof Shared.keyCap;
}
declare module '__egret_types_egret3d__/packages/engine/dist/ui/gameView.d.ts' {
export { createBadges, createRequest, formatCompact, keyCap } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewParts.d.ts';
export type { Badges, CompactOptions, Request } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewParts.d.ts';
/** Where in its panel a part is placed when the panel lays its parts out freely: an edge, a corner or the middle. */
export type ViewAnchor = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
/** A width or height: units of the game, a share of the panel such as `'50%'`, or all that is left (`'fill'`). */
export type ViewSize = number | `${number}%` | 'fill';
/** What every part has: a name that code and tests reach it by, where it is placed, how large it is, and whether it shows. */
interface ViewPartBase {
    /** Letters, digits, `_`, `-` and `.`, starting with a letter or `_`; unique in a view. A part without one is drawn only. */
    readonly name?: string;
    /** False to leave this decorative part and its descendants out of semantics and focus. */
    readonly semantic?: false;
    /** Where it goes in a panel that lays out freely. `'top-left'` unless given. In a row or a column it is ignored. */
    readonly anchor?: ViewAnchor;
    /** How far in from the anchor, or, in a row or a column, a nudge from where it falls. */
    readonly x?: number;
    readonly y?: number;
    readonly width?: ViewSize;
    readonly height?: ViewSize;
    /** False to begin hidden. */
    readonly visible?: boolean;
    /** A stroke drawn inside the part's layout box. */
    readonly border?: {
        readonly color: number;
        readonly width: number;
    };
}
/** Width-wrapped text in an explicitly sized view part. Uses the view's paragraph cache. */
export interface ViewParagraphStyle {
    readonly fontFamilies: readonly string[];
    readonly lineHeight?: number;
    readonly locale?: string;
    readonly direction?: 'ltr' | 'rtl';
    readonly maxLines?: number;
    /** Raster pixels per stage unit, from 0.25 to 4. Defaults to 1; logical wrapping and line height are unchanged. */
    readonly density?: number;
}
/** A panel: a card that is drawn, or only a place that holds parts. */
export interface ViewPanel extends ViewPartBase {
    readonly type: 'panel';
    /** A named button panel is one accessible control; a named tablist groups the tab buttons below it. */
    readonly role?: 'group' | 'button' | 'tablist';
    /** `'free'` unless given: each part by its anchor. `'row'` and `'column'` place the parts one after another. */
    readonly layout?: 'free' | 'row' | 'column';
    /** The space between parts of a row or a column. */
    readonly gap?: number;
    /** The space inside the panel's edges. */
    readonly padding?: number;
    /** Across a row or a column: at the start, the middle, the end, or stretched. `'stretch'` unless given. */
    readonly align?: 'start' | 'center' | 'end' | 'stretch';
    /** Along a row or a column, when no part fills: where the parts gather. `'start'` unless given. */
    readonly justify?: 'start' | 'center' | 'end' | 'between';
    /** Drawn as a card of the skin. A panel is only a place unless this or `color` is given. */
    readonly card?: boolean;
    readonly color?: number;
    /** How opaque the card is, 0 to 1. */
    readonly alpha?: number;
    /** What the panel is called for assistive technology and tests; its name unless given. */
    readonly label?: string;
    /** Makes this panel a clipped vertical viewport; its children keep their declared layout inside it. */
    readonly scroll?: 'vertical';
    readonly children?: readonly ViewPart[];
}
/** A line of words. */
export interface ViewText extends ViewPartBase {
    readonly type: 'text';
    /** Font used by the single-line words (the title only for a button). */
    readonly fontFamily?: string;
    readonly fontWeight?: number;
    readonly italic?: boolean;
    readonly text?: string | number;
    readonly size?: number;
    readonly color?: number;
    /** Across its place: `'left'` unless given. The words are in the middle of it up and down. */
    readonly align?: 'left' | 'center' | 'right';
    readonly bold?: boolean;
    readonly paragraph?: ViewParagraphStyle;
}
/** A button with words on it. */
export interface ViewButton extends ViewPartBase {
    readonly type: 'button';
    /** A named semantic tab inside a named tablist. Omit for an ordinary button. */
    readonly role?: 'tab';
    /** The tab's initial selected state, false unless given; it does not change selection or styling by itself. */
    readonly selected?: boolean;
    /** Font used by the single-line words (the title only for a button). */
    readonly fontFamily?: string;
    readonly fontWeight?: number;
    readonly italic?: boolean;
    readonly text: string | number;
    readonly size?: number;
    readonly color?: number;
    readonly textColor?: number;
    /** Optional detail below the title. Give the button an explicit height. */
    readonly description?: string;
    /** Style of the width-wrapped description. Omit both detail fields for a single-line button. */
    readonly paragraph?: ViewParagraphStyle;
}
/** How full something is: a value from 0 to 1. */
export interface ViewBar extends ViewPartBase {
    readonly type: 'bar';
    readonly value?: number;
    readonly color?: number;
    /** What the bar measures, for assistive technology and tests; its name unless given. */
    readonly label?: string;
}
/** A switch that is on or off, with words before it. */
export interface ViewToggle extends ViewPartBase {
    readonly type: 'toggle';
    /** Font used by the single-line words (the title only for a button). */
    readonly fontFamily?: string;
    readonly fontWeight?: number;
    readonly italic?: boolean;
    readonly text: string | number;
    readonly checked?: boolean;
    readonly size?: number;
}
/** Empty space: in a row or a column, `'fill'` pushes what follows to the end. */
export interface ViewSpace extends ViewPartBase {
    readonly type: 'space';
}
/** A picture contained in its layout box and centred with its original aspect ratio. */
export interface ViewImage extends ViewPartBase {
    readonly type: 'image';
    readonly src: string;
    /** Accessible image description. Without one, the picture is decorative. */
    readonly label?: string;
}
/** Any part of a view. */
export type ViewPart = ViewPanel | ViewText | ViewButton | ViewBar | ViewToggle | ViewSpace | ViewImage;
/** The colours and sizes a view is drawn with, where its parts do not give their own. */
export interface ViewSkin {
    /** Words. */
    readonly text: number;
    /** A card, and how opaque it is. */
    readonly panel: number;
    readonly panelAlpha: number;
    /** A button and its words. */
    readonly button: number;
    readonly buttonText: number;
    /** A button or a switch that cannot be used now. */
    readonly disabled: number;
    /** A bar's fill and a switch that is on. */
    readonly accent: number;
    /** A bar's track and a switch that is off. */
    readonly track: number;
    /** The rounding of cards, buttons and bars. */
    readonly radius: number;
    /** The size of words. */
    readonly size: number;
    /** How dark the screen behind a modal view is, 0 to 1. */
    readonly dim: number;
}
/** A dark skin that reads on any game: words in white on slate cards, blue buttons and a green accent. */
export const DEFAULT_VIEW_SKIN: ViewSkin;
/** A screen as data: its parts, the parts while the screen is taller than wide, and how it sits. */
export interface ViewDescription {
    /** What the view is called for assistive technology and tests. */
    readonly label?: string;
    /** The parts, laid out in `area`. A panel or any one part. */
    readonly root: ViewPart;
    /** The parts while the screen is taller than wide. The same names, of the same kinds, as `root`. */
    readonly portrait?: ViewPart;
    /**
     * The parts on a tablet held wide: a screen whose shorter side is 600 CSS pixels or more. `root` there unless given.
     * The same names, of the same kinds, as `root`.
     */
    readonly tablet?: ViewPart;
    /** The parts on a tablet held upright. `portrait`, else `root`, there unless given. The same names and kinds. */
    readonly tabletPortrait?: ViewPart;
    /** `'safe'` unless given: the part of the screen no notch or home bar covers. `'screen'`: all the screen shows. */
    readonly area?: 'safe' | 'screen';
    /** Over everything, with the screen behind it dimmed and closed to the pointer. */
    readonly modal?: boolean;
    /** Colours and sizes that differ from the default skin. */
    readonly skin?: Partial<ViewSkin>;
    /**
     * `true` unless given: the view is drawn at `uiScale` of `play`, apart from the game. `false` keeps it at the game's
     * own scale, as parts that lie over the game's world must be: tap areas over the pieces of a board, say.
     */
    readonly uiScale?: boolean;
}
/** A rectangle in the game's units. */
export interface ViewRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** Where a view goes: the screen the game shows and the part of it that is safe, in the game's units. */
export interface ViewFrame {
    readonly screen: ViewRect;
    readonly safe: ViewRect;
    readonly orientation: 'landscape' | 'portrait';
    /** `'tablet'` when the screen's shorter side is `TABLET_SHORT_SIDE` CSS pixels or more; `'phone'` unless given. */
    readonly form?: 'phone' | 'tablet';
}
/** The shorter side, in CSS pixels, from which a screen is a tablet's for the `tablet` parts of a view. */
export const TABLET_SHORT_SIDE = 600;
/** Which parts of a view are used: `root` (`'landscape'`), `portrait`, `tablet` or `tabletPortrait`. */
export type ViewVariant = 'landscape' | 'portrait' | 'tablet' | 'tabletPortrait';
/** A part where it goes: its place in the tree, what it is, and its rectangle in the game's units. */
export interface ViewPlannedPart {
    /** Its index in `parts`; parents come before what they hold. */
    readonly index: number;
    /** The index of the panel that holds it, or -1 for the root. */
    readonly parent: number;
    readonly part: ViewPart;
    readonly rect: ViewRect;
}
/** Where every part of a view goes on one screen. */
export interface ViewPlan {
    /**
     * Which parts are used: on a tablet its own parts where the view has them, upright the portrait parts where it has
     * them, and `root` (`'landscape'`) otherwise.
     */
    readonly variant: ViewVariant;
    readonly area: ViewRect;
    readonly parts: readonly ViewPlannedPart[];
    /** The index of each named part. */
    readonly names: ReadonlyMap<string, number>;
    readonly skin: ViewSkin;
}
/**
 * Checks a description: every part of a known kind with only the fields of its kind, names that are names and are
 * used once, and portrait parts with the same names, of the same kinds, as the others. Returns the named parts with
 * their kinds. What is wrong is refused with `UI_VIEW_INVALID` or `UI_VIEW_VARIANT_MISMATCH`, saying where.
 */
export function checkView(description: ViewDescription): ReadonlyMap<string, ViewPart['type']>;
/** Plans where each part of a view goes on a screen: the parts for its shape, each rectangle in the game's units. */
export function planView(description: ViewDescription, frame: ViewFrame): ViewPlan;
}
declare module '__egret_types_egret3d__/packages/engine/dist/ui/gameViewParts.d.ts' {
/** Red dots that add up: a dot on `mail/system` shows on `mail` too. */
export interface Badges {
    /** Sets what a path shows: a count, true for a dot without a number, or 0 or false for none. */
    set(path: string, value: number | boolean): void;
    /** The count of a path and of everything under it; a dot without a number counts 1. */
    count(path: string): number;
    /** Whether a path, or anything under it, has a dot. */
    has(path: string): boolean;
    /** Takes the dots away from a path and everything under it. */
    clear(path?: string): void;
    /** Every path that has a dot of its own, in order. */
    paths(): readonly string[];
    /** Calls `listener` after each change. Returns its removal. */
    onChange(listener: () => void): () => void;
}
/** Makes a tree of red dots. Paths are names joined by `/`: letters, digits, `_`, `-` and `.`. */
export function createBadges(): Badges;
/** How a number is written short: in Chinese with 万 and 亿, or in English with K, M, B and T. */
export interface CompactOptions {
    /** `'en'` unless given; `'zh'` writes 万 (10 000) and 亿 (100 000 000). */
    readonly locale?: 'en' | 'zh';
    /** Figures after the point, 0 to 3: 1 unless given. Zeros at the end are left off. */
    readonly digits?: number;
}
/**
 * A number written short for a screen: 999, 12.3K and 4.5M in English; 9999, 1.2万 and 3.4亿 in Chinese. Below the
 * first step it is written whole; a minus sign is kept. Written by hand, so it is the same wherever it runs.
 */
export function formatCompact(value: number, options?: CompactOptions): string;
/** A request a button sends: whether it is out, what it came back with, and the failure if it failed. */
export interface Request<A extends unknown[], R> {
    /**
     * Sends it, unless it is out already: then the promise of the one that is out is given again, so a second press
     * sends nothing. The promise settles with the result, or with undefined when it failed; it is never rejected.
     */
    run(...args: A): Promise<R | undefined>;
    /** Whether it is out: bind a button's `disabled` and its words to this. */
    readonly busy: boolean;
    /** What the last that came back gave, or undefined. */
    readonly result: R | undefined;
    /** Why the last one failed, or undefined when it did not. Cleared when it is sent again. */
    readonly error: unknown;
    /** How many have been sent. */
    readonly sent: number;
}
/** Wraps what a button sends, such as a purchase, so that it is sent once at a time and its state can be shown. */
export function createRequest<A extends unknown[], R>(send: (...args: A) => R | Promise<R>): Request<A, R>;
/** The words of a key or a button, as a player reads them on a key cap. */
export function keyCap(key: string, device: 'keyboard' | 'gamepad'): string;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playOverlap.d.ts' {
import type { DisplayObject, Sprite } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
/** A map of tiles to make: the size of a tile, where its top left corner is, its colours, which characters are solid, and its layer. */
export interface PlayTilesOptions {
    /** The width and height of one tile; 32 unless given. */
    readonly size?: number;
    readonly x?: number;
    readonly y?: number;
    /** The colour of each character's tiles; `#` is grey and the rest are not drawn unless given. */
    readonly colors?: Readonly<Record<string, number>>;
    /** The characters that are solid; `'#'` unless given. */
    readonly solid?: string;
    readonly layer?: Sprite;
}
/** A map of tiles: read and change its cells, and push a sprite out of its solid ones. */
export interface PlayTiles {
    /** The sprite the tiles are drawn in. */
    readonly sprite: Sprite;
    readonly columns: number;
    readonly rows: number;
    readonly size: number;
    /** The character of a cell, or `''` outside the map. */
    at(column: number, row: number): string;
    /** Changes the character of a cell and draws the map again. */
    set(column: number, row: number, character: string): void;
    /** The cell under a point of the layer the map is in: `{ column, row }`. */
    cellAt(x: number, y: number): {
        column: number;
        row: number;
    };
    /** Whether a point of the layer the map is in is on a solid tile. */
    solidAt(x: number, y: number): boolean;
    /** How far to move `a` out of the solid tiles it overlaps, `{ x, y }`, or `undefined` when it overlaps none. */
    pushOut(a: DisplayObject): {
        x: number;
        y: number;
    } | undefined;
}
/** An upright box on the stage. */
export interface StageBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}
export const boxOf: (node: DisplayObject) => StageBox | undefined;
export const seen: (node: DisplayObject) => boolean;
/** Whether what two sprites draw overlaps, taken as upright boxes; `shrink` takes that much off every side of both. */
export function overlaps(a: DisplayObject, b: DisplayObject, shrink?: number): boolean;
/** The first of the sprites that overlaps `a`, or undefined. */
export function hits<T extends DisplayObject>(a: DisplayObject, others: readonly T[], shrink?: number): T | undefined;
/** Every one of the sprites that overlaps `a`. */
export function hitsAll<T extends DisplayObject>(a: DisplayObject, others: readonly T[], shrink?: number): T[];
/** How far to move `a` so that it no longer overlaps `b`, by the shorter way out, or undefined. */
export function pushOut(a: DisplayObject, b: DisplayObject): {
    x: number;
    y: number;
} | undefined;
/** Whether the middles of what two sprites draw are within `distance` of each other. */
export function near(a: DisplayObject, b: DisplayObject, distance: number): boolean;
/** A map of tiles from rows of characters, drawn in one sprite that `sprite` makes in a layer. */
export function createPlayTiles(rows: readonly string[], o: PlayTilesOptions, sprite: (layer: Sprite) => Sprite, world: Sprite): PlayTiles;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playAudio.d.ts' {
import type { Scope } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { SfxRecipe } from '__egret_types_egret3d__/packages/engine/dist/web/play/playSfx.d.ts';
import type { MusicMood, MusicOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playMusic.d.ts';
/** A sound that goes on until it is stopped: music, an engine, the wind. Change it while it plays. */
export interface PlayLoop {
    /** 0 to 1. */
    volume: number;
    /** 1 as written, 2 an octave up, from 0.25 to 4: an engine's pitch follows its speed. */
    pitch: number;
    /** -1 the left side alone, 1 the right alone. */
    pan: number;
    /** Ends it, over `seconds` of fading, 0.1 unless given. Stopping it twice does nothing. */
    stop(seconds?: number): void;
    readonly stopped: boolean;
}
/** The music of a play game: play or stop it, and set its intensity, volume and mood. */
export interface PlayMusic {
    /**
     * Writes a piece in a mood (`'calm'`, `'mystery'`, `'tense'`, `'battle'` or `'triumph'`), or from
     * `{ mood, seed, tempo, bars }`, and loops it; a piece already playing fades out. It is heard once the page has had
     * its first key or click. A restart stops it.
     */
    play(mood?: MusicMood | MusicOptions): Promise<void>;
    /** Fades the music out over `seconds`, 1 unless given. */
    stop(seconds?: number): void;
    /**
     * 0 to 1, 0.5 unless set: how much of the piece plays. The pad of held chords always; the bass from about 0.2, the
     * drums from about 0.5, the tune from about 0.75. A change is heard over a second or so.
     */
    intensity: number;
    /** 0 to 1, 0.6 unless set; the volume and the mute of the sound effects apply too. */
    volume: number;
    readonly mood: MusicMood | undefined;
}
/** The sound effects of a play game: play or loop one by name, define new ones, and set the volume. */
export interface PlaySfx {
    /** Plays an effect by name: one of `names`. `pitch` is 1 as written, 2 an octave up. */
    play(name: string, options?: {
        readonly volume?: number;
        readonly pitch?: number;
        readonly pan?: number;
    }): void;
    /**
     * Plays an effect again and again until it is stopped: `hum` and `wind` are made to be looped, and a list of tones
     * defined with `define` loops as a tune. `restart` and `dispose` stop every loop; a pause holds them.
     */
    loop(name: string, options?: {
        readonly volume?: number;
        readonly pitch?: number;
        readonly pan?: number;
        readonly fadeIn?: number;
    }): PlayLoop;
    /** Adds an effect, or replaces one. It can be played from the next update on. */
    define(name: string, recipe: SfxRecipe): void;
    /** The names that can be played. */
    readonly names: readonly string[];
    /** 0 to 1, for every effect. */
    volume: number;
    muted: boolean;
}
/** What a game's sound is made with. */
export interface PlayAudioContext {
    /** Whether the game has a mixer of its own; without one every call is heard as silence. */
    readonly enabled: boolean;
    readonly scope: Scope;
    readonly disposed: () => boolean;
    /** Whether the game is paused: music begun then is held until it resumes. */
    readonly paused: () => boolean;
}
/** The sound of a game, and what play does with it as the game runs. */
export interface PlayAudio {
    readonly sfx: PlaySfx;
    readonly music: PlayMusic;
    /** Whether the game has a mixer. */
    readonly mixed: boolean;
    /** Makes the effects every game has. */
    makePresets(): Promise<void[]>;
    /** Moves the music's parts towards the loudness of the intensity, over `seconds` of the wall. */
    tick(seconds: number): void;
    /** Fades the music out over `seconds`. */
    endMusic(seconds: number): void;
    /** Ends every loop, the music's included. */
    stopLoops(): void;
    /** Holds every loop while the game is paused, or lets them go on. */
    hold(held: boolean): void;
}
/** Makes the sound of a game. */
export function createPlayAudio(context: PlayAudioContext): PlayAudio;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playSfx.d.ts' {
/** The wave of a tone. `noise` is a new random level `from`..`to` times a second, which gives it a pitch. */
export type SfxWave = 'sine' | 'square' | 'saw' | 'triangle' | 'noise';
/** One tone of an effect. */
export interface SfxTone {
    /** `square` unless given. */
    readonly wave?: SfxWave;
    /** The pitch it starts at, in hertz, from 20 to 12000. */
    readonly from: number;
    /** The pitch it slides to. The same as `from` unless given. */
    readonly to?: number;
    /** How long it sounds, from 0.01 to 3 seconds. */
    readonly seconds: number;
    /** 0 to 1; 0.5 unless given. */
    readonly volume?: number;
    /** How fast it dies away: 0 holds its loudness to the end, 4 (the default) is a pluck, 10 a tick. */
    readonly decay?: number;
    /** White noise mixed into the wave, 0 to 1; 0 unless given. */
    readonly noise?: number;
    /**
     * Made to be looped: its ends are not eased, so a tone of whole waves joins itself without a click. Give it a
     * `decay` of 0 and a length of whole waves, as `hum` has: 110 hertz for 1 second is 110 waves.
     */
    readonly seamless?: boolean;
}
/** An effect: one tone, or several played one after another. */
export type SfxRecipe = SfxTone | readonly SfxTone[];
/** The effects every game is given, by name. */
export const SFX_PRESETS: Readonly<Record<string, SfxRecipe>>;
/** Whether a value is a recipe `synthesizeSfx` takes. */
export function isSfxRecipe(recipe: unknown): recipe is SfxRecipe;
/**
 * The samples of an effect, one channel, from -1 to 1. The same recipe and seed give the same samples, so an
 * effect can be checked without a sound card.
 */
export function synthesizeSfx(recipe: SfxRecipe, sampleRate?: number, seed?: number): Float32Array;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playMusic.d.ts' {
/** The moods there are. Each has its own key, harmony, tempo and parts. */
export type MusicMood = 'calm' | 'mystery' | 'tense' | 'battle' | 'triumph';
/** The moods play music can be made in. */
export const MUSIC_MOODS: readonly MusicMood[];
/** The parts of a piece, from the quietest moment to the most intense. */
export const MUSIC_PARTS: readonly ["pad", "bass", "drums", "tune"];
/** One part of a piece of play music. */
export type MusicPart = (typeof MUSIC_PARTS)[number];
/** Music to make: its mood, seed, tempo and length in bars. */
export interface MusicOptions {
    readonly mood?: MusicMood;
    /** The same seed writes the same piece. */
    readonly seed?: number | string;
    /** Beats a minute; the mood's own unless given, from 50 to 200. */
    readonly tempo?: number;
    /** Bars of four beats before the piece repeats: 4 or 8; 8 unless given. */
    readonly bars?: 4 | 8;
}
/** A piece of music made from a seed: its mood, tempo, length and parts. */
export interface MusicPiece {
    readonly mood: MusicMood;
    readonly tempo: number;
    readonly bars: number;
    readonly rate: number;
    readonly seconds: number;
    /** Each part as samples from -1 to 1, all of one length, each joining itself where it repeats. */
    readonly parts: Readonly<Record<MusicPart, Float32Array>>;
}
/** Writes a piece. Every call with the same options gives the same samples. */
export function composeMusic(options?: MusicOptions, rate?: number): MusicPiece;
/** How loud each part is at an intensity from 0 to 1: the pad always, then the bass, the drums and the tune. */
export function musicMix(intensity: number): Record<MusicPart, number>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playWidgets.d.ts' {
import { Sprite } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { PlayGame } from '__egret_types_egret3d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
/** A bar to show, as for health: where and how large, its value and maximum, its colors and layer. */
export interface PlayBarOptions {
    readonly x: number;
    readonly y: number;
    /** 120 by 12 unless given. `x` and `y` are its left and its top. */
    readonly width?: number;
    readonly height?: number;
    /** How full it is: `value` out of `max`. 1 of 1 unless given. */
    readonly value?: number;
    readonly max?: number;
    readonly color?: number;
    /** The colour of the empty part. */
    readonly back?: number;
    readonly layer?: Sprite;
}
/** A bar of health, time or power. Setting `value` slides it there; a fall leaves a pale trail that catches up. */
export class PlayBar extends Sprite {
    #private;
    constructor(width: number, height: number, value: number, max: number, color: number, back: number);
    get value(): number;
    set value(next: number);
    get max(): number;
    set max(next: number);
    get color(): number;
    set color(next: number);
    /** Moves what is shown towards the value, by the seconds since the last step. */
    step(seconds: number): void;
    draw(): void;
}
/** A line of dialogue: who says it, the choices offered, its color and how fast it types. */
export interface PlaySayOptions {
    /** The name shown above the words. */
    readonly who?: string;
    /** Answers to choose from. `say` then gives the index of the one chosen. */
    readonly choices?: readonly string[];
    /** The colour of the name and of the chosen answer. */
    readonly color?: number;
    /** Letters a second as the words appear; 0 shows them at once. 40 unless given. */
    readonly speed?: number;
}
/** A menu to show: its title, where it goes, how wide and its color. */
export interface PlayMenuOptions {
    readonly title?: string;
    /** The middle of the menu. The middle of the stage unless given. */
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    /** The colour of the chosen item. */
    readonly color?: number;
}
/** A notice's position in the safe area. Offsets are inward from the selected edge; a centered notice offsets right. */
export interface PlayToastPlacement {
    readonly anchor?: 'top-left' | 'top' | 'top-right' | 'bottom-left' | 'bottom' | 'bottom-right';
    readonly offsetX?: number;
    readonly offsetY?: number;
    readonly maxWidth?: number;
    readonly fontSize?: number;
    /** View units by default; stage units when explicitly requested. */
    readonly units?: 'ui' | 'stage';
    /** Draw above ordinary UI views, without taking input or focus. */
    readonly foreground?: boolean;
}
/** A toast to show: duration, color and optional safe-area placement/skin. */
export interface PlayToastOptions {
    readonly seconds?: number;
    readonly color?: number;
    readonly placement?: PlayToastPlacement;
    readonly background?: number;
    readonly backgroundAlpha?: number;
    readonly borderColor?: number;
    /** Keep the notice until the caller closes it (instead of timing out). */
    readonly persistent?: boolean;
}
export interface PlayToastHandle {
    /** True until the notice expires, is closed, or its game restarts. */
    readonly active: boolean;
    /** The visible card in stage units, or undefined for a closed/overflowed notice. */
    readonly bounds: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    } | undefined;
    close(): void;
}
/**
 * Words written top to bottom in columns from right to left, as rows a line of text draws: one character under
 * another, marks turned to their upright forms, a `\n` or `column` characters ending a column, and an ideographic
 * space where a column is shorter than the longest. For titles and seals in Chinese and Japanese, whose characters
 * are of one width.
 */
export function verticalPlayWords(words: string, column?: number): string;
/** Breaks words into lines no wider than `units`: at a space where there is one, between any two wide characters. */
export function wrapPlayWords(words: string, units: number): string[];
/** The widgets of one game. `tick` is called once a step, also while the game is paused, with seconds of the wall. */
export function createPlayWidgets(game: PlayGame, wake?: () => void): {
    bar(options: PlayBarOptions): PlayBar;
    toast(words: string, options?: PlayToastOptions): PlayToastHandle;
    say(words: string, options?: PlaySayOptions): Promise<number | undefined>;
    sayPage(words: string, options?: PlaySayOptions): Promise<number | undefined>;
    menu(items: readonly string[], options?: PlayMenuOptions): Promise<number>;
    readonly asking: boolean;
    tick(seconds: number): void;
    reset(): void;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playView.d.ts' {
import type { PlayGame } from '__egret_types_egret3d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import type { UiSemantics } from '__egret_types_egret3d__/packages/engine/dist/semantics.d.ts';
export type { PlayView, PlayViewBinding, PlayViewEditOptions, PlayViewOptions } from '__egret_types_egret3d__/packages/engine/dist/ui/viewSession.d.ts';
export type { PlayConfirmOptions, PlayHint, PlayHints, PlayLoadingOptions, PlaySelectChoice, PlaySelectOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playDialogs.d.ts';
export function createPlayViews(game: PlayGame, hooks: {
    readonly failed: (cause: unknown) => void;
    readonly semantics: () => UiSemantics | undefined;
    readonly uiScale?: () => number;
}): {
    view: <S>(description: import("__egret_types_egret3d__/packages/engine/dist/web/view.d.ts").ViewDescription, options?: import("__egret_types_egret3d__/packages/engine/dist/ui/viewSession.d.ts").PlayViewOptions<S>) => import("__egret_types_egret3d__/packages/engine/dist/ui/viewSession.d.ts").PlayView<S>;
    confirm: (message: string, options?: import("__egret_types_egret3d__/packages/engine/dist/web/play/playDialogs.d.ts").PlayConfirmOptions) => Promise<boolean>;
    select: <T extends string | number>(choices: readonly import("__egret_types_egret3d__/packages/engine/dist/web/play/playDialogs.d.ts").PlaySelectChoice<T>[], options?: import("__egret_types_egret3d__/packages/engine/dist/web/play/playDialogs.d.ts").PlaySelectOptions<T>) => Promise<T | undefined>;
    hints: (list: readonly import("__egret_types_egret3d__/packages/engine/dist/web/play/playDialogs.d.ts").PlayHint[]) => import("__egret_types_egret3d__/packages/engine/dist/web/play/playDialogs.d.ts").PlayHints;
    loading: <T>(tasks: readonly (Promise<T> | (() => T | Promise<T>))[], options?: import("__egret_types_egret3d__/packages/engine/dist/web/play/playDialogs.d.ts").PlayLoadingOptions) => Promise<T[]>;
    readonly editing: boolean;
    readonly asking: boolean;
    readonly modalActive: boolean;
    keyDown: (event: import("__egret_types_egret3d__/packages/engine/dist/ui/viewSession.d.ts").GameViewKeySample, embedded: boolean) => boolean;
    padButtons: (pressed: ReadonlySet<string>, legacyAsking: boolean) => ReadonlySet<string>;
    wheel: (x: number, y: number, delta: number, mode: number) => boolean;
    tick: (seconds: number) => void;
    arrange: () => void;
    reset: () => void;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/semantics.d.ts' {
/** Optional semantic tree of a drawn UI: no page, listener or renderer is loaded by this entry. */
export { createUiSemantics, semanticBoundsOf } from '__egret_types_egret3d__/packages/engine/dist/semantics/semanticTree.d.ts';
export { createUiListSemantics, semanticBoxOf } from '__egret_types_egret3d__/packages/engine/dist/semantics/semanticList.d.ts';
export type { SemanticListRow, SemanticListSource, UiListSemantics, UiListSemanticsOptions } from '__egret_types_egret3d__/packages/engine/dist/semantics/semanticList.d.ts';
export type { SemanticAction, SemanticBounds, SemanticChecked, SemanticDescription, SemanticExtent, SemanticNode, SemanticNodeOptions, SemanticOrientation, SemanticPosition, SemanticRange, SemanticRole, SemanticSnapshot, SemanticSnapshotNode, SemanticSort, SemanticsState, UiSemantics, UiSemanticsOptions } from '__egret_types_egret3d__/packages/engine/dist/semantics/semanticTypes.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/semantics/semanticTree.d.ts' {
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { SemanticBounds, UiSemantics, UiSemanticsOptions } from '__egret_types_egret3d__/packages/engine/dist/semantics/semanticTypes.d.ts';
/**
 * The rectangle on the stage that encloses a display object and what it holds, for the bounds of
 * a node. It is measured when it is called, so call it from `describe`.
 */
export function semanticBoundsOf(target: DisplayObject): SemanticBounds;
/** A semantic tree for the controls an application draws. It reads them; it holds no state of theirs. */
export function createUiSemantics(options?: UiSemanticsOptions): UiSemantics;
}
declare module '__egret_types_egret3d__/packages/engine/dist/semantics/semanticTypes.d.ts' {
/**
 * What a control is to someone who cannot see the canvas. The set is closed: it is the first
 * control set of the UI, and each role is projected to the page in one known way.
 */
export type SemanticRole = 'group' | 'image' | 'text' | 'button' | 'checkbox' | 'switch' | 'radiogroup' | 'radio' | 'listbox' | 'option' | 'list' | 'listitem' | 'scrollbar' | 'slider' | 'spinbutton' | 'progressbar' | 'tablist' | 'tab' | 'tabpanel' | 'menu' | 'menuitem' | 'dialog' | 'textbox' | 'status' | 'alert' | 'grid' | 'row' | 'gridcell' | 'columnheader' | 'tree' | 'treeitem' | 'heading';
/** What assistive technology may ask of a node: its activation, or the keyboard focus. */
export type SemanticAction = 'activate' | 'focus';
/** Whether a node is checked, not checked, or partly checked. */
export type SemanticChecked = boolean | 'mixed';
/** Whether a node runs across or down. */
export type SemanticOrientation = 'horizontal' | 'vertical';
/** How the rows of a grid are ordered by one of its columns. */
export type SemanticSort = 'ascending' | 'descending' | 'none';
/** Whether a semantic tree is active or closed. */
export type SemanticsState = 'active' | 'closed';
/** A rectangle in the logical coordinates of the stage, the ones picking uses. */
export interface SemanticBounds {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** The value of a range node and its least and greatest value. */
export interface SemanticRange {
    readonly now: number;
    readonly min: number;
    readonly max: number;
}
/** How many rows and columns a grid has in all, whether or not all of them are published. */
export interface SemanticExtent {
    readonly rows: number;
    readonly columns: number;
}
/** Where an item stands in its whole set, from one. A virtual list reports the set, not what is realized. */
export interface SemanticPosition {
    readonly index: number;
    readonly size: number;
}
/**
 * What a node is at this moment, read from the control that draws it. `describe` returns one of
 * these each time the tree is published, so there is no second copy of the state to keep in step.
 */
export interface SemanticDescription {
    readonly bounds: SemanticBounds;
    /** The accessible name. For a `text` node and a `heading` it is the text itself, and for a `status` or an `alert` the message, which may be empty. */
    readonly name?: string;
    /** The text of a `textbox`. */
    readonly value?: string;
    /** A hidden node is left out with everything under it, and what is under it is not asked. */
    readonly hidden?: boolean;
    readonly disabled?: boolean;
    /** Whether the node holds the keyboard focus of the application. At most one node may. */
    readonly focused?: boolean;
    /** `checkbox`, `switch` and `radio`. Only a checkbox may be 'mixed'. */
    readonly checked?: SemanticChecked;
    /** `option` and `tab`, which need it. A `row`, a `gridcell` and a `treeitem` say it where they are what is selected. */
    readonly selected?: boolean;
    /** `button`: whether what it opens is open. `treeitem`: whether what is under it shows; one with nothing under it does not say. */
    readonly expanded?: boolean;
    /** `dialog`: while a modal dialog is published, everything outside it is inert. */
    readonly modal?: boolean;
    /** `textbox`. */
    readonly multiline?: boolean;
    /** `listbox`, `grid` and `tree`: whether several of its options, rows or items may be selected at once. */
    readonly multiple?: boolean;
    /** `grid`: its rows and columns in all. */
    readonly extent?: SemanticExtent;
    /** `treeitem`, which needs it: how deep it is, from one. `heading`: its rank, from one to six. */
    readonly level?: number;
    /** `columnheader`: whether the rows are ordered by this column, and which way. One that does not say cannot be sorted by. */
    readonly sort?: SemanticSort;
    /** `scrollbar`, `slider` and `spinbutton`, which need it, and `progressbar`, which without it shows work of unknown length. */
    readonly range?: SemanticRange;
    /** `scrollbar`, `slider`, `tablist` and `menu`. */
    readonly orientation?: SemanticOrientation;
    /** `scrollbar`: the id of the node it scrolls. `tab`: the id of its panel. The node must be published with it. */
    readonly controls?: string;
    /** `radio`, `option`, `listitem`, `tab` and `menuitem`. For a `row` it is which row of the grid it is, and for a `gridcell` or a `columnheader` which column it is in. */
    readonly position?: SemanticPosition;
    /** Reading order among the nodes of one parent, lowest first. Equal values keep the order of addition. */
    readonly order?: number;
}
/** A node to add: its id, role and parent, how it is described, and what it does when activated or focused. */
export interface SemanticNodeOptions {
    /** One to 128 characters, distinct among the nodes of the tree. */
    readonly id: string;
    readonly role: SemanticRole;
    /** The id of the node this one is inside. Without it the node is at the top. */
    readonly parent?: string;
    readonly describe: () => SemanticDescription;
    /** The same activation a completed press or a key reaches. Without it the node cannot be activated. */
    readonly onActivate?: () => void;
    /** Moves the keyboard focus of the application to the control. Without it the node cannot be focused. */
    readonly onFocus?: () => void;
}
/** A node of the semantic tree; remove it to take it out. */
export interface SemanticNode {
    readonly id: string;
    readonly role: SemanticRole;
    readonly parent: string | undefined;
    /** False once the node, or a node it is inside, was removed. */
    readonly attached: boolean;
    /** Removes the node and everything inside it. The next publication no longer has them. */
    remove(): void;
}
/** One published node. Frozen, and the same object from one snapshot to the next while nothing in it changed. */
export interface SemanticSnapshotNode {
    readonly id: string;
    readonly role: SemanticRole;
    readonly parent: string | undefined;
    readonly name: string;
    readonly bounds: SemanticBounds;
    readonly disabled: boolean;
    readonly focused: boolean;
    /** Outside the modal dialog that is published last. An inert node refuses every action. */
    readonly inert: boolean;
    readonly actions: readonly SemanticAction[];
    readonly value: string | undefined;
    readonly checked: SemanticChecked | undefined;
    readonly selected: boolean | undefined;
    readonly expanded: boolean | undefined;
    readonly modal: boolean | undefined;
    readonly multiline: boolean | undefined;
    readonly multiple: boolean | undefined;
    readonly extent: SemanticExtent | undefined;
    readonly sort: SemanticSort | undefined;
    readonly level: number | undefined;
    readonly range: SemanticRange | undefined;
    readonly orientation: SemanticOrientation | undefined;
    readonly controls: string | undefined;
    readonly position: SemanticPosition | undefined;
}
/** The semantic tree as published: its revisions, its nodes and the focused one. */
export interface SemanticSnapshot {
    /** Grows by one with every publication that differs from the one before. */
    readonly revision: number;
    /** The layout revision the bounds belong to, as given to `publish`. */
    readonly layoutRevision: number | undefined;
    /** Every published node, a parent before what is inside it, in reading order. */
    readonly nodes: readonly SemanticSnapshotNode[];
    readonly focused: string | undefined;
}
/** A semantic tree to make: how many nodes it holds. */
export interface UiSemanticsOptions {
    /** Most nodes the tree holds at once. Defaults to 256, and is at most 4,096. */
    readonly maxNodes?: number;
}
/**
 * The semantic tree of a UI the application draws: what each control is, what it is called and
 * what state it is in. It is a description of the same controls, read from them at each
 * publication, and it performs the same activations. It draws nothing and touches no page.
 */
export interface UiSemantics {
    readonly state: SemanticsState;
    /** The last publication. Before the first it is revision 0 with no nodes. */
    readonly snapshot: SemanticSnapshot;
    /** Nodes held now, published or not. */
    readonly size: number;
    add(options: SemanticNodeOptions): SemanticNode;
    /**
     * Reads every node and publishes the tree as one snapshot. A failure publishes nothing and the
     * snapshot before it stays. A publication equal to the last returns that snapshot unchanged.
     */
    publish(layoutRevision?: number): SemanticSnapshot;
    /**
     * Performs an action on a published node. False when the node is not published, was removed,
     * is disabled or inert, or does not offer the action.
     */
    perform(id: string, action: SemanticAction): boolean;
    /** Told after each publication that differs. The returned function stops it. */
    observe(listener: (snapshot: SemanticSnapshot, previous: SemanticSnapshot) => void): () => void;
    onClose(listener: () => void): () => void;
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/semantics/semanticList.d.ts' {
import type { SemanticBounds, UiSemantics } from '__egret_types_egret3d__/packages/engine/dist/semantics/semanticTypes.d.ts';
/**
 * The rows of a managed virtual list, as nodes of a semantic tree.
 *
 * A virtual list realizes the rows that show and recycles the rest, so its nodes come and go with
 * every commit. This keeps one node for the list and one for each row that shows, reads their
 * places from what the root committed, and reports each row's position in the whole set of
 * records. It reads the root; it changes nothing in it but the focus a row is asked to take.
 */
/** What is read of a managed UI root. The root `createUiRoot` returns is one. */
export interface SemanticListSource {
    readonly id: string;
    snapshot(): {
        readonly committedRevision: number;
        readonly origin: {
            readonly x: number;
            readonly y: number;
        };
        readonly boxes: readonly {
            readonly id: string;
            readonly x: number;
            readonly y: number;
            readonly width: number;
            readonly height: number;
        }[];
    };
    list(id: string): {
        snapshot(): {
            readonly rows: readonly {
                readonly key: string;
                readonly index: number;
                readonly visible: boolean;
                readonly box: SemanticBounds;
            }[];
            readonly counters: {
                readonly recordCount: number;
            };
        };
        getFocus(): {
            readonly key: string | undefined;
        };
        focus(key: string | undefined, options?: {
            readonly visible?: boolean;
        }): void;
    };
}
/** What one row of a list says: its name, whether it is selected or disabled, its level and its place. */
export interface SemanticListRow {
    /** What the row is called. An option and a menu item need a name; a list item may leave it to the nodes inside it. */
    readonly name?: string;
    /** Options, where one that does not say is not selected, and the rows of a grid and the items of a tree, where saying it means that they are what is selected. */
    readonly selected?: boolean;
    /** Options, menu items, the rows of a grid and the items of a tree. */
    readonly disabled?: boolean;
    /** The items of a tree, which need it: how deep the item is, from one. */
    readonly level?: number;
    /** The items of a tree: whether what is under the item shows. One with nothing under it does not say. */
    readonly expanded?: boolean;
    /** The items of a tree: where the item stands among those under the same item, which is not where its row stands in the list. */
    readonly position?: {
        readonly index: number;
        readonly size: number;
    };
}
/** Semantics for a list control: its tree and list, its role and name, and how its rows are described. */
export interface UiListSemanticsOptions {
    readonly semantics: UiSemantics;
    readonly root: SemanticListSource;
    /** The id of the virtual list in the tree of the root. */
    readonly list: string;
    /** The id of the list node. Defaults to the id of the root, a slash, and the id of the list. A row adds a slash and its key. */
    readonly id?: string;
    /** The node the list is inside. */
    readonly parent?: string;
    /**
     * A 'list' of list items, which may hold other nodes, a 'listbox' of options, a 'menu' of menu items, a 'grid'
     * whose rows are the rows of the list and hold the cells the application adds, or a 'tree' whose items are the
     * rows that show, each at the depth it says. Defaults to 'list'.
     */
    readonly role?: 'list' | 'listbox' | 'menu' | 'grid' | 'tree';
    readonly name?: string;
    /** A list box, a grid or a tree only: several of its options, rows or items may be selected at once. Each still says whether it is. Defaults to false. */
    readonly multiple?: boolean;
    /** A grid only, which needs it: how many columns it has. */
    readonly columns?: number;
    /** A grid only: how many rows the application publishes above the first row of the list, such as a row of headers. Defaults to 0. */
    readonly rowOffset?: number;
    /**
     * Read at each publication. A list that says it is hidden is left out with its rows: the list of a
     * popup or a modal layer while that layer is closed. Its rows are then not asked.
     */
    readonly hidden?: () => boolean;
    /** Read at each publication for each row that shows. */
    readonly describeRow?: (key: string, index: number) => SemanticListRow;
    /** The activation of a row, the one a press or a key on it reaches. Without it a row cannot be activated. */
    readonly onActivateRow?: (key: string) => void;
    /** Whether a row may be asked to take the keyboard focus. The root then needs a keyboard. Defaults to false. */
    readonly focusable?: boolean;
    /** Called after the node of a row was added, so that nodes inside it can be added under `id`. They go with the row. */
    readonly onRowAdded?: (key: string, id: string) => void;
}
/** The semantic nodes of a list control and its rows; sync it when the rows change. */
export interface UiListSemantics {
    readonly id: string;
    /** The id of the node of a row, whether or not the row shows now. */
    rowId(key: string): string;
    /** The part of a row that the list shows, on the stage, as of the last synchronization: what a cell inside it is measured from. Nothing for a row that does not show. */
    rowBounds(key: string): SemanticBounds | undefined;
    /**
     * Brings the nodes to the rows of the last commit: removes those that no longer show, moves those
     * that stayed, adds those that show now. Returns the committed revision, which is what `publish`
     * takes. When the tree refuses a new row, none of the new rows is added and the refusal is thrown.
     */
    sync(): number;
    /** Removes the list node and every row. */
    dispose(): void;
}
/**
 * The rectangle on the stage of a box a managed UI root laid out: a leaf, a row, a column or a
 * list, by its id in the tree of the root. It is read from the last commit when it is called, so
 * call it from `describe`. A box the root has not laid out has no size, at the origin of the root.
 */
export function semanticBoxOf(root: Pick<SemanticListSource, 'snapshot'>, id: string): SemanticBounds;
/** Semantic nodes for a list control and its rows, kept in step with the control. */
export function createUiListSemantics(options: UiListSemanticsOptions): UiListSemantics;
}
declare module '__egret_types_egret3d__/packages/engine/dist/ui/viewSession.d.ts' {
export { createPlayViewSession } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewSession.d.ts';
export type { GameViewSession, GameViewSessionHooks, GameViewDialogsLifecycle, PlayView, PlayViewBinding, PlayViewEditOptions, PlayViewOptions } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewSession.d.ts';
export type { GameViewHost, GameViewEditor, GameViewTextInputRequest, GameViewText, GameViewTextOptions, GameViewImageOptions, GameViewKeySample } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewHost.d.ts';
export { pointerTapActivation, semanticTapActivation, directViewActivation, viewTapActivation } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewActivation.d.ts';
export type { PlayActivationSource, PlayTapActivation, PlayViewActivation } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewActivation.d.ts';
export { rectanglePolygon, polygonBounds, intersectClipPolygons, clippedDisplayRect } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewGeometry.d.ts';
export type { ClipPoint } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewGeometry.d.ts';
export { createPlayViewScrolls } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewScroll.d.ts';
export type { PlayViewScroll, PlayScrollViewport } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewScroll.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/ui/gameViewSession.d.ts' {
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Sprite } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { ParagraphCache } from '__egret_types_egret3d__/packages/engine/dist/paragraph.d.ts';
import type { UiSemantics } from '__egret_types_egret3d__/packages/engine/dist/semantics.d.ts';
import type { GameViewHost as PlayGame, GameViewKeySample, GameViewEditor, GameViewTextInputRequest } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewHost.d.ts';
import type { PlayViewActivation } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewActivation.d.ts';
import type { ViewDescription, ViewPart, ViewRect, ViewVariant } from '__egret_types_egret3d__/packages/engine/dist/ui/gameView.d.ts';
import type { PlayViewScroll } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewScroll.d.ts';
/** How one named part follows the game's state. Each function is given the state and read every frame. */
export interface PlayViewBinding<S = unknown> {
    /** The words of a text, a button or a toggle. */
    readonly text?: (state: S) => string | number;
    /** Image address; undefined or empty clears the picture. The latest requested address alone may replace it. */
    readonly src?: (state: S) => string | undefined;
    /**
     * A number shown in words: `pick` reads it, `format` writes it (whole numbers unless given), and with `roll`, in
     * seconds, the words count up or down to a new number instead of jumping.
     */
    readonly pick?: (state: S) => number;
    readonly format?: (value: number) => string;
    readonly roll?: number;
    /** Retain the last raster of a non-actionable short text while its next words prepare. Numeric pick defaults to this outside actions. */
    readonly retainLastText?: boolean;
    /** How full a bar is, 0 to 1. */
    readonly value?: (state: S) => number;
    /** Whether a toggle is on. */
    readonly checked?: (state: S) => boolean;
    /** A tab's current selected state. The game still owns selection and its visual style. */
    readonly selected?: (state: S) => boolean;
    /** Whether a button or a toggle cannot be used now: drawn grey, and a press does nothing. */
    readonly disabled?: (state: S) => boolean;
    readonly visible?: (state: S) => boolean;
    /** The current accessible name, independently of drawn text. Empty names fall back to the part default. */
    readonly label?: (state: S) => string;
    /** The colour of words, of a button, of a bar's fill or of a card. */
    readonly color?: (state: S) => number;
    /** What a press of a button, a toggle or a panel does. */
    readonly tap?: (state: S, activation: PlayViewActivation) => void;
    /** Answer only a direct pointer hit, without stopping ancestor handlers. */
    readonly tapTargetOnly?: boolean;
    /** For a panel with tap: keep the pointer action without keyboard, pad or semantic focus and activation. */
    readonly pointerOnly?: boolean;
    /** A red dot at the top right corner of a button, a toggle, a text or a panel: a count, or true for a dot alone. */
    readonly badge?: (state: S) => number | boolean;
}
/** A view to make: where its state comes from, its bindings, and who is told when its parts are made. */
export interface PlayViewOptions<S = unknown> {
    /** The state bindings read: an object, or a function that returns it. */
    readonly state?: S | (() => S);
    /** A binding for each named part that follows the state or answers a press. A name the view does not have is refused. */
    readonly bind?: {
        readonly [name: string]: PlayViewBinding<S>;
    };
    /** Called after the parts are made, and again when the screen turns to the other set of parts. */
    readonly built?: (view: PlayView<S>) => void;
    /** An existing cache for width-wrapped labels and button descriptions. The caller owns the cache. */
    readonly paragraphCache?: ParagraphCache;
    /** Give this nonmodal view standard D-pad navigation and A activation. The top modal gets these automatically. */
    readonly gamepad?: boolean;
    /** The named control that a modal focuses on opening, if it can be revealed and focused. */
    readonly initialFocus?: string;
    /** Handle Escape or the pad's B on the top modal. Close the view here to restore its previous focus. */
    readonly dismiss?: (view: PlayView<S>) => void;
    /** Handle a fresh pad Start press on the top modal while the game is paused. */
    readonly resume?: (view: PlayView<S>) => void;
}
/** Native text input over the current clipped rectangle of a named view part. */
export type PlayViewEditOptions = Omit<GameViewTextInputRequest, 'x' | 'y' | 'width' | 'height'>;
/** A view on the screen. It is also a screen's handle: open one from a screen stack's `open` and it shows, hides and closes with the screen. */
export interface PlayView<S = unknown> {
    /** The sprite of a named part, to add to, tween or give gestures; another after the screen turns to other parts. */
    get(name: string): Sprite;
    /** The authored layout box in the game's design units; not moved by scrolling or display transforms. */
    rect(name: string): ViewRect;
    /** The transformed, clipped visible box in logical Stage units, or undefined when hidden or fully clipped. */
    visibleRect(name: string): ViewRect | undefined;
    /** Readiness of a named part’s current single-line text revision; undefined if it has no such text. */
    textReady(name: string): Promise<void> | undefined;
    /** Whether a named part, and every panel it is in, shows. */
    shows(name: string): boolean;
    /** The red dot a named part shows now: its count, true for a dot alone, or false for none. */
    badge(name: string): number | boolean;
    /** The position of a named scroll panel. The handle follows the name through a layout change. */
    scroll(name: string): PlayViewScroll;
    /** Which parts are used: `'tablet'` or `'tabletPortrait'` on a tablet, `'portrait'` upright, `'landscape'` for the root. */
    readonly variant: ViewVariant;
    readonly visible: boolean;
    /** The name of this view's currently actionable focused part, if any. */
    readonly focused: string | undefined;
    /** Focus a named part, revealing it within a scroll viewport if needed. Returns false if it cannot take focus. */
    focus(name: string): boolean;
    /** Edit an actionable part with the browser's native input and IME. */
    edit(name: string, options: PlayViewEditOptions): boolean;
    /** True while this view owns the active native text input. */
    readonly editing: boolean;
    /** Cancel the active edit if this view owns it. */
    cancelEdit(): void;
    /**
     * Replace the children of a named panel, using each direct child's name as its stable key.
     * Unchanged rows retain their sprites, text, resource borrows and focus; bindings are replaced for those children.
     * Pass both variants' common row descriptions here; their enclosing panel layouts can differ.
     * This materializes the rows, not a virtual list.
     */
    replaceChildren(name: string, children: readonly ViewPart[], bind?: Readonly<Record<string, PlayViewBinding<S>>>): void;
    /** Reads the bindings now, rather than at the end of the frame. */
    refresh(): void;
    show(): void;
    hide(): void;
    cover(): void;
    reveal(): void;
    /** Whether presses reach it: a screen stack takes them away from what is not in front. */
    activate(): void;
    deactivate(): void;
    close(): void;
    dispose(): void;
}
/** Views of one play game: made by `game.view`, read every frame, placed again when the screen changes. */
type ParagraphModule = Pick<typeof import('__egret_types_egret3d__/packages/engine/dist/paragraph.d.ts'), 'createParagraph'>;
export interface GameViewDialogsLifecycle {
    readonly asking: boolean;
    isSelection(view: PlayView): boolean;
    tick(seconds: number): void;
    arrange(): void;
    answerAll(): void;
    endHints(): void;
}
export interface GameViewSessionHooks {
    readonly failed: (cause: unknown) => void;
    readonly semantics: () => UiSemantics | undefined;
    readonly uiScale?: () => number;
    readonly createEditor?: (width: number, height: number, onError: (cause: unknown) => void) => GameViewEditor;
    readonly paragraphModule?: () => Promise<ParagraphModule>;
    readonly createDialogs?: (context: {
        view<S>(description: ViewDescription, options?: PlayViewOptions<S>): PlayView<S>;
        uiScale: () => number;
        topView: () => PlayView | undefined;
        failed: (cause: unknown) => void;
    }) => GameViewDialogsLifecycle;
}
export interface GameViewSession {
    view<S>(description: ViewDescription, options?: PlayViewOptions<S>): PlayView<S>;
    readonly editing: boolean;
    readonly asking: boolean;
    readonly modalActive: boolean;
    /** An existing named view control currently owns this interactive display target. */
    isInteractivePart(node: DisplayObject): boolean;
    keyDown(event: GameViewKeySample, embedded: boolean): boolean;
    padButtons(pressed: ReadonlySet<string>, legacyAsking: boolean): ReadonlySet<string>;
    wheel(x: number, y: number, delta: number, mode: number): boolean;
    tick(seconds: number): void;
    arrange(): void;
    reset(): void;
}
/** Shared declaration, painting, scroll, focus and binding owner for browser and native host adapters. */
export function createPlayViewSession(game: PlayGame, hooks: GameViewSessionHooks): GameViewSession;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/ui/gameViewHost.d.ts' {
import type { DisplayObject, Graphics, Sprite } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/core/Engine.d.ts';
import type { PointerInput } from '__egret_types_egret3d__/packages/engine/dist/input.d.ts';
import type { ViewRect } from '__egret_types_egret3d__/packages/engine/dist/ui/gameView.d.ts';
import type { PlayTapActivation } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewActivation.d.ts';
export interface GameViewTextOptions {
    readonly x?: number;
    readonly y?: number;
    readonly size?: number;
    readonly color?: number;
    readonly align?: 'left' | 'center' | 'right';
    readonly bold?: boolean;
    readonly fontFamily?: string;
    readonly fontWeight?: number;
    readonly italic?: boolean;
    readonly layer?: 'ui' | 'world' | Sprite;
    readonly baseline?: 'top' | 'middle';
    readonly locale?: string;
    readonly retainLastText?: boolean;
}
export interface GameViewText extends Sprite {
    get text(): string;
    set text(value: string | number);
    color: number;
    size: number;
    readonly ready: Promise<void>;
}
export interface GameViewImageOptions {
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly smooth?: boolean;
    readonly layer?: 'ui' | 'world' | Sprite;
}
export interface GameViewHost {
    readonly engine: Engine;
    readonly ui: Sprite;
    readonly screen: ViewRect;
    readonly safe: ViewRect;
    readonly orientation: 'portrait' | 'landscape';
    readonly paused: boolean;
    readonly surface: {
        readonly screen: {
            readonly width: number;
            readonly height: number;
            readonly scale: number;
        };
        readonly stage: DisplayObject;
        readonly pointer: PointerInput | undefined;
    };
    sprite(draw?: (graphics: Graphics) => void, layer?: Sprite): Sprite;
    remove(node: DisplayObject): void;
    text(words: string | number, options?: GameViewTextOptions): GameViewText;
    image(url: string, options?: GameViewImageOptions): Promise<Sprite>;
    onTap(node: DisplayObject, callback: (activation: PlayTapActivation) => void, options?: {
        readonly name?: string;
    }): void;
}
export interface GameViewKeySample {
    readonly code: string;
    readonly shiftKey: boolean;
    readonly altKey: boolean;
    readonly ctrlKey: boolean;
    readonly metaKey: boolean;
    readonly repeat: boolean;
}
/** Native editing adapters own platform projection and cancellation. */
export interface GameViewTextInputRequest extends ViewRect {
    readonly value?: string;
    readonly multiline?: boolean;
    readonly password?: boolean;
    readonly maxLength?: number;
    readonly placeholder?: string;
    readonly placeholderColor?: number;
    readonly label?: string;
    readonly locale?: string;
    readonly inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email' | 'url' | 'search' | 'none';
    readonly enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
    readonly fontFamily?: string;
    readonly fontSize?: number;
    readonly fontWeight?: number | 'normal' | 'bold';
    readonly lineHeight?: number;
    readonly color?: number;
    readonly backgroundColor?: number;
    readonly textAlign?: 'left' | 'center' | 'right';
    readonly padding?: number;
    readonly select?: 'all' | 'end';
    readonly blur?: 'commit' | 'cancel';
    readonly onChange?: (change: {
        readonly value: string;
        readonly composing: boolean;
    }) => void;
    readonly onCommit?: (value: string) => void;
    readonly onCancel?: () => void;
}
export interface GameViewEditor {
    open(request: GameViewTextInputRequest): void;
    cancel(): void;
    move(rectangle: ViewRect): void;
    resize(width: number, height: number): void;
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/input.d.ts' {
/** Optional input: no browser listeners or renderer are loaded by this entry. */
export { createPointerInput } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInput.d.ts';
export type { PointerInput, PointerInputOptions, PointerInputEvents, PointerNotification, PointerCancelReason, PointerContact, PointerEventKind, PointerSample, PointerSession, PointerType, PointerUpdate, PointerRouterState } from '__egret_types_egret3d__/packages/engine/dist/input/pointerInputTypes.d.ts';
export { createKeyboardInput } from '__egret_types_egret3d__/packages/engine/dist/input/keyboardInput.d.ts';
export type * from '__egret_types_egret3d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/ui/gameViewActivation.d.ts' {
import type { DisplayObject, Event } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
type PointerType = 'mouse' | 'touch' | 'pen';
type TapEvent = Pick<Event<unknown>, 'target' | 'stopPropagation'> & {
    readonly payload: {
        readonly globalX: number;
        readonly globalY: number;
        readonly session: {
            readonly pointerType: PointerType;
            readonly pointerId: number;
        };
    };
};
/** Where an activation came from. Keyboard, semantics and the gamepad have no pointer position. */
export type PlayActivationSource = PointerType | 'keyboard' | 'semantic' | 'gamepad';
type PointerPosition = {
    readonly source: PointerType;
    readonly pointerId: number;
    /** The end contact in stage coordinates, as opposed to the game's design coordinates. */
    readonly stageX: number;
    readonly stageY: number;
    /** In the current target's coordinates. Absent if its transform cannot be inverted during dispatch. */
    readonly localX?: number;
    readonly localY?: number;
};
type NoPointerPosition<S> = {
    readonly source: S;
    readonly pointerId?: never;
    readonly stageX?: never;
    readonly stageY?: never;
    readonly localX?: never;
    readonly localY?: never;
};
interface TapTarget<T> {
    /** The original hit and the listener currently receiving it. */
    readonly target: T;
    readonly currentTarget: T;
    /** Stop this pointer tap before it reaches any further ancestors. Effective during the callback only. */
    stopPropagation(): void;
}
/** The information supplied to game.onTap. */
export type PlayTapActivation = TapTarget<DisplayObject> & (PointerPosition | NoPointerPosition<'semantic'>);
/** The second argument of a view's tap binding; target and currentTarget are part names, if named. */
export type PlayViewActivation = TapTarget<string | undefined> & (PointerPosition | NoPointerPosition<'keyboard' | 'semantic' | 'gamepad'>) & {
    /** True even for an unnamed part when it is the original hit; false for an ancestor receiving a bubbled tap. */
    readonly isTarget: boolean;
};
/** A snapshot of the current visit to a pointer event, never a retained mutable dispatcher. */
export function pointerTapActivation(node: DisplayObject, event: TapEvent): PlayTapActivation;
export function semanticTapActivation(node: DisplayObject): PlayTapActivation;
export function directViewActivation(name: string | undefined, source: 'keyboard' | 'semantic' | 'gamepad'): PlayViewActivation;
export function viewTapActivation(activation: PlayTapActivation, currentTarget: string | undefined, target: string | undefined): PlayViewActivation;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/ui/gameViewScroll.d.ts' {
import type { Sprite } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { GameViewHost as PlayGame } from '__egret_types_egret3d__/packages/engine/dist/ui/gameViewHost.d.ts';
import type { ViewRect } from '__egret_types_egret3d__/packages/engine/dist/ui/gameView.d.ts';
/** The scroll position of a named viewport, in its own logical units. */
export interface PlayViewScroll {
    readonly offset: number;
    readonly maximum: number;
    scrollTo(offset: number): boolean;
    scrollBy(delta: number): boolean;
    page(direction: -1 | 1): boolean;
}
export interface PlayScrollViewport extends PlayViewScroll {
    readonly content: Sprite;
    readonly viewport: Sprite;
    readonly captureTarget: Sprite;
    enabled(): boolean;
    layout(width: number, height: number, contentHeight: number): void;
    reveal(node: Sprite, bounds: ViewRect): void;
    dispose(): void;
}
/** Owns one touch stream for the viewports in a game. Nested viewports claim the nearest eligible ancestor. */
export function createPlayViewScrolls(game: PlayGame): {
    create: (viewport: Sprite, offset: number, enabled: () => boolean) => PlayScrollViewport;
    wheel(x: number, y: number, delta: number, mode: number): boolean;
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/ui/gameViewGeometry.d.ts' {
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { ViewRect as ScreenRect } from '__egret_types_egret3d__/packages/engine/dist/ui/gameView.d.ts';
export interface ClipPoint {
    readonly x: number;
    readonly y: number;
}
export function rectanglePolygon({ x, y, width, height }: ScreenRect, node?: DisplayObject): ClipPoint[];
/** Intersect two convex shapes before enclosing the actual remaining polygon. */
export function intersectClipPolygons(points: ClipPoint[], clip: readonly ClipPoint[]): ClipPoint[];
export function polygonBounds(points: readonly ClipPoint[]): ScreenRect | undefined;
/** Screen is an additional clip for semantic projection only, not native diagnostics. */
export function clippedDisplayRect(node: DisplayObject, area: ScreenRect, screen?: ScreenRect): ScreenRect | undefined;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playDialogs.d.ts' {
import type { PlayGame } from '__egret_types_egret3d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import type { PlayView, PlayViewOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play/playView.d.ts';
import type { ViewDescription, ViewSkin } from '__egret_types_egret3d__/packages/engine/dist/web/view.d.ts';
/** A valued item in a native, scrollable selection dialog. */
export interface PlaySelectChoice<T extends string | number = string> {
    readonly value: T;
    readonly text: string;
    readonly disabled?: boolean;
}
/** The current selection, visible title, cancellation label and skin. */
export interface PlaySelectOptions<T extends string | number = string> {
    readonly value?: T;
    readonly title?: string;
    readonly cancel?: string;
    readonly skin?: Partial<ViewSkin>;
    /** Close the choice without selecting a value. */
    readonly signal?: AbortSignal;
}
/** A question to answer yes or no: the words of its two buttons, and a title over the question. */
export interface PlayConfirmOptions {
    /** `'OK'` unless given. */
    readonly yes?: string;
    /** `'Cancel'` unless given. */
    readonly no?: string;
    readonly title?: string;
    /** The same theme as a view: colours, text size and modal dim. */
    readonly skin?: Partial<ViewSkin>;
    /** Cancel button colour; retains its original slate unless given. */
    readonly noColor?: number;
}
/** One action a hint bar names: the key, the pad button and what a finger does for it. */
export interface PlayHint {
    /** What it does, as the player reads it: `'Jump'`. */
    readonly action: string;
    /** The key, as `game.keys` names it: `'space'`, `'escape'`, `'z'`. */
    readonly key?: string;
    /** The pad button, as `game.keys` names it without `pad:`: `'a'`, `'start'`. */
    readonly pad?: string;
    /** What a finger does, such as `'Tap'`; without it the hint is not shown on a touch screen. */
    readonly touch?: string;
}
/** A hint bar on the screen. */
export interface PlayHints {
    /** Names other actions. */
    set(list: readonly PlayHint[]): void;
    readonly visible: boolean;
    /** What it says now, one string a hint, such as `'Space Jump'`. */
    readonly shown: readonly string[];
    dispose(): void;
}
/** Loading to show: its words, and how many functions run at once. */
export interface PlayLoadingOptions {
    /** `'Loading'` unless given. */
    readonly label?: string;
    /** How many of the functions given run at once: 4 unless given. Promises given are already running. */
    readonly atOnce?: number;
}
/** What a game's ready-made views are made with. */
export interface PlayDialogsContext {
    readonly game: PlayGame;
    /** Makes a view from a description, as `game.view` does. */
    view<S>(description: ViewDescription, options?: PlayViewOptions<S>): PlayView<S>;
    /** How much larger than the game's units a view is drawn. */
    readonly uiScale: () => number;
    /** The view that takes the input now, the top modal one, if any. */
    readonly topView: () => PlayView | undefined;
    /** Tells the game of a failure, which stops it. */
    readonly failed: (cause: unknown) => void;
}
/** A game's ready-made views, and what its views do with them each frame. */
export interface PlayDialogs {
    confirm(message: string, options?: PlayConfirmOptions): Promise<boolean>;
    select<T extends string | number>(choices: readonly PlaySelectChoice<T>[], options?: PlaySelectOptions<T>): Promise<T | undefined>;
    hints(list: readonly PlayHint[]): PlayHints;
    loading<T>(tasks: readonly (Promise<T> | (() => T | Promise<T>))[], options?: PlayLoadingOptions): Promise<T[]>;
    /** Whether a question or a choice is open. */
    readonly asking: boolean;
    /** Whether a view is a list of choices, which the arrow keys move through. */
    isSelection(view: PlayView): boolean;
    /** Each frame, before the views: an open question takes its keys, and the hints follow the player's device. */
    tick(seconds: number): void;
    /** The screen changed: an open question is laid out again. */
    arrange(): void;
    /** A restart: an open question is answered no, and every choice is closed without a value. */
    answerAll(): void;
    /** A restart: the hints end. */
    endHints(): void;
}
/** Makes the ready-made views of a game. */
export function createPlayDialogs(context: PlayDialogsContext): PlayDialogs;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/viewParts.d.ts' {
import type * as Shared from '__egret_types_egret3d__/packages/engine/dist/ui/gameView.d.ts';
export type { Badges, CompactOptions, Request } from '__egret_types_egret3d__/packages/engine/dist/ui/gameView.d.ts';
export const createBadges: typeof Shared.createBadges;
export const createRequest: typeof Shared.createRequest;
export const formatCompact: typeof Shared.formatCompact;
export const keyCap: typeof Shared.keyCap;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/gestures.d.ts' {
import { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import { gameDragRuntime } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { PointerInput } from '__egret_types_egret3d__/packages/engine/dist/web/pointer.d.ts';
/** Where a gesture is: on the stage, and in the object's own units. */
export interface GesturePoint {
    readonly x: number;
    readonly y: number;
    readonly localX: number;
    readonly localY: number;
}
/** A drag: where it is, how far it moved since the last, and since it started. */
export interface GestureDrag extends GesturePoint {
    readonly phase: 'start' | 'move' | 'end' | 'cancel';
    readonly dx: number;
    readonly dy: number;
    readonly totalX: number;
    readonly totalY: number;
}
/** A swipe: its main direction, its speed in stage units a second, and how far it went. */
export interface GestureSwipe {
    readonly direction: 'left' | 'right' | 'up' | 'down';
    readonly speed: number;
    readonly dx: number;
    readonly dy: number;
}
/** Two fingers: how far apart against how they started, how far they turned, in degrees, and their middle. */
export interface GesturePinch {
    readonly phase: 'start' | 'move' | 'end' | 'cancel';
    readonly scale: number;
    readonly rotation: number;
    readonly x: number;
    readonly y: number;
}
/** What to recognize on an object, and what is called. Give only the callbacks the game uses. */
export interface GestureOptions {
    readonly engine: Engine;
    readonly scope: Scope;
    readonly input: PointerInput;
    /** The object: it must take pointer input (`touchEnabled`), and what is inside it counts as it. */
    readonly target: DisplayObject;
    readonly onTap?: (at: GesturePoint) => void;
    readonly onDoubleTap?: (at: GesturePoint) => void;
    readonly onHold?: (at: GesturePoint) => void;
    readonly onDrag?: (drag: GestureDrag) => void;
    readonly onSwipe?: (swipe: GestureSwipe, at: GesturePoint) => void;
    readonly onPinch?: (pinch: GesturePinch) => void;
    /**
     * A press of the mouse's secondary (usually right) button that ends within `slop` of where it began. A mouse press
     * of any button but the primary one never makes a tap, double tap, long press, drag, swipe or pinch.
     */
    readonly onSecondaryTap?: (at: GesturePoint) => void;
    /** How far a contact moves, in stage units, before it is a drag and no longer a tap or a press. 12 unless given. */
    readonly slop?: number;
    /** Seconds of a still press before it is a long press. 0.5 unless given. */
    readonly holdSeconds?: number;
    /** Seconds between two taps that make a double tap. 0.3 unless given. */
    readonly doubleTapSeconds?: number;
    /** Stage units a second at the end of a drag that make it a swipe. 600 unless given. */
    readonly swipeSpeed?: number;
}
/** Recognized gestures of an object; ended with `dispose` or with its scope. */
export interface Gestures {
    dispose(): void;
}
/**
 * Recognizes gestures on an object. A tap is told at once; a second tap soon after and near it is also a double tap.
 * A still press of `holdSeconds` is a long press and is then no tap. A contact that moves more than `slop` is a drag
 * from then on, and a drag that ends fast enough is also a swipe. While two contacts are down on the object they are a
 * pinch, and neither is a tap, a press or a drag.
 */
export function createGestures(options: GestureOptions): Gestures;
export type { DropTarget, DragSource, DragAndDropOptions, DragAndDrop } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
export const createDragAndDrop: typeof gameDragRuntime.createDragAndDrop;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/play/playActivation.d.ts' {
import type * as Shared from '__egret_types_egret3d__/packages/engine/dist/ui/viewSession.d.ts';
export type { PlayActivationSource, PlayTapActivation, PlayViewActivation } from '__egret_types_egret3d__/packages/engine/dist/ui/viewSession.d.ts';
export const pointerTapActivation: typeof Shared.pointerTapActivation;
export const semanticTapActivation: typeof Shared.semanticTapActivation;
export const directViewActivation: typeof Shared.directViewActivation;
export const viewTapActivation: typeof Shared.viewTapActivation;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/index.d.ts' {
export { WebGL2Renderer3D, createWebGL2Renderer3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/WebGL2Renderer3D.d.ts';
export type { WebGL2GeometryPreparationOptions, WebGL2PlainProgramVariant3D, WebGL2ProgramVariant3D, WebGL2Renderer3DOptions } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/WebGL2Renderer3D.d.ts';
export type { World3DFrameMetrics, World3DFramePass, World3DGpuTiming, World3DPassKind, World3DViewKind } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/webGL2FrameMetrics3D.d.ts';
export * from '__egret_types_egret3d__/packages/engine/dist/web/world3d/shared3D.d.ts';
export { play3d, play3dAttached, PlayThing3D, PlayLamp3D, PLAY_LOOKS_3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/BrowserPlay3D.d.ts';
export type { Play3DAttachedOptions, Play3DAttachedSession, Play3DGame, Play3DOptions, PlayBurst3D, PlayCamera3D, PlayFollow3D, PlayLampOptions3D, PlayLook3D, PlayLookName3D, PlayPlace3D, PlayWeather3D, PlayWeatherOptions3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/BrowserPlay3D.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/WebGL2Renderer3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import type { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Scene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import type { PlanarReflectionPass3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Water3D.d.ts';
import { RenderTarget3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import type { CompressedFormat3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import type { PostProcessSettings3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/post3D.d.ts';
import type { Renderer3D, Renderer3DInfo, ToneMapping3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/frame3D.d.ts';
import type { World3DFrameMetrics } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/webGL2FrameMetrics3D.d.ts';
/** A WebGL2 renderer to make: its canvas and context, its tone mapping and exposure, its shadows, and what is called when the context is lost and restored. */
export interface WebGL2Renderer3DOptions {
    readonly canvas: HTMLCanvasElement | OffscreenCanvas;
    readonly antialias?: boolean;
    /** Keep an alpha channel so the page shows through where nothing is drawn. */
    readonly alpha?: boolean;
    readonly powerPreference?: WebGLPowerPreference;
    readonly preserveDrawingBuffer?: boolean;
    /**
     * 'direct' (default) resizes the canvas backing as requested. 'stable' keeps an already
     * presented backing and resizes an internal GPU scene target, then presents it to the canvas.
     * In stable mode use renderer.renderSize for the scene/camera aspect instead of canvas.width/height.
     */
    readonly presentationResize?: 'direct' | 'stable';
    readonly toneMapping?: ToneMapping3D;
    readonly exposure?: number;
    readonly shadows?: boolean;
    /** Edge of the shared shadow atlas in texels; each shadow light receives a quarter. */
    readonly shadowAtlasSize?: number;
    readonly onContextLost?: () => void;
    readonly onContextRestored?: () => void;
}
/** One material program for an expected draw. Color flags describe the view and its available inputs. */
export interface WebGL2ProgramVariant3D {
    readonly mesh: Mesh3D;
    readonly material: Material3D;
    readonly pass?: 'color' | 'shadow' | 'depth-prepass';
    /** The render output target. An enabled post chain uses its own HDR scene target. */
    readonly target?: RenderTarget3D;
    /** Reflected output and object selection. The reflection has no post chain. */
    readonly reflection?: PlanarReflectionPass3D;
    readonly fog?: boolean;
    readonly environment?: boolean;
    readonly receiveShadows?: boolean;
    readonly softDepth?: boolean;
    readonly transmission?: boolean;
}
/** An expected ordinary mesh draw before its Mesh3D exists. Animated skin, instanced and reflected draws need a mesh. */
export type WebGL2PlainProgramVariant3D = Omit<WebGL2ProgramVariant3D, 'mesh' | 'reflection'> & {
    readonly geometry: Geometry3D;
    readonly mesh?: never;
    readonly reflection?: never;
    /** The future ordinary mesh's receiveShadow property (default true). */
    readonly receiveShadow?: boolean;
};
/** Bounded, cooperative preparation of the renderer's ordinary geometry cache. */
export interface WebGL2GeometryPreparationOptions {
    /** Main-thread milliseconds per slice (0.25–16, default 4). A single geometry upload is atomic. */
    readonly budgetMs?: number;
    /** Maximum geometries per slice (1–64, default 16). */
    readonly maxPerSlice?: number;
    /** Stop before the next geometry; completed cache entries remain available to draws. */
    readonly signal?: AbortSignal;
}
/** Draws 3D scenes with WebGL2: set its size, render a scene from a camera, and read what it drew. */
export class WebGL2Renderer3D implements Renderer3D {
    #private;
    readonly canvas: HTMLCanvasElement | OffscreenCanvas;
    toneMapping: ToneMapping3D;
    exposure: number;
    shadowsEnabled: boolean;
    /** Bloom, color grading and FXAA; set `enabled` to turn the chain on. */
    readonly postProcess: PostProcessSettings3D;
    viewport: readonly [number, number, number, number] | undefined;
    autoClear: boolean;
    readonly presentationResize: 'direct' | 'stable';
    readonly info: Renderer3DInfo;
    constructor(options: WebGL2Renderer3DOptions);
    get isContextLost(): boolean;
    /**
     * Link the requested draws without rendering. With includeAutoInstancing, also warm the
     * matrix-only batch program that eligible plain meshes may use once enough are visible.
     */
    preparePrograms(requests: readonly (WebGL2ProgramVariant3D | WebGL2PlainProgramVariant3D)[], options?: {
        readonly includeAutoInstancing?: boolean;
    }): Promise<void>;
    /**
     * Upload an explicit list of geometries into the normal draw cache, without a draw or
     * shader link. Yield before and between bounded slices, restoring touched GL bindings.
     * This is CPU submission scheduling, not a GPU completion fence.
     */
    prepareGeometries(geometries: readonly Geometry3D[], options?: WebGL2GeometryPreparationOptions): Promise<void>;
    /** The underlying context, for advanced interop. Restore any state you change. */
    get context(): WebGL2RenderingContext;
    /** Actual scene rendering size; the stable presentation canvas can have different backing dimensions. */
    get renderSize(): Readonly<{
        width: number;
        height: number;
    }>;
    private resizeOutput;
    /** Resize the scene; stable presentation keeps the backing after its first successful canvas draw. */
    setSize(width: number, height: number, pixelRatio?: number): void;
    /** Match the scene size to the canvas CSS size. Returns true when the scene size changed. */
    resizeToDisplaySize(pixelRatio?: number): boolean;
    /**
     * Draw one frame to the canvas, or into `target` when given. Returns false
     * when the context is lost and nothing was drawn.
     */
    /**
     * Draw runs of plain meshes that share a geometry and a material as one
     * instanced draw each, in the main view and in shadow maps. On by default;
     * the meshes themselves are untouched.
     */
    get autoInstancing(): boolean;
    set autoInstancing(value: boolean);
    /**
     * Light point lights past the eight a frame lights directly through a tiled list: each pixel visits only the
     * lights whose range reaches its screen tile, up to 32 a tile and 256 in all. On by default.
     */
    get tiledLights(): boolean;
    set tiledLights(value: boolean);
    /** Writes the tiled lights for this view and binds their table; an empty table when there are none. */
    private bindTiledLights;
    /** Measure the WebGL2 renderer calls made synchronously by one application frame. */
    measureFrame(draw: () => void, options?: {
        readonly gpuTiming?: boolean;
    }): World3DFrameMetrics;
    /** Resolve ready GPU samples without waiting. Call from a later browser turn. */
    pollFrameTimings(): void;
    render(scene: Scene3D, camera: Camera3D, target?: RenderTarget3D): boolean;
    /** Draw the view prepared by PlanarReflection3D and identify it in frame metrics. */
    renderReflection(scene: Scene3D, camera: Camera3D, target: RenderTarget3D): boolean;
    /** Draw the mirror directly with its own output, shadows and object selection. */
    renderReflectionPass(scene: Scene3D, camera: Camera3D, pass: PlanarReflectionPass3D): boolean;
    private recordReflection;
    /** The retained mirror image must still belong to the live WebGL2 context. */
    reuseReflection(target: RenderTarget3D): boolean;
    private renderMeasuredView;
    private isPresentationTarget;
    private renderOutput;
    /** A GPU-only copy of the already encoded canvas output, with filtering across internal sizes. */
    private presentStableOutput;
    private renderView;
    /** Draw the scene into the half-float chain target, then post-process into the output. */
    private renderPost;
    /** Copy the output drawn so far into a texture on the scene-color unit. */
    private grabScene;
    private resetState;
    /** std140 blocks stay active even when unused, so the buffer must be bound before the shadow pass. */
    private bindFrameBlock;
    private uploadFrameBlock;
    private createShadowAtlas;
    private renderShadows;
    /** Draw the depth of the opaque scene, as the camera sees it, into a texture of the output's size. */
    private renderSceneDepth;
    private readonly depthItem;
    private drawDepth;
    private selectProgram;
    private programRequest;
    private applyMaterial;
    private applyState;
    private meshProgramVariant;
    private draw;
    /** Upload the strongest morph influences; the shader blends at most a fixed number. */
    private applyMorph;
    private drawSkybox;
    private assertReadbackAvailable;
    private readFramebuffer;
    /** Read back RGBA8 pixels of the last frame; requires preserveDrawingBuffer or a call right after render(). */
    readPixels(x?: number, y?: number, width?: number, height?: number): Uint8Array;
    /** RGBA8 pixels of a render target, top row first. Resolves immediately on WebGL2. */
    readRenderTargetPixels(target: RenderTarget3D): Promise<Uint8Array>;
    private clearMaterialPrograms;
    /** True when textures in this compressed format can be used on this device. */
    supportsCompressedFormat(format: CompressedFormat3D): boolean;
    /** Release every GPU object and detach from the canvas. Idempotent. */
    dispose(): void;
}
/** Makes a renderer that draws 3D scenes with WebGL2. */
export function createWebGL2Renderer3D(options: WebGL2Renderer3DOptions): WebGL2Renderer3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts' {
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** A perspective camera to make: its vertical field of view, aspect ratio and near and far planes. */
export interface PerspectiveCameraOptions3D {
    /** Vertical field of view in degrees. */
    readonly fov?: number;
    readonly aspect?: number;
    readonly near?: number;
    readonly far?: number;
}
/** An orthographic camera to make: the height it sees, its aspect ratio and near and far planes. */
export interface OrthographicCameraOptions3D {
    /** Visible world height; width follows from the aspect ratio. */
    readonly height?: number;
    readonly aspect?: number;
    readonly near?: number;
    readonly far?: number;
}
/** A camera: its projection, and calls that turn screen points into rays and world points into screen points. */
export class Camera3D extends Object3D {
    #private;
    readonly projectionKind: 'perspective' | 'orthographic';
    fov: number;
    orthographicHeight: number;
    aspect: number;
    near: number;
    far: number;
    /** Extra magnification applied to either projection. */
    zoom: number;
    /** Objects render when (object.layers & camera.layerMask) is non-zero. */
    layerMask: number;
    /**
     * A complete projection matrix (OpenGL clip conventions, column-major) used
     * instead of the one derived from fov, aspect, near and far: for off-center
     * frusta, oblique near planes and portals. Assign undefined to return to the
     * derived projection.
     */
    customProjection: ArrayLike<number> | undefined;
    readonly projectionMatrix: Float32Array<ArrayBuffer>;
    readonly viewMatrix: Float32Array<ArrayBuffer>;
    readonly viewProjectionMatrix: Float32Array<ArrayBuffer>;
    /** Six inward world-space planes, refreshed by updateViewMatrices(). */
    readonly frustum: Float32Array<ArrayBuffer>;
    constructor(kind?: 'perspective' | 'orthographic');
    /** Recompute the projection when a parameter changed since the last call. */
    updateProjectionMatrix(): void;
    /** Refresh view, view-projection and frustum from the current world matrix. */
    updateViewMatrices(): void;
    /**
     * World-space ray through normalized device coordinates (x, y in [-1, 1],
     * y up). Writes the origin and unit direction; call updateViewMatrices() first.
     */
    screenPointToRay(ndcX: number, ndcY: number, origin: Float32Array | number[], direction: Float32Array | number[]): void;
    /** Project a world point to normalized device coordinates; z in [-1, 1] is depth. */
    worldToScreenPoint(out: Float32Array | number[], point: ArrayLike<number>): Float32Array | number[];
    clone(recursive?: boolean): this;
    protected copyFrom(source: this): void;
}
/** Makes a perspective camera. */
export function createPerspectiveCamera3D(options?: PerspectiveCameraOptions3D): Camera3D;
/** Makes an orthographic camera. */
export function createOrthographicCamera3D(options?: OrthographicCameraOptions3D): Camera3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts' {
/** What kind of node an object is. */
export type Object3DKind = 'object' | 'scene' | 'mesh' | 'camera' | 'light' | 'bone';
/** How deep a scene nests, how many children a node has, and how long a name is, at most. */
export const WORLD3D_LIMITS: Readonly<{
    readonly maxDepth: 256;
    readonly maxChildren: 65536;
    readonly maxNameLength: 256;
}>;
/** A node of a 3D scene: its children, place, rotation and scale, and calls that move and find nodes. */
export class Object3D {
    #private;
    readonly id: number;
    readonly kind: Object3DKind;
    name: string;
    /** Local translation, unit rotation quaternion and scale. Call markTransformDirty() after writing directly. */
    readonly position: Float32Array<ArrayBuffer>;
    readonly quaternion: Float32Array<ArrayBuffer>;
    readonly scale: Float32Array<ArrayBuffer>;
    /** Local and world matrices; valid after updateWorldMatrix(). */
    readonly matrix: Float32Array;
    readonly matrixWorld: Float32Array;
    visible: boolean;
    /** Bit mask matched against the camera mask; an object renders when the masks intersect. */
    layers: number;
    /** Higher values draw later within the opaque or transparent pass. */
    renderOrder: number;
    castShadow: boolean;
    receiveShadow: boolean;
    frustumCulled: boolean;
    /**
     * A mesh further from the camera than this, in world units, from the camera to the near side of its bounds, is not
     * drawn and casts no shadow: for grass, trees and props that are too small to see far off. Infinity (the default)
     * keeps it at any distance. For a near and a far version of the same thing, use `Lod3D`. Not written by
     * `serializeScene3D`.
     */
    cullDistance: number;
    /** Free-form application data; never read by the engine. */
    userData: Record<string, unknown>;
    constructor(kind?: Object3DKind);
    get parent(): Object3D | undefined;
    get children(): readonly Object3D[];
    get numChildren(): number;
    /** Increases every time matrixWorld is recomputed; dependants compare it to skip work. */
    get worldVersion(): number;
    addChild<T extends Object3D>(child: T): T;
    addChildAt<T extends Object3D>(child: T, index: number): T;
    removeChild<T extends Object3D>(child: T): T;
    removeFromParent(): this;
    removeChildren(): void;
    getChildAt(index: number): Object3D | undefined;
    /** Depth-first search including this node. */
    getObjectByName(name: string): Object3D | undefined;
    /** Pre-order traversal. Returning false from the callback skips that subtree. */
    traverse(callback: (object: Object3D) => boolean | void): void;
    setPosition(x: number, y: number, z: number): this;
    setScale(x: number, y?: number, z?: number): this;
    setQuaternion(x: number, y: number, z: number, w: number): this;
    /** Intrinsic XYZ Euler angles in radians. */
    setRotation(x: number, y: number, z: number): this;
    /** Post-multiply a rotation about a local axis. */
    rotateOnAxis(axis: ArrayLike<number>, radians: number): this;
    /** Orient the negative Z axis (cameras, lights) toward a world-space point. */
    lookAt(x: number, y: number, z: number, up?: ArrayLike<number>): this;
    /** Replace the local transform from an affine matrix. */
    setMatrix(matrix: ArrayLike<number>): this;
    /** Required after writing position, quaternion or scale arrays directly. */
    markTransformDirty(): void;
    /**
     * Refresh matrixWorld for this node, resolving dirty ancestors first.
     * Returns true when the world matrix changed.
     */
    updateWorldMatrix(): boolean;
    /** Refresh this subtree top-down. Call once per frame on the scene root. */
    updateWorldMatrices(parentChanged?: boolean): void;
    private refresh;
    /** Subclass hook, invoked after matrixWorld was recomputed. */
    protected onWorldMatrixChanged(): void;
    /** World-space position; refreshes ancestors as needed. */
    getWorldPosition(out?: Float32Array | number[]): Float32Array | number[];
    localToWorld(out: Float32Array | number[], point: ArrayLike<number>): Float32Array | number[];
    worldToLocal(out: Float32Array | number[], point: ArrayLike<number>): Float32Array | number[];
    /**
     * Copy this node and its subtree. Geometries, materials and skeleton data
     * are shared by reference; subclasses override copyFrom for their state.
     */
    clone(recursive?: boolean): this;
    protected copyFrom(source: this): void;
}
/** Fog that fades a scene into a color: linearly between two distances, or exponentially by a density. */
export type Fog3D = {
    readonly kind: 'linear';
    readonly color: readonly [number, number, number];
    readonly near: number;
    readonly far: number;
} | {
    readonly kind: 'exponential';
    readonly color: readonly [number, number, number];
    readonly density: number;
};
/** Root of a renderable graph; owns environment-wide settings. Colors are linear RGB. */
export class Scene3D extends Object3D {
    /** Clear color, or a cube texture drawn as a skybox. `undefined` keeps the canvas transparent. */
    background: readonly [number, number, number] | import('__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts').CubeTexture3D | undefined;
    backgroundIntensity: number;
    /** Cube texture used for image-based lighting on standard materials. */
    environment: import('__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts').CubeTexture3D | undefined;
    environmentIntensity: number;
    fog: Fog3D | undefined;
    /** Draw every mesh with this material instead of its own, as for masks and depth-only views. */
    overrideMaterial: import('__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts').Material3D | undefined;
    /**
     * Up to four world-space planes as [nx, ny, nz, d]. Fragments on the
     * negative side (n . p + d < 0) are not drawn. Shadows are not clipped.
     */
    clippingPlanes: readonly (readonly [number, number, number, number])[];
    constructor();
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts' {
import { Resource3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/core3D.d.ts';
/** What a texture does past its edges: repeats, clamps or mirrors. */
export type TextureWrap3D = 'repeat' | 'clamp' | 'mirror';
/** How a texture is sampled: the nearest texel, or blended. */
export type TextureFilter3D = 'nearest' | 'linear';
/** Whether a texture's values are sRGB colors or linear data. */
export type TextureColorSpace3D = 'srgb' | 'linear';
/** The largest texture edge and size. */
export const TEXTURE3D_LIMITS: Readonly<{
    readonly maxEdge: 8192;
    readonly maxBytes: 268435456;
}>;
/** Tightly packed straight-alpha RGBA8 rows, top row first. */
export interface TexturePixels3D {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8Array;
}
/** Owned pixels, or a host image object carrying its own dimensions. */
/** Block-compressed GPU formats that can be uploaded without transcoding. */
export type CompressedFormat3D = 'bc1' | 'bc3' | 'bc7' | 'etc2-rgb8' | 'etc2-rgba8' | 'astc-4x4';
/** Bytes per 4x4 block of each compressed format. */
export const COMPRESSED_BLOCK_BYTES_3D: Readonly<Record<CompressedFormat3D, number>>;
/**
 * A pre-compressed mip chain, largest level first. Each level halves the
 * previous one and stores whole 4x4 blocks. Support depends on the device:
 * ask the renderer with supportsCompressedFormat() before choosing a format.
 */
export interface CompressedPixels3D {
    readonly width: number;
    readonly height: number;
    readonly format: CompressedFormat3D;
    readonly levels: readonly Uint8Array[];
}
/** What a texture is made from: pixels, compressed pixels, or an image the browser decoded. */
export type TextureSource3D = TexturePixels3D | CompressedPixels3D | object;
/** Whether a value holds compressed pixels. */
export function isCompressedPixels3D(source: unknown): source is CompressedPixels3D;
/** A texture to make: its name, wrapping and filters, its mipmaps and color space, whether it is flipped, and its anisotropy. */
export interface TextureOptions3D {
    readonly name?: string;
    readonly wrapS?: TextureWrap3D;
    readonly wrapT?: TextureWrap3D;
    readonly magFilter?: TextureFilter3D;
    readonly minFilter?: TextureFilter3D;
    readonly mipmaps?: boolean;
    readonly colorSpace?: TextureColorSpace3D;
    readonly flipY?: boolean;
    readonly anisotropy?: number;
    /** Texture coordinate set to sample with: 0 for `uv`, 1 for `uv1`. */
    readonly channel?: 0 | 1;
}
/** Whether a value holds plain pixels. */
export function isTexturePixels3D(source: unknown): source is TexturePixels3D;
abstract class TextureBase3D extends Resource3D {
    wrapS: TextureWrap3D;
    wrapT: TextureWrap3D;
    magFilter: TextureFilter3D;
    minFilter: TextureFilter3D;
    /** Generate a full mip chain and sample it trilinearly. */
    mipmaps: boolean;
    /** Color textures are 'srgb'; data textures (normal, roughness, occlusion) are 'linear'. */
    colorSpace: TextureColorSpace3D;
    /**
     * Flip rows at upload so V = 0 addresses the bottom row. glTF textures keep this false.
     * WebGL ignores the flag for ImageBitmap sources: decode those with `imageOrientation: 'flipY'`
     * instead, as loadTexture3D does.
     */
    flipY: boolean;
    anisotropy: number;
    /**
     * Texture coordinate set used when this texture is a material's occlusion
     * or emissive map: 0 reads `uv`, 1 reads `uv1`, the usual home of baked
     * lighting. Other map slots always use `uv`.
     */
    channel: 0 | 1;
    protected constructor(options: TextureOptions3D);
}
/** A texture for 3D materials; set its source to change its picture. */
export class Texture3D extends TextureBase3D {
    #private;
    /** UV transform applied as: uv' = rotate(uv * repeat) + offset. */
    readonly offset: Float32Array<ArrayBuffer>;
    readonly repeat: Float32Array<ArrayBuffer>;
    rotation: number;
    constructor(source: TextureSource3D, options?: TextureOptions3D);
    get source(): TextureSource3D;
    /** Replace the pixel source and schedule a backend upload. */
    setSource(source: TextureSource3D): void;
    /** True when offset, repeat or rotation differ from the identity transform. */
    get hasTransform(): boolean;
}
/** Six square faces in +X, -X, +Y, -Y, +Z, -Z order. */
export class CubeTexture3D extends TextureBase3D {
    readonly faces: readonly TextureSource3D[];
    constructor(faces: readonly TextureSource3D[], options?: TextureOptions3D);
}
/** Single-color 1x1 texture, useful as a placeholder or constant map. */
export function createSolidTexture3D(r: number, g: number, b: number, a?: number, options?: TextureOptions3D): Texture3D;
/** Color storage of a render target: 8-bit sRGB, or half-float linear for values above 1. */
export type RenderTargetFormat3D = 'rgba8' | 'rgba16f';
/** A render target to make: its format, its depth, and its filters and wrapping. */
export interface RenderTargetOptions3D {
    readonly name?: string;
    /**
     * 'rgba16f' keeps unclamped linear light and skips tone mapping, for
     * post-processing. Backends without float targets fall back to 'rgba8'.
     */
    readonly format?: RenderTargetFormat3D;
    /** Keep depth in a texture the post-processing chain can read, instead of a write-only buffer. */
    readonly depthTexture?: boolean;
    /** Attach a depth buffer so the target can be rendered with depth testing. */
    readonly depth?: boolean;
    readonly magFilter?: TextureFilter3D;
    readonly minFilter?: TextureFilter3D;
    readonly wrapS?: TextureWrap3D;
    readonly wrapT?: TextureWrap3D;
}
/**
 * Off-screen color target. Render a scene into it, then use `texture` as any
 * material map. A backend owns the pixels; the CPU side only carries the size.
 */
export class RenderTarget3D extends Resource3D {
    #private;
    readonly depth: boolean;
    readonly format: RenderTargetFormat3D;
    readonly depthTexture: boolean;
    /** Sampled view of the color attachment; its source is this target. */
    readonly texture: Texture3D;
    constructor(width: number, height: number, options?: RenderTargetOptions3D);
    get width(): number;
    get height(): number;
    /** Reallocate the attachments at a new size; previous contents are discarded. */
    setSize(width: number, height: number): void;
    dispose(): void;
}
/**
 * Procedural sky cube: a vertical gradient from `ground` through `horizon` to
 * `zenith`, in sRGB. Useful as a background and a soft light probe.
 *
 * Colours are bytes, 0 to 255. Colours whose nine numbers are all from 0 to 1,
 * as the other colours of the 3D world are written, are read as fractions of
 * 255: `[0.4, 0.6, 1]` is the same sky as `[102, 153, 255]`. (Given as
 * fractions before this, a sky was nearly black.)
 */
export function createGradientCubeTexture3D(zenith: readonly [number, number, number], horizon: readonly [number, number, number], ground: readonly [number, number, number], size?: number): CubeTexture3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/core3D.d.ts' {
/** What went wrong in the 3D world. */
export type World3DErrorCode = 'WORLD3D_INPUT_INVALID' | 'WORLD3D_BUDGET' | 'WORLD3D_DISPOSED' | 'WORLD3D_HIERARCHY_INVALID' | 'WORLD3D_GLTF_INVALID' | 'WORLD3D_GLTF_UNSUPPORTED' | 'WORLD3D_RESOURCE_FAILED' | 'WORLD3D_CONTEXT_UNAVAILABLE' | 'WORLD3D_CONTEXT_LOST' | 'WORLD3D_SHADER_FAILED';
/** Stable machine-readable code plus a human-readable detail and the original cause. */
export class World3DError extends Error {
    readonly code: World3DErrorCode;
    readonly detail: string | undefined;
    constructor(code: World3DErrorCode, detail?: string, cause?: unknown);
}
/** Process-unique positive integer identity for sort keys and cache lookups. */
export function allocateId3D(): number;
export function requireFinite3D(value: unknown, field: string): number;
export function requirePositive3D(value: unknown, field: string): number;
export function requireCount3D(value: unknown, field: string, max: number): number;
/** Called when something is disposed of. */
export type DisposeListener3D = () => void;
/**
 * CPU-side resource with a version counter and terminal disposal.
 * Backends subscribe through onDispose to retire their GPU objects; the
 * resource never references a backend, so the core stays host-independent.
 */
export abstract class Resource3D {
    #private;
    readonly id: number;
    name: string;
    /** Increases whenever content changed and a backend copy must be refreshed. */
    get version(): number;
    get isDisposed(): boolean;
    /** Mark CPU content as changed. */
    touch(): void;
    /** Returns an unsubscribe function. Listeners run once, in registration order. */
    onDispose(listener: DisposeListener3D): () => void;
    /** Idempotent. Listener failures are collected and rethrown after all have run. */
    dispose(): void;
    protected assertLive(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts' {
import { Resource3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/core3D.d.ts';
import type { Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/**
 * A fragment hook that post-processes a material's shaded color. Supply the
 * function in each shading language you target:
 *   GLSL:  vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv)  reading uCustom[0..3]
 *   WGSL:  fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f  reading material.custom[0..3]
 * `color` is linear and not yet fogged or tone mapped; return the new color and alpha.
 * A backend without source for its language draws the material unchanged.
 *
 * A vertex hook displaces vertices in world space, in the visible pass and in
 * shadow maps alike, so swaying foliage casts swaying shadows:
 *   GLSL:  vec3 customVertex(vec3 worldPosition, vec3 localPosition, vec3 normal, vec2 uv, vec4 color)
 *   WGSL:  fn customVertex(worldPosition: vec3f, localPosition: vec3f, normal: vec3f, uv: vec2f, color: vec4f) -> vec3f
 * Return the new world position. Use only the arguments and the custom
 * parameters; per-frame camera data is not available while drawing shadows.
 * `color` is the vertex color when the material enables vertexColors, else white.
 *
 * A normal hook replaces the shading normal of a lit material before any
 * light is computed, for surfaces whose detail is a formula rather than a
 * texture, such as ripples on water:
 *   GLSL:  vec3 customNormal(vec3 normal, vec3 worldPosition, vec2 uv)
 *   WGSL:  fn customNormal(normal: vec3f, worldPosition: vec3f, uv: vec2f) -> vec3f
 * The result is normalized for you.
 */
export interface CustomShader3D {
    /** Identifies the source; materials with the same key share compiled programs. */
    readonly key: string;
    readonly glsl?: string;
    /** Optional native Metal source; GLSL/WGSL are not implicitly translated. */
    readonly msl?: string;
    readonly wgsl?: string;
    readonly glslVertex?: string;
    readonly mslVertex?: string;
    readonly wgslVertex?: string;
    readonly glslNormal?: string;
    readonly mslNormal?: string;
    readonly wgslNormal?: string;
    /** Four vec4 parameters, written by the application (time, colors, thresholds). */
    readonly uniforms: Float32Array;
}
/** Makes a material drawn by shaders of your own. */
export function createCustomShader3D(input: {
    readonly key: string;
    readonly glsl?: string;
    /** Optional native Metal source; GLSL/WGSL are not implicitly translated. */
    readonly msl?: string;
    readonly wgsl?: string;
    readonly glslVertex?: string;
    readonly mslVertex?: string;
    readonly wgslVertex?: string;
    readonly glslNormal?: string;
    readonly mslNormal?: string;
    readonly wgslNormal?: string;
    readonly uniforms?: ArrayLike<number>;
}): CustomShader3D;
/** How a material is lit: not at all, Lambert, Phong, physically based, toon, or by a matcap. */
export type Shading3D = 'unlit' | 'lambert' | 'phong' | 'standard' | 'toon' | 'matcap';
/** Which sides of a material's triangles are drawn. */
export type Side3D = 'front' | 'back' | 'double';
/** How a material's alpha is used: ignored, cut at a threshold, or blended. */
export type AlphaMode3D = 'opaque' | 'mask' | 'blend';
/** How a material's color mixes with what is behind it. */
export type Blending3D = 'normal' | 'additive' | 'multiply' | 'premultiplied';
/** A color as 0xRRGGBB sRGB hex or linear RGB components. */
export type ColorInput3D = number | readonly [number, number, number];
/** A material to make: its color and maps, its sides and alpha, its blending and depth, and its emission, normals and occlusion. */
export interface MaterialOptions3D {
    readonly name?: string;
    readonly color?: ColorInput3D;
    readonly opacity?: number;
    readonly map?: Texture3D;
    readonly side?: Side3D;
    readonly alphaMode?: AlphaMode3D;
    readonly alphaCutoff?: number;
    /** Anything but 'normal' also makes 'blend' the default `alphaMode`. */
    readonly blending?: Blending3D;
    readonly depthTest?: boolean;
    readonly depthWrite?: boolean;
    readonly vertexColors?: boolean;
    readonly fog?: boolean;
    readonly toneMapped?: boolean;
    readonly emissive?: ColorInput3D;
    readonly emissiveIntensity?: number;
    readonly emissiveMap?: Texture3D;
    readonly normalMap?: Texture3D;
    readonly normalScale?: number;
    readonly occlusionMap?: Texture3D;
    readonly occlusionStrength?: number;
    readonly flatShading?: boolean;
    readonly wireframe?: boolean;
}
/** A Phong material's specular color and shininess. */
export interface PhongMaterialOptions3D extends MaterialOptions3D {
    readonly specular?: ColorInput3D;
    readonly shininess?: number;
}
/** A physically based material's metalness and roughness, and how much the environment lights it. */
export interface StandardMaterialOptions3D extends MaterialOptions3D {
    readonly metallic?: number;
    readonly roughness?: number;
    /** Roughness in G and metallic in B, as in glTF. */
    readonly metallicRoughnessMap?: Texture3D;
    readonly environmentIntensity?: number;
}
/** A sprite material: whether sprites shrink with distance, and their rotation. */
export interface SpriteMaterialOptions3D extends MaterialOptions3D {
    /** Keep a constant on-screen size regardless of distance. */
    readonly sizeAttenuation?: boolean;
    /** Rotation about the view axis in radians. */
    readonly rotation?: number;
}
/** Writes a color into a float array as red, green and blue. */
export function setColor3D(out: Float32Array, input: ColorInput3D): Float32Array;
/**
 * One material class carries the superset of surface parameters; `shading`
 * selects the lighting model. Assign fields freely and call touch() when a
 * change alters shader features (maps added or removed, alpha mode, side).
 * Scalar and color edits take effect on the next draw without touch().
 */
export class Material3D extends Resource3D {
    readonly shading: Shading3D;
    readonly color: Float32Array<ArrayBuffer>;
    opacity: number;
    map: Texture3D | undefined;
    side: Side3D;
    alphaMode: AlphaMode3D;
    /** Fragments below this alpha are discarded in 'mask' mode. */
    alphaCutoff: number;
    /** How a blended fragment combines with what is behind it. Used only when `alphaMode` is 'blend'. */
    blending: Blending3D;
    depthTest: boolean;
    depthWrite: boolean;
    /** Multiply the base color by the geometry's `color` attribute. */
    vertexColors: boolean;
    fog: boolean;
    toneMapped: boolean;
    visible: boolean;
    readonly emissive: Float32Array<ArrayBuffer>;
    emissiveIntensity: number;
    emissiveMap: Texture3D | undefined;
    normalMap: Texture3D | undefined;
    normalScale: number;
    occlusionMap: Texture3D | undefined;
    occlusionStrength: number;
    flatShading: boolean;
    wireframe: boolean;
    readonly specular: Float32Array<ArrayBuffer>;
    shininess: number;
    /** Optional fragment hook. Call touch() after assigning a different shader. */
    shader: CustomShader3D | undefined;
    /**
     * Baked lighting added to the indirect light of lit materials. It is sampled
     * with the texture's `channel`, normally 1 for a second, non-overlapping UV set.
     */
    lightMap: Texture3D | undefined;
    lightMapIntensity: number;
    /**
     * A mirror image of the scene for a flat reflective surface on a standard
     * material, normally the texture of a PlanarReflection3D. It is read at
     * the pixel's own place on screen, so the mesh needs no coordinates for
     * it, and it takes the place of the environment map's reflection.
     */
    reflectionMap: Texture3D | undefined;
    reflectionStrength: number;
    /** How far the surface normal pushes the mirror image sideways, as a share of the screen. */
    reflectionDistortion: number;
    /**
     * For blended materials such as particles and haze: the distance over which
     * the surface fades out where it comes close to the solid geometry behind
     * it, instead of ending in a hard line. 0 turns the fade off.
     */
    softness: number;
    /**
     * Ground layers blended by a weight map, for terrain: up to four tiling
     * textures, each shown where its channel of `weights` (R, G, B, A) is
     * strong. Weights are read with the mesh's coordinates as they are and
     * layers with those coordinates times their `repeat`. The layers take
     * the texture slots of map, emissiveMap, occlusionMap, metallicRoughnessMap
     * and lightMap, so leave those unset. Call touch() after assigning.
     */
    splat: {
        readonly weights: Texture3D;
        readonly layers: readonly Texture3D[];
        readonly repeat: readonly number[];
    } | undefined;
    /** Strength, 0 to 1, of a soft rim lobe for cloth and velvet on a standard material. */
    sheen: number;
    readonly sheenColor: Float32Array<ArrayBuffer>;
    sheenRoughness: number;
    /**
     * How much light passes through a standard material, 0 to 1, as for glass.
     * What lies behind is drawn first and then seen through the surface,
     * tinted by its color and blurred by its roughness. Such a material is
     * drawn with the transparent objects whatever its alphaMode; other
     * see-through and transparent objects behind it do not show through.
     */
    transmission: number;
    /** Index of refraction for transmission: 1 does not bend light, 1.5 is glass, 1.33 water. */
    ior: number;
    /** How far, in world units, light travels inside a transmitting object. Zero means a thin sheet that does not bend the view. */
    thickness: number;
    /** Color white light takes on after travelling `attenuationDistance` inside a transmitting object. */
    readonly attenuationColor: Float32Array<ArrayBuffer>;
    attenuationDistance: number;
    /** Strength, 0 to 1, of a clear lacquer layer over a standard material (car paint, varnish). */
    clearcoat: number;
    clearcoatRoughness: number;
    /** Number of light bands for toon shading. */
    toonSteps: number;
    metallic: number;
    roughness: number;
    metallicRoughnessMap: Texture3D | undefined;
    environmentIntensity: number;
    billboard: boolean;
    /** Treat vertex positions as normalized device coordinates; used by full-screen layers. */
    screenSpace: boolean;
    sizeAttenuation: boolean;
    rotation: number;
    pointSize: number;
    /** Polygon offset to resolve coplanar decals: [factor, units]. */
    polygonOffset: readonly [number, number] | undefined;
    constructor(shading: Shading3D, options?: MaterialOptions3D);
    /** True when the material must be drawn in the sorted transparent pass. */
    get isTransparent(): boolean;
    setColor(color: ColorInput3D): this;
    setEmissive(color: ColorInput3D): this;
    /** Independent copy sharing texture references. */
    clone(): Material3D;
}
/** Constant color, unaffected by lights. */
export function createUnlitMaterial3D(options?: MaterialOptions3D): Material3D;
/** Diffuse-only lighting; the cheapest lit model. */
export function createLambertMaterial3D(options?: MaterialOptions3D): Material3D;
/** Diffuse plus Blinn-Phong specular highlights. */
export function createPhongMaterial3D(options?: PhongMaterialOptions3D): Material3D;
/** Cel shading: diffuse light quantized into `steps` flat bands. */
export function createToonMaterial3D(options?: MaterialOptions3D & {
    readonly steps?: number;
}): Material3D;
/**
 * Lighting baked into a sphere image: the surface color is looked up by the
 * view-space normal, so no lights are needed. The image is held in `emissiveMap`.
 */
export function createMatcapMaterial3D(options: MaterialOptions3D & {
    readonly matcap: Texture3D;
}): Material3D;
/**
 * A standard material set up as glass: smooth and see-through, with
 * reflections kept. Give it a `thickness` to bend the view like a solid block.
 */
export function createGlassMaterial3D(options?: StandardMaterialOptions3D & {
    readonly transmission?: number;
    readonly ior?: number;
    readonly thickness?: number;
}): Material3D;
/** Physically based metallic-roughness model, matching glTF 2.0 materials. */
export function createStandardMaterial3D(options?: StandardMaterialOptions3D): Material3D;
/** Camera-facing unlit quad material for Sprite3D. */
export function createSpriteMaterial3D(options?: SpriteMaterialOptions3D): Material3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts' {
import { Resource3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/core3D.d.ts';
/** An array of vertex data. */
export type AttributeArray3D = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array | Int8Array;
/** How a geometry's vertices are joined: as triangles, lines, a strip of lines, or points. */
export type Topology3D = 'triangles' | 'lines' | 'line-strip' | 'points';
/** The most vertices, indices, morph targets and groups a geometry has. */
export const GEOMETRY3D_LIMITS: Readonly<{
    readonly maxVertices: 4194304;
    readonly maxIndices: 12582912;
    readonly maxMorphTargets: 256;
    readonly maxGroups: 1024;
}>;
/** Well-known attribute names understood by the built-in materials. */
export const ATTRIBUTE_3D: Readonly<{
    readonly position: 'position';
    readonly normal: 'normal';
    readonly tangent: 'tangent';
    readonly uv: 'uv';
    readonly uv1: 'uv1';
    readonly color: 'color';
    readonly joints: 'joints';
    readonly weights: 'weights';
}>;
/** One attribute of a geometry, such as positions: its data, how many numbers each vertex has, and whether they are normalized. */
export class Attribute3D {
    #private;
    readonly data: AttributeArray3D;
    readonly itemSize: number;
    /** Integer data is mapped to [0, 1] or [-1, 1] when sampled as float. */
    readonly normalized: boolean;
    /** Hint that data changes often, so the backend picks a streaming buffer. */
    dynamic: boolean;
    constructor(data: AttributeArray3D, itemSize: number, normalized?: boolean);
    get count(): number;
    get version(): number;
    touch(): void;
}
/** A range of a geometry's indices drawn with one of its mesh's materials. */
export interface GeometryGroup3D {
    readonly start: number;
    readonly count: number;
    readonly materialIndex: number;
}
/** A morph target: the positions, and normals, it moves a geometry toward. */
export interface MorphTarget3D {
    readonly name: string;
    /** Per-vertex deltas relative to the base attribute. */
    readonly position?: Float32Array;
    readonly normal?: Float32Array;
}
/** The vertices of a mesh: its attributes and indices, its groups and morph targets, and calls that compute normals and tangents. */
export class Geometry3D extends Resource3D {
    #private;
    topology: Topology3D;
    get attributes(): ReadonlyMap<string, Attribute3D>;
    get index(): Attribute3D | undefined;
    get groups(): readonly GeometryGroup3D[];
    get morphTargets(): readonly MorphTarget3D[];
    get layoutVersion(): number;
    get vertexCount(): number;
    /** Number of indices, or vertices when the geometry is not indexed. */
    get drawCount(): number;
    setAttribute(name: string, attribute: Attribute3D): this;
    getAttribute(name: string): Attribute3D | undefined;
    removeAttribute(name: string): this;
    setIndex(index: Uint16Array | Uint32Array | readonly number[] | undefined): this;
    /** Assign a material slot to an index (or vertex) range. */
    addGroup(start: number, count: number, materialIndex?: number): this;
    clearGroups(): this;
    setMorphTargets(targets: readonly MorphTarget3D[]): this;
    /** Local-space [minX, minY, minZ, maxX, maxY, maxZ], cached until positions change. */
    get boundingBox(): Float32Array;
    /** Local-space [x, y, z, radius]; radius is negative for an empty geometry. */
    get boundingSphere(): Float32Array;
    /** Counts `invalidateBounds` calls: what a mesh's world bounds are kept by, beside the structure version. */
    get boundsVersion(): number;
    /** Call after editing position data in place. Meshes of this geometry find their world bounds again. */
    invalidateBounds(): void;
    /** Area-weighted smooth normals for triangle geometry. */
    computeNormals(): this;
    /** Per-vertex tangents (xyz + handedness) from positions, normals and UVs. */
    computeTangents(): this;
}
/** A geometry to make: its positions, and its normals, texture coordinates, colors and indices where given. */
export interface GeometryInput3D {
    readonly positions: ArrayLike<number>;
    readonly normals?: ArrayLike<number>;
    readonly uvs?: ArrayLike<number>;
    readonly colors?: ArrayLike<number>;
    readonly indices?: ArrayLike<number>;
    readonly topology?: Topology3D;
}
/** Build a geometry from plain arrays; missing normals are computed for triangles. */
export function createGeometry3D(input: GeometryInput3D): Geometry3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import type { SpriteMaterialOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** The most bones, instances and materials a mesh has. */
export const MESH3D_LIMITS: Readonly<{
    readonly maxBones: 1024;
    readonly maxInstances: 1048576;
    readonly maxMaterials: 64;
}>;
/** A bone of a skeleton. */
export class Bone3D extends Object3D {
    constructor();
}
/** Ordered bones with their inverse bind matrices; one instance may drive many meshes. */
export class Skeleton3D {
    #private;
    readonly bones: readonly Object3D[];
    /** 16 floats per bone: bind-pose mesh space to bone space. */
    readonly inverseBindMatrices: Float32Array;
    /** 16 floats per bone: boneWorld * inverseBind, refreshed by update(). */
    readonly boneMatrices: Float32Array;
    /** Increases on every update(); backends compare it before re-uploading. */
    version: number;
    constructor(bones: readonly Object3D[], inverseBindMatrices?: Float32Array);
    /** Recompute skinning matrices once per frame id; later calls in the same frame are free. */
    update(frame: number): void;
}
/** A geometry drawn with materials, with its morph weights and skeleton. */
export class Mesh3D extends Object3D {
    #private;
    /** Optional hook the render list calls once per frame before the mesh is culled and sorted. */
    beforeRender?(camera: import('__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts').Camera3D): void;
    geometry: Geometry3D;
    /** false leaves the mesh out of ray picking, as for effects whose drawn shape is not their geometry. */
    pickable: boolean;
    /** One material, or one per geometry group addressed by materialIndex. */
    material: Material3D | Material3D[];
    /** Weight per geometry morph target; resized automatically to the target count. */
    morphWeights: Float32Array;
    skeleton: Skeleton3D | undefined;
    /** Mesh-space to skeleton-space matrix captured at bind time. */
    readonly bindMatrix: Float32Array;
    constructor(geometry?: Geometry3D, material?: Material3D | Material3D[]);
    get isInstanced(): boolean;
    /**
     * True when an instanced draw could stand in for this mesh: it is a plain
     * Mesh3D without skinning or morphing, and its transform is not mirrored.
     * The renderer uses it to fold repeated meshes into one draw.
     */
    get canInstance(): boolean;
    /** Material for a geometry group index, falling back to the first slot. */
    materialAt(index: number): Material3D;
    /** Keep the weight array the same length as the geometry's morph target list. */
    syncMorphWeights(): void;
    /** Attach a skeleton; the current world matrix becomes the bind matrix. */
    bind(skeleton: Skeleton3D, bindMatrix?: ArrayLike<number>): this;
    /**
     * World-space bounding sphere [x, y, z, radius], cached per geometry and
     * world version. Skinned meshes are bounded by their bones instead.
     */
    get worldBoundingSphere(): Float32Array;
    private skinnedBounds;
    clone(recursive?: boolean): this;
    protected copyFrom(source: this): void;
}
interface InstanceStreamRevisions {
    observed: number;
    matrices: number;
    colors: number;
}
const readInstanceStreamRevisions: unique symbol;
/** Reconcile legacy bulk edits before a renderer checks either instance stream. */
export function instanceStreamRevisions3D(mesh: InstancedMesh3D): Readonly<InstanceStreamRevisions>;
/** Draw one geometry many times in a single call with per-instance transforms and colors. */
export class InstancedMesh3D extends Mesh3D {
    #private;
    readonly capacity: number;
    /** Number of instances drawn; at most `capacity`. */
    count: number;
    /** 16 floats per instance, relative to this node. */
    readonly instanceMatrices: Float32Array;
    /** Optional linear RGB (or RGBA) per instance, created on first setColorAt(). */
    instanceColors: Float32Array | undefined;
    /** Components per instance color: 3 for RGB, 4 when instances also carry opacity. */
    readonly instanceColorSize: 3 | 4;
    /** Bump after editing instance arrays directly. */
    instanceVersion: number;
    /** Multiplies each instance's bounding radius, for instances that move beyond the geometry, such as animated ones. */
    boundsScale: number;
    constructor(geometry: Geometry3D, material: Material3D | Material3D[], capacity: number, instanceColorSize?: 3 | 4);
    get isInstanced(): boolean;
    setMatrixAt(index: number, matrix: ArrayLike<number>): void;
    setTransformAt(index: number, position: ArrayLike<number>, quaternion?: ArrayLike<number>, scale?: ArrayLike<number> | number): void;
    setColorAt(index: number, r: number, g: number, b: number, a?: number): void;
    [readInstanceStreamRevisions](): InstanceStreamRevisions;
    private touchInstanceStream;
    /** Sphere enclosing every instance, in world space. */
    get worldBoundingSphere(): Float32Array;
    private readonly localSphere;
    clone(): this;
}
/** Camera-facing textured quad. Scale the node to size it; all sprites share one quad geometry. */
export class Sprite3D extends Mesh3D {
    constructor(material?: Material3D);
    get worldBoundingSphere(): Float32Array;
    clone(): this;
}
/** Makes a sprite: a picture that always faces the camera. */
export function createSprite3D(options?: SpriteMaterialOptions3D): Sprite3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Water3D.d.ts' {
import { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Object3D, Scene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { RenderTarget3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/** Output and inclusion settings shared by reflection draws and program preparation. */
export interface PlanarReflectionPass3D {
    readonly target: RenderTarget3D;
    /** Undefined uses the renderer's tone mapping. The target still owns its color encoding. */
    readonly toneMapping: 'none' | 'reinhard' | 'aces' | undefined;
    readonly shadows: boolean;
    readonly layerMask: number;
    readonly hidden: readonly Object3D[];
}
/** Anything that can draw a scene into a render target: both first-party renderers qualify. */
export interface ReflectionRenderer3D {
    render(scene: Scene3D, camera: Camera3D, target?: RenderTarget3D): boolean;
    /** Allows renderers to label mirror draws separately in application-frame metrics. */
    renderReflection?(scene: Scene3D, camera: Camera3D, target: RenderTarget3D): boolean;
    /** Allows the renderer to verify and record reuse of the previous mirror result. */
    reuseReflection?(target: RenderTarget3D): boolean;
    /** Draw a configured mirror view without changing the main view settings. */
    renderReflectionPass?(scene: Scene3D, camera: Camera3D, pass: PlanarReflectionPass3D): boolean;
    /** When present, post-processing is switched off while the mirror image is drawn. */
    readonly postProcess?: {
        enabled: boolean;
    };
    /** When present, shadows can be left out of the mirror image. */
    shadowsEnabled?: boolean;
}
/**
 * A mirror camera and the target it draws into. Each frame, before the main
 * view, call `render` with the plane of the mirror; assign `texture` to a
 * standard material's `reflectionMap`. Whatever lies behind the plane is cut
 * away, so the ground under a lake does not show up in its reflection.
 */
export class PlanarReflection3D {
    #private;
    readonly target: RenderTarget3D;
    get camera(): Camera3D;
    /** Moves the cutting plane back by this distance so geometry touching the mirror leaves no gap. */
    clipBias: number;
    /** Draw the mirror image on every Nth call only; in between, the last image is kept. 1 draws every time. */
    interval: number;
    /** Only objects on these layers appear in the mirror image: leave small or distant things out to save time. */
    layerMask: number;
    /** false leaves shadows out of the mirror image, which saves the shadow passes for it. */
    shadows: boolean;
    /** Override tone mapping in the mirror only. Undefined inherits the renderer's setting. */
    toneMapping: PlanarReflectionPass3D['toneMapping'];
    constructor(options?: {
        readonly width?: number;
        readonly height?: number;
    });
    get texture(): RenderTarget3D['texture'];
    /** Capture the reflection settings for this viewing camera and the excluded subtrees. */
    createPass(camera: Camera3D, hidden?: readonly Object3D[]): PlanarReflectionPass3D;
    /** Refresh on the next call, for example after a camera cut or a skipped region. */
    invalidate(): void;
    /**
     * Place the mirror camera for a viewing camera and a world plane given as
     * [nx, ny, nz, d] with unit normal, where n . p + d = 0 and the normal
     * points to the side the viewer is on. Returns false when the viewer is
     * behind the plane or the projection cannot represent a forward clip.
     */
    update(camera: Camera3D, plane: ArrayLike<number>): boolean;
    /**
     * Update the mirror camera and draw the scene into the target. Objects in
     * `hidden`, normally the mirror itself, are left out of the image.
     */
    render(renderer: ReflectionRenderer3D, scene: Scene3D, camera: Camera3D, plane: ArrayLike<number>, hidden?: readonly Object3D[]): boolean;
    private renderLegacy;
    dispose(): void;
}
/** True only for the unmodified first-party water shader source. The native
 * renderer uses a separate typed path; a matching key by itself has no authority. */
export function isBuiltinWaterMaterial3D(material: Material3D): boolean;
/** Water to make: its size and detail, its waves and ripples, its colors and clarity, its reflections, foam and caustics. */
export interface WaterOptions3D {
    /** Size of the surface along X and Z. Defaults: 100 each. */
    readonly width?: number;
    readonly depth?: number;
    /** Grid cells per side; waves need vertices to move. Default 96. */
    readonly segments?: number;
    /** Tint of the water, 0xRRGGBB. */
    readonly color?: number;
    /** Height of the largest wave above and below the rest level. Default 0.15. */
    readonly amplitude?: number;
    /** Crest-to-crest distance of the largest wave. Default 9. */
    readonly wavelength?: number;
    /** Multiplies how fast the waves travel. Default 1. */
    readonly speed?: number;
    /** Direction the main wave travels in, as [x, z]. */
    readonly direction?: readonly [number, number];
    /** 0 gives rounded swells, 1 pulls crests into sharper peaks. Default 0.5. */
    readonly steepness?: number;
    /** Strength of the fine surface ripples. Default 0.12. */
    readonly rippleStrength?: number;
    /** Length of the shortest ripple. Default 0.9. */
    readonly rippleLength?: number;
    readonly roughness?: number;
    /** How strongly the view through the water is bent, as a travelled distance. Default 0.5. */
    readonly thickness?: number;
    /** 0 to 1: how much of what is under the water shows through. Default 0.85. */
    readonly clarity?: number;
    /** Edge of the square mirror image in pixels; 0 disables true reflections and leaves the sky's. Default 512. */
    readonly reflectionSize?: number;
    /** Color the water takes on where it is deep, 0xRRGGBB. Default: a darker shade of `color`. */
    readonly deepColor?: number;
    /** Depth over which the view through the water fades to the deep color. Default 6. */
    readonly depthFade?: number;
    /** Width of the foam band along shores, as water depth; 0 for none. Default 0.5. */
    readonly foamWidth?: number;
    /** Strength of the light patterns on the bottom of shallow water, 0 for none. Default 0.5. */
    readonly caustics?: number;
}
/**
 * A horizontal water surface. Waves move its vertices and its shading
 * normal; what is under the surface is seen bent through it; the sky reflects
 * from the scene's environment map, and the scene itself after each
 * `renderReflection`. Keep the mesh unrotated: the mirror plane is its world
 * height.
 */
export class Water3D extends Mesh3D {
    #private;
    readonly reflection: PlanarReflection3D | undefined;
    constructor(options?: WaterOptions3D);
    /** Seconds the waves have been running; set it to keep several clients in step. */
    get time(): number;
    set time(value: number);
    get amplitude(): number;
    set amplitude(value: number);
    /** Advance the waves by a time step in seconds. */
    update(deltaSeconds: number): void;
    /**
     * World height of the surface at a world point now, for floating objects.
     * It ignores the sideways pull of steep waves, so it is exact at steepness 0
     * and close otherwise.
     */
    heightAt(x: number, z: number): number;
    /**
     * Draw the scene's mirror image for this frame; call it before rendering
     * the main view. Returns false, and draws nothing, when the camera is under
     * the surface or true reflections are disabled.
     */
    renderReflection(renderer: ReflectionRenderer3D, scene: Scene3D, camera: Camera3D): boolean;
    /** Test the horizontal wave height at a point, including beyond the rendered mesh edges. */
    isUnderwater(point: ArrayLike<number>): boolean;
    /**
     * Give the scene the look of being under water while the camera is below
     * the surface: thick fog in the water's color. The scene's own fog is put
     * back when the camera comes up. Call it each frame; it returns whether the
     * camera is under water, where there is no mirror image to draw.
     */
    updateUnderwater(scene: Scene3D, camera: Camera3D, density?: number): boolean;
    private restoreUnderwaterFog;
    /** Release the geometry, the material and the mirror image. */
    dispose(): void;
}
/** Makes a water surface with waves, reflections and foam. */
export function createWater3D(options?: WaterOptions3D): Water3D;
/**
 * The material Water3D uses, for a water surface on your own geometry: a
 * standard material that refracts, with the wave hooks attached. Advance
 * `material.shader.uniforms[0]`, the time in seconds, every frame.
 */
export function createWaterMaterial3D(options?: WaterOptions3D): Material3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/post3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import type { ToneMapping3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/frame3D.d.ts';
/**
 * A full-screen hook that runs after ambient occlusion and bloom and before
 * tone mapping. Supply the function in each shading language you target:
 *   GLSL:  vec3 customPost(vec3 color, vec2 uv)   reading uPostCustom[0..3]
 *   WGSL:  fn customPost(color: vec3f, uv: vec2f) -> vec3f   reading params.custom[0..3]
 * Both may call sceneColor(uv) for the lit scene and sceneDepth(uv) for the
 * distance from the camera plane in world units, which is enough for fog
 * volumes, outlines, contact shadows and similar screen-space effects.
 */
export interface CustomPost3D {
    /** Identifies the source; equal keys share one compiled program. */
    readonly key: string;
    readonly glsl?: string;
    /** Explicit native Metal source; does not enable browser GLSL or WGSL. */
    readonly msl?: string;
    readonly wgsl?: string;
    /** Four vec4 parameters written by the application. */
    readonly uniforms: Float32Array;
}
/** Makes a post-processing pass of your own shader. */
export function createCustomPost3D(input: {
    readonly key: string;
    readonly glsl?: string;
    /** Explicit native Metal source; does not enable browser GLSL or WGSL. */
    readonly msl?: string;
    readonly wgsl?: string;
    readonly uniforms?: ArrayLike<number>;
}): CustomPost3D;
/** What is done to a frame after it is drawn: bloom, antialiasing, color, vignette, ambient occlusion, depth of field and outlines. */
export interface PostProcessSettings3D {
    /** Master switch. While false the renderer draws directly and nothing here costs anything. */
    enabled: boolean;
    bloom: boolean;
    /** Linear brightness above which pixels start to glow. */
    bloomThreshold: number;
    /** Width of the soft transition below the threshold, in [0, 1]. */
    bloomKnee: number;
    bloomIntensity: number;
    /** Pyramid depth, 1 to 8; more levels give a wider glow. */
    bloomLevels: number;
    /** Fast approximate anti-aliasing on the final image. Canvas multisampling does not apply while post-processing is on. */
    fxaa: boolean;
    /** 0 is grayscale, 1 unchanged. */
    saturation: number;
    /** Contrast around middle gray; 1 unchanged. */
    contrast: number;
    /** Linear multiplier applied before tone mapping; 1 unchanged. */
    brightness: number;
    /** Darkening toward the corners, in [0, 1]; 0 disables it. */
    vignette: number;
    /** Screen-space ambient occlusion: darkens creases and contact areas using scene depth. */
    ssao: boolean;
    /** World-space reach of the occlusion search. */
    ssaoRadius: number;
    ssaoIntensity: number;
    /** Ignores occluders this close to the surface plane, against self-shadowing on flat faces. */
    ssaoBias: number;
    /** Depth of field: blur what lies nearer or farther than the focused range. */
    dof: boolean;
    /** Distance from the camera, in world units, that is perfectly sharp. */
    dofFocus: number;
    /** Half-depth of the sharp zone around the focus distance, in world units. */
    dofRange: number;
    /** Largest blur radius in pixels. */
    dofRadius: number;
    /** Optional application pass; see CustomPost3D. */
    custom: CustomPost3D | undefined;
    /**
     * Layer bits of the objects to outline; 0 turns outlines off. Give the
     * objects one of these bits in `layers` and they are traced on screen, even
     * where something stands in front of them.
     */
    outlineLayers: number;
    /** Linear RGB of the outline. */
    outlineColor: [number, number, number];
    /** Outline width in pixels. */
    outlineThickness: number;
}
/** Camera values the depth-reading passes need. */
export interface PostView3D {
    readonly inverseProjection: Float32Array;
}
export function postViewFromCamera3D(camera: Camera3D): PostView3D;
/** True when the settings ask for outlines. */
export function outlineActive3D(settings: PostProcessSettings3D): boolean;
/** Post uniform layout: a, b, flags, custom[4], outline and inverse projection. */
export const POST_PARAMS_FLOATS_3D = 48;
export function writePostParams3D(out: Float32Array, a: ArrayLike<number>, b: ArrayLike<number>, view: PostView3D, aoEnabled: boolean, width: number, height: number, custom?: CustomPost3D, outline?: PostProcessSettings3D): void;
/** The most bloom levels. */
export const POST3D_LIMITS: Readonly<{
    readonly maxBloomLevels: 8;
}>;
/** Post-processing settings with every effect off. */
export function createPostProcessSettings3D(): PostProcessSettings3D;
/** Number of bloom levels that fit the output size. */
export function bloomLevelCount3D(settings: PostProcessSettings3D, width: number, height: number): number;
/** Composite parameters in the order both shader languages read them: two vec4. */
export function writeCompositeParams3D(out: Float32Array, settings: PostProcessSettings3D, levels: number, toneMapping: ToneMapping3D, encode: boolean): void;
export const POST_VERTEX_GLSL_3D = "#version 300 es\nout vec2 vUv;\nvoid main() {\n    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));\n    vUv = p;\n    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);\n}";
/** uA: radius, intensity, bias. Writes occlusion (1 = open) to every channel. */
export const POST_SSAO_GLSL_3D: string;
/** uA: xy source texel, z threshold, w knee. uB.x: 1 applies the brightness prefilter. */
export const POST_DOWN_GLSL_3D: string;
/** uA.xy: source texel. Drawn with additive blending onto the next larger level. */
export const POST_UP_GLSL_3D: string;
/** uA: focus distance, sharp half-range, largest radius in pixels. Blurs by distance from the focused zone. */
export const POST_DOF_GLSL_3D: string;
/** uA: bloom scale, tone mapping, sRGB encode, vignette. uB: saturation, contrast, brightness. */
export function postCompositeGlsl3D(customPost?: string): string;
/** uA.xy: source texel; uA.z: 1 converts the sRGB-encoded result back to linear for an encoding target. */
export const POST_FXAA_GLSL_3D: string;
export const POST_SSAO_WGSL_3D: string;
export const POST_DOWN_WGSL_3D: string;
export const POST_UP_WGSL_3D: string;
export const POST_DOF_WGSL_3D: string;
export function postCompositeWgsl3D(customPost?: string): string;
export const POST_FXAA_WGSL_3D: string;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/frame3D.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import type { Light3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Light3D.d.ts';
export { cascadeSplits3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/ShadowPlan3D.d.ts';
import type { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Scene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import type { RenderList3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/RenderList3D.d.ts';
import type { PostProcessSettings3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/post3D.d.ts';
import type { CompressedFormat3D, RenderTarget3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/** How a renderer maps bright colors into the screen's range. */
export type ToneMapping3D = 'none' | 'reinhard' | 'aces';
/** Half-float targets keep scene-referred light until composition. */
export function outputToneMapping3D(toneMapping: ToneMapping3D, target?: RenderTarget3D): ToneMapping3D;
/** What a renderer drew in its last frame: draws, triangles, culled nodes, lights, shadow maps and resources. */
export interface Renderer3DInfo {
    frame: number;
    drawCalls: number;
    triangles: number;
    visited: number;
    culled: number;
    /** Point and spot lights left out of the last frame because more were lit than the renderer draws. */
    lightsDropped: number;
    /** Point lights past the eight lit through the tiled list in the last frame. */
    lightsTiled: number;
    shadowMaps: number;
    programs: number;
    geometries: number;
    textures: number;
}
/** What both world3d backends provide; views and tools depend on this only. */
export interface Renderer3D extends Disposable {
    readonly canvas: HTMLCanvasElement | OffscreenCanvas;
    /** When provided, the actual scene size can differ from the presented canvas backing. */
    readonly renderSize?: Readonly<{
        width: number;
        height: number;
    }>;
    readonly info: Renderer3DInfo;
    toneMapping: ToneMapping3D;
    exposure: number;
    shadowsEnabled: boolean;
    /** Bloom, color grading and FXAA; set `enabled` to turn the chain on. */
    readonly postProcess: PostProcessSettings3D;
    /**
     * Part of the output to draw into, as [x, y, width, height] in 0 to 1 with
     * the origin at the bottom left; undefined draws everywhere. Set the
     * camera's aspect to match. Used for split screens and inset views.
     */
    viewport: readonly [number, number, number, number] | undefined;
    /**
     * Clear the whole output to the scene background before drawing. Turn it
     * off for the second and later views of one frame; depth is always cleared.
     */
    autoClear: boolean;
    /** Draw to the canvas, or into `target`. Returns false when the device is lost. */
    render(scene: Scene3D, camera: Camera3D, target?: RenderTarget3D): boolean;
    setSize(width: number, height: number, pixelRatio?: number): void;
    resizeToDisplaySize(pixelRatio?: number): boolean;
    /** True when textures in this compressed format can be used on this device. */
    supportsCompressedFormat(format: CompressedFormat3D): boolean;
    /** RGBA8 pixels of a render target, top row first, in the sRGB encoding. */
    readRenderTargetPixels(target: RenderTarget3D): Promise<Uint8Array>;
}
/** Size in floats of the Frame uniform block. */
export const FRAME_BLOCK_FLOATS_3D = 360;
/** Offsets, in floats, of the Frame block members. */
export const FRAME_OFFSETS_3D: Readonly<{
    readonly viewProjection: 0;
    readonly view: 16;
    readonly cameraPosition: 32;
    readonly fogColor: 36;
    readonly fogParams: 40;
    readonly ambient: 44;
    readonly hemisphereSky: 48;
    readonly hemisphereGround: 52;
    readonly lightCounts: 56;
    readonly directionalDirection: 60;
    readonly directionalColor: 76;
    readonly pointPosition: 92;
    readonly pointColor: 124;
    readonly spotPosition: 156;
    readonly spotDirection: 172;
    readonly spotColor: 188;
    readonly spotCone: 204;
    readonly shadowMatrix: 220;
    readonly shadowRect: 284;
    readonly shadowParams: 300;
    readonly output: 316;
    readonly cascadeSplits: 320;
    readonly cascadeInfo: 324;
    readonly pointShadow: 328;
    readonly clipPlanes: 332;
    readonly clipInfo: 348;
    readonly tileGrid: 352;
    readonly tileInfo: 356;
}>;
export interface FrameOutput3D {
    readonly exposure: number;
    readonly toneMapping: ToneMapping3D;
    /** Highest mip level of the bound environment cube, or 0 without one. */
    readonly environmentMaxMip: number;
}
/** Fill camera, fog, light and output members. Shadow members are written by planShadows3D. */
export function writeFrameBlock3D(data: Float32Array, scene: Scene3D, camera: Camera3D, list: RenderList3D, shadowSlots: ReadonlyMap<Light3D, number>, output: FrameOutput3D): void;
export interface ShadowPlan3D {
    readonly light: Light3D;
    readonly slot: number;
    /** Tile origin and edge in atlas texels; the origin is the lower-left corner in GL conventions. */
    readonly x: number;
    readonly y: number;
    readonly tile: number;
    /** Light view-projection with OpenGL clip conventions (z in [-1, 1]). */
    readonly matrix: Float32Array;
    /** Casters whose bounds intersect this light's volume. */
    readonly casters: Mesh3D[];
}
/** Preserve the shared planner's GL convention; convert only the browser atlas's texture origin and write the existing uniform block. */
export function planShadows3D(data: Float32Array, list: RenderList3D, atlasSize: number, enabled: boolean, flipY: boolean, slots: Map<Light3D, number>, camera?: Camera3D): ShadowPlan3D[];
/**
 * The tiled light list: point lights past the eight a frame lights directly, and for each screen tile the lights
 * whose range reaches into it. One RGBA32F table of `TILED_LIGHTS_3D.width` texels a row: lights from texel 0
 * (two texels each: position and range, then colour), tile headers from `headerBase` (first index and count),
 * then light indices four to a texel from `indexBase`.
 */
export const TILED_LIGHTS_3D: Readonly<{
    readonly width: 512;
    readonly rows: 17;
    readonly maxLights: 256;
    readonly headerBase: 512;
    readonly maxTiles: 4096;
    readonly indexBase: number;
    readonly maxIndices: 16384;
    readonly maxPerTile: 32;
}>;
/**
 * Fills `table` with the lights and their tiles for a viewport of `width` by `height` pixels, and the tile members
 * of the frame block. With no lights the frame block says so and the table is left alone. `yDown` is true where
 * fragment coordinates count rows from the top (WebGPU), false where from the bottom (WebGL2). `originX` and
 * `originY` are where the viewport starts in fragment coordinates.
 */
export function writeTiledLights3D(data: Float32Array, table: Float32Array, lights: readonly Light3D[], viewProjection: ArrayLike<number>, width: number, height: number, yDown: boolean, originX?: number, originY?: number): number;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Light3D.d.ts' {
import type { ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** The kind of a light: ambient, hemisphere, directional, point or spot. */
export type LightType3D = 'ambient' | 'hemisphere' | 'directional' | 'point' | 'spot';
/** The most directional, point, tiled point and spot lights a scene lights, and the most shadows. */
export const LIGHT3D_LIMITS: Readonly<{
    readonly maxDirectional: 4;
    readonly maxPoint: 8;
    /** Point lights with a range lit through the tiled list, beyond the eight lit directly. */
    readonly maxTiledPoint: 256;
    readonly maxSpot: 4;
    readonly maxShadows: 4;
}>;
/** How a light casts shadows: its map size, biases, range, extent, softness and cascades. */
export interface LightShadow3D {
    /** Edge of this light's square tile in the shared shadow atlas, in texels. */
    mapSize: number;
    /** Constant depth offset against shadow acne. */
    bias: number;
    /** Offset along the surface normal, in world units. */
    normalBias: number;
    near: number;
    far: number;
    /** Half extent of the orthographic volume used by directional lights. */
    extent: number;
    /** Percentage-closer filter radius in texels; 0 samples once. */
    radius: number;
    /**
     * Number of cascades for a directional light, 1 to 4. Each cascade takes
     * one atlas tile and follows the camera, so `extent` is ignored above 1.
     * Only the first cascaded directional light in a scene is split.
     */
    cascades: number;
    /** Distance from the camera, in world units, that cascaded shadows cover. */
    cascadeDistance: number;
    /** Split distribution: 0 spaces cascades evenly, 1 logarithmically. */
    cascadeLambda: number;
}
/** A light to make: its color and intensity, and whether it casts shadows. */
export interface LightOptions3D {
    readonly color?: ColorInput3D;
    readonly intensity?: number;
    readonly castShadow?: boolean;
}
/** A point light to make: how far it reaches. */
export interface PointLightOptions3D extends LightOptions3D {
    /** Distance at which the light fades to zero; 0 means unbounded inverse-square falloff. */
    readonly range?: number;
}
/** A spot light to make: its cone's angle and soft edge. */
export interface SpotLightOptions3D extends PointLightOptions3D {
    /** Half angle of the cone in radians. */
    readonly angle?: number;
    /** Fraction of the cone over which intensity falls off, in [0, 1]. */
    readonly penumbra?: number;
}
/** A light in a scene: its kind and its shadow. */
export class Light3D extends Object3D {
    readonly lightType: LightType3D;
    readonly color: Float32Array<ArrayBuffer>;
    intensity: number;
    /** Lower hemisphere color for hemisphere lights. */
    readonly groundColor: Float32Array<ArrayBuffer>;
    range: number;
    angle: number;
    penumbra: number;
    readonly shadow: LightShadow3D;
    constructor(lightType?: LightType3D);
    clone(recursive?: boolean): this;
    protected copyFrom(source: this): void;
}
/** Uniform light from every direction. */
export function createAmbientLight3D(options?: LightOptions3D): Light3D;
/** Sky color from above blending to a ground color from below (world Y axis). */
export function createHemisphereLight3D(options?: LightOptions3D & {
    readonly groundColor?: ColorInput3D;
}): Light3D;
/** Parallel rays, such as sunlight. Aim it with lookAt(). */
export function createDirectionalLight3D(options?: LightOptions3D): Light3D;
/** Makes a light that shines from a point in every direction. */
export function createPointLight3D(options?: PointLightOptions3D): Light3D;
/** Makes a light that shines from a point in a cone. */
export function createSpotLight3D(options?: SpotLightOptions3D): Light3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/ShadowPlan3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import type { Light3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Light3D.d.ts';
import type { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { RenderList3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/RenderList3D.d.ts';
/** A single tile and its bias/filter parameters, independent of the graphics API. */
export interface ShadowAtlasTile3D {
    readonly light: Light3D;
    readonly slot: number;
    /** Tile origin and edge in atlas texels; the origin is the lower-left corner in GL conventions. */
    readonly x: number;
    readonly y: number;
    readonly tile: number;
    /** Light view-projection with OpenGL clip conventions (z in [-1, 1]). */
    readonly matrix: Float32Array;
    readonly bias: number;
    /** Surface-normal offset in world units, fitted to the cascade where applicable. */
    readonly normalBias: number;
    /** Filter radius in atlas texels, before backend UV normalization. */
    readonly radiusPixels: number;
    /** Casters whose bounds intersect this light's volume. */
    readonly casters: Mesh3D[];
}
/** Near-to-far split distances and blend policy of the selected directional light. */
export interface ShadowCascadePlan3D {
    readonly light: Light3D;
    /** Index in the render list's direct directional lights. */
    readonly index: number;
    readonly splits: readonly number[];
    readonly blend: number;
}
/** The selected direct point light and its consecutive tetrahedral atlas tiles. */
export interface ShadowPointPlan3D {
    readonly light: Light3D;
    /** Index in the render list's direct point lights. */
    readonly index: number;
    /** First of four tetrahedral shadow tiles. */
    readonly slot: number;
}
/** Complete frame-local shadow assignment shared by independent rendering backends. */
export interface ShadowAtlasPlan3D {
    readonly tiles: ShadowAtlasTile3D[];
    readonly slots: Map<Light3D, number>;
    readonly cascade?: ShadowCascadePlan3D;
    readonly point?: ShadowPointPlan3D;
}
/** View-space far distance of each cascade, blending uniform and logarithmic spacing. */
export function cascadeSplits3D(near: number, far: number, count: number, lambda: number): number[];
/**
 * Assign shadow-casting lights to quarter tiles of a square atlas and fit their
 * projections to the already collected render list and camera. Coordinates and
 * matrices use GL conventions; texture origin conversion belongs to the backend.
 * A caller may supply a reusable light-to-slot map; it is cleared on every call.
 */
export function planShadowAtlas3D(list: RenderList3D, atlasSize: number, enabled: boolean, camera?: Camera3D, slots?: Map<Light3D, number>): ShadowAtlasPlan3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/RenderList3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import type { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Light3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Light3D.d.ts';
import type { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { InstancedMesh3D, Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Object3D, Scene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** One thing to draw: its mesh, geometry and material, its range, its depth and order. */
export interface RenderItem3D {
    mesh: Mesh3D;
    geometry: Geometry3D;
    material: Material3D;
    /** First index (or vertex) and count of the range to draw. */
    start: number;
    count: number;
    /** View-space distance along the camera axis; larger is farther. */
    depth: number;
    /** Drawn before blended items, and the mesh's render order: kept on the item so sorting need not look them up. */
    opaque?: boolean;
    order?: number;
    /** What else must match for meshes to share an instanced draw: layers, receiving shadows, being instanceable at all. */
    group?: number;
}
/** What building a render list counted: nodes visited, culled, and lights dropped. */
export interface RenderStats3D {
    visited: number;
    culled: number;
    /** Point and spot lights past the renderer's limits that the last build left out. */
    lightsDropped: number;
}
/** Internal stand-in for ordinary draws. Its instance matrices are the original world transforms. */
export class AutoBatchMesh3D extends InstancedMesh3D {
}
/** Whether a representative draw can acquire a matrix-only batch when enough meshes enter view. */
export function canAutoInstance3D(mesh: Mesh3D, material: Material3D, shadow: boolean): boolean;
/** What a camera sees, sorted for drawing: opaque and transparent items, shadow casters and lights. */
export class RenderList3D {
    #private;
    readonly opaque: RenderItem3D[];
    readonly transparent: RenderItem3D[];
    /** Visible-to-light meshes; shadow passes cull these against each light volume. */
    readonly shadowCasters: Mesh3D[];
    readonly directionalLights: Light3D[];
    readonly pointLights: Light3D[];
    readonly spotLights: Light3D[];
    /**
     * Point lights past the eight a frame lights directly, nearest first: they are lit through the tiled light
     * list instead, each only where its range reaches. Lights with no range are not among them.
     */
    readonly tiledPointLights: Light3D[];
    /** Whether lights past the eight go to the tiled list (the renderer sets this) or are dropped. */
    tiledLights: boolean;
    /** Summed ambient radiance, plus hemisphere sky and ground radiance. */
    readonly ambient: Float32Array<ArrayBuffer>;
    readonly hemisphereSky: Float32Array<ArrayBuffer>;
    readonly hemisphereGround: Float32Array<ArrayBuffer>;
    readonly stats: RenderStats3D;
    /**
     * Runs of at least this many plain meshes with the same geometry and
     * material are drawn as one instanced draw; shadow casters are grouped the
     * same way. 0 draws every mesh on its own.
     */
    autoInstanceThreshold: number;
    /** How many instanced draws automatic instancing made in the last build, and how many meshes they stand for. */
    readonly instancing: {
        batches: number;
        meshes: number;
    };
    /** Monotonic frame id, used to update each skeleton once per frame. */
    get frame(): number;
    build(scene: Scene3D, camera: Camera3D, filter?: {
        readonly layerMask: number;
        readonly hidden: readonly Object3D[];
    }): void;
    /** Copy the sorted opaque items out, replacing each long enough run of like meshes with one instanced item. */
    private fold;
    /** Shadow casters that share a geometry and a material are drawn into the shadow maps as one instanced mesh. */
    private groupCasters;
    /** The instanced stand-in for a run of meshes, with their world matrices as its instances. */
    private batch;
    /** Forget stand-ins that have not been used for a while. */
    private retire;
    private visit;
    private addLight;
    /**
     * Keeps at most `limit` of the lights found, the ones that matter most to the camera: a light whose range
     * reaches the camera before one that does not, then the brightest at the camera's distance. A light that
     * casts a shadow counts as reaching. Kept lights stay in scene order, so a frame with no more lights than
     * the limit is unchanged.
     */
    private keepLights;
    private addMesh;
    private push;
    /** Drop pooled references so retired scene content can be collected. */
    clear(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/webGL2FrameMetrics3D.d.ts' {
/** Which view a pass drew: the main one, a reflection, or offscreen. */
export type World3DViewKind = 'main' | 'reflection' | 'offscreen';
/** What a pass drew: color, shadows, a depth prepass, an outline mask or post-processing. */
export type World3DPassKind = 'color' | 'shadow' | 'depth-prepass' | 'outline-mask' | 'postprocess';
/** How long a pass took on the GPU, or why that is not known. */
export type World3DGpuTiming = {
    readonly status: 'ready';
    readonly milliseconds: number;
} | {
    readonly status: 'disabled' | 'unsupported' | 'pending' | 'unavailable' | 'disjoint' | 'context-lost';
};
/** One pass of a frame: its view and kind, its size, its draws and triangles, and its times. */
export interface World3DFramePass {
    readonly view: World3DViewKind;
    /** Zero-based render() call within this application frame. */
    readonly viewIndex: number;
    readonly kind: World3DPassKind;
    readonly width: number;
    readonly height: number;
    /** Shadow map edge lengths, including each cascade and point-light face. */
    readonly shadowMapSizes?: readonly number[];
    readonly drawCalls: number;
    readonly triangles: number;
    readonly cpuSubmissionMs: number;
    /** Re-read after pollFrameTimings() to observe an asynchronously resolved sample. */
    readonly gpuTime: World3DGpuTiming;
}
/** What a frame drew: its draws and triangles, its CPU time, and its passes and reflections. */
export interface World3DFrameMetrics {
    readonly drawCalls: number;
    readonly triangles: number;
    /** Time in renderer calls, including render list preparation and WebGL submission. */
    readonly cpuSubmissionMs: number;
    readonly passes: readonly World3DFramePass[];
    /** Successful planar reflection draws and scheduled reuse of an existing reflection. */
    readonly reflections: {
        readonly rendered: number;
        readonly reused: number;
    };
}
type MutablePass = {
    -readonly [Key in keyof World3DFramePass]: World3DFramePass[Key];
};
interface PendingQuery {
    readonly query: WebGLQuery;
    readonly setResult: (timing: World3DGpuTiming) => void;
}
interface ActivePass {
    readonly pass: MutablePass;
    readonly started: number;
    readonly timer?: PendingQuery;
}
/** Measures only opt-in WebGL2 application frames. Draw paths never wait for GPU results. */
export class WebGL2FrameMetrics3D {
    #private;
    private readonly gl;
    constructor(gl: WebGL2RenderingContext);
    capture(draw: () => void, gpu: boolean): World3DFrameMetrics;
    recordReflection(kind: 'rendered' | 'reused'): void;
    beginView(): number;
    endView(started: number): void;
    begin(view: World3DViewKind, viewIndex: number, kind: World3DPassKind, width: number, height: number, shadowMapSizes?: readonly number[]): ActivePass | undefined;
    end(active: ActivePass | undefined): void;
    record(drawCalls: number, triangles: number): void;
    private startQuery;
    poll(): void;
    reset(lost: boolean): void;
    private settlePending;
}
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/shared3D.d.ts' {
export type { Renderer3D, Renderer3DInfo, ToneMapping3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/frame3D.d.ts';
export { OrbitControls3D, createOrbitControls3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/OrbitControls3D.d.ts';
export type { OrbitControlsOptions3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/OrbitControls3D.d.ts';
export { loadTexture3D, loadCubeTexture3D, loadGltfFromUrl3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/loaders3D.d.ts';
export type { LoadOptions3D, TextureLoadOptions3D, GltfUrlLoadOptions3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/loaders3D.d.ts';
export { GLTF_ASSET_3D, TEXTURE_ASSET_3D, CUBE_TEXTURE_ASSET_3D, SCENE_ASSET_3D, registerWorld3DAssets } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/assets3D.d.ts';
export type { World3DAssetOptions } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/assets3D.d.ts';
export { World3DView, createWorld3DView } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/World3DView.d.ts';
export type { World3DClockSource, World3DViewOptions, World3DViewTiming } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/World3DView.d.ts';
export { createWorld3DHost, startWorld3DLoop } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/host3D.d.ts';
export type { World3DLoopSource, World3DLoopOptions, World3DLoopTiming } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/host3D.d.ts';
export { POST3D_LIMITS, createPostProcessSettings3D, createCustomPost3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/post3D.d.ts';
export type { PostProcessSettings3D, CustomPost3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/post3D.d.ts';
export { FlyControls3D, createFlyControls3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/FlyControls3D.d.ts';
export type { FlyControlsOptions3D, FlyControlsKeys3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/FlyControls3D.d.ts';
export { AudioListener3D, PositionalAudio3D, createAudioListener3D, createPositionalAudio3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/Audio3D.d.ts';
export type { AudioListenerOptions3D, PositionalAudioOptions3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/Audio3D.d.ts';
export { captureCubeTexture3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/probe3D.d.ts';
export type { CubeCaptureOptions3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/probe3D.d.ts';
export { TransformControls3D, createTransformControls3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/TransformControls3D.d.ts';
export { FollowControls3D, createFollowControls3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/FollowControls3D.d.ts';
export type { FollowControlsOptions3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/FollowControls3D.d.ts';
export { Atmosphere3D, createAtmosphere3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/atmosphere3D.d.ts';
export type { AtmosphereOptions3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/atmosphere3D.d.ts';
export { createCanvasFont3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/canvasFont3D.d.ts';
export type { CanvasFontOptions3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/canvasFont3D.d.ts';
export { WORLD3D_QUALITY_PRESETS, createDynamicResolution3D, createWorld3DApp, pickWorld3DBackend, pickWorld3DQuality, isSoftwareRendered3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/app3D.d.ts';
export type { DynamicResolution3D, DynamicResolutionOptions3D, World3DApp, World3DAppOptions, World3DBackend, World3DDeviceHints, World3DQuality, World3DQualityPreset, World3DShowOptions } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/app3D.d.ts';
export { createScreenMarkers3D, createOverlayScreenMarkers3D, createNativeScreenMarkers3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/markers3D.d.ts';
export type { ScreenMarker3D, ScreenMarkerOptions3D, ScreenMarkers3D, ScreenMarkersOptions3D, ScreenMarkerInsets3D, OverlayScreenMarkerOptions3D, OverlayScreenMarker3D, OverlayScreenMarkersOptions3D, OverlayScreenMarkers3D, NativeScreenMarkersOptions3D, NativeScreenMarkerTarget3D, NativeScreenMarkerOffset3D, NativeScreenMarkerInteraction3D, NativeScreenMarkerRect3D, NativeProjectedPoint3D, NativeScreenMarkerFrame3D, NativeScreenMarkerCandidate3D, NativeScreenMarkerResolver3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/markers3D.d.ts';
export { createWorld3DStats } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/stats3D.d.ts';
export type { World3DStats, World3DStatsOptions } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/stats3D.d.ts';
export { createWorld3DOverlay } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/overlay3D.d.ts';
export type { World3DOverlay, World3DOverlayOptions, World3DOverlayStartupTiming } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/overlay3D.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/OrbitControls3D.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
/** Orbit controls to make: their target, distances and angles, how fast they turn, pan and zoom, and which of these are on. */
export interface OrbitControlsOptions3D {
    readonly target?: readonly [number, number, number];
    readonly minDistance?: number;
    readonly maxDistance?: number;
    /** Polar angle limits in radians, measured from the +Y axis. */
    readonly minPolarAngle?: number;
    readonly maxPolarAngle?: number;
    readonly rotateSpeed?: number;
    readonly panSpeed?: number;
    readonly zoomSpeed?: number;
    /** Fraction of motion kept per 1/60 s; 0 disables inertia. */
    readonly damping?: number;
    readonly enablePan?: boolean;
    readonly enableZoom?: boolean;
    readonly enableRotate?: boolean;
    /** Radians per second of automatic rotation about the Y axis. */
    readonly autoRotateSpeed?: number;
}
/** Turns a camera around a target, pans and zooms it, with the mouse and touch. */
export class OrbitControls3D implements Disposable {
    #private;
    readonly camera: Camera3D;
    readonly element: HTMLElement;
    readonly target: Float32Array<ArrayBuffer>;
    minDistance: number;
    maxDistance: number;
    minPolarAngle: number;
    maxPolarAngle: number;
    rotateSpeed: number;
    panSpeed: number;
    zoomSpeed: number;
    damping: number;
    enablePan: boolean;
    enableZoom: boolean;
    enableRotate: boolean;
    autoRotateSpeed: number;
    enabled: boolean;
    constructor(camera: Camera3D, element: HTMLElement, options?: OrbitControlsOptions3D);
    /** Recompute the orbit parameters after moving the camera or target directly. */
    syncFromCamera(): void;
    private readonly onContextMenu;
    private readonly onPointerDown;
    private readonly onPointerUp;
    private pinchDistance;
    private readonly onPointerMove;
    private addPan;
    private readonly onWheel;
    /** Apply pending input and place the camera. Returns true while the view is still moving. */
    update(deltaSeconds?: number): boolean;
    /** Detach every listener. Idempotent. */
    dispose(): void;
}
/** Makes orbit controls for a camera on an element. */
export function createOrbitControls3D(camera: Camera3D, element: HTMLElement, options?: OrbitControlsOptions3D): OrbitControls3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/loaders3D.d.ts' {
import type { GltfAsset3D, GltfLoadOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gltf3D.d.ts';
import type { Ktx2Options3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Ktx23D.d.ts';
import { CubeTexture3D, Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import type { TextureOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/** How a 3D asset is loaded: a signal that cancels it, and the most bytes it reads. */
export interface LoadOptions3D {
    readonly signal?: AbortSignal;
    /** Upper bound for one downloaded file, in bytes. Defaults to 256 MiB. */
    readonly maxBytes?: number;
}
/** Texture loading options; `transcodeKtx2` handles KTX2 payloads the built-in reader cannot use directly. */
export interface TextureLoadOptions3D extends TextureOptions3D, LoadOptions3D {
    readonly transcodeKtx2?: Ktx2Options3D['transcode'];
}
/** glTF loading options: download limits plus the optional KTX2, meshopt and Draco decoders. */
export interface GltfUrlLoadOptions3D extends LoadOptions3D, Pick<GltfLoadOptions3D, 'transcodeKtx2' | 'decodeMeshopt' | 'decodeDraco'> {
}
/**
 * Load an image or KTX2 file as a texture. `flipY` defaults to true so V = 0 is the bottom
 * row, matching the built-in primitives.
 */
export function loadTexture3D(url: string, options?: TextureLoadOptions3D): Promise<Texture3D>;
/** Load six square images in +X, -X, +Y, -Y, +Z, -Z order as a cube texture. */
export function loadCubeTexture3D(urls: readonly string[], options?: TextureOptions3D & LoadOptions3D): Promise<CubeTexture3D>;
/** Load a .glb or .gltf file; relative buffer and image URIs resolve against `url`. */
export function loadGltfFromUrl3D(url: string, options?: GltfUrlLoadOptions3D): Promise<GltfAsset3D>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gltf3D.d.ts' {
import { AnimationClip3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
import { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import type { Ktx2Options3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Ktx23D.d.ts';
import { Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import type { TextureSource3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/** An image a glTF file needs decoded: its index, media type, and its bytes or URI. */
export interface GltfImageRequest3D {
    readonly index: number;
    readonly mimeType: string | undefined;
    /** Encoded image bytes when embedded in a buffer or data URI. */
    readonly bytes: Uint8Array | undefined;
    /** Relative or absolute URI when the image is external. */
    readonly uri: string | undefined;
}
/** How a glTF file's parts are loaded: its images, its other buffers, and its KTX2, meshopt and Draco data. */
export interface GltfLoadOptions3D {
    /** Reject primitives whose joint influences cannot be represented by JOINTS_0 and WEIGHTS_0 alone. */
    readonly strictFourInfluences?: boolean;
    /** Decode an encoded image into pixels or a host image object. */
    readonly decodeImage?: (request: GltfImageRequest3D) => Promise<TextureSource3D>;
    /** Fetch an external .bin buffer referenced by a .gltf file. */
    readonly loadBuffer?: (uri: string) => Promise<Uint8Array>;
    /** Transcode KTX2 payloads the built-in reader cannot use directly (Basis Universal, supercompressed). */
    readonly transcodeKtx2?: Ktx2Options3D['transcode'];
    /**
     * Decode one EXT_meshopt_compression buffer view into `count * stride`
     * bytes, with the view's filter already applied.
     */
    readonly decodeMeshopt?: (request: GltfMeshoptRequest3D) => Uint8Array;
    /** Decode one KHR_draco_mesh_compression primitive. */
    readonly decodeDraco?: (request: GltfDracoRequest3D) => Promise<GltfDracoResult3D> | GltfDracoResult3D;
}
/** Meshopt data a glTF file needs decoded: its bytes, count, stride, mode and filter. */
export interface GltfMeshoptRequest3D {
    readonly source: Uint8Array;
    readonly count: number;
    readonly stride: number;
    readonly mode: 'ATTRIBUTES' | 'TRIANGLES' | 'INDICES';
    readonly filter: 'NONE' | 'OCTAHEDRAL' | 'QUATERNION' | 'EXPONENTIAL';
}
/** Draco data a glTF file needs decoded: its bytes and the attributes and component types it holds. */
export interface GltfDracoRequest3D {
    readonly bytes: Uint8Array;
    /** glTF semantic (POSITION, NORMAL, ...) to Draco attribute id. */
    readonly attributes: Readonly<Record<string, number>>;
    /** glTF component type (5120 to 5126) each semantic's accessor asks for. */
    readonly componentTypes: Readonly<Record<string, number>>;
    /** glTF component type of the index accessor, when the primitive is indexed. */
    readonly indexComponentType: number | undefined;
}
/** Decoded Draco data: its attributes by name and its indices. */
export interface GltfDracoResult3D {
    /** Decoded arrays by glTF semantic, in the component type of the matching accessor. */
    readonly attributes: Readonly<Record<string, Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array | Int8Array>>;
    readonly indices?: Uint32Array | Uint16Array;
}
/** A loaded glTF file: its scenes, animations, cameras, materials, textures and geometries. */
export interface GltfAsset3D {
    /** Root of the default scene (or the first one). */
    readonly scene: Object3D;
    readonly scenes: readonly Object3D[];
    readonly animations: readonly AnimationClip3D[];
    readonly cameras: readonly Camera3D[];
    readonly materials: readonly Material3D[];
    readonly textures: readonly Texture3D[];
    readonly geometries: readonly Geometry3D[];
    /** Release every geometry, material and texture created for this asset. */
    dispose(): void;
}
/** Parse a glTF 2.0 asset from .glb bytes, .gltf JSON bytes or an already parsed JSON object. */
export function loadGltf3D(data: Uint8Array | object, options?: GltfLoadOptions3D): Promise<GltfAsset3D>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts' {
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** What an animation track moves: a node's position, rotation, scale, or morph weights. */
export type AnimationPath3D = 'position' | 'quaternion' | 'scale' | 'weights';
/** How a track goes between its keys: it steps, moves in a line, or follows a cubic spline. */
export type AnimationInterpolation3D = 'step' | 'linear' | 'cubic';
/** How an action plays its clip: over and over, once, or back and forth. */
export type AnimationLoop3D = 'repeat' | 'once' | 'pingpong';
/** The most tracks, keys and actions animations hold. */
export const ANIMATION3D_LIMITS: Readonly<{
    readonly maxTracks: 4096;
    readonly maxKeys: 1048576;
    readonly maxActions: 256;
}>;
/** A track to make: the node it moves by name, what it moves, its key times and values, and its interpolation. */
export interface AnimationTrackInput3D {
    /** Name of the animated node, resolved under the mixer root. */
    readonly targetName: string;
    readonly path: AnimationPath3D;
    /** Strictly increasing key times in seconds. */
    readonly times: ArrayLike<number>;
    /**
     * Key values, `size` numbers per key. Cubic tracks store in-tangent,
     * value and out-tangent for every key (3 * size numbers), as in glTF.
     */
    readonly values: ArrayLike<number>;
    readonly interpolation?: AnimationInterpolation3D;
}
/** One track of a clip: the node it moves, what it moves, its keys and its interpolation. */
export interface AnimationTrack3D {
    readonly targetName: string;
    readonly path: AnimationPath3D;
    readonly times: Float32Array;
    readonly values: Float32Array;
    readonly interpolation: AnimationInterpolation3D;
    /** Components per key: 3, 4, or the morph target count. */
    readonly size: number;
}
/** A named animation: its tracks and its length in seconds. */
export class AnimationClip3D {
    readonly name: string;
    readonly tracks: readonly AnimationTrack3D[];
    readonly duration: number;
    constructor(name: string, tracks: readonly AnimationTrackInput3D[], duration?: number);
}
/** Makes a clip from its name and tracks; malformed tracks are refused. */
export function createAnimationClip3D(input: {
    readonly name?: string;
    readonly tracks: readonly AnimationTrackInput3D[];
    readonly duration?: number;
}): AnimationClip3D;
/** Evaluate one track at `time` into `out`; `hint` caches the last key index. */
export function sampleAnimationTrack3D(track: AnimationTrack3D, time: number, out: Float32Array, hint: {
    index: number;
}): void;
/** One clip playing on a mixer: play, stop and reset it, fade it in or out, or cross-fade to another. */
export class AnimationAction3D {
    #private;
    readonly clip: AnimationClip3D;
    /** Blend weight before fading is applied. */
    weight: number;
    timeScale: number;
    loop: AnimationLoop3D;
    /** Hold the last frame after a 'once' action ends instead of releasing the pose. */
    clampWhenFinished: boolean;
    paused: boolean;
    /** Invoked once when a non-repeating action reaches its end. */
    onFinished: ((action: AnimationAction3D) => void) | undefined;
    /** @internal Created by AnimationMixer3D.clipAction(). */
    constructor(clip: AnimationClip3D, bound: readonly unknown[]);
    get time(): number;
    set time(value: number);
    get isRunning(): boolean;
    /** Weight actually applied this frame, including any fade in progress. */
    get effectiveWeight(): number;
    play(): this;
    /** Stop contributing and rewind. */
    stop(): this;
    reset(): this;
    fadeIn(seconds: number): this;
    fadeOut(seconds: number): this;
    /** Fade this action out while fading `next` in over the same interval. */
    crossFadeTo(next: AnimationAction3D, seconds: number): this;
    private currentFade;
    private fade;
    /** @internal Advance time and add this action's samples to the property mixes. */
    advance(delta: number, scratch: Float32Array): void;
}
/** Plays clips on the subtree under `root`, blending concurrent actions by weight. */
export class AnimationMixer3D {
    #private;
    readonly root: Object3D;
    timeScale: number;
    constructor(root: Object3D);
    /** Create (or return the existing) action for a clip. Tracks whose target is missing are skipped. */
    clipAction(clip: AnimationClip3D): AnimationAction3D;
    /** Advance every running action by `deltaSeconds` and write the blended pose. */
    update(deltaSeconds: number): void;
    stopAll(): void;
    /** Stop every action and restore the pose captured when each property was first bound. */
    restorePose(): void;
    /** Forget an action so its clip can be collected. */
    uncache(clip: AnimationClip3D): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Ktx23D.d.ts' {
import type { CompressedPixels3D, TextureColorSpace3D, TexturePixels3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/** What a KTX2 file holds: its format, size, levels and supercompression. */
export interface Ktx2Info3D {
    /** Vulkan format number; 0 marks a Basis Universal payload. */
    readonly vkFormat: number;
    readonly width: number;
    readonly height: number;
    readonly levelCount: number;
    /** 0 none, 1 BasisLZ, 2 Zstandard, 3 zlib. */
    readonly supercompression: number;
    /** Stored level byte ranges, largest level first. */
    readonly levels: readonly Uint8Array[];
    /** The complete file, for transcoders that parse the container themselves. */
    readonly file: Uint8Array;
}
/** A transcoded KTX2 texture: its pixels and color space. */
export interface Ktx2Result3D {
    readonly source: TexturePixels3D | CompressedPixels3D;
    readonly colorSpace: TextureColorSpace3D;
}
/** How a KTX2 file is transcoded for the GPU in use. */
export interface Ktx2Options3D {
    /** Convert supercompressed or unknown-format payloads, overriding built-in decompression when provided. */
    readonly transcode?: (info: Ktx2Info3D) => Promise<Ktx2Result3D> | Ktx2Result3D;
}
/** True when `bytes` starts with the KTX 2.0 file identifier. */
export function isKtx23D(bytes: Uint8Array): boolean;
/** Read a KTX 2.0 file holding one 2D texture and its mip chain. */
export function parseKtx23D(bytes: Uint8Array, options?: Ktx2Options3D): Promise<Ktx2Result3D>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/assets3D.d.ts' {
import type { AssetManager, AssetType } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { GltfAsset3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gltf3D.d.ts';
import type { DeserializedScene3D, DeserializeOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Serialize3D.d.ts';
import { CubeTexture3D, Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import type { TextureOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import type { GltfUrlLoadOptions3D, TextureLoadOptions3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/loaders3D.d.ts';
/** A loaded glTF file. The reference id is the file URL. */
export const GLTF_ASSET_3D: AssetType<GltfAsset3D>;
/** A 2D texture loaded from an image or KTX2 file. The reference id is the file URL. */
export const TEXTURE_ASSET_3D: AssetType<Texture3D>;
/**
 * A cube texture. The reference id is a URL containing `{face}`, replaced by
 * px, nx, py, ny, pz and nz in turn.
 */
export const CUBE_TEXTURE_ASSET_3D: AssetType<CubeTexture3D>;
/** A scene document written by serializeScene3D. The reference id is the JSON file URL. */
export const SCENE_ASSET_3D: AssetType<DeserializedScene3D>;
/** How a 3D app loads assets: how URLs are resolved, how many bytes, and how textures and compressed data are decoded. */
export interface World3DAssetOptions {
    /** Map a reference id to the URL to download. Defaults to using the id as the URL. */
    readonly resolveUrl?: (id: string) => string;
    /** Upper bound for one downloaded file, in bytes. */
    readonly maxBytes?: number;
    /** Sampling options applied to every texture loaded through TEXTURE_ASSET_3D. */
    readonly texture?: TextureOptions3D;
    /** Sampling options applied to every cube texture. */
    readonly cubeTexture?: TextureOptions3D;
    readonly transcodeKtx2?: TextureLoadOptions3D['transcodeKtx2'];
    readonly decodeMeshopt?: GltfUrlLoadOptions3D['decodeMeshopt'];
    readonly decodeDraco?: GltfUrlLoadOptions3D['decodeDraco'];
    /** Resolve keyed textures referenced by scene documents. */
    readonly resolveTexture?: DeserializeOptions3D['resolveTexture'];
}
/**
 * Register the World3D asset providers on an AssetManager. Call once per
 * Engine, then acquire with `assets.acquire(createAssetRef(GLTF_ASSET_3D, url))`.
 */
export function registerWorld3DAssets(assets: AssetManager, options?: World3DAssetOptions): void;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Serialize3D.d.ts' {
import { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/** The format name of a saved scene document. */
export const SCENE_DOCUMENT_FORMAT_3D = "egret.world3d.scene";
/** The version of the scene document format. */
export const SCENE_DOCUMENT_VERSION_3D = 1;
/** The most nodes, embedded texture bytes and document bytes a scene document has. */
export const SERIALIZE3D_LIMITS: Readonly<{
    readonly maxNodes: 65536;
    readonly maxEmbeddedTextureBytes: 1048576;
    readonly maxDocumentBytes: 268435456;
}>;
type Json = Record<string, any>;
/** A scene saved as JSON: its nodes, geometries, materials, textures and skeletons, and what was skipped. */
export interface SceneDocument3D {
    readonly format: typeof SCENE_DOCUMENT_FORMAT_3D;
    readonly version: number;
    readonly root: number;
    readonly nodes: readonly Json[];
    readonly geometries: readonly Json[];
    readonly materials: readonly Json[];
    readonly textures: readonly Json[];
    readonly skeletons: readonly Json[];
    /** Names of nodes that were written as plain objects because their type cannot be saved. */
    readonly skipped: readonly string[];
}
/** How a scene is saved: the key each texture is saved by. */
export interface SerializeOptions3D {
    /** Stable key for a texture that should be stored by reference, such as its asset id. */
    readonly textureKey?: (texture: Texture3D) => string | undefined;
    /**
     * Stable key for a geometry the game can make again, such as the name of a model it builds in code: the geometry is
     * then saved as that key alone, not as all its vertices. Undefined, or an empty string, saves it whole.
     */
    readonly geometryKey?: (geometry: Geometry3D) => string | undefined;
}
/** How a scene is loaded back: how each texture key is turned into a texture. */
export interface DeserializeOptions3D {
    /** Return the texture for a key written by `textureKey`. */
    readonly resolveTexture?: (key: string) => Texture3D | undefined;
    /**
     * Return the geometry for a key written by `geometryKey`. It stays the game's: disposing the loaded scene leaves it.
     * A key with no geometry gives an empty one, so the rest of the scene still loads.
     */
    readonly resolveGeometry?: (key: string) => Geometry3D | undefined;
}
/** A scene loaded back: its root, cameras, geometries, materials and textures. */
export interface DeserializedScene3D {
    readonly root: Object3D;
    readonly cameras: readonly Camera3D[];
    readonly geometries: readonly Geometry3D[];
    readonly materials: readonly Material3D[];
    /** Textures created from embedded pixels; resolved textures stay owned by their provider. */
    readonly textures: readonly Texture3D[];
    /** Release every resource this call created. */
    dispose(): void;
}
/** Write the subtree under `root` as JSON-safe data. */
export function serializeScene3D(root: Object3D, options?: SerializeOptions3D): SceneDocument3D;
/** Rebuild a subtree from data produced by serializeScene3D. */
export function deserializeScene3D(saved: SceneDocument3D, options?: DeserializeOptions3D): DeserializedScene3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/World3DView.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { AnimationMixer3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import type { Scene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import type { OrbitControls3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/OrbitControls3D.d.ts';
import type { Renderer3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/frame3D.d.ts';
/** The part of an Engine this view needs: its explicit game clock. */
export interface World3DClockSource {
    readonly clock: {
        onTick(scope: Scope, handler: (tick: {
            readonly deltaSeconds: number;
            readonly elapsedSeconds: number;
        }) => undefined): Disposable;
    };
}
/** CPU phases of a World3D view tick; a rendered result is not GPU completion. */
export interface World3DViewTiming {
    readonly id: number;
    readonly elapsedSeconds: number;
    readonly deltaSeconds: number;
    readonly callbackStartMs: number;
    readonly callbackEndMs: number;
    readonly updateMs: number;
    readonly renderMs: number;
    readonly outcome: 'rendered' | 'refused' | 'failed';
}
/** A 3D view to make: its renderer, scene and camera, its mixers and controls, its update, and how it resizes. */
export interface World3DViewOptions {
    readonly renderer: Renderer3D;
    readonly scene: Scene3D;
    readonly camera: Camera3D;
    readonly mixers?: readonly AnimationMixer3D[];
    readonly controls?: OrbitControls3D;
    /** Called every tick before animation and rendering. */
    readonly onUpdate?: (deltaSeconds: number, elapsedSeconds: number) => void;
    /** Opt-in CPU timings for active ticks; observer failures cannot change the view. */
    readonly onFrameTiming?: (sample: World3DViewTiming) => void;
    /** Prepare on the Engine clock and draw explicitly in the same turn. Defaults to immediate drawing. */
    readonly deferRender?: boolean;
    /** Keep the drawing buffer and camera aspect matched to the canvas CSS size. Defaults to true. */
    readonly autoResize?: boolean;
    /** Upper bound for the device pixel ratio used by autoResize. Defaults to 2. */
    readonly maxPixelRatio?: number;
    /** Step particle emitters found in the scene. Defaults to true. */
    readonly updateParticles?: boolean;
    /** Receives failures thrown while updating or drawing; the view keeps ticking. */
    readonly onError?: (cause: unknown) => void;
}
/** Draws a scene from a camera on each tick of the Engine, updating its mixers and controls. */
export class World3DView implements Disposable {
    #private;
    readonly renderer: Renderer3D;
    readonly mixers: AnimationMixer3D[];
    controls: OrbitControls3D | undefined;
    constructor(engine: World3DClockSource, scope: Scope, options: World3DViewOptions);
    get isDisposed(): boolean;
    get scene(): Scene3D;
    set scene(value: Scene3D);
    get camera(): Camera3D;
    set camera(value: Camera3D);
    /** Skip animation and drawing while true; the clock subscription stays active. */
    get paused(): boolean;
    set paused(value: boolean);
    /** Change the submission order without resetting the Engine clock or retaining old work. */
    get deferRender(): boolean;
    set deferRender(value: boolean);
    private clearPending;
    private preparePending;
    private reportTiming;
    /** Advance and draw one frame. Normally driven by the Engine clock. */
    tick(deltaSeconds: number, elapsedSeconds: number): void;
    /**
     * Consume the latest prepared draw synchronously, for example after the shared
     * 2D submission of the same browser frame. True only when the renderer accepted it.
     */
    drawPending(): boolean;
    /** Stop ticking. The renderer, scene and controls stay owned by their creator. */
    dispose(): void;
}
/** Makes a view that draws a scene on each tick of the Engine's clock. */
export function createWorld3DView(engine: World3DClockSource, scope: Scope, options: World3DViewOptions): World3DView;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/host3D.d.ts' {
import type { Disposable, HostAdapter } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/**
 * Host adapter that reserves `canvas` for one Engine. The world3d renderer
 * owns the WebGL context, so this host has no device to start or close.
 */
export function createWorld3DHost(canvas: HTMLCanvasElement | OffscreenCanvas): HostAdapter;
/** What drives a 3D view: an Engine's clock and the call that advances it. */
export interface World3DLoopSource {
    advanceTime(sourceSeconds: number): unknown;
    readonly clock: {
        readonly maxDeltaSeconds: number;
        pause(): void;
        resume(): void;
    };
}
/** A 3D RAF callback and its CPU clock advance, on the same time origin as 2D loop timings. */
export interface World3DLoopTiming {
    readonly id: number;
    readonly rafTimestampMs: number;
    readonly callbackStartMs: number;
    readonly callbackEndMs: number;
    readonly advanceMs: number;
    readonly reanchored: boolean;
    readonly outcome: 'advanced' | 'failed';
}
export interface World3DLoopOptions {
    /** Observational only; callback exceptions cannot stop or change the clock. */
    readonly onFrameTiming?: (sample: World3DLoopTiming) => void;
}
/**
 * Advance the Engine clock once per display frame. A gap longer than the
 * clock's delta limit (a hidden tab, a long shader compile) re-anchors the
 * clock instead of producing one oversized step. Dispose the returned handle
 * before disposing the Engine. Failures stop the loop and go to `onError`
 * when given, otherwise they surface as uncaught errors.
 */
export function startWorld3DLoop(engine: World3DLoopSource, onError?: (cause: unknown) => void, options?: World3DLoopOptions): Disposable;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/FlyControls3D.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
/** Fly controls to make: how fast they move and look, whether they fly, use pointer lock or damp, and their keys. */
export interface FlyControlsOptions3D {
    /** Units per second. */
    readonly moveSpeed?: number;
    /** Multiplier while the sprint key is held. */
    readonly sprintMultiplier?: number;
    /** Radians per pixel of pointer movement. */
    readonly lookSpeed?: number;
    /** Move along the view direction and allow vertical keys; otherwise stay level. */
    readonly fly?: boolean;
    /** Request pointer lock on click. Without it, drag to look. */
    readonly pointerLock?: boolean;
    /** Fraction of velocity kept per 1/60 s; 0 stops at once. */
    readonly damping?: number;
    /** Key codes (KeyboardEvent.code) for each action. */
    readonly keys?: Partial<FlyControlsKeys3D>;
}
/** The keys of fly controls: forward, back, left, right, up, down and sprint. */
export interface FlyControlsKeys3D {
    readonly forward: readonly string[];
    readonly back: readonly string[];
    readonly left: readonly string[];
    readonly right: readonly string[];
    readonly up: readonly string[];
    readonly down: readonly string[];
    readonly sprint: readonly string[];
}
/** Moves a camera with the keyboard and mouse, walking or flying. */
export class FlyControls3D implements Disposable {
    #private;
    readonly camera: Camera3D;
    readonly element: HTMLElement;
    moveSpeed: number;
    sprintMultiplier: number;
    lookSpeed: number;
    fly: boolean;
    pointerLock: boolean;
    damping: number;
    enabled: boolean;
    /** Heading about +Y and elevation, in radians. Write them to aim the camera. */
    yaw: number;
    pitch: number;
    /** Current velocity in world units per second. */
    readonly velocity: Float32Array<ArrayBuffer>;
    constructor(camera: Camera3D, element: HTMLElement, options?: FlyControlsOptions3D);
    private isLooking;
    /** True while the pointer is captured for looking around. */
    get isLocked(): boolean;
    /** Release pointer lock, as when opening a menu. */
    unlock(): void;
    private pressed;
    update(deltaSeconds: number): void;
    dispose(): void;
}
/** Makes fly controls for a camera on an element. */
export function createFlyControls3D(camera: Camera3D, element: HTMLElement, options?: FlyControlsOptions3D): FlyControls3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/Audio3D.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** An audio listener to make: its audio context and volume. */
export interface AudioListenerOptions3D {
    /** Reuse an existing context; otherwise one is created. */
    readonly context?: AudioContext;
    readonly volume?: number;
}
/** Ears of the scene. Attach it to the camera (or pass the camera to update()). */
export class AudioListener3D extends Object3D implements Disposable {
    #private;
    readonly context: AudioContext;
    /** Everything this listener hears passes through this gain. */
    readonly output: GainNode;
    constructor(options?: AudioListenerOptions3D);
    get volume(): number;
    set volume(value: number);
    /** Browsers start audio suspended until a user gesture; call this from one. */
    resume(): Promise<void>;
    /** Fetch and decode a sound file into a buffer that any number of sources can share. */
    load(url: string, signal?: AbortSignal): Promise<AudioBuffer>;
    /**
     * A buffer of samples made in code, for a sound synthesized rather than loaded: one array per channel, or one array
     * for mono, each value from -1 to 1, at `sampleRate` samples a second (default: the context's). Share it between
     * sources as a loaded buffer.
     */
    bufferFrom(samples: ArrayLike<number> | readonly ArrayLike<number>[], sampleRate?: number): AudioBuffer;
    /** @internal */ register(source: PositionalAudio3D): void;
    /** @internal */ unregister(source: PositionalAudio3D): void;
    /** Copy this node's world pose to the audio listener and every source's to its panner. */
    update(): void;
    dispose(): void;
}
/** A positional sound to make: its buffer and volume, how it fades with distance, its cone, rate, and whether it is spatial. */
export interface PositionalAudioOptions3D {
    readonly buffer?: AudioBuffer;
    readonly loop?: boolean;
    readonly volume?: number;
    /** Distance at which the volume starts to fall. */
    readonly refDistance?: number;
    /** Distance beyond which the volume no longer falls ('linear': reaches zero). */
    readonly maxDistance?: number;
    readonly rolloffFactor?: number;
    readonly distanceModel?: DistanceModelType;
    /** Cone, in degrees, for directional sources pointing along the node's -Z axis. */
    readonly coneInnerAngle?: number;
    readonly coneOuterAngle?: number;
    readonly coneOuterGain?: number;
    readonly playbackRate?: number;
    /** false plays without spatialization, for music and interface sounds. */
    readonly spatial?: boolean;
}
/** A sound placed in the scene. Each play() starts a fresh voice; several may overlap. */
export class PositionalAudio3D extends Object3D implements Disposable {
    #private;
    readonly listener: AudioListener3D;
    readonly gain: GainNode;
    readonly panner: PannerNode | undefined;
    buffer: AudioBuffer | undefined;
    loop: boolean;
    constructor(listener: AudioListener3D, options?: PositionalAudioOptions3D);
    get volume(): number;
    set volume(value: number);
    get isPlaying(): boolean;
    /** The speed and pitch of the voices: set, it changes the voices playing now as well as those to come. */
    get playbackRate(): number;
    set playbackRate(value: number);
    /**
     * Changes the speed and pitch of every voice, playing or to come, gliding over `rampSeconds` (default 0, at once): an
     * engine's note following its speed.
     */
    setPlaybackRate(rate: number, rampSeconds?: number): void;
    /** Start a voice after `delaySeconds`, from `offsetSeconds` into the buffer. */
    play(delaySeconds?: number, offsetSeconds?: number): AudioBufferSourceNode;
    /** Stop every voice of this source. */
    stop(): void;
    /** @internal Copy the node's world pose to the panner. */
    updatePanner(): void;
    dispose(): void;
}
/** Makes the listener 3D sounds are heard by, usually on the camera. */
export function createAudioListener3D(options?: AudioListenerOptions3D): AudioListener3D;
/** Makes a sound that plays from a place in the scene. */
export function createPositionalAudio3D(listener: AudioListener3D, options?: PositionalAudioOptions3D): PositionalAudio3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/probe3D.d.ts' {
import type { Scene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { CubeTexture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import type { Renderer3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/frame3D.d.ts';
/** How a cube is captured around a point: its size, near and far planes, and layers. */
export interface CubeCaptureOptions3D {
    /** Edge of each face in texels. */
    readonly size?: number;
    readonly near?: number;
    readonly far?: number;
    /** Camera layer mask, to leave the reflecting object itself out. */
    readonly layerMask?: number;
}
/** Render six 90-degree views from `position` and return them as a cube texture with mipmaps. */
export function captureCubeTexture3D(renderer: Renderer3D, scene: Scene3D, position: ArrayLike<number>, options?: CubeCaptureOptions3D): Promise<CubeTexture3D>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/TransformControls3D.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { TransformGizmo3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gizmo3D.d.ts';
import type { GizmoMode3D, GizmoSpace3D, TransformGizmoOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gizmo3D.d.ts';
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** Drags a transform gizmo with the mouse and touch to move, turn or scale an object. */
export class TransformControls3D implements Disposable {
    #private;
    readonly camera: Camera3D;
    readonly element: HTMLElement;
    /** The handles; add this to the scene that holds the edited object. */
    readonly gizmo: TransformGizmo3D;
    /**
     * A press that lands on a handle is kept from orbit, fly and follow controls
     * on the same element, made before or after these: the handles listen in the
     * capture phase, which runs first. A press anywhere else reaches them.
     */
    constructor(camera: Camera3D, element: HTMLElement, options?: TransformGizmoOptions3D);
    get mode(): GizmoMode3D;
    set mode(value: GizmoMode3D);
    get space(): GizmoSpace3D;
    set space(value: GizmoSpace3D);
    get enabled(): boolean;
    set enabled(value: boolean);
    get dragging(): boolean;
    get object(): Object3D | undefined;
    attach(object: Object3D): this;
    detach(): this;
    /** Turn a pointer position into a world-space ray; false when the element has no size. */
    private ray;
    /** Keep the handles on the object and at a steady size; call once per frame. */
    update(): void;
    dispose(): void;
}
/** Makes transform controls for a camera on an element. */
export function createTransformControls3D(camera: Camera3D, element: HTMLElement, options?: TransformGizmoOptions3D): TransformControls3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gizmo3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** Whether a gizmo moves, turns or scales what it is attached to. */
export type GizmoMode3D = 'translate' | 'rotate' | 'scale';
/** Whether a gizmo's axes are the world's or the object's own. */
export type GizmoSpace3D = 'world' | 'local';
/** A single axis, a plane spanned by two axes, or 'xyz' for the center handle of the scale mode. */
export type GizmoHandle3D = 'x' | 'y' | 'z' | 'xy' | 'yz' | 'xz' | 'xyz';
/** A gizmo to make: its mode, its space and its size. */
export interface TransformGizmoOptions3D {
    readonly mode?: GizmoMode3D;
    readonly space?: GizmoSpace3D;
    /** Length of the handles as a share of the view height. Defaults to 0.18. */
    readonly size?: number;
}
/** Handles to move, turn or scale an object by dragging them, with snapping. */
export class TransformGizmo3D extends Object3D {
    #private;
    readonly camera: Camera3D;
    mode: GizmoMode3D;
    space: GizmoSpace3D;
    size: number;
    /** Step sizes for dragging: world units, radians and scale factor. Undefined moves freely. */
    translationSnap: number | undefined;
    rotationSnap: number | undefined;
    scaleSnap: number | undefined;
    enabled: boolean;
    /** Called while a drag changes the attached object. */
    onChange: ((object: Object3D) => void) | undefined;
    /** Called when a drag starts (true) or ends (false), for example to pause camera controls. */
    onDraggingChanged: ((dragging: boolean) => void) | undefined;
    constructor(camera: Camera3D, options?: TransformGizmoOptions3D);
    /** The object being edited. */
    get object(): Object3D | undefined;
    get dragging(): boolean;
    /** The handle under the last hover ray, or the one being dragged. */
    get activeHandle(): GizmoHandle3D | undefined;
    attach(object: Object3D): this;
    detach(): this;
    private handleMaterial;
    private part;
    private build;
    /** World scale that keeps the handles the same size on screen. */
    private screenScale;
    /** World pose of the attached object. */
    private pose;
    /**
     * Place the handles on the attached object and size them for the camera.
     * Call once per frame before rendering, after moving the camera or object.
     */
    update(): void;
    private highlight;
    /** World directions of the three handle axes. */
    private axes;
    /** Handle met by a world-space ray, or undefined. Also sets the highlight. */
    hover(origin: ArrayLike<number>, direction: ArrayLike<number>): GizmoHandle3D | undefined;
    private pick;
    private raySphere;
    /** Distance along the line (point, axis) at which it comes closest to a ray. */
    private alongAxis;
    /** Point where a ray meets the plane through `point` with normal `normal`, or undefined when it runs alongside. */
    private onPlane;
    /** Direction from the object toward the camera, used as a drag plane that always faces the viewer. */
    private towardCamera;
    /** Start dragging the handle under the ray. Returns false when the ray misses every handle. */
    beginDrag(origin: ArrayLike<number>, direction: ArrayLike<number>): boolean;
    /** Continue a drag with the current ray, updating the attached object. */
    drag(origin: ArrayLike<number>, direction: ArrayLike<number>): void;
    /** Finish the current drag, keeping the object where it is. */
    endDrag(): void;
    /** Abandon the current drag and put the object back where it started. */
    cancelDrag(): void;
    private setWorldPosition;
    private setWorldQuaternion;
    /** Release the handle geometry and materials. */
    dispose(): void;
}
/** Makes a transform gizmo seen by a camera. */
export function createTransformGizmo3D(camera: Camera3D, options?: TransformGizmoOptions3D): TransformGizmo3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/FollowControls3D.d.ts' {
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { FollowCamera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Character3D.d.ts';
import type { FollowCameraOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Character3D.d.ts';
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** Follow controls to make: how fast they turn and zoom. */
export interface FollowControlsOptions3D extends FollowCameraOptions3D {
    /** Radians turned per pixel dragged. Defaults to 0.005. */
    readonly rotateSpeed?: number;
    /** Share of the distance changed per wheel notch. Defaults to 0.1. */
    readonly zoomSpeed?: number;
}
/** Turns and zooms a follow camera with the mouse and touch. */
export class FollowControls3D implements Disposable {
    #private;
    readonly element: HTMLElement;
    /** The camera rig; read `follow.yaw` or call `follow.moveDirection()` to steer a character relative to the view. */
    readonly follow: FollowCamera3D;
    rotateSpeed: number;
    zoomSpeed: number;
    enabled: boolean;
    constructor(camera: Camera3D, element: HTMLElement, target: Object3D | ArrayLike<number>, options?: FollowControlsOptions3D);
    /** Place the camera; call once per frame after moving the target. */
    update(deltaSeconds?: number): void;
    dispose(): void;
    private forgetPointer;
    private releaseCapture;
}
/** Makes follow controls for a follow camera on an element. */
export function createFollowControls3D(camera: Camera3D, element: HTMLElement, target: Object3D | ArrayLike<number>, options?: FollowControlsOptions3D): FollowControls3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Character3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { CharacterController3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
import type { CharacterControllerOptions3D, PhysicsWorld3D, RigidBody3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
/** How a character moves: its jump and gravity, the steps it climbs, its acceleration and air control, and its grace time to jump. */
export interface CharacterMotorOptions3D extends CharacterControllerOptions3D {
    /** Upward speed given by a jump, in units per second. Defaults to 5. */
    readonly jumpSpeed?: number;
    /** Downward acceleration. Defaults to the size of the world's gravity. */
    readonly gravity?: number;
    /** Tallest ledge the character walks up without jumping. Defaults to 0.3. */
    readonly stepHeight?: number;
    /** How quickly walking speed changes on the ground, in units per second squared. Defaults to 60. */
    readonly acceleration?: number;
    /** Share of the ground acceleration available in the air, 0 to 1. Defaults to 0.3. */
    readonly airControl?: number;
    /** Seconds after walking off a ledge during which a jump still works. Defaults to 0.1. */
    readonly coyoteTime?: number;
    /** Force used to shove dynamic bodies the character walks into. Zero disables pushing. Defaults to 40. */
    readonly pushForce?: number;
    /** Fastest fall, in units per second. Defaults to 50. */
    readonly maxFallSpeed?: number;
}
/**
 * A walking, jumping character. Each frame, after `world.step()`, call
 * `update(deltaSeconds, wishX, wishZ, jump)` with the horizontal velocity the
 * player asks for. The motor owns the capsule in `controller`.
 */
export class CharacterMotor3D {
    #private;
    readonly controller: CharacterController3D;
    readonly world: PhysicsWorld3D;
    /** Current velocity relative to whatever the character stands on. */
    readonly velocity: Float64Array<ArrayBuffer>;
    jumpSpeed: number;
    gravity: number;
    stepHeight: number;
    acceleration: number;
    airControl: number;
    coyoteTime: number;
    pushForce: number;
    maxFallSpeed: number;
    /** Turn, in radians about +Y, that the ground gave the character during the last update. Add it to the character's facing. */
    carriedYaw: number;
    /** True on the update in which a jump started. */
    jumped: boolean;
    constructor(world: PhysicsWorld3D, options?: CharacterMotorOptions3D);
    get position(): Float64Array;
    /** True when the character stands on walkable ground, including the edge of a step. */
    get isGrounded(): boolean;
    get groundBody(): RigidBody3D | undefined;
    /**
     * Move the capsule and report whether it ends up standing. The capsule's
     * own test needs a walkable contact; perched on the lip of a step its round
     * foot touches at a slant, so there the surface straight below decides.
     */
    private settle;
    /** Place the character somewhere else and forget its motion. Invalid coordinates leave the motor unchanged. */
    teleport(x: number, y: number, z: number): void;
    /**
     * Advance the character. `wishX` and `wishZ` are the horizontal velocity
     * the player asks for in world units per second; `jump` asks for a jump
     * this frame.
     */
    update(deltaSeconds: number, wishX: number, wishZ: number, jump?: boolean): void;
}
/** How a follow camera keeps behind its target: its distance and height, its angles, and what it keeps clear of. */
export interface FollowCameraOptions3D {
    /** Distance kept behind the target when nothing is in the way. Defaults to 6. */
    readonly distance?: number;
    readonly minDistance?: number;
    readonly maxDistance?: number;
    /** Height above the target's position that the camera looks at. Defaults to 1.4. */
    readonly height?: number;
    /** Starting direction: `yaw` about +Y (0 looks along -Z) and `pitch` downward, in radians. */
    readonly yaw?: number;
    readonly pitch?: number;
    readonly minPitch?: number;
    readonly maxPitch?: number;
    /** Physics world whose solid bodies block the view. Leave out for no collision. */
    readonly world?: PhysicsWorld3D;
    /** Collision categories that block the view. */
    readonly mask?: number;
    /** Space kept between the camera and a blocking surface. Defaults to 0.25. */
    readonly margin?: number;
    /** Seconds the camera takes to settle back after an obstacle clears. Zero snaps. Defaults to 0.25. */
    readonly recovery?: number;
}
/**
 * Third-person camera: orbits a target at a distance, and moves closer when
 * a wall would hide the target, easing back out afterwards. Set `yaw`,
 * `pitch` and `distance` from input, then call `update()` each frame after
 * the target has moved. The camera must not sit under a transformed parent.
 */
export class FollowCamera3D {
    #private;
    readonly camera: Camera3D;
    /** Followed object, or a fixed world position. */
    target: Object3D | ArrayLike<number>;
    yaw: number;
    pitch: number;
    distance: number;
    minDistance: number;
    maxDistance: number;
    minPitch: number;
    maxPitch: number;
    height: number;
    world: PhysicsWorld3D | undefined;
    mask: number;
    margin: number;
    recovery: number;
    /** Distance actually used on the last update, after obstacles. */
    currentDistance: number;
    constructor(camera: Camera3D, target: Object3D | ArrayLike<number>, options?: FollowCameraOptions3D);
    /**
     * Turn a "forward" and "right" input into a world-space direction on the
     * ground, relative to where the camera looks: (1, 0) walks away from the camera.
     */
    moveDirection(forward: number, right: number, out?: Float32Array | number[]): Float32Array | number[];
    /** Place the camera for the current target, angles and distance. */
    update(deltaSeconds?: number): void;
}
/** Makes a character motor that walks, jumps and climbs steps in a physics world. */
export function createCharacterMotor3D(world: PhysicsWorld3D, options?: CharacterMotorOptions3D): CharacterMotor3D;
/** Makes a camera that follows a target and keeps out of walls. */
export function createFollowCamera3D(camera: Camera3D, target: Object3D | ArrayLike<number>, options?: FollowCameraOptions3D): FollowCamera3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts' {
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { ConvexHullShape3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsHull3D.d.ts';
import { TriangleMeshShape3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsMesh3D.d.ts';
export const raycastExcludingBody3D: unique symbol;
/** The most bodies, substeps, solver steps, contacts a pair keeps and parts of a compound. */
export const PHYSICS3D_LIMITS: Readonly<{
    readonly maxBodies: 16384;
    readonly maxSubSteps: 8;
    readonly maxContactsPerPair: 8;
    readonly maxCompoundChildren: 32;
    readonly maxSolverSteps: 8;
}>;
/** Whether a body never moves, is moved by code, or is moved by the simulation. */
export type BodyType3D = 'static' | 'kinematic' | 'dynamic';
/** The shape of a body: a sphere, box, capsule, plane, convex hull, triangle mesh, or several moving as one. */
export type ShapeDefinition3D = {
    readonly type: 'sphere';
    readonly radius: number;
} | {
    readonly type: 'box';
    readonly halfExtents: readonly [number, number, number];
}
/** Capsule along the local Y axis; `halfHeight` is half the distance between the two cap centers. */
 | {
    readonly type: 'capsule';
    readonly radius: number;
    readonly halfHeight: number;
}
/** Infinite plane through the body position, facing the body's local +Y axis. Static only. */
 | {
    readonly type: 'plane';
}
/** Convex solid given by its corner points; any body type. */
 | {
    readonly type: 'convex';
    readonly hull: ConvexHullShape3D;
}
/** Triangle mesh for level geometry, solid on the front side of each triangle. Static, or kinematic for moving platforms. */
 | {
    readonly type: 'mesh';
    readonly mesh: TriangleMeshShape3D;
}
/**
 * Several solid shapes that move as one body, such as a table or an L-shaped block.
 * The body's position is taken as its center of mass, so place the parts around the origin.
 */
 | {
    readonly type: 'compound';
    readonly children: readonly CompoundChild3D[];
};
/** One part of a compound shape, placed in the body's local frame. */
export interface CompoundChild3D {
    readonly shape: Extract<ShapeDefinition3D, {
        type: 'sphere' | 'box' | 'capsule' | 'convex';
    }>;
    readonly position?: readonly [number, number, number];
    readonly quaternion?: readonly [number, number, number, number];
}
/** A body to add: its kind, shape and mass, where it is, its material and damping, its layers, and the node it moves. */
export interface RigidBodyOptions3D {
    readonly type?: BodyType3D;
    readonly shape: ShapeDefinition3D;
    readonly mass?: number;
    readonly position?: readonly [number, number, number];
    readonly quaternion?: readonly [number, number, number, number];
    readonly restitution?: number;
    readonly friction?: number;
    readonly linearDamping?: number;
    readonly angularDamping?: number;
    /** Report overlaps through contact events without pushing anything. */
    readonly isTrigger?: boolean;
    /** Collision category bits and the categories this body collides with. */
    readonly layer?: number;
    readonly mask?: number;
    /** Stop the body from rotating, as for an upright character. */
    readonly fixedRotation?: boolean;
    /**
     * Continuous collision for fast bodies such as projectiles: each step the
     * body's travel is cut short at the first surface in its path, so it
     * cannot pass through thin walls. The path is probed along the line of
     * the body's center.
     */
    readonly continuous?: boolean;
    /** Scene node placed at the body when it is added and moved with it after each step; it must not have a transformed parent. */
    readonly node?: Object3D;
    readonly userData?: unknown;
}
/** What a ray hit: the body, where, its normal and how far. */
export interface PhysicsRaycastHit3D {
    readonly body: RigidBody3D;
    readonly point: [number, number, number];
    readonly normal: [number, number, number];
    readonly distance: number;
}
/** What a cast shape hit: the body, how far it went, where, and the normal. */
export interface PhysicsShapeCastHit3D {
    readonly body: RigidBody3D;
    /** How far the shape travelled before touching. */
    readonly distance: number;
    readonly point: readonly [number, number, number];
    readonly normal: readonly [number, number, number];
}
/** What a pair of solid bodies did to each other in one step. The object is reused; copy what you keep. */
export interface PhysicsContact3D {
    readonly a: RigidBody3D;
    readonly b: RigidBody3D;
    /** Where they touch, averaged over the contact points and weighted by how hard each one pushed. */
    readonly point: ArrayLike<number>;
    /** Direction from `a` toward `b`. */
    readonly normal: ArrayLike<number>;
    /** Total push along the normal this step; divide by a body's mass for the change of speed it caused. */
    readonly impulse: number;
    /** True in the first step the pair touches. */
    readonly began: boolean;
}
/** A physics world to make: its gravity, its step and substeps, its solver iterations, and whether bodies sleep. */
export interface PhysicsWorldOptions3D {
    readonly gravity?: readonly [number, number, number];
    /** Length of one simulation step in seconds. */
    readonly fixedStep?: number;
    readonly maxSubSteps?: number;
    readonly iterations?: number;
    /**
     * Solve each fixed step in this many smaller slices, finding contacts once. More slices
     * hold tall stacks, long chains and heavy loads on light links far better than more
     * iterations do, at about the same cost when `iterations` is lowered to match. Defaults to 1.
     */
    readonly solverSteps?: number;
    readonly allowSleep?: boolean;
}
type Vec = Float64Array;
/** A body in a physics world: its kind, shape and mass, its material and layers, and calls that move and push it. */
export class RigidBody3D {
    readonly id: number;
    readonly type: BodyType3D;
    readonly shape: ShapeDefinition3D;
    readonly position: Vec;
    /** Unit quaternion, xyzw. Call wake() after writing position or orientation directly. */
    readonly quaternion: Float64Array<ArrayBuffer>;
    readonly linearVelocity: Vec;
    readonly angularVelocity: Vec;
    readonly force: Vec;
    readonly torque: Vec;
    readonly mass: number;
    readonly inverseMass: number;
    restitution: number;
    friction: number;
    linearDamping: number;
    angularDamping: number;
    isTrigger: boolean;
    layer: number;
    mask: number;
    fixedRotation: boolean;
    continuous: boolean;
    node: Object3D | undefined;
    userData: unknown;
    isSleeping: boolean;
    /** @internal */ readonly rotation: Float64Array<ArrayBuffer>;
    /** @internal */ readonly inverseInertiaLocal: Vec;
    /** @internal */ readonly inverseInertiaWorld: Float64Array<ArrayBuffer>;
    /** @internal */ readonly aabb: Float64Array<ArrayBuffer>;
    /** @internal */ sleepTime: number;
    /** @internal */ slot: number;
    /** @internal */ world: PhysicsWorld3D | undefined;
    /** @internal Stand-in bodies for the parts of a compound shape, kept at their world poses by refresh(). */
    readonly parts: RigidBody3D[];
    /** @internal Local placement of each part: position, then quaternion. */
    readonly partPoses: Float64Array[];
    /** @internal Half extents of the box around a compound, used to weigh it. */
    readonly compoundHalf: Vec;
    constructor(options: RigidBodyOptions3D);
    wake(): void;
    setPosition(x: number, y: number, z: number): this;
    setQuaternion(x: number, y: number, z: number, w: number): this;
    setLinearVelocity(x: number, y: number, z: number): this;
    setAngularVelocity(x: number, y: number, z: number): this;
    /** Accumulate a force through the center of mass; cleared after each step. */
    applyForce(x: number, y: number, z: number): void;
    applyTorque(x: number, y: number, z: number): void;
    /** Change velocity at once; give `point` in world space to add spin. */
    applyImpulse(x: number, y: number, z: number, point?: ArrayLike<number>): void;
    /** @internal Recompute the rotation matrix, world inertia and bounds from the pose. */
    refresh(): void;
}
/** The kind of a joint: a point, a hinge, fixed, a distance or a slider. */
export type JointType3D = 'point' | 'hinge' | 'fixed' | 'distance' | 'slider';
/** A joint to make: its kind, the two bodies and anchors, its axis and limits, its motor and spring. */
export interface JointOptions3D {
    readonly type: JointType3D;
    readonly bodyA: RigidBody3D;
    /** Second body; leave out to pin bodyA to a fixed place in the world. */
    readonly bodyB?: RigidBody3D;
    /**
     * World-space pivot when the joint is created. Defaults to bodyA's position.
     * For 'distance' this is the attachment on bodyA.
     */
    readonly anchor?: readonly [number, number, number];
    /** 'distance' only: world-space attachment on bodyB (or in the world). Defaults to bodyB's position. */
    readonly anchorB?: readonly [number, number, number];
    /**
     * 'hinge': world-space direction of the hinge pin. 'point': the direction
     * `coneLimit` is measured around. 'slider': the direction bodyA may travel. Defaults to +Y.
     */
    readonly axis?: readonly [number, number, number];
    /**
     * 'hinge': lowest and highest angle in radians, relative to the pose at creation; both within -PI..PI.
     * 'slider': lowest and highest travel of bodyA along the axis, relative to where it was created.
     */
    readonly limits?: readonly [number, number];
    /** 'hinge': turning speed in radians per second the motor drives toward. 'slider': travel speed along the axis. */
    readonly motorSpeed?: number;
    /** 'hinge' only: strongest torque the motor may use. Zero, the default, turns the motor off. */
    readonly maxMotorTorque?: number;
    /** 'slider' only: strongest force the motor may use. Zero, the default, turns the motor off. */
    readonly maxMotorForce?: number;
    /**
     * 'distance' only: make the link a spring. `stiffness` is how many times per second it
     * swings back and forth; `damping` is 0 for no loss and 1 for settling without overshoot.
     */
    readonly stiffness?: number;
    readonly damping?: number;
    /** 'point' only: largest angle in radians bodyB may swing away from `axis`. */
    readonly coneLimit?: number;
    /** 'distance' only: rest length; defaults to the distance between the anchors at creation. */
    readonly length?: number;
    /** 'distance' only: act like a rope that goes slack when shorter than its length. */
    readonly rope?: boolean;
    /** Let the two bodies collide with each other. Defaults to false. */
    readonly collideConnected?: boolean;
}
interface JointPoint {
    localA: Vec;
    localB: Vec;
    ra: Vec;
    rb: Vec;
    bias: Vec;
    inverse: Float64Array;
}
/** A constraint between two bodies, or between a body and the world. Create it with world.createJoint(). */
export class Joint3D {
    readonly type: JointType3D;
    readonly bodyA: RigidBody3D;
    readonly bodyB: RigidBody3D | undefined;
    readonly collideConnected: boolean;
    enabled: boolean;
    /** 'distance' joints: rest length, and whether it only limits stretching. */
    length: number;
    rope: boolean;
    /** 'hinge' joints: angle range in radians, or undefined for a free hinge. */
    limits: [number, number] | undefined;
    /** 'hinge' joints: target speed in radians per second, and the torque available to reach it (0 = off). 'slider' joints: travel speed. */
    motorSpeed: number;
    maxMotorTorque: number;
    /** 'slider' joints: the force available to reach `motorSpeed` (0 = off). */
    maxMotorForce: number;
    /** 'distance' joints: swings per second of the spring (0 = rigid), and how quickly it settles. */
    stiffness: number;
    damping: number;
    /** @internal */ readonly slide: Vec;
    /** @internal */ slideMass: number;
    /** 'point' joints: largest swing angle in radians, or undefined for none. */
    coneLimit: number | undefined;
    /** @internal */ readonly points: JointPoint[];
    /** @internal */ readonly axisA: Vec;
    /** @internal */ readonly axisB: Vec;
    /** @internal */ readonly sideA: Vec;
    /** @internal */ readonly sideB: Vec;
    /** @internal */ readonly row: Vec;
    /** @internal */ rowMass: number;
    /** @internal */ rowArm: number;
    /** @internal */ readonly rowDirection: Vec;
    /** @internal */ readonly rowA: Vec;
    /** @internal */ readonly rowB: Vec;
    /** @internal */ rowLow: number;
    /** @internal */ rowHigh: number;
    /** @internal */ limitImpulse: number;
    /** @internal */ limitImpulseHigh: number;
    /** @internal */ motorImpulse: number;
    /** @internal */ current: number;
    /** @internal */ accumulated: number;
    /** @internal */ world: PhysicsWorld3D | undefined;
    constructor(options: JointOptions3D);
    /**
     * 'hinge' joints: how far bodyA has turned about the pin since creation,
     * relative to bodyB or the world, in radians. 'point' joints: how far
     * the two bodies have swung apart, measured between their copies of the axis.
     */
    /** 'slider' joints: how far bodyA has travelled along the axis since creation, relative to bodyB or the world. */
    get translation(): number;
    get angle(): number;
}
/** A 3D physics world: add bodies and joints, step it, and cast rays and shapes through it. */
export class PhysicsWorld3D {
    #private;
    readonly gravity: Vec;
    fixedStep: number;
    maxSubSteps: number;
    iterations: number;
    solverSteps: number;
    allowSleep: boolean;
    /** Called when two bodies start or stop touching. Triggers report here too. */
    onContactBegin: ((a: RigidBody3D, b: RigidBody3D) => void) | undefined;
    onContactEnd: ((a: RigidBody3D, b: RigidBody3D) => void) | undefined;
    /**
     * Called after every step for each pair of solid bodies that pressed on each other, with
     * where, in which direction and how hard: enough to pick a sound, deal damage or squash a shape.
     */
    onContact: ((contact: PhysicsContact3D) => void) | undefined;
    constructor(options?: PhysicsWorldOptions3D);
    get bodies(): readonly RigidBody3D[];
    /** @internal A static body was repositioned: its place among the others is worked out again. */
    staticMoved(body: RigidBody3D): void;
    /** Visit every body whose bounds meet a box: planes, bodies that can move, then static ones. */
    private near;
    /** Contact points solved in the last step. */
    get contactCount(): number;
    addBody(body: RigidBody3D): RigidBody3D;
    /** Create a body from options and add it. */
    createBody(options: RigidBodyOptions3D): RigidBody3D;
    get joints(): readonly Joint3D[];
    /** Connect two bodies, or pin one to the world. Anchors are given in world space as the bodies stand now. */
    createJoint(options: JointOptions3D): Joint3D;
    removeJoint(joint: Joint3D): void;
    private prepareJoints;
    /**
     * Set up the rotational equation of a joint. Turning impulses are applied
     * as a push at the point where the more mobile body would pivot freely
     * about the joint (its center of percussion), which leaves the pivot
     * itself undisturbed and so settles in few iterations even for a small
     * weight on a long arm.
     */
    private prepareRow;
    private solveJoint;
    removeBody(body: RigidBody3D): void;
    /**
     * Advance by `deltaSeconds` in fixed steps, carrying the remainder to the
     * next call. Returns the number of steps taken.
     */
    step(deltaSeconds: number): number;
    private syncNodes;
    private fixedUpdate;
    /**
     * Share of this step's travel a fast body may make before its shape meets
     * a surface it is not already resting on. It stops just touching, so the
     * next step finds the contact and answers it with the body's full speed.
     */
    private sweep;
    /**
     * Walk `probe` along a unit direction and return how far it gets before touching one of
     * the accepted bodies, or -1. The probe is left where it touched and the body it met in
     * #castBody. With `skipTouching`, whatever the probe already rests on is not counted.
     */
    private cast;
    private findContacts;
    private testPair;
    private pairKey;
    /**
     * Work out everything one solver direction needs, so the iterations that follow are plain
     * sums and products. Returns the effective mass along that direction.
     */
    private prepareContactRow;
    /** Velocity of b relative to a at the contact, along the direction stored at `at`. */
    private rowVelocity;
    private applyRow;
    private solve;
    /** Nearest solid body hit by a ray; triggers are skipped. `direction` need not be normalized. */
    raycast(origin: ArrayLike<number>, direction: ArrayLike<number>, maxDistance?: number, mask?: number): PhysicsRaycastHit3D | undefined;
    /** @internal Skip one body before selecting the nearest hit. */
    [raycastExcludingBody3D](origin: ArrayLike<number>, direction: ArrayLike<number>, maxDistance: number, mask: number, excluded?: RigidBody3D): PhysicsRaycastHit3D | undefined;
    /** Solid bodies whose shape touches a sphere; triggers are skipped. */
    overlapSphere(center: ArrayLike<number>, radius: number, mask?: number): RigidBody3D[];
    /**
     * Move a shape along a unit direction and report the first body it
     * touches: the distance travelled, the point of contact and the surface
     * normal facing the shape. The path is walked in steps no longer than the
     * shape's thinnest half and the touch refined between two steps, so
     * anything thinner than that step may be passed over. Triggers are ignored.
     */
    shapeCast(shape: ShapeDefinition3D, origin: ArrayLike<number>, direction: ArrayLike<number>, maxDistance: number, mask?: number, quaternion?: ArrayLike<number>): PhysicsShapeCastHit3D | undefined;
    /** @internal Contacts of a free-standing shape against the world, for the character controller. */
    probe(body: RigidBody3D, mask: number, visit: (nx: number, ny: number, nz: number, depth: number, other: RigidBody3D) => void): void;
}
/** A character controller to make: its radius and height, where it starts, the steepest slope it climbs, and what it collides with. */
export interface CharacterControllerOptions3D {
    readonly radius?: number;
    /** Total height including both caps. */
    readonly height?: number;
    readonly position?: readonly [number, number, number];
    /** Steepest walkable slope in radians. */
    readonly slopeLimit?: number;
    /** Gap kept from surfaces so the capsule never rests exactly in contact. */
    readonly skin?: number;
    readonly mask?: number;
    readonly node?: Object3D;
}
/**
 * Kinematic capsule that slides along the world instead of being simulated.
 * Call move() with the displacement you want; it resolves penetration and
 * reports whether the capsule stands on walkable ground.
 */
export class CharacterController3D {
    #private;
    readonly world: PhysicsWorld3D;
    readonly position: Vec;
    readonly radius: number;
    readonly height: number;
    slopeLimit: number;
    skin: number;
    mask: number;
    node: Object3D | undefined;
    /** True when the last move ended on a walkable surface. */
    isGrounded: boolean;
    /** Normal of the ground under the capsule after the last move. */
    readonly groundNormal: Vec;
    /** Body standing under the capsule, when grounded. */
    groundBody: RigidBody3D | undefined;
    /** True when the last move was stopped by something overhead. */
    hitCeiling: boolean;
    /** Called for every obstacle the capsule is pushed out of during a move; the normal points from the capsule into the obstacle. */
    onContact: ((body: RigidBody3D, nx: number, ny: number, nz: number, depth: number) => void) | undefined;
    constructor(world: PhysicsWorld3D, options?: CharacterControllerOptions3D);
    /** Move by a world-space displacement, sliding along anything in the way. */
    move(dx: number, dy: number, dz: number): void;
}
/** Makes a 3D physics world. */
export function createPhysicsWorld3D(options?: PhysicsWorldOptions3D): PhysicsWorld3D;
/** Makes a capsule that walks and slides along what it hits, for a character. */
export function createCharacterController3D(world: PhysicsWorld3D, options?: CharacterControllerOptions3D): CharacterController3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsHull3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
/** The most points a convex hull keeps and is made from. */
export const PHYSICS_HULL3D_LIMITS: Readonly<{
    readonly maxPoints: 64;
    readonly maxInputPoints: 1048576;
}>;
/** A convex hull as a physics shape. */
export class ConvexHullShape3D {
    /** Corner points, three floats each, around the body origin. */
    readonly points: Float32Array;
    /** Face planes as [nx, ny, nz, d] with unit outward normals; inside is n . p + d < 0. */
    readonly planes: Float32Array;
    /** Distance from the origin to the farthest corner. */
    readonly radius: number;
    /** Half extents of the axis-aligned box around the points. */
    readonly halfExtents: readonly [number, number, number];
    /** Edges as pairs of corner indices. */
    readonly edges: Uint8Array;
    /** Radius of the largest sphere around the origin that fits inside. */
    readonly innerRadius: number;
    /**
     * @param points Flat [x, y, z, ...] corner candidates. Interior points are
     * dropped; more than 64 corners are reduced to the 64 most extreme ones.
     * The points should surround the origin, which acts as the center of mass.
     */
    constructor(points: ArrayLike<number>);
    /**
     * Largest signed plane distance of a local point: negative inside, and the
     * penetration depth when negated. Writes that plane's normal.
     */
    signedDistance(x: number, y: number, z: number, normal: number[]): number;
    /** Distance along a local unit ray to the solid, or -1. Writes the entry face normal. */
    raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, limit: number, normal: number[]): number;
}
/** Build a convex hull shape from a geometry's vertices, or from a flat list of points. */
export function createConvexHullShape3D(source: Geometry3D | ArrayLike<number>): ConvexHullShape3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsMesh3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** The most triangles a mesh shape has, and how many a leaf of its tree holds. */
export const PHYSICS_MESH3D_LIMITS: Readonly<{
    readonly maxTriangles: 4194304;
    readonly leafTriangles: 4;
}>;
/** A triangle mesh as a physics shape, for bodies that do not move. */
/**
 * The arrays of a triangle mesh shape, its hierarchy included: what `exportBuffers` gives and `fromBuffers` takes. A
 * worker can build a shape, transfer these, and the main thread adopt them with no copy and no rebuild.
 */
export interface TriangleMeshBuffers3D {
    readonly positions: Float32Array;
    readonly indices: Uint32Array;
    readonly nodeBounds: Float32Array;
    readonly nodeLeft: Int32Array;
    readonly nodeStart: Int32Array;
    readonly nodeCount: Int32Array;
}
export class TriangleMeshShape3D {
    #private;
    /** Vertex positions, three floats each, in the shape's local space. */
    readonly positions: Float32Array;
    /** Vertex indices, three per triangle, reordered for the hierarchy. */
    readonly indices: Uint32Array;
    readonly triangleCount: number;
    /** Local bounds as [minX, minY, minZ, maxX, maxY, maxZ]. */
    readonly bounds: Float32Array<ArrayBuffer>;
    constructor(positions: ArrayLike<number>, indices?: ArrayLike<number>);
    /**
     * The shape's own arrays, its hierarchy included, not copies: for a worker to build a shape and transfer them to
     * another thread, where `fromBuffers` adopts them. Once they are transferred this shape is empty and must not be
     * used; changing them changes the shape.
     */
    exportBuffers(): TriangleMeshBuffers3D;
    /**
     * A shape made of the arrays `exportBuffers` gave, as they are: no copy, and no hierarchy built again, so a large
     * mesh can be prepared in a worker without holding the main thread. The arrays are checked first (types, finite
     * positions, indices in range, a well-formed hierarchy), and WORLD3D_INPUT_INVALID refuses them otherwise; the shape
     * owns them from then on.
     */
    static fromBuffers(buffers: TriangleMeshBuffers3D): TriangleMeshShape3D;
    /** Call `visit` with each triangle index whose bounds may touch the box. */
    query(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, visit: (triangle: number) => void): void;
    /** Unit normal of a triangle's front side. */
    triangleNormal(triangle: number, out: number[]): number[];
    /**
     * Closest point on a triangle to (x, y, z). Returns true when it lies in
     * the triangle's interior rather than on an edge or a corner.
     */
    closestPoint(triangle: number, x: number, y: number, z: number, out: number[]): boolean;
    /**
     * Distance along a unit ray to the nearest front-facing triangle within
     * `limit`, or -1. Writes that triangle's normal.
     */
    raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, limit: number, normal: number[]): number;
}
/**
 * Build a collision mesh from a geometry or the unskinned, non-instanced
 * triangle meshes under an object. Bake their base positions in world space.
 * Use the result as
 * `{type: 'mesh', mesh}` on a static body left at the origin.
 */
export function createMeshShape3D(source: Geometry3D | Object3D): TriangleMeshShape3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/atmosphere3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { type CustomPost3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/post3D.d.ts';
/** An atmosphere to make: its fog's color, density and height, and its light shafts. */
export interface AtmosphereOptions3D {
    /** Fog color, 0xRRGGBB. Default a pale blue-grey. */
    readonly fogColor?: number;
    /** Fog thickness per world unit at `fogHeight`; 0 turns fog off. Default 0.01. */
    readonly fogDensity?: number;
    /** World height at which the fog has its stated density. Default 0. */
    readonly fogHeight?: number;
    /** How quickly the fog thins with height, per world unit; 0 gives uniform fog. Default 0.08. */
    readonly fogFalloff?: number;
    /**
     * How much of the fog lies over the sky itself, from 0 (a clear sky, fog only on what stands before it) to 1 (the
     * sky fogged as if it were the far plane, which greys the horizon). Default 1, as before. Fixed when made.
     */
    readonly skyFog?: number;
    /** Brightness of the light shafts; 0 turns them off. Default 0.6. */
    readonly shaftIntensity?: number;
    /** How far the shafts reach across the screen, 0 to 1. Default 0.6. */
    readonly shaftLength?: number;
}
/**
 * Height fog and light shafts for `renderer.postProcess.custom`. Call
 * `update(camera, sunDirection)` every frame before rendering: the hook needs
 * to know where the camera and the sun are.
 */
export class Atmosphere3D {
    #private;
    readonly post: CustomPost3D;
    /** How much of the fog lies over the sky, as given when it was made. */
    readonly skyFog: number;
    constructor(options?: AtmosphereOptions3D);
    get fogDensity(): number;
    set fogDensity(value: number);
    get fogFalloff(): number;
    set fogFalloff(value: number);
    get fogHeight(): number;
    set fogHeight(value: number);
    get shaftIntensity(): number;
    set shaftIntensity(value: number);
    get shaftLength(): number;
    set shaftLength(value: number);
    /** Linear RGB fog color. */
    setFogColor(r: number, g: number, b: number): void;
    /**
     * Refresh the camera and sun data. `sunDirection` is the direction the
     * sunlight travels in, as a directional light's world direction; pass
     * undefined when there is no sun, which leaves only the fog.
     */
    update(camera: Camera3D, sunDirection?: ArrayLike<number>): void;
    private amount;
}
/** Makes height fog and light shafts for a scene. */
export function createAtmosphere3D(options?: AtmosphereOptions3D): Atmosphere3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/canvasFont3D.d.ts' {
import { Font3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Text3D.d.ts';
/** A canvas font to make: the page's font family, weight and style, how finely it is traced, and how much it is smoothed. */
export interface CanvasFontOptions3D {
    /** A CSS font family the page has loaded. Defaults to `sans-serif`. */
    readonly family?: string;
    /** A CSS font weight, such as `bold` or `700`. Defaults to `normal`. */
    readonly weight?: string | number;
    readonly style?: 'normal' | 'italic';
    /** Canvas pixels to one em when a character is traced, 16 to 512. Defaults to 128; more is finer and slower. */
    readonly resolution?: number;
    /** How far, in traced pixels, a smoothed outline may stray from the pixel edge. Defaults to 0.75. */
    readonly tolerance?: number;
}
/**
 * A `Font3D` whose glyphs are traced from the page's own fonts, for 3D text in any script the page can draw, such as
 * the Chinese of a road sign, without a font file. Each character is drawn and traced once, when first used. The
 * outlines are straight segments following the drawn edge, so curves are as smooth as `resolution` allows. Where the
 * page has neither `OffscreenCanvas` nor a document, it throws `WORLD3D_CONTEXT_UNAVAILABLE`.
 */
export function createCanvasFont3D(options?: CanvasFontOptions3D): Font3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Text3D.d.ts' {
import { Shape3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Curves3D.d.ts';
import type { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
/** The most characters, font bytes and glyph points 3D text has. */
export const TEXT3D_LIMITS: Readonly<{
    readonly maxCharacters: 4096;
    readonly maxFontBytes: 67108864;
    readonly maxGlyphPoints: 65536;
    readonly maxCompositeDepth: 8;
}>;
/**
 * One glyph in font units. `commands` is a flat list of pen commands:
 * 0 x y (start a contour), 1 x y (line), 2 cx cy x y (quadratic curve) and
 * 3 c1x c1y c2x c2y x y (cubic curve).
 */
export interface GlyphOutline3D {
    readonly advance: number;
    readonly commands: readonly number[];
}
/** A font for 3D text: its metrics, family, and its glyphs' outlines. */
export interface FontSource3D {
    readonly unitsPerEm: number;
    readonly ascender: number;
    readonly descender: number;
    /** Distance between baselines in font units. */
    readonly lineHeight: number;
    readonly familyName?: string;
    /** Outline for a Unicode code point, or undefined when the font lacks it. */
    readonly glyph: (codePoint: number) => GlyphOutline3D | undefined;
}
/** How 3D text is laid out: its size, curve detail, spacing, line height and alignment. */
export interface TextLayoutOptions3D {
    /** Height of the em square in world units. Defaults to 1. */
    readonly size?: number;
    /** Segments used for each curved piece of an outline. Defaults to 6. */
    readonly curveSegments?: number;
    /** Extra space after each character, in world units. */
    readonly letterSpacing?: number;
    /** Multiplier on the font's own line spacing. */
    readonly lineHeight?: number;
    /** How lines are placed against x = 0. Defaults to 'left'. */
    readonly align?: 'left' | 'center' | 'right';
}
/** 3D text to make: how deep it is extruded, and in how many steps. */
export interface TextGeometryOptions3D extends TextLayoutOptions3D {
    /** Thickness along +Z. Zero gives flat text. Defaults to a fifth of the size. */
    readonly depth?: number;
    /** Subdivisions along the depth. */
    readonly steps?: number;
}
/** A font that gives the outlines of text for 3D text geometry. */
export class Font3D {
    #private;
    readonly unitsPerEm: number;
    readonly ascender: number;
    readonly descender: number;
    readonly lineHeight: number;
    readonly familyName: string;
    constructor(source: FontSource3D);
    /** Outline of a code point; decoded once and kept. */
    glyph(codePoint: number): GlyphOutline3D | undefined;
    hasGlyph(character: string): boolean;
    /** Width of the widest line, in world units. */
    measureText(text: string, options?: TextLayoutOptions3D): number;
    /** Lines of placed glyphs: pen position of each glyph and the line's width, in world units. */
    private layout;
    /**
     * Outlines of a text as shapes in the XY plane: the first baseline lies
     * on y = 0 and further lines go down. Counters such as the inside of an
     * "o" become holes.
     */
    generateShapes(text: string, options?: TextLayoutOptions3D): Shape3D[];
    private glyphShapes;
}
/**
 * Read a font in the typeface JSON format (the `*.typeface.json` files used
 * with web 3D libraries). Accepts the parsed object or its text.
 */
export function parseTypefaceFont3D(input: string | Record<string, unknown>): Font3D;
/**
 * Read a TrueType font: a .ttf file, an OpenType file with TrueType (glyf)
 * outlines, or the first font of a .ttc collection. Glyphs are decoded on
 * demand, so large fonts cost only what the text uses. OpenType fonts with
 * PostScript (CFF) outlines are not supported.
 */
export function parseTrueTypeFont3D(input: ArrayBuffer | ArrayBufferView): Font3D;
/** Outlines of a text as flat shapes; see Font3D.generateShapes. */
export function createTextShapes3D(text: string, font: Font3D, options?: TextLayoutOptions3D): Shape3D[];
/**
 * Text as a mesh geometry in the XY plane, facing +Z, with the first
 * baseline on y = 0. With depth it has two material groups like any
 * extrusion: 0 for the faces, 1 for the sides. The text must contain at
 * least one visible character.
 */
export function createTextGeometry3D(text: string, font: Font3D, options?: TextGeometryOptions3D): Geometry3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Curves3D.d.ts' {
/** A point in 3D as x, y and z. */
export type Point3D = [number, number, number];
/** A point in 2D as x and y. */
export type Point2D = [number, number];
/** The most points and divisions a curve has. */
export const CURVE3D_LIMITS: Readonly<{
    readonly maxPoints: 65536;
    readonly maxDivisions: 16384;
}>;
/** Base for every curve: subclasses implement getPoint(t) for t in [0, 1]. */
export abstract class Curve3D {
    #private;
    /** Samples used to measure length and to map distance to parameter. */
    arcLengthDivisions: number;
    /** Position at parameter `t` in [0, 1]. The parameter need not advance at constant speed. */
    abstract getPoint(t: number, out?: Point3D): Point3D;
    /** Call after changing the curve's control points. */
    invalidate(): void;
    /** Cumulative chord lengths at each arc-length division. */
    getLengths(): Float64Array;
    getLength(): number;
    /** Parameter t that lies the fraction `u` of the way along the curve by distance. */
    parameterAt(u: number): number;
    /** Position the fraction `u` of the way along the curve, at constant speed. */
    getPointAt(u: number, out?: Point3D): Point3D;
    /** Unit tangent at parameter `t`, by central difference. */
    getTangent(t: number, out?: Point3D): Point3D;
    getTangentAt(u: number, out?: Point3D): Point3D;
    /** `divisions + 1` points at equal parameter steps. */
    getPoints(divisions?: number): Point3D[];
    /** `divisions + 1` points at equal distances. */
    getSpacedPoints(divisions?: number): Point3D[];
    /**
     * Tangent, normal and binormal at `segments + 1` stations, transported
     * along the curve without twisting. A closed curve's last frame is rotated
     * to meet its first.
     */
    computeFrames(segments: number, closed?: boolean): {
        tangents: Point3D[];
        normals: Point3D[];
        binormals: Point3D[];
    };
}
/** A straight line between two points, as a curve. */
export class LineCurve3D extends Curve3D {
    readonly start: Point3D;
    readonly end: Point3D;
    constructor(start: ArrayLike<number>, end: ArrayLike<number>);
    getPoint(t: number, out?: Point3D): Point3D;
}
/** A quadratic Bézier curve through three control points. */
export class QuadraticBezierCurve3D extends Curve3D {
    readonly p0: Point3D;
    readonly p1: Point3D;
    readonly p2: Point3D;
    constructor(p0: ArrayLike<number>, p1: ArrayLike<number>, p2: ArrayLike<number>);
    getPoint(t: number, out?: Point3D): Point3D;
}
/** A cubic Bézier curve through four control points. */
export class CubicBezierCurve3D extends Curve3D {
    readonly p0: Point3D;
    readonly p1: Point3D;
    readonly p2: Point3D;
    readonly p3: Point3D;
    constructor(p0: ArrayLike<number>, p1: ArrayLike<number>, p2: ArrayLike<number>, p3: ArrayLike<number>);
    getPoint(t: number, out?: Point3D): Point3D;
}
/** How a Catmull-Rom curve is parameterized between its points. */
export type CatmullRomKind3D = 'centripetal' | 'chordal' | 'uniform';
/** Smooth curve through every control point. Centripetal spacing avoids loops and cusps. */
export class CatmullRomCurve3D extends Curve3D {
    readonly points: Point3D[];
    closed: boolean;
    kind: CatmullRomKind3D;
    constructor(points: readonly ArrayLike<number>[], options?: {
        readonly closed?: boolean;
        readonly kind?: CatmullRomKind3D;
    });
    getPoint(t: number, out?: Point3D): Point3D;
}
/** Several curves joined end to end and traversed as one, by length. */
export class CurvePath3D extends Curve3D {
    readonly curves: Curve3D[];
    add(curve: Curve3D): this;
    getPoint(t: number, out?: Point3D): Point3D;
}
/** A 2D outline built with pen commands; used as a contour or a hole. */
export class Path2D3D {
    /** Flattened vertices in drawing order. */
    readonly points: Point2D[];
    /** Segments used for each curved command. */
    curveSegments: number;
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    private last;
    quadraticCurveTo(cx: number, cy: number, x: number, y: number): this;
    bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): this;
    /** Circular arc around (cx, cy); angles in radians, counter-clockwise unless `clockwise`. */
    arc(cx: number, cy: number, radius: number, startAngle: number, endAngle: number, clockwise?: boolean): this;
    /** Outline without a repeated closing vertex. */
    contour(): Point2D[];
}
/** A filled outline with optional holes. */
export class Shape3D extends Path2D3D {
    readonly holes: Path2D3D[];
    constructor(points?: readonly (readonly [number, number])[]);
}
/** The signed area of a 2D polygon: positive when its points run counterclockwise. */
export function signedArea2D(points: readonly Point2D[]): number;
/**
 * Triangulate an outline with holes by ear clipping. Returns the merged
 * vertex list (outer contour counter-clockwise, then each hole) and triangle
 * indices into it.
 */
export function triangulateShape3D(contour: readonly Point2D[], holes?: readonly (readonly Point2D[])[]): {
    vertices: Point2D[];
    indices: number[];
};
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/app3D.d.ts' {
import type { Engine } from '__egret_types_egret3d__/packages/engine/dist/index.d.ts';
import type { Scope } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { Disposable } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import type { Scene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import type { AnimationMixer3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
import type { Renderer3D, ToneMapping3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/frame3D.d.ts';
import { World3DView } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/World3DView.d.ts';
import type { World3DViewTiming } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/World3DView.d.ts';
import type { World3DLoopTiming } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/host3D.d.ts';
import type { OrbitControls3D } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/OrbitControls3D.d.ts';
/** Which GPU interface a 3D app draws with. */
export type World3DBackend = 'webgl2' | 'webgpu';
/** How much a 3D app draws: low, medium or high quality. */
export type World3DQuality = 'low' | 'medium' | 'high';
/** What one picture quality turns on. */
export interface World3DQualityPreset {
    /** Largest device pixel ratio drawn at. */
    readonly pixelRatio: number;
    /** Multisampling of the canvas; fixed when the renderer is made. */
    readonly antialias: boolean;
    readonly shadows: boolean;
    /** Edge of the shadow atlas in texels; fixed when the renderer is made. */
    readonly shadowAtlasSize: number;
    /** The post-processing chain, and which of its parts run. */
    readonly post: boolean;
    readonly bloom: boolean;
    readonly ssao: boolean;
    readonly fxaa: boolean;
}
/** The three qualities. A phone gets `low`, a desktop `high`; `medium` sits between for weaker computers. */
export const WORLD3D_QUALITY_PRESETS: Readonly<Record<World3DQuality, World3DQualityPreset>>;
/** What `pickWorld3DQuality` reads about the device. Every field is optional; missing ones are read from the page. */
export interface World3DDeviceHints {
    /** The page address's query, as `location.search` or its parsed form. `quality=low|medium|high` wins. */
    readonly query?: string | URLSearchParams;
    /** A quality the player chose before, as kept in a save. Wins over the device, not over the address. */
    readonly stored?: string | null;
    /** True when the main pointer is a finger. */
    readonly coarsePointer?: boolean;
    /** The shorter side of the window, in CSS pixels. */
    readonly shortSide?: number;
    /** `navigator.deviceMemory`, in gigabytes, where the browser reports it. */
    readonly deviceMemory?: number;
    /** True when the page is drawn by software, without a graphics card. Not read from the page: see `isSoftwareRendered3D`. */
    readonly softwareRenderer?: boolean;
}
/**
 * The picture quality for this device: the address's `quality`, then a stored choice, then `low` for software
 * rendering, a finger or a window shorter than 600 pixels, `medium` for 4 GB of memory or less, and `high` otherwise.
 */
export function pickWorld3DQuality(hints?: World3DDeviceHints): World3DQuality;
/**
 * Whether WebGL here is drawn by software (SwiftShader, llvmpipe and the like), as in a headless browser, a virtual
 * machine or a page whose graphics card is blocked. It asks a throwaway context for its renderer's name.
 */
export function isSoftwareRendered3D(document?: Document): boolean;
/** The backend asked for by the address (`backend=webgpu`), or `fallback`. */
export function pickWorld3DBackend(query?: string | URLSearchParams, fallback?: World3DBackend): World3DBackend;
/** How dynamic resolution moves: its least and greatest scale, its step, and the frame rates and times that move it. */
export interface DynamicResolutionOptions3D {
    /** Smallest share of the quality's pixel ratio drawn at. Defaults to 0.6. */
    readonly min?: number;
    /** Largest share. Defaults to 1. */
    readonly max?: number;
    /** How much one change moves the share. Defaults to 0.15. */
    readonly step?: number;
    /** Below this smoothed frame rate the share goes down. Defaults to 45. */
    readonly lowFps?: number;
    /** Above this smoothed frame rate the share goes up. Defaults to 57. */
    readonly highFps?: number;
    /** Seconds the rate must stay low before going down. Defaults to 1.5. */
    readonly downAfter?: number;
    /** Seconds the rate must stay high before going up. Defaults to 6. */
    readonly upAfter?: number;
}
/** A drawing resolution that follows the frame rate: down quickly when frames are slow, up slowly when they are not. */
export interface DynamicResolution3D {
    /** The share of the pixel ratio to draw at now. */
    readonly scale: number;
    /** The smoothed frame rate. */
    readonly fps: number;
    /** Takes one frame's seconds and returns the share to draw at. */
    update(deltaSeconds: number): number;
    /** Back to the largest share, as after a change of scene. */
    reset(): void;
}
/** Makes a resolution scale that drops when frames are slow and rises when they are fast. */
export function createDynamicResolution3D(options?: DynamicResolutionOptions3D): DynamicResolution3D;
/** A 3D app to make: its backend and quality, dynamic resolution, tone mapping and failure callbacks. */
export interface World3DAppOptions {
    /** `webgl2` or `webgpu`. Defaults to what the address asks (`backend=`), else WebGL2. */
    readonly backend?: World3DBackend;
    /** A fixed quality, or `auto` (the default) for `pickWorld3DQuality`. */
    readonly quality?: World3DQuality | 'auto';
    /** A quality the player chose before; used by `auto` after the address. */
    readonly storedQuality?: string | null;
    /** The address's query; `location.search` by default. */
    readonly query?: string | URLSearchParams;
    /** Let the drawing resolution follow the frame rate. On by default; pass options or `false`. */
    readonly dynamicResolution?: boolean | DynamicResolutionOptions3D;
    /**
     * WebGL2 canvas resize policy. Auto (default) requests stable presentation on mobile
     * Apple WebKit; direct retains canvas backing resize, and stable can be chosen explicitly.
     * The adaptive scene resolution still changes in stable mode. WebGPU is unaffected.
     */
    readonly presentationResize?: 'auto' | 'direct' | 'stable';
    readonly toneMapping?: ToneMapping3D;
    readonly exposure?: number;
    readonly powerPreference?: 'default' | 'low-power' | 'high-performance';
    /** Told of failures while updating or drawing and of a stopped loop. Without it they are thrown. */
    readonly onError?: (cause: unknown) => void;
    /** Told once when the graphics device is lost. */
    readonly onDeviceLost?: (message: string) => void;
    /** Opt-in time-origin observations for the app's 3D animation-frame loop. */
    readonly onLoopTiming?: (sample: World3DLoopTiming) => void;
}
/** What a 3D app shows: its update, mixers and controls. */
export interface World3DShowOptions {
    /** Called every frame before animation and drawing. */
    readonly onUpdate?: (deltaSeconds: number, elapsedSeconds: number) => void;
    readonly onFrameTiming?: (sample: World3DViewTiming) => void;
    readonly mixers?: readonly AnimationMixer3D[];
    readonly controls?: OrbitControls3D;
}
/** A 3D app: its Engine, renderer and view, its quality and resolution, and calls that show a scene and start and stop it. */
export interface World3DApp extends Disposable {
    readonly engine: Engine;
    /** The Engine scope the app's view and renderer belong to. */
    readonly scope: Scope;
    readonly renderer: Renderer3D;
    /** The backend in use. A WebGPU request falls back to WebGL2 when the browser has no adapter. */
    readonly backend: World3DBackend;
    /** True when WebGPU was asked for and WebGL2 is drawing instead. */
    readonly fellBack: boolean;
    readonly quality: World3DQuality;
    /** The share of the quality's pixel ratio drawn at, 1 without dynamic resolution. */
    readonly resolutionScale: number;
    /** The view showing now, if any. */
    readonly view: World3DView | undefined;
    /** Applies another quality's shadows, post-processing and pixel ratio. Antialiasing and the atlas size stay. */
    setQuality(quality: World3DQuality): void;
    /** Shows a scene through a camera, replacing what was shown. The loop starts if it is not running. */
    show(scene: Scene3D, camera: Camera3D, options?: World3DShowOptions): World3DView;
    /** Starts or stops the frame loop. */
    start(): void;
    stop(): void;
}
/**
 * Starts a World3D game on `canvas`: an Engine, a renderer for the chosen backend and quality, and a frame loop.
 * Call `show(scene, camera)` to draw. `dispose()` ends the loop, the view, the renderer and the Engine.
 */
export function createWorld3DApp(canvas: HTMLCanvasElement | OffscreenCanvas, options?: World3DAppOptions): Promise<World3DApp>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/markers3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { DisplayObject, DisplayObjectContainer } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { World3DOverlay } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/overlay3D.d.ts';
import type { BrowserGame } from '__egret_types_egret3d__/packages/engine/dist/web/game.d.ts';
import type { UiSemantics } from '__egret_types_egret3d__/packages/engine/dist/semantics.d.ts';
import type { ViewportPoint3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/GeometryBuilder3D.d.ts';
/** A screen marker to add: what it points at, its offset, whether it sticks to the screen's edge, and how far it shows. */
export interface ScreenMarkerOptions3D {
    /** What the element follows: a node's world position, or a fixed world point. */
    readonly target: Object3D | readonly [number, number, number];
    /** Added to the target's position in world units, as for a label above a head. */
    readonly offset?: readonly [number, number, number];
    /** Keep the element at the edge of the screen when its target is off it, `margin` pixels in. */
    readonly clampToEdge?: boolean;
    readonly margin?: number;
    /** Hide the element beyond this distance from the camera. */
    readonly maxDistance?: number;
}
/** A marker over the screen that follows a point of the scene: its element and where it is. */
export interface ScreenMarker3D {
    readonly element: HTMLElement;
    /** Where the element was placed last; `onEdge` when it was clamped. */
    readonly point: Readonly<ViewportPoint3D>;
    readonly onEdge: boolean;
    /** The direction from the screen's centre to the target, in radians, for an arrow on a clamped marker. */
    readonly angle: number;
    /** Replaces what the marker follows. */
    retarget(target: Object3D | readonly [number, number, number]): void;
    /** Takes the marker off; the element is removed from its container when the layer added it. */
    dispose(): void;
}
/** Screen markers to make: the container they go in, and the camera they follow. */
export interface ScreenMarkersOptions3D {
    /** The element markers are placed in; it should cover the canvas and have `position: relative` or similar. */
    readonly container: HTMLElement;
    readonly camera: Camera3D;
}
/** Elements over the screen that follow points of the scene: add them, and update them each frame. */
export interface ScreenMarkers3D {
    readonly markers: readonly ScreenMarker3D[];
    /** The camera markers are projected through; may be replaced. */
    camera: Camera3D;
    /** Follows a target with `element`, which is appended to the container when it has no parent. */
    add(element: HTMLElement, options: ScreenMarkerOptions3D): ScreenMarker3D;
    /** Places every marker; call once a frame after the camera moved, before or after drawing. */
    update(): void;
    /** Takes every marker off. */
    dispose(): void;
}
/**
 * A layer of page elements that follow scene points. Each element is moved with a CSS transform, so give it
 * `position: absolute; left: 0; top: 0` and centre it with a negative margin or a translate of its own child.
 * A marker gets `data-on-edge` while clamped and `hidden` while its target is behind the camera without clamping.
 */
export function createScreenMarkers3D(options: ScreenMarkersOptions3D): ScreenMarkers3D;
/** CSS-pixel margins for independent edges. Omitted edges have no extra inset. */
export interface ScreenMarkerInsets3D {
    readonly left?: number;
    readonly top?: number;
    readonly right?: number;
    readonly bottom?: number;
}
/** Options for a native display marker; its visible footprint is kept within the selected part of the overlay. */
/** Native targets also accept the World3D library's float-vector storage without a per-frame tuple allocation. */
export type NativeScreenMarkerTarget3D = Object3D | readonly [number, number, number] | Float32Array | Float64Array;
/** A world-space offset, including the native float-vector storage. */
export type NativeScreenMarkerOffset3D = readonly [number, number, number] | Float32Array | Float64Array;
export interface OverlayScreenMarkerOptions3D extends Omit<ScreenMarkerOptions3D, 'margin' | 'target' | 'offset'> {
    readonly target: NativeScreenMarkerTarget3D;
    readonly offset?: NativeScreenMarkerOffset3D;
    /** Default 'safe'. 'screen' uses the visible intersection of the scene and the overlay. */
    readonly area?: 'safe' | 'screen';
    /** CSS pixels, either one value for all four edges or independent sides. Defaults to zero. */
    readonly margin?: number | ScreenMarkerInsets3D;
    /** Where the target attaches to the measured display bounds, from 0 to 1. Defaults to the centre. */
    readonly anchor?: {
        readonly x: number;
        readonly y: number;
    };
    /** Minimum reserved footprint, in overlay stage units, around the same anchor. Actual artwork may be larger. */
    readonly extent?: {
        readonly width: number;
        readonly height: number;
    };
    /** Opt in to native pointer activation. Without it the marker and all its artwork are pointer-transparent. */
    readonly interaction?: NativeScreenMarkerInteraction3D;
}
/** One native action, independent of the caller's borrowed artwork. */
export interface NativeScreenMarkerInteraction3D {
    /** Unique semantic and keyboard id within their supplied host; use a stable pool-slot id when retargeting. */
    readonly id: string;
    /** A nonblank name (or a function reading the current entity's name). */
    readonly name: string | (() => string);
    readonly onActivate: () => void;
    /** Minimum hit width and height in CSS pixels (defaults to 44 in both axes); may exceed the drawing. */
    readonly minHitSize?: number | {
        readonly width: number;
        readonly height: number;
    };
    /** On hosts without a native KeyboardInput, delegate a semantic focus request to an existing managed UI control. */
    readonly onFocus?: () => void;
}
/** Projection in native stage coordinates, including the world distance from the camera. */
export interface NativeProjectedPoint3D extends ViewportPoint3D {
    distance: number;
}
/** One live geometry/camera snapshot. Read/project synchronously before moving the camera again. */
export interface NativeScreenMarkerFrame3D {
    readonly screen: Readonly<NativeScreenMarkerRect3D>;
    readonly safe: Readonly<NativeScreenMarkerRect3D>;
    /** Stage units per CSS pixel on each axis, including non-uniform stretch. */
    readonly unitsPerCssPixel: {
        readonly x: number;
        readonly y: number;
    };
    project(target: NativeScreenMarkerTarget3D, offset?: NativeScreenMarkerOffset3D, out?: NativeProjectedPoint3D): NativeProjectedPoint3D;
}
/** A frame-local candidate: the default placement can be hidden, moved within its reserved area, or raised. */
export interface NativeScreenMarkerCandidate3D {
    readonly marker: OverlayScreenMarker3D;
    readonly rawPoint: Readonly<NativeProjectedPoint3D>;
    /** Reserved stage rectangle at the current anchor (includes the minimum hit footprint). */
    readonly rect: Readonly<NativeScreenMarkerRect3D>;
    /** Set a new stage anchor. Returns false, without moving it, if not a feasible placement within the selected area. */
    place(x: number, y: number): boolean;
    hide(): void;
    /** Draw and receive pointer hits above other markers of this layer, without raising the layer above unrelated UI. */
    toFront(): void;
}
/** Frame-local placement policy for application-specific priorities, HUD exclusion and overlap. */
export type NativeScreenMarkerResolver3D = (candidates: readonly NativeScreenMarkerCandidate3D[], frame: NativeScreenMarkerFrame3D) => void;
/** A borrowed native display marker; the layer owns its holder, not its artwork. */
export interface OverlayScreenMarker3D {
    readonly display: DisplayObject;
    /** Stage coordinates of the anchor (clamped when applicable); the original 3D visibility/depth fields are retained. */
    readonly point: Readonly<ViewportPoint3D>;
    readonly visible: boolean;
    readonly onEdge: boolean;
    /** Direction in the scene canvas, in radians, independent of the overlay's fit. */
    readonly angle: number;
    retarget(target: NativeScreenMarkerTarget3D): void;
    /** Hide/re-enable a pooled marker without removing its display. Re-enabling places it on the next update. */
    setVisible(visible: boolean): void;
    /** Enable or disable an opted-in action without hiding the artwork. Cancels unfinished activation. */
    setInteractive(enabled: boolean): void;
    /** Detach the borrowed display without disposing it. */
    dispose(): void;
}
/** The native stage and the actual 3D canvas whose scene the camera projects. */
export interface OverlayScreenMarkersOptions3D {
    readonly overlay: World3DOverlay;
    readonly sceneCanvas: HTMLCanvasElement;
    readonly camera: Camera3D;
    /** The same semantic tree used by the rest of the interface, if interactive markers have names. */
    readonly semantics?: UiSemantics;
    /** Existing unscaled/unrotated native layer, for correct foreground HUD ordering. */
    readonly parent?: DisplayObjectContainer;
}
/** Native 2D host, including play3dAttached's play.browser and play.canvas, without constructing a second overlay. */
export interface NativeScreenMarkersOptions3D {
    readonly game: BrowserGame;
    readonly canvas: HTMLCanvasElement;
    readonly sceneCanvas: HTMLCanvasElement;
    readonly camera: Camera3D;
    readonly semantics?: UiSemantics;
    /** Place under an existing layer (e.g. Play.ui). It must be attached to the host stage and have a translation-only world transform. */
    readonly parent?: DisplayObjectContainer;
}
/** A layer of native display objects over the 3D picture; pointer-transparent unless a marker opts in. */
export interface OverlayScreenMarkers3D {
    readonly markers: readonly OverlayScreenMarker3D[];
    camera: Camera3D;
    /** The display must be live and unparented; its own transform and visibility remain caller-owned. */
    add(display: DisplayObject, options: OverlayScreenMarkerOptions3D): OverlayScreenMarker3D;
    /** Capture geometry and project even logical targets which have no display yet, useful before admitting a finite visual pool. */
    projectFrame(): NativeScreenMarkerFrame3D | undefined;
    /** The native marker actually hit at this stage point, or undefined when background/foreground UI receives the hit. */
    hitTest(stageX: number, stageY: number): OverlayScreenMarker3D | undefined;
    /** Place active markers and optionally resolve overlapping/reserved placements using this same frame's geometry.
     * Opt-in deferred placement commits only the final plan after a synchronous resolver returns. */
    update(resolve?: NativeScreenMarkerResolver3D, options?: {
        readonly deferredPlacement?: boolean;
    }): void;
    /** Retire the layer and detach its displays; closing the overlay does this as well. */
    dispose(): void;
}
/** Rectangle in native stage units. */
export interface NativeScreenMarkerRect3D {
    x: number;
    y: number;
    width: number;
    height: number;
}
/** The original overlay entry uses exactly the same native host and placement implementation. */
export function createOverlayScreenMarkers3D(options: OverlayScreenMarkersOptions3D): OverlayScreenMarkers3D;
/**
 * A native marker layer on the existing BrowserGame stage (overlay or attached Play). All coordinates are native
 * stage units, not Play design units. No new clock, surface or input router is created.
 */
export function createNativeScreenMarkers3D(options: NativeScreenMarkersOptions3D): OverlayScreenMarkers3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/overlay3D.d.ts' {
import type { BrowserGame, BrowserGameBackend, BrowserGameFrameTiming, BrowserGameRenderMode, BrowserGameStartupTiming } from '__egret_types_egret3d__/packages/engine/dist/web/game.d.ts';
import type { SharedWebGL2PageBatching } from '__egret_types_egret3d__/packages/engine/dist/web/webgl2.d.ts';
import type { ScreenFit, ScreenInsets, ScreenSize, ScreenUiScale } from '__egret_types_egret3d__/packages/engine/dist/web/screen.d.ts';
/** A 2D overlay to make over a 3D view: its size, backend, pixel ratio, update, and whether it lets input through. */
export interface World3DOverlayOptions {
    /** The stage size, in the interface's own units. */
    readonly width: number;
    readonly height: number;
    /** The 2D backend; WebGL2 by default, so the 3D renderer keeps WebGPU for itself where it uses it. */
    readonly backend?: 'auto' | BrowserGameBackend;
    /** Canvas pixels per unit of the canvas width; the device's ratio, at most 2, by default. */
    readonly pixelRatio?: number;
    /** Retain static UI frames in on-demand mode while clocks, input and updates keep running. Continuous by default. */
    readonly renderMode?: BrowserGameRenderMode;
    /** Native hover/wheel input on interactive 2D content. Disabled by default. */
    readonly hover?: boolean;
    /** Observe 2D CPU timings, RAF timestamps and admission outcomes without changing the loop. */
    readonly onFrameTiming?: (sample: BrowserGameFrameTiming) => void;
    /** Opt in to the existing bounded 2D WebGL2 Host phase timings. */
    readonly measureSharedFrames?: boolean;
    /** Effects are enabled by default. Set false only when the overlay uses no masks, filters or effects. */
    readonly effects?: boolean;
    /** WebGL2 single-page batching skips the multi-page shader instead of deferring it to the first interaction. */
    readonly webgl2PageBatching?: SharedWebGL2PageBatching;
    /** WebGL2 hardware sampling uses GPU SRGB8_ALPHA8 page textures and TMU filtering instead of software sRGB decode. */
    readonly webgl2Sampling?: 'exact' | 'hardware';
    /** One step of the interface, called before each 2D frame. */
    readonly update?: (deltaSeconds: number) => void;
    readonly onError?: (error: unknown) => void;
    /** How translucent interface draws mix: `linear` light unless given, or the stored `srgb` codes, as a 2D canvas does. */
    readonly blendSpace?: 'linear' | 'srgb';
    /** Send presses on empty parts of the interface to the 3D canvas. On by default. */
    readonly passThrough?: boolean;
    /**
     * How the stage of `width` × `height` is laid over the 3D canvas when their shapes differ, as a phone turns:
     * `stretch` (the default) fills the canvas and squashes the interface; `contain` keeps its shape, as large as fits,
     * centred, with the scene showing at the sides; `cover` keeps its shape and fills the canvas, its edges cut off by the
     * canvas's parent. With these three the stage stays `width` × `height`.
     *
     * `expand` keeps the scale at which `width` × `height` fits whole and grows the stage to fill the 3D canvas, so an
     * interface placed from `game.screen` and `game.safe` reaches every edge on any shape, clear of a notch. The fixed
     * modes of Egret 5 (`fixedWidth`, `fixedHeight`, `fixedNarrow`, `fixedWide`) fill it too. With these five the stage
     * follows the canvas, `game.screen` says how, and `game.onScreenChange` tells of each change, as for
     * `createBrowserGame`. Read `overlay.box` for where it is.
     */
    readonly fit?: 'stretch' | 'contain' | 'cover' | Exclude<ScreenFit, 'contain'>;
    /** The stage while the 3D canvas is taller than wide, with a fit that fills it. `width` × `height` otherwise. */
    readonly portrait?: ScreenSize;
    /**
     * What covers the edges of the 3D canvas, in CSS pixels, for `game.safe`, with a fit that fills it. The page's own
     * `safe-area-inset` values unless given, as for `createBrowserGame`.
     */
    readonly insets?: ScreenInsets;
    /** Bounds the filling overlay's scale independently of the scene, in CSS px per stage unit. */
    readonly uiScale?: ScreenUiScale;
}
export interface World3DOverlayStartupTiming {
    readonly placementMs: number;
    readonly readyMs: number;
    readonly game: BrowserGameStartupTiming;
}
/** A 2D game drawn on a canvas over a 3D view. */
export interface World3DOverlay {
    /** The 2D game on the overlay: its stage, scope, pointer, keyboard, loop and textures. */
    readonly game: BrowserGame;
    readonly canvas: HTMLCanvasElement;
    /** Separate overlay placement/ready times and the 2D game's own preparation/submission durations. */
    getStartupTiming(): World3DOverlayStartupTiming;
    /** Where the stage is now, in CSS pixels from the 3D canvas's top left corner, and its scale: CSS pixels per unit. */
    readonly box: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
        readonly scale: number;
    };
    /** Ends the 2D game and takes the overlay canvas away. The 3D canvas is left as it was. */
    dispose(): Promise<void>;
}
/**
 * Lays a transparent 2D stage over `canvas` (the 3D canvas, which must sit in a positioned parent) and starts it.
 * Give interface nodes hit areas as usual; presses elsewhere fall through to the 3D canvas.
 */
export function createWorld3DOverlay(canvas: HTMLCanvasElement, options: World3DOverlayOptions): Promise<World3DOverlay>;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/GeometryBuilder3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import type { ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
/** One geometry added to a builder: where, turned and scaled how, and its color. */
export interface GeometryPart3D {
    /** Where the part goes; [0, 0, 0] by default. */
    readonly position?: readonly [number, number, number];
    /** Euler angles in radians, applied X then Y then Z, as `quatFromEuler`. Ignored when `quaternion` is given. */
    readonly rotation?: readonly [number, number, number];
    readonly quaternion?: readonly [number, number, number, number];
    /** One number for all three axes, or one per axis. */
    readonly scale?: number | readonly [number, number, number];
    /** A 4 x 4 column-major matrix that places the part, instead of position, rotation and scale. */
    readonly matrix?: ArrayLike<number>;
    /** A hex colour as seen on screen, or linear RGB; white by default. */
    readonly color?: ColorInput3D;
    /** Multiplies each vertex colour already in the part, as for shading baked into it. */
    readonly keepColors?: boolean;
}
/** Joins many geometries, each placed, into one. */
export interface GeometryBuilder3D {
    /** Parts added so far. */
    readonly parts: number;
    /** Vertices added so far. */
    readonly vertexCount: number;
    /** Adds a placed, coloured copy of `geometry`; the geometry itself is not changed. */
    add(geometry: Geometry3D, part?: GeometryPart3D): this;
    /** One geometry with position, normal, uv (when every part has one) and colour; the builder is emptied. */
    build(): Geometry3D;
}
/** A builder that merges placed, coloured parts into one geometry. */
export function createGeometryBuilder3D(): GeometryBuilder3D;
/** A hex colour as seen on screen in the linear RGB the renderer lights, for vertex colours written by hand. */
export function linearColor3D(hex: number): [number, number, number];
/** Where a world point falls in a viewport, for labels, markers and pointers drawn over the picture. */
export interface ViewportPoint3D {
    /** Pixels from the viewport's left and top edges. */
    x: number;
    y: number;
    /** Normalized depth, -1 at the near plane and 1 at the far plane. */
    depth: number;
    /** False when the point is behind the camera; x and y then point the way it lies, mirrored back. */
    inFront: boolean;
    /** True when the point is in front of the camera and inside the viewport. */
    onScreen: boolean;
}
/**
 * Projects a world point into a viewport of `width` by `height` pixels through `camera`. Call
 * `camera.updateViewMatrices()` first, or use it after the frame was drawn.
 */
export function projectToViewport3D(camera: {
    readonly viewProjectionMatrix: ArrayLike<number>;
}, point: ArrayLike<number>, width: number, height: number, out?: ViewportPoint3D): ViewportPoint3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/stats3D.d.ts' {
import type { Renderer3DInfo } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/frame3D.d.ts';
/** 3D stats to make: the container they show in, how they smooth, and how often they refresh. */
export interface World3DStatsOptions {
    /** Where the readout is shown; nothing is shown without it. */
    readonly container?: HTMLElement;
    /** Share of each new sample in the running averages. Defaults to 0.1. */
    readonly smoothing?: number;
    /** How often the text is rewritten, in milliseconds. Defaults to 250. */
    readonly refreshMs?: number;
}
/** Frame times, frame rate, draws and triangles of a 3D view, measured each frame. */
export interface World3DStats {
    /** Smoothed milliseconds: the whole frame, and each part named in `lap`. */
    readonly average: Readonly<Record<string, number>>;
    /** The longest frame lately, decaying slowly. */
    readonly slowest: number;
    readonly fps: number;
    /** What the renderer reported for the last frame drawn. */
    readonly drawCalls: number;
    readonly triangles: number;
    /** Call at the very start of a frame. */
    begin(): void;
    /** Closes the part of the frame since the previous mark, under `name`. */
    lap(name: string): void;
    /** Call after drawing; reads the renderer and rewrites the text when it is due. */
    end(): void;
    /** Removes the readout. */
    dispose(): void;
}
/** Makes a panel that shows a 3D view's frame times and draws. */
export function createWorld3DStats(renderer: {
    readonly info: Renderer3DInfo;
}, options?: World3DStatsOptions): World3DStats;
}
declare module '__egret_types_egret3d__/packages/engine/dist/web/world3d/BrowserPlay3D.d.ts' {
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import { play } from '__egret_types_egret3d__/packages/engine/dist/web/play.d.ts';
import type { PlayGame, PlayOptions } from '__egret_types_egret3d__/packages/engine/dist/web/play.d.ts';
import { Object3D, Scene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import type { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import type { Light3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Light3D.d.ts';
import type { World3DApp } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/app3D.d.ts';
import type { World3DView, World3DViewOptions } from '__egret_types_egret3d__/packages/engine/dist/web/world3d/World3DView.d.ts';
/** Where a thing is made. What is left out is 0. */
export interface PlayPlace3D {
    readonly x?: number;
    readonly y?: number;
    readonly z?: number;
}
/**
 * A thing of the world: a box, a ball, a cylinder or a cone. It is placed, turned and sized by plain numbers, which
 * can be set at any time and tweened, and it takes properties of the game's own.
 */
export class PlayThing3D {
    #private;
    /** What the thing is drawn with: its own mesh, or the model given to `game.add`. */
    readonly node: Object3D;
    /** Half its width, height and depth as made, before its scale. */
    readonly halfX: number;
    readonly halfY: number;
    readonly halfZ: number;
    /**
     * Where the middle of its box is from its place, before its scale: 0 for what `play3d` makes, and for a model
     * whatever its geometry says, as for a figure that stands on its place.
     */
    readonly middleX: number;
    readonly middleY: number;
    readonly middleZ: number;
    [own: string]: unknown;
    /**
     * A thing of its own geometry and colour, or one of a model made elsewhere: then `half` and `middle` are its box,
     * and its colour is the model's own. Geometry passed directly is owned and released when the thing leaves;
     * an Object3D and its geometry and materials stay owned by their caller.
     */
    constructor(shape: Geometry3D | Object3D, color: number, half: readonly [number, number, number], middle?: readonly [number, number, number]);
    get x(): number;
    set x(value: number);
    /** Up. */
    get y(): number;
    set y(value: number);
    /** Towards the camera as the game starts; away from it is less. */
    get z(): number;
    set z(value: number);
    /** Turns about its own axes, in degrees. */
    get rotationX(): number;
    set rotationX(value: number);
    get rotationY(): number;
    set rotationY(value: number);
    get rotationZ(): number;
    set rotationZ(value: number);
    /** Its size as a share of the size it was made with; setting it sets all three of the ones below. */
    get scale(): number;
    set scale(value: number);
    get scaleX(): number;
    set scaleX(value: number);
    get scaleY(): number;
    set scaleY(value: number);
    get scaleZ(): number;
    set scaleZ(value: number);
    get visible(): boolean;
    set visible(value: boolean);
    /** Its colour, `0xRRGGBB`. What is not a colour is not taken; a model keeps the colours it has. */
    get color(): number;
    set color(value: number);
    /**
     * How much it shines with its own colour, lit or not: 0 (the default) not at all, 1 as bright as its colour,
     * more for a lamp or a screen. A thing that glows is not hidden by fog. A model keeps the materials it has.
     */
    get glow(): number;
    set glow(value: number);
    /**
     * How much of it is seen, 0 to 1: 1 (the default) is solid, less lets what is behind it show through, as glass, a
     * ghost or, with `glow`, a beam of light, whose light is added to what is behind it. A see-through thing casts no
     * shadow. A model keeps the materials it has.
     */
    get opacity(): number;
    set opacity(value: number);
    /** Whether `game.remove` has taken it out of the world. Setting it afterwards does nothing that is seen. */
    get removed(): boolean;
    /** Used by game removal and teardown; only resources made for this thing are retired. */
    leave(): void;
}
/**
 * A lamp: light from a point of the world that fades out by `range`. It is placed and changed by plain numbers, and
 * `game.remove` puts it out. Up to eight are lit fully; more are lit by a coarser way.
 */
export class PlayLamp3D {
    #private;
    readonly node: Light3D;
    constructor(color: number, intensity: number, range: number);
    get x(): number;
    set x(value: number);
    get y(): number;
    set y(value: number);
    get z(): number;
    set z(value: number);
    get color(): number;
    set color(value: number);
    /** How bright it is; 0 is dark. */
    get intensity(): number;
    set intensity(value: number);
    /** How far it reaches before it has faded out, in units of the world. */
    get range(): number;
    set range(value: number);
    get visible(): boolean;
    set visible(value: boolean);
    get removed(): boolean;
    leave(): void;
}
/** A lamp to light: how bright, and how far it reaches. */
export interface PlayLampOptions3D {
    /** How bright it is: 4 unless given. */
    readonly intensity?: number;
    /** How far it reaches: 8 unless given. */
    readonly range?: number;
}
/** What falls from the sky: snow, rain, or nothing. */
export type PlayWeather3D = 'snow' | 'rain' | 'none';
/** Weather to show: how much rain or snow. */
export interface PlayWeatherOptions3D {
    /** How much falls: 1 unless given, from 0 to 3. */
    readonly amount?: number;
}
/** The camera: where it is and what it looks at, by plain numbers. */
export interface PlayCamera3D {
    x: number;
    y: number;
    z: number;
    /** The angle it sees from top to bottom, in degrees: 55 unless set. */
    fov: number;
    /**
     * 0 unless set. Above 0, a view narrower than this shape (its width over its height) keeps the angle from side to
     * side that `fov` gives at this shape and sees further up and down instead: with 1, a phone held upright shows as much
     * of the sides as a square view does. With 0, `fov` is the angle from top to bottom on every shape, as in most
     * engines, and a phone held upright sees much less of the sides than one held sideways.
     */
    keepWidthBelow: number;
    /** Turns it to look at a point. It goes on looking there as it moves. */
    lookAt(x: number, y: number, z: number): void;
    readonly node: Camera3D;
}
/** How the camera follows: where it sits behind, how smoothly, and whether it turns with the target. */
export interface PlayFollow3D {
    /** Where the camera stays from the thing: 0, 4 and 8 unless given, which is above and behind. */
    readonly x?: number;
    readonly y?: number;
    readonly z?: number;
    /** How quickly it catches up: 6 unless given; 0 keeps it exactly there. */
    readonly smooth?: number;
    /**
     * Turns the place of the camera with the thing's `rotationY`, so that it stays behind a car or a figure that turns:
     * `{ y: 3, z: 7, turn: true }` is above and behind whichever way the thing faces. False unless given.
     */
    readonly turn?: boolean;
    /**
     * How far above the thing the camera looks: 0 unless given. A tall tower or a sky the thing moves under is framed by
     * looking higher; the camera keeps its place.
     */
    readonly lookY?: number;
}
/** A burst of particles: its color and count, how fast and how long they fly, their size and gravity. */
export interface PlayBurst3D {
    readonly color?: number;
    readonly count?: number;
    readonly speed?: number;
    readonly life?: number;
    readonly size?: number;
    readonly gravity?: number;
}
type Body = PlayThing3D | DisplayObject;
/** What `play3d` gives: everything `play` gives for the interface and the game's time, and a world of things. */
export type PlayLookName3D = 'day' | 'dusk' | 'night' | 'fog' | 'snow';
/** How a 3D play game looks: its background and sky, its ground, its light and sun, and its fog. */
export interface PlayLook3D {
    /** What is behind everything, and the colour of the fog. */
    readonly background?: number;
    /** The colour of the light from above. */
    readonly sky?: number;
    /** The colour of the light from below. */
    readonly ground?: number;
    /** How strong the light from above and below is, 0 to 16: 0.22 at night, 0.9 by day. */
    readonly light?: number;
    /** The colour of the sun. */
    readonly sun?: number;
    /** How strong the sun is, 0 to 16: 0.35 at night, 2.4 by day. */
    readonly sunIntensity?: number;
    /** The side the sun shines from, as `[x, y, z]`; y up. */
    readonly sunFrom?: readonly [number, number, number];
    /** How thick the air is, 0 to 1: 0 is clear, 0.02 a haze, 0.06 a fog. Its colour is `background`. */
    readonly fog?: number;
}
/** The looks every game is given, by name. */
export const PLAY_LOOKS_3D: Readonly<Record<PlayLookName3D, Required<PlayLook3D>>>;
/**
 * The look a name or an object stands for. A look the world could not be shown by is refused with
 * `PLAY_OPTIONS_INVALID` instead: a strength given a colour, as `light: 0x2a3550`, would light the world white, and a
 * colour given as the thickness of the fog, as `fog: 0x233d56` where other engines take the fog's colour, would hide
 * the whole world behind the background.
 */
export function chosenLook3D(given: PlayLookName3D | PlayLook3D): PlayLook3D;
/** Everything a small 3D game is given: its scene and camera, its input, and calls that make, move and light things. */
export interface Play3DGame extends Omit<PlayGame, 'remove' | 'near' | 'overlaps' | 'hits' | 'hitsAll' | 'pushOut' | 'burst' | 'shake' | 'onTap'> {
    readonly scene: Scene3D;
    readonly camera: PlayCamera3D;
    /** The light of the day. It keeps its direction and stays over what the camera looks at. */
    readonly sun: Light3D;
    /** The World3D app under the game, for what this does not cover. */
    readonly app: World3DApp;
    /**
     * The light and air of the world: `'day'`, `'dusk'`, `'night'`, `'fog'` or `'snow'`, or the parts of one to change:
     * `{ background, sky, ground, light, sun, sunIntensity, sunFrom, fog }`, colours as `0xRRGGBB`, `sunFrom` the side
     * the sun shines from as `[x, y, z]`, and `fog` its thickness, 0 for none, at most 1. A restart keeps it. `light` and
     * `sunIntensity` outside 0 to 16 and `fog` outside 0 to 1, as a colour given for either would be, are refused with
     * `PLAY_OPTIONS_INVALID`.
     */
    look(look: PlayLookName3D | PlayLook3D): void;
    /** A box of this width, height and depth, its middle at the place given. */
    box(width: number, height: number, depth: number, color: number, at?: PlayPlace3D): PlayThing3D;
    /** A ball. */
    sphere(radius: number, color: number, at?: PlayPlace3D): PlayThing3D;
    /** A cylinder standing on its end. */
    cylinder(radius: number, height: number, color: number, at?: PlayPlace3D): PlayThing3D;
    /** A cone standing on its base. */
    cone(radius: number, height: number, color: number, at?: PlayPlace3D): PlayThing3D;
    /** A square floor of this size whose top is at the height given, 0 unless said. */
    ground(size: number, color: number, y?: number): PlayThing3D;
    /**
     * Makes a model of your own a thing of the world: a mesh of your geometry, a group, or what `loadGltf3D` gave.
     * Its box for the tests is worked out from its geometry; it keeps its own materials.
     */
    add(model: Object3D, at?: PlayPlace3D): PlayThing3D;
    /**
     * Calls the function when the thing is tapped or clicked, by a ray from the camera through where the pointer went
     * down; the nearest thing hit gets it. A sprite of the interface is given to `onTap` of `play` as before.
     */
    onTap(target: PlayThing3D | DisplayObject, callback: () => unknown): void;
    /** Takes a thing or a lamp out of the world, or a sprite off the interface. */
    remove(body: Body | PlayLamp3D): void;
    /** Whether the middles of two things are within a distance: the sum of their radii unless given. */
    near(a: Body, b: Body, distance?: number): boolean;
    /** Whether two things overlap, taken as upright boxes. */
    overlaps(a: Body, b: Body, shrink?: number): boolean;
    hits<T extends Body>(a: Body, others: readonly T[], shrink?: number): T | undefined;
    hitsAll<T extends Body>(a: Body, others: readonly T[], shrink?: number): T[];
    /**
     * How far to move thing `a` so it no longer overlaps thing `b`, by the shortest way out: one of x, y and z is not
     * 0. Undefined when they do not overlap. A `y` above 0 means `a` stands on `b`.
     */
    pushOut(a: PlayThing3D, b: PlayThing3D): {
        x: number;
        y: number;
        z: number;
    } | undefined;
    /** Keeps the camera by a thing and looking at it; without a thing, lets the camera be. */
    follow(thing?: PlayThing3D, where?: PlayFollow3D): void;
    /** Shakes the camera by up to this many units of the world. */
    shake(amount?: number, seconds?: number): void;
    /** Throws small pieces out from a point of the world. */
    burst(x: number, y: number, z: number, options?: PlayBurst3D): void;
    /**
     * Makes things one: a group that is placed, turned, scaled, tweened and tested as one thing, with the things in
     * it where they are within it. Their places are now from the group's place, which is `at`, 0 unless given. Test
     * the group, not its parts, for overlaps; removing the group removes its parts.
     */
    group(parts: readonly PlayThing3D[], at?: PlayPlace3D): PlayThing3D;
    /** A lamp at a place: light of a colour that fades out by its range. */
    lamp(color: number, at?: PlayPlace3D, options?: PlayLampOptions3D): PlayLamp3D;
    /**
     * Snow or rain falling around what the camera looks at, or `'none'` to stop it. `{ amount }` is how much, 1
     * unless given. A restart keeps it.
     */
    weather(kind: PlayWeather3D, options?: PlayWeatherOptions3D): void;
}
/** A small 3D game to start: its setup and update, and the options of a 2D play game. */
export interface Play3DOptions extends Omit<PlayOptions, 'setup' | 'update' | 'canvas' | 'renderMode'> {
    readonly setup?: (game: Play3DGame) => void | Promise<void>;
    readonly update?: (seconds: number, game: Play3DGame) => void;
}
/** A Play interface over a caller-configured 3D surface, sharing the Play clock and Scope. */
export interface Play3DAttachedOptions extends Omit<PlayOptions, 'transparent'> {
    /**
     * After optional Play setup, returns the borrowed world to draw. It may load art asynchronously before becoming
     * active, or return undefined to leave just the native interface visible (for example, a retry panel).
     */
    readonly world: (game: PlayGame) => World3DViewOptions | undefined | Promise<World3DViewOptions | undefined>;
}
export interface Play3DAttachedSession {
    /** The very same game passed to setup, world, arrange and update. */
    readonly game: PlayGame;
    /** The current world subscription, absent during loading, a failed restart, or after disposal. */
    readonly view: World3DView | undefined;
    /** Replace or detach the borrowed world without restarting Play or its native interface. */
    setWorld(world: World3DViewOptions | undefined): World3DView | undefined;
}
/**
 * Starts transparent Play above an existing 3D canvas. The caller chooses canvas placement and all renderer,
 * scene and camera settings. No second Engine or animation-frame loop is created.
 */
export function play3dAttached(options: Play3DAttachedOptions): Promise<Play3DAttachedSession>;
/** How far two things overlap on each axis; all three are above 0 when they overlap. */
export function overlap3D(a: PlayThing3D, b: PlayThing3D, shrink?: number): [number, number, number];
/**
 * The angle from top to bottom, in degrees, that a camera of `fov` shows on a view of `aspect` (width over height) when
 * it keeps, on a view narrower than `keepWidthBelow`, the angle from side to side it has at that shape: `fov` itself on
 * a view as wide or wider, or with `keepWidthBelow` 0. At most 170 degrees.
 */
export function fovForAspect3D(fov: number, aspect: number, keepWidthBelow: number): number;
/**
 * The box of a model, in its own units and about its own place: half its size and where its middle is. Every mesh
 * under it counts, placed as it is under it; the model's own place, turn and scale do not.
 */
export function modelBox3D(model: Object3D): {
    half: [number, number, number];
    middle: [number, number, number];
};
/** The move that takes `a` out of `b` by the shortest way, or undefined when they are apart. */
export function pushOut3D(a: PlayThing3D, b: PlayThing3D): {
    x: number;
    y: number;
    z: number;
} | undefined;
interface Play3DSurface {
    readonly ready?: Promise<World3DApp>;
    show?(scene: Scene3D, camera: Camera3D): void;
    unplace?(): void;
    remove?(): void;
}
/** Starts a 3D game in the page. See the guide `play3d.md`. */
export function play3d(options: Play3DOptions): Promise<Play3DGame>;
/** Internal host entry. The flat session owns input and UI; the surface presents the original scene. */
export function createPlay3DSession(options: Play3DOptions, startFlat: typeof play, attach: (given: PlayGame, options: Play3DOptions) => Play3DSurface): Promise<Play3DGame>;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/index.d.ts' {
export { World3DError } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/core3D.d.ts';
export type { World3DErrorCode, DisposeListener3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/core3D.d.ts';
export { Resource3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/core3D.d.ts';
export * from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/math3D.d.ts';
export { Object3D, Scene3D, WORLD3D_LIMITS } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
export type { Object3DKind, Fog3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
export { Texture3D, CubeTexture3D, RenderTarget3D, createSolidTexture3D, createGradientCubeTexture3D, isTexturePixels3D, TEXTURE3D_LIMITS } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
export type { TextureWrap3D, TextureFilter3D, TextureColorSpace3D, TexturePixels3D, TextureSource3D, TextureOptions3D, RenderTargetOptions3D, RenderTargetFormat3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
export { Attribute3D, Geometry3D, createGeometry3D, ATTRIBUTE_3D, GEOMETRY3D_LIMITS } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
export type { AttributeArray3D, Topology3D, GeometryGroup3D, MorphTarget3D, GeometryInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
export { createBoxGeometry3D, createPlaneGeometry3D, createSphereGeometry3D, createCylinderGeometry3D, createConeGeometry3D, createTorusGeometry3D, createCapsuleGeometry3D, createQuadGeometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/primitives3D.d.ts';
export type { BoxGeometryOptions3D, PlaneGeometryOptions3D, SphereGeometryOptions3D, CylinderGeometryOptions3D, TorusGeometryOptions3D, CapsuleGeometryOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/primitives3D.d.ts';
export { Material3D, setColor3D, createUnlitMaterial3D, createLambertMaterial3D, createPhongMaterial3D, createStandardMaterial3D, createGlassMaterial3D, createCustomShader3D, createToonMaterial3D, createMatcapMaterial3D, createSpriteMaterial3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
export type { Shading3D, CustomShader3D, Side3D, AlphaMode3D, Blending3D, ColorInput3D, MaterialOptions3D, PhongMaterialOptions3D, StandardMaterialOptions3D, SpriteMaterialOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
export { Camera3D, createPerspectiveCamera3D, createOrthographicCamera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
export type { PerspectiveCameraOptions3D, OrthographicCameraOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
export { Light3D, createAmbientLight3D, createHemisphereLight3D, createDirectionalLight3D, createPointLight3D, createSpotLight3D, LIGHT3D_LIMITS } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Light3D.d.ts';
export type { LightType3D, LightShadow3D, LightOptions3D, PointLightOptions3D, SpotLightOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Light3D.d.ts';
export { Mesh3D, InstancedMesh3D, Sprite3D, createSprite3D, Bone3D, Skeleton3D, MESH3D_LIMITS } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
export { AnimationClip3D, AnimationAction3D, AnimationMixer3D, createAnimationClip3D, sampleAnimationTrack3D, ANIMATION3D_LIMITS } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
export type { AnimationPath3D, AnimationInterpolation3D, AnimationLoop3D, AnimationTrackInput3D, AnimationTrack3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
export { Raycaster3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Raycast3D.d.ts';
export type { RaycastHit3D, RaycastOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Raycast3D.d.ts';
export { RenderList3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/RenderList3D.d.ts';
export type { RenderItem3D, RenderStats3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/RenderList3D.d.ts';
export { loadGltf3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gltf3D.d.ts';
export type { GltfImageRequest3D, GltfLoadOptions3D, GltfAsset3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gltf3D.d.ts';
export { ParticleEmitter3D, createParticleEmitter3D, PARTICLES3D_LIMITS } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Particles3D.d.ts';
export type { ParticleShape3D, ParticleEmitterOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Particles3D.d.ts';
export { Lod3D, ScreenLayer3D, createScreenLayer3D, createGridGeometry3D, createAxesGeometry3D, createBoxEdgesGeometry3D, createLineMaterial3D, createGridHelper3D, createAxesHelper3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/helpers3D.d.ts';
export type { ScreenLayerOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/helpers3D.d.ts';
export { isCompressedPixels3D, COMPRESSED_BLOCK_BYTES_3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
export type { CompressedFormat3D, CompressedPixels3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
export { isKtx23D, parseKtx23D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Ktx23D.d.ts';
export type { Ktx2Info3D, Ktx2Result3D, Ktx2Options3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Ktx23D.d.ts';
export type { GltfMeshoptRequest3D, GltfDracoRequest3D, GltfDracoResult3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gltf3D.d.ts';
export { SCENE_DOCUMENT_FORMAT_3D, SCENE_DOCUMENT_VERSION_3D, SERIALIZE3D_LIMITS, serializeScene3D, deserializeScene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Serialize3D.d.ts';
export type { SceneDocument3D, SerializeOptions3D, DeserializeOptions3D, DeserializedScene3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Serialize3D.d.ts';
export { STATE_MACHINE3D_LIMITS, AnimationStateMachine3D, createAnimationStateMachine3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/StateMachine3D.d.ts';
export type { StateParameter3D, StateConditionOperator3D, StateCondition3D, StateBlendEntry3D, StateOptions3D, TransitionOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/StateMachine3D.d.ts';
export { Joint3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
export type { JointType3D, JointOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
export type { CompoundChild3D, PhysicsContact3D, PhysicsShapeCastHit3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
export { Jelly3D, createJelly3D, createJellyShader3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Jelly3D.d.ts';
export type { JellyOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Jelly3D.d.ts';
export { RAGDOLL3D_LIMITS, Ragdoll3D, createRagdoll3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Ragdoll3D.d.ts';
export type { RagdollJoint3D, RagdollOptions3D, RagdollPart3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Ragdoll3D.d.ts';
export { VEHICLE3D_LIMITS, Vehicle3D, createVehicle3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Vehicle3D.d.ts';
export type { VehicleOptions3D, Wheel3D, WheelOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Vehicle3D.d.ts';
export { CLOTH3D_LIMITS, Cloth3D, Rope3D, createCloth3D, createRope3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Cloth3D.d.ts';
export type { ClothOptions3D, RopeOptions3D, StrandOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Cloth3D.d.ts';
export { PhysicsClient3D, RemoteBody3D, RemoteJoint3D, connectPhysics3D, servePhysics3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsRemote3D.d.ts';
export type { PhysicsPort3D, RemoteBodyOptions3D, RemoteJointOptions3D, RemoteRaycastHit3D, RemoteShape3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsRemote3D.d.ts';
export { PHYSICS3D_LIMITS, RigidBody3D, PhysicsWorld3D, CharacterController3D, createPhysicsWorld3D, createCharacterController3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
export type { BodyType3D, ShapeDefinition3D, RigidBodyOptions3D, PhysicsRaycastHit3D, PhysicsWorldOptions3D, CharacterControllerOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
export { CURVE3D_LIMITS, Curve3D, LineCurve3D, QuadraticBezierCurve3D, CubicBezierCurve3D, CatmullRomCurve3D, CurvePath3D, Path2D3D, Shape3D, signedArea2D, triangulateShape3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Curves3D.d.ts';
export type { Point3D, Point2D, CatmullRomKind3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Curves3D.d.ts';
export { createCircleGeometry3D, createRingGeometry3D, createTorusKnotGeometry3D, createPolyhedronGeometry3D, createTetrahedronGeometry3D, createOctahedronGeometry3D, createIcosahedronGeometry3D, createDodecahedronGeometry3D, createLatheGeometry3D, createTubeGeometry3D, createShapeGeometry3D, createExtrudeGeometry3D, createWireframeGeometry3D, createEdgesGeometry3D, toNonIndexedGeometry3D, mergeGeometries3D, mergeVertices3D, transformGeometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/geometries3D.d.ts';
export type { CircleGeometryOptions3D, RingGeometryOptions3D, TorusKnotGeometryOptions3D, PolyhedronOptions3D, LatheGeometryOptions3D, TubeGeometryOptions3D, ExtrudeGeometryOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/geometries3D.d.ts';
export { computeObjectBounds3D, LineHelper3D, BoxHelper3D, ArrowHelper3D, CameraHelper3D, LightHelper3D, SkeletonHelper3D, createBoxHelper3D, createArrowHelper3D, createCameraHelper3D, createLightHelper3D, createSkeletonHelper3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/debug3D.d.ts';
export { HDR3D_LIMITS, parseRgbe3D, createCubeTextureFromEquirect3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Hdr3D.d.ts';
export type { HdrImage3D, EquirectOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Hdr3D.d.ts';
export { PHYSICS_MESH3D_LIMITS, TriangleMeshShape3D, createMeshShape3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsMesh3D.d.ts';
export type { TriangleMeshBuffers3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsMesh3D.d.ts';
export { BATCH3D_LIMITS, BatchedMesh3D, FatLine3D, createBatchedMesh3D, createFatLine3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Batch3D.d.ts';
export type { FatLineOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Batch3D.d.ts';
export { PHYSICS_HULL3D_LIMITS, ConvexHullShape3D, createConvexHullShape3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsHull3D.d.ts';
export { TEXT3D_LIMITS, Font3D, parseTypefaceFont3D, parseTrueTypeFont3D, createTextShapes3D, createTextGeometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Text3D.d.ts';
export type { GlyphOutline3D, FontSource3D, TextLayoutOptions3D, TextGeometryOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Text3D.d.ts';
export { TransformGizmo3D, createTransformGizmo3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gizmo3D.d.ts';
export type { GizmoMode3D, GizmoSpace3D, GizmoHandle3D, TransformGizmoOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gizmo3D.d.ts';
export { CharacterMotor3D, FollowCamera3D, createCharacterMotor3D, createFollowCamera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Character3D.d.ts';
export type { CharacterMotorOptions3D, FollowCameraOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Character3D.d.ts';
export { MESHOPT3D_LIMITS, decodeMeshopt3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Meshopt3D.d.ts';
export type { MeshoptMode3D, MeshoptFilter3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Meshopt3D.d.ts';
export { COMPRESSION3D_LIMITS, inflate3D, decompressZstd3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Compression3D.d.ts';
export { createDracoDecoder3D, createBasisTranscoder3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/decoders3D.d.ts';
export type { DracoModule3D, BasisModule3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/decoders3D.d.ts';
export { NAVIGATION3D_LIMITS, NavMesh3D, NavAgent3D, NavCrowd3D, createNavMesh3D, createNavCrowd3D, findGridPath3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Navigation3D.d.ts';
export type { NavPoint3D, NavMeshOptions3D, NavLocation3D, NavPathOptions3D, NavPath3D, NavAgentOptions3D, GridPathOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Navigation3D.d.ts';
export { HeightField3D, Terrain3D, TerrainStream3D, createHeightField3D, createHeightFieldFromPixels3D, createTerrain3D, createTerrainMaterial3D, createTerrainStream3D, TERRAIN3D_LIMITS, type HeightFieldOptions3D, type HeightImageOptions3D, type TerrainOptions3D, type TerrainMaterialOptions3D, type TerrainStreamOptions3D, type TerrainLoadContext3D, type TerrainTile3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Terrain3D.d.ts';
export { PlanarReflection3D, Water3D, createWater3D, createWaterMaterial3D, isBuiltinWaterMaterial3D, type PlanarReflectionPass3D, type ReflectionRenderer3D, type WaterOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Water3D.d.ts';
export { AnimationTexture3D, SkinnedInstancedMesh3D, bakeAnimationTexture3D, createSkinnedInstancedMesh3D, ANIMATION_TEXTURE3D_LIMITS, type BakedClip3D, type BakeAnimationOptions3D, type InstanceClipOptions3D, type InstanceBlendOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/AnimationTexture3D.d.ts';
export { Trail3D, createTrail3D, TRAIL3D_LIMITS, type TrailOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Trail3D.d.ts';
export { createDecalGeometry3D, createDecal3D, DECAL3D_LIMITS, type DecalOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Decal3D.d.ts';
export { GpuParticles3D, createGpuParticles3D, type GpuParticlesOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/GpuParticles3D.d.ts';
export { VolumetricFog3D, createVolumetricFog3D, type VolumetricFogOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/VolumetricFog3D.d.ts';
export { createGeometryBuilder3D, linearColor3D, projectToViewport3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/GeometryBuilder3D.d.ts';
export type { GeometryBuilder3D, GeometryPart3D, ViewportPoint3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/GeometryBuilder3D.d.ts';
export { SdfShape3D, createSdfGeometry3D, sdfBox, sdfCapsule, sdfCone, sdfCylinder, sdfDisplace, sdfEllipsoid, sdfExtrude, sdfIntersect, sdfLathe, sdfMirror, sdfPattern, sdfRound, sdfShell, sdfSphere, sdfSubtract, sdfTorus, sdfUnion } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Sdf3D.d.ts';
export type { SdfDisplaceOptions3D, SdfGroupOptions3D, SdfMeshOptions3D, SdfOptions3D, SdfPatternOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Sdf3D.d.ts';
export { simplifyGeometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Simplify3D.d.ts';
export { exportGlb3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Export3D.d.ts';
export { createSdfRig3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Rig3D.d.ts';
export { createSdfLod3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/SdfLod3D.d.ts';
export { createSurfaceMaterial3D, surfaceShaderSources3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/SurfaceMaterial3D.d.ts';
export type { SurfaceKind3D, SurfaceMaterialOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/SurfaceMaterial3D.d.ts';
export type { SdfLodOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/SdfLod3D.d.ts';
export type { SdfBone3D, SdfPoseKey3D, SdfRig3D, SdfRigOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Rig3D.d.ts';
export type { GlbExportOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Export3D.d.ts';
export type { SimplifyOptions3D, SimplifyResult3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Simplify3D.d.ts';
export { retargetAnimationClip3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Retarget3D.d.ts';
export type { RetargetOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Retarget3D.d.ts';
export { cascadeSplits3D, planShadowAtlas3D, type ShadowAtlasPlan3D, type ShadowAtlasTile3D, type ShadowCascadePlan3D, type ShadowPointPlan3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/ShadowPlan3D.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/math3D.d.ts' {
/** An array of numbers the 3D math writes into. */
export type NumericArray3D = Float32Array | Float64Array | number[];
/** How close two numbers must be to count as equal. */
export const EPSILON_3D = 1e-8;
/** Sets a vector's x, y and z. */
export function vec3Set(out: NumericArray3D, x: number, y: number, z: number): NumericArray3D;
/** Copies a vector. */
export function vec3Copy(out: NumericArray3D, a: ArrayLike<number>): NumericArray3D;
/** Adds two vectors. */
export function vec3Add(out: NumericArray3D, a: ArrayLike<number>, b: ArrayLike<number>): NumericArray3D;
/** Takes one vector from another. */
export function vec3Sub(out: NumericArray3D, a: ArrayLike<number>, b: ArrayLike<number>): NumericArray3D;
/** Multiplies a vector by a number. */
export function vec3Scale(out: NumericArray3D, a: ArrayLike<number>, s: number): NumericArray3D;
/** The dot product of two vectors. */
export function vec3Dot(a: ArrayLike<number>, b: ArrayLike<number>): number;
/** The cross product of two vectors. */
export function vec3Cross(out: NumericArray3D, a: ArrayLike<number>, b: ArrayLike<number>): NumericArray3D;
/** The length of a vector. */
export function vec3Length(a: ArrayLike<number>): number;
/** The distance between two points. */
export function vec3Distance(a: ArrayLike<number>, b: ArrayLike<number>): number;
/** A zero-length input yields the zero vector instead of NaN. */
export function vec3Normalize(out: NumericArray3D, a: ArrayLike<number>): NumericArray3D;
/** The point a fraction of the way from one vector to another. */
export function vec3Lerp(out: NumericArray3D, a: ArrayLike<number>, b: ArrayLike<number>, t: number): NumericArray3D;
/** Transform a point (w = 1) with perspective division. */
export function vec3TransformMat4(out: NumericArray3D, a: ArrayLike<number>, m: ArrayLike<number>): NumericArray3D;
/** Transform a direction (w = 0) by the upper 3x3; the result is not normalized. */
export function vec3TransformDirection(out: NumericArray3D, a: ArrayLike<number>, m: ArrayLike<number>): NumericArray3D;
/** Turns a vector by a quaternion. */
export function vec3TransformQuat(out: NumericArray3D, a: ArrayLike<number>, q: ArrayLike<number>): NumericArray3D;
/** Sets a quaternion to no rotation. */
export function quatIdentity(out: NumericArray3D): NumericArray3D;
/** Copies a quaternion. */
export function quatCopy(out: NumericArray3D, a: ArrayLike<number>): NumericArray3D;
/** Scales a quaternion to length 1. */
export function quatNormalize(out: NumericArray3D, a: ArrayLike<number>): NumericArray3D;
/** Multiplies two quaternions: the rotation of b, then a. */
export function quatMultiply(out: NumericArray3D, a: ArrayLike<number>, b: ArrayLike<number>): NumericArray3D;
/** A quaternion that turns by an angle about an axis. */
export function quatFromAxisAngle(out: NumericArray3D, axis: ArrayLike<number>, radians: number): NumericArray3D;
/** Intrinsic XYZ Euler angles in radians (rotate X, then Y, then Z in local axes). */
export function quatFromEuler(out: NumericArray3D, x: number, y: number, z: number): NumericArray3D;
/** Inverse of quatFromEuler; writes radians into out[0..2]. */
export function quatToEuler(out: NumericArray3D, q: ArrayLike<number>): NumericArray3D;
/** Shortest-arc spherical interpolation; falls back to nlerp for close inputs. */
export function quatSlerp(out: NumericArray3D, a: ArrayLike<number>, b: ArrayLike<number>, t: number): NumericArray3D;
/** Rotation part of a matrix without scale or shear. */
export function quatFromRotationMatrix(out: NumericArray3D, m: ArrayLike<number>): NumericArray3D;
/** Sets a 4x4 matrix to the identity. */
export function mat4Identity(out: NumericArray3D): NumericArray3D;
/** Copies a 4x4 matrix. */
export function mat4Copy(out: NumericArray3D, a: ArrayLike<number>): NumericArray3D;
/** out = a * b: with column vectors, b applies first. */
export function mat4Multiply(out: NumericArray3D, a: ArrayLike<number>, b: ArrayLike<number>): NumericArray3D;
/** Affine matrix from translation, unit quaternion and scale. */
export function mat4Compose(out: NumericArray3D, t: ArrayLike<number>, q: ArrayLike<number>, s: ArrayLike<number>): NumericArray3D;
/** Split an affine matrix; a negative determinant is folded into scale X. */
export function mat4Decompose(m: ArrayLike<number>, t: NumericArray3D, q: NumericArray3D, s: NumericArray3D): void;
/** The determinant of a 4x4 matrix. */
export function mat4Determinant(m: ArrayLike<number>): number;
/** Returns false and leaves `out` untouched when the matrix is singular. */
export function mat4Invert(out: NumericArray3D, m: ArrayLike<number>): boolean;
/** World matrix of an object at `eye` whose negative Z axis points at `target`. */
export function mat4LookAt(out: NumericArray3D, eye: ArrayLike<number>, target: ArrayLike<number>, up: ArrayLike<number>): NumericArray3D;
/** Right-handed perspective projection to clip depth [-1, 1]. */
export function mat4Perspective(out: NumericArray3D, verticalFov: number, aspect: number, near: number, far: number): NumericArray3D;
/** Sets a 4x4 matrix to an orthographic projection. */
export function mat4Orthographic(out: NumericArray3D, left: number, right: number, bottom: number, top: number, near: number, far: number): NumericArray3D;
/** 3x3 inverse transpose of the upper-left block, written as nine column-major floats. */
export function mat3NormalFromMat4(out: NumericArray3D, m: ArrayLike<number>): NumericArray3D;
/** The largest scale a 4x4 matrix applies along an axis. */
export function mat4MaxScaleOnAxis(m: ArrayLike<number>): number;
/** Sets a box to empty. */
export function box3Empty(out: NumericArray3D): NumericArray3D;
/** Whether a box is empty. */
export function box3IsEmpty(box: ArrayLike<number>): boolean;
/** Grows a box to hold a point. */
export function box3ExpandByPoint(box: NumericArray3D, x: number, y: number, z: number): void;
/** The box that holds two boxes. */
export function box3Union(out: NumericArray3D, a: ArrayLike<number>, b: ArrayLike<number>): NumericArray3D;
/** Axis-aligned bounds of a transformed box (Arvo's method). */
export function box3Transform(out: NumericArray3D, box: ArrayLike<number>, m: ArrayLike<number>): NumericArray3D;
/** The sphere around a box. */
export function sphereFromBox(out: NumericArray3D, box: ArrayLike<number>): NumericArray3D;
/** Moves and scales a sphere by a 4x4 matrix. */
export function sphereTransform(out: NumericArray3D, sphere: ArrayLike<number>, m: ArrayLike<number>): NumericArray3D;
/** The six planes of the frustum a projection-view matrix sees. */
export function frustumFromMatrix(out: NumericArray3D, m: ArrayLike<number>): NumericArray3D;
/** Whether a sphere is at least partly inside a frustum. */
export function frustumIntersectsSphere(frustum: ArrayLike<number>, sphere: ArrayLike<number>): boolean;
/** Whether a box is at least partly inside a frustum. */
export function frustumIntersectsBox(frustum: ArrayLike<number>, box: ArrayLike<number>): boolean;
/** Distance along the ray to the sphere, or -1 when it misses. */
export function rayIntersectSphere(origin: ArrayLike<number>, direction: ArrayLike<number>, sphere: ArrayLike<number>): number;
/** Slab test; returns the entry distance (0 when the origin is inside) or -1. */
export function rayIntersectBox(origin: ArrayLike<number>, direction: ArrayLike<number>, box: ArrayLike<number>): number;
/**
 * Moller-Trumbore. Writes [distance, u, v] into `out` and returns true on a hit.
 * `cull` rejects back faces (counter-clockwise triangles face the ray origin).
 */
export function rayIntersectTriangle(out: NumericArray3D, origin: ArrayLike<number>, direction: ArrayLike<number>, p: ArrayLike<number>, a: number, b: number, c: number, cull: boolean): boolean;
/** Turns an sRGB color value into a linear one. */
export function srgbToLinear(value: number): number;
/** Turns a linear color value into an sRGB one. */
export function linearToSrgb(value: number): number;
/** Decode a 0xRRGGBB sRGB color into linear RGB in [0, 1]. */
export function colorFromHex(out: NumericArray3D, hex: number): NumericArray3D;
/** The value, kept between `min` and `max`. */
export function clamp(value: number, min: number, max: number): number;
/** Degrees times this are radians. */
export const DEG_TO_RAD_3D: number;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/primitives3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
/** A box to make: its width, height and depth, and their segments. */
export interface BoxGeometryOptions3D {
    readonly width?: number;
    readonly height?: number;
    readonly depth?: number;
    readonly widthSegments?: number;
    readonly heightSegments?: number;
    readonly depthSegments?: number;
}
/** Axis-aligned box centered on the origin with one material group per face (+X, -X, +Y, -Y, +Z, -Z). */
export function createBoxGeometry3D(options?: BoxGeometryOptions3D): Geometry3D;
/** A plane to make: its width and height, and their segments. */
export interface PlaneGeometryOptions3D {
    readonly width?: number;
    readonly height?: number;
    readonly widthSegments?: number;
    readonly heightSegments?: number;
}
/** Plane in the XY plane facing +Z. Rotate -90 degrees about X for a floor. */
export function createPlaneGeometry3D(options?: PlaneGeometryOptions3D): Geometry3D;
/** A sphere to make: its radius and segments. */
export interface SphereGeometryOptions3D {
    readonly radius?: number;
    readonly widthSegments?: number;
    readonly heightSegments?: number;
}
/** UV sphere with poles on the Y axis. */
export function createSphereGeometry3D(options?: SphereGeometryOptions3D): Geometry3D;
/** A cylinder to make: its top and bottom radius, height, segments, and whether its ends are open. */
export interface CylinderGeometryOptions3D {
    readonly radiusTop?: number;
    readonly radiusBottom?: number;
    readonly height?: number;
    readonly radialSegments?: number;
    readonly heightSegments?: number;
    readonly openEnded?: boolean;
}
/** Cylinder or truncated cone along Y. A zero radius at one end produces a cone. */
export function createCylinderGeometry3D(options?: CylinderGeometryOptions3D): Geometry3D;
/** Makes a cone. */
export function createConeGeometry3D(options?: {
    readonly radius?: number;
    readonly height?: number;
    readonly radialSegments?: number;
}): Geometry3D;
/** A torus to make: its radius, tube and segments. */
export interface TorusGeometryOptions3D {
    readonly radius?: number;
    readonly tube?: number;
    readonly radialSegments?: number;
    readonly tubularSegments?: number;
}
/** Torus around the Z axis. */
export function createTorusGeometry3D(options?: TorusGeometryOptions3D): Geometry3D;
/** A capsule to make: its radius, height and segments. */
export interface CapsuleGeometryOptions3D {
    readonly radius?: number;
    readonly height?: number;
    readonly capSegments?: number;
    readonly radialSegments?: number;
}
/** Capsule along Y; `height` is the length of the cylindrical middle section. */
export function createCapsuleGeometry3D(options?: CapsuleGeometryOptions3D): Geometry3D;
/** Unit quad in XY used by sprites: corners at +-0.5, facing +Z. */
export function createQuadGeometry3D(): Geometry3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Raycast3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** What a ray hit: how far, where, the object, its face, its texture coordinate and its instance. */
export interface RaycastHit3D {
    /** Distance from the ray origin in world units. */
    readonly distance: number;
    /** World-space hit position. */
    readonly point: readonly [number, number, number];
    readonly object: Mesh3D;
    /** Index of the hit triangle within the geometry. */
    readonly faceIndex: number;
    /** Interpolated texture coordinates when the geometry has a `uv` attribute. */
    readonly uv: readonly [number, number] | undefined;
    /** Instance index for instanced meshes. */
    readonly instanceId: number | undefined;
}
/** How a ray is cast: its near and far distances, its layers, and whether only the first hit is wanted. */
export interface RaycastOptions3D {
    readonly near?: number;
    readonly far?: number;
    /** Only objects whose layers intersect this mask are tested. */
    readonly layerMask?: number;
    /** Stop at the first hit per mesh and skip sorting of further triangles. */
    readonly firstHitOnly?: boolean;
}
/** Casts rays through a scene, from a point or from the camera through a screen point. */
export class Raycaster3D {
    readonly origin: Float32Array<ArrayBuffer>;
    readonly direction: Float32Array<ArrayBuffer>;
    /** Set a world-space ray; the direction is normalized. */
    set(origin: ArrayLike<number>, direction: ArrayLike<number>): this;
    /** Ray through normalized device coordinates (x, y in [-1, 1], y up). */
    setFromCamera(ndcX: number, ndcY: number, camera: Camera3D): this;
    /** Intersect the subtree under `root`. World matrices are refreshed first. */
    intersect(root: Object3D, options?: RaycastOptions3D): RaycastHit3D[];
    private intersectMesh;
    private intersectTriangles;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Particles3D.d.ts' {
import type { Blending3D, ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { InstancedMesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/** The most particles an emitter holds, and the longest step it takes. */
export const PARTICLES3D_LIMITS: Readonly<{
    readonly maxParticles: 262144;
    readonly maxStepSeconds: 0.25;
}>;
/** The shape particles are born in. */
export type ParticleShape3D = 'point' | 'sphere' | 'box';
/** An emitter to make: how many particles and how often, how long they live, how they move, grow, change color and fade, and where they are born. */
export interface ParticleEmitterOptions3D {
    /** Maximum number of live particles. */
    readonly capacity?: number;
    /** Particles emitted per second while the emitter is playing. */
    readonly rate?: number;
    /** Seconds each particle lives: a fixed value or a [min, max] range. */
    readonly lifetime?: number | readonly [number, number];
    /** Initial speed in units per second: a fixed value or a [min, max] range. */
    readonly speed?: number | readonly [number, number];
    /** Mean emission direction in emitter space. */
    readonly direction?: readonly [number, number, number];
    /** Half angle in radians of the cone around `direction`; PI emits in every direction. */
    readonly spread?: number;
    /** Constant acceleration, in the simulation space. */
    readonly gravity?: readonly [number, number, number];
    /** Fraction of velocity lost per second. */
    readonly drag?: number;
    readonly startSize?: number;
    readonly endSize?: number;
    readonly startColor?: ColorInput3D;
    readonly endColor?: ColorInput3D;
    readonly startOpacity?: number;
    readonly endOpacity?: number;
    /** Volume particles spawn in: a point, a sphere of `radius`, or a box of half `extents`. */
    readonly shape?: ParticleShape3D;
    readonly radius?: number;
    readonly extents?: readonly [number, number, number];
    /** 'world' leaves emitted particles behind when the emitter moves; 'local' carries them along. */
    readonly space?: 'world' | 'local';
    readonly map?: Texture3D;
    readonly blending?: Blending3D;
    /** Seed of the deterministic random sequence. */
    readonly seed?: number;
    /** Stop emitting after this many seconds; 0 emits forever. */
    readonly duration?: number;
}
/** Emits particles on the CPU: burst some, update it each frame, or reset it. */
export class ParticleEmitter3D extends InstancedMesh3D {
    #private;
    rate: number;
    readonly lifetime: [number, number];
    readonly speed: [number, number];
    readonly direction: Float32Array<ArrayBuffer>;
    spread: number;
    readonly gravity: Float32Array<ArrayBuffer>;
    drag: number;
    startSize: number;
    endSize: number;
    readonly startColor: Float32Array<ArrayBuffer>;
    readonly endColor: Float32Array<ArrayBuffer>;
    startOpacity: number;
    endOpacity: number;
    shape: ParticleShape3D;
    radius: number;
    readonly extents: Float32Array<ArrayBuffer>;
    readonly space: 'world' | 'local';
    duration: number;
    /** Emission is suspended while false; live particles keep simulating. */
    emitting: boolean;
    constructor(options?: ParticleEmitterOptions3D);
    /** Number of live particles. */
    get aliveCount(): number;
    /** Seconds simulated since construction or the last reset(). */
    get elapsedSeconds(): number;
    /** Uniform value in [0, 1) from a small deterministic generator (mulberry32). */
    private next;
    /** Emit `count` particles immediately, limited by the remaining capacity. */
    burst(count: number): number;
    private spawn;
    /** Advance the simulation and refresh the instance buffers. */
    update(deltaSeconds: number): void;
    private writeInstances;
    /** Remove every particle and restart the random sequence and the duration timer. */
    reset(): void;
    clone(): this;
}
/** Makes a particle emitter. */
export function createParticleEmitter3D(options?: ParticleEmitterOptions3D): ParticleEmitter3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/helpers3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import type { ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import { Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import type { TextureSource3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** Square grid of lines on the XZ plane, centered at the origin. */
export function createGridGeometry3D(size?: number, divisions?: number): Geometry3D;
/** Three colored segments from the origin along +X (red), +Y (green) and +Z (blue). */
export function createAxesGeometry3D(length?: number): Geometry3D;
/** The twelve edges of an axis-aligned box given as [minX, minY, minZ, maxX, maxY, maxZ]. */
export function createBoxEdgesGeometry3D(box: ArrayLike<number>): Geometry3D;
/** Unlit line or point material; pair it with a 'lines', 'line-strip' or 'points' geometry. */
export function createLineMaterial3D(color?: ColorInput3D, vertexColors?: boolean): Material3D;
/** Ready-made grid node for editors and debug views. */
export function createGridHelper3D(size?: number, divisions?: number, color?: ColorInput3D): Mesh3D;
/** Ready-made axes node colored X red, Y green, Z blue. */
export function createAxesHelper3D(length?: number): Mesh3D;
/**
 * Shows exactly one child depending on the distance to the camera. Levels are
 * kept sorted by distance; the render list calls select() once per frame.
 */
export class Lod3D extends Object3D {
    #private;
    /** Index of the level shown by the last select(), or -1 before the first. */
    currentLevel: number;
    constructor();
    get levels(): readonly {
        readonly object: Object3D;
        readonly distance: number;
    }[];
    /** Show `object` once the camera is at least `distance` world units away. */
    addLevel(object: Object3D, distance?: number): this;
    /** Pick the level for a camera at world position (x, y, z). */
    select(x: number, y: number, z: number): void;
    clone(): this;
}
/** A screen layer to make: its order and opacity, whether it updates itself, and which way its rows run. */
export interface ScreenLayerOptions3D {
    /** 'overlay' draws after the scene with blending; 'underlay' draws first and is covered by it. */
    readonly order?: 'overlay' | 'underlay';
    /** Multiplies the layer's alpha. */
    readonly opacity?: number;
    /** Re-upload the source every frame. Disable for layers that change rarely and call refreshSource() instead. */
    readonly autoUpdate?: boolean;
    /** Source rows start at the top, as canvases and images do. Defaults to true. */
    readonly topRowFirst?: boolean;
}
/**
 * Full-screen image drawn in the same pass as the 3D scene, typically the
 * canvas of a 2D stage. An overlay is composited above the scene and an
 * underlay beneath it, so interface, scene and backdrop share one surface.
 */
export class ScreenLayer3D extends Mesh3D {
    readonly texture: Texture3D;
    autoUpdate: boolean;
    constructor(source: TextureSource3D, options?: ScreenLayerOptions3D);
    /** Schedule a new upload of the source pixels. */
    refreshSource(): void;
    /** Release the layer's texture and material. The shared quad geometry stays alive. */
    dispose(): void;
    clone(): this;
}
/** Makes a picture drawn over the whole screen, above or below the scene. */
export function createScreenLayer3D(source: TextureSource3D, options?: ScreenLayerOptions3D): ScreenLayer3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/StateMachine3D.d.ts' {
import { AnimationMixer3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
import type { AnimationClip3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
/** The most states and transitions a state machine has, and how many transitions it takes in one update. */
export const STATE_MACHINE3D_LIMITS: Readonly<{
    readonly maxStates: 256;
    readonly maxTransitions: 2048;
    readonly maxTransitionsPerUpdate: 8;
}>;
/** The value of a state machine parameter. */
export type StateParameter3D = number | boolean;
/** How a condition compares a parameter with its value. */
export type StateConditionOperator3D = '>' | '>=' | '<' | '<=' | '==' | '!=';
/** A condition of a transition: a parameter compared with a value. */
export interface StateCondition3D {
    readonly parameter: string;
    /** Comparison against `value`. Omit both to test a boolean or a trigger for true. */
    readonly op?: StateConditionOperator3D;
    readonly value?: StateParameter3D;
}
/** One clip of a blend state and the parameter value it shows at. */
export interface StateBlendEntry3D {
    readonly clip: AnimationClip3D;
    /** Parameter value at which this clip plays alone. */
    readonly threshold: number;
}
/** A state to add: its clip or blend, whether it loops, its speed, and what it calls on entering and leaving. */
export interface StateOptions3D {
    /** A single clip, or omit it and give `blend`. */
    readonly clip?: AnimationClip3D;
    /** Blend neighbouring clips by a numeric parameter, with their phases kept in step. */
    readonly blend?: {
        readonly parameter: string;
        readonly clips: readonly StateBlendEntry3D[];
    };
    /** Repeat (default) or play once and hold the last frame. */
    readonly loop?: boolean;
    readonly speed?: number;
    readonly onEnter?: () => void;
    readonly onExit?: () => void;
}
/** A transition to add: from and to which state, how long it fades, its conditions, its exit time and whether it can be interrupted. */
export interface TransitionOptions3D {
    /** Source state, or '*' for any state. */
    readonly from: string;
    readonly to: string;
    /** Cross-fade length in seconds. */
    readonly duration?: number;
    /** Every condition must hold. With none, the transition needs an exit time. */
    readonly conditions?: readonly StateCondition3D[];
    /** Normalized play time of the source state (1 = one full pass) that must be reached first. */
    readonly exitTime?: number;
    /** Allow this transition to start while another fade is still running. Defaults to true. */
    readonly canInterrupt?: boolean;
}
/** Plays clips by state, moving between states when their conditions are met. */
export class AnimationStateMachine3D {
    #private;
    readonly mixer: AnimationMixer3D;
    /** Called after every state change, including forced ones. */
    onStateChange: ((from: string | undefined, to: string) => void) | undefined;
    constructor(mixer: AnimationMixer3D);
    /** Name of the active state; during a fade this is the state being faded in. */
    get current(): string | undefined;
    get isTransitioning(): boolean;
    /** Play time of the active state in passes of its duration. */
    get normalizedTime(): number;
    addState(name: string, options: StateOptions3D): this;
    addTransition(options: TransitionOptions3D): this;
    /** Run `callback` each time `state` passes `normalizedTime` (0 to 1 within one pass). */
    addEvent(state: string, normalizedTime: number, callback: () => void): this;
    set(parameter: string, value: StateParameter3D): this;
    get(parameter: string): StateParameter3D | undefined;
    /** Raise a one-shot flag; the first transition that tests it consumes it. */
    trigger(parameter: string): this;
    resetTrigger(parameter: string): this;
    /** Switch to `state` now, cross-fading over `duration` seconds. */
    play(state: string, duration?: number): this;
    private enter;
    private holds;
    private evaluate;
    private applyState;
    /** Evaluate transitions, advance fades and drive the mixer by `deltaSeconds`. */
    update(deltaSeconds: number): void;
}
/** Makes an animation state machine that drives a mixer. */
export function createAnimationStateMachine3D(mixer: AnimationMixer3D): AnimationStateMachine3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Jelly3D.d.ts' {
import { type CustomShader3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import type { RigidBody3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
/** How a jelly wobbles: its stiffness and damping, how far it squashes, how it reacts, and how it idles. */
export interface JellyOptions3D {
    /** How many times per second the shape swings back and forth after a knock. Defaults to 3.5. */
    readonly stiffness?: number;
    /** 0 swings forever, 1 settles without overshoot. Defaults to 0.22. */
    readonly damping?: number;
    /** Most the shape may flatten or lengthen, as a share of its size. Defaults to 0.4. */
    readonly squash?: number;
    /** How strongly a change of speed deforms the shape: flattening per metre per second. Defaults to 0.05. */
    readonly sensitivity?: number;
    /** How far the top trails behind a sudden move, in seconds of the speed change. Defaults to 0.035; 0 turns it off. */
    readonly wobble?: number;
    /** Height of the object in world units, measured along `up` from its base. Defaults to twice the bounding radius. */
    readonly height?: number;
    /** Offset from the target's origin to the point the shape is squashed about, as a share of the height below the origin. Defaults to 0.5: the base. */
    readonly base?: number;
    /** Direction that counts as up. Defaults to +Y. */
    readonly up?: readonly [number, number, number];
    /** A slow breathing motion while idle: its size as a share of the height. Defaults to 0. */
    readonly idle?: number;
    /** Breaths per second of the idle motion. Defaults to 0.8. */
    readonly idleRate?: number;
    /** Body whose speed drives the jelly. Without one, the speed is taken from how the target moves. */
    readonly body?: RigidBody3D;
}
/** The vertex hook a jelly drives. Its parameters start as "no change". */
export function createJellyShader3D(): CustomShader3D;
/**
 * Makes everything drawn under `target` behave like jelly. Each mesh gets its
 * own copy of its material carrying the jelly's vertex hook, so other objects
 * that shared the material are not affected; a material that already has a
 * shader hook is left as it is. Call update() once per frame.
 */
export class Jelly3D {
    #private;
    readonly target: Object3D;
    readonly shader: CustomShader3D;
    stiffness: number;
    damping: number;
    squash: number;
    sensitivity: number;
    wobble: number;
    height: number;
    base: number;
    idle: number;
    idleRate: number;
    body: RigidBody3D | undefined;
    /** Meshes whose material now carries the hook. */
    readonly meshes: Mesh3D[];
    constructor(target: Object3D, options?: JellyOptions3D);
    /** How flat the shape is along its squash line right now: positive when pressed, negative when stretched. */
    get amount(): number;
    /** The line the shape is squashed along, as a unit direction. */
    get axis(): ArrayLike<number>;
    /** How far the top currently trails, in world units. */
    get lag(): ArrayLike<number>;
    /**
     * Knock the jelly: `direction` is the way the blow travels, `strength` the
     * change of speed it stands for in metres per second.
     */
    impact(direction: ArrayLike<number>, strength: number): void;
    private kick;
    /** Advance the springs and hand the new shape to the shader. */
    update(deltaSeconds: number): void;
    /** Bring the shape back to rest at once. */
    reset(): void;
    private write;
    /** Where the shader puts a world-space point, for tests and for attaching things to the surface. */
    deform(out: Float32Array | Float64Array | number[], x: number, y: number, z: number): typeof out;
}
/** Makes an object squash, stretch and wobble like jelly as it moves. */
export function createJelly3D(target: Object3D, options?: JellyOptions3D): Jelly3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Ragdoll3D.d.ts' {
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import type { Joint3D, PhysicsWorld3D, RigidBody3D, ShapeDefinition3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
/** The most parts a ragdoll has. */
export const RAGDOLL3D_LIMITS: Readonly<{
    readonly maxParts: 64;
}>;
/** How a ragdoll part is joined to its parent: the joint's kind, axis and limits. */
export interface RagdollJoint3D {
    /** 'point' swings freely like a shoulder; 'hinge' bends one way like a knee. Defaults to 'point'. */
    readonly type?: 'point' | 'hinge';
    /** Direction in the bone's own frame: the hinge pin, or the direction a cone limit is measured around. Defaults to +Y. */
    readonly axis?: readonly [number, number, number];
    /** 'hinge': lowest and highest angle in radians from the pose at activation. */
    readonly limits?: readonly [number, number];
    /** 'point': the widest swing in radians from the pose at activation. */
    readonly coneLimit?: number;
}
/** One part of a ragdoll: its bone, shape and mass, its offset, its parent and its joint. */
export interface RagdollPart3D {
    /** The bone this part moves, or its name under the ragdoll's root. */
    readonly bone: Object3D | string;
    /** A sphere, capsule or box in world units. A capsule runs along the bone's local Y axis. */
    readonly shape: Extract<ShapeDefinition3D, {
        type: 'sphere' | 'capsule' | 'box';
    }>;
    readonly mass?: number;
    /** Center of the shape in the bone's local frame, in the bone's own units. Defaults to the bone's origin. */
    readonly offset?: readonly [number, number, number];
    /** Index of the part this one hangs from. Leave out for the part everything else hangs from; a parent comes before its children. */
    readonly parent?: number;
    /** How this part is attached to its parent, at this part's bone. */
    readonly joint?: RagdollJoint3D;
}
/** A ragdoll to make: its layers, friction, bounce and damping. */
export interface RagdollOptions3D {
    readonly layer?: number;
    readonly mask?: number;
    readonly friction?: number;
    readonly restitution?: number;
    readonly linearDamping?: number;
    readonly angularDamping?: number;
}
/**
 * Bodies and joints for a skeleton, created from the current pose by activate()
 * and removed again by deactivate(). While active, call update() after each
 * world.step() to move the bones with the bodies; bones that no part names
 * keep whatever pose they had, carried along by their parents.
 */
export class Ragdoll3D {
    #private;
    readonly world: PhysicsWorld3D;
    readonly root: Object3D;
    readonly options: RagdollOptions3D;
    /** One body per part while active, in the order the parts were given. */
    readonly bodies: RigidBody3D[];
    readonly joints: Joint3D[];
    constructor(physics: PhysicsWorld3D, root: Object3D, parts: readonly RagdollPart3D[], options?: RagdollOptions3D);
    get active(): boolean;
    get bones(): readonly Object3D[];
    /**
     * Go limp from the pose the skeleton is in now. `velocity` is the speed
     * every part starts with, such as the character's own; `spin` adds a turn
     * about the root part.
     */
    activate(velocity?: ArrayLike<number>, spin?: ArrayLike<number>): void;
    /** Remove the bodies and joints; the bones stay where the bodies left them. */
    deactivate(): void;
    /** Move each bone to its body. Call after world.step() while active. */
    update(): void;
    dispose(): void;
}
/** Makes a ragdoll of physics bodies that a skeleton follows. */
export function createRagdoll3D(world: PhysicsWorld3D, root: Object3D, parts: readonly RagdollPart3D[], options?: RagdollOptions3D): Ragdoll3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Vehicle3D.d.ts' {
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { type PhysicsWorld3D, type RigidBody3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
/** The most wheels a vehicle has. */
export const VEHICLE3D_LIMITS: Readonly<{
    readonly maxWheels: 16;
}>;
/** A wheel to add: where, its radius and suspension, whether it steers or drives, its grip and the node it turns. */
export interface WheelOptions3D {
    /** Where the suspension is attached, in the chassis's local frame. */
    readonly position: readonly [number, number, number];
    readonly radius?: number;
    /** Length of the suspension at rest, from the attachment to the wheel's center. Defaults to 0.3. */
    readonly restLength?: number;
    /** Most the suspension may shorten or lengthen from rest. Defaults to 0.2. */
    readonly travel?: number;
    /** Spring strength in force per unit of compression. Defaults to hold a quarter of the chassis at a third of the travel. */
    readonly stiffness?: number;
    /** Damper strength in force per unit of speed. Defaults to a firm ride for the stiffness. */
    readonly damping?: number;
    /** Turns with the steering. */
    readonly steered?: boolean;
    /** Pushes with the engine. */
    readonly driven?: boolean;
    /** Sideways and braking grip as a multiple of the load on the wheel. Defaults to 1.2. */
    readonly grip?: number;
    /** Node placed at the wheel's center and turned with it; give it to a mesh whose axle is its local X axis. */
    readonly node?: Object3D;
}
/** A vehicle to make: its wheels, its engine and brakes, its steering, its top speed and how it rolls. */
export interface VehicleOptions3D {
    readonly wheels: readonly WheelOptions3D[];
    /** Force the engine shares between the driven wheels at full throttle. */
    readonly engineForce?: number;
    /** Force the brakes share between all wheels at full brake. */
    readonly brakeForce?: number;
    /** Largest steering angle in radians. Defaults to 0.6. */
    readonly maxSteer?: number;
    /** Speed along the ground beyond which the engine stops pushing. Defaults to 40. */
    readonly topSpeed?: number;
    /**
     * How much of the tyres' sideways push tips the chassis: 1 applies it at the
     * road, where a real tyre pushes, and lets a tall car roll over in a hard turn;
     * 0 applies it level with the center of mass, so the car never leans. Defaults to 0.2.
     */
    readonly rollInfluence?: number;
    /** Bodies the wheels' rays may land on. Defaults to everything. */
    readonly mask?: number;
}
/** A wheel of a vehicle: its suspension and grip, and whether it touches the ground. */
export interface Wheel3D {
    readonly position: Float64Array;
    radius: number;
    restLength: number;
    travel: number;
    stiffness: number;
    damping: number;
    steered: boolean;
    driven: boolean;
    grip: number;
    node: Object3D | undefined;
    /** True when the wheel's ray reached the ground in the last update. */
    grounded: boolean;
    /** Present length of the suspension. */
    length: number;
    /** Load the wheel carried in the last update, as a force. */
    load: number;
    /** How far the wheel has rolled, in radians. */
    spin: number;
    /** Body under the wheel when grounded. */
    ground: RigidBody3D | undefined;
    /** World position of the contact patch when grounded. */
    readonly contact: Float64Array;
}
/**
 * Drives a chassis body on ray wheels. Set `throttle` (-1 to 1), `brake` (0
 * to 1) and `steering` (-1 to 1, positive turns left), then call update() once
 * before each world.step(). The chassis's local -Z is forward and +Y is up.
 */
export class Vehicle3D {
    readonly world: PhysicsWorld3D;
    readonly chassis: RigidBody3D;
    readonly wheels: Wheel3D[];
    engineForce: number;
    brakeForce: number;
    maxSteer: number;
    topSpeed: number;
    rollInfluence: number;
    mask: number;
    throttle: number;
    brake: number;
    steering: number;
    /** Speed along the chassis's forward direction after the last update; negative in reverse. */
    speed: number;
    constructor(world: PhysicsWorld3D, chassis: RigidBody3D, options: VehicleOptions3D);
    /** Number of wheels on the ground after the last update. */
    get groundedWheels(): number;
    /** Apply suspension, engine, brakes and tyre grip for the coming step of `deltaSeconds`. */
    update(deltaSeconds: number): void;
}
/** Makes a vehicle of wheels on raycast suspension under a chassis body. */
export function createVehicle3D(world: PhysicsWorld3D, chassis: RigidBody3D, options: VehicleOptions3D): Vehicle3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Cloth3D.d.ts' {
import type { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { RigidBody3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
/** The most points and colliders cloth and ropes hold. */
export const CLOTH3D_LIMITS: Readonly<{
    readonly maxPoints: 16384;
    readonly maxColliders: 32;
}>;
/** How a strand of points behaves: its gravity, damping, iterations, thickness, and what it collides with. */
export interface StrandOptions3D {
    /** Pull on every point, as an acceleration. Defaults to 9.81 downward. */
    readonly gravity?: readonly [number, number, number];
    /** Share of a point's speed lost per second to the air. Defaults to 0.6. */
    readonly damping?: number;
    /** Passes over the links per update; more keeps them closer to their lengths. Defaults to 8. */
    readonly iterations?: number;
    /** Distance kept between a point and a collider's surface. */
    readonly thickness?: number;
    /** Spheres, capsules, boxes and planes the points stay out of. Other shapes are ignored. */
    readonly colliders?: readonly RigidBody3D[];
    /** Share of a point's sliding speed lost where it touches a collider. Defaults to 0.3. */
    readonly friction?: number;
}
/** Points and links shared by ropes and cloth. */
class Strands3D {
    #private;
    /** World positions, three numbers per point. Read them freely; write through setPoint(). */
    readonly points: Float32Array;
    readonly gravity: Float32Array<ArrayBuffer>;
    /** A steady push on every free point, as an acceleration: wind. */
    readonly wind: Float32Array<ArrayBuffer>;
    damping: number;
    iterations: number;
    thickness: number;
    friction: number;
    readonly colliders: RigidBody3D[];
    constructor(count: number, options: StrandOptions3D);
    get pointCount(): number;
    get linkCount(): number;
    /** @internal Place a point and forget its motion. */
    protected place(index: number, x: number, y: number, z: number): void;
    /** @internal Join two points at the distance they are apart now. */
    protected link(a: number, b: number): void;
    private check;
    /** Move a point and stop it; a pinned point is held at the new place. */
    setPoint(index: number, x: number, y: number, z: number): void;
    /**
     * Hold a point where it is now. With a body, the point keeps its place on
     * that body and follows it as the body moves and turns. The pin is one-way:
     * the cloth or rope follows the body and never pulls on it, so a tarp on a
     * truck does not slow the truck.
     */
    pinPoint(index: number, body?: RigidBody3D): void;
    unpinPoint(index: number): void;
    isPinned(index: number): boolean;
    /** @internal Advance the points by one update. */
    protected advance(deltaSeconds: number): void;
    private collide;
}
/** A rope to make: from where to where, in how many segments, how slack, and which ends are pinned. */
export interface RopeOptions3D extends StrandOptions3D {
    readonly start: readonly [number, number, number];
    readonly end: readonly [number, number, number];
    /** Number of links. Defaults to 16. */
    readonly segments?: number;
    /**
     * Extra length as a share of the straight distance between its ends, so the rope hangs in a curve: 0 is taut, 0.01
     * barely sags, 0.1 is a tenth longer, 0.33 hangs loose. It is not a multiple of the length: 1 is a rope twice as long
     * as the gap, which folds on itself. Defaults to 0.
     */
    readonly slack?: number;
    /** Hold the first or the last point in place, or on a body. Both ends are free unless pinned. */
    readonly pinStart?: boolean | RigidBody3D;
    readonly pinEnd?: boolean | RigidBody3D;
}
/** A rope or cable. Call update() once per frame, after the bodies it is pinned to have moved. */
export class Rope3D extends Strands3D {
    #private;
    readonly segments: number;
    /** Total length along the links at rest. */
    readonly length: number;
    constructor(options: RopeOptions3D);
    /**
     * A tube along the rope, rebuilt by update(). `radius` is its thickness and
     * `sides` the number of faces around it.
     */
    createMesh(material: Material3D, radius?: number, sides?: number): Mesh3D;
    get mesh(): Mesh3D | undefined;
    update(deltaSeconds: number): void;
    private rebuild;
}
/** A cloth to make: its columns and rows, where it starts and which way it spreads, and how stiff it is. */
export interface ClothOptions3D extends StrandOptions3D {
    /** Number of points across and down; at least two each. */
    readonly columns: number;
    readonly rows: number;
    /** World position of the first point of the first row. */
    readonly origin: readonly [number, number, number];
    /**
     * Vectors along a whole row and down a whole column: the width and the height of the sheet, not the gap between two
     * points. A tarp 3 wide and 2 deep is `right: [3, 0, 0]`, `down: [0, -2, 0]`, whatever its columns and rows.
     */
    readonly right: readonly [number, number, number];
    readonly down: readonly [number, number, number];
    /** Add links that skip a point, which makes the cloth resist folding. Defaults to true. */
    readonly stiff?: boolean;
}
/** A rectangular sheet. Call update() once per frame, after the bodies it is pinned to have moved. */
export class Cloth3D extends Strands3D {
    #private;
    readonly columns: number;
    readonly rows: number;
    constructor(options: ClothOptions3D);
    /** Index of the point at a column and row. */
    indexOf(column: number, row: number): number;
    /** Hold the point at a column and row where it is, or on a body. */
    pin(column: number, row: number, body?: RigidBody3D): void;
    unpin(column: number, row: number): void;
    /** A mesh of the sheet, rebuilt by update(). Draw it with a double-sided material to see both faces. */
    createMesh(material: Material3D): Mesh3D;
    get mesh(): Mesh3D | undefined;
    update(deltaSeconds: number): void;
    private rebuild;
}
/** Makes a rope of points that hangs and swings. */
export function createRope3D(options: RopeOptions3D): Rope3D;
/** Makes a sheet of cloth that hangs, folds and blows. */
export function createCloth3D(options: ClothOptions3D): Cloth3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsRemote3D.d.ts' {
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { PhysicsWorld3D, type BodyType3D, type JointType3D, type PhysicsWorldOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Physics3D.d.ts';
/** A Worker, a worker's global scope, a MessagePort: anything that posts and receives messages. */
export interface PhysicsPort3D {
    postMessage(message: unknown, transfer?: never): void;
    addEventListener(type: 'message', listener: (event: {
        readonly data: unknown;
    }) => void): void;
    removeEventListener(type: 'message', listener: (event: {
        readonly data: unknown;
    }) => void): void;
    /** A MessagePort delivers nothing until it is started; workers have no such step. */
    start?(): void;
}
/** Shapes that can be described in a message. A convex hull is given by its corner points. */
export type RemoteShape3D = {
    readonly type: 'sphere';
    readonly radius: number;
} | {
    readonly type: 'box';
    readonly halfExtents: readonly [number, number, number];
} | {
    readonly type: 'capsule';
    readonly radius: number;
    readonly halfHeight: number;
} | {
    readonly type: 'plane';
} | {
    readonly type: 'convex';
    readonly points: readonly number[];
} | {
    readonly type: 'compound';
    readonly children: readonly {
        readonly shape: Exclude<RemoteShape3D, {
            type: 'plane' | 'compound';
        }>;
        readonly position?: readonly [number, number, number];
        readonly quaternion?: readonly [number, number, number, number];
    }[];
};
/** A body to add to a physics world in a worker. */
export interface RemoteBodyOptions3D {
    readonly type?: BodyType3D;
    readonly shape: RemoteShape3D;
    readonly mass?: number;
    readonly position?: readonly [number, number, number];
    readonly quaternion?: readonly [number, number, number, number];
    readonly restitution?: number;
    readonly friction?: number;
    readonly linearDamping?: number;
    readonly angularDamping?: number;
    readonly isTrigger?: boolean;
    readonly layer?: number;
    readonly mask?: number;
    readonly fixedRotation?: boolean;
    readonly continuous?: boolean;
    /** Scene node moved to the body by update(). It stays on this side; it is not sent. */
    readonly node?: Object3D;
    readonly userData?: unknown;
}
/** A joint to add to a physics world in a worker. */
export interface RemoteJointOptions3D {
    readonly type: JointType3D;
    readonly bodyA: RemoteBody3D;
    readonly bodyB?: RemoteBody3D;
    readonly anchor?: readonly [number, number, number];
    readonly anchorB?: readonly [number, number, number];
    readonly axis?: readonly [number, number, number];
    readonly limits?: readonly [number, number];
    readonly motorSpeed?: number;
    readonly maxMotorTorque?: number;
    readonly maxMotorForce?: number;
    readonly coneLimit?: number;
    readonly length?: number;
    readonly rope?: boolean;
    readonly stiffness?: number;
    readonly damping?: number;
    readonly collideConnected?: boolean;
}
/** What a ray hit in a physics world in a worker. */
export interface RemoteRaycastHit3D {
    readonly body: RemoteBody3D;
    readonly distance: number;
    readonly point: readonly [number, number, number];
    readonly normal: readonly [number, number, number];
}
const ownsBody: unique symbol;
/**
 * Run a physics world on this end of a port and answer the messages of a
 * PhysicsClient3D. In a worker this is the whole script:
 *     import {servePhysics3D} from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/index.d.ts';
 *     servePhysics3D(self);
 * Returns the world, for a host that wants to add to it directly.
 */
export function servePhysics3D(port: PhysicsPort3D, options?: PhysicsWorldOptions3D): PhysicsWorld3D;
/** The page's stand-in for a body that lives behind the port. */
export class RemoteBody3D {
    #private;
    readonly id: number;
    readonly type: BodyType3D;
    /** Where the body was after the latest step this side has heard of. */
    readonly position: Float32Array<ArrayBuffer>;
    readonly quaternion: Float32Array<ArrayBuffer>;
    /** @internal Where it was the step before, for blending between the two. */
    readonly previous: Float32Array<ArrayBuffer>;
    isSleeping: boolean;
    node: Object3D | undefined;
    userData: unknown;
    /** @internal */
    constructor(client: PhysicsClient3D, id: number, options: RemoteBodyOptions3D);
    get removed(): boolean;
    private send;
    /** Move the body there at once; this side shows it there straight away. */
    setPosition(x: number, y: number, z: number): this;
    setQuaternion(x: number, y: number, z: number, w: number): this;
    setLinearVelocity(x: number, y: number, z: number): this;
    setAngularVelocity(x: number, y: number, z: number): this;
    applyImpulse(x: number, y: number, z: number, point?: ArrayLike<number>): void;
    /** A force for the next step only, as with a local body. */
    applyForce(x: number, y: number, z: number): void;
    remove(): void;
}
/** A joint of a physics world in a worker; remove it to take it out. */
export class RemoteJoint3D {
    #private;
    readonly id: number;
    /** @internal */
    constructor(client: PhysicsClient3D, id: number);
    remove(): void;
}
/**
 * The page's end of a remote physics world. Create bodies and joints as with a
 * local world, call step() once per frame, and update() to place the nodes.
 * Positions arrive a moment after they are asked for, so what is shown trails
 * the simulation by about one step; update(alpha) blends the last two steps
 * to hide the difference between the step rate and the frame rate.
 */
export class PhysicsClient3D {
    #private;
    /** Steps asked for and not yet answered. */
    get pending(): number;
    /** Number of the latest step whose result has arrived. */
    get frame(): number;
    onContactBegin: ((a: RemoteBody3D, b: RemoteBody3D) => void) | undefined;
    onContactEnd: ((a: RemoteBody3D, b: RemoteBody3D) => void) | undefined;
    /** Called when the other end could not carry out a request. */
    onError: ((message: string, about: string) => void) | undefined;
    /** Called after the result of a step has been taken in. */
    onStep: ((frame: number) => void) | undefined;
    constructor(port: PhysicsPort3D, options?: PhysicsWorldOptions3D);
    get bodies(): IterableIterator<RemoteBody3D>;
    /** @internal */ post(message: Record<string, unknown>): void;
    [ownsBody](body: unknown): body is RemoteBody3D;
    /** @internal */ forget(body: RemoteBody3D): void;
    createBody(options: RemoteBodyOptions3D): RemoteBody3D;
    createJoint(options: RemoteJointOptions3D): RemoteJoint3D;
    setGravity(x: number, y: number, z: number): void;
    /**
     * Ask for the world to advance. If `maxPending` earlier steps are still
     * unanswered the request is not sent and false is returned, so a slow
     * worker falls behind in time instead of piling up work.
     */
    step(deltaSeconds: number, maxPending?: number): boolean;
    /** The nearest solid body on a ray, as the world stands when the request arrives. */
    raycast(origin: ArrayLike<number>, direction: ArrayLike<number>, maxDistance?: number, mask?: number): Promise<RemoteRaycastHit3D | undefined>;
    private receive;
    /**
     * Place every body's node. `alpha` runs from 0, the step before last, to 1,
     * the latest step; pass how far the frame is between two steps to smooth
     * motion when frames and steps do not line up.
     */
    update(alpha?: number): void;
    /** Stop listening and answer every waiting ray with nothing. The worker itself is the caller's to end. */
    dispose(): void;
}
/** Connects to a physics world run in a worker, through a message port. */
export function connectPhysics3D(port: PhysicsPort3D, options?: PhysicsWorldOptions3D): PhysicsClient3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/geometries3D.d.ts' {
import { Curve3D, Shape3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Curves3D.d.ts';
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
/** A circle to make: its radius, segments and arc. */
export interface CircleGeometryOptions3D {
    readonly radius?: number;
    readonly segments?: number;
    readonly thetaStart?: number;
    readonly thetaLength?: number;
}
/** Flat disc or sector in the XY plane, facing +Z. */
export function createCircleGeometry3D(options?: CircleGeometryOptions3D): Geometry3D;
/** A ring to make: its inner and outer radius, segments and arc. */
export interface RingGeometryOptions3D {
    readonly innerRadius?: number;
    readonly outerRadius?: number;
    readonly thetaSegments?: number;
    readonly phiSegments?: number;
    readonly thetaStart?: number;
    readonly thetaLength?: number;
}
/** Flat ring in the XY plane, facing +Z. An inner radius of 0 gives a disc. */
export function createRingGeometry3D(options?: RingGeometryOptions3D): Geometry3D;
/** A torus knot to make: its radius and tube, segments, and its windings p and q. */
export interface TorusKnotGeometryOptions3D {
    readonly radius?: number;
    readonly tube?: number;
    readonly tubularSegments?: number;
    readonly radialSegments?: number;
    /** Windings around the axis of symmetry and around the inside of the torus; coprime values give a knot. */
    readonly p?: number;
    readonly q?: number;
}
/** Makes a torus knot. */
export function createTorusKnotGeometry3D(options?: TorusKnotGeometryOptions3D): Geometry3D;
/**
 * Project a convex solid's triangles onto a sphere, subdividing each `detail`
 * times. Vertices are not shared, so the result is faceted unless
 * `smooth` is set, which uses the sphere normal.
 */
export function createPolyhedronGeometry3D(vertices: ArrayLike<number>, indices: ArrayLike<number>, options?: {
    readonly radius?: number;
    readonly detail?: number;
    readonly smooth?: boolean;
}): Geometry3D;
/** A regular solid to make: its radius, how often it is subdivided, and whether it is smooth. */
export interface PolyhedronOptions3D {
    readonly radius?: number;
    readonly detail?: number;
    readonly smooth?: boolean;
}
/** Makes a tetrahedron. */
export function createTetrahedronGeometry3D(options?: PolyhedronOptions3D): Geometry3D;
/** Makes an octahedron. */
export function createOctahedronGeometry3D(options?: PolyhedronOptions3D): Geometry3D;
/** Makes an icosahedron. */
export function createIcosahedronGeometry3D(options?: PolyhedronOptions3D): Geometry3D;
/** Makes a dodecahedron. */
export function createDodecahedronGeometry3D(options?: PolyhedronOptions3D): Geometry3D;
/** A lathe to make: its segments and the arc it turns through. */
export interface LatheGeometryOptions3D {
    readonly segments?: number;
    readonly phiStart?: number;
    readonly phiLength?: number;
}
/** Revolve a profile of [x, y] points (x is the distance from the Y axis) around Y. */
export function createLatheGeometry3D(profile: readonly (readonly [number, number])[], options?: LatheGeometryOptions3D): Geometry3D;
/** A tube to make along a curve: its segments, radius and whether it closes. */
export interface TubeGeometryOptions3D {
    readonly tubularSegments?: number;
    readonly radius?: number;
    readonly radialSegments?: number;
    readonly closed?: boolean;
}
/** Sweep a circle along a curve, using twist-free frames. */
export function createTubeGeometry3D(curve: Curve3D, options?: TubeGeometryOptions3D): Geometry3D;
/** Fill one or more outlines in the XY plane, facing +Z. UVs equal the XY coordinates. */
export function createShapeGeometry3D(shapes: Shape3D | readonly Shape3D[]): Geometry3D;
/** An extrusion to make: how deep, in how many steps, and along which path. */
export interface ExtrudeGeometryOptions3D {
    /** Thickness along +Z. Ignored when `path` is given. */
    readonly depth?: number;
    /** Subdivisions along the extrusion. */
    readonly steps?: number;
    /** Sweep the outline along this curve instead of straight along Z. */
    readonly path?: Curve3D;
}
/**
 * Give an outline thickness. The result has two material groups: 0 for the
 * front and back caps, 1 for the side walls. Edges are sharp; bevels are not
 * generated.
 */
export function createExtrudeGeometry3D(shapes: Shape3D | readonly Shape3D[], options?: ExtrudeGeometryOptions3D): Geometry3D;
/** Line segments for every triangle edge, each drawn once. */
export function createWireframeGeometry3D(geometry: Geometry3D): Geometry3D;
/**
 * Line segments for outline and crease edges only: edges with one face, or
 * whose two faces meet at more than `thresholdAngle` radians.
 */
export function createEdgesGeometry3D(geometry: Geometry3D, thresholdAngle?: number): Geometry3D;
/** Copy with every triangle owning its vertices, as needed for per-face data. */
export function toNonIndexedGeometry3D(geometry: Geometry3D): Geometry3D;
/**
 * Join geometries that share the same attribute set into one. With
 * `useGroups`, each input becomes a material group in order.
 */
export function mergeGeometries3D(geometries: readonly Geometry3D[], useGroups?: boolean): Geometry3D;
/** Weld vertices whose every attribute matches within `tolerance`, producing an indexed geometry. */
export function mergeVertices3D(geometry: Geometry3D, tolerance?: number): Geometry3D;
/** Bake a 4x4 transform into positions, normals and tangents, in place. */
export function transformGeometry3D(geometry: Geometry3D, matrix: ArrayLike<number>): Geometry3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/debug3D.d.ts' {
import { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { Light3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Light3D.d.ts';
import type { ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Bone3D, Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/**
 * World-space bounds of an object and its descendants as
 * [minX, minY, minZ, maxX, maxY, maxZ]. Empty (min > max) when nothing has geometry.
 */
export function computeObjectBounds3D(object: Object3D, out?: Float32Array): Float32Array;
/** Shared base: a line mesh whose vertices are rewritten by update(). */
export abstract class LineHelper3D extends Mesh3D {
    #private;
    protected readonly positions: Float32Array;
    constructor(segments: number, color: ColorInput3D, name: string);
    /** Recompute the lines from the subject's current state. */
    abstract update(): void;
    protected segment(index: number, a: ArrayLike<number>, b: ArrayLike<number>): void;
    protected commit(): void;
    /** Release the helper's own geometry and material. */
    dispose(): void;
}
/** Wire box around an object's world bounds. */
export class BoxHelper3D extends LineHelper3D {
    #private;
    readonly target: Object3D;
    constructor(target: Object3D, color?: ColorInput3D);
    update(): void;
}
/** Arrow from `origin` along `direction`; change them and call update(). */
export class ArrowHelper3D extends LineHelper3D {
    readonly origin: Float32Array<ArrayBuffer>;
    readonly direction: Float32Array<ArrayBuffer>;
    length: number;
    constructor(direction: ArrayLike<number>, origin?: ArrayLike<number>, length?: number, color?: ColorInput3D);
    update(): void;
}
/** Outline of a camera's view volume. */
export class CameraHelper3D extends LineHelper3D {
    readonly camera: Camera3D;
    constructor(camera: Camera3D, color?: ColorInput3D);
    update(): void;
}
/** Shows where a light is and where it points: a ray for directional, a cone for spot, a range sphere for point lights. */
export class LightHelper3D extends LineHelper3D {
    readonly light: Light3D;
    /** Drawn size for lights without a range. */
    size: number;
    constructor(light: Light3D, size?: number, color?: ColorInput3D);
    update(): void;
}
/** A line from every bone to its parent bone. */
export class SkeletonHelper3D extends LineHelper3D {
    readonly root: Object3D;
    readonly bones: readonly Bone3D[];
    constructor(root: Object3D, color?: ColorInput3D);
    update(): void;
}
/** Makes lines that show an object's bounding box. */
export function createBoxHelper3D(target: Object3D, color?: ColorInput3D): BoxHelper3D;
/** Makes an arrow from a point in a direction. */
export function createArrowHelper3D(direction: ArrayLike<number>, origin?: ArrayLike<number>, length?: number, color?: ColorInput3D): ArrowHelper3D;
/** Makes lines that show what a camera sees. */
export function createCameraHelper3D(camera: Camera3D, color?: ColorInput3D): CameraHelper3D;
/** Makes lines that show where a light is and where it shines. */
export function createLightHelper3D(light: Light3D, size?: number, color?: ColorInput3D): LightHelper3D;
/** Makes lines that show the bones of a skeleton. */
export function createSkeletonHelper3D(root: Object3D, color?: ColorInput3D): SkeletonHelper3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Hdr3D.d.ts' {
import { CubeTexture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import type { TexturePixels3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/** The largest HDR image read. */
export const HDR3D_LIMITS: Readonly<{
    readonly maxEdge: 16384;
    readonly maxPixels: 67108864;
}>;
/** Linear RGB floats, three per pixel, top row first. */
export interface HdrImage3D {
    readonly width: number;
    readonly height: number;
    readonly data: Float32Array;
}
/** Decode a Radiance .hdr file (flat or run-length encoded, -Y +X orientation). */
export function parseRgbe3D(bytes: Uint8Array): HdrImage3D;
/** How an equirectangular image is turned into a cube: its size, exposure and brightest value. */
export interface EquirectOptions3D {
    /** Edge of each cube face in texels. */
    readonly size?: number;
    /** Multiplier applied to linear values before they are stored. */
    readonly exposure?: number;
    /**
     * Largest linear value kept. Brighter texels are compressed toward it, so
     * a very bright sun does not clip to a hard white disc.
     */
    readonly maxValue?: number;
}
/**
 * Build a cube texture from an equirectangular panorama. The source is either
 * linear floats (three per pixel, as parseRgbe3D returns) or sRGB bytes (four
 * per pixel). Faces are stored as 8-bit sRGB after exposure and soft
 * compression of highlights.
 */
export function createCubeTextureFromEquirect3D(image: HdrImage3D | TexturePixels3D, options?: EquirectOptions3D): CubeTexture3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Batch3D.d.ts' {
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import type { ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
/** The most items, vertices and line points a batch holds. */
export const BATCH3D_LIMITS: Readonly<{
    readonly maxItems: 65536;
    readonly maxVertices: 4194304;
    readonly maxLinePoints: 65536;
}>;
/**
 * Many geometries drawn as one mesh with one material and one draw call.
 * Each added geometry keeps its own transform, visibility and tint, which
 * can change afterwards; the combined buffers are rebuilt only when something
 * did. Best for props that move rarely, since a change rewrites the batch.
 */
export class BatchedMesh3D extends Mesh3D {
    #private;
    constructor(material: Material3D);
    /** Number of geometries added and not deleted. */
    get itemCount(): number;
    /** Add a triangle geometry and return its id within this batch. The geometry itself is copied. */
    addGeometry(geometry: Geometry3D, matrix?: ArrayLike<number>): number;
    private checkedMatrix;
    private item;
    setMatrixAt(id: number, matrix: ArrayLike<number>): this;
    getMatrixAt(id: number, out?: Float32Array): Float32Array;
    setVisibleAt(id: number, visible: boolean): this;
    getVisibleAt(id: number): boolean;
    /** Tint one item through vertex colors; the material needs `vertexColors` enabled. */
    setColorAt(id: number, r: number, g: number, b: number): this;
    /** Remove an item. Its id is not reused. */
    deleteGeometry(id: number): this;
    /** Rebuild the combined buffers now instead of at the next frame. */
    flush(): void;
    beforeRender(): void;
    /** Release the combined geometry. The material stays with its owner. */
    dispose(): void;
}
/** A thick line to make: its width, whether that width is in screen pixels, its color and whether it closes. */
export interface FatLineOptions3D {
    /** Width in world units, or in pixels when `screenSpace` is set. */
    readonly width?: number;
    /** Keep a constant width on screen; set `resolutionHeight` to the output height in pixels. */
    readonly screenSpace?: boolean;
    readonly color?: ColorInput3D;
    /** Join the last point back to the first. */
    readonly closed?: boolean;
}
/**
 * A polyline drawn as a ribbon of triangles that turns to face the camera,
 * so it can be wider than the one pixel that plain lines allow. Give points
 * in the line's local space; call setPoints() to change them.
 */
export class FatLine3D extends Mesh3D {
    #private;
    width: number;
    screenSpace: boolean;
    /** Output height in pixels, used to convert a pixel width to world units. */
    resolutionHeight: number;
    closed: boolean;
    constructor(points: ArrayLike<number> | readonly ArrayLike<number>[], options?: FatLineOptions3D);
    /** Replace the points: a flat [x, y, z, ...] array or a list of [x, y, z]. */
    setPoints(points: ArrayLike<number> | readonly ArrayLike<number>[]): this;
    /** Rebuild the ribbon so it faces `camera`. The render list calls this each frame. */
    beforeRender(camera: Camera3D): void;
    /** Release the line's own geometry and material. */
    dispose(): void;
}
/** Makes a mesh that draws many geometries with one material in one draw. */
export function createBatchedMesh3D(material: Material3D): BatchedMesh3D;
/** Makes a line of a given thickness through points. */
export function createFatLine3D(points: ArrayLike<number> | readonly ArrayLike<number>[], options?: FatLineOptions3D): FatLine3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Meshopt3D.d.ts' {
/** What meshopt data encodes: vertex attributes, triangles or indices. */
export type MeshoptMode3D = 'ATTRIBUTES' | 'TRIANGLES' | 'INDICES';
/** The filter meshopt data was encoded with. */
export type MeshoptFilter3D = 'NONE' | 'OCTAHEDRAL' | 'QUATERNION' | 'EXPONENTIAL';
/** The largest stride and count of meshopt data. */
export const MESHOPT3D_LIMITS: Readonly<{
    readonly maxStride: 256;
    readonly maxElements: 268435456;
}>;
/**
 * Decode one EXT_meshopt_compression buffer view. `count` elements of
 * `stride` bytes are returned; for the two index modes the stride is 2 or 4.
 */
export function decodeMeshopt3D(source: Uint8Array, count: number, stride: number, mode: MeshoptMode3D, filter?: MeshoptFilter3D): Uint8Array;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Compression3D.d.ts' {
/** The most bytes a decompression gives. */
export const COMPRESSION3D_LIMITS: Readonly<{
    readonly maxOutputBytes: 536870912;
}>;
/**
 * Decompress a zlib stream, or a bare deflate stream when `raw` is set.
 * `sizeHint` is the expected output length when known.
 */
export function inflate3D(source: Uint8Array, options?: {
    readonly raw?: boolean;
    readonly sizeHint?: number;
    readonly maxBytes?: number;
}): Uint8Array;
/**
 * Decompress Zstandard data: one or more frames, including skippable ones.
 * Frames that need a dictionary are refused.
 */
export function decompressZstd3D(source: Uint8Array, options?: {
    readonly sizeHint?: number;
    readonly maxBytes?: number;
}): Uint8Array;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/decoders3D.d.ts' {
import type { GltfDracoRequest3D, GltfDracoResult3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Gltf3D.d.ts';
import type { Ktx2Info3D, Ktx2Result3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Ktx23D.d.ts';
import type { CompressedFormat3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
type Opaque = Record<string, unknown>;
/** The parts of an initialized Draco decoder module (`await DracoDecoderModule()`) this adapter calls. */
export interface DracoModule3D {
    readonly Decoder: new () => Opaque;
    readonly DecoderBuffer: new () => Opaque;
    readonly Mesh: new () => Opaque;
    readonly TRIANGULAR_MESH: number;
    readonly DT_INT8: number;
    readonly DT_UINT8: number;
    readonly DT_INT16: number;
    readonly DT_UINT16: number;
    readonly DT_INT32: number;
    readonly DT_UINT32: number;
    readonly DT_FLOAT32: number;
    readonly HEAPU8: Uint8Array;
    _malloc(bytes: number): number;
    _free(pointer: number): void;
    destroy(object: Opaque): void;
}
/**
 * Turn an initialized Draco decoder module into the `decodeDraco` option of
 * the glTF loader. Only triangle meshes are decoded, as the glTF extension
 * requires.
 */
export function createDracoDecoder3D(draco: DracoModule3D): (request: GltfDracoRequest3D) => GltfDracoResult3D;
/** The parts of an initialized Basis Universal transcoder module (`await BASIS()`) this adapter calls. */
export interface BasisModule3D {
    initializeBasis(): void;
    readonly KTX2File: new (data: Uint8Array) => Opaque;
}
/**
 * Turn an initialized Basis Universal transcoder module into the
 * `transcodeKtx2` option. `supports` reports which compressed formats the
 * device can sample (pass `format => renderer.supportsCompressedFormat(format)`);
 * the best available one is chosen, with plain RGBA as the fallback.
 */
export function createBasisTranscoder3D(basis: BasisModule3D, supports: (format: CompressedFormat3D) => boolean): (info: Ktx2Info3D) => Ktx2Result3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Navigation3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { HeightField3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Terrain3D.d.ts';
/** The most triangles, agents and grid cells navigation holds. */
export const NAVIGATION3D_LIMITS: Readonly<{
    readonly maxTriangles: 1048576;
    readonly maxAgents: 4096;
    readonly maxGridCells: 16777216;
    readonly maxCellReferences: 8388608;
}>;
/** A point on a navigation mesh as x, y and z. */
export type NavPoint3D = [number, number, number];
/** A navigation mesh to make: the steepest walkable slope, and how close vertices are welded. */
export interface NavMeshOptions3D {
    /** Steepest walkable slope in radians. Defaults to 45 degrees. */
    readonly slopeLimit?: number;
    /** Corners closer than this are treated as one, which joins triangles that only touch. Defaults to 0.001. */
    readonly weldTolerance?: number;
    /** From a height field only: where its centre is in the world, `[x, z]`. Defaults to `[0, 0]`. */
    readonly center?: readonly [number, number];
    /** From a height field only: the world rectangle to cover, `{ x, z, width, depth }` from its -X, -Z corner. Defaults to the whole field. */
    readonly region?: {
        readonly x: number;
        readonly z: number;
        readonly width: number;
        readonly depth: number;
    };
    /** From a height field only: the size of a cell of the mesh, in world units. Defaults to the field's own cell. */
    readonly cellSize?: number;
    /** From a height field only: circles `{ x, z, radius }` in the world left out, around rocks, trees and posts. */
    readonly holes?: readonly {
        readonly x: number;
        readonly z: number;
        readonly radius: number;
    }[];
    /** From a height field only: ground lower than this is left out, as under water. */
    readonly minHeight?: number;
}
/** Where a point is on a navigation mesh: its triangle and the point itself. */
export interface NavLocation3D {
    /** Index of the triangle the point lies on. */
    readonly triangle: number;
    readonly point: NavPoint3D;
}
/** How a path is found: the agent's radius, whether it follows the ground, and how far its ends may snap. */
export interface NavPathOptions3D {
    /** Keeps the path this far from the mesh edges at corners, and rules out gaps narrower than twice this. */
    readonly agentRadius?: number;
    /** Add a point wherever the path crosses from one triangle to the next, so it follows slopes. Defaults to false. */
    readonly followSurface?: boolean;
    /** How far the start and end may lie from the mesh. Defaults to 2. */
    readonly snapDistance?: number;
}
/** A path found on a navigation mesh: its points, whether it reaches the goal, and its length. */
export interface NavPath3D {
    readonly points: NavPoint3D[];
    /** False when the end could not be reached and the path stops at the closest reachable place. */
    readonly complete: boolean;
    /** Length of the path. */
    readonly length: number;
}
/** The walkable surface of a level: find paths, nearest points and ray hits on it, and set the cost of its areas. */
export class NavMesh3D {
    #private;
    /** Welded corner positions, three floats each. */
    readonly vertices: Float32Array;
    /** Corner indices, three per triangle, counter-clockwise seen from above. */
    readonly triangles: Uint32Array;
    /** For each triangle edge (corner i to corner i + 1), the triangle on the other side or -1. */
    readonly neighbors: Int32Array;
    readonly triangleCount: number;
    /** Connected region of each triangle; two points can reach each other only within one region. */
    readonly regions: Int32Array;
    /** @param positions Triangle corners in world space; @param indices three per triangle, or none for a plain list. */
    constructor(positions: ArrayLike<number>, indices: ArrayLike<number> | undefined, options?: NavMeshOptions3D);
    private column;
    private row;
    /** Travel cost multiplier of a triangle (mud, shallow water); 1 by default. */
    setCost(triangle: number, cost: number): void;
    /** Close or reopen a triangle, as for a door or a collapsed bridge. Paths and movement avoid closed triangles. */
    setEnabled(triangle: number, enabled: boolean): void;
    isEnabled(triangle: number): boolean;
    private checked;
    /** Middle of a triangle. */
    center(triangle: number, out?: NavPoint3D): NavPoint3D;
    /** Closest point of one triangle to a point, written to `out`; returns the squared distance. */
    private closestOn;
    /** Nearest place on the open part of the mesh within `maxDistance`, or undefined. */
    findNearest(point: ArrayLike<number>, maxDistance?: number): NavLocation3D | undefined;
    /** Height of a triangle's plane at a ground position. */
    private heightAt;
    /** True when the two places can reach each other across open triangles. */
    isReachable(a: NavLocation3D, b: NavLocation3D): boolean;
    /** A* over triangles. Returns the chain of triangles from start to the end, or to the open triangle nearest the end. */
    private search;
    /**
     * Cost-guided walkable path between two points. The points are snapped onto
     * the mesh first; undefined is returned when either lies too far from it.
     */
    findPath(start: ArrayLike<number>, end: ArrayLike<number>, options?: NavPathOptions3D): NavPath3D | undefined;
    /**
     * Walk from a place toward a ground position, staying on open triangles
     * and sliding along the mesh edge when the way is blocked. `blocked`
     * tells whether an edge stopped the move.
     */
    moveAlong(from: NavLocation3D, x: number, z: number): NavLocation3D & {
        readonly blocked: boolean;
    };
    /** True when an agent of the given radius can walk straight from a place to a point. */
    private clearWalk;
    /**
     * Line of sight along the ground: how far a straight walk from a place
     * toward a ground position gets, as a share from 0 to 1. A value of 1
     * means nothing is in the way. When `crossings` is given, the points
     * where the walk passes from one triangle to the next are appended to it.
     */
    raycast(from: NavLocation3D, x: number, z: number, crossings?: NavPoint3D[]): number;
    private trace;
    /** A place chosen evenly over the open area; pass a random function for repeatable results. */
    randomPoint(random?: () => number): NavLocation3D;
    /** Line geometry of every triangle edge, for drawing the mesh while tuning a level. */
    createDebugGeometry(lift?: number): Geometry3D;
}
/**
 * Build a navigation mesh from level geometry: a geometry, or an object whose
 * meshes are merged with their world transforms. Faces steeper than
 * `slopeLimit` and faces pointing down are left out.
 */
export function createNavMesh3D(source: Geometry3D | Object3D | HeightField3D | {
    readonly positions: ArrayLike<number>;
    readonly indices?: ArrayLike<number>;
}, options?: NavMeshOptions3D): NavMesh3D;
/** An agent to add: where it starts, its radius, speed and acceleration, and the node it moves. */
export interface NavAgentOptions3D {
    readonly position: ArrayLike<number>;
    readonly radius?: number;
    /** Walking speed in units per second. Defaults to 3.5. */
    readonly speed?: number;
    /** How quickly the agent reaches its speed, in units per second squared. Defaults to 20. */
    readonly acceleration?: number;
    /** Scene node moved with the agent; it must not have a transformed parent. */
    readonly node?: Object3D;
    /**
     * Turn the node to face the way the agent walks, about the vertical axis, at most this many radians per second; its
     * local -Z is its front. Undefined (the default) leaves the node's turning to the game; Infinity turns at once.
     */
    readonly turnSpeed?: number;
    readonly userData?: unknown;
}
/** An agent of a crowd: where it is and how it moves; give it a target, or stop it. */
export class NavAgent3D {
    readonly position: NavPoint3D;
    readonly velocity: NavPoint3D;
    radius: number;
    speed: number;
    acceleration: number;
    node: Object3D | undefined;
    /** Radians per second the node turns to face the way it walks; undefined leaves its turning to the game. */
    turnSpeed: number | undefined;
    /** The angle about the vertical axis the node faces, in radians, 0 facing -Z; kept while `turnSpeed` is set. */
    heading: number;
    userData: unknown;
    /** True once the agent has reached its target, or has none. */
    arrived: boolean;
    /** False when the last path request could not reach the target. */
    reachable: boolean;
    /** @internal */ triangle: number;
    /** @internal */ corners: NavPoint3D[];
    /** @internal */ target: NavPoint3D | undefined;
    /** @internal */ stale: boolean;
    /** @internal */ stalled: number;
    /** @internal */ closest: number;
    constructor(options: NavAgentOptions3D);
    /** Walk to a point; the path is worked out on the next crowd update. */
    setTarget(point: ArrayLike<number>): void;
    /** Stop where the agent stands. */
    stop(): void;
    /** Remaining path corners, the next one first. */
    get path(): readonly NavPoint3D[];
}
/**
 * Agents walking on one navigation mesh. Each follows its own path and
 * steers away from neighbors it would otherwise walk into.
 */
export class NavCrowd3D {
    readonly navMesh: NavMesh3D;
    readonly agents: NavAgent3D[];
    /** How strongly agents push apart when they overlap; 0 lets them pass through each other. */
    separation: number;
    constructor(navMesh: NavMesh3D);
    addAgent(options: NavAgentOptions3D): NavAgent3D;
    removeAgent(agent: NavAgent3D): void;
    private sync;
    /** Advance every agent by `deltaSeconds`. */
    update(deltaSeconds: number): void;
}
/** Makes a crowd of agents that move along a navigation mesh and keep apart. */
export function createNavCrowd3D(navMesh: NavMesh3D): NavCrowd3D;
/** How a grid path is found: whether it moves diagonally, and how many cells it visits at most. */
export interface GridPathOptions3D {
    /** Allow diagonal steps (never cutting a blocked corner). Defaults to true. */
    readonly diagonal?: boolean;
    /** Give up after visiting this many cells. Defaults to every cell. */
    readonly maxVisited?: number;
}
/**
 * Shortest path on a grid of cells, for tile maps. `cost(x, y)` returns the
 * finite positive price of entering a cell (including fractional costs).
 * All other values mark a blocked cell. Returns the cells from start to end
 * inclusive, or undefined when there is no way.
 */
export function findGridPath3D(width: number, height: number, cost: (x: number, y: number) => number, start: readonly [number, number], end: readonly [number, number], options?: GridPathOptions3D): [number, number][] | undefined;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Terrain3D.d.ts' {
import type { CancellationSignal } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
import { type Material3D, type StandardMaterialOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { type DecalOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Decal3D.d.ts';
import type { Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { TriangleMeshShape3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/PhysicsMesh3D.d.ts';
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
/** The largest height field, chunk and number of levels and chunks terrain has, and the most streamed tiles. */
export const TERRAIN3D_LIMITS: Readonly<{
    readonly maxSamplesPerSide: 4097;
    readonly maxChunkCells: 254;
    readonly maxLevels: 8;
    readonly maxChunks: 4096;
    readonly maxCachedGeometryBytes: number;
    readonly maxStreamTiles: 256;
    readonly maxStreamPending: 32;
}>;
/** A height field to make: its columns and rows, its size, and its heights or a function that gives them. */
export interface HeightFieldOptions3D {
    /** Samples along X and along Z; a field of n samples has n - 1 cells. */
    readonly columns: number;
    readonly rows: number;
    /** World size along X and Z. The field is centered on its origin. */
    readonly width: number;
    readonly depth: number;
    /** Row-major heights, `rows * columns` values starting at the -X, -Z corner. */
    readonly heights?: ArrayLike<number>;
    /** Called for each sample with its local x and z when `heights` is absent. */
    readonly sample?: (x: number, z: number) => number;
}
/**
 * Heights on a regular grid in the XZ plane. Every cell is split into two
 * triangles along the same diagonal, and `heightAt` follows those triangles
 * exactly, so an object placed with it sits on the full-detail mesh and on the
 * collision shape alike.
 */
export class HeightField3D {
    #private;
    readonly columns: number;
    readonly rows: number;
    readonly width: number;
    readonly depth: number;
    readonly heights: Float32Array;
    /** Increases on refresh(); terrains rebuild their meshes when it changes. */
    version: number;
    constructor(options: HeightFieldOptions3D);
    get minHeight(): number;
    get maxHeight(): number;
    get cellWidth(): number;
    get cellDepth(): number;
    /** Local x of a sample column and local z of a sample row. */
    columnX(column: number): number;
    rowZ(row: number): number;
    /** Height stored at a sample; indices are clamped to the grid. */
    sampleAt(column: number, row: number): number;
    /** Call after writing to `heights`: recomputes the range and bumps the version. */
    refresh(): void;
    /** True when the local point lies over the grid. */
    contains(x: number, z: number): boolean;
    /** Surface height under a local point; points outside the grid use the nearest edge. */
    heightAt(x: number, z: number): number;
    /** Smoothed unit surface normal at a local point, from the neighbouring samples. */
    normalAt(x: number, z: number, out?: number[] | Float32Array): number[] | Float32Array;
    /**
     * Distance along a unit local ray to where it first drops below the
     * surface, or -1 within `limit`. The ray is walked in half-cell steps and
     * the crossing refined, so features thinner than a cell can be skipped.
     */
    raycast(origin: ArrayLike<number>, direction: ArrayLike<number>, limit?: number): number;
    /**
     * Collision shape for a static physics body placed at the terrain's
     * origin: the full-detail triangles, indexed by a bounding-volume
     * hierarchy so bodies only test the ground near them.
     */
    createShape(): {
        readonly type: 'mesh';
        readonly mesh: TriangleMeshShape3D;
    };
}
/** Makes a grid of heights for terrain and physics. */
export function createHeightField3D(options: HeightFieldOptions3D): HeightField3D;
/** How an image becomes heights: the field's size, its lowest and highest height, and how heights are encoded. */
export interface HeightImageOptions3D {
    readonly width: number;
    readonly depth: number;
    /** Heights the darkest and the brightest pixel map to. Defaults: 0 and 1. */
    readonly minHeight?: number;
    readonly maxHeight?: number;
    /** `red` reads 8 bits from the red channel; `rg16` reads 16 bits with red as the high byte. */
    readonly encoding?: 'red' | 'rg16';
}
/** Height field with one sample per pixel of a decoded RGBA image; the image's top row is the -Z edge. */
export function createHeightFieldFromPixels3D(pixels: {
    readonly width: number;
    readonly height: number;
    readonly data: ArrayLike<number>;
}, options: HeightImageOptions3D): HeightField3D;
/** Terrain to make: its chunks, levels of detail and their distance, its skirts, texture scale and colors. */
export interface TerrainOptions3D {
    /** Cells along each side of a chunk. Default 32. */
    readonly chunkCells?: number;
    /** Number of detail levels; each halves the one before. Default 4. */
    readonly levels?: number;
    /** Distance from the camera to a chunk at which the first coarser level takes over; each further level doubles it. Default: two chunk widths. */
    readonly lodDistance?: number;
    /** How far the border strips that hide gaps between levels hang down. Default: 2% of the larger side. */
    readonly skirtDepth?: number;
    /** Texture repeats across the whole terrain. Default 1. */
    readonly uvScale?: number;
    /**
     * Writes a linear RGB vertex color for a sample; enable `vertexColors` on
     * the material to see it. `slope` is 0 on flat ground and 1 on a vertical face.
     */
    readonly colorAt?: (height: number, slope: number, x: number, z: number, out: number[]) => void;
}
/**
 * A height field drawn as a grid of chunk meshes. Before each frame every
 * chunk picks a detail level from its distance to the camera; neighbouring
 * chunks at different levels are sealed by skirts hanging from their borders.
 * Normals always come from the full-detail field, so lighting does not shift
 * when a chunk changes level.
 */
export class Terrain3D extends Object3D {
    #private;
    readonly field: HeightField3D;
    readonly chunkCells: number;
    readonly levels: number;
    lodDistance: number;
    /** Added to every chunk's level: raise it to lower the detail of the whole terrain. */
    lodBias: number;
    constructor(field: HeightField3D, material: Material3D, options?: TerrainOptions3D);
    get material(): Material3D;
    set material(value: Material3D);
    get chunkCount(): number;
    /** Detail level each chunk is currently drawn at, in row-major chunk order. */
    get chunkLevels(): number[];
    /** Triangles in the levels the chunks currently use. */
    get triangleCount(): number;
    /** Set shadow casting and receiving on every chunk. */
    setShadows(cast: boolean, receive: boolean): this;
    /**
     * Choose every chunk's level for a camera now. Rendering does this by
     * itself; call it when you read `chunkLevels` or `triangleCount` first.
     */
    update(camera: Camera3D): void;
    /** Rebuild the meshes after the field's heights changed and `field.refresh()` ran. Rendering checks this by itself. */
    rebuild(): void;
    /**
     * Lay a decal on the terrain. It is cut from the full-detail heights, not
     * from whichever level a chunk happens to show, so it stays put when the
     * levels change; far away, where chunks are coarse, it can sink slightly
     * into them. Attached decal geometry is released with the terrain; a
     * reparented decal belongs to the caller. Returns undefined when the box misses the ground.
     */
    createDecal(material: Material3D, options: DecalOptions3D): Mesh3D | undefined;
    /** Release chunk geometry and attached factory decals. Materials and the field stay with the caller. */
    dispose(): void;
    private checkGeometryBudget;
    private select;
    private use;
    private build;
}
/** Makes terrain from a height field, drawn in chunks at levels of detail. */
export function createTerrain3D(field: HeightField3D, material: Material3D, options?: TerrainOptions3D): Terrain3D;
/** A terrain material's layers, their weights, and how often they repeat. */
export interface TerrainMaterialOptions3D extends StandardMaterialOptions3D {
    /** One to four tiling ground textures. */
    readonly layers: readonly Texture3D[];
    /** Where each layer shows: its R, G, B and A channels weigh layers 0 to 3 across the whole terrain. */
    readonly weights: Texture3D;
    /** How often each layer repeats across the terrain. Default 32 each. */
    readonly repeat?: number | readonly number[];
}
/**
 * A standard material whose color is a blend of ground textures, such as
 * sand, grass, rock and snow, painted by a weight map. Use it on a terrain
 * with `uvScale` 1 so the weight map covers the terrain once.
 */
export function createTerrainMaterial3D(options: TerrainMaterialOptions3D): Material3D;
/** One tile of streamed terrain: where it is, its height field and terrain. */
export interface TerrainTile3D {
    readonly x: number;
    readonly z: number;
    readonly field: HeightField3D;
    readonly terrain: Terrain3D;
    /**
     * The world `[x, z]` of the tile's centre, which is the origin of its `field`: read a height at a world point as
     * `field.heightAt(x - center[0], z - center[1])`.
     */
    readonly center: readonly [number, number];
}
/** Cooperative lifetime of one tile load. A settled load is no longer cancellable. */
export interface TerrainLoadContext3D {
    /** Aborts when the pending tile leaves retention (reason retired) or its stream is disposed (reason disposed). */
    readonly signal: CancellationSignal;
}
/** Streamed terrain to make: its tile size and view distance, how a tile is loaded, and what is called as tiles come and go. */
export interface TerrainStreamOptions3D {
    /** World size of one square tile. Tile (x, z) covers x * size to (x + 1) * size on each axis. */
    readonly tileSize: number;
    /** Tiles whose nearest point is within this distance of the viewer are kept loaded. */
    readonly viewDistance: number;
    /**
     * Supplies the heights of a tile, now or later, as a field `tileSize`
     * wide and deep; undefined leaves the tile empty. Neighbouring tiles
     * should share the samples along their common edge. Honour the signal and settle
     * pending work promptly on retirement; calls that ignore it still occupy the pending budget until settled.
     */
    readonly load: (x: number, z: number, context: TerrainLoadContext3D) => HeightField3D | undefined | Promise<HeightField3D | undefined>;
    readonly material: Material3D | ((x: number, z: number, field: HeightField3D) => Material3D);
    /** Common terrain options or a factory for a tile and its original field. */
    readonly terrain?: TerrainOptions3D | ((x: number, z: number, field: HeightField3D) => TerrainOptions3D);
    /** Tiles requested per update, nearest first. Default 2. */
    readonly loadsPerUpdate?: number;
    /** Called when a tile has been added to or removed from the scene, as for creating and removing its collision body. */
    readonly onLoad?: (tile: TerrainTile3D) => void;
    readonly onUnload?: (tile: TerrainTile3D) => void;
}
type TerrainStreamFailure3D = Readonly<{
    x: number;
    z: number;
    phase: 'load' | 'prepare' | 'onLoad' | 'dispose' | 'onUnload';
    cause: unknown;
}>;
/** Terrain loaded in tiles around the camera: read heights, and update it as the camera moves. */
export class TerrainStream3D extends Object3D {
    #private;
    readonly tileSize: number;
    viewDistance: number;
    constructor(options: TerrainStreamOptions3D);
    /**
     * How far the viewer of the last `update` is from the nearest point of a tile, in world units: for showing the
     * things a game scattered on it in more or less detail. 0 inside it; Infinity before the first update.
     */
    distanceOf(tile: TerrainTile3D): number;
    get tiles(): readonly TerrainTile3D[];
    /** Outstanding loader calls, including retired requests that have yet to settle. */
    get pendingCount(): number;
    /** Most recent failure in a loader, tile preparation, or lifecycle callback. */
    get lastFailure(): TerrainStreamFailure3D | undefined;
    tileAt(x: number, z: number): TerrainTile3D | undefined;
    /** Ground height at a world point of this node's space, or undefined where no tile is loaded. */
    heightAt(x: number, z: number): number | undefined;
    /** Request the tiles near a position and release those that fell out of range. */
    update(x: number, z: number): void;
    /** Retire the stream and release all tile geometry. Outstanding loads cannot publish. */
    dispose(): void;
    private request;
    private release;
    private recordFailure;
}
/** Makes terrain that loads and unloads tiles around a point. */
export function createTerrainStream3D(options: TerrainStreamOptions3D): TerrainStream3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Decal3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import type { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
/** The most triangles a decal has. */
export const DECAL3D_LIMITS: Readonly<{
    readonly maxTriangles: 262144;
}>;
/** A decal to make: where it goes and which way it faces, its size and depth, its rotation, and the steepest surface it covers. */
export interface DecalOptions3D {
    /** Center of the decal on the surface, in world space. */
    readonly position: ArrayLike<number>;
    /** Direction the decal faces, away from the surface, in world space: usually the hit normal. */
    readonly normal: ArrayLike<number>;
    /** Width and height on the surface and the depth of the box around it. Defaults: 1, 1 and half the larger of the two. */
    readonly width?: number;
    readonly height?: number;
    readonly depth?: number;
    /** Turn about the normal, in radians. */
    readonly rotation?: number;
    /** Which way is up for the decal when the surface leaves a choice. Default +Y, or +Z on a floor. */
    readonly up?: ArrayLike<number>;
    /** Faces turned further than this from the decal's direction are left out, in radians. Default about 80 degrees. */
    readonly maxAngle?: number;
    /** Lift off the surface along each vertex normal, against flicker. Default 0.002. */
    readonly offset?: number;
}
/**
 * Cut the part of a mesh's surface that lies inside the decal box. The
 * result is in the mesh's local space, with coordinates running 0 to 1 across
 * the box, or undefined when nothing is inside. A skinned mesh is cut in its
 * bind pose, where `position` and `normal` must lie too, and the result keeps
 * joints and weights so it can follow the same skeleton. Interpolated weights
 * approximate the posed surface where the source vertices have different weights.
 */
export function createDecalGeometry3D(mesh: Mesh3D, options: DecalOptions3D): Geometry3D | undefined;
/**
 * A decal mesh on a target mesh, added as its child so it moves with it.
 * The material is used as given except that it stops writing depth and gains a
 * depth offset when it has none. On a skinned mesh the decal follows the
 * skeleton. Returns undefined when the box misses the surface.
 */
export function createDecal3D(mesh: Mesh3D, material: Material3D, options: DecalOptions3D): Mesh3D | undefined;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/AnimationTexture3D.d.ts' {
import { Resource3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/core3D.d.ts';
import { type AnimationClip3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
import type { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import type { Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import type { Camera3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Camera3D.d.ts';
import { InstancedMesh3D, type Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** The most bone matrices, clips and frames a second an animation texture holds. */
export const ANIMATION_TEXTURE3D_LIMITS: Readonly<{
    readonly maxMatrices: 2097152;
    readonly maxClips: 256;
    readonly maxFps: 240;
}>;
/** One clip baked into an animation texture: its name, first frame, frame count and length. */
export interface BakedClip3D {
    readonly name: string;
    /** First frame of the clip in the table. */
    readonly start: number;
    /** Frames stored, first and last pose included. */
    readonly frames: number;
    readonly duration: number;
}
/**
 * Bone matrices of one skinned mesh for every frame of a set of clips. The
 * table is a run of frames, each `stride` matrices of 16 floats: one per
 * bone, taking a vertex from the mesh's bind pose to its posed place in the
 * mesh's own space, and a last one whose 16 floats are the frame's morph
 * weights. Frame 0 is not a pose: its matrix for a bone holds, in the fourth
 * column, the point that bone turns about in the bind pose.
 */
export class AnimationTexture3D extends Resource3D {
    readonly boneCount: number;
    /** Matrices per frame: the bones and one for morph weights. */
    readonly stride: number;
    /** Morph targets whose weights are stored, at most 16. */
    readonly morphCount: number;
    readonly frameCount: number;
    readonly fps: number;
    readonly data: Float32Array;
    readonly clips: readonly BakedClip3D[];
    /** How far a bone travels from the mesh origin in any frame, relative to the geometry's bounding radius; instances widen their bounds by it. */
    readonly reach: number;
    constructor(boneCount: number, fps: number, data: Float32Array, clips: readonly BakedClip3D[], reach?: number, morphCount?: number);
    /** Index of the clip with this name, or -1. */
    clipIndex(name: string): number;
    /**
     * The two table frames around a time in a clip and the blend between
     * them, written to `out` as [first, second, blend].
     */
    framesAt(clip: number, time: number, loop: boolean, out: Float32Array | number[], offset?: number): void;
}
/** How many frames a second clips are baked at. */
export interface BakeAnimationOptions3D {
    /** Poses stored per second of each clip. Default 30. */
    readonly fps?: number;
}
/**
 * Sample clips into an animation texture. `root` is the subtree the clips
 * animate, as for an AnimationMixer3D, and `mesh` the skinned mesh inside it
 * whose skeleton is baked. The subtree is posed while baking and put back as
 * it was. Bone transforms are stored, and the weights of the mesh's first 16
 * morph targets where a clip animates them.
 */
export function bakeAnimationTexture3D(root: Object3D, mesh: Mesh3D, clips: readonly AnimationClip3D[], options?: BakeAnimationOptions3D): AnimationTexture3D;
/** How an instance plays a baked clip: from when, how fast, whether it loops and how long it fades. */
export interface InstanceClipOptions3D {
    /** Where in the clip to start, in seconds. Default 0. */
    readonly time?: number;
    /** Playback rate; negative plays backwards. Default 1. */
    readonly speed?: number;
    /** Wrap around at the end instead of holding the last pose. Default true. */
    readonly loop?: boolean;
    /** Seconds to cross-fade from the clip the instance is playing now, which keeps running while it fades. Default 0. */
    readonly fade?: number;
}
/** How an instance blends two baked clips: from when, how fast, whether they loop and stay in step. */
export interface InstanceBlendOptions3D {
    readonly time?: number;
    readonly speed?: number;
    readonly loop?: boolean;
    /** Keep the second clip at the same share of its length as the first, as for a walk blended into a run. Default true. */
    readonly sync?: boolean;
}
/**
 * Many copies of one skinned mesh in a single draw call, each at its own
 * place in its own clip. The geometry needs `joints` and `weights`; the mesh
 * needs no skeleton, because poses come from the animation texture. Call
 * `update(deltaSeconds)` once per frame.
 *
 * An instance plays one clip, optionally blended with a second at a weight
 * you set (walk into run) or cross-faded from the one before. One bone,
 * `lookBone`, can be given an extra rotation per instance, as for heads that
 * turn toward something. Before each draw the instances outside the camera's
 * view may be left out of the draw arrays. `count` and its alias `total`
 * remain the number of active instances, and `drawCount` reports the visible range.
 */
export class SkinnedInstancedMesh3D extends InstancedMesh3D {
    #private;
    readonly animations: AnimationTexture3D;
    /** Four floats per logical instance: first frame, second frame, blend and bone count. */
    get instanceAnimation(): Float32Array;
    /** Alias for the active instance count. */
    get total(): number;
    set total(value: number);
    /** Number of entries prepared for the current draw. */
    get drawCount(): number;
    /** Draw matrices in the prepared instance order. */
    get drawMatrices(): Float32Array;
    /** Draw colors in the prepared instance order. */
    get drawColors(): Float32Array | undefined;
    /** Packed GPU animation data in the prepared instance order. */
    get drawAnimation(): Float32Array;
    /** Enables view culling when a conservative posed radius is available. */
    cullInstances: boolean;
    /** Extra radius multiples retained around the view. Default 3. */
    cullPadding: number;
    /**
     * A sphere about the instance origin covering every used skin, morph and bone pose.
     * Without this authored bound, drawing keeps all instances.
     */
    get cullRadius(): number | undefined;
    set cullRadius(value: number | undefined);
    constructor(geometry: Geometry3D, material: Material3D | Material3D[], animations: AnimationTexture3D, capacity: number, instanceColorSize?: 3 | 4);
    /** The bone that per-instance rotations apply to, or -1. Vertices weighted to it turn about its joint; bones below it do not follow. */
    get lookBone(): number;
    set lookBone(bone: number);
    /** Extra rotation of the look bone for one instance, as a quaternion in the mesh's own axes. */
    setBoneRotationAt(index: number, x: number, y: number, z: number, w: number): void;
    /** Play a clip, by index or name, on one instance. */
    setClipAt(index: number, clip: number | string, options?: InstanceClipOptions3D): void;
    /**
     * Blend a second clip into an instance at a weight from 0 to 1, until
     * changed: 0.3 shows 70% of its clip and 30% of this one. A weight of 0
     * removes the second clip.
     */
    setBlendAt(index: number, clip: number | string, weight: number, options?: InstanceBlendOptions3D): void;
    clipAt(index: number): number;
    timeAt(index: number): number;
    /** Weight of the instance's second clip, 0 when it has none. */
    blendAt(index: number): number;
    setTimeAt(index: number, seconds: number): void;
    setSpeedAt(index: number, speed: number): void;
    /** True once a clip that does not loop has reached its end. */
    isFinishedAt(index: number): boolean;
    /** Advance every instance by a time step in seconds. */
    update(deltaSeconds: number): void;
    /**
     * Fill the drawn arrays from the instances a camera can see, or from all
     * of them without one. Rendering does this by itself.
     */
    compact(camera: Camera3D | undefined): void;
    clone(): this;
    private place;
    private resolve;
    private check;
    private write;
    private writeLegacy;
}
/** A baked skin can extend beyond the available sphere, including when a bone scales in place. */
export function worldRenderSphere3D(mesh: Mesh3D): Float32Array | undefined;
/** Makes many skinned instances of one mesh, each playing baked clips from an animation texture. */
export function createSkinnedInstancedMesh3D(geometry: Geometry3D, material: Material3D | Material3D[], animations: AnimationTexture3D, capacity: number, instanceColorSize?: 3 | 4): SkinnedInstancedMesh3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Trail3D.d.ts' {
import { type Blending3D, type ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import type { Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
/** The most points a trail has. */
export const TRAIL3D_LIMITS: Readonly<{
    readonly maxPoints: 4096;
}>;
/** A trail to make: what it follows, how long it lasts, how far apart its points are, and how its width, color and opacity change. */
export interface TrailOptions3D {
    /** The object whose world position the trail follows. Without one, feed points with `push`. */
    readonly target?: Object3D;
    /** Seconds a point of the trail stays visible. Default 0.6. */
    readonly lifetime?: number;
    /** Most points kept; older ones drop off the end. Default 64. */
    readonly points?: number;
    /** A new point is recorded once the head has moved this far. Default 0.05. */
    readonly minDistance?: number;
    /** Width at the head and at the tail. Defaults: 0.3 and 0. */
    readonly width?: number;
    readonly endWidth?: number;
    readonly color?: ColorInput3D;
    readonly endColor?: ColorInput3D;
    /** Opacity at the head and at the tail. Defaults: 1 and 0. */
    readonly opacity?: number;
    readonly endOpacity?: number;
    /** Sampled with u running from head to tail and v across the ribbon. */
    readonly map?: Texture3D;
    readonly blending?: Blending3D;
}
/**
 * Add the trail to the scene itself, not under the object it follows: its
 * vertices are world positions. Call `update(deltaSeconds)` once per frame.
 */
export class Trail3D extends Mesh3D {
    #private;
    target: Object3D | undefined;
    lifetime: number;
    minDistance: number;
    width: number;
    endWidth: number;
    opacity: number;
    endOpacity: number;
    readonly color: Float32Array<ArrayBuffer>;
    readonly endColor: Float32Array<ArrayBuffer>;
    readonly capacity: number;
    constructor(options?: TrailOptions3D);
    /** Points currently in the trail, the moving head included. */
    get pointCount(): number;
    /** Age every point, drop the expired ones, and follow the target. */
    update(deltaSeconds: number): void;
    /** Move the head of the trail to a world position; a point is recorded once it has moved far enough. */
    push(x: number, y: number, z: number): void;
    /** Remove every point, as after teleporting the target. */
    clear(): void;
    /** Release the geometry and the material. */
    dispose(): void;
    private build;
}
/** Makes a ribbon that follows a moving object and fades behind it. */
export function createTrail3D(options?: TrailOptions3D): Trail3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/GpuParticles3D.d.ts' {
import { type Blending3D, type ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { InstancedMesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import type { Texture3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Texture3D.d.ts';
type Range = number | readonly [number, number];
/** GPU particles to make: how many and how long they live, how they move, grow, turn and fade, where they come from and how they blend. */
export interface GpuParticlesOptions3D {
    /** Number of particles. Default 10000. */
    readonly count?: number;
    /** Seconds each particle lives: a fixed value or a [min, max] range. Default 2. */
    readonly lifetime?: Range;
    /** Launch speed. Default 1. */
    readonly speed?: Range;
    /** Mean launch direction in the emitter's space. Default +Y. */
    readonly direction?: readonly [number, number, number];
    /** Half angle in radians of the cone around `direction`; PI launches in every direction. */
    readonly spread?: number;
    /** Constant acceleration in the emitter's space. */
    readonly gravity?: readonly [number, number, number];
    /** Fraction of velocity lost per second. */
    readonly drag?: number;
    readonly startSize?: Range;
    /** Size at the end of life as a multiple of the start size. Default 1. */
    readonly endScale?: number;
    /** Start angle of the sprite and its turn rate, in radians and radians per second. */
    readonly rotation?: Range;
    readonly spin?: Range;
    readonly startColor?: ColorInput3D;
    readonly endColor?: ColorInput3D;
    readonly startOpacity?: number;
    readonly endOpacity?: number;
    /** Shares of a particle's life spent fading in and out. Defaults: 0.1 and 0.3. */
    readonly fadeIn?: number;
    readonly fadeOut?: number;
    /** Volume particles start in: a point, a sphere of `radius`, or a box of half `extents`. */
    readonly shape?: 'point' | 'sphere' | 'box';
    readonly radius?: number;
    readonly extents?: readonly [number, number, number];
    /**
     * true: a steady stream, each particle reborn when its life ends, already
     * running at time 0. false: one burst, emitted over `duration` seconds.
     */
    readonly loop?: boolean;
    readonly duration?: number;
    readonly map?: Texture3D;
    readonly blending?: Blending3D;
    /** Distance over which particles fade where they meet solid geometry; 0 leaves hard edges. */
    readonly softness?: number;
    readonly seed?: number;
    /**
     * Height of a level floor particles bounce off once, in the emitter's
     * space, or in the world for world-space particles. With a floor, drag is
     * not applied.
     */
    readonly floor?: number;
    /** Share of its speed a particle keeps when it bounces. Default 0.4. */
    readonly bounce?: number;
    /**
     * 'local' (default) moves every particle with the emitter's node. 'world'
     * leaves particles where they were emitted, as smoke behind a moving
     * torch does; each update then looks at every particle to see whether it
     * was reborn.
     */
    readonly space?: 'local' | 'world';
    /** Draw far particles first, as alpha-blended smoke needs. Sorting runs on the CPU before every draw. */
    readonly sorted?: boolean;
}
/**
 * An instanced, camera-facing quad per particle. The instance matrix slots
 * do not hold matrices: they carry each particle's start and birth time,
 * velocity and lifetime, and sizes and angles. Particles move with the
 * emitter's node. Call `update(deltaSeconds)` each frame, or set `time`.
 */
export class GpuParticles3D extends InstancedMesh3D {
    #private;
    readonly loop: boolean;
    /** Seconds until the last particle of a burst has died; Infinity for a stream. */
    readonly duration: number;
    readonly space: 'local' | 'world';
    /** Sort far to near before drawing. Disabling restores the logical instance order. */
    get sorted(): boolean;
    set sorted(value: boolean);
    constructor(options?: GpuParticlesOptions3D);
    /** Seconds since the emitter started. */
    get time(): number;
    set time(value: number);
    /** True once every particle of a burst has died. */
    get isFinished(): boolean;
    update(deltaSeconds: number): void;
    /** Where a particle is now, in the emitter's space, or in the world for world-space particles; false while it is not alive. */
    positionAt(index: number, out: number[] | Float32Array): boolean;
    private positionInSlot;
    /** Start a burst again from its first particle. */
    restart(): void;
    private slotOf;
    /** World mode: a particle starting a new life takes the emitter's place and heading of this moment. */
    private respawn;
    /** Before a draw: reorder the drawn arrays so the farthest particle comes first. */
    private arrange;
    private reorderSlots;
    private restoreOrder;
    /** Everywhere a particle can be during its life, in world space. */
    get worldBoundingSphere(): Float32Array;
    /** Release the geometry and the material. */
    dispose(): void;
}
/** Makes particles simulated on the GPU. */
export function createGpuParticles3D(options?: GpuParticlesOptions3D): GpuParticles3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/VolumetricFog3D.d.ts' {
import { type ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Mesh3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
/** Volumetric fog to make: its color and density, its height and falloff, its distance, and how much the sun and lights shine through it. */
export interface VolumetricFogOptions3D {
    readonly color?: ColorInput3D;
    /** Fog thickness per world unit at `height`. Default 0.02. */
    readonly density?: number;
    /** World height at which the fog has its stated density. Default 0. */
    readonly height?: number;
    /** How quickly the fog thins with height, per world unit; 0 gives uniform fog. Default 0.1. */
    readonly falloff?: number;
    /** The fog is walked no further than this from the camera. Default 120. */
    readonly distance?: number;
    /** -1 to 1: above 0 the fog glows toward each light, as haze around the sun does. Default 0.6. */
    readonly anisotropy?: number;
    /** How strongly directional lights, ambient light, and spot and point lights light the fog. Defaults: 0.3, 0.5 and 1. */
    readonly sunStrength?: number;
    readonly ambientStrength?: number;
    readonly lightStrength?: number;
}
/**
 * Add one to the scene's root and keep `receiveShadow` on. Before each draw
 * it places itself in front of whichever camera is rendering. It asks the
 * renderer for the depth of the solid scene, so the walk stops at walls, and
 * it replaces `scene.fog` and the atmosphere post hook rather than adding to
 * them. Each pixel takes 24 steps, each reading every light.
 */
export class VolumetricFog3D extends Mesh3D {
    #private;
    constructor(options?: VolumetricFogOptions3D);
    get density(): number;
    set density(value: number);
    get falloff(): number;
    set falloff(value: number);
    get height(): number;
    set height(value: number);
    get distance(): number;
    set distance(value: number);
    get anisotropy(): number;
    set anisotropy(value: number);
    get sunStrength(): number;
    set sunStrength(value: number);
    get ambientStrength(): number;
    set ambientStrength(value: number);
    get lightStrength(): number;
    set lightStrength(value: number);
    /** Linear RGB fog color. */
    setColor(color: ColorInput3D): void;
    /** Release the geometry and the material. */
    dispose(): void;
    /** Stand just beyond the camera's near plane, turned as it is and large enough to cover its view. */
    private face;
    private amount;
}
/** Makes fog that light shines through. */
export function createVolumetricFog3D(options?: VolumetricFogOptions3D): VolumetricFog3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Sdf3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import type { ColorInput3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
type Vec3 = readonly [number, number, number];
/** Where a shape goes and how it looks: moved by `at`, turned by `rotation`, scaled by `scale`, painted `color`. */
export interface SdfOptions3D {
    /** Where the shape's centre goes; [0, 0, 0] by default. */
    readonly at?: Vec3;
    /** Euler angles in radians, in the order of `quatFromEuler`. */
    readonly rotation?: Vec3;
    /** One factor for all three axes. A field stays a distance only when scaled the same way on every axis. */
    readonly scale?: number;
    /** A hex colour as seen on screen, or linear RGB. A shape without one takes the colour of the group it is in. */
    readonly color?: ColorInput3D;
}
/** A group of shapes: `smooth` is how far, in the model's units, the blend between them reaches. */
export interface SdfGroupOptions3D extends SdfOptions3D {
    /** 0 joins shapes with a crease; 0.05 to 0.2 of a part's size reads as one soft body. */
    readonly smooth?: number;
}
/** A shape as a signed distance field: negative inside, positive outside, zero on the surface. */
export abstract class SdfShape3D {
    #private;
    /** The box the shape lies in, as [minX, minY, minZ, maxX, maxY, maxZ]. */
    readonly bounds: readonly [number, number, number, number, number, number];
    /** @internal */
    readonly paint: Float32Array | undefined;
    /** @internal */
    constructor(options: SdfOptions3D | undefined, local: readonly number[]);
    /** How far the point is from the surface: negative inside. */
    distance(x: number, y: number, z: number): number;
    /** @internal The linear colour of the shape at a point, written to `out`; `inherited` when it has none. */
    colorAt(x: number, y: number, z: number, out: Float32Array, inherited: Float32Array): void;
    /** @internal */
    protected abstract local(x: number, y: number, z: number): number;
    /** @internal */
    protected localColor(_x: number, _y: number, _z: number, out: Float32Array, paint: Float32Array): void;
}
/** A ball of `radius`. */
export function sdfSphere(radius: number, options?: SdfOptions3D): SdfShape3D;
/** A box of `size` [width, height, depth], its edges rounded by `round` (0 for sharp; more than half the smallest side is taken as that). */
export function sdfBox(size: Vec3, options?: SdfOptions3D & {
    readonly round?: number;
}): SdfShape3D;
/** A stretched ball with `radii` [x, y, z]: heads, bodies, eggs and stones. */
export function sdfEllipsoid(radii: Vec3, options?: SdfOptions3D): SdfShape3D;
/**
 * A rounded limb from `from` to `to`: `radius` thick at the start, `radiusEnd` (the same unless given) at the end.
 * Arms, legs, necks, tails, branches and horns.
 */
export function sdfCapsule(from: Vec3, to: Vec3, radius: number, options?: SdfOptions3D & {
    readonly radiusEnd?: number;
}): SdfShape3D;
/** An upright cylinder of `radius` and `height` along y, its rims rounded by `round` (at most the radius or half the height). */
export function sdfCylinder(radius: number, height: number, options?: SdfOptions3D & {
    readonly round?: number;
}): SdfShape3D;
/** An upright cone of `height` along y, `bottom` wide at its foot and `top` (0 for a point) at its head. */
export function sdfCone(bottom: number, top: number, height: number, options?: SdfOptions3D): SdfShape3D;
/** A ring lying flat: `radius` to the middle of the tube, `tube` the tube's radius. */
export function sdfTorus(radius: number, tube: number, options?: SdfOptions3D): SdfShape3D;
/**
 * A shape turned about the y axis from its `profile`: points [radius, height] going round a closed outline, as a
 * potter draws half a vase. Vases, bottles, pillars, bells, towers, lamp posts, chess pieces.
 */
export function sdfLathe(profile: readonly (readonly [number, number])[], options?: SdfOptions3D & {
    readonly round?: number;
}): SdfShape3D;
/**
 * A flat `outline` of points [x, y] in the xy plane, closed, pushed `depth` deep along z about its middle, its
 * edges rounded by `round`: signs, gables, blades, stars, letters, tiles, cut-out shapes.
 */
export function sdfExtrude(outline: readonly (readonly [number, number])[], depth: number, options?: SdfOptions3D & {
    readonly round?: number;
}): SdfShape3D;
/** The shapes joined into one; with `smooth`, blended where they meet. */
export function sdfUnion(items: SdfShape3D | readonly SdfShape3D[], options?: SdfGroupOptions3D): SdfShape3D;
/**
 * `base` with `cut` taken away; with `smooth`, the edges of the hollow rounded. A cut that has a colour paints the
 * faces it leaves, as the inside of a mouth or a window.
 */
export function sdfSubtract(base: SdfShape3D, cut: SdfShape3D | readonly SdfShape3D[], options?: SdfGroupOptions3D): SdfShape3D;
/**
 * What the shapes have in common; with `smooth`, its edges rounded. The shapes with a colour paint it, cut faces
 * included; a shape without one only cuts.
 */
export function sdfIntersect(items: readonly SdfShape3D[], options?: SdfGroupOptions3D): SdfShape3D;
/**
 * The shape and its mirror image across the plane through the origin square to `axis` ('x' unless given): make one
 * eye, ear, arm or leg on the positive side and get the pair.
 */
export function sdfMirror(shape: SdfShape3D, options?: SdfOptions3D & {
    readonly axis?: 'x' | 'y' | 'z';
}): SdfShape3D;
/** The shape grown by `radius` all round, its edges rounded by as much. */
export function sdfRound(shape: SdfShape3D, radius: number, options?: SdfOptions3D): SdfShape3D;
/** A hollow skin of the shape, `thickness` thick: bowls, pots, helmets, when cut open. */
export function sdfShell(shape: SdfShape3D, thickness: number, options?: SdfOptions3D): SdfShape3D;
/** What `sdfDisplace` does: how far, how fine and which noise. */
export interface SdfDisplaceOptions3D {
    /** How far the surface moves in and out, in the model's units. */
    readonly amount: number;
    /** How many bumps per unit; 4 unless given. */
    readonly frequency?: number;
    /** Which noise: the same seed gives the same bumps. 0 unless given. */
    readonly seed?: number;
}
/** The surface pushed in and out by smooth noise: rocks, bark, rough earth, a lumpy creature. */
export function sdfDisplace(shape: SdfShape3D, options: SdfDisplaceOptions3D): SdfShape3D;
/** A pattern painted over a shape's colours. */
export interface SdfPatternOptions3D {
    /**
     * 'spots' (a coat, a toadstool, lichen), 'stripes' (a tiger, a bee, planks, layers of rock), 'noise' (patches of
     * moss, dirt, wear, a mottled skin) or 'gradient' (darker feet, a sunset belly, moss creeping up a wall).
     */
    readonly kind: 'spots' | 'stripes' | 'noise' | 'gradient';
    /** The colour painted. */
    readonly color: ColorInput3D;
    /** How many spots, stripes or patches per unit; 4 unless given. Not used by 'gradient'. */
    readonly frequency?: number;
    /** How much of the colour at most, 0 to 1; 1 unless given. */
    readonly amount?: number;
    /** Stripes run across this axis and a gradient along it; 'y' unless given. */
    readonly axis?: 'x' | 'y' | 'z';
    /** Spots: their size, 0 to 1 of the space between them (0.35 unless given). Stripes: the share painted (0.5). */
    readonly size?: number;
    /** Gradient: where along `axis` the colour is absent and where it is whole; the shape's extent unless given. */
    readonly from?: number;
    readonly to?: number;
    /** Which noise or which spots: the same seed gives the same pattern. 0 unless given. */
    readonly seed?: number;
}
/**
 * `shape` with a pattern painted over its colours, in the coordinates of the model; the surface does not move. The
 * pattern is written into vertex colours, so it is as fine as the mesh: keep `frequency` at a few per unit.
 */
export function sdfPattern(shape: SdfShape3D, options: SdfPatternOptions3D): SdfShape3D;
/** How a field becomes a mesh. */
export interface SdfMeshOptions3D {
    /** Cells along the longest side of the model: 64 unless given, from 8 to 192. More is finer and slower. */
    readonly resolution?: number;
    /** How dark creases and hollows get, from 0 (no shading baked) to 1; 0.7 unless given. */
    readonly occlusion?: number;
    /** How far, in the model's units, a hollow is looked into for that shade; a tenth of the model's size unless given. */
    readonly occlusionRadius?: number;
    /** Uneven colour, so a large part is not one flat tone: `amount` 0 to 1 of brightness, `frequency` per unit. */
    readonly variation?: {
        readonly amount: number;
        readonly frequency?: number;
        readonly seed?: number;
    };
    /** The colour of shapes that have none; white unless given. */
    readonly color?: ColorInput3D;
    /**
     * At most this many triangles: the mesh is simplified to it with `simplifyGeometry3D`. 8000 unless given, enough for a
     * prop or a character seen close in a game; 0 keeps every triangle the grid gives.
     */
    readonly triangles?: number;
    /**
     * Light caught on the outer edges, as on worn wood, chipped paint or polished stone: `amount` 0 to 1 of the way to
     * `color` (a lighter shade of each part unless given). Off unless given.
     */
    readonly edges?: {
        readonly amount: number;
        readonly color?: ColorInput3D;
    };
    /**
     * Hard surfaces: corners and edges kept sharp, as on crates, walls, roofs, weapons and machines, instead of rounded
     * to the grid. Each vertex is placed where the planes of the surface around it meet (dual contouring), and the
     * normals are split where faces meet at more than an angle, so an edge shades as an edge. `true` splits at 40
     * degrees; a number gives the angle. Off unless given: soft creatures and plants look better without it.
     */
    readonly sharp?: boolean | number;
}
/**
 * The mesh of the field's surface, with smooth normals and linear vertex colours (draw it with a material that has
 * `vertexColors: true`). Made once, when a level or a model is set up: at the default resolution a model takes a few
 * tens of milliseconds.
 */
export function createSdfGeometry3D(shape: SdfShape3D, options?: SdfMeshOptions3D): Geometry3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Simplify3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
/** How far to simplify. */
export interface SimplifyOptions3D {
    /** Stop at this many triangles or fewer. */
    readonly triangles?: number;
    /** Or keep this share of the triangles, from 0 to 1. Ignored when `triangles` is given. */
    readonly ratio?: number;
    /**
     * Never move the surface further than this, in the model's units, even short of the target: the target is then
     * not reached. No limit unless given.
     */
    readonly maxError?: number;
}
/** How a simplification went. */
export interface SimplifyResult3D {
    readonly geometry: Geometry3D;
    /** Triangles before and after. */
    readonly before: number;
    readonly after: number;
    /** The largest distance, in the model's units, a collapse moved the surface by. */
    readonly error: number;
}
/**
 * A copy of an indexed triangle geometry with fewer triangles; the geometry given is not changed. Groups (one material per range) are kept;
 * geometries with morph targets are refused. Vertices that sit
 * on an open edge (a hole, or a texture seam where vertices are split) are kept in place.
 */
export function simplifyGeometry3D(geometry: Geometry3D, options?: SimplifyOptions3D): SimplifyResult3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Export3D.d.ts' {
import { Geometry3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Geometry3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** How a model is written. */
export interface GlbExportOptions3D {
    /** The name of the root node; that of the object, or 'model', unless given. */
    readonly name?: string;
}
/**
 * The model as the bytes of a .glb file: a geometry alone (with a plain material that shows its vertex colours), or an
 * object and everything under it. Meshes that draw lines or points are left out.
 */
export function exportGlb3D(source: Geometry3D | Object3D, options?: GlbExportOptions3D): Uint8Array;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Rig3D.d.ts' {
import { AnimationClip3D, AnimationMixer3D, type AnimationAction3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
import { type Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { Bone3D, Mesh3D, Skeleton3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Mesh3D.d.ts';
import { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
import { SdfShape3D, type SdfMeshOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Sdf3D.d.ts';
type Vec3 = readonly [number, number, number];
/** A bone of a rig: where it turns, what it moves, and the bone it hangs from. */
export interface SdfBone3D {
    /** Its name, by which clips move it. A pair made by `mirror` is named `name.L` (on +x) and `name.R`. */
    readonly name: string;
    /** The bone it hangs from, moving with it; the rig's root unless given. A pair hangs from the parent of its side. */
    readonly parent?: string;
    /** The joint, in the model's coordinates: where the bone turns, such as a shoulder or a hip. */
    readonly at: Vec3;
    /** The shapes this bone moves: the vertices nearest them follow it. A bone without parts only carries others. */
    readonly parts?: SdfShape3D | readonly SdfShape3D[];
    /** 'x' makes a pair from one side: `at` and `parts` on +x for `name.L`, mirrored across x for `name.R`. */
    readonly mirror?: 'x';
}
/** How a rig is made: the options of its mesh, its material, and how wide a joint bends. */
export interface SdfRigOptions3D extends SdfMeshOptions3D {
    /** The mesh's material; a standard one with vertex colours unless given. */
    readonly material?: Material3D;
    /**
     * How far, in the model's units, the skin at a joint is shared between the bones on either side: a fiftieth of the
     * model's size unless given. Larger bends more softly; smaller keeps parts stiff up to the joint.
     */
    readonly blend?: number;
}
/** A pose key: a time in seconds, the bone's turn as Euler angles in radians, and optionally how far it moves. */
export type SdfPoseKey3D = readonly [time: number, rotation: Vec3, offset?: Vec3];
/** A model that moves: its root to add to a scene, its skinned mesh, its bones by name, and its animation. */
export interface SdfRig3D {
    /** Add this to the scene and move it to move the model. */
    readonly root: Object3D;
    readonly mesh: Mesh3D;
    readonly bones: Readonly<Record<string, Bone3D>>;
    readonly skeleton: Skeleton3D;
    readonly mixer: AnimationMixer3D;
    /**
     * A clip from poses of named bones: `{ 'leg.L': [[0, [0.4, 0, 0]], [0.5, [-0.4, 0, 0]], [1, [0.4, 0, 0]]] }`. A
     * rotation is from the bone's rest pose; an offset moves it from where it rests. A clip loops cleanly when its last
     * key of each bone equals its first.
     */
    clip(name: string, duration: number, poses: Readonly<Record<string, readonly SdfPoseKey3D[]>>): AnimationClip3D;
    /** Plays a clip, fading out what was playing over `fade` seconds (0.2 unless given). */
    play(clip: AnimationClip3D, fade?: number): AnimationAction3D;
    /** Moves the animation on; call once a frame. */
    update(seconds: number): void;
}
/**
 * A rig of `shape`: its mesh, made as `createSdfGeometry3D` makes it, skinned to bones at the joints of the model.
 * Every vertex follows at most four bones, those whose parts are nearest it.
 */
export function createSdfRig3D(shape: SdfShape3D, bones: readonly SdfBone3D[], options?: SdfRigOptions3D): SdfRig3D;
export {};
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/SdfLod3D.d.ts' {
import { Lod3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/helpers3D.d.ts';
import { type Material3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
import { SdfShape3D, type SdfMeshOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Sdf3D.d.ts';
/** How a model is made in levels: the mesh options, its material, and each level's triangles and distance. */
export interface SdfLodOptions3D extends SdfMeshOptions3D {
    /**
     * Each level as [triangles, distance]: shown once the camera is at least that far. The first is the full model and
     * its distance is 0. Unless given: the model's `triangles` (8000) up close, a quarter of them beyond 12 times the
     * model's size, and a sixteenth beyond 30 times.
     */
    readonly levels?: readonly (readonly [triangles: number, distance: number])[];
    /** The material of every level; a standard one with vertex colours unless given. */
    readonly material?: Material3D;
}
/** The model in levels of detail, as a Lod3D whose children are the meshes of the levels, nearest first. */
export function createSdfLod3D(shape: SdfShape3D, options?: SdfLodOptions3D): Lod3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/SurfaceMaterial3D.d.ts' {
import type { Material3D, StandardMaterialOptions3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Material3D.d.ts';
/** The surfaces the shader can draw. */
export type SurfaceKind3D = 'wood' | 'stone' | 'brick' | 'plaster' | 'metal' | 'cloth' | 'bark';
/** A material with a surface: the standard material's options and how the surface looks. */
export interface SurfaceMaterialOptions3D extends StandardMaterialOptions3D {
    readonly surface: SurfaceKind3D;
    /** How many of the pattern's units fit in one world unit; each surface has its own unless given. */
    readonly scale?: number;
    /** How much the pattern darkens and lightens the colour, 0 to 1; 0.5 unless given. */
    readonly strength?: number;
    /** How deep the relief looks under light, 0 to 1; 0.5 unless given. */
    readonly bump?: number;
}
/** The shader sources of a surface: its height, the colour it gives and the relief it gives, in GLSL and WGSL. */
export function surfaceShaderSources3D(kind: SurfaceKind3D): {
    glsl: string;
    wgsl: string;
    glslNormal: string;
    wgslNormal: string;
};
/**
 * A standard material with a surface drawn by the shader, over its colour or its vertex colours (on unless
 * `vertexColors: false`): `createSurfaceMaterial3D({ surface: 'wood' })` for a crate made in code.
 */
export function createSurfaceMaterial3D(options: SurfaceMaterialOptions3D): Material3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Retarget3D.d.ts' {
import { AnimationClip3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Animation3D.d.ts';
import type { Object3D } from '__egret_types_egret3d__/packages/engine/dist/rendering/world3d/Object3D.d.ts';
/** How a clip is moved to another skeleton: from where to where, which bones match, the root, scale and frame rate. */
export interface RetargetOptions3D {
    /** The rig the clip was made for, in its rest pose. */
    readonly source: Object3D;
    /** The rig to make a clip for, in its rest pose. */
    readonly target: Object3D;
    /** Target bone name to source bone name. Defaults to the same names, for every target bone the source has. */
    readonly bones?: Readonly<Record<string, string>>;
    /** The target bone that carries the travel, such as the hips; its source is found through `bones`. */
    readonly root?: string;
    /** Scale of the root's travel; by default the ratio of the two root bones' heights above the rig origin. */
    readonly scale?: number;
    /** Keys a second. Defaults to 30. */
    readonly fps?: number;
    readonly name?: string;
}
/** A clip for the target rig that moves it as `clip` moves the source rig. */
export function retargetAnimationClip3D(clip: AnimationClip3D, options: RetargetOptions3D): AnimationClip3D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/camera.d.ts' {
/** Optional 2D camera: a view of a world container that follows, zooms, shakes and moves layers at their own speed. */
export { createCamera2D } from '__egret_types_egret3d__/packages/engine/dist/camera/camera2d.d.ts';
export type { Camera2D, Camera2DOptions, CameraFollowOptions, CameraLayerOptions, CameraPoint, CameraRect, CameraShakeOptions, CameraSnapshot, CameraTarget } from '__egret_types_egret3d__/packages/engine/dist/camera/cameraTypes.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/camera/camera2d.d.ts' {
import type { Camera2D, Camera2DOptions } from '__egret_types_egret3d__/packages/engine/dist/camera/cameraTypes.d.ts';
/**
 * A camera over a container that holds the world. It places that container, and the layers given it,
 * so that the world is seen from where the camera looks. It keeps no clock: `update` moves it.
 */
export function createCamera2D(options: Camera2DOptions): Camera2D;
}
declare module '__egret_types_egret3d__/packages/engine/dist/camera/cameraTypes.d.ts' {
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
/** A point in world coordinates. */
export interface CameraPoint {
    readonly x: number;
    readonly y: number;
}
/** A rectangle in world coordinates. */
export interface CameraRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** What the camera follows: a display object inside the world, or a function that says where to look. */
export type CameraTarget = DisplayObject | (() => CameraPoint);
/** How the camera follows a target: how smoothly, the box it may move in unfollowed, and the offset. */
export interface CameraFollowOptions {
    /** Seconds for the camera to close most of the distance (about 63 %). 0 follows at once. Defaults to 0.15. */
    readonly smoothing?: number;
    /** A rectangle around the middle of the view, in world units, inside which the target moves without the camera. */
    readonly deadZone?: {
        readonly width: number;
        readonly height: number;
    };
    /** Added to the target's place, in world units. */
    readonly offset?: CameraPoint;
}
/** How a layer moves and zooms with the camera, for parallax. */
export interface CameraLayerOptions {
    /**
     * How far the layer moves with the camera: 0 stands still, 1 moves with the world, 0.5 at half the speed. When the
     * camera looks at the middle of the view the layer is where it was put. Defaults to 0.5.
     */
    readonly factor?: number | CameraPoint;
    /** How much of the zoom the layer takes: 0 none, 1 all of it. Defaults to 1. */
    readonly zoomFactor?: number;
}
/** How much a shake adds to the camera's trauma. */
export interface CameraShakeOptions {
    /** Added trauma, 0 to 1. The shake is as strong as the square of the trauma. Defaults to 0.5. */
    readonly trauma?: number;
}
/** A 2D camera to make: the world it moves, the view's size, where it looks and how far it zooms, its bounds and its shake. */
export interface Camera2DOptions {
    /** The container that holds the world. The camera owns its place, scale, rotation and anchor. */
    readonly world: DisplayObject;
    /** The size of what is shown, in stage units. */
    readonly width: number;
    readonly height: number;
    /** Where the camera looks first, in world units. Defaults to the middle of the view. */
    readonly center?: CameraPoint;
    /** Defaults to 1. */
    readonly zoom?: number;
    /** Defaults to 0.25 and 4. */
    readonly minZoom?: number;
    readonly maxZoom?: number;
    /** Degrees. Defaults to 0. */
    readonly rotation?: number;
    /** The camera never shows outside this rectangle of the world. Rotation is not taken into account. */
    readonly bounds?: CameraRect;
    /** The farthest a shake moves the view, in stage units. Defaults to 16. */
    readonly shakeOffset?: number;
    /** The farthest a shake turns the view, in degrees. Defaults to 0. */
    readonly shakeRotation?: number;
    /** Trauma lost each second. Defaults to 1. */
    readonly shakeDecay?: number;
    /** Shakes per second. Defaults to 15. */
    readonly shakeFrequency?: number;
    /** The same seed shakes the same way. Defaults to 1. */
    readonly seed?: number;
    /** Whole stage units for the place of the world, so that pixel art does not shimmer. Defaults to false. */
    readonly roundToPixel?: boolean;
}
/** The camera as it is now: where it looks, its zoom and rotation, its trauma and its view. */
export interface CameraSnapshot {
    readonly center: CameraPoint;
    readonly zoom: number;
    readonly rotation: number;
    readonly trauma: number;
    /** The rectangle of the world that is shown, before any shake and rotation. */
    readonly view: CameraRect;
    readonly following: boolean;
    /** Seconds the camera has been updated for. */
    readonly time: number;
}
/** A view of a 2D world: where it looks, how close, what it follows, and how it shakes. It is moved by `update`. */
export interface Camera2D {
    readonly state: 'active' | 'closed';
    readonly center: CameraPoint;
    readonly zoom: number;
    readonly rotation: number;
    readonly width: number;
    readonly height: number;
    /** Looks at a place at once. A follow still pulls the camera back at the next update. */
    lookAt(x: number, y: number): void;
    /** Moves to a place over the seconds given. A follow is stopped. */
    panTo(x: number, y: number, seconds: number): void;
    setZoom(zoom: number): void;
    /** Zooms over the seconds given, keeping the middle of the view where it is. */
    zoomTo(zoom: number, seconds: number): void;
    setRotation(degrees: number): void;
    follow(target: CameraTarget, options?: CameraFollowOptions): void;
    stopFollowing(): void;
    setBounds(bounds: CameraRect | undefined): void;
    /** Changes what is shown, as when the canvas is resized. */
    resize(width: number, height: number): void;
    shake(options?: CameraShakeOptions): void;
    /**
     * How strongly shakes move the view, from 0 (still) to 1 (as asked, the default). Set it to 0 for a player who asks
     * for less motion, as the browser kit's `prefersReducedMotion()` reports.
     */
    shakeScale: number;
    /** A layer drawn behind or in front of the world that moves at its own speed. The camera owns its place, scale and anchor. */
    addLayer(layer: DisplayObject, options?: CameraLayerOptions): () => void;
    /** Advances the follow, the pan, the zoom and the shake by the seconds given, and places the world and the layers. */
    update(seconds: number): void;
    /** Where a point of the world is on the stage, and back, as the camera places them now. */
    worldToScreen(x: number, y: number): CameraPoint;
    screenToWorld(x: number, y: number): CameraPoint;
    /** Whether a rectangle of the world can be seen, before any shake and rotation. */
    isVisible(rect: CameraRect): boolean;
    snapshot(): CameraSnapshot;
    /** Gives the world and the layers back their place, scale, rotation and anchor. A scope can own a camera through this. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/tilemap.d.ts' {
/** Optional tile maps: Tiled maps read into plain data, and drawn in chunks of meshes. */
export { importTiledMap, TILE_FLIP_MASK } from '__egret_types_egret3d__/packages/engine/dist/tilemap/tiledImport.d.ts';
export { createTileMap } from '__egret_types_egret3d__/packages/engine/dist/tilemap/tileMapDraw.d.ts';
export type { ObjectLayerData, TileAnimationFrame, TiledImportOptions, TileInfo, TileLayerData, TileMap, TileMapChunk, TileMapData, TileMapLayer, TileMapLayerData, TileMapObject, TileMapOptions, TileMapProperties, TileMapPropertyValue, TileSetData } from '__egret_types_egret3d__/packages/engine/dist/tilemap/tilemapTypes.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/tilemap/tiledImport.d.ts' {
import type { TiledImportOptions, TileMapData } from '__egret_types_egret3d__/packages/engine/dist/tilemap/tilemapTypes.d.ts';
/** The top three bits of a global id say how the tile is turned; the rest is the id. */
export const TILE_FLIP_MASK = 3758096384;
/**
 * Reads a map saved by Tiled as JSON (`.tmj`, or `.json`), orthogonal, with tile layers as arrays or as
 * base64 without compression, finite or infinite, object layers and groups. What it cannot read it refuses.
 */
export function importTiledMap(json: unknown, options?: TiledImportOptions): TileMapData;
}
declare module '__egret_types_egret3d__/packages/engine/dist/tilemap/tilemapTypes.d.ts' {
import type { AssetLease, DisplayObjectContainer, Mesh2D, Texture } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
import type { TexturedGeometry2D } from '__egret_types_egret3d__/packages/contracts/dist/index.d.ts';
/** The value of a tile map property. */
export type TileMapPropertyValue = string | number | boolean;
/** The properties of a map, layer, tile or object, by name. */
export type TileMapProperties = Readonly<Record<string, TileMapPropertyValue>>;
/** One frame of an animated tile: the tile it shows and for how long. */
export interface TileAnimationFrame {
    readonly tileId: number;
    readonly duration: number;
}
/** A tileset: its tiles' size and count, its image, and the properties and animations of its tiles. */
export interface TileSetData {
    readonly name: string;
    /** The global id of the first tile of the set. */
    readonly firstGid: number;
    readonly tileWidth: number;
    readonly tileHeight: number;
    readonly columns: number;
    readonly tileCount: number;
    readonly spacing: number;
    readonly margin: number;
    /** Where the image is, as the map says it; the game loads it. */
    readonly image: string;
    readonly imageWidth: number;
    readonly imageHeight: number;
    readonly properties: TileMapProperties;
    /** What a tile of the set says of itself, by its id in the set. */
    readonly tiles: ReadonlyMap<number, {
        readonly properties: TileMapProperties;
        readonly animation?: readonly TileAnimationFrame[];
        readonly type?: string;
    }>;
}
/** A layer of tiles: its name, size, offset, opacity and parallax, and its tiles' global ids. */
export interface TileLayerData {
    readonly type: 'tile';
    readonly name: string;
    /** Cells across and down. An infinite map is cut to the cells it has, starting at `startX`, `startY`. */
    readonly width: number;
    readonly height: number;
    readonly startX: number;
    readonly startY: number;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly opacity: number;
    readonly visible: boolean;
    readonly parallaxX: number;
    readonly parallaxY: number;
    readonly properties: TileMapProperties;
    /** A global id with its flip flags in the top three bits, row by row. 0 is no tile. */
    readonly data: Uint32Array;
}
/** An object of an object layer: its place and size, its shape or tile, its text and properties. */
export interface TileMapObject {
    readonly id: number;
    readonly name: string;
    readonly type: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly rotation: number;
    readonly visible: boolean;
    /** A tile drawn as the object, with its flip flags. */
    readonly gid?: number;
    readonly shape: 'rectangle' | 'ellipse' | 'point' | 'polygon' | 'polyline' | 'text';
    readonly points?: readonly {
        readonly x: number;
        readonly y: number;
    }[];
    readonly text?: string;
    readonly properties: TileMapProperties;
}
/** A layer of objects: its name, offset, opacity and objects. */
export interface ObjectLayerData {
    readonly type: 'object';
    readonly name: string;
    readonly offsetX: number;
    readonly offsetY: number;
    readonly opacity: number;
    readonly visible: boolean;
    readonly properties: TileMapProperties;
    readonly objects: readonly TileMapObject[];
}
/** A layer of a map: tiles or objects. */
export type TileMapLayerData = TileLayerData | ObjectLayerData;
/** A map as plain, frozen data: what a tile map is made from. */
export interface TileMapData {
    readonly orientation: 'orthogonal';
    /** Cells across and down, and the size of one. */
    readonly width: number;
    readonly height: number;
    readonly tileWidth: number;
    readonly tileHeight: number;
    readonly infinite: boolean;
    readonly backgroundColor: number | undefined;
    readonly properties: TileMapProperties;
    readonly tilesets: readonly TileSetData[];
    /** Back to front. Layers inside groups are given with the names of their groups before theirs, `group/layer`. */
    readonly layers: readonly TileMapLayerData[];
}
/** Tilesets kept in files of their own, for importing a map from Tiled. */
export interface TiledImportOptions {
    /** Tilesets kept in files of their own, by the `source` the map names, as the JSON Tiled writes for them. */
    readonly tilesets?: Readonly<Record<string, unknown>>;
}
/** What a cell holds: its tile, tileset and flips, and the tile's properties. */
export interface TileInfo {
    /** The global id, without flip flags. */
    readonly gid: number;
    readonly tileset: TileSetData;
    /** The id inside its set. */
    readonly id: number;
    readonly flippedHorizontally: boolean;
    readonly flippedVertically: boolean;
    readonly flippedDiagonally: boolean;
    readonly properties: TileMapProperties;
}
/** A chunk of a layer drawn as one: its first cell, whether it shows, and its meshes. */
export interface TileMapChunk {
    /** The first cell of the chunk. */
    readonly column: number;
    readonly row: number;
    readonly visible: boolean;
    /** One mesh for each tileset the chunk draws from. */
    readonly meshes: readonly {
        readonly tileset: string;
        readonly mesh: Mesh2D;
        readonly geometry: TexturedGeometry2D;
        readonly tiles: number;
    }[];
}
/** A layer as drawn: its name and data, its display object and its chunks. */
export interface TileMapLayer {
    readonly name: string;
    readonly data: TileLayerData;
    readonly display: DisplayObjectContainer;
    readonly chunks: readonly TileMapChunk[];
}
/** A tile map to make: its map, its tileset textures and the size of its chunks. */
export interface TileMapOptions {
    readonly map: TileMapData;
    /** The image of each tileset that is drawn, by its name. A set without one cannot be drawn. */
    readonly textures: Readonly<Record<string, AssetLease<Texture>>>;
    /** Cells across and down in one chunk, 4 to 128. Defaults to 32. */
    readonly chunkSize?: number;
}
/** A map drawn: one container for each tile layer, cut into chunks of meshes that can be left out when they cannot be seen. */
export interface TileMap {
    readonly state: 'active' | 'closed';
    readonly data: TileMapData;
    /** Holds the layers back to front. Put it in the world. */
    readonly display: DisplayObjectContainer;
    readonly layers: readonly TileMapLayer[];
    layer(name: string): TileMapLayer;
    /** The tile at a cell of a layer, or undefined for none or a cell outside it. */
    tileAt(layer: string, column: number, row: number): TileInfo | undefined;
    /** Puts a tile, with its flip flags, at a cell, or takes it away with 0. Its chunk is drawn again. */
    setTile(layer: string, column: number, row: number, gid: number): void;
    /** What a tile says of itself, by global id. */
    propertiesOf(gid: number): TileMapProperties;
    /** The cell under a point of the map, and the top left corner of a cell. */
    cellAt(x: number, y: number): {
        readonly column: number;
        readonly row: number;
    };
    cellOrigin(column: number, row: number): {
        readonly x: number;
        readonly y: number;
    };
    /** Shows only the chunks that meet a rectangle of the map. Returns how many chunks show. */
    cull(view: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    }): number;
    /** Takes the meshes off the display and lets go of them. A scope can own a tile map through this. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/tilemap/tileMapDraw.d.ts' {
import type { TileMap, TileMapOptions } from '__egret_types_egret3d__/packages/engine/dist/tilemap/tilemapTypes.d.ts';
/**
 * A map drawn from its tilesets. Each tile layer is a container of chunks, and each chunk one mesh
 * for each tileset it draws from, so that a large map is a few hundred meshes, not a node per tile.
 */
export function createTileMap(options: TileMapOptions): TileMap;
}
declare module '__egret_types_egret3d__/packages/engine/dist/particles.d.ts' {
/** Optional 2D particles: emitters drawn as one mesh each, moved by the time a game gives them. */
export { createParticleEmitter } from '__egret_types_egret3d__/packages/engine/dist/particles/particleEmitter.d.ts';
export type { ParticleBurstSite, ParticleEmitter, ParticleEmitterOptions, ParticleRange, ParticleShape, ParticleSnapshot, ParticleView } from '__egret_types_egret3d__/packages/engine/dist/particles/particleTypes.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/particles/particleEmitter.d.ts' {
import type { ParticleEmitter, ParticleEmitterOptions } from '__egret_types_egret3d__/packages/engine/dist/particles/particleTypes.d.ts';
/** A stream of particles over one texture, drawn as one mesh that is built again each update. */
export function createParticleEmitter(options: ParticleEmitterOptions): ParticleEmitter;
}
declare module '__egret_types_egret3d__/packages/engine/dist/particles/particleTypes.d.ts' {
import type { AssetLease, DisplayObjectContainer, Texture } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
/** A value picked once for each particle, evenly between the two ends; a number is both ends. */
export type ParticleRange = number | readonly [number, number];
/** Where particles are born, around the place of the emitter. */
export type ParticleShape = {
    readonly kind: 'point';
} | {
    readonly kind: 'rectangle';
    readonly width: number;
    readonly height: number;
} | {
    readonly kind: 'circle';
    readonly radius: number;
    readonly edge?: boolean;
};
/** An emitter to make: its texture and how many particles, and how they are born, move, grow, fade and turn. */
export interface ParticleEmitterOptions {
    /** The image of each particle: the whole of the texture. */
    readonly texture: AssetLease<Texture>;
    /** The most particles alive at once, 1 to 16384. Defaults to 512. */
    readonly maxParticles?: number;
    /** Particles born each second while the emitter runs. Defaults to 50. */
    readonly rate?: number;
    /** Seconds a particle lives. Defaults to 1. */
    readonly lifetime?: ParticleRange;
    /** Units a second. Defaults to 100. */
    readonly speed?: ParticleRange;
    /** Degrees of the direction a particle sets off in; 0 is right, 90 down. Defaults to [0, 360]. */
    readonly angle?: ParticleRange;
    /** Units a second, every second, across and down. Defaults to none. */
    readonly gravity?: {
        readonly x: number;
        readonly y: number;
    };
    /** How much of its speed a particle loses each second, as a rate: 0 none. Defaults to 0. */
    readonly drag?: number;
    /** The width and height of a particle in units at the scale of 1. Defaults to 8. */
    readonly size?: number | {
        readonly width: number;
        readonly height: number;
    };
    /** The scale a particle is born with and dies with. Default to 1. */
    readonly startScale?: ParticleRange;
    readonly endScale?: ParticleRange;
    /** The alpha it is born with and dies with. Default to 1 and 0. */
    readonly startAlpha?: number;
    readonly endAlpha?: number;
    /** The tint it is born with and dies with, as 0xRRGGBB. Default to white. */
    readonly startColor?: number;
    readonly endColor?: number;
    /** Degrees it is born turned by, and turns by each second. Default to 0. */
    readonly rotation?: ParticleRange;
    readonly spin?: ParticleRange;
    readonly shape?: ParticleShape;
    /** The same seed gives the same particles for the same updates. Defaults to 1. */
    readonly seed?: number;
    /** Whether it starts running. Defaults to true. */
    readonly running?: boolean;
    /** Seconds after which it stops by itself. Defaults to running until stopped. */
    readonly duration?: number;
    /**
     * How the particles are combined with what is under them, as `DisplayObject.blendMode`: `add` for glows and sparks.
     * Defaults to `normal`. The same as setting `blendMode` on `emitter.display` after it is made.
     */
    readonly blendMode?: 'normal' | 'add' | 'multiply' | 'screen' | 'erase';
}
/** An emitter as it is now: how many particles live, were born and were refused, and its time. */
export interface ParticleSnapshot {
    readonly alive: number;
    readonly born: number;
    /** Particles that could not be born because the most were alive. */
    readonly refused: number;
    readonly running: boolean;
    readonly time: number;
}
/** A place and a count for one burst in a batch. */
export interface ParticleBurstSite {
    readonly x: number;
    readonly y: number;
    readonly count: number;
}
/** One live particle: where it is and how fast it moves, its age, scale, alpha, color and rotation. */
export interface ParticleView {
    readonly x: number;
    readonly y: number;
    readonly vx: number;
    readonly vy: number;
    /** 0 when born, 1 when it dies. */
    readonly age: number;
    readonly scale: number;
    readonly alpha: number;
    readonly color: number;
    readonly rotation: number;
}
/**
 * Particles drawn as one mesh. Put `display` in the world; the emitter is a place inside it, and a
 * particle stays where it was born when the emitter moves. It keeps no clock: `update` moves it.
 */
export interface ParticleEmitter {
    readonly state: 'active' | 'closed';
    readonly display: DisplayObjectContainer;
    /** The place particles are born around. */
    x: number;
    y: number;
    readonly running: boolean;
    readonly alive: number;
    start(): void;
    /** Stops new particles; those alive live out their lives. */
    stop(): void;
    /** Makes this many particles at once, running or not. */
    burst(count: number): void;
    /**
     * Makes bursts in order at up to 16,384 sites and 1,048,576 requested particles, then builds the mesh once.
     * Every coordinate must be finite and each count a nonnegative safe integer. The final place is that of
     * the last site, even if its count is zero; an empty batch does nothing.
     */
    burstAtMany(sites: readonly ParticleBurstSite[]): void;
    /** Takes every particle away at once. */
    clear(): void;
    update(seconds: number): void;
    /** Each particle alive, in the order they are drawn. For checks and tools. */
    particles(): readonly ParticleView[];
    snapshot(): ParticleSnapshot;
    /** Takes the mesh off the display and lets go of it. A scope can own an emitter through this. */
    dispose(): void;
}
}
declare module '__egret_types_egret3d__/packages/engine/dist/physics2d.d.ts' {
/** Optional 2D collision and simple physics: bodies without turning, distance and rope joints, queries, and character movement. */
export { createPhysicsWorld } from '__egret_types_egret3d__/packages/engine/dist/physics2d/physics2dWorld.d.ts';
export type { PhysicsBody, PhysicsBodyKind, PhysicsBodyOptions, PhysicsContact, PhysicsJoint, PhysicsJointOptions, PhysicsMoveResult, PhysicsRayHit, PhysicsShape, PhysicsSnapshot, PhysicsTileColliders, PhysicsVector, PhysicsWorld, PhysicsWorldOptions } from '__egret_types_egret3d__/packages/engine/dist/physics2d/physics2dTypes.d.ts';
}
declare module '__egret_types_egret3d__/packages/engine/dist/physics2d/physics2dWorld.d.ts' {
import type { PhysicsWorld, PhysicsWorldOptions } from '__egret_types_egret3d__/packages/engine/dist/physics2d/physics2dTypes.d.ts';
/** A world of bodies that move, meet and push each other apart, in fixed steps, without turning. */
export function createPhysicsWorld(options?: PhysicsWorldOptions): PhysicsWorld;
}
declare module '__egret_types_egret3d__/packages/engine/dist/physics2d/physics2dTypes.d.ts' {
import type { DisplayObject } from '__egret_types_egret3d__/packages/runtime/dist/index.d.ts';
/** A 2D vector of the physics world. */
export interface PhysicsVector {
    readonly x: number;
    readonly y: number;
}
/** A shape about the place of its body. A box and a polygon turn with the body; a circle has no turn to show. */
export type PhysicsShape = {
    readonly kind: 'circle';
    readonly radius: number;
} | {
    readonly kind: 'box';
    readonly width: number;
    readonly height: number;
} | {
    readonly kind: 'polygon';
    readonly points: readonly PhysicsVector[];
};
/** A static body never moves; a kinematic one moves by its speed alone and pushes; a dynamic one is moved by everything. */
export type PhysicsBodyKind = 'static' | 'kinematic' | 'dynamic';
/** A body to add: its kind and shape, where it is and how it moves, its material, its layers and what it moves. */
export interface PhysicsBodyOptions {
    readonly kind?: PhysicsBodyKind;
    readonly shape: PhysicsShape;
    readonly x?: number;
    readonly y?: number;
    /** Degrees. */
    readonly angle?: number;
    readonly vx?: number;
    readonly vy?: number;
    /** Mass for each unit of area of a dynamic body. Defaults to 1. */
    readonly density?: number;
    /** How much of the speed into a contact comes back out of it, 0 to 1. Defaults to 0. */
    readonly restitution?: number;
    /** How much a contact holds against sliding, 0 to 1 and more. Defaults to 0.3. */
    readonly friction?: number;
    /** How much of the world's gravity the body feels. Defaults to 1. */
    readonly gravityScale?: number;
    /** The groups the body is in, and the groups it meets, as bits. Default to 1 and every group. */
    readonly layer?: number;
    readonly mask?: number;
    /** A sensor tells of what enters and leaves it and pushes nothing. */
    readonly sensor?: boolean;
    /** A display object placed where the body is, and turned as it is, after each step. */
    readonly display?: DisplayObject;
    /** Whatever the game keeps with the body. */
    readonly data?: unknown;
}
/** A body in the physics world: its place and motion, its material and layers, and the calls that push it. */
export interface PhysicsBody {
    readonly id: number;
    /** What it is now; `setKind` changes it. */
    readonly kind: PhysicsBodyKind;
    readonly shape: PhysicsShape;
    /** Infinity unless it is dynamic. */
    readonly mass: number;
    readonly sensor: boolean;
    readonly state: 'active' | 'removed';
    x: number;
    y: number;
    angle: number;
    vx: number;
    vy: number;
    restitution: number;
    friction: number;
    gravityScale: number;
    layer: number;
    mask: number;
    data: unknown;
    /** Adds speed at once: an impulse divided by the mass. */
    applyImpulse(x: number, y: number): void;
    /** Adds to the force on the body for the next step. */
    applyForce(x: number, y: number): void;
    /**
     * Makes it static, kinematic or dynamic, keeping its place, its contacts, its joints and what the game keeps with it:
     * a weight held up until its rope is cut, a crate that falls once struck. A static body stops; one made dynamic has the
     * mass of its density, as given when it was added. The change takes effect from the next step.
     */
    setKind(kind: PhysicsBodyKind): void;
    /** The box around the body, in the world. */
    bounds(): {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    };
}
/**
 * A joint to add between two bodies, or between a body and a fixed point of the world. `'distance'` keeps the two
 * anchors at one length, as a rod; `'rope'` keeps them no further apart than it, and lets them come closer, as a rope.
 * A distance joint of length 0 pins a body to a point, as a pendulum's bob is pinned to its string.
 */
export interface PhysicsJointOptions {
    readonly kind: 'distance' | 'rope';
    readonly a: PhysicsBody;
    /** The other body. Without it the joint holds `a` to `point`, a place in the world. */
    readonly b?: PhysicsBody;
    readonly point?: PhysicsVector;
    /** Where on each body the joint is held, from its centre, turned with the body's angle. Default to the centre. */
    readonly anchorA?: PhysicsVector;
    readonly anchorB?: PhysicsVector;
    /** Defaults to the distance between the anchors when the joint is added. */
    readonly length?: number;
    /** How firmly a distance joint keeps its length, from above 0 (a soft spring) to 1 (a rod). Defaults to 1. */
    readonly stiffness?: number;
}
/** A joint of the world: its kind, its bodies and its length, which can change, as a rope that is wound in. */
export interface PhysicsJoint {
    readonly kind: 'distance' | 'rope';
    readonly a: PhysicsBody;
    readonly b: PhysicsBody | undefined;
    readonly state: 'active' | 'removed';
    length: number;
    /** How far apart its anchors are now. */
    distance(): number;
}
/** Two bodies that began or ended touching, with the normal between them. */
export interface PhysicsContact {
    readonly type: 'begin' | 'end';
    readonly a: PhysicsBody;
    readonly b: PhysicsBody;
    /** From a to b, at the moment the contact began or was last seen. */
    readonly normal: PhysicsVector;
    /** One of the two is a sensor: nothing was pushed. */
    readonly sensor: boolean;
}
/** What a ray hit: the body, where, its normal, and how far along the ray. */
export interface PhysicsRayHit {
    readonly body: PhysicsBody;
    readonly point: PhysicsVector;
    readonly normal: PhysicsVector;
    /** How far along the ray, from 0 at its start to 1 at its end. */
    readonly fraction: number;
}
/** Where a moved body ended up, and the normals of what it hit on the way. */
export interface PhysicsMoveResult {
    readonly x: number;
    readonly y: number;
    /** Whether anything stopped any of the movement. */
    readonly collided: boolean;
    /** The normals of what it slid along, pointing away from it. */
    readonly normals: readonly PhysicsVector[];
}
/** A physics world to make: its gravity, its step and iterations, and its limits. */
export interface PhysicsWorldOptions {
    /** Units a second, every second. Defaults to 0 across and 0 down. */
    readonly gravity?: PhysicsVector;
    /** The seconds of one step. A step is always this long, whatever time is given. Defaults to 1/60. */
    readonly fixedStep?: number;
    /** The most steps one update takes, so that a long pause does not freeze the game catching up. Defaults to 8. */
    readonly maxSteps?: number;
    /** Rounds of resolving contacts each step. Defaults to 8. */
    readonly iterations?: number;
    /** Bodies that meet slower than this, in units a second, do not bounce, so that what rests stays at rest. Defaults to twice the
     *  speed gravity gives in one step, and at least 1. */
    readonly bounceThreshold?: number;
    /** The side of a cell of the grid that finds which bodies may touch. Defaults to 64. */
    readonly cellSize?: number;
    /** The most bodies, 1 to 65536. Defaults to 4096. */
    readonly maxBodies?: number;
}
/** A grid of solid tiles to collide with: its size in tiles, its tile size, which are solid and where it is. */
export interface PhysicsTileColliders {
    readonly columns: number;
    readonly rows: number;
    readonly tileWidth: number;
    readonly tileHeight: number;
    /** Whether a cell is solid. Solid cells next to each other are made into as few boxes as can be. */
    solid(column: number, row: number): boolean;
    /** Where cell (0, 0) begins in the world. Defaults to (0, 0). */
    readonly x?: number;
    readonly y?: number;
    readonly layer?: number;
    readonly friction?: number;
}
/** The physics world as it is now: its bodies, contacts and steps. */
export interface PhysicsSnapshot {
    readonly bodies: number;
    readonly contacts: number;
    readonly steps: number;
    /** Seconds given but not yet stepped. */
    readonly pending: number;
}
/** A world of 2D bodies that collide, without turning: simple, steady physics for a 2D game. It keeps no clock. */
export interface PhysicsWorld {
    readonly state: 'active' | 'closed';
    gravity: PhysicsVector;
    readonly bodies: readonly PhysicsBody[];
    addBody(options: PhysicsBodyOptions): PhysicsBody;
    removeBody(body: PhysicsBody): void;
    /** Static boxes for the solid cells of a grid, such as the walls of a tile map. */
    addTileColliders(grid: PhysicsTileColliders): readonly PhysicsBody[];
    /** Takes the time given in fixed steps, and leaves the rest for the next update. Returns the steps taken. */
    step(seconds: number): number;
    /** Joins two bodies, or a body and a point. A joint goes with either of its bodies when that is removed. */
    addJoint(options: PhysicsJointOptions): PhysicsJoint;
    removeJoint(joint: PhysicsJoint): void;
    readonly joints: readonly PhysicsJoint[];
    /**
     * Told each contact that begins and ends, after the step it happened in, once that step is done. A listener may change
     * the world: add and remove bodies and joints, push bodies, change their kind. What it changes takes effect from the
     * next step, and a body it removes tells the end of its contacts at once. It may not call `step`.
     */
    onContact(listener: (contact: PhysicsContact) => void): () => void;
    /** The bodies whose shapes hold a point, or meet a rectangle. */
    queryPoint(x: number, y: number, mask?: number): readonly PhysicsBody[];
    queryRect(rect: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    }, mask?: number): readonly PhysicsBody[];
    /** The first body a segment meets, sensors left out. */
    raycast(from: PhysicsVector, to: PhysicsVector, mask?: number): PhysicsRayHit | undefined;
    /** Moves a body by a distance at once, sliding along what is solid instead of passing into it. For characters. */
    moveAndSlide(body: PhysicsBody, dx: number, dy: number): PhysicsMoveResult;
    snapshot(): PhysicsSnapshot;
    /** Removes every body. A scope can own a world through this. */
    dispose(): void;
}
}
