// SPDX-License-Identifier: Apache-2.0
// How `egret-migrate` finds a project of Cocos Creator 3.8 and a build of it, what it takes for its stage, its first
// scene and its bundles, and how it finds an asset by each way in which a game names one. Every project here was written
// for these checks, in the shapes that the editor writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fullId, readAssets, withoutComments } from '../../tools/egret-migrate/origins/cocos3/metas.mjs';
import { findCocos, findWebBuilds, readCocosProject } from '../../tools/egret-migrate/origins/cocos3/project.mjs';
import {
  build,
  bundle,
  cut,
  fileOf as asset,
  idOf,
  inEnglish,
  made,
  metaOf,
  picture,
  short
} from '../fixtures/migrate-cocos/editor.mjs';

const folders = [];
after(() => folders.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));
/** Writes files into a folder of their own, which goes away with the tests. */
function folder(files) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-assets-'));
  folders.push(dir);
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

const game = files => folder({ ...made('3.8.8'), ...files }),
  assetsOf = files => readAssets(readCocosProject(game(files))),
  scene = file => asset(file, 'scene', '[]');

test('A project is the folder itself or lies right in it', () => {
  const own = game({}),
    around = folder({
      '.before/package.json': { creator: { version: '3.8.0' } },
      'a-site/package.json': { name: 'site' },
      'b-broken/package.json': '{ "name": <<<<<<< ours',
      'game/package.json': { creator: { version: '3.8.0' } },
      'notes.txt': ''
    });
  assert.deepEqual(findCocos(own), { root: own, version: '3.8.8', name: 'small-game' });
  assert.deepEqual(findCocos(around), { root: path.join(around, 'game'), version: '3.8.0', name: 'game' });
  assert.equal(
    findCocos(folder({ 'package.json': { name: 'site' }, 'project.json': { version: '2.4.5' } })),
    undefined
  );
  assert.equal(findCocos(path.join(own, 'nowhere')), undefined);
});

test('A project of another version is told of, unless one of 3.8 lies beside it', () => {
  const problemOf = files => findCocos(folder(files)).problem;
  assert.match(problemOf(made('3.7.2')).en, /Cocos Creator 3\.7\.2, and only .* 3\.8 .* Open a copy of it/);
  assert.match(problemOf(made('3.7.2')).zh, /Cocos Creator 3\.7\.2 .*只能导入 3\.8 的.*自动升级/);
  // The editor cannot turn a later one into 3.8, and leaves the code of one before 3.0 to be written again.
  assert.doesNotMatch(problemOf(made('4.0.0')).en, /Open a copy/);
  const before = folder({ 'project.json': { engine: 'cocos-creator-js', packages: 'packages', version: '2.4.5' } });
  assert.equal(findCocos(before).version, '2.4.5');
  assert.doesNotMatch(findCocos(before).problem.en, /Open a copy/);

  const both = folder({
    'a/package.json': { creator: { version: '3.6.0' } },
    'b/package.json': { creator: { version: '3.8.7' } }
  });
  assert.equal(findCocos(both).root, path.join(both, 'b'));
  assert.equal(findCocos(both).problem, undefined);

  // One that came without the files by which a scene finds what it shows.
  const { 'assets/a.scene.meta': its, ...bare } = scene('assets/a.scene');
  assert.match(problemOf({ ...made('3.8.8'), ...bare }).en, /^The `\.meta` files are missing/);
  assert.equal(problemOf({ ...made('3.8.8'), ...bare, 'assets/a.scene.meta': its }), undefined);
});

