// SPDX-License-Identifier: Apache-2.0
import { moreJawKeys } from './jaw.mjs';
// A saved recipe contains controls only. Rig state, outfit, camera, animation and
// the game's persistent actor key are independent of the authored appearance.
import { resolveBodyShape } from './body.mjs';

import { featureKeys, featureSets, details } from './features.mjs';
// Keep the runtime and the portrait worker on the same generation.
export const atelierRevision = 'atelier-2';
const legacyControls = Object.freeze(['width', 'jaw', 'nose', 'spacing', 'mouth', 'cheek', 'eyes']);
export const faceControls = Object.freeze([
  ...new Set([...legacyControls, ...featureKeys, 'chinWidth', 'cheekHeight', ...moreJawKeys])
]);
const heights = [1.72, 1.67, 1.82, 1.89];
const keys = ['version', 'id', 'face', 'shape'];

function fields(value, allowed, label) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new TypeError(label);
  }
  for (const key of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if ((allowed && !allowed.includes(key)) || !field.enumerable || !('value' in field) || field.value === undefined) {
      throw new TypeError(label + ' field ' + String(key));
    }
  }
}

function faceValues(face = {}) {
  fields(face, faceControls, 'face');
  const out = {};
  for (const key of faceControls) {
    const value = Object.hasOwn(face, key) ? face[key] : 0;
    if (!Number.isFinite(value) || Math.abs(value) > 1) throw new RangeError('face.' + key);
    out[key] = value || 0;
  }
  return Object.freeze(out);
}

/** Validate partial controls, returning a detached, immutable snapshot. Height is in metres. */
export function makeIdentity(options = {}) {
  fields(options, keys, 'identity');
  const { version = 1, id = 0, face, shape = {} } = options;
  if (version !== 1) throw new RangeError('identity version');
  if (!Number.isInteger(id) || id < 0 || id >= heights.length) throw new RangeError('identity id');
  fields(shape, null, 'shape');
  const body = resolveBodyShape({ height: heights[id], ...shape });
  return Object.freeze({ version, id: id || 0, face: faceValues(face), shape: body });
}

// The four adult figures in the turntable. Keep them distinct from the
// neutral measurements used by compact recipe decoding.
export const studyIdentity = id =>
  makeIdentity({
    id,
    shape: [
      { shoulders: 0.94, chest: 1.12, waist: 0.91, legs: 1.03, build: 0.96 },
      { shoulders: 0.92, chest: 1.16, waist: 0.93, hips: 1.07, build: 0.95 },
      { shoulders: 1.04, waist: 0.96, legs: 1.03 },
      { shoulders: 1.14, chest: 1.12, build: 1.09 }
    ][id]
  });

/** Version 1 stores changed fields in canonical order. Do not derive saved controls from a new seed on load. */
export function writeIdentity(options, { pinRevision = false } = {}) {
  if (typeof pinRevision !== 'boolean') throw new TypeError('Expected a boolean pinRevision');
  const { version, id, face, shape } = makeIdentity(options);
  const base = makeIdentity({ id });
  const saved = { version, id };
  for (const [section, values] of [
    ['face', face],
    ['shape', shape]
  ]) {
    for (const key of Object.keys(values)) {
      if (values[key] !== base[section][key]) (saved[section] ??= {})[key] = values[key];
    }
  }
  // Preserve compact legacy bytes by default. New controls and committed game
  // saves identify the generator explicitly so an old worker cannot reinterpret them.
  if (
    pinRevision ||
    saved.shape?.lumbar !== undefined ||
    Object.keys(saved.face ?? {}).some(key => !legacyControls.includes(key))
  ) {
    return JSON.stringify({ ...saved, version: 2, revision: atelierRevision });
  }
  return JSON.stringify(saved);
}

export function readIdentity(text) {
  if (typeof text !== 'string' || text.length > 4096) throw new TypeError('identity JSON');
  const data = JSON.parse(text);
  if (data?.version === 2) {
    fields(data, [...keys, 'revision'], 'identity');
    if (!Object.hasOwn(data, 'revision') || data.revision !== atelierRevision)
      throw new RangeError('Unknown atelier revision');
    delete data.revision;
    data.version = 1;
  }
  fields(data, keys, 'identity');
  if (!Object.hasOwn(data, 'id') || !Object.hasOwn(data, 'version')) throw new TypeError('identity header');
  // Face-only import schema. Resolve the stature for this specific portrait.
  if (data.version === 0) {
    fields(data, ['version', 'id', 'face'], 'face-only identity');
    data.version = 1;
  }
  return makeIdentity(data);
}

/** Stable game-side key. Keep the complete tuple rather than using a short random value as identity. */
export function castKey(seed, index) {
  if (!Number.isSafeInteger(seed) && !(typeof seed === 'string' && seed.length > 0 && seed.length <= 256)) {
    throw new TypeError('seed');
  }
  if (!Number.isSafeInteger(index) || index < 0) throw new RangeError('index');
  return JSON.stringify([seed, index]);
}

