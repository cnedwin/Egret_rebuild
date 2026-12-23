// SPDX-License-Identifier: Apache-2.0
// The parts of `egret-migrate review` that run without a browser: how screens, words and sounds of a game written anew are
// judged against the original, how the ledger is checked, and what the command prints and ends with.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { PNG } from 'pngjs';
import { awaitDevice } from '../../tools/egret-migrate/rewrite/game-page.mjs';
import {
  compareScreens,
  compareSounds,
  compareWords,
  createEar,
  ficklePaths,
  soundGap
} from '../../tools/egret-migrate/rewrite/review-judge.mjs';
import {
  ledgerNote,
  placeNote,
  reviewPage,
  reviewText,
  soundNote,
  wordNote
} from '../../tools/egret-migrate/rewrite/review-report.mjs';
import {
  checkLedger,
  explain,
  judgeScreen,
  reviewRewrite,
  soundRecords,
  wordsUnder
} from '../../tools/egret-migrate/rewrite/review.mjs';
import { blankLedger } from '../../tools/egret-migrate/rewrite/study.mjs';

const command = fileURLToPath(new URL('../../tools/egret-migrate/bin.mjs', import.meta.url));

/** Writes files into a folder of their own, which goes away with the test. */
function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'egret5-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      typeof content === 'string' || content instanceof Uint8Array ? content : JSON.stringify(content)
    );
  }
  return dir;
}

const size = 720;
/** Writes pictures of a screen: a floor of soft waves, and boxes on it as [left, top, width, height, colour]. */
function painter(t) {
  const dir = folder(t);
  let count = 0;
  const paint = boxes => {
    const png = new PNG({ width: size, height: size });
    for (let y = 0, i = 0; y < size; y++)
      for (let x = 0; x < size; x++, i += 4) {
        const wave = Math.round(12 * Math.sin(x / 40) + 12 * Math.cos(y / 50));
        png.data.set([110 + wave, 120 + wave, 130 + wave, 255], i);
      }
    for (const [left, top, width, height, colour] of boxes)
      for (let y = top; y < top + height; y++)
        for (let x = left; x < left + width; x++) {
          const i = (y * size + x) * 4;
          // A list of colours is one that is added to what is there.
          for (let c = 0; c < 3; c++)
            png.data[i + c] = typeof colour === 'number' ? png.data[i + c] + colour : colour[c];
        }
    const file = path.join(dir, `${++count}.png`);
    fs.writeFileSync(file, PNG.sync.write(png));
    return file;
  };
  /** A screen that stands still, or one in three moments. */
  return Object.assign((...moments) => ({ picture: paint(moments[0]), later: moments.slice(1).map(paint) }), { dir });
}

const button = [300, 500, 120, 60, [230, 160, 40]],
  light = [255, 255, 210];

test('screens are the same up to edges, close with small trouble, and different where anyone sees it', t => {
  const screen = painter(t),
    old = screen([button]);
  const judge = (...boxes) => {
    const { status, regions } = compareScreens(old, screen(boxes));
    // Two edges of a button that lie apart are two places.
    return [status, ...new Set(regions.map(one => one.kind))];
  };
  const aside = by => [button[0] + by, ...button.slice(1)];
  assert.deepEqual(judge(button), ['same']);
  assert.deepEqual(judge(button, [50, 50, 1, 1, [255, 0, 0]]), ['same']);
  assert.deepEqual(judge(aside(1)), ['same']);
  assert.deepEqual(judge(aside(3)), ['close', 'moved']);
  assert.deepEqual(judge(aside(9)), ['different', 'looks']);
  assert.deepEqual(judge(), ['different', 'looks']);
  // A dot of one millimetre takes a second look, and one of two millimetres nobody misses.
  assert.deepEqual(judge(button, [100, 100, 11, 11, [255, 0, 0]]), ['close', 'looks']);
  assert.deepEqual(judge(button, [100, 100, 20, 20, [255, 0, 0]]), ['different', 'looks']);
  // No dot of a shade is far off, but the whole is.
  assert.deepEqual(judge([100, 100, 400, 300, 4], button), ['same']);
  assert.deepEqual(judge([100, 100, 400, 300, 10], button), ['close', 'shade']);
  assert.deepEqual(judge([100, 100, 400, 300, 20], button), ['different', 'shade']);
  const { regions, share } = compareScreens(old, screen([aside(3)]));
  assert.deepEqual([regions[0].moved, share > 0], [[3, 0], true]);
  assert.deepEqual(
    compareScreens(old, {
      picture: path.join(folder(t, { 'small.png': PNG.sync.write(new PNG({ width: 2, height: 2 })) }), 'small.png')
    }).sizes,
    [size, size, 2, 2]
  );
});

