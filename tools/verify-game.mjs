// SPDX-License-Identifier: Apache-2.0
// Usage: node tools/verify-game.mjs <absolute Playwright index.mjs> <game.html> <new output directory> [play.mjs] [--startup-timeout <ms>]
// Runs one game page in a headless browser with software rendering and says whether it starts, draws, keeps drawing,
// answers input and makes sound. It is the check to run after writing or changing a game: it prints a report, writes
// it as report.json beside three pictures of the page, and exits with 1 when a check fails.
//
// It plays blind: it holds the arrows, W A S D and Space in turn, clicks five places and drags twice. A game that needs a
// particular move to change (a puzzle, a menu) can pass every other check and fail `reactsOrMoves`; look at the
// pictures. A page inside this checkout is served from its root, so that an import map to /packages works; any
// other page is served from its own folder, and asking for anything outside the server fails `noExternalRequests`.
// Frame rates under software rendering are far below a device's and are not a measure of the game.
// Ordinary verification waits for a visible, painted canvas and an advancing frame sample before blind input.
// A game may declare window.egretGame.ready=false during loading, then true when its initial view is ready.
//
// Blind play does not reach the end of a game. A fourth argument names a script that plays it as a person would:
//
//   export const stage = { width: 480, height: 270 };       // the width and height given to `play`
//   export default async function (player) {
//     // With export const fixedClock = true, hold a key across await player.advance(2) instead.
//     await player.key('right', 2);                            // hold a key for two seconds; player.key('space') presses it
//     await player.tap(240, 150);                              // in the stage's own units, as are move, press, release and drag
//     await player.drag(100, 100, 300, 100);                   // press, move over 0.3 seconds, and let go
//     await player.until(look => player.alike(look(240, 150), 0x3b82f6), 'the button to show', 20);
//     player.expect((await player.sounds()) > 0, 'a sound was made');
//     await player.picture('won');
//   }
//
// `look` gives the colour the page shows at a place of the stage. `player.until(test, label, seconds)` looks again
// about every 0.12 seconds of real time until `test(look)` is true, and fails after `seconds` (20 unless given).
// `player.read(fn)` runs a function in the page, for what a game keeps on `window`: `player.read(() => window.state.level)`.
// `player.warnings()` gives the engine's warnings so far (`{ code, message }`), which the report lists as `engineWarnings`:
// the page is given a `globalThis.__egretAgent` before it starts, which the engine tells of every warning, whether or not
// the game asked for them (a frame near its limit of images, a text made in every frame of update).
// The script runs on the page loaded afresh, with what blind play saved forgotten, after the blind checks; what it
// throws fails the check `played`.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
/** pngjs: installed beside this checkout, or, in a game's engine copy, the one copied under third-party/. */
export function loadPng() {
  const require = createRequire(import.meta.url);
  try {
    return require('pngjs');
  } catch {
    return require('../third-party/pngjs/lib/png.js');
  }
}
// Both serving modes use the same types. The staged build still admits only its listed files when supplied.
export const browserBuildTypes = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.fnt': 'application/octet-stream',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.bin': 'application/octet-stream'
});
/** The colours of a picture in steps of sixteen, and the share of the commonest one. */
export function pictureStats(png) {
  const seen = new Map(),
    data = png.data;
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return { colors: seen.size, dominant: Math.max(...seen.values()) / (data.length / 4) };
}
/** The share of the pixels of two pictures of one size that differ by more than a rounding of colour. */
export function pictureChange(a, b) {
  if (a.width !== b.width || a.height !== b.height) return 1;
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4)
    if (
      Math.abs(a.data[i] - b.data[i]) +
        Math.abs(a.data[i + 1] - b.data[i + 1]) +
        Math.abs(a.data[i + 2] - b.data[i + 2]) >
      36
    )
      changed++;
  return changed / (a.data.length / 4);
}
function observedChecks(seen) {
  const errors = [
    ...(seen.loadError ? ['load: ' + seen.loadError] : []),
    ...seen.pageErrors.map(error => 'pageerror: ' + error),
    ...seen.rejections.map(error => 'unhandled rejection: ' + error),
    ...seen.consoleErrors.map(error => 'console.error: ' + error)
  ];
  return {
    noErrors: {
      pass: errors.length === 0 && seen.failedRequests.length === 0,
      errors,
      failedRequests: seen.failedRequests
    },
    noExternalRequests: { pass: seen.externalRequests.length === 0, externalRequests: seen.externalRequests },
    hasCanvas: {
      pass: seen.canvases.some(canvas => canvas.w > 0 && canvas.h > 0 && canvas.visible !== false),
      canvases: seen.canvases
    }
  };
}

/** The checks of a run, from what was seen. Each has `pass` and what it was decided from. */
export function gameChecks(seen) {
  const changed = Math.max(seen.changedAfterFirstInputs, seen.changedAtEnd, seen.changedMostDuringInput);
  return {
    ...observedChecks(seen),
    ...(seen.startup ? { startupReady: seen.startup } : {}),
    drawsSomething: {
      pass: hasPicture(seen.start),
      ...seen.start,
      note: 'colours are counted in steps of sixteen; dominant is the share of the commonest colour'
    },
    keepsRunning: {
      pass: seen.framesPerSecondIdle >= 2 && seen.framesPerSecondPlaying >= 2,
      framesPerSecondIdle: seen.framesPerSecondIdle,
      framesPerSecondPlaying: seen.framesPerSecondPlaying,
      note: 'requestAnimationFrame callbacks must keep advancing while idle and during input; not GPU or presentation FPS'
    },
    reactsOrMoves: {
      pass: changed > 0.004,
      changedAfterFirstInputs: seen.changedAfterFirstInputs,
      changedAtEnd: seen.changedAtEnd,
      changedMostDuringInput: seen.changedMostDuringInput
    },
    makesSound: { pass: seen.soundsStarted > 0, audioContexts: seen.audioContexts, soundsStarted: seen.soundsStarted }
  };
}

/** Distinct RAF timestamps, including slow runs. They describe observed callbacks, not GPU presentations. */
export function frameIntervals(times, budget = {}) {
  const names = ['p95Ms', 'p99Ms', 'maxMs', 'consecutiveSlow'];
  if (
    !budget ||
    typeof budget !== 'object' ||
    Array.isArray(budget) ||
    Object.keys(budget).some(
      k =>
        !names.includes(k) ||
        !Number.isFinite(budget[k]) ||
        budget[k] < 0 ||
        (k === 'consecutiveSlow' && !Number.isInteger(budget[k]))
    )
  )
    throw new TypeError('Invalid frameBudget');
  const intervalsMs = [];
  let previous,
    run = 0,
    consecutiveSlow = 0;
  for (const t of times) {
    if (!Number.isFinite(t) || t < previous) throw new TypeError('Invalid RAF timestamp');
    if (previous !== undefined && t > previous) {
      const dt = t - previous;
      intervalsMs.push(dt);
      run = dt > 1000 / 30 ? run + 1 : 0;
      consecutiveSlow = Math.max(consecutiveSlow, run);
    }
    previous = t;
  }
  const sorted = intervalsMs.slice().sort((a, b) => a - b);
  const at = p => sorted[Math.ceil(p * sorted.length) - 1] ?? null;
  const stats = { p95Ms: at(0.95), p99Ms: at(0.99), maxMs: at(1), consecutiveSlow };
  const exceeded = names.filter(k => budget[k] !== undefined && (!sorted.length || stats[k] > budget[k]));
  return { ...stats, intervalsMs, exceeded, pass: sorted.length > 0 && exceeded.length === 0 };
}

