// SPDX-License-Identifier: Apache-2.0
// A front-view profile using the silhouette and visible colour edges as landmarks.
// Every cut is checked by MotionForge against the original RGBA before binding.
import { repairOcclusions } from './bones-occlusion.mjs';
import { createMask, createRaster, floodFill, maskBBox } from './motionforge/lib/raster.mjs';
import { wingClip, WING_ACTIONS } from './motionforge-character.mjs';

const required = ['head', 'body', 'arm', 'back_arm', 'leg', 'back_leg'];
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const middle = ([a, b]) => (a + b) / 2;
const span = ([a, b]) => b - a;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const px = value => Math.round(value);
function expect(ok, why) {
  if (!ok) throw new Error(why + '。请使用透明背景、头和四肢可分辨的正面站立单人图，或导入分层原画。');
}

// Measure only one connected, substantially opaque component. Ignore tiny anti-aliasing islands.
function contour({ width, height, data }) {
  const mask = createMask(width, height);
  let peak = 0,
    seed = 0,
    count = 0,
    transparent = 0;
  for (let y = 0; y < height; y++) {
    let run = 0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x,
        alpha = data[4 * i + 3];
      if (alpha === 0) transparent++;
      if (alpha < 96) {
        run = 0;
        continue;
      }
      count++;
      mask.data[i] = 1;
      if (++run > peak) {
        peak = run;
        seed = i;
      }
    }
  }
  expect(transparent > width * height * 0.025, 'PNG 需要透明背景');
  expect(count > 0, '没有可见的人物轮廓');
  const filled = floodFill(mask, seed % width, Math.floor(seed / width), 2);
  expect(filled >= count * 0.97, '检测到多个分离的轮廓');
  for (let i = 0; i < mask.data.length; i++) mask.data[i] = mask.data[i] === 2 ? 1 : 0;
  const [left, top, right, bottom] = maskBBox(mask),
    w = right - left,
    h = bottom - top;
  expect(h >= 64 && w >= 24 && w <= h * 1.35, '人物轮廓过小或非站立姿态');
  const noise = Math.max(1, Math.round(h / 330));
  const rows = Array.from({ length: height }, () => []);
  for (let y = top; y < bottom; y++) {
    const row = rows[y];
    for (let x = left; x < right; ) {
      if (!mask.data[width * y + x]) {
        x++;
        continue;
      }
      const a = x;
      while (x < right && mask.data[width * y + x]) x++;
      if (row.length && a - row.at(-1)[1] <= noise) row.at(-1)[1] = x;
      else if (x - a > noise) row.push([a, x]);
      expect(row.length < 24, '轮廓过于零碎');
    }
  }
  return { top, bottom, h, w, rows, mask };
}

// Return the longest continuous interval matching a branch of the outline.
function band(start, end, test) {
  let a = start,
    best = [start, start];
  for (let y = start; y < end; y++) {
    if (!test(y)) {
      a = y + 1;
      continue;
    }
    if (y + 1 - a > span(best)) best = [a, y + 1];
  }
  return best;
}
function centre(row) {
  return (row[0][0] + row.at(-1)[1]) / 2;
}
function sample(a, b, get) {
  return median(Array.from({ length: b - a }, (_, i) => get(a + i)).filter(Number.isFinite));
}

function limb(rows, start, end, index, initial, origin, legsAt) {
  const track = [];
  for (let y = start; y < end; y++) {
    const row = legsAt ? legsAt(y) : rows[y];
    const r = row[index === 0 ? 0 : row.length - 1];
    if (!r || Math.abs(middle(r) - middle(initial)) > span(initial) * 2) continue;
    track.push({ x: middle(r), y, width: span(r) });
  }
  expect(track.length >= 4, '四肢轮廓不完整');
  const midY = (origin[1] + track.at(-1).y) / 2,
    midWidth = median(track.map(p => p.width));
  const dx = track.at(-1).x - origin[0],
    dy = track.at(-1).y - origin[1];
  const best = track
    .filter(p => p.y > origin[1] + dy * 0.22 && p.y < track.at(-1).y - dy * 0.22)
    .map(p => {
      const bend = Math.abs((p.x - origin[0]) * dy - (p.y - origin[1]) * dx) / Math.hypot(dx, dy);
      // A narrowing often marks a hinge. Use this signal together with the bend and the observed length.
      const neck = Math.max(0, midWidth - p.width);
      return {
        ...p,
        score: bend * 0.45 + neck * 1.5 + Math.max(0, p.width - midWidth) * 0.4 - Math.abs(p.y - midY) * 0.28
      };
    })
    .sort((a, b) => b.score - a.score)[0];
  expect(best && best.y - origin[1] > dy * 0.2 && track.at(-1).y - best.y > dy * 0.2, '无法辨认肘或膝的位置');
  return { joint: [px(best.x), best.y], end: [px(track.at(-1).x), track.at(-1).y] };
}

