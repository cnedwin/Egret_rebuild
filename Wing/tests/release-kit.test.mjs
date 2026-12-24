// SPDX-License-Identifier: Apache-2.0
// What a game needs to reach players beyond itself. Games Wing exported had carried the engine's icon, the engine's
// name in their title, a tourist app id, a placeholder ad unit and a link to the engine's repository; the source
// package had left out the game's art, sound and tests, and laid the engine's name over the bottom of the game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { exportPlayableHtml, exportProjectSourceZip, exportWechatMiniGameZip } from '../server/exporter.mjs';
import { importLocalDroppedAssets } from '../server/asset-pipeline.mjs';
import { nativeProject } from '../server/native-project.mjs';
import { releaseProject } from '../server/rsdk-project.mjs';
import { applyStudioEdit } from '../server/game-studio.mjs';
import {
  codeFacts,
  gameIcon,
  keepShots,
  mergeAgentRelease,
  privacyNote,
  readRelease,
  releaseLine,
  releaseProblems,
  releaseState,
  storeShots,
  unlistedServers,
  writeRelease
} from '../server/release-kit.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

const wing = fileURLToPath(new URL('../', import.meta.url));

function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-release-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(
      path.join(dir, file),
      typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content)
    );
  }
  return dir;
}

const LISTING = {
  version: '1.2.0',
  name: { zh: '五行照夜', en: 'Five Lamps' },
  summary: { zh: '换珠斗牌，点亮渡口的三盏灯。', en: 'Swap gems, play cards, light three lamps.' },
  description: { zh: '每一场都是两个人隔着一方珠盘斗牌。\n\n三位守关人，十五种牌。', en: 'Duel across one board.' },
  keywords: { zh: ['消除', '卡牌'], en: ['match-3', 'cards'] }
};

test('a release reads its name and summary from the game until release.json gives them in both languages', t => {
  const dir = folder(t, {
    'wing.project.json': { id: 'bay', title: '海湾' },
    'wing.game.json': { title: '海湾', subtitle: '退潮时拾贝。' },
    'tables.json': { strings: { rows: [{ id: 'title', zh: '海湾拾贝', en: 'Shell Bay' }] } }
  });
  const release = readRelease(dir);
  assert.deepEqual(release.name, { zh: '海湾拾贝', en: 'Shell Bay' });
  assert.deepEqual(release.summary, { zh: '退潮时拾贝。', en: '' });
  assert.equal(release.version, '1.0.0');
  assert.deepEqual(release.given, { version: false, name: false, summary: false, description: false });
  assert.deepEqual(release.wechat, { appId: '', rewardedAdUnit: '' });

  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify(LISTING));
  const written = readRelease(dir);
  assert.deepEqual(written.given, { version: true, name: true, summary: true, description: true });
  assert.equal(written.description.zh, '每一场都是两个人隔着一方珠盘斗牌。\n\n三位守关人，十五种牌。');
  assert.deepEqual(written.keywords.en, ['match-3', 'cards']);
});

test('the creator writes the ids and the link, and what no store takes is refused', t => {
  const dir = folder(t, { 'wing.project.json': { id: 'bay', title: '海湾' }, 'release.json': LISTING });
  assert.throws(() => writeRelease(dir, { version: '1.0' }), /三段数字/);
  assert.throws(() => writeRelease(dir, { storeUrl: 'ftp://example.com/game' }), /https:\/\//);
  assert.throws(() => writeRelease(dir, { wechat: { appId: 'wx<script>' } }), /微信的 AppID/);
  const release = writeRelease(dir, {
    storeUrl: 'https://example.com/five-lamps',
    privacyContact: 'team@example.com',
    wechat: { appId: 'wx0123456789abcdef', rewardedAdUnit: 'adunit-42' },
    name: { en: 'Five Lamps of the Ferry' }
  });
  assert.equal(release.storeUrl, 'https://example.com/five-lamps');
  assert.deepEqual(release.wechat, { appId: 'wx0123456789abcdef', rewardedAdUnit: 'adunit-42' });
  assert.deepEqual(release.name, { zh: '五行照夜', en: 'Five Lamps of the Ferry' });
  // What the panel does not name stays: the store page the agent wrote, its keywords.
  assert.deepEqual(release.keywords.zh, ['消除', '卡牌']);
  // An emptied field is taken out.
  assert.equal(writeRelease(dir, { wechat: { rewardedAdUnit: '' } }).wechat.rewardedAdUnit, '');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'release.json'), 'utf8')).wechat.rewardedAdUnit, undefined);
});