/** What a page is told to count before any of its scripts runs. */
export function counters(insets) {
  const verify = (window.__verify = {
    frames: 0,
    audioContexts: 0,
    soundsStarted: 0,
    rejections: [],
    engineWarnings: []
  });
  // The engine tells this of every warning of the game; the report lists the first fifty.
  // A screen pass uses the same input, sound and warning witnesses as scripted one-window play, with the screen
  // probe and its stand-in insets added before the game starts.
  const screens =
    insets === undefined
      ? undefined
      : (window.__egretScreens = {
          warnings: verify.engineWarnings,
          controls: undefined,
          screen: undefined,
          receipts: 0
        });
  window.__egretAgent = Object.freeze({
    warning(warning) {
      if (verify.engineWarnings.length < 50)
        verify.engineWarnings.push({
          code: String(warning?.code),
          message: String(warning?.message ?? '').slice(0, 300)
        });
    },
    ...(screens === undefined
      ? {}
      : {
          insets,
          controls(controls, screen) {
            screens.controls = controls;
            screens.screen = screen;
            screens.receipts++;
          }
        })
  });
  const frame = window.requestAnimationFrame.bind(window);
  const ticks = [];
  let count = 0,
    last,
    measurement;
  Object.defineProperty(verify, 'frameTimes', {
    value: (reset, id) => {
      const dropped = count - ticks.length;
      const pos = count % 4097;
      const values = ticks.slice(pos).concat(ticks.slice(0, pos));
      if (reset) {
        measurement = id;
        ticks.length = 0;
        count = 0;
        last = undefined;
      }
      return { values, dropped, measurement };
    }
  });
  window.requestAnimationFrame = callback =>
    frame(time => {
      if (time !== last) {
        ticks[count++ % 4097] = time;
        last = time;
      }
      verify.frames++;
      callback(time);
    });
  window.addEventListener('unhandledrejection', event => {
    const reason = event.reason;
    verify.rejections.push(
      String((reason && (reason.code ? reason.code + ': ' : '') + (reason.stack || reason.message)) || reason).slice(
        0,
        900
      )
    );
  });
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = window[name];
    if (!Real) continue;
    window[name] = class extends Real {
      constructor(...args) {
        super(...args);
        verify.audioContexts++;
      }
    };
  }
  // A buffer source has a start of its own; oscillators and constant sources share the one below them.
  for (const name of ['AudioScheduledSourceNode', 'AudioBufferSourceNode']) {
    const prototype = window[name]?.prototype;
    if (!prototype || !Object.prototype.hasOwnProperty.call(prototype, 'start')) continue;
    const start = prototype.start;
    prototype.start = function (...args) {
      verify.soundsStarted++;
      return start.apply(this, args);
    };
  }
}

/** Whether two colours, each `0xRRGGBB`, are the same but for `tolerance` in each part. */
export function coloursAlike(a, b, tolerance = 12) {
  return [16, 8, 0].every(shift => Math.abs(((a >> shift) & 255) - ((b >> shift) & 255)) <= tolerance);
}
const KEYS = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  space: 'Space',
  enter: 'Enter',
  escape: 'Escape',
  shift: 'ShiftLeft'
};
/** The key Playwright is asked for, from the name a game asks its keys by. */
export function keyOf(name) {
  const key = String(name);
  if (KEYS[key.toLowerCase()] !== undefined) return KEYS[key.toLowerCase()];
  if (/^[a-z]$/i.test(key)) return 'Key' + key.toUpperCase();
  if (/^[0-9]$/.test(key)) return 'Digit' + key;
  return key;
}
/**
 * The quarter turn that a computed CSS `transform` shows a canvas with: 90 clockwise, -90 the other way, 0 for none. The
 * engine turns the canvas of a 2D game that has an `orientation`, on a phone that is held the other way.
 */
export function quarterTurn(transform) {
  const [a, b, c, d] = (/^matrix\(([^)]*)\)$/.exec(String(transform))?.[1] ?? '1, 0, 0, 1').split(',').map(Number);
  return a === 0 && d === 0 && b * c < 0 ? (b > 0 ? 90 : -90) : 0;
}
/**
 * Where a place of a stage of `width` by `height` is on a page whose canvas has the box given, turned as `box.turn` has
 * it. On a turned canvas one side of the stage is the far edge of the box, which the box does not contain: a place on it
 * is given just inside.
 */
export function stagePlace(box, width, height, x, y) {
  const inside = (edge, back) => edge - (back === 0 ? 0.01 : back);
  if (box.turn === 90) return [inside(box.x + box.w, (y * box.w) / height), box.y + (x * box.h) / width];
  if (box.turn === -90) return [box.x + (y * box.w) / height, inside(box.y + box.h, (x * box.h) / width)];
  return [box.x + (x * box.w) / width, box.y + (y * box.h) / height];
}
/** Pause before navigation so the game's first timers and frame requests already use the same clock.
 * The host deadline, network, audio and device events remain real. Never skip intermediate callbacks with fastForward.
 */
export async function installGameClock(tab) {
  // pauseAt installs a paused clock on a fresh context. A separate install lets
  // command latency change performance.now() and the first RAF after a reload.
  await tab.clock.pauseAt(new Date(Date.UTC(2020, 0, 1, 0, 0, 1)));
}

export function advanceSeconds(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0.001 || seconds > 60)
    throw new RangeError('advance takes 0.001 to 60 seconds.');
  return seconds;
}

