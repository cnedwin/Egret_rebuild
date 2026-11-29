// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Tilemap: one DOM-free entry built on the runtime alone. It starts no timer or request, and no other entry has it.
const tilemapTypes = [
  'ObjectLayerData',
  'TileAnimationFrame',
  'TiledImportOptions',
  'TileInfo',
  'TileLayerData',
  'TileMap',
  'TileMapChunk',
  'TileMapData',
  'TileMapLayer',
  'TileMapLayerData',
  'TileMapObject',
  'TileMapOptions',
  'TileMapProperties',
  'TileMapPropertyValue',
  'TileSetData'
];
const tilemapValues = ['importTiledMap', 'TILE_FLIP_MASK', 'createTileMap'];
for (const [file, values, types] of [
  ['packages/engine/src/tilemap.ts', tilemapValues, tilemapTypes],
  ['packages/engine/dist/tilemap.js', tilemapValues, []],
  ['packages/engine/dist/tilemap.d.ts', tilemapValues, tilemapTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, values) || !mouseSame(surface.types, types))
    throw new Error('Tilemap: exact entry exports mismatch: ' + file);
}
if (!mouseSame(Object.keys(await import('@egret/engine/tilemap')), tilemapValues))
  throw new Error('Tilemap: optional runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...tilemapTypes, ...tilemapValues])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Tilemap: leaked to default/other entry: ' + label + '/' + name);
}
const tilemapImports = {
  'src/tilemap.ts': ['./tilemap/tiledImport.js', './tilemap/tileMapDraw.js', './tilemap/tilemapTypes.js'],
  'dist/tilemap.js': ['./tilemap/tiledImport.js', './tilemap/tileMapDraw.js'],
  'dist/tilemap.d.ts': ['./tilemap/tiledImport.js', './tilemap/tileMapDraw.js', './tilemap/tilemapTypes.js'],
  'src/tilemap/tiledImport.ts': ['@egret/runtime', './tilemapTypes.js'],
  'dist/tilemap/tiledImport.js': ['@egret/runtime'],
  'dist/tilemap/tiledImport.d.ts': ['./tilemapTypes.js'],
  'src/tilemap/tileMapDraw.ts': [
    '@egret/runtime',
    '@egret/runtime',
    '@egret/contracts',
    '@egret/contracts',
    './tiledImport.js',
    './tilemapTypes.js'
  ],
  'dist/tilemap/tileMapDraw.js': ['@egret/runtime', '@egret/contracts', './tiledImport.js'],
  'dist/tilemap/tileMapDraw.d.ts': ['./tilemapTypes.js'],
  'src/tilemap/tilemapTypes.ts': ['@egret/runtime', '@egret/contracts'],
  'dist/tilemap/tilemapTypes.js': [],
  'dist/tilemap/tilemapTypes.d.ts': ['@egret/runtime', '@egret/contracts']
};
for (const [file, expected] of Object.entries(tilemapImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Tilemap: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Tilemap: acquired automatic host work: ' + file);
}
const tilemapAllowed = {
  'src/tilemap/tiledImport.js': ['src/tilemap.ts', 'src/tilemap/tileMapDraw.ts'],
  'dist/tilemap/tiledImport.js': ['dist/tilemap.js', 'dist/tilemap.d.ts', 'dist/tilemap/tileMapDraw.js'],
  'src/tilemap/tileMapDraw.js': ['src/tilemap.ts'],
  'dist/tilemap/tileMapDraw.js': ['dist/tilemap.js', 'dist/tilemap.d.ts']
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
      if (Object.hasOwn(tilemapAllowed, resolved) && !tilemapAllowed[resolved].includes(relative))
        throw new Error('Tilemap: implementation module imported outside its entry: ' + relative);
    }
}
