// SPDX-License-Identifier: Apache-2.0
/**
 * Turns a DragonBones skeleton of an Egret 5 game into Egret Bones files that a Wing project plays with `wing.slot2d`,
 * that Wing's skeleton editor opens, and that `src/kit/actor.ts` of the new project drives. Every file it gives was read
 * back by Wing's own evaluator and compared, bone by bone, with what the old engine shows.
 */
import { createHash } from 'node:crypto';
import { importDragonBones } from '../../../../Wing/server/dragonbones-import.mjs';
import { parseAtlas } from '../../../../Wing/server/motionforge/lib/atlas.mjs';
import { decodePng, encodePng } from '../../../../Wing/server/motionforge/lib/png.mjs';
import { createBonesRig } from '../../../../Wing/server/motionforge/lib/pose.mjs';
import {
  PLAIN,
  apply,
  bendsAt,
  deformAt,
  displaysOf,
  invert,
  localPose,
  lookOf,
  meshPoints,
  multiply,
  orderAt,
  poseAt,
  readDragonBones,
  sheetsOf,
  spread,
  toMatrix,
  under,
  words,
  wrapAngle
} from './eval.mjs';
import { Channel, SUB, fitChannel, fitPoints } from './fit.mjs';
import { renewed } from './older.mjs';

const say = (en, zh) => words.say(en, zh),
  listOf = names => names.join(', ');
const PLACE = [1, 0, 0, 1, 0, 0],
  DEG = 180 / Math.PI,
  EPS = 1e-6;
const FLASH = '.flash',
  SIZE = '.size',
  HOLD = '.hold';
const round = (v, n = 4) => {
  const r = Math.round(v * 10 ** n) / 10 ** n;
  return Object.is(r, -0) ? 0 : r;
};
/** Stored sRGB code (0..1) to light and back. Egret 7 multiplies light, Egret 5 multiplied the stored codes. */
const decode = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const byte = v =>
  Math.round(Math.max(0, Math.min(1, v)) * 255)
    .toString(16)
    .padStart(2, '0');
const hex = list => list.map(byte).join('');
const BLENDS = { normal: 'normal', add: 'additive', 0: 'normal', 1: 'additive' };
/** The same in the runtime that Cocos Creator has, which rubs nothing out. */
const BLENDS_OF_COCOS = {
  ...{ ...BLENDS, erase: 'normal', 5: 'normal' },
  ...{ multiply: 'multiply', screen: 'screen', 10: 'multiply', 12: 'screen' }
};

// ---- Parts: an armature with the armatures nested in its slots ----------------------------------------------------

/** One armature of the result: its bones and slots carry `prefix`, `parent` is the slot of the outer part it sits in. */
function collectParts(data, armature, skin, note, prefix = '', parent = null, depth = 0) {
  const part = { armature, prefix, parent, children: [], orders: parent?.orders ?? [] };
  if (depth > 4)
    throw Error(
      say('Armatures are nested too deep, perhaps in each other: ', '嵌套骨架套得太深（可能互相嵌套）：') +
        armature.name
    );
  armature.slots.forEach((slot, at) => {
    const list = displaysOf(armature, skin, slot.name);
    let count = 0;
    list.forEach((d, show) => {
      if (d?.type !== 'armature') return;
      const inner = data.armatures.find(a => a.name === d.path) ?? data.armatures.find(a => a.name === d.name);
      if (!inner)
        return note(
          'lost',
          say(
            `The armature ${d.path} nested in the slot ${slot.name} is not in this file.`,
            `插槽 ${slot.name} 里嵌套的骨架 ${d.path} 不在这份文件里，没有转`
          )
        );
      const here = prefix + slot.name + (count++ ? `#${count}` : '') + '/',
        // What a slot says to an armature in it counts for the display that it shows at first.
        orders = d.orders.length ? d.orders : show === slot.show ? slot.orders : [];
      part.children.push(
        collectParts(data, inner, 'default', note, here, { part, slot: at, show, matrix: d.matrix, orders }, depth + 1)
      );
    });
  });
  return part;
}
const eachPart = (part, visit) => {
  visit(part);
  part.children.forEach(child => eachPart(child, visit));
};
const clipOf = (part, name) => part.armature.clips.find(c => c.name === name);
/** The clip a nested armature plays by itself from the moment it is there. Of several orders the first one wins. */
const startOf = part =>
  !part.parent
    ? null
    : part.orders.length
      ? (part.orders.map(o => clipOf(part, o.name)).find(Boolean) ?? null)
      : (clipOf(part, part.armature.start) ?? part.armature.clips[0] ?? null);
/** What a part shows while nothing is asked of it: the pose it was drawn in, or the first frame of the clip it starts by itself. */
const restPose = part => poseAt(part.armature, part.start, part.start ? 1e-7 : 0);

// ---- Bones --------------------------------------------------------------------------------------------------------

const isPlain = m =>
  m[0] * m[3] - m[1] * m[2] > 0 &&
  Math.abs(Math.hypot(m[0], m[1]) - 1) < EPS &&
  Math.abs(Math.hypot(m[2], m[3]) - 1) < EPS &&
  Math.abs(m[0] * m[2] + m[1] * m[3]) < EPS;

/**
 * Egret Bones knows one kind of bone: it takes over place, turn and size of its parent. Where the old skeleton differs
 * the difference goes into the keys. A bone whose size changes while a child must not follow it becomes two: the bone
 * itself without its size, and below it one that has only the size and carries the pictures. The child then hangs on
 * the first and keeps the keys it always had.
 */
function planBones(part) {
  const { armature } = part,
    { bones, ik, paths, clips } = armature;
  const sized = bones.map(() => false);
  for (const clip of [null, ...clips])
    for (let f = 0; f <= (clip?.duration ?? 0); f++)
      poseAt(armature, clip, Math.min(f, (clip?.duration ?? 1) - 1e-3)).world.forEach(
        (m, i) => (sized[i] ||= !isPlain(m))
      );
  // A surface stays where the bone below it is, for what hangs on it goes with its points and not with one place.
  const onSurface = bones.map(b => !!bones[b.parent]?.grid);
  const split = bones.map(() => false);
  bones.forEach((b, i) => {
    if (!b.grid && !b.scales && b.parent >= 0 && sized[b.parent] && !onSurface[i]) split[b.parent] = true;
  });
  // The part of a bone without its size hangs on the same part of its parent.
  for (let again = true; again; ) {
    again = false;
    bones.forEach((b, i) => {
      if (split[i] && b.parent >= 0 && sized[b.parent] && !split[b.parent]) split[b.parent] = again = true;
    });
  }
  const solved = new Set([...ik.flatMap(c => [c.bone, c.root]), ...paths.flatMap(c => c.bones)].filter(i => i >= 0));
  const nodes = [],
    full = [],
    bare = [];
  bones.forEach((b, i) => {
    const up = b.parent < 0 ? null : b.scales || b.grid ? full[b.parent] : (bare[b.parent] ?? full[b.parent]);
    const add = node => nodes.push({ part, bone: i, length: b.length, ...node }) - 1;
    if (b.grid) {
      full[i] = add({ name: part.prefix + b.name, up, kind: 'bent', authored: false });
      return;
    }
    if (split[i]) {
      bare[i] = add({
        name: part.prefix + b.name,
        up: b.parent < 0 ? null : (bare[b.parent] ?? full[b.parent]),
        kind: 'bare',
        authored: false
      });
      full[i] = add({ name: part.prefix + b.name + SIZE, up: bare[i], kind: 'size', authored: false, length: 0 });
      return;
    }
    // Keys can be taken over as they are when the bone behaves as a bone of Egret Bones does.
    const authored =
      b.turns &&
      b.moves &&
      !solved.has(i) &&
      !onSurface[i] &&
      (b.scales || b.parent < 0 || !sized[b.parent]) &&
      !(b.parent < 0 && part.parent);
    full[i] = add({ name: part.prefix + b.name, up, kind: 'full', authored });
  });
  // An armature nested in a slot on a surface goes as one piece, with the place that it hangs by.
  for (const child of part.children) {
    const slot = armature.slots[child.parent.slot];
    if (bones[slot.bone]?.grid)
      child.hold =
        nodes.push({
          part,
          bone: slot.bone,
          length: 0,
          name: child.prefix.slice(0, -1) + HOLD,
          up: full[slot.bone],
          kind: 'held',
          spot: child.parent.matrix.slice(4),
          authored: false
        }) - 1;
  }
  Object.assign(part, { nodes, full, bare, sized, split, solved, onSurface });
}

/** The world matrix of every node of a part, relative to where the part hangs. */
function nodeWorlds(part, world) {
  return part.nodes.map(n => {
    const m = world[n.bone],
      { base } = part.armature.bones[n.bone];
    if (n.kind === 'bent') return base < 0 ? PLACE : world[base];
    if (n.kind === 'held') return under(m, ...n.spot);
    if (n.kind !== 'bare') return m;
    const r = Math.atan2(m[1], m[0]) + (part.signs[n.bone][0] < 0 ? Math.PI : 0);
    return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), m[4], m[5]];
  });
}
/** x, y, turn, shear, width and height of a local matrix, Y up and in degrees. Signs follow the old bone's sizes. */
function takeApart(m, [sx, sy]) {
  const turn = Math.atan2(m[1] * sx, m[0] * sx),
    slant = Math.atan2(-m[2] * sy, m[3] * sy);
  return [
    m[4],
    -m[5],
    -turn * DEG,
    -wrapAngle(slant - turn) * DEG,
    sx * Math.hypot(m[0], m[1]),
    sy * Math.hypot(m[2], m[3])
  ];
}
const authoredLocal = t => [t.x, -t.y, -t.rotation * DEG, -t.skew * DEG, t.sx, t.sy];
const FIELDS = ['x', 'y', 'rotation', 'shearY', 'scaleX', 'scaleY'];
const TIMELINES = ['translatex', 'translatey', 'rotate', 'sheary', 'scalex', 'scaley'];

/** The six local numbers of every node of a part at a frame. */
function nodeLocals(part, clip, frame) {
  const { armature } = part,
    pose = poseAt(armature, clip, frame),
    worlds = nodeWorlds(part, pose.world);
  return part.nodes.map((n, i) => {
    if (n.authored) return authoredLocal(pose.locals[n.bone]);
    if (n.kind === 'bent' && n.up !== null) return [0, 0, 0, 0, 1, 1];
    const sign = n.kind === 'full' || n.kind === 'size' ? part.signs[n.bone] : [1, 1];
    if (n.up === null) return takeApart(part.parent ? multiply(part.parent.matrix, worlds[i]) : worlds[i], sign);
    const up = worlds[n.up];
    // At the instant a parent is squeezed flat nothing can be said about its child.
    if (Math.abs(up[0] * up[3] - up[1] * up[2]) < 1e-7) return [NaN, NaN, NaN, NaN, NaN, NaN];
    return takeApart(multiply(invert(up), worlds[i]), sign);
  });
}