test('The builds in a folder are found wherever they lie, those for phones first', () => {
  const dir = folder({
    ...build('build/a-desktop', { engine: { platform: 'web-desktop', debug: false } }, 'settings.0a1b2.json'),
    ...build('docs/play', {
      engine: { platform: 'web-mobile', debug: true },
      launch: { launchScene: 'db://assets/scenes/main.scene' }
    }),
    ...build('library/old', {}),
    ...build('node_modules/some/web', {}),
    'site/index.html': '<html></html>',
    'other/index.html': '<html></html>',
    'other/cocos-js/cc.js': ''
  });
  assert.deepEqual(findWebBuilds(dir), [
    { folder: path.join(dir, 'docs/play'), version: '3.8.8', scene: 'assets/scenes/main.scene', isDebug: true },
    { folder: path.join(dir, 'build/a-desktop'), version: '3.8.8', scene: undefined, isDebug: false }
  ]);
  assert.equal(findWebBuilds(path.join(dir, 'docs/play')).length, 1);
});

test('Of several builds of a kind the one for debugging goes first, and then the newest', () => {
  // The editor puts each new kind of build beside the old ones, so that no name tells which is the last.
  const made = [
      ['web-desktop', { platform: 'web-desktop', debug: true }, 9],
      ['web-mobile', { platform: 'web-mobile', debug: true }, 1],
      ['web-mobile-001', { platform: 'web-mobile', debug: false }, 8],
      ['web-mobile-002', { platform: 'web-mobile', debug: true }, 5],
      ['web-mobile-003', { platform: 'web-mobile', debug: true }, 3]
    ],
    dir = folder(Object.assign({}, ...made.map(([name, engine]) => build(`build/${name}`, { engine }))));
  for (const [name, , day] of made)
    fs.utimesSync(path.join(dir, 'build', name, 'src/settings.json'), day * 86400, day * 86400);
  assert.deepEqual(
    findWebBuilds(dir).map(one => path.basename(one.folder)),
    ['web-mobile-002', 'web-mobile-003', 'web-mobile', 'web-mobile-001', 'web-desktop']
  );
});

test('A build says how big the stage is and how it fits, and without one the project does', () => {
  const stageOf = designResolution =>
    readCocosProject(game({ 'settings/v2/packages/project.json': { general: { designResolution } } })).stage;
  // The editor leaves out what is as in a new project.
  assert.deepEqual(readCocosProject(game({})).stage, { width: 1280, height: 720, fit: 'fixedWidth' });
  assert.deepEqual(stageOf({ width: 720, height: 1280 }), { width: 720, height: 1280, fit: 'fixedWidth' });
  assert.equal(stageOf({ fitHeight: true }).fit, 'showAll');
  assert.equal(stageOf({ fitWidth: false, fitHeight: true }).fit, 'fixedHeight');
  assert.equal(stageOf({ fitWidth: false }).fit, 'noBorder');

  const root = game({ 'settings/v2/packages/project.json': { general: { designResolution: { width: 640 } } } }),
    built = (policy, frameRate) =>
      readCocosProject(
        root,
        path.join(
          folder(build('web', { screen: { frameRate, designResolution: { width: 960, height: 640, policy } } })),
          'web'
        )
      );
  assert.deepEqual(
    [0, 1, 2, 3, 4].map(policy => built(policy).stage.fit),
    ['fixedHeight', 'noBorder', 'showAll', 'fixedHeight', 'fixedWidth']
  );
  assert.deepEqual(built(4, 30).stage, { width: 960, height: 640, fit: 'fixedWidth' });
  assert.deepEqual([built(4, 30).frameRate, built(4).frameRate], [30, 60]);
});

test('A stage says how a phone is held for it, unless both ways are the same to it', () => {
  const kept = orientation => ({
      'profiles/v2/packages/web-mobile.json': { builder: { options: { 'web-mobile': { orientation } } } }
    }),
    web = orientation => path.join(folder(build('web', { screen: { orientation } })), 'web'),
    stageOf = (files, built) => readCocosProject(game(files), built).stage;
  // A build says it, and without one what the editor would make one with.
  assert.equal(stageOf(kept('landscape'), web('portrait')).orientation, 'portrait');
  assert.equal(stageOf(kept('landscape')).orientation, 'landscape');
  for (const stage of [stageOf(kept('landscape'), web('auto')), stageOf(kept('auto')), stageOf({})])
    assert.equal('orientation' in stage, false);
});

