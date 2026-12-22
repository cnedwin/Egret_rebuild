// Wing's modeling kit for 3D games. Wing gives each game this file as src/kit/model3d.ts.
// Kit version 5. Keep this line when you add to the kit: Wing reads it to offer the game a newer kit.
//
// The kit places, repeats, colours and checks parts; a part can be any geometry. Its own shapes suit posts, tiles,
// trims and props. A hero, a creature or a subject seen close wants main forms of its own: make them with the engine
// or your own arrays, and `m.mesh(name, geometry, { color, material })` makes them parts like any other.
//
//   subject                              tool (the create… and sdf… names are of '@egret/3d', the rest the kit's)
//   flesh, creatures, folds, melted      createSdfGeometry3D(sdfUnion([sdfSphere, sdfCapsule, …], { smooth }))
//   a form you can work out in numbers   createGeometry3D({ positions, indices, normals, colors, uvs })
//   a body through rings, a horn         m.loft(ellipses), m.sweep(outline, path, colour, { scale, twist })
//   a pipe, a rope, a strap, a rail      m.tube, m.sweep, createTubeGeometry3D(curve)
//   a plate, a blade, a sign, a grille   m.extrude(outline, depth, colour, { bevel, steps, holes })
//   a turned form, a bell, a ring        m.lathe, m.dome, createTorusGeometry3D
//   cut stone, crystal                   m.rock, m.hull
//   made things                          m.box, m.prism, m.taper, m.cone, m.ball, m.limb, m.wedge
//   several as one, or fewer triangles   mergeGeometries3D, simplifyGeometry3D
//
//   import { defineModel } from '../kit/model3d.ts';
//
//   export const arrowTower = defineModel('tower-arrow', m => {
//     const stone = 0x8d9099, wood = 0x7a5236, brass = 0xc9a24a;
//     const plinth = m.prism(0.55, 0.3, stone, 8).ground().name('plinth'); // an octagon standing on y = 0
//     const shaft = m.taper(0.38, 0.28, 1.3, stone).on(plinth).name('shaft'); // sits on the plinth's top
//     const deck = m.prism(0.5, 0.12, wood).on(shaft).name('deck');
//     m.ring(6, 0.42, () => m.box(0.12, 0.16, 0.12, stone).on(deck).name('merlon')); // six round the deck
//     m.box(0.7, 0.06, 0.06, brass).on(deck, { z: 0.1 }).sink(0.02).material('metal').name('bow'); // pressed in
//   });
//
//   export const soldier = (side: number, cloth: number) => defineModel('soldier-' + side, m => {
//     const skin = 0xf2d3ad, steel = 0xc6d1cf, dark = 0x2b3445;
//     const leg = m.limb([0.1, 0, 0], [0.1, 0.5, 0], 0.08, dark, { end: 0.07 }).name('leg');
//     const legs = m.group(leg, m.mirror('x', leg));                         // and the other leg
//     const body = m.loft([[0,0,0,.24,.16],[0,.22,0,.18,.13],[0,.42,0,.22,.16],[0,.5,0,.15,.13]], cloth)
//       .on(legs).sink(0.04).name('body');
//     const head = m.ball(0.17, skin, 2).smooth().on(body).sink().name('head');  // pressed in a fifth of itself
//     m.mirror('x', m.ball(0.02, dark).onto(head, { from: 'front', at: { x: 0.06 } }).sink(0.01).name('eye'));
//     m.cone(0.2, 0.18, steel, 8).on(head).sink(0.06).name('helmet');
//     const arm = m.limb([0.2, 0.92, 0], [0.3, 0.6, 0.05], 0.06, cloth).name('arm');
//     m.mirror('x', arm);
//   });
//
//   export const fox = defineModel('fox-head', m => {                          // a main form of its own
//     const form = sdfUnion([sdfSphere(0.3), sdfCapsule([0, 0, 0], [0, -0.08, 0.42], 0.1)], { smooth: 0.15 });
//     const head = m.mesh('head', createSdfGeometry3D(form, { triangles: 2500 }), { color: 0xc8703a }).ground()
//       .tint((point, normal, color) => (normal[1] < -0.3 ? 0xf2e6d2 : color));
//     const eye = m.ball(0.04, 0x111111).smooth().onto(head, { from: 'front', at: { x: 0.13, y: 0.1 } });
//     m.mirror('x', eye.sink(0.02).name('eye'));                               // details set on its surface
//     const ear = m.cone(0.1, 0.24, 0x5a3422, 16).smooth().onto(head, { from: [0.6, 1, 0], turn: true });
//     m.mirror('x', ear.sink(0.05).name('ear'));
//   }, { occlusion: 0.5 });
//
//   // In a scene: the stand-in of each tower is a thing of the model.
//   wing.slot3d('tower-' + t.id, { width: 1.1, height: 1.9, depth: 1.1, fallback: () => arrowTower.add(game, { x, z }) });
//
// The rules:
// - Y is up, a model stands on y = 0 at x = z = 0 and faces +z, towards the camera as a game starts; one that flies
//   takes `{ floats: true }`. Sizes are in the world's units: a person is about 1.6 high.
// - A part starts with the middle of its box at 0, 0, 0; `m.mesh`, `m.limb`, `m.tube`, `m.sweep` and `m.hull` make
//   theirs where its corners are. Shape it first (`.turn` in degrees, `.scale`), then place it against another:
//   `.ground()`, `.on(base, { x: 0.2 })`, `.under(top)`, `.beside(other, 'left')`, `.alignTo(other, 'x', 'max')`, and
//   on a curved surface `.onto(head, { from: 'front', at: { x: 0.1 }, turn: true })`. `.sink(depth)` presses it into
//   that part, so that round parts join without a crack. `.at` and `.move` are for what has nothing to stand against.
// - Repeat instead of copying numbers: `m.mirror('x', arm)`, `m.ring(n, radius, () => part, { axis: 'z' })`,
//   `m.row(n, [dx, dy, dz], () => part)`. `m.group(a, b)` places several as one; `m.all()` is every part so far: a car
//   driven towards −z is built facing +z, then `m.all().turn(0, 180, 0)`.
// - Name every part (`.name('helmet')`): after a playtest Wing names the part that floats loose, leaves a crack, hides
//   in another or sinks below the base, and draws every model from four sides. `.apart()` marks what is meant to
//   float, `.inside()` what is meant to be in another part, `.held()` what a figure holds.
// - Curves look round with enough sides (up to 96; a ball up to detail 4) and `.smooth()`, or `{ smooth: true }` in
//   defineModel's options for all of them. What a part asked for and did not get is in `kind.notes` and Wing's check.
//   Where `EARLIER_LIMITS` below is true, 16 sides and detail 2 are the most: the game's older models keep their shapes.
// - Colour: `.tint((point, normal, color) => colour, { split: 0.05 })` paints corner by corner, for patterns, wear and
//   gradients. A model is darker at its foot (`{ shade: 0.25 }`), and `{ occlusion: 0.6 }` darkens its creases.
// - `.material('metal')` shines as brass or iron, `.material('gem')` as glass or ice, the rest is matte; add
//   `{ roughness, metallic }` for a finish of your own, or give a Material3D with your maps or shader. Each finish is
//   a mesh and a draw, so use few. `.glow()` shines with its own colour, as a lamp.
// - A Material3D of your own shows colours, tints and `occlusion` with `{ vertexColors: true }` alone, and takes no
//   `shade`. Its maps need `uvs`, which only `m.mesh` brings; for a normal map call `geometry.computeTangents()` first.
// - Spend triangles where the camera looks, on the silhouette first: about 1500 for scenery, 3000 for a prop, 8000 for
//   a figure and 18000 for a hero seen close. Wing's check expects 3000 unless told: `{ budget: 8000 }`.
// - Take colour, form and light from the game's visual direction: read `assets/style.png`, if there is one, before
//   the first model and compare it with 5-style.png after each playtest.
// - A figure with a model sheet (its front, left side and back in a row) is built in the sheet's pose and proportions;
//   `kind.paint(wing.asset('<id>-sheet'))` lays the drawing on it. Wing compares the outlines in 7-sheets.png. What
//   is `.held()`, glows or has uvs or a material of its own keeps its look; `kind.painting` is for a rig's own meshes.
//   A figure already built keeps its pose: draw its sheet from `views/<slot>-pose.png` beside 6-models.png.
// - After `game.look(...)`, `worldLook(game, { bloom, occlusion, vignette, saturation, contrast })` grades the world.
//   To part a dark hero from a dark ground, light it from the side with a cooler rim behind:
//   game.look({ sunFrom: [-6, 8, 5], sun: 0xffdbac, sky: 0xbad9ff });
//   worldLook(game, { toneMapping: 'aces', shadowExtent: 8, rim: { from: [4, 3, -6], color: 0x8acbff, intensity: 1.2 } });
//   Fit shadowExtent to half the play area round the camera's target.
// - Things of a kind share its meshes and colours, and `defineModel` builds each name once: what looks different, or
//   moves of its own as a turret or a wheel does, is a kind of its own.
import type { Geometry3D, Material3D, Play3DGame, PlayThing3D } from '@egret/3d';
import {
  Attribute3D,
  Mesh3D,
  Object3D,
  Texture3D,
  createDirectionalLight3D,
  createGeometry3D,
  createStandardMaterial3D,
  createUnlitMaterial3D,
  setColor3D
} from '@egret/3d';

export type Vec3 = readonly [number, number, number];
/** Corners [x, y] round a flat shape, as seen from the front; its last corner joins its first. */
export type Outline = readonly (readonly [number, number])[];
/** Horizontal ellipse, from bottom to top. Two zero radii make a pointed end. */
export type LoftSection = readonly [x: number, y: number, z: number, radiusX: number, radiusZ: number];

export interface LoftOptions {
  /** Corners per ellipse, 3–48. Default 16. */
  readonly sides?: number;
  /** Vertical intervals between each pair of sections, 1–8. Default 3. */
  readonly steps?: number;
  /** Close both ends with flat faces. Default true. */
  readonly caps?: boolean;
  /** Smooth the sides across bends of up to 60°. Default true. */
  readonly smooth?: boolean;
  /** Hard per-loft triangle limit, 1–8192. Default 8192. The model's separate budget is advisory. */
  readonly budget?: number;
}

export type Side = 'left' | 'right' | 'front' | 'back' | '+x' | '-x' | '+z' | '-z';
export type Axis = 'x' | 'y' | 'z';
export type Edge = 'min' | 'center' | 'max';
export type Spot = 'top' | 'bottom' | 'left' | 'right' | 'front' | 'back' | 'center';

/** An offset from where a placement puts a piece. */
export interface Offset {
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
}

export interface ModelOptions {
  /** A model that flies or hangs: its base need not be on y = 0. */
  readonly floats?: boolean;
  /** The triangles it may have; 3000 unless given. */
  readonly budget?: number;
  /**
   * How much darker a model is at its foot than at its top, 0 to 1; 0.25 unless given. The light of a world falls
   * from above and is lost among the things on the ground, so a model lit from its top reads as standing in it.
   */
  readonly shade?: number;
  /**
   * How much the creases between and within the parts darken, 0 to 1; 0 unless given. Worked out once, as the kind is
   * built, into the vertex colours, so it costs nothing to draw on any device: 0.6 suits a close subject.
   */
  readonly occlusion?: number;
  /**
   * Smooths every round part that says nothing itself (prism, taper, cone, ball, dome, limb, tube, lathe) across bends
   * of up to so many degrees, 50 for true, which leaves a post of six sides its edges.
   */
  readonly smooth?: boolean | number;
}

/**
 * How a part takes the light: `matte` unless given, as stone, wood, cloth, skin and paint do, their colours telling
 * them apart; `metal` shines where the light falls and darkens where it does not, as brass, iron and gold; `gem` is
 * smooth and catches bright points of light, as glass, ice, crystal and water. Each one a model uses is a mesh, so a
 * thing of it costs a draw more.
 */
export type MaterialKind = 'matte' | 'metal' | 'gem';

/** Adjust a preset without changing the base colour, the sheet or the normals. */
export interface MaterialFinish {
  /** Width of a highlight, from 0 for polished to 1 for very rough. */
  readonly roughness?: number;
  /** 0 for a dielectric such as enamel, 1 for solid metal. */
  readonly metallic?: number;
}

/** How `m.mesh` takes a geometry. */
export interface MeshOptions {
  /** RGB as 0xRRGGBB, times the geometry's own vertex colours. White unless given. */
  readonly color?: number;
  /** A finish of the kit, or a Material3D of the game's own. Parts of one material object share a mesh. */
  readonly material?: MaterialKind | Material3D;
  /** Makes new normals: true or the largest bend in degrees to blend across, false for flat faces. */
  readonly smooth?: boolean | number;
  /** False leaves its texture coordinates behind, so that a model sheet paints the part. */
  readonly uvs?: boolean;
}

/** A value along a sweep: at its end, at each point of its path, or as a function of the share of its length. */
export type Along<T> = T | readonly T[] | ((share: number) => T);

export interface SweepOptions {
  /** Degrees the outline turns about the path: one number for the end, a list for each point, or a function. */
  readonly twist?: Along<number>;
  /** The outline's size: one number for the end, a list for each point ([x, y] for each axis), or a function. 0 at an end is a tip. */
  readonly scale?: number | readonly (number | readonly [number, number])[] | ((share: number) => number | readonly [number, number]);
  /** Sides of a round bar, when the outline is a radius. 12 unless given. */
  readonly sides?: number;
  /** Rings between two points of the path, 4 unless given or more for a strong twist. 1 keeps straight runs with mitred corners. */
  readonly steps?: number;
  /** Close both ends with flat faces. Default true. */
  readonly caps?: boolean;
  /** Joins the last point of the path to its first. */
  readonly closed?: boolean;
  /** Blends the sides across bends of up to 60° or so many degrees; false keeps flat faces. Default true. */
  readonly smooth?: boolean | number;
  /** Which way the outline's y points where the path starts. World up unless given. */
  readonly up?: Vec3;
}

export interface ExtrudeOptions {
  /** Cuts the front and back rims, of the holes too, by so much. The outline keeps its size. */
  readonly bevel?: number;
  /** Cuts in the bevel: 1 is flat, more make it round, up to 8. */
  readonly steps?: number;
  /** Outlines cut through it, each inside the outline and clear of the others. */
  readonly holes?: readonly Outline[];
}

export interface OntoOptions {
  /** The side it is set on, or a direction from the base's middle: `[0, 1, 1]` is above and in front. 'top' unless given. */
  readonly from?: Side | 'top' | 'bottom' | Vec3;
  /** Where on that side: how far from the middle of the base's box. */
  readonly at?: Offset;
  /** How far it is pressed in. 0 unless given. */
  readonly sink?: number;
  /** Turns it with the surface: true turns the side of it that faces out, 'top' or another names the side to face out. */
  readonly turn?: boolean | Side | 'top' | 'bottom';
}

/** The colour at a point of the model whose surface faces `normal`; `color` is the present one, linear. */
export type Tint = (point: Vec3, normal: Vec3, color: Vec3) => number | Vec3;

/** One extra directional light without shadows. Place it behind the subject as seen by the gameplay camera. */
export interface RimLight {
  /** The side it shines from in world space, for example [4, 3, -6] when the camera is towards +z. */
  readonly from: Vec3;
  /** RGB as 0xRRGGBB. */
  readonly color: number;
  /** 0 removes the light, up to 4. */
  readonly intensity: number;
}

/** Set the lighting and grading after game.look(). The quality preset still controls shadows and post-processing. */
export interface WorldLook {
  /** Highlight compression, applied by the renderer even without a post-processing pass. */
  readonly toneMapping?: 'none' | 'reinhard' | 'aces';
  /** Half the sun's shadow coverage in world units around the camera target, 1–128. Single cascade only. */
  readonly shadowExtent?: number;
  /** Sun shadow filter radius in texels, 0–3. Zero uses one sample. */
  readonly shadowRadius?: number;
  /** Reapply at setup after a restart or quality change. False removes it. Low quality leaves it out. */
  readonly rim?: RimLight | false;
  /** How strongly what is bright spills a glow round it, 0 to 1: lamps, crystals, the sun on water. 0 turns it off. */
  readonly bloom?: number;
  /** How dark the creases and the feet of things are, 0 to 1, where the device draws it. */
  readonly occlusion?: number;
  /** How much the corners darken, 0 to 1. */
  readonly vignette?: number;
  /** The strength of the colours: 1 as lit, less towards grey, more stronger. */
  readonly saturation?: number;
  /** 1 as lit; more darkens the darks and brightens the lights. */
  readonly contrast?: number;
  /** How bright the whole frame is: 1 as lit. */
  readonly exposure?: number;
}

