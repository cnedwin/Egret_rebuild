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
import { playConfined } from '../../tools/egret-migrate/rewrite/confined.mjs';
import { whatCovers, wholeUnits } from '../../tools/egret-migrate/rewrite/game-page.mjs';
import {
  createCourse,
  createMeetingPoint,
  keepAges,
  keepPace,
  lagOf,
  momentOf,
  wayTo
} from '../../tools/egret-migrate/rewrite/moments.mjs';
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
  // As Egret 5 counts them, frames last 16, 17 and 17 milliseconds.
  const note = name => () => seen.push([name, page.performance.now()]);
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
    ['soon', 16],
    ['second', 16],
    ['frame', 16],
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

/**
 * A page whose stage shows things, each with its words and its place: one of Egret 5, or one of a game written anew. Its
 * canvas lies in the middle of the page, at half the size of the stage. The new game does not round its stage. A game that
 * has fewer frames than the screen goes on when it is told to.
 */
function stagePage(classic, frameRate = 60) {
  const holds = things =>
      classic ? { $children: things } : { numChildren: things.length, getChildAt: n => things[n] },
    height = classic ? 800 : 801.3,
    stage = classic ? { stageWidth: 400, stageHeight: height, frameRate } : {},
    canvas = { getBoundingClientRect: () => ({ left: 10, top: 0, width: 200, height: 400 }) },
    rawGame = { ui: { parent: stage }, canvas, screen: { width: 400, height }, frameRate, time: 0 },
    hears = [];
  class DisplayObject {
    addEventListener(type, call) {
      if (type === 'enterFrame') hears.push(call);
    }
  }
  const goOn = () => {
      rawGame.time += 1 / frameRate;
      for (const call of hears) call();
    },
    game = openPage({
      more: {
        document: {
          ...{ baseURI: 'http://127.0.0.1:1/', adoptedStyleSheets: [], timeline: {}, getAnimations: () => [] },
          querySelector: name => (!classic ? null : name.endsWith('canvas') ? canvas : { 'egret-player': { stage } })
        },
        ...(classic ? { egret: { DisplayObject } } : { __wingController: { runtime: { rawGame } } })
      }
    });
  let shown = [];
  const show = things => {
    shown = things.map(one => ({ visible: true, at: [0, 0], ...(typeof one === 'string' ? { text: one } : one) }));
    Object.assign(stage, holds(shown.map(one => ({ ...one, ...holds([]) }))));
  };
  show([]);
  vm.runInContext(`(${keepAges})()`, game.page);
  return {
    ...{ ...game, show, goOn, ask: run => vm.runInContext(`(${run})()`, game.page) },
    told: () => ({
      ...{ stage: [400, height], view: [10, 0, 200, 400] },
      tree: {
        ...{ n: 0, class: 'Stage', at: [0, 0, 400, height] },
        children: shown.map(({ text, at }, n) => ({ n: n + 1, class: 'Label', text, at: [...at, 20, 10] }))
      }
    })
  };
}

test('since when words are on the stage is known in both games, whatever object shows them', async () => {
  for (const classic of [true, false]) {
    const { show, step, ask } = stagePage(classic),
      ages = () => Object.fromEntries(ask(momentOf).ages);
    await step(2);
    assert.deepEqual(ages(), {});
    show(['Shop', '12', { text: [{ text: 'Silk ' }, { text: 'rope' }] }, { picture: 'lamp' }]);
    await step(3);
    // A row of a list shows another thing now, with the object that it had before.
    show(['Shop', '13', 'Silk rope', { text: 'Sold', visible: false }]);
    await step(2);
    assert.deepEqual(ages(), { Shop: 4, 13: 1, 'Silk rope': 4 });
    show(['Shop', '12', { text: 'Sold' }]);
    await step(1);
    assert.deepEqual(ages(), { Shop: 5, 12: 0, Sold: 0 });
    const { now, frame } = ask(momentOf);
    assert.deepEqual([now, frame.stage[1], frame.view.join()], [133, classic ? 800 : 801.3, '10,0,200,400']);
  }
  // A page that was not prepared has nothing to tell, and one whose game is not there yet no stage.
  assert.equal(vm.runInContext(`(${momentOf})()`, openPage().page), null);
  const early = openPage({
    more: { document: { adoptedStyleSheets: [], getAnimations: () => [], querySelector() {} } }
  });
  vm.runInContext(`(${keepAges})()`, early.page);
  await early.step(1);
  assert.equal(vm.runInContext(`(${momentOf})()`, early.page).frame, undefined);
});

test('in a game of 30 frames a second it counts whether words came before it went on or after', async () => {
  for (const classic of [true, false]) {
    const { show, step, ask, goOn } = stagePage(classic, 30),
      ages = () => Object.fromEntries(ask(momentOf).ages);
    await step(4);
    // Its next frame is this one, and the words have been through it when the screen shows them first.
    show(['Shop']);
    goOn();
    await step(1);
    assert.deepEqual(ages(), { Shop: 1 });
    // These come just after it. In the next picture of the screen the game does nothing, and goes on in the one after.
    show(['Shop', 'Silk']);
    await step(1);
    assert.deepEqual(ages(), { Shop: 2, Silk: 0 });
    show(['Shop', 'Silk', 'Rope']);
    goOn();
    await step(1);
    assert.deepEqual(ages(), { Shop: 3, Silk: 1, Rope: 1 }, 'both have seen one frame of the game');
    // One that stands still is no further than between two of its frames.
    await step(5);
    show(['Shop', 'Lamp']);
    await step(1);
    assert.equal(ages().Lamp, 0);
    assert.equal(ask(momentOf).pictures, 2);
  }
});

