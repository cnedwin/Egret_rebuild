// SPDX-License-Identifier: Apache-2.0
// The program that draws the ranking of friends in a WeChat or Douyin mini-game, from `minigame/openDataContext/` of a
// project to the package and through its checks. Real packages with the real engine, in Wing's stand-in of a mini-game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { checkProjectEngineUse } from '../server/engine-check.mjs';
import { packEngineKnowledge, writeEngineKnowledge } from '../server/engine-knowledge.mjs';
import { exportProjectSourceZip, exportWechatMiniGameZip } from '../server/exporter.mjs';
import { applyStudioEdit, prepareStudioEdit } from '../server/game-studio.mjs';
import { verifyWeappBundleInJsvmSandbox as verify } from '../server/weapp-adapter.mjs';
import { prepareWechat } from '../server/weapp-delivery.mjs';
import { inspectWechatExport } from '../server/weapp-inspection.mjs';
import { isolateWingHome } from './wing-home.mjs';
import { startWing } from './wing-with-agent.mjs';

isolateWingHome();

const wing = fileURLToPath(new URL('../', import.meta.url));
const options = { vendorDir: path.join(wing, 'vendor'), sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs') };
const platforms = ['wechat', 'douyin'];
const picture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGP4z8Dwn4GBgQEADwIB/6J8f1cAAAAASUVORK5CYII=',
  'base64'
);

// A ranking as such a program is commonly written: pictures of its own, scores, and the messages of the game.
const program = `// The first line stays the first.
const icon = wx.createImage();
icon.src = 'openDataContext/art/icon.png';
const context = sharedCanvas.getContext('2d');
wx.onMessage(function (message) {
  if (message.command !== 'open') return context.clearRect(0, 0, sharedCanvas.width, sharedCanvas.height);
  wx.getFriendCloudStorage({
    keyList: ['score'],
    success: function (found) {
      found.data.forEach(function (friend, place) {
        context.fillText(friend.nickname + ' ' + friend.KVDataList[0].value, 20, 40 + place * 40);
      });
      context.drawImage(icon, 0, 0);
    }
  });
});
`;
const main = body => `import { wingPlay } from '@egret/wing/runtime';
await wingPlay({ width: 360, height: 640, setup(game) {
  game.rect(100, 100, 100, 100, 0xee3333);
  ${body}
} });
`;

function project(t, files = {}, body = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-open-data-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (name, value) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, value);
  };
  put('wing.project.json', JSON.stringify({ id: 'test-ranking', title: 'Ranking', mode: '2d', aspect: '9:16' }));
  put('src/main.ts', main(body));
  for (const [name, value] of Object.entries(files)) put('minigame/openDataContext/' + name, value);
  return { dir, put };
}
const pack = (projectDir, platform) => exportWechatMiniGameZip({ ...options, projectDir, platform });
const text = (entries, name) => strFromU8(entries[name]);

test('a project without the program is exported as before, and an empty folder is none', t => {
  const { dir, put } = project(t);
  for (const platform of platforms) {
    const entries = unzipSync(pack(dir, platform));
    assert.equal('openDataContext' in JSON.parse(text(entries, 'game.json')), false);
    assert.deepEqual(
      Object.keys(entries).filter(name => /open-?data/i.test(name)),
      []
    );
    assert.doesNotMatch(text(entries, 'README-WECHAT.md'), /openDataContext/);
    put('minigame/openDataContext/.DS_Store', 'left by a file browser');
    const again = unzipSync(pack(dir, platform));
    assert.deepEqual(Object.keys(again), Object.keys(entries));
    for (const name of Object.keys(entries)) assert.deepEqual(again[name], entries[name], name);
    fs.rmSync(path.join(dir, 'minigame'), { recursive: true });
  }
});

