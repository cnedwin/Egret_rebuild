// SPDX-License-Identifier: Apache-2.0
// A picture in a box: stretched, sliced so that its borders keep their size, repeated, or shown as it is.
import { Bitmap, NineSliceBitmap, Sprite, createSharedMaterial2D } from '@egret/engine';
import type { SharedMaterial2D } from '@egret/engine';
import { merge, SkinPart, type SkinPartOptions, type SkinPlace, type SkinSize } from './part.js';
import type { SkinArt, SkinSlice } from './pictures.js';
import type { SkinUi } from './ui.js';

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
export interface SkinPictureOptions extends SkinPartOptions, SkinPictureLook {}
const LOOK: readonly (keyof SkinPictureLook)[] = ['picture', 'slice', 'fill', 'tint', 'blend'];

const looks = new Map<string, SharedMaterial2D>(),
  BLENDS = {
    normal: 'normal',
    add: 'add-accumulate',
    multiply: 'multiply-factor',
    screen: 'screen',
    erase: 'erase'
  } as const;
/** The material of a smooth picture, tinted and blended. */
export function material(tint = 0xffffff, blend: keyof typeof BLENDS = 'normal'): SharedMaterial2D {
  const key = `${blend} ${tint}`,
    known = looks.get(key);
  if (known !== undefined) return known;
  // A material multiplies light, and a colour is written as the screen shows it.
  const light = [16, 8, 0]
      .map(shift => ((tint >> shift) & 255) / 255)
      .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)),
    made = createSharedMaterial2D({ filter: 'linear-srgb', light: [...light, 1], blend: BLENDS[blend] });
  looks.set(key, made);
  return made;
}

/** Borders with a middle between them: borders that meet leave one line of dots for it, and those that cross are none. */
function usable([left, top, right, bottom]: SkinSlice, { width, height }: SkinSize): SkinSlice | undefined {
  const part = (near: number, far: number, whole: number): readonly [number, number] | undefined =>
      near + far < whole
        ? [near, far]
        : near + far > whole || whole < 2
          ? undefined
          : near >= 1
            ? [near - 1, far]
            : [near, far - 1],
    across = part(left, right, width),
    down = part(top, bottom, height);
  return across && down && [across[0], down[0], across[1], down[1]];
}

/** A picture. */
export class SkinPicture extends SkinPart {
  /** What it was told to show. `set` changes it. */
  look: SkinPictureLook = {};
  #art: SkinArt | undefined;
  #node: Bitmap | NineSliceBitmap | Sprite | undefined;
  /** What the node was made for. */
  #made = '';
  /** Whether its picture is still to be asked for, since its row was only measured. The row is told of its item again when it is seen. */
  #waits = false;
  /** Resolves when the picture last given is shown. */
  ready: Promise<void> = Promise.resolve();
  protected readonly ui: SkinUi;

  constructor(ui: SkinUi, options: SkinPictureOptions) {
    super(ui);
    this.ui = ui;
    this.dressed(options);
    this.begin(options);
  }
  protected override get isEmpty(): boolean {
    return this.look.picture === undefined;
  }
  /** The name of the picture, or the picture itself. Another one takes its place when it is loaded. */
  get picture(): string | SkinArt | undefined {
    return this.look.picture;
  }
  set picture(picture: string | SkinArt | undefined) {
    this.set({ picture });
  }
  /** Changes the picture, its look or its place; what is left out stays. */
  set(changes: SkinPictureLook & SkinPlace): void {
    const { look } = this,
      art = this.#art;
    this.dressed(changes);
    this.renew(changes, this.look !== look || this.#art !== art);
  }
  private dressed(changes: SkinPictureLook): void {
    const before = this.look.picture;
    this.look = merge(this.look, changes, LOOK);
    const { picture } = this.look;
    if (picture === before && !(this.#waits && 'picture' in changes)) return;
    this.#waits = false;
    if (typeof picture !== 'string') {
      this.#art = picture;
      return;
    }
    const known = this.ui.pictures.art(picture);
    if (known !== undefined) {
      this.#art = known;
      return;
    }
    this.#waits = !this.ui.pictures.wanted;
    if (this.#waits) return;
    // The one before it stays until this one is there.
    this.ready = this.ui.pictures.load([picture]).then(() => {
      if (this.isDisposed || this.look.picture !== picture) return;
      this.#art = this.ui.pictures.art(picture);
      this.changed();
    });
    this.ready.catch(error => this.ui.onError(error));
  }

  protected override measure(): SkinSize {
    const art = this.#art?.value;
    return { width: art?.width ?? 0, height: art?.height ?? 0 };
  }
  protected override layOut(): void {
    const art = this.#art,
      { width, height } = this.area,
      { fill, tint, blend, picture } = this.look;
    if (art === undefined || width <= 0 || height <= 0) {
      if (this.#node !== undefined) this.#node.visible = false;
      return;
    }
    const { value } = art,
      asked =
        fill === undefined || fill === 'stretch'
          ? (this.look.slice ?? (typeof picture === 'string' ? this.ui.sliceOf(picture) : undefined))
          : undefined,
      slice = asked && usable(asked, value),
      key = fill === 'repeat' ? 'repeat' : slice !== undefined ? `slice ${slice.join()}` : 'plain';
    let node = this.#node;
    if (node === undefined || this.#made !== key || (node instanceof NineSliceBitmap && node.textureLease !== art)) {
      node?.dispose();
      const [left, top, right, bottom] = slice ?? [0, 0, 0, 0];
      node =
        key === 'repeat'
          ? new Sprite()
          : slice !== undefined
            ? new NineSliceBitmap(art, {
                width: value.width,
                height: value.height,
                insets: { left, top, right, bottom }
              })
            : new Bitmap(art);
      this.#node = node;
      this.#made = key;
      super.addChildAt(node, 0);
    } else if (node instanceof Bitmap && node.textureLease !== art) node.textureLease = art;
    node.visible = true;
    node.sharedMaterial = material(tint, blend);
    if (node instanceof Bitmap) {
      const shown = fill === 'clip';
      node.clipRect =
        shown && (width < value.width || height < value.height)
          ? { x: 0, y: 0, width: Math.min(width, value.width), height: Math.min(height, value.height) }
          : undefined;
      node.scaleX = shown ? 1 : width / value.width;
      node.scaleY = shown ? 1 : height / value.height;
    } else if (node instanceof NineSliceBitmap) {
      // One that is smaller than its borders is squeezed whole.
      const [left, top, right, bottom] = slice!,
        fits = width >= left + right && height >= top + bottom;
      node.resize(fits ? width : value.width, fits ? height : value.height);
      node.scaleX = fits ? 1 : width / value.width;
      node.scaleY = fits ? 1 : height / value.height;
    } else node.graphics.clear().beginBitmapFill(art).drawRect(0, 0, width, height).endFill();
  }
}
