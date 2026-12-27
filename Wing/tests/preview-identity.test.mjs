// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';
import { MemoryEngine } from '../server/memory-engine.mjs';
import { previewIdentity } from '../server/preview-identity.mjs';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-compare-'));
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'review');
  t.after(async () => {
    await f.close?.();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const target = file => path.join(dir, file);
  const write = (file, body) => {
    fs.mkdirSync(path.dirname(target(file)), { recursive: true });
    fs.writeFileSync(target(file), typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  write('wing.project.json', { id: 'review', title: 'Review', mode: '2d', width: 960, height: 540, revision: 5 });
  write('slots.json', { slots: [] });
  write('tables.json', { coats: [{ size: 2 }] });
  write('layout.json', { overrides: {}, props: [] });
  write('assets/art/hero.bin', Buffer.from([0, 255, 10]));
  const f = { home, gamesRoot, dir, write, target };
  return f;
}

test('the preview signature covers raw bytes and full relative names but leaves the stored code and tuning independent', t => {
  const { dir, write, target } = fixture(t);
  const digest = () => previewIdentity(dir);
  const saved = digest();
  assert.match(saved, /^[0-9a-f]{64}$/);
  write('src/main.ts', '// new');
  write('tuning.json', { parameters: [] });
  write('.wing/revisions.json', { revisions: [] });
  assert.equal(digest(), saved);
  for (const file of ['slots.json', 'tables.json', 'layout.json', 'assets/art/hero.bin']) {
    const data = fs.readFileSync(target(file));
    write(file, Buffer.concat([data, Buffer.from('\r\n')]));
    assert.notEqual(digest(), saved);
    fs.unlinkSync(target(file));
    assert.notEqual(digest(), saved);
    write(file, data);
    assert.equal(digest(), saved);
  }
  fs.renameSync(target('assets/art'), target('assets/other'));
  assert.notEqual(digest(), saved);
  write('assets/other/hero.bin', Buffer.from([0, 254, 10]));
  fs.renameSync(target('assets/other'), target('assets/art'));
  assert.notEqual(digest(), saved);
});

test('a link, unreadable input, a missing root or a bounded-out tree yields no identity', t => {
  const { dir, write, target } = fixture(t);
  assert.equal(previewIdentity(target('nowhere')), null);
  const file = target('assets/art/hero.bin');
  fs.truncateSync(file, 129 * 1024 * 1024);
  assert.equal(previewIdentity(dir), null);
  write('assets/art/hero.bin', 'ok');
  assert.ok(previewIdentity(dir));
  fs.mkdirSync(target('assets/link.json'));
  fs.mkdirSync(target('assets/' + 'd/'.repeat(18)), { recursive: true });
  assert.equal(previewIdentity(dir), null);
  fs.rmSync(target('assets/d'), { recursive: true });
  fs.symlinkSync(target('assets/art'), target('assets/alias'), 'junction');
  assert.equal(previewIdentity(dir), null);
});

async function history(t) {
  const f = fixture(t);
  const { dir, write, gamesRoot, home } = f;
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
  });
  write('game.mjs', 'export const liveEntry=true;');
  write('src/main.ts', "wing.slot2d('live-'+id);");
  write('src/new.ts', 'export const liveOnly=true;');
  write('tuning.json', { parameters: [{ key: 'speed', value: 9 }] });
  const app = await createWingServer({ gamesRoot, port: 0 });
  f.close = () => app.close();
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const sourceFiles = {
    'src/main.ts':
      "import './old'; export {id} from './old.ts'; const c=import('./later.ts?extra=yes'); wing.slot2d('saved-'+id);",
    'src/old.ts': 'export const id:number=1;',
    'src/later.ts': 'export const later=true;'
  };
  const revision = {
    revision: 1,
    sourceFiles,
    previewIdentity: previewIdentity(dir),
    tuning: { parameters: [{ key: 'speed', value: 1 }] }
  };
  write('.wing/revisions.json', {
    revisions: [
      revision,
      { revision: 2, code: 'export const oldEntry=true;' },
      { ...revision, revision: 3, previewIdentity: null },
      { ...revision, revision: 4, sourceFiles: {} }
    ]
  });
  return {
    ...f,
    previewOrigin,
    get: (file, rev = '1', extra = {}) =>
      fetch(
        previewOrigin +
          (file === 'stage' ? '/stage.html?project=review&' : '/games-live/review/' + file + '?') +
          'rev=' +
          rev,
        extra
      )
  };
}

test('a history request never substitutes current entry, source files, kinds or tuning', async t => {
  const { get, target, previewOrigin, write } = await history(t);
  const response = await get('stage');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('permissions-policy'), 'payment=()');
  const csp = response.headers.get('content-security-policy');
  for (const directive of [
    "frame-ancestors 'self'",
    "connect-src 'self' data: blob:",
    "worker-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'"
  ])
    assert.ok(csp.includes(directive), directive);
  const live = await fetch(previewOrigin + '/stage.html?project=review');
  assert.equal(live.headers.get('permissions-policy'), null);
  assert.doesNotMatch(live.headers.get('content-security-policy'), /connect-src/);
  const boot = await (await get('boot.json')).json();
  assert.deepEqual(boot.kinds, ['saved']);
  assert.equal(boot.tuning.speed, 1);
  fs.unlinkSync(target('game.mjs'));
  assert.match(await (await get('game.mjs')).text(), /main\.ts\?rev=1/);
  const main = await (await get('src/main.ts')).text();
  assert.match(main, /old\.ts\?rev=1/);
  assert.match(main, /later\.ts\?extra=yes&rev=1/);
  assert.match(await (await get('src/old.ts')).text(), /id\s*=\s*1/);
  const miss = await get('src/new.ts');
  assert.equal(miss.status, 409);
  assert.doesNotMatch(await miss.text(), /liveOnly/);
  const referred = await fetch(previewOrigin + '/games-live/review/src/new.ts', {
    headers: { referer: previewOrigin + '/games-live/review/src/main.ts?rev=1' }
  });
  assert.equal(referred.status, 409);
  const current = await fetch(previewOrigin + '/games-live/review/src/new.ts');
  assert.equal(current.status, 200);
  assert.match(await current.text(), /liveOnly/);
  assert.equal((await get('game.mjs')).status, 200);
  write('.wing/revisions.json', { revisions: [] });
  assert.equal((await get('game.mjs')).status, 409);
});

