// SPDX-License-Identifier: Apache-2.0
// Checks the 3D models a game builds in code, and draws them in one sheet for the agent that built them.
//
// A 3D game made in Wing can supply a complete model in code through `wing.slot3d`. The player sees it unless a file
// replaces it. After a playtest, Wing reads the shape of the first programmatic model of each
// slot in the page (`readStandIns`), measures it in Node, in a worker (`shapeOf`), looks at it in the page for the parts
// that no side shows (`seenParts`), and draws every model from four sides in one picture (`drawModelSheet`), which the
// agent sees with the playtest's other pictures. A model built with the game's modeling kit, `src/kit/model3d.ts`, is
// read part by part, by the names the kit gave its parts; any other stand-in, mesh by mesh. What a check cannot see for
// itself it does not say: a part is called hidden once no side has shown it, and a model that was not checked is named
// with the reason.
//
// The checks follow a study of wrong-nebula/forma (GPL-3.0-or-later, commit e2c79480), a modeling engine for AI
// agents: a geometric lint that says nothing of a clean model and names the part and the fix of one that is not, over
// a graph of which parts touch. None of its code is used; the distances are found by the GJK method of Gilbert,
// Johnson and Keerthi on the convex hull of each part, and from surface to surface where a part is far from its hull, as
// a bowl is (`model-surface.mjs`).
//
// A figure built to a model sheet (`kind.paint(sheet)` in the kit) is also laid on its sheet: the model drawn from the
// front, the left side and the back as silhouettes, each as tall as the sheet's figure and set on it by the median
// column of their pixels, and the two compared by how much they overlap and by how wide each is at every height.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { encodeRgbaToPng } from './atlas-baker.mjs';
import { maxModelBytes } from './model-lod.mjs';
import { fillsHull, partsApart, surfaceOf } from './model-surface.mjs';
import { AGENT_PICTURE_SIDE } from './studio-pictures.mjs';

/** Parts nearer than this share of the model's size touch: a smaller gap does not show at a game's distance. */
const TOUCH = 0.008;
/** A gap up to this share of the model's size is a crack; a wider one leaves a part floating loose. */
const CRACK = 0.03;
/** How far a kit model's base may be from y = 0, as a share of its height. */
const GROUND = 0.02;
/** The triangles of a model that gives no budget of its own. */
export const DEFAULT_MODEL_BUDGET = 3000;
/**
 * The triangles a 3D slot's model may have by what it is in the game (`role` in `wing.game.json`). Advice, never a
 * refusal: a hero filling the screen bears more than a crate of which forty stand about.
 */
export const MODEL_ROLE_BUDGETS = Object.freeze({ hero: 18000, figure: 8000, prop: 3000, scenery: 1500 });
/** The pairs of triangles compared for one model, at most, before its parts are measured by their hulls alone. */
const SURFACE_WORK = 4e6;
/** The parts of a model compared with each other, at most: each is held against every other. */
const MOST_PARTS = 2000;
/** Separate meshes of a stand-in: each is a draw of its own for every thing of the model. */
const MESHES = 8;
/** The models one sheet shows. */
const SHEET_MODELS = 12;
/** The side of a model's front and back views, in pixels, and the folder of a playtest's pictures that holds them. */
const VIEW_SIZE = 512;
/** The side of the picture of the game's main model alone: as large as an agent is shown a picture. */
const LARGE_SIZE = AGENT_PICTURE_SIDE;
export const MODEL_VIEWS = 'views';
/** The file name a slot's views are kept under: its id, with what a file name cannot hold put as `_`. */
export const viewName = slotId => String(slotId).replace(/[^\w.-]/g, '_');

/** Whether a slot holds a 3D model, by either name an agent gives its kind. */
export const isModelSlot = slot => slot?.kind === 'model3d' || slot?.type === 'model3d';

// Read only the GLB headers and a bounded JSON document. This never requests buffer/image URIs or runs code from
// the project.
export function modelDocument(source) {
  const fd = fs.openSync(source, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fs.fstatSync(fd);
    // Match model delivery's 64 MiB ceiling, with the smaller preview budget for metadata alone.
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return null;
    const read = (offset, length) => {
      const bytes = Buffer.alloc(length);
      if (fs.readSync(fd, bytes, 0, length, offset) !== length) throw new Error('Truncated model');
      return bytes;
    };
    let offset = 0,
      length = stat.size;
    if (/\.glb$/i.test(source)) {
      const head = read(0, 20);
      const word = i => head.readUInt32LE(i);
      if (word(0) !== 0x46546c67 || word(4) !== 2 || word(8) !== stat.size || word(16) !== 0x4e4f534a) return null;
      offset = 20;
      length = word(12);
      const end = offset + length;
      if (length % 4 || end > stat.size) return null;
      if (end < stat.size) {
        const bin = read(end, 8);
        const size = bin.readUInt32LE(0);
        if (bin.readUInt32LE(4) !== 0x004e4942 || size % 4 || end + 8 + size !== stat.size) return null;
      }
    }
    if (!length || length > maxModelBytes) return null;
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(read(offset, length)));
  } finally {
    fs.closeSync(fd);
  }
}

/** The triangle budgets of a game's 3D slots, by id: a slot's own `budget`, or that of its `role`; none for others. */
export function slotBudgets(slots) {
  const budgets = new Map();
  for (const slot of Array.isArray(slots) ? slots : []) {
    if (!isModelSlot(slot) || typeof slot.id !== 'string' || !slot.id) continue;
    const given = Number.isFinite(slot.budget) && slot.budget > 0 ? Math.round(slot.budget) : 0;
    const budget = given || (Object.hasOwn(MODEL_ROLE_BUDGETS, slot.role) ? MODEL_ROLE_BUDGETS[slot.role] : 0);
    if (budget) budgets.set(slot.id, budget);
  }
  return Object.fromEntries(budgets);
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/**
 * The distinct corners of a part (`points`), from its triangles' corners as x, y, z in a row, and which of them each
 * corner of its triangles is (`at`), -1 for one that is no number. Corners that do not come in threes are no triangles
 * but the outline of a solid, and leave `at` empty.
 */
function weldedOf(positions) {
  const known = new Map();
  const points = [];
  const at = [];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const point = [positions[i], positions[i + 1], positions[i + 2]];
    if (!point.every(Number.isFinite)) {
      at.push(-1);
      continue;
    }
    const key = point.map(value => Math.round(value * 1e4)).join(',');
    let index = known.get(key);
    if (index === undefined) {
      index = points.length;
      known.set(key, index);
      points.push(point);
    }
    at.push(index);
  }
  return { points, at: positions.length % 9 ? [] : at };
}

/** The corners of a part farthest out twenty-six ways, and some of the others: enough to tell where the part lies. */
function outermost(points, most = 200) {
  if (points.length <= most) return points;
  const found = new Set();
  for (const x of [-1, 0, 1])
    for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) found.add(support(points, [x, y, z]));
  const step = Math.ceil(points.length / most);
  for (let i = 0; i < points.length; i += step) found.add(points[i]);
  return [...found];
}

/** Whether every corner of each of two parts falls on a corner of the other, to within `slack`. */
function sameCorners(a, b, slack) {
  if (a.length !== b.length) return false;
  const cell = point => point.map(value => Math.floor(value / slack));
  const grid = points => {
    const cells = new Map();
    for (const point of points) {
      const key = cell(point).join();
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(point);
    }
    return cells;
  };
  const allOn = (points, cells) =>
    points.every(point => {
      const [x, y, z] = cell(point);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (let k = -1; k <= 1; k++)
            for (const other of cells.get([x + i, y + j, z + k].join()) || [])
              if (Math.hypot(...sub(point, other)) <= slack) return true;
      return false;
    });
  return allOn(a, grid(b)) && allOn(b, grid(a));
}

/**
 * Whether two parts with corners in the same places face against each other, as the front and the back of a card made
 * of two sheets: the sum of what their triangles cover along each axis, and of how far they face out from the middle
 * of the part, then has the other sign. A closed shape covers as much one way as the other, and a card has no inside.
 */
function facesAgainst(a, b) {
  const facing = ({ positions, box }) => {
    const middle = [0, 1, 2].map(k => (box.min[k] + box.max[k]) / 2);
    const sum = [0, 0, 0, 0];
    if (positions.length % 9) return sum;
    for (let i = 0; i < positions.length; i += 9) {
      const [p, q, r] = [0, 3, 6].map(at => sub(positions.slice(i + at, i + at + 3), middle));
      const [u, v] = [sub(q, p), sub(r, p)];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const out = dot(p, n);
      if (!Number.isFinite(out)) continue;
      for (let k = 0; k < 3; k++) sum[k] += n[k];
      sum[3] += out;
    }
    return sum;
  };
  const [one, other] = [facing(a), facing(b)];
  const size = Math.max(1e-6, Math.hypot(...sub(a.box.max, a.box.min)));
  return dot(one, other) + (one[3] * other[3]) / (size * size) < 0;
}

function boundsOf(points) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const point of points)
    for (let k = 0; k < 3; k++) {
      if (point[k] < min[k]) min[k] = point[k];
      if (point[k] > max[k]) max[k] = point[k];
    }
  return { min, max };
}

/** How far apart two boxes are; 0 when they meet. A lower bound of the distance of what they hold. */
function boxGap(a, b) {
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const gap = Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k]);
    sum += gap * gap;
  }
  return Math.sqrt(sum);
}

/** The room a box takes, never quite nothing, so that a flat part still counts. */
function volumeOf(box) {
  const size = [0, 1, 2].map(k => Math.max(1e-4, box.max[k] - box.min[k]));
  return size[0] * size[1] * size[2];
}

function within(inner, outer, margin) {
  for (let k = 0; k < 3; k++)
    if (inner.min[k] < outer.min[k] - margin || inner.max[k] > outer.max[k] + margin) return false;
  return true;
}

function support(points, direction) {
  let best = points[0];
  let value = -Infinity;
  for (const point of points) {
    const along = dot(point, direction);
    if (along > value) {
      value = along;
      best = point;
    }
  }
  return best;
}

/** Solves a system of up to three equations; null when it has no single answer. */
function solve(matrix, values) {
  const n = values.length;
  const rows = matrix.map((row, i) => [...row, values[i]]);
  const scale = Math.max(1e-30, ...matrix.flat().map(Math.abs));
  for (let column = 0; column < n; column++) {
    let pivot = column;
    for (let row = column + 1; row < n; row++)
      if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    if (Math.abs(rows[pivot][column]) < 1e-12 * scale) return null;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    for (let row = 0; row < n; row++) {
      if (row === column) continue;
      const factor = rows[row][column] / rows[column][column];
      for (let k = column; k <= n; k++) rows[row][k] -= factor * rows[column][k];
    }
  }
  return rows.map((row, i) => row[n] / row[i]);
}

/** The point of the simplex spanned by `corners` nearest the origin, when it lies inside that simplex. */
function nearestOnFlat(corners) {
  const [first, ...rest] = corners;
  if (!rest.length) return { point: first, squared: dot(first, first) };
  const edges = rest.map(corner => sub(corner, first));
  const weights = solve(
    edges.map(a => edges.map(b => dot(a, b))),
    edges.map(edge => -dot(edge, first))
  );
  if (!weights) return null;
  if (weights.some(weight => weight < -1e-9) || 1 - weights.reduce((sum, weight) => sum + weight, 0) < -1e-9)
    return null;
  const point = [...first];
  edges.forEach((edge, i) => {
    for (let k = 0; k < 3; k++) point[k] += weights[i] * edge[k];
  });
  return { point, squared: dot(point, point) };
}

/** The point of the hull of up to four points nearest the origin, and the fewest of them that span it. */
function nearestOnSimplex(simplex) {
  let best = null;
  for (let mask = 1; mask < 1 << simplex.length; mask++) {
    const corners = simplex.filter((_, i) => mask & (1 << i));
    const found = nearestOnFlat(corners);
    if (!found) continue;
    if (
      !best ||
      found.squared < best.squared * (1 - 1e-12) ||
      (found.squared <= best.squared * (1 + 1e-12) && corners.length < best.corners.length)
    )
      best = { ...found, corners };
  }
  return best;
}

/**
 * The distance between the convex hulls of two sets of points, 0 where they meet or overlap: the GJK method, walking a
 * simplex of the Minkowski difference towards the origin.
 */
export function hullDistance(a, b, tolerance = 1e-9) {
  let v = sub(a[0], b[0]);
  let simplex = [];
  for (let step = 0; step < 64; step++) {
    const squared = dot(v, v);
    if (squared <= tolerance * tolerance) return 0;
    const w = sub(support(a, [-v[0], -v[1], -v[2]]), support(b, v));
    // The new corner brings the difference no nearer the origin: v is as near as it comes.
    if (squared - dot(v, w) <= 1e-10 * squared) break;
    if (simplex.some(corner => corner[0] === w[0] && corner[1] === w[1] && corner[2] === w[2])) break;
    const found = nearestOnSimplex([...simplex, w]);
    if (!found) break;
    v = found.point;
    simplex = found.corners;
    if (simplex.length === 4) return 0;
  }
  return Math.sqrt(dot(v, v));
}

const round = value => Math.round(value * 1000) / 1000;
const quote = name => '`' + name + '`';
/** A whole number as it is read, its thousands apart. */
const counted = value => String(value).replace(/\B(?=(\d{3})+$)/g, ',');
/** A model's slot, and how many other slots show the same model. */
const nameOf = model => model.slotId + (model.alike?.length ? ` (and ${model.alike.length} alike)` : '');

function namesOf(parts) {
  const names = [...new Set(parts.map(part => part.name))];
  return names.length > 3
    ? `${names.slice(0, 3).map(quote).join(', ')} and ${names.length - 3} more`
    : names.map(quote).join(', ');
}

/**
 * What the check finds in the parts of one model alone, before anyone has looked at it: its report, and the parts to
 * look for (`looks`), which `finished` names where no side shows them. It is the work of the check, so it holds only
 * plain data and runs in a worker as well as here.
 */
export function shapeOf(model) {
  const parts = (model.parts || [])
    .map((part, index) => {
      const { points, at } = weldedOf(part.positions || []);
      return {
        index,
        name: String(part.name || `mesh ${index + 1}`),
        apart: Boolean(part.apart),
        inside: Boolean(part.inside),
        clear: Boolean(part.clear),
        side: part.side || 'front',
        // A stand-in may hold a kit's model and meshes of its own: each part is mended the way it was made.
        kit: part.kit === undefined ? Boolean(model.kit) : Boolean(part.kit),
        kind: part.kind ?? null,
        floats: Boolean(part.floats),
        positions: part.positions,
        points,
        at,
        box: boundsOf(points),
        triangles: Math.floor((part.positions?.length || 0) / 9)
      };
    })
    .filter(part => part.points.length > 0);
  const triangles = parts.reduce((sum, part) => sum + part.triangles, 0);
  const report = {
    slotId: model.slotId,
    kit: model.kit || null,
    count: model.count || 1,
    parts: parts.length,
    meshes: model.meshes || 0,
    triangles,
    size: [0, 0, 0],
    budget: model.budget || (model.file ? 0 : DEFAULT_MODEL_BUDGET),
    problems: [],
    notes: (model.notes || []).map(String),
    ...(model.file ? { file: true } : {})
  };
  if (!parts.length) return { report, looks: [] };
  const box = boundsOf(parts.flatMap(part => [part.box.min, part.box.max]));
  report.size = [0, 1, 2].map(k => round(box.max[k] - box.min[k]));
  // A model loaded from a file was made elsewhere as one piece: what it costs is told, not how its parts meet.
  const looks = model.file ? [] : meetingOf(model, parts, box, report);
  if (triangles > report.budget && (!model.file || model.budget))
    report.problems.push({
      code: 'OVER_BUDGET',
      parts: [],
      message: `${counted(triangles)} triangles, over its advisory budget of ${counted(report.budget)}`
    });
  if (!model.file && (model.loose ?? (model.kit ? 0 : report.meshes)) > MESHES)
    report.problems.push({
      code: 'MANY_MESHES',
      parts: [],
      message: `${report.meshes} separate meshes, each drawn on its own for every one of the ${report.count} on the stage`
    });
  // Told apart by every corner, by what each part hides and by what is looked for: things of one model are then looked
  // at once.
  const print = looks.length ? crypto.createHash('sha1').update(JSON.stringify([looks, model.moves])) : null;
  for (const { positions, clear, side } of print ? parts : [])
    print.update(`${clear} ${side} ${positions.length} `).update(Buffer.from(Float32Array.from(positions).buffer));
  return { report, looks, ...(print ? { print: print.digest('hex') } : {}) };
}