/** How far a node reaches: from its origin to the furthest point of a picture that hangs on it or below it. */
function measureReach(ctx, part) {
  const { armature } = part,
    count = part.nodes.length,
    reach = new Array(count).fill(10);
  const at = new Map(ctx.slots.filter(s => s.part === part).map(s => [s.at, s]));
  for (const clip of [null, ...armature.clips])
    for (let f = 0; f < (clip?.duration ?? 1); f += Math.max(1, Math.floor((clip?.duration ?? 1) / 6))) {
      const pose = poseAt(armature, clip, f + 1e-3),
        worlds = nodeWorlds(part, pose.world),
        own = part.nodes.map((_, i) => [[worlds[i][4], worlds[i][5]]]);
      for (const child of part.children.filter(c => c.hold !== undefined)) {
        const across = Math.max(...child.reach);
        for (const side of [-across, across])
          own[child.hold].push(apply(multiply(worlds[child.hold], child.parent.matrix), side, side));
      }
      for (const [i, s] of at) {
        const node = part.full[s.slot.bone];
        if (armature.bones[s.slot.bone].grid) {
          for (const d of displaysOf(armature, 'default', s.slot.name)) {
            const points = d && bentPoints(part, d, ctx.regions.get(d.path), s.slot.bone, sheetsOf(armature.bones));
            for (let k = 0; k < (points?.length ?? 0); k += 2)
              own[node].push(apply(worlds[node], points[k], points[k + 1]));
          }
          continue;
        }
        for (const d of displaysOf(armature, 'default', s.slot.name)) {
          if (d?.type === 'mesh' && d.vertices && !d.influences)
            for (let k = 0; k < d.vertices.length; k += 2)
              own[node].push(apply(multiply(worlds[node], d.matrix), d.vertices[k], d.vertices[k + 1]));
          const region = d && ctx.regions.get(d.path);
          if (d?.type === 'image' && region)
            for (const [u, v] of [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1]
            ])
              own[node].push(
                apply(
                  multiply(worlds[node], d.matrix),
                  u * region.originalWidth - region.frame.x - pinOf(d, region.frame)[0],
                  v * region.originalHeight - region.frame.y - pinOf(d, region.frame)[1]
                )
              );
          if (d?.type === 'mesh' && d.influences) {
            const points = meshPoints(d, pose.world, pose.world[s.slot.bone], null);
            d.influences.forEach((list, k) =>
              list.forEach(w => own[part.full[w.bone]].push([points[k * 2], points[k * 2 + 1]]))
            );
          }
        }
      }
      for (let i = count - 1; i >= 0; i--) {
        for (const p of own[i]) reach[i] = Math.max(reach[i], Math.hypot(p[0] - worlds[i][4], p[1] - worlds[i][5]));
        if (part.nodes[i].up !== null) own[part.nodes[i].up].push(...own[i]);
      }
    }
  part.reach = reach;
}

/** Frames at which the old clip has keys that move a node. */
function anchorsOf(part, clip, node, channel) {
  const frames = new Set(),
    kinds = channel < 2 ? ['move'] : channel < 4 ? ['turn'] : ['size'];
  const take = (bone, wanted) => {
    const row = clip.bones.get(bone);
    for (const k of wanted) for (const key of row?.[k] ?? []) frames.add(key.f);
  };
  take(node.bone, kinds);
  const parent = part.armature.bones[node.bone].parent;
  if (channel < 2 && parent >= 0 && !part.armature.bones[node.bone].scales) take(parent, ['size']);
  return [...frames].filter(Number.isInteger);
}
/** The curve of an old key as Wing's four numbers, where it has one. */
function hintsOf(part, clip, node, channel) {
  const keys = clip.bones.get(node.bone)?.[channel < 2 ? 'move' : channel < 4 ? 'turn' : 'size'];
  return new Map((keys ?? []).map(k => [k.f, handles(k.ease)]).filter(([, h]) => h));
}
function handles(ease) {
  if (!ease) return null;
  if (ease.kind === 'curve')
    return ease.curve.length === 4 && ease.curve[0] >= 0 && ease.curve[2] <= 1 ? ease.curve : null;
  if (ease.kind === 'sineInOut') return [0.3642, 0, 0.6358, 1];
  return null; // straight lines and squares are found by the fit
}

// ---- Slots --------------------------------------------------------------------------------------------------------

/** What the old slot colour asks of the new one: light to multiply, opacity, and an added colour drawn on top. */
function splitColor(c) {
  // Taking away cannot be drawn on top: a negative offset becomes a darker multiplier, right at full brightness.
  const times = [1, 2, 3].map(i => Math.max(0, Math.min(1, c[i] + Math.min(0, c[i + 4]) / 255)));
  const add = [5, 6, 7].map(i => Math.max(0, Math.min(1, c[i] / 255))),
    most = Math.max(...add);
  // Added light is a full colour and a strength; at rest the colour is white, which nobody sees.
  return {
    light: times.map(decode),
    alpha: Math.max(0, Math.min(1, c[0] + c[4] / 255)),
    most,
    hue: add.map(v => (most > 1e-9 ? decode(v / most) : 1))
  };
}
const mixColors = (outer, inner) => {
  if (outer === PLAIN) return inner;
  return [0, 1, 2, 3].map(i => outer[i] * inner[i]).concat([4, 5, 6, 7].map(i => outer[i - 4] * inner[i] + outer[i]));
};

/**
 * Slots of all parts from back to front, the nested ones where their slot is. In Cocos Creator all that stands in a slot is
 * drawn in the blend mode of that one, `around`.
 */
function planSlots(part, ofCocos, around, out = []) {
  orderAt(part.armature, null, 0).forEach(at => {
    const slot = part.armature.slots[at],
      blend = around ?? slot.blend;
    out.push({ part, at, slot, blend, name: part.prefix + slot.name });
    part.children
      .filter(c => c.parent.slot === at)
      .forEach(c => planSlots(c, ofCocos, ofCocos ? blend : undefined, out));
  });
  return out;
}

/** Attachment names by display index; the same in every skin, so that a skin changes the picture and not the name. */
function nameDisplays(part, regions, note) {
  part.names = part.armature.slots.map(slot => {
    const lists = part.armature.skins.map(s => s.displays.get(slot.name) ?? []),
      names = [],
      used = new Set();
    for (let i = 0; i < Math.max(0, ...lists.map(l => l.length)); i++) {
      const drawn = lists.map(l => l[i]).filter(x => x && (x.type === 'image' || x.type === 'mesh')),
        d = drawn.find(x => regions.has(x.path));
      if (!d) {
        // Egret 5 showed nothing for a picture that the sheet does not have.
        if (drawn.length)
          note(
            'lost',
            say(
              `The atlas has no picture ${drawn[0].path} (slot ${slot.name}, display ${i}). Nothing is shown there.`,
              `图集里没有图片 ${drawn[0].path}（插槽 ${slot.name} 第 ${i} 个），这里什么都不显示`
            )
          );
        names.push(null);
        continue;
      }
      let name = d.name || d.path;
      for (let n = 2; used.has(name); n++) name = `${d.name}#${n}`;
      used.add(name);
      names.push(name);
    }
    return names;
  });
}

/** The point in pixels that a picture hangs by, from the corner of its frame. */
const pinOf = ({ pin, pivot }, frame) => pin ?? [pivot[0] * frame.width, pivot[1] * frame.height];

/** The part of a picture that its sheet holds, from the upper left corner of the whole: clear edges are often cut off. */
const packedOf = ({ offsetX, offsetY, width, height, originalHeight }) => [
  offsetX,
  originalHeight - offsetY - height,
  width,
  height
];
/** The corners of what a display shows of its picture, clockwise from the upper left one, before its slot moves it. */
function cornersOf(display, region) {
  const pin = pinOf(display, region.frame),
    [left, top, width, height] = packedOf(region),
    [x, y] = [left - pin[0] - region.frame.x, top - pin[1] - region.frame.y];
  return [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height]
  ].map(p => apply(display.matrix, ...p));
}
/**
 * The points of a picture on a surface, y down, as they lie on the bone below: a mesh goes point by point, a plain
 * picture as one piece. `null` for what is neither, or goes with bones of its own.
 */
function bentPoints(part, display, region, bone, sheets, offsets = null) {
  if (display.type === 'mesh' && !display.influences && display.vertices)
    return meshPoints(display, null, sheets[bone], offsets);
  if (display.type !== 'image' || !region) return null;
  const matrix = under(sheets[bone], ...display.matrix.slice(4));
  return cornersOf(display, region).flatMap(p => apply(matrix, ...p));
}
function pictureMesh(path, corners, region) {
  const [left, top, across, down] = packedOf(region),
    { originalWidth: width, originalHeight: height } = region,
    [l, t, r, b] = [left / width, top / height, (left + across) / width, (top + down) / height].map(v => round(v, 6));
  return {
    type: 'mesh',
    path,
    uvs: [l, t, r, t, r, b, l, b],
    triangles: [0, 1, 2, 2, 3, 0],
    vertices: corners.flatMap(p => [round(p[0]), round(-p[1])]),
    hull: 4,
    width,
    height
  };
}

function attachmentOf(part, display, regions, regionName, slot, note) {
  const region = regions.get(display.path);
  if (!region) {
    note(
      'lost',
      say(
        `The atlas has no picture ${display.path} for the display ${display.name}.`,
        `图集里没有图片 ${display.path}，显示对象 ${display.name} 没有转`
      )
    );
    return null;
  }
  // `frame` is the box the old pivots count from; the picture may reach beyond it.
  const { originalWidth: width, originalHeight: height, frame } = region,
    D = display.matrix,
    bent = part.armature.bones[slot.bone].grid
      ? bentPoints(part, display, region, slot.bone, sheetsOf(part.armature.bones))
      : null;
  if (display.type === 'image' && bent)
    return pictureMesh(
      regionName,
      [0, 2, 4, 6].map(k => bent.slice(k, k + 2)),
      region
    );
  if (display.type === 'image') {
    const t = { r: Math.atan2(D[1], D[0]), q: Math.atan2(-D[2], D[3]) },
      flipped = D[0] * D[3] - D[1] * D[2] < 0;
    const pin = pinOf(display, frame),
      box = [-pin[0] - frame.x, -pin[1] - frame.y];
    // A slanted picture is no rectangle any more: four corners say it exactly.
    if (Math.abs(wrapAngle(t.q - t.r)) > 1e-6 && Math.abs(Math.abs(wrapAngle(t.q - t.r)) - Math.PI) > 1e-6)
      return pictureMesh(regionName, cornersOf(display, region), region);
    const middle = apply(D, box[0] + width / 2, box[1] + height / 2);
    const out = {
      type: 'region',
      path: regionName,
      x: round(middle[0]),
      y: round(-middle[1]),
      rotation: round(-t.r * DEG),
      width,
      height
    };
    const sx = Math.hypot(D[0], D[1]),
      sy = Math.hypot(D[2], D[3]) * (flipped ? -1 : 1);
    if (Math.abs(sx - 1) > EPS) out.scaleX = round(sx, 5);
    if (Math.abs(sy - 1) > EPS) out.scaleY = round(sy, 5);
    return out;
  }
  const mesh = display;
  const trimmed = packedOf(region);
  const out = {
    type: 'mesh',
    path: regionName,
    // The old runtime spread a mesh over the packed part of a trimmed picture, Egret Bones over the whole picture.
    uvs: mesh.uvs.map((v, i) => round((trimmed[i % 2] + v * trimmed[2 + (i % 2)]) / (i % 2 ? height : width), 6)),
    triangles: mesh.triangles,
    vertices: [],
    hull: 0,
    width,
    height
  };
  const at = i => [mesh.vertices[i * 2], mesh.vertices[i * 2 + 1]],
    count = mesh.influences?.length ?? mesh.vertices.length / 2;
  for (let i = 0; i < count; i++) {
    if (!mesh.influences) {
      const p = bent ? bent.slice(i * 2, i * 2 + 2) : apply(D, ...at(i));
      out.vertices.push(round(p[0]), round(-p[1]));
      continue;
    }
    out.vertices.push(mesh.influences[i].length);
    for (const w of mesh.influences[i]) {
      const q = mesh.loose ? at(w.pair) : apply(w.inverse, ...apply(mesh.slotPose, ...at(i)));
      out.vertices.push(part.base + part.full[w.bone], round(q[0]), round(-q[1]), round(w.weight, 5));
    }
  }
  return out;
}
/** Vertex offsets of a mesh in the numbers its attachment is written in: one pair a vertex, or one a bone it follows. */
function offsetsOf(mesh, values) {
  const out = [],
    turn = (m, x, y) => [m[0] * x + m[2] * y, m[1] * x + m[3] * y];
  for (let i = 0; i < values.length; i += 2) {
    if (mesh.loose) {
      out.push(values[i], -values[i + 1]);
      continue;
    }
    if (!mesh.influences) {
      const p = turn(mesh.matrix, values[i], values[i + 1]);
      out.push(p[0], -p[1]);
      continue;
    }
    const p = turn(mesh.slotPose, values[i], values[i + 1]);
    for (const w of mesh.influences[i / 2]) {
      const q = turn(w.inverse, ...p);
      out.push(q[0], -q[1]);
    }
  }
  return out;
}

// ---- Clips --------------------------------------------------------------------------------------------------------

