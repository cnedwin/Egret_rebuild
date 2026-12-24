// Run with node --test checks/swarm.test.mjs. Only the engine boundary is stubbed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { setImmediate as settle } from 'node:timers/promises';
import test from 'node:test';
import { data } from '../src/data.ts';

const engine =
  'data:text/javascript,' +
  encodeURIComponent(`
  export class Bitmap {}
  export const createSharedMaterial2D = value => value;
  export const createTexturedGeometry2D = value => value;
  export class Mesh2D {
    constructor(lease,geometry){this.setContent(lease,geometry)}
    setContent(lease,geometry){this.lease=lease;this.geometry=geometry}
    clear(){this.lease=null}
    dispose(){this.clear()}
  }
`);
const hooks = registerHooks({
  resolve(name, context, next) {
    return name === '@egret/2d' ? { url: engine, shortCircuit: true } : next(name, context);
  }
});
const { makeSwarm, profileSwarm } = await import('../src/scenes/swarm.ts');
const { beaconLight } = await import('../src/scenes/beaconView.ts');
const { damageLabelX } = await import('../src/scenes/lampwright.ts');
hooks.deregister();

const bytes = readFileSync(new URL('../assets/foe-moth.png', import.meta.url));
const stock = 'data:image/png;base64,' + bytes.toString('base64');
const other = Buffer.from(bytes);
other[other.length - 1] ^= 1;
const custom = 'data:image/png;base64,' + other.toString('base64');
function fixture() {
  data.rules = { foeCap: 16, openingEnemy: 'moth' };
  data.enemies = [{ rank: 'ordinary', id: 'moth', slot: 'foe-moth', artWidth: 35 }];
  const meshes = [],
    actors = [],
    owned = [],
    leases = [],
    requests = new Map();
  const scope = {
    state: 'open',
    use(v) {
      owned.push(v);
      return v;
    },
    close() {
      this.state = 'closed';
      for (const v of owned.reverse()) v.dispose();
    }
  };
  const layer = {
    addChild(mesh) {
      meshes.push(mesh);
      return mesh;
    }
  };
  const wing = {
    url: stock,
    asset() {
      return this.url;
    },
    slot2d() {
      const a = {};
      actors.push(a);
      return a;
    }
  };
  function lease(url, height = 75) {
    const value = {
      url,
      releases: 0,
      value: { width: 90, height },
      release() {
        this.releases++;
      }
    };
    leases.push(value);
    return value;
  }
  const game = {
    scope,
    view: { x: 0, y: 0 },
    screen: { x: 0, y: 0, width: 960, height: 540 },
    sprite() {
      return layer;
    },
    reducedMotion: false,
    browser: {
      async loadTexture(url) {
        if (url === stock || url === custom) return lease(url);
        return new Promise((resolve, reject) => requests.set(url, { resolve, reject }));
      }
    }
  };
  const run = {
    time: 1,
    litAt: [0, 0, 0],
    x: 0,
    y: 0,
    foes: [20, 300, 450].map((x, id) => ({
      x,
      y: 20,
      id,
      flash: id === 2 ? 1 : 0,
      hp: 1,
      action: 'walk',
      telegraph: 0,
      facing: 1
    }))
  };
  const swarm = makeSwarm(game, wing, layer),
    profile = profileSwarm();
  function paint(compact = false) {
    swarm.paint(run, compact, beaconLight(run, game.reducedMotion));
    const visible = meshes.filter(m => m.visible);
    assert.equal(
      profile.submittedQuads,
      visible.reduce((n, m) => n + m.geometry.indices.length / 6, 0)
    );
    assert.equal(profile.visible, profile.slots + profile.quads);
    return visible.map(m => m.lease.url);
  }
  return { paint, wing, game, run, profile, requests, lease, leases, actors, meshes, ready: swarm.ready };
}

test('normal and flash passes count panels separately from foes, without rebuilding on quality switches', async () => {
  const f = fixture();
  await f.ready;
  f.paint();
  assert.equal(f.profile.quads, 2);
  assert.equal(f.profile.submittedQuads, 6);
  f.paint(true);
  assert.equal(f.profile.submittedQuads, 2);
  f.game.reducedMotion = true;
  f.paint();
  assert.equal(f.profile.submittedQuads, 2);
  f.game.reducedMotion = false;
  f.paint();
  assert.equal(f.profile.submittedQuads, 6);
  assert.equal(f.meshes.length, 2);
  f.game.scope.close();
});

