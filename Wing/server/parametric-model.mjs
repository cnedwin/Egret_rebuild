// SPDX-License-Identifier: Apache-2.0
// The model provider supplies data only. The same validated surfaces feed contact checks, the preview and the GLB.
import { isDeepStrictEqual } from 'node:util';
import { settleParts } from './model-check.mjs';
import { firstLook } from './first-look.mjs';

const MAX_PARTS = 64,
  MAX_TRIANGLES = 32768,
  PART_TRIANGLES = 8192;
export const PARAMETRIC_MODEL_PROMPT = `Design a distinctive game-ready 3D asset. Return only JSON {"parts":[...]}, never code, URLs or commentary.
Read the silhouette from the front, side and back. Give one large mass a clear gesture, add medium supporting forms and reserve small, high-contrast details for the focal point. Keep quieter areas and deliberate negative space. Carve the profile with a few well-placed loft sections. For a bevel put a narrower ring close to the rim. Terminate fins and trim in tapered tips or flush caps. Let roots penetrate the host slightly. Recess a seam or overlap a cuff at a joint. Avoid coincident surfaces, buried details and uniform rows of primitives. All parts must join into one whole: Wing moves a part, or a group of parts, that stands apart until it touches the rest, so give a hovering piece a thin support.
Choose the parts before writing them: the face, hands or other focal point first, then the outline, then trim. Small repeated trim can be a painted band. Give a hard-edged subject planes and crisp edges with boxes, or with round shapes of few sides and "smooth":false. Swollen round lofts everywhere read as inflated.
Paint a coherent light-to-dark hierarchy. For a large surface use a cooler shadow below and a lighter plane above, or fade from root to tip. Let light catch the bevels. Give each material its own finish. Skin, fur, cloth, leather, stone and raw wood are matte: metallic 0, roughness 0.7 to 1, no clearcoat. Keep metal, polish and clearcoat for what is metal, polished, wet or lacquered. One sheen over the whole model reads as plastic. Keep emissive accents small. Check that the focal detail remains visible after rotating the model.
Example curved part:
{"name":"fin","shape":"loft","sections":[[0,0,0,0.3,0.1],[0.12,0.45,0,0.26,0.08],[0.45,1,0,0,0]],"sides":16,"steps":3,"caps":true,"smooth":true,"rotation":[0,0,-65],"pos":[0.35,0.6,0],"color":"#2082ae","metallic":0,"roughness":0.75,"emissive":0,"paint":{"axis":"y","low":"#133b63","high":"#67c7da"}}
Optional paint blends from low through color to high on existing vertices. Give low and/or high (#RRGGBB), or a pattern. Axis "height" (default) follows vertical after rotation, "x", "y", "z" follow local axes. Patterns "rim" (both ends of the axis), "bands" (stripes across it), "veins" (flowing grain), "flecks" (spots) require accent (#RRGGBB), with optional strength 0..1 and integer frequency 1..8, for example {"pattern":"bands","accent":"#a6efdc","strength":0.35,"frequency":2}. Use a pattern where the material has one, with 1–3 broad repeats on curved surfaces with enough rings. Boxes have only corners; use simple gradients there. clearcoat and clearcoatRoughness are optional 0..1, and without them a part has no coat. Write metallic and roughness on every part: left out they are 0.15 and 0.65.
Use unique names, +Y up, +Z forward, base on y=0. Each shape is loft, sphere, cylinder, cone or box. Only use the fields shown and optional "scale":[1,1,1]. Primitives are centered unit shapes, so scale gives full dimensions. For a loft use 2–32 local elliptical sections [x,y,z,rx,rz] in increasing Y (minimum gap 0.0001), shifting x and z for bends. Both radii are positive except a pointed end can use two zeros. At least one ring must have width. Only loft accepts sections, steps (1–8) and caps. Round shapes accept sides (3–48) and smooth. A box takes neither. Scale, then rotate about local origin in X, Y, Z order (degrees -360..360), then add pos. Coordinates within ±100, positive sizes 0.001..100, metallic, roughness and emissive 0..1, color #RRGGBB.
Fit 1–${MAX_PARTS} parts and at most ${MAX_TRIANGLES} triangles total, ${PART_TRIANGLES} per part. A loft costs up to 2 × sides × (steps × (sections.length - 1) + 1). Use only as much detail as the subject needs.`;

