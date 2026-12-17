// SPDX-License-Identifier: Apache-2.0
// Use only a trusted gallery checkout. The game owns the atlas packing,
// costume geometry and animation. This extractor runs it in a fresh page.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const [g, out, ...looks] = process.argv.slice(2);
const i = resolve(import.meta.dirname, '../../..');
if (!g || !i || !out) throw Error('node wardrobe.mjs <gallery> <new-output> [look ...]');
const G = resolve(g),
  I = resolve(i),
  O = resolve(out);
const get = (base, file) => import(pathToFileURL(join(base, file)));
const { fingerprintFile, logicalPath, canonicalTextBytes } = await get(I, 'tools/lib/file-identity.mjs');
const { chromium } = await get(I, 'Wing/node_modules/playwright-core/index.mjs');
const git = (...args) => execFileSync('git', ['-C', G, ...args], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 8 });
const commit = git('rev-parse', 'HEAD').trim();
const files = new Map(
  git('ls-tree', '-r', '-z', commit, '--', 'LoveElective', 'shared/egret/78e6468cbd3391b67903d3334e4523f7d71d4d64')
    .split('\0')
    .filter(Boolean)
    .map(line => {
      const [meta, p] = line.split('\t');
      return [p, meta.split(' ')[2]];
    })
);
const hashes = new Map();
const read = p => {
  const src = logicalPath(
    p.startsWith('vendor/') && inventory.files.includes(p.slice(7))
      ? 'shared/egret/' + inventory.revision + '/' + p.slice(7)
      : 'LoveElective/' + p
  );
  const hash = fingerprintFile(G, src);
  const body = readFileSync(join(G, src));
  const blob = createHash('sha1')
    .update('blob ' + body.length + '\0')
    .update(body)
    .digest('hex');
  assert.equal(blob, files.get(src), 'untracked/modified ' + src);
  assert.equal(hash.sha256, createHash('sha256').update(body).digest('hex'));
  hashes.set(src, hash);
  return body;
};
const asJSON = (file, data) => writeFileSync(file, canonicalTextBytes(JSON.stringify(data, null, 2)), { flag: 'wx' });
const inventory = JSON.parse(read('engine-files.json'));
const pageImportMap = read('index.html')
  .toString()
  .match(/<script type="importmap">[\s\S]*?<\/script>/)[0];
for (const p of [
  'README.md',
  'test/bones.test.mjs',
  'test/avatar-browser.mjs',
  'src/art/avatar.mjs',
  'lib/egret-bones/source.json'
])
  read(p);
const origin = 'https://love-extract.invalid';
mkdirSync(O);
const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
const records = [],
  errors = [];
