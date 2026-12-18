// SPDX-License-Identifier: Apache-2.0
// Real browser cases use only this test's local canvas, scripts and assets. No installed browser profile is opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { driver, verifyGame, loadPng } from '../../tools/verify-game.mjs';
import { vendorGame } from '../../tools/vendor-game.mjs';
import { main } from '../../tools/egret.mjs';
import { safeText } from '../../tools/egret-dev.mjs';

const cli = fileURLToPath(new URL('../../tools/egret.mjs', import.meta.url));
const pw = process.env.EGRET_TEST_PLAYWRIGHT;
const real = { timeout: 45000, skip: !pw && 'Set EGRET_TEST_PLAYWRIGHT to the trusted Playwright index.mjs' };
const game = `<!doctype html><meta charset="utf-8"><canvas width="320" height="200"></canvas>
<script type="module" src="game.mjs"></script>`;
const script = `
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d');
const state={initialTime:performance.now(),initialDate:Date.now(),ticks:0,frames:0,keys:0,taps:0,held:false,seen:false,privatePath:'C:/private/secret'};
window.egretGame={ready:true,state};
addEventListener('keydown',e=>{state.keys++;state.held=true});
addEventListener('keyup',()=>state.held=false);
canvas.addEventListener('pointerdown',()=>state.taps++);
setInterval(()=>{state.ticks++;if(state.held)state.seen=true},25);
function draw(){state.frames++;ctx.fillStyle='#135';ctx.fillRect(0,0,320,200);ctx.fillStyle='orange';ctx.fillRect(0,0,100+state.ticks,60);requestAnimationFrame(draw)}
requestAnimationFrame(draw);`;
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-dev-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'game');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'index.html'), game);
  fs.writeFileSync(path.join(dir, 'game.mjs'), script);
  return { root, dir };
}

test('advance is bounded, never falls back to sleeping and leaves wait in wall time', async () => {
  const calls = [];
  const tab = {
    waitForTimeout: ms => calls.push(['wait', ms]),
    clock: { runFor: async ms => calls.push(['clock', ms]) }
  };
  const player = driver(tab, null, null, null, { fixedClock: true });
  await player.wait(0.1);
  await player.advance(0.25);
  assert.deepEqual(calls, [
    ['wait', 100],
    ['clock', 250]
  ]);
  for (const seconds of [-1, NaN, Infinity, '1', 61, 0.0001]) await assert.rejects(player.advance(seconds), /seconds/);
  await assert.rejects(driver(tab).advance(1), /fixedClock/);
  assert.equal(calls.length, 2);
  for (let i = 0; i < 60; i++) await player.advance(1 / 60);
  assert.equal(
    calls.slice(2).reduce((sum, [, ms]) => sum + ms, 0),
    1000
  );
});

test('dev is checkout only, documented and refuses extra launch inputs without showing paths', async () => {
  const catalog = JSON.parse((await main(['help', '--json'], [])).text);
  const dev = catalog.tools.find(tool => tool.name === 'dev');
  assert.equal(dev.mcp, null);
  assert.ok(dev.operations.includes('advance'));
  for (const args of [
    ['--eval', 'alert(1)'],
    ['--bad=C:/private/secret'],
    ['--port', '88'],
    ['..'],
    ['https://invalid.example'],
    ['--playwright'],
    ['.', '.']
  ]) {
    const reply = await main(['dev', ...args, '--json'], []);
    assert.equal(reply.code, 2);
    assert.equal(reply.text.includes(process.cwd()), false);
    assert.equal(reply.text.includes('private/secret'), false);
  }
});

// Break caught: an error's text or a state string withheld because a word ends in a colon or two numbers stand either
// side of a slash, or a host path, URL or escape let through.
test('dev keeps ordinary text and withholds what looks like a host path, URL or escape', () => {
  for (const text of [
    'Failed to load resource: the server responded with a status of 404 (Not Found)',
    'Uncaught TypeError: Cannot read properties of undefined',
    'Score: 120',
    'Wave 2/5',
    'playing',
    'x: 3',
    'Level 3/10, saved 2026/12/18'
  ])
    assert.equal(safeText(text), text);
  for (const text of [
    'C:/private/secret',
    'C:\\private\\secret',
    'broken D:secret',
    '\\\\server\\share\\game',
    '/Users/me/game/index.html',
    'at main (file:///Users/me/game/main.mjs:3:9)',
    'GET http://127.0.0.1:5173/index.html',
    'private/secret',
    '../secret',
    'a 1/x path',
    'saved %2Fprivate'
  ])
    assert.equal(safeText(text), '[redacted]', text);
  assert.equal(safeText('Score: ' + '9'.repeat(200)).length, 160);
});