// Keep the recipe schema and user request identical for local and hosted planners.
export function modelDesignRequest(label, prompt) {
  return {
    systemPrompt: PARAMETRIC_MODEL_PROMPT + '\n' + firstLook({ label, intent: prompt, asset: true }),
    userPrompt: `Design a 3D game asset for "${label}": ${prompt}`
  };
}

// `reason` alone is what the creator is shown and what goes back to the model for a corrected plan.
function check(ok, reason) {
  if (!ok) throw Object.assign(new Error('无效的三维模型方案 · ' + reason), { code: 'MODEL_PLAN_INVALID', reason });
}
// A model gets one chance to correct its plan, so the problems of all parts are told together rather than the first.
function readAll(items, read) {
  const problems = [];
  const results = Array.from(items, (item, i) => {
    try {
      return read(item, i);
    } catch (error) {
      if (error?.code !== 'MODEL_PLAN_INVALID') throw error;
      problems.push(error.reason);
    }
  });
  const more = problems.length - 8;
  check(!problems.length, problems.slice(0, 8).join('；') + (more > 0 ? '；另有 ' + more + ' 处问题' : ''));
  return results;
}
function fields(obj, allowed, where) {
  check(
    obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      [Object.prototype, null].includes(Object.getPrototypeOf(obj)),
    where + ' 需要 JSON 对象'
  );
  for (const k of Reflect.ownKeys(obj)) {
    check(allowed.includes(k), where + ' 包含不支持的字段 ' + String(k).slice(0, 50));
    const desc = Object.getOwnPropertyDescriptor(obj, k);
    check(desc.enumerable && desc.value !== undefined, where + ' 需要 JSON 数据');
  }
}
// Direct callers may pass objects too. Only ordinary dense JSON arrays are admitted, without getters or extra keys.
function dataArray(value, min, max = min) {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length < min ||
    value.length > max ||
    Reflect.ownKeys(value).length !== value.length + 1
  )
    return false;
  for (let i = 0; i < value.length; i++)
    if (Object.getOwnPropertyDescriptor(value, i)?.value === undefined) return false;
  return true;
}
function editableFields(shape) {
  const allowed = [
    'pos',
    'rotation',
    'scale',
    'color',
    'metallic',
    'roughness',
    'emissive',
    'paint',
    'clearcoat',
    'clearcoatRoughness'
  ];
  if (shape !== 'box') allowed.push('sides', 'smooth');
  if (shape === 'loft') allowed.push('sections', 'steps', 'caps');
  return allowed;
}
function number(value, lo, hi, key) {
  check(Number.isFinite(value) && value >= lo && value <= hi, key + ' 应为 ' + lo + ' 到 ' + hi + ' 之间的有限数');
  return value;
}
function vector(values, min, max, key) {
  check(dataArray(values, 3), key + ' 应包含三个数');
  return Array.from(values, v => number(v, min, max, key));
}
function readAnswer(answer) {
  let plan = answer;
  if (typeof answer === 'string') {
    check(answer.length <= 131072, 'JSON 超过长度限制');
    // A sentence before or after the one fenced block is no part of the plan, and no reason to ask again. Two blocks,
    // or words around bare JSON, leave it open which plan is meant.
    const text = answer.trim();
    const open = text.startsWith('{') ? -1 : text.indexOf('```');
    const fenced = open >= 0 ? text.slice(open + 3, text.lastIndexOf('```')).replace(/^json/i, '') : '';
    const json = fenced || text;
    try {
      plan = JSON.parse(json);
    } catch (error) {
      // The parser quotes the text it stopped at. The creator is told the place alone, or that the answer was cut off.
      const at = Number(/ position (\d+)/.exec(error.message)?.[1] ?? NaN);
      const unclosed = open >= 0 && text.lastIndexOf('```') === open;
      const cut = unclosed || at >= json.length || /end of JSON/.test(error.message);
      const where = cut ? '，内容在结尾前中断' : at >= 0 ? `，第 ${at + 1} 个字符附近有误` : '';
      check(false, '无法解析完整的 JSON' + where);
    }
  }
  return plan;
}
const paintKeys = ['axis', 'low', 'high', 'pattern', 'accent', 'strength', 'frequency'];
const hexColor = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);