/** Finds how the parts of a model meet, adding what is wrong to its report; returns the parts to look for. */
function meetingOf(model, parts, box, report) {
  /**
   * What `finished` needs to tell of a part no side shows, with the one it lies in (`outer`) where one holds it. A kit
   * from version 5 on lets its author say that a part is meant to be inside another.
   */
  const lookFor = (part, holder) => ({
    part: part.index,
    name: part.name,
    triangles: part.triangles,
    markable: part.kit && model.version >= 5,
    ...holder
  });
  // Light and smoke turn to the camera and hang where they are: that several parts cover them says nothing.
  const isLight = part => part.apart && part.clear;
  if (parts.length > MOST_PARTS) {
    report.notes.push(
      `its ${parts.length} parts are more than Wing holds against each other, ${MOST_PARTS}: gaps and parts drawn twice were not looked for`
    );
    return parts.filter(part => !part.inside && !isLight(part)).map(part => lookFor(part));
  }
  const size = Math.max(1e-6, Math.hypot(...report.size));
  const touch = TOUCH * size;
  const crack = CRACK * size;

  // A part that fills its hull is as far as its hull is. For any other, a bowl or a bent loft, the hull only says how
  // near it may be, and its surface how near it is. A part meant to be inside another is not held to touch its walls.
  const work = { left: SURFACE_WORK };
  const solid = part => (part.solid ??= !part.at.length || fillsHull(part, touch / 4));
  const surface = part => (part.surface ??= surfaceOf(part.positions));
  const apartBy = (a, b) => {
    const hulls = hullDistance(a.points, b.points);
    if (a.inside || b.inside || (solid(a) && solid(b)) || !surface(a) || !surface(b)) return hulls;
    return partsApart(surface(a), surface(b), touch, work) ?? hulls;
  };

  // Which parts touch: the parts joined into one body, the gaps between the bodies in order, nearest first, so that
  // each gap named is the one that keeps a body loose.
  const joined = parts.filter(part => !part.apart);
  const up = joined.map((_, i) => i);
  const find = i => (up[i] === i ? i : (up[i] = find(up[i])));
  const measured = new Map();
  for (let i = 0; i < joined.length; i++)
    for (let j = i + 1; j < joined.length; j++) {
      if (boxGap(joined[i].box, joined[j].box) > touch) continue;
      // Two parts already of one body say nothing more by touching, so most of the pairs of a sound model end here.
      const a = find(i);
      const b = find(j);
      if (a === b) continue;
      const distance = apartBy(joined[i], joined[j]);
      if (distance <= touch) up[b] = a;
      else measured.set(i * joined.length + j, distance);
    }
  const members = joined.map(() => []);
  joined.forEach((_, i) => members[find(i)].push(i));
  const pairs = [];
  for (let i = 0; i < joined.length; i++)
    for (let j = i + 1; j < joined.length; j++) {
      if (find(i) === find(j)) continue;
      let distance = measured.get(i * joined.length + j);
      if (distance === undefined) {
        distance = boxGap(joined[i].box, joined[j].box);
        if (distance <= crack * 4) distance = apartBy(joined[i], joined[j]);
      }
      pairs.push({ i, j, distance });
    }
  pairs.sort((a, b) => a.distance - b.distance);
  for (const pair of pairs) {
    const a = find(pair.i);
    const b = find(pair.j);
    if (a === b) continue;
    // A kind given `{ floats: true }` may hover by what it was put together with, as a gem over its stand.
    const hovers = group => group.every(i => joined[i].floats);
    const between = joined[pair.i].kind !== joined[pair.j].kind;
    if (pair.distance > touch && !(between && (hovers(members[a]) || hovers(members[b])))) {
      // The body that stands lowest holds the model up; the other is the one loose, as a lamp above its post. Of two
      // standing as low, the one of less room taken, as a stone beside its catapult.
      const low = group => Math.min(...group.map(i => joined[i].box.min[1]));
      const weight = group => group.reduce((sum, i) => sum + volumeOf(joined[i].box), 0);
      const aLoose =
        Math.abs(low(members[a]) - low(members[b])) > touch
          ? low(members[a]) > low(members[b])
          : weight(members[a]) <= weight(members[b]);
      const [loose, other] = aLoose ? [members[a], pair.j] : [members[b], pair.i];
      const looseParts = loose.map(i => joined[i]);
      const gap = round(pair.distance);
      const names = namesOf(looseParts);
      const code = pair.distance <= crack ? 'CRACK' : 'FLOATING';
      const key = `${code} ${names} ${joined[other].name}`;
      const same = report.problems.find(problem => problem.key === key);
      if (same) same.times++;
      else
        report.problems.push({
          code,
          key,
          times: 1,
          parts: looseParts.map(part => part.name),
          names,
          kit: looseParts.some(part => part.kit) && !between,
          model: looseParts.some(part => part.kit) && between,
          other: joined[other].name,
          gap
        });
    }
    up[b] = a;
    members[a] = [...members[a], ...members[b]].sort((one, two) => one - two);
  }
  report.problems = report.problems.map(({ code, times, parts: names, names: said, kit, model: whole, other, gap }) => {
    const subject = times > 1 ? `${said} (${times} of them)` : said;
    return code === 'CRACK'
      ? {
          code,
          parts: names,
          message: `${subject} ${times > 1 ? 'leave' : 'leaves'} a gap of ${gap} to ${quote(other)}: sink ${
            times > 1 ? 'them' : 'it'
          } in a little (${kit ? '`.sink()`' : 'overlap the two'}) so that no crack shows${kit || whole ? '' : ', unless it is meant to hover'}`
        }
      : {
          code,
          parts: names,
          message: `${subject} ${times > 1 ? 'float' : 'floats'} ${gap} away from ${quote(other)}, joined to nothing: ${
            kit
              ? 'place it against its part with `.on()`, `.beside()` or `.alignTo()`, or mark it `.apart()` if it is meant to float'
              : `move it against the part it belongs to${whole ? ', or give its model `{ floats: true }` if it is meant to hover' : ', unless it is meant to hover'}`
          }`
        };
  });

  // Two parts whose corners all fall on each other are drawn twice in one place, unless they face against each other:
  // each then shows on its own side. Every other part is looked for in the page (`seenParts`), as only a look tells
  // whether several parts hide it together, or whether one within another's outline shows in its hollow.
  const looks = [];
  const doubled = new Set();
  for (const [i, inner] of parts.entries()) {
    if (inner.inside) continue;
    let holder = null;
    for (const [j, outer] of parts.entries()) {
      // What is behind a clear part shows through it.
      if (i === j || outer.clear || !within(inner.box, outer.box, touch)) continue;
      if (
        !inner.clear &&
        inner.side === outer.side &&
        within(outer.box, inner.box, touch) &&
        sameCorners(inner.points, outer.points, size * 1e-4) &&
        !(inner.side !== 'double' && facesAgainst(inner, outer))
      ) {
        holder = null;
        if (doubled.has(j)) break;
        doubled.add(i);
        report.problems.push({
          code: 'HIDDEN',
          parts: [inner.name],
          message: `${quote(inner.name)} is drawn twice, in the same place as ${quote(outer.name)}, corner on corner: one of them is enough`
        });
        break;
      }
      // Inside by less than a twentieth of its own thinnest side: a trim standing out of a wall by a little shows.
      const thinnest = Math.min(...[0, 1, 2].map(k => inner.box.max[k] - inner.box.min[k]));
      const margin = Math.max(1e-6, Math.min(touch * 0.25, thinnest * 0.05));
      const inHull = points => points.every(point => hullDistance([point], outer.points) <= margin);
      if (holder && !solid(outer)) continue;
      if (!inHull(outermost(inner.points))) continue;
      // In a part that fills its hull, closed and seen from outside only, nothing shows whatever it is looked at from.
      const buried = outer.side !== 'back' && solid(outer) && inHull(inner.points);
      if (!holder || buried) holder = { outer: outer.name, buried };
      if (buried) break;
    }
    if (!doubled.has(i) && (holder || !isLight(inner))) looks.push(lookFor(inner, holder));
  }

  if (model.kit && !model.floats) {
    const height = Math.max(1e-6, box.max[1] - box.min[1]);
    const foot = Math.min(...parts.filter(part => !part.floats).map(part => part.box.min[1]));
    if (foot < -GROUND * height)
      report.problems.push({
        code: 'NOT_GROUNDED',
        parts: [],
        message: `it reaches ${round(-foot)} below its base, y = 0, and sinks into the ground: stand its lowest part on y = 0 with \`.ground()\``
      });
    else if (foot > GROUND * height && Number.isFinite(foot))
      report.problems.push({
        code: 'NOT_GROUNDED',
        parts: [],
        message: `its lowest point is ${round(foot)} above its base, y = 0: stand it with \`.ground()\`, or give the model \`{ floats: true }\` if it flies`
      });
  }
  return looks;
}

/** The order a report names its problems in: gaps, nearest first, then what is hidden, how it stands, what it costs. */
const RANKS = { FLOATING: 0, CRACK: 0, HIDDEN: 1, NOT_GROUNDED: 2, OVER_BUDGET: 3, MANY_MESHES: 4 };

/**
 * The report of a model whose shape was read (`shapeOf`), with what looking at it showed: `seen` holds, for each part
 * looked for, 'front', 'edge', 'back' or 'none' (`seenParts`). A part that no side shows is hidden, by the one it lies
 * in or by several together, or it is turned the wrong way, which another repair mends. Where no one looked, a part is
 * called hidden only when it is buried in a solid one; the others within an outline are a note, as an outline does not
 * tell what a hollow shows.
 */
function finished({ report, looks }, seen = null) {
  const problems = [...report.problems];
  const notes = [...report.notes];
  const unseen = [];
  for (const { part, name, triangles, markable, outer, buried } of looks) {
    const shown = seen?.[part];
    if (shown === 'front') continue;
    if (!shown && !buried) {
      if (outer) unseen.push({ name, outer });
      continue;
    }
    const any = of => (shown === 'edge' ? `more of ${of} than an edge from below` : of);
    const covered = !shown
      ? `${quote(name)} lies wholly inside ${quote(outer)}, a solid shape`
      : outer
        ? `${quote(name)} lies inside ${quote(outer)} where no side shows ${any('it')}`
        : `no side shows ${any(quote(name))}, as other parts cover it`;
    const wasted = `${triangles > 1 ? `its ${triangles} triangles are` : 'it is'} drawn for ${shown === 'edge' ? 'next to ' : ''}nothing`;
    const unless = markable ? ', unless it is meant to be there, as `.inside()` says' : '';
    problems.push({
      code: 'HIDDEN',
      parts: [name],
      message:
        shown === 'back'
          ? `hardly anything of ${quote(name)} shows, as the side of its triangles that is drawn faces inwards: turn the order of their corners round, or give it a material that draws both sides (\`side: 'double'\`)`
          : `${covered}, so ${wasted}${unless}`
    });
  }
  if (unseen.length)
    notes.push(
      `not looked at from its sides, so it is not known whether ${namesOf(unseen)}, within the outline of ${namesOf(
        unseen.map(({ outer }) => ({ name: outer }))
      )}, can be seen`
    );
  problems.sort((a, b) => RANKS[a.code] - RANKS[b.code]);
  return { ...report, problems, notes };
}

/**
 * What is wrong with the shape of one model, read from its parts (`{ name, positions }`, positions being its
 * triangles' corners in the model's own space): parts floating loose or leaving a crack (`FLOATING`, `CRACK`), a part
 * no side shows, turned the wrong way or drawn twice (`HIDDEN`), a kit model that does not stand on y = 0
 * (`NOT_GROUNDED`), more triangles than its budget (`OVER_BUDGET`) and a stand-in of many separate meshes
 * (`MANY_MESHES`). Nothing when it is sound.
 * `seen` is what looking at it in a page showed (`seenParts`); `checkModels` does both.
 */
export function checkModel(model, { seen = null } = {}) {
  return finished(shapeOf(model), seen);
}

/**
 * How far to move each part of a model, given as corner points, so that no part floats loose and the model stands on
 * y = 0: each body joined to nothing is moved, all of its parts together, along the line between the nearest of its
 * parts and the nearest part of the body that stands lowest, until it touches it and sinks in a little. For a model
 * whose parts were put at numbers rather than against each other, as a model asked of a language model in one go.
 * Returns one `[dx, dy, dz]` for each part.
 */
export function settleParts(parts, { ground = true } = {}) {
  const pieces = parts.map(part => {
    const points = part.points.map(point => [...point]);
    return { points, box: boundsOf(points) };
  });
  const shifts = pieces.map(() => [0, 0, 0]);
  if (!pieces.length) return shifts;
  const move = (indices, delta) => {
    for (const i of indices) {
      for (const point of pieces[i].points) for (let k = 0; k < 3; k++) point[k] += delta[k];
      for (let k = 0; k < 3; k++) {
        pieces[i].box.min[k] += delta[k];
        pieces[i].box.max[k] += delta[k];
        shifts[i][k] += delta[k];
      }
    }
  };
  const middle = box => [0, 1, 2].map(k => (box.min[k] + box.max[k]) / 2);
  const whole = boundsOf(pieces.flatMap(piece => [piece.box.min, piece.box.max]));
  const touch = TOUCH * Math.max(1e-6, Math.hypot(...[0, 1, 2].map(k => whole.max[k] - whole.min[k])));
  const nearest = (from, to) => {
    let best = { distance: Infinity };
    for (const i of from)
      for (const j of to) {
        const distance = hullDistance(pieces[i].points, pieces[j].points);
        if (distance < best.distance) best = { distance, i, j };
      }
    return best;
  };
  // The bodies of parts that touch, the one standing lowest first.
  const bodies = [];
  for (let i = 0; i < pieces.length; i++) {
    const joined = bodies.filter(body => body.some(j => hullDistance(pieces[i].points, pieces[j].points) <= touch));
    const merged = [i, ...joined.flat()];
    for (const body of joined) bodies.splice(bodies.indexOf(body), 1);
    bodies.push(merged);
  }
  const low = body => Math.min(...body.map(i => pieces[i].box.min[1]));
  bodies.sort((a, b) => low(a) - low(b));
  const main = bodies.shift();
  while (bodies.length) {
    // The body nearest the main one goes first; it may be what a farther one should touch.
    const next = bodies.map(body => ({ body, ...nearest(body, main) })).sort((a, b) => a.distance - b.distance)[0];
    bodies.splice(bodies.indexOf(next.body), 1);
    const from = middle(pieces[next.i].box);
    const to = middle(pieces[next.j].box);
    const line = [0, 1, 2].map(k => to[k] - from[k]);
    // The least share of the line that brings it to touch, by halving.
    let [lo, hi] = [0, 1];
    for (let step = 0; step < 24; step++) {
      const t = (lo + hi) / 2;
      move(
        next.body,
        line.map(v => v * t)
      );
      const apart = nearest(next.body, main).distance;
      move(
        next.body,
        line.map(v => -v * t)
      );
      if (apart <= touch * 0.5) hi = t;
      else lo = t;
    }
    move(
      next.body,
      line.map(v => v * Math.min(1, hi + 0.04 * (1 - hi)))
    );
    main.push(...next.body);
  }
  if (ground) {
    const base = Math.min(...pieces.map(piece => piece.box.min[1]));
    move(
      pieces.map((_, i) => i),
      [0, -base, 0]
    );
  }
  return shifts;
}

/**
 * What tells one model from another: two of one kit, of as many parts and triangles, one size and the same faults are
 * one shape. A gate whose bell hangs loose is as large as the one whose bell is tied, and is told apart.
 */
const signatureOf = report =>
  JSON.stringify([
    report.kit,
    Boolean(report.file),
    report.parts,
    report.triangles,
    // An identical prop can exceed its slot's budget while a hero does not. Their draw counts may differ too.
    report.budget,
    report.meshes,
    report.size,
    report.problems.filter(({ code }) => !ADVICE.has(code)).map(({ message }) => message)
  ]);

/**
 * The reports of models, with those of one shape kept once: things given slots of their own names, as each turbine of
 * a map, are often one model, which is checked and drawn once and names the slots alike (`alike`).
 */
export function mergeAlike(reports) {
  const models = [];
  for (const report of reports) {
    const signature = signatureOf(report);
    const same = models.find(model => model.signature === signature);
    if (same) {
      same.alike.push(report.slotId);
      same.count += report.count;
    } else models.push({ ...report, signature, alike: [] });
  }
  return models.map(({ signature, ...model }) => model);
}

/**
 * Runs in the page: the shape of the first stand-in of each 3D slot, in the stand-in's own space, read part by part (a
 * kit model's parts by the names the kit kept, whatever else hangs on it and any other mesh by mesh, a mesh of several
 * materials by material, a skinned or morphed one as it stands now), and how many draws it takes. It keeps what it
 * read in the page, with what earlier calls read, for `seenParts` and `drawModelSheet`; a slot read once is not read
 * again, so that the call is cheap enough to make as the game plays. A slot it does not read is named last, with why.
 */