/** What a script is given to play a game with: input in the stage's own units, and the page read from its pictures. */
export function driver(
  tab,
  PNG,
  out,
  size,
  { uniquePictures = false, picturePrefix = 'played-', warnings, sounds, fixedClock = false, boundedInput = false } = {}
) {
  const usedPictures = new Set();
  let fraction = 0;
  const box = async () => {
    const canvases = await tab.evaluate(() =>
      [...document.querySelectorAll('canvas')].map(canvas => {
        const bounds = canvas.getBoundingClientRect(),
          transform = typeof getComputedStyle === 'function' ? getComputedStyle(canvas).transform : undefined;
        return { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height, transform };
      })
    );
    const largest = canvases.filter(one => one.w > 0 && one.h > 0).sort((p, q) => q.w * q.h - p.w * p.h)[0];
    if (largest === undefined) throw new Error('The page has no canvas to play on');
    const { transform, ...place } = largest;
    // The places of a script with a stage are those of the game as it is seen, turned or not. Without one they are the
    // page's CSS pixels from the corner of the canvas, as the controls it is told of are, and are not turned.
    return { ...place, turn: size ? quarterTurn(transform) : 0 };
  };
  const at = async (x, y) => {
    const canvas = await box();
    const width = size?.width ?? canvas.w,
      height = size?.height ?? canvas.h;
    const point = stagePlace(canvas, width, height, x, y);
    if (boundedInput) {
      const viewport = tab.viewportSize();
      if (
        !(
          x >= 0 &&
          x < width &&
          y >= 0 &&
          y < height &&
          point[0] >= 0 &&
          point[0] < viewport.width &&
          point[1] >= 0 &&
          point[1] < viewport.height
        )
      )
        throw new RangeError('Outside the visible canvas.');
    }
    return point;
  };
  const game = {
    page: tab,
    alike: coloursAlike,
    wait: seconds => tab.waitForTimeout(seconds * 1000),
    async advance(seconds) {
      if (!fixedClock) throw new Error('Export const fixedClock = true in the play script before using advance.');
      // Carry sub-millisecond rounding so sixty 1/60 steps move exactly one second.
      const exact = advanceSeconds(seconds) * 1000 + fraction;
      const ms = Math.round(exact);
      await tab.clock.runFor(ms);
      fraction = exact - ms;
      return ms;
    },
    move: async (x, y) => tab.mouse.move(...(await at(x, y))),
    async press(x, y) {
      await tab.mouse.move(...(await at(x, y)));
      await tab.mouse.down();
    },
    release: () => tab.mouse.up(),
    async tap(x, y) {
      await game.press(x, y);
      await tab.waitForTimeout(60);
      await tab.mouse.up();
    },
    /** Presses at one place, moves to another over `seconds` and lets go there, as a finger or a mouse drags. */
    async drag(x0, y0, x1, y1, seconds = 0.3) {
      await game.press(x0, y0);
      const steps = Math.max(2, Math.round(seconds * 30));
      for (let i = 1; i <= steps; i++) {
        await tab.mouse.move(...(await at(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps)));
        await tab.waitForTimeout((seconds * 1000) / steps);
      }
      await tab.mouse.up();
    },
    async key(name, seconds = 0) {
      await tab.keyboard.down(keyOf(name));
      await tab.waitForTimeout(Math.max(40, seconds * 1000));
      await tab.keyboard.up(keyOf(name));
    },
    hold: name => tab.keyboard.down(keyOf(name)),
    letGo: name => tab.keyboard.up(keyOf(name)),
    async look() {
      const canvas = await box(),
        // Stage placement and the canvas rectangle are CSS pixels, even on an emulated high-density phone.
        png = PNG.sync.read(await tab.screenshot({ scale: 'css' }));
      return (x, y) => {
        const [px, py] = stagePlace(canvas, size?.width ?? canvas.w, size?.height ?? canvas.h, x, y),
          // A place on the turned canvas's far edge is within half a pixel of the picture's end.
          column = canvas.turn === 0 ? Math.round(px) : Math.min(png.width - 1, Math.round(px)),
          row = canvas.turn === 0 ? Math.round(py) : Math.min(png.height - 1, Math.round(py)),
          o = 4 * (row * png.width + column);
        return (png.data[o] << 16) | (png.data[o + 1] << 8) | png.data[o + 2];
      };
    },
    async until(test, label = 'what was waited for', seconds = 20) {
      for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
        const result = await test(await game.look());
        if (result) return result;
        await tab.waitForTimeout(120);
      }
      throw new Error(label + ' did not happen in ' + seconds + ' seconds');
    },
    sounds: sounds ?? (() => tab.evaluate(() => window.__verify.soundsStarted)),
    warnings: warnings ?? (() => tab.evaluate(() => window.__verify.engineWarnings ?? [])),
    /** Runs a function in the page and gives what it returns: `player.read(() => window.state.collected)`. */
    read: (fn, ...args) => tab.evaluate(fn, ...args),
    expect(condition, message) {
      if (!condition) throw new Error('Expected: ' + message);
    },
    async picture(name) {
      const target = path.join(out, picturePrefix + String(name).replace(/[^A-Za-z0-9_-]+/g, '-') + '.png');
      const identity = target.toLowerCase();
      if (uniquePictures && usedPictures.has(identity)) throw new TypeError('Repeated play picture name: ' + name);
      usedPictures.add(identity);
      await tab.screenshot({ path: target });
      return target;
    }
  };
  return game;
}

export function recordScriptFailure(played, error, fallbackCode) {
  const message = String(error?.message ?? error).slice(0, 1200);
  const code = typeof error?.code === 'string' && error.code ? error.code : fallbackCode;
  played.error = String(error?.stack ?? error).slice(0, 1200);
  played.diagnostic = { code, message };
  if (error?.details !== undefined) {
    try {
      played.diagnostic.details = JSON.parse(JSON.stringify(error.details));
    } catch {
      // A script diagnostic must survive writing the report even when details are not JSON data.
    }
  }
}

function playReport(file, checks, warnings = [], pictures = {}, engineWarnings = []) {
  return {
    file,
    pass: Object.values(checks).every(check => check.pass),
    checks,
    consoleWarnings: warnings.slice(0, 10),
    // Told by the engine (see the head of this file); they do not decide the pass, and each names an engine code.
    engineWarnings,
    pictures: Object.fromEntries(Object.entries(pictures).map(([name, one]) => [name, one.path]))
  };
}

const percent = share => Math.round(share * 1000) / 10 + '%';

/** The first reason a check of the report failed, in one sentence, from what it was decided from. */
export function checkReason(name, check = {}) {
  if (typeof check.diagnostic?.message === 'string' && check.diagnostic.message) return check.diagnostic.message;
  if (typeof check.message === 'string' && check.message) return check.message;
  switch (name) {
    case 'noErrors':
      if (check.errors?.length) return check.errors[0];
      if (check.failedRequests?.length) return 'a request failed: ' + check.failedRequests[0];
      break;
    case 'noExternalRequests':
      if (check.externalRequests?.length)
        return 'a request left the page and was refused: ' + check.externalRequests[0];
      break;
    case 'hasCanvas':
      return check.canvases?.length
        ? `none of the ${check.canvases.length} canvases is visible with a size`
        : 'the page has no canvas';
    case 'startupReady':
      if (check.reason) return `startup did not become ready (${check.reason})`;
      break;
    case 'drawsSomething':
      return `the first picture looks blank: ${check.colors} colours, the commonest covering ${percent(check.dominant)}`;
    case 'keepsRunning':
      return `frames per second ${check.framesPerSecondIdle} while idle and ${check.framesPerSecondPlaying} while played; each must be at least 2`;
    case 'reactsOrMoves':
      return `the picture changed by at most ${percent(Math.max(check.changedAfterFirstInputs ?? 0, check.changedAtEnd ?? 0, check.changedMostDuringInput ?? 0))} under input; more than 0.4% counts`;
    case 'makesSound':
      return `no sound started (${check.audioContexts ?? 0} audio contexts)`;
  }
  return typeof check.error === 'string' && check.error ? check.error.split('\n')[0] : 'the check failed';
}

/** The first reason a screen of a --screens report failed: its play script, its preparation or its first error. */
function screenReason(screen) {
  if (screen.played && !screen.played.pass) return 'script: ' + (screen.played.diagnostic?.message ?? 'failed');
  const failed = [
    ...(screen.findings ?? []),
    ...(screen.preparedState?.findings ?? []),
    ...(screen.checkpoints ?? []).flatMap(checkpoint =>
      (checkpoint.findings ?? []).map(finding => ({ ...finding, checkpoint: checkpoint.name }))
    )
  ].find(finding => finding.severity === 'error');
  if (!failed) return 'the screen failed';
  const what = failed.control ?? failed.controls?.join(' / ') ?? failed.error ?? failed.errors?.[0];
  return (failed.checkpoint ? `at ${failed.checkpoint}: ` : '') + failed.check + (what ? ' ' + what : '');
}