test('how far two games are apart in a scene is told by what came, as long as its words agree on that', () => {
  const side = (ages, { since = 100, known = [] } = {}) => ({
      ages: Object.entries(ages),
      since,
      known: new Set(known)
    }),
    shop = age => ({ Shop: age, Silk: age, Rope: age });
  assert.equal(lagOf(side(shop(24)), side(shop(30))), 6);
  assert.equal(lagOf(side(shop(30)), side(shop(24))), -6);
  assert.equal(lagOf(side(shop(30)), side(shop(30))), 0);
  // What was there when they last met tells nothing of this scene, and neither do two words.
  const home = { known: ['Home'] };
  assert.equal(lagOf(side({ ...shop(24), Home: 400 }, home), side({ ...shop(30), Home: 900 }, home)), 6);
  assert.equal(lagOf(side({ Shop: 24, Silk: 24 }), side({ Shop: 30, Silk: 30 })), undefined);
  assert.equal(lagOf(side({ Shop: 24, Silk: 24, Rope: 20 }), side(shop(30))), undefined);
  assert.equal(lagOf(side({ ...shop(24), Gold: 3, Lamp: 9 }), side({ ...shop(30), Gold: 3, Lamp: 9 })), 6);
  // One of them took its words away for a moment, and they stand there as before.
  const known = ['Shop', 'Silk', 'Rope'];
  assert.equal(lagOf(side(shop(20), { known }), side(shop(160), { known })), undefined);
  assert.equal(lagOf(side(shop(20)), side(shop(160), { known })), 140);
  // A word that came in the first picture after they met may count as one that is a picture older.
  assert.equal(lagOf(side(shop(100)), side(shop(100))), 0);
  // Whoever is that far behind does something else.
  assert.equal(lagOf(side(shop(20), { since: 900 }), side(shop(400), { since: 900 })), undefined);
});

// Break caught: a list of a game of 30 frames a second was thrown, and the new game was held back by a frame at the end of
// that, as the rows had come to it with the first of two pictures and to the original with the second.
test('a word that comes half a frame of the game sooner does not say that one of them is further', () => {
  const side = (age, since, pictures = 2) => ({
    ages: ['Shop', 'Silk', 'Rope'].map(words => [words, age]),
    ...{ since, pictures, known: new Set() }
  });
  assert.deepEqual(
    [19, 20, 21].map(age => lagOf(side(20, 72), side(age, 72))),
    [0, 0, 0]
  );
  // It went a frame less, or loads its scene for longer.
  assert.deepEqual(
    [19, 20].map(age => lagOf(side(20, 72), side(age, 71))),
    [-1, -1]
  );
  assert.equal(wayTo(side(20, 72), side(20, 71)), 1);
  assert.deepEqual(
    [18, 22].map(age => lagOf(side(20, 72), side(age, 72))),
    [-2, 2]
  );
  assert.equal(lagOf(side(20, 72), side(31, 84)), 12);
  // With 60 frames a second every picture is a frame.
  assert.deepEqual(
    [19, 21].map(age => lagOf(side(20, 72, 1), side(age, 72, 1))),
    [-1, 1]
  );
});

test('a game goes no further than the original, also while the words of the scene have not come', () => {
  const side = (ages, { since = 100, known = [] } = {}) => ({
      ages: Object.entries(ages),
      since,
      known: new Set(known)
    }),
    shop = age => ({ Shop: age, Silk: age, Rope: age });
  assert.deepEqual([wayTo(side(shop(30)), side(shop(24))), wayTo(side(shop(24)), side(shop(30)))], [6, 0]);
  // If the shop came right now, it would be as old as there after so many frames, and not before.
  assert.equal(wayTo(side(shop(30)), side({ Home: 7 })), 30);
  assert.equal(wayTo(side({ ...shop(30), Gold: 2, Lamp: 31 }), side({ Shop: 1, Silk: 1 })), 29);
  assert.equal(wayTo(side({ Shop: 0, Silk: 0, Rope: 0 }), side({})), 1);
  // Nothing came, or too little to tell. Then the steps alone say how far it goes.
  assert.equal(wayTo(side({ Home: 400 }, { known: ['Home'] }), side({ Home: 380 }, { known: ['Home'] })), Infinity);
  assert.equal(wayTo(side({ Shop: 30, Silk: 30 }), side({})), Infinity);
});

/** The words of a shop, each on the stage for so many frames. */
const shopFor = age => ['Shop', 'Silk', 'Rope'].map(words => [words, age]);