test('what moves by itself is held to how much it moves, and not to where it is', t => {
  const screen = painter(t),
    /** A light that has gone so far to the right. */
    at = x => [button, [x, 200, 40, 40, light]],
    still = [button];
  const old = screen(at(100), at(160), at(220)),
    judge = (...moments) => {
      const { status, regions } = compareScreens(old, screen(...moments));
      return [status, ...regions.map(one => [one.kind, one.alone].filter(Boolean).join(' '))];
    };
  assert.equal(judge(at(130), at(190), at(250))[0], 'same');
  assert.equal(judge(at(400), at(460), at(520))[0], 'same');
  assert.equal(judge(still, still, still)[0], 'different');
  assert.equal(compareScreens(screen(still, still, still), old).status, 'different');
  // It stands still in the new game at one of its places, which the first picture alone would not tell.
  assert.equal(judge(at(100), at(100), at(100))[0], 'different');
  // It came into its place some frames later, or is still on its way there, or went away a little sooner.
  const inTime = (...moments) =>
    compareScreens(screen(at(100), at(100), at(100)), screen(...moments)).regions.map(one => [
      one.kind,
      one.status,
      one.when
    ]);
  assert.deepEqual(inTime(still, at(100), at(100)), [['late', 'close', 'later']]);
  assert.deepEqual(inTime(still, still, at(100)), [['late', 'close', 'later']]);
  assert.deepEqual(inTime(at(100), at(100), still), [['late', 'close', 'sooner']]);
});

test('where the original does not look like itself, chance decides and the new game is free', t => {
  const screen = painter(t),
    cat = (x, colour) => [button, [x, 100, 60, 60, colour]],
    old = screen(cat(100, [40, 40, 40])),
    next = screen(cat(100, [240, 240, 240])),
    again = screen(cat(100, [200, 120, 40]));
  assert.equal(compareScreens(old, next).status, 'different');
  assert.equal(compareScreens(old, next, { again }).status, 'same');
  // It excuses that place only.
  assert.equal(compareScreens(old, screen([[100, 100, 60, 60, [240, 240, 240]]]), { again }).status, 'different');
  // A second run that shows something else altogether says nothing.
  const elsewhere = screen([[0, 0, size, size, [20, 60, 90]]]),
    found = compareScreens(old, next, { again: elsewhere });
  assert.deepEqual([found.status, found.apart], ['different', true]);
});

/** A described stage that holds some objects next to each other. */
const stageWith = (...children) => ({
    stage: [size, size],
    view: [0, 0, size, size],
    tree: { class: 'Stage', at: [0, 0, size, size], children }
  }),
  label = (id, text, x, y, more = {}) => ({
    class: 'eui.Label',
    id,
    text,
    at: [x, y, text.length * 20, 24],
    ink: [x, y, text.length * 20, 24],
    font: { size: 24, color: '#ffffff' },
    ...more
  });

test('words are held to what they say, where they stand and how they look', () => {
  const old = [
    label('title', 'Night lamps', 100, 40),
    label('coins', '120', 500, 40),
    label('hint', 'Tap to begin', 200, 600)
  ];
  const judge = (...next) =>
    compareWords({ told: stageWith(...old) }, { told: stageWith(...next) }).map(({ kind, words, status }) => [
      kind,
      words,
      status
    ]);
  assert.deepEqual(judge(...old), []);
  // The names of the objects do not matter. Which engine measures the letters matters little.
  assert.deepEqual(
    judge(
      ...old.map((one, i) => ({
        ...one,
        id: `other${i}`,
        ink: [one.ink[0] + 2, one.ink[1] - 1, one.ink[2] + 4, one.ink[3]]
      }))
    ),
    []
  );
  assert.deepEqual(judge(old[0], old[1]), [['missing', 'Tap to begin', 'different']]);
  assert.deepEqual(judge(...old, label('more', 'Beta', 20, 300)), [['extra', 'Beta', 'different']]);
  assert.deepEqual(judge(old[0], old[1], label('hint', 'Tap to begin', 200, 608)), [
    ['changed', 'Tap to begin', 'close']
  ]);
  assert.deepEqual(judge(old[0], old[1], label('hint', 'Tap to begin', 200, 660)), [
    ['changed', 'Tap to begin', 'different']
  ]);
  assert.deepEqual(judge(old[0], old[1], { ...old[2], font: { size: 24, color: '#ff0000' } }), [
    ['changed', 'Tap to begin', 'different']
  ]);
  // One label with words of two colours became two labels.
  assert.deepEqual(judge(old[0], old[1], label('a', 'Tap ', 200, 600), label('b', 'to begin', 280, 600)), []);
  // Where the pictures are the same, no player finds another place.
  assert.deepEqual(
    compareWords(
      { told: stageWith(...old) },
      { told: stageWith(old[0], old[1], label('hint', 'Tap to begin', 200, 608)) },
      { seen: () => 'same' }
    ),
    []
  );
});