test('game copies keep the verification driver and reject checkout-only sessions', async t => {
  const { dir } = fixture(t);
  vendorGame(dir, ['@egret/engine']);
  const tools = path.join(dir, 'vendor', 'egret', 'tools');
  assert.equal(fs.existsSync(path.join(tools, 'egret-dev.mjs')), false);
  const copy = await import(pathToFileURL(path.join(tools, 'verify-game.mjs')).href);
  const steps = [];
  const player = copy.driver(
    { waitForTimeout: ms => steps.push(ms), clock: { runFor: ms => steps.push(ms) } },
    null,
    null,
    null,
    { fixedClock: true }
  );
  await player.wait(0.125);
  await player.advance(0.25);
  assert.deepEqual(steps, [125, 250]);
  const run = spawnSync(process.execPath, ['vendor/egret.mjs', 'dev', '--json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(run.status, 3, run.stderr);
  assert.equal(JSON.parse(run.stdout).diagnostics[0].code, 'EGRET_CLI_CHECKOUT_REQUIRED');
});

function session(dir, rows) {
  const run = spawnSync(process.execPath, [cli, 'dev', '--playwright', pw], {
    cwd: dir,
    input: rows.map(r => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n',
    encoding: 'utf8',
    timeout: 40000,
    maxBuffer: 8 * 1024 * 1024
  });
  assert.equal(run.status, 0, String(run.error ?? run.stderr) + run.stdout.slice(0, 600));
  const lines = run.stdout
    .trim()
    .split(/\r?\n/)
    .map(s => JSON.parse(s));
  assert.equal(lines[0].ok, true);
  assert.equal(lines[0].command, 'dev');
  assert.ok(!run.stdout.includes('private/secret') && !run.stdout.includes('outside-secret'));
  return lines.slice(1);
}
test('one JSONL session freezes time, plays, inspects, captures, reloads, resets input and stops', real, t => {
  const { dir } = fixture(t);
  const inspect = { op: 'inspect' },
    tick = { op: 'advance', seconds: 0.25 };
  const rows = session(dir, [
    inspect,
    tick,
    inspect,
    { op: 'screenshot' },
    inspect,
    { op: 'input', action: 'hold', key: 'right' },
    tick,
    { op: 'input', action: 'tap', x: 51, y: 32 },
    inspect,
    { op: 'reload' },
    tick,
    inspect,
    { op: 'stop' },
    inspect
  ]);
  assert.equal(rows.length, 13);
  for (const r of rows) assert.equal(r.ok, true, JSON.stringify(r).slice(0, 180));
  assert.equal(rows[0].state.initialTime, 0);
  assert.equal(rows[0].state.initialDate, Date.UTC(2020, 0, 1, 0, 0, 1));
  assert.equal(rows[0].state.ticks, 0);
  assert.equal(rows[2].state.ticks, 10);
  assert.ok(rows[2].state.frames > 0);
  assert.deepEqual(rows[4].state, rows[2].state);
  const image = loadPng().PNG.sync.read(Buffer.from(rows[3].png, 'base64'));
  assert.equal(image.width, 960);
  assert.equal(rows[8].state.seen, true);
  assert.equal(rows[8].state.taps, 1);
  assert.deepEqual(rows[11].state, rows[2].state);
  assert.equal(rows.at(-1).op, 'stop');
});
test('dev denies path changes, invalid input and linked assets, reports page errors and closes on EOF', real, t => {
  const { dir, root } = fixture(t);
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'code.js'), 'window.egretGame.state.leak="outside-secret"');
  fs.symlinkSync(outside, path.join(dir, 'link'), 'junction');
  fs.appendFileSync(
    path.join(dir, 'index.html'),
    '<script defer src="link/code.js"></script><script>console.error("broken C:/private/secret");</script>'
  );
  const bad = [
    'bad json',
    'x'.repeat(5000),
    null,
    { op: 'eval', source: '1' },
    { op: 'reload', url: 'file:///secret' },
    { op: 'screenshot', path: '../x.png' },
    { op: 'advance', seconds: -1 },
    { op: 'input', action: 'tap', x: 320, y: 2 },
    { op: 'input', action: 'hold', key: 'Control+L' },
    { op: '__proto__' }
  ];
  const rows = session(dir, [...bad, { op: 'inspect' }]);
  assert.equal(rows.length, bad.length + 1);
  assert.ok(rows.slice(0, -1).every(r => !r.ok));
  const last = rows.at(-1);
  assert.ok(last.ok && last.errors.length);
  assert.equal(last.state.leak, undefined);
  assert.equal(last.state.ticks, 0);
  assert.ok(!fs.existsSync(path.join(root, 'x.png')));
});

test('live reload reads edits in one browser and closes the listening socket on stop', real, async t => {
  const { dir } = fixture(t);
  const file = path.join(dir, 'game.mjs');
  let reached = 0;
  const witness = http.createServer((req, res) => {
    reached++;
    res.end();
  });
  witness.listen(0, '127.0.0.1');
  await once(witness, 'listening');
  t.after(() => witness.close());
  const other = '127.0.0.1:' + witness.address().port;
  fs.appendFileSync(
    file,
    '\nstate.port=Number(location.port);fetch("http://' +
      other +
      '/").catch(()=>{});new WebSocket("ws://' +
      other +
      '/");'
  );
  const child = spawn(process.execPath, [cli, 'dev', '--playwright', pw], {
    cwd: dir,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  });
  const done = once(child, 'exit');
  t.after(() => {
    if (child.exitCode === null) child.kill();
  });
  const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function next(row) {
    if (row) child.stdin.write(JSON.stringify(row) + '\n');
    const { value } = await replies.next();
    return JSON.parse(value);
  }
  assert.equal((await next()).ok, true);
  const before = await next({ op: 'inspect' });
  assert.equal(before.frames, 0);
  const url = 'http://127.0.0.1:' + before.state.port + '/index.html';
  assert.equal((await fetch(url)).status, 404, 'other local clients cannot read game files');
  fs.renameSync(path.join(dir, 'index.html'), path.join(dir, 'moved'));
  assert.equal((await next({ op: 'reload' })).code, 'PAGE_UNAVAILABLE');
  fs.renameSync(path.join(dir, 'moved'), path.join(dir, 'index.html'));
  fs.appendFileSync(file, '\nstate.edited=true;');
  assert.equal((await next({ op: 'reload' })).ok, true);
  const after = await next({ op: 'inspect' });
  assert.equal(after.state.port, before.state.port);
  assert.equal(after.state.edited, true);
  assert.equal(reached, 0);
  assert.ok(after.errors.length > 0);
  assert.equal((await next({ op: 'stop' })).ok, true);
  assert.equal((await done)[0], 0);
  await assert.rejects(fetch(url, { signal: AbortSignal.timeout(2000) }));
});

test('ordinary verify retains real blind checks then advances the fixed scripted reload', real, async t => {
  const { dir, root } = fixture(t);
  const { chromium } = await import(pathToFileURL(pw).href);
  const report = await verifyGame({
    file: path.join(dir, 'index.html'),
    out: root,
    PNG: loadPng().PNG,
    startupTimeoutMs: 6000,
    chromium: { launch: options => chromium.launch({ ...options, executablePath: process.env.EGRET_DEV_CHROMIUM }) },
    script: {
      fixedClock: true,
      async default(player) {
        const ticks = () => player.read(() => window.egretGame.state.ticks);
        const before = await ticks();
        await player.wait(0.075);
        assert.equal(await ticks(), before);
        await player.advance(0.25);
        assert.equal(await ticks(), before + 10);
      }
    }
  });
  assert.equal(report.checks.startupReady.pass, true, JSON.stringify(report.checks.startupReady));
  assert.equal(report.checks.played.pass, true, JSON.stringify(report.checks.played));
  assert.equal(report.checks.played.clock, 'playwright-fixed');
  const sample = report.checks.played.startupReady;
  assert.equal(sample.clock, 'playwright-fixed');
  assert.equal(sample.sampleMs, 1000);
  assert.equal(sample.framesPerSecondIdle, sample.framesObserved);
  assert.equal(report.checks.makesSound.pass, false, 'silent game must stay silent');
});

test('script-only verify uses the same frozen page time with real timers and animation frames', real, async t => {
  const { dir, root } = fixture(t);
  const { chromium } = await import(pathToFileURL(pw).href);
  const report = await verifyGame({
    file: path.join(dir, 'index.html'),
    out: root,
    PNG: loadPng().PNG,
    scriptOnly: true,
    chromium: { launch: options => chromium.launch({ ...options, executablePath: process.env.EGRET_DEV_CHROMIUM }) },
    script: {
      fixedClock: true,
      async default(player) {
        const state = () => player.read(() => window.egretGame.state);
        await player.wait(0.08);
        assert.equal((await state()).ticks, 0);
        await player.advance(0.25);
        assert.equal((await state()).ticks, 10);
        assert.ok((await state()).frames > 0);
      }
    }
  });
  assert.ok(report.checks.played.pass, JSON.stringify(report.checks.played));
});