test('games meet at the same place of their steps, and nobody is held up by one that goes elsewhere', async () => {
  const frame = { stage: [750, 1624], view: [0, 0, 390, 844] },
    point = createMeetingPoint(['old', 'new', 'again']),
    at = (place, more) => ({ at: place, ages: [], now: 1000, frames: 60, rest: 0, ...more }),
    own = { rest: 0.25, random: 9, day: 777, frame };
  assert.deepEqual(
    await Promise.all([
      point.meet('again', at('shot shop', { ages: shopFor(24), now: 2000, rest: 0.5, random: 4, day: 5 })),
      point.meet('new', at('shot shop', { ages: shopFor(24), now: 1500 })),
      point.meet('old', at('shot shop', { ages: shopFor(30), now: 2000, ...own }))
    ]),
    [
      { wait: 6, lag: -6, ...own, ahead: [-6, -30, 0] },
      { wait: 6, lag: -6, ...own, ahead: [24, 0, 30] },
      { wait: 0, lag: 0, ...own, ahead: [0, -24, 6] }
    ]
  );
  // The original waits for nobody, or it would be another game than the one that its steps were found in.
  assert.deepEqual(
    (
      await Promise.all([
        point.meet('old', at('shot more', { ages: shopFor(24), frames: 99 })),
        point.meet('new', at('shot more', { ages: shopFor(30), frames: 99 })),
        point.meet('again', at('shot more', { frames: 99 }))
      ])
    ).map(({ wait, lag }) => [wait, lag]),
    [
      [0, 0],
      [0, 6],
      [0, undefined]
    ]
  );
  const order = [],
    go = (name, place) => point.meet(name, at(place)).then(() => order.push(`${name} ${place}`));
  // The new game goes another way than the others. Then it is ahead of them, and waits.
  await Promise.all([go('new', 'find Buy'), go('old', 'find Silk'), go('again', 'find Silk')]);
  order.length = 0;
  const ahead = go('new', 'shot end');
  await Promise.all([go('old', 'find Buy'), go('again', 'find Buy')]);
  assert.deepEqual(order.toSorted(), ['again find Buy', 'old find Buy']);
  await Promise.all([ahead, go('old', 'shot end'), go('again', 'shot end')]);
  // It comes to a place where the original has been already, and is let go on at once.
  order.length = 0;
  const others = Promise.all([go('old', 'shot last'), go('again', 'shot last')]);
  await go('new', 'find Silk');
  assert.deepEqual(order, ['new find Silk']);
  await Promise.all([others, go('new', 'shot last')]);
  // One whose steps have ended is waited for no longer, and one that hangs not for ever.
  point.leave('old');
  const last = go('new', 'shot late');
  point.leave('again');
  await last;
  const short = createMeetingPoint(['old', 'new'], 20);
  // Without this the process would end before the time is over.
  const awake = setTimeout(() => {}, 5000);
  const { wait, ahead: clocks } = await short.meet('new', at('shot shop'));
  assert.deepEqual([wait, clocks], [0, [0]]);
  assert.equal(await short.wayOf('new', 60, () => []), Infinity);
  clearTimeout(awake);
});

test('between two places of the steps a game stays behind the original, and stops where that is', async () => {
  const point = createMeetingPoint(['old', 'new']),
    /** The answer, or `waits` where there is none yet. */
    soon = async asked => {
      const waits = new Promise(resolve => setTimeout(resolve, 20, 'waits'));
      return Promise.race([asked, waits]);
    },
    own = age => async () => (age === undefined ? [['Home', 90]] : shopFor(age));
  // Nobody knows yet whether the scene comes sooner there.
  const first = point.wayOf('new', 10, own());
  assert.equal(await soon(first), 'waits');
  point.goes(200);
  assert.equal(await soon(first), 'waits');
  point.goes(350);
  assert.equal(await first, 40, 'far enough behind the original');
  // Now that is at its next place, and has looked four frames long for what it presses.
  const old = point.meet('old', { at: 'find Buy 1', ages: shopFor(34), now: 0, rest: 0, frames: 360, taken: 4 });
  assert.equal(await point.wayOf('new', 50, own()), 30);
  assert.equal(await point.wayOf('new', 80, own(12)), 18);
  assert.equal(await point.wayOf('new', 80, own(12), true), 22);
  assert.equal(await point.wayOf('new', 120, own(33)), 0);
  assert.deepEqual([point.isAt('find Buy 1'), point.isAt('find Sell 1')], [true, false]);
  const met = await point.meet('new', { at: 'find Buy 1', ages: shopFor(34), now: 0, rest: 0, frames: 340 });
  assert.deepEqual([met.wait, (await old).wait], [0, 0]);
  // One that is at its place already does not go on without knowing the other one.
  const there = point.wayOf('new', 341, own(), true);
  // From there on it counts anew. After its last step the original is waited for no longer.
  const next = point.wayOf('new', 341, own());
  point.goes(500);
  assert.equal(await soon(next), 'waits');
  point.goes(670);
  assert.equal(await next, 9);
  const last = point.wayOf('new', 400, own());
  assert.deepEqual([await soon(last), await soon(there)], ['waits', 'waits']);
  point.leave('old');
  assert.deepEqual([await last, await there], [Infinity, Infinity]);
  // Where the new game was before the original, it does not wait again.
  const other = createMeetingPoint(['old', 'new']),
    at = place => ({ at: place, ages: shopFor(34), now: 0, rest: 0, frames: 60 });
  await Promise.all([other.meet('new', at('find Silk 1')), other.meet('old', at('find Buy 1'))]);
  other.meet('old', { ...at('find Silk 1'), ages: shopFor(10), frames: 90 });
  assert.equal(await other.wayOf('new', 60, own(12)), Infinity);
  other.leave('old');
  // In a game of 30 frames a second, the picture in which a text came is no reason to go less far.
  const slow = createMeetingPoint(['old', 'new']),
    both = { ages: [], now: 0, rest: 0, frames: 100, pictures: 2 };
  await Promise.all(['old', 'new'].map(name => slow.meet(name, { ...both, at: 'down 1' })));
  slow.meet('old', { ...both, at: 'shot list 1', ages: shopFor(20), frames: 160 });
  assert.equal(await slow.wayOf('new', 159, own(20)), 1);
  assert.equal(await slow.wayOf('new', 160, own(21)), 0);
  slow.leave('old');
});