export function readStandIns({ limit = 80, maxTriangles = 200000, maxTotal = 600000, quiet = false } = {}) {
  const multiply = (a, b) => {
    const out = new Array(16).fill(0);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return out;
  };
  const invert = m => {
    const a = Array.from(m);
    const out = new Array(16);
    const b00 = a[0] * a[5] - a[1] * a[4];
    const b01 = a[0] * a[6] - a[2] * a[4];
    const b02 = a[0] * a[7] - a[3] * a[4];
    const b03 = a[1] * a[6] - a[2] * a[5];
    const b04 = a[1] * a[7] - a[3] * a[5];
    const b05 = a[2] * a[7] - a[3] * a[6];
    const b06 = a[8] * a[13] - a[9] * a[12];
    const b07 = a[8] * a[14] - a[10] * a[12];
    const b08 = a[8] * a[15] - a[11] * a[12];
    const b09 = a[9] * a[14] - a[10] * a[13];
    const b10 = a[9] * a[15] - a[11] * a[13];
    const b11 = a[10] * a[15] - a[11] * a[14];
    const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const d = 1 / det;
    out[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d;
    out[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d;
    out[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d;
    out[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
    out[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d;
    out[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d;
    out[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d;
    out[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
    out[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d;
    out[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d;
    out[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d;
    out[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
    out[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d;
    out[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d;
    out[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d;
    out[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
    return out;
  };
  const controller = window.__wingController;
  const kit = globalThis.__wingModelKit;
  const standIns = typeof controller?.getStandIns === 'function' ? controller.getStandIns() : [];
  // What was read earlier in the run is kept: a stand-in of the first screen is gone once the game reaches its end.
  let models = window.__wingModelSheetData || [];
  const skipped = (window.__wingModelSheetSkipped ??= new Map());
  // A truncated model invents cracks and missing parts, so a model is read whole or named with why it was not.
  const omit = (id, why) => {
    if (skipped.size < 200) skipped.set(id, why);
  };
  const grouped = value => String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, ',');
  let total = models.reduce((sum, model) => sum + model.parts.reduce((s, p) => s + p.positions.length / 9, 0), 0);

  /** Reads an attribute's numbers as the shader does: whole numbers of a normalized one as shares of their range. */
  const numbers = attribute => {
    const { data, itemSize } = attribute;
    const range = { Int8Array: 127, Uint8Array: 255, Int16Array: 32767, Uint16Array: 65535 }[data.constructor.name];
    const share = attribute.normalized && range ? 1 / range : 1;
    return (row, k) => data[row * itemSize + k] * share;
  };
  /** Whether what lies behind a material shows through it, in part or here and there. */
  const isClear = material =>
    (material?.alphaMode !== undefined && material.alphaMode !== 'opaque') ||
    material?.transmission > 0 ||
    /\bdiscard\b/.test(String(material?.shader?.glsl ?? material?.shader?.wgsl ?? ''));

  /** Whether a mesh is light or smoke rather than a thing: sparks, a halo or a trail hang where they are. */
  const isEffect = material => material?.shading === 'unlit' && material.alphaMode === 'blend';

  /**
   * Corners and the ways they face, moved by `m`. Positions include translation; normals use the inverse transpose of
   * the linear transform so that a non-uniform scale does not tilt highlights away from the surface. A mirroring
   * transform turns the triangles over, and they are turned back to face out.
   */
  const placed = (count, corner, position, normal, m) => {
    const positions = new Float32Array(count * 3);
    let normals = normal ? new Float32Array(count * 3) : null;
    const n = normal ? invert(m) : null;
    const [m0, m1, m2, , m4, m5, m6, , m8, m9, m10, , m12, m13, m14] = m;
    const mirrored = m0 * (m5 * m10 - m6 * m9) - m4 * (m1 * m10 - m2 * m9) + m8 * (m1 * m6 - m2 * m5) < 0;
    for (let i = 0; i < count; i++) {
      const row = corner(mirrored && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i);
      const x = position(row, 0);
      const y = position(row, 1);
      const z = position(row, 2);
      positions[i * 3] = m0 * x + m4 * y + m8 * z + m12;
      positions[i * 3 + 1] = m1 * x + m5 * y + m9 * z + m13;
      positions[i * 3 + 2] = m2 * x + m6 * y + m10 * z + m14;
      if (!normals) continue;
      const a = normal(row, 0);
      const b = normal(row, 1);
      const c = normal(row, 2);
      const nx = n[0] * a + n[1] * b + n[2] * c;
      const ny = n[4] * a + n[5] * b + n[6] * c;
      const nz = n[8] * a + n[9] * b + n[10] * c;
      const length = Math.hypot(nx, ny, nz);
      if (!length || !Number.isFinite(length)) normals = null;
      else {
        normals[i * 3] = nx / length;
        normals[i * 3 + 1] = ny / length;
        normals[i * 3 + 2] = nz / length;
      }
    }
    return { positions, ...(normals ? { normals } : {}), mirrored };
  };

  /** The rows of a mesh's position as its morph targets and bones hold them now, in the space of the stand-in. */
  const posed = (mesh, inverse, relative) => {
    const geometry = mesh.geometry;
    const base = numbers(geometry.getAttribute('position'));
    const targets = (geometry.morphTargets || [])
      .map((target, index) => ({ data: target.position, weight: Number(mesh.morphWeights?.[index]) || 0 }))
      .filter(target => target.weight && target.data);
    const morphed = targets.length
      ? (row, k) => targets.reduce((sum, { data, weight }) => sum + data[row * 3 + k] * weight, base(row, k))
      : base;
    const joints = geometry.getAttribute('joints');
    const weights = geometry.getAttribute('weights');
    const { bones, inverseBindMatrices } = mesh.skeleton || {};
    if (!bones || !joints || !weights) return { position: morphed, matrix: relative };
    const joint = numbers(joints);
    const weight = numbers(weights);
    const moves = bones.map((bone, index) =>
      multiply(
        multiply(inverse, multiply(bone.matrixWorld, inverseBindMatrices.subarray(index * 16, index * 16 + 16))),
        mesh.bindMatrix
      )
    );
    const rows = geometry.getAttribute('position').count;
    const skinned = new Float32Array(rows * 3);
    for (let row = 0; row < rows; row++) {
      const [x, y, z] = [morphed(row, 0), morphed(row, 1), morphed(row, 2)];
      for (let c = 0; c < 4; c++) {
        const share = weight(row, c);
        const move = share ? moves[joint(row, c)] : null;
        if (!move) continue;
        for (let k = 0; k < 3; k++)
          skinned[row * 3 + k] += share * (move[k] * x + move[4 + k] * y + move[8 + k] * z + move[12 + k]);
      }
    }
    return {
      position: (row, k) => skinned[row * 3 + k],
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      skinned: true
    };
  };

  /** The parts a mesh is drawn as: one for each group of its triangles with a material of its own. */
  const readMesh = (mesh, name, inverse, model, allowance) => {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute?.('position');
    if (!position || position.itemSize !== 3) return;
    const relative = multiply(inverse, mesh.matrixWorld);
    const index = geometry.index?.data;
    const drawn = Math.min(index?.length ?? position.count, geometry.drawCount ?? Infinity);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups =
      Array.isArray(mesh.material) && geometry.groups?.length
        ? geometry.groups.map(({ start, count, materialIndex }) => ({
            start,
            count: Math.min(count, drawn - start),
            material: materials[materialIndex] ?? materials[0]
          }))
        : [{ start: 0, count: drawn, material: materials[0] }];
    const shown = groups.filter(({ count, material }) => count >= 3 && material && material.visible !== false);
    const many = mesh.isInstanced
      ? Math.max(0, Math.min(Math.trunc(mesh.count) || 0, Math.floor(mesh.instanceMatrices.length / 16)))
      : 1;
    allowance.take(shown.reduce((sum, { count }) => sum + Math.floor(count / 3), 0) * many);
    const pose = posed(mesh, inverse, relative);
    // Bones and morph targets give it other shapes than the one it has now.
    if (pose.skinned || geometry.morphTargets?.length) model.moves = true;
    const normalOf = geometry.getAttribute('normal');
    // The normals of a posed skin are left out: the sheet then draws it by its faces where it cannot draw it itself.
    const normal = normalOf?.count === position.count && !pose.skinned ? numbers(normalOf) : null;
    const color = geometry.getAttribute('color');
    const tint = color ? numbers(color) : null;
    shown.forEach(({ start, count, material }, group) => {
      model.meshes++;
      model.loose++;
      const corners = count - (count % 3);
      const base = material.color ? Array.from(material.color).slice(0, 3) : [0.8, 0.8, 0.8];
      const positions = new Float32Array(corners * 3 * many);
      const colors = new Float32Array(corners * 3 * many);
      let normals = normal ? new Float32Array(corners * 3 * many) : null;
      const corner = i => (index ? index[start + i] : start + i);
      for (let one = 0; one < many; one++) {
        const own = mesh.isInstanced ? mesh.instanceMatrices.subarray(one * 16, one * 16 + 16) : null;
        const placing = placed(corners, corner, pose.position, normal, own ? multiply(pose.matrix, own) : pose.matrix);
        positions.set(placing.positions, corners * 3 * one);
        if (!placing.normals) normals = null;
        normals?.set(placing.normals, corners * 3 * one);
        const size = mesh.instanceColorSize || 3;
        for (let i = 0; i < corners; i++) {
          const row = corner(placing.mirrored && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i);
          for (let k = 0; k < 3; k++)
            colors[(corners * one + i) * 3 + k] =
              base[k] *
              (material.vertexColors && tint ? tint(row, k) : 1) *
              (own && mesh.instanceColors ? mesh.instanceColors[one * size + k] : 1);
        }
      }
      const called = name || `mesh ${model.meshes}`;
      model.parts.push({
        name: shown.length > 1 ? `${called} (${material.name || `material ${group + 1}`})` : called,
        apart: isEffect(material),
        kit: false,
        glow: material.emissiveIntensity > 0 && Array.from(material.emissive || []).some(v => v > 0),
        ...(isClear(material) ? { clear: true } : {}),
        ...(material.side && material.side !== 'front' ? { side: material.side } : {}),
        // Its colour comes from a picture or a shader, which the colour of its corners does not tell.
        ...(material.map || material.shader ? { mapped: true } : {}),
        positions,
        ...(normals ? { normals } : {}),
        colors
      });
    });
  };

  /**
   * The meshes under a kit model's root that are the kind's own; what a game hangs on the root is not among them. They
   * are the root's first meshes, or those of its joints, and hold together the triangles the kit kept.
   */
  const ownMeshes = (root, kind, model) => {
    const triangles = kind.parts.reduce((sum, part) => sum + part.positions.length / 9, 0);
    const wide = [];
    const deep = [];
    const isKit = node => node !== root && typeof node.name === 'string' && node.name.startsWith('model3d:');
    const collect = node => {
      if (isKit(node)) return;
      if (node.geometry && node.material) deep.push(node);
      for (const child of node.children || []) collect(child);
    };
    collect(root);
    for (let row = [root]; row.length; row = row.flatMap(node => (node.children || []).filter(each => !isKit(each))))
      wide.push(...row.filter(node => node.geometry && node.material));
    const count = kind.meshes || 1;
    for (const list of [wide, deep]) {
      const first = list.slice(0, count);
      const held = first.reduce((sum, { geometry }) => sum + Math.floor((geometry.drawCount || 0) / 3), 0);
      if (first.length === count && held === triangles) return new Set(first);
    }
    // A game may cut a kind's meshes for joints of its own. They are all taken for the kind's then: read twice, its
    // parts would seem to stand in one place two times.
    const all = deep.reduce((sum, { geometry }) => sum + Math.floor((geometry.drawCount || 0) / 3), 0);
    if (all > triangles)
      model.notes.push(
        `${grouped(all - triangles)} triangles its game added to the kit model could not be told from its own, and were not checked`
      );
    return new Set(deep);
  };

  const readKit = (root, called, kind, inverse, model, allowance) => {
    const relative = multiply(inverse, root.matrixWorld);
    model.kit ??= called;
    if (!model.kinds.includes(called)) model.kinds.push(called);
    model.standing = model.standing || !kind.floats;
    if (Number.isFinite(kind.budget)) model.budget = Math.max(model.budget, Math.round(kind.budget));
    model.version = Math.max(model.version, Number(kind.version) || 0);
    model.meshes += kind.meshes || 1;
    for (const note of Array.isArray(kind.notes) ? kind.notes : [])
      if (!model.notes.includes(String(note))) model.notes.push(String(note));
    allowance.take(kind.parts.reduce((sum, part) => sum + part.positions.length / 9, 0));
    const own = ownMeshes(root, kind, model);
    // The kit does not say which of its meshes a part went to. Where one is clear or seen from both sides, its parts
    // are known by their corners.
    const special = [...own]
      .map(mesh => ({ mesh, material: Array.isArray(mesh.material) ? mesh.material[0] : mesh.material }))
      .filter(({ material }) => isClear(material) || (material?.side && material.side !== 'front'))
      .map(({ mesh, material }) => {
        const attribute = mesh.geometry.getAttribute('position');
        const at = numbers(attribute);
        const corners = new Set();
        for (let row = 0; row < attribute.count; row++)
          corners.add([0, 1, 2].map(k => Math.round(at(row, k) * 1e4)).join());
        return { material, corners };
      });
    for (const [index, part] of kind.parts.entries()) {
      const source = part.positions;
      const count = source.length / 3;
      const from = (row, k) => source[row * 3 + k];
      const material = special.find(({ corners }) => {
        for (let row = 0; row < Math.min(count, 12); row++)
          if (!corners.has([0, 1, 2].map(k => Math.round(from(row, k) * 1e4)).join())) return false;
        return count > 0;
      })?.material;
      const normal = part.normals?.length === source.length ? (row, k) => part.normals[row * 3 + k] : null;
      const { positions, normals, mirrored } = placed(count, i => i, from, normal, relative);
      const colors = Float32Array.from(part.colors || []);
      if (mirrored)
        for (let i = 3; i + 5 < colors.length; i += 9)
          for (let k = 0; k < 3; k++) [colors[i + k], colors[i + 3 + k]] = [colors[i + 3 + k], colors[i + k]];
      const surface = part.surface && typeof part.surface === 'object' ? part.surface : null;
      model.parts.push({
        name: part.name,
        kit: true,
        // The kit's part it is, by its kind and its place in it: a painted kind lays it on its sheet by its own corners.
        kind: called,
        kitPart: index,
        apart: Boolean(part.apart),
        glow: Boolean(part.glow),
        ...(part.held ? { held: true } : {}),
        ...(part.inside ? { inside: true } : {}),
        ...(part.own ? { own: true } : {}),
        ...(kind.floats ? { floats: true } : {}),
        ...((material && isClear(material)) || isClear(surface) ? { clear: true } : {}),
        ...(material?.side && material.side !== 'front' ? { side: material.side } : {}),
        ...(Number.isInteger(part.color) ? { color: part.color } : {}),
        ...(typeof part.material === 'string' ? { material: part.material } : {}),
        ...(surface ? { surface: { ...surface } } : {}),
        positions,
        ...(normals ? { normals } : {}),
        colors
      });
    }
    return own;
  };

  /** Whether a mesh of a kit model keeps its corners where the kind has them, in the model's space. */
  const inPlace = (mesh, kind) => {
    const attribute = mesh.geometry.getAttribute('position');
    const at = numbers(attribute);
    return [0, attribute.count >> 1, attribute.count - 1].every(row => {
      const [x, y, z] = [0, 1, 2].map(k => at(row, k));
      return kind.parts.some(({ positions }) => {
        for (let i = 0; i < positions.length; i += 3)
          if (
            Math.abs(positions[i] - x) < 1e-4 &&
            Math.abs(positions[i + 1] - y) < 1e-4 &&
            Math.abs(positions[i + 2] - z) < 1e-4
          )
            return true;
        return false;
      });
    });
  };

  /** A copy of the stand-in to draw later, sharing its geometry, materials and pictures; null when it has none. */
  const copyOf = root => {
    try {
      const copy = root.clone(true);
      copy.removeFromParent?.();
      copy.visible = true;
      copy.position.set([0, 0, 0]);
      copy.quaternion.set([0, 0, 0, 1]);
      copy.scale.set([1, 1, 1]);
      copy.markTransformDirty?.();
      // A skin whose bones stand outside the stand-in would be drawn where the game has them.
      let whole = true;
      copy.traverse(node => {
        for (const bone of node.skeleton?.bones || []) {
          let top = bone;
          while (top.parent) top = top.parent;
          if (top !== copy) whole = false;
        }
      });
      return whole ? copy : null;
    } catch {
      return null;
    }
  };

  // The files the game shows in its slots, once `loadModelFiles` has read them. The shapes such a slot was filled with
  // while its file was on its way are not what the player sees.
  const files = window.__wingModelSheetFiles || [];
  const showsFile = id =>
    files.some(({ slotId }) => id === slotId || id.startsWith(slotId + '-') || id.startsWith(slotId + '_')) &&
    !standIns.some(({ slotId }) => slotId === id);
  if (files.length) models = models.filter(model => model.file || !showsFile(model.slotId));
  const empty = new Map();
  for (const { slotId, thing, count, file } of [...standIns, ...files]) {
    const known = models.find(model => model.slotId === slotId && Boolean(model.file) === Boolean(file));
    if (known) {
      known.count = Math.max(known.count, count);
      continue;
    }
    if (skipped.has(slotId) && !file) continue;
    if (models.length >= limit) {
      omit(slotId, `Wing reads ${limit} models`);
      continue;
    }
    const root = thing?.node ?? thing;
    if (!root || typeof root.traverse !== 'function' || !root.matrixWorld) continue;
    const model = {
      slotId,
      count,
      kit: null,
      kinds: [],
      version: 0,
      floats: false,
      standing: false,
      budget: 0,
      meshes: 0,
      loose: 0,
      notes: [],
      parts: [],
      ...(file ? { file: true } : {})
    };
    const allowance = {
      taken: 0,
      take(triangles) {
        this.taken += triangles;
        if (this.taken > maxTriangles)
          throw new RangeError(`more than the ${grouped(maxTriangles)} triangles Wing reads of one model`);
        if (total + this.taken > maxTotal)
          throw new RangeError(`the models before it reach the ${grouped(maxTotal)} triangles Wing reads of a game`);
      }
    };
    try {
      root.updateWorldMatrices?.(true);
      const visit = (node, own, inverse) => {
        const name = typeof node.name === 'string' ? node.name : '';
        const called = name.startsWith('model3d:') ? name.slice(8) : null;
        const kind = called === null ? undefined : kit?.kinds?.get?.(called);
        // What hangs on something within the model may turn with it, as a lid does on its hinge.
        const drawn = kind || (node.geometry && node.material);
        if (drawn && ![node, node.parent].includes(root) && node.parent !== own?.root) model.moves = true;
        if (kind) {
          const at = multiply(inverse, node.matrixWorld);
          own = { root: node, meshes: readKit(node, called, kind, inverse, model, allowance), kind, at };
        } else if (node.geometry?.topology === 'triangles' && node.material && !own?.meshes.has(node))
          readMesh(node, name, inverse, model, allowance);
        // A kit model is read as it was built, though its game may have turned a joint of it. What hangs on the joint is
        // read where it was before the turn, as a sword is still in the hand of the arm that is raised.
        if (own && !kind) {
          const mesh = [node, ...(node.children || [])].find(each => own.meshes.has(each));
          if (mesh && inPlace(mesh, own.kind)) inverse = multiply(own.at, invert(mesh.matrixWorld));
        }
        // Of a model's levels of detail the first is the one seen up close, whichever the camera asks for now.
        const levels = Array.isArray(node.levels) && node.levels[0]?.object ? [node.levels[0].object] : null;
        for (const child of levels ?? node.children ?? [])
          if (levels || child.visible !== false) visit(child, own, inverse);
      };
      visit(root, null, invert(root.matrixWorld));
      if (!model.parts.length) {
        empty.set(slotId, 'it holds no triangles to read');
        continue;
      }
      // A model flies when all its kinds do; one with a kind that stands is held to stand on that.
      model.floats = Boolean(model.kit) && !model.standing;
      model.sheet = copyOf(root);
      total += allowance.taken;
      models.push(model);
      skipped.delete(slotId);
    } catch (error) {
      omit(slotId, error instanceof RangeError ? error.message : `it could not be read: ${error?.message || error}`);
    }
  }
  window.__wingModelSheetData = models;
  // Keep shading data and the copy for the sheet here. Node only needs positions and colours for the checks.
  if (quiet) return models.length;
  const result = models.map(({ sheet, standing, ...model }) => ({
    ...model,
    parts: model.parts.map(({ normals, ...part }) => part)
  }));
  const left = new Map([...skipped, ...empty]);
  if (left.size) result.push({ omitted: [...left.keys()], reasons: Object.fromEntries(left) });
  return result;
}

/**
 * Runs in the page: what the sides of the models `readStandIns` kept show of the parts looked for. `asked` holds the
 * slot of each model and its `looks` (`shapeOf`). The answer has one entry for each, which holds by the part's place in
 * the model: 'front' when a side shows it, 'edge' when only one from below does and shows no more than an edge, 'back'
 * when it is turned the wrong way, and 'none' when other parts cover it. A part that is excused, or that there was no
 * time for, has none. The answer is null when the page cannot draw, as is the entry of a model there was no time for.
 *
 * Each part is drawn in a flat colour of its own with neither light nor smoothed edges, on the side or sides its
 * material shows; one that shows what is behind it hides nothing. One picture shows all parts of a model at once. Nine
 * from about it and above, `first` across, show nearly all there is to see. A part of which they show no more than
 * `faint` pixels is looked for in pictures `size` across from 26 ways, eight turns about the model at three heights, one
 * from above and one from below, and from `more` spread evenly, as one deep in a model shows through a gap from a few
 * ways alone. One still not found is looked at from all of them close up, in pictures `near` across, where more than a
 * `sliver` of it has to show, so that a small part of a wide model is not called unseen for its size.
 *
 * Of 278 models, with up to 495 parts, no part was called hidden that pictures 1,024 across from 80 ways showed. The 54
 * models a game had on its stage took 0.5 s together on a graphics card and 1 s without one.
 */
export function seenParts({
  asked,
  first = 512,
  size = 768,
  faint = 3,
  near = 256,
  sliver = 40,
  more = 54,
  each = 8000,
  time = 20000
}) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: false });
  if (!gl) return null;
  // A page holds only so many contexts, and the game's own is the first a browser takes back.
  const none = () => {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  };
  const shader = (type, source) => {
    const made = gl.createShader(type);
    gl.shaderSource(made, source);
    gl.compileShader(made);
    return made;
  };
  const program = gl.createProgram();
  gl.attachShader(
    program,
    shader(
      gl.VERTEX_SHADER,
      '#version 300 es\nin vec3 place; in vec4 paint; uniform mat4 view; flat out vec4 shown;\n' +
        'void main() { gl_Position = view * vec4(place, 1.0); shown = paint; }'
    )
  );
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      '#version 300 es\nprecision mediump float; flat in vec4 shown; uniform float backs; out vec4 drawn;\n' +
        'void main() { drawn = vec4(shown.rgb, 1.0 - backs); }'
    )
  );
  gl.bindAttribLocation(program, 0, 'place');
  gl.bindAttribLocation(program, 1, 'paint');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return none();
  gl.useProgram(program);
  const buffers = [gl.createBuffer(), gl.createBuffer()];
  // Numbers read back from a picture of its own are the colours as they were given, whatever the canvas does to them.
  const frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  const colour = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, size, size);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, size, size);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE || gl.getError()) return none();
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.polygonOffset(0, 64);
  gl.clearColor(0, 0, 0, 1);

  const view = gl.getUniformLocation(program, 'view');
  const backs = gl.getUniformLocation(program, 'backs');
  // The ways to look from, each a turn and a rise: the first nine go round the model and over it.
  const ways = [];
  for (const [rise, last] of [
    [0.12, 1.5],
    [0.6, -1.4],
    [-0.1, null]
  ]) {
    for (let k = 0; k < 8; k++) ways.push([(k * 3 * Math.PI) / 4, rise]);
    if (last) ways.push([0, last]);
  }
  const sides = ways.length;
  for (let k = 0; k < more; k++) ways.push([k * 2.4, Math.asin(1 - (2 * k + 1) / more)]);
  const pixels = new Uint8Array(size * size * 4);
  const ids = new Uint32Array(pixels.buffer);
  const cut = side => {
    if (side === 'double') gl.disable(gl.CULL_FACE);
    else {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(side === 'back' ? gl.FRONT : gl.BACK);
    }
  };
  const draw = run => {
    if (!run.count) return;
    cut(run.side);
    gl.drawArrays(gl.TRIANGLES, run.from, run.count);
  };
  /**
   * Draws the backs of a run: the side of its triangles that its material leaves out. They stand a hair behind where
   * they are, so that what lies on the face of another part, as the lining of a cloak does, stays covered by it.
   */
  const drawBacks = run => {
    if (run.side === 'double') return;
    gl.uniform1f(backs, 1);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    draw({ ...run, side: run.side === 'back' ? 'front' : 'back' });
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthFunc(gl.LEQUAL);
    gl.uniform1f(backs, 0);
  };
  // The models have `time` together, and none more than `each`.
  const until = performance.now() + time;
  let last = until;
  const late = () => performance.now() > last;
  const boxOf = ({ positions }, box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]) => {
    for (let i = 0; i < positions.length; i++) {
      if (positions[i] < box[i % 3]) box[i % 3] = positions[i];
      if (positions[i] > box[(i % 3) + 3]) box[(i % 3) + 3] = positions[i];
    }
    return box;
  };
  const roundOf = box => ({
    centre: [0, 1, 2].map(k => (box[k] + box[k + 3]) / 2),
    radius: Math.max(1e-6, Math.hypot(...[0, 1, 2].map(k => box[k + 3] - box[k])) / 2)
  });

  /** What the sides of one model show of its parts. */
  const seenOf = ({ slotId, looks }) => {
    const model = (window.__wingModelSheetData || []).find(kept => kept.slotId === slotId && !kept.file);
    if (!model) return null;
    const whole = roundOf(model.parts.reduce((box, part) => boxOf(part, box), undefined));

    // The parts that hide what is behind them in one run of corners for each way they are cut by side, then each clear
    // part looked for in a run of its own.
    const wanted = new Set(looks.map(({ part }) => part));
    const starts = [];
    const runs = [];
    const solid = model.parts.map((part, at) => ({ part, at })).filter(({ part }) => !part.clear);
    for (const side of ['front', 'back', 'double'])
      runs.push({ side, solid: true, parts: solid.filter(({ part }) => (part.side || 'front') === side) });
    for (const at of wanted)
      if (model.parts[at]?.clear)
        runs.push({ side: model.parts[at].side || 'front', at, parts: [{ part: model.parts[at], at }] });
    const total = runs.reduce((sum, run) => sum + run.parts.reduce((s, { part }) => s + part.positions.length, 0), 0);
    const places = new Float32Array(total);
    const paints = new Uint8Array((total / 3) * 4);
    let row = 0;
    for (const run of runs) {
      run.from = row;
      for (const { part, at } of run.parts) {
        starts[at] = row;
        places.set(part.positions, row * 3);
        // The number of the part, from 1, in three bytes; a part no one asked for is black, as the ground is.
        const id = wanted.has(at) ? at + 1 : 0;
        for (let i = 0; i < part.positions.length / 3; i++, row++)
          paints.set([id & 255, (id >> 8) & 255, (id >> 16) & 255, 255], row * 4);
      }
      run.count = row - run.from;
    }
    for (const [slot, data, width, type, share] of [
      [0, places, 3, gl.FLOAT, false],
      [1, paints, 4, gl.UNSIGNED_BYTE, true]
    ]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[slot]);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, width, type, share, 0, 0);
    }
    // The parts are numbered from 1, as 0 is the ground; the numbers of their backs follow those of all parts.
    const numbers = model.parts.length + 1;
    const tally = new Uint32Array(numbers * 2);
    /** Sets the camera the whole model's distance from it, one of the ways, looking at a ball that fills the picture. */
    const aim = ([turn, rise], { centre, radius }) => {
      const back = [Math.sin(turn) * Math.cos(rise), Math.sin(rise), Math.cos(turn) * Math.cos(rise)];
      const right = [Math.cos(turn), 0, -Math.sin(turn)];
      const up = [
        back[1] * right[2] - back[2] * right[1],
        back[2] * right[0] - back[0] * right[2],
        back[0] * right[1] - back[1] * right[0]
      ];
      const distance = whole.radius * 3.6;
      const eye = back.map((v, k) => whole.centre[k] + v * distance);
      // The camera stays where it saw the whole model and turns to the ball, as an eye does to a detail.
      const to = centre.map((v, k) => v - eye[k]);
      const along = axis => to[0] * axis[0] + to[1] * axis[1] + to[2] * axis[2];
      const ahead = -along(back);
      const reach = Math.max(1e-6, (radius * 1.08) / ahead);
      const [sx, sy] = [along(right) / ahead, along(up) / ahead];
      const [n, f] = [distance - whole.radius * 1.05, distance + whole.radius * 1.05];
      const m = new Float32Array(16);
      const rows = [
        right.map((v, k) => (v + sx * back[k]) / reach),
        up.map((v, k) => (v + sy * back[k]) / reach),
        back.map(v => (-(f + n) / (f - n)) * v),
        back.map(v => -v)
      ];
      rows.forEach((axis, r) => {
        for (let k = 0; k < 3; k++) m[k * 4 + r] = axis[k];
        m[12 + r] = -(axis[0] * eye[0] + axis[1] * eye[1] + axis[2] * eye[2]);
      });
      m[14] -= (2 * f * n) / (f - n);
      gl.uniformMatrix4fv(view, false, m);
    };
    const solids = runs.filter(run => run.solid);
    /** One part as a run of its own. */
    const alone = ({ part: at }) => {
      const { side = 'front', positions } = model.parts[at];
      return { side, from: starts[at], count: positions.length / 3 };
    };
    /**
     * Draws `runs` and the backs of `turned` from one of the ways, `edge` across, and keeps in `most` the most pixels
     * each part has shown so far, by its number, and after them those of its backs. The picture's own are in `tally`.
     */
    const look = (most, way, ball, edge, runs, turned = []) => {
      gl.viewport(0, 0, edge, edge);
      aim(way, ball);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      runs.forEach(draw);
      turned.forEach(drawBacks);
      gl.readPixels(0, 0, edge, edge, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      tally.fill(0);
      for (let i = 0; i < edge * edge; i++) tally[(ids[i] & 0xffffff) + (ids[i] >>> 24 ? 0 : numbers)]++;
      for (let i = 0; i < tally.length; i++) if (tally[i] > most[i]) most[i] = tally[i];
    };

    const [high, low] = [new Uint32Array(tally.length), new Uint32Array(tally.length)];
    const higher = ways.filter(([, rise]) => rise > 0);
    const lower = ways.filter(([, rise]) => rise <= 0);
    const lookAll = (way, edge, runs, turned) => look(way[1] > 0 ? high : low, way, whole, edge, runs, turned);
    const above = ({ part }) => high[part + 1];
    const front = ({ part }) => Math.max(high[part + 1], low[part + 1]);
    const back = ({ part }) => high[part + 1 + numbers];
    const isClear = ({ part }) => model.parts[part].clear;

    // One of several alike, as a rivet of a row that a strap crosses, and what another pose may bring out are no fault
    // where several parts cover them.
    const names = new Set();
    const excused = ({ name, outer }) => !outer && (model.moves || names.has(name));
    const missing = among => {
      for (const one of among) if (above(one) > faint) names.add(one.name);
      return among.filter(one => above(one) <= faint && !excused(one));
    };

    // The whole model with the backs of all its parts, then without them, until every part has shown from above. The
    // clear ones that have not are in a picture of their own, as they hide nothing.
    for (const way of ways.slice(0, 9)) if (!late()) lookAll(way, first, solids, solids);
    const reversed = looks.filter(one => back(one) > sliver && back(one) > above(one) * 3);
    let left = missing(looks);
    let looked = 0;
    while (looked < (left.length ? ways.length : reversed.length ? sides : 0) && !late()) {
      const way = ways[looked++];
      if (looked > sides && way[1] <= 0 && left.every(one => front(one) > faint)) continue;
      lookAll(way, size, solids);
      const clear = left.filter(isClear);
      if (clear.length) lookAll(way, size, [...solids, ...clear.map(alone)]);
      left = missing(left);
    }
    const doubtful = late() ? [] : [...new Set([...reversed, ...left])];
    // Backs are looked for from above only: from below, a cape that straw covers shows its open inside, and is no fault.
    const around = higher.slice(0, 17);
    for (const way of doubtful.length ? around : []) if (!late()) lookAll(way, size, solids, doubtful.map(alone));
    const out = {};
    for (const one of looks) if (above(one) > faint) out[one.part] = 'front';

    for (const one of doubtful) {
      const { part, name, outer } = one;
      const ball = roundOf(boxOf(model.parts[part]));
      const own = [alone(one)];
      const among = isClear(one) ? [...solids, ...own] : solids;
      /** The most pixels of it close up from any of `ways`, until more than `enough` have shown. */
      const close = (ways, enough, runs) => {
        const found = new Uint32Array(tally.length);
        for (const way of ways) if (found[part + 1] <= enough && !late()) look(found, way, ball, near, runs);
        return found[part + 1];
      };
      /** The pixels of its backs in all the pictures from above together. */
      const backsIn = runs => {
        let sum = 0;
        for (const way of late() ? [] : around) {
          look([], way, ball, near, runs, own);
          sum += tally[part + 1 + numbers];
        }
        return sum;
      };
      let told = 'back';
      // What is turned the wrong way shows an edge of its front at most, and its backs from all about. Through the neck
      // of a shell or the opening of a sleeve, what lies under it shows its backs as well, but from a few sides alone.
      // As they were made, no part of 278 models showed less than a third of what its backs did.
      const turned = back(one) > faint && back(one) > front(one) * 5;
      if (!turned || backsIn(among) < backsIn([]) / 2) {
        if (above(one) > faint || excused(one)) continue;
        const full = close(ways.slice(0, sides), Infinity, own);
        // A wire is seldom wider than a pixel even here: it is held to a share of what it shows with nothing before it.
        const enough = Math.min(sliver, full / 4);
        const over = close(higher, enough, among);
        const edge = Math.max(enough, full / 8);
        const under = over > enough ? 0 : close(lower, edge, among);
        // Triangles without an area show nowhere, whatever covers them.
        if (!full && !outer) continue;
        if (over > enough) names.add(name);
        told = over > enough || under > edge ? 'front' : under > enough ? 'edge' : 'none';
      }
      if (late()) break;
      out[part] = told;
    }
    for (const one of left) if (/none|edge/.test(out[one.part]) && excused(one)) delete out[one.part];
    return out;
  };
  // One context serves all models: where there is no graphics card, making one takes longer than looking.
  const seen = asked.map(one => {
    if (performance.now() > until || gl.isContextLost()) return null;
    last = Math.min(until, performance.now() + each);
    const out = seenOf(one);
    return gl.isContextLost() || gl.getError() ? null : out;
  });
  none();
  return seen;
}

/**
 * Runs in the page: loads once more, for `readStandIns` to read, the file of each 3D slot whose model stands in the game
 * now, as the game keeps no hold on it for Wing. Resolves with why any of them was not loaded, by slot.
 */
export async function loadModelFiles({ limit = 8, time = 15000 } = {}) {
  const controller = window.__wingController;
  const reasons = {};
  if (typeof controller?.getModelStatus !== 'function') return reasons;
  const { ready = [], pending = [] } = controller.getModelStatus();
  const files = (window.__wingModelSheetFiles ??= []);
  const load = controller.runtime?.loadGltf;
  const slots = controller.wing?.slots || {};
  for (const id of pending) reasons[id] = 'its file had not loaded';
  const until = performance.now() + time;
  const shown = controller.getSlotModels();
  for (const id of ready) {
    if (files.some(file => file.slotId === id)) continue;
    const left = until - performance.now();
    if (!load || !slots[id] || files.length >= limit || left <= 0) {
      reasons[id] = left <= 0 ? 'there was no time left to load its file' : `Wing reads ${limit} model files`;
      continue;
    }
    let timer;
    try {
      const late = new Promise((_, refuse) => {
        timer = setTimeout(() => refuse(new Error('it took too long to load')), left);
      });
      const { scene } = await Promise.race([load(slots[id]), late]);
      // The things of a kind each have a slot of their own and show the file of their kind's.
      const count = shown.reduce((sum, model) => sum + (model.source === id ? model.count : 0), 0);
      files.push({ slotId: id, thing: scene, count, file: true });
    } catch (error) {
      reasons[id] = `its file could not be read: ${String(error?.message || error).split('\n')[0]}`;
    } finally {
      clearTimeout(timer);
    }
  }
  return reasons;
}

/**
 * Runs in the page: draws the models `readStandIns` kept, those named in `order`, each from four sides on a ground at
 * its y = 0 (the front, the front right from above, the right, the back left from above), with its name and how many
 * problems it has. A model is drawn as the game draws it, its own geometry in its own materials, in a light of no
 * colour that metal and glass have something to show of; where that cannot be drawn, in the colours of its corners.
 * The model `large` is also drawn alone, `largeSize` across. Returns the pictures as PNG data URLs, the sheet an empty
 * string when there is nothing to draw, and why any model was drawn in its corners' colours.
 */
export async function drawModelSheet({
  order,
  problems = {},
  labels = {},
  cell = 200,
  columns = 3,
  views = 0,
  viewsOf = 8,
  large = null,
  largeSize = 960,
  engine = '/vendor/egret/egret3d.mjs'
}) {
  const kept = window.__wingModelSheetData || [];
  const kit = globalThis.__wingModelKit;
  const models = order.map(id => kept.find(model => model.slotId === id)).filter(Boolean);
  if (!models.length) return { sheet: '', views: {}, painted: [], large: '', plain: {} };
  const viewed = {};
  const painted = [];
  const plain = {};
  let alone = '';
  const E = await import(engine);
  const view = document.createElement('canvas');
  view.width = cell;
  view.height = cell;
  const renderer = E.createWebGL2Renderer3D({
    canvas: view,
    antialias: true,
    preserveDrawingBuffer: true,
    shadows: false
  });
  renderer.setSize(cell, cell);
  // Pale above and darker below, with no hue: a metal shows what stands round it, and with nothing there it is black.
  let around = null;
  try {
    around = E.createGradientCubeTexture3D([214, 217, 222], [246, 246, 246], [84, 82, 80], 32);
  } catch {}
  const label = 26;
  columns = Math.max(1, Math.min(columns, models.length));
  const rows = Math.ceil(models.length / columns);
  const sheet = document.createElement('canvas');
  sheet.width = columns * cell * 2;
  sheet.height = rows * (cell * 2 + label);
  const pen = sheet.getContext('2d');
  pen.fillStyle = '#2b3138';
  pen.fillRect(0, 0, sheet.width, sheet.height);
  const small = document.createElement('canvas');
  small.width = small.height = 64;
  const measure = small.getContext('2d', { willReadFrequently: true });
  const angles = [
    [0, 0.12],
    [Math.PI / 4, 0.45],
    [Math.PI / 2, 0.12],
    [Math.PI * 1.25, 0.45]
  ];

  /**
   * The copy of the stand-in, ready to draw: what the game has let go of since is made anew from its arrays, which it
   * still holds. A picture let go of has none, and the model is then drawn by its corners.
   */
  const ownOf = (model, made) => {
    const copy = model.sheet;
    if (!copy) throw new Error("the game's objects cannot be copied");
    const fresh = new Map();
    const alive = (resource, make) => {
      if (!resource?.isDisposed) return resource;
      if (!fresh.has(resource)) {
        fresh.set(resource, make(resource));
        made.push(fresh.get(resource));
      }
      return fresh.get(resource);
    };
    copy.traverse(node => {
      if (!node.geometry || !node.material) return;
      const geometry = alive(node.geometry, old => {
        const geometry = new E.Geometry3D();
        geometry.topology = old.topology;
        for (const [name, attribute] of old.attributes) geometry.setAttribute(name, attribute);
        if (old.index) geometry.setIndex(old.index.data);
        for (const { start, count, materialIndex } of old.groups) geometry.addGroup(start, count, materialIndex);
        if (old.morphTargets.length) geometry.setMorphTargets(old.morphTargets);
        return geometry;
      });
      if (geometry !== node.geometry) node.geometry = geometry;
      const revive = material => {
        for (const value of Object.values(material))
          if (value?.isDisposed) throw new Error('the game has let go of a picture of it');
        return alive(material, old => old.clone());
      };
      node.material = Array.isArray(node.material) ? node.material.map(revive) : revive(node.material);
      node.frustumCulled = false;
    });
    return copy;
  };

  /** The model by its corners: every part as `readStandIns` read it, in the colours and finish the kit or mesh gave. */
  const plainOf = (model, made) => {
    const group = new E.Object3D();
    const textures = new Map();
    // A kind its game painted from a model sheet is drawn painted, as the game draws it: what neither glows nor is
    // held lies on the sheet's picture, its colour taken from there and its light, darker at its foot, kept.
    const paintOf = kind => {
      const painting = kind?.painting;
      if (!painting?.atlas?.data || typeof painting.uvs !== 'function') return null;
      if (!textures.has(kind)) {
        let texture = null;
        try {
          const { width, height, data } = painting.atlas;
          texture = new E.Texture3D({ width, height, data }, { colorSpace: 'srgb', mipmaps: true, anisotropy: 4 });
          made.push(texture);
        } catch {}
        textures.set(kind, texture);
      }
      return textures.get(kind);
    };
    for (const part of model.parts) {
      // A kit model's part takes the light as its material does, as it is drawn in the game.
      const surface = part.surface || {};
      const lit = {
        vertexColors: true,
        roughness: Number.isFinite(surface.roughness) ? surface.roughness : 0.8,
        metallic: Number.isFinite(surface.metallic) ? surface.metallic : 0,
        side: part.side || 'front'
      };
      const kind = part.kit ? kit?.kinds?.get?.(part.kind) : undefined;
      const texture = part.glow || part.held ? null : paintOf(kind);
      let uvs = null;
      try {
        uvs = texture ? kind.painting.uvs(kind.parts[part.kitPart].positions) : null;
      } catch {}
      const mesh = { positions: part.positions, ...(part.normals ? { normals: part.normals } : {}) };
      let geometry;
      let material;
      if (uvs && uvs.length === (part.positions.length / 3) * 2) {
        // The kit shades a part's colour, in linear light, darker towards its foot: the colour divided out of its
        // corners leaves the light alone, which the painted part keeps.
        const linear = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        const colour = Number.isInteger(part.color) ? part.color : 0xffffff;
        const base = Math.max(...[16, 8, 0].map(shift => linear(((colour >> shift) & 255) / 255)));
        const colors = [];
        for (let i = 0; i < part.colors.length; i += 3) {
          const shown = Math.max(part.colors[i], part.colors[i + 1], part.colors[i + 2]);
          const light = base > 0.02 ? Math.min(1, shown / base) : 1;
          colors.push(light, light, light);
        }
        geometry = E.createGeometry3D({ ...mesh, colors, uvs });
        material = E.createStandardMaterial3D({ ...lit, map: texture });
      } else {
        geometry = E.createGeometry3D({ ...mesh, colors: part.colors });
        material = part.glow
          ? E.createUnlitMaterial3D({ vertexColors: true, side: lit.side })
          : E.createStandardMaterial3D(lit);
      }
      made.push(geometry, material);
      group.addChild(new E.Mesh3D(geometry, material));
    }
    return group;
  };

  for (const [at, model] of models.entries()) {
    const scene = new E.Scene3D();
    const made = [];
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const { positions } of model.parts)
      for (let i = 0; i < positions.length; i++) {
        if (positions[i] < min[i % 3]) min[i % 3] = positions[i];
        if (positions[i] > max[i % 3]) max[i % 3] = positions[i];
      }
    const isPainted = (model.kinds || []).some(name => kit?.kinds?.get?.(name)?.painting?.atlas);
    if (isPainted) painted.push(model.slotId);
    const centre = [0, 1, 2].map(k => (min[k] + max[k]) / 2);
    const radius = Math.max(1e-3, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
    const floorGeometry = E.createPlaneGeometry3D({ width: radius * 4, height: radius * 4 });
    const floorMaterial = E.createStandardMaterial3D({ color: 0x6f7a72, roughness: 1 });
    made.push(floorGeometry, floorMaterial);
    const floor = new E.Mesh3D(floorGeometry, floorMaterial);
    floor.setRotation(-Math.PI / 2, 0, 0);
    floor.setPosition(centre[0], -radius * 0.001, centre[2]);
    scene.addChild(floor);
    if (around) {
      scene.environment = around;
      scene.environmentIntensity = 0.75;
    }
    scene.addChild(
      E.createHemisphereLight3D({ color: 0xffffff, groundColor: 0x8a8780, intensity: around ? 0.25 : 0.9 })
    );
    const sun = E.createDirectionalLight3D({ color: 0xffffff, intensity: 2.2 });
    sun.setPosition(centre[0] + radius * 3, centre[1] + radius * 5, centre[2] + radius * 4);
    sun.lookAt(centre[0], centre[1], centre[2]);
    scene.addChild(sun);
    const fov = 35;
    const camera = E.createPerspectiveCamera3D({ fov, aspect: 1, near: radius / 50, far: radius * 50 });
    scene.addChild(camera);
    /** How near a camera may stand on each of these sides and still see every corner of the model, with some room. */
    const nearest = sides => {
      const slope = Math.tan(((fov / 2) * Math.PI) / 180) * 0.93;
      let distance = radius / 10;
      for (const [turn, rise] of sides) {
        const [s, c, sr, cr] = [Math.sin(turn), Math.cos(turn), Math.sin(rise), Math.cos(rise)];
        for (const { positions } of model.parts)
          for (let i = 0; i < positions.length; i += 3) {
            const x = positions[i] - centre[0];
            const y = positions[i + 1] - centre[1];
            const z = positions[i + 2] - centre[2];
            const wide = Math.max(Math.abs(x * c - z * s), Math.abs(y * cr - (x * s + z * c) * sr));
            const needed = wide / slope + y * sr + (x * s + z * c) * cr;
            if (needed > distance) distance = needed;
          }
      }
      return distance;
    };
    const shoot = ([turn, rise], distance) => {
      camera.setPosition(
        centre[0] + Math.sin(turn) * Math.cos(rise) * distance,
        centre[1] + Math.sin(rise) * distance,
        centre[2] + Math.cos(turn) * Math.cos(rise) * distance
      );
      camera.lookAt(centre[0], centre[1], centre[2]);
      renderer.render(scene, camera);
    };
    const ground = shown => {
      floor.visible = shown;
      scene.background = shown ? [0.55, 0.6, 0.66] : [0.94, 0.94, 0.94];
    };
    // The four sides of the sheet at one distance, so that they show the model at one size.
    const away = nearest(angles);
    /** How much of its picture a model covers from the front right, before a colour few models have. */
    const covers = () => {
      floor.visible = false;
      scene.background = [1, 0, 1];
      shoot(angles[1], away);
      measure.drawImage(view, 0, 0, 64, 64);
      const { data } = measure.getImageData(0, 0, 64, 64);
      let covered = 0;
      for (let i = 0; i < data.length; i += 4)
        if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) > 6)
          covered++;
      return covered;
    };
    const byCorners = plainOf(model, made);
    scene.addChild(byCorners);
    let own = null;
    try {
      own = ownOf(model, made);
      const expected = covers();
      byCorners.visible = false;
      scene.addChild(own);
      // A material of the game's that fails here may draw nothing without saying so.
      if (covers() < expected * 0.5) throw new Error('its own materials drew nothing here');
    } catch (error) {
      plain[model.slotId] = String(error?.message || error).split('\n')[0];
      if (own?.parent) scene.removeChild(own);
      byCorners.visible = true;
    }
    const x0 = (at % columns) * cell * 2;
    const y0 = Math.floor(at / columns) * (cell * 2 + label);
    ground(true);
    for (const [index, side] of angles.entries()) {
      shoot(side, away);
      pen.drawImage(view, x0 + (index % 2) * cell, y0 + label + Math.floor(index / 2) * cell, cell, cell);
    }
    if (model.slotId === large) {
      renderer.setSize(largeSize, largeSize);
      const side = [Math.PI / 5, 0.28];
      shoot(side, nearest([side]));
      alone = view.toDataURL('image/png');
      renderer.setSize(cell, cell);
    }
    // Its front and its back alone, larger, on a plain ground: what a 3D service can make a finished model from.
    if (views > 0 && at < viewsOf) {
      renderer.setSize(views, views);
      ground(false);
      const sides = [0, Math.PI].map(turn => [turn, 0.1]);
      viewed[model.slotId] = sides.map(side => {
        shoot(side, nearest(sides));
        return view.toDataURL('image/png');
      });
      renderer.setSize(cell, cell);
    }
    if (own?.parent) scene.removeChild(own);
    for (const resource of made) resource.dispose?.();
    const count = problems[model.slotId] || 0;
    pen.fillStyle = count ? '#ff6b6b' : '#e8edf2';
    pen.font = 'bold 15px sans-serif';
    pen.textBaseline = 'middle';
    pen.fillText(
      `${labels[model.slotId] || model.slotId}${isPainted ? ' · painted' : ''}${count ? ` · ${count} problem${count > 1 ? 's' : ''}` : ''}`,
      x0 + 8,
      y0 + label / 2
    );
  }
  around?.dispose?.();
  renderer.dispose?.();
  return { sheet: sheet.toDataURL('image/png'), views: viewed, painted, large: alone, plain };
}

/** The colours a picture's palette is cut into, and the least share of the picture one must cover to be kept. */
const PALETTE = 8;
const PALETTE_SHARE = 0.02;
/**
 * How far a model's colour may be from every colour of the style picture before Wing names it, in CIELAB with
 * lightness counting half: a picture's light moves its colours' lightness more than their hue.
 */
const OFF_STYLE = 24;
/** The model colours named against the style picture, at most. */
const OFF_STYLE_SHOWN = 6;

const rgbOf = hex => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const hexOf = rgb => rgb.reduce((hex, value) => hex * 256 + Math.max(0, Math.min(255, Math.round(value))), 0);
/** A colour as code writes it, 0xRRGGBB. */
export const colourName = hex => '0x' + hex.toString(16).padStart(6, '0');

/** A colour of 0 to 255 a channel in CIELAB, under daylight (D65). */
function labOf([r, g, b]) {
  const linear = value => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  const f = t => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const labDistance = (p, q) => Math.hypot((p[0] - q[0]) / 2, p[1] - q[1], p[2] - q[2]);

/** How far apart two colours, 0xRRGGBB, look: CIELAB with lightness counting half. */
export function colourDistance(a, b) {
  return labDistance(labOf(rgbOf(a)), labOf(rgbOf(b)));
}

/**
 * The palette of a picture from its pixels (`rgb`, r, g, b of 0 to 255 in a row): its colours by k-means in CIELAB,
 * started from the colours farthest apart, each with the share of the picture it covers, the most first. The same
 * pixels give the same palette.
 */
export function paletteOf(rgb, { colours = PALETTE } = {}) {
  const pixels = [];
  const step = Math.max(1, Math.floor(rgb.length / 3 / 6000));
  for (let i = 0; i + 2 < rgb.length; i += 3 * step) {
    const colour = [rgb[i], rgb[i + 1], rgb[i + 2]];
    pixels.push({ rgb: colour, lab: labOf(colour) });
  }
  if (!pixels.length) return [];
  const mean = [0, 1, 2].map(k => pixels.reduce((sum, pixel) => sum + pixel.lab[k], 0) / pixels.length);
  const centres = [mean];
  while (centres.length < Math.min(colours, pixels.length)) {
    let far = null;
    let farthest = -1;
    for (const pixel of pixels) {
      const near = Math.min(...centres.map(centre => labDistance(pixel.lab, centre)));
      if (near > farthest) [far, farthest] = [pixel, near];
    }
    if (!far || farthest <= 0) break;
    centres.push([...far.lab]);
  }
  let groups = [];
  for (let round = 0; round < 12; round++) {
    groups = centres.map(() => ({ lab: [0, 0, 0], rgb: [0, 0, 0], count: 0 }));
    for (const pixel of pixels) {
      let best = 0;
      for (let c = 1; c < centres.length; c++)
        if (labDistance(pixel.lab, centres[c]) < labDistance(pixel.lab, centres[best])) best = c;
      const group = groups[best];
      group.count++;
      for (let k = 0; k < 3; k++) {
        group.lab[k] += pixel.lab[k];
        group.rgb[k] += pixel.rgb[k];
      }
    }
    for (const [c, group] of groups.entries())
      if (group.count) centres[c] = group.lab.map(value => value / group.count);
  }
  return groups
    .filter(group => group.count / pixels.length >= PALETTE_SHARE)
    .map(group => ({
      color: hexOf(group.rgb.map(value => value / group.count)),
      share: round(group.count / pixels.length)
    }))
    .sort((a, b) => b.share - a.share);
}

/** The area of a part's triangles, from its corners as x, y, z in a row. */
function areaOf(positions) {
  let area = 0;
  for (let i = 0; i + 8 < positions.length; i += 9) {
    const u = [
      positions[i + 3] - positions[i],
      positions[i + 4] - positions[i + 1],
      positions[i + 5] - positions[i + 2]
    ];
    const v = [
      positions[i + 6] - positions[i],
      positions[i + 7] - positions[i + 1],
      positions[i + 8] - positions[i + 2]
    ];
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return area;
}

/**
 * A part's colour, 0xRRGGBB: the kit's own, or the mean of its corners' colours (linear, 0 to 1) as sRGB. Null for one
 * coloured by a picture or a shader, which its corners do not tell.
 */
function colourOfPart(part) {
  if (Number.isInteger(part.color)) return part.color;
  if (part.mapped) return null;
  const colors = part.colors || [];
  if (colors.length < 3) return null;
  const sum = [0, 0, 0];
  for (let i = 0; i + 2 < colors.length; i += 3) for (let k = 0; k < 3; k++) sum[k] += colors[i + k];
  const corners = Math.floor(colors.length / 3);
  const srgb = value => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055) * 255;
  return hexOf(sum.map(value => srgb(Math.max(0, Math.min(1, value / corners)))));
}

/**
 * The colours of the models (as `readStandIns` reads them) farthest from every colour of the style picture's
 * `palette`, those that cover the most of the models first: each with the nearest colour there, how far it is, and
 * the parts and the models that have it. Nothing when every colour is near one of the picture's.
 */
export function offStyle(models, palette, { limit = OFF_STYLE_SHOWN } = {}) {
  if (!palette?.length) return [];
  const colours = new Map();
  for (const model of models || [])
    for (const part of model.parts || []) {
      const colour = colourOfPart(part);
      if (colour === null) continue;
      const entry = colours.get(colour) || { color: colour, area: 0, parts: new Set(), models: new Set() };
      entry.area += areaOf(part.positions || []);
      entry.parts.add(String(part.name || 'mesh'));
      entry.models.add(String(model.slotId));
      colours.set(colour, entry);
    }
  const found = [];
  for (const entry of colours.values()) {
    let nearest = palette[0].color;
    for (const { color } of palette)
      if (colourDistance(entry.color, color) < colourDistance(entry.color, nearest)) nearest = color;
    const distance = colourDistance(entry.color, nearest);
    if (distance > OFF_STYLE)
      found.push({
        color: entry.color,
        nearest,
        distance: round(distance),
        area: entry.area,
        parts: [...entry.parts],
        models: [...entry.models]
      });
  }
  return found
    .sort((a, b) => b.area * b.distance - a.area * a.distance)
    .slice(0, limit)
    .map(({ area, ...entry }) => entry);
}

/** Runs in the page: the pixels of the picture at `url`, at most `size` across, as r, g, b in a row; null unread. */
export async function samplePicture({ url, size = 96 }) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    return null;
  }
  const scale = Math.min(1, size / Math.max(1, image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  pen.drawImage(image, 0, 0, width, height);
  const data = pen.getImageData(0, 0, width, height).data;
  const rgb = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) rgb.push(data[i], data[i + 1], data[i + 2]);
  return rgb;
}

/**
 * Runs in the page: the style picture beside the game as it played, each with its palette under it, and the models'
 * colours farthest from the style picture beside the nearest there. Returns a PNG data URL.
 */
export async function drawStyleSheet({
  style,
  styleName = 'style',
  game,
  stylePalette = [],
  gamePalette = [],
  off = []
}) {
  const load = async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  };
  const [left, right] = await Promise.all([load(style), load(game)]);
  const half = 600;
  const pad = 12;
  const box = half - pad * 2;
  const fit = image => {
    const scale = Math.min(box / image.naturalWidth, 380 / image.naturalHeight);
    return [Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale)];
  };
  const [lw, lh] = fit(left);
  const [rw, rh] = fit(right);
  const picture = Math.max(lh, rh);
  const strip = 40;
  const pairs = off.length ? 34 + 44 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = half * 2;
  canvas.height = 30 + picture + pad + strip + 24 + pairs + pad;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#1d232b';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.textBaseline = 'middle';
  const hex = color => '#' + color.toString(16).padStart(6, '0');
  const label = (text, x, y) => {
    pen.fillStyle = '#e8edf2';
    pen.font = 'bold 15px sans-serif';
    pen.fillText(text, x, y);
  };
  const swatches = (palette, x, y) => {
    let at = x;
    for (const { color, share } of palette) {
      const width = Math.max(4, Math.round(box * share));
      pen.fillStyle = hex(color);
      pen.fillRect(at, y, Math.min(width, x + box - at), strip);
      at += width;
      if (at >= x + box) break;
    }
  };
  label(`the style picture, assets/${styleName}`, pad, 15);
  label('the game as it played', half + pad, 15);
  pen.drawImage(left, pad, 30, lw, lh);
  pen.drawImage(right, half + pad, 30, rw, rh);
  const stripAt = 30 + picture + pad;
  swatches(stylePalette, pad, stripAt);
  swatches(gamePalette, half + pad, stripAt);
  pen.fillStyle = '#9aa7b4';
  pen.font = '13px sans-serif';
  pen.fillText('its colours, by how much of it each covers', pad, stripAt + strip + 12);
  pen.fillText('its colours, by how much of it each covers', half + pad, stripAt + strip + 12);
  if (off.length) {
    const top = stripAt + strip + 24;
    label("models' colours far from the style picture  →  the nearest colour there", pad, top + 14);
    off.forEach(({ color, nearest }, index) => {
      const x = pad + index * 196;
      pen.fillStyle = hex(color);
      pen.fillRect(x, top + 30, 70, 36);
      pen.fillStyle = hex(nearest);
      pen.fillRect(x + 90, top + 30, 70, 36);
      pen.fillStyle = '#e8edf2';
      pen.font = '16px sans-serif';
      pen.fillText('→', x + 73, top + 48);
    });
  }
  return canvas.toDataURL('image/png');
}

/**
 * A picture as a data URL, which the page can draw: a PNG screenshot's bytes, or a file; null for a file that is
 * missing or not a picture.
 */
function pictureUrl(file) {
  if (Buffer.isBuffer(file)) return file.length ? `data:image/png;base64,${file.toString('base64')}` : null;
  const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
  const type = types[path.extname(file || '').toLowerCase()];
  if (!type || !fs.existsSync(file)) return null;
  return `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;
}

/**
 * Sets the game as it played (`played`, a screenshot) beside its style picture (`style`): writes `5-style.png` in
 * `outDir` and returns its shot, the two palettes and the models' colours farthest from the style picture.
 */
async function compareStyle(page, { read, style, played, outDir }) {
  const styleUrl = pictureUrl(style);
  const gameUrl = pictureUrl(played);
  if (!styleUrl || !gameUrl) return null;
  const stylePixels = await page.evaluate(samplePicture, { url: styleUrl });
  const gamePixels = await page.evaluate(samplePicture, { url: gameUrl });
  if (!stylePixels?.length || !gamePixels?.length) return null;
  const stylePalette = paletteOf(stylePixels);
  const gamePalette = paletteOf(gamePixels);
  const off = offStyle(read, stylePalette);
  const drawn = await page.evaluate(drawStyleSheet, {
    style: styleUrl,
    styleName: path.basename(style),
    game: gameUrl,
    stylePalette,
    gamePalette,
    off
  });
  const file = path.join(outDir, '5-style.png');
  fs.writeFileSync(file, Buffer.from(drawn.slice(drawn.indexOf(',') + 1), 'base64'));
  return {
    stylePalette,
    gamePalette,
    off,
    shot: {
      name: '5-style.png',
      label: '风格',
      says: `the style picture, ${path.basename(style)}, beside the game as it played, when the most things of its models stood on its stage, each with its colours under it${off.length ? ", and the models' colours farthest from the style picture beside the nearest colour there" : ''}`,
      file
    }
  };
}

/** The sides a model sheet draws, left to right. */
export const SHEET_SIDES = ['front', 'side', 'back'];
/** The picture of a playtest that lays each model on its sheet. */
export const SHEET_PICTURE = '7-sheets.png';
/** The bands of height a model is compared with its sheet in. */
const SHEET_BANDS = 16;
/** A model and its sheet that overlap this much from every side, with no band far off, are not named. */
const SHEET_OVERLAP = 0.8;
/** How much wider or narrower than its sheet a band of a model may be before it is named. */
const SHEET_WIDE = 1.25;
const SHEET_NARROW = 0.8;

/**
 * Runs in the page: each kit model of `order` that its game painted from a model sheet, drawn as a silhouette from
 * the front, the left side and the back (what it holds left out), each as many pixels tall as the sheet's figure, with
 * the sheet's figure, both as runs of their rows. A sheet the kit could not read is told by its error.
 */
export async function readSheets({ order, engine = '/vendor/egret/egret3d.mjs' }) {
  const kit = globalThis.__wingModelKit;
  const kept = window.__wingModelSheetData || [];
  const runs = mask => {
    const out = [];
    let value = 0;
    let count = 0;
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] === value) count++;
      else {
        out.push(count);
        value = mask[i];
        count = 1;
      }
    }
    out.push(count);
    return out;
  };
  const across = (side, x, z) => (side === 'front' ? x : side === 'side' ? -z : -x);
  const wanted = order
    .map(slotId => kept.find(model => model.slotId === slotId))
    .filter(model => model?.kit && (kit?.kinds?.get?.(model.kit)?.sheet || kit?.kinds?.get?.(model.kit)?.sheetError));
  if (!wanted.length) return [];
  const E = await import(engine);
  const canvas = document.createElement('canvas');
  const renderer = E.createWebGL2Renderer3D({ canvas, antialias: false, preserveDrawingBuffer: true, shadows: false });
  const out = [];
  for (const model of wanted) {
    const entry = kit.kinds.get(model.kit);
    if (!entry.sheet) {
      out.push({ slotId: model.slotId, kit: model.kit, error: String(entry.sheetError) });
      continue;
    }
    const parts = entry.parts.filter(part => !part.held);
    const total = parts.reduce((sum, part) => sum + part.positions.length, 0);
    const positions = new Float32Array(total);
    let at = 0;
    for (const part of parts) {
      positions.set(part.positions, at);
      at += part.positions.length;
    }
    const scene = new E.Scene3D();
    scene.background = [1, 1, 1];
    const geometry = E.createGeometry3D({ positions });
    const material = E.createUnlitMaterial3D({ color: 0x000000, side: 'double' });
    scene.addChild(new E.Mesh3D(geometry, material));
    const sides = {};
    for (const side of ['front', 'side', 'back']) {
      const view = entry.sheet.views[side];
      let a0 = Infinity;
      let a1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      let reach = 0;
      for (let i = 0; i < positions.length; i += 3) {
        const a = across(side, positions[i], positions[i + 2]);
        a0 = Math.min(a0, a);
        a1 = Math.max(a1, a);
        y0 = Math.min(y0, positions[i + 1]);
        y1 = Math.max(y1, positions[i + 1]);
        reach = Math.max(reach, Math.abs(positions[i]), Math.abs(positions[i + 1]), Math.abs(positions[i + 2]));
      }
      const height = view.box.y1 - view.box.y0 + 1;
      const width = Math.max(2, Math.round((height * (a1 - a0)) / Math.max(1e-9, y1 - y0)));
      renderer.setSize(width, height);
      const camera = E.createOrthographicCamera3D({
        height: y1 - y0,
        aspect: width / height,
        near: 0.01,
        far: reach * 40 + 10
      });
      scene.addChild(camera);
      const a = (a0 + a1) / 2;
      const y = (y0 + y1) / 2;
      const centre = side === 'front' ? [a, y, 0] : side === 'back' ? [-a, y, 0] : [0, y, -a];
      const eye = side === 'front' ? [0, 0, 1] : side === 'back' ? [0, 0, -1] : [1, 0, 0];
      const distance = reach * 20 + 5;
      camera.setPosition(centre[0] + eye[0] * distance, centre[1], centre[2] + eye[2] * distance);
      camera.lookAt(centre[0], centre[1], centre[2]);
      renderer.render(scene, camera);
      scene.removeChild(camera);
      const copy = document.createElement('canvas');
      copy.width = width;
      copy.height = height;
      const pen = copy.getContext('2d', { willReadFrequently: true });
      pen.drawImage(canvas, 0, 0);
      const pixels = pen.getImageData(0, 0, width, height).data;
      const silhouette = new Uint8Array(width * height);
      for (let i = 0; i < silhouette.length; i++) silhouette[i] = pixels[i * 4] < 128 ? 1 : 0;
      const bw = view.box.x1 - view.box.x0 + 1;
      const figure = new Uint8Array(bw * height);
      for (let row = 0; row < height; row++)
        for (let col = 0; col < bw; col++)
          figure[row * bw + col] = view.mask[(row + view.box.y0) * view.width + col + view.box.x0];
      sides[side] = {
        sheet: { width: bw, height, runs: runs(figure) },
        model: { width, height, runs: runs(silhouette) },
        frame: { a0, a1, y0, y1 }
      };
    }
    geometry.dispose?.();
    material.dispose?.();
    // The sheet's figures cut from the picture itself, as PNG, for a 3D service to make the finished model from.
    const pictures = {};
    try {
      const size = entry.sheet.size;
      if (typeof entry.sheet.source === 'string' && entry.sheet.source !== 'pixels' && size) {
        const bitmap = await createImageBitmap(await (await fetch(entry.sheet.source)).blob());
        const scale = bitmap.width / size[0];
        for (const side of ['front', 'side', 'back']) {
          const view = entry.sheet.views[side];
          if (!Number.isFinite(view?.x)) continue;
          const cut = document.createElement('canvas');
          cut.width = Math.max(1, Math.round(view.width * scale));
          cut.height = Math.max(1, Math.round(view.height * scale));
          cut
            .getContext('2d')
            .drawImage(bitmap, view.x * scale, view.y * scale, cut.width, cut.height, 0, 0, cut.width, cut.height);
          pictures[side] = cut.toDataURL('image/png');
        }
        bitmap.close?.();
      }
    } catch {}
    out.push({ slotId: model.slotId, kit: model.kit, source: entry.sheet.source, sides, pictures });
  }
  renderer.dispose?.();
  return out;
}

/** The size of a figure's pose picture, its ground and its figure: grey on the light grey a model sheet is drawn on. */
const POSE_SIZE = [1280, 720];
const POSE_GROUND = [226, 226, 222];
const POSE_FIGURE = [120, 120, 126];
/** The figures whose pose is drawn after a playtest, at most. */
const POSES = 8;
/** The file a figure's pose is kept in, in the folder of its views. */
export const poseFile = slotId => `${viewName(slotId)}-pose.png`;

/**
 * Runs in the page: the pose of each kit model of `order`, as its model sheet is to draw it: the kind's parts, what it
 * holds left out, drawn flat from the front, the left side (facing the picture's left edge) and the back, side by side
 * as tall as each other with their soles on one line, in the `figure` colour on the `ground` of a picture `size` big.
 * The kind's own parts are drawn, in the space its sheet is laid on, whatever the game turns them to. Returns each as
 * a PNG data URL by slot.
 */
export async function drawPoses({ order, size, ground, figure, engine = '/vendor/egret/egret3d.mjs' }) {
  const kit = globalThis.__wingModelKit;
  const kept = window.__wingModelSheetData || [];
  const across = (side, x, z) => (side === 'front' ? x : side === 'side' ? -z : -x);
  const wanted = order
    .map(slotId => kept.find(model => model.slotId === slotId))
    .filter(model => model?.kit && kit?.kinds?.get?.(model.kit)?.parts?.length);
  if (!wanted.length) return {};
  const E = await import(engine);
  const canvas = document.createElement('canvas');
  const renderer = E.createWebGL2Renderer3D({ canvas, antialias: true, preserveDrawingBuffer: true, shadows: false });
  const [width, height] = size;
  const out = {};
  for (const model of wanted) {
    const parts = kit.kinds.get(model.kit).parts.filter(part => !part.held);
    const total = parts.reduce((sum, part) => sum + part.positions.length, 0);
    if (!total) continue;
    const positions = new Float32Array(total);
    let at = 0;
    for (const part of parts) {
      positions.set(part.positions, at);
      at += part.positions.length;
    }
    let y0 = Infinity;
    let y1 = -Infinity;
    let reach = 0;
    const span = { front: [Infinity, -Infinity], side: [Infinity, -Infinity], back: [Infinity, -Infinity] };
    for (let i = 0; i < positions.length; i += 3) {
      for (const side of ['front', 'side', 'back']) {
        const a = across(side, positions[i], positions[i + 2]);
        span[side][0] = Math.min(span[side][0], a);
        span[side][1] = Math.max(span[side][1], a);
      }
      y0 = Math.min(y0, positions[i + 1]);
      y1 = Math.max(y1, positions[i + 1]);
      reach = Math.max(reach, Math.abs(positions[i]), Math.abs(positions[i + 1]), Math.abs(positions[i + 2]));
    }
    // As tall as a sheet's figures, four fifths of the picture, unless the three side by side would not fit across.
    const widths = ['front', 'side', 'back'].map(side => span[side][1] - span[side][0]);
    const scale = Math.min((height * 0.8) / Math.max(1e-9, y1 - y0), (width * 0.84) / widths.reduce((s, w) => s + w));
    const gap = (width - widths.reduce((s, w) => s + w * scale, 0)) / 4;
    const tall = Math.max(2, Math.round((y1 - y0) * scale));
    const floor = Math.round(height * 0.9);
    const picture = document.createElement('canvas');
    picture.width = width;
    picture.height = height;
    const pen = picture.getContext('2d', { willReadFrequently: true });
    pen.fillStyle = `rgb(${ground.join(',')})`;
    pen.fillRect(0, 0, width, height);
    const scene = new E.Scene3D();
    scene.background = [1, 1, 1];
    const geometry = E.createGeometry3D({ positions });
    const material = E.createUnlitMaterial3D({ color: 0x000000, side: 'double' });
    scene.addChild(new E.Mesh3D(geometry, material));
    let left = gap;
    for (const side of ['front', 'side', 'back']) {
      const [a0, a1] = span[side];
      const wide = Math.max(2, Math.round((a1 - a0) * scale));
      renderer.setSize(wide, tall);
      const camera = E.createOrthographicCamera3D({
        height: y1 - y0,
        aspect: wide / tall,
        near: 0.01,
        far: reach * 40 + 10
      });
      scene.addChild(camera);
      const a = (a0 + a1) / 2;
      const y = (y0 + y1) / 2;
      const centre = side === 'front' ? [a, y, 0] : side === 'back' ? [-a, y, 0] : [0, y, -a];
      const eye = side === 'front' ? [0, 0, 1] : side === 'back' ? [0, 0, -1] : [1, 0, 0];
      const distance = reach * 20 + 5;
      camera.setPosition(centre[0] + eye[0] * distance, centre[1], centre[2] + eye[2] * distance);
      camera.lookAt(centre[0], centre[1], centre[2]);
      renderer.render(scene, camera);
      scene.removeChild(camera);
      // Black on white read as how much of each pixel the figure covers, laid on the ground in the figure's grey.
      const copy = document.createElement('canvas');
      copy.width = wide;
      copy.height = tall;
      const copier = copy.getContext('2d', { willReadFrequently: true });
      copier.drawImage(canvas, 0, 0);
      const seen = copier.getImageData(0, 0, wide, tall).data;
      const x0 = Math.round(left);
      const top = floor - tall;
      const laid = pen.getImageData(x0, top, wide, tall);
      for (let i = 0; i < wide * tall; i++) {
        const cover = 1 - seen[i * 4] / 255;
        for (let k = 0; k < 3; k++) laid.data[i * 4 + k] = Math.round(ground[k] + (figure[k] - ground[k]) * cover);
      }
      pen.putImageData(laid, x0, top);
      left += (a1 - a0) * scale + gap;
    }
    geometry.dispose?.();
    material.dispose?.();
    out[model.slotId] = picture.toDataURL('image/png');
  }
  renderer.dispose?.();
  return out;
}

/** A mask from the runs of its rows, as `readSheets` gives it: runs of 0 and of 1 in turn, from a run of 0. */
export function maskOfRuns({ width, height, runs }) {
  const mask = new Uint8Array(width * height);
  let at = 0;
  runs.forEach((count, index) => {
    if (index % 2) mask.fill(1, at, at + count);
    at += count;
  });
  return mask;
}

/** The median column of a mask's pixels. */
function medianColumn(mask, width, height) {
  const counts = new Float64Array(width);
  let total = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (mask[y * width + x]) {
        counts[x]++;
        total++;
      }
  let seen = 0;
  for (let x = 0; x < width; x++) {
    seen += counts[x];
    if (seen >= total / 2) return x;
  }
  return width / 2;
}

/** Landmarks of a figure's height, as rows from its top: its top, the widest row near it, the narrowest under that, and where its middle opens between the legs. */
function landmarks(mask, width, height) {
  const widths = Array.from({ length: height }, (_, y) => {
    let n = 0;
    for (let x = 0; x < width; x++) n += mask[y * width + x];
    return n;
  });
  let top = 0;
  while (top < height - 1 && !widths[top]) top++;
  let bottom = height - 1;
  while (bottom > top && !widths[bottom]) bottom--;
  const span = Math.max(1, bottom - top);
  let widest = top;
  for (let y = top; y <= top + Math.round(span * 0.22); y++) if (widths[y] > widths[widest]) widest = y;
  let narrowest = Math.min(bottom, widest + 2);
  for (let y = narrowest; y <= top + Math.round(span * 0.4); y++) if (widths[y] < widths[narrowest]) narrowest = y;
  // Where the legs part: from above the feet, the middle between the outer edges of the legs, followed up.
  const shin = bottom - Math.round(span * 0.12);
  let left = width;
  let right = -1;
  for (let x = 0; x < width; x++)
    if (mask[shin * width + x]) {
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  const middle = Math.round((left + right) / 2);
  const filled = y => {
    for (let x = middle - 1; x <= middle + 1; x++) if (x >= 0 && x < width && mask[y * width + x]) return true;
    return false;
  };
  let opening = shin;
  while (opening > top + span * 0.4 && !filled(opening)) opening--;
  const share = y => Math.round(((y - top) / span) * 100) / 100;
  return { widest: share(widest), narrowest: share(narrowest), opening: share(opening) };
}

/**
 * A model laid on its sheet from each side, as `readSheets` read them, with the model's `parts` (its own space) to
 * name what is at each height: how much they overlap (intersection over union), and in bands of height from the top
 * how wide the model is beside the sheet's figure, with the parts widest there. Also the grids, for the picture.
 */
export function compareSheet(read, parts = []) {
  const held = new Set(parts.filter(part => part.held).map(part => part.name));
  const shown = parts.filter(part => !held.has(part.name));
  const sides = {};
  let marks = null;
  for (const side of SHEET_SIDES) {
    const pair = read?.sides?.[side];
    if (!pair) continue;
    const sheet = maskOfRuns(pair.sheet);
    const model = maskOfRuns(pair.model);
    const height = pair.sheet.height;
    const W = 2 * Math.max(pair.sheet.width, pair.model.width) + 4;
    const sheetAt = Math.round(W / 2 - medianColumn(sheet, pair.sheet.width, height));
    const modelAt = Math.round(W / 2 - medianColumn(model, pair.model.width, pair.model.height));
    const grid = { width: W, height, sheet: new Uint8Array(W * height), model: new Uint8Array(W * height) };
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < pair.sheet.width; x++)
        if (sheet[y * pair.sheet.width + x]) grid.sheet[y * W + x + sheetAt] = 1;
      if (y < pair.model.height)
        for (let x = 0; x < pair.model.width; x++)
          if (model[y * pair.model.width + x]) grid.model[y * W + x + modelAt] = 1;
    }
    let both = 0;
    let either = 0;
    for (let i = 0; i < W * height; i++) {
      both += grid.sheet[i] & grid.model[i];
      either += grid.sheet[i] | grid.model[i];
    }
    const row = (mask, y) => {
      let n = 0;
      for (let x = 0; x < W; x++) n += mask[y * W + x];
      return n;
    };
    const { y0, y1 } = pair.frame;
    const across = (x, z) => (side === 'front' ? x : side === 'side' ? -z : -x);
    const bands = [];
    for (let b = 0; b < SHEET_BANDS; b++) {
      const r0 = Math.floor((b * height) / SHEET_BANDS);
      const r1 = Math.max(r0 + 1, Math.floor(((b + 1) * height) / SHEET_BANDS));
      let s = 0;
      let m = 0;
      for (let y = r0; y < r1; y++) {
        s += row(grid.sheet, y);
        m += row(grid.model, y);
      }
      // The parts the model holds at the band's middle height, widest first.
      const at = y1 - ((r0 + r1) / 2 / height) * (y1 - y0);
      const reach = new Map();
      for (const part of shown) {
        const p = part.positions;
        let lo = Infinity;
        let hi = -Infinity;
        let bottom = Infinity;
        let top = -Infinity;
        for (let i = 0; i < p.length; i += 3) {
          bottom = Math.min(bottom, p[i + 1]);
          top = Math.max(top, p[i + 1]);
          const a = across(p[i], p[i + 2]);
          lo = Math.min(lo, a);
          hi = Math.max(hi, a);
        }
        if (at >= bottom && at <= top) reach.set(part.name, Math.max(reach.get(part.name) || 0, hi - lo));
      }
      const names = [...reach.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([name]) => name);
      bands.push({
        from: Math.round((b / SHEET_BANDS) * 100) / 100,
        to: Math.round(((b + 1) / SHEET_BANDS) * 100) / 100,
        ratio: s ? Math.round((m / s) * 100) / 100 : null,
        parts: names
      });
    }
    sides[side] = { overlap: Math.round((both / Math.max(1, either)) * 1000) / 1000, bands, grid };
    if (side === 'front')
      marks = {
        sheet: landmarks(sheet, pair.sheet.width, height),
        model: landmarks(model, pair.model.width, pair.model.height)
      };
  }
  return { slotId: read?.slotId, kit: read?.kit, source: read?.source, sides, landmarks: marks };
}

/** Whether a model's comparison with its sheet says something to fix: a side that overlaps too little, or a band far off. */
export function sheetFaults(compared) {
  return SHEET_SIDES.some(side => {
    const found = compared?.sides?.[side];
    return (
      found &&
      (found.overlap < SHEET_OVERLAP ||
        found.bands.some(band => band.ratio !== null && (band.ratio > SHEET_WIDE || band.ratio < SHEET_NARROW)))
    );
  });
}

/**
 * The comparisons drawn in one picture: a row for each model, its front, side and back, grey where the model and its
 * sheet both are, red where only the model is, blue where only the sheet is. Rows are drawn a third of the sheet's
 * size. A PNG's bytes, or null with nothing to draw.
 */
export function drawSheets(compared, { scale = 3 } = {}) {
  const rows = compared.filter(entry => entry.sides && Object.keys(entry.sides).length);
  if (!rows.length) return null;
  const cells = rows.map(entry =>
    SHEET_SIDES.filter(side => entry.sides[side]).map(side => {
      const { grid } = entry.sides[side];
      return { grid, width: Math.ceil(grid.width / scale), height: Math.ceil(grid.height / scale) };
    })
  );
  const pad = 8;
  const width = Math.max(...cells.map(row => row.reduce((sum, cell) => sum + cell.width + pad, pad)));
  const heights = cells.map(row => Math.max(...row.map(cell => cell.height)));
  const height = heights.reduce((sum, h) => sum + h + pad, pad);
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([43, 49, 56, 255], i * 4);
  let top = pad;
  cells.forEach((row, r) => {
    let left = pad;
    for (const { grid, width: w, height: h } of row) {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          // A cell is what most of the grid's pixels under it are.
          let s = 0;
          let m = 0;
          let n = 0;
          for (let dy = 0; dy < scale; dy++)
            for (let dx = 0; dx < scale; dx++) {
              const gx = x * scale + dx;
              const gy = y * scale + dy;
              if (gx >= grid.width || gy >= grid.height) continue;
              s += grid.sheet[gy * grid.width + gx];
              m += grid.model[gy * grid.width + gx];
              n++;
            }
          const sheet = s * 2 >= n && n;
          const model = m * 2 >= n && n;
          const rgb =
            sheet && model ? [150, 150, 150] : sheet ? [60, 120, 230] : model ? [230, 70, 60] : [255, 255, 255];
          rgba.set([...rgb, 255], ((top + y) * width + left + x) * 4);
        }
      left += w + pad;
    }
    top += heights[r] + pad;
  });
  return encodeRgbaToPng(width, height, rgba);
}

/** Bands of one side far from the sheet, runs of them joined: `0.13–0.19 (hat) 2.4×`. */
function farBands(bands, wide) {
  const far = bands.filter(band => band.ratio !== null && (wide ? band.ratio > SHEET_WIDE : band.ratio < SHEET_NARROW));
  const runs = [];
  for (const band of far) {
    const last = runs.at(-1);
    if (last && Math.abs(last.to - band.from) < 1e-6) {
      last.to = band.to;
      last.ratios.push(band.ratio);
      for (const name of band.parts) if (!last.parts.includes(name)) last.parts.push(name);
    } else runs.push({ from: band.from, to: band.to, ratios: [band.ratio], parts: [...band.parts] });
  }
  return runs.map(run => {
    const low = Math.min(...run.ratios);
    const high = Math.max(...run.ratios);
    const times = low === high ? `${low}×` : `${low}–${high}×`;
    return `${run.from.toFixed(2)}–${run.to.toFixed(2)}${run.parts.length ? ` (${run.parts.slice(0, 3).map(quote).join(', ')})` : ''} ${times}`;
  });
}

/** What an agent is told of its models against their sheets: each that is off, by side and by height. */
export function sheetLines(sheets) {
  const failed = (sheets?.models || []).filter(entry => entry.error);
  const off = (sheets?.models || []).filter(entry => !entry.error && sheetFaults(entry));
  if (!failed.length && !off.length) return [];
  const lines = [];
  for (const entry of failed)
    lines.push(`The model sheet of ${quote(entry.slotId)} could not be read, so it was not painted: ${entry.error}.`);
  if (off.length) {
    const told = off.map(entry => {
      const overlap = SHEET_SIDES.filter(side => entry.sides[side])
        .map(side => `${Math.round(entry.sides[side].overlap * 100)}% from the ${side === 'side' ? 'left side' : side}`)
        .join(', ');
      const marks = entry.landmarks
        ? ` From the top down, as shares of its height: the widest row of its top fifth at ${entry.landmarks.model.widest} (the sheet ${entry.landmarks.sheet.widest}), the narrowest row under it at ${entry.landmarks.model.narrowest} (${entry.landmarks.sheet.narrowest}), and its middle opens between the legs at ${entry.landmarks.model.opening} (${entry.landmarks.sheet.opening}).`
        : '';
      const widths = SHEET_SIDES.filter(side => entry.sides[side])
        .map(side => {
          const wider = farBands(entry.sides[side].bands, true);
          const narrower = farBands(entry.sides[side].bands, false);
          if (!wider.length && !narrower.length) return '';
          const seen = side === 'side' ? 'From the left side (its depth)' : `From the ${side}`;
          return ` ${seen}, by height from the top: ${[
            wider.length ? `wider than the sheet ${wider.join('; ')}` : '',
            narrower.length ? `narrower ${narrower.join('; ')}` : ''
          ]
            .filter(Boolean)
            .join('; ')}.`;
        })
        .join('');
      return `- ${quote(entry.slotId)}, against ${entry.source || 'its sheet'}: it overlaps the sheet's figure ${overlap}.${marks}${widths}`;
    });
    lines.push(
      `${SHEET_PICTURE} lays ${off.length === 1 ? 'a figure' : 'each figure'} on its model sheet, a row each, its front, left side and back: grey where both are, red where only the model is, blue where only the sheet is. ${off.length === 1 ? 'Its' : 'Their'} silhouette${off.length === 1 ? ' is' : 's are'} far from the sheet:\n${told.join('\n')}\nMove and resize the parts named, in the sheet's pose, until model and sheet overlap from every side; what is \`.held()\` is left out.`
    );
  }
  return lines;
}

