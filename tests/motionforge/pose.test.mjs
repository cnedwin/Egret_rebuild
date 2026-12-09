// SPDX-License-Identifier: Apache-2.0
// MotionForge pose evaluator: compares the first-party evaluator in tools/motionforge/lib/pose.mjs with the
// official spine-core 4.3 runtime, used here only as a black-box reference through its public API.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { parseAtlas } from '../../tools/motionforge/lib/atlas.mjs';
import { createRig } from '../../tools/motionforge/lib/pose.mjs';

const spine = createRequire(import.meta.url)('@esotericsoftware/spine-core');

/** Worst differences against spine-core, by category, reported as a diagnostic at the end. */
const worst = new Map();
function record(category, value) {
  if (!(value <= (worst.get(category) ?? 0))) worst.set(category, value);
}

// ---------------------------------------------------------------------------------------------------------------
// Fixtures, built programmatically.

const ATLAS_TEXT = `mf-a.png
size: 256, 256
filter: Linear, Linear
pma: true
torso
bounds: 0, 0, 64, 96
head
bounds: 70, 0, 40, 50
rotate: 90
arm
bounds: 130, 0, 30, 60
offsets: 4, 6, 40, 72
arm-alt
bounds: 170, 0, 30, 60
leg
bounds: 0, 100, 40, 80
offsets: 3, 5, 48, 90
rotate: 90
cloth
bounds: 100, 100, 100, 100

mf-b.png
size: 128, 128
filter: Linear, Linear
tail
bounds: 0, 0, 100, 40
offsets: 2, 4, 110, 50
fx
bounds: 0, 50, 32, 32
`;

const BONE_INDEX = { root: 0, hip: 1, chest: 2, head: 3, arm: 4, hand: 5, tail1: 6, tail2: 7 };

function skeletonJson(version = '4.3.13') {
  return {
    skeleton: { spine: version, hash: 'fixture', x: -120, y: -40, width: 260, height: 220, fps: 30, images: './' },
    bones: [
      { name: 'root' },
      { name: 'hip', parent: 'root', x: 12, y: 48, rotation: 15, scaleX: 1.2, scaleY: 0.8, shearX: 10, shearY: -5 },
      { name: 'chest', parent: 'hip', x: 30, y: 5, rotation: 70, scaleX: 0.9, scaleY: 1.3, shearX: -8, shearY: 12 },
      { name: 'head', parent: 'chest', x: 42, y: -3, rotation: -20, scaleX: 1.1, scaleY: 0.95 },
      { name: 'arm', parent: 'chest', x: 20, y: 10, rotation: 150, scaleY: -1, shearY: 20, length: 35 },
      { name: 'hand', parent: 'arm', x: 35, rotation: -40, scaleX: 0.7, shearX: 15 },
      { name: 'tail1', parent: 'hip', x: -5, y: -2, rotation: 200, scaleX: 1.05, length: 25 },
      { name: 'tail2', parent: 'tail1', x: 25, rotation: 30, shearY: -10, length: 25 }
    ],
    slots: [
      { name: 'tail', bone: 'tail1', attachment: 'tail' },
      { name: 'leg', bone: 'hip', attachment: 'leg' },
      { name: 'torso', bone: 'chest', attachment: 'torso', color: 'ffeeddff' },
      { name: 'cloth', bone: 'hip', attachment: 'cloth' },
      { name: 'arm', bone: 'arm', attachment: 'arm', color: 'ffffffcc' },
      { name: 'head', bone: 'head', attachment: 'head' },
      { name: 'fx', bone: 'hand', attachment: 'fx', blend: 'additive', color: 'ff8080c0' },
      { name: 'hidden', bone: 'root' }
    ],
    skins: [
      {
        name: 'default',
        attachments: {
          tail: {
            tail: {
              type: 'mesh',
              uvs: [0, 0, 0.5, 0, 1, 0, 0, 1, 0.5, 1, 1, 1],
              triangles: [0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5],
              vertices: [0, 10, 25, 11, 50, 9, 0, -10, 25, -12, 50, -8],
              hull: 6,
              width: 110,
              height: 50
            }
          },
          leg: { leg: { x: 5, y: -20, rotation: -80, scaleX: 1.1, scaleY: 0.9, width: 48, height: 90 } },
          torso: { torso: { x: 18, y: 2, rotation: -90, width: 64, height: 96 } },
          cloth: {
            cloth: {
              type: 'mesh',
              uvs: [0, 0, 0.5, 0.1, 1, 0, 1, 1, 0.5, 0.9, 0, 1],
              triangles: [0, 1, 5, 1, 4, 5, 1, 2, 4, 2, 3, 4],
              vertices: [
                1, 1, -10, 20, 1, 2, 1, 15, 22, 0.6, 2, -12, 18, 0.4, 3, 1, 40, 20, 0.2, 2, 8, 16, 0.5, 4, 3, -6, 0.3,
                2, 2, 30, -12, 0.7, 4, 12, 4, 0.3, 1, 4, 20, -2, 1, 2, 1, -8, -18, 0.5, 4, -4, 10, 0.5
              ],
              hull: 6,
              width: 100,
              height: 100
            }
          },
          arm: {
            arm: { x: 15, y: 1, rotation: 5, width: 40, height: 72, color: 'ccddeeff' },
            'arm-alt': { path: 'arm-alt', x: 15, rotation: 10, width: 30, height: 60 }
          },
          head: { head: { x: 20, y: 0, rotation: -88, width: 40, height: 50 } },
          fx: { fx: { width: 32, height: 32, scaleX: 0.5, scaleY: 1.5, rotation: 45 } }
        }
      },
      { name: 'alt', attachments: { head: { head: { path: 'arm', x: 10, y: 4, width: 40, height: 72, scaleX: -1 } } } }
    ],
    events: { step: { int: 1, float: 0.5, string: 'left' }, cue: {} },
    animations: {
      linear: animation(() => undefined),
      stepped: animation(() => 'stepped'),
      bezier: animation(bezierHandles, easeHandles),
      mixA: mixAnimation(0),
      mixB: mixAnimation(1)
    }
  };
}

