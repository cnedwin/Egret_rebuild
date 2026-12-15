// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import { createWingServer } from '../server/index.mjs';
import { readRetroRig } from '../server/retro-project.mjs';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';
import { expressionFixture } from './retro-expression-fixture.mjs';

async function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-bones-export-'));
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
  const gamesRoot = path.join(home, 'games'),
    id = 'export-test',
    dir = path.join(gamesRoot, id);
  const { document, atlasText, slot, png } = expressionFixture(id);
  const write = (name, bytes) => fs.writeFileSync(path.join(dir, name), bytes);
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  write('wing.project.json', JSON.stringify({ id, mode: '2d', title: 'Demo' }));
  write('slots.json', JSON.stringify({ slots: [slot] }));
  write('tuning.json', '{"parameters":[]}');
  write('game.mjs', 'export const game = true;');
  document.skins.push({ name: 'night', attachments: { left: { open: { path: 'closed', width: 32, height: 32 } } } });
  document.animations.jump = { bones: { head: { translatey: [{}, { time: 0.3, value: 12 }] } } };
  document.animations['</script>'] = {};
  document.skeleton.images = '/private/workspace/';
  const refresh = (page = '第二页.png') => {
    document._wingBonesMeta.pageUrls = {
      'face.png': '/games-live/' + id + '/assets/face.png',
      [page]: '/games-live/' + id + '/assets/extra.png'
    };
    document._wingBonesMeta.previewUrl = '/private/unused.png';
    write('assets/face.bones.json', JSON.stringify(document));
    write('assets/face.atlas', atlasText.replace('\ngrin\n', '\n\n' + page + '\nsize: 192,128\ngrin\n'));
    write('assets/face.png', png);
    write('assets/extra.png', png);
  };
  refresh();
  app = await createWingServer({ gamesRoot, port: 0, getLanHosts: () => ['127.0.0.1'] });
  const url = app.url + '/api/projects/' + id;
  const owner = (await (await fetch(url)).json()).project.projectKey;
  const version = () => readRetroRig({ id, dir }, 'face').version;
  const get = (hash, key = owner) =>
    fetch(url + '/export/bones.zip?slotId=face&version=' + hash, { headers: key ? { 'x-wing-project-key': key } : {} });
  const archive = async () => {
    const response = await get(version());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/zip');
    assert.match(response.headers.get('content-disposition'), /^attachment; filename=".*\.zip"$/);
    return unzipSync(new Uint8Array(await response.arrayBuffer()));
  };
  const post = async (body, status = 200, key = owner) => {
    const response = await fetch(url + '/retro-rig', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { 'x-wing-project-key': key } : {}) },
      body: JSON.stringify(body)
    });
    const result = await response.json();
    assert.equal(response.status, status, result.error);
    return result;
  };
  return { home, dir, png, get, write, version, refresh, archive, document, post, url, owner };
}

test('a keyed export is a portable, checksummed snapshot of exactly the saved rig and its atlas', async t => {
  const { get, version, archive, png, dir } = await setup(t);
  const before = version();
  for (const [hash, owner, status] of [
    [before, null, 400],
    [before, 'other', 409],
    ['', undefined, 400],
    ['0'.repeat(64), undefined, 409]
  ]) {
    const response = await get(hash, owner);
    assert.equal(response.status, status);
    assert.ok((await response.json()).error);
  }
  const files = await archive();
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  assert.equal(manifest.format, 'egret.bones/1');
  assert.deepEqual(manifest.pages, ['face.png', '第二页.png']);
  assert.deepEqual(manifest.clips, ['idle', 'jump', '</script>']);
  assert.deepEqual(manifest.expressions, ['blink', 'smile']);
  assert.deepEqual(manifest.skins, ['default', 'night']);
  assert.deepEqual(
    manifest.files.map(f => f.path).sort(),
    Object.keys(files)
      .filter(name => !['manifest.json', 'SHA256SUMS'].includes(name))
      .sort()
  );
  for (const file of manifest.files) {
    assert.equal(file.bytes, files[file.path].length);
    assert.equal(file.sha256, createHash('sha256').update(files[file.path]).digest('hex'));
  }
  const sums = strFromU8(files.SHA256SUMS).trimEnd().split('\n');
  assert.equal(sums.length, manifest.files.length + 1);
  for (const line of sums)
    assert.equal(line.slice(0, 64), createHash('sha256').update(files[line.slice(66)]).digest('hex'));
  assert.equal(manifest.preview, 'preview.html');
  for (const name of manifest.pages) assert.deepEqual(Buffer.from(files[name]), png);
  const text = strFromU8(files[manifest.skeleton]);
  const html = strFromU8(files[manifest.preview]);
  assert.doesNotMatch(text + html, /\/games-live\/|\/private\/|unused\.png/);
  assert.equal(html.match(/<\/script>/g).length, 1);
  assert.match(html, /data:image\/png;base64,/);
  assert.ok(files['README.txt'] && files.LICENSE && files.NOTICE);
  const doc = JSON.parse(text);
  assert.equal(doc._wingBonesMeta.atlasUrl, manifest.atlas);
  assert.equal(doc._wingBonesMeta.pageUrls['第二页.png'], '第二页.png');
  const rig = createBonesRig(doc, strFromU8(files[manifest.atlas]));
  assert.equal(rig.pose({ animation: 'idle', skin: 'night', expression: 'smile' }).draws.at(-1).page, 1);
  assert.equal(before, version());
  fs.appendFileSync(path.join(dir, 'assets/face.atlas'), '\n');
  assert.equal((await get(before)).status, 409);
});

