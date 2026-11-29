// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Bitmapfont: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const bitmapfontTypes = [
  'BitmapFont',
  'BitmapGlyph',
  'BitmapText',
  'BitmapTextGlyph',
  'BitmapTextLayout',
  'BitmapTextLayoutOptions',
  'BitmapTextLine',
  'BitmapTextOptions'
];
const bitmapfontValues = ['parseBitmapFont', 'createBitmapText', 'layoutBitmapText'];
for (const [file, values, types] of [
  ['packages/engine/src/bitmapfont.ts', bitmapfontValues, bitmapfontTypes],
  ['packages/engine/dist/bitmapfont.js', bitmapfontValues, []],
  ['packages/engine/dist/bitmapfont.d.ts', bitmapfontValues, bitmapfontTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, values) || !mouseSame(surface.types, types))
    throw new Error('Bitmapfont: exact entry exports mismatch: ' + file);
}
if (!mouseSame(Object.keys(await import('@egret/engine/bitmapfont')), bitmapfontValues))
  throw new Error('Bitmapfont: optional runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...bitmapfontTypes, ...bitmapfontValues])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Bitmapfont: leaked to default/other entry: ' + label + '/' + name);
}
const bitmapfontImports = {
  'src/bitmapfont.ts': ['./text/bitmapFontParse.js', './text/bitmapText.js', './text/bitmapFontTypes.js'],
  'dist/bitmapfont.js': ['./text/bitmapFontParse.js', './text/bitmapText.js'],
  'dist/bitmapfont.d.ts': ['./text/bitmapFontParse.js', './text/bitmapText.js', './text/bitmapFontTypes.js'],
  'src/text/bitmapFontParse.ts': ['@egret/runtime', './bitmapFontTypes.js'],
  'dist/text/bitmapFontParse.js': ['@egret/runtime'],
  'dist/text/bitmapFontParse.d.ts': ['./bitmapFontTypes.js'],
  'src/text/bitmapText.ts': [
    '@egret/contracts',
    '@egret/runtime',
    '@egret/runtime',
    '@egret/contracts',
    './bitmapFontParse.js',
    './bitmapFontTypes.js'
  ],
  'dist/text/bitmapText.js': ['@egret/contracts', '@egret/runtime', '@egret/contracts', './bitmapFontParse.js'],
  'dist/text/bitmapText.d.ts': ['./bitmapFontTypes.js'],
  'src/text/bitmapFontTypes.ts': ['@egret/runtime'],
  'dist/text/bitmapFontTypes.js': [],
  'dist/text/bitmapFontTypes.d.ts': ['@egret/runtime']
};
for (const [file, expected] of Object.entries(bitmapfontImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Bitmapfont: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Bitmapfont: acquired automatic host work: ' + file);
}
const bitmapfontAllowed = {
  'src/text/bitmapFontParse.js': ['src/bitmapfont.ts', 'src/text/bitmapText.ts'],
  'dist/text/bitmapFontParse.js': ['dist/bitmapfont.js', 'dist/bitmapfont.d.ts', 'dist/text/bitmapText.js'],
  'src/text/bitmapText.js': ['src/bitmapfont.ts'],
  'dist/text/bitmapText.js': ['dist/bitmapfont.js', 'dist/bitmapfont.d.ts']
};
for (const file of [
  ...files(path.join(root, 'packages/engine/src')),
  ...files(path.join(root, 'packages/engine/web')),
  ...files(path.join(root, 'packages/engine/rendering')),
  ...files(path.join(root, 'packages/engine/dist'))
]) {
  if (!/\.(?:ts|js)$/.test(file)) continue;
  const relative = path.relative(path.join(root, 'packages/engine'), file).split(path.sep).join('/');
  for (const [, target] of uiGraphEdges(uiRead('packages/engine/' + relative)))
    if (target.startsWith('.')) {
      const resolved = path
        .relative(path.join(root, 'packages/engine'), path.resolve(path.dirname(file), target))
        .split(path.sep)
        .join('/');
      if (Object.hasOwn(bitmapfontAllowed, resolved) && !bitmapfontAllowed[resolved].includes(relative))
        throw new Error('Bitmapfont: implementation module imported outside its entry: ' + relative);
    }
}