/**
 * Fills channels by calling `read(frame)`, which gives a list of numbers, over the grid of the fitter; NaN is filled in
 * from both sides. A clip that `ends` keeps what a key at its very end says, and one that begins anew never shows it.
 */
function gather(frames, count, read, { turning = () => false, ends = false } = {}) {
  const list = Array.from({ length: count }, () => new Channel(frames));
  const last = new Float64Array(count);
  const keep = (values, write) =>
    values.forEach((v, i) => {
      if (v === v) {
        if (turning(i) && write.started) v = last[i] + wrapAngle((v - last[i]) / DEG) * DEG;
        last[i] = v;
      }
      write(list[i], v);
    });
  const at = u => Object.assign((c, v) => (c.at[u] = v), { started: u > 0 });
  const before = k => Object.assign((c, v) => (c.before[k] = v), { started: true });
  for (let u = 0; u < frames * SUB; u++) {
    if (u && u % SUB === 0) keep(read(u / SUB - 1e-7), before(u / SUB));
    keep(read(u / SUB + (u % SUB ? 0 : 1e-7)), at(u));
  }
  keep(read(frames - 1e-7), before(frames));
  for (const c of list) fillGaps(c);
  const over = [];
  if (ends)
    keep(
      read(frames),
      Object.assign((c, v) => over.push(v), { started: true })
    );
  list.forEach((c, i) => {
    c.at[frames * SUB] = Math.abs(over[i] - c.before[frames]) > 1e-4 ? over[i] : c.before[frames];
    c.before[0] = c.at[0];
  });
  return list;
}

/** Straight lines over the steps at which a channel has no number. */
function fillGaps(c) {
  const last = c.at.length - 1,
    known = u => (u === last ? c.before[c.frames] : c.at[u]);
  for (let u = 0; u <= last; u++) {
    if (known(u) === known(u)) continue;
    let a = u - 1,
      b = u + 1;
    while (b <= last && known(b) !== known(b)) b++;
    const from = a >= 0 ? known(a) : b <= last ? known(b) : 0,
      to = b <= last ? known(b) : from;
    for (let k = u; k < b; k++) {
      const v = from + ((to - from) * (k - a)) / (b - a);
      if (k < last) c.at[k] = v;
      if (k % SUB === 0 && k > 0) c.before[k / SUB] = v;
    }
    u = b;
  }
  for (let k = 1; k <= c.frames; k++)
    if (c.before[k] !== c.before[k]) c.before[k] = k < c.frames ? c.at[k * SUB] : c.at[last - 1];
}

/** A key of a bent mesh as the file has it: only the numbers from the first to the last that is not 0. */
function deformKey({ f, values, curve }, time) {
  const all = values.map(v => round(v, 3)),
    key = { time: time(f) },
    from = all.findIndex(v => v);
  if (from >= 0) {
    let to = all.length;
    while (!all[to - 1]) to--;
    if (from) key.offset = from;
    key.vertices = all.slice(from, to);
  }
  if (curve)
    key.curve =
      typeof curve === 'string' ? curve : [time(curve[0]), round(curve[1], 5), time(curve[2]), round(curve[3], 5)];
  return key;
}

/** Works a clip that bends a surface into the points of the pictures on it. */
function bakeSurfaces(ctx, part, clip, { time, put }) {
  const { armature } = part,
    { bones } = armature,
    frames = clip.duration;
  armature.slots.forEach((slot, at) => {
    if (!bones[slot.bone]?.grid) return;
    // The surfaces below the picture, one on the other, with the keys that each has.
    const below = [];
    for (let i = slot.bone; bones[i]?.grid; i = bones[i].parent) below.push(clip.bends.get(i) ?? []);
    for (const skin of armature.skins)
      (skin.displays.get(slot.name) ?? []).forEach((d, i, list) => {
        const name = part.names[at][i],
          display = d && resolveShare(d, list),
          region = display && ctx.regions.get(display.path);
        if (!name || !region) return;
        const own = clip.deforms.find(
            x => x.slot === at && x.display === display.name && (x.skin || 'default') === skin.name
          ),
          rows = own ? [...below, own.keys] : below;
        const pointsAt = f =>
            bentPoints(
              part,
              display,
              region,
              slot.bone,
              sheetsOf(bones, bendsAt(clip, f)),
              own && deformAt(clip, at, display.name, f, display.vertices.length / 2, skin.name)
            ),
          rest = bentPoints(part, display, region, slot.bone, sheetsOf(bones));
        if (!rest || !rows.some(keys => keys.length)) return;
        const channels = gather(
          frames,
          rest.length,
          f => pointsAt(f).map((v, k) => (k % 2 ? rest[k] - v : v - rest[k])),
          {
            ends: clip.playTimes !== 0
          }
        );
        if (channels.every(c => c.spread(0) < 1e-3)) return;
        const keys = rows.flat(),
          hints = new Map(keys.map(k => [k.f, handles(k.ease)]).filter(([, h]) => h));
        put(
          skin.name,
          at,
          name,
          fitPoints(channels, ctx.tolerance, { anchors: keys.map(k => k.f), hints }).map(k => deformKey(k, time))
        );
      });
  });
}

function convertClip(ctx, part, clip) {
  const { note, tolerance, duration: seconds } = ctx,
    frames = clip.duration,
    ends = clip.playTimes !== 0;
  const time = f => round(seconds(clip, f), 6);
  const out = {},
    bones = {},
    slots = {};
  const curveOf = (curve, scale, base) =>
    typeof curve === 'string'
      ? curve
      : [
          round(seconds(clip, curve[0]), 6),
          round(curve[1] * scale + base),
          round(seconds(clip, curve[2]), 6),
          round(curve[3] * scale + base)
        ];

  // Bones: only what differs from the resting pose gets keys.
  const count = part.nodes.length;
  const numbers = gather(frames, count * 6, f => nodeLocals(part, clip, f).flat(), {
    turning: i => i % 6 === 2 || i % 6 === 3,
    ends
  });
  part.nodes.forEach((node, n) => {
    const row = {};
    for (let c = 0; c < 6; c++) {
      const channel = numbers[n * 6 + c],
        rest = part.rest[n][c],
        size = c > 3;
      if ((c === 2 || c === 3) && !node.authored) {
        // Whole turns of the first key do not matter. Those that an artist gave say which way a fade goes.
        const off = Math.round((channel.at[0] - rest) / 360) * 360;
        if (off) [channel.at, channel.before].forEach(a => a.forEach((v, i) => (a[i] = v - off)));
      }
      // The tolerance is meant in pixels, at the far end of what hangs on the bone.
      const tol = c < 2 ? tolerance : size ? tolerance / part.reach[n] : (tolerance / part.reach[n]) * DEG;
      if (channel.spread(rest) <= tol * 0.1) continue;
      const anchors =
        node.authored || (node.kind !== 'held' && !part.solved.has(node.bone) && !part.onSurface[node.bone])
          ? anchorsOf(part, clip, node, c)
          : null;
      const base = size ? 0 : -rest,
        scale = size ? 1 / (rest || 1) : 1,
        digits = size ? 5 : 4;
      const keys = fitChannel(channel, tol, { anchors, hints: anchors && hintsOf(part, clip, node, c) });
      row[TIMELINES[c]] = tidy(keys, tol).map(k => ({
        time: time(k.f),
        value: round(k.v * scale + base, digits),
        ...(k.curve ? { curve: curveOf(k.curve, scale, base) } : {})
      }));
    }
    if (Object.keys(row).length) bones[node.name] = row;
  });

  // Slots: which picture, its colour, and the colour added on top. Lines with an offset turn pictures between frames.
  const attachments = {},
    between = [...clip.slots.values()].flatMap(row => (row.show ?? []).map(k => k.f)).filter(f => !Number.isInteger(f)),
    moments = [...new Set([...Array(frames).keys(), ...between.filter(f => f < frames)])].sort((a, b) => a - b);
  for (const s of ctx.slots) {
    const own = s.part === part,
      inside = !own && isInside(s.part, part);
    if (!own && !inside) continue;
    const state = f => slotState(ctx, s, part, clip, f);
    const steps = [];
    let any = false;
    for (const k of moments) {
      const now = state(k + 1e-7);
      any ||= now.color !== s.rest.color && now.color.some((v, i) => Math.abs(v - s.rest.color[i]) > 1e-9);
      if (!steps.length || steps.at(-1).name !== now.attachment) steps.push({ f: k, name: now.attachment });
    }
    // Effects often take their pictures away at the very end, which counts for a clip that is told to play once as well.
    const over = state(frames);
    if (over.attachment !== steps.at(-1).name) steps.push({ f: frames, name: over.attachment });
    any ||= ends && over.color.some((v, i) => Math.abs(v - s.rest.color[i]) > 1e-9);
    const row = {};
    if (own ? clip.slots.get(s.at)?.show || steps.length > 1 : steps.length > 1 || steps[0].name !== s.rest.attachment)
      row.attachment = steps.map(k => ({ time: time(k.f), name: k.name }));
    if (!any)
      for (let k = 0; k < frames && !any; k++)
        any = state(k + 0.5).color.some((v, i) => Math.abs(v - s.rest.color[i]) > 1e-9);
    if (any) {
      const [r, g, b, a, strength, fr, fg, fb] = gather(
        frames,
        8,
        f => {
          const c = splitColor(state(f).color);
          return [...c.light, c.alpha, c.most * c.alpha, ...c.hue];
        },
        { ends }
      );
      const marks = colorAnchors(s, part, clip),
        rest = splitColor(s.rest.color),
        tol = 0.004;
      const rgb = colorKeys([r, g, b], marks, tol, clip);
      if (rgb.some(k => k.v.some((v, i) => Math.abs(v - rest.light[i]) > tol / 2)))
        row.rgb = rgb.map(k => ({ time: time(k.f), color: hex(k.v), ...(k.curve ? { curve: k.curve } : {}) }));
      if (a.spread(rest.alpha) > tol / 2)
        row.alpha = tidy(fitChannel(a, tol, { anchors: marks }), tol).map(k => ({
          time: time(k.f),
          value: round(k.v, 4),
          ...(k.curve ? { curve: curveOf(k.curve, 1, 0) } : {})
        }));
      if (s.flash && strength.spread(0) > 1e-6) {
        const glow = {},
          lit = k => {
            for (let u = k * SUB; u < (k + 1) * SUB; u++) if (strength.at[u] > 1e-6) return true;
            return false;
          };
        // The slot shows only while there is something to add: at rest it costs nothing.
        const show = [];
        for (let k = 0; k < frames; k++) {
          const name = lit(k) ? (steps.filter(x => x.f <= k).at(-1)?.name ?? null) : null;
          if (!show.length || show.at(-1).name !== name) show.push({ time: time(k), name });
        }
        const left = strength.at[frames * SUB] > 1e-6 ? steps.at(-1).name : null,
          jumps = strength.jumps(frames * SUB, 1e-4) || steps.at(-1).f === frames;
        if (show.at(-1).name !== left && (ends || jumps)) show.push({ time: time(frames), name: left });
        glow.attachment = show;
        // The colour stays, its strength moves: added light then changes as evenly as the old offsets did.
        const hue = colorKeys([fr, fg, fb], marks, tol, clip);
        glow.rgb = (
          hue.length > 1 && hue.every(k => k.v.every((v, i) => Math.abs(v - hue[0].v[i]) < 1e-4))
            ? hue.slice(0, 1)
            : hue
        ).map(k => ({ time: time(k.f), color: hex(k.v), ...(k.curve ? { curve: k.curve } : {}) }));
        glow.alpha = tidy(fitChannel(strength, 0.002, { anchors: marks }), 0.002).map(k => ({
          time: time(k.f),
          value: round(k.v, 4),
          ...(k.curve ? { curve: curveOf(k.curve, 1, 0) } : {})
        }));
        slots[s.name + FLASH] = glow;
      }
    }
    if (Object.keys(row).length) slots[s.name] = row;
  }

  // Pictures on a surface, which bend with it.
  const put = (skin, at, name, track) => {
    const slot = part.prefix + part.armature.slots[at].name,
      rows = (attachments[skin] ??= {});
    (rows[slot] ??= {})[name] = { deform: track };
    if (ctx.slots.find(s => s.part === part && s.at === at)?.flash)
      (rows[slot + FLASH] ??= {})[name] = { deform: track };
  };
  bakeSurfaces(ctx, part, clip, { time, put });

  // Meshes that are bent by hand.
  for (const d of clip.deforms) {
    const slot = part.armature.slots[d.slot],
      skin = part.armature.skins.find(k => k.name === (d.skin || 'default')) ?? part.armature.skins[0];
    const list = skin.displays.get(slot.name) ?? [],
      index = list.findIndex(x => x?.type === 'mesh' && x.name === d.display);
    if (index < 0) {
      note(
        'lost',
        say(
          `The clip ${clip.name} bends a mesh ${d.display} that is not there.`,
          `动画 ${clip.name} 里网格 ${d.display} 的自由变形找不到对应的网格`
        )
      );
      continue;
    }
    const mesh = resolveShare(list[index], list),
      size = mesh.vertices.length / 2,
      name = part.names[d.slot][index];
    if (name === null) continue; // the sheet lacks its picture
    if (part.armature.bones[slot.bone]?.grid && !mesh.influences) continue; // done with its surface
    const vectors = d.keys.map(k => spread(k.v, size));
    if (vectors.every(v => v.every(x => !x))) continue;
    const keys = [],
      last = d.keys.at(-1),
      // In a clip that runs in a loop the last key may go back to the first.
      first = clip.playTimes === 0 && last.n > 0 && last.ease ? vectors[0] : null;
    d.keys.forEach((k, i) => {
      const next = vectors[i + 1] ?? first;
      const change = next ? Math.max(...next.map((v, j) => Math.abs(v - vectors[i][j]))) : 0;
      const key = (f, share, more) =>
        keys.push({ f, values: share ? vectors[i].map((v, j) => v + (next[j] - v) * share) : vectors[i], ...more });
      if (!next || !change || !k.n) return key(k.f, 0, k.n && next && !k.ease ? { curve: 'stepped' } : {});
      if (!k.ease) return key(k.f, 0, { curve: 'stepped' });
      const [ease] = gather(k.n, 1, f => [k.ease.at(Math.min(1, f / k.n))]);
      const hint = handles(k.ease),
        part2 = fitChannel(ease, Math.min(0.5, tolerance / change), {
          anchors: [],
          hints: hint ? new Map([[0, hint]]) : null
        });
      part2.slice(0, -1).forEach((q, j) => {
        const to = part2[j + 1],
          span = to.v - q.v;
        // Between two deform keys one number runs from 0 to 1 for all vertices.
        const curve =
          Array.isArray(q.curve) && Math.abs(span) > 1e-9
            ? { curve: [k.f + q.curve[0], (q.curve[1] - q.v) / span, k.f + q.curve[2], (q.curve[3] - q.v) / span] }
            : {};
        key(k.f + q.f, q.v, curve);
      });
    });
    if (keys.at(-1).f < frames && clip.playTimes === 0) keys.push({ f: frames, values: first ?? vectors.at(-1) });
    put(
      skin.name,
      d.slot,
      name,
      keys.map(k => deformKey({ ...k, values: offsetsOf(mesh, k.values) }, time))
    );
  }

  if (Object.keys(slots).length) out.slots = slots;
  if (Object.keys(bones).length) out.bones = bones;
  if (Object.keys(attachments).length) out.attachments = attachments;
  const turns = [...(clip.order ?? []), ...[...clip.slots.values()].flatMap(row => row.z ?? [])].map(k => k.f);
  if (turns.length) {
    const at = new Map(ctx.list.map((s, i) => [s, i])),
      keys = [];
    for (const f of [...new Set(turns)].sort((a, b) => a - b)) {
      const wanted = [];
      for (const i of orderAt(part.armature, clip, f)) wanted.push(...ctx.groups.get(part)[i]);
      // Slots of outer parts keep their places around this part's block.
      const block = ctx.groups.get(part).flat(),
        start = Math.min(...block.map(n => ctx.list.indexOf(n)));
      const offsets = wanted.map((name, i) => ({ slot: name, offset: start + i - at.get(name) })).filter(x => x.offset);
      keys.push({ time: time(f), ...(offsets.length ? { offsets } : {}) });
    }
    out.drawOrder = keys;
  }
  const marks = clip.events.map(e => ({ ...e, name: markOf(ctx, part, clip, e) })).filter(e => e.name);
  if (marks.length) {
    out.events = marks.map(e => ({
      time: time(e.frame),
      name: e.name,
      ...(e.ints?.length ? { int: Math.round(e.ints[0]) } : {}),
      ...(e.floats?.length ? { float: e.floats[0] } : {}),
      ...(e.strings?.length ? { string: e.strings[0] } : {})
    }));
    for (const e of marks) {
      ctx.events.set(e.name, {});
      if (e.kind === 'order') continue;
      if (e.bone || e.slot || e.ints?.length > 1 || e.floats?.length > 1 || e.strings?.length > 1)
        ctx.eventDetails.push({
          clip: part.prefix + clip.name,
          time: time(e.frame),
          name: e.name,
          ...(e.bone ? { bone: part.prefix + e.bone } : {}),
          ...(e.slot ? { slot: part.prefix + e.slot } : {}),
          ints: e.ints ?? [],
          floats: e.floats ?? [],
          strings: e.strings ?? []
        });
    }
  }
  // A clip lasts until its last key. Hold the root there if nothing else does.
  const end = time(frames);
  if (!reaches(out, end)) {
    const root = part.nodes[0].name,
      row = ((out.bones ??= {})[root] ??= {});
    const track = (row.rotate ??= [{ time: 0, value: 0 }]);
    track.push({ time: end, value: track.at(-1).value });
  }
  return out;
}
/**
 * Sounds and orders stand on the line of the marks, where an editor shows them and can move them, each under a name that
 * no mark has. What such a name means is said once, in `cues`. Gives null for what the old runtime let pass.
 */
