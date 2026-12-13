// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { prepareEffects } from '../server/native-effects.mjs';
import { nativeProject } from '../server/native-project.mjs';
import { createSurface } from '../server/native-surface.mjs';
import { projectBoot, projectSlots, slotStageUrl } from '../server/play-preview.mjs';
import { OFFICIAL_TEMPLATE_IDS } from '../server/workspace-manager.mjs';

const wing = path.resolve(import.meta.dirname, '..');
const sources = {
  vendorDir: path.join(wing, 'vendor'),
  sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs'),
  rsdkRoot: path.dirname(wing)
};

function sample(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-rsdk-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (file, text) => {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, typeof text === 'string' ? text : JSON.stringify(text));
  };
  put('wing.project.json', { id: 'mirror', title: 'Mirror', width: 320, height: 400, mode: '2d' });
  put(
    'src/main.ts',
    [
      "import {wingPlay} from '@egret/wing/runtime';",
      "export const icon: string = new URL('../assets/镜.png', import.meta.url).href;",
      "await wingPlay({width:320,height:400,setup(){console.log(icon,'authored-entry')}});"
    ].join('\n')
  );
  put('assets/镜.png', 'picture');
  put('assets/private/key.txt', 'private');
  put('assets/unrelated.mjs', 'throw new Error()');
  put('slots.json', { slots: [{ id: 'icon', kind: 'sprite2d', url: '/games-live/mirror/assets/%E9%95%9C.png' }] });
  return { dir, put, options: { ...sources, projectDir: dir } };
}

// Exercise the same checked-in sources used by the editor. No network, project
// scripts, signed builds or generated source trees are required by this test.
test('every official game compiles its original module graph and assets to a portable RSDK project', async () => {
  assert.ok(OFFICIAL_TEMPLATE_IDS.length >= 12);
  const seen = new Set();
  for (const id of OFFICIAL_TEMPLATE_IDS) {
    const projectDir = path.join(wing, 'games', id);
    const source = JSON.parse(fs.readFileSync(path.join(projectDir, 'wing.project.json')));
    const { entries, receipt } = await nativeProject({ ...sources, projectDir }, 'ios');
    const manifest = JSON.parse(entries['project.json']);
    const boot = JSON.parse(entries['wing-boot.json']);
    const authored = projectBoot(projectDir, id);
    const code = entries[manifest.portableEntry].toString();
    assert.equal(receipt.runtime, 'native', id);
    assert.equal(receipt.mode, source.mode, id);
    assert.deepEqual([manifest.width, manifest.height], [source.width, source.height], id);
    assert.equal(manifest.entry, 'main.mjs');
    assert.equal(manifest.portableEntry, 'game.mjs');
    assert.equal(boot.projectId, id);
    assert.deepEqual(boot.tuning, authored.tuning);
    assert.deepEqual(boot.tables, authored.tables);
    const slots = projectSlots(projectDir, id).slots.filter(slot => slotStageUrl(slot) || slot.file);
    assert.deepEqual(Object.keys(boot.slots).sort(), slots.map(slot => slot.id).sort());
    assert.equal(manifest.nativeCapabilities.required.includes('world3d'), source.mode === '3d');
    assert.ok(manifest.nativeCapabilities.required.includes('audio'));
    assert.ok(manifest.assets.length > 1);
    assert.ok(
      manifest.assets.every(name => Buffer.isBuffer(entries[name])),
      id
    );
    assert.ok(
      Object.values(boot.slots).every(name => manifest.assets.includes(name)),
      id
    );
    assert.ok(
      Object.keys(entries).every(name => !/\.(html|ts|map)$/i.test(name)),
      id
    );
    assert.ok(code.includes('openWingGame('));
    assert.doesNotMatch(code, /sourceMappingURL|rsdk-tuning-runtime/);
    if (/\bIntl\./.test(code)) assert.ok(manifest.requiredV8Features.includes('Intl'));
    assert.ok(!seen.has(code), id);
    seen.add(code);
  }
});