function colourDifference(data, i, j) {
  const a = data[i + 3],
    b = data[j + 3];
  let rgb = 0;
  for (let c = 0; c < 3; c++) rgb += Math.abs(data[i + c] - data[j + c]);
  return Math.max(Math.abs(a - b), (rgb * Math.min(a, b)) / 255);
}

// Articulated armour can mark the bend with a circular pad. Require a ring
// on almost every ray, so straight trim does not displace an elbow or knee.
// The search step scales with the limb to bound probes on large portraits.
const rays = Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)]);
function padCentre({ width, height, data }, fallback, diameter, start, end) {
  if (diameter < 10) return fallback;
  const [cx, cy] = fallback;
  const step = Math.max(1, px(diameter / 30));
  const dx = px(diameter * 0.22),
    dy = px(Math.min(diameter * 0.56, (end - start) * 0.18));
  let point = fallback,
    high = -Infinity;
  for (let radius = Math.max(4, px(diameter * 0.28)); radius <= diameter * 0.55; radius += step) {
    const ring = rays.map(([u, v]) => {
      const offset = r => 4 * (px(r * v) * width + px(r * u));
      return [offset(radius - step), offset(radius + step)];
    });
    const margin = radius + step;
    for (
      let y = Math.max(start + 1, cy - dy, margin);
      y <= Math.min(end - 1, cy + dy, height - margin - 1);
      y += step
    ) {
      for (let x = Math.max(cx - dx, margin); x <= Math.min(cx + dx, width - margin - 1); x += step) {
        const index = 4 * (width * y + x);
        if (data[index + 3] < 128) continue;
        let votes = 0,
          score = 0;
        for (const [a, b] of ring) {
          if (data[index + a + 3] < 128) continue;
          const edge = colourDifference(data, index + a, index + b);
          if (edge >= 50) votes++;
          score += Math.min(120, edge);
        }
        score -= Math.hypot(x - cx, y - cy) / diameter;
        if (votes >= 14 && score > high) {
          high = score;
          point = [x, y];
        }
      }
    }
  }
  return point;
}

// Track the sleeve as one path. Cap local contrast so a bright cuff cannot
// overpower a quieter edge that continues above and below the elbow.
function traceSleeve({ width, data }, axis, sign, extent, shoulder, hand, thickness) {
  const last = Math.max(shoulder, hand - Math.max(3, px(thickness * 0.17)));
  const count = last - shoulder + 1;
  const cost = new Float64Array(width);
  const links = new Uint16Array(width * count);
  const path = new Uint16Array(count);
  const boundary = d => clamp(axis + sign * px(d), 1, width - 1);
  const prior = edge => Math.max(edge * 0.54, edge - thickness);
  function contrast(x, y) {
    const i = 4 * (y * width + x);
    return colourDifference(data, i, i - 4);
  }
  let best;
  for (let row = 0; row < count; row++) {
    const y = shoulder + row;
    const edge = extent(y),
      anchor = prior(edge);
    const inner = boundary(Math.max(edge * 0.42, anchor - thickness * 0.6));
    const outer = boundary(Math.min(edge * 0.88, anchor + thickness * 0.55));
    const lo = Math.min(inner, outer),
      hi = Math.max(inner, outer);
    // Two directional minima evaluate min(previous[p] + 8 * |x - p|)
    // for all x in linear time. Keep the best predecessor for backtracking.
    const offset = row * width;
    for (let x = 1; x < width; x++) {
      links[offset + x] = x;
      if (x > 1 && cost[x - 1] + 8 < cost[x]) {
        cost[x] = cost[x - 1] + 8;
        links[offset + x] = links[offset + x - 1];
      }
    }
    for (let x = width - 2; x > 0; x--) {
      if (cost[x + 1] + 8 < cost[x]) {
        cost[x] = cost[x + 1] + 8;
        links[offset + x] = links[offset + x + 1];
      }
    }
    cost.fill(Infinity, 0, lo);
    cost.fill(Infinity, hi + 1);
    best = lo;
    for (let x = lo; x <= hi; x++) {
      cost[x] += (18 * Math.abs(x - axis - sign * anchor)) / thickness - Math.min(40, contrast(x, y));
      if (cost[x] < cost[best]) best = x;
    }
  }
  let supported = 0;
  for (let row = count - 1; row >= 0; row--) {
    path[row] = best;
    if (contrast(best, shoulder + row) >= 24) supported++;
    best = links[row * width + best];
  }
  const review = supported < count * 0.55;
  // An edge that jumps between a belt, pad and sleeve can be high contrast
  // overall but is unsafe to follow in detail across that discontinuity.
  const continuous =
    supported >= count * 0.85 && path.every((x, i) => !i || Math.abs(x - path[i - 1]) <= Math.max(2, thickness * 0.12));
  function at(y) {
    const row = clamp(y - shoulder, 0, count - 1);
    return review ? boundary(prior(extent(shoulder + row))) : path[row];
  }
  // A seam crossing an epaulette often turns sharply. Extend a stable edge
  // through the cap only when it leaves the shoulder pivot on the arm side.
  const capRows = Math.max(1, px(count * 0.1));
  let stable = 0;
  for (let i = 0; i < capRows; i++) {
    if (Math.abs(path[i] - path[0]) <= thickness * 0.1 && contrast(path[i], shoulder + i) >= 24) stable++;
  }
  return { at, review, continuous, stableCap: !review && stable >= capRows * 0.8 };
}