test('A project says how things fall in it, and which of its groups meet', () => {
  const physicsOf = physics => readCocosProject(game({ 'settings/v2/packages/project.json': { physics } })).physics;
  assert.deepEqual(
    physicsOf({
      gravity: { x: 1, y: -3 },
      collisionGroups: [
        { index: 1, name: 'PLAYER' },
        { index: 2, name: 'WALL' },
        { index: 3, name: 'HIT' }
      ],
      collisionMatrix: { 0: 1, 1: 0b1110, 2: 0b1010, 3: 0b0110 }
    }),
    {
      // The engine takes 32 units of the stage for a metre.
      gravity: [32, -96],
      groups: { DEFAULT: 1, PLAYER: 2, WALL: 4, HIT: 8 },
      meets: {
        DEFAULT: ['DEFAULT'],
        PLAYER: ['PLAYER', 'WALL', 'HIT'],
        WALL: ['PLAYER', 'HIT'],
        HIT: ['PLAYER', 'WALL']
      }
    }
  );
  // Two meet only if each has the other in its list.
  assert.deepEqual(
    physicsOf({ collisionGroups: [{ index: 1, name: 'ONE' }], collisionMatrix: { 0: 0b11, 1: 0b10 } }).meets,
    { DEFAULT: ['DEFAULT'], ONE: ['ONE'] }
  );
  // The editor leaves out what is as in a new project, and all of it where nobody has ever changed anything.
  assert.deepEqual(physicsOf({}), { gravity: [0, -320], groups: { DEFAULT: 1 }, meets: { DEFAULT: ['DEFAULT'] } });
  assert.deepEqual(readCocosProject(game({})).physics, physicsOf({}));
});

test('The page of a build has the name that people read, once somebody gave it one', () => {
  const titleOf = title =>
    readCocosProject(game({}), path.join(folder(build('web', {}, undefined, title)), 'web')).title;
  assert.equal(titleOf(' Warm Kitchen '), 'Warm Kitchen');
  assert.equal(titleOf('Cocos Creator | small-game'), 'small-game');
  assert.equal(titleOf(''), undefined);
  assert.equal(readCocosProject(game({})).title, undefined);
});

test('The first scene is the one that a build or the editor keeps', () => {
  const scenes = { ...scene('assets/a.scene'), ...scene('assets/b.scene'), ...scene('assets/c.scene') },
    startOf = files => {
      const { scene: first, problems } = readCocosProject(game({ ...scenes, ...files }));
      assert.deepEqual(problems, []);
      return first;
    };
  const [b, c] = [idOf('assets/b.scene'), idOf('assets/c.scene')];
  assert.equal(startOf({ 'settings/v2/packages/builder.json': { common: { startScene: c } } }), 'assets/c.scene');
  assert.equal(startOf({ 'profiles/v2/packages/preview.json': { general: { start_scene: b } } }), 'assets/b.scene');
  // What was built last goes before what everybody has, and a scene that is gone counts for nothing.
  assert.equal(
    startOf({
      'profiles/v2/packages/builder.json': { BuildTaskManager: { taskMap: { 1: { options: { startScene: b } } } } },
      'settings/v2/packages/builder.json': { startScene: c }
    }),
    'assets/b.scene'
  );
  assert.equal(
    startOf({
      'profiles/v2/packages/builder.json': { common: { startScene: idOf('assets/gone.scene') } },
      'settings/v2/packages/builder.json': { startScene: c }
    }),
    'assets/c.scene'
  );
  // The build goes before all of them, unless the project has changed since.
  const kept = game({ ...scenes, 'settings/v2/packages/builder.json': { startScene: c } }),
    builtWith = launchScene =>
      readCocosProject(kept, path.join(folder(build('web', { launch: { launchScene } })), 'web')).scene;
  assert.equal(builtWith('db://assets/b.scene'), 'assets/b.scene');
  assert.equal(builtWith('db://assets/gone.scene'), 'assets/c.scene');
});

