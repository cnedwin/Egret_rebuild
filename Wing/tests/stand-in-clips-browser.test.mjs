// SPDX-License-Identifier: Apache-2.0
// A creature a game builds in code with the engine's `createSdfRig3D`, in an exported page and a real browser: it idles,
// walks as the game moves it, strikes, falls and stands up by the clips it carries, and gives its place to a loaded
// model and takes it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { exportPlayableHtml } from '../server/exporter.mjs';
import * as sdk from '../vendor/egret3d/egret3d.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');

// The rig, its clips and its place in the world, as an agent writes them. Its idle moves the head alone, its walk the
// legs, its attack the arm and its fall the whole body.
const GAME = `import {createSdfRig3D,sdfCapsule,sdfEllipsoid,sdfSphere,sdfUnion} from '@egret/3d';
import {wingPlay3d} from '@egret/wing/runtime';

function creature() {
  const red = 0xff2010;
  const body = sdfEllipsoid([0.3, 0.4, 0.24], { at: [0, 0.9, 0], color: red });
  const head = sdfSphere(0.24, { at: [0, 1.5, 0], color: red });
  const limb = (from: [number, number, number], to: [number, number, number]) => sdfCapsule(from, to, 0.09, { color: red });
  const arm = limb([0.3, 1.1, 0], [0.42, 0.62, 0]);
  const legs = [limb([0.15, 0.6, 0], [0.15, 0.1, 0]), limb([-0.15, 0.6, 0], [-0.15, 0.1, 0])];
  const rig = createSdfRig3D(sdfUnion([body, head, arm, ...legs], { smooth: 0.05 }), [
    { name: 'body', at: [0, 0.1, 0], parts: body },
    { name: 'head', parent: 'body', at: [0, 1.3, 0], parts: head },
    { name: 'arm', parent: 'body', at: [0.3, 1.1, 0], parts: arm },
    { name: 'legL', parent: 'body', at: [0.15, 0.6, 0], parts: legs[0] },
    { name: 'legR', parent: 'body', at: [-0.15, 0.6, 0], parts: legs[1] }
  ], { triangles: 1500 });
  return {
    rig,
    clips: [
      rig.clip('idle', 1, { head: [[0, [0, 0.3, 0]], [0.5, [0, -0.3, 0]], [1, [0, 0.3, 0]]] }),
      rig.clip('walk', 0.5, {
        legL: [[0, [0.6, 0, 0]], [0.25, [-0.6, 0, 0]], [0.5, [0.6, 0, 0]]],
        legR: [[0, [-0.6, 0, 0]], [0.25, [0.6, 0, 0]], [0.5, [-0.6, 0, 0]]]
      }),
      rig.clip('attack', 0.5, { arm: [[0, [0, 0, 0]], [0.15, [0, 0, 2.2]], [0.5, [0, 0, 2.2]]] }),
      rig.clip('die', 0.6, { body: [[0, [0, 0, 0]], [0.6, [0, 0, 1.5]]] })
    ]
  };
}

await wingPlay3d({width:320,height:320,pauseButton:false,
  setup(game,wing) {
    game.look({ background: 0x000000, fog: 0 });
    game.camera.x = 0; game.camera.y = 1; game.camera.z = 5;
    game.camera.lookAt(0, 0.9, 0);
    const { rig, clips } = creature();
    const hero = wing.slot3d('hero', { fallback: () => game.add(rig.root), clips });
    const seen: Record<string, number>[] = [];
    (window as any).check = { wing, hero, seen, speed: 0, time: 0 };
    // How far each bone is turned in each frame, and where the game has the creature.
    game.every(1/60, () => {
      const turn = (name: string) => 2 * Math.acos(Math.min(1, Math.abs(rig.bones[name]!.quaternion[3]!)));
      seen.push({ time: (window as any).check.time, head: turn('head'), arm: turn('arm'), leg: turn('legL'), body: turn('body'), x: hero.x, y: hero.y, rotationZ: hero.rotationZ });
    });
  },
  update(seconds) {
    const check = (window as any).check;
    if (!check) return;
    check.time += seconds;
    // To and fro before the camera.
    if (check.speed) check.hero.x = Math.sin(check.time * check.speed) * 0.4;
  }
});`;

