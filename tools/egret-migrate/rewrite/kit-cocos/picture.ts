// Pictures and drawings as Cocos Creator 3.8 shows them, in the boxes of the skins:
//
//   picture(ui, { in: frame, centerX: 0, centerY: -30, width: 562, height: 490, picture: 'panel' });
//   const bar = picture(ui, { in: frame, x: 20, y: 8, picture: 'bar', fill: 'across', fillRange: 0.4 });
//   bar.fillRange = 0.6;
//   new Pen(ui, frame).roundRect(0, 0, 200, 80, 12).fill(0xfff4dc).stroke(2, 0x5a4632, 0.5);
//
// `ui.picture` and `graphics` do nearly the same, and most pictures are drawn as `ui.picture` draws them, many of them at
// once. Repeats begin at the bottom left, borders without room give way in one direction alone, and nothing is moved to whole
// units. A pie, a grey picture and one that is turned have a shader of their own, which sees how much of a pixel at their
// edges they cover.
//
// One thing is not as there: a pixel at the edge of an upright picture or rectangle belongs to the one that has its middle.
// Cocos draws shares of it, and knows of each share whose it is. Here what is under two of them would show between them.
import {
  DisplayObjectContainer,
  Mesh2D,
  Shape,
  createShader2D,
  createShaderMaterial2D,
  createSharedMaterial2D,
  createTexturedGeometry2D,
  prepareShaders2D,
  type AssetLease,
  type Graphics,
  type PlayGame,
  type Shader2DOptions,
  type ShaderMaterial2D,
  type SharedMaterial2D,
  type SkinBox,
  type SkinPartOptions,
  type SkinPlace,
  type SkinSize,
  type SkinSlice,
  type SkinUi,
  type Texture,
  type TexturedGeometry2D
} from '@egret/2d';

/** A loaded picture. */
export type Art = AssetLease<Texture>;
/** A colour that a picture is multiplied by, and how it is mixed with what is under it. */
export interface Look {
  readonly tint?: number;
  readonly blend?: 'normal' | 'add' | 'multiply' | 'screen' | 'erase';
}

const looks = new Map<string, SharedMaterial2D>(),
  BLENDS = {
    normal: 'normal',
    add: 'add-accumulate',
    multiply: 'multiply-factor',
    screen: 'screen',
    erase: 'erase'
  } as const;
/** How the dots of a picture are mixed where it is not shown dot by dot: with those beside them, or not at all. */
type Filter = 'linear-srgb' | 'nearest';
/** The material of pictures, tinted and blended. What is inside a node with a material has it too, unless it has its own. */
export function look(
  { tint = 0xffffff, blend = 'normal' }: Look = {},
  filter: Filter = 'linear-srgb'
): SharedMaterial2D {
  const key = `${filter} ${blend} ${tint}`,
    known = looks.get(key);
  if (known !== undefined) return known;
  // A material multiplies light, and a colour is written as the screen shows it.
  const light = shares(tint).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)),
    made = createSharedMaterial2D({ filter, light: [...light, 1], blend: BLENDS[blend] });
  looks.set(key, made);
  return made;
}
const hard = new Set<unknown>();
/**
 * Has pictures keep hard edges between their dots, as in Cocos where a texture has the filter `nearest`: a pixel shows the one
 * dot under its middle, whether the picture is drawn larger or smaller. It is told their names before they are shown.
 */
export function keepHard(names: Iterable<string>): void {
  for (const name of names) hard.add(name);
}
/** The filter of a picture that is called so. Loaded ones without a name are smooth. */
export const filterOf = (picture: string | Art | undefined): Filter => (hard.has(picture) ? 'nearest' : 'linear-srgb');
/** Red, green and blue of a colour, from 0 to 1. */
const shares = (color: number): number[] => [16, 8, 0].map(shift => ((color >> shift) & 255) / 255);

/** The four points of a pixel where a graphics card looks for what covers it. */
const POINTS =
  'const vec2 POINTS[4] = vec2[4](vec2(-0.125, 0.375), vec2(0.375, 0.125), vec2(-0.375, -0.125), vec2(0.125, -0.375));';
/**
 * Mixes the four dots, or takes the nearest of them where they are `hard`, multiplies the colour as it is written, and sees at
 * the points how much of the pixel the picture covers, or in the middle whether it does where it stands upright. `share` is
 * where in the picture the mesh begins and how much of it it goes over, `edges` what is drawn of the box, and `pie` the point
 * of a pie, the side that it begins at and how far it goes round, in radians against the clock.
 */