test('the exported player, rig and name guide work in an empty folder with no Wing installation', async t => {
  const { home, archive } = await setup(t);
  const files = await archive();
  assert.ok(files['bones.guide.json']);
  const guide = JSON.parse(strFromU8(files['bones.guide.json']));
  assert.ok(guide.character.clips.some(c => c.name === 'idle'));
  assert.deepEqual(guide.character.expressions, ['blink', 'smile']);
  assert.ok(guide.api.setAnimationLayers.example);
  assert.match(guide.api.setAnimationLayers.example, /"jump".*"head"/);
  assert.match(guide.api.setExpression.example, /"blink"/);
  assert.equal(guide.api.onAnimationEvent.example, null);
  assert.doesNotMatch(JSON.stringify(guide.api), /'wave'|'attack'|'arm'/);
  assert.doesNotMatch(JSON.stringify(guide), /games-live|projectKey|slotId|pageUrls/);
  const out = fs.mkdtempSync(path.join(home, 'isolated-'));
  for (const file of [
    'runtime/egret-bones.mjs',
    'runtime/motionforge/pose.mjs',
    'runtime/pose.mjs',
    'runtime/atlas.mjs',
    'runtime/skin-gl.mjs'
  ]) {
    fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    fs.writeFileSync(path.join(out, file), files[file]);
  }
  const { createBonesSurface } = await import(pathToFileURL(path.join(out, 'runtime/skin-gl.mjs')).href);
  assert.equal(createBonesSurface({ getContext: () => null }, [], []), null);
  const kit = await import(pathToFileURL(path.join(out, 'runtime/egret-bones.mjs')).href);
  const rig = kit.createBonesRig(
    JSON.parse(strFromU8(files['character.bones.json'])),
    strFromU8(files['character.atlas'])
  );
  const actor = kit.createBonesPlayer(rig);
  actor.play('idle');
  assert.equal(actor.setExpression('blink', 0.5), true);
  actor.update(0.2);
  assert.equal(actor.pose().draws.find(d => d.slot === 'left').attachment, 'closed');
  actor.update(0.4);
  assert.equal(actor.pose().draws.find(d => d.slot === 'left').attachment, 'open');
  actor.dispose();
});

test('unsafe or ambiguous archive page names, broken pixels and missing files fail closed', async t => {
  const { get, version, refresh, write, dir, png } = await setup(t);
  for (const page of ['../extra.png', 'x/y.png', 'a\\b.png', 'NUL.png', 'FACE.PNG', 'face.png#hidden.png', 'bad.txt']) {
    refresh(page);
    assert.equal((await get(version())).status, 400, page);
  }
  refresh();
  write('assets/extra.png', png.subarray(0, 33));
  assert.equal((await get(version())).status, 400);
  const before = version();
  fs.unlinkSync(path.join(dir, 'assets/extra.png'));
  assert.equal((await get(before)).status, 400);
});

