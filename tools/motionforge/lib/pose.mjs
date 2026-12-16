// SPDX-License-Identifier: Apache-2.0
/**
 * MotionForge pose evaluator.
 *
 * An independent, first-party evaluator for the subset of the Spine JSON skeleton format (4.1.x and 4.3.x) that
 * MotionForge writes: a bone hierarchy with normal inheritance, slots, array-form skins, region and mesh
 * attachments (weighted or not), bone, slot, deform and draw-order timelines with linear, stepped and Bézier keys,
 * and events. It drives the standalone preview, geometry QA and playback through Egret's Mesh2D.
 *
 * Written from the public Spine JSON and atlas format descriptions and ordinary 2D affine math:
 * - A bone's local axes come from its rotation, shear and scale: the x axis points at `rotation + shearX` degrees
 *   with length `scaleX`, the y axis at `rotation + 90 + shearY` degrees with length `scaleY`.
 * - A bone's world matrix is its parent's world matrix times its local matrix; the root bone's parent is the
 *   skeleton transform (position and scale).
 * - Animated values: rotate, translate and shear add to the setup value, scale multiplies the setup scale, colours
 *   and attachments replace the setup value. Before a timeline's first key the setup value holds, as in the Spine
 *   runtimes; after its last key the last value holds. Key times are 32-bit floats, as the runtimes store them.
 *
 * Everything outside the subset is refused at `createRig` with a message naming the feature.
 */

import { parseAtlas } from './atlas.mjs';

const DEG = Math.PI / 180;
/** Largest number of event occurrences one looping `events()` query may return. */
const MAX_EVENT_OCCURRENCES = 100000;
/** Mesh vertex indices are emitted as 16-bit triangles. */
const MAX_MESH_VERTICES = 65536;

const BLEND_MODES = new Set(['normal', 'additive', 'multiply', 'screen']);
const QUAD_TRIANGLES = Object.freeze([0, 1, 2, 2, 3, 0]);

// Local bone channel layout.
const X = 0;
const Y = 1;
const ROTATION = 2;
const SCALE_X = 3;
const SCALE_Y = 4;
const SHEAR_X = 5;
const SHEAR_Y = 6;
const CHANNELS = 7;

const LINEAR = 0;
const STEPPED = 1;
const BEZIER = 2;

/** Bone timeline kinds: JSON field names per channel, default value, local channels and whether values multiply. */
const BONE_TIMELINES = {
  rotate: { fields: ['value'], fallback: 0, channels: [ROTATION], multiply: false },
  translate: { fields: ['x', 'y'], fallback: 0, channels: [X, Y], multiply: false },
  translatex: { fields: ['value'], fallback: 0, channels: [X], multiply: false },
  translatey: { fields: ['value'], fallback: 0, channels: [Y], multiply: false },
  scale: { fields: ['x', 'y'], fallback: 1, channels: [SCALE_X, SCALE_Y], multiply: true },
  scalex: { fields: ['value'], fallback: 1, channels: [SCALE_X], multiply: true },
  scaley: { fields: ['value'], fallback: 1, channels: [SCALE_Y], multiply: true },
  shear: { fields: ['x', 'y'], fallback: 0, channels: [SHEAR_X, SHEAR_Y], multiply: false },
  shearx: { fields: ['value'], fallback: 0, channels: [SHEAR_X], multiply: false },
  sheary: { fields: ['value'], fallback: 0, channels: [SHEAR_Y], multiply: false }
};
const CHANNEL_NAMES = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY'];

/** Constraint lists and timelines (4.1 per-kind keys, 4.3 `constraints`), with the wording used to refuse them. */
const CONSTRAINT_KEYS = {
  ik: 'IK constraint',
  transform: 'transform constraint',
  path: 'path constraint',
  physics: 'physics constraint',
  slider: 'slider constraint',
  constraints: 'constraint'
};
const UNSUPPORTED_ATTACHMENTS = {
  clipping: 'clipping attachments',
  path: 'path attachments',
  point: 'point attachments',
  boundingbox: 'bounding box attachments',
  linkedmesh: 'linked meshes'
};

/**
 * @typedef {object} RigBone
 * @property {string} name
 * @property {string | null} parent
 * @property {number} x
 * @property {number} y
 * @property {number} rotation
 * @property {number} scaleX
 * @property {number} scaleY
 * @property {number} shearX
 * @property {number} shearY
 * @property {number} length
 */

/**
 * @typedef {object} PoseBone
 * @property {string} name
 * @property {number} x Local x after animation and mixing.
 * @property {number} y
 * @property {number} rotation
 * @property {number} scaleX
 * @property {number} scaleY
 * @property {number} shearX
 * @property {number} shearY
 * @property {number} a World matrix x-axis x component.
 * @property {number} b World matrix y-axis x component.
 * @property {number} c World matrix x-axis y component.
 * @property {number} d World matrix y-axis y component.
 * @property {number} worldX
 * @property {number} worldY
 */

/**
 * @typedef {object} PoseDraw
 * @property {string} slot Slot name.
 * @property {string} attachment Attachment name as keyed in the skin.
 * @property {'region' | 'mesh'} type Attachment type.
 * @property {number} vertexCount Number of vertices (4 for a region, the JSON vertex count for a mesh).
 * @property {number} page Atlas page index.
 * @property {Float32Array} positions x, y pairs in skeleton world units, y up, in the JSON vertex order for meshes
 *   and bottom-left, top-left, top-right, bottom-right for regions.
 * @property {Float32Array} uvs Page-normalised u, v pairs (v down), one per vertex.
 * @property {Uint16Array} triangles Vertex index triples.
 * @property {[number, number, number, number]} color Slot colour times attachment colour, 0–1.
 * @property {'normal' | 'additive' | 'multiply' | 'screen'} blend
 */

/**
 * Validates a skeleton in the MotionForge subset of the Spine JSON format and prepares it for posing.
 *
 * @param {object} skeletonJson Parsed skeleton JSON.
 * @param {string | {pages: object[], regions: object[]}} atlas Atlas text or the result of `parseAtlas`.
 */
export function createRig(skeletonJson, atlas) {
  return compileRig(skeletonJson, atlas, false);
}

/** The Egret document has its own version. No external runtime header is synthesized or accepted. */
export function createBonesRig(document, atlas) {
  if (!isPlainObject(document) || document.format !== 'egret.bones/1') {
    throw new TypeError('Expected egret.bones/1');
  }
  const { format, _wingBonesMeta, ...source } = document;
  const pages = typeof atlas === 'string' ? parseAtlas(atlas) : atlas;
  const rig = compileRig(source, pages, true);
  return Object.freeze({ ...rig, pages: deepFreeze(pages.pages.map(page => ({ ...page }))) });
}

// Expressions are sparse overlays, never clips. Compile names to indices once,
// keeping no writable references to the authored expression data.
export function compileExpressions({ expressions = {}, bones, slots = [], skins = [] }) {
  const result = new Map();
  if (!isPlainObject(expressions) || Object.keys(expressions).length > 128)
    fail('expressions', 'expected at most 128 named expressions');
  if (!Object.keys(expressions).length) return result;
  const boneIndex = new Map(bones.map((b, i) => [b.name, i]));
  const slotIndex = new Map(slots.map((s, i) => [s.name, i]));
  const parts = skins.find(s => s.name === 'default')?.attachments ?? {};
  for (const [name, entry] of Object.entries(expressions)) {
    const where = 'expression ' + name;
    if (
      !name ||
      name.trim() !== name ||
      name.length > 80 ||
      /[\x00-\x1f\x7f]/.test(name) ||
      Object.hasOwn(Object.prototype, name) ||
      !isPlainObject(entry)
    )
      fail(where, 'invalid expression');
    checkKeys(entry, ['bones', 'attachments'], where);
    const { bones: targets = {}, attachments = {} } = entry;
    if (!isPlainObject(targets) || !isPlainObject(attachments)) fail(where, 'expected bone and attachment maps');
    const count = Object.keys(targets).length + Object.keys(attachments).length;
    if (!count || count > 64) fail(where, 'expected 1–64 targets');
    const switches = Object.entries(attachments).map(([slot, key]) => {
      const index = slotIndex.get(slot);
      if (
        index === undefined ||
        (key !== null && (typeof key !== 'string' || !Object.hasOwn(parts, slot) || !Object.hasOwn(parts[slot], key)))
      )
        fail(where, 'unknown default skin attachment for ' + slot);
      return [index, key];
    });
    const offsets = Object.entries(targets).map(([bone, delta]) => {
      if (!boneIndex.has(bone) || !isPlainObject(delta) || !Object.keys(delta).length)
        fail(where, 'invalid bone ' + bone);
      checkKeys(delta, ['x', 'y', 'rotate', 'scaleX', 'scaleY'], where);
      for (const [field, value] of Object.entries(delta)) {
        if (
          !Number.isFinite(value) ||
          (field.startsWith('scale') ? value < 0 || value > 8 : Math.abs(value) > (field === 'rotate' ? 360 : 100000))
        )
          fail(where, 'invalid ' + field);
      }
      return {
        base: boneIndex.get(bone) * CHANNELS,
        x: delta.x ?? 0,
        y: delta.y ?? 0,
        rotate: delta.rotate ?? 0,
        scaleX: delta.scaleX ?? 1,
        scaleY: delta.scaleY ?? 1
      };
    });
    // Scales multiply down a chain, not between siblings. The inexpensive
    // all-target bound avoids a hierarchy pass for normal expressions.
    const bound = offsets.reduce((n, d) => n * Math.max(1, d.scaleX, d.scaleY), 1);
    if (!Number.isFinite(Math.fround(bound))) {
      const gains = new Float64Array(bones.length).fill(1);
      for (const d of offsets) gains[d.base / CHANNELS] = Math.max(d.scaleX, d.scaleY);
      for (let i = 0; i < bones.length; i++) {
        const parent = boneIndex.get(bones[i].parent);
        if (parent !== undefined) gains[i] *= gains[parent];
        if (!Number.isFinite(Math.fround(gains[i]))) fail(where, 'combined scale exceeds the float32 range');
      }
    }
    result.set(name, { switches, offsets });
  }
  return result;
}

