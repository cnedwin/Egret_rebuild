// Masks as the `Mask` of Cocos Creator 3.8 has them. What a box holds is seen only where the shape of its mask is:
//
//   mask(map);                                                  // the box itself
//   mask(face, { round: 64 });                                  // an ellipse in the box, of so many sides
//   mask(logo, { picture: 'star' });                            // a picture over the box, where it is strong
//   const uncover = mask(dark, { round: 64, inverted: true });  // all but the shape, so that it is a hole
//
// Another call gives the box another mask, in every frame if need be. A finger goes through where nothing is seen. A shape
// that code draws is a mask of the engine: `box.mask = shape`, and then `mask(box)` keeps fingers to the box as well. For a
// hole of such a shape, have `painted` of effects.ts make a picture of it.
import {
  DisplayObjectContainer,
  copyImageData2DPixels,
  createImageData2D,
  createShader2D,
  createShaderFilter2D,
  createShaderMaterial2D,
  isImageData2D,
  prepareShaders2D,
  type DisplayObject,
  type ImageData2D,
  type PlayGame,
  type ShaderFilter2D,
  type ShaderMaterial2D,
  type SkinBox,
  type SkinUi
} from '@egret/2d';
import type { Art } from './picture.ts';
import { placeIn } from './touch.ts';

export interface Masking {
  /** Makes it an ellipse as large as the box, and says how many sides that has: the `segments` of the original. */
  readonly round?: number;
  /** The name of a picture, or a loaded one, that is stretched over the box. */
  readonly picture?: string | Art;
  /**
   * The opacity from which on the picture is a part of the shape, from 0 to 1: 0.5 unless given. That of the box and of all
   * around it counts as well, so while a box fades in, such a mask is not there before half of the way. The `alphaThreshold`
   * that the editor saves has no effect in Cocos 3.8: only one that a script sets does.
   */
  readonly threshold?: number;
  /** Whether what is seen is all but the shape. */
  readonly inverted?: boolean;
}

const WHITE = createImageData2D({ width: 1, height: 1, pixels: new Uint8Array(4).fill(255) }),
  NUMBER = { type: 'float', value: 0 } as const,
  /**
   * Sees how much of a pixel lies in the shape, at the four points where a graphics card looks for that. Of a picture, the
   * middle of the pixel decides.
   */
  SHAPE = createShader2D({
    name: 'cocos-mask',
    alpha: 'premultiplied',
    uniforms: { width: NUMBER, height: NUMBER, sides: NUMBER, threshold: NUMBER, inverted: NUMBER },
    textures: { stencil: {} },
    fragment: `const vec2 POINTS[4] = vec2[4](vec2(-0.125, 0.375), vec2(0.375, 0.125), vec2(-0.375, -0.125), vec2(0.125, -0.375));
vec4 customFragment(vec4 color, vec2 uv) {
  vec2 size = vec2(width, height), right = dFdx(localPosition), down = dFdy(localPosition);
  float slice = 6.2831853 / max(sides, 3.0), covered = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 at = (localPosition + right * POINTS[i].x + down * POINTS[i].y) / size * 2.0 - 1.0;
    float far = length(at);
    if (sides < 3.0) far = max(abs(at.x), abs(at.y));
    else if (far > 0.5) far *= cos(mod(atan(at.y, at.x), slice) - slice / 2.0) / cos(slice / 2.0);
    if (far < 1.0) covered += 0.25;
  }
  if (texture(stencil, localPosition / size).a < threshold) covered = 0.0;
  return color * abs(inverted - covered);
}`
  }),
  /** The pictures that came on a page with others, each by itself, as a shader takes it. */
  alone = new WeakMap<Art, ImageData2D>(),
  /** What gives a box its mask, or takes it off. */
  masks = new WeakMap<SkinBox, (given: Masking | undefined) => void>();

/** Makes the shader ready. The loading screen waits for it: until then a box alone cuts off what it holds. It never fails. */
export async function prepareMasks(game: PlayGame): Promise<void> {
  const uses = [createShaderMaterial2D, createShaderFilter2D].map(make =>
    make(game.scope, { shader: SHAPE, textures: { stencil: WHITE } })
  );
  await prepareShaders2D(game, uses).catch(() => undefined);
  for (const use of uses) use.dispose();
}

function stencilOf(art: Art): ImageData2D | Art {
  const { imageData, sourceRect } = art.value,
    { x, y, width, height } = sourceRect;
  if (!isImageData2D(imageData) || (width === imageData.width && height === imageData.height)) return art;
  let image = alone.get(art);
  if (image === undefined) {
    const page = copyImageData2DPixels(imageData),
      pixels = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row++) {
      const from = ((y + row) * imageData.width + x) * 4;
      pixels.set(page.subarray(from, from + width * 4), row * width * 4);
    }
    alone.set(art, (image = createImageData2D({ width, height, pixels })));
  }
  return image;
}
/** Whether a shader of a node reaches all that is drawn in it. What has its own, or is drawn apart, it does not. */
function isReached(node: DisplayObject): boolean {
  if (!(node instanceof DisplayObjectContainer)) return true;
  for (let i = 0; i < node.numChildren; i++) {
    const one = node.getChildAt(i);
    if (!one.visible) continue;
    if (one.material !== null || one.filters !== null || one.renderEffect !== undefined || !isReached(one))
      return false;
  }
  return true;
}

