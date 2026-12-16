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
    x: 0,
    y: 0,
    foes: [20, 300, 450].map((x, id) => ({
      x,
      y: 20,
      id,
      flash: id === 2 ? 1 : 0,
      hp: 1,
      telegraph: 0,
      facing: 1
    }))
  };
  const swarm = makeSwarm(game, wing, layer),
    profile = profileSwarm();
  function paint(compact = false) {
    swarm.paint(run, compact);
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