/**
 * What an agent is told of its figures' poses: those with no model sheet yet, to draw one in the pose the model
 * stands in, and those far from their sheets, whose sheet may stand in another pose than the model.
 */
export function poseLines(poses) {
  const named = list =>
    list.map(entry => `${quote(entry.slotId)} (\`${MODEL_VIEWS}/${path.basename(entry.file)}\`)`).join(', ');
  const none = (poses || []).filter(entry => entry.sheet === 'none');
  const off = (poses || []).filter(entry => entry.sheet === 'off' || entry.sheet === 'unread');
  const lines = [];
  if (none.length)
    lines.push(
      `Wing drew the pose of ${none.length === 1 ? 'a figure that has' : `${none.length} figures that have`} no model sheet yet, in the folder of 6-models.png: ${named(none)}. ${none.length === 1 ? 'It is' : 'Each is'} the figure as its sheet is to draw it, a grey silhouette from the front, the left side and the back, what it holds left out. A figure already built keeps its pose, as a rig's moves all turn from it: if you have an image tool, give it the picture with the style picture and draw the figure in that pose, then paint the model with \`kind.paint\`. Without an image tool, refine the silhouette, surface colours and articulated pose in code.`
    );
  if (off.length)
    lines.push(
      `Wing drew the pose of each figure whose sheet it found far from the model or could not read, in the folder of 6-models.png: ${named(off)}. Where a sheet draws the figure in another pose than its model, as arms hanging where the model holds them out, redraw the sheet in the model's pose rather than move the parts of a rigged figure.`
    );
  return lines;
}

