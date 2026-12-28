// Light, shadow, blur and colour on a part of the stage, pictures painted once by code, and photographs of the stage.
import { Matrix, Sprite, copyImageData2DPixels, type DisplayObject, type Graphics, type PlayGame, type RenderEffect2D } from '@egret/2d';
import { sparing, sparingPhoto } from './frames.ts';
import { look, type Art } from './picture.ts';
import { coloursOf, dress } from './shading.ts';
export { prepareEffects } from './shading.ts';

/** The light around a thing, or its shadow, in the numbers that the glow and shadow filters of Egret 5 take. */
export interface Halo {
  readonly color: number;
  /** 1 unless given. */
  readonly alpha?: number;
  /** How far it reaches, in stage units; 6 unless given. */
  readonly blur?: number;
  /** How far it reaches up and down when that differs; only `haloed` keeps to it. */
  readonly blurY?: number;
  /** 2 unless given. */
  readonly strength?: number;
  /** A shadow lies this far away, in the direction `angle`: degrees, clockwise from the right. */
  readonly distance?: number;
  readonly angle?: number;
}
/** What `setEffect` does to a node and to everything in it, taken as one picture. */
export interface Effect {
  /** How far it is blurred, in stage units, as the `blurX` of the filter of Egret 5. */
  readonly blur?: number;
  /** How far up and down when that differs, down to 0. */
  readonly blurY?: number;
  /** Four rows of five numbers: what red, green, blue and alpha come from, and what is added, 0 to 255. */
  readonly matrix?: readonly number[];
  readonly halo?: Halo;
  /** Fades the node as a whole, so that things that overlap in it do not show through each other. */
  readonly alpha?: number;
  /** The scale the node is shown at: effects are measured on the stage, and do not shrink with the node. */
  readonly scale?: number;
}

const PLAIN = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
  parts = (color: number): number[] => [(color >> 16) & 255, (color >> 8) & 255, color & 255],
  /** Where a point lies that is so far away in a direction in degrees. */
  away = (degrees: number, far: number): [number, number] => {
    const turn = (degrees * Math.PI) / 180;
    return [Math.cos(turn) * far, Math.sin(turn) * far];
  },
  beside = ({ distance = 0, angle = 0 }: Halo): [number, number] => away(angle, distance);
/** The matrix that takes colours away. */
export const GRAY: readonly number[] = [0.3, 0.6, 0.1, 0, 0, 0.3, 0.6, 0.1, 0, 0, 0.3, 0.6, 0.1, 0, 0, 0, 0, 0, 1, 0];
/** The matrix that multiplies by a colour. */
export const tinted = (color: number): number[] => PLAIN.map((v, i) => (i % 6 || i > 12 ? v : parts(color)[i / 6]! / 255));
/** The matrix that leaves only the outline, filled with a colour. */
export const filled = (color: number): number[] => PLAIN.map((v, i) => (i > 14 ? v : i % 5 === 4 ? parts(color)[(i - 4) / 5]! : 0));

/**
 * Gives a node an effect, or none when `effect` is left out; a mask it has stays. With `{}` it is only drawn apart, so
 * that what erases inside it leaves the stage alone.
 *
 * A `matrix` alone costs next to nothing, and any number of nodes may have one: they are coloured as they are drawn.
 * Every other effect, and a shape for a mask, is a picture drawn apart. A frame takes 32 of those, and an installed game
 * 8; one with more is not drawn, and the last one stays on the screen: use `haloed` for lights that come in numbers. A
 * matrix counts among them too when it is on a node with a mask or a shader of its own, when something in it is blended
 * or has an effect, or when it makes an alpha of colours; and one that is not `GRAY`, `tinted` or `filled` but cuts
 * colours off or fades, on anything but one picture: a `Bitmap`, a `NineSliceBitmap` or a `SkinPicture`.
 */