function begin(box: SkinBox): (given: Masking | undefined) => void {
  const ui = box.shared as SkinUi,
    { game } = ui;
  let given: Masking | undefined,
    /** What draws a shape: a material colours all in the box as it is drawn, and a filter does so when that is one picture. */
    shade: ShaderMaterial2D | ShaderFilter2D | undefined,
    isMaterial = false,
    art: Art | undefined,
    steps: { stop(): void } | undefined,
    /** Has the box touched again that was closed to a finger. */
    open = (): void => undefined;

  function bare(): void {
    if (shade === undefined) return;
    if (isMaterial) box.material = null;
    else box.filters = box.filters?.filter(one => one !== shade) ?? null;
    shade.dispose();
    shade = undefined;
  }
  function clip(): void {
    const { width, height } = box.area,
      // The shader sees itself how much of a pixel at the edge is covered.
      rim = steps === undefined ? 0 : 1,
      around = { x: -rim, y: -rim, width: width + 2 * rim, height: height + 2 * rim };
    box.clipRect = given === undefined || given.inverted ? undefined : around;
  }
  /** Goes by what is in the box and around it now. */
  function draw(): void {
    const { round = 0, picture, threshold = 0.5, inverted = false } = given!,
      found = typeof picture === 'string' ? ui.pictures.art(picture) : picture,
      isNowMaterial = isReached(box),
      { width, height } = box.area;
    if (picture !== undefined && found === undefined) return;
    if (shade === undefined || isMaterial !== isNowMaterial || art !== found) {
      bare();
      const options = { shader: SHAPE, textures: { stencil: found === undefined ? WHITE : stencilOf(found) } };
      [art, isMaterial] = [found, isNowMaterial];
      if (isMaterial) box.material = shade = createShaderMaterial2D(game.scope, options);
      else box.filters = [...(box.filters ?? []), (shade = createShaderFilter2D(game.scope, options))];
    }
    let strength = 1;
    for (let one: DisplayObject | undefined = box; one !== undefined; one = one.parent) strength *= one.alpha;
    Object.assign(shade.uniforms, {
      ...{ width, height, sides: round, inverted: Number(inverted) },
      threshold: art === undefined ? 0 : threshold / Math.max(strength, 0.001)
    });
  }
  /** Closes the box to a finger that comes down where nothing of it is seen, before the engine finds out what it is on. */
  function meet({ clientX, clientY }: PointerEvent): void {
    open();
    const { round = 0, inverted = false } = given!,
      at = game.browser.toStage(clientX, clientY),
      { x, y } = placeIn(box, at.x, at.y),
      { width, height } = box.area,
      [across, down] = [Math.abs((x / width) * 2 - 1), Math.abs((y / height) * 2 - 1)],
      isIn = round > 0 ? across ** 2 + down ** 2 < 1 : Math.max(across, down) <= 1;
    if (isIn !== inverted) return;
    const { touchEnabled, touchChildren } = box;
    box.touchEnabled = box.touchChildren = false;
    open = () => {
      Object.assign(box, { touchEnabled, touchChildren });
      open = () => undefined;
    };
  }
  /** Neither draws nor hears of a finger any more. */
  function rest(): void {
    window.removeEventListener('pointerdown', meet, true);
    steps?.stop();
    steps = undefined;
  }
  function set(now: Masking | undefined): void {
    if (box.isDisposed) return;
    const { round = 0, picture, threshold, inverted = false } = now ?? {},
      hasShape = inverted || round > 0 || (picture !== undefined && threshold !== 0);
    given = now;
    if (hasShape && steps === undefined) {
      window.addEventListener('pointerdown', meet, true);
      steps = ui.time.follow(() => {
        open();
        draw();
      });
    } else if (!hasShape && steps !== undefined) {
      rest();
      open();
      bare();
    }
    clip();
    if (!hasShape) return;
    if (typeof picture === 'string') ui.pictures.load([picture]).catch(ui.onError);
    draw();
  }
  box.onSize(() => {
    if (given === undefined) return;
    clip();
    if (steps !== undefined) draw();
  });
  // When a game ends, its engine closes before its boxes go: nothing can be written to them then.
  box.own(() => {
    rest();
    shade?.dispose();
  });
  return set;
}

/** Gives a box a mask, in place of one that it has. Returns what takes it off. */
export function mask(box: SkinBox, given: Masking = {}): () => void {
  const set = masks.get(box) ?? begin(box);
  masks.set(box, set);
  set(given);
  return () => set(undefined);
}
