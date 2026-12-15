// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { importDragonBones } from '../server/dragonbones-import.mjs';
import { createBonesRig, createBonesPlayer } from '../public/runtime/egret-bones.mjs';

function fixture() {
  const atlas = {
    imagePath: 'original.png',
    width: 64,
    height: 32,
    SubTexture: [
      {
        name: 'hero/banner',
        x: 1,
        y: 2,
        width: 8,
        height: 4,
        frameX: -2,
        frameY: -1,
        frameWidth: 12,
        frameHeight: 8,
        rotated: true
      },
      { name: 'blue', x: 6, y: 1, width: 8, height: 8 }
    ]
  };
  const clip = {
    name: 'wave',
    duration: 12,
    playTimes: 1,
    frame: [
      { duration: 3 },
      { duration: 9, event: 'wave-start', events: [{ name: 'score', ints: [5], floats: [1.25], strings: ['旗'] }] }
    ],
    bone: [
      {
        name: 'root',
        translateFrame: [
          { duration: 6, tweenEasing: 0 },
          { duration: 6, x: 8, y: 4 }
        ]
      },
      {
        name: 'tip',
        rotateFrame: [
          { duration: 6, rotate: 0, tweenEasing: 0 },
          { duration: 6, rotate: 90 }
        ],
        scaleFrame: [{ duration: 6 }, { duration: 6, x: 2 }]
      }
    ],
    slot: [
      {
        name: 'flag',
        displayFrame: [
          { duration: 6, value: 0 },
          { duration: 3, value: 1 },
          { duration: 3, value: -1 }
        ],
        colorFrame: [
          { duration: 6, value: { aM: 100 }, tweenEasing: 0 },
          { duration: 6, value: { aM: 20, bM: 0 } }
        ]
      }
    ]
  };
  const arm = {
    name: 'rider',
    type: 'Armature',
    frameRate: 12,
    aabb: { x: -3, y: -12, width: 24, height: 40 },
    bone: [
      { name: 'tip', parent: 'root', length: 8, transform: { x: 2, y: -5 } },
      { name: 'root', transform: { x: 7, y: 8 } }
    ],
    slot: [{ name: 'flag', parent: 'tip', blendMode: 'add' }],
    skin: [
      {
        name: '',
        slot: [
          {
            name: 'flag',
            display: [{ name: 'red', path: 'hero/banner', pivot: { x: 0.25, y: 0.25 } }, { name: 'blue' }]
          }
        ]
      }
    ],
    animation: [clip]
  };
  const skeleton = { name: 'parade', version: '5.5', frameRate: 24, armature: [arm] };
  return { skeleton, arm, clip, atlas };
}

function convert({ skeleton, atlas }) {
  const converted = importDragonBones(skeleton, atlas, { page: 'sheet.png' });
  return { ...converted, rig: createBonesRig(converted.document, converted.atlasText) };
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-5, actual + ' != ' + expected);
}

test('DragonBones keeps bone ancestry, trimmed clockwise atlas pixels and pivots through the Wing runtime', () => {
  const source = fixture(),
    original = structuredClone(source);
  const { document, atlasText, rig } = convert(source);
  assert.deepEqual(source, original);
  assert.equal(document.format, 'egret.bones/1');
  assert.deepEqual(document.skeleton, { x: -3, y: -28, width: 24, height: 40, fps: 12 });
  assert.match(atlasText, /^sheet\.png\n/);
  assert.doesNotMatch(atlasText, /original\.png/);
  assert.deepEqual(
    document.bones.map(b => b.name),
    ['root', 'tip']
  );
  const { bones, draws } = rig.pose();
  near(bones[1].worldX, 9);
  near(bones[1].worldY, -3);
  assert.equal(draws[0].blend, 'additive');
  // Image left/top in the source game were (9 + 2 - 3, 3 + 1 - 2).
  assert.deepEqual([...draws[0].positions], [8, -6, 8, -2, 16, -2, 16, -6]);
  assert.deepEqual([...draws[0].uvs], [1 / 64, 2 / 32, 5 / 64, 2 / 32, 5 / 64, 10 / 32, 1 / 64, 10 / 32]);
});

test('Split timelines preserve source frame rate, event values, discrete displays and held clip length', () => {
  const { document, rig } = convert(fixture());
  const pose = time => rig.pose({ animation: 'wave', time });
  const half = pose(0.25);
  near(half.bones[1].rotation, -45);
  near(half.bones[1].worldX, 13);
  near(half.bones[1].worldY, -5);
  near(half.bones[1].scaleX, 1);
  near(half.draws[0].color[3], 0.6);
  near(pose(0.5).bones[1].scaleX, 2);
  assert.equal(pose(0.5).draws[0].attachment, 'blue');
  assert.equal(pose(0.75).draws.length, 0);
  near(pose(1).bones[1].rotation, -90);
  assert.equal(rig.animations[0].duration, 1);
  assert.equal(document.animations.wave.bones.root.translatey.at(-1).value, -4);
  assert.equal(rig.events({ animation: 'wave', from: 0, to: 0.24 }).length, 0);
  const events = rig.events({ animation: 'wave', from: 0, to: 0.25 });
  assert.deepEqual(
    events.map(event => event.name),
    ['wave-start', 'score']
  );
  assert.deepEqual([events[1].int, events[1].float, events[1].string], [5, 1.25, '旗']);
});