/**
 * What an agent reads first of a report of this tool or of tools/verify-screens.mjs: the pass, each failed check (each
 * failed screen) with the first reason it failed, how many warnings the engine gave and the pictures. tools/egret.mjs
 * prints it for `verify --json`, and tools/agent-bench.mjs scores with it.
 */
export function reportSummary(report) {
  if (Array.isArray(report?.screens)) {
    const screens = report.screens;
    return {
      pass: report.pass === true,
      kind: 'screen',
      total: screens.length,
      failed: screens
        .filter(screen => !screen.pass)
        .map(screen => ({ name: screen.name, reason: screenReason(screen) })),
      engineWarnings: screens.reduce((sum, screen) => sum + (screen.engineWarnings?.length ?? 0), 0),
      pictures: screens
        .filter(screen => typeof screen.picture === 'string')
        .map(screen => ({ name: screen.name, path: screen.picture }))
    };
  }
  const checks = Object.entries(report?.checks ?? {});
  const played = report?.checks?.played?.pictures ?? [];
  return {
    pass: report?.pass === true,
    kind: 'check',
    total: checks.length,
    failed: checks
      .filter(([, check]) => !check?.pass)
      .map(([name, check]) => ({ name, reason: checkReason(name, check) })),
    engineWarnings: report?.engineWarnings?.length ?? 0,
    pictures: [
      ...Object.entries(report?.pictures ?? {}).map(([name, file]) => ({ name, path: file })),
      ...played.map(file => ({ name: path.basename(file, '.png'), path: file }))
    ]
  };
}

const DEFAULT_STARTUP_TIMEOUT_MS = 60_000;
const STARTUP_SAMPLE_MS = 1000;
const STARTUP_POLL_MS = 250;

function hasPicture(stats) {
  return stats.colors >= 3 && stats.dominant < 0.995;
}

/**
 * Whether the absolute path `file` lies inside the absolute folder `folder`, by the rules of `paths`: the path module of
 * the system the tool runs on, or path.win32 or path.posix by name. On Windows a page on another drive or share is
 * outside, whatever the relative path begins with. The engine copy of a game carries this file without tools/lib, so the
 * test is written here.
 */
export function insideFolder(folder, file, paths = path) {
  const relative = paths.relative(folder, file);
  return relative !== '..' && !relative.startsWith('..' + paths.sep) && !paths.isAbsolute(relative);
}

/** The timeout for the ordinary verifier, including navigation and the first usable sample. */
export function parseStartupTimeout(value) {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(number) || number < 1 || number > 300_000)
    throw new TypeError('--startup-timeout takes an integer from 1 to 300000 milliseconds.');
  return number;
}

function usableCanvas(canvas) {
  return canvas.visible !== false && canvas.w > 0 && canvas.h > 0 && canvas.pixelWidth > 0 && canvas.pixelHeight > 0;
}

function visibleCanvas(state) {
  return (state?.canvases ?? []).some(usableCanvas);
}

function startupGate(state, net) {
  if (state.ready === false) return 'declared-ready';
  if (!visibleCanvas(state)) return 'visible-canvas';
  if (state.ready !== true && net.pending > 0) return 'asset-requests';
  return undefined;
}

// Playwright evaluate can wait indefinitely for a blocked page. The outside monotonic deadline also
// bounds that case; closing the browser in the owning runner retires outstanding page operations.
async function withinStartupDeadline(deadline, operation) {
  const remaining = Math.ceil(deadline - performance.now());
  const timeoutError = () => Object.assign(new Error('Startup deadline reached.'), { code: 'VERIFY_STARTUP_TIMEOUT' });
  if (remaining <= 0) throw timeoutError();
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => operation(remaining)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(timeoutError()), remaining);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Each ordinary navigation gets its own deadline. Reuse the accepted screenshot and interval as the
// original draw/idle checks, rather than sampling a second, possibly different loading state.
async function observeStartup({ navigate, state, wait, capture, network, timeoutMs, fixedClock = false }) {
  const started = performance.now(),
    deadline = started + timeoutMs;
  let last,
    picture,
    fpsIdle = 0,
    sampleMs = 0,
    framesObserved = 0,
    waitingFor = 'navigation';
  const receipt = (pass, reason, message) => ({
    pass,
    source: typeof last?.ready === 'boolean' ? 'declared' : 'observed',
    elapsedMs: Math.round(performance.now() - started),
    timeoutMs,
    reason: reason === 'timeout' ? 'timeout-' + waitingFor : reason,
    timedOut: reason === 'timeout',
    ...(pass ? {} : { waitingFor, ...(message ? { message } : {}) }),
    pendingRequests: network().pending,
    hasVisibleCanvas: visibleCanvas(last),
    ...(fixedClock ? { clock: 'playwright-fixed', sampleMs } : {}),
    framesPerSecondIdle: fpsIdle,
    framesObserved,
    pictureObserved: picture !== undefined,
    ...(picture ? { colors: picture.colors, dominant: picture.dominant } : {})
  });
  try {
    await withinStartupDeadline(deadline, navigate);
    waitingFor = 'observation';
    while (performance.now() < deadline) {
      const before = await withinStartupDeadline(deadline, state),
        beforeNet = network();
      last = before;
      const blocker = startupGate(before, beforeNet);
      waitingFor = blocker ?? (picture && hasPicture(picture) ? 'frames' : 'frames-and-nonblank-picture');
      const begun = performance.now();
      await withinStartupDeadline(deadline, remaining => {
        const duration = Math.min(blocker ? STARTUP_POLL_MS : STARTUP_SAMPLE_MS, remaining);
        sampleMs = fixedClock ? Math.floor(duration) : duration;
        return wait(sampleMs);
      });
      const after = await withinStartupDeadline(deadline, state),
        afterNet = network();
      last = after;
      // Virtual callback density is measured in page time. The timeout and total elapsed time stay on the host.
      const elapsed = Math.max(1, fixedClock ? sampleMs : performance.now() - begun);
      framesObserved = Math.max(0, (after.frames ?? 0) - (before.frames ?? 0));
      fpsIdle = Math.round(((framesObserved * 1000) / elapsed) * 10) / 10;
      const afterBlocker = startupGate(after, afterNet);
      if (blocker || afterBlocker) {
        waitingFor = afterBlocker ?? blocker;
        continue;
      }
      // False -> true must be followed by a real quiet interval, not accepted using loader frames.
      if (before.ready !== after.ready) {
        waitingFor = 'declared-ready';
        continue;
      }
      if (after.ready !== true && beforeNet.revision !== afterNet.revision) {
        waitingFor = 'asset-requests';
        continue;
      }
      const advancing = framesObserved >= 2 && fpsIdle >= 2;
      // Retain a diagnostic picture for a painted but stopped canvas, without repeatedly reading it
      // back while no frame advances. For advancing blank frames, keep looking until the deadline.
      if (picture === undefined || advancing) {
        waitingFor = 'nonblank-picture';
        picture = await withinStartupDeadline(deadline, capture);
      }
      if (performance.now() >= deadline) break;
      // A loading-state change during screenshot capture cannot authorize later blind input.
      if (advancing && hasPicture(picture)) {
        const confirmed = await withinStartupDeadline(deadline, state);
        last = confirmed;
        const confirmationBlocker = startupGate(confirmed, network());
        if (confirmationBlocker || after.ready !== confirmed.ready) {
          waitingFor = confirmationBlocker ?? 'declared-ready';
          continue;
        }
      }
      if (last.ready !== true && network().revision !== afterNet.revision) {
        waitingFor = 'asset-requests';
        continue;
      }
      if (performance.now() < deadline && advancing && hasPicture(picture))
        return { receipt: receipt(true, 'ready'), state: last, picture };
      // A short final interval can miss the frame minimum while the last picture is still blank.
      // Preserve both observations if the deadline interrupts the next poll.
      waitingFor = advancing ? 'nonblank-picture' : hasPicture(picture) ? 'frames' : 'frames-and-nonblank-picture';
    }
    return { receipt: receipt(false, 'timeout'), state: last, picture };
  } catch (error) {
    const message = String(error?.message ?? error).slice(0, 500);
    const reason =
      error?.code === 'VERIFY_STARTUP_TIMEOUT' || error?.name === 'TimeoutError'
        ? 'timeout'
        : waitingFor === 'navigation'
          ? 'navigation-error'
          : 'observation-error';
    return { receipt: receipt(false, reason, message), state: last, picture };
  }
}