test('words below something else are not missing, also where the original does not look like itself', t => {
  const screen = painter(t),
    over = [80, 80, 240, 80, [250, 240, 220]],
    tip = label('lblTip', 'What colour', 100, 100),
    old = { ...screen([button, over]), told: stageWith(tip) },
    next = { ...screen([button, over]), told: stageWith() },
    again = { ...screen([button, [80, 80, 240, 80, [60, 90, 160]]]), told: stageWith() };
  const { seen } = compareScreens(old, next, { again });
  assert.deepEqual(compareWords(old, next, { seen, again }), []);
  // Where the new game leaves out what the original shows there, chance excuses the picture, and the words are told.
  const bare = { ...screen([button, [80, 80, 240, 80, [250, 90, 60]]]), told: stageWith() },
    found = compareWords(old, bare, { seen: compareScreens(old, bare, { again }).seen, again });
  assert.deepEqual(
    found.map(one => [one.kind, one.words]),
    [['missing', 'What colour']]
  );
});

test('a page that turns is the same page, whether its words are words or a picture of them', t => {
  const screen = painter(t),
    /** A page so far to the right, with a line of words on it. */
    page = x => [button, [x, 100, 200, 160, [250, 240, 220]], [x + 20, 140, 100, 24, [60, 40, 30]]],
    [old, next, apart] = [
      [page(100), page(160), page(220)],
      [page(100), page(160), page(220)],
      [page(108), page(168), page(228)]
    ].map(moments => screen(...moments)),
    judge = (one, x) => {
      const { seen } = compareScreens(old, one),
        words = stageWith(label('line', 'Lamps', x + 20, 140));
      return compareWords({ told: stageWith(), late: stageWith() }, { told: words, late: words }, { seen }).map(
        note => note.kind
      );
    };
  assert.equal(compareScreens(old, next).seen([120, 140, 220, 164]), 'same');
  assert.deepEqual(judge(next, 100), []);
  // A moment later the page is elsewhere, and its words have to be looked at.
  assert.equal(compareScreens(old, apart).seen([120, 140, 228, 164]), 'moves');
  assert.deepEqual(judge(apart, 108), ['extra']);
  // Unless the original made a picture of the page, which may hold them: that is worth a look, and no more.
  const words = stageWith(label('line', 'Lamps', 128, 140)),
    folded = picture => ({ told: stageWith({ class: 'egret.Bitmap', picture, at: [100, 100, 200, 160] }) }),
    { seen } = compareScreens(old, apart),
    statusOf = (one, options) => compareWords(one, { told: words, late: words }, options).map(note => note.status);
  assert.deepEqual(statusOf(folded('(painted while running)'), { seen }), ['close']);
  assert.deepEqual(statusOf(folded('ic_letter'), { seen }), ['different']);
  assert.deepEqual(statusOf(folded('(painted while running)'), {}), ['different']);
});

test('an outline and the empty half of a mark, which only one side counts, move no words', () => {
  // The original gives the box of the letters, the new game what is drawn of them: more on the left, less on the right.
  const word = (box, stroke) => ({
      ...label('go', '开工！', box[0], box[1]),
      ...{ at: box, ink: box, font: { size: 96, color: '#ffffff', stroke: [stroke, '#000000'] } }
    }),
    judge = box =>
      compareWords({ told: stageWith(word([196, 302, 288, 96], 12)) }, { told: stageWith(word(box, 12)) }).map(
        ({ kind, off }) => [kind, off]
      );
  assert.deepEqual(judge([183, 304, 250, 114]), []);
  // Where both are as wide, both are measured alike, and the outline is no excuse for another place.
  assert.deepEqual(judge([184, 302, 288, 96]), [['changed', [-12, 0]]]);
  assert.deepEqual(
    judge([150, 304, 250, 114]).map(([kind]) => kind),
    ['changed']
  );
});

test('a new game that reports an error is different, whatever it still shows', t => {
  const screen = painter(t),
    side = (given = {}) => ({ ...screen([button]), told: stageWith(), took: 30, ...given }),
    out = path.join(folder(t), 'marks.png');
  assert.equal(judgeScreen(side(), side(), out).status, 'same');
  const judged = judgeScreen(side(), side({ errors: ['Error: no such route'] }), out);
  assert.deepEqual([judged.status, judged.errors], ['different', ['Error: no such route']]);
});