test('module URLs, edits, UTF-8 table boundaries, native tuning and immutable packaged media survive export', async t => {
  const { options, put } = sample(t);
  put('assets/lamp.webp', 'static image');
  put('tuning.json', { parameters: [{ key: 'hp', value: 25 }] });
  const story = '🌙夜'.repeat(45000);
  put('tables.json', { stories: [{ story }] });
  const tuningSpec = { url: 'https://example.invalid/values', limits: { hp: [1, 99] } };
  const build = () => nativeProject({ ...options, tuningSpec }, 'android');
  const { entries, receipt } = await build();
  const manifest = JSON.parse(entries['project.json']);
  assert.ok(manifest.assets.includes('assets/lamp.webp'));
  assert.equal(entries['assets/lamp.webp'].toString(), 'static image');
  const parts = manifest.assets
    .filter(name => name.startsWith('wing-boot-'))
    .sort((a, b) => parseInt(a.slice(10), 10) - parseInt(b.slice(10), 10));
  assert.ok(parts.length > 1);
  assert.ok(parts.every(name => entries[name].length <= 256 * 1024));
  const boot = JSON.parse(parts.map(name => entries[name].toString()).join(''));
  assert.equal(boot.tables.stories[0].story, story);
  assert.equal(boot.tuning.hp, 25);
  assert.match(boot.slots.icon, /^assets\/[0-9a-f]{64}\.png$/);
  assert.equal(entries[boot.slots.icon].toString(), 'picture');
  assert.equal(manifest.assets.length, parts.length + 2);
  assert.equal(manifest.orientation, 'portrait');
  const code = entries['game.mjs'].toString();
  assert.match(code, /authored-entry/);
  assert.match(code, /\/src\/main\.ts/);
  assert.match(code, /startTuning\(host,/);
  assert.doesNotMatch(code, /import\.meta\.url/);
  assert.equal((await build()).receipt.sha256, receipt.sha256);
  put('assets/镜.png', 'new-art');
  assert.notEqual((await build()).receipt.sha256, receipt.sha256);
  put('src/main.ts', "import './missing.ts';");
  await assert.rejects(build, /Unsupported Wing export import/);
});

test('a legacy entry stays native and a missing slot or link never falls back to HTML', async t => {
  const { options, dir, put } = sample(t);
  fs.rmSync(path.join(dir, 'src'), { recursive: true });
  put('game.mjs', "import {wingPlay} from '/runtime/wing-sdk.mjs'; await wingPlay({width:320,height:400});");
  const build = () => nativeProject(options, 'harmonyos');
  assert.equal((await build()).receipt.runtime, 'native');
  fs.rmSync(path.join(dir, 'assets', '镜.png'));
  await assert.rejects(build, /资源槽 icon/);
  put('assets/镜.png', 'art');
  fs.symlinkSync(dir, path.join(dir, 'assets', 'loop'), 'junction');
  await assert.rejects(build, /链接/);
});

test('scratch textures own their RGBA bytes and respect transforms, opacity and bounds', () => {
  const surface = createSurface(undefined, 4, 3);
  const ctx = surface.getContext('2d');
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 4, 3);
  const stamp = ctx.getImageData(0, 0, 1, 1);
  ctx.save();
  ctx.translate(2, 1);
  ctx.fillStyle = '#0000ff';
  ctx.globalAlpha = 0.5;
  ctx.fillRect(0, 0, 1, 1);
  ctx.restore();
  assert.deepEqual([...ctx.getImageData(2, 1, 1, 1).data], [128, 0, 128, 255]);
  ctx.clearRect(0, 0, 4, 3);
  ctx.drawImage(stamp, 0, 0);
  assert.deepEqual([...ctx.getImageData(-1, 0, 2, 1).data], [0, 0, 0, 0, 255, 0, 0, 255]);
  assert.equal(surface.data[7], 0);
  assert.throws(() => createSurface(undefined, 4096, 4096), /megapixels/);
  surface.width = 2;
  assert.ok(surface.data.every(n => n === 0));
});

