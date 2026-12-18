// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as engine from '@egret/engine';
import { convertDragonBones } from '../../tools/egret-migrate/dragonbones.mjs';
import { convertProject } from '../../tools/egret-migrate/convert.mjs';
import { rebuildProject } from '../../tools/egret-migrate/rebuild.mjs';
import { launchLegacyWeb } from '../../tools/egret-migrate/legacy-web.mjs';

test('conversion and rebuild retain solid page and player colors without carrying CSS into the game', async t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-backdrop-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'old'),
    out = path.join(root, 'new'),
    rebuilt = path.join(root, 'rebuilt');
  const write = (key, value) => {
    const file = path.join(source, key);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  };
  write('egretProperties.json', { engineVersion: '5.2.2', compilerVersion: '5.2.2', modules: [{ name: 'egret' }] });
  write('manifest.json', { game: ['bin-debug/Main.js'] });
  write('src/Main.ts', 'class Main extends egret.Sprite {}');
  write('resource/default.res.json', { resources: [], groups: [] });
  write(
    'index.html',
    '<style>html{background:#fff}body{background:#888;--private:no-copy}</style>' +
      '<div class="egret-player" style="background-color:#01aBcD" data-entry-class="Main" ' +
      'data-content-width="360" data-content-height="600" data-scale-mode="showAll"></div>'
  );
  write('engine.mjs', '/*! Egret engine 7.3.0 */\nexport {};');
  const esbuild = { transform: async code => ({ code }) };
  await convertProject({ source, out, engine: path.join(source, 'engine.mjs'), engineVersion: '7.3.0', esbuild });
  await rebuildProject({ source: out, out: rebuilt, esbuild });
  for (const owner of [out, rebuilt]) {
    const read = key => fs.readFileSync(path.join(owner, 'web', key), 'utf8');
    const { stage } = JSON.parse(read('project.json')).entities.find(e => e.id === 'e_client').data;
    assert.match(read('index.html'), /<body data-egret-migrate-page>/);
    assert.equal(stage.clearColor, 0x01abcd);
    assert.deepEqual(stage.cssBackground, { page: 0x888888, player: 0x01abcd });
    for (const key of ['project.json', 'game.mjs', 'index.html']) assert.doesNotMatch(read(key), /no-copy/);
  }
});

// Exercise the actual compatibility layer and engine scope with a controlled DOM and browser port.
async function open(stage, { embedded = false, styled = true, fail = false } = {}) {
  const body = {
    style: { backgroundColor: 'black' },
    hasAttribute: name => !embedded && name === 'data-egret-migrate-page'
  };
  const canvas = {
    ownerDocument: { body, defaultView: { AbortController } },
    parentElement: body,
    style: styled ? { backgroundColor: '' } : undefined
  };
  let frame;
  const sdk = {
    ...engine,
    async createBrowserGame(options) {
      frame = options;
      const game = await engine.createEngine({
        host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
      });
      const scope = game.createScope();
      const image = engine.createAssetType('sprite', engine.isTexture);
      game.assets.register(image, {
        async load() {
          return engine.createTexture(engine.createImageData2D({ width: 4, height: 4, pixels: new Uint8Array(64) }));
        },
        dispose(texture) {
          texture.dispose();
        }
      });
      return {
        engine: game,
        stage: game.stage,
        scope,
        async loadTexture(url) {
          return scope.use(await game.assets.acquire(engine.createAssetRef(image, url)));
        },
        pointer: { events: { tap: engine.createEventType('tap') } },
        loop: { start() {} },
        dispose: () => game.dispose()
      };
    }
  };
  const start = launchLegacyWeb(sdk, {
    canvas,
    width: 320,
    height: 180,
    projectId: 'p_backdrop',
    resources: { configUrl: 'resource/default.res.json', root: 'resource/', resources: [], groups: [] },
    createMain({ egret }) {
      if (fail) throw Error('failed entry');
      return new egret.DisplayObjectContainer();
    },
    ...stage
  });
  if (fail) await assert.rejects(start, /failed entry/);
  const game = fail ? undefined : await start;
  return { game, frame, canvas, body };
}