function paintOf(paint, name) {
  if (paint === undefined) return;
  fields(paint, paintKeys, name + ' paint');
  const { axis = 'height', low, high, pattern, accent, strength = 0.35, frequency = 3 } = paint;
  check(['height', 'x', 'y', 'z'].includes(axis), name + ' paint.axis 应为 height、x、y 或 z');
  for (const key of ['low', 'high', 'accent'])
    if (paint[key] !== undefined) check(hexColor(paint[key]), name + ' paint.' + key + ' 应为 #RRGGBB');
  if (pattern !== undefined) {
    check(
      ['rim', 'bands', 'veins', 'flecks'].includes(pattern) && accent !== undefined,
      name + ' 需要支持的 pattern 和 accent'
    );
    number(strength, 0, 1, name + ' paint.strength');
    check(Number.isInteger(frequency) && frequency >= 1 && frequency <= 8, name + ' paint.frequency 应为 1–8 的整数');
    return { axis, low, high, pattern, accent, strength, frequency };
  }
  check(
    (low !== undefined || high !== undefined) &&
      accent === undefined &&
      paint.strength === undefined &&
      paint.frequency === undefined,
    name + ' 渐变需要 low 或 high，图案参数需要 pattern'
  );
  return { axis, low, high };
}

function planOf(plan) {
  fields(plan, ['parts'], '方案');
  check(dataArray(plan.parts, 1, MAX_PARTS), 'parts 应为 1–' + MAX_PARTS + ' 个部件');
  const names = new Set();
  return readAll(plan.parts, (part, i) => {
    const key = 'parts[' + i + ']';
    const shapeValue = part && Object.getOwnPropertyDescriptor(part, 'shape')?.value;
    fields(part, ['name', 'shape', ...editableFields(shapeValue)], key);
    const {
      name = 'part_' + i,
      shape,
      pos = [0, 0, 0],
      scale = [1, 1, 1],
      rotation = [0, 0, 0],
      color = '#99aabb',
      metallic = 0.15,
      roughness = 0.65,
      emissive = 0,
      clearcoat = 0,
      clearcoatRoughness = 0.1,
      sides = 16,
      steps = 3,
      caps = true,
      smooth = true
    } = part;
    check(
      typeof name === 'string' && name.length <= 80 && name.trim() && !names.has(name),
      key + ' 需要唯一的部件名，最多 80 个字符'
    );
    names.add(name);
    check(
      ['loft', 'box', 'sphere', 'cone', 'cylinder'].includes(shape),
      key + ' 的 shape 应为 loft、box、sphere、cone 或 cylinder'
    );
    check(hexColor(color), name + ' color 应为 #RRGGBB');
    check(typeof caps === 'boolean' && typeof smooth === 'boolean', name + ' caps 和 smooth 应为布尔值');
    check(Number.isInteger(sides) && sides >= 3 && sides <= 48, name + ' sides 应为 3–48 的整数');
    check(Number.isInteger(steps) && steps >= 1 && steps <= 8, name + ' steps 应为 1–8 的整数');
    const sections = shape === 'loft' ? validatedSections(part.sections, name) : undefined;
    return {
      name,
      shape,
      color,
      paint: paintOf(part.paint, name),
      clearcoat: number(clearcoat, 0, 1, name + ' clearcoat'),
      clearcoatRoughness: number(clearcoatRoughness, 0, 1, name + ' clearcoatRoughness'),
      sections,
      sides,
      steps,
      caps,
      smooth,
      pos: vector(pos, -100, 100, name + ' pos'),
      scale: vector(scale, 0.001, 100, name + ' scale'),
      rotation: vector(rotation, -360, 360, name + ' rotation'),
      metallic: number(metallic, 0, 1, name + ' metallic'),
      roughness: number(roughness, 0, 1, name + ' roughness'),
      emissive: number(emissive, 0, 1, name + ' emissive')
    };
  });
}

// Keep the original local parameters so the next edit does not bake contact corrections or optional defaults
// into the recipe. The caller compiles the final recipe to enforce the same geometry and budget checks.
function recipeParts(answer) {
  const recipe = readAnswer(answer);
  const normalized = planOf(recipe);
  const parts = recipe.parts.map((part, i) => ({ ...part, name: normalized[i].name }));
  return { parts, normalized };
}