test('the program goes to the root of either package as it is, into the main package and the source', async t => {
  const { dir } = project(t, { 'index.js': program, 'art/icon.png': picture, '.DS_Store': 'x' });
  const without = project(t).dir;
  for (const platform of platforms) {
    const bytes = pack(dir, platform);
    const entries = unzipSync(bytes);
    const game = JSON.parse(text(entries, 'game.json'));
    assert.equal(game.openDataContext, 'openDataContext');
    assert.deepEqual(entries['openDataContext/art/icon.png'], new Uint8Array(picture));
    assert.equal('openDataContext/.DS_Store' in entries, false);
    assert.match(text(entries, 'README-WECHAT.md'), /openDataContext/);
    // Only the platform runs it: no file of the game holds it.
    for (const name of Object.keys(entries).filter(name => /\.js$/.test(name) && !name.startsWith('openDataContext/')))
      assert.doesNotMatch(text(entries, name), /The first line stays the first/, name);
    const inspection = inspectWechatExport(bytes, { delivery: true, platform });
    const own = Object.entries(entries).filter(([name]) => name.startsWith('openDataContext/'));
    const size = own.reduce((sum, [, value]) => sum + value.length, 0);
    assert.deepEqual(inspection.openData, { root: 'openDataContext/', files: own.length, bytes: size });
    const plain = inspectWechatExport(pack(without, platform), { delivery: true, platform });
    assert.equal('openData' in plain, false);
    assert.ok(inspection.mainBytes - plain.mainBytes >= size);
    assert.deepEqual(
      inspection.findings.map(finding => finding.code),
      plain.findings.map(finding => finding.code)
    );
  }
  const wechat = unzipSync(pack(dir, 'wechat'));
  assert.equal(text(wechat, 'openDataContext/index.js'), program);
  // Douyin has the same calls under another name. The lines keep their numbers.
  const douyin = unzipSync(pack(dir, 'douyin'));
  const lines = text(douyin, 'openDataContext/index.js').split('\n');
  assert.match(lines[0], /^var wx = require\('\.\/wing-wx\.js'\)\.wx, sharedCanvas = .*; \/\/ The first line stays/);
  assert.deepEqual(lines.slice(1), program.split('\n').slice(1));
  assert.match(text(douyin, 'openDataContext/wing-wx.js'), /getCloudStorageByRelation/);
  assert.equal('openDataContext/wing-wx.js' in wechat, false);

  const source = unzipSync(await exportProjectSourceZip({ ...options, projectDir: dir }));
  assert.equal(text(source, 'minigame/openDataContext/index.js'), program);
  assert.deepEqual(source['minigame/openDataContext/art/icon.png'], new Uint8Array(picture));
});

test('what neither platform runs is told of at the export, all at once, by file and line', t => {
  const broken = project(t, {
    'index.js': 'const a = 1;\nconst b = ;\nwx.onMessage(() => {});\n',
    'art/icon.png': picture
  });
  assert.throws(() => pack(broken.dir, 'wechat'), {
    message: /有 1 处要改，小游戏没有导出：\nminigame\/openDataContext\/index\.js:2 语法错误：Unexpected token$/
  });
  const { dir } = project(t, {
    'index.js': [
      "const list = require('./list');",
      "const lost = require('./lost.js'), outer = require('../../src/main.js');",
      "wx.request({ url: 'https://example.com' });",
      "window.addEventListener('resize', list);",
      "const pen = sharedCanvas.getContext('webgl');",
      'sharedCanvas.width = 300;',
      "new Function('return 1')();",
      'const face = new Image();'
    ].join('\n'),
    'list.js': "module.exports = () => localStorage.getItem('a');\n"
  });
  for (const platform of platforms)
    assert.throws(
      () => pack(dir, platform),
      error => {
        const told = error.message.split('\n').slice(1);
        assert.deepEqual(
          told.map(line => /^minigame\/openDataContext\/(\S+) /.exec(line)?.[1]),
          [
            'index.js:2',
            'index.js:2',
            'index.js:3',
            'index.js:4',
            'index.js:5',
            'index.js:6',
            'index.js:7',
            'index.js:8',
            'list.js:1'
          ]
        );
        for (const word of [
          'lost.js',
          'src/main.js',
          'wx.request',
          'window',
          "getContext('webgl')",
          'width',
          'new Function',
          'Image',
          'localStorage'
        ])
          assert.ok(
            told.some(line => line.includes(word)),
            word
          );
        return true;
      }
    );
  const none = project(t, { 'list.js': '' });
  assert.throws(() => pack(none.dir, 'wechat'), /minigame\/openDataContext\/index\.js 没有这个文件/);
  const foreign = project(t, { 'index.js': 'tt.onMessage(() => {});\n' });
  assert.throws(() => pack(foreign.dir, 'wechat'), /index\.js:1 用了 tt，微信里没有它/);
  assert.ok(pack(foreign.dir, 'douyin').length);
});