test('the servers of a game are given once, as origins, and one that the code names besides is told of', t => {
  const dir = folder(t, {
    'wing.project.json': { id: 'bay', title: '海湾' },
    'release.json': LISTING,
    'game.mjs': `const icon = 'http://www.w3.org/2000/svg';
fetch('https://api.example.com/v1/scores');
new WebSocket(\`wss://game.example.com:8443/\${room}\`);
fetch('http://old.example.com/list');`
  });
  for (const servers of ['http://api.example.com', 'api.example.com', 'https://me:key@api.example.com'])
    assert.throws(() => writeRelease(dir, { servers }), /https:\/\/ 或 wss:\/\//);
  const many = Array.from({ length: 32 }, (_, i) => `https://s${i}.example.com`);
  assert.throws(() => writeRelease(dir, { servers: many }), /最多写 31 个/);
  const given = 'https://api.example.com/v1/scores\n\n https://API.example.com:443 ';
  assert.deepEqual(writeRelease(dir, { servers: given }).servers, ['https://api.example.com']);
  const missing = unlistedServers(dir);
  assert.deepEqual(
    missing.map(({ server }) => server),
    ['wss://game.example.com:8443', 'http://old.example.com']
  );
  assert.match(missing[1].reason, /只能连接 https/);
  const told = releaseState(dir).problems.filter(({ target }) => target === 'native');
  assert.match(told[0].text, /^wss:\/\/game\.example\.com:8443 没有写进/);
  // An address that was put into the file by hand and is none is told of, and refused by a package.
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({ ...LISTING, servers: ['api.example.com'] }));
  assert.deepEqual(readRelease(dir).servers, []);
  assert.match(
    releaseState(dir)
      .problems.map(problem => problem.text)
      .join(),
    /https:\/\/ 或 wss:\/\/ 开头：api/
  );
  assert.throws(() => unlistedServers(dir), /https:\/\/ 或 wss:\/\//);
  assert.deepEqual(writeRelease(dir, { servers: '' }).servers, []);
});

test('a PC package has the richer look unless its creator says otherwise', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-release-pc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const written = () => JSON.parse(fs.readFileSync(path.join(dir, 'release.json'), 'utf8')).pc;
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify(LISTING));
  assert.deepEqual(readRelease(dir).pc, { post: true });
  assert.deepEqual(writeRelease(dir, { pc: { post: false } }).pc, { post: false });
  assert.deepEqual(written(), { post: false });
  // What the panel does not name stays as it is.
  assert.deepEqual(writeRelease(dir, { version: '1.2.3' }).pc, { post: false });
  assert.deepEqual(writeRelease(dir, { pc: { post: true } }).pc, { post: true });
  assert.equal(written(), undefined);
});

test("an agent's release keeps the ids and the link only the creator gives", () => {
  const agent = JSON.stringify({
    ...LISTING,
    wechat: { appId: 'wxffffffffffffffff' },
    storeUrl: 'https://agent.example.com',
    servers: ['https://agent.example.com']
  });
  const servers = ['https://api.example.com'];
  const creator = JSON.stringify({ name: { zh: '旧名' }, wechat: { appId: 'wx0123456789abcdef' }, servers });
  const merged = JSON.parse(mergeAgentRelease(agent, creator));
  assert.deepEqual(merged.name, LISTING.name);
  assert.deepEqual(merged.wechat, { appId: 'wx0123456789abcdef' });
  assert.equal(merged.storeUrl, undefined);
  assert.deepEqual(merged.servers, servers);
  assert.equal(mergeAgentRelease('not json', creator), creator);
});

test("a game's icon is its drawn icon slot, else its name's first character", t => {
  const dir = folder(t, { 'wing.project.json': { id: 'bay', title: '<海湾>' } });
  const lettered = gameIcon(dir);
  assert.equal(lettered.drawn, false);
  assert.equal(lettered.name, 'icon.svg');
  assert.match(lettered.bytes.toString('utf8'), /&lt;<\/text><\/svg>$/);
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'emblem.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  // A slot that points out of the game's assets is passed over.
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({
      slots: [
        { id: 'icon', url: '/games-live/bay/assets/../wing.project.json' },
        { id: 'app-icon', url: '/games-live/bay/assets/emblem.png' }
      ]
    })
  );
  const drawn = gameIcon(dir);
  assert.equal(drawn.drawn, true);
  assert.equal(drawn.name, 'icon.png');
  assert.equal(drawn.mime, 'image/png');
});