export function modelRecipe(answer) {
  return structuredClone({ parts: recipeParts(answer).parts });
}

export function refineRecipe(recipe, answer) {
  const update = readAnswer(answer);
  fields(update, ['edits'], '局部修改');
  // No edit is the answer the model is told to give when none fits: a refusal, which asking again would not change.
  if (dataArray(update.edits, 0))
    throw Object.assign(new Error('没有适合的局部修改'), {
      code: 'MODEL_PLAN_INVALID',
      reason: '模型没有找到适合的局部修改',
      declined: true
    });
  check(dataArray(update.edits, 1, 16), '每次只可精修 1–16 个部件');
  const { parts, normalized: before } = recipeParts(recipe);
  const next = { parts };
  const remaining = new Map(before.map(({ name }, i) => [name, i]));
  const touched = readAll(update.edits, edit => {
    fields(edit, ['name', 'set'], '部件修改');
    check(typeof edit.name === 'string', '部件修改的 name 应为已有部件的名称');
    const name = edit.name.slice(0, 80);
    const index = remaining.get(edit.name);
    check(index !== undefined, '部件名不存在或重复：' + name);
    remaining.delete(edit.name);
    const part = next.parts[index];
    fields(edit.set, editableFields(part.shape), name + ' 的 set');
    check(Object.keys(edit.set).length > 0, name + ' 的 set 不能为空');
    next.parts[index] = { ...part, ...edit.set };
    if (edit.set.paint === null) delete next.parts[index].paint;
    else if (edit.set.paint !== undefined) {
      fields(edit.set.paint, paintKeys, name + ' 的 set.paint');
      next.parts[index].paint = { ...part.paint, ...edit.set.paint };
    }
    return index;
  });
  const after = planOf(next);
  // An edit that repeats a part's values does no harm beside one that changes something.
  const same = touched.filter(index => isDeepStrictEqual(before[index], after[index]));
  check(same.length < touched.length, '部件参数未改变：' + same.map(index => before[index].name).join('、'));
  return structuredClone(next);
}

function validatedSections(sections, name) {
  check(dataArray(sections, 2, 32), name + ' 需要 2–32 个放样截面');
  let prev = -Infinity,
    hasRing = false;
  for (const s of sections) {
    check(dataArray(s, 5), name + ' 的截面应为 [x,y,z,rx,rz]');
    vector(s.slice(0, 3), -100, 100, name + ' sections');
    check(s[1] - prev >= 0.0001, name + ' 的截面 Y 应严格递增，间隔至少 0.0001');
    prev = s[1];
    if (s[3] === 0 && s[4] === 0) check(s === sections[0] || s === sections.at(-1), name + ' 只有首尾可以封尖');
    else {
      number(s[3], 0.001, 100, name + ' rx');
      number(s[4], 0.001, 100, name + ' rz');
      hasRing = true;
    }
  }
  check(hasRing, name + ' 至少需要一个非尖截面');
  return sections;
}

// Monotone cubic Hermite interpolation, parameterized by height. Stop the tangent at an extremum so that
// decreasing radii never overshoot a tip. The same section convention is used by the in-game modeling kit.
function loftRings({ sections, steps }) {
  const slopes = sections.slice(1).map((b, i) => b.map((v, k) => (v - sections[i][k]) / (b[1] - sections[i][1])));
  const tangents = sections.map((_, i) => {
    if (!i) return slopes[0];
    if (i === slopes.length) return slopes[i - 1];
    return slopes[i - 1].map((a, k) => {
      const b = slopes[i][k];
      return a * b > 0 ? (2 * a * b) / (a + b) : 0;
    });
  });
  const result = [sections[0]];
  for (let i = 0; i < slopes.length; i++) {
    const a = sections[i],
      b = sections[i + 1],
      dy = b[1] - a[1];
    for (let j = 1; j < steps; j++) {
      const t = j / steps,
        u = 1 - t;
      result.push(
        a.map((v, k) =>
          k === 1
            ? v + t * dy
            : v + (b[k] - v) * t * t * (3 - 2 * t) + dy * t * u * (u * tangents[i][k] - t * tangents[i + 1][k])
        )
      );
    }
    result.push(b);
  }
  return result;
}