test('a program that asks before it uses a call, brings a page of its own or names its own values is not refused', t => {
  const { dir } = project(t, {
    'index.js': `
const host = typeof wx !== 'undefined' ? wx : tt;
const canvas = typeof sharedCanvas !== 'undefined' ? sharedCanvas : host.getSharedCanvas();
if (wx.request) wx.request({});
if (typeof window === 'undefined') wx.onTouchEnd(() => {});
const [{ document = 3 }] = [{}];
function face(fetch) { return fetch(document, 'Audio', { Image: 1 }.Image); }
host.onMessage(() => canvas.getContext('2d').fillRect(0, 0, face(() => 1), 1));
`
  });
  for (const platform of platforms) {
    const entries = unzipSync(pack(dir, platform));
    assert.equal('openDataContext/wing-wx.js' in entries, false);
    assert.match(text(entries, 'openDataContext/index.js'), /^\nconst host/);
  }
  const page = project(t, {
    'index.js': "require('./page.js');\ndocument.createElement('canvas');\neval('1');\nwx.onMessage(() => {});\n",
    'page.js': 'GameGlobal.window = GameGlobal;\nGameGlobal.document = { createElement() {} };\n'
  });
  assert.ok(pack(page.dir, 'wechat').length);
});

test('a module and a newer language are packed as every phone reads them, and the project keeps its files', async t => {
  const files = {
    'index.js':
      "import Sort from './sort';\nimport { first } from './names.js';\nwx.onMessage(m => sharedCanvas.getContext('2d').fillText(first(new Sort(m)) ?? 'none', 0, 0));\n",
    'sort.js': 'export default class {\n  constructor(data) { this.data = data; }\n}\n',
    'names.js': 'exports.first = list => list?.data?.name;\n'
  };
  const { dir } = project(t, files);
  for (const platform of platforms) {
    const bytes = pack(dir, platform);
    const entries = unzipSync(bytes);
    for (const name of Object.keys(files)) {
      assert.doesNotMatch(text(entries, 'openDataContext/' + name), /^\s*(?:import|export) |\?\?|\?\./m, name);
      assert.equal(fs.readFileSync(path.join(dir, 'minigame/openDataContext', name), 'utf8'), files[name]);
    }
    const report = await verify(bytes, platform);
    assert.equal(report.ok, true, JSON.stringify(report.errors));
    assert.deepEqual(report.openData, { root: 'openDataContext', listens: true, messages: 0, drawn: true });
  }
});

test('a picture that a program names by its path in the folder is at that path of the package', async t => {
  const code = "const star = wx.createImage();\nstar.src = 'resource/star.png';\nwx.onMessage(() => {});\n";
  const { dir } = project(t, { 'index.js': code, 'resource/star.png': picture });
  const bytes = pack(dir, 'wechat');
  assert.deepEqual(unzipSync(bytes)['resource/star.png'], new Uint8Array(picture));
  assert.equal((await verify(bytes)).ok, true);
  fs.rmSync(path.join(dir, 'minigame/openDataContext/resource'), { recursive: true });
  const report = await verify(pack(dir, 'wechat'));
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /图片不在包里：resource\/star\.png/);
});

const showing = `
  const domain = (globalThis as any).API.getOpenDataContext();
  domain.canvas.width = 200;
  domain.canvas.height = 120;
  domain.postMessage({ command: 'open' });
`;
test('the simulated platform runs the program: it hears the game, reads scores and draws', async t => {
  for (const platform of platforms) {
    const { dir } = project(
      t,
      { 'index.js': program, 'art/icon.png': picture },
      showing.replace('API', platform === 'douyin' ? 'tt' : 'wx')
    );
    const report = await verify(pack(dir, platform), platform);
    assert.equal(report.ok, true, JSON.stringify(report));
    assert.deepEqual(report.openData, { root: 'openDataContext', listens: true, messages: 1, drawn: true });
  }
  const plain = await verify(pack(project(t).dir, 'wechat'));
  assert.equal(plain.ok, true);
  assert.equal('openData' in plain, false);
});