test('a finger is as fast in both games, although one of them began some frames later', async () => {
  const [old, next] = [openPage(), openPage()],
    lengths = async ({ page, step }) => {
      const all = [];
      for (let i = 0; i < 6; i++) {
        const from = page.performance.now();
        await step(1);
        all.push(page.performance.now() - from);
      }
      return all.join();
    };
  await old.step(14);
  await next.step(31);
  vm.runInContext('Math.random()', old.page);
  const { rest, random, day } = old.page.__compare;
  vm.runInContext(`(${keepPace})(${JSON.stringify({ rest, random, day })})`, next.page);
  // Chance goes on the same there, and so does the time of day. Many a game takes its chance from that.
  const told = ({ page }) => [...vm.runInContext('[Date.now(), Math.random(), Math.random()]', page)];
  assert.deepEqual(told(next), told(old));
  assert.equal(await lengths(next), await lengths(old));
  // Without that a frame of 16 milliseconds would lie elsewhere.
  await next.step(1);
  assert.notEqual(await lengths(next), await lengths(old));
});

test('a finger touches the same whole unit in both games, whatever window they run in', () => {
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844 }) },
    page = vm.createContext({
      __wingController: { runtime: { rawGame: { canvas, screen: { width: 750, height: 1623.08 } } } }
    }),
    // Egret 5 gives its stage a whole and even height.
    frame = { stage: [750, 1624], view: [0, 0, 390, 844] };
  page.window = page;
  const put = given => vm.runInContext(`(${wholeUnits})(${JSON.stringify(given)})`, page);
  for (const y of [300.4, 306.47, 312.55, 318.6, 700.9]) {
    const [x, own] = put({ place: [100.7, y], frame }),
      heard = Math.round((Math.floor(y) * 1624) / 844);
    assert.ok(Math.abs((own * 1623.08) / 844 - heard) < 1e-6, `${y} is ${heard}, and not ${(own * 1623.08) / 844}`);
    assert.ok(Math.abs((x * 750) / 390 - 192) < 1e-6);
  }
  // Two versions of the new game have no other frame than their own, and a page without a game takes what it is given.
  const [, alone] = put({ place: [0, 300.4] });
  assert.ok(Math.abs((alone * 1623.08) / 844 - 577) < 1e-6);
  page.__wingController = undefined;
  assert.deepEqual([...put({ place: [100.7, 300.4], frame })], [100.7, 300.4]);
});

test('words on a button do not cover it, and what lies elsewhere does', () => {
  const stage = { name: 'stage' },
    shop = { name: 'shop', parent: stage },
    button = { name: 'button', parent: shop },
    /** A thing that hears presses for itself, at a place on the stage. */
    part = (name, parent, [left, top, width, height]) => ({
      ...{ name, parent, touchEnabled: true, hitArea: { x: 0, y: 0, width, height } },
      localToGlobal: (x, y) => ({ x: left + x, y: top + y })
    }),
    plate = part('plate', button, [100, 200, 120, 60]),
    words = part('words', button, [140, 215, 40, 30]),
    badge = part('badge', button, [200, 180, 40, 40]),
    veil = part('veil', shop, [0, 0, 400, 800]),
    small = part('small', shop, [150, 220, 20, 20]),
    page = vm.createContext({ __studyNodes: { 1: plate, 2: words, 3: button } });
  page.window = page;
  let over;
  stage.hitTest = () => over;
  const covers = (n, hit) => {
    over = hit;
    return vm.runInContext(`(${whatCovers})({ n: ${n}, x: 160, y: 230 })`, page);
  };
  assert.deepEqual(
    [covers(1, plate), covers(1, words), covers(1, { name: 'letter', parent: words })],
    [null, null, null]
  );
  // Words that lie on a plate, asked for by themselves, are found below nothing. A mark at its corner is a thing apart.
  assert.equal(covers(2, plate), 'shop > button > plate');
  assert.equal(covers(1, badge), 'shop > button > badge');
  // What belongs to something else covers it, however small it is.
  assert.deepEqual([covers(1, veil), covers(1, small)], ['shop > veil', 'shop > small']);
  assert.equal(covers(1, null), 'nothing that hears a press');
  // What hears nothing, and nothing around it, has nothing to be covered.
  assert.equal(covers(3, veil), null);
});

/**
 * The page of a game that comes to its shop so many frames after a press on `Play`. The button there moves along. The page
 * tells how long the shop has been there at every press and every picture, how far its clock is between two milliseconds,
 * and which unit of its stage the finger is on. Between two frames of its life something lies over the shop.
 */