function ringsFor(part) {
  if (part.shape === 'loft') return loftRings(part);
  if (part.shape === 'sphere') {
    const bands = Math.max(6, Math.ceil(part.sides / 4) * 2);
    return Array.from({ length: bands + 1 }, (_, j) => {
      const angle = (Math.PI * j) / bands;
      const r = j === 0 || j === bands ? 0 : 0.5 * Math.sin(angle);
      return [0, -0.5 * Math.cos(angle), 0, r, r];
    });
  }
  const top = part.shape === 'cone' ? 0 : 0.5;
  return [
    [0, -0.5, 0, 0.5, 0.5],
    [0, 0.5, 0, top, top]
  ];
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((v, k) => v - b[k]);
const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];
function unit(a) {
  const d = Math.hypot(...a);
  check(d > 0 && Number.isFinite(d), '截面或部件尺寸过小，请增大');
  return a.map(v => v / d);
}

// Shared positions on a UV seam receive the same weighted normal. Keep caps, box faces and sharp bends split.
function geometry(part) {
  const positions = [],
    uvs = [],
    groups = [],
    faces = [];
  function vertex(point, u, v, share) {
    const index = positions.length;
    positions.push(point.map(Math.fround));
    uvs.push([u, v]);
    groups.push(share === undefined ? [] : groups[share]);
    return index;
  }
  function face(a, b, c) {
    const n = unit(cross(sub(positions[b], positions[a]), sub(positions[c], positions[a])));
    const ids = [a, b, c];
    const corners = ids.map((id, j) => {
      const choices = groups[id];
      let group = part.smooth && choices.find(g => g.normals.every(normal => dot(normal, n) >= 0.5 - 1e-7));
      if (!group) {
        group = { normals: [], sum: [0, 0, 0], outputs: new Map() };
        choices.push(group);
      }
      const e = sub(positions[ids[(j + 1) % 3]], positions[id]),
        f = sub(positions[ids[(j + 2) % 3]], positions[id]);
      const angle = Math.atan2(Math.hypot(...cross(e, f)), dot(e, f));
      group.normals.push(n);
      for (let k = 0; k < 3; k++) group.sum[k] += angle * n[k];
      return { id, group };
    });
    faces.push(corners);
  }
  if (part.shape === 'box') {
    for (let axis = 0; axis < 3; axis++)
      for (const sign of [-1, 1]) {
        const first = positions.length;
        for (const [u, v] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1]
        ]) {
          const p = [];
          p[axis] = sign * 0.5;
          p[(axis + 1) % 3] = (u - 0.5) * sign;
          p[(axis + 2) % 3] = v - 0.5;
          vertex(p, u, v);
        }
        face(first, first + 1, first + 2);
        face(first, first + 2, first + 3);
      }
  } else {
    const { rings, sides: n } = part;
    const circle = Array.from({ length: n }, (_, i) => [
      Math.cos((2 * Math.PI * i) / n),
      Math.sin((2 * Math.PI * i) / n)
    ]);
    function point([x, y, z, rx, rz], i) {
      const [c, s] = circle[i % n];
      return [x + rx * c, y, z + rz * s];
    }
    for (const [j, ring] of rings.entries()) {
      const first = positions.length;
      const tip = ring[3] === 0;
      for (let i = 0; i <= n; i++)
        vertex(point(ring, i), i / n, j / (rings.length - 1), i && (tip || i === n) ? first : undefined);
      if (!j) continue;
      for (let i = 0; i < n; i++) {
        const upper = first + i,
          lower = upper - n - 1;
        // The +Y edge crossed with increasing azimuth points out. Only one triangle survives at a tip.
        if (rings[j - 1][3]) face(lower, upper, lower + 1);
        if (!tip) face(lower + 1, upper, upper + 1);
      }
    }
    if (part.caps)
      for (const [ring, top] of [
        [rings[0], false],
        [rings.at(-1), true]
      ]) {
        if (!ring[3]) continue;
        const center = vertex(ring.slice(0, 3), 0.5, 0.5);
        for (const [i, [c, s]] of circle.entries()) vertex(point(ring, i), 0.5 + c / 2, 0.5 + s / 2);
        for (let i = 0; i < n; i++) {
          const a = center + 1 + i,
            b = center + 1 + ((i + 1) % n);
          if (top) face(center, b, a);
          else face(center, a, b);
        }
      }
  }
  const points = [],
    normal = [],
    uv = [],
    indices = [];
  for (const corners of faces)
    for (const { id, group } of corners) {
      if (!group.outputs.has(id)) {
        group.outputs.set(id, points.length);
        points.push(positions[id]);
        uv.push(...uvs[id]);
        normal.push(...unit(group.sum));
      }
      indices.push(group.outputs.get(id));
    }
  return { points, normal, uv, indices };
}

