// Wing's modeling kit: low-poly 3D models built in code, written into a 3D game by Egret Wing as src/kit/model3d.ts.
// Kit version 2. Keep this line when you add to the kit: Wing reads it to offer the game a newer kit.
//
// A model is parts: boxes, prisms, tapers, balls, wedges, limbs, turned and extruded outlines, faceted rocks and hulls,
// each one colour, each placed against another rather than at guessed coordinates. `defineModel(kind, m => { ... })`
// builds a kind once and every thing of the kind shares it: a mesh of flat faces coloured part by part for each
// material it uses, so a hundred soldiers are a hundred or two hundred draws, not a hundred times thirty.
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
//     const body = m.taper(0.24, 0.2, 0.5, cloth).on(legs).sink(0.04).name('body');
//     const head = m.ball(0.17, skin).on(body).sink().name('head');           // pressed in a fifth of itself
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
//   sides. `.apart()` marks a part meant to float, as a halo.
// - Build to the game's style picture, `assets/style.png`: its colours, its shapes and how its things take the light.
//   Read it before the first model, and after each playtest compare it with the game beside it in 5-style.png.
// - Work from the large to the small: the silhouette in two to five large parts with the proportions exaggerated for
//   the distance the game is seen from, then limbs and features, then details. Three to five colours and one accent,
//   taken from the style picture. A window, a door or a mouth is a dark panel sunk into the wall, not a hole.
// - Stone, cliffs and crystal are cut in facets, as low-poly art draws them: `m.rock(w, h, d, colour, { seed })` for
//   a stone, `m.hull(corners, colour)` for any solid between corners you give, not a box with its corners left square.
// - `.material('metal')` makes a part shine as brass, iron or gold, `.material('gem')` as glass, ice or crystal; the
//   rest is matte, told apart by its colour. Each material a model uses is a mesh and a draw for each thing of it:
//   two or three at most. A model is darker at its foot than at its top, as in a world's light: `{ shade: 0.25 }`
//   unless given, 0 for none.
// - `worldLook(game, { bloom, occlusion, vignette, saturation, contrast })`, after `game.look(...)`, draws the world
//   in the style picture's light: how strongly lamps and crystals glow, how dark the creases are.
// - Few sides read as low-poly: 5 to 8 round a limb or a post, 8 to 12 round a tower. A model's budget is 3000
//   triangles unless it says otherwise (`{ budget: 1500 }`); round parts cost the most.
// - Things of a kind share its colours. A kind that looks different, as each side's soldiers, is a kind of its own
//   (`soldier(side, TEAM[side])` above): `defineModel` is built once for each name it is given. `.glow()` makes a
//   part shine with its own colour, as a lamp or a crystal.
// - A model is one mesh for each material: a part that moves of its own, as a turret that turns or a wheel that
//   spins, is a kind of its own, added as a thing that follows its body.
import type { Geometry3D, Material3D, Play3DGame, PlayThing3D, SdfMeshOptions3D, SdfShape3D } from '@egret/3d';
import { Mesh3D, Object3D, Texture3D, createGeometry3D, createSdfGeometry3D, createStandardMaterial3D, createUnlitMaterial3D } from '@egret/3d';

export type Vec3 = readonly [number, number, number];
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
  /** Use the template’s generated dry ink on swept surfaces only. */
  readonly brush?: boolean;
  /** The triangles it may have; 3000 unless given. */
  readonly budget?: number;
  /**
   * How much darker a model is at its foot than at its top, 0 to 1; 0.25 unless given. The light of a world falls
   * from above and is lost among the things on the ground, so a model lit from its top reads as standing in it.
   */
  readonly shade?: number;
}

/**
 * How a part takes the light: `matte` unless given, as stone, wood, cloth, skin and paint do, their colours telling
 * them apart; `metal` shines where the light falls and darkens where it does not, as brass, iron and gold; `gem` is
 * smooth and catches bright points of light, as glass, ice, crystal and water. Each one a model uses is a mesh, so a
 * thing of it costs a draw more.
 */
export type MaterialKind = 'matte' | 'metal' | 'gem';