test('a program that does not draw again on a canvas of another size is told so', async t => {
  const answer = body => project(t, { 'index.js': `const pen = sharedCanvas.getContext('2d');\n${body}\n` }).dir;
  const once = 'let isDrawn = false;\nwx.onMessage(() => { if (!isDrawn) pen.fillRect(0, 0, 1, 1); isDrawn = true; });';
  const report = await verify(pack(answer(once), 'wechat'));
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.equal(report.openData.drawn, true);
  assert.match(report.warnings.join('\n'), /好友排行程序没有重画/);
  // Every time, and one that this check cannot have draw.
  for (const body of [
    "wx.onMessage(() => pen.fillText('1', 0, 0));",
    "wx.onMessage(m => m.type === 'mine' && pen.fill());"
  ])
    assert.deepEqual((await verify(pack(answer(body), 'wechat'))).warnings, []);
});

test('a score that the game keeps for friends is taken as words, by either platform and without a program too', async t => {
  const save = (value, more = '') =>
    `(globalThis.wx ?? globalThis.tt).setUserCloudStorage({ KVDataList: [{ key: 'score', value: ${value} }] ${more} });`;
  const kept = project(t, {}, save('String(16)', ', success: () => { globalThis.isKept = true; }')).dir;
  for (const platform of platforms) {
    const report = await verify(pack(kept, platform), platform);
    assert.deepEqual([report.ok, report.errors, report.warnings], [true, [], []]);
  }
  const { warnings } = await verify(pack(project(t, {}, save('16')).dir, 'douyin'), 'douyin');
  assert.match(warnings.join('\n'), /^tt\.setUserCloudStorage 只保存文字：.*String\(score\)。$/);
});

test('a ranking that the game has closed is not asked to draw again by that word', async t => {
  const body =
    'const ranking = globalThis.wx.getOpenDataContext(); for (const command of ["open", "close"]) ranking.postMessage({ command });';
  const report = await verify(pack(project(t, { 'index.js': program, 'art/icon.png': picture }, body).dir, 'wechat'));
  assert.deepEqual([report.ok, report.warnings], [true, []]);
  assert.deepEqual(report.openData, { root: 'openDataContext', listens: true, messages: 2, drawn: true });
});

test('a ranking that the simulated player has not opened is opened, whatever the game has sent before', async t => {
  // As the template of Egret 5: pictures first, by a message of their own, and then the ranking.
  const slow = `let icon;
wx.onMessage(({ command }) => {
  if (command === 'loadRes') (icon = wx.createImage()).src = 'openDataContext/art/icon.png';
  if (command === 'open') sharedCanvas.getContext('2d').drawImage(icon, 0, 0, icon.width, icon.height);
});
`;
  const files = { 'index.js': slow, 'art/icon.png': picture };
  const send = 'globalThis.wx.getOpenDataContext().postMessage({ command: "loadRes" });';
  const report = await verify(pack(project(t, files, send).dir, 'wechat'));
  assert.deepEqual([report.ok, report.warnings], [true, []]);
  assert.deepEqual(report.openData, { root: 'openDataContext', listens: true, messages: 1, drawn: true });
  // Opened by the game without them, it fails there as it would on a phone.
  const early = await verify(pack(project(t, files, send.replace('loadRes', 'open')).dir, 'wechat'));
  assert.equal(early.ok, false);
  assert.match(early.errors.join('\n'), /openDataContext\/index\.js:4/);
});

test('a program that fails is told of by its file and line, and the game may only show its canvas', async t => {
  const failing = program.replace("'open') return", "'open') return void 0;\n  return missing(message); return");
  const { dir } = project(t, { 'index.js': failing, 'art/icon.png': picture }, showing.replace('API', 'wx'));
  const report = await verify(pack(dir, 'wechat'));
  assert.equal(report.ok, false);
  assert.match(report.errors.join('\n'), /好友排行程序出错（openDataContext\/index\.js:7）：missing is not defined/);

  const reading = project(
    t,
    { 'index.js': program, 'art/icon.png': picture },
    "try { (globalThis as any).wx.getOpenDataContext().canvas.getContext('2d'); } catch (error) { console.error(String(error)); throw error; }"
  );
  const read = await verify(pack(reading.dir, 'wechat'));
  assert.equal(read.ok, false);
  assert.match(JSON.stringify([read.errors, read.gameErrors]), /不能对共享画布调用 getContext/);

  const copying = project(
    t,
    { 'index.js': program, 'art/icon.png': picture },
    "document.createElement('canvas').getContext('2d')!.drawImage((globalThis as any).wx.getOpenDataContext().canvas, 0, 0);"
  );
  const copied = await verify(pack(copying.dir, 'wechat'));
  assert.equal(copied.ok, false);
  assert.match(copied.errors.join('\n'), /共享画布只能画到屏幕上的画布/);
});

