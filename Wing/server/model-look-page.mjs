// SPDX-License-Identifier: Apache-2.0
/**
 * The page of Wing's preview bench (`model-look.mjs`): it loads the module an agent is working on, finds the models it
 * makes, measures them and draws them from the sides asked for in one picture. The browser loads this file as it is,
 * from an address only the bench answers; Node never imports it.
 *
 * The module runs in the same page and is code an agent wrote, so nothing this page says is trusted: Wing checks the
 * shape and the size of everything it reads from here.
 */
import { MEASURE_TRIANGLES, THIN_SHARE, boxOf, looseIn, middleOf, piecesOf, sizeOf, thinPlaces } from './measure.mjs';

/** The most models one picture shows, and the most parts of one model that are named. */
const MODELS = 6;
const PARTS = 200;
/** The field of view, in degrees: long enough a lens that the near side of a model is not swollen. */
const FOV = 26;
/** The turn and rise of each view, in degrees: a turn of 90 looks at the model's right, +x; it faces +z. */
const VIEWS = {
  front: [0, 8],
  back: [180, 8],
  left: [-90, 8],
  right: [90, 8],
  top: [0, 90],
  'three-quarter': [45, 24],
  'back-left': [225, 24]
};
const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", "Noto Sans", sans-serif';

/** What the bench itself has to say of a request, as opposed to an error of the module's own. */
class Refusal extends Error {}

const state = { E: null, models: [], clips: [], renderer: null };
const plural = (count, one, many = one + 's') => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
/** A length as an agent reads it: three figures that matter, whatever the model's scale. */
const length = value => String(Number(value.toPrecision(3)));
/** A point as an agent reads it, and may give it back as the point to look at. */
const place = point => `(${point.map(length).join(', ')})`;
const list = names =>
  names.length > 6 ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more` : names.join(', ');

/** The model a value is or holds: how to make its object, and the rig that moves it. Null for any other value. */
function modelOf(value) {
  const { E } = state;
  if (!value || typeof value !== 'object') return null;
  const surface = state.module.surface;
  const meshOf = geometry =>
    new E.Mesh3D(
      geometry,
      surface && E.createSurfaceMaterial3D
        ? E.createSurfaceMaterial3D(surface)
        : E.createStandardMaterial3D({ vertexColors: Boolean(geometry.getAttribute('color')), roughness: 0.75 })
    );
  if (value instanceof E.Object3D) return { object: () => value };
  if (value instanceof E.Geometry3D) return { object: () => meshOf(value) };
  if (E.SdfShape3D && value instanceof E.SdfShape3D)
    return { object: () => meshOf(E.createSdfGeometry3D(value, state.module.meshOptions ?? {})) };
  // A kind of the modelling kit makes an object of its own at each call.
  if (typeof value.object === 'function') return { object: () => value.object(), kind: value.kind };
  // A rig, a loaded glTF or a thing of a game holds its object under one of these names.
  for (const key of ['object', 'root', 'scene', 'node', 'model', 'mesh', 'geometry', 'shape']) {
    const held = value[key];
    const inner =
      held instanceof E.Object3D || held instanceof E.Geometry3D || (E.SdfShape3D && held instanceof E.SdfShape3D)
        ? modelOf(held)
        : null;
    if (inner) return { ...inner, rig: value };
  }
  return null;
}

/** The models in a value: the value itself, or those a list or a plain object of them holds, by their names. */
function modelsIn(name, value) {
  const own = modelOf(value);
  if (own) return [{ ...own, name: own.kind || name, names: [name, own.kind] }];
  const plain = Array.isArray(value) || (value && Object.getPrototypeOf(value) === Object.prototype);
  if (!plain) return [];
  return Object.entries(value).flatMap(([key, item]) => {
    const model = modelOf(item);
    return model ? [{ ...model, name: model.kind || key, names: [`${name}.${key}`, key, model.kind] }] : [];
  });
}

/** Calls a function the module exports for the model it makes; one that takes something and is given nothing gets the engine. */
async function called(name, make, args) {
  const started = performance.now();
  const made = await make(...(args ?? (make.length ? [state.E] : [])));
  const ms = performance.now() - started;
  return modelsIn(name, made).map(model => ({ ...model, ms }));
}

/** Whether a value is a class: called as a function it only throws. */
const isClass = value => typeof value === 'function' && /^class\b/.test(Function.prototype.toString.call(value));

/** The models of the module that the request asks for. */
async function chosen(module, { name, args }) {
  const exported = Object.entries(module).sort(([a], [b]) => (b === 'default') - (a === 'default'));
  const names = exported.map(([key, value]) =>
    isClass(value) ? `class ${key}` : typeof value === 'function' ? `${key}()` : key
  );
  const seen = new Set();
  const ready = exported.flatMap(([key, value]) => {
    if (typeof value === 'function' || seen.has(value)) return [];
    seen.add(value);
    return modelsIn(key, value);
  });
  if (name !== undefined) {
    const model = ready.find(({ names }) => names.includes(name));
    if (model) return { models: [model] };
    const make = module[name];
    if (typeof make !== 'function') {
      const known = [...new Set([...ready.map(model => model.name), ...names])];
      throw new Refusal(
        `The module has no model named "${name}".${known.length ? ` It exports: ${list(known)}.` : ' It exports nothing.'}`
      );
    }
    if (isClass(make))
      throw new Refusal(
        `${name} is a class, and a look makes nothing of one: export a function that returns its model, or an object made with new ${name}().`
      );
    const models = await called(name, make, args);
    if (!models.length)
      throw new Refusal(
        `${name}() returned no model. Return a kit kind, an Object3D, a Geometry3D or an object that holds one as \`object\` or \`root\`.`
      );
    return { models };
  }
  // The default function makes the module's model. The others are asked only when nothing else is one, those that need
  // nothing: they may be the models, or only helpers that would do the work a second time.
  const models = [...ready];
  if (typeof module.default === 'function' && !isClass(module.default))
    models.push(...(await called('default', module.default, args)));
  const notes = [];
  const waiting = [];
  let failed = null;
  if (!models.length)
    for (const [key, value] of exported) {
      if (typeof value !== 'function' || isClass(value) || seen.has(value) || key === 'default') continue;
      seen.add(value);
      if (value.length) waiting.push(key);
      else
        try {
          models.push(...(await called(key, value)));
        } catch (error) {
          // The error of a helper is not the model's, unless there is no other model.
          failed ??= error;
          notes.push(`${key}() failed: ${error?.message ?? error}`);
        }
    }
  if (!models.length) {
    if (failed) throw failed;
    throw new Refusal(
      `The module makes no model of its own. Export what defineModel returns, an Object3D, a Geometry3D or a function that returns one.${
        names.length ? ` It exports: ${list(names)}.` : ''
      }${waiting.length ? ' To see what a function makes, give its name, and its arguments as args.' : ''}`
    );
  }
  if (models.length > MODELS)
    notes.push(
      `The module makes ${models.length} models; these are the first ${MODELS}. The others, by name: ${list(models.slice(MODELS).map(model => model.name))}.`
    );
  const uncalled = exported.filter(
    ([key, value]) => typeof value === 'function' && !isClass(value) && key !== 'default' && !seen.has(value)
  );
  if (uncalled.length)
    notes.push(
      `Exported and not called: ${list(uncalled.map(([key]) => `${key}()`))}. Ask for one by its name to see what it makes.`
    );
  return { models: models.slice(0, MODELS), notes };
}