test('Where nothing says which scene is first, it is the first outside of the bundles', () => {
  const some = { ...bundle('assets/areas'), ...scene('assets/areas/a.scene'), ...scene('assets/b.scene') };
  const only = readCocosProject(game(some));
  assert.deepEqual([only.scene, only.problems], ['assets/b.scene', []]);
  const two = readCocosProject(game({ ...some, ...scene('assets/c.scene') }));
  assert.equal(two.scene, 'assets/b.scene');
  assert.match(
    inEnglish(two.problems).join(),
    /^Nothing says which of the 2 scenes comes first\. assets\/b\.scene is taken/
  );
  const none = readCocosProject(game({ ...bundle('assets/areas'), ...scene('assets/areas/a.scene') }));
  assert.equal(none.scene, undefined);
  assert.match(inEnglish(none.problems).join(), /^There is no scene/);
});

test('The assets that an extension brings belong to the game', () => {
  const root = game({
    ...scene('assets/main.scene'),
    'extensions/words/package.json': { name: 'i18n', contributions: { 'asset-db': { mount: { path: './assets/' } } } },
    ...asset(
      'extensions/words/assets/Words.ts',
      'typescript',
      "@ccclass('Words') export class Words extends Component {}"
    ),
    'extensions/tool/package.json': { name: 'tool', contributions: { menu: [] } },
    'extensions/gone/package.json': { name: 'gone', contributions: { 'asset-db': { mount: { path: './assets' } } } },
    'extensions/torn/package.json': '{',
    'extensions/README.md': ''
  });
  const project = readCocosProject(root);
  assert.deepEqual(project.roots, [
    { folder: 'assets', url: 'db://assets' },
    { folder: 'extensions/words/assets', url: 'db://i18n' }
  ]);
  assert.match(project.problems.join('\n'), /^extensions\/torn\/package\.json: .*JSON/);
  const file = 'extensions/words/assets/Words.ts';
  assert.deepEqual(readAssets(project).script(short(idOf(file), 5)), { file, class: 'Words', id: idOf(file) });
});

test('A file belongs to the first of the bundles that hold it', () => {
  const root = game({
      ...asset('assets/main.json', 'json'),
      ...asset('assets/resources/levels/one.json', 'json'),
      ...bundle('assets/resources/levels', { priority: 3 }),
      ...asset('assets/map one/tiles.json', 'json'),
      ...bundle('assets/map one'),
      ...asset('assets/skins.json', 'json'),
      ...asset('assets/skins/blue/bg.json', 'json'),
      ...bundle('assets/skins', { bundleName: 'looks' }),
      ...bundle('assets/skins/blue', { priority: 2 }),
      ...metaOf('assets/plain', 'directory')
    }),
    project = readCocosProject(root),
    assets = readAssets(project);
  assert.deepEqual(project.bundles, [
    { name: 'resources', folder: 'assets/resources' },
    { name: 'levels', folder: 'assets/resources/levels' },
    { name: 'blue', folder: 'assets/skins/blue' },
    { name: 'looks', folder: 'assets/skins' },
    { name: 'map_one', folder: 'assets/map one' }
  ]);
  assert.deepEqual(
    assets.all.map(one => [one.file, one.bundle, one.load]),
    [
      ['assets/main.json', 'main', undefined],
      ['assets/map one/tiles.json', 'map_one', 'tiles'],
      ['assets/resources/levels/one.json', 'resources', 'levels/one'],
      ['assets/skins/blue/bg.json', 'blue', 'bg'],
      ['assets/skins.json', 'main', undefined]
    ]
  );
  assert.equal(assets.load('levels/one')[0].file, 'assets/resources/levels/one.json');
  assert.equal(assets.load('bg', 'blue')[0].file, 'assets/skins/blue/bg.json');
  assert.deepEqual([assets.load('one', 'levels'), assets.load('undefined', 'main')], [[], []]);
});