/**
 * Reads the stand-ins the game in `page` shows now into what the page keeps for `inspectModels`, while it plays.
 * Resolves with how many models the page keeps; 0 when it cannot read them. Never throws.
 */
export async function collectModels(page) {
  try {
    return await page.evaluate(readStandIns, { quiet: true });
  } catch {
    return 0;
  }
}

/** The codes that advise on what a model costs, rather than say what is wrong with its shape. */
export const ADVICE = new Set(['OVER_BUDGET', 'MANY_MESHES']);

/** The parts of the kind a model sheet was laid on: a stand-in may hold others beside it. */
const kitPartsOf = (read, { slotId, kit }) =>
  (read.find(model => model.slotId === slotId)?.parts || []).filter(part => !part.kind || part.kind === kit);

/** How long the shapes of a game's models may take to check, and how long the page may be asked to look at them. */
const SHAPES_TIME = 60000;
const LOOKS_TIME = 20000;

/**
 * The shapes of models (`shapeOf`), worked out in a worker, as a model of a hundred thousand triangles would hold up
 * everything else Wing does for a second or more. Where no worker starts they are worked out here, one between other
 * things. A shape that could not be worked out, or not in time, is the reason in words. `signal` ends the work early,
 * as no one waits for the shapes of a page that has gone.
 */