// X, then Y, then Z about fixed axes. Keep the local geometry, rotation and scale editable in the GLB.
function quaternion(rotation) {
  const [a, b, c] = rotation.map(angle => (angle * Math.PI) / 360);
  const [sx, sy, sz] = [a, b, c].map(Math.sin),
    [cx, cy, cz] = [a, b, c].map(Math.cos);
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz
  ];
}
function transform(part, point) {
  const v = point.map((n, k) => n * part.scale[k]),
    q = part.quat;
  const u = cross(q, v),
    w = cross(q, u);
  return v.map((n, k) => n + 2 * (q[3] * u[k] + w[k]) + part.pos[k]);
}

function prepare(answer) {
  const parts = planOf(readAnswer(answer));
  // Bound work and memory before tessellating any part or asking the contact solver to join the model.
  const costs = readAll(parts, part => {
    let triangles = 12;
    if (part.shape !== 'box') {
      const rings = ringsFor(part);
      part.rings = rings;
      const tips = Number(!rings[0][3]) + Number(!rings.at(-1)[3]);
      triangles = part.sides * (2 * (rings.length - 1) - tips + (part.caps ? 2 - tips : 0));
    }
    check(
      triangles <= PART_TRIANGLES,
      part.name + ' 有 ' + triangles + ' 个三角形，每个部件最多 ' + PART_TRIANGLES + ' 个'
    );
    return { name: part.name, triangles };
  });
  const total = costs.reduce((sum, cost) => sum + cost.triangles, 0);
  const largest = costs.sort((a, b) => b.triangles - a.triangles).slice(0, 5);
  check(
    total <= MAX_TRIANGLES,
    '模型有 ' +
      total +
      ' 个三角形，最多 ' +
      MAX_TRIANGLES +
      ' 个，占得最多的是 ' +
      largest.map(cost => cost.name + '（' + cost.triangles + '）').join('、')
  );
  const meshes = readAll(parts, part => {
    try {
      return geometry(part);
    } catch (error) {
      check(error?.code !== 'MODEL_PLAN_INVALID', part.name + '：' + error.reason);
      throw error;
    }
  });
  for (const [i, part] of parts.entries()) {
    part.mesh = meshes[i];
    part.quat = quaternion(part.rotation);
    if (part.paint) part.mesh.paint = vertexPaint(part);
    // Flat faces repeat corners for shading. Test each source corner once for contact.
    part.contacts = Array.from(new Set(part.mesh.points), p => transform(part, p));
  }
  // Joined first and grounded after, so that a part brought into contact can be told from a model set on the ground.
  const shifts = settleParts(
    parts.map(part => ({ points: part.contacts })),
    { ground: false }
  );
  let base = Infinity;
  for (const [i, part] of parts.entries())
    for (const point of part.contacts) base = Math.min(base, point[1] + shifts[i][1]);
  for (const [i, part] of parts.entries()) {
    part.moved = shifts[i].some(shift => shift !== 0);
    part.pos = part.pos.map((n, k) => n + shifts[i][k] - (k === 1 ? base : 0));
  }
  return parts;
}

/**
 * Checks a recipe as `compileParametricModel` will, budgets, tessellation and contacts included, without writing a file.
 * Throws `MODEL_PLAN_INVALID` with its `reason`. Gives the names of the parts that stood apart from the rest, alone or
 * in a group, and that compiling moves into contact, for the creator to be told.
 */
export function checkParametricModel(recipe) {
  return { moved: prepare(recipe).flatMap(part => (part.moved ? [part.name] : [])) };
}

export function settleParametricParts(parts = []) {
  if (Array.isArray(parts) && !parts.length) return [];
  return prepare({ parts }).map(({ pos }, i) => ({ ...parts[i], pos }));
}

function channels(color) {
  return [1, 3, 5].map(k => Number.parseInt(color.slice(k, k + 2), 16));
}
function linear(channel) {
  const u = channel / 255;
  return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4;
}