function shopPage(classic, loads, [from, to] = []) {
  const { page, show, told, step } = stagePage(classic),
    seen = { presses: [], pictures: [], looks: [] },
    { stage, view } = told();
  let frame = 0,
    came;
  page.requestAnimationFrame(function again() {
    frame++;
    if (frame >= came)
      show(['Shop', 'Silk', { text: 'Buy', at: [2 * (frame - came), 595] }, { text: 'Rope', at: [0, 90] }]);
    page.requestAnimationFrame(again);
  });
  show(['Play']);
  const heard = place =>
    place.map((at, n) =>
      // A browser tells Egret 5 of whole dots, and Egret 5 makes whole units of them.
      classic
        ? Math.round(((Math.floor(at) - view[n]) * stage[n]) / view[n + 2])
        : Number((((at - view[n]) * stage[n]) / view[n + 2]).toFixed(6))
    );
  const stand = {
    ...{ on() {}, addInitScript() {}, goto() {}, url: () => 'http://127.0.0.1:1/' },
    mouse: {
      move: (...place) => void (stand.at = place),
      up() {},
      down() {
        if (came === undefined) came = frame + loads;
        else seen.presses.push([frame - came, page.__compare.rest.toFixed(3), ...heard(stand.at)]);
      }
    },
    async evaluate(run, given) {
      if (/^describe/.test(run.name)) {
        seen.looks.push(frame - came);
        return told();
      }
      if (['momentOf', 'keepPace', 'wholeUnits'].includes(run.name))
        return vm.runInContext(`(${run})(${JSON.stringify(given)})`, page);
      if (run.name === 'whatCovers') return frame - came >= from && frame - came < to ? 'Shop > veil' : null;
      if (run.name === 'ageOf') return frame - came;
      if (run.name)
        return { gameState: { ready: true }, stageState: 'draws', centerOf: { x: 30, y: 40 } }[run.name] ?? null;
      if (String(run).includes('.step(')) return void (await step(given));
      return null;
    }
  };
  return { page, stand, seen, picture: () => void seen.pictures.push(frame - came) };
}

/** What steps ask their page for: how long the shop has been there. */
function ageOf() {}

/**
 * Plays the same steps in an original that loads its shop in nine frames, in a new game that takes four, and once more in
 * the original.
 */
async function playShops(t, run, { veiled = {}, before, change } = {}) {
  const data = PNG.sync.write(new PNG({ width: 40, height: 40 })).toString('base64'),
    // With a `change` all three are the new game, which has no original beside it any more.
    first = () => shopPage(!change, change ? 4 : 9, veiled.old),
    pages = [first(), shopPage(false, 4, veiled.new), first()],
    servers = [],
    contexts = pages.map(({ stand, picture }) => ({
      newPage: async () => stand,
      close: async () => {},
      newCDPSession: async () => ({
        send: async name => {
          if (name === 'Page.captureScreenshot') picture();
          return { data };
        }
      })
    }));
  t.after(async () => (await Promise.all(servers)).forEach(server => server.close()));
  before?.(...pages.map(one => one.page));
  const sides = await playSides(
    { newContext: async () => contexts.shift() },
    ['old', 'new', 'again'].map(name => ({ name, classic: !change && name !== 'new' })),
    { run: player => run(player, pages.find(one => one.stand === player.page).seen) },
    {
      ...{ root: folder(t), servers, view: { width: 40, height: 40 }, density: 1, query: '' },
      ...{ out: folder(t), fileOf: createFileNames(), control: () => ({}), ...(change && { change }) }
    },
    5000
  );
  if (!change) {
    const [first, , second] = pages.map(one => one.seen);
    assert.deepEqual(second.presses, first.presses, 'both runs of the original are alike');
    // The first one is also seen where its clock tells what that of the new game tells in one of its pictures.
    for (const what of ['pictures', 'looks'])
      assert.deepEqual(
        second[what].filter(one => !first[what].includes(one)),
        []
      );
  }
  return {
    ...{ sides: sides.slice(0, 2), days: sides.days, places: sides.places },
    ...{ seen: pages.map(one => one.seen), pages: pages.map(one => one.page) }
  };
}

// Break caught: a button of the new game was covered for a while, and it left out frames to come up with the original.
// Later on the present version could not tell from two words, and was pictured eleven frames after the noted one.
test('two versions leave out the same frames, also where there are few words to tell the moment by', async t => {
  const veil = [2, 15],
    steps = async player => {
      await player.tapOn('Play');
      await player.tapOn('Buy');
      await player.step(30);
      await player.shot('bought');
    },
    moments = ({ seen }) => seen.slice(0, 2).map(one => [one.presses[0][0], one.pictures[0]]),
    first = await playShops(t, steps, { veiled: { new: veil } }),
    course = { places: first.places, isSame: true },
    later = await playShops(t, steps, { veiled: { old: veil, new: veil }, change: { days: first.days, course } });
  assert.deepEqual(
    later.sides.map(one => one.failures),
    [[], []]
  );
  assert.deepEqual(moments(later), Array(2).fill(moments(first)[1]));
});

test('two games that load a scene in different times are pictured and pressed at the same moments of it', async t => {
  const {
    sides: [old, next],
    seen: [seen, own]
  } = await playShops(t, async player => {
    await player.tapOn('Play');
    await player.step(20);
    await player.shot('shop');
    await player.tapOn('Buy');
    await player.shot('bought');
  });
  assert.deepEqual([old.failures, next.failures], [[], []]);
  // The original goes as many frames as the steps say. It was pressed for five of them, and loaded for nine.
  const first = 5 + 20 - 9;
  const usual = [first, first + 9, first + 42];
  // The new game went five frames less, so the clock of the original is as far ahead. Both show what they look like where
  // their clocks tell the same, too.
  assert.deepEqual(seen.pictures.slice(0, 5), [first, first + 4, first + 9, first + 37, first + 42]);
  assert.deepEqual(own.pictures.slice(0, 5), [first, first + 5, first + 9, first + 14, first + 42]);
  const shown = [old, next].map(side => side.screens.get('shop'));
  assert.deepEqual(
    shown.map(one => [one.ahead, one.later.length, one.moments.map(([at]) => at)]),
    [
      [-5, 2, [0, 4, 9, 37, 42]],
      [5, 2, [0, 5, 9, 14, 42]]
    ]
  );
  assert.ok(shown.flatMap(one => one.moments).every(([, file]) => /shop/.test(path.basename(file))));
  // They stay together. The finger is on the same whole unit, although the stage of the new game is no whole number high.
  assert.equal(seen.presses.length, 1);
  assert.deepEqual(own.presses, seen.presses);
  const [again, next2] = [seen, own].map(one => one.pictures.slice(5));
  assert.deepEqual(
    next2.filter(one => again.includes(one)),
    usual.map(one => one - first + again[0])
  );
});