test('words that change by themselves are not missing', () => {
  const line = text => stageWith(label('talk', text, 100, 300)),
    told = (now, later) => ({ told: line(now), late: line(later) });
  const kinds = (old, next) => compareWords(old, next).map(one => one.kind);
  assert.deepEqual(kinds(told('Wel', 'Welcome'), told('Welco', 'Welcome')), []);
  assert.deepEqual(kinds(told('0:59', '0:58'), told('0:57', '0:56')), []);
  assert.deepEqual(kinds(told('Welcome', 'Welcome'), told('Wel', 'Welcome')), ['late']);
  assert.deepEqual(kinds({ told: stageWith(), late: stageWith() }, told('Welcome', 'Welcome')), ['extra']);
});

test('where the original says something else each time, any of its own words will do', () => {
  const cat = text => stageWith(label('title', 'Shop', 20, 20), label('cat', text, 100, 300)),
    [old, twin] = [cat('Meow'), cat('Purr')],
    fickle = ficklePaths([[old, twin]]);
  assert.deepEqual([...fickle.keys()], ['/Stage/cat']);
  const judge = (text, given) =>
    compareWords(
      { told: old },
      { told: cat(text) },
      { again: { told: twin }, fickle, holds: words => ['Meow', 'Purr', 'Hiss'].includes(words), ...given }
    ).map(one => [one.kind, one.status]);
  assert.deepEqual(judge('Hiss'), []);
  assert.deepEqual(judge('Woof'), [['other', 'close']]);
  assert.deepEqual(judge('Woof', { again: undefined, fickle: undefined }), [
    ['missing', 'different'],
    ['extra', 'different']
  ]);
  // A number that rolls is no chance, and neither are words that came a little sooner.
  assert.equal(ficklePaths([[cat('Score 10'), cat('Score 25')]]).size, 0);
  assert.equal(ficklePaths([[cat('Meow'), stageWith(label('title', 'Shop', 20, 20))]]).size, 0);
});

test('a screen that comes much later is worth a look', t => {
  const screen = painter(t),
    told = stageWith(label('title', 'Shop', 20, 20)),
    side = took => ({ ...screen([button]), told, took }),
    judge = took => judgeScreen(side(30), side(took), path.join(screen.dir, 'mark.png'));
  assert.deepEqual([judge(40).status, judge(40).slower], ['same', undefined]);
  assert.deepEqual([judge(90).status, judge(90).slower], ['close', 1]);
  assert.equal(fs.existsSync(path.join(screen.dir, 'mark.png')), false);
});

/** What a sound is by its loudness and quick changes, 80 times a second. `tone` tells high ones from low ones. */
const print = (seconds, tone, shape) => {
  const loud = Array.from({ length: Math.round(seconds * 80) }, (_, i) => shape(i / 80));
  return { seconds, loud, high: loud.map(value => value * tone) };
};
const bell = print(1, 0.6, at => 0.8 * Math.exp(-4 * at)),
  drum = print(1, 0.05, at => 0.8 * Math.exp(-14 * at)),
  sha = text => createHash('sha256').update(text).digest('hex');

test('a frame of the new game waits for its device and its loads, and the first loads take some frames', async t => {
  const ports = [],
    game = { time: 0 };
  let frames = 0;
  class Channel extends MessageChannel {
    constructor() {
      super();
      ports.push(this.port1);
    }
  }
  t.after(() => ports.forEach(port => port.close()));
  class Queue {
    onSubmittedWorkDone(work) {
      return work;
    }
  }
  const page = vm.createContext({
    ...{ MessageChannel: Channel, GPUQueue: Queue, fetch: async name => name },
    ...{ __compare: { step: async count => void (frames += count), real: { performance } } },
    __wingController: { runtime: { rawGame: game } }
  });
  page.window = page;
  vm.runInContext(`(${awaitDevice})()`, page);
  const { step } = page.__compare,
    wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
    device = new page.GPUQueue();
  /** How many frames pass before a request is answered that follows from some work of the device. */
  const asked = async milliseconds => {
    const from = frames;
    let came;
    device
      .onSubmittedWorkDone(wait(milliseconds))
      .then(() => page.fetch('some.json'))
      .then(() => (came = frames - from));
    for (let i = 0; came === undefined && i < 20; i++) await step(1);
    return came;
  };
  // It takes as many frames on a slow computer.
  assert.deepEqual([await asked(0), await asked(40)], [5, 5]);
  game.time = 1;
  assert.equal(await asked(0), 0);
  const at = frames,
    work = Promise.withResolvers();
  device.onSubmittedWorkDone(work.promise);
  const stepped = step(1);
  await wait(50);
  assert.equal(frames, at);
  work.resolve();
  await stepped;
  assert.equal(frames, at + 1);
});