test('the lit site catches wings in distance order without moving contacts or spending more panels', async () => {
  const f = fixture();
  await f.ready;
  const { run, game } = f;
  game.view.x = -100;
  run.x = 192;
  run.y = 20;
  const [near, east, west] = run.foes;
  near.x = 216;
  east.x = 384;
  west.x = 0;
  west.flash = 0;
  east.facing = -1;
  const before = structuredClone(run.foes);
  assert.equal(beaconLight(run, false), undefined);
  run.litAt[0] = 1;
  run.time = 1.17;
  f.paint();
  const mesh = f.meshes[0];
  assert.ok(f.actors[0].scaleX < 0.8 && f.actors[0].sharedMaterial);
  assert.ok(mesh.geometry.lightColors.every(c => c === 1));
  assert.equal(f.profile.submittedQuads, 6);

  run.x = 218;
  run.time = 1.52;
  assert.equal(beaconLight(run, false).site.x, 192);
  f.paint();
  const { positions, lightColors: colors } = mesh.geometry;
  // Three panels per moth. The outside corners fold around a fixed body.
  assert.ok(positions[18] - positions[0] < 22);
  assert.equal((positions[8] + positions[10]) / 2, east.x);
  // The lamp-facing edges are warmer even with mirrored UVs.
  assert.ok(colors[2] < colors[38] && colors[50] > colors[86]);
  assert.equal(colors[6], colors[18]);
  assert.equal(colors[22], colors[34]);
  assert.equal(f.profile.submittedQuads, 6);
  assert.deepEqual(run.foes, before);
  f.paint(true);
  assert.equal(f.profile.submittedQuads, 2);
  assert.ok(mesh.geometry.lightColors[2] < 1);
  game.reducedMotion = true;
  f.paint();
  assert.ok(mesh.geometry.lightColors.every(c => c === 1));
  assert.equal(f.actors[0].sharedMaterial, null);
  game.reducedMotion = false;
  run.time = 2.61;
  f.paint();
  assert.equal(beaconLight(run, false), undefined);
  assert.ok(mesh.geometry.lightColors.every(c => c === 1));
  assert.equal(f.meshes.length, 1);
  assert.equal(f.actors.length, 3);
  game.scope.close();
});

test('beacon light leaves entry warnings, damage flashes and the ferry crossing alone', async () => {
  const f = fixture();
  await f.ready;
  const { run } = f;
  run.litAt = [1, 0, 0];
  run.time = 1.48;
  run.foes[0].flash = 0.05;
  run.foes[1].telegraph = 0.1;
  run.foes[2].x = 355;
  f.paint();
  assert.equal(f.actors[0].sharedMaterial.dark[0], 1);
  for (const mesh of f.meshes) {
    assert.ok(mesh.geometry.lightColors.every((c, i) => i % 4 === 3 || c === 1));
  }
  run.litAt = [1, 1.1, 1.3];
  assert.equal(beaconLight(run, false), undefined);
  f.game.scope.close();
});

test('same-size custom art stays whole, restoring stock restores the wing animation', async () => {
  const f = fixture();
  await f.ready;
  f.paint();
  f.wing.url = custom;
  assert.deepEqual(f.paint(), [stock, stock]);
  assert.equal(f.profile.slots, 0);
  await settle();
  assert.deepEqual(f.paint(), [custom, custom]);
  assert.equal(f.profile.submittedQuads, 2);
  f.wing.url = stock;
  f.paint();
  await settle();
  f.paint();
  assert.equal(f.profile.submittedQuads, 6);
  assert.equal(f.actors.length, 3);
  assert.equal(f.meshes.length, 2);
  f.game.scope.close();
  assert.ok(f.leases.every(v => v.releases === 1));
});

test('latest edit wins, failed edits keep one skin and late leases are released on exit', async () => {
  const f = fixture();
  await f.ready;
  f.paint();
  f.wing.url = 'slow';
  f.paint();
  f.wing.url = 'fast';
  f.paint();
  f.requests.get('fast').resolve(f.lease('fast', 150));
  await settle();
  assert.deepEqual(f.paint(), ['fast', 'fast']);
  assert.ok(f.actors[0].scaleY > 2);
  f.requests.get('slow').resolve(f.lease('slow'));
  await settle();
  assert.deepEqual(f.paint(), ['fast', 'fast']);
  f.wing.url = 'bad';
  f.paint();
  f.requests.get('bad').reject(Error('decode'));
  await settle();
  assert.deepEqual(f.paint(), ['fast', 'fast']);
  assert.equal(f.profile.slots, 0);
  f.wing.url = 'late';
  f.paint();
  f.game.scope.close();
  f.requests.get('late').resolve(f.lease('late'));
  await settle();
  assert.ok(f.leases.every(v => v.releases === 1));
});

test('a decoded edit never clears a paused frame and can be superseded before paint', async () => {
  const f = fixture();
  await f.ready;
  f.paint();
  f.wing.url = 'discard';
  f.paint();
  const discard = f.lease('discard');
  f.requests.get('discard').resolve(discard);
  await settle();
  assert.ok(f.meshes.every(m => m.visible && m.lease.url === stock));
  f.wing.url = 'final';
  f.paint();
  assert.equal(discard.releases, 1);
  f.requests.get('final').resolve(f.lease('final'));
  await settle();
  f.game.scope.close();
  assert.ok(f.leases.every(v => v.releases === 1));
});

test('damage labels clear the hood, stay on the stage at its edges and leave distant hits alone', () => {
  assert.equal(damageLabelX(473, 220, 480, 270, 960), 422);
  assert.equal(damageLabelX(492, 290, 480, 270, 960), 538);
  assert.equal(damageLabelX(34, 220, 35, 270, 960), 93);
  assert.equal(damageLabelX(920, 220, 908, 270, 960), 850);
  assert.equal(damageLabelX(480, 108, 480, 270, 960), 480);
  assert.equal(damageLabelX(610, 235, 480, 270, 960), 610);
});
