// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { nativeStems } from '../server/native-stems.mjs';
import { prepareEffects } from '../server/native-effects.mjs';
import { nativeProject } from '../server/native-project.mjs';
import { createSurface, canvasObservers } from '../server/native-surface.mjs';
import { projectBoot, projectSlots, slotStageUrl } from '../server/play-preview.mjs';
import { OFFICIAL_TEMPLATE_IDS } from '../server/workspace-manager.mjs';
import { readsOgg } from '../../runtime-sdk/ios/packed-audio.mjs';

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

test('only iOS 3D model slots are eligible for GLB preparation', async t => {
  const { options, put } = sample(t);
  put('wing.project.json', { id: 'mirror', title: 'Mirror', width: 320, height: 400, mode: '3d' });
  put('assets/hero.glb', 'model');
  put('assets/raw.glb', 'loose');
  put('slots.json', { slots: [{ id: 'hero', kind: 'model3d', file: 'assets/hero.glb' }] });
  for (const target of ['ios', 'android']) {
    const { entries } = await nativeProject(options, target);
    const manifest = JSON.parse(entries['project.json']);
    assert.deepEqual(manifest.nativeModels, target === 'ios' ? ['assets/hero.glb'] : undefined);
    assert.ok(manifest.assets.includes('assets/raw.glb'));
  }
});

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
  assert.deepEqual(manifest.assets, [...parts, boot.slots.icon, 'assets/lamp.webp', 'wing-effects.wav'].sort());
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

// Break caught: a game with a sound that its player does not play, which only its players would find out.
test('a package names the sounds that its player would not play', async t => {
  const { options, put, dir } = sample(t);
  const wav = (format, channels, bits, size = 8) => {
    const file = Buffer.alloc(44 + size);
    file.write('RIFF', 0, 'latin1');
    file.writeUInt32LE(36 + size, 4);
    file.write('WAVEfmt ', 8, 'latin1');
    file.writeUInt32LE(16, 16);
    file.writeUInt16LE(format, 20);
    file.writeUInt16LE(channels, 22);
    file.writeUInt32LE(22050, 24);
    file.writeUInt32LE((22050 * channels * bits) / 8, 28);
    file.writeUInt16LE((channels * bits) / 8, 32);
    file.writeUInt16LE(bits, 34);
    file.write('data', 36, 'latin1');
    file.writeUInt32LE(size, 40);
    return file;
  };
  put('assets/song.m4a', 'an M4A file');
  const files = {
    'good.wav': wav(1, 2, 16),
    'deep.wav': wav(1, 1, 24),
    'float.wav': wav(3, 1, 32),
    'long.wav': wav(1, 1, 16, 16 * 1024 * 1024),
    'song.mp3': Buffer.from('an MP3 file'),
    '雨.ogg': Buffer.from('OggS and vorbis'),
    'voice.ogg': Buffer.from('OggS and OpusHead'),
    'rain.flac': Buffer.from('fLaC')
  };
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'assets', name), bytes);
  const silent = async target => {
    const { receipt } = await nativeProject(options, target);
    return (receipt.silentSounds ?? []).map(({ file, reason }) => file.slice(7) + ' ' + /^[^。]+/.exec(reason)[0]);
  };
  const everywhere = [
    'deep.wav 不是 16 位单声道或双声道的 PCM WAV',
    'float.wav 不是 16 位单声道或双声道的 PCM WAV',
    'long.wav 大于 16 MiB'
  ];
  const unpacked = 'rain.flac 安装包不收这种格式';
  assert.deepEqual(await silent('android'), [...everywhere, unpacked]);
  assert.deepEqual(await silent('harmonyos'), [...everywhere, unpacked]);
  assert.deepEqual(await silent('pc'), [
    ...everywhere,
    'song.m4a PC 版不带 AAC 解码器',
    'voice.ogg PC 版不带 Opus 解码器',
    unpacked
  ]);
  // An Ogg file is packed as AAC for iOS, where this computer can read it.
  const music = path.resolve(import.meta.dirname, '../games/fogharbor-lamplighter/assets/bgm-berth.ogg');
  fs.copyFileSync(music, path.join(dir, 'assets/berth.ogg'));
  const unread = readsOgg(music) ? ['voice.ogg', '雨.ogg'] : ['berth.ogg', 'voice.ogg', '雨.ogg'];
  assert.deepEqual(
    (await silent('ios')).filter(line => line.includes('.ogg')),
    unread.map(name => name + ' iOS 不能播放 Ogg，这台电脑也不能把它转换成 AAC')
  );
  for (const name of [...Object.keys(files), 'song.m4a', 'berth.ogg']) fs.rmSync(path.join(dir, 'assets', name));
  assert.equal((await nativeProject(options, 'pc')).receipt.silentSounds, undefined);
});