// Preserve the familiar shoulder, elbow and hand handles. Spend at most four
// more on sustained bends that a straight interpolation would cut across.
// Recompute errors after each split. Never trace more detail into a weak prior.
function followBends(points, seam, thickness) {
  if (!seam.continuous) return points;
  const spacing = Math.max(3, px(thickness * 0.24));
  const threshold = Math.max(1.5, thickness * 0.07);
  while (points.length < 9) {
    let best = threshold,
      insert;
    for (let i = 2; i < points.length; i++) {
      const [x0, y0] = points[i - 1],
        [x1, y1] = points[i];
      for (let y = y0 + spacing; y <= y1 - spacing; y++) {
        const x = median([seam.at(y - 1), seam.at(y), seam.at(y + 1)]);
        const error = Math.abs(x - (x0 + ((x1 - x0) * (y - y0)) / (y1 - y0)));
        if (error > best) {
          best = error;
          insert = { i, x, y };
        }
      }
    }
    if (!insert) break;
    points.splice(insert.i, 0, [insert.x, insert.y]);
  }
  return points;
}

// When the arms meet clothing, transparency alone cannot choose a unique cut.
// Suggest a few editable seam points using colour edges and the actual sleeve outline.
// A suggestion is never used to create an asset without a submitted guide document.
function propose(source, shape, hem, foot, legsAt) {
  const { top, h, w, rows } = shape;
  let widest = 0,
    neck,
    narrow = Infinity;
  for (let y = top; y < Math.min(top + h * 0.4, hem - h * 0.18); y++) {
    if (rows[y].length !== 1) continue;
    const size = span(rows[y][0]);
    widest = Math.max(widest, size);
    if (size >= 2 && size < narrow && size < widest * 0.78 && y > top + h * 0.08) {
      neck = y;
      narrow = size;
    }
  }
  expect(neck !== undefined, '无法定位头颈');
  let start = neck + 1;
  while (start < hem && rows[start].length === 1 && span(rows[start][0]) <= narrow * 1.35) start++;
  expect(hem - start > h * 0.16, '无法定位衣摆');
  const head = Math.floor((neck + start) / 2),
    axis = px(centre(rows[head]));
  const extent = (y, side) => (rows[y]?.length ? Math.abs(rows[y].at(side ? -1 : 0)[side] - axis) : 0);
  const hipY = px(Math.min(hem - h * 0.032, start + (foot - start) * 0.43));
  const shoulder = px(start + Math.min(w * 0.12, (hipY - start) * 0.3));
  const bodyY = px((shoulder + hipY) / 2);
  const joints = { head: [axis, head], body: [axis, bodyY] };
  // Keep the geometry-only references for the correction radius so a new
  // colour-based suggestion cannot invalidate previously saved hand edits.
  const midpoints = {};
  const guides = { hem },
    reviewSides = [],
    limbs = [];
  for (const side of [0, 1]) {
    const prefix = side ? '' : 'back_',
      arm = prefix + 'arm',
      leg = prefix + 'leg',
      elbow = prefix + 'elbow',
      knee = prefix + 'knee',
      sign = side ? 1 : -1;
    const endLimit = Math.min(foot - 2, px(start + (foot - start) * 0.7));
    let hand = Math.min(endLimit, px(hipY + h * 0.095)),
      drop = w * 0.072;
    for (let y = bodyY + px(h * 0.06); y < endLimit; y++) {
      const delta = extent(y - 2, side) - extent(y, side);
      if (delta > drop && extent(y - 2, side) > w * 0.27) {
        hand = y;
        drop = delta;
      }
    }
    const thickness = Math.max(3, px(extent(shoulder, side) * 0.38));
    const armX = y => px(axis + sign * (extent(y, side) - thickness / 2));
    joints[arm] = [px(axis + sign * extent(shoulder, side) * 0.7), shoulder];
    const elbowY = px((shoulder + hand) / 2);
    midpoints[elbow] = [armX(elbowY), elbowY];
    const seam = traceSleeve(source, axis, sign, y => extent(y, side), shoulder, hand, thickness);
    const key = side ? 'right' : 'left';
    if (seam.review) reviewSides.push(key);
    const centreX = px((axis + sign * extent(elbowY, side) + seam.at(elbowY)) / 2);
    const visible = shape.mask.data[elbowY * source.width + centreX] === 1;
    joints[elbow] = padCentre(
      source,
      [visible && !seam.review ? centreX : armX(elbowY), elbowY],
      thickness,
      shoulder,
      hand
    );
    const line = [start, shoulder, elbowY, px((elbowY + hand) / 2), hand];
    const cap =
      seam.stableCap && sign * (joints[arm][0] - seam.at(shoulder)) > 1
        ? seam.at(shoulder)
        : px(axis + sign * extent(shoulder, side) * 0.39);
    guides[key] = followBends(
      line.map(y => [y <= shoulder ? cap : seam.at(y), y]),
      seam,
      thickness
    );
    const legWidth = sample(hem, foot, y => span(legsAt(y)[side]));
    const thigh = legsAt(hem)[side];
    joints[leg] = [px(middle(thigh)), hipY];
    const kneeY = Math.max(hem + px((foot - hem) * 0.2), px((hipY + foot) / 2));
    midpoints[knee] = [px(middle(legsAt(kneeY)[side])), kneeY];
    joints[knee] = padCentre(source, midpoints[knee], legWidth, hem, foot);
    limbs.push({
      side,
      arm,
      leg,
      knee,
      elbow,
      thickness,
      legWidth,
      hand,
      armEnd: [armX(hand - 2), hand],
      legEnd: [px(middle(legsAt(foot - 1)[side])), foot - 1]
    });
  }
  return { ...shape, joints, midpoints, limbs, guides, reviewSides, hip: hem };
}