function markOf(ctx, part, clip, e) {
  if (e.kind === 'mark') return e.name;
  if (e.kind === 'sound') {
    ctx.sounds.set(e.name, [...new Set([...(ctx.sounds.get(e.name) ?? []), part.prefix + clip.name])]);
    return cueNamed(ctx, 'sound:' + e.name, { sound: e.name });
  }
  const { prefix, armature, children } = part,
    at = armature.slots.findIndex(s => s.name === e.slot),
    bone = armature.bones.findIndex(b => b.name === e.bone);
  // An order on a bone or a slot is for what is nested there, any other for the figure itself.
  const inside = at >= 0 || bone >= 0,
    whom = inside
      ? children.filter(c => (at >= 0 ? c.parent.slot === at : armature.slots[c.parent.slot].bone === bone))
      : [part],
    heard = whom.filter(p => !e.name || clipOf(p, e.name));
  if (!heard.length) {
    ctx.note(
      'note',
      say(
        `The clip ${part.prefix + clip.name} asks for a clip ${e.name} that ${inside ? `nothing in ${at >= 0 ? e.slot : e.bone} has` : 'is not there'}. The old game showed nothing of it either.`,
        `动画 ${part.prefix + clip.name} 的帧上要跳到 ${e.name}，但${inside ? `${at >= 0 ? `插槽 ${e.slot}` : `骨骼 ${e.bone}`} 里没有带这个动画的嵌套骨架` : '没有这个动画'}：旧游戏里也不起作用，没有转`
      )
    );
    return null;
  }
  const into = inside ? [...new Set(heard.map(p => prefix + armature.slots[p.parent.slot].name))] : null,
    cue = orderCue(e, into);
  if (e.spelled)
    ctx.note(
      'near',
      say(
        `The clip ${part.prefix + clip.name} says ${e.spelled}. The last runtimes of Egret 5 did not carry out this way of writing it. src/kit/actor.ts does: take the mark out of the clip if the game looked right without.`,
        `动画 ${part.prefix + clip.name} 的帧动作写成 ${e.spelled}：白鹭 5 后来的播放器已经不理会这种写法，src/kit/actor.ts 会照字面执行；原游戏本来就没有这个动作的话，把这个标记删掉`
      )
    );
  return cueNamed(ctx, `${e.order}:${into ? into.join('+') + '/' : prefix}${e.name}`.replace(/:$/, ''), cue);
}
const orderCue = ({ order, name, from, times, fade }, into = null) => ({
  [order]: name || true,
  ...(into ? { in: into } : {}),
  ...(from ? { from } : {}),
  ...(times === undefined ? {} : { times }),
  ...(fade === undefined ? {} : { fade })
});
function cueNamed(ctx, name, cue) {
  for (let n = 1; ; n++) {
    const key = n > 1 ? `${name}#${n}` : name;
    if (ctx.marks.has(key)) continue;
    if (!ctx.cues.has(key)) ctx.cues.set(key, cue);
    if (JSON.stringify(ctx.cues.get(key)) === JSON.stringify(cue)) return key;
  }
}
const reaches = (o, end) =>
  Array.isArray(o)
    ? (o.at(-1)?.time ?? -1) >= end - 1e-6
    : !!o && typeof o === 'object' && Object.values(o).some(v => reaches(v, end));
const isInside = (part, outer) => {
  for (let p = part; p; p = p.parent?.part) if (p === outer) return true;
  return false;
};
const resolveShare = (d, list) =>
  d.share ? { ...list.find(x => x?.name === d.share), name: d.name, path: d.path } : d;

/** A run of keys with the same value needs only its ends. */
function tidy(keys, tolerance) {
  const flat = keys.every(k => Math.abs(k.v - keys[0].v) <= tolerance * 0.2 && !Array.isArray(k.curve));
  if (flat) return [{ f: 0, v: keys[0].v }];
  return keys.filter((k, i) => {
    const a = keys[i - 1],
      b = keys[i + 1];
    return !a || !b || a.curve || k.curve || Math.abs(a.v - k.v) > 1e-6 || Math.abs(b.v - k.v) > 1e-6;
  });
}
/** Three colour numbers share their keys. Each stretch is straight or, where that is not close enough, cut again. */
function colorKeys(channels, anchors, tolerance, clip) {
  const frames = channels[0].frames,
    at = new Set([0]);
  for (const c of channels) for (const k of fitChannel(c, tolerance, { anchors })) at.add(k.f);
  const marks = [...at].sort((a, b) => a - b),
    keys = [];
  const value = f => channels.map(c => (Number.isInteger(f * SUB) ? c.at[f * SUB] : c.before[Math.round(f)]));
  marks.forEach((f, i) => {
    const next = marks[i + 1],
      v = value(f),
      key = { f, v };
    if (next !== undefined && next - f > 0.01) {
      const to = Math.round(next * SUB),
        from = Math.round(f * SUB),
        end = channels.map(c => c.end(to));
      const still = channels.every((c, j) => {
        for (let u = from; u < to; u++) if (Math.abs(c.at[u] - v[j]) > tolerance) return false;
        return true;
      });
      if (still && channels.some((c, j) => Math.abs(c.at[to] - v[j]) > tolerance)) key.curve = 'stepped';
      else if (!still) {
        // Straight between its ends or bent: halve until straight is close enough.
        const worst = Math.max(
          ...channels.map((c, j) => {
            let e = 0;
            for (let u = from + 1; u < to; u++)
              e = Math.max(e, Math.abs(v[j] + ((end[j] - v[j]) * (u - from)) / (to - from) - c.at[u]));
            return e;
          })
        );
        if (worst > tolerance && to - from > 2) {
          keys.push(key);
          const pieces = Math.min(to - from, Math.ceil(Math.sqrt(worst / tolerance)) + 1);
          for (let p = 1; p < pieces; p++) {
            const u = from + Math.round(((to - from) * p) / pieces);
            keys.push({ f: u / SUB, v: channels.map(c => c.at[u]) });
          }
          return;
        }
      }
    }
    keys.push(key);
  });
  return keys.filter((k, i) => {
    const a = keys[i - 1],
      b = keys[i + 1],
      same = (p, q) => p.v.every((v, j) => Math.abs(v - q.v[j]) < 1e-6);
    return !a || !b || a.curve || k.curve || !same(a, k) || !same(b, k);
  });
}
function colorAnchors(s, part, clip) {
  const frames = new Set();
  // A nested slot takes the colour of every slot around it.
  for (let p = s.part, at = s.at; p; at = p.parent?.slot, p = p.parent?.part) {
    if (p !== part) continue;
    const row = clip.slots.get(at);
    for (const k of [...(row?.color ?? []), ...(row?.alpha ?? [])]) frames.add(k.f);
    for (let i = p.armature.slots[at].bone; i >= 0; i = p.armature.bones[i].parent)
      for (const k of clip.bones.get(i)?.alpha ?? []) frames.add(k.f);
    break;
  }
  return [...frames].filter(Number.isInteger);
}
/** Picture and colour of a slot while `part` plays `clip` and every other part rests. */
function slotState(ctx, s, part, clip, frame) {
  const look = (p, at) =>
      p === part ? lookOf(p.armature, clip, frame, at) : lookOf(p.armature, p.start, p.start ? 1e-7 : 0, at),
    own = look(s.part, s.at);
  let color = own.color,
    visible = true,
    within = true;
  for (let p = s.part; p.parent; p = p.parent.part) {
    const outer = look(p.parent.part, p.parent.slot);
    // In Cocos Creator what stands in a slot takes no more of its colour than how clear it is.
    color = mixColors(ctx.ofCocos ? [outer.color[0], 1, 1, 1, 0, 0, 0, 0] : outer.color, color);
    // A clip of something nested shows it, also where the slot around it shows something else at rest.
    within &&= p !== part;
    if (within && outer.show !== p.parent.show) visible = false;
  }
  // Egret 5 rubs a picture out with "erase". On a picture without see-through places that is the same as painting it black.
  if (s.blend === 'erase' && !ctx.ofCocos) color = [color[0], 0, 0, 0, color[4], 0, 0, 0];
  const name = visible && own.show >= 0 ? (s.part.names[s.at][own.show] ?? null) : null;
  return { attachment: name, color };
}

