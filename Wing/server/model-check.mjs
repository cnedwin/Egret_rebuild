// SPDX-License-Identifier: Apache-2.0
// Checks the 3D models a game builds in code, and draws them in one sheet for the agent that built them.
//
// A 3D game made in Wing can supply a complete model in code through `wing.slot3d`. The player sees it unless a file
// replaces it. After a playtest, Wing reads the shape of the first programmatic model of each
// slot in the page (`readStandIns`), checks it here, in Node (`checkModel`), and draws every model from four sides in
// one picture (`drawModelSheet`), which the agent sees with the playtest's other pictures. A model built with the
// game's modeling kit, `src/kit/model3d.ts`, is read part by part, by the names the kit gave its parts; any other
// stand-in, mesh by mesh.
//
// The checks follow a study of wrong-nebula/forma (GPL-3.0-or-later, commit e2c79480), a modeling engine for AI
// agents: a geometric lint that says nothing of a clean model and names the part and the fix of one that is not, over
// a graph of which parts touch. None of its code is used; the distances are found by the GJK method of Gilbert,
// Johnson and Keerthi on the convex hull of each part.
//
// A figure built to a model sheet (`kind.paint(sheet)` in the kit) is also laid on its sheet: the model drawn from the
// front, the left side and the back as silhouettes, each as tall as the sheet's figure and set on it by the median
// column of their pixels, and the two compared by how much they overlap and by how wide each is at every height.
import fs from 'node:fs';
import path from 'node:path';
import { encodeRgbaToPng } from './atlas-baker.mjs';

/** Parts nearer than this share of the model's size touch: a smaller gap does not show at a game's distance. */
const TOUCH = 0.008;
/** A gap up to this share of the model's size is a crack; a wider one leaves a part floating loose. */
const CRACK = 0.03;
/** How far a kit model's base may be from y = 0, as a share of its height. */
const GROUND = 0.02;
/** The triangles of a model that gives no budget of its own. */
const BUDGET = 3000;
/** Separate meshes of a stand-in: each is a draw of its own for every thing of the model. */
const MESHES = 8;
/** The models one sheet shows. */
const SHEET_MODELS = 12;
/** The side of a model's front and back views, in pixels, and the folder of a playtest's pictures that holds them. */
const VIEW_SIZE = 512;
export const MODEL_VIEWS = 'views';
/** The file name a slot's views are kept under: its id, with what a file name cannot hold put as `_`. */
export const viewName = slotId => String(slotId).replace(/[^\w.-]/g, '_');

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** The distinct corners of a part, from its triangles' corners as x, y, z in a row. */
function pointsOf(positions) {
  const seen = new Set();
  const points = [];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const point = [positions[i], positions[i + 1], positions[i + 2]];
    if (!point.every(Number.isFinite)) continue;
    const key = point.map(value => Math.round(value * 1e4)).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    points.push(point);
  }
  return points;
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
/** A model's slot, and how many other slots show the same model. */
const nameOf = model => model.slotId + (model.alike?.length ? ` (and ${model.alike.length} alike)` : '');

function namesOf(parts) {
  const names = [...new Set(parts.map(part => part.name))];
  return names.length > 3
    ? `${names.slice(0, 3).map(quote).join(', ')} and ${names.length - 3} more`
    : names.map(quote).join(', ');
}

/**
 * What is wrong with the shape of one model, read from its parts (`{ name, positions }`, positions being its
 * triangles' corners in the model's own space): parts floating loose or leaving a crack (`FLOATING`, `CRACK`), a part
 * wholly inside another (`HIDDEN`), a kit model that does not stand on y = 0 (`NOT_GROUNDED`), more triangles than its
 * budget (`OVER_BUDGET`) and a stand-in of many separate meshes (`MANY_MESHES`). Nothing when it is sound.
 */