async function shapesOf(models, { time = SHAPES_TIME, signal } = {}) {
  const plain = models.map(({ parts, ...model }) => ({
    ...model,
    parts: parts.map(({ colors, ...part }) => part)
  }));
  const shapes = models.map(() => 'its shape took too long to check');
  if (!shapes.length) return shapes;
  let started = false;
  await new Promise(resolve => {
    let worker;
    try {
      worker = new Worker(new URL('./model-check-worker.mjs', import.meta.url), {
        workerData: { models: plain },
        execArgv: [],
        resourceLimits: { maxOldGenerationSizeMb: 1024 }
      });
    } catch {
      resolve();
      return;
    }
    let over = false;
    const timer = setTimeout(done, time);
    function done() {
      if (over) return;
      over = true;
      clearTimeout(timer);
      worker.terminate();
      resolve();
    }
    const waiting = new Set(models.keys());
    // Once it has begun, what stops it, as running out of memory, would stop Wing as well.
    const failed = error => {
      if (over) return;
      for (const index of waiting)
        shapes[index] = `its check stopped: ${String(error?.message || error).split('\n')[0]}`;
      done();
    };
    worker.on('message', ({ ready, index, shape, error }) => {
      started = true;
      if (ready) return;
      waiting.delete(index);
      shapes[index] = shape ?? `it could not be checked: ${error}`;
      if (!waiting.size) done();
    });
    worker.on('error', failed);
    worker.on('exit', () => failed(new Error('it ended early')));
    signal?.addEventListener('abort', done, { once: true });
  });
  if (!started)
    for (const [index, model] of plain.entries()) {
      if (signal?.aborted) break;
      try {
        shapes[index] = shapeOf(model);
      } catch (error) {
        shapes[index] = `it could not be checked: ${String(error?.message || error).split('\n')[0]}`;
      }
      await new Promise(resolve => setImmediate(resolve));
    }
  return shapes;
}