// Local GETs only. Exact request identity distinguishes intentional failures from genuine page failures.
function scriptedNetwork(origin, pageUrl, played) {
  let current;
  const expected = new WeakMap(),
    recovery = new WeakMap(),
    awaiting = new Map(),
    delays = new Set(),
    messages = [];
  const bad = () => {
    throw new TypeError('Use a local resource, delayMs (1–30000), offline or HTTP status (400–599)');
  };
  return {
    async withNetwork(options, run) {
      if (current) throw new Error('Network scenarios cannot overlap');
      if (
        !options ||
        typeof run !== 'function' ||
        Object.keys(options).some(k => !['path', 'delayMs', 'offline', 'status'].includes(k))
      )
        bad();
      const { path, delayMs = 0, offline = false, status } = options;
      const target = path === undefined ? undefined : new URL(path, pageUrl);
      if (
        (target && (typeof path !== 'string' || !path.trim() || !target.href.startsWith(origin) || target.hash)) ||
        !Number.isInteger(delayMs) ||
        delayMs < 0 ||
        delayMs > 30000 ||
        typeof offline !== 'boolean' ||
        (status !== undefined && (offline || !Number.isInteger(status) || status < 400 || status > 599)) ||
        (!delayMs && !offline && status === undefined)
      )
        bad();
      const profile = {
        path: target ? target.pathname + target.search : undefined,
        delayMs,
        offline,
        status,
        matches: 0,
        failures: [],
        restored: false
      };
      (played.network ??= []).push(profile);
      current = profile;
      try {
        const result = await run();
        if (!profile.matches) throw new Error('No request matched the network scenario');
        return result;
      } finally {
        current = undefined;
        for (const resume of delays) resume();
        profile.restored = true;
      }
    },
    async route(route) {
      const req = route.request(),
        url = req.url(),
        address = new URL(url),
        path = address.pathname + address.search;
      const policy = current;
      if (req.method() !== 'GET' || req.isNavigationRequest()) return route.continue();
      if (policy && (!policy.path || policy.path === path)) {
        if (policy.delayMs) {
          await new Promise(resolve => {
            const resume = () => {
              clearTimeout(timer);
              delays.delete(resume);
              resolve();
            };
            const timer = setTimeout(resume, policy.delayMs);
            delays.add(resume);
          });
          if (current !== policy) return route.continue();
        }
        policy.matches++;
        if (policy.offline || policy.status) {
          const failure = { path, recovered: false };
          policy.failures.push(failure);
          const waiting = awaiting.get(path) ?? [];
          waiting.push(failure);
          awaiting.set(path, waiting);
          expected.set(req, policy.status ?? 'offline');
          messages.push({
            url,
            text: policy.offline
              ? 'net::ERR_INTERNET_DISCONNECTED'
              : 'the server responded with a status of ' + policy.status + ' '
          });
          if (policy.offline) return route.abort('internetdisconnected');
          return route.fulfill({ status: policy.status, body: '', headers: { 'cache-control': 'no-store' } });
        }
      }
      if (awaiting.has(path)) recovery.set(req, { path, failures: awaiting.get(path).slice() });
      return route.continue();
    },
    response(response) {
      const req = response.request(),
        retry = recovery.get(req);
      if (retry) retry.ok = response.status() >= 200 && response.status() < 300;
      return expected.get(req) === response.status();
    },
    finished(request) {
      const retry = recovery.get(request);
      if (!retry?.ok) return;
      for (const failure of retry.failures) failure.recovered = true;
      const left = awaiting.get(retry.path)?.filter(item => !item.recovered);
      if (left?.length) awaiting.set(retry.path, left);
      else awaiting.delete(retry.path);
    },
    aborted(request) {
      return expected.get(request) === 'offline' && request.failure()?.errorText === 'net::ERR_INTERNET_DISCONNECTED';
    },
    diagnostic(message) {
      if (!messages.length || message.args().length) return false;
      const i = messages.findIndex(
        m => m.url === message.location().url && message.text().startsWith('Failed to load resource: ' + m.text)
      );
      if (i < 0) return false;
      messages.splice(i, 1);
      return true;
    },
    check() {
      if (
        current ||
        played.network?.some(
          row => !row.matches || !row.restored || ((row.offline || row.status) && row.failures.length !== row.matches)
        )
      )
        throw new Error('Incomplete network scenario');
      if (awaiting.size) throw new Error('No successful retry for ' + [...awaiting.keys()].join(', '));
    }
  };
}

// A sample is a retained JS heap reading in one document, never a browser process or GPU memory measurement.
async function readHeap(tab, previous) {
  const session = await tab.context().newCDPSession(tab);
  try {
    const document = async () => (await session.send('Page.getFrameTree')).frameTree.frame.loaderId;
    const id = await document();
    if (!id || (previous && previous !== id)) throw new Error('Heap samples require one continuous document');
    await session.send('HeapProfiler.collectGarbage');
    const { usedSize } = await session.send('Runtime.getHeapUsage');
    if (!Number.isSafeInteger(usedSize) || usedSize < 0 || (await document()) !== id)
      throw new Error('Invalid heap sample or changed document');
    return { id, usedSize };
  } finally {
    await session.detach();
  }
}

