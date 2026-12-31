// SPDX-License-Identifier: Apache-2.0
// A point survey after animation and IK. No renderer, playback clock or corrective pose.
const origin = [0, 0, 0];
const finite = Number.isFinite;
const vector = p => p?.length === 3 && p.every(finite);

// The atelier binds four float weights to each garment vertex. Read just the
// requested vertices, without advancing the renderer's skeleton frame cache.
function skin(W, mesh, vertex) {
  const { geometry, skeleton, bindMatrix } = mesh;
  const p = geometry.getAttribute('position'),
    j = geometry.getAttribute('joints'),
    w = geometry.getAttribute('weights');
  if (
    !skeleton ||
    geometry.isDisposed ||
    vertex >= geometry.vertexCount ||
    p?.itemSize !== 3 ||
    j?.itemSize !== 4 ||
    w?.itemSize !== 4 ||
    j.normalized ||
    !(w.data instanceof Float32Array)
  )
    throw new RangeError('Expected an atelier skin vertex');
  const point = W.vec3TransformMat4([], p.data.subarray(vertex * 3, vertex * 3 + 3), bindMatrix);
  const out = [0, 0, 0];
  let total = 0;
  for (let k = vertex * 4; k < vertex * 4 + 4; k++) {
    const weight = w.data[k];
    if (weight === 0) continue;
    const joint = j.data[k],
      bone = skeleton.bones[joint];
    if (!bone || !(weight > 0)) throw new RangeError('Invalid skin influence');
    const inverse = skeleton.inverseBindMatrices.subarray(joint * 16, joint * 16 + 16);
    const world = bone.localToWorld([], W.vec3TransformMat4([], point, inverse));
    for (let i = 0; i < 3; i++) out[i] += world[i] * weight;
    total += weight;
  }
  if (Math.abs(total - 1) > 0.001) throw new RangeError('Invalid skin weights');
  return out;
}

function reader(W, { node, offset = origin, mesh, vertex }) {
  if (node instanceof W.Object3D && mesh === undefined && vector(offset)) {
    return () => node.localToWorld([], offset);
  }
  if (mesh instanceof W.Mesh3D && node === undefined && Number.isSafeInteger(vertex) && vertex >= 0) {
    return () => skin(W, mesh, vertex);
  }
  throw new TypeError('Expected a node and local offset, or a skin and vertex');
}

function marker(W, root, id, size) {
  class Guide extends W.LineHelper3D {
    update(a, b, failed) {
      if (!a) return;
      const ends = [a, b].map(p => root.worldToLocal([], p));
      this.segment(0, ...ends);
      for (const [i, p] of ends.entries()) {
        for (let axis = 0; axis < 3; axis++) {
          const low = p.slice(),
            high = p.slice();
          low[axis] -= size;
          high[axis] += size;
          this.segment(1 + i * 3 + axis, low, high);
        }
      }
      this.material.color.set(failed ? [1, 0.05, 0.01] : [0.1, 1, 0.45]);
      this.renderOrder = failed ? 10001 : 10000;
      this.commit();
      this.visible = true;
    }
  }
  const line = root.addChild(new Guide(7, 0xffffff, 'contact-' + id));
  line.pickable = false;
  line.material.depthTest = line.material.depthWrite = line.material.toneMapped = false;
  line.material.alphaMode = 'blend';
  return line;
}

const metrics = {
  distance: (x, y, z) => Math.hypot(x, y, z),
  xy: (x, y) => Math.hypot(x, y),
  x: x => x,
  y: (x, y) => y,
  z: (x, y, z) => z
};

function compile(W, spec, readers, ids) {
  const {
    id,
    action,
    a,
    b,
    space,
    metric = 'distance',
    radius = 0,
    overlap = 0,
    start = 0,
    end = Infinity,
    min = 0,
    max = Infinity,
    contact,
    camera
  } = spec;
  if (
    !id ||
    typeof id !== 'string' ||
    ids.has(id) ||
    typeof action !== 'string' ||
    !action ||
    !readers.has(a) ||
    !readers.has(b) ||
    typeof metric !== 'string' ||
    !Object.hasOwn(metrics, metric) ||
    (space != null && !(space instanceof W.Object3D)) ||
    (camera != null && typeof camera !== 'string')
  )
    throw new TypeError('Invalid contact rule or point');
  if (
    ![start, min, overlap, radius].every(finite) ||
    start < 0 ||
    !(end > start) ||
    typeof end !== 'number' ||
    !(max >= min) ||
    typeof max !== 'number' ||
    overlap < 0 ||
    radius < 0 ||
    (contact !== undefined && !finite(contact))
  )
    throw new RangeError('Invalid contact interval or clearance');
  ids.add(id);
  const labels = {
    id,
    action,
    a,
    b,
    metric,
    radius,
    overlap,
    start,
    end: finite(end) ? end : null,
    min,
    max: finite(max) ? max : null,
    contact,
    camera
  };
  return { labels, space, end, max, measure: metrics[metric] };
}