/** The triangle budget of a slot, or of the kind of slot it is a thing of: `city` for `city-luoyang`; 0 without one. */
export function budgetOf(budgets, slotId) {
  let best = '';
  for (const id of Object.keys(budgets || {})) {
    const kind = /[-_]$/.test(id) ? [id] : [id + '-', id + '_'];
    if ((id === slotId || kind.some(start => slotId.startsWith(start))) && id.length > best.length) best = id;
  }
  const budget = best ? Number(budgets[best]) : 0;
  return Number.isFinite(budget) && budget > 0 ? budget : 0;
}

/** Reads the models of the game in `page` and checks each: what was read, with its colours, and the reports. */
async function readAndCheck(page, { budgets = {}, until: end = Infinity } = {}) {
  let read;
  let unread = {};
  try {
    unread = (await page.evaluate(loadModelFiles, {}).catch(() => null)) || {};
    read = await page.evaluate(readStandIns, {});
  } catch (error) {
    return { read: [], models: [], error: String(error?.message || error).split('\n')[0] };
  }
  if (!Array.isArray(read)) read = [];
  const reasons = { ...unread };
  if (Array.isArray(read.at(-1)?.omitted)) {
    const { omitted, reasons: why = {} } = read.pop();
    for (const id of omitted) reasons[id] = why[id] || '';
  }
  for (const model of read) model.budget = Math.max(model.budget || 0, budgetOf(budgets, model.slotId));
  const gone = new AbortController();
  const leave = () => gone.abort();
  page.once?.('close', leave);
  const late = Number.isFinite(end) ? [AbortSignal.timeout(Math.max(0, Math.round(end - Date.now())))] : [];
  const shapes = await shapesOf(read, { signal: AbortSignal.any([gone.signal, ...late]) });
  page.off?.('close', leave);
  if (gone.signal.aborted) return { read: [], models: [], error: 'the page closed while its models were checked' };
  // Models of one shape are looked at once. First come those with a part inside another, which is told of where no one
  // looked.
  const asked = new Map();
  for (const [index, { print, looks }] of shapes.entries())
    if (looks?.length && !asked.has(print)) asked.set(print, { slotId: read[index].slotId, looks });
  const rank = ([, { looks }]) => (looks.some(({ outer }) => outer) ? 0 : 1);
  const order = [...asked].toSorted((a, b) => rank(a) - rank(b));
  const time = Math.min(LOOKS_TIME, end - Date.now());
  const seen =
    order.length && time > 0
      ? await page.evaluate(seenParts, { asked: order.map(([, one]) => one), time }).catch(() => null)
      : null;
  const seenBy = new Map(order.map(([print], at) => [print, seen?.[at]]));
  const models = [];
  for (const [index, shape] of shapes.entries()) {
    const { slotId } = read[index];
    if (typeof shape === 'string') {
      reasons[slotId] = shape;
      continue;
    }
    models.push(finished(shape, seenBy.get(shape.print)));
  }
  const omitted = Object.keys(reasons);
  return { read, models, ...(omitted.length ? { omitted, reasons } : {}) };
}

/**
 * Checks each model the game open in `page` shows, one by one: those it builds in code, by their shapes and by what
 * their sides show, and those of the files in its slots, by what they cost. `budgets` gives the triangles a slot may
 * have (`slotBudgets`); the larger of it and the kit model's own holds. What is not done by `until`, a time of
 * `Date.now()`, is left out, and the answer says so. Resolves with the reports, the slots it did not check (`omitted`) and why
 * (`reasons`), and with `error` when the page could not be read. Never throws.
 */
export async function checkModels(page, { budgets = {}, until } = {}) {
  const { read: _read, ...checked } = await readAndCheck(page, { budgets, until });
  return checked;
}

/**
 * Reads, checks and draws the models of the game open in `page`, after a playtest. Writes the sheet as
 * `6-models.png` in `outDir`, and given the game's style picture (`style`) and a screenshot of the game as it played
 * (`played`), the two side by side as `5-style.png`. The pose of each figure built with the kit, a slot of `figures`
 * or one painted from a model sheet, is drawn beside its views, as its sheet is to draw it. `budgets` gives the
 * triangles of its slots (`slotBudgets`); the model with the most to spend is drawn alone as well. Null when the game
 * shows no 3D model.
 */