export function setEffect(node: DisplayObject, effect?: Effect): void {
  if (effect === undefined) {
    dress(node);
    return;
  }
  const { blur = 0, blurY = blur, matrix = PLAIN, halo, alpha = 1, scale = 1 } = effect,
    [across, down] = [blur * scale, blurY * scale],
    isBlurred = across > 0 || down > 0,
    // The blur of the engine is the same to every side, and reaches no further than 8.
    isWide = isBlurred && (across !== down || across > 8),
    made: { -readonly [Key in keyof RenderEffect2D]: RenderEffect2D[Key] } = {};
  if (matrix !== PLAIN || alpha !== 1) made.colorMatrix = matrix.map((v, i) => (i > 14 ? v * alpha : v));
  if (halo !== undefined) {
    const [x, y] = beside(halo);
    // This light falls off in a straight line, that of Egret 5 in a curve: half the reach comes closest. Its strength
    // and alpha are one number there, and what is more than 1 of it is lost.
    made.glow = {
      color: halo.color,
      blur: Math.min(16, ((halo.blur ?? 6) / 2) * scale),
      strength: (halo.strength ?? 2) * (halo.alpha ?? 1),
      offsetX: x * scale,
      offsetY: y * scale
    };
  }
  if (isBlurred) {
    const plain = { ...made, blurRadius: Math.max(1, Math.min(8, Math.round((across + down) / 2))) };
    dress(node, isWide ? { plain, rest: Object.keys(made).length ? made : undefined, blur: [across, down] } : { plain });
  } else if (effect.matrix !== undefined && halo === undefined && alpha === 1) dress(node, { plain: made, colours: coloursOf(matrix) });
  // An identity still draws the node apart.
  else dress(node, { plain: { colorMatrix: PLAIN, ...made } });
}

/** Where the light at a point comes from, as measured in Egret 5: six rings, weaker further out, and a little more from the right. */
const LOOKS = [1, 2, 3, 4, 5, 6].flatMap(ring => {
  const share = (7 - ring) / 22.75 / 24,
    around = Array.from({ length: 24 }, (_, i) => [...away(i * 15, ring / 7), share] as const),
    more = Array.from({ length: 4 }, (_, i) => [...away(-3.75 - i * 7.5, ring / 7), share / 2] as const);
  return [...around, ...more];
});
/** A picture with its light in it, and how far it reaches beyond the old one. */
export interface Lit {
  readonly art: Art;
  readonly left: number;
  readonly top: number;
}
// `haloed` counts light in whole numbers, this many to 1. Those of a row are the digits of one long number, 12 to each, so
// that one product adds up a whole row. It is quick even where scripts are not compiled, as in a native export for iOS.
const FINE = 2 ** 39,
  digitsOf = (value: number): string => value.toString(16).padStart(12, '0'),
  longOf = (all: readonly string[]): bigint => BigInt(`0x${all.join('')}`);
/** To be called between the steps of long work: it lets the game go on for a moment when 8 ms are over. */
function pauses(): () => Promise<void> | undefined {
  let since = performance.now();
  const goOn = async (): Promise<void> => {
    await new Promise<void>(go => setTimeout(go, 0));
    since = performance.now();
  };
  return () => (performance.now() - since < 8 ? undefined : goOn());
}
/**
 * Paints a light or a shadow into a picture, once. The new picture is larger: put it `left` and `top` nearer to the
 * corner than the old one. It may be blended, and any number of them costs no effect. The game goes on meanwhile.
 */
