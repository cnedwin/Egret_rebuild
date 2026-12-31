// SPDX-License-Identifier: Apache-2.0
// The folder that goes to a web server: what of an export of Egret Wing is in it, how its files find each other there,
// and where it may be written. Then `egret-migrate web` with a stand-in for Wing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runWeb } from '../../tools/egret-migrate/auto/command.mjs';
import { checkPlace, renewSite, siteOf } from '../../tools/egret-migrate/auto/site.mjs';
import { filesIn } from '../../tools/egret-migrate/auto/unzip.mjs';
import { rm } from '../../tools/egret-migrate/files.mjs';
import { zipOf } from '../fixtures/migrate-auto/zip.mjs';

const page = (entry = './wing-web.mjs') =>
    `<script>window.__WING_STANDALONE_EGRET__ = true;</script><script type="module" src="${entry}"></script>`,
  /** An export of a game with skeletons, as Wing makes one. */
  EXPORT = {
    'index.html': page(),
    'manifest.webmanifest': '{ "icons": [] }',
    'icon.svg': '<svg/>',
    'wing-web.mjs': `import { wingPlay } from "./runtime/wing-sdk.mjs";\nimport * as engine from "./vendor/egret/egret2d.mjs";\nconst told = './notes.mjs';`,
    'runtime/wing-sdk.mjs': `// import('./bones-player.mjs') brings the skeletons.
      const bones = () => import('./bones-player.mjs'), spine = () => import('./spine-player.mjs');
      const engine = () => import('/vendor/egret/egret2d.mjs'), space = () => import('/vendor/egret/egret3d.mjs');`,
    'runtime/bones-player.mjs': `import { pose } from './motionforge/pose.mjs';`,
    'runtime/motionforge/pose.mjs': `import { read } from '../bones-player.mjs';`,
    'vendor/egret/egret2d.mjs': 'export {};',
    'vendor/egret/LICENSE': 'Apache-2.0',
    'vendor/egret/llms.txt': 'For agents',
    'assets/boat.json': '{ "frames": {} }',
    'assets/boat.png': Buffer.from([0x89, 0x50, 0xff, 0x00]),
    // What is there for those who go on with the project.
    ...{ 'src/main.ts': '', 'tests/a.test.ts': '', 'types/egret.d.ts': '', 'store/icon.png': '', 'game.mjs': 'import' },
    ...{ 'minigame/open-data/a.js': '', 'wechat-minigame/game.json': '{}', 'slots.json': '{}', 'README.md': '' },
    ...{ 'wing.project.json': '{}', 'AGENTS.md': '', 'design.md': '' }
  },
  filesOf = files => new Map(Object.entries(files).map(([name, content]) => [name, Buffer.from(content)])),
  MARK = /\?v=([0-9a-f]{8})(?=["'])/g,
  /** Text without the marks that tell one content of a file from another. */
  unmarked = text => text.replace(MARK, '');

function folder(t, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-web-')));
  t.after(() => rm(dir));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

test('a web server gets what the page loads, and nothing of the project', () => {
  const site = siteOf(filesOf(EXPORT)),
    text = name => unmarked(site.get(name).toString('utf8'));
  assert.deepEqual(
    [...site.keys()].sort(),
    [
      ...['assets/boat.json', 'assets/boat.png', 'icon.svg', 'index.html', 'manifest.webmanifest'],
      ...['runtime/bones-player.js', 'runtime/motionforge/pose.js', 'runtime/wing-sdk.js'],
      ...['vendor/egret/LICENSE', 'vendor/egret/egret2d.js', 'wing-web.js']
    ].sort()
  );
  assert.deepEqual([...site.get('assets/boat.png')], [0x89, 0x50, 0xff, 0x00]);
  // Every file finds the others from where it lies itself, so the game plays in any folder of a site.
  assert.equal(text('index.html'), page('./wing-web.js'));
  assert.match(text('wing-web.js'), /"\.\/runtime\/wing-sdk\.js";\n.*"\.\/vendor\/egret\/egret2d\.js"/);
  assert.match(
    text('runtime/wing-sdk.js'),
    /import\('\.\/bones-player\.js'\), .*import\('\.\.\/vendor\/egret\/egret2d\.js'\)/s
  );
  assert.match(text('runtime/bones-player.js'), /'\.\/motionforge\/pose\.js'/);
  assert.match(text('runtime/motionforge/pose.js'), /'\.\.\/bones-player\.js'/);
  // What is no file of this game stays as it is called.
  assert.match(text('wing-web.js'), /'\.\/notes\.mjs'/);
  assert.match(text('runtime/wing-sdk.js'), /'\.\/spine-player\.mjs'.*'\/vendor\/egret\/egret3d\.mjs'/s);
});

test('a project whose page runs game.mjs itself keeps it, and two files never get one name', () => {
  const site = siteOf(
    filesOf({
      'index.html': page('./game.mjs'),
      'game.mjs': `import './lib/a.mjs';`,
      'lib/a.mjs': 'new',
      'lib/a.js': 'old'
    })
  );
  assert.deepEqual([...site.keys()], ['index.html', 'game.js', 'lib/a.mjs', 'lib/a.js']);
  assert.equal(unmarked(site.get('index.html').toString()), page('./game.js'));
  assert.equal(unmarked(site.get('game.js').toString()), `import './lib/a.mjs';`);
});

// Break caught: a browser keeps for days what it loaded once. After an update somebody who had played before got some of the
// old files beside the new ones.
test('after an update every browser asks anew for what has changed, and for nothing else', () => {
  const boot = `<script>window.__WING_INLINE_BOOT__ = ${JSON.stringify({
      assetBase: './',
      slots: { boat: './assets/boat.png', frames: './assets/boat.json', gone: './assets/gone.png' }
    })}</script>`,
    build = more => siteOf(filesOf({ ...EXPORT, 'index.html': boot + page(), ...more })),
    marksOf = (site, name) => [...site.get(name).toString('utf8').matchAll(MARK)].map(([, mark]) => mark),
    before = build(),
    [boat, frames, code, ...rest] = marksOf(before, 'index.html');
  assert.equal(new Set([boat, frames, code]).size, 3);
  assert.deepEqual(rest, []);
  assert.match(
    before.get('index.html').toString(),
    /"gone":"\.\/assets\/gone\.png"/,
    'nobody can tell what is not there'
  );
  // A module that is asked for by two addresses would run twice, and hold two games.
  const codes = site => [...site.keys()].filter(name => name.endsWith('.js')).flatMap(name => marksOf(site, name));
  assert.deepEqual([codes(before).length, new Set(codes(before))], [7, new Set([code])]);
  // The files themselves lie there by the names that they always had.
  assert.ok([...before.keys()].every(name => !name.includes('?')));

  const picture = build({ 'assets/boat.png': 'another boat' });
  assert.deepEqual(marksOf(picture, 'index.html').slice(1), [frames, code]);
  assert.notEqual(marksOf(picture, 'index.html')[0], boat);
  const mended = build({ 'runtime/motionforge/pose.mjs': 'export const pose = 2;' }),
    [now] = marksOf(mended, 'index.html').slice(2);
  assert.notEqual(now, code);
  assert.deepEqual(marksOf(mended, 'index.html').slice(0, 2), [boat, frames]);
  assert.deepEqual(new Set(codes(mended)), new Set([now]));
  // The same game has the same marks, in whatever order its files come.
  const turned = new Map([...filesOf({ ...EXPORT, 'index.html': boot + page() })].reverse());
  assert.deepEqual(marksOf(siteOf(turned), 'index.html'), [boat, frames, code]);
});

// Break caught: a picture whose name an address writes in another way had no mark, and neither had the table of a skeleton:
// its new sheet was cut by the old one, and the figure fell to pieces.
test('a file has its mark whatever it is called, and so has what a skeleton names', () => {
  const names = ['新船.png', 'new boat.png', 'boat@2x.png', "it's.png", 'a+b.png', 'boat(1).png', '100%.png'],
    boot = `<script>window.__WING_INLINE_BOOT__ = ${JSON.stringify({
      slots: Object.fromEntries(
        [...names.map(encodeURIComponent), '100%.png', 'bones/moth.bones.json'].map(one => [one, `./assets/${one}`])
      )
    })}</script>`,
    moth = { _wingBonesMeta: { atlasUrl: './assets/bones/moth.atlas', textureUrl: './assets/bones/moth.png' } },
    given = {
      ...EXPORT,
      ...{ 'index.html': boot + page(), ...Object.fromEntries(names.map(name => [`assets/${name}`, 'one'])) },
      ...{ 'assets/bones/moth.bones.json': JSON.stringify(moth), 'assets/bones/moth.atlas': 'left' },
      ...{ 'assets/bones/moth.png': 'left', 'assets/list.json': '["./assets/bones/moth.png"]' }
    },
    boardOf = site => JSON.parse(/__WING_INLINE_BOOT__ = (.*?)<\/script>/.exec(site.get('index.html'))[1]).slots,
    skeletonOf = site => JSON.parse(site.get('assets/bones/moth.bones.json'))._wingBonesMeta,
    before = siteOf(filesOf(given));
  for (const name of names) {
    const [was, is] = [before, siteOf(filesOf({ ...given, [`assets/${name}`]: 'two' }))].map(
      site => boardOf(site)[encodeURIComponent(name)]
    );
    assert.match(was, /^\.\/assets\/[^?]+\?v=[0-9a-f]{8}$/, name);
    assert.equal(is.split('?')[0], was.split('?')[0]);
    assert.notEqual(is, was, name);
  }
  // Somebody who sorts the parts of a sheet anew changes both files, and the skeleton leads to both.
  const sorted = siteOf(filesOf({ ...given, 'assets/bones/moth.atlas': 'right' }));
  assert.notEqual(skeletonOf(sorted).atlasUrl, skeletonOf(before).atlasUrl);
  assert.equal(skeletonOf(sorted).textureUrl, skeletonOf(before).textureUrl);
  assert.notEqual(boardOf(sorted)['bones/moth.bones.json'], boardOf(before)['bones/moth.bones.json']);
  // What the tables of the game itself say is nobody's business here.
  assert.equal(before.get('assets/list.json').toString(), '["./assets/bones/moth.png"]');
});

test('the folder for a server is renewed in its place, and what somebody else put there stays', t => {
  const dir = folder(t, {
      ...{ 'other/index.html': '<h1>My shop</h1>', 'notes/a.txt': '', file: '', 'finder/.DS_Store': '' },
      'foreign/.egret-web.json': '{ "schema": "egret.owned-files/1", "tool": "another" }'
    }),
    at = name => path.join(dir, name),
    site = siteOf(filesOf(EXPORT)),
    list = name => fs.readdirSync(at(name), { recursive: true }).map(one => one.split(path.sep).join('/'));
  fs.mkdirSync(at('empty'));
  for (const name of ['new', 'empty', 'finder']) checkPlace(at(name));
  assert.equal(fs.existsSync(at('new')), false, 'looking writes nothing');
  for (const name of ['other', 'notes', 'file', 'foreign'])
    for (const act of [checkPlace, place => renewSite(site, place)])
      assert.throws(() => act(at(name)), { code: 'WEB_OUTPUT' }, name);
  assert.deepEqual(list('other'), ['index.html']);

  const bytes = [...site.values()].reduce((sum, one) => sum + one.length, 0);
  assert.deepEqual(renewSite(site, at('site')), { folder: at('site'), files: site.size, bytes });
  // What the game no longer has goes, and what somebody added or put in its place stays.
  for (const [name, text] of [
    ['robots.txt', 'mine'],
    ['assets/mine.png', 'mine'],
    ['index.html', '<p>Mine</p>']
  ])
    fs.writeFileSync(at(`site/${name}`), text);
  const next = new Map([...site].filter(([name]) => name !== 'assets/boat.png'));
  assert.deepEqual(renewSite(next, at('site')).overwritten, ['index.html']);
  assert.deepEqual(
    list('site')
      .filter(name => /^(?:assets\/|robots|index)/.test(name))
      .sort(),
    ['assets/boat.json', 'assets/mine.png', 'index.html', 'robots.txt']
  );
  assert.equal(unmarked(fs.readFileSync(at('site/index.html'), 'utf8')), page('./wing-web.js'));
  assert.equal(renewSite(next, at('site')).overwritten, undefined);
  // A new file of the game never takes the place of one of theirs.
  assert.throws(() => renewSite(new Map([...next, ['robots.txt', Buffer.from('new')]]), at('site')), {
    code: 'WEB_OUTPUT'
  });
  assert.equal(fs.readFileSync(at('site/robots.txt'), 'utf8'), 'mine');
});

test('a ZIP gives its files, and none whose name leads elsewhere', () => {
  assert.deepEqual(
    [...filesIn(zipOf({ 'src/画.txt': 'Hello', 'index.html': '', 'assets/': '' }))].map(([name, bytes]) => [
      name,
      String(bytes)
    ]),
    [
      ['src/画.txt', 'Hello'],
      ['index.html', '']
    ]
  );
  for (const name of ['../up.txt', '/etc/a', 'C:/a', 'a\\b', 'a/../../b'])
    assert.throws(() => filesIn(zipOf({ [name]: 'x' })), { code: 'AUTO_EXPORT' }, name);
  assert.throws(() => filesIn(Buffer.from('nothing of the kind, only words')), { code: 'AUTO_EXPORT' });
});

test('web makes the folder beside the project, and leaves the project as it was', async t => {
  const manifest = '{ "id": "boats",\n  "engine": "7.6.0" }',
    dir = folder(t, { 'boats/wing.project.json': manifest, 'boats/src/main.ts': '', 'mine/a.txt': '' }),
    at = name => path.join(dir, name),
    before = process.env.EGRET_MIGRATE_HOME,
    told = [],
    { write } = process.stderr,
    options = { project: at('boats'), wing: at('tools/wing.mjs') };
  process.env.EGRET_MIGRATE_HOME = at('home');
  process.stderr.write = text => Boolean(told.push(text));
  t.after(() => {
    process.stderr.write = write;
    if (before === undefined) delete process.env.EGRET_MIGRATE_HOME;
    else process.env.EGRET_MIGRATE_HOME = before;
  });
  fs.mkdirSync(at('tools'));
  for (const name of ['wing', 'zip'])
    fs.copyFileSync(new URL(`../fixtures/migrate-auto/${name}.mjs`, import.meta.url), at(`tools/${name}.mjs`));
  // As in Wing, every engine request must include a choice, even when no version was recorded.
  const stub = fs.readFileSync(options.wing, 'utf8').replace(
    'if (folderPath) {',
    `if (request.url.endsWith('/engine')) fs.writeFileSync(new URL('choice.txt', import.meta.url), String(engine));
    if (folderPath) {`
  );
  fs.writeFileSync(options.wing, stub);
  const choice = () => fs.readFileSync(at('tools/choice.txt'), 'utf8');
  // Nothing is looked for but Wing: whoever only wants the folder needs no browser and no agent.
  const { files, bytes, ...report } = await runWeb(options);
  assert.deepEqual(report, { status: 'ready', project: at('boats'), web: at('boats-web') });
  assert.deepEqual(fs.readdirSync(at('boats-web')).sort(), ['.egret-web.json', 'index.html', 'wing-web.js']);
  assert.deepEqual([files, bytes > 0], [2, true]);
  assert.equal(fs.readFileSync(at('boats/wing.project.json'), 'utf8'), manifest);
  assert.equal(choice(), '7.6.0');
  assert.match(told.join(''), /Exporting the game|正在导出游戏/);
  // The next one takes its place, and one that was named goes where it was told.
  fs.writeFileSync(at('boats-web/index.html'), 'old');
  const reset = '{ "id": "boats", "engineVersion": "7.6.0" }';
  fs.writeFileSync(at('boats/wing.project.json'), reset);
  assert.deepEqual((await runWeb(options)).overwritten, ['index.html']);
  assert.equal(choice(), 'default');
  assert.equal(fs.readFileSync(at('boats/wing.project.json'), 'utf8'), reset);
  const unnamed = '{ "id": "boats" }';
  fs.writeFileSync(at('boats/wing.project.json'), unnamed);
  assert.equal((await runWeb({ ...options, out: at('named') })).web, at('named'));
  assert.equal(choice(), 'default');
  assert.equal(fs.readFileSync(at('boats/wing.project.json'), 'utf8'), unnamed);
  await assert.rejects(runWeb({ ...options, out: at('mine') }), { code: 'WEB_OUTPUT' });
  await assert.rejects(runWeb({ ...options, project: at('mine') }), { code: 'WEB_INPUT' });
  assert.deepEqual(fs.readdirSync(at('mine')), ['a.txt']);
});