// Integer-only random access. Loading a different tile first cannot change a character.
// Separate fields keep existing controls stable when a later version adds a new one.
function hash(text) {
  let x = 2166136261;
  for (let i = 0; i < text.length; i++) x = Math.imul(x ^ text.charCodeAt(i), 16777619);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

// Keep the original seven dials and the body stream independent of face variations.
// Each row selects an authored nose, lip, brow, ear and jaw family, then cheek height.
// Sample around the set rather than combining extremes from unrelated faces.
const profiles = [
  [1, 1, 2, 2, 1, 0],
  [2, 3, 1, 1, 2, 0.18],
  [3, 2, 3, 3, 3, 0.32],
  [1, 2, 1, 3, 1, 0.12],
  [2, 1, 2, 2, 3, -0.22],
  [3, 3, 3, 1, 2, 0.26]
];
function castFace(key, id, dial, options) {
  if (options !== undefined) fields(options, ['faceVersion'], 'cast');
  const { faceVersion: version = 1 } = options ?? {};
  if (version !== 1 && version !== 2) throw RangeError('faceVersion');
  const face = Object.fromEntries(legacyControls.map(field => [field, dial(field)]));
  if (version === 1) return face;
  const salt = 'face2/' + id + '/';
  const family = hash(key + '/' + salt + 'family') % profiles.length;
  const row = profiles[family];
  const groups = featureSets(id);
  for (let i = 0; i < groups.length; i++) {
    const preset = groups[i].presets[row[i]].values;
    for (const [field, amount] of Object.entries(preset)) {
      const residual = face[field] ?? dial(salt + field);
      face[field] = Math.round(100 * (0.78 * amount + 0.25 * residual)) / 100;
    }
  }
  const cheek = row[5];
  face.cheekHeight = Math.round(100 * (cheek + 0.34 * dial(salt + 'cheekHeight'))) / 100;
  return face;
}

export function castIdentity(seed, index, options = undefined) {
  const key = castKey(seed, index);
  const id = ((hash(JSON.stringify(seed)) & 3) + (index % 4)) % 4;
  const dial = field => ((hash(key + '/' + field) % 161) - 80) / 100;
  const face = castFace(key, id, dial, options);
  const shape = { height: Math.round(heights[id] * 100 + dial('height') * 12) / 100 };
  for (const field of ['shoulders', 'chest', 'waist', 'hips', 'legs', 'build']) {
    shape[field] = Math.round(100 + dial(field) * (field === 'legs' ? 8 : 14)) / 100;
  }
  return makeIdentity({ id, face, shape });
}

/** For a named character, vary facial details without rerolling the chosen study's proportions. */
export function castFromStudy(seed, index, id, shape = {}, options) {
  const study = studyIdentity(id);
  fields(shape, null, 'shape');
  const key = castKey(seed, index);
  const face = castFace(key, id, field => ((hash(key + '/' + field) % 161) - 80) / 100, options);
  return makeIdentity({ id: study.id, face, shape: { ...study.shape, ...shape } });
}

const originals = new WeakMap();

/** Apply once before generating geometry. Repeated editing resolves from the same unmodified landmarks. */
export function shapeFace(p, face) {
  const v = faceValues(face);
  if (!originals.has(p)) {
    originals.set(p, {
      w: p.w,
      jaw: p.jaw,
      nose: p.nose,
      brow: p.brow,
      bridge: p.bridge,
      eye: p.eye,
      span: p.span,
      high: p.high,
      low: p.low,
      iris: p.iris,
      lip: p.lip,
      full: p.full,
      cheek: p.cheek,
      ring: p.ring,
      scalp: p.scalp
    });
  }
  const base = originals.get(p);
  Object.assign(p, base);
  const width = 1 + 0.047 * v.width;
  const jaw = 1 + 0.062 * v.jaw;
  // Keep the crown, ear root and side locks on the same cross-sections.
  if (v.width || v.jaw) {
    p.w *= width;
    p.jaw *= jaw;
    const scale = y => {
      const t = Math.min(1, Math.max(0, (-y - 24) / 35));
      return width * (1 + (jaw - 1) * t * t * (3 - 2 * t));
    };
    p.ring = y => {
      const row = base.ring(y);
      row[0] *= scale(y);
      return row;
    };
    p.scalp = (a, y) => {
      const point = base.scalp(a, y);
      point[0] *= scale(y);
      return point;
    };
  }
  details(p, v);
  p.mandible = moreJawKeys.some(k => v[k] !== 0) ? v : null;
  p.chinWidth = v.chinWidth * (p.male ? 0.157 : 0.15);
  p.cheekRise = v.cheekHeight * (p.male ? 6.9 : 6.25);
  p.eye += v.spacing * 1.95 + v.width * 0.95;
  p.span *= 1 + v.eyes * 0.053;
  p.high *= 1 + v.eyes * 0.094;
  p.low *= 1 + v.eyes * 0.073;
  p.iris *= 1 + v.eyes * 0.048;

  p.cheek += v.cheek * 1.28;
  return p;
}
