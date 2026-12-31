// SPDX-License-Identifier: Apache-2.0
// Assemble analytic surfaces by material. Motion samples share a vertex/index layout.

const { sin, cos, PI, hypot } = Math,
  T = PI * 2;
const minus = (a, b) => a.map((x, i) => x - b[i]);
const unit = a => {
  let s = hypot(...a) || 1;
  return a.map(x => x / s);
};
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
export function drawing(reduced = false) {
  const batches = new Map();
  const mat = (color, roughness = 0.6, metallic = 0, glow = 0) => ({ color, roughness, metallic, glow });
  // Keep mat() for older drawings. New surfaces carry their shading choice
  // through batching and worker transfer independently of UV and skinning tags.
  const surface = (materialUse, ...paint) => ({ ...mat(...paint), materialUse });
  function grid(m, nu, nv, fn, uScale = 1, uOffset = 0) {
    // Subsample the same lattice in every pose. Keep poles, seam endpoints,
    // the central meridian and the original UVs, including the eyelid rims.
    const uCount = nu,
      vCount = nv;
    const segments = n => (n < 7 ? n : n < 12 ? 6 : 2 * Math.ceil(n * 0.27));
    if (reduced) {
      nu = segments(nu);
      nv = segments(nv);
    }
    const key = JSON.stringify(m);
    if (!batches.has(key)) batches.set(key, { m, pos: [], idx: [], col: [], uv: [] });
    const { pos, idx, col, uv } = batches.get(key),
      start = pos.length / 3;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const u = nu === uCount ? i / nu : Math.round((i * uCount) / nu) / uCount,
          v = nv === vCount ? j / nv : Math.round((j * vCount) / nv) / vCount;
        const p = fn(u, v),
          k = start + j * (nu + 1) + i;
        uv.push(uOffset + u * uScale, v);
        pos.push(p[0], p[1], p[2]);
        if (p.length > 3) col.push(p[3], p[4], p[5]);
        if (j && i) idx.push(k - nu - 2, k - nu - 1, k, k - nu - 2, k, k - 1);
      }
  }
  function orb(m, x, y, z, rx, ry, rz, ax = 0, ay = 0, az = 0) {
    const r = Math.max(rx, ry, rz),
      n = r < 3 ? 10 : r < 12 ? 16 : r < 30 ? 24 : 36;
    grid(m, n, n / 2, (u, v) => {
      const a = T * u,
        b = PI * (v - 0.5);
      let i = rx * sin(a) * cos(b),
        j = ry * sin(b),
        k = rz * cos(a) * cos(b);
      [j, k] = [j * cos(ax) - k * sin(ax), k * cos(ax) + j * sin(ax)];
      [i, k] = [i * cos(ay) + k * sin(ay), k * cos(ay) - i * sin(ay)];
      return [x + i * cos(az) - j * sin(az), y + i * sin(az) + j * cos(az), z + k];
    });
  }
  function strand(m, n, trace, width, flat = 1, sides = 7) {
    let last;
    const frames = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        p = trace(t),
        d = unit(minus(trace(Math.min(1, t + 0.0001)), trace(Math.max(0, t - 0.0001))));
      const a = unit(cross(d, last ?? (Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]))),
        b = unit(cross(d, a));
      last = b.map(x => -x);
      frames.push([p, a, b]);
    }
    grid(m, sides, n, (u, t) => {
      const [p, a, b] = frames[Math.round(t * n)],
        r = typeof width === 'function' ? width(t) : width;
      return [0, 1, 2].map(i => p[i] + r * (cos(u * T) * a[i] + flat * sin(u * T) * b[i]));
    });
  }
  return { mat, surface, orb, strand, grid, batches };
}

