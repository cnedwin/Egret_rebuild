import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Run against the full project or an unpacked source kit, where the artwork is present.
const root = new URL('../', import.meta.url);
const read = name => readFileSync(new URL(name, root));
const { slots } = JSON.parse(read('wing.game.json'));
const media = id => {
  const slot = slots.find(entry => entry.id === id);
  assert.ok(slot?.file, id);
  return read(slot.file);
};

const icon = media('icon');
assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
assert.equal(icon.subarray(12, 16).toString(), 'IHDR');
assert.deepEqual([icon.readUInt32BE(16), icon.readUInt32BE(20)], [512, 512]);

const { voiceLines } = JSON.parse(read('tables.json'));
for (const { slot } of voiceLines.rows) {
  for (const id of [slot, slot + '-en']) {
    const voice = media(id);
    assert.equal(voice.subarray(0, 4).toString(), 'RIFF', id);
    assert.equal(voice.subarray(8, 12).toString(), 'WAVE', id);
    assert.ok(voice.length > 1000, id);
    assert.equal(voice.readUInt32LE(4) + 8, voice.length, id);
  }
}
for (const mood of ['bank', 'dock', 'surge', 'whale', 'berth', 'fog']) {
  const score = media('bgm-' + mood);
  assert.equal(score.subarray(0, 4).toString(), 'OggS', mood);
}
console.log('Release emblem, bilingual voices and six scores verified.');
