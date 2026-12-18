// SPDX-License-Identifier: Apache-2.0
// `egret verify` runs a game in a headless browser through tools/verify-game.mjs, which the engine copy carries with the
// pngjs it reads pictures with, and whose report lists what the engine warned of; `--screens` runs it on many screens
// through tools/verify-screens.mjs. The browser runs themselves are checked by examples/made-every-frame/verify.mjs and
// examples/screen-check/verify.mjs; here, what is run, from where, what the screens check finds in the controls it is
// told of, and the new warning's sentences.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describeErrorCode } from '../../packages/runtime/dist/errorHelp.js';
import { collectErrorCodes } from '../../tools/error-codes.mjs';
import { verifyArgs } from '../../tools/egret.mjs';
import { vendorGame } from '../../tools/vendor-game.mjs';
import { browserBuildTypes, insideFolder } from '../../tools/verify-game.mjs';
import { SCREENS, TOUCH_TARGET, controlFindings, prepareScreen } from '../../tools/verify-screens.mjs';

const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'egret-verify-'));

// Break caught: the wrong page, Playwright or output folder handed to the browser run, or a missing one not told.
test('EV01 verify names the page, Playwright, a new output folder and the play script, or says what is missing', () => {
  const game = temporary();
  try {
    // Where Node finds Playwright depends on the machine; the game's own node_modules stands for it here.
    const own = folder => {
      const file = path.join(folder, 'node_modules', 'playwright', 'index.mjs');
      return fs.existsSync(file) ? file : undefined;
    };
    assert.match(verifyArgs([], game, own).error, /There is no page at .*index\.html/);
    fs.writeFileSync(path.join(game, 'index.html'), '<canvas></canvas>');
    assert.match(verifyArgs([], game, own).error, /Playwright is not installed where the game is/);
    fs.mkdirSync(path.join(game, 'node_modules', 'playwright'), { recursive: true });
    fs.writeFileSync(path.join(game, 'node_modules', 'playwright', 'index.mjs'), '');
    const plan = verifyArgs(['--out', 'run'], game, own);
    assert.deepEqual(plan.args.slice(1), [
      path.join(game, 'node_modules', 'playwright', 'index.mjs'),
      path.join(game, 'index.html'),
      path.join(game, 'run')
    ]);
    assert.match(plan.tool, /tools[\\/]verify-game\.mjs$/);
    assert.ok(path.dirname(verifyArgs([], game, own).out) === os.tmpdir(), 'a new folder of the system by default');
    fs.mkdirSync(path.join(game, 'run'));
    assert.match(verifyArgs(['--out', 'run'], game, own).error, /must not exist yet/);
    assert.match(verifyArgs(['--play', 'nope.mjs'], game, own).error, /There is no script/);
    assert.match(verifyArgs(['--playwright', 'x/index.mjs'], game, own).error, /There is no Playwright/);
    assert.match(verifyArgs(['--fast'], game, own).error, /Unknown option --fast/);
    assert.match(verifyArgs(['a.html', 'b.html'], game, own).error, /Name one page/);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: an unbounded or silently ignored startup deadline, or one leaking into the screen verifier.
test('EV01A verify forwards a bounded startup timeout to the ordinary verifier only', () => {
  const game = temporary();
  try {
    const page = path.join(game, 'index.html'),
      playwright = path.join(game, 'pw.mjs'),
      play = path.join(game, 'play.mjs'),
      out = path.join(game, 'run');
    for (const file of [page, playwright, play]) fs.writeFileSync(file, '');
    const options = ['--playwright', 'pw.mjs', '--out', 'run'];
    const legacy = verifyArgs(options, game);
    assert.deepEqual(legacy.args.slice(1), [playwright, page, out]);
    for (const milliseconds of ['1', '300000']) {
      const plan = verifyArgs([...options, '--startup-timeout', milliseconds], game);
      assert.equal(plan.error, undefined);
      assert.equal(plan.tool, legacy.tool);
      assert.deepEqual(plan.args.slice(1), [playwright, page, out, '--startup-timeout', milliseconds]);
    }
    const scripted = verifyArgs(['--startup-timeout', '12345', '--play', 'play.mjs', ...options], game);
    assert.equal(scripted.error, undefined);
    assert.deepEqual(scripted.args.slice(1), [playwright, page, out, play, '--startup-timeout', '12345']);
    for (const value of ['0', '300001', '-1', '1.5', 'NaN', 'Infinity', 'abc']) {
      assert.match(verifyArgs([...options, '--startup-timeout', value], game).error, /startup-timeout/);
    }
    assert.match(verifyArgs([...options, '--startup-timeout'], game).error, /startup-timeout/);
    assert.match(verifyArgs(['--startup-timeout', '--play', 'play.mjs', ...options], game).error, /startup-timeout/);
    for (const args of [
      ['--screens', '--startup-timeout', '30000'],
      ['--startup-timeout', '30000', '--screens=phone-notch']
    ]) {
      const error = verifyArgs([...options, ...args], game).error;
      assert.match(error, /startup-timeout/);
      assert.match(error, /screens/);
    }
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: a copy whose verify cannot run for want of the tool or of pngjs, or that runs without Playwright.
test('EV02 the engine copy carries verify-game and pngjs, and verify there names the Playwright it lacks', () => {
  const game = temporary();
  try {
    fs.writeFileSync(path.join(game, 'index.html'), '<canvas></canvas>');
    vendorGame(game, ['@egret/engine']);
    const tool = path.join(game, 'vendor', 'egret', 'tools', 'verify-game.mjs');
    assert.ok(fs.existsSync(tool));
    assert.ok(fs.existsSync(path.join(game, 'vendor', 'egret', 'tools', 'verify-screens.mjs')));
    assert.ok(fs.existsSync(path.join(game, 'vendor', 'egret', 'third-party', 'pngjs', 'LICENSE')));
    const { PNG } = createRequire(tool)('../third-party/pngjs/lib/png.js');
    assert.equal(typeof PNG.sync.read, 'function');
    assert.match(fs.readFileSync(path.join(game, 'vendor', 'SOURCE.md'), 'utf8'), /`pngjs` \(MIT/);
    const run = spawnSync(process.execPath, ['vendor/egret.mjs', 'verify', '--playwright', 'none/index.mjs'], {
      cwd: game,
      encoding: 'utf8'
    });
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stdout, /There is no Playwright at .*none[\\/]index\.mjs/);
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: a game's M4A sound served by verify without a sound's type, while MP3, WAV and OGG had theirs.
test('EV02A verify serves MP3, WAV, OGG and M4A sounds under their own types', () => {
  assert.deepEqual(
    ['.mp3', '.wav', '.ogg', '.m4a'].map(extension => browserBuildTypes[extension]),
    ['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4']
  );
});

// Break caught: a warning code an agent cannot look up, or that is told in one language only.
test('EV03 PLAY_MADE_EVERY_FRAME is an engine code with a sentence in English and Chinese', () => {
  assert.ok(collectErrorCodes().includes('PLAY_MADE_EVERY_FRAME'));
  assert.match(
    describeErrorCode('PLAY_MADE_EVERY_FRAME', 'en'),
    /^A warning of play, not an error: update made a text/
  );
  assert.match(describeErrorCode('PLAY_MADE_EVERY_FRAME', 'zh'), /^这是 play 的告警/);
});

// Break caught: --screens running the one-window check, a screen name taken for the page, or a misspelt screen run as
// nothing.
test('EV04 verify --screens runs selected profiles with optional preparation and play scripts', () => {
  const game = temporary();
  try {
    fs.writeFileSync(path.join(game, 'index.html'), '<canvas></canvas>');
    const playwright = path.join(game, 'pw.mjs');
    fs.writeFileSync(playwright, '');
    const plan = verifyArgs(['--screens', '--playwright', 'pw.mjs', '--out', 'run'], game);
    assert.match(plan.tool, /tools[\\/]verify-screens\.mjs$/);
    assert.deepEqual(plan.args.slice(1), [
      playwright,
      path.join(game, 'index.html'),
      path.join(game, 'run'),
      Object.keys(SCREENS).join(',')
    ]);
    assert.deepEqual(plan.screens, Object.keys(SCREENS));
    const two = verifyArgs(['--screens=phone-notch,desktop', '--playwright', 'pw.mjs'], game);
    assert.equal(two.args.at(-1), 'phone-notch,desktop');
    assert.match(path.basename(two.out), /^egret-screens-/);
    assert.match(verifyArgs(['--screens=phone', '--playwright', 'pw.mjs'], game).error, /not phone\./);
    assert.match(verifyArgs(['--screens=', '--playwright', 'pw.mjs'], game).error, /The screens are phone-small/);
    assert.match(verifyArgs(['--screens=desktop,desktop', '--playwright', 'pw.mjs'], game).error, /only once/);
    fs.writeFileSync(path.join(game, 'play.mjs'), '');
    const route = verifyArgs(
      ['--screens=phone-notch,desktop', '--play', 'play.mjs', '--playwright', 'pw.mjs', '--out', 'played'],
      game
    );
    assert.match(route.tool, /tools[\\/]verify-screens\.mjs$/);
    assert.deepEqual(route.args.slice(1), [
      playwright,
      path.join(game, 'index.html'),
      path.join(game, 'played'),
      'phone-notch,desktop',
      '--play',
      path.join(game, 'play.mjs')
    ]);
    assert.match(
      verifyArgs(['--screens', '--play', 'missing.mjs', '--playwright', 'pw.mjs'], game).error,
      /There is no script/
    );
    fs.writeFileSync(path.join(game, 'prepare.mjs'), 'export default async () => "market";');
    const prepared = verifyArgs(
      ['--screens=phone-notch,desktop', '--prepare', 'prepare.mjs', '--playwright', 'pw.mjs', '--out', 'prepared'],
      game
    );
    assert.deepEqual(prepared.args.slice(1), [
      playwright,
      path.join(game, 'index.html'),
      path.join(game, 'prepared'),
      'phone-notch,desktop',
      '--prepare',
      path.join(game, 'prepare.mjs')
    ]);
    const both = verifyArgs(
      [
        '--screens=phone-notch',
        '--play',
        'play.mjs',
        '--prepare',
        'prepare.mjs',
        '--playwright',
        'pw.mjs',
        '--out',
        'both'
      ],
      game
    );
    assert.deepEqual(both.args.slice(1), [
      playwright,
      path.join(game, 'index.html'),
      path.join(game, 'both'),
      'phone-notch',
      '--prepare',
      path.join(game, 'prepare.mjs'),
      '--play',
      path.join(game, 'play.mjs')
    ]);
    assert.match(
      verifyArgs(['--prepare', 'prepare.mjs', '--playwright', 'pw.mjs'], game).error,
      /--prepare requires --screens/
    );
    assert.match(
      verifyArgs(['--screens', '--prepare', 'missing.mjs', '--playwright', 'pw.mjs'], game).error,
      /There is no preparation script/
    );
    assert.match(
      verifyArgs(['--screens', '--prepare', '.', '--playwright', 'pw.mjs'], game).error,
      /There is no preparation script/
    );
    assert.match(verifyArgs(['--screens', '--prepare'], game).error, /--prepare takes a path/);
    assert.match(
      verifyArgs(['--screens', '--prepare', 'https://example.invalid/prepare.mjs', '--playwright', 'pw.mjs'], game)
        .error,
      /There is no preparation script/
    );
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: a screen whose stand-in insets leave no safe part, or one too small to be a phone.
test('EV05 every screen is whole CSS pixels with a safe part, and phones and tablets take touch', () => {
  for (const [name, screen] of Object.entries(SCREENS)) {
    assert.ok(Number.isInteger(screen.width) && Number.isInteger(screen.height), name);
    const { top, right, bottom, left } = screen.insets;
    assert.ok(left + right < screen.width / 2 && top + bottom < screen.height / 2, name);
    assert.equal(screen.touch, name !== 'desktop', name);
  }
  assert.ok(SCREENS['phone-notch'].insets.top > 0 && SCREENS['phone-notch-wide'].insets.left > 0);
});

// A measured Fold7 cover-screen landscape browser viewport supplements (not replaces) the unfolded profile.
test('EV05A the ninth profile covers the measured folded phone CSS viewport and remains explicitly selectable', () => {
  assert.equal(Object.keys(SCREENS).length, 9);
  assert.deepEqual(SCREENS['foldable-cover-wide'], {
    width: 873,
    height: 325,
    scale: 2.625,
    touch: true,
    insets: { top: 0, right: 0, bottom: 0, left: 0 }
  });
  assert.deepEqual(SCREENS.foldable, {
    width: 884,
    height: 1104,
    scale: 2.5,
    touch: true,
    insets: { top: 0, right: 0, bottom: 0, left: 0 }
  });
  const game = temporary();
  try {
    fs.writeFileSync(path.join(game, 'index.html'), '<canvas></canvas>');
    fs.writeFileSync(path.join(game, 'pw.mjs'), '');
    const all = verifyArgs(['--screens', '--playwright', 'pw.mjs'], game);
    assert.ok(all.screens.includes('foldable-cover-wide') && all.screens.includes('foldable'));
    const one = verifyArgs(['--screens=foldable-cover-wide', '--playwright', 'pw.mjs'], game);
    assert.deepEqual(one.screens, ['foldable-cover-wide']);
    assert.equal(one.args.at(-1), 'foldable-cover-wide');
  } finally {
    fs.rmSync(game, { recursive: true, force: true });
  }
});

// Break caught: a control under the notch passed, a nested control told as overlapping its holder, a mouse held to a
// finger's size, or a control told without the name an agent finds it by.
test('EV06 the screens check finds controls outside the safe part, smaller than a finger, or covering each other', () => {
  const safe = { x: 0, y: 59, width: 393, height: 759 };
  const controls = [
    { name: 'Pause', x: 300, y: 10, width: 80, height: 44 },
    { name: 'Jump', x: 20, y: 600, width: 120, height: 60 },
    { name: 'Fire', x: 120, y: 600, width: 120, height: 60 },
    { name: 'Panel', x: 100, y: 200, width: 200, height: 200 },
    { name: 'Inside', x: 120, y: 220, width: 60, height: 60 },
    { name: '', x: 330.4, y: 700, width: TOUCH_TARGET - 1, height: 50 }
  ];
  assert.deepEqual(controlFindings(controls, safe, true), [
    { check: 'inSafeArea', severity: 'error', control: 'Pause', rect: { x: 300, y: 10, width: 80, height: 44 } },
    { check: 'touchTarget', severity: 'warning', control: 'the control at 330, 700', size: [43, 50] },
    { check: 'apart', severity: 'warning', controls: ['Jump', 'Fire'] }
  ]);
  assert.deepEqual(
    controlFindings(controls, safe, false).map(finding => finding.check),
    ['inSafeArea', 'apart'],
    'a mouse needs no finger-sized target'
  );
  // Edges that touch, and a pixel of rounding at the edge of the safe part, are not findings.
  assert.deepEqual(
    controlFindings(
      [
        { name: 'A', x: 0, y: 58.5, width: 60, height: 60 },
        { name: 'B', x: 60, y: 58.5, width: 60, height: 60 }
      ],
      safe,
      true
    ),
    []
  );
});

// A prepared screen must report the scene it reached; a rejection or asynchronous timeout is a failure.
test('EV07 preparation reports its actual scene, rejections and asynchronous deadline', async () => {
  const screen = { name: 'phone-notch' };
  const player = { read: async () => 'market' };
  assert.deepEqual(
    await prepareScreen(
      async (p, s) => {
        assert.equal(s, screen);
        return p.read();
      },
      player,
      screen
    ),
    { pass: true, scene: 'market' }
  );
  assert.match(
    (
      await prepareScreen(
        async () => {
          throw new Error('not ready');
        },
        player,
        screen
      )
    ).error,
    /not ready/
  );
  assert.match((await prepareScreen(async () => ' ', player, screen)).error, /nonempty scene name/);
  assert.match((await prepareScreen(() => new Promise(() => {}), player, screen, 10)).error, /exceeded 10 ms/);
});

// Screen reports with native ancestry and clipped input geometry must not
// mistake a list's exposed edge for an intrinsically undersized control.
test('EV06 native clipped controls use exposed safe geometry and genuine containment/occlusion evidence', () => {
  const safe = { x: 0, y: 59, width: 393, height: 759 };
  const controls = [
    { id: '1', ancestors: [], name: 'Scattered outside', x: 320, y: 50, width: 70, height: 48 },
    {
      id: '2',
      ancestors: [],
      name: 'Clipped row',
      x: 20,
      y: 80,
      width: 110,
      height: 17,
      authored: { x: 20, y: 50, width: 110, height: 60 }
    },
    {
      id: '3',
      ancestors: [],
      name: 'Small clipped row',
      x: 20,
      y: 120,
      width: 32,
      height: 18,
      authored: { x: 20, y: 112, width: 32, height: 24 }
    },
    { id: '4', ancestors: [], name: 'Independent card', x: 180, y: 200, width: 180, height: 150 },
    { id: '5', ancestors: [], name: 'Unrelated inside', x: 202, y: 220, width: 48, height: 48 },
    { id: '6', ancestors: ['4'], name: 'Real descendant', x: 270, y: 280, width: 48, height: 48 },
    {
      id: '7',
      ancestors: [],
      name: 'Covered',
      x: 20,
      y: 600,
      width: 60,
      height: 60,
      blockedBy: 'HUD blocker',
      coveredBy: ['HUD panel']
    }
  ];
  const findings = controlFindings(controls, safe, true);
  assert.ok(findings.some(f => f.check === 'inSafeArea' && f.control === 'Scattered outside'));
  assert.ok(!findings.some(f => f.check === 'inSafeArea' && f.control === 'Clipped row'));
  assert.ok(!findings.some(f => f.check === 'touchTarget' && f.control === 'Clipped row'));
  assert.deepEqual(findings.find(f => f.check === 'touchTarget' && f.control === 'Small clipped row')?.size, [32, 24]);
  assert.deepEqual(
    findings.filter(f => f.check === 'apart').map(f => f.controls),
    [['Independent card', 'Unrelated inside']]
  );
  assert.ok(findings.some(f => f.check === 'occluded' && f.control === 'Covered' && f.by === 'HUD blocker'));
  assert.ok(
    findings.some(
      f => f.check === 'occluded' && f.control === 'Covered' && f.by === 'HUD panel' && f.source === 'paint'
    )
  );
});

test('EV timeline reads distinct animation frame times, keeps ordered slow streaks and enforces optional budgets', async () => {
  const { frameIntervals } = await import('../../tools/verify-game.mjs');
  assert.equal(typeof frameIntervals, 'function');
  const r = frameIntervals([5, 5, 20, 70, 120, 130, 130, 145], { p95Ms: 45, maxMs: 60, consecutiveSlow: 1 });
  assert.deepEqual(r.intervalsMs, [15, 50, 50, 10, 15]);
  assert.equal(r.p95Ms, 50);
  assert.equal(r.p99Ms, 50);
  assert.equal(r.consecutiveSlow, 2);
  assert.equal(r.pass, false);
  assert.deepEqual(r.exceeded, ['p95Ms', 'consecutiveSlow']);
  assert.equal(frameIntervals([100, 120], { maxMs: 20 }).pass, true);
  assert.equal(frameIntervals([100], { maxMs: 20 }).pass, false);
  assert.throws(() => frameIntervals([0, 1], { maxMs: -1 }));
  assert.throws(() => frameIntervals([0, 1], { typo: 5 }));
});

// Break caught: a page on another drive than the checkout served from the checkout's root, where its address is a 404,
// a sibling folder whose name begins with the checkout's taken for the checkout, or a folder named ..x taken for outside.
test('EV08 a page is served from the checkout only when it lies inside it, by the rules of its platform', () => {
  const windows = [
    ['C:\\repo\\Egret', 'D:\\games\\My\\index.html', false],
    ['C:\\repo\\Egret', '\\\\server\\share\\My\\index.html', false],
    ['C:\\repo\\Egret', 'C:\\repo\\Egret-games\\My\\index.html', false],
    ['C:\\repo\\Egret', 'C:\\repo\\index.html', false],
    ['C:\\repo\\Egret', 'C:\\repo\\Egret\\examples\\play\\index.html', true],
    ['C:\\repo\\Egret', 'c:\\REPO\\egret\\examples\\index.html', true],
    ['C:\\repo\\Egret', 'C:\\repo\\Egret\\..games\\index.html', true]
  ];
  for (const [folder, file, inside] of windows) assert.equal(insideFolder(folder, file, path.win32), inside, file);
  const posix = [
    ['/repo/Egret', '/games/My/index.html', false],
    ['/repo/Egret', '/repo/Egret-games/index.html', false],
    ['/repo/Egret', '/repo/egret/index.html', false],
    ['/repo/Egret', '/repo/Egret/examples/index.html', true],
    ['/repo/Egret', '/repo/Egret/..games/index.html', true]
  ];
  for (const [folder, file, inside] of posix) assert.equal(insideFolder(folder, file, path.posix), inside, file);
  // Both tools choose their serving root with it, under the rules of the system they run on.
  for (const tool of ['verify-game.mjs', 'verify-screens.mjs']) {
    const source = fs.readFileSync(new URL('../../tools/' + tool, import.meta.url), 'utf8');
    assert.match(source, /= insideFolder\(root, file\),\n\s+base = /, tool);
  }
});
