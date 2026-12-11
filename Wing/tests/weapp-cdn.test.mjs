// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { planWechatCdn, wechatCdnDestination } from '../server/weapp-cdn.mjs';

const boot = 'subpackages/assets/';
const late = 'subpackages/assets_2/';
const extra = 'subpackages/assets_3/';
const loading = {
  startup: { packages: ['first'], bytes: 300 },
  stages: [
    { id: 'town', packages: ['second'], bytes: 400 },
    { id: 'cave', packages: ['third'], bytes: 500 }
  ],
  parts: [
    { name: 'first', root: boot, stage: 'startup', bytes: 300 },
    { name: 'second', root: late, stage: 'town', bytes: 400 },
    { name: 'third', root: extra.slice(0, -1), stage: 'cave', bytes: 500 }
  ]
};
const text = value => new TextEncoder().encode(value);
const json = value => text(JSON.stringify(value));
const image = late + 'Art/夏 夜.baked.png';
const sound = extra + 'wind.mp3';
const raw = Uint8Array.of(99, 0, 255, 13, 10, 88).subarray(1, 5);
const digest = createHash('sha256')
  .update(Uint8Array.of(0, 255, 13, 10))
  .digest('hex');

test('plans only deferred media, preserving exact paths and raw view bytes without a CDN', () => {
  const entries = {
    [sound]: text('abc'),
    [boot + 'title.png']: raw,
    [late + 'game.js']: text('private code'),
    [late + 'manifest.json']: json({ private: 'private config' }),
    [late + 'project.config.json']: json({ private: 'private config' }),
    [late + 'index.wasm']: raw,
    [late + 'icon.svg']: raw,
    [late + 'file.bin']: raw,
    [late + 'model.glb']: raw,
    [extra + 'empty.png']: new Uint8Array(),
    'subpackages/assets_30/other.png': raw,
    'icon.png': raw,
    [image]: raw
  };
  const snapshot = structuredClone({ entries, loading });
  const plan = planWechatCdn(entries, loading);
  assert.equal(plan.mode, 'plan-only');
  assert.equal(plan.origin, null);
  assert.equal(plan.bytes, 7);
  assert.deepEqual(
    plan.files.map(f => [f.path, f.stage, f.url]),
    [
      [image, 'town', null],
      [sound, 'cave', null]
    ]
  );
  assert.deepEqual(plan.files[0], {
    path: image,
    stage: 'town',
    bytes: 4,
    sha256: digest,
    key: 'sha256/' + digest + '/' + image,
    url: null
  });
  assert.doesNotMatch(JSON.stringify(plan), /private code|private config/);
  assert.deepEqual({ entries, loading }, snapshot);
  const reversed = Object.fromEntries(Object.entries(entries).reverse());
  assert.deepEqual(planWechatCdn(reversed, { ...loading, parts: loading.parts.toReversed() }), plan);
});

test('keeps a safe HTTPS prefix, encodes once, and versions only changed objects', () => {
  const base = 'https://CDN.example:8443/games/Season%201';
  const entries = { [image]: raw, [sound]: text('a') };
  const plan = planWechatCdn(entries, loading, base);
  assert.equal(plan.origin, 'https://cdn.example:8443');
  const [art, audio] = plan.files;
  assert.equal(art.url, plan.origin + '/games/Season%201/' + art.key.split('/').map(encodeURIComponent).join('/'));
  assert.deepEqual(planWechatCdn(entries, loading, base + '/'), plan);
  assert.match(plan.hints.whitelist, /downloadFile/);
  assert.match(plan.hints.cache, /immutable/);
  assert.match(plan.hints.rollback, /回滚|rollback/i);
  const changed = planWechatCdn({ ...entries, [sound]: text('b') }, loading, base);
  assert.deepEqual(changed.files[0], art);
  assert.notEqual(changed.files[1].key, audio.key);
  assert.equal(planWechatCdn(entries, loading, '').files[0].key, art.key);
});

test('rejects unsafe destinations before normalization and never echoes supplied secrets', () => {
  const invalid = [
    'http://cdn.example',
    '//cdn.example',
    'https:cdn.example',
    'https:///cdn.example',
    'https://user:secret@cdn.example',
    'https://@cdn.example',
    'https://cdn.example?token=secret',
    'https://cdn.example/path#secret',
    'https://cdn.example/?',
    'https://cdn.example/#',
    'https://cdn.example/../secret',
    'https://cdn.example/a/./b',
    'https://cdn.example/%2e%2e/secret',
    'https://cdn.example/a%2fb',
    'https://cdn.example/%252e%252e',
    'https://cdn.example/a//b',
    'https://cdn.example/a\\b',
    'https://cdn.example/a%5Cb',
    'https://cdn.example/%00',
    'https://host;id=secret',
    'https://cdn..example',
    'https://-cdn.example',
    'https://cdn.example:',
    'https://cdn.example/%zz',
    'https://cdn.example/\nsecret',
    'https://[secret',
    {}
  ];
  for (const base of invalid) {
    assert.throws(
      () => planWechatCdn({}, loading, base),
      error => {
        assert.ok(error instanceof TypeError);
        assert.match(error.message, /cdnBaseUrl/);
        assert.doesNotMatch(String(error) + JSON.stringify(error), /secret/);
        return true;
      }
    );
  }
});