function collect(rule, a, b, frame, time) {
  const { labels, space, measure, stats } = rule;
  const p = space ? space.worldToLocal([], a) : a;
  const q = space ? space.worldToLocal([], b) : b;
  const gap = measure(p[0] - q[0], p[1] - q[1], p[2] - q[2]) - labels.radius;
  if (!finite(gap)) throw new RangeError('Non-finite gap for ' + labels.id);
  const lower = labels.min - labels.overlap;
  // A centre distance cannot fall below zero. When the lower limit is
  // intrinsic, an exact grip is the best fit and the widest gap is worst.
  const intrinsic = (labels.metric === 'distance' || labels.metric === 'xy') && lower <= -labels.radius;
  const margin = intrinsic && finite(rule.max) ? rule.max - gap : Math.min(gap - lower, rule.max - gap);
  const deviation = Math.max(0, -margin);
  stats.samples++;
  if (deviation > 0) stats.violations++;
  stats.minGap = Math.min(stats.minGap ?? gap, gap);
  stats.maxGap = Math.max(stats.maxGap ?? gap, gap);
  if (!stats.worst || margin < stats.worst.margin) stats.worst = { frame, time, gap, margin, deviation, a, b };
  if (labels.contact !== undefined && gap <= labels.contact) {
    stats.contactFrames++;
    if (rule.run?.last !== frame - 1) rule.run = { first: frame, frames: 0 };
    rule.run.last = frame;
    rule.run.frames++;
    if (!stats.longest || rule.run.frames > stats.longest.frames) stats.longest = { ...rule.run };
  } else rule.run = null;
  return deviation > 0;
}

// Times are seconds in [start, end). Signed axes measure a minus b. Distances,
// radii and the allowed overlap are in the chosen node's units (world by default).
// A contact threshold counts proximity independently of a required release gap.
// Call sample({action, frame, time}) once per step. A missing frame breaks
// the streak. Set a camera preset name per rule. The lowest signed margin
// selects the worst frame, with world-space endpoints even for local checks.
export function createContactCheck(W, { points, rules, debugRoot, markerSize = 0.006, enabled = true }) {
  if (debugRoot != null && !(debugRoot instanceof W.Object3D)) throw new TypeError('Expected a debug root');
  if (!finite(markerSize) || markerSize <= 0 || !rules.length) throw new RangeError('Invalid marker or rules');
  const readers = new Map(Object.entries(points).map(([key, value]) => [key, reader(W, value)]));
  const ids = new Set();
  const checks = rules.map(rule => compile(W, rule, readers, ids));
  let disposed = false;
  function clear(rule) {
    if (rule.line) rule.line.visible = false;
    rule.run = null;
  }
  function reset() {
    for (const rule of checks) {
      clear(rule);
      rule.stats = {
        samples: 0,
        violations: 0,
        minGap: null,
        maxGap: null,
        worst: null,
        contactFrames: 0,
        longest: null
      };
    }
  }
  reset();
  return {
    reset,
    setEnabled(value) {
      enabled = !!value;
      if (!enabled) checks.forEach(clear);
    },
    sample(input) {
      if (disposed || !enabled) return 0;
      const { action, frame, time } = input;
      const validFrame = Number.isSafeInteger(frame) && frame >= 0;
      if (!action || typeof action !== 'string' || !validFrame || !finite(time) || time < 0) {
        throw new RangeError('Expected an action, frame and time');
      }
      const cache = new Map();
      function read(key) {
        if (!cache.has(key)) {
          const point = readers.get(key)();
          if (!vector(point)) throw new RangeError('Invalid contact point ' + key);
          cache.set(key, point);
        }
        return cache.get(key);
      }
      let count = 0;
      for (const rule of checks) {
        const spec = rule.labels;
        if (action !== spec.action || time < spec.start || time >= rule.end) {
          clear(rule);
          continue;
        }
        const a = read(spec.a),
          b = read(spec.b);
        const failed = collect(rule, a, b, frame, time);
        if (debugRoot) {
          rule.line ??= marker(W, debugRoot, spec.id, markerSize);
          rule.line.update(a, b, failed);
        }
        count++;
      }
      return count;
    },
    report() {
      return checks.map(({ labels, stats }) => {
        const { worst, longest } = stats;
        return {
          ...labels,
          ...stats,
          status: !stats.samples ? 'untested' : stats.violations ? 'failed' : 'passed',
          worst: worst && { ...worst, a: worst.a.slice(), b: worst.b.slice() },
          longest: longest && { ...longest }
        };
      });
    },
    dispose() {
      disposed = true;
      readers.clear();
      debugRoot = null;
      for (const rule of checks) {
        rule.line?.removeFromParent().dispose();
        rule.line = rule.space = rule.run = null;
      }
    }
  };
}