// Sample a continuous field in part space, including the seam, tip and cap copies of each position.
// Height uses the transformed vertical. All other axes follow the part through a rotation.
function vertexPaint(part) {
  const { axis, low, high, pattern, accent, strength, frequency } = part.paint;
  const base = channels(part.color),
    bottom = low ? channels(low) : base,
    top = high ? channels(high) : base,
    ink = accent ? channels(accent) : base;
  const points = axis === 'height' ? part.mesh.points.map(p => transform(part, p)) : part.mesh.points;
  const k = axis === 'height' ? 1 : 'xyz'.indexOf(axis);
  const min = [0, 1, 2].map(i => Math.min(...points.map(p => p[i])));
  const span = min.map((v, i) => Math.max(...points.map(p => p[i])) - v);
  const tau = 2 * Math.PI;
  const rgb = points.map(p => {
    const coord = i => (span[i] ? (p[i] - min[i]) / span[i] : 0.5);
    const t = coord(k),
      u = coord((k + 1) % 3),
      v = coord((k + 2) % 3);
    const shade = t < 0.5 ? bottom : top;
    const weight = Math.abs(2 * t - 1);
    let mask = 0;
    if (pattern) {
      const a = tau * frequency * t;
      if (pattern === 'rim') mask = weight ** (2 + frequency * 2);
      if (pattern === 'bands') mask = (0.5 - 0.5 * Math.cos(a)) ** 2;
      if (pattern === 'veins')
        mask = (0.5 + 0.5 * Math.sin(a + 1.8 * Math.sin(tau * u) + 1.1 * Math.sin(tau * (v + 0.5 * u)))) ** 3;
      if (pattern === 'flecks')
        mask =
          (0.5 +
            0.5 * Math.sin(a + tau * v) * Math.sin(tau * (frequency * u - t)) * Math.cos(tau * (frequency * v + u))) **
          5;
      mask *= strength;
    }
    return base.map((c, i) => {
      const tone = c + (shade[i] - c) * weight;
      return tone + (ink[i] - tone) * mask;
    });
  });
  // glTF multiplies linear vertex colors by the PBR factor. Scale each channel to its own peak so a
  // dark glaze still has 256 levels. Packed RGBA8 keeps attributes aligned and costs four bytes per vertex.
  const factor = [0, 1, 2].map(i => linear(Math.max(...rgb.map(c => c[i]))));
  const rgba = new Uint8Array(4 * rgb.length);
  for (const [j, c] of rgb.entries()) {
    for (let i = 0; i < 3; i++) rgba[j * 4 + i] = factor[i] ? Math.round((255 * linear(c[i])) / factor[i]) : 0;
    rgba[j * 4 + 3] = 255;
  }
  return { rgb, factor, rgba };
}

