// Run from the full project with node --test tools/verify-release.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { render } from './render-score.mjs';
import { speak } from './render-calls.mjs';

const file = name => readFileSync(new URL('../' + name, import.meta.url));
const json = name => JSON.parse(file(name).toString('utf8'));
const tables = json('tables.json');
const slots = json('wing.game.json').slots;

test('商店原图的格式、尺寸与画幅符合发布要求', () => {
  const { icon, feature, screenshots } = json('release.json').artwork;
  for (const path of [icon, feature, ...screenshots]) {
    const bytes = file(path);
    assert.equal(bytes.toString('ascii', 1, 4), 'PNG', path);
    const width = bytes.readUInt32BE(16),
      height = bytes.readUInt32BE(20);
    if (path === icon) assert.equal(width, height);
    else assert.ok(width >= 960 && Math.abs(width / height - 16 / 9) < 0.01, path);
  }
});

test('制作清单与实际交付的美术和声音一致', () => {
  // The style picture: the PNG the studio drew, or the smaller JPEG a template ships.
  const style = existsSync(new URL('../assets/style.png', import.meta.url)) ? 'style.png' : 'style.jpg';
  const head = file('assets/' + style);
  assert.ok(
    style === 'style.png' ? head.toString('ascii', 1, 4) === 'PNG' : head[0] === 0xff && head[1] === 0xd8,
    style
  );
  for (const manifest of [slots, json('slots.json').slots]) {
    const registered = new Set(manifest.map(slot => slot.file));
    assert.ok(!registered.has('assets/' + style));
    assert.equal(manifest.find(slot => slot.id === 'title-stage')?.file, 'assets/title-stage.png');
    for (const name of readdirSync(new URL('../assets/', import.meta.url)))
      if (name !== style && /\.(png|jpe?g|wav)$/i.test(name)) assert.ok(registered.has('assets/' + name), name);
  }
  // The Chinese design: design.zh-CN.md beside an English design.md in Wing's template, design.md in a game made from it.
  const design = file(
    existsSync(new URL('../design.zh-CN.md', import.meta.url)) ? 'design.zh-CN.md' : 'design.md'
  ).toString('utf8');
  const art = design.split('## 美术')[1].split('## 声音')[0];
  const sounds = design.split('## 声音')[1].split('## 验收')[0];
  for (const slot of slots) {
    if (slot.file) assert.ok(file(slot.file).length > 0, slot.id);
    if (slot.kind === 'sprite2d') assert.ok(art.includes(slot.id), slot.id);
  }
  for (const cue of [...tables.music.rows, ...tables.sounds.rows, ...tables.voices.rows])
    assert.ok(sounds.includes(cue.id), cue.id);
});

test('七首随附录音可从曲谱逐一重制，换形首拍留白', () => {
  for (const song of tables.music.rows) {
    const slot = slots.find(row => row.id === song.slot);
    const wav = file(slot.file);
    assert.deepEqual(wav, render(song));
    assert.ok(song.play.tempo > 0);
    const hz = wav.readUInt32LE(24);
    const frames = (wav.length - 44) / 2;
    assert.ok(Math.abs(frames / hz - (song.play.bars * 4 * 60) / song.play.tempo) < 1 / hz);
    let peak = 0,
      squares = 0;
    for (let i = 0; i < frames; i++) {
      const sample = wav.readInt16LE(44 + i * 2) / 32768;
      if (song.id === 'boss-second' && i < Math.floor((60 * hz) / song.play.tempo)) assert.equal(sample, 0);
      peak = Math.max(peak, Math.abs(sample));
      squares += sample * sample;
    }
    assert.ok(peak < 0.96 && Math.sqrt(squares / frames) > 0.035);
  }
});

test('双语离线声口可按原配方逐一重制', () => {
  for (const line of tables.voices.rows)
    for (const language of ['zh', 'en']) {
      const id = line.id.replace('voice-', 'call-') + '-' + language;
      const slot = slots.find(row => row.id === id);
      assert.deepEqual(file(slot.file), speak(line.phrasing[language], line.delivery), id);
    }
});