test('Web uses page and linear-srgb for a padded atlas and keeps pixel-crisp within the region', async () => {
  const data = convertDragonBones(
    {
      name: 'sprite',
      version: '5.5',
      frameRate: 8,
      armature: [
        {
          type: 'Armature',
          name: 'actor',
          bone: [{ name: 'root' }],
          slot: [{ name: 'part', parent: 'root' }],
          skin: [{ name: 'default', slot: [{ name: 'part', display: [{ name: 'tile' }] }] }],
          animation: []
        }
      ]
    },
    {
      name: 'atlas',
      imagePath: 'atlas.png',
      width: 4,
      height: 4,
      SubTexture: [{ name: 'tile', x: 1, y: 1, width: 2, height: 2 }]
    },
    { width: 4, height: 4, url: 'resource/atlas.png' }
  );
  data.atlas.paddedPage = { texture: 'atlas', bounds: [[1, 1, 2, 2]] };
  for (const preset of ['classic-parity', 'pixel-crisp']) {
    let actor;
    const { game, frame } = await open({
      nativeBones: true,
      upgrade: { preset },
      clearColor: 0x888888,
      cssBackground: { page: 0x888888 },
      resources: {
        configUrl: 'resource/default.res.json',
        root: 'resource/',
        resources: [{ name: 'atlas', type: 'image', url: 'resource/atlas.png' }],
        groups: [{ name: 'preload', keys: ['atlas'] }]
      },
      async createMain({ dragonBones, RES }) {
        await RES.loadConfig('resource/default.res.json', 'resource/');
        await RES.loadGroup('preload');
        const factory = new dragonBones.EgretFactory();
        factory.parseDragonBonesData(data);
        factory.parseTextureAtlasData(data, RES.getRes('atlas'));
        actor = factory.buildArmatureDisplay('actor');
        return actor;
      }
    });
    try {
      assert.equal(frame.clearAlpha, 0);
      const { samplingDomain, filter } = actor.armature.getSlot('part').display.sharedMaterial;
      assert.deepEqual(
        [samplingDomain, filter],
        preset === 'pixel-crisp' ? ['region', 'nearest'] : ['page', 'linear-srgb']
      );
    } finally {
      await game.dispose();
    }
  }
});

test('an admitted classic CSS color stays behind a transparent frame and follows the page or player', async () => {
  const { game, frame, canvas, body } = await open({ clearColor: 0, cssBackground: { page: 0x888888, player: 0 } });
  try {
    assert.equal(frame.clearColor, 0);
    assert.equal(frame.clearAlpha, 0);
    assert.equal(body.style.backgroundColor, '#888888');
    assert.equal(canvas.style.backgroundColor, '#000000');
  } finally {
    await game.dispose();
  }
  assert.equal(body.style.backgroundColor, 'black');
  assert.equal(canvas.style.backgroundColor, '');
  const embedded = await open({ clearColor: 0xff, cssBackground: { page: 0xff } }, { embedded: true });
  try {
    assert.equal(embedded.frame.clearAlpha, 0);
    assert.equal(embedded.body.style.backgroundColor, 'black');
    assert.equal(embedded.canvas.style.backgroundColor, '#0000ff');
    embedded.canvas.style.backgroundColor = 'red';
  } finally {
    await embedded.game.dispose();
  }
  assert.equal(embedded.canvas.style.backgroundColor, 'red');
  const failed = await open({ clearColor: 0xffffff, cssBackground: { page: 0xffffff } }, { fail: true });
  assert.equal(failed.body.style.backgroundColor, 'black');
});

test('explicit clear alpha reaches the browser host without changing page styles', async () => {
  for (const clearAlpha of [0, 0.5, 1]) {
    const { game, frame, canvas, body } = await open({
      clearColor: 0x888888,
      cssBackground: { page: 0x888888 },
      clearAlpha
    });
    try {
      assert.equal(frame.clearAlpha, clearAlpha);
      assert.equal(frame.clearColor, 0x888888);
      assert.equal(body.style.backgroundColor, 'black');
      assert.equal(canvas.style.backgroundColor, '');
    } finally {
      await game.dispose();
    }
  }
});

test('an opaque stage remains opaque for old projects, invalid colors and hosts without CSS', async () => {
  const cssBackground = { page: 0x888888 };
  for (const [stage, options] of [
    [{ clearColor: 0x888888 }],
    [{ clearColor: 0x888888, cssBackground }, { styled: false }],
    [{ clearColor: 0, cssBackground }],
    [{ clearColor: 0, cssBackground: { page: 'url(no-copy)', player: 0 } }],
    [{ clearColor: 0, cssBackground: { page: 0x1000000, player: 0 } }]
  ]) {
    const { game, frame, canvas, body } = await open(stage, options);
    try {
      assert.equal(frame.clearColor, stage.clearColor);
      assert.equal(frame.clearAlpha ?? 1, 1);
      assert.equal(body.style.backgroundColor, 'black');
      assert.equal(canvas.style?.backgroundColor ?? '', '');
    } finally {
      await game.dispose();
    }
  }
});