test('a package that names no program of its own, or one in a part that comes later, is blocked', async t => {
  const { dir } = project(t, { 'index.js': program, 'art/icon.png': picture });
  const entries = unzipSync(pack(dir, 'wechat'));
  const codes = files =>
    inspectWechatExport(zipSync(files, { level: 0 }), { delivery: true }).findings.filter(
      one => one.code === 'OPEN_DATA'
    );
  assert.deepEqual(codes(entries), []);
  const { 'openDataContext/index.js': index, ...headless } = entries;
  assert.match(codes(headless)[0].detail, /缺少 openDataContext\/index\.js/);
  assert.equal((await verify(zipSync(headless, { level: 0 }))).ok, false);
  const game = JSON.parse(text(entries, 'game.json'));
  const within = {
    ...entries,
    'game.json': strToU8(JSON.stringify({ ...game, openDataContext: 'subpackages/assets' }))
  };
  within['subpackages/assets/index.js'] = index;
  assert.match(codes(within)[0].detail, /放进了分包/);
  const outside = { ...entries, 'game.json': strToU8(JSON.stringify({ ...game, openDataContext: '../other' })) };
  assert.match(codes(outside)[0].detail, /不是包内目录/);
});

test('a game that shows a ranking without a program for it is told where to put one', async t => {
  const quiet = await prepareWechat({ ...options, projectDir: project(t).dir });
  assert.deepEqual(
    quiet.inspection.findings.filter(finding => finding.code === 'OPEN_DATA'),
    []
  );
  const asking = project(t, {}, '(globalThis as any).wx?.getOpenDataContext?.()?.postMessage({ command: "open" });');
  const { inspection } = await prepareWechat({ ...options, projectDir: asking.dir });
  const [finding] = inspection.findings.filter(one => one.code === 'OPEN_DATA');
  assert.equal(finding.severity, 'warning');
  assert.match(finding.fix, /minigame\/openDataContext\/，入口是 index\.js/);
  asking.put('minigame/openDataContext/index.js', 'wx.onMessage(() => {});\n');
  const answered = await prepareWechat({ ...options, projectDir: asking.dir });
  assert.deepEqual(
    answered.inspection.findings.filter(one => one.code === 'OPEN_DATA'),
    []
  );
  assert.equal(answered.report.openData.messages, 1);
});