/** A picture's pixels: its width, its height and its RGBA bytes, row by row from the top. */
export interface SheetPixels {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

/** A painted kind's picture and how a point of a mesh is placed on it, for meshes a game builds of its own. */
export interface Painting {
  /** The picture the kind is painted with: its sheet's three views, with their surroundings filled. */
  readonly texture: Texture3D;
  /**
   * The texture coordinates of a mesh's triangles, its corners `points` (x, y and z in a row) in its own space, which
   * `offset` moves into the model's: as a game's rig keeps a part's corners from its bone's place.
   */
  uvs(points: ArrayLike<number>, offset?: Vec3): Float32Array;
}

interface PartData {
  name: string;
  color: number;
  glow: boolean;
  apart: boolean;
  held: boolean;
  inside: boolean;
  material: MaterialKind;
  surface?: Required<MaterialFinish>;
  /** A material of the game's own, instead of a finish of the kit. */
  own?: Material3D;
  /** Largest bend in degrees across which to join normals. Absent or zero keeps flat faces. */
  smoothing?: number;
  /** Position components before the flat end caps of a loft or a sweep. */
  sideLength?: number;
  /** A curved primitive, which the model's `smooth` option smooths. */
  round?: boolean;
  /** Weigh normals by area too, and keep a sharp tip's: kit version 5's shapes. */
  careful?: boolean;
  /** Its triangles' corners, x, y and z in a row, in the model's space; with an index, the corners it picks from. */
  points: number[];
  index?: number[];
  /** Normals of its own, for each corner of `points`. */
  normals?: number[];
  /** Linear colours for each corner, times `color`. */
  tints?: number[];
  /** Texture coordinates of its own, and a second set. */
  uvs?: number[];
  uvs1?: number[];
  /** What the creases leave of each corner's light. */
  dim?: number[];
  /** Whether its geometry had tangents, for a normal map. */
  tangents?: boolean;
  /** What was made otherwise than asked. */
  notes?: string[];
}

// The kit's own names live in this closure: Wing bundles a game's modules into one scope, where a top-level `ring`
// or `ball` of the kit would meet one of the game's.
const MODEL3D_KIT = (() => {
const AXES: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
/** How each material takes the light: its roughness and its metalness. */
const MATERIALS: Readonly<Record<MaterialKind, Required<MaterialFinish>>> = {
  matte: { roughness: 0.85, metallic: 0 },
  metal: { roughness: 0.35, metallic: 0.8 },
  gem: { roughness: 0.15, metallic: 0 }
};
/** The version in the second line of this file, for Wing's checks of the models. */
const KIT_VERSION = 5;
/**
 * Kits 1 to 4 made no more than 16 sides, 12 on a limb, a ball of detail 2 and a rock of 24 corners, and said nothing.
 * Wing writes `true` here when it moves a game from one of them to this kit, so that its models stay as they are: set
 * it to false for the limits below.
 */
const EARLIER_LIMITS = false;
/** The most sides round a part. At 96 a circle that fills a phone's screen is within a pixel of round. */
const MOST_SIDES = 96;
/** The most triangles of one sweep, and of one part after a split. */
const MOST_TRIANGLES = 20000;
const SIDES: Readonly<Record<Side | 'top' | 'bottom', Vec3>> = {
  'left': [-1, 0, 0],
  'right': [1, 0, 0],
  'front': [0, 0, 1],
  'back': [0, 0, -1],
  '-x': [-1, 0, 0],
  '+x': [1, 0, 0],
  '+z': [0, 0, 1],
  '-z': [0, 0, -1],
  'top': [0, 1, 0],
  'bottom': [0, -1, 0]
};
/** What a part carries for each corner of `points`, and how many numbers each corner takes. */
const CARRIED = [
  ['points', 3],
  ['normals', 3],
  ['tints', 3],
  ['uvs', 2],
  ['uvs1', 2],
  ['dim', 1]
] as const;

function fail(what: string): never {
  throw new Error(`model3d: ${what}`);
}

function finite(...values: number[]): void {
  for (const value of values) if (!Number.isFinite(value)) fail('a size or a place is not a number');
}

/**
 * A part of a model, or several parts moved as one. Every method that places, turns, sizes or names returns the
 * piece, to go on with.
 */
class ModelPiece {
  readonly #parts: PartData[];
  #toward: [number, number, number] = [0, -1, 0];

  constructor(parts: PartData[]) {
    this.#parts = parts;
  }

  /** The parts' data, for the kit. */
  partsOf(): readonly PartData[] {
    return this.#parts;
  }

  /** The box round it: its lowest and highest x, y and z. */
  get box(): { readonly min: Vec3; readonly max: Vec3 } {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const part of this.#parts)
      for (let i = 0; i < part.points.length; i++) {
        const k = i % 3;
        min[k] = Math.min(min[k]!, part.points[i]!);
        max[k] = Math.max(max[k]!, part.points[i]!);
      }
    return { min: min as unknown as Vec3, max: max as unknown as Vec3 };
  }
  get width(): number {
    const { min, max } = this.box;
    return max[0] - min[0];
  }
  get height(): number {
    const { min, max } = this.box;
    return max[1] - min[1];
  }
  get depth(): number {
    const { min, max } = this.box;
    return max[2] - min[2];
  }
  /** The middle of its box. */
  get middle(): Vec3 {
    const { min, max } = this.box;
    return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  }
  get top(): number {
    return this.box.max[1];
  }
  get bottom(): number {
    return this.box.min[1];
  }

  /** A point on its box: the middle of a face (`'top'`, `'front'` …) or of the box, moved by `offset`. */
  point(spot: Spot = 'center', offset: Offset = {}): Vec3 {
    const { min, max } = this.box;
    const p = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    if (spot === 'top') p[1] = max[1];
    else if (spot === 'bottom') p[1] = min[1];
    else if (spot === 'left') p[0] = min[0];
    else if (spot === 'right') p[0] = max[0];
    else if (spot === 'front') p[2] = max[2];
    else if (spot === 'back') p[2] = min[2];
    return [p[0]! + (offset.x ?? 0), p[1]! + (offset.y ?? 0), p[2]! + (offset.z ?? 0)];
  }

  /** Moves it by so much along each axis. */
  move(x = 0, y = 0, z = 0): this {
    finite(x, y, z);
    for (const part of this.#parts)
      for (let i = 0; i < part.points.length; i += 3) {
        part.points[i] = part.points[i]! + x;
        part.points[i + 1] = part.points[i + 1]! + y;
        part.points[i + 2] = part.points[i + 2]! + z;
      }
    return this;
  }

  /** Puts the middle of its box at a place; an axis not given stays. */
  at(x?: number, y?: number, z?: number): this {
    const m = this.middle;
    return this.move(x === undefined ? 0 : x - m[0], y === undefined ? 0 : y - m[1], z === undefined ? 0 : z - m[2]);
  }

  /** Stands its lowest point on the ground, y = 0 unless given. */
  ground(y = 0): this {
    this.#toward = [0, -1, 0];
    return this.move(0, y - this.bottom, 0);
  }

  /** Sits it on the top of `base`, in the middle of it unless an offset moves it. */
  on(base: ModelPiece, offset: Offset = {}): this {
    const m = this.middle;
    const b = base.middle;
    this.move(b[0] + (offset.x ?? 0) - m[0], base.top + (offset.y ?? 0) - this.bottom, b[2] + (offset.z ?? 0) - m[2]);
    this.#toward = [0, -1, 0];
    return this;
  }

  /** Hangs it under `above`, in the middle of it unless an offset moves it. */
  under(above: ModelPiece, offset: Offset = {}): this {
    const m = this.middle;
    const b = above.middle;
    this.move(b[0] + (offset.x ?? 0) - m[0], above.bottom + (offset.y ?? 0) - this.top, b[2] + (offset.z ?? 0) - m[2]);
    this.#toward = [0, 1, 0];
    return this;
  }

  /**
   * Sets it against a side of `other`: `'right'` (+x), `'left'` (−x), `'front'` (+z, the way a model faces) or
   * `'back'`, level with the middle of `other` unless an offset moves it.
   */
  beside(other: ModelPiece, side: Side, offset: Offset = {}): this {
    const axis = side === 'left' || side === 'right' || side === '+x' || side === '-x' ? 0 : 2;
    const sign = side === 'right' || side === '+x' || side === 'front' || side === '+z' ? 1 : -1;
    const { min, max } = this.box;
    const o = other.box;
    const m = this.middle;
    const b = other.middle;
    const shift = [offset.x ?? 0, offset.y ?? 0, offset.z ?? 0];
    const delta = [b[0] + shift[0]! - m[0], b[1] + shift[1]! - m[1], b[2] + shift[2]! - m[2]];
    // Along the side's own axis it touches the face of `other`; an offset that way moves it out or in.
    delta[axis] = (sign > 0 ? o.max[axis] - min[axis] : o.min[axis] - max[axis]) + shift[axis]!;
    this.move(delta[0]!, delta[1]!, delta[2]!);
    this.#toward = axis === 0 ? [-sign, 0, 0] : [0, 0, -sign];
    return this;
  }

  /** Lines up an edge of its box (`'min'`, `'center'` or `'max'` along an axis) with a value. */
  align(axis: Axis, edge: Edge, value: number): this {
    finite(value);
    const k = AXES[axis];
    const { min, max } = this.box;
    const now = edge === 'min' ? min[k] : edge === 'max' ? max[k] : (min[k] + max[k]) / 2;
    const delta = [0, 0, 0];
    delta[k] = value - now;
    return this.move(delta[0]!, delta[1]!, delta[2]!);
  }

  /** Lines up an edge of its box with an edge of `other`'s, the same edge unless another is given. */
  alignTo(other: ModelPiece, axis: Axis, edge: Edge = 'center', otherEdge: Edge = edge): this {
    const k = AXES[axis];
    const { min, max } = other.box;
    return this.align(axis, edge, otherEdge === 'min' ? min[k] : otherEdge === 'max' ? max[k] : (min[k] + max[k]) / 2);
  }

  /**
   * Sets it on the surface of `base`, where a ray from a side meets it first: an eye on a round head, a rivet on a
   * curved plate, a horn on a brow. `{ from: 'front', at: { x: 0.1, y: 0.05 } }` looks from the front, so far from
   * the middle of the base's box. `{ turn: 'top' }` turns its top to point out of the surface.
   */
  onto(base: ModelPiece, options: OntoOptions = {}): this {
    const { from = 'top', at = {}, sink = 0, turn = false } = options;
    const side = directionOf(from, 'onto');
    const b = base.middle;
    const through: Vec3 = [b[0] + (at.x ?? 0), b[1] + (at.y ?? 0), b[2] + (at.z ?? 0)];
    finite(...through, sink);
    const hit = struck(base.partsOf(), through, side);
    if (!hit) {
      const { min, max } = base.box;
      const range = (['x', 'y', 'z'] as const).filter((_, k) => Math.abs(side[k]!) < 0.999).map(axis => {
        const k = AXES[axis];
        const say = (value: number): string => String(Math.round(value * 1000) / 1000);
        return `${axis} ${say(at[axis] ?? 0)} (its box runs from ${say(min[k] - b[k])} to ${say(max[k] - b[k])})`;
      });
      const what = typeof from === 'string' ? from : `[${from.join(', ')}]`;
      fail(`onto met nothing: ${base.partsOf()[0]?.name ?? 'the base'} has no surface seen from ${what} at ${range.join(', ')}`);
    }
    let out: Vec3 = side;
    if (turn) {
      const face = turn !== true ? directionOf(turn, 'onto') : typeof from === 'string' ? side : SIDES.top;
      transformed(this.#parts, between(face, hit.normal), this.middle);
      out = hit.normal;
    }
    const m = this.middle;
    const low = reach(this.#parts, out)[0] - (m[0] * out[0] + m[1] * out[1] + m[2] * out[2]);
    this.move(hit.point[0] - m[0] - out[0] * low, hit.point[1] - m[1] - out[1] * low, hit.point[2] - m[2] - out[2] * low);
    this.#toward = [-out[0], -out[1], -out[2]];
    return sink ? this.sink(sink) : this;
  }

  /**
   * Presses it into the piece it was last placed against (`on`, `under`, `beside`, `onto`, `ground`) by `depth`, a
   * fifth of its own size that way unless given, so that the two join without a crack.
   */
  sink(depth?: number): this {
    const [x, y, z] = this.#toward;
    const [low, high] = Number(!x) + Number(!y) + Number(!z) === 2 ? [0, x ? this.width : y ? this.height : this.depth] : reach(this.#parts, this.#toward);
    const d = depth ?? (high - low) * 0.2;
    finite(d);
    return this.move(x * d, y * d, z * d);
  }

  /** Turns it about the middle of its box, by angles in degrees about x, then y, then z. */
  turn(x = 0, y = 0, z = 0): this {
    finite(x, y, z);
    transformed(this.#parts, turning(x, y, z), this.middle);
    return this;
  }

  /** Sizes it about the middle of its box: one number for all three axes, or one for each. */
  scale(x: number, y: number = x, z: number = x): this {
    finite(x, y, z);
    if (!x || !y || !z) fail('a scale of 0 leaves nothing');
    transformed(this.#parts, [x, 0, 0, 0, y, 0, 0, 0, z], this.middle);
    return this;
  }

  /** Names it, or every part of it, for Wing's check of the model. */
  name(name: string): this {
    for (const part of this.#parts) part.name = String(name);
    return this;
  }

  /** Colours it, every part of it, 0xRRGGBB. What a tint or a geometry's own vertex colours gave is multiplied by it. */
  color(color: number): this {
    for (const part of this.#parts) part.color = color;
    return this;
  }

  /**
   * Colours it corner by corner: `paint(point, normal, color)` gives 0xRRGGBB, or linear [r, g, b] from 0 to 1, for
   * each corner where it now is in the model. Stripes, wear on what faces up, a gradient, moss: no texture, no shader.
   * A pattern finer than the triangles needs `{ split: 0.05 }`, the longest edge to leave.
   */
  tint(paint: Tint, options: { readonly split?: number } = {}): this {
    if (typeof paint !== 'function') fail('tint needs a function of a point and a normal that gives a colour');
    if (options.split !== undefined) this.split(options.split);
    for (const part of this.#parts) {
      const { normals } = arrays([part]);
      const now = linear(part.color);
      const p = part.points;
      const tints: number[] = [];
      for (let i = 0; i < p.length; i += 3) {
        const present = [0, 1, 2].map(k => now[k]! * (part.tints?.[i + k] ?? 1)) as unknown as Vec3;
        const given = paint([p[i]!, p[i + 1]!, p[i + 2]!], [normals[i]!, normals[i + 1]!, normals[i + 2]!], present);
        const isHex = typeof given === 'number';
        const good = isHex
          ? Number.isInteger(given) && given >= 0 && given <= 0xffffff
          : Array.isArray(given) && given.length === 3 && given.every(v => v >= 0 && v <= 1);
        if (!good) fail(`the tint of ${part.name} gave ${typeof given === 'number' ? given : JSON.stringify(given)}: 0xRRGGBB, or linear [r, g, b] from 0 to 1`);
        tints.push(...(isHex ? linear(given) : given));
      }
      part.tints = tints;
      part.color = 0xffffff;
    }
    return this;
  }

  /** Cuts its triangles until no edge is longer than `length`, for a tint or `occlusion` to show between its corners. */
  split(length: number): this {
    if (!Number.isFinite(length) || length <= 0) fail('split needs the longest edge to leave, above 0');
    for (const part of this.#parts) divide(part, length);
    return this;
  }

  /**
   * Set the preset and optional finish for every part. Omitted properties return to the preset. Or give it a Material3D
   * of the game's own, with its textures and shader: its colours show when the material has `vertexColors: true`.
   */
  material(kind: MaterialKind | Material3D, finish: MaterialFinish = {}): this {
    if (isMaterial(kind)) {
      for (const part of this.#parts) part.own = kind;
      return this;
    }
    if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(MATERIALS, kind))
      fail(`there is no material ${String(kind)}: matte, metal or gem, or a Material3D of the game's own`);
    if (!finish || typeof finish !== 'object' || Array.isArray(finish)) fail('a material finish needs an options object');
    const surface = { ...MATERIALS[kind] };
    for (const key of ['roughness', 'metallic'] as const) {
      const value = finish[key];
      if (value === undefined) continue;
      if (!Number.isFinite(value) || value < 0 || value > 1) fail(`material needs ${key} from 0 to 1`);
      surface[key] = value;
    }
    for (const part of this.#parts) {
      part.material = kind;
      part.surface = surface;
      delete part.own;
    }
    return this;
  }

  /**
   * Blend normals within each part up to a bend of this many degrees. Zero restores flat faces. For every round part of
   * a model at once: `defineModel(kind, build, { smooth: true })`.
   */
  smooth(degrees = 60): this {
    if (!Number.isFinite(degrees) || degrees < 0 || degrees > 180) fail('smooth needs an angle from 0 to 180 degrees');
    for (const part of this.#parts) {
      if (part.normals) {
        // New normals for a geometry that brought its own: worked out from its faces.
        unshare(part);
        delete part.normals;
        part.careful = true;
      }
      part.smoothing = degrees;
    }
    return this;
  }

  /** Makes it shine with its own colour, unlit, as a lamp, a flame or a screen. */
  glow(): this {
    for (const part of this.#parts) part.glow = true;
    return this;
  }

  /** Marks it as meant to float apart from the rest, as a halo: Wing's check does not call it loose. */
  apart(): this {
    for (const part of this.#parts) part.apart = true;
    return this;
  }

  /** Marks it as meant to lie inside another part, as a flame in its glass: Wing's check does not call it hidden. */
  inside(): this {
    for (const part of this.#parts) part.inside = true;
    return this;
  }

  /**
   * Marks it as what the figure holds, as a sword, a paddle or a lantern, which its model sheet does not draw: a
   * painted model keeps its colours, and Wing's check against the sheet leaves it out.
   */
  held(): this {
    for (const part of this.#parts) part.held = true;
    return this;
  }
}

/** What builds a model: makes its parts and repeats them. Every part it makes is in the model. */
class ModelBuilder {
  readonly #parts: PartData[] = [];
  /** What the part about to be made was asked for and does not get. */
  #notes: string[] = [];

  #make(points: number[], color: number, name: string, more: Partial<PartData> = {}): ModelPiece {
    if (!points.length) fail(`a ${name} with no size`);
    for (const value of points) if (!Number.isFinite(value)) fail(`a ${name} of sizes that are not numbers`);
    const part: PartData = { name, color, glow: false, apart: false, held: false, inside: false, material: 'matte', points, ...more };
    if (this.#notes.length) part.notes = [...(part.notes ?? []), ...this.#notes];
    this.#notes = [];
    this.#parts.push(part);
    return new ModelPiece([part]);
  }

  /** A count as a part can have it, from `low` to `high`, or to `earlier` under the limits of kits 1 to 4. */
  #count(shape: string, unit: string, asked: number, low: number, high: number, earlier: number): number {
    const most = EARLIER_LIMITS ? earlier : high;
    const made = Math.max(low, Math.min(most, Math.round(Number.isFinite(asked) ? asked : low)));
    if (Math.round(asked) !== made) {
      const why = EARLIER_LIMITS && asked > most && most < high ? `, the most of the kit it was built with: EARLIER_LIMITS in the kit lifts it` : '';
      this.#notes.push(`${shape} asked for ${unit} ${asked} and was made with ${made}${why}`);
    }
    return made;
  }

  #sides(shape: string, sides: number, low = 3, earlier = 16): number {
    return this.#count(shape, 'sides', sides, low, MOST_SIDES, earlier);
  }

  /** Every part made, for the kit. */
  partsOf(): readonly PartData[] {
    return this.#parts;
  }

  /**
   * A part of any shape, from a geometry the game made: createGeometry3D with its own corners, an SDF mesh, an engine
   * tube, extrusion, lathe or torus, or several merged. It stands where its corners are, keeps its normals, its vertex
   * colours and its uvs, and is placed, turned, sized, mirrored, copied and ringed as any other part. With
   * `{ material: 'metal' }` it joins the kit's mesh of that finish; with a Material3D of the game's own it keeps that
   * material, its textures and its shader. The geometry is copied: use it again, or dispose of it.
   */
  mesh(name: string, geometry: Geometry3D, options: MeshOptions = {}): ModelPiece {
    if (typeof name !== 'string' || !name) fail("mesh needs the part's name, then its geometry: m.mesh('crest', geometry)");
    const { color = 0xffffff, material, smooth, uvs = true } = options;
    const { points, ...more } = taken(name, geometry);
    if (!uvs) {
      delete more.uvs;
      delete more.uvs1;
    }
    const piece = this.#make(points, color, name, more);
    if (material !== undefined) piece.material(material);
    if (smooth !== undefined || !more.normals) piece.smooth(smooth === true || smooth === undefined ? 60 : smooth || 0);
    return piece;
  }

  /** A box; `bevel` cuts its edges at 45° by so much, which catches the light as a made thing does. */
  box(width: number, height: number, depth: number, color: number, options: { readonly bevel?: number } = {}): ModelPiece {
    finite(width, height, depth);
    const bevel = options.bevel ?? 0;
    const most = 0.45 * Math.min(Math.abs(width), Math.abs(height), Math.abs(depth));
    if (bevel > most) this.#notes.push(`box asked for a bevel of ${bevel} and was made with ${Math.round(most * 1e4) / 1e4}`);
    return this.#make(cuboid(Math.abs(width), Math.abs(height), Math.abs(depth), bevel), color, 'box');
  }

  /** An upright prism of `sides` (6 unless given) round `radius`: a post, a pillar, a drum, a wheel turned on its side. */
  prism(radius: number, height: number, color: number, sides = 6): ModelPiece {
    finite(radius, height);
    return this.#make(frustum(Math.abs(radius), Math.abs(radius), Math.abs(height), this.#sides('prism', sides)), color, 'prism', { round: true });
  }

  /** An upright prism narrowing from `bottom` to `top` radius: a tower, a trunk, a body. */
  taper(bottom: number, top: number, height: number, color: number, sides = 6): ModelPiece {
    finite(bottom, top, height);
    return this.#make(frustum(Math.abs(bottom), Math.abs(top), Math.abs(height), this.#sides('taper', sides)), color, 'taper', { round: true });
  }

  /** A cone, or a pyramid of few sides (`sides` 4): a roof, a spike, a hat. */
  cone(radius: number, height: number, color: number, sides = 6): ModelPiece {
    finite(radius, height);
    return this.#make(frustum(Math.abs(radius), 0, Math.abs(height), this.#sides('cone', sides)), color, 'cone', { round: true });
  }

  /** A faceted ball: `detail` 0 is 20 faces, 1 (the default) 80, 2 is 320, up to 4 with 5120. Scale it for an egg or a head. */
  ball(radius: number, color: number, detail = 1): ModelPiece {
    finite(radius);
    return this.#make(ball(Math.abs(radius), this.#count('ball', 'detail', detail, 0, 4, 2)), color, 'ball', { round: true });
  }

  /** Half a ball standing on its flat side: a dome, a cap, a mound. */
  dome(radius: number, color: number, sides = 8): ModelPiece {
    finite(radius);
    return this.#make(dome(Math.abs(radius), this.#sides('dome', sides, 4)), color, 'dome', { round: true });
  }

  /**
   * A gable roof: a box whose top runs to a ridge along x, in the middle; with `{ ridge: 'back' }` a ramp rising to
   * the back.
   */
  wedge(width: number, height: number, depth: number, color: number, options: { readonly ridge?: 'middle' | 'back' } = {}): ModelPiece {
    finite(width, height, depth);
    return this.#make(wedge(Math.abs(width), Math.abs(height), Math.abs(depth), options.ridge === 'back'), color, 'wedge');
  }

  /**
   * A limb from one point of the model to another: an arm, a leg, a branch, a barrel, a spear. It narrows to `end`
   * (its radius at `to`) when given, with `sides` round it (5 unless given). It is made where it is.
   */
  limb(from: Vec3, to: Vec3, radius: number, color: number, options: { readonly end?: number; readonly sides?: number } = {}): ModelPiece {
    finite(...from, ...to, radius);
    const axis = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const length = Math.hypot(axis[0]!, axis[1]!, axis[2]!);
    if (length <= 0) fail('a limb from a point to the same point');
    const points = frustum(Math.abs(radius), Math.abs(options.end ?? radius), length, this.#sides('limb', options.sides ?? 5, 3, 12));
    // Turns +y onto the limb's direction, about the axis across both.
    const [ux, uy, uz] = [axis[0]! / length, axis[1]! / length, axis[2]! / length];
    const cos = uy;
    let [kx, kz] = [uz, -ux];
    const across = Math.hypot(kx, kz);
    const sin = across;
    if (across > 1e-9) {
      kx /= across;
      kz /= across;
    }
    const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
    for (let i = 0; i < points.length; i += 3) {
      let [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!];
      if (across > 1e-9) {
        // Rodrigues: v cos + (k × v) sin + k (k · v)(1 − cos), with k = (kx, 0, kz).
        const kv = kx * x + kz * z;
        const cx = -kz * y;
        const cy = kz * x - kx * z;
        const cz = kx * y;
        [x, y, z] = [x * cos + cx * sin + kx * kv * (1 - cos), y * cos + cy * sin, z * cos + cz * sin + kz * kv * (1 - cos)];
      } else if (cos < 0) [x, y, z] = [x, -y, -z];
      points[i] = x + middle[0]!;
      points[i + 1] = y + middle[1]!;
      points[i + 2] = z + middle[2]!;
    }
    return this.#make(points, color, 'limb', { round: true });
  }

  /**
   * A curved shell through 2–32 horizontal ellipses, in increasing y. Vary their centres to bend a body,
   * petal or horn. Like a lathe, the finished shape is centred for placement. Turn it to lay it on its side.
   */
  loft(sections: readonly LoftSection[], color: number, options: LoftOptions = {}): ModelPiece {
    const { points, sideLength } = loftSurface(sections, options);
    const piece = this.#make(points, color, 'loft');
    for (const part of piece.partsOf()) part.sideLength = sideLength;
    return options.smooth === false ? piece : piece.smooth();
  }

  /** A shape turned round the y axis from an outline of [radius, y] pairs, bottom to top: a vase, a bell, a tower. */
  lathe(outline: readonly (readonly [number, number])[], color: number, sides = 8): ModelPiece {
    if (!Array.isArray(outline) || outline.length < 2) fail('a lathe needs an outline of two points or more');
    for (const [r, y] of outline) finite(r, y);
    return this.#make(centred(lathe(outline, this.#sides('lathe', sides))), color, 'lathe', { round: true });
  }

  /**
   * A flat outline of [x, y] points, drawn as seen from the front, made `depth` thick: a blade, a flag, a sign, a
   * wing, a leaf. It faces +z; turn it to lay it down. `{ bevel, steps }` cuts or rounds its rims, which catch the
   * light, and `{ holes: [outline, …] }` cuts windows, slots and loops through it.
   */
  extrude(outline: Outline, depth: number, color: number, options: ExtrudeOptions = {}): ModelPiece {
    if (!Array.isArray(outline) || outline.length < 3) fail('an extruded outline needs three points or more');
    for (const [x, y] of outline) finite(x, y);
    finite(depth);
    const { bevel = 0, steps = 1, holes = [] } = options;
    if (!bevel && !holes.length) return this.#make(centred(extrude(outline, Math.abs(depth))), color, 'extrude');
    const cuts = this.#count('extrude', 'steps', steps, 1, 8, 8);
    const { points, bevel: made } = plate(outline, holes, Math.abs(depth), bevel, cuts);
    if (made < bevel) this.#notes.push(`extrude asked for a bevel of ${bevel} and was made with ${Math.round(made * 1e4) / 1e4}, the most its shape has room for`);
    const piece = this.#make(centred(points), color, 'extrude', { careful: true });
    return cuts > 1 ? piece.smooth(50) : piece;
  }

  /**
   * A closed outline of [x, y] corners, or a radius for a round bar, carried along a curve through the points of
   * `path`: a horn, a blade with a twist, a strap, a rail, a root, a braid. The outline can turn and change size on
   * the way (`twist`, `scale`), and its corners stay corners. Its y points up where the path starts; on a path that
   * starts straight up it points to the back, with x still to the right. It is made where the path is.
   */
  sweep(outline: Outline | number, path: readonly Vec3[], color: number, options: SweepOptions = {}): ModelPiece {
    const bar = typeof outline === 'number' ? this.#sides('sweep', options.sides ?? 12, 3, MOST_SIDES) : 0;
    const { points, sideLength, folded } = swept(bar ? round(Math.abs(outline as number), bar) : (outline as Outline), path, options);
    if (folded !== undefined) this.#notes.push(`sweep folds into itself near point ${folded} of its path, which bends tighter there than its outline is wide`);
    const piece = this.#make(points, color, 'sweep', { sideLength, careful: true });
    const { smooth = true } = options;
    return smooth === false ? piece : piece.smooth(smooth === true ? 60 : smooth);
  }

  /**
   * The solid round corners of the model, each face cut flat between the outermost of them, made where they are: a cut
   * stone, a crystal, a cliff, a boat's hull, a beast's head of planes. A corner inside the others makes no face.
   */
  hull(corners: readonly Vec3[], color: number): ModelPiece {
    if (!Array.isArray(corners) || corners.length < 4) fail('a hull needs four corners or more');
    if (corners.length > 48) fail('a hull takes 48 corners at most');
    for (const corner of corners) finite(...corner);
    return this.#make(hull(corners), color, 'hull');
  }

  /**
   * A stone of facets cut at random, `width` × `height` × `depth`: a rock, a boulder, a cliff's block, an island's
   * underside. The same `seed` cuts the same stone, so give each stone of a pile its own. More `corners`, more and
   * smaller facets: 6 to 48, 9 unless given.
   */
  rock(width: number, height: number, depth: number, color: number, options: { readonly seed?: number; readonly corners?: number } = {}): ModelPiece {
    finite(width, height, depth);
    const count = this.#count('rock', 'corners', options.corners ?? 9, 6, 48, 24);
    let state = Math.floor(Number.isFinite(options.seed) ? options.seed! : 1) >>> 0 || 1;
    const random = (): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // Six corners round the axes, each drawn in or out a little, keep it solid; the rest fall anywhere on it.
    const corners: Vec3[] = [];
    for (const axis of [0, 1, 2])
      for (const sign of [1, -1]) {
        const corner: [number, number, number] = [(random() - 0.5) * 0.5, (random() - 0.5) * 0.5, (random() - 0.5) * 0.5];
        corner[axis] = sign * (0.75 + 0.25 * random());
        corners.push(corner);
      }
    for (let i = corners.length; i < count; i++) {
      const y = 2 * random() - 1;
      const turn = 2 * Math.PI * random();
      const reach = 0.8 + 0.2 * random();
      const across = Math.sqrt(1 - y * y) * reach;
      corners.push([Math.cos(turn) * across, y * reach, Math.sin(turn) * across]);
    }
    const points = hull(corners);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < points.length; i++) {
      min[i % 3] = Math.min(min[i % 3]!, points[i]!);
      max[i % 3] = Math.max(max[i % 3]!, points[i]!);
    }
    const size = [Math.abs(width), Math.abs(height), Math.abs(depth)];
    for (let i = 0; i < points.length; i++) {
      const k = i % 3;
      points[i] = ((points[i]! - (min[k]! + max[k]!) / 2) / Math.max(1e-9, max[k]! - min[k]!)) * size[k]!;
    }
    return this.#make(points, color, 'rock');
  }

  /**
   * A tube through points of the model, of limbs joined by small balls: a pipe, a rope, a tail, a handle. With more than
   * 12 sides it is one skin with mitred corners. `m.sweep(radius, points, color)` carries it along a curve instead.
   */
  tube(points: readonly Vec3[], radius: number, color: number, sides = 5): ModelPiece {
    if (!Array.isArray(points) || points.length < 2) fail('a tube needs two points or more');
    if (sides > 12 && !EARLIER_LIMITS) {
      const count = this.#sides('tube', sides);
      const { sideLength, points: skin } = swept(round(Math.abs(radius), count), points, { steps: 1 });
      return this.#make(skin, color, 'tube', { sideLength, careful: true, round: true });
    }
    const pieces: ModelPiece[] = [];
    for (let i = 0; i + 1 < points.length; i++) pieces.push(this.limb(points[i]!, points[i + 1]!, radius, color, { sides }));
    for (let i = 1; i + 1 < points.length; i++) pieces.push(this.ball(radius, color, 0).at(...points[i]!));
    return this.group(...pieces).name('tube');
  }

  /** Every part made so far, as one piece: to turn the whole model about, as a car built facing +z to face −z. */
  all(): ModelPiece {
    return new ModelPiece([...this.#parts]);
  }

  /** Several pieces moved, turned, sized and named as one. */
  group(...pieces: ModelPiece[]): ModelPiece {
    return new ModelPiece(pieces.flatMap(piece => [...piece.partsOf()]));
  }

  /** A copy of a piece, in the same place: move it where it goes. */
  copy(piece: ModelPiece): ModelPiece {
    return new ModelPiece(
      piece.partsOf().map(part => {
        const copy = { ...part };
        for (const [key] of CARRIED) if (part[key]) copy[key] = part[key].slice();
        if (part.index) copy.index = part.index.slice();
        this.#parts.push(copy);
        return copy;
      })
    );
  }

  /** The other side of pieces, mirrored across x = 0 (or y, or z): an arm, an ear, a wheel. Returns the copies. */
  mirror(axis: Axis, ...pieces: ModelPiece[]): ModelPiece {
    const k = AXES[axis];
    const copies = pieces.flatMap(piece => [...this.copy(piece).partsOf()]);
    for (const part of copies) {
      for (const values of [part.points, part.normals ?? []])
        for (let i = k; i < values.length; i += 3) values[i] = -values[i]!;
      turnOver(part);
    }
    return new ModelPiece(copies);
  }

  /**
   * `count` pieces round where `make` makes each, `radius` out from it, each turned to face out unless
   * `{ turn: false }`: battlements, petals, legs, spokes. `start` turns the first, in degrees. The ring lies flat, its
   * first piece at the front; `{ axis: 'z' }` stands it up facing the front, as a dial or a wheel, `'x'` facing the
   * side, and a direction `[x, y, z]` any way: its first piece is then at the top, so make the piece pointing up.
   */
  ring(
    count: number,
    radius: number,
    make: (index: number) => ModelPiece,
    options: { readonly turn?: boolean; readonly start?: number; readonly axis?: Axis | Vec3 } = {}
  ): ModelPiece {
    finite(count, radius);
    const pieces: ModelPiece[] = [];
    const { axis = 'y' } = options;
    const a = typeof axis !== 'string' ? directionOf(axis, 'ring') : axis === 'x' ? SIDES.right : axis === 'z' ? SIDES.front : null;
    if (!a && axis !== 'y') fail(`ring has no axis ${String(axis)}: 'x', 'y', 'z' or a direction [x, y, z]`);
    for (let i = 0; i < Math.max(1, Math.round(count)); i++) {
      const angle = (options.start ?? 0) + (i * 360) / Math.max(1, Math.round(count));
      const piece = make(i);
      if (a) {
        // The top of the ring, or its front when it lies flat, turned about the axis.
        const first = Math.abs(a[1]) > 0.999 ? SIDES.front : SIDES.top;
        const along = first[0] * a[0] + first[1] * a[1] + first[2] * a[2];
        const turned = about(a, (angle * Math.PI) / 180);
        const out = unit(times(turned, [first[0] - a[0] * along, first[1] - a[1] * along, first[2] - a[2] * along]));
        if (options.turn !== false) transformed(piece.partsOf(), turned, piece.middle);
        pieces.push(piece.move(out[0] * radius, out[1] * radius, out[2] * radius));
        continue;
      }
      if (options.turn !== false) piece.turn(0, angle, 0);
      const rad = (angle * Math.PI) / 180;
      pieces.push(piece.move(Math.sin(rad) * radius, 0, Math.cos(rad) * radius));
    }
    return this.group(...pieces);
  }

  /** `count` pieces in a row about where `make` makes each, `step` apart: windows, planks, teeth. */
  row(count: number, step: Vec3, make: (index: number) => ModelPiece): ModelPiece {
    finite(count, ...step);
    const n = Math.max(1, Math.round(count));
    const pieces: ModelPiece[] = [];
    for (let i = 0; i < n; i++) {
      const at = i - (n - 1) / 2;
      pieces.push(make(i).move(step[0] * at, step[1] * at, step[2] * at));
    }
    return this.group(...pieces);
  }
}

/** Pushes a triangle. */
function tri(out: number[], a: Vec3, b: Vec3, c: Vec3): void {
  out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

/** Pushes a quad of four corners in order round it. */
function quad(out: number[], a: Vec3, b: Vec3, c: Vec3, d: Vec3): void {
  tri(out, a, b, c);
  tri(out, a, c, d);
}

/** Turns every triangle of a convex shape to face out from its middle. */
function outward(points: number[]): number[] {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  const corners = points.length / 3;
  for (let i = 0; i < points.length; i += 3) {
    cx += points[i]!;
    cy += points[i + 1]!;
    cz += points[i + 2]!;
  }
  cx /= corners;
  cy /= corners;
  cz /= corners;
  for (let i = 0; i < points.length; i += 9) faceAway(points, i, [cx, cy, cz]);
  return points;
}

/** Turns the triangle at `i` so that its normal points away from `from`, or along `towards` when it is given. */
function faceAway(points: number[], i: number, from: Vec3, towards?: Vec3): void {
  const ax = points[i]!;
  const ay = points[i + 1]!;
  const az = points[i + 2]!;
  const ux = points[i + 3]! - ax;
  const uy = points[i + 4]! - ay;
  const uz = points[i + 5]! - az;
  const vx = points[i + 6]! - ax;
  const vy = points[i + 7]! - ay;
  const vz = points[i + 8]! - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const out = towards ?? [
    (ax + points[i + 3]! + points[i + 6]!) / 3 - from[0],
    (ay + points[i + 4]! + points[i + 7]!) / 3 - from[1],
    (az + points[i + 5]! + points[i + 8]!) / 3 - from[2]
  ];
  if (nx * out[0] + ny * out[1] + nz * out[2] < 0) flip(points, i);
}

function flip(points: number[], i: number): void {
  for (let k = 0; k < 3; k++) {
    const kept = points[i + 3 + k]!;
    points[i + 3 + k] = points[i + 6 + k]!;
    points[i + 6 + k] = kept;
  }
}

/** A ring of `sides` corners of radius `r` at height `y`, a flat side facing +z. */
function ring(sides: number, r: number, y: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = ((i + 0.5) * Math.PI * 2) / sides;
    out.push([Math.sin(angle) * r, y, Math.cos(angle) * r]);
  }
  return out;
}

function frustum(bottom: number, top: number, height: number, sides: number): number[] {
  const out: number[] = [];
  const low = ring(sides, bottom, -height / 2);
  const high = ring(sides, top, height / 2);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    if (top > 0) quad(out, low[i]!, low[j]!, high[j]!, high[i]!);
    else tri(out, low[i]!, low[j]!, [0, height / 2, 0]);
    if (bottom > 0) tri(out, [0, -height / 2, 0], low[j]!, low[i]!);
    if (top > 0) tri(out, [0, height / 2, 0], high[i]!, high[j]!);
  }
  return outward(out);
}

function cuboid(w: number, h: number, d: number, bevel: number): number[] {
  const [x, y, z] = [w / 2, h / 2, d / 2];
  const out: number[] = [];
  const b = Math.max(0, Math.min(bevel, 0.45 * Math.min(w, h, d)));
  if (b <= 0) {
    const c = (sx: number, sy: number, sz: number): Vec3 => [sx * x, sy * y, sz * z];
    for (const s of [-1, 1]) {
      quad(out, c(s, -1, -1), c(s, 1, -1), c(s, 1, 1), c(s, -1, 1));
      quad(out, c(-1, s, -1), c(1, s, -1), c(1, s, 1), c(-1, s, 1));
      quad(out, c(-1, -1, s), c(1, -1, s), c(1, 1, s), c(-1, 1, s));
    }
    return outward(out);
  }
  // A box with every edge cut at 45°: each corner becomes three points, one on each of its faces.
  const px = (sx: number, sy: number, sz: number): Vec3 => [sx * x, sy * (y - b), sz * (z - b)];
  const py = (sx: number, sy: number, sz: number): Vec3 => [sx * (x - b), sy * y, sz * (z - b)];
  const pz = (sx: number, sy: number, sz: number): Vec3 => [sx * (x - b), sy * (y - b), sz * z];
  for (const s of [-1, 1]) {
    quad(out, px(s, -1, -1), px(s, 1, -1), px(s, 1, 1), px(s, -1, 1));
    quad(out, py(-1, s, -1), py(1, s, -1), py(1, s, 1), py(-1, s, 1));
    quad(out, pz(-1, -1, s), pz(1, -1, s), pz(1, 1, s), pz(-1, 1, s));
    for (const t of [-1, 1]) {
      quad(out, px(s, t, -1), px(s, t, 1), py(s, t, 1), py(s, t, -1));
      quad(out, py(-1, s, t), py(1, s, t), pz(1, s, t), pz(-1, s, t));
      quad(out, px(s, -1, t), px(s, 1, t), pz(s, 1, t), pz(s, -1, t));
      for (const u of [-1, 1]) tri(out, px(s, t, u), py(s, t, u), pz(s, t, u));
    }
  }
  return outward(out);
}

const ICOSAHEDRON = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const v: Vec3[] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1]
  ];
  const f = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
  ];
  return f.map(face => face.map(i => v[i]!) as [Vec3, Vec3, Vec3]);
})();

function ball(radius: number, detail: number): number[] {
  const unit = (p: Vec3): Vec3 => {
    const l = Math.hypot(p[0], p[1], p[2]);
    return [(p[0] / l) * radius, (p[1] / l) * radius, (p[2] / l) * radius];
  };
  const mid = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  let faces = ICOSAHEDRON;
  for (let level = 0; level < detail; level++)
    faces = faces.flatMap(([a, b, c]) => {
      const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
      return [
        [a, ab, ca],
        [b, bc, ab],
        [c, ca, bc],
        [ab, bc, ca]
      ] as [Vec3, Vec3, Vec3][];
    });
  const out: number[] = [];
  for (const [a, b, c] of faces) tri(out, unit(a), unit(b), unit(c));
  return outward(out);
}

function dome(radius: number, sides: number): number[] {
  const rings = Math.max(2, Math.round(sides / 3));
  const out: number[] = [];
  const at = (step: number): Vec3[] => {
    const lift = (step / rings) * (Math.PI / 2);
    return ring(sides, Math.cos(lift) * radius, Math.sin(lift) * radius - radius / 2);
  };
  for (let step = 0; step < rings; step++) {
    const low = at(step);
    const high = at(step + 1);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      if (step + 1 === rings) tri(out, low[i]!, low[j]!, [0, radius / 2, 0]);
      else quad(out, low[i]!, low[j]!, high[j]!, high[i]!);
    }
  }
  const base = at(0);
  for (let i = 0; i < sides; i++) tri(out, [0, -radius / 2, 0], base[(i + 1) % sides]!, base[i]!);
  return outward(out);
}

function wedge(w: number, h: number, d: number, back: boolean): number[] {
  const [x, y, z] = [w / 2, h / 2, d / 2];
  const ridge = back ? -z : 0;
  const out: number[] = [];
  quad(out, [-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]);
  quad(out, [-x, -y, z], [x, -y, z], [x, y, ridge], [-x, y, ridge]);
  if (back) quad(out, [-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z]);
  else quad(out, [-x, -y, -z], [x, -y, -z], [x, y, ridge], [-x, y, ridge]);
  for (const s of [-1, 1]) tri(out, [s * x, -y, -z], [s * x, -y, z], [s * x, y, ridge]);
  return outward(out);
}

/** Sample each coordinate as a function of height. At a turn, stop the tangent before it overshoots. */
function loftSection(rows: readonly LoftSection[], i: number, t: number): LoftSection {
  const a = rows[i]!;
  const b = rows[i + 1]!;
  const dy = b[1] - a[1];
  const curve = (k: 0 | 2 | 3 | 4): number => {
    const slope = (p: LoftSection, q: LoftSection): number => (q[k] - p[k]) / (q[1] - p[1]);
    const join = (u: number, v: number): number => u * v <= 0 ? 0 : 2 * u * v / (u + v);
    const s = slope(a, b);
    const left = i === 0 ? s : join(slope(rows[i - 1]!, a), s);
    const right = i + 2 === rows.length ? s : join(s, slope(b, rows[i + 2]!));
    return a[k] + t * t * (3 - 2 * t) * (b[k] - a[k]) + dy * t * (1 - t) * ((1 - t) * left - t * right);
  };
  return [curve(0), a[1] + t * dy, curve(2), curve(3), curve(4)];
}

/** Side triangles first, then the flat end faces. Reuse each ring's first point at the seam. */
function loftSurface(rows: readonly LoftSection[], options: LoftOptions): { points: number[]; sideLength: number } {
  const { sides = 16, steps = 3, caps = true, smooth = true, budget = 8192 } = options;
  const integer = (n: number, low: number, high: number): boolean => Number.isInteger(n) && n >= low && n <= high;
  if (!integer(sides, 3, 48) || !integer(steps, 1, 8)) fail('loft needs 3–48 sides and 1–8 steps per interval');
  if (typeof caps !== 'boolean' || typeof smooth !== 'boolean') fail('loft caps and smooth must be booleans');
  if (!integer(budget, 1, 8192)) fail('loft triangle budget must be an integer from 1 to 8192');
  if (!Array.isArray(rows) || !integer(rows.length, 2, 32)) fail('loft needs 2–32 sections from bottom to top');
  const last = rows.length - 1;
  let tips = 0;
  for (let i = 0; i <= last; i++) {
    const row: LoftSection = rows[i]!;
    if (!Array.isArray(row) || row.length !== 5) fail('loft sections are [x, y, z, radiusX, radiusZ]');
    for (const v of row) if (!Number.isFinite(v) || !Number.isFinite(Math.fround(v))) fail('loft needs finite coordinates');
    if (i && row[1] <= rows[i - 1]![1]) fail('loft sections must increase in y');
    if ((i === 0 || i === last) && row[3] === 0 && row[4] === 0) tips++;
    else if (row[3] <= 0 || row[4] <= 0) fail('loft radii must be positive or both zero at an end');
  }
  if (tips === rows.length) fail('loft needs at least one section with positive radii');
  const triangles = sides * (2 * last * steps - tips + (caps ? 2 - tips : 0));
  if (triangles > budget) fail(`loft needs ${triangles} triangles, over its budget of ${budget}: reduce sides or steps`);

  const points: number[] = [];
  const ellipse = ([x, y, z, rx, rz]: LoftSection): Vec3[] => Array.from({ length: sides }, (_, j) => {
    const a = j * 2 * Math.PI / sides;
    return [x + rx * Math.cos(a), y, z + rz * Math.sin(a)] as Vec3;
  });
  const bottom = ellipse(rows[0]!);
  let low = bottom;
  for (let i = 0; i < last; i++) {
    for (let k = 1; k <= steps; k++) {
      const high = ellipse(k === steps ? rows[i + 1]! : loftSection(rows, i, k / steps));
      const startTip = i === 0 && k === 1 && rows[0]![3] === 0;
      const endTip = i === last - 1 && k === steps && rows[last]![3] === 0;
      for (let j = 0; j < sides; j++) {
        const next = (j + 1) % sides;
        if (!endTip) tri(points, low[j]!, high[j]!, high[next]!);
        if (!startTip) tri(points, low[j]!, high[next]!, low[next]!);
      }
      low = high;
    }
  }
  const sideLength = points.length;
  if (caps) {
    const [x, y, z, r] = rows[0]!;
    const [tx, ty, tz, tr] = rows[last]!;
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      if (r) tri(points, [x, y, z], bottom[j]!, bottom[next]!);
      if (tr) tri(points, [tx, ty, tz], low[next]!, low[j]!);
    }
  }
  centred(points);
  for (const v of points) if (!Number.isFinite(Math.fround(v))) fail('loft exceeds the coordinate range');
  return { points, sideLength };
}

function lathe(profile: readonly (readonly [number, number])[], sides: number): number[] {
  const rows = profile[0]![1] <= profile[profile.length - 1]![1] ? [...profile] : [...profile].reverse();
  const out: number[] = [];
  const rings = rows.map(([r, y]) => ring(sides, Math.max(0, r), y));
  for (let k = 0; k + 1 < rows.length; k++) {
    const [r0, y0] = rows[k]!;
    const [r1, y1] = rows[k + 1]!;
    // Out from the outline: its normal in the plane of radius and height, from the bottom to the top.
    const [nr, ny] = [y1 - y0, -(r1 - r0)];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const start = out.length;
      if (r0 <= 0 && r1 <= 0) continue;
      if (r0 <= 0) tri(out, rings[k]![i]!, rings[k + 1]![j]!, rings[k + 1]![i]!);
      else if (r1 <= 0) tri(out, rings[k]![i]!, rings[k]![j]!, rings[k + 1]![i]!);
      else quad(out, rings[k]![i]!, rings[k]![j]!, rings[k + 1]![j]!, rings[k + 1]![i]!);
      const angle = ((i + 1) * Math.PI * 2) / sides;
      const toward: Vec3 = [Math.sin(angle) * nr, ny, Math.cos(angle) * nr];
      for (let at = start; at < out.length; at += 9) faceAway(out, at, [0, 0, 0], toward);
    }
  }
  const capped = (k: number, up: boolean): void => {
    const [r, y] = rows[k]!;
    if (r <= 0) return;
    for (let i = 0; i < sides; i++) {
      const start = out.length;
      tri(out, [0, y, 0], rings[k]![i]!, rings[k]![(i + 1) % sides]!);
      faceAway(out, start, [0, 0, 0], [0, up ? 1 : -1, 0]);
    }
  };
  capped(0, false);
  capped(rows.length - 1, true);
  return out;
}

/** Triangles of a simple polygon by cutting off its ears; the polygon runs counter-clockwise. */
function triangulate(outline: readonly (readonly [number, number])[]): [number, number, number][] {
  const index = outline.map((_, i) => i);
  const out: [number, number, number][] = [];
  const cross = (a: number, b: number, c: number): number => {
    const [ax, ay] = outline[a]!;
    const [bx, by] = outline[b]!;
    const [cx, cy] = outline[c]!;
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  };
  const inside = (p: number, a: number, b: number, c: number): boolean =>
    cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = index.length * index.length;
  while (index.length > 3 && guard-- > 0) {
    let cut = false;
    for (let k = 0; k < index.length; k++) {
      const a = index[(k + index.length - 1) % index.length]!;
      const b = index[k]!;
      const c = index[(k + 1) % index.length]!;
      const turn = cross(a, b, c);
      if (turn === 0) {
        // A corner on a straight edge adds nothing: it goes.
        index.splice(k, 1);
        cut = true;
        break;
      }
      if (turn < 0) continue;
      if (index.some(p => p !== a && p !== b && p !== c && inside(p, a, b, c))) continue;
      out.push([a, b, c]);
      index.splice(k, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (index.length === 3) out.push([index[0]!, index[1]!, index[2]!]);
  return out;
}

function extrude(outline: readonly (readonly [number, number])[], depth: number): number[] {
  let area = 0;
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i]!;
    const [bx, by] = outline[(i + 1) % outline.length]!;
    area += ax * by - bx * ay;
  }
  const shape = area < 0 ? [...outline].reverse() : [...outline];
  const z = depth / 2;
  const out: number[] = [];
  for (const [a, b, c] of triangulate(shape)) {
    const [pa, pb, pc] = [shape[a]!, shape[b]!, shape[c]!];
    tri(out, [pa[0], pa[1], z], [pb[0], pb[1], z], [pc[0], pc[1], z]);
    tri(out, [pa[0], pa[1], -z], [pc[0], pc[1], -z], [pb[0], pb[1], -z]);
  }
  for (let i = 0; i < shape.length; i++) {
    const [ax, ay] = shape[i]!;
    const [bx, by] = shape[(i + 1) % shape.length]!;
    const start = out.length;
    quad(out, [ax, ay, -z], [bx, by, -z], [bx, by, z], [ax, ay, z]);
    for (let at = start; at < out.length; at += 9) faceAway(out, at, [0, 0, 0], [by - ay, -(bx - ax), 0]);
  }
  return out;
}

/**
 * The solid whose corners are the outermost of `corners`: each face is a plane that every corner is on or behind, cut
 * into triangles round its own corners, so four corners on one face make one face of two triangles.
 */
function hull(corners: readonly Vec3[]): number[] {
  const points: Vec3[] = [];
  const seen = new Set<string>();
  for (const point of corners) {
    const key = point.map(value => Math.round(value * 1e6)).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    points.push(point);
  }
  let size = 0;
  for (const a of points)
    for (const b of points) size = Math.max(size, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
  const near = Math.max(1e-9, size * 1e-6);
  const planes: { readonly n: Vec3; readonly d: number }[] = [];
  const out: number[] = [];
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++)
      for (let k = j + 1; k < points.length; k++) {
        const [a, b, c] = [points[i]!, points[j]!, points[k]!];
        const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let nx = u[1] * v[2] - u[2] * v[1];
        let ny = u[2] * v[0] - u[0] * v[2];
        let nz = u[0] * v[1] - u[1] * v[0];
        const length = Math.hypot(nx, ny, nz);
        if (length <= near * size) continue;
        [nx, ny, nz] = [nx / length, ny / length, nz / length];
        let d = nx * a[0] + ny * a[1] + nz * a[2];
        let front = 0;
        let back = 0;
        for (const p of points) {
          const side = nx * p[0] + ny * p[1] + nz * p[2] - d;
          if (side > near) front++;
          else if (side < -near) back++;
          if (front && back) break;
        }
        if (front && back) continue;
        if (!front && !back) fail('the corners of a hull lie on one plane: it has no inside');
        if (front) [nx, ny, nz, d] = [-nx, -ny, -nz, -d];
        if (planes.some(p => Math.abs(p.n[0] - nx) + Math.abs(p.n[1] - ny) + Math.abs(p.n[2] - nz) < 1e-6 && Math.abs(p.d - d) <= near))
          continue;
        planes.push({ n: [nx, ny, nz], d });
        // The face: its corners round in order as seen from outside, in a frame of two sides along the plane.
        const ul = Math.hypot(...u);
        const e1: Vec3 = [u[0] / ul, u[1] / ul, u[2] / ul];
        const e2: Vec3 = [ny * e1[2] - nz * e1[1], nz * e1[0] - nx * e1[2], nx * e1[1] - ny * e1[0]];
        const flat = points
          .filter(p => Math.abs(nx * p[0] + ny * p[1] + nz * p[2] - d) <= near)
          .map(p => ({ p, x: p[0] * e1[0] + p[1] * e1[1] + p[2] * e1[2], y: p[0] * e2[0] + p[1] * e2[1] + p[2] * e2[2] }))
          .sort((m, n) => m.x - n.x || m.y - n.y);
        const turn = (o: { x: number; y: number }, m: { x: number; y: number }, n: { x: number; y: number }): number =>
          (m.x - o.x) * (n.y - o.y) - (m.y - o.y) * (n.x - o.x);
        const lower: typeof flat = [];
        for (const q of flat) {
          while (lower.length >= 2 && turn(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= near * size) lower.pop();
          lower.push(q);
        }
        const upper: typeof flat = [];
        for (const q of [...flat].reverse()) {
          while (upper.length >= 2 && turn(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= near * size) upper.pop();
          upper.push(q);
        }
        const round = [...lower.slice(0, -1), ...upper.slice(0, -1)];
        for (let at = 1; at + 1 < round.length; at++) tri(out, round[0]!.p, round[at]!.p, round[at + 1]!.p);
      }
  if (planes.length < 4) fail('a hull needs four corners that are not on one plane');
  return out;
}

/** Moves the points so that the middle of their box is at 0, 0, 0. */
function centred(points: number[]): number[] {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    const k = i % 3;
    min[k] = Math.min(min[k]!, points[i]!);
    max[k] = Math.max(max[k]!, points[i]!);
  }
  for (let i = 0; i < points.length; i++) points[i] = points[i]! - (min[i % 3]! + max[i % 3]!) / 2;
  return points;
}

/** A matrix of 3 × 3 in rows: turned about x, then y, then z, by angles in degrees. */
function turning(x: number, y: number, z: number): number[] {
  const [a, b, c] = [x, y, z].map(value => (value * Math.PI) / 180) as [number, number, number];
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  // Rz · Ry · Rx
  return [
    cc * cb,
    cc * sb * sa - sc * ca,
    cc * sb * ca + sc * sa,
    sc * cb,
    sc * sb * sa + cc * ca,
    sc * sb * ca - cc * sa,
    -sb,
    cb * sa,
    cb * ca
  ];
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const across = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** A vector turned by a matrix of 3 × 3 in rows. */
const times = (m: readonly number[], v: Vec3): Vec3 => [
  m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2],
  m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2],
  m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2]
];

/** Turned about a unit axis by an angle in radians, anticlockwise as seen from the axis's tip. */
function about([x, y, z]: Vec3, angle: number): number[] {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

/** The shortest turn from one unit direction to another. */
function between(a: Vec3, b: Vec3): number[] {
  const axis = across(a, b);
  const sin = Math.hypot(...axis);
  // Opposite directions: half a turn about any axis across them.
  if (sin < 1e-9) return about(unit(Math.abs(a[1]) < 0.9 ? [-a[2], 0, a[0]] : [1, 0, 0]), dot(a, b) > 0 ? 0 : Math.PI);
  return about(unit(axis), Math.atan2(sin, dot(a, b)));
}

function directionOf(value: unknown, method: string): Vec3 {
  if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(SIDES, value)) return SIDES[value as keyof typeof SIDES];
  if (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) && Math.hypot(...value) > 0) return unit(value as unknown as Vec3);
  return fail(`${method} has no side ${JSON.stringify(value)}: 'top', 'front', 'left' and so on, or a direction [x, y, z]`);
}

/** How far parts reach along a direction, from the lowest corner to the highest. */
function reach(parts: readonly PartData[], [x, y, z]: Vec3): [number, number] {
  let [low, high] = [Infinity, -Infinity];
  for (const { points } of parts)
    for (let i = 0; i < points.length; i += 3) {
      const along = points[i]! * x + points[i + 1]! * y + points[i + 2]! * z;
      low = Math.min(low, along);
      high = Math.max(high, along);
    }
  return [low, high];
}

/** Turns and sizes parts by a matrix of 3 × 3 in rows about `c`, their own normals by its inverse transpose. */
function transformed(parts: readonly PartData[], m: readonly number[], c: Vec3): void {
  const [a, b, d, e, f, g, h, i, j] = m as unknown as [number, number, number, number, number, number, number, number, number];
  // The inverse transpose but for the determinant's size, which the length of a normal does not need.
  const cofactors = [f * j - g * i, g * h - e * j, e * i - f * h, d * i - b * j, a * j - d * h, b * h - a * i, b * g - d * f, d * e - a * g, a * f - b * e];
  const mirrored = a * cofactors[0]! + b * cofactors[1]! + d * cofactors[2]! < 0;
  for (const part of parts) {
    const p = part.points;
    for (let k = 0; k < p.length; k += 3) {
      const x = p[k]! - c[0];
      const y = p[k + 1]! - c[1];
      const z = p[k + 2]! - c[2];
      p[k] = a * x + b * y + d * z + c[0];
      p[k + 1] = e * x + f * y + g * z + c[1];
      p[k + 2] = h * x + i * y + j * z + c[2];
    }
    const n = part.normals;
    if (n)
      for (let k = 0; k < n.length; k += 3) {
        const turned = unit(times(cofactors, [n[k]!, n[k + 1]!, n[k + 2]!]));
        for (let v = 0; v < 3; v++) n[k + v] = mirrored ? -turned[v]! : turned[v]!;
      }
    // A mirroring scale turns the faces inside out: they are turned back.
    if (mirrored) turnOver(part);
  }
}

/** Turns every triangle of a part to face the other way, what its corners carry with them. */
function turnOver(part: PartData): void {
  const { index } = part;
  if (index) {
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
    return;
  }
  for (const [key, size] of CARRIED) {
    const values = part[key];
    if (values)
      for (let i = 0; i < values.length; i += 3 * size)
        for (let k = i + size; k < i + 2 * size; k++) [values[k], values[k + size]] = [values[k + size]!, values[k]!];
  }
}

/** The numbers of an indexed part's corners, triangle by triangle. */
function picked(values: ArrayLike<number>, index: readonly number[], size: number): number[] {
  const out: number[] = [];
  for (const at of index) for (let k = 0; k < size; k++) out.push(values[at * size + k]!);
  return out;
}

/** Gives each triangle of an indexed part corners of its own. */
function unshare(part: PartData): PartData {
  const { index } = part;
  if (index) for (const [key, size] of CARRIED) if (part[key]) part[key] = picked(part[key], index, size);
  delete part.index;
  return part;
}

/** A part's triangles, nine numbers each. */
const cornersOf = (part: PartData): readonly number[] => (part.index ? picked(part.points, part.index, 3) : part.points);

/** Where a ray from the side `d` towards `through` first meets parts, and how the surface faces there. */
function struck(parts: readonly PartData[], through: Vec3, d: Vec3): { readonly point: Vec3; readonly normal: Vec3 } | undefined {
  const [low, high] = reach(parts, d);
  const near = Math.max(1e-9, (high - low) * 1e-6);
  let best = -Infinity;
  let normal: Vec3 = [0, 0, 0];
  for (const part of parts) {
    const p = cornersOf(part);
    for (let i = 0; i < p.length; i += 9) {
      const a: Vec3 = [p[i]!, p[i + 1]!, p[i + 2]!];
      const u = minus([p[i + 3]!, p[i + 4]!, p[i + 5]!], a);
      const v = minus([p[i + 6]!, p[i + 7]!, p[i + 8]!], a);
      const n = across(u, v);
      const face = dot(n, d);
      const size = Math.hypot(...n);
      if (Math.abs(face) <= size * 1e-9) continue;
      const s = minus(through, a);
      const q = across(s, d);
      const [s1, s2] = [-dot(v, q) / face, dot(u, q) / face];
      if (s1 < -1e-9 || s2 < -1e-9 || s1 + s2 > 1 + 1e-9) continue;
      const along = -dot(s, n) / face;
      if (along < best - near) continue;
      // Faces that meet under the ray, as at the top of a ball or on a ridge, count together.
      const kept: Vec3 = along > best + near ? [0, 0, 0] : normal;
      const sign = face < 0 ? -1 / size : 1 / size;
      normal = [kept[0] + n[0] * sign, kept[1] + n[1] * sign, kept[2] + n[2] * sign];
      best = Math.max(best, along);
    }
  }
  if (best === -Infinity) return undefined;
  return { point: [through[0] + d[0] * best, through[1] + d[1] * best, through[2] + d[2] * best], normal: unit(normal) };
}

const isMaterial = (value: unknown): value is Material3D =>
  typeof (value as Material3D | undefined)?.shading === 'string' && typeof (value as Material3D).clone === 'function';

/** What a part takes from an engine geometry: copies of its corners, its index and what each corner carries. */
function taken(name: string, geometry: Geometry3D): Partial<PartData> & { points: number[] } {
  const given = geometry as unknown as { readonly [key: string]: unknown } | null | undefined;
  if (typeof given?.getAttribute !== 'function')
    fail(
      `mesh '${name}' needs a Geometry3D: ${
        given?.geometry
          ? 'give it the .geometry of that'
          : typeof given?.distance === 'function'
            ? 'make one of the shape with createSdfGeometry3D(shape)'
            : given?.positions
              ? 'make one of the arrays with createGeometry3D({ positions, indices })'
              : 'createGeometry3D, createSdfGeometry3D and the engine\'s other builders make one'
      }`
    );
  if (geometry.topology !== 'triangles')
    fail(`mesh '${name}' is made of ${geometry.topology}, and a part needs triangles: createTubeGeometry3D or m.tube gives a line its thickness`);
  if (geometry.getAttribute('joints') || geometry.getAttribute('weights'))
    fail(`mesh '${name}' is skinned, and a part does not bend: add the rig as an object of its own, or remove its joints and weights attributes to take it as it stands`);
  const count = geometry.getAttribute('position')?.count ?? 0;
  const index = geometry.index?.data;
  const corners = index ? index.length : count;
  const whole = corners - (corners % 3);
  if (!count || !whole) fail(`mesh '${name}' has no ${count ? 'triangles' : 'positions'}`);
  // Corners no triangle uses would count in the part's box, and place it wrongly: they stay behind.
  const used = new Uint8Array(count);
  for (let i = 0; i < whole; i++) {
    const at = index ? index[i]! : i;
    if (at >= count) fail(`mesh '${name}' has an index past its last corner`);
    used[at] = 1;
  }
  const order: number[] = [];
  const place = new Uint32Array(count);
  for (let i = 0; i < count; i++) if (used[i]) place[i] = order.push(i) - 1;
  const read = (key: string, size: number): number[] | undefined => {
    const attribute = geometry.getAttribute(key);
    if (!attribute) return undefined;
    const { data, itemSize, normalized } = attribute;
    if (itemSize < size || attribute.count < count) fail(`mesh '${name}' has ${attribute.count} ${key} of ${itemSize} numbers for its ${count} corners`);
    const signed = data instanceof Int8Array || data instanceof Int16Array || data instanceof Int32Array;
    const most = normalized && !(data instanceof Float32Array) ? 2 ** (data.BYTES_PER_ELEMENT * 8 - (signed ? 1 : 0)) - 1 : 1;
    return order.flatMap(at =>
      Array.from({ length: size }, (_, k) => {
        const value = data[at * itemSize + k]! / most;
        if (!Number.isFinite(value)) fail(`mesh '${name}' has a ${key} that is not a number`);
        return value;
      })
    );
  };
  const notes: string[] = [];
  if (geometry.morphTargets.length) notes.push('mesh left its morph targets behind: a part stands still');
  const color = geometry.getAttribute('color');
  if (color && color.itemSize > 3 && read('color', 4)!.some((value, i) => i % 4 === 3 && value < 0.999))
    notes.push('mesh left the alpha of its vertex colours behind');
  const made: Partial<PartData> & { points: number[] } = { points: read('position', 3)! };
  if (index) made.index = Array.from(index.subarray(0, whole), at => place[at]!);
  const [normals, tints, uvs, uvs1] = [read('normal', 3), read('color', 3), read('uv', 2), read('uv1', 2)];
  if (normals) made.normals = normals;
  if (tints) made.tints = tints;
  if (uvs) made.uvs = uvs;
  if (uvs1) made.uvs1 = uvs1;
  if (geometry.getAttribute('tangent')) made.tangents = true;
  if (notes.length) made.notes = notes;
  if (!normals) unshare(made as PartData);
  return made;
}

/**
 * Cuts a part's triangles across the middle of every edge longer than `length`, until none is. An edge is cut the same
 * way from both sides, so no crack opens; what the corners carry is blended along it.
 */
function divide(part: PartData, length: number): void {
  // The highlights stay as they are: the normals are made before the cut.
  if (part.smoothing && !part.normals) part.normals = Array.from(arrays([part]).normals);
  const sides = part.index ? undefined : part.sideLength;
  unshare(part);
  const keys = CARRIED.filter(([key]) => part[key]);
  type Corner = readonly number[];
  type Triangle = readonly [Corner, Corner, Corner];
  const corner = (at: number): Corner => keys.flatMap(([key, size]) => part[key]!.slice(at * size, (at + 1) * size));
  const read = (from: number, to: number): Triangle[] => {
    const out: Triangle[] = [];
    for (let i = from / 3; i < to / 3; i += 3) out.push([corner(i), corner(i + 1), corner(i + 2)]);
    return out;
  };
  const middle = (a: Corner, b: Corner): Corner => a.map((value, k) => (value + b[k]!) / 2);
  const long = (a: Corner, b: Corner): boolean => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) > length;
  let groups = [read(0, sides ?? part.points.length), read(sides ?? part.points.length, part.points.length)];
  for (;;) {
    let total = 0;
    let cuts = 0;
    for (const group of groups)
      for (const [a, b, c] of group) {
        const n = Number(long(a, b)) + Number(long(b, c)) + Number(long(c, a));
        total += 1 + n;
        cuts += n;
      }
    if (!cuts) break;
    if (total > MOST_TRIANGLES) {
      (part.notes ??= []).push(`split to ${length} stopped before ${MOST_TRIANGLES} triangles`);
      break;
    }
    groups = groups.map(group =>
      group.flatMap(([a, b, c]): Triangle[] => {
        const [ab, bc, ca] = [long(a, b) && middle(a, b), long(b, c) && middle(b, c), long(c, a) && middle(c, a)];
        if (ab && bc && ca) return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
        if (ab && bc) return [[b, bc, ab], [a, ab, bc], [a, bc, c]];
        if (bc && ca) return [[c, ca, bc], [b, bc, ca], [b, ca, a]];
        if (ca && ab) return [[a, ab, ca], [c, ca, ab], [c, ab, b]];
        if (ab) return [[a, ab, c], [ab, b, c]];
        if (bc) return [[b, bc, a], [bc, c, a]];
        if (ca) return [[c, ca, b], [ca, a, b]];
        return [[a, b, c]];
      })
    );
  }
  const all = groups.flat(2);
  let at = 0;
  for (const [key, size] of keys) {
    part[key] = all.flatMap(values => values.slice(at, at + size));
    at += size;
  }
  const n = part.normals;
  if (n)
    for (let i = 0; i < n.length; i += 3) [n[i], n[i + 1], n[i + 2]] = unit([n[i]!, n[i + 1]!, n[i + 2]!]);
  if (sides !== undefined) part.sideLength = groups[0]!.length * 9;
}

/** A round outline, for a bar or a tube. */
const round = (radius: number, sides: number): Outline =>
  Array.from({ length: sides }, (_, i) => {
    const angle = ((i + 0.5) * Math.PI * 2) / sides;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  });

type Flat = readonly [number, number];
/** Twice the area of the triangle a, b, c, above 0 when it runs anticlockwise. */
const bend = (a: Flat, b: Flat, c: Flat): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const same = (a: Flat, b: Flat): boolean => a[0] === b[0] && a[1] === b[1];
/** How near two points of a drawing are one: a circle worked out from its angles ends beside its start by a rounding. */
const hairOf = (points: readonly (readonly number[])[]): number =>
  1e-6 * Math.max(...points[0]!.map((_, k) => Math.max(...points.map(point => point[k]!)) - Math.min(...points.map(point => point[k]!))));
const areaOf = (outline: Outline): number =>
  outline.reduce((sum, [x, y], i) => sum + x * outline[(i + 1) % outline.length]![1] - outline[(i + 1) % outline.length]![0] * y, 0) / 2;

/** An outline without repeated corners, anticlockwise, or clockwise for a hole. */
function cleaned(outline: Outline, what: string, hole = false): Flat[] {
  if (!Array.isArray(outline)) fail(`${what} needs a list of [x, y] corners`);
  for (const corner of outline) {
    if (!Array.isArray(corner) || corner.length < 2) fail(`${what} needs a list of [x, y] corners`);
    finite(corner[0], corner[1]);
  }
  const hair = outline.length ? hairOf(outline) : 0;
  const kept = (outline as Flat[]).filter((corner, i) => {
    const next = outline[(i + 1) % outline.length]!;
    return Math.hypot(corner[0] - next[0], corner[1] - next[1]) > hair;
  });
  if (kept.length < 3 || kept.length > 512) fail(`${what} needs 3 to 512 corners that differ`);
  if (crossing([kept])) fail(`${what} crosses itself`);
  const area = areaOf(kept);
  if (!area) fail(`${what} has no area`);
  return area < 0 === hole ? kept : [...kept].reverse();
}

/** Whether edges a–b and c–d cross, or with `touch` meet at all. */
function meets(a: Flat, b: Flat, c: Flat, d: Flat, touch: boolean): boolean {
  if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0])) return false;
  if (Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) return false;
  const [p, q, r, s] = [bend(a, b, c), bend(a, b, d), bend(c, d, a), bend(c, d, b)];
  return touch ? p * q <= 0 && r * s <= 0 : p * q < 0 && r * s < 0;
}

/** Whether any two edges of outlines cross. */
function crossing(outlines: readonly Outline[]): boolean {
  // In order from the left: an edge that starts past another's right end needs no look.
  const edges = outlines.flatMap(outline =>
    outline.map((a, i) => {
      const b = outline[(i + 1) % outline.length]!;
      return { a, b, from: Math.min(a[0], b[0]), to: Math.max(a[0], b[0]) };
    })
  );
  edges.sort((p, q) => p.from - q.from);
  return edges.some(({ a, b, to }, i) => {
    for (let j = i + 1; j < edges.length && edges[j]!.from <= to; j++) if (meets(a, b, edges[j]!.a, edges[j]!.b, false)) return true;
    return false;
  });
}

/** Whether a point is within an outline. */
const within = (p: Flat, outline: Outline): boolean =>
  outline.reduce((inside, a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    return a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0] ? !inside : inside;
  }, false);

/**
 * The triangles of an anticlockwise outline with clockwise holes, as corners counted through all of them: each hole is
 * joined to the outline by a cut to the nearest corner in sight, and ears are cut off what is then one outline. Every
 * triangle turns the outline's way, so together they cover it once. Undefined when no ear is left to cut.
 */
function filled(outlines: readonly Outline[]): [number, number, number][] | undefined {
  const all = outlines.flat();
  let from = 0;
  const loops = outlines.map(outline => outline.map(() => from++));
  const loop = loops[0]!;
  const at = (i: number): Flat => all[i]!;
  // From the right: nothing still waiting stands between the rightmost corner of the rightmost hole and the outline.
  const rightward = (a: number, b: number): number => at(b)[0] - at(a)[0];
  const waiting = loops.slice(1).map(hole => {
    const first = hole.indexOf([...hole].sort(rightward)[0]!);
    return [...hole.slice(first), ...hole.slice(0, first)];
  });
  waiting.sort((a, b) => rightward(a[0]!, b[0]!));
  while (waiting.length) {
    const hole = waiting.shift()!;
    const sees = (v: number, l: number): boolean => {
      const [p, q] = [at(v), at(loop[l]!)];
      const [before, after] = [at(loop[(l + loop.length - 1) % loop.length]!), at(loop[(l + 1) % loop.length]!)];
      const [left, right] = [bend(before, q, p) > 0, bend(q, after, p) > 0];
      if (bend(before, q, after) > 0 ? !(left && right) : !(left || right)) return false;
      return ![loop, hole, ...waiting].some(ring =>
        ring.some((w, i) => {
          const [a, b] = [at(w), at(ring[(i + 1) % ring.length]!)];
          return !same(a, p) && !same(b, p) && !same(a, q) && !same(b, q) && meets(p, q, a, b, true);
        })
      );
    };
    let cut: { readonly k: number; readonly l: number } | undefined;
    for (let k = 0; k < hole.length && !cut; k++) {
      const [x, y] = at(hole[k]!);
      const far = loop.map(w => Math.hypot(at(w)[0] - x, at(w)[1] - y));
      const l = loop.map((_, i) => i).sort((a, b) => far[a]! - far[b]!).find(i => sees(hole[k]!, i));
      if (l !== undefined) cut = { k, l };
    }
    if (!cut) return undefined;
    loop.splice(cut.l + 1, 0, ...hole.slice(cut.k), ...hole.slice(0, cut.k + 1), loop[cut.l]!);
  }
  const out: [number, number, number][] = [];
  const least = Math.abs(areaOf(outlines[0]!)) * 1e-12;
  const near = (k: number): [number, number, number] => [loop[(k + loop.length - 1) % loop.length]!, loop[k]!, loop[(k + 1) % loop.length]!];
  const turn = (k: number): number => bend(...(near(k).map(at) as [Flat, Flat, Flat]));
  // Only a corner that bends in can lie in an ear.
  const inward = loop.map((_, k) => turn(k) <= least);
  for (let k = 0, missed = 0; loop.length > 2; ) {
    k %= loop.length;
    const ear = near(k);
    const [a, b, c] = ear.map(at) as [Flat, Flat, Flat];
    const free = !inward[k] && !loop.some((i, n) => {
      if (!inward[n]) return false;
      const p = at(i);
      return bend(a, b, p) >= 0 && bend(b, c, p) >= 0 && bend(c, a, p) >= 0 && !same(p, a) && !same(p, b) && !same(p, c);
    });
    if (!free && missed++ < loop.length) {
      k++;
      continue;
    }
    // With no ear left, a corner on a straight edge, or at the end of a cut, adds nothing: it goes.
    const gone = free ? k : loop.findIndex((_, i) => Math.abs(turn(i)) <= least);
    if (gone < 0) return undefined;
    if (free) out.push(ear);
    loop.splice(gone, 1);
    inward.splice(gone, 1);
    for (const i of [gone - 1, gone]) {
      const n = (i + loop.length) % loop.length;
      inward[n] = turn(n) <= least;
    }
    // On to the corner after the next: ears cut one beside the other make a fan of slivers.
    k = gone + 1;
    missed = 0;
  }
  return out;
}

/** An outline moved to its left by `by`, edge by edge, which is into the material on every edge of a plate. */
function inset(outline: Outline, by: number): Flat[] {
  const n = outline.length;
  const normal = (i: number): Flat => {
    const [[ax, ay], [bx, by]] = [outline[(i + n) % n]!, outline[(i + 1) % n]!];
    const l = Math.hypot(bx - ax, by - ay);
    return [(ay - by) / l, (bx - ax) / l];
  };
  return outline.map(([x, y], i) => {
    const [a, b] = [normal(i - 1), normal(i)];
    const k = by / Math.max(1e-6, 1 + a[0] * b[0] + a[1] * b[1]);
    return [x + (a[0] + b[0]) * k, y + (a[1] + b[1]) * k];
  });
}

/** An outline made `depth` thick, with holes cut through it and its rims cut back, as far as the shape has room. */
function plate(outline: Outline, holes: readonly Outline[], depth: number, bevel: number, steps: number): { points: number[]; bevel: number } {
  finite(bevel);
  if (bevel < 0) fail('extrude needs a bevel of 0 or more');
  if (!Array.isArray(holes)) fail('extrude needs a list of holes, each a list of [x, y] corners');
  const rim = cleaned(outline, 'an extruded outline');
  const rings = [rim, ...holes.map((hole, i) => cleaned(hole, `hole ${i + 1} of an extrusion`, true))];
  if (crossing(rings)) fail('the holes of an extrusion cross each other or its outline');
  holes.forEach((_, i) => {
    if (!rings[i + 1]!.every(corner => within(corner, rim))) fail(`hole ${i + 1} of an extrusion reaches out of its outline`);
    if (rings.some((other, j) => j > 0 && j !== i + 1 && within(rings[i + 1]![0]!, other))) fail(`hole ${i + 1} of an extrusion lies in another hole`);
  });
  // The bevel shrinks until every edge of the cut-back faces still runs its way and none crosses another.
  const face = (by: number): { rings: Flat[][]; triangles: [number, number, number][] } | undefined => {
    const cut = by ? rings.map(ring => inset(ring, by)) : rings;
    const kept = cut.every((ring, r) =>
      ring.every((a, i) => {
        const [b, c, d] = [ring[(i + 1) % ring.length]!, rings[r]![i]!, rings[r]![(i + 1) % ring.length]!];
        return (b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1]) > 0;
      })
    );
    if (!kept || crossing(cut)) return undefined;
    const triangles = filled(cut);
    return triangles && { rings: cut, triangles };
  };
  let made = Math.min(bevel, depth * 0.49);
  let front = face(made);
  for (let tries = 0; !front && tries < 24; tries++) front = face((made *= 0.8));
  if (!front) front = face((made = 0));
  if (!front) return fail('the outline of an extrusion could not be cut into triangles: its edges touch each other');
  // From the back to the front: how far in and how far along each ring of corners lies.
  const levels: [number, number][] = [];
  for (let k = made ? steps : 0; k >= 0; k--) levels.push([made * (1 - Math.cos((k / steps) * (Math.PI / 2))), -depth / 2 + made * (1 - Math.sin((k / steps) * (Math.PI / 2)))]);
  for (const [by, z] of [...levels].reverse()) levels.push([by, -z]);
  const points: number[] = [];
  const corners = front.rings.flat();
  for (const [a, b, c] of front.triangles) {
    const [p, q, r] = [corners[a]!, corners[b]!, corners[c]!];
    tri(points, [p[0], p[1], depth / 2], [q[0], q[1], depth / 2], [r[0], r[1], depth / 2]);
    tri(points, [p[0], p[1], -depth / 2], [r[0], r[1], -depth / 2], [q[0], q[1], -depth / 2]);
  }
  rings.forEach((ring, r) => {
    const layers = levels.map(([by, z], k) => ({ z, ring: !made || k === 0 || k === levels.length - 1 ? front.rings[r]! : by ? inset(ring, by) : ring }));
    for (let k = 0; k + 1 < layers.length; k++) {
      const [low, high] = [layers[k]!, layers[k + 1]!];
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        const at = (layer: typeof low, n: number): Vec3 => [layer.ring[n]![0], layer.ring[n]![1], layer.z];
        quad(points, at(low, i), at(low, j), at(high, j), at(high, i));
      }
    }
  });
  return { points, bevel: made };
}

