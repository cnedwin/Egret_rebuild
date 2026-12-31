// SPDX-License-Identifier: Apache-2.0
// Cutscenes: the strict document, the same picture after any jump, the rules of events, and what is given back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as world3d from '@egret/engine/world3d';
import {
  Mesh3D,
  Object3D,
  World3DError,
  createAnimationClip3D,
  createCutscenePlayer3D,
  createFacePlayer3D,
  createGeometry3D,
  createParticleEffect3D,
  createParticleEmitter3D,
  createPerspectiveCamera3D,
  createUnlitMaterial3D,
  parseCutscene3D
} from '@egret/engine/world3d';

const node = (name, parent) => {
  const made = new Object3D();
  made.name = name;
  parent?.addChild(made);
  return made;
};
const near = (actual, expected, epsilon = 1e-5) => {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= epsilon, `[${i}] ${actual[i]} != ${expected[i]}`);
};
const refused = (document, ...words) =>
  assert.throws(
    () => parseCutscene3D(document),
    error => {
      assert.ok(error instanceof World3DError, String(error));
      for (const word of words) assert.ok(error.message.includes(word), `"${error.message}" does not say "${word}"`);
      return true;
    }
  );
const film = (tracks, more = {}) => ({ format: 'egret-cutscene', version: 1, duration: 10, ...more, tracks });
const shot = (time, more = {}) => ({ time, position: [0, 1, 5], lookAt: [0, 0, 0], ...more });

/** A mesh whose morph targets have these names; each moves one corner. */
function faceMesh(names) {
  const geometry = createGeometry3D({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] });
  geometry.setMorphTargets(names.map(name => ({ name, position: new Float32Array(9).fill(0.1) })));
  return new Mesh3D(geometry, createUnlitMaterial3D());
}