const SHOWN = {
  name: 'cocos-picture',
  uniforms: {
    colour: { type: 'vec3', value: [1, 1, 1] },
    gray: { type: 'float', value: 0 },
    exact: { type: 'float', value: 0 },
    hard: { type: 'float', value: 0 },
    share: { type: 'vec4', value: [0, 0, 1, 1] },
    edges: { type: 'vec4', value: [0, 0, 0, 0] },
    pie: { type: 'vec4', value: [0, 0, 0, 7] }
  },
  fragment: `${POINTS}
vec4 customFragment(vec4 color, vec2 uv) {
  vec2 at = (share.xy + uv * share.zw) / pixelSize - 0.5, corner = floor(at), rest = at - corner;
  rest = mix(rest, step(vec2(0.5), rest), hard);
  vec2 right = dFdx(localPosition), down = dFdy(localPosition);
  vec2 begin = vec2(sin(pie.z), cos(pie.z)), end = vec2(sin(pie.z + pie.w), cos(pie.z + pie.w));
  bool isUpright = abs(right.x * right.y) < 0.0001 * dot(right, right);
  // What is thinner than a pixel may have no middle at all.
  bool isBroad = all(greaterThanEqual(1.001 * (edges.zw - edges.xy), abs(right) + abs(down)));
  vec4 dots = vec4(0.0);
  float covered = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 side = vec2(float(i & 1), float(i >> 1)), part = mix(1.0 - rest, rest, side);
    vec4 one = texture(source, clamp((corner + side + 0.5) * pixelSize, 0.5 * pixelSize, 1.0 - 0.5 * pixelSize));
    // What is clear has no colour to give. In Cocos it has: that of black.
    dots += vec4(one.rgb * mix(one.a, 1.0, exact), one.a) * part.x * part.y;
    vec2 point = localPosition + right * POINTS[i].x + down * POINTS[i].y;
    float first = -dot(begin, point - pie.xy), last = dot(end, point - pie.xy);
    bool kept = pie.w > 6.283 || (pie.w > 3.1416 ? max(first, last) : min(first, last)) > 0.0;
    if (isUpright && isBroad) point = localPosition + (right + down) / 512.0;
    if (kept && all(greaterThanEqual(point, edges.xy)) && all(lessThan(point, edges.zw))) covered += 0.25;
  }
  vec3 mixed = dots.rgb / mix(max(dots.a, 0.0001), 1.0, exact);
  return vec4(mix(mixed, vec3(dot(mixed, vec3(0.2126, 0.7152, 0.0722))), gray) * colour, dots.a * covered);
}`
} as const;
/** How far out over its edge a drawing is given a band, and how deep in it is the most that a band can say, in pixels. */
const [OVER, DEEPEST] = [1.4, 6];
/**
 * The same for a drawing, whose band says how deep in it each pixel lies. A line grows to its colour over the pixel inside
 * of its edge, slowly at first and at last. Of what has upright sides alone, the middle of a pixel decides.
 */
const DRAWN = {
  name: 'cocos-drawing',
  uniforms: { line: { type: 'float', value: 0 }, joined: { type: 'float', value: 0 } },
  fragment: `${POINTS}
vec4 customFragment(vec4 color, vec2 uv) {
  float depth = color.a * ${DEEPEST.toFixed(1)} - ${OVER}, covered = 0.0;
  vec2 slope = vec2(dFdx(depth), dFdy(depth));
  for (int i = 0; i < 4; i++) {
    if (depth + dot(slope, POINTS[i]) > 0.0) covered += 0.25;
  }
  if (joined > 0.5 && abs(slope.x * slope.y) < 0.0001) covered = step((slope.x + slope.y) / -512.0, depth);
  float grown = smoothstep(0.0, max(0.000001, abs(slope.x) + abs(slope.y)), depth);
  return vec4(color.rgb, covered * mix(1.0, grown, line));
}`
} as const;
/** The shaders of a game: there once they are ready, and never on a device that has none. */
interface Shade {
  made?: { readonly picture: ShaderMaterial2D; readonly drawing: ShaderMaterial2D };
  readonly ready: Promise<void>;
}
const shades = new WeakMap<PlayGame, Shade>();
function shadeOf(game: PlayGame): Shade {
  const known = shades.get(game);
  if (known !== undefined) return known;
  const make = (shader: Shader2DOptions): ShaderMaterial2D =>
      createShaderMaterial2D(game.scope, { shader: createShader2D(shader) }),
    made = { picture: make(SHOWN), drawing: make(DRAWN) },
    shade: Shade = {
      ready: prepareShaders2D(game, Object.values(made)).then(
        reports => void (reports.every(({ state }) => state === 'ready') && (shade.made = made)),
        () => undefined
      )
    };
  shades.set(game, shade);
  return shade;
}
/**
 * Makes ready what draws pictures and words. The loading screen waits for it: what is shown before is drawn as `ui.picture`
 * does it, and once more when this is done. It never fails.
 */
