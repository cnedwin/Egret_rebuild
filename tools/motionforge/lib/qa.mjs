// SPDX-License-Identifier: Apache-2.0
// Geometry checks of a built rig, sampled through every clip: no weighted mesh triangle turns over or collapses, poses
// stay finite, clips that should start or end at rest do, and marked forearms keep their width. Pixel appearance,
// occlusion and seams are judged on the rendered preview, not here.
import { parseAtlas } from './atlas.mjs';
import { createBonesRig, createRig } from './pose.mjs';

export const SAMPLE_RATES = [30, 60];
const MINIMUM_DOUBLE_AREA = 0.02,
  ENDPOINT_TOLERANCE = 0.05,
  POINT_TOLERANCE = 1e-6;

const key = (slot, attachment) => slot + '\u0000' + attachment;
function doubleArea(positions, triangles, offset) {
  const a = triangles[offset] * 2,
    b = triangles[offset + 1] * 2,
    c = triangles[offset + 2] * 2;
  return (
    (positions[b] - positions[a]) * (positions[c + 1] - positions[a + 1]) -
    (positions[b + 1] - positions[a + 1]) * (positions[c] - positions[a])
  );
}
/** Barycentric binding of a point given in the mesh's own UVs. */
function bindUV(mesh, target, label) {
  const { uvs, triangles } = mesh;
  for (let offset = 0; offset < triangles.length; offset += 3) {
    const ids = [triangles[offset], triangles[offset + 1], triangles[offset + 2]];
    const [a, b, c] = ids.map(id => [uvs[id * 2], uvs[id * 2 + 1]]);
    const ab = [b[0] - a[0], b[1] - a[1]],
      ac = [c[0] - a[0], c[1] - a[1]];
    const determinant = ab[0] * ac[1] - ab[1] * ac[0];
    if (Math.abs(determinant) < 1e-12) continue;
    const x = target[0] - a[0],
      y = target[1] - a[1];
    const u = (x * ac[1] - y * ac[0]) / determinant,
      v = (ab[0] * y - ab[1] * x) / determinant;
    const factors = [1 - u - v, u, v];
    if (factors.every(factor => factor >= -POINT_TOLERANCE)) return { ids, factors };
  }
  throw new Error(label + ' UV [' + target.join(', ') + '] falls outside the setup mesh');
}
function measure(positions, points, axis) {
  const world = ({ ids, factors }) =>
    [0, 1].map(d => ids.reduce((sum, id, i) => sum + positions[id * 2 + d] * factors[i], 0));
  const vector = ([start, end]) => {
    const a = world(start),
      b = world(end);
    return [b[0] - a[0], b[1] - a[1]];
  };
  const [dx, dy] = vector(points);
  if (!axis) return Math.hypot(dx, dy);
  const [ax, ay] = vector(axis);
  const length = Math.hypot(ax, ay);
  return length > POINT_TOLERANCE ? Math.abs(ax * dy - ay * dx) / length : Number.NaN;
}

/**
 * @param {object} skeleton - the built skeleton JSON.
 * @param {string} atlasText - its atlas.
 * @param {{idle?: string, widthChecks?: object[], startAtRest?: Iterable<string>, endAtRest?: Iterable<string>}} options
 *   `startAtRest`/`endAtRest` name the clips that must begin/end at the idle's first pose (default: every clip).
 */