// ---- One armature -------------------------------------------------------------------------------------------------

export function convertArmature(data, armature, regions, { tolerance = 0.1, flash = true, ofCocos = false } = {}) {
  const notes = { lost: new Set(), near: new Set(), note: new Set() };
  const note = (kind, text) => notes[kind].add(text);
  const root = collectParts(data, armature, 'default', note),
    parts = [];
  eachPart(root, p => parts.push(p));
  // Every armature counts frames of its own length, a nested one too.
  const fps = new Map(parts.flatMap(p => p.armature.clips.map(c => [c, p.armature.fps]))),
    duration = (clip, f) => (f / fps.get(clip)) * clip.stretch;
  const ctx = {
    note,
    tolerance,
    ofCocos,
    duration,
    events: new Map(),
    eventDetails: [],
    parts,
    cues: new Map(),
    sounds: new Map()
  };
  ctx.marks = new Set(
    parts.flatMap(p => p.armature.clips.flatMap(c => c.events.filter(e => e.kind === 'mark').map(e => e.name)))
  );

  // Bones, with the resting pose of the old skeleton as the setup pose.
  const bones = [];
  for (const part of parts) {
    part.armature.problems.forEach(p => note('lost', p));
    part.signs = part.armature.bones.map(b => [b.bind.sx < 0 ? -1 : 1, b.bind.sy < 0 ? -1 : 1]);
    planBones(part);
    nameDisplays(part, regions, note);
    // Egret Bones has one bone that hangs on nothing. Where the old skeleton had several, one more holds them all.
    if (!part.parent && part.nodes.filter(n => n.up === null).length > 1) {
      let name = 'root';
      while (part.nodes.some(n => n.name === name)) name += '.0';
      bones.push({ name });
    }
    const trunk = bones[0]?.name ?? null;
    part.base = bones.length;
    // A size of nothing could not be multiplied back: then the pose it was drawn in has to do.
    part.start = startOf(part);
    if (part.start && nodeLocals(part, part.start, 1e-7).some(v => Math.abs(v[4]) < 1e-3 || Math.abs(v[5]) < 1e-3))
      part.start = null;
    part.rest = nodeLocals(part, part.start, part.start ? 1e-7 : 0).map(row =>
      row.map((v, c) => (v === v ? v : c > 3 ? 1 : 0))
    );
    const outer = part.parent?.part,
      hang = outer ? outer.nodes[part.hold ?? outer.full[outer.armature.slots[part.parent.slot].bone]].name : trunk;
    part.nodes.forEach((n, i) => {
      const bone = { name: n.name },
        up = n.up === null ? hang : part.nodes[n.up].name,
        rest = part.rest[i];
      if (up !== null) bone.parent = up;
      if (n.length) bone.length = n.length;
      FIELDS.forEach((f, c) => {
        const v = round(rest[c], c > 3 ? 5 : 4);
        if (v !== (c > 3 ? 1 : 0)) bone[f] = v;
      });
      bones.push(bone);
    });
    if (part.split.some(Boolean))
      note(
        'note',
        say(
          `These bones became two each, for some of their children do not grow with them: the one of the old name moves and turns, the one with ${SIZE} grows. ${listOf(part.split.flatMap((s, i) => (s ? [part.armature.bones[i].name] : [])))}`,
          `骨骼 ${part.split.flatMap((s, i) => (s ? [part.armature.bones[i].name] : [])).join('、')} 拆成了两根：原名的管位置和转动，加 ${SIZE} 的管大小（旧数据里有子骨骼不跟着变大小）`
        )
      );
    const { ik, paths, bones: old } = part.armature,
      namesOf = list => [...new Set(list)].filter(i => i >= 0).map(i => old[i].name),
      baked = namesOf(ik.flatMap(c => [c.bone, c.root]));
    if (baked.length)
      note(
        'near',
        say(
          `The IK constraints ${listOf(part.armature.ik.map(c => c.name))} are worked into the keys of ${listOf(baked)}. They play the same, but a limb does not follow by itself when its end is moved in the editor.`,
          `IK 约束 ${part.armature.ik.map(c => c.name).join('、')} 已经算进骨骼 ${baked.join('、')} 的关键帧：播放一样，但在编辑器里改了髋部或脚的目标点，腿不会自动跟着算`
        )
      );
    if (paths.length)
      note(
        'near',
        say(
          `The path constraints ${listOf(paths.map(c => c.name))} are worked into the keys of ${listOf(namesOf(paths.flatMap(c => c.bones)))}. They play the same, but these bones do not follow by themselves when the path is changed in the editor.`,
          `路径约束 ${paths.map(c => c.name).join('、')} 已经算进骨骼 ${namesOf(paths.flatMap(c => c.bones)).join('、')} 的关键帧：播放一样，但在编辑器里改了路径，这些骨骼不会自动跟着算`
        )
      );
    // What the old player could not work out was never seen; it comes out as it was drawn.
    const lost = paths
      .filter(
        c => (c.path.closed && c.path.even) || !c.path.influences || (c.turn === 'chainscale' && c.gaps === 'percent')
      )
      .map(c => c.name);
    if (lost.length)
      note(
        'near',
        say(
          `The runtime of Egret 5 lost the bones on the path of ${listOf(lost)}, for it reads only half of a path whose points no bone pulls, cannot close one with an even pace, and stretches a chain with gaps in percent beyond all bounds. Here they go along the whole path.`,
          `路径约束 ${lost.join('、')} 在白鹭 5 的播放器里会算丢骨骼：没有绑定骨骼的路径它只读一半的点，匀速的闭合路径它接不上口，间距按百分比的缩放链它会拉到无限远。这里按整条路径算`
        )
      );
    const sheets = old.filter(b => b.grid).map(b => b.name);
    if (sheets.length)
      note(
        'near',
        say(
          `The surfaces ${listOf(sheets)} are worked into what lies on them: pictures became meshes that bend with keys, bones have keys of their own. It plays the same; in the editor each of them is bent by itself, for there is no surface any more.`,
          `曲面 ${sheets.join('、')} 已经算进挂在上面的东西：图片变成带变形关键帧的网格，骨骼有了自己的关键帧。播放一样；编辑器里没有曲面了，要改就逐个改这些网格`
        )
      );
    const pulled = part.armature.skins
      .flatMap(skin => [...skin.displays.values()].flat())
      .filter(d => d?.type === 'mesh' && d.influences?.some(list => list.some(w => old[w.bone]?.grid)))
      .map(d => d.name);
    if (pulled.length)
      note(
        'near',
        say(
          `The meshes ${listOf(pulled)} hang on a surface by weights. They go with the bone below it and do not bend.`,
          `网格 ${pulled.join('、')} 用权重绑在曲面上：它们跟着曲面所在的骨骼走，不随曲面弯曲`
        )
      );
    const alone = part.armature.bones.filter(b => !b.moves).map(b => b.name);
    if (alone.length)
      note(
        'near',
        say(
          `${listOf(alone)} did not move with the bone above. What undoes that is worked into the keys: they play the same, and need new keys once that bone moves otherwise.`,
          `骨骼 ${alone.join('、')} 旧数据里不跟父骨骼移动（inheritTranslation=false），反向的位移已经算进关键帧：播放一样，改了父骨骼的动作要重新调这根骨骼`
        )
      );
    const still = part.armature.bones.filter(b => !b.turns).map(b => b.name);
    if (still.length)
      note(
        'near',
        say(
          `${listOf(still)} did not turn with the bone above. What undoes that is worked into the keys: they play the same, and need new keys once that bone turns otherwise.`,
          `骨骼 ${still.join('、')} 旧数据里不跟父骨骼转（inheritRotation=false），反向的转动已经算进关键帧：播放一样，改了父骨骼的转动要重新调这根骨骼`
        )
      );
  }

  const named = parts.flatMap(p => p.names.flat()),
    isPicture = d => d?.type === 'image' || d?.type === 'mesh';
  if (
    named.every(n => n === null) &&
    parts.some(p => p.armature.skins.some(s => [...s.displays.values()].flat().some(isPicture)))
  )
    throw Error(
      say(
        `The atlas has none of the pictures of the armature ${armature.name}. Is this its atlas?`,
        `图集里没有骨架 ${armature.name} 要用的任何一张图片：是不是配错了 _tex.json？`
      )
    );

  // Slots, with one more on top of every slot that is ever lit up.
  const slots = (ctx.slots = planSlots(root, ofCocos)),
    blends = ofCocos ? BLENDS_OF_COCOS : BLENDS;
  for (const s of slots) {
    const node = s.part.nodes[s.part.full[s.slot.bone]];
    s.bone = node.name;
    s.rest = slotState(ctx, s, null, null, 0);
    s.flash =
      flash &&
      parts.some(p =>
        p.armature.clips.some(clip => {
          for (let q = s.part, at = s.at; q; at = q.parent?.slot, q = q.parent?.part)
            if (q === p && clip.slots.get(at)?.color?.some(k => k.v[5] > 0 || k.v[6] > 0 || k.v[7] > 0)) return true;
          return false;
        })
      );
    if (!blends[s.blend])
      note(
        s.blend === 'erase' ? 'near' : 'note',
        s.blend === 'erase'
          ? say(
              `The slot ${s.name} took its shape out of the picture. It is drawn black instead, which looks the same on a stage that nothing shows through, and differs in a texture, a filter or a mask.`,
              `插槽 ${s.name} 的“擦除”混合换成了涂黑：直接画在不透明的画面上看起来一样；旧游戏若把这个骨架画进离屏贴图、滤镜或遮罩里，要另外处理`
            )
          : say(
              `The old engine never had the blend mode ${s.blend} of the slot ${s.name}. It is drawn as usual.`,
              `插槽 ${s.name} 的混合模式 ${s.blend} 旧引擎本来就不支持，按普通显示`
            )
      );
    if (/^(?:multiply|screen)$/.test(blends[s.blend]))
      note(
        'near',
        say(
          `The slot ${s.name} has the blend mode ${blends[s.blend]}. Where its picture is half clear, it was lighter in the original, which takes no heed of that in this mode.`,
          `插槽 ${s.name} 用的是${blends[s.blend] === 'screen' ? '滤色' : '正片叠底'}混合：图片半透明的地方原作会更亮一些，因为它在这种混合下不看透明度`
        )
      );
    if (s.slot.color.slice(4).some(v => v))
      note(
        'near',
        say(
          `The slot ${s.name} has an added colour at rest. Only what multiplies its colour came over.`,
          `插槽 ${s.name} 静止时就有加色偏移，只转了乘色部分`
        )
      );
  }
  ctx.regions = regions;
  for (const part of [...parts].reverse()) measureReach(ctx, part);
  if (
    !flash &&
    slots.some(s =>
      s.part.armature.clips.some(c =>
        [...c.slots.values()].some(r => r.color?.some(k => k.v.slice(5).some(v => v > 0)))
      )
    )
  )
    note(
      'lost',
      say('Added colours, as in a flash when hit, were left out as asked.', '受击发亮（颜色偏移）按要求没有转')
    );
  const list = (ctx.list = slots.flatMap(s => (s.flash ? [s.name, s.name + FLASH] : [s.name])));
  ctx.groups = new Map(
    parts.map(p => [
      p,
      p.armature.slots.map((_, at) =>
        slots.filter(s => covers(s, p, at)).flatMap(s => (s.flash ? [s.name, s.name + FLASH] : [s.name]))
      )
    ])
  );
  const slotRows = slots.flatMap(s => {
    const c = splitColor(s.rest.color),
      color = hex([...c.light, c.alpha]);
    const row = {
      name: s.name,
      bone: s.bone,
      attachment: s.rest.attachment,
      ...((blends[s.blend] ?? 'normal') === 'normal' ? {} : { blend: blends[s.blend] }),
      ...(color !== 'ffffffff' ? { color } : {})
    };
    // Black light adds nothing, so the picture may stay pinned in this slot.
    return s.flash
      ? [row, { name: s.name + FLASH, bone: s.bone, attachment: null, blend: 'additive', color: '000000ff' }]
      : [row];
  });

  // Pictures and meshes, skin by skin.
  const skins = [],
    glowing = new Set();
  const skinNames = [...new Set(parts.flatMap(p => p.armature.skins.map(k => k.name)))].sort(
    (a, b) => (b === 'default') - (a === 'default')
  );
  for (const name of skinNames) {
    const attachments = {};
    for (const s of slots) {
      const lists = s.part.armature.skins.find(k => k.name === name)?.displays.get(s.slot.name);
      (lists ?? []).forEach((d, i) => {
        if (!d || (d.type !== 'image' && d.type !== 'mesh')) return;
        const display = resolveShare(d, lists),
          key = s.part.names[s.at][i];
        if (key === null) return;
        const made = attachmentOf(s.part, display, regions, display.path, s.slot, note);
        if (!made) return;
        if (made.path === key) delete made.path;
        (attachments[s.name] ??= {})[key] = made;
        if (s.flash) {
          glowing.add(display.path);
          (attachments[s.name + FLASH] ??= {})[key] = { ...made, path: display.path + FLASH };
        }
      });
    }
    skins.push({ name, attachments });
  }

  // Clips. A nested armature runs by its own clock, so its clips stand beside the others under its slot's name.
  const animations = {},
    clips = {};
  for (const part of parts)
    for (const clip of part.armature.clips) {
      const name = part.prefix + clip.name;
      animations[name] = convertClip(ctx, part, clip);
      // Marks further on decide what comes first when the clip begins anew, even one that did nothing and was left out.
      const late = clip.events.some(e => e.frame > 0) && !animations[name].events?.some(e => e.time > 0);
      clips[name] = { plays: clip.playTimes, ...(clip.fadeIn ? { fade: clip.fadeIn } : {}), ...(late ? { late } : {}) };
      if (part.parent && (clip.slots.size || clip.deforms.length || clip.order))
        note(
          'near',
          say(
            `The clip ${name} of a nested armature changes pictures, colours or shapes besides its bones. src/kit/actor.ts plays all of it, except that a slot with colours of its own does not flash or fade with the armature around it; wing.slot2d moves the bones alone.`,
            `嵌套骨架的动画 ${name} 除了骨骼还动了图片、颜色或变形：src/kit/actor.ts 都会动，但自己变色的插槽收不到外层的发亮和淡出；wing.slot2d 叠加播放时只有骨骼会动`
          )
        );
    }
  const rootsOf = p => p.nodes.filter(n => n.up === null).map(n => n.name);
  const layers = parts
    .filter(p => p.parent && startOf(p))
    .map(p => ({ clip: p.prefix + startOf(p).name, bones: rootsOf(p) }));
  if (layers.length)
    note(
      'note',
      say(
        `The nested armatures ${listOf(parts.filter(p => p.parent).map(p => p.prefix.slice(0, -1)))} are part of the outer one now. They kept time by themselves: src/kit/actor.ts plays them so, and with wing.slot2d it takes wing.setAnimationLayers(actor, ${JSON.stringify(layers.map(l => ({ animation: l.clip, mask: l.bones, loop: true })))}).`,
        `嵌套骨架 ${parts
          .filter(p => p.parent)
          .map(p => p.prefix.slice(0, -1))
          .join(
            '、'
          )} 并进了外层。它原来自己走时间：src/kit/actor.ts 会自动这样播；用 wing.slot2d 时要加叠加层 wing.setAnimationLayers(角色, ${JSON.stringify(layers.map(l => ({ animation: l.clip, mask: l.bones, loop: true })))})`
      )
    );
  if (ctx.sounds.size) {
    const list = [...ctx.sounds].map(([sound, where]) => `${sound} (${listOf(where)})`);
    note(
      'near',
      say(
        `Sounds stand in the clips: ${listOf(list)}. One line in the scene plays them: cast.onSound(({ name }) => playSound(\`\${name}_mp3\`)), with the names that the sounds of the game have.`,
        `动画的帧上带声音：${list.join('、')}。在场景里写一行 cast.onSound(({ name }) => playSound(\`\${name}_mp3\`)) 就会放，名字按游戏里声音资源的叫法拼`
      )
    );
  }
  if (slots.some(s => s.flash))
    note(
      'note',
      say(
        `Above each slot that flashes stands one of the same name with ${FLASH}, which adds the light as a white shape. It is hidden at other times.`,
        `有颜色偏移（发亮）的插槽上面多了一个同名加 ${FLASH} 的插槽，用白色剪影叠加出亮光；平时不显示`
      )
    );
  if (
    parts.some(p =>
      p.armature.clips.some(c =>
        [...c.slots.values()].some(r => r.color?.some(k => k.v[5] < 0 || k.v[6] < 0 || k.v[7] < 0))
      )
    )
  )
    note(
      'near',
      say(
        'Colours that are taken away became a factor, which is the same only where the picture is brightest.',
        '负的颜色偏移（压暗）换成了乘色，只在最亮处一样'
      )
    );
  if (ctx.eventDetails.some(e => e.ints.length > 1 || e.floats.length > 1 || e.strings.length > 1))
    note(
      'near',
      say(
        'An event carries several numbers or texts, of which the format holds one each. All of them are in _wingBonesMeta.dragonBones.events, where src/kit/actor.ts finds them.',
        '有事件带了多个整数、小数或文字，骨骼格式每种只放得下一个；完整内容在 _wingBonesMeta.dragonBones.events，src/kit/actor.ts 会读'
      )
    );

  const box = armature.aabb ?? {};
  const skeleton =
    box.width > 0 && box.height > 0 && Number.isFinite(box.x) && Number.isFinite(box.y)
      ? {
          x: round(box.x, 2),
          y: round(-(box.y + box.height), 2),
          width: round(box.width, 2),
          height: round(box.height, 2),
          fps: armature.fps
        }
      : null;
  const document = {
    format: 'egret.bones/1',
    skeleton: skeleton ?? { x: 0, y: 0, width: 100, height: 100, fps: armature.fps },
    bones,
    slots: slotRows,
    skins,
    events: Object.fromEntries(ctx.events),
    animations
  };
  const info = {
    clips,
    displays: Object.fromEntries(
      slots
        .filter(s => s.part.names[s.at].length > 1 || s.rest.attachment === null)
        .map(s => [s.name, s.part.names[s.at]])
    ),
    ...(parts.some(p => p.split.some(Boolean))
      ? {
          sizes: Object.fromEntries(
            parts.flatMap(p =>
              p.split.flatMap((x, i) => (x ? [[p.nodes[p.bare[i]].name, p.nodes[p.full[i]].name]] : []))
            )
          )
        }
      : {}),
    ...(layers.length ? { layers } : {}),
    ...(parts.length > 1 ? { nested: parts.filter(p => p.parent).map(p => nestedPart(ctx, p, rootsOf(p))) } : {}),
    ...hitsOf(ctx),
    ...turnsOf(ctx),
    ...(ctx.cues.size ? { cues: Object.fromEntries(ctx.cues) } : {}),
    // Bones that keep their own direction, which kit/actor.ts honours under a layer or a nudge as well.
    ...(armature.bones.some(b => !b.turns) ? { upright: armature.bones.filter(b => !b.turns).map(b => b.name) } : {}),
    ...(ctx.eventDetails.length ? { events: ctx.eventDetails } : {}),
    ...(armature.start ? { start: armature.start } : {})
  };
  return { document, info, glowing, notes, parts, slots, ctx, fitted: !!skeleton };
}
/** What the actor needs to know of an armature that sat in a slot: when it shows, what it plays then, and how it was drawn. */
function nestedPart(ctx, part, bones) {
  const { prefix, parent, armature, orders } = part,
    start = startOf(part);
  // The pictures of the file are those with which its first clip begins. A clip without a word on a slot shows the drawn one.
  const pictures = ctx.slots
    .filter(s => s.part === part)
    .map(s => [s.name, part.names[s.at][s.slot.show] ?? null, s.rest.attachment])
    .filter(([, drawn, rest]) => drawn !== rest);
  return {
    slot: parent.part.prefix + parent.part.armature.slots[parent.slot].name,
    display: parent.show,
    prefix,
    bones,
    // Its own frames in a second, where the armature around it all counts others.
    ...(armature.fps === ctx.parts[0].armature.fps ? {} : { fps: armature.fps }),
    // Carried out one after the other: the last one stays.
    start: orders.length
      ? orders
          .filter(o => !o.name || armature.clips.some(c => c.name === o.name))
          .map(o => orderCue(o))
          .reverse()
      : start
        ? [{ play: start.name }]
        : [],
    ...(pictures.length ? { pictures: Object.fromEntries(pictures.map(([name, drawn]) => [name, drawn])) } : {})
  };
}
/** Which of its displays a slot turns to, for the slots where more than a picture hangs on that. */
function turnsOf(ctx) {
  const turns = {};
  for (const part of ctx.parts)
    part.armature.slots.forEach((slot, at) => {
      const nested = part.children.some(c => c.parent.slot === at),
        lists = part.armature.skins.map(s => s.displays.get(slot.name) ?? []);
      if (!nested && !lists.some(list => list.some(isArea))) return;
      const clips = {};
      for (const clip of part.armature.clips) {
        const keys = (clip.slots.get(at)?.show ?? []).filter((k, i, all) => !i || k.v[0] !== all[i - 1].v[0]);
        if (keys.length > 1 || (keys.length && keys[0].v[0] !== slot.show))
          clips[part.prefix + clip.name] = keys.map(k => ({ time: round(ctx.duration(clip, k.f), 6), show: k.v[0] }));
      }
      // An area that always counts needs no words.
      if (nested || slot.show || Object.keys(clips).length)
        turns[part.prefix + slot.name] = { rest: slot.show, ...(Object.keys(clips).length ? { clips } : {}) };
    });
  return Object.keys(turns).length ? { turns } : {};
}
const isArea = display => display?.type === 'boundingbox';
/** The areas that can be hit, by skin, slot and display, each as it lies on the bone of its slot, y down. */
function hitsOf(ctx) {
  const hits = {},
    where = new Set(),
    stiff = new Set();
  for (const part of ctx.parts)
    for (const skin of part.armature.skins)
      for (const [slot, list] of skin.displays)
        list.forEach((d, i) => {
          const { bone } = part.armature.slots.find(s => s.name === slot) ?? {};
          if (!isArea(d) || bone === undefined) return;
          where.add(part.prefix + slot);
          const { grid } = part.armature.bones[bone],
            matrix = grid
              ? multiply(under(sheetsOf(part.armature.bones)[bone], ...d.matrix.slice(4)), d.matrix)
              : d.matrix;
          if (grid) stiff.add(part.prefix + slot);
          ((hits[skin.name] ??= {})[part.prefix + slot] ??= {})[i] = {
            type: d.shape,
            ...(matrix.some((v, k) => Math.abs(v - PLACE[k]) > 1e-9)
              ? { matrix: matrix.map((v, k) => round(v, k > 3 ? 4 : 6)) }
              : {}),
            ...(d.vertices ? { vertices: d.vertices.map(v => round(v)) } : { width: d.width, height: d.height })
          };
        });
  if (!where.size) return {};
  ctx.note(
    'near',
    say(
      `There are areas to be hit in the slots ${listOf([...where])}. actor.containsPoint(x, y) and actor.intersectsSegment(x1, y1, x2, y2) tell which slot is met, from the origin of the actor. They always go with their bones, which Egret 5 did only after invalidUpdate() on such a slot. Wing's editor does not show them.`,
      `插槽 ${[...where].join('、')} 里有碰撞框：actor.containsPoint(x, y) 和 actor.intersectsSegment(x1, y1, x2, y2) 会给出碰到的插槽，坐标从角色原点算起。框总是跟着骨骼走；白鹭 5 要先对这个插槽调用 invalidUpdate() 才会跟上。Wing 的编辑器里看不到它们`
    )
  );
  if (stiff.size)
    ctx.note(
      'near',
      say(
        `The areas to be hit in the slots ${listOf([...stiff])} lie on a surface. They go with the bone below it and do not bend.`,
        `插槽 ${[...stiff].join('、')} 的碰撞框挂在曲面上：它们跟着曲面所在的骨骼走，不随曲面弯曲`
      )
    );
  return { hits };
}
/** Whether a slot of the result stands inside slot `at` of a part, or is it. */
function covers(s, part, at) {
  for (let p = s.part, k = s.at; p; k = p.parent?.slot, p = p.parent?.part) if (p === part) return k === at;
  return false;
}