export const preparePictures = (game: PlayGame): Promise<void> => shadeOf(game).ready;

/** A stretch of a side of a box: from where to where it goes, and from where to where in the picture, whose end is 1. */
type Stretch = readonly [from: number, to: number, first: number, last: number];
/**
 * How a picture covers one side of a box, counted from the left or from the bottom. Its borders keep their size, or shrink
 * together where there is no room for both. What lies between them is stretched, or repeated, and the last repeat is cut off.
 */
function cover(room: number, size: number, near = 0, far = 0, isRepeated = false): Stretch[] {
  const isTight = near + far > room,
    from = isTight ? (room * near) / (near + far) : near,
    to = isTight ? from : room - far,
    middle = size - near - far,
    step = isRepeated && middle > 0 ? middle : to - from,
    all: Stretch[] = [[0, from, 0, near / size]];
  for (let i = 0; from + i * step < to; i++) {
    const at = from + i * step,
      share = Math.min(1, (to - at) / step);
    all.push([at, at + step * share, near / size, (near + middle * share) / size]);
  }
  all.push([to, room, 1 - far / size, 1]);
  return all.filter(([start, end]) => end > start);
}
const bounded = (share: number): number => Math.max(0, Math.min(1, share));
/** From where to where a part goes, in shares of the whole: on from its start, or back from there with a range below 0. */
function spanOf(start: number, range: number): [from: number, to: number] {
  const [one, other] = [bounded(start), bounded(start) + range];
  return [Math.min(one, other), Math.max(one, other)];
}
/** What is seen of a side that is filled in part. */
function filled(room: number, start: number, range: number): Stretch[] {
  const [from, to] = spanOf(start, range).map(bounded) as [number, number];
  return to > from ? [[room * from, room * to, from, to]] : [];
}
/** The same from the top, as boxes count, for what was counted from the bottom. */
const fromTop = (room: number, all: readonly Stretch[]): Stretch[] =>
  all.map(([from, to, first, last]) => [room - to, room - from, 1 - last, 1 - first] as const).reverse();

