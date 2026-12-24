// SPDX-License-Identifier: Apache-2.0
// The program that draws the ranking of friends of WeChat, on its way from an Egret 5 project into the project that
// `egret-migrate rewrite` begins: where it is looked for, how it is taken, and the simple one that stands in for it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { beginRewrite } from '../../tools/egret-migrate/rewrite/project.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT;
const compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' };
const tool = fileURLToPath(new URL('../../tools/egret-migrate/', import.meta.url));
const simple = fs.readFileSync(path.join(tool, 'rewrite/template-friends/minigame/openDataContext/index.js'), 'utf8');

const folders = [];
after(() => folders.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));
function put(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content));
  }
}

const shows = `declare const platform: any;
class Main extends egret.Sprite {
  open(): void {
    this.addChild(platform.openDataContext.createDisplayObject(null, 720, 1280));
    platform.openDataContext.postMessage({ command: 'open' });
  }
}
`;
const stall = {
  'egretProperties.json': { engineVersion: '5.4.1', modules: [{ name: 'egret' }] },
  'tsconfig.json': { compilerOptions: { target: 'es5', outDir: 'bin-debug' }, include: ['src', 'libs'] },
  'index.html':
    '<!DOCTYPE html><html><head><title>Lantern Stall</title></head><body><div class="egret-player" data-entry-class="Main" data-content-width="720" data-content-height="1280" data-scale-mode="fixedWidth"></div></body></html>',
  'libs/modules/egret/egret.js': 'egret.Capabilities.engineVersion = "5.4.1";',
  'libs/modules/egret/egret.d.ts': 'declare namespace egret { class Sprite { addChild(one: any): any; } }',
  'src/Main.ts': shows,
  'resource/default.res.json': { groups: [], resources: [] }
};
const unit = {
  ...{ id: 'src/Main.ts', kind: 'entry', class: 'Main', file: 'src/Main.ts', line: 1, lines: 10 },
  ...{ extends: ['egret.Sprite'], skins: [], inner: [], words: ['Lantern'], rest: [], does: [] }
};
const ledger = {
  ...{ units: [unit], page: { 'content-width': '720', 'content-height': '1280' } },
  ...{ missing: [], play: null, skins: [] }
};
/** A folder of games: the stall, whatever else is given beside it, and what a study of the stall says. */
function shelf(beside = {}, more = {}) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'egret5-ranking-'));
  folders.push(dir);
  put(path.join(dir, 'games/stall'), { ...stall, ...more });
  put(path.join(dir, 'games'), beside);
  put(path.join(dir, 'study'), { 'ledger.json': ledger });
  return dir;
}
async function begin(dir, options = {}) {
  const out = path.join(dir, `new-${folders.length}-${fs.readdirSync(dir).length}`),
    report = await beginRewrite({
      ...{ source: path.join(dir, 'games/stall'), study: path.join(dir, 'study'), out },
      ...{ typescript: compiler, engineVersion: '7.5.0', ...options }
    }),
    ranking = path.join(out, 'minigame/openDataContext');
  return {
    ...{ out, report, note: report.problems.filter(text => /openDataContext/.test(text)) },
    read: name => fs.readFileSync(path.join(ranking, name)),
    names: fs.existsSync(ranking)
      ? fs
          .readdirSync(ranking, { recursive: true, withFileTypes: true })
          .filter(entry => entry.isFile())
          .map(entry => path.relative(ranking, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
          .sort()
      : []
  };
}

// No line end at its end, a carriage return and a byte order mark: a rule for the text of this repository would change it.
const program = Buffer.from(
  "\uFEFFconst icon = wx.createImage();\r\nicon.src = 'openDataContext/art/icon.png';\nwx.onMessage(() => {});"
);
const icon = Buffer.from([1, 2, 3, 250]);

test('the program of the project for WeChat beside the game comes along as it is', compiles, async () => {
  const dir = shelf(
    {
      'stall_wxgame/game.json': { deviceOrientation: 'portrait', openDataContext: 'openDataContext' },
      'stall_wxgame/openDataContext/index.js': program,
      'stall_wxgame/openDataContext/art/icon.png': icon,
      'stall_wxgame/openDataContext/.DS_Store': 'left by a file browser',
      // Of a game whose project is gone, and of another game that is here.
      'older_wxgame/openDataContext/index.js': '// older',
      'lamp/egretProperties.json': {},
      'lamp_wxgame/openDataContext/index.js': '// of the lamp',
      // One without the file that the platform starts is none.
      'empty_wxgame/openDataContext/readme.txt': 'nothing'
    },
    { 'wxgame/openDataContext/index.js': '// within' }
  );
  const { names, read, note, out } = await begin(dir);
  assert.deepEqual(names, ['art/icon.png', 'index.js']);
  assert.deepEqual(read('index.js'), program);
  assert.deepEqual(read('art/icon.png'), icon);
  assert.equal(note.length, 1);
  assert.match(note[0], /from `stall_wxgame\/openDataContext` to `minigame\/openDataContext`/);
  assert.match(
    note[0],
    /Others were left where they are: `stall\/wxgame\/openDataContext`, `older_wxgame\/openDataContext`\. .*`--open-data-context <folder>`/
  );
  assert.doesNotMatch(note[0], /lamp|empty_|did not come along/);
  assert.ok(fs.readFileSync(path.join(out, 'design.md'), 'utf8').includes(note[0]));
  // No source of the game speaks of it: it is not converted, and it is not checked as one.
  assert.equal(fs.existsSync(path.join(out, 'src/openDataContext')), false);

  // Any of them, by its own folder or by that of its mini game.
  for (const folder of ['older_wxgame', 'older_wxgame/openDataContext']) {
    const other = await begin(dir, { 'open-data-context': path.join(dir, 'games', folder) });
    assert.equal(other.read('index.js').toString(), '// older');
    assert.match(other.note[0], /from `older_wxgame\/openDataContext`/);
    assert.doesNotMatch(other.note[0], /Others were left/);
  }
  await assert.rejects(begin(dir, { 'open-data-context': path.join(dir, 'games/empty_wxgame') }), {
    code: 'REWRITE_INPUT',
    message: /with its index\.js/
  });
});

test(
  'of two programs the one for WeChat comes along, and a folder is known by any spelling or link',
  compiles,
  async () => {
    const both = shelf({
      'stall_ttgame/openDataContext/index.js': 'tt.onMessage(() => {});',
      'stall_wxgame/openDataContext/index.js': program
    });
    const wechat = await begin(both);
    // Wing packs a program for WeChat for Douyin too, and not the other way round.
    assert.deepEqual(wechat.read('index.js'), program);
    assert.match(
      wechat.note[0],
      /from `stall_wxgame\/.* Others were left where they are: `stall_ttgame\/openDataContext`/
    );

    // Where a system reads names in large and small letters alike, `STALL` is the folder that stands there.
    const spelled = shelf({ 'STALL_WXGAME/openDataContext/index.js': program }),
      isAlike = fs.existsSync(path.join(spelled, 'games/STALL')),
      found = await begin(spelled);
    assert.deepEqual(found.read('index.js'), program);
    assert.equal(/goes by another name/.test(found.note[0]), !isAlike);

    const linked = shelf({ 'elsewhere/openDataContext/index.js': program });
    fs.symlinkSync(path.join(linked, 'games/elsewhere'), path.join(linked, 'games/stall_wxgame'), 'junction');
    assert.match((await begin(linked)).note[0], /from `stall_wxgame\/openDataContext`/);

    // One of a project that is gone may be of another game.
    const stranger = shelf({ 'older_wxgame/openDataContext/index.js': program });
    assert.match((await begin(stranger)).note[0], /from `older_wxgame\/.*goes by another name than this one/);
    assert.match((await begin(stranger, { language: 'zh-CN' })).note[0], /名字对不上，请核对它是不是这款游戏的/);
    assert.doesNotMatch(wechat.note[0], /another name/);
  }
);

test(
  'a program within the project, under a name of its own, brings the pictures it names elsewhere',
  compiles,
  async () => {
    const code = [
      "const pictures = ['src/ranking/panel.png', './resource/star.png', '/resource/moon.jpg', 'resource/lost.png'];",
      "const own = 'art/dot.png', far = 'https://example.com/face.png', made = `resource/${own}.png`;",
      'wx.onMessage(() => pictures);'
    ].join('\n');
    const { names, read, note, report } = await begin(
      shelf(
        {},
        {
          'wechat/game.json': { openDataContext: 'src/ranking/' },
          'wechat/src/ranking/index.js': code,
          'wechat/src/ranking/panel.png': icon,
          'wechat/src/ranking/art/dot.png': icon,
          'wechat/resource/star.png': icon,
          'resource/moon.jpg': icon
        }
      )
    );
    // Wing puts a picture that the program names by its path in this folder at that path of the package.
    assert.deepEqual(names, [
      ...['art/dot.png', 'index.js', 'panel.png', 'resource/moon.jpg', 'resource/star.png', 'src/ranking/panel.png']
    ]);
    assert.equal(read('index.js').toString(), code);
    assert.match(note[0], /from `stall\/wechat\/src\/ranking` to/);
    assert.match(
      note[0],
      /came along in it: `src\/ranking\/panel\.png`, `resource\/star\.png`, `resource\/moon\.jpg`\./
    );
    assert.match(note[0], /that the original does not have: `resource\/lost\.png`\./);
    assert.equal(report.problems.filter(text => /name files beside/.test(text)).length, 0);
  }
);

test(
  'a game without the program begins with a simple one, and one that shows no ranking with none',
  compiles,
  async () => {
    const { names, read, note } = await begin(shelf());
    assert.deepEqual(names, ['index.js']);
    assert.equal(read('index.js').toString(), simple);
    assert.match(note[0], /No program that draws it was found.*`score`.*`--open-data-context <folder>`/);
    const chinese = await begin(shelf(), { language: 'zh-CN' });
    assert.match(chinese.note[0], /没有找到画排行的程序.*`--open-data-context <目录>`/);

    const quiet = { 'src/Main.ts': 'class Main extends egret.Sprite { }\n' },
      beside = { 'stall_wxgame/openDataContext/index.js': program };
    const none = await begin(shelf(beside, quiet));
    assert.deepEqual([none.names, none.note.length], [[], 1]);
    assert.match(none.note[0], /`stall_wxgame\/openDataContext`, and no source of the game shows one.*`--open-data-/);
    assert.equal(fs.existsSync(path.join(none.out, 'minigame')), false);
    // That of a game whose project is gone is not said to be of this one.
    const stranger = await begin(shelf({ 'older_wxgame/openDataContext/index.js': program }, quiet));
    assert.deepEqual([stranger.names, stranger.note], [[], []]);
    // Who names the folder says that the game has a ranking.
    const dir = shelf(beside, quiet);
    const named = await begin(dir, { 'open-data-context': path.join(dir, 'games/stall_wxgame/openDataContext') });
    assert.deepEqual(named.read('index.js'), program);
    assert.ok(fs.existsSync(path.join(named.out, 'src/kit/shared-canvas.ts')));
    assert.match(named.note[0], /on a canvas of its own: `showSharedCanvas`/);
  }
);

test('a program that loads its pictures when it is told to is told so by the new game', compiles, async () => {
  // The one of Egret 5's template draws nothing before that.
  const asked = "wx.onMessage(data => { if (data.command == 'loadRes') preloadAssets(); });\n",
    mainOf = async code => {
      const { note, out } = await begin(shelf({ 'stall_wxgame/openDataContext/index.js': code }));
      return { note: note[0], main: fs.readFileSync(path.join(out, 'src/main.ts'), 'utf8') };
    };
  const told = await mainOf(asked);
  assert.match(told.main, /^import \{ drawSharedCanvas, postToSharedCanvas \} from '\.\/kit\/shared-canvas\.ts';$/m);
  // Before any screen, for the first one may show the ranking.
  assert.match(told.main, /^\/\/ .+\npostToSharedCanvas\(\{ command: 'loadRes' \}\);\nawait wingPlay\(\{$/m);
  assert.match(told.note, /at `\{ command: 'loadRes' \}`, which `src\/main\.ts` sends/);
  const other = await mainOf(program);
  assert.match(other.main, /^import \{ drawSharedCanvas \} from/m);
  assert.doesNotMatch(other.main + other.note, /loadRes|postToSharedCanvas/);
});

test('the command takes the folder', compiles, () => {
  const dir = shelf({ 'older_wxgame/openDataContext/index.js': program }),
    out = path.join(dir, 'new');
  const { status, stderr } = spawnSync(
    process.execPath,
    [
      ...[path.join(tool, 'bin.mjs'), 'rewrite', '--source', path.join(dir, 'games/stall')],
      ...['--study', path.join(dir, 'study'), '--out', out, '--typescript', compiler],
      ...['--open-data-context', path.join(dir, 'games/older_wxgame')]
    ],
    { encoding: 'utf8' }
  );
  assert.equal(status, 0, stderr);
  assert.deepEqual(fs.readFileSync(path.join(out, 'minigame/openDataContext/index.js')), program);
});

/** Runs the simple program on a platform that has a canvas, faces and friends of its own, and tells what it draws. */
function run(host, { width = 600, height = 480 } = {}) {
  let drawn = [];
  const heard = [],
    frames = [],
    asked = [],
    pen = new Proxy(
      { scaled: 1, measureText: text => ({ width: Array.from(text).length * 20 }) },
      {
        get(held, name) {
          if (name in held) return held[name];
          return (...given) => {
            if (name === 'clearRect') drawn = [];
            if (name === 'scale') held.scaled = given[0];
            if (name === 'fillText') drawn.push(given[0]);
            if (name === 'drawImage') drawn.push(`<${given[0].src}>`);
          };
        }
      }
    ),
    canvas = { width, height, getContext: () => pen },
    calls = {
      onMessage: handler => heard.push(handler),
      createImage: () => ({
        set src(url) {
          this.url = url;
          setTimeout(() => this.onload());
        },
        get src() {
          return this.url;
        }
      }),
      ...host.calls(given => asked.push(given), canvas)
    };
  vm.runInNewContext(simple, {
    [host.name]: calls,
    ...(host.name === 'wx' ? { sharedCanvas: canvas } : {}),
    requestAnimationFrame: handler => frames.push(handler)
  });
  return {
    ...{ canvas, asked, frames, pen },
    drawn: () => drawn,
    send: message => heard.forEach(handler => handler(message))
  };
}
const wechat = { name: 'wx', calls: ask => ({ getFriendCloudStorage: ask }) };
const kept = (nickname, value, avatarUrl = '') => ({ nickname, avatarUrl, KVDataList: [{ key: 'score', value }] });
const friends = [
  kept('Ann', '12', 'ann.png'),
  kept('Bo with a very long name that no row can hold at all', '{"wxgame":{"score":300,"update_time":1}}'),
  kept('Cy', '70'),
  { nickname: 'Never played', avatarUrl: '', KVDataList: [] },
  kept('Di', '9'),
  kept('Ed', 'not a number')
];

test('the simple program lists friends, the best first, and turns the page', async () => {
  const { send, asked, drawn, frames } = run(wechat);
  assert.deepEqual(drawn(), []);
  send({ command: 'open' });
  assert.deepEqual(drawn(), ['好友排行', '正在读取…']);
  assert.deepEqual([...asked[0].keyList], ['score']);
  asked[0].success({ data: friends });
  assert.deepEqual(drawn(), ['好友排行', '1', '300', 'Bo with a very…', '2', '70', 'Cy', '3', '12', 'Ann', '1 / 2']);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(frames.length, 1);
  frames[0]();
  assert.ok(drawn().includes('<ann.png>'));
  send({ command: 'next' });
  assert.deepEqual(drawn(), ['好友排行', '4', '9', 'Di', '2 / 2']);
  send({ command: 'next' });
  assert.deepEqual(drawn().at(-1), '2 / 2');
  send({ command: 'previous' });
  assert.equal(drawn().at(-1), '1 / 2');
  send({ command: 'something else' });
  send(undefined);
  assert.equal(drawn().at(-1), '1 / 2');
  send({ command: 'close' });
  assert.deepEqual(drawn(), []);
});

test('the simple program draws for the size that the canvas has at each message, and keeps its page', () => {
  const { send, asked, drawn, canvas, pen } = run(wechat);
  send({ command: 'open' });
  asked[0].success({ data: friends });
  send({ command: 'next' });
  assert.equal(pen.scaled, 1);
  Object.assign(canvas, { width: 1200, height: 960 });
  send({ command: 'open' });
  assert.deepEqual(drawn(), ['好友排行', '4', '9', 'Di', '2 / 2']);
  assert.equal(pen.scaled, 2);
  // Higher, with room for all of them.
  Object.assign(canvas, { width: 600, height: 900 });
  send({ command: 'open' });
  assert.equal(
    drawn()
      .filter(text => /^\d$/.test(text))
      .join(''),
    '12349'
  );
  assert.equal(drawn().at(-1), 'Di');
  Object.assign(canvas, { width: 0, height: 0 });
  send({ command: 'open' });
  assert.deepEqual(drawn(), []);
});

test('the simple program says what there is instead of a list, and lists another score', () => {
  const { send, asked, drawn } = run(wechat);
  send({ command: 'open', key: 'stars', title: 'Stars' });
  assert.deepEqual([...asked[0].keyList], ['stars']);
  asked[0].fail();
  assert.deepEqual(drawn(), ['Stars', '没有读到好友的成绩']);
  send({ command: 'open', key: 'stars', title: 'Stars' });
  asked[1].success({ data: friends });
  assert.deepEqual(drawn(), ['Stars', '还没有好友的成绩']);
  // What comes for a ranking that has been left is not drawn.
  send({ command: 'open' });
  asked[1].success({ data: [] });
  assert.deepEqual(drawn(), ['好友排行', '正在读取…']);
  send({ command: 'close' });
  asked[2].success({ data: friends });
  assert.deepEqual(drawn(), []);
});

test('the simple program asks Douyin for the same, and says so where a platform has no friends', () => {
  const calls = (ask, canvas) => ({ getSharedCanvas: () => canvas, getCloudStorageByRelation: ask });
  const { send, asked, drawn } = run({ name: 'tt', calls });
  send({ command: 'open' });
  assert.equal(asked[0].type, 'friend');
  asked[0].success({ data: friends.slice(0, 1) });
  assert.deepEqual(drawn(), ['好友排行', '1', '12', 'Ann']);
  const none = run({ name: 'tt', calls: (_, canvas) => ({ getSharedCanvas: () => canvas }) });
  none.send({ command: 'open' });
  assert.deepEqual(none.drawn(), ['好友排行', '没有读到好友的成绩']);
});