export async function haloed(game: PlayGame, art: Art, halo: Halo): Promise<Lit> {
  const { color, alpha = 1, blur = 6, blurY = blur, strength = 2 } = halo,
    { imageData, sourceRect, width, height } = art.value,
    [dx, dy] = beside(halo),
    [left, top] = [Math.max(0, Math.ceil(blur - dx)), Math.max(0, Math.ceil(blurY - dy))],
    across = width + left + Math.max(0, Math.ceil(blur + dx)),
    down = height + top + Math.max(0, Math.ceil(blurY + dy)),
    from = copyImageData2DPixels(imageData),
    pixel = (x: number, y: number): number => ((y + sourceRect.y) * imageData.width + x + sourceRect.x) * 4,
    reach = new Map<string, { readonly x: number; readonly y: number; part: number }>();
  for (const [lookX, lookY, share] of LOOKS) {
    // What is seen in one direction lights a point in the other. Between pixels, the four around have their part.
    const x = dx - lookX * blur,
      y = dy - lookY * blurY;
    for (const [px, py] of [[0, 0], [1, 0], [0, 1], [1, 1]].map(([cx, cy]) => [Math.floor(x) + cx!, Math.floor(y) + cy!] as const)) {
      const key = `${px} ${py}`,
        part = share * (1 - Math.abs(x - px)) * (1 - Math.abs(y - py)),
        known = reach.get(key);
      if (known !== undefined) known.part += part;
      else if (part > 0) reach.set(key, { x: px, y: py, part });
    }
  }
  const pause = pauses(),
    none = BigInt(0),
    looks = [...reach.values()],
    nearest = Math.min(...looks.map(({ x }) => x)),
    span = Math.max(...looks.map(({ x }) => x)) - nearest + 1,
    // What a row of the picture gives to the one that lies `y` lower.
    lamps = [...new Set(looks.map(({ y }) => y))].map(y => {
      const row = Array<string>(span).fill(digitsOf(0));
      for (const look of looks) if (look.y === y) row[look.x - nearest] = digitsOf(Math.ceil(look.part * FINE));
      return { y, row: longOf(row) };
    }),
    codes = Array.from({ length: 256 }, (_, code) => digitsOf(code)),
    covers: bigint[] = [];
  for (let y = 0; y < height; y++) {
    const row: string[] = [];
    for (let i = pixel(0, y) + 3, end = i + 4 * width; i < end; i += 4) row.push(codes[from[i]!]!);
    covers.push(longOf(row));
    await pause();
  }
  const [red, green, blue] = parts(color) as [number, number, number],
    page = new Uint8Array(across * down * 4);
  /** What a point gets under this much light, as one number: its three codes and its alpha. `own` is how much it covers. */
  function lit(at: number, own: number, light: number): number {
    const add = Math.min(1, (light / 255) * strength * alpha) * (1 - own),
      all = own + add,
      mix = (code: number, i: number): number => (own === 0 ? code : Math.round((from[at + i]! * own + code * add) / all));
    return all === 0 ? 0 : ((mix(red, 0) << 16) | (mix(green, 1) << 8) | mix(blue, 2)) * 256 + Math.round(all * 255);
  }
  for (let y = 0, to = 0; y < down; y++) {
    let sum = none;
    for (const { y: lower, row } of lamps) sum += (covers[y - top - lower] ?? none) * row;
    const lights = sum.toString(16).padStart(12 * (width + span - 1), '0');
    for (let x = 0; x < across; x++, to += 4) {
      const inside = x >= left && y >= top && x < left + width && y < top + height,
        at = inside ? pixel(x - left, y - top) : 0,
        own = inside ? from[at + 3]! / 255 : 0,
        digit = 12 * (x - left - nearest);
      let light = own === 1 || digit < 0 || digit >= lights.length ? 0 : parseInt(lights.slice(digit, digit + 12), 16) / FINE;
      if (own === 0 && light === 0) continue;
      // The light is what it is when it is added up one by one in numbers of 32 bits, which may be this far from it. Where
      // that makes another colour, it is added up so.
      const off = looks.length * (light * 2 ** -24 + 2 ** -30);
      let point = lit(at, own, light - off);
      if (own !== 1 && point !== lit(at, own, light + off)) {
        light = 0;
        for (const look of looks) {
          const column = x - left - look.x,
            row = y - top - look.y;
          if (column >= 0 && row >= 0 && column < width && row < height)
            light = Math.fround(light + look.part * from[pixel(column, row) + 3]!);
        }
        point = lit(at, own, light);
      }
      for (let i = 3; i >= 0; i--, point /= 256) page[to + i] = point;
    }
    await pause();
  }
  return { art: await game.browser.textureFromPixels(across, down, page), left, top };
}

/** A picture to paint: its size in stage units, and the pixels to a unit, those of the screen unless given. */
export interface PaintOptions {
  readonly width: number;
  readonly height: number;
  readonly density?: number;
  readonly draw: (pen: CanvasRenderingContext2D) => void;
}
/**
 * Paints a picture once with the calls of a 2D canvas: gradients, soft edges and thin lines that do not change. Show it
 * at `width` and `height`. A native export has only boxes, gradients and single plain shapes, without soft edges.
 */
export async function painted(game: PlayGame, given: PaintOptions): Promise<Art> {
  const { width, height, density = densityOf(game), draw } = given;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * density);
  canvas.height = Math.ceil(height * density);
  // Its pixels are read back once: a canvas that lies on the graphics card would have to be fetched from there.
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.scale(density, density);
  draw(pen);
  return game.browser.textureFromCanvas(canvas);
}
/**
 * Draws a box with corners rounded as Egret 5 rounds them, which is a little fuller than `drawRoundRect`; `corner` is
 * twice the radius, as there. Corners that meet on every side make an ellipse.
 */
