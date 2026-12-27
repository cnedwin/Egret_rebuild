// SPDX-License-Identifier: Apache-2.0
// The parts of `egret-migrate compare` that run without a browser: how pictures are judged, what the pages are served,
// and the clock that both pages run by, here in a page made of small stand-ins.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { PNG } from 'pngjs';
import {
  comparePictures,
  conclude,
  consoleTrouble,
  errorKey,
  firstDifference,
  judgePictures,
  markUnsteady,
  verdict
} from '../../tools/egret-migrate/compare-judge.mjs';
import { controlPage, findTargets, stageState } from '../../tools/egret-migrate/compare-page.mjs';
import { reportPage } from '../../tools/egret-migrate/compare-report.mjs';
import {
  comparePort,
  createFileNames,
  openBrowser,
  openSide,
  playerOf,
  serve
} from '../../tools/egret-migrate/compare.mjs';
import { playSides } from '../../tools/egret-migrate/rewrite/review.mjs';

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-compare-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Writes a picture of vertical stripes. Each change adds to one colour value of the pixels in a box. */
function paint(file, width, height, ...changes) {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) png.data.set([(i / 4) % 200, 90, 0, 255], i);
  for (const [left, top, wide, high, channel, by] of changes)
    for (let y = top; y < top + high; y++)
      for (let x = left; x < left + wide; x++) png.data[(y * width + x) * 4 + channel] += by;
  fs.writeFileSync(file, PNG.sync.write(png));
  return file;
}

test('pictures are the same up to rounding, close with a few pixels off, and different beyond that', t => {
  const dir = folder(t),
    diff = path.join(dir, 'diff.png');
  const judge = (width, height, ...changes) => {
    const first = paint(path.join(dir, 'first.png'), 400, 400),
      found = comparePictures(first, paint(path.join(dir, 'other.png'), width, height, ...changes), diff);
    // What the classic renderer showed in place of Egret 7 does not count, unless the player saw something else.
    const status = verdict(found);
    assert.equal(verdict(found, true), status === 'different' ? 'different' : 'covered');
    return { ...found, status };
  };
  const same = { largest: 0, beyondRounding: 0, visible: 0, crowded: 0, status: 'same' };
  assert.deepEqual(judge(400, 400), same);
  assert.deepEqual(judge(400, 400, [5, 5, 1, 1, 1, 4]), { ...same, largest: 4 });
  assert.equal(fs.existsSync(diff), false);
  assert.deepEqual(judge(400, 400, [7, 9, 4, 4, 1, 60], [11, 30, 1, 1, 2, 5]), {
    ...{ largest: 60, beyondRounding: 0.000106, visible: 0.0001, crowded: 16 },
    box: { left: 7, top: 9, right: 12, bottom: 31 },
    status: 'close'
  });
  const marked = PNG.sync.read(fs.readFileSync(diff)).data;
  assert.deepEqual([...marked.subarray((9 * 400 + 7) * 4, (9 * 400 + 7) * 4 + 3)], [255, 160, 0]);
  // As many pixels say little where they lie apart, and a lot side by side: a small icon that is missing.
  const apart = Array.from({ length: 7 }, (_, i) => [i * 50, i * 50, 7, 1, 1, 60]);
  assert.equal(judge(400, 400, ...apart).status, 'close');
  const icon = judge(400, 400, [13, 13, 7, 7, 1, 60]);
  assert.deepEqual([icon.status, icon.visible, icon.crowded], ['different', 0.000306, 49]);
  // A thin veil over the whole picture can be seen although no pixel is far off.
  assert.equal(judge(400, 400, [0, 0, 400, 400, 1, 6]).status, 'different');
  assert.equal(judge(400, 399).status, 'different');
  // One colour all over says that a game did not start.
  const plain = path.join(dir, 'plain.png'),
    striped = paint(path.join(dir, 'striped.png'), 4, 4),
    png = new PNG({ width: 4, height: 4 });
  png.data.fill(255);
  fs.writeFileSync(plain, PNG.sync.write(png));
  assert.deepEqual(
    [
      [plain, plain],
      [plain, striped],
      [striped, plain],
      [striped, striped]
    ].map(files => comparePictures(...files).flat),
    ['both', 'old', 'new', undefined]
  );
});

/** What a side of a comparison saw. The pictures are files, all the same unless `changes` says otherwise. */
function side(dir, name, { labels = ['title'], changes = {}, ...more } = {}) {
  const pictures = labels.map(label => {
    const file = path.join(dir, `${name}-${label}.png`);
    return [label, paint(file, 80, 80, ...(changes[label] ?? []))];
  });
  return {
    ...{ pictures: new Map(pictures), covered: new Set(), blank: new Set(), states: new Map(), errors: new Map() },
    ...{ sounds: [], failures: [], egret: '5.4.1' },
    ...{ renderer: { state: 'running', frames: 100, covered: 0, reasons: {}, rests: 0, errors: 0 } },
    ...more
  };
}

/** What comes of two sides, and of a second run of the old one if there was one. */
function weigh(dir, one, other, { third, ...more } = {}) {
  const classic = side(dir, 'old', one),
    seven = side(dir, 'new', other),
    pictures = judgePictures(classic, seven, name => path.join(dir, `diff-${name}.png`)),
    found = { classic, seven, pictures, tour: null, against: 'build', changed: { project: [], port: [] }, ...more };
  if (third) {
    found.again = side(dir, 'again', third);
    markUnsteady(pictures, classic, seven, found.again);
  }
  return { ...conclude(found), pictures };
}

