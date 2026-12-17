// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { planBones7 } from '../../tools/egret-migrate/bones7.mjs';
import { createBonesRig } from '../../Wing/public/runtime/egret-bones.mjs';
import assert from 'node:assert/strict';
import * as sdk from '@egret/engine';
import { convertDragonBones } from '../../tools/egret-migrate/dragonbones.mjs';
import { createLegacyBones } from '../../tools/egret-migrate/legacy-bones.mjs';
import { createLegacyBindings } from '../../tools/egret-migrate/legacy-web.mjs';
import { androidEnvironment } from '../../tools/egret-migrate/compat/host-environment.mjs';

// Original region rig: two bones, two slots in explicit draw order and independent transform channels.
function fixture() {
  return {
    skeleton: {
      name: 'fighter',
      version: '5.5',
      compatibleVersion: '5.5',
      frameRate: 8,
      armature: [
        {
          name: 'actor',
          type: 'Armature',
          bone: [
            { name: 'hand', parent: 'body', transform: { x: 4 } },
            { name: 'body', transform: { x: 10, y: 20 } }
          ],
          slot: [
            { name: 'weapon', parent: 'hand' },
            { name: 'shirt', parent: 'body' }
          ],
          skin: [
            {
              name: '',
              slot: [
                { name: 'weapon', display: [{ name: 'blade', transform: { x: 2 } }] },
                { name: 'shirt', display: [{ name: 'cloth' }] }
              ]
            }
          ],
          animation: [
            {
              name: 'swing',
              duration: 8,
              playTimes: 1,
              bone: [
                {
                  name: 'body',
                  translateFrame: [
                    { duration: 4, x: 0, tweenEasing: 0 },
                    { duration: 4, x: 8 }
                  ]
                },
                {
                  name: 'hand',
                  rotateFrame: [
                    { duration: 4, rotate: 0, tweenEasing: 0 },
                    { duration: 4, rotate: 90 }
                  ],
                  scaleFrame: [
                    { duration: 4, x: 1, y: 1, tweenEasing: -2 },
                    { duration: 4, x: 2, y: 1 }
                  ]
                }
              ],
              slot: [
                {
                  name: 'weapon',
                  displayFrame: [
                    { duration: 4, value: 0 },
                    { duration: 4, value: -1 }
                  ]
                },
                {
                  name: 'shirt',
                  colorFrame: [
                    { duration: 4, value: { aM: 100 }, tweenEasing: 0 },
                    { duration: 4, value: { aM: 50 } }
                  ]
                }
              ]
            },
            {
              name: 'idle',
              duration: 8,
              playTimes: 0,
              bone: [
                {
                  name: 'body',
                  frame: [
                    { duration: 4, transform: { x: 0 }, tweenEasing: 0 },
                    { duration: 4, transform: { x: 8 }, tweenEasing: 0 }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    atlas: {
      name: 'fighterAtlas',
      imagePath: 'fighter.png',
      width: 8,
      height: 8,
      SubTexture: [
        { name: 'blade', x: 0, y: 0, width: 4, height: 2, frameWidth: 6, frameHeight: 4, frameX: -1, frameY: -1 },
        { name: 'cloth', x: 4, y: 0, width: 4, height: 4 }
      ]
    }
  };
}

function closeTo(value, target) {
  assert.ok(Math.abs(value - target) < 1e-8, value + ' differs from ' + target);
}

async function host(rigs, width = 8, height = 8) {
  const engine = await sdk.createEngine({
    host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
  });
  const scope = engine.createScope();
  const type = sdk.createAssetType('original-rig-page', sdk.isTexture);
  let allocated = 0,
    released = 0;
  engine.assets.register(type, {
    async load() {
      allocated++;
      return sdk.createTexture(
        sdk.createImageData2D({ width, height, pixels: new Uint8Array(width * height * 4).fill(255) })
      );
    },
    dispose(value) {
      released++;
      value.dispose();
    }
  });
  const lease = scope.use(await engine.assets.acquire(sdk.createAssetRef(type, 'sheet')));
  const token = Object.freeze({});
  const dragonBones = createLegacyBones({
    rigs,
    sdk,
    game: { engine, stage: engine.stage, scope },
    getTexture: value => (value === token ? lease : undefined)
  });
  return { engine, scope, token, lease, dragonBones, counts: () => [allocated, released] };
}

function converted() {
  const { skeleton, atlas } = fixture();
  return convertDragonBones(skeleton, atlas);
}

test('a native host ignores a browser sampling flag even with a shared SDK that supports linear-srgb', async t => {
  const { engine, scope, lease } = await host();
  t.after(() => engine.dispose());
  const { api } = createLegacyBindings(
    sdk,
    {
      engine,
      scope,
      stage: engine.stage,
      pointer: { events: { tap: sdk.createEventType('tap') } },
      loadTexture: async () => lease
    },
    {
      width: 320,
      height: 180,
      projectId: 'p_native_bones',
      nativeBones: true,
      resources: {
        root: 'art/',
        configUrl: 'art/res.json',
        resources: [{ name: 'page', type: 'image', url: 'fighter.png' }]
      }
    },
    { environment: androidEnvironment(), boneCodeFilter: true, storage: () => ({}) }
  );
  await api.RES.loadConfig('art/res.json', 'art/');
  const factory = new api.dragonBones.EgretFactory();
  const data = converted();
  factory.parseDragonBonesData(data);
  factory.parseTextureAtlasData(data, await api.RES.getResAsync('page'));
  const actor = factory.buildArmatureDisplay('actor');
  const slot = actor.armature.getSlot('weapon');
  assert.equal(slot.display.sharedMaterial.filter, 'linear');
  slot.display.smoothing = false;
  assert.equal(slot.display.sharedMaterial.filter, 'nearest');
  slot.display.smoothing = true;
  assert.equal(slot.display.sharedMaterial.filter, 'linear');
  actor.dispose();
});

test('DragonBones region export becomes native parent-first descriptors with original slot order and trim pivots', () => {
  const descriptor = converted(),
    armature = descriptor.armatures[0];
  assert.equal(descriptor.schema, 'egret.migrate-bones/1');
  assert.deepEqual(
    armature.bones.map(bone => [bone.name, bone.parent]),
    [
      ['body', -1],
      ['hand', 0]
    ]
  );
  assert.deepEqual(
    armature.slots.map(slot => slot.name),
    ['weapon', 'shirt']
  );
  assert.deepEqual(armature.slots[0].attachments[0].anchor, [2, 1]);
  assert.deepEqual(
    armature.clips[0].boneTracks[0].translate.map(frame => frame.frame),
    [0, 4]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(descriptor)), descriptor);
});

test('early 5.0 local-transform flags and explicit authored slot z order are preserved', () => {
  const { skeleton, atlas } = fixture();
  skeleton.version = skeleton.compatibleVersion = '5.0';
  skeleton.isGlobal = 0;
  skeleton.armature[0].slot[1].z = 1;
  assert.deepEqual(
    convertDragonBones(skeleton, atlas).armatures[0].slots.map(slot => slot.name),
    ['weapon', 'shirt']
  );
  skeleton.armature[0].slot[1].z = 0;
  assert.throws(() => convertDragonBones(skeleton, atlas), /sort order/);
});

test('native factory plays a parent-composed rig on the real engine clock, retaining one texture and reusing display slots', async () => {
  const instance = await host();
  try {
    const data = converted();
    const factory = instance.dragonBones.EgretFactory.factory;
    assert.equal(factory, instance.dragonBones.EgretFactory.factory);
    assert.deepEqual(factory.parseDragonBonesData(data).armatureNames, ['actor']);
    assert.throws(() => factory.buildArmatureDisplay('actor'), /matching native atlas/);
    factory.parseTextureAtlasData(data, instance.token);
    // Metadata mutation after registration cannot alter the runtime's independent model.
    data.armatures[0].bones[0].bind[0] = 100;
    const display = factory.buildArmatureDisplay('actor'),
      { animation } = display;
    assert.strictEqual(display.getArmature().display, display);
    const blade = display.getChildAt(0),
      shirt = display.getChildAt(1);
    assert.equal(blade.name, 'weapon');
    assert.equal(shirt.name, 'shirt');
    assert.deepEqual(blade.sourceRect, { x: 0, y: 0, width: 4, height: 2 });
    instance.engine.stage.addChild(display);
    animation.play('swing');
    instance.engine.advanceTime(0);
    instance.engine.advanceTime(0.125);
    instance.engine.advanceTime(0.25);
    const pivot = blade.localToGlobal(2, 1);
    closeTo(pivot.x, 18 + Math.sqrt(2));
    closeTo(pivot.y, 20 + Math.sqrt(2));
    closeTo(blade.rotation, 45);
    closeTo(shirt.alpha, 0.75);
    // An off-stage instance remains attachable but does not advance while detached.
    instance.engine.stage.removeChild(display);
    instance.engine.advanceTime(0.375);
    closeTo(animation.currentTime, 0.25);
    instance.engine.stage.addChild(display);
    instance.engine.advanceTime(0.5);
    instance.engine.advanceTime(0.625);
    assert.equal(blade.visible, false);
    closeTo(shirt.alpha, 0.5);
    instance.engine.advanceTime(0.75);
    instance.engine.advanceTime(0.875);
    instance.engine.advanceTime(1);
    instance.engine.advanceTime(1.125);
    assert.equal(animation.isCompleted, true);
    assert.equal(animation.isPlaying, false);
    assert.equal(animation.currentTime, 1);
    animation.play('idle', 0);
    assert.equal(blade.visible, true);
    assert.equal(display.getChildAt(0), blade);
    for (const time of [1.25, 1.375, 1.5, 1.625, 1.75, 1.875, 2, 2.125]) instance.engine.advanceTime(time);
    closeTo(animation.currentTime, 0);
    assert.equal(animation.isPlaying, true);
    closeTo(shirt.x, 10);
    animation.stop();
    instance.engine.advanceTime(2.25);
    closeTo(animation.currentTime, 0);
    display.dispose();
    assert.equal(blade.isDisposed, true);
    assert.equal(shirt.isDisposed, true);
    instance.engine.advanceTime(2.375);
    assert.deepEqual(instance.counts(), [1, 0]);
  } finally {
    await instance.engine.dispose();
  }
  assert.deepEqual(instance.counts(), [1, 1]);
});

test('native region conversion refuses unsupported DragonBones features rather than changing animations', () => {
  const changes = [
    [rig => (rig.skeleton.armature[0].bone[0].inheritScale = 'false'), /inheritScale/],
    [rig => (rig.skeleton.armature[0].bone[1].parent = 'hand'), /cyclic/],
    [rig => (rig.skeleton.armature[0].bone[0].inheritRotation = false), /inheritRotation/],
    [rig => (rig.skeleton.armature[0].slot[0].blendMode = 'invert'), /blending/],
    [rig => (rig.skeleton.armature[0].animation[0].scale = 2), /scaling/],
    [rig => (rig.skeleton.armature[0].animation[0].ffd = [{}]), /ffd/],
    [rig => (rig.skeleton.armature[0].ik = [{}]), /ik/],
    [rig => (rig.skeleton.armature[0].skin[0].slot[0].display[0].type = 'mesh'), /image-region/],
    [rig => (rig.atlas.SubTexture[0].rotated = 'yes'), /boolean/],
    [rig => (rig.atlas.SubTexture[0].x = 7), /finite number/],
    [rig => (rig.skeleton.armature[0].animation[0].bone[0].translateFrame[0].curve = [99]), /Bezier/],
    [rig => (rig.skeleton.armature[0].animation[0].bone[0].translateFrame[0].duration = 9), /after the clip/],
    [rig => (rig.skeleton.armature[0].animation[0].slot[1].colorFrame[0].value.aO = 10), /alpha offset/]
  ];
  for (const [change, message] of changes) {
    const rig = fixture();
    change(rig);
    assert.throws(
      () => convertDragonBones(rig.skeleton, rig.atlas),
      error => error.code === 'MIGRATE_DRAGONBONES_UNSUPPORTED' && message.test(error.message)
    );
  }
});

test('factory requires a matching converted page and refuses malformed neutral data before building a display', async () => {
  const instance = await host();
  try {
    const factory = instance.dragonBones.EgretFactory.factory;
    assert.throws(() => factory.parseDragonBonesData(fixture().skeleton), /converted native bone descriptor/);
    const data = converted();
    data.armatures[0].bones[0].parent = 1;
    assert.throws(() => factory.parseDragonBonesData(data), /hierarchy/);
    assert.throws(() => factory.parseTextureAtlasData(converted(), {}), /matching admitted page/);
    assert.equal(instance.engine.stage.numChildren, 0);
  } finally {
    await instance.engine.dispose();
  }
});

test('no-scale children follow the translated attachment point and mirrored facing without inheriting stretch', async () => {
  const instance = await host();
  try {
    const { skeleton, atlas } = fixture();
    const armature = skeleton.armature[0];
    armature.bone[0].inheritScale = false;
    armature.bone[0].transform.rotate = 30;
    armature.bone[1].transform = { x: 7, y: 9, rotate: 90, scX: 2, scY: -3 };
    armature.slot[0].blendMode = 'add';
    armature.animation = [{ name: 'freeze', duration: 0, playTimes: 1 }];
    const data = convertDragonBones(skeleton, atlas);
    const factory = instance.dragonBones.EgretFactory.factory;
    factory.parseDragonBonesData(data);
    factory.parseTextureAtlasData(data, instance.token);
    const display = factory.buildArmatureDisplay('actor');
    instance.engine.stage.addChild(display);
    display.animation.play('freeze');
    const blade = display.getChildAt(0);
    const origin = blade.localToGlobal(2, 1);
    closeTo(origin.x, 8);
    closeTo(origin.y, 17 + Math.sqrt(3));
    const x = blade.localToGlobal(3, 1);
    const y = blade.localToGlobal(2, 2);
    closeTo(x.x - origin.x, 0.5);
    closeTo(x.y - origin.y, Math.sqrt(3) / 2);
    closeTo(y.x - origin.x, Math.sqrt(3) / 2);
    closeTo(y.y - origin.y, -0.5);
    assert.equal(blade.blendMode, 'add');
    assert.equal(display.animation.totalTime, 1 / 8);
  } finally {
    await instance.engine.dispose();
  }
});

test('animated parent stretch moves the joint on every tick without stretching its sprite or local offset', async () => {
  const instance = await host();
  try {
    const { skeleton, atlas } = fixture();
    const armature = skeleton.armature[0];
    armature.bone[0].inheritScale = false;
    armature.animation = [
      {
        name: 'stretch',
        duration: 8,
        playTimes: 0,
        bone: [
          {
            name: 'body',
            scaleFrame: [
              { x: 1, y: 1, duration: 4, tweenEasing: 0 },
              { x: 3, y: 2, duration: 4 }
            ]
          }
        ]
      }
    ];
    const data = convertDragonBones(skeleton, atlas);
    const factory = instance.dragonBones.EgretFactory.factory;
    factory.parseDragonBonesData(data);
    factory.parseTextureAtlasData(data, instance.token);
    const actor = factory.buildArmatureDisplay('actor');
    instance.engine.stage.addChild(actor);
    actor.animation.play('stretch');
    const blade = actor.getChildAt(0);
    const cloth = actor.getChildAt(1);
    for (const [time, parentStretch] of [
      [0, 1],
      [0.125, 1.5],
      [0.25, 2],
      [0.375, 2.5],
      [0.5, 3]
    ]) {
      instance.engine.advanceTime(time);
      closeTo(cloth.scaleX, parentStretch);
      closeTo(blade.x, 10 + 4 * parentStretch + 2);
      closeTo(blade.y, 20);
      closeTo(blade.scaleX, 1);
      closeTo(blade.scaleY, 1);
    }
  } finally {
    await instance.engine.dispose();
  }
});

function planGuardian(change = () => {}, occupied = new Set()) {
  const read = kind =>
    JSON.parse(
      readFileSync(
        new URL('../fixtures/egret-migrate-eui/project/resource/guardian_' + kind + '.json', import.meta.url),
        'utf8'
      )
    );
  const skeleton = read('ske'),
    atlas = read('tex'),
    assets = [];
  change(skeleton.armature[0]);
  const descriptor = convertDragonBones(skeleton, atlas);
  const playback = planBones7({
    descriptor,
    skeleton,
    atlas,
    index: 0,
    page: 'art/guardian_tex.png',
    occupied,
    assets
  });
  return { descriptor, assets, playback };
}
test('Bones 7 shares a page and clock with legacy controls, including a finite last cycle and fades', async () => {
  const { descriptor, assets, playback } = planGuardian(a => {
    a.animation[1].playTimes = 2;
  });
  assert.equal(playback.mode, 'bones7', playback.reason);
  assert.equal(playback.version, '7.1.1');
  assert.equal(playback.clips[1].playTimes, 2);
  assert.equal(assets.length, 2);
  const rig = createBonesRig(JSON.parse(assets[0].bytes), assets[1].bytes.toString());
  let samples = 0;
  const instance = await host(
    new WeakMap([
      [
        descriptor,
        {
          snapshot: JSON.stringify(descriptor),
          rig: {
            pose(options) {
              samples++;
              return rig.pose(options);
            }
          }
        }
      ]
    ]),
    128,
    64
  );
  try {
    const { dragonBones, engine } = instance;
    const create = (name, data) => {
      const factory = dragonBones.EgretFactory.factory;
      factory.parseDragonBonesData(data, name);
      factory.parseTextureAtlasData(data, instance.token, name);
      const display = factory.buildArmatureDisplay('Guardian', name);
      engine.stage.addChild(display);
      return display;
    };
    const actor = create('native', descriptor),
      baseline = create('old', structuredClone(descriptor));
    const events = [];
    actor.hasEventListener = () => true;
    actor.dispatchEvent = e => {
      events.push(e.type);
      return true;
    };
    const compare = () => {
      assert.equal(actor.animation.currentTime, baseline.animation.currentTime);
      for (let i = 0; i < actor.numChildren; i++) {
        const a = actor.getChildAt(i),
          b = baseline.getChildAt(i);
        for (const k of ['x', 'y', 'scaleX', 'scaleY', 'rotation'])
          assert.ok(Math.abs(a[k] - b[k]) < 0.001, k + ' ' + a[k] + ' vs ' + b[k]);
      }
    };
    const both = fn => {
      for (const d of [actor, baseline]) fn(d.animation);
      compare();
    };
    both(a => a.play('idle'));
    engine.advanceTime(0);
    engine.advanceTime(0.1);
    assert.ok(samples > 0);
    both(a => a.fadeIn('strike', 0.1));
    const before = samples;
    for (let n = 2; n <= 32; n++) {
      engine.advanceTime(n / 10);
      compare();
    }
    assert.ok(samples > before);
    assert.equal(actor.animation.isCompleted, true);
    assert.equal(events.filter(e => e === dragonBones.EventObject.COMPLETE).length, 1);
    assert.equal(events.filter(e => e === dragonBones.EventObject.LOOP_COMPLETE).length, 2);
    both(a => a.gotoAndStopByFrame('strike', 3));
    both(a => a.play('idle'));
    both(a => a.stop());
    both(a => a.reset());
    actor.dispose();
    baseline.dispose();
  } finally {
    await instance.engine.dispose();
  }
  assert.deepEqual(instance.counts(), [1, 1]);
});
test('a non-inheriting bone or a reserved asset path preserves the legacy playback path', () => {
  for (const { assets, playback } of [
    planGuardian(a => {
      a.bone[1].inheritScale = false;
    }),
    planGuardian(undefined, new Set(['art/egret-bones-0.atlas.bin']))
  ]) {
    assert.equal(playback.mode, 'compat');
    assert.match(playback.reason, /inheritScale|occupies/);
    assert.deepEqual(assets, []);
  }
});

test('stepped keys at 24 fps and a stopped seek to the end preserve the requested pose', async () => {
  const { descriptor, assets, playback } = planGuardian(a => {
    const strike = a.animation.find(c => c.name === 'strike');
    strike.duration = 36;
    strike.bone = [
      {
        name: 'body',
        translateFrame: [
          { duration: 1, x: 0, y: 0 },
          { duration: 35, x: 100, y: 0 }
        ]
      }
    ];
  });
  assert.equal(playback.mode, 'bones7', playback.reason);
  const rig = createBonesRig(JSON.parse(assets[0].bytes), assets[1].bytes.toString());
  const edited = structuredClone(descriptor);
  const entry = { snapshot: JSON.stringify(descriptor), rig };
  const instance = await host(
    new WeakMap([
      [descriptor, entry],
      [edited, entry]
    ]),
    128,
    64
  );
  edited.armatures[0].bones[0].bind[0] += 30;
  try {
    const factory = instance.dragonBones.EgretFactory.factory;
    for (const [key, data] of [
      ['original', descriptor],
      ['edited', edited]
    ]) {
      factory.parseDragonBonesData(data, key);
      factory.parseTextureAtlasData(data, instance.token, key);
      const actor = factory.buildArmatureDisplay('Guardian', key);
      instance.engine.stage.addChild(actor);
      const anim = actor.animation;
      anim.gotoAndStopByFrame('strike', 0);
      const body = actor.getChildAt(0),
        initial = body.x;
      anim.gotoAndStopByFrame('strike', 1);
      closeTo(body.x, initial + 100);
      anim.gotoAndPlayByFrame('strike', 1);
      closeTo(body.x, initial + 100);
      for (const seek of [
        () => anim.gotoAndStopByFrame('strike', 36),
        () => anim.gotoAndStopByProgress('strike', 1),
        () => anim.gotoAndStopByTime('strike', 1.5)
      ]) {
        seek();
        closeTo(anim.currentTime, 1.5);
        closeTo(body.x, initial + 100);
        assert.equal(anim.isPlaying, false);
      }
      actor.dispose();
    }
  } finally {
    await instance.engine.dispose();
  }
});
