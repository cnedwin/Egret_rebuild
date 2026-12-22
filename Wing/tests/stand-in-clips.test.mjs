// SPDX-License-Identifier: Apache-2.0
// A figure built in code carries its own skeleton and clips (`clips` of `wing.slot3d`), and stands, walks and acts with
// them as a loaded model does with its own. The stage is the test's; the figures, their bones, clips and mixers are the
// engine's that Wing ships.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import * as sdk from '../vendor/egret3d/egret3d.mjs';
import { wingPlay3d } from '../public/runtime/wing-sdk.mjs';

/** A turn of a bone about its x axis, in degrees, as a quaternion. */
const turned = degrees => {
  const half = (degrees * Math.PI) / 360;
  return [Math.sin(half), 0, 0, Math.cos(half)];
};
/** How far a node of the figure is turned about its x axis now, in degrees. */
const turnOf = node => (Math.atan2(node.quaternion[0], node.quaternion[3]) * 360) / Math.PI;
/** A clip from keys of `[seconds, degrees]` for each bone it turns. */
const clip = (name, duration, bones, more = []) =>
  sdk.createAnimationClip3D({
    name,
    duration,
    tracks: [
      ...Object.entries(bones).map(([targetName, keys]) => ({
        targetName,
        path: 'quaternion',
        times: keys.map(([time]) => time),
        values: keys.flatMap(([, degrees]) => turned(degrees))
      })),
      ...more
    ]
  });

// Each clip names only the bones it moves, as one written by hand does. The walk would carry the figure off, and the
// fall turn it over, by the figure's own node, which has a name as the root of a rig does.
const IDLE = clip('idle', 1, {
  head: [
    [0, 10],
    [0.5, 20],
    [1, 10]
  ]
});
const WALK = clip(
  'walk',
  0.5,
  {
    leg: [
      [0, 30],
      [0.25, -30],
      [0.5, 30]
    ]
  },
  [{ targetName: 'figure', path: 'position', times: [0, 0.5], values: [0, 0, 0, 0, 0, 9] }]
);
/** Lifts the arm and leaves it there: a quarter of its time to come up. */
const ATTACK = clip('attack', 0.4, {
  arm: [
    [0, 0],
    [0.1, 90],
    [0.4, 90]
  ]
});
const DIE = clip(
  'die',
  0.5,
  {
    hips: [
      [0, 0],
      [0.5, 80]
    ]
  },
  [{ targetName: 'figure', path: 'quaternion', times: [0, 0.5], values: [...turned(0), ...turned(80)] }]
);
const CLIPS = [IDLE, WALK, ATTACK, DIE];

/** A figure of bones: its hips, with a head, an arm and a leg; no geometry, as nothing is drawn here. */
function figure() {
  const root = new sdk.Object3D();
  root.name = 'figure';
  const bones = {};
  for (const name of ['hips', 'head', 'arm', 'leg']) {
    bones[name] = new sdk.Bone3D();
    bones[name].name = name;
    (name === 'hips' ? root : bones.hips).addChild(bones[name]);
  }
  return { root, bones };
}

/**
 * A stage of the test's own round the engine's things: `setup` places the game's figures, `move` moves them inside the
 * game's own update, and `run` steps frames of a sixtieth of a second, calling `each` after every one.
 */
async function stage(t, setup, { slots = {}, models = {}, kinds = [] } = {}) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'window', before);
    else delete globalThis.window;
  });
  const mixers = [];
  /** The engine's mixer, which counts its updates. */
  class AnimationMixer3D extends sdk.AnimationMixer3D {
    updates = 0;
    constructor(root) {
      super(root);
      mixers.push(this);
    }
    update(seconds) {
      this.updates++;
      super.update(seconds);
    }
  }
  const things = new Set();
  const ends = [];
  let options;
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: { play() {} },
    scope: { use: held => ends.push(held) },
    time: 0,
    box: () => game.add(new sdk.Object3D()),
    add(node) {
      const thing = new sdk.PlayThing3D(node, 0xffffff, [0.5, 1, 0.5], [0, 1, 0]);
      things.add(thing);
      return thing;
    },
    remove(thing) {
      things.delete(thing);
      thing.leave();
    },
    onTap() {},
    /** As the engine's: everything of the world leaves it, and the setup runs again. */
    async restart() {
      for (const thing of things) thing.leave();
      things.clear();
      await options.setup(game);
    }
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener() {},
    parent: { postMessage() {} },
    __WING_STANDALONE_EGRET__: true,
    __WING_INLINE_BOOT__: { tuning: {}, slots, kinds, tables: {}, layout: {} },
    Egret: {
      async play3d(given) {
        options = given;
        await options.setup(game);
        return game;
      },
      projectToViewport3D: () => null,
      loadGltfFromUrl3D: async url => ({ scene: models[url].root, animations: models[url].clips ?? [], dispose() {} }),
      AnimationMixer3D,
      Skeleton3D: sdk.Skeleton3D
    }
  };
  const world = { mixers, things, ends, move: () => {} };
  await wingPlay3d({
    setup(wrapped, wing) {
      Object.assign(world, { game: wrapped, wing });
      return setup(wrapped, wing);
    },
    update: () => world.move()
  });
  await delay(5);
  world.controller = globalThis.window.__wingController;
  world.warnings = () => world.controller.runtime.warnings.join('\n');
  world.run = (frames, each = () => {}) => {
    for (let frame = 0; frame < frames; frame++) {
      options.update(1 / 60);
      each();
    }
  };
  return world;
}

