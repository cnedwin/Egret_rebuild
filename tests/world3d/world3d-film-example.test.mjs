// SPDX-License-Identifier: Apache-2.0
// The film of the open world examples without a browser: its document is what its script makes, its people have the
// shapes it asks of them, and a jump to a moment is what playing up to it is, bone for bone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as world3d from '@egret/engine/world3d';
import { createPerson } from '../../examples/open-world/film/cast.mjs';
import { makeFilm } from '../../examples/open-world/film/make.mjs';
import { randomFrom } from '../../examples/open-world/film/speech.mjs';
import { createKit } from '../../examples/open-world/kit/kit.mjs';

const film = JSON.parse(fs.readFileSync(new URL('../../examples/open-world/film/film.json', import.meta.url), 'utf8'));

test('W3FILM01 film.json is what make.mjs writes', () => {
  assert.deepEqual(film, JSON.parse(JSON.stringify(makeFilm())), 'run node examples/open-world/film/make.mjs');
});

function stage() {
  const W = world3d,
    scene = new W.Scene3D(),
    lab = { world3d: W, scene, seeded: randomFrom },
    cast = {};
  lab.kit = createKit(lab);
  for (const [name, x] of [
    ['keeper', 0.62],
    ['messenger', -0.6]
  ])
    cast[name] = createPerson(lab, name, {
      place: [x, 0, 0],
      turn: (-Math.sign(x) * Math.PI) / 2,
      phase: x,
      triangles: 6000
    });
  for (const name of ['letter', 'flame']) {
    const thing = new W.Object3D();
    thing.name = name;
    scene.addChild(thing);
  }
  const camera = W.createPerspectiveCamera3D({ fov: 45, aspect: 16 / 9 });
  scene.addChild(camera);
  const sparks = W.createParticleEmitter3D({ capacity: 160, rate: 120, duration: 0.7, lifetime: [0.5, 1.2], seed: 9 }),
    lens = { dof: false, dofFocus: 1, dofRange: 1, dofRadius: 1 },
    faces = Object.fromEntries(
      Object.entries(cast).map(([name, { root }], i) => [name, W.createFacePlayer3D(root, { idle: { seed: i } })])
    ),
    events = [],
    player = W.createCutscenePlayer3D(W.parseCutscene3D(film), {
      camera,
      lens,
      root: scene,
      objects: { keeperHead: cast.keeper.figure.bones.head, messengerHead: cast.messenger.figure.bones.head },
      actors: cast,
      faces,
      effects: { sparks: W.createParticleEffect3D(sparks) },
      onEvent: event => events.push([event.name, event.caughtUp])
    });
  scene.addChild(sparks);
  const seen = () => {
    const out = [camera.fov, lens.dof, lens.dofFocus, lens.dofRadius];
    scene.traverse(node => {
      out.push(node.visible, ...node.position, ...node.quaternion, ...node.scale);
      if (node instanceof W.Mesh3D) out.push(...node.morphWeights);
      if (node === sparks) out.push(...sparks.instanceMatrices.subarray(0, sparks.count * 16));
    });
    return out;
  };
  return { player, faces, events, seen };
}

test('W3FILM02 the film looks the same however a moment is reached, and puts everything back', () => {
  const played = stage(),
    jumped = stage(),
    before = played.seen();
  jumped.player.seek(15);
  played.player.play();
  const moments = [];
  while (played.player.state === 'playing') {
    played.player.update(1 / 60);
    if (moments.length < 24 && played.player.time > moments.length * 0.65 + 0.2)
      moments.push({ time: played.player.time, picture: played.seen(), left: played.faces.keeper.leftOut });
  }
  assert.equal(moments.length, 24);
  // Last to first, so that no jump can lean on the one before it.
  for (const { time, picture } of moments.reverse()) {
    jumped.player.seek(time);
    assert.deepEqual(jumped.seen(), picture, 'at ' + time);
  }
  assert.deepEqual(played.events, [
    ['arrived', false],
    ['lamp-lit', false],
    ['letter-given', false]
  ]);
  assert.equal(played.player.state, 'ended');
  // All but what the film keeps: where the messenger stands, and the lamp.
  const after = played.seen(),
    changed = after.filter((value, i) => value !== before[i]).length;
  assert.ok(changed <= 4, changed + ' values differ');
});

test('W3FILM03 the faces have the shapes the film shows, and few enough at once', () => {
  const { player, faces } = stage(),
    asked = new Set(Object.values(film.poses).flatMap(Object.keys));
  for (const track of film.tracks) for (const shape of Object.keys(track.curves?.shapes ?? {})) asked.add(shape);
  for (const face of Object.values(faces))
    for (const shape of asked) assert.ok(!face.unmatched.includes(shape), shape + ' moves nothing');
  let most = 0;
  player.play();
  while (player.state === 'playing') {
    player.update(1 / 30);
    most = Math.max(most, faces.keeper.leftOut, faces.messenger.leftOut);
  }
  assert.ok(most <= 2, most + ' targets of one mesh were left out at once');
});