/** Every clip a rig or the module holds, by name. */
function clipsOf(rig) {
  const { E } = state;
  const clips = [];
  const look = value => {
    if (value instanceof E.AnimationClip3D) {
      if (!clips.includes(value)) clips.push(value);
    } else if (Array.isArray(value)) value.forEach(look);
    else if (value instanceof Map) [...value.values()].forEach(look);
    else if (value && Object.getPrototypeOf(value) === Object.prototype)
      Object.values(value).forEach(item => item instanceof E.AnimationClip3D && look(item));
  };
  if (rig) for (const value of Object.values(rig)) look(value);
  for (const value of Object.values(state.module)) look(value);
  return clips;
}

/** Where every node under an object stands now, as one text, to tell whether an update moved any. */
function poseOf(object) {
  const numbers = [];
  object.traverse(node => {
    numbers.push(...node.position, ...node.quaternion, ...node.scale, ...(node.morphWeights ?? []));
  });
  return numbers.join(' ');
}

/** Brings a model to `time` seconds into its clip: the one named, else what the rig plays, else its first. */
function pose(model, { time, clip }) {
  const { E } = state;
  const { rig, object } = model;
  model.clips = clipsOf(rig);
  if (time === undefined && clip === undefined) return;
  const seconds = time ?? 0;
  const own = rig?.mixer instanceof E.AnimationMixer3D ? null : new E.AnimationMixer3D(object);
  const mixer = own ?? rig.mixer;
  const update = s => {
    if (typeof rig?.update === 'function') rig.update(s);
    else if (!own) mixer.update(s);
    // The rig's update knows nothing of a mixer that is the bench's own.
    own?.update(s);
  };
  // In steps as a game takes them: an update may refuse to leap.
  const advance = (to = seconds) => {
    update(0);
    for (let left = to; left > 1e-6; left -= 1 / 30) update(Math.min(left, 1 / 30));
  };
  // On the mixer itself: the play() of a rig may take a name, or do more than play.
  const play = wanted => {
    mixer.stopAll();
    mixer.clipAction(wanted).reset().play();
    // A clip that repeats is at its beginning again when its time is up: its end is a moment before.
    advance(seconds > 0 && Math.abs(seconds - wanted.duration) < 1e-6 ? Math.max(seconds - 1e-3, 0) : seconds);
    const names = new Set();
    mixer.root.traverse(node => names.add(node.name));
    const missing = [...new Set(wanted.tracks.map(track => track.targetName))].filter(name => !names.has(name));
    if (missing.length)
      model.notes.push(
        `The clip "${wanted.name}" moves ${list(missing)}, and no node of the model has ${missing.length === 1 ? 'that name' : 'those names'}: nothing moves there.`
      );
  };
  const known = model.clips.map(item => item.name || 'a clip without a name');
  if (clip !== undefined) {
    const wanted = model.clips.find(item => item.name === clip);
    if (!wanted)
      throw new Refusal(
        `The model has no clip named "${clip}".${known.length ? ` It has: ${list(known)}.` : ' It has no clips.'}`
      );
    play(wanted);
    model.notes.push(`Posed ${length(seconds)} s into the clip "${clip}", which lasts ${length(wanted.duration)} s.`);
    return;
  }
  const before = poseOf(object);
  advance();
  if (poseOf(object) !== before) {
    model.notes.push(`Posed at ${length(seconds)} s of what it plays.`);
    return;
  }
  const first = model.clips[0];
  if (!first) {
    model.notes.push(
      `Nothing moves at ${length(seconds)} s: export its clips, or return { root, mixer, update } from the function that makes it.`
    );
    return;
  }
  play(first);
  model.notes.push(
    `Posed ${length(seconds)} s into the clip "${first.name}", which lasts ${length(first.duration)} s.${
      known.length > 1 ? ` Its clips: ${list(known)}.` : ''
    }`
  );
}

const at = (m, x, y, z) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14]
];
const mirrors = m =>
  m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
const multiply = (a, b) => {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
};

/** The numbers of an attribute as the shader reads them. */
function valuesOf(attribute) {
  if (!attribute.normalized) return attribute.data;
  const most = { Uint8Array: 255, Uint16Array: 65535, Int8Array: 127, Int16Array: 32767 }[
    attribute.data.constructor.name
  ];
  return most ? Float32Array.from(attribute.data, value => value / most) : attribute.data;
}

/** Where each vertex of a mesh stands as it is drawn now: morphed, moved by its bones, and placed. */
function placedVertices(mesh) {
  const position = mesh.geometry.getAttribute('position');
  const p = Float32Array.from(valuesOf(position));
  mesh.geometry.morphTargets.forEach((target, i) => {
    const weight = mesh.morphWeights[i] ?? 0;
    if (weight && target.position) for (let k = 0; k < p.length; k++) p[k] += (target.position[k] ?? 0) * weight;
  });
  const joints = mesh.geometry.getAttribute('joints');
  const weights = mesh.geometry.getAttribute('weights');
  if (mesh.skeleton && joints && weights) {
    const { bones, inverseBindMatrices } = mesh.skeleton;
    const matrices = bones.map((bone, i) => {
      bone.updateWorldMatrix();
      return multiply(multiply(bone.matrixWorld, inverseBindMatrices.subarray(i * 16, i * 16 + 16)), mesh.bindMatrix);
    });
    const w = valuesOf(weights);
    for (let v = 0; v < p.length / 3; v++) {
      const moved = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const weight = w[v * 4 + k];
        const matrix = weight && matrices[joints.data[v * 4 + k]];
        if (matrix)
          at(matrix, p[v * 3], p[v * 3 + 1], p[v * 3 + 2]).forEach((value, a) => (moved[a] += value * weight));
      }
      p.set(moved, v * 3);
    }
    return { points: p, places: [null], count: 1 };
  }
  if (!mesh.isInstanced) return { points: p, places: [mesh.matrixWorld], count: 1 };
  const count = Math.max(0, Math.min(Math.trunc(mesh.count) || 0, mesh.capacity));
  const most = Math.max(1, Math.floor((MEASURE_TRIANGLES * 3) / Math.max(1, mesh.geometry.drawCount)));
  const places = Array.from({ length: Math.min(count, most) }, (_, i) =>
    multiply(mesh.matrixWorld, mesh.instanceMatrices.subarray(i * 16, i * 16 + 16))
  );
  return { points: p, places, count };
}

