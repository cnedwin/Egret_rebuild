// How `setEffect` colours and blurs with shaders: colours without drawing a thing apart, blurs that reach further to the
// sides than up and down. Until `prepareEffects` is done, and where there are no shaders, the engine's own effects stand in.
import * as engine from '@egret/2d';
import {
  Bitmap, NineSliceBitmap, type DisplayObject, type DisplayObjectContainer, type PlayGame, type RenderEffect2D, type ShaderFilter2D, type ShaderMaterial2D
} from '@egret/2d';

const COLOURS = {
    name: 'colour-matrix',
    uniforms: {
      red: { type: 'vec4', value: [1, 0, 0, 0] },
      green: { type: 'vec4', value: [0, 1, 0, 0] },
      blue: { type: 'vec4', value: [0, 0, 1, 0] },
      fade: { type: 'float', value: 1 }
    },
    fragment: `vec4 customFragment(vec4 color, vec2 uv) {
  vec4 from = vec4(color.rgb, 1.0);
  return vec4(dot(red, from), dot(green, from), dot(blue, from), color.a * fade);
}`
  } as const,
  // Eleven looks from one end to the other, as in Egret 5. `way` is in the units of the node, and turns with it.
  BLUR = {
    name: 'blur-one-way',
    alpha: 'premultiplied',
    uniforms: { way: { type: 'vec2', value: [0, 0] } },
    fragment: `vec4 customFragment(vec4 color, vec2 uv) {
  vec2 far = way * (fwidth(uv) / max(fwidth(localPosition), vec2(0.000001)));
  vec4 sum = vec4(0.0);
  for (int i = -5; i <= 5; i++) { sum += texture(source, uv + far * (float(i) / 5.0)); }
  return sum / 11.0;
}`
  } as const,
  NAMES = ['red', 'green', 'blue'] as const;

/** What a matrix is to the shader: its rows, and whether things that overlap would show another colour than as one picture. */
interface Colours {
  readonly rows: readonly (readonly [number, number, number, number])[];
  readonly fade: number;
  readonly isForOne: boolean;
}
/** The rows of a matrix, or nothing when it makes colours of the alpha, or an alpha of the colours. */
export function coloursOf(matrix: readonly number[]): Colours | undefined {
  if (matrix.length !== 20 || !matrix.every(Number.isFinite)) return undefined;
  const fade = matrix[18]!,
    others = [3, 8, 13, 15, 16, 17, 19];
  if (fade < 0 || fade > 1 || others.some(i => matrix[i] !== 0)) return undefined;
  const rows = [0, 5, 10].map(i => [matrix[i]!, matrix[i + 1]!, matrix[i + 2]!, matrix[i + 4]! / 255] as const),
    // Colours that are cut off at black or white are not cut off alike before and after they are mixed.
    isCut = rows.some(([r, g, b, more]) => {
      const sum = (pick: (a: number, b: number) => number): number => pick(r, 0) + pick(g, 0) + pick(b, 0) + more;
      return sum(Math.min) < -0.002 || sum(Math.max) > 1.002;
    });
  return { rows, fade, isForOne: isCut || fade !== 1 };
}

/** What a node is to look like, in both ways. The mask is left out: the node keeps the one it has. */
export interface Dress {
  /** With the engine's own effects alone. */
  readonly plain: RenderEffect2D | undefined;
  /** With shaders: what is left to the engine, and what the shaders do. */
  readonly rest?: RenderEffect2D | undefined;
  readonly colours?: Colours | undefined;
  /** How far it is blurred to each side and up and down, in stage units. */
  readonly blur?: readonly [number, number];
}
interface Wearer {
  readonly dress: Dress;
  readonly node: { deref(): DisplayObject | undefined };
  isShaded: boolean;
  /** The effect as it was written: another one there is the game's own. */
  wrote: RenderEffect2D | undefined;
  filters?: readonly [ShaderFilter2D, ShaderFilter2D];
}
interface Tools {
  readonly colours: ShaderMaterial2D;
  readonly blur: () => ShaderFilter2D;
}
let tools: Tools | undefined,
  /** How many nodes were looked at in this frame. */
  seen = 0;