/** A value along a sweep at a point of its path, `u` counted in points and `share` in length. */
function along(value: number | readonly number[] | ((share: number) => number), first: number, u: number, share: number): number {
  if (typeof value === 'function') return value(share);
  if (typeof value === 'number') return first + (value - first) * share;
  const i = Math.min(Math.floor(u), value.length - 2);
  const t = u - i;
  const slope = (k: number): number => (k < 0 || k + 1 >= value.length ? NaN : value[k + 1]! - value[k]!);
  const s = slope(i);
  // As a loft's outline: at a turn the tangent stops before it overshoots.
  const join = (v: number): number => (Number.isNaN(v) ? s : v * s <= 0 ? 0 : (2 * v * s) / (v + s));
  return value[i]! + t * t * (3 - 2 * t) * s + t * (1 - t) * ((1 - t) * join(slope(i - 1)) - t * join(slope(i + 1)));
}

/**
 * A closed outline carried along a path. The path is a centripetal Catmull-Rom curve, which passes its points without
 * loops; each ring of corners lies across it halfway between the runs on both sides, drawn out by as much as a mitre
 * needs. The outline's frame is carried from ring to ring by two reflections (Wang et al., 2008), which turn it no more
 * than the path does, so it never flips. On a closed path what turn is left over is spread along it.
 */