test('the HTML works on its own without a network and redraws after a clip, skin or expression change', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to exercise offline playback'
}, async t => {
  const { home, archive, document, refresh } = await setup(t);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 980, height: 630 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => {
      if (/^https?:/.test(r.url())) errors.push(r.url());
    });
    await page.context().setOffline(true);
    const load = async name => {
      const file = path.join(home, name);
      fs.writeFileSync(file, (await archive())['preview.html']);
      await page.goto(pathToFileURL(file).href);
      await page
        .waitForFunction(
          () => {
            const c = document.querySelector('canvas');
            return !!c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data[3];
          },
          undefined,
          { timeout: 5000 }
        )
        .catch(e => assert.fail(errors.join(' ') || e.message));
    };
    await load('preview.html');
    await page.locator('#play').click();
    await page.locator('#clips button[data-name="jump"]').click();
    assert.equal(await page.locator('#clips button[aria-pressed="true"]').innerText(), 'jump');
    const pixels = () =>
      page.evaluate(async () => {
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        return document.querySelector('canvas').toDataURL();
      });
    const normal = await pixels();
    await page.locator('#skin').selectOption('night');
    const night = await pixels();
    assert.ok(normal !== night);
    await page.locator('#expression').selectOption('smile');
    assert.ok(night !== (await pixels()));
    document.animations = {};
    refresh();
    await load('static.html');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

const dataUrl = files => 'data:application/zip;base64,' + Buffer.from(zipSync(files)).toString('base64');
function revise(files, edit) {
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  edit(files, manifest);
  const hash = name => createHash('sha256').update(files[name]).digest('hex');
  manifest.files = manifest.files.map(({ path }) => ({ path, bytes: files[path].length, sha256: hash(path) }));
  files['manifest.json'] = strToU8(JSON.stringify(manifest));
  files.SHA256SUMS = strToU8(
    [...manifest.files.map(f => f.path), 'manifest.json'].map(p => hash(p) + '  ' + p + '\n').join('')
  );
  return dataUrl(files);
}

test('portable kits written before the WebGL module still import, incomplete runtimes do not', async t => {
  const { post, archive, document } = await setup(t);
  const files = await archive();
  const without = name =>
    revise(files, (files, manifest) => {
      delete files[name];
      manifest.files = manifest.files.filter(row => row.path !== name);
    });
  const old = without('runtime/skin-gl.mjs');
  const result = await post({ create: true, bonesArchive: old });
  assert.deepEqual(result.document.animations, document.animations);
  await post({ create: true, bonesArchive: without('runtime/egret-bones.mjs') }, 400);
});

test('ZIP import reconstructs a new slot from data only, without copying or running the included viewer', async t => {
  const { post, archive, dir, document, version, png, get, url, owner } = await setup(t);
  const before = version();
  const files = await archive();
  const bonesArchive = revise(files, f => {
    f['preview.html'] = strToU8('<b>untrusted preview</b>');
    f['runtime/pose.mjs'] = strToU8('throw Error("never evaluate imported code");');
    f['runtime/skin-gl.mjs'] = strToU8('throw Error("never evaluate imported code");');
  });
  await post({ create: true, bonesArchive, slotId: 'face' }, 409);
  await post({ create: true, bonesArchive }, 400, null);
  await post({ create: true, bonesArchive, dragonBones: {} }, 400);
  const result = await post({ create: true, bonesArchive });
  assert.notEqual(result.slotId, 'face');
  assert.deepEqual(result.document.animations, document.animations);
  assert.deepEqual(result.document.expressions, document.expressions);
  assert.deepEqual(result.document.skins, document.skins);
  assert.deepEqual(Object.keys(result.pages), ['face.png', '第二页.png']);
  const meta = result.document._wingBonesMeta;
  assert.ok(
    Object.values(meta.pageUrls).every(url => /^\/games-live\/export-test\/assets\/bones-[a-f0-9-]+\.png$/.test(url))
  );
  assert.equal(new Set(Object.values(meta.pageUrls)).size, 2);
  for (const url of Object.values(meta.pageUrls))
    assert.deepEqual(fs.readFileSync(path.join(dir, 'assets', path.basename(url))), png);
  assert.equal(before, version());
  const created = fs.readdirSync(path.join(dir, 'assets')).filter(name => name.startsWith('bones-'));
  assert.equal(created.length, 4);
  assert.ok(created.every(name => /\.(?:atlas|bones\.json|png)$/.test(name)));
  const reexport = await fetch(url + '/export/bones.zip?slotId=' + result.slotId + '&version=' + result.version, {
    headers: { 'x-wing-project-key': owner }
  });
  assert.equal(reexport.status, 200);
  const regenerated = unzipSync(new Uint8Array(await reexport.arrayBuffer()));
  assert.doesNotMatch(strFromU8(regenerated['preview.html']), /untrusted preview/);
  assert.doesNotMatch(strFromU8(regenerated['runtime/pose.mjs']), /never evaluate imported code/);
  assert.doesNotMatch(strFromU8(regenerated['runtime/skin-gl.mjs']), /never evaluate imported code/);
  assert.deepEqual(regenerated['character.bones.json'], files['character.bones.json']);
  assert.equal((await get(before)).status, 200);
});

