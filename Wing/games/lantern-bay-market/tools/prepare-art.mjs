import { readFile, stat, writeFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkArtReferences } from '../src/art-references.ts';

const project = fileURLToPath(new URL('../', import.meta.url));
const wingPngChunks = new Set(['IHDR', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM']);

// Wing's texture provider accepts a smaller PNG profile than the browser's <img>.
// In particular an otherwise valid pHYs (density) chunk leaves a slot unpictured.
function checkPng(bytes, id) {
  const fail = () => {
    throw Error('Unsupported Wing PNG for ' + id);
  };
  if (
    bytes.length < 33 ||
    bytes.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
    bytes[24] !== 8 ||
    ![2, 6].includes(bytes[25]) ||
    bytes[26] ||
    bytes[27] ||
    bytes[28]
  )
    fail();
  let offset = 8,
    first = '',
    last = '',
    hasPixels = false;
  while (offset + 12 <= bytes.length) {
    const kind = bytes.toString('ascii', offset + 4, offset + 8);
    if (!wingPngChunks.has(kind)) fail();
    first ||= kind;
    last = kind;
    if (kind === 'IDAT') hasPixels = true;
    offset += bytes.readUInt32BE(offset) + 12;
  }
  if (offset !== bytes.length || first !== 'IHDR' || last !== 'IEND' || !hasPixels) fail();
}

/** Compile literal calls because Wing indexes these calls to expose its replaceable actors. */
export function compileArt(manifest, tables) {
  const pictures = new Map();
  for (const slot of manifest.slots) {
    if (!['sprite2d', 'spine2d'].includes(slot.kind)) continue;
    if (!slot.id || !slot.file || pictures.has(slot.id)) throw Error('Invalid or duplicate sprite slot: ' + slot.id);
    pictures.set(slot.id, slot.file);
  }
  checkArtReferences(tables, new Set(pictures.keys()));
  const lines = [...pictures.keys()].sort().map(id => {
    const literal = JSON.stringify(id);
    return '  [' + literal + ', (wing, options) => wing.slot2d(' + literal + ', options)],';
  });
  return {
    pictures,
    source: [
      '// Generated from wing.game.json by node tools/prepare-art.mjs.',
      "import type { Sprite } from '@egret/2d';",
      "import type { WingContext, WingSlotOptions } from '@egret/wing/runtime';",
      '',
      'type Mount = (wing: WingContext, options: WingSlotOptions) => Sprite;',
      'export const artRegistry = new Map<string, Mount>([',
      ...lines,
      ']);',
      ''
    ].join('\n')
  };
}

export async function readArt(root = project) {
  const read = async file => JSON.parse((await readFile(resolve(root, file), 'utf8')).replace(/^\uFEFF/, ''));
  const [manifest, tables] = await Promise.all([read('wing.game.json'), read('tables.json')]);
  const compiled = compileArt(manifest, tables);
  await Promise.all(
    [...compiled.pictures].map(async ([id, file]) => {
      const path = resolve(root, file),
        inside = relative(root, path);
      if (!inside || inside.startsWith('..') || isAbsolute(inside) || !(await stat(path).catch(() => null))?.isFile())
        throw Error('Missing artwork file for ' + id + ': ' + file);
      if (/\.png$/i.test(file)) checkPng(await readFile(path), id);
    })
  );
  return compiled;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { source, pictures } = await readArt();
  const output = resolve(project, 'src/art-registry.ts');
  // Preview uses the editor's current slot map. Freeze literal mounts only when
  // packaging this project for a Wing template catalog that scans source code.
  if (!process.argv.includes('--check')) await writeFile(output, source, 'utf8');
  console.log(pictures.size + ' sprite declarations verified.');
}