function checkGuides(shape, guides, joints) {
  const { mask, h, hip, limbs } = shape;
  const { left, right, hem } = guides ?? {};
  expect(
    Number.isInteger(hem) &&
      Math.abs(hem - hip) < h * 0.12 &&
      Object.keys(guides).length === 3 &&
      hem > Math.max(joints.leg[1], joints.back_leg[1]) &&
      hem < shape.bottom - h * 0.08,
    '请把衣摆线放在双腿分界处'
  );
  for (const { side, arm, elbow, hand, armEnd } of limbs) {
    const line = side ? right : left;
    expect(Array.isArray(line) && line.length >= 3 && line.length <= 9, '请给出每侧 3 至 9 个分割点');
    let last = -1;
    for (const pt of line) {
      expect(Array.isArray(pt) && pt.length === 2 && pt.every(Number.isInteger), '分割点坐标应为整数');
      const [x, y] = pt;
      expect(
        x > 0 &&
          x < mask.width &&
          y >= 0 &&
          y < mask.height &&
          y > last &&
          (side ? x - joints.body[0] : joints.body[0] - x) > shape.w * 0.06,
        '请检查左右分界线位置及上下顺序'
      );
      last = y;
    }
    expect(
      line[0][1] >= joints.head[1] &&
        line[0][1] <= joints[arm][1] &&
        last > joints[elbow][1] &&
        Math.abs(last - hand) < h * 0.13,
      '请让手臂分界从肩顶延伸至手指下缘'
    );
    armEnd[1] = last;
    armEnd[0] = joints[elbow][0];
  }
}

function sleeve(width, side, line) {
  const rectangles = [];
  for (let n = 1; n < line.length; n++) {
    const [x0, y0] = line[n - 1],
      [x1, y1] = line[n];
    for (let y = y0; y < y1; y++) {
      const x = px(x0 + ((x1 - x0) * (y - y0)) / (y1 - y0));
      rectangles.push(side ? [x, y, width, y + 1] : [0, y, x, y + 1]);
    }
  }
  return rectangles;
}