function writeGlb(parts) {
  const chunks = [],
    bufferViews = [],
    accessors = [],
    meshes = [],
    materials = [],
    nodes = [];
  let byteOffset = 0;
  function accessor(values, width) {
    const index = width === 1;
    const packed = values instanceof Uint8Array;
    const array = packed ? values : index ? Uint16Array.from(values) : Float32Array.from(values);
    const data = Buffer.from(array.buffer);
    const pad = -data.length & 3;
    const bufferView = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: data.length, target: index ? 34963 : 34962 });
    chunks.push(data, Buffer.alloc(pad));
    byteOffset += data.length + pad;
    const id = accessors.length;
    accessors.push({
      bufferView,
      componentType: packed ? 5121 : index ? 5123 : 5126,
      ...(packed ? { normalized: true } : {}),
      count: array.length / width,
      type: index ? 'SCALAR' : 'VEC' + width
    });
    return id;
  }
  for (const [i, part] of parts.entries()) {
    const { name, quat, scale, pos, metallic, roughness, emissive, mesh } = part;
    const rgb = channels(part.color).map(linear);
    materials.push({
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [...(mesh.paint?.factor ?? rgb), 1],
        metallicFactor: metallic,
        roughnessFactor: roughness
      },
      emissiveFactor: rgb.map(c => c * emissive),
      ...(part.clearcoat > 0
        ? {
            extensions: {
              KHR_materials_clearcoat: {
                clearcoatFactor: part.clearcoat,
                clearcoatRoughnessFactor: part.clearcoatRoughness
              }
            }
          }
        : {})
    });
    const position = accessor(mesh.points.flat(), 3);
    const bounds = accessors[position];
    bounds.min = [0, 1, 2].map(k => Math.min(...mesh.points.map(p => p[k])));
    bounds.max = [0, 1, 2].map(k => Math.max(...mesh.points.map(p => p[k])));
    const attributes = { POSITION: position, NORMAL: accessor(mesh.normal, 3), TEXCOORD_0: accessor(mesh.uv, 2) };
    if (mesh.paint) attributes.COLOR_0 = accessor(mesh.paint.rgba, 4);
    meshes.push({ name, primitives: [{ attributes, indices: accessor(mesh.indices, 1), material: i }] });
    nodes.push({ name, mesh: i, translation: pos, rotation: quat, scale });
  }
  const json = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0', generator: 'Egret Wing' },
      ...(parts.some(p => p.clearcoat > 0) ? { extensionsUsed: ['KHR_materials_clearcoat'] } : {}),
      scene: 0,
      scenes: [{ nodes: nodes.map((_, i) => i) }],
      nodes,
      meshes,
      materials,
      accessors,
      bufferViews,
      buffers: [{ byteLength: byteOffset }]
    })
  );
  const pad = -json.length & 3;
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + pad + byteOffset, 8);
  header.writeUInt32LE(json.length + pad, 12);
  header.write('JSON', 16);
  const bin = Buffer.alloc(8);
  bin.writeUInt32LE(byteOffset);
  bin.write('BIN', 4);
  return Buffer.concat([header, json, Buffer.alloc(pad, 32), bin, ...chunks]);
}

// Orthographic thumbnail. Project the same transformed triangles instead of approximating the subject with icons.
// Coordinates and colours are generated here. No untrusted label, SVG, URL or script is ever copied into the SVG.
function preview(parts) {
  const view = unit([0.5, 0.35, 1]),
    right = unit(cross([0, 1, 0], view)),
    up = cross(view, right);
  const light = unit([-0.3, 0.8, 0.65]);
  const faces = [];
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const part of parts) {
    const points = part.mesh.points.map(p => transform(part, p));
    const projected = points.map(p => {
      const x = dot(p, right),
        y = -dot(p, up);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      return [x, y, dot(p, view)];
    });
    const { indices, paint } = part.mesh;
    const rgb = channels(part.color);
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2];
      const normal = unit(cross(sub(points[b], points[a]), sub(points[c], points[a])));
      if (dot(normal, view) <= 0) continue;
      const shade = 0.62 + 0.48 * Math.max(0, dot(normal, light)) + 0.4 * part.emissive;
      const tone = paint ? rgb.map((_, k) => (paint.rgb[a][k] + paint.rgb[b][k] + paint.rgb[c][k]) / 3) : rgb;
      const color = tone
        .map(v =>
          Math.min(255, Math.round(v * shade))
            .toString(16)
            .padStart(2, '0')
        )
        .join('');
      const tri = [projected[a], projected[b], projected[c]];
      faces.push({ tri, color, z: tri[0][2] + tri[1][2] + tri[2][2] });
    }
  }
  const scale = 224 / Math.max(x1 - x0, y1 - y0);
  const project = ([x, y]) =>
    (128 + (x - (x0 + x1) / 2) * scale).toFixed(2) + ',' + (128 + (y - (y0 + y1) / 2) * scale).toFixed(2);
  const paths = faces
    .sort((a, b) => a.z - b.z)
    .map(
      ({ tri, color }) =>
        '<path fill="#' + color + '" stroke="#' + color + '" d="M' + tri.map(project).join('L') + 'Z"/>'
    );
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256" stroke-width=".4" stroke-linejoin="round">' +
    paths.join('') +
    '</svg>'
  );
}

export function compileParametricModel(answer) {
  const parts = prepare(answer);
  const stats = {
    parts: parts.length,
    lofts: parts.filter(p => p.shape === 'loft').length,
    triangles: parts.reduce((sum, p) => sum + p.mesh.indices.length / 3, 0),
    vertices: parts.reduce((sum, p) => sum + p.mesh.points.length, 0)
  };
  return { glb: writeGlb(parts), previewSvg: preview(parts), stats };
}
