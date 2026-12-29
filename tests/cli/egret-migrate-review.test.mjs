// SPDX-License-Identifier: Apache-2.0
// The parts of `egret-migrate review` that run without a browser: how screens, words and sounds of a game written anew are
// judged against the original, how the ledger is checked, and what the command prints and ends with. Two games that are
// played here have a browser of small stand-ins.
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
import { createFileNames } from '../../tools/egret-migrate/compare.mjs';
import { awaitDevice, hearRefusals } from '../../tools/egret-migrate/rewrite/game-page.mjs';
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
  plainNotes,
  reviewPage,
  reviewText,
  soundNote,
  wordNote
} from '../../tools/egret-migrate/rewrite/review-report.mjs';
import {
  agrees,
  breaks,
  callsIn,
  checkLedger,
  coursesIn,
  explain,
  judgeScreen,
  keepCourses,
  playSides,
  reviewChange,
  reviewRewrite,
  soundRecords,
  wordsUnder,
  turnedOnce,
  onItsSide
} from '../../tools/egret-migrate/rewrite/review.mjs';
import { createForecast, createLive } from '../../tools/egret-migrate/rewrite/live.mjs';
import { blankLedger } from '../../tools/egret-migrate/rewrite/ledger.mjs';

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
/**
 * Writes pictures of a screen: a floor of soft waves, and boxes on it as [left, top, width, height, colour]. One with a
 * smaller `scale` takes less time.
 */