test('rejects ambiguous or escaping ZIP paths instead of creating unsafe object URLs', () => {
  for (const leaf of ['../a.png', 'a//b.png', 'a\\b.png', 'a%2fb.png', 'a?secret.png', 'a#secret.png', '.env/a.png']) {
    assert.throws(() => planWechatCdn({ [late + leaf]: raw }, loading, 'https://cdn.example'), /path/i);
  }
  const parts = [...loading.parts, { name: 'bad', root: late + 'Art/', stage: 'startup' }];
  assert.throws(() => planWechatCdn({ [image]: raw }, { ...loading, parts }), /root/i);
});

test('startup membership and unassigned packages cannot become deferred candidates', () => {
  const conflict = { ...loading, startup: { packages: ['first', 'second'] }, stages: [loading.stages[0]] };
  const plan = planWechatCdn({ [image]: raw, [sound]: raw, [boot + 'art.png']: raw }, conflict);
  assert.deepEqual(plan.files, []);
  assert.equal(plan.bytes, 0);
  assert.deepEqual(planWechatCdn({}, { startup: { packages: [] }, stages: [], parts: [] }).files, []);
});

test('keeps sheet, Spine, atlas and model dependencies local, including cross-package pages', () => {
  const entries = {
    [boot + 'run.sheet.json']: json({ frames: [image] }),
    [image]: raw,
    [extra + 'hero.spine.json']: json({ _wingSpineMeta: { pageUrls: { a: late + 'pages/hero.png' } } }),
    [late + 'pages/hero.png']: raw,
    [late + 'boss.atlas']: text('pages/Boss.png\nsize: 32,32\n'),
    [late + 'pages/Boss.png']: raw,
    [late + 'scene/model.gltf']: json({ images: [{ uri: '../pages/stone%20wall.jpg' }] }),
    [late + 'pages/stone wall.jpg']: raw,
    [late + 'atlas-0.json']: json({ frames: {} }),
    [late + 'atlas-0.png']: raw,
    [late + 'other.png']: raw,
    [sound]: raw
  };
  const plan = planWechatCdn(entries, loading);
  assert.deepEqual(
    plan.files.map(f => f.path),
    [late + 'other.png', sound]
  );
  assert.equal(plan.bytes, 8);
});

test('a broken dependency document cannot qualify its package as standalone media', () => {
  const entries = { [late + 'bad.sheet.json']: text('broken'), [image]: raw, [extra + 'page.png']: raw, [sound]: raw };
  assert.deepEqual(
    planWechatCdn(entries, loading).files.map(f => f.path),
    [sound]
  );
});

test('keeps URI-encoded pages local even when a binary model refers to another stage', () => {
  const doc = json({ asset: { version: '2.0' }, images: [{ uri: '../assets_2/tex%2Epng?v=1' }] });
  const length = Math.ceil(doc.byteLength / 4) * 4;
  const model = new Uint8Array(20 + length).fill(32);
  const view = new DataView(model.buffer);
  for (const [index, value] of [0x46546c67, 2, model.byteLength, length, 0x4e4f534a].entries()) {
    view.setUint32(index * 4, value, true);
  }
  model.set(doc, 20);
  const entries = {
    [extra + 'scene.glb']: model,
    [late + 'tex.png']: raw,
    [late + 'font.fnt']: text('page id=0 file="page.png"'),
    [late + 'page.png']: raw,
    [sound]: raw
  };
  assert.deepEqual(
    planWechatCdn(entries, loading).files.map(f => f.path),
    [sound]
  );
});

test('honors main-package asset documents without treating the ordinary slot map as a dependency group', () => {
  const entries = {
    'slots.weapp.json': json({ slots: { music: sound } }),
    'art/hero.sheet.json': json({ frames: [image] }),
    [image]: raw,
    [late + 'pages.plist']: text('<plist><dict><key>textureFileName</key><string>world.png</string></dict></plist>'),
    [late + 'world.png']: raw,
    [sound]: raw
  };
  assert.deepEqual(
    planWechatCdn(entries, loading).files.map(f => f.path),
    [sound]
  );
});

test('ordinary percentages cannot interrupt discovery of cross-package frames', () => {
  const entries = {
    [boot + 'run.sheet.json']: json({ label: '100%', note: '50% off', frames: [image] }),
    [image]: raw,
    [late + 'free.png']: raw,
    [sound]: raw
  };
  assert.deepEqual(
    planWechatCdn(entries, loading).files.map(f => f.path),
    [late + 'free.png', sound]
  );
});

test('unresolved media stays local across packages without losing later valid references', () => {
  const entries = {
    [boot + 'run.sheet.json']: json({ frames: [late + 'broken%ZZ.png', extra + 'hero.jpg'] }),
    [image]: raw,
    [extra + 'hero.jpg']: raw,
    [sound]: raw
  };
  assert.deepEqual(
    planWechatCdn(entries, loading).files.map(f => f.path),
    [sound]
  );
  entries[boot + 'run.sheet.json'] = json({ frames: ['missing/hero.jpg', image] });
  assert.deepEqual(
    planWechatCdn(entries, loading).files.map(f => f.path),
    [sound]
  );
});

test('exposes the same destination validation for the loading config', () => {
  assert.deepEqual(wechatCdnDestination(), { origin: null });
  assert.deepEqual(wechatCdnDestination('https://CDN.example/game/Season%201/'), {
    origin: 'https://cdn.example',
    prefix: '/game/Season%201'
  });
  assert.throws(() => wechatCdnDestination('https://cdn.example/?token=private'), /cdnBaseUrl/);
});