test('a bare name that a page would find on its window is read from the window of the native game', async t => {
  const { options, put } = sample(t);
  const packaged = async lines => {
    put('src/main.ts', ["import {wingPlay} from '@egret/wing/runtime';", ...lines, 'await wingPlay({});'].join('\n'));
    const code = (await nativeProject(options, 'pc')).entries['game.mjs'].toString();
    // The game itself, without the engine names above it, so that a refusal can be read.
    return code.slice(code.lastIndexOf('globalThis.Egret'));
  };
  const code = await packaged([
    'declare const platform: any, account: any, build: any;',
    'Object.assign(window, { account: { id: 7 } });',
    "Object.defineProperty(globalThis, 'build', { value: 'pc-3' });",
    '(window as any).platform = { login() {} };',
    'platform.login(account.id, build);',
    "const share = (platform: string) => platform + '-shared';",
    "addEventListener('blur', () => console.log(share('own'), typeof platform, self.innerWidth, { platform }));"
  ]);
  assert.ok(code.includes('window.platform.login(window.account.id,window.build)'));
  assert.match(code, /window\.addEventListener\)?\("blur"/);
  assert.ok(code.includes('typeof window.platform,window.self.innerWidth,{platform:window.platform}'));
  // A name of the game itself, and one that nobody puts on the window, are left alone.
  assert.match(code, /(\w+)=>\1\+"-shared"/);
  assert.doesNotMatch(await packaged(['declare const platform: any;', 'platform.login();']), /window\.platform/);
});

test('a game that fills its window asks for the whole surface of a player that tells its size', async t => {
  const { options, put } = sample(t);
  const asked = async (target, fit) => {
    put(
      'src/main.ts',
      `import {wingPlay} from '@egret/wing/runtime';await wingPlay({width:320,height:400,${fit}setup(){}});`
    );
    const { entries } = await nativeProject(options, target);
    return [
      JSON.parse(entries['project.json']).dynamicViewport,
      String(entries['main.mjs']).includes('dynamicViewport:true')
    ];
  };
  for (const target of ['android', 'ios', 'harmonyos', 'pc']) {
    for (const fit of ["fit:'fixedWidth',", "fit:innerWidth>700?'expand':'contain',"])
      assert.deepEqual(await asked(target, fit), [true, true], target + fit);
    for (const fit of ['', "fit:'contain',"])
      assert.deepEqual(await asked(target, fit), [undefined, false], target + fit);
  }
});