// ---- Checking -----------------------------------------------------------------------------------------------------

/** Plays the result with Wing's evaluator and compares bones and mesh points with the old pose. */
export function compare(result, rig, { perFrame = 4 } = {}) {
  const rows = [];
  for (const part of result.parts)
    for (const clip of part.armature.clips) {
      const row = { clip: part.prefix + clip.name, bone: 0, mesh: 0, at: '', samples: 0, sum: 0, points: 0 };
      const seconds = result.ctx.duration(clip, clip.duration);
      for (let k = 0; k < clip.duration * perFrame; k++) {
        const frame = k / perFrame + 0.03,
          old = poseAt(part.armature, clip, frame),
          hang = hangOf(part);
        const now = rig.pose({ animation: row.clip, time: Math.min(seconds, result.ctx.duration(clip, frame)) });
        const byName = new Map(now.bones.map(b => [b.name, b]));
        const worlds = old.world.map(m => multiply(hang, m));
        part.armature.bones.forEach((b, i) => {
          if (b.grid) return;
          const n = byName.get(part.nodes[part.full[i]].name),
            m = worlds[i],
            far = Math.max(b.length, 20);
          for (const [x, y] of [
            [0, 0],
            [far, 0],
            [0, far]
          ]) {
            const p = apply(m, x, y),
              e = Math.hypot(n.a * x - n.b * y + n.worldX - p[0], n.c * x - n.d * y + n.worldY + p[1]);
            row.sum += e;
            row.points++;
            if (e > row.bone)
              [row.bone, row.at] = [
                e,
                say(`${b.name}, frame ${frame.toFixed(1)}`, `${b.name} 第 ${frame.toFixed(1)} 帧`)
              ];
          }
        });
        const sheets = sheetsOf(part.armature.bones, bendsAt(clip, frame));
        for (const [i, s] of old.slots.entries()) {
          if (s.display?.type !== 'mesh' && !(s.display && sheets[s.bone])) continue;
          const lists = displaysOf(part.armature, 'default', s.name),
            mesh = resolveShare(s.display, lists),
            draw = now.draws.find(d => d.slot === part.prefix + s.name);
          if (!draw) continue;
          const offsets = mesh.vertices && deformAt(clip, i, mesh.name, frame, mesh.vertices.length / 2),
            { base } = part.armature.bones[s.bone],
            flat = sheets[s.bone] && bentPoints(part, mesh, result.ctx.regions.get(mesh.path), s.bone, sheets, offsets),
            points = flat
              ? flat.flatMap((x, k) => (k % 2 ? [] : apply(base < 0 ? hang : worlds[base], x, flat[k + 1])))
              : meshPoints(mesh, worlds, worlds[s.bone], offsets);
          for (let j = 0; j < points.length; j += 2)
            row.mesh = Math.max(
              row.mesh,
              Math.hypot(points[j] - draw.positions[j], points[j + 1] + draw.positions[j + 1])
            );
        }
        row.samples++;
      }
      rows.push(row);
    }
  return rows;
}
function hangOf(part) {
  if (!part.parent) return [1, 0, 0, 1, 0, 0];
  const outer = part.parent.part,
    world = restPose(outer).world[outer.armature.slots[part.parent.slot].bone],
    { matrix } = part.parent;
  return multiply(multiply(hangOf(outer), under(world, ...matrix.slice(4))), matrix);
}