test('An asset is found by each way to write its id', () => {
  // This pair is in the documentation of the engine.
  assert.equal(fullId('fcmR3XADNLgJ1ByKhqcC5Z'), 'fc991dd7-0033-4b80-9d41-c8a86a702e59');
  const file = 'assets/art/bg.png',
    id = idOf(file),
    assets = assetsOf({ ...picture(file), ...asset('assets/Main.ts', 'typescript') });
  for (const way of [id, short(id, 2), short(id, 5), `${id}@6c48a`, `${short(id, 2)}@6c48a`])
    assert.deepEqual([assets.at(way).kind, assets.at(way).id], ['picture', id]);
  for (const way of [`${id}@f9941`, `${short(id, 2)}@f9941`])
    assert.deepEqual([assets.at(way).kind, assets.at(way).id], ['frame', `${id}@f9941`]);
  for (const way of [idOf('assets/art/gone.png'), 'cc.Sprite', '', 'LocalizedSpriteItemList'])
    assert.equal(assets.at(way), undefined);
  assert.equal(assets.script(short(id, 5)), undefined);
  assert.equal(assets.script('cc.Sprite'), undefined);
  assert.equal(assets.all.length, 3);
});

test('A frame says how it is cut, and a sheet has one for each picture in it', () => {
  const button = { raw: [120, 60], size: [100, 40], at: [12, 8], offset: [2, 2], border: [20, 10, 21, 11] },
    sheet = 'assets/resources/ui/icons.plist',
    part = (name, measures) => ({
      importer: 'sprite-frame',
      name,
      userData: cut('assets/resources/ui/icons.png', measures)
    }),
    assets = assetsOf({
      ...picture('assets/resources/ui/button.png', button),
      ...picture('assets/resources/ui/icons.png', { raw: [256, 256] }),
      ...picture('assets/loot/coin.png'),
      [sheet]: '',
      ...metaOf(
        sheet,
        'sprite-atlas',
        { textureUuid: `${idOf('assets/resources/ui/icons.png')}@6c48a` },
        {
          '11111': part('coin', { raw: [40, 30], size: [36, 20], at: [100, 4], offset: [-1, 3], rotated: true }),
          // Some sheets say it only of the parts that are turned.
          22222: part('old/coin.1', {}),
          33333: part('old/coin.2', {})
        }
      )
    });
  assert.deepEqual(assets.at(`${idOf('assets/resources/ui/button.png')}@f9941`), {
    id: `${idOf('assets/resources/ui/button.png')}@f9941`,
    file: 'assets/resources/ui/button.png',
    kind: 'frame',
    name: 'button',
    load: 'ui/button/spriteFrame',
    bundle: 'resources',
    frame: {
      picture: idOf('assets/resources/ui/button.png'),
      ...{ raw: [120, 60], size: [100, 40], trim: [12, 8], offset: [2, 2], rotated: false, border: [20, 10, 21, 11] }
    }
  });
  const coin = assets.at(`${idOf(sheet)}@11111`);
  assert.deepEqual([coin.name, coin.load, coin.file], ['icons-coin', 'ui/icons/coin', sheet]);
  assert.deepEqual(coin.frame, {
    picture: idOf('assets/resources/ui/icons.png'),
    ...{ raw: [40, 30], size: [36, 20], trim: [100, 4], offset: [-1, 3], rotated: true, border: [0, 0, 0, 0] }
  });
  // The game asks for a part without what follows its last dot. What tells the two apart stays in their names.
  assert.deepEqual(
    assets.load('ui/icons/old/coin').map(one => one.name),
    ['coin.1', 'coin.2']
  );
  assert.equal(assets.at(`${idOf(sheet)}@22222`).frame.rotated, false);
  // A picture and the frame of it go by one name, also where a sheet has one of that name.
  const loot = idOf('assets/loot/coin.png');
  assert.deepEqual([assets.at(loot).name, assets.at(`${loot}@f9941`).name], ['loot-coin', 'loot-coin']);
  // A sheet and its picture are asked for in the same words.
  assert.deepEqual(
    assets.load('ui/icons').map(one => one.kind),
    ['other', 'picture']
  );
});

