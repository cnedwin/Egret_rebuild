// SPDX-License-Identifier: Apache-2.0
// Windows over the game, one above another, each on a shade that takes the touches meant for what is under it; and toasts.
import { Sprite } from '@egret/engine';
import type { MotionEasing } from '@egret/engine';
import { hitTestStage } from '../internal/stageQueries.js';
import { SkinBox, layoutOf, windowBox } from './box.js';
import type { SkinButtonParts, Skin } from './button.js';
import type { SkinLayout } from './layout.js';
import { run, wait, type Move } from './moves.js';
import { lengthIn, placeOf, said, type SkinLength, type SkinPlace, type SkinSize } from './part.js';
import type { SkinUi } from './ui.js';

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
/** What nobody said otherwise. */
const USUAL = {
  ...{ shade: 0, dim: 0.6, shadeIn: 0.18, shadeOut: 0.14, tapOutside: true },
  enter: { scale: 0.72, alpha: 0, seconds: 0.26, ease: 'backOut' } as SkinPopupMove,
  leave: { scale: 0.8, alpha: 0, seconds: 0.14, ease: 'quadIn' } as SkinPopupMove
};

/** A window: put parts in its `body`. */
export class SkinPopup<Result = unknown> {
  /** The window itself: a box that is as large as what is put in it, unless its options say how large. */
  readonly body: SkinBox;
  /** Resolves when it is gone, with what `close` was given. */
  readonly closed: Promise<Result | undefined>;
  readonly #ui: SkinUi;
  readonly #options: typeof USUAL & SkinPopupOptions<Result>;
  readonly #screen: SkinBox;
  readonly #shade: Sprite;
  readonly #mover: SkinBox;
  readonly #stack: SkinPopup<never>[];
  #moves: Move[] = [];
  #closing = false;
  #resolve!: (result: Result | undefined) => void;
  /** How far it is from its place while it moves. */
  #off = { x: 0, y: 0 };