// ---- Files --------------------------------------------------------------------------------------------------------

/**
 * Where a packed picture lay in the whole one, and the box around both: some packers trimmed a picture that reaches
 * beyond the frame they wrote down, and an atlas cannot say that.
 */
function boxOf(s) {
  const { width, height } = sizeOf(s),
    framed = s.frameWidth !== undefined && s.frameWidth !== null;
  const left = framed ? -Math.round(s.frameX ?? 0) : 0,
    top = framed ? -Math.round(s.frameY ?? 0) : 0,
    w = framed ? Math.round(s.frameWidth) : width,
    h = framed ? Math.round(s.frameHeight) : height;
  const x = Math.min(0, left),
    y = Math.min(0, top);
  return {
    left: left - x,
    top: top - y,
    width: Math.max(w, left + width) - x,
    height: Math.max(h, top + height) - y,
    frame: { x: -x, y: -y, width: w, height: h },
    framed
  };
}
/** The size of a packed picture when it stands upright. That of a turned one is written down as it lies on the sheet. */
function sizeOf(s) {
  const width = Math.round(s.width),
    height = Math.round(s.height);
  return turned(s) ? { width: height, height: width } : { width, height };
}
const turned = s => s.rotated === true || s.rotated === 'true';
/** The pictures of an atlas by name, as Wing reads them, each with the frame its old pivots count from. */
export function regionsOf(tex, text) {
  const boxes = new Map((tex.SubTexture ?? []).map(s => [s.name, boxOf(s).frame]));
  return new Map(
    parseAtlas(text).regions.map(r => [
      r.name,
      { ...r, frame: boxes.get(r.name) ?? { x: 0, y: 0, width: r.originalWidth, height: r.originalHeight } }
    ])
  );
}
/** Wing's own importer reads the atlas; it is asked with the smallest skeleton it takes, once per atlas. */
export function atlasOf(tex, page) {
  const scale = tex.scale ?? 1;
  if (scale !== 1)
    throw Error(
      say(
        `The atlas is scaled by ${scale}. Export it at its full size first.`,
        `图集缩放是 ${scale}，请先导出原尺寸的图集`
      )
    );
  const entries = tex.SubTexture ?? [];
  // Some packers write fractions or an explicit null; the picture itself is on whole pixels.
  const clean = entries.map(s => {
    const o = {
      name: s.name,
      x: Math.round(s.x),
      y: Math.round(s.y),
      ...sizeOf(s),
      ...(turned(s) ? { rotated: true } : {})
    };
    const box = boxOf(s);
    if (box.framed)
      Object.assign(o, { frameX: 0 - box.left, frameY: 0 - box.top, frameWidth: box.width, frameHeight: box.height });
    return o;
  });
  const first = clean[0]?.name;
  if (!first) throw Error(say('The atlas holds no pictures.', '图集里没有图片'));
  const stub = {
    name: 'atlas',
    version: '5.5',
    compatibleVersion: '5.5',
    frameRate: 24,
    armature: [
      {
        type: 'Armature',
        name: 'atlas',
        frameRate: 24,
        bone: [{ name: 'root' }],
        slot: [{ name: 's', parent: 'root' }],
        skin: [{ slot: [{ name: 's', display: [{ name: first, type: 'image', path: first }] }] }],
        animation: [{ name: 'idle', duration: 1, playTimes: 0 }]
      }
    ]
  };
  return importDragonBones(
    stub,
    { name: tex.name, imagePath: page, width: tex.width, height: tex.height, SubTexture: clean },
    { page }
  ).atlasText;
}

/** Pictures of which most can be seen through; the actor of the kit brightens those with more care. */
function softPictures(image, atlas, names) {
  const some = (x, y) => {
    const a = image.data[(y * image.width + x) * 4 + 3];
    return a > 20 && a < 235;
  };
  return atlas.regions
    .filter(r => names.has(r.name))
    .filter(r => {
      const turned = r.rotate === 90 || r.rotate === 270,
        w = turned ? r.height : r.width,
        h = turned ? r.width : r.height;
      let seen = 0,
        soft = 0;
      for (let y = r.y; y < r.y + h; y++)
        for (let x = r.x; x < r.x + w; x++) {
          if (image.data[(y * image.width + x) * 4 + 3] > 20) seen++;
          // Edges are soft in every picture: count what is soft all around too.
          if (
            x > 0 &&
            y > 0 &&
            x < image.width - 1 &&
            y < image.height - 1 &&
            some(x, y) &&
            some(x - 1, y) &&
            some(x + 1, y) &&
            some(x, y - 1) &&
            some(x, y + 1)
          )
            soft++;
        }
      return soft > seen / 2;
    })
    .map(r => r.name);
}

/** White shapes of the pictures that light up, on a page of their own with the layout of the first. */
function flashPage(image, atlas, names, page) {
  const { width, height } = image,
    data = new Uint8Array(width * height * 4),
    text = [page, `size: ${width},${height}`, 'filter: Linear,Linear'];
  for (const r of atlas.regions) {
    if (!names.has(r.name)) continue;
    const turned = r.rotate === 90 || r.rotate === 270,
      w = turned ? r.height : r.width,
      h = turned ? r.width : r.height;
    for (let y = Math.max(0, r.y - 1); y < Math.min(height, r.y + h + 1); y++)
      for (let x = Math.max(0, r.x - 1); x < Math.min(width, r.x + w + 1); x++) {
        const i = (y * width + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = 255;
        data[i + 3] = image.data[i + 3];
      }
    text.push(
      r.name + FLASH,
      `bounds: ${r.x},${r.y},${r.width},${r.height}`,
      `offsets: ${r.offsetX},${r.offsetY},${r.originalWidth},${r.originalHeight}`
    );
    if (r.rotate) text.push('rotate: ' + r.rotate);
  }
  return { png: encodePng({ width, height, data }), text: text.join('\n') + '\n' };
}

/** JSON that a person can read and compare: short objects and lists stay on one line. */
export function print(value, indent = '') {
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  const flat = JSON.stringify(value);
  if (flat.length + indent.length <= 140 || (Array.isArray(value) && value.every(v => typeof v !== 'object')))
    return flat;
  const inner = indent + ' ';
  const rows = Array.isArray(value)
    ? value.map(v => inner + print(v, inner))
    : Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => inner + JSON.stringify(k) + ':' + print(v, inner));
  return (Array.isArray(value) ? '[\n' : '{\n') + rows.join(',\n') + '\n' + indent + (Array.isArray(value) ? ']' : '}');
}

/**
 * Whether Egret 7 loads a PNG as it is: 8 bits a channel, RGB or RGBA, not interlaced and no chunks beyond the usual.
 * Pictures that went through a palette tool are something else and are written anew.
 */
