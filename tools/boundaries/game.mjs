// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Browser game: one optional browser entry. It uses the shared browser image decoder and loads a Host's entry
// only when that backend is chosen. No other entry has it.
const gameTypes = [
    'BrowserGame',
    'BrowserGameAtlasLabel',
    'BrowserGameBackend',
    'BrowserGameFit',
    'BrowserGameFrameUsage',
    'BrowserGameFrameTiming',
    'BrowserGameGlyphFont',
    'BrowserGameGlyphFontOptions',
    'BrowserGameLabel',
    'BrowserGameLabelCreateOptions',
    'BrowserGameLabelOptions',
    'BrowserGameOptions',
    'BrowserGameParagraphLabel',
    'BrowserGameParagraphLabelCreateOptions',
    'BrowserGameParagraphLabelOptions',
    'BrowserGameRenderMode',
    'BrowserGameStartupTiming',
    'BrowserGameWarning',
    'BrowserStatsPanel',
    'BrowserStatsPanelOptions',
    'BrowserStatsSample',
    'BrowserStatsSnapshot',
    'StaticGraphicsTextureOptions'
  ],
  gameValues = ['createBrowserGame', 'createBrowserStatsPanel'];
for (const [file, types] of [
  ['packages/engine/web/game.ts', gameTypes],
  ['packages/engine/dist/web/game.js', []],
  ['packages/engine/dist/web/game.d.ts', gameTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, gameValues) || !mouseSame(surface.types, types))
    throw new Error('Browser game: exact browser entry exports mismatch: ' + file);
}
if (!mouseSame(Object.keys(await import('@egret/engine/web/game')), gameValues))
  throw new Error('Browser game: optional browser values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...gameTypes, ...gameValues])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Browser game: leaked to default/other entry: ' + label + '/' + name);
}
const gameEntries = [
  './browserTextWork.js',
  './browserGameLabels.js',
  './browserGameParagraph.js',
  './browserGameGlyphFont.js',
  './browserStaticLayers.js',
  './loop.js',
  './pointer.js',
  './keyboard.js',
  './hover.js',
  './BrowserGameTextures.js',
  './browserGameScreen.js',
  './browserGameFrameUsage.js',
  './text.js',
  './BrowserStatsPanel.js',
  './screen.js',
  './webgpu.js',
  './webgl2.js',
  '@egret/runtime',
  '@egret/engine',
  '@egret/engine/text'
];
const gameImports = {
  'web/game.ts': [
    './BrowserGame.js',
    './BrowserStatsPanel.js',
    './browserGameParagraph.js',
    './browserGameGlyphFont.js',
    './staticGraphicsTexture.js'
  ],
  'dist/web/game.js': ['./BrowserGame.js', './BrowserStatsPanel.js'],
  'dist/web/game.d.ts': [
    './BrowserGame.js',
    './BrowserStatsPanel.js',
    './browserGameParagraph.js',
    './browserGameGlyphFont.js',
    './staticGraphicsTexture.js'
  ],
  'web/BrowserGame.ts': [...gameEntries, './staticGraphicsTexture.js'],
  'dist/web/BrowserGame.js': gameEntries,
  'dist/web/BrowserGame.d.ts': [
    './staticGraphicsTexture.js',
    './browserTextWork.js',
    './browserGameLabels.js',
    './browserGameFrameUsage.js',
    './browserGameParagraph.js',
    './browserGameGlyphFont.js',
    './browserStaticLayers.js',
    './loop.js',
    './pointer.js',
    './keyboard.js',
    './hover.js',
    './BrowserStatsPanel.js',
    './screen.js',
    './webgl2.js',
    '@egret/engine',
    '@egret/engine/text'
  ],
  // The labels of a game: the text entry's fields, and the types of the two optional text paths the game loads.
  'web/browserGameLabels.ts': [
    '@egret/runtime',
    '@egret/engine',
    '@egret/engine/text',
    './browserTextWork.js',
    './browserGameParagraph.js',
    './browserGameGlyphFont.js'
  ],
  'dist/web/browserGameLabels.js': ['@egret/runtime', '@egret/engine', '@egret/engine/text'],
  'dist/web/browserGameLabels.d.ts': [
    '@egret/engine',
    '@egret/engine/text',
    './browserTextWork.js',
    './browserGameParagraph.js',
    './browserGameGlyphFont.js'
  ],
  'web/browserGameParagraph.ts': [
    './browserTextWork.js',
    '@egret/engine/paragraph',
    '@egret/engine',
    '@egret/runtime',
    './CanvasParagraphProvider.js',
    './browserGameFamilies.js'
  ],
  'dist/web/browserGameParagraph.js': [
    '@egret/engine/paragraph',
    '@egret/runtime',
    './CanvasParagraphProvider.js',
    './browserGameFamilies.js'
  ],
  'dist/web/browserGameParagraph.d.ts': [
    './browserTextWork.js',
    '@egret/engine/paragraph',
    '@egret/engine',
    '@egret/runtime'
  ],
  'web/browserGameGlyphFont.ts': ['@egret/engine/bitmapfont', '@egret/runtime', './browserGameFamilies.js'],
  'dist/web/browserGameGlyphFont.js': ['@egret/engine/bitmapfont', '@egret/runtime', './browserGameFamilies.js'],
  'dist/web/browserGameGlyphFont.d.ts': ['@egret/engine/bitmapfont', '@egret/runtime'],
  'web/browserGameFamilies.ts': ['@egret/runtime'],
  'dist/web/browserGameFamilies.js': ['@egret/runtime'],
  'dist/web/browserGameFamilies.d.ts': [],
  // The game's textures: images it loads, decoded by their bytes, and pixels painted in code.
  'web/BrowserGameTextures.ts': [
    '@egret/runtime',
    '@egret/engine',
    './image.js',
    './BrowserImageTextures.js',
    './GameImageAdmission.js',
    './staticGraphicsTexture.js',
    '#egret-textured-frame-state'
  ],
  'dist/web/BrowserGameTextures.js': [
    '@egret/runtime',
    '@egret/engine',
    './image.js',
    './BrowserImageTextures.js',
    './GameImageAdmission.js',
    './staticGraphicsTexture.js',
    '#egret-textured-frame-state'
  ],
  'dist/web/BrowserGameTextures.d.ts': ['@egret/engine', './staticGraphicsTexture.js'],
  // How the game's canvas fills its element; it reads only the screen plan's types.
  'web/browserGameScreen.ts': ['./screen.js'],
  'dist/web/browserGameScreen.js': [],
  'dist/web/browserGameScreen.d.ts': ['./screen.js'],
  // What the game's frames hold of a frame's images, and its two frame warnings; it reads only a frame's type.
  'web/browserGameFrameUsage.ts': ['@egret/engine'],
  'dist/web/browserGameFrameUsage.js': [],
  'dist/web/browserGameFrameUsage.d.ts': ['@egret/engine'],
  'web/GameImageAdmission.ts': ['@egret/contracts', '@egret/runtime'],
  'dist/web/GameImageAdmission.js': ['@egret/runtime'],
  'dist/web/GameImageAdmission.d.ts': ['@egret/contracts'],
  'web/browserStaticLayers.ts': ['@egret/runtime', '@egret/contracts'],
  'dist/web/browserStaticLayers.js': ['@egret/runtime'],
  'dist/web/browserStaticLayers.d.ts': ['@egret/contracts'],
  'web/BrowserStatsPanel.ts': ['@egret/runtime', '@egret/engine'],
  'dist/web/BrowserStatsPanel.js': ['@egret/runtime'],
  'dist/web/BrowserStatsPanel.d.ts': ['@egret/engine']
};
for (const [file, expected] of Object.entries(gameImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = [...new Set(uiGraphEdges(body).map(([, target]) => target))];
  if (!mouseSame(observed, expected)) throw new Error('Browser game: exact graph mismatch: ' + file);
  // The panel and the game start no timer, worker or stored state of their own. The game asks the page for an image only
  // when `loadTexture` is called; the panel makes no request at all.
  let automatic = body;
  // This private adapter delegates the Host's already-owned cancellation timer.
  // The exact forwarding body is the only timer spelling admitted here.
  if (file === 'web/browserStaticLayers.ts' || file === 'dist/web/browserStaticLayers.js') {
    const forwarding = file.endsWith('.ts')
      ? /setTimeout\(callback: \(\) => void, delayMs: number\)\s*\{\s*return host\.setTimeout\(callback, delayMs\);\s*\}/g
      : /setTimeout\(callback, delayMs\)\s*\{\s*return host\.setTimeout\(callback, delayMs\);\s*\}/g;
    if ([...body.matchAll(forwarding)].length !== 1)
      throw new Error('Browser game: layer adapter timer delegation changed: ' + file);
    automatic = body.replace(forwarding, '');
  }
  if (
    new RegExp(
      '\\b(?:setTimeout|setInterval|Worker|XMLHttpRequest|localStorage' +
        (file.includes('BrowserGame') ? '' : '|fetch') +
        ')\\b'
    ).test(automatic)
  )
    throw new Error('Browser game: acquired automatic host work: ' + file);
}
// The opt-in text budget owns only its browser frame/task scheduling and cancellation.
const textWorkImports = {
  'web/browserTextWork.ts': ['@egret/contracts', '@egret/runtime'],
  'dist/web/browserTextWork.js': ['@egret/runtime'],
  'dist/web/browserTextWork.d.ts': ['@egret/contracts']
};
for (const [file, expected] of Object.entries(textWorkImports)) {
  const body = uiRead('packages/engine/' + file);
  if (!mouseSame([...new Set(uiGraphEdges(body).map(([, target]) => target))], expected))
    throw new Error('Browser game: text work graph mismatch: ' + file);
  if (/\b(?:Worker|XMLHttpRequest|localStorage|fetch|setInterval)\b/.test(body))
    throw new Error('Browser game: text work acquired unrelated host I/O: ' + file);
}
// The explicit Graphics bake is called by the game's texture owner. One cooperative bounded yield is not a second frame loop.
const staticGraphicsEdges = [
  '@egret/contracts',
  '@egret/runtime',
  '../rendering/prepareSharedDraws2D.js',
  '../rendering/sharedColor2D.js'
];
for (const [file, expected] of [
  ['web/staticGraphicsTexture.ts', staticGraphicsEdges],
  ['dist/web/staticGraphicsTexture.js', staticGraphicsEdges],
  ['dist/web/staticGraphicsTexture.d.ts', ['@egret/contracts']]
]) {
  const code = uiRead('packages/engine/' + file);
  if (!mouseSame([...new Set(uiGraphEdges(code).map(([, target]) => target))], expected))
    throw new Error('Browser game: static Graphics graph mismatch: ' + file);
  const yields = [...code.matchAll(/\bsetTimeout\s*\(\s*resolve\s*,\s*0\s*\)/g)];
  if (
    yields.length !== (file.endsWith('.d.ts') ? 0 : 1) ||
    /\b(?:setTimeout|setInterval|Worker|XMLHttpRequest|localStorage|fetch|requestAnimationFrame)\b/.test(
      code.replace(/\bsetTimeout\s*\(\s*resolve\s*,\s*0\s*\)/g, '')
    )
  )
    throw new Error('Browser game: static Graphics acquired unrelated host work: ' + file);
}
const gameAllowed = {
  'web/browserTextWork.js': [
    'web/BrowserGame.ts',
    'web/browserGameLabels.ts',
    'web/CanvasTextRasterProvider.ts',
    'web/CanvasParagraphProvider.ts',
    'web/browserGameParagraph.ts'
  ],
  'dist/web/browserTextWork.js': [
    'dist/web/BrowserGame.js',
    'dist/web/BrowserGame.d.ts',
    'dist/web/browserGameLabels.d.ts',
    'dist/web/CanvasTextRasterProvider.d.ts',
    'dist/web/CanvasParagraphProvider.d.ts',
    'dist/web/browserGameParagraph.d.ts'
  ],
  'web/browserGameParagraph.js': ['web/BrowserGame.ts', 'web/browserGameLabels.ts', 'web/game.ts'],
  'dist/web/browserGameParagraph.js': [
    'dist/web/BrowserGame.js',
    'dist/web/BrowserGame.d.ts',
    'dist/web/browserGameLabels.d.ts',
    'dist/web/game.d.ts'
  ],
  'web/browserGameGlyphFont.js': ['web/BrowserGame.ts', 'web/browserGameLabels.ts', 'web/game.ts'],
  'dist/web/browserGameGlyphFont.js': [
    'dist/web/BrowserGame.js',
    'dist/web/BrowserGame.d.ts',
    'dist/web/browserGameLabels.d.ts',
    'dist/web/game.d.ts'
  ],
  'web/browserGameLabels.js': ['web/BrowserGame.ts'],
  'dist/web/browserGameLabels.js': ['dist/web/BrowserGame.js', 'dist/web/BrowserGame.d.ts'],
  'web/browserGameFamilies.js': ['web/browserGameParagraph.ts', 'web/browserGameGlyphFont.ts'],
  'dist/web/browserGameFamilies.js': ['dist/web/browserGameParagraph.js', 'dist/web/browserGameGlyphFont.js'],
  'web/GameImageAdmission.js': ['web/BrowserGameTextures.ts'],
  'dist/web/GameImageAdmission.js': ['dist/web/BrowserGameTextures.js'],
  'web/BrowserGameTextures.js': ['web/BrowserGame.ts'],
  'dist/web/BrowserGameTextures.js': ['dist/web/BrowserGame.js'],
  'web/staticGraphicsTexture.js': ['web/game.ts', 'web/BrowserGame.ts', 'web/BrowserGameTextures.ts'],
  'dist/web/staticGraphicsTexture.js': [
    'dist/web/game.d.ts',
    'dist/web/BrowserGame.d.ts',
    'dist/web/BrowserGameTextures.js',
    'dist/web/BrowserGameTextures.d.ts'
  ],
  'web/browserGameScreen.js': ['web/BrowserGame.ts'],
  'dist/web/browserGameScreen.js': ['dist/web/BrowserGame.js'],
  'web/browserGameFrameUsage.js': ['web/BrowserGame.ts'],
  'dist/web/browserGameFrameUsage.js': ['dist/web/BrowserGame.js', 'dist/web/BrowserGame.d.ts'],
  'web/browserStaticLayers.js': ['web/BrowserGame.ts'],
  'dist/web/browserStaticLayers.js': ['dist/web/BrowserGame.js', 'dist/web/BrowserGame.d.ts'],
  'web/BrowserGame.js': ['web/game.ts'],
  'dist/web/BrowserGame.js': ['dist/web/game.js', 'dist/web/game.d.ts'],
  'web/BrowserStatsPanel.js': ['web/game.ts', 'web/BrowserGame.ts'],
  'dist/web/BrowserStatsPanel.js': [
    'dist/web/game.js',
    'dist/web/game.d.ts',
    'dist/web/BrowserGame.js',
    'dist/web/BrowserGame.d.ts'
  ]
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
      if (Object.hasOwn(gameAllowed, resolved) && !gameAllowed[resolved].includes(relative))
        throw new Error('Browser game: implementation module imported outside its entry: ' + relative);
    }
}
