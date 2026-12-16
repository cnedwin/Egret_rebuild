// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';

const atlas = 'bird.png\nsize: 16,16\nwing\nbounds: 0,0,16,16\n';
const compile = animations =>
  createBonesRig(
    {
      format: 'egret.bones/1',
      skeleton: {},
      bones: [{ name: 'root' }],
      slots: [{ name: 'part', bone: 'root', attachment: 'wing' }],
      skins: [{ name: 'default', attachments: { part: { wing: { width: 16, height: 16 } } } }],
      animations
    },
    atlas
  );

const stride = 9 * 2; // Nine interior (time, value) pairs per channel per interval.
const limit = Math.floor((256 * 1024) / (stride * Float64Array.BYTES_PER_ELEMENT));
function turns(intervals) {
  const rotate = Array.from({ length: intervals }, (_, i) => ({
    time: i,
    value: i,
    curve: [i + 0.2, i - 1, i + 0.8, i + 2]
  }));
  rotate.push({ time: intervals, value: intervals });
  return { bones: { root: { rotate } } };
}

test('oversized and small Bézier timelines produce the same first interval across the rig budget', () => {
  const rig = compile({
    oversized: turns(limit + 1),
    most: turns(limit - 1),
    tooBig: turns(2),
    fits: turns(1),
    full: turns(1)
  });
  for (const animation of ['oversized', 'most', 'tooBig', 'full']) {
    assert.deepEqual(rig.pose({ animation, time: 0.37 }), rig.pose({ animation: 'fits', time: 0.37 }));
  }
});

test('cached and fallback samples agree exactly at duplicate keys and across independent Bézier channels', () => {
  const move = {
    bones: {
      root: {
        translate: [
          { time: 0.1, x: 1, y: -1, curve: [0.1, 9, 0.1, 9, 0.95, -30, -0.4, 8] },
          { time: 0.5, x: 4, y: -8, curve: 'stepped' },
          { time: 0.7, x: 2, y: 3, curve: [0.7, 2, 0.7, 2, 0.7, 3, 0.7, 3] },
          { time: 0.7, x: 7, y: -2, curve: [1.2, -10, 0.6, 14, 0.8, 7, 0.9, 4] },
          { time: 1, x: 10, y: 11 },
          { time: 1.25, x: 0, y: 0 }
        ],
        rotate: [
          { value: 3, curve: [0.5, 45, 0.5, 45] },
          { time: 1, value: 90 }
        ]
      }
    }
  };
  const warm = turns(limit);
  const cached = compile({ move, warm });
  const fallback = compile({ warm, move });
  const times = Array.from({ length: 301 }, (_, i) => i / 240);
  for (const key of [0.1, 0.5, 0.7, 1, 1.25]) {
    const t = Math.fround(key);
    times.push(t - Number.EPSILON, t, t + Number.EPSILON);
  }
  for (const time of times) {
    const options = { animation: 'move', time };
    assert.deepEqual(cached.pose(options), fallback.pose(options), 'sample at ' + time);
  }
  const x = time => cached.pose({ animation: 'move', time }).bones[0].x;
  assert.equal(x(0.05), 0);
  assert.equal(x(0.6), 4);
  assert.equal(x(Math.fround(0.7)), 7);
  assert.equal(x(1.125), 5);
});

test('rigid CPU samples match general draws with hidden slots, signed scales, shear and wardrobe changes', () => {
  const attachment = { width: 16, height: 16, rotation: -25, scaleY: -1, color: 'ffff8099' };
  const rig = createBonesRig(
    {
      format: 'egret.bones/1',
      skeleton: {},
      bones: [
        { name: 'root', x: 4, shearX: 12 },
        { name: 'tip', parent: 'root', rotation: -15, y: 7 }
      ],
      slots: [
        { name: 'empty', bone: 'tip' },
        { name: 'hidden', bone: 'root', attachment: 'wing', color: 'ffffff00' },
        { name: 'part', bone: 'tip', attachment: 'wing', color: 'ac95de82', blend: 'additive' }
      ],
      skins: [
        {
          name: 'day',
          attachments: {
            hidden: { wing: attachment },
            part: { wing: attachment, other: { ...attachment, path: 'wing', x: 3 } }
          }
        }
      ],
      animations: {
        wave: { bones: { tip: { rotate: [{ value: 12 }, { time: 1, value: 91 }] } } },
        change: { slots: { part: { attachment: [{ time: 0.2, name: 'other' }] } } }
      }
    },
    atlas
  );
  for (const time of [0, 0.25, 0.5, 1]) {
    const options = { animation: 'wave', time, scaleX: -1.5, scaleY: 0.5, x: 8, y: -4 };
    const direct = rig.pose(options);
    const expected = rig.pose({ ...options, attachments: {} });
    assert.deepEqual(direct, expected);
    assert.deepEqual(direct, rig.renderPose(options));
    assert.equal(direct.draws.length, 1);
    assert.equal(direct.draws[0].blend, 'additive');
    for (const key of ['positions', 'uvs', 'triangles', 'color']) direct.draws[0][key].fill(0);
    assert.deepEqual(rig.pose(options), expected);
    assert.equal(rig.pose({ ...options, attachments: { part: null } }).draws.length, 0);
  }
  assert.equal(rig.pose({ animation: 'change', time: 0.5 }).draws[0].attachment, 'other');
  assert.equal(rig.pose().draws[0].attachment, 'wing');
  assert.throws(() => rig.pose({ attachments: { part: 'absent' } }), /not defined/);
});