/** The corners of a range of a mesh's triangles where they stand, nine numbers a triangle. */
function cornersOf({ points, places }, index, start, count) {
  const own = Math.max(0, Math.floor(count / 3)) * 3;
  const out = new Float32Array(own * 3 * places.length);
  places.forEach((matrix, copy) => {
    // A mirroring transform turns its triangles over, and the engine turns them back as it draws.
    const flip = matrix ? mirrors(matrix) : false;
    for (let i = 0; i < own; i++) {
      const corner = flip && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i;
      const v = index ? index[start + corner] : start + corner;
      const [x, y, z] = [points[v * 3], points[v * 3 + 1], points[v * 3 + 2]];
      out.set(matrix ? at(matrix, x, y, z) : [x, y, z], (copy * own + i) * 3);
    }
  });
  return out;
}

const materialsOf = mesh => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);

/** Reads a model as it is drawn: its triangles by part, and what it costs to draw. */
function read(model) {
  const { E } = state;
  const { object } = model;
  const kinds = globalThis.__wingModelKit?.kinds;
  const materials = new Set();
  const parts = [];
  let draws = 0;
  let triangles = 0;
  let other = 0;
  let inKit = 0;
  const visit = (node, hidden) => {
    if (!node.visible) return;
    const kit =
      !hidden && typeof node.name === 'string' && node.name.startsWith('model3d:') && kinds?.get?.(node.name.slice(8));
    if (kit && Array.isArray(kit.parts)) {
      // The kit keeps the names of the parts it drew together in a mesh or two.
      model.kit = kit;
      for (const part of kit.parts) {
        const count = part.positions.length / 3;
        const placed = { points: part.positions, places: [node.matrixWorld] };
        parts.push({ name: String(part.name), corners: cornersOf(placed, null, 0, count), kit: true });
      }
    }
    if (node instanceof E.Mesh3D) {
      const { geometry } = node;
      const own = materialsOf(node);
      // As the renderer draws it: the groups of a geometry count only where a list of materials is given for them.
      const groups =
        geometry.groups.length && Array.isArray(node.material)
          ? geometry.groups
          : [{ start: 0, count: geometry.drawCount, materialIndex: 0 }];
      for (const group of groups) materials.add(own[group.materialIndex] ?? own[0]);
      draws += groups.length;
      if (geometry.topology !== 'triangles' || !geometry.getAttribute('position')) other++;
      else {
        const placed = placedVertices(node);
        triangles += Math.floor(geometry.drawCount / 3) * placed.count;
        if (hidden || kit) inKit++;
        else
          for (const group of groups) {
            const material = own[group.materialIndex] ?? own[0];
            const title = node.name || (node === object ? model.name : node.parent?.name) || 'mesh';
            parts.push({
              name: groups.length > 1 ? `${title} / ${material.name || `material ${group.materialIndex + 1}`}` : title,
              corners: cornersOf(placed, geometry.index?.data, group.start, group.count),
              double: material.side === 'double',
              copies: placed.count
            });
          }
      }
    }
    for (const child of node.children) visit(child, hidden || Boolean(kit));
  };
  visit(object, false);
  model.parts = parts.filter(part => part.corners.length);
  model.box = model.parts.reduce((box, part) => boxOf(part.corners, box), null);
  Object.assign(model, { draws, triangles, materials: materials.size, surfaces: [...materials], other });
  if (other) model.notes.push(`${plural(other, 'mesh', 'meshes')} of lines or points: drawn, not measured.`);
  if (!model.box && !other) throw new Refusal(`${model.name} has nothing to draw: no triangles that show.`);
  for (const part of model.parts) part.box = boxOf(part.corners);
}

/** What the triangles say that no picture shows well: loose pieces, shells inside out, thin places, where it stands. */
function inspect(model) {
  const { parts, box, notes } = model;
  // A corner that is no number is drawn nowhere, and the triangle is gone without a word.
  for (const part of parts) {
    let bad = 0;
    for (let i = 0; i < part.corners.length; i += 9)
      if (!Number.isFinite(part.corners.subarray(i, i + 9).reduce((sum, v) => sum + v, 0))) bad++;
    if (bad)
      notes.push(
        `${plural(bad, 'triangle')} of \`${part.name}\` ${bad === 1 ? 'has a corner that is' : 'have corners that are'} not a number (NaN): ${bad === 1 ? 'it is' : 'they are'} not drawn.`
      );
  }
  if (!box) return;
  const size = Math.max(...sizeOf(box));
  const measured = parts.reduce((sum, part) => sum + part.corners.length / 9, 0);
  if (measured > MEASURE_TRIANGLES)
    notes.push(`Over ${plural(MEASURE_TRIANGLES, 'triangle')}: loose pieces and thin places were not looked for.`);
  else {
    for (const part of parts) if (!part.kit && !(part.copies > 1)) part.pieces = piecesOf(part.corners);
    const loose = looseIn(parts, size * 0.005);
    for (const part of parts) {
      if (!part.pieces) continue;
      const { pieces } = part;
      const inverted = pieces.filter(piece => piece.inverted);
      if (inverted.length && !part.double)
        notes.push(
          `\`${part.name}\`${pieces.length > 1 ? `: ${inverted.length} of its ${pieces.length} pieces` : ''} ${
            inverted.length > 1 ? 'are' : 'is'
          } inside out: turn the winding of ${inverted.length > 1 ? 'their' : 'its'} triangles round, or the near side is not drawn.`
        );
      if (pieces.length < 2) continue;
      const free = pieces.filter(piece => loose.has(piece));
      const told = piece => `${plural(piece.faces.length, 'triangle')} round ${place(middleOf(piece.box))}`;
      if (free.length)
        notes.push(
          `${free.length === 1 ? 'A piece' : `${free.length} pieces`} of \`${part.name}\` ${
            free.length === 1 ? 'hangs' : 'hang'
          } loose, joined to nothing: ${free.slice(0, 3).map(told).join('; ')}${free.length > 3 ? '; …' : ''}.`
        );
      // A shape meant to be one that comes out in a few pieces has a part too thin to join, or a sliver a cut left.
      const last = pieces.at(-1);
      if (
        pieces.length <= 12 &&
        last.faces.length <= 12 &&
        !loose.has(last) &&
        Math.max(...sizeOf(last.box)) < size * 0.05
      )
        notes.push(
          `\`${part.name}\` comes in ${pieces.length} separate pieces; the smallest is ${told(last)}: a sliver a cut left?`
        );
    }
    const limit = size * THIN_SHARE;
    const thin = thinPlaces(
      parts.map(part => part.corners),
      limit
    );
    if (thin.share >= 0.01) {
      const most = [...new Set(thin.parts.map(({ index }) => `\`${parts[index].name}\``))];
      notes.push(
        `${Math.round(thin.share * 100)} % of its surface is thinner than ${length(limit)}, a hundredth of its size; the thinnest is ${length(thin.thinnest)} at ${place(thin.at)}${
          parts.length > 1 ? `. Most of it: ${list(most.slice(0, 4))}` : ''
        }.`
      );
    }
  }
  // The check says this of a kit's own model, which has one place to stand.
  if (!model.kit) {
    const height = Math.max(1e-9, box.max[1] - box.min[1]);
    if (box.min[1] < -0.02 * height) notes.push(`It reaches ${length(-box.min[1])} below the floor, y = 0.`);
    else if (box.min[1] > 0.02 * height)
      notes.push(`Its lowest point is ${length(box.min[1])} above the floor, y = 0.`);
  }
  if (model.buildMs > 1000)
    notes.push(
      `It takes ${plural(model.buildMs, 'ms', 'ms')} to make each time the game starts. \`export\` bakes it to a .glb, and tells what the file does not hold.`
    );
}