test('the privacy note says what the code does, and the problems say what keeps the game from each store', t => {
  const release = readRelease(folder(t, { 'release.json': LISTING }));
  assert.deepEqual(codeFacts("game.text('hi')"), { network: false, ads: false, location: false, motion: false });
  const quiet = privacyNote(release, codeFacts("game.text('hi')"), 'zh');
  assert.match(quiet, /^# 《五行照夜》隐私说明\n\n适用版本：1\.2\.0/);
  assert.match(quiet, /游戏不连接网络/);
  assert.doesNotMatch(quiet, /激励视频/);
  const facts = codeFacts("await fetch('/score'); wing.commercial.rewardedAd({ placement: 'x' });");
  assert.deepEqual(facts, { network: true, ads: true, location: false, motion: false });
  const english = privacyNote(release, facts, 'en');
  assert.match(english, /The game connects to the network/);
  assert.match(english, /rewarded video ad/);
  assert.match(english, /Contact: \(fill in before release\)/);
  assert.match(quiet, /不收集你的姓名、联系方式、位置或设备标识/);
  const located = codeFacts('navigator.geolocation.getCurrentPosition(show)');
  assert.match(
    privacyNote(release, located, 'zh'),
    /不收集你的姓名、联系方式或设备标识。\n- 经你同意后，游戏会读取设备的位置。/
  );
  assert.match(
    privacyNote(release, located, 'en'),
    /collects no name, contact or device identifier\.\n- When you allow it/
  );
  const told = releaseProblems(release, { drawn: true }, located).filter(({ text }) => /位置/.test(text));
  assert.deepEqual(
    told.map(({ target }) => target),
    ['all', 'wechat', 'douyin']
  );

  const problems = releaseProblems(release, { drawn: false }, facts);
  const of = target => problems.filter(problem => problem.target === target).map(problem => problem.text);
  assert.ok(of('all').some(text => /图标/.test(text)));
  assert.ok(of('all').some(text => /联系方式/.test(text)));
  assert.ok(of('wechat').some(text => /touristappid/.test(text)));
  assert.ok(of('wechat').some(text => /广告单元/.test(text)));
  assert.ok(of('douyin').some(text => /抖音 AppID/.test(text)));
  assert.deepEqual(of('playable'), ['没填商店链接：试玩广告的下载按钮没有去处']);
  const odd = releaseProblems({ ...release, wechat: { appId: 'abc', rewardedAdUnit: '' } }, { drawn: true }, {});
  assert.ok(odd.some(problem => /wx 开头/.test(problem.text)));
});

test('a game keeps the pictures of its last playtest as screenshots, without the sheet of moments', t => {
  const studio = folder(t);
  const game = folder(t);
  const round = (name, pictures, at) => {
    const dir = path.join(studio, '.wing', 'studio', 'playtest', name);
    fs.mkdirSync(dir, { recursive: true });
    for (const picture of pictures) fs.writeFileSync(path.join(dir, picture), picture);
    fs.utimesSync(dir, at, at);
  };
  round('round-1', ['1-opening.png'], new Date('2026-12-01T00:00:00Z'));
  round('round-2', ['10-extra.png', '1-opening.png', '2-playing.png', '8-motion.png', '9-phone.png'], new Date());
  fs.mkdirSync(path.join(game, '.wing', 'shots'), { recursive: true });
  fs.writeFileSync(path.join(game, '.wing', 'shots', 'old.png'), 'old');
  assert.equal(keepShots(studio, game), 4);
  assert.deepEqual(
    storeShots(game).map(shot => shot.name),
    ['1-opening.png', '2-playing.png', '9-phone.png', '10-extra.png']
  );
  assert.equal(keepShots(folder(t), game), 0);
});

/** catch-the-moon, an early Wing game kept as a fixture, with a release, a drawn icon and a kept screenshot. */
function releasedGame(t) {
  const stage = folder(t);
  const projectDir = path.join(stage, 'catch-the-moon');
  fs.cpSync(path.join(wing, 'tests', 'fixtures', 'games', 'catch-the-moon'), projectDir, { recursive: true });
  fs.writeFileSync(
    path.join(projectDir, 'release.json'),
    JSON.stringify({
      ...LISTING,
      storeUrl: 'https://example.com/five-lamps',
      wechat: { appId: 'wx0123456789abcdef', rewardedAdUnit: 'adunit-42' },
      douyin: { appId: 'tt0123456789abcdef' }
    })
  );
  fs.copyFileSync(path.join(projectDir, 'assets', 'atlas-0.png'), path.join(projectDir, 'assets', 'emblem.png'));
  const slotsFile = path.join(projectDir, 'slots.json');
  const slots = JSON.parse(fs.readFileSync(slotsFile, 'utf8'));
  slots.slots.push({ id: 'icon', kind: 'sprite2d', url: '/games-live/catch-the-moon/assets/emblem.png' });
  fs.writeFileSync(slotsFile, JSON.stringify(slots));
  fs.mkdirSync(path.join(projectDir, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, 'tests', 'rules.test.ts'), "import test from 'node:test';\n");
  fs.mkdirSync(path.join(projectDir, '.wing', 'shots'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, '.wing', 'shots', '1-opening.png'), 'picture');
  return {
    projectDir,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
  };
}

test('the playable page is the game: its name, icon, language and store link', async t => {
  const options = releasedGame(t);
  const html = await exportPlayableHtml(options);
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /<title>五行照夜<\/title>/);
  assert.match(html, /<meta name="description" content="换珠斗牌，点亮渡口的三盏灯。" \/>/);
  const icon = fs.readFileSync(path.join(options.projectDir, 'assets', 'emblem.png')).toString('base64');
  assert.ok(html.includes(`<link rel="icon" type="image/png" href="data:image/png;base64,${icon}" />`));
  assert.match(html, /triggerPlayableCta = function\(url = "https:\/\/example\.com\/five-lamps"\)/);
  // The engine's own header keeps its link; the ad's button no longer falls back to it.
  assert.ok(!html.includes("url = 'https://github.com"));
  assert.ok(html.includes("else if (url) window.open(url, '_blank');"));
  assert.ok(!html.includes('egret7-favicon'));
});