/** Bézier handles per channel for a key from (t0, v0) to (t1, v1), with a small overshoot. */
function bezierHandles(t0, t1, from, to) {
  const handles = [];
  for (let c = 0; c < from.length; c++) {
    const range = to[c] - from[c];
    handles.push(t0 + (t1 - t0) * 0.3, from[c] - range * 0.15, t0 + (t1 - t0) * 0.62, to[c] + range * 0.1);
  }
  return handles;
}

/** Builds keys `{time, <fields>, curve}` from rows `[time, ...values]`; `curve(t0, t1, from, to)` per segment. */
function keys(fields, rows, curve) {
  return rows.map((row, index) => {
    const key = { time: row[0] };
    fields.forEach((field, c) => {
      key[field] = row[c + 1];
    });
    if (index < rows.length - 1) {
      const next = rows[index + 1];
      const value = curve(row[0], next[0], row.slice(1), next.slice(1));
      if (value !== undefined) key.curve = value;
    }
    return key;
  });
}

/** Ease-in-out handles without overshoot, so colour fades stay inside 0..1. */
function easeHandles(t0, t1, from, to) {
  const handles = [];
  for (let c = 0; c < from.length; c++) handles.push(t0 + (t1 - t0) * 0.25, from[c], t0 + (t1 - t0) * 0.75, to[c]);
  return handles;
}

/** An animation keying every supported timeline; `curve` shapes bone and deform keys, `colorCurve` colour keys. */
function animation(curve, colorCurve = curve) {
  const one = rows => keys(['value'], rows, curve);
  const fade = rows => keys(['value'], rows, colorCurve);
  const two = rows => keys(['x', 'y'], rows, curve);
  const channels = hex => {
    const out = [];
    for (let i = 0; i < hex.length; i += 2) out.push(Number.parseInt(hex.slice(i, i + 2), 16) / 255);
    return out;
  };
  const colors = rows =>
    keys(['color'], rows, (t0, t1, from, to) => colorCurve(t0, t1, channels(from[0]), channels(to[0])));
  const deformCurve = (t0, t1) => curve(t0, t1, [0], [1]);
  return {
    bones: {
      hip: {
        rotate: one([
          [0, 0],
          [0.4, 25],
          [1, -30],
          [1.5, 10]
        ]),
        translate: two([
          [0, 0, 0],
          [0.5, 12, -6],
          [1.5, -4, 9]
        ]),
        scale: two([
          [0, 1, 1],
          [0.6, 1.25, 0.8],
          [1.5, 0.9, 1.1]
        ]),
        shear: two([
          [0, 0, 0],
          [0.7, 12, -9],
          [1.5, -5, 4]
        ])
      },
      chest: {
        translatex: one([
          [0, 0],
          [0.8, 7],
          [1.5, -3]
        ]),
        translatey: one([
          [0, 0],
          [0.3, -5],
          [1.5, 4]
        ]),
        scalex: one([
          [0, 1],
          [0.9, 1.3],
          [1.5, 0.95]
        ]),
        scaley: one([
          [0, 1],
          [0.5, 0.7],
          [1.5, 1]
        ]),
        shearx: one([
          [0, 0],
          [0.6, 15],
          [1.5, -6]
        ]),
        sheary: one([
          [0, 0],
          [1, -12],
          [1.5, 3]
        ])
      },
      head: {
        rotate: one([
          [0, 0],
          [0.5, -35],
          [1.5, 20]
        ])
      },
      arm: {
        rotate: one([
          [0, 0],
          [0.45, 90],
          [1.1, -60],
          [1.5, 0]
        ]),
        scale: two([
          [0, 1, 1],
          [0.75, 0.6, 1.4],
          [1.5, 1, 1]
        ])
      },
      hand: {
        shear: two([
          [0, 0, 0],
          [0.5, -20, 10],
          [1.5, 6, -4]
        ]),
        translate: two([
          [0, 0, 0],
          [1.2, 5, 8],
          [1.5, 0, 0]
        ])
      },
      tail1: {
        rotate: one([
          [0, 0],
          [0.5, 40],
          [1, -40],
          [1.5, 0]
        ])
      },
      tail2: {
        rotate: one([
          [0, 0],
          [0.75, 70],
          [1.5, 0]
        ]),
        scalex: one([
          [0, 1],
          [0.75, 1.5],
          [1.5, 1]
        ])
      }
    },
    slots: {
      arm: {
        attachment: [
          { time: 0, name: 'arm' },
          { time: 0.6, name: 'arm-alt' },
          { time: 1.2, name: 'arm' }
        ]
      },
      head: {
        attachment: [
          { time: 0, name: 'head' },
          { time: 1.4, name: null }
        ]
      },
      fx: {
        rgba: colors([
          [0, 'ffffffff'],
          [0.8, '80ff40ff'],
          [1.5, 'ffffff00']
        ])
      },
      torso: {
        rgb: colors([
          [0, 'ffffff'],
          [1, 'ff8040']
        ]),
        alpha: fade([
          [0, 1],
          [1.2, 0.3]
        ])
      }
    },
    attachments: {
      default: {
        tail: {
          tail: {
            deform: [
              { time: 0, ...curveField(deformCurve(0, 0.5)) },
              { time: 0.5, offset: 2, vertices: [3, -2, 5, 1, 0, 4], ...curveField(deformCurve(0.5, 1.5)) },
              { time: 1.5, vertices: [1, 1, -2, 3, 4, -4, 0, 2, -3, -1, 6, 2] }
            ]
          }
        },
        cloth: {
          cloth: {
            deform: [
              {
                time: 0,
                vertices: [2, -1, 0, 3, -2, 2, 1, 1, 4, -3, 0, 0, 2, 2, -1, -4, 3, 0, 1, 2, -2, 1],
                ...curveField(deformCurve(0, 1))
              },
              { time: 1, offset: 4, vertices: [6, -3, 2, 8, -5, 1, 0, 4, 3, 3] }
            ]
          }
        }
      }
    },
    drawOrder: [
      { time: 0 },
      {
        time: 0.5,
        offsets: [
          { slot: 'tail', offset: 4 },
          { slot: 'head', offset: -3 }
        ]
      },
      { time: 1.3 }
    ],
    events: [
      { time: 0, name: 'step' },
      { time: 0.5, name: 'cue', string: 'mid' },
      { time: 0.5, name: 'step', int: 7 },
      { time: 1.5, name: 'step', float: 2.5 }
    ]
  };
}