function scriptedChecks(tab, PNG, out, played, budget) {
  if (
    budget !== undefined &&
    (!budget ||
      typeof budget !== 'object' ||
      Array.isArray(budget) ||
      !Object.keys(budget).length ||
      Object.keys(budget).some(
        k =>
          !['maxBytes', 'growthBytes', 'minSamples'].includes(k) ||
          !Number.isSafeInteger(budget[k]) ||
          budget[k] < (k === 'minSamples' ? 2 : 0)
      ))
  )
    throw new TypeError('Invalid heapBudget');
  let document,
    measuring = false;
  const samples = [];
  return {
    async checkpoint(name, options) {
      if (measuring) throw new Error('Await the previous checkpoint before starting another');
      if (
        !options ||
        typeof options !== 'object' ||
        Array.isArray(options) ||
        Object.keys(options).some(k => !['baseline', 'maxChanged', 'heap'].includes(k))
      )
        throw new TypeError('Invalid checkpoint');
      const { baseline, maxChanged = 0, heap = false } = options;
      if (
        typeof heap !== 'boolean' ||
        (!heap && !baseline) ||
        (baseline !== undefined && !(baseline instanceof Uint8Array)) ||
        (baseline === undefined && options.maxChanged !== undefined) ||
        !Number.isFinite(maxChanged) ||
        maxChanged < 0 ||
        maxChanged > 1
      )
        throw new TypeError('Expected PNG bytes, maxChanged in [0,1] or heap: true');
      measuring = true;
      try {
        if (baseline) {
          const comparisons = (played.comparisons ??= []);
          const expected = PNG.sync.read(Buffer.from(baseline));
          const target = path.join(out, 'checkpoint-' + (comparisons.length + 1) + '.png');
          const actual = PNG.sync.read(await tab.screenshot({ path: target }));
          played.pictures.push(target);
          const changed = pictureChange(expected, actual);
          const pass = expected.width === actual.width && expected.height === actual.height && changed <= maxChanged;
          const dimensions = png => ({ width: png.width, height: png.height });
          comparisons.push({
            name,
            path: target,
            expected: dimensions(expected),
            actual: dimensions(actual),
            changed,
            maxChanged,
            pass
          });
          if (!pass) throw new Error('Checkpoint screenshot differs at ' + name);
        }
        if (heap) {
          if (samples.some(sample => sample.name === name)) throw new TypeError('Use a distinct heap checkpoint name');
          const { id, usedSize } = await readHeap(tab, document);
          document = id;
          samples.push({ name, bytes: usedSize });
          played.heap = { samples, pass: false };
        }
        (played.checkpoints ??= []).push(name);
      } finally {
        measuring = false;
      }
    },
    check() {
      if (measuring) throw new Error('Await every measured checkpoint');
      if (played.comparisons?.some(row => !row.pass)) throw new Error('Checkpoint screenshot differs');
      if (!budget && !samples.length) return;
      const minSamples = budget ? (budget.minSamples ?? 2) : 1;
      const peak = samples.reduce((n, sample) => Math.max(n, sample.bytes), 0);
      const growth = peak - (samples[0]?.bytes ?? 0);
      const exceeded = [];
      if (samples.length < minSamples) exceeded.push('minSamples');
      if (budget?.maxBytes !== undefined && peak > budget.maxBytes) exceeded.push('maxBytes');
      if (budget?.growthBytes !== undefined && growth > budget.growthBytes) exceeded.push('growthBytes');
      played.heap = { samples, peakBytes: peak, growthBytes: growth, budget, exceeded, pass: !exceeded.length };
      if (exceeded.length) throw new Error('Heap budget failed for ' + exceeded.join(', '));
    }
  };
}

/**
 * Runs the page at `file` and gives the report. `chromium` is Playwright's; `PNG` is pngjs's. `script`, where given,
 * is the module of a script that plays the game: its default export, and the `stage` it names. `scriptOnly` serves the
 * staged build from the page's own directory and plays only the supplied script. Pass `filePaths` in this mode to
 * serve only those logical paths, relative to that directory and separated by forward slashes. A script may record
 * completed steps with `player.checkpoint(name)` and attach a string `code` and JSON `details` to errors.
 * An awaited checkpoint can compare a reviewed PNG or sample retained JS heap against an optional heapBudget.
 * player.withNetwork temporarily delays or fails local GETs and requires a successful retry of failed resources.
 * A script-only module can export `viewport` to reproduce a particular browser layout independently of stage units.
 */