/**
 * The textures of a model by their size: how many they are, and the memory they take on a graphics card with their mip
 * levels. Asked for when the pictures the model loads have come, as they have no size before.
 */
function texturesOf({ surfaces }) {
  const { E } = state;
  const found = new Set();
  // A material holds a texture under a name of its own, or in a list or a plain object, as the layers of a ground are.
  const collect = (value, deep) => {
    if (value instanceof E.Texture3D) found.add(value);
    else if (deep && value && (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype))
      for (const item of Object.values(value)) collect(item, deep - 1);
  };
  for (const material of surfaces) collect(Object.values(material), 3);
  const sizes = new Map();
  for (const { source, mipmaps } of found) {
    const [width, height] = [source.videoWidth || source.width || 0, source.videoHeight || source.height || 0];
    const known = sizes.get(`${width} ${height}`) ?? { width, height, count: 0, bytes: 0 };
    known.count++;
    // A compressed picture brings its levels. Those of any other are made on the card, and add a third to it.
    known.bytes += Array.isArray(source.levels)
      ? source.levels.reduce((sum, level) => sum + level.byteLength, 0)
      : width * height * 4 * (mipmaps ? 4 / 3 : 1);
    sizes.set(`${width} ${height}`, known);
  }
  return [...sizes.values()].sort((a, b) => b.bytes - a.bytes);
}

/** The parts as they are told: those of one name as one line, with how many they are. */
function partsTold({ parts, notes }) {
  const told = new Map();
  for (const part of parts) {
    const known = told.get(part.name);
    const triangles = part.corners.length / 9;
    const pieces = part.pieces?.length ?? 0;
    if (known) {
      known.triangles += triangles;
      known.count++;
      known.pieces += pieces;
    } else told.set(part.name, { name: part.name, triangles, size: sizeOf(part.box), count: 1, pieces });
  }
  if (told.size <= PARTS) return [...told.values()];
  notes.push(
    `It has ${told.size.toLocaleString('en-US')} parts with a name of their own: the ${PARTS} largest are listed.`
  );
  return [...told.values()].sort((a, b) => b.triangles - a.triangles).slice(0, PARTS);
}

/** What went wrong, for Wing to tell: the message, with where it was thrown and where each error behind it was. */
function failure(error) {
  if (error instanceof Refusal) return { refused: error.message };
  const stacks = [];
  for (let at = error; at && stacks.length < 4; at = at.cause) stacks.unshift(String(at.stack ?? ''));
  return { error: { message: String(error?.message ?? error), stacks } };
}

/** Loads the module, makes the models asked for and measures them. */
async function make(request) {
  try {
    const E = (state.E = await import(new URL('/engine/egret3d.mjs', location.href).href));
    const started = performance.now();
    const module = (state.module = await import(new URL(request.module, location.href).href));
    const loaded = performance.now() - started;
    const { models, notes = [] } = await chosen(module, request);
    for (const model of models) {
      const from = performance.now();
      model.notes = [];
      model.object = await model.object();
      if (!(model.object instanceof E.Object3D)) throw new Refusal(`${model.name}'s object() returned no Object3D.`);
      // "default" says nothing of a model: its object may have a name, and its file has one.
      if (model.name === 'default') model.name = model.object.name || request.title;
      // What stood ready when the module had loaded was made while it loaded.
      const own = performance.now() - from + (model.ms ?? 0);
      model.buildMs = Math.round(own < 0.5 ? loaded : own);
      model.object.traverse(node => {
        if (!E.Lod3D || !(node instanceof E.Lod3D) || !node.levels.length) return;
        node.levels.forEach((level, i) => (level.object.visible = i === 0));
        model.notes.push(`Drawn at its nearest of ${node.levels.length} levels of detail.`);
      });
      model.object.updateWorldMatrices(true);
      pose(model, request);
      model.object.updateWorldMatrices(true);
      read(model);
      inspect(model);
    }
    state.models = models;
    if (request.part !== undefined)
      for (const model of models) {
        const told = [...new Set(model.parts.map(part => part.name))];
        const asked = request.part.toLowerCase();
        const match =
          told.find(name => name === request.part) ??
          told.find(name => name.toLowerCase() === asked) ??
          told.find(name => name.toLowerCase().includes(asked));
        if (match === undefined)
          throw new Refusal(`${model.name} has no part named "${request.part}". Its parts: ${list(told)}.`);
        model.framed = match;
      }
    return {
      models: models.map(model => ({
        name: String(model.name),
        size: model.box ? sizeOf(model.box) : [0, 0, 0],
        triangles: model.triangles,
        draws: model.draws,
        materials: model.materials,
        buildMs: model.buildMs,
        parts: partsTold(model),
        clips: model.clips.map(clip => ({ name: String(clip.name), duration: clip.duration })),
        notes: [...(model.kit?.notes ?? []).map(String), ...model.notes]
      })),
      notes
    };
  } catch (error) {
    return failure(error);
  }
}

/** The models as Wing's model check reads a game's stand-ins, one at a time. */
function standIn(index, slotId) {
  const model = state.models[index];
  window.__wingModelSheetData = undefined;
  window.__wingModelSheetSkipped = undefined;
  window.__wingController = { getStandIns: () => [{ slotId, thing: model.object, count: 1 }] };
}

/**
 * The light of a photographer's studio as a cube: a grey room, a wide lamp towards the viewer and strips at the sides.
 * The room is stored a fifth as bright as it is, for a cube holds nothing over 1: a lacquer gives back a twenty-fifth of
 * what falls on it, and only a lamp several times brighter than the room shows in it, as in a real studio.
 */
const STUDIO_LIGHT = 5;
function studio(E) {
  const edge = 64;
  const toSrgb = v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  // Each lamp: the way to it, how wide it is, how bright. Soft edges keep a reflection from ending in a line.
  const lamps = [
    [[-0.6, 0.7, 0.65], 0.38, 1],
    [[0.95, 0.3, 0.4], 0.26, 0.5],
    [[-0.95, 0.25, -0.3], 0.26, 0.5],
    [[0.35, 0.6, -0.85], 0.3, 0.6]
  ].map(([way, width, light]) => {
    const l = Math.hypot(...way);
    return { way: way.map(v => v / l), width, light };
  });
  const faces = [
    (s, t) => [1, -t, -s],
    (s, t) => [-1, -t, s],
    (s, t) => [s, 1, t],
    (s, t) => [s, -1, -t],
    (s, t) => [s, -t, 1],
    (s, t) => [-s, -t, -1]
  ].map(way => {
    const data = new Uint8Array(edge * edge * 4);
    for (let y = 0; y < edge; y++)
      for (let x = 0; x < edge; x++) {
        const d = way(((x + 0.5) / edge) * 2 - 1, ((y + 0.5) / edge) * 2 - 1);
        const l = Math.hypot(...d);
        const up = d[1] / l;
        // Darkest at the horizon: metal needs a dark to stand against its lights.
        let light = up > 0 ? 0.03 + 0.055 * up : 0.03 - 0.035 * up;
        for (const lamp of lamps) {
          const away = Math.acos(
            Math.max(
              -1,
              Math.min(
                1,
                d.reduce((sum, v, k) => sum + (v / l) * lamp.way[k], 0)
              )
            )
          );
          const soft = Math.max(0, Math.min(1, (lamp.width - away) / 0.12));
          light += (lamp.light - light) * soft * soft * (3 - 2 * soft);
        }
        const value = Math.round(toSrgb(Math.min(1, light)) * 255);
        data.set([value, value, value, 255], (y * edge + x) * 4);
      }
    return { width: edge, height: edge, data };
  });
  return new E.CubeTexture3D(faces, { colorSpace: 'srgb', mipmaps: true, name: 'studio' });
}