function analyze(source, guided = false) {
  const shape = contour(source),
    { top, bottom, h, w, rows } = shape;
  const axis = sample(top + px(h * 0.6), bottom, y => (rows[y].length ? centre(rows[y]) : NaN));
  const legsAt = y => {
    const row = rows[y];
    // Fingers, sleeve slits and emblems add extra runs. Follow the innermost pair straddling the trunk.
    const i = row.findIndex(r => r[0] >= axis);
    if (i < 1 || row[i - 1][1] > axis) return;
    const a = row[i - 1],
      b = row[i];
    if (span(a) < w * 0.06 || span(b) < w * 0.06 || Math.abs((a[1] + b[0]) / 2 - axis) > w * 0.14) return;
    if (Math.min(span(a), span(b)) < Math.max(span(a), span(b)) * 0.32) return;
    return [a, b];
  };
  const [hip, foot] = band(top + px(h * 0.32), bottom, y => !!legsAt(y));
  expect(foot - hip >= h * 0.11 && foot >= bottom - h * 0.12, '双腿或脚部轮廓没有明显分开');
  if (guided) return propose(source, shape, hip, foot, legsAt);
  const [armpit, waist] = band(top + px(h * 0.1), hip, y => {
    const row = rows[y];
    return (
      row.length === 3 && row[1][0] < axis && row[1][1] > axis && span(row[0]) >= w * 0.045 && span(row[2]) >= w * 0.045
    );
  });
  expect(waist - armpit >= h * 0.075, '手臂与躯干之间缺少透明间隙');
  // The neckline is the narrowest contour between the crown and a continuous shoulder span.
  let headWidth = 0,
    neckWidth = Infinity,
    neck;
  for (let y = top; y < armpit; y++) {
    const row = rows[y];
    if (row.length !== 1) continue;
    const width = span(row[0]);
    headWidth = Math.max(headWidth, width);
    if (y >= top + h * 0.085 && width < headWidth * 0.82 && width < neckWidth) {
      neckWidth = width;
      neck = y;
    }
  }
  expect(neck !== undefined && neckWidth >= 2, '头颈轮廓不够清楚');
  let neckEnd = neck + 1;
  while (neckEnd < armpit && rows[neckEnd].length === 1 && span(rows[neckEnd][0]) <= neckWidth * 1.12) neckEnd++;
  const neckY = Math.floor((neck + neckEnd) / 2);
  const shoulder = band(neckEnd, armpit, y => rows[y].length === 1 && span(rows[y][0]) > neckWidth * 1.3);
  expect(span(shoulder) >= 2, '双肩轮廓无法确认');
  const joints = { head: [px(centre(rows[neckY])), neckY] };
  const limbs = [];
  for (const side of [0, 1]) {
    const prefix = side ? '' : 'back_',
      arm = prefix + 'arm',
      leg = prefix + 'leg';
    const sideIndex = side ? 2 : 0;
    const branch = rows[armpit][sideIndex];
    const thickness = sample(armpit, waist, y => span(rows[y][sideIndex]));
    const shoulderY = px(shoulder[0] + Math.min(thickness / 2, span(shoulder) * 0.55));
    const shoulderX = px(rows[shoulderY][0][side] + ((side ? -1 : 1) * thickness) / 2);
    joints[arm] = [shoulderX, shoulderY];
    const thigh = legsAt(hip)[side];
    const legWidth = sample(hip, foot, y => span(legsAt(y)[side]));
    const hipY = hip - Math.max(1, px(Math.min(legWidth * 0.55, (hip - shoulderY) * 0.32)));
    joints[leg] = [px(middle(thigh)), hipY];
    let hand = waist;
    while (hand < bottom && rows[hand].length >= 3) hand++;
    const a = limb(rows, armpit, hand, side, branch, joints[arm]);
    const l = limb(rows, hip, foot, side, thigh, joints[leg], legsAt);
    const elbow = prefix + 'elbow',
      knee = prefix + 'knee';
    joints[elbow] = a.joint;
    joints[knee] = l.joint;
    limbs.push({ side, arm, leg, elbow, knee, thickness, legWidth, hand, armEnd: a.end, legEnd: l.end });
  }
  const bodyY = px((joints.arm[1] + joints.leg[1] + joints.back_arm[1] + joints.back_leg[1]) / 4);
  expect(rows[bodyY].length > 0, '躯干轮廓不完整');
  joints.body = [px(centre(rows[bodyY])), bodyY];
  return { ...shape, joints, limbs, armpit, shoulder, hip };
}

export function estimateSilhouette(source) {
  const { width, height } = source;
  let automatic;
  try {
    const shape = analyze(source);
    automatic = { width, height, joints: corrected(shape) };
    if (shape.hip < shape.shoulder[0] + (shape.bottom - shape.shoulder[0]) * 0.58) return automatic;
  } catch {
    // A single attached silhouette may still support a reviewed, guided cut.
  }
  try {
    const shape = analyze(source, true);
    const joints = corrected(shape);
    checkGuides(shape, shape.guides, joints);
    return { width, height, joints, guides: shape.guides, reviewSides: shape.reviewSides };
  } catch (error) {
    // Preserve a previously valid automatic estimate for short-legged characters.
    if (automatic) return automatic;
    throw error;
  }
}