function swept(outline: Outline, path: readonly Vec3[], options: SweepOptions): { points: number[]; sideLength: number; folded?: number } {
  let shape = cleaned(outline, 'the outline of a sweep');
  const { closed = false, caps = true, up } = options;
  if (!Array.isArray(path)) fail('sweep needs a list of points [x, y, z] for its path');
  const through = (path as readonly Vec3[]).map((point): Vec3 => {
    if (!Array.isArray(point) || point.length !== 3) fail('sweep needs a list of points [x, y, z] for its path');
    finite(...(point as Vec3));
    return point as unknown as Vec3;
  });
  const hair = through.length ? hairOf(through) : 0;
  if (closed && through.length > 1 && Math.hypot(...minus(through[0]!, through[through.length - 1]!)) <= hair) through.pop();
  const n = through.length;
  if (n < (closed ? 3 : 2)) fail(`sweep needs ${closed ? 'three points or more for a closed path' : 'two points or more'}`);
  const { twist = 0, scale = 1 } = options;
  if (twist) {
    // A wide side that twists is a saddle, which two triangles a ring would show as teeth: it is cut across.
    const wide = 0.18 * Math.max(...[0, 1].map(k => Math.max(...shape.map(corner => corner[k]!)) - Math.min(...shape.map(corner => corner[k]!))));
    shape = shape.flatMap(([x, y], i) => {
      const [nx, ny] = shape[(i + 1) % shape.length]!;
      const cuts = Math.ceil(Math.hypot(nx - x, ny - y) / wide);
      return Array.from({ length: cuts }, (_, k): Flat => [x + ((nx - x) * k) / cuts, y + ((ny - y) * k) / cuts]);
    });
  }
  const lists = [twist, scale].filter(Array.isArray);
  if (lists.some(list => list.length !== n)) fail(`sweep needs a twist and a scale for each of its ${n} points, when they are lists`);
  const runs = closed ? n : n - 1;
  const straight = n === 2 && !twist && typeof scale !== 'function';
  const strong = typeof twist === 'number' ? Math.ceil(Math.abs(twist) / 15 / runs) : 0;
  const steps = options.steps ?? (straight ? 1 : Math.max(4, strong));
  if (!Number.isInteger(steps) || steps < 1 || steps > 256) fail('sweep needs 1 to 256 whole steps between two points');
  const count = runs * steps + (closed ? 0 : 1);
  const total = 2 * shape.length * runs * steps;
  if (total > MOST_TRIANGLES) fail(`sweep needs ${total} triangles, over ${MOST_TRIANGLES}: give it fewer steps, points or corners`);

  // The curve: each point of the path, and what lies between two of them.
  const point = (i: number): Vec3 => {
    if (closed) return through[(i + n) % n]!;
    const [end, next] = i < 0 ? [through[0]!, through[1]!] : [through[n - 1]!, through[n - 2]!];
    return i < 0 || i >= n ? [2 * end[0] - next[0], 2 * end[1] - next[1], 2 * end[2] - next[2]] : through[i]!;
  };
  const centres: Vec3[] = [];
  for (let i = 0; i < runs; i++) {
    const [a, b, c, d] = [point(i - 1), point(i), point(i + 1), point(i + 2)];
    const [ab, bc, cd] = [Math.sqrt(Math.hypot(...minus(b, a))), Math.sqrt(Math.hypot(...minus(c, b))), Math.sqrt(Math.hypot(...minus(d, c)))];
    if (bc * bc <= hair) fail(`points ${i + 1} and ${((i + 1) % n) + 1} of a sweep's path are the same`);
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      centres.push(
        [0, 1, 2].map(v => {
          if (!k) return b[v]!;
          const chord = c[v]! - b[v]!;
          const start = ab ? bc * ((b[v]! - a[v]!) / ab - (c[v]! - a[v]!) / (ab + bc)) + chord : chord;
          const end = cd ? bc * ((d[v]! - c[v]!) / cd - (d[v]! - b[v]!) / (bc + cd)) + chord : chord;
          const mixed = b[v]! + t * t * (3 - 2 * t) * chord + t * (1 - t) * ((1 - t) * start - t * end);
          return steps === 1 ? b[v]! : mixed;
        }) as unknown as Vec3
      );
    }
  }
  if (!closed) centres.push(through[n - 1]!);
  const shares = [0];
  const heading: Vec3[] = [];
  for (let i = 0; i < (closed ? count : count - 1); i++) {
    const run = minus(centres[(i + 1) % count]!, centres[i]!);
    const length = Math.hypot(...run);
    if (!length) fail("a sweep's path stands still: two of its points are the same");
    shares.push(shares[i]! + length);
    heading.push(unit(run));
  }
  const whole = shares[shares.length - 1]!;

  // The rings: which way the path runs through each, and the frame the outline is drawn in.
  const before = (i: number): Vec3 => heading[closed ? (i + count - 1) % count : Math.max(0, i - 1)]!;
  const after = (i: number): Vec3 => heading[closed ? i % count : Math.min(count - 2, i)]!;
  const ways = centres.map((_, i) => {
    const [a, b] = [before(i), after(i)];
    const sum: Vec3 = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    if (Math.hypot(...sum) < 0.15) fail(`a sweep's path turns back on itself at point ${Math.round(i / steps) + 1}`);
    return unit(sum);
  });
  const first = ways[0]!;
  const upward: Vec3 = up ?? (Math.abs(first[1]) > 0.99 ? [0, 0, first[1] > 0 ? -1 : 1] : [0, 1, 0]);
  finite(...upward);
  const right = across(upward, first);
  if (Math.hypot(...right) < 1e-3 * Math.hypot(...upward) || !Math.hypot(...upward)) fail("a sweep's up points along its path: give it another");
  const rights: Vec3[] = [unit(right)];
  for (let i = 1; i < count + (closed ? 1 : 0); i++) {
    const [r, from, to] = [rights[i - 1]!, ways[i - 1]!, ways[i % count]!];
    const mirror = (v: Vec3, wall: Vec3): Vec3 => {
      const k = (2 * dot(v, wall)) / dot(wall, wall);
      return [v[0] - wall[0] * k, v[1] - wall[1] * k, v[2] - wall[2] * k];
    };
    const step = minus(centres[i % count]!, centres[i - 1]!);
    const [r1, t1] = [mirror(r, step), mirror(from, step)];
    const last = minus(to, t1);
    const carried = Math.hypot(...last) > 1e-9 ? mirror(r1, last) : r1;
    // Kept square to the path against the rounding of many rings.
    const off = dot(carried, to);
    rights.push(unit([carried[0] - to[0] * off, carried[1] - to[1] * off, carried[2] - to[2] * off]));
  }
  const tall0 = across(first, rights[0]!);
  const left = closed ? Math.atan2(dot(rights[count]!, tall0), dot(rights[count]!, rights[0]!)) : 0;

  // The outline as it is drawn at a share of the way, turned and sized.
  const sizes = Array.isArray(scale) ? [0, 1].map(k => (scale as readonly (number | Flat)[]).map(v => (typeof v === 'number' ? v : v[k as 0 | 1]))) : undefined;
  const loop = <T,>(list: readonly T[]): readonly T[] => (closed ? [...list, list[0]!] : list);
  const drawn = (i: number): { corners: Flat[]; tip: boolean } => {
    const [u, share] = [i / steps, shares[i]! / whole];
    const angle = (along(Array.isArray(twist) ? loop(twist) : (twist as number), 0, u, share) * Math.PI) / 180 - left * share;
    const given = typeof scale === 'function' ? scale(share) : undefined;
    const [sx, sy] = [0, 1].map(k => {
      if (sizes) return along(loop(sizes[k]!), 1, u, share);
      if (typeof scale === 'number') return along(scale, 1, u, share);
      return typeof given === 'number' ? given : given?.[k as 0 | 1] ?? NaN;
    }) as [number, number];
    finite(angle, sx, sy);
    const tip = Math.abs(sx) < 1e-6 && Math.abs(sy) < 1e-6;
    if (tip ? closed || (i > 0 && i < count - 1) : sx <= 0 || sy <= 0) fail('sweep needs a scale above 0, or 0 at an end of an open path for a tip');
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    return { corners: shape.map(([x, y]) => [x * sx * c - y * sy * s, x * sx * s + y * sy * c]), tip };
  };
  const sections = Array.from({ length: count + (closed ? 1 : 0) }, (_, i) => drawn(i));
  // A closed sweep ends on its first ring, corner on corner, perhaps some corners on.
  let shift = 0;
  if (closed) {
    const [start, end] = [sections[0]!.corners, sections[count]!.corners];
    // The frame at the end is ahead of the first by what is left over, which the twist took back.
    const [c, s] = [Math.cos(left), Math.sin(left)];
    const met = end.map(([x, y]): Flat => [x * c - y * s, x * s + y * c]);
    const near = Math.max(...shape.map(([x, y]) => Math.hypot(x, y))) * 1e-3;
    shift = start.findIndex((_, k) => met.every(([x, y], j) => Math.hypot(x - start[(j + k) % start.length]![0], y - start[(j + k) % start.length]![1]) < near));
    if (shift < 0) fail('a closed sweep must end as it starts: its scale is the same at both, and its twist turns the outline onto itself, as 90 does a square');
  }
  const rings = centres.map((centre, i): Vec3[] => {
    const [x, t] = [rights[i]!, ways[i]!];
    const y = across(t, x);
    const [a, b] = [before(i), after(i)];
    const out = minus(b, a);
    const size = Math.hypot(...out);
    const half = Math.sqrt(Math.max(0, 1 - (size * size) / 4));
    const wider = size > 1e-6 ? Math.min(3, 1 / half) - 1 : 0;
    const side = unit(out);
    return sections[i]!.corners.map(([u, v]) => {
      const p: Vec3 = [x[0] * u + y[0] * v, x[1] * u + y[1] * v, x[2] * u + y[2] * v];
      const more = wider * dot(p, side);
      return [centre[0] + p[0] + side[0] * more, centre[1] + p[1] + side[1] * more, centre[2] + p[2] + side[2] * more];
    });
  });
  const m = shape.length;
  const points: number[] = [];
  let folded: number | undefined;
  for (let i = 0; i < runs * steps; i++) {
    const [low, high] = [rings[i]!, rings[(i + 1) % count]!];
    const [startTip, endTip] = [sections[i]!.tip, sections[(i + 1) % count]!.tip];
    const turned = i + 1 === count ? shift : 0;
    const way = heading[i]!;
    for (let j = 0; j < m; j++) {
      const k = (j + 1) % m;
      const [a, b, c, d] = [low[j]!, low[k]!, high[(k + turned) % m]!, high[(j + turned) % m]!];
      if (startTip) tri(points, a, c, d);
      else if (endTip) tri(points, a, b, c);
      // The shorter way across keeps a twisted side from folding in.
      else if (Math.hypot(...minus(b, d)) < 0.999 * Math.hypot(...minus(a, c))) {
        tri(points, a, b, d);
        tri(points, b, c, d);
      } else quad(points, a, b, c, d);
      if (folded === undefined && dot(minus(d, a), way) < -1e-9 * whole) folded = Math.round(i / steps) + 1;
    }
  }
  const sideLength = points.length;
  if (caps && !closed) {
    const lid = filled([shape]);
    if (!lid) fail('the outline of a sweep could not be cut into triangles: its edges touch each other');
    const [low, high] = [rings[0]!, rings[count - 1]!];
    for (const [a, b, c] of lid) {
      if (!sections[0]!.tip) tri(points, low[a]!, low[c]!, low[b]!);
      if (!sections[count - 1]!.tip) tri(points, high[a]!, high[b]!, high[c]!);
    }
  }
  return { points, sideLength, ...(folded === undefined ? {} : { folded }) };
}