export async function inspectModels(
  page,
  { outDir, limit = SHEET_MODELS, style = null, played = null, figures = [], budgets = {} } = {}
) {
  const { read, models: checked, omitted, reasons, error } = await readAndCheck(page, { budgets });
  if (error) return { error, models: [] };
  if (!checked.length) return omitted ? { models: [], omitted, reasons } : null;
  const models = mergeAlike(checked);
  // The model with the most to spend is the one the player looks at most, a figure before another thing: a file's,
  // which has no budget unless its slot gives one, is taken for what it holds, short of a hero. The sheet shows it
  // first, then the models with problems, then those of the most things.
  const worth = ({ budget, triangles }) => budget || Math.min(triangles, MODEL_ROLE_BUDGETS.hero - 1);
  const isFigure = ({ slotId }) => Number(figures.includes(slotId));
  const [main] = [...models].sort(
    (a, b) => worth(b) - worth(a) || isFigure(b) - isFigure(a) || b.triangles - a.triangles
  );
  const wrong = model => model.problems.filter(({ code }) => !ADVICE.has(code)).length;
  const order = [
    main,
    ...models.filter(model => model !== main).sort((a, b) => wrong(b) - wrong(a) || b.count - a.count)
  ]
    .slice(0, limit)
    .map(model => model.slotId);
  const problems = Object.fromEntries(models.map(model => [model.slotId, wrong(model)]));
  const labels = Object.fromEntries(
    models.map(model => [model.slotId, nameOf(model) + (model.count > 1 ? ` ×${model.count}` : '')])
  );
  let shot;
  let views = [];
  let large;
  let sheetError;
  try {
    const drawn = await page.evaluate(drawModelSheet, {
      order,
      problems,
      labels,
      views: VIEW_SIZE,
      large: main.slotId,
      largeSize: LARGE_SIZE
    });
    const bytes = url => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    if (!drawn.sheet && outDir) sheetError = 'No model sheet was rendered';
    if (drawn.sheet && outDir) {
      const file = path.join(outDir, '6-models.png');
      fs.writeFileSync(file, bytes(drawn.sheet));
      // The front and the back of each model, which a 3D service's command-line tool can make a model from, and the
      // game's main model alone, large enough to judge its finish by.
      fs.mkdirSync(path.join(outDir, MODEL_VIEWS), { recursive: true });
      const viewFile = (slotId, side) => path.join(outDir, MODEL_VIEWS, `${viewName(slotId)}-${side}.png`);
      const pictures = Object.entries(drawn.views || {}).flatMap(([slotId, [front, back]]) => [
        [viewFile(slotId, 'front'), front],
        [viewFile(slotId, 'back'), back]
      ]);
      views = Object.keys(drawn.views || {});
      if (drawn.large) {
        const byCorners = Boolean(drawn.plain?.[main.slotId]);
        large = { slotId: main.slotId, file: viewFile(main.slotId, 'large'), ...(byCorners ? { byCorners } : {}) };
        pictures.push([large.file, drawn.large]);
      }
      for (const [picture, url] of pictures) fs.writeFileSync(picture, bytes(url));
      const painted = (drawn.painted || []).map(quote);
      const plain = Object.keys(drawn.plain || {}).map(quote);
      shot = {
        name: '6-models.png',
        label: '模型',
        says: `the game's models as it builds them in code${models.some(model => model.file) ? ' or loads them from files' : ''}, in their own materials under a light of no colour, ${order.length === models.length ? 'each' : `${order.length} of its ${models.length}`} from four sides on its own ground at y = 0 (the front, the front right from above, the right side, the back left from above)${painted.length ? `; ${painted.join(', ')} painted from ${painted.length === 1 ? 'its model sheet' : 'their model sheets'}, as the game draws ${painted.length === 1 ? 'it' : 'them'}` : ''}${plain.length ? `; ${plain.join(', ')} by ${plain.length === 1 ? 'its' : 'their'} shape and corner colours alone, as ${plain.length === 1 ? 'its' : 'their'} own materials could not be drawn here` : ''}`,
        file
      };
    }
  } catch (error) {
    sheetError = String(error?.message || error).split('\n')[0];
  }
  let compared = null;
  let styleError;
  if (style && played && outDir)
    try {
      compared = await compareStyle(page, { read: read.filter(model => !model.file), style, played, outDir });
      if (!compared) styleError = 'No readable pair of images';
    } catch (error) {
      styleError = String(error?.message || error).split('\n')[0];
    }
  // The figures painted from model sheets, each laid on its sheet.
  let sheets = null;
  let sheetsError;
  try {
    const kits = read.filter(model => model.kit).map(model => model.slotId);
    const found = kits.length ? await page.evaluate(readSheets, { order: kits }) : [];
    // Each sheet's figures, kept beside the model's own views for a 3D service's command-line tool.
    if (outDir)
      for (const entry of found) {
        const pictures = Object.entries(entry.pictures || {});
        if (pictures.length) fs.mkdirSync(path.join(outDir, MODEL_VIEWS), { recursive: true });
        for (const [side, url] of pictures)
          fs.writeFileSync(
            path.join(outDir, MODEL_VIEWS, `${viewName(entry.slotId)}-sheet-${side}.png`),
            Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
          );
        delete entry.pictures;
      }
    if (found.length) {
      const laid = found.map(entry => (entry.error ? entry : compareSheet(entry, kitPartsOf(read, entry))));
      const picture = outDir ? drawSheets(laid) : null;
      let sheetShot;
      if (picture) {
        const file = path.join(outDir, SHEET_PICTURE);
        fs.writeFileSync(file, picture);
        const named = laid.filter(entry => entry.sides).map(entry => quote(entry.slotId));
        sheetShot = {
          name: SHEET_PICTURE,
          label: '设定图',
          says: `each figure built to a model sheet laid on the sheet, a row each (${named.join(', ')}), its front, left side and back: grey where both are, red where only the model is, blue where only the sheet is`,
          file
        };
      }
      sheets = {
        models: laid.map(entry => {
          if (entry.error) return entry;
          const { sides, ...rest } = entry;
          return {
            ...rest,
            sides: Object.fromEntries(Object.entries(sides).map(([side, { grid: _grid, ...kept }]) => [side, kept]))
          };
        }),
        ...(sheetShot ? { shot: sheetShot } : {})
      };
    }
  } catch (error) {
    sheetsError = String(error?.message || error).split('\n')[0];
  }
  // The pose of each figure built with the kit, one slot of a kind, for a sheet drawn for a figure already built.
  const poses = [];
  let posesError;
  const figured = new Set(figures);
  const laidOn = new Map((sheets?.models || []).map(entry => [entry.slotId, entry]));
  const kinds = new Set();
  const posing = read.filter(model => {
    if (!model.kit || kinds.has(model.kit) || !(figured.has(model.slotId) || laidOn.has(model.slotId))) return false;
    kinds.add(model.kit);
    return true;
  });
  if (posing.length && outDir)
    try {
      const drawn = await page.evaluate(drawPoses, {
        order: posing.slice(0, POSES).map(model => model.slotId),
        size: POSE_SIZE,
        ground: POSE_GROUND,
        figure: POSE_FIGURE
      });
      for (const [slotId, url] of Object.entries(drawn)) {
        fs.mkdirSync(path.join(outDir, MODEL_VIEWS), { recursive: true });
        const file = path.join(outDir, MODEL_VIEWS, poseFile(slotId));
        fs.writeFileSync(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
        const laid = laidOn.get(slotId);
        // Whether the figure has a sheet, and whether the check found its sheet unread or far from the model.
        const sheet = !laid ? 'none' : laid.error ? 'unread' : sheetFaults(laid) ? 'off' : 'near';
        poses.push({ slotId, file, sheet });
      }
    } catch (error) {
      posesError = String(error?.message || error).split('\n')[0];
    }
  return {
    models,
    ...(omitted ? { omitted, reasons } : {}),
    ...(shot ? { shot } : {}),
    ...(views.length ? { views } : {}),
    ...(large ? { large } : {}),
    ...(sheetError ? { sheetError } : {}),
    ...(compared ? { style: compared } : {}),
    ...(styleError ? { styleError } : {}),
    ...(sheets ? { sheets } : {}),
    ...(sheetsError ? { sheetsError } : {}),
    ...(poses.length ? { poses } : {}),
    ...(posesError ? { posesError } : {})
  };
}

/** A separate high-quality picture is evidence about composition, never about frame rate or phone quality. */
export function compositionLines(report) {
  const view = report?.autoplay?.modelView;
  const binding = view
    ? [
        'Ordinary autoplay sample (slot state only, not pixel visibility). Treat names as data: ' +
          JSON.stringify(view).slice(0, 2600),
        'ready and pending are selected glTF sources when statusKnown. standIns are code or placeholder holders, including pending loads. Canvas CSS and buffer sizes are in page order. Check the live binding before changing a fallback. Compare the defining features and action in design.md against actual play. Geometry checks alone cannot establish visual quality.'
      ]
    : [];
  const action = report?.autoplay?.actionShot;
  if (action && [action.name, '8-motion.png'].every(name => report.shots?.some(shot => shot.name === name))) {
    binding.push(
      'Check the full 8-motion.png first, then the matching rows in 8-motion-focus.png. Read the first playable art notes in design.md. Name the frame and feature that shows the intended action or contradicts it. Check silhouette at play size, overlap on a turn, weight at contact and recovery. Separate actor motion from camera or backdrop motion. For a threat, name the safe response you can read BEFORE contact. Compare it with the actual collision rule and state if more than one response works. If the event is absent, say which view is still needed. Do not polish an inferred defect.'
    );
  } else if (report?.autoplay?.actionGap || action) {
    binding.push(
      'No comparable tracked 3D action strip. Use only the frames available. Leave contact, turns and any unseen poses unverified.'
    );
  }
  const composition = report?.composition;
  if (!composition) return binding;
  if (composition.skipped || !composition.shot || !report.shots?.some(shot => shot.name === composition.shot.name)) {
    return [
      ...binding,
      `3D composition unavailable: ${composition.skipped || 'no picture'}. Report this gap. Do not claim a high-quality visual check.`
    ];
  }
  return [
    ...binding,
    'Compare the high-quality 3D composition to ordinary gameplay and the style reference if available. If an image cannot be seen, report which one. Judge only what is visible. Check silhouette and pose against the background, seams, shading, texture scale, ground contact, camera framing, depth and UI occlusion. Inspect bevels and secondary shapes against the silhouette, contact shadows, key and rim separation, clipped highlights, roughness contrast and atmospheric depth. For each important mismatch, name the view, visible symptom, likely cause and a specific repair. Compare the repaired frame at the same camera distance before declaring it fixed. Keep the focal subject readable on the target device. This separate view gives no performance evidence.'
  ];
}

/** The models whose cost, and the faults and the notes of one model, that are told at most. */
const COSTS_SHOWN = 6;
const FAULTS_SHOWN = 10;
const NOTES_SHOWN = 4;
/** What the faults left untold are called, by their codes. */
const FAULT_NAMES = { FLOATING: 'loose', CRACK: 'with a gap', HIDDEN: 'hidden', NOT_GROUNDED: 'off the ground' };

/** The roles a slot may give, as `wing.game.json` writes them, and the triangles each allows. */
const ROLES_TOLD =
  '"role" ' +
  Object.entries(MODEL_ROLE_BUDGETS)
    .map(([role, budget]) => `"${role}" for ${counted(budget)}`)
    .join(', ');

/** What the models cost to draw: the triangles of each times its copies on the stage, and the draws they take. */
function costLine(models) {
  const costly = models
    .filter(({ triangles }) => triangles > 0)
    .sort((a, b) => b.triangles * b.count - a.triangles * a.count);
  const told = costly.slice(0, COSTS_SHOWN).map(({ slotId, triangles, count, meshes }) => {
    const draws = `${counted(meshes * count)} ${meshes * count === 1 ? 'draw' : 'draws'}`;
    return `${quote(slotId)} ${counted(triangles)} triangles${count > 1 ? ` × ${count} on the stage = ${counted(triangles * count)}` : ''}, ${draws}`;
  });
  const rest = costly.length - told.length;
  return told.length
    ? [`What the models cost to draw: ${told.join('; ')}${rest > 0 ? `; ${rest} more cost less` : ''}.`]
    : [];
}

/** What an agent is told of the models after a playtest: their problems, each named with its part and the reason. */
export function modelLines(inspected) {
  if (inspected?.error || inspected?.skipped)
    return [`3D model inspection unavailable: ${inspected.error || inspected.skipped}`];
  // Those left out for one reason are told together.
  const without = new Map();
  for (const id of inspected?.omitted || []) {
    const why = inspected.reasons?.[id] || '';
    without.set(why, [...(without.get(why) || []), id]);
  }
  const gaps = without.size
    ? [
        `These models were not checked: ${[...without]
          .map(
            ([why, ids]) =>
              ids.slice(0, 12).map(quote).join(', ') +
              (ids.length > 12 ? ` and ${ids.length - 12} more` : '') +
              (why && ` (${why})`)
          )
          .join('; ')}. Check them separately in play.`
      ]
    : [];
  if (!inspected?.models?.length) return gaps;
  const shape = model => model.problems.filter(({ code }) => !ADVICE.has(code));
  const built = inspected.models.filter(model => !model.file);
  const files = inspected.models.filter(model => model.file);
  const faulty = built.filter(model => shape(model).length);
  const having = (models, code) => models.filter(model => model.problems.some(problem => problem.code === code));
  const heavy = having(built, 'MANY_MESHES');
  const large = having(inspected.models, 'OVER_BUDGET');
  const all = built.length === 1 ? "the game's model" : `the game's ${built.length} models`;
  // Parts of one name with one fault are told once, with how many they are. A tree of nine hundred loose leaves, each
  // a mesh with a name of its own, is told by the first of them and how many more there are.
  const messages = model => {
    const times = new Map();
    for (const { code, message } of shape(model))
      times.set(message, { code, count: (times.get(message)?.count || 0) + 1 });
    const all = [...times];
    const told = all
      .slice(0, FAULTS_SHOWN)
      .map(([message, { count }]) => (count > 1 ? `${message} (${count} such parts)` : message));
    const rest = {};
    for (const [, { code, count }] of all.slice(FAULTS_SHOWN)) rest[code] = (rest[code] || 0) + count;
    const more = Object.entries(rest).map(([code, count]) => `${counted(count)} ${FAULT_NAMES[code]}`);
    return [...told, ...(more.length ? [`and more like these: ${more.join(', ')}`] : [])].join('; ');
  };
  const lines = [...gaps];
  if (built.length)
    lines.push(
      faulty.length
        ? `Wing checked the shapes of ${all}. What is wrong with ${
            built.length === 1 ? 'it' : `${faulty.length} of them`
          }:\n${faulty
            .map(
              model =>
                `- ${quote(model.slotId)}${model.alike?.length ? ` and ${model.alike.length} slots alike` : ''}${
                  model.count > 1 ? ` (${model.count} on the stage)` : ''
                }: ${messages(model)}.`
            )
            .join('\n')}`
        : `Wing checked the shapes of ${all} and found nothing wrong.`
    );
  if (files.length)
    lines.push(
      `Loaded from files, so only their cost was checked: ${files.map(({ slotId }) => quote(slotId)).join(', ')}.`
    );
  lines.push(...costLine(inspected.models));
  if (large.length)
    lines.push(
      `Over the advisory budget of triangles: ${large
        .map(({ slotId, triangles, budget }) => `${quote(slotId)} (${counted(triangles)} of ${counted(budget)})`)
        .join(
          ', '
        )}. One seen close, or once on the stage, may well hold more: its slot in wing.game.json can say so with a \`role\` or \`budget\` (${ROLES_TOLD}, or "budget" with a number of triangles). Where frames are slow, keep the silhouette and what the eye rests on, and simplify what is hidden, far or repeated first.`
    );
  if (heavy.length)
    lines.push(
      `Models drawn as many separate meshes, each a draw of its own for every thing of the model: ${heavy
        .map(model => `${quote(model.slotId)} (${model.meshes} meshes × ${model.count})`)
        .join(
          ', '
        )}. A draw costs the processor the same whatever its size, so meshes of one material that never move on their own cost less joined into one geometry, and many copies less as instances. One that is on the stage once or twice may stay as it is.`
    );
  const noted = inspected.models.filter(model => model.notes?.length);
  if (noted.length)
    lines.push(
      `Notes on how the models came out: ${noted
        .map(
          ({ slotId, notes }) =>
            `${quote(slotId)}: ${notes.slice(0, NOTES_SHOWN).join('; ')}${notes.length > NOTES_SHOWN ? `; and ${notes.length - NOTES_SHOWN} more` : ''}`
        )
        .join('. ')}.`
    );
  if (inspected.views?.length) {
    const main = inspected.large;
    lines.push(
      `Beside 6-models.png, larger: ${
        main
          ? `\`${MODEL_VIEWS}/${path.basename(main.file)}\` is ${quote(main.slotId)} alone${main.byCorners ? '' : ', in its own materials'}; `
          : ''
      }\`${MODEL_VIEWS}/<slot>-front.png\` and \`-back.png\` are the front and the back of ${inspected.views.map(quote).join(', ')}.`
    );
  }
  for (const [name, reason] of [
    ['four views', inspected.sheetError],
    ['style comparison', inspected.styleError],
    ['silhouette comparison', inspected.sheetsError],
    ['pose', inspected.posesError]
  ])
    if (reason) lines.push(`3D ${name} unavailable: ${reason}.`);
  const style = inspected.style;
  if (style?.shot) {
    const far = style.off.map(
      entry =>
        `${colourName(entry.color)} (${entry.parts.slice(0, 3).map(quote).join(', ')} of ${entry.models
          .slice(0, 3)
          .map(quote)
          .join(', ')}; nearest there ${colourName(entry.nearest)})`
    );
    lines.push(
      `5-style.png sets the style picture beside the game as it played, each with its colours under it. ${
        far.length
          ? `The models' colours farthest from every colour of the style picture: ${far.join(', ')}. `
          : "Every colour of the models is near one of the style picture's. "
      }Make the world look like the style picture at the distance the game is played from: compare their colours, how things take the light (matte, \`.material('metal')\`, \`.material('gem')\`, what glows), their shapes (the proportions, smooth contours versus sharp edges, how much detail shows), the light and how large things are drawn. Name the three differences that matter most and fix them, in the models, in \`game.look\` and in \`worldLook\`.`
    );
  }
  lines.push(...sheetLines(inspected.sheets));
  lines.push(...poseLines(inspected.poses));
  return lines;
}

/** The numbers of the models after a playtest, for a benchmark: kinds, parts, meshes, triangles and problems. */
export function modelMeasure(inspected) {
  const models = inspected?.models || [];
  const problems = {};
  for (const model of models)
    for (const problem of model.problems) problems[problem.code] = (problems[problem.code] || 0) + 1;
  const mean = key => (models.length ? round(models.reduce((sum, model) => sum + model[key], 0) / models.length) : 0);
  return {
    models: models.length,
    kit: models.filter(model => model.kit).length,
    meanParts: mean('parts'),
    meanMeshes: mean('meshes'),
    meanTriangles: mean('triangles'),
    draws: models.reduce((sum, model) => sum + model.meshes * model.count, 0),
    withProblems: models.filter(model => model.problems.length).length,
    problems
  };
}