let page;
const manifest = {
  commit,
  browser: browser.version(),
  node: process.version,
  entry: 'LoveElective/src/art/avatar.mjs#show',
  test: 'LoveElective/test/bones.test.mjs',
  runtime: 'LoveElective/src/art/avatar-bones.mjs#loadRig',
  records,
  errors
};
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    try {
      if (u.origin !== origin || route.request().method() !== 'GET') throw Error('offline local requests only');
      if (u.pathname === '/')
        return await route.fulfill({
          contentType: 'text/html',
          body:
            '<!doctype html><meta charset=utf-8>' +
            pageImportMap +
            '<body style="margin:0"><main aria-label="Avatar rehearsal" style="width:1280px;height:720px"></main></body>'
        });
      if (u.pathname === '/favicon.ico') return route.fulfill({ status: 204 });
      const p = logicalPath(decodeURIComponent(u.pathname.slice(1)));
      const type = {
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.webp': 'image/webp',
        '.png': 'image/png',
        '.json': 'application/json'
      }[extname(p)];
      if (!type) throw Error('unexpected dependency ' + p);
      return await route.fulfill({ contentType: type, body: read(p) });
    } catch (e) {
      errors.push(String(e));
      console.error(String(e));
      await route.abort();
    }
  });
  await page.goto(origin);
  const list = await page.evaluate(async () => {
    const A = await import('./src/art/avatar-atlas.mjs');
    const S = await import('./src/art/avatar-rig.mjs');
    const { loadRig } = await import('./src/art/avatar-bones.mjs');
    const { createStage } = await import('./src/engine/stage.mjs');
    const { createBonesRig } = await import('./lib/egret-bones/egret-bones.mjs');
    const stage = await createStage(document.querySelector('main'), {
      backend: 'webgl2',
      onError: e => {
        throw e;
      }
    });
    stage.start();
    window.prepared = { A, S, loadRig, stage, createBonesRig };
    return Object.keys(S.rigs);
  });
  const chosen = looks.length
    ? looks
    : ['hero-hoodie', 'qingge-casual', 'linxia', 'bailu', 'hero', 'xinglan-casual', 'zhiwei', 'tangmi'];
  assert.ok(chosen.every(name => list.includes(name) && /^[a-z-]+$/.test(name)));
  for (const name of chosen) {
    const a = await page.evaluate(async name => {
      const { A, S, loadRig, stage, createBonesRig } = window.prepared;
      const spec = { id: name.split('-')[0], wear: A.sourceWear(name) };
      if (A.outfitIllustration(spec) !== name) throw Error('look mismatch');
      const image = await A.loadFullFigure(name);
      const input = A.fitAtlas(stage, image, name, spec);
      const { rig, layers, pages, splitBase } = input;
      const actor = await loadRig(stage, input, () => true);
      try {
        stage.root.addChild(actor.node);
        const skeleton = S.outfitSkeleton(rig, layers);
        const atlas = pages
          .map(({ width, height }, n) => {
            const regions = layers
              .filter(layer => layer.page === n)
              .map(layer => layer.name + '\nbounds: ' + layer.region.join(','))
              .join('\n');
            return [
              'p' + n + '.png',
              'size: ' + width + ',' + height,
              'filter: Linear,Linear',
              'repeat: none',
              'pma: false',
              regions,
              ''
            ].join('\n');
          })
          .join('\n');
        const exportPages = pages.map((p, n) => (n === 0 && splitBase ? splitBase() : p));
        const stamps = exportPages.map(p => {
          const { data } = p.getContext('2d').getImageData(0, 0, p.width, p.height);
          let stamp = 2166136261;
          for (const v of new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4))
            stamp = Math.imul(stamp ^ v, 16777619);
          return (stamp >>> 0).toString(16);
        });
        if (actor.fingerprint !== stamps.join('.')) throw Error('atlas and actor mismatch');
        const doc = createBonesRig(skeleton, atlas);
        actor.play('greet', false);
        const open = actor.animation.meshes;
        for (let i = 0; i < 9; i++) actor.advance(0.05);
        const closed = actor.animation.meshes;
        for (let i = 0; i < 30; i++) actor.advance(0.05);
        const end = actor.animation.meshes;
        if (!open || closed !== open + 1 || end !== open || actor.animation.clip !== 'idle')
          throw Error('blink or settle failed');
        return {
          skeleton,
          atlas,
          png: exportPages.map(p => p.toDataURL('image/png').split(',')[1]),
          source: decodeURIComponent(new URL(image.src).pathname.slice(1)),
          stamps,
          split: !!splitBase,
          blink: [open, closed, end],
          clips: doc.animations.map(({ name, duration }) => ({ name, duration }))
        };
      } finally {
        actor.dispose();
      }
    }, name);
    const dir = join(O, name);
    mkdirSync(dir);
    asJSON(join(dir, 'character.bones.json'), a.skeleton);
    writeFileSync(join(dir, 'character.atlas'), canonicalTextBytes(a.atlas), { flag: 'wx' });
    const pages = a.png.map((v, n) => {
      const file = 'p' + n + '.png';
      writeFileSync(join(dir, file), Buffer.from(v, 'base64'), { flag: 'wx' });
      return file;
    });
    const outputs = ['character.bones.json', 'character.atlas', ...pages].map(p => fingerprintFile(O, name + '/' + p));
    const record = {
      name,
      source: hashes.get('LoveElective/' + a.source),
      stamps: a.stamps,
      split: a.split,
      blink: a.blink,
      clips: a.clips,
      bones: a.skeleton.bones.length,
      outputs
    };
    assert.ok(record.source);
    asJSON(join(dir, 'source.json'), { ...record, commit });
    records.push(record);
    console.log(records.length, name, record.bones, pages.length, record.blink.join('/'));
  }
  assert.deepEqual(errors, []);
} finally {
  try {
    await page?.evaluate(() => window.prepared?.stage.native.dispose?.());
    await page?.close();
  } catch (e) {
    errors.push(String(e));
  } finally {
    await browser.close();
  }
  manifest.sources = [...hashes.values()].sort((a, b) => a.path.localeCompare(b.path));
  manifest.closed = !!page?.isClosed() && !browser.isConnected();
  asJSON(join(O, 'source.json'), manifest);
  console.log('closed', manifest.closed, 'errors', errors.length);
}
assert.deepEqual(errors, []);