export async function verifyGame({
  chromium,
  PNG,
  file,
  out,
  script,
  scriptOnly = false,
  filePaths,
  startupTimeoutMs = DEFAULT_STARTUP_TIMEOUT_MS
}) {
  startupTimeoutMs = parseStartupTimeout(startupTimeoutMs);
  if (scriptOnly && typeof script?.default !== 'function') throw new Error('scriptOnly requires a play script');
  const inside = insideFolder(root, file),
    base = inside && !scriptOnly ? root : path.dirname(file);
  const physicalBase = scriptOnly ? fs.realpathSync(base) : base;
  const allowedFiles = scriptOnly && filePaths !== undefined ? new Set(filePaths) : null;
  const server = http.createServer((request, response) => {
    let wanted, content;
    try {
      wanted = path.join(base, decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
      const relative = path.relative(base, wanted);
      if (
        relative.startsWith('..') ||
        path.isAbsolute(relative) ||
        (allowedFiles && !allowedFiles.has(relative.split(path.sep).join('/'))) ||
        !fs.statSync(wanted).isFile()
      )
        throw new Error('Not a file within the serving directory');
      if (scriptOnly) {
        const physical = path.relative(physicalBase, fs.realpathSync(wanted));
        if (physical.startsWith('..') || path.isAbsolute(physical)) throw new Error('File leaves the staged build');
      }
      content = fs.readFileSync(wanted);
    } catch {
      response.writeHead(404, { connection: 'close' });
      response.end();
      return;
    }
    response.writeHead(200, {
      'content-type': browserBuildTypes[path.extname(wanted)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      connection: 'close'
    });
    response.end(content);
  });
  let browser;
  try {
    // Bind before launching, but release the socket even if Chromium is missing or cannot start.
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
    const origin = 'http://127.0.0.1:' + server.address().port + '/';
    browser = await chromium.launch({
      args: [
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required'
      ]
    });
    const viewport = scriptOnly && script.viewport ? script.viewport : { width: 960, height: 640 };
    const { width: WIDTH, height: HEIGHT } = viewport;
    if (![WIDTH, HEIGHT].every(size => Number.isInteger(size) && size > 0 && size <= 8192)) {
      throw new TypeError('Script viewport dimensions must be positive integers up to 8192.');
    }
    const fixedClock = script?.fixedClock === true;
    let tab, network, faults;
    const seen = { consoleErrors: [], pageErrors: [], failedRequests: [], externalRequests: [] },
      consoleWarnings = [];
    // The page clock must precede the counter wrapper. Keep real blind observations and virtual scripted
    // observations in separate contexts so installing the clock cannot replace an active frame observer.
    async function openPage(fixed) {
      tab = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
      if (fixed) await installGameClock(tab);
      tab.on('console', message => {
        const text = message.text();
        if (/GPU stall due to ReadPixels|GL Driver Message/.test(text)) return;
        if (message.type() === 'error' && !faults?.diagnostic(message)) seen.consoleErrors.push(text.slice(0, 600));
        else if (message.type() === 'warning') consoleWarnings.push(text.slice(0, 300));
      });
      tab.on('pageerror', error => seen.pageErrors.push(String(error.stack || error.message).slice(0, 900)));
      // Only ordinary readiness consumes this local request witness; error observers keep their old authority.
      const pendingRequests = new Set();
      let requestRevision = 0;
      tab.on('request', request => {
        if (request.url().startsWith(origin)) {
          pendingRequests.add(request);
          requestRevision++;
        }
      });
      const finishRequest = request => {
        if (pendingRequests.delete(request)) requestRevision++;
      };
      tab.on('requestfinished', request => {
        finishRequest(request);
        faults?.finished(request);
      });
      tab.on('requestfailed', request => {
        finishRequest(request);
        if (!faults?.aborted(request))
          seen.failedRequests.push(request.url() + ' ' + (request.failure()?.errorText ?? ''));
      });
      network = () => ({ pending: pendingRequests.size, revision: requestRevision });
      tab.on('response', response => {
        const injected = faults?.response(response);
        if (response.status() >= 400 && !injected) seen.failedRequests.push(response.url() + ' ' + response.status());
      });
      // Nothing is reached but this server: a made-up file or a CDN shows as an external request.
      await tab.route('**/*', route => {
        const url = route.request().url();
        if (faults && url.startsWith(origin)) return faults.route(route);
        if (url.startsWith(origin) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
        seen.externalRequests.push(url);
        return route.abort();
      });
      await tab.addInitScript(counters);
    }
    await openPage(scriptOnly && fixedClock);
    const pictures = {};
    const picture = async (name, timeout) => {
      const target = path.join(out, name + '.png'),
        bytes = await tab.screenshot({ path: target, ...(timeout === undefined ? {} : { timeout }) });
      pictures[name] = { path: target, png: PNG.sync.read(bytes) };
      return pictures[name].png;
    };
    const state = () =>
      tab.evaluate(
        (inspectStartup = true) => ({
          ...window.__verify,
          ...(inspectStartup
            ? { ready: typeof window.egretGame?.ready === 'boolean' ? window.egretGame.ready : null }
            : {}),
          canvases: [...document.querySelectorAll('canvas')].map(canvas => {
            const box = canvas.getBoundingClientRect();
            const style =
              inspectStartup && typeof window.getComputedStyle === 'function'
                ? window.getComputedStyle(canvas)
                : undefined;
            const visible =
              !inspectStartup ||
              ((typeof canvas.checkVisibility !== 'function' ||
                canvas.checkVisibility({
                  checkOpacity: true,
                  checkVisibilityCSS: true
                })) &&
                style?.visibility !== 'hidden' &&
                style?.visibility !== 'collapse' &&
                style?.display !== 'none' &&
                style?.opacity !== '0' &&
                canvas.hidden !== true &&
                (typeof window.innerWidth !== 'number' || (box.x + box.width > 0 && box.x < window.innerWidth)) &&
                (typeof window.innerHeight !== 'number' || (box.y + box.height > 0 && box.y < window.innerHeight)));
            return {
              x: box.x,
              y: box.y,
              w: box.width,
              h: box.height,
              pixelWidth: canvas.width,
              pixelHeight: canvas.height,
              ...(inspectStartup ? { visible } : {})
            };
          })
        }),
        !scriptOnly
      );
    const address = origin + path.relative(base, file).split(path.sep).join('/');
    const startPage = save =>
      observeStartup({
        navigate: timeout => tab.goto(address, { waitUntil: 'load', timeout }),
        state,
        fixedClock: !save && fixedClock,
        wait: ms => (!save && fixedClock ? tab.clock.runFor(ms) : tab.waitForTimeout(ms)),
        capture: timeout =>
          save
            ? picture('1-start', timeout).then(pictureStats)
            : tab.screenshot({ timeout }).then(bytes => pictureStats(PNG.sync.read(bytes))),
        network,
        timeoutMs: startupTimeoutMs
      });
    const runScript = async (prepare, fallbackCode) => {
      const before = [seen.pageErrors.length, seen.consoleErrors.length];
      const played = { pass: false, pictures: [] };
      if (scriptOnly) played.checkpoints = [];
      try {
        await prepare();
        if (fixedClock) played.clock = 'playwright-fixed';
        const game = driver(tab, PNG, out, script.stage, { fixedClock }),
          keep = game.picture;
        game.picture = async name => {
          const target = await keep(name);
          played.pictures.push(target);
          return target;
        };
        const checks = scriptedChecks(tab, PNG, out, played, script.heapBudget);
        game.withNetwork = (profile, run) =>
          (faults ??= scriptedNetwork(origin, address, played)).withNetwork(profile, run);
        game.checkpoint = (name, options) => {
          if (typeof name !== 'string' || !name.trim()) throw new TypeError('A checkpoint needs a non-empty name');
          if (options !== undefined) return checks.checkpoint(name, options);
          (played.checkpoints ??= []).push(name);
        };
        let rejections;
        try {
          if (script.frameBudget !== undefined && fixedClock) throw new Error('frameBudget requires a real clock');
          // Page navigation or a counter reset loses all earlier slow frames.
          const measurement = script.frameBudget === undefined ? undefined : globalThis.crypto.randomUUID();
          if (measurement) await tab.evaluate(id => window.__verify.frameTimes(true, id), measurement);
          await script.default(game);
          if (script.frameBudget !== undefined) {
            const { values, dropped, measurement: seen } = await tab.evaluate(() => window.__verify.frameTimes(false));
            if (!measurement || measurement !== seen) throw new Error('Frame samples require one continuous document');
            const stats = frameIntervals(values, script.frameBudget);
            played.frameTiming = { ...stats, dropped, pass: stats.pass && !dropped };
            if (!stats.intervalsMs.length) throw new Error('No frame intervals observed');
            if (!played.frameTiming.pass)
              throw new Error(
                dropped
                  ? 'Frame trace exceeded 4096 intervals'
                  : 'Frame budget exceeded for ' + played.frameTiming.exceeded.join(', ')
              );
          }
          rejections = await tab.evaluate(() => window.__verify?.rejections ?? []);
          checks.check();
          faults?.check();
        } catch (error) {
          seen.rejections.push(...(await tab.evaluate(() => window.__verify?.rejections ?? []).catch(() => [])));
          throw error;
        }
        seen.rejections.push(...rejections);
        const errors = [...seen.pageErrors.slice(before[0]), ...seen.consoleErrors.slice(before[1]), ...rejections];
        if (errors.length > 0) throw new Error('The page failed while it was played: ' + errors[0]);
        played.pass = true;
      } catch (error) {
        recordScriptFailure(played, error, fallbackCode());
        // A failed ordinary readiness deadline may mean the browser is stuck. Do not read it again.
        if (scriptOnly || error?.code !== 'VERIFY_GAME_STARTUP')
          await tab.screenshot({ path: path.join(out, 'played-failed.png') }).catch(() => {});
      }
      return played;
    };
    if (scriptOnly) {
      seen.rejections = [];
      let navigated = false;
      const played = await runScript(
        async () => {
          await tab.goto(address, { waitUntil: 'load', timeout: 30000 });
          navigated = true;
        },
        () => (navigated ? 'VERIFY_GAME_SCRIPT' : 'VERIFY_GAME_STARTUP')
      );
      if (!navigated) seen.loadError = played.diagnostic.message;
      seen.canvases = (await state().catch(() => null))?.canvases ?? [];
      return playReport(file, { ...observedChecks(seen), played }, consoleWarnings);
    }
    const initial = await startPage(true);
    const idle = initial.state;
    seen.startup = initial.receipt;
    seen.framesPerSecondIdle = initial.receipt.framesPerSecondIdle;
    if (!initial.receipt.pass) {
      if (initial.receipt.waitingFor === 'navigation')
        seen.loadError = initial.receipt.message ?? 'Startup navigation did not complete.';
      Object.assign(seen, {
        rejections: idle?.rejections ?? [],
        canvases: idle?.canvases ?? [],
        start: initial.picture ?? { colors: 0, dominant: 1 },
        framesPerSecondPlaying: 0,
        changedAfterFirstInputs: 0,
        changedAtEnd: 0,
        changedMostDuringInput: 0,
        audioContexts: idle?.audioContexts ?? 0,
        soundsStarted: idle?.soundsStarted ?? 0
      });
      const checks = gameChecks(seen);
      if (script !== undefined)
        checks.played = {
          pass: false,
          pictures: [],
          checkpoints: [],
          diagnostic: {
            code: 'VERIFY_GAME_STARTUP',
            message: 'Blind startup did not become ready.',
            details: initial.receipt
          }
        };
      return playReport(file, checks, consoleWarnings, pictures, idle?.engineWarnings ?? []);
    }
    // Input is aimed at the largest canvas of the page.
    const canvas = idle.canvases.filter(usableCanvas).sort((p, q) => q.w * q.h - p.w * p.h)[0];
    const middleX = canvas ? canvas.x + canvas.w / 2 : WIDTH / 2,
      middleY = canvas ? canvas.y + canvas.h / 2 : HEIGHT / 2,
      spanX = canvas ? canvas.w : WIDTH,
      spanY = canvas ? canvas.h : HEIGHT;
    // Whatever waits for a first press is started; then a picture is kept after every input, because a hero that
    // walks right and back again has moved though it ends where it began.
    await tab.mouse.click(middleX, middleY);
    await tab.keyboard.press('Enter');
    await tab.keyboard.press('Space');
    await tab.waitForTimeout(400);
    const during = [];
    const sample = async () => during.push(PNG.sync.read(await tab.screenshot()));
    const play = async () => {
      for (const key of ['ArrowRight', 'ArrowUp', 'Space', 'ArrowLeft', 'KeyD', 'KeyW', 'Space', 'KeyA', 'ArrowDown']) {
        await tab.keyboard.down(key);
        await tab.waitForTimeout(220);
        await tab.keyboard.up(key);
        await sample();
      }
      for (const [x, y] of [
        [-0.3, -0.25],
        [0.3, -0.2],
        [0.25, 0.25],
        [-0.25, 0.3],
        [0, 0]
      ]) {
        await tab.mouse.move(middleX + x * spanX, middleY + y * spanY, { steps: 6 });
        await tab.mouse.down();
        await tab.waitForTimeout(60);
        await tab.mouse.up();
        await tab.waitForTimeout(120);
        await sample();
      }
      // Two drags across the middle, for a game that is played by dragging.
      for (const [x0, y0, x1, y1] of [
        [-0.3, 0, 0.3, 0],
        [0, -0.3, 0, 0.3]
      ]) {
        await tab.mouse.move(middleX + x0 * spanX, middleY + y0 * spanY);
        await tab.mouse.down();
        await tab.mouse.move(middleX + x1 * spanX, middleY + y1 * spanY, { steps: 12 });
        await tab.mouse.up();
        await tab.waitForTimeout(120);
        await sample();
      }
    };
    await play();
    await picture('2-playing');
    await tab.evaluate(() => window.__verify?.frameTimes?.(true));
    const playing = await state(),
      from = Date.now();
    await play();
    const sampled = await tab.evaluate(() => window.__verify?.frameTimes?.(false));
    const played = await state(),
      seconds = (Date.now() - from) / 1000;
    await tab.waitForTimeout(500);
    await picture('3-later');
    const end = await state();
    const first = pictures['1-start'].png;
    Object.assign(seen, {
      rejections: end.rejections,
      canvases: idle.canvases,
      start: pictureStats(first),
      framesPerSecondPlaying: Math.round(((played.frames - playing.frames) / seconds) * 10) / 10,
      changedAfterFirstInputs: pictureChange(first, pictures['2-playing'].png),
      changedAtEnd: pictureChange(first, pictures['3-later'].png),
      changedMostDuringInput: Math.max(0, ...during.map(one => pictureChange(first, one))),
      audioContexts: end.audioContexts,
      soundsStarted: end.soundsStarted,
      engineWarnings: end.engineWarnings ?? []
    });
    let scripted, scriptedStartup;
    if (script !== undefined) {
      // The game is played from its start: the page is loaded again, and what goes wrong from here is the script's.
      scripted = await runScript(
        async () => {
          // What blind play saved (a level reached, a high score) is forgotten, so the script starts a new game.
          await tab
            .evaluate(async () => {
              try {
                localStorage.clear();
                sessionStorage.clear();
                for (const { name } of (await indexedDB.databases?.()) ?? []) if (name) indexedDB.deleteDatabase(name);
              } catch {
                /* A page without storage has nothing to forget. */
              }
            })
            .catch(() => {});
          // Blind play and its measurements above always run on the unmodified browser clock.
          if (fixedClock) {
            await tab.close();
            await openPage(true);
          }
          const fresh = await startPage(false);
          scriptedStartup = fresh.receipt;
          if (!fresh.receipt.pass) {
            seen.rejections.push(...(fresh.state?.rejections ?? []));
            seen.engineWarnings.push(...(fresh.state?.engineWarnings ?? []));
            throw Object.assign(new Error('Scripted startup did not become ready: ' + fresh.receipt.reason), {
              code: 'VERIFY_GAME_STARTUP',
              details: fresh.receipt
            });
          }
        },
        () => 'VERIFY_GAME_SCRIPT'
      );
      if (scriptedStartup) scripted.startupReady = scriptedStartup;
    }
    // Network and error observers stay active through scripted play; decide every flag from their final values.
    const checks = gameChecks(seen);
    if (sampled?.values) {
      const stats = frameIntervals(sampled.values);
      checks.keepsRunning.timing = { ...stats, dropped: sampled.dropped, pass: stats.pass && !sampled.dropped };
    }
    if (scripted !== undefined) checks.played = scripted;
    const engineWarnings =
      scriptedStartup?.pass === false
        ? seen.engineWarnings
        : ((await state().catch(() => end))?.engineWarnings ?? seen.engineWarnings);
    return playReport(file, checks, consoleWarnings, pictures, engineWarnings);
  } catch (error) {
    if (!scriptOnly) throw error;
    const played = { pass: false, pictures: [], checkpoints: [] };
    recordScriptFailure(played, error, 'VERIFY_GAME_STARTUP');
    return playReport(file, { played });
  } finally {
    try {
      await browser?.close();
    } finally {
      if (server.listening) await new Promise(resolve => server.close(resolve));
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [playwright, page, output, ...options] = process.argv.slice(2);
  let play,
    startupTimeoutMs = DEFAULT_STARTUP_TIMEOUT_MS;
  for (let i = 0; i < options.length; i++) {
    if (options[i] === '--startup-timeout') startupTimeoutMs = parseStartupTimeout(options[++i]);
    else if (!options[i].startsWith('--') && play === undefined) play = options[i];
    else throw new Error('Unknown verify-game option: ' + options[i]);
  }
  if (!playwright || !page || !output || !path.isAbsolute(playwright))
    throw new Error(
      'Usage: node tools/verify-game.mjs <absolute Playwright index.mjs> <game.html> <new output directory> [play.mjs] [--startup-timeout <ms>]'
    );
  if (play !== undefined && !fs.existsSync(path.resolve(play)))
    throw new Error('There is no script at ' + path.resolve(play));
  const file = path.resolve(page),
    out = path.resolve(output);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error('There is no page at ' + file);
  if (fs.existsSync(out)) throw new Error('The output directory must not exist yet: ' + out);
  fs.mkdirSync(out, { recursive: true });
  const { chromium } = await import(pathToFileURL(playwright).href),
    { PNG } = loadPng();
  const script = play === undefined ? undefined : await import(pathToFileURL(path.resolve(play)).href);
  if (script !== undefined && typeof script.default !== 'function')
    throw new Error('The script has no default export to play the game with: ' + path.resolve(play));
  const report = await verifyGame({ chromium, PNG, file, out, script, startupTimeoutMs });
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}