/** A colour as seen on screen, in the linear values the renderer lights. */
function linear(color: number): [number, number, number] {
  const channel = (value: number): number => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const hex = Number.isInteger(color) && color >= 0 && color <= 0xffffff ? color : 0xcccccc;
  return [channel((hex >> 16) & 255), channel((hex >> 8) & 255), channel(hex & 255)];
}

/** The colour on screen of linear values, as 0xRRGGBB. */
function hexOf(rgb: ArrayLike<number>): number {
  const channel = (value: number): number => {
    const c = Math.max(0, Math.min(1, value));
    return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
  };
  return channel(rgb[0]!) * 65536 + channel(rgb[1]!) * 256 + channel(rgb[2]!);
}

/** How a model darkens from its top to its foot: the share it loses there, and where its foot and top are. */
interface Shading {
  readonly shade: number;
  readonly foot: number;
  readonly height: number;
}

const UNSHADED: Shading = { shade: 0, foot: 0, height: 1 };

/**
 * Corners can share a normal only through a smooth two-face edge of this part. A shared point alone, an
 * open or non-manifold edge, a sharp crease and a loft's cap keep separate fans. Weight by corner angle
 * so splitting a quad across a different diagonal does not pull the highlight to one side. A `careful` part's faces
 * weigh by their area too, so a wide face beside a narrow bevel stays flat, and where the faces round a corner lean
 * too far apart to have one normal, as at the tip of a spike, each keeps its own.
 */
