// SPDX-License-Identifier: Apache-2.0
// Offline for opaque, static, single-material triangle meshes in the same model space.
// This samples silhouettes only. Wing's GLB, depth, normal, UV and edge checks are independent.
import { Geometry3D, simplifyGeometry3D } from '@egret/engine/world3d';

const size = 128;
const axes = ['x', 'y', 'z'];

function meshData(mesh, allowEmpty = false) {
  if (
    !(mesh instanceof Geometry3D) ||
    mesh.isDisposed ||
    mesh.topology !== 'triangles' ||
    mesh.morphTargets.length ||
    mesh.getAttribute('joints') ||
    mesh.getAttribute('weights') ||
    mesh.groups.length ||
    !mesh.index ||
    mesh.index.dynamic ||
    mesh.getAttribute('position')?.itemSize !== 3 ||
    (mesh.drawCount === 0 && !allowEmpty)
  )
    throw new TypeError('Expected static, ungrouped indexed triangles');
  const positions = mesh.getAttribute('position').data;
  const indices = mesh.index.data;
  if (
    !(positions instanceof Float32Array) ||
    indices.length % 3 ||
    indices.some(i => i >= mesh.vertexCount) ||
    [...mesh.attributes.values()].some(a => a.dynamic || a.count !== mesh.vertexCount || !a.data.every(Number.isFinite))
  )
    throw new TypeError('Invalid static vertex streams');
  return { positions, indices };
}

// An orthographic ray through each pixel centre hits if any projected triangle covers it.
// Both windings count. Fix the centre and scale from the referenced source positions only.
function projection({ positions, indices }) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const i of indices)
    for (let d = 0; d < 3; d++) {
      const value = positions[3 * i + d];
      low[d] = Math.min(low[d], value);
      high[d] = Math.max(high[d], value);
    }
  const span = Math.max(...high.map((v, i) => v - low[i]));
  if (!span) throw new RangeError('Empty source bounds');
  const centre = high.map((v, i) => (v + low[i]) / 2);
  const scale = (size - 2) / span;
  return (v, i) => (v - centre[i]) * scale + (size - 1) / 2;
}

function raster({ positions, indices }, project, axis) {
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  const mask = new Uint8Array(size * size);
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i],
      b = 3 * indices[i + 1],
      c = 3 * indices[i + 2];
    const ax = project(positions[a + u], u),
      ay = project(positions[a + v], v);
    const bx = project(positions[b + u], u),
      by = project(positions[b + v], v);
    const cx = project(positions[c + u], u),
      cy = project(positions[c + v], v);
    const sign = Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (!sign) continue;
    const x0 = Math.ceil(Math.min(ax, bx, cx)),
      x1 = Math.floor(Math.max(ax, bx, cx));
    const y0 = Math.ceil(Math.min(ay, by, cy)),
      y1 = Math.floor(Math.max(ay, by, cy));
    if (x0 < 0 || y0 < 0 || x1 >= size || y1 >= size) throw new RangeError('Outside source projection');
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if (
          sign * ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) >= 0 &&
          sign * ((cx - bx) * (y - by) - (cy - by) * (x - bx)) >= 0 &&
          sign * ((ax - cx) * (y - cy) - (ay - cy) * (x - cx)) >= 0
        )
          mask[y * size + x] = 1;
      }
  }
  return mask;
}

// Track narrow openings and detached parts even when they cover too few pixels to affect IoU much.
function topology(mask) {
  const seen = new Uint8Array(mask.length);
  const stack = new Uint16Array(mask.length);
  let parts = 0,
    holes = 0;
  for (let i = 0; i < mask.length; i++) {
    if (seen[i]) continue;
    const value = mask[i];
    let edge = false,
      count = 0;
    function visit(p) {
      if (!seen[p] && mask[p] === value) {
        stack[count++] = p;
        seen[p] = 1;
      }
    }
    visit(i);
    while (count) {
      const p = stack[--count];
      if (p % size) visit(p - 1);
      else edge = true;
      if ((p + 1) % size) visit(p + 1);
      else edge = true;
      if (p >= size) visit(p - size);
      else edge = true;
      if (p + size < mask.length) visit(p + size);
      else edge = true;
    }
    if (value) parts++;
    else if (!edge) holes++;
  }
  return { parts, holes };
}