test('whatever steps do to a game or ask of it comes at the same moment of the scene', async t => {
  const calls = {
    tap: player => player.tap(30, 40),
    drag: player => player.drag(30, 40, 30, 60),
    press: player => player.press(ageOf),
    down: player => player.down(30, 40),
    state: async (player, seen) => seen.presses.push([await player.state('age', ageOf)]),
    async shows(player, seen) {
      assert.equal(await player.shows('Silk'), true);
      seen.presses.push([seen.looks.at(-1)]);
    }
  };
  for (const [name, call] of Object.entries(calls)) {
    const {
      sides,
      seen: [seen, own]
    } = await playShops(t, async (player, sees) => {
      await player.tapOn('Play');
      await player.wait(300);
      await call(player, sees);
      await player.step(10);
      await player.shot('end');
    });
    assert.deepEqual(
      sides.map(one => one.failures),
      [[], []],
      name
    );
    assert.equal(seen.presses[0][0], 14, name);
    assert.deepEqual(own.presses, seen.presses, name);
    assert.equal(own.pictures[0], seen.pictures[0], name);
  }
});

test('the new game goes on by the chance and the time of day of the original, whose second run has its own', async t => {
  const day = Date.UTC(2020, 0, 1),
    draws = [],
    { pages } = await playShops(
      t,
      async player => {
        await player.tapOn('Play');
        await player.step(30);
        await player.shot('shop');
      },
      {
        before(old, next, again) {
          for (const [page, at] of [
            [old, day],
            [next, day + 5000],
            [again, day + 9000]
          ])
            page.__compare.setDay(at);
          // It threw its dice once more on the way.
          vm.runInContext('Math.random()', next);
        }
      }
    );
  for (const page of pages) draws.push([...vm.runInContext('[Date.now(), Math.random()]', page)]);
  const [[now, luck], own, twin] = draws;
  assert.ok(now > day && now < day + 2000);
  // All of them show the same moments after the picture. The new game sees one more, where the original is ahead.
  assert.deepEqual(own, [now, luck]);
  assert.deepEqual([twin[0] - now, twin[1]], [9000, luck]);
});

test('a later version goes the course that the game took beside the original', async t => {
  const steps = async player => {
      await player.tapOn('Play');
      await player.step(20);
      await player.shot('shop');
      await player.tapOn('Buy');
      await player.step(30);
      await player.shot('bought');
    },
    luck = page => [...vm.runInContext('[Date.now(), Math.random()]', page)],
    {
      days,
      places,
      seen: [, own],
      pages: [, page]
    } = await playShops(t, steps),
    course = { places, isSame: true };
  assert.deepEqual(
    places.map(([at]) => at),
    ['find "Play" 1', 'shot shop 1', 'find "Buy" 1', 'shot bought 1']
  );
  const now = luck(page),
    later = await playShops(t, steps, { change: { days, course } });
  for (const side of [0, 1]) {
    assert.deepEqual(later.sides[side].failures, []);
    // The finger goes by the units of the stage that is there now, which may round another way.
    const whens = ({ presses }) => presses.map(one => one.slice(0, 2));
    assert.deepEqual(whens(later.seen[side]), whens(own));
    assert.equal(later.seen[side].pictures[0], own.pictures[0]);
    assert.deepEqual(luck(later.pages[side]), now);
  }
  // Where the course had more frames than the steps say, it makes up for them. The button has moved on meanwhile.
  const slower = places.map(([at, frames, ...rest]) => [at, frames + (/shop|Buy/.test(at) ? 6 : 0), ...rest]),
    { seen: late } = await playShops(t, steps, { change: { days, course: { places: slower, isSame: true } } });
  assert.deepEqual([late[0].pictures[0], late[1].pictures[0]], Array(2).fill(own.pictures[0] + 6));
  const [[since, , left], [before, , there]] = [late[0], own].map(one => one.presses[0]);
  assert.deepEqual([since - before, left - there], [12, 24]);
  // Without the course it goes on for as long as the steps say, and is further in its scene by what the original loaded.
  const alone = await playShops(t, steps, { change: { days } });
  assert.equal(alone.seen[0].pictures[0], own.pictures[0] + 5);
  // Steps that were changed since keep to the time and the chance of it, and their own frames count.
  const changed = await playShops(t, steps, { change: { days, course: { places, isSame: false } } }),
    clocks = list => list.map(([, , at, random]) => [Math.round(at), random]);
  assert.equal(changed.seen[0].pictures[0], alone.seen[0].pictures[0]);
  assert.deepEqual(clocks(changed.places), clocks(places));
});