// Manual points may refine a measured chain, but never force a missing limb into existence.
function corrected(shape, correction) {
  const { mask, joints: estimated, h, limbs } = shape;
  const { joints } = correction ?? { joints: estimated };
  expect(
    (!correction || Object.keys(correction).length === 1) &&
      joints &&
      !Array.isArray(joints) &&
      typeof joints === 'object' &&
      required.every(name => Object.hasOwn(joints, name)),
    '缺少头、腰、双肩或双髋校正点'
  );
  const all = { ...estimated };
  for (const [name, point] of Object.entries(joints)) {
    expect(
      Object.hasOwn(estimated, name) && Array.isArray(point) && point.length === 2 && point.every(Number.isFinite),
      '关节点名称或坐标无效'
    );
    const [x, y] = point,
      [a, b] = shape.midpoints?.[name] ?? estimated[name];
    expect(
      x >= 0 &&
        x <= mask.width - 1 &&
        y >= 0 &&
        y <= mask.height - 1 &&
        mask.data[Math.floor(y) * mask.width + Math.floor(x)] === 1 &&
        Math.hypot(x - a, y - b) <= h * 0.15,
      '请把校正点放在对应部位的可见轮廓内'
    );
    all[name] = point;
  }
  const [cx, cy] = all.body;
  for (const { side, arm, leg, elbow, knee, armEnd, legEnd } of limbs) {
    expect(
      [arm, leg, elbow, knee].every(key => (side ? 1 : -1) * (all[key][0] - cx) > 0),
      '请检查左右关节的位置'
    );
    expect(
      all.head[1] < all[arm][1] &&
        all[arm][1] < cy &&
        cy < all[leg][1] &&
        all[arm][1] < all[elbow][1] &&
        all[elbow][1] < armEnd[1] &&
        all[leg][1] < all[knee][1] &&
        all[knee][1] < legEnd[1],
      '请按头、肩、腰、髋和四肢的顺序校正关节'
    );
  }
  return all;
}

// Add only hidden pixels under opaque neighbours. MotionForge's rest reconstruction
// check rejects any patch or ownership assignment which changes even one visible pixel.
function seam(width, height, name, cover, [x, y], thickness) {
  const r = Math.max(3, px(thickness * 0.8));
  return {
    name,
    coveredBy: [cover],
    area: [Math.max(0, px(x) - r), Math.max(0, px(y) - r), Math.min(width, px(x) + r), Math.min(height, px(y) + r)],
    pixels: clamp(px(thickness * 0.3), 2, 18)
  };
}
function layer(name, pivot, diameter, endName, joint, towards, rectangles) {
  return {
    name,
    parent: 'torso',
    pivot,
    joint_radius: Math.max(2, diameter * 0.82),
    rectangles,
    mesh_joint: {
      name: endName,
      pivot: joint,
      towards,
      transition: Math.max(3, diameter * 1.35),
      grid: Math.max(2, Math.ceil(diameter / 4), Math.ceil((towards[1] - pivot[1]) / 40))
    }
  };
}

function poses(actions) {
  const names = [...new Set(['idle', ...(Array.isArray(actions) && actions.length ? actions : WING_ACTIONS)])];
  expect(
    names.length <= 64 &&
      names.every(
        name =>
          typeof name === 'string' &&
          /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(name) &&
          !Object.hasOwn(Object.prototype, name)
      ),
    '动作名称无效'
  );
  const roles = {
    body: 'torso',
    head: 'head',
    arm: 'arm_front',
    back_arm: 'arm_back',
    front_leg: 'leg_front',
    back_leg: 'leg_back',
    wrist: 'front_hand'
  };
  const clips = names.map(name => {
    const clip = wingClip(name);
    for (const key of clip.keys) {
      delete key.pose.item;
      delete key.pose.cape;
      // In a front view the stride foreshortens the raised leg. Keep the other foot near the floor.
      if (clip.loop && key.pose.front_leg?.rotate) {
        const lift = key.pose.front_leg.rotate > 0 ? 'front_leg' : 'back_leg';
        const support = lift === 'front_leg' ? 'back_leg' : 'front_leg';
        key.pose.arm.rotate *= 0.46;
        key.pose.back_arm.rotate = key.pose.arm.rotate;
        key.pose.body.y = 0.005;
        key.pose[lift] = { rotate: lift === 'front_leg' ? 8 : -8, y: 0.012, scaleY: -0.04 };
        key.pose[support] = { rotate: 0, y: -0.005 };
      } else if (clip.loop && !clip.preset && key.pose.body?.y) key.pose.body.y = -0.002;
      if (key.pose.arm?.rotate) {
        key.pose.arm.rotate = clamp(key.pose.arm.rotate, -38, 44);
        key.pose.wrist ??= { rotate: key.pose.arm.rotate * 0.35 };
      }
      if (key.pose.back_arm?.rotate) {
        key.pose.back_arm.rotate = clamp(key.pose.back_arm.rotate, -38, 44);
        key.pose.back_hand = { rotate: key.pose.back_arm.rotate * 0.35 };
      }
      for (const [role, distal] of [
        ['front_leg', 'front_shin'],
        ['back_leg', 'back_shin']
      ]) {
        if (key.pose[role]?.rotate) {
          key.pose[role].rotate *= 0.46;
          key.pose[distal] = { rotate: -key.pose[role].rotate * 0.65 };
        }
      }
    }
    return clip;
  });
  return { roles, events: { hit: {} }, clips };
}