export function inspectGeometry(skeleton, atlasText, options = {}) {
  const atlas = parseAtlas(atlasText);
  const native = skeleton.format === 'egret.bones/1';
  const rig = native ? createBonesRig(skeleton, atlas) : createRig(skeleton, atlas);
  const idle = options.idle ?? 'idle';
  const names = rig.animations.map(animation => animation.name);
  if (!names.includes(idle)) throw new Error('QA: the rig has no idle clip ' + idle);
  const startAtRest = new Set(options.startAtRest ?? names),
    endAtRest = new Set(options.endAtRest ?? names);
  // Weighted meshes, by slot and attachment, as written in the skeleton.
  const meshes = new Map();
  for (const skin of skeleton.skins ?? [])
    for (const [slot, attachments] of Object.entries(skin.attachments ?? {}))
      for (const [name, attachment] of Object.entries(attachments))
        if (attachment.type === 'mesh' && attachment.vertices.length > attachment.uvs.length)
          meshes.set(key(slot, name), attachment);
  // Each mesh's setup-pose triangles, the ones large enough to compare.
  const baselines = new Map();
  let comparable = 0,
    excluded = 0;
  for (const id of meshes.keys()) {
    const [slot, attachment] = id.split('\u0000');
    const draw = rig.pose({ attachments: { [slot]: attachment } }).draws.find(item => item.slot === slot);
    if (!draw) continue;
    const triangles = [];
    const indices = meshes.get(id).triangles;
    for (let offset = 0; offset < indices.length; offset += 3) {
      const area = doubleArea(draw.positions, indices, offset);
      if (!Number.isFinite(area)) throw new Error('QA: invalid setup triangle in ' + slot + '/' + attachment);
      if (Math.abs(area) <= MINIMUM_DOUBLE_AREA) excluded++;
      else triangles.push({ offset, area });
    }
    comparable += triangles.length;
    baselines.set(id, triangles);
  }
  if (!baselines.size || !comparable) throw new Error('QA: the rig has no comparable weighted mesh triangles');
  const posed = (animation, time) => {
    const result = new Map();
    for (const draw of rig.pose({ animation, time }).draws) {
      const id = key(draw.slot, draw.attachment);
      if (baselines.has(id)) result.set(draw.slot, { attachment: draw.attachment, id, positions: draw.positions });
    }
    return result;
  };
  const difference = (reference, current) => {
    let unmatched = 0,
      peak = { distance: 0 };
    for (const slot of new Set([...reference.keys(), ...current.keys()])) {
      const a = reference.get(slot),
        b = current.get(slot);
      if (!a || !b || a.attachment !== b.attachment) {
        unmatched++;
        continue;
      }
      for (let i = 0; i < a.positions.length; i += 2) {
        const distance = Math.hypot(a.positions[i] - b.positions[i], a.positions[i + 1] - b.positions[i + 1]);
        if (distance > peak.distance) peak = { distance, slot, attachment: b.attachment, vertex: i / 2 };
      }
    }
    return { peakDisplacement: peak, unmatchedWeightedSlots: unmatched };
  };
  // Width probes, bound to the mesh shown at setup.
  const setupPose = rig.pose({});
  const widths = (options.widthChecks ?? []).map(check => {
    const label = 'width check ' + check.id + ' (' + check.slot + ')';
    const draw = setupPose.draws.find(item => item.slot === check.slot);
    const mesh = draw && meshes.get(key(check.slot, draw.attachment));
    if (!mesh) throw new Error('QA: ' + label + ' needs a visible weighted mesh at setup');
    const points = check.points.map(point => bindUV(mesh, point, label));
    const axis = check.axis?.map(point => bindUV(mesh, point, label));
    const rest = measure(draw.positions, points, axis);
    if (!(rest > POINT_TOLERANCE)) throw new Error('QA: ' + label + ' has no width at setup');
    return {
      points,
      axis,
      attachment: draw.attachment,
      result: {
        ...check,
        attachment: draw.attachment,
        restWidth: rest,
        validSamples: 0,
        skippedAttachmentSamples: 0,
        skippedHiddenSamples: 0,
        invalidSamples: 0,
        min: null,
        max: null,
        peak: null
      }
    };
  });
  const neutral = posed(idle, 0);
  if (!neutral.size) throw new Error('QA: the first pose of ' + idle + ' shows no weighted mesh');
  let geometryPassed = true;
  const clips = [idle, ...names.filter(name => name !== idle)].map(name => {
    const duration = rig.animations.find(animation => animation.name === name).duration;
    if (!(duration > 0)) throw new Error('QA: clip ' + name + ' is empty');
    const endpoints = { start: difference(neutral, posed(name, 0)), end: difference(neutral, posed(name, duration)) };
    for (const [label, endpoint] of Object.entries(endpoints)) {
      const required = label === 'start' ? startAtRest.has(name) : endAtRest.has(name);
      endpoint.required = required;
      if (required && (endpoint.unmatchedWeightedSlots > 0 || endpoint.peakDisplacement.distance > ENDPOINT_TOLERANCE))
        geometryPassed = false;
    }
    const samples = {};
    for (const hz of SAMPLE_RATES) {
      const times = [0];
      for (let frame = 1; frame / hz < duration - 1e-6; frame++) times.push(frame / hz);
      times.push(duration);
      const stats = {
        frames: times.length,
        weightedVertexSamples: 0,
        comparedTriangleSamples: 0,
        nonFiniteVertexSamples: 0,
        invertedTriangleSamples: 0,
        collapsedTriangleSamples: 0,
        minimumSignedAreaRatio: null,
        framesWithDifferentWeightedAttachments: 0,
        peakDisplacement: { distance: 0, timeSeconds: 0 }
      };
      let previous;
      for (const time of times) {
        const current = posed(name, time);
        for (const width of widths) {
          const shown = current.get(width.result.slot);
          if (!shown) {
            width.result.skippedHiddenSamples++;
            continue;
          }
          if (shown.attachment !== width.attachment) {
            width.result.skippedAttachmentSamples++;
            continue;
          }
          const value = measure(shown.positions, width.points, width.axis);
          if (!Number.isFinite(value)) {
            width.result.invalidSamples++;
            width.result.firstInvalidSample ??= { clip: name, hz, timeSeconds: time };
            continue;
          }
          const ratio = value / width.result.restWidth;
          const sample = {
            width: value,
            ratio,
            relativeChange: Math.abs(ratio - 1),
            clip: name,
            hz,
            timeSeconds: time
          };
          width.result.validSamples++;
          if (!width.result.min || value < width.result.min.width) width.result.min = sample;
          if (!width.result.max || value > width.result.max.width) width.result.max = sample;
          if (!width.result.peak || sample.relativeChange > width.result.peak.relativeChange)
            width.result.peak = sample;
        }
        const movement = difference(neutral, current);
        if (time === times[1]) stats.firstFrameFromNeutral = movement.peakDisplacement.distance;
        if (time === times.at(-2)) stats.lastFrameFromNeutral = movement.peakDisplacement.distance;
        if (previous) {
          const step = difference(previous, current).peakDisplacement;
          if (step.distance > (stats.peakFrameStep?.distance ?? 0))
            stats.peakFrameStep = { ...step, timeSeconds: time };
        }
        previous = current;
        if (movement.unmatchedWeightedSlots > 0) stats.framesWithDifferentWeightedAttachments++;
        if (movement.peakDisplacement.distance > stats.peakDisplacement.distance)
          stats.peakDisplacement = { ...movement.peakDisplacement, timeSeconds: time };
        for (const [slot, { attachment, id, positions }] of current) {
          stats.weightedVertexSamples += positions.length / 2;
          for (const value of positions) if (!Number.isFinite(value)) stats.nonFiniteVertexSamples++;
          const indices = meshes.get(id).triangles;
          for (const { offset, area } of baselines.get(id)) {
            const now = doubleArea(positions, indices, offset);
            if (!Number.isFinite(now)) continue;
            const ratio = now / area;
            stats.comparedTriangleSamples++;
            stats.minimumSignedAreaRatio = Math.min(stats.minimumSignedAreaRatio ?? Infinity, ratio);
            if (ratio < 0 && Math.abs(now) > MINIMUM_DOUBLE_AREA) {
              stats.invertedTriangleSamples++;
              stats.firstInversion ??= { timeSeconds: time, slot, attachment, triangle: offset / 3, ratio };
            } else if (Math.abs(now) <= MINIMUM_DOUBLE_AREA && Math.abs(ratio) < 0.05) {
              stats.collapsedTriangleSamples++;
              stats.firstCollapse ??= { timeSeconds: time, slot, attachment, triangle: offset / 3, ratio };
            }
          }
        }
      }
      if (
        stats.nonFiniteVertexSamples ||
        stats.invertedTriangleSamples ||
        stats.collapsedTriangleSamples ||
        !stats.comparedTriangleSamples
      )
        geometryPassed = false;
      samples[hz] = stats;
    }
    const events = rig
      .events({ animation: name, from: -1, to: duration })
      .map(event => ({ name: event.name, timeSeconds: event.time }));
    return { name, durationSeconds: duration, endpoints, samples, ...(events.length ? { events } : {}) };
  });
  const widthResults = widths.map(({ result }) => ({
    ...result,
    passed:
      result.validSamples > 0 &&
      result.invalidSamples === 0 &&
      result.peak.relativeChange <= result.maxRelativeChange + POINT_TOLERANCE
  }));
  const widthsPassed = widthResults.every(result => result.passed);
  return {
    passed: geometryPassed && widthsPassed,
    geometryPassed,
    ...(widths.length ? { widthChecks: { passed: widthsPassed, checks: widthResults } } : {}),
    evaluator: 'MotionForge first-party pose evaluator',
    ...(native ? { format: skeleton.format } : { spineVersion: skeleton.skeleton?.spine }),
    scope: 'Weighted mesh geometry only. Pixel appearance, occlusion and visible seams need the rendered preview.',
    units:
      (native ? 'Egret' : 'Spine') + ' world units. Triangle area is twice the signed area in squared world units.',
    tolerances: { minimumDoubleArea: MINIMUM_DOUBLE_AREA, endpointTolerance: ENDPOINT_TOLERANCE },
    atlas: { pages: atlas.pages.length, regions: atlas.regions.length },
    setup: {
      meshes: baselines.size,
      comparableTriangles: comparable,
      excludedSetupTriangles: excluded,
      activeIdleMeshes: neutral.size
    },
    sampleRatesHz: SAMPLE_RATES,
    clips
  };
}