test('a course knows how far it is to its next place, and leaves out those to which the steps do not come', () => {
  const places = [
      ['find "Play" 1', 10, 1000.5, 7],
      ['shot shop 1', 20, 1400, 8],
      ['find "Buy" 1', 5, 1500, 9]
    ],
    course = createCourse({ places });
  assert.equal(course.left(4), 6);
  assert.equal(course.comes('find "Play" 1', 7), 3);
  assert.deepEqual(course.goesOn('find "Play" 1'), { rest: undefined, day: 1000.5, random: 7 });
  assert.equal(course.left(12), 18);
  // At a place that the course did not have, the steps alone say how far to go.
  assert.equal(course.comes('find "Sell" 1', 30), 0);
  assert.equal(course.goesOn('find "Sell" 1'), undefined);
  assert.equal(course.left(30), Infinity);
  // One that is left out says nothing of how far it is to the next.
  assert.equal(course.comes('find "Buy" 1', 50), 0);
  assert.equal(course.left(50), Infinity);
  // Back at an earlier place.
  assert.deepEqual([course.comes('shot shop 1', 60), course.left(60)], [0, Infinity]);
  const other = createCourse({ places, isSame: false });
  assert.deepEqual(
    [other.left(0), other.comes('find "Play" 1', 1), other.goesOn('find "Buy" 1').random],
    [Infinity, 0, 9]
  );
  assert.equal(createCourse().left(3), Infinity);
});

// Break caught: “Set sail” became “开船”, and the steps press whichever of them is there. Held against the version before
// that, three ways of fourteen never ended: the course knew “开船” alone, held the game back at every place after it, and
// the steps pressed a lantern before anybody could.
test('a course goes on where a button had another name, and where only an earlier version has one more', () => {
  const places = [
      ['shows "开船" 1', 40, 1000, 7],
      ['find "开船" 1', 4, 1100, 7],
      ['find {"picture":"lamp"} 1', 120, 3000, 8],
      ['shot end 1', 60, 4000, 9]
    ],
    was = createCourse({ places });
  assert.equal(was.comes('shows "开船" 1', 40), 0);
  assert.equal(was.comes('find "Set sail" 1', 43), 1);
  assert.deepEqual(was.goesOn('find "Set sail" 1'), { rest: undefined, day: 1100, random: 7 });
  assert.equal(was.left(100), 64);
  assert.equal(was.comes('find {"picture":"lamp"} 1', 160), 4);
  // One more thing to press, and then the place that it was taken for.
  const more = createCourse({ places });
  more.comes('shows "开船" 1', 40);
  more.comes('find "Close" 1', 41);
  assert.equal(more.comes('find "开船" 1', 42), 2);
  assert.equal(more.left(44), 120);
});

test('a game that is further than the original goes less from there on', async t => {
  const {
    sides,
    seen: [seen, own]
  } = await playShops(t, async player => {
    await player.tapOn('Play');
    // One look every other frame: the original has just come there, and the new game has been there for a frame.
    await player.until('Shop');
    await player.shot('come');
    await player.tapOn('Buy');
    await player.step(10);
    await player.shot('bought');
  });
  assert.deepEqual(
    sides.map(one => one.failures),
    [[], []]
  );
  assert.deepEqual([seen.pictures[0], own.pictures[0]], [0, 1]);
  assert.deepEqual([seen.presses[0][0], own.presses[0][0]], [46, 46]);
  // The first picture of the second screen shows both in the same moment.
  const [bought, its] = sides.map((side, n) => [seen, own][n].pictures[side.screens.get('come').moments.length]);
  assert.equal(its, bought);
});

test('what moved on while a game waited is pressed where it is by then', async t => {
  const {
    sides,
    seen: [seen, own]
  } = await playShops(
    t,
    async player => {
      await player.tapOn('Play');
      await player.tapOn('Buy');
      await player.shot('bought');
    },
    // Something lies over the shop of the original for a while. The new game could press at once.
    { veiled: { old: [0, 16] } }
  );
  assert.deepEqual(
    sides.map(one => one.failures),
    [[], []]
  );
  assert.deepEqual(own.presses, seen.presses);
  const [[age, , ...place]] = seen.presses;
  assert.equal(age, 20);
  assert.deepEqual(place, [2 * age + 10, 600]);
});

// Break caught: the new game looked again and again without a frame between, and what lay over the button stayed there.
test('what comes over a thing goes away in its own time, also where the original is ready to press', async t => {
  const {
    sides,
    seen: [seen, own]
  } = await playShops(
    t,
    async player => {
      await player.tapOn('Play');
      await player.tapOn('Buy');
      await player.step(20);
      await player.shot('bought');
    },
    // The new game saw the button before that, and goes no further than the original does before it presses.
    { veiled: { new: [2, 15] } }
  );
  assert.deepEqual(
    sides.map(one => one.failures),
    [[], []]
  );
  assert.deepEqual([seen.presses[0][0], own.presses[0][0]], [4, 15]);
  // It goes less from there on, until they are together again.
  assert.equal(own.pictures[0], seen.pictures[0]);
});

test('frames that were left out for a place to which only the original comes are made up for', async t => {
  const {
    seen: [seen, own]
  } = await playShops(t, async player => {
    await player.tapOn('Play');
    await player.step(20);
    if (player.name === 'old') await player.tapOn('Silk');
    await player.step(10);
    await player.shot('shop');
    await player.step(10);
    await player.shot('end');
  });
  assert.equal(seen.pictures[0], 16 + 4 + 5 + 10);
  // It came there without the press, after all frames that the steps ask for.
  assert.equal(own.pictures[0], 21 + 10);
});

