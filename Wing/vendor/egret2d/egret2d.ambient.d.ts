declare module '__egret_types_egret2d__/packages/engine/dist/web/play.d.ts' {
export { play, PlayText } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
export type { ScreenPin } from '__egret_types_egret2d__/packages/engine/dist/web/screen.d.ts';
export type { PlayActivationSource, PlayTapActivation, PlayViewActivation } from '__egret_types_egret2d__/packages/engine/dist/web/play/playActivation.d.ts';
export type { PlayBurstOptions, PlayButton, PlayButtonOptions, PlayGame, PlayImageOptions, PlayKeys, PlayMusic, PlayMotion, PlayOptions, PlayPin, PlayPinOptions, PlayUiScale, PlayPointer, PlayPointerLockOptions, PlayPointerLockResult, PlaySfx, PlayTextOptions, PlayTiles, PlayTilesOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
export { PlayBar, verticalPlayWords, wrapPlayWords } from '__egret_types_egret2d__/packages/engine/dist/web/play/playWidgets.d.ts';
export type { PlayBarOptions, PlayMenuOptions, PlaySayOptions, PlayToastOptions, PlayToastPlacement, PlayToastHandle } from '__egret_types_egret2d__/packages/engine/dist/web/play/playWidgets.d.ts';
export { SFX_PRESETS, isSfxRecipe, synthesizeSfx } from '__egret_types_egret2d__/packages/engine/dist/web/play/playSfx.d.ts';
export { MUSIC_MOODS, MUSIC_PARTS, composeMusic, musicMix } from '__egret_types_egret2d__/packages/engine/dist/web/play/playMusic.d.ts';
export type { MusicMood, MusicOptions, MusicPart, MusicPiece } from '__egret_types_egret2d__/packages/engine/dist/web/play/playMusic.d.ts';
export type { PlayFloatingStickOptions, PlayStickOptions, PlayTouchButtonOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playTouch.d.ts';
export { createPlayTouchPad, replayPlayTouchTrace } from '__egret_types_egret2d__/packages/engine/dist/web/play/playTouchPad.d.ts';
export type { PlayTouchFrame, PlayTouchPad, PlayTouchPadOptions, PlayTouchRole, PlayTouchStep, PlayTouchTrace } from '__egret_types_egret2d__/packages/engine/dist/web/play/playTouchPad.d.ts';
export type { SfxRecipe, SfxTone, SfxWave } from '__egret_types_egret2d__/packages/engine/dist/web/play/playSfx.d.ts';
export type { PlayViewEditOptions, PlaySelectChoice, PlaySelectOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playView.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts' {
import { Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { DisplayObject, Engine, Graphics, Motion, Scope } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { Random } from '__egret_types_egret2d__/packages/engine/dist/kit.d.ts';
import type { BrowserGamepadInput } from '__egret_types_egret2d__/packages/engine/dist/web/gamepad.d.ts';
import type { ScreenPin } from '__egret_types_egret2d__/packages/engine/dist/web/screen.d.ts';
import { createBrowserFrameLoop } from '__egret_types_egret2d__/packages/engine/dist/web/loop.d.ts';
import type { BrowserGame, BrowserGameBackend, BrowserGameOptions, BrowserGameWarning } from '__egret_types_egret2d__/packages/engine/dist/web/game.d.ts';
import { createPlayTexts, PlayText } from '__egret_types_egret2d__/packages/engine/dist/web/play/playText.d.ts';
import type { PlayTextOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playText.d.ts';
import type { BrowserWakeLockStatus } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserWakeLock.d.ts';
import type { PlayStickOptions, PlayTouchButtonOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playTouch.d.ts';
import { createPlayAudio } from '__egret_types_egret2d__/packages/engine/dist/web/play/playAudio.d.ts';
import type { PlayTiles, PlayTilesOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playOverlap.d.ts';
import type { PlayMusic, PlaySfx } from '__egret_types_egret2d__/packages/engine/dist/web/play/playAudio.d.ts';
import type { PlayBar, PlayBarOptions, PlayMenuOptions, PlaySayOptions, PlayToastOptions, PlayToastHandle } from '__egret_types_egret2d__/packages/engine/dist/web/play/playWidgets.d.ts';
import type { PlayConfirmOptions, PlayHint, PlayHints, PlayLoadingOptions, PlaySelectChoice, PlaySelectOptions, PlayView, PlayViewOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playView.d.ts';
import type { Badges, CompactOptions, Request } from '__egret_types_egret2d__/packages/engine/dist/web/play/viewParts.d.ts';
import type { ViewDescription } from '__egret_types_egret2d__/packages/engine/dist/web/view.d.ts';
import type { UiSemantics } from '__egret_types_egret2d__/packages/engine/dist/semantics.d.ts';
import type { GestureDrag, GesturePinch, GesturePoint, GestureSwipe } from '__egret_types_egret2d__/packages/engine/dist/web/gestures.d.ts';
import type { PlayTapActivation } from '__egret_types_egret2d__/packages/engine/dist/web/play/playActivation.d.ts';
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
     * The orientation the game is made for. `'any'` unless given: the game fills the window whatever its shape. With
     * `'landscape'` or `'portrait'`, a window of the other shape shows the game a quarter turned on a phone or a tablet,
     * where the main pointer is a finger: it fills the screen, and the player turns the device. `game.screen`,
     * `game.safe`, the pointer, touch controls, views and text fields are turned with it; elements of the page's own over
     * the game are not. Beside a mouse the game stays upright, in the largest box of its design's shape in the middle of
     * the window. While text is typed the game stays turned, or not turned, as it was. In a mini-game the host turns the
     * screen, and this changes nothing; nor does it with `canvas`, which the page places itself.
     */
    readonly orientation?: 'any' | 'portrait' | 'landscape';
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
    /** What a frame is cleared to, and the colour at the edges of a stage that fills its window. Black unless given. */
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
    /** Include shared 2D preparation counts on submitted frames. */
    readonly measureSharedFrames?: boolean;
    /**
     * Continuous draws each display frame (the default). On-demand retains a static 2D frame until the scene, input
     * or canvas size changes. The clock and update still run on each display frame, or on as many as `frameRate` allows.
     */
    readonly renderMode?: 'continuous' | 'on-demand';
    /**
     * The most steps and frames a second, a number from 10 to 1000: 30 spares a phone's battery and keeps it cooler. It
     * sets how often the game steps, not how fast it goes: `update` is given the time since the step before. Without it
     * every frame of the display is one, 120 a second on a 120 Hz screen. `game.frameRate` changes it later.
     */
    readonly frameRate?: number | undefined;
    /** Opt-in budget for Canvas label and paragraph work; omitted keeps the existing immediate path. */
    readonly textWorkBudgetMs?: number;
    /** With a text budget, pace new Canvas jobs only while this predicate returns true. */
    readonly textWorkBudgetWhen?: () => boolean;
    /**
     * The font of the texts that name none, the game's own buttons, views, hints and questions included: a CSS font
     * family list, such as `'"Segoe UI", "Microsoft YaHei", sans-serif'`, in which a generic family is the browser's own
     * face. `'sans-serif'` unless given; `game.fontFamily` changes it.
     */
    readonly fontFamily?: string;
    /** Told of what stopped the game. Without it the failure is thrown where the console shows it. */
    readonly onError?: (error: unknown) => void;
    /**
     * Told of what the game should know before it shows: a frame near its limit of images, a frame not drawn for holding
     * more images, effects or shapes than a frame may, words that could not be drawn. Without it they are not told; the
     * engine writes nothing to the console.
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
    /**
     * The most display nodes the pointer input of the game may visit to find what a contact is over, a whole number from
     * 1 to 65,536, as `inputMaxNodes` of the browser game. 65,536 unless given.
     */
    readonly inputMaxNodes?: number;
    /** Opt into explicit retained GPU backgrounds, on WebGL2 or WebGPU (game.browser.staticLayers). */
    readonly staticLayers?: boolean;
    /**
     * Render pixels per stage unit. Layout, input and semantic bounds stay in stage units. The device's ratio unless
     * given, and then never more than 2, however large the window shows the stage. `'screen'`: as many as a unit covers on
     * the screen when the game begins, rounded up, as Egret 5 draws, so that words and pictures stay sharp in a large
     * window; fewer on a very large screen, where a frame could not hold an effect on the whole stage. With a `canvas` of
     * the page's own, and in a native app, `'screen'` is as when it is not given.
     */
    readonly pixelRatio?: number | 'screen';
    /**
     * How translucent things mix with what is under them. `'srgb'` unless given: as a 2D canvas and Egret 5 mix
     * them, so a white at 10% over a dark ground is a faint white. `'linear'` mixes light as it is, as the engine
     * does by default; translucent light colours then look stronger.
     */
    readonly blendSpace?: 'linear' | 'srgb';
    /** Under what name `game.save` keeps its values in the page's storage. The page's path unless given. */
    readonly saveKey?: string;
    /**
     * What `game.image` and `game.browser.loadTexture` transcode KTX2 pictures with, as the `ktx2` option of the browser
     * game: `{ transcoder }`, lent and not closed, or `{ transcoderUrl, wasmUrl, workers }`, of which the game makes a
     * transcoder when it loads its first KTX2 picture and which it closes when it ends.
     */
    readonly ktx2?: BrowserGameOptions['ktx2'];
    /**
     * Less motion for a player who asks for it: shakes are left out and flashes are faint. The system's
     * `prefers-reduced-motion` unless given, followed as the player changes it; `game.reducedMotion` changes it later.
     */
    readonly reducedMotion?: boolean;
}
export { PlayText } from '__egret_types_egret2d__/packages/engine/dist/web/play/playText.d.ts';
export type { PlayTextOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playText.d.ts';
export type { PlayLoop, PlayMusic, PlaySfx } from '__egret_types_egret2d__/packages/engine/dist/web/play/playAudio.d.ts';
export type { PlayTiles, PlayTilesOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playOverlap.d.ts';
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
     * goes on counting at the edge of the screen while the pointer is locked. To the right and down as the game is seen.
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
/** The part of a page's storage that `game.save` and `game.load` use. */
export interface PlaySaveStorage {
    getItem(name: string): string | null;
    setItem(name: string, value: string): void;
}
/** `game.save` and `game.load`, and what the window tells of storage that another page of the origin changed. */
export interface PlaySaves {
    save(key: string, value: unknown): void;
    load<T>(key: string, fallback: T): T;
    /** Another page changed what `storage` holds under `name`, or, given `null`, cleared it. */
    changed(name: string | null): void;
}
/**
 * Saves of a game, as JSON, in `storage` under the name `name` gives each key. A value is also kept for the visit,
 * so that a full or blocked storage, or a page without one, loses nothing until the page closes.
 *
 * A save of the value storage already holds under its name, as this game last wrote or read it there, is not written
 * again. A WeChat mini game's storage writes synchronously, and a game that saves its state every frame would
 * otherwise write every frame. Knowing what storage holds takes no read of it.
 */
export function playSaves(storage: PlaySaveStorage | undefined, name: (key: string) => string): PlaySaves;
/** The mouse buttons of `game.pointer`, from the pointer and mouse events of the game's surface. */
export interface PlayMouseButtons {
    /** The browser's bitmask, 1 primary, 2 secondary, 4 auxiliary, while the mouse that pressed on the surface holds. */
    readonly buttons: number;
    /** Bits that went down, or came up, since the last update. */
    readonly pressed: number;
    readonly released: number;
    /** A `pointerdown` on the surface. */
    down(event: PointerEvent): void;
    /** A `pointermove`, `pointerup` or `pointercancel` of the window. */
    move(event: PointerEvent): void;
    up(event: PointerEvent): void;
    cancel(event: PointerEvent): void;
    /** A `mousedown` or `mouseup` of the window. */
    mouse(event: MouseEvent): void;
    /** Every button let go, as a change of the lock, a blur or a hidden page does. */
    clear(): void;
    /** The update has read the edges. */
    endStep(): void;
}
/**
 * The mouse buttons on `surface`: those of a mouse that pressed on it, or of any while the pointer is locked to it.
 * The window's mouse events are read as well as the pointer events, as a second button pressed while the first is
 * held is told by `mousedown` and `mouseup` alone.
 *
 * A browser also sends mouse events for a finger's tap, after the touch's own pointer events, and for a pen, for
 * pages that know only the mouse. They are the same press again, which the pointer events have told as `pressed`,
 * and are left out. A mouse event is the mouse's own when the last pointer event seen was a mouse's: the mouse sends
 * one before each of its mouse events (a `pointerdown`, or a `pointermove` for a second button), and a browser sends
 * none of the mouse kind for the events it makes for a finger or a pen. Chromium also marks those it makes for a touch.
 */
export function playMouseButtons(surface: EventTarget, ownsLock: () => boolean): PlayMouseButtons;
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
    /**
     * `'portrait'` while the window is taller than it is wide, `'landscape'` otherwise. Shown turned, as the option
     * `orientation` has it, the game is what the player sees: a landscape game says `'landscape'` in an upright window.
     */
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
    /**
     * The most steps and frames a second, as the option `frameRate` gives it, or undefined for every frame of the display.
     * It can be set at any time, as by a choice of 30 or 60 in the game's settings, and a restart keeps it. A number
     * outside 10 to 1000 is refused.
     */
    frameRate: number | undefined;
    /**
     * The font of the texts made from now on that name none, as the option `fontFamily` gives it: a CSS font family
     * list. A text keeps the font it was made with. What is not a list of at most 256 characters is refused.
     */
    fontFamily: string;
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
    /**
     * A line of text. Its size is known as soon as it is made, measured in its font; its words appear a moment after,
     * and nothing has to wait for them.
     */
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
    /** Calls a function once, in the first step that ends after so many seconds of play. The function returned calls it off. */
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
     * Keeps the screen from dimming and locking while `on` is true: for an idle game, a replay or a long scene that the
     * player watches without touching. The page's screen wake lock is asked for within the call; while the page is
     * hidden the browser lets it go, and it is asked for again when the page is shown. The promise gives `wakeLock` once
     * the platform has answered and is never rejected: a refusal or a page without the lock is read there, not thrown.
     * Asking again while the lock is held or asked for asks nothing. A restart leaves it as it is; `dispose` lets it go,
     * and afterwards the promise gives `'off'`.
     */
    keepAwake(on: boolean): Promise<BrowserWakeLockStatus>;
    /**
     * What `keepAwake` has come to: `'off'`, `'pending'`, `'held'` while the screen is kept awake, `'hidden'` while the
     * page is, `'denied'` when the platform refused or took it back, and `'unavailable'` without a wake lock to ask.
     */
    readonly wakeLock: BrowserWakeLockStatus;
    /**
     * A picture from an address (a PNG beside the page, say), its middle at `x`, `y`, scaled to `width` and `height`.
     * Given one of the two, it keeps its shape; given neither, its own size. It is smooth, and drawn from its smaller
     * copies when small, unless `smooth: false`, which keeps every texel sharp, for pixel art. A KTX2 picture, which
     * needs the `ktx2` option of `play`, is transcoded to blocks the GPU samples where it can: those have no smaller
     * copies, and are drawn smooth from their one level. It goes on the world layer unless given another, and is a
     * sprite to move, turn, fade and remove.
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
     * has touched the stage, or at once with `always`. Set `floating.area` to start at each admitted fresh touch. While a
     * modal view is open it is hidden and takes no touch.
     */
    touchStick(options?: PlayStickOptions): Sprite;
    /**
     * A round button on the glass that holds a key while a finger is on it: `keys.down('space')` sees it. While a modal
     * view is open it is hidden and takes no touch, and a finger on it lets its key go.
     */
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
/** Internal adaptation point. An injected host owns the frame pump, clock, input and texture pages. */
interface PlaySessionHost {
    readonly game: BrowserGame;
    readonly surface: HTMLCanvasElement;
    readonly events: Window;
    readonly createLoop: typeof createBrowserFrameLoop;
    readonly storage: PlaySaveStorage;
    readonly mixer?: Parameters<typeof createPlayAudio>[0]['mixer'];
    readonly measureTextInk?: Parameters<typeof createPlayTexts>[0]['measureTextInk'];
    /**
     * The host's main pointer, as the CSS `pointer` media feature names it: `'fine'` for a mouse, so that hints start
     * in the keyboard's words. Coarse, a finger, when not given.
     */
    readonly pointer?: 'coarse' | 'fine';
}
/** Shared game logic stays in Play. The public launcher always creates a browser host. */
export function createPlaySession(options: PlayOptions, driver?: PlaySessionHost): Promise<PlayGame>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/index.d.ts' {
export { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
export type { EngineOptions } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
export type { GameClockOptions, GameClockState, GameClockTick, GameClockHandler, GameClock, GameClockSubscription } from '__egret_types_egret2d__/packages/engine/dist/time/gameClockTypes.d.ts';
export type { Tween, TweenState, TweenOptions, TweenEasing } from '__egret_types_egret2d__/packages/engine/dist/time/tweenTypes.d.ts';
export type { AssetGroup, AssetGroupState, AssetGroupOptions } from '__egret_types_egret2d__/packages/engine/dist/assets/assetGroupTypes.d.ts';
export { createEngine } from '__egret_types_egret2d__/packages/engine/dist/core/createEngine.d.ts';
export { createEngineForProfile } from '__egret_types_egret2d__/packages/engine/dist/core/createEngineForProfile.d.ts';
export { animate } from '__egret_types_egret2d__/packages/engine/dist/time/motion.d.ts';
export type { Motion, MotionEasing, MotionEasingName, MotionState } from '__egret_types_egret2d__/packages/engine/dist/time/motion.d.ts';
export { describeErrorCode, setErrorLanguage, getErrorLanguage } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { ErrorLanguage } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export { CancellationController, EgretError, Event, createEventType, EventDispatcher, DisplayObject, DisplayObjectContainer, Scope, Stage } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { EgretErrorOptions, EventType, EventTypeOptions, EventPhase, EventListenerOptions, ScopeState } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { CoordinateQueryOptions } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { BoundsQueryOptions } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { HitTestOptions } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { Point2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export type { CancellationListener, CancellationSignal, Disposable, Releasable, ScopeValue, Diagnostic, DiagnosticHandler, HostAdapter } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export { AssetManager, AssetLease, createAssetType, createAssetRef } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { AssetProvider, AssetAcquireOptions, AssetLoadContext, AssetType, AssetRef } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export { Sprite, Graphics, Shape, Point, Rectangle, Matrix } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { RectangleLike, MatrixLike } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export { createTimer, after } from '__egret_types_egret2d__/packages/engine/dist/time/timer.d.ts';
export { gameDragRuntime } from '__egret_types_egret2d__/packages/engine/dist/input/gameDragDrop.d.ts';
export type { DropTarget, DragSource, DragAndDropOptions, DragAndDrop } from '__egret_types_egret2d__/packages/engine/dist/input/gameDragDrop.d.ts';
export type { Timer, Delayed } from '__egret_types_egret2d__/packages/engine/dist/time/timer.d.ts';
export type { Matrix2D, Rectangle2D, ClipRectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export { IMAGE_LIMITS_2D, createImageData2D, isImageData2D, copyImageData2DPixels } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export type { ImageData2DInput, ImageData2D, TextureRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export { createCompressedImageData2D, isCompressedImageData2D, copyCompressedImageData2DBlocks, premultiplyImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export type { CompressedImageFormat2D, CompressedImageData2DInput, CompressedImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export { createTexturedGeometry2D, isTexturedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export type { TexturedFloatArray2D, TexturedIndexArray2D, TexturedGeometry2DInput, TexturedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export { createSharedMaterial2D, createSharedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export type { SharedMaterialInput2D, SharedMaterial2D, SharedFloatArray2D, SharedIndexArray2D, SharedGeometryInput2D, SharedGeometry2D, TextureViewRegionInput2D, TextureViewRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export { SHARED_FRAME_PROFILE_2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export type { SharedFrameProfile2D, SharedOutputAlpha2D, SharedBlendSpace2D, SharedFrameOptions2D, SharedPage2D, SharedRegion2D, SharedDrawState2D, SharedRectangleCommand2D, SharedImageCommand2D, SharedMeshCommand2D, SharedBarrierCommand2D, SharedEffect2D, SharedGlow2D, SharedRenderCommand2D, SharedRenderFrame2D, SharedRenderHostAdapter } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export { Texture, createTexture, createTextureView, isTexture, Bitmap, Mesh2D } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export { createSequenceClip, SequencePlayer } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { SequenceFrameInput, SequenceClipInput, SequenceClip, SequenceRegion, SequenceSample, SequencePlaybackMode } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export { ByteReader, BYTE_READER_LIMITS } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { ByteOrder } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export { ByteWriter, BYTE_WRITER_LIMITS } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export { createNineSliceGeometry2D } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { NineSliceInsets2D, NineSliceGeometry2DOptions } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export { NineSliceBitmap } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { NineSliceBitmapOptions } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { SequencePlayback, SequencePlaybackState, SequencePlaybackOptions } from '__egret_types_egret2d__/packages/engine/dist/sequence/sequencePlaybackTypes.d.ts';
export { createSpriteSheet } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { SpriteSheet, SpriteSheetFrameInput } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { BitmapResourceSlot, BitmapResourceSlotState } from '__egret_types_egret2d__/packages/engine/dist/assets/bitmapResourceSlot.d.ts';
export type { BitmapBindingTicket } from '__egret_types_egret2d__/packages/engine/dist/assets/bitmapBindingTicket.d.ts';
export type { AtlasFrameLayout } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
export type { DisplaySubtreeTicket } from '__egret_types_egret2d__/packages/engine/dist/core/displaySubtreeTicket.d.ts';
export type { RenderEffect2D, RenderGlow2D, RenderOutline2D } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts' {
import type { DisplaySubtreeTicket } from '__egret_types_egret2d__/packages/engine/dist/core/displaySubtreeTicket.d.ts';
import type { DisplayObject, DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { SharedFrameProfile2D, SharedFrameOptions2D, SharedRenderFrame2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { DiagnosticHandler, HostAdapter } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { AssetManager, AssetRef, Scope, Stage } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { BitmapResourceSlot } from '__egret_types_egret2d__/packages/engine/dist/assets/bitmapResourceSlot.d.ts';
import type { BitmapBindingTicket } from '__egret_types_egret2d__/packages/engine/dist/assets/bitmapBindingTicket.d.ts';
import type { AdmittedGameClockOptions } from '__egret_types_egret2d__/packages/engine/dist/time/gameClock.d.ts';
import type { GameClock, GameClockOptions, GameClockTick } from '__egret_types_egret2d__/packages/engine/dist/time/gameClockTypes.d.ts';
import type { Tween, TweenOptions } from '__egret_types_egret2d__/packages/engine/dist/time/tweenTypes.d.ts';
import type { AssetGroup, AssetGroupOptions } from '__egret_types_egret2d__/packages/engine/dist/assets/assetGroupTypes.d.ts';
import type { ManifestAssetGroup, ManifestBinding, ManifestGroupOptions } from '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceTypes.d.ts';
import type { AdmittedResourceManifest } from '__egret_types_egret2d__/packages/contracts/dist/resources/index.d.ts';
import type { SequencePlayback, SequencePlaybackOptions } from '__egret_types_egret2d__/packages/engine/dist/sequence/sequencePlaybackTypes.d.ts';
import type { Bitmap, SequenceClip } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/core/displaySubtreeTicket.d.ts' {
import { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { DisplayObject, DisplayObjectContainer, EngineContext } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
        captureContent(): import("__egret_types_egret2d__/packages/runtime/dist/index.d.ts").CapturedSharedContent2D;
    }>;
}>;
export {};
}
declare module '__egret_types_egret2d__/packages/runtime/dist/index.d.ts' {
export { CancellationController } from "__egret_types_egret2d__/packages/runtime/dist/CancellationController.d.ts";
export { EgretError } from "__egret_types_egret2d__/packages/runtime/dist/EgretError.d.ts";
export { describeErrorCode, setErrorLanguage, getErrorLanguage } from "__egret_types_egret2d__/packages/runtime/dist/errorHelp.d.ts";
export type { ErrorLanguage } from "__egret_types_egret2d__/packages/runtime/dist/errorHelp.d.ts";
export type { EgretErrorOptions } from "__egret_types_egret2d__/packages/runtime/dist/EgretError.d.ts";
export { Scope, createScope } from "__egret_types_egret2d__/packages/runtime/dist/Scope.d.ts";
export type { ScopeState } from "__egret_types_egret2d__/packages/runtime/dist/Scope.d.ts";
export { Event, createEventType } from "__egret_types_egret2d__/packages/runtime/dist/Event.d.ts";
export type { EventType, EventTypeOptions, EventPhase } from "__egret_types_egret2d__/packages/runtime/dist/Event.d.ts";
export { EventDispatcher } from "__egret_types_egret2d__/packages/runtime/dist/EventDispatcher.d.ts";
export type { EventListenerOptions } from "__egret_types_egret2d__/packages/runtime/dist/EventDispatcher.d.ts";
export { DisplayObject } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts";
export type { CoordinateQueryOptions } from "__egret_types_egret2d__/packages/runtime/dist/displayCoordinates.d.ts";
export type { BoundsQueryOptions } from "__egret_types_egret2d__/packages/runtime/dist/displayBounds.d.ts";
export type { HitTestOptions } from "__egret_types_egret2d__/packages/runtime/dist/displayHitTest.d.ts";
export { DisplayObjectContainer } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts";
export { Stage, createStage } from "__egret_types_egret2d__/packages/runtime/dist/Stage.d.ts";
export type { EngineContext } from "__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts";
export { reportDiagnostic } from "__egret_types_egret2d__/packages/runtime/dist/diagnostics.d.ts";
export { AssetManager, createAssetManager } from "__egret_types_egret2d__/packages/runtime/dist/AssetManager.d.ts";
export type { AssetProvider, AssetAcquireOptions, AssetLoadContext } from "__egret_types_egret2d__/packages/runtime/dist/AssetManager.d.ts";
export type { AssetGroupOperations } from "__egret_types_egret2d__/packages/runtime/dist/assetManagerOwnerState.d.ts";
export { AssetLease } from "__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts";
export { createAssetType, createAssetRef } from "__egret_types_egret2d__/packages/runtime/dist/AssetRef.d.ts";
export type { AssetType, AssetRef } from "__egret_types_egret2d__/packages/runtime/dist/AssetRef.d.ts";
export { Sprite } from "__egret_types_egret2d__/packages/runtime/dist/Sprite.d.ts";
export { Sprite as Shape } from "__egret_types_egret2d__/packages/runtime/dist/Sprite.d.ts";
export { Point, Rectangle, Matrix } from "__egret_types_egret2d__/packages/runtime/dist/geometry.d.ts";
export type { RectangleLike, MatrixLike } from "__egret_types_egret2d__/packages/runtime/dist/geometry.d.ts";
export { Graphics } from "__egret_types_egret2d__/packages/runtime/dist/Graphics.d.ts";
export type { LineStyleOptions, GradientColorStop, GradientBoxMatrix } from "__egret_types_egret2d__/packages/runtime/dist/Graphics.d.ts";
export { collectSharedFrameContent } from "__egret_types_egret2d__/packages/runtime/dist/sharedFrameCapture.d.ts";
export type { CapturedSharedContent2D } from "__egret_types_egret2d__/packages/runtime/dist/sharedFrameCapture.d.ts";
export { Texture, createTexture, createTextureView, isTexture } from "__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts";
export { Bitmap } from "__egret_types_egret2d__/packages/runtime/dist/Bitmap.d.ts";
export { Mesh2D } from "__egret_types_egret2d__/packages/runtime/dist/Mesh2D.d.ts";
export { createSequenceClip } from "__egret_types_egret2d__/packages/runtime/dist/sequenceClip.d.ts";
export type { SequenceFrameInput, SequenceClipInput, SequenceClip, SequenceRegion, SequenceSample, SequencePlaybackMode } from "__egret_types_egret2d__/packages/runtime/dist/sequenceClip.d.ts";
export { SequencePlayer } from "__egret_types_egret2d__/packages/runtime/dist/SequencePlayer.d.ts";
export { ByteReader, BYTE_READER_LIMITS } from "__egret_types_egret2d__/packages/runtime/dist/ByteReader.d.ts";
export type { ByteOrder } from "__egret_types_egret2d__/packages/runtime/dist/ByteReader.d.ts";
export { createDisplayInputOperations } from "__egret_types_egret2d__/packages/runtime/dist/displayInputOperations.d.ts";
export type { DisplayInputOperations } from "__egret_types_egret2d__/packages/runtime/dist/displayInputOperations.d.ts";
export { ByteWriter, BYTE_WRITER_LIMITS } from "__egret_types_egret2d__/packages/runtime/dist/ByteWriter.d.ts";
export { createNineSliceGeometry2D } from "__egret_types_egret2d__/packages/runtime/dist/NineSliceGeometry2D.d.ts";
export type { NineSliceInsets2D, NineSliceGeometry2DOptions } from "__egret_types_egret2d__/packages/runtime/dist/NineSliceGeometry2D.d.ts";
export { NineSliceBitmap } from "__egret_types_egret2d__/packages/runtime/dist/NineSliceBitmap.d.ts";
export type { NineSliceBitmapOptions } from "__egret_types_egret2d__/packages/runtime/dist/NineSliceBitmap.d.ts";
export { createSpriteSheet } from "__egret_types_egret2d__/packages/runtime/dist/spriteSheet.d.ts";
export type { SpriteSheet, SpriteSheetFrameInput } from "__egret_types_egret2d__/packages/runtime/dist/spriteSheet.d.ts";
export type { AtlasFrameLayout } from "__egret_types_egret2d__/packages/runtime/dist/atlasFrameLayout.d.ts";
export type { RenderEffect2D, RenderGlow2D, RenderOutline2D } from "__egret_types_egret2d__/packages/runtime/dist/renderEffect.d.ts";
}
declare module '__egret_types_egret2d__/packages/runtime/dist/CancellationController.d.ts' {
import type { CancellationSignal, DiagnosticHandler } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
/** Owns the mutable signal; consumers receive the read-only cancellation port. */
export class CancellationController {
    private readonly mutableSignal;
    private readonly onDiagnostic;
    readonly signal: CancellationSignal;
    constructor(onDiagnostic?: DiagnosticHandler);
    abort(reason?: unknown): void;
}
}
declare module '__egret_types_egret2d__/packages/contracts/dist/index.d.ts' {
export type { CancellationListener, CancellationSignal } from '__egret_types_egret2d__/packages/contracts/dist/CancellationSignal.d.ts';
export type { Disposable, Releasable, ScopeValue } from '__egret_types_egret2d__/packages/contracts/dist/Disposable.d.ts';
export type { Diagnostic, DiagnosticHandler } from '__egret_types_egret2d__/packages/contracts/dist/Diagnostic.d.ts';
export type { HostAdapter } from '__egret_types_egret2d__/packages/contracts/dist/HostAdapter.d.ts';
export type { Point2D } from '__egret_types_egret2d__/packages/contracts/dist/Point2D.d.ts';
export type { Matrix2D, Rectangle2D, ClipRectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/RenderFrame2D.d.ts';
export { IMAGE_LIMITS_2D, createImageData2D, isImageData2D, copyImageData2DPixels } from '__egret_types_egret2d__/packages/contracts/dist/ImageData2D.d.ts';
export type { ImageData2DInput, ImageData2D, TextureRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/ImageData2D.d.ts';
export { createCompressedImageData2D, isCompressedImageData2D, copyCompressedImageData2DBlocks } from '__egret_types_egret2d__/packages/contracts/dist/CompressedImageData2D.d.ts';
export type { CompressedImageFormat2D, CompressedImageData2DInput, CompressedImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/CompressedImageData2D.d.ts';
export { premultiplyImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/sharedPagePixels2D.d.ts';
export { createTexturedGeometry2D, isTexturedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/TexturedGeometry2D.d.ts';
export type { TexturedFloatArray2D, TexturedIndexArray2D, TexturedGeometry2DInput, TexturedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/TexturedGeometry2D.d.ts';
export { createSharedMaterial2D, isSharedMaterial2D } from '__egret_types_egret2d__/packages/contracts/dist/SharedMaterial2D.d.ts';
export type { SharedMaterialInput2D, SharedMaterial2D } from '__egret_types_egret2d__/packages/contracts/dist/SharedMaterial2D.d.ts';
export { createSharedGeometry2D, isSharedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/SharedGeometry2D.d.ts';
export type { SharedFloatArray2D, SharedIndexArray2D, SharedGeometryInput2D, SharedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/SharedGeometry2D.d.ts';
export type { TextureViewRegionInput2D, TextureViewRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/TextureViewRegion2D.d.ts';
export { SHARED_FRAME_PROFILE_2D } from '__egret_types_egret2d__/packages/contracts/dist/SharedRenderFrame2D.d.ts';
export { decodeSRGBByte } from '__egret_types_egret2d__/packages/contracts/dist/srgbBytes.d.ts';
export type { SharedFrameProfile2D, SharedOutputAlpha2D, SharedBlendSpace2D, SharedFrameOptions2D, SharedPage2D, SharedRegion2D, SharedDrawState2D, SharedRectangleCommand2D, SharedImageCommand2D, SharedMeshCommand2D, SharedBarrierCommand2D, SharedRenderCommand2D, SharedRenderFrame2D, SharedRenderHostAdapter } from '__egret_types_egret2d__/packages/contracts/dist/SharedRenderFrame2D.d.ts';
export type { ProjectId, EntityId, FileId, TransactionId, ProjectRevision, Sha256, JsonValue, JsonObject, ProjectVersionPins, ProjectReference, ProjectEntity, ProjectFileRole, ProjectFile, ProjectSnapshot, ProjectTransactionSource, ProjectTransactionScope, ProjectOperation, ProjectEditTransaction, ProjectRestoreTransaction, ProjectTransaction, ProjectHistory } from '__egret_types_egret2d__/packages/contracts/dist/ProjectFormat.generated.d.ts';
export type { SharedEffect2D, SharedGlow2D } from '__egret_types_egret2d__/packages/contracts/dist/SharedRenderFrame2D.d.ts';
}
declare module '__egret_types_egret2d__/packages/contracts/dist/CancellationSignal.d.ts' {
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
declare module '__egret_types_egret2d__/packages/contracts/dist/Disposable.d.ts' {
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
declare module '__egret_types_egret2d__/packages/contracts/dist/Diagnostic.d.ts' {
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
declare module '__egret_types_egret2d__/packages/contracts/dist/HostAdapter.d.ts' {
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
declare module '__egret_types_egret2d__/packages/contracts/dist/Point2D.d.ts' {
/** An owned logical-coordinate value; query results are frozen at runtime. */
export interface Point2D {
    readonly x: number;
    readonly y: number;
}
}
declare module '__egret_types_egret2d__/packages/contracts/dist/RenderFrame2D.d.ts' {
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
declare module '__egret_types_egret2d__/packages/contracts/dist/ImageData2D.d.ts' {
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
declare module '__egret_types_egret2d__/packages/contracts/dist/CompressedImageData2D.d.ts' {
const compressedImageData2DBrand: unique symbol;
/** The block formats a compressed 2D image can hold. Each block covers 4 x 4 pixels in 16 bytes. */
export type CompressedImageFormat2D = 'astc-4x4' | 'bc7' | 'etc2-rgba8';
/** The size, format and blocks of a compressed image to copy: rows of blocks from the top, blocks from the left. */
export interface CompressedImageData2DInput {
    /** Width in pixels, a multiple of 4. */
    readonly width: number;
    /** Height in pixels, a multiple of 4. */
    readonly height: number;
    readonly format: CompressedImageFormat2D;
    /** Exactly `(width / 4) * (height / 4) * 16` bytes. */
    readonly blocks: Uint8Array<ArrayBuffer>;
    readonly colorSpace?: 'srgb';
    readonly alphaMode?: 'premultiplied';
    readonly origin?: 'top-left';
}
/** An immutable compressed image. The brand conveys no asset or GPU authority. */
export interface CompressedImageData2D {
    readonly [compressedImageData2DBrand]: true;
    readonly width: number;
    readonly height: number;
    readonly format: CompressedImageFormat2D;
    /** Bytes of one row of blocks: 16 for every 4 pixels of width. */
    readonly bytesPerBlockRow: number;
    readonly byteLength: number;
    readonly colorSpace: 'srgb';
    readonly alphaMode: 'premultiplied';
    readonly origin: 'top-left';
}
/** Copies the blocks into an image this module owns; a wrong size, format or byte count is refused. */
export function createCompressedImageData2D(input: CompressedImageData2DInput): CompressedImageData2D;
/** Whether a value is an image made by `createCompressedImageData2D`, without reading any of its properties. */
export function isCompressedImageData2D(value: unknown): value is CompressedImageData2D;
/** A fresh copy of a compressed image's blocks, which the caller owns. */
export function copyCompressedImageData2DBlocks(image: CompressedImageData2D): Uint8Array<ArrayBuffer>;
export {};
}
declare module '__egret_types_egret2d__/packages/contracts/dist/sharedPagePixels2D.d.ts' {
import type { ImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/ImageData2D.d.ts';
/**
 * The bytes a 2D page holds for an image: RGBA, eight bits a channel, rows from the top, colour premultiplied as
 * `egret.alpha8-capped-srgb-pma8/1` says. With `output`, its first `image.byteLength` bytes are written and it is
 * returned; it must hold at least that many bytes. Without it, a new array of exactly that length is returned.
 */
export function premultiplyImageData2D(image: ImageData2D, output?: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer>;
}
declare module '__egret_types_egret2d__/packages/contracts/dist/TexturedGeometry2D.d.ts' {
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
declare module '__egret_types_egret2d__/packages/contracts/dist/SharedMaterial2D.d.ts' {
const sharedMaterial2DBrand: unique symbol;
type Blend = 'normal' | 'add-accumulate' | 'add-preserve' | 'multiply-factor' | 'screen' | 'erase';
type Domain = 'page' | 'region';
type Filter = 'nearest' | 'linear' | 'linear-srgb';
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
    /** 'linear' interpolates light. 'linear-srgb' interpolates premultiplied sRGB codes at level zero before tint. */
    readonly filter?: Filter | undefined;
    /**
     * What is read across, past the edge of what is sampled: its edge held (the default), the image repeated, or, for a
     * whole page, the image mirrored. A region repeats with the period of its untrimmed size, so the margins trimmed from
     * it are transparent in every tile; a region does not mirror.
     */
    readonly addressU?: Address | undefined;
    /** As `addressU`, down. */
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
declare module '__egret_types_egret2d__/packages/contracts/dist/SharedGeometry2D.d.ts' {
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
declare module '__egret_types_egret2d__/packages/contracts/dist/TextureViewRegion2D.d.ts' {
import type { TextureRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/ImageData2D.d.ts';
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
declare module '__egret_types_egret2d__/packages/contracts/dist/SharedRenderFrame2D.d.ts' {
import type { HostAdapter } from '__egret_types_egret2d__/packages/contracts/dist/HostAdapter.d.ts';
import type { ImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/ImageData2D.d.ts';
import type { CompressedImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/CompressedImageData2D.d.ts';
import type { Matrix2D, Rectangle2D, ClipRectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/RenderFrame2D.d.ts';
import type { TexturedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/TexturedGeometry2D.d.ts';
import type { SharedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/SharedGeometry2D.d.ts';
import type { SharedMaterial2D } from '__egret_types_egret2d__/packages/contracts/dist/SharedMaterial2D.d.ts';
import type { TextureViewRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/TextureViewRegion2D.d.ts';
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
/**
 * One image that a frame's commands sample from, with how its pixels are represented. A page made from an
 * `ImageData2D` holds straight sRGB pixels (`egret.srgb-straight-rgba8/1`) that the Host converts; a page made from a
 * `CompressedImageData2D` exposes its GPU-ready blocks on `compressedSource`. Hosts that accept compressed
 * images read that field first. On a compressed page the two RGBA-only accessors throw TEXTURE_IMAGE_COMPRESSED.
 */
export interface SharedPage2D {
    /** Present only for the capture-owned opaque white texel used to fill vector paths. */
    readonly builtin?: 'solid-white';
    readonly compressedSource?: CompressedImageData2D;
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
declare module '__egret_types_egret2d__/packages/contracts/dist/srgbBytes.d.ts' {
/** The linear-light value of an sRGB byte; only the low eight bits of `code` are read. */
export function decodeSRGBByte(code: number): number;
}
declare module '__egret_types_egret2d__/packages/contracts/dist/ProjectFormat.generated.d.ts' {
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
declare module '__egret_types_egret2d__/packages/runtime/dist/EgretError.d.ts' {
const byteReasons: readonly ['color', 'upload', 'readback', 'canonical', 'pending-upload', 'pending-readback', 'pending-pages', 'pending-geometry', 'pending-color', 'pending-canonical'];
/** Backing pixels and maximum effect nesting. Pending requests include work already held. */
type BudgetDetails = {
    readonly width: number;
    readonly height: number;
    readonly depth: number;
    readonly hint: string;
} & ({
    readonly reason: (typeof byteReasons)[number];
    readonly requestedBytes: number;
    readonly limitBytes: number;
} | {
    readonly reason: 'pending-frames';
    readonly requestedFrames: number;
    readonly limitFrames: number;
});
/** Optional diagnostics are independent of the primary and cleanup failures. */
export interface EgretErrorOptions {
    readonly cause?: unknown;
    readonly details?: BudgetDetails | undefined;
    readonly cleanupErrors?: readonly unknown[];
}
/** Stable machine-readable code, original cause, and associated cleanup failures. The message is for people and may change. */
export class EgretError extends Error {
    readonly code: string;
    /** A frozen budget snapshot when the failing check supplied one. */
    readonly details?: BudgetDetails;
    readonly cleanupErrors: readonly unknown[];
    constructor(code: string, options?: EgretErrorOptions);
}
export {};
}
declare module '__egret_types_egret2d__/packages/runtime/dist/errorHelp.d.ts' {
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
declare module '__egret_types_egret2d__/packages/runtime/dist/Scope.d.ts' {
import type { CancellationSignal, ScopeValue } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
import type { EngineContext } from "__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts";
/** Whether a scope is open, disposing what it owns, or closed. */
export type ScopeState = "open" | "closing" | "closed";
export let createScope: (engine: EngineContext, onClosed: (scope: Scope) => void) => Scope;
/** Runtime-private identity for owner-chain lifetime validation. */
export function isScope(value: object): value is Scope;
/**
 * Synchronous ownership boundary: it holds each value given to `use` until that value ends, `forget` gives it up or
 * the scope closes, and `size` counts the values it holds. Use Engine.createScope() to obtain one.
 *
 * Only these values leave by themselves when they end, and stop counting in `size`: a display object when it
 * is disposed, an asset lease when it is released or revoked, a game clock subscription (`onTick`) and a tween when
 * it is retired, and the timers, delayed calls and motions that run on those two. Every other value, such as the
 * other engine factories' controllers, slots, groups, inputs, UI and views, or a texture given to `use`, stays
 * held, and counted, until the scope closes or `forget` gives it up, also after it ended.
 */
export class Scope {
    #private;
    readonly signal: CancellationSignal;
    private constructor();
    get state(): ScopeState;
    /**
     * How many values this scope holds now: those it accepted that have neither ended nor been given up. Only a
     * display object (disposed), an asset lease (released or revoked), a game clock subscription and a tween (retired)
     * leave when they end; any other value is counted until the scope closes or `forget` gives it up. A closed scope
     * holds none.
     */
    get size(): number;
    /**
     * Accept one cleanup owner after callback-free validation of the current tree. The value is held, as the newest
     * acquisition, until it ends, `forget` gives it up or this scope closes; this scope remains its owner for good.
     */
    use<T extends ScopeValue>(value: T): T;
    /**
     * Stop holding a value that this scope holds and that still lives, for a value whose own end the scope cannot
     * see: its `dispose` calls `scope.forget(this)`. No cleanup runs and nothing is thrown. This scope stays the
     * owner, so no other scope may take the value, and `use` holds it again. Returns true when the value was held and
     * no longer is; false, with nothing changed, when this scope does not hold the value, when the scope is closed,
     * and for a display object or an asset lease, which leave by themselves when they end. Use it for values whose
     * end the scope cannot see; a clock subscription or a tween needs no call, as it leaves when it is retired.
     */
    forget(value: ScopeValue): boolean;
    /** Cancel first, then clean up what is still held, in reverse acquisition order despite failures. */
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts' {
import type { AssetLease } from '__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture } from '__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts';
import type { Bitmap } from '__egret_types_egret2d__/packages/runtime/dist/Bitmap.d.ts';
import type { Stage } from '__egret_types_egret2d__/packages/runtime/dist/Stage.d.ts';
import type { CapturedSharedContent2D } from '__egret_types_egret2d__/packages/runtime/dist/sharedFrameCapture.d.ts';
import type { Diagnostic } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
export { engineOf } from '__egret_types_egret2d__/packages/runtime/dist/engineAffinity.d.ts';
import type { CapturedInsertionNode, PreparedInsertionTree } from '__egret_types_egret2d__/packages/runtime/dist/displayTreeState.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/Scope.d.ts';
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts';
import type { AssetGroupOperations } from '__egret_types_egret2d__/packages/runtime/dist/assetManagerOwnerState.d.ts';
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
declare module '__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts' {
import type { EngineContext } from "__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts";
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
/** Whether a value is a lease that was released or revoked: a scope that is given it has nothing to hold. */
export function isReleasedAssetLease(value: unknown): boolean;
/** Read the manager-owned value, without overridable getters or descriptor callbacks. */
export function readAssetLeaseValue(value: unknown): unknown;
export {};
}
declare module '__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts' {
import type { CompressedImageData2D, ImageData2D, TextureRegion2D, TextureViewRegionInput2D, TextureViewRegion2D } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
/** The image a texture shows: straight sRGB pixels, or compressed blocks a 2D page samples as they are. */
export type TextureImage2D = ImageData2D | CompressedImageData2D;
/** An immutable CPU image view with a separate, terminal wrapper lifetime. */
export class Texture {
    private readonly textureBrand;
    private constructor();
    /** The pixels of the image. A texture of a compressed image has none: read `compressedImageData` instead. */
    get imageData(): ImageData2D;
    /** The compressed image this texture shows, or null when it shows pixels. */
    get compressedImageData(): CompressedImageData2D | null;
    get sourceRect(): TextureRegion2D;
    get viewRegion(): TextureViewRegion2D | null;
    get width(): number;
    get height(): number;
    get isDisposed(): boolean;
    /** Drop only the wrapper reference; saved image values keep their own pixels. */
    dispose(): void;
}
/** A texture of a whole image or of a rectangle of it. The image is pixels or a compressed image. */
export function createTexture(image: ImageData2D | CompressedImageData2D, sourceRect?: TextureRegion2D): Texture;
/** Create an explicit logical view over an authentic CPU image, pixels or compressed. */
export function createTextureView(image: ImageData2D | CompressedImageData2D, region: TextureViewRegionInput2D): Texture;
/** Brand-only: disposal does not change the identity of a Texture. */
export function isTexture(value: unknown): value is Texture;
export interface TextureSnapshot2D {
    readonly image: TextureImage2D;
    readonly sourceRect: TextureRegion2D;
    readonly viewRegion: TextureViewRegion2D | null;
}
/**
 * Whether a texture shows the whole of its picture: its whole image, or the crop of the picture's own size at the top
 * left of compressed blocks that cover it and less than one block more on each side, as a KTX2 picture whose sides are
 * not multiples of 4 is decoded. A sprite sheet and a sequence read their frames within the picture.
 */
export function showsWholePicture(snapshot: TextureSnapshot2D): boolean;
/** The image alone, under the checks of `readTextureSnapshot` and without a record of its own. */
export function readTextureImage(texture: Texture): TextureImage2D;
/** Runtime-private authority; never consult subclass-overridable getters. */
export function readTextureSnapshot(texture: Texture): TextureSnapshot2D;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/Bitmap.d.ts' {
import type { SequenceRegion } from "__egret_types_egret2d__/packages/runtime/dist/sequenceClip.d.ts";
import type { TextureRegion2D } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
import { AssetLease } from "__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts";
import { DisplayObject } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts";
import type { BitmapCaptureState } from "__egret_types_egret2d__/packages/runtime/dist/bitmapDisplayState.d.ts";
export type { BitmapCaptureState } from "__egret_types_egret2d__/packages/runtime/dist/bitmapDisplayState.d.ts";
export { readBitmapImage, readBitmapSource } from "__egret_types_egret2d__/packages/runtime/dist/bitmapImage.d.ts";
import type { Texture } from "__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/sequenceClip.d.ts' {
import type { AtlasFrameLayout } from '__egret_types_egret2d__/packages/runtime/dist/atlasFrameLayout.d.ts';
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
/** Where frame `frameIndex` of an authentic clip begins, in seconds; `frameCount` gives the end of the last frame. */
export function sequenceFrameStart(clip: SequenceClip, frameIndex: number): number;
export function sampleSequenceClip(clip: SequenceClip, elapsedSeconds: number, options: {
    readonly mode: 'once' | 'loop';
    readonly stopAtSeconds?: number;
}): SequenceSample;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/atlasFrameLayout.d.ts' {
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
declare module '__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts' {
import type { RenderEffect2D } from '__egret_types_egret2d__/packages/runtime/dist/renderEffect.d.ts';
import type { Point2D, Rectangle2D, SharedMaterial2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { BoundsQueryOptions } from '__egret_types_egret2d__/packages/runtime/dist/displayBounds.d.ts';
import type { CoordinateQueryOptions } from '__egret_types_egret2d__/packages/runtime/dist/displayCoordinates.d.ts';
import { EventDispatcher } from '__egret_types_egret2d__/packages/runtime/dist/EventDispatcher.d.ts';
import { ASSERT_ATTACHABLE, ASSERT_BINDABLE, OWNERSHIP_CHILDREN } from '__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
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
     * that draws nothing has no width to scale and refuses any but 0. It is measured with the largest budgets of
     * `getBounds`, 65,536 nodes counted with the object itself and 262,144 primitives, so that whatever one frame can
     * draw has a size; past them it refuses with `BOUNDS_TREE_LIMIT` or `BOUNDS_CONTENT_LIMIT`. Each read walks
     * everything under the object: keep the value rather than reading it every frame on a large container.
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
     * parts and replaces an image mask. Disposing the shape mask takes it away and keeps the effect's other parts.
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
declare module '__egret_types_egret2d__/packages/runtime/dist/renderEffect.d.ts' {
import type { Rectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { Bitmap } from '__egret_types_egret2d__/packages/runtime/dist/Bitmap.d.ts';
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts';
/** Render-only subtree effect. The mask borrows its Bitmap's existing texture lease.
 * maskRect is in the affected node's local coordinates; mask display transforms
 * and opacity do not apply. The mask is not removed from its own display tree.
 * A frame has at most 32 nodes with an effect that are not hidden, nested at most 4 deep. */
export interface RenderEffect2D {
    readonly blurRadius?: number;
    readonly alphaMask?: Bitmap;
    readonly maskRect?: Rectangle2D;
    /**
     * A mask of vector shapes, as Egret's `mask = displayObject`: what the node draws shows only where this Sprite's
     * Graphics covers, faded where they are translucent. On the stage with the node it masks where it is, as in Egret;
     * off the stage it is placed as if it were a child of the node. Only its own drawing counts, not its children's, and
     * its alpha and visibility do not. On the stage it is not drawn while it masks, as in Egret. One effect has an alpha
     * mask or a shape mask. A disposed node gives its mask back; a disposed mask is taken out of every effect that holds
     * it, and the rest of each effect stays.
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
declare module '__egret_types_egret2d__/packages/runtime/dist/displayBounds.d.ts' {
import type { Rectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
/** Receiver-inclusive node and content budgets for logical local measurement. */
export interface BoundsQueryOptions {
    readonly maxNodes?: number;
    readonly maxPrimitives?: number;
}
/** Private state only: no display-class value import, resource lookup or public hook. */
export function queryDisplayBounds(receiver: unknown, options: unknown): Rectangle2D;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/displayCoordinates.d.ts' {
import type { Point2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
/** Receiver-inclusive ancestor budget; omitted maxNodes defaults to 4096. */
export interface CoordinateQueryOptions {
    readonly maxNodes?: number;
}
/** Private identity/state authority excludes getters and subclass hooks. */
export function queryDisplayPoint(receiver: unknown, x: unknown, y: unknown, options: unknown, inverse: boolean): Point2D;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/EventDispatcher.d.ts' {
import type { CancellationSignal } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
import { Event } from "__egret_types_egret2d__/packages/runtime/dist/Event.d.ts";
import type { EventType } from "__egret_types_egret2d__/packages/runtime/dist/Event.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/Event.d.ts' {
import type { EventDispatcher } from "__egret_types_egret2d__/packages/runtime/dist/EventDispatcher.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts' {
import { DisplayObject } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts";
import { OWNERSHIP_CHILDREN } from "__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/bitmapDisplayState.d.ts' {
import type { AtlasFrameLayout } from '__egret_types_egret2d__/packages/runtime/dist/atlasFrameLayout.d.ts';
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts';
import type { AssetLease } from '__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture } from '__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts';
import type { TextureRegion2D, TextureViewRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/runtime/dist/bitmapImage.d.ts' {
import type { AssetLease } from '__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture, TextureImage2D, TextureSnapshot2D } from '__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts';
/** Exact entitlement precedes value/live checks; public value getters are not authority. */
export function readBitmapImage(lease: AssetLease<Texture>): TextureSnapshot2D;
/**
 * The image of a lease that `readBitmapImage` has admitted before: the same entitlement, value and live
 * checks with the same refusals, and no record made. A lease stays a lease, so that one check is not repeated.
 */
export function readBitmapSource(lease: AssetLease<Texture>): TextureImage2D;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/Stage.d.ts' {
import { DisplayObjectContainer } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts";
import type { DisplayObject } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts";
import type { HitTestOptions } from "__egret_types_egret2d__/packages/runtime/dist/displayHitTest.d.ts";
import { ASSERT_ATTACHABLE } from "__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts";
import type { EngineContext } from "__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts";
export let createStage: (engine: EngineContext) => Stage;
/** Created and bound by Engine; there is no implicit global stage. */
export class Stage extends DisplayObjectContainer {
    private constructor();
    /** Pick one authored input area after complete structural/arithmetic admission. */
    hitTest(globalX: number, globalY: number, options?: HitTestOptions): DisplayObject | undefined;
    [ASSERT_ATTACHABLE](): void;
}
}
declare module '__egret_types_egret2d__/packages/runtime/dist/displayHitTest.d.ts' {
import type { Point2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts';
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
declare module '__egret_types_egret2d__/packages/runtime/dist/sharedFrameCapture.d.ts' {
import type { SharedGeometry2D, SharedMaterial2D, SharedPage2D, SharedRegion2D, SharedRenderCommand2D, TexturedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { Stage } from '__egret_types_egret2d__/packages/runtime/dist/Stage.d.ts';
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import type { BitmapCaptureView } from '__egret_types_egret2d__/packages/runtime/dist/bitmapDisplayState.d.ts';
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
declare module '__egret_types_egret2d__/packages/runtime/dist/engineAffinity.d.ts' {
import type { EngineContext } from '__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts';
export const engines: WeakMap<object, EngineContext>;
export function engineOf(value: object): EngineContext | undefined;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/displayTreeState.d.ts' {
import type { DisplayObject } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts";
import type { DisplayObjectContainer } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts";
export { assertLive, childAtOf, childCountOf, childrenOf, isDisplayNode, isStageRoot, isTerminated, parentOf } from "__egret_types_egret2d__/packages/runtime/dist/displayNodeState.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/displayNodeState.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import type { Stage } from '__egret_types_egret2d__/packages/runtime/dist/Stage.d.ts';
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
declare module '__egret_types_egret2d__/packages/runtime/dist/assetManagerOwnerState.d.ts' {
import type { AssetAcquireOptions, AssetProvider } from "__egret_types_egret2d__/packages/runtime/dist/AssetManager.d.ts";
import type { AssetLease } from "__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts";
import type { AssetRef, AssetType } from "__egret_types_egret2d__/packages/runtime/dist/AssetRef.d.ts";
import type { EngineContext } from "__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/AssetManager.d.ts' {
import type { CancellationSignal } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
import { AssetLease } from "__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts";
import type { AssetRef, AssetType } from "__egret_types_egret2d__/packages/runtime/dist/AssetRef.d.ts";
import type { EngineContext } from "__egret_types_egret2d__/packages/runtime/dist/ownership.d.ts";
import type { AssetLoadContext } from "__egret_types_egret2d__/packages/runtime/dist/assetState.d.ts";
export type { AssetLoadContext } from "__egret_types_egret2d__/packages/runtime/dist/assetState.d.ts";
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
    /** Types that were unregistered: none is registered again, so none of their IDs counts generations anew. */
    private readonly unregistered;
    private constructor();
    private assertOpen;
    /** Snapshot method identity and receiver once, including getter reentry checks. */
    register<T>(type: AssetType<T>, provider: AssetProvider<NoInfer<T>>): void;
    private assertRegistrable;
    /**
     * End the registration of a type for good. Later acquisitions of it are refused and it is not registered again;
     * demand made before keeps its entries, and each value is still disposed by its provider when its last lease is
     * released. The manager forgets the provider and every ID the type named. A type that is not registered, or a
     * closed manager, is left as it is.
     */
    unregister<T>(type: AssetType<T>): void;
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
declare module '__egret_types_egret2d__/packages/runtime/dist/AssetRef.d.ts' {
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
declare module '__egret_types_egret2d__/packages/runtime/dist/assetState.d.ts' {
import type { CancellationSignal } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
import type { AssetLease } from "__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts";
import type { AssetRef } from "__egret_types_egret2d__/packages/runtime/dist/AssetRef.d.ts";
import type { CancellationController } from "__egret_types_egret2d__/packages/runtime/dist/CancellationController.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/diagnostics.d.ts' {
import type { Diagnostic, DiagnosticHandler } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
/** Observer failures have no authority to interrupt cancellation or cleanup. */
export function reportDiagnostic(handler: DiagnosticHandler | undefined, diagnostic: Diagnostic): void;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/Sprite.d.ts' {
import { DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import { Graphics } from '__egret_types_egret2d__/packages/runtime/dist/Graphics.d.ts';
/** Stable drawing facade; a Sprite never shares or rebinds its Graphics. */
export class Sprite extends DisplayObjectContainer {
    readonly graphics: Graphics;
    constructor();
}
}
declare module '__egret_types_egret2d__/packages/runtime/dist/Graphics.d.ts' {
import type { DisplayObject } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts";
import type { AssetLease } from "__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts";
import type { Texture } from "__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts";
import type { LineCaps, LineJoints } from "__egret_types_egret2d__/packages/runtime/dist/graphicsShape.d.ts";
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
 * in drawing order, and a curve is drawn as straight pieces within a quarter unit of it, or nearer under a `smoothing`
 * below 1. Edges are a stair of pixels unless `smoothing` is set.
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
     * and an image fill has no band. For a screen with more pixels to the unit, set one divided by their number: curves
     * are then drawn finer as well, within a quarter of that width.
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
     * A fill of an image. `lease` is the lease of a texture: a whole image, or a part of an atlas, as a crop or a view
     * with trimmed margins. `matrix` places the image in the node: its pixel (x, y) is drawn at `a·x + c·y + tx`,
     * `b·x + d·y + ty`; without it a pixel is one unit and the image starts at the node's origin. The image repeats unless
     * `repeat` is false, and then its edge pixels go on outwards. A part of an atlas repeats with the period of its
     * untrimmed size, so its trimmed margins are transparent in every tile, and nothing of the atlas around it shows;
     * held at its edge, it goes on outwards as its untrimmed edge, transparent where a margin was trimmed. Keep the lease
     * for as long as the drawing is shown.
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
declare module '__egret_types_egret2d__/packages/runtime/dist/graphicsShape.d.ts' {
import type { ImageData2D, Matrix2D, Rectangle2D, SharedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { ShapeGradient } from '__egret_types_egret2d__/packages/runtime/dist/graphicsFill.d.ts';
import type { AssetLease } from '__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture } from '__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts';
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
 * A gradient is given as the colours of the corners, with the fill cut where that takes a corner.
 * False when the fill would take more triangles than one fill may.
 */
export function fillOutlines(target: Target, outlines: readonly (readonly number[])[], convex: boolean, color: ShapePaint, edge?: boolean): boolean;
/**
 * A line of a width along points. Two pieces meet at a corner in one point on its inside, so a translucent line is not
 * darker there; its outside is a mitre, cut to a bevel when longer than `miterLimit` half-widths, a bevel or an arc.
 * An open line ends flat, in a half square or in a half circle. False when its dashes are more than a line may have.
 */
export function strokeLine(target: Target, line: readonly number[], closed: boolean, style: ShapeLine): boolean;
/**
 * How many straight pieces a circle of this radius is drawn with: each is within a quarter unit of the curve, and under
 * a soft edge narrower than a unit within a quarter of the edge's width.
 */
export function curveSegments(radius: number, feather?: number): number;
/** An ellipse as an outline, starting at its right and going on through its bottom. */
export function ellipseOutline(cx: number, cy: number, rx: number, ry: number, feather?: number): number[];
/** A rectangle whose corners are quarter ellipses of the two radii. */
export function roundRectOutline(x: number, y: number, width: number, height: number, rx: number, ry: number, feather?: number): number[];
/** The points of an arc after its first, which the caller has already placed. */
export function arcPoints(cx: number, cy: number, radius: number, start: number, end: number, anticlockwise: boolean, feather?: number): number[];
/** The points of a curve of two or three control points after its first, which is `from`. */
export function bezierPoints(from: readonly [number, number], controls: readonly number[], to: readonly [number, number], feather?: number): number[];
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
/** A disposed mask keeps no image, even while the application still holds the node. */
export function forgetShapeMaskImage(mask: object): void;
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
declare module '__egret_types_egret2d__/packages/runtime/dist/graphicsFill.d.ts' {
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
/** How many sides a circle is drawn with, none of them farther from it than `near`. */
export function circleSides(radius: number, near: number): number;
/** A convex piece of a fill: x, y of its corners in order, and for the side after each corner whether it lies on the fill's edge. */
export interface FillPiece {
    readonly points: readonly number[];
    readonly edges: readonly boolean[];
}
/**
 * Triangles as x, y of each corner, and for each the sides of it that lie on the fill's edge: 1 for the side after its
 * first corner, 2 for the one after its second and 4 for the last.
 */
export interface CutFill {
    readonly triangles: number[];
    readonly boundary: number[];
}
/**
 * Cuts the convex pieces of a fill into triangles whose corners have the gradient's colour and give it between them.
 * The cuts lie where the gradient has one colour: they are lines across a linear gradient, and rings about the centre of
 * a radial one with a corner on each of its rays. So their number follows from the colours, wherever the gradient lies in
 * the shape and however small it is there. Pieces that share a side cut it at the same points, and no seam opens between
 * them. A fill that would take more triangles than it may is cut more coarsely.
 */
export function cutForGradient(pieces: readonly FillPiece[], gradient: ShapeGradient, maxTriangles: number): CutFill;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/geometry.d.ts' {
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
    /** The same as `concat`. Egret 5's `append` added the change before the ones it had, as `prepend` does here. */
    append(a: number, b: number, c: number, d: number, tx: number, ty: number): this;
    /** Adds a change before this one's. Egret 5's `prepend` added it after them, as `append` and `concat` do here. */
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
    /** Sets it to turn by an angle in radians, then scale, then move, in the order in which Egret 5 did. */
    createBox(scaleX: number, scaleY: number, rotation?: number, tx?: number, ty?: number): void;
    /**
     * Sets it to the matrix `beginGradientFill` takes for a box of a width and height at `tx`, `ty`: the gradient's own
     * square of 1638.4 units is turned by an angle in radians and then fitted to the box. A linear gradient turned by a
     * quarter runs down the whole height of the box, however wide that is.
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
declare module '__egret_types_egret2d__/packages/runtime/dist/Mesh2D.d.ts' {
import type { TexturedGeometry2D, SharedGeometry2D } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
import type { AssetLease } from "__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts";
import { DisplayObject } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts";
import type { Texture } from "__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/SequencePlayer.d.ts' {
import { Bitmap } from '__egret_types_egret2d__/packages/runtime/dist/Bitmap.d.ts';
import type { SequenceClip, SequencePlaybackMode, SequenceSample } from '__egret_types_egret2d__/packages/runtime/dist/sequenceClip.d.ts';
/** Explicit absolute-time selection borrowing a target and its exact current lease. */
export class SequencePlayer {
    /**
     * Where frame `frameIndex` of an authentic clip begins, in seconds: 0 for the first frame, and `clip.durationSeconds`
     * for `clip.frameCount`, the end of the last frame. These are the times `applyAt` changes frame at.
     */
    static frameStartSeconds(clip: SequenceClip, frameIndex: number): number;
    constructor(bitmap: Bitmap, clip: SequenceClip, mode?: SequencePlaybackMode);
    applyAt(elapsedSeconds: number): SequenceSample;
    get lastSample(): SequenceSample | undefined;
    get isDisposed(): boolean;
    /** Drop every borrow; the last owned immutable sample is safe to retain. */
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ByteReader.d.ts' {
import type { Disposable } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/displayInputOperations.d.ts' {
import type { DisplayObject } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts";
import type { Event } from "__egret_types_egret2d__/packages/runtime/dist/Event.d.ts";
import type { Stage } from "__egret_types_egret2d__/packages/runtime/dist/Stage.d.ts";
/** Engine assembly port; absent from the public Engine and browser entries. */
export interface DisplayInputOperations {
    pick(x: number, y: number, maxNodes: number): DisplayObject | undefined;
    isAttached(target: DisplayObject, maxNodes: number): boolean;
    dispatch<T>(target: DisplayObject, event: Event<T>, maxNodes: number): boolean;
}
/** Bind only a genuine Stage and its existing private Engine affinity. */
export function createDisplayInputOperations(stage: Stage): DisplayInputOperations;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ByteWriter.d.ts' {
import type { Disposable } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
import type { ByteOrder } from "__egret_types_egret2d__/packages/runtime/dist/ByteReader.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/NineSliceGeometry2D.d.ts' {
import type { TexturedGeometry2D } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/NineSliceBitmap.d.ts' {
import type { AssetLease } from "__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts";
import { DisplayObject } from "__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts";
import type { NineSliceInsets2D } from "__egret_types_egret2d__/packages/runtime/dist/NineSliceGeometry2D.d.ts";
import type { Texture } from "__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts";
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
declare module '__egret_types_egret2d__/packages/runtime/dist/spriteSheet.d.ts' {
import type { Disposable, TextureRegion2D } from "__egret_types_egret2d__/packages/contracts/dist/index.d.ts";
import type { AssetLease } from "__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts";
import type { Bitmap } from "__egret_types_egret2d__/packages/runtime/dist/Bitmap.d.ts";
import type { Texture } from "__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts";
import type { AtlasFrameLayout } from "__egret_types_egret2d__/packages/runtime/dist/atlasFrameLayout.d.ts";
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
/** Build one exact-name table from a genuine lease of a whole picture without acquiring another resource. */
export function createSpriteSheet(atlasLease: AssetLease<Texture>, frames: readonly SpriteSheetFrameInput[], profile?: "trim-rotation-v1"): SpriteSheet;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/assets/bitmapResourceSlot.d.ts' {
import { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { AssetGroupOperations, AssetRef, Bitmap, EngineContext, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Diagnostic } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/assets/bitmapBindingTicket.d.ts' {
import { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { AssetLease, Bitmap, CapturedSharedContent2D, EngineContext, Stage, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/time/gameClock.d.ts' {
import type { Diagnostic } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { GameClock, GameClockTick } from '__egret_types_egret2d__/packages/engine/dist/time/gameClockTypes.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/time/gameClockTypes.d.ts' {
import type { Disposable } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
    /** Game seconds so far: the host's seconds times the time scale in force when each was given. */
    readonly elapsedSeconds: number;
    readonly tickId: number;
    readonly maxDeltaSeconds: number;
    /**
     * How fast game time runs against the host's time: 1 as given, 0.5 at half speed, 2 at twice, and 0 held. Every
     * tween, motion, timer and sequence on the clock follows it, since each tick's `deltaSeconds` is already scaled.
     */
    readonly timeScale: number;
    onTick(scope: Scope, handler: GameClockHandler): GameClockSubscription;
    pause(): void;
    resume(): void;
    /**
     * Sets `timeScale`, a finite number from 0 to 16, from the next time the host advances the clock. At 0 the clock
     * takes the host's samples and gives no tick, so game time does not jump when it moves again. A game step longer
     * than `maxDeltaSeconds` is given as several equal ticks, none longer than it.
     */
    setTimeScale(scale: number): void;
}
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/time/tweenTypes.d.ts' {
import type { Disposable } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/assets/assetGroupTypes.d.ts' {
import type { AssetLease } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceTypes.d.ts' {
import type { AssetLease, AssetRef } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/contracts/dist/resources/index.d.ts' {
export { validateResourceBuildPlanDescription, evaluateResourceBuildKeys, validateResourceBuildDescription, admitResourceManifest, buildResourceManifest, serializeResourceManifest, isAdmittedResourceManifest, getResourceManifestIdentityInputs } from '__egret_types_egret2d__/packages/contracts/dist/resources/manifestAdmission.d.ts';
export type { ResourceBuildSourceEntry, ResourceBuildPlanDescription, ResourceBuildKeyEntry, ResourceBuildKeyPlan, ResourceBuildEntry, ResourceBuildDescription, ResourceManifestEntry, AdmittedResourceManifest, ResourceManifestDiagnosticCode, ResourceManifestDiagnostic, ResourceManifestResult, ResourceManifestIdentityInputs } from '__egret_types_egret2d__/packages/contracts/dist/ResourceManifest.d.ts';
export { inspectFontArtifact } from '__egret_types_egret2d__/packages/contracts/dist/resources/fontArtifact.d.ts';
}
declare module '__egret_types_egret2d__/packages/contracts/dist/resources/manifestAdmission.d.ts' {
import type { AdmittedResourceManifest, ResourceBuildDescription, ResourceBuildPlanDescription, ResourceBuildKeyPlan, ResourceManifestIdentityInputs, ResourceManifestResult } from '__egret_types_egret2d__/packages/contracts/dist/ResourceManifest.d.ts';
export function validateResourceBuildPlanDescription(input: unknown): ResourceManifestResult<ResourceBuildPlanDescription>;
export function evaluateResourceBuildKeys(description: ResourceBuildPlanDescription): ResourceManifestResult<ResourceBuildKeyPlan>;
export function validateResourceBuildDescription(input: unknown): ResourceManifestResult<ResourceBuildDescription>;
export function buildResourceManifest(description: ResourceBuildDescription): ResourceManifestResult<AdmittedResourceManifest>;
export function admitResourceManifest(value: unknown): ResourceManifestResult<AdmittedResourceManifest>;
export function isAdmittedResourceManifest(value: unknown): value is AdmittedResourceManifest;
export function serializeResourceManifest(manifest: AdmittedResourceManifest): ResourceManifestResult<string>;
export function getResourceManifestIdentityInputs(manifest: AdmittedResourceManifest, id: string): ResourceManifestIdentityInputs;
}
declare module '__egret_types_egret2d__/packages/contracts/dist/ResourceManifest.d.ts' {
import type { EntityId, JsonObject, ProjectFile, ProjectId, ProjectVersionPins } from '__egret_types_egret2d__/packages/contracts/dist/ProjectFormat.generated.d.ts';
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
declare module '__egret_types_egret2d__/packages/contracts/dist/resources/fontArtifact.d.ts' {
/** Bounded SFNT container admission; native decoding still owns glyph/font semantics. */
export function inspectFontArtifact(bytes: Uint8Array): Readonly<{
    format: 'truetype' | 'opentype';
    byteLength: number;
    tables: number;
}>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/sequence/sequencePlaybackTypes.d.ts' {
import type { Disposable } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { SequencePlaybackMode, SequenceSample } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/core/createEngine.d.ts' {
import type { Engine, EngineOptions } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
/**
 * An Engine without a render port: it captures frames and does not render them.
 * Reserve the surface before startup; failed startup uses the normal close path.
 */
export function createEngine(options: EngineOptions): Promise<Engine>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/core/createEngineForProfile.d.ts' {
import type { SharedFrameProfile2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { Engine, EngineOptions } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
/** Exact negotiation completes all successful port reads before semantics. */
export function createEngineForProfile(options: EngineOptions, profile: SharedFrameProfile2D): Promise<Engine>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/time/motion.d.ts' {
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/time/timer.d.ts' {
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/input/gameDragDrop.d.ts' {
import { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { DisplayObjectContainer, Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts' {
import type { DisplayObject, EventType, Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { PointerCancelReason, PointerContact, PointerEventKind, PointerRouter } from '__egret_types_egret2d__/packages/runtime/dist/input/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
export type { PointerCancelReason, PointerContact, PointerEventKind, PointerSample, PointerSession, PointerType, PointerUpdate, PointerRouterState } from '__egret_types_egret2d__/packages/runtime/dist/input/index.d.ts';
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
    /**
     * Terminal and contact observations after creation, without adding a host input path. A listener that throws ends
     * nothing: the page is told with `reportError`, and the other listeners and the input go on.
     */
    observe(listener: (notification: PointerNotification) => void): () => void;
}
}
declare module '__egret_types_egret2d__/packages/runtime/dist/input/index.d.ts' {
export { createPointerRouter } from "__egret_types_egret2d__/packages/runtime/dist/input/PointerRouter.d.ts";
export type { PointerType, PointerEventKind, PointerRouterState, PointerCancelReason, PointerSession, PointerSample, PointerUpdate, PointerContact, PointerRouterOptions, PointerRouter } from "__egret_types_egret2d__/packages/runtime/dist/input/types.d.ts";
}
declare module '__egret_types_egret2d__/packages/runtime/dist/input/PointerRouter.d.ts' {
import type { PointerRouter, PointerRouterOptions } from "__egret_types_egret2d__/packages/runtime/dist/input/types.d.ts";
/** Independent simultaneous contacts, with no host access or retained event history. */
export function createPointerRouter<T extends object>(options: PointerRouterOptions<T>): PointerRouter<T>;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/input/types.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/kit.d.ts' {
/** DOM-free parts a game builds on: named input actions, versioned saves, repeatable random numbers, sound cues, asset bundles and a table of words in each language. */
export { createInputActions, describeInputBinding } from '__egret_types_egret2d__/packages/engine/dist/input/inputActions.d.ts';
export type { InputActionDefinition, InputActionKind, InputActionMap, InputActions, InputBinding, InputBindingSlot, InputBindingsSave, InputVector } from '__egret_types_egret2d__/packages/engine/dist/input/inputActions.d.ts';
export { createMemorySaveStorage, createSaveStore } from '__egret_types_egret2d__/packages/engine/dist/kit/saveStore.d.ts';
export type { SaveProblem, SaveProblemKind, SaveStorage, SaveStore, SaveStoreOptions } from '__egret_types_egret2d__/packages/engine/dist/kit/saveStore.d.ts';
export { shapeOf } from '__egret_types_egret2d__/packages/engine/dist/kit/saveShape.d.ts';
export type { SaveRule, SaveShape } from '__egret_types_egret2d__/packages/engine/dist/kit/saveShape.d.ts';
export { createRandom, hashSeed } from '__egret_types_egret2d__/packages/engine/dist/kit/random.d.ts';
export type { Random, RandomState } from '__egret_types_egret2d__/packages/engine/dist/kit/random.d.ts';
export { createAudioCues, encodeWav } from '__egret_types_egret2d__/packages/engine/dist/audio/audioCues.d.ts';
export type { AudioCueDefinition, AudioCuePlayOptions, AudioCues, AudioCuesOptions } from '__egret_types_egret2d__/packages/engine/dist/audio/audioCues.d.ts';
export { ASSET_BUNDLE_HEADER_BYTES, assetBundleCheck, planAssetBundleRanges, readAssetBundleHeader, readAssetBundleIndex, sliceAssetBundle, writeAssetBundle } from '__egret_types_egret2d__/packages/engine/dist/assets/assetBundle.d.ts';
export type { AssetBundleEntry, AssetBundleIndex, AssetBundleInput } from '__egret_types_egret2d__/packages/engine/dist/assets/assetBundle.d.ts';
export { QUALITY_TIERS, pickQualityFiles, pickQualityVariant, runHeadless } from '__egret_types_egret2d__/packages/engine/dist/kit/gameRun.d.ts';
export type { HeadlessGame, HeadlessRunOptions, HeadlessRunResult, QualityTier } from '__egret_types_egret2d__/packages/engine/dist/kit/gameRun.d.ts';
export { createTextTable, pickLanguage } from '__egret_types_egret2d__/packages/engine/dist/kit/textTable.d.ts';
export type { TextTable, TextTableOptions, TextTableWords } from '__egret_types_egret2d__/packages/engine/dist/kit/textTable.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/inputActions.d.ts' {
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
    /**
     * Puts `binding` at `index` of a slot (appending when `index` is the slot's length) and takes it off any other action.
     * `index` counts the slot as `bindingsOf` gives it when the call is made: the control at that place is replaced, and
     * a control that was already in the slot leaves its old place.
     */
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
declare module '__egret_types_egret2d__/packages/engine/dist/kit/saveStore.d.ts' {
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
    /**
     * Protects what the storage already holds. The save this store loaded is kept once under `<key>.bak`, before the
     * first write of the session, and is loaded when the save cannot be read. The key is read again before each
     * write: a save that another page stored meanwhile, or a save of a newer version, is not written over. Data that
     * JSON would store as something other than itself is refused. Needs only `getItem` and `setItem`. Since 7.3.0.
     * Default false.
     */
    readonly guard?: boolean;
    /**
     * With `guard`: called when another page stored a save since this store last read the key. Returns the data to
     * keep, from theirs and mine, and it must pass `validate`. Without it such a write is refused and reported as
     * `write-failed` with the cause `SAVE_STORE_CONFLICT`. Since 7.3.0.
     */
    readonly merge?: (theirs: T, mine: T) => T;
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
     * data fails `validate`: then it is reported as `invalid` and the data stays as it was. Without an argument it
     * writes the data as it is; either way the text is read back first as the next launch would read it, and data
     * that JSON stores as something the check refuses (`NaN`, a `Set`) is reported as `invalid` and not written.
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
declare module '__egret_types_egret2d__/packages/engine/dist/kit/saveShape.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/kit/random.d.ts' {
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
    /**
     * A number around `mean` with the given spread, from a normal distribution. Each call draws the numbers it needs
     * and keeps nothing for the next one, so `state()` taken between two calls is the whole state.
     */
    normal(mean?: number, deviation?: number): number;
    /** A new generator seeded from this one, so one part of the game cannot change another's numbers. */
    fork(): Random;
    /**
     * The state, to save and give to `createRandom` later: the generator made from it gives the numbers this one
     * gives next, whatever was drawn before.
     */
    state(): RandomState;
}
/** Four 32-bit words. */
export type RandomState = readonly [number, number, number, number];
/** Turns a string or number into a 32-bit seed. */
export function hashSeed(seed: string | number): number;
/** A generator from a seed (a number or string) or a saved state. */
export function createRandom(seed?: number | string | RandomState): Random;
}
declare module '__egret_types_egret2d__/packages/engine/dist/audio/audioCues.d.ts' {
import type { AudioMixer, AudioSound, AudioVoice } from '__egret_types_egret2d__/packages/engine/dist/audio/audioTypes.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/audio/audioTypes.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/assets/assetBundle.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/kit/gameRun.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/kit/textTable.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/gamepad.d.ts' {
export { createBrowserGamepadInput } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserGamepadInput.d.ts';
export type { BrowserGamepadInput, BrowserGamepadInputOptions, GamepadRumble } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserGamepadInput.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserGamepadInput.d.ts' {
import type { GamepadInput, GamepadInputOptions } from '__egret_types_egret2d__/packages/engine/dist/gamepad.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/gamepad.d.ts' {
/** Optional gamepad input, free of the DOM; importing it reads no device and starts no work. */
export { createGamepadInput } from '__egret_types_egret2d__/packages/engine/dist/input/gamepadInput.d.ts';
export { bindGamepadKeys } from '__egret_types_egret2d__/packages/engine/dist/input/gamepadKeys.d.ts';
export type { GamepadButtonChange, GamepadButtonName, GamepadButtonSample, GamepadConnectionChange, GamepadInput, GamepadInputOptions, GamepadKeyAction, GamepadKeys, GamepadKeysOptions, GamepadKeyTarget, GamepadPad, GamepadSample, GamepadStick, GamepadStickName } from '__egret_types_egret2d__/packages/engine/dist/input/gamepadTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/gamepadInput.d.ts' {
import type { GamepadInput, GamepadInputOptions } from '__egret_types_egret2d__/packages/engine/dist/input/gamepadTypes.d.ts';
/** Pads as a stream of samples a host gives it: what is held, how far a stick is pushed, and what changed since the last look. */
export function createGamepadInput(options?: GamepadInputOptions): GamepadInput;
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/gamepadTypes.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/input/gamepadKeys.d.ts' {
import type { GamepadKeys, GamepadKeysOptions } from '__egret_types_egret2d__/packages/engine/dist/input/gamepadTypes.d.ts';
/** Drives a keyboard input from the pads: the keys a UI already answers, held and repeated as a pad holds them. */
export function bindGamepadKeys(options: GamepadKeysOptions): GamepadKeys;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/screen.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/loop.d.ts' {
export { createBrowserFrameLoop } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserFrameLoop.d.ts';
export type { BrowserFrameLoop, BrowserFrameLoopOptions, BrowserFrameLoopSnapshot, BrowserFrameTiming, BrowserFrameLoopState, FrameLoopEngine, FrameLoopHost } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserFrameLoop.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserFrameLoop.d.ts' {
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
    /**
     * The most frames a second, a number from 10 to 1000: 30 spares a phone's battery and keeps it cooler. It sets how
     * often the game steps, not how fast it goes: a callback of the display that comes before a frame is due does nothing
     * at all, and the next frame steps by the time that has passed, at once or, with `catchUpSeconds`, in several steps.
     * Without it, or with undefined, every callback is a frame. `loop.frameRate` changes it later.
     */
    readonly frameRate?: number | undefined;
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
/** Steps the Engine and draws a frame on each animation frame of the browser, or on as many as `frameRate` allows. */
export interface BrowserFrameLoop {
    readonly state: BrowserFrameLoopState;
    /**
     * The most frames a second, as the option `frameRate` gives it, or undefined for every frame of the display.
     * It can be set at any time and stays through `stop` and `start`. A number outside 10 to 1000 is refused.
     */
    frameRate: number | undefined;
    /** Starts, or starts again after `stop`. The time spent stopped is not played back. */
    start(): void;
    stop(): void;
    snapshot(): BrowserFrameLoopSnapshot;
    dispose(): void;
}
/**
 * The frame loop of a game in a page. On each frame the display shows, or on as many as `frameRate` allows, it advances
 * the Engine's clock, which moves tweens and sequences, calls `update`, and draws one frame. It keeps a step short after
 * the page was hidden, and it skips a frame, without failing, while the Host has not finished the frames it holds.
 */
export function createBrowserFrameLoop<F>(options: BrowserFrameLoopOptions<F>): BrowserFrameLoop;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/game.d.ts' {
export { createBrowserGame } from '__egret_types_egret2d__/packages/engine/dist/web/game/BrowserGame.d.ts';
export type { StaticGraphicsTextureOptions } from '__egret_types_egret2d__/packages/engine/dist/web/shared/staticGraphicsTexture.d.ts';
export type { BrowserGame, BrowserGameAtlasLabel, BrowserGameBackend, BrowserGameFit, BrowserGameFrameUsage, BrowserGameFrameTiming, BrowserGameLabel, BrowserGameLabelCreateOptions, BrowserGameLabelOptions, BrowserGameOptions, BrowserGameRenderMode, BrowserGameStartupTiming, BrowserGameWarning } from '__egret_types_egret2d__/packages/engine/dist/web/game/BrowserGame.d.ts';
export type { BrowserGameParagraphLabel, BrowserGameParagraphLabelCreateOptions, BrowserGameParagraphLabelOptions } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameParagraph.d.ts';
export type { BrowserGameGlyphFont, BrowserGameGlyphFontOptions } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameGlyphFont.d.ts';
export { createBrowserStatsPanel } from '__egret_types_egret2d__/packages/engine/dist/web/game/BrowserStatsPanel.d.ts';
export type { BrowserStatsPanel, BrowserStatsPanelOptions, BrowserStatsSample, BrowserStatsSnapshot } from '__egret_types_egret2d__/packages/engine/dist/web/game/BrowserStatsPanel.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/game/BrowserGame.d.ts' {
import type { AssetLease, CompressedImageFormat2D, DisplayObject, DiagnosticHandler, Engine, Scope, Stage, SharedFrameOptions2D, SharedRenderFrame2D, Texture } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { CanvasWorkSchedule } from '__egret_types_egret2d__/packages/engine/dist/web/text/browserTextWork.d.ts';
import type { BrowserGameStaticLayers } from '__egret_types_egret2d__/packages/engine/dist/web/shared/browserStaticLayers.d.ts';
import type { BrowserKtx2Options } from '__egret_types_egret2d__/packages/engine/dist/web/ktx2/BrowserKtx2.d.ts';
import type { BrowserGameFrameUsage, BrowserGameWarning } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameFrameUsage.d.ts';
import type { StaticGraphicsTextureOptions } from '__egret_types_egret2d__/packages/engine/dist/web/shared/staticGraphicsTexture.d.ts';
import type { TextRasterCache } from '__egret_types_egret2d__/packages/engine/dist/text.d.ts';
import type { BrowserGameAtlasLabel, BrowserGameLabel, BrowserGameLabelCreateOptions } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameLabels.d.ts';
import type { BrowserGameParagraphLabel, BrowserGameParagraphLabelCreateOptions } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameParagraph.d.ts';
import type { BrowserGameGlyphFont, BrowserGameGlyphFontOptions } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameGlyphFont.d.ts';
import type { BrowserFrameLoop, BrowserFrameLoopOptions, BrowserFrameTiming } from '__egret_types_egret2d__/packages/engine/dist/web/loop.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/web/pointer.d.ts';
import type { KeyboardInput } from '__egret_types_egret2d__/packages/engine/dist/web/keyboard.d.ts';
import type { createBrowserHoverInput } from '__egret_types_egret2d__/packages/engine/dist/web/hover.d.ts';
/** The hover and wheel input of the page, as `createBrowserHoverInput` of `@egret/engine/web/hover` makes it. */
type BrowserGameHoverInput = ReturnType<typeof createBrowserHoverInput>;
import type { BrowserStatsPanel } from '__egret_types_egret2d__/packages/engine/dist/web/game/BrowserStatsPanel.d.ts';
import type { ScreenFit, ScreenInsets, ScreenPlan, ScreenSize, ScreenUiScale } from '__egret_types_egret2d__/packages/engine/dist/web/screen.d.ts';
import type { SharedWebGL2StartupTiming, SharedWebGL2PageBatching } from '__egret_types_egret2d__/packages/engine/dist/web/webgl2.d.ts';
export type { BrowserGameAtlasLabel, BrowserGameLabel, BrowserGameLabelCreateOptions, BrowserGameLabelOptions } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameLabels.d.ts';
export type { BrowserGameFrameUsage, BrowserGameWarning } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameFrameUsage.d.ts';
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
/** A loop sample with a frame refused for holding too much distinguished from a submitted frame. */
export interface BrowserGameFrameTiming extends Omit<BrowserFrameTiming, 'outcome'> {
    readonly outcome: Exclude<BrowserFrameTiming['outcome'], 'rendered'> | 'submitted' | 'refused';
    /** Only for this loop's own submitted frame with measureSharedFrames enabled. */
    readonly preparation?: NonNullable<BrowserGameFrameUsage['preparation']>;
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
     * A frame has at most 32 nodes with one, nested at most 4 deep; one with more is not drawn, and the loop goes on.
     * Off unless given; a frame with an effect is refused without it.
     */
    readonly effects?: boolean;
    /** Opt into explicit retained GPU background placements, on either backend. */
    readonly staticLayers?: boolean;
    /** On demand retains the last frame until visual, screen, native-generation or explicit invalidation changes. */
    readonly renderMode?: BrowserGameRenderMode;
    /**
     * The most steps and frames a second, a number from 10 to 1000: 30 spares a phone's battery and keeps it cooler. It
     * sets how often the game steps, not how fast it goes: `update` is given the time since the step before. Without it
     * every frame of the display is one, 120 a second on a 120 Hz screen. `game.frameRate` changes it later.
     */
    readonly frameRate?: number | undefined;
    /** Opt-in Canvas text work budget (milliseconds between display frames, > 0 and <= 16). */
    readonly textWorkBudgetMs?: number;
    /** With a budget, pace new Canvas jobs only while this predicate returns true. */
    readonly textWorkBudgetWhen?: () => boolean;
    /** Opt-in CPU frame timing; submitted does not mean GPU complete or presented. */
    readonly onFrameTiming?: (sample: BrowserGameFrameTiming) => void;
    /** Report shared 2D preparation counts on either backend and bounded WebGL2 Host phase samples. */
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
     * more images, effects or shapes than a frame may, a label whose words could not be drawn. Each is told when it
     * begins, not on every frame. Without it they are not told: the engine writes nothing to the console. A game that is
     * to stop where a frame holds too much stops here.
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
    /**
     * The most display nodes the pointer and hover input the game makes may visit to find what a contact is over: their
     * `maxNodes`, a whole number from 1 to 65,536. Each input's own default, 65,536, when not given.
     */
    readonly inputMaxNodes?: number;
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
     * The orientation the game is made for, with any fit other than "none". "any" unless given: the element is filled
     * whatever its shape. With "portrait" or "landscape", an element of the other shape shows the game a quarter turned on
     * a device whose main pointer is a finger, so that it fills the element and the player turns the device: the stage is
     * planned for the element turned, "landscape" clockwise and "portrait" the other way. Input, `toStage`, the safe part,
     * and the text fields, semantic tree and stats panel the engine lays over the canvas are turned with it; elements of
     * the page's own over the canvas are not. Beside a mouse the game stays upright, in the largest box of its design's
     * shape in the middle of the element. While text is typed in a field of the page the game stays turned, or not turned,
     * as it was. In a mini-game the host turns the screen, and this changes nothing.
     */
    readonly orientation?: 'any' | 'portrait' | 'landscape';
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
    /**
     * What `loadTexture` transcodes KTX2 pictures with, which it knows by their first bytes: `{ transcoder }` of
     * `@egret/engine/web/ktx2`, which the game uses and does not close, or `{ transcoderUrl, wasmUrl, workers }`, the
     * addresses of the official `basis_transcoder.js` and `basis_transcoder.wasm` the page hosts, of which the game makes
     * `createBasisWorkerTranscoder2D` when it loads its first KTX2 picture and which it closes when it ends. Without it a
     * KTX2 picture is refused with `KTX2_TRANSCODER_REQUIRED`.
     */
    readonly ktx2?: BrowserKtx2Options;
}
/** A game in a canvas: its Engine, host and stage, its frame loop and input, and calls that load textures and make labels. */
export interface BrowserGame {
    /** Request a new frame in on-demand mode; useful for presentation data outside the display tree. */
    invalidate(): void;
    getStartupTiming(): BrowserGameStartupTiming;
    readonly backend: BrowserGameBackend;
    readonly engine: Engine;
    /**
     * The Host that draws: its status says what it holds and what last went wrong, and `compressedPageFormats` the block
     * formats its context or device samples now, none while it is lost. It ends with the game.
     */
    readonly host: {
        getStatus(): {
            readonly pendingFrames: number;
        };
        whenIdle(): Promise<void>;
        readonly compressedPageFormats?: readonly CompressedImageFormat2D[];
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
    /**
     * Calls `listener` with `'lost'` when the game finds that the browser has taken its WebGL2 context or WebGPU device,
     * and with `'restored'` once it has drawn the first frame on the context or device its Host made again: pointer and
     * hover input are resumed by then, and layers of `staticLayers` are stale, to be baked again and placed anew.
     * Returns its removal; the listeners end with the game. A listener that throws is told to `onError`, or to the page,
     * and the other listeners and the game go on. When `onError` throws as well, the page is told of both.
     */
    onContextChange(listener: (change: 'lost' | 'restored') => void): () => void;
    readonly loop: BrowserFrameLoop;
    /**
     * The most steps and frames a second, as the option `frameRate` gives it, or undefined for every frame of the display.
     * It can be set at any time. A number outside 10 to 1000 is refused.
     */
    frameRate: number | undefined;
    readonly pointer: PointerInput | undefined;
    readonly keyboard: KeyboardInput | undefined;
    /** The hover and wheel input, when `hover: true` was given. */
    readonly hover: BrowserGameHoverInput | undefined;
    readonly stats: BrowserStatsPanel | undefined;
    /**
     * Loads a PNG, JPEG, WebP, GIF, AVIF or KTX2 image and gives the lease of its texture, for `new Bitmap(lease)` or
     * `graphics.beginBitmapFill(lease)`. The lease belongs to the game's scope. The same address loaded twice is one texture.
     * The format is read from the first bytes, not the address. A KTX2 picture is transcoded with the `ktx2` option for
     * the formats the Host samples as it is decoded, to compressed blocks, or to RGBA pixels when the Host lists none; a
     * texture of blocks has no pixels to read, and its size is the picture's even where its blocks cover a little more.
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
     * measures what the frame holds, and leaves a frame of more images, effects or shapes than a frame may hold undrawn,
     * with a warning, and gives undefined for it. Other failures are thrown.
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
export function gameDiagnostics(onError: ((error: unknown) => void) | undefined, passing?: (diagnostic: Parameters<DiagnosticHandler>[0]) => boolean): DiagnosticHandler;
/**
 * Makes a game ready to draw: `await createBrowserGame({ canvas, width, height, update })`, then add display objects
 * to `game.stage`. Everything it makes is what the separate entries make; a game that outgrows it takes them apart.
 */
export function createBrowserGame(options: BrowserGameOptions): Promise<BrowserGame>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/text/browserTextWork.d.ts' {
import type { CancellationSignal } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
/** Schedule one complete synchronous piece of Canvas work, without changing its result. */
export type CanvasWorkSchedule = <T>(job: () => T, signal: CancellationSignal) => Promise<Awaited<T>>;
/** Optional budget between display frames; a single Canvas operation cannot be interrupted. */
export function createBrowserTextWork(budgetMs: number, budgetWhen?: () => boolean): {
    schedule: CanvasWorkSchedule;
    dispose(): void;
};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/shared/browserStaticLayers.d.ts' {
import type { SharedRenderFrame2D, SharedRenderHostAdapter } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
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
    /**
     * Changes when placements are replaced, and when a layer lost with its context or device is dropped from them;
     * on-demand games observe it.
     */
    readonly revision: number;
}
/** Keep the original Host's surface, lifecycle and profile; only select its explicit renderer. */
export function createBrowserStaticLayers(host: StaticLayerHost): {
    readonly api: BrowserGameStaticLayers;
    readonly adapter: SharedRenderHostAdapter;
};
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/ktx2/BrowserKtx2.d.ts' {
import type { CancellationSignal, CompressedImageFormat2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { BasisModule, Ktx2TranscodeRequest, Ktx2TranscodeResult, Ktx2TranscodeTarget, Ktx2Transcoder } from '__egret_types_egret2d__/packages/engine/dist/rendering/ktx2Basis.d.ts';
import type { Ktx2Image2D, Ktx2ImageInfo2D, Ktx2ImageOptions2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/ktx2Image2D.d.ts';
/**
 * The parts of an initialized Basis Universal transcoder module, `await BASIS()` of the official
 * `basis_transcoder.js`, that are called: `initializeBasis` and the methods of its `KTX2File`.
 */
export type BasisModule2D = BasisModule;
/**
 * Transcodes KTX 2.0 files without blocking its caller. A request whose signal is aborted before it starts is
 * withdrawn; one already started finishes, and its result is dropped. `close` ends the transcoder: what it has not
 * finished is refused with `KTX2_TRANSCODER_CLOSED`, and so is every later request.
 */
export type Ktx2Transcoder2D = Ktx2Transcoder;
/** What to transcode: a whole KTX 2.0 file, the target, and the levels from `firstLevel` for `levelCount` levels. */
export type Ktx2TranscodeRequest2D = Ktx2TranscodeRequest;
/** A transcoded file: the size of its first transcoded level, whether it stores alpha, and the bytes of each level. */
export type Ktx2TranscodeResult2D = Ktx2TranscodeResult;
/** The formats a Basis Universal payload is transcoded to: 4 x 4 blocks of a GPU format, or RGBA, 8 bits a channel. */
export type Ktx2TranscodeTarget2D = Ktx2TranscodeTarget;
/** Where the workers of `createBasisWorkerTranscoder2D` find the transcoder, and how many there may be. */
export interface BasisWorkerTranscoderOptions2D {
    /**
     * The address of the official `basis_transcoder.js` the application hosts; a relative one is read against the
     * page.
     */
    readonly transcoderUrl: string;
    /** The address of its `basis_transcoder.wasm`; a relative one is read against the page. */
    readonly wasmUrl: string;
    /** How many workers may transcode at once, 1 to 4; 1 when left out. */
    readonly workers?: number;
}
/**
 * The `ktx2` option of `createBrowserGame` and `play`, which a game needs to load KTX2 pictures. `{ transcoder }` lends
 * the game a transcoder the application made and keeps: the game does not close it. `{ transcoderUrl, wasmUrl,
 * workers }` names the official transcoder the application hosts: the game makes `createBasisWorkerTranscoder2D` of
 * it when it loads its first KTX2 picture, and closes it when the game ends.
 */
export type BrowserKtx2Options = {
    readonly transcoder: Ktx2Transcoder2D;
} | BasisWorkerTranscoderOptions2D;
/**
 * The `ktx2` option of a loader of textures: `decodeBrowserImage`, `createBrowserImageTextureProvider` and
 * `createManifestContentLoader`. The loader borrows the transcoder and never closes it.
 */
export interface Ktx2TextureOptions2D {
    readonly transcoder: Ktx2Transcoder2D;
    /**
     * The block formats of the Host that draws the textures, as its `compressedPageFormats` lists them, or a function
     * that gives them: `() => host.compressedPageFormats ?? []`. A function is called once for each picture, as it is decoded,
     * so pictures follow the Host through a lost and restored context or device. A picture is transcoded to the first
     * of ASTC 4x4, BC7 and ETC2 RGBA8 listed, or to RGBA when none is.
     */
    readonly formats: readonly CompressedImageFormat2D[] | (() => readonly CompressedImageFormat2D[]);
}
/**
 * A transcoder that runs an initialized Basis Universal module, `await BASIS()` of the official
 * `basis_transcoder.js`, on the page's thread: the page waits while the module works, which for a large picture is
 * long enough to miss frames; `createBasisWorkerTranscoder2D` keeps that work off the page. The module is initialized
 * on the first request; `close` refuses later requests and leaves the module to its owner.
 */
export function createBasisTranscoder2D(basis: BasisModule2D): Ktx2Transcoder2D;
/**
 * A transcoder that runs the official Basis Universal transcoder in workers, so the page does not wait for it. The
 * workers start when requests need them, at most `workers` of them, each loading the script and the WebAssembly
 * from the two addresses, which are read against the page first. Requests wait in order for a worker; one withdrawn
 * by its signal before a worker has it never reaches one, and one a worker already has finishes there and its
 * result is dropped. A worker that cannot be started or cannot load the transcoder refuses what waits with
 * `KTX2_TRANSCODE_FAILED`, the cause attached; the next request starts a new one. `close` ends every worker and
 * refuses what is unfinished with `KTX2_TRANSCODER_CLOSED`. The workers run from a script the engine makes as a
 * `blob:` address, which a page's content security policy must allow as a worker source.
 */
export function createBasisWorkerTranscoder2D(options: BasisWorkerTranscoderOptions2D): Ktx2Transcoder2D;
/**
 * Decodes a KTX2 picture of the Egret content build for a 2D page: to blocks of the first format of
 * `options.formats` in the order ASTC 4x4, BC7, ETC2 RGBA8, or to RGBA with straight alpha when it lists none.
 * `width` and `height` are the picture's own; blocks cover it rounded up to multiples of 4, and a page shows the
 * picture as the region of that size at the top left. A file that is not such a picture is refused with
 * `KTX2_INVALID`, a transcoder that fails with `KTX2_TRANSCODE_FAILED`, and an aborted signal rejects with its reason.
 */
export function decodeKtx2Image2D(bytes: Uint8Array, options: Ktx2ImageOptions2D, signal?: CancellationSignal): Promise<Ktx2Image2D>;
/**
 * Checks a KTX2 picture of the Egret content build without transcoding it: its size, the picture's own, and whether
 * it stores alpha. A file that is not such a picture is refused with `KTX2_INVALID`, its cause naming the check.
 */
export function inspectKtx2Image2D(bytes: Uint8Array): Ktx2ImageInfo2D;
}
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/ktx2Basis.d.ts' {
import type { CancellationSignal } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
/** The formats a Basis Universal payload is transcoded to: 4 x 4 blocks of a GPU format, or RGBA, 8 bits a channel. */
export type Ktx2TranscodeTarget = 'astc-4x4' | 'bc7' | 'etc2-rgba8' | 'etc2-rgb8' | 'bc3' | 'bc1' | 'rgba8';
/** The transcoder's number for each target (its `transcoder_texture_format`), which its public interface fixes. */
export const BASIS_TARGETS: Readonly<Record<Ktx2TranscodeTarget, number>>;
/**
 * What to transcode: a whole KTX 2.0 file, the target, and the levels from `firstLevel` (0 when left out) for
 * `levelCount` levels (every level from it when left out).
 */
export interface Ktx2TranscodeRequest {
    readonly file: Uint8Array;
    readonly target: Ktx2TranscodeTarget;
    readonly firstLevel?: number;
    readonly levelCount?: number;
}
/** A transcoded file: the size of its first transcoded level, whether it stores alpha, and the bytes of each level. */
export interface Ktx2TranscodeResult {
    readonly width: number;
    readonly height: number;
    readonly hasAlpha: boolean;
    /** Block-compressed levels hold whole 4 x 4 blocks; an RGBA level holds exactly its pixels, rows from the top. */
    readonly levels: readonly Uint8Array<ArrayBuffer>[];
}
/**
 * Transcodes KTX 2.0 files without blocking its caller. A request whose signal is aborted before it starts is
 * withdrawn; one already started finishes, and its result is dropped. `close` ends the transcoder: what it has not
 * finished is refused, and so is every later request.
 */
export interface Ktx2Transcoder {
    transcode(request: Ktx2TranscodeRequest, signal?: CancellationSignal): Promise<Ktx2TranscodeResult>;
    close(): void;
}
/** The parts of an initialized Basis Universal transcoder module (`await BASIS()`) that are called here. */
export interface BasisModule {
    initializeBasis(): void;
    readonly KTX2File: new (data: Uint8Array) => Record<string, unknown>;
}
/**
 * Why a transcode failed, for the caller to turn into its own error: what was given is `invalid`, the transcoder
 * `rejected` the file, could not `start`, or could not transcode a `level`; the `module` lacks a method or failed;
 * what came back is not the `output` asked for; a worker could not `load` or failed while it worked (`worker`); or
 * the transcoder was `closed`.
 */
export type Ktx2TranscodeReason = 'invalid' | 'rejected' | 'start' | 'level' | 'module' | 'output' | 'load' | 'worker' | 'closed';
/** A refused or failed transcode: `reason` names the step and the message says what it found. */
export class Ktx2TranscodeError extends Error {
    readonly reason: Ktx2TranscodeReason;
    constructor(reason: Ktx2TranscodeReason, message: string, options?: {
        readonly cause?: unknown;
    });
}
type BasisFile = Record<string, unknown>;
/** Calls a method of an object the module made, refusing a method it lacks. */
export function callBasis(object: BasisFile, name: string, ...args: unknown[]): unknown;
/** A flag of the file: builds of the transcoder answer true or 1. */
export function basisFlag(file: BasisFile, name: string): boolean;
/** Transcodes levels `first` to `end - 1` of a file whose transcoding has started, each into an array of its own. */
export function transcodeBasisLevels(file: BasisFile, target: number, first: number, end: number): Uint8Array<ArrayBuffer>[];
/** A request read once and checked against the file's header. */
export interface Ktx2CheckedTranscode {
    readonly file: Uint8Array;
    readonly target: Ktx2TranscodeTarget;
    /** The transcoder's number for the target. */
    readonly format: number;
    readonly firstLevel: number;
    readonly levelCount: number;
    /** The size of the first transcoded level. */
    readonly width: number;
    readonly height: number;
}
/** Reads a request's fields once, in order, and checks them against the header of its file. */
export function checkKtx2TranscodeRequest(request: unknown): Ktx2CheckedTranscode;
/** Reads the abort state of a signal: undefined while it runs on, or the reason it was aborted with. */
export function abortedReason(signal: CancellationSignal | undefined): {
    readonly reason: unknown;
} | undefined;
/** Transcodes a checked request with a module that is initialized. */
export function transcodeWithBasis(basis: BasisModule, request: Ktx2CheckedTranscode): Ktx2TranscodeResult;
/**
 * A transcoder that runs an initialized Basis Universal module on the caller's thread: each request is transcoded
 * at once, so the caller waits as long as the module works. The module is initialized on the first request.
 */
export function createBasisTranscoder(basis: BasisModule): Ktx2Transcoder;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/ktx2Image2D.d.ts' {
import type { CancellationSignal, CompressedImageData2D, CompressedImageFormat2D, ImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { Ktx2Transcoder } from '__egret_types_egret2d__/packages/engine/dist/rendering/ktx2Basis.d.ts';
/** How a KTX2 picture is decoded: the transcoder, and the block formats the Host samples. */
export interface Ktx2ImageOptions2D {
    readonly transcoder: Ktx2Transcoder;
    /**
     * The block formats the Host samples, in any order. ASTC 4x4 is chosen first, then BC7, then ETC2 RGBA8; with none
     * of them the picture is decoded to RGBA.
     */
    readonly formats: readonly CompressedImageFormat2D[];
}
/** A decoded KTX2 picture. */
export interface Ktx2Image2D {
    /**
     * Blocks covering the picture with its sides rounded up to multiples of 4, as the file stores them, or the RGBA
     * pixels of the picture itself.
     */
    readonly image: CompressedImageData2D | ImageData2D;
    /** The size of the picture, which the image covers from its top-left corner. */
    readonly width: number;
    readonly height: number;
}
/** What a KTX2 picture is: its size and whether it stores alpha. */
export interface Ktx2ImageInfo2D {
    readonly width: number;
    readonly height: number;
    readonly hasAlpha: boolean;
}
/** Checks a file as a 2D picture of the Egret content build and tells its size; it transcodes nothing. */
export function readKtx2ImageInfo2D(bytes: Uint8Array): Ktx2ImageInfo2D;
/**
 * Decodes a KTX2 picture for a 2D page: to blocks of the first format of `options.formats` in the order ASTC 4x4,
 * BC7, ETC2 RGBA8, or to RGBA with straight alpha when it lists none. Blocks cover the picture rounded up to whole
 * blocks; `width` and `height` are the picture's own. A signal aborted before the picture is decoded rejects with its
 * reason.
 */
export function transcodeKtx2Image2D(bytes: Uint8Array, options: Ktx2ImageOptions2D, signal?: CancellationSignal): Promise<Ktx2Image2D>;
/**
 * Restores RGBA page bytes, `egret.alpha8-capped-srgb-pma8/1`, to straight sRGB colour in place, and returns them:
 * each colour is decoded to linear light, divided by alpha there and encoded back to sRGB, a light above alpha giving
 * full colour, and a transparent pixel is zero. A colour of the page rule premultiplies back to itself, so a page made
 * of the restored pixels holds the bytes it was decoded from.
 */
export function restoreStraightAlpha2D<T extends Uint8Array>(pixels: T): T;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameFrameUsage.d.ts' {
import type { SharedRenderFrame2D } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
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
    /**
     * Frames not drawn since the game began, for more images than that, more than 32 effect groups or too many shapes.
     * The loop went on after each.
     */
    readonly refusedFrames: number;
    /** Frozen 2D preparation counts of the last submitted frame with measureSharedFrames enabled. */
    readonly preparation?: {
        readonly cacheHits: number;
        readonly cacheMisses: number;
        readonly cacheMissAbsent: number;
        readonly cacheMissTransform: number;
        readonly cacheMissClip: number;
        readonly cacheMissChanged: number;
        readonly cacheMissDynamic: number;
        readonly cacheMissBudget: number;
        readonly rebuiltVertices: number;
        readonly batches: number;
        readonly reusedBatches: number;
    };
}
/**
 * Something to know before it shows: `FRAME_IMAGES_NEAR_LIMIT` when a frame holds four fifths of what a frame may hold
 * of images, `FRAME_IMAGE_BUDGET` when a frame held more and was not drawn (the loop goes on), `FRAME_EFFECT_BUDGET` when
 * a frame held more than 32 effect groups, or groups nested more than 4 deep, and was not drawn (the loop goes on),
 * `FRAME_BUDGET_EXCEEDED` when a frame held more shapes than a frame may, or effects over a larger area, and was not
 * drawn (the loop goes on; `cause` tells which limit it was), `LABEL_NOT_DRAWN` when a label's words could not be drawn,
 * `LABEL_CACHE_NEAR_LIMIT` when the labels hold four fifths of the text cache, and from `play`, `PLAY_MADE_EVERY_FRAME`
 * when `update` made a text, a shape or a sprite in each of the last 60 frames.
 *
 * With `backend: 'auto'`, `BACKEND_FALLBACK` tells, once, as the game is made, that the browser has WebGPU but it could
 * not be used (a read of `navigator.gpu` threw, an adapter or device was refused or not given in time, or the WebGPU
 * Host failed before it took the canvas), so WebGL2 draws instead; `cause` is what went wrong.
 *
 * A page whose `globalThis.__egretAgent` has a `warning` function is told every warning as well, whether or not the
 * game asked for them: a tool that runs the game for an agent (tools/verify-game.mjs) puts it there before the game
 * starts. What that function throws is the tool's, and is not told.
 */
export interface BrowserGameWarning {
    readonly code: 'FRAME_IMAGES_NEAR_LIMIT' | 'FRAME_IMAGE_BUDGET' | 'FRAME_EFFECT_BUDGET' | 'FRAME_BUDGET_EXCEEDED' | 'LABEL_NOT_DRAWN' | 'LABEL_CACHE_NEAR_LIMIT' | 'PLAY_MADE_EVERY_FRAME' | 'BACKEND_FALLBACK';
    readonly message: string;
    readonly usage?: BrowserGameFrameUsage;
    readonly cause?: unknown;
}
/** What a frame that was not drawn held too much of. */
export type FrameBudgetCode = 'FRAME_IMAGE_BUDGET' | 'FRAME_EFFECT_BUDGET' | 'FRAME_BUDGET_EXCEEDED';
/**
 * What a frame that failed held too much of, or undefined when it failed for another reason. Such a frame is refused
 * before anything of it is drawn: as the stage is captured, or as the Host cuts its shapes and makes room for it. One
 * that holds less can be drawn after it.
 */
export function heldTooMuch(cause: unknown): FrameBudgetCode | undefined;
/** What a game's frames held, kept as each frame is drawn or refused. */
export interface GameFrameUsage {
    /** What the last frame drawn held, and the frames not drawn since the game began. */
    current(): BrowserGameFrameUsage;
    /** A frame drawn: what it held, told once when it first comes near a limit. */
    measure(frame: SharedRenderFrame2D, preparation?: BrowserGameFrameUsage['preparation']): void;
    /** A frame not drawn for holding more than a frame may: counted, and told once of each limit until a frame is drawn. */
    refuse(code: FrameBudgetCode, cause: unknown): void;
}
/** The usage of a game's frames, telling its warnings to `warn`. */
export function createGameFrameUsage(warn: (warning: BrowserGameWarning) => void): GameFrameUsage;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/shared/staticGraphicsTexture.d.ts' {
import type { CancellationSignal, SharedRenderFrame2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/text.d.ts' {
/** Share the explicit runtime entry's factory and owned public type identities. */
export { createTextRasterCache } from '__egret_types_egret2d__/packages/runtime/dist/text/index.d.ts';
export type * from '__egret_types_egret2d__/packages/runtime/dist/text/index.d.ts';
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { TextRasterMetrics, TextRasterRequestInput } from '__egret_types_egret2d__/packages/runtime/dist/text/index.d.ts';
export { createTextField } from '__egret_types_egret2d__/packages/engine/dist/text/textField.d.ts';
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
declare module '__egret_types_egret2d__/packages/runtime/dist/text/index.d.ts' {
/** Opt-in text orchestration; the default runtime entry stays unchanged. */
export { createTextRasterCache } from '__egret_types_egret2d__/packages/runtime/dist/text/TextRasterCache.d.ts';
export type * from '__egret_types_egret2d__/packages/runtime/dist/text/types.d.ts';
}
declare module '__egret_types_egret2d__/packages/runtime/dist/text/TextRasterCache.d.ts' {
import type { AssetManager } from '__egret_types_egret2d__/packages/runtime/dist/AssetManager.d.ts';
import type { TextRasterCache, TextRasterCacheOptions } from '__egret_types_egret2d__/packages/runtime/dist/text/types.d.ts';
/** Explicit CPU text orchestration; this entry owns no browser font or drawing surface. */
export function createTextRasterCache(assets: AssetManager, options: TextRasterCacheOptions): TextRasterCache;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/text/types.d.ts' {
import type { CancellationSignal, ImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { AssetLease } from '__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts';
import type { Texture } from '__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts';
const requestBrand: unique symbol;
const planBrand: unique symbol;
const cacheBrand: unique symbol;
/**
 * A shadow cast by the text: its colour and opacity, how far it falls and how soft it is. Distances are stage units,
 * so the shadow looks the same at every raster density.
 */
export interface TextShadow {
    /** 0xRRGGBB. */
    readonly color: number;
    /** 0 to 1. Defaults to 1; a shadow of 0 is no shadow. */
    readonly alpha?: number;
    /** How far it falls to the right and down, -512 to 512. Default to 0. */
    readonly offsetX?: number;
    readonly offsetY?: number;
    /** How soft its edge is, 0 to 128, as the blur of a canvas shadow: a Gaussian whose deviation is half of it. Defaults to 0. */
    readonly blur?: number;
}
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
    /** A shadow under the fill and the outline. Its extent is part of the ink, the raster and the bytes charged. */
    readonly shadow?: TextShadow;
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
    /**
     * Raster pixels per stage unit: the request's density, or a lower one when the text would pass 4096 pixels on an
     * edge or 1048576 in all at the request's. Providers paint at this density; x, y and the logical size place it.
     */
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
    /** Advertise only when both ink measurement and painting account for shadows, at the request's density. */
    readonly supportsShadow?: true;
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
declare module '__egret_types_egret2d__/packages/engine/dist/text/textField.d.ts' {
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { TextField, TextRasterCache } from '__egret_types_egret2d__/packages/engine/dist/text.d.ts';
/** Public explicit entry; shape, proxies and borrowed identities grant no authority. */
export function createTextField(engine: Engine, scope: Scope, cache: TextRasterCache): TextField;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameLabels.d.ts' {
import { Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { AssetLease, Engine, Scope, Texture } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { TextField, TextRasterCache, TextShadow } from '__egret_types_egret2d__/packages/engine/dist/text.d.ts';
import type { CanvasWorkSchedule } from '__egret_types_egret2d__/packages/engine/dist/web/text/browserTextWork.d.ts';
import type { BrowserGameParagraphLabel, BrowserGameParagraphLabelCreateOptions, createGameParagraphs } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameParagraph.d.ts';
import type { BrowserGameGlyphFont, BrowserGameGlyphFontOptions, buildGameGlyphFont } from '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameGlyphFont.d.ts';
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
    /**
     * A shadow under the words and their outline: its color, alpha, offset and blur in stage units, drawn at the game's
     * pixel ratio. None unless given; `undefined` takes it away.
     */
    readonly shadow?: TextShadow | undefined;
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameParagraph.d.ts' {
import type { Paragraph, ParagraphMetrics, ParagraphTextAlign, TextShadow } from '__egret_types_egret2d__/packages/engine/dist/paragraph.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { CanvasWorkSchedule } from '__egret_types_egret2d__/packages/engine/dist/web/text/browserTextWork.d.ts';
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
    /**
     * A shadow under the text, as a label's: color, alpha, offset and blur in stage units, drawn at the game's pixel
     * ratio. None unless given; `undefined` takes it away.
     */
    readonly shadow?: TextShadow | undefined;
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
declare module '__egret_types_egret2d__/packages/engine/dist/paragraph.d.ts' {
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { Paragraph, ParagraphCache } from '__egret_types_egret2d__/packages/runtime/dist/paragraph/index.d.ts';
export { createParagraphCache, TextEvent } from '__egret_types_egret2d__/packages/runtime/dist/paragraph/index.d.ts';
export type * from '__egret_types_egret2d__/packages/runtime/dist/paragraph/index.d.ts';
/** Optional paragraph assembly authenticates Engine, Scope and exact cache profile. */
export function createParagraph(engine: Engine, scope: Scope, cache: ParagraphCache): Paragraph;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/paragraph/index.d.ts' {
export { createParagraphCache } from '__egret_types_egret2d__/packages/runtime/dist/paragraph/ParagraphCache.d.ts';
export { TextEvent } from '__egret_types_egret2d__/packages/runtime/dist/paragraph/links.d.ts';
export type * from '__egret_types_egret2d__/packages/runtime/dist/paragraph/types.d.ts';
}
declare module '__egret_types_egret2d__/packages/runtime/dist/paragraph/ParagraphCache.d.ts' {
import type { AssetManager } from '__egret_types_egret2d__/packages/runtime/dist/AssetManager.d.ts';
import type { ParagraphCache, ParagraphCacheOptions } from '__egret_types_egret2d__/packages/runtime/dist/paragraph/types.d.ts';
/**
 * A fixed optional profile shares Engine/AssetManager leases and their shutdown authority. An asset manager has one
 * paragraph cache for its whole life: a second is refused with PARAGRAPH_CACHE_ALREADY_CREATED. Make it once and pass
 * it to every paragraph, UI leaf and text editor of the Engine.
 */
export function createParagraphCache(assets: AssetManager, options: ParagraphCacheOptions): ParagraphCache;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/paragraph/types.d.ts' {
import type { CancellationSignal, ImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { AssetLease } from '__egret_types_egret2d__/packages/runtime/dist/AssetLease.d.ts';
import type { EventType } from '__egret_types_egret2d__/packages/runtime/dist/Event.d.ts';
import type { Texture } from '__egret_types_egret2d__/packages/runtime/dist/Texture.d.ts';
import type { DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import type { TextShadow } from '__egret_types_egret2d__/packages/runtime/dist/text/types.d.ts';
export type { TextShadow } from '__egret_types_egret2d__/packages/runtime/dist/text/types.d.ts';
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
    /** Draws a request's `shadow`, at its density. The cache refuses a shadow for a provider that does not say so. */
    readonly shadow?: boolean;
}
/** Sorted, nonoverlapping UTF-16 [start, end); omitted fields inherit paragraph defaults. */
export interface ParagraphStyleRun {
    readonly start: number;
    readonly end: number;
    readonly fontFamilies?: readonly string[];
    readonly fontSize?: number;
    readonly fillColor?: number;
    /**
     * Makes the run a link: 1 to 2048 UTF-16 units, no control characters. A tap or a click on its text dispatches
     * `TextEvent.LINK` on the paragraph; runs next to each other with the same href are one link. The engine never opens
     * it: what it means is the game's. Providers never see it, and it is not part of the cache key.
     */
    readonly href?: string;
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
    /** Opt in to source hit/selection/caret geometry; omission keeps the old cache key. A request with a link has it. */
    readonly textGeometry?: boolean;
    /**
     * A shadow under the text, as a text raster's: distances in stage units, scaled by the density, and its extent part
     * of the image. Alpha 0 is no shadow. Needs a provider with `capabilities.shadow`.
     */
    readonly shadow?: TextShadow;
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
    /**
     * Image pixels per stage unit, when the provider drew the image at a lower density than the request's so that it
     * fits its image limits. Omitted means the request's; more than the request's is refused.
     */
    readonly density?: number;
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
    /** Image pixels per stage unit: the request's, or lower when the provider lowered it to fit its image limits. */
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
/**
 * A link of the paragraph on the stage: what the event of its activation carries. Its boxes are where its text was laid
 * out, in the paragraph's own units: one for each line it is on, as wide as its characters there and as tall as the
 * line. A link that a line cap hides has none.
 */
export interface ParagraphLink {
    readonly href: string;
    /** The text of the link, hidden part included: its accessible name. */
    readonly text: string;
    /** UTF-16 [start, end) of the source text. */
    readonly start: number;
    readonly end: number;
    readonly boxes: readonly ParagraphTextBox[];
}
/** Where an activation happened on the stage: what a pointer tap and a mouse activation both carry. */
export interface ParagraphActivationPoint {
    readonly globalX: number;
    readonly globalY: number;
}
/** The events of rich text, by their Egret names. */
export interface ParagraphTextEvents {
    /** Dispatched on a paragraph, once for each activation of one of its links. It does not bubble. */
    readonly LINK: EventType<ParagraphLink>;
}
/** Scope-owned, readonly display container. UI bindings prepare it while detached. */
export interface Paragraph extends DisplayObjectContainer {
    readonly [paragraphBrand]: true;
    setRequest(request: ParagraphRequestInput): void;
    prepare(): Promise<ParagraphMetrics>;
    getStatus(): ParagraphStatus;
    /** The links of the paragraph on the stage, in source order; they change when a prepared request is shown. */
    getLinks(): readonly ParagraphLink[];
    /** The link drawn at a point in the paragraph's own units. */
    linkAt(x: number, y: number): ParagraphLink | undefined;
    /**
     * Activates a link of `getLinks()`, as for a key or an assistive action: `TextEvent.LINK` is dispatched once. False,
     * and nothing dispatched, for a link the paragraph no longer shows.
     */
    activateLink(link: ParagraphLink): boolean;
    /**
     * Activates the link under each event of this type that reaches the paragraph as its target, such as a pointer
     * input's `events.tap` or a mouse input's `events.activate`. The paragraph is picked only where its `hitArea` is, as
     * every node is. One listener serves however many calls give the same type; it ends when every returned function
     * has been called, or their signals aborted, or the paragraph is disposed.
     */
    activateLinksWith<T extends ParagraphActivationPoint>(type: EventType<T>, options?: Readonly<{
        signal?: CancellationSignal;
    }>): () => void;
}
}
declare module '__egret_types_egret2d__/packages/runtime/dist/paragraph/links.d.ts' {
import type { ParagraphLink, ParagraphRequest, ParagraphTextEvents, ParagraphTextGeometry } from '__egret_types_egret2d__/packages/runtime/dist/paragraph/types.d.ts';
/** The events of rich text, by their Egret names. */
export const TextEvent: ParagraphTextEvents;
/**
 * The links of a request as its layout shows them, in source order. Runs next to each other with the same href are one
 * link. Each box spans the characters of the link on one line and the whole height of that line, so that a finger
 * between the glyphs of a line still finds it.
 */
export function paragraphLinksOf(request: ParagraphRequest, geometry: ParagraphTextGeometry | undefined): readonly ParagraphLink[];
/** The link whose box holds a point: left and top edges in, right and bottom edges out, so a shared edge hits once. */
export function paragraphLinkAt(links: readonly ParagraphLink[], x: unknown, y: unknown): ParagraphLink | undefined;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/game/browserGameGlyphFont.d.ts' {
import type { BitmapFont } from '__egret_types_egret2d__/packages/engine/dist/bitmapfont.d.ts';
import type { AssetLease, Scope, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/bitmapfont.d.ts' {
/** Optional bitmap fonts: BMFont and Egret fonts read, text laid out in them, and drawn as one mesh for each page. */
export { parseBitmapFont } from '__egret_types_egret2d__/packages/engine/dist/text/bitmapFontParse.d.ts';
export { createBitmapText, layoutBitmapText } from '__egret_types_egret2d__/packages/engine/dist/text/bitmapText.d.ts';
export type { BitmapFont, BitmapGlyph, BitmapText, BitmapTextGlyph, BitmapTextLayout, BitmapTextLayoutOptions, BitmapTextLine, BitmapTextOptions } from '__egret_types_egret2d__/packages/engine/dist/text/bitmapFontTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/text/bitmapFontParse.d.ts' {
import type { BitmapFont } from '__egret_types_egret2d__/packages/engine/dist/text/bitmapFontTypes.d.ts';
/** Whether a value is a font this entry read. */
export const isBitmapFont: (value: unknown) => value is BitmapFont;
/**
 * Reads a bitmap font: the text, XML or JSON forms of BMFont (from AngelCode's generator, Hiero, Glyph Designer, Littera and the like),
 * or Egret's own JSON of frames. A string is read as XML when it starts with `<`, as JSON when it starts with `{`, and as text otherwise;
 * white space and a byte order mark before it are left out.
 */
export function parseBitmapFont(source: string | object): BitmapFont;
}
declare module '__egret_types_egret2d__/packages/engine/dist/text/bitmapFontTypes.d.ts' {
import type { AssetLease, DisplayObjectContainer, Mesh2D, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
    /** How high a line of this character alone is. Only Egret's own fonts of frames say so; the font's `lineHeight` is then the greatest. */
    readonly lineHeight?: number;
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
declare module '__egret_types_egret2d__/packages/engine/dist/text/bitmapText.d.ts' {
import type { BitmapFont, BitmapText, BitmapTextLayout, BitmapTextLayoutOptions, BitmapTextOptions } from '__egret_types_egret2d__/packages/engine/dist/text/bitmapFontTypes.d.ts';
/** Lays text out in a bitmap font without drawing it: its lines, where each character goes, and its size. */
export function layoutBitmapText(font: BitmapFont, text: string, options?: BitmapTextLayoutOptions): BitmapTextLayout;
/** Draws text in a bitmap font as one mesh for each page it uses, laid out again whenever what it shows changes. */
export function createBitmapText(options: BitmapTextOptions): BitmapText;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/pointer.d.ts' {
export { createBrowserPointerInput } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserPointerInput.d.ts';
export type { PointerInput, PointerInputOptions } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInput.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserPointerInput.d.ts' {
import { bindPointerSurface } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInput.d.ts';
import type { PointerInput, PointerInputOptions } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInput.d.ts';
/** Private Play control arbitration on the existing browser pointer surface. */
export function claimBrowserPointerBegin(input: PointerInput, callback: Parameters<ReturnType<typeof bindPointerSurface>['claimBegin']>[0]): () => void;
export function wasBrowserPointerDownClaimed(event: PointerEvent): boolean;
/**
 * Private host readiness for the browser game: a lost WebGL context suspends the input for its host, and the
 * game gives that suspension up once it has drawn a frame on the restored context. A suspension of the
 * application or of the page stays. A closed input is left as it is.
 */
export function releaseBrowserPointerHost(input: PointerInput): void;
export type { PointerCancelReason, PointerSample, PointerSession } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInput.d.ts';
/** Pointer Events adapter for the explicit connected Canvas profile, untransformed but for the engine's own turn. */
export function createBrowserPointerInput(options: PointerInputOptions): PointerInput;
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/pointerInput.d.ts' {
export { screenControlFor, screenOccludersFor } from '__egret_types_egret2d__/packages/engine/dist/internal/uiControlReportState.d.ts';
import type { PointerInput, PointerInputOptions, PointerNotification, PointerSample, PointerSession } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
export type { PointerInput, PointerInputOptions, PointerInputEvents, PointerNotification, PointerCancelReason, PointerContact, PointerEventKind, PointerSample, PointerSession, PointerType, PointerUpdate, PointerRouterState } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
type BrowserBeginClaim = (sample: PointerSample, target: PointerNotification['target']) => PointerNotification['target'];
/**
 * Who keeps an input suspended: the application through `setInteractive(false)`, the rendering host after a lost
 * context, and the browser surface while the page cannot be mapped. The input is interactive while none does.
 */
type SuspensionHolder = 'application' | 'host' | 'surface';
interface SurfaceBinding {
    readonly surface: object;
    report(cause: unknown): void;
    onClose(callback: () => void): () => void;
    begin(sample: PointerSample, claimed: () => void): PointerSession | undefined;
    claimBegin(callback: BrowserBeginClaim): () => void;
    /** Suspends the input for a holder other than the application; its contacts are cancelled with `suspended`. */
    hold(holder: Exclude<SuspensionHolder, 'application'>): void;
    /** Gives up that holder's suspension. The input resumes when no holder is left. */
    release(holder: Exclude<SuspensionHolder, 'application'>): void;
}
/** Private browser assembly authority; never exported by the optional public entry. */
export function bindPointerSurface(input: PointerInput): SurfaceBinding;
/** Pointer input for the stage: touches, mouse buttons and pens become contacts delivered to the nodes under them. */
export function createPointerInput(options: PointerInputOptions): PointerInput;
}
declare module '__egret_types_egret2d__/packages/engine/dist/internal/uiControlReportState.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/keyboard.d.ts' {
export { createBrowserKeyboardInput } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserKeyboardInput.d.ts';
export type { KeyboardSample, KeyboardCancelReason, KeyboardKeyPayload, KeyboardCancelPayload, KeyboardFocusPayload, KeyboardFocusChange, KeyboardInputOptions, KeyboardTargetOptions, KeyboardTargetRegistration, KeyboardInputSnapshot, KeyboardInputEvents, KeyboardFocusOptions, KeyboardInput } from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInput.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserKeyboardInput.d.ts' {
import type { KeyboardInput, KeyboardInputOptions } from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInput.d.ts';
/** Canvas-local native keyboard bridge. Canvas focus remains application-owned. */
export function createBrowserKeyboardInput(options: KeyboardInputOptions): KeyboardInput;
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/keyboardInput.d.ts' {
import type { KeyboardInput, KeyboardInputOptions } from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
export type * from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/input/keyboardInputTypes.d.ts' {
import type { DisplayObject, EventType, Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/hover.d.ts' {
export { createBrowserHoverInput } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserHoverInput.d.ts';
export type { BrowserHoverInputOptions, WheelPagePolicy } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserHoverInput.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserHoverInput.d.ts' {
import type { HoverInput, HoverInputOptions } from '__egret_types_egret2d__/packages/engine/dist/hover.d.ts';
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
 * Private host readiness for the browser game. An adapter the game has taken over no longer suspends the input when
 * the WebGL context is lost: it holds itself for the game's Host as it does for a page it cannot map, leaving what is
 * hovered with reason `viewport` and dropping events. The logical input is not touched, so a suspension of the
 * application stays through the loss and the restoration.
 */
export function takeBrowserHoverHost(input: HoverInput): void;
/** Gives up that hold, once the game has drawn a frame on the restored context. */
export function releaseBrowserHoverHost(input: HoverInput): void;
/**
 * Hover and wheel of the page for the canvas of a started Engine, in the same connected
 * profile as the pointer adapter, untransformed but for the engine's own turn. It captures no
 * pointer and sets no style, so it shares the canvas with that adapter.
 */
export function createBrowserHoverInput(options: BrowserHoverInputOptions): HoverInput;
}
declare module '__egret_types_egret2d__/packages/engine/dist/hover.d.ts' {
/** Optional hover and wheel routing: no browser listener or renderer is loaded by this entry. */
export { createHoverInput } from '__egret_types_egret2d__/packages/engine/dist/input/hoverInput.d.ts';
export type { HoverInput, HoverInputEvents, HoverInputOptions, HoverInputState, HoverLeaveReason, HoverNotification, HoverPoint, HoverPointerType, HoverSample, HoverState, HoverTransition, WheelNotification, WheelPoint, WheelSample, WheelUnit } from '__egret_types_egret2d__/packages/engine/dist/input/hoverInputTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/hoverInput.d.ts' {
import type { HoverInput, HoverInputOptions } from '__egret_types_egret2d__/packages/engine/dist/input/hoverInputTypes.d.ts';
export type { HoverInput, HoverInputEvents, HoverInputOptions, HoverInputState, HoverLeaveReason, HoverNotification, HoverPoint, HoverPointerType, HoverSample, HoverState, HoverTransition, WheelNotification, WheelPoint, WheelSample, WheelUnit } from '__egret_types_egret2d__/packages/engine/dist/input/hoverInputTypes.d.ts';
/**
 * Hover and wheel routing over the display tree of a started Engine. It holds no contact: a press
 * belongs to the pointer input, and a pointer that presses stops hovering until it is released.
 */
export function createHoverInput(options: HoverInputOptions): HoverInput;
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/hoverInputTypes.d.ts' {
import type { DisplayObject, EventType, Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/game/BrowserStatsPanel.d.ts' {
import type { SharedRenderFrame2D } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/webgl2.d.ts' {
export { createSharedWebGL2Host } from '__egret_types_egret2d__/packages/engine/dist/web/webgl2/WebGL2Host.d.ts';
export type { SharedWebGL2HostOptions, SharedWebGL2PageBatching } from '__egret_types_egret2d__/packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts';
export type { SharedWebGL2Host, SharedLayerWebGL2Host, SharedWebGL2Layer2D, SharedWebGL2LayerEffect2D, SharedWebGL2LayerPlacement2D, SharedWebGL2LayerStatus, SharedWebGL2HostStatus, SharedWebGL2Readback, WebGL2HostState, WebGL2HostErrorCode, WebGL2HostFailure, WebGL2HostDiagnostic, WebGL2HostStatus } from '__egret_types_egret2d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts';
export type { SharedWebGL2FrameTiming, SharedWebGL2TimingPhase, SharedWebGL2TimingSample, SharedWebGL2StartupTiming } from '__egret_types_egret2d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts';
export type { SharedDeviceSessionState, SharedDeviceSessionStatus, SharedHostResourceStatus } from '__egret_types_egret2d__/packages/engine/dist/web/shared/sharedDeviceSession.d.ts';
export type { SharedFrameUploadOptions, SharedFrameUploadReady, SharedFrameSubmission, SharedFrameUpload } from '__egret_types_egret2d__/packages/engine/dist/web/shared/sharedFrameUpload.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/webgl2/WebGL2Host.d.ts' {
import type { SharedWebGL2HostOptions } from '__egret_types_egret2d__/packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts';
import type { SharedLayerWebGL2Host } from '__egret_types_egret2d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts';
/** Explicit compatibility backend; the Engine retains the original shared-frame contract. */
export function createSharedWebGL2Host(options: SharedWebGL2HostOptions): SharedLayerWebGL2Host;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/webgl2/sharedWebGL2Options.d.ts' {
import type { SharedPreparationOptions2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
import type { SharedStorageLimits2D } from '__egret_types_egret2d__/packages/engine/dist/web/shared/sharedSubmissionStorage2D.d.ts';
import type { WebGL2HostDiagnostic } from '__egret_types_egret2d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts' {
import type { PreparedEffects2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/sharedEffects2D.d.ts';
import type { CompressedImageData2D, CompressedImageFormat2D, ImageData2D, SharedPage2D, SharedRenderFrame2D, SharedRenderCommand2D, SharedMaterial2D, SharedRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import { TexturedPreparationBudget2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/texturedPreparationBudget2D.d.ts';
import type { TexturedPreparationLimits2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/texturedPreparationBudget2D.d.ts';
import type { RetainedSharedDraw2D, SharedPreparationRetention2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/sharedPreparationRetention2D.d.ts';
import { type SharedContainedQuad2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/sharedContainedQuad2D.d.ts';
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
export function sharedPageImage(page: SharedPage2D): ImageData2D | CompressedImageData2D;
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
/**
 * The browser Host consumes these private representations synchronously during submission. `compressedPageFormats`
 * are the compressed formats the Host samples now: a compressed page of another format is refused.
 */
export function prepareSharedDrawsForSubmission2D(frame: SharedRenderFrame2D, width: number, height: number, options: SharedPreparationOptions2D, retention?: SharedPreparationRetention2D, compressedPageFormats?: readonly CompressedImageFormat2D[]): PreparedSharedFrame2D;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/sharedEffects2D.d.ts' {
import type { SharedRenderFrame2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
/** Top-left coordinates in the backing surface. Siblings reuse a size but may have different origins. */
interface EffectRect2D {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** `spread` is the radius in backing pixels of a glow or outline, whose alpha a pass spreads into the group's scratch target, or -1 for neither. */
export interface PreparedEffect2D {
    readonly rect: EffectRect2D;
    readonly parent: EffectRect2D;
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
    readonly levels: readonly {
        readonly width: number;
        readonly height: number;
    }[];
    readonly targetCount: number;
    readonly uniformBytes: number;
}
/** All admission precedes target/buffer allocation. Clips execute at group composition. */
export function prepareEffects2D(frame: SharedRenderFrame2D, ratio: number, enabled: boolean): PreparedEffects2D;
type EffectEntry2D = {
    readonly kind: 'barrier';
    readonly ordinal: number;
} | {
    readonly kind: 'draw';
    readonly pageIndex: number | undefined;
    readonly polygons: readonly (readonly {
        readonly x: number;
        readonly y: number;
    }[])[];
};
/**
 * Plan only from validated, clipped backing geometry. No retained vertex or draw block is changed.
 * Grow bounds outwards from children, then place the shared pair at each depth inside its actual parent.
 * A wide sibling can change the size of a pair without moving another group's content on screen.
 */
export function fitEffectTargets2D(effects: PreparedEffects2D, entries: readonly EffectEntry2D[], width: number, height: number): PreparedEffects2D;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/texturedPreparationBudget2D.d.ts' {
import type { PreparedStageCost2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/prepareRectangles2D.d.ts';
import type { PreparationBudget2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/prepareRectangles2D.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/prepareRectangles2D.d.ts' {
import type { ClipRectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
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
/** A zero here is inconclusive. The ordinary path charges and evaluates its robust predicate. */
export function strictTurn2D(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number;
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
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/sharedPreparationRetention2D.d.ts' {
import type { CompressedImageData2D, ImageData2D, SharedGeometry2D, SharedMaterial2D, SharedRegion2D, TexturedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { PreparedStageCost2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/prepareRectangles2D.d.ts';
import type { PreparedSharedDraw2D, SharedDrawCommand2D, SharedPoint2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
import type { PackedSharedDraw2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/packSharedDraws2D.d.ts';
/**
 * A Host keeps its last frame and at most one dormant background mesh. A repeated draw is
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
    page: ImageData2D | CompressedImageData2D | undefined;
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
/** Created only for an observed frame. No command or row survives in a published sample. */
function startMeasurement(): {
    cacheHits: number;
    cacheMisses: number;
    cacheMissAbsent: number;
    cacheMissTransform: number;
    cacheMissClip: number;
    cacheMissChanged: number;
    cacheMissDynamic: number;
    cacheMissBudget: number;
    rebuiltVertices: number;
    batches: number;
    reusedBatches: number;
};
export class SharedPreparationRetention2D {
    #private;
    measurement: ReturnType<typeof startMeasurement> | undefined;
    /** The reader sees only finished batch plans, never a mutable count from a frame in progress. */
    observe(): () => Readonly<ReturnType<typeof startMeasurement>> | undefined;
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
     * every later draw from its result. After eight misses, retry nearby places only every sixteen misses
     * or where a small change in the command count predicts a stationary draw. A run of moving draws
     * before a fixed panel can hide an insertion or removal. The count never stands in for sameDraw.
     * A kept draw answers one draw of a frame.
     */
    find(ordinal: number, command: SharedDrawCommand2D, material: SharedMaterial2D, region: SharedRegion2D | undefined, page: ImageData2D | CompressedImageData2D | undefined, geometry: Geometry | undefined): RetainedSharedDraw2D | undefined;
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
    keep(ordinal: number, found: RetainedSharedDraw2D | undefined, command: SharedDrawCommand2D, material: SharedMaterial2D, region: SharedRegion2D | undefined, page: ImageData2D | CompressedImageData2D | undefined, geometry: Geometry | undefined, prepared: PreparedSharedDraw2D, preparedVertices: number, predicates: number, tupleComparisons: number): RetainedSharedDraw2D | undefined;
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
    /** A batch may retain a whole draw only while its packed record is charged to the draw. */
    holdsPacked(draw: PackedSharedDraw2D): boolean;
    /** The kept batch whose first draw was at this place in its frame. */
    findBatch(ordinal: number): RetainedSharedBatch2D | undefined;
    /** A kept batch that is a batch of this frame stays kept. */
    carryBatch(batch: RetainedSharedBatch2D): void;
    /** Whether there is room to keep a batch of this many draws with these joined rows. */
    roomForBatch(draws: number, joinedBytes: number): boolean;
    /** Keeps a batch this frame joined. The caller has asked whether there is room. */
    keepBatch(members: (PackedSharedDraw2D | undefined)[], lengths: Uint32Array<ArrayBuffer>, pages: Int32Array<ArrayBuffer>, joined: PackedSharedDraw2D): void;
    /** The batches of the frame are complete: what it kept replaces what was kept before. */
    commitBatches(count: number): void;
}
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/packSharedDraws2D.d.ts' {
import type { PreparedSharedDraw2D, PreparedSharedFrame2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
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
 * a draw depend on its geometry alone, except the place of its region and its opacity, which are written anew only when their represented values change.
 * A kept draw that rested, whose record preparation gave again, is packed once and its packed record kept:
 * the next frame is given that record, while the draw goes on resting, for the charges alone.
 */
export function packSharedDraws2D(prepared: PreparedSharedFrame2D, localProjection?: boolean): PackedSharedEntry2D[];
}
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/sharedContainedQuad2D.d.ts' {
import type { SharedPoint2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/shared/sharedSubmissionStorage2D.d.ts' {
import type { PreparedSharedFrame2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/prepareSharedDraws2D.d.ts';
import type { SharedPageCopyDiagnostics2D } from '__egret_types_egret2d__/packages/engine/dist/rendering/sharedColor2D.d.ts';
import type { ProjectionPlan2D } from '__egret_types_egret2d__/packages/engine/dist/web/shared/imageProjections2D.d.ts';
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
const hints: {
    color: string;
    upload: string;
    readback: string;
    canonical: string;
    'pending-frames': string;
    'pending-upload': string;
    'pending-readback': string;
    'pending-pages': string;
    'pending-geometry': string;
    'pending-color': string;
    'pending-canonical': string;
};
function budgetDetails(prepared: PreparedSharedFrame2D, reason: keyof typeof hints, requested: number, limit: number): Readonly<{
    reason: "pending-frames";
    width: number;
    height: number;
    depth: number;
    hint: string;
    requestedFrames: number;
    limitFrames: number;
}> | Readonly<{
    reason: "canonical" | "color" | "pending-canonical" | "pending-color" | "pending-geometry" | "pending-pages" | "pending-readback" | "pending-upload" | "readback" | "upload";
    width: number;
    height: number;
    depth: number;
    hint: string;
    requestedBytes: number;
    limitBytes: number;
}>;
export class SharedStorageError2D extends Error {
    readonly reason: 'budget' | 'device' | 'backpressure' | 'serial';
    readonly details?: ReturnType<typeof budgetDetails> | undefined;
    constructor(reason: 'budget' | 'device' | 'backpressure' | 'serial', details?: ReturnType<typeof budgetDetails> | undefined);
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
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/rendering/sharedColor2D.d.ts' {
import type { CompressedImageData2D, ImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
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
/**
 * One actual source copy and one tight canonical output; callers reserve that peak first. A compressed page is
 * already in the page's colours: its blocks are copied as they are, and it has one level.
 */
export function copySharedPagePixels(image: ImageData2D | CompressedImageData2D, diagnostics?: SharedPageCopyDiagnostics2D, levels?: number): Uint8Array<ArrayBuffer>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/shared/imageProjections2D.d.ts' {
import type { CompressedImageData2D, ImageData2D, TextureRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
/** One uploaded crop of one source image, as the shared WebGPU Host plans its uploads. */
export interface ProjectionView2D {
    readonly image: ImageData2D | CompressedImageData2D;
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/webgl2/webgl2Types.d.ts' {
import type { CompressedImageFormat2D, SharedRenderFrame2D, SharedRenderHostAdapter } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { SharedDeviceSessionStatus, SharedHostResourceStatus } from '__egret_types_egret2d__/packages/engine/dist/web/shared/sharedDeviceSession.d.ts';
import type { SharedFrameUpload, SharedFrameUploadOptions } from '__egret_types_egret2d__/packages/engine/dist/web/shared/sharedFrameUpload.d.ts';
/** Cache decisions, freshly packed vertex rows and planned 2D batches for one frame. */
interface SharedPreparationSample2D {
    readonly cacheHits: number;
    readonly cacheMisses: number;
    readonly cacheMissAbsent: number;
    readonly cacheMissTransform: number;
    readonly cacheMissClip: number;
    readonly cacheMissChanged: number;
    readonly cacheMissDynamic: number;
    readonly cacheMissBudget: number;
    readonly rebuiltVertices: number;
    readonly batches: number;
    readonly reusedBatches: number;
}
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
    /**
     * The compressed page formats the host samples now, of `astc-4x4`, `bc7` and `etc2-rgba8` in that order: those
     * whose WebGL extension its current context has (ASTC with the LDR profile), asked again of each restored context.
     * A frame with a compressed page of another format is refused with `WEBGL2_FRAME_PROFILE_UNSUPPORTED`. Frozen;
     * empty while the host is not active, and after it closes.
     */
    readonly compressedPageFormats?: readonly CompressedImageFormat2D[];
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
    /** Enable shared 2D preparation counts. Read the last completed ordinary batch plan, if any. */
    observeSharedPreparation?(): () => SharedPreparationSample2D | undefined;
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/shared/sharedDeviceSession.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/shared/sharedFrameUpload.d.ts' {
import type { CancellationSignal } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playText.d.ts' {
import { Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { DisplayObject, Scope } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { BrowserGame, BrowserGameLabelOptions } from '__egret_types_egret2d__/packages/engine/dist/web/game.d.ts';
type TextShadow = NonNullable<BrowserGameLabelOptions['shadow']>;
/** A font family a game gives, as a CSS family list: refused unless it is words of at most 256 characters. */
export function playFontFamily(value: unknown): string;
/** Text to show: where, how large, its color, outline, shadow and alignment, whether bold, its layer and locale. */
export interface PlayTextOptions {
    readonly x?: number;
    readonly y?: number;
    /** The height of the letters, in stage units. 24 unless given. */
    readonly size?: number;
    /** White unless given. */
    readonly color?: number;
    /**
     * An outline around the letters: how far it reaches past them, from 0 to 512 stage units. None unless given. It and
     * the shadow are drawn around the letters, which stand where they stand without them.
     */
    readonly stroke?: number;
    /** The colour of the outline. Black unless given. */
    readonly strokeColor?: number;
    /**
     * A shadow under the letters and their outline: its `color`, its `alpha` from 0 to 1, how far right and down it
     * falls (`offsetX`, `offsetY`) and how soft it is (`blur`, 0 to 128), in stage units. None unless given.
     */
    readonly shadow?: BrowserGameLabelOptions['shadow'];
    /** Which part of the words `x` is: their left end (the default), their middle or their right end. */
    readonly align?: 'left' | 'center' | 'right';
    readonly bold?: boolean;
    /**
     * A CSS font family list, such as `'Georgia, "Times New Roman", serif'`: the first face the device has that draws a
     * character draws it, and a generic family such as `sans-serif` is the browser's own face. `game.fontFamily` unless
     * given.
     */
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
/** What of a text's look can be set after it is made. */
type TextLook = Pick<PlayTextOptions, 'color' | 'size' | 'stroke' | 'strokeColor' | 'shadow'>;
/** A line of text: a sprite to place, fade, tween and remove like any other, with words that can be changed. */
export class PlayText extends Sprite {
    #private;
    constructor(text: string, changed: (text: string) => void, color?: number, size?: number, styled?: (style: TextLook) => void, readReady?: () => Promise<void>, ended?: () => void, outline?: Pick<TextLook, 'stroke' | 'strokeColor' | 'shadow'>);
    /** The current words/style are installed on the display when this resolves. Read again after a change.
     * A superseded or removed pending revision rejects with AbortError, as does one of a text that gives its words back
     * while it is off the stage, or hidden past the budget of hidden texts; raster failures reject too.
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
    /** How far the outline reaches past the letters; 0 is none. What is not from 0 to 512 is not taken. */
    get stroke(): number;
    set stroke(value: number);
    /** The colour of the outline, `0xRRGGBB`, kept while there is none. What is not a colour is not taken. */
    get strokeColor(): number;
    set strokeColor(value: number);
    /** The shadow under the letters and their outline; `undefined` takes it away. What is not a shadow is not taken. */
    get shadow(): TextShadow | undefined;
    set shadow(value: TextShadow | undefined);
}
/** What a game's texts are made with. */
export interface PlayTextsContext {
    readonly browser: BrowserGame;
    /** The page whose canvas measures a text as it is made; without one a text's size is known once it is drawn. */
    readonly page: Document | undefined;
    /** A host that measures text in the same face and units as its own atlas. */
    readonly measureTextInk?: (lines: readonly string[], style: {
        readonly family: string;
        readonly size: number;
        readonly weight: number;
        readonly italic: boolean;
    }) => readonly Pick<TextMetrics, 'width' | 'actualBoundingBoxLeft' | 'actualBoundingBoxRight' | 'actualBoundingBoxAscent' | 'actualBoundingBoxDescent'>[];
    /** The game's font family now, for a text that names none. */
    readonly fontFamily: () => string;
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
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserWakeLock.d.ts' {
/**
 * What keeping the screen awake has come to. `'off'` while it is not asked for. `'pending'` while the platform has not
 * answered, or, for a page just shown again, has yet to be asked again. `'held'` while the platform keeps the screen
 * awake. `'hidden'` while the page is hidden, where no platform keeps it; it is asked for again when the page is shown.
 * `'denied'` when the platform refused it, or took it back while the page was shown; it is asked for again when the
 * page is shown again or the game asks again. `'unavailable'` where the page has no way to keep the screen awake.
 */
export type BrowserWakeLockStatus = 'off' | 'pending' | 'held' | 'hidden' | 'denied' | 'unavailable';
/** The page whose screen is kept awake. The global `document` and `navigator` unless given, as for another frame. */
export interface BrowserWakeLockOptions {
    /** Whether the page is shown, and the `visibilitychange` events that say when that changes. */
    readonly document?: {
        readonly visibilityState: string;
        addEventListener(type: 'visibilitychange', listener: () => void): void;
        removeEventListener(type: 'visibilitychange', listener: () => void): void;
    };
    /** Its `wakeLock`, as `navigator.wakeLock` gives it. A navigator without one cannot keep the screen awake. */
    readonly navigator?: {
        readonly wakeLock?: {
            request(type: 'screen'): Promise<{
                readonly released: boolean;
                release(): Promise<void>;
                addEventListener(type: 'release', listener: () => void): void;
                removeEventListener(type: 'release', listener: () => void): void;
            }>;
        };
    };
}
/** The screen kept awake while asked: `keepAwake(true)` asks, `keepAwake(false)` lets it go, `dispose` ends it. */
export interface BrowserWakeLock {
    /**
     * Keeps the screen from dimming and locking while `on` is true. The request is made within the call, so a call from
     * a tap is made within the tap. The promise gives `status` once the platform has answered, and is never rejected. A
     * call that changes nothing asks nothing: while the lock is held or asked for, asking again only waits for it.
     */
    keepAwake(on: boolean): Promise<BrowserWakeLockStatus>;
    /** What keeping the screen awake has come to now. */
    readonly status: BrowserWakeLockStatus;
    /** Lets the screen go and stops following the page. Afterwards `status` is `'off'` and `keepAwake` asks nothing. */
    dispose(): void;
}
/**
 * Keeps a page's screen awake while it is asked to: for an idle game, a replay or a long scene that the player watches
 * without touching. See `keepAwake` of `@egret/engine/play` for a game of `play`.
 */
export function createBrowserWakeLock(options?: BrowserWakeLockOptions): BrowserWakeLock;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playTouch.d.ts' {
import { Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { PointerCancelReason } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserPointerInput.d.ts';
import type { PlayGame } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import type { ViewRect } from '__egret_types_egret2d__/packages/engine/dist/web/view.d.ts';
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
    /** Whether a modal view is open: it takes the input, so the controls give way to it until it closes. */
    modal(): boolean;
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/view.d.ts' {
import type * as Shared from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
export type { Badges, CompactOptions, Request, ViewAnchor, ViewSize, ViewParagraphStyle, ViewPanel, ViewText, ViewButton, ViewBar, ViewToggle, ViewSpace, ViewImage, ViewPart, ViewSkin, ViewDescription, ViewRect, ViewFrame, ViewVariant, ViewPlannedPart, ViewPlan } from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts' {
export { createBadges, createRequest, formatCompact, keyCap } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewParts.d.ts';
export type { Badges, CompactOptions, Request } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewParts.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/ui/gameViewParts.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playAudio.d.ts' {
import type { Scope } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import { createBrowserAudio } from '__egret_types_egret2d__/packages/engine/dist/web/audio.d.ts';
import type { SfxRecipe } from '__egret_types_egret2d__/packages/engine/dist/web/play/playSfx.d.ts';
import type { MusicMood, MusicOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playMusic.d.ts';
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
type MixerLike = ReturnType<typeof createBrowserAudio>['mixer'];
/** What a game's sound is made with. */
export interface PlayAudioContext {
    /** An injected mixer remains owned by the host. */
    readonly mixer?: MixerLike;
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
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/audio.d.ts' {
export { createBrowserAudio, createWebAudioBackend } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserAudio.d.ts';
export type { BrowserAudio, BrowserAudioOptions, BrowserAudioInput, BrowserAudioInputOptions, BrowserAudioGlide, WebAudioBackend, WebAudioBackendOptions } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserAudio.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserAudio.d.ts' {
import type { AudioBackend, AudioMixer, AudioMixerOptions } from '__egret_types_egret2d__/packages/engine/dist/audio.d.ts';
/** Browser audio to make: its audio context, what unlocks it, whether it pauses when the page is hidden, and its limiter. */
export interface BrowserAudioOptions extends Omit<AudioMixerOptions, 'backend' | 'locked'> {
    /** An output the page made. It is used as it is and is not closed with the mixer. Without it one is made. */
    readonly context?: BaseAudioContext;
    /** Where the first touch or key of the person is listened for. Defaults to the document. */
    readonly unlockTarget?: EventTarget;
    /** Silence while the page is hidden. Defaults to true. */
    readonly pauseWhenHidden?: boolean;
    /**
     * Told what failed where nothing could be returned: in a listener of the page, or after the
     * output was asked to start or stop. Without it the failure is reported to the page.
     */
    readonly onError?: (cause: unknown) => void;
    /**
     * A limiter on the way out, so many sounds at once do not clip. `true` uses a gentle setting that leaves
     * ordinary transients alone; an object sets the compressor itself. Off by default.
     */
    readonly limiter?: boolean | BrowserAudioLimiter;
}
/** The compressor of the limiter, in its own units: decibels for threshold and knee, seconds for the times. */
export interface BrowserAudioLimiter {
    readonly threshold?: number;
    readonly knee?: number;
    readonly ratio?: number;
    readonly attack?: number;
    readonly release?: number;
}
/** The Web Audio half of browser sound alone: its output, what unlocks it, whether it pauses when hidden, its limiter. */
export interface WebAudioBackendOptions {
    readonly context?: BaseAudioContext;
    readonly unlockTarget?: EventTarget;
    readonly pauseWhenHidden?: boolean;
    readonly onError?: (cause: unknown) => void;
    readonly limiter?: boolean | BrowserAudioLimiter;
}
/**
 * A backend for `createAudioMixer` that plays through Web Audio. Give `locked` to the mixer as it is made, and then the
 * mixer to `attach`, so the lock follows the first touch and the sound pauses while the page is hidden.
 */
export interface WebAudioBackend extends AudioBackend {
    readonly context: BaseAudioContext;
    /** What every sound passes on its way out, once the mixer has made its master bus. */
    readonly output: AudioNode | undefined;
    /** Whether the output is waiting for the person to touch the page before it may sound. */
    readonly locked: boolean;
    /** The mixer made on this backend: its lock follows the output from now on. Once only. */
    attach(mixer: AudioMixer): void;
    /** Feed a caller-owned Web Audio graph into a named mixer bus after attaching the mixer. */
    createInput(bus: string, options?: BrowserAudioInputOptions): BrowserAudioInput;
}
/** A sound mixer playing through Web Audio, with its context and output node. */
export interface BrowserAudio {
    readonly mixer: AudioMixer;
    readonly context: BaseAudioContext;
    /** What every sound passes on its way out. An analyser of the page can listen here. */
    readonly output: AudioNode;
    /** Feed a caller-owned Web Audio graph into a named mixer bus. */
    createInput(bus: string, options?: BrowserAudioInputOptions): BrowserAudioInput;
    /** The same as disposing the mixer. A scope can own the sound of a game through this. */
    dispose(): void;
}
/** Initial levels for an external input. Optional pan and lowpass enable those processors. */
export interface BrowserAudioInputOptions {
    /** 0 to 1. Defaults to 1. */
    readonly volume?: number;
    /** Independent attenuation, 0 to 1. Defaults to 1. */
    readonly duck?: number;
    /** Native equal-power stereo pan, -1 to 1. Omitted means no panner. */
    readonly pan?: number;
    /** Initial lowpass cutoff in Hz, greater than zero and no higher than Nyquist. Omit to bypass. */
    readonly lowpass?: number;
}
/** An exponential approach to a parameter's new value, with a time constant in seconds. */
export interface BrowserAudioGlide {
    /** (0, 60]; by default a short linear ramp prevents steps. */
    readonly timeConstant?: number;
}
/** A mixer-owned input strip; its upstream generators, decoded buffers and transport are caller-owned. */
export interface BrowserAudioInput {
    readonly input: AudioNode;
    readonly disposed: boolean;
    setVolume(value: number, options?: BrowserAudioGlide): void;
    setDuck(value: number, options?: BrowserAudioGlide): void;
    /** Present only when pan was requested and the host has a native stereo panner. */
    readonly setPan?: (value: number, options?: BrowserAudioGlide) => void;
    /** Present only if a lowpass filter was requested. */
    readonly setLowpass?: (frequency: number, options?: BrowserAudioGlide) => void;
    dispose(): void;
}
/**
 * A Web Audio backend for a mixer the page makes itself with `createAudioMixer`:
 *
 *     const backend = createWebAudioBackend();
 *     const mixer = createAudioMixer({ backend, locked: backend.locked });
 *     backend.attach(mixer);
 *
 * `createBrowserAudio` does these three steps in one call.
 */
export function createWebAudioBackend(options?: WebAudioBackendOptions): WebAudioBackend;
/**
 * Sound for a page on Web Audio. A page may not sound before the person has touched it: until
 * then the mixer is locked, music asked for waits, and the first touch or key lets it start.
 */
export function createBrowserAudio(options?: BrowserAudioOptions): BrowserAudio;
}
declare module '__egret_types_egret2d__/packages/engine/dist/audio.d.ts' {
/** Optional sound for a 2D game, free of the DOM; importing it creates no output and starts no work. */
export { createAudioMixer } from '__egret_types_egret2d__/packages/engine/dist/audio/audioMixer.d.ts';
export type { AudioBackend, AudioBackendBus, AudioBackendSound, AudioBackendStart, AudioBackendVoice, AudioBus, AudioBusOptions, AudioBusSnapshot, AudioEndReason, AudioFade, AudioMixer, AudioMixerOptions, AudioMixerSnapshot, AudioMixerState, AudioMusicOptions, AudioPlayOptions, AudioSound, AudioVoice, AudioVoiceState } from '__egret_types_egret2d__/packages/engine/dist/audio/audioTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/audio/audioMixer.d.ts' {
import type { AudioMixer, AudioMixerOptions } from '__egret_types_egret2d__/packages/engine/dist/audio/audioTypes.d.ts';
/**
 * Volumes, voices and one music over a backend that makes the sound. It keeps no clock of its own
 * and starts no work: a fade is a line the backend follows, and the end of a voice is told by it.
 */
export function createAudioMixer(options: AudioMixerOptions): AudioMixer;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playSfx.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playMusic.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playOverlap.d.ts' {
import type { DisplayObject, Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playWidgets.d.ts' {
import { Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { PlayGame } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playView.d.ts' {
import type { PlayGame } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import type { UiSemantics } from '__egret_types_egret2d__/packages/engine/dist/semantics.d.ts';
export type { PlayView, PlayViewBinding, PlayViewEditOptions, PlayViewOptions } from '__egret_types_egret2d__/packages/engine/dist/ui/viewSession.d.ts';
export type { PlayConfirmOptions, PlayHint, PlayHints, PlayLoadingOptions, PlaySelectChoice, PlaySelectOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playDialogs.d.ts';
export function createPlayViews(game: PlayGame, hooks: {
    readonly failed: (cause: unknown) => void;
    readonly semantics: () => UiSemantics | undefined;
    readonly uiScale?: () => number;
}): {
    view: <S>(description: import("__egret_types_egret2d__/packages/engine/dist/web/view.d.ts").ViewDescription, options?: import("__egret_types_egret2d__/packages/engine/dist/ui/viewSession.d.ts").PlayViewOptions<S>) => import("__egret_types_egret2d__/packages/engine/dist/ui/viewSession.d.ts").PlayView<S>;
    confirm: (message: string, options?: import("__egret_types_egret2d__/packages/engine/dist/web/play/playDialogs.d.ts").PlayConfirmOptions) => Promise<boolean>;
    select: <T extends string | number>(choices: readonly import("__egret_types_egret2d__/packages/engine/dist/web/play/playDialogs.d.ts").PlaySelectChoice<T>[], options?: import("__egret_types_egret2d__/packages/engine/dist/web/play/playDialogs.d.ts").PlaySelectOptions<T>) => Promise<T | undefined>;
    hints: (list: readonly import("__egret_types_egret2d__/packages/engine/dist/web/play/playDialogs.d.ts").PlayHint[]) => import("__egret_types_egret2d__/packages/engine/dist/web/play/playDialogs.d.ts").PlayHints;
    loading: <T>(tasks: readonly (Promise<T> | (() => T | Promise<T>))[], options?: import("__egret_types_egret2d__/packages/engine/dist/web/play/playDialogs.d.ts").PlayLoadingOptions) => Promise<T[]>;
    readonly editing: boolean;
    readonly asking: boolean;
    readonly modalActive: boolean;
    keyDown: (event: import("__egret_types_egret2d__/packages/engine/dist/ui/viewSession.d.ts").GameViewKeySample, embedded: boolean) => boolean;
    padButtons: (pressed: ReadonlySet<string>, legacyAsking: boolean) => ReadonlySet<string>;
    wheel: (x: number, y: number, delta: number, mode: number) => boolean;
    tick: (seconds: number) => void;
    arrange: () => void;
    reset: () => void;
};
}
declare module '__egret_types_egret2d__/packages/engine/dist/semantics.d.ts' {
/** Optional semantic tree of a drawn UI: no page, listener or renderer is loaded by this entry. */
export { createUiSemantics, semanticBoundsOf } from '__egret_types_egret2d__/packages/engine/dist/semantics/semanticTree.d.ts';
export { createUiListSemantics, semanticBoxOf } from '__egret_types_egret2d__/packages/engine/dist/semantics/semanticList.d.ts';
export type { SemanticListRow, SemanticListSource, UiListSemantics, UiListSemanticsOptions } from '__egret_types_egret2d__/packages/engine/dist/semantics/semanticList.d.ts';
export type { SemanticAction, SemanticBounds, SemanticChecked, SemanticDescription, SemanticExtent, SemanticNode, SemanticNodeOptions, SemanticOrientation, SemanticPosition, SemanticRange, SemanticRole, SemanticSnapshot, SemanticSnapshotNode, SemanticSort, SemanticsState, UiSemantics, UiSemanticsOptions } from '__egret_types_egret2d__/packages/engine/dist/semantics/semanticTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/semantics/semanticTree.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { SemanticBounds, UiSemantics, UiSemanticsOptions } from '__egret_types_egret2d__/packages/engine/dist/semantics/semanticTypes.d.ts';
/**
 * The rectangle on the stage that encloses a display object and what it holds, for the bounds of
 * a node. It is measured when it is called, so call it from `describe`.
 */
export function semanticBoundsOf(target: DisplayObject): SemanticBounds;
/** A semantic tree for the controls an application draws. It reads them; it holds no state of theirs. */
export function createUiSemantics(options?: UiSemanticsOptions): UiSemantics;
}
declare module '__egret_types_egret2d__/packages/engine/dist/semantics/semanticTypes.d.ts' {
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
declare module '__egret_types_egret2d__/packages/engine/dist/semantics/semanticList.d.ts' {
import type { SemanticBounds, UiSemantics } from '__egret_types_egret2d__/packages/engine/dist/semantics/semanticTypes.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/ui/viewSession.d.ts' {
export { createPlayViewSession } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewSession.d.ts';
export type { GameViewSession, GameViewSessionHooks, GameViewDialogsLifecycle, PlayView, PlayViewBinding, PlayViewEditOptions, PlayViewOptions } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewSession.d.ts';
export type { GameViewHost, GameViewEditor, GameViewTextInputRequest, GameViewText, GameViewTextOptions, GameViewImageOptions, GameViewKeySample } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewHost.d.ts';
export { pointerTapActivation, semanticTapActivation, directViewActivation, viewTapActivation } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewActivation.d.ts';
export type { PlayActivationSource, PlayTapActivation, PlayViewActivation } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewActivation.d.ts';
export { rectanglePolygon, polygonBounds, intersectClipPolygons, clippedDisplayRect } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewGeometry.d.ts';
export type { ClipPoint } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewGeometry.d.ts';
export { createPlayViewScrolls } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewScroll.d.ts';
export type { PlayViewScroll, PlayScrollViewport } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewScroll.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/gameViewSession.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Sprite } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { ParagraphCache } from '__egret_types_egret2d__/packages/engine/dist/paragraph.d.ts';
import type { UiSemantics } from '__egret_types_egret2d__/packages/engine/dist/semantics.d.ts';
import type { GameViewHost as PlayGame, GameViewKeySample, GameViewEditor, GameViewTextInputRequest } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewHost.d.ts';
import type { PlayViewActivation } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewActivation.d.ts';
import type { ViewDescription, ViewPart, ViewRect, ViewVariant } from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
import type { PlayViewScroll } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewScroll.d.ts';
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
type ParagraphModule = Pick<typeof import('__egret_types_egret2d__/packages/engine/dist/paragraph.d.ts'), 'createParagraph'>;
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
declare module '__egret_types_egret2d__/packages/engine/dist/ui/gameViewHost.d.ts' {
import type { DisplayObject, Graphics, Sprite } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/input.d.ts';
import type { ViewRect } from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
import type { PlayTapActivation } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewActivation.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/input.d.ts' {
/** Optional input: no browser listeners or renderer are loaded by this entry. */
export { createPointerInput } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInput.d.ts';
export type { PointerInput, PointerInputOptions, PointerInputEvents, PointerNotification, PointerCancelReason, PointerContact, PointerEventKind, PointerSample, PointerSession, PointerType, PointerUpdate, PointerRouterState } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
export { createKeyboardInput } from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInput.d.ts';
export type * from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/gameViewActivation.d.ts' {
import type { DisplayObject, Event } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/ui/gameViewScroll.d.ts' {
import type { Sprite } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { GameViewHost as PlayGame } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewHost.d.ts';
import type { ViewRect } from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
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
/**
 * Owns one touch stream for the viewports in a game. Nested viewports claim the nearest eligible ancestor. A released
 * pan glides on the game's Engine clock as a scroll control's does, with its default momentum.
 */
export function createPlayViewScrolls(game: PlayGame): {
    create: (viewport: Sprite, offset: number, enabled: () => boolean) => PlayScrollViewport;
    wheel(x: number, y: number, delta: number, mode: number): boolean;
};
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/gameViewGeometry.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { ViewRect as ScreenRect } from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playDialogs.d.ts' {
import type { PlayGame } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import type { PlayView, PlayViewOptions } from '__egret_types_egret2d__/packages/engine/dist/web/play/playView.d.ts';
import type { ViewDescription, ViewSkin } from '__egret_types_egret2d__/packages/engine/dist/web/view.d.ts';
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
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/viewParts.d.ts' {
import type * as Shared from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
export type { Badges, CompactOptions, Request } from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
export const createBadges: typeof Shared.createBadges;
export const createRequest: typeof Shared.createRequest;
export const formatCompact: typeof Shared.formatCompact;
export const keyCap: typeof Shared.keyCap;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/gestures.d.ts' {
import { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import { gameDragRuntime } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/web/pointer.d.ts';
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
export type { DropTarget, DragSource, DragAndDropOptions, DragAndDrop } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
export const createDragAndDrop: typeof gameDragRuntime.createDragAndDrop;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playActivation.d.ts' {
import type * as Shared from '__egret_types_egret2d__/packages/engine/dist/ui/viewSession.d.ts';
export type { PlayActivationSource, PlayTapActivation, PlayViewActivation } from '__egret_types_egret2d__/packages/engine/dist/ui/viewSession.d.ts';
export const pointerTapActivation: typeof Shared.pointerTapActivation;
export const semanticTapActivation: typeof Shared.semanticTapActivation;
export const directViewActivation: typeof Shared.directViewActivation;
export const viewTapActivation: typeof Shared.viewTapActivation;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/play/playTouchPad.d.ts' {
import type { PlayGame } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import type { PointerCancelReason } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserPointerInput.d.ts';
type TouchSource = NonNullable<PlayGame['browser']['pointer']>;
export type PlayTouchRole = 'stick' | 'field' | {
    readonly button: string;
};
interface PadSettings {
    /** Travel from neutral to full speed, in stage units. Defaults to 48. */
    readonly radius?: number;
    /** Travel before the axis starts responding, in stage units. Defaults to 8. */
    readonly deadZone?: number;
    /** A second stick finger takes over after dragging this far. Off unless a positive distance is given. */
    readonly handoff?: number;
    /** Allow a field finger to pinch with an idle stick or another field finger. Off by default. */
    readonly pinch?: boolean;
}
export interface PlayTouchPadOptions extends PadSettings {
    /** Called once at touch down. Return undefined for unrelated controls, menus and excluded zones. */
    readonly pick: (x: number, y: number) => PlayTouchRole | undefined;
}
export interface PlayTouchFrame {
    /** Direction of length at most one. Positive y points down. */
    readonly x: number;
    readonly y: number;
    /** Stick centre in stage coordinates, when a finger owns it. */
    readonly origin?: {
        readonly x: number;
        readonly y: number;
    };
    /** Multiply the camera zoom by this factor once. A value of one means no change. */
    readonly scale: number;
    /** Button names down now, and new presses since the previous read. */
    readonly held: readonly string[];
    readonly pressed: readonly string[];
}
type TouchStep = {
    readonly kind: 'begin' | 'move' | 'end' | 'cancel';
    /** The logical session, independent of the device's signed, reusable pointer ID. */
    readonly id: number;
    readonly pointerId: number;
    readonly time: number;
    readonly x: number;
    readonly y: number;
    readonly role?: PlayTouchRole;
    readonly reason?: PointerCancelReason;
};
export type PlayTouchStep = TouchStep | {
    readonly kind: 'loading';
    readonly value: boolean;
} | {
    readonly kind: 'reset' | 'read';
};
export interface PlayTouchTrace {
    readonly version: 1;
    readonly settings: PadSettings;
    readonly steps: readonly PlayTouchStep[];
    /** The prefix fits the requested bound. No gap is silently spliced into the trace. */
    readonly truncated: boolean;
}
export interface PlayTouchPad {
    /** Sample once per simulation step. Consumes the button edges and zoom delta. */
    read(): PlayTouchFrame;
    /** Retain a live stick during an automatic asset wait. No skill or camera input crosses this boundary. */
    setLoading(value: boolean): void;
    /** For pause, modal transitions and scene changes. Only a fresh down can take control afterward. */
    reset(): void;
    /** Start from idle and return a stop function. Stores at most 4096 steps by default, up to 65536. */
    record(limit?: number): () => PlayTouchTrace;
    dispose(): void;
}
/** Observe public pointer notifications. Register the result with the owning scope or call dispose. */
export function createPlayTouchPad(input: TouchSource, options: PlayTouchPadOptions): PlayTouchPad;
/** Reproduce reads, including the timing of button and zoom consumption, without dispatching native events. */
export function replayPlayTouchTrace(trace: PlayTouchTrace): readonly PlayTouchFrame[];
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/animation/index.d.ts' {
/** Optional owned sequence controls share the Engine clock without loading into the default entry. */
export { createSequenceController } from '__egret_types_egret2d__/packages/engine/dist/animation/sequenceController.d.ts';
export type { SequenceMarker, SequenceControllerOptions, SequenceControllerState, SequenceEventSource, SequenceControllerEvent, SequenceSeekRequest, SequenceControllerStatus, SequenceController, SequenceCullView } from '__egret_types_egret2d__/packages/engine/dist/animation/types.d.ts';
export { createSequenceCullView } from '__egret_types_egret2d__/packages/engine/dist/animation/sequenceCull.d.ts';
export { createSequenceResetSlot } from '__egret_types_egret2d__/packages/engine/dist/animation/sequenceResetSlot.d.ts';
export type { SequenceResetInitial, SequenceResetActive, SequenceResetRequest, SequenceResetState, SequenceResetTicket, SequenceResetSlot } from '__egret_types_egret2d__/packages/engine/dist/animation/sequenceResetTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/animation/sequenceController.d.ts' {
import type { Bitmap, Scope, SequenceClip } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { SequenceControllerEnginePort } from '__egret_types_egret2d__/packages/engine/dist/internal/sequenceControllerFactoryState.d.ts';
import type { SequenceController, SequenceControllerOptions } from '__egret_types_egret2d__/packages/engine/dist/animation/types.d.ts';
/** Optional assembly only: authenticate the exact Engine, original controller and Bitmap. */
export function requireResetController(value: unknown, port: SequenceControllerEnginePort, bitmap: Bitmap): () => object;
/** Optional assembly only: the replacement pause of this running controller would meet its queued commands. */
export function sequenceCommandsWaiting(value: unknown, port: SequenceControllerEnginePort, bitmap: Bitmap): boolean;
/** Reserve the replacement pause revision before synchronous event delivery can reenter the slot. */
export function pauseSequenceForReplacement(value: SequenceController, port: SequenceControllerEnginePort, bitmap: Bitmap, revision: object): void;
export function requireSequencePreserveSource(value: SequenceController, port: SequenceControllerEnginePort, bitmap: Bitmap): {
    clip: SequenceClip;
    totalPlays: number | 'infinite';
    markers: readonly {
        readonly id: string;
        readonly timeSeconds: number;
        readonly markerIndex: number;
    }[];
};
/** Stage an event-free successor at the paused source position. The slot has checked both timelines. */
export function stageSequencePreserve(port: SequenceControllerEnginePort, from: SequenceController, fromBitmap: Bitmap, to: SequenceController, toBitmap: Bitmap, running: boolean): () => void;
/** Opt-in sequence controls share Engine ownership but never create a second timer. */
export function createSequenceController(engine: Engine, scope: Scope, bitmap: Bitmap, clip: SequenceClip, options: SequenceControllerOptions): SequenceController;
}
declare module '__egret_types_egret2d__/packages/engine/dist/internal/sequenceControllerFactoryState.d.ts' {
import { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Diagnostic, ScopeValue } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { GameClock } from '__egret_types_egret2d__/packages/engine/dist/time/gameClockTypes.d.ts';
import type { SequenceTargetClaims } from '__egret_types_egret2d__/packages/engine/dist/sequence/sequenceTargetClaims.d.ts';
export interface SequenceScopePort {
    readonly scope: Scope;
    assertOpen(): void;
    use(value: ScopeValue): void;
    dispose(): void;
    add(listener: () => void): void;
    remove(listener: () => void): void;
}
export interface SequenceControllerEnginePort {
    assertOpen(): void;
    scope(value: unknown): SequenceScopePort;
    createScope(): SequenceScopePort;
    readonly clock: GameClock;
    isClockBusy(): boolean;
    readonly claims: SequenceTargetClaims;
    onClose(callback: () => void): () => void;
    report(diagnostic: Diagnostic): void;
    captureCleanup(cause: unknown): void;
}
interface SequenceControllerAssembly {
    assertOpen(): void;
    createScope(): Scope;
    readonly clock: GameClock;
    isClockBusy(): boolean;
    readonly claims: SequenceTargetClaims;
    report(diagnostic: Diagnostic): void;
    captureCleanup(cause: unknown): void;
}
export interface SequenceControllerEngineOwner {
    registerScope(scope: Scope): void;
    close(): void;
}
/** Capture authentic lifecycle and clock authority without loading optional animation logic. */
export function registerSequenceControllerEngine(engine: object, assembly: SequenceControllerAssembly): SequenceControllerEngineOwner;
/** Public factory arguments grant no authority: only the original Engine identity is admitted. */
export function requireSequenceControllerEngine(engine: unknown): SequenceControllerEnginePort;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/sequence/sequenceTargetClaims.d.ts' {
import type { Bitmap } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
/** Private Engine-owned claims shared by the original and optional playback profiles. */
export interface SequenceTargetClaims {
    readonly size: number;
    has(target: Bitmap): boolean;
    acquire(target: Bitmap, token: object): void;
    release(target: Bitmap, token: object): void;
}
export function createSequenceTargetClaims(): SequenceTargetClaims;
}
declare module '__egret_types_egret2d__/packages/engine/dist/animation/types.d.ts' {
import type { Rectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { SequenceSample } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
/** Immutable authored marker; its input index breaks equal-time ties. */
export interface SequenceMarker {
    readonly id: string;
    readonly timeSeconds: number;
}
/** How a sequence controller plays: how many times, how fast, which markers it reports and where. */
export interface SequenceControllerOptions {
    readonly profile: 'egret.sequence-control/1';
    readonly totalPlays?: number | 'infinite';
    readonly rate?: number;
    readonly markers?: readonly SequenceMarker[];
    readonly onEvent?: (event: SequenceControllerEvent) => undefined;
    /**
     * The part of the clip to play. `start` is a frame index, from the moment that frame begins, or the id of one of
     * `markers`; `end` is a frame index, taking in the whole of that frame, or a marker id. Each play runs from `start`
     * to `end`, plays loop inside the part, and only the markers inside it are told. Defaults to the whole clip.
     */
    readonly range?: {
        readonly start?: number | string;
        readonly end?: number | string;
    };
    /**
     * Culling, off unless given: a view from `createSequenceCullView`, which many controllers may share. While the
     * bitmap cannot be seen in it, a clock tick moves the controller's time on, tells its markers and its completion as
     * ever, and leaves the bitmap's frame as it was. The frame of the place it has reached is shown at the first tick
     * that finds the bitmap in view again, at completion, and by a command such as a seek or a pause.
     */
    readonly cull?: SequenceCullView;
}
const cullViewBrand: unique symbol;
/**
 * The view sequence controllers judge whether their bitmap can be seen against: a rectangle of the stage in stage
 * units and a margin that widens it on every side. The bitmap cannot be seen when it or a container above it has
 * `visible` false, when it is not on a Stage, or when its bounds, carried to the stage, miss the widened view.
 */
export interface SequenceCullView {
    readonly [cullViewBrand]: true;
    /** The rectangle, or undefined while the view culls nothing. */
    readonly view: Rectangle2D | undefined;
    readonly margin: number;
    /** Sets the rectangle and margin, as after a resize, or culls nothing with undefined; from each controller's next tick. */
    set(view?: Rectangle2D, margin?: number): void;
}
/** Whether a sequence controller is idle, running, paused, completed, stopped or faulted. */
export type SequenceControllerState = 'idle' | 'running' | 'paused' | 'completed' | 'stopped' | 'faulted';
/** What caused a controller event: starting, the clock, a seek or a control call. */
export type SequenceEventSource = 'start' | 'clock' | 'seek' | 'control';
/** An event a sequence controller reports: a marker it passed, or the end of its plays. */
export type SequenceControllerEvent = Readonly<{
    kind: 'marker';
    id: string;
    markerIndex: number;
    playIndex: number;
    timelineSeconds: number;
    positionSeconds: number;
    clockTickId: number;
    sequence: number;
    source: SequenceEventSource;
}> | Readonly<{
    kind: 'complete';
    totalPlays: number;
    timelineSeconds: number;
    clockTickId: number;
    sequence: number;
    source: SequenceEventSource;
}>;
/** Where to seek to, and whether the events passed over are reported. */
export interface SequenceSeekRequest {
    readonly timeSeconds: number;
    readonly replayEvents?: boolean;
}
/** Where a sequence controller is: its state, its time and position, and its last sample and issue. */
export interface SequenceControllerStatus {
    readonly state: SequenceControllerState;
    readonly isDisposed: boolean;
    readonly elapsedSeconds: number;
    readonly positionSeconds: number;
    readonly playIndex: number;
    readonly rate: number;
    readonly totalPlays: number | 'infinite';
    /** The sample the bitmap shows: while culled, the last one applied. */
    readonly lastSample: SequenceSample | undefined;
    readonly pendingCommands: number;
    readonly committedEventCount: number;
    readonly lastIssue: Readonly<{
        code: string;
        clockTickId: number;
    }> | undefined;
    /** Whether the last clock tick left the bitmap's frame as it was because the bitmap could not be seen. */
    readonly culled: boolean;
}
const controllerBrand: unique symbol;
/** Receiver-checked owned handle; time is driven only by its genuine Engine. */
export interface SequenceController {
    readonly [controllerBrand]: true;
    readonly profile: 'egret.sequence-control/1';
    start(): void;
    pause(): void;
    resume(): void;
    setRate(rate: number): void;
    seek(request: SequenceSeekRequest): void;
    stop(): void;
    dispose(): void;
    getStatus(): SequenceControllerStatus;
}
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/animation/sequenceCull.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Rectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { SequenceCullView } from '__egret_types_egret2d__/packages/engine/dist/animation/types.d.ts';
/** A view as admitted: a rectangle of the stage in stage units, and the margin that widens it on every side. */
export interface CullRectangle {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly margin: number;
}
/** What a cull view holds now; undefined while culling is off. */
export interface CullState {
    current: CullRectangle | undefined;
}
/**
 * Makes a view for culling sequence controllers: a rectangle of the stage in stage units, normally the area the host
 * draws, and a margin that widens it on every side. Undefined makes a view that culls nothing until it is set.
 */
export function createSequenceCullView(view?: Rectangle2D, margin?: number): SequenceCullView;
/** The state of a genuine view, for a controller's options; anything else is refused. */
export function requireCullView(value: unknown): CullState;
/**
 * Whether `target` cannot be seen: it or a container above it has `visible` false, it is not on a Stage, or its
 * bounds, carried to the stage through every transform above it, miss the view widened by its margin. A camera that
 * places a world container is taken into account without being named. A target that cannot be measured counts as seen,
 * so that its next update runs and reports what is wrong with it.
 */
export function outOfView(target: DisplayObject, view: CullRectangle): boolean;
}
declare module '__egret_types_egret2d__/packages/engine/dist/animation/sequenceResetSlot.d.ts' {
import { DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { SequenceResetInitial, SequenceResetSlot } from '__egret_types_egret2d__/packages/engine/dist/animation/sequenceResetTypes.d.ts';
/** One ordinary sole-child container; all candidates use existing content and clock ownership. */
export function createSequenceResetSlot(engine: Engine, scope: Scope, target: DisplayObjectContainer, initial: SequenceResetInitial): SequenceResetSlot;
}
declare module '__egret_types_egret2d__/packages/engine/dist/animation/sequenceResetTypes.d.ts' {
import type { Bitmap } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { SharedFrameOptions2D, SharedRenderFrame2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { ContentLoader } from '__egret_types_egret2d__/packages/engine/dist/content/contentTypes.d.ts';
import type { SequenceController, SequenceControllerOptions } from '__egret_types_egret2d__/packages/engine/dist/animation/types.d.ts';
/** The sequence a reset slot starts with: its version label, its bitmap and its controller. */
export interface SequenceResetInitial {
    /** Application label only, never resource or Host generation authority. */
    readonly version: string;
    readonly bitmap: Bitmap;
    readonly controller: SequenceController;
}
/** The sequence a reset slot shows now, and whether the slot owns it or borrows it. */
export interface SequenceResetActive extends SequenceResetInitial {
    readonly ownership: 'borrowed' | 'owned';
}
/** A request to replace a slot's sequence with another version, loaded from a content loader. */
export interface SequenceResetRequest {
    readonly policy: 'reset';
    readonly version: string;
    readonly loader: ContentLoader;
    readonly imageId: string;
    readonly sequenceId: string;
    readonly playback: SequenceControllerOptions;
}
/** Where a reset request is: loading, ready, prepared, committed, cancelled or failed. */
export type SequenceResetState = 'loading' | 'ready' | 'prepared' | 'committed' | 'cancelled' | 'failed';
/** One pending replacement: wait for it to be ready, then commit it or dispose of it. */
export interface SequenceResetTicket {
    /** CPU content readiness only, not Host upload or submission. */
    readonly ready: Promise<void>;
    readonly state: SequenceResetState;
    /** Pauses only the affected predecessor during the final bounded window. */
    capture(options: SharedFrameOptions2D): SharedRenderFrame2D;
    /** Publishes the prepared successor. RESET starts paused at zero. Preserve carries forward the captured controller state. */
    commit(): SequenceResetActive;
    dispose(): void;
}
/** Holds a bitmap's sequence and replaces it with a new version without a gap. */
export interface SequenceResetSlot {
    readonly isDisposed: boolean;
    getActive(): SequenceResetActive;
    request(request: SequenceResetRequest): SequenceResetTicket;
    /** Preserve a live controller across ContentLoader clips with identical frame boundaries. */
    requestPreserving(request: Omit<SequenceResetRequest, 'policy' | 'playback'>): SequenceResetTicket;
    /** Initial content is borrowed; only candidates and owned successors are disposed. */
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/content/contentTypes.d.ts' {
import type { AssetLease, AssetProvider, Scope, SequenceClip, SpriteSheet, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { ManifestBinding, ManifestGroupOptions } from '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceTypes.d.ts';
/** One resource a content loader binds: its id, its kind and its manifest binding. */
export interface ContentBinding {
    readonly id: string;
    readonly kind: 'image' | 'atlas' | 'sequence';
    readonly binding: ManifestBinding;
}
/** Host providers own byte integrity/UTF-8 decoding; the core validates artifact semantics. */
export interface ContentProviders {
    readonly textures: AssetProvider<Texture>;
    readonly metadata: AssetProvider<string>;
}
/** Makes the providers that load a content loader's resources, given what they bind. */
export type ContentProviderFactory = (bindings: readonly ContentBinding[]) => ContentProviders;
/** All returned values are borrowed until this group or its owning Scope retires. */
export interface ContentGroup {
    readonly ready: Promise<void>;
    readonly isDisposed: boolean;
    getImage(id: string): AssetLease<Texture>;
    getAtlas(id: string): SpriteSheet;
    /** Exact logical page names of an admitted multipage atlas; borrowed metadata. */
    getAtlasPages(id: string): readonly string[];
    /** The page borrows the same resource-group lifetime as legacy single sheets. */
    getAtlasPage(id: string, page: string): SpriteSheet;
    getSequence(id: string): SequenceClip;
    dispose(): void;
}
/** One manifest/source identity; multiple groups share the existing asset manager. */
export interface ContentLoader {
    readonly isDisposed: boolean;
    load(scope: Scope, roots: readonly string[], options?: ManifestGroupOptions): ContentGroup;
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/camera.d.ts' {
/** Optional 2D camera: a view of a world container that follows, zooms, shakes and moves layers at their own speed. */
export { createCamera2D } from '__egret_types_egret2d__/packages/engine/dist/camera/camera2d.d.ts';
export type { Camera2D, Camera2DOptions, CameraFollowOptions, CameraLayerOptions, CameraPoint, CameraRect, CameraShakeOptions, CameraSnapshot, CameraTarget } from '__egret_types_egret2d__/packages/engine/dist/camera/cameraTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/camera/camera2d.d.ts' {
import type { Camera2D, Camera2DOptions } from '__egret_types_egret2d__/packages/engine/dist/camera/cameraTypes.d.ts';
/**
 * A camera over a container that holds the world. It places that container, and the layers given it,
 * so that the world is seen from where the camera looks. It keeps no clock: `update` moves it.
 */
export function createCamera2D(options: Camera2DOptions): Camera2D;
}
declare module '__egret_types_egret2d__/packages/engine/dist/camera/cameraTypes.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
    /**
     * The upright rectangle of the world round everything shown, with the shake, the rotation and the rounding to
     * pixels: the rectangle to cull by. It is `view` while the view is neither turned, shaken nor rounded.
     */
    readonly visible: CameraRect;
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
declare module '__egret_types_egret2d__/packages/engine/dist/layout.d.ts' {
import type { LinearLayoutOptions, LinearLayoutPlan } from '__egret_types_egret2d__/packages/engine/dist/layout/layoutTypes.d.ts';
export type { LinearLayoutItem, LinearLayoutOptions, LinearLayoutPlacement, LinearLayoutPlan } from '__egret_types_egret2d__/packages/engine/dist/layout/layoutTypes.d.ts';
/** Capture ordered numeric inputs, then plan local rectangle origins without scene writes. */
export function planLinearLayout(options: LinearLayoutOptions): LinearLayoutPlan;
}
declare module '__egret_types_egret2d__/packages/engine/dist/layout/layoutTypes.d.ts' {
/** Caller-authored dimensions in the intended local coordinate system. */
export interface LinearLayoutItem {
    readonly width: number;
    readonly height: number;
}
/** Explicit membership and spacing; omitted optional values use planner defaults. */
export interface LinearLayoutOptions {
    readonly axis: 'horizontal' | 'vertical';
    readonly items: readonly LinearLayoutItem[];
    readonly gap?: number;
    readonly padding?: number;
    readonly crossAlign?: 'start' | 'center' | 'end';
}
/** A rectangle origin and captured dimensions, without a display-object reference. */
export interface LinearLayoutPlacement {
    readonly index: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** Immutable numeric result; applying it to a scene remains the caller's operation. */
export interface LinearLayoutPlan {
    readonly width: number;
    readonly height: number;
    readonly placements: readonly LinearLayoutPlacement[];
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/particles.d.ts' {
/** Optional 2D particles: emitters drawn as one mesh each, moved by the time a game gives them. */
export { createParticleEmitter } from '__egret_types_egret2d__/packages/engine/dist/particles/particleEmitter.d.ts';
export type { ParticleBurstSite, ParticleEmitter, ParticleEmitterOptions, ParticleRange, ParticleShape, ParticleSnapshot, ParticleView } from '__egret_types_egret2d__/packages/engine/dist/particles/particleTypes.d.ts';
/** A 2D trail: a ribbon that follows a moving point, drawn as one mesh over its texture or as plain shapes. */
export { createTrail2D } from '__egret_types_egret2d__/packages/engine/dist/particles/trail2D.d.ts';
export type { Trail2D, Trail2DOptions, Trail2DPoint, Trail2DSnapshot } from '__egret_types_egret2d__/packages/engine/dist/particles/trail2DTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/particles/particleEmitter.d.ts' {
import type { ParticleEmitter, ParticleEmitterOptions } from '__egret_types_egret2d__/packages/engine/dist/particles/particleTypes.d.ts';
/** A stream of particles over one texture, drawn as one mesh that is built again each update. */
export function createParticleEmitter(options: ParticleEmitterOptions): ParticleEmitter;
}
declare module '__egret_types_egret2d__/packages/engine/dist/particles/particleTypes.d.ts' {
import type { AssetLease, DisplayObjectContainer, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
    /**
     * Particles born each second while the emitter runs. Defaults to 50. Each is born at its own moment inside the step of
     * an update and is aged and moved for the rest of it, so a long step leaves no clump of particles of the same age.
     */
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
    /**
     * Units a second, every second, out along the way from a particle's centre to the particle; a negative value pulls it
     * in. The centre of a particle is where the emitter was when it was born, and stays there when the emitter moves. At
     * its centre a particle's way out is the way it moves; at rest there it has none. Defaults to none.
     */
    readonly radialAcceleration?: ParticleRange;
    /**
     * Units a second, every second, across the way out, toward a greater angle when positive: from right toward down,
     * which with y down is clockwise on the screen, the way `angle` and `spin` count. Defaults to none.
     */
    readonly tangentialAcceleration?: ParticleRange;
    /**
     * Turns each particle about its centre, and its velocity with it, by `strength` degrees a second, toward a greater
     * angle when positive. With a `radius` it turns by less the farther it is from its centre, in proportion, and not at
     * all at the radius and beyond. Defaults to none.
     */
    readonly vortex?: {
        readonly strength: ParticleRange;
        readonly radius?: number;
    };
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
    /**
     * Whether each particle is born turned to the way it sets off: the direction of its first velocity, with `rotation`
     * added as an offset, so that a texture drawn pointing right points along the path. A particle with a negative speed
     * faces back along `angle`. `spin` still turns it from there. Defaults to false.
     */
    readonly alignToDirection?: boolean;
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
    /**
     * The place particles are born around. An update lays what it emits along the straight way from where the emitter
     * was at the previous update to where it is now; the first update after it is made, started or cleared has no way
     * yet and lays them around where it is.
     */
    x: number;
    y: number;
    readonly running: boolean;
    readonly alive: number;
    /** Emits again from the next update; a stopped emitter that starts sets out from where it is then. */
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
    /** Takes every particle away at once, and forgets where the emitter was at the last update. */
    clear(): void;
    /**
     * Ages and moves every particle by this many seconds, lets those at the end of their life go, emits what falls due
     * while it runs, and builds the mesh again.
     */
    update(seconds: number): void;
    /** Each particle alive, in the order they are drawn. For checks and tools. */
    particles(): readonly ParticleView[];
    snapshot(): ParticleSnapshot;
    /** Takes the mesh off the display and lets go of it. A scope can own an emitter through this. */
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/particles/trail2D.d.ts' {
import type { Trail2D, Trail2DOptions } from '__egret_types_egret2d__/packages/engine/dist/particles/trail2DTypes.d.ts';
/** A ribbon that follows a moving point, its width, alpha and tint running from its head to its tail. */
export function createTrail2D(options?: Trail2DOptions): Trail2D;
}
declare module '__egret_types_egret2d__/packages/engine/dist/particles/trail2DTypes.d.ts' {
import type { AssetLease, DisplayObject, DisplayObjectContainer, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
/** A trail to make: what it looks like from its head to its tail, how long a point of it lives, and what it follows. */
export interface Trail2DOptions {
    /**
     * An image laid along the ribbon, stretched once over it: its width runs from the head to the tail, and its height
     * across the ribbon. Leave it out for a plain ribbon in the colours given. The trail borrows the lease and never
     * releases it: release it after the trail is disposed.
     */
    readonly texture?: AssetLease<Texture>;
    /** Seconds a point of the ribbon lives. Defaults to 0.5. */
    readonly lifetime?: number;
    /** The width of the ribbon where a point was just laid, and where a point is about to die. Default to 16 and 0. */
    readonly startWidth?: number;
    readonly endWidth?: number;
    /** Its alpha there. Default to 1 and 0. */
    readonly startAlpha?: number;
    readonly endAlpha?: number;
    /** Its tint there, as 0xRRGGBB. Default to white. */
    readonly startColor?: number;
    readonly endColor?: number;
    /** How far the head moves from the last point before another is laid. Defaults to 4. */
    readonly minDistance?: number;
    /** The most points kept, 2 to 4096; laying another lets the oldest go. Defaults to 256. */
    readonly maxPoints?: number;
    /**
     * A display object whose place the head follows at each update: its origin, in the coordinates of the trail's
     * display. Leave it out and move the head with `moveTo`. A target that is disposed is no longer followed.
     */
    readonly target?: DisplayObject;
    /** Whether it starts laying points. Defaults to true. */
    readonly emitting?: boolean;
    /** How the ribbon is combined with what is under it, as `DisplayObject.blendMode`: `add` for glows. Defaults to `normal`. */
    readonly blendMode?: 'normal' | 'add' | 'multiply' | 'screen' | 'erase';
}
/** One point of the ribbon: where it is, and how far through its life, 0 when laid and 1 when it dies. */
export interface Trail2DPoint {
    readonly x: number;
    readonly y: number;
    readonly age: number;
}
/** A trail as it is now: how many points it keeps and has laid, whether it lays more, and its time. */
export interface Trail2DSnapshot {
    readonly points: number;
    readonly laid: number;
    readonly emitting: boolean;
    readonly time: number;
}
/**
 * A ribbon that follows a moving point, drawn as one mesh over its texture or as plain shapes. Put `display` in the
 * world; the points stay where they were laid. It keeps no clock: `update` ages the points and draws the ribbon.
 */
export interface Trail2D {
    readonly state: 'active' | 'closed';
    readonly display: DisplayObjectContainer;
    /** Where the head is, inside `display`. */
    readonly x: number;
    readonly y: number;
    readonly emitting: boolean;
    /** Moves the head. While it lays points, a point is laid here once it is `minDistance` from the last one. */
    moveTo(x: number, y: number): void;
    start(): void;
    /** Lays no more points; those laid live out their lives. */
    stop(): void;
    /** Takes every point away at once. */
    clear(): void;
    /** Ages every point by this many seconds, lets those at the end of their life go, follows the target, and draws. */
    update(seconds: number): void;
    /** Each point kept, from the newest to the oldest. For checks and tools. */
    points(): readonly Trail2DPoint[];
    snapshot(): Trail2DSnapshot;
    /** Takes the ribbon off the display and lets go of it. The texture lease stays the caller's. */
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/physics2d.d.ts' {
/** Optional 2D collision and simple physics: bodies without turning, distance and rope joints, queries, and character movement. */
export { createPhysicsWorld } from '__egret_types_egret2d__/packages/engine/dist/physics2d/physics2dWorld.d.ts';
export type { PhysicsBody, PhysicsBodyKind, PhysicsBodyOptions, PhysicsContact, PhysicsJoint, PhysicsJointOptions, PhysicsMoveResult, PhysicsRayHit, PhysicsShape, PhysicsSnapshot, PhysicsTileColliders, PhysicsVector, PhysicsWorld, PhysicsWorldOptions } from '__egret_types_egret2d__/packages/engine/dist/physics2d/physics2dTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/physics2d/physics2dWorld.d.ts' {
import type { PhysicsWorld, PhysicsWorldOptions } from '__egret_types_egret2d__/packages/engine/dist/physics2d/physics2dTypes.d.ts';
/** A world of bodies that move, meet and push each other apart, in fixed steps, without turning. */
export function createPhysicsWorld(options?: PhysicsWorldOptions): PhysicsWorld;
}
declare module '__egret_types_egret2d__/packages/engine/dist/physics2d/physics2dTypes.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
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
    /**
     * A display object placed where the body is, and turned as it is, after each step: its `x`, `y` and `rotation` are
     * set to the body's, so the world's units are those of its parent. Disposing it removes the body at the next step. In a
     * world that interpolates, it is placed between the body's place at the start of the last step and its place now.
     */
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
    /**
     * Where the body is, as the last step left it. Setting `x`, `y` or `angle` places it there at once: in a world that
     * interpolates, its display is shown there without being blended from where it was, as a teleport needs.
     */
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
/** Two bodies that began or ended touching, with the normal between them and the points where they touch. */
export interface PhysicsContact {
    readonly type: 'begin' | 'end';
    readonly a: PhysicsBody;
    readonly b: PhysicsBody;
    /** From a to b, at the moment the contact began or was last seen. */
    readonly normal: PhysicsVector;
    /** One of the two is a sensor: nothing was pushed. */
    readonly sensor: boolean;
    /** How many points they touch at: 1, or 2 where an edge of one lies along an edge of the other. */
    readonly pointCount: number;
    /**
     * Where they touch, in world units, at the same moment as the normal: each point is halfway through the overlap
     * along the normal. A box resting on the ground touches at its two bottom corners; a ball, at one point.
     */
    readonly points: readonly PhysicsVector[];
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
    /**
     * Shows each display between the place its body had at the start of the last step and the place it has now, by the
     * share of a step that is left over, instead of at the last step: bodies stepped at a fixed rate then move smoothly at
     * any refresh rate, one step behind. Bodies themselves, contacts and queries keep the places the steps gave them.
     * Defaults to false.
     */
    readonly interpolate?: boolean;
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
    /** Seconds let go, since the world was made, because an update could not take them in `maxSteps` steps. */
    readonly dropped: number;
    /** The whole fixed steps those seconds held: the steps the world would have taken without `maxSteps`. */
    readonly droppedSteps: number;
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
    /**
     * Takes the time given in fixed steps, and leaves the rest for the next update. Returns the steps taken. Bodies whose
     * display was disposed are removed before each fixed step and before the displays are placed. A contact listener that
     * throws stops nothing: every step is taken and every display placed, and then the failures are thrown. Time beyond
     * `maxSteps` steps is let go and counted in the snapshot's `dropped` and `droppedSteps`.
     */
    step(seconds: number): number;
    /** Joins two bodies, or a body and a point. A joint goes with either of its bodies when that is removed. */
    addJoint(options: PhysicsJointOptions): PhysicsJoint;
    removeJoint(joint: PhysicsJoint): void;
    readonly joints: readonly PhysicsJoint[];
    /**
     * Told each contact that begins and ends, after the step it happened in, once that step is done. A listener may change
     * the world: add and remove bodies and joints, push bodies, change their kind. What it changes takes effect from the
     * next step, and a body it removes tells the end of its contacts at once. It may not call `step`. A contact that
     * ends while its begin is being told, as when a listener removes its body or disposes the world, is not told as
     * beginning to the listeners after, and its end is told only to those told it began; a listener added while a
     * contact goes on is told its end.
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
    /**
     * The bodies `queryPoint` finds, in its order, each with its shape, the point, and the shortest way out of the shape
     * for that point: a unit `normal` and how far, `depth`.
     */
    queryPointHits(x: number, y: number, mask?: number): readonly {
        readonly body: PhysicsBody;
        readonly shape: PhysicsShape;
        readonly point: PhysicsVector;
        readonly normal: PhysicsVector;
        readonly depth: number;
    }[];
    /**
     * The bodies `queryRect` finds, in its order, each with its shape, the point where the rectangle touches it, halfway
     * through their overlap, and the shortest way out of the shape for the rectangle: a unit `normal` and how far, `depth`.
     */
    queryRectHits(rect: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    }, mask?: number): readonly {
        readonly body: PhysicsBody;
        readonly shape: PhysicsShape;
        readonly point: PhysicsVector;
        readonly normal: PhysicsVector;
        readonly depth: number;
    }[];
    /** The first body a segment meets, sensors left out. */
    raycast(from: PhysicsVector, to: PhysicsVector, mask?: number): PhysicsRayHit | undefined;
    /** Moves a body by a distance at once, sliding along what is solid instead of passing into it. For characters. */
    moveAndSlide(body: PhysicsBody, dx: number, dy: number): PhysicsMoveResult;
    snapshot(): PhysicsSnapshot;
    /**
     * Removes every body and joint, and tells the end of every contact in progress, in the order of the ids of its two
     * bodies; then nothing more is told. Disposed by a contact listener, the world tells no begin after it, and tells
     * these ends once the telling it was called from is done. A scope can own a world through this.
     */
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/resources.d.ts' {
/** Optional metadata assembly; importing it creates no provider or CPU value. */
export { createManifestAssetBinding } from '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceState.d.ts';
export { createContentLoader } from '__egret_types_egret2d__/packages/engine/dist/content/contentLoader.d.ts';
export type { ContentBinding, ContentProviders, ContentProviderFactory, ContentGroup, ContentLoader } from '__egret_types_egret2d__/packages/engine/dist/content/contentTypes.d.ts';
export type { ManifestBinding, ManifestAssetBinding, ManifestAssetGroup, ManifestGroupOptions } from '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceTypes.d.ts';
export { createFontContentLoader } from '__egret_types_egret2d__/packages/engine/dist/content/fontContentLoader.d.ts';
export type { FontContentBinding, FontContentAsset, FontContentGroup, FontContentLoader, FontContentProviderFactory } from '__egret_types_egret2d__/packages/engine/dist/content/fontContentTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceState.d.ts' {
import type { AdmittedResourceManifest, ResourceManifestEntry } from '__egret_types_egret2d__/packages/contracts/dist/resources/index.d.ts';
import type { AssetRef, AssetType } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { ManifestAssetBinding } from '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceTypes.d.ts';
/** Private immutable metadata, shared only through the exact assembly alias. */
export interface ManifestBindingState {
    readonly manifest: AdmittedResourceManifest;
    readonly entry: ResourceManifestEntry;
    readonly ref: AssetRef<unknown>;
}
/** Authentication never reads a structural lookalike or proxy property. */
export function requireManifestBinding(value: unknown): ManifestBindingState;
/** A matching ref ID alone cannot turn caller metadata into a verified source. */
export function requireManifestAssetRef(value: unknown): ManifestBindingState;
/** Binds one asset of an admitted manifest to an asset type, for its group to load. */
export function createManifestAssetBinding<T>(manifest: AdmittedResourceManifest, assetId: string, type: AssetType<T>): ManifestAssetBinding<T>;
export type { ManifestBinding } from '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/content/contentLoader.d.ts' {
import type { AdmittedResourceManifest } from '__egret_types_egret2d__/packages/contracts/dist/resources/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { ContentLoader, ContentProviderFactory } from '__egret_types_egret2d__/packages/engine/dist/content/contentTypes.d.ts';
/** One manifest/source catalog, independent of global IDs and of other loaders. */
export function createContentLoader(engine: Engine, manifest: AdmittedResourceManifest, factory: ContentProviderFactory): ContentLoader;
}
declare module '__egret_types_egret2d__/packages/engine/dist/content/fontContentLoader.d.ts' {
import type { AdmittedResourceManifest } from '__egret_types_egret2d__/packages/contracts/dist/resources/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { FontContentLoader, FontContentProviderFactory } from '__egret_types_egret2d__/packages/engine/dist/content/fontContentTypes.d.ts';
/** One typed font catalog over the existing manager and genuine dependency groups. */
export function createFontContentLoader(engine: Engine, manifest: AdmittedResourceManifest, factory: FontContentProviderFactory): FontContentLoader;
}
declare module '__egret_types_egret2d__/packages/engine/dist/content/fontContentTypes.d.ts' {
import type { AssetProvider, Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { ManifestAssetBinding, ManifestGroupOptions } from '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceTypes.d.ts';
/** One font a font content loader binds: its id, family and manifest binding. */
export interface FontContentBinding {
    readonly id: string;
    readonly family: string;
    readonly binding: ManifestAssetBinding<Uint8Array>;
}
/** Makes the provider that loads the bytes of a font content loader's fonts. */
export type FontContentProviderFactory = (bindings: readonly FontContentBinding[]) => AssetProvider<Uint8Array>;
/** A loaded font: its id, family and identity, its size and format, and a copy of its bytes. */
export interface FontContentAsset {
    readonly id: string;
    readonly family: string;
    readonly identity: string;
    readonly byteLength: number;
    readonly format: 'truetype' | 'opentype';
    /** Returns a fresh owned copy only while the genuine source group is ready. */
    copyBytes(): Uint8Array;
}
/** Fonts loaded together: wait for them, read them, and dispose of them together. */
export interface FontContentGroup {
    readonly ready: Promise<void>;
    readonly closed: Promise<void>;
    readonly isDisposed: boolean;
    getFonts(): readonly FontContentAsset[];
    dispose(): void;
}
/** Loads groups of fonts from a manifest. */
export interface FontContentLoader {
    readonly isDisposed: boolean;
    load(scope: Scope, roots: readonly string[], options?: ManifestGroupOptions): FontContentGroup;
    getStatus(): Readonly<{
        groups: number;
        sourceBytes: number;
    }>;
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/tilemap.d.ts' {
/** Optional tile maps: Tiled maps read into plain data, and drawn in chunks of meshes. */
export { importTiledMap, TILE_FLIP_MASK } from '__egret_types_egret2d__/packages/engine/dist/tilemap/tiledImport.d.ts';
export { createTileMap } from '__egret_types_egret2d__/packages/engine/dist/tilemap/tileMapDraw.d.ts';
export type { ObjectLayerData, TileAnimationFrame, TiledImportOptions, TileInfo, TileLayerData, TileMap, TileMapChunk, TileMapData, TileMapLayer, TileMapLayerData, TileMapObject, TileMapOptions, TileMapProperties, TileMapPropertyValue, TileSetData } from '__egret_types_egret2d__/packages/engine/dist/tilemap/tilemapTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/tilemap/tiledImport.d.ts' {
import type { TiledImportOptions, TileMapData } from '__egret_types_egret2d__/packages/engine/dist/tilemap/tilemapTypes.d.ts';
/** The top three bits of a global id say how the tile is turned; the rest is the id. */
export const TILE_FLIP_MASK = 3758096384;
/**
 * Reads a map saved by Tiled as JSON (`.tmj`, or `.json`), orthogonal, with tile layers as arrays or as
 * base64 without compression, finite or infinite, object layers and groups. What it cannot read it refuses.
 */
export function importTiledMap(json: unknown, options?: TiledImportOptions): TileMapData;
}
declare module '__egret_types_egret2d__/packages/engine/dist/tilemap/tilemapTypes.d.ts' {
import type { AssetLease, DisplayObject, DisplayObjectContainer, Mesh2D, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { TexturedGeometry2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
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
    /**
     * Shows only the chunks that meet a rectangle of the map. Returns how many chunks show. With `space`, the
     * rectangle is in the units of that display object, the map's display or one that holds it, such as the world a
     * camera moves: `tiles.cull(camera.snapshot().visible, { space: world })`. It is then taken into each layer's own
     * units through the place, scale and turn the map and its layers are drawn with.
     */
    cull(view: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    }, options?: {
        readonly space?: DisplayObject;
    }): number;
    /** Takes the meshes off the display and lets go of them. A scope can own a tile map through this. */
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/tilemap/tileMapDraw.d.ts' {
import type { TileMap, TileMapOptions } from '__egret_types_egret2d__/packages/engine/dist/tilemap/tilemapTypes.d.ts';
/**
 * A map drawn from its tilesets. Each tile layer is a container of chunks, and each chunk one mesh
 * for each tileset it draws from, so that a large map is a few hundred meshes, not a node per tile.
 */
export function createTileMap(options: TileMapOptions): TileMap;
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/index.d.ts' {
export { createUiRoot } from '__egret_types_egret2d__/packages/engine/dist/ui/uiRoot.d.ts';
export { registerScreenOccluder } from '__egret_types_egret2d__/packages/engine/dist/internal/uiControlReportState.d.ts';
export type { ScreenOccluderRect, ScreenOccluderOptions, ScreenOccluder } from '__egret_types_egret2d__/packages/engine/dist/internal/uiControlReportState.d.ts';
export type { LayoutNode, UiInvalidationKind, UiLimits, VirtualRecord, VirtualDataSource, RowBindContext, UiLeafPrepareContext, UiLeafContent, RowBinding, RowUnbindInfo, RowRetention, UiRowPointerNotification, UiRootOptions, UiKeyboardOptions, UiPreparation, UiCommitResult, UiRowSnapshot, UiCounters, VirtualListSnapshot, UiSnapshot, VirtualListHandle, VirtualListRevealOptions, UiRoot } from '__egret_types_egret2d__/packages/engine/dist/ui/types.d.ts';
export { createUiTheme, selectUiSkin } from '__egret_types_egret2d__/packages/engine/dist/ui/theme.d.ts';
export type { UiTheme, UiThemeDescriptor, UiThemeTypography, UiThemeSkin, UiThemeNode, UiSkinState, UiSkinStateName } from '__egret_types_egret2d__/packages/engine/dist/ui/theme.d.ts';
export { createMovementControl, createActionControl } from '__egret_types_egret2d__/packages/engine/dist/ui/controls.d.ts';
export type { MovementValue, MovementControl, MovementControlOptions, ActionControl, ActionControlOptions } from '__egret_types_egret2d__/packages/engine/dist/ui/controls.d.ts';
export { createHoverControl, createToggleControl, createSelectionGroup } from '__egret_types_egret2d__/packages/engine/dist/ui/stateControls.d.ts';
export type { HoverControl, HoverControlOptions, ToggleControl, ToggleControlOptions, SelectionItem, SelectionGroup, SelectionGroupOptions } from '__egret_types_egret2d__/packages/engine/dist/ui/stateControls.d.ts';
export { createScrollControl } from '__egret_types_egret2d__/packages/engine/dist/ui/scrollControl.d.ts';
export type { ScrollAxis, ScrollControl, ScrollControlOptions, ScrollMomentumOptions, ScrollPanOptions, ScrollThumb, ScrollThumbOptions, ScrollWheelOptions } from '__egret_types_egret2d__/packages/engine/dist/ui/scrollControl.d.ts';
export { createTextFieldControl } from '__egret_types_egret2d__/packages/engine/dist/ui/textFieldControl.d.ts';
export type { TextFieldChange, TextFieldControl, TextFieldControlOptions, TextFieldEditor, TextFieldRectangle, TextFieldSession } from '__egret_types_egret2d__/packages/engine/dist/ui/textFieldControl.d.ts';
export { createRangeControl } from '__egret_types_egret2d__/packages/engine/dist/ui/rangeControl.d.ts';
export type { RangeAxis, RangeControl, RangeControlOptions } from '__egret_types_egret2d__/packages/engine/dist/ui/rangeControl.d.ts';
export { createControlKeys } from '__egret_types_egret2d__/packages/engine/dist/ui/controlKeys.d.ts';
export type { ActionKeysOptions, ControlKeys, ControlKeysOptions, ControlKeysSource, MovementKeysOptions, RangeKeysOptions, ScrollKeysOptions, SelectionKeysOptions, TextFieldKeysOptions, ToggleKeysOptions } from '__egret_types_egret2d__/packages/engine/dist/ui/controlKeys.d.ts';
export { createUiLayerManager } from '__egret_types_egret2d__/packages/engine/dist/ui/layers.d.ts';
export type { UiLayerTarget, UiLayerAnchor, UiLayerManagerOptions, UiLayerOptions, UiLayerRegistration, UiLayerCommitResult, UiLayerSnapshot, UiLayerManager } from '__egret_types_egret2d__/packages/engine/dist/ui/layerTypes.d.ts';
export { createUiScreenStack } from '__egret_types_egret2d__/packages/engine/dist/ui/screenStack.d.ts';
export type { UiScreenContext, UiScreenDefinition, UiScreenHandle, UiScreenLayer, UiScreenStack, UiScreenStackOptions, UiScreenStackSnapshot } from '__egret_types_egret2d__/packages/engine/dist/ui/screenStack.d.ts';
export { gameViewRuntime } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewRuntime.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/uiRoot.d.ts' {
import type { UiRoot, UiRootOptions } from '__egret_types_egret2d__/packages/engine/dist/ui/types.d.ts';
/** One owned transaction domain over the genuine display and input authorities. */
export function createUiRoot(options: UiRootOptions): UiRoot;
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/types.d.ts' {
import type { UiTheme, UiThemeNode } from '__egret_types_egret2d__/packages/engine/dist/ui/theme.d.ts';
import type { CancellationSignal } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { DisplayObject, DisplayObjectContainer, Event, Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { UiLayoutNode, UiDirtyKind, UiLayoutBox } from '__egret_types_egret2d__/packages/runtime/dist/ui/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { KeyboardInput, KeyboardFocusOptions } from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
import type { PointerInput, PointerContact, PointerCancelReason } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
type LayoutDimensions = Omit<UiLayoutNode, 'kind' | 'children' | 'source' | 'initialScrollOffset' | 'measure' | 'fill'> & {
    readonly theme?: UiThemeNode;
};
/** A node of a UI layout tree: a leaf, a stack of children, or a virtual list. */
export type LayoutNode = (LayoutDimensions & {
    readonly kind: 'leaf';
    readonly fill?: NonNullable<UiLayoutNode['fill']>;
} & ({
    readonly measure?: NonNullable<UiLayoutNode['measure']>;
    readonly content?: never;
} | {
    readonly measure?: never;
    readonly content: UiLeafContent;
})) | (LayoutDimensions & {
    readonly kind: 'row' | 'column';
    readonly children: readonly LayoutNode[];
}) | (LayoutDimensions & {
    readonly kind: 'virtualList';
    readonly source: VirtualDataSource<unknown>;
    readonly initialScrollOffset?: number;
});
/** What of a UI root has to be done again: its layout, its content, or both. */
export type UiInvalidationKind = UiDirtyKind;
/** How far past the viewport a list keeps rows, and how many rows it keeps resident and retained. */
export interface UiLimits {
    readonly overscan?: number;
    readonly residentCap?: number;
    readonly retainedCap?: number;
}
/** One record of a virtual list: its key, its content version, its estimated height and its value. */
export interface VirtualRecord<T> {
    readonly key: string;
    readonly contentVersion: number;
    readonly estimatedHeight: number;
    readonly value: T;
}
/** The records of a virtual list, and how a row is bound to a record and unbound from it. */
export interface VirtualDataSource<T> {
    readonly revision: number;
    readonly records: readonly VirtualRecord<T>[];
    bind(context: RowBindContext<T>): RowBinding | Promise<RowBinding>;
    unbind(info: RowUnbindInfo): void;
}
/** What binding a row is given: the record, its place, the theme and density, its scope, signal and target. */
export interface RowBindContext<T> {
    readonly theme: UiTheme | undefined;
    readonly key: string;
    readonly index: number;
    readonly value: T;
    readonly contentVersion: number;
    readonly bindingGeneration: number;
    readonly width: number;
    readonly density: number;
    readonly scope: Scope;
    readonly signal: CancellationSignal;
    /**
     * The display object of the row: what a press on the row and a pointer over it reach once the
     * row is committed, and the `target` of its pointer notifications. A control of the application
     * may listen on it. It belongs to the root: add nothing to it, and do not move or dispose it.
     */
    readonly target: DisplayObject;
}
/** Detached content is prepared at the leaf's available inner width. */
export interface UiLeafPrepareContext {
    readonly theme: UiTheme | undefined;
    readonly scope: Scope;
    readonly width: number;
    readonly density: number;
    readonly signal: CancellationSignal;
}
/** What a leaf shows, prepared for the size it is given. */
export interface UiLeafContent {
    readonly revision: number;
    prepare(context: UiLeafPrepareContext): RowBinding | Promise<RowBinding>;
    /** Once per fresh binding, after publication and old leaf cleanup. Register attached controls in this scope. */
    onAttach?(context: UiLeafPrepareContext & Readonly<{
        content: DisplayObjectContainer;
        committedRevision: number;
    }>): void;
}
/** What a bound row shows, and its measured height. */
export interface RowBinding {
    readonly content: DisplayObjectContainer;
    readonly measuredHeight: number;
}
/** A row that was unbound: its key, its binding and content versions, and why. */
export interface RowUnbindInfo {
    readonly key: string;
    readonly bindingGeneration: number;
    readonly contentVersion: number;
    readonly reason: 'recycle' | 'replace' | 'delete' | 'cancel' | 'dispose' | 'error';
}
/** A row kept bound after it leaves the viewport; release it to let it go. */
export interface RowRetention {
    release(): void;
}
/** A pointer that began, moved, ended or was cancelled on a row of a list. */
export type UiRowPointerNotification = Readonly<{
    kind: 'begin' | 'move' | 'end';
    listId: string;
    key: string;
    index: number;
    bindingGeneration: number;
    contentVersion: number;
    layoutRevision: number;
    target: DisplayObject;
    event: Event<PointerContact>;
}> | Readonly<{
    kind: 'cancel';
    listId: string;
    key: string;
    index: number;
    bindingGeneration: number;
    contentVersion: number;
    layoutRevision: number;
    target: DisplayObject;
    event: Event<PointerContact & {
        readonly reason: PointerCancelReason;
    }>;
}>;
/** Explicit namespace prevents independently authored panels from sharing focus IDs. */
export interface UiKeyboardOptions {
    readonly input: KeyboardInput;
    readonly idPrefix: string;
    /**
     * Makes the rows of a list one stop of the keyboard, of this index among the stops of the
     * channel (0 to 32,767). Tab enters the list at the row that last held the focus, or at the first
     * that shows, and the application moves the focus among the rows. Without it every row that
     * shows is a stop of its own.
     */
    readonly tabStop?: number;
}
/** A UI root to make: its theme, engine and scope, its viewport, density and tree, its input, and its limits. */
export interface UiRootOptions {
    readonly theme?: UiTheme;
    readonly engine: Engine;
    readonly scope: Scope;
    readonly id: string;
    readonly viewport: Readonly<{
        width: number;
        height: number;
    }>;
    readonly origin?: Readonly<{
        x: number;
        y: number;
    }>;
    readonly density: number;
    readonly tree: LayoutNode;
    readonly input?: PointerInput;
    readonly keyboard?: UiKeyboardOptions;
    readonly onRowPointer?: (notification: UiRowPointerNotification) => void;
    readonly limits?: UiLimits;
}
const preparationBrand: unique symbol;
/** Where a preparation is, and the revisions it works from. */
export interface UiPreparation {
    readonly [preparationBrand]: true;
    readonly status: 'ready' | 'pending' | 'unchanged';
    readonly desiredRevision: number;
    readonly baseCommittedRevision: number;
}
/** What a commit did, and any errors after it. */
export interface UiCommitResult {
    readonly kind: 'unchanged' | 'committed' | 'stale' | 'closed';
    readonly revision: number;
    readonly postCommitErrors: readonly unknown[];
}
/** One row as committed: its key and place, its versions, its box and whether it shows. */
export interface UiRowSnapshot {
    readonly key: string;
    readonly index: number;
    readonly bindingGeneration: number;
    readonly contentVersion: number;
    readonly box: Readonly<{
        x: number;
        y: number;
        width: number;
        height: number;
    }>;
    readonly visible: boolean;
}
/** What a UI root counted in its last passes: layouts, records, rows, bindings and measurements. */
export interface UiCounters {
    /** Cumulative planner calls, including detached constraint discovery. */
    readonly layoutPasses: number;
    readonly recordCount: number;
    readonly heightIndexEntries: number;
    readonly heightIndexBytes: number;
    readonly measuredRecordCount: number;
    readonly liveShells: number;
    readonly visibleRows: number;
    readonly overscanOnlyRows: number;
    readonly retainedOnlyRows: number;
    readonly freeShells: number;
    readonly activeBindings: number;
    readonly stagedBindings: number;
    readonly unsettledBindCalls: number;
    readonly measurementCalls: number;
    readonly reusedMeasurements: number;
    readonly bindTotal: number;
    readonly unbindTotal: number /** Undefined: custom binding resource ownership is not introspected. */;
    readonly resourceDemands: number | undefined;
    readonly resourceLeases: number | undefined;
}
/** A virtual list as committed: its rows, scroll offset and extent, its anchor and counters. */
export interface VirtualListSnapshot {
    readonly id: string;
    readonly rows: readonly UiRowSnapshot[];
    readonly scrollOffset: number;
    readonly scrollExtent: number;
    readonly anchor: Readonly<{
        key: string;
        offset: number;
    }> | undefined;
    readonly counters: UiCounters;
}
/** A UI root as committed: its theme, revisions, origin, viewport, density and boxes. */
export interface UiSnapshot extends VirtualListSnapshot {
    readonly theme: UiTheme | undefined;
    readonly rootId: string;
    readonly committedRevision: number;
    /** Present only when a UI layer manager publishes root placement/interaction. */
    readonly layerRevision?: number;
    readonly desiredRevision: number;
    readonly origin: Readonly<{
        x: number;
        y: number;
    }>;
    readonly viewport: Readonly<{
        width: number;
        height: number;
    }>;
    readonly density: number;
    readonly boxes: readonly UiLayoutBox[];
}
/** Alignment within the list's authored viewport; tall rows can remain clipped. */
export interface VirtualListRevealOptions {
    readonly align?: 'nearest' | 'start' | 'center' | 'end';
}
/** A virtual list of a UI root: reveal a record, change its source or scroll, and read its snapshot. */
export interface VirtualListHandle<T> {
    /**
     * The display object that holds the rows, where the list shows. A contact on a row reaches it on its way to the
     * stage, so a scroll control pans the list from it: `pan: { input, target: list.target }`. It stays where it is while
     * the rows scroll. It belongs to the root: listen on it, and add nothing to it, move it or dispose it.
     */
    readonly target: DisplayObject;
    /** Stage key-directed scrolling. Undefined cancels an uncommitted reveal. */
    reveal(key: string | undefined, options?: VirtualListRevealOptions): void;
    setSource(source: VirtualDataSource<T>): void;
    setScrollOffset(offset: number): void;
    updateHeights(updates: readonly {
        readonly key: string;
        readonly height: number;
        readonly contentVersion: number;
    }[]): void;
    retain(key: string, reason: 'focus' | 'composition'): RowRetention;
    focus(key: string | undefined, options?: KeyboardFocusOptions): void;
    getFocus(): Readonly<{
        key: string | undefined;
        focusVisible: boolean;
    }>;
    snapshot(): VirtualListSnapshot;
}
/** A tree of UI laid out in a viewport: change its tree, theme or input, then prepare and commit it. */
export interface UiRoot {
    readonly id: string;
    readonly state: 'open' | 'closed';
    setViewport(viewport: Readonly<{
        width: number;
        height: number;
    }>, density: number): void;
    setOrigin(origin: Readonly<{
        x: number;
        y: number;
    }>): void;
    /** Opt into structural changes to ordinary nodes; the initial virtual-list identity remains fixed. */
    setTree(tree: LayoutNode, options?: Readonly<{
        responsive?: boolean;
    }>): void;
    /** Stage a generation; restore snapshot().theme to cancel a pending theme switch. */
    setTheme(theme: UiTheme | undefined): void;
    setInput(input: PointerInput | undefined): void;
    list<T>(id: string): VirtualListHandle<T>;
    invalidate(id: string, kind: UiInvalidationKind): void;
    prepare(): Promise<UiPreparation>;
    commit(preparation: UiPreparation): UiCommitResult;
    snapshot(): UiSnapshot;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/theme.d.ts' {
import type { UiLayoutTree } from '__egret_types_egret2d__/packages/runtime/dist/ui/index.d.ts';
/** A theme's type: its font family, size and line height. */
export interface UiThemeTypography {
    readonly fontFamily: string;
    readonly fontSize: number;
    readonly lineHeight: number;
}
/** Skin names resolve through application-owned, typed asset references, never URLs. */
export interface UiThemeSkin {
    readonly default: string;
    readonly hover?: string;
    readonly pressed?: string;
    readonly disabled?: string;
    readonly focus?: string;
    readonly checked?: string;
    readonly selected?: string;
    readonly expanded?: string;
}
/** A theme to make: its id, colors, spacing, type and skins. */
export interface UiThemeDescriptor {
    readonly id: string;
    readonly colors?: Readonly<Record<string, number>>;
    readonly spacing?: Readonly<Record<string, number>>;
    readonly typography?: Readonly<Record<string, UiThemeTypography>>;
    readonly skins?: Readonly<Record<string, UiThemeSkin>>;
}
const themeBrand: unique symbol;
/** Every factory result is a distinct immutable generation, including equal descriptors. */
export interface UiTheme {
    readonly [themeBrand]: true;
    readonly id: string;
    readonly colors: Readonly<Record<string, number>>;
    readonly spacing: Readonly<Record<string, number>>;
    readonly typography: Readonly<Record<string, UiThemeTypography>>;
    readonly skins: Readonly<Record<string, UiThemeSkin>>;
}
/** How a node of a theme is filled and spaced. */
export interface UiThemeNode {
    readonly fill?: string;
    readonly padding?: string;
    readonly gap?: string;
}
/** Checks and freezes a theme from its description. */
export function createUiTheme(descriptor: UiThemeDescriptor): UiTheme;
/** The states of a control that a skin may have a name for. */
export type UiSkinStateName = Exclude<keyof UiThemeSkin, 'default'>;
/** Which named states of a control are on, to choose its skin. */
export type UiSkinState = {
    readonly [Name in UiSkinStateName]?: boolean;
};
/**
 * The name a skin gives to the state of a control: of the states that hold, the first in `order`
 * that the skin has a name for, and `default` when it has none. The usual order is the one a player
 * reads a control in: unavailable, held, set, focused, pointed at. A state left out of `order` is
 * never chosen.
 */
export function selectUiSkin(skin: UiThemeSkin, state?: UiSkinState, order?: readonly UiSkinStateName[]): string;
export function requireUiTheme(value: UiTheme | undefined): void;
export function sameThemeMetrics(a: UiTheme | undefined, b: UiTheme | undefined): boolean;
export function captureThemeNode(value: unknown): UiThemeNode;
/** Resolve a captured numeric tree without callbacks or resource acquisition. */
export function applyUiTheme(tree: UiLayoutTree, bindings: ReadonlyMap<string, UiThemeNode>, theme: UiTheme | undefined): UiLayoutTree;
export {};
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ui/index.d.ts' {
export { createUiDisplayOperations } from '__egret_types_egret2d__/packages/runtime/dist/ui/displayCommit.d.ts';
export type { UiDisplayOperations, UiDisplayUpdate } from '__egret_types_egret2d__/packages/runtime/dist/ui/displayCommit.d.ts';
export { captureUiLayout, planUiLayout } from '__egret_types_egret2d__/packages/runtime/dist/ui/layout.d.ts';
export { UiHeightIndex } from '__egret_types_egret2d__/packages/runtime/dist/ui/heightIndex.d.ts';
export type * from '__egret_types_egret2d__/packages/runtime/dist/ui/types.d.ts';
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ui/displayCommit.d.ts' {
import type { Rectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import { DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObjectContainer.d.ts';
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/DisplayObject.d.ts';
import type { Stage } from '__egret_types_egret2d__/packages/runtime/dist/Stage.d.ts';
import { Scope } from '__egret_types_egret2d__/packages/runtime/dist/Scope.d.ts';
/** Internal cross-package assembly, never exposed by the Engine facade. */
export interface UiDisplayUpdate {
    readonly wrapper: DisplayObjectContainer;
    readonly children?: readonly DisplayObject[];
    readonly x?: number;
    readonly y?: number;
    readonly visible?: boolean;
    readonly clipRect?: Rectangle2D | undefined;
    readonly hitArea?: Rectangle2D | undefined;
    readonly touchEnabled?: boolean;
    readonly touchChildren?: boolean;
}
export interface UiDisplayOperations {
    createWrapper(scope: Scope): DisplayObjectContainer;
    validateContent(content: DisplayObject, scope: Scope): void;
    prepare(root: DisplayObjectContainer, updates: readonly UiDisplayUpdate[]): object;
    commit(token: object): void;
    detach(root: DisplayObjectContainer): void;
    disposeWrapper(wrapper: DisplayObjectContainer): void;
    assertStage(): void;
    /** Authenticated root-only presentation; does not traverse/rebuild its content. */
    presentRoot(root: DisplayObjectContainer, value: Readonly<{
        x: number;
        y: number;
        visible: boolean;
        interactive: boolean;
        index?: number;
    }>): void;
    /** Lifetime revocation, like detach: remains legal while the owning Scope/Engine closes. */
    releaseRoot(root: DisplayObjectContainer, value: Readonly<{
        x: number;
        y: number;
        visible: boolean;
    }>): void;
}
/** Create a single root publication authority over the original genuine Stage. */
export function createUiDisplayOperations(stage: Stage): UiDisplayOperations;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ui/layout.d.ts' {
import type { UiLayoutNode, UiLayoutTree, UiLayoutPlan, UiDirtyKind, UiSize } from '__egret_types_egret2d__/packages/runtime/dist/ui/types.d.ts';
/** Bounded capture reads each authored property once and retains no mutable child arrays. */
export function captureUiLayout(tree: UiLayoutNode, limits?: {
    readonly maxNodes?: number;
    readonly maxDepth?: number;
}): UiLayoutTree;
/** One postorder measure and preorder arrange. No convergence callbacks or live scene writes. */
export function planUiLayout(tree: UiLayoutTree, viewport: UiSize, density: number, previous?: UiLayoutPlan, dirty?: ReadonlyMap<string, UiDirtyKind>): UiLayoutPlan;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ui/types.d.ts' {
/** Numeric implementation contracts; Engine owns display and source admission. */
export type UiDirtyKind = 'measure' | 'arrange' | 'paint' | 'interaction' | 'semantic';
export interface UiSize {
    readonly width: number;
    readonly height: number;
}
export interface UiMeasureInput {
    readonly availableWidth: number;
    readonly availableHeight: number;
    readonly density: number;
}
export interface UiMeasurement extends UiSize {
    readonly dependencyRevision: number;
}
export interface UiFill {
    readonly color: number;
    readonly alpha?: number;
}
export interface UiLayoutNode {
    readonly id: string;
    readonly kind: 'leaf' | 'row' | 'column' | 'virtualList';
    readonly explicitWidth?: number;
    readonly explicitHeight?: number;
    readonly minWidth?: number;
    readonly minHeight?: number;
    readonly maxWidth?: number;
    readonly maxHeight?: number;
    readonly padding?: number;
    readonly gap?: number;
    readonly crossAlign?: 'start' | 'center' | 'end' | 'stretch';
    readonly children?: readonly UiLayoutNode[];
    readonly measure?: (input: UiMeasureInput) => UiMeasurement;
    readonly fill?: UiFill;
    readonly source?: unknown;
    readonly initialScrollOffset?: number;
}
export interface UiLayoutTree {
    readonly root: UiLayoutNode;
    readonly nodes: ReadonlyMap<string, UiLayoutNode>;
}
export interface UiLayoutBox extends UiSize {
    readonly id: string;
    readonly parentId: string | undefined;
    readonly order: number;
    readonly x: number;
    readonly y: number;
    readonly innerX: number;
    readonly innerY: number;
    readonly innerWidth: number;
    readonly innerHeight: number;
    readonly clip: boolean;
    readonly dependencyRevision: number;
}
export interface UiLayoutPlan {
    readonly boxes: readonly UiLayoutBox[];
    readonly measurementCalls: number;
    readonly reusedMeasurements: number;
}
export interface UiHeightRecord {
    readonly key: string;
    readonly contentVersion: number;
    readonly estimatedHeight: number;
}
export interface UiHeightUpdate {
    readonly key: string;
    readonly contentVersion: number;
    readonly height: number;
}
export interface UiScrollAnchor {
    readonly key: string;
    readonly offset: number;
}
export interface UiRowRange {
    readonly start: number;
    readonly end: number;
    readonly visibleStart: number;
    readonly visibleEnd: number;
}
export interface UiHeightView {
    readonly size: number;
    readonly totalHeight: number;
    readonly measuredCount: number;
    keyAt(index: number): string;
    versionAt(index: number): number;
    heightAt(index: number): number;
    indexOf(key: string): number;
    prefix(end: number): number;
    find(offset: number): number;
    range(scroll: number, viewport: number, overscan?: number): UiRowRange;
    anchor(scroll: number): UiScrollAnchor | undefined;
    clampScroll(scroll: number, viewport: number): number;
    preserveAnchor(anchor: UiScrollAnchor | undefined, old: UiHeightView, viewport: number): number;
}
export interface UiHeightJournal extends UiHeightView {
    readonly cellWork: number;
    readonly changedCount: number;
    apply(): void;
}
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ui/heightIndex.d.ts' {
import type { UiHeightRecord, UiHeightUpdate, UiHeightView, UiHeightJournal, UiRowRange, UiScrollAnchor } from '__egret_types_egret2d__/packages/runtime/dist/ui/types.d.ts';
abstract class HeightView implements UiHeightView {
    abstract readonly size: number;
    abstract readonly totalHeight: number;
    abstract readonly measuredCount: number;
    abstract keyAt(i: number): string;
    abstract versionAt(i: number): number;
    abstract heightAt(i: number): number;
    abstract indexOf(k: string): number;
    protected abstract cell(i: number): number;
    prefix(end: number): number;
    find(offset: number): number;
    clampScroll(scroll: number, viewport: number): number;
    range(scroll: number, viewport: number, overscan?: number): UiRowRange;
    anchor(scroll: number): UiScrollAnchor | undefined;
    preserveAnchor(anchor: UiScrollAnchor | undefined, old: UiHeightView, viewport: number): number;
}
/** O(n) structural rebuild; point candidates retain only sparse changed cells. */
export class UiHeightIndex extends HeightView {
    #private;
    constructor(records: readonly UiHeightRecord[], width: number, density: number, previous?: UiHeightIndex);
    get size(): number;
    get totalHeight(): number;
    get measuredCount(): number;
    /** Numeric typed-array bytes only; string, map and JS heap storage excluded. */
    get logicalBytes(): number;
    keyAt(i: number): string;
    versionAt(i: number): number;
    heightAt(i: number): number;
    indexOf(k: string): number;
    protected cell(i: number): number;
    stageHeights(updates: readonly UiHeightUpdate[]): UiHeightJournal;
}
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/controls.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
/**
 * Reusable movement and action controls over the existing contact stream.
 *
 * These own control state only: they add no host listener, scheduler or gesture framework, and they
 * do not decide routing. A control takes one contact at most, refuses a second rather than stealing
 * it, and always ends at exactly one released value so a suspended or disposed control can never
 * leave an action held.
 */
export interface MovementValue {
    readonly x: number;
    readonly y: number;
}
interface MovementGeometry {
    /** Full-deflection distance: target-local when center is given, stage units otherwise. */
    readonly radius: number;
    /** Distance at or below which the control reports rest. Defaults to a tenth of the radius. */
    readonly deadZone?: number;
    /** Fixed point in target-local units. Omit to use the contact's own stage-space origin. */
    readonly center?: MovementValue;
}
/** A movement control to make: its input and target, its geometry, and what it calls. */
export interface MovementControlOptions extends MovementGeometry {
    readonly input: PointerInput;
    /** The surface that owns this control; contacts routed elsewhere are not claimed. */
    readonly target: DisplayObject;
    readonly onMovement?: (value: MovementValue) => void;
}
/** A virtual stick: where it points now, whether it is held, and calls that set or disable it. */
export interface MovementControl {
    readonly value: MovementValue;
    readonly active: boolean;
    readonly enabled: boolean;
    /** Keyboard or scripted equivalents issue movement through the same value. */
    setDirection(x: number, y: number): void;
    /** Replace the geometry. A change retires the held contact and returns to rest. */
    setGeometry(geometry: MovementGeometry): void;
    setEnabled(enabled: boolean): void;
    dispose(): void;
}
/** An action control to make: its input and target, and what is called when it is activated or pressed. */
export interface ActionControlOptions {
    readonly input: PointerInput;
    readonly target: DisplayObject;
    /** Pointer-only release policy. Defaults to capturedRelease, preserving captured delivery. */
    readonly activation?: 'capturedRelease' | 'releaseInside' | 'tap';
    /** For tap only: maximum excursion from down, in stage units. Defaults to 12. */
    readonly tapTolerance?: number;
    readonly onActivate?: () => void;
    readonly onPressChange?: (pressed: boolean) => void;
}
/** A button control: whether it is pressed, how often it was activated, and calls that press or disable it. */
export interface ActionControl {
    readonly pressed: boolean;
    readonly enabled: boolean;
    readonly activationCount: number;
    /** Keyboard or scripted equivalents share the pointer activation path. */
    press(): void;
    release(): void;
    setEnabled(enabled: boolean): void;
    dispose(): void;
}
/** A virtual stick on a target: dragging from its contact origin or a fixed center gives a direction. */
export function createMovementControl(options: MovementControlOptions): MovementControl;
/** A button on a target: a captured press and release activates it by default. */
export function createActionControl(options: ActionControlOptions): ActionControl;
/** A selection item's action still has its existing delivery path; reporting also reads its group's enable state. */
export function createSelectionItemAction(options: ActionControlOptions, reportEnabled: () => boolean): ActionControl;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/stateControls.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { HoverInput } from '__egret_types_egret2d__/packages/engine/dist/input/hoverInputTypes.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
/**
 * Hover, toggle and single-selection state for controls an application draws itself.
 *
 * Like the movement and action controls these own state only. They add no host listener and draw
 * nothing: the application paints each state, and binds keys to the same methods a pointer reaches.
 */
export interface HoverControlOptions {
    readonly hover: HoverInput;
    /** The surface of the control. A pointer over it or over one of its descendants hovers it. */
    readonly target: DisplayObject;
    readonly onHoverChange?: (hovered: boolean) => void;
}
/** Whether a pointer hovers over a target; dispose of it to stop. */
export interface HoverControl {
    /** Whether an enabled control has a pointer over it. */
    readonly hovered: boolean;
    readonly enabled: boolean;
    setEnabled(enabled: boolean): void;
    dispose(): void;
}
/** A toggle to make: its input and target, whether it starts checked, and what it calls. */
export interface ToggleControlOptions {
    readonly input: PointerInput;
    readonly target: DisplayObject;
    /** The value it starts with. Defaults to false. */
    readonly checked?: boolean;
    readonly onChange?: (checked: boolean) => void;
    readonly onPressChange?: (pressed: boolean) => void;
    /** Pointer-only release policy of a press, as an action control's: capturedRelease (default), releaseInside or tap. */
    readonly activation?: 'capturedRelease' | 'releaseInside' | 'tap';
    /** With activation 'tap': how far a press may move and still count, in logical stage units. 12 by default. */
    readonly tapTolerance?: number;
}
/** A checkbox or switch: whether it is checked and pressed, and calls that toggle or set it. */
export interface ToggleControl {
    readonly checked: boolean;
    readonly pressed: boolean;
    readonly enabled: boolean;
    /** One activation, as a completed press is: the value flips and the change is reported. */
    toggle(): void;
    /** Sets the value without an activation. A change is reported only when the value differs. */
    setChecked(checked: boolean): void;
    /** Keyboard or scripted equivalents share the pointer activation path. */
    press(): void;
    release(): void;
    setEnabled(enabled: boolean): void;
    dispose(): void;
}
/** One item of a selection group: its key, its target and whether it can be chosen. */
export interface SelectionItem {
    readonly key: string;
    readonly target: DisplayObject;
    /** Defaults to true. A disabled item is skipped by movement and refuses a press. */
    readonly enabled?: boolean;
}
/** A selection group to make: its input and items, the one selected, whether it wraps, and what it calls. */
export interface SelectionGroupOptions {
    readonly input: PointerInput;
    /** One to 256 items with distinct keys and distinct targets, in the order movement follows. */
    readonly items: readonly SelectionItem[];
    /** The key selected at first. Without it nothing is selected until an item is chosen. */
    readonly selected?: string;
    /** Whether movement past either end continues at the other. Defaults to true. */
    readonly wrap?: boolean;
    readonly onChange?: (selected: string, previous: string | undefined) => void;
    /** Pointer-only release policy of a press, as an action control's: capturedRelease (default), releaseInside or tap. */
    readonly activation?: 'capturedRelease' | 'releaseInside' | 'tap';
    /** With activation 'tap': how far a press may move and still count, in logical stage units. 12 by default. */
    readonly tapTolerance?: number;
}
/** One of several: a radio group, a segmented control, or a listbox with a single selection. */
export interface SelectionGroup {
    readonly selected: string | undefined;
    readonly keys: readonly string[];
    readonly enabled: boolean;
    /** Selects an enabled item. Returns whether the selection changed. */
    select(key: string): boolean;
    /** Move the selection among the enabled items. Each returns whether it changed. */
    next(): boolean;
    previous(): boolean;
    first(): boolean;
    last(): boolean;
    isItemEnabled(key: string): boolean;
    /** A disabled item that is selected stays selected. */
    setItemEnabled(key: string, enabled: boolean): void;
    setEnabled(enabled: boolean): void;
    dispose(): void;
}
/** Tells whether a pointer hovers over a target. */
export function createHoverControl(options: HoverControlOptions): HoverControl;
/** A checkbox or switch on a target: a press and release inside it toggles it. */
export function createToggleControl(options: ToggleControlOptions): ToggleControl;
/** Radio buttons or tabs: one item of the group is selected at a time. */
export function createSelectionGroup(options: SelectionGroupOptions): SelectionGroup;
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/scrollControl.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { HoverInput } from '__egret_types_egret2d__/packages/engine/dist/input/hoverInputTypes.d.ts';
import type { PointerInput, PointerType } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
/**
 * The scroll position of one axis of a clipped viewport an application draws itself.
 *
 * It owns the offset only. The wheel arrives from the hover input, a drag of the scrollbar thumb
 * and a pan of the content from the contact input, and keys through its methods. A released pan
 * glides on the Engine clock. The application moves its content and draws its thumb from what the
 * control reports.
 */
export type ScrollAxis = 'x' | 'y';
/** How the wheel scrolls: the hover input, the target, and how far one line is. */
export interface ScrollWheelOptions {
    readonly hover: HoverInput;
    /** The viewport. A wheel over it or over a descendant scrolls. */
    readonly target: DisplayObject;
    /** Logical units of one wheel line. Defaults to 40. */
    readonly lineLength?: number;
    /**
     * Reads the other axis of the wheel when its own is still: an ordinary mouse wheel, which turns only up and down,
     * then scrolls a sideways list. Leave it off for a list inside a page that scrolls the other way, whose wheel should
     * scroll the page. Defaults to false.
     */
    readonly crossAxis?: boolean;
}
/** A scroll thumb to drag: its input and target, its track's length and its shortest length. */
export interface ScrollThumbOptions {
    readonly input: PointerInput;
    /** The thumb of the scrollbar. One contact drags it. */
    readonly target: DisplayObject;
    /** Length of the track the thumb moves along, in logical units. */
    readonly trackLength: number;
    /** The shortest the thumb is drawn. Defaults to 16, and is never more than the track. */
    readonly minimumLength?: number;
}
/**
 * Dragging the content itself: its input and viewport, the kinds of pointer that pan, and how far a contact moves
 * before it pans rather than presses what is under it.
 */
export interface ScrollPanOptions {
    readonly input: PointerInput;
    /**
     * The viewport. A contact that begins on it or on a display object inside it may pan, on empty space or on a row
     * alike. It stays where it is while its content scrolls: the clipped container, not the content. For a list of a
     * UI root, the `target` of the list's handle.
     */
    readonly target: DisplayObject;
    /** The kinds of pointer that pan. Defaults to touch alone; add `'mouse'` or `'pen'` to pan with them too. */
    readonly pointerTypes?: readonly PointerType[];
    /**
     * How far, in stage units, a contact moves before it pans. Shorter moves stay a press of what it began on, so that a
     * tap on a row still activates the row. Defaults to 12, the distance of a tap.
     */
    readonly slop?: number;
    /**
     * The glide after a pan is released: on unless false, gliding after touch alone; or how it glides. It runs on the
     * clock of the Engine the input belongs to.
     */
    readonly momentum?: boolean | ScrollMomentumOptions;
}
/**
 * How a released pan glides. The content goes on at the speed the contact had as it lifted and slows by the same share
 * in every second of the Engine clock: after `t` seconds it has gone `v·τ·(1 − e^(−t/τ))`, `v` the speed of the release
 * and `τ` the time constant, and it travels `v·τ` in all. It stops at either end of the range, without overscroll, and
 * a contact that begins on the viewport catches it.
 */
export interface ScrollMomentumOptions {
    /** The kinds of pointer whose release glides. Defaults to touch alone. A kind that does not pan never glides. */
    readonly pointerTypes?: readonly PointerType[];
    /** The time constant `τ`, in seconds, from more than 0 to 10: the speed falls to about 37% in this time. Defaults to 0.325. */
    readonly timeConstant?: number;
    /** The fastest glide, in the viewport's units per second; a faster release glides at this speed. Defaults to 8000. */
    readonly maxSpeed?: number;
    /**
     * The slowest release that glides, in the viewport's units per second, from 0 to `maxSpeed`. A contact that catches a
     * glide still this fast presses nothing. Defaults to 50.
     */
    readonly minSpeed?: number;
}
/** A scroll control to make: its axis, the lengths of its viewport and content, its wheel, thumb and pan, and what it calls. */
export interface ScrollControlOptions {
    /** The axis of the stage the offset moves along. Defaults to 'y'. */
    readonly axis?: ScrollAxis;
    /** Lengths of the viewport and of the content along the axis, in logical units. */
    readonly viewportLength: number;
    readonly contentLength: number;
    /** Where it starts. Defaults to 0 and is clamped to the range. */
    readonly offset?: number;
    readonly wheel?: ScrollWheelOptions;
    readonly thumb?: ScrollThumbOptions;
    readonly pan?: ScrollPanOptions;
    readonly onScroll?: (offset: number) => void;
    readonly onDragChange?: (dragging: boolean) => void;
    /** Told when a pan starts and when it ends. */
    readonly onPanChange?: (panning: boolean) => void;
    /** Told when a glide starts after a pan and when it ends. */
    readonly onGlideChange?: (gliding: boolean) => void;
}
/** Where the thumb is on its track and how long it is. */
export interface ScrollThumb {
    /** Where the thumb begins on its track, and how long it is, in logical units. */
    readonly start: number;
    readonly length: number;
}
/** Scrolling along one axis: the offset and its maximum, the thumb, and calls that scroll by lines, pages or to the ends. */
export interface ScrollControl {
    readonly axis: ScrollAxis;
    readonly offset: number;
    /** The largest offset: the content that does not fit, or zero. */
    readonly maximum: number;
    readonly viewportLength: number;
    readonly contentLength: number;
    /** Present when a thumb was given. A thumb as long as its track means nothing can scroll. */
    readonly thumb: ScrollThumb | undefined;
    readonly dragging: boolean;
    /** Whether a contact pans the content now. */
    readonly panning: boolean;
    /** Whether the content glides now, after a pan was released. Any call that scrolls stops the glide. */
    readonly gliding: boolean;
    readonly enabled: boolean;
    /** Each returns whether the offset changed. */
    scrollTo(offset: number): boolean;
    scrollBy(delta: number): boolean;
    /** One wheel line, or one viewport less one line, toward the end (1) or the start (-1). */
    line(direction: 1 | -1): boolean;
    page(direction: 1 | -1): boolean;
    toStart(): boolean;
    toEnd(): boolean;
    /** New lengths after a layout or a change of content. The offset is clamped to the new range. */
    setLengths(viewportLength: number, contentLength: number): void;
    setEnabled(enabled: boolean): void;
    dispose(): void;
}
/** Scrolls content past a viewport along one axis, by wheel, by dragging a thumb, or by calls. */
export function createScrollControl(options: ScrollControlOptions): ScrollControl;
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/textFieldControl.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
/**
 * The state of a text field an application draws itself: its text, and whether it is being edited.
 *
 * The control types nothing. A completed press, a key or a request of assistive technology begins
 * an edit, and the control asks an editor to show a field over the place the application names.
 * The platform text input of the browser is such an editor, so an input method, an on-screen
 * keyboard and paste are the platform's own. When the editor commits, the control has the text.
 */
export interface TextFieldRectangle {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** A text field's value after a change, and whether a composition is under way. */
export interface TextFieldChange {
    readonly value: string;
    /** True while an input method still holds provisional text. */
    readonly composing: boolean;
}
/** What the control adds to the presentation of a field when it opens one. */
export interface TextFieldSession {
    readonly value: string;
    readonly multiline: boolean;
    readonly password: boolean;
    readonly maxLength?: number;
    readonly placeholder?: string;
    readonly label?: string;
    readonly onChange: (change: TextFieldChange) => void;
    readonly onCommit: (value: string) => void;
    readonly onCancel: () => void;
}
/**
 * Shows one field at a time. Opening a field while another is open cancels that one first, and
 * every session ends with exactly one `onCommit` or `onCancel`.
 */
export interface TextFieldEditor<Request> {
    open(request: Request): void;
    commit(): void;
    cancel(): void;
    setValue(value: string): void;
}
/** A text field to make: its input, target and editor, its value and limits, its labels, and what it calls. */
export interface TextFieldControlOptions<Presentation extends TextFieldRectangle> {
    readonly input: PointerInput;
    /** The surface of the field. A completed press on it begins an edit. */
    readonly target: DisplayObject;
    readonly editor: TextFieldEditor<Presentation & TextFieldSession>;
    /**
     * Where the field is on the stage and how its text looks, asked each time an edit begins.
     * Whatever else the editor's request has (a font, a colour) is passed through.
     */
    readonly field: () => Presentation;
    /** The text it starts with. Defaults to the empty string. */
    readonly value?: string;
    readonly multiline?: boolean;
    /** Hidden characters. A password is a single line. */
    readonly password?: boolean;
    /** Most characters, counted as code points: one Chinese character or one emoji counts once. */
    readonly maxLength?: number;
    readonly placeholder?: string;
    /** The accessible name the editor gives its field. */
    readonly label?: string;
    /** The text changed: an edit was committed with other text, or `setValue` set other text. */
    readonly onChange?: (value: string, previous: string) => void;
    /** The text in the open field changed. It is not the value until the edit is committed. */
    readonly onInput?: (change: TextFieldChange) => void;
    readonly onEditingChange?: (editing: boolean) => void;
    readonly onPressChange?: (pressed: boolean) => void;
}
/** A text field: its value and draft, whether it is being edited, and calls that edit, commit or cancel. */
export interface TextFieldControl {
    /** The committed text. */
    readonly value: string;
    /** The text of the open field, and the value when none is open. */
    readonly draft: string;
    readonly composing: boolean;
    readonly editing: boolean;
    readonly pressed: boolean;
    readonly enabled: boolean;
    /** Begins an edit, as a completed press does. Returns whether one began. */
    edit(): boolean;
    /** Ends the edit and keeps its text. Nothing happens when no edit is open. */
    commit(): void;
    /** Ends the edit and keeps the text from before it. */
    cancel(): void;
    /** Sets the text without an edit. While a field is open its text is replaced as well. */
    setValue(value: string): void;
    /** Keyboard or scripted equivalents share the pointer activation path. */
    press(): void;
    release(): void;
    /** Disabling cancels an open edit. */
    setEnabled(enabled: boolean): void;
    dispose(): void;
}
/** A text field on a target: pressing it opens the platform's editing, and the value is committed or cancelled. */
export function createTextFieldControl<Presentation extends TextFieldRectangle>(options: TextFieldControlOptions<Presentation>): TextFieldControl;
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/rangeControl.d.ts' {
import type { DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
/**
 * One value out of a range, for a slider an application draws itself: a volume, a share, an amount.
 *
 * It owns the value only. A press on the track moves the value to where it is pressed and the same
 * contact then drags it; keys reach its methods. The application draws the track and the thumb from
 * what the control reports.
 */
export type RangeAxis = 'x' | 'y';
/** A range control to make: its input and target, its axis and track, its range and step, and what it calls. */
export interface RangeControlOptions {
    readonly input: PointerInput;
    /** The track. A press on it or on something inside it moves the value there. */
    readonly target: DisplayObject;
    /** The axis of the track in its own coordinates. Defaults to 'x'. Along 'y' the value grows upward. */
    readonly axis?: RangeAxis;
    /** Where the track begins along its axis, in the coordinates of the target. Defaults to 0. */
    readonly start?: number;
    /** How long the track is along its axis, in the coordinates of the target. */
    readonly length: number;
    /** The ends of the range. Default to 0 and 100. */
    readonly min?: number;
    readonly max?: number;
    /** The distance between two values, counted from `min`. Defaults to 1. The far end is always a value. */
    readonly step?: number;
    /** Where it starts. Defaults to `min`, and is brought to a value of the range. */
    readonly value?: number;
    readonly onChange?: (value: number, previous: number) => void;
    readonly onDragChange?: (dragging: boolean) => void;
}
/** A slider: its value and range, whether it is dragged, and calls that set or step it. */
export interface RangeControl {
    readonly value: number;
    readonly min: number;
    readonly max: number;
    readonly step: number;
    /** The value as a share of the range, from 0 to 1: where the thumb is drawn along the track. */
    readonly fraction: number;
    readonly dragging: boolean;
    readonly enabled: boolean;
    /** Sets the value without a press or a key, also while disabled. It is brought to a value of the range. Returns whether it changed. */
    setValue(value: number): boolean;
    /** One activation from a key or a script: so many steps up, or down when negative. Nothing while disabled. */
    stepBy(steps: number): boolean;
    toMin(): boolean;
    toMax(): boolean;
    setEnabled(enabled: boolean): void;
    dispose(): void;
}
/** A slider on a target: dragging along its track or pressing keys sets a value between its least and greatest. */
export function createRangeControl(options: RangeControlOptions): RangeControl;
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/controlKeys.d.ts' {
import type { DisplayObject, EventType } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { KeyboardCancelPayload, KeyboardKeyPayload } from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
/**
 * The usual keys of the controls an application draws itself.
 *
 * A binding listens for the keys the keyboard input delivers to one display object and calls the
 * control a pointer already reaches. It adds no host listener and moves no focus. A key that a
 * display object below has taken, and a key held with Alt, Control or the platform key, is left
 * alone.
 */
/** The keyboard input, or anything that delivers its three key events. */
export interface ControlKeysSource {
    readonly events: {
        readonly keyDown: EventType<KeyboardKeyPayload>;
        readonly keyUp: EventType<KeyboardKeyPayload>;
        readonly cancel: EventType<KeyboardCancelPayload>;
    };
}
interface ControlKeysTarget {
    readonly keyboard: ControlKeysSource;
    /** The display object that takes the focus, or one above it: keys rise through the tree. */
    readonly target: DisplayObject;
}
/** Space or Enter, released, activates. A hold that loses the focus activates nothing. */
export interface ActionKeysOptions extends ControlKeysTarget {
    readonly kind: 'action';
    readonly control: {
        readonly enabled: boolean;
        press(): void;
        release(): void;
    };
    readonly onPressChange?: (pressed: boolean) => void;
}
/** Keys for a toggle: which kind of toggle, the control, and what is called when its press changes. */
export interface ToggleKeysOptions extends ControlKeysTarget {
    readonly kind: 'toggle';
    readonly control: {
        readonly enabled: boolean;
        toggle(): void;
    };
    readonly onPressChange?: (pressed: boolean) => void;
}
/** The field opens when the key is released, so that the key types nothing into it. */
export interface TextFieldKeysOptions extends ControlKeysTarget {
    readonly kind: 'textField';
    readonly control: {
        readonly enabled: boolean;
        edit(): boolean;
    };
    readonly onPressChange?: (pressed: boolean) => void;
}
/** Arrow keys move the selection, Home and End go to its ends. A held key repeats. */
export interface SelectionKeysOptions extends ControlKeysTarget {
    readonly kind: 'selection';
    readonly control: {
        readonly enabled: boolean;
        next(): boolean;
        previous(): boolean;
        first(): boolean;
        last(): boolean;
    };
    /** Which arrow keys move it. Defaults to 'both'. */
    readonly orientation?: 'horizontal' | 'vertical' | 'both';
}
/** The arrow keys of its axis, Page Up, Page Down, Home and End. A key that moved nothing is left to whatever is outside. */
export interface ScrollKeysOptions extends ControlKeysTarget {
    readonly kind: 'scroll';
    readonly control: {
        readonly enabled: boolean;
        readonly axis: 'x' | 'y';
        line(direction: 1 | -1): boolean;
        page(direction: 1 | -1): boolean;
        toStart(): boolean;
        toEnd(): boolean;
    };
}
/** Arrow keys move the value by one step, Page Up and Page Down by a page of steps, Home and End go to its ends. A held key repeats. */
export interface RangeKeysOptions extends ControlKeysTarget {
    readonly kind: 'range';
    readonly control: {
        readonly enabled: boolean;
        stepBy(steps: number): boolean;
        toMin(): boolean;
        toMax(): boolean;
    };
    /** Which arrow keys move it: Right and Left, Up and Down, or all four. Defaults to 'both'. Right and Up raise the value. */
    readonly orientation?: 'horizontal' | 'vertical' | 'both';
    /** How many steps Page Up and Page Down move. Defaults to 10. */
    readonly page?: number;
}
/** The keys that are down give the direction; opposite keys cancel each other. */
export interface MovementKeysOptions extends ControlKeysTarget {
    readonly kind: 'movement';
    readonly control: {
        readonly enabled: boolean;
        setDirection(x: number, y: number): void;
    };
    /** Arrow keys, the W A S D positions of the keyboard, or both. Defaults to 'both'. */
    readonly keys?: 'arrows' | 'wasd' | 'both';
    readonly onPressChange?: (pressed: boolean) => void;
}
/** Keys for one control: an action, a toggle, a text field or a selection group. */
export type ControlKeysOptions = ActionKeysOptions | ToggleKeysOptions | TextFieldKeysOptions | SelectionKeysOptions | ScrollKeysOptions | RangeKeysOptions | MovementKeysOptions;
/** Keys bound to a control: which are pressed now; dispose of it to unbind them. */
export interface ControlKeys {
    /** Whether a key of this binding is held: an activation that waits for its release, or a direction. */
    readonly pressed: boolean;
    dispose(): void;
}
/** Binds the keyboard to a control: Space and Enter press an action or a toggle, arrows move a selection. */
export function createControlKeys(options: ControlKeysOptions): ControlKeys;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/layers.d.ts' {
import type { UiLayerManager, UiLayerManagerOptions } from '__egret_types_egret2d__/packages/engine/dist/ui/layerTypes.d.ts';
/** Optional Root composition. Intent changes never publish during routed application callbacks. */
export function createUiLayerManager(options: UiLayerManagerOptions): UiLayerManager;
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/layerTypes.d.ts' {
import type { Rectangle2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { Scope as EngineScope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
import type { KeyboardInput } from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
import type { UiRoot } from '__egret_types_egret2d__/packages/engine/dist/ui/types.d.ts';
/** What a layer is anchored to: a leaf of the tree, or a row of a list. */
export type UiLayerTarget = Readonly<{
    kind: 'leaf';
    id: string;
}> | Readonly<{
    kind: 'row';
    listId: string;
    key: string;
}>;
/** Where a layer is placed beside its target: on which side, how aligned, and how far from it. */
export interface UiLayerAnchor {
    readonly root: UiRoot;
    readonly target: UiLayerTarget;
    readonly placement?: 'below' | 'above';
    /** Which edges meet across the anchor: its start and the overlay's (the default), their centres, or their ends. */
    readonly align?: 'start' | 'center' | 'end';
    readonly gap?: number;
}
/** A layer manager to make: its engine, scope and input, its viewport and limits. */
export interface UiLayerManagerOptions {
    readonly engine: Engine;
    readonly scope: EngineScope;
    readonly input: PointerInput;
    readonly keyboard?: KeyboardInput;
    readonly viewport: Rectangle2D;
    readonly maxLayers?: number;
    readonly editorPolicy?: 'commit' | 'cancel';
    /** Request the caller's existing UI publication/capture path, never a second loop. */
    readonly onInvalidate?: () => void;
}
/** A layer to open: its id and root, its kind and anchor, where focus goes, how it closes, and its backdrop. */
export interface UiLayerOptions {
    readonly id: string;
    readonly root: UiRoot;
    readonly kind: 'base' | 'popup' | 'modal';
    readonly anchor?: UiLayerAnchor;
    readonly initialFocus?: Readonly<{
        listId: string;
        key: string;
    }>;
    readonly closeOnEscape?: boolean;
    readonly closeOnOutside?: boolean;
    readonly backdropColor?: number;
    readonly backdropAlpha?: number;
}
/** An open layer; dispose of it to close it. */
export interface UiLayerRegistration {
    readonly id: string;
    dispose(): void;
}
/** What committing the layers did, and any errors after the commit. */
export interface UiLayerCommitResult {
    readonly kind: 'committed' | 'unchanged' | 'pending' | 'closed';
    readonly revision: number;
    readonly postCommitErrors: readonly unknown[];
}
/** The layers as they are now: committed and desired stacks, each layer, and counters. */
export interface UiLayerSnapshot {
    readonly state: 'open' | 'closed';
    readonly committedRevision: number;
    readonly desiredRevision: number;
    readonly viewport: Rectangle2D;
    readonly openStack: readonly string[];
    readonly desiredStack: readonly string[];
    readonly layers: readonly Readonly<{
        id: string;
        kind: UiLayerOptions['kind'];
        visible: boolean;
        pointerEnabled: boolean;
        keyboardEnabled: boolean;
        origin: Readonly<{
            x: number;
            y: number;
        }>;
    }>[];
    readonly counters: Readonly<{
        registered: number;
        open: number;
        backdrops: number;
    }>;
}
/** Stage intents, publish participating roots, then sync before editor placement/capture. */
export interface UiLayerManager {
    register(options: UiLayerOptions): UiLayerRegistration;
    open(id: string): void;
    close(id: string): void;
    setViewport(viewport: Rectangle2D): void;
    sync(): UiLayerCommitResult;
    snapshot(): UiLayerSnapshot;
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/screenStack.d.ts' {
import type { CancellationSignal } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
/** Where a screen goes: a page of the stack, a popup over the pages, or a modal, of which one is shown at a time. */
export type UiScreenLayer = 'page' | 'popup' | 'modal';
/** What a screen is told. Every call is optional; one that throws does not stop the stack. */
export interface UiScreenHandle {
    /** It is now on the screen. */
    show?(): void;
    /** It is no longer on the screen, just before `close`. */
    hide?(): void;
    /** A full-screen page opened over it: hide it, and pause what moves in it. */
    cover?(): void;
    /** The page over it closed: show it again, and go on. */
    reveal?(): void;
    /** It is the screen in front, the one that takes input. */
    activate?(): void;
    /** Another screen is in front of it now. */
    deactivate?(): void;
    /** It has closed: let go of what it made. */
    close?(): void;
}
/** What a screen is given when it is made: its parameters, how it closes itself, and whether it is covered. */
export interface UiScreenContext<P = undefined, R = undefined> {
    readonly params: P;
    /** Closes this screen, giving `result` to whoever opened it. */
    close(result?: R): void;
    /** Aborted when this screen closes: hand it to what the screen starts, such as a request. */
    readonly signal: CancellationSignal;
    /** Whether a full-screen page is over it now. */
    readonly covered: boolean;
    /** Whether it is the screen in front now. */
    readonly active: boolean;
}
/** A kind of screen: its name, its layer, what the back key does on it, and how it is made. */
export interface UiScreenDefinition<P = undefined, R = undefined> {
    /** A name for the screen, unique in a stack: letters, digits, `.`, `-` and `_`. */
    readonly id: string;
    readonly layer: UiScreenLayer;
    /** For a page: whether it hides the pages under it. True unless false is given. */
    readonly fullScreen?: boolean;
    /** What the back key does while it is in front: close it (the default), nothing, or what the function does. */
    readonly back?: 'close' | 'none' | (() => void);
    /**
     * Makes the screen. It may return a promise: the screen opens when it settles. With `calls: 'in-turn'` nothing else
     * is done meanwhile, so it must not await a call on the same stack.
     */
    open(context: UiScreenContext<P, R>): UiScreenHandle | void | Promise<UiScreenHandle | void>;
}
/**
 * A screen stack to make: how many screens it holds, and who is told of failures nothing else is told of. `calls` says
 * when a call takes effect.
 */
export interface UiScreenStackOptions {
    /** How many screens may be open or waiting at once: 32 unless given, at most 256. */
    readonly maxScreens?: number;
    /**
     * Told of the failures no promise is given: a handle's while a screen opens, those after the first of a change, and
     * a listener's. Without it, or when it throws, they are told to the page.
     */
    readonly onError?: (cause: unknown) => void;
    /**
     * When a call takes effect, `'at-once'` unless given. With `'at-once'`, in the order the calls are made, never
     * waiting for a screen's own `open`: a screen being made holds its place and is shown when its `open` settles, and
     * one closed while it is made is never shown. With `'in-turn'`, the order of 7.2, after the calls before it are
     * done, a screen still being made included: a screen's `open` must not await a call on the same stack, and one whose
     * `open` never settles holds every later call. There a call that closes the modal settles once the next waiting
     * modal that can be made is shown, or none is left waiting, and listeners are told of a modal that failed to be made
     * at that point too.
     */
    readonly calls?: 'in-turn' | 'at-once';
}
/** The stack as it is now, by the screens' ids. */
export interface UiScreenStackSnapshot {
    readonly state: 'open' | 'closed';
    /** Pages from the bottom up, popups from the bottom up, the modal shown and those waiting their turn. */
    readonly pages: readonly string[];
    readonly popups: readonly string[];
    readonly modal: string | undefined;
    readonly waiting: readonly string[];
    /** The screen in front, which takes input; undefined when none is open. */
    readonly active: string | undefined;
    /** The pages a full-screen page above hides. */
    readonly covered: readonly string[];
}
/**
 * Pages, popups and modals, opened and closed by calls that take effect at once, in the order they are made, or with
 * `calls: 'in-turn'` each after the calls before it.
 */
export interface UiScreenStack {
    /**
     * Opens a screen with its parameters: in its place at once, shown when its `open` settles, or with
     * `calls: 'in-turn'` after what was asked before is done. The promise settles when it closes:
     * with what it gave to `close`, or undefined. Opening a screen that is open, or opening, with equal parameters gives
     * the same promise; with other parameters it is refused.
     */
    open<P, R>(screen: UiScreenDefinition<P, R>, params?: P): Promise<R | undefined>;
    /** Closes a screen, giving `result` to whoever opened it. A screen not open when this is called is left alone. */
    close<R>(screen: UiScreenDefinition<never, R> | UiScreenDefinition<any, R>, result?: R): Promise<void>;
    /** Closes the page on top, if any, and opens `screen` as a page in its place. */
    replace<P, R>(screen: UiScreenDefinition<P, R>, params?: P): Promise<R | undefined>;
    /**
     * What the back key does: to the screen in front, what its `back` says. A page with nothing over it and no page
     * under it is not closed. True when something was done.
     */
    back(): Promise<boolean>;
    /** Closes every screen over `screen`, which stays. */
    popTo(screen: UiScreenDefinition<any, any>): Promise<void>;
    /** Closes every screen of a layer, or of all of them, waiting modals too. */
    closeAll(layer?: UiScreenLayer): Promise<void>;
    /** Whether a screen is open, opening or waiting. */
    isOpen(screen: UiScreenDefinition<any, any>): boolean;
    /** The screen in front, or undefined. */
    readonly active: UiScreenDefinition<any, any> | undefined;
    snapshot(): UiScreenStackSnapshot;
    /**
     * Calls `listener` with the stack after each change to the snapshot, and only then. With `calls: 'in-turn'` it is
     * called where 7.2 called it instead: after a screen is shown or fails to be made; after `closeAll`, `dispose()`, a
     * screen's own close and `popTo` of a shown screen, even when they close nothing; after a `close`, back key or
     * `replace` that closes a screen; and again once `dispose()` has closed the stack, but not when a modal joins the
     * queue or leaves it to be made. Returns its removal.
     */
    onChange(listener: (snapshot: UiScreenStackSnapshot) => void): () => void;
    /** Closes every screen. From this call on, what is asked is refused; a second call gives the same promise. */
    dispose(): Promise<void>;
}
/**
 * Makes a screen stack. No call that changes it waits for a screen's own `open`: a screen being made holds its place,
 * and one closed while it is made is never shown. With `calls: 'in-turn'`, the order of 7.2, each call waits for the
 * ones before, so a screen opened from a button while another is being made opens after it. Screens are told, in this
 * order: when one opens, `show`, then `cover` on the
 * pages it hides, then `deactivate` on the screen that was in front and `activate` on the new one; when one closes,
 * `deactivate` if it was in front, `hide`, `close`, then `reveal` and `activate` on what is in front after it.
 */
export function createUiScreenStack(options?: UiScreenStackOptions): UiScreenStack;
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/gameViewRuntime.d.ts' {
import { prepareConfirmCopy, planConfirmLayout } from '__egret_types_egret2d__/packages/engine/dist/ui/gameViewConfirm.d.ts';
import { checkView, planView, createBadges, createRequest, formatCompact, keyCap } from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
import { createPlayViewSession, pointerTapActivation, semanticTapActivation, directViewActivation, viewTapActivation, rectanglePolygon, polygonBounds, intersectClipPolygons, clippedDisplayRect, createPlayViewScrolls } from '__egret_types_egret2d__/packages/engine/dist/ui/viewSession.d.ts';
/** Stable grouped runtime seam for browser adapters using the existing UI entry.
 * Raw ESM games need no new import-map keys to keep using Play or its old view API.
 * The optional view entries retain the same function and object identities.
 */
export const gameViewRuntime: Readonly<{
    DEFAULT_VIEW_SKIN: import("__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts").ViewSkin;
    TABLET_SHORT_SIDE: 600;
    checkView: typeof checkView;
    planView: typeof planView;
    createBadges: typeof createBadges;
    createRequest: typeof createRequest;
    formatCompact: typeof formatCompact;
    keyCap: typeof keyCap;
    createPlayViewSession: typeof createPlayViewSession;
    pointerTapActivation: typeof pointerTapActivation;
    semanticTapActivation: typeof semanticTapActivation;
    directViewActivation: typeof directViewActivation;
    viewTapActivation: typeof viewTapActivation;
    rectanglePolygon: typeof rectanglePolygon;
    polygonBounds: typeof polygonBounds;
    intersectClipPolygons: typeof intersectClipPolygons;
    clippedDisplayRect: typeof clippedDisplayRect;
    createPlayViewScrolls: typeof createPlayViewScrolls;
    prepareConfirmCopy: typeof prepareConfirmCopy;
    planConfirmLayout: typeof planConfirmLayout;
}>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/gameViewConfirm.d.ts' {
import type { ViewDescription, ViewSkin } from '__egret_types_egret2d__/packages/engine/dist/ui/gameView.d.ts';
interface ConfirmSpace {
    readonly width: number;
    readonly height: number;
    readonly cssScale: number;
}
export interface ConfirmCopy {
    readonly message: string;
    readonly title?: string;
    readonly yes: string;
    readonly no: string;
    readonly skin?: Partial<ViewSkin>;
    readonly noColor: number;
}
type Measure = (words: string, size: number, bold: boolean) => number;
type Graphemes = (words: string) => readonly string[];
/** Snapshot all copy and theme fields at the point confirm is called, before it takes a turn in the queue. */
export function prepareConfirmCopy(message: unknown, options: unknown): ConfirmCopy;
/** A confirm uses view-local safe space; only the touch minimum is converted from CSS pixels. */
export function planConfirmLayout(copy: ConfirmCopy, screen: ConfirmSpace, measure: Measure, segment?: Graphemes): ViewDescription;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/editing.d.ts' {
export { createUiTextEditor } from '__egret_types_egret2d__/packages/engine/dist/ui/textEditor.d.ts';
export type { UiTextEditor, UiTextEditorOptions, UiTextEditorStyle, UiTextEditorStyleInput, UiTextEditorFontSet, UiTextEditorChange, UiTextEditorTarget, UiTextEditorSnapshot, UiTextEditorSetOptions, TextEditSelection } from '__egret_types_egret2d__/packages/engine/dist/ui/textEditorTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/textEditor.d.ts' {
import type { TextEditState, TextEditSession, TextEditSample, TextEditResult } from '__egret_types_egret2d__/packages/runtime/dist/ui/editing.d.ts';
import type { ParagraphTextGeometry } from '__egret_types_egret2d__/packages/runtime/dist/paragraph/index.d.ts';
import type { UiRootAccess } from '__egret_types_egret2d__/packages/engine/dist/internal/uiRootState.d.ts';
import type { UiRoot } from '__egret_types_egret2d__/packages/engine/dist/ui/types.d.ts';
import type { UiTextEditor, UiTextEditorOptions, UiTextEditorStyle, UiTextEditorStyleInput, UiTextEditorTarget } from '__egret_types_egret2d__/packages/engine/dist/ui/textEditorTypes.d.ts';
export interface EditorLogicalBox {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
export interface EditorPresentation {
    readonly contentRevision: number;
    readonly source: string;
    readonly style: UiTextEditorStyle;
    readonly geometry: ParagraphTextGeometry | undefined;
    readonly box: EditorLogicalBox;
    readonly clip: EditorLogicalBox;
    readonly scaleX: number;
    readonly scaleY: number;
    readonly localWidth: number;
    readonly localHeight: number;
    readonly rowVisible: boolean;
}
interface HostHooks {
    changed(): void;
    dispose(): void;
    viewRetired(): void;
}
export interface TextEditorHostPort {
    readonly engine: object;
    readonly mode: UiTextEditor['mode'];
    readonly maxLength: number;
    snapshot(): ReturnType<TextEditState['snapshot']>;
    contentRevision(): number;
    style(): UiTextEditorStyle;
    begin(): TextEditSession;
    observe(session: TextEditSession, revision: number, sample: TextEditSample): TextEditResult;
    compositionStart(session: TextEditSession, revision: number): boolean;
    compositionUpdate(session: TextEditSession, revision: number, sample: TextEditSample): boolean;
    compositionEnd(session: TextEditSession, revision: number, sample: TextEditSample): TextEditResult;
    end(session: TextEditSession, revision: number, how: 'commit' | 'cancel', sample?: TextEditSample): TextEditResult;
    root(root: UiRoot): UiRootAccess;
    presentation(root: UiRootAccess, target: UiTextEditorTarget): EditorPresentation | undefined;
    showNative(value: boolean): void;
    setStyle(style: UiTextEditorStyleInput): void;
    release(): void;
}
/** Browser-only package alias; the public UI entry never exposes native session operations. */
export function bindTextEditorHost(editor: UiTextEditor, hooks: HostHooks): TextEditorHostPort;
/** A text editor drawn by the engine, its text and selection kept by the platform's text input. */
export function createUiTextEditor(options: UiTextEditorOptions): UiTextEditor;
export { requireUiEngine as requireEditorEngine } from '__egret_types_egret2d__/packages/engine/dist/internal/uiFactoryState.d.ts';
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ui/editing.d.ts' {
export { createTextEditState } from '__egret_types_egret2d__/packages/runtime/dist/ui/textEditState.d.ts';
export type { TextEditSelection, TextEditSample, TextEditSession, TextEditSnapshot, TextEditResult, TextEditStateOptions, TextEditState } from '__egret_types_egret2d__/packages/runtime/dist/ui/textEditTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ui/textEditState.d.ts' {
import type { TextEditState, TextEditStateOptions } from '__egret_types_egret2d__/packages/runtime/dist/ui/textEditTypes.d.ts';
/** One committed value, one provisional composition and one opaque activation. No history or host globals. */
export function createTextEditState(options: TextEditStateOptions): TextEditState;
}
declare module '__egret_types_egret2d__/packages/runtime/dist/ui/textEditTypes.d.ts' {
/** Source offsets are UTF-16, never glyph indices or guessed advance widths. */
export interface TextEditSelection {
    readonly anchor: number;
    readonly focus: number;
    readonly affinity?: 'upstream' | 'downstream';
}
export interface TextEditSample {
    readonly value: string;
    readonly selection: TextEditSelection;
}
const sessionBrand: unique symbol;
export interface TextEditSession {
    readonly [sessionBrand]: true;
}
export interface TextEditSnapshot {
    readonly state: 'idle' | 'editing' | 'composing' | 'closed';
    readonly revision: number;
    readonly value: string;
    readonly selection: Required<TextEditSelection>;
    readonly session: TextEditSession | undefined;
    readonly draft: TextEditSample | undefined;
}
export type TextEditResult = 'changed' | 'unchanged' | 'stale';
export interface TextEditStateOptions {
    readonly mode: 'single-line' | 'multiline';
    readonly value?: string;
    readonly selection?: TextEditSelection;
    /** At most the existing paragraph profile's 8192 UTF-16 units. */
    readonly maxLength?: number;
}
/** Pure bounded state. The host owns actual composition, selection and undo. */
export interface TextEditState {
    readonly mode: TextEditStateOptions['mode'];
    readonly maxLength: number;
    snapshot(): TextEditSnapshot;
    setValue(value: string, selection?: TextEditSelection, expectedRevision?: number, cancelComposition?: boolean): TextEditResult;
    setSelection(selection: TextEditSelection, expectedRevision?: number): TextEditResult;
    begin(): TextEditSession;
    observe(session: TextEditSession, expectedRevision: number, sample: TextEditSample): TextEditResult;
    beginComposition(session: TextEditSession, expectedRevision: number): boolean;
    updateComposition(session: TextEditSession, expectedRevision: number, sample: TextEditSample): boolean;
    endComposition(session: TextEditSession, expectedRevision: number, sample: TextEditSample): TextEditResult;
    /** Cancel drops provisional composition, retaining ordinary committed edits. */
    end(session: TextEditSession, expectedRevision: number, mode: 'commit' | 'cancel', sample?: TextEditSample): TextEditResult;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/internal/uiRootState.d.ts' {
import type { DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { UiRoot, UiSnapshot, RowRetention } from '__egret_types_egret2d__/packages/engine/dist/ui/types.d.ts';
import type { PointerInput } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
import type { KeyboardInput } from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
export type UiRootTarget = Readonly<{
    kind: 'leaf';
    id: string;
}> | Readonly<{
    kind: 'row';
    listId: string;
    key: string;
}>;
export interface UiRootContent {
    readonly content: DisplayObjectContainer;
    readonly visible: boolean;
    readonly bindingGeneration?: number;
    readonly contentVersion?: number;
}
export interface UiRootLayerPresentation {
    readonly x: number;
    readonly y: number;
    readonly visible: boolean;
    readonly pointerEnabled: boolean;
    readonly keyboardEnabled: boolean;
    readonly index?: number;
}
export interface UiRootLayerState {
    readonly snapshot: UiSnapshot;
    readonly ready: boolean;
    readonly mutable: boolean;
    readonly lifetimeOpen: boolean;
    readonly visible: boolean;
    readonly pointerEnabled: boolean;
    readonly keyboardEnabled: boolean;
    readonly input: PointerInput | undefined;
    readonly keyboard: KeyboardInput | undefined;
}
interface RootPort {
    readonly wrapper: DisplayObjectContainer;
    state(): 'open' | 'closed';
    snapshot(): UiSnapshot;
    lookup(target: UiRootTarget): UiRootContent | undefined;
    retain(listId: string, key: string): RowRetention;
    layerState(): UiRootLayerState;
    presentLayer(value: UiRootLayerPresentation): void;
    releaseLayer(visible: boolean): void;
    layerOwnership(active: boolean): void;
    anchor(target: UiRootTarget): Readonly<{
        x: number;
        y: number;
        width: number;
        height: number;
    }> | undefined;
}
export interface UiRootAccess extends RootPort {
    onClose(callback: () => void): () => void;
    onInteractionChange(callback: (active: boolean, policy: 'commit' | 'cancel') => void): () => void;
    notifyInteraction(policy: 'commit' | 'cancel'): readonly unknown[];
    claimLayer(owner: object, dismiss: () => boolean): () => void;
    editorInteractive(): boolean;
    requestDismiss(): boolean;
}
/** The genuine root installs all ports once; structural copies grant no authority. */
export function registerUiRoot(root: UiRoot, engine: object, port: RootPort): () => readonly unknown[];
export function requireUiRoot(root: unknown, engine: object): UiRootAccess;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/ui/textEditorTypes.d.ts' {
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { TextEditSelection, TextEditSnapshot } from '__egret_types_egret2d__/packages/runtime/dist/ui/editing.d.ts';
import type { ParagraphCache, ParagraphTextGeometry } from '__egret_types_egret2d__/packages/runtime/dist/paragraph/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { UiLeafContent, UiLeafPrepareContext, RowBinding, UiRoot } from '__egret_types_egret2d__/packages/engine/dist/ui/types.d.ts';
/** How a text editor's text looks: its fonts and size, line height, locale and direction, colors and alignment. */
export interface UiTextEditorStyle {
    readonly fontSet: string;
    readonly fontFamilies: readonly string[];
    readonly fontSize: number;
    readonly lineHeight?: number;
    readonly locale: string;
    readonly direction: 'ltr' | 'rtl';
    readonly fillColor: number;
    readonly backgroundColor?: number;
    readonly textAlign?: 'left' | 'right' | 'center' | 'start' | 'end';
}
/** Fonts for an editor as a font provider gives them, such as a set of `createBrowserEditorFontProvider`. */
export interface UiTextEditorFontSet {
    /** The key of the paragraph font set. */
    readonly key: string;
    readonly fontFamilies: readonly string[];
}
/**
 * A style to give an editor: as its style, but `fontSet` may be the font set itself, whose key is taken, and whose
 * families are taken unless `fontFamilies` is given. With a key alone, `fontFamilies` is needed.
 */
export interface UiTextEditorStyleInput extends Omit<UiTextEditorStyle, 'fontSet' | 'fontFamilies'> {
    readonly fontSet: string | UiTextEditorFontSet;
    readonly fontFamilies?: readonly string[];
}
/** A change to a text editor's content or selection, and what made it. */
export interface UiTextEditorChange {
    readonly kind: 'value' | 'style';
    readonly source: 'native' | 'programmatic';
    readonly revision: number;
    readonly contentRevision: number;
    readonly value: string;
    readonly selection: Required<TextEditSelection>;
}
/** A text editor to make: its engine, scope and cache, its mode, value and limits, its style and size, and what it calls. */
export interface UiTextEditorOptions {
    readonly engine: Engine;
    readonly scope: Scope;
    readonly cache: ParagraphCache;
    readonly mode: 'single-line' | 'multiline';
    readonly value?: string;
    readonly selection?: TextEditSelection;
    readonly maxLength?: number;
    readonly style: UiTextEditorStyleInput;
    readonly padding?: number;
    /** Minimum inner content height, independent from natural paragraph metrics. */
    readonly minHeight?: number;
    /** Readonly display limit; the native control still edits the complete source. */
    readonly visibleLines?: number;
    /** Stage a new existing UI tree/source revision; never run another frame loop. */
    readonly onChange?: (change: UiTextEditorChange) => void;
}
/** What a text editor is drawn in: a leaf of the tree, or a row of a list. */
export type UiTextEditorTarget = Readonly<{
    kind: 'leaf';
    id: string;
}> | Readonly<{
    kind: 'row';
    listId: string;
    key: string;
}>;
/** A text editor as it is now: its content revision, style, and whether the native editor shows. */
export interface UiTextEditorSnapshot extends Omit<TextEditSnapshot, 'session'> {
    readonly contentRevision: number;
    readonly style: UiTextEditorStyle;
    readonly nativeVisible: boolean;
    readonly livePresentations: number;
}
/** How a value is set: the selection after it, the revision it expects, and whether a composition is cancelled. */
export interface UiTextEditorSetOptions {
    readonly selection?: TextEditSelection;
    readonly expectedRevision?: number;
    readonly cancelComposition?: boolean;
}
const editorBrand: unique symbol;
/** A text editor: its content, the calls that set its value, selection and style, and the geometry of its text. */
export interface UiTextEditor {
    readonly [editorBrand]: true;
    readonly mode: UiTextEditorOptions['mode'];
    readonly maxLength: number;
    readonly content: UiLeafContent;
    /** A virtual source may use the same preparation through its RowBindContext. */
    prepare(context: UiLeafPrepareContext): Promise<RowBinding>;
    snapshot(): UiTextEditorSnapshot;
    setValue(value: string, options?: UiTextEditorSetOptions): void;
    setSelection(selection: TextEditSelection, expectedRevision?: number): void;
    setStyle(style: UiTextEditorStyleInput): void;
    /** This is the actual committed readonly source geometry, possibly preceding pending text. */
    getTextGeometry(root: UiRoot, target: UiTextEditorTarget): ParagraphTextGeometry | undefined;
    dispose(): void;
}
export type { TextEditSelection } from '__egret_types_egret2d__/packages/runtime/dist/ui/editing.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/internal/uiFactoryState.d.ts' {
import { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Stage, DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { CancellationSignal, Diagnostic, ScopeValue } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { createUiDisplayOperations, UiDisplayOperations } from '__egret_types_egret2d__/packages/runtime/dist/ui/index.d.ts';
import type { PointerInputEvents, PointerRouterState } from '__egret_types_egret2d__/packages/engine/dist/input/pointerInputTypes.d.ts';
import type { KeyboardInput } from '__egret_types_egret2d__/packages/engine/dist/input/keyboardInputTypes.d.ts';
export interface UiScopePort {
    readonly scope: Scope;
    readonly signal: CancellationSignal;
    assertOpen(): void;
    use(value: ScopeValue): void;
    dispose(): void;
    add(listener: () => void): void;
    remove(listener: () => void): void;
}
export interface UiInputPort {
    readonly events: PointerInputEvents;
    state(): PointerRouterState;
    activeContacts(): number;
    sync(): void;
}
export interface UiKeyboardScope {
    setRoots(roots: readonly DisplayObjectContainer[] | undefined): void;
    /** Default layer focus is programmatic, never a synthetic Tab gesture. */
    focusFirst(): void;
    release(): void;
}
export interface UiEnginePort {
    readonly stage: Stage;
    terminal(): boolean;
    keyboardScope(input: KeyboardInput, owner: object): UiKeyboardScope;
    assertOpen(): void;
    assertIdle(): void;
    /** Neither a frame is drawn nor input delivered now. */
    isIdle(): boolean;
    /** Refuses while a frame is drawn; input being delivered is allowed. */
    assertNotDrawing(): void;
    isEngineScope(value: unknown): value is Scope;
    createScope(): Scope;
    scope(value: unknown): UiScopePort;
    display(factory: typeof createUiDisplayOperations): UiDisplayOperations;
    requireInput(value: unknown): UiInputPort;
    requireKeyboard(value: unknown): KeyboardInput;
    onClose(callback: () => void): () => void;
}
interface UiAssembly {
    readonly stage: Stage;
    assertOpen(): void;
    isFrameBusy(): boolean;
    createScope(): Scope;
    report(diagnostic: Diagnostic): void;
    captureCleanup(cause: unknown): void;
}
export interface UiEngineOwner {
    registerScope(scope: Scope): void;
    deliver<T>(callback: () => T): T;
    close(): void;
}
/** Eager assembly captures authority; optional UI logic and numerical modules stay lazy. */
export function registerUiEngine(engine: object, assembly: UiAssembly): UiEngineOwner;
/** Genuine Engine and PointerInput facades are admitted by identity, never shape. */
export function requireUiEngine(engine: unknown): UiEnginePort;
export function captureUiInputDelivery(engine: object): UiEngineOwner['deliver'];
export function registerUiPointerInput(input: object, engine: object, port: UiInputPort): void;
/**
 * The open Engine a genuine pointer input was made for, so that a control of the UI entry can move on that Engine's
 * clock, as a scroll view glides after a pan. Undefined for anything else, and once the Engine has closed.
 */
export function uiInputEngine(input: unknown): object | undefined;
/** Register only an authentic channel assembled against this Engine. */
export function registerUiKeyboardInput(input: KeyboardInput, engine: object, claim: (owner: object) => UiKeyboardScope): void;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/video.d.ts' {
/** Optional video: the pictures of a source shown as a display object, each new one leased as a texture. */
export { createVideo } from '__egret_types_egret2d__/packages/engine/dist/video/videoPlayer.d.ts';
export type { Video, VideoFrame, VideoOptions, VideoSnapshot, VideoSource, VideoSourceState, VideoState } from '__egret_types_egret2d__/packages/engine/dist/video/videoTypes.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/video/videoPlayer.d.ts' {
import type { Video, VideoOptions } from '__egret_types_egret2d__/packages/engine/dist/video/videoTypes.d.ts';
/** A video as a display object: each new picture its source gives becomes, through the Engine's assets, the texture of one Bitmap. */
export function createVideo(options: VideoOptions): Video;
}
declare module '__egret_types_egret2d__/packages/engine/dist/video/videoTypes.d.ts' {
import type { AssetManager, DisplayObjectContainer } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { ImageData2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
/** Where a source is: still opening, able to show a frame, playing, paused, at its end, or unable to play. */
export type VideoSourceState = 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'failed';
/** Whether a video is loading, ready, playing, paused, ended, failed or closed. */
export type VideoState = VideoSourceState | 'closed';
/** One picture of a video, the time of the video it shows. */
export interface VideoFrame {
    readonly image: ImageData2D;
    readonly time: number;
}
/**
 * What a video player reads its pictures from and is driven through. The browser video entry makes one from a video
 * element of the page; a game or a test may give its own.
 */
export interface VideoSource {
    readonly state: VideoSourceState;
    /** The size of the pictures it gives, which is 0 by 0 until it knows. */
    readonly width: number;
    readonly height: number;
    /** Seconds; Infinity for a stream, NaN until it knows. */
    readonly duration: number;
    readonly currentTime: number;
    loop: boolean;
    muted: boolean;
    volume: number;
    /** The newest picture not yet read, or undefined when it has not changed since the last read. */
    readFrame(): VideoFrame | undefined;
    /** Resolves when it plays; rejects when the page does not let it, as a browser does with sound before a press. */
    play(): Promise<void>;
    pause(): void;
    seek(seconds: number): void;
    dispose(): void;
}
/** A video to show: the asset manager that leases its pictures, and its source. */
export interface VideoOptions {
    /** The Engine's assets, which lease each picture as a texture. */
    readonly assets: AssetManager;
    readonly source: VideoSource;
}
/** A video as it is now: its state, its pictures shown and skipped, and its times. */
export interface VideoSnapshot {
    readonly state: VideoState;
    /** Pictures shown since it was made. */
    readonly frames: number;
    /** Times a newer picture was waiting while the last was still being made a texture, and was taken next time instead. */
    readonly skipped: number;
    readonly currentTime: number;
    /** The time of the picture shown, or NaN before the first. */
    readonly shownTime: number;
}
/** A video shown as a display object: each new picture of its source becomes the texture of one Bitmap. */
export interface Video {
    readonly state: VideoState;
    /** Holds the Bitmap once there is a first picture. */
    readonly display: DisplayObjectContainer;
    readonly width: number;
    readonly height: number;
    readonly duration: number;
    readonly currentTime: number;
    loop: boolean;
    muted: boolean;
    volume: number;
    play(): Promise<void>;
    pause(): void;
    seek(seconds: number): void;
    /**
     * Shows the newest picture of the source, if there is one: call it once a frame. Resolves true when a new picture is
     * shown; false when there was none, or one is still being made a texture.
     */
    update(): Promise<boolean>;
    /** Called when the source reaches its end without looping. Returns a function that stops it. */
    onEnded(listener: () => void): () => void;
    snapshot(): VideoSnapshot;
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/background.d.ts' {
export { createBackgroundLayer } from '__egret_types_egret2d__/packages/engine/dist/web/background/layer.d.ts';
export { mountBackgroundPainter } from '__egret_types_egret2d__/packages/engine/dist/web/background/worker.d.ts';
export type { BackgroundAdapter, BackgroundLayer, BackgroundLayerOptions, BackgroundLayerStatus, BackgroundPainter, BackgroundPaintContext, BackgroundPatch, BackgroundTiming } from '__egret_types_egret2d__/packages/engine/dist/web/background/types.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/background/layer.d.ts' {
import type { BackgroundAdapter, BackgroundLayer, BackgroundLayerOptions } from '__egret_types_egret2d__/packages/engine/dist/web/background/types.d.ts';
/** Attach to one dedicated Canvas 2D context. Worker failure falls back to the same painter at full resolution. */
export function createBackgroundLayer<Input, Record>(ctx: CanvasRenderingContext2D, adapter: BackgroundAdapter<Input, Record>, { workerURL, budgetBytes, deadlineMs, warmTTL, host }?: BackgroundLayerOptions): BackgroundLayer<Input>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/background/types.d.ts' {
/** Backing pixels, including both old and new coverage of changed content. */
export interface BackgroundPatch {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}
/** Canvas 2D on the page or in a module worker. */
export type BackgroundPaintContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** A retained painter owns any decoder resources it creates. */
export interface BackgroundPainter<Record> {
    /** Update the entire retained image. Return null for no change, or the regions to transfer.
     * The first draw must be complete, including any transparent pixels. */
    draw(ctx: BackgroundPaintContext, record: Record): BackgroundPatch | readonly BackgroundPatch[] | null | undefined;
    /** Local resources or an old working surface being replaced. A terminated worker may not run JS cleanup. */
    dispose?(): void;
}
/** A projection on the page and a painter factory shared with the worker. */
export interface BackgroundAdapter<Input, Record> {
    /** Additional full-sized working surfaces held only on the worker. */
    readonly extraSurfaces?: number;
    /** Project every pixel-affecting input, including transforms and asset revisions, to plain JSON data. */
    capture(ctx: CanvasRenderingContext2D, input: Input): Record;
    create(inWorker: boolean): BackgroundPainter<Record> | Promise<BackgroundPainter<Record>>;
}
/** Limits and browser capabilities of one layer. */
export interface BackgroundLayerOptions {
    /** A trusted, same-origin module. Omit to use the local painter. */
    readonly workerURL?: string | URL | null;
    /** Retained surfaces and transferred pixels, excluding the front canvas and decoded assets. Default 80 MiB. */
    readonly budgetBytes?: number;
    /** Worker response or local initialization deadline. Default 15000 ms. */
    readonly deadlineMs?: number;
    /** Lifetime in milliseconds of one completed prediction. Default 5000. */
    readonly warmTTL?: number;
    /** Browser capabilities, resolved only when the layer is used. Defaults to globalThis. */
    readonly host?: Partial<Pick<typeof globalThis, 'Worker' | 'OffscreenCanvas' | 'createImageBitmap' | 'requestIdleCallback' | 'cancelIdleCallback'>>;
}
/** CPU milliseconds for a single delivery and the number of pixels it moved. */
export interface BackgroundTiming {
    readonly initMs: number;
    readonly paintMs: number;
    readonly snapshotMs: number;
    readonly transportMs: number;
    readonly pixels: number;
}
/** A detached snapshot of demand, speculative work, memory reservations and delivery times. */
export interface BackgroundLayerStatus {
    readonly mode: 'idle' | 'local' | 'worker' | 'disposed';
    readonly active: number;
    readonly requested: number;
    readonly presented: number;
    readonly pending: boolean;
    readonly hasPrediction: boolean;
    readonly reason: string;
    readonly requests: number;
    readonly coalesced: number;
    readonly hits: number;
    readonly promotions: number;
    readonly wasted: number;
    readonly pixels: number;
    readonly copiedPixels: number;
    readonly bytesReserved: number;
    readonly peakReserved: number;
    readonly last: (BackgroundTiming & {
        readonly id: number;
        readonly hit: boolean;
        readonly mode: BackgroundLayerStatus['mode'];
        readonly queueMs: number;
        readonly presentMs: number;
        /** Request to canvas commit. A cached hit excludes the work measured under lastWarm. */
        readonly readyMs: number;
    }) | null;
    readonly lastWarm: (BackgroundTiming & {
        readonly elapsedMs: number;
    }) | null;
}
/** One independently owned background layer with at most one queued replacement. */
export interface BackgroundLayer<Input> {
    /** Replace any uncommitted request. True when this request was presented. */
    paint(input: Input): Promise<boolean>;
    /** Speculate without updating the visible surface. Predictions can be cancelled, promoted or evicted. */
    prepare(input: Input): Promise<boolean>;
    /** Follow superseding visible requests until the latest one settles. */
    ready(): Promise<boolean>;
    status(): BackgroundLayerStatus;
    /** Release background work and cached pixels. The visible canvas remains owned by the caller. */
    trim(): void;
    dispose(): void;
}
export type Duration = Omit<BackgroundTiming, 'pixels' | 'transportMs'>;
export type Timing = Omit<BackgroundTiming, 'pixels'>;
export type Transfer = BackgroundPatch & {
    bitmap: ImageBitmap;
};
export type Delivery = {
    id: number;
    parts: Transfer[];
    cost: Duration;
    cancelled?: boolean;
    error?: string;
};
export interface Task<Record> {
    id: number;
    width: number;
    height: number;
    warm: boolean;
    record: Record;
    visible: number;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/background/worker.d.ts' {
import type { BackgroundAdapter } from '__egret_types_egret2d__/packages/engine/dist/web/background/types.d.ts';
/** Call once at the top level of a dedicated module worker. All painter code is statically imported by the game. */
export function mountBackgroundPainter<Record>(adapter: Pick<BackgroundAdapter<unknown, Record>, 'create'>): void;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/editing.d.ts' {
export { createBrowserTextEditor } from '__egret_types_egret2d__/packages/engine/dist/web/text/BrowserTextEditor.d.ts';
export type { BrowserTextEditor, BrowserTextEditorOptions, BrowserTextEditorSnapshot } from '__egret_types_egret2d__/packages/engine/dist/web/text/BrowserTextEditor.d.ts';
export { createBrowserEditorFontProvider } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/editorFonts.d.ts';
export type { BrowserEditorFontProvider, BrowserEditorFontProviderOptions, BrowserEditorFontSet, EditorParagraphFontLoader } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/editorFonts.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/text/BrowserTextEditor.d.ts' {
import type { KeyboardInput } from '__egret_types_egret2d__/packages/engine/dist/web/keyboard.d.ts';
import type { UiRoot } from '__egret_types_egret2d__/packages/engine/dist/ui/index.d.ts';
import type { UiTextEditor, UiTextEditorTarget } from '__egret_types_egret2d__/packages/engine/dist/ui/editing.d.ts';
import type { BrowserEditorFontSet } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/editorFonts.d.ts';
/** A browser text editor to make: its editor, root and target, its canvas, fonts and size, its label and keyboard, and what it calls. */
export interface BrowserTextEditorOptions {
    readonly editor: UiTextEditor;
    readonly root: UiRoot;
    readonly target: UiTextEditorTarget;
    readonly canvas: HTMLCanvasElement;
    readonly fonts: BrowserEditorFontSet;
    readonly logicalWidth: number;
    readonly logicalHeight: number;
    readonly label: string;
    readonly keyboard?: KeyboardInput;
    readonly zIndex?: number;
    readonly onError?: (cause: unknown) => void;
    /** Schedule the application's existing frame path when native/canvas visibility changes. */
    readonly onInvalidate?: () => void;
}
/** A browser text editor as it is now: its state, revisions, native element and font. */
export interface BrowserTextEditorSnapshot {
    readonly state: 'inactive' | 'editing' | 'composing' | 'settling' | 'closed';
    readonly interactive: boolean;
    readonly contentRevision: number;
    readonly layoutRevision: number;
    readonly nativeElement: boolean;
    readonly fontKey: string;
}
/** A UI text editor edited through a native element over the canvas: activate, finish or cancel editing. */
export interface BrowserTextEditor {
    /** Logical scene point uses the committed paragraph hit result, not character widths. */
    activate(point?: Readonly<{
        x: number;
        y: number;
    }>): void;
    finish(): void;
    cancel(): void;
    /** Call after every UI commit and before rendering the corresponding shared frame. */
    sync(viewport?: Readonly<{
        width: number;
        height: number;
    }>): void;
    setFontSet(fonts: BrowserEditorFontSet): void;
    /** Modal/surface owners suspend this adapter explicitly; resume never fabricates focus. */
    setInteractive(value: boolean): void;
    snapshot(): BrowserTextEditorSnapshot;
    dispose(): void;
}
/** One visible native editor over an authenticated committed UI binding. Importing performs no host work. */
export function createBrowserTextEditor(options: BrowserTextEditorOptions): BrowserTextEditor;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/paragraph/editorFonts.d.ts' {
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { FontContentLoader } from '__egret_types_egret2d__/packages/engine/dist/resources.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { ParagraphFontSet } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.d.ts';
/** Loads the paragraph fonts a text editor uses. */
export interface EditorParagraphFontLoader {
    load(scope: Scope, loader: FontContentLoader, roots: readonly string[]): Promise<ParagraphFontSet>;
}
/** An editor font provider to make: its engine and scope, its paragraph provider and deadline. */
export interface BrowserEditorFontProviderOptions {
    readonly engine: Engine;
    readonly scope: Scope;
    readonly paragraphProvider: EditorParagraphFontLoader;
    readonly deadlineMs?: number;
}
const fontSetBrand: unique symbol;
/** Fonts loaded for a text editor: its key, families and identities; dispose of it when done. */
export interface BrowserEditorFontSet {
    readonly [fontSetBrand]: true;
    /** The same key is consumed by the existing paragraph provider. */
    readonly key: string;
    readonly fontFamilies: readonly string[];
    readonly identities: readonly string[];
    readonly isDisposed: boolean;
    readonly closed: Promise<void>;
    dispose(): void;
}
/** Loads font sets for browser text editors. */
export interface BrowserEditorFontProvider {
    load(scope: Scope, loader: FontContentLoader, roots: readonly string[]): Promise<BrowserEditorFontSet>;
    getStatus(): Readonly<{
        closed: boolean;
        sets: number;
        fontBytes: number;
        pendingJobs: number;
        editorLeases: number;
    }>;
    /** Retire new demand; actual registration/source cleanup waits for native loads and editor leases. */
    close(): Promise<void>;
}
export interface EditorFontLease {
    readonly key: string;
    readonly document: Document;
    readonly isDisposed: boolean;
    families(names: readonly string[]): string;
    release(): void;
}
/** Private host admission: CSS aliases are never caller-provided or inferred from a family name. */
export function borrowEditorFonts(set: BrowserEditorFontSet, engine: object, retired: () => void): EditorFontLease;
export function assertEditorFonts(set: BrowserEditorFontSet, engine: object): void;
/** CSS registration is a consumer of existing immutable font resources, not another asset cache. */
export function createBrowserEditorFontProvider(options: BrowserEditorFontProviderOptions): BrowserEditorFontProvider;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.d.ts' {
import type { Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { FontContentLoader } from '__egret_types_egret2d__/packages/engine/dist/resources.d.ts';
import type { ParagraphProvider } from '__egret_types_egret2d__/packages/engine/dist/paragraph.d.ts';
import type { CanvasKitParagraphModule } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.d.ts';
/** A set of fonts loaded for paragraphs: its key and families; dispose of it when done. */
export interface ParagraphFontSet {
    readonly key: string;
    readonly fontFamilies: readonly string[];
    readonly isDisposed: boolean;
    /** Retires new demand immediately; native cleanup waits for in-flight shaping. */
    dispose(): void;
    readonly closed: Promise<void>;
}
/** Loads font sets for CanvasKit paragraphs. */
export interface CanvasKitFontSetProvider extends ParagraphProvider {
    load(scope: Scope, loader: FontContentLoader, roots: readonly string[]): Promise<ParagraphFontSet>;
    getStatus(): Readonly<{
        closed: boolean;
        sets: number;
        fontBytes: number;
        pendingJobs: number;
    }>;
    close(): Promise<void>;
}
/** A CanvasKit font set provider to make: its CanvasKit and build identity. */
export interface CanvasKitFontSetProviderOptions {
    readonly canvasKit: CanvasKitParagraphModule;
    readonly buildIdentity?: string;
}
/** A stable cache provider routes immutable generations; it never mutates a live native font table. */
export function createCanvasKitFontSetProvider(options: CanvasKitFontSetProviderOptions): CanvasKitFontSetProvider;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.d.ts' {
import type { NativeGeometryParagraph } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/canvasKitParagraphGeometry.d.ts';
import type { ParagraphProvider } from '__egret_types_egret2d__/packages/engine/dist/paragraph.d.ts';
interface NativeOwned {
    delete(): void;
}
export interface NativeTypeface extends NativeOwned {
}
interface NativeFontProvider extends NativeOwned {
    _registerFont(face: NativeTypeface, alias: number): void;
}
interface NativeLine {
    readonly left?: number;
    readonly startIndex: number;
    readonly endIndex: number;
    readonly baseline: number;
    readonly ascent: number;
    readonly descent: number;
    readonly height: number;
    readonly width: number;
}
interface NativeRun {
    readonly typeface: NativeTypeface;
    readonly size: number;
    readonly scaleX?: number;
    readonly offsets?: Uint32Array;
    readonly glyphs: Uint16Array;
    readonly positions: Float32Array;
}
interface NativeShapedLine {
    readonly runs: readonly NativeRun[];
}
interface NativeParagraph extends NativeOwned, NativeGeometryParagraph {
    layout(width: number): void;
    getLineMetrics(): readonly NativeLine[];
    getHeight(): number;
    getShapedLines(): readonly NativeShapedLine[];
    unresolvedCodepoints(): readonly number[];
    didExceedMaxLines?(): boolean;
    hasLineEllipsis?(index: number): boolean;
}
interface NativeBuilder extends NativeOwned {
    addText(text: string): void;
    build(): NativeParagraph | null;
    pushStyle?(style: object): void;
    pop?(): void;
}
interface NativeFont extends NativeOwned {
    setSubpixel(enabled: boolean): void;
    setHinting(hinting: unknown): void;
    setEdging(edging: unknown): void;
    getGlyphBounds(glyphs: Uint16Array): Float32Array;
}
interface NativeCanvas {
    clear(color: Float32Array): void;
    scale(x: number, y: number): void;
    translate(x: number, y: number): void;
    drawParagraph(paragraph: NativeParagraph, x: number, y: number): void;
    readPixels(x: number, y: number, info: {
        width: number;
        height: number;
        colorType: unknown;
        alphaType: unknown;
        colorSpace: unknown;
    }): Uint8Array | null;
}
interface NativeSurface {
    getCanvas(): NativeCanvas;
    flush(): void;
    dispose(): void;
}
/** Minimal host-injected CanvasKit port. The adapter performs no module loading. */
export interface CanvasKitParagraphModule {
    readonly Typeface: {
        MakeTypefaceFromData(bytes: Uint8Array): NativeTypeface | null;
        _MakeTypefaceFromData?(pointer: number, length: number): NativeTypeface | null;
    };
    readonly TypefaceFontProvider: {
        Make(): NativeFontProvider | null;
    };
    readonly ParagraphBuilder: {
        readonly prototype?: {
            readonly pushStyle?: unknown;
            readonly pop?: unknown;
        };
        MakeFromFontProvider(style: object, fonts: NativeFontProvider): NativeBuilder | null;
    };
    readonly ParagraphStyle: new (style: object) => object;
    readonly TextStyle?: new (style: object) => object;
    readonly Paragraph?: {
        readonly prototype: {
            readonly didExceedMaxLines?: unknown;
            readonly hasLineEllipsis?: unknown;
            readonly getGlyphInfoAt?: unknown;
            readonly getShapedLines?: unknown;
        };
    };
    readonly EgretParagraphLayoutVersion?: number;
    readonly Font: new (face: NativeTypeface, size: number, scaleX: number, skewX: number) => NativeFont;
    readonly TextDirection: {
        readonly LTR: unknown;
        readonly RTL: unknown;
    };
    readonly TextAlign: {
        readonly Left: unknown;
        readonly Right?: unknown;
        readonly Center?: unknown;
        readonly Justify?: unknown;
    };
    readonly FontHinting: {
        readonly Slight: unknown;
    };
    readonly FontEdging: {
        readonly AntiAlias: unknown;
    };
    readonly ColorType: {
        readonly RGBA_8888: unknown;
    };
    readonly AlphaType: {
        readonly Unpremul: unknown;
    };
    readonly ColorSpace: {
        readonly SRGB: unknown;
    };
    readonly TRANSPARENT: Float32Array;
    readonly HEAPU8: Uint8Array;
    Color4f(red: number, green: number, blue: number, alpha: number): Float32Array;
    MakeSurface(width: number, height: number): NativeSurface | null;
    _malloc(bytes: number): number;
    _free(pointer: number): void;
}
/** One font for CanvasKit paragraphs: its family, bytes and identity. */
export interface CanvasKitParagraphFont {
    readonly family: string;
    readonly data: Uint8Array;
    /** Caller-declared immutable font identity, preferably the original byte SHA-256. */
    readonly identity: string;
}
/** A CanvasKit paragraph provider to make: its CanvasKit, build identity and fonts. */
export interface CanvasKitParagraphProviderOptions {
    readonly canvasKit: CanvasKitParagraphModule;
    /** Host-declared build identity; omission identifies only this module instance. */
    readonly buildIdentity?: string;
    readonly fonts: readonly CanvasKitParagraphFont[];
}
/** Lays out and draws paragraphs with CanvasKit; dispose of it when done. */
export interface CanvasKitParagraphProvider extends ParagraphProvider {
    /** Explicitly retires this provider's font wrappers; caches borrow the provider. */
    dispose(): void;
}
/**
 * CPU raster adapter using standard CanvasKit paragraph APIs and explicit font bytes.
 * Hosts select a qualified native build; final-line and layout controls share its glyph plan.
 * No private qualification snapshot or its 1024-byte/16-line envelope is used.
 */
/** Internal capability port shared by fixed and generation-aware adapters. */
export function canvasKitParagraphCapabilities(ck: CanvasKitParagraphModule): Readonly<{
    styledRuns: boolean;
    textGeometry: boolean;
    textAlign: boolean;
    maxLines: boolean;
}>;
/** Lays out and draws paragraphs with CanvasKit and the fonts it is given. */
export function createCanvasKitParagraphProvider(options: CanvasKitParagraphProviderOptions): CanvasKitParagraphProvider;
/** Internal native ownership port; the public fixed-font API is unchanged. */
export interface NativeFontBorrow {
    readonly face: NativeTypeface;
    release(): void;
}
/** CanvasKit's raw binding takes ownership of the allocation, including a null decode result. */
export function decodeCanvasKitFont(ck: CanvasKitParagraphModule, data: Uint8Array): NativeTypeface | null;
export function createCanvasKitParagraphProviderOwned(options: CanvasKitParagraphProviderOptions, borrowFont?: (font: CanvasKitParagraphFont) => NativeFontBorrow): CanvasKitParagraphProvider;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/paragraph/canvasKitParagraphGeometry.d.ts' {
import type { ParagraphMetrics, ParagraphRequest, ParagraphTextGeometryData } from '__egret_types_egret2d__/packages/engine/dist/paragraph.d.ts';
export interface NativeGeometryLine {
    readonly startIndex: number;
    readonly endIndex: number;
    readonly left?: number;
    readonly width: number;
    readonly baseline: number;
    readonly ascent: number;
    readonly height: number;
}
export interface NativeGeometryParagraph {
    getGlyphInfoAt?(index: number): {
        readonly graphemeClusterTextRange: {
            readonly start: number;
            readonly end: number;
        };
        readonly graphemeLayoutBounds: readonly number[];
        readonly dir: unknown;
        readonly isEllipsis: boolean;
    } | null;
}
/** Copy standard native grapheme advances while the painted paragraph is alive. */
export function captureCanvasKitTextGeometry(paragraph: NativeGeometryParagraph, nativeLines: readonly NativeGeometryLine[], request: ParagraphRequest, metrics: ParagraphMetrics, layout: {
    readonly text: string;
    readonly boundaries: Uint32Array | undefined;
}, rtl: unknown, ltr: unknown, native: <T>(work: () => T) => T): ParagraphTextGeometryData;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/image.d.ts' {
/** Explicit browser image adapter; cold import performs no browser resource work. */
export { createBrowserTextureProvider } from '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserTextureProvider.d.ts';
export type { BrowserPngDecodeOptions, BrowserPngPorts, BrowserTextureProviderOptions, BrowserTextureProvider } from '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserTextureProvider.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserTextureProvider.d.ts' {
import { Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { AssetProvider, AssetRef, AssetLoadContext } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { ManifestPngOwner } from '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestByteSource.d.ts';
/** How the browser decodes a PNG: its orientation, alpha and color space conversion. */
export interface BrowserPngDecodeOptions {
    readonly imageOrientation: 'from-image';
    readonly premultiplyAlpha: 'none';
    readonly colorSpaceConversion: 'none';
}
/** How the browser decodes a PNG and makes a canvas, for PNG textures. */
export interface BrowserPngPorts {
    readonly decode: (blob: Blob, options: BrowserPngDecodeOptions) => Promise<ImageBitmap>;
    readonly createCanvas: () => HTMLCanvasElement;
}
/** A PNG texture provider to make: where it reads bytes from, and the ports it decodes with. */
export interface BrowserTextureProviderOptions {
    readonly readBytes: (ref: AssetRef<Texture>, context: AssetLoadContext) => Promise<Uint8Array<ArrayBuffer>>;
    readonly ports?: BrowserPngPorts;
}
/** Loads PNG textures in the browser; close it when done. */
export interface BrowserTextureProvider extends AssetProvider<Texture> {
    readonly profile: 'png-rgb-rgba8-browser-normalized-v1';
    readonly isClosed: boolean;
    close(): Promise<void>;
}
interface ManifestTextureProviderCounters {
    readonly jobs: number;
    readonly encodedCreditBytes: number;
    readonly ownedEncodedBytes: number;
    readonly blobLogicalBytes: number;
    readonly activeDecodes: number;
    readonly bitmapLogicalBytes: number;
    readonly rasterLogicalBytes: number;
    readonly readbackCpuBytes: number;
    readonly materializedCpuBytes: number;
    readonly quarantinedJobs: number;
    readonly unknownNativeObjects: number;
}
/** How many textures a manifest texture provider holds now and at most, and whether it was full. */
export interface ManifestTextureProviderStatus {
    readonly current: ManifestTextureProviderCounters;
    readonly highWater: ManifestTextureProviderCounters;
    readonly saturated: boolean;
}
/** A texture provider for a manifest's images, with its status. */
export interface ManifestTextureProvider extends BrowserTextureProvider {
    getStatus(): ManifestTextureProviderStatus;
}
/** Fixed private assembly options; no public lifecycle callbacks. */
export interface ManifestPngProviderOptions {
    readonly ports?: BrowserPngPorts;
}
/** Caller owns async close; managers own issued Textures and their final demand. */
export function createBrowserTextureProvider(options: BrowserTextureProviderOptions): BrowserTextureProvider;
/** Called only by the authenticated optional resource entry. */
export function createManifestPngTextureProvider(owner: ManifestPngOwner, options: ManifestPngProviderOptions): ManifestTextureProvider;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestByteSource.d.ts' {
import type { AdmittedResourceManifest, ResourceManifestEntry } from '__egret_types_egret2d__/packages/contracts/dist/resources/index.d.ts';
import type { CancellationSignal } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import { CancellationController, EgretError } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { AssetLoadContext, AssetRef } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { ManifestBinding } from '__egret_types_egret2d__/packages/engine/dist/assets/manifestResourceState.d.ts';
const MANIFEST_BYTE_SOURCE: unique symbol;
/** A manifest byte source to make: its profile, the URL it fetches from, its deadline and retries. */
export interface ManifestByteSourceOptions {
    /** Explicit SFNT-only admission; the original image/metadata limits stay unchanged. */
    readonly profile?: 'font-sfnt/1';
    readonly baseUrl: string;
    readonly deadlineMs?: number;
    readonly networkRetries?: 0 | 1;
}
interface ManifestByteSourceCounters {
    readonly jobs: number;
    readonly queuedNetwork: number;
    readonly queuedDecode: number;
    readonly retryWaiting: number;
    readonly activeNetwork: number;
    readonly activeDecode: number;
    readonly encodedCreditBytes: number;
    readonly ownedEncodedBytes: number;
    readonly borrowedChunkBytes: number;
    readonly quarantinedJobs: number;
}
/** How many reads a byte source has now and at most, and whether it was full. */
export interface ManifestByteSourceStatus {
    readonly current: ManifestByteSourceCounters;
    readonly highWater: ManifestByteSourceCounters;
    readonly saturated: boolean;
}
/** Reads a manifest's files over the network and checks their digests. */
export interface ManifestByteSource {
    readonly profile: 'manifest-sha256-browser-v1';
    readonly isClosed: boolean;
    readonly [MANIFEST_BYTE_SOURCE]: true;
    readBytes<T>(ref: AssetRef<T>, context: AssetLoadContext): Promise<Uint8Array<ArrayBuffer>>;
    getStatus(): ManifestByteSourceStatus;
    close(): Promise<void>;
}
type Operation = (...args: never[]) => unknown;
interface Deferred<T> {
    readonly promise: Promise<T>;
    readonly resolve: (value: T) => void;
    readonly reject: (cause: unknown) => void;
}
interface Transport {
    cancel: Operation | undefined;
    receiver: object | undefined;
    cancellation: Promise<unknown> | undefined;
    release: Operation | undefined;
    released: boolean;
}
/** Private concrete token. Only its owning source can create/admit it. */
export class ManifestPngJob {
    readonly owner: ManifestPngOwner;
    readonly entry: ResourceManifestEntry;
    readonly url: string;
    readonly end: number;
    readonly context: AssetLoadContext;
    readonly publication: Deferred<unknown>;
    readonly cleanup: unknown[];
    readonly aborter: AbortController;
    readonly nativeSignal: AbortSignal;
    readonly combined: CancellationController;
    readonly abortCombined: Operation;
    terminal: EgretError | undefined;
    actual: Promise<Uint8Array<ArrayBuffer>> | undefined;
    timer: unknown;
    signal: CancellationSignal;
    remove: Operation;
    listener: () => void;
    installing: boolean;
    listening: boolean;
    finished: boolean;
    reserved: number;
    network: boolean;
    networkUnsafe: boolean;
    decode: boolean;
    queuedNetwork: Deferred<void> | undefined;
    queuedDecode: Deferred<void> | undefined;
    waitingRetry: boolean;
    transport: Transport | undefined;
    bytes: Uint8Array<ArrayBuffer> | undefined;
    borrowedChunkBytes: number;
    delay: {
        handle: unknown;
        finish: () => void;
    } | undefined;
    constructor(owner: ManifestPngOwner, entry: ResourceManifestEntry, url: string, signal: CancellationSignal, remove: Operation, end: number, generation: number, taskId: number);
}
/** Concrete fixed owner; not exported from any public SDK entry. */
export class ManifestPngOwner {
    private readonly native;
    private readonly base;
    private readonly selected;
    private readonly jobs;
    private readonly networkQueue;
    private readonly decodeQueue;
    private networkCount;
    private decodeCount;
    private retryCount;
    private byteCount;
    private admissions;
    private closed;
    private pumping;
    private closeResult;
    private readonly inputLimit;
    private readonly byteLimit;
    private readonly deadlineMs;
    private readonly retries;
    private readonly highWater;
    private saturated;
    constructor(manifest: AdmittedResourceManifest, bindings: readonly ManifestBinding[], options: ManifestByteSourceOptions);
    private contained;
    private now;
    controller(): {
        controller: AbortController;
        signal: AbortSignal;
    };
    get isClosed(): boolean;
    private currentStatus;
    private sampleStatus;
    getStatus(): ManifestByteSourceStatus;
    begin(ref: unknown, context: AssetLoadContext): ManifestPngJob;
    private authentic;
    private checkpoint;
    private detach;
    cancel(job: ManifestPngJob, error: EgretError): void;
    private cancelBody;
    private pump;
    private waitingCount;
    private networkPermit;
    decode(job: ManifestPngJob): Promise<void>;
    decoded(job: ManifestPngJob): void;
    private transport;
    private waitRetry;
    readActual(job: ManifestPngJob): Promise<Uint8Array<ArrayBuffer>>;
    publish(job: ManifestPngJob, value: unknown): boolean;
    reject(job: ManifestPngJob, cause: unknown): void;
    publication<T>(job: ManifestPngJob): Promise<T>;
    finish(job: ManifestPngJob): void;
    private settleClose;
    close(): Promise<void>;
}
export function requireManifestByteSource(source: unknown): ManifestPngOwner;
/** Reads a manifest's files from a base URL, checking each one's length and SHA-256. */
export function createManifestByteSource(manifest: AdmittedResourceManifest, bindings: readonly ManifestBinding[], options: ManifestByteSourceOptions): ManifestByteSource;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/input.d.ts' {
/** Optional browser mouse input; importing the entry performs no DOM acquisition. */
export { createMouseInput } from '__egret_types_egret2d__/packages/engine/dist/web/input/MouseInput.d.ts';
export type { MouseInputOptions, MouseInput, MouseInputState, MouseInputEvents, MouseInputPayload, MouseInputCancelReason } from '__egret_types_egret2d__/packages/engine/dist/input/mouseInput.d.ts';
export { createBitmapButton } from '__egret_types_egret2d__/packages/engine/dist/input/mouseInput.d.ts';
export type { BitmapButton, BitmapButtonOptions, BitmapButtonState } from '__egret_types_egret2d__/packages/engine/dist/input/mouseInput.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/input/MouseInput.d.ts' {
import type { MouseInput, MouseInputOptions } from '__egret_types_egret2d__/packages/engine/dist/input/mouseInput.d.ts';
/**
 * Primary mouse activation for the admitted ordinary desktop Canvas layout profile.
 * @deprecated Kept for games that use it. New code takes touch, pen and every mouse button from the browser pointer
 * input (`createBrowserPointerInput` of `@egret/engine/web/pointer`, or the one `createBrowserGame` and `play` own) and
 * makes buttons with `createActionControl` of `@egret/engine/ui`.
 */
export function createMouseInput(options: MouseInputOptions): MouseInput;
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/mouseInput.d.ts' {
import { EgretError, Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { DisplayInputOperations, DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { CancellationSignal, Diagnostic, ScopeValue } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { MouseInput, MouseInputEvents, MouseInputOptions, MouseInputState } from '__egret_types_egret2d__/packages/engine/dist/input/mouseInputTypes.d.ts';
import type { BitmapButtonAssociation } from '__egret_types_egret2d__/packages/engine/dist/internal/mouseInputFactoryState.d.ts';
export type { MouseInputOptions, MouseInput, MouseInputState, MouseInputEvents, MouseInputPayload, MouseInputCancelReason } from '__egret_types_egret2d__/packages/engine/dist/input/mouseInputTypes.d.ts';
export { createBitmapButton } from '__egret_types_egret2d__/packages/engine/dist/input/bitmapButton.d.ts';
export type { BitmapButton, BitmapButtonOptions, BitmapButtonState } from '__egret_types_egret2d__/packages/engine/dist/input/bitmapButtonTypes.d.ts';
export type MouseInputNativeKind = 'down' | 'up' | 'cancel' | 'blur' | 'pagehide';
export type MouseInputNativeListener = (event?: unknown) => void;
export interface MouseInputPoint {
    readonly x: number;
    readonly y: number;
}
export interface MouseInputNativePair {
    readonly kind: MouseInputNativeKind;
    add(listener: MouseInputNativeListener): void;
    remove(listener: MouseInputNativeListener): void;
}
/** DOM-free assembly port; the optional browser adapter supplies genuine native operations. */
export interface MouseInputNativePorts {
    readonly pairs: readonly MouseInputNativePair[];
    pointer(event: unknown, kind: 'down' | 'up' | 'cancel', heldId: number | undefined): number | undefined;
    windowEvent(event: unknown, kind: 'blur' | 'pagehide'): boolean;
    point(event: unknown): MouseInputPoint;
}
export type MouseInputNativeFactory = (surface: object, width: number, height: number, assertLive: () => void) => MouseInputNativePorts;
interface ScopePorts {
    readonly scope: Scope;
    readonly signal: CancellationSignal;
    assertOpen(): void;
    use(value: ScopeValue): void;
    add(listener: MouseInputNativeListener): void;
    remove(listener: MouseInputNativeListener): void;
}
export interface MouseInputEnginePort {
    readonly surface: object;
    readonly operations: DisplayInputOperations;
    assertReady(): void;
    assertOpen(): void;
    markStarted(): void;
    scope(value: unknown): ScopePorts;
    report(diagnostic: Diagnostic): void;
    captureCleanup(cause: unknown): void;
    onClose(listener: () => void): () => void;
    addRecord(record: InputRecord): void;
    removeRecord(record: InputRecord): void;
}
export interface MouseInputOwner {
    registerScope(scope: Scope): void;
    close(): void;
}
export interface MouseInputAssembly {
    readonly surface: object;
    readonly operations: DisplayInputOperations;
    assertOpen(): void;
    report(diagnostic: Diagnostic): void;
    captureCleanup(cause: unknown): void;
}
/** Signal methods are captured per assembly, permitting transparent pre-assembly observation. */
export function createMouseInputOwner(engine: object, assembly: MouseInputAssembly): MouseInputOwner;
interface HeldPress {
    readonly target: DisplayObject;
    readonly id: number;
    readonly point: MouseInputPoint;
    beginAllowed: boolean;
    readonly token: object;
    readonly button: BitmapButtonAssociation | undefined;
}
interface AttemptedPair {
    readonly listener: MouseInputNativeListener;
    readonly add: (listener: MouseInputNativeListener) => void;
    readonly remove: (listener: MouseInputNativeListener) => void;
    inFlight: boolean;
    addSucceeded: boolean;
    removeAttempted: boolean;
    removeSucceeded: boolean;
}
interface InputRecord {
    state: MouseInputState;
    phase: 'acquiring' | 'ready' | 'retiring' | 'closed';
    busy: boolean;
    failureEpisode: boolean;
    failureCause: unknown;
    failureError: EgretError | undefined;
    owner: MouseInputEnginePort | undefined;
    scope: ScopePorts | undefined;
    native: MouseInputNativePorts | undefined;
    held: HeldPress | undefined;
    readonly events: MouseInputEvents;
    readonly buttons: Map<DisplayObject, BitmapButtonAssociation>;
    readonly maximum: number;
    readonly token: object;
    surface: object | undefined;
    pairs: AttemptedPair[];
    readonly cleanupErrors: unknown[];
    retirement: 'owner' | 'explicit' | 'native' | 'setup' | undefined;
    wasAcquiring: boolean;
}
/** The browser entry admits options before reading any DOM capabilities or installing listeners. */
export function createMouseInputWithNative(options: MouseInputOptions, nativeFactory: MouseInputNativeFactory): MouseInput;
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/mouseInputTypes.d.ts' {
import type { EventType, Scope } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
const MOUSE_INPUT: unique symbol;
/** Fixed logical dimensions; browser layout scaling does not change game coordinates. */
export interface MouseInputOptions {
    readonly engine: Engine;
    readonly scope: Scope;
    readonly width: number;
    readonly height: number;
    readonly maxNodes?: number;
}
/** Whether mouse input is idle, has a button pressed, or has closed. */
export type MouseInputState = 'idle' | 'pressed' | 'closed';
/** Why a press was cancelled. */
export type MouseInputCancelReason = 'pointercancel' | 'blur' | 'pagehide';
/** A mouse event: which pointer, where on the stage, what made it and which button. */
export interface MouseInputPayload {
    readonly pointerId: number;
    readonly globalX: number;
    readonly globalY: number;
    readonly pointerType: 'mouse';
    readonly button: 0;
}
/** The event types mouse input dispatches: begin, end, activate and cancel. */
export interface MouseInputEvents {
    readonly begin: EventType<MouseInputPayload>;
    readonly end: EventType<MouseInputPayload>;
    readonly activate: EventType<MouseInputPayload>;
    readonly cancel: EventType<MouseInputPayload & {
        readonly reason: MouseInputCancelReason;
    }>;
}
/** Scope-owned synchronous input. Obtain it from the optional browser entry. */
export interface MouseInput {
    readonly [MOUSE_INPUT]: true;
    readonly state: MouseInputState;
    readonly events: MouseInputEvents;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/internal/mouseInputFactoryState.d.ts' {
import { Bitmap, DisplayObject } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { AssetLease, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Rectangle2D, TextureRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { MouseInputEnginePort } from '__egret_types_egret2d__/packages/engine/dist/input/mouseInput.d.ts';
import type { MouseInputPayload } from '__egret_types_egret2d__/packages/engine/dist/input/mouseInputTypes.d.ts';
/** Assembly installs authority before publishing the genuine Engine. */
export function registerMouseInputEngine(engine: object, port: MouseInputEnginePort): void;
export function requireMouseInputEngine(engine: unknown): MouseInputEnginePort;
/** Successful Host startup is separate from ordinary open-state observation. */
export function markMouseInputEngineStarted(engine: object): void;
/** Eager Engine assembly records genuine Scope origin without retaining its Engine. */
export function registerMouseInputScope(scope: object, engine: object): void;
/** Button admission distinguishes foreign genuine Scope from an unregistered value. */
export function assertBitmapButtonScopeOrigin(scope: unknown, engine: object): void;
/** Native delivery alone owns these associations and their opaque gesture tokens. */
export interface BitmapButtonAssociation {
    readonly target: Bitmap;
    syncTerminal(): void;
    beforeBegin(token: object): void;
    beforeEnd(token: object): void;
    cancel(): void;
    afterActivate(token: object, payload: MouseInputPayload, eligible: () => boolean): void;
    finish(token: object): void;
    retire(): readonly unknown[];
}
export interface BitmapButtonInputPort {
    assertOpen(): void;
    add(association: BitmapButtonAssociation): void;
    remove(association: BitmapButtonAssociation): void;
}
/** Keep only an opaque origin token after input retirement, not its Engine. */
export function registerMouseInputInstance(input: object, engine: object, port: BitmapButtonInputPort): void;
export function requireBitmapButtonInput(input: unknown, engine: object): BitmapButtonInputPort;
/** Public accessors read original private slots despite later instance/prototype shadows. */
export const bitmapButtonOperations: Readonly<{
    lease(bitmap: Bitmap): AssetLease<Texture> | undefined;
    crop(bitmap: Bitmap): TextureRegion2D | undefined;
    hit(bitmap: Bitmap): Rectangle2D | undefined;
    touch(bitmap: Bitmap): boolean;
    disposed(bitmap: Bitmap): boolean;
    setLease(bitmap: Bitmap, lease: AssetLease<Texture> | undefined): void;
    setCrop(bitmap: Bitmap, crop: TextureRegion2D): void;
    setHit(bitmap: Bitmap, hit: Rectangle2D): void;
    setTouch(bitmap: Bitmap, enabled: boolean): void;
    dispose(bitmap: Bitmap): void;
    disposeDisplay(bitmap: Bitmap): void;
    invoke(callback: (payload: MouseInputPayload) => void, payload: MouseInputPayload): unknown;
}>;
const inputRuntimePrimitives: Readonly<{
    parent(target: DisplayObject): DisplayObject | undefined;
    visible(target: DisplayObject): boolean;
    disposed(target: DisplayObject): boolean;
}>;
/** Optional keyboard admission reuses getters captured before Engine publication. */
export function captureMouseInputRuntimePrimitives(): typeof inputRuntimePrimitives;
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/bitmapButton.d.ts' {
import type { BitmapButton, BitmapButtonOptions } from '__egret_types_egret2d__/packages/engine/dist/input/bitmapButtonTypes.d.ts';
/**
 * Share a genuine input; own only the new private sheet, Bitmap and facade.
 * @deprecated Kept for games that use it. New code makes a button with `createActionControl` of `@egret/engine/ui` on
 * any display object, and picks its up, pressed and disabled looks with `selectUiSkin`.
 */
export function createBitmapButton(options: BitmapButtonOptions): BitmapButton;
}
declare module '__egret_types_egret2d__/packages/engine/dist/input/bitmapButtonTypes.d.ts' {
import type { TextureRegion2D } from '__egret_types_egret2d__/packages/contracts/dist/index.d.ts';
import type { AssetLease, Bitmap, Scope, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/core/Engine.d.ts';
import type { MouseInput, MouseInputPayload } from '__egret_types_egret2d__/packages/engine/dist/input/mouseInputTypes.d.ts';
const BITMAP_BUTTON_BRAND: unique symbol;
/** Whether a bitmap button is up, pressed, disabled or disposed. */
export type BitmapButtonState = 'up' | 'pressed' | 'disabled' | 'disposed';
/** A bitmap button to make: its engine, scope and input, its skins, and what it does when activated. */
export interface BitmapButtonOptions {
    readonly engine: Engine;
    readonly scope: Scope;
    readonly input: MouseInput;
    readonly textureLease: AssetLease<Texture>;
    readonly skins: {
        readonly up: TextureRegion2D;
        readonly pressed: TextureRegion2D;
        readonly disabled: TextureRegion2D;
    };
    readonly enabled?: boolean;
    readonly onActivate: (payload: MouseInputPayload) => void;
}
/** A frozen exact-receiver facade; its accessor setter remains usable. */
export interface BitmapButton {
    readonly [BITMAP_BUTTON_BRAND]: void;
    readonly display: Bitmap;
    readonly state: BitmapButtonState;
    enabled: boolean;
    dispose(): void;
}
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/kit.d.ts' {
/** Browser parts a game builds on: pictures as textures, input from the page and touch controls, browser storage for saves (local storage and IndexedDB), asset bundles over HTTP with a cache, and a screen kept awake. Importing the entry performs no browser work. */
export { createBrowserImageTextureProvider, decodeBrowserImage, fitBrowserImageSize, sniffBrowserImageFormat, textureFromCanvas } from '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserImageTextures.d.ts';
export type { BrowserDecodedImage, BrowserImageCanvas, BrowserImageContext, BrowserImageFormat, BrowserImageOptions, BrowserImagePorts, BrowserImageSource, BrowserImageTextureProviderOptions } from '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserImageTextures.d.ts';
export { bindBrowserInputActions, browserSaveStorage, createTouchButton, createTouchStick } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserInputActions.d.ts';
export type { BrowserInputActions, BrowserInputActionsOptions, TouchControl, TouchStickOptions } from '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserInputActions.d.ts';
export { openBrowserAssetBundle } from '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserAssetBundle.d.ts';
export type { BrowserAssetBundle, BrowserAssetBundleOptions } from '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserAssetBundle.d.ts';
export { openBrowserBundleCache, openIndexedDBSaveStorage } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserStorage.d.ts';
export type { BundleCache, IndexedDBSaveStorage, IndexedDBSaveStorageOptions } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserStorage.d.ts';
export { browserLanguages, prefersReducedMotion, watchReducedMotion } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserPreferences.d.ts';
export { createBrowserWakeLock } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserWakeLock.d.ts';
export type { BrowserWakeLock, BrowserWakeLockOptions, BrowserWakeLockStatus } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserWakeLock.d.ts';
export { pickBrowserTextFile, downloadBrowserTextFile } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserFileExchange.d.ts';
export type { BrowserTextFile, BrowserTextFileOptions, BrowserTextDownloadOptions } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserFileExchange.d.ts';
export { createSkinUi, textRuns } from '__egret_types_egret2d__/packages/engine/dist/web/skin.d.ts';
export type { Skin, SkinAlign, SkinAmong, SkinArt, SkinBar, SkinBarLook, SkinBarOptions, SkinBarParts, SkinBox, SkinBoxOptions, SkinButton, SkinButtonLook, SkinButtonOptions, SkinButtonParts, SkinControls, SkinDigits, SkinDigitsLook, SkinDigitsOptions, SkinField, SkinFieldLook, SkinFieldOptions, SkinFontData, SkinGroup, SkinInput, SkinInputLook, SkinInputOptions, SkinInputParts, SkinLabel, SkinLabelLook, SkinLabelOptions, SkinLayout, SkinLength, SkinList, SkinListContent, SkinListLook, SkinListOptions, SkinListWork, SkinMeasureText, SkinMotion, SkinMotionStep, SkinMotionTrack, SkinNatural, SkinPages, SkinPagesLook, SkinPagesOptions, SkinPart, SkinPartOptions, SkinPicture, SkinPictureLook, SkinPictureOptions, SkinPlace, SkinPopup, SkinPopupMove, SkinPopupOptions, SkinPopupStyle, SkinPopups, SkinPressState, SkinRadio, SkinRadioOptions, SkinRangeLook, SkinRow, SkinRowParts, SkinScreenOptions, SkinScroll, SkinScrollBar, SkinScrollBarOptions, SkinScrollBarParts, SkinScrollLook, SkinScrollOptions, SkinScrollParts, SkinShape, SkinShapeLook, SkinShapeOptions, SkinSize, SkinSlice, SkinSlider, SkinSliderLook, SkinSliderOptions, SkinSliderParts, SkinTabs, SkinTabsOptions, SkinTextStyle, SkinToastOptions, SkinToasts, SkinToggle, SkinToggleLook, SkinToggleOptions, SkinTyping, SkinUi, SkinUiOptions, SkinWordOptions, TextRun } from '__egret_types_egret2d__/packages/engine/dist/web/skin.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserImageTextures.d.ts' {
import type { AssetLoadContext, AssetProvider, AssetRef, Texture } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
import type { Ktx2TextureOptions2D } from '__egret_types_egret2d__/packages/engine/dist/web/ktx2/BrowserKtx2.d.ts';
/** What `textureFromCanvas` and `decodeBrowserImage` can read pixels from. */
export type BrowserImageSource = HTMLCanvasElement | OffscreenCanvas | HTMLImageElement | ImageBitmap | {
    readonly width: number;
    readonly height: number;
};
/** The picture formats the browser route recognises by their first bytes. */
export type BrowserImageFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'avif';
/** How the browser makes a canvas and decodes an image, for image textures. */
export interface BrowserImagePorts {
    /** A fresh canvas of the given size with a 2D context that can be read back. */
    readonly createCanvas: (width: number, height: number) => BrowserImageCanvas;
    /** Decodes encoded bytes into something a 2D context can draw. */
    readonly decode: (bytes: Uint8Array<ArrayBuffer>, type: string) => Promise<BrowserDecodedImage>;
}
/** A canvas to draw a decoded image into. */
export interface BrowserImageCanvas {
    width: number;
    height: number;
    getContext(kind: '2d', options?: {
        willReadFrequently?: boolean;
    }): BrowserImageContext | null;
}
/** The drawing context of such a canvas: draw an image and read its pixels. */
export interface BrowserImageContext {
    drawImage(source: unknown, x: number, y: number, width: number, height: number): void;
    getImageData(x: number, y: number, width: number, height: number): {
        readonly data: Uint8ClampedArray;
    };
}
/** A decoded image: its source, size, and a call that releases it. */
export interface BrowserDecodedImage {
    readonly source: unknown;
    readonly width: number;
    readonly height: number;
    /** Frees what decoding held; called once the pixels are read. */
    readonly release?: () => void;
}
/** How images are decoded: the largest size accepted, the ports used, and how KTX2 pictures are transcoded. */
export interface BrowserImageOptions {
    /** Largest area kept, in pixels; larger pictures are scaled down. At most the 2D image limit. */
    readonly maxPixels?: number;
    /** Longest edge kept, in pixels. At most the 2D image limit. */
    readonly maxEdge?: number;
    /** Replaces the browser operations, for tests or other hosts. */
    readonly ports?: BrowserImagePorts;
    /**
     * The transcoder for KTX2 pictures, which are known by their first 12 bytes, and the block formats of the Host that
     * draws them. A KTX2 picture is refused with `KTX2_TRANSCODER_REQUIRED` without it. A KTX2 picture is not scaled:
     * `maxPixels` and `maxEdge` do not apply to it, and its texture has the picture's own size.
     */
    readonly ktx2?: Ktx2TextureOptions2D;
}
/** Where an image texture provider reads the bytes of each image from. */
export interface BrowserImageTextureProviderOptions extends BrowserImageOptions {
    /** Reads the encoded bytes a reference names. */
    readonly readBytes: (ref: AssetRef<Texture>, context: AssetLoadContext) => Promise<Uint8Array<ArrayBuffer>>;
}
/** The picture format the bytes start with, or undefined when they start like none of them. */
export function sniffBrowserImageFormat(bytes: Uint8Array): BrowserImageFormat | undefined;
/** The size a picture is read at: its own, or scaled down evenly to fit both limits. */
export function fitBrowserImageSize(width: number, height: number, options?: Pick<BrowserImageOptions, 'maxPixels' | 'maxEdge'>): {
    width: number;
    height: number;
};
/**
 * Reads a canvas, image or bitmap as a texture of straight RGBA bytes, scaled down when it is larger than
 * the limits. The source is not changed.
 */
export function textureFromCanvas(source: BrowserImageSource, options?: BrowserImageOptions): Texture;
/**
 * Decodes PNG, JPEG, WebP, GIF or AVIF bytes with the browser and returns a texture of them. KTX2 bytes are transcoded
 * with the `ktx2` option instead, and refused with `KTX2_TRANSCODER_REQUIRED` without it.
 */
export function decodeBrowserImage(bytes: Uint8Array<ArrayBuffer>, options?: BrowserImageOptions): Promise<Texture>;
/**
 * An asset provider that reads bytes with `readBytes` and decodes them with the browser, or KTX2 bytes with the
 * `ktx2` option, which is checked here. Register it for a texture asset type; disposing a texture releases it.
 */
export function createBrowserImageTextureProvider(options: BrowserImageTextureProviderOptions): AssetProvider<Texture>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/input/BrowserInputActions.d.ts' {
import type { InputActions } from '__egret_types_egret2d__/packages/engine/dist/kit.d.ts';
/** Where input actions read the browser: which element takes keys and pointers, whether gamepads count, and which keys pass through. */
export interface BrowserInputActionsOptions {
    /** Where keys are listened for; the window by default. */
    readonly keyTarget?: EventTarget;
    /** Where mouse buttons are listened for, such as the canvas; none by default. */
    readonly pointerTarget?: EventTarget;
    /** Read connected gamepads on each `poll()`. On by default. */
    readonly gamepads?: boolean;
    /** Keep the page from acting on bound keys (scrolling on Space and the arrows). On by default. */
    readonly preventDefault?: boolean;
    /** Keys that are passed on even when bound, such as F5 or F12. */
    readonly passKeys?: readonly string[];
    /**
     * Leave alone a key something before has already acted on, which says so by `preventDefault`. The game's keyboard input
     * does this for a key a focused control took — Space on a focused button, the arrows on a focused slider — so with
     * `true` that key does not also press an action. Off by default.
     */
    readonly skipPrevented?: boolean;
}
/** Input actions driven by the browser's keys, pointers and gamepads: poll them each frame. */
export interface BrowserInputActions {
    /** Reads the gamepads; call once a frame before the game reads its actions. */
    poll(): void;
    dispose(): void;
}
/** Listens to the page for the controls of `actions`. */
export function bindBrowserInputActions(actions: InputActions, options?: BrowserInputActionsOptions): BrowserInputActions;
/** A touch stick to put on the page: its binding, radius, the zone it appears in and its class. */
export interface TouchStickOptions {
    /** The binding the stick drives; `Touch:stick` by default. Put it in a vector action's `sticks`. */
    readonly binding?: string;
    /** Pixels from the centre to full tilt. Defaults to 56. */
    readonly radius?: number;
    /** Where a touch may start the stick: the left half of the element by default, or the whole of it. */
    readonly zone?: 'left' | 'right' | 'all';
    /** Class names of the base and the knob, which the stick creates inside the element. */
    readonly className?: string;
}
/** Touch controls on the page: their elements; dispose of them to take them off. */
export interface TouchControl {
    /** The elements the control made, to style. */
    readonly elements: readonly HTMLElement[];
    dispose(): void;
}
/**
 * A stick that appears where a finger lands in its zone of `element` and follows it. The element should cover
 * the screen area the stick works in, with `touch-action: none`.
 */
export function createTouchStick(element: HTMLElement, actions: InputActions, options?: TouchStickOptions): TouchControl;
/** Makes `element` an on-screen button that holds `binding` (such as `Touch:jump`) while a finger is on it. */
export function createTouchButton(element: HTMLElement, actions: InputActions, binding: string): TouchControl;
/**
 * The page's local storage as a save storage, or a memory stand-in where the page has none (a private window, a
 * blocked site): every call is guarded, so a save never throws for want of storage.
 */
export function browserSaveStorage(): {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
    readonly persistent: boolean;
};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserAssetBundle.d.ts' {
import type { AssetBundleEntry, AssetBundleIndex } from '__egret_types_egret2d__/packages/engine/dist/kit.d.ts';
/** An asset bundle to open: how it is fetched and from where, whether it is read whole, and the cache it is kept in. */
export interface BrowserAssetBundleOptions {
    /** `fetch` by default; tests and service workers give their own. */
    readonly fetch?: (url: string, init?: {
        headers?: Record<string, string>;
        signal?: AbortSignal;
    }) => Promise<Response>;
    readonly signal?: AbortSignal;
    /** Fetch the whole file at once instead of by ranges. */
    readonly whole?: boolean;
    /**
     * Keeps the index and every entry read, so the bundle opens and reads again without the network. Entries are
     * kept by the bundle's address and their checksums, so a rebuilt bundle never serves an old one.
     * `openBrowserBundleCache` makes one.
     */
    readonly cache?: {
        match(key: string): Promise<Uint8Array | undefined>;
        put(key: string, bytes: Uint8Array): Promise<void>;
    };
}
/** An asset bundle opened in the browser: its index and entries, and calls that read an entry's bytes. */
export interface BrowserAssetBundle {
    readonly url: string;
    readonly index: AssetBundleIndex;
    /** True when the host answered byte ranges; false when the whole file was fetched. */
    readonly ranged: boolean;
    /** Entries whose tags include every tag given. */
    entries(...tags: string[]): readonly AssetBundleEntry[];
    /** The bytes of each named entry, fetched in as few requests as their places allow. */
    read(names: readonly string[]): Promise<Map<string, Uint8Array>>;
    /** The bytes of one entry. */
    get(name: string): Promise<Uint8Array>;
    /** Bytes fetched so far. */
    readonly transferred: number;
    /** True when the index came from the cache because the bundle could not be fetched. */
    readonly offline: boolean;
}
/** Opens the bundle at `url`, reading its index. */
export function openBrowserAssetBundle(url: string, options?: BrowserAssetBundleOptions): Promise<BrowserAssetBundle>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserStorage.d.ts' {
import type { SaveStorage } from '__egret_types_egret2d__/packages/engine/dist/kit.d.ts';
/** Save storage kept in IndexedDB: flush pending writes, and close it. */
export interface IndexedDBSaveStorage extends SaveStorage {
    /** Resolves when every write so far has reached the database; rejects with the first that failed. */
    flush(): Promise<void>;
    /** Closes the database; later writes are refused. */
    close(): void;
}
/** IndexedDB save storage to open: its database name, the IndexedDB to use, and what is called on an error. */
export interface IndexedDBSaveStorageOptions {
    /** The database name; one per game. */
    readonly database: string;
    /** The IndexedDB factory; the page's by default. */
    readonly indexedDB?: IDBFactory;
    /** Told of a write that failed after it was accepted, as when the disk is full. */
    readonly onError?: (cause: unknown) => void;
}
/**
 * A save storage over IndexedDB. Opening reads every saved string into memory, so `createSaveStore` reads it
 * synchronously as it does local storage; each write goes to memory at once and to the database after.
 */
export function openIndexedDBSaveStorage(options: IndexedDBSaveStorageOptions): Promise<IndexedDBSaveStorage>;
/** Where fetched bundle entries are kept between visits; used as `cache` of `openBrowserAssetBundle`. */
export interface BundleCache {
    match(key: string): Promise<Uint8Array | undefined>;
    put(key: string, bytes: Uint8Array): Promise<void>;
    /** Forgets every entry whose key does not start with one of `keep`, as after a new build. */
    prune(keep: readonly string[]): Promise<number>;
}
/**
 * A bundle cache in the Cache API under `name`. Entries are kept by the bundle's address and each entry's
 * checksum, so a rebuilt bundle never serves an old entry. Where the Cache API is missing, every lookup misses.
 */
export function openBrowserBundleCache(name: string, cacheStorage?: CacheStorage): Promise<BundleCache>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserPreferences.d.ts' {
/**
 * Whether the player has asked the system for less motion (`prefers-reduced-motion: reduce`): then leave out shakes,
 * flashes, parallax and large moves that are only for show. False where the page cannot tell.
 */
export function prefersReducedMotion(): boolean;
/** Calls `listener` with the new answer whenever the player changes it. The function returned stops it. */
export function watchReducedMotion(listener: (reduced: boolean) => void): () => void;
/** The languages the player's browser asks for, most wanted first, such as `['zh-CN', 'en']`; empty where unknown. */
export function browserLanguages(): readonly string[];
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserFileExchange.d.ts' {
/** A text file explicitly chosen by the player. The name is metadata, not a filesystem path. */
export interface BrowserTextFile {
    readonly name: string;
    readonly text: string;
    readonly size: number;
    readonly type: string;
}
export interface BrowserTextFileOptions {
    /** A chooser filter, not validation of the selected bytes. */
    readonly accept?: string;
    /** Maximum number of bytes read into memory. Defaults to 16 MiB. */
    readonly maxBytes?: number;
    /** Cancel a pending chooser or read. */
    readonly signal?: AbortSignal;
}
export interface BrowserTextDownloadOptions {
    readonly mimeType?: string;
}
/**
 * Show the platform's single-file chooser from a fresh user activation. Cancellation resolves undefined.
 * The browser supplies the file; this call cannot name or read arbitrary paths. The caller validates its content.
 */
export function pickBrowserTextFile(options?: BrowserTextFileOptions): Promise<BrowserTextFile | undefined>;
/**
 * Offer the caller's text as a local download from a fresh user activation.
 * Returning means the request was issued, not that the browser saved a file.
 */
export function downloadBrowserTextFile(name: string, text: string, options?: BrowserTextDownloadOptions): void;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin.d.ts' {
export { textRuns } from '__egret_types_egret2d__/packages/engine/dist/web/skin/text.d.ts';
export { createSkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
export type { SkinBox, SkinBoxOptions, SkinNatural, SkinScreenOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts';
export type { Skin, SkinAmong, SkinButton, SkinButtonLook, SkinButtonOptions, SkinButtonParts, SkinGroup, SkinPressState, SkinRadio, SkinRadioOptions, SkinToggle, SkinToggleLook, SkinToggleOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/button.d.ts';
export type { SkinDigits, SkinDigitsLook, SkinDigitsOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/digits.d.ts';
export type { SkinField, SkinFieldLook, SkinFieldOptions, SkinInput, SkinInputLook, SkinInputOptions, SkinInputParts, SkinTyping } from '__egret_types_egret2d__/packages/engine/dist/web/skin/input.d.ts';
export type { SkinLabel, SkinLabelLook, SkinLabelOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/label.d.ts';
export type { SkinAlign, SkinLayout } from '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts';
export type { SkinList, SkinListContent, SkinListLook, SkinListOptions, SkinListWork, SkinRow, SkinRowParts } from '__egret_types_egret2d__/packages/engine/dist/web/skin/list.d.ts';
export type { SkinMotion, SkinMotionStep, SkinMotionTrack, SkinPages, SkinPagesLook, SkinPagesOptions, SkinTabs, SkinTabsOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/pages.d.ts';
export type { SkinLength, SkinPart, SkinPartOptions, SkinPlace, SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
export type { SkinPicture, SkinPictureLook, SkinPictureOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/picture.d.ts';
export type { SkinArt, SkinFontData, SkinSlice } from '__egret_types_egret2d__/packages/engine/dist/web/skin/pictures.d.ts';
export type { SkinPopup, SkinPopupMove, SkinPopupOptions, SkinPopupStyle, SkinPopups, SkinToastOptions, SkinToasts } from '__egret_types_egret2d__/packages/engine/dist/web/skin/popup.d.ts';
export type { SkinBar, SkinBarLook, SkinBarOptions, SkinBarParts, SkinRangeLook, SkinSlider, SkinSliderLook, SkinSliderOptions, SkinSliderParts } from '__egret_types_egret2d__/packages/engine/dist/web/skin/range.d.ts';
export type { SkinScroll, SkinScrollBar, SkinScrollBarOptions, SkinScrollBarParts, SkinScrollLook, SkinScrollOptions, SkinScrollParts } from '__egret_types_egret2d__/packages/engine/dist/web/skin/scroll.d.ts';
export type { SkinShape, SkinShapeLook, SkinShapeOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/shape.d.ts';
export type { SkinMeasureText, SkinTextStyle, SkinWordOptions, TextRun } from '__egret_types_egret2d__/packages/engine/dist/web/skin/text.d.ts';
export type { SkinControls, SkinUi, SkinUiOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/text.d.ts' {
/** How a stretch of words looks. */
export interface SkinTextStyle {
    /** Height of the letters in stage units: 30 unless given. A line is as high as its largest letters. */
    readonly size?: number | undefined;
    /** The colour of the letters: white unless given. */
    readonly color?: number | undefined;
    /** Whether the letters are bold. */
    readonly bold?: boolean | undefined;
    /** Whether the letters lean. */
    readonly italic?: boolean | undefined;
    /** How far an outline reaches around the letters. */
    readonly stroke?: number | undefined;
    /** The colour of the outline: black unless given. */
    readonly strokeColor?: number | undefined;
    /** Whether a line is drawn under them. */
    readonly underline?: boolean | undefined;
}
/** A stretch of words in a style of its own. What it does not say, the label says. */
export interface TextRun extends SkinTextStyle {
    /** Its words. */
    readonly text: string;
    /** What `onLink` of the label is given when the stretch is tapped. */
    readonly link?: string | undefined;
}
/** Words, their style and how they fill lines. */
export interface SkinWordOptions extends SkinTextStyle {
    /** The words: `'Level 3'`, or stretches of them such as `['Level ', { text: '3', color: 0xffcc00 }]`. */
    readonly text?: string | number | readonly (string | TextRun)[] | undefined;
    /** How much farther lines stand apart. */
    readonly lineSpacing?: number | undefined;
    /** Keeps Latin words whole. Without it a line may break at any character. */
    readonly wordWrap?: boolean | undefined;
}
/** A style in which nothing is left out. */
export type Style = {
    readonly [Key in keyof SkinTextStyle]-?: NonNullable<SkinTextStyle[Key]>;
} & {
    readonly link?: string | undefined;
};
/** Words of one style in one line. */
export interface Stretch {
    /** The words. */
    text: string;
    /** How much room they take. */
    width: number;
    /** How far they stand from the start of the line. */
    readonly x: number;
    /** How many characters of the words come before it. */
    readonly at: number;
    /** How they look. */
    readonly style: Style;
}
/** One line of words. */
export interface Line {
    /** How far it stands below the first one. */
    y: number;
    /** The height of its largest letters. */
    height: number;
    /** How much room its words take. */
    width: number;
    /** Its words, by style. */
    parts: Stretch[];
}
/** Reads words with marks: b, i, u, font (color, size, stroke, strokecolor), a (href) and br. */
export function textRuns(markup: string): TextRun[];
/** A list of fonts, and the language that picks one where the list only names a kind, as `sans-serif` does. */
export interface Face {
    /** The CSS font family list. */
    readonly family: string;
    /** The language, such as `'zh-CN'`. */
    readonly locale: string;
    /** Measures the words where there is no canvas to do so. */
    readonly measure?: SkinMeasureText | undefined;
    /** What never begins a line. */
    readonly neverFirst?: RegExp | undefined;
}
/** How much room words take in a CSS font, and how far a baseline lies below the top of their letters. */
export type SkinMeasureText = (text: string, font: string, locale: string, baseline: 'alphabetic' | 'middle') => {
    readonly width: number;
    readonly actualBoundingBoxAscent: number;
};
/** The style as a CSS font. */
export const fontOf: (style: Style, { family }: Face) => string;
/** The width of words. */
export const widthOf: (text: string, font: string, { locale, measure }: Face) => number;
/** How far the line on which letters stand lies below the middle of their font. */
export function dropOf(font: string, { locale, measure }: Face, size: number): number;
/** Breaks words into lines, held to a width if one is given. Nothing is drawn. */
export function planText(options: SkinWordOptions, face: Face, room?: number): {
    lines: Line[];
    width: number;
    height: number;
};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts' {
import type { PlayGame } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import type { BrowserTextInput } from '__egret_types_egret2d__/packages/engine/dist/web/textInput.d.ts';
import type { PointerContact } from '__egret_types_egret2d__/packages/engine/dist/input.d.ts';
import type { DisplayObject, Event, Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import { SkinBox, type SkinBoxOptions, type SkinScreenOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts';
import { SkinButton, SkinGroup, SkinRadio, SkinToggle, type SkinAmong, type SkinButtonOptions, type SkinButtonParts, type SkinRadioOptions, type Skin, type SkinToggleOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/button.d.ts';
import { SkinDigits, type SkinDigitsOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/digits.d.ts';
import { SkinLabel, type SkinLabelOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/label.d.ts';
import { Time } from '__egret_types_egret2d__/packages/engine/dist/web/skin/moves.d.ts';
import { SkinPart, type Shared } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import { SkinPicture, type SkinPictureOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/picture.d.ts';
import { Pictures, type SkinFontData, type SkinSlice } from '__egret_types_egret2d__/packages/engine/dist/web/skin/pictures.d.ts';
import { SkinField, SkinInput, type SkinFieldOptions, type SkinInputOptions, type SkinInputParts } from '__egret_types_egret2d__/packages/engine/dist/web/skin/input.d.ts';
import { SkinList, type SkinListOptions, type SkinRowParts } from '__egret_types_egret2d__/packages/engine/dist/web/skin/list.d.ts';
import { SkinPages, SkinTabs, SkinMotion, type SkinMotionTrack, type SkinPagesOptions, type SkinTabsOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/pages.d.ts';
import { SkinPopups, SkinToasts, type SkinPopupStyle, type SkinToastOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/popup.d.ts';
import { SkinBar, SkinSlider, type SkinBarOptions, type SkinBarParts, type SkinSliderOptions, type SkinSliderParts } from '__egret_types_egret2d__/packages/engine/dist/web/skin/range.d.ts';
import { SkinScroll, SkinScrollBar, type SkinScrollBarOptions, type SkinScrollBarParts, type SkinScrollOptions, type SkinScrollParts } from '__egret_types_egret2d__/packages/engine/dist/web/skin/scroll.d.ts';
import { SkinShape, type SkinShapeOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/shape.d.ts';
import type { SkinMeasureText } from '__egret_types_egret2d__/packages/engine/dist/web/skin/text.d.ts';
/** What an interface needs to know of its game. */
export interface SkinUiOptions {
    /** Where the picture or the font of a name is: the name itself unless given. Without an address there is no such picture. */
    readonly picture?: (name: string) => string | undefined;
    /** The borders of pictures that keep their size wherever the picture is shown, by its name: left, top, right, bottom. */
    readonly slices?: Readonly<Record<string, SkinSlice>> | undefined;
    /** Bitmap fonts whose data comes with the code, by their names. Another font is a file, where `picture` says. */
    readonly fonts?: Readonly<Record<string, SkinFontData>> | undefined;
    /**
     * The language of its words, such as `'zh-CN'`: that of the browser unless given. It picks the letters where a font has
     * those of several languages.
     */
    readonly locale?: string | undefined;
    /** Measures words, where the game does not run in a page: with a canvas unless given. */
    readonly measureText?: SkinMeasureText | undefined;
    /**
     * What never begins a line of words that are kept whole: digits and marks that close something, unless given. Egret 5.3
     * let digits begin one, as `/[!),.:?\]}…”、。，！）》】]/` does.
     */
    readonly neverFirst?: RegExp | undefined;
    /** Into what words are typed: a field of the page, or the keyboard of WeChat in a mini game, unless given. */
    readonly textInput?: BrowserTextInput | undefined;
    /** Skins for the controls that are given none, as a theme: `{ button: GoldButton }`. The others are plain. */
    readonly skins?: Partial<SkinControls> | undefined;
    /** Played with every tap on a button. */
    readonly sound?: (() => void) | undefined;
    /**
     * Told of each view once it is made, with its parts by their names. The name of a view, `ui.view(shop, { name: 'Shop' })`,
     * is that of its box, so that a tool can say which part of which screen it lists or changes.
     */
    readonly onView?: ((root: SkinBox, parts: Readonly<Record<string, SkinPart>>) => void) | undefined;
    /** Told what could not be loaded, and what a callback threw: the console unless given. */
    readonly onError?: ((error: unknown) => void) | undefined;
}
/** What controls wear that are given no skin of their own. */
export interface SkinControls {
    /** That of buttons. */
    readonly button: Skin;
    /** That of switches. */
    readonly toggle: Skin;
    /** That of radio buttons. */
    readonly radio: Skin;
    /** That of bars. */
    readonly bar: Skin<SkinBarParts>;
    /** That of sliders. */
    readonly slider: Skin<SkinSliderParts>;
    /** That of scroll areas: none, which is to say no bars, unless the game gives one. */
    readonly scroll?: Skin<SkinScrollParts> | undefined;
    /** That of scroll bars. */
    readonly scrollBar: Skin<SkinScrollBarParts>;
    /** That of the rows of lists. */
    readonly row: Skin<SkinRowParts<unknown>>;
    /** That of tabs. */
    readonly tab: Skin<SkinRowParts<unknown>>;
    /** That of boxes to type in. */
    readonly input: Skin<SkinInputParts>;
    /** That of toasts. */
    readonly toast: Skin<Pick<SkinButtonParts, 'label'>>;
}
/** Makes the parts of an interface: `ui.button({ in: ui.screen(), text: 'Start' })`. */
export class SkinUi implements Shared {
    #private;
    /** The game that the interface belongs to. */
    readonly game: PlayGame;
    /** What everything goes by that moves in it: it goes on while the game is paused. */
    readonly time: Time;
    /** The language of its words. */
    readonly locale: string;
    /** Measures its words where there is no canvas to do so. */
    readonly measureText: SkinMeasureText | undefined;
    /** What never begins a line of them. */
    readonly neverFirst: RegExp | undefined;
    /** Into what words are typed, where the game gave something for it. */
    readonly textInput: BrowserTextInput | undefined;
    /** Its pictures and bitmap fonts, by name. */
    readonly pictures: Pictures;
    /** What controls wear that are given no skin of their own. */
    readonly skins: SkinControls;
    /** Played with every tap on a button. */
    sound: (() => void) | undefined;
    /** Told what could not be loaded, and what a callback or a skin threw. */
    onError: (error: unknown) => void;
    /** Told of every part that a skin makes, and of the box it dresses, while two versions of it are compared. */
    trace: ((part: SkinPart, name: string, root: SkinBox) => void) | undefined;
    /** What is told when a unit takes other pixels: the canvas has its size from the first frame on. */
    readonly sharp: Set<() => void>;
    constructor(game: PlayGame, options?: SkinUiOptions);
    /**
     * Loads pictures and bitmap fonts by name, so that they are there when they are shown; one that is not loaded comes
     * later. `onProgress` is told how much is there, from 0 to 1, for a loading bar. Load small pictures in one call: they
     * share pages, and are drawn faster.
     */
    load(names: string | Iterable<string>, fonts?: string | Iterable<string>, onProgress?: (share: number) => void): Promise<void>;
    /** How many pixels of the canvas a unit takes. */
    get density(): number;
    /** The borders of a picture that keep their size. */
    sliceOf(name: string): SkinSlice | undefined;
    /** Calls something back, and hands on what it answers; what it throws is told, and stops nothing here. */
    call<Args extends readonly unknown[], Answer>(callback: ((...args: Args) => Answer) | undefined, ...args: Args): Answer | undefined;
    /**
     * Makes what a skin describes and gives back its parts by name, with the box around them as `root`. The box is as large
     * as the window unless `in` says what holds it.
     */
    view<Parts extends object>(skin: Skin<Parts>, options?: SkinScreenOptions): Parts & {
        readonly root: SkinBox;
    };
    /** Puts a skin in a box, places everything in it once, and gives the parts that the skin returns their names. */
    dress<Parts extends object>(root: SkinBox, skin: Skin<Parts>): Parts;
    /**
     * Calls `run` when a finger comes down on a thing and is lifted from it, however far it went in between: any part, and any
     * other display object, takes taps as a button does. `game.onTap` gives up after 12 units, a millimetre or two of a phone.
     * One that slides from a button in it, or from another thing with taps of its own, to what is beside that taps neither.
     * Of a thing in another the inner one is told first, and `event.stopPropagation()` keeps the tap from the outer one. It
     * is the finger's `end` event that is stopped then: an outer thing that listens for `end` itself does not hear it either.
     * Gives back a function that ends it.
     */
    onTap(node: DisplayObject, run: (event: Event<PointerContact>) => void): () => void;
    /** Which of the switches of a name is on. */
    group(name: string): SkinGroup;
    /** A box as large as the window, and which stays so when the window changes. */
    screen(options?: SkinScreenOptions): SkinBox;
    /** A box that holds parts and places them: freely, or in a row, a column or a grid. */
    box(options: SkinBoxOptions): SkinBox;
    /** A picture by its name, stretched to its size unless `fill` says otherwise. */
    picture(options: SkinPictureOptions): SkinPicture;
    /** Words. */
    label(options: SkinLabelOptions): SkinLabel;
    /** A rectangle in a colour, its corners round if it has a `radius`. */
    shape(options: SkinShapeOptions): SkinShape;
    /** Words in a bitmap font. */
    digits(options: SkinDigitsOptions): SkinDigits;
    /** A button. */
    button(options: SkinButtonOptions): SkinButton;
    /** A switch, or a box to tick: each tap turns it on or off. */
    toggle(options: SkinToggleOptions): SkinToggle;
    /** One of several of which one is on: those with the same `group`. */
    radio(options: SkinRadioOptions): SkinRadio;
    /** A bar that shows how much there is. */
    bar(options: SkinBarOptions): SkinBar;
    /** A slider: a thumb that is dragged along a track. */
    slider(options: SkinSliderOptions): SkinSlider;
    /** An area whose content is scrolled. */
    scroll(options: SkinScrollOptions): SkinScroll;
    /** A bar that shows where the content of a scroll area is. The skin of the area gives it as `barX` or `barY`. */
    scrollBar(options: SkinScrollBarOptions): SkinScrollBar;
    /** Rows for the items of a list. Put it in a scroll area to scroll it. */
    list<Item = unknown, Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>>(options: SkinListOptions<Item, Parts>): SkinList<Item, Parts>;
    /** Tabs of which one is selected, and which turn `pages` if they are given. */
    tabs<Item = unknown, Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>>(options: SkinTabsOptions<Item, Parts>): SkinTabs<Item, Parts>;
    /** Pages of which one is seen: each part put in it is one. */
    pages(options: SkinPagesOptions): SkinPages;
    /** Words that are typed, without a frame: what the skin of an input gives as `text`. */
    field(options: SkinFieldOptions): SkinField;
    /** A box to type in. */
    input(options: SkinInputOptions): SkinInput;
    /** Parts that move together, each along its own steps. */
    motion(tracks: readonly SkinMotionTrack[]): SkinMotion;
    /** The place for windows, above what is there now. */
    popups(style?: SkinPopupStyle & {
        readonly layer?: Sprite | undefined;
    }): SkinPopups;
    /** The place for short notes: `ui.toasts().show('Saved')`. */
    toasts(options?: SkinToastOptions): SkinToasts;
}
/** The interface of a game. One is enough for all of its screens. */
export function createSkinUi(game: PlayGame, options?: SkinUiOptions): SkinUi;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/textInput.d.ts' {
export { createBrowserTextInput } from '__egret_types_egret2d__/packages/engine/dist/web/text/BrowserTextInput.d.ts';
export type { BrowserTextInput, BrowserTextInputOptions, BrowserTextInputRequest, BrowserTextInputRectangle, BrowserTextInputChange, BrowserTextInputSnapshot, BrowserTextInputMode, BrowserTextInputEnterHint } from '__egret_types_egret2d__/packages/engine/dist/web/text/BrowserTextInput.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/text/BrowserTextInput.d.ts' {
/** Rectangle in logical stage units, the units of the display tree and of pointer input. */
export interface BrowserTextInputRectangle {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
/** Which on-screen keyboard to ask for. */
export type BrowserTextInputMode = 'text' | 'numeric' | 'decimal' | 'tel' | 'email' | 'url' | 'search' | 'none';
/** What the Enter key of an on-screen keyboard says. */
export type BrowserTextInputEnterHint = 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
/** The value after a change, and whether a composition is under way. */
export interface BrowserTextInputChange {
    readonly value: string;
    /** True while the input method still holds provisional text, such as pinyin before a candidate is chosen. */
    readonly composing: boolean;
}
/** One editing session. Every length is in logical stage units and every colour is 0xRRGGBB. */
export interface BrowserTextInputRequest extends BrowserTextInputRectangle {
    readonly value?: string;
    readonly multiline?: boolean;
    readonly password?: boolean;
    /** Counted in characters (code points), so one Chinese character or one emoji counts once. */
    readonly maxLength?: number;
    readonly placeholder?: string;
    readonly placeholderColor?: number;
    /** Accessible name of the field. */
    readonly label?: string;
    /** BCP 47 tag, for example 'zh-CN'. */
    readonly locale?: string;
    readonly inputMode?: BrowserTextInputMode;
    readonly enterKeyHint?: BrowserTextInputEnterHint;
    readonly fontFamily?: string;
    readonly fontSize?: number;
    readonly fontWeight?: number | 'normal' | 'bold';
    readonly lineHeight?: number;
    readonly color?: number;
    /** Omitted: transparent, so that what the game drew under the field shows through. */
    readonly backgroundColor?: number;
    readonly textAlign?: 'left' | 'center' | 'right';
    readonly padding?: number;
    readonly select?: 'all' | 'end';
    /** What ends the session when the field loses focus or the player presses elsewhere. Default 'commit'. */
    readonly blur?: 'commit' | 'cancel';
    readonly onChange?: (change: BrowserTextInputChange) => void;
    readonly onCommit?: (value: string) => void;
    readonly onCancel?: () => void;
}
/** Browser text input to make: its canvas and size, the element it goes into, and whether keys are kept from the game. */
export interface BrowserTextInputOptions {
    readonly canvas: HTMLCanvasElement;
    readonly logicalWidth: number;
    readonly logicalHeight: number;
    /** Element that receives the field. Default: the parent of the canvas, so that a fullscreen container keeps it. */
    readonly parent?: HTMLElement;
    readonly zIndex?: number;
    /** Keeps key events of the field from bubbling to game shortcuts on the document or the window. Default true. */
    readonly isolateKeys?: boolean;
    readonly onError?: (error: unknown) => void;
}
/** Browser text input as it is now: its state, value and composition. */
export interface BrowserTextInputSnapshot {
    readonly state: 'idle' | 'open' | 'disposed';
    readonly value: string;
    readonly composing: boolean;
}
/** A native text field over the canvas, for typing with the platform's keyboard and input methods. */
export interface BrowserTextInput {
    /** Opens a field and focuses it. A session that is still open is cancelled first. */
    open(request: BrowserTextInputRequest): void;
    commit(): void;
    cancel(): void;
    setValue(value: string): void;
    /** Moves the open field, for example with a panel that slides. */
    move(rectangle: BrowserTextInputRectangle): void;
    /** New logical size of the stage. */
    resize(logicalWidth: number, logicalHeight: number): void;
    /** Places the open field again. Window, viewport and canvas size changes do this by themselves. */
    sync(): void;
    getSnapshot(): BrowserTextInputSnapshot;
    dispose(): void;
}
/**
 * Platform text entry over a canvas: a native field placed on a rectangle of the stage, so that input methods
 * (Chinese, Japanese, Korean), on-screen keyboards, paste and accessibility work as the platform provides them.
 * Importing performs no host work, and nothing is added to the page until a session opens.
 */
export function createBrowserTextInput(options: BrowserTextInputOptions): BrowserTextInput;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts' {
import type { DisplayObject, Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import { type SkinLayout } from '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts';
import { SkinPart, type SkinPartOptions, type SkinPlace, type Shared, type SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
/** The size that a skin gives a box whose own place says none: in all, at least, or at most. */
export interface SkinNatural {
    /** Its width, whatever it holds. */
    readonly width?: number | undefined;
    /** Its height, whatever it holds. */
    readonly height?: number | undefined;
    /** The least width that what it holds may give it. */
    readonly minWidth?: number | undefined;
    /** The least height that what it holds may give it. */
    readonly minHeight?: number | undefined;
    /** The most width that what it holds may give it. */
    readonly maxWidth?: number | undefined;
    /** The most height that what it holds may give it. */
    readonly maxHeight?: number | undefined;
}
/** With what a box is made. */
export interface SkinBoxOptions extends SkinPartOptions, SkinLayout {
    /** Hides what reaches over its edges. */
    readonly clip?: boolean | undefined;
}
/** What options say of a layout, among what else they say. */
export const layoutOf: (options: SkinLayout) => SkinLayout;
/** A part that holds others and places them. */
export class SkinBox extends SkinPart {
    #private;
    /** How it places what it holds, as it was told. */
    layout: SkinLayout;
    /** Whether what reaches over its edges is hidden. */
    readonly clip: boolean;
    /** A control passes false and calls `begin` when it wears its skin, so that everything is placed once. */
    constructor(shared: Shared, options: SkinBoxOptions, begins?: boolean);
    private holds;
    /** What it holds that takes room, in its order. */
    protected get placed(): readonly SkinPart[];
    /** Those that stand where they are put, whatever its layout. */
    protected get loose(): readonly SkinPart[];
    /** Says how large the box is where its place does not. A skin does this for the control that wears it. */
    natural(size: SkinNatural, afresh?: boolean): void;
    /** What it says of its size by itself, whatever it holds. */
    get ownSize(): Partial<SkinSize>;
    /** Changes its place, or how it places what it holds; what is left out stays. */
    set(changes: SkinPlace & SkinLayout): void;
    /** Changes how it places what it holds, or places it again. */
    arrange(changes?: SkinLayout): void;
    /** Makes many changes and places everything once, at the end. */
    together<T>(work: () => T): T;
    /** Ends everything in it. */
    clear(): void;
    addChild<T extends DisplayObject>(child: T): T;
    addChildAt<T extends DisplayObject>(child: T, index: number): T;
    removeChild<T extends DisplayObject>(child: T): T;
    removeChildren(): void;
    setChildIndex(child: DisplayObject, index: number): void;
    private moved;
    /** One that waits for the box around it goes on waiting: a small change later on does not say that all is laid out. */
    protected needsTheSame(): boolean;
    protected childChanged(child: SkinPart): void;
    /** Places a part that changed, or was put in or taken out, while the others stay. */
    protected placeOne(part: SkinPart): void;
    layOutAgain(): void;
    /** The things that it places, as numbers. */
    private get things();
    protected measure(room: number | undefined): SkinSize;
    /** The size that what it holds needs: in a width, the height that it needs there. */
    protected contentSize(room: number | undefined): SkinSize;
    /** How far the parts in it reach, with the space after them. */
    protected extent(): SkinSize;
    protected layOut(): void;
    protected placeAll(): void;
    /** Places a part by its own edges, its middle or its point. */
    protected freely(part: SkinPart): void;
}
/** With what a box as large as the window is made. */
export interface SkinScreenOptions extends Partial<SkinBoxOptions> {
    /** The layer it is put on: `game.ui` unless given. */
    readonly layer?: Sprite | undefined;
    /** What it covers: all of the window unless given, or `'safe'` for the part that no notch or home bar covers. */
    readonly area?: 'screen' | 'safe' | undefined;
}
/** A box that is as large as the window and changes with it. */
export function windowBox(shared: Shared, layer: Sprite, options?: SkinScreenOptions): SkinBox;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts' {
import type { SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
/** `'stretch'` gives a thing the whole room; `'grow'` does too, unless it is larger by itself. */
export type SkinAlign = 'start' | 'center' | 'end' | 'stretch' | 'grow';
/** How a box places the parts in it. */
export interface SkinLayout {
    /** One after another, or in cells. Without it each part stands where its own place says. */
    readonly layout?: 'row' | 'column' | 'grid' | undefined;
    /** The space between parts, and between the rows of a grid unless `rowGap` says otherwise. */
    readonly gap?: number | undefined;
    /** The space between the rows of a grid. */
    readonly rowGap?: number | undefined;
    /** The space inside the edges of a row, a column or a grid: one number, or top, right, bottom and left. */
    readonly padding?: number | readonly [top: number, right: number, bottom: number, left: number] | undefined;
    /** Across a row or a column, and down the cells of a grid. `'start'` unless given. */
    readonly align?: SkinAlign | undefined;
    /** Along a row or a column, and across the cells of a grid. `'start'` unless given; `'between'` shares the room that is left among the gaps of a row or a column. */
    readonly justify?: SkinAlign | 'between' | undefined;
    /** How many cells of a grid stand side by side: as many as fit unless given. */
    readonly columns?: number | undefined;
    /** How many cells of a grid stand one above another: as many as are needed unless given. */
    readonly rows?: number | undefined;
    /** Fills a grid downwards instead of across. */
    readonly down?: boolean | undefined;
    /** The size of a cell: that of the largest part unless given. */
    readonly cell?: readonly [width: number | undefined, height: number | undefined] | undefined;
    /** Gives room that is left beside the columns of a grid to the gaps between them, or to their cells. */
    readonly spread?: 'gaps' | 'cells' | undefined;
    /** Gives room that is left below the rows of a grid to the gaps between them, or to their cells. */
    readonly spreadRows?: 'gaps' | 'cells' | undefined;
}
/** The things to place, by their number. */
export interface Things {
    /** How many there are. */
    readonly count: number;
    /** The room that one takes, held to a width or a height if one is given. */
    size(index: number, width?: number, height?: number): SkinSize;
    /** The shares of the room that it asks for, in percent. */
    share(index: number): {
        readonly width?: number | undefined;
        readonly height?: number | undefined;
    };
}
/** Where a thing goes. */
export interface Spot extends SkinSize {
    /** How far it stands from the left of the box. */
    readonly x: number;
    /** How far it stands from the top of the box. */
    readonly y: number;
    /** The width that it is given, where it does not have its own. */
    readonly wide?: number | undefined;
    /** The height that it is given, where it does not have its own. */
    readonly high?: number | undefined;
}
type Room = {
    readonly width?: number | undefined;
    readonly height?: number | undefined;
};
/** The space inside each edge. */
export function edgesOf({ padding }: SkinLayout): {
    top: number;
    right: number;
    bottom: number;
    left: number;
};
/**
 * The size that the things need. `room` is the size that the box is given, where it is given one: in a width that is given
 * words may break into lines, which need more height.
 */
export function measureLayout(layout: SkinLayout, things: Things, room: Room): SkinSize;
/** Where the things go in a box of a size. */
export function placeLayout(layout: SkinLayout, things: Things, area: SkinSize): Spot[];
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts' {
import type { PlayGame } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import { DisplayObjectContainer, Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { SkinMeasureText } from '__egret_types_egret2d__/packages/engine/dist/web/skin/text.d.ts';
import type { Time } from '__egret_types_egret2d__/packages/engine/dist/web/skin/moves.d.ts';
/** A length in stage units, or a share of the box around it such as `'50%'`. */
export type SkinLength = number | `${number}%`;
/** How large something is. */
export interface SkinSize {
    /** From its left edge to its right one. */
    readonly width: number;
    /** From its top to its bottom. */
    readonly height: number;
}
/** Where a part stands in its box, and how large it is. A size that nothing decides is that of its content. */
export interface SkinPlace {
    /** How far it stands from the left of its box: its corner, or the point that `anchor` says. */
    readonly x?: number | undefined;
    /** How far it stands from the top of its box. */
    readonly y?: number | undefined;
    /** How far its left edge stays from that of the box. With `right` as well it is stretched between them. */
    readonly left?: SkinLength | undefined;
    /** How far its right edge stays from that of the box. */
    readonly right?: SkinLength | undefined;
    /** How far its top stays from that of the box. With `bottom` as well it is stretched between them. */
    readonly top?: SkinLength | undefined;
    /** How far its bottom stays from that of the box. */
    readonly bottom?: SkinLength | undefined;
    /** How far its middle stands to the right of the middle of the box. */
    readonly centerX?: SkinLength | undefined;
    /** How far its middle stands below the middle of the box. */
    readonly centerY?: SkinLength | undefined;
    /** Its width before its scale: that of its content unless given. */
    readonly width?: SkinLength | undefined;
    /** Its height before its scale: that of its content unless given. */
    readonly height?: SkinLength | undefined;
    /** The least width it is given. */
    readonly minWidth?: number | undefined;
    /** The least height it is given. */
    readonly minHeight?: number | undefined;
    /** The most width it is given. Words break into lines there. */
    readonly maxWidth?: number | undefined;
    /** The most height it is given. */
    readonly maxHeight?: number | undefined;
    /** How large it is shown: one number, or one across and one down. Below 0 mirrors it. */
    readonly scale?: number | readonly [x: number, y: number] | undefined;
    /** The point of the part, from its corner, that `x` and `y` place and about which it turns and grows. */
    readonly anchor?: readonly [x: number, y: number] | undefined;
    /** How far it is turned, in degrees. */
    readonly rotation?: number | undefined;
    /** How far its two axes lean, in degrees: a half turn of one mirrors it, as a scale below 0 does. */
    readonly skew?: readonly [x: number, y: number] | undefined;
    /** From 0, not seen, to 1. */
    readonly alpha?: number | undefined;
    /** False hides it. It keeps its room unless `collapse` says otherwise. */
    readonly visible?: boolean | undefined;
    /** True: it takes no room among the others while it is hidden. `'empty'`: nor while it has no words, or no picture, to show. */
    readonly collapse?: boolean | 'empty' | undefined;
    /** Whether it stands where its own place says and takes no room, whatever the layout of its box. */
    readonly loose?: boolean | undefined;
    /** Whether all of it takes touches, as large as it is: none reaches what lies below it, and a tap anywhere on it is heard. */
    readonly solid?: boolean | undefined;
}
/** Where a part is put, and with what it begins. */
export interface SkinPartOptions extends SkinPlace {
    /** The box, or any sprite, that holds it. */
    readonly in: Sprite;
    /** Below which of the others in it: over all of them unless given. */
    readonly index?: number | undefined;
    /** Its name, to find it by. The parts that a skin returns are named after their place in it. */
    readonly name?: string | undefined;
}
/** What all parts of an interface share. */
export interface Shared {
    /** The game that the interface belongs to. */
    readonly game: PlayGame;
    /** What everything goes by that moves in it. */
    readonly time: Time;
    /** The language of its words. */
    readonly locale: string;
    /** Measures its words where there is no canvas to do so. */
    readonly measureText: SkinMeasureText | undefined;
    /** What never begins a line of them. */
    readonly neverFirst: RegExp | undefined;
    /** How many pixels of the canvas a unit takes. */
    readonly density: number;
    /** What is told when that changes, as words are, which stand on whole pixels. */
    readonly sharp: Set<() => void>;
    /** Told what could not be loaded or drawn. */
    onError(error: unknown): void;
}
/** A value kept between two others. */
export const within: (value: number, low?: number, high?: number) => number;
/** A length against the room it is a share of. */
export function lengthIn(length: SkinLength, room: number): number;
export function lengthIn(length: SkinLength | undefined, room: number): number | undefined;
/** What options say of a place, among what else they say. */
export const placeOf: (options: SkinPlace) => SkinPlace;
/** What is said now over what was said before, of some options alone; where nothing is new, what was said before itself. */
export function merge<Look extends object>(before: Look, changes: Look, keys: readonly (keyof Look)[]): Look;
/** Options without those that are given as `undefined`, which says as much as leaving them out. */
export const said: <Options extends object>(options: Options) => { [Key in keyof Options]: Exclude<Options[Key], undefined>; };
/**
 * Ends what a part holds that is no part. A sprite of `game.sprite` belongs to the scope of the game, so a container only
 * takes it out when it ends: what moved the sprite would go on, and reach for parts that are gone.
 */
export function endForeign(from: DisplayObjectContainer): void;
/** A sprite with a place in a box. Every piece of the interface is one, so it moves, fades and is tweened like any sprite. */
export abstract class SkinPart extends Sprite {
    #private;
    /** Where it was asked to stand. */
    spot: SkinPlace;
    /** Its size in its own units, before its scale. */
    area: SkinSize;
    /** Whether something decides its width, so that words in it break into lines. */
    protected held: boolean;
    /** Whether it is to be laid out again though its size stays. */
    protected stale: boolean;
    /** What it shares with the other parts: the game, and who is told of errors. */
    readonly shared: Shared;
    protected constructor(shared: Shared);
    /** The size of what it shows, held to a width if one is given. */
    protected abstract measure(room: number | undefined): SkinSize;
    /** Called with every new size, and whenever its content is to be placed again. */
    protected abstract layOut(): void;
    /** Puts it in its place for the first time. A subclass calls it at the end of its constructor. */
    protected begin(options: SkinPartOptions): this;
    /** False while it is made: nothing in it is placed until it has its own place. */
    protected get hasBegun(): boolean;
    /** The size it takes on its parent. Setting one gives the part that size; it is not stretched. */
    get width(): number;
    set width(value: number);
    get height(): number;
    set height(value: number);
    /** Where it stands in its box. Setting it ends what held the part to an edge or to the middle; one that was stretched keeps its size. */
    get x(): number;
    set x(value: number);
    get y(): number;
    set y(value: number);
    /** How far its left edge stands from that of its box. Setting it ties the part to that edge, as `place` does; `undefined` lets go of it. */
    get left(): number;
    set left(value: SkinLength | undefined);
    /** How far its right edge stands from that of its box. */
    get right(): number;
    set right(value: SkinLength | undefined);
    /** How far its top stands from that of its box. */
    get top(): number;
    set top(value: SkinLength | undefined);
    /** How far its bottom stands from that of its box. */
    get bottom(): number;
    set bottom(value: SkinLength | undefined);
    /** How far its middle stands to the right of the middle of its box. */
    get centerX(): number;
    set centerX(value: SkinLength | undefined);
    /** How far its middle stands below the middle of its box. */
    get centerY(): number;
    set centerY(value: SkinLength | undefined);
    /** What was asked for between it and its box, else how far apart they came to stand. */
    private gap;
    get scaleX(): number;
    set scaleX(value: number);
    get scaleY(): number;
    set scaleY(value: number);
    get rotation(): number;
    set rotation(value: number);
    private turned;
    get visible(): boolean;
    set visible(value: boolean);
    /** Whether it is on the stage, seen or not. */
    get isShown(): boolean;
    /** Whether it has nothing to show. */
    protected get isEmpty(): boolean;
    /** Whether it has a place among the others. */
    get counts(): boolean;
    /** Moves it to another place, or gives it another size. What is left out stays; `undefined` takes a rule away. */
    place(changes: SkinPlace): void;
    private dress;
    /** Whether all of it takes touches, as large as it is, and not only what in it does. */
    get solid(): boolean;
    set solid(solid: boolean);
    /** The size it would like: what its place says, else what its content needs. */
    wish(width?: number | undefined, height?: number | undefined): SkinSize;
    protected fixed(side: 'width' | 'height'): number | undefined;
    protected naturalSize(room: number | undefined): SkinSize;
    /** Measures it again. Whether its content still needs what the box around it was told. */
    protected needsTheSame(): boolean;
    /** Gives it a size; a side without one is that of its content. */
    fit(width?: number, height?: number): void;
    /** Whether it is shown as it is, neither scaled nor turned. */
    get isPlain(): boolean;
    /**
     * The room it takes as it is scaled and turned, from its point. The point is that of `anchor`. An `anchorOffsetX` that
     * is written by itself moves the part aside for the time being, and no box goes by it: arranged again in the middle of
     * a motion, the part still ends where it belongs.
     */
    frame({ width, height }?: SkinSize): {
        x: number;
        y: number;
        width: number;
        height: number;
    };
    /** The size of its own with which it fills the room it is given, as it is scaled and turned. */
    private inside;
    /** `wish` in the units of the box around it. */
    wishIn(width?: number, height?: number): SkinSize;
    /** `fit` in the units of the box around it. */
    fitIn(width?: number, height?: number): void;
    /** How far what it shows reaches from its corner: past its own size in a list that is scrolled. */
    get reach(): SkinSize;
    /** Whether it has been given a size. */
    get isPlaced(): boolean;
    /** Puts the corner of the room it takes at a point of the box around it. */
    moveTo(x: number, y: number): void;
    /** It stands elsewhere or shows something else now: it is placed once, and laid out again only for the latter. */
    protected renew(changes: SkinPlace, shows: boolean): void;
    /** What it shows has changed: measures it again, and has the boxes around it arranged where that changes them. */
    protected changed(): void;
    /** Has it laid out again with all that it holds, as when the screen has other pixels. */
    layOutAgain(): void;
    /** Finds its size and its place again, with the box that holds it. */
    protected stand(): void;
    /** Something in it wants another size or place. Parts that hold no parts have nothing to do. */
    protected childChanged(_child: SkinPart): void;
    /** Forgets its size and how it was laid out. */
    protected forget(): void;
    /** Calls back whenever its size has changed. */
    onSize(callback: (size: SkinSize) => void): void;
    /** Keeps a clean-up until the part is disposed; the last one given is the first one called. */
    own(end: () => void): void;
    dispose(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/moves.d.ts' {
import type { PlayGame } from '__egret_types_egret2d__/packages/engine/dist/web/play/BrowserPlay.d.ts';
import type { Motion, MotionEasing } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { SkinPart } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
/** Something that moves by itself, and can be stopped where it is. */
export interface Move {
    /** Leaves it where it is. */
    stop(): void;
}
/** The time that an interface goes by. */
export class Time {
    #private;
    constructor(game: PlayGame, onError: (error: unknown) => void);
    /** Calls back in every frame, with the seconds since the last one, until it is stopped or throws. */
    follow(step: (seconds: number) => void): Move;
    private leave;
    /** Moves the numbers of something step after step, as `animate` of the engine does. */
    animate<Target extends object>(target: Target): Motion<Target>;
    private tween;
    private step;
    private begin;
}
/** Shows every share of a way, from 0 to 1, over some seconds, and tells when it has arrived. It ends with its part. */
export function run(part: SkinPart, seconds: number, easing: MotionEasing, show: (share: number) => void, arrived?: () => void): Move;
/** Calls something back after some seconds, unless it is stopped or its part is gone by then. */
export const wait: (part: SkinPart, seconds: number, done: () => void) => Move;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/button.d.ts' {
import { SkinBox, type SkinBoxOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts';
import type { SkinLayout } from '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts';
import { type SkinPart, type SkinPlace } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import type { SkinArt } from '__egret_types_egret2d__/packages/engine/dist/web/skin/pictures.d.ts';
import type { SkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
/** `'down'` while a finger holds it, and `'disabled'` while it takes no taps. */
export type SkinPressState = 'up' | 'down' | 'disabled';
/** What a skin gives a button or a switch. What it leaves out, the button does without. */
export interface SkinButtonParts {
    /** Shows the words of the button. */
    readonly label?: (SkinPart & {
        set(changes: {
            text: string | number | undefined;
        }): void;
    }) | undefined;
    /** Shows the icon of the button. */
    readonly icon?: (SkinPart & {
        set(changes: {
            picture: string | SkinArt | undefined;
        }): void;
    }) | undefined;
    /** Changes the look to that of a state. `on` is for a switch that is on. */
    show?(state: SkinPressState, on?: boolean): void;
}
/** Parts that a control knows, among others that only the game knows. */
export type SkinAmong<Parts> = Parts | (Parts & {
    readonly [name: string]: unknown;
});
/** Puts parts in a box, and gives back by name those that the control, or the game, has to know. */
export type Skin<Parts = SkinButtonParts> = (ui: SkinUi, root: SkinBox) => SkinAmong<Parts> | void;
/** What a button shows and whether it can be tapped. */
export interface SkinButtonLook {
    /** The words that its skin shows as `label`. */
    readonly text?: string | number | undefined;
    /** The picture that its skin shows as `icon`, or its name. */
    readonly icon?: string | SkinArt | undefined;
    /** Whether it takes taps. True unless given; its skin shows one that does not as `'disabled'`. */
    readonly enabled?: boolean | undefined;
}
/** With what a button is made. */
export interface SkinButtonOptions extends SkinBoxOptions, SkinButtonLook {
    /** How it looks: as the `skins` of the interface say unless given. */
    readonly skin?: Skin | undefined;
    /** Called when a finger that came down on it is lifted over it. */
    readonly onTap?: (() => void) | undefined;
    /** Called when a finger has rested on it for `holdSeconds`. Lifting it is then no tap. */
    readonly onHold?: (() => void) | undefined;
    /** How long a finger has to rest for `onHold`: 0.42 unless given. */
    readonly holdSeconds?: number | undefined;
    /** Played with each tap instead of the sound of the interface; false for silence. */
    readonly sound?: false | (() => void) | undefined;
}
/** Something to tap. It is held down while a finger is on it, and tapped when the finger is lifted there. */
export class SkinButton extends SkinBox {
    #private;
    /** Called when a finger that came down on it is lifted over it. */
    onTap: (() => void) | undefined;
    /** Called when a finger has rested on it for `holdSeconds`. Lifting it is then no tap. */
    onHold: (() => void) | undefined;
    /** Played with each tap instead of the sound of the interface; false for silence. */
    sound: false | (() => void) | undefined;
    /** The parts that its skin gave, by their names. */
    parts: SkinButtonParts;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinButtonOptions);
    /** The words that its skin shows as `label`. */
    get text(): string | number | undefined;
    set text(text: string | number | undefined);
    /** The part of its skin that shows its words. */
    get label(): SkinButtonParts['label'];
    /** The picture that its skin shows as `icon`, or its name. */
    get icon(): string | SkinArt | undefined;
    set icon(icon: string | SkinArt | undefined);
    /** Whether it takes taps. */
    get enabled(): boolean;
    set enabled(enabled: boolean);
    /** Whether a finger holds it down. */
    get pressed(): boolean;
    /** The state that its skin shows. */
    get state(): SkinPressState;
    /** The skin it wears. Another one takes its place, and shows the same words and the same state. */
    get skin(): Skin | undefined;
    set skin(skin: Skin | undefined);
    /** Changes its words, its icon, whether it is enabled, or its place; what is left out stays. */
    set(changes: SkinButtonLook & SkinPlace & SkinLayout): void;
    /** What was never said is left to the skin. */
    private write;
    /** The finger that holds it down scrolls what it lies on: it comes up at once, and there is no tap. */
    private letGo;
    /** What it wears without a skin of its own. */
    protected get bare(): Skin;
    /** Whether it is on, for a switch. */
    protected get lit(): boolean;
    protected paint(): void;
    /** Does what a tap does, for a key or a script. */
    tap(): void;
    protected act(): void;
}
/** What a switch shows. */
export interface SkinToggleLook extends SkinButtonLook {
    /** Whether it is on: off unless given. */
    readonly on?: boolean | undefined;
}
/** With what a switch is made. */
export interface SkinToggleOptions extends SkinButtonOptions, SkinToggleLook {
    /** Called when a tap has turned it on or off, before `onTap`. */
    readonly onChange?: ((on: boolean) => void) | undefined;
}
/** A switch, or a box to tick. */
export class SkinToggle extends SkinButton {
    #private;
    /** Called when a tap has turned it on or off, before `onTap`. */
    onChange: ((on: boolean) => void) | undefined;
    constructor(ui: SkinUi, options: SkinToggleOptions);
    /** Whether it is on. Setting it calls nothing back. It is not called `on`, because that is how a sprite listens. */
    get isOn(): boolean;
    set isOn(on: boolean);
    /** Changes its words, its icon, whether it is on or enabled, or its place; what is left out stays. */
    set(changes: SkinToggleLook & SkinPlace & SkinLayout): void;
    protected turn(on: boolean): void;
    protected get bare(): Skin;
    protected get lit(): boolean;
    protected act(): void;
}
/** With what a radio button is made. */
export interface SkinRadioOptions extends SkinToggleOptions {
    /** The name of the group of which one is on. The same name is the same group in the whole interface. */
    readonly group: string;
    /** What the group is worth while this one is on: its words unless given. */
    readonly value?: string | number | undefined;
}
/** One of several of which one is on. */
export class SkinRadio extends SkinToggle {
    /** What the group is worth while this one is on. */
    readonly value: string | number | undefined;
    /** The group it belongs to: `radio.group.onChange` hears of every choice in it. */
    readonly group: SkinGroup;
    constructor(ui: SkinUi, options: SkinRadioOptions);
    get isOn(): boolean;
    /** Turning one on turns the others of its group off. */
    set isOn(on: boolean);
    protected get bare(): Skin;
    protected act(): void;
}
/** Several radio buttons of which one is on. */
export class SkinGroup {
    #private;
    /** Called with the value of the one that a tap has turned on. */
    onChange: ((value: string | number | undefined) => void) | undefined;
    /** Takes a radio button in, with what turns it on and off. One does this by itself. */
    join(member: SkinRadio, turn: (on: boolean) => void): void;
    /** Lets a radio button go, as when it is disposed. */
    leave(member: SkinRadio): void;
    /** Turns one on and the others off; without one, all of them off. Calls nothing back. */
    choose(chosen: SkinRadio | undefined): void;
    /** Its radio buttons, in the order in which they were made. */
    get members(): readonly SkinRadio[];
    /**
     * The value of the one that is on. Setting it turns that one on and calls nothing back. Of several with the value it is
     * the one made last: a panel that is opened again stands beside the old one until that has left.
     */
    get value(): string | number | undefined;
    set value(value: string | number | undefined);
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/pictures.d.ts' {
import type { BrowserGame } from '__egret_types_egret2d__/packages/engine/dist/web/game.d.ts';
import type { BitmapFont } from '__egret_types_egret2d__/packages/engine/dist/bitmapfont.d.ts';
import type { AssetLease, Engine, Texture } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
/** A loaded picture. */
export type SkinArt = AssetLease<Texture>;
/** How far the borders of a picture reach inwards. They keep their size when the picture is stretched. */
export type SkinSlice = readonly [left: number, top: number, right: number, bottom: number];
/** A bitmap font that has been loaded. */
export interface Glyphs {
    /** Where each character lies on the picture, and how wide it is. */
    readonly font: BitmapFont;
    /** The picture of its characters. */
    readonly art: SkinArt;
}
/** A bitmap font whose description comes with the code of the game. */
export interface SkinFontData {
    /** The name of the picture of its characters. */
    readonly picture: string;
    /** What its BMFont file says, or the frame list of an older Egret version: its text, or its JSON already read. */
    readonly data: string | object;
}
/** Pictures and fonts of one game, by name; each is loaded once. */
export class Pictures {
    #private;
    /** False while a row is given an item only to be measured: there may be thousands, each with pictures of its own. */
    wanted: boolean;
    constructor(browser: BrowserGame, engine: Engine, urlOf: (name: string) => string | undefined, fonts?: Readonly<Record<string, SkinFontData>>);
    private urlOf;
    private fetch;
    /** A picture that has been loaded. */
    art(name: string): SkinArt | undefined;
    /** A font that has been loaded. */
    glyphs(name: string): Glyphs | undefined;
    /**
     * Loads pictures that are not there yet. Those of one call share pages. Where some cannot be loaded, the others are
     * there. `came` is called for each picture that is there, or will not be.
     */
    load(names: Iterable<string>, came?: () => void): Promise<void>;
    /**
     * Loads bitmap fonts: those whose data the interface was given, and else BMFont files, or the frame lists of older Egret
     * versions, with their pictures beside them. `came` is called for each font that is there.
     */
    loadFonts(names: Iterable<string>, came?: () => void): Promise<void>;
    private loadFont;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/digits.d.ts' {
import { SkinPart, type SkinPartOptions, type SkinPlace, type SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import type { SkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
/** What digits show, and how. */
export interface SkinDigitsLook {
    /** What it shows, in the characters that the font has. */
    readonly text?: string | number | undefined;
    /** The name of the font. */
    readonly font?: string | undefined;
    /** How much farther characters stand apart. */
    readonly letterSpacing?: number | undefined;
    /** How much farther lines stand apart. */
    readonly lineSpacing?: number | undefined;
    /** Where lines stand in a box that is wider: `'left'` unless given. */
    readonly align?: 'left' | 'center' | 'right' | undefined;
    /** Where the words stand in a box that is higher: `'top'` unless given. */
    readonly verticalAlign?: 'top' | 'middle' | 'bottom' | undefined;
    /** A colour that the characters are multiplied by. */
    readonly tint?: number | undefined;
}
/** With what digits are made. */
export interface SkinDigitsOptions extends SkinPartOptions, SkinDigitsLook {
}
/** Words in a bitmap font, whose characters are pictures. */
export class SkinDigits extends SkinPart {
    #private;
    /** What it was told to show. `set` changes it. */
    look: SkinDigitsLook;
    /** Resolves when the font last given is loaded. */
    ready: Promise<void>;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinDigitsOptions);
    /** What it shows. */
    get text(): string | number;
    set text(text: string | number);
    /** Changes what it shows, its look or its place; what is left out stays. */
    set(changes: SkinDigitsLook & SkinPlace): void;
    private dressed;
    private write;
    protected measure(room: number | undefined): SkinSize;
    /** A line in a font that says how high each of its characters stands is as high as the highest in it. */
    private get tall();
    protected layOut(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/label.d.ts' {
import { SkinPart, type SkinPlace, type SkinPartOptions, type Shared, type SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import { type SkinWordOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/text.d.ts';
/** What a label says, and how. */
export interface SkinLabelLook extends SkinWordOptions {
    /** Where lines stand in a box that is wider: `'left'` unless given. */
    readonly align?: 'left' | 'center' | 'right' | undefined;
    /** Where the words stand in a box that is higher: `'top'` unless given. */
    readonly verticalAlign?: 'top' | 'middle' | 'bottom' | undefined;
    /** How many lines are shown at most. */
    readonly maxLines?: number | undefined;
    /** A CSS font family list: that of the game unless given. */
    readonly fontFamily?: string | undefined;
    /** Called with the `link` of a stretch that is tapped. */
    readonly onLink?: ((link: string) => void) | undefined;
}
/** With what a label is made. */
export interface SkinLabelOptions extends SkinPartOptions, SkinLabelLook {
}
/** What a label says about its words, of options that also say where it stands. */
export const lookOf: (options: SkinLabelLook) => SkinLabelLook;
/** Words. They break into lines where something gives them a width. */
export class SkinLabel extends SkinPart {
    #private;
    /** What it was told of its words. `set` changes it. */
    look: SkinLabelLook;
    /** Resolves when the words last given are drawn. */
    ready: Promise<void>;
    constructor(shared: Shared, options: SkinLabelOptions);
    protected get isEmpty(): boolean;
    private get face();
    /** The words. */
    get text(): SkinLabelLook['text'];
    set text(text: SkinLabelLook['text']);
    /** The colour of the words, as `0xRRGGBB`. Runs with a colour of their own keep it. */
    get color(): number;
    set color(color: number);
    /** The height of a line in stage units. Runs with a size of their own keep it. */
    get size(): number;
    set size(size: number);
    /** Changes words, look or place; what is left out stays. */
    set(changes: SkinLabelLook & SkinPlace): void;
    /** Shows only so many characters, for words that appear one by one; without a number, all of them. */
    reveal(letters?: number): void;
    /** The lines that are shown: in no room at all they are as they are written. */
    private planIn;
    private plan;
    protected measure(room: number | undefined): SkinSize;
    protected layOut(): void;
    /** The stretches that the box holds, with where each begins. */
    private placed;
    private redraw;
    /** Draws the stretches one round at a time: words given meanwhile are drawn in the next round. */
    private draw;
    private drawRound;
    /** Puts each drawn stretch where a canvas would have written it, on whole pixels of the screen. */
    private show;
    /** Hides what comes after the first letters, and underlines the rest. */
    private limit;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/picture.d.ts' {
import type { SharedMaterial2D } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import { SkinPart, type SkinPartOptions, type SkinPlace, type SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import type { SkinArt, SkinSlice } from '__egret_types_egret2d__/packages/engine/dist/web/skin/pictures.d.ts';
import type { SkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
/** Which picture is shown, and how. */
export interface SkinPictureLook {
    /** The name of the picture, or a loaded one. Without one there is nothing to see. */
    readonly picture?: string | SkinArt | undefined;
    /** The borders that keep their size, from its edges: those that the interface knows for the picture unless given. */
    readonly slice?: SkinSlice | undefined;
    /** What it does with a box of another size: it is stretched unless given. */
    readonly fill?: 'stretch' | 'repeat' | 'clip' | undefined;
    /** A colour that it is multiplied by. */
    readonly tint?: number | undefined;
    /** How it is mixed with what is under it: laid over it unless given. */
    readonly blend?: 'normal' | 'add' | 'multiply' | 'screen' | 'erase' | undefined;
}
/** With what a picture is made. */
export interface SkinPictureOptions extends SkinPartOptions, SkinPictureLook {
}
const BLENDS: {
    readonly normal: 'normal';
    readonly add: 'add-accumulate';
    readonly multiply: 'multiply-factor';
    readonly screen: 'screen';
    readonly erase: 'erase';
};
/** The material of a smooth picture, tinted and blended. */
export function material(tint?: number, blend?: keyof typeof BLENDS): SharedMaterial2D;
/** A picture. */
export class SkinPicture extends SkinPart {
    #private;
    /** What it was told to show. `set` changes it. */
    look: SkinPictureLook;
    /** Resolves when the picture last given is shown. */
    ready: Promise<void>;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinPictureOptions);
    protected get isEmpty(): boolean;
    /** The name of the picture, or the picture itself. Another one takes its place when it is loaded. */
    get picture(): string | SkinArt | undefined;
    set picture(picture: string | SkinArt | undefined);
    /** Changes the picture, its look or its place; what is left out stays. */
    set(changes: SkinPictureLook & SkinPlace): void;
    private dressed;
    protected measure(): SkinSize;
    protected layOut(): void;
}
export {};
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/input.d.ts' {
import type { BrowserTextInputRequest } from '__egret_types_egret2d__/packages/engine/dist/web/textInput.d.ts';
import { SkinBox, type SkinBoxOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts';
import type { Skin } from '__egret_types_egret2d__/packages/engine/dist/web/skin/button.d.ts';
import { type SkinLabelLook } from '__egret_types_egret2d__/packages/engine/dist/web/skin/label.d.ts';
import type { SkinLayout } from '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts';
import { SkinPart, type SkinPartOptions, type SkinPlace, type SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import type { SkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
/** What can be typed. */
export interface SkinTyping {
    /** Shows dots in place of the characters. */
    readonly password?: boolean | undefined;
    /** The most characters it takes; one Chinese character counts once. */
    readonly maxLength?: number | undefined;
    /** The characters it takes: `'0-9a-z'`, with `^` before those that it does not take. Or a test of one character. */
    readonly restrict?: string | RegExp | undefined;
    /** Whether it takes several lines. */
    readonly lines?: boolean | undefined;
    /** Whether it can be typed in. True unless given. */
    readonly enabled?: boolean | undefined;
    /** The keyboard that a phone shows, such as `'numeric'`. */
    readonly inputMode?: BrowserTextInputRequest['inputMode'] | undefined;
    /** What the Enter key of a phone says, such as `'send'`. */
    readonly enterKeyHint?: BrowserTextInputRequest['enterKeyHint'] | undefined;
}
/** What a field shows. */
export interface SkinFieldLook extends Omit<SkinLabelLook, 'text' | 'onLink' | 'maxLines'>, SkinTyping {
    /** What stands in it. */
    readonly text?: string | undefined;
    /** Shown while nothing stands in it and nobody types. */
    readonly prompt?: string | undefined;
    /** The colour of the prompt: grey unless given. */
    readonly promptColor?: number | undefined;
}
/** What a field calls back. */
export interface Heard {
    /** Called when somebody begins to type. */
    readonly onFocus?: (() => void) | undefined;
    /** Called with what stands in it whenever a character is typed or taken away. */
    readonly onInput?: ((value: string) => void) | undefined;
    /** Called when typing has ended: by Enter, by a press elsewhere, or by the keyboard being put away. */
    readonly onBlur?: ((value: string) => void) | undefined;
}
/** With what a field is made. */
export interface SkinFieldOptions extends SkinPartOptions, SkinFieldLook, Heard {
}
/** Words that are typed, without a frame. */
export class SkinField extends SkinPart {
    #private;
    /** Called when somebody begins to type. */
    onFocus: (() => void) | undefined;
    /** Called with what stands in it whenever a character is typed or taken away. */
    onInput: ((value: string) => void) | undefined;
    /** Called when typing has ended: by Enter, by a press elsewhere, or by the keyboard being put away. */
    onBlur: ((value: string) => void) | undefined;
    /** Told whenever it shows something else: the frame around it changes its look there. */
    onLook: (() => void) | undefined;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinFieldOptions);
    private lookOf;
    protected measure(_room: number | undefined): SkinSize;
    protected layOut(): void;
    protected childChanged(): void;
    layOutAgain(): void;
    /** Opens when another part is tapped, as the frame around the field. */
    connect(target: SkinPart): void;
    private hear;
    /** Listens to its target with what can be typed now. */
    private again;
    private control;
    /** While somebody types, the browser's field goes where this one goes, and closes when this one is not seen any more. */
    private follow;
    private get isSeen();
    /** Where the field is on the stage, whatever it lies in. */
    private where;
    private paint;
    /** What stands in it, also while it is typed. Setting it calls nothing back. */
    get text(): string;
    set text(text: string);
    /** Whether somebody types in it. */
    get editing(): boolean;
    /** Whether it can be typed in. */
    get enabled(): boolean;
    set enabled(enabled: boolean);
    /** Changes words, look, what can be typed, or its place; what is left out stays. */
    set(changes: SkinFieldLook & SkinPlace): void;
    /** Opens it as a tap does. A phone shows its keyboard only when this comes from a touch. */
    edit(): void;
    /** Ends typing and keeps the words. */
    commit(): void;
}
/** What a skin gives a box to type in. */
export interface SkinInputParts {
    /** Where the words are typed. */
    readonly text?: SkinField | undefined;
    /** Shows the prompt; `show` hides it while there are words. */
    readonly prompt?: (SkinPart & {
        text: unknown;
        set(changes: {
            text: string | undefined;
        }): void;
    }) | undefined;
    /** Changes the look to that of a state. `prompts` while there is a prompt, no words, and nobody types. */
    show?(state: 'normal' | 'disabled', prompts?: boolean): void;
}
/** What a box to type in shows and takes. */
export interface SkinInputLook extends SkinTyping {
    /** What stands in it. */
    readonly text?: string | undefined;
    /** What its skin shows as `prompt` while nothing stands in it and nobody types. */
    readonly prompt?: string | undefined;
    /** The colour of the words: that of the skin unless given. */
    readonly color?: number | undefined;
}
/** With what a box to type in is made. */
export interface SkinInputOptions extends SkinBoxOptions, SkinInputLook, Heard {
    /** How it looks: as the `skins` of the interface say unless given. */
    readonly skin?: Skin<SkinInputParts> | undefined;
}
/** A box to type in, with a frame. */
export class SkinInput extends SkinBox {
    #private;
    /** Called when somebody begins to type. */
    onFocus: (() => void) | undefined;
    /** Called with what stands in it whenever a character is typed or taken away. */
    onInput: ((value: string) => void) | undefined;
    /** Called when typing has ended: by Enter, by a press elsewhere, or by the keyboard being put away. */
    onBlur: ((value: string) => void) | undefined;
    /** The parts that its skin gave, by their names. */
    parts: SkinInputParts;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinInputOptions);
    /** Hands on what is said of the words. */
    private write;
    private paint;
    /** What stands in it. Setting it calls nothing back. */
    get text(): string;
    set text(text: string);
    /** Whether somebody types in it. */
    get editing(): boolean;
    /** Whether it can be typed in. */
    get enabled(): boolean;
    set enabled(enabled: boolean);
    /** The state that its skin shows. */
    get state(): 'normal' | 'disabled';
    /** Whether its prompt is seen: there is one, nothing stands in the box, and nobody types. */
    get prompts(): boolean;
    /** Changes its words, what can be typed, or its place; what is left out stays. */
    set(changes: SkinInputLook & SkinPlace & SkinLayout): void;
    /** Opens it as a tap does. A phone shows its keyboard only when this comes from a touch. */
    edit(): void;
    /** Ends typing and keeps the words. */
    commit(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/list.d.ts' {
import { SkinBox, type SkinBoxOptions, type SkinNatural } from '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts';
import type { SkinAmong, SkinPressState, Skin } from '__egret_types_egret2d__/packages/engine/dist/web/skin/button.d.ts';
import { type SkinLayout } from '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts';
import { SkinPart, type SkinPlace, type SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import type { SkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
/** What a skin gives a row of a list. */
export interface SkinRowParts<Item> {
    /** Shows an item: the skin knows which part shows what of it. */
    update?(item: Item): void;
    /** Changes the look to that of a state. */
    show?(state: SkinPressState, selected?: boolean): void;
}
/** One row, which shows one item after another. */
export class SkinRow<Item, Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>> extends SkinBox {
    #private;
    /** The parts that its skin gave, by their names. */
    parts: Parts;
    /** Which item it shows. */
    index: number;
    /** The item that it shows. */
    item: Item | undefined;
    /** `'down'` while a finger holds it. */
    state: SkinPressState;
    /** Whether its item is selected. */
    selected: boolean;
    /** The skin it wears. */
    readonly skin: Skin<Parts>;
    /** Whether it was told how large it is while it was given an item: with another one it may be larger. */
    varies: boolean;
    constructor(ui: SkinUi, options: SkinBoxOptions, skin: Skin<Parts>);
    /** Is given an item by its list. */
    take(item: Item, index: number, show: () => void): void;
    natural(size: SkinNatural, afresh?: boolean): void;
    place(changes: SkinPlace): void;
    /** Shows itself in a state. Its list says which. */
    turn(state: SkinPressState, selected: boolean): void;
}
/** What a tap on a row does. */
export interface SkinListLook {
    /** Whether a tap selects its item. True unless given. */
    readonly selects?: boolean | undefined;
    /** Whether several items can be selected; a tap on one that is takes it away again. */
    readonly several?: boolean | undefined;
    /** Whether one item at least is selected whenever there are items. */
    readonly needsSelection?: boolean | undefined;
}
/** What a list shows, and what is selected. */
export interface SkinListContent<Item> {
    /** What it shows, a row for each. */
    readonly items?: readonly Item[] | undefined;
    /** The index of the item that is selected: none unless given. */
    readonly selected?: number | undefined;
}
/** What a game does with the items of a list. */
export interface SkinListWork<Item, Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>> {
    /** Picks the skin of a row by its item, where not all of them wear the same: `item => (item.mine ? MineSkin : OtherSkin)`. */
    readonly itemFor?: ((item: Item, index: number) => Skin<Parts>) | undefined;
    /** Called when a row comes to show an item, be it to be measured, after its skin has shown what it knows of it. */
    readonly onShow?: ((row: SkinRow<Item, Parts>, item: Item, index: number) => void) | undefined;
    /** Called with every tap on a row, when its item is selected already. `onButton` says that the finger was on a button in the row. */
    readonly onTap?: ((item: Item, index: number, onButton: boolean) => void) | undefined;
    /** Called after `onTap` when a tap has changed what is selected, with what `selected` is now. */
    readonly onSelect?: ((index: number) => void) | undefined;
}
/** With what a list is made. */
export interface SkinListOptions<Item, Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>> extends SkinBoxOptions, SkinListLook, SkinListContent<Item>, SkinListWork<Item, Parts> {
    /** The skin of a row: that of the interface unless given, which shows an item as words. */
    readonly item?: Skin<Parts> | undefined;
}
/** Rows, one for each item. In a scroll area it makes only those that are in sight, however many items there are. */
export class SkinList<Item = unknown, Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>> extends SkinBox {
    #private;
    /** Called with every tap on a row, when its item is selected already. `onButton` says that the finger was on a button in the row. */
    onTap: ((item: Item, index: number, onButton: boolean) => void) | undefined;
    /** Called after `onTap` when a tap has changed what is selected, with what `selected` is now. */
    onSelect: ((index: number) => void) | undefined;
    /** Called when a row comes to show an item, be it to be measured, after its skin has shown what it knows of it. */
    onShow: ((row: SkinRow<Item, Parts>, item: Item, index: number) => void) | undefined;
    /** Picks the skin of a row by its item, where not all of them wear the same. */
    itemFor: ((item: Item, index: number) => Skin<Parts>) | undefined;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinListOptions<Item, Parts>);
    get reach(): SkinSize;
    /**
     * Gives it its items and what is done with them. The list knows from here on what they are, where the skin that made it
     * did not: `view.listQuests.fill(quests, { onTap: quest => open(quest.id) })`.
     */
    fill<One, Given extends SkinAmong<SkinRowParts<One>> = Parts & SkinRowParts<One>>(items: readonly One[], work?: SkinListWork<One, Given>): SkinList<One, Given>;
    /** What it shows. Other items keep the place of the list, and what is selected as far as they reach. */
    get items(): readonly Item[];
    set items(items: readonly Item[]);
    private put;
    /**
     * Takes `remove` items out at an index and puts others there. What is selected stays selected, wherever it stands then;
     * as many items as were taken out take their places.
     */
    splice(start: number, remove: number, ...items: Item[]): void;
    /** Whether several items can be selected. */
    get several(): boolean;
    /** The index of what is selected, or -1; of several, the one that was selected last. Setting it calls nothing back. */
    get selected(): number;
    set selected(index: number);
    /** The item that is selected. */
    get selectedItem(): Item | undefined;
    /** The indexes of all that is selected, the one selected last at the end. Setting them calls nothing back. */
    get allSelected(): readonly number[];
    set allSelected(indexes: readonly number[]);
    protected mark(indexes: readonly number[]): void;
    /** Selects the first item where one has to be. */
    private need;
    /** Changes what it shows, what is selected, what a tap does, how the rows stand, or its place; what is left out stays. */
    set(changes: SkinListLook & SkinListContent<Item> & SkinPlace & SkinLayout): void;
    /** The row that shows an item, while it is in sight. */
    row(index: number): SkinRow<Item, Parts> | undefined;
    /** Shows the items again after they changed in themselves; with an index, that one alone. */
    refresh(index?: number): void;
    /** Rows stay where they are, and show what is there now. */
    private renewRows;
    /** Scrolls until an item stands at the start, the middle or the end of the window. */
    scrollToItem(index: number, seconds?: number, align?: 'start' | 'center' | 'end'): void;
    private write;
    private paint;
    private rowFor;
    private skinAt;
    /** A row for an item: one that rests and wears its skin, or a new one. */
    private take;
    private rest;
    /** What it does with its rows itself moves nothing: they are placed afterwards. */
    private quietly;
    protected childChanged(child: SkinPart): void;
    /** A scroll area has to know how far the rows reach, even where the list stays as large as it is. */
    protected needsTheSame(): boolean;
    /** A row that shows an item, to be measured: the one in sight, or one that rests. */
    private showing;
    /** How large the row of an item is, in a width if it is given one. */
    private sizeOf;
    /** The rows as numbers. */
    private get slots();
    protected contentSize(room: number | undefined): SkinSize;
    protected placeAll(): void;
    /** Whether its rows, or the rows of its grid, follow each other downwards. */
    private get goesDown();
    /** Where it stands in what is scrolled. */
    private cornerIn;
    /** Gives each item in sight a row, and takes back the rows of the others. */
    private showRows;
    /** The row that something lies in, and whether it is something in the row that takes touches itself. */
    private rowAt;
    /** A row is tapped when a finger that came down on it is lifted over it and did not scroll. */
    private listen;
    /** A finger that holds a row is lifted over a row, or lets go of it without a tap. */
    private lift;
    private tap;
    /** A tap has changed what is selected. */
    protected tapped(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/pages.d.ts' {
import type { MotionEasing } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import { SkinBox, type SkinBoxOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts';
import type { SkinAmong } from '__egret_types_egret2d__/packages/engine/dist/web/skin/button.d.ts';
import { SkinList, type SkinListOptions, type SkinRowParts } from '__egret_types_egret2d__/packages/engine/dist/web/skin/list.d.ts';
import type { SkinLayout } from '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts';
import type { SkinPart, SkinPlace } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import type { SkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
/** Which page is seen. */
export interface SkinPagesLook {
    /** The index of the page that is seen: the first one unless given. */
    readonly selected?: number | undefined;
}
/** With what pages are made. */
export interface SkinPagesOptions extends SkinBoxOptions, SkinPagesLook {
    /** Called when another page is seen, whether a tab or the game turned to it. */
    readonly onTurn?: ((index: number) => void) | undefined;
}
/** Holds pages, each a part in it, and shows one of them. */
export class SkinPages extends SkinBox {
    #private;
    /** Called when another page is seen, whether a tab or the game turned to it. */
    onTurn: ((index: number) => void) | undefined;
    /** Told when pages come or go, and when another one is seen: tabs follow it. */
    readonly watchers: Set<() => void>;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinPagesOptions);
    /** Its pages, in their order. */
    get pages(): readonly SkinPart[];
    /** The index of the page that is seen. Setting it turns to another one. */
    get selected(): number;
    set selected(index: number);
    /** Changes which page is seen, or its place; what is left out stays. */
    set(changes: SkinPagesLook & SkinPlace & SkinLayout): void;
    private turn;
    protected childChanged(child: SkinPart): void;
}
/** With what tabs are made. */
export interface SkinTabsOptions<Item, Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>> extends SkinListOptions<Item, Parts> {
    /** The pages that its tabs turn. Without `items` it has a tab for each of them, which shows the name of the page. */
    readonly pages?: SkinPages | undefined;
}
/** A row of tabs of which one is always selected. */
export class SkinTabs<Item = unknown, Parts extends SkinAmong<SkinRowParts<Item>> = SkinRowParts<Item>> extends SkinList<Item, Parts> {
    #private;
    constructor(ui: SkinUi, options: SkinTabsOptions<Item, Parts>);
    /** The pages that its tabs turn. A page that the game turns to selects its tab. */
    get pages(): SkinPages | undefined;
    set pages(pages: SkinPages | undefined);
    get allSelected(): readonly number[];
    set allSelected(indexes: readonly number[]);
    protected tapped(): void;
}
/** One step of a motion: to some values over seconds, or at once without them; or a wait. */
export interface SkinMotionStep {
    /** The properties of the part, such as `x`, `alpha`, `scaleX` or `right`, and what they become. */
    readonly to?: Readonly<Record<string, number | string | boolean>> | undefined;
    /** How long that takes. Without it the values are there at once. */
    readonly seconds?: number | undefined;
    /** How it runs from its start to its end: evenly unless given. */
    readonly ease?: MotionEasing | undefined;
    /** How many seconds nothing happens. */
    readonly wait?: number | undefined;
}
/** What one part does in a motion: its steps, one after another, and whether they begin again at the end, each time with what the part had at first. */
export type SkinMotionTrack = readonly [
    target: SkinPart,
    steps: readonly SkinMotionStep[],
    options?: {
        readonly loop?: boolean | undefined;
    }
];
/** Several parts that move together, as a skin describes them. */
export class SkinMotion {
    #private;
    /** Called when the last part has come to rest. */
    onEnd: (() => void) | undefined;
    constructor(ui: SkinUi, tracks: readonly SkinMotionTrack[]);
    /** Whether a part of it still moves, or will once `resume` lets it. */
    get isPlaying(): boolean;
    /** Holds everything where it is until `resume`. */
    pause(): void;
    /** Goes on from where `pause` held it. */
    resume(): void;
    /**
     * Runs all of it from the start; resolves when the last part has come to rest. Played again, it begins with what its
     * parts had before the first time, except for what something else has changed since the last.
     */
    play(): Promise<void>;
    /** Ends it where it is. */
    stop(): void;
    /** What a track changes of its part, as the part has it now. */
    private seen;
    /** Gives the part of a track back what it had before, unless something else has changed it by now, and tells what it begins with. */
    private begin;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/popup.d.ts' {
import { Sprite } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { MotionEasing } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import { SkinBox } from '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts';
import type { SkinButtonParts, Skin } from '__egret_types_egret2d__/packages/engine/dist/web/skin/button.d.ts';
import type { SkinLayout } from '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts';
import { type SkinLength, type SkinPlace } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import type { SkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
/** Where a window comes from, or goes to, against its place in the end, and how long that takes. */
export interface SkinPopupMove {
    /** How large it is there: 1 unless given. */
    readonly scale?: number | undefined;
    /** How well it is seen there, from 0 to 1: 1 unless given. */
    readonly alpha?: number | undefined;
    /** How far to the right of its place it is there. */
    readonly x?: number | undefined;
    /** How far below its place it is there. */
    readonly y?: number | undefined;
    /** How long the way takes. */
    readonly seconds: number;
    /** How it runs from its start to its end: evenly unless given. */
    readonly ease?: MotionEasing | undefined;
}
/** How windows look and move. What is given to `ui.popups` goes for all of them; `open` may say otherwise. */
export interface SkinPopupStyle {
    /** The colour of the shade: black unless given. */
    readonly shade?: number | undefined;
    /** How dark the shade is, from 0 to 1: 0.6 unless given. */
    readonly dim?: number | undefined;
    /** The seconds in which the shade comes: 0.18 unless given. */
    readonly shadeIn?: number | undefined;
    /** The seconds in which the shade goes: 0.14 unless given. */
    readonly shadeOut?: number | undefined;
    /** Where a window comes from: it grows from 0.72 and fades in unless given. */
    readonly enter?: SkinPopupMove | undefined;
    /** Where a window goes to: it shrinks to 0.8 and fades out unless given. */
    readonly leave?: SkinPopupMove | undefined;
    /** Whether a tap beside the window closes it. True unless given. */
    readonly tapOutside?: boolean | undefined;
    /** Whether `popups.back()`, for the back key, closes it: as `tapOutside` says unless given. */
    readonly back?: boolean | undefined;
}
/**
 * With what one window is opened. It stands in the middle and is as large as what is put in it, unless its place says
 * otherwise.
 */
export interface SkinPopupOptions<Result> extends SkinPopupStyle, SkinPlace, SkinLayout {
    /** Called when the window has arrived. */
    readonly onOpened?: (() => void) | undefined;
    /** Called when it is gone, with what `close` was given. */
    readonly onClosed?: ((result?: Result) => void) | undefined;
}
/** A window: put parts in its `body`. */
export class SkinPopup<Result = unknown> {
    #private;
    /** The window itself: a box that is as large as what is put in it, unless its options say how large. */
    readonly body: SkinBox;
    /** Resolves when it is gone, with what `close` was given. */
    readonly closed: Promise<Result | undefined>;
    constructor(ui: SkinUi, layer: Sprite, stack: SkinPopup<never>[], options: SkinPopupOptions<Result>);
    /** Runs from where the window is to another pose. */
    private move;
    /** True from `close` on. The window takes no more touches then. */
    get closing(): boolean;
    /** Closes the window, also while it still opens, and gives back a result. */
    close(result?: Result): void;
    /** What the back key does: closes it, if `back` lets it. */
    back(): void;
}
/** The windows of a screen. Make them after the screen: later lies above. */
export class SkinPopups {
    #private;
    /** What holds the windows: hide it to hide them all. */
    readonly view: Sprite;
    /** The open windows, the one on top last. */
    readonly stack: SkinPopup<never>[];
    constructor(ui: SkinUi, style?: SkinPopupStyle & {
        readonly layer?: Sprite | undefined;
    });
    /** Opens a window over those that are open. */
    open<Result = unknown>(options?: SkinPopupOptions<Result>): SkinPopup<Result>;
    /** For the back key: the window on top closes, unless it only closes by its own buttons. False if none was open. */
    back(): boolean;
    /** Closes every open window. */
    closeAll(): void;
}
/** How toasts look, where they stand and how long they stay. */
export interface SkinToastOptions {
    /** How a toast looks: as the `skins` of the interface say unless given. Its skin shows the text as `label`. */
    readonly skin?: Skin<Pick<SkinButtonParts, 'label'>> | undefined;
    /** What holds the toasts: `game.ui` unless given. */
    readonly layer?: Sprite | undefined;
    /** How far the newest one stands below the top of the window: a third of its height unless given. */
    readonly top?: SkinLength | undefined;
    /** How much higher each older one stands: 76 unless given, and at least as much as it is high. */
    readonly step?: number | undefined;
    /** How many are seen at once: 3 unless given. */
    readonly most?: number | undefined;
    /** How long each is seen: 1.7 unless given. */
    readonly seconds?: number | undefined;
}
/** Short notes that come up over everything, take no touch and go by themselves. */
export class SkinToasts {
    #private;
    constructor(ui: SkinUi, { skin, layer, top, step, most, seconds }?: SkinToastOptions);
    /** Shows a text for a while. */
    show(text: string): void;
    private slide;
    private drop;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/range.d.ts' {
import { SkinBox, type SkinBoxOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts';
import type { Skin } from '__egret_types_egret2d__/packages/engine/dist/web/skin/button.d.ts';
import type { SkinLayout } from '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts';
import { type SkinPart, type SkinPlace } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import type { SkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
/** The numbers of a bar or a slider. */
export interface SkinRangeLook {
    /** The least it can be: 0 unless given. */
    readonly min?: number | undefined;
    /** The most it can be: 100 for a bar and 10 for a slider unless given. */
    readonly max?: number | undefined;
    /** What it is: the least unless given. It is kept between the two, on a step. */
    readonly value?: number | undefined;
    /** How far apart its values are, or 0 for any value at all: 1 unless given, and 0 in a range that is no longer than that. */
    readonly step?: number | undefined;
}
/** What a skin gives a bar. */
export interface SkinBarParts {
    /** What is seen as far as the bar is full. */
    readonly fill?: SkinPart | undefined;
    /** Shows the value in words. */
    readonly label?: (SkinPart & {
        set(changes: {
            text: string | number;
        }): void;
    }) | undefined;
}
/** How a bar shows its value. */
export interface SkinBarLook extends SkinRangeLook {
    /** The end that is full first: `'left'` unless given. */
    readonly from?: 'left' | 'right' | 'top' | 'bottom' | undefined;
    /** How long it takes to run from one end to the other: 0.5 unless given, 0 to jump. */
    readonly seconds?: number | undefined;
    /** What its skin shows as `label`: the value and the most, as `30 / 100`, unless given. */
    readonly words?: ((value: number, max: number) => string) | undefined;
}
/** With what a bar is made. */
export interface SkinBarOptions extends SkinBoxOptions, SkinBarLook {
    /** How it looks: as the `skins` of the interface say unless given. */
    readonly skin?: Skin<SkinBarParts> | undefined;
}
/** Shows how much there is of something. */
export class SkinBar extends SkinBox {
    #private;
    /** The parts that its skin gave, by their names. */
    parts: SkinBarParts;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinBarOptions);
    private near;
    /** The least it can be. */
    get min(): number;
    /** The most it can be. */
    get max(): number;
    /** What it is. It runs to another value from what it shows. */
    get value(): number;
    set value(value: number);
    /** What it shows while it runs to its value. */
    get shown(): number;
    /** What it says of its value, if it was told. */
    get words(): SkinBarLook['words'];
    /** Changes its value, how it shows it, or its place; what is left out stays. */
    set(changes: SkinBarLook & SkinPlace & SkinLayout): void;
    private draw;
}
/** What a skin gives a slider. */
export interface SkinSliderParts {
    /** What the thumb runs along; the thumb slides to where it is pressed. */
    readonly track?: SkinPart | undefined;
    /** What a finger drags. */
    readonly thumb?: SkinPart | undefined;
    /** What is seen between the start and the thumb. */
    readonly fill?: SkinPart | undefined;
}
/** The numbers of a slider and whether it can be dragged. */
export interface SkinSliderLook extends SkinRangeLook {
    /** Whether it can be dragged. True unless given. */
    readonly enabled?: boolean | undefined;
    /** How long the thumb takes from one end to the other when the track is pressed: 0.3 unless given, 0 to jump. */
    readonly seconds?: number | undefined;
}
/** With what a slider is made. */
export interface SkinSliderOptions extends SkinBoxOptions, SkinSliderLook {
    /** How it looks: as the `skins` of the interface say unless given. */
    readonly skin?: Skin<SkinSliderParts> | undefined;
    /** Whether it stands. Its value then grows upwards. */
    readonly vertical?: boolean | undefined;
    /** Called when a finger takes the thumb, or presses the track. */
    readonly onStart?: (() => void) | undefined;
    /** Called with each value while the thumb is dragged, and once it has slid to where the track was pressed. */
    readonly onChange?: ((value: number) => void) | undefined;
    /** Called when the finger is lifted, or the thumb has slid to where the track was pressed. */
    readonly onEnd?: ((value: number) => void) | undefined;
}
/** Sets a number with a thumb that is dragged. */
export class SkinSlider extends SkinBox {
    #private;
    /** Called when a finger takes the thumb, or presses the track. */
    onStart: (() => void) | undefined;
    /** Called with each value while the thumb is dragged, and once it has slid to where the track was pressed. */
    onChange: ((value: number) => void) | undefined;
    /** Called when the finger is lifted, or the thumb has slid to where the track was pressed. */
    onEnd: ((value: number) => void) | undefined;
    /** The parts that its skin gave, by their names. */
    parts: SkinSliderParts;
    /** Whether it stands. Its value then grows upwards. */
    readonly vertical: boolean;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinSliderOptions);
    private near;
    private shareOf;
    /** The least it can be. */
    get min(): number;
    /** The most it can be. */
    get max(): number;
    /** What it is. Setting it calls nothing back. */
    get value(): number;
    set value(value: number);
    /** Whether it can be dragged. */
    get enabled(): boolean;
    set enabled(enabled: boolean);
    /** Whether a finger drags the thumb. */
    get dragging(): boolean;
    /** Changes its numbers, whether it can be dragged, or its place; what is left out stays. */
    set(changes: SkinSliderLook & SkinPlace & SkinLayout): void;
    /** Where the thumb begins and how far it goes, along the slider. */
    private rail;
    private listen;
    /** Takes a value that a finger gave. */
    private tell;
    /** Moves the thumb to a value, which the slider has once the thumb is there. */
    private slide;
    /** The thumb has slid to its value, or is stopped on the way: the slider has the value where it is. */
    private arrive;
    private draw;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/scroll.d.ts' {
import type { DisplayObject, MotionEasing } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import { SkinBox, type SkinBoxOptions } from '__egret_types_egret2d__/packages/engine/dist/web/skin/box.d.ts';
import type { Skin } from '__egret_types_egret2d__/packages/engine/dist/web/skin/button.d.ts';
import type { SkinLayout } from '__egret_types_egret2d__/packages/engine/dist/web/skin/layout.d.ts';
import { type SkinPart, type SkinPlace, type SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
import type { SkinUi } from '__egret_types_egret2d__/packages/engine/dist/web/skin/ui.d.ts';
/** What a skin gives a scroll bar. */
export interface SkinScrollBarParts {
    /** What moves along the bar as the content is scrolled. */
    readonly thumb?: SkinPart | undefined;
}
/** With what a scroll bar is made. */
export interface SkinScrollBarOptions extends SkinBoxOptions {
    /** How it looks: as the `skins` of the interface say unless given. */
    readonly skin?: Skin<SkinScrollBarParts> | undefined;
    /** Whether it stands, for an area that scrolls down. */
    readonly vertical?: boolean | undefined;
    /** Whether it is always seen, and not only while the content moves. */
    readonly stays?: boolean | undefined;
}
/** The bar of a scroll area: its thumb shows where the content is. A finger does not drag it. */
export class SkinScrollBar extends SkinBox {
    /** Whether it stands, for an area that scrolls down. */
    readonly vertical: boolean;
    /** Whether it is always seen, and not only while the content moves. */
    readonly stays: boolean;
    /** The parts that its skin gave, by their names. */
    parts: SkinScrollBarParts;
    constructor(ui: SkinUi, options: SkinScrollBarOptions);
    /** Shows a place of the content; past an end the thumb gives way. */
    follow(at: number, most: number, room: number): void;
}
/** What a skin gives a scroll area. */
export interface SkinScrollParts {
    /** The bar for scrolling across. */
    readonly barX?: SkinScrollBar | undefined;
    /** The bar for scrolling down. */
    readonly barY?: SkinScrollBar | undefined;
}
/** How a finger scrolls an area. */
export interface SkinScrollLook {
    /** Whether it scrolls across, where its content is wider than it. True unless given. */
    readonly horizontal?: boolean | undefined;
    /** Whether it scrolls down, where its content is higher than it. True unless given. */
    readonly vertical?: boolean | undefined;
    /** Whether the content can be pulled past its ends, and springs back. True unless given. */
    readonly bounce?: boolean | undefined;
    /** How far a throw goes against what is usual: 1 unless given, 0 for none. */
    readonly throwSpeed?: number | undefined;
    /** False keeps the content where it is, whatever a finger does; what lies on it still takes taps. */
    readonly enabled?: boolean | undefined;
}
/** With what a scroll area is made. */
export interface SkinScrollOptions extends SkinBoxOptions, SkinScrollLook {
    /** Gives it bars: that of the interface unless given, which has none by itself. */
    readonly skin?: Skin<SkinScrollParts> | undefined;
    /** Called with every new place of the content, whoever moved it. */
    readonly onScroll?: ((x: number, y: number) => void) | undefined;
    /** Called when a finger begins to scroll. */
    readonly onStart?: (() => void) | undefined;
    /** Called when the content has come to rest after it was scrolled. */
    readonly onEnd?: (() => void) | undefined;
}
/** A window onto something larger: what is put in it is scrolled by a finger or a wheel. */
export class SkinScroll extends SkinBox {
    #private;
    /** The box of what is scrolled. Parts that are put in the area itself go there, too. */
    readonly content: SkinBox;
    /** The parts that its skin gave, by their names. */
    parts: SkinScrollParts;
    /** Called with every new place of the content, whoever moved it. */
    onScroll: ((x: number, y: number) => void) | undefined;
    /** Called when a finger begins to scroll. */
    onStart: (() => void) | undefined;
    /** Called when the content has come to rest after it was scrolled. */
    onEnd: (() => void) | undefined;
    /** Told of every change of place, before `onScroll`: a list makes its rows there. */
    readonly watchers: Set<() => void>;
    protected readonly ui: SkinUi;
    constructor(ui: SkinUi, options: SkinScrollOptions);
    addChild<T extends DisplayObject>(child: T): T;
    addChildAt<T extends DisplayObject>(child: T, index: number): T;
    /** Changes how it scrolls, how its content stands, or its place; what is left out stays. */
    set(changes: SkinScrollLook & SkinPlace & SkinLayout): void;
    /** Changes how its content stands, or places it again. */
    arrange(changes?: SkinLayout): void;
    /** How far the content is scrolled across. Setting it stops the content there. */
    get scrollX(): number;
    set scrollX(at: number);
    /** How far the content is scrolled down. Setting it stops the content there. */
    get scrollY(): number;
    set scrollY(at: number);
    /** The farthest that it scrolls across. */
    get maxX(): number;
    /** The farthest that it scrolls down. */
    get maxY(): number;
    /** False keeps the content where it is, whatever a finger does. */
    get enabled(): boolean;
    set enabled(enabled: boolean);
    /** Whether a finger scrolls it, or it goes on by itself. */
    get moving(): boolean;
    /** Stops a throw, or a `scrollTo`, where it is. */
    stop(): void;
    /** Scrolls to a place, kept inside the content: at once, or over some seconds. */
    scrollTo(to: {
        readonly x?: number | undefined;
        readonly y?: number | undefined;
    }, seconds?: number, easing?: MotionEasing): void;
    protected contentSize(room: number | undefined): SkinSize;
    protected placeAll(): void;
    protected placeOne(part: SkinPart): void;
    /** Finds how far it scrolls. */
    private measureEnds;
    private show;
    private showBars;
    private halt;
    private rest;
    /** Follows the time while something moves, or a bar is to go. */
    private wake;
    private listen;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/skin/shape.d.ts' {
import { SkinPart, type SkinPartOptions, type SkinPlace, type Shared, type SkinSize } from '__egret_types_egret2d__/packages/engine/dist/web/skin/part.d.ts';
/** How a shape is filled and outlined. */
export interface SkinShapeLook {
    /** The colour inside: white unless given. */
    readonly color?: number | undefined;
    /** How strong the colour is, from 0 to 1. `alpha` fades the shape with its outline. */
    readonly opacity?: number | undefined;
    /** The width of the outline, inside of the box: none unless given. */
    readonly stroke?: number | undefined;
    /** The colour of the outline: black unless given. */
    readonly strokeColor?: number | undefined;
    /** How strong the colour of the outline is, from 0 to 1. */
    readonly strokeAlpha?: number | undefined;
    /** The radius of the corners: one number, or one across and one down. */
    readonly radius?: number | readonly [x: number, y: number] | undefined;
}
/** With what a shape is made. */
export interface SkinShapeOptions extends SkinPartOptions, SkinShapeLook {
}
/** A rectangle in one colour. */
export class SkinShape extends SkinPart {
    /** What it was told to look like. `set` changes it. */
    look: SkinShapeLook;
    constructor(shared: Shared, options: SkinShapeOptions);
    /** Changes its look or its place; what is left out stays. */
    set(changes: SkinShapeLook & SkinPlace): void;
    protected measure(): SkinSize;
    protected layOut(): void;
}
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/paragraph.d.ts' {
/** Explicit host-injected CPU paragraph adapter; importing performs no I/O. */
export { createCanvasKitParagraphProvider } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.d.ts';
export type { CanvasKitParagraphModule, CanvasKitParagraphFont, CanvasKitParagraphProvider, CanvasKitParagraphProviderOptions } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.d.ts';
export { createCanvasKitFontSetProvider } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.d.ts';
export type { CanvasKitFontSetProvider, CanvasKitFontSetProviderOptions, ParagraphFontSet } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasKitFontSetProvider.d.ts';
export { createCanvasParagraphProvider } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasParagraphProvider.d.ts';
export type { CanvasParagraphCanvas, CanvasParagraphContext, CanvasParagraphProvider, CanvasParagraphProviderOptions } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasParagraphProvider.d.ts';
export { chooseParagraphProvider } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/ParagraphProviderChoice.d.ts';
export type { ParagraphBackend, ParagraphBackendReason, ParagraphDevice, ParagraphProviderChoice, ParagraphProviderChoiceOptions } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/ParagraphProviderChoice.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasParagraphProvider.d.ts' {
import type { CanvasWorkSchedule } from '__egret_types_egret2d__/packages/engine/dist/web/text/browserTextWork.d.ts';
import type { ParagraphProvider } from '__egret_types_egret2d__/packages/engine/dist/paragraph.d.ts';
/** What the provider draws with: a canvas whose 2D context measures and fills words. */
export interface CanvasParagraphCanvas {
    width: number;
    height: number;
    getContext(kind: '2d', options?: object): CanvasParagraphContext | null;
}
/** The part of a 2D context the provider uses. */
export interface CanvasParagraphContext {
    font: string;
    fillStyle: unknown;
    textBaseline: string;
    textAlign: string;
    measureText(text: string): {
        readonly width: number;
        readonly actualBoundingBoxLeft?: number;
        readonly actualBoundingBoxRight?: number;
        readonly actualBoundingBoxAscent?: number;
        readonly actualBoundingBoxDescent?: number;
        readonly fontBoundingBoxAscent?: number;
        readonly fontBoundingBoxDescent?: number;
    };
    fillText(text: string, x: number, y: number): void;
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
    clearRect(x: number, y: number, width: number, height: number): void;
    getImageData(x: number, y: number, width: number, height: number): {
        readonly data: ArrayLike<number>;
    };
    /** What a shadow is cast with. A context without `drawImage` and `fillRect` casts none: the provider says so. */
    shadowColor?: string;
    shadowBlur?: number;
    shadowOffsetX?: number;
    shadowOffsetY?: number;
    globalAlpha?: number;
    globalCompositeOperation?: string;
    drawImage?(image: CanvasParagraphCanvas, x: number, y: number): void;
    fillRect?(x: number, y: number, width: number, height: number): void;
}
/** A canvas paragraph provider to make. */
export interface CanvasParagraphProviderOptions {
    /**
     * The families a request may name, as the canvas knows them: fonts the page or the mini game has loaded
     * (`FontFace`, `wx.loadFont`) or generic families such as `sans-serif`. Any family is admitted when not given.
     */
    readonly families?: readonly string[];
    /** Host-declared identity of those fonts, so that caches keep results of other fonts apart. */
    readonly buildIdentity?: string;
    /** Makes the canvas it draws on; `document.createElement('canvas')` unless given. */
    readonly createCanvas?: () => CanvasParagraphCanvas;
    /** Optional shared browser budget for width measurement, layout and raster readback. */
    readonly schedule?: CanvasWorkSchedule;
}
/** Lays out and draws paragraphs with a canvas's 2D context; dispose of it when done. */
export interface CanvasParagraphProvider extends ParagraphProvider {
    dispose(): void;
}
/** Lays out and draws paragraphs with a canvas's 2D context, with no WebAssembly. */
export function createCanvasParagraphProvider(options?: CanvasParagraphProviderOptions): CanvasParagraphProvider;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/paragraph/ParagraphProviderChoice.d.ts' {
import { type CanvasKitParagraphProvider, type CanvasKitParagraphProviderOptions } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasKitParagraphProvider.d.ts';
import { type CanvasParagraphProvider, type CanvasParagraphProviderOptions } from '__egret_types_egret2d__/packages/engine/dist/web/paragraph/CanvasParagraphProvider.d.ts';
/** The two paragraph providers of `@egret/engine/web/paragraph`. */
export type ParagraphBackend = 'canvaskit' | 'canvas';
/**
 * Why a provider was chosen. `asked`: the caller named it. `no-loader`: no way to load CanvasKit was given.
 * `no-webassembly`, `mini-game`, `low-memory`: the device was judged unable to afford CanvasKit. `loaded`: CanvasKit
 * loaded. `load-failed`: loading or starting CanvasKit failed, and the canvas provider took its place.
 */
export type ParagraphBackendReason = 'asked' | 'no-loader' | 'no-webassembly' | 'mini-game' | 'low-memory' | 'loaded' | 'load-failed';
/** What the choice reads of the device. Each field left out is read from the global object. */
export interface ParagraphDevice {
    /** Whether a `WebAssembly` global with `instantiate` exists. */
    readonly webAssembly?: boolean;
    /** Whether the code runs in a WeChat mini game: a `wx` global with `getSystemInfoSync`. */
    readonly miniGame?: boolean;
    /** `navigator.deviceMemory`, in gigabytes, where the browser gives it. */
    readonly deviceMemory?: number;
}
/** How to choose: which provider is wanted, how to load CanvasKit, and the canvas provider's options. */
export interface ParagraphProviderChoiceOptions {
    /** Which provider to use: CanvasKit, the canvas, or (the default) whichever the device can afford. */
    readonly prefer?: 'auto' | ParagraphBackend;
    /**
     * Loads CanvasKit and the font bytes, and returns the options of `createCanvasKitParagraphProvider`. Called only
     * when CanvasKit is chosen, so a device given the canvas provider downloads neither the module nor the fonts.
     */
    readonly loadCanvasKit?: () => Promise<CanvasKitParagraphProviderOptions>;
    /** Options of `createCanvasParagraphProvider`, used when the canvas provider is chosen. */
    readonly canvas?: CanvasParagraphProviderOptions;
    /** At or below this many gigabytes of device memory the canvas provider is chosen. 2 when not given. */
    readonly lowMemory?: number;
    /** What is known of the device, in place of what the global object says. */
    readonly device?: ParagraphDevice;
}
/** The provider chosen, which of the two it is, and why. */
export interface ParagraphProviderChoice {
    readonly backend: ParagraphBackend;
    readonly reason: ParagraphBackendReason;
    readonly provider: CanvasKitParagraphProvider | CanvasParagraphProvider;
    /** For `load-failed`, what loading or starting CanvasKit threw. */
    readonly cause?: unknown;
}
/**
 * Creates the paragraph provider the device can afford. Both providers take the same requests and give the same
 * metrics and geometry; the canvas provider needs no WebAssembly, refuses right-to-left text, and lays out with the
 * fonts the page or the mini game has registered.
 */
export function chooseParagraphProvider(options?: ParagraphProviderChoiceOptions): Promise<ParagraphProviderChoice>;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/resources.d.ts' {
import type { ManifestByteSource } from '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestByteSource.d.ts';
import type { BrowserPngPorts, ManifestTextureProvider } from '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserTextureProvider.d.ts';
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { ContentLoader } from '__egret_types_egret2d__/packages/engine/dist/resources.d.ts';
import type { AdmittedResourceManifest } from '__egret_types_egret2d__/packages/contracts/dist/resources/index.d.ts';
import type { ManifestByteSourceOptions, ManifestByteSourceStatus } from '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestByteSource.d.ts';
import type { ManifestTextureProviderStatus } from '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserTextureProvider.d.ts';
import type { Ktx2TextureOptions2D } from '__egret_types_egret2d__/packages/engine/dist/web/ktx2/BrowserKtx2.d.ts';
export { createManifestByteSource } from '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestByteSource.d.ts';
export type { ManifestByteSource, ManifestByteSourceOptions, ManifestByteSourceStatus } from '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestByteSource.d.ts';
export type { ManifestTextureProvider, ManifestTextureProviderStatus } from '__egret_types_egret2d__/packages/engine/dist/web/resources/BrowserTextureProvider.d.ts';
/** A manifest texture provider to make: the ports it decodes with. */
export interface ManifestTextureProviderOptions {
    readonly ports?: BrowserPngPorts;
}
/** Source authentication precedes every caller-controlled options read. */
export function createManifestTextureProvider(source: ManifestByteSource, options?: ManifestTextureProviderOptions): ManifestTextureProvider;
/** A content loader for a manifest in the browser: its status, and a call that closes it. */
export interface ManifestContentLoader extends ContentLoader {
    close(): Promise<void>;
    /** The byte source and image providers. Older loader implementations may omit KTX2 counters. */
    getStatus(): Readonly<{
        source: ManifestByteSourceStatus;
        provider: ManifestTextureProviderStatus;
        /** The built-in loader reports zero counters when the manifest has no KTX2 images. */
        ktx2?: ManifestTextureProviderStatus;
    }>;
}
/** Where a manifest's files are, as for its byte source, and how its KTX2 images are transcoded. */
export interface ManifestContentLoaderOptions extends ManifestByteSourceOptions {
    /**
     * The transcoder of the manifest's KTX2 images, which the loader borrows and never closes, and the block formats of
     * the Host that draws them, best given as `() => host.compressedPageFormats ?? []`: a function is called as each image is
     * decoded, a list read then. A manifest with KTX2 images is refused without it when the loader is made, with
     * `CONTENT_KTX2_TRANSCODER_REQUIRED`.
     */
    readonly ktx2?: Ktx2TextureOptions2D;
}
/**
 * Integrity-checked PNG, KTX2 and UTF-8 transport plus the DOM-free content assembly. KTX2 images, those of the
 * `egret.ktx2-uastc` importer, are transcoded with `options.ktx2`.
 */
export function createManifestContentLoader(engine: Engine, manifest: AdmittedResourceManifest, options: ManifestContentLoaderOptions): ManifestContentLoader;
export { createManifestFontContentLoader } from '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestFontContentLoader.d.ts';
export type { ManifestFontContentLoader } from '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestFontContentLoader.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestFontContentLoader.d.ts' {
import type { Engine } from '__egret_types_egret2d__/packages/engine/dist/index.d.ts';
import type { FontContentLoader } from '__egret_types_egret2d__/packages/engine/dist/resources.d.ts';
import type { AdmittedResourceManifest } from '__egret_types_egret2d__/packages/contracts/dist/resources/index.d.ts';
import type { ManifestByteSource, ManifestByteSourceOptions } from '__egret_types_egret2d__/packages/engine/dist/web/resources/ManifestByteSource.d.ts';
/** A font content loader for a manifest, with the byte source it reads from. */
export interface ManifestFontContentLoader {
    readonly loader: FontContentLoader;
    readonly source: ManifestByteSource;
    close(): Promise<void>;
}
/** Fonts share the authenticated byte transport and the Engine's existing resource manager. */
export function createManifestFontContentLoader(engine: Engine, manifest: AdmittedResourceManifest, options: Omit<ManifestByteSourceOptions, 'profile'>): ManifestFontContentLoader;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/semantics.d.ts' {
export { createBrowserSemantics } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserSemantics.d.ts';
export type { BrowserSemantics, BrowserSemanticsOptions } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserSemantics.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserSemantics.d.ts' {
import type { UiSemantics } from '__egret_types_egret2d__/packages/engine/dist/semantics.d.ts';
/** Browser semantics to make: the semantic tree, the canvas and its size, its label, and what is called on an error. */
export interface BrowserSemanticsOptions {
    readonly semantics: UiSemantics;
    /** The canvas the Engine draws on. Its CSS rectangle is mapped to the logical width and height. */
    readonly canvas: HTMLCanvasElement;
    /** The logical size the bounds of the nodes are given in. */
    readonly width: number;
    readonly height: number;
    /** The accessible name of the canvas, set only when it has none. */
    readonly label?: string;
    /**
     * Told when an action a node performed failed, and when the adapter has stopped because the
     * page refused it. Without it the failure is reported to the page as an uncaught error.
     */
    readonly onError?: (cause: unknown) => void;
}
/** The semantic tree projected as elements over the canvas, for screen readers: sync it after the tree changes. */
export interface BrowserSemantics {
    readonly state: 'active' | 'closed';
    /** The element that holds the projection. It is invisible and takes no pointer. */
    readonly container: HTMLElement;
    /** The element a published node is projected to. */
    elementOf(id: string): HTMLElement | undefined;
    /** Measures the canvas again. When the logical stage itself changes size, give its new width and height. */
    sync(size?: {
        readonly width: number;
        readonly height: number;
    }): void;
    dispose(): void;
}
/**
 * Projects a semantic tree to the page, for assistive technology. The canvas stays the one element
 * with the keyboard: it owns an invisible container of elements laid over it, one for each
 * published node, and names the focused one as its active descendant. Nothing here draws, and a
 * pointer goes through to the canvas.
 */
export function createBrowserSemantics(options: BrowserSemanticsOptions): BrowserSemantics;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/text.d.ts' {
/** Explicit browser text adapter; importing this entry performs no DOM work. */
export { createCanvasTextRasterProvider } from '__egret_types_egret2d__/packages/engine/dist/web/text/CanvasTextRasterProvider.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/text/CanvasTextRasterProvider.d.ts' {
import type { TextRasterProvider } from '__egret_types_egret2d__/packages/engine/dist/text.d.ts';
import type { CanvasWorkSchedule } from '__egret_types_egret2d__/packages/engine/dist/web/text/browserTextWork.d.ts';
export interface CanvasTextRasterProviderOptions {
    /** Optional shared browser budget for actual Canvas measurements and readbacks. */
    readonly schedule?: CanvasWorkSchedule;
    /** Game labels may use native defaults omitted by older Canvas implementations; strict WC1 is the default. */
    readonly compatibility?: 'game-labels';
}
/** Caller-owned fonts and explicit cache invalidation; no font loading. */
export function createCanvasTextRasterProvider(options?: CanvasTextRasterProviderOptions): TextRasterProvider;
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/video.d.ts' {
export { createBrowserVideo } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserVideo.d.ts';
export type { BrowserVideo, BrowserVideoOptions, BrowserVideoSource } from '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserVideo.d.ts';
}
declare module '__egret_types_egret2d__/packages/engine/dist/web/platform/BrowserVideo.d.ts' {
import type { Video } from '__egret_types_egret2d__/packages/engine/dist/video.d.ts';
import type { AssetManager } from '__egret_types_egret2d__/packages/runtime/dist/index.d.ts';
/** One file of a film offered in several: its address and, when known, its media type. */
export interface BrowserVideoSource {
    readonly src: string;
    readonly type?: string;
}
/** A browser video to make: its assets, its source or stream or element, and whether it loops, is muted and how loud. */
export interface BrowserVideoOptions {
    /** The Engine's assets, which lease each picture as a texture. */
    readonly assets: AssetManager;
    /** A file to play, or a stream such as a canvas's or a camera's, or a video element of the page's own. One of the three. */
    /**
     * One address, or the same film in several files to choose from, as `<source>` elements give them: the first the
     * browser can play is played, and one that fails to load gives way to the next. A file's `type` (`video/webm`, say)
     * lets the browser pass over what it cannot play without loading it. When none of them can be played the video is
     * `failed`, and a `play()` asked of it is refused.
     */
    readonly src?: string | readonly (string | BrowserVideoSource)[];
    readonly stream?: MediaStream;
    readonly element?: HTMLVideoElement;
    readonly loop?: boolean;
    /** Defaults to true: a page plays a muted video without waiting for a press. */
    readonly muted?: boolean;
    readonly volume?: number;
    /** Pictures wider than this are scaled down to it before they become textures, to keep each upload small. Defaults to 1280. */
    readonly maxWidth?: number;
    /** For a file from another origin that allows it. */
    readonly crossOrigin?: 'anonymous' | 'use-credentials';
}
/** A video played by a video element, its pictures leased as textures. */
export interface BrowserVideo extends Video {
    /** The page's video element the pictures are read from. */
    readonly element: HTMLVideoElement;
}
/**
 * A video played by a page's video element and shown as a display object. Each picture the element presents is drawn
 * into a canvas of the size it is shown at, read back, and leased as a texture; a picture not yet changed is not read.
 */
export function createBrowserVideo(options: BrowserVideoOptions): BrowserVideo;
}