function smoothNormals(part: PartData, normals: Float32Array, start: number): void {
  const p = part.points;
  const count = (part.sideLength ?? p.length) / 3;
  const threshold = Math.cos(part.smoothing! * Math.PI / 180) - 1e-6;
  const ids = new Map<string, number>();
  // The seam of an engine's sphere meets to within rounding, not to the last bit.
  const grain = part.careful ? 1e-5 * Math.max(1e-9, ...[SIDES.right, SIDES.top, SIDES.front].map(way => reach([part], way)).map(([low, high]) => high - low)) : 0;
  const near = (value: number): number => (grain ? Math.round(value / grain) : value);
  const vertex = new Uint32Array(count);
  const parent = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const at = i * 3;
    const key = near(p[at]!) + ',' + near(p[at + 1]!) + ',' + near(p[at + 2]!);
    if (!ids.has(key)) ids.set(key, ids.size);
    vertex[i] = ids.get(key)!;
    parent[i] = i;
  }
  const root = (i: number): number => {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const next = (i: number): number => i % 3 === 2 ? i - 2 : i + 1;
  const edges = new Map<number, number>();
  const mate = new Int32Array(count).fill(-1);
  for (let i = 0; i < count; i++) {
    const a = vertex[i]!;
    const b = vertex[next(i)]!;
    if (a === b) continue;
    const edge = Math.min(a, b) * count + Math.max(a, b);
    const first = edges.get(edge);
    if (first === undefined) edges.set(edge, i);
    else mate[first] = mate[first] === -1 ? i : -2;
  }
  for (let i = 0; i < count; i++) {
    const j = mate[i]!;
    if (j < 0 || vertex[i] !== vertex[next(j)]) continue;
    const a = start + i * 3;
    const b = start + j * 3;
    const dot = normals[a]! * normals[b]! + normals[a + 1]! * normals[b + 1]! + normals[a + 2]! * normals[b + 2]!;
    if (dot < threshold) continue;
    parent[root(i)] = root(next(j));
    parent[root(next(i))] = root(j);
  }
  const sums = new Float64Array(count * 3);
  const weights = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const a = i * 3;
    const b = next(i) * 3;
    const c = next(next(i)) * 3;
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    const cross = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const angle = Math.atan2(cross, ux * vx + uy * vy + uz * vz) * (part.careful ? cross : 1);
    const r = root(i) * 3;
    weights[r / 3] = weights[r / 3]! + angle;
    for (let k = 0; k < 3; k++) sums[r + k] = sums[r + k]! + angle * normals[start + a + k]!;
  }
  for (let i = 0; i < count; i++) {
    const r = root(i) * 3;
    const length = Math.hypot(sums[r]!, sums[r + 1]!, sums[r + 2]!);
    if (part.careful && length < 0.78 * weights[r / 3]!) continue;
    if (length > (part.careful ? 0 : 1e-10)) for (let k = 0; k < 3; k++) normals[start + i * 3 + k] = sums[r + k]! / length;
  }
}

interface MeshData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colors: Float32Array;
  readonly uvs?: Float32Array;
  readonly uvs1?: Float32Array;
  readonly indices?: Uint32Array;
}

/** One mesh's arrays from parts: corners, normals and colours, each corner darker the nearer the foot. */
function arrays(parts: readonly PartData[], shading: Shading = UNSHADED, smooth = true): MeshData {
  const total = parts.reduce((sum, part) => sum + part.points.length, 0);
  const positions = new Float32Array(total);
  const normals = new Float32Array(total);
  const colors = new Float32Array(total);
  const lit = (y: number): number => {
    const up = Math.max(0, Math.min(1, (y - shading.foot) / shading.height));
    return 1 - shading.shade * (1 - up) ** 2;
  };
  let at = 0;
  for (const part of parts) {
    const rgb = linear(part.color);
    const p = part.points;
    for (let i = 0; i < p.length; i += 3) {
      const light = lit(p[i + 1]!);
      const dim = part.dim?.[i / 3] ?? 1;
      for (let k = 0; k < 3; k++) {
        positions[at + i + k] = p[i + k]!;
        colors[at + i + k] = rgb[k as 0 | 1 | 2] * light * dim * (part.tints?.[i + k] ?? 1);
      }
    }
    if (part.normals) normals.set(part.normals, at);
    else {
      for (let i = 0; i < p.length; i += 9) {
        const ux = p[i + 3]! - p[i]!;
        const uy = p[i + 4]! - p[i + 1]!;
        const uz = p[i + 5]! - p[i + 2]!;
        const vx = p[i + 6]! - p[i]!;
        const vy = p[i + 7]! - p[i + 1]!;
        const vz = p[i + 8]! - p[i + 2]!;
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        for (let k = 0; k < 9; k += 3) {
          normals[at + i + k] = nx / l;
          normals[at + i + k + 1] = ny / l;
          normals[at + i + k + 2] = nz / l;
        }
      }
      if (smooth && part.smoothing) smoothNormals(part, normals, at);
    }
    at += p.length;
  }
  // Only what some part brought is in the mesh: a kit shape beside it has none of it, and sits at 0, 0 of a texture.
  const placed = (key: 'uvs' | 'uvs1'): Float32Array | undefined => {
    if (!parts.some(part => part[key])) return undefined;
    const out = new Float32Array((total / 3) * 2);
    let start = 0;
    for (const part of parts) {
      if (part[key]) out.set(part[key], (start / 3) * 2);
      start += part.points.length;
    }
    return out;
  };
  const [uvs, uvs1] = [placed('uvs'), placed('uvs1')];
  let indices: Uint32Array | undefined;
  if (parts.some(part => part.index)) {
    indices = new Uint32Array(parts.reduce((sum, part) => sum + cornerCount(part), 0));
    let start = 0;
    let next = 0;
    for (const part of parts) {
      for (let i = 0; i < cornerCount(part); i++) indices[next++] = start + (part.index ? part.index[i]! : i);
      start += part.points.length / 3;
    }
  }
  return { positions, normals, colors, ...(uvs && { uvs }), ...(uvs1 && { uvs1 }), ...(indices && { indices }) };
}

/** How many corners a part's triangles have, three each. */
const cornerCount = (part: PartData): number => part.index?.length ?? part.points.length / 3;

/** A part's colour as one, what its corners average, for Wing to compare with the style picture. */
function averageOf(part: PartData): number {
  const base = part.own && !part.own.vertexColors ? [1, 1, 1] : linear(part.color);
  const tints = part.own && !part.own.vertexColors ? undefined : part.tints;
  return hexOf(base.map((value, k) => {
    let sum = 0;
    if (tints) for (let i = k; i < tints.length; i += 3) sum += tints[i]!;
    return value * (part.own?.color[k] ?? 1) * (tints ? sum / (tints.length / 3) : 1);
  }));
}

function surfaceOf(part: PartData): Required<MaterialFinish> {
  return part.surface ?? MATERIALS[part.material];
}

/** The material of a mesh of parts of one kind: unlit for what glows, else as its material takes the light. */
function materialOf(part: PartData): Material3D {
  if (part.glow) return createUnlitMaterial3D({ vertexColors: true });
  return createStandardMaterial3D({ vertexColors: true, ...surfaceOf(part) });
}

// ---- Creases darkened as a kind is built ----
//
// Each corner looks along rays spread evenly over the half of space its surface faces, no farther than a fifth of the
// model. What they meet near by takes light from it. A grid of the model's triangles keeps the search to the few in a
// ray's way, and the work is counted, never timed, so that a model looks the same on every device. One that would take
// more than the counts below looks less far; past that it keeps its plain shading and says so in the kind's notes.

/** Rays of all corners together, before each corner gets fewer. */
const OCCLUSION_RAYS = 45000;
/** Triangles above which nothing is darkened, and corners that differ in place. */
const OCCLUSION_TRIANGLES = 40000;
const OCCLUSION_CORNERS = 24000;
/** Triangles and grid cells to look at in all. */
const OCCLUSION_WORK = 4000000;

/** Numbers whole keys below 2 ** 53 in the order they first come, for up to `most` of them. */
function numbered(most: number): { readonly of: (key: number) => number; readonly count: () => number } {
  const size = 2 ** Math.ceil(Math.log2(most * 2 + 2));
  const keys = new Float64Array(size).fill(-1);
  const ids = new Int32Array(size);
  let count = 0;
  return {
    of: key => {
      let at = Math.imul((key % 4294967296) ^ Math.imul(key / 4294967296, 0x85ebca6b), 0x9e3779b1) & (size - 1);
      while (keys[at] !== key) {
        if (keys[at] === -1) {
          keys[at] = key;
          ids[at] = count++;
          break;
        }
        at = (at + 1) & (size - 1);
      }
      return ids[at]!;
    },
    count: () => count
  };
}

/** Sets `dim` on every part whose mesh reads vertex colours. Returns why it did not, if so. */
function occlude(groups: readonly { readonly parts: readonly PartData[]; readonly data: MeshData; readonly reads: boolean }[], strength: number): string | undefined {
  // What stands in the light: every triangle that does not glow, as a corner and two edges.
  const casting = groups.filter(group => !group.parts[0]!.glow);
  const count = casting.reduce((sum, { parts }) => sum + parts.reduce((n, part) => n + cornerCount(part) / 3, 0), 0);
  if (!count) return undefined;
  if (count > OCCLUSION_TRIANGLES) return `occlusion was left out: the model has ${count} triangles, over ${OCCLUSION_TRIANGLES}`;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { data } of casting)
    for (let i = 0; i < data.positions.length; i++) {
      min[i % 3] = Math.min(min[i % 3]!, data.positions[i]!);
      max[i % 3] = Math.max(max[i % 3]!, data.positions[i]!);
    }
  const size = Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!);
  if (!(size > 0)) return undefined;
  const skin = size * 1e-4;

  // Corners in one place are one corner, so that a corner's own faces never shade it but where they rise in front of it.
  const all = groups.reduce((sum, { data }) => sum + data.positions.length / 3, 0);
  const places = numbered(all);
  const spot = (p: Float32Array, at: number): number => {
    let key = 0;
    for (let k = 0; k < 3; k++) key = key * 131072 + Math.round(((p[at * 3 + k]! - min[k]!) / size) * 131000);
    return places.of(key);
  };
  const spots = groups.map(({ data }) => Int32Array.from({ length: data.positions.length / 3 }, (_, i) => spot(data.positions, i)));
  const tris = new Float64Array(count * 9);
  const own = new Int32Array(count * 3);
  let next = 0;
  for (const group of casting) {
    const { data } = group;
    const mine = spots[groups.indexOf(group)]!;
    const p = data.positions;
    const corners = data.indices?.length ?? p.length / 3;
    for (let i = 0; i < corners; i += 3, next++) {
      const [a, b, c] = [0, 1, 2].map(k => data.indices?.[i + k] ?? i + k) as [number, number, number];
      for (let k = 0; k < 3; k++) {
        tris[next * 9 + k] = p[a * 3 + k]!;
        tris[next * 9 + 3 + k] = p[b * 3 + k]! - p[a * 3 + k]!;
        tris[next * 9 + 6 + k] = p[c * 3 + k]! - p[a * 3 + k]!;
      }
      own[next * 3] = mine[a]!;
      own[next * 3 + 1] = mine[b]!;
      own[next * 3 + 2] = mine[c]!;
    }
  }

  // The corners to darken: each place and normal once, or in a model of very many facets each place once.
  let known = numbered(all);
  const samples = new Float64Array(all * 7);
  const sample = (byNormal: boolean): (Int32Array | undefined)[] => {
    known = numbered(all);
    samples.fill(0);
    return groups.map(({ data, parts, reads }, g) => {
      if (!reads || parts[0]!.glow) return undefined;
      const ids = new Int32Array(data.positions.length / 3);
      for (let i = 0; i < ids.length; i++) {
        const place = spots[g]![i]!;
        let key = place;
        if (byNormal) for (let k = 0; k < 3; k++) key = key * 256 + Math.round((data.normals[i * 3 + k]! + 1) * 127);
        const id = known.of(key);
        samples[id * 7] = place;
        for (let k = 0; k < 3; k++) {
          samples[id * 7 + 1 + k] = data.positions[i * 3 + k]!;
          samples[id * 7 + 4 + k] = samples[id * 7 + 4 + k]! + data.normals[i * 3 + k]!;
        }
        ids[i] = id;
      }
      return ids;
    });
  };
  let sampled = sample(true);
  if (known.count() > OCCLUSION_CORNERS) sampled = sample(false);
  const seen = known.count();
  if (!seen) return undefined;
  if (seen > OCCLUSION_CORNERS) return `occlusion was left out: the model has ${seen} corners to shade, over ${OCCLUSION_CORNERS}`;

  // The grid: for each cell, the triangles whose boxes reach into it, in one list. Many long triangles aslant would
  // fill it many times over: it grows coarser until they do not.
  const spans = [0, 1, 2].map(k => max[k]! - min[k]! + 4 * skin);
  let edge = Math.max(size / 96, 0.5 * Math.cbrt((spans[0]! * spans[1]! * spans[2]!) / count));
  const cellOf = (value: number, k: number): number => Math.max(0, Math.min(Math.ceil(spans[k]! / edge) - 1, Math.floor((value - min[k]! + 2 * skin) / edge)));
  const boxes = new Int32Array(count * 6);
  for (;;) {
    let filling = 0;
    for (let i = 0; i < count; i++) {
      let room = 1;
      for (let k = 0; k < 3; k++) {
        const [at, u, v] = [i * 9 + k, tris[i * 9 + 3 + k]!, tris[i * 9 + 6 + k]!];
        const low = cellOf(tris[at]! + Math.min(0, u, v) - skin, k);
        const high = cellOf(tris[at]! + Math.max(0, u, v) + skin, k);
        boxes[i * 6 + k * 2] = low;
        boxes[i * 6 + k * 2 + 1] = high;
        room *= high - low + 1;
      }
      filling += room;
    }
    if (filling <= 16 * count + 4096) break;
    edge *= 1.4;
  }
  const cells = spans.map(span => Math.ceil(span / edge)) as [number, number, number];
  const starts = new Int32Array(cells[0] * cells[1] * cells[2] + 1);
  const visit = (put: (cell: number, triangle: number) => void): void => {
    for (let i = 0; i < count; i++)
      for (let x = boxes[i * 6]!; x <= boxes[i * 6 + 1]!; x++)
        for (let y = boxes[i * 6 + 2]!; y <= boxes[i * 6 + 3]!; y++)
          for (let z = boxes[i * 6 + 4]!; z <= boxes[i * 6 + 5]!; z++) put((x * cells[1] + y) * cells[2] + z, i);
  };
  visit(cell => starts[cell + 1]!++);
  for (let i = 1; i < starts.length; i++) starts[i] = starts[i]! + starts[i - 1]!;
  const fill = starts.slice();
  const listed = new Int32Array(starts[starts.length - 1]!);
  visit((cell, triangle) => (listed[fill[cell]!++] = triangle));

  // The rays: points spread evenly over a ball, along a spiral.
  const rays = 2 * Math.max(5, Math.min(20, Math.floor(OCCLUSION_RAYS / seen)));
  const ways = new Float64Array(rays * 3);
  for (let i = 0; i < rays; i++) {
    const y = 1 - (2 * i + 1) / rays;
    const wide = Math.sqrt(1 - y * y);
    ways.set([Math.cos(i * 2.399963229728653) * wide, y, Math.sin(i * 2.399963229728653) * wide], i * 3);
  }
  const tested = new Int32Array(count).fill(-1);
  const [columns, rows, stacks] = cells;
  const [left, low, back] = [min[0]! - 2 * skin, min[1]! - 2 * skin, min[2]! - 2 * skin];
  let far = size * 0.2;
  let work = 0;
  let mark = 0;
  /** Whether a triangle rises over the plane a corner lies in, as a wall does over the floor it stands on. */
  const rises = (triangle: number, id: number, nx: number, ny: number, nz: number): boolean => {
    const o = triangle * 9;
    const s = id * 7;
    const foot = (tris[o]! - samples[s + 1]!) * nx + (tris[o + 1]! - samples[s + 2]!) * ny + (tris[o + 2]! - samples[s + 3]!) * nz;
    const u = tris[o + 3]! * nx + tris[o + 4]! * ny + tris[o + 5]! * nz;
    const v = tris[o + 6]! * nx + tris[o + 7]! * ny + tris[o + 8]! * nz;
    return foot + Math.max(0, u, v) > 4 * skin;
  };
  /** How much of its light a corner loses. The loops run millions of times: they make no arrays. */
  const darkness = (id: number): number => {
    const place = samples[id * 7]!;
    let nx = samples[id * 7 + 4]!;
    let ny = samples[id * 7 + 5]!;
    let nz = samples[id * 7 + 6]!;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    let ox = samples[id * 7 + 1]! + nx * skin;
    let oy = samples[id * 7 + 2]! + ny * skin;
    let oz = samples[id * 7 + 3]! + nz * skin;
    // In the crease itself a corner lies on the wall that rises from it, where a ray meets that wall or not as the
    // rounding falls: it looks from just in front of the wall.
    const here = (cellOf(ox, 0) * rows + cellOf(oy, 1)) * stacks + cellOf(oz, 2);
    for (let at = starts[here]!; at < starts[here + 1]!; at++) {
      const i = listed[at]!;
      work++;
      if (!rises(i, id, nx, ny, nz)) continue;
      const o = i * 9;
      const ux = tris[o + 3]!;
      const uy = tris[o + 4]!;
      const uz = tris[o + 5]!;
      const vx = tris[o + 6]!;
      const vy = tris[o + 7]!;
      const vz = tris[o + 8]!;
      const mx = uy * vz - uz * vy;
      const my = uz * vx - ux * vz;
      const mz = ux * vy - uy * vx;
      const area = Math.hypot(mx, my, mz);
      if (!area) continue;
      const ax = ox - tris[o]!;
      const ay = oy - tris[o + 1]!;
      const az = oz - tris[o + 2]!;
      const off = (ax * mx + ay * my + az * mz) / area;
      if (off <= -1.5 * skin || off >= skin) continue;
      // Beside the triangle, by more than a hair, is not on it.
      const b = ((ay * vz - az * vy) * mx + (az * vx - ax * vz) * my + (ax * vy - ay * vx) * mz) / area;
      const c = ((uy * az - uz * ay) * mx + (uz * ax - ux * az) * my + (ux * ay - uy * ax) * mz) / area;
      const hair = 2 * skin * Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz));
      if (b < -hair || c < -hair || b + c > area + 2 * hair) continue;
      const step = (skin - off) / area;
      ox += mx * step;
      oy += my * step;
      oz += mz * step;
    }
    const cx = cellOf(ox, 0);
    const cy = cellOf(oy, 1);
    const cz = cellOf(oz, 2);
    let all = 0;
    let shaded = 0;
    let buried = 0;
    for (let ray = 0; ray < rays; ray++) {
      const dx = ways[ray * 3]!;
      const dy = ways[ray * 3 + 1]!;
      const dz = ways[ray * 3 + 2]!;
      const facing = dx * nx + dy * ny + dz * nz;
      if (facing <= 0.05) continue;
      all += facing;
      mark++;
      // From cell to cell along the ray: how far it is to the next wall across each axis, and between two walls.
      let x = cx;
      let y = cy;
      let z = cz;
      const ex = edge / Math.abs(dx || 1e-12);
      const ey = edge / Math.abs(dy || 1e-12);
      const ez = edge / Math.abs(dz || 1e-12);
      const wx = (ox - left) / edge - x;
      const wy = (oy - low) / edge - y;
      const wz = (oz - back) / edge - z;
      let tx = (dx > 0 ? 1 - wx : wx) * ex;
      let ty = (dy > 0 ? 1 - wy : wy) * ey;
      let tz = (dz > 0 ? 1 - wz : wz) * ez;
      let near = far;
      let front = false;
      for (;;) {
        const cell = (x * rows + y) * stacks + z;
        const last = starts[cell + 1]!;
        work++;
        for (let at = starts[cell]!; at < last; at++) {
          const i = listed[at]!;
          if (tested[i] === mark) continue;
          tested[i] = mark;
          work++;
          const o = i * 9;
          const ux = tris[o + 3]!;
          const uy = tris[o + 4]!;
          const uz = tris[o + 5]!;
          const vx = tris[o + 6]!;
          const vy = tris[o + 7]!;
          const vz = tris[o + 8]!;
          const hx = dy * vz - dz * vy;
          const hy = dz * vx - dx * vz;
          const hz = dx * vy - dy * vx;
          const det = ux * hx + uy * hy + uz * hz;
          if (det > -1e-14 && det < 1e-14) continue;
          const ax = ox - tris[o]!;
          const ay = oy - tris[o + 1]!;
          const az = oz - tris[o + 2]!;
          const a = (ax * hx + ay * hy + az * hz) / det;
          if (a < 0 || a > 1) continue;
          const qx = ay * uz - az * uy;
          const qy = az * ux - ax * uz;
          const qz = ax * uy - ay * ux;
          const b = (dx * qx + dy * qy + dz * qz) / det;
          if (b < 0 || a + b > 1) continue;
          const t = (vx * qx + vy * qy + vz * qz) / det;
          if (t <= 0 || t >= near) continue;
          if ((own[i * 3] === place || own[i * 3 + 1] === place || own[i * 3 + 2] === place) && !rises(i, id, nx, ny, nz)) continue;
          near = t;
          front = det > 0;
        }
        if (tx <= ty && tx <= tz) {
          if (tx >= near) break;
          x += dx > 0 ? 1 : -1;
          tx += ex;
          if (x < 0 || x >= columns) break;
        } else if (ty <= tz) {
          if (ty >= near) break;
          y += dy > 0 ? 1 : -1;
          ty += ey;
          if (y < 0 || y >= rows) break;
        } else {
          if (tz >= near) break;
          z += dz > 0 ? 1 : -1;
          tz += ez;
          if (z < 0 || z >= stacks) break;
        }
      }
      if (near >= far) continue;
      if (front) shaded += facing * (1 - near / far);
      else buried += facing;
    }
    // A corner that sees the inside of a part is pressed into it. Its own light is never seen, but the shade between it
    // and the next corner out is, so it is dark by no more than a crease.
    return all ? (buried > all / 2 ? 0.5 : shaded / all) : 0;
  };
  // A few corners tell what all of them will cost: where the triangles are many and small, each looks less far.
  const crowded = `occlusion was left out: ${count} triangles lie too close together to look between them`;
  const step = Math.max(1, Math.floor(seen / 256));
  for (let tries = 0; ; tries++) {
    let looked = 0;
    for (let id = 0; id < seen && work <= OCCLUSION_WORK / 8; id += step, looked++) darkness(id);
    if ((work / looked) * seen <= OCCLUSION_WORK) break;
    if (tries === 4) return crowded;
    far *= 0.6;
    work = 0;
  }
  const kept = new Float32Array(seen);
  for (let id = 0; id < seen; id++) {
    kept[id] = 1 - strength * darkness(id);
    if (work > 2 * OCCLUSION_WORK) return crowded;
  }
  groups.forEach(({ parts, data }, g) => {
    const ids = sampled[g];
    if (!ids) return;
    let at = 0;
    for (const part of parts) {
      const corners = part.points.length / 3;
      part.dim = Array.from({ length: corners }, (_, i) => kept[ids[at + i]!]!);
      for (let i = 0; i < corners * 3; i++) data.colors[at * 3 + i] = data.colors[at * 3 + i]! * part.dim[Math.floor(i / 3)]!;
      at += corners;
    }
  });
  return undefined;
}