test('A picture keeps its hard edges where its texture says so, and on a sheet where that does', () => {
  const hard = { minfilter: 'nearest', magfilter: 'nearest' },
    /** What a build makes one large picture of: all in a folder and below it. */
    pack = (folder, textureSetting) => ({
      [`${folder}/all.pac`]: '',
      ...metaOf(`${folder}/all.pac`, 'auto-atlas', { textureSetting })
    }),
    { all } = assetsOf({
      ...picture('assets/dots.png', {}, hard),
      ...picture('assets/smooth.png'),
      ...pack('assets/soft', { magfilter: 'linear' }),
      ...picture('assets/soft/deep/dots.png', {}, hard),
      // The editor was told to leave this one off the sheet.
      ...picture('assets/soft/alone.png', { packable: false }, hard),
      ...pack('assets/soft/hard', hard),
      ...picture('assets/soft/hard/smooth.png'),
      ...pack('assets/plain'),
      ...picture('assets/plain/dots.png', {}, hard)
    });
  assert.deepEqual(
    all.filter(one => one.kind === 'frame' && one.isHard).map(one => one.file),
    ['assets/dots.png', 'assets/soft/alone.png', 'assets/soft/hard/smooth.png']
  );
  assert.equal(all.find(one => one.kind === 'picture' && one.file === 'assets/dots.png').isHard, true);
});

test('A name is as short as it can be and still tell its asset from the others of the kind', () => {
  const kit = { name: 'kit', contributions: { 'asset-db': { mount: { path: './assets' } } } },
    names = {
      ...{ 'assets/menu/bg.png': 'menu-bg', 'assets/fight/bg.png': 'fight-bg', 'assets/fight/end/BG.png': 'end-BG' },
      // The first of these takes the name that the second would have otherwise.
      ...{ 'assets/menu/btn-ok.png': 'menu-btn-ok', 'assets/btn/ok.png': 'assets-btn-ok' },
      'extensions/kit/assets/pop/ok.png': 'pop-ok',
      ...{ 'assets/one.png': 'assets-one-png', 'assets/one.jpg': 'assets-one-jpg', 'assets/two.v2.png': 'two.v2' }
    },
    project = readCocosProject(
      game({
        ...Object.assign({}, ...Object.keys(names).map(file => picture(file))),
        ...asset('assets/sound/bg.mp3', 'audio-clip'),
        'extensions/kit/package.json': kit
      })
    );
  // It makes no difference which folder is read first.
  for (const roots of [project.roots, project.roots.toReversed()]) {
    const { all } = readAssets({ ...project, roots });
    for (const kind of ['picture', 'frame'])
      assert.deepEqual(
        Object.fromEntries(all.filter(one => one.kind === kind).map(one => [one.file, one.name])),
        names
      );
    assert.equal(all.find(one => one.kind === 'sound').name, 'bg');
  }
});

test('The editor says what each file is, and what this does not know is no error', () => {
  const importers = {
      ...{ 'a.png': 'image', 'a.mp3': 'audio-clip', 'a.ttf': 'ttf-font', 'a.fnt': 'bitmap-font' },
      ...{ 'a.labelatlas': 'label-atlas', 'a.prefab': 'prefab', 'a.scene': 'scene', 'a.anim': 'animation-clip' },
      ...{ 'a.json': 'json', 'a.txt': 'text', 'a.tmx': 'tiled-map', 'b.json': 'spine-data', 'a.skel': 'spine-data' },
      ...{ 'a_ske.json': 'dragonbones', 'a_tex.json': 'dragonbones-atlas', 'a.mtl': 'material' },
      ...{ 'a.effect': 'effect', 'a.chunk': 'effect-header', 'a.plist': 'particle', 'a.gltf': 'gltf', 'a.fbx': 'fbx' },
      ...{ 'a.ts': 'typescript', 'a.js': 'javascript', 'a.pac': 'auto-atlas', 'a.atlas': '*', 'a.mp4': 'video-clip' }
    },
    assets = assetsOf(Object.assign({}, ...Object.entries(importers).map(([file, by]) => asset(`assets/${file}`, by))));
  assert.deepEqual(Object.fromEntries(assets.all.map(one => [path.basename(one.file), one.kind])), {
    ...{ 'a.png': 'picture', 'a.mp3': 'sound', 'a.ttf': 'font', 'a.fnt': 'bitmapFont', 'a.labelatlas': 'labelAtlas' },
    ...{
      'a.prefab': 'prefab',
      'a.scene': 'scene',
      'a.anim': 'clip',
      'a.json': 'json',
      'a.txt': 'text',
      'a.tmx': 'map'
    },
    ...{ 'b.json': 'spine', 'a.skel': 'spine', 'a_ske.json': 'bones', 'a_tex.json': 'bonesAtlas' },
    ...{ 'a.mtl': 'material', 'a.effect': 'effect', 'a.chunk': 'effect', 'a.plist': 'particles' },
    ...{ 'a.gltf': 'model', 'a.fbx': 'model', 'a.ts': 'script', 'a.js': 'script' },
    ...{ 'a.pac': 'other', 'a.atlas': 'other', 'a.mp4': 'other' }
  });
  assert.deepEqual(assets.problems, []);
});

