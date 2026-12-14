// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createWingServer } from '../server/index.mjs';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import * as spine from '../public/vendor/spine/spine-core-4.3.13.min.mjs';

const original = { overrides: {}, props: [{ id: 'tree', x: 12 }], projectNotes: { keep: true } };
const slots = {
  settings: { keep: true },
  slots: [
    { id: 'hero', kind: 'spine2d', url: '/games-live/five-lanterns/assets/hero.png', custom: 7 },
    { id: 'avatar', kind: 'spine2d', file: 'assets/avatar.png' },
    { id: 'pawn', kind: 'model3d' },
    { id: 'empty', type: 'spine2d', label: 'Test', prompt: 'knight', custom: 11 }
  ]
};

async function project(t, template = true) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retro-api-'));
  const previous = process.env.EGRET_WING_HOME;
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      if (previous === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = previous;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const id = template ? 'five-lanterns' : 'test-project';
  const dir = path.join(gamesRoot, id);
  const copies = path.join(home, 'projects');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify({ id, mode: '3d', title: 'Test', revision: 1 }));
  fs.writeFileSync(path.join(dir, 'tuning.json'), '{"parameters":[]}');
  fs.writeFileSync(path.join(dir, 'game.mjs'), "import './src/main.ts';");
  fs.writeFileSync(path.join(dir, 'src/main.ts'), 'export const value = 1;');
  fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify(original));
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify(slots));
  app = await createWingServer({ gamesRoot, protectTemplates: template, port: 0, getLanHosts: () => ['127.0.0.1'] });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const url = (key = id) => app.url + '/api/projects/' + key;
  const request = async (route, body, status = 200, key) => {
    const response = await fetch(
      url(key) + '/' + route,
      body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: typeof body === 'string' ? body : JSON.stringify(body)
          }
    );
    const result = await response.json();
    assert.equal(response.status, status, route + ': ' + result.error);
    if (status >= 400) assert.ok(result.error);
    return result;
  };
  return { id, dir, copies, request, url, previewOrigin };
}

test('layout checks the unmodified starting point before copying and shares the saved UI with the stage', async t => {
  const { id, dir, copies, request, previewOrigin } = await project(t);
  const widget = { id: 'coins', kind: 'currency-bar', text: '10', x: -20, scale: 1.5, color: '#ffeeaa', fontSize: 23 };
  const overrides = { label: { signature: 'label:1', text: 'ok', backgroundColor: '#243334', scaleX: 2, scaleY: 2 } };
  const popup = {
    id: 'tips',
    kind: 'popup-panel',
    bodyText: 'tips',
    buttonText: 'close',
    action: 'close-popup',
    initialHidden: true
  };
  const layout = { overrides, uiWidgets: [widget, popup] };
  const save = { baseLayout: original, layout };
  for (const bad of [
    '{',
    { ...save, layout: { uiWidgets: [widget, widget] } },
    { ...save, layout: { uiWidgets: [{ ...popup, initialHidden: 'false' }] } },
    { ...save, layout: { uiWidgets: [{ ...widget, fontSize: 0 }] } },
    { ...save, layout: { uiWidgets: [{ ...widget, color: 'bad' }] } },
    { ...save, layout: { overrides: { label: { scaleX: '2' } } } },
    { ...save, layout: { overrides: { label: { signature: 'x'.repeat(301) } } } }
  ])
    await request('layout', bad, 400);
  assert.equal((await request('layout', { ...save, baseLayout: {} }, 409)).code, 'LAYOUT_CONFLICT');
  assert.deepEqual(fs.readdirSync(copies), []);
  const saved = await request('layout', save);
  assert.ok(saved.autoForked && saved.projects.some(p => p.id === saved.projectId));
  const copy = saved.projectId;
  assert.notEqual(copy, id);
  assert.equal(fs.readFileSync(path.join(dir, 'layout.json'), 'utf8'), JSON.stringify(original));
  assert.deepEqual(saved.layout, { ...original, ...layout });
  await request('layout', save, 409, copy);
  const stage = await (await fetch(previewOrigin + '/games-live/' + copy + '/boot.json')).json();
  assert.deepEqual(stage.layout, saved.layout);
  const legacy = await request('layout', { layout: { props: [] } }, 200, copy);
  assert.deepEqual(legacy.layout, { ...original, props: [], uiWidgets: [] });
});