/** How far a picture is drawn over its edges, in units: into the next pixels, of which an edge may cover a part. */
const RIM = 2;
/** What is drawn along one side, and where in the picture its ends lie: from `at` on, over so much of it. */
interface Side {
  readonly all: readonly Stretch[];
  readonly at: number;
  readonly over: number;
}
/** A side with the rim. A single stretch goes over it as well, and more of them have pieces there with the ends of the picture. */
function rimmed(all: readonly Stretch[]): Side {
  const [from, to, first, last] = all[0]!,
    [, end, , most] = all.at(-1)!,
    dots = (last - first) / (to - from);
  return all.length === 1
    ? { all: [[from - RIM, to + RIM, 0, 1]], at: first - RIM * dots, over: (to - from + 2 * RIM) * dots }
    : { all: [[from - RIM, from, first, first], ...all, [end, end + RIM, most, most]], at: 0, over: 1 };
}
/** A piece of the picture for each stretch across and each one down. */
function pieces(across: readonly Stretch[], down: readonly Stretch[]): TexturedGeometry2D {
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  for (const [top, bottom, v0, v1] of down)
    for (const [left, right, u0, u1] of across) {
      const n = positions.length / 2;
      positions.push(left, top, right, top, right, bottom, left, bottom);
      uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
      indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
  return createTexturedGeometry2D({
    positions: new Float64Array(positions),
    uvs: new Float64Array(uvs),
    lightColors: new Float64Array(positions.length * 2).fill(1),
    indices: new Uint32Array(indices)
  });
}
/** A pie: its point, the side that it begins at and how far it goes round, in radians against the clock from the right. */
type Pie = readonly [x: number, y: number, begin: number, turn: number];
const WHOLE: Pie = [0, 0, 0, 7];
/** A pie around a point of the box, which is told in shares of the box from the bottom left. */
export function pieOf(
  { width, height }: SkinSize,
  start: number,
  range: number,
  [x, y]: readonly [number, number]
): Pie {
  const [from, to] = spanOf(start, range).map(share => share * 2 * Math.PI) as [number, number];
  return [x * width, (1 - y) * height, from, to - from];
}

/** What `ui.picture` has none of. */
interface Special {
  readonly gray?: boolean | undefined;
  readonly exact?: boolean | undefined;
  readonly filter?: Filter;
  readonly isTurned?: boolean;
  readonly pie?: Pie;
}
/** Draws a picture below all else in a box, and another one in its place. Without one, or without room, nothing is seen. */
type Show = (
  art: Art | undefined,
  across: readonly Stretch[],
  down: readonly Stretch[],
  given?: Look & Special
) => void;
export function showIn(ui: SkinUi, box: SkinBox, at = 0): Show {
  const shade = shadeOf(ui.game);
  let mesh: Mesh2D | undefined, shown: { readonly art: Art; readonly shape: string } | undefined;
  return (art, across, down, given = {}) => {
    const isSeen = art !== undefined && across.length > 0 && down.length > 0;
    if (mesh !== undefined) mesh.visible = isSeen;
    if (!isSeen) return;
    const { tint = 0xffffff, blend = 'normal', gray = false, exact = false } = given,
      { filter = 'linear-srgb', isTurned = false, pie = WHOLE } = given,
      isSpecial = gray || exact || isTurned || pie !== WHOLE,
      material = (isSpecial && shade.made?.picture) || null,
      [x, y] = [across, down].map(all => (material === null ? { all, at: 0, over: 1 } : rimmed(all))) as [Side, Side],
      shape = JSON.stringify([x.all, y.all]);
    if (mesh === undefined) box.addChildAt((mesh = new Mesh2D(art, pieces(x.all, y.all))), at);
    else if (shown?.art !== art || shown.shape !== shape) mesh.setContent(art, pieces(x.all, y.all));
    shown = { art, shape };
    // The shader mixes the dots itself.
    mesh.sharedMaterial = material === null ? look(given, filter) : look({ blend }, 'nearest');
    mesh.material = material;
    if (material === null) return;
    mesh.setShaderParameter('colour', shares(tint));
    mesh.setShaderParameter('gray', Number(gray));
    mesh.setShaderParameter('exact', Number(exact));
    mesh.setShaderParameter('hard', Number(filter === 'nearest'));
    mesh.setShaderParameter('share', [x.at, y.at, x.over, y.over]);
    mesh.setShaderParameter('edges', [across[0]![0], down[0]![0], across.at(-1)![1], down.at(-1)![1]]);
    mesh.setShaderParameter('pie', pie);
  };
}

/** What each part of the kit takes beside its look and its place. */
export interface Standing {
  /**
   * The point of it that stands at `x` and `y`, and around which it turns and grows: from its top left, in shares of its size,
   * so that it stays where it is in another picture or in other words. That is the anchor of a node in Cocos, whose `y` is
   * upwards. The `anchor` of a box is in units, and stays so far from its corner.
   */
  readonly pivot?: readonly [x: number, y: number] | undefined;
}
/** A box with the look of what is drawn in it: all of it can be read and written, and `set` takes it with a place. */
export type Dressed<Dress extends object> = SkinBox & {
  -readonly [Name in keyof (Dress & Standing)]-?: (Dress & Standing)[Name];
} & { set(changes: Dress & Standing & SkinPlace): void };
/**
 * Makes such a box of options, of which `looks` belong to the look. `begin` gives back what draws it, which is called again
 * whenever that, its size, or the pixels that a unit takes are others, and is told what became other in the look. Its `ask`
 * has pictures loaded, and draws again when they are there. What does not come is told of once, and is not asked for again
 * before the first of `looks` is written once more, which is what names pictures.
 */
export function dressed<Dress extends object>(
  ui: SkinUi,
  options: Dress & Standing & SkinPartOptions,
  looks: readonly (keyof Dress & string)[],
  begin: (
    box: SkinBox,
    dress: { -readonly [Name in keyof Dress]: Dress[Name] },
    ask: (pictures: readonly string[]) => void
  ) => (changed?: Partial<Dress>) => void
): Dressed<Dress> {
  type Look = Dress & Standing;
  const names: readonly (keyof Look & string)[] = [...looks, 'pivot'],
    part = <Given extends object>(given: Given): [dress: Partial<Look>, rest: object] => {
      const all = Object.entries(given),
        isLook = ([name]: readonly [string, unknown]): boolean => (names as readonly string[]).includes(name);
      return [
        Object.fromEntries(all.filter(isLook).map(([name, value]) => [name, value ?? undefined])) as Partial<Look>,
        Object.fromEntries(all.filter(one => !isLook(one)))
      ];
    },
    dress = {} as { -readonly [Name in keyof Look]: Look[Name] },
    /** Takes on what is given. What is `undefined` or `null` is not, and is as in a new one. */
    wear = (more: Partial<Look>): void => {
      Object.assign(dress, more);
      for (const name of names) if (dress[name] === undefined) Reflect.deleteProperty(dress, name);
    },
    [first, rest] = part(options) as [Partial<Look>, SkinPartOptions],
    box = ui.box(rest),
    place = box.set.bind(box),
    /** The pictures that were asked for, and whether each is known not to come. */
    asked = new Map<string, boolean>(),
    told = new Set<string>();
  let next = 0;
  const ask = (pictures: readonly string[]): void => {
      const fresh = pictures.filter(name => !asked.has(name) && ui.pictures.art(name) === undefined);
      if (fresh.length === 0) return;
      for (const name of fresh) asked.set(name, false);
      void ui.pictures
        .load(fresh)
        .catch((error: unknown) => {
          const lost = fresh.filter(name => ui.pictures.art(name) === undefined),
            isNews = lost.some(name => !told.has(name));
          for (const name of lost) {
            asked.set(name, true);
            told.add(name);
          }
          if (isNews) ui.onError(error);
        })
        .then(() => {
          // Where one does not come, the others are there all the same.
          if (!box.isDisposed) draw();
        });
    },
    /** Lets what did not come be asked for again: once a second at most, for some games write a whole look in each frame. */
    forgive = (): boolean => {
      const lost = [...asked].filter(([, isLost]) => isLost),
        now = performance.now();
      if (lost.length === 0 || now < next) return false;
      next = now + 1000;
      for (const [name] of lost) asked.delete(name);
      return true;
    };
  wear(first);
  const draw = begin(box, dress, ask),
    stand = (): void => {
      const { pivot } = dress,
        { width, height } = box.area,
        anchor = pivot && ([pivot[0] * width, pivot[1] * height] as const);
      if (anchor?.some((one, i) => one !== box.spot.anchor?.[i])) box.place({ anchor });
    },
    change = (changes: object): void => {
      const [more, where] = part(changes),
        changed = Object.fromEntries(
          Object.entries(more).filter(([name, value]) => value !== dress[name as keyof Look])
        ) as Partial<Look>,
        isAgain = looks[0]! in more && forgive();
      wear(more);
      place(where);
      stand();
      if (isAgain || looks.some(name => name in changed)) draw(changed);
    };
  Object.defineProperties(box, {
    // The middle of an odd width lies between two units, and Cocos leaves it there.
    isPlain: { value: false },
    set: { value: change },
    ...Object.fromEntries(
      names.map(name => [name, { get: () => dress[name], set: (value: unknown) => change({ [name]: value }) }])
    )
  });
  box.onSize(() => {
    stand();
    draw();
  });
  ui.sharp.add(draw);
  box.own(() => void ui.sharp.delete(draw));
  stand();
  draw();
  const shade = shadeOf(ui.game);
  if (shade.made === undefined) void shade.ready.then(() => box.isDisposed || draw());
  return box as Dressed<Dress>;
}

/** Which picture is shown, and how. */
export interface PictureLook extends Look {
  /**
   * The name of the picture, or a loaded one. Without one there is nothing to see. While the picture of another name is on its
   * way, the one before it is shown.
   */
  readonly picture?: string | Art | undefined;
  /** The borders that keep their size when it is stretched or repeated: those that the interface knows for the picture unless given. */
  readonly slice?: SkinSlice | undefined;
  /**
   * What it does with its box: it is stretched unless given, or repeated from the bottom left. `'across'`, `'up'` and
   * `'around'` show a share of it: from the left, from the bottom, or as a pie.
   */
  readonly fill?: 'stretch' | 'repeat' | 'across' | 'up' | 'around' | undefined;
  /** Where that share begins, in shares of the side, or in turns against the clock from the right: 0 unless given. */
  readonly fillStart?: number | undefined;
  /** How much is shown from there, of which 1 is all: 0 unless given, as in a new `Sprite`. Below 0 it goes back. */
  readonly fillRange?: number | undefined;
  /** The point of the pie, in shares of the box from the bottom left, which it is unless given. */
  readonly fillCenter?: readonly [x: number, y: number] | undefined;
  /** Whether it is shown without its colours. The tint is there all the same. */
  readonly gray?: boolean | undefined;
  /**
   * Whether its dots are mixed as in Cocos, each in its own colour, with black for what is clear: where it is not shown dot by
   * dot, the rim of what is in it is darker. That is several times the work for the graphics card, and other pictures are not
   * drawn along with it.
   */
  readonly exact?: boolean | undefined;
}
const PICTURE = [
    ...(['picture', 'slice', 'fill', 'fillStart', 'fillRange', 'fillCenter'] as const),
    ...(['gray', 'exact', 'tint', 'blend'] as const)
  ] as const,
  NO_BORDERS: SkinSlice = [0, 0, 0, 0];
export type Picture = Dressed<PictureLook>;
/** A picture in a box, which may hold other parts over it. It is as large as its picture unless its place says otherwise. */
export function picture(ui: SkinUi, options: PictureLook & Standing & SkinPartOptions): Picture {
  return dressed<PictureLook>(ui, options, PICTURE, (box, dress, ask) => {
    const show = showIn(ui, box),
      own: object = Object.getPrototypeOf(box),
      isTurned = (): boolean => box.rotation % 90 !== 0;
    let art: Art | undefined,
      /** The look of what is shown. */
      worn: PictureLook = {};
    const draw = (changed: PictureLook = {}): void => {
      const { picture: wanted } = dress,
        found = typeof wanted === 'string' ? ui.pictures.art(wanted) : wanted;
      if (typeof wanted === 'string' && found === undefined) {
        // As in Cocos, the one before it stays as it is until this one is there, and what is said with it waits as well. What
        // is said later goes for the one that is seen, but for the borders, which belong to a picture.
        if (!('picture' in changed)) worn = { ...worn, ...changed, slice: worn.slice };
        ask([wanted]);
      } else {
        worn = { ...dress };
        if (found !== art) {
          art = found;
          box.natural({ width: art?.value.width ?? 0, height: art?.value.height ?? 0 });
        }
      }
      const { picture: name, fill = 'stretch', fillStart = 0, fillRange = 0, fillCenter = [0, 0] } = worn,
        { width, height } = box.area,
        size = art?.value ?? { width: 0, height: 0 },
        isRepeated = fill === 'repeat',
        slice =
          isRepeated || fill === 'stretch'
            ? (worn.slice ?? (typeof name === 'string' ? ui.sliceOf(name) : undefined))
            : undefined,
        [left, top, right, bottom] = slice ?? NO_BORDERS,
        across =
          fill === 'across' ? filled(width, fillStart, fillRange) : cover(width, size.width, left, right, isRepeated),
        up = fill === 'up' ? filled(height, fillStart, fillRange) : cover(height, size.height, bottom, top, isRepeated);
      show(art, across, fromTop(height, up), {
        ...worn,
        filter: filterOf(name),
        isTurned: isTurned(),
        pie: fill === 'around' ? pieOf(box.area, fillStart, fillRange, fillCenter) : WHOLE
      });
    };
    Object.defineProperty(box, 'rotation', {
      get: () => Reflect.get(own, 'rotation', box),
      set(rotation: number) {
        const was = isTurned();
        Reflect.set(own, 'rotation', rotation, box);
        if (isTurned() !== was) draw();
      }
    });
    return draw;
  });
}

type Point = readonly [x: number, y: number];
/** How far the points between the ends of a quarter of a circle stand from them, of its radius. */
const ROUND = 0.5522847493;
/** Goes along a curve in straight pieces, as many as Cocos takes: until the points between its ends lie close to the line. */
function bend(points: Point[], a: Point, b: Point, c: Point, d: Point, depth = 0): void {
  const [dx, dy] = [d[0] - a[0], d[1] - a[1]],
    off = ([x, y]: Point): number => Math.abs((x - d[0]) * dy - (y - d[1]) * dx),
    half = ([x1, y1]: Point, [x2, y2]: Point): Point => [(x1 + x2) / 2, (y1 + y2) / 2];
  if (depth === 10 || (off(b) + off(c)) ** 2 <= (dx * dx + dy * dy) / 4) {
    points.push(d);
    return;
  }
  const [ab, bc, cd] = [half(a, b), half(b, c), half(c, d)],
    [near, far] = [half(ab, bc), half(bc, cd)],
    middle = half(near, far);
  bend(points, a, ab, near, middle, depth + 1);
  bend(points, middle, far, cd, d, depth + 1);
}
/** A line of points, and whether it goes round, from the last of them back to the first. */
interface Way {
  readonly points: readonly Point[];
  readonly isRound: boolean;
}
/** The way of a path in pixels, without the points that lie on the one before them. */
function wayOf(
  { points, isClosed }: { readonly points: readonly Point[]; readonly isClosed: boolean },
  density: number
): Way {
  const isAt = (a: Point, b: Point): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6,
    all = points
      .filter((point, i) => i === 0 || !isAt(point, points[i - 1]!))
      .map(([x, y]): Point => [x * density, y * density]),
    isBack = all.length > 2 && isAt(all[0]!, all.at(-1)!);
  return { points: isBack ? all.slice(0, -1) : all, isRound: isClosed || isBack };
}
/** A point that is moved so far to another one. */
function nearer([x, y]: Point, [toX, toY]: Point, by: number): Point {
  const share = Math.min(1, by / Math.hypot(toX - x, toY - y));
  return [x + (toX - x) * share, y + (toY - y) * share];
}
/** Goes along points. */
function trace(graphics: Graphics, points: readonly Point[]): void {
  for (const [i, [x, y]] of points.entries())
    if (i === 0) graphics.moveTo(x, y);
    else graphics.lineTo(x, y);
}

/**
 * Draws below all else in a box, and is told what the `Graphics` of Cocos is told, with `y` downwards: a path, then `fill`
 * or `stroke`, which take the colour, or both. The next shape begins a new path.
 */
export class Pen {
  readonly #ui: SkinUi;
  readonly #shade: Shade;
  /** Has a shape for each time that something was drawn. */
  readonly #sheet = new DisplayObjectContainer();
  /** What draws each of them, also where a unit takes other pixels. */
  #work: (() => void)[] = [];
  #path: { readonly points: Point[]; isClosed: boolean }[] = [];
  #isDrawn = false;

  constructor(ui: SkinUi, box: SkinBox) {
    this.#ui = ui;
    this.#shade = shadeOf(ui.game);
    box.addChildAt(this.#sheet, 0);
    const again = (): void => {
      for (const draw of this.#work) draw();
    };
    ui.sharp.add(again);
    box.own(() => void ui.sharp.delete(again));
    if (this.#shade.made === undefined) void this.#shade.ready.then(() => box.isDisposed || again());
  }
  /** Takes away what was drawn, and the path. */
  clear(): this {
    for (const i of this.#work.keys()) this.#shapeAt(i).graphics.clear();
    this.#work = [];
    this.#path = [];
    return this;
  }
  #shapeAt(i: number): Shape {
    return (i < this.#sheet.numChildren ? this.#sheet.getChildAt(i) : this.#sheet.addChild(new Shape())) as Shape;
  }

  moveTo(x: number, y: number): this {
    if (this.#isDrawn) this.#path = [];
    this.#isDrawn = false;
    this.#path.push({ points: [[x, y]], isClosed: false });
    return this;
  }
  lineTo(x: number, y: number): this {
    this.#path.at(-1)!.points.push([x, y]);
    return this;
  }
  bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    const { points } = this.#path.at(-1)!;
    bend(points, points.at(-1)!, [x1, y1], [x2, y2], [x, y]);
    return this;
  }
  quadraticCurveTo(x1: number, y1: number, x: number, y: number): this {
    const [x0, y0] = this.#path.at(-1)!.points.at(-1)!,
      near = (end: number, middle: number): number => end + (2 / 3) * (middle - end);
    return this.bezierCurveTo(near(x0, x1), near(y0, y1), near(x, x1), near(y, y1), x, y);
  }
  close(): this {
    this.#path.at(-1)!.isClosed = true;
    return this;
  }
  rect(x: number, y: number, width: number, height: number): this {
    return this.moveTo(x, y)
      .lineTo(x + width, y)
      .lineTo(x + width, y + height)
      .lineTo(x, y + height)
      .close();
  }
  roundRect(x: number, y: number, width: number, height: number, radius: number): this {
    const [rx, ry] = [Math.min(radius, width / 2), Math.min(radius, height / 2)],
      [dx, dy] = [rx * (1 - ROUND), ry * (1 - ROUND)],
      [right, bottom] = [x + width, y + height];
    this.moveTo(x, y + ry).bezierCurveTo(x, y + dy, x + dx, y, x + rx, y);
    this.lineTo(right - rx, y).bezierCurveTo(right - dx, y, right, y + dy, right, y + ry);
    this.lineTo(right, bottom - ry).bezierCurveTo(right, bottom - dy, right - dx, bottom, right - rx, bottom);
    this.lineTo(x + rx, bottom).bezierCurveTo(x + dx, bottom, x, bottom - dy, x, bottom - ry);
    return this.close();
  }
  circle(x: number, y: number, radius: number): this {
    return this.ellipse(x, y, radius, radius);
  }
  ellipse(x: number, y: number, rx: number, ry: number): this {
    return this.roundRect(x - rx, y - ry, 2 * rx, 2 * ry, Math.max(rx, ry));
  }
  /** Goes round a point, from an angle to another one, in radians with the clock from the right, or the other way about. */
  arc(x: number, y: number, radius: number, from: number, to: number, isAgainstClock = false): this {
    const round = 2 * Math.PI,
      way = isAgainstClock ? -1 : 1,
      turn =
        Math.abs(to - from) >= round
          ? round * way
          : (to - from) * way >= 0
            ? to - from
            : ((to - from) % round) + round * way,
      count = Math.floor(Math.max(1, Math.min(5, Math.abs(turn) / (Math.PI / 2) + 0.5))),
      step = turn / count,
      reach = (4 / 3) * Math.tan(step / 4) * radius;
    this.moveTo(x + Math.cos(from) * radius, y + Math.sin(from) * radius);
    for (let i = 0; i < count; i++) {
      const [a, b] = [from + step * i, from + step * (i + 1)],
        [x1, y1, x2, y2] = [
          x + Math.cos(a) * radius,
          y + Math.sin(a) * radius,
          x + Math.cos(b) * radius,
          y + Math.sin(b) * radius
        ];
      this.bezierCurveTo(
        x1 - Math.sin(a) * reach,
        y1 + Math.cos(a) * reach,
        x2 + Math.sin(b) * reach,
        y2 - Math.cos(b) * reach,
        x2,
        y2
      );
    }
    return this;
  }

  fill(color: number, alpha = 1): this {
    return this.#draw(alpha, 0, (graphics, ways, _, band) => {
      let isJoined = true;
      for (const { points } of ways) {
        const at = (i: number): Point => points[(i + points.length) % points.length]!,
          sides = points.map((point, i) => Math.hypot(at(i + 1)[0] - point[0], at(i + 1)[1] - point[1])),
          area = points.reduce((sum, [x, y], i) => sum + x * at(i + 1)[1] - at(i + 1)[0] * y, 0) / 2,
          // Something thinner than a pixel is as deep as its middle.
          depth = Math.min(0.5, Math.abs(area) / sides.reduce((sum, side) => sum + side, 0));
        if (points.length < 3 || area === 0) continue;
        isJoined &&= points.every(([x, y], i) => sides[i]! > 0.999 && (x === at(i + 1)[0] || y === at(i + 1)[1]));
        // To the inner side of each edge: with the clock from its direction where the points go with the clock.
        const inner = points.map(
          ([x, y], i): Point => [
            ((y - at(i + 1)[1]) / sides[i]!) * Math.sign(area),
            ((at(i + 1)[0] - x) / sides[i]!) * Math.sign(area)
          ]
        );
        const edge = points.flatMap(([x, y], i): Point[] => {
          const [a, b] = [inner[(i + points.length - 1) % points.length]!, inner[i]!],
            open = 1 + a[0] * b[0] + a[1] * b[1],
            by = depth / Math.max(0.05, open),
            tip: Point = [x + (a[0] + b[0]) * by, y + (a[1] + b[1]) * by],
            along = ([toX, toY]: Point): Point => nearer(tip, [tip[0] + toX - x, tip[1] + toY - y], 0.01);
          // The band goes no farther out than twice its width. A corner that is sharper has two, so that its sides are as wide.
          return open < 0.5 ? [along(at(i - 1)), along(at(i + 1))] : [tip];
        });
        graphics.beginFill(color, band(depth));
        trace(graphics, edge);
        graphics.endFill();
      }
      return isJoined;
    });
  }
  stroke(width: number, color: number, alpha = 1): this {
    return this.#draw(alpha, 1, (graphics, ways, density, band) => {
      const half = (width * density) / 2,
        // Where a line crosses pixels from corner to corner, it grows over the whole of that.
        depth = Math.min(1.5, half);
      graphics.lineStyle(Math.max(0.001, 2 * (half - depth)), color, band(depth), { miterLimit: 10 });
      for (const { points, isRound } of ways) {
        if (points.length < 2) continue;
        // It does not grow at its two ends.
        const end = (i: number, next: number): Point => nearer(points.at(i)!, points.at(next)!, depth - 0.5),
          all = isRound ? [...points, points[0]!] : [end(0, 1), ...points.slice(1, -1), end(-1, -2)];
        trace(graphics, all);
      }
      graphics.lineStyle();
      return false;
    });
  }
  /**
   * Draws the path in pixels. `band` gives the next shape a band from so deep in it, and tells how strong it is inside.
   * `work` tells whether what it drew has upright sides alone, none of them shorter than a pixel.
   */
  #draw(
    alpha: number,
    line: 0 | 1,
    work: (graphics: Graphics, ways: readonly Way[], density: number, band: (depth: number) => number) => boolean
  ): this {
    const shape = this.#shapeAt(this.#work.length),
      path = this.#path.map(({ points, isClosed }) => ({ points: [...points], isClosed })),
      draw = (): void => {
        const { density } = this.#ui,
          drawing = this.#shade.made?.drawing,
          graphics = shape.graphics.clear();
        shape.alpha = alpha;
        shape.scaleX = shape.scaleY = 1 / density;
        const isJoined = work(
          graphics,
          path.map(one => wayOf(one, density)),
          density,
          depth => {
            graphics.smoothing = depth + (drawing === undefined ? depth : OVER);
            return drawing === undefined ? 1 : (depth + OVER) / DEEPEST;
          }
        );
        if (drawing === undefined) return;
        shape.material = drawing;
        shape.setShaderParameter('line', line);
        shape.setShaderParameter('joined', Number(isJoined));
      };
    this.#isDrawn = true;
    this.#work.push(draw);
    draw();
    return this;
  }
}
