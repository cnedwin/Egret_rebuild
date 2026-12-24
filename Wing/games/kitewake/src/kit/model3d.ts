// Wing's modeling kit for 3D games. Wing gives each game this file as src/kit/model3d.ts.
// Kit version 4. Keep this line when you add to the kit: Wing reads it to offer the game a newer kit.
//
// Match the silhouette and surface of the subject. Use m.loft for flowing contours, m.extrude for cut shapes
// and m.hull for facets. Combine them with simple solids, placing each part against another. A part can carry
// smooth highlights, sharp creases, colour and a material. A model sheet can add painted detail.
// `defineModel(kind, m => { ... })` builds each kind once. Instances share the meshes grouped by material.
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
//     m.rock(0.5, 0.3, 0.4, stone, { seed: 2 }).beside(plinth, 'left').sink(0.1).ground().name('stone'); // facets
//   });
//
//   export const soldier = (side: number, cloth: number) => defineModel('soldier-' + side, m => {
//     const skin = 0xf2d3ad, steel = 0xc6d1cf, dark = 0x2b3445;
//     const leg = m.limb([0.1, 0, 0], [0.1, 0.5, 0], 0.08, dark, { end: 0.07 }).name('leg');
//     const legs = m.group(leg, m.mirror('x', leg));                         // and the other leg
//     const body = m.loft([[0,0,0,.24,.16],[0,.22,0,.18,.13],[0,.42,0,.22,.16],[0,.5,0,.15,.13]], cloth)
//       .on(legs).sink(0.04).name('body');
//     const head = m.ball(0.17, skin).smooth().on(body).sink().name('head');           // pressed in a fifth of itself
//     m.cone(0.2, 0.18, steel, 8).on(head).sink(0.06).name('helmet');
//     const arm = m.limb([0.2, 0.92, 0], [0.3, 0.6, 0.05], 0.06, cloth).name('arm');
//     m.mirror('x', arm);
//     m.box(0.05, 0.6, 0.02, steel).under(arm, { z: 0.04 }).sink(0.1).name('sword'); // held in the hand
//   });
//
//   // In a scene: the stand-in of each tower is a thing of the model.
//   wing.slot3d('tower-' + t.id, { width: 1.1, height: 1.9, depth: 1.1, fallback: () => arrowTower.add(game, { x, z }) });
//
// The rules:
// - Y is up, a model stands on y = 0 at its middle (x = z = 0), and its front faces +z, towards the camera as a game
//   starts. Give one that flies `{ floats: true }`. Sizes are in the world's units: a person about 1.6 high.
// - Every part starts with the middle of its box at 0, 0, 0. Place it against another part: `.ground()`, `.on(base)`,
//   `.under(top)`, `.beside(other, 'left' | 'right' | 'front' | 'back')`, `.alignTo(other, 'x', 'max')`. An offset
//   moves it from there: `.on(base, { x: 0.2 })`. `.at(x, y, z)` and `.move(dx, dy, dz)` are for what has no part to
//   stand against. `.sink(depth)` presses a part into the one it was placed against, so that round parts join
//   without a crack; a ball on a body wants about a fifth of its size.
// - Shape a part before placing it: `.turn(x, y, z)` in degrees and `.scale(...)` turn and size it about its middle,
//   which moves its faces. `m.limb(from, to, ...)`, `m.tube(points, ...)` and `m.hull(corners, ...)` are the parts made
//   where they are.
// - Repeat instead of copying numbers: `m.mirror('x', arm)` adds the other side, `m.ring(n, radius, () => part)`
//   copies a part round where it was made, `m.row(n, [dx, dy, dz], () => part)` in a row about it.
// - `m.group(a, b, c)` moves, turns and names parts as one: build an arm, then place the arm. `m.all()` is every part
//   made so far, to turn the whole model: a car a game drives towards −z is built facing +z, then `m.all().turn(0, 180, 0)`.
// - Name every part (`.name('helmet')`): Wing checks each model after a playtest and names the part that floats loose,
//   leaves a crack, hides inside another or sinks the model below its base, and sends a sheet of every model from four
//   sides. `.apart()` marks a part meant to float, as a halo; `.held()` what a figure holds.
// - Use the game's visual direction for colour, form and lighting. If `assets/style.png` exists, read it before
//   the first model and compare it with the game in 5-style.png after each playtest.
// - When a figure has a model sheet, build to its proportions. The sheet shows the figure three times side
//   by side on a plain background, its front, its left side (facing the picture's left edge) and its back, as tall
//   as each other with their soles on one line. `kind.paint(wing.asset('<id>-sheet'))` paints the model with the
//   sheet, as a projector would, so its lines, folds and markings are on the model. Build it in the sheet's pose and
//   proportions: after each playtest Wing lays the model's silhouette on the sheet's from the three sides and names
//   the heights where it is wider or narrower, in 7-sheets.png. Mark what the figure holds and the sheet does not
//   draw, as a sword or a lantern, with `.held()`: it keeps its colours and the check leaves it out. A game that
//   builds a figure's meshes of its own, as a rig of bones, lays them on the picture with `kind.painting`. A figure
//   already built keeps its pose, as a rig's moves all turn from it: draw its sheet in the pose Wing draws after each
//   playtest, `views/<slot>-pose.png` in the folder of 6-models.png, which draws a painted figure painted.
// - Establish the silhouette from the gameplay camera and the side, then shape joints and smaller details.
//   Limit accents to the focal points. A recessed dark panel can suggest an opening at a distance.
// - For a faceted stone, use `m.rock(w, h, d, colour, { seed })`. For a cut crystal, place the outer corners
//   with `m.hull(corners, colour)`.
// - `.material('metal')` makes a part shine as brass, iron or gold, `.material('gem')` as glass, ice or crystal; the
//   rest is matte. Reuse materials to keep the draw count low, especially on repeated objects. A model is
//   darker at its foot by default (`{ shade: 0.25 }`). Set shade to 0 to turn that gradient off.
// - `worldLook(game, { bloom, occlusion, vignette, saturation, contrast })`, after `game.look(...)`, draws the world
//   in the style picture's light: how strongly lamps and crystals glow, how dark the creases are.
// - To separate a dark hero from a dark background, put the sun to one side, then add a cooler rim from behind:
//   game.look({ sunFrom: [-6, 8, 5], sun: 0xffdbac, sky: 0xbad9ff });
//   worldLook(game, { toneMapping: 'aces', shadowExtent: 8, rim: { from: [4, 3, -6], color: 0x8acbff, intensity: 1.2 } });
//   Fit shadowExtent to half the play area around the camera target. Keep it wider for a long view.
// - Use a few finishes. For example, `.material('metal', { roughness: 0.28, metallic: 0.6 })` gives a clean edge
//   a sharper highlight than worn, rough metal. Parts with the same finish share their mesh.
// - For curved silhouettes, loft a few ellipses [x, y, z, radiusX, radiusZ] from bottom to top. For example,
//   `m.loft([[0,0,0,.2,.18],[.05,.4,0,.3,.25],[.3,.9,0,0,0]], brass).material('metal').ground()`.
//   The sides are smooth by default. Use `{ smooth: false }` for facets or `.smooth(45)` to keep sharper creases.
// - Choose detail at gameplay distance. Increase loft sides for a rounder silhouette and steps for smoother
//   bends. A loft enforces its own triangle budget (up to 8192). Wing checks the whole model against 3000
//   triangles by default. Set a different target in defineModel's third argument, e.g. `{ budget: 4500 }`.
// - Things of a kind share its colours. A kind that looks different, as each side's soldiers, is a kind of its own
//   (`soldier(side, TEAM[side])` above): `defineModel` is built once for each name it is given. `.glow()` makes a
//   part shine with its own colour, as a lamp or a crystal.
// - A model is one mesh for each finish: a part that moves of its own, as a turret that turns or a wheel that
//   spins, is a kind of its own, added as a thing that follows its body.
import type { Geometry3D, Material3D, Play3DGame, PlayThing3D, SurfaceKind3D } from '@egret/3d';
import {
  Attribute3D,
  Mesh3D,
  Object3D,
  Texture3D,
  createDirectionalLight3D,
  createGeometry3D,
  createStandardMaterial3D,
  createSurfaceMaterial3D,
  createUnlitMaterial3D,
  setColor3D
} from '@egret/3d';