export function checkModel(model) {
  const parts = (model.parts || [])
    .map((part, index) => {
      const points = pointsOf(part.positions || []);
      return {
        name: String(part.name || `mesh ${index + 1}`),
        apart: Boolean(part.apart),
        points,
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
    problems: []
  };
  if (!parts.length) return report;
  const box = boundsOf(parts.flatMap(part => [part.box.min, part.box.max]));
  report.size = [0, 1, 2].map(k => round(box.max[k] - box.min[k]));
  const size = Math.max(1e-6, Math.hypot(...report.size));
  const touch = TOUCH * size;
  const crack = CRACK * size;

  // Which parts touch: the parts joined into one body, the gaps between the bodies in order, nearest first, so that
  // each gap named is the one that keeps a body loose.
  const joined = parts.filter(part => !part.apart);
  const pairs = [];
  for (let i = 0; i < joined.length; i++)
    for (let j = i + 1; j < joined.length; j++) {
      const lower = boxGap(joined[i].box, joined[j].box);
      pairs.push({ i, j, distance: lower > crack * 4 ? lower : hullDistance(joined[i].points, joined[j].points) });
    }
  pairs.sort((a, b) => a.distance - b.distance);
  const up = joined.map((_, i) => i);
  const members = joined.map((_, i) => [i]);
  const find = i => (up[i] === i ? i : (up[i] = find(up[i])));
  for (const pair of pairs) {
    const a = find(pair.i);
    const b = find(pair.j);
    if (a === b) continue;
    if (pair.distance > touch) {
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
          other: joined[other].name,
          gap
        });
    }
    up[b] = a;
    members[a] = [...members[a], ...members[b]];
  }
  report.problems = report.problems.map(({ code, times, parts: names, names: said, other, gap }) => {
    const subject = times > 1 ? `${said} (${times} of them)` : said;
    return code === 'CRACK'
      ? {
          code,
          parts: names,
          message: `${subject} ${times > 1 ? 'leave' : 'leaves'} a gap of ${gap} to ${quote(other)}: sink ${
            times > 1 ? 'them' : 'it'
          } in a little (${model.kit ? '`.sink()`' : 'overlap the two'}) so that no crack shows`
        }
      : {
          code,
          parts: names,
          message: `${subject} ${times > 1 ? 'float' : 'floats'} ${gap} away from ${quote(other)}, joined to nothing: ${
            model.kit
              ? 'place it against its part with `.on()`, `.beside()` or `.alignTo()`, or mark it `.apart()` if it is meant to float'
              : 'move it against the part it belongs to'
          }`
        };
  });

  // A part wholly inside another cannot be seen; two in the same place are drawn twice.
  const told = new Set();
  for (let i = 0; i < parts.length; i++)
    for (let j = 0; j < parts.length; j++) {
      if (i === j || told.has(i)) continue;
      const [inner, outer] = [parts[i], parts[j]];
      if (!within(inner.box, outer.box, touch)) continue;
      // Inside by less than a twentieth of its own thinnest side: a trim standing out of a wall by a little shows.
      const thinnest = Math.min(...[0, 1, 2].map(k => inner.box.max[k] - inner.box.min[k]));
      const margin = Math.max(1e-6, Math.min(touch * 0.25, thinnest * 0.05));
      if (!inner.points.every(point => hullDistance([point], outer.points) <= margin)) continue;
      const twice = within(outer.box, inner.box, touch) && outer.points.length === inner.points.length;
      if (twice && told.has(j)) continue;
      told.add(i);
      report.problems.push({
        code: 'HIDDEN',
        parts: [inner.name],
        message: twice
          ? `${quote(inner.name)} is drawn twice, in the same place as ${quote(outer.name)}: remove one`
          : `${quote(inner.name)} lies wholly inside ${quote(outer.name)}, where no one sees it: move it out or remove it`
      });
    }

  if (model.kit && !model.floats) {
    const height = Math.max(1e-6, box.max[1] - box.min[1]);
    if (box.min[1] < -GROUND * height)
      report.problems.push({
        code: 'NOT_GROUNDED',
        parts: [],
        message: `it reaches ${round(-box.min[1])} below its base, y = 0, and sinks into the ground: stand its lowest part on y = 0 with \`.ground()\``
      });
    else if (box.min[1] > GROUND * height)
      report.problems.push({
        code: 'NOT_GROUNDED',
        parts: [],
        message: `its lowest point is ${round(box.min[1])} above its base, y = 0: stand it with \`.ground()\`, or give the model \`{ floats: true }\` if it flies`
      });
  }
  const budget = model.budget || BUDGET;
  if (triangles > budget)
    report.problems.push({
      code: 'OVER_BUDGET',
      parts: [],
      message: `${triangles} triangles, over its advisory budget of ${budget}. Check screen size, instance count and frame rate. Keep the focal silhouette and simplify hidden surfaces or distant repeats first.${model.kit ? ' For a measured close-up, set the budget in the third argument of defineModel.' : ''}`
    });
  if (!model.kit && report.meshes > MESHES)
    report.problems.push({
      code: 'MANY_MESHES',
      parts: [],
      message: `${report.meshes} separate meshes, each drawn on its own for every one of the ${report.count} on the stage`
    });
  return report;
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
 * The reports of models, with those of one shape kept once: things given slots of their own names, as each turbine of
 * a map, are often one model, which is checked and drawn once and names the slots alike (`alike`).
 */
export function mergeAlike(reports) {
  const models = [];
  for (const report of reports) {
    const signature = `${report.kit} ${report.parts} ${report.triangles} ${report.size.join(',')}`;
    const same = models.find(model => model.signature === signature);
    if (same) {
      same.alike.push(report.slotId);
      same.count += report.count;
    } else models.push({ ...report, signature, alike: [] });
  }
  return models.map(({ signature, ...model }) => model);
}

/**
 * Runs in the page: the shape of the first stand-in of each 3D slot, in the stand-in's own space, read part by part
 * (a kit model's parts by the names the kit kept, any other mesh as a part), and how many meshes it is drawn with. It
 * keeps what it read in the page, with what earlier calls read, for `drawModelSheet`; a slot read once is not read
 * again, so that the call is cheap enough to make as the game plays.
 */
export function readStandIns({ limit = 40, maxTriangles = 40000, quiet = false } = {}) {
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
  const place = (positions, m) => {
    const out = new Array(positions.length);
    for (let i = 0; i + 2 < positions.length; i += 3) {
      const x = positions[i];
      const y = positions[i + 1];
      const z = positions[i + 2];
      out[i] = Math.round((m[0] * x + m[4] * y + m[8] * z + m[12]) * 1e4) / 1e4;
      out[i + 1] = Math.round((m[1] * x + m[5] * y + m[9] * z + m[13]) * 1e4) / 1e4;
      out[i + 2] = Math.round((m[2] * x + m[6] * y + m[10] * z + m[14]) * 1e4) / 1e4;
    }
    return out;
  };
  // Positions include translation. Normals use the inverse transpose of the linear transform so that a
  // non-uniform scale does not tilt highlights away from the surface.
  const normalData = (source, relative, count, corners) => {
    if (!source || source.length !== count) return {};
    const m = invert(relative);
    const normals = new Float32Array(corners ? corners.length * 3 : count);
    for (let i = 0; i < normals.length; i += 3) {
      const j = corners ? corners[i / 3] * 3 : i;
      const a = source[j],
        b = source[j + 1],
        c = source[j + 2];
      const x = m[0] * a + m[1] * b + m[2] * c;
      const y = m[4] * a + m[5] * b + m[6] * c;
      const z = m[8] * a + m[9] * b + m[10] * c;
      const length = Math.hypot(x, y, z);
      if (!length || !Number.isFinite(length)) return {};
      normals[i] = x / length;
      normals[i + 1] = y / length;
      normals[i + 2] = z / length;
    }
    return { normals };
  };
  const controller = window.__wingController;
  const kit = globalThis.__wingModelKit;
  const standIns = typeof controller?.getStandIns === 'function' ? controller.getStandIns() : [];
  // What was read earlier in the run is kept: a stand-in of the first screen is gone once the game reaches its end.
  const models = window.__wingModelSheetData || [];
  const skipped = (window.__wingModelSheetSkipped ??= new Set());
  // A truncated model invents cracks and missing parts. Admit whole models and return a rejected
  // model's allowance so later, smaller slots can still be inspected.
  const omit = id => {
    if (skipped.size < limit) skipped.add(id);
  };
  let budget =
    maxTriangles - models.reduce((sum, model) => sum + model.parts.reduce((s, p) => s + p.positions.length / 9, 0), 0);
  for (const { slotId, thing, count } of standIns) {
    const known = models.find(model => model.slotId === slotId);
    if (known) {
      known.count = Math.max(known.count, count);
      continue;
    }
    if (skipped.has(slotId)) continue;
    if (models.length >= limit || budget <= 0) {
      omit(slotId);
      continue;
    }
    const remaining = budget;
    let incomplete = false;
    const root = thing?.node ?? thing;
    if (!root || typeof root.traverse !== 'function' || !root.matrixWorld) continue;
    root.updateWorldMatrices?.(true);
    const inverse = invert(root.matrixWorld);
    const model = { slotId, count, kit: null, floats: false, budget: 0, meshes: 0, parts: [] };
    const visit = node => {
      if (incomplete || (node !== root && node.visible === false)) return;
      const relative = multiply(inverse, Array.from(node.matrixWorld));
      const name = typeof node.name === 'string' ? node.name : '';
      const kitModel = name.startsWith('model3d:') ? kit?.kinds?.get?.(name.slice(8)) : undefined;
      if (kitModel) {
        model.kit = name.slice(8);
        model.floats = model.floats || Boolean(kitModel.floats);
        model.budget = Math.max(model.budget, kitModel.budget || 0);
        model.meshes += kitModel.meshes || 1;
        for (const [index, part] of kitModel.parts.entries()) {
          if (part.positions.length > budget * 9) {
            incomplete = true;
            break;
          }
          budget -= part.positions.length / 9;
          model.parts.push({
            name: part.name,
            // The kit's part it is, by its place in the kind: a painted kind lays it on its sheet by its own corners.
            kitPart: index,
            apart: Boolean(part.apart),
            glow: Boolean(part.glow),
            ...(part.held ? { held: true } : {}),
            ...(Number.isInteger(part.color) ? { color: part.color } : {}),
            ...(typeof part.material === 'string' ? { material: part.material } : {}),
            ...(part.surface && typeof part.surface === 'object' ? { surface: { ...part.surface } } : {}),
            positions: place(part.positions, relative),
            ...normalData(part.normals, relative, part.positions.length),
            colors: Array.from(part.colors, value => Math.round(value * 1000) / 1000)
          });
        }
        return;
      }
      const geometry = node.geometry;
      if (geometry && node.material && geometry.topology === 'triangles') {
        model.meshes++;
        const position = geometry.getAttribute?.('position');
        if (position && position.itemSize === 3) {
          const source = position.data;
          const index = geometry.index?.data;
          if ((index?.length ?? position.count) > budget * 3) {
            incomplete = true;
            return;
          }
          const corners = index ? Array.from(index) : Array.from({ length: position.count }, (_, i) => i);
          budget -= corners.length / 3;
          const positions = [];
          for (const corner of corners)
            positions.push(source[corner * 3], source[corner * 3 + 1], source[corner * 3 + 2]);
          const material = Array.isArray(node.material) ? node.material[0] : node.material;
          const base = material?.color ? Array.from(material.color).slice(0, 3) : [0.8, 0.8, 0.8];
          const color = geometry.getAttribute?.('color');
          const colors = [];
          for (const corner of corners)
            for (let k = 0; k < 3; k++) {
              const own = material?.vertexColors && color ? color.data[corner * color.itemSize + k] : 1;
              colors.push(Math.round(base[k] * own * 1000) / 1000);
            }
          const glows = Boolean(
            material && material.emissiveIntensity > 0 && Array.from(material.emissive || []).some(v => v > 0)
          );
          model.parts.push({
            name: name || `mesh ${model.meshes}`,
            apart: false,
            glow: glows,
            positions: place(positions, relative),
            ...normalData(geometry.getAttribute?.('normal')?.data, relative, source.length, corners),
            colors
          });
        }
      }
      for (const child of node.children || []) visit(child);
    };
    visit(root);
    if (incomplete) {
      omit(slotId);
      budget = remaining;
    } else if (model.parts.length) models.push(model);
  }
  window.__wingModelSheetData = models;
  // Keep shading data for the sheet here. Node only needs positions and colours for the checks.
  if (quiet) return models.length;
  const result = models.map(model => ({ ...model, parts: model.parts.map(({ normals, ...part }) => part) }));
  if (skipped.size) result.push({ omitted: [...skipped] });
  return result;
}

/**
 * Runs in the page: draws the models `readStandIns` kept, those named in `order`, each from four sides on a ground at
 * its y = 0 (the front, the front right from above, the right, the back left from above), with its name and how many
 * problems it has. Returns the sheet as a PNG data URL, or an empty string when there is nothing to draw.
 */
export async function drawModelSheet({
  order,
  problems = {},
  labels = {},
  cell = 200,
  columns = 3,
  views = 0,
  viewsOf = 8,
  engine = '/vendor/egret/egret3d.mjs'
}) {
  const kept = window.__wingModelSheetData || [];
  const kit = globalThis.__wingModelKit;
  const models = order.map(id => kept.find(model => model.slotId === id)).filter(Boolean);
  if (!models.length) return { sheet: '', views: {}, painted: [] };
  const viewed = {};
  const painted = [];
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
  const label = 26;
  columns = Math.max(1, Math.min(columns, models.length));
  const rows = Math.ceil(models.length / columns);
  const sheet = document.createElement('canvas');
  sheet.width = columns * cell * 2;
  sheet.height = rows * (cell * 2 + label);
  const pen = sheet.getContext('2d');
  pen.fillStyle = '#2b3138';
  pen.fillRect(0, 0, sheet.width, sheet.height);
  const angles = [
    [0, 0.12],
    [Math.PI / 4, 0.45],
    [Math.PI / 2, 0.12],
    [Math.PI * 1.25, 0.45]
  ];
  for (const [at, model] of models.entries()) {
    const scene = new E.Scene3D();
    scene.background = [0.55, 0.6, 0.66];
    const made = [];
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    // A kind its game painted from a model sheet is drawn painted, as the game draws it: what neither glows nor is
    // held lies on the sheet's picture, its colour taken from there and its light, darker at its foot, kept.
    const kind = model.kit ? kit?.kinds?.get?.(model.kit) : undefined;
    const painting = kind?.painting;
    let texture = null;
    if (painting?.atlas?.data && typeof painting.uvs === 'function')
      try {
        const { width, height, data } = painting.atlas;
        texture = new E.Texture3D({ width, height, data }, { colorSpace: 'srgb', mipmaps: true, anisotropy: 4 });
        made.push(texture);
        painted.push(model.slotId);
      } catch {
        texture = null;
      }
    for (const part of model.parts) {
      for (let i = 0; i < part.positions.length; i += 3)
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], part.positions[i + k]);
          max[k] = Math.max(max[k], part.positions[i + k]);
        }
      // A kit model's part takes the light as its material does, as it is drawn in the game.
      const surface = part.surface || {};
      const lit = {
        vertexColors: true,
        roughness: Number.isFinite(surface.roughness) ? surface.roughness : 0.8,
        metallic: Number.isFinite(surface.metallic) ? surface.metallic : 0
      };
      const own = texture && !part.glow && !part.held ? kind.parts?.[part.kitPart] : undefined;
      let uvs = null;
      try {
        uvs = own ? painting.uvs(own.positions) : null;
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
        material = part.glow ? E.createUnlitMaterial3D({ vertexColors: true }) : E.createStandardMaterial3D(lit);
      }
      made.push(geometry, material);
      scene.addChild(new E.Mesh3D(geometry, material));
    }
    const centre = [0, 1, 2].map(k => (min[k] + max[k]) / 2);
    const radius = Math.max(1e-3, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
    const floorGeometry = E.createPlaneGeometry3D({ width: radius * 4, height: radius * 4 });
    const floorMaterial = E.createStandardMaterial3D({ color: 0x6f7a72, roughness: 1 });
    made.push(floorGeometry, floorMaterial);
    const floor = new E.Mesh3D(floorGeometry, floorMaterial);
    floor.setRotation(-Math.PI / 2, 0, 0);
    floor.setPosition(centre[0], -radius * 0.001, centre[2]);
    scene.addChild(floor);
    scene.addChild(E.createHemisphereLight3D({ color: 0xdfe8ff, groundColor: 0x5a5244, intensity: 0.9 }));
    const sun = E.createDirectionalLight3D({ color: 0xfff3e0, intensity: 2.2 });
    sun.setPosition(centre[0] + radius * 3, centre[1] + radius * 5, centre[2] + radius * 4);
    sun.lookAt(centre[0], centre[1], centre[2]);
    scene.addChild(sun);
    const fov = 35;
    const camera = E.createPerspectiveCamera3D({ fov, aspect: 1, near: radius / 50, far: radius * 50 });
    scene.addChild(camera);
    const distance = (radius / Math.sin(((fov / 2) * Math.PI) / 180)) * 1.08;
    const x0 = (at % columns) * cell * 2;
    const y0 = Math.floor(at / columns) * (cell * 2 + label);
    for (const [index, [turn, rise]] of angles.entries()) {
      camera.setPosition(
        centre[0] + Math.sin(turn) * Math.cos(rise) * distance,
        centre[1] + Math.sin(rise) * distance,
        centre[2] + Math.cos(turn) * Math.cos(rise) * distance
      );
      camera.lookAt(centre[0], centre[1], centre[2]);
      renderer.render(scene, camera);
      pen.drawImage(view, x0 + (index % 2) * cell, y0 + label + Math.floor(index / 2) * cell, cell, cell);
    }
    // Its front and its back alone, larger, on a plain ground: what a 3D service can make a finished model from.
    if (views > 0 && at < viewsOf) {
      renderer.setSize(views, views);
      floor.visible = false;
      scene.background = [0.94, 0.94, 0.94];
      viewed[model.slotId] = [0, Math.PI].map(turn => {
        camera.setPosition(
          centre[0] + Math.sin(turn) * Math.cos(0.1) * distance,
          centre[1] + Math.sin(0.1) * distance,
          centre[2] + Math.cos(turn) * Math.cos(0.1) * distance
        );
        camera.lookAt(centre[0], centre[1], centre[2]);
        renderer.render(scene, camera);
        return view.toDataURL('image/png');
      });
      renderer.setSize(cell, cell);
    }
    for (const resource of made) resource.dispose?.();
    const count = problems[model.slotId] || 0;
    pen.fillStyle = count ? '#ff6b6b' : '#e8edf2';
    pen.font = 'bold 15px sans-serif';
    pen.textBaseline = 'middle';
    pen.fillText(
      `${labels[model.slotId] || model.slotId}${texture ? ' · painted' : ''}${count ? ` · ${count} problem${count > 1 ? 's' : ''}` : ''}`,
      x0 + 8,
      y0 + label / 2
    );
  }
  renderer.dispose?.();
  return { sheet: sheet.toDataURL('image/png'), views: viewed, painted };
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