test('a comparison ends as the same only when all of it was seen and nothing differs', t => {
  const dir = folder(t),
    says = (found, status, ...words) => {
      assert.equal(found.status, status, JSON.stringify(found, null, 1));
      for (const word of words) assert.match(found.notes.join('\n'), word);
      if (words.length === 0) assert.deepEqual(found.notes, []);
    };
  const compare = (...args) => weigh(dir, ...args);
  says(compare(), 'same');
  says(compare({}, { changes: { title: [[5, 5, 3, 1, 1, 40]] } }), 'close');
  says(compare({}, { changes: { title: [[5, 5, 20, 20, 1, 40]] } }), 'different');
  // The old side is the port itself where no build of the original is at hand.
  says(compare({}, {}, { against: 'port' }), 'same', /own renderer.*--old/);
  says(compare({ labels: [] }, { labels: [] }), 'incomplete', /No picture was taken/);
  // What only one side showed or reported is a difference, whichever side that is.
  says(compare({}, { labels: ['title', 'alert'] }), 'different', /Only the new side.*: alert/);
  says(compare({ labels: ['title', 'alert'] }, {}), 'different', /Only the old side.*: alert/);
  const coins = value => ({ states: new Map([['coins', value]]) });
  assert.deepEqual(compare(coins(260), coins(260)).states, {
    ...{ compared: 1, different: [], unsteady: [], values: { coins: 260 } }
  });
  assert.deepEqual(compare(coins(NaN), coins(Infinity)).states.different, [
    { name: 'coins', old: 'NaN', new: 'Infinity' }
  ]);
  const extra = compare({}, coins(3));
  says(extra, 'different');
  assert.deepEqual(extra.states.different, [{ name: 'coins', missing: 'old', old: null, new: 3 }]);
  says(compare({ sounds: [[1, 'a.mp3']] }, {}), 'different');
  // A side that stopped, or a port of an older project, leaves everything open.
  says(compare({}, { failures: ['play: gone'] }), 'incomplete');
  says(compare({}, {}, { changed: { project: ['src'], port: [] } }), 'incomplete', /changed after this port \(src\)/);
  says(compare({}, {}, { changed: { project: [], port: ['js/a.js'] } }), 'same', /Edited after the port/);
  says(compare({ egret: '5.2.33' }, {}), 'same', /Egret 5\.2\.33, and the port on the modules of 5\.4\.1/);
});

test('a comparison says when it saw nothing of the game, or not all of it', t => {
  const dir = folder(t),
    says = (found, status, ...words) => {
      assert.equal(found.status, status, JSON.stringify(found, null, 1));
      for (const word of words) assert.match(found.notes.join('\n'), word);
    };
  const compare = (...args) => weigh(dir, ...args),
    empty = { blank: new Set(['title']) };
  says(compare(empty, empty), 'incomplete', /on either side/);
  says(compare(empty, {}), 'incomplete', /The old side shows nothing.*--old runs by itself/);
  // A port that shows nothing where the original does is not left open.
  says(compare({}, { ...empty, changes: { title: [[0, 0, 80, 80, 1, 60]] } }), 'different');
  const shown = renderer => ({ renderer: { frames: 0, covered: 0, reasons: {}, ...renderer } });
  says(compare({}, shown({ covered: 30 })), 'incomplete', /drew no frame/);
  says(
    compare(
      {},
      { ...shown({ frames: 90, covered: 30, reasons: { slow: 20, failed: 10 } }), covered: new Set(['title']) }
    ),
    'incomplete',
    /showed 30 frames.*\(slow: 20, failed: 10\)\. 1 pictures/
  );
  says(compare({}, shown({ frames: 90, covered: 3, reasons: { loading: 3 } })), 'same', /loading: 3/);
  // The tour got nowhere, or not to its end.
  const turns = (count, kind) => ({ tour: { turns: 4, done: Array.from({ length: count }, () => ({ kind })) } });
  says(compare({}, {}, turns(4, 'tap')), 'same');
  says(compare({}, {}, turns(4, 'wait')), 'incomplete', /Nothing on the stage could be pressed/);
  says(compare({}, {}, turns(2, 'tap')), 'incomplete', /after 2 of 4 turns/);
  // A game that stands still looks the same on both sides, whatever the script does.
  const labels = Array.from({ length: 9 }, (_, i) => 'p' + i),
    changes = { p0: [[0, 0, 40, 40, 1, 50]] };
  says(compare({ labels, changes }, { labels, changes }), 'same', /8 pictures in a row are the same, from p1 to p8/);
});

test('what two runs of the old side disagree on says nothing, and what they agree on still does', t => {
  const dir = folder(t),
    clock = by => [0, 0, 24, 24, 1, by],
    logo = [56, 56, 16, 16, 2, 80];
  const compare = (first, other, second, more) =>
    weigh(
      dir,
      { changes: { title: first }, ...more?.old },
      { changes: { title: other }, ...more?.new },
      { third: { changes: { title: second }, ...more?.again } }
    );
  const moved = compare([clock(20)], [clock(60)], [clock(90)]);
  assert.deepEqual(
    [moved.status, moved.pictures[0].status, moved.pictures[0].elsewhere],
    [...['incomplete', 'unsteady', undefined]]
  );
  assert.match(moved.notes.join('\n'), /Two runs of the old side already differ in pictures \(title\)/);
  // The clock differs each time. The logo is on both runs of the original, and only there.
  const lost = compare([clock(20), logo], [clock(60)], [clock(90), logo]);
  assert.equal(lost.pictures[0].status, 'unsteady');
  assert.deepEqual(lost.pictures[0].elsewhere, { left: 56, top: 56, right: 72, bottom: 72 });
  assert.match(lost.notes.join('\n'), /Look at title first/);
  // Where both runs agree, the difference is the port's.
  assert.equal(compare([clock(20)], [clock(60)], [clock(20)]).status, 'different');
  const states = value => ({ states: new Map([['time', value]]) }),
    sounds = (...names) => ({ sounds: names.map(name => [0, name]) });
  const steady = [[], [], []];
  assert.equal(compare(...steady, { old: states(1), new: states(2), again: states(3) }).status, 'incomplete');
  assert.equal(compare(...steady, { old: states(1), new: states(2), again: states(1) }).status, 'different');
  const log = compare(...steady, { old: sounds('a', 'b'), new: sounds('a', 'c'), again: sounds('a', 'd') });
  assert.deepEqual([log.status, log.sounds], ['incomplete', { difference: null, unsteady: true }]);
  assert.equal(
    compare(...steady, { old: sounds('a', 'b'), new: sounds('c'), again: sounds('a', 'd') }).status,
    'different'
  );
  // A second run that stopped early cannot excuse anything.
  const stopped = compare(...steady, { old: states(1), new: states(2), again: { failures: ['gone'] } });
  assert.equal(stopped.status, 'different');
  assert.match(stopped.notes.join('\n'), /second run of the old side stopped/);
});