// ---- Painting from a model sheet ----
//
// A model sheet draws a figure three times side by side on a plain background: its front, its left side (facing the
// picture's left edge) and its back, as tall as each other with their soles on one line. The sheet is read into the
// three figures, each the pixels unlike the background, closed over the small gaps of a drawing and kept as its
// largest piece. A model is painted from them as a projector would: each triangle takes the view it faces most
// squarely among those whose figure covers its middle, and is laid on that view by height, the model's soles and top
// on the figure's, the model's middle on the figure's (the median column of their pixels, which an arm held out does
// not pull aside). A triangle no view meets squarely, or one outside every figure it faces, takes one colour, that of
// its middle in the view it faces most: a stretched drawing, or a drawing of something else, would show there.

type SheetSide = 'front' | 'side' | 'back';
const SHEET_SIDES: readonly SheetSide[] = ['front', 'side', 'back'];
/** How unlike the background a pixel is before it is the figure's, as a distance of 0-255 channels. */
const SHEET_INK = 40;
/** How square a view must face a triangle to be laid on it: the cosine of their angle. */
const SHEET_GRAZING = 0.35;

/** One figure of a sheet: where its crop is, its pixels, and where the figure is within it. */
interface SheetView {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The figure, crop by crop: 1 where it is drawn. */
  readonly mask: Uint8Array;
  /** The figure two pixels in from its outline, where its colour is surely its own. */
  readonly inner: Uint8Array;
  readonly box: { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number };
  /** The median column of its pixels. */
  readonly middle: number;
}

/** A square of `radius` about each pixel: 1 where any (grow) or every (shrink) pixel of it is 1. */
function morph(mask: Uint8Array, w: number, h: number, radius: number, grow: boolean): Uint8Array {
  const pass = (source: Uint8Array, across: boolean): Uint8Array => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let value = grow ? 0 : 1;
        for (let k = -radius; k <= radius; k++) {
          const xx = across ? x + k : x;
          const yy = across ? y : y + k;
          const set = xx >= 0 && yy >= 0 && xx < w && yy < h ? source[yy * w + xx] : 0;
          if (grow ? set : !set) {
            value = grow ? 1 : 0;
            break;
          }
        }
        out[y * w + x] = value;
      }
    return out;
  };
  return pass(pass(mask, true), false);
}

/** The pieces of a mask's pixels that are `value`, each as its pixels' indices, joined across their four sides. */
function pieces(mask: Uint8Array, w: number, h: number, value: number): number[][] {
  const seen = new Uint8Array(w * h);
  const found: number[][] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || mask[start] !== value) continue;
    const piece = [start];
    seen[start] = 1;
    for (let k = 0; k < piece.length; k++) {
      const i = piece[k]!;
      const x = i % w;
      const y = (i - x) / w;
      const near = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of near)
        if (j >= 0 && !seen[j] && mask[j] === value) {
          seen[j] = 1;
          piece.push(j);
        }
    }
    found.push(piece);
  }
  return found;
}

/** The median column of a mask's pixels. */
function medianColumn(mask: Uint8Array, w: number, h: number): number {
  const counts = new Float64Array(w);
  let total = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        counts[x]!++;
        total++;
      }
  let seen = 0;
  for (let x = 0; x < w; x++) {
    seen += counts[x]!;
    if (seen >= total / 2) return x;
  }
  return w / 2;
}

/** A sheet's three figures, left to right as the front, the left side and the back. */
function readSheet(sheet: SheetPixels): Record<SheetSide, SheetView> {
  const w = Math.floor(sheet.width);
  const h = Math.floor(sheet.height);
  const data = sheet.data;
  if (!(w > 8 && h > 8) || !data || data.length < w * h * 4) fail('a model sheet needs its width, height and RGBA pixels');
  // The background: the median of each channel round the picture's edge.
  const edge: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (x < 4 || y < 4 || x >= w - 4 || y >= h - 4) edge.push(y * w + x);
  const median = (channel: number): number => {
    const values = edge.map(i => data[i * 4 + channel]!).sort((a, b) => a - b);
    return values[values.length >> 1]!;
  };
  const paper = [median(0), median(1), median(2)] as const;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++)
    ink[i] = Math.hypot(data[i * 4]! - paper[0], data[i * 4 + 1]! - paper[1], data[i * 4 + 2]! - paper[2]) > SHEET_INK ? 1 : 0;
  // The figures: the runs of columns that hold ink, a narrow gap within one, the three widest.
  const filled = (x: number): boolean => {
    let n = 0;
    for (let y = 0; y < h && n <= 2; y++) n += ink[y * w + x]!;
    return n > 2;
  };
  const spans: [number, number][] = [];
  const gap = Math.max(4, Math.round(w * 0.008));
  let start = -1;
  let last = -1;
  for (let x = 0; x <= w; x++) {
    if (x < w && filled(x)) {
      if (start < 0) start = x;
      last = x;
    } else if (start >= 0 && (x === w || x - last > gap)) {
      spans.push([start, last]);
      start = -1;
    }
  }
  if (spans.length < 3)
    fail(`a model sheet draws the front, the left side and the back side by side on a plain background; ${spans.length} found`);
  const three = [...spans].sort((a, b) => b[1] - b[0] - (a[1] - a[0])).slice(0, 3).sort((a, b) => a[0] - b[0]);
  const views = three.map(([x0, x1]) => {
    let y0 = h;
    let y1 = -1;
    for (let y = 0; y < h; y++)
      for (let x = x0; x <= x1; x++)
        if (ink[y * w + x]) {
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
    const pad = Math.max(2, Math.round((y1 - y0) * 0.03));
    const cx = Math.max(0, x0 - pad);
    const cy = Math.max(0, y0 - pad);
    const cw = Math.min(w, x1 + pad + 1) - cx;
    const ch = Math.min(h, y1 + pad + 1) - cy;
    let mask: Uint8Array = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) mask[y * cw + x] = ink[(y + cy) * w + (x + cx)]!;
    mask = morph(morph(mask, cw, ch, 2, true), cw, ch, 2, false);
    // A small hole is a gap of the drawing; a large one is the air between the legs or under an arm.
    for (const hole of pieces(mask, cw, ch, 0)) {
      const outside = hole.some(i => {
        const x = i % cw;
        const y = (i - x) / cw;
        return x === 0 || y === 0 || x === cw - 1 || y === ch - 1;
      });
      if (!outside && hole.length < cw * ch * 0.004) for (const i of hole) mask[i] = 1;
    }
    const largest = pieces(mask, cw, ch, 1).sort((a, b) => b.length - a.length)[0] ?? [];
    const figure = new Uint8Array(cw * ch);
    for (const i of largest) figure[i] = 1;
    let bx0 = cw;
    let bx1 = -1;
    let by0 = ch;
    let by1 = -1;
    for (const i of largest) {
      const x = i % cw;
      const y = (i - x) / cw;
      bx0 = Math.min(bx0, x);
      bx1 = Math.max(bx1, x);
      by0 = Math.min(by0, y);
      by1 = Math.max(by1, y);
    }
    if (by1 - by0 < 8) fail('a figure of the model sheet is too small to paint from');
    return {
      x: cx,
      y: cy,
      width: cw,
      height: ch,
      mask: figure,
      inner: morph(figure, cw, ch, 2, false),
      box: { x0: bx0, x1: bx1, y0: by0, y1: by1 },
      middle: medianColumn(figure, cw, ch)
    };
  });
  return { front: views[0]!, side: views[1]!, back: views[2]! };
}

/** The atlas a model is painted from: front, back, left side and its mirror, each a figure with its surroundings filled. */
interface SheetAtlas {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  readonly offsets: Readonly<Record<'front' | 'back' | 'side' | 'mirror', number>>;
}

/**
 * A view's crop with every pixel outside its figure given the colour of the nearest pixel inside it: a part that
 * reaches past the drawing's outline takes the drawing's colour there rather than the background's.
 */