/** A part's colour, 0xRRGGBB: the kit's own, or the mean of its corners' colours (linear, 0 to 1) as sRGB. */
function colourOfPart(part) {
  if (Number.isInteger(part.color)) return part.color;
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

/**
 * Reads, checks and draws the models of the game open in `page`, after a playtest. Writes the sheet as
 * `6-models.png` in `outDir`, and given the game's style picture (`style`) and a screenshot of the game as it played
 * (`played`), the two side by side as `5-style.png`. The pose of each figure built with the kit, a slot of `figures`
 * or one painted from a model sheet, is drawn beside its views, as its sheet is to draw it. Null when the game shows
 * no 3D stand-in (a 2D game, or one whose every slot holds a model made elsewhere).
 */
export async function inspectModels(
  page,
  { outDir, limit = SHEET_MODELS, style = null, played = null, figures = [] } = {}
) {
  let read;
  try {
    read = await page.evaluate(readStandIns, {});
  } catch (error) {
    return { error: String(error?.message || error).split('\n')[0], models: [] };
  }
  if (!Array.isArray(read) || !read.length) return null;
  const omitted = read.at(-1)?.omitted;
  if (Array.isArray(omitted)) read.pop();
  if (!read.length) return { models: [], omitted };
  const models = mergeAlike(read.map(checkModel));
  // The sheet shows the models with problems first, then those of the most things.
  const order = [...models]
    .sort((a, b) => b.problems.length - a.problems.length || b.count - a.count)
    .slice(0, limit)
    .map(model => model.slotId);
  const problems = Object.fromEntries(models.map(model => [model.slotId, model.problems.length]));
  const labels = Object.fromEntries(
    models.map(model => [model.slotId, nameOf(model) + (model.count > 1 ? ` ×${model.count}` : '')])
  );
  let shot;
  let sheetError;
  try {
    const drawn = await page.evaluate(drawModelSheet, { order, problems, labels, views: VIEW_SIZE });
    const bytes = url => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    if (!drawn.sheet && outDir) sheetError = 'No model sheet was rendered';
    if (drawn.sheet && outDir) {
      const file = path.join(outDir, '6-models.png');
      fs.writeFileSync(file, bytes(drawn.sheet));
      // The front and the back of each model, which a 3D service's command-line tool can make a model from.
      fs.mkdirSync(path.join(outDir, MODEL_VIEWS), { recursive: true });
      for (const [slotId, [front, back]] of Object.entries(drawn.views || {})) {
        fs.writeFileSync(path.join(outDir, MODEL_VIEWS, `${viewName(slotId)}-front.png`), bytes(front));
        fs.writeFileSync(path.join(outDir, MODEL_VIEWS, `${viewName(slotId)}-back.png`), bytes(back));
      }
      const painted = (drawn.painted || []).map(quote);
      shot = {
        name: '6-models.png',
        label: '模型',
        says: `the game's models as it builds them in code, ${order.length === models.length ? 'each' : `${order.length} of its ${models.length}`} from four sides on its own ground at y = 0 (the front, the front right from above, the right side, the back left from above)${painted.length ? `; ${painted.join(', ')} painted from ${painted.length === 1 ? 'its model sheet' : 'their model sheets'}, as the game draws ${painted.length === 1 ? 'it' : 'them'}` : ''}`,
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
      compared = await compareStyle(page, { read, style, played, outDir });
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
      const laid = found.map(entry =>
        entry.error ? entry : compareSheet(entry, read.find(model => model.slotId === entry.slotId)?.parts || [])
      );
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
    ...(omitted ? { omitted } : {}),
    ...(shot ? { shot } : {}),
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

/** What an agent is told of the models after a playtest: their problems, each named with its part and its fix. */
export function modelLines(inspected) {
  if (inspected?.error || inspected?.skipped)
    return [`3D model inspection unavailable: ${inspected.error || inspected.skipped}`];
  const gaps = inspected?.omitted?.length
    ? [
        '3D inspection limit reached. These models were not checked: ' +
          inspected.omitted.map(quote).join(', ') +
          '. Check them separately in play.'
      ]
    : [];
  if (!inspected?.models?.length) return gaps;
  const shape = model =>
    model.problems.filter(problem => problem.code !== 'MANY_MESHES' && problem.code !== 'OVER_BUDGET');
  const faulty = inspected.models.filter(model => shape(model).length);
  const heavy = inspected.models.filter(model => model.problems.some(problem => problem.code === 'MANY_MESHES'));
  const all = inspected.models.length === 1 ? "the game's model" : `the game's ${inspected.models.length} models`;
  const lines = [
    ...gaps,
    ...inspected.models.flatMap(model =>
      model.problems.filter(p => p.code === 'OVER_BUDGET').map(p => quote(model.slotId) + ' ' + p.message)
    ),
    faulty.length
      ? `Wing checked the shapes of ${all}. What is wrong with ${
          inspected.models.length === 1 ? 'it' : `${faulty.length} of them`
        }:\n${faulty
          .map(
            model =>
              `- ${quote(model.slotId)}${model.alike?.length ? ` and ${model.alike.length} slots alike` : ''}${
                model.count > 1 ? ` (${model.count} on the stage)` : ''
              }: ${shape(model)
                .map(problem => problem.message)
                .join('; ')}.`
          )
          .join('\n')}`
      : `Wing checked the shapes of ${all} and found nothing wrong.`
  ];
  if (heavy.length)
    lines.push(
      `Models drawn as many separate meshes, each a draw of its own for every thing of the model: ${heavy
        .map(model => `${quote(model.slotId)} (${model.meshes} meshes × ${model.count})`)
        .join(
          ', '
        )}. Build them with \`src/kit/model3d.ts\`, which makes each model a mesh for each material, shared by every thing of it.`
    );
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