test('corrupt bytes, false declarations, unsafe names and incompatible content never create a slot', async t => {
  const { post, archive, dir } = await setup(t);
  const before = fs.readFileSync(path.join(dir, 'slots.json'));
  const assets = fs.readdirSync(path.join(dir, 'assets'));
  const bad = archive => post({ create: true, bonesArchive: archive }, 400);
  await bad('data:application/zip;base64,AAAA');
  const files = await archive();
  await bad(dataUrl({ ...files, 'face.png': files.LICENSE }));
  await bad(dataUrl({ ...files, 'other.mjs': files.LICENSE }));
  await bad(dataUrl({ ...files, '../notes.txt': files.LICENSE }));
  await bad(dataUrl({ ...files, SHA256SUMS: files.LICENSE }));
  for (const edit of [
    (f, m) => {
      m.clips = ['invented'];
    },
    (f, m) => {
      m.skins = ['night'];
    },
    (f, m) => {
      m.expressions = ['blink'];
    },
    (f, m) => {
      m.pages.reverse();
    },
    (f, m) => {
      m.skeleton = '../secret';
    },
    f => {
      f['face.png'] = f['face.png'].subarray(0, 33);
    },
    f => {
      f['character.atlas'] = strToU8(strFromU8(f['character.atlas']).replace('192,128', '200,128'));
    },
    f => {
      const doc = JSON.parse(strFromU8(f['character.bones.json']));
      doc._wingBonesMeta.pageUrls['face.png'] = 'https://example.invalid/face.png';
      f['character.bones.json'] = strToU8(JSON.stringify(doc));
    }
  ])
    await bad(revise({ ...files }, edit));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'slots.json')), before);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'assets')), assets);
});

test('the guide describes actual names without exposing files, and legacy Spine cannot use the native archive', async t => {
  const { url, owner, write, document, version, get } = await setup(t);
  const response = await fetch(new URL('/api/bones/guide', url));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).format, 'egret.bones/1');
  const guide = await (
    await fetch(url + '/retro-rig?slotId=face&view=guide', { headers: { 'x-wing-project-key': owner } })
  ).json();
  assert.ok(guide.examples.slot2d.includes('wing.slot2d("face"'));
  assert.match(guide.examples.setAnimationLayers, /"jump".*"head"/);
  assert.deepEqual(guide.expressions, ['blink', 'smile']);
  assert.deepEqual(
    guide.clips.map(c => c.name),
    Object.keys(document.animations)
  );
  assert.doesNotMatch(JSON.stringify(guide), /data:image|games-live|previewUrl/);
  write(
    'slots.json',
    JSON.stringify({ slots: [{ id: 'face', kind: 'spine2d', url: '/games-live/export-test/assets/old.spine.json' }] })
  );
  write(
    'assets/old.spine.json',
    JSON.stringify({
      bones: document.bones,
      animations: document.animations,
      skeleton: { spine: '4.3.0' },
      _wingSpineMeta: document._wingBonesMeta
    })
  );
  assert.equal((await get(version())).status, 400);
});

test('a static package opens as an editable rest pose without changing its geometry', async t => {
  const { document, refresh, archive, post } = await setup(t);
  document.animations = {};
  refresh();
  const files = await archive();
  assert.deepEqual(JSON.parse(strFromU8(files['manifest.json'])).clips, []);
  const { api } = JSON.parse(strFromU8(files['bones.guide.json']));
  for (const key of ['act', 'setAnimationLayers', 'setAnimationState', 'onAnimationEvent'])
    assert.equal(api[key].example, null);
  assert.ok(api.setExpression.example);
  const result = await post({ create: true, bonesArchive: dataUrl(files) });
  const { readableRig } = await import('../src/retro-rig-model.ts');
  assert.ok(readableRig(result.document));
  const rig = createBonesRig(result.document, result.atlasText);
  assert.deepEqual(rig.pose({ animation: 'idle', time: 0 }), rig.pose({}));
  const animations = {
    idle: {
      bones: {
        head: {
          rotate: [
            { time: 0, value: 0 },
            { time: 1, value: 18 }
          ]
        }
      }
    }
  };
  const saved = await post({ slotId: result.slotId, version: result.version, animations });
  assert.deepEqual(saved.document.animations, animations);
  assert.notEqual(saved.version, result.version);
});