test('an error is known by what it says, and none is lost behind a long row of others', t => {
  const at = line =>
    `TypeError: login is not a function\n    at HomeScene.enter (http://a/bin-debug/HomeScene.js:${line}:127)`;
  assert.equal(errorKey('exception', at(174)), errorKey('exception', at(179)));
  assert.notEqual(errorKey('exception', at(174)), errorKey('error', at(174)));
  const log = (...lines) => ({ errors: new Map(lines.map(text => [errorKey('error', text), 'error: ' + text])) }),
    many = Array.from({ length: 45 }, (_, i) => `retry ${i}`),
    found = weigh(folder(t), log(...many), log(...many, at(1)));
  assert.equal(found.status, 'different');
  assert.equal(found.errors.new.length, 1);
  assert.equal(found.errors.old.length, 45);
});

test('each name gets a file of its own, and a name that comes twice keeps both pictures', () => {
  const fileOf = createFileNames();
  assert.deepEqual(['coins +1', 'coins -1', 'coins 1', 'Coins 1', 'coins +1', '金币'].map(fileOf), [
    ...['coins_1', 'coins_-1', 'coins_1-2', 'Coins_1-3', 'coins_1', '金币']
  ]);
  assert.notEqual(fileOf('x'.repeat(70) + 'a'), fileOf('x'.repeat(70) + 'b'));
});

test('a call that begins before the last one has ended is refused, and says why', async () => {
  const seen = [],
    waits = () => new Promise(resolve => setImmediate(resolve)),
    given = { name: 'old', page: {}, failures: [], step: async n => (seen.push(n), waits()), shot: waits },
    player = playerOf(given);
  await player.step(1);
  player.step(2);
  await assert.rejects(player.shot('early'), /shot began before step had ended.*`await`/);
  await waits();
  await player.step(3);
  await player.part('lobby', async () => {
    await player.step(4);
    throw new Error('no such button');
  });
  assert.deepEqual([seen, given.failures], [[1, 2, 3, 4], ['lobby: no such button']]);
});