test('offline rig creation protects occupied slots and template files even in a 3D project', async t => {
  const { dir, copies, request } = await project(t);
  await request('retro-rig', { create: true, slotId: 'hero' }, 409);
  await request('retro-rig', { create: true, slotId: 'avatar' }, 409);
  for (const slotId of ['pawn', 'unknown', '', '../outside']) await request('retro-rig', { create: true, slotId }, 400);
  await request('retro-rig?slotId=hero', undefined, 400);
  assert.deepEqual(fs.readdirSync(copies), []);
  const rig = await request('retro-rig', { create: true });
  assert.ok(rig.autoForked && rig.projects.some(p => p.id === rig.projectId));
  assert.ok(!slots.slots.some(s => s.id === rig.slotId));
  assert.equal(rig.document._wingSpineMeta.generator, 'motionforge');
  assert.equal(rig.document.skeleton.spine, '4.3.13');
  assert.ok(rig.atlasText.includes('.png'));
  assert.deepEqual(Object.keys(rig.pages), Object.keys(rig.document._wingSpineMeta.pageUrls));
  for (const data of Object.values(rig.pages)) assert.match(data, /^data:image\/png;base64,iVBOR/);
  assert.equal(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'), JSON.stringify(slots));
  assert.ok(!fs.existsSync(path.join(dir, 'assets')));
  const read = () => JSON.parse(fs.readFileSync(path.join(copies, rig.projectId, 'slots.json'), 'utf8'));
  assert.deepEqual(read().settings, slots.settings);
  assert.deepEqual(read().slots.slice(0, -1), slots.slots);
  assert.ok(
    read()
      .slots.at(-1)
      .url.startsWith('/games-live/' + rig.projectId + '/assets/')
  );
  const filled = await request('retro-rig', { create: true, slotId: 'empty' }, 200, rig.projectId);
  assert.equal(filled.autoForked, false);
  assert.equal(filled.slotId, 'empty');
  assert.equal(read().slots.length, slots.slots.length + 1);
  assert.equal(read().slots.find(s => s.id === 'empty').custom, 11);
  await request('retro-rig', { create: true, slotId: 'empty' }, 409, rig.projectId);
});

test('rig edits round-trip through disk, the stage, the runtime and the source archive', async t => {
  const { id, dir, request, url, previewOrigin } = await project(t, false);
  const { slotId, version, document } = await request('retro-rig', { create: true, slotId: 'empty' });
  const read = () => request('retro-rig?slotId=' + slotId);
  assert.equal((await read()).version, version);
  const { animations } = structuredClone(document);
  const idle = animations.idle.bones;
  idle.head.rotate[0].value = 24;
  idle.root = {
    ...idle.root,
    translatex: [
      { value: 3, curve: 'stepped' },
      { time: 1, value: 0 }
    ]
  };
  const body = { slotId, version, animations };
  const reversed = Object.fromEntries(Object.entries(animations).reverse());
  const saved = await request('retro-rig', { ...body, animations: reversed });
  assert.deepEqual(Object.keys(saved.document.animations), Object.keys(document.animations));
  assert.equal(saved.autoForked, false);
  assert.notEqual(saved.version, version);
  assert.deepEqual(saved.document, { ...document, animations });
  assert.deepEqual((await read()).document, saved.document);
  assert.equal((await request('retro-rig', body, 409)).code, 'RIG_CONFLICT');
  const stage = await (await fetch(previewOrigin + '/games-live/' + id + '/boot.json')).json();
  const stageDocument = await (await fetch(previewOrigin + stage.slots[slotId])).json();
  assert.deepEqual(stageDocument, saved.document);
  const atlas = new spine.TextureAtlas(saved.atlasText);
  for (const page of atlas.pages) {
    page.setTexture(
      new (class extends spine.Texture {
        setFilters() {}
        setWraps() {}
        dispose() {}
      })({ width: page.width, height: page.height })
    );
  }
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(stageDocument);
  const skeleton = new spine.Skeleton(data);
  skeleton.setupPose();
  const rest = skeleton.findBone('head').appliedPose.rotation;
  const state = new spine.AnimationState(new spine.AnimationStateData(data));
  state.setAnimation(0, 'idle', false);
  state.apply(skeleton);
  assert.ok(Math.abs(skeleton.findBone('head').appliedPose.rotation - rest - 24) < 1e-3);
  const response = await fetch(url() + '/export/source.zip');
  assert.equal(response.status, 200);
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const asset = 'assets/' + path.basename(stage.slots[slotId]);
  assert.deepEqual(JSON.parse(strFromU8(files[asset])).animations, animations);

  delete idle.root.translatex;
  if (!Object.keys(idle.root).length) delete idle.root;
  const removed = await request('retro-rig', { ...body, version: saved.version });
  assert.deepEqual(removed.document, { ...document, animations });
  // A byte-only external edit is still an edit. No stale save may reformat it.
  const file = path.join(dir, asset);
  fs.appendFileSync(file, ' ');
  await request('retro-rig', { ...body, version: removed.version }, 409);
  assert.ok(fs.readFileSync(file, 'utf8').endsWith(' '));
});

test('the editor refuses bad keys, unsupported changes and unsafe files without writing', async t => {
  const { dir, request } = await project(t, false);
  const { slotId, version, document } = await request('retro-rig', { create: true });
  const file = path.join(
    dir,
    'assets',
    fs.readdirSync(path.join(dir, 'assets')).find(s => s.endsWith('.spine.json'))
  );
  const before = fs.readFileSync(file);
  for (const edit of [
    a => {
      delete a.idle;
    },
    a => {
      a.idle.events = [];
    },
    a => {
      a.idle.bones.unknown = { rotate: [{ value: 20 }] };
    },
    a => {
      a.idle.bones.head.shearx = [{ value: 20 }];
    },
    a => {
      a.idle.bones.head.rotate = [];
    },
    a => {
      a.idle.bones.head.rotate = [{ time: 1 }, { time: 1 }];
    },
    a => {
      a.idle.bones.head.rotate = [{ value: '0' }];
    },
    a => {
      a.idle.bones.head.rotate = [{ time: -1 }];
    },
    a => {
      a.idle.bones.head.rotate = [{ curve: [0, 0, 3, 1] }, { time: 2 }];
    },
    a => {
      a.idle.bones.head.scalex = [{ value: 101 }];
    }
  ]) {
    const animations = structuredClone(document.animations);
    edit(animations);
    await request('retro-rig', { slotId, version, animations }, 400);
  }
  assert.deepEqual(fs.readFileSync(file), before);
  const route = 'retro-rig?slotId=' + slotId;
  for (const atlasUrl of [
    '/games-live/test-project/assets/../other.atlas',
    '/games-live/another/assets/file.atlas',
    'https://example.invalid/file.atlas'
  ]) {
    const broken = structuredClone(document);
    broken._wingSpineMeta.atlasUrl = atlasUrl;
    fs.writeFileSync(file, JSON.stringify(broken));
    await request(route, undefined, 400);
  }
  fs.writeFileSync(file, before);
  const atlas = path.join(dir, 'assets', path.basename(document._wingSpineMeta.atlasUrl));
  fs.appendFileSync(atlas, '\n');
  await request('retro-rig', { slotId, version, animations: document.animations }, 409);
  const link = path.join(dir, 'outside.atlas');
  fs.renameSync(atlas, link);
  fs.linkSync(link, atlas);
  await request(route, undefined, 400);
});

test('editing an existing multi-page template rig preserves unsupported tracks in the copy only', async t => {
  const { id, dir, copies, request, previewOrigin } = await project(t);
  const assets = path.join(dir, 'assets');
  fs.mkdirSync(assets);
  const prefix = '/games-live/' + id + '/assets/';
  const slotId = 'player';
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({
      slots: [{ id: slotId, kind: 'spine2d', url: prefix + 'player.spine.json' }]
    })
  );
  const doc = {
    skeleton: { spine: '4.3.13' },
    bones: [{ name: 'root' }],
    animations: {
      idle: {
        bones: { root: { translate: [{ x: 1, y: 0 }], rotate: [{ value: 6 }] } },
        events: [{ name: 'move', time: 0 }]
      }
    },
    _wingSpineMeta: {
      atlasUrl: prefix + 'player.atlas',
      pageUrls: { 'a.png': prefix + 'first.png', 'b.png': prefix + 'second.png' }
    }
  };
  const file = path.join(assets, 'player.spine.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  fs.writeFileSync(path.join(assets, 'player.atlas'), 'a.png\nsize: 1,1\n\nb.png\nsize: 1,1\n');
  fs.writeFileSync(path.join(assets, 'first.png'), encodeRgbaToPng(1, 1, Buffer.from([255, 0, 0, 255])));
  fs.writeFileSync(path.join(assets, 'second.png'), encodeRgbaToPng(1, 1, Buffer.from([0, 0, 255, 255])));
  const { version, pages } = await request('retro-rig?slotId=player');
  assert.deepEqual(Object.keys(pages), ['a.png', 'b.png']);
  assert.notEqual(pages['a.png'], pages['b.png']);
  const animations = structuredClone(doc.animations);
  const { root } = animations.idle.bones;
  root.translatex = [{ value: 4 }];
  const body = { slotId, version, animations };
  await request('retro-rig', body, 400);
  delete root.translatex;
  root.rotate[0].value = 12;
  await request('retro-rig', { ...body, version: 'stale' }, 409);
  assert.deepEqual(fs.readdirSync(copies), []);
  const saved = await request('retro-rig', body);
  assert.ok(saved.autoForked);
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(doc));
  assert.deepEqual(saved.document, { ...doc, animations });
  const stage = await (await fetch(previewOrigin + '/games-live/' + saved.projectId + '/boot.json')).json();
  const copy = await (await fetch(previewOrigin + stage.slots[slotId])).json();
  assert.deepEqual(copy.animations, animations);
  assert.equal(copy._wingSpineMeta.atlasUrl, '/games-live/' + saved.projectId + '/assets/player.atlas');
});