test('Combined frames and default action retain loop interpolation and the short rotation arc', () => {
  const source = fixture();
  source.arm.defaultActions = [{ gotoAndPlay: 'idle' }];
  source.arm.animation.push({
    name: 'idle',
    duration: 12,
    playTimes: 0,
    bone: [
      {
        name: 'tip',
        frame: [
          { duration: 6, transform: { x: 2, skX: 170, skY: 170 }, curve: [0.2, 0.2, 0.8, 0.8] },
          { duration: 6, transform: { x: 10, skX: -170, skY: -170 }, tweenEasing: 0 }
        ]
      }
    ]
  });
  const { document, rig } = convert(source);
  assert.equal(Object.keys(document.animations)[0], 'idle');
  for (const time of [0.25, 0.75]) {
    const bone = rig.pose({ animation: 'idle', time }).bones[1];
    near(Math.abs(bone.rotation), 180);
    near(bone.worldX, 15);
  }
  assert.deepEqual(document.animations.idle.bones.tip.translatex[0].curve, [0.1, 3.6, 0.4, 8.4]);
});

test('A static rig without exported bounds measures its setup pose and a single frame lasts one tick', () => {
  const source = fixture();
  delete source.arm.aabb;
  source.arm.animation = [{ name: 'still', duration: 0 }];
  const { document, rig } = convert(source);
  assert.equal(document.skeleton.width, 8);
  assert.equal(document.skeleton.height, 4);
  near(rig.animations[0].duration, 1 / 12);
  assert.equal(rig.pose({ animation: 'still', time: 0.05 }).draws.length, 1);
});

test('Reject unsupported armatures, invalid transforms, duplicate keys and unsafe file references', () => {
  for (const [pattern, change] of [
    [/5\.x/, s => (s.skeleton.version = '4.5')],
    [/armature/i, s => s.skeleton.armature.push(s.arm)],
    [/IK/i, s => (s.arm.ik = [{ name: 'hand' }])],
    [/inheritScale/, s => (s.arm.bone[0].inheritScale = false)],
    [/parent/, s => (s.arm.bone[0].parent = 'lost')],
    [/cycl/i, s => (s.arm.bone[1].parent = 'tip')],
    [/display|image|mesh/, s => (s.arm.skin[0].slot[0].display[0].type = 'mesh')],
    [/missing|region/, s => (s.arm.skin[0].slot[0].display[0].path = 'absent')],
    [/region|width|frameX/, s => (s.atlas.SubTexture[0].frameX = -6)],
    [/region|height|width/, s => (s.atlas.SubTexture[0].width = 31)],
    [/name|region/, s => (s.atlas.SubTexture[1].name = 'bad\nfake.png')],
    [/duplicate/, s => (s.atlas.SubTexture[1].name = 'hero/banner')],
    [/name/, s => (s.clip.name = '__proto__')],
    [/duplicate/, s => s.clip.bone.push(s.clip.bone[0])],
    [/duration|frame/, s => (s.clip.bone[0].translateFrame[0].duration = 13)],
    [/duration|frame/, s => (s.clip.frame[0].duration = 0)],
    [/curve/, s => (s.clip.bone[0].translateFrame[0].curve = [1, 0, -1, 0])],
    [/frame/, s => (s.clip.frame = {})],
    [/frame/, s => (s.clip.bone = [{ name: 'root', frame: false }])],
    [/ffd/, s => (s.clip.ffd = [{}])],
    [/ints/, s => (s.clip.frame[1].events[0].ints = [1, 2])],
    [/finite|number|translate/, s => (s.clip.bone[0].translateFrame[0].y = Infinity)],
    [/bone/, s => (s.arm.bone = Array(257).fill(s.arm.bone[0]))]
  ]) {
    const source = fixture();
    change(source);
    assert.throws(() => importDragonBones(source.skeleton, source.atlas), pattern);
  }
  const { skeleton, atlas } = fixture();
  for (const page of ['../out.png', 'a\\b.png', 'a.png\nnew.png', 'C:evil.png', 'a.png?x', 'a.jpg', 'CON.png', ''])
    assert.throws(() => importDragonBones(skeleton, atlas, { page }), /png/i);
});

test('A serialized Wing clip fires exactly once and keeps its final pose with its own clock', () => {
  const source = fixture();
  source.clip.frame[0].event = 'begin';
  source.clip.bone[0].translateFrame[0].tweenEasing = -1;
  const { document, atlasText } = convert(source);
  const player = createBonesPlayer(createBonesRig(JSON.parse(JSON.stringify(document)), atlasText));
  try {
    player.play('wave', { loop: false });
    assert.deepEqual(
      player.update(0.125).map(e => e.name),
      ['begin']
    );
    player.update(0.01);
    assert.deepEqual(
      player.update(0.115).map(e => e.name),
      ['wave-start', 'score']
    );
    near(player.pose().bones[0].worldX, 9);
    assert.deepEqual(player.update(0.75), []);
    assert.equal(player.complete, true);
    assert.equal(player.pose().draws.length, 0);
    assert.deepEqual(player.update(1), []);
  } finally {
    player.dispose();
  }
});

test('A rotated and scaled display keeps the authored pivot fixed', () => {
  const source = fixture();
  source.arm.skin[0].slot[0].display[0].transform = { rotate: 90, scX: 2, scY: 3 };
  const { rig } = convert(source);
  const p = rig.pose().draws[0].positions;
  // Top-left trim pixel is (-1,-1) from pivot, becomes (3,-2) after scale and clockwise turn.
  near(p[2], 12);
  near(p[3], -1);
});