function painter(t, scale = 1) {
  const dir = folder(t),
    side = size * scale;
  let count = 0;
  const paint = boxes => {
    const png = new PNG({ width: side, height: side });
    for (let y = 0, i = 0; y < side; y++)
      for (let x = 0; x < side; x++, i += 4) {
        const wave = Math.round(12 * Math.sin(x / scale / 40) + 12 * Math.cos(y / scale / 50));
        png.data.set([110 + wave, 120 + wave, 130 + wave, 255], i);
      }
    for (const [left, top, width, height, colour] of boxes) {
      const [first, highest, last, lowest] = [left, top, left + width, top + height].map(at => Math.round(at * scale));
      for (let y = highest; y < lowest; y++)
        for (let x = first; x < last; x++) {
          const i = (y * side + x) * 4;
          // A list of colours is one that is added to what is there.
          for (let c = 0; c < 3; c++)
            png.data[i + c] = typeof colour === 'number' ? png.data[i + c] + colour : colour[c];
        }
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
  // A panel of the original ends within the last row of a phone. One that fills it is no difference that anybody sees.
  const last = size - 1;
  assert.deepEqual(judge(button, [0, last, size, 1, [0, 0, 0]], [last, 0, 1, size, [0, 0, 0]]), ['same']);
  assert.deepEqual(judge(button, [0, last - 3, size, 4, [0, 0, 0]]), ['different', 'looks']);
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

test('the picture of the marks still shows the screen below them', t => {
  const screen = painter(t),
    out = path.join(screen.dir, 'marks.png'),
    /** The colours of the button and of the floor beside it. */
    marked = (old, next) => {
      compareScreens(old, next, { out });
      const { data } = PNG.sync.read(fs.readFileSync(out)),
        at = (x, y) => [...data.subarray((y * size + x) * 4, (y * size + x) * 4 + 3)];
      return [at(360, 530), at(100, 100)];
    },
    apart = (one, other) => one.reduce((sum, value, c) => sum + Math.abs(value - other[c]), 0),
    cast = shade => [button, [0, 0, size, size, shade]];
  // The whole screen changes by itself, and both games are alike in all three moments together.
  const [moving, floor] = marked(screen(cast(0), cast(40), cast(80)), screen(cast(40), cast(80), cast(0)));
  assert.ok(floor[2] > floor[0] + 20, `blue lies over it: ${floor}`);
  assert.ok(apart(moving, floor) > 100, `the button stands out: ${moving} on ${floor}`);
  const [wrong, right] = marked(screen([button]), screen([]));
  assert.ok(wrong[0] > 200 && wrong[2] < 80, `red: ${wrong}`);
  assert.ok(apart(right, [0, 0, 0]) > 60 && right[0] <= right[2], `the rest is dark, and can be seen: ${right}`);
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

test('what goes by the clock of a page is seen where the clock of the other page is as far', t => {
  const screen = painter(t),
    /** An island that floats, slowly enough to be at rest in the pictures of one screen. */
    at = x => screen(...Array(3).fill([button, [x, 200, 40, 40, light]])),
    [old, behind] = [at(100), at(80)],
    seen = ({ picture }) => ({ ...behind, moments: [[20, picture]] });
  assert.equal(compareScreens(old, behind).status, 'different');
  assert.equal(compareScreens(old, seen(at(100))).status, 'same');
  assert.equal(compareScreens(seen(at(100)), old).status, 'same');
  // Something else in that one more picture excuses nothing.
  assert.equal(compareScreens(old, seen(at(300))).status, 'different');
});

test('a light that runs by the clock of its page is held to that, and not to when the page was opened', t => {
  const screen = painter(t, 0.5),
    /** A wide light that runs over the title again and again. `spot` is something else. */
    paint = (clock, ...spot) => screen([button, [10 + 10 * (clock % 50), 150, 200, 160, light], ...spot]).picture,
    /** A page whose clock began at `clock`, seen at some more frames than the usual three. */
    page = (clock, more, { ahead, draw = now => paint(now) } = {}) => {
      const moments = [0, 9, 42, ...more].map(at => [at, draw(clock + at, at)]);
      return { picture: moments[0][1], later: [moments[1][1], moments[2][1]], moments, ahead };
    },
    [old, again] = [page(20, [32]), page(22, [])],
    judge = (next, first = old, second = again) => {
      const { status, regions } = compareScreens(first, next, { again: second });
      return [status, ...regions.map(one => [one.kind, one.alone, one.when].filter(Boolean).join(' '))];
    };
  // The new page was opened ten frames later. Without more pictures nobody could tell.
  assert.equal(judge(page(10, []))[0], 'different');
  assert.deepEqual(
    judge(page(10, [10, 19], { ahead: 10 })).map(one => one.split(' ')[0]),
    ['close', 'late']
  );
  // A quick one is seen in places to which the clock of the other page does not come, whichever of them is behind.
  const shown = new Map(),
    quick = clock => {
      const picture = shown.get(clock) ?? screen([button, [10 + 10 * (clock % 60), 150, 40, 160, light]]).picture;
      shown.set(clock, picture);
      return picture;
    },
    behind = ahead => page(10, [10, 19], { ahead, draw: quick }),
    further = ahead => page(20, [32], { ahead, draw: quick }),
    twin = began => page(began + 2, [], { draw: quick });
  assert.deepEqual(judge(behind(10), further(), twin(20)), ['close', 'late later']);
  assert.deepEqual(judge(further(-10), behind(), twin(10)), ['close', 'late sooner']);
  // Where nobody took more than the usual three pictures, those decide.
  const usual = one => ({ ...one, moments: undefined });
  assert.equal(judge(usual(further(-10)), usual(behind()), twin(10))[0], 'different');
  // A light that runs by another clock, does not run at all or has another colour is still seen.
  const red = clock => screen([button, [10 + 10 * (clock % 50), 150, 200, 160, [255, 60, 60]]]).picture;
  assert.equal(judge(page(4, [10, 19], { ahead: 10 }))[0], 'different');
  assert.equal(judge(page(10, [10, 19], { ahead: 10, draw: () => paint(0) }))[0], 'different');
  assert.equal(judge(page(10, [10, 19], { ahead: 10, draw: red }))[0], 'different');
  // So is something else that only one of them shows, although the clock of the other one was never there.
  const flash = (clock, at) => paint(clock, ...(at === 9 ? [[400, 560, 200, 120, [255, 60, 60]]] : []));
  assert.equal(judge(page(10, [10, 19], { ahead: 10, draw: flash }))[0], 'different');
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

test('chance picks which picture is there, and not whether there is one', t => {
  const screen = painter(t, 0.5),
    bare = { ...screen([button]), told: stageWith() },
    card = (name, colour, at = [100, 100, 60, 90]) => ({
      ...screen([button, [...at, colour]]),
      told: stageWith({ class: 'Sprite', id: 'card', picture: name, at })
    }),
    old = { ...card('fox_png', [240, 120, 20]), density: 0.5 },
    next = card('cat_png', [20, 200, 90]),
    judge = (other, more) => {
      const { status, regions } = compareScreens(old, other, { again: card('owl_png', [40, 60, 200]), ...more });
      return [status, ...regions.map(one => one.kind)];
    };
  assert.deepEqual(judge(next), ['same']);
  assert.deepEqual(judge(bare), ['different', 'looks']);
  assert.deepEqual(compareScreens(old, bare, { again: card('owl_png', [40, 60, 200]) }).regions[0].old, [
    '#card fox_png'
  ]);
  // Where one run of the original has no card, the new game may have none.
  assert.deepEqual(judge(bare, { again: bare }), ['same']);
  // One card is smaller than the other.
  assert.deepEqual(judge(card('ant_png', [90, 20, 90], [105, 107, 45, 70])), ['same']);
  // A star that twinkles by chance is dark for a moment.
  assert.deepEqual(judge(bare, { again: card('fox_png', [250, 220, 180]) }), ['same']);
  // Two versions of one game throw the same dice, so another card comes from the change.
  assert.deepEqual(judge(next, { isChange: true }), ['close', 'chance']);
  assert.deepEqual(judge(bare, { isChange: true }), ['different', 'looks']);
  assert.deepEqual(judge(old, { isChange: true }), ['same']);
  const speck = { ...old, ...screen([button, [100, 100, 60, 90, [240, 120, 20]], [120, 120, 4, 4, light]]) };
  assert.deepEqual(judge(speck, { isChange: true }), ['same']);
});

test('a board that chance fills may hold any of its pieces in each of its places', t => {
  const screen = painter(t, 0.5),
    COLOURS = { bun: [240, 200, 120], tart: [200, 30, 60], pie: [90, 140, 40], plum: [90, 40, 140], '-': undefined },
    /** Six places on a board, and an order beside it that shows two of the same pieces. */
    board = (pieces, { order = 'bun tart', wide = 80, slot = name => ({ picture: name }), colours = COLOURS } = {}) => {
      const places = [
        ...pieces
          .split(' ')
          .map((name, i) => ['cake', name, [40 + (i % 3) * 200, 40 + Math.floor(i / 3) * 200, wide, wide]]),
        ...order.split(' ').map((name, i) => ['wish', name, [40 + i * 120, 520, 60, 60]])
      ].filter(([, name]) => COLOURS[name]);
      return {
        ...screen(places.map(([, name, at]) => [...at, colours[name]])),
        density: 0.5,
        told: stageWith(...places.map(([id, name, at]) => ({ class: 'Sprite', id, ...slot(name), at })))
      };
    },
    old = board('bun tart bun tart bun tart'),
    again = board('tart tart bun bun tart tart'),
    judge = (next, second = again, more) => {
      const { status, regions, apart } = compareScreens(old, next, { again: second, ...more });
      return [status, ...regions.map(one => one.kind), ...(apart ? ['apart'] : [])];
    };
  // In three of the six places both runs have the same piece, and that is chance as well.
  assert.deepEqual(judge(board('bun bun tart tart tart bun')), ['same']);
  // Two slots may be made of one picture. What the original calls it counts.
  const slot = name => ({ picture: `${name}-whole`, called: name });
  assert.deepEqual(judge(board('bun bun tart tart tart bun', { slot })), ['same']);
  // A piece that chance never picked, an empty place and one with a smaller piece are still told.
  for (const [pieces, more] of [
    ['bun bun pie tart bun tart'],
    ['bun - bun tart bun tart'],
    ['bun bun bun tart bun tart', { wide: 40 }]
  ])
    assert.equal(judge(board(pieces, more))[0], 'different', pieces);
  // Where one run has a piece that the other one has not, the two do not show all that chance can deal. Then one piece that
  // neither has is no wonder, and nothing but such pieces is.
  const rare = board('tart tart bun bun tart plum');
  assert.equal(judge(board('bun bun pie tart bun tart'), rare)[0], 'same');
  assert.equal(judge(board('pie pie pie pie pie pie'), rare)[0], 'different');
  // So is the right piece in a wrong colour.
  const alone = { order: '-' },
    pale = board('bun tart bun tart bun tart', { ...alone, colours: { ...COLOURS, bun: COLOURS.pie } }),
    twin = board('tart tart bun bun tart tart', alone);
  assert.equal(compareScreens(board('bun tart bun tart bun tart', alone), pale, { again: twin }).status, 'different');
  // The order is no board, although it shows the same pieces.
  assert.deepEqual(judge(board('bun tart bun tart bun tart', { order: 'tart bun' })), ['different', 'looks', 'looks']);
  // Without any place that differs between the two runs nothing says that chance fills the board.
  assert.equal(judge(board('bun bun tart tart tart bun'), old)[0], 'different');
  // The next version of a rewrite throws the same dice.
  assert.deepEqual(
    [...new Set(judge(board('bun bun tart tart bun tart'), again, { isChange: true }))],
    ['close', 'chance']
  );
  // A board may be most of the screen, and is the same board all the same.
  const wide = { wide: 190, order: '-' },
    [first, second, third] = [
      'bun tart bun tart bun tart',
      'tart bun tart bun tart bun',
      'bun bun bun bun bun bun'
    ].map(pieces => board(pieces, wide));
  assert.deepEqual(compareScreens(first, third, { again: second }).status, 'same');
  assert.equal(
    compareScreens(first, { ...third, told: undefined }, { again: { ...second, told: undefined } }).apart,
    true
  );
  // One thing that is as large is another screen.
  const [day, night] = ['bun', 'tart'].map(name => ({
    ...screen([[0, 0, size, size, COLOURS[name]]]),
    density: 0.5,
    told: stageWith({ class: 'Sprite', id: 'cake', picture: name, at: [0, 0, size, size] })
  }));
  assert.equal(compareScreens(day, night, { again: night }).apart, true);
});

test('things without a name are of one kind by what holds them, and what lies below a piece is none', t => {
  const screen = painter(t, 0.5),
    /** A row of pieces, each on a tile, of which nothing has a name. */
    row = (...pieces) => {
      const at = i => [40 + i * 130, 100, 80, 80];
      return {
        ...screen(pieces.map((colour, i) => [...at(i), colour])),
        density: 0.5,
        told: stageWith({
          ...{ class: 'Board', at: [0, 0, size, 300] },
          children: pieces.flatMap((colour, i) =>
            ['tile_png', `${colour}_png`].map(picture => ({ class: 'egret.Bitmap', picture, at: at(i) }))
          )
        })
      };
    },
    [red, blue] = [
      [220, 30, 30],
      [30, 60, 220]
    ],
    old = row(red, red, blue, blue, red),
    judge = next => compareScreens(old, next, { again: row(blue, red, red, blue, blue) }).status;
  assert.equal(judge(row(red, blue, red, red, red)), 'same');
  // The tile lies in every place in both runs, so chance never picked it.
  const tiles = { ...screen([0, 1, 2, 3, 4].map(i => [40 + i * 130, 100, 80, 80, [120, 120, 120]])), density: 0.5 };
  tiles.told = structuredClone(old.told);
  tiles.told.tree.children[0].children = tiles.told.tree.children[0].children.filter(one => one.picture === 'tile_png');
  assert.equal(judge(tiles), 'different');
});

test('chance deals some pictures to some places, and says nothing about any other', t => {
  // Break caught: places in which both runs differ were free, so that a whole board could show pictures of something
  // else, or none that anybody could see. And one heart that chance broke made all hearts and the goal above a board free.
  const screen = painter(t, 0.5),
    COLOURS = {
      ...{ bun: [240, 200, 120], tart: [200, 30, 60], pie: [30, 160, 90], moon: [10, 10, 240] },
      ...{ full: [220, 30, 50], empty: [70, 70, 70] }
    },
    stage = (things, colours = COLOURS) => ({
      ...screen(things.map(([, name, at]) => [...at, colours[name] ?? [0, 0, 0]])),
      density: 0.5,
      told: stageWith(...things.map(([id, picture, at]) => ({ class: 'Bitmap', ...(id && { id }), picture, at })))
    }),
    /** Three in a row, as large as they are. */
    inRows = (id, names, wide) =>
      names.split(' ').map((name, i) => [id, name, [20 + (i % 3) * 220, 20 + Math.floor(i / 3) * 220, wide, wide]]),
    judge = (all, next) => {
      const [old, again] = all.map(one => stage(one)),
        { status, regions, apart } = compareScreens(old, next, { again });
      assert.equal(apart, undefined);
      return [status, ...regions.map(one => one.kind)];
    };
  for (const wide of [200, 80]) {
    // Both runs agree in none of the nine places.
    const runs = ['bun tart pie bun tart pie bun tart pie', 'tart pie bun tart pie bun tart pie bun'].map(names =>
        inRows('cake', names, wide)
      ),
      told = (names, colours) => judge(runs, stage(inRows('cake', names, wide), colours))[0];
    assert.equal(told('pie bun tart pie tart bun bun tart pie'), 'same');
    assert.equal(told('moon moon moon moon moon moon moon moon moon'), 'different');
    // The names are right, and all of them are black. One that is lit just now is nothing.
    assert.equal(told('pie bun tart pie tart bun bun tart pie', {}), 'different');
    assert.equal(told('moon bun tart pie tart bun bun tart pie'), 'same');
  }
  const cards = names => inRows('card', names, 200);
  assert.equal(judge([cards('bun tart pie'), cards('tart pie bun')], stage(cards('moon moon moon')))[0], 'different');
  // Chance deals three out of many here, so that three more which nobody has seen yet are no wonder.
  assert.equal(judge([cards('bun tart pie'), cards('full empty moon')], stage(cards('sun star sky')))[0], 'same');
  // Two hearts are whole in both runs. That chance broke the last one says nothing about them.
  const hearts = names => inRows('heart', names, 60);
  assert.deepEqual(judge([hearts('full full full'), hearts('full full empty')], stage(hearts('empty empty empty'))), [
    ...['different', 'looks', 'looks']
  ]);
  // Nothing here has a name. What is to be gathered stands above the board, and is smaller than the pieces on it.
  const board = (goal, names) => [[undefined, goal, [600, 640, 70, 70]], ...inRows(undefined, names, 100)];
  assert.deepEqual(
    judge(
      [board('bun', 'bun tart pie bun tart pie'), board('bun', 'tart tart pie pie bun pie')],
      stage(board('tart', 'pie bun tart tart pie bun'))
    ),
    ['different', 'looks']
  );
});

/**
 * What the review says of three screens: two runs of the original and the new game. A screen is a list of things that have no
 * names, each a picture, a colour and a place. A thing without a colour is hollow and hides nothing.
 */
function tableOf(t) {
  const screen = painter(t, 0.5),
    COLOURS = {
      ...{ a: [220, 30, 30], b: [30, 60, 220], c: [30, 160, 60], d: [240, 210, 40], e: [150, 40, 200] },
      ...{ f: [40, 200, 210], home: [250, 250, 250], shop: [20, 20, 20] }
    };
  return (runs, more = () => ({})) => {
    const [old, again, next] = runs.map((things, run) => {
      const { light = 1, times = 1, lit = -1 } = more(run);
      return {
        ...screen(
          things.flatMap(([, colour, at], i) =>
            colour
              ? [
                  [
                    ...at,
                    (COLOURS[colour] ?? [200, 150, 120]).map(value => Math.round(value * (i === lit ? 1 : light)))
                  ]
                ]
              : []
          )
        ),
        density: 0.5,
        told: stageWith(
          ...things.flatMap(([picture, , at]) =>
            Array.from({ length: times }, () => ({ class: 'Sprite', picture, at }))
          )
        )
      };
    });
    return compareScreens(old, next, { again }).status;
  };
}

test('chance may deal piles, colours and clothes, and moves nothing that has a place of its own', t => {
  // Break caught: a card below another one, a balloon with a colour of its own and a coat over a body were held against a
  // right game. And two buttons beside a board of their size could change places unseen.
  const judge = tableOf(t),
    thrown = (make, ...runs) => judge(runs.map(names => names.split(' ').flatMap(make)));
  // The shape of a balloon is one throw, and its colour another one.
  const balloon = ([shape, colour], i) => [[`balloon-${shape}`, colour, [10 + i * 140, 100, 100, 150]]];
  assert.equal(thrown(balloon, 'aa bb cc ad ba', 'bc ca ab ce af', 'cd ae bd bf cb'), 'same');
  // A coat lies over each body.
  const doll = ([body, coat], i) =>
    [`body-${body}`, `coat-${coat}`].map(name => [name, name.slice(5), [10 + i * 170, 100, 130, 180]]);
  assert.equal(thrown(doll, '1a 2b 3c 1d', '2c 3a 1b 3e', '3d 1e 2f 2a'), 'same');
  // Of two cards in one place only the upper one is seen, and a card may have been the lower one each time.
  const pile = (names, i) =>
    [...names].map(name => [`tile-${name}`, name, [20 + (i % 3) * 230, 20 + Math.floor(i / 3) * 230, 180, 180]]);
  assert.equal(thrown(pile, 'ab bc cd da ef af', 'cb dc bd ac fe bf', 'fc ed ba cb af ea'), 'same');
  assert.equal(thrown(pile, 'ab bc cd da ef af', 'cb dc bd ac fe be', 'ac ed ba cb af eb'), 'same');
  // Nothing has a name here. Two buttons stand above the board, as large as its pieces.
  const board = (buttons, names) => [
    ...buttons.map((name, i) => [name, name, [100 + i * 350, 20, 140, 140]]),
    ...[...names].map((name, i) => [name, name, [30 + (i % 3) * 230, 200 + Math.floor(i / 3) * 170, 140, 140]])
  ];
  for (const names of ['bcacabbac', 'abcabcabc']) {
    const [right, wrong] = [
      ['home', 'shop'],
      ['shop', 'home']
    ].map(buttons =>
      judge([board(['home', 'shop'], 'abcabcabc'), board(['home', 'shop'], 'bcabcabca'), board(buttons, names)])
    );
    assert.deepEqual([right, wrong], ['same', 'different'], names);
  }
  // A veil hides nearly all of it. The new game tells of each piece twice, as a thing and as the part that draws it, and
  // has the luck of the first run, so that the piece which is lit is a mistake.
  const veiled = lit =>
    judge([board([], 'abcabcabc'), board([], 'bcabcabca'), board([], 'abcabcabc')], run => ({
      ...{ light: 0.04, times: run === 2 ? 2 : 1 },
      ...(run === 2 && { lit })
    }));
  assert.deepEqual([veiled(-1), veiled(4)], ['same', 'different']);
});

test('what lies below or around what chance deals is held to what it was', t => {
  // Break caught: once the piece in a place had changed, all of that place was free, with the tile below it and the frame
  // around it. The frame was taken for the piece as well, as it lies on top, and a right game was blamed.
  const judge = tableOf(t),
    /** A board of so many columns, `layers` of which gives what lies in a place, each a picture, a colour and how wide. */
    board = (names, wide, layers) =>
      [...names].flatMap((name, i) =>
        layers(name, i).map(([picture, colour, size]) => {
          const [x, y] = [i % wide, Math.floor(i / wide)].map(at => 10 + ((at + 0.5) * 700) / wide - size / 2);
          return [picture, colour, [x, y, size, size]];
        })
      ),
    [five, others, next] = ['abcde', 'bcdea', 'cdeab'].map(row => row.repeat(5)),
    // Both runs have the same piece in the eighth place by chance, and the new game another one.
    again = others.slice(0, 7) + five[7] + others.slice(8);
  // A frame around that place is much larger than a piece. Another one is too large to lie in one pile with it, but for the
  // ice between them.
  for (const layers of [
    (name, i) => [[name, name, 90], ...(i === 7 ? [['frame', '', 134]] : [])],
    (name, i) => [['tile', 'shop', 110], [name, name, 56], ['ice', '', 108], ...(i === 7 ? [['frame', '', 130]] : [])]
  ])
    assert.equal(judge([five, again, next].map(names => board(names, 5, layers))), 'same');
  // Tiles of another picture are a mistake, whatever lies on them, and tiles that are not there are told as well.
  const tiled = (tile, colour) => name => [...(tile ? [[tile, colour, 196]] : []), [name, name, 160]],
    small = tile =>
      judge(['abcdef', 'bcafde', 'cfdbae'].map((names, i) => board(names, 3, i < 2 ? tiled('tile', 'home') : tile)));
  assert.deepEqual([tiled('tile', 'home'), tiled('stone', 'shop'), tiled()].map(small), ['same', 'different', 'close']);
  // The frame of a card tells how rare it is, and who is on it is one of many. Nobody has seen the frames of the new game.
  const card = (kinds, colours) => (name, i) => [
      [`card-${kinds[i]}`, colours, 130],
      [`man-${name}`, name, 90]
    ],
    drawn = kinds =>
      judge([
        board('abcdefabcd', 5, card('1121112111', 'home')),
        board('fedcbafedc', 5, card('2111211121', 'home')),
        board('cafebdcafe', 5, card(kinds, 'shop'))
      ]);
  assert.equal(drawn('xxxxxxxxxx'), 'different');
  // Dice that nobody throws show one piece all over. A game that dresses all pieces alike each time means that.
  const plain = names => board(names, 5, name => [[name, name, 90]]);
  assert.deepEqual(
    [
      [five, others, next],
      [five, others, 'a'.repeat(25)],
      ['aaaaaa', 'bbbbbb', 'aaaaaa']
    ].map(runs => judge(runs.map(plain))),
    ['same', 'different', 'same']
  );
  // The goal stands beside the board, as large as a piece. Both runs have all pieces, so that one which neither has is none.
  const goal = picture => [[picture, picture === 'x' ? 'home' : picture, [560, 600, 90, 90]]],
    wished = picture =>
      judge(
        [five, others, next].map((names, i) => [
          ...board(names.slice(0, 20), 5, name => [[name, name, 90]]),
          ...goal(i < 2 ? 'c' : picture)
        ])
      );
  assert.deepEqual(['c', 'x'].map(wished), ['same', 'different']);
  // A game that picks three kinds for each board may pick one that neither run has shown.
  const picked = kinds =>
    board(Array.from({ length: 25 }, (_, i) => kinds[(i * 7) % 3]).join(''), 5, name => [[name, name, 120]]);
  assert.notEqual(judge([picked('abc'), picked('cde'), picked('bfd')]), 'different');
});

test('a new game with the luck of the first run has no excuse, and one with other luck is blamed for nothing', t => {
  // Break caught: the goal stands apart from the board, as large as a piece, and could show any other piece.
  const screen = painter(t, 0.5),
    COLOURS = { bun: [240, 200, 120], tart: [200, 30, 60], pie: [30, 160, 90] },
    /** Pieces in rows of six, and nothing that tells one from another. A `-` leaves its place empty. */
    stage = (names, light = 1) => {
      const places = names.split(' ').map((picture, i) => ({
          ...{ class: 'Bitmap', picture },
          at: [10 + (i % 6) * 110, 10 + Math.floor(i / 6) * 110, 100, 100]
        })),
        things = places.filter(one => one.picture !== '-');
      return {
        ...screen(things.map(({ picture, at }) => [...at, COLOURS[picture].map(value => Math.round(value * light))])),
        density: 0.5,
        told: stageWith(...things)
      };
    },
    judge = (old, again, next) => compareScreens(stage(old), stage(next), { again: stage(again) }).status,
    [first, second, third] = ['bun tart pie ', 'tart pie bun ', 'pie bun tart '].map(names => names.repeat(4)),
    apart = '- '.repeat(6),
    goal = names => judge(`${first + apart}bun tart`, `${second + apart}bun tart`, names);
  assert.equal(goal(`${first + apart}bun tart`), 'same');
  assert.equal(goal(`${first + apart}tart tart`), 'different');
  // Nobody can tell the goal from the board here.
  assert.equal(goal(`${third + apart}tart tart`), 'same');
  // Below a dark veil the pieces hardly differ, and it is chance all the same which of them is where.
  const [one, twin, next] = [first, second, third].map(names => stage(names.trim(), 0.12));
  assert.deepEqual(compareScreens(one, next, { again: twin }).regions, []);
  // Chance deals only three of these places. That a game swaps the pictures in all others is no luck.
  const [plan, swapped] = ['bun tart tart ', 'tart bun bun '].map(names => names.repeat(7)),
    level = names => judge(`${plan}bun tart bun`, `${plan}tart bun tart`, names);
  assert.equal(level(`${plan}bun bun bun`), 'same');
  assert.equal(level(`${swapped}bun bun bun`), 'different');
});

test('sparks may fly elsewhere only as far as the original strews its own', t => {
  const screen = painter(t),
    /** Three moments of sparks that fall from their places. */
    run = (...places) =>
      screen(...[0, 30, 60].map(fallen => [button, ...places.map(([x, y]) => [x, y + fallen, 24, 24, light])]));
  const old = run([60, 60], [300, 100], [560, 60]),
    next = run([60, 60], [420, 100], [560, 300]),
    judge = again => compareScreens(old, next, { again }).status;
  assert.equal(judge(run([180, 60], [300, 300], [630, 200])), 'same');
  // Both runs of the original have them in the same places, so it was not chance that put them elsewhere.
  assert.equal(judge(run([60, 60], [300, 100], [560, 60])), 'different');
  // Wherever chance puts them, a new game that has none lacks them.
  const again = run([180, 60], [300, 300], [630, 200]),
    without = compareScreens(old, run(), { again });
  assert.deepEqual([without.status, without.regions.map(one => [one.kind, one.alone])], ['close', [['moves', 'old']]]);
  assert.equal(compareScreens(old, old, { again }).status, 'same');
  // One run of the original may have none, and then the new game may be without them as well.
  assert.equal(compareScreens(old, run(), { again: run() }).status, 'same');
  assert.equal(compareScreens(run(), run(), { again: old }).status, 'same');
  // What both runs have in one place was not put there by chance. A new game that only lacks it is told so.
  const lacking = compareScreens(old, run([300, 100], [560, 60]), { again: run([60, 60], [300, 300], [630, 200]) });
  assert.deepEqual(
    [lacking.status, lacking.regions.at(-1).kind, lacking.regions.at(-1).alone],
    ['close', 'moves', 'old']
  );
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
  // Other words in the same place took the place of the first ones. Those elsewhere are more words.
  assert.deepEqual(judge(old[0], old[1], label('hint', 'Play now', 210, 600)), [
    ['replaced', 'Tap to begin', 'different']
  ]);
  assert.deepEqual(judge(old[0], old[1], label('hint', 'Play now', 200, 300)), [
    ['missing', 'Tap to begin', 'different'],
    ['extra', 'Play now', 'different']
  ]);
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

test('other words are told however few dots they move, and so are letters that are no longer bold', t => {
  const screen = painter(t),
    /** A screen that stands still, with some dots of the letters of two words. */
    side = (dots, ...words) => ({
      ...screen([button, ...dots.map(x => [x, 106, 4, 1, light])]),
      ...{ told: stageWith(...words), late: stageWith(...words) }
    }),
    judge = (old, next) => {
      const { status, seen } = compareScreens(old, next);
      return [status, ...compareWords(old, next, { seen }).map(one => [one.kind, one.words, one.status].join(' '))];
    },
    version = (text, more) => label('version', text, 100, 100, { n: 3, ...more }),
    three = version('v1.0.3'),
    eight = version('v1.0.8');
  assert.deepEqual(judge(side([], three), side([200], eight)), ['same', 'replaced v1.0.3 different']);
  // Two numbers have changed places.
  const other = one => ({ ...one, id: 'other', at: [400, 100, 120, 24], ink: [400, 100, 120, 24] });
  assert.deepEqual(judge(side([500], three, other(eight)), side([200], eight, other(three))), [
    'same',
    'changed v1.0.3 different',
    'changed v1.0.8 different'
  ]);
  const bold = { font: { size: 24, color: '#ffffff', bold: true } },
    thin = { font: { size: 24, color: '#ffffff', bold: false } };
  assert.deepEqual(judge(side([120], version('Lamps', bold)), side([], version('Lamps', thin))), [
    'same',
    'changed Lamps close'
  ]);
  // Where no dot differs, or a panel lies over them, nobody reads other words.
  const panel = { class: 'eui.Rect', n: 9, rect: { color: '#203040' }, at: [80, 80, 240, 80] };
  assert.deepEqual(judge(side([], three), side([], eight)), ['same']);
  assert.deepEqual(judge(side([], three, panel), side([200], eight, panel)), ['same']);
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

// Break caught: a plus was told as 18 high instead of 50, and an agent rebuilt the part that draws words for its sake.
test('how much of their line the letters fill is no difference, and one line more or less is', () => {
  const judge = (words, [height, lines], high) =>
    compareWords(
      {
        told: stageWith({
          ...label('num', words, 200, 400),
          ink: [200, 400, 60, height],
          textSize: [60, height, lines]
        })
      },
      { told: stageWith({ ...label('num', words, 200, 400), ink: [200, 400 + (height - high) / 2, 60, high] }) }
    ).map(({ height: told, status }) => [told, status]);
  assert.deepEqual(judge('+', [50.4, 1], 18), []);
  assert.deepEqual(judge('-', [28, 1], 3), []);
  assert.deepEqual(judge('Tap\nhere', [90.4, 2], 62), []);
  assert.deepEqual(judge('Tap here', [28, 1], 60), [[[28, 60], 'different']]);
  assert.deepEqual(judge('Tap\nit\nhere\nand\nthere', [140, 5], 48), [[[140, 48], 'close']]);
  // Where nobody counted the lines, both were measured alike.
  assert.deepEqual(judge('+', [50.4], 18), [[[50, 18], 'different']]);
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
  assert.deepEqual(judge('Woof', { again: undefined, fickle: undefined }), [['replaced', 'different']]);
  // A number that rolls is no chance, and neither are words that came a little sooner.
  assert.equal(ficklePaths([[cat('Score 10'), cat('Score 25')]]).size, 0);
  assert.equal(ficklePaths([[cat('Meow'), stageWith(label('title', 'Shop', 20, 20))]]).size, 0);
});

test('a screen that comes much later is worth a look', t => {
  const screen = painter(t),
    told = stageWith(label('title', 'Shop', 20, 20)),
    side = took => ({ ...screen([button]), told, took }),
    judge = (took, more) => judgeScreen(side(30), side(took), path.join(screen.dir, 'mark.png'), more);
  assert.deepEqual([judge(40).status, judge(40).slower], ['same', undefined]);
  assert.deepEqual([judge(90).status, judge(90).slower], ['close', 1]);
  // More than a second is no small thing, unless the original takes longer at times as well.
  assert.deepEqual([judge(330).status, judge(330).slower], ['different', 5]);
  assert.equal(judge(330, { again: side(40) }).status, 'different');
  assert.equal(judge(330, { again: side(200) }).status, 'close');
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

test('a frame of the new game waits for its device and its loads, and those of its loading screen take some frames', async t => {
  const ports = [],
    pictures = [],
    ui = { numChildren: 1, getChildAt: () => ({ numChildren: pictures.length, getChildAt: n => pictures[n] }) },
    game = { time: 0, ui };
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
  // Before there is a loading screen nobody waits, and the clock of the game does not run ahead of the original's.
  assert.equal(await asked(0), 0);
  pictures.push({ texture: {}, visible: false });
  assert.equal(await asked(0), 0);
  pictures.push({ texture: {} });
  // Then it takes as many frames on a slow computer.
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

test('a new game that loads its page anew says so, as the original does', async t => {
  const ports = [];
  let frames = 0;
  class Channel extends MessageChannel {
    constructor() {
      super();
      ports.push(this.port1);
    }
  }
  t.after(() => ports.forEach(port => port.close()));
  const step = async () => (++frames === 3 ? { to: 'http://127.0.0.1:1/', left: 0 } : undefined),
    page = vm.createContext({ MessageChannel: Channel, fetch() {}, __compare: { step, real: { performance } } });
  page.window = page;
  vm.runInContext(`(${awaitDevice})()`, page);
  assert.deepEqual({ ...(await page.__compare.step(10)) }, { to: 'http://127.0.0.1:1/', left: 7 });
  assert.deepEqual([await page.__compare.step(7), frames], [undefined, 10]);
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

test('a picture that came over twice goes by the one name that the original has for it', t => {
  const dir = folder(t, {
    'design/assets.json': {
      cake: { from: 'assets/cake.png', made: 'cut' },
      'cake-whole': { from: 'assets/cake.png', made: 'copied' },
      // The original has these two itself.
      moon: { from: 'assets/moon.png', made: 'copied' },
      'moon-whole': { from: 'assets/moon-whole.png', made: 'copied' }
    }
  });
  assert.deepEqual(callsIn(dir, ['cake', 'moon']), { cake: 'cake', moon: 'moon', 'cake-whole': 'cake' });
  // Pages without a project, and projects that somebody made without this tool.
  assert.deepEqual([callsIn(undefined, ['cake']), callsIn(path.join(dir, 'none'), [])], [{ cake: 'cake' }, {}]);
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
  // A button and the window that it opens both answer the press.
  assert.deepEqual(judge([...old.sounds, played('tap_mp3', 2, { at: 2300, since: 300 })], [song]), [
    ['twice', 'tap_mp3', 'different']
  ]);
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
  // Break caught: a piece that the new game had asked for was heard 17 ms after the picture, and counted as silence. All
  // that went on there called for an agent, which found nothing wrong.
  const later = list => ({ ...side(old.sounds), after: new Map([['home', list]]) }),
    other = { ...song, name: 'other_mp3', resource: 'other_mp3' };
  assert.deepEqual(judge(old.sounds, [], { new: later([song]) }), []);
  assert.deepEqual(judge(old.sounds, [], { new: later([]) }), [['music', undefined, 'different']]);
  assert.deepEqual(judge(old.sounds, [], { new: later([other]) }), [['music', undefined, 'different']]);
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

// Break caught: a game of Cocos Creator cleared the samples of a click that was over, so only the click of the new game had
// a length. Two buttons were pressed that far apart, and the click counted as music that goes round there: it was missing.
test('the clicks of two buttons are two sounds, and a tune that the game begins again when it ends is one', () => {
  const click = (press, at, more = {}) => ({
      ...{ name: 'click', resource: 'click', at, press, since: 17, seconds: 0.785, volume: 1, loop: false, ...more }
    }),
    side = sounds => ({ sounds, presses: ['settings', 'close'], on: new Map() }),
    judge = (old, next) =>
      compareSounds([{ name: 'first', old: side(old), new: side(next) }]).notes.map(note => [note.kind, note.sound]),
    old = [click(1, 4633, { seconds: null }), click(2, 5450)];
  assert.deepEqual(judge(old, [click(1, 4615), click(2, 5432)]), []);
  assert.deepEqual(judge(old, [click(1, 4615), click(2, 5700, { since: 285 })]), []);
  assert.deepEqual(judge(old, [click(1, 4615)]), [['silent', 'click']]);
  // Three rounds of a short tune, which a player hears as one that goes on.
  const tune = [0, 1, 2].map(n => click(1, 1000 + n * 785, { since: 17 + n * 785, name: 'tune', resource: 'tune' }));
  assert.deepEqual(judge(tune, [{ ...tune[0], loop: true }]), []);
});

test('a sound is as loud as in the original wherever both sides play it, however often it begins', () => {
  const song = (volume, at = 0) => ({
      ...{ name: 'song_mp3', resource: 'song_mp3', at, press: 0, since: at, seconds: 42, loop: true, volume }
    }),
    side = (sounds, ...volumes) => ({
      ...{ sounds, presses: [] },
      on: new Map(volumes.map((volume, i) => [`screen ${i}`, [song(volume)]]))
    }),
    judge = (old, next) => compareSounds([{ name: 'first', old, new: next }]).notes;
  // The player turned the music down on the way, and the new game did not heed it.
  assert.deepEqual(judge(side([song(0.9)], 0.9, 0.3, 0.3), side([song(0.9)], 0.9, 0.9, 0.9)), [
    {
      ...{ kind: 'volume', status: 'close', sound: 'song_mp3', old: 0.3, new: 0.9, decibels: 10 },
      ...{ at: 'screen 1', more: 1 }
    }
  ]);
  // The original began its song anew after that, and the new game went on with it.
  assert.deepEqual(
    judge(side([song(0.9), song(0.3, 9000), song(0.3, 99000)], 0.9, 0.3, 0.3), side([song(0.9)], 0.9, 0.3, 0.3)),
    []
  );
});

test('a sound that is hardly there any more is no small thing, and neither is one that comes far more often', () => {
  const heard = (count, volume = 0.6) => ({
      sounds: Array.from({ length: count }, (_, n) => ({
        ...{ name: 'boom_mp3', resource: 'boom_mp3', at: n * 1000, press: 0, since: n * 1000, seconds: 0.4 },
        ...{ volume, loop: false }
      })),
      ...{ presses: [], on: new Map() }
    }),
    judge = (old, next, again) => {
      const { status, notes } = compareSounds([{ name: 'first', old, new: next, ...(again && { again }) }]);
      return [status, ...notes.map(one => one.kind)];
    };
  assert.deepEqual(judge(heard(4), heard(4, 0.3)), ['close', 'volume']);
  assert.deepEqual(judge(heard(4), heard(4, 0.05)), ['different', 'volume']);
  assert.deepEqual(judge(heard(4, 0.05), heard(4)), ['different', 'volume']);
  assert.deepEqual(judge(heard(10), heard(6)), ['close', 'times']);
  assert.deepEqual(judge(heard(10), heard(1)), ['different', 'times']);
  assert.deepEqual(judge(heard(2), heard(40)), ['different', 'times']);
  // Another run of the original has fewer of them.
  assert.deepEqual(judge(heard(20), heard(9), heard(17)), ['close', 'times']);
  // A song that is a little softer on one screen and as good as gone on another is judged by the worse one.
  const song = volume => ({ ...heard(1, volume).sounds[0], name: 'sea_mp3', resource: 'sea_mp3', loop: true }),
    plays = levels => ({
      ...{ sounds: [song(levels[0])], presses: [] },
      on: new Map(levels.map((volume, n) => [`screen ${n}`, [song(volume)]]))
    });
  for (const [old, next, status] of [
    [[0.5, 0.9], [0.3, 0.05], 'different'],
    [[0.9, 0.5], [0.05, 0.3], 'different'],
    [[0.5, 0.9], [0.3, 0.6], 'close']
  ])
    assert.deepEqual(judge(plays(old), plays(next)), [status, 'volume'], String(next));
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
    'src/shop.ts:1,3, src/shop.ts:5-7',
    'src/shop.ts:1、src/shop.ts:3，src/shop.ts',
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
    ['no line', all => press(all, { at: 'src/shop.ts:3,21' })],
    ['no words', all => press(all, { at: 'src/shop.ts:3, src/shop.ts#closeShop' })],
    ['plan', all => press(all, { at: 'design/ledger.json' })],
    ['plan', all => press(all, { at: 'design.md' })]
  ]) {
    const { status, unfinished } = check(change);
    assert.deepEqual(
      [status, unfinished.map(one => [one.unit, one.thing, one.why])],
      ['incomplete', [['src/Shop.ts', '5 press', why]]]
    );
    assert.ok(ledgerNote(unfinished[0]).every(text => text.includes('src/Shop.ts > 5 press')));
  }
  assert.deepEqual(check(all => (all['src/New.ts'] = { status: 'done', at: 'src/shop.ts' })).others, ['src/New.ts']);
  // An entry that was begun and left is open.
  assert.deepEqual(
    check(all => ((all['src/Old.ts'] = null), (all['src/Shop.ts'].does = null))).unfinished.map(one => one.why),
    ['empty', 'empty', 'empty', 'empty']
  );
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
  // A reason may be written like the other entries of the ledger.
  const noted = played(of('rank', 'tour'), of('shop', 'tour'), of('home', 'tour'), of('end', 'tour'));
  assert.deepEqual(explain(noted, { rank: { note: 'Meant.' }, shop: { note: '' }, home: null, end: 7 }), [
    'shop',
    'home'
  ]);
  assert.deepEqual(
    noted.screens.map(one => one.purpose),
    ['Meant.', undefined, undefined, '7']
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
    ...['running', 'replaced'].map(kind => wordNote({ ...word, kind, now: 'Sho' })),
    wordNote({
      ...word,
      kind: 'changed',
      off: [4, 0],
      width: [80, 100],
      height: [24, 40],
      color: ['#ffffff', '#ff0000'],
      alpha: [1, 0.5]
    }),
    ...[true, false].map(bold => wordNote({ ...word, kind: 'changed', bold })),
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
    ...['silent', 'uncalled', 'twice'].flatMap(kind =>
      [presses, [{ press: 'btn_png Silk paper' }], [{ press: 'a place' }]].map(list =>
        soundNote({ kind, sound: 'tap_mp3', presses: list })
      )
    ),
    ...['never', 'own', 'replaced'].map(kind => soundNote({ kind, sound: 'tap_mp3', times: 1, seconds: 0.5 })),
    ...[{}, { at: 'shop', more: 0 }, { at: 'shop', more: 2 }].map(where =>
      soundNote({ kind: 'volume', sound: 'tap_mp3', decibels: -6, old: 1, new: 0.5, ...where })
    ),
    soundNote({ kind: 'times', sound: 'tap_mp3', old: 9, new: 1 }),
    soundNote({ kind: 'music', old: ['song_mp3'], new: [], screens: ['home'] })
  ];
  for (const [en, zh] of notes) {
    assert.match(zh, /\p{Script=Han}/u);
    assert.doesNotMatch(en, /\p{Script=Han}|undefined|NaN/u);
    assert.doesNotMatch(zh, /undefined|NaN/);
  }
  assert.equal(new Set(notes.map(([en]) => en)).size, notes.length);
  assert.deepEqual(soundNote({ kind: 'uncalled', sound: 'coin.wav', presses: [{ press: 'btn_png Silk paper' }] }), [
    'coin.wav comes when btn_png beside “Silk paper” is pressed, where the original is silent',
    '按“Silk paper”旁边的 btn_png 时多了声音 coin.wav，原版没有'
  ]);
});

test('somebody who only plays the game reads what differs without any names of the code', () => {
  const view = '640x1136@1',
    word = { status: 'different', words: 'Shop', at: [300, 40], object: '#title "Shop"' },
    place = { status: 'different', old: ['#title "Shop"'], new: [], pixels: 12 },
    different = more => plainNotes({ status: 'different', ...more }, view).map(([en, zh]) => `${en} | ${zh}`);
  assert.deepEqual(
    different({
      words: [
        { ...word, kind: 'missing' },
        { ...word, kind: 'extra', words: 'Store' },
        { ...word, kind: 'late', status: 'close' }
      ],
      regions: [
        // The words above stand in this place, so it is told already.
        { ...place, kind: 'looks', at: [290, 30, 80, 40] },
        // So does the end of them, where they are too long for it to begin at their corner.
        { ...place, kind: 'looks', at: [420, 44, 30, 20] },
        { ...place, kind: 'looks', at: [0, 900, 60, 60] },
        { ...place, kind: 'chance', at: [0, 0, 60, 60], status: 'close' }
      ],
      slower: 0.5
    }),
    [
      '“Shop” is missing at the top | 上方少了文字“Shop”',
      '“Store” stands at the top, and the original does not say it | 上方多了文字“Store”',
      'It looks different at the bottom left | 左下角看上去不一样',
      'It comes 0.5 s later than in the original | 比原作晚 0.5 秒出现'
    ]
  );
  const all = [
    ...['missing', 'extra', 'late', 'running', 'other'].map(kind => ({ words: [{ ...word, kind }] })),
    { words: [{ ...word, kind: 'replaced', now: 'Store' }] },
    ...[{ off: [4, 0] }, { width: [80, 100] }, { height: [24, 40] }, { color: ['#fff', '#f00'] }].map(more => ({
      words: [{ ...word, kind: 'changed', ...more }]
    })),
    ...['looks', 'moved', 'shade', 'late', 'moves', 'scattered'].map(kind => ({
      regions: [{ ...place, kind, at: [600, 500, 30, 30] }]
    })),
    ...['old', 'new'].map(alone => ({ regions: [{ ...place, kind: 'moves', alone, at: [10, 500, 30, 30] }] })),
    { regions: [{ ...place, kind: 'looks', at: [0, 0, 640, 1000] }] },
    { errors: ['TypeError: x is undefined'] },
    { slower: -0.4 }
  ].flatMap(more => plainNotes({ status: 'different', ...more }, view));
  for (const [en, zh] of all) {
    assert.match(zh, /\p{Script=Han}/u);
    assert.doesNotMatch(en, /\p{Script=Han}|undefined|NaN|#|TypeError/u);
    assert.doesNotMatch(zh, /undefined|NaN|#|TypeError/);
  }
  // Whoever reads this wants no list without an end.
  const many = Array.from({ length: 9 }, (_, n) => ({ ...word, kind: 'missing', words: `Word ${n}` }));
  assert.deepEqual(
    [different({ words: many }).length, different({ words: many }).at(-1)],
    [5, 'and 5 more | 另外还有 5 处']
  );
  // What is meant has its reason, and what agrees needs no words.
  assert.deepEqual(plainNotes({ status: 'explained', purpose: 'You asked for it.', words: [word] }, view), [
    ['You asked for it.', 'You asked for it.']
  ]);
  assert.deepEqual(plainNotes({ status: 'same', slower: 0.5 }, view), []);
  assert.match(plainNotes({ status: 'missing', on: 'old' }, view)[0][1], /新游戏没有走到/);
  assert.match(plainNotes({ status: 'missing', on: 'new' }, view)[0][1], /原作里没有/);
});

test('an error that only the new game has makes it different, also one that its engine caught', () => {
  const at = ' |     at btnGet.onTap (/game.mjs:9:7) |     at dO.call (/vendor/egret/egret2d.mjs:1:2)',
    engine = ' |     at o0.urlOf (/vendor/egret/egret2d.mjs:1:3)',
    lacks = 'missing file: /resource/lamp.png';
  for (const [found, old, next] of [
    [true, [], ['exception: TypeError: x is null']],
    [true, [], [`error: Error: no such lamp${at}`]],
    [true, [], [`error: TypeError: x is null${engine}`]],
    [true, [], [lacks]],
    // Another file that is missing in the original is no excuse.
    [true, [lacks], ['exception: TypeError: x is null']],
    [false, [lacks], ['missing file: /assets/lamp.png']],
    // Wing says what was thrown without its kind.
    [false, ['exception: TypeError: x is null'], ['exception: x is null', `error: TypeError: x is null${at}`]],
    // What a game says on purpose, and what the engine says of a picture that it was not given.
    [false, [], [`error: The post is late. Error: offline${at}`, 'warning: Error: slow']],
    [false, [lacks], [`error: Error: The interface has no picture called lamp.${engine}`]]
  ])
    assert.equal(breaks({ old, new: next }), found, next.join());
});

/**
 * A browser as far as a review needs one. The page of a game holds what it answers, by the name of the function that asks
 * it, `reports`, what it says to the browser, and `lost`, the addresses that gave it nothing with the error of the
 * browser. `picture` is what it looks like, `saved` what else it answers a player who has been there before, `again` what
 * it answers in the second run of the original, and `closed` why the page does not open.
 */
const standInBrowser = () => {
  const png = new PNG({ width: 40, height: 40 });
  png.data.fill(200);
  return `const data = '${PNG.sync.write(png).toString('base64')}';
const open = () => {
  const tell = {};
  let says, saved;
  const page = {
    again: false,
    mouse: { move() {}, down() {}, up() {} },
    on: (name, run) => (tell[name] = run),
    addInitScript(run, given) {
      saved ||= given?.storage;
      page.again ||= run.name === 'turnChance';
    },
    async goto(url) {
      const { saved: more, ...rest } = await (await fetch(url)).json();
      says = { ...rest, ...(saved && more), ...(page.again && rest.again) };
      page.picture = says.picture ?? data;
      if (says.closed) throw new Error(says.closed);
      for (const error of says.reports ?? []) tell.pageerror(error);
      for (const [address, errorText] of says.lost ?? [])
        if (address.startsWith('ws')) tell.websocket({ url: () => address, on: (name, run) => run() });
        else tell.requestfailed({ url: () => address, failure: () => ({ errorText }) });
    },
    evaluate: async run => says[run.name] ?? null
  };
  return page;
};
const newContext = async ({ viewport }) => {
  const page = open();
  page.size = viewport;
  page.setViewportSize = async size => void (page.size = size);
  return {
    newPage: async () => page,
    newCDPSession: async () => ({ send: async () => ({ data: page.picture }) }),
    close: async () => {}
  };
};
export const chromium = { launch: async () => ({ newContext, close: async () => {} }) };
`;
};
/**
 * Plays steps files in two games whose pages answer what is given, and returns what the review found. `files` are more of
 * those that lie there.
 */
async function playedWith(t, steps, { old, next, files: more, ...options } = {}) {
  const page = { gameState: { ready: true }, stageState: 'draws' },
    dir = folder(t, {
      'playwright.mjs': standInBrowser(),
      'study/ledger.json': { schemaVersion: 1, page: {}, units: [], resources: [] },
      'study/original/web/index.html': { ...page, ...old },
      'game/wing.project.json': {},
      'game/index.html': { ...page, ...next },
      ...Object.fromEntries(Object.entries(steps).map(([name, text]) => [`steps/${name}.mjs`, text])),
      ...more
    }),
    [playwright, study, game, out] = ['playwright.mjs', 'study', 'game', 'out'].map(name => path.join(dir, name)),
    files = Object.keys(steps).map(name => path.join(dir, 'steps', `${name}.mjs`));
  return reviewRewrite({ ...{ playwright, study, game, out }, steps: files, view: '40x40', ...options });
}
const shots = (...names) =>
  `export default async player => { ${names.map(name => `await player.shot('${name}');`).join(' ')} };\n`;

test('a game that does not start and steps that stop are told, and what else was played still counts', async t => {
  const result = await playedWith(
      t,
      {
        level: shots('1-start', '2-start'),
        'level-2': shots('start'),
        back: `export const storage = { save: 'old' };\n${shots('home')}`,
        cards: `export default async player => {
          await player.shot('hand');
          if (player.page.again) throw new Error('No card for ' + player.name);
        };`
      },
      { next: { saved: { gameState: { failed: 'The save is too old.' } } } }
    ),
    { old, new: next, again } = result.failures;
  assert.equal(result.status, 'different');
  assert.deepEqual([old, next], [[], ['back: The game did not start: The save is too old.']]);
  // A steps file knows two games, and the second run of the original is one of the first.
  assert.match(again.join(), /^cards: Error: No card for old \|/);
  const { list } = result.screens;
  assert.deepEqual(
    list.map(one => [one.name, one.status]),
    [
      ['level: 1-start', 'same'],
      ['level: 2-start', 'same'],
      ['level-2: start', 'same'],
      ['back: home', 'missing'],
      ['cards: hand', 'same']
    ]
  );
  // Each of them has pictures of its own.
  assert.equal(new Set(list.map(one => one.file)).size, list.length);
  for (const { file } of list) assert.ok(fs.existsSync(path.join(result.out, `old-${file}.png`)), file);
  const text = reviewText(result);
  assert.match(text, /stopped in the new game: back: The game did not start/);
  assert.match(text, /stopped in the second run of the original, .*: cards: Error: No card/);
  assert.match(reviewPage(result), /原版的第二遍/);
});

// Break caught: the original was asked as one of Egret 5, whose stage it has not, and its sounds were called by numbers.
test('an original of Cocos is asked in its own way, and its sounds have the names of its project', async t => {
  const id = '0f0b2c6e-1a2b-4c3d-8e4f-5a6b7c8d9e0f',
    file = `assets/resources/native/0f/${id}.mp3`,
    sha256 = createHash('sha256').update('the coin').digest('hex'),
    coin = { index: 0, at: 500, name: file, loop: false, volume: 1, since: 500, seconds: 0.4, sha256 };
  const { status, failures, sounds } = await playedWith(
    t,
    { home: shots('home') },
    {
      old: { stageState: null, stateOfCocos: 'draws', playedSounds: { sounds: [coin], on: [] } },
      files: {
        'study/ledger.json': { schemaVersion: 1, origin: 'cocos3', page: {}, units: [], resources: [] },
        'study/names.json': { [id]: 'coin' },
        [`study/original/web/${file}`]: 'the coin'
      }
    }
  );
  assert.deepEqual([status, failures], ['different', { old: [], new: [], again: [] }]);
  assert.deepEqual(
    sounds.notes.map(one => one.sound),
    ['coin']
  );
});

test('a page that does not open costs its own steps, and none of the others', async t => {
  const { failures, screens } = await playedWith(
    t,
    { shop: shots('goods'), back: `export const storage = { save: 'old' };\n${shots('home')}`, map: shots('way') },
    { next: { saved: { closed: 'page.goto: Timeout 300000ms exceeded.\nCall log:\n  - navigating to "/"' } } }
  );
  assert.deepEqual(failures, { old: [], new: ['back: page.goto: Timeout 300000ms exceeded.'], again: [] });
  assert.deepEqual(
    screens.list.map(one => [one.name, one.status]),
    [
      ['shop: goods', 'same'],
      ['back: home', 'missing'],
      ['map: way', 'same']
    ]
  );
});

test('a version of the rewrite is the same as itself, and still needs a picture', async t => {
  // A page of Egret 7 has no classic player, and `stageState` finds no stage in it.
  const page = { gameState: { ready: true }, stageState: 'none' },
    dir = folder(t, {
      ...{ 'playwright.mjs': standInBrowser(), 'earlier/index.html': page, 'now/index.html': page },
      ...{ 'home.mjs': shots('home', 'shop'), 'none.mjs': 'export default async () => {};\n' }
    }),
    [playwright, before, game, project] = ['playwright.mjs', 'earlier', 'now', '.'].map(name => path.join(dir, name)),
    guard = steps =>
      reviewChange({
        ...{ playwright, before, game, project, steps: [path.join(dir, `${steps}.mjs`)], view: '40x40', page: {} },
        ...{ out: path.join(dir, `out-${steps}`), change: { from: ['the last version', '上次提交的版本'] } }
      });
  const same = await guard('home'),
    page7 = fs.readFileSync(path.join(dir, 'out-home/index.html'), 'utf8');
  assert.deepEqual([same.status, same.failures.old, same.screens.same], ['same', [], 2]);
  assert.match(page7, /<title>The game before and after a change: same<[^]*改动前后的对照[^]*上次提交的版本。/);
  assert.match((await guard('none')).failures.old.join(), /They took no picture/);
});

test('a new game may show another card than chance gave the original, and a later version of it may not', async t => {
  const card = (...colour) => {
      const png = new PNG({ width: 40, height: 40 });
      png.data.fill(200);
      for (let y = 10; y < 22; y++) for (let x = 10; x < 20; x++) png.data.set(colour, (y * 40 + x) * 4);
      return { picture: PNG.sync.write(png).toString('base64') };
    },
    [old, next] = [{ ...card(230, 40, 40), again: card(40, 40, 230) }, card(40, 200, 40)],
    steps = shots('home'),
    page = { gameState: { ready: true }, stageState: 'none' },
    dir = folder(t, {
      ...{ 'playwright.mjs': standInBrowser(), 'home.mjs': steps },
      ...{ 'earlier/index.html': { ...page, ...old }, 'now/index.html': { ...page, ...next } }
    }),
    [playwright, before, game, out] = ['playwright.mjs', 'earlier', 'now', 'out'].map(name => path.join(dir, name));
  assert.equal((await playedWith(t, { home: steps }, { old, next })).status, 'same');
  const { status, screens } = await reviewChange({
    ...{ playwright, before, game, out, project: dir, steps: [path.join(dir, 'home.mjs')], view: '40x40', page: {} }
  });
  assert.deepEqual([status, screens.list[0].regions.map(one => one.kind)], ['close', ['chance']]);
});

test('the course that a new game took beside the original is kept, way by way', async t => {
  const moment = { momentOf: { ages: [], now: 0, rest: 0, random: 7, day: 5.5 } },
    steps = { home: shots('home'), shop: `${shots('shop')}// Its own.\n` },
    { out } = await playedWith(t, steps, { old: moment, next: moment }),
    file = path.join(out, 'courses.json'),
    courses = coursesIn(file);
  assert.deepEqual(
    [courses.home.places, courses.shop.places],
    [[['shot home 1', 0, 5.5, 7]], [['shot shop 1', 0, 5.5, 7]]]
  );
  // It names the steps that it was gone with, for they may change.
  assert.equal(new Set(Object.values(courses).map(one => one.steps)).size, 2);
  // A later look adds its own to those that are there, and each has one line.
  const shop = { steps: 'others', places: [] };
  keepCourses(file, { shop });
  assert.deepEqual(coursesIn(file), { home: courses.home, shop });
  assert.equal(fs.readFileSync(file, 'utf8').split('\n').length, 5);
  // Where nobody could tell the time there is none, and no file.
  const none = path.join((await playedWith(t, steps)).out, 'courses.json');
  keepCourses(none, {});
  assert.deepEqual([fs.existsSync(none), coursesIn(none), coursesIn(undefined)], [false, {}, {}]);
});

test('what changes from run to run in a value of the original says nothing about the rest of it', async t => {
  const save = { coins: 100, time: 1, bag: ['oar', 'rope'], orders: { a7: 1, first: 2 }, won: [3, 4] },
    later = { ...save, time: 2, orders: { b8: 1, first: 2 }, won: [3] },
    read = async next => {
      const steps = { home: "export default player => player.state('save', function save() {});\n" },
        { states } = await playedWith(t, steps, { old: { save, again: { save: later } }, next: { save: next } });
      return states[0].status;
    };
  assert.equal(await read(save), 'same');
  assert.equal(await read({ ...save, time: 9, orders: { c9: 1, first: 2 }, won: [] }), 'close');
  for (const wrong of [{ coins: 5 }, { bag: ['oar'] }, { orders: { a7: 1 } }, { extra: 1 }, { won: 3 }])
    assert.equal(await read({ ...save, time: 9, ...wrong }), 'different', JSON.stringify(wrong));
  // What chance picks for a list may be alike in one place.
  assert.equal(agrees([[2, 5, 1]], [[4, 5, 3]], [[1, 1, 6]]), true);
  assert.equal(agrees([{ id: 7, qty: 2 }], [{ id: 8, qty: 2 }], [{ id: 9, qty: 3 }]), false);
  // A save is often kept as text, and the order of its names means nothing.
  assert.equal(agrees('{"a":1,"b":2}', '{"a":1,"b":2}', '{"b":2,"a":1}'), true);
  const [one, other] = [save, later].map(value => JSON.stringify(value));
  assert.equal(agrees(one, other, JSON.stringify({ ...save, time: 9 })), true);
  assert.equal(agrees(one, other, JSON.stringify({ ...save, time: 9, coins: 5 })), false);
});

test('what is left of several ways goes by how long they are and how fast this computer is', () => {
  let time = 0;
  const forecast = loads => createForecast(loads, () => time * 1000),
    one = forecast([300, 100, undefined, 200]);
  // Three at a time, of 800 frames in all: nobody knows how long the third is, so it counts as one of the usual length.
  assert.deepEqual(
    [0, 1, 2].map(n => one.begins(n)),
    [undefined, undefined, undefined]
  );
  time = 30;
  one.ends(1);
  // 100 frames are over, and half of the 500 that are played at this moment.
  assert.equal(Math.round(one.begins(3)), Math.round(30 * (800 / 350 - 1)));
  const same = forecast([undefined, undefined, undefined]);
  same.begins(0);
  time += 40;
  same.ends(0);
  assert.equal(same.begins(1), 80, 'where nothing is known, all are alike');
});

test('whoever watches is not kept waiting when the pages were loaded anew', async t => {
  const way = createLive(folder(t)).way(0, 1, 100),
    devtools = { send: async () => ({ data: '' }) },
    moved = (name, done) => way.moved(name, done, devtools, { width: 40, height: 40 }, 1);
  for (const name of ['old', 'new']) {
    way.met(name, 10);
    await moved(name, 600);
  }
  way.met('old', 620);
  const began = performance.now();
  await moved('new', 610);
  assert.ok(performance.now() - began < 1000);
});

test('whoever watches sees a new screen right away, and all else a moment later', async t => {
  let taken = 0;
  const live = createLive(folder(t)),
    way = live.way(0, 1),
    devtools = { send: async () => ({ data: String(++taken) }) },
    moved = done => way.moved('old', done, devtools, { width: 40, height: 40 }, 1);
  await moved(1);
  await moved(2);
  assert.equal(taken, 1);
  live.found();
  await moved(3);
  assert.equal(taken, 2);
});

test('how the new game drew is told, and so is each steps file when it begins', async t => {
  const said = [],
    steps = { shop: shots('goods'), map: shots('way') },
    next = { gameState: { ready: true, backend: 'webgl2' } },
    free = await playedWith(t, steps, { next, tell: line => said.push(line) });
  assert.deepEqual([free.status, free.backend], ['same', 'WebGL 2']);
  assert.match(reviewText(free), /View 40x40@1, the new game drawn with WebGL 2\./);
  assert.match(reviewPage(free), /重写版用 WebGL 2 画/);
  assert.deepEqual(said, ['Playing shop (1 of 2)', 'Playing map (2 of 2)', 'Judging the pictures (1 of 2)']);
  // Asked for the one, it is a mistake to look at the other.
  assert.equal((await playedWith(t, steps, { next, backend: 'webgl2' })).status, 'same');
  const other = await playedWith(t, steps, { next, backend: 'webgpu' });
  assert.deepEqual(
    [other.status, other.failures.new],
    ['different', ['shop', 'map'].map(name => `${name}: It drew with WebGL 2, not with WebGPU.`)]
  );
  await assert.rejects(playedWith(t, steps, { backend: 'metal' }), {
    code: 'REVIEW_INPUT',
    message: /webgpu or webgl2/
  });
});

test('a report says how many frames the engine did not draw, and what was too much', async t => {
  const steps = { first: shots('home', 'shop'), second: shots('home') },
    held = { gameState: { ready: true, undrawn: 3, refusals: ['color'] } },
    result = await playedWith(t, steps, { next: held });
  // Each steps file has a page of its own, whose count goes on from one screen to the next.
  assert.deepEqual(result.undrawn, { frames: 6, why: ['color'] });
  assert.match(
    reviewText(result),
    /^The engine did not draw 6 frames of the new game: the canvas and the effects took more than 64 MiB\. .*`src\/kit\/frames\.ts`/m
  );
  assert.match(reviewPage(result), /重写版有 6 帧引擎没有画出来：画布和效果一共超过了 64 MiB。/);
  const whole = await playedWith(t, steps);
  assert.equal(whole.undrawn, undefined);
  assert.doesNotMatch(reviewText(whole), /did not draw/);

  const window = {};
  vm.runInNewContext(`(${hearRefusals})()`, { window });
  const { warning } = window.__egretAgent;
  warning({ code: 'FRAME_BUDGET_EXCEEDED', cause: { cause: { cause: { details: { reason: 'color' } } } } });
  warning({ code: 'FRAME_EFFECT_BUDGET', cause: {} });
  for (const code of ['FRAME_IMAGES_NEAR_LIMIT', 'LABEL_NOT_DRAWN', 'PLAY_MADE_EVERY_FRAME']) warning({ code });
  assert.deepEqual([...window.__refusals], ['color', 'FRAME_EFFECT_BUDGET']);
});

test('a report says how each steps file began, and what blurs or shifts all pictures', async t => {
  const steps = {
      first: shots('home'),
      veteran: `export const storage = { save: 'old', skin: '2' };\nexport const query = 'seed=7';\n${shots('home')}`
    },
    drawn = fineness => ({ gameState: { ready: true, fineness } });
  const coarse = await playedWith(t, steps, { next: drawn(0.5), view: '40x41', query: ['key=secret'] });
  assert.equal(coarse.fineness, 0.5);
  assert.deepEqual(coarse.starts, [
    { name: 'first', saved: 0, parameters: ['key'] },
    { name: 'veteran', saved: 2, parameters: ['seed', 'key'] }
  ]);
  const text = reviewText(coarse);
  assert.match(text, /^The steps began so: first without a save and key in the address; veteran with 2 saved values/m);
  assert.doesNotMatch(text, /secret/);
  assert.match(text, /^The new game draws 50% of the pixels .*`pixelRatio: sharpness\(\)`/m);
  assert.match(text, /^The window has an odd width or height\./m);
  assert.match(reviewPage(coarse), /veteran 带 2 项存档，网址里有 seed、key。/);
  // One that settles it by itself draws as finely as it can. There is nothing that anybody could do.
  const settled = folder(t, {
      'wing.project.json': '{}',
      'src/main.ts': 'wingPlay({\n  pixelRatio: sharpness(),\n});\n'
    }),
    own = reviewText(await playedWith(t, { first: steps.first }, { next: drawn(0.5), project: settled }));
  assert.doesNotMatch(own, /of the pixels that/);
  // A game may draw finer than the screen, and nothing is wrong with an even window.
  const fine = reviewText(await playedWith(t, { first: steps.first }, { next: drawn(1.2) }));
  assert.match(fine, /^The steps began so: first without a save\.$/m);
  assert.doesNotMatch(fine, /of the pixels that|odd width/);
});

test('an address that gave nothing is told, for what comes from there is missing in both games alike', async t => {
  const none = 'net::ERR_NAME_NOT_RESOLVED',
    old = [
      ['https://faces.test/7.png?key=secret', none],
      ['https://faces.test/8.png', none],
      ['wss://shop.test/goods', none]
    ],
    // The page goes away before the last one answers, and the picture in the code never leaves the computer.
    next = [
      old[0],
      ['https://top.test/list', 'net::ERR_FAILED'],
      ['https://ads.test/', 'net::ERR_ABORTED'],
      ['data:,x', none]
    ],
    told = await playedWith(t, { home: shots('home') }, { old: { lost: old }, next: { lost: next } });
  assert.equal(told.status, 'same');
  assert.deepEqual(told.unanswered, {
    old: ['https://faces.test', 'wss://shop.test'],
    new: ['https://faces.test', 'https://top.test']
  });
  assert.match(
    reviewText(told),
    /^Nothing came from https:\/\/faces\.test, wss:\/\/shop\.test \(asked by the original alone\), https:\/\/top\.test \(asked by the new game alone\)\. /m
  );
  assert.match(
    reviewPage(told),
    /从 https:\/\/faces\.test、wss:\/\/shop\.test（只有原版去取）、https:\/\/top\.test（只有重写版去取） 没有/
  );
  const { unanswered, ...quiet } = await playedWith(t, { home: shots('home') });
  assert.equal(unanswered, undefined);
  assert.doesNotMatch(reviewText(quiet), /Nothing came from/);
});

test('a review in which nobody saw the original is not the same', async t => {
  const statusOf = async (...given) => {
    const { status, failures } = await playedWith(t, ...given);
    return [status, ...failures.old, ...failures.new];
  };
  assert.deepEqual(await statusOf({ home: shots('home') }), ['same']);
  assert.deepEqual(await statusOf({ home: 'export default async player => void player.name;\n' }), [
    'different',
    'They took no picture. Is an `await` missing?'
  ]);
  assert.deepEqual(await statusOf({ home: shots('home', 'shop') }, { old: { stageState: 'empty' } }), [
    'different',
    'The stage was empty in every picture.'
  ]);
  // Values are something to compare as well.
  assert.deepEqual(await statusOf({ home: "export default player => player.state('coins', () => 7);\n" }), ['same']);
});

test('a script that the browser cannot read is told with its words, and so is a thrown text', async t => {
  const reports = [
      { name: 'SyntaxError', message: "Unexpected token ';'", stack: '' },
      { name: '', message: 'no such lamp', stack: '' }
    ],
    { status, errors } = await playedWith(t, { home: shots('home') }, { next: { reports } });
  assert.equal(status, 'different');
  assert.deepEqual(errors.new, ["exception: SyntaxError: Unexpected token ';'", 'exception: no such lamp']);
});

test('pages that are older than their project are told, whichever of its files has changed', async t => {
  const files = {
      'src/shop.ts': 'open();\n',
      'tables.json': '{"coins":[1,2]}',
      'layout.json': '{}',
      'tuning.json': '{}',
      'slots.json': '{"slots":[]}',
      'assets/lamp.png': 'a lamp',
      'assets/lamp.bones.json': '{"picture":"lamp.png"}'
    },
    // Wing writes data anew, and gives the parts of a skeleton other addresses.
    pages = {
      ...files,
      'index.html': '<canvas></canvas>',
      'tables.json': '{\n  "coins": [1, 2]\n}\n',
      'assets/lamp.bones.json': '{"picture":"assets/lamp.png"}'
    },
    study = folder(t, { 'ledger.json': { schemaVersion: 1, page: {}, units: [], resources: [] } });
  const stale = async changed => {
    const project = folder(t, { 'wing.project.json': {}, ...files, ...changed }),
      result = await reviewRewrite({ study, project, game: folder(t, pages), out: path.join(project, 'review') });
    return result.stale ?? false;
  };
  assert.equal(await stale(), false);
  for (const [name, content] of [
    ['src/shop.ts', 'close();\n'],
    ['src/bag.ts', 'open();\n'],
    ['tables.json', '{"coins":[1,3]}'],
    ['layout.json', '{"shop":{"x":4}}'],
    ['tuning.json', '{"speed":2}'],
    ['slots.json', '{"slots":[{"id":"lamp"}]}'],
    ['assets/lamp.png', 'another lamp']
  ])
    assert.equal(await stale({ [name]: content }), true, name);
  // A file that nothing exports yet is no change.
  assert.equal(await stale({ 'assets/new.png': 'not used yet' }), false);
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
  // The mended command may name the same folder.
  assert.equal(fs.existsSync(given.out), false);
});

// Break caught: a game was opened in a wide window that then became a tall one, and a lost round ended in an empty screen.
// Every way had been played in a window that never changed.
test('a window that lies on its side is turned once the first screen is there, and nothing takes longer for it', async () => {
  const play = async steps => {
    const told = [];
    let frames = 0;
    const go = more => {
        frames += more;
        told.push(`+${more}`);
      },
      player = turnedOnce(
        {
          name: 'new',
          evaluate: async () => told.push('evaluate'),
          part: async (_, run) => run(),
          until: async words => (go(7), told.push(`until ${words}`)),
          step: async more => go(more),
          tapOn: async what => told.push(`tap ${what}`),
          shot: async name => (told.push(`shot ${name}`), name)
        },
        { turn: async () => told.push('turn'), step: async more => go(more), frames: () => frames }
      );
    assert.equal(player.name, 'new');
    await steps(player);
    return told;
  };
  assert.deepEqual(
    await play(async player => {
      await player.evaluate();
      await player.until('Boats');
      await player.step(40);
      await player.tapOn('Play');
      assert.equal(await player.shot('map'), 'map');
    }),
    ['evaluate', '+7', 'until Boats', 'turn', '+40', 'tap Play', 'shot map']
  );
  // What the steps do not wait is waited for them, before anybody looks at the game or touches it.
  assert.deepEqual(
    await play(async player => {
      await player.until('Boats');
      await player.step(4);
      await player.until('Play');
      await player.shot('title');
      await player.shot('again');
    }),
    ['+7', 'until Boats', 'turn', '+4', '+7', 'until Play', '+13', 'shot title', 'shot again']
  );
  assert.deepEqual(await play(player => player.part('a', () => player.tapOn('Play'))), ['turn', '+24', 'tap Play']);
  // Nor does anybody ask a page before it has seen to its new window.
  assert.deepEqual(
    await play(async player => {
      await player.until('Boats');
      await player.evaluate();
      await player.evaluate();
    }),
    ['+7', 'until Boats', 'turn', '+24', 'evaluate', 'evaluate']
  );
  // A game may show nothing but a request to turn the phone, until somebody does.
  const asks = [],
    late = turnedOnce(
      {
        async until(what) {
          asks.push(`until ${what}`);
          if (!asks.includes('turn')) throw Error(`Nothing on the stage shows "${what}".`);
        },
        shot: async name => void asks.push(`shot ${name}`)
      },
      {
        turn: async () => void asks.push('turn'),
        ...{ step: async count => void asks.push(`+${count}`), frames: () => 0 }
      }
    );
  await late.until('Start');
  await late.shot('home');
  assert.deepEqual(asks, ['until Start', 'turn', 'until Start', '+24', 'shot home']);
  // A call that fails tells so, and one that nobody waits for does not end the command.
  const broken = turnedOnce(
    {
      async shot() {
        throw new Error('No picture');
      }
    },
    { async turn() {}, async step() {}, frames: () => 0 }
  );
  await assert.rejects(broken.shot('a'), /No picture/);
  broken.shot('b');
  await new Promise(setImmediate);
});

// Break caught: a game that began in a window twice as wide drew its letters twice as fine for good, and the original did not.
test('a window lies on its side in the size that lets a game draw as finely as it has to later', () => {
  const page = (mode, across, down, orientation = 'auto') => ({
      ...{ 'scale-mode': mode, 'content-width': String(across), 'content-height': String(down) },
      orientation
    }),
    unitsOf = ({ width, height }, { 'content-width': across, 'content-height': down }) => [
      width / across,
      height / down
    ],
    tall = { width: 720, height: 1560 },
    wide = { width: 1560, height: 720 };
  assert.deepEqual(onItsSide(tall, page('fixedWidth', 750, 1334)), { width: 720, height: 332 });
  assert.deepEqual(onItsSide(wide, page('fixedHeight', 1136, 640)), { width: 332, height: 720 });
  assert.deepEqual(onItsSide(wide, page('fixedWidth', 1136, 640)), { width: 1560, height: 3380 });
  for (const [view, given, unit] of [
    [tall, page('fixedWidth', 750, 1334), ([x]) => x],
    [tall, page('fixedHeight', 640, 1136), ([, y]) => y],
    [tall, page('showAll', 640, 1136), units => Math.min(...units)],
    [tall, page('fixedNarrow', 640, 1136), units => Math.min(...units)],
    [wide, page('fixedWide', 1136, 640), units => Math.max(...units)],
    [wide, page('noBorder', 1136, 640), units => Math.max(...units)]
  ]) {
    const turned = onItsSide(view, given),
      [now, later] = [turned, view].map(window => unit(unitsOf(window, given)));
    assert.ok(Math.abs(now / later - 1) < 0.01, `${given['scale-mode']}: ${now} and ${later}`);
    // It has the shape of the other one, turned.
    assert.ok(Math.abs((turned.width * view.width) / (turned.height * view.height) - 1) < 0.01, given['scale-mode']);
  }
  // A page that wants to be upright shows its stage whole in a window that is not.
  const upright = page('fixedWidth', 750, 1334, 'portrait'),
    lying = onItsSide(tall, upright);
  assert.ok(Math.abs(Math.min(...unitsOf(lying, upright)) / (720 / 750) - 1) < 0.01);
  assert.ok(lying.width > lying.height);
  // As Egret 5 takes it where a page says nothing.
  assert.deepEqual(onItsSide(tall), onItsSide(tall, page('showAll', 640, 1136)));
});

/** Where the button is, as steps ask the page for it. The stand-in below knows the function by its name. */
function whereIsBag() {}

/**
 * Two games of 640 by 1136 whose stage follows the width of the window, as `fixedWidth` of Egret 5 has it: laid out anew
 * 18 frames after the window changed. `top` gives the place of their only button on a stage of some height, so many
 * frames after it came, which in the new game is `late` frames later. `shrinks` is the frame from which on the game itself
 * draws in the left half of its window. Tells for each game whether every press hit the button, how many frames after it
 * came, after how many frames its window took another size, and what ended the steps.
 */
async function pressed(t, run, { view, turned, top, late = 0, shrinks = Infinity }) {
  const names = ['old', 'new', 'again'],
    [hits, resized, ages] = [0, 1, 2].map(() => names.map(() => [])),
    servers = [],
    pages = names.map((_, nth) => {
      let [size, laid, due, frames] = [turned ?? view, turned ?? view, Infinity, 0],
        at;
      const stage = () => [640, Math.round((laid.height * 640) / laid.width)],
        age = () => frames - (names[nth] === 'new' ? late : 0),
        button = () => [500, top(stage()[1], age()), 80, 40],
        frame = () => ({ stage: stage(), view: [0, 0, laid.width, laid.height] }),
        tree = () => ({
          ...{ n: 0, class: 'Stage', at: [0, 0, ...stage()] },
          children: age() < 0 ? [] : [{ class: 'Label', n: 1, text: 'Bag', at: button() }]
        }),
        answers = {
          describeStage: () => ({ ...frame(), tree: tree() }),
          momentOf: () => ({
            // What came to the stage together tells how far the scene is.
            ages: age() < 0 ? [] : ['Bag', 'Map', 'Gold', 'Mail'].map(one => [one, age()]),
            ...{ now: (frames * 1000) / 60, rest: 0 },
            ...{ random: 1, day: 5, pictures: 1 },
            frame: frame()
          }),
          whereIsBag: () =>
            [button()[0] + 40, button()[1] + 20].map((one, n) => (one * [laid.width, laid.height][n]) / stage()[n]),
          gameState: () => ({ ready: true }),
          stageState: () => 'draws',
          wholeUnits: given => given.place
        };
      answers.describeGame = answers.describeStage;
      return {
        ...{ on() {}, addInitScript() {}, goto() {}, url: () => 'http://127.0.0.1:1/' },
        async setViewportSize(next) {
          resized[nth].push(frames);
          [size, due] = [next, frames + 18];
        },
        mouse: {
          move: (...place) => void (at = place),
          up() {},
          down() {
            const [x, y] = at.map((one, n) => (one * stage()[n]) / [laid.width, laid.height][n]),
              [left, up, width, height] = button();
            hits[nth].push(x >= left && x <= left + width && y >= up && y <= up + height);
            ages[nth].push(age());
          }
        },
        picture: () => {
          const png = new PNG(size);
          png.data.fill(200);
          return PNG.sync.write(png).toString('base64');
        },
        async evaluate(what, given) {
          if (!/compare\.step/.test(String(what))) return answers[what.name]?.(given) ?? null;
          frames += given;
          if (frames >= due) [laid, due] = [size, Infinity];
          if (frames >= shrinks) laid = { ...size, width: size.width / 2 };
          return null;
        }
      };
    }),
    left = [...pages],
    newContext = async () => {
      const page = left.shift();
      return {
        ...{ newPage: async () => page, close: async () => {} },
        newCDPSession: async () => ({ send: async () => ({ data: page.picture() }) })
      };
    };
  t.after(async () => (await Promise.all(servers)).forEach(server => server.close()));
  const sides = await playSides(
    { newContext },
    names.map(name => ({ name, classic: name !== 'new' })),
    { run: async player => (await run(player), player.shot('end')) },
    {
      ...{ root: folder(t), servers, view, density: 1, query: '', out: folder(t), fileOf: createFileNames() },
      ...{ control: () => ({}), turned }
    },
    20000
  );
  return { hits, ages, resized, failures: sides.flatMap(one => one.failures.map(text => text.split(' | ')[0])) };
}

// Break caught: the button of a tall game stood below the edge of the window that lay on its side. Not even the original
// got past its first screen, and nothing was compared in that window.
test('the first screen is there although its button stands below the edge of a window that lies', async t => {
  const steps = async player => {
      await player.until('Bag', { within: 60 });
      await player.step(4);
      await player.tapOn('Bag');
    },
    given = { view: { width: 720, height: 1560 }, turned: { width: 720, height: 332 } };
  const there = await pressed(t, steps, { ...given, top: () => 900 });
  assert.deepEqual([there.hits, there.failures], [[[true], [true], [true]], []]);
  // It was seen while the window lay. Nobody waited until all patience was gone and had the window turned for that.
  assert.ok(
    there.resized.every(([at]) => at < 30),
    JSON.stringify(there.resized)
  );
  // What stands below the edge of the upright window as well is not there for anybody.
  const { hits, failures, resized } = await pressed(t, steps, { ...given, top: () => 1500 });
  assert.deepEqual([hits, new Set(failures)], [[[], [], []], new Set(['Error: Nothing on the stage shows "Bag".'])]);
  assert.ok(
    resized.every(([at]) => at >= 60),
    JSON.stringify(resized)
  );
});

// Break caught: right after a window had another size, the finger went where the button had been before. It hit nothing in
// either game, and two bags that nobody had opened looked alike.
test('a press goes by the window that is there now', async t => {
  const top = height => height - 200,
    press = async (...given) => {
      const { hits, failures } = await pressed(...given);
      return { hits, failures };
    };
  assert.deepEqual(
    await press(
      t,
      async player => {
        await player.shot('home');
        await player.resize(1136, 640);
        await player.step(60);
        await player.tapOn('Bag');
      },
      { view: { width: 640, height: 1136 }, top }
    ),
    { hits: [[true], [true], [true]], failures: [] }
  );
  // Break caught: while the original had yet to lay out its stage anew, the new game had done so. Each of them pressed
  // where the other one would have had to.
  for (const [more, steps] of [
    [
      {},
      async player => {
        await player.shot('home');
        await player.resize(1136, 640);
        await player.until('Bag');
        await player.dragOn('Bag', [40, 0]);
      }
    ],
    // The game itself may change how its stage fits the window, and nobody tells the steps.
    [
      { shrinks: 50 },
      async player => {
        await player.shot('loading');
        await player.step(80);
        await player.tapOn('Bag');
      }
    ]
  ])
    assert.deepEqual(await press(t, steps, { view: { width: 640, height: 1136 }, top, ...more }), {
      ...{ hits: [[true], [true], [true]], failures: [] }
    });
  // Whoever asks the page where something is, right after the turn, hears where it is by then.
  for (const turned of [undefined, { width: 720, height: 332 }])
    assert.deepEqual(
      await press(
        t,
        async player => {
          await player.until('Bag');
          await player.tap(...(await player.evaluate(whereIsBag)));
        },
        { view: { width: 720, height: 1560 }, turned, top }
      ),
      { hits: [[true], [true], [true]], failures: [] }
    );
});

test('a press reaches what moved on while one game waited for the other', async t => {
  const steps = async player => {
    await player.step(60);
    await player.tapOn('Bag');
  };
  // The new game loads longer, so the button has not come as far there. Both press it at the same place of its way.
  for (const late of [0, 40]) {
    const { hits, ages, failures } = await pressed(t, steps, {
      ...{ view: { width: 640, height: 1136 }, late, top: (_, age) => 200 + 4 * age }
    });
    assert.deepEqual([hits, failures], [[[true], [true], [true]], []], `${late}`);
    assert.equal(new Set(ages.flat()).size, 1, JSON.stringify(ages));
  }
});

test('a review opens the window of each game on its side, turns it, and tells so', async t => {
  const tall = new PNG({ width: 40, height: 60 });
  tall.data.fill(200);
  const picture = PNG.sync.write(tall).toString('base64'),
    steps = {
      shop: `export default async player => {
        const at = () => player.page.size.width + 'x' + player.page.size.height, first = at();
        await player.step(1);
        await player.shot('goods');
        if (first !== '90x60' || at() !== '40x60') throw new Error('It was ' + first + ' and then ' + at());
      };`
    },
    played = more => playedWith(t, steps, { view: '40x60', old: { picture }, next: { picture }, ...more }),
    result = await played({ turned: true });
  assert.deepEqual(result.failures, { old: [], new: [], again: [] });
  assert.deepEqual([result.status, result.view, result.turned], ['same', '40x60@1', true]);
  assert.match(reviewText(result), /The window was opened on its side and turned once the first screen was there\./);
  assert.match(reviewPage(result), /窗口先是放倒的，第一屏出来以后才转正。/);
  const still = await played();
  assert.match(still.failures.new.join(), /It was 40x60 and then 40x60/);
  assert.doesNotMatch(reviewText(still), /on its side/);
});