function compileRig(skeletonJson, atlas, native) {
  if (!isPlainObject(skeletonJson)) throw new TypeError('createRig: the skeleton must be a parsed JSON object');
  const atlasData = typeof atlas === 'string' ? parseAtlas(atlas) : atlas;
  if (!isPlainObject(atlasData) || !Array.isArray(atlasData.pages) || !Array.isArray(atlasData.regions)) {
    throw new TypeError('createRig: the atlas must be atlas text or the result of parseAtlas');
  }
  const regionsByName = new Map();
  for (const region of atlasData.regions) regionsByName.set(region.name, region);

  refuseConstraints(skeletonJson, 'skeleton file');
  checkKeys(
    skeletonJson,
    [
      'skeleton',
      'bones',
      'slots',
      'skins',
      'animations',
      'events',
      ...(native ? ['expressions'] : []),
      ...Object.keys(CONSTRAINT_KEYS)
    ],
    'skeleton file'
  );

  const info = readSkeletonInfo(skeletonJson.skeleton, native);
  const bones = readBones(skeletonJson.bones);
  const boneIndex = new Map(bones.map((bone, index) => [bone.name, index]));
  const slots = readSlots(skeletonJson.slots ?? [], boneIndex);
  const slotIndex = new Map(slots.map((slot, index) => [slot.name, index]));
  const eventDefinitions = readEventDefinitions(skeletonJson.events ?? {});
  const skins = readSkins(skeletonJson.skins ?? [], slotIndex, bones.length, regionsByName, atlasData.pages);
  const animations = readAnimations(skeletonJson.animations ?? {}, {
    boneIndex,
    slotIndex,
    skins,
    slots,
    eventDefinitions
  });

  prepareCurvePoints(animations);
  const setup = new Float64Array(bones.length * CHANNELS);
  bones.forEach((bone, index) => {
    const base = index * CHANNELS;
    setup[base + X] = bone.x;
    setup[base + Y] = bone.y;
    setup[base + ROTATION] = bone.rotation;
    setup[base + SCALE_X] = bone.scaleX;
    setup[base + SCALE_Y] = bone.scaleY;
    setup[base + SHEAR_X] = bone.shearX;
    setup[base + SHEAR_Y] = bone.shearY;
  });

  const expressions = native ? compileExpressions(skeletonJson) : undefined;
  // Native rigs can carry a named wardrobe without a skin called "default".
  // An omitted selection starts on the same skin as the standalone viewer.
  const initialSkin = native && !skins.has('default') ? (skins.keys().next().value ?? 'default') : 'default';
  const baseSkin = skins.get('default');
  const selected = skins.get(initialSkin);
  const context = {
    info,
    bones,
    boneIndex,
    slots,
    slotIndex,
    attachments: slots.map(slot => slot.attachment),
    skins,
    animations,
    setup,
    eventDefinitions,
    expressions,
    // Keep one direct lookup per setup slot. A different skin or key resolves
    // against the same compiled maps when the actor samples it.
    initialDraws: slots.map((slot, i) => resolveAttachment(selected, baseSkin, i, slot.attachment)),
    snapshots: native ? new WeakMap() : null,
    initialSkin
  };

  context.regions = setupRegions(context);
  const definitions = deepFreeze(
    [...eventDefinitions.values()].map(definition => ({
      name: definition.name,
      int: definition.int,
      float: definition.float,
      string: definition.string
    }))
  );
  /**
   * Called with a query, returns the events fired by an animation in `from < time <= to`; called without
   * arguments, returns the event definitions (also available as `rig.eventDefinitions`).
   *
   * @param {{animation: string, from: number, to: number, loop?: boolean}} [query]
   */
  const events = query => (query === undefined ? definitions : firedEvents(context, query));

  let regionBindings;
  return Object.freeze({
    skeleton: deepFreeze({ ...info }),
    bones: deepFreeze(bones.map(bone => ({ ...bone, parent: bone.parent === -1 ? null : bones[bone.parent].name }))),
    slots: deepFreeze(
      slots.map(slot => ({
        name: slot.name,
        bone: bones[slot.bone].name,
        attachment: slot.attachment,
        color: [...slot.color],
        blend: slot.blend
      }))
    ),
    skins: deepFreeze([...skins.keys()]),
    // Check a wardrobe choice against compiled lookups without sampling a whole pose.
    ...(native
      ? {
          initialSkin,
          hasWeightedMeshes:
            bones.length <= 60 &&
            [...skins.values()].some(skin =>
              [...skin.values()].some(slot => [...slot.values()].some(record => record.binding))
            ),
          // Rigid regions opt in per render call. A request never changes the default
          // preview choice or the weighted-mesh flag of this rig.
          renderPose: (options = {}, upload) =>
            evaluatePose(
              context,
              options,
              undefined,
              true,
              upload?.regionBindings === true ? (regionBindings ??= new WeakMap()) : undefined
            ),
          // Flatten only the base of an interrupted fade. Keeping a token instead
          // of exposing the channels makes it reusable only on the originating rig.
          captureMix(animation, time, mix, constraints) {
            const clip = findAnimation(context, animation, 'rig.captureMix');
            if (!Number.isFinite(time)) throw new TypeError('Expected a finite sample time');
            const snapshot = Object.freeze({});
            context.snapshots.set(snapshot, mixedBase(context, clip, time, mix, constraints));
            return snapshot;
          },
          expressions: deepFreeze([...expressions.keys()]),
          // Sample only the requested parent frames. No slot, deform or skinning pass.
          driverFrames(options, parents) {
            checkControls(context, parents, 32);
            return evaluatePose(context, options, parents);
          },
          canSetAttachment(slotName, key, skin = initialSkin) {
            const slot = slotIndex.get(slotName);
            return (
              slot !== undefined &&
              (key === undefined ||
                key === null ||
                skins.get(skin)?.get(slot)?.has(key) === true ||
                skins.get('default')?.get(slot)?.has(key) === true)
            );
          }
        }
      : {}),
    animations: deepFreeze(
      [...animations.values()].map(animation => ({ name: animation.name, duration: animation.duration }))
    ),
    eventDefinitions: definitions,
    events,
    /**
     * Poses the skeleton.
     *
     * @param {{animation?: string, time?: number, skin?: string, x?: number, y?: number, scaleX?: number,
     *   scaleY?: number, attachments?: Record<string, string | null>, expression?: string,
     *   layers?: object[], constraints?: object[], mix?: {animation: string, time?: number, alpha: number}}} [options]
     * @returns {{bones: PoseBone[], draws: PoseDraw[]}}
     */
    pose: (options = {}) => evaluatePose(context, options)
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Reading and validation.

function readSkeletonInfo(skeleton, native) {
  const where = 'skeleton';
  if (!isPlainObject(skeleton)) fail(where, 'the "skeleton" object with a "spine" version is required');
  if (native && Object.hasOwn(skeleton, 'spine')) fail(where, 'unexpected external version');
  checkKeys(
    skeleton,
    ['hash', 'spine', 'x', 'y', 'width', 'height', 'fps', 'images', 'audio', 'referenceScale'],
    where
  );
  const spine = skeleton.spine;
  if (!native && (typeof spine !== 'string' || !/^4\.[13]\.\d+/.test(spine))) {
    fail(where, `spine version ${JSON.stringify(spine)} is not supported (4.1.x or 4.3.x)`);
  }
  return {
    ...(native ? { format: 'egret.bones/1' } : { spine }),
    hash: optionalString(skeleton, 'hash', where),
    x: number(skeleton, 'x', 0, where),
    y: number(skeleton, 'y', 0, where),
    width: number(skeleton, 'width', 0, where),
    height: number(skeleton, 'height', 0, where),
    fps: number(skeleton, 'fps', 30, where),
    images: optionalString(skeleton, 'images', where)
  };
}

function readBones(list) {
  if (!Array.isArray(list) || list.length === 0) fail('bones', 'a non-empty "bones" array is required');
  const names = new Map();
  return list.map((bone, index) => {
    if (!isPlainObject(bone)) fail(`bones[${index}]`, 'must be an object');
    const name = requiredName(bone, `bones[${index}]`);
    const where = `bone "${name}"`;
    if (names.has(name)) fail(where, 'is defined twice');
    checkKeys(
      bone,
      [
        'name',
        'parent',
        'x',
        'y',
        'rotation',
        'scaleX',
        'scaleY',
        'shearX',
        'shearY',
        'length',
        'inherit',
        'transform',
        'skin',
        'color',
        'icon',
        'visible'
      ],
      where
    );
    for (const key of ['inherit', 'transform']) {
      if (key in bone && bone[key] !== 'normal') {
        fail(where, `inherit mode ${JSON.stringify(bone[key])} is not supported (only "normal")`);
      }
    }
    if ('skin' in bone && bone.skin !== false) fail(where, 'skin-required bones are not supported');
    let parent = -1;
    if (index === 0) {
      if (bone.parent !== undefined && bone.parent !== null) fail(where, 'the first bone must be the root (no parent)');
    } else {
      if (typeof bone.parent !== 'string') fail(where, 'only the first bone may be a root; a "parent" is required');
      if (!names.has(bone.parent)) fail(where, `parent "${bone.parent}" is not defined before it`);
      parent = names.get(bone.parent);
    }
    names.set(name, index);
    return {
      name,
      parent,
      x: number(bone, 'x', 0, where),
      y: number(bone, 'y', 0, where),
      rotation: number(bone, 'rotation', 0, where),
      scaleX: number(bone, 'scaleX', 1, where),
      scaleY: number(bone, 'scaleY', 1, where),
      shearX: number(bone, 'shearX', 0, where),
      shearY: number(bone, 'shearY', 0, where),
      length: number(bone, 'length', 0, where)
    };
  });
}

function readSlots(list, boneIndex) {
  if (!Array.isArray(list)) fail('slots', 'must be an array');
  const names = new Set();
  return list.map((slot, index) => {
    if (!isPlainObject(slot)) fail(`slots[${index}]`, 'must be an object');
    const name = requiredName(slot, `slots[${index}]`);
    const where = `slot "${name}"`;
    if (names.has(name)) fail(where, 'is defined twice');
    names.add(name);
    checkKeys(slot, ['name', 'bone', 'attachment', 'color', 'blend', 'visible'], where, {
      dark: 'two-colour tinting (dark colour) is'
    });
    if (typeof slot.bone !== 'string' || !boneIndex.has(slot.bone)) {
      fail(where, `bone ${JSON.stringify(slot.bone)} is not defined`);
    }
    const attachment = slot.attachment ?? null;
    if (attachment !== null && typeof attachment !== 'string') fail(where, 'attachment must be a string or null');
    const blend = slot.blend ?? 'normal';
    if (!BLEND_MODES.has(blend)) fail(where, `blend mode ${JSON.stringify(blend)} is not supported`);
    return {
      name,
      bone: boneIndex.get(slot.bone),
      attachment,
      color: color(slot.color ?? 'ffffffff', false, `${where} color`),
      blend
    };
  });
}

function readEventDefinitions(map) {
  if (!isPlainObject(map)) fail('events', 'must be an object of event definitions');
  const definitions = new Map();
  for (const [name, definition] of Object.entries(map)) {
    const where = `event "${name}"`;
    if (!isPlainObject(definition)) fail(where, 'must be an object');
    checkKeys(definition, ['int', 'float', 'string'], where, {
      audio: 'event audio is',
      volume: 'event audio is',
      balance: 'event audio is'
    });
    const int = number(definition, 'int', 0, where);
    if (!Number.isInteger(int)) fail(where, '"int" must be an integer');
    definitions.set(name, {
      name,
      int,
      float: number(definition, 'float', 0, where),
      string: optionalString(definition, 'string', where) ?? ''
    });
  }
  return definitions;
}

function readSkins(list, slotIndex, boneCount, regionsByName, pages) {
  if (!Array.isArray(list)) fail('skins', 'must be the array form [{name, attachments}]');
  /** @type {Map<string, Map<number, Map<string, object>>>} */
  const skins = new Map();
  let nextId = 0;
  list.forEach((skin, index) => {
    if (!isPlainObject(skin)) fail(`skins[${index}]`, 'must be an object');
    const name = requiredName(skin, `skins[${index}]`);
    const where = `skin "${name}"`;
    if (skins.has(name)) fail(where, 'is defined twice');
    refuseConstraints(skin, where);
    if ('bones' in skin && !isEmpty(skin.bones)) fail(where, 'skin bones are outside the MotionForge subset');
    checkKeys(skin, ['name', 'attachments', 'bones', 'color', ...Object.keys(CONSTRAINT_KEYS)], where);
    const slotsMap = new Map();
    const attachments = skin.attachments ?? {};
    if (!isPlainObject(attachments)) fail(where, '"attachments" must be an object');
    for (const [slotName, entries] of Object.entries(attachments)) {
      if (!slotIndex.has(slotName)) fail(where, `slot "${slotName}" is not defined`);
      if (!isPlainObject(entries)) fail(`${where} slot "${slotName}"`, 'attachments must be an object');
      const byKey = new Map();
      for (const [key, map] of Object.entries(entries)) {
        const record = readAttachment(map, {
          skin: name,
          slot: slotName,
          key,
          id: nextId++,
          boneCount,
          regionsByName,
          pages
        });
        byKey.set(key, record);
      }
      slotsMap.set(slotIndex.get(slotName), byKey);
    }
    skins.set(name, slotsMap);
  });
  return skins;
}

function readAttachment(map, { skin, slot, key, id, boneCount, regionsByName, pages }) {
  const where = `attachment "${key}" of slot "${slot}" in skin "${skin}"`;
  if (!isPlainObject(map)) fail(where, 'must be an object');
  const type = map.type ?? 'region';
  if (typeof type !== 'string') fail(where, '"type" must be a string');
  if (Object.hasOwn(UNSUPPORTED_ATTACHMENTS, type)) {
    fail(where, `${UNSUPPORTED_ATTACHMENTS[type]} are outside the MotionForge subset`);
  }
  if (type !== 'region' && type !== 'mesh') fail(where, `attachment type "${type}" is not supported`);
  if ('sequence' in map) fail(where, 'sequences are outside the MotionForge subset');
  if ('parent' in map) fail(where, 'linked meshes are outside the MotionForge subset');
  const name = optionalString(map, 'name', where) ?? key;
  const path = optionalString(map, 'path', where) ?? name;
  const region = regionsByName.get(path);
  if (!region) fail(where, `atlas region "${path}" is not in the atlas`);
  const page = pages[region.page];
  if (!page) fail(where, `atlas region "${path}" refers to a missing page`);
  const tint = color(map.color ?? 'ffffffff', false, `${where} color`);
  const common = { id, skin, slot, key, name, path, page: region.page, color: tint };

  if (type === 'region') {
    const fields = ['type', 'name', 'path', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'width', 'height', 'color'];
    checkKeys(map, fields, where);
    const x = number(map, 'x', 0, where);
    const y = number(map, 'y', 0, where);
    const rotation = number(map, 'rotation', 0, where);
    const scaleX = number(map, 'scaleX', 1, where);
    const scaleY = number(map, 'scaleY', 1, where);
    const width = number(map, 'width', 32, where);
    const height = number(map, 'height', 32, where);
    // Packed rectangle inside the attachment's unscaled, centred image space.
    const regionScaleX = width / region.originalWidth;
    const regionScaleY = height / region.originalHeight;
    const left = -width / 2 + region.offsetX * regionScaleX;
    const bottom = -height / 2 + region.offsetY * regionScaleY;
    const right = left + region.width * regionScaleX;
    const top = bottom + region.height * regionScaleY;
    const cos = Math.cos(rotation * DEG);
    const sin = Math.sin(rotation * DEG);
    const corners = [left, bottom, left, top, right, top, right, bottom];
    const local = new Float64Array(8);
    for (let i = 0; i < 8; i += 2) {
      const sx = corners[i] * scaleX;
      const sy = corners[i + 1] * scaleY;
      local[i] = sx * cos - sy * sin + x;
      local[i + 1] = sx * sin + sy * cos + y;
    }
    // Image-pixel corners (y down) of the packed rectangle, in the same order.
    const packedLeft = region.offsetX;
    const packedRight = region.offsetX + region.width;
    const packedTop = region.originalHeight - region.offsetY - region.height;
    const packedBottom = region.originalHeight - region.offsetY;
    const imageCorners = [
      packedLeft,
      packedBottom,
      packedLeft,
      packedTop,
      packedRight,
      packedTop,
      packedRight,
      packedBottom
    ];
    const uvs = new Float32Array(8);
    for (let i = 0; i < 8; i += 2) {
      const [u, v] = imageToPage(region, page, imageCorners[i], imageCorners[i + 1]);
      uvs[i] = u;
      uvs[i + 1] = v;
    }
    return { ...common, type: 'region', vertexCount: 4, local, uvs, triangles: Uint16Array.from(QUAD_TRIANGLES) };
  }

  const meshFields = ['type', 'name', 'path', 'uvs', 'triangles', 'vertices', 'hull', 'edges', 'width', 'height'];
  checkKeys(map, [...meshFields, 'color'], where);
  const uvList = numberArray(map.uvs, `${where} uvs`);
  if (uvList.length === 0 || uvList.length % 2 !== 0) fail(where, '"uvs" must hold an even, non-zero count of numbers');
  const vertexCount = uvList.length / 2;
  if (vertexCount > MAX_MESH_VERTICES) {
    fail(where, `has ${vertexCount} vertices; at most ${MAX_MESH_VERTICES} are supported`);
  }
  const vertices = numberArray(map.vertices, `${where} vertices`);
  const triangleList = numberArray(map.triangles, `${where} triangles`);
  if (triangleList.length === 0 || triangleList.length % 3 !== 0) fail(where, '"triangles" must hold index triples');
  const triangles = new Uint16Array(triangleList.length);
  triangleList.forEach((value, index) => {
    if (!Number.isInteger(value) || value < 0 || value >= vertexCount) {
      fail(where, `triangle index ${value} is outside 0..${vertexCount - 1}`);
    }
    triangles[index] = value;
  });
  const hull = number(map, 'hull', 0, where);
  if (!Number.isInteger(hull) || hull < 0 || hull > vertexCount) {
    fail(where, `hull ${hull} is outside 0..${vertexCount}`);
  }
  if ('edges' in map) numberArray(map.edges, `${where} edges`);
  number(map, 'width', 0, where);
  number(map, 'height', 0, where);

  const uvs = new Float32Array(uvList.length);
  for (let i = 0; i < uvList.length; i += 2) {
    const [u, v] = imageToPage(region, page, uvList[i] * region.originalWidth, uvList[i + 1] * region.originalHeight);
    uvs[i] = u;
    uvs[i + 1] = v;
  }

  if (vertices.length === uvList.length) {
    return {
      ...common,
      type: 'mesh',
      vertexCount,
      hull,
      weighted: false,
      local: Float64Array.from(vertices),
      deformLength: vertices.length,
      uvs,
      triangles
    };
  }
  if (vertices.length < uvList.length) fail(where, '"vertices" is shorter than "uvs"');
  // Weighted: per vertex, an influence count followed by (bone index, x, y, weight) per influence.
  const starts = new Uint32Array(vertexCount + 1);
  const influenceBones = [];
  const influenceValues = [];
  let compatible = boneCount <= 60;
  let cursor = 0;
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    starts[vertex] = influenceBones.length;
    if (cursor >= vertices.length) fail(where, `weighted vertices end before vertex ${vertex}`);
    const count = vertices[cursor++];
    if (!Number.isInteger(count) || count < 1 || count > boneCount) {
      fail(where, `vertex ${vertex} has an invalid influence count ${count}`);
    }
    if (cursor + count * 4 > vertices.length) fail(where, `weighted vertices end inside vertex ${vertex}`);
    if (count > 4) compatible = false;
    for (let k = 0; k < count; k++) {
      const bone = vertices[cursor];
      if (!Number.isInteger(bone) || bone < 0 || bone >= boneCount) {
        fail(where, `vertex ${vertex} refers to bone index ${bone}, outside 0..${boneCount - 1}`);
      }
      influenceBones.push(bone);
      influenceValues.push(vertices[cursor + 1], vertices[cursor + 2], vertices[cursor + 3]);
      cursor += 4;
    }
  }
  starts[vertexCount] = influenceBones.length;
  if (cursor !== vertices.length) fail(where, `weighted vertices hold ${vertices.length - cursor} extra values`);
  const record = {
    ...common,
    type: 'mesh',
    vertexCount,
    hull,
    weighted: true,
    starts,
    influenceBones: Int32Array.from(influenceBones),
    influenceValues: Float64Array.from(influenceValues),
    deformLength: influenceBones.length * 2,
    uvs,
    triangles
  };
  // Only offer a GPU binding when the complete set fits, without dropping
  // or renormalizing any weights. Bound both factors before float32 math.
  if (compatible && record.influenceValues.every(value => Math.abs(value) <= 1e7)) record.binding = meshBinding(record);
  return record;
}

function meshBinding(record, regionBone) {
  // No mutable view of the compiled rig escapes to the uploader or inspectors.
  const { starts, influenceValues: values, influenceBones, vertexCount, uvs, triangles, local } = record;
  return Object.freeze({
    bytes: vertexCount * 64 + uvs.byteLength + triangles.byteLength,
    buffers() {
      const influences = new Float32Array(vertexCount * 16);
      for (let i = 0; i < vertexCount; i++) {
        let target = i * 16;
        if (regionBone !== undefined) {
          // One unit influence at the compiled corner. The other three have zero weight.
          influences[target] = local[i * 2];
          influences[target + 1] = local[i * 2 + 1];
          influences[target + 2] = 1;
          influences[target + 3] = regionBone;
          continue;
        }
        for (let j = starts[i]; j < starts[i + 1]; j++) {
          influences[target++] = values[j * 3];
          influences[target++] = values[j * 3 + 1];
          influences[target++] = values[j * 3 + 2];
          influences[target++] = influenceBones[j];
        }
      }
      return { influences, uvs: uvs.slice(), triangles: triangles.slice() };
    }
  });
}

/**
 * Maps a point of the original (untrimmed) image, in pixels with y down, to page-normalised texture coordinates.
 * The packed rectangle is stored on the page turned counter-clockwise (as seen on the page image) by the region's
 * `rotate` degrees: with 90, the image's top edge runs up the left side of the occupied page rectangle.
 */
function imageToPage(region, page, px, py) {
  const qx = px - region.offsetX;
  const qy = py - (region.originalHeight - region.offsetY - region.height);
  let sx;
  let sy;
  switch (region.rotate) {
    case 90:
      sx = qy;
      sy = region.width - qx;
      break;
    case 180:
      sx = region.width - qx;
      sy = region.height - qy;
      break;
    case 270:
      sx = region.height - qy;
      sy = qx;
      break;
    default:
      sx = qx;
      sy = qy;
  }
  return [(region.x + sx) / page.width, (region.y + sy) / page.height];
}

function readAnimations(map, refs) {
  if (!isPlainObject(map)) fail('animations', 'must be an object');
  const animations = new Map();
  for (const [name, animation] of Object.entries(map)) {
    animations.set(name, readAnimation(name, animation, refs));
  }
  return animations;
}

function readAnimation(name, map, { boneIndex, slotIndex, skins, slots, eventDefinitions }) {
  const where = `animation "${name}"`;
  if (!isPlainObject(map)) fail(where, 'must be an object');
  for (const key of Object.keys(CONSTRAINT_KEYS)) {
    if (Object.hasOwn(map, key) && !isEmpty(map[key])) {
      fail(where, `${CONSTRAINT_KEYS[key]} timelines are outside the MotionForge subset`);
    }
  }
  checkKeys(map, ['bones', 'slots', 'attachments', 'drawOrder', 'events', ...Object.keys(CONSTRAINT_KEYS)], where, {
    deform: 'the pre-4.1 "deform" layout (use attachments.<skin>.<slot>.<attachment>.deform) is',
    draworder: 'the pre-4.0 "draworder" spelling is'
  });
  let duration = 0;
  const track = time => {
    if (time > duration) duration = time;
  };

  const boneTimelines = [];
  const bonesMap = map.bones ?? {};
  if (!isPlainObject(bonesMap)) fail(where, '"bones" must be an object');
  for (const [boneName, timelines] of Object.entries(bonesMap)) {
    if (!boneIndex.has(boneName)) fail(where, `bone "${boneName}" is not defined`);
    if (!isPlainObject(timelines)) fail(`${where} bone "${boneName}"`, 'timelines must be an object');
    const used = new Set();
    for (const [kind, keys] of Object.entries(timelines)) {
      const timelineWhere = `${where} bone "${boneName}" ${kind}`;
      const spec = Object.hasOwn(BONE_TIMELINES, kind) ? BONE_TIMELINES[kind] : null;
      if (!spec) {
        const message = kind === 'inherit' ? 'inherit timelines are' : `timeline "${kind}" is`;
        fail(timelineWhere, `${message} outside the MotionForge subset`);
      }
      for (const channel of spec.channels) {
        if (used.has(channel)) fail(timelineWhere, `overlaps another timeline on ${CHANNEL_NAMES[channel]}`);
        used.add(channel);
      }
      const curve = readCurveTimeline(keys, spec.fields, spec.fallback, timelineWhere, (key, values) => {
        checkKeys(key, ['time', 'curve', ...spec.fields], timelineWhere);
        spec.fields.forEach((field, index) => {
          values[index] = number(key, field, spec.fallback, timelineWhere);
        });
      });
      track(curve.times[curve.times.length - 1]);
      boneTimelines.push({ bone: boneIndex.get(boneName), channels: spec.channels, multiply: spec.multiply, curve });
    }
  }

  const attachmentTimelines = [];
  const colorTimelines = [];
  const slotsMap = map.slots ?? {};
  if (!isPlainObject(slotsMap)) fail(where, '"slots" must be an object');
  for (const [slotName, timelines] of Object.entries(slotsMap)) {
    if (!slotIndex.has(slotName)) fail(where, `slot "${slotName}" is not defined`);
    if (!isPlainObject(timelines)) fail(`${where} slot "${slotName}"`, 'timelines must be an object');
    const slot = slotIndex.get(slotName);
    const kinds = Object.keys(timelines);
    if (kinds.includes('rgba') && (kinds.includes('rgb') || kinds.includes('alpha'))) {
      fail(`${where} slot "${slotName}"`, '"rgba" overlaps "rgb"/"alpha"');
    }
    for (const [kind, keys] of Object.entries(timelines)) {
      const timelineWhere = `${where} slot "${slotName}" ${kind}`;
      if (kind === 'attachment') {
        const timeline = readAttachmentTimeline(keys, timelineWhere);
        track(timeline.times[timeline.times.length - 1]);
        attachmentTimelines.push({ slot, ...timeline });
      } else if (kind === 'rgba' || kind === 'rgb') {
        const channels = kind === 'rgba' ? 4 : 3;
        const curve = readCurveTimeline(keys, new Array(channels).fill(''), 0, timelineWhere, (key, values) => {
          checkKeys(key, ['time', 'curve', 'color'], timelineWhere);
          if (typeof key.color !== 'string') fail(timelineWhere, 'each key needs a "color"');
          const parsed = color(key.color, kind === 'rgb', `${timelineWhere} color`);
          for (let i = 0; i < channels; i++) values[i] = parsed[i];
        });
        track(curve.times[curve.times.length - 1]);
        colorTimelines.push({ slot, first: 0, count: channels, curve });
      } else if (kind === 'alpha') {
        const curve = readCurveTimeline(keys, ['value'], 0, timelineWhere, (key, values) => {
          checkKeys(key, ['time', 'curve', 'value'], timelineWhere);
          values[0] = number(key, 'value', 0, timelineWhere);
        });
        track(curve.times[curve.times.length - 1]);
        colorTimelines.push({ slot, first: 3, count: 1, curve });
      } else if (kind === 'rgba2' || kind === 'rgb2') {
        fail(timelineWhere, 'two-colour tinting timelines are outside the MotionForge subset');
      } else if (kind === 'sequence') {
        fail(timelineWhere, 'sequence timelines are outside the MotionForge subset');
      } else {
        fail(timelineWhere, `slot timeline "${kind}" is not supported`);
      }
    }
  }

  /** @type {Map<number, object>} attachment id -> deform timeline */
  const deformTimelines = new Map();
  const attachmentsMap = map.attachments ?? {};
  if (!isPlainObject(attachmentsMap)) fail(where, '"attachments" must be an object');
  for (const [skinName, skinMap] of Object.entries(attachmentsMap)) {
    const skin = skins.get(skinName);
    if (!skin) fail(where, `skin "${skinName}" is not defined`);
    if (!isPlainObject(skinMap)) fail(`${where} skin "${skinName}"`, 'must be an object');
    for (const [slotName, slotMap] of Object.entries(skinMap)) {
      if (!slotIndex.has(slotName)) fail(where, `slot "${slotName}" is not defined`);
      if (!isPlainObject(slotMap)) fail(`${where} skin "${skinName}" slot "${slotName}"`, 'must be an object');
      for (const [key, timelines] of Object.entries(slotMap)) {
        const attachmentWhere = `${where} attachment "${key}" of slot "${slotName}" in skin "${skinName}"`;
        const record = skin.get(slotIndex.get(slotName))?.get(key);
        if (!record) fail(attachmentWhere, 'is not defined in that skin');
        if (!isPlainObject(timelines)) fail(attachmentWhere, 'must be an object');
        checkKeys(timelines, ['deform'], attachmentWhere, { sequence: 'sequence timelines' });
        if (!('deform' in timelines)) continue;
        if (record.type !== 'mesh') fail(attachmentWhere, 'deform timelines need a mesh attachment');
        const timeline = readDeformTimeline(timelines.deform, record, `${attachmentWhere} deform`);
        track(timeline.times[timeline.times.length - 1]);
        deformTimelines.set(record.id, timeline);
      }
    }
  }

  let drawOrder = null;
  if ('drawOrder' in map) {
    drawOrder = readDrawOrderTimeline(map.drawOrder, slots, `${where} drawOrder`);
    if (drawOrder.times.length > 0) track(drawOrder.times[drawOrder.times.length - 1]);
  }

  const events = [];
  if ('events' in map) {
    const list = map.events;
    if (!Array.isArray(list)) fail(`${where} events`, 'must be an array of keys');
    let last = 0;
    list.forEach((key, index) => {
      const eventWhere = `${where} events[${index}]`;
      if (!isPlainObject(key)) fail(eventWhere, 'must be an object');
      checkKeys(key, ['time', 'name', 'int', 'float', 'string'], eventWhere, {
        volume: 'event audio is',
        balance: 'event audio is'
      });
      const time = keyTime(key, eventWhere);
      if (time < last) fail(eventWhere, 'keys must be in time order');
      last = time;
      const definition = eventDefinitions.get(key.name);
      if (!definition) fail(eventWhere, `event "${key.name}" has no definition in the top-level "events"`);
      const int = number(key, 'int', definition.int, eventWhere);
      if (!Number.isInteger(int)) fail(eventWhere, '"int" must be an integer');
      events.push({
        time,
        name: definition.name,
        int,
        float: number(key, 'float', definition.float, eventWhere),
        string: optionalString(key, 'string', eventWhere) ?? definition.string
      });
      track(time);
    });
  }

  return { name, duration, boneTimelines, attachmentTimelines, colorTimelines, deformTimelines, drawOrder, events };
}

/**
 * Reads keys whose values interpolate. `fields` gives the channel count; `readValues(key, values)` fills one key.
 */
function readCurveTimeline(keys, fields, fallback, where, readValues) {
  if (!Array.isArray(keys) || keys.length === 0) fail(where, 'must be a non-empty array of keys');
  const count = keys.length;
  const channels = fields.length;
  const times = new Float64Array(count);
  const values = new Float64Array(count * channels);
  const types = new Uint8Array(count);
  const beziers = new Float64Array(count * channels * 4);
  const scratch = new Float64Array(channels).fill(fallback);
  for (let i = 0; i < count; i++) {
    const key = keys[i];
    const keyWhere = `${where} key ${i}`;
    if (!isPlainObject(key)) fail(keyWhere, 'must be an object');
    times[i] = keyTime(key, keyWhere);
    if (i > 0 && times[i] < times[i - 1]) fail(keyWhere, 'keys must be in time order');
    readValues(key, scratch);
    values.set(scratch, i * channels);
    types[i] = readCurve(key.curve, channels, beziers, i * channels * 4, keyWhere);
  }
  return { times, values, channels, types, beziers };
}

function readCurve(curve, channels, out, offset, where) {
  if (curve === undefined) return LINEAR;
  if (curve === 'stepped') return STEPPED;
  if (!Array.isArray(curve)) {
    fail(where, `curve ${JSON.stringify(curve)} must be "stepped" or an array of Bézier handles`);
  }
  if (curve.length !== channels * 4) {
    fail(where, `a Bézier curve needs ${channels * 4} numbers (cx1, cy1, cx2, cy2 per channel), not ${curve.length}`);
  }
  for (let i = 0; i < curve.length; i++) {
    if (typeof curve[i] !== 'number' || !Number.isFinite(curve[i])) {
      fail(where, 'Bézier handles must be finite numbers');
    }
    out[offset + i] = curve[i];
  }
  return BEZIER;
}

function readAttachmentTimeline(keys, where) {
  if (!Array.isArray(keys) || keys.length === 0) fail(where, 'must be a non-empty array of keys');
  const times = new Float64Array(keys.length);
  const names = keys.map((key, index) => {
    const keyWhere = `${where} key ${index}`;
    if (!isPlainObject(key)) fail(keyWhere, 'must be an object');
    checkKeys(key, ['time', 'name'], keyWhere);
    times[index] = keyTime(key, keyWhere);
    if (index > 0 && times[index] < times[index - 1]) fail(keyWhere, 'keys must be in time order');
    const name = key.name ?? null;
    if (name !== null && typeof name !== 'string') fail(keyWhere, '"name" must be a string or null');
    return name;
  });
  return { times, names };
}

function readDeformTimeline(keys, record, where) {
  if (!Array.isArray(keys) || keys.length === 0) fail(where, 'must be a non-empty array of keys');
  const length = record.deformLength;
  const times = new Float64Array(keys.length);
  const types = new Uint8Array(keys.length);
  const beziers = new Float64Array(keys.length * 4);
  const vectors = keys.map((key, index) => {
    const keyWhere = `${where} key ${index}`;
    if (!isPlainObject(key)) fail(keyWhere, 'must be an object');
    checkKeys(key, ['time', 'offset', 'vertices', 'curve'], keyWhere);
    times[index] = keyTime(key, keyWhere);
    if (index > 0 && times[index] < times[index - 1]) fail(keyWhere, 'keys must be in time order');
    types[index] = readCurve(key.curve, 1, beziers, index * 4, keyWhere);
    const vector = new Float64Array(length);
    if ('vertices' in key) {
      const offset = number(key, 'offset', 0, keyWhere);
      const values = numberArray(key.vertices, `${keyWhere} vertices`);
      if (!Number.isInteger(offset) || offset < 0 || offset + values.length > length) {
        fail(keyWhere, `offset ${offset} with ${values.length} values exceeds the ${length} deform values of the mesh`);
      }
      vector.set(values, offset);
    } else if ('offset' in key) {
      number(key, 'offset', 0, keyWhere);
    }
    return vector;
  });
  return { times, types, beziers, vectors, length };
}

function readDrawOrderTimeline(keys, slots, where) {
  if (!Array.isArray(keys)) fail(where, 'must be an array of keys');
  const slotNames = new Map(slots.map((slot, index) => [slot.name, index]));
  const count = slots.length;
  const times = new Float64Array(keys.length);
  const orders = keys.map((key, index) => {
    const keyWhere = `${where} key ${index}`;
    if (!isPlainObject(key)) fail(keyWhere, 'must be an object');
    checkKeys(key, ['time', 'offsets'], keyWhere);
    times[index] = keyTime(key, keyWhere);
    if (index > 0 && times[index] < times[index - 1]) fail(keyWhere, 'keys must be in time order');
    if (!('offsets' in key)) return null;
    if (!Array.isArray(key.offsets)) fail(keyWhere, '"offsets" must be an array');
    const order = new Int32Array(count).fill(-1);
    const moved = new Uint8Array(count);
    for (const entry of key.offsets) {
      if (!isPlainObject(entry)) fail(keyWhere, 'each offset must be an object');
      checkKeys(entry, ['slot', 'offset'], keyWhere);
      const slot = slotNames.get(entry.slot);
      if (slot === undefined) fail(keyWhere, `slot ${JSON.stringify(entry.slot)} is not defined`);
      if (moved[slot]) fail(keyWhere, `slot "${entry.slot}" is listed twice`);
      const offset = number(entry, 'offset', 0, keyWhere);
      const target = slot + offset;
      if (!Number.isInteger(offset) || target < 0 || target >= count) {
        fail(keyWhere, `offset ${offset} moves slot "${entry.slot}" outside the draw order`);
      }
      if (order[target] !== -1) fail(keyWhere, `two slots are moved to draw position ${target}`);
      order[target] = slot;
      moved[slot] = 1;
    }
    // Slots that did not move fill the remaining positions in their setup order.
    let next = 0;
    for (let position = 0; position < count; position++) {
      if (order[position] !== -1) continue;
      while (moved[next]) next++;
      order[position] = next++;
    }
    return order;
  });
  return { times, orders };
}

// ---------------------------------------------------------------------------------------------------------------
// Evaluation.

/** Index of the last key at or before `time`, or 0 when `time` precedes the first key. */
function keyIndex(times, time) {
  let low = 0;
  let high = times.length - 1;
  if (!(time >= times[0])) return 0;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (times[middle] <= time) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Cubic Bézier value through 0..1 parameter `s`. */
function cubic(p0, p1, p2, p3, s) {
  const r = 1 - s;
  return r * r * r * p0 + 3 * r * r * s * p1 + 3 * r * s * s * p2 + s * s * s * p3;
}

/**
 * A Bézier key's value at `time` as the Spine runtimes evaluate it, rather than the exact curve: the curve is taken
 * at each tenth of its parameter and the points are joined by straight lines, from the key's start to its end. The
 * preview then poses a rig as the official runtime that plays it does.
 */
function spineBezier(time1, value1, cx1, cy1, cx2, cy2, time2, value2, time) {
  let px = time1;
  let py = value1;
  for (let k = 1; k < 10; k++) {
    const x = cubic(time1, cx1, cx2, time2, k / 10);
    const y = cubic(value1, cy1, cy2, value2, k / 10);
    if (x >= time) return x === px ? y : py + ((time - px) / (x - px)) * (y - py);
    px = x;
    py = y;
  }
  return py + ((time - px) / (time2 - px)) * (value2 - py);
}

// Cache the evaluator's original nine interior points, preserving binary64
// operations and their order even for crossing or coincident Bézier handles.
// Larger clips keep the original sampler after this rig's 256 KiB allowance.
function prepareCurvePoints(animations) {
  let available = 256 * 1024;
  for (const clip of animations.values()) {
    for (const { curve } of clip.boneTimelines) {
      const { times, values, channels, types, beziers } = curve;
      const count = (times.length - 1) * channels * 18;
      if (!count || count * 8 > available || !types.includes(BEZIER)) continue;
      const points = new Float64Array(count);
      curve.points = points;
      available -= points.byteLength;
      for (let key = 0; key < times.length - 1; key++) {
        if (types[key] !== BEZIER) continue;
        for (let c = 0; c < channels; c++) {
          const i = key * channels + c,
            b = i * 4;
          let p = i * 18;
          for (let k = 1; k < 10; k++) {
            points[p++] = cubic(times[key], beziers[b], beziers[b + 2], times[key + 1], k / 10);
            points[p++] = cubic(values[i], beziers[b + 1], beziers[b + 3], values[i + channels], k / 10);
          }
        }
      }
    }
  }
}

function sampledBezier(points, start, px, py, time2, value2, time) {
  const end = start + 18;
  for (let i = start; i < end; i += 2) {
    const x = points[i],
      y = points[i + 1];
    if (x >= time) return x === px ? y : py + ((time - px) / (x - px)) * (y - py);
    px = x;
    py = y;
  }
  return py + ((time - px) / (time2 - px)) * (value2 - py);
}

/** Writes the curve timeline's channel values at `time` into `out`. */
function sampleCurve(curve, time, out) {
  const { times, values, channels, types, beziers } = curve;
  const i = keyIndex(times, time);
  const base = i * channels;
  if (i === times.length - 1 || types[i] === STEPPED || time < times[i]) {
    for (let c = 0; c < channels; c++) out[c] = values[base + c];
    return;
  }
  const t0 = times[i];
  const t1 = times[i + 1];
  if (types[i] === LINEAR) {
    const percent = (time - t0) / (t1 - t0);
    for (let c = 0; c < channels; c++) {
      const v0 = values[base + c];
      out[c] = v0 + (values[base + channels + c] - v0) * percent;
    }
    return;
  }
  if (curve.points) {
    for (let c = 0; c < channels; c++) {
      const n = base + c;
      out[c] = sampledBezier(curve.points, n * 18, t0, values[n], t1, values[n + channels], time);
    }
    return;
  }
  for (let c = 0; c < channels; c++) {
    const b = (i * channels + c) * 4;
    out[c] = spineBezier(
      t0,
      values[base + c],
      beziers[b],
      beziers[b + 1],
      beziers[b + 2],
      beziers[b + 3],
      t1,
      values[base + channels + c],
      time
    );
  }
}

/** Writes the deform vector at `time` into `out`. */
function sampleDeform(timeline, time, out) {
  const { times, types, beziers, vectors } = timeline;
  const i = keyIndex(times, time);
  if (i === times.length - 1 || types[i] === STEPPED || time < times[i]) {
    out.set(vectors[i]);
    return;
  }
  const t0 = times[i];
  const t1 = times[i + 1];
  let percent;
  if (types[i] === LINEAR) percent = (time - t0) / (t1 - t0);
  else {
    percent = spineBezier(
      t0,
      0,
      beziers[i * 4],
      beziers[i * 4 + 1],
      beziers[i * 4 + 2],
      beziers[i * 4 + 3],
      t1,
      1,
      time
    );
  }
  const from = vectors[i];
  const to = vectors[i + 1];
  for (let k = 0; k < out.length; k++) out[k] = from[k] + (to[k] - from[k]) * percent;
}

/** Local bone channels for an animation at a time (setup values for untouched channels). */
function animatedLocals(context, animation, time) {
  const locals = new Float64Array(context.setup);
  if (!animation) return locals;
  const values = new Float64Array(2);
  const timelines = animation.boneTimelines;
  for (let t = 0; t < timelines.length; t++) {
    const timeline = timelines[t];
    // Before a timeline's first key the runtimes show the setup pose, not the first key.
    if (time < timeline.curve.times[0]) continue;
    sampleCurve(timeline.curve, time, values);
    const base = timeline.bone * CHANNELS;
    for (let index = 0; index < timeline.channels.length; index++) {
      const k = base + timeline.channels[index];
      const setup = context.setup[k];
      locals[k] = timeline.multiply ? setup * values[index] : setup + values[index];
    }
  }
  return locals;
}

function findAnimation(context, name, where) {
  if (typeof name !== 'string') throw new TypeError(`${where}: the animation name must be a string`);
  const animation = context.animations.get(name);
  if (!animation) throw new Error(`${where}: animation "${name}" is not defined`);
  return animation;
}

function finiteOption(options, key, fallback, where) {
  const value = options[key] ?? fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${where}: "${key}" must be a finite number`);
  }
  return value;
}

// Native controls are transient pose inputs. They never change an imported timeline,
// setup pose or another player that references this rig.
const CONSTRAINT_FIELDS = {
  limit: ['min', 'max'],
  offset: ['x', 'y', 'rotate', 'scaleX', 'scaleY'],
  ik: ['child', 'tip', 'bend', 'length', 'axis', 'x', 'y'],
  follow: ['target', 'x', 'y', 'rotate', 'position', 'orient', 'scale'],
  path: ['points', 't', 'orient', 'rotate'],
  surface: ['points', 'u', 'v', 'orient', 'rotate']
};
const layerFields = ['animation', 'mask', 'weight', 'additive', 'descendants', 'time', 'speed', 'loop'];
function controlValue(row, key, fallback, min = -100000, max = 100000) {
  const n = row[key] === undefined ? fallback : row[key];
  if (!Number.isFinite(n) || n < min || n > max) fail('rig.pose', 'invalid ' + key);
  return n;
}
function controlFlag(row, key, fallback) {
  if (row[key] === undefined) return fallback;
  if (typeof row[key] !== 'boolean') fail('rig.pose', 'invalid ' + key);
  return row[key];
}
function controlBone(context, name) {
  if (typeof name !== 'string' || name.length > 256 || !context.boneIndex.has(name))
    fail('rig.pose', 'unknown control bone');
  return context.boneIndex.get(name);
}
function checkControls(context, list, max) {
  if (!context.info.format || !Array.isArray(list) || list.length > max)
    fail('rig.pose', 'invalid Egret Bones control list');
}
function shortest(delta) {
  return delta - 360 * Math.round(delta / 360);
}

// Only authored bone channels participate. Neither the wardrobe nor event clocks
// are sampled from overlays, and before a first key the lower channel stays live.
function applyLayers(context, locals, layers, time) {
  checkControls(context, layers, 8);
  const values = new Float64Array(2);
  for (const layer of layers) {
    if (!isPlainObject(layer)) fail('rig.pose', 'invalid layer');
    checkKeys(layer, layerFields, 'layer');
    const animation = findAnimation(context, layer.animation, 'layer');
    if (layer.animation.length > 256) fail('layer', 'animation name too long');
    const weight = controlValue(layer, 'weight', 1, 0, 1);
    const descendants = controlFlag(layer, 'descendants', true);
    const additive = controlFlag(layer, 'additive', false);
    const loop = controlFlag(layer, 'loop', true);
    const speed = controlValue(layer, 'speed', 1, 0, 8);
    const t = controlValue(layer, 'time', time * speed, 0, 86400);
    const duration = animation.duration;
    if (duration > 86400) fail('layer', 'clip exceeds one day');
    const at = Math.fround(loop && duration > 0 ? t % duration : Math.min(t, duration));
    let mask;
    if (layer.mask !== undefined) {
      if (!Array.isArray(layer.mask) || !layer.mask.length || layer.mask.length > 128) fail('layer', 'invalid mask');
      mask = new Set();
      for (const name of layer.mask) mask.add(controlBone(context, name));
      if (descendants)
        for (let i = 0; i < context.bones.length; i++) if (mask.has(context.bones[i].parent)) mask.add(i);
    }
    if (!weight) continue;
    for (const timeline of animation.boneTimelines) {
      if ((mask && !mask.has(timeline.bone)) || at < timeline.curve.times[0]) continue;
      sampleCurve(timeline.curve, at, values);
      for (let k = 0; k < timeline.channels.length; k++) {
        const slot = timeline.channels[k],
          i = timeline.bone * CHANNELS + slot;
        if (additive) {
          if (timeline.multiply) locals[i] *= 1 + weight * (values[k] - 1);
          else locals[i] += weight * values[k];
        } else {
          const target = timeline.multiply ? context.setup[i] * values[k] : context.setup[i] + values[k];
          const delta = target - locals[i];
          locals[i] += weight * (slot === ROTATION ? shortest(delta) : delta);
        }
      }
    }
  }
}

// Linear part at zero rotation. The axes can be reflected, scaled differently
// and sheared. Rotation acts on the left of this matrix.
function basis(locals, i, angle = 0) {
  const x = (angle + locals[i + SHEAR_X]) * DEG,
    y = (angle + 90 + locals[i + SHEAR_Y]) * DEG;
  const sx = locals[i + SCALE_X],
    sy = locals[i + SCALE_Y];
  return [Math.cos(x) * sx, Math.cos(y) * sy, Math.sin(x) * sx, Math.sin(y) * sy];
}
function project([a, b, c, d], x, y) {
  return [a * x + b * y, c * x + d * y];
}
function invert([a, b, c, d]) {
  const det = a * d - b * c;
  if (Math.abs(det) <= 1e-12 * Math.hypot(a, c) * Math.hypot(b, d)) return null;
  return [d / det, -b / det, -c / det, a / det];
}
// Rebuild only the ancestors needed by this control. Each operation sees
// changes made by earlier controls, including those to the target's ancestors.
function controlFrame(context, locals, index, root) {
  let a = 1,
    b = 0,
    c = 0,
    d = 1,
    x = 0,
    y = 0;
  for (let i = index; i >= 0; i = context.bones[i].parent) {
    const base = i * CHANNELS;
    const [u, v, w, z] = basis(locals, base, locals[base + ROTATION]);
    [a, b, c, d, x, y] = [
      u * a + v * c,
      u * b + v * d,
      w * a + z * c,
      w * b + z * d,
      u * x + v * y + locals[base],
      w * x + z * y + locals[base + Y]
    ];
  }
  const [sx, sy, tx, ty] = root;
  return [sx * a, sx * b, sy * c, sy * d, sx * x + tx, sy * y + ty];
}

// Pick the requested elbow half-plane. A nonuniform upper arm makes
// the reachable locus elliptical, so the circular cosine rule alone is
// insufficient. Bracket a root, or refine the closest reachable radius.
function elbowAngle(matrix, origin, heading, length, distance, sign) {
  const [a, b, c, d] = matrix;
  const first = Math.hypot(...origin),
    second = length * Math.hypot(a, c);
  if (Math.abs(a * b + c * d) + Math.abs(a * a + c * c - b * b - d * d) < 1e-10 * (a * a + c * c)) {
    const dot = (distance * distance - first * first - second * second) / (2 * first * second);
    return heading + sign * Math.acos(Math.max(-1, Math.min(1, dot)));
  }
  function error(turn) {
    const theta = heading + sign * turn;
    const dx = length * Math.cos(theta),
      dy = length * Math.sin(theta);
    return Math.hypot(origin[0] + a * dx + b * dy, origin[1] + c * dx + d * dy) - distance;
  }
  const step = Math.PI / 32;
  let best = 0,
    last = error(0),
    min = Math.abs(last);
  for (let i = 1; i <= 32; i++) {
    const turn = i * step,
      delta = error(turn);
    if (last * delta < 0) {
      let lo = turn - step,
        hi = turn;
      for (let j = 0; j < 42; j++) {
        const mid = (lo + hi) / 2;
        if (error(mid) * last > 0) lo = mid;
        else hi = mid;
      }
      return heading + (sign * (lo + hi)) / 2;
    }
    if (Math.abs(delta) < min) {
      min = Math.abs(delta);
      best = turn;
    }
    last = delta;
  }
  let lo = Math.max(0, best - step),
    hi = Math.min(Math.PI, best + step);
  for (let i = 0; i < 44; i++) {
    const m = (hi - lo) / 3;
    if (Math.abs(error(lo + m)) < Math.abs(error(hi - m))) hi -= m;
    else lo += m;
  }
  const mid = (lo + hi) / 2;
  return heading + sign * (Math.abs(error(mid)) < min ? mid : best);
}

function solveArm(context, locals, row, index, weight, frame, inverse) {
  const child = controlBone(context, row.child),
    start = index * CHANNELS,
    mid = child * CHANNELS;
  const bend = controlValue(row, 'bend', 1, -1, 1);
  if (Math.abs(bend) !== 1 || context.bones[child].parent !== index) fail('ik', 'expected a direct child and bend ±1');
  let tx, ty;
  if (row.tip !== undefined) {
    const tip = controlBone(context, row.tip);
    if (context.bones[tip].parent !== child || row.length !== undefined || row.axis !== undefined)
      fail('ik', 'invalid tip');
    tx = locals[tip * CHANNELS];
    ty = locals[tip * CHANNELS + Y];
  } else {
    const length = controlValue(row, 'length', context.bones[child].length, 0);
    if (!length) fail('ik', 'specify a tip or positive length');
    const axis = controlValue(row, 'axis', 0) * DEG;
    tx = length * Math.cos(axis);
    ty = length * Math.sin(axis);
  }
  const x = controlValue(row, 'x'),
    y = controlValue(row, 'y');
  const matrix = basis(locals, start);
  const ex = locals[mid],
    ey = locals[mid + Y];
  const origin = project(matrix, ex, ey),
    tip = project(basis(locals, mid), tx, ty);
  const length = Math.hypot(...tip);
  // A zero scale or folded joint may be temporary. Leave its animation intact
  // for this sample instead of breaking the clock or producing invalid vertices.
  if (!inverse || !invert(matrix) || Math.hypot(...origin) < 1e-9 || length < 1e-9 || !weight) return;
  const target = project(inverse, x - frame[4], y - frame[5]);
  const dx = target[0] - locals[start],
    dy = target[1] - locals[start + Y];
  const parity = Math.sign(matrix[0] * matrix[3] - matrix[1] * matrix[2]);
  const angle = elbowAngle(matrix, origin, Math.atan2(ey, ex), length, Math.hypot(dx, dy), bend * parity);
  const projected = project(matrix, length * Math.cos(angle), length * Math.sin(angle));
  const heading = Math.atan2(dy, dx) - Math.atan2(origin[1] + projected[1], origin[0] + projected[0]);
  locals[start + ROTATION] += weight * shortest(heading / DEG - locals[start + ROTATION]);
  locals[mid + ROTATION] += weight * shortest((angle - Math.atan2(tip[1], tip[0])) / DEG - locals[mid + ROTATION]);
}

// Return a world position and tangent pair. Paths use arc length, not
// the number of authored segments. A patch uses the order 00, 10, 01, 11.
function guidedPoint(row) {
  const points = row.points,
    patch = row.type === 'surface';
  if (!Array.isArray(points) || (patch ? points.length !== 4 : points.length < 2 || points.length > 128))
    fail(row.type, 'invalid point count');
  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 2) fail(row.type, 'expected [x,y]');
    controlValue(point, 0);
    controlValue(point, 1);
  }
  if (patch) {
    const [[x, y], [r, s], [l, b], [h, k]] = points;
    const u = controlValue(row, 'u', undefined, 0, 1),
      v = controlValue(row, 'v', undefined, 0, 1);
    const ax = r - x,
      ay = s - y,
      bx = l - x,
      by = b - y,
      dx = h - l - ax,
      dy = k - b - ay;
    const first = ax * by - bx * ay;
    const alongU = ax * dy - dx * ay,
      alongV = dx * by - bx * dy;
    if (!(first * (first + alongU) > 0 && first * (first + alongV) > 0 && first * (first + alongU + alongV) > 0))
      fail('surface', 'collapsed or folded patch');
    return [
      ax + v * dx,
      bx + u * dx,
      ay + v * dy,
      by + u * dy,
      x + ax * u + bx * v + dx * u * v,
      y + ay * u + by * v + dy * u * v
    ];
  }
  const t = controlValue(row, 't', undefined, 0, 1);
  let total = 0;
  const segments = [];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1],
      dx = points[i][0] - x,
      dy = points[i][1] - y;
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      total += len;
      segments.push({ x, y, dx, dy, len, end: total });
    }
  }
  if (!total) fail('path', 'zero length');
  const at = t * total;
  const { x, y, dx, dy, len, end } = segments.find(e => e.end >= at);
  const u = clamp01(1 - (end - at) / len);
  return [dx, -dy, dy, dx, x + dx * u, y + dy * u];
}

function applyConstraints(context, locals, list, root) {
  checkControls(context, list, 32);
  for (const row of list) {
    if (!isPlainObject(row) || typeof row.type !== 'string' || !Object.hasOwn(CONSTRAINT_FIELDS, row.type))
      fail('rig.pose', 'invalid bone control');
    checkKeys(row, ['type', 'bone', 'weight', ...CONSTRAINT_FIELDS[row.type]], row.type);
    const index = controlBone(context, row.bone);
    const base = index * CHANNELS,
      angle = base + ROTATION;
    const weight = controlValue(row, 'weight', 1, 0, 1);
    if (row.type === 'offset') {
      locals[base] += weight * controlValue(row, 'x', 0);
      locals[base + Y] += weight * controlValue(row, 'y', 0);
      locals[angle] += weight * controlValue(row, 'rotate', 0);
      locals[base + SCALE_X] *= 1 + weight * (controlValue(row, 'scaleX', 1, 0, 8) - 1);
      locals[base + SCALE_Y] *= 1 + weight * (controlValue(row, 'scaleY', 1, 0, 8) - 1);
      continue;
    }
    if (row.type === 'limit') {
      const min = controlValue(row, 'min'),
        max = controlValue(row, 'max');
      if (min > max) fail('limit', 'inverted limits');
      locals[angle] += weight * (Math.max(min, Math.min(max, locals[angle])) - locals[angle]);
      continue;
    }
    const frame = controlFrame(context, locals, context.bones[index].parent, root);
    const inverse = invert(frame);
    if (row.type === 'ik') {
      solveArm(context, locals, row, index, weight, frame, inverse);
      continue;
    }
    const rotate = controlValue(row, 'rotate', 0),
      orient = controlFlag(row, 'orient', true);
    let position = true,
      scale = false,
      goal;
    if (row.type === 'follow') {
      const target = controlBone(context, row.target);
      for (let i = target; i >= 0; i = context.bones[i].parent)
        if (i === index) fail('follow', 'cannot follow self or descendant');
      position = controlFlag(row, 'position', true);
      scale = controlFlag(row, 'scale', false);
      goal = controlFrame(context, locals, target, root);
      const offset = project(goal, controlValue(row, 'x', 0), controlValue(row, 'y', 0));
      goal[4] += offset[0];
      goal[5] += offset[1];
    } else goal = guidedPoint(row);
    if (!weight || !inverse) continue;
    if (position) {
      const [x, y] = project(inverse, goal[4] - frame[4], goal[5] - frame[5]);
      locals[base] += weight * (x - locals[base]);
      locals[base + Y] += weight * (y - locals[base + Y]);
    }
    const [dx, dy] = project(inverse, goal[0], goal[2]);
    const magnitude = Math.hypot(dx, dy);
    if (orient && magnitude > 1e-12) {
      const theta = Math.atan2(dy, dx) / DEG + rotate - locals[base + SHEAR_X] - (locals[base + SCALE_X] < 0 ? 180 : 0);
      locals[angle] += weight * shortest(theta - locals[angle]);
    }
    if (scale) {
      const [yx, yy] = project(inverse, goal[1], goal[3]);
      const sx = base + SCALE_X;
      const sy = base + SCALE_Y;
      // Keep the target's handedness under mirrored parents. Its shear
      // stays authored on the follower, only the axis lengths are copied.
      const sign =
        (dx * yy - dy * yx) *
        Math.cos((locals[base + SHEAR_Y] - locals[base + SHEAR_X]) * DEG) *
        (locals[sx] < 0 ? -1 : 1);
      locals[sx] += weight * ((locals[sx] < 0 ? -magnitude : magnitude) - locals[sx]);
      locals[sy] += weight * ((sign < 0 ? -1 : 1) * Math.hypot(yx, yy) - locals[sy]);
    }
  }
}

function poseOverflow(guard) {
  if (guard === 'control')
    throw Object.assign(new RangeError('Control exceeds the float32 pose range'), { code: 'CONTROL_OVERFLOW' });
  throw Object.assign(new RangeError('Expression exceeds the float32 pose range'), { code: 'EXPRESSION_OVERFLOW' });
}

// Many cutout rigs keep the same region in each slot. Resolve the setup
// colors and attachment choices once. Edited poses and all meshes continue
// through the ordinary slot evaluator.
function setupRegions(context) {
  if (context.initialDraws.some(record => record && record.type !== 'region')) return;
  const regions = [];
  for (let i = 0; i < context.slots.length; i++) {
    const slot = context.slots[i],
      record = context.initialDraws[i];
    if (!record) continue;
    const color = slot.color.map((value, k) => value * record.color[k]);
    if (color[3] > 0) regions.push({ slot, record, color });
  }
  return regions;
}

function poseRegions(regions, bones) {
  const draws = new Array(regions.length);
  for (let i = 0; i < regions.length; i++) {
    const { slot, record, color } = regions[i];
    const { a, b, c, d, worldX: x, worldY: y } = bones[slot.bone];
    const local = record.local;
    const positions = new Float32Array(8);
    for (let k = 0; k < 8; k += 2) {
      const lx = local[k],
        ly = local[k + 1];
      positions[k] = a * lx + b * ly + x;
      positions[k + 1] = c * lx + d * ly + y;
    }
    draws[i] = {
      slot: slot.name,
      attachment: slot.attachment,
      type: 'region',
      vertexCount: 4,
      page: record.page,
      positions,
      uvs: new Float32Array(record.uvs),
      triangles: new Uint16Array(record.triangles),
      color: color.slice(),
      blend: slot.blend
    };
  }
  return { bones, draws };
}

function mixedBase(context, animation, time, mix, constraints) {
  const where = 'rig.pose';
  // Local bone values, optionally blended toward a second animation.
  const locals = animatedLocals(context, animation, time);
  if (mix !== undefined) {
    if (!isPlainObject(mix)) throw new TypeError(`${where}: "mix" must be an object`);
    const frozen = context.snapshots && mix.snapshot !== undefined;
    const mixAnimation = frozen ? null : findAnimation(context, mix.animation, `${where} mix`);
    const mixTime = finiteOption(mix, 'time', 0, `${where} mix`);
    const alpha = finiteOption(mix, 'alpha', 0, `${where} mix`);
    if (alpha < 0 || alpha > 1) throw new RangeError(`${where}: mix "alpha" must be within 0..1`);
    const other = frozen ? context.snapshots.get(mix.snapshot) : animatedLocals(context, mixAnimation, mixTime);
    if (!other) throw new TypeError('Unknown animation snapshot for this rig');
    if (frozen && alpha === 1) {
      locals.set(other);
      return locals;
    }
    // A numerical joint limit distinguishes e.g. -170 and +190. Respect
    // that interval through a fade, including the pose captured on interruption.
    let limited;
    if (Array.isArray(constraints) && constraints.length <= 32) {
      for (const rule of constraints)
        if (rule?.type === 'limit' && rule.weight !== 0) {
          limited ??= new Set();
          limited.add(context.boneIndex.get(rule.bone) * CHANNELS + ROTATION);
        }
    }
    for (let i = 0; i < locals.length; i++) {
      let delta = other[i] - locals[i];
      if (i % CHANNELS === ROTATION && !limited?.has(i)) delta -= 360 * Math.round(delta / 360);
      locals[i] += delta * alpha;
    }
  }

  return locals;
}

function resolveAttachment(skin, baseSkin, slot, key) {
  return skin?.get(slot)?.get(key) ?? baseSkin?.get(slot)?.get(key) ?? null;
}

function evaluatePose(context, options, drivers, render = false, regionBindings) {
  const where = 'rig.pose';
  if (!isPlainObject(options)) throw new TypeError(`${where}: options must be an object`);
  const { bones, slots, skins } = context;
  const animation = options.animation === undefined ? null : findAnimation(context, options.animation, where);
  const time = finiteOption(options, 'time', 0, where);
  const skeletonX = finiteOption(options, 'x', 0, where);
  const skeletonY = finiteOption(options, 'y', 0, where);
  const skeletonScaleX = finiteOption(options, 'scaleX', 1, where);
  const skeletonScaleY = finiteOption(options, 'scaleY', 1, where);
  const skinName = options.skin ?? context.initialSkin;
  if (typeof skinName !== 'string') throw new TypeError(`${where}: "skin" must be a string`);
  const skin = skins.get(skinName) ?? null;
  if (skin === null && skinName !== 'default') throw new Error(`${where}: skin "${skinName}" is not defined`);
  const defaultSkin = skins.get('default') ?? null;

  const locals = mixedBase(context, animation, time, options.mix, options.constraints);
  if (options.layers !== undefined) applyLayers(context, locals, options.layers, time);
  // Apply after clip blending so a facial gesture follows the moving head.
  const expression = context.expressions?.get(options.expression);
  if (context.expressions && options.expression != null && !expression)
    throw new Error('Unknown expression: ' + options.expression);
  if (expression)
    for (const { base, x, y, rotate, scaleX, scaleY } of expression.offsets) {
      locals[base + X] += x;
      locals[base + Y] += y;
      locals[base + ROTATION] += rotate;
      locals[base + SCALE_X] *= scaleX;
      locals[base + SCALE_Y] *= scaleY;
    }

  if (options.constraints !== undefined)
    applyConstraints(context, locals, options.constraints, [skeletonScaleX, skeletonScaleY, skeletonX, skeletonY]);
  if (drivers)
    return drivers.map(name =>
      controlFrame(context, locals, controlBone(context, name), [skeletonScaleX, skeletonScaleY, skeletonX, skeletonY])
    );
  const guard = expression || ((options.layers || options.constraints) && 'control');

  // World transforms.
  // Static regions can read the parent pose objects directly. Keep the flat
  // world matrix array for mesh, control, wardrobe and GPU evaluations.
  const candidates =
    !render &&
    !guard &&
    skinName === context.initialSkin &&
    !animation?.attachmentTimelines.length &&
    !animation?.colorTimelines.length &&
    !animation?.drawOrder &&
    context.regions;
  const regions = candidates && options.attachments === undefined ? candidates : undefined;
  const world = regions ? null : new Float64Array(bones.length * 6);
  const poseBones = new Array(bones.length);
  for (let i = 0; i < bones.length; i++) {
    const base = i * CHANNELS;
    const rotation = locals[base + ROTATION];
    const scaleX = locals[base + SCALE_X];
    const scaleY = locals[base + SCALE_Y];
    const angleX = (rotation + locals[base + SHEAR_X]) * DEG;
    const angleY = (rotation + 90 + locals[base + SHEAR_Y]) * DEG;
    const la = Math.cos(angleX) * scaleX;
    const lb = Math.cos(angleY) * scaleY;
    const lc = Math.sin(angleX) * scaleX;
    const ld = Math.sin(angleY) * scaleY;
    const lx = locals[base + X];
    const ly = locals[base + Y];
    let a;
    let b;
    let c;
    let d;
    let wx;
    let wy;
    const parent = bones[i].parent;
    if (parent === -1) {
      a = la * skeletonScaleX;
      b = lb * skeletonScaleX;
      c = lc * skeletonScaleY;
      d = ld * skeletonScaleY;
      wx = lx * skeletonScaleX + skeletonX;
      wy = ly * skeletonScaleY + skeletonY;
    } else {
      const p = poseBones[parent];
      const pa = p.a;
      const pb = p.b;
      const pc = p.c;
      const pd = p.d;
      a = pa * la + pb * lc;
      b = pa * lb + pb * ld;
      c = pc * la + pd * lc;
      d = pc * lb + pd * ld;
      wx = pa * lx + pb * ly + p.worldX;
      wy = pc * lx + pd * ly + p.worldY;
    }
    if (
      guard &&
      (!Number.isFinite(a + b + c + d + wx + wy) ||
        (guard === 'control' &&
          !Number.isFinite(
            Math.fround(Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d), Math.abs(wx), Math.abs(wy)))
          )))
    )
      poseOverflow(guard);
    if (world) {
      const w = i * 6;
      world[w] = a;
      world[w + 1] = b;
      world[w + 2] = c;
      world[w + 3] = d;
      world[w + 4] = wx;
      world[w + 5] = wy;
    }
    poseBones[i] = {
      name: bones[i].name,
      x: lx,
      y: ly,
      rotation,
      scaleX,
      scaleY,
      shearX: locals[base + SHEAR_X],
      shearY: locals[base + SHEAR_Y],
      a,
      b,
      c,
      d,
      worldX: wx,
      worldY: wy
    };
  }

  // Legacy poses let the timeline replace the setup choice. In Egret Bones,
  // an explicit wardrobe choice pins only that slot until the actor clears it.
  if (regions) return poseRegions(regions, poseBones);
  const attachments = context.attachments.slice();
  // A candidate that reached this branch already had an attachment override.
  if (candidates || options.attachments !== undefined) {
    if (!isPlainObject(options.attachments)) throw new TypeError(`${where}: "attachments" must be an object`);
    for (const [slotName, key] of Object.entries(options.attachments)) {
      const slot = context.slotIndex.get(slotName);
      if (slot === undefined) throw new Error(`${where}: attachments: slot "${slotName}" is not defined`);
      if (key !== null && typeof key !== 'string') {
        throw new TypeError(`${where}: attachments: slot "${slotName}" needs an attachment name or null`);
      }
      if (key !== null && resolveAttachment(skin, defaultSkin, slot, key) === null) {
        throw new Error(
          `${where}: attachments: attachment "${key}" is not defined for slot "${slotName}" in skin "${skinName}"`
        );
      }
      attachments[slot] = key;
    }
  }
  // Copy only animated slot colors. RGB and alpha keys may target the same slot.
  let colors;
  let order = null;
  if (animation) {
    for (const timeline of animation.attachmentTimelines) {
      if (time < timeline.times[0]) continue;
      if (context.info.format && options.attachments && Object.hasOwn(options.attachments, slots[timeline.slot].name))
        continue;
      attachments[timeline.slot] = timeline.names[keyIndex(timeline.times, time)];
    }
    let values;
    for (const timeline of animation.colorTimelines) {
      if (time < timeline.curve.times[0]) continue;
      colors ??= new Array(slots.length);
      const color = (colors[timeline.slot] ??= [...slots[timeline.slot].color]);
      values ??= new Float64Array(4);
      sampleCurve(timeline.curve, time, values);
      for (let k = 0; k < timeline.count; k++) color[timeline.first + k] = values[k];
    }
    if (animation.drawOrder && animation.drawOrder.times.length > 0 && time >= animation.drawOrder.times[0]) {
      order = animation.drawOrder.orders[keyIndex(animation.drawOrder.times, time)];
    }
  }

  // Releasing an expression reveals the current wardrobe or animation again.
  if (expression) for (const [slot, key] of expression.switches) attachments[slot] = key;
  const palette = render && bones.length <= 60 && world.every(value => Math.abs(value) <= 1e7);
  const draws = [];
  for (let position = 0; position < slots.length; position++) {
    const slotIndex = order === null ? position : order[position];
    const slot = slots[slotIndex];
    const key = attachments[slotIndex];
    if (key === null) continue;
    const record =
      skinName === context.initialSkin && key === slot.attachment
        ? context.initialDraws[slotIndex]
        : resolveAttachment(skin, defaultSkin, slotIndex, key);
    if (record === null) continue;
    const slotColor = colors?.[slotIndex] ?? slot.color;
    const drawColor = [
      clamp01(slotColor[0]) * record.color[0],
      clamp01(slotColor[1]) * record.color[1],
      clamp01(slotColor[2]) * record.color[2],
      clamp01(slotColor[3]) * record.color[3]
    ];
    if (drawColor[3] <= 0) continue;
    const timeline = animation ? animation.deformTimelines.get(record.id) : undefined;
    let binding;
    if (palette && (!timeline || time < timeline.times[0])) {
      binding = record.binding;
      if (regionBindings && record.type === 'region') {
        // A compiled attachment belongs to one skin and slot. All actors using this rig
        // can reuse its static buffer while retaining separate world matrices.
        binding = regionBindings.get(record);
        if (binding === undefined) {
          binding = record.local.every(value => Math.abs(value) <= 1e7) ? meshBinding(record, slot.bone) : null;
          regionBindings.set(record, binding);
        }
      }
    }
    if (binding) {
      let points, tex, indices;
      draws.push({
        slot: slot.name,
        attachment: key,
        type: record.type,
        vertexCount: record.vertexCount,
        page: record.page,
        binding,
        color: drawColor,
        blend: slot.blend,
        // Hit tests and the selected mesh overlay can still request exact CPU data.
        get positions() {
          if (!points) {
            points = new Float32Array(record.vertexCount * 2);
            if (record.type === 'region') transformPoints(record.local, world, slot.bone * 6, points, guard);
            else skinWeighted(record, world, null, points, guard);
          }
          return points;
        },
        get uvs() {
          return (tex ??= new Float32Array(record.uvs));
        },
        get triangles() {
          return (indices ??= new Uint16Array(record.triangles));
        }
      });
      continue;
    }
    const positions = new Float32Array(record.vertexCount * 2);
    if (record.type === 'region') {
      const w = slot.bone * 6;
      transformPoints(record.local, world, w, positions, guard);
    } else {
      const deformTimeline = timeline;
      let deform = null;
      if (deformTimeline && time >= deformTimeline.times[0]) {
        deform = new Float64Array(record.deformLength);
        sampleDeform(deformTimeline, time, deform);
      }
      if (record.weighted) skinWeighted(record, world, deform, positions, guard);
      else {
        const local = deform ? record.local.map((value, k) => value + deform[k]) : record.local;
        transformPoints(local, world, slot.bone * 6, positions, guard);
      }
    }
    draws.push({
      slot: slot.name,
      attachment: key,
      type: record.type,
      vertexCount: record.vertexCount,
      page: record.page,
      positions,
      uvs: new Float32Array(record.uvs),
      triangles: new Uint16Array(record.triangles),
      color: drawColor,
      blend: slot.blend
    });
  }
  return { bones: poseBones, draws };
}

// A clip or mix can enlarge an otherwise safe overlay. Check the actual
// float32 writes in place, without a second pass through the mesh.
function transformPoints(local, world, w, out, guard) {
  const a = world[w];
  const b = world[w + 1];
  const c = world[w + 2];
  const d = world[w + 3];
  const x = world[w + 4];
  const y = world[w + 5];
  for (let i = 0; i < local.length; i += 2) {
    const lx = local[i];
    const ly = local[i + 1];
    out[i] = a * lx + b * ly + x;
    out[i + 1] = c * lx + d * ly + y;
    if (guard && !Number.isFinite(out[i] + out[i + 1])) poseOverflow(guard);
  }
}

function skinWeighted(record, world, deform, out, guard) {
  const { starts, influenceBones, influenceValues, vertexCount } = record;
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    let sx = 0;
    let sy = 0;
    for (let k = starts[vertex]; k < starts[vertex + 1]; k++) {
      const w = influenceBones[k] * 6;
      let lx = influenceValues[k * 3];
      let ly = influenceValues[k * 3 + 1];
      const weight = influenceValues[k * 3 + 2];
      if (deform) {
        lx += deform[k * 2];
        ly += deform[k * 2 + 1];
      }
      sx += (world[w] * lx + world[w + 1] * ly + world[w + 4]) * weight;
      sy += (world[w + 2] * lx + world[w + 3] * ly + world[w + 5]) * weight;
    }
    out[vertex * 2] = sx;
    out[vertex * 2 + 1] = sy;
    if (guard && !Number.isFinite(out[vertex * 2] + out[vertex * 2 + 1])) poseOverflow(guard);
  }
}

/**
 * Events with `from < time <= to`. Without `loop`, `time` is the key time and an empty list answers `to <= from`.
 * With `loop`, the animation repeats every `duration` seconds: `from` and `to` are times on that repeating clock
 * (events recur at key time + k * duration, k >= 0), and a window with `to < from` wraps through the end of the
 * animation back to its start, as a caller reducing time modulo the duration produces. A negative `from` includes
 * keys at time 0. Each result carries the key's own time.
 */
function firedEvents(context, query) {
  const where = 'rig.events';
  if (!isPlainObject(query)) throw new TypeError(`${where}: the query must be an object`);
  const animation = findAnimation(context, query.animation, where);
  const from = finiteOption(query, 'from', 0, where);
  let to = finiteOption(query, 'to', 0, where);
  const loop = query.loop ?? false;
  if (typeof loop !== 'boolean') throw new TypeError(`${where}: "loop" must be a boolean`);
  const list = animation.events;
  const duration = animation.duration;
  if (loop && to < from && duration > 0) to += duration * Math.ceil((from - to) / duration);
  if (list.length === 0 || !(to > from)) return [];
  const copy = event => ({
    time: event.time,
    name: event.name,
    int: event.int,
    float: event.float,
    string: event.string
  });
  if (!loop || !(duration > 0)) return list.filter(event => event.time > from && event.time <= to).map(copy);

  // Looping: the animation's events recur at event.time + k * duration for k >= 0.
  const cycles = Math.floor(to / duration) - Math.max(0, Math.floor(from / duration)) + 2;
  if (cycles * list.length > MAX_EVENT_OCCURRENCES) {
    throw new RangeError(`${where}: the window spans more than ${MAX_EVENT_OCCURRENCES} event occurrences`);
  }
  const fired = [];
  const firstCycle = Math.max(0, Math.floor(from / duration) - 1);
  const lastCycle = Math.max(0, Math.floor(to / duration) + 1);
  // Above the safe integer range, adding one can leave a cycle index unchanged.
  if (!Number.isSafeInteger(firstCycle) || !Number.isSafeInteger(lastCycle)) {
    throw new RangeError('rig.events: cycle outside the safe integer range');
  }
  for (let cycle = firstCycle; cycle <= lastCycle; cycle++) {
    list.forEach((event, order) => {
      const at = event.time + cycle * duration;
      if (at > from && at <= to) fired.push({ at, cycle, order, event });
    });
  }
  fired.sort((left, right) => left.at - right.at || left.cycle - right.cycle || left.order - right.order);
  return fired.map(entry => copy(entry.event));
}

// ---------------------------------------------------------------------------------------------------------------
// Small validation helpers.

function fail(where, message) {
  throw new Error(`createRig: ${where}: ${message}`);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isEmpty(value) {
  if (value === undefined || value === null) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (isPlainObject(value)) return Object.keys(value).length === 0;
  return false;
}

/**
 * Refuses keys outside `allowed`. `named` maps known unsupported keys to a description used in the message; the
 * description ends with the verb ("... are", "... is").
 */
function checkKeys(object, allowed, where, named = {}) {
  for (const key of Object.keys(object)) {
    if (allowed.includes(key)) continue;
    if (Object.hasOwn(named, key)) fail(where, `${named[key]} outside the MotionForge subset ("${key}")`);
    fail(where, `unknown field "${key}" is outside the MotionForge subset`);
  }
}

/** Refuses non-empty constraint lists (4.1 `ik`/`transform`/`path`/`physics`, 4.3 `constraints`). */
function refuseConstraints(object, where) {
  for (const key of Object.keys(CONSTRAINT_KEYS)) {
    if (!Object.hasOwn(object, key) || isEmpty(object[key])) continue;
    const list = object[key];
    const first = Array.isArray(list) ? list[0] : undefined;
    const kind = key === 'constraints' && isPlainObject(first) ? first.type : key;
    const known = kind !== 'constraints' && Object.hasOwn(CONSTRAINT_KEYS, kind);
    const label = known ? CONSTRAINT_KEYS[kind] : `${String(kind)} constraint`;
    const named = isPlainObject(first) && typeof first.name === 'string' ? ` "${first.name}"` : '';
    fail(where, `${label}${named} is outside the MotionForge subset (constraints are not supported)`);
  }
}

function number(object, key, fallback, where) {
  const value = object[key];
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(where, `"${key}" must be a finite number`);
  return value;
}

/** A key's time as the Spine runtimes store it: a 32-bit float, so a key compares with a sampled time as there. */
function keyTime(key, where) {
  const time = number(key, 'time', 0, where);
  if (time < 0) fail(where, `time ${time} is negative`);
  return Math.fround(time);
}

function optionalString(object, key, where) {
  const value = object[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') fail(where, `"${key}" must be a string`);
  return value;
}

function requiredName(object, where) {
  if (typeof object.name !== 'string' || object.name === '') fail(where, 'a non-empty "name" is required');
  return object.name;
}

function numberArray(value, where) {
  if (!Array.isArray(value)) fail(where, 'must be an array of numbers');
  for (let i = 0; i < value.length; i++) {
    if (typeof value[i] !== 'number' || !Number.isFinite(value[i])) fail(where, `value ${i} is not a finite number`);
  }
  return value;
}

/** Parses `RRGGBBAA` (or `RRGGBB` when `rgbOnly`) into 0–1 components. */
function color(text, rgbOnly, where) {
  const digits = rgbOnly ? 6 : 8;
  if (typeof text !== 'string' || !new RegExp(`^[0-9a-fA-F]{${digits}}$`).test(text)) {
    fail(where, `${JSON.stringify(text)} must be ${rgbOnly ? 'RRGGBB' : 'RRGGBBAA'} hexadecimal`);
  }
  const components = [];
  for (let i = 0; i < digits; i += 2) components.push(Number.parseInt(text.slice(i, i + 2), 16) / 255);
  if (rgbOnly) components.push(1);
  return components;
}

function clamp01(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}