/** A colour for each part, told apart in a small picture: hues a golden angle from one another, light and dark in turn. */
function partColour(index) {
  const hue = (index * 137.508 + 12) % 360;
  const [saturation, lightness] = [
    [72, 55],
    [60, 38],
    [70, 70]
  ][index % 3];
  return { css: `hsl(${hue} ${saturation}% ${lightness}%)`, hue, saturation, lightness };
}
function hslHex({ hue, saturation, lightness }) {
  const a = (saturation / 100) * Math.min(lightness / 100, 1 - lightness / 100);
  const channel = n => {
    const k = (n + hue / 30) % 12;
    return Math.round((lightness / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return (channel(0) << 16) | (channel(8) << 8) | channel(4);
}

const viewOf = view => (Array.isArray(view) ? view : VIEWS[view]);
const viewName = view => (Array.isArray(view) ? `turn ${view[0]}°, rise ${view[1]}°` : view);

/** Where a view round `centre` sees a corner: how far to the right of it, how far above it and how much nearer. */
function seenFrom(view, centre) {
  const [turn, rise] = viewOf(view).map(degrees => (degrees * Math.PI) / 180);
  const [st, ct, sr, cr] = [Math.sin(turn), Math.cos(turn), Math.sin(rise), Math.cos(rise)];
  return (list, i) => {
    const [x, y, z] = [list[i] - centre[0], list[i + 1] - centre[1], list[i + 2] - centre[2]];
    const along = st * x + ct * z;
    return [ct * x - st * z, cr * y - sr * along, sr * y + cr * along];
  };
}

/** How far from `centre` a camera must stand to hold every corner in all the views, so that all are at one scale. */
function distanceFor(corners, centre, views) {
  const tan = Math.tan(((FOV / 2) * Math.PI) / 180) * 0.9;
  let distance = 1e-6;
  for (const view of views) {
    const seen = seenFrom(view, centre);
    for (const list of corners)
      for (let i = 0; i < list.length; i += 3) {
        const [aside, above, nearer] = seen(list, i);
        const needed = nearer + Math.max(Math.abs(aside), Math.abs(above)) / tan;
        if (needed > distance) distance = needed;
      }
  }
  return distance;
}

/** Whether any triangle is in the picture of a camera `distance` from `centre`, `tan` being the slope its lens opens to each side. */
function inFrame(corners, view, { centre, distance, tan }) {
  const seen = seenFrom(view, centre);
  for (const list of corners)
    for (let i = 0; i < list.length; i += 9) {
      const own = [i, i + 3, i + 6].map(at => seen(list, at));
      const behind = own.filter(([, , nearer]) => nearer >= distance).length;
      if (behind === 3) continue;
      // One that reaches past the camera has no outline to hold against the frame, and is taken to show.
      if (behind) return true;
      const [a, b, c] = own.map(([aside, above, nearer]) => {
        const half = (distance - nearer) * tan;
        return [aside / half, above / half];
      });
      // Two flat shapes are apart when they are so across a side of one of them: the frame's two ways, the triangle's three.
      const apart = ([x, y]) => {
        const along = [a, b, c].map(([u, v]) => u * x + v * y);
        const reach = Math.abs(x) + Math.abs(y);
        return Math.min(...along) > reach || Math.max(...along) < -reach;
      };
      const across = (from, to) => [from[1] - to[1], to[0] - from[0]];
      if (![[1, 0], [0, 1], across(a, b), across(b, c), across(c, a)].some(apart)) return true;
    }
  return false;
}

/** A round number near a sixth of a length, for lines on the floor that give the scale. */
function floorStep(size) {
  const raw = size / 5;
  const ten = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map(k => k * ten).find(step => step >= raw * 0.99);
}

/**
 * The model on a turntable in the studio, ready to be drawn from any side: the whole of it or the part it is `framed`
 * to, `zoom` times as large as fits the picture, with the point `aim` in the middle, or else its own middle.
 */
function setUp(model, { draw, views, part, zoom, aim }) {
  const { E } = state;
  const scene = new E.Scene3D();
  const flat = draw === 'silhouette';
  const parts = part === undefined ? model.parts : model.parts.filter(item => item.name === model.framed);
  const box = parts.reduce((sum, item) => boxOf(item.corners, sum), null) ?? {
    min: [-0.5, 0, -0.5],
    max: [0.5, 1, 0.5]
  };
  const whole = model.box ?? box;
  const centre = aim ?? middleOf(box);
  const radius = Math.max(1e-4, Math.hypot(...sizeOf(whole)) / 2);
  const corners = parts.length ? parts.map(item => item.corners) : [[...box.min, ...box.max]];
  // Looking elsewhere leaves the scale as it is. For a smaller one the camera steps back, and what lies round a part
  // keeps its shape; for a larger one it takes a longer lens where it stands, as a few steps on it would be in the model.
  const distance = Math.max(distanceFor(corners, middleOf(box), views), radius * 1e-3) / Math.min(zoom, 1);
  const tan = Math.tan(((FOV / 2) * Math.PI) / 180) / Math.max(zoom, 1);

  const table = new E.Object3D();
  const middle = new E.Object3D();
  middle.setPosition(-centre[0], 0, -centre[2]);
  table.addChild(middle);
  scene.addChild(table);
  const undo = [];
  const legend = [];
  if (draw === 'parts') {
    // One shape in several pieces is told apart by its pieces: a loose one shows by its colour.
    const only = model.parts.length === 1 && model.parts[0].pieces?.length > 1 ? model.parts[0] : null;
    const shown = only
      ? only.pieces.slice(0, 60).map((piece, i) => {
          const corners = new Float32Array(piece.faces.length * 9);
          piece.faces.forEach((face, f) => corners.set(only.corners.subarray(face * 9, face * 9 + 9), f * 9));
          return { name: `piece ${i + 1}: ${plural(piece.faces.length, 'triangle')}`, corners };
        })
      : model.parts;
    // The parts of the most triangles come first, as the numbers list them: the legend may not have room for all.
    const sums = new Map();
    for (const { name, corners } of shown) sums.set(name, (sums.get(name) ?? 0) + corners.length);
    const names = [...sums].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    const framed = only ? undefined : model.framed;
    const paints = names.map((name, i) => {
      const colour = framed === undefined || name === framed ? partColour(i) : { hue: 0, saturation: 0, lightness: 72 };
      if (framed === undefined || name === framed) legend.push({ name, css: colour.css });
      return E.createStandardMaterial3D({ color: hslHex(colour), roughness: 0.9, side: 'double', flatShading: true });
    });
    for (const item of shown)
      middle.addChild(new E.Mesh3D(E.createGeometry3D({ positions: item.corners }), paints[names.indexOf(item.name)]));
  } else {
    middle.addChild(model.object);
    // Bones that hang elsewhere than under the model turn with it, or its skin would be torn from them.
    model.object.traverse(node => {
      for (const bone of node.skeleton?.bones ?? []) {
        let top = bone;
        while (top.parent) top = top.parent;
        if (top !== scene) middle.addChild(top);
      }
    });
    if (draw === 'clay') {
      const clay = new Map();
      const clayOf = material => {
        if (!clay.has(material))
          clay.set(
            material,
            E.createStandardMaterial3D({
              color: 0xb0a89f,
              roughness: 0.8,
              side: material.side,
              flatShading: material.flatShading
            })
          );
        return clay.get(material);
      };
      model.object.traverse(node => {
        if (!(node instanceof E.Mesh3D)) return;
        const own = node.material;
        undo.push(() => (node.material = own));
        node.material = Array.isArray(own) ? own.map(clayOf) : clayOf(own);
      });
    }
  }
  if (flat) {
    scene.background = [1, 1, 1];
    scene.overrideMaterial = E.createUnlitMaterial3D({ color: 0x000000, side: 'double' });
  } else {
    const room = [0.47, 0.49, 0.52];
    scene.background = room;
    scene.environment = state.studio ??= studio(E);
    scene.environmentIntensity = STUDIO_LIGHT;
    const key = E.createDirectionalLight3D({ color: 0xfffaf2, intensity: 0.75, castShadow: true });
    key.setPosition(-radius * 2.2, centre[1] + radius * 3.4, radius * 3).lookAt(0, centre[1], 0);
    Object.assign(key.shadow, {
      extent: radius * 1.25,
      near: radius * 0.1,
      far: radius * 12,
      normalBias: radius * 0.004,
      bias: 0.0006,
      radius: 2
    });
    const rim = E.createDirectionalLight3D({ color: 0xeaf2ff, intensity: 0.5 });
    rim.setPosition(radius * 2.5, centre[1] + radius * 2, -radius * 3).lookAt(0, centre[1], 0);
    scene.addChild(key);
    scene.addChild(rim);
    scene.addChild(floorOf(E, { radius, room, sunk: whole.min[1] < -0.02 * radius }));
  }
  const camera = E.createPerspectiveCamera3D({
    fov: (Math.atan(tan) * 360) / Math.PI,
    near: Math.max(distance - radius * 4, distance / 200),
    far: distance + radius * 40
  });
  scene.addChild(camera);
  return {
    legend,
    step: flat ? null : floorStep(radius * 2),
    /** What to say of views that show nothing of what they were to show; empty when each shows some of it. */
    past() {
      const missed = views.filter(view => !inFrame(corners, view, { centre, distance, tan }));
      if (!missed.length) return '';
      const what = model.framed === undefined ? model.name : `\`${model.framed}\``;
      const where =
        missed.length < views.length
          ? ` in the view${missed.length === 1 ? '' : 's'} ${missed.map(viewName).join('; ')}`
          : '';
      return `The picture looks past ${what}${where}. It reaches from ${place(box.min)} to ${place(box.max)}.`;
    },
    view(view) {
      const [turn, rise] = viewOf(view).map(degrees => (degrees * Math.PI) / 180);
      table.setRotation(0, -turn, 0);
      // Seen from under the floor, the floor would hide the model.
      for (const node of scene.children) if (node.name === 'floor') node.visible = rise > 0.01;
      camera.setPosition(0, centre[1] + Math.sin(rise) * distance, Math.cos(rise) * distance);
      camera.setRotation(-rise, 0, 0);
      return { scene, camera };
    },
    end() {
      for (const step of undo) step();
      model.object.removeFromParent();
    }
  };
}

/** The floor at y = 0: a disc that fades into the room, with lines a round length apart, seen through where a model reaches below it. */
function floorOf(E, { radius, room, sunk }) {
  const reach = radius * 7;
  const rings = [0, 0.35, 0.6, 0.8, 1];
  const sides = 48;
  const positions = [];
  const colors = [];
  const indices = [];
  // The lit floor comes out as light as the room it fades into, and white things stand out from both.
  const tone = 0.92;
  for (const ring of rings)
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      positions.push(Math.cos(angle) * ring * reach, 0, Math.sin(angle) * ring * reach);
      colors.push(...room.map(v => v * tone), (sunk ? 0.45 : 1) * (1 - ring) ** 0.8);
    }
  for (let r = 0; r + 1 < rings.length; r++)
    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides;
      const [a, b, c, d] = [r * sides + i, r * sides + next, (r + 1) * sides + i, (r + 1) * sides + next];
      indices.push(a, b, d, a, d, c);
    }
  const disc = new E.Mesh3D(
    E.createGeometry3D({ positions, colors, indices, normals: positions.map((_, i) => (i % 3 === 1 ? 1 : 0)) }),
    E.createStandardMaterial3D({
      vertexColors: true,
      roughness: 1,
      alphaMode: 'blend',
      depthWrite: false,
      side: 'double'
    })
  );
  disc.castShadow = false;
  disc.receiveShadow = true;
  disc.renderOrder = -2;
  const step = floorStep(radius * 2);
  const half = Math.ceil((radius * 2.4) / step) * step;
  const lines = [];
  const shades = [];
  const cuts = 24;
  for (let at = -half; at <= half + step / 2; at += step)
    for (let i = 0; i < cuts; i++) {
      const [from, to] = [i, i + 1].map(k => -half + (k / cuts) * half * 2);
      const line = [at, 0, from, at, 0, to, from, 0, at, to, 0, at];
      lines.push(...line);
      for (let v = 0; v < 12; v += 3) {
        const fade = Math.max(0, 1 - Math.hypot(line[v], line[v + 2]) / half);
        shades.push(0.16, 0.18, 0.21, 0.42 * fade);
      }
    }
  const grid = new E.Mesh3D(
    E.createGeometry3D({ positions: lines, colors: shades, topology: 'lines' }),
    E.createUnlitMaterial3D({ vertexColors: true, alphaMode: 'blend', depthWrite: false })
  );
  grid.castShadow = false;
  grid.renderOrder = -1;
  const floor = new E.Object3D();
  floor.name = 'floor';
  floor.addChild(disc);
  floor.addChild(grid);
  // A hair below y = 0, so that a base resting on the floor is drawn over it.
  floor.setPosition(0, -radius * 0.0015, 0);
  return floor;
}

/** A line of text that ends in "…" where there is no room for it. */
function fitted(context, text, room) {
  if (context.measureText(text).width <= room) return text;
  let end = text.length;
  while (end > 1 && context.measureText(`${text.slice(0, end)}…`).width > room) end--;
  return `${text.slice(0, end)}…`;
}

/** The picture: every model's views in a grid with their names, what the model is in one line, and the parts' colours. */
async function draw(request) {
  const { E } = state;
  const { views, size, mode, zoom, at: aim } = request;
  const notes = [];
  const single = state.models.length === 1;
  const columns = single ? [1, 2, 2, 2, 3, 3][views.length - 1] : views.length;
  const rows = single ? Math.ceil(views.length / columns) : 1;
  const count = state.models.length;
  const bar = single ? 26 : 20;
  const key = mode === 'parts' ? Math.round(size * (single ? 0.24 : 0.2)) : 0;
  const cell = Math.max(24, Math.floor(Math.min((size - key) / columns, (size - bar * count) / (rows * count))));
  const sheet = document.createElement('canvas');
  sheet.width = cell * columns + key;
  sheet.height = (cell * rows + bar) * count;
  const context = sheet.getContext('2d');
  context.imageSmoothingQuality = 'high';
  // Where the views leave a place in the grid empty.
  context.fillStyle = '#f4f5f7';
  context.fillRect(0, 0, sheet.width, sheet.height);
  const canvas = document.createElement('canvas');
  const renderer = E.createWebGL2Renderer3D({
    canvas,
    antialias: true,
    shadows: true,
    shadowAtlasSize: 2048,
    toneMapping: 'none'
  });
  // Drawn larger than it is shown: thin edges and small cells stay readable.
  const scale = cell < 240 ? 2 : 1.5;
  renderer.setSize(Math.round(cell * scale), Math.round(cell * scale));
  try {
    state.models.forEach((model, index) => {
      const top = index * (cell * rows + bar);
      const stand = setUp(model, { draw: mode, views, part: request.part, zoom, aim });
      const past = zoom > 1 || aim ? stand.past() : '';
      if (past) notes.push(past);
      views.forEach((view, i) => {
        const [x, y] = [(i % columns) * cell, top + Math.floor(i / columns) * cell];
        const { scene, camera } = stand.view(view);
        renderer.render(scene, camera);
        context.drawImage(canvas, x, y, cell, cell);
        context.strokeStyle = mode === 'silhouette' ? '#d5d8dc' : 'rgba(255, 255, 255, 0.9)';
        context.lineWidth = 2;
        context.strokeRect(x, y, cell, cell);
        const label = viewName(view);
        // Small beside a small picture: it stands where a tall model's head may be.
        const letters = cell < 200 ? 10 : cell < 330 ? 11 : 14;
        context.font = `600 ${letters}px ${FONT}`;
        const width = context.measureText(label).width + letters - 2;
        const height = letters + 7;
        context.fillStyle = 'rgba(28, 32, 38, 0.78)';
        context.fillRect(x + 4, y + 4, width, height);
        context.fillStyle = '#ffffff';
        context.textBaseline = 'middle';
        context.fillText(label, x + 3 + letters / 2, y + 4 + height / 2 + 1);
      });
      // What is drawn, under it: the name and the numbers a picture alone does not give.
      const under = top + cell * rows;
      context.fillStyle = '#1c2026';
      context.fillRect(0, under, sheet.width, bar);
      context.fillStyle = '#ffffff';
      context.font = `${single ? 13 : 11}px ${FONT}`;
      const line = [
        model.name + (model.framed === undefined ? '' : `, part ${model.framed}`),
        model.box ? `${sizeOf(model.box).map(length).join(' × ')}` : '',
        plural(model.triangles, 'triangle'),
        zoom === 1 ? '' : `zoom ${zoom}`,
        aim ? `at ${place(aim)}` : '',
        stand.step === null ? '' : `floor lines every ${length(stand.step)}`,
        mode === 'lit' ? '' : mode
      ];
      context.fillText(
        fitted(context, line.filter(Boolean).join('   ·   '), sheet.width - 20),
        10,
        under + bar / 2 + 1
      );
      if (key) {
        const left = cell * columns;
        context.fillStyle = '#f4f5f7';
        context.fillRect(left, top, key, cell * rows);
        const tall = single ? 19 : 14;
        const room = Math.max(1, Math.floor((cell * rows - 16) / tall));
        const shown = stand.legend.length > room ? stand.legend.slice(0, room - 1) : stand.legend;
        context.font = `${single ? 13 : 10}px ${FONT}`;
        shown.forEach(({ name, css }, i) => {
          const y = top + 8 + i * tall;
          context.fillStyle = css;
          context.fillRect(left + 8, y + 2, tall - 5, tall - 5);
          context.fillStyle = '#1c2026';
          context.fillText(fitted(context, name, key - tall - 20), left + tall + 10, y + tall / 2);
        });
        if (shown.length < stand.legend.length)
          context.fillText(
            `and ${stand.legend.length - shown.length} more`,
            left + 8,
            top + 8 + (shown.length + 0.5) * tall
          );
      }
      stand.end();
    });
  } finally {
    renderer.dispose();
  }
  const blob = await new Promise(resolve => sheet.toBlob(resolve, 'image/jpeg', 0.88));
  return { width: sheet.width, height: sheet.height, base64: await base64Of(blob), notes };
}

function base64Of(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Whether a geometry has normals that turn within a triangle, which flat shading does not follow. */
function roundIn(geometry) {
  const normal = geometry.getAttribute('normal');
  if (!normal) return false;
  const index = geometry.index?.data;
  const { data, itemSize } = normal;
  for (let i = 0; i + 2 < (index?.length ?? normal.count); i += 3) {
    const [a, b, c] = [i, i + 1, i + 2].map(corner => (index ? index[corner] : corner) * itemSize);
    for (let k = 0; k < 3; k++)
      if (Math.abs(data[a + k] - data[b + k]) + Math.abs(data[a + k] - data[c + k]) > 1e-3) return true;
  }
  return false;
}

/**
 * What the file does not hold of the model that was written to it, or shows otherwise: read from the file, whatever the
 * engine's exporter writes.
 */
function lostIn(file, model, triangles) {
  const { E } = state;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + view.getUint32(12, true))));
  const written = json.materials ?? [];
  const extensions = name => written.filter(material => material.extensions?.[name]).length;
  const primitives = (json.meshes ?? []).flatMap(mesh => mesh.primitives ?? []);
  const materials = new Set();
  // The materials each geometry is drawn with: a file holds every such pair once, however many meshes show it.
  const pairs = new Map();
  let [skins, morphs, coloured, lights, lines] = [0, 0, 0, 0, 0];
  model.object.traverse(node => {
    if (node instanceof E.Light3D) lights++;
    if (!(node instanceof E.Mesh3D)) return;
    if (node.geometry.topology !== 'triangles') lines++;
    if (node.skeleton) skins++;
    if (node.geometry.morphTargets.length) morphs++;
    for (const material of materialsOf(node)) {
      materials.add(material);
      pairs.set(node.geometry, (pairs.get(node.geometry) ?? new Set()).add(material));
      if (material.vertexColors && node.geometry.getAttribute('color')) coloured++;
    }
  });
  const own = [...materials];
  const lost = [];
  const compare = (what, had, kept, unit = 'material') => {
    if (kept < had) lost.push(`${what} (${plural(had - kept, unit, unit === 'mesh' ? 'meshes' : undefined)})`);
  };
  const having = test => own.filter(test).length;
  const paired = test =>
    [...pairs].reduce((sum, [geometry, drawn]) => sum + [...drawn].filter(m => test(m, geometry)).length, 0);
  const lit = values => values.some(value => value > 0);
  compare(
    'colour textures',
    having(m => m.map),
    written.filter(m => m.pbrMetallicRoughness?.baseColorTexture).length
  );
  compare(
    'normal maps',
    having(m => m.normalMap),
    written.filter(m => m.normalTexture).length
  );
  compare(
    'metalness and roughness maps',
    having(m => m.metallicRoughnessMap),
    written.filter(m => m.pbrMetallicRoughness?.metallicRoughnessTexture).length
  );
  compare(
    'occlusion maps',
    having(m => m.occlusionMap),
    written.filter(m => m.occlusionTexture).length
  );
  compare(
    'glow maps',
    having(m => m.emissiveMap),
    written.filter(m => m.emissiveTexture).length
  );
  compare(
    'baked light maps',
    having(m => m.lightMap),
    0
  );
  compare(
    'glow',
    having(m => lit([...m.emissive]) && m.emissiveIntensity > 0),
    written.filter(m => lit(m.emissiveFactor ?? [])).length
  );
  compare(
    'clearcoat',
    having(m => m.clearcoat > 0),
    extensions('KHR_materials_clearcoat')
  );
  compare(
    'sheen',
    having(m => m.sheen > 0),
    extensions('KHR_materials_sheen')
  );
  compare(
    'transmission',
    having(m => m.transmission > 0),
    extensions('KHR_materials_transmission')
  );
  compare(
    'unlit shading',
    having(m => m.shading === 'unlit'),
    extensions('KHR_materials_unlit')
  );
  compare(
    'lambert, phong, toon or matcap shading, which becomes a standard surface',
    having(m => !['standard', 'unlit'].includes(m.shading)),
    0
  );
  compare(
    'shader hooks',
    having(m => m.shader),
    0
  );
  compare(
    'cut-out alpha',
    having(m => m.alphaMode === 'mask'),
    written.filter(m => m.alphaMode === 'MASK').length
  );
  compare(
    'see-through alpha',
    having(m => m.isTransparent),
    written.filter(m => m.alphaMode === 'BLEND').length
  );
  compare(
    'additive or multiply blending',
    having(m => m.isTransparent && m.blending !== 'normal'),
    0
  );
  compare('vertex colours', coloured ? 1 : 0, primitives.some(p => p.attributes?.COLOR_0 !== undefined) ? 1 : 0, 'set');
  const colours = paired((m, geometry) => m.vertexColors && geometry.getAttribute('color'));
  const unasked = Math.min(
    paired((m, geometry) => !m.vertexColors && geometry.getAttribute('color')),
    primitives.filter(p => p.attributes?.COLOR_0 !== undefined).length - colours
  );
  if (unasked > 0)
    lost.push(
      `plain colour: the vertex colours of ${plural(unasked, 'mesh', 'meshes')} show in the file, though the material does not draw them`
    );
  // A file without normals is drawn with flat faces.
  const bare = paired((_, geometry) => !geometry.getAttribute('normal'));
  compare(
    'flat faces',
    paired((m, geometry) => m.flatShading && roundIn(geometry)),
    Math.max(0, primitives.filter(p => p.attributes?.NORMAL === undefined).length - bare),
    'mesh'
  );
  compare(
    'drawing the back of the triangles only, as the shell of an outline does: the file shows their front',
    having(m => m.side === 'back'),
    0
  );
  compare(
    'skin: it is written in its rest shape, and its bones no longer move it',
    skins,
    (json.skins ?? []).length,
    'mesh'
  );
  compare('morph targets', morphs, primitives.filter(p => p.targets).length, 'mesh');
  compare('animation clips', model.clips.length, (json.animations ?? []).length, 'clip');
  if (lines) lost.push(`lines and points (${plural(lines, 'mesh', 'meshes')})`);
  if (lights && !json.extensionsUsed?.includes('KHR_lights_punctual')) lost.push(`lights (${lights})`);
  if (triangles > model.triangles)
    lost.push(
      `what is hidden now, or another level of detail: its ${plural(triangles - model.triangles, 'triangle')} show in the file`
    );
  if (triangles < model.triangles)
    lost.push(
      `${plural(model.triangles - triangles, 'triangle')} of ${model.triangles.toLocaleString('en-US')}: copies of an instanced mesh, or meshes it cannot write`
    );
  return lost;
}