test('the report shows each picture that was taken, and the values', () => {
  const picture = { name: 'a <b>', file: 'a_b', status: 'same', largest: 0 },
    html = reportPage({
      ...{ status: 'different', against: 'port', classicEngine: '5.4.1', engine: '7.6.0', view: '80x80@1' },
      pictures: { list: [picture, { ...picture, name: 'alert', file: 'alert', status: 'different', missing: 'old' }] },
      states: { different: [{ name: 'coins', old: 1, new: 2 }], values: { coins: 1, lives: 3 } },
      ...{ sounds: { difference: null }, errors: { new: ['error: x'] }, notes: [], failures: { old: [], new: [] } }
    });
  assert.deepEqual(
    [...html.matchAll(/src="([^"]+)"/g)].map(([, src]) => src),
    ['new-alert.png', 'old-a_b.png', 'new-a_b.png']
  );
  assert.match(html, /a &#60;b&#62;/);
  assert.match(html, /<th>coins<\/th><td>1<\/td><td>2<\/td>.*<th>lives<\/th><td>3<\/td><td>the same<\/td>/s);
});

test('two logs of sounds are compared in order', () => {
  const played = [
    [100, 'a.mp3', false, 1],
    [250, 'b.mp3', true, 0.5]
  ];
  assert.equal(firstDifference(played, structuredClone(played)), null);
  assert.deepEqual(firstDifference(played, played.slice(0, 1)), { at: 1, old: [played[1]], new: [] });
  assert.equal(firstDifference(played, [played[0], [250, 'b.mp3', true, 0.4]]).at, 1);
});

test('messages of a console count when they are about the game, and read the same on both sides', () => {
  const stall = 'GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels';
  assert.equal(consoleTrouble('warning', `[.WebGL-0x10400c1c600]${stall}`), null);
  assert.equal(consoleTrouble('error', 'Failed to load resource: the server responded with a status of 404'), null);
  assert.equal(consoleTrouble('log', 'Error: 3 coins are missing'), null);
  const large =
    '[egret7] The canvas of 3200 x 5900 pixels is larger than Egret 7 draws, so the classic renderer goes on.';
  assert.equal(consoleTrouble('warning', large), null);
  const old = '[egret7] The classic renderer goes on: this browser or this egret.web.js is too old for Egret 7.';
  assert.deepEqual(consoleTrouble('warning', old), ['warning', old]);
  assert.deepEqual(consoleTrouble('error', '[.WebGL-0x2914003DF200] GL_INVALID_OPERATION: No texture'), [
    'error',
    '[WebGL] GL_INVALID_OPERATION: No texture'
  ]);
  const thrown = 'TypeError: this.panel is null\n    at Main.open (Main.js:12:5)';
  assert.deepEqual(consoleTrouble('log', thrown), ['logged exception', thrown]);
});

test('both pages get the same files, and only the side with Egret 7 gets its renderer', async t => {
  const dir = folder(t),
    root = path.join(dir, 'web');
  fs.mkdirSync(path.join(root, 'js'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(root, 'index.html'), '<title>game</title>');
  fs.writeFileSync(path.join(root, 'ton 1.mp3'), '0123456789');
  fs.writeFileSync(path.join(root, 'empty.json'), '');
  fs.writeFileSync(path.join(root, '50%.png'), 'half');
  fs.writeFileSync(path.join(root, 'js/egret7-classic.js'), '// renderer');
  fs.writeFileSync(
    path.join(root, 'js/egret7-engine.js'),
    'const at = globalThis.performance.now(); mine.setTimeout();'
  );
  const [classic, seven] = await Promise.all([serve(root, true), serve(root, false)]);
  t.after(() => (classic.close(), seven.close()));
  const get = (side, key, range) => fetch(side.url + key, { headers: range ? { range } : {} });
  assert.equal(await (await get(classic, '')).text(), '<title>game</title>');
  assert.equal(await (await get(classic, 'js/egret7-classic.js?v=1')).text(), '');
  assert.equal(await (await get(seven, 'js/egret7-classic.js')).text(), '// renderer');
  // The graphics device works in real time.
  const engine = await (await get(seven, 'js/egret7-engine.js')).text();
  assert.match(engine, /const at = __real\.performance\.now\(\); mine\.setTimeout\(\);$/);
  // A browser knows how long a sound is only when it knows how large the file is.
  const whole = await get(classic, 'ton%201.mp3');
  assert.deepEqual(
    ['content-type', 'content-length', 'accept-ranges'].map(name => whole.headers.get(name)),
    ['audio/mpeg', '10', 'bytes']
  );
  const part = await get(classic, 'ton%201.mp3', 'bytes=4-');
  assert.deepEqual(
    [part.status, part.headers.get('content-range'), await part.text()],
    [206, 'bytes 4-9/10', '456789']
  );
  assert.equal(await (await get(classic, 'ton%201.mp3', 'bytes=2-4')).text(), '234');
  assert.equal((await get(classic, 'ton%201.mp3', 'bytes=10-')).status, 416);
  assert.equal((await get(classic, 'empty.json')).status, 200);
  assert.equal((await get(classic, 'none.png')).status, 404);
  assert.equal((await get(classic, '..%2fsecret.txt')).status, 404);
  // A game may ask for a file by its plain name, although that is no address.
  assert.equal(await (await get(classic, '50%.png')).text(), 'half');
  assert.equal((await get(classic, 'none%.png')).status, 404);
});

test('what can be pressed is found by where it is and what it says, whichever compiler wrote the game', () => {
  class Main {}
  class Start {}
  // What the classic compiler adds, and Egret reads. Without it Egret takes a piece of the source for the name.
  Object.defineProperty(Main.prototype, '__class__', { value: 'game.Main' });
  const show = (made, more) =>
    Object.assign(
      made,
      { visible: true, alpha: 1, width: 80, height: 40, touchEnabled: true, touchChildren: true },
      more
    );
  const button = show(new Start(), {
    label: 'Play',
    hasEventListener: name => name === 'touchTap',
    localToGlobal: (x, y) => ({ x: 100 + x, y: 200 + y })
  });
  const main = show(new Main(), { touchEnabled: false, $children: [button] });
  const stage = show({ $children: [main], stageWidth: 400, stageHeight: 800, $hitTest: () => button });
  const canvas = { getBoundingClientRect: () => ({ left: 10, top: 0, width: 200, height: 400 }) };
  const page = vm.createContext({
    document: { querySelector: name => (name.endsWith('canvas') ? canvas : { 'egret-player': { stage } }) },
    egret: { is: () => false }
  });
  const ask = run => vm.runInContext(`(${run})()`, page);
  const [found, ...others] = ask(findTargets);
  assert.deepEqual(others, []);
  assert.deepEqual(
    { ...found },
    { kind: 'tap', name: '/Object::/game.Main::/Start::Play', words: 'Play', label: 'Start Play', x: 80, y: 110 }
  );
  // A drawing may lie far from the corner of its object, where the middle of its width and height is not on it.
  class Pad {}
  const pad = show(new Pad(), {
    width: 400,
    height: 200,
    hasEventListener: name => name === 'touchTap',
    localToGlobal: (x, y) => ({ x, y }),
    getBounds: () => ({ x: 0, y: 600, width: 400, height: 200 })
  });
  main.$children = [button, pad];
  stage.$hitTest = (x, y) => (y >= 600 ? pad : x < 200 ? button : null);
  assert.deepEqual(
    Array.from(ask(findTargets), ({ label, x, y }) => [label, x, y]),
    [
      ['Start Play', 80, 110],
      ['Pad', 110, 350]
    ]
  );
  main.$children = [button];
  assert.equal(ask(stageState), 'empty');
  button.$renderNode = { drawData: [], renderCount: 1 };
  assert.equal(ask(stageState), 'draws');
  main.alpha = 0;
  assert.equal(ask(stageState), 'empty');
  page.document.querySelector = () => null;
  assert.equal(ask(stageState), 'none');
});

test('a comparison starts from a port and writes to a new folder', async t => {
  const dir = folder(t),
    out = path.join(dir, 'out');
  await assert.rejects(comparePort({ ported: dir, out }), { code: 'COMPARE_INPUT' });
  fs.mkdirSync(path.join(dir, 'web'));
  fs.writeFileSync(path.join(dir, 'port.json'), JSON.stringify({ source: { start: {} }, engine: {} }));
  await assert.rejects(comparePort({ ported: dir, out: dir }), /exists/);
  await assert.rejects(comparePort({ ported: dir, out, view: 'large' }), /--view/);
  await assert.rejects(comparePort({ ported: dir, out, old: path.join(dir, 'none') }), /--old/);
  // A project that was never built has a page and no scripts for it.
  const old = path.join(dir, 'old');
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'index.html'), "<script>load('./manifest.json')</script>");
  await assert.rejects(comparePort({ ported: dir, out, old }), /manifest\.json\. Build the original first/);
  fs.writeFileSync(
    path.join(old, 'manifest.json'),
    JSON.stringify({ initial: ['//cdn.example/a.js', 'libs/egret.js?v=1'] })
  );
  await assert.rejects(comparePort({ ported: dir, out, old }), /its page loads: libs\/egret\.js\?v=1\. Build/);
  assert.equal(fs.existsSync(out), false);
});