/** A scene with everything a cutscene can drive, and a way to read all of it at once. */
function stage() {
  const root = node('world');
  const hero = node('hero', root),
    arm = node('arm', hero),
    door = node('door', root);
  hero.setPosition(2, 0, 0);
  arm.setPosition(0, 1, 0);
  const mesh = faceMesh(['jawOpen', 'mouthSmileLeft', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookInLeft', 'scar']);
  hero.addChild(mesh);
  mesh.morphWeights[5] = 0.5;
  const face = createFacePlayer3D(hero, { idle: { seed: 7 } });
  const camera = createPerspectiveCamera3D({ fov: 61, aspect: 1.5 });
  root.addChild(camera);
  camera.setPosition(9, 9, 9);
  const lens = { dof: false, dofFocus: 10, dofRange: 3, dofRadius: 6 };
  const emitter = createParticleEmitter3D({ capacity: 50, rate: 30, lifetime: [0.3, 0.8], speed: [1, 2], seed: 5 });
  root.addChild(emitter);
  const half = Math.SQRT1_2;
  const clips = [
    createAnimationClip3D({
      name: 'wave',
      tracks: [
        {
          targetName: 'arm',
          path: 'quaternion',
          times: [0, 0.5, 1],
          values: [0, 0, 0, 1, 0, 0, half, half, 0, 0, 0, 1]
        },
        { targetName: 'hero', path: 'position', times: [0, 1], values: [0, 0, 0, 0, 0.5, 0] }
      ]
    }),
    createAnimationClip3D({
      name: 'nod',
      tracks: [
        { targetName: 'arm', path: 'quaternion', times: [0, 2], values: [0, 0, 0, 1, half, 0, 0, half] },
        { targetName: 'arm', path: 'scale', times: [0, 2], values: [1, 1, 1, 2, 2, 2] }
      ]
    })
  ];
  const heard = { events: [], sounds: [], lines: [], ends: [] };
  const options = {
    camera,
    lens,
    root,
    actors: { hero: { root: hero, clips } },
    faces: { hero: face },
    effects: { dust: createParticleEffect3D(emitter) },
    sound: {
      start: (cue, from, rate) => heard.sounds.push(['start', cue.sound, Number(from.toFixed(6)), rate]),
      stop: cue => heard.sounds.push(['stop', cue.sound])
    },
    onSubtitle: line => heard.lines.push(line?.text),
    onEvent: event => heard.events.push(event.name + (event.caughtUp ? '*' : '')),
    onEnd: reason => heard.ends.push(reason)
  };
  const read = () => {
    root.updateWorldMatrices();
    return [
      ...camera.matrixWorld,
      camera.fov,
      lens.dof,
      lens.dofFocus,
      lens.dofRange,
      lens.dofRadius,
      ...hero.position,
      ...arm.quaternion,
      ...arm.scale,
      ...door.position,
      ...door.quaternion,
      ...door.scale,
      door.visible,
      ...mesh.morphWeights,
      emitter.visible,
      emitter.count,
      ...emitter.instanceMatrices.subarray(0, emitter.count * 16)
    ];
  };
  return { root, hero, arm, door, mesh, face, camera, lens, emitter, clips, options, heard, read };
}

/** Every kind of track over ten seconds. */
const full = () =>
  film(
    [
      {
        type: 'camera',
        name: 'main',
        blendIn: 0.5,
        blendOut: 0.5,
        shots: [
          shot(0, {
            position: [
              { time: 0, value: [0, 2, 8], ease: 'spline' },
              { time: 2, value: [1, 2, 6], ease: 'spline' },
              { time: 4, value: [2, 2, 3] }
            ],
            lookAt: { object: 'hero', offset: [0, 1.5, 0] },
            focalLength: [
              { time: 0, value: 24, ease: 'smooth' },
              { time: 4, value: 50 }
            ],
            focus: { object: 'hero' },
            aperture: 1.8,
            shake: { seed: 3 }
          }),
          shot(4, { from: 'hero', position: [0, 1, 3], roll: 0.1, fov: 30, focus: 3, shake: { seed: 4, turn: 0.02 } }),
          shot(7, { lookAt: undefined, rotation: [0, 0.5, 0] })
        ].map(entry => JSON.parse(JSON.stringify(entry)))
      },
      {
        type: 'animation',
        actor: 'hero',
        clips: [
          { clip: 'wave', time: 0, duration: 6, fadeIn: 0.5 },
          { clip: 'nod', time: 5, duration: 4, fadeIn: 1, fadeOut: 0.5, speed: 0.7, offset: 0.2, loop: false }
        ]
      },
      {
        type: 'face',
        face: 'hero',
        layer: 'expression',
        cues: [
          { pose: 'smile', time: 1, duration: 3, fadeIn: 0.3, fadeOut: 0.3 },
          { pose: { eyeBlinkLeft: 0.4 }, time: 5, duration: 5, weight: 0.5 }
        ]
      },
      {
        type: 'face',
        face: 'hero',
        layer: 'mouth',
        weight: 0.9,
        curves: { times: [2, 2.1, 2.3, 2.5], shapes: { jawOpen: [0, 0.7, 0.3, 0] } }
      },
      {
        type: 'object',
        object: 'door',
        keep: true,
        position: [
          { time: 3, value: [0, 0, 0], ease: 'in' },
          { time: 5, value: [0, 3, 0] }
        ],
        rotation: [
          { time: 3, value: [0, 0, 0] },
          { time: 5, value: [0, 9, 0] }
        ]
      },
      {
        type: 'object',
        object: 'door',
        name: 'door shown',
        visible: [
          { time: 0, value: true },
          { time: 6, value: false },
          { time: 8, value: true }
        ]
      },
      { type: 'effect', cues: [{ effect: 'dust', time: 3, duration: 4 }] },
      { type: 'sound', cues: [{ sound: 'line', time: 2, duration: 2, offset: 0.5 }] },
      {
        type: 'subtitle',
        cues: [
          { text: 'one', time: 1.1, duration: 2.2 },
          { text: 'two', time: 3.3, duration: 1 }
        ]
      },
      {
        type: 'event',
        events: [
          { name: 'start', time: 0 },
          { name: 'gift', time: 2, catchUp: true, data: { item: 'key' } },
          { name: 'step', time: 2.5 },
          { name: 'late gift', time: 8, catchUp: true },
          { name: 'end', time: 10 }
        ]
      }
    ],
    { name: 'everything', poses: { smile: { mouthSmileLeft: 0.8, jawOpen: 0.1 } } }
  );

test('W3CUT01 a mistake is refused with its track, its key and the reason', () => {
  assert.throws(() => parseCutscene3D('{ no'), /cutscene is not JSON/);
  refused({ ...film([]), format: 'x' }, 'format', 'egret-cutscene');
  refused({ ...film([]), version: 2 }, 'version', 'reads version 1');
  refused(film([]), 'tracks', 'must not be empty');
  refused({ ...film([shot(0)]), duration: 0 }, 'duration');
  refused(film([{ type: 'dance' }]), 'tracks[0].type', 'camera, animation, face', '"dance"');
  refused(film([{ type: 'camera', shots: [shot(0)], extra: 1 }]), 'tracks[0] (camera)', '"extra"');
  refused(
    film([
      { type: 'event', events: [{ name: 'a', time: 1 }] },
      { type: 'camera', name: 'main', shots: [shot(4), shot(3)] }
    ]),
    'tracks[1] (camera "main").shots[1].time',
    'is 3, earlier than shot 0 at 4'
  );
  const keys = [
    { time: 0, value: [0, 0, 0] },
    { time: 2, value: [0, 0, 0] },
    { time: 1.5, value: [0, 0, 0] }
  ];
  const camera = more => film([{ type: 'camera', shots: [shot(0, more)] }]);
  refused(camera({ position: keys }), 'shots[0].position[2].time', 'is 1.5, earlier than key 1 at 2');
  refused(camera({ position: [{ time: 0, value: [0, 0] }] }), 'position[0].value', 'must be 3 numbers, not [0,0]');
  refused(camera({ position: [{ time: 0, value: [0, 0, 0], ease: 'bouncy' }] }), 'position[0].ease', '"bouncy"');
  refused(camera({ position: [{ time: 11, value: [0, 0, 0] }] }), 'position[0].time', 'past the end');
  refused(camera({ rotation: [0, 0, 0] }), 'both "lookAt" and a rotation');
  refused(camera({ lookAt: undefined }), 'needs a "lookAt"');
  refused(camera({ fov: 40, focalLength: 50 }), 'both "fov" and "focalLength"');
  refused(camera({ fov: 0 }), 'shots[0].fov', 'the least is 1');
  refused(camera({ aperture: 2 }), 'no "focus"');
  refused(
    film([
      { type: 'camera', shots: [shot(0)] },
      { type: 'camera', shots: [shot(0)] }
    ]),
    'tracks[1] (camera)',
    'tracks[0] (camera) already does'
  );
  const clips = (...entries) => film([{ type: 'animation', name: 'hero', actor: 'hero', clips: entries }]);
  refused(clips({ clip: 'a', time: 9, duration: 2 }), 'tracks[0] (animation "hero").clips[0]', 'ends at 11');
  refused(clips({ clip: 'a', time: 0, duration: 1, fadeIn: 0.8, fadeOut: 0.8 }), 'clips[0]', 'lasts only 1 s');
  refused(clips({ clip: 'a', time: 0 }), 'clips[0].duration', 'must be a number, not nothing');
  const face = more => film([{ type: 'face', face: 'f', layer: 'mouth', ...more }], { poses: { smile: {} } });
  refused(face({}), 'needs "cues" or "curves"');
  refused(face({ cues: [{ pose: 'grin', time: 0, duration: 1 }] }), 'cues[0].pose', '"grin"');
  refused(face({ cues: [{ pose: { smirk: 1 }, time: 0, duration: 1 }] }), 'cues[0].pose', '"smirk"');
  refused(face({ curves: { times: [0, 1], shapes: { jawOpen: [0] } } }), 'curves.shapes.jawOpen', '1 values for 2');
  refused(face({ curves: { times: [0, 0], shapes: { jawOpen: [0, 1] } } }), 'curves.times[1]', 'same as key 0');
  refused(face({ curves: { times: [0], shapes: { jawOpen: [1.5] } } }), 'jawOpen[0]', 'the most is 1');
  refused(film([{ type: 'face', face: 'f', layer: 'idle', cues: [] }]), '"idle"');
  refused(film([{ type: 'object', object: 'door' }]), 'changes nothing');
  refused(
    film([{ type: 'object', object: 'door', visible: [{ time: 0, value: 1 }] }]),
    'visible[0].value',
    'true or false'
  );
  const lines = (...cues) => film([{ type: 'subtitle', cues }]);
  refused(lines({ text: 'a', time: 0, duration: 2 }, { text: 'b', time: 1, duration: 2 }), 'cues[1].time', 'ends at 2');
  // 1.1 + 2.2 is a little more than 3.3 in binary; cues written end to end are not an overlap.
  parseCutscene3D(lines({ text: 'a', time: 1.1, duration: 2.2 }, { text: 'b', time: 3.3, duration: 1 }));
  refused(
    film([
      {
        type: 'event',
        events: [
          { name: 'a', time: 2 },
          { name: 'b', time: 1 }
        ]
      }
    ]),
    'events[1].time'
  );
  // A full document is taken as text too, and unchanged.
  assert.equal(parseCutscene3D(JSON.stringify(full())).duration, 10);
});

test('W3CUT02 a player refuses a stage that lacks something, and says what does not happen', () => {
  const { options, clips, hero } = stage();
  const without = change => () => createCutscenePlayer3D(full(), { ...options, ...change });
  assert.throws(without({ camera: undefined }), /given no `camera`/);
  assert.throws(without({ actors: {} }), /tracks\[1\] \(animation\)\.actor.*"hero"/);
  assert.throws(without({ actors: { hero: { root: hero, clips: [clips[0]] } } }), /clips\[1\]\.clip.*"nod"/);
  assert.throws(without({ faces: {} }), /no face "hero"/);
  assert.throws(without({ effects: {} }), /no effect "dust"/);
  assert.throws(without({ root: undefined }), /nothing is named "door"/);
  assert.deepEqual(without({})().inactive, []);
  assert.deepEqual(
    without({ lens: undefined, sound: undefined, onSubtitle: undefined, onEvent: undefined })().inactive,
    ['focus', 'sound', 'subtitle', 'event']
  );
});

test('W3CUT03 any moment is the same reached by playing, by jumping, or by jumping about', () => {
  const played = stage(),
    player = createCutscenePlayer3D(full(), { ...played.options, holdAtEnd: true }).play();
  const pictures = [[0, played.read()]];
  // Uneven steps, as frames come.
  for (let i = 0; player.state === 'playing'; i++) {
    player.update([1 / 60, 1 / 47, 0.0301, 1 / 144][i % 4]);
    pictures.push([player.time, played.read()]);
  }
  assert.equal(player.time, 10);
  assert.ok(pictures.length > 400);
  const jumped = stage();
  // What the face was doing before has no part in what the film shows.
  jumped.face.update(6.9);
  const other = createCutscenePlayer3D(full(), { ...jumped.options, holdAtEnd: true });
  let at = 0;
  for (let i = 0; i < 160; i++) {
    // Forward at first, then back, by steps that land twice within one effect.
    at = (at + (i < 80 ? 131 : pictures.length - 37)) % pictures.length;
    const [time, picture] = pictures[at];
    other.seek(time);
    const now = jumped.read();
    assert.deepEqual(now, picture, 'at ' + time);
  }
  // The scene really moves: pictures of different moments differ.
  assert.notDeepEqual(pictures[50][1], pictures[250][1]);
  // The first picture after a jump back to the start is the first picture.
  other.seek(0);
  assert.deepEqual(jumped.read(), pictures[0][1]);
});

test('W3CUT04 played through, each event happens once; jumps and skips follow the stated rules', () => {
  const run = act => {
    const scene = stage(),
      player = createCutscenePlayer3D(full(), scene.options);
    act(player, scene.heard);
    return scene.heard.events;
  };
  const play = (player, seconds, step = 1 / 60) => {
    for (let left = seconds; left > 1e-9; left -= step) player.update(Math.min(step, left));
  };
  const all = ['start', 'gift', 'step', 'late gift', 'end'];
  assert.deepEqual(
    run(player => play(player.play(), 11)),
    all
  );
  // One enormous frame delivers them all, in order.
  assert.deepEqual(
    run(player => player.play().update(99)),
    all
  );
  // An event exactly on a frame boundary is not delivered by the frames on both sides.
  assert.deepEqual(
    run(player => play(player.play(), 11, 0.5)),
    all
  );
  // Forward: only the gift jumped over. Back: nothing. Playing on: ordinary events again, the gift never twice.
  assert.deepEqual(
    run((player, heard) => {
      play(player.play(), 1);
      player.seek(3);
      assert.deepEqual(heard.events, ['start', 'gift*']);
      player.seek(1);
      assert.deepEqual(heard.events, ['start', 'gift*']);
      play(player, 2);
      assert.deepEqual(heard.events, ['start', 'gift*', 'step']);
      play(player, 8);
    }),
    ['start', 'gift*', 'step', 'late gift', 'end']
  );
  // An event at the time jumped to waits for playback.
  assert.deepEqual(
    run((player, heard) => {
      player.seek(2.5);
      assert.deepEqual(heard.events, ['gift*']);
      player.play().update(0.01);
    }),
    ['gift*', 'step']
  );
  assert.deepEqual(
    run(player => player.play().skip()),
    ['gift*', 'late gift*']
  );
  assert.deepEqual(
    run(player => {
      play(player.play(), 3);
      player.skip();
    }),
    ['start', 'gift', 'step', 'late gift*']
  );
  assert.deepEqual(
    run(player => player.play().stop()),
    []
  );
  // A new run starts afresh.
  assert.deepEqual(
    run(player => {
      player.play().skip();
      player.play().skip();
    }),
    ['gift*', 'late gift*', 'gift*', 'late gift*']
  );
});

test('W3CUT05 a callback may stop, jump or pause, and one that throws loses no event', () => {
  const at = (name, act) => {
    const scene = stage();
    const player = createCutscenePlayer3D(full(), {
      ...scene.options,
      onEvent: event => {
        scene.options.onEvent(event);
        if (event.name === name) act(player);
      }
    });
    return { player, heard: scene.heard };
  };
  const stopped = at('gift', player => player.stop());
  stopped.player.play().update(5);
  assert.deepEqual(stopped.heard.events, ['start', 'gift']);
  assert.deepEqual(stopped.heard.ends, ['stopped']);
  const jumped = at('gift', player => player.seek(8.5));
  jumped.player.play().update(5);
  assert.deepEqual(jumped.heard.events, ['start', 'gift', 'late gift*']);
  assert.equal(jumped.player.time, 8.5);
  const paused = at('end', player => player.pause());
  paused.player.play().update(20);
  assert.equal(paused.player.state, 'paused');
  assert.deepEqual(paused.heard.ends, []);
  paused.player.play().update(0);
  assert.deepEqual(paused.heard.ends, ['finished']);
  assert.equal(paused.heard.events.filter(name => name === 'end').length, 1);
  const thrown = at('gift', () => {
    throw new Error('mine');
  });
  thrown.player.play();
  assert.throws(() => thrown.player.update(3), /mine/);
  thrown.player.update(0);
  assert.deepEqual(thrown.heard.events, ['start', 'gift', 'step']);
});

test('W3CUT06 the camera, lens, actors and faces go back as they were; `keep` stays unless stopped', () => {
  const doorAt = scene => [...scene.door.position];
  for (const [reason, act] of [
    ['finished', player => player.play().update(20)],
    ['skipped', player => player.play().skip()],
    ['stopped', player => player.seek(5).stop()]
  ]) {
    const scene = stage();
    scene.face.layer('expression').set({ mouthSmileLeft: 0.3 });
    scene.face.layer('expression').weight = 0.5;
    scene.face.update(1.7);
    const before = scene.read(),
      door = doorAt(scene);
    const player = createCutscenePlayer3D(full(), scene.options);
    act(player);
    assert.deepEqual(scene.heard.ends, [reason]);
    assert.equal(player.state, 'ended');
    const after = scene.read();
    if (reason === 'stopped') {
      assert.deepEqual(doorAt(scene), door);
      // The hidden emitter counts nothing either way.
      assert.deepEqual(after, before);
    } else {
      near(doorAt(scene), [0, 3, 0]);
      scene.door.setPosition(...door).setQuaternion(0, 0, 0, 1);
      assert.deepEqual(scene.read(), before);
    }
    assert.equal(scene.face.layer('expression').weight, 0.5);
    assert.equal(scene.face.time, 1.7);
    near(scene.face.layer('expression').values.subarray(23, 24), [0.3]);
    // What was given back can be taken again, by another cutscene too.
    createCutscenePlayer3D(full(), scene.options).play().stop();
  }
});

test('W3CUT07 two running cutscenes cannot have the same thing', () => {
  const scene = stage(),
    first = createCutscenePlayer3D(full(), scene.options).play(),
    second = createCutscenePlayer3D(full(), scene.options);
  assert.throws(() => second.play(), /"everything" has: stop that one/);
  assert.equal(second.state, 'ready');
  // An object track can address an animated bone directly, without naming its actor.
  const arm = createCutscenePlayer3D(film([{ type: 'object', object: 'arm', rotation: [0, 0, 0] }]), scene.options);
  assert.throws(() => arm.play(), /"everything" has: stop that one/);
  assert.equal(arm.state, 'ready');
  // The face's own update leaves the cutscene's face alone.
  first.seek(2.1);
  const jaw = scene.mesh.morphWeights[0];
  scene.face.update(1);
  assert.equal(scene.mesh.morphWeights[0], jaw);
  first.stop();
  arm.play();
  assert.throws(() => second.play(), /stop that one/);
  arm.stop();
  second.play();
  assert.equal(second.state, 'playing');
  second.stop();
});

test('W3CUT08 sounds restart from the right place after a pause, a jump and a change of rate', () => {
  const { options, heard } = stage(),
    player = createCutscenePlayer3D(full(), options).play();
  player.update(1);
  assert.deepEqual(heard.sounds, []);
  player.update(1.25);
  assert.deepEqual(heard.sounds.splice(0), [['start', 'line', 0.75, 1]]);
  player.pause();
  player.update(1);
  assert.deepEqual(heard.sounds.splice(0), [['stop', 'line']]);
  player.play();
  assert.deepEqual(heard.sounds.splice(0), [['start', 'line', 0.75, 1]]);
  player.rate = 2;
  assert.deepEqual(heard.sounds.splice(0), [
    ['stop', 'line'],
    ['start', 'line', 0.75, 2]
  ]);
  player.seek(3);
  assert.deepEqual(heard.sounds.splice(0), [
    ['stop', 'line'],
    ['start', 'line', 1.5, 2]
  ]);
  player.update(0.75);
  assert.equal(player.time, 4.5);
  assert.deepEqual(heard.sounds.splice(0), [['stop', 'line']]);
  assert.throws(() => (player.rate = -1), /cannot run backwards/);
  assert.throws(() => player.update(-1), /cannot be negative/);
});

test('W3CUT09 subtitles come and go once, also across a jump', () => {
  const { options, heard } = stage(),
    player = createCutscenePlayer3D(full(), options).play();
  for (let i = 0; i < 300; i++) player.update(1 / 60);
  assert.deepEqual(heard.lines, ['one', 'two', undefined]);
  player.seek(1.5);
  assert.equal(heard.lines.at(-1), 'one');
  player.skip();
  assert.equal(heard.lines.at(-1), undefined);
});

test('W3CUT10 a cut is not interpolated, a lens is, and the camera may hang under a moved parent', () => {
  const root = node('root'),
    rig = node('rig', root),
    camera = createPerspectiveCamera3D();
  rig.setPosition(10, 0, 0).setRotation(0, 1, 0).setScale(2);
  rig.addChild(camera);
  const document = film([
    {
      type: 'camera',
      shots: [
        {
          time: 0,
          position: [0, 0, 5],
          lookAt: [0, 0, 0],
          fov: [
            { time: 0, value: 20 },
            { time: 2, value: 40 }
          ]
        },
        { time: 2, position: [7, 0, 0], lookAt: [0, 0, 0], focalLength: 12 }
      ]
    }
  ]);
  const player = createCutscenePlayer3D(document, { camera }).play();
  const eye = () => [...camera.getWorldPosition()];
  player.update(1);
  near(eye(), [0, 0, 5], 1e-4);
  assert.ok(Math.abs(camera.fov - 30) < 1e-9);
  player.update(0.999999);
  near(eye(), [0, 0, 5], 1e-4);
  player.seek(2);
  near(eye(), [7, 0, 0], 1e-4);
  // A 12 mm lens over a 24 mm frame sees 90 degrees.
  assert.ok(Math.abs(camera.fov - 90) < 1e-9);
  // It looks along -X from there: the third column of the world matrix is +X.
  camera.updateWorldMatrix();
  near([camera.matrixWorld[8] / 2, camera.matrixWorld[9] / 2, camera.matrixWorld[10] / 2], [1, 0, 0], 1e-4);
});

test('W3CUT11 eases, splines and turns go where they should', () => {
  const root = node('root'),
    names = ['step', 'smooth', 'in', 'out', 'linear'];
  const tracks = names.map(ease => {
    node(ease, root);
    return {
      type: 'object',
      object: ease,
      position: [
        { time: 0, value: [0, 0, 0], ease },
        { time: 4, value: [4, 0, 0] }
      ]
    };
  });
  const spline = node('spline', root),
    turning = node('turning', root);
  tracks.push(
    {
      type: 'object',
      object: 'spline',
      position: [
        { time: 0, value: [0, 0, 0], ease: 'spline' },
        { time: 2, value: [1, 0, 0], ease: 'spline' },
        { time: 4, value: [4, 0, 0] }
      ]
    },
    {
      type: 'object',
      object: 'turning',
      quaternion: [
        { time: 0, value: [0, 0, 0, 1] },
        { time: 2, value: [0, -Math.SQRT1_2, 0, -Math.SQRT1_2] }
      ]
    }
  );
  const player = createCutscenePlayer3D(film(tracks), { root }).seek(1);
  const x = name => root.getObjectByName(name).position[0];
  near(names.map(x), [0, 0.625, 0.25, 1.75, 1]);
  near(turning.quaternion, [0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)]);
  // The spline passes its middle key without stopping there.
  player.seek(1.99);
  const before = spline.position[0];
  player.seek(2);
  near([spline.position[0]], [1]);
  assert.ok((1 - before) / 0.01 > 0.8, 'speed at the middle key');
});

test('W3CUT12 a masked track moves its part of the actor over the clip below it', () => {
  const scene = stage(),
    document = film([
      { type: 'animation', actor: 'hero', clips: [{ clip: 'wave', time: 0, duration: 10 }] },
      { type: 'animation', actor: 'hero', mask: ['arm'], clips: [{ clip: 'nod', time: 0, duration: 10, loop: false }] }
    ]);
  // The clip above moves the whole actor too, but the mask lets only its arm through.
  const [wave, nod] = scene.clips,
    whole = { targetName: 'hero', path: 'position', times: [0], values: [7, 7, 7] };
  scene.clips.splice(0, 2, wave, createAnimationClip3D({ name: 'nod', tracks: [...nod.tracks, whole] }));
  createCutscenePlayer3D(document, scene.options).seek(9.5);
  near([...scene.arm.quaternion], [Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
  near([scene.hero.position[1]], [0.25]);
  const wrong = film([
    { type: 'animation', actor: 'hero', mask: ['leg'], clips: [{ clip: 'nod', time: 0, duration: 10 }] }
  ]);
  assert.throws(() => createCutscenePlayer3D(wrong, scene.options), /mask.*no node named "leg"/);
});

test('W3CUT13 a clip read by a cutscene is the pose a mixer gives', async () => {
  const { AnimationMixer3D } = await import('@egret/engine/world3d');
  const a = stage(),
    b = stage();
  const clip = { clip: 'wave', time: 0, duration: 10 };
  const player = createCutscenePlayer3D(film([{ type: 'animation', actor: 'hero', clips: [clip] }]), a.options);
  const mixer = new AnimationMixer3D(b.hero);
  mixer.clipAction(b.clips[0]).play();
  // The one-second clip ends in a different position. The first wrap must agree with every later wrap.
  for (const time of [1, 2, 3.3]) {
    mixer.update(time - player.time);
    player.seek(time);
    near([...a.arm.quaternion], [...b.arm.quaternion], 1e-6);
    near([...a.hero.position], [...b.hero.position], 1e-6);
  }
  player.stop();
  const once = createCutscenePlayer3D(
    film([{ type: 'animation', actor: 'hero', clips: [{ ...clip, loop: false }] }]),
    a.options
  );
  for (const time of [1, 2]) {
    once.seek(time);
    near([...a.hero.position], [0, 0.5, 0]);
  }
  once.stop();
});

test('W3CUT14 each spoken line may have its own mouth track: tracks of one layer add up', () => {
  const scene = stage(),
    face = scene.options.faces.hero ?? Object.values(scene.options.faces)[0],
    name = Object.keys(scene.options.faces)[0],
    line = (at, jaw, more = {}) => ({
      type: 'face',
      face: name,
      layer: 'mouth',
      curves: { times: [at, at + 1, at + 2], shapes: { jawOpen: [0, jaw, 0] } },
      ...more
    });
  const player = createCutscenePlayer3D(
    film([
      line(1, 0.8),
      line(5, 0.6, { weight: 0.5 }),
      line(5, 0.2),
      // Not closed at its ends, so it holds them.
      { type: 'face', face: name, layer: 'mouth', curves: { times: [8, 9], shapes: { mouthSmileLeft: [0.4, 0.2] } } }
    ]),
    scene.options
  );
  const jaw = time => player.seek(time) && face.value('jawOpen');
  near([jaw(0.5), jaw(2), jaw(4), jaw(6), jaw(9.5)], [0, 0.8, 0, 0.5, 0]);
  near([face.value('mouthSmileLeft')], [0.2]);
  player.seek(3);
  near([face.value('mouthSmileLeft')], [0.4]);
  const idle = { type: 'face', face: name, layer: 'idle', weight: 1 };
  refused(film([idle, idle]), 'tracks[1]', 'the layer "idle"', 'already does');
});

test('W3CUT15 an event that throws while others are caught up keeps none of them from happening', () => {
  const make = () => {
    const scene = stage(),
      player = createCutscenePlayer3D(full(), {
        ...scene.options,
        onEvent: event => {
          scene.options.onEvent(event);
          if (event.name === 'gift') throw new Error('mine');
        }
      });
    return { scene, player, heard: scene.heard, before: scene.read() };
  };
  const skipped = make();
  skipped.player.play();
  assert.throws(() => skipped.player.skip(), /mine/);
  assert.deepEqual(skipped.heard.events, ['gift*', 'late gift*']);
  assert.deepEqual(skipped.heard.ends, ['skipped']);
  assert.equal(skipped.player.state, 'ended');
  near(skipped.scene.camera.position, [9, 9, 9]);
  const jumped = make();
  assert.throws(() => jumped.player.seek(9), /mine/);
  assert.deepEqual(jumped.heard.events, ['gift*', 'late gift*']);
  assert.equal(jumped.player.time, 9);
  assert.equal(jumped.player.state, 'paused');
  // What is thrown before the events are reached, here by the sounds and the subtitles, only puts them off.
  for (const leave of [player => player.skip(), player => player.seek(9)]) {
    const scene = stage(),
      player = createCutscenePlayer3D(full(), {
        ...scene.options,
        sound: {
          start() {},
          stop() {
            throw new Error('no sound');
          }
        }
      }).play();
    player.update(2.6);
    assert.throws(() => leave(player), /no sound/);
    player.update(0);
    assert.deepEqual(scene.heard.events, ['start', 'gift', 'step', 'late gift*']);
  }
});

test('W3CUT16 clips that move different numbers of the weights of one mesh touch nothing else', () => {
  const root = node('a'),
    mesh = faceMesh(['a', 'b', 'c', 'd']),
    arm = node('arm', root);
  mesh.name = 'mesh';
  root.addChild(mesh);
  arm.setPosition(7, 8, 9);
  mesh.morphWeights.fill(0.75);
  const clip = (name, targetName, path, key) =>
      createAnimationClip3D({ name, tracks: [{ targetName, path, times: [0, 1], values: [...key, ...key] }] }),
    clips = [
      clip('two', 'mesh', 'weights', [0.5, 0.5]),
      clip('arm', 'arm', 'position', [1, 2, 3]),
      clip('four', 'mesh', 'weights', [0.125, 0.25, 0.375, 0.5])
    ];
  const player = createCutscenePlayer3D(
    film(clips.map(({ name }) => ({ type: 'animation', actor: 'a', clips: [{ clip: name, time: 0, duration: 10 }] }))),
    { actors: { a: { root, clips } } }
  ).seek(5);
  near(arm.position, [1, 2, 3]);
  near(mesh.morphWeights, [0.125, 0.25, 0.375, 0.5]);
  player.stop();
  near(arm.position, [7, 8, 9]);
  near(mesh.morphWeights, [0.75, 0.75, 0.75, 0.75]);
});

test('W3CUT17 numbers a picture cannot be made of, and stage parts of the wrong kind, are refused by name', () => {
  refused(film([{ type: 'camera', shots: [shot(0, { position: [0, 1e39, 0] })] }]), 'shots[0].position[1]', '1e+39');
  refused(
    film([{ type: 'camera', shots: [shot(0, { lookAt: { object: 'hero', offset: [1e300, 0, 0] } })] }]),
    'lookAt.offset[0]'
  );
  refused(film([{ type: 'camera', shots: [shot(0, { shake: { seed: 0.4 } })] }]), 'shake.seed', 'whole number');
  // JSON may hold an object that cannot be written as text.
  refused(film([{ type: JSON.parse('{"toString":1,"valueOf":1}') }]), 'tracks[0].type');
  refused(
    film([
      {
        type: 'face',
        face: 'hero',
        layer: 'x',
        curves: { times: [0, JSON.parse('{"toString":1,"valueOf":1}')], shapes: { jawOpen: [0, 0] } }
      }
    ]),
    'curves.times[1]'
  );
  const wrong = (options, ...words) =>
    assert.throws(
      () =>
        createCutscenePlayer3D(
          film([
            { type: 'animation', actor: 'hero', clips: [{ clip: 'wave', time: 0, duration: 1 }] },
            { type: 'face', face: 'hero', layer: 'x', cues: [{ pose: { jawOpen: 1 }, time: 0, duration: 1 }] }
          ]),
          { ...stage().options, ...options }
        ),
      error => error instanceof World3DError && words.every(word => error.message.includes(word))
    );
  wrong({ actors: { hero: { root: node('hero') } } }, '"hero"', '`clips`');
  wrong({ actors: { hero: { root: { scene: node('hero') }, clips: [] } } }, '"hero"', '`root`');
  wrong({ faces: { hero: node('hero') } }, '"hero"', 'createFacePlayer3D');
});

test('W3CUT19 a clip that ends with its cutscene ends in its last pose, however many cycles it played', () => {
  // Key times are 32-bit floats: seven tenths of a second come out a little less, and two cycles end before 1.4.
  for (const [seconds, cycles, more] of [
    [1, 1, {}],
    [1, 3, {}],
    [0.7, 2, {}],
    [1.1, 2, {}],
    [1, 2, { offset: 1 }],
    [1, 2, { speed: 2 }],
    [1, 2, { loop: false }]
  ]) {
    const { hero, options } = stage(),
      kneel = createAnimationClip3D({
        name: 'kneel',
        tracks: [{ targetName: 'hero', path: 'position', times: [0, seconds], values: [0, 1, 0, 0, 0.4, 0] }]
      }),
      duration = seconds * cycles,
      player = createCutscenePlayer3D(
        film([{ type: 'animation', actor: 'hero', clips: [{ clip: 'kneel', time: 0, duration, ...more }] }], {
          duration
        }),
        { ...options, actors: { hero: { root: hero, clips: [kneel] } }, holdAtEnd: true }
      ),
      told = `${cycles} times ${seconds} s, ${JSON.stringify(more)}`;
    player.play();
    if (more.loop !== false) {
      player.update(duration * 0.75);
      assert.ok(hero.position[1] > 0.41, told);
    }
    player.update(duration);
    assert.equal(player.state, 'paused', told);
    near([...hero.position], [0, 0.4, 0], 1e-4);
    player.seek(duration);
    near([...hero.position], [0, 0.4, 0], 1e-4);
    player.stop();
  }
});

test('W3CUT18 the code of the guide plays the JSON of the guide', () => {
  for (const language of ['en', 'Cns']) {
    const guide = fs.readFileSync(
        new URL(`../../knowledge-base/${language}/docs/world3d-cutscene.md`, import.meta.url),
        'utf8'
      ),
      json = /```json\n([^]*?)```/.exec(guide)[1],
      code = /```js\n([^]*?)```/
        .exec(guide)[1]
        .replace(/^import (\{.*\}) from .*$/m, 'const $1 = world3d;')
        .replace(/^const cutscene = .*$/m, 'const cutscene = parseCutscene3D(json);'),
      scene = stage(),
      given = [],
      stands = {
        world3d,
        json,
        camera: scene.camera,
        renderer: { postProcess: scene.lens },
        canvas: { height: 1080 },
        scene: scene.root,
        hero: scene.hero,
        gltf: { animations: scene.clips.map((clip, i) => ({ ...clip, name: ['stand', 'walk'][i] })) },
        heroFace: scene.face,
        sparks: scene.emitter,
        subtitle: {},
        bag: { add: item => given.push(item) },
        controls: { enable: () => given.push('controls') },
        deltaSeconds: 5
      };
    node('heroHead', scene.hero);
    const player = new Function(...Object.keys(stands), code + '\nreturn player;')(...Object.values(stands));
    assert.equal(player.time, 5);
    assert.ok(stands.subtitle.textContent.length > 0);
    assert.equal(scene.emitter.visible, true);
    player.skip();
    assert.deepEqual(given, ['letter', 'controls']);
  }
});