export type Vec3 = readonly [number, number, number];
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
  /** What it is made of; plain colours unless given. */
  readonly grain?: ModelGrain;
}

/**
 * What a model is made of: a pattern the shader draws over its colours, on every part but metal and what glows. It
 * lies in the model's own coordinates, so it rides, leans and jumps with a thing that moves. On a smooth part, as a
 * lacquered one, half of it shows through a clear coat.
 */
export interface ModelGrain {
  readonly surface: SurfaceKind3D;
  /** How many of the pattern's units fit in one unit of the model. */
  readonly scale: number;
  /** How much it darkens and lightens the colours, 0 to 1. */
  readonly strength: number;
  /** How deep it looks under light, 0 to 1. */
  readonly bump: number;
  /** The way it runs: up the model, or from its front to its back as the planks of a hull do. `'y'` unless given. */
  readonly along?: 'y' | 'z';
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
  /** Optional steering pivot in final metres. Static props keep their original grouping. */
  swivel?: { name:string; at:Vec3 };
  name: string;
  color: number;
  glow: boolean;
  apart: boolean;
  held: boolean;
  material: MaterialKind;
  surface?: Required<MaterialFinish>;
  /** Largest bend in degrees across which to join normals. Absent or zero keeps flat faces. */
  smoothing?: number;
  /** Position components before the flat end caps of a loft. */
  sideLength?: number;
  /** Its triangles' corners, x, y and z in a row, in the model's space. */
  points: number[];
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
const clampSides = (sides: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, Math.round(Number.isFinite(sides) ? sides : low)));