function readsAsIs(png) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  if (view.getUint8(24) !== 8 || ![2, 6].includes(view.getUint8(25)) || view.getUint8(28) !== 0) return false;
  for (let at = 8; at + 12 <= png.length; at += 12 + view.getUint32(at))
    if (!['IHDR', 'IDAT', 'IEND', 'sRGB'].includes(String.fromCharCode(...png.subarray(at + 4, at + 8)))) return false;
  return true;
}
const LARGEST_EDGE = 4096,
  LARGEST_PICTURE = 4096 * 4096;

/** The sheets of a skeleton with their pictures. Where two hold one name the first one gives it, as in Egret 5. */
function readSheets(texts, pictures, stem) {
  const seen = new Set(),
    sheets = [];
  texts.forEach((one, at) => {
    const png = pictures[at],
      image = decodePng(png);
    // An atlas that does not say its size is as large as its picture.
    let tex = { ...one, width: one.width || image.width, height: one.height || image.height };
    if (image.width !== tex.width || image.height !== tex.height)
      throw Error(
        say(
          `The atlas is written for a picture of ${tex.width}×${tex.height}, and this one has ${image.width}×${image.height}.`,
          `图集写的尺寸 ${tex.width}×${tex.height} 和图片 ${image.width}×${image.height} 不一致`
        )
      );
    if (sheets.length) {
      tex = { ...tex, SubTexture: (tex.SubTexture ?? []).filter(s => !seen.has(s.name)) };
      if (!tex.SubTexture.length) return;
    }
    for (const { name } of tex.SubTexture ?? []) seen.add(name);
    const base = sheets.length ? `${stem}-${sheets.length + 1}` : stem,
      plain = atlasOf(tex, `${base}.png`);
    sheets.push({
      ...{ at, png, image, plain, page: `${base}.png`, glowPage: `${base}.flash.png` },
      ...{ atlas: parseAtlas(plain), regions: regionsOf(tex, plain) }
    });
  });
  return sheets;
}

/** Names an editor or exporter gives by itself. Most real files have one of these, so the file's name has to serve. */
const NAMELESS = /^armature([ _-]?(name|\d+))?$/i;
/** The name an armature gets in the project: its own, or the file's where its own says nothing. */
export function nameOf(armature, stem, alone) {
  const name = NAMELESS.test(armature) ? (alone ? stem : `${stem}-${armature}`) : armature;
  return (
    name
      .replace(/[^\p{L}\w.-]+/gu, '-')
      .replace(/^[.-]+/, '')
      .slice(0, 56) || stem
  );
}

/** What Wing opens, in bytes. */
const LARGEST_FILE = 8 * 1024 * 1024;

/** The pictures that a converted skeleton takes from its sheet. */
const picturesOf = file =>
  (file.skins ?? []).flatMap(s =>
    Object.values(s.attachments ?? {}).flatMap(list => Object.entries(list).map(([key, a]) => a.path ?? a.name ?? key))
  );

/** Tells whether somebody has worked on a file since it was written: a print of all that Wing's editor can change. */
const printOf = ({ bones, slots, skins, animations, expressions }) =>
  createHash('sha256')
    .update(JSON.stringify({ bones, slots, skins, animations, expressions }))
    .digest('hex')
    .slice(0, 16);

/**
 * Reads the three old files and gives the new ones: `{ files: Map(name → text or bytes), actors, slots, nested, remarks, redrawn, left }`.
 * A skeleton may have several sheets: `tex` and `png` are lists then. `remarks` are pairs of the sheet, counted from 0,
 * and what there is to say of its picture. `redrawn` are the sheets whose files Egret 7 does not read as they are, with
 * their bytes before and after. Keys lie within `tolerance` pixels of what was, and further away where a file
 * would have more than `largest` bytes otherwise. An armature that stands in another one of the file is only a part of that,
 * unless the game shows it by itself as well, as those in `shown`. Where something is `shown`, an armature that cannot be
 * converted keeps none of the others back, unless nothing that is shown can be: `left` has its name and why. Those shown
 * `elsewhere`, with other sheets, are left out. `ofCocos` says that the game was made with Cocos Creator, whose runtime draws
 * slots in ways of its own.
 */
export function convertFiles(
  ske,
  tex,
  png,
  {
    name,
    project = 'project',
    prefix = 'actor-',
    tolerance = 0.1,
    largest = LARGEST_FILE,
    only = null,
    flash = true,
    ofCocos = false,
    shown = [],
    elsewhere = [],
    folder = '',
    runtime56 = false,
    say: speak
  } = {}
) {
  words.say = speak ?? (en => en);
  const data = readDragonBones(renewed(ske), { runtime56 }),
    files = new Map(),
    stem = name.replace(/[^\w.-]+/g, '-'),
    sheets = readSheets([tex].flat(), [png].flat(), stem),
    [{ page }] = sheets,
    regions = new Map(sheets.flatMap(sheet => [...sheet.regions]));
  const nested = new Set(
    data.armatures.flatMap(a =>
      a.skins.flatMap(k =>
        [...k.displays.values()]
          .flat()
          .filter(d => d?.type === 'armature')
          .map(d => d.path)
      )
    )
  );
  const isWhole = a =>
      (!nested.has(a.name) || shown.includes(a.name)) && a.slots.length > 0 && !elsewhere.includes(a.name),
    wanted = data.armatures.filter(a => (only ? only.includes(a.name) : isWhole(a)));
  const left = [],
    made = wanted.flatMap(a => {
      try {
        return [{ armature: a, ...convertArmature(data, a, regions, { tolerance, flash, ofCocos }) }];
      } catch (error) {
        if (!shown.length) throw error;
        left.push({ name: a.name, why: error.message, isShown: shown.includes(a.name) });
        return [];
      }
    });
  // The file comes along for what is shown. Where none of that can be converted, the rest is not worth its sheets.
  const [failed] = shown.flatMap(name => left.find(one => one.name === name) ?? []);
  if (failed ? !made.some(m => shown.includes(m.armature.name)) : left.length && !made.length)
    throw Error((failed ?? left[0]).why);
  const glowing = new Set(made.flatMap(m => [...m.glowing]));
  // All skeletons of the file share one sheet: it holds the light of those that were not asked for too.
  for (const a of only ? data.armatures.filter(a => !wanted.includes(a) && isWhole(a)) : [])
    try {
      convertArmature(data, a, regions, { tolerance, flash, ofCocos }).glowing.forEach(n => glowing.add(n));
    } catch {
      // It cannot be converted, so nothing needs its light.
    }
  const lit = sheets.filter(({ atlas }) => atlas.regions.some(r => glowing.has(r.name))),
    glows = lit.map(({ image, atlas, glowPage }) => flashPage(image, atlas, glowing, glowPage)),
    soft = sheets.flatMap(({ image, atlas }) => softPictures(image, atlas, glowing));
  const texts = [...sheets.map(sheet => sheet.plain), ...glows.map(glow => glow.text)],
    atlasText = texts.map((text, i) => (i + 1 < texts.length ? text.trimEnd() : text)).join('\n\n');
  const url = file => `/games-live/${encodeURIComponent(project)}/assets/${folder}${file}`;
  const remarks = [],
    redrawn = [];
  for (const { at, png, image, page } of sheets) {
    const { width, height } = image;
    if (width > LARGEST_EDGE || height > LARGEST_EDGE || width * height > LARGEST_PICTURE)
      remarks.push([
        at,
        say(
          `The atlas of ${width}×${height} is larger than a 2D picture of Egret 7 may be (${LARGEST_EDGE} on a side, ${LARGEST_PICTURE} pixels in all). Export it as two, or smaller.`,
          `图集 ${width}×${height} 超过白鹭 7 二维图片的上限（边长 ${LARGEST_EDGE}，总共 ${LARGEST_PICTURE} 像素），会加载失败：请先在龙骨编辑器里分成两张或缩小再转`
        )
      ]);
    const ready = readsAsIs(png) ? png : Buffer.from(encodePng(image));
    if (ready !== png) redrawn.push({ at, before: png.length, after: ready.length });
    files.set(page, ready);
  }
  lit.forEach(({ glowPage }, i) => files.set(glowPage, glows[i].png));
  files.set(stem + '.atlas', atlasText);
  const actors = [],
    slots = [];
  const write = m => {
    const meta = {
      generator: 'dragonbones',
      atlasUrl: url(stem + '.atlas'),
      pageUrls: Object.fromEntries(
        [...sheets.map(sheet => sheet.page), ...lit.map(sheet => sheet.glowPage)].map(one => [one, url(one)])
      ),
      textureUrl: url(page),
      previewUrl: url(page),
      clips: Object.keys(m.document.animations),
      dragonBones: {
        source: `${name}/${m.armature.name}`,
        ...m.info,
        ...(soft.some(n => m.glowing.has(n)) ? { soft: soft.filter(n => m.glowing.has(n)) } : {})
      }
    };
    const rig = createBonesRig(m.document, atlasText);
    if (!m.fitted) m.document.skeleton = { ...boundsOf(rig), fps: m.armature.fps };
    meta.dragonBones.print = printOf(m.document);
    const text = print({ ...m.document, _wingBonesMeta: meta }) + '\n';
    return { m, meta, rig, text, bytes: Buffer.byteLength(text) };
  };
  for (const first of made) {
    // Two names may differ in signs that no file has, or in nothing but the case of their letters.
    const own = prefix + nameOf(first.armature.name, stem, made.length === 1),
      isFree = id => !slots.some(one => one.id.toLowerCase() === id.toLowerCase());
    let id = own;
    for (let i = 2; !isFree(id); i++) id = `${own}-${i}`;
    const file = id + '.bones.json';
    let written = write(first);
    for (let looser = tolerance * 3; written.bytes > largest && looser <= 1; looser *= 3) {
      const { armature } = first,
        again = convertArmature(data, armature, regions, { tolerance: looser, flash, ofCocos });
      again.notes.near.add(
        say(
          `With keys within ${tolerance} pixels the file would be larger than Wing opens. They lie within ${round(looser, 2)} pixels now.`,
          `按 ${tolerance} 像素的误差挑关键帧，文件会超过 Wing 能打开的大小，所以放宽到 ${round(looser, 2)} 像素`
        )
      );
      written = write({ armature, ...again });
    }
    const { m, meta, rig, text } = written;
    if (written.bytes > largest)
      throw Error(say(`${file} is larger than the 8 MiB that Wing opens.`, `${file} 超过 Wing 能打开的 8 MiB`));
    files.set(file, text);
    const errors = compare(m, rig);
    slots.push({
      id,
      label: id.slice(prefix.length),
      kind: 'spine2d',
      prompt: say(
        `The armature ${meta.dragonBones.source} of the original.`,
        `原作的龙骨 ${meta.dragonBones.source}。`
      ),
      url: url(file),
      previewUrl: url(page),
      animated: true,
      lastProvider: 'DragonBones',
      spineMeta: {
        animations: meta.clips,
        boneCount: m.document.bones.length,
        generator: 'dragonbones',
        runtime: 'Egret Bones 1'
      }
    });
    actors.push({
      id,
      file,
      source: meta.dragonBones.source,
      armature: m.armature.name,
      bones: m.document.bones.length,
      slots: m.document.slots.length,
      clips: m.info.clips,
      errors,
      notes: m.notes,
      keys: countKeys(m.document.animations),
      bytes: written.bytes,
      height: m.document.skeleton.height / 1.15
    });
  }
  return { files, actors, slots, nested: [...nested], remarks, redrawn, left };
}
const countKeys = o =>
  Array.isArray(o) ? o.length : o && typeof o === 'object' ? Object.values(o).reduce((n, v) => n + countKeys(v), 0) : 0;
function boundsOf(rig) {
  const all = rig.pose({}).draws.flatMap(d => [...d.positions]),
    xs = all.filter((_, i) => i % 2 === 0),
    ys = all.filter((_, i) => i % 2);
  if (!xs.length) return { x: 0, y: 0, width: 100, height: 100 };
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return {
    x: round(x, 2),
    y: round(y, 2),
    width: round(Math.max(...xs) - x, 2),
    height: round(Math.max(...ys) - y, 2)
  };
}
