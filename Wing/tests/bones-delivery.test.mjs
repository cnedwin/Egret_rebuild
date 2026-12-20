// SPDX-License-Identifier: Apache-2.0
// The same game must carry its actual atlas, run the full action and notify only its own actor.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { unzipSync, strFromU8 } from 'fflate';
import { decodePngToRgba, encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { exportPlayableHtml, exportProjectSourceZip, exportWechatMiniGameZip } from '../server/exporter.mjs';
import { projectUsesBones } from '../server/playable-bundle.mjs';
import { nativeProject } from '../server/native-project.mjs';
import { verifyWeappBundleInJsvmSandbox } from '../server/weapp-adapter.mjs';

const wing = path.resolve(import.meta.dirname, '..');
function fixture(t, modular = true, roles = ['blue.bones.json']) {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-egret-bones-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  function put(name, data) {
    const file = path.join(projectDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
  }
  const base = '/games-live/bird/assets/';
  put('wing.project.json', { id: 'bird', title: 'Bird', mode: '2d', width: 320, height: 400, revision: 1 });
  put('slots.json', {
    slots: roles.map((name, i) => ({
      id: i ? 'companion' : 'hero',
      kind: name === 'wing.png' ? 'sprite2d' : 'spine2d',
      url: base + name
    }))
  });
  put('layout.json', { props: [], uiWidgets: [] });
  put('tuning.json', { parameters: [] });
  put('assets/blue.bones.json', {
    format: 'egret.bones/1',
    skeleton: { width: 16, height: 16 },
    bones: [{ name: 'root' }],
    slots: [{ name: 'part', bone: 'root', attachment: 'wing' }],
    skins: [
      {
        name: 'default',
        attachments: {
          part: { wing: { width: 16, height: 16 }, scarf: { path: 'wing', width: 16, height: 16, color: '0000ffff' } }
        }
      },
      { name: 'red', attachments: { part: { wing: { width: 16, height: 16, color: 'ff0000ff' } } } }
    ],
    events: { contact: {}, finish: {} },
    animations: {
      idle: { bones: { root: { rotate: [{}, { time: 1 }] } } },
      leap: {
        slots: { part: { attachment: [{ name: 'wing' }] } },
        bones: { root: { rotate: [{}, { time: 0.6, value: 90 }] } },
        events: [
          { time: 0.3, name: 'contact' },
          { time: 0.6, name: 'finish' }
        ]
      }
    },
    _wingBonesMeta: { atlasUrl: base + 'blue.atlas', pageUrls: { 'wing.png': base + 'wing.png' } }
  });
  put('assets/blue.atlas', 'wing.png\nsize: 16,16\nwing\nbounds:0,0,16,16\n');
  put('assets/wing.png', encodeRgbaToPng(16, 16, Buffer.alloc(16 * 16 * 4, 255)));
  if (modular) put('game.mjs', "import './src/main.ts';");
  put(
    modular ? 'src/main.ts' : 'game.mjs',
    `import {wingPlay} from '/runtime/wing-sdk.mjs';
  await wingPlay({width:320,height:400,pauseButton:false,setup(game,wing){
    const actor=wing.slot2d('hero',{x:160,y:200,width:80,height:80});
    const other=wing.slot2d('${roles.length > 1 ? 'companion' : 'hero'}',{x:40,y:40,width:40,height:40});
    const markers=[];
    wing.onAnimationEvent(actor,e=>markers.push(e.clip+'/'+e.name));
    wing.onAnimationEvent(other,e=>markers.push('wrong actor'));
    wing.act(actor,'leap');
    const wear=name=>wing.setAttachment(actor,'part',name);
    const early=wear('scarf');
    wing.setAttachment(actor,'missing',null);
    wing.setAttachment(other,'part',null);
    wing.setAttachment(other,'part',undefined);
    window.checkBones={markers,early,wear,again:()=>wing.act(actor,'leap'),red:()=>wing.setSkin(actor,'red'),
      drop:()=>{game.remove(actor);return [wing.setSkin(actor,'red'),wear('scarf')]}};
  }});`
  );
  return {
    projectDir,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs'),
    rsdkRoot: path.dirname(wing)
  };
}

// Inspect the actual archive and the player-specific texture types in embedded code.
// The shared SDK names both formats even if neither player ships.
for (const { scenario, roles, bones = false, spine = false, stale = false } of [
  { scenario: 'plain sprites', roles: ['wing.png'] },
  { scenario: 'Egret Bones', roles: ['blue.bones.json'], bones: true },
  { scenario: 'Spine after replacing Bones', roles: ['red.SpInE.JsOn'], spine: true, stale: true },
  { scenario: 'both players', roles: ['bird.BoNeS.JsOn', 'red.SpInE.JsOn'], bones: true, spine: true },
  { scenario: 'sprite after replacing Bones', roles: ['wing.png'], stale: true }
]) {
  test('2D exports include only the selected players for ' + scenario, async t => {
    const options = fixture(t, true, roles);
    const asset = name => path.join(options.projectDir, 'assets', name);
    const blue = asset('blue.bones.json');
    if (spine) {
      const doc = JSON.parse(fs.readFileSync(blue));
      delete doc.format;
      doc.skeleton.spine = '4.3.13';
      doc._wingSpineMeta = doc._wingBonesMeta;
      delete doc._wingBonesMeta;
      fs.writeFileSync(asset('red.SpInE.JsOn'), JSON.stringify(doc));
    }
    if (!bones && !stale) fs.unlinkSync(blue);
    if (roles.includes('bird.BoNeS.JsOn')) fs.renameSync(blue, asset('bird.BoNeS.JsOn'));

    const files = unzipSync(await exportProjectSourceZip(options));
    if (stale) assert.ok(files['assets/blue.bones.json'], 'the source project retains its recovery asset');
    const players = ['runtime/wing-sdk.mjs'];
    if (bones)
      players.push(
        'runtime/bones-player.mjs',
        'runtime/egret-bones.mjs',
        'runtime/motionforge/pose.mjs',
        'runtime/motionforge/atlas.mjs'
      );
    if (spine)
      players.push('runtime/spine-player.mjs', 'vendor/spine/spine-core-4.3.13.min.mjs', 'vendor/spine/LICENSE');
    assert.deepEqual(
      Object.keys(files)
        .filter(name => /^(runtime|vendor\/spine)\//.test(name))
        .sort(),
      players.sort()
    );
    const html = await exportPlayableHtml(options);
    const mini = unzipSync(exportWechatMiniGameZip(options));
    for (const code of [html, strFromU8(mini['wing-bundle.js'])]) {
      assert.equal(code.includes('wing-egret-bones'), bones);
      assert.equal(code.includes('wing-spine-page-'), spine);
    }
    assert.equal(Boolean(mini['vendor/spine/LICENSE']), spine);
    for (const role of roles) {
      if (role === 'wing.png') continue;
      const meta = JSON.parse(strFromU8(files['assets/' + role]));
      const format = role === 'red.SpInE.JsOn' ? 'spine' : 'bones';
      assert.equal((meta._wingSpineMeta || meta._wingBonesMeta).atlasUrl, './assets/blue.atlas');
      assert.ok(html.includes('#role.' + format + '.json'));
    }
    if (spine) await assert.rejects(nativeProject(options, 'ios'), /Spine/);
    else {
      const { entries } = await nativeProject(options, 'ios');
      assert.equal(entries['game.mjs'].includes('wing-egret-bones'), bones);
    }
  });
}

test('Bones selection respects references outside slots, legacy projects and file identity', t => {
  const { projectDir } = fixture(t, false);
  const slots = path.join(projectDir, 'slots.json');
  const assets = path.join(projectDir, 'assets');
  fs.writeFileSync(slots, '{"slots":[]}');
  const code = path.join(projectDir, 'game.mjs');
  const table = path.join(projectDir, 'tables.json');
  fs.mkdirSync(path.join(assets, 'cast'));
  fs.renameSync(path.join(assets, 'blue.bones.json'), path.join(assets, 'cast/bird.BONES.JSON'));
  assert.equal(projectUsesBones(projectDir), false);
  fs.writeFileSync(table, '{"hero":"assets/cast/bird.BONES.JSON"}');
  assert.equal(projectUsesBones(projectDir), true);
  fs.unlinkSync(table);
  fs.writeFileSync(code, "fetch('/assets/cast/bird.BONES.JSON');");
  assert.equal(projectUsesBones(projectDir), true);
  fs.writeFileSync(code, '');
  fs.unlinkSync(slots);
  assert.equal(projectUsesBones(projectDir), true);
  fs.unlinkSync(path.join(assets, 'cast/bird.BONES.JSON'));
  fs.mkdirSync(path.join(assets, 'backup.bones.json'));
  assert.equal(projectUsesBones(projectDir), false);
});

test('RSDK entries resolve every page locally on Android, iOS and HarmonyOS', async t => {
  const options = fixture(t);
  for (const platform of ['ios', 'android', 'harmonyos']) {
    const { entries } = await nativeProject(options, platform);
    const hero = JSON.parse(entries['wing-boot.json']).slots.hero;
    const meta = JSON.parse(entries[hero])._wingBonesMeta;
    assert.ok(entries[meta.atlasUrl], meta.atlasUrl);
    assert.ok(entries[meta.pageUrls['wing.png']]);
    assert.ok(!Object.keys(entries).some(name => name.includes('vendor/spine')));
  }
});
test('native renaming preserves the role suffix for non-ASCII file names', async t => {
  const options = fixture(t);
  const dir = options.projectDir;
  const slots = path.join(dir, 'slots.json');
  fs.renameSync(path.join(dir, 'assets/blue.bones.json'), path.join(dir, 'assets/主角.bones.json'));
  fs.writeFileSync(slots, fs.readFileSync(slots, 'utf8').replace('blue.bones.json', '主角.bones.json'));
  const { entries } = await nativeProject(options, 'ios');
  const hero = JSON.parse(entries['wing-boot.json']).slots.hero;
  assert.ok(hero.endsWith('.bones.json'));
  assert.ok(entries[JSON.parse(entries[hero])._wingBonesMeta.atlasUrl]);
});
test('an unused previous Spine asset neither requests a plug-in nor blocks native export', async t => {
  const options = fixture(t);
  fs.writeFileSync(
    path.join(options.projectDir, 'assets', 'unused.spine.json'),
    JSON.stringify({ skeleton: { spine: '4.3.13' } })
  );
  const html = await exportPlayableHtml(options);
  assert.ok(!html.includes('Includes the Spine Runtimes'));
  const result = await nativeProject(options, 'ios');
  assert.ok(result.entries['assets/blue.bones.json']);
});
test('native text chunks preserve a large UTF-8 animation across the host read limit', async t => {
  const options = fixture(t);
  const file = path.join(options.projectDir, 'assets/blue.bones.json');
  const doc = JSON.parse(fs.readFileSync(file));
  doc.animations.leap.bones.root.translatex = Array.from({ length: 12000 }, (_, i) => ({
    time: i / 240,
    value: i * 0.1
  }));
  doc.events.contact.string = '飞鸟';
  fs.writeFileSync(file, JSON.stringify(doc));
  const { entries } = await nativeProject(options, 'ios');
  const boot = JSON.parse(entries['wing-boot.json']);
  const parts = boot.bonesTextParts[boot.slots.hero];
  assert.ok(parts.length > 1);
  assert.ok(parts.every(name => entries[name].length <= 256 * 1024));
  const restored = JSON.parse(parts.map(name => entries[name].toString('utf8')).join(''));
  assert.deepEqual(restored.animations, doc.animations);
  assert.equal(restored.events.contact.string, '飞鸟');

  // Exercise the shipped fetch adapter and its real native audio reader. A
  // skeleton can also be fetched as binary data by game code.
  const kit = path.join(wing, 'vendor/egret2d/egret2d.mjs');
  const outfile = path.join(options.projectDir, 'ports.mjs');
  await build({
    entryPoints: [path.join(wing, 'server/native-ports.mjs')],
    outfile,
    bundle: true,
    format: 'esm',
    alias: {
      '@egret/engine/audio': kit,
      '@egret/engine': kit,
      '@egret/native-audio': path.join(options.rsdkRoot, 'runtime-sdk/project/native-audio.mjs')
    }
  });
  const { createWingPorts } = await import(pathToFileURL(outfile));
  const lifetime = new AbortController();
  t.after(() => lifetime.abort());
  const host = {
    signal: lifetime.signal,
    audio: {
      state: 'running',
      subscribe: () => () => {},
      onTick: () => () => {},
      master: () => true,
      gain: () => true,
      play: () => 1,
      stop: () => true,
      alive: () => true
    },
    assets: {
      async *readChunks(name) {
        yield new Uint8Array(entries[name]);
      },
      async readText(name) {
        return entries[name].toString('utf8');
      },
      async readBytes(name) {
        assert.ok(entries[name].length <= 256 * 1024);
        return new Uint8Array(entries[name]);
      }
    }
  };
  const hero = boot.slots.hero;
  const ports = await createWingPorts({ services: {}, hostPorts: { host } }, boot, {
    width: 320,
    height: 400,
    assets: { [hero]: hero },
    ranges: [{ path: 'wing-effects.wav', first: 0, count: 1 }]
  });
  const expected = Buffer.concat(parts.map(file => entries[file]));
  assert.equal(await (await ports.fetch(hero)).text(), expected.toString('utf8'));
  assert.deepEqual(await (await ports.fetch(hero)).json(), restored);
  for (const method of ['arrayBuffer', 'blob']) {
    const result = await (await ports.fetch(hero))[method]();
    assert.ok(result instanceof ArrayBuffer);
    assert.equal(result.byteLength, expected.length, method);
    assert.ok(Buffer.from(result).equals(expected));
  }
  const cancel = new AbortController();
  const waiting = await ports.fetch(hero, { signal: cancel.signal });
  cancel.abort();
  await assert.rejects(waiting.arrayBuffer(), { name: 'AbortError' });

  // The same shipped page describes a phone's touch screen, and a mouse and
  // a keyboard on a desktop host, so games choose their desktop presentation
  // and picture quality there.
  assert.equal(ports.navigator.maxTouchPoints, 1);
  assert.equal(ports.matchMedia('(pointer: coarse)').matches, true);
  assert.equal(ports.matchMedia('(any-hover: none)').matches, true);
  assert.equal(ports.matchMedia('(pointer: fine)').matches, false);
  const desk = await createWingPorts(
    // One native mixer owns an audio host, so the desktop host has its own.
    { services: {}, hostPorts: { host: { ...host, audio: { ...host.audio }, keyboardAndMouse: true } } },
    boot,
    { width: 960, height: 540, assets: { [hero]: hero }, ranges: [{ path: 'wing-effects.wav', first: 0, count: 1 }] }
  );
  assert.equal(desk.navigator.maxTouchPoints, 0);
  assert.equal(desk.matchMedia('(pointer: coarse)').matches, false);
  assert.equal(desk.matchMedia('(hover: none)').matches, false);
  assert.equal(desk.matchMedia('(pointer: fine)').matches, true);
  assert.equal(desk.matchMedia('(any-hover: hover)').matches, true);
  assert.equal(desk.matchMedia('(pointer: coarse), (max-width: 900px) and (max-height: 500px)').matches, false);
});
test('mini-game page graph ships and resolves the skeleton, atlas and pixels', async t => {
  for (const platform of ['wechat', 'douyin']) {
    const zip = exportWechatMiniGameZip({ ...fixture(t), platform });
    const files = unzipSync(zip);
    const name = Object.keys(files).find(name => name.endsWith('.bones.json'));
    assert.ok(name);
    const meta = JSON.parse(strFromU8(files[name]))._wingBonesMeta;
    assert.ok(files[meta.atlasUrl] && files[meta.pageUrls['wing.png']]);
    assert.ok(!files['vendor/spine/LICENSE']);
    const result = await verifyWeappBundleInJsvmSandbox(zip, platform);
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 600));
  }
});
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE for real offline rendering';
for (const modular of [true, false])
  test('offline HTML displays an animated mesh and restarts a named clip, modular=' + modular, { skip }, async t => {
    const options = fixture(t, modular, [modular ? 'blue.bones.json' : 'bird.BoNeS.JsOn']);
    if (!modular) {
      const assets = path.join(options.projectDir, 'assets');
      fs.renameSync(path.join(assets, 'blue.bones.json'), path.join(assets, 'bird.BoNeS.JsOn'));
    }
    const html = await exportPlayableHtml({ ...options, offlineApp: true });
    assert.ok(!html.includes('Includes the Spine Runtimes'));
    const file = path.join(options.projectDir, 'index.html');
    fs.writeFileSync(file, html);
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 400 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.context().setOffline(true);
      await page.goto(pathToFileURL(file).href);
      const wait = async count =>
        page
          .waitForFunction(n => window.checkBones?.markers.length >= n, count, { timeout: 8000 })
          .catch(e => assert.fail(errors.join(' | ') || e.message));
      await wait(2);
      // A press on the game must not start a native text selection on the canvas.
      assert.equal(
        await page
          .locator('canvas')
          .first()
          .evaluate(c => getComputedStyle(c).userSelect),
        'none'
      );
      assert.match(html, /-webkit-touch-callout:\s*none/);
      // Sample the real, exported canvas after the new pose has reached the display.
      const pixels = async () => {
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        const { width, rgba } = decodePngToRgba(await page.screenshot());
        const rgb = (x, y) => [...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)];
        assert.deepEqual(rgb(40, 40), [255, 255, 255], 'the other actor stays white');
        return { actor: rgb(160, 200), background: rgb(120, 200) };
      };
      assert.equal(await page.evaluate(() => window.checkBones.early), false);
      assert.deepEqual((await pixels()).actor, [0, 0, 255], 'pending attachment reached the actor');
      assert.equal(await page.evaluate(() => window.checkBones.red()), true);
      await page.evaluate(() => window.checkBones.again());
      await wait(4);
      assert.deepEqual(await page.evaluate(() => window.checkBones.markers), [
        'leap/contact',
        'leap/finish',
        'leap/contact',
        'leap/finish'
      ]);
      assert.equal(await page.evaluate(() => window.checkBones.wear('missing')), false);
      assert.deepEqual((await pixels()).actor, [0, 0, 255]);
      assert.equal(await page.evaluate(() => window.checkBones.wear(null)), true);
      const hidden = await pixels();
      assert.deepEqual(hidden.actor, hidden.background);
      assert.equal(await page.evaluate(() => window.checkBones.wear(undefined)), true);
      assert.deepEqual((await pixels()).actor, [255, 0, 0]);
      assert.deepEqual(await page.evaluate(() => window.checkBones.drop()), [false, false]);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