const preparing = new WeakMap<PlayGame, Promise<void>>(),
  wearers = new WeakMap<DisplayObject, Wearer>(),
  /** The one that was looked at longest ago comes first. */
  worn = new Set<Wearer>(),
  /** Every material of these, also one of a game that has ended. */
  ours = new WeakSet<object>();

/**
 * Makes the shaders of `setEffect` ready. The loading screen waits for it. What has an effect already is given its shader
 * when they are. It never fails: on a device without shaders all looks the same, and every node with an effect counts.
 */
export function prepareEffects(game: PlayGame): Promise<void> {
  let ready = preparing.get(game);
  if (ready === undefined) preparing.set(game, (ready = prepare(game).catch(() => undefined)));
  return ready;
}
async function prepare(game: PlayGame): Promise<void> {
  if (!('createShader2D' in engine)) return;
  const { scope } = game,
    colours = engine.createShaderMaterial2D(scope, { shader: engine.createShader2D(COLOURS) }),
    shader = engine.createShader2D(BLUR),
    blur = (): ShaderFilter2D => engine.createShaderFilter2D(scope, { shader }),
    first = blur();
  ours.add(colours);
  game.engine.clock.onTick(scope, () => {
    // What is in a node, and how large it is shown, may have changed since. In a crowd they take turns.
    seen = 0;
    for (const wearer of [...worn]) {
      if (seen > 300) break;
      worn.delete(wearer);
      worn.add(wearer);
      settle(wearer);
    }
  });
  const reports = await engine.prepareShaders2D(game, [colours, first]);
  first.dispose();
  if (reports.some(({ state }) => state !== 'ready')) return;
  const made: Tools = { colours, blur };
  // A game that has ended meanwhile refuses this, and nothing is changed.
  scope.use({ dispose: () => void (tools === made && (tools = undefined)) });
  tools = made;
  for (const wearer of worn) settle(wearer);
}

/** Gives a node its look, or takes it away when there is none. */
export function dress(node: DisplayObject, given?: Dress): void {
  const before = wearers.get(node);
  if (before !== undefined) forget(node, before);
  bare(node);
  if (given?.colours === undefined && given?.blur === undefined) {
    write(node, given?.plain);
    return;
  }
  const wearer: Wearer = {
    dress: given,
    node: typeof WeakRef === 'function' ? new WeakRef(node) : { deref: () => node },
    isShaded: false,
    wrote: undefined
  };
  wearers.set(node, wearer);
  worn.add(wearer);
  wear(node, wearer, canShade(node, given));
  // A thing inside another one that is coloured is coloured twice, which one shader cannot do.
  for (let above = node.parent; above !== undefined; above = above.parent) {
    const other = wearers.get(above);
    if (other?.isShaded) settle(other);
  }
}
function forget(node: DisplayObject | undefined, wearer: Wearer): void {
  worn.delete(wearer);
  if (node !== undefined && wearers.get(node) === wearer) wearers.delete(node);
  wearer.filters?.forEach(filter => filter.dispose());
}
function write(node: DisplayObject, effect: RenderEffect2D | undefined): RenderEffect2D | undefined {
  const shapeMask = node.renderEffect?.shapeMask;
  node.renderEffect = shapeMask === undefined ? effect : { ...effect, shapeMask };
  return node.renderEffect;
}
/** Takes the shaders of `setEffect` off, and leaves those of the game. */
function bare(node: DisplayObject): void {
  if (node.material !== null && ours.has(node.material)) {
    for (const name of [...NAMES, 'fade']) node.setShaderParameter(name, undefined);
    node.material = null;
  }
  const own = node.filters?.filter(filter => !ours.has(filter)) ?? [];
  if (own.length !== (node.filters?.length ?? 0)) node.filters = own.length ? own : null;
}
/** Sees again which way a node can be drawn, as its content, its place and its size may be others now. */
function settle(wearer: Wearer): void {
  const node = wearer.node.deref();
  // A game that has set an effect or a shader itself since has the say.
  if (node === undefined || node.isDisposed || isTaken(node, wearer)) {
    forget(node, wearer);
    if (node !== undefined && !node.isDisposed) bare(node);
    return;
  }
  const isShaded = canShade(node, wearer.dress);
  if (isShaded !== wearer.isShaded) {
    bare(node);
    wear(node, wearer, isShaded);
  } else if (isShaded && wearer.filters) reach(node, wearer);
}
function isTaken(node: DisplayObject, wearer: Wearer): boolean {
  if (wearer.isShaded) {
    if (wearer.dress.colours !== undefined && !(node.material !== null && ours.has(node.material))) return true;
    if (wearer.filters?.some(filter => !node.filters?.includes(filter))) return true;
  }
  const now = node.renderEffect;
  if (now === wearer.wrote) return false;
  if (told(now) !== told(wearer.wrote)) return true;
  // Only the mask is another one, or has gone.
  wearer.wrote = now;
  return false;
}
/** An effect in words, without the mask, which is the node's own. */
function told(effect: RenderEffect2D | undefined): string {
  if (effect?.alphaMask !== undefined) return 'a mask of the game';
  return JSON.stringify({ ...effect, blurRadius: effect?.blurRadius || undefined, shapeMask: undefined });
}
function wear(node: DisplayObject, wearer: Wearer, isShaded: boolean): void {
  const { plain, rest, colours, blur } = wearer.dress;
  wearer.isShaded = isShaded;
  wearer.wrote = write(node, isShaded ? rest : plain);
  if (!isShaded) return;
  if (colours !== undefined) {
    node.material = tools!.colours;
    NAMES.forEach((name, i) => node.setShaderParameter(name, colours.rows[i]!));
    node.setShaderParameter('fade', colours.fade);
  }
  if (blur !== undefined) {
    if (wearer.filters === undefined) {
      wearer.filters = [tools!.blur(), tools!.blur()];
      wearer.filters.forEach(filter => ours.add(filter));
    }
    reach(node, wearer);
    node.filters = [...(node.filters ?? []), ...wearer.filters];
  }
}
/** Tells the blur how far it reaches in the units of the node itself, at the scale it is shown at now. */
function reach(node: DisplayObject, { dress: { blur }, filters }: Wearer): void {
  const at = node.localToGlobal(0, 0),
    side = node.localToGlobal(1, 0),
    low = node.localToGlobal(0, 1),
    own = (far: number, { x, y }: { readonly x: number; readonly y: number }): number => Math.min(256, far / Math.max(0.001, Math.hypot(x - at.x, y - at.y))),
    [across, down] = [own(blur![0], side), own(blur![1], low)];
  filters!.forEach((filter, i) => {
    filter.uniforms['way'] = i ? [0, down] : [across, 0];
    filter.padding = i ? down : across;
  });
}