test('a sound is known by its bytes, by the record of the project, or by how it sounds', () => {
  // Encoded anew, a sound is a little softer, begins a moment later and is not quite the same.
  const again = {
    ...bell,
    loud: [0, 0, ...bell.loud].map((value, i) => value * (i % 2 ? 0.68 : 0.72)),
    high: [0, 0, ...bell.high].map(value => value * 0.7)
  };
  assert.equal(soundGap(bell, bell), 0);
  assert.ok(soundGap(again, bell) < 1.5);
  assert.ok(soundGap(drum, bell) > 6);
  assert.equal(soundGap({ ...bell, seconds: 1.5 }, bell), Infinity);

  const ear = createEar({
    originals: [
      { name: 'bell_mp3', sha256: 'a', ...bell },
      { name: 'drum_mp3', sha256: 'b', ...drum },
      { name: 'song_mp3', sha256: 'c', ...print(42, 0.3, () => 0.5) }
    ],
    made: new Map([
      ['d', 'drum_mp3'],
      ['e', 'drum_mp3']
    ])
  });
  assert.deepEqual(ear({ sha256: 'b' }), { resource: 'drum_mp3', by: 'bytes' });
  assert.deepEqual(ear({ sha256: 'd', ...drum }), { resource: 'drum_mp3', by: 'record' });
  // The project calls it the drum, but it is the bell that sounds.
  assert.deepEqual(ear({ sha256: 'e', ...bell }), { resource: 'drum_mp3', by: 'record', replaced: true });
  assert.deepEqual(ear({ sha256: 'f', ...again }), { resource: 'bell_mp3', by: 'sound' });
  // What only is as long as one of them is not taken for it.
  assert.deepEqual(ear({ sha256: 'g', ...print(42, 0.9, at => (at % 1 < 0.1 ? 0.9 : 0)) }), { asLong: 'song_mp3' });
  assert.deepEqual(ear({ sha256: 'h', ...print(3, 0.9, () => 0.4) }), {});
});

test('the record of a project leads from the files of its slots to the sounds they were made of', t => {
  const dir = folder(t, {
    'slots.json': {
      slots: [
        { id: 'click', file: 'assets/ding.m4a' },
        { id: 'coin_mp3', file: 'assets/coin.m4a' },
        { id: 'lamp', file: 'assets/lamp.png' },
        { id: 'wind', file: 'assets/wind.m4a' }
      ]
    },
    'design/assets.json': { click: { from: 'resource/sound/tap.mp3' }, lamp: { from: 'resource/lamp.png' } },
    'assets/ding.m4a': 'ding',
    'assets/coin.m4a': 'coin',
    'assets/lamp.png': 'lamp',
    'assets/wind.m4a': 'wind'
  });
  const resources = [
    { name: 'tap_mp3', file: 'resource/sound/tap.mp3' },
    { name: 'coin_mp3', file: 'resource/sound/coin.mp3' },
    { name: 'lamp_png', file: 'resource/lamp.png' }
  ];
  assert.deepEqual(
    [...soundRecords([dir], resources)],
    [
      [sha('ding'), 'tap_mp3'],
      [sha('coin'), 'coin_mp3']
    ]
  );
});

test('sounds that answer a press must answer it, others are counted, and music is on or not', () => {
  const played = (resource, press, more = {}) => ({
      name: resource,
      resource,
      at: press * 1000,
      press,
      since: 20,
      seconds: 0.4,
      volume: 1,
      loop: false,
      ...more
    }),
    side = (sounds, on = []) => ({ sounds, presses: ['home', 'shop', 'shop close'], on: new Map([['home', on]]) }),
    song = played('song_mp3', 0, { seconds: 42, loop: true }),
    old = side(
      [song, played('tap_mp3', 1), played('tap_mp3', 2), played('tap_mp3', 3), played('coin_mp3', 2, { since: 900 })],
      [song]
    );
  const judge = (sounds, on, more) =>
    compareSounds([{ name: 'first', old, new: side(sounds, on), ...more }]).notes.map(note => [
      note.kind,
      note.sound,
      note.status
    ]);
  assert.deepEqual(judge(old.sounds, [song]), []);
  // A little late is no matter.
  assert.deepEqual(
    judge(
      old.sounds.map(one => (one.press ? { ...one, since: one.since + 200 } : one)),
      [song]
    ),
    []
  );
  assert.deepEqual(
    judge(
      old.sounds.filter(one => one.press !== 3),
      [song]
    ),
    [['silent', 'tap_mp3', 'different']]
  );
  assert.deepEqual(
    judge(
      old.sounds.filter(one => one.resource !== 'coin_mp3'),
      [song]
    ),
    [['never', 'coin_mp3', 'different']]
  );
  assert.deepEqual(judge([...old.sounds, played('tap_mp3', 1, { resource: undefined, name: 'boing.m4a' })], [song]), [
    ['own', 'boing.m4a', 'different']
  ]);
  assert.deepEqual(
    judge(
      old.sounds.map(one => ({ ...one, volume: one.resource === 'coin_mp3' ? 0.4 : 1 })),
      [song]
    ),
    [['volume', 'coin_mp3', 'close']]
  );
  assert.deepEqual(judge(old.sounds, []), [['music', undefined, 'different']]);
  // The second run of the original is silent there too: chance decides about it.
  const again = side(
    old.sounds.filter(one => one.press !== 3),
    [song]
  );
  assert.deepEqual(
    judge(
      old.sounds.filter(one => one.press !== 3),
      [song],
      { again }
    ),
    []
  );
});