test('missing, ambiguous, incomplete and changed revisions are explicit gaps, legacy stages identify current assets', async t => {
  const { get, write, target } = await history(t);
  for (const rev of ['0', '4', '3', '999', '', '1&rev=2', '1.0']) {
    for (const file of ['stage', 'game.mjs', 'boot.json'])
      assert.equal((await get(file, rev)).status, 409, rev + ' ' + file);
  }
  const old = await get('stage', '2');
  assert.equal(old.status, 200);
  assert.match(await old.text(), /历史代码.*当前/);
  assert.match(await (await get('game.mjs', '2')).text(), /oldEntry/);
  assert.deepEqual((await (await get('boot.json', '2')).json()).tuning, {});
  assert.equal((await get('stage')).status, 200);
  const file = target('assets/art/hero.bin');
  const stat = fs.statSync(file);
  write('assets/art/hero.bin', Buffer.from([0, 0, 10]));
  fs.utimesSync(file, stat.atime, stat.mtime);
  for (const name of ['boot.json', 'stage', 'game.mjs', 'src/main.ts', 'assets/art/hero.bin']) {
    const response = await get(name);
    assert.equal(response.status, 409, name);
    assert.match(await response.text(), /资源/);
  }
  write('assets/art/hero.bin', Buffer.from([0, 255, 10]));
  assert.equal((await get('boot.json')).status, 200);
  write('tables.json', { coats: [{ size: 1 }] });
  assert.equal((await get('stage')).status, 409);
});

test('a saved modular build runs in Chromium after its live modules change, then refuses a new asset', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium'
}, async t => {
  const { write, gamesRoot, previewOrigin, target } = await history(t);
  write(
    'src/main.ts',
    `import {wingPlay} from '@egret/wing/runtime';
    import {field} from './field';
    import {bonus} from '../bonus';
    const {score}=await import('./score.ts');
    await wingPlay({width:960,height:540,setup(game,wing){wing.state({field,score,bonus});}});`
  );
  write('src/field.ts', "export const field:string='old';");
  write('src/score.ts', 'export const score:number=8;');
  write('bonus.ts', "import {multiplier} from './src/extra.cjs'; export const bonus:number=2*multiplier;");
  write('src/extra.cjs', 'export const multiplier=5;');
  const snap = new MemoryEngine(gamesRoot).saveRevisionSnapshot('review', {
    revision: 6,
    code: 'export {};',
    tuning: { parameters: [] }
  });
  assert.match(snap.previewIdentity, /^[0-9a-f]{64}$/);
  write('src/field.ts', "export const field:string='new';");
  fs.unlinkSync(target('src/score.ts'));
  fs.unlinkSync(target('bonus.ts'));
  write('src/extra.cjs', 'export const multiplier=8;');
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage();
    const url = previewOrigin + '/stage.html?project=review&rev=6';
    assert.equal((await page.goto(url)).status(), 200);
    await page.waitForFunction(() => window.__stageBootError || window.__wingController?.runtime?.latestState?.field);
    assert.equal(await page.evaluate(() => window.__stageBootError || ''), '');
    assert.equal(await page.evaluate(() => document.featurePolicy.allowsFeature('payment')), false);
    assert.deepEqual(await page.evaluate(() => window.__wingController.runtime.latestState), {
      field: 'old',
      score: 8,
      bonus: 10
    });
    write('assets/added.bin', 'new');
    assert.equal((await page.goto(url)).status(), 409);
    assert.match(await page.locator('body').innerText(), /资源/);
  } finally {
    await browser.close();
  }
});

test('an oversized project can save and play without claiming a verified comparison', async t => {
  const { target, gamesRoot, get, previewOrigin } = await history(t);
  fs.truncateSync(target('assets/art/hero.bin'), 129 * 1024 * 1024);
  const memory = new MemoryEngine(gamesRoot);
  const snap = memory.saveRevisionSnapshot('review', { revision: 7, code: 'export {};', tuning: { parameters: [] } });
  assert.equal(snap.previewIdentity, null);
  assert.equal(memory.getRevisions('review').at(-1).revision, 7);
  assert.equal((await get('stage', '7')).status, 409);
  assert.equal((await fetch(previewOrigin + '/games-live/review/boot.json')).status, 200);
  assert.equal((await fetch(previewOrigin + '/games-live/review/game.mjs')).status, 200);
});