function curveField(value) {
  return value === undefined ? {} : { curve: value };
}

/** Two animations keying the same bone channels, for the mix option. */
function mixAnimation(variant) {
  const linear = () => undefined;
  const sign = variant === 0 ? 1 : -1;
  return {
    bones: {
      hip: {
        rotate: keys(
          ['value'],
          [
            [0, 10 * sign],
            [1, 60 * sign]
          ],
          linear
        ),
        translate: keys(
          ['x', 'y'],
          [
            [0, 4 * sign, 2],
            [1, -6 * sign, 8]
          ],
          linear
        ),
        scale: keys(
          ['x', 'y'],
          [
            [0, 1 + 0.2 * sign, 1],
            [1, 0.9, 1 + 0.3 * sign]
          ],
          linear
        ),
        shear: keys(
          ['x', 'y'],
          [
            [0, 5 * sign, -3],
            [1, -8 * sign, 6]
          ],
          linear
        )
      },
      chest: {
        rotate: keys(
          ['value'],
          [
            [0, 40 * sign],
            [1, -20 * sign]
          ],
          linear
        )
      },
      arm: {
        rotate: keys(
          ['value'],
          [
            [0, -30 * sign],
            [1, 15 * sign]
          ],
          linear
        )
      }
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Reference runtime helpers.

const BLEND_NAMES = ['normal', 'additive', 'multiply', 'screen'];

function spineData(json, atlasText = ATLAS_TEXT) {
  const atlas = new spine.TextureAtlas(atlasText);
  for (const page of atlas.pages) page.setTexture(new spine.FakeTexture({}));
  const reader = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas));
  return reader.readSkeletonData(structuredClone(json));
}

function spineSkeleton(data, { skin, attachments } = {}) {
  const skeleton = new spine.Skeleton(data);
  if (skin) skeleton.setSkin(skin);
  skeleton.setupPose();
  for (const [slot, name] of Object.entries(attachments ?? {})) skeleton.setAttachment(slot, name);
  return skeleton;
}

function spinePose(data, { animation, time = 0, skin, attachments, x = 0, y = 0, scaleX = 1, scaleY = 1 } = {}) {
  const skeleton = spineSkeleton(data, { skin, attachments });
  skeleton.x = x;
  skeleton.y = y;
  skeleton.scaleX = scaleX;
  skeleton.scaleY = scaleY;
  if (animation) {
    applyReference(data, animation, skeleton, time, time);
  }
  skeleton.updateWorldTransform(spine.Physics.none);
  return { skeleton, ...spineOutput(skeleton) };
}

/** Applies a reference animation to the unconstrained pose (alpha 1 from the setup pose unless stated). */
function applyReference(data, name, skeleton, lastTime, time, options = {}) {
  const { loop = false, events = null, alpha = 1, from = spine.MixFrom.setup } = options;
  data.findAnimation(name).apply(skeleton, lastTime, time, loop, events, alpha, from, false, false, false);
}

function spineOutput(skeleton) {
  const bones = skeleton.bones.map(bone => {
    const pose = bone.appliedPose;
    return {
      name: bone.data.name,
      x: pose.x,
      y: pose.y,
      rotation: pose.rotation,
      scaleX: pose.scaleX,
      scaleY: pose.scaleY,
      shearX: pose.shearX,
      shearY: pose.shearY,
      a: pose.a,
      b: pose.b,
      c: pose.c,
      d: pose.d,
      worldX: pose.worldX,
      worldY: pose.worldY
    };
  });
  const draws = [];
  for (const slot of skeleton.drawOrder.appliedPose) {
    const pose = slot.appliedPose;
    const attachment = pose.attachment;
    if (!attachment) continue;
    const color = [
      skeleton.color.r * pose.color.r * attachment.color.r,
      skeleton.color.g * pose.color.g * attachment.color.g,
      skeleton.color.b * pose.color.b * attachment.color.b,
      skeleton.color.a * pose.color.a * attachment.color.a
    ];
    if (color[3] <= 0) continue;
    let positions;
    let triangles;
    if (attachment instanceof spine.RegionAttachment) {
      positions = new Float32Array(8);
      attachment.computeWorldVertices(slot, attachment.getOffsets(pose), positions, 0, 2);
      triangles = [0, 1, 2, 2, 3, 0];
    } else if (attachment instanceof spine.MeshAttachment) {
      positions = new Float32Array(attachment.worldVerticesLength);
      attachment.computeWorldVertices(skeleton, slot, 0, attachment.worldVerticesLength, positions, 0, 2);
      triangles = [...attachment.triangles];
    } else {
      throw new Error(`unexpected attachment ${attachment.name}`);
    }
    const uvs = attachment.sequence.getUVs(attachment.sequence.resolveIndex(pose));
    draws.push({
      slot: slot.data.name,
      attachment: attachment.name,
      positions,
      uvs: Float32Array.from(uvs),
      triangles,
      color,
      blend: BLEND_NAMES[slot.data.blendMode]
    });
  }
  return { bones, draws };
}

// ---------------------------------------------------------------------------------------------------------------
// Comparison helpers.

function maxDifference(left, right) {
  assert.equal(left.length, right.length, 'array lengths differ');
  let max = 0;
  for (let i = 0; i < left.length; i++) max = Math.max(max, Math.abs(left[i] - right[i]));
  return max;
}

const MATRIX_KEYS = ['a', 'b', 'c', 'd', 'worldX', 'worldY'];
const LOCAL_KEYS = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY'];

/**
 * Compares a pose with the reference. `tolerance` bounds world matrices and vertices; `localTolerance(bone, key)`
 * bounds local channel values. Returns nothing; records worst differences under `label`.
 */
function comparePose(mine, reference, { label, tolerance, localTolerance, colorTolerance = 1e-6 }) {
  assert.equal(mine.bones.length, reference.bones.length);
  mine.bones.forEach((bone, index) => {
    const other = reference.bones[index];
    assert.equal(bone.name, other.name);
    for (const key of LOCAL_KEYS) {
      const difference = Math.abs(bone[key] - other[key]);
      record(`${label} bone local`, difference);
      const limit = localTolerance(bone.name, key);
      assert.ok(difference <= limit, `${label}: bone ${bone.name} ${key} differs by ${difference}`);
    }
    for (const key of MATRIX_KEYS) {
      const difference = Math.abs(bone[key] - other[key]);
      record(`${label} bone world`, difference);
      assert.ok(difference <= tolerance, `${label}: bone ${bone.name} ${key} ${bone[key]} vs ${other[key]}`);
    }
  });
  assert.deepEqual(
    mine.draws.map(draw => `${draw.slot}:${draw.attachment}`),
    reference.draws.map(draw => `${draw.slot}:${draw.attachment}`),
    `${label}: draw order or attachments differ`
  );
  mine.draws.forEach((draw, index) => {
    const other = reference.draws[index];
    const where = `${label}: draw ${draw.slot}`;
    const positionDifference = maxDifference(draw.positions, other.positions);
    record(`${label} vertices`, positionDifference);
    assert.ok(positionDifference <= tolerance, `${where} vertices differ by ${positionDifference}`);
    const uvDifference = maxDifference(draw.uvs, other.uvs);
    record('uvs', uvDifference);
    assert.ok(uvDifference <= 1e-6, `${where} uvs differ by ${uvDifference}`);
    assert.deepEqual([...draw.triangles], other.triangles, `${where} triangles`);
    const colorDifference = maxDifference(draw.color, other.color);
    record(`${label} colours`, colorDifference);
    assert.ok(colorDifference <= colorTolerance, `${where} colour ${draw.color} vs ${other.color}`);
    assert.equal(draw.blend, other.blend, `${where} blend`);
    assert.equal(draw.vertexCount * 2, draw.positions.length);
    assert.equal(draw.uvs.length, draw.positions.length);
  });
}

// spine-core stores key times as 32-bit floats, so a key at 0.4 sits at 0.40000000596 there and a sample at exactly
// 0.4 would still see the previous stepped key. The samples avoid exact non-representable key times; the exact-key
// semantics are checked on their own below.
const SAMPLE_TIMES = [0, 0.13, 0.41, 0.55, 0.77, 1, 1.21, 1.37, 1.45, 1.5, 2];
// spine-core also keeps key values as 32-bit floats.
const FLOAT32_TOLERANCE = 1e-4;

const TIMELINE_CHANNELS = {
  rotate: ['rotation'],
  translate: ['x', 'y'],
  translatex: ['x'],
  translatey: ['y'],
  scale: ['scaleX', 'scaleY'],
  scalex: ['scaleX'],
  scaley: ['scaleY'],
  shear: ['shearX', 'shearY'],
  shearx: ['shearX'],
  sheary: ['shearY']
};

/** Value range, in local units, of the key segment each animated bone channel is in at `time`. */
function segmentRanges(animationJson, time) {
  const ranges = new Map();
  for (const [bone, timelines] of Object.entries(animationJson.bones)) {
    const setup = json.bones[BONE_INDEX[bone]];
    for (const [kind, list] of Object.entries(timelines)) {
      const fields = 'value' in list[0] ? ['value'] : ['x', 'y'];
      let i = 0;
      while (i + 1 < list.length && list[i + 1].time <= time) i++;
      TIMELINE_CHANNELS[kind].forEach((channel, c) => {
        if (i + 1 >= list.length || time < list[0].time) return;
        const scale = kind.startsWith('scale') ? (setup[channel] ?? 1) : 1;
        ranges.set(`${bone}.${channel}`, Math.abs((list[i + 1][fields[c]] - list[i][fields[c]]) * scale));
      });
    }
  }
  return ranges;
}

const json = skeletonJson();
const atlas = parseAtlas(ATLAS_TEXT);
const rig = createRig(json, atlas);
const data = spineData(json);

// ---------------------------------------------------------------------------------------------------------------
// Tests.

test('atlas regions match the reference parser, including rotated and trimmed regions', () => {
  const reference = new spine.TextureAtlas(ATLAS_TEXT);
  assert.deepEqual(
    atlas.pages.map(page => [page.name, page.width, page.height, page.pma, page.filter.join()]),
    reference.pages.map(page => [page.name, page.width, page.height, page.pma, 'Linear,Linear'])
  );
  assert.equal(atlas.regions.length, reference.regions.length);
  atlas.regions.forEach((region, index) => {
    const other = reference.regions[index];
    assert.equal(region.name, other.name);
    assert.equal(region.page, reference.pages.indexOf(other.page));
    for (const key of ['x', 'y', 'width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight']) {
      assert.equal(region[key], other[key], `${region.name} ${key}`);
    }
    assert.equal(region.rotate, other.degrees);
    for (const key of ['u', 'v', 'u2', 'v2']) {
      assert.ok(Math.abs(region[key] - other[key]) < 1e-9, `${region.name} ${key}`);
    }
  });
});

test('atlas reader accepts the older field layout and refuses malformed atlases', () => {
  const older = parseAtlas(
    '\nold.png\nsize: 64,32\nformat: RGBA8888\nfilter: Nearest,Nearest\nrepeat: none\n' +
      'a\n  rotate: true\n  xy: 2, 2\n  size: 10, 20\n  orig: 12, 24\n  offset: 1, 3\n  index: -1\n' +
      'b\n  rotate: false\n  xy: 30, 0\n  size: 8, 8\n  orig: 8, 8\n  offset: 0, 0\n  index: -1\n'
  );
  assert.equal(older.pages[0].width, 64);
  assert.deepEqual(older.pages[0].filter, ['Nearest', 'Nearest']);
  assert.equal(older.pages[0].pma, false);
  const [a, b] = older.regions;
  assert.deepEqual(
    [a.x, a.y, a.width, a.height, a.rotate, a.offsetX, a.offsetY, a.originalWidth, a.originalHeight],
    [2, 2, 10, 20, 90, 1, 3, 12, 24]
  );
  assert.equal(a.u2, (2 + 20) / 64);
  assert.equal(a.v2, (2 + 10) / 32);
  assert.equal(b.rotate, 0);
  const twice = 'p.png\nsize: 8, 8\nr\nbounds: 0, 0, 4, 4\nr\nbounds: 4, 4, 4, 4\n';
  assert.throws(() => parseAtlas(twice), /duplicate region "r"/);
  assert.throws(() => parseAtlas('p.png\nsize: 8, 8\n\np.png\nsize: 8, 8\n'), /duplicate page "p.png"/);
  assert.throws(() => parseAtlas('p.png\nsize: 8, 8\nr\nbounds: 6, 0, 4, 4\n'), /outside page "p.png"/);
  // A region rotated by 90 degrees occupies height x width pixels on its page.
  assert.equal(parseAtlas('p.png\nsize: 8, 4\nr\nbounds: 0, 0, 2, 6\nrotate: 90\n').regions[0].u2, 6 / 8);
  assert.throws(() => parseAtlas('p.png\nsize: 4, 8\nr\nbounds: 0, 0, 2, 6\nrotate: 90\n'), /outside page/);
  assert.throws(() => parseAtlas('p.png\nsize: 8, 8\nr\nbounds: 0, 0, 4, 4\nrotate: 45\n'), /rotate "45"/);
  assert.throws(() => parseAtlas('size: 8, 8\n'), /before a page name/);
  assert.throws(() => parseAtlas('p.png\nr\nbounds: 0, 0, 4, 4\n'), /has no size/);
  assert.throws(() => parseAtlas('p.png\nsize: 8, 8\nr\nbounds: 0, 0, 4\n'), /bounds must have 4 values/);
});

test('rig exposes bones, slots, skins, animations and event definitions', () => {
  assert.deepEqual(
    rig.bones.map(bone => [bone.name, bone.parent]),
    json.bones.map(bone => [bone.name, bone.parent ?? null])
  );
  assert.deepEqual(
    rig.slots.map(slot => slot.name),
    json.slots.map(slot => slot.name)
  );
  assert.equal(rig.slots[6].blend, 'additive');
  assert.deepEqual(rig.skins, ['default', 'alt']);
  for (const entry of rig.animations) {
    assert.equal(entry.duration, data.findAnimation(entry.name).duration, entry.name);
  }
  assert.deepEqual(rig.events(), [
    { name: 'step', int: 1, float: 0.5, string: 'left' },
    { name: 'cue', int: 0, float: 0, string: '' }
  ]);
  assert.equal(rig.eventDefinitions, rig.events());
  assert.equal(rig.skeleton.spine, '4.3.13');
  assert.ok(Object.isFrozen(rig.bones[0]));
});

test('setup pose matches spine-core for both skins and a skeleton transform', () => {
  const tight = { tolerance: 1e-4, localTolerance: () => 1e-9 };
  comparePose(rig.pose(), spinePose(data), { label: 'setup', ...tight });
  comparePose(rig.pose({ skin: 'alt' }), spinePose(data, { skin: 'alt' }), { label: 'setup', ...tight });
  const placed = { x: 30, y: -12, scaleX: -1.5, scaleY: 0.75 };
  comparePose(rig.pose(placed), spinePose(data, placed), { label: 'setup', ...tight });
  const hidden = rig.pose().draws.map(draw => draw.slot);
  assert.ok(!hidden.includes('hidden'), 'a slot without an attachment is not drawn');
});

for (const name of ['linear', 'stepped']) {
  test(`${name} keys match spine-core on every timeline`, () => {
    const options = { label: name, tolerance: 1e-4, localTolerance: () => FLOAT32_TOLERANCE };
    for (const time of SAMPLE_TIMES) {
      comparePose(rig.pose({ animation: name, time }), spinePose(data, { animation: name, time }), options);
    }
    const placed = { animation: name, time: 0.9, skin: 'alt', x: 5, scaleX: 1.25 };
    comparePose(rig.pose(placed), spinePose(data, placed), options);
  });
}

test('a key applies from its exact time on', () => {
  const hip = time => rig.pose({ animation: 'stepped', time }).bones[BONE_INDEX.hip].rotation;
  // A key's time is a 32-bit float, as in the runtimes: 0.4 is stored just above 0.4.
  assert.equal(hip(Math.fround(0.4)), 15 + 25);
  assert.equal(hip(0.3999), 15);
  assert.equal(hip(1), 15 - 30);
});

// spine-core evaluates a Bézier key from a fixed number of points along the curve, joined by straight lines, so it
// departs from the exact cubic by up to about 1% of a key's value range for the handles used here (0.6% for a
// plain ease-in-out, 1.5% for very steep handles; see the dense measurement below). MotionForge solves the cubic
// exactly, so the comparison allows 1% of the value range of the key segment being sampled.
const BEZIER_TOLERANCE = 0.01;

test('Bézier keys stay within 1% of each key segment range of spine-core', () => {
  const bezier = json.animations.bezier;
  for (const time of SAMPLE_TIMES) {
    const ranges = segmentRanges(bezier, time);
    const localTolerance = (bone, key) => BEZIER_TOLERANCE * (ranges.get(`${bone}.${key}`) ?? 0) + FLOAT32_TOLERANCE;
    const mine = rig.pose({ animation: 'bezier', time });
    const reference = spinePose(data, { animation: 'bezier', time });
    // World values follow from the local ones, and the local differences compound down a bone chain (the arm sits
    // under three Bézier-driven rotations), so world matrices and vertices get 1% of the setup bounding box (260).
    comparePose(mine, reference, {
      label: 'bezier',
      tolerance: BEZIER_TOLERANCE * 260,
      localTolerance,
      colorTolerance: BEZIER_TOLERANCE
    });
  }
  // The exact solution is a true cubic: at parameter 0.5 the curve passes through the handle-weighted average.
  const [key0, key1] = bezier.bones.head.rotate;
  const [cx1, cy1, cx2, cy2] = key0.curve;
  const t = 0.125 * key0.time + 0.375 * cx1 + 0.375 * cx2 + 0.125 * key1.time;
  const expected = 0.125 * key0.value + 0.375 * cy1 + 0.375 * cy2 + 0.125 * key1.value;
  const head = rig.pose({ animation: 'bezier', time: t }).bones[BONE_INDEX.head];
  assert.ok(Math.abs(head.rotation - (json.bones[BONE_INDEX.head].rotation + expected)) < 1e-9);
});

test('dense Bézier measurement against spine-core for several handle shapes', t => {
  const shapes = {
    'ease-in-out': [0.25, 0, 0.75, 1],
    fixture: [0.3, -0.15, 0.62, 1.1],
    steep: [0.5, -0.5, 0.5, 1.5]
  };
  for (const [shape, [hx1, hy1, hx2, hy2]] of Object.entries(shapes)) {
    const curve = [0.8 * hx1, 100 * hy1, 0.8 * hx2, 100 * hy2];
    const single = {
      skeleton: { spine: '4.3.13' },
      bones: [{ name: 'root' }, { name: 'b', parent: 'root' }],
      animations: {
        a: {
          bones: {
            b: {
              rotate: [
                { time: 0, value: 0, curve },
                { time: 0.8, value: 100 }
              ]
            }
          }
        }
      }
    };
    const mine = createRig(single, atlas);
    const reference = spineData(single);
    const skeleton = new spine.Skeleton(reference);
    let max = 0;
    for (let i = 0; i <= 400; i++) {
      const time = (0.8 * i) / 400;
      skeleton.setupPose();
      applyReference(reference, 'a', skeleton, time, time);
      const rotation = mine.pose({ animation: 'a', time }).bones[1].rotation;
      max = Math.max(max, Math.abs(rotation - skeleton.bones[1].pose.rotation));
    }
    record(`bezier dense ${shape} (% of range)`, max);
    t.diagnostic(`Bézier ${shape}: worst difference ${max.toFixed(3)}% of the key range`);
    assert.ok(max < 1.6, `${shape}: ${max}% of the key range`);
  }
});

test('draw order, attachment switches, colour fades and hidden slots follow the animation', () => {
  const at = time => rig.pose({ animation: 'linear', time });
  assert.deepEqual(
    at(0.6).draws.map(draw => draw.slot),
    // tail moves from 0 to 4 and head from 5 to 2; the others keep their setup order around them.
    ['leg', 'torso', 'head', 'cloth', 'tail', 'arm', 'fx']
  );
  assert.equal(at(Math.fround(0.6)).draws.find(draw => draw.slot === 'arm').attachment, 'arm-alt');
  assert.equal(at(1.3).draws.find(draw => draw.slot === 'arm').attachment, 'arm');
  assert.ok(!at(1.45).draws.some(draw => draw.slot === 'head'), 'a null attachment key hides the slot');
  assert.ok(!at(1.5).draws.some(draw => draw.slot === 'fx'), 'alpha 0 is not drawn');
  // Deform keys move both meshes away from their setup shape.
  for (const slot of ['tail', 'cloth']) {
    const setup = rig.pose().draws.find(draw => draw.slot === slot);
    const moved = rig.pose({ animation: 'linear', time: 0.55 }).draws.find(draw => draw.slot === slot);
    const shifted = rig.pose({ animation: 'linear', time: 0.55, mix: { animation: 'linear', time: 0.55, alpha: 0 } });
    assert.deepEqual(shifted.draws.find(draw => draw.slot === slot).positions, moved.positions);
    assert.ok(maxDifference(setup.positions, moved.positions) > 1, `${slot} is deformed`);
  }
  const fx = at(0.4).draws.find(draw => draw.slot === 'fx');
  assert.equal(fx.blend, 'additive');
  assert.equal(fx.type, 'region');
  assert.equal(fx.vertexCount, 4);
  // Holds before the first key and after the last.
  assert.deepEqual(at(-1).bones, at(0).bones);
  assert.deepEqual(at(9).bones, at(1.5).bones);
});

test('mesh draws report type and vertex count and keep the JSON vertex order', () => {
  const draws = rig.pose().draws;
  const tail = draws.find(draw => draw.slot === 'tail');
  const cloth = draws.find(draw => draw.slot === 'cloth');
  assert.equal(tail.type, 'mesh');
  assert.equal(tail.vertexCount, 6);
  assert.equal(cloth.vertexCount, 6);
  assert.equal(cloth.page, 0);
  assert.equal(tail.page, 1);
  const bone = rig.pose().bones[BONE_INDEX.tail1];
  const vertices = json.skins[0].attachments.tail.tail.vertices;
  for (let i = 0; i < vertices.length; i += 2) {
    const x = bone.a * vertices[i] + bone.b * vertices[i + 1] + bone.worldX;
    const y = bone.c * vertices[i] + bone.d * vertices[i + 1] + bone.worldY;
    assert.ok(Math.abs(tail.positions[i] - x) < 1e-4 && Math.abs(tail.positions[i + 1] - y) < 1e-4, `vertex ${i / 2}`);
  }
  assert.deepEqual([...tail.triangles], json.skins[0].attachments.tail.tail.triangles);
});

test('the attachments option poses attachments not shown at setup, before the animation applies', () => {
  const options = { attachments: { arm: 'arm-alt', head: null } };
  const posed = rig.pose(options);
  assert.equal(posed.draws.find(draw => draw.slot === 'arm').attachment, 'arm-alt');
  assert.ok(!posed.draws.some(draw => draw.slot === 'head'));
  comparePose(posed, spinePose(data, options), { label: 'setup', tolerance: 1e-4, localTolerance: () => 1e-9 });
  const alt = rig.pose({ skin: 'alt', attachments: { head: 'head', hidden: null } });
  comparePose(alt, spinePose(data, { skin: 'alt' }), { label: 'setup', tolerance: 1e-4, localTolerance: () => 1e-9 });
  // The animation's attachment timeline still applies afterwards.
  const animated = rig.pose({ animation: 'linear', time: 0.1, ...options });
  assert.equal(animated.draws.find(draw => draw.slot === 'arm').attachment, 'arm');
  assert.equal(animated.draws.find(draw => draw.slot === 'head').attachment, 'head');
  assert.throws(() => rig.pose({ attachments: { nope: 'arm' } }), /slot "nope" is not defined/);
  assert.throws(() => rig.pose({ attachments: { arm: 'head' } }), /attachment "head" is not defined for slot "arm"/);
  assert.throws(() => rig.pose({ attachments: { arm: 3 } }), /attachment name or null/);
});

test('events match spine-core for plain and looping windows', () => {
  const windows = [
    [-1, 0, false],
    [-1, 0.5, false],
    [0, 0.5, false],
    [0.5, 1.4, false],
    [0.2, 1.6, false],
    [1.2, 1.7, true],
    [1.4, 1.5, true],
    [1.5, 2, true],
    [0.6, 1.4, true],
    // Wrapped windows (`to < from`), as a player that reduces time modulo the duration passes them.
    [1.4, 0.1, true],
    [1.2, 0.5, true],
    [0.6, 0, true],
    [1, 0.4, true]
  ];
  for (const [from, to, loop] of windows) {
    const skeleton = spineSkeleton(data);
    const fired = [];
    applyReference(data, 'linear', skeleton, from, to, { loop, events: fired });
    const reference = fired.map(event => ({
      time: event.time,
      name: event.data.name,
      int: event.intValue,
      float: event.floatValue,
      string: event.stringValue
    }));
    const mine = rig.events({ animation: 'linear', from, to, loop });
    assert.deepEqual(mine, reference, `window ${from}..${to} loop ${loop}`);
  }
  // Several loops in one window, in time order.
  const many = rig.events({ animation: 'linear', from: 0, to: 3.2, loop: true });
  assert.deepEqual(
    many.map(event => `${event.time}:${event.name}`),
    // Duration 1.5: occurrences at 0.5, 0.5, 1.5 | 1.5, 2.0, 2.0, 3.0 | 3.0 (the window ends at 3.2).
    ['0.5:cue', '0.5:step', '1.5:step', '0:step', '0.5:cue', '0.5:step', '1.5:step', '0:step']
  );
  assert.deepEqual(rig.events({ animation: 'linear', from: 1, to: 0.5 }), []);
  assert.throws(() => rig.events({ animation: 'linear', from: 0, to: 1e9, loop: true }), RangeError);
});

test('mix blends local bone values toward a second animation', () => {
  for (const [timeA, timeB, alpha] of [
    [0.2, 0.7, 0.35],
    [1, 0, 0.8],
    [0.5, 0.5, 0],
    [0.5, 0.25, 1]
  ]) {
    const mine = rig.pose({ animation: 'mixA', time: timeA, mix: { animation: 'mixB', time: timeB, alpha } });
    const skeleton = spineSkeleton(data);
    applyReference(data, 'mixA', skeleton, timeA, timeA);
    applyReference(data, 'mixB', skeleton, timeB, timeB, { alpha, from: spine.MixFrom.current });
    skeleton.updateWorldTransform(spine.Physics.none);
    const options = { label: 'mix', tolerance: 1e-4, localTolerance: () => FLOAT32_TOLERANCE };
    comparePose(mine, spineOutput(skeleton), options);
  }
  // Rotation takes the shortest turn: 170 and -170 meet at 180, not 0.
  const turn = createRig(
    {
      skeleton: { spine: '4.3.13' },
      bones: [{ name: 'root' }, { name: 'b', parent: 'root' }],
      animations: {
        a: { bones: { b: { rotate: [{ time: 0, value: 170 }] } } },
        b: { bones: { b: { rotate: [{ time: 0, value: -170 }] } } }
      }
    },
    atlas
  );
  const half = turn.pose({ animation: 'a', mix: { animation: 'b', alpha: 0.5 } }).bones[1];
  assert.ok(Math.abs(Math.abs(half.rotation) - 180) < 1e-9, `rotation ${half.rotation}`);
  assert.ok(Math.abs(half.a + 1) < 1e-9);
  assert.throws(() => turn.pose({ mix: { animation: 'b', alpha: 2 } }), /alpha/);
});

test('a 4.1 skeleton with the "transform" inherit key poses the same as 4.3', () => {
  const older = skeletonJson('4.1.24');
  for (const bone of older.bones) bone.transform = 'normal';
  const rig41 = createRig(older, ATLAS_TEXT);
  assert.deepEqual(rig41.pose({ animation: 'bezier', time: 0.77 }), rig.pose({ animation: 'bezier', time: 0.77 }));
});

test('features outside the subset are refused with a message naming them', () => {
  const refuse = (mutate, pattern) => {
    const copy = skeletonJson();
    mutate(copy);
    assert.throws(() => createRig(copy, atlas), pattern);
  };
  refuse(copy => {
    copy.ik = [{ name: 'arm-ik', bones: ['arm', 'hand'], target: 'head' }];
  }, /IK constraint "arm-ik" is outside the MotionForge subset/);
  refuse(copy => {
    copy.constraints = [{ type: 'ik', name: 'leg-ik', bones: ['tail1'], target: 'tail2' }];
  }, /IK constraint "leg-ik"/);
  refuse(copy => {
    copy.constraints = [{ type: 'physics', name: 'sway', bone: 'tail2' }];
  }, /physics constraint "sway"/);
  refuse(copy => {
    copy.skins[0].attachments.fx.clip = { type: 'clipping', end: 'fx', vertexCount: 3, vertices: [0, 0, 1, 0, 0, 1] };
  }, /clipping attachments are outside the MotionForge subset/);
  refuse(copy => {
    copy.bones[2].inherit = 'noScale';
  }, /bone "chest": inherit mode "noScale" is not supported/);
  refuse(copy => {
    copy.bones[3].transform = 'onlyTranslation';
  }, /bone "head": inherit mode "onlyTranslation"/);
  refuse(copy => {
    copy.skeleton.spine = '3.8.99';
  }, /spine version "3.8.99" is not supported/);
  refuse(copy => {
    copy.skins[0].attachments.tail.tail.sequence = { count: 2 };
  }, /sequences/);
  refuse(copy => {
    copy.skins[0].attachments.fx.link = { type: 'linkedmesh', parent: 'cloth' };
  }, /linked meshes/);
  refuse(copy => {
    copy.animations.linear.ik = { 'arm-ik': [{ time: 0 }] };
  }, /IK constraint timelines/);
  refuse(copy => {
    copy.slots[0].dark = '000000';
  }, /two-colour tinting/);
  refuse(copy => {
    copy.animations.linear.bones.hip.translatex = [{ time: 0, value: 1 }];
  }, /overlaps another timeline on x/);
  refuse(copy => {
    copy.animations.linear.bones.hip.rotate[1].curve = [0.1, 0.2];
  }, /needs 4 numbers/);
  refuse(copy => {
    copy.animations.linear.bones.hip.rotate[2].time = 0.1;
  }, /time order/);
  refuse(copy => {
    copy.skins[0].attachments.cloth.cloth.vertices[0] = 9;
  }, /influence count/);
  refuse(copy => {
    copy.animations.linear.attachments.default.tail.tail.deform[1].offset = 10;
  }, /exceeds the 12 deform values/);
  refuse(copy => {
    copy.skins[0].attachments.leg.leg.path = 'nope';
  }, /atlas region "nope" is not in the atlas/);
});

test('worst differences against spine-core', t => {
  for (const [category, value] of [...worst].sort()) t.diagnostic(`${category}: ${value.toExponential(2)}`);
  assert.ok(worst.size > 0);
});