/** The triangles a .glb draws: those of its meshes, each as often as a node shows it. */
function trianglesIn(file) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + view.getUint32(12, true))));
  const count = (json.meshes ?? []).map(mesh =>
    mesh.primitives.reduce((sum, primitive) => {
      if ((primitive.mode ?? 4) !== 4) return sum;
      const accessor = json.accessors[primitive.indices ?? primitive.attributes.POSITION];
      return sum + Math.floor(accessor.count / 3);
    }, 0)
  );
  return (json.nodes ?? []).reduce((sum, node) => {
    const copies = node.extensions?.EXT_mesh_gpu_instancing?.attributes?.TRANSLATION;
    return sum + (count[node.mesh] ?? 0) * (copies === undefined ? 1 : json.accessors[copies].count);
  }, 0);
}

/** The one model as a .glb file, and what it lost on the way. */
async function exportGlb() {
  try {
    const { E } = state;
    if (typeof E.exportGlb3D !== 'function') throw new Refusal('this version of the engine writes no .glb files.');
    if (state.models.length !== 1)
      throw new Refusal(`the module makes ${state.models.length} models: name the one to export.`);
    const [model] = state.models;
    // Engine 7.3.2 writes each group of a mesh as one without its name, those a single material draws whole included.
    const grouped = new Set();
    model.object.traverse(node => Array.isArray(node.material) && grouped.add(node.geometry));
    model.object.traverse(node => grouped.has(node.geometry) || node.geometry?.clearGroups());
    // An engine after 7.3.2 writes textures, skins and the clips it is given, and tells each thing the file lacks. An
    // earlier one takes no notice of either, and what it left out is read from the file.
    const told = [];
    const file = E.exportGlb3D(model.object, {
      name: String(model.name),
      animations: model.clips,
      onLoss: ({ message }) => told.push(message.replace(/\.$/, ''))
    });
    const triangles = trianglesIn(file);
    const lost = told.length ? told : lostIn(file, model, triangles);
    return { triangles, lost, base64: await base64Of(new Blob([file])) };
  } catch (error) {
    return failure(error);
  }
}

window.__wingLook = {
  make,
  standIn,
  textures: () => state.models.map(texturesOf),
  exportGlb,
  draw: request => draw(request).catch(failure)
};