test('a game of Wing, flat or in 3D, shows a ranking with the two files that an AI and the README are given', async t => {
  const packed = project(t).dir;
  // A Wing without a checkout beside it has them too.
  packEngineKnowledge(packed);
  for (const mode of ['2d', '3d']) {
    const { dir, put } = project(t);
    const guide = path.join(dir, 'guide');
    const { written } = writeEngineKnowledge(guide, { mode, root: mode === '3d' ? packed : undefined });
    const files = {
      'openDataContext/index.js': 'minigame/openDataContext/index.js',
      'shared-canvas.ts': 'src/shared-canvas.ts'
    };
    const index = fs.readFileSync(path.join(guide, 'README.md'), 'utf8');
    for (const [name, place] of Object.entries(files)) {
      assert.ok(written.includes('friends/' + name));
      assert.ok(index.includes(`\`friends/${name}\` to \`${place}\``), index);
      put(place, fs.readFileSync(path.join(guide, 'friends', name)));
    }
    assert.match(fs.readFileSync(path.join(dir, 'src/shared-canvas.ts'), 'utf8'), new RegExp(`from '@egret/${mode}'`));
    fs.rmSync(guide, { recursive: true });
    // The program of the README, in the language of the page that it stands on.
    for (const page of ['README.md', 'README.zh-CN.md']) {
      const code = /```ts\n([^`]*showSharedCanvas[^]*?)```/.exec(fs.readFileSync(path.join(wing, page), 'utf8'))[1];
      put('src/main.ts', mode === '3d' ? code.replaceAll('wingPlay', 'wingPlay3d') : code);
      put('wing.project.json', JSON.stringify({ id: 'test-ranking', title: 'Ranking', mode, aspect: '9:16' }));
      if (page === 'README.md') {
        const checked = await checkProjectEngineUse(dir);
        assert.deepEqual(checked, { checked: true, problems: [] });
      }
      for (const platform of platforms) {
        const report = await verify(pack(dir, platform), platform);
        assert.equal(report.ok, true, JSON.stringify(report.errors));
        assert.deepEqual(report.warnings, []);
        assert.deepEqual(report.openData, { root: 'openDataContext', listens: true, messages: 1, drawn: true });
      }
    }
  }
});

/** The files of a game's folder `minigame/`, each by its path there with its words. */
function beside(dir) {
  const home = path.join(dir, 'minigame');
  if (!fs.existsSync(home)) return {};
  const files = fs.readdirSync(home, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile());
  return Object.fromEntries(
    files
      .map(entry => path.join(entry.parentPath, entry.name))
      .map(file => [path.relative(home, file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')])
      .sort()
  );
}

test('a ranking that an AI adds to a game comes back from its workspace, and so does what it changes there', async t => {
  const { dir: target } = project(t);
  const ids = { previewId: 'studio-ranking', projectId: 'test-ranking' };
  const edit = async change => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-open-data-edit-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    await prepareStudioEdit({ dir, source: target, ...ids, request: 'A ranking of friends' });
    change(dir, path.join(dir, '.wing/studio/engine/friends'));
    return applyStudioEdit({ dir, target, ...ids }).changed.map(({ file }) => file);
  };
  const changed = await edit((dir, friends) => {
    fs.cpSync(path.join(friends, 'openDataContext'), path.join(dir, 'minigame/openDataContext'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/kit'));
    fs.copyFileSync(path.join(friends, 'shared-canvas.ts'), path.join(dir, 'src/kit/shared-canvas.ts'));
  });
  assert.deepEqual(changed.sort(), ['minigame/openDataContext/index.js', 'src/kit/shared-canvas.ts']);
  const [name] = Object.keys(beside(target));
  assert.equal(name, 'openDataContext/index.js');
  assert.equal(unzipSync(pack(target, 'wechat'))['openDataContext/index.js'].length > 0, true);
  await edit(dir => fs.appendFileSync(path.join(dir, 'minigame', name), '// Red, as the player asked.\n'));
  assert.match(beside(target)[name], /Red, as the player asked\.\n$/);
  await edit(dir => fs.rmSync(path.join(dir, 'minigame'), { recursive: true }));
  assert.deepEqual(beside(target), {});
});

test('a game that an AI makes anew has the program of the new game, or keeps its own', async t => {
  const { AgentOrchestrator } = await import('../server/agent-orchestrator.mjs');
  const wing = await startWing(t, null);
  const { dir: source, put } = project(t, { 'index.js': '// The first game.', 'part.js': '// Of the first game.' });
  put('wing.project.json', JSON.stringify({ id: 'ranked', title: 'Ranked', mode: '2d', width: 360, height: 640 }));
  const dir = path.join(wing.gamesRoot, 'ranked');
  fs.cpSync(source, dir, { recursive: true });
  const writer = new AgentOrchestrator({ memory: wing.app.memory, gamesRoot: wing.gamesRoot });
  const remake = async files => {
    const made = project(t, files, 'game.rect(0, 0, 10, 10, 0xffffff);').dir;
    const code = fs.readFileSync(path.join(made, 'src/main.ts'), 'utf8');
    const studio = { dir: made, studioId: 'studio-anew', rounds: 0, playtests: [] };
    writer.writeNewGame = async () => ({ spec: { code }, studio, engineUsed: 'fixture' });
    await writer.regenerateProject({ projectId: 'ranked', prompt: '重新生成' });
    assert.equal(fs.readFileSync(path.join(dir, 'src/main.ts'), 'utf8'), code);
    return beside(dir);
  };
  assert.deepEqual(await remake(), {
    'openDataContext/index.js': '// The first game.',
    'openDataContext/part.js': '// Of the first game.'
  });
  assert.deepEqual(await remake({ 'index.js': '// The new game.' }), {
    'openDataContext/index.js': '// The new game.'
  });
});