function fail(what: string): never {
  throw new Error(`model3d: ${what}`);
}

function finite(...values: number[]): void {
  for (const value of values) if (!Number.isFinite(value)) fail('a size or a place is not a number');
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
   * Presses it into the piece it was last placed against (`on`, `under`, `beside`, `ground`) by `depth`, a fifth of
   * its own size that way unless given, so that the two join without a crack.
   */
  sink(depth?: number): this {
    const [x, y, z] = this.#toward;
    const along = x ? this.width : y ? this.height : this.depth;
    const d = depth ?? along * 0.2;
    finite(d);
    return this.move(x * d, y * d, z * d);
  }

  /** Turns it about the middle of its box, by angles in degrees about x, then y, then z. */
  turn(x = 0, y = 0, z = 0): this {
    finite(x, y, z);
    return this.#transform(turning(x, y, z));
  }

  /** Sizes it about the middle of its box: one number for all three axes, or one for each. */
  scale(x: number, y: number = x, z: number = x): this {
    finite(x, y, z);
    if (!x || !y || !z) fail('a scale of 0 leaves nothing');
    return this.#transform([x, 0, 0, 0, y, 0, 0, 0, z]);
  }

  #transform(matrix: number[]): this {
    const c = this.middle;
    const det =
      matrix[0]! * (matrix[4]! * matrix[8]! - matrix[5]! * matrix[7]!) -
      matrix[1]! * (matrix[3]! * matrix[8]! - matrix[5]! * matrix[6]!) +
      matrix[2]! * (matrix[3]! * matrix[7]! - matrix[4]! * matrix[6]!);
    for (const part of this.#parts) {
      const p = part.points;
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i]! - c[0];
        const y = p[i + 1]! - c[1];
        const z = p[i + 2]! - c[2];
        p[i] = matrix[0]! * x + matrix[1]! * y + matrix[2]! * z + c[0];
        p[i + 1] = matrix[3]! * x + matrix[4]! * y + matrix[5]! * z + c[1];
        p[i + 2] = matrix[6]! * x + matrix[7]! * y + matrix[8]! * z + c[2];
      }
      // A mirroring scale turns the faces inside out: they are turned back.
      if (det < 0) for (let i = 0; i < p.length; i += 9) flip(p, i);
    }
    return this;
  }

  /** Names it, or every part of it, for Wing's check of the model. */
  name(name: string): this {
    for (const part of this.#parts) part.name = String(name);
    return this;
  }

  /** Colours it, every part of it, 0xRRGGBB. */
  color(color: number): this {
    for (const part of this.#parts) part.color = color;
    return this;
  }

  /** Set the preset and optional finish for every part. Omitted properties return to the preset. */
  material(kind: MaterialKind, finish: MaterialFinish = {}): this {
    if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(MATERIALS, kind))
      fail(`there is no material ${String(kind)}: matte, metal or gem`);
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
    }
    return this;
  }

  /** Blend normals within each part up to a bend of this many degrees. Zero restores flat faces. */
  smooth(degrees = 60): this {
    if (!Number.isFinite(degrees) || degrees < 0 || degrees > 180) fail('smooth needs an angle from 0 to 180 degrees');
    for (const part of this.#parts) part.smoothing = degrees;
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

  #make(points: number[], color: number, name: string): ModelPiece {
    if (!points.length) fail(`a ${name} with no size`);
    for (const value of points) if (!Number.isFinite(value)) fail(`a ${name} of sizes that are not numbers`);
    const part: PartData = { name, color, glow: false, apart: false, held: false, material: 'matte', points };
    // Preserve Kitewake's softened edges on solids. A loft owns its own smooth sides and hard end caps.
    if (name !== 'loft') part.smoothing = 46.5;
    this.#parts.push(part);
    return new ModelPiece([part]);
  }

  /** Every part made, for the kit. */
  partsOf(): readonly PartData[] {
    return this.#parts;
  }

  /** A box; `bevel` cuts its edges at 45° by so much, which catches the light as a made thing does. */
  box(width: number, height: number, depth: number, color: number, options: { readonly bevel?: number } = {}): ModelPiece {
    finite(width, height, depth);
    return this.#make(cuboid(Math.abs(width), Math.abs(height), Math.abs(depth), options.bevel ?? 0), color, 'box');
  }

  /** An upright prism of `sides` (6 unless given) round `radius`: a post, a pillar, a drum, a wheel turned on its side. */
  prism(radius: number, height: number, color: number, sides = 6): ModelPiece {
    finite(radius, height);
    return this.#make(frustum(Math.abs(radius), Math.abs(radius), Math.abs(height), clampSides(sides, 3, 16)), color, 'prism');
  }

  /** An upright prism narrowing from `bottom` to `top` radius: a tower, a trunk, a body. */
  taper(bottom: number, top: number, height: number, color: number, sides = 6): ModelPiece {
    finite(bottom, top, height);
    return this.#make(frustum(Math.abs(bottom), Math.abs(top), Math.abs(height), clampSides(sides, 3, 16)), color, 'taper');
  }

  /** A cone, or a pyramid of few sides (`sides` 4): a roof, a spike, a hat. */
  cone(radius: number, height: number, color: number, sides = 6): ModelPiece {
    finite(radius, height);
    return this.#make(frustum(Math.abs(radius), 0, Math.abs(height), clampSides(sides, 3, 16)), color, 'cone');
  }

  /** A faceted ball: `detail` 0 is 20 faces, 1 (the default) 80, 2 is 320. Scale it for an egg or a head. */
  ball(radius: number, color: number, detail = 1): ModelPiece {
    finite(radius);
    return this.#make(ball(Math.abs(radius), clampSides(detail, 0, 2)), color, 'ball');
  }

  /** Half a ball standing on its flat side: a dome, a cap, a mound. */
  dome(radius: number, color: number, sides = 8): ModelPiece {
    finite(radius);
    return this.#make(dome(Math.abs(radius), clampSides(sides, 4, 16)), color, 'dome');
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
    const points = frustum(Math.abs(radius), Math.abs(options.end ?? radius), length, clampSides(options.sides ?? 5, 3, 12));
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
    return this.#make(points, color, 'limb');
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
    return this.#make(centred(lathe(outline, clampSides(sides, 3, 16))), color, 'lathe');
  }

  /**
   * A flat outline of [x, y] points, drawn as seen from the front, made `depth` thick: a blade, a flag, a sign, a
   * wing, a leaf. It faces +z; turn it to lay it down.
   */
  extrude(outline: readonly (readonly [number, number])[], depth: number, color: number): ModelPiece {
    if (!Array.isArray(outline) || outline.length < 3) fail('an extruded outline needs three points or more');
    for (const [x, y] of outline) finite(x, y);
    finite(depth);
    return this.#make(centred(extrude(outline, Math.abs(depth))), color, 'extrude');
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
   * smaller facets: 6 to 24, 9 unless given.
   */
  rock(width: number, height: number, depth: number, color: number, options: { readonly seed?: number; readonly corners?: number } = {}): ModelPiece {
    finite(width, height, depth);
    const count = clampSides(options.corners ?? 9, 6, 24);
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

  /** A tube through points of the model, of limbs joined by small balls: a pipe, a rope, a tail, a handle. */
  tube(points: readonly Vec3[], radius: number, color: number, sides = 5): ModelPiece {
    if (!Array.isArray(points) || points.length < 2) fail('a tube needs two points or more');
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
        const copy = { ...part, points: [...part.points] };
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
      for (let i = k; i < part.points.length; i += 3) part.points[i] = -part.points[i]!;
      for (let i = 0; i < part.points.length; i += 9) flip(part.points, i);
    }
    return new ModelPiece(copies);
  }

  /**
   * `count` pieces round where `make` makes each, `radius` out from it, each turned to face out unless
   * `{ turn: false }`: battlements, petals, legs, spokes. `start` turns the first, in degrees.
   */
  ring(count: number, radius: number, make: (index: number) => ModelPiece, options: { readonly turn?: boolean; readonly start?: number } = {}): ModelPiece {
    finite(count, radius);
    const pieces: ModelPiece[] = [];
    for (let i = 0; i < Math.max(1, Math.round(count)); i++) {
      const angle = (options.start ?? 0) + (i * 360) / Math.max(1, Math.round(count));
      const piece = make(i);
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

/** A colour as seen on screen, in the linear values the renderer lights. */
function linear(color: number): [number, number, number] {
  const channel = (value: number): number => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const hex = Number.isInteger(color) && color >= 0 && color <= 0xffffff ? color : 0xcccccc;
  return [channel((hex >> 16) & 255), channel((hex >> 8) & 255), channel(hex & 255)];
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
 * so splitting a quad across a different diagonal does not pull the highlight to one side.
 */
function smoothNormals(part: PartData, normals: Float32Array, start: number): void {
  const p = part.points;
  const count = (part.sideLength ?? p.length) / 3;
  const threshold = Math.cos(part.smoothing! * Math.PI / 180) - 1e-6;
  const ids = new Map<string, number>();
  const vertex = new Uint32Array(count);
  const parent = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const at = i * 3;
    const key = p[at] + ',' + p[at + 1] + ',' + p[at + 2];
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
  for (let i = 0; i < count; i++) {
    const a = i * 3;
    const b = next(i) * 3;
    const c = next(next(i)) * 3;
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    const cross = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const angle = Math.atan2(cross, ux * vx + uy * vy + uz * vz);
    const r = root(i) * 3;
    for (let k = 0; k < 3; k++) sums[r + k] = sums[r + k]! + angle * normals[start + a + k]!;
  }
  for (let i = 0; i < count; i++) {
    const r = root(i) * 3;
    const length = Math.hypot(sums[r]!, sums[r + 1]!, sums[r + 2]!);
    if (length > 1e-10) for (let k = 0; k < 3; k++) normals[start + i * 3 + k] = sums[r + k]! / length;
  }
}

/** One mesh's arrays from parts: corners, normals and colours, each corner darker the nearer the foot. */
function arrays(
  parts: readonly PartData[],
  shading: Shading = UNSHADED,
  smooth = true
): { positions: Float32Array; normals: Float32Array; colors: Float32Array } {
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
    for (let i = 0; i < p.length; i += 9) {
      const ux = p[i + 3]! - p[i]!;
      const uy = p[i + 4]! - p[i + 1]!;
      const uz = p[i + 5]! - p[i + 2]!;
      const vx = p[i + 6]! - p[i]!;
      const vy = p[i + 7]! - p[i + 1]!;
      const vz = p[i + 8]! - p[i + 2]!;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      [nx, ny, nz] = [nx / l, ny / l, nz / l];
      for (let corner = 0; corner < 3; corner++) {
        const o = at + i + corner * 3;
        positions[o] = p[i + corner * 3]!;
        positions[o + 1] = p[i + corner * 3 + 1]!;
        positions[o + 2] = p[i + corner * 3 + 2]!;
        normals[o] = nx;
        normals[o + 1] = ny;
        normals[o + 2] = nz;
        const light = lit(p[i + corner * 3 + 1]!);
        colors[o] = rgb[0] * light;
        colors[o + 1] = rgb[1] * light;
        colors[o + 2] = rgb[2] * light;
      }
    }
    if (smooth && part.smoothing) smoothNormals(part, normals, at);
    at += p.length;
  }
  return { positions, normals, colors };
}

function surfaceOf(part: PartData): Required<MaterialFinish> {
  return part.surface ?? MATERIALS[part.material];
}

const materials = new Map<string, Material3D>();
/**
 * The material of a mesh of parts of one kind. Parts that are made and finished alike share one material in every
 * model, so that the renderer has fewer of them to change between.
 */
function materialOf(part: PartData, grain?: ModelGrain): Material3D {
  const key = JSON.stringify(part.glow ? 'glow' : [surfaceOf(part), grain]);
  let material = materials.get(key);
  if (!material) materials.set(key, (material = createMaterial(part, grain)));
  return material;
}

/** Unlit for what glows, else as its finish takes the light, with the grain of what it is made of. */
function createMaterial(part: PartData, grain?: ModelGrain): Material3D {
  if (part.glow) return createUnlitMaterial3D({ vertexColors: true });
  const finish = surfaceOf(part);
  if (!grain || finish.metallic > 0.4) return createStandardMaterial3D({ vertexColors: true, ...finish });
  const { surface, scale, strength, bump } = grain;
  const coated = finish.roughness < 0.5;
  const material = createSurfaceMaterial3D({
    surface,
    space: 'object',
    scale,
    strength: coated ? strength / 2 : strength,
    bump: coated ? bump / 4 : bump,
    vertexColors: true,
    ...finish
  });
  if (coated) {
    material.clearcoat = 1;
    material.clearcoatRoughness = 0.14;
  }
  return material;
}

/** The arrays of a mesh turned to stand on its back, so that a pattern which runs upwards runs along the model. */
function onEnd<T extends { positions: Float32Array; normals: Float32Array }>(data: T): T {
  const turn = (from: Float32Array): Float32Array => {
    const to = new Float32Array(from.length);
    for (let i = 0; i < from.length; i += 3) {
      to[i] = from[i]!;
      to[i + 1] = from[i + 2]!;
      to[i + 2] = -from[i + 1]!;
    }
    return to;
  };
  return { ...data, positions: turn(data.positions), normals: turn(data.normals) };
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

function sheetAtlas(sheet: SheetPixels, views: Record<SheetSide, SheetView>): SheetAtlas {
  const order = [
    ['front', views.front, false],
    ['back', views.back, false],
    ['side', views.side, false],
    ['mirror', views.side, true]
  ] as const;
  const width = order.reduce((sum, [, view]) => sum + view.width, 0);
  const height = Math.max(views.front.height, views.side.height, views.back.height);
  const data = new Uint8Array(width * height * 4);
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
    const p = part.points;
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
    /** Whether a sheet paints it: what neither glows nor is held. */
    readonly paintable: boolean;
  }[];
  readonly triangles: number;
  readonly size: Vec3;
  readonly shading: Shading;
  readonly parts: readonly PartData[];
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
    const shade = this.#options.shade ?? 0.25;
    const shading: Shading = {
      shade: Number.isFinite(shade) ? Math.max(0, Math.min(1, shade)) : 0.25,
      foot: whole.box.min[1],
      height: Math.max(1e-6, whole.height)
    };
    // One mesh for each way the parts take the light: what glows, and each finish, apart from what is held, which
    // keeps its colours when a sheet paints the rest.
    const groups = new Map<string, PartData[]>();
    for (const part of parts) {
      const { roughness, metallic } = surfaceOf(part);
      const key = (part.swivel?.name ?? '') + ':' + (part.glow ? 'glow' : `${part.held ? 'held ' : ''}${roughness}:${metallic}`);
      const group = groups.get(key);
      if (group) group.push(part);
      else groups.set(key, [part]);
    }
    // Snapshot each part from the finished mesh. The review sees the same normals as the game, and
    // keeping separate copies prevents the inspector from changing the live model.
    const inspected = new Map<PartData, { positions: Float32Array; colors: Float32Array; normals?: Float32Array }>();
    const { grain } = this.#options;
    const meshes = [...groups.values()].map(group => {
      const data = arrays(group, group[0]!.glow ? UNSHADED : shading);
      let start = 0;
      for (const part of group) {
        const end = start + part.points.length;
        inspected.set(part, {
          positions: data.positions.slice(start, end),
          colors: data.colors.slice(start, end),
          ...(part.smoothing ? { normals: data.normals.slice(start, end) } : {})
        });
        start = end;
      }
      return {
        geometry: createGeometry3D(grain?.along === 'z' ? onEnd(data) : data),
        material: materialOf(group[0]!, grain),
        parts: group,
        paintable: !group[0]!.glow && !group[0]!.held
      };
    });
    const triangles = parts.reduce((sum, part) => sum + part.points.length / 9, 0);
    this.#built = { meshes, triangles, size: [whole.width, whole.height, whole.depth], shading, parts };
    registry().kinds.set(this.kind, {
      floats: Boolean(this.#options.floats),
      budget: this.#options.budget ?? 3000,
      meshes: meshes.length,
      parts: parts.map(part => ({
        name: part.name,
        apart: part.apart,
        glow: part.glow,
        held: part.held,
        color: part.color,
        material: part.material,
        surface: { ...surfaceOf(part) },
        ...inspected.get(part)!
      }))
    });
    return this.#built;
  }

  /**
   * Paints the kind from its model sheet, `source` a picture's address (`wing.asset('<slot>')`) or its pixels: the
   * sheet's front, left side and back laid on the model as a projector would, so the drawing's lines, folds and
   * markings are on it. Every thing of the kind is painted, those added before too; what glows or is `.held()` keeps
   * its colours. Wing then checks the model's silhouette against the sheet's after each playtest. Resolves whether
   * it painted: false where the page cannot read pictures, when the slot holds no picture yet, or when the sheet
   * cannot be read (Wing's check says why). A kind is painted from one sheet: a second call gives the first's answer.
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
        const atlas = sheetAtlas(pixels, views);
        const painted = built.parts.filter(part => !part.glow && !part.held);
        if (!painted.length) fail(`the model ${this.kind} has nothing to paint: every part glows or is held`);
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
        for (const mesh of built.meshes) {
          if (!mesh.paintable) continue;
          const unshaded = arrays(mesh.parts.map(part => ({ ...part, color: 0xffffff })), built.shading, false);
          mesh.geometry.setAttribute('uv', new Attribute3D(uvs(unshaded.positions), 2));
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

  /** A new object of the model, for a scene of the engine's own; its meshes share the kind's geometry and material. */
  object(): Object3D {
    const root = new Object3D();
    root.name = 'model3d:' + this.kind;
    for (const { geometry, material, parts } of this.#made().meshes) {
      const mesh = new Mesh3D(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (this.#options.grain?.along === 'z') mesh.setRotation(Math.PI / 2, 0, 0);
      const pivot = parts[0]?.swivel;
      if (!pivot) root.addChild(mesh);
      else {
        let swivel = root.getObjectByName(pivot.name);
        const [x,y,z] = pivot.at;
        if (!swivel) {
          swivel = new Object3D();
          swivel.name = pivot.name;
          swivel.setPosition(x,y,z);
          root.addChild(swivel);
        }
        mesh.setPosition(-x,-y,-z);
        swivel.addChild(mesh);
      }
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