test('chance may pick any words that the files of the original hold', t => {
  const holds = wordsUnder(
    folder(t, {
      'main.js': 'say("Fishing is \\u597d today, " + count + " fish");',
      'resource/talk.json': { line: 'The <font color="#f00">red</font> lamp\nis lit' },
      'resource/lamp.png': 'secret'
    })
  );
  for (const words of ['Fishingis好today,12fish', 'Theredlampislit', '99']) assert.ok(holds(words), words);
  for (const words of ['Thebluelamp', 'secret']) assert.equal(holds(words), false, words);
});

const units = [
  {
    ...{ id: 'src/Shop.ts', kind: 'view' },
    does: [
      { id: '5 press', what: 'btnBuy TOUCH_TAP' },
      { id: '9 sound', what: 'coin_mp3' }
    ]
  },
  { id: 'src/Old.ts', kind: 'view', does: [{ id: '3 press', what: 'btnOld TOUCH_TAP' }] },
  { id: 'src/ThemeAdapter.ts', kind: 'adapter', does: [] }
];
const texts = { 'src/shop.ts': `${'\n'.repeat(18)}export function openShop(id, coins) {}\n` },
  settled = {
    units: {
      'src/Shop.ts': {
        ...{ at: 'src/shop.ts', status: 'done', note: '' },
        does: {
          '5 press': { at: 'src/shop.ts:12', status: 'done' },
          '9 sound': { at: ['src/shop.ts:14-16'], status: 'changed', note: 'Plays with the purchase.' }
        }
      },
      'src/Old.ts': { status: 'dropped', note: 'Nothing leads to it.' }
    }
  };

test('the ledger is done when everything has a place in a file, or a reason', () => {
  const check = change => {
    const filled = structuredClone(settled);
    change?.(filled.units);
    return checkLedger(units, filled, file => texts[file]);
  };
  const done = check();
  // A unit that was dropped takes its things along.
  assert.deepEqual(
    [done.status, done.units, done.does, done.done, done.changed, done.dropped, done.unfinished],
    ['complete', 2, 3, 2, 1, 2, []]
  );
  assert.equal(done.done + done.changed + done.dropped, done.units + done.does);
  assert.deepEqual(
    done.reasons.map(one => [one.unit, one.thing, one.status]),
    [
      ['src/Shop.ts', '9 sound', 'changed'],
      ['src/Old.ts', undefined, 'dropped']
    ]
  );
  const press = (all, value) => Object.assign(all['src/Shop.ts'].does['5 press'], value);
  // Words that stand in the file say where as well, and stay right as lines move.
  for (const at of [
    'src/shop.ts#openShop',
    'src/shop.ts#openShop(id, coins), src/shop.ts:3',
    ['src/shop.ts#(id, coins)']
  ])
    assert.equal(check(all => press(all, { at })).status, 'complete', String(at));
  for (const [why, change] of [
    ['empty', all => press(all, { status: '' })],
    ['empty', all => delete all['src/Shop.ts'].does['5 press']],
    ['status', all => press(all, { status: 'later' })],
    ['no reason', all => press(all, { status: 'dropped', note: ' ' })],
    ['no reason', all => press(all, { status: 'changed' })],
    ['no place', all => press(all, { at: '' })],
    ['no file', all => press(all, { at: 'src/Shop.ts:12' })],
    ['no line', all => press(all, { at: 'src/shop.ts:21' })],
    ['no words', all => press(all, { at: 'src/shop.ts:3, src/shop.ts#closeShop' })],
    ['plan', all => press(all, { at: 'design/ledger.json' })]
  ]) {
    const { status, unfinished } = check(change);
    assert.deepEqual(
      [status, unfinished.map(one => [one.unit, one.thing, one.why])],
      ['incomplete', [['src/Shop.ts', '5 press', why]]]
    );
    assert.ok(ledgerNote(unfinished[0]).every(text => text.includes('src/Shop.ts > 5 press')));
  }
  assert.deepEqual(check(all => (all['src/New.ts'] = { status: 'done', at: 'src/shop.ts' })).others, ['src/New.ts']);
  // The template that `study` writes has a line for each of them, and none is done.
  assert.equal(
    checkLedger(units, JSON.parse(JSON.stringify(blankLedger(units))), file => texts[file]).unfinished.length,
    5
  );
});

