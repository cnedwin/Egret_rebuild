// Run against the full game package. Wing's isolated rule runner copies source and tables only.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { syncPrintBindings } from './generate-prints.mjs';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('wing.game.json', root), 'utf8'));
const read = name => readFileSync(new URL(name, root), 'utf8');
// The Chinese design: design.zh-CN.md beside an English design.md in Wing's template, design.md in a game made from it.
const designFile = existsSync(new URL('design.zh-CN.md', root)) ? 'design.zh-CN.md' : 'design.md';
const tables = JSON.parse(read('tables.json'));
const { counts } = JSON.parse(read('plan.json')).scale;
const release = JSON.parse(read('release.json'));
const images = manifest.slots.filter(slot => slot.kind === 'sprite2d');
const ids = new Set(images.map(s => s.id));
const names = manifest.slots.map(s => s.id);
assert.equal(new Set(names).size, names.length, '画槽或声音槽重名');
syncPrintBindings(manifest);
// Keep table-driven choices visible to Wing's static art and voice inspector.
const declared = new Map(manifest.slots.map(slot => [slot.id, slot.kind]));
const recorded = new Set();
const actors = new Set();
for (const folder of ['src', 'src/scenes']) {
  for (const file of readdirSync(new URL(folder + '/', root)).filter(name => name.endsWith('.ts'))) {
    const source = read(folder + '/' + file);
    for (const match of source.matchAll(/\.(slot2d|asset|say)\(\s*/g)) {
      const id = /^['"]([^'"]+)['"]\s*[,)]/.exec(source.slice(match.index + match[0].length))?.[1];
      // Texture preloads can look up a live slot by ID. Every actor must still
      // have a literal slot2d binding for Wing's static inspector.
      if (match[1] === 'asset' && !id) continue;
      assert.ok(id, file + ' ' + match[1] + ' 须写可定位的画名或口白');
      // An address can be that of any declared slot: the score asks for its loops in the same way.
      if (match[1] === 'asset') assert.ok(declared.has(id), file + ' ' + id);
      else assert.equal(declared.get(id), match[1] === 'say' ? 'audio_voice' : 'sprite2d', file + ' ' + id);
      if (match[1] === 'say') recorded.add(id);
      if (match[1] === 'slot2d') actors.add(id);
    }
  }
}
assert.deepEqual(actors, ids);
assert.deepEqual(recorded, new Set(tables.voices.rows.map(row => row.id)));
const artSection = read(designFile).split('## 美术')[1].split('## 声音')[0];
const listed = section => [...section.matchAll(/^- ([\w-]+)：/gm)].map(match => match[1]).sort();
assert.deepEqual(listed(artSection), [...ids].sort(), '美术清单');
const audioSection = read(designFile).split('## 声音')[1].split('## 验收')[0];
assert.deepEqual(
  listed(audioSection),
  [
    ...tables.music.rows.map(row => row.id),
    ...tables.sounds.rows.map(row => row.id),
    ...tables.voices.rows.map(row => row.id)
  ].sort(),
  '声音清单'
);
assert.deepEqual(Object.keys(counts).sort(), Object.keys(tables).sort(), '内容表清单');
for (const [key, count] of Object.entries(counts)) {
  const rows = tables[key].rows;
  assert.equal(rows.length, count, key + ' 与计划条数不符');
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length, key + ' 有重复行');
  for (const row of rows)
    if (row.slot && typeof row.slot === 'string') assert.ok(names.includes(row.slot), key + ' ' + row.slot);
}
for (const lang of ['zh', 'en']) {
  assert.equal(release.name[lang], tables.strings.rows.find(row => row.id === 'title')[lang]);
  for (const field of ['summary', 'description']) assert.ok(release[field][lang].trim(), field + ' ' + lang);
  assert.ok(release.keywords[lang].length > 0);
}
assert.equal(release.version, '1.0.0');
assert.ok(
  images.some(slot => slot.id === 'icon'),
  '缺少店铺图标'
);
for (const slot of images) {
  const bytes = readFileSync(new URL(slot.file, root));
  // An opaque picture is kept as a JPEG: it starts FF D8 FF and ends FF D9. The icon stays a square PNG.
  if (slot.file.endsWith('.jpg')) {
    assert.notEqual(slot.id, 'icon', '店标须为 PNG');
    assert.equal(bytes.subarray(0, 3).toString('hex'), 'ffd8ff', slot.id);
    assert.equal(bytes.subarray(-2).toString('hex'), 'ffd9', slot.id);
    // Its size is in the first start-of-frame segment (SOF0 baseline or SOF2 progressive).
    let at = 2,
      size = null;
    while (at + 9 < bytes.length && !size) {
      assert.equal(bytes[at], 0xff, slot.id + ' JPEG 段');
      const marker = bytes[at + 1];
      if (marker === 0xc0 || marker === 0xc2) size = [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
      at += 2 + bytes.readUInt16BE(at + 2);
    }
    assert.ok(size && size[0] > 0 && size[1] > 0, slot.id + ' JPEG 尺寸');
    continue;
  }
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', slot.id);
  assert.equal(bytes.toString('ascii', 12, 16), 'IHDR', slot.id);
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  assert.ok(width > 0 && height > 0, slot.id);
  if (slot.id === 'icon') assert.equal(width, height, '店标须为方形');
  assert.equal(bytes.toString('ascii', bytes.length - 8, bytes.length - 4), 'IEND', slot.id);
}
console.log('画作 ' + images.length + ' 幅，内容 ' + Object.keys(counts).length + ' 表，中英商店页 ' + release.version);