function reference(source, probes) {
  const project = projection(source);
  const views = axes.map((_, i) => {
    const mask = raster(source, project, i);
    return { mask, shape: topology(mask) };
  });
  // A probe is an authored ray at a model-space point, rounded to the nearest sample.
  const samples = probes.map(({ axis, point, covered }) => {
    const i = axes.indexOf(axis);
    if (
      i < 0 ||
      !Array.isArray(point) ||
      point.length !== 3 ||
      !point.every(Number.isFinite) ||
      typeof covered !== 'boolean'
    )
      throw new TypeError('Expected an axis, model-space point and covered boolean');
    const pixel = d => Math.round(project(point[d], d));
    const x = pixel((i + 1) % 3),
      y = pixel((i + 2) % 3);
    const p = y * size + x;
    if (x < 0 || x >= size || y < 0 || y >= size || views[i].mask[p] !== Number(covered))
      throw new RangeError('Probe does not match the sampled source');
    return { axis, p };
  });
  return candidate => {
    const comparisons = views.map(({ mask, shape }, i) => {
      const next = raster(candidate, project, i);
      const result = topology(next);
      let intersection = 0,
        gained = 0,
        lost = 0;
      for (let p = 0; p < mask.length; p++) {
        if (mask[p] && next[p]) intersection++;
        else if (mask[p]) lost++;
        else if (next[p]) gained++;
      }
      const union = intersection + gained + lost;
      const changedProbes = [];
      for (const [j, sample] of samples.entries())
        if (sample.axis === axes[i] && mask[sample.p] !== next[sample.p]) changedProbes.push(j);
      return {
        axis: axes[i],
        intersection,
        gained,
        lost,
        union,
        iou: union ? intersection / union : 0,
        source: shape,
        candidate: result,
        changedProbes
      };
    });
    return {
      views: comparisons,
      minIou: Math.min(...comparisons.map(view => view.iou)),
      preserved: comparisons.every(
        v =>
          v.intersection > 0 &&
          v.source.parts === v.candidate.parts &&
          v.source.holes === v.candidate.holes &&
          v.changedProbes.length === 0
      )
    };
  };
}

/** Compare two indexed geometries in a common source frame. Empty views never count as a pass. */
export function compareLodSilhouettes(source, candidate, probes = []) {
  return reference(meshData(source), probes)(meshData(candidate));
}

/**
 * Try the requested triangle target and at most four progressively denser targets, always from
 * the original mesh. A successful result owns its new geometry. A refusal borrows the source.
 */
export function simplifyStaticLod(source, { triangles, minIou = 0.95, maxRetries = 4, maxError, probes = [] }) {
  if (
    !Number.isSafeInteger(triangles) ||
    triangles < 1 ||
    !Number.isFinite(minIou) ||
    minIou < 0 ||
    minIou > 1 ||
    !Number.isInteger(maxRetries) ||
    maxRetries < 0 ||
    maxRetries > 4 ||
    (maxError !== undefined && (!Number.isFinite(maxError) || maxError < 0))
  )
    throw new RangeError('Invalid static LOD options');
  const original = meshData(source);
  const before = original.indices.length / 3;
  const compare = reference(original, probes);
  const attempts = [];
  for (
    let target = triangles;
    target < before && attempts.length <= maxRetries;
    target = Math.ceil((target + before) / 2)
  ) {
    const { geometry, after, error } = simplifyGeometry3D(source, { triangles: target, maxError });
    let accepted = false;
    try {
      // A single collapse can remove every face. Score the empty masks and retry from the source.
      const quality = compare(meshData(geometry, after === 0));
      attempts.push({ target, after, error, ...quality });
      accepted = after < before && quality.minIou >= minIou && quality.preserved;
      if (accepted) return { geometry, before, after, attempts, accepted };
    } finally {
      if (!accepted) geometry.dispose();
    }
    if (after === before) break;
  }
  return { geometry: source, before, after: before, attempts, accepted: false };
}
