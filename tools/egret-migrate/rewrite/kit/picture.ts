// Pictures, sliced and tiled ones, and words in a bitmap font. A picture that is alone and needs no exact edges can
// also be made with `game.image`, which loads it by itself and places it by its middle.
import {
  Bitmap,
  NineSliceBitmap,
  Sprite,
  copyImageData2DPixels,
  createAssetRef,
  createAssetType,
  createBitmapText,
  createImageData2D,
  createSharedMaterial2D,
  createTexture,
  isTexture,
  parseBitmapFont,
  type AssetLease,
  type BitmapFont,
  type BitmapText,
  type DisplayObject,
  type NineSliceInsets2D,
  type PlayGame,
  type SharedMaterial2D,
  type Texture
} from '@egret/2d';

/** A loaded picture, as `loadPictures` and `game.browser.loadTexture` give it. */
export type Art = AssetLease<Texture>;
/** A colour that a picture is multiplied by, and how it is mixed with what is under it. */
export interface Look {
  readonly tint?: number;
  readonly blend?: 'normal' | 'add' | 'multiply' | 'screen' | 'erase';
}
/** Where the top left corner goes, on what, and the size to draw at: the picture's own unless given. */
export interface PictureOptions extends Look {
  readonly art: Art;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  /** `game.ui` unless given. */
  readonly layer?: Sprite;
}

const PAGE = 1024,
  SMALL = 256;
let loads = 0;
/** Loads pictures by name. Small ones share pages, because one frame may show no more than 64 images. */
export async function loadPictures<Name extends string>(game: PlayGame, files: Readonly<Record<Name, string>>): Promise<Record<Name, Art>> {
  const names = Object.keys(files) as Name[],
    art = {} as Record<Name, Art>,
    type = createAssetType<Texture>('kit-pictures', isTexture),
    // An id is tied to one type: two loads of the same names at a time, or a name that is an address, would clash.
    prefix = `kit-pictures-${++loads}/`,
    parts = new Map<string, Texture>();
  await Promise.all(names.map(async name => (art[name] = await game.browser.loadTexture(files[name]))));
  const sizeOf = (name: Name): Texture => art[name].value,
    small = names.filter(name => sizeOf(name).compressedImageData === null && sizeOf(name).width <= SMALL && sizeOf(name).height <= SMALL);
  small.sort((a, b) => sizeOf(b).height - sizeOf(a).height);
  while (small.length > 1) {
    // Rows from the highest pictures to the lowest, two pixels apart, on as many pages as it takes.
    const places: { name: Name; x: number; y: number }[] = [];
    let x = 0,
      y = 0,
      row = 0;
    for (const name of small) {
      const { width, height } = sizeOf(name);
      if (x + width > PAGE) [x, y, row] = [0, y + row + 2, 0];
      if (y + height > PAGE * 2) break;
      places.push({ name, x, y });
      x += width + 2;
      row = Math.max(row, height);
    }
    const pixels = new Uint8Array(PAGE * (y + row) * 4);
    for (const { name, x, y } of places) {
      const { imageData, width, height } = sizeOf(name),
        from = copyImageData2DPixels(imageData);
      for (let r = 0; r < height; r++) pixels.set(from.subarray(r * width * 4, (r + 1) * width * 4), ((y + r) * PAGE + x) * 4);
    }
    const page = createImageData2D({ width: PAGE, height: y + row, pixels });
    for (const { name, x, y } of places) {
      const { width, height } = sizeOf(name);
      parts.set(name, createTexture(page, { x, y, width, height }));
    }
    small.splice(0, places.length);
  }
  const { assets } = game.engine;
  assets.register(type, { load: async ({ id }) => parts.get(id.slice(prefix.length))!, dispose: part => part.dispose() });
  await Promise.all(
    ([...parts.keys()] as Name[]).map(async name => {
      const alone = art[name];
      art[name] = await assets.acquire(createAssetRef(type, prefix + name));
      alone.release();
    })
  );
  assets.unregister(type);
  return art;
}

const looks = new Map<string, SharedMaterial2D>(),
  BLENDS = { normal: 'normal', add: 'add-accumulate', multiply: 'multiply-factor', screen: 'screen', erase: 'erase' } as const;