test('the archive ceiling is enforced before base64 decoding', async () => {
  const { readBonesZip } = await import('../server/retro-bones-export.mjs');
  const text = 'data:application/zip;base64,' + 'A'.repeat(64 * 1024 * 1024 + 4);
  assert.throws(() => readBonesZip(text, () => assert.fail('Should not parse an oversized archive')), /48 MiB/);
});

test('a near-limit PNG and its embedded preview fit a full HTTP export/import cycle', {
  skip: process.env.WING_TEST_LARGE_BONES !== '1' && 'Set WING_TEST_LARGE_BONES=1 for the 16 MiB atlas stress case'
}, async t => {
  const { version, get, write, post } = await setup(t);
  const { randomBytes } = await import('node:crypto');
  const { encodePng } = await import('../server/motionforge/lib/png.mjs');
  const width = 2048,
    height = 2046;
  const png = encodePng({ width, height, data: randomBytes(width * height * 4) });
  assert.ok(png.length <= 16 * 1024 * 1024);
  write('assets/face.png', png);
  write('assets/face.atlas', expressionFixture().atlasText.replace('192,128', width + ',' + height));
  const response = await get(version());
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.ok(bytes.length > 32 * 1024 * 1024 && bytes.length <= 48 * 1024 * 1024);
  const restored = await post({
    create: true,
    bonesArchive: 'data:application/zip;base64,' + bytes.toString('base64')
  });
  assert.ok(restored.pages['face.png'] === 'data:image/png;base64,' + Buffer.from(png).toString('base64'));
});

test('offline frame capture applies slot, attachment, timeline and premultiplied atlas colors', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE for browser color checks'
}, async t => {
  const { home, write, archive, refresh, document } = await setup(t);
  const { chromium } = await import('playwright-core');
  const { encodePng, decodePng } = await import('../server/motionforge/lib/png.mjs');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
    await page.context().setOffline(true);
    const load = async name => {
      const file = path.join(home, name);
      fs.writeFileSync(file, (await archive())['preview.html']);
      await page.goto(pathToFileURL(file).href);
      await page.waitForFunction(
        () => {
          const c = document.querySelector('canvas');
          return c.getContext('2d').getImageData(c.width / 2 + 20, c.height / 2, 1, 1).data[3] > 0;
        },
        undefined,
        { timeout: 5000 }
      );
    };
    const capture = async expected => {
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 4000 }),
        page.locator('#capture').click()
      ]);
      const { width, height, data } = decodePng(fs.readFileSync(await download.path()));
      // Include the shared diagonal to catch double blending on translucent quads.
      for (const offset of [0, 20]) {
        const i = (Math.floor(height / 2) * width + Math.floor(width / 2) + offset) * 4;
        const actual = Array.from(data.slice(i, i + 4));
        assert.ok(
          expected.every((v, k) => Math.abs(v - actual[k]) <= 2),
          JSON.stringify({ actual, expected, offset })
        );
      }
    };
    document.slots[0].color = 'ff0000ff';
    document.skins[0].attachments.face.face.color = '80ffffff';
    document.animations = { red: {}, green: { slots: { face: { rgb: [{ color: '00ff00' }] } } } };
    refresh();
    await load('tint.html');
    await capture([128, 0, 0, 255]);
    await page.locator('#clips button[data-name="green"]').click();
    await capture([0, 220, 0, 255]);
    document.slots[0].color = 'ffffffff';
    document.skins[0].attachments.face.face.color = 'ffffffff';
    refresh();
    const { atlasText } = expressionFixture();
    write('assets/face.atlas', atlasText.replace('192,128', '192,128\npma: true'));
    const data = Buffer.alloc(192 * 128 * 4, Buffer.from([96, 64, 32, 128]));
    write('assets/face.png', encodePng({ width: 192, height: 128, data }));
    await load('pma.html');
    await capture([191, 128, 64, 128]);
    await page.locator('#clips button[data-name="green"]').click();
    await capture([0, 128, 0, 128]);
  } finally {
    await browser.close();
  }
});