/** The least and the most a bone is turned over some frames. */
function swing(world, frames, node) {
  const turns = [];
  world.run(frames, () => turns.push(turnOf(node)));
  return [Math.min(...turns), Math.max(...turns)];
}
const close = (actual, expected, what, within = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} is not ${expected}`);
/** Where a stand-in is, how it is turned and how large it is, in whole hundredths. */
const placeOf = thing =>
  ['x', 'y', 'z', 'rotationX', 'rotationY', 'rotationZ', 'scaleX', 'scaleY', 'scaleZ'].map(
    axis => Math.round(thing[axis] * 100) / 100 + 0
  );

test('a figure built in code stands, walks, strikes and falls by the clips it carries', async t => {
  const { root, bones } = figure();
  let hero;
  let given;
  const world = await stage(t, (game, wing) => {
    hero = wing.slot3d('hero', {
      fallback: () => game.add(root),
      clips: standIn => {
        given = standIn;
        return CLIPS;
      }
    });
    Object.assign(hero, { x: 3, y: 1, rotationY: 40, scale: 2 });
  });
  assert.equal(given, hero, 'the function is given the stand-in it is asked about');
  const { wing } = world;

  // Standing, its idle moves the head and nothing else.
  const nod = swing(world, 70, bones.head);
  assert.ok(nod[0] >= 9.9 && nod[0] < 11 && nod[1] > 19, `the idle nods between 10 and 20: ${nod}`);
  close(turnOf(bones.leg), 0, 'the leg stands');

  // It walks while the game moves it, and stands again when the game stops, its leg as it was built.
  world.move = () => {
    hero.x += 0.1;
  };
  const stride = swing(world, 60, bones.leg);
  assert.ok(stride[0] < -25 && stride[1] > 25, `the walk swings the leg both ways: ${stride}`);
  assert.deepEqual(placeOf(hero), [9, 1, 0, 0, 40, 0, 2, 2, 2], 'the game alone carries it');
  world.move = () => {};
  world.run(30);
  close(turnOf(bones.leg), 0, 'the leg stands again');

  // It strikes once, and goes back to standing.
  wing.act(hero, 'attack');
  world.run(12);
  close(turnOf(bones.arm), 90, 'the arm is up');
  world.run(60);
  close(turnOf(bones.arm), 0, 'the arm is down again');
  const after = swing(world, 70, bones.head);
  assert.ok(after[1] > 19, `it nods again: ${after}`);

  // It falls, stays down, and stands up when it is told to.
  wing.act(hero, 'die');
  world.run(180);
  close(turnOf(bones.hips), 80, 'it lies');
  wing.act(hero, 'idle');
  world.run(1);
  close(turnOf(bones.hips), 0, 'it stands');
  assert.ok(turnOf(bones.head) > 9.9, 'its idle plays');

  // Nothing Wing or a clip did moved the stand-in itself, and its node has its name still.
  assert.deepEqual(placeOf(hero), [9, 1, 0, 0, 40, 0, 2, 2, 2]);
  assert.equal(root.name, 'figure');
  assert.equal(world.warnings(), '');
});

test('a long move of a figure built in code ends within the time of its kind', async t => {
  const { root, bones } = figure();
  // Six seconds of showing the blow off, which a loaded model's attack ends within 1.2 too.
  const slow = clip('Slash', 6, {
    arm: [
      [0, 0],
      [5.9, 90],
      [6, 0]
    ]
  });
  let hero;
  const world = await stage(t, (game, wing) => {
    hero = wing.slot3d('hero', { fallback: () => game.add(root), clips: [IDLE, slow] });
  });
  world.run(5);
  world.wing.act(hero, 'attack');
  const blow = swing(world, 72, bones.arm);
  assert.ok(blow[1] > 80, `the whole blow is seen: ${blow}`);
  close(turnOf(bones.arm), 0, 'and is over after 1.2 seconds', 0.5);
});

test('a loaded model plays in the place of the figure and its clips, which go on when it leaves', async t => {
  const own = figure();
  const loaded = figure();
  const model = { root: loaded.root, clips: CLIPS };
  let hero;
  const world = await stage(
    t,
    (game, wing) => {
      hero = wing.slot3d('hero', { fallback: () => game.add(own.root), clips: CLIPS });
    },
    { models: { '/m/hero.glb': model } }
  );
  world.run(20);
  assert.ok(turnOf(own.bones.head) > 9.9);

  await world.controller.setSlot('hero', '/m/hero.glb');
  assert.equal(world.mixers.length, 2);
  const [figures, models] = world.mixers;
  const stopped = figures.updates;
  const shown = [...world.things].at(-1);
  const copy = Object.fromEntries(shown.node.children[0].children.map(bone => [bone.name, bone]));
  world.run(20);
  // The figure is as it was built, and its mixer is not stepped; the model is what stands, strikes and falls.
  assert.equal(figures.updates, stopped);
  for (const [name, bone] of Object.entries(own.bones)) close(turnOf(bone), 0, name);
  assert.ok(turnOf(copy.head) > 9.9);
  world.wing.act(hero, 'attack');
  world.run(12);
  close(turnOf(copy.arm), 90, "the model's arm");
  close(turnOf(own.bones.arm), 0, "the figure's arm");
  world.wing.act(hero, 'die');
  world.run(60);

  // Emptied, the slot gives the figure back: it lies where the model fell, and stands when it is told to.
  await world.controller.setSlot('hero', null);
  const last = models.updates;
  world.run(1);
  close(turnOf(own.bones.hips), 80, 'it lies as the model did');
  world.wing.act(hero, 'idle');
  world.run(20);
  close(turnOf(own.bones.hips), 0, 'it stands');
  assert.ok(turnOf(own.bones.head) > 9.9, 'and nods');
  assert.equal(models.updates, last);
});

test('a figure that leaves the world, a new screen and the end of the game let its clips go', async t => {
  // One rig for every screen, as a game that builds its figures once keeps them.
  const { root, bones } = figure();
  let hero;
  const world = await stage(t, (game, wing) => {
    wing.scenes.register('one', {
      setup(g, w) {
        hero = w.slot3d('hero', { fallback: () => g.add(root), clips: CLIPS });
      }
    });
    wing.scenes.register('two', {
      setup(g, w) {
        hero = w.slot3d('hero', { fallback: () => g.add(root), clips: () => CLIPS });
      }
    });
    return wing.scenes.start('one', game);
  });
  /** Strikes, and stops with the arm up and the head turned. */
  const strike = () => {
    world.run(5);
    world.wing.act(hero, 'attack');
    world.run(12);
    close(turnOf(bones.arm), 90, 'the arm is up');
  };
  const built = what => {
    for (const [name, bone] of Object.entries(bones)) close(turnOf(bone), 0, `${what}: ${name}`);
  };
  /** Stepped no more, whatever runs from now on. */
  const ended = mixer => {
    const { updates } = mixer;
    world.run(5);
    assert.equal(mixer.updates, updates);
  };

  strike();
  await world.wing.scenes.goto('two');
  built('the figure of a new screen begins as it was built');
  assert.equal(world.mixers.length, 2);
  ended(world.mixers[0]);
  strike();
  world.run(60);
  close(turnOf(bones.arm), 0, 'a pose of the screen before is not taken for the one it was built in');

  strike();
  await world.game.restart();
  built('a restart');
  ended(world.mixers[1]);

  strike();
  world.game.remove(hero);
  built('a removed figure');
  ended(world.mixers[2]);
  // Asked of what is gone, a move does nothing.
  world.wing.act(hero, 'attack');
  world.run(5);
  built('a removed figure asked to strike');

  await world.wing.scenes.goto('one');
  strike();
  for (const held of world.ends) held.dispose();
  built('the end of the game');
  ended(world.mixers[3]);
});

test('Wing leaves a figure without clips to its game, and a move it has no clip of', async t => {
  const plain = figure();
  const some = figure();
  let hero;
  let chest;
  const open = clip('open', 0.4, {
    arm: [
      [0, 0],
      [0.4, 60]
    ]
  });
  const world = await stage(t, (game, wing) => {
    hero = wing.slot3d('hero', { fallback: () => game.add(plain.root) });
    chest = wing.slot3d('chest', { fallback: () => game.add(some.root), clips: [open, WALK] });
  });
  // The game runs a mixer of its own: Wing makes none, and writes nothing over it.
  const mixer = new sdk.AnimationMixer3D(plain.root);
  mixer.clipAction(IDLE).play();
  mixer.update(0.5);
  for (const move of ['attack', 'hit', 'jump', 'die']) {
    world.wing.act(hero, move);
    world.run(10);
    close(turnOf(plain.bones.head), 20, move);
    close(turnOf(plain.bones.hips), 0, move);
    assert.deepEqual(placeOf(hero), [0, 0, 0, 0, 0, 0, 1, 1, 1], move);
  }
  assert.deepEqual(
    world.mixers.map(each => each.root),
    [some.root]
  );

  // A clip of a name of the game's own waits until the game asks for it, and ends as it was built.
  assert.deepEqual(swing(world, 40, some.bones.arm), [0, 0]);
  world.wing.act(chest, 'open');
  assert.ok(swing(world, 24, some.bones.arm)[1] > 55);
  world.run(20);
  close(turnOf(some.bones.arm), 0, 'the lid');
  // With no clip of standing it stands as it was built: its walk comes in from there, and goes back.
  const go = () => {
    chest.z += 0.1;
  };
  world.move = go;
  world.run(2);
  assert.ok(turnOf(some.bones.leg) < 10, `the first step: ${turnOf(some.bones.leg)}`);
  world.run(20);
  world.move = () => {};
  world.run(20);
  assert.deepEqual(swing(world, 30, some.bones.leg), [0, 0]);
  // No lunge, no flinch and no roll of Wing's: a move it has no clip of is the game's. Falling, it stops walking.
  world.move = go;
  world.run(8);
  world.wing.act(chest, 'hit');
  assert.ok(swing(world, 30, some.bones.leg)[1] > 25, 'hit, it walks on');
  world.wing.act(chest, 'die');
  const held = turnOf(some.bones.leg);
  assert.deepEqual(swing(world, 30, some.bones.leg), [held, held]);
  assert.deepEqual(placeOf(chest), [0, 0, 9, 0, 0, 0, 1, 1, 1]);
  world.wing.act(chest, 'idle');
  assert.ok(swing(world, 30, some.bones.leg)[1] > 25, 'told to stand, it walks again');
  assert.equal(world.warnings(), '');
});

test('clips that cannot play are told of, and leave the figure as it is', async t => {
  const world = await stage(t, (game, wing) => {
    const placed = () => game.add(figure().root);
    wing.slot3d('none', { fallback: placed, clips: () => null });
    wing.slot3d('map', { fallback: placed, clips: { idle: IDLE } });
    wing.slot3d('names', { fallback: placed, clips: ['idle'] });
    // Written out by hand, in plain arrays, which the engine's mixer cannot read.
    const written = { targetName: 'head', path: 'quaternion', times: [0, 1], values: [...turned(0), ...turned(60)] };
    wing.slot3d('written', { fallback: placed, clips: [{ name: 'idle', duration: 1, tracks: [written] }] });
    wing.slot3d('empty', { fallback: placed, clips: [{ name: 'idle', duration: 1, tracks: [null] }] });
    // The clip of another rig, and one that moves only the figure as a whole.
    wing.slot3d('other', { fallback: placed, clips: [clip('idle', 1, { spine: [[0, 0]] })] });
    wing.slot3d('whole', { fallback: placed, clips: [clip('idle', 1, { figure: [[0, 0]] })] });
  });
  world.run(3);
  assert.equal(world.mixers.length, 0);
  const said = world.warnings();
  for (const slot of ['map', 'names', 'written', 'empty'])
    assert.match(said, new RegExp(`slot3d\\('${slot}'\\).*AnimationClip3D`));
  for (const slot of ['other', 'whole']) assert.match(said, new RegExp(`slot3d\\('${slot}'\\).*没有对上`));
  assert.doesNotMatch(said, /'none'/);
});

// The figure is built with its arms at its sides here, and a service's with its arms held out: either showed for a
// moment after each blow, and through two clips that faded at once.
for (const kind of ['a loaded model', 'a figure built in code'])
  test(`the pose ${kind} was built in never shows between its clips`, async t => {
    const arm = degrees => ({
      arm: [
        [0, degrees],
        [0.4, degrees]
      ]
    });
    // Every clip holds the arm up, at 60 to 90 degrees; built, it hangs at 0.
    const clips = [
      clip('idle', 1, arm(60)),
      clip('walk', 0.5, arm(70)),
      clip('attack', 0.4, arm(90)),
      clip('hit', 0.4, arm(80)),
      clip('die', 0.4, arm(75))
    ];
    const own = figure();
    const loaded = figure();
    const isLoaded = kind === 'a loaded model';
    let hero;
    const world = await stage(
      t,
      (game, wing) => {
        hero = wing.slot3d('hero', { fallback: () => game.add(own.root), ...(isLoaded ? {} : { clips }) });
      },
      isLoaded ? { slots: { hero: '/m/hero.glb' }, models: { '/m/hero.glb': { root: loaded.root, clips } } } : {}
    );
    const shown = isLoaded ? [...world.things].at(-1).node.children[0] : own.bones.hips;
    const bone = shown.children.find(each => each.name === 'arm');
    const { wing } = world;
    const least = (what, frames) => {
      const [low] = swing(world, frames, bone);
      assert.ok(low > 59, `${what}: the arm came down to ${low}`);
    };
    world.run(30);
    wing.act(hero, 'attack');
    least('a blow and back to standing', 60);
    wing.act(hero, 'attack');
    world.run(6);
    wing.act(hero, 'attack');
    least('a second blow in the first', 28);
    wing.act(hero, 'attack');
    least('a third as the second fades', 10);
    wing.act(hero, 'hit');
    least('a hit that cuts a blow short', 5);
    wing.act(hero, 'attack');
    world.run(22);
    wing.act(hero, 'hit');
    least('a hit as a blow ends', 5);
    wing.act(hero, 'die');
    least('a fall that cuts a hit short', 60);
    close(turnOf(bone), 75, 'it lies as its fall ends');
    wing.act(hero, 'attack');
    least('a blow from where it lies', 20);
    close(turnOf(bone), 90, 'it strikes with its whole arm');
    least('and back to standing', 40);
    close(turnOf(bone), 60, 'nothing of the fall is left');
    // Steps taken and stopped again within a fade.
    for (const pace of [3, 5, 8]) {
      let frame = 0;
      world.move = () => {
        if (Math.floor(frame++ / pace) % 2 === 0) hero.x += 0.1;
      };
      least(`going and stopping every ${pace} frames`, 40);
    }
  });

// Told by its words, a clip such as `Standing Attack` is both how a figure stands and its blow.
for (const kind of ['a loaded model', 'a figure built in code'])
  test(`${kind} goes on standing or walking by the clip of a move that was cut short`, async t => {
    const sway = (name, bone) =>
      clip(name, 0.5, {
        [bone]: [
          [0, 0],
          [0.25, 40],
          [0.5, 0]
        ]
      });
    const clips = [sway('Standing Attack', 'arm'), sway('Run Cheer', 'leg'), sway('Hit', 'head')];
    const own = figure();
    const loaded = figure();
    const isLoaded = kind === 'a loaded model';
    let hero;
    const world = await stage(
      t,
      (game, wing) => {
        hero = wing.slot3d('hero', { fallback: () => game.add(own.root), ...(isLoaded ? {} : { clips }) });
      },
      isLoaded ? { slots: { hero: '/m/hero.glb' }, models: { '/m/hero.glb': { root: loaded.root, clips } } } : {}
    );
    const hips = isLoaded ? [...world.things].at(-1).node.children[0] : own.bones.hips;
    const bone = name => hips.children.find(each => each.name === name);
    const cutShort = (move, name) => {
      world.run(40);
      world.wing.act(hero, move);
      world.run(8);
      world.wing.act(hero, 'hit');
      world.run(60);
      const [low, high] = swing(world, 60, bone(name));
      assert.ok(low < 3 && high > 37, `after a ${move} cut short the ${name} goes from ${low} to ${high}`);
    };
    cutShort('attack', 'arm');
    world.move = () => {
      hero.x += 0.1;
    };
    cutShort('cheer', 'leg');
  });

test('a loaded model stands up whole, whatever its other clips leave alone', async t => {
  // The file's fall alone turns the hips, as an exporter that leaves out what does not move writes it.
  for (const clips of [
    [IDLE, DIE],
    [WALK, DIE]
  ]) {
    const loaded = figure();
    let hero;
    const world = await stage(
      t,
      (game, wing) => {
        hero = wing.slot3d('hero', {});
      },
      { slots: { hero: '/m/hero.glb' }, models: { '/m/hero.glb': { root: loaded.root, clips } } }
    );
    const hips = [...world.things].at(-1).node.children[0];
    world.run(10);
    world.wing.act(hero, 'die');
    world.run(60);
    close(turnOf(hips), 80, 'it lies');
    world.wing.act(hero, 'idle');
    world.run(1);
    close(turnOf(hips), 0, `it stands, with ${clips[0].name}`);
  }
});

test('told to stand in every frame, a figure that stands goes on with its idle', async t => {
  const { root, bones } = figure();
  let hero;
  const world = await stage(t, (game, wing) => {
    hero = wing.slot3d('hero', { fallback: () => game.add(root), clips: CLIPS });
  });
  // As a game that names how its figure is, each time it moves it.
  world.move = () => world.wing.act(hero, 'idle');
  const nod = swing(world, 70, bones.head);
  assert.ok(nod[1] > 19, `it nods: ${nod}`);
  // It ends a move still, and a fall.
  world.move = () => {};
  for (const [move, bone] of [
    ['attack', bones.arm],
    ['die', bones.hips]
  ]) {
    world.wing.act(hero, move);
    world.run(12);
    assert.ok(turnOf(bone) > 20, move);
    world.wing.act(hero, 'idle');
    world.run(1);
    close(turnOf(bone), 0, `${move} ended`);
  }
});

test('the controller lists the loaded models on the stage, one entry a slot', async t => {
  const city = figure();
  const hero = figure();
  const models = { '/m/city.glb': { root: city.root }, '/m/hero.glb': { root: hero.root, clips: CLIPS } };
  let towns;
  const world = await stage(
    t,
    (game, wing) => {
      towns = ['luoyang', 'luoyang', 'xian'].map(id => wing.slot3d('city-' + id, {}));
      wing.slot3d('hero', { fallback: () => game.add(figure().root), clips: CLIPS });
      wing.slot3d('gate', {});
    },
    { slots: { city: '/m/city.glb' }, models, kinds: ['city'] }
  );
  const listed = () => world.controller.getSlotModels();
  const entry = ({ object, ...rest }) => rest;
  assert.deepEqual(listed().map(entry), [
    { slotId: 'city-luoyang', source: 'city', url: '/m/city.glb', count: 2, clips: [] },
    { slotId: 'city-xian', source: 'city', url: '/m/city.glb', count: 1, clips: [] }
  ]);
  // Each `object` is the copy that stands in the world, to be measured and drawn there.
  const [luoyang, xian] = listed().map(each => each.object);
  assert.ok(luoyang instanceof sdk.Object3D && xian instanceof sdk.Object3D && luoyang !== xian);
  const placed = [...world.things].map(thing => thing.node);
  assert.ok(placed.includes(luoyang) && placed.includes(xian));
  assert.ok(![city.root, towns[0].node].includes(luoyang));
  // What the game built itself is in the other list, which a loaded model leaves.
  assert.deepEqual(
    world.controller.getStandIns().map(each => each.slotId),
    ['hero', 'gate']
  );
  await world.controller.setSlot('hero', '/m/hero.glb');
  assert.deepEqual(listed().map(entry).at(-1), {
    slotId: 'hero',
    source: 'hero',
    url: '/m/hero.glb',
    count: 1,
    clips: ['idle', 'walk', 'attack', 'die']
  });
  assert.deepEqual(
    world.controller.getStandIns().map(each => each.slotId),
    ['gate']
  );
  // One the game removes is counted no more, nor is one whose slot is emptied.
  world.game.remove(towns[0]);
  await world.controller.setSlot('hero', null);
  assert.deepEqual(
    listed().map(({ slotId, count }) => [slotId, count]),
    [
      ['city-luoyang', 1],
      ['city-xian', 1]
    ]
  );
});