  constructor(ui: SkinUi, layer: Sprite, stack: SkinPopup<never>[], options: SkinPopupOptions<Result>) {
    const { game } = ui,
      input = game.browser.pointer!;
    this.#ui = ui;
    this.#stack = stack;
    this.#options = { ...USUAL, ...said(options) };
    this.closed = new Promise(resolve => void (this.#resolve = resolve));
    const { shade: color, dim, shadeIn, enter } = this.#options;
    this.#screen = windowBox(ui, layer);
    const shade = (this.#shade = new Sprite()),
      cover = (): void => {
        const { width, height } = this.#screen.area;
        shade.hitArea = { x: 0, y: 0, width, height };
        shade.graphics.clear().beginFill(color).drawRect(0, 0, width, height).endFill();
      };
    this.#screen.addChild(shade);
    cover();
    this.#screen.onSize(cover);
    shade.touchEnabled = true;
    shade.alpha = 0;
    shade.on(input.events.end, ({ payload }) => {
      if (this.#options.tapOutside && hitTestStage(game.browser.stage, payload.globalX, payload.globalY) === shade)
        this.close();
    });
    // Moves alone, so that the place, and what the game does with the window itself, are left as they are.
    const place = placeOf(options),
      { minWidth, minHeight, maxWidth, maxHeight } = place,
      given = (...sides: (keyof SkinPlace)[]): boolean => sides.some(side => place[side] !== undefined),
      frame = new SkinBox(ui, {
        ...(!given('x', 'left', 'right') && { centerX: 0 }),
        ...(!given('y', 'top', 'bottom') && { centerY: 0 }),
        ...place,
        in: this.#screen
      }),
      mover = (this.#mover = new SkinBox(ui, { in: frame, loose: true })),
      fit = ({ width, height }: SkinSize): void =>
        mover.place({ width, height, anchor: [width / 2, height / 2], x: width / 2, y: height / 2 });
    fit(frame.area);
    frame.onSize(fit);
    // The window is as large as its body, or the body as large as the window where its place decides that.
    this.body = new SkinBox(ui, {
      ...{ in: mover, solid: true, minWidth, minHeight, maxWidth, maxHeight, ...layoutOf(options) },
      ...((given('width') || (given('left') && given('right'))) && { width: '100%' }),
      ...((given('height') || (given('top') && given('bottom'))) && { height: '100%' })
    });
    this.body.onSize(({ width, height }) => frame.natural({ width, height }));
    const { scale = 1, alpha = 1, x = 0, y = 0, seconds, ease } = enter,
      { width, height } = mover.area;
    this.#off = { x, y };
    mover.place({ scale, alpha, x: width / 2 + x, y: height / 2 + y });
    this.#moves = [
      run(mover, shadeIn, 'linear', share => void (shade.alpha = dim * share)),
      this.move({ seconds, ease }, () => ui.call(options.onOpened))
    ];
    stack.push(this as unknown as SkinPopup<never>);
  }
  /** Runs from where the window is to another pose. */
  private move(
    { scale = 1, alpha = 1, x = 0, y = 0, seconds, ease = 'linear' }: SkinPopupMove,
    done: () => void
  ): Move {
    const mover = this.#mover,
      from = { ...this.#off, scale: mover.scaleX, alpha: mover.alpha },
      show = (share: number): void => {
        const at = (start: number, end: number): number => start + (end - start) * share,
          { width, height } = mover.area,
          size = at(from.scale, scale);
        this.#off = { x: at(from.x, x), y: at(from.y, y) };
        mover.scaleX = mover.scaleY = size;
        mover.alpha = Math.min(1, Math.max(0, at(from.alpha, alpha)));
        mover.moveTo(this.#off.x + (width - width * size) / 2, this.#off.y + (height - height * size) / 2);
      };
    return run(mover, seconds, ease, show, done);
  }
  /** True from `close` on. The window takes no more touches then. */
  get closing(): boolean {
    return this.#closing;
  }
  /** Closes the window, also while it still opens, and gives back a result. */
  close(result?: Result): void {
    if (this.#closing) return;
    this.#closing = true;
    const { shadeOut, leave, onClosed } = this.#options,
      shade = this.#shade,
      dark = shade.alpha;
    this.#stack.splice(this.#stack.indexOf(this as unknown as SkinPopup<never>), 1);
    for (const move of this.#moves) move.stop();
    this.#mover.touchChildren = false;
    let left = 2;
    const gone = (): void => {
      if (--left === 0) this.#screen.dispose();
    };
    this.#moves = [
      run(this.#screen, shadeOut, 'linear', share => void (shade.alpha = dark * (1 - share)), gone),
      this.move(leave, () => {
        this.#ui.call(onClosed, result);
        this.#resolve(result);
        gone();
      })
    ];
  }
  /** What the back key does: closes it, if `back` lets it. */
  back(): void {
    if (this.#options.back ?? this.#options.tapOutside) this.close();
  }
}
/** The windows of a screen. Make them after the screen: later lies above. */
export class SkinPopups {
  /** What holds the windows: hide it to hide them all. */
  readonly view: Sprite;
  /** The open windows, the one on top last. */
  readonly stack: SkinPopup<never>[] = [];
  readonly #ui: SkinUi;
  readonly #style: SkinPopupStyle;
  constructor(ui: SkinUi, style: SkinPopupStyle & { readonly layer?: Sprite | undefined } = {}) {
    this.#ui = ui;
    this.#style = style;
    this.view = (style.layer ?? ui.game.ui).addChild(new Sprite());
  }
  /** Opens a window over those that are open. */
  open<Result = unknown>(options: SkinPopupOptions<Result> = {}): SkinPopup<Result> {
    return new SkinPopup<Result>(this.#ui, this.view, this.stack, { ...this.#style, ...said(options) });
  }
  /** For the back key: the window on top closes, unless it only closes by its own buttons. False if none was open. */
  back(): boolean {
    const top = this.stack.at(-1);
    top?.back();
    return top !== undefined;
  }
  /** Closes every open window. */
  closeAll(): void {
    for (const popup of [...this.stack]) popup.close();
  }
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
interface Toast {
  readonly box: SkinBox;
  /** The wait after which it goes. */
  readonly end: Move;
  move: Move | undefined;
}
/** Short notes that come up over everything, take no touch and go by themselves. */
export class SkinToasts {
  readonly #ui: SkinUi;
  readonly #screen: SkinBox;
  readonly #skin: Skin<Pick<SkinButtonParts, 'label'>>;
  readonly #options: {
    readonly top: SkinLength;
    readonly step: number;
    readonly most: number;
    readonly seconds: number;
  };
  readonly #live: Toast[] = [];
  constructor(
    ui: SkinUi,
    {
      skin = ui.skins.toast,
      layer = ui.game.ui,
      top = '33%',
      step = 76,
      most = 3,
      seconds = 1.7
    }: SkinToastOptions = {}
  ) {
    this.#ui = ui;
    this.#skin = skin;
    this.#options = { top, step, most, seconds };
    this.#screen = windowBox(ui, layer);
    this.#screen.touchChildren = false;
  }
  /** Shows a text for a while. */
  show(text: string): void {
    const { step, most, seconds } = this.#options;
    let top = Math.round(lengthIn(this.#options.top, this.#screen.area.height));
    const box = new SkinBox(this.#ui, { in: this.#screen, centerX: 0, top, alpha: 0 }),
      toast: Toast = { box, end: wait(box, seconds, () => this.drop(toast)), move: undefined };
    this.#ui.dress(box, this.#skin).label?.set({ text });
    this.#live.push(toast);
    if (this.#live.length > most) this.drop(this.#live[0]!);
    for (const each of [...this.#live].reverse()) {
      if (each !== toast) top -= Math.max(step, each.box.height);
      each.move?.stop();
      each.move = this.slide(each.box, top, 1, 0.16, 'sineOut');
    }
  }
  private slide(
    box: SkinBox,
    to: number,
    alpha: number,
    seconds: number,
    easing: MotionEasing,
    done?: () => void
  ): Move {
    const top = box.spot.top as number,
      seen = box.alpha;
    return run(
      box,
      seconds,
      easing,
      share => {
        box.alpha = seen + (alpha - seen) * share;
        box.place({ top: top + (to - top) * share });
      },
      done
    );
  }
  private drop(toast: Toast): void {
    const index = this.#live.indexOf(toast),
      { box, end, move } = toast;
    if (index < 0) return;
    this.#live.splice(index, 1);
    end.stop();
    move?.stop();
    this.slide(box, (box.spot.top as number) - 30, 0, 0.2, 'linear', () => box.dispose());
  }
}