test('A game asks for what is in a bundle by its path', () => {
  const assets = assetsOf({
      ...picture('assets/resources/art/bg.png'),
      ...asset('assets/resources/art/bg.json', 'json'),
      ...asset('assets/resources/art/plain/texture.json', 'json'),
      ...asset('assets/resources/art/plain.json', 'json')
    }),
    kinds = (...asked) => assets.load(...asked).map(one => one.kind);
  assert.deepEqual(kinds('art/bg').sort(), ['json', 'picture']);
  assert.deepEqual(kinds('./art/bg/spriteFrame', 'resources'), ['frame']);
  assert.deepEqual(kinds('/art/bg/texture'), ['picture']);
  assert.equal(assets.load('art/plain/texture')[0].file, 'assets/resources/art/plain/texture.json');
  assert.deepEqual([assets.load('art/nothing'), assets.load('art/bg', 'levels')], [[], []]);
});

test('A script is known by the class that a node can have', () => {
  const classOf = (content, file = 'assets/Hero.ts') =>
    assetsOf(asset(file, 'typescript', content)).script(short(idOf(file), 5)).class;
  assert.equal(
    classOf("@ccclass('HeroOfOld')\n@requireComponent(Sprite)\nexport default class Hero extends Component {}"),
    'Hero'
  );
  // What it is registered as is not what the other scripts import.
  assert.equal(classOf("@ccclass('Hero')\nexport class Player<T> extends Actor<T> {}"), 'Player');
  const item = "@ccclass('Item')\nclass Item {}\n",
    bag = "@ccclass('Bag')\nexport class Bag extends Component { @property([Item]) items: Item[] = []; }\n";
  for (const content of [item + bag, bag + item, item.replace('{}', 'extends Thing {}') + bag])
    assert.equal(classOf(content), 'Bag');
  assert.equal(classOf(`${bag}@ccclass\nclass Bags extends Things {}`, 'assets/Bag.ts'), 'Bag');
  assert.equal(classOf(`${bag}// @ccclass class Old extends Component {}`), 'Bag');
  assert.equal(classOf(`${bag}/* @ccclass\nclass Older extends Component {} */`), 'Bag');
  // What stands in quotes begins no comment.
  assert.equal(classOf(`const all = 'image/*';\n${bag}/** Its end. */\nconst last = 1;`), 'Bag');
  assert.equal(classOf("@ccclass('Hero')\nexport default class extends Component {}"), 'Hero');
});