// Shape the light response on the existing continuous skin. All coordinates
// below are millimetres on the REST mesh, shared by all expression targets.
function jawPlanes(rest, colors, chin) {
  const response = new Float32Array(rest.length);
  const smooth = u => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
  const bell = (x, r) => Math.exp(-(x * x) / (r * r));
  for (let i = 0; i < rest.length; i += 3) {
    const x = Math.abs(rest[i]),
      h = -rest[i + 1],
      z = rest[i + 2];
    if (h < 20 || h > 138 || z < -27 || z > 74 || x < 6) continue;
    // Rounded angle below the lobule, then the ascending edge toward the chin.
    const back = bell(z + 7.5, 10.4);
    const level = (chin - 94) * smooth(z / 64) + 56 + 0.478 * z + 0.0021 * z * z - 16 * back;
    const slope =
      (z > 0 && z < 64 ? ((chin - 94) * 6 * z * (1 - z / 64)) / 4096 : 0) +
      0.478 +
      0.0042 * z +
      (32 * (z + 7.5) * back) / 108.16;
    const t = (h - level) / hypot(1, slope);
    const gate = smooth((z + 15) / 23) * smooth((74 - z) / 16) * smooth((x - 6) / 19) * smooth((h - 31) / 19);
    const turn = gate * (0.078 * bell(t + 6, 8.2) - 0.097 * bell(t - 6, 7.8));
    // Restrict normal tilt to the cheek. Avoid a second specular rim along the chin.
    response[i + 1] = turn;
    response[i + 2] = turn * 0.09 * smooth((z + 6) / 25);
    // Diffuse occlusion in the hollows beneath the ear and mandible fades
    // into the changing direction of the neck muscle. This is not a screen mask.
    const neck = smooth((x - 6) / 14) * smooth((z + 27) / 17) * smooth((74 - z) / 19) * smooth((138 - h) / 24);
    const jaw =
      gate * (0.2 * smooth((t + 1.7) / 8.15) * bell(t - 10, 24) + 0.043 * bell(t - 16, 28) - 0.075 * bell(t + 5, 10));
    const lobe = 0.124 * bell(z - 3, 10) * bell(h - 33, 7) * smooth((h - 20) / 8);
    const muscle = 0.084 * bell(z - 0.365 * (h - 60), 12) - 0.042 * bell(z + 15 - 0.33 * (h - 60), 10);
    const shade =
      neck *
      (jaw +
        lobe +
        0.082 * bell(z + 3, 11) * bell(h - 45, 14) * smooth((h - 26) / 9) +
        muscle * smooth((h - 42) / 14) * smooth((t - 1) / 15) * smooth((134 - h) / 24));
    colors[i] *= 1 - 0.92 * shade;
    colors[i + 1] *= 1 - 1.07 * shade;
    colors[i + 2] *= 1 - 1.03 * shade;
  }
  return response;
}
export function normals(pos, idx, weld, field = null) {
  const a = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const x = idx[i] * 3,
      y = idx[i + 1] * 3,
      z = idx[i + 2] * 3,
      bx = pos[y] - pos[x],
      by = pos[y + 1] - pos[x + 1],
      bz = pos[y + 2] - pos[x + 2],
      cx = pos[z] - pos[x],
      cy = pos[z + 1] - pos[x + 1],
      cz = pos[z + 2] - pos[x + 2];
    const u = by * cz - bz * cy,
      v = bz * cx - bx * cz,
      w = bx * cy - by * cx;
    for (let k = i; k < i + 3; k++) {
      const q = idx[k] * 3;
      a[q] += u;
      a[q + 1] += v;
      a[q + 2] += w;
    }
  }
  // Duplicate vertices at sealed sections of the lid and lip rims must share normals.
  if (weld) {
    // Index the first vertex of each rounded triplet without creating
    // 3 decimal strings per vertex and pose. A hash collision alone never
    // welds vertices. Keep both the precision and the original sum order.
    let size = 1;
    while (size < (2 * a.length) / 3) size *= 2;
    const first = new Uint32Array(size);
    for (let i = 0; i < a.length; i += 3) {
      const x = Math.round(pos[i] * 1e4),
        y = Math.round(pos[i + 1] * 1e4),
        z = Math.round(pos[i + 2] * 1e4);
      let slot = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1);
      while (first[slot]) {
        const other = first[slot] - 1;
        if (
          Math.round(pos[other] * 1e4) === x &&
          Math.round(pos[other + 1] * 1e4) === y &&
          Math.round(pos[other + 2] * 1e4) === z
        ) {
          for (let j = 0; j < 3; j++) a[other + j] = a[i + j] += a[other + j];
          break;
        }
        slot = (slot + 1) & (size - 1);
      }
      if (!first[slot]) first[slot] = i + 1;
    }
  }
  for (let i = 0; i < a.length; i += 3) {
    const s = hypot(a[i], a[i + 1], a[i + 2]) || 1;
    a[i] /= s;
    a[i + 1] /= s;
    a[i + 2] /= s;
    if (field && (field[i + 1] || field[i + 2])) {
      a[i + 1] += field[i + 1];
      a[i + 2] += field[i + 2];
      const t = hypot(a[i], a[i + 1], a[i + 2]) || 1;
      a[i] /= t;
      a[i + 1] /= t;
      a[i + 2] /= t;
    }
  }
  return a;
}
export function compile(draw, poses = [], chin = 94, reduced = false) {
  const g = drawing(reduced);
  draw(g, {});
  let info = { meshes: 0, triangles: 0, points: 0 };
  const meshes = [];
  for (const [key, b] of g.batches) {
    const { m, idx, pos, col, uv } = b;
    if (m.tag)
      for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
        if (m.tag === 'skin') {
          // Continue past the ears into an unpainted margin without folding the front landmarks onto the occiput.
          const rise = Math.max(0, Math.min(1, (-pos[i + 2] - 2) / 78)),
            dist = Math.abs(pos[i]);
          uv[j] = 0.5 + (Math.sign(uv[j] - 0.5) * (dist + (115 - dist) * rise * rise * (3 - 2 * rise))) / 240;
          uv[j + 1] = 0.5 + Math.max(-123, pos[i + 1]) / 260;
        }
        if (m.tag === 'eye') {
          uv[j] = 0.5 + (pos[i] - Math.sign(pos[i]) * (m.eye - 1.14)) / 36;
          uv[j + 1] = 0.5 + (pos[i + 1] - 0.64) / 36;
        }
      }
    if (!pos.every(Number.isFinite) || !col.every(Number.isFinite) || (col.length && col.length !== pos.length))
      throw Error('bad mesh ' + key);
    const relief = m.tag === 'skin' ? jawPlanes(pos, col, chin) : null;
    const data = {
      positions: Float32Array.from(pos),
      uvs: Float32Array.from(uv),
      normals: normals(pos, idx, !!relief, relief),
      indices: Uint32Array.from(idx),
      ...(col.length ? { colors: Float32Array.from(col) } : {})
    };
    info.points += pos.length / 3;
    info.triangles += idx.length / 3;
    info.meshes++;
    if (m.tag === 'skin') {
      const joint = new Uint16Array((4 * pos.length) / 3),
        weight = new Float32Array(joint.length);
      for (let i = 0, k = 0; i < pos.length; i += 3, k += 4) {
        const z = pos[i + 2],
          y = pos[i + 1],
          f = Math.min(1, Math.max(0, (z + 14) / 64));
        const u = Math.min(1, Math.max(0, (-y - 52 - 40 * f) / (88 - 40 * f)));
        const w = u * u * (3 - 2 * u);
        joint[k + 1] = 1;
        weight[k] = 1 - w;
        weight[k + 1] = w;
      }
      data.joints = joint;
      data.weights = weight;
    }
    meshes.push({ data, m, key, relief, targets: [] });
  }
  for (const name of poses) {
    const frame = drawing(reduced);
    draw(frame, { [name]: 1 });
    for (const { data, key, relief, targets } of meshes) {
      const b = frame.batches.get(key),
        { pos, idx } = b;
      const base = data.positions;
      if (pos.length !== base.length || !pos.every(Number.isFinite)) throw Error('morph layout ' + key + ' ' + name);
      let changed = false;
      for (let i = 0; i < pos.length; i++)
        if (Math.fround(pos[i]) !== base[i]) {
          changed = true;
          break;
        }
      if (!changed) continue;
      const position = new Float32Array(pos.length),
        normal = normals(pos, idx, !!relief, relief);
      for (let i = 0; i < pos.length; i++) {
        position[i] = Math.fround(pos[i]) - base[i];
        normal[i] -= data.normals[i];
      }
      targets.push({ name, position, normal });
    }
  }
  for (const part of meshes) {
    delete part.relief;
    delete part.key;
  }
  return { meshes, info };
}
