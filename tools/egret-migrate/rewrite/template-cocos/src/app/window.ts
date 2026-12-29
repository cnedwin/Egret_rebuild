/**
 * The window of the game, to the part of a unit. The engine gives its stage whole units, and draws each a little larger where
 * they leave some of the window, so that all pixels are mixed once more. The canvas of Cocos has a pixel for each one of the
 * window. For the same here the stage is given a unit or a few more than the window shows. They lie beside it, and the
 * interface goes by what is seen.
 */
import type { SkinBox, SkinUi } from '@egret/2d';
import { STAGE } from '../stage.ts';
import { isInHand, seenIn, sharpness } from './sharpness.ts';

/**
 * The units of a side that shows `seen` of them at least and ends where a pixel does, both of the canvas, which has `pixels`
 * for a unit, and of the screen, which has `zoom` for one of those. The engine leaves the last pixel out where the stage
 * covers 9/16 of it or less, and the page ends the canvas on a whole pixel of the screen.
 */
export function sideFor(seen: number, pixels: number, zoom: number): number {
  let [side, off] = [seen, Infinity];
  for (let units = Math.ceil(seen - 1e-6), tries = 0; off > 1e-6 && tries < 16; units++, tries++) {
    const drawn = Math.ceil(units * pixels - 9 / 16),
      wide = Math.max(units, drawn / pixels),
      left = Math.abs(Math.round(wide * pixels * zoom) - drawn * zoom);
    if (left < off) [side, off] = [wide, left];
  }
  return side;
}

/** Has what goes by the middle of a box stand there to the part of a unit, as in Cocos. The engine gives it whole ones. */
export function keepFractions(ui: SkinUi): void {
  const one = ui.box({ in: ui.game.ui });
  let made: object | null = one;
  while (made !== null && !Object.hasOwn(made, 'isPlain')) made = Object.getPrototypeOf(made) as object | null;
  if (made !== null) Object.defineProperty(made, 'isPlain', { get: () => false, configurable: true });
  one.dispose();
}

/** Has the game and its interface follow the window, now and each time that it takes another size. */
export function followWindow(ui: SkinUi): void {
  const { game } = ui,
    around = game.canvas.parentElement,
    pixels = sharpness(),
    // A mini game and an installed game have no page, and a page that the game is a part of places the canvas itself.
    frame = around?.style?.position === 'fixed' && pixels !== 'screen' ? around : undefined,
    { fit, orientation }: { readonly fit: string; readonly orientation?: string } = STAGE,
    // Where Cocos fits both sides of its stage, or neither, its canvas is the design in every window. Else it is the window.
    isDesign = fit === 'expand' || fit === 'fixedWide',
    { get: wholeOf } = Object.getOwnPropertyDescriptor(game, 'screen')!,
    screen = ui.screen.bind(ui),
    screens = new Set<SkinBox>();
  let seen = game.screen;
  const place = () => (isDesign ? { width: STAGE.width, height: STAGE.height } : seen);

  /** Makes the frame of the canvas as much larger than the window as it takes, and finds out what is seen of the stage. */
  function fitFrame(frame: HTMLElement, pixels: number): void {
    const { style } = frame;
    Object.assign(style, { left: '0', top: '0', width: '100%', height: '100%' });
    const { width: across, height: down } = frame.getBoundingClientRect(),
      { width, height, scale, isTurned } = seenIn({ width: across, height: down }, isInHand(), STAGE),
      isOwn = [width - STAGE.width, height - STAGE.height].map(one => Math.abs(one) < 1e-6);
    // What shows the design and no more is whole as it is. In a window of the other shape on a desk it stands in the middle.
    if (!(across > 0 && down > 0) || isOwn.every(Boolean)) return;
    const zoom = (scale * devicePixelRatio) / pixels,
      sides = [width, height].map((one, i) => (isOwn[i] ? one : sideFor(one, pixels, zoom)) * scale),
      [wide, high] = (isTurned ? sides.reverse() : sides) as [number, number];
    Object.assign(style, { width: `${wide}px`, height: `${high}px` });
    // Turned a quarter in the hand, a wide stage begins at the right edge of the window, and a high one at the lower edge.
    if (isTurned && orientation === 'landscape') style.left = `${across - wide}px`;
    else if (isTurned) style.top = `${down - high}px`;
    seen = { x: (STAGE.width - width) / 2, y: (STAGE.height - height) / 2, width, height };
    Object.assign(game.ui, { x: -seen.x, y: -seen.y });
  }
  function follow(): void {
    seen = wholeOf!.call(game);
    if (frame) fitFrame(frame, pixels as number);
    for (const box of screens) {
      // Words stand on whole pixels of the screen, which may be others now.
      box.layOutAgain();
      box.place(place());
    }
  }

  keepFractions(ui);
  ui.screen = options => {
    if (options?.layer !== undefined || options?.area !== undefined) return screen(options);
    const box = ui.box({ ...options, in: game.ui, ...place() });
    screens.add(box);
    box.own(() => screens.delete(box));
    return box;
  };
  Object.defineProperty(game, 'screen', { get: () => seen });
  if (frame) {
    Object.defineProperty(ui, 'density', { get: () => pixels });
    addEventListener('resize', follow);
  }
  game.browser.onScreenChange(follow);
  follow();
}