function filledView(sheet: SheetPixels, view: SheetView): Uint8Array {
  const { width: w, height: h, inner } = view;
  const out = new Uint8Array(w * h * 4);
  const nearest = new Int32Array(w * h).fill(-1);
  const distance = new Float64Array(w * h).fill(Infinity);
  for (let i = 0; i < w * h; i++)
    if (inner[i]) {
      nearest[i] = i;
      distance[i] = 0;
    }
  const reach = (i: number, j: number, cost: number): void => {
    if (nearest[j]! >= 0 && distance[j]! + cost < distance[i]!) {
      distance[i] = distance[j]! + cost;
      nearest[i] = nearest[j]!;
    }
  };
  // Two sweeps of a chamfer distance carry the nearest drawn pixel to every other.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x > 0) reach(i, i - 1, 1);
      if (y > 0) {
        reach(i, i - w, 1);
        if (x > 0) reach(i, i - w - 1, Math.SQRT2);
        if (x < w - 1) reach(i, i - w + 1, Math.SQRT2);
      }
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (x < w - 1) reach(i, i + 1, 1);
      if (y < h - 1) {
        reach(i, i + w, 1);
        if (x < w - 1) reach(i, i + w + 1, Math.SQRT2);
        if (x > 0) reach(i, i + w - 1, Math.SQRT2);
      }
    }
  const sw = Math.floor(sheet.width);
  for (let i = 0; i < w * h; i++) {
    const from = nearest[i]! >= 0 ? nearest[i]! : i;
    const fx = from % w;
    const fy = (from - fx) / w;
    const s = ((fy + view.y) * sw + (fx + view.x)) * 4;
    out[i * 4] = sheet.data[s]!;
    out[i * 4 + 1] = sheet.data[s + 1]!;
    out[i * 4 + 2] = sheet.data[s + 2]!;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Columns of white at an atlas's right edge, for parts of a painted mesh that keep their own colours. */
const WHITE = 4;

function sheetAtlas(sheet: SheetPixels, views: Record<SheetSide, SheetView>, white: boolean): SheetAtlas {
  const order = [
    ['front', views.front, false],
    ['back', views.back, false],
    ['side', views.side, false],
    ['mirror', views.side, true]
  ] as const;
  const width = order.reduce((sum, [, view]) => sum + view.width, white ? WHITE : 0);
  const height = Math.max(views.front.height, views.side.height, views.back.height);
  const data = new Uint8Array(width * height * 4);
  if (white) for (let y = 0; y < height; y++) data.fill(255, ((y + 1) * width - WHITE) * 4, (y + 1) * width * 4);
  const offsets = { front: 0, back: 0, side: 0, mirror: 0 };
  let at = 0;
  const filled = new Map<SheetView, Uint8Array>();
  for (const [name, view, mirrored] of order) {
    offsets[name] = at;
    const pixels = filled.get(view) ?? filledView(sheet, view);
    filled.set(view, pixels);
    for (let y = 0; y < view.height; y++)
      for (let x = 0; x < view.width; x++) {
        const from = (y * view.width + (mirrored ? view.width - 1 - x : x)) * 4;
        data.set(pixels.subarray(from, from + 4), (y * width + at + x) * 4);
      }
    at += view.width;
  }
  return { width, height, data, offsets };
}

/** The across axis of a side, as the sheet draws it: the front's +x to the right, the side's +z to the left, the back's −x. */
function acrossOf(side: SheetSide, x: number, z: number): number {
  return side === 'front' ? x : side === 'side' ? -z : -x;
}

/** Where a model is seen from a side: its extent across and up, and its middle across, by the area it shows there. */
interface ModelFrame {
  readonly a0: number;
  readonly a1: number;
  readonly y0: number;
  readonly y1: number;
  readonly middle: number;
}

function modelFrame(parts: readonly PartData[], side: SheetSide): ModelFrame {
  let a0 = Infinity;
  let a1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  const weighed: [number, number][] = [];
  const axis = side === 'side' ? 0 : 2;
  for (const part of parts) {
    const p = cornersOf(part);
    for (let i = 0; i < p.length; i += 3) {
      const a = acrossOf(side, p[i]!, p[i + 2]!);
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      y0 = Math.min(y0, p[i + 1]!);
      y1 = Math.max(y1, p[i + 1]!);
    }
    for (let i = 0; i + 8 < p.length; i += 9) {
      const u = [p[i + 3]! - p[i]!, p[i + 4]! - p[i + 1]!, p[i + 5]! - p[i + 2]!];
      const v = [p[i + 6]! - p[i]!, p[i + 7]! - p[i + 1]!, p[i + 8]! - p[i + 2]!];
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      weighed.push([acrossOf(side, (p[i]! + p[i + 3]! + p[i + 6]!) / 3, (p[i + 2]! + p[i + 5]! + p[i + 8]!) / 3), Math.abs(n[axis]!)]);
    }
  }
  weighed.sort((a, b) => a[0] - b[0]);
  const total = weighed.reduce((sum, [, weight]) => sum + weight, 0);
  let seen = 0;
  let middle = (a0 + a1) / 2;
  for (const [a, weight] of weighed) {
    seen += weight;
    if (seen >= total / 2) {
      middle = a;
      break;
    }
  }
  return { a0, a1, y0, y1, middle };
}

/** How a model's triangles are laid on a sheet's atlas: their texture coordinates, three corners at a time. */
function sheetPainter(
  views: Record<SheetSide, SheetView>,
  atlas: SheetAtlas,
  frames: Record<SheetSide, ModelFrame>
): (points: ArrayLike<number>, offset?: Vec3) => Float32Array {
  type Slot = 'front' | 'back' | 'side' | 'mirror';
  const sideOf = (slot: Slot): SheetSide => (slot === 'mirror' ? 'side' : slot);
  const place = (slot: Slot, p: Vec3): [number, number] => {
    const side = sideOf(slot);
    const view = views[side];
    const frame = frames[side];
    const scale = (view.box.y1 - view.box.y0) / Math.max(1e-9, frame.y1 - frame.y0);
    const u = view.middle + (acrossOf(side, p[0], p[2]) - frame.middle) * scale;
    const v = view.box.y0 + (frame.y1 - p[1]) * scale;
    return [slot === 'mirror' ? view.width - 1 - u : u, v];
  };
  const covers = (slot: Slot, p: Vec3): boolean => {
    const view = views[sideOf(slot)];
    const [u, v] = place(slot, p);
    const x = Math.round(slot === 'mirror' ? view.width - 1 - u : u);
    const y = Math.round(v);
    return x >= 0 && y >= 0 && x < view.width && y < view.height && view.inner[y * view.width + x] === 1;
  };
  const facing: [Slot, (n: Vec3) => number][] = [
    ['front', n => n[2]],
    ['back', n => -n[2]],
    ['side', n => n[0]],
    ['mirror', n => -n[0]]
  ];
  const atlasUv = (slot: Slot, p: Vec3): [number, number] => {
    const [u, v] = place(slot, p);
    const view = views[sideOf(slot)];
    const x = Math.max(0, Math.min(view.width - 1, u));
    const y = Math.max(0, Math.min(view.height - 1, v));
    return [(atlas.offsets[slot] + x + 0.5) / atlas.width, (y + 0.5) / atlas.height];
  };
  return (points, offset = [0, 0, 0]) => {
    const uvs = new Float32Array((points.length / 3) * 2);
    for (let i = 0; i + 8 < points.length; i += 9) {
      const corners = [0, 1, 2].map(
        c => [points[i + c * 3]! + offset[0], points[i + c * 3 + 1]! + offset[1], points[i + c * 3 + 2]! + offset[2]] as Vec3
      );
      const [a, b, c] = corners as [Vec3, Vec3, Vec3];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nx = u[1]! * v[2]! - u[2]! * v[1]!;
      const ny = u[2]! * v[0]! - u[0]! * v[2]!;
      const nz = u[0]! * v[1]! - u[1]! * v[0]!;
      const l = Math.hypot(nx, ny, nz) || 1;
      const n: Vec3 = [nx / l, ny / l, nz / l];
      const middle: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      const ranked = facing.map(([slot, f]) => [slot, f(n)] as const).sort((x, y) => y[1] - x[1]);
      const square = ranked.filter(([, f]) => f > SHEET_GRAZING);
      const covered = square.find(([slot]) => covers(slot, middle));
      const slot = (covered ?? square[0] ?? ranked[0]!)[0];
      corners.forEach((corner, k) => {
        const [x, y] = atlasUv(slot, covered ? corner : middle);
        uvs[(i / 3 + k) * 2] = x;
        uvs[(i / 3 + k) * 2 + 1] = y;
      });
    }
    return uvs;
  };
}

/** A picture's pixels where the page can read them: null where it cannot, as outside a browser. */
async function picturePixels(url: string): Promise<SheetPixels | null> {
  const host = globalThis as unknown as {
    fetch?: (url: string) => Promise<{ ok: boolean; blob(): Promise<Blob> }>;
    createImageBitmap?: (blob: Blob) => Promise<{ width: number; height: number; close?(): void }>;
    OffscreenCanvas?: new (w: number, h: number) => { getContext(kind: '2d'): CanvasRenderingContext2D | null };
    document?: { createElement(tag: 'canvas'): HTMLCanvasElement };
  };
  if (typeof host.fetch !== 'function' || typeof host.createImageBitmap !== 'function') return null;
  const answer = await host.fetch(url);
  if (!answer.ok) throw new Error(`the model sheet ${url} could not be loaded`);
  const bitmap = await host.createImageBitmap(await answer.blob());
  // A sheet is read at most 2048 pixels wide: the atlas of its four views stays within a texture's size.
  const scale = Math.min(1, 2048 / bitmap.width);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = host.OffscreenCanvas ? new host.OffscreenCanvas(width, height) : host.document?.createElement('canvas');
  if (!canvas) return null;
  if ('width' in canvas) {
    (canvas as HTMLCanvasElement).width = width;
    (canvas as HTMLCanvasElement).height = height;
  }
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D | null;
  if (!pen) return null;
  pen.drawImage(bitmap as unknown as CanvasImageSource, 0, 0, width, height);
  bitmap.close?.();
  return { width, height, data: pen.getImageData(0, 0, width, height).data };
}

interface Built {
  readonly meshes: readonly {
    readonly geometry: Geometry3D;
    readonly material: Material3D;
    readonly parts: readonly PartData[];
    /** Whether a sheet paints it: what neither glows nor is held nor has a material of its own. */
    readonly paintable: boolean;
  }[];
  readonly triangles: number;
  readonly size: Vec3;
  readonly shading: Shading;
  readonly parts: readonly PartData[];
  readonly notes: readonly string[];
}

/** The kinds built so far, which Wing reads to check each model part by part after a playtest. */
interface KitRegistry {
  readonly kinds: Map<string, unknown>;
}

function registry(): KitRegistry {
  const holder = globalThis as unknown as { __wingModelKit?: KitRegistry };
  holder.__wingModelKit ??= { kinds: new Map() };
  return holder.__wingModelKit;
}

/** A kind of model, built once when first used and shared by every thing of it. */
class ModelKind {
  readonly kind: string;
  readonly #build: (m: ModelBuilder) => void;
  readonly #options: ModelOptions;
  #built: Built | undefined;
  #painted: Promise<boolean> | undefined;
  #painting: Painting | undefined;

  constructor(kind: string, build: (m: ModelBuilder) => void, options: ModelOptions = {}) {
    if (typeof kind !== 'string' || !kind) fail('a model needs the name of its kind');
    if (typeof build !== 'function') fail(`the model ${kind} needs a function that builds it`);
    this.kind = kind;
    this.#build = build;
    this.#options = options;
  }

  #made(): Built {
    if (this.#built) return this.#built;
    const m = new ModelBuilder();
    try {
      this.#build(m);
    } catch (error) {
      throw new Error(`model3d: the model ${this.kind} could not be built: ${(error as Error)?.message ?? error}`);
    }
    const parts = m.partsOf();
    if (!parts.length) fail(`the model ${this.kind} has no parts`);
    const whole = new ModelPiece([...parts]);
    const { shade = 0.25, smooth, occlusion = 0 } = this.#options;
    if (smooth) {
      if (smooth !== true && !(smooth > 0 && smooth <= 180)) fail(`the model ${this.kind} needs smooth: true or an angle from 0 to 180 degrees`);
      for (const part of parts)
        if (part.round && part.smoothing === undefined) {
          part.smoothing = smooth === true ? 50 : smooth;
          part.careful = true;
        }
    }
    const shading: Shading = {
      shade: Number.isFinite(shade) ? Math.max(0, Math.min(1, shade)) : 0.25,
      foot: whole.box.min[1],
      height: Math.max(1e-6, whole.height)
    };
    // One mesh for each way the parts take the light: what glows, each material of the game's own, and each finish,
    // apart from what is held, which keeps its colours when a sheet paints the rest.
    const groups = new Map<unknown, PartData[]>();
    for (const part of parts) {
      const { roughness, metallic } = surfaceOf(part);
      const key = part.glow ? 'glow' : part.own ?? `${part.held ? 'held ' : ''}${roughness}:${metallic}`;
      const group = groups.get(key);
      if (group) group.push(part);
      else groups.set(key, [part]);
    }
    const made = [...groups.values()].map(group => {
      const { glow, own } = group[0]!;
      return { parts: group, own: glow ? undefined : own, reads: glow || !own || own.vertexColors, data: arrays(group, glow || own ? UNSHADED : shading) };
    });
    const notes = new Set<string>();
    const strength = Number.isFinite(occlusion) ? Math.max(0, Math.min(1, occlusion)) : 0;
    const left = strength ? occlude(made, strength) : undefined;
    if (left) notes.add(left);
    // Each part as it is in the finished mesh, corner by corner, for Wing's checks: the review sees the same normals as
    // the game. They are read out of the arrays the mesh was copied from, the first time each is asked for.
    const inspected = new Map<PartData, { readonly positions: Float32Array; readonly colors: Float32Array; readonly normals?: Float32Array; readonly uvs?: Float32Array }>();
    const meshes = made.map(({ parts: group, own, reads, data }) => {
      const { colors, uvs1, ...rest } = data;
      const tone = own ? Array.from({ length: 3 }, (_, k) => own.color[k] ?? 1) : undefined;
      let start = 0;
      for (const part of group) {
        const at = start;
        const read = (values: Float32Array, size: number): Float32Array => {
          const mine = values.subarray(at * size, (at + part.points.length / 3) * size);
          return part.index ? Float32Array.from(picked(mine, part.index, size)) : mine.slice();
        };
        const once = <T,>(make: () => T): (() => T) => {
          let kept: T | undefined;
          return () => (kept ??= make());
        };
        const positions = once(() => read(data.positions, 3));
        const normals = once(() => read(data.normals, 3));
        const uvs = once(() => read(data.uvs!, 2));
        // The colour under a texture is the material's, times the corners' where the material reads them.
        const tinted = once(() => read(colors, 3).map((value, i) => (tone ? tone[i % 3]! * (reads ? value : 1) : value)));
        const seen = {
          get positions() {
            return positions();
          },
          get colors() {
            return tinted();
          }
        };
        if (part.smoothing || part.normals) Object.defineProperty(seen, 'normals', { get: normals, enumerable: true });
        if (part.uvs) Object.defineProperty(seen, 'uvs', { get: uvs, enumerable: true });
        inspected.set(part, seen);
        start += part.points.length / 3;
      }
      const geometry = createGeometry3D({ ...rest, ...(reads && { colors }) });
      if (uvs1) geometry.setAttribute('uv1', new Attribute3D(uvs1, 2));
      if (own && group.some(part => part.tangents)) geometry.computeTangents();
      return { geometry, material: own ?? materialOf(group[0]!), parts: group, paintable: !group[0]!.glow && !group[0]!.held && !own };
    });
    const triangles = parts.reduce((sum, part) => sum + cornerCount(part) / 3, 0);
    for (const part of parts) {
      const said = [...(part.notes ?? [])];
      if (part.own && part.glow) said.push('a part that glows is drawn in its colour alone, without the material of its own');
      else if (part.own && !part.own.vertexColors && (part.color !== 0xffffff || part.tints?.some(value => value < 0.999)))
        said.push('the colours of a part do not show under a material of its own without { vertexColors: true }');
      for (const note of said) notes.add(note.startsWith(part.name + ' ') ? note : `${note} (${part.name})`);
    }
    const listed = [...notes];
    if (listed.length > 24) listed.splice(24, listed.length, `and ${listed.length - 24} more like these`);
    this.#built = { meshes, triangles, size: [whole.width, whole.height, whole.depth], shading, parts, notes: listed };
    registry().kinds.set(this.kind, {
      version: KIT_VERSION,
      floats: Boolean(this.#options.floats),
      // The checker applies the default only when neither the slot nor the kit declares a budget.
      budget: this.#options.budget,
      meshes: meshes.length,
      notes: listed,
      parts: parts.map(part => {
        const seen = inspected.get(part)!;
        const { own } = part;
        const about = {
          name: part.name,
          apart: part.apart,
          glow: part.glow,
          held: part.held,
          inside: part.inside,
          own: Boolean(own || part.uvs),
          color: own || part.tints ? averageOf(part) : part.color,
          material: part.material,
          surface: own ? { roughness: own.roughness, metallic: own.metallic } : { ...surfaceOf(part) }
        };
        // Cut out of the mesh's arrays only when Wing asks: a game that is played does not wait for it.
        return Object.defineProperties(about, Object.getOwnPropertyDescriptors(seen));
      })
    });
    return this.#built;
  }

  /**
   * Paints the kind from its model sheet, `source` a picture's address (`wing.asset('<slot>')`) or its pixels: the
   * sheet's front, left side and back laid on the model as a projector would, so the drawing's lines, folds and
   * markings are on it. Every thing of the kind is painted, those added before too; what glows, is `.held()` or came
   * with uvs or a material of its own keeps its look. Wing then checks the model's silhouette against the sheet's
   * after each playtest. Resolves whether it painted: false where the page cannot read pictures, when the slot holds
   * no picture yet, or when the sheet cannot be read (Wing's check says why). A kind is painted from one sheet: a
   * second call gives the first's answer.
   */
  paint(source: string | SheetPixels | null | undefined): Promise<boolean> {
    if (this.#painted) return this.#painted;
    this.#painted = (async () => {
      const built = this.#made();
      const entry = registry().kinds.get(this.kind) as Record<string, unknown> | undefined;
      try {
        if (!source) fail('its slot holds no picture');
        const pixels = typeof source === 'string' ? await picturePixels(source) : source;
        if (!pixels) return false;
        const views = readSheet(pixels);
        // What brings a surface of its own keeps it, and still counts in the silhouette the sheet is laid on.
        const painted = built.parts.filter(part => !part.glow && !part.held);
        const bare = (part: PartData): boolean => !part.uvs;
        const canvases = built.meshes.filter(mesh => mesh.paintable && mesh.parts.some(bare));
        if (!canvases.length) fail(`the model ${this.kind} has nothing to paint: every part glows, is held or has a surface of its own`);
        const atlas = sheetAtlas(pixels, views, canvases.some(mesh => !mesh.parts.every(bare)));
        const frames = {
          front: modelFrame(painted, 'front'),
          side: modelFrame(painted, 'side'),
          back: modelFrame(painted, 'back')
        };
        const uvs = sheetPainter(views, atlas, frames);
        const texture = new Texture3D(
          { width: atlas.width, height: atlas.height, data: atlas.data },
          { colorSpace: 'srgb', mipmaps: true, anisotropy: 4, name: `${this.kind} sheet` }
        );
        for (const mesh of canvases) {
          // Each triangle takes the view it faces, so none can share its corners with the next.
          const shared = mesh.parts.some(part => part.index);
          const laid = mesh.parts.map(part => (bare(part) ? { ...unshare({ ...part }), color: 0xffffff, tints: undefined } : unshare({ ...part })));
          const unshaded = arrays(laid, built.shading, shared);
          const places = uvs(unshaded.positions);
          let at = 0;
          for (const part of laid) {
            const end = at + (part.points.length / 3) * 2;
            // The atlas's white column leaves a part's own colours as they are.
            if (!bare(part)) for (; at < end; at += 2) places.set([1 - WHITE / 2 / atlas.width, 0.5], at);
            at = end;
          }
          if (shared) {
            mesh.geometry.setIndex(undefined).removeAttribute('uv1');
            mesh.geometry.setAttribute('position', new Attribute3D(unshaded.positions, 3));
            mesh.geometry.setAttribute('normal', new Attribute3D(unshaded.normals, 3));
          }
          mesh.geometry.setAttribute('uv', new Attribute3D(places, 2));
          // The drawing carries the colour; the model keeps its light, darker at its foot.
          mesh.geometry.setAttribute('color', new Attribute3D(unshaded.colors, 3));
          mesh.material.map = texture;
        }
        this.#painting = { texture, uvs };
        if (entry) {
          // The picture and how a part's corners lie on it, for Wing to draw the painted model in its sheet of models.
          entry.painting = { atlas: { width: atlas.width, height: atlas.height, data: atlas.data }, uvs };
          entry.sheet = {
            source: typeof source === 'string' ? source : 'pixels',
            // The size the sheet was read at, and where each figure's crop lies in it: Wing cuts the figures from
            // the picture by these, for a 3D service to make the finished model from.
            size: [pixels.width, pixels.height],
            views: Object.fromEntries(
              SHEET_SIDES.map(side => [
                side,
                {
                  x: views[side].x,
                  y: views[side].y,
                  width: views[side].width,
                  height: views[side].height,
                  mask: views[side].mask,
                  box: views[side].box,
                  middle: views[side].middle
                }
              ])
            )
          };
        }
        return true;
      } catch (error) {
        const said = String((error as Error)?.message ?? error).replace(/^model3d: /, '');
        const named = typeof source === 'string' ? source : source ? 'the pixels given' : 'the sheet';
        if (entry) entry.sheetError = `${named}: ${said}`;
        if (typeof console !== 'undefined') console.warn(`model3d: the model ${this.kind} was not painted: ${said}`);
        return false;
      }
    })();
    return this.#painted;
  }

  /** The picture the kind was painted with and how a mesh's points lie on it; undefined until `paint` resolves true. */
  get painting(): Painting | undefined {
    return this.#painting;
  }

  /** How many triangles it has. */
  get triangles(): number {
    return this.#made().triangles;
  }

  /** Its width, height and depth. */
  get size(): Vec3 {
    return this.#made().size;
  }

  /** What could not be made as asked, as `ball asked for detail 6 and was made with 4 (eye)`. */
  get notes(): readonly string[] {
    return this.#made().notes;
  }

  /** A new object of the model, for a scene of the engine's own; its meshes share the kind's geometry and material. */
  object(): Object3D {
    const root = new Object3D();
    root.name = 'model3d:' + this.kind;
    for (const { geometry, material } of this.#made().meshes) {
      const mesh = new Mesh3D(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.addChild(mesh);
    }
    return root;
  }

  /** A thing of the model in the game's world, at a place: what a `wing.slot3d` fallback returns. */
  add(game: Play3DGame, at: { readonly x?: number; readonly y?: number; readonly z?: number } = {}): PlayThing3D {
    return game.add(this.object(), at);
  }
}

/** Every kind defined, by its name: a kind is defined once, however often its definition runs. */
const kinds = new Map<string, ModelKind>();

/**
 * A kind of model: `build` makes its parts with `m`, once, the first time a thing of it is added. Things of a kind
 * share its mesh, so a kind that looks different is a kind of its own, with a name of its own.
 */
function defineModel(kind: string, build: (m: ModelBuilder) => void, options: ModelOptions = {}): ModelKind {
  const known = kinds.get(kind);
  if (known) return known;
  const made = new ModelKind(kind, build, options);
  kinds.set(kind, made);
  return made;
}

// A restart removes a game's own lights. Keep at most one of ours per scene and reattach it only on request.
const rims = new WeakMap<Play3DGame['scene'], ReturnType<typeof createDirectionalLight3D>>();

function setRim(game: Play3DGame, rim: WorldLook['rim']): void {
  const scene = game.scene;
  if (!scene) return;
  const current = rims.get(scene);
  if (game.app.quality === 'low' || rim === false || rim?.intensity === 0) {
    if (current?.parent === scene) current.removeFromParent();
    rims.delete(scene);
    return;
  }
  if (!rim) return;
  const { from, color, intensity } = rim;
  if (!Array.isArray(from) || from.length !== 3 || !from.every(Number.isFinite)) return;
  const length = Math.hypot(...from);
  if (!Number.isFinite(length) || length < 1e-6 || !Number.isInteger(color) || color < 0 || color > 0xffffff) return;
  if (!Number.isFinite(intensity) || intensity < 0) return;
  const light = current ?? createDirectionalLight3D({ castShadow: false });
  setColor3D(light.color, color);
  light.intensity = Math.min(intensity, 4);
  light.setPosition(from[0] / length, from[1] / length, from[2] / length);
  light.lookAt(0, 0, 0);
  if (light.parent !== scene) scene.addChild(light);
  rims.set(scene, light);
}

/** Art direction without changing quality, allocating shadow maps or turning on a post-processing pass. */
function worldLook(game: Play3DGame, look: WorldLook): void {
  const renderer = game?.app?.renderer;
  if (!renderer || !look || typeof look !== 'object') return;
  const share = (value: number | undefined): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : undefined;
  const within = (value: number | undefined, low: number, high: number): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : undefined;
  if (look.toneMapping === 'aces' || look.toneMapping === 'reinhard' || look.toneMapping === 'none')
    renderer.toneMapping = look.toneMapping;
  const shadow = game.sun?.shadow;
  if (shadow) {
    const extent = within(look.shadowExtent, 1, 128);
    if (extent !== undefined && shadow.cascades === 1) shadow.extent = extent;
    const radius = within(look.shadowRadius, 0, 3);
    if (radius !== undefined) shadow.radius = radius;
  }
  setRim(game, look.rim);
  const exposure = within(look.exposure, 0.2, 4);
  if (exposure !== undefined) renderer.exposure = exposure;
  // Strengths are set even while the device draws no effects, so a quality changed later draws them as given.
  const post = renderer.postProcess;
  if (!post) return;
  const bloom = share(look.bloom);
  if (bloom !== undefined) {
    if (bloom === 0) post.bloom = false;
    post.bloomIntensity = 0.25 + 0.95 * bloom;
    post.bloomThreshold = 1.05 - 0.45 * bloom;
  }
  const occlusion = share(look.occlusion);
  if (occlusion !== undefined) {
    if (occlusion === 0) post.ssao = false;
    post.ssaoIntensity = 0.4 + 1.6 * occlusion;
  }
  const vignette = share(look.vignette);
  if (vignette !== undefined) post.vignette = vignette;
  const saturation = within(look.saturation, 0, 2);
  if (saturation !== undefined) post.saturation = saturation;
  const contrast = within(look.contrast, 0.5, 2);
  if (contrast !== undefined) post.contrast = contrast;
}

return { ModelPiece, ModelBuilder, ModelKind, defineModel, worldLook };
})();

/** A part of a model, or several parts moved as one. */
export const ModelPiece = MODEL3D_KIT.ModelPiece;
export type ModelPiece = InstanceType<typeof MODEL3D_KIT.ModelPiece>;
/** What builds a model, the `m` of `defineModel(kind, m => { ... })`. */
export const ModelBuilder = MODEL3D_KIT.ModelBuilder;
export type ModelBuilder = InstanceType<typeof MODEL3D_KIT.ModelBuilder>;
/** A kind of model, built once and shared by every thing of it. */
export const ModelKind = MODEL3D_KIT.ModelKind;
export type ModelKind = InstanceType<typeof MODEL3D_KIT.ModelKind>;
/** Defines a kind of model: see the top of this file. */
export const defineModel = MODEL3D_KIT.defineModel;
/** Draws the world with a look taken from the style picture: see the top of this file. */
export const worldLook = MODEL3D_KIT.worldLook;