const plainly = (node: DisplayObject): boolean => node.blendMode === 'normal';
function canShade(node: DisplayObject, { colours, blur }: Dress): boolean {
  seen++;
  if (tools === undefined) return false;
  if (blur !== undefined) return (node.filters?.filter(filter => !ours.has(filter)).length ?? 0) < 3;
  // A mask is a picture drawn apart already, and takes the colours along.
  if (node.renderEffect?.shapeMask !== undefined || node.filters !== null) return false;
  if (node.material !== null && !ours.has(node.material)) return false;
  for (let above = node.parent; above !== undefined; above = above.parent)
    if (above.material !== null && !ours.has(above.material)) return false;
  // What is drawn apart is laid over the rest without its blend mode, as with the filter of Egret 5.
  for (let at: DisplayObject | undefined = node; at !== undefined; at = at.parent) if (!plainly(at)) return false;
  return isOnePicture(node) || (!colours!.isForOne && isPlainInside(node));
}
/** Whether a node shows one picture and nothing else, so that nothing in it lies on something else in it. */
function isOnePicture(node: DisplayObject): boolean {
  // A picture of the skins is a box with the picture in it, however that is cut, stretched or repeated.
  if ('picture' in node && 'look' in node) return (node as Partial<DisplayObjectContainer>).numChildren === 1 && isPlainInside(node);
  return node instanceof Bitmap || node instanceof NineSliceBitmap;
}
/** Whether all in a node lies on each other as it would in one picture: nothing blended, nothing with an effect of its own. */
function isPlainInside(node: DisplayObject): boolean {
  const { numChildren = 0 } = node as Partial<DisplayObjectContainer>;
  seen += numChildren;
  for (let i = 0; i < numChildren; i++) {
    const child = (node as DisplayObjectContainer).getChildAt(i);
    if (child.visible && !(plainly(child) && child.renderEffect === undefined && child.material === null && child.filters === null && isPlainInside(child))) return false;
  }
  return true;
}