/** A browser as far as the command around it needs one. Its pages take each call and show one small picture. */
function standInBrowser(dir) {
  const png = new PNG({ width: 40, height: 40 });
  for (let i = 0; i < png.data.length; i++) png.data[i] = i % 4 === 3 ? 255 : i % 251;
  const file = path.join(dir, 'playwright.mjs');
  fs.writeFileSync(
    file,
    `const data = ${JSON.stringify(PNG.sync.write(png).toString('base64'))};
    const told = { egret: '5.4.1', sounds: [], renderer: { state: 'running', frames: 9, covered: 0, reasons: {} } };
    const evaluate = async run => (run.name === 'stageState' ? 'draws' : String(run).includes('Capabilities') ? told : undefined);
    const page = () => ({ evaluate, on() {}, addInitScript() {}, goto() {}, mouse: { move() {}, down() {}, up() {} } });
    const context = async () => ({ newPage: async () => page(), newCDPSession: async () => ({ send: async () => ({ data }) }), close: async () => {} });
    export const chromium = { launch: async () => ({ newContext: context, close: async () => {} }) };`
  );
  fs.mkdirSync(path.join(dir, 'web'));
  fs.writeFileSync(path.join(dir, 'web', 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(dir, 'port.json'), JSON.stringify({ source: { start: {} }, engine: {} }));
  return file;
}

test('a comparison ends in time with what it saw, also when its script never does', async t => {
  const dir = folder(t),
    playwright = standInBrowser(dir),
    steps = path.join(dir, 'steps.mjs'),
    out = path.join(dir, 'out');
  fs.writeFileSync(steps, 'export default async player => { await player.shot("one"); await new Promise(() => {}); };');
  const found = await comparePort({ ported: dir, out, playwright, steps, view: '40x40', seconds: 0.1 });
  assert.equal(found.status, 'incomplete');
  assert.match(found.failures.old[0], /The time ran out after 0 frames/);
  assert.equal(found.pictures.same, 1);
  assert.ok(fs.existsSync(path.join(out, 'index.html')));
  // A folder that cannot be made ends the command as well.
  await assert.rejects(comparePort({ ported: dir, out: path.join(steps, 'out'), playwright, steps }), { code: /^E/ });
});

test('the command ends when its work is done or when it is told to', async t => {
  const dir = folder(t),
    playwright = standInBrowser(dir),
    steps = path.join(dir, 'steps.mjs');
  const run = (...more) =>
    spawn(
      process.execPath,
      [
        ...[fileURLToPath(new URL('../../tools/egret-migrate/bin.mjs', import.meta.url)), 'compare', '--ported', dir],
        ...['--playwright', playwright, '--steps', steps, '--view', '40x40', '--out', path.join(dir, more[0])]
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    );
  fs.writeFileSync(steps, 'setInterval(() => {}, 1000); export default async player => { await player.shot("one"); };');
  const done = run('done');
  let text = '';
  done.stdout.on('data', piece => (text += piece));
  assert.deepEqual(await once(done, 'close'), [0, null]);
  assert.equal(JSON.parse(text).status, 'same');
  if (process.platform === 'win32') return;
  fs.writeFileSync(
    steps,
    'export default () => new Promise(() => { console.log("playing"); setInterval(() => {}, 1000); });'
  );
  const stopped = run('stopped');
  await once(stopped.stdout, 'data');
  stopped.kill('SIGTERM');
  assert.deepEqual(await once(stopped, 'close'), [143, null]);
});

test('a comparison ends when its browser does', async t => {
  const dir = folder(t),
    playwright = path.join(dir, 'playwright.mjs'),
    listens = () => process.getActiveResourcesInfo().includes('TCPServerWrap');
  fs.writeFileSync(
    playwright,
    `const gone = async () => { throw new Error('The browser has been closed'); };
    export const chromium = { launch: async () => ({ newContext: gone, close: gone }) };`
  );
  fs.mkdirSync(path.join(dir, 'web'));
  fs.writeFileSync(path.join(dir, 'web', 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(dir, 'port.json'), JSON.stringify({ source: { start: {} }, engine: {} }));
  await assert.rejects(comparePort({ ported: dir, out: path.join(dir, 'out'), playwright }), /browser has been closed/);
  // A server that still listened would keep the command waiting. One that was told to close takes a moment.
  for (let i = 0; i < 50 && listens(); i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(listens(), false);
});

test('a browser finds no server elsewhere, also through a proxy, unless it is asked for', async t => {
  const playwright = path.join(folder(t), 'playwright.mjs');
  fs.writeFileSync(
    playwright,
    `const launch = async ({ args, executablePath }) => {
      if (executablePath) throw new Error('No browser is there');
      return args.filter(one => /resolver|proxy/.test(one));
    };
    export const chromium = { launch };`
  );
  assert.deepEqual(await openBrowser({ playwright }), [
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--no-proxy-server'
  ]);
  assert.deepEqual(await openBrowser({ playwright, online: true }), []);
  await assert.rejects(openBrowser({ playwright, executable: 'none' }), {
    code: 'COMPARE_BROWSER',
    message: /No browser is there/
  });
});

test('a loop of a game that never ends is broken off', async t => {
  const sent = [],
    servers = [],
    page = { evaluate: async () => true, on() {}, addInitScript() {}, goto() {} },
    devtools = { send: async name => sent.push(name) },
    browser = { newContext: async () => ({ newPage: async () => page, newCDPSession: async () => devtools }) },
    side = await openSide(browser, 'old', { root: folder(t), servers });
  t.after(async () => (await servers[0]).close());
  assert.equal(await side.breakOff(), false);
  // A page that was closed has no loop.
  page.evaluate = async () => assert.fail('Target closed');
  assert.equal(await side.breakOff(), false);
  page.evaluate = () => new Promise(() => {});
  assert.equal(await side.breakOff(), true);
  assert.deepEqual(sent, ['Emulation.setDeviceMetricsOverride', 'Runtime.terminateExecution']);
});

/** A page as far as the clock of a comparison needs one. Requests and pictures end when a test says so. */
function openPage({ seed = 7, online = false, storage = null, session, navigation, more } = {}) {
  const sent = [],
    failures = [];
  class XMLHttpRequest extends EventTarget {
    readyState = 0;
    open(_method, url) {
      this.url = url;
      this.readyState = 1;
    }
    send() {
      sent.push(this);
    }
    abort() {
      this.readyState = 0;
    }
    end() {
      this.readyState = 4;
      this.dispatchEvent(new Event('loadend'));
    }
  }
  const element = () =>
    class extends EventTarget {
      #src = '';
      get src() {
        return this.#src;
      }
      set src(value) {
        this.#src = String(value);
        if (value) sent.push(this);
      }
      get complete() {
        return true;
      }
      decode() {}
    };
  class HTMLMediaElement extends EventTarget {
    #src = '';
    duration = NaN;
    volume = 1;
    loop = false;
    playbackRate = 1;
    get src() {
      return this.#src;
    }
    set src(value) {
      this.#src = value;
    }
    load() {}
  }
  class HTMLAudioElement extends HTMLMediaElement {}
  class MessageChannel {
    port1 = {};
    port2 = { postMessage: () => setImmediate(() => this.port1.onmessage()) };
  }
  const saved = {};
  const page = vm.createContext({
    XMLHttpRequest,
    HTMLImageElement: element(),
    HTMLScriptElement: element(),
    HTMLMediaElement,
    HTMLAudioElement,
    Audio: HTMLAudioElement,
    MessageChannel,
    Event,
    EventTarget,
    CloseEvent,
    DOMException,
    URL,
    WebSocket: class extends EventTarget {
      send() {}
    },
    Response: class {},
    CSSStyleSheet: class {
      replaceSync() {}
    },
    performance: { now: () => performance.now() },
    // A load may take ten seconds of real time. The process does not wait for that.
    setTimeout: (...args) => setTimeout(...args).unref(),
    clearTimeout,
    requestAnimationFrame: run => setImmediate(run),
    reportError: error => failures.push(error.message),
    location: { href: 'http://127.0.0.1:1/' },
    navigation,
    localStorage: { setItem: (key, value) => (saved[key] = value) },
    ...(session && {
      sessionStorage: {
        getItem: key => session.get(key) ?? null,
        setItem: (key, value) => session.set(key, value),
        removeItem: key => session.delete(key)
      }
    }),
    document: { baseURI: 'http://127.0.0.1:1/', adoptedStyleSheets: [], timeline: {}, getAnimations: () => [] },
    ...more
  });
  vm.runInContext('var window = this, top = this;', page);
  vm.runInContext(`(${controlPage})`, page)({ seed, online, storage, epoch: Date.UTC(2020, 0, 1) });
  return { page, sent, failures, saved, step: count => page.__compare.step(count) };
}

test('the time of a page moves with its frames alone, and what is due runs in the order of its time', async () => {
  const { page, step, failures, saved } = openPage({ storage: { lives: '3' } }),
    seen = [];
  const note = name => () => seen.push([name, Math.round(page.performance.now())]);
  assert.deepEqual(saved, { lives: '3' });
  page.setTimeout(note('late'), 40);
  page.setTimeout(note('second'), 12);
  page.setTimeout(note('soon'), 5);
  const every = page.setInterval(note('every'), 30);
  page.clearTimeout(page.setTimeout(note('never'), 1));
  page.setTimeout(() => {
    throw new Error('a mistake of the game');
  }, 2);
  page.requestAnimationFrame(function again() {
    note('frame')();
    if (page.performance.now() < 40) page.requestAnimationFrame(again);
  });
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual(seen, []);
  await step(3);
  assert.deepEqual(seen, [
    ['soon', 17],
    ['second', 17],
    ['frame', 17],
    ['every', 33],
    ['frame', 33],
    ['late', 50],
    ['frame', 50]
  ]);
  page.clearInterval(every);
  assert.deepEqual(failures, ['a mistake of the game']);
  assert.equal(vm.runInContext('Date.now() - Date.UTC(2020, 0, 1)', page), 50);
  assert.equal(vm.runInContext('new Date().getUTCFullYear() + new Date(0).getUTCFullYear()', page), 2020 + 1970);
});

// Break caught: a game that asks for 33.8 milliseconds turning more slowly under the clock than for a player.
test('a timer waits for whole milliseconds, as a browser counts them', async () => {
  const { page, step } = openPage(),
    rung = {};
  for (const ms of [33.8, 33, '33.8', 0.4, undefined, NaN])
    page.setInterval(() => (rung[ms] = (rung[ms] ?? 0) + 1), ms);
  await step(100);
  assert.deepEqual(rung, { 33.8: 100, 33: 50, 0.4: 1666, undefined: 1666, NaN: 1666 });
});

test('random numbers come from the seed', () => {
  const draw = seed => vm.runInContext('[Math.random(), Math.random(), Math.random()].join()', openPage({ seed }).page);
  assert.equal(draw(7), draw(7));
  assert.notEqual(draw(7), draw(8));
  assert.ok(
    draw(7)
      .split(',')
      .every(value => value >= 0 && value < 1)
  );
});

test('a page that is loaded anew goes on at the same time of day, and keeps what the game saved', async () => {
  const session = new Map(),
    before = openPage({ session, storage: { lives: '3' } });
  const now = ({ page }) => vm.runInContext('Date.now() - Date.UTC(2020, 0, 1)', page);
  await before.step(60);
  const drawn = vm.runInContext('Math.random()', before.page);
  before.page.__compare.leave();
  const after = openPage({ session, storage: { lives: '3' } });
  assert.deepEqual([now(after), after.page.performance.now(), after.saved, session.size], [1000, 0, {}, 0]);
  assert.notEqual(vm.runInContext('Math.random()', after.page), drawn);
  // The next one starts from the beginning again.
  const fresh = openPage({ session, storage: { lives: '3' } });
  assert.deepEqual([now(fresh), fresh.saved], [0, { lives: '3' }]);
});

test('a page that takes over the time of day of another one never loses a millisecond of it', async () => {
  const [old, next] = [openPage(), openPage()],
    day = page => vm.runInContext('[Date.now(), new Date().getTime()]', page).join();
  await old.step(14);
  await next.step(31);
  next.page.__compare.setDay(old.page.__compare.meet().day);
  for (let frame = 0; frame < 12; frame++) {
    await old.step(1);
    await next.step(1);
    assert.equal(day(next.page), day(old.page), `frame ${frame}`);
    // What counts by `performance` ends its milliseconds at the same moments.
    for (const { page } of [old, next])
      assert.equal(
        vm.runInContext('Math.floor(performance.timeOrigin + performance.now() + 0.001) - Date.now()', page),
        0
      );
  }
});

/** A page of a game that shows `Home` some frames after it was loaded and draws random numbers in every one of them. */
function loadingPage({ loads, draws }) {
  const session = new Map();
  let game, frames;
  const open = () => {
    game = openPage({ session });
    frames = 0;
  };
  return {
    ...{ on() {}, url: () => 'http://127.0.0.1:1/', mouse: {} },
    addInitScript() {},
    goto: open,
    reload: open,
    async evaluate(run, given) {
      if (/^describe/.test(run.name)) {
        const home = { class: 'Label', n: 1, at: [0, 0, 9, 9], text: 'Home' };
        return {
          stage: [40, 40],
          view: [0, 0, 40, 40],
          tree: { n: 0, at: [0, 0, 40, 40], children: frames < loads ? [] : [home] }
        };
      }
      if (run.name) return run.name === 'gameState' ? { ready: true } : null;
      if (String(run).includes('__heard')) return 0;
      if (String(run).includes('.step(')) {
        for (let i = 0; i < given * draws; i++) vm.runInContext('Math.random()', game.page);
        frames += given;
      }
      return vm.runInContext(`(${run})(${JSON.stringify(given)})`, game.page);
    }
  };
}

/** Plays the same steps on the pages of an original and of a new game. */
async function playPages(t, pages, run) {
  const contexts = pages.map(page => ({
      newPage: async () => page,
      newCDPSession: async () => ({ send: async () => ({}) }),
      close: async () => {}
    })),
    servers = [];
  t.after(async () => (await Promise.all(servers)).forEach(server => server.close()));
  return playSides(
    { newContext: async () => contexts.shift() },
    [
      { name: 'old', classic: true },
      { name: 'new', classic: false }
    ],
    { run },
    {
      ...{ root: folder(t), servers, view: { width: 40, height: 40 }, density: 1, query: '' },
      control: () => ({})
    },
    5000
  );
}

test('both games go by the same time and chance again each time their page was loaded anew', async t => {
  const seen = { old: [], new: [] },
    pages = [loadingPage({ loads: 14, draws: 3 }), loadingPage({ loads: 32, draws: 5 })];
  const sides = await playPages(t, pages, async player => {
    for (let visit = 0; visit < 3; visit++) {
      await player.until('Home');
      seen[player.name].push(await player.evaluate(() => [Date.now(), Math.random()].join()));
      await player.step(60);
      await player.reload();
    }
  });
  assert.match(sides[0].failures.join(), /They took no picture/);
  assert.deepEqual(sides[1].failures, []);
  assert.equal(new Set(seen.old).size, 3);
  assert.deepEqual(seen.new, seen.old);
});

test('the new game does not wait for an original that stopped on its way', async t => {
  const pages = [loadingPage({ loads: Infinity, draws: 0 }), loadingPage({ loads: 2, draws: 0 })],
    [old, next] = await playPages(t, pages, async player => {
      await player.until('Home');
      await player.reload();
      await player.until('Home');
    });
  assert.match(old.failures.join(), /Nothing on the stage shows "Home"/);
  assert.deepEqual(next.failures, []);
});

/** A side whose stage shows one button, at a place that depends on how many frames went by. */
async function sideWith(t, placeAt) {
  const servers = [],
    downs = [];
  let frames = 0;
  const page = {
      ...{ on() {}, addInitScript() {}, goto() {} },
      mouse: { move: (x, y) => void (page.at = [x, y]), down: () => void downs.push([...page.at, frames]), up() {} },
      async evaluate(run, given) {
        if (String(run).includes('.step(')) frames += given;
        if (run.name !== 'describeStage') return null;
        const button = { class: 'Button', n: 1, at: [...placeAt(frames), 20, 10], text: 'Buy' };
        return { stage: [400, 400], view: [0, 0, 400, 400], tree: { n: 0, at: [0, 0, 400, 400], children: [button] } };
      }
    },
    browser = { newContext: async () => ({ newPage: async () => page, newCDPSession: async () => ({ send() {} }) }) };
  t.after(async () => (await servers[0]).close());
  const view = { width: 400, height: 400 },
    side = await openSide(browser, 'old', { root: folder(t), servers, classic: true, view, density: 1 });
  return { side, downs };
}

test('a press waits until what it presses has its place on the stage', async t => {
  const fresh = await sideWith(t, frames => (frames < 1 ? [0, 0] : [300, 80]));
  await fresh.side.tapOn('Buy');
  assert.deepEqual(fresh.downs, [[310, 85, 4]]);
  // What was there all along is pressed in the same frame, or the two games would tell another time of day.
  const known = await sideWith(t, () => [300, 80]);
  await known.side.tapOn('Buy');
  assert.deepEqual(known.downs, fresh.downs);
  // What never rests is pressed on its way, and what is asked for at once is not waited for.
  const flying = await sideWith(t, frames => [frames * 10, 0]);
  await flying.side.tapOn('Buy');
  await flying.side.tapOn('Buy', { within: 0 });
  assert.deepEqual(flying.downs, [
    [50, 5, 4],
    [100, 5, 9]
  ]);
});

// Break caught: a page whose clock ran past the time that Egret 7 waits for a busy device, so the classic renderer took
// over on a slow computer alone.
test('time stands still while the graphics device has no room for the last frame', async () => {
  const asked = [];
  let hasRoom = true;
  const egret7 = {
    stage: true,
    status: { state: 'running' },
    flush() {
      asked.push(Math.round(page.performance.now()));
      return hasRoom ? new Promise(resolve => setTimeout(resolve, 5)) : new Promise(() => {});
    }
  };
  // Twenty seconds without an answer pass in twenty milliseconds.
  const { page, step } = openPage({ more: { egret7, setTimeout: (run, ms) => setTimeout(run, ms / 1000) } });
  const frames = [];
  page.requestAnimationFrame(function again() {
    frames.push(Math.round(page.performance.now()));
    page.requestAnimationFrame(again);
  });
  await step(3);
  assert.deepEqual(
    [asked, frames],
    [
      [0, 17, 33],
      [17, 33, 50]
    ]
  );
  // A device that never answers holds nothing up for good.
  hasRoom = false;
  const from = performance.now();
  await step(20);
  assert.equal(frames.length, 23);
  assert.ok(performance.now() - from < 2000);
});

test('loads end in the order they began, and no frame begins before they have', async () => {
  const { page, sent, step } = openPage(),
    seen = [];
  const ask = url => {
    const request = new page.XMLHttpRequest();
    request.addEventListener('loadend', () => seen.push(url));
    request.open('GET', url);
    request.send();
    return request;
  };
  ask('one.json');
  ask('two.json');
  const picture = new page.HTMLImageElement();
  picture.src = 'three.png';
  assert.equal(picture.complete, false);
  assert.equal(picture.src, 'http://127.0.0.1:1/three.png');
  assert.deepEqual(
    sent.map(({ url }) => url),
    ['one.json']
  );
  let frame = false;
  const moving = step(1).then(() => (frame = true));
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(frame, false);
  sent[0].end();
  sent[1].end();
  assert.equal(sent[2], picture);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(frame, false);
  picture.dispatchEvent(new Event('load'));
  await moving;
  assert.deepEqual(seen, ['one.json', 'two.json']);
  assert.equal(picture.complete, true);
});

test('a request that is opened again while its answer is read does not hold up the page', async () => {
  const { page, sent, step } = openPage();
  const request = new page.XMLHttpRequest();
  request.open('GET', 'one.json');
  request.send();
  // The browser reports nothing more about the first request.
  request.open('GET', 'two.json');
  request.send();
  assert.equal(sent.length, 2);
  sent[1].end();
  await step(1);
});

test('without a network a connection fails in the time of the page', async () => {
  const { page, step } = openPage(),
    seen = [];
  const socket = vm.runInContext("new WebSocket('ws://game.example/room')", page);
  assert.ok(socket instanceof page.WebSocket);
  socket.onerror = () => seen.push('error');
  socket.onclose = ({ code }) => seen.push(code);
  assert.equal(socket.url, 'ws://game.example/room');
  assert.throws(() => socket.send('hello'), { name: 'InvalidStateError' });
  await step(1);
  assert.deepEqual([socket.readyState, ...seen], [0]);
  await step(1);
  assert.deepEqual([socket.readyState, ...seen], [3, 'error', 1006]);
});

test('a page that loads itself anew stays until the frame is over, and says where it goes', async () => {
  const navigation = new EventTarget(),
    { page, step } = openPage({ navigation }),
    seen = [];
  const go = (url, sameDocument = false) => {
    const event = Object.assign(new Event('navigate', { cancelable: true }), { destination: { url, sameDocument } });
    navigation.dispatchEvent(event);
    return event.defaultPrevented;
  };
  page.setTimeout(() => {
    seen.push(go('http://127.0.0.1:1/#shop', true), go('http://127.0.0.1:1/?again'));
  }, 20);
  assert.deepEqual({ ...(await step(10)) }, { to: 'http://127.0.0.1:1/?again', left: 8 });
  assert.deepEqual(seen, [false, true], 'a place in the page itself is no other page');
  assert.equal(await step(8), undefined);
  assert.equal(Math.round(page.performance.now()), 167);
});

test('a server on this computer is reached, for steps that bring one', () => {
  const { page } = openPage(),
    socket = vm.runInContext("new WebSocket('ws://127.0.0.1:9/room')", page);
  // This one is the browser's own, and not the one that fails in the time of the page.
  assert.equal(socket.readyState, undefined);
  assert.doesNotThrow(() => socket.send('hello'));
});

test('the clock of an audio context moves with the page, and rests while the context does', async () => {
  const asked = [];
  class BaseAudioContext extends EventTarget {
    // The time of this computer, which has nothing to do with that of the page.
    get currentTime() {
      return 1000 + performance.now();
    }
    async decodeAudioData() {}
  }
  class AudioContext extends BaseAudioContext {
    async suspend() {
      asked.push('suspend');
    }
    async resume() {
      asked.push('resume');
    }
    async close() {
      asked.push('close');
    }
  }
  class AudioBufferSourceNode extends EventTarget {}
  const { page, step } = openPage({
      more: { BaseAudioContext, AudioContext, webkitAudioContext: AudioContext, AudioBufferSourceNode }
    }),
    context = vm.runInContext('new AudioContext()', page),
    from = context.currentTime,
    passed = () => Math.round((context.currentTime - from) * 60);
  await step(6);
  assert.equal(passed(), 6);
  await context.suspend();
  await step(30);
  assert.equal(passed(), 6);
  await context.resume();
  await context.resume();
  await step(3);
  assert.equal(passed(), 9);
  await context.close();
  await step(3);
  assert.equal(passed(), 9);
  assert.deepEqual(asked, ['suspend', 'resume', 'resume', 'close']);
  assert.ok(new BaseAudioContext().currentTime >= 1000, 'a context that draws sound into memory keeps its own');
});

test('a sound ends when its length has passed in the time of the page', async () => {
  const { page, step } = openPage(),
    seen = [];
  const sound = vm.runInContext("new Audio('sounds/bell%201.mp3')", page);
  sound.src = 'sounds/bell%201.mp3';
  sound.duration = 0.1;
  sound.dispatchEvent(new Event('canplaythrough'));
  sound.addEventListener('ended', () => seen.push(Math.round(page.performance.now())));
  await step(1);
  sound.play();
  await step(3);
  assert.equal(sound.paused, false);
  sound.pause();
  assert.ok(Math.abs(sound.currentTime - 0.05) < 1e-9);
  await step(10);
  assert.deepEqual(seen, []);
  sound.play();
  await step(4);
  assert.equal(seen.length, 1);
  assert.equal(sound.ended, true);
  // A file may be called so, although that is no address.
  const half = vm.runInContext("new Audio('sounds/50%.mp3')", page);
  Object.assign(half, { src: 'sounds/50%.mp3', duration: 0.1 }).play();
  assert.deepEqual(
    Array.from(page.__compare.sounds, ([, ...rest]) => Array.from(rest)),
    [
      ['bell 1.mp3', false, 1],
      ['bell 1.mp3', false, 1],
      ['50%.mp3', false, 1]
    ]
  );
});