test('a difference with a reason in the ledger stays in the report and is no mistake', () => {
  const found = () => ({
      screens: [
        { name: 'home', status: 'same', file: 'home' },
        { name: 'rank', status: 'different', file: 'rank' },
        { name: 'credits', status: 'missing', on: 'old', file: 'credits' },
        { name: 'shop', status: 'different', file: 'shop' }
      ],
      sounds: {
        status: 'different',
        notes: [
          { kind: 'volume', status: 'different', sound: 'tap_mp3', decibels: -6, old: 1, new: 0.5 },
          { kind: 'music', status: 'different', old: ['song_mp3'], new: [], screens: ['shop'] }
        ],
        old: [],
        new: []
      },
      states: [{ name: 'coins', status: 'different', old: 1, new: 2 }]
    }),
    reasons = {
      rank: 'The button hides itself again.',
      credits: 'The page stood empty.',
      tap_mp3: 'Follows the volume that the player set.',
      song_mp3: 'The shop is quiet.',
      coins: 'The gift is paid out at once.',
      home: 'Looked otherwise once.',
      shop: ' '
    };
  const seen = found();
  assert.deepEqual(explain(seen, reasons), ['home', 'shop']);
  assert.deepEqual(
    [...seen.screens, ...seen.sounds.notes, ...seen.states].map(one => one.status),
    ['same', 'explained', 'explained', 'different', 'explained', 'explained', 'explained']
  );
  assert.equal(seen.sounds.status, 'close');
  // Several steps files put their names before those of their screens, one alone does not.
  const of = (name, steps) => ({ name, steps, status: 'different' }),
    played = (...list) => ({ screens: list, states: [], sounds: { status: 'same', notes: [] }, steps: ['tour'] }),
    alone = played(of('rank', 'tour')),
    many = played(of('tour: rank', 'tour'), of('play: rank', 'play'));
  assert.deepEqual(explain(alone, { 'tour: rank': 'Meant.', 'play: end': 'Not played now.', shop: 'Gone.' }), ['shop']);
  assert.equal(alone.screens[0].purpose, 'Meant.');
  assert.deepEqual(explain(many, { 'tour: rank': 'Meant.' }), []);
  assert.deepEqual(
    many.screens.map(one => one.status),
    ['explained', 'different']
  );
  // Without a reason everything is what it was.
  const bare = found();
  assert.deepEqual(explain(bare), []);
  assert.deepEqual(bare, found());

  const count = status => seen.screens.filter(one => one.status === status).length,
    result = {
      status: 'different',
      view: '720x1280@1',
      ledger: { ...checkLedger(units, settled, file => texts[file]), idle: ['home', 'shop'] },
      screens: {
        ...Object.fromEntries(
          ['same', 'close', 'explained', 'different', 'missing'].map(status => [status, count(status)])
        ),
        list: seen.screens
      },
      ...{ sounds: seen.sounds, states: seen.states },
      ...{ errors: { old: [], new: [] }, failures: { old: [], new: [] } }
    },
    text = reviewText(result);
  assert.match(text, /1 screens are the same, 0 close, 2 different on purpose, 1 different, 0 missing/);
  assert.match(
    text,
    /# rank: different on purpose\nold-rank\.png new-rank\.png\n- on purpose: The button hides itself again\./
  );
  assert.match(text, /# credits: different on purpose, only the old side showed it/);
  assert.match(text, /volume 1 → 0\.5\. On purpose: Follows the volume/);
  assert.match(text, /coins is 2, and 1 in the original\. On purpose: The gift/);
  assert.match(text, /# Reasons for a difference that is not there\n- home\n- shop/);
  assert.ok(text.indexOf('# shop: different') < text.indexOf('# rank:'));
  assert.match(reviewPage(result), /<section class="explained">[^]*有意为之：The button hides itself again/);
});

test('every finding is told in English and in Chinese', () => {
  const word = { words: 'Shop', at: [20, 30], object: '#title "Shop"' },
    place = { at: [0, 0, 80, 40], old: ['#title "Shop"'], new: [] },
    presses = [{ part: 'first', press: 'shop' }];
  const notes = [
    ...['missing', 'extra', 'late', 'other'].map(kind => wordNote({ ...word, kind })),
    wordNote({ ...word, kind: 'missing', sometimes: true }),
    wordNote({ ...word, kind: 'extra', inPicture: true }),
    wordNote({ ...word, kind: 'running', now: 'Sho' }),
    wordNote({
      ...word,
      kind: 'changed',
      off: [4, 0],
      width: [80, 100],
      height: [24, 40],
      color: ['#ffffff', '#ff0000'],
      alpha: [1, 0.5]
    }),
    ...['looks', 'chance', 'late'].map(kind => placeNote({ ...place, kind, pixels: 12 })),
    ...[{ when: 'sooner' }, { when: 'later', more: 1 }, { when: 'later', more: 3 }].map(more =>
      placeNote({ ...place, kind: 'late', ...more })
    ),
    placeNote({ ...place, kind: 'moved', moved: [3, 0] }),
    placeNote({ ...place, kind: 'shade', shades: ['#102030', '#203040'] }),
    placeNote({ ...place, kind: 'scattered', count: [3, 4] }),
    ...[{ alone: 'old' }, { alone: 'new' }, { large: true }, { status: 'different' }, {}].map(more =>
      placeNote({ ...place, kind: 'moves', status: 'close', ...more })
    ),
    ...['silent', 'uncalled'].map(kind => soundNote({ kind, sound: 'tap_mp3', presses })),
    ...['never', 'own', 'replaced'].map(kind => soundNote({ kind, sound: 'tap_mp3', times: 1, seconds: 0.5 })),
    soundNote({ kind: 'volume', sound: 'tap_mp3', decibels: -6, old: 1, new: 0.5 }),
    soundNote({ kind: 'times', sound: 'tap_mp3', old: 9, new: 1 }),
    soundNote({ kind: 'music', old: ['song_mp3'], new: [], screens: ['home'] })
  ];
  for (const [en, zh] of notes) {
    assert.match(zh, /\p{Script=Han}/u);
    assert.doesNotMatch(en, /\p{Script=Han}|undefined|NaN/u);
    assert.doesNotMatch(zh, /undefined|NaN/);
  }
  assert.equal(new Set(notes.map(([en]) => en)).size, notes.length);
});

test('the command ends with an error until every entry of the ledger is settled', async t => {
  const study = folder(t, { 'ledger.json': { schemaVersion: 1, page: {}, units, resources: [] } }),
    game = folder(t, {
      'wing.project.json': {},
      'index.html': '<canvas></canvas>',
      'src/shop.ts': 'line\n'.repeat(19)
    }),
    out = folder(t);
  const review = name => {
    const { status, stdout } = spawnSync(
      process.execPath,
      [command, 'review', '--study', study, '--game', game, '--out', path.join(out, name)],
      { encoding: 'utf8' }
    );
    return { exit: status, ...JSON.parse(stdout) };
  };
  const bare = review('bare');
  assert.deepEqual([bare.exit, bare.status, bare.ledger.status], [1, 'not compared', 'incomplete']);
  assert.ok(bare.ledger.missing.endsWith(path.join('design', 'ledger.json')), bare.ledger.missing);

  const file = path.join(game, 'design', 'ledger.json'),
    write = value => (
      fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, JSON.stringify(value))
    );
  write({ units: { ...settled.units, 'src/Old.ts': { status: 'dropped' } } });
  const half = review('half');
  assert.deepEqual([half.exit, half.ledger.open], [1, ['src/Old.ts: it was dropped without a reason']]);
  write(settled);
  const whole = review('whole');
  assert.deepEqual([whole.exit, whole.ledger.status, whole.ledger.open], [0, 'complete', []]);

  const result = JSON.parse(fs.readFileSync(path.join(out, 'half', 'review.json'), 'utf8'));
  assert.equal(fs.readFileSync(path.join(out, 'half', 'review.txt'), 'utf8'), reviewText(result));
  assert.equal(fs.readFileSync(path.join(out, 'half', 'index.html'), 'utf8'), reviewPage(result));
  assert.match(reviewText(result), /- src\/Old\.ts: it was dropped without a reason/);
  assert.match(reviewPage(result), /没有说明原因/);

  const given = { study, game, out: path.join(out, 'never') };
  await assert.rejects(reviewRewrite({ ...given, out }), { code: 'REVIEW_OUTPUT' });
  await assert.rejects(reviewRewrite({ ...given, study: game }), { code: 'REVIEW_INPUT' });
  await assert.rejects(reviewRewrite({ ...given, game: out }), { code: 'REVIEW_INPUT', message: /Wing project/ });
  fs.writeFileSync(file, '{');
  await assert.rejects(reviewRewrite(given), { code: 'REVIEW_LEDGER' });
});