/** A side whose stage shows one button, at a place that depends on how many frames went by. */
async function sideWith(t, placeAt, more) {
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
      },
      ...more
    },
    browser = { newContext: async () => ({ newPage: async () => page, newCDPSession: async () => ({ send() {} }) }) };
  t.after(async () => (await servers[0]).close());
  const view = { width: 400, height: 400 },
    side = await openSide(browser, 'old', { root: folder(t), servers, classic: true, view, density: 1, query: '' });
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

// Break caught: steps that an agent wrote had the browser open any file of the computer, and read what it showed.
test('steps load the page of their game anew, or another address of it, and nothing else', async t => {
  const went = [],
    { side } = await sideWith(t, () => [0, 0], {
      url: () => went.at(-1),
      goto: async to => void went.push(to),
      reload: async () => void went.push(went.at(-1))
    }),
    [game] = went;
  for (const to of ['file:///etc/hosts', 'about:blank', 'https://example.com/', 'http://127.0.0.1:1/'])
    await assert.rejects(side.reload(to), /^Error: Only an address of the game can be loaded/);
  assert.deepEqual(went, [game]);
  await side.reload();
  await side.reload(`${game}?level=2`);
  // The page is there now, wherever that is.
  await side.reload();
  assert.deepEqual(went, [game, game, `${game}?level=2`, `${game}?level=2`]);
});

test('steps that nobody has read have no way to end another program', async t => {
  const file = path.join(folder(t), 'steps.mjs'),
    noted = [];
  fs.writeFileSync(
    file,
    `import whole from 'node:process';
    const ways = [process, whole, await import('node:process')].flatMap(one => [one.kill, one._kill, one._debugProcess]);
    export default player => player.shot(ways.map(one => typeof one).join());\n`
  );
  await playConfined(file, { name: 'old', shot: async name => void noted.push(name) });
  assert.deepEqual(noted, [Array(9).fill('undefined').join()]);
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
      asked.push(page.performance.now());
      return hasRoom ? new Promise(resolve => setTimeout(resolve, 5)) : new Promise(() => {});
    }
  };
  // Twenty seconds without an answer pass in twenty milliseconds.
  const { page, step } = openPage({ more: { egret7, setTimeout: (run, ms) => setTimeout(run, ms / 1000) } });
  const frames = [];
  page.requestAnimationFrame(function again() {
    frames.push(page.performance.now());
    page.requestAnimationFrame(again);
  });
  await step(3);
  assert.deepEqual(
    [asked, frames],
    [
      [0, 16, 33],
      [16, 33, 50]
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
  assert.equal(page.performance.now(), 166);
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

test('what code makes sounds from its moment to its end, and what is drawn into memory is none of that', async () => {
  const native = [],
    seen = [];
  class BaseAudioContext extends EventTarget {
    async decodeAudioData() {}
  }
  class AudioContext extends BaseAudioContext {}
  class OfflineAudioContext extends BaseAudioContext {
    async startRendering() {
      return 'drawn';
    }
  }
  class Scheduled extends EventTarget {
    constructor(context, more) {
      super();
      Object.assign(this, { context }, more);
      this.addEventListener('ended', () => seen.push([this.name, Math.round(page.performance.now())]));
    }
    start(...args) {
      native.push(['start', this.name, ...args]);
    }
    stop(...args) {
      native.push(['stop', this.name, ...args]);
    }
  }
  class OscillatorNode extends Scheduled {}
  class AudioBufferSourceNode extends Scheduled {}
  const { page, step } = openPage({
      more: { BaseAudioContext, AudioContext, OfflineAudioContext, OscillatorNode, AudioBufferSourceNode }
    }),
    context = vm.runInContext('new AudioContext()', page),
    wave = (name, more) => new OscillatorNode(context, { name, type: 'sine', frequency: { value: 440 }, ...more }),
    noise = (name, more) => new AudioBufferSourceNode(context, { name, buffer: { duration: 0.2 }, ...more });
  assert.equal(context.currentTime, 0);
  await step(6);
  assert.equal(Math.round(context.currentTime * 1000), 100);
  // Two waves of one effect, the second a moment later.
  const [first, second, hum] = [wave('first'), wave('second', { type: 'square' }), wave('hum')];
  first.start();
  first.stop(0.15);
  second.start(0.15);
  second.stop(0.25);
  hum.start();
  noise('hiss').start(0, 0.05, 0.1);
  noise('wind', { loop: true }).start();
  noise('fast', { playbackRate: { value: 2 } }).start(0.2);
  await step(12);
  assert.deepEqual(seen, [
    ['first', 150],
    ['hiss', 200],
    ['second', 250],
    ['fast', 300]
  ]);
  hum.stop();
  await step(1);
  assert.deepEqual(seen.at(-1), ['hum', 316]);
  // Each has its moment, and whether it goes round. A wave whose end was told at once has its length as well.
  assert.deepEqual(
    Array.from(page.__compare.sounds, one => Array.from(one)),
    [
      [100, 'sine 440 Hz', false, 1, 0.05],
      [150, 'square 440 Hz', false, 1, 0.1],
      [100, 'sine 440 Hz', true, 1],
      [100, '200 ms', false, 1],
      [100, '200 ms', true, 1],
      [200, '200 ms', false, 1]
    ]
  );
  assert.deepEqual(native, []);
  const memory = new OfflineAudioContext(),
    inside = new OscillatorNode(memory, { name: 'inside' });
  inside.start(0);
  inside.stop(1);
  assert.deepEqual(native, [
    ['start', 'inside', 0],
    ['stop', 'inside', 1]
  ]);
  assert.equal(await memory.startRendering(), 'drawn');
  assert.equal(page.__compare.sounds.length, 6);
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