// Keep the thin shaded join between the two legs with the torso. Trace upward
// from visible thigh colours so a tunic or belt does not split when the legs move.
function legColumns({ width, height, data }, split, side, hip, hipY) {
  const rectangles = [];
  const first = side ? split : 0,
    last = side ? width : split;
  for (let x = first; x < last; x++) {
    const offset = (hip * width + x) * 4;
    let y = hip;
    while (data[offset + 3] >= 96 && y > hipY) {
      const above = ((y - 1) * width + x) * 4;
      if (
        data[above + 3] < 200 ||
        Math.abs(data[above] - data[offset]) +
          Math.abs(data[above + 1] - data[offset + 1]) +
          Math.abs(data[above + 2] - data[offset + 2]) >
          72
      )
        break;
      y--;
    }
    const prev = rectangles.at(-1);
    if (prev && prev[1] === y) prev[2] = x + 1;
    else rectangles.push([x, y, x + 1, height]);
  }
  return rectangles;
}

// A low-opacity cast shadow spanning the gap under the feet belongs to neither foot.
// Restrict the component search to the sole area to avoid capturing distant edge anti-aliasing.
function ground({ width, height, data }, shape, split, plan) {
  const { bottom, h, w } = shape;
  const mask = createMask(width, height),
    start = Math.max(0, bottom - px(h * 0.09));
  let seed = -1;
  for (let y = start; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x,
        a = data[4 * i + 3];
      if (a > 0 && a < 96) {
        mask.data[i] = 1;
        if (x === split && seed < 0) seed = y;
      }
    }
  }
  if (seed < 0 || floodFill(mask, split, seed, 2) < w * h * 0.003) return;
  for (let i = start * width; i < mask.data.length; i++) mask.data[i] = mask.data[i] === 2 ? 1 : 0;
  const [l, t, r, b] = maskBBox(mask);
  if (r - l < w * 0.32 || b - t < h * 0.009) return;
  const rectangles = [];
  for (let y = t; y < b; y++) {
    for (let x = l; x < r; ) {
      if (!mask.data[y * width + x]) {
        x++;
        continue;
      }
      const left = x;
      while (x < r && mask.data[y * width + x]) x++;
      rectangles.push([left, y, x, y + 1]);
      expect(rectangles.length <= 8192, '脚下阴影轮廓过于复杂');
    }
  }
  plan.parts.push({ name: 'ground_shadow', binding: 'rigid', pivot: [split, seed], rectangles });
  plan.drawOrder.unshift('ground_shadow');
  // Reconstruct only pixels fully hidden by the feet. Translucent contour pixels must remain unchanged.
  const patch = createRaster(r - l, b - t);
  let painted = 0;
  for (let y = seed; y < b; y++) {
    const reference = 4 * (y * width + split);
    if (!mask.data[reference / 4]) continue;
    const ry = (2 * y + 1 - seed - b) / (b - seed);
    const radius = (r - l) * 0.5 * Math.sqrt(1 - ry * ry);
    for (let x = l; x < r; x++) {
      if (Math.abs(x - (l + r) * 0.5) > radius || data[4 * (y * width + x) + 3] !== 255) continue;
      patch.data.set(data.subarray(reference, reference + 4), 4 * ((y - t) * (r - l) + x - l));
      painted++;
    }
  }
  if (painted)
    plan.underlaps.push({
      name: 'ground_shadow',
      coveredBy: ['leg_front', 'leg_back'],
      area: [l, t, r, b],
      patch: 'ground.png'
    });
  return patch;
}