/** A box of a file with a clip of its own, as a small .glb. */
function boxModel() {
  const glb = Buffer.from(sdk.exportGlb3D(sdk.createBoxGeometry3D({ width: 1, height: 2, depth: 1 })));
  const jsonBytes = glb.readUInt32LE(12);
  const model = JSON.parse(glb.toString('utf8', 20, 20 + jsonBytes));
  const bin = glb.subarray(28 + jsonBytes);
  // Two keys: the times, then the place of the node.
  const keys = Buffer.from(new Float32Array([0, 1, 0, 0, 0, 0, 1, 0]).buffer);
  const at = bin.length;
  model.buffers[0].byteLength = at + keys.length;
  const view = model.bufferViews.push(
    { buffer: 0, byteOffset: at, byteLength: 8 },
    { buffer: 0, byteOffset: at + 8, byteLength: 24 }
  );
  const accessor = model.accessors.push(
    { bufferView: view - 2, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
    { bufferView: view - 1, componentType: 5126, count: 2, type: 'VEC3' }
  );
  model.animations = [
    {
      name: 'Idle',
      samplers: [{ input: accessor - 2, output: accessor - 1 }],
      channels: [
        { sampler: 0, target: { node: model.nodes.findIndex(node => node.mesh !== undefined), path: 'translation' } }
      ]
    }
  ];
  let json = JSON.stringify(model);
  json += ' '.repeat((4 - (json.length % 4)) % 4);
  const head = Buffer.alloc(28);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + json.length + at + keys.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.write('JSON', 16);
  head.writeUInt32LE(at + keys.length, 20);
  head.write('BIN\0', 24);
  return Buffer.concat([head.subarray(0, 20), Buffer.from(json), head.subarray(20), bin, keys]);
}

/** The box of the red creature in a picture, in pixels: its width and height, and how much of it is drawn. */
function redBox(png) {
  const { width, height, rgba } = decodePngToRgba(png);
  let [left, right, top, bottom, count] = [width, 0, height, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      if (rgba[at] < 60 || rgba[at] < rgba[at + 1] * 2) continue;
      count++;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  return { width: right - left, height: bottom - top, count };
}

test('a creature built in code idles, walks, strikes and falls by its own clips in an exported page', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the exported game'
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-stand-in-clips-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  fs.mkdirSync(path.join(dir, 'src'));
  for (const [name, data] of Object.entries({
    'slots.json': { slots: [{ id: 'hero', kind: 'model3d' }] },
    'wing.project.json': { id: 'demo', title: 'Creature', mode: '3d', width: 320, height: 320, revision: 1 },
    'layout.json': { props: [], uiWidgets: [] },
    'tuning.json': { parameters: [] }
  }))
    fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
  fs.writeFileSync(path.join(dir, 'game.mjs'), "import './src/main.ts';");
  fs.writeFileSync(path.join(dir, 'src/main.ts'), GAME);
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(
    file,
    await exportPlayableHtml({
      projectDir: dir,
      vendorDir: path.join(wingDir, 'vendor'),
      sdkPath: path.join(wingDir, 'public/runtime/wing-sdk.mjs'),
      offlineApp: true
    })
  );
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 320 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(file).href);
    await page
      .waitForFunction(() => window.check?.seen.length > 5, undefined, { timeout: 30000 })
      .catch(error => assert.fail(errors.join('|') || error.message));
    /**
     * Asks something of the game, lets `seconds` of its own time go by, and gives the least and the most each reading
     * had from then on.
     */
    const during = async (seconds, ask = () => {}) => {
      const from = await page.evaluate(`(${ask})(window.check), window.check.time`);
      await page.waitForFunction(until => window.check.time >= until, from + seconds, { timeout: 30000 });
      return page.evaluate(since => {
        const rows = window.check.seen.filter(row => row.time > since);
        const range = {};
        for (const key of Object.keys(rows[0]))
          range[key] = [Math.min(...rows.map(r => r[key])), Math.max(...rows.map(r => r[key]))];
        return range;
      }, from);
    };
    const still = ([low, high], what) => assert.ok(low < 0.01 && high < 0.01, `${what} moved: ${low} to ${high}`);

    // Standing, the head turns alone.
    const idle = await during(1.2);
    assert.ok(idle.head[1] > 0.25, JSON.stringify(idle));
    for (const bone of ['arm', 'leg', 'body']) still(idle[bone], bone);
    const standing = redBox(await page.screenshot());
    assert.ok(standing.height > standing.width * 1.3, `it stands: ${JSON.stringify(standing)}`);

    // The game moves it: its legs go, and stop with it.
    const walk = await during(1.5, check => void (check.speed = 3));
    assert.ok(walk.leg[1] > 0.45 && walk.leg[0] < 0.2, JSON.stringify(walk.leg));
    await during(0.5, check => void (check.speed = 0));
    still((await during(0.3)).leg, 'the leg of a standing creature');

    // One attack: the arm goes up once, and the creature goes back to its idle.
    const attack = await during(1.2, check => check.wing.act(check.hero, 'attack'));
    assert.ok(attack.arm[1] > 2.1, JSON.stringify(attack.arm));
    const raised = await page.evaluate(() => {
      const arms = window.check.seen.map(row => row.arm > 1);
      return arms.filter((up, index) => up && !arms[index - 1]).length;
    });
    assert.equal(raised, 1);
    const back = await during(1.2);
    still(back.arm, 'the arm after the blow');
    assert.ok(back.head[1] > 0.25, 'it idles again');

    // It falls, on the screen too, and lies there; told to, it stands.
    await during(1, check => check.wing.act(check.hero, 'die'));
    const lying = await during(0.5);
    assert.ok(lying.body[0] > 1.49, JSON.stringify(lying.body));
    const fallen = redBox(await page.screenshot());
    assert.ok(fallen.width > fallen.height * 1.2, `it lies: ${JSON.stringify(fallen)}`);
    await during(0.2, check => check.wing.act(check.hero, 'idle'));
    const up = await during(1.2);
    still(up.body, 'the body of one that stands');
    assert.ok(up.head[1] > 0.25);
    // The game alone placed and turned it all along.
    const place = await page.evaluate(() => {
      const { seen } = window.check;
      return [Math.max(...seen.map(row => Math.abs(row.y))), Math.max(...seen.map(row => Math.abs(row.rotationZ)))];
    });
    assert.deepEqual(place, [0, 0]);

    // A file for the slot takes its place, and is listed for the check with its clips; the creature's clips stop.
    const url = 'data:model/gltf-binary;base64,' + boxModel().toString('base64');
    const listed = await page.evaluate(async address => {
      const { __wingController: controller, check } = window;
      const applied = await controller.setSlot('hero', address);
      const models = controller.getSlotModels().map(({ object, url, ...rest }) => {
        let triangles = 0;
        object.traverse(node => {
          triangles += (node.geometry?.drawCount ?? 0) / 3;
        });
        return { ...rest, own: url === address, triangles, drawn: object.visible, code: check.hero.node.visible };
      });
      return { state: applied.state, models, standIns: controller.getStandIns().length };
    }, url);
    assert.deepEqual(listed, {
      state: 'applied',
      models: [
        {
          slotId: 'hero',
          source: 'hero',
          count: 1,
          clips: ['Idle'],
          own: true,
          triangles: 12,
          drawn: true,
          code: false
        }
      ],
      standIns: 0
    });
    for (const bone of ['head', 'arm', 'leg', 'body'])
      still((await during(0.4))[bone], bone + ' of the hidden creature');
    await page.evaluate(() => window.__wingController.setSlot('hero', null));
    assert.ok((await during(1.2)).head[1] > 0.25, 'the creature idles again');
    assert.deepEqual(await page.evaluate(() => window.__wingController.getSlotModels()), []);
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.__wingController.runtime.warnings), []);
  } finally {
    await browser.close();
  }
});