test('a legacy entry stays native and a missing slot or link never falls back to HTML', async t => {
  const { options, dir, put } = sample(t);
  fs.rmSync(path.join(dir, 'src'), { recursive: true });
  put('game.mjs', "import {wingPlay} from '/runtime/wing-sdk.mjs'; await wingPlay({width:320,height:400});");
  const build = () => nativeProject(options, 'harmonyos');
  assert.equal((await build()).receipt.runtime, 'native');
  fs.rmSync(path.join(dir, 'assets', '镜.png'));
  await assert.rejects(build, /资源槽 icon/);
  // Art written as SVG is in the project, and the creator is told what is wrong with it.
  put('assets/icon.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
  put('slots.json', { slots: [{ ...slots.slots[0], label: '镜子', url: '/games-live/mirror/assets/icon.svg' }] });
  await assert.rejects(build, /「镜子」用的是 SVG 图，原生包放不进去。请在「美术与音效」里给它换一张 PNG。/);
  put('slots.json', slots);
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
  assert.throws(() => createSurface(undefined, 4097, 1), /4096 pixels per side/);
  surface.width = 2;
  assert.ok(surface.data.every(n => n === 0));
});

test('the music of a native game is held and goes on from its place, as in a page', async t => {
  const { dir } = sample(t);
  const kit = path.join(wing, 'vendor/egret2d/egret2d.mjs');
  const entry = path.join(dir, 'ports.mjs');
  await build({
    entryPoints: [path.join(wing, 'server/native-ports.mjs')],
    outfile: entry,
    bundle: true,
    format: 'esm',
    alias: {
      '@egret/engine/audio': kit,
      '@egret/engine': kit,
      '@egret/native-audio': path.join(sources.rsdkRoot, 'runtime-sdk/project/native-audio.mjs')
    }
  });
  const { createWingPorts } = await import(pathToFileURL(entry));
  const { encodeWav } = await import(pathToFileURL(kit));
  const files = {
    'wing-effects.wav': encodeWav([Float32Array.of(0, 0.5)], 22050),
    'packed/music.wav': encodeWav([new Float32Array(44100).fill(0.25)], 22050)
  };
  const plays = [];
  const live = new Set();
  const lifetime = new AbortController();
  t.after(() => lifetime.abort());
  const host = {
    signal: lifetime.signal,
    assets: {
      async readText() {
        throw Error('unexpected text read');
      },
      async *readChunks(name) {
        yield new Uint8Array(files[name]);
      }
    },
    audio: {
      state: 'running',
      subscribe: () => () => {},
      onTick: () => () => {},
      master: () => true,
      gain: () => true,
      stop: id => live.delete(id),
      alive: id => live.has(id),
      play(name, { first, loop }) {
        live.add(plays.push({ name, first, loop }));
        return plays.length;
      }
    }
  };
  const ports = await createWingPorts(
    { services: {}, hostPorts: { host } },
    { tuning: {} },
    {
      width: 320,
      height: 200,
      assets: { 'assets/music.wav': 'packed/music.wav' },
      ranges: [{ path: 'wing-effects.wav', first: 0, count: 2 }]
    }
  );
  // A game of a page asks for its sound in these steps.
  const audio = ports.Egret.createBrowserAudio({ maxSounds: 1024 });
  const { mixer } = audio;
  const stream = await mixer.stream('assets/music.wav');
  assert.deepEqual([stream.duration, stream.streamed], [2, true]);
  stream.release();
  const sound = await mixer.decode(await (await ports.fetch('assets/music.wav')).arrayBuffer());
  const music = mixer.playMusic(sound, { volume: 0.4, offset: 0.5 });
  assert.deepEqual(plays, [{ name: 'packed/music.wav', first: 11025, loop: false }]);
  music.pause();
  assert.equal(live.size, 0);
  music.resume();
  assert.equal(music.state, 'playing');
  assert.equal(plays.length, 2);
  assert.ok(plays[1].first >= 11025);
  mixer.resume();
  await assert.rejects(mixer.stream('assets/none.wav'), /Missing Wing asset/);
  const kept = await mixer.stream('assets/music.wav');
  audio.dispose();
  assert.deepEqual([sound.state, kept.state, live.size], ['released', 'released', 0]);
  await assert.rejects(mixer.stream('assets/music.wav'), /closed/);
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
    const pending = new Set();
    let time = 2;
    const stems = nativeStems(
      {
        signal: lifetime.signal,
        audio: {
          onTick(fn) {
            pending.add(fn);
            return () => pending.delete(fn);
          }
        }
      },
      player.mixer,
      bytes => player.mixer.decode(bytes),
      () => time
    );
    try {
      const bus = player.mixer.buses[0].name;
      const score = await stems.context.decodeAudioData(await player.readBytes(bank.path));
      const line = stems.createInput(bus, { volume: 0 });
      const first = stems.context.createBufferSource();
      const second = stems.context.createBufferSource();
      for (const source of [first, second]) {
        source.buffer = score;
        source.loop = true;
        source.connect(line.input);
        source.start(stems.context.currentTime + 0.035);
      }
      assert.equal(pending.size, 1);
      for (const tick of pending) tick();
      assert.equal(plays.length, 2);
      time += 0.04;
      for (const tick of pending) tick();
      assert.equal(pending.size, 0);
      assert.deepEqual(
        plays.slice(2).map(p => [p.spec.loop, p.spec.gain]),
        [
          [true, 0],
          [true, 0]
        ]
      );
      line.setVolume(0.6, { timeConstant: 0.05 });
      stems.mute(true);
      stems.mute(false);
      const unsupported = stems.context.createBufferSource();
      unsupported.buffer = score;
      unsupported.connect(line.input);
      unsupported.playbackRate.value = 1.25;
      assert.throws(() => unsupported.start(), /sample rate/);
      assert.throws(() => first.start(), /live input/);
      const cancelled = stems.context.createBufferSource();
      cancelled.buffer = score;
      cancelled.connect(line.input);
      cancelled.start(4);
      line.dispose();
      assert.equal(pending.size, 0);
      first.stop();
      first.disconnect();
      assert.throws(() => line.setVolume(0.2), /disposed/);
      score.release();
    } finally {
      stems.dispose();
    }
    assert.throws(() => stems.createInput('music'), /closed/);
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

test('native canvas observers follow only the owning surface, coalesce resizes and disconnect', () => {
  const lifetime = new AbortController();
  const screen = { clientWidth: 320, clientHeight: 180 };
  const ports = canvasObservers(screen, lifetime.signal);
  const scratch = ports.track(createSurface(undefined, 2, 4));
  assert.ok(screen instanceof ports.HTMLCanvasElement);
  assert.ok(scratch instanceof ports.HTMLCanvasElement);
  assert.ok(!({ ...screen } instanceof ports.HTMLCanvasElement));
  const sizes = [];
  const observer = new ports.ResizeObserver((entries, self) => {
    assert.equal(self, observer);
    sizes.push(entries.map(({ contentRect: rect }) => [rect.width, rect.height]));
  });
  assert.throws(() => observer.observe({}), TypeError);
  observer.observe(screen);
  observer.observe(scratch);
  ports.flush();
  ports.flush();
  scratch.width = 3;
  scratch.width = 4;
  ports.flush();
  observer.unobserve(screen);
  screen.clientHeight++;
  ports.flush();
  observer.disconnect();
  scratch.width = 1;
  ports.flush();
  observer.observe(screen);
  lifetime.abort();
  ports.flush();
  assert.deepEqual(sizes, [
    [
      [320, 180],
      [2, 4]
    ],
    [[4, 4]]
  ]);
});

test('an exported game is bundled from its own files and the packages that the kit names', async t => {
  const { dir, options, put } = sample(t);
  for (const mode of ['2d', '3d']) {
    put('wing.project.json', { id: 'mirror', title: 'Mirror', width: 320, height: 400, mode });
    put('src/main.ts', `import * as egret from '@egret/${mode}';\nconsole.log(egret.CustomFilter);\n`);
    for (const target of ['ios', 'android', 'harmonyos', 'pc']) {
      const { entries } = await nativeProject(options, target);
      const out = path.join(dir, 'exported', mode, target);
      for (const [file, bytes] of Object.entries(entries)) {
        fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
        fs.writeFileSync(path.join(out, file), bytes);
      }
      // What is beside `runtime-sdk/project` in the kit is not there for a module that the export copies.
      const { metafile } = await build({
        entryPoints: [path.join(out, JSON.parse(entries['project.json']).entry)],
        bundle: true,
        external: ['@egret/*'],
        format: 'esm',
        logLevel: 'silent',
        metafile: true,
        write: false
      });
      const read = Object.keys(metafile.inputs).map(file => path.basename(file));
      for (const file of ['wing-session.mjs', 'wing-frame.mjs', 'wing-shaders.mjs'])
        assert.ok(read.includes(file), file);
    }
  }
});

test('only a game with the name of a custom shader in one of its modules carries what makes them', async t => {
  const { options, put } = sample(t);
  const files = async () => Object.keys((await nativeProject(options, 'ios')).entries);
  put('src/look.ts', "export const look = 'plain';\n");
  // Wing's own runtime names them too, for the shaders of the file `layout.json`: that alone brings nothing.
  put('src/main.ts', "import '@egret/wing/runtime';\nimport { look } from './look.ts';\nconsole.log(look);\n");
  put('src/notes.ts', "import { createShader2D } from '@egret/2d';\n");
  assert.ok(!(await files()).includes('wing-shaders.mjs'));
  put('src/look.ts', "import * as egret from '@egret/2d';\nexport const look = egret.CustomFilter;\n");
  const { entries } = await nativeProject(options, 'ios');
  assert.ok(entries['wing-shaders.mjs'].toString().includes("'@egret/engine/shader2d'"));
  assert.match(
    entries['game.mjs'].toString(),
    /openWingGame\(host, \{ \.\.\.project, language: boot\.language, start, shaders \}, options\)/
  );
});

test('a game whose shaders are all translated says so, and one that may bring its own source does not', async t => {
  const { options, put } = sample(t);
  const says = async target =>
    JSON.parse((await nativeProject(options, target)).entries['project.json']).shadersTranslated;
  const shader = body =>
    `import { createShader2D } from '@egret/2d';\nexport const look = createShader2D({ name: 'look', fragment: \`vec4 customFragment(vec4 color, vec2 uv) { ${body} }\` });\n`;
  put('src/main.ts', "import { look } from './look.ts';\nconsole.log(look);\n");
  put('src/look.ts', "export const look = 'plain';\n");
  assert.equal(await says('ios'), undefined);
  put('src/look.ts', shader('return color.bgra;'));
  for (const target of ['ios', 'android', 'harmonyos', 'pc']) assert.equal(await says(target), true, target);
  // A source with a mistake is told of by the game itself, which reads it again as it starts.
  put('src/look.ts', shader('return colour;'));
  assert.equal(await says('android'), undefined);
  // The engine throws on such a declaration as the module loads, so the game would not start.
  put('src/look.ts', shader('return color.bgra;').replace("name: 'look',", "name: 'look',\n  reach: -1,"));
  await assert.rejects(says('android'), error =>
    /src\/look\.ts:3:\d+ reach/.test(JSON.stringify(error) + error.message)
  );
  put('src/look.ts', shader('return color.bgra;') + "void look.replaceSource({ fragment: 'x' });\n");
  assert.equal(await says('android'), undefined);
});