/** The material of smooth pictures, tinted and blended. What is inside a node with a material has it too, unless it has its own. */
export function look({ tint = 0xffffff, blend = 'normal' }: Look = {}): SharedMaterial2D {
  const key = `${blend} ${tint}`,
    known = looks.get(key);
  if (known !== undefined) return known;
  // A material multiplies light, and a colour is written as the screen shows it.
  const light = [16, 8, 0].map(shift => ((tint >> shift) & 255) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)),
    made = createSharedMaterial2D({ filter: 'linear-srgb', light: [...light, 1], blend: BLENDS[blend] });
  looks.set(key, made);
  return made;
}
function place<Node extends DisplayObject>(game: PlayGame, node: Node, { x = 0, y = 0, layer = game.ui, ...given }: PictureOptions): Node {
  node.x = x;
  node.y = y;
  node.sharedMaterial = look(given);
  layer.addChild(node);
  return node;
}

/** Puts a picture on the stage. Another picture later: `node.textureLease = art.other`, then `resize` if it has a size. */
export function picture(game: PlayGame, options: PictureOptions): Bitmap {
  const node = place(game, new Bitmap(options.art), options);
  resize(node, options.width ?? node.naturalWidth, options.height ?? node.naturalHeight);
  return node;
}
/** Puts a picture on the stage whose borders keep their size while the middle is stretched. */
export function sliced(game: PlayGame, options: PictureOptions & { readonly insets: NineSliceInsets2D }): NineSliceBitmap {
  const { art, insets } = options,
    { width, height } = art.value,
    node = place(game, new NineSliceBitmap(art, { width, height, insets }), options);
  resize(node, options.width ?? width, options.height ?? height);
  return node;
}
/** Gives a picture another size. A sliced one that is smaller than its borders, as a bar that is nearly empty, is squeezed whole. */
export function resize(node: Bitmap | NineSliceBitmap, width: number, height: number): void {
  if (node instanceof Bitmap) {
    node.scaleX = width / node.naturalWidth;
    node.scaleY = height / node.naturalHeight;
    return;
  }
  const { left, top, right, bottom } = node.insets,
    whole = node.textureLease!.value,
    fits = width >= left + right && height >= top + bottom;
  node.resize(fits ? width : whole.width, fits ? height : whole.height);
  node.scaleX = fits ? 1 : width / whole.width;
  node.scaleY = fits ? 1 : height / whole.height;
}
/** Covers a box with repeats of a picture. Another size later: draw its `graphics` again in the same way. */
export function tiled(game: PlayGame, options: PictureOptions & { readonly width: number; readonly height: number }): Sprite {
  const node = place(game, new Sprite(), options);
  node.graphics.beginBitmapFill(options.art).drawRect(0, 0, options.width, options.height).endFill();
  return node;
}

/** A bitmap font and the picture of its characters. */
export interface Glyphs {
  readonly font: BitmapFont;
  readonly art: Art;
}
/** Loads a bitmap font: BMFont files, and the frame lists of Egret 5. Its picture lies beside it. */
export async function loadGlyphs(game: PlayGame, url: string): Promise<Glyphs> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The font ${url} was not loaded: ${response.status}`);
  const font = parseBitmapFont(await response.text());
  return { font, art: await game.browser.loadTexture(url.replace(/[^/]*$/, font.pages[0]!)) };
}
/** Words in a bitmap font: which font, what they say, and the gaps between letters and between lines. */
export interface GlyphOptions extends Omit<PictureOptions, 'art' | 'width' | 'height'> {
  readonly glyphs: Glyphs;
  readonly text?: string;
  readonly letterSpacing?: number;
  readonly lineSpacing?: number;
}
/** Puts words in a bitmap font on the stage. Change `text`, `letterSpacing` and `align` of what it returns; move its `display`. */
export function glyphWords(game: PlayGame, given: GlyphOptions): BitmapText {
  const { glyphs, text = '', letterSpacing = 0, lineSpacing = 0, ...options } = given;
  const words = createBitmapText({ font: glyphs.font, pages: [glyphs.art], text, letterSpacing, lineSpacing });
  place(game, words.display, { ...options, art: glyphs.art });
  return words;
}