test('a mini-game carries the app id and ad unit of its platform, and says what is still missing', t => {
  const options = releasedGame(t);
  const wechat = unzipSync(exportWechatMiniGameZip(options));
  const config = JSON.parse(strFromU8(wechat['project.config.json']));
  assert.equal(config.appid, 'wx0123456789abcdef');
  assert.equal(config.description, '换珠斗牌，点亮渡口的三盏灯。');
  assert.match(strFromU8(wechat['weapp-commercial-bridge.js']), /const AD_UNIT_ID = "adunit-42";/);
  const readme = strFromU8(wechat['README-WECHAT.md']);
  assert.match(readme, /^# 《五行照夜》微信小游戏发布包 1\.2\.0/);
  assert.match(readme, /AppID：wx0123456789abcdef/);
  assert.match(readme, /## 上传前还差\n\n- 隐私说明里还没有联系方式/);

  const douyin = unzipSync(exportWechatMiniGameZip({ ...options, platform: 'douyin' }));
  assert.equal(JSON.parse(strFromU8(douyin['project.config.json'])).appid, 'tt0123456789abcdef');
  assert.match(strFromU8(douyin['weapp-commercial-bridge.js']), /const AD_UNIT_ID = "";/);
  assert.match(strFromU8(douyin['README-WECHAT.md']), /激励视频广告单元：未填写（不放广告，奖励直接发放）/);
});

test('a mini-game ships the pictures its game uses, and leaves the style picture and unused art in the project', async t => {
  const options = releasedGame(t);
  const assets = path.join(options.projectDir, 'assets');
  fs.writeFileSync(path.join(assets, 'style.png'), 'the picture the art is drawn from');
  fs.writeFileSync(path.join(assets, 'concept-sketch.png'), 'a sheet drawn to work from');
  const wechat = unzipSync(exportWechatMiniGameZip(options));
  assert.ok(wechat['subpackages/assets/emblem.png'], 'a picture a slot names ships');
  assert.equal(wechat['subpackages/assets/style.png'], undefined);
  assert.equal(wechat['subpackages/assets/concept-sketch.png'], undefined);
  // The source package is the project, and keeps them.
  const source = unzipSync(await exportProjectSourceZip(options));
  assert.ok(Object.keys(source).some(name => name.endsWith('assets/style.png')));
});

test('the source package holds the whole game, installs on a phone, and carries its store kit', async t => {
  const options = releasedGame(t);
  const files = unzipSync(await exportProjectSourceZip(options));
  const names = Object.keys(files);
  // The art, the sound, the slots, the tests and the release travel with the source.
  for (const name of ['slots.json', 'release.json', 'tests/rules.test.ts', 'assets/emblem.png', 'assets/atlas-0.png']) {
    assert.ok(names.includes(name), name);
  }
  const sheetName = names.find(name => name.endsWith('.sheet.json'));
  const sheet = JSON.parse(strFromU8(files[sheetName]));
  assert.ok(sheet.frames.length && sheet.frames.every(frame => frame.startsWith('./assets/')), sheet.frames[0]);
  // A page of the game's own, which a phone can add to its home screen, with nothing over the game.
  const page = strFromU8(files['index.html']);
  assert.match(page, /<title>五行照夜<\/title>/);
  assert.match(page, /<link rel="icon" type="image\/png" href=".\/icon.png" \/>/);
  assert.match(page, /<link rel="manifest" href=".\/manifest.webmanifest" \/>/);
  assert.ok(!page.includes('<footer'));
  const boot = JSON.parse(/__WING_INLINE_BOOT__ = (.*);\n<\/script>/.exec(page)[1]);
  assert.equal(boot.slots.icon, './assets/emblem.png');
  assert.ok(Object.values(boot.slots).every(url => url.startsWith('./assets/')));
  const manifest = JSON.parse(strFromU8(files['manifest.webmanifest']));
  assert.equal(manifest.name, '五行照夜');
  assert.equal(manifest.version, '1.2.0');
  assert.deepEqual(manifest.icons, [{ src: './icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' }]);
  assert.ok(names.includes('icon.png'));
  // The store kit: its page and privacy note in both languages, its icon and the kept screenshots.
  const listing = strFromU8(files['store/listing.zh.md']);
  assert.match(listing, /^# 五行照夜\n\n换珠斗牌，点亮渡口的三盏灯。\n\n每一场都是两个人隔着一方珠盘斗牌。/);
  assert.match(listing, /- 关键词：消除、卡牌/);
  assert.match(listing, /- 截图：screens\/1-opening\.png/);
  assert.match(strFromU8(files['store/listing.en.md']), /^# Five Lamps\n\nSwap gems, play cards, light three lamps\./);
  assert.match(strFromU8(files['store/privacy.en.md']), /^# Five Lamps: privacy/);
  assert.ok(names.includes('store/icon.png') && names.includes('store/screens/1-opening.png'));
  assert.ok(!names.some(name => name.startsWith('brand/')));
  // And a README for the person who unpacks it, in both languages.
  const readme = strFromU8(files['README.md']);
  assert.match(readme, /^# 五行照夜 · Five Lamps 1\.2\.0\n/);
  assert.match(readme, /## 中文[\s\S]*## English/);
});

// The bible had been packed as `DESIGN.md`: unpacked on a Mac or Windows, where that is one name with the game's own
// `design.md`, one of the two was gone.
test('the source package holds the design and the bible side by side, and nothing of the design folder', async t => {
  const options = releasedGame(t);
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(options.projectDir, file)), { recursive: true });
    fs.writeFileSync(path.join(options.projectDir, file), text);
  };
  put('design.md', '# 玩法');
  put('design/subject-1.png', 'my cat');
  put('design/brief.md', '# 开工前的一页说明');
  put(
    '.wing/bible.md',
    '# 设定集\n\n## 画面\n\n- `design/subject-1.png`：照着画（我的猫.png）\n\n## 主角\n\n一只猫。\n'
  );
  const files = unzipSync(await exportProjectSourceZip(options));
  const names = Object.keys(files);
  assert.equal(new Set(names.map(name => name.toLowerCase())).size, names.length);
  assert.equal(strFromU8(files['design.md']), '# 玩法');
  // Nor does the bible name the creator's own files by their names on their computer.
  assert.equal(strFromU8(files['BIBLE.md']), '# 设定集\n\n## 主角\n\n一只猫。\n');
  assert.ok(!names.some(name => name.startsWith('design/')));
  assert.match(strFromU8(files['AGENTS.md']), /plan: `plan\.json`; what the creator settled: `BIBLE\.md`\n/);
  // A game without one, as a copy of a template, is not said to have it.
  fs.rmSync(path.join(options.projectDir, '.wing', 'bible.md'));
  const plain = unzipSync(await exportProjectSourceZip(options));
  assert.equal(plain['BIBLE.md'], undefined);
  assert.match(strFromU8(plain['AGENTS.md']), /plan: `plan\.json`\n/);
});

test('exports reject a reference in disguise before image conversion, until the creator imports that picture', async t => {
  const options = releasedGame(t);
  const { projectDir } = options;
  const picture = fs.readFileSync(path.join(projectDir, 'assets', 'emblem.png'));
  const folder = path.join(projectDir, 'design');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'subject-1.png'), picture);
  const blocked = { code: 'REFERENCE_COPY' };
  await assert.rejects(exportProjectSourceZip(options), blocked);
  await assert.rejects(exportPlayableHtml(options), blocked);
  for (const platform of ['wechat', 'douyin'])
    assert.throws(() => exportWechatMiniGameZip({ ...options, platform }), blocked);
  await assert.rejects(nativeProject(options, 'android'), blocked);

  // Importing a picture as game art is a separate decision from attaching it for reference.
  importLocalDroppedAssets({
    projectId: 'catch-the-moon',
    projectDir,
    files: [{ name: 'moon.png', dataBase64: picture.toString('base64') }]
  });
  const files = unzipSync(await exportProjectSourceZip(options));
  assert.deepEqual(Buffer.from(files['assets/emblem.png']), picture);
  assert.ok(!Object.keys(files).some(name => name.startsWith('design/') || name.startsWith('.wing/')));
  assert.deepEqual(fs.readFileSync(path.join(folder, 'subject-1.png')), picture);
});

test('the source archive checks test fixtures and store screenshots too', async t => {
  const options = releasedGame(t);
  const put = (name, bytes) => {
    const target = path.join(options.projectDir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes);
  };
  put('design/layout-1.png', 'a private image');
  for (const name of ['tests/title.dat', '.wing/shots/1-opening.png']) {
    put(name, 'a private image');
    await assert.rejects(exportProjectSourceZip(options), { code: 'REFERENCE_COPY' });
    put(name, 'a public image');
  }
});

test('an icon or screenshot directory linked to the private step records is not followed', async t => {
  const options = releasedGame(t);
  const dir = options.projectDir;
  const records = path.join(dir, '.wing', 'steps');
  fs.mkdirSync(records);
  fs.writeFileSync(path.join(records, '01.png'), 'private');
  fs.symlinkSync(records, path.join(dir, 'assets', 'linked'), 'junction');
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({ slots: [{ id: 'icon', file: 'assets/linked/01.png' }] })
  );
  fs.renameSync(path.join(dir, '.wing', 'shots'), path.join(dir, '.wing', 'old-shots'));
  fs.symlinkSync(records, path.join(dir, '.wing', 'shots'), 'junction');
  assert.equal(gameIcon(dir).drawn, false);
  assert.deepEqual(storeShots(dir), []);
  const files = unzipSync(await exportProjectSourceZip(options));
  assert.ok(!Object.values(files).some(bytes => Buffer.from(bytes).equals(Buffer.from('private'))));
});

test('the publish panel reads the release, its icon, its screenshots and what is missing', t => {
  const { projectDir } = releasedGame(t);
  const state = releaseState(projectDir);
  assert.equal(state.release.name.en, 'Five Lamps');
  assert.equal(state.icon.drawn, true);
  assert.match(state.icon.src, /^data:image\/png;base64,/);
  assert.deepEqual(state.shots, ['1-opening.png']);
  // catch-the-moon shows no ads, so a platform without an ad unit lacks nothing.
  assert.deepEqual(
    state.problems.map(problem => problem.text),
    ['隐私说明里还没有联系方式']
  );
});

test("an edit brings back the agent's store page, keeps the creator's ids, and keeps its last playtest's pictures", t => {
  const target = folder(t, {
    'src/main.ts': 'export const a = 1;\n',
    'release.json': { name: { zh: '旧名' }, wechat: { appId: 'wx0123456789abcdef' }, storeUrl: 'https://example.com' }
  });
  const copy = folder(t, {
    'src/main.ts': 'export const a = 1;\n',
    'release.json': { ...LISTING, wechat: { appId: 'wxffffffffffffffff' } },
    '.wing/studio/playtest/round-1/1-opening.png': 'picture',
    '.wing/studio/playtest/round-1/8-motion.png': 'sheet'
  });
  const { changed } = applyStudioEdit({ dir: copy, target, previewId: 'p', projectId: 'q' });
  assert.deepEqual(
    changed.map(entry => entry.file),
    ['release.json']
  );
  const release = readRelease(target);
  assert.deepEqual(release.name, LISTING.name);
  assert.equal(release.wechat.appId, 'wx0123456789abcdef');
  assert.equal(release.storeUrl, 'https://example.com/');
  assert.deepEqual(
    storeShots(target).map(shot => shot.name),
    ['1-opening.png']
  );
});

test('a whole game tells its creator what the stores still need of them', t => {
  const { projectDir } = releasedGame(t);
  assert.equal(
    releaseLine(projectDir),
    '- **上架**：商店介绍中英文齐全，图标已画好，截图 1 张，都在源码包的 store/ 里；发布前请在「发布」里填写隐私说明的联系方式'
  );
  const bare = folder(t, { 'wing.project.json': { id: 'bay', title: '海湾' } });
  assert.equal(
    releaseLine(bare),
    '- **上架**：商店介绍还不完整，图标暂用游戏名的第一个字，截图 0 张，都在源码包的 store/ 里；发布前请在「发布」里填写微信 AppID、抖音 AppID、商店链接、隐私说明的联系方式'
  );
});

test("an icon drawn into assets without a slot is still the game's icon", t => {
  const dir = folder(t, { 'wing.project.json': { id: 'bay', title: '海湾' }, 'assets/icon.png': 'png' });
  const icon = gameIcon(dir);
  assert.equal(icon.drawn, true);
  assert.equal(icon.name, 'icon.png');
});

test('EGS projects require release endpoints and ship only public settings to each online export', async t => {
  const opts = releasedGame(t);
  const meta = path.join(opts.projectDir, 'wing.project.json');
  fs.writeFileSync(meta, JSON.stringify({ ...JSON.parse(fs.readFileSync(meta)), egs: true }));
  const state = releaseState(opts.projectDir);
  assert.equal(state.release.egsRequired, true);
  assert.ok(state.problems.some(row => row.text.includes('配置 EGS')));
  await assert.rejects(exportPlayableHtml(opts), /配置 EGS/);
  await assert.rejects(releaseProject(opts, 'android', 'native'), /配置 EGS/);
  await assert.rejects(exportProjectSourceZip(opts), /配置 EGS/);
  assert.throws(() => exportWechatMiniGameZip(opts), /配置 EGS/);
  const egs = {
    enabled: true,
    gateway: 'https://play.example.com',
    lobby: 'https://play.example.com/lobby',
    socketPath: '/rooms/socket',
    ticket: 'never-export'
  };
  writeRelease(opts.projectDir, { egs });
  assert.equal(readRelease(opts.projectDir).egs.ticket, undefined);
  const html = await exportPlayableHtml(opts);
  assert.ok(html.includes('wss://play.example.com/rooms/socket'));
  assert.ok(!html.includes('never-export'));
  await assert.rejects(exportPlayableHtml({ ...opts, offlineApp: true }), /离线应用/);
  await assert.rejects(releaseProject(opts, 'android', 'native'), /原生导出尚未接入 EGS/);
  const archive = unzipSync(await exportProjectSourceZip(opts));
  const settings = JSON.parse(Buffer.from(archive['release.json']).toString('utf8'));
  assert.equal(settings.egs.lobby, egs.lobby);
  assert.ok(!settings.egs.ticket);
  assert.equal(JSON.parse(mergeAgentRelease('{"egs":{"enabled":false}}', JSON.stringify(settings))).egs.enabled, true);
  for (const platform of ['wechat', 'douyin']) {
    const files = unzipSync(exportWechatMiniGameZip({ ...opts, platform }));
    assert.ok(Object.values(files).some(data => Buffer.from(data).includes('wss://play.example.com/rooms/socket')));
  }
});