test('What only looks like a comment in a script is none', () => {
  for (const [text, left] of [
    ["accept('image/*'); load('boy'); /** A boy. */ go();", "accept('image/*'); load('boy');  go();"],
    ["head('Accept', '*/*'); // all of them", "head('Accept', '*/*'); "],
    ["at('https://example.com/a'); // there", "at('https://example.com/a'); "],
    ["say('it\\'s // here', `//${one}/*`);", "say('it\\'s // here', `//${one}/*`);"],
    ["place.replace(/\\/*$/, ''); /* its end */", "place.replace(/\\/*$/, ''); "],
    ['place.split(/[/*]/); // both', 'place.split(/[/*]/); '],
    ['const half = (a + b) / 2; // c / d', 'const half = (a + b) / 2; '],
    ["/* don't */ load('girl'); // isn't", " load('girl'); "]
  ])
    assert.equal(withoutComments(text), left);
});

test('What the editor brings is known, though no project holds it', () => {
  const assets = assetsOf(picture('assets/bg.png')),
    panel = 'b730527c-3233-41c2-aaf7-7cdab58f9749';
  assert.deepEqual(assets.at(`${panel}@f9941`), {
    ...{ id: `${panel}@f9941`, file: 'db://internal/default_ui/default_panel.png', kind: 'frame' },
    ...{ name: 'default_panel', bundle: 'internal' },
    frame: {
      ...{ picture: panel, raw: [20, 20], size: [20, 20], trim: [0, 0], offset: [0, 0] },
      ...{ rotated: false, border: [8, 8, 8, 8] }
    }
  });
  assert.equal(assets.at(short(panel, 2)).kind, 'picture');
  // This one is blank above and below.
  const { raw, size, trim } = assets.at('57520716-48c8-4a19-8acf-41c9f8777fb0@f9941').frame;
  assert.deepEqual(
    [raw, size, trim],
    [
      [40, 40],
      [40, 36],
      [0, 2]
    ]
  );
  const material = assets.at('fda095cb-831d-4601-ad94-846013963de8');
  assert.deepEqual([material.kind, material.name, material.frame], ['material', 'ui-sprite-material', undefined]);
  assert.equal(assets.at('fda095cb-831d-4601-ad94-846013963de8@f9941'), undefined);
  assert.deepEqual(
    ['0ed97c56-390e-4dd1-96b7-e7f2d93a98ed', '5716f722-8eba-466c-980d-652f561353d8']
      .map(assets.at)
      .map(one => [one.kind, one.name, one.file]),
    [
      ['font', 'OpenSans-Italic', 'db://internal/default_fonts/builtin-freetype/OpenSans-Italic.ttf'],
      ['bitmapFont', 'OpenSans-Regular', 'db://internal/default_fonts/builtin-bitmap/OpenSans-Regular.fnt']
    ]
  );
  assert.deepEqual(
    assets.all.map(one => one.name),
    ['bg', 'bg']
  );
});

test('What cannot be read or is not there is told of, and the rest is read', () => {
  const root = game({
      ...picture('assets/bg.png'),
      ...asset('assets/marked.json', 'json'),
      'assets/marked.json.meta': `\uFEFF${JSON.stringify({ importer: 'json', uuid: idOf('assets/marked.json') })}`,
      ...metaOf('assets/gone.png', 'image'),
      // No history keeps an empty folder.
      ...metaOf('assets/empty', 'directory'),
      'assets/torn.json': '{}',
      'assets/torn.json.meta': '<<<<<<< ours\n{}',
      'assets/new.png': '',
      'assets/.gitkeep': '',
      'assets/.cache/file': '',
      'settings/v2/packages/project.json': '{"general":'
    }),
    project = readCocosProject(root),
    assets = readAssets(project);
  assert.deepEqual(
    assets.all.map(one => one.kind),
    ['picture', 'frame', 'json']
  );
  const told = inEnglish(assets.problems);
  assert.equal(told.length, 3);
  assert.equal(told[0], 'assets/new.png has no .meta, so nothing can refer to it.');
  assert.match(told[1], /^assets\/torn\.json\.meta: .*JSON/);
  assert.equal(told[2], 'assets/gone.png is missing, though its .meta is there.');
  assert.match(project.problems[0], /^settings\/v2\/packages\/project\.json: .*JSON/);
  assert.deepEqual(project.stage, { width: 1280, height: 720, fit: 'fixedWidth' });
});