export function roundBox(g: Graphics, x: number, y: number, width: number, height: number, corner: number, cornerY = corner): Graphics {
  if (corner >= width && cornerY >= height) return g.drawEllipse(x, y, width, height);
  const [rx, ry, right, bottom] = [Math.min(corner, width) / 2, Math.min(cornerY, height) / 2, x + width, y + height];
  g.moveTo(right, bottom - ry).curveTo(right, bottom, right - rx, bottom).lineTo(x + rx, bottom).curveTo(x, bottom, x, bottom - ry);
  return g.lineTo(x, y + ry).curveTo(x, y, x + rx, y).lineTo(right - rx, y).curveTo(right, y, right, y + ry).lineTo(right, bottom - ry);
}
/** Draws the outline of what is seen, from the corner of the picture. The fill is set already. */
type Outline = (g: Graphics) => void;
/** A picture and the shape that is seen of it. */
export interface CutOptions {
  readonly art: Art;
  readonly x?: number;
  readonly y?: number;
  /** The size of the whole picture: its own unless given. */
  readonly width?: number;
  readonly height?: number;
  /** `game.ui` unless given. */
  readonly layer?: Sprite;
  readonly draw: Outline;
}
/**
 * Puts a picture on the stage cut to a shape, by drawing the shape filled with the picture. It is no mask, so any number
 * may be shown. `draw` of what it returns gives it another shape, every frame if need be.
 */
export function cutOut(game: PlayGame, given: CutOptions): { readonly view: Sprite; draw(shape: Outline): void } {
  const { art, x = 0, y = 0, width = art.value.width, height = art.value.height, layer = game.ui, draw } = given,
    view = layer.addChild(new Sprite()),
    size = new Matrix(width / art.value.width, 0, 0, height / art.value.height),
    drawn = (shape: Outline): void => {
      view.graphics.clear().beginBitmapFill(art, size, false);
      shape(view.graphics);
      view.graphics.endFill();
    };
  view.x = x;
  view.y = y;
  view.sharedMaterial = look();
  drawn(draw);
  return { view, draw: drawn };
}

/** What a photograph takes: a box in the node's own units, and the pixels to a unit, those of the screen unless given. */
export interface Shot {
  readonly x?: number;
  readonly y?: number;
  readonly width: number;
  readonly height: number;
  readonly density?: number;
  /**
   * How far the photograph itself is blurred, in the node's own units, as by the blur filter of Egret 5. It costs nothing
   * while it is shown, whereas `setEffect` on a picture as large as the stage may be more than a frame holds in a tall
   * window. What is blurred needs fewer pixels, so it may have fewer than `density` asks for.
   */
  readonly blur?: number;
}
let taken: Promise<unknown> = Promise.resolve();
/**
 * Takes a photograph of a node and all in it on a clear ground, wherever the node is, or while it is on no stage. Make a
 * picture of it with `game.browser.textureFromCanvas`, and release that when it is no longer shown: an installed game
 * has room for 48 MiB of pictures, and loads no other one when they are full. In a page the game holds still for a
 * moment: it is drawn once without the rest, and once more as it was before the screen shows either. An installed game
 * goes on. What it shows at this moment is painted a little with every frame, which may take a second or more on a
 * phone, and the `toDataURL` of the photograph is refused there, as an installed game has nowhere to save a picture.
 */