export function silhouettePlan(source, correction, actions) {
  const guided = correction && Object.hasOwn(correction, 'guides');
  if (guided)
    expect(Object.keys(correction).length === 2 && Object.hasOwn(correction, 'joints'), '请同时给出关节和分界线');
  const shape = analyze(source, !!guided);
  const joints = corrected(shape, guided ? { joints: correction.joints } : correction);
  const guides = correction?.guides;
  if (guided) checkGuides(shape, guides, joints);
  const { width, height } = source;
  const { limbs, armpit, rows, shoulder } = shape;
  const split = px((joints.leg[0] + joints.back_leg[0]) / 2);
  const parts = [{ name: 'torso', pivot: joints.body }],
    underlaps = [];
  const arms = [];
  for (const { side, arm, leg, elbow, knee, thickness, legWidth, hand, armEnd, legEnd } of limbs) {
    const suffix = side ? 'front' : 'back';
    const legName = 'leg_' + suffix;
    const hipY = px(joints[leg][1]);
    parts.push(
      layer(
        legName,
        joints[leg],
        legWidth,
        suffix + '_shin',
        joints[knee],
        legEnd,
        guided
          ? [[side ? split : 0, guides.hem, side ? width : split, height]]
          : legColumns(source, split, side, shape.hip, hipY)
      )
    );
    underlaps.push(seam(width, height, legName, 'torso', [joints[leg][0], shape.hip], legWidth));

    const armName = 'arm_' + suffix;
    if (guided) {
      const line = side ? guides.right : guides.left;
      const rectangles = sleeve(width, side, line);
      // The confirmed seam determines the visible elbow width. Median sampling
      // keeps a cuff or a stray spike from setting the blend radius and grid.
      const widths = [];
      const radius = Math.max(1, px(thickness / 4));
      for (const [left, y, right] of rectangles) {
        if (Math.abs(y - joints[elbow][1]) > radius) continue;
        const run = rows[y].find(([a, b]) => a <= joints[elbow][0] && b > joints[elbow][0]);
        if (run) {
          const size = Math.min(right, run[1]) - Math.max(left, run[0]);
          if (size > 0) widths.push(size);
        }
      }
      const diameter = widths.length ? clamp(median(widths), thickness * 0.7, thickness * 1.4) : thickness;
      arms.push(layer(armName, joints[arm], diameter, suffix + '_hand', joints[elbow], armEnd, rectangles));
      continue;
    }
    const rectangles = [];
    const sign = side ? 1 : -1;
    // Track the large gap next to the trunk instead of confusing finger gaps with the arm boundary.
    function rowGap(row, fallback) {
      let gap = 0;
      for (let i = 1; i < row.length; i++) {
        const left = row[i - 1][1],
          right = row[i][0];
        if ((side ? left > split : right < split) && right - left > gap) {
          gap = right - left;
          fallback = (left + right) / 2;
        }
      }
      return fallback;
    }
    const gap = rowGap(rows[armpit], joints[arm][0] - (sign * thickness) / 2);
    let track = gap;
    const seamX = joints[arm][0] - sign * thickness * 0.82;
    const start = Math.max(px(joints.head[1]), shoulder[0] - px(thickness * 0.22));
    for (let y = start; y < Math.min(height, hand + Math.max(2, px(thickness * 0.09))); y++) {
      if (y >= armpit && y < hand) track = rowGap(rows[y], track);
      const cut = y < armpit ? seamX + ((gap - seamX) * (y - start)) / (armpit - start) : track;
      const x = clamp(px(cut), 1, width - 1);
      const left = side ? x : 0,
        right = side ? width : x;
      const prior = rectangles.at(-1);
      if (prior && prior[0] === left && prior[2] === right) prior[3] = y + 1;
      else rectangles.push([left, y, right, y + 1]);
    }
    arms.push(layer(armName, joints[arm], thickness, suffix + '_hand', joints[elbow], armEnd, rectangles));
    underlaps.push(seam(width, height, 'torso', armName, joints[arm], thickness));
  }
  const neckY = px(joints.head[1]);
  const neckWidth = span(rows[shape.joints.head[1]][0]);
  parts.push(...arms, {
    name: 'head',
    parent: 'torso',
    pivot: joints.head,
    joint_radius: Math.max(2, neckWidth),
    rectangles: [[0, 0, width, neckY]]
  });
  underlaps.push(seam(width, height, 'torso', 'head', joints.head, neckWidth));
  const plan = {
    size: [width, height],
    parts,
    drawOrder: ['leg_back', 'leg_front', 'torso', 'arm_back', 'arm_front', 'head'],
    underlaps
  };
  const groundPatch = ground(source, shape, split, plan);
  const { patches, repairedPixels } = repairOcclusions(source, plan, shape, joints, guides?.hem ?? shape.hip);
  function report(images) {
    const count = ({ data }) => {
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]) n++;
      return n;
    };
    const overlapPixels = [...images.values()].reduce((n, image) => n + count(image), 0) - count(source);
    expect(overlapPixels > 0, '关节附近缺少可用于补齐边缘的不透明像素');
    return {
      input: 'silhouette',
      layers: parts.length,
      joints,
      estimatedPivots: Object.keys(shape.joints),
      overlapPixels,
      repairedPixels,
      ...(guided ? { reviewSides: shape.reviewSides } : {}),
      guided: !!guided
    };
  }
  return { plan, brief: poses(actions), report, groundPatch, patches };
}