test('the native mixer admits exact generated cues from the packaged bank and refuses altered samples', async t => {
  const { dir } = sample(t);
  const kit = path.join(wing, 'vendor/egret2d/egret2d.mjs');
  const { SFX_PRESETS, encodeWav, synthesizeSfx } = await import(pathToFileURL(kit));
  const entry = path.join(dir, 'fixture.mjs');
  await build({
    entryPoints: [path.join(sources.rsdkRoot, 'runtime-sdk/project/native-audio.mjs')],
    outfile: entry,
    bundle: true,
    format: 'esm',
    alias: { '@egret/engine/audio': kit }
  });
  const { createNativeAudio } = await import(pathToFileURL(entry));
  const recipe = { from: 331, seconds: 0.14, volume: 0.34, wave: 'sine' };
  const bank = await prepareEffects({ sounds: [{ recipe }, { recipe }] });
  assert.equal(bank.ranges.length, Object.keys(SFX_PRESETS).length + 1);
  const plays = [];
  const lifetime = new AbortController();
  const player = createNativeAudio(
    {
      signal: lifetime.signal,
      assets: {
        async readText() {
          throw Error('unexpected text read');
        },
        async *readChunks(name) {
          assert.equal(name, bank.path);
          yield new Uint8Array(bank.bytes);
        }
      },
      audio: {
        state: 'running',
        subscribe: () => () => {},
        onTick: () => () => {},
        master: () => true,
        gain: () => true,
        stop: () => true,
        alive: () => true,
        play(name, spec) {
          plays.push({ name, spec });
          return plays.length;
        }
      }
    },
    { ranges: bank.ranges }
  );
  try {
    await player.readBytes(bank.path);
    const wave = recipe => encodeWav([synthesizeSfx(recipe, 22050)], 22050);
    for (const effect of [SFX_PRESETS.jump, recipe]) {
      const sound = await player.mixer.decode(wave(effect));
      player.mixer.play(sound);
      sound.release();
    }
    assert.deepEqual(
      plays.map(({ name, spec }) => ({ path: name, first: spec.first, count: spec.count })),
      [bank.ranges[0], bank.ranges.at(-1)]
    );
    await assert.rejects(player.mixer.decode(wave({ ...recipe, from: 335 })), /AUDIO_DECODE_FAILED/);
  } finally {
    lifetime.abort();
    player.dispose();
  }
});

test('translated lanterns, panoramic transparency masks and filtered title marks retain artwork', () => {
  const surface = createSurface(undefined, 9, 9);
  const ctx = surface.getContext('2d');
  ctx.save();
  ctx.translate(4.5, 4.5);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 4);
  glow.addColorStop(0, '#ff0000');
  glow.addColorStop(1, '#ff000000');
  ctx.fillStyle = glow;
  ctx.fillRect(-4.5, -4.5, 9, 9);
  ctx.restore();
  assert.deepEqual([...ctx.getImageData(4, 4, 1, 1).data], [255, 0, 0, 255]);
  assert.equal(surface.data[3], 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, 0, 9, 9);
  assert.deepEqual([...ctx.getImageData(4, 4, 1, 1).data], [255, 0, 0, 128]);
  const layer = createSurface(undefined, 9, 9).getContext('2d');
  layer.filter = 'blur(1px)';
  layer.drawImage(surface, 0, 0);
  const [r, g, b, a] = layer.getImageData(4, 4, 1, 1).data;
  assert.deepEqual([r, g, b], [255, 0, 0]);
  assert.ok(a > 0 && a < 128);
  ctx.clearRect(0, 0, 9, 9);
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const y of [2, 7]) {
    ctx.moveTo(0, y);
    ctx.lineTo(9, y);
  }
  ctx.stroke();
  assert.equal(ctx.getImageData(3, 2, 1, 1).data[3], 255);
  assert.equal(ctx.getImageData(3, 7, 1, 1).data[3], 255);
});