export function photograph(game: PlayGame, node: DisplayObject, shot: Shot): Promise<HTMLCanvasElement> {
  const photo = taken.then(() => take(game, node, shot));
  taken = photo.catch(() => undefined);
  return photo;
}
/** The canvas of an installed game has no pixels to read. It paints what is on the stage on another one. */
interface PlayerCanvas {
  readonly photograph?: (size: { readonly width: number; readonly height: number; readonly density: number }) => Promise<HTMLCanvasElement>;
}
/** How a node is taken, wherever it stands and also while it is hidden or faded. */
const UNMOVED = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, skewY: 0, anchorOffsetX: 0, anchorOffsetY: 0, alpha: 1, visible: true };
async function take(game: PlayGame, node: DisplayObject, shot: Shot, most = 8): Promise<HTMLCanvasElement> {
  // Asked first in any case: it may draw a frame, and two more are drawn after each wait.
  const screen = densityOf(game),
    { x = 0, y = 0, width, height, blur = 0 } = shot,
    wanted = shot.density ?? screen,
    // The engine blurs by whole stage units, 8 at most, and those by whole pixels, 16 at most. So many units are taken as
    // come closest to the density that was asked for, and the density at which they are what the blur is.
    reach = blur > 0 ? ([8, 7, 6, 5, 4, 3, 2].find(units => units <= most && Math.ceil(units * screen) <= Math.min(16, blur * wanted)) ?? 1) : 0,
    density = reach ? Math.ceil(reach * screen) / blur : wanted,
    { browser, canvas } = game,
    { stage, loop, host } = browser,
    size = { width: Math.ceil(width * density), height: Math.ceil(height * density) };
  /** Draws the stage with nothing on it but the node, so many pixels further to the left and up, and puts all back. */
  function alone<Drawn>(across: number, down: number, draw: (holder: Sprite) => Drawn): Drawn {
    const home = node.parent,
      index = home?.getChildIndex(node) ?? 0,
      // A part of an interface forgets its sides as it is moved, so its `spot` is given back after the rest.
      was = Object.fromEntries([...Object.keys(UNMOVED), 'spot'].filter(key => key in node).map(key => [key, node[key as keyof typeof UNMOVED]])),
      others = Array.from({ length: stage.numChildren }, (_, i) => stage.getChildAt(i)),
      shown = others.map(other => other.visible),
      holder = new Sprite(),
      // What stands beyond the edges of a photograph does not run into it when it is blurred.
      sheet = reach ? holder.addChild(new Sprite()) : holder;
    try {
      if (reach) {
        holder.renderEffect = { blurRadius: reach };
        sheet.clipRect = { x, y, width, height };
      }
      holder.scaleX = holder.scaleY = density / screen;
      holder.x = -x * holder.scaleX - across / screen;
      holder.y = -y * holder.scaleY - down / screen;
      stage.addChild(holder);
      sheet.addChild(node);
      others.forEach(other => (other.visible = false));
      Object.assign(node, UNMOVED);
      return draw(holder);
    } finally {
      others.forEach((other, i) => (other.visible = shown[i]!));
      Object.assign(node, was);
      if (home) home.addChildAt(node, index);
      else if (node.parent) sheet.removeChild(node);
      if (reach) sheet.dispose();
      holder.dispose();
    }
  }
  const check = (): void => {
    if (node.isDisposed) throw new Error('What was to be photographed has been disposed of.');
  };
  const player: PlayerCanvas = canvas as PlayerCanvas;
  if (player.photograph) {
    check();
    return alone(0, 0, () => player.photograph!({ ...size, density: screen }));
  }
  const running = loop.state === 'running',
    photo = Object.assign(document.createElement('canvas'), size),
    pen = photo.getContext('2d')!;
  loop.stop();
  try {
    // What is larger than the canvas of the game is taken in parts.
    for (let down = 0; down < photo.height; down += canvas.height)
      for (let across = 0; across < photo.width; across += canvas.width) {
        for (let tries = 0, isDrawn = false, isTooMuch = false; !isDrawn; tries++) {
          await host.whenIdle();
          check();
          try {
            isDrawn = alone(across, down, holder => {
              const drawn = sparingPhoto(holder, reach > 1, () => browser.drawFrame({ ...browser.frame, clearAlpha: 0 }));
              isTooMuch = drawn === 'too much';
              if (isTooMuch || drawn === undefined) return false;
              pen.drawImage(canvas, across, down);
              return true;
            });
          } finally {
            // In `setup` the player sees nothing yet, so what is half made stays unseen.
            if (running || game.time > 0) sparing(() => browser.drawFrame(browser.frame));
            else drawBlank(game);
          }
          if (isDrawn) break;
          // With fewer pixels it is blurred as much, and leaves room for what else is in the picture.
          if (isTooMuch && reach > 1) return await take(game, node, shot, reach - 1);
          // Many large pictures that come at once are on their way to the card for a moment.
          if (tries > 20) throw new Error('What is photographed is more than one frame can show.');
          await new Promise(go => setTimeout(go, 20));
        }
      }
  } finally {
    if (running) loop.start();
  }
  return photo;
}

/** Draws a frame with nothing on it. */
function drawBlank({ browser }: PlayGame): void {
  const { stage, frame } = browser,
    { visible } = stage;
  stage.visible = false;
  try {
    browser.drawFrame(frame);
  } finally {
    stage.visible = visible;
  }
}
const densities = new WeakMap<PlayGame, number>();
/**
 * Pixels of the canvas to a stage unit: the `pixelRatio` of the game. The canvas is still 300 pixels wide until the first
 * frame, which a game draws only after `setup`, so a blank one is drawn when this is asked for sooner.
 */
export function densityOf(game: PlayGame): number {
  const { browser, canvas } = game;
  let density = densities.get(game);
  if (density === undefined) {
    if (browser.getStartupTiming().firstSubmitMs === undefined) drawBlank(game);
    // The canvas is rounded up to whole pixels, so the usual ratios are tried before it is measured.
    const { width, height } = browser.frame,
      measured = Math.min(canvas.width / width, canvas.height / height),
      fits = (ratio: number): boolean => Math.ceil(width * ratio) === canvas.width && Math.ceil(height * ratio) === canvas.height;
    density = [Math.min(globalThis.devicePixelRatio, 2), Math.round(measured)].find(fits) ?? measured;
    densities.set(game, density);
  }
  return density;
}
