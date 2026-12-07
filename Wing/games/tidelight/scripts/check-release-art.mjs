import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// Run against the full game directory when preparing the store artwork.
const project = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('wing.game.json', project), 'utf8'));
const pictures = manifest.slots.filter(slot => slot.kind === 'sprite2d');
assert.ok(
  pictures.some(slot => slot.id === 'icon'),
  'Missing store icon'
);
for (const { id, file } of pictures) {
  const png = readFileSync(new URL(file, project));
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', id);
  assert.equal(png.toString('ascii', 12, 16), 'IHDR', id);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  assert.ok(width > 0 && height > 0, id);
  if (id === 'icon') assert.equal(width, height, 'Store icon must be square');
}
// Wing requires a literal slot name or a literal family prefix at each call.
const ids = new Set(pictures.map(slot => slot.id));
const sources = new URL('src/', project);
for (const relative of readdirSync(sources, { recursive: true }).filter(name => name.endsWith('.ts'))) {
  const code = readFileSync(new URL(relative.replaceAll('\\', '/'), sources), 'utf8');
  for (const match of code.matchAll(/\.slot2d\s*\(\s*/g)) {
    const arg = code.slice(match.index + match[0].length);
    const literal = arg.match(/^(['"])([^'"]+)\1\s*([,+])/);
    assert.ok(literal, relative + ' uses a variable sprite slot');
    const id = literal[3] === '+' ? literal[2].replace(/-$/, '') : literal[2];
    assert.ok(ids.has(id), relative + ' references an undeclared sprite slot: ' + id);
  }
}
console.log(`Verified ${pictures.length} picture slots, including the square store icon.`);