/**
 * How the world of a 3D game is drawn after its light: the glow round what is bright, the dark of its creases, the
 * corners and the colours. Each is applied where the device draws it: a phone that draws without effects keeps none.
 */
export interface WorldLook {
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

interface PartData {
  joint?: { name: string; pivot: Vec3 };
  name: string;
  color: number;
  glow: boolean;
  apart: boolean;
  material: MaterialKind;
  /** Its triangles' corners, x, y and z in a row, in the model's space. */
  points: number[];
  ink?: { normals: number[]; colors: number[]; uv: number[] };
}

// The kit's own names live in this closure: Wing bundles a game's modules into one scope, where a top-level `ring`
// or `ball` of the kit would meet one of the game's.
const MODEL3D_KIT = (() => {
const AXES: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
/** How each material takes the light: its roughness and its metalness. */
const MATERIALS: Readonly<Record<MaterialKind, { readonly roughness: number; readonly metallic: number }>> = {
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

function frustum(bottom: number, top: number, height: number, sides: number, triangleCaps = false): number[] {
  const out: number[] = [];
  const low = ring(sides, bottom, -height / 2);
  const high = ring(sides, top, height / 2);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    if (top > 0) quad(out, low[i]!, low[j]!, high[j]!, high[i]!);
    else tri(out, low[i]!, low[j]!, [0, height / 2, 0]);
    if (!triangleCaps) {
      if (bottom > 0) tri(out, [0, -height / 2, 0], low[j]!, low[i]!);
      if (top > 0) tri(out, [0, height / 2, 0], high[i]!, high[j]!);
    }
  }
  // A triangular limb cap needs just one face rather than a centre fan.
  if (triangleCaps && bottom > 0) tri(out, low[2]!, low[1]!, low[0]!);
  if (triangleCaps && top > 0) tri(out, high[0]!, high[1]!, high[2]!);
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

  /** How it takes the light, every part of it: `'metal'` or `'gem'`, or `'matte'` as every part is unless given. */
  material(kind: MaterialKind): this {
    if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(MATERIALS, kind))
      fail(`there is no material ${String(kind)}: matte, metal or gem`);
    for (const part of this.#parts) part.material = kind;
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
}

/** What builds a model: makes its parts and repeats them. Every part it makes is in the model. */
class ModelBuilder {
  readonly simple: boolean;
  constructor(simple = false) { this.simple = simple; }
  readonly #parts: PartData[] = [];

  /** Keep the enclosed pieces in one moving joint. The neutral pose remains
   * in model space for the editor's part and silhouette checks. */
  articulated<T>(name: string, pivot: Vec3, build: () => T): T {
    const first = this.#parts.length;
    const result = build();
    for (let i = first; i < this.#parts.length; i++) this.#parts[i].joint = { name, pivot };
    return result;
  }

  #make(points: number[], color: number, name: string): ModelPiece {
    if (!points.length) fail(`a ${name} with no size`);
    for (const value of points) if (!Number.isFinite(value)) fail(`a ${name} of sizes that are not numbers`);
    const part: PartData = { name, color, glow: false, apart: false, material: 'matte', points };
    this.#parts.push(part);
    return new ModelPiece([part]);
  }

  /** Every part made, for the kit. */
  partsOf(): readonly PartData[] {
    return this.#parts;
  }

  /** Final model-space strokes. Keep the vertex wash and normals in the same
   * batch and part inspector as the ordinary pieces. Only translate after painting. */
  inkSurface(points: number[], normals: number[], pigments: number[], uv: number[], label: string): void {
    if (uv.length !== pigments.length * 2 || points.length % 9 || normals.length !== points.length || pigments.length * 3 !== points.length)
      fail('incomplete ink surface');
    const piece = this.#make(points, pigments[0], label);
    const colors: number[] = [];
    for (const color of pigments) colors.push(...linear(color));
    piece.partsOf()[0].ink = { normals, colors, uv };
  }

  /** A soft body of the engine's distance fields (`sdfSweep`, `sdfUnion`, …), in the same batch as the strokes: one
   * smooth skin where shapes meet, its colours blended along it. `resolution` is how fine it is cut, `triangles` how
   * many it keeps. Made once, as the model is; keep both low, for a phone makes it while the player waits. */
  sculpt(shape: SdfShape3D, label: string, options: SdfMeshOptions3D = {}): void {
    const mesh = createSdfGeometry3D(shape, { occlusion: .35, ...options });
    const [points, normals, colors] = ['position', 'normal', 'color'].map(name => {
      const { data, itemSize } = mesh.getAttribute(name)!, out: number[] = [];
      for (const vertex of mesh.index!.data) for (let k = 0; k < 3; k++) out.push(data[vertex * itemSize + k]!);
      return out;
    }) as [number[], number[], number[]];
    this.#make(points, 0xffffff, label).partsOf()[0]!.ink = { normals, colors, uv: points.flatMap((_, i) => i % 3 ? [.5] : []) };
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
    return this.#make(ball(Math.abs(radius), this.simple ? 0 : clampSides(detail, 0, 2)), color, 'ball');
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
    const points = frustum(Math.abs(radius), Math.abs(options.end ?? radius), length, this.simple ? 3 : clampSides(options.sides ?? 5, 3, 12), this.simple);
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
    const count = this.simple ? 6 : clampSides(options.corners ?? 9, 6, 24);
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

/** One mesh's arrays from parts: corners, flat normals and colours, each corner darker the nearer the foot. */
function arrays(
  parts: readonly PartData[],
  shading: Shading = UNSHADED,
  bakeLight = false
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
      // A small ink figure takes most of its light from the paper sky. Bake
      // its soft top light into the facets of the low-tier crowd mesh once.
      const skyLight = bakeLight ? .67 + .50 * Math.max(0,ny) : 1;
      for (let corner = 0; corner < 3; corner++) {
        const o = at + i + corner * 3;
        positions[o] = p[i + corner * 3]!;
        positions[o + 1] = p[i + corner * 3 + 1]!;
        positions[o + 2] = p[i + corner * 3 + 2]!;
        const k = i + corner * 3;
        const { ink } = part;
        normals[o] = ink?.normals[k] ?? nx;
        normals[o + 1] = ink?.normals[k + 1] ?? ny;
        normals[o + 2] = ink?.normals[k + 2] ?? nz;
        const light = lit(p[k + 1]!) * skyLight;
        colors[o] = (ink?.colors[k] ?? rgb[0]) * light;
        colors[o + 1] = (ink?.colors[k+1] ?? rgb[1]) * light;
        colors[o + 2] = (ink?.colors[k+2] ?? rgb[2]) * light;
      }
    }
    at += p.length;
  }
  return { positions, normals, colors };
}

/** The material of a mesh of parts of one kind: unlit for what glows, else as its material takes the light. */
let fibres: Texture3D | undefined;

/** The game holds one small deterministic texture for the lifetime of the shared
 * actor meshes. Columns follow the vane, rows follow its paired barb directions. */
function dryInk() {
  if (fibres) return fibres;
  const width = 256, height = 128, data = new Uint8Array(width * height * 4);
  let seed = 71231;
  function random() {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    return (seed >>> 0) / 4294967296;
  }
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const x = col / width, v = row / height * 2 - 1;
    const y = Math.abs(v + .014 * Math.sin(17*x));
    const fiber = x - y * (.203 + .057 * Math.sin(x * 14)) + .024 * v*v;
    const grain = Math.sin(247 * fiber + 3 * Math.sin(86 * fiber)) * .5 + .5;
    const slit = Math.pow(.5 + .5 * Math.cos(83 * fiber + 3 * Math.sin(17 * fiber)), 12);
    const pigment = .91 - .195 * y - .182 * grain - .43 * y * slit + .064 * random();
    const shade = y < .024 || col < 3 ? 255 : Math.max(35, Math.round(255 * pigment));
    const at = (row * width + col) * 4;
    data[at] = data[at+1] = data[at+2] = shade;
    data[at+3] = 255;
  }
  fibres = new Texture3D({ width, height, data }, { name: '墨羽 · 飞白', mipmaps: true,
    minFilter:'linear', magFilter:'linear' });
  return fibres;
}

function brushUV(group: PartData[]) {
  const uvs = new Float32Array(group.reduce((size,p) => size + p.points.length / 3 * 2, 0));
  let offset = 0;
  for (const part of group) {
    if (part.ink) uvs.set(part.ink.uv, offset);
    offset += part.points.length / 3 * 2;
  }
  return uvs;
}

function materialOf(part: PartData, brush: boolean): Material3D {
  if (part.glow) return createUnlitMaterial3D({ vertexColors: true });
  // A brush stroke is one painted face: both of its sides are seen as a wing turns over.
  return createStandardMaterial3D({ vertexColors: true, ...(brush ? {map:dryInk(), side:'double'} : {}), ...MATERIALS[part.material] });
}

interface Built {
  readonly meshes: readonly { readonly geometry: Geometry3D; readonly material: Material3D; readonly joint?: PartData['joint'] }[];
  readonly triangles: number;
  readonly size: Vec3;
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
  #simple: Built | undefined;

  constructor(kind: string, build: (m: ModelBuilder) => void, options: ModelOptions = {}) {
    if (typeof kind !== 'string' || !kind) fail('a model needs the name of its kind');
    if (typeof build !== 'function') fail(`the model ${kind} needs a function that builds it`);
    this.kind = kind;
    this.#build = build;
    this.#options = options;
  }

  #made(simple = false): Built {
    const cached = simple ? this.#simple : this.#built;
    if (cached) return cached;
    const m = new ModelBuilder(simple);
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
    // One mesh for each way the parts take the light: what glows, and each material.
    const groups = new Map<string, PartData[]>();
    for (const part of parts) {
      const key = (part.joint?.name ?? '') + '/' + (part.glow ? 'glow' : part.material);
      const group = groups.get(key);
      if (group) group.push(part);
      else groups.set(key, [part]);
    }
    const painted = !!this.#options.brush && !simple;
    const meshes = [...groups.values()].map(group => ({
      geometry: createGeometry3D({ ...arrays(group, group[0]!.glow ? UNSHADED : shading, simple && !group[0]!.glow),
        ...(painted ? {uvs: brushUV(group)} : {}) }),
      material: simple ? createUnlitMaterial3D({vertexColors:true}) : materialOf(group[0]!, painted),
      joint: group[0]!.joint
    }));
    const triangles = parts.reduce((sum, part) => sum + part.points.length / 9, 0);
    const built: Built = { meshes, triangles, size: [whole.width, whole.height, whole.depth] };
    if (simple) return this.#simple = built;
    this.#built = built;
    registry().kinds.set(this.kind, {
      floats: Boolean(this.#options.floats),
      budget: this.#options.budget ?? 3000,
      meshes: meshes.length,
      parts: parts.map(part => ({
        name: part.name,
        apart: part.apart,
        glow: part.glow,
        color: part.color,
        material: part.material,
        surface: MATERIALS[part.material],
        positions: Float32Array.from(part.points),
        colors: arrays([part], part.glow ? UNSHADED : shading).colors
      }))
    });
    return this.#built;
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
  object(simple = false): Object3D {
    const root = new Object3D();
    root.name = 'model3d:' + this.kind;
    for (const { geometry, material, joint } of this.#made(simple).meshes) {
      const mesh = new Mesh3D(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (joint) {
        let bone = root.getObjectByName(joint.name);
        const [x,y,z] = joint.pivot;
        if (!bone) {
          bone = new Object3D();
          bone.name = joint.name;
          bone.setPosition(x,y,z);
          root.addChild(bone);
        }
        mesh.setPosition(-x,-y,-z);
        bone.addChild(mesh);
      } else root.addChild(mesh);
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

/**
 * Draws the game's world with a look: a glow round what is bright, dark creases, darker corners, the strength of the
 * colours and the brightness of the frame. It turns no effect on: the device's quality chooses which it draws, so a
 * phone keeps its speed, and this sets how strongly each is drawn; a strength of 0 turns one off.
 */
function worldLook(game: Play3DGame, look: WorldLook): void {
  const renderer = game?.app?.renderer;
  if (!renderer || !look || typeof look !== 'object') return;
  const share = (value: number | undefined): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : undefined;
  const within = (value: number | undefined, low: number, high: number): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : undefined;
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
