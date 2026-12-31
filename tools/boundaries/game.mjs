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
    'MemoryPressureLevel',
    'SharedTextureStatus',
    'StaticGraphicsTextureOptions'
  ],
  gameValues = ['createBrowserGame', 'createBrowserStatsPanel', 'reportMemoryPressure'];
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
  '../text/browserTextWork.js',
  './browserGameLabels.js',
  './browserGameParagraph.js',
  './browserGameGlyphFont.js',
  '../shared/webgpuLimits.js',
  '../shared/browserStaticLayers.js',
  '../loop.js',
  '../pointer.js',
  // After a restored context the game gives up the suspension its Host holds on each input, through the adapters.
  '../input/BrowserPointerInput.js',
  '../input/BrowserHoverInput.js',
  '../hover.js',
  '../keyboard.js',
  './BrowserGameTextures.js',
  './browserGameScreen.js',
  './browserGameDensity.js',
  './browserGameFrameUsage.js',
  '../text.js',
  './BrowserStatsPanel.js',
  '../screen.js',
  '../webgpu.js',
  '../webgl2.js',
  // The game measures what it pads with the budgets of what one frame draws.
  '../internal/stageQueries.js',
  // The check of the game's ktx2 option.
  '../ktx2/ktx2Textures.js',
  // Where a point of the page is on a canvas shown a quarter turned.
  '../shared/canvasTurn.js',
  '@egret/runtime',
  '@egret/engine',
  '@egret/engine/text'
];
const gameImports = {
  'web/game.ts': [
    './game/BrowserGame.js',
    './game/BrowserStatsPanel.js',
    './game/browserGameParagraph.js',
    './game/browserGameGlyphFont.js',
    './shared/memoryPressure.js',
    './shared/sharedDeviceSession.js',
    './shared/staticGraphicsTexture.js'
  ],
  'dist/web/game.js': ['./game/BrowserGame.js', './game/BrowserStatsPanel.js', './shared/memoryPressure.js'],
  'dist/web/game.d.ts': [
    './game/BrowserGame.js',
    './game/BrowserStatsPanel.js',
    './game/browserGameParagraph.js',
    './game/browserGameGlyphFont.js',
    './shared/memoryPressure.js',
    './shared/sharedDeviceSession.js',
    './shared/staticGraphicsTexture.js'
  ],
  'web/game/BrowserGame.ts': [
    ...gameEntries,
    '../shared/sharedDeviceSession.js',
    '../shared/staticGraphicsTexture.js',
    '../ktx2/BrowserKtx2.js'
  ],
  'dist/web/game/BrowserGame.js': gameEntries,
  'dist/web/game/BrowserGame.d.ts': [
    '../shared/sharedDeviceSession.js',
    '../shared/staticGraphicsTexture.js',
    '../text/browserTextWork.js',
    './browserGameLabels.js',
    './browserGameFrameUsage.js',
    './browserGameParagraph.js',
    './browserGameGlyphFont.js',
    '../shared/browserStaticLayers.js',
    '../loop.js',
    '../pointer.js',
    '../keyboard.js',
    '../hover.js',
    './BrowserStatsPanel.js',
    '../screen.js',
    '../webgl2.js',
    '../ktx2/BrowserKtx2.js',
    '@egret/engine',
    '@egret/engine/text'
  ],
  // The labels of a game: the text entry's fields, and the types of the two optional text paths the game loads.
  'web/game/browserGameLabels.ts': [
    '@egret/runtime',
    '@egret/engine',
    '@egret/engine/text',
    '../text/browserTextWork.js',
    './browserGameDensity.js',
    './browserGameParagraph.js',
    './browserGameGlyphFont.js'
  ],
  'dist/web/game/browserGameLabels.js': [
    '@egret/runtime',
    '@egret/engine',
    '@egret/engine/text',
    './browserGameDensity.js'
  ],
  'dist/web/game/browserGameLabels.d.ts': [
    '@egret/engine',
    '@egret/engine/text',
    '../text/browserTextWork.js',
    './browserGameParagraph.js',
    './browserGameGlyphFont.js'
  ],
  'web/game/browserGameParagraph.ts': [
    '../text/browserTextWork.js',
    '@egret/engine/paragraph',
    '@egret/engine',
    '@egret/runtime',
    '../paragraph/CanvasParagraphProvider.js',
    './browserGameFamilies.js'
  ],
  'dist/web/game/browserGameParagraph.js': [
    '@egret/engine/paragraph',
    '@egret/runtime',
    '../paragraph/CanvasParagraphProvider.js',
    './browserGameFamilies.js'
  ],
  'dist/web/game/browserGameParagraph.d.ts': [
    '../text/browserTextWork.js',
    '@egret/engine/paragraph',
    '@egret/engine',
    '@egret/runtime'
  ],
  'web/game/browserGameGlyphFont.ts': ['@egret/engine/bitmapfont', '@egret/runtime', './browserGameFamilies.js'],
  'dist/web/game/browserGameGlyphFont.js': ['@egret/engine/bitmapfont', '@egret/runtime', './browserGameFamilies.js'],
  'dist/web/game/browserGameGlyphFont.d.ts': ['@egret/engine/bitmapfont', '@egret/runtime'],
  'web/game/browserGameFamilies.ts': ['@egret/runtime'],
  'dist/web/game/browserGameFamilies.js': ['@egret/runtime'],
  'dist/web/game/browserGameFamilies.d.ts': [],
  // The game's textures: images it loads, decoded by their bytes, and pixels painted in code. A KTX2 picture is known
  // by its bytes and transcoded through the KTX2 module, which loads the transcoding steps when the first one comes.
  'web/game/BrowserGameTextures.ts': [
    '@egret/runtime',
    '@egret/engine',
    '../image.js',
    '../resources/BrowserImageTextures.js',
    '../ktx2/ktx2Textures.js',
    './GameImageAdmission.js',
    '../shared/staticGraphicsTexture.js',
    '#egret-textured-frame-state'
  ],
  'dist/web/game/BrowserGameTextures.js': [
    '@egret/runtime',
    '@egret/engine',
    '../image.js',
    '../resources/BrowserImageTextures.js',
    '../ktx2/ktx2Textures.js',
    './GameImageAdmission.js',
    '../shared/staticGraphicsTexture.js',
    '#egret-textured-frame-state'
  ],
  'dist/web/game/BrowserGameTextures.d.ts': [
    '@egret/engine',
    '../shared/staticGraphicsTexture.js',
    '../ktx2/ktx2Textures.js'
  ],
  // How the game's canvas fills its element; it reads only the screen plan's types, and shows the canvas turned.
  'web/game/browserGameScreen.ts': ['../screen.js', '../shared/canvasTurn.js', './browserGameOrientation.js'],
  'dist/web/game/browserGameScreen.js': ['../shared/canvasTurn.js', './browserGameOrientation.js'],
  'dist/web/game/browserGameScreen.d.ts': ['../screen.js'],
  // Whether a game made for one orientation is shown turned; it asks the page, and holds the answer while text is typed.
  'web/game/browserGameOrientation.ts': ['../shared/canvasTurn.js', '../screen.js'],
  'dist/web/game/browserGameOrientation.js': ['../shared/canvasTurn.js'],
  'dist/web/game/browserGameOrientation.d.ts': ['../shared/canvasTurn.js', '../screen.js'],
  // How many pixels a unit of the stage has, on the canvas and in words; it plans the screen as the game will.
  'web/game/browserGameDensity.ts': ['../screen.js', './browserGameOrientation.js', './browserGameScreen.js'],
  'dist/web/game/browserGameDensity.js': ['../screen.js', './browserGameOrientation.js', './browserGameScreen.js'],
  'dist/web/game/browserGameDensity.d.ts': ['../screen.js'],
  // The quarter turn a canvas is shown with, and where the points of the page then are on its stage.
  'web/shared/webgpuLimits.ts': ['../../rendering/packSharedDraws2D.js'],
  'dist/web/shared/webgpuLimits.js': [],
  'dist/web/shared/webgpuLimits.d.ts': [],
  'web/shared/canvasTurn.ts': [],
  'dist/web/shared/canvasTurn.js': [],
  'dist/web/shared/canvasTurn.d.ts': [],
  // What the game's frames hold of a frame's images, and its frame warnings; it reads a frame's type and errors' codes.
  'web/game/browserGameFrameUsage.ts': ['@egret/runtime', '@egret/engine'],
  'dist/web/game/browserGameFrameUsage.js': ['@egret/runtime'],
  'dist/web/game/browserGameFrameUsage.d.ts': ['@egret/engine'],
  'web/game/GameImageAdmission.ts': ['@egret/contracts', '@egret/runtime'],
  'dist/web/game/GameImageAdmission.js': ['@egret/runtime'],
  'dist/web/game/GameImageAdmission.d.ts': ['@egret/contracts'],
  'web/shared/browserStaticLayers.ts': ['#egret-textured-frame-state', '@egret/runtime', '@egret/contracts'],
  'dist/web/shared/browserStaticLayers.js': ['#egret-textured-frame-state', '@egret/runtime'],
  'dist/web/shared/browserStaticLayers.d.ts': ['@egret/contracts'],
  'web/game/BrowserStatsPanel.ts': ['@egret/runtime', '@egret/engine', '../shared/canvasTurn.js'],
  'dist/web/game/BrowserStatsPanel.js': ['@egret/runtime', '../shared/canvasTurn.js'],
  'dist/web/game/BrowserStatsPanel.d.ts': ['@egret/engine']
};
for (const [file, expected] of Object.entries(gameImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = [...new Set(uiGraphEdges(body).map(([, target]) => target))];
  if (!mouseSame(observed, expected)) throw new Error('Browser game: exact graph mismatch: ' + file);
  // The panel and the game start no timer, worker or stored state of their own, but for the game's one bounded wait for
  // WebGPU below. The game asks the page for an image only when `loadTexture` is called; the panel makes no request.
  let automatic = body;
  // This private adapter delegates the Host's already-owned cancellation timer.
  // The exact forwarding body is the only timer spelling admitted here.
  if (file === 'web/shared/browserStaticLayers.ts' || file === 'dist/web/shared/browserStaticLayers.js') {
    const forwarding = file.endsWith('.ts')
      ? /setTimeout\(callback: \(\) => void, delayMs: number\)\s*\{\s*return host\.setTimeout\(callback, delayMs\);\s*\}/g
      : /setTimeout\(callback, delayMs\)\s*\{\s*return host\.setTimeout\(callback, delayMs\);\s*\}/g;
    if ([...body.matchAll(forwarding)].length !== 1)
      throw new Error('Browser game: layer adapter timer delegation changed: ' + file);
    automatic = body.replace(forwarding, '');
  }
  // With backend "auto" the game waits a bounded time for a WebGPU adapter and device before it draws with WebGL2, so
  // that a browser whose request never settles still starts. That one timer, cleared when the browser answers, is the
  // only one admitted in the game.
  if (file === 'web/game/BrowserGame.ts' || file === 'dist/web/game/BrowserGame.js') {
    const wait = /\btimer = setTimeout\(late, WEBGPU_WAIT_MS\);/g;
    if ([...body.matchAll(wait)].length !== 1) throw new Error('Browser game: bounded WebGPU wait changed: ' + file);
    automatic = body.replace(wait, '');
  }
  // A game with an orientation, on a phone that was turned while text is typed, is turned once the typing ends. A field
  // that is taken out of the page tells nobody, so the game looks again until then; that one timer, cleared when the game
  // ends, is the only one admitted here.
  if (file === 'web/game/browserGameOrientation.ts' || file === 'dist/web/game/browserGameOrientation.js') {
    const look = file.endsWith('.ts')
        ? /\bwaiting \?\?= view\.setTimeout!\(\(\) => \{\s*waiting = undefined;\s*if \(typed\(\)\) onceTyped\(\);\s*else decideAgain\(\);\s*\}, 250\);/g
        : /\bwaiting \?\?= view\.setTimeout\(\(\) => \{\s*waiting = undefined;\s*if \(typed\(\)\)\s*onceTyped\(\);\s*else\s*decideAgain\(\);\s*\}, 250\);/g,
      ending = file.endsWith('.ts')
        ? /if \(waiting !== undefined\) view\.clearTimeout!\(waiting\);/g
        : /if \(waiting !== undefined\)\s*view\.clearTimeout\(waiting\);/g;
    if ([...body.matchAll(look)].length !== 1 || [...body.matchAll(ending)].length !== 1)
      throw new Error('Browser game: the look for the end of typing changed: ' + file);
    automatic = body.replace(look, '');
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
  'web/text/browserTextWork.ts': ['@egret/contracts', '@egret/runtime'],
  'dist/web/text/browserTextWork.js': ['@egret/runtime'],
  'dist/web/text/browserTextWork.d.ts': ['@egret/contracts']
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
  '../../rendering/prepareSharedDraws2D.js',
  '../../rendering/sharedColor2D.js'
];
for (const [file, expected] of [
  ['web/shared/staticGraphicsTexture.ts', staticGraphicsEdges],
  ['dist/web/shared/staticGraphicsTexture.js', staticGraphicsEdges],
  ['dist/web/shared/staticGraphicsTexture.d.ts', ['@egret/contracts']]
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
  'web/text/browserTextWork.js': [
    'web/game/BrowserGame.ts',
    'web/game/browserGameLabels.ts',
    'web/text/CanvasTextRasterProvider.ts',
    'web/paragraph/CanvasParagraphProvider.ts',
    'web/game/browserGameParagraph.ts'
  ],
  'dist/web/text/browserTextWork.js': [
    'dist/web/game/BrowserGame.js',
    'dist/web/game/BrowserGame.d.ts',
    'dist/web/game/browserGameLabels.d.ts',
    'dist/web/text/CanvasTextRasterProvider.d.ts',
    'dist/web/paragraph/CanvasParagraphProvider.d.ts',
    'dist/web/game/browserGameParagraph.d.ts'
  ],
  'web/game/browserGameParagraph.js': ['web/game/BrowserGame.ts', 'web/game/browserGameLabels.ts', 'web/game.ts'],
  'dist/web/game/browserGameParagraph.js': [
    'dist/web/game/BrowserGame.js',
    'dist/web/game/BrowserGame.d.ts',
    'dist/web/game/browserGameLabels.d.ts',
    'dist/web/game.d.ts'
  ],
  'web/game/browserGameGlyphFont.js': ['web/game/BrowserGame.ts', 'web/game/browserGameLabels.ts', 'web/game.ts'],
  'dist/web/game/browserGameGlyphFont.js': [
    'dist/web/game/BrowserGame.js',
    'dist/web/game/BrowserGame.d.ts',
    'dist/web/game/browserGameLabels.d.ts',
    'dist/web/game.d.ts'
  ],
  'web/game/browserGameLabels.js': ['web/game/BrowserGame.ts'],
  'dist/web/game/browserGameLabels.js': ['dist/web/game/BrowserGame.js', 'dist/web/game/BrowserGame.d.ts'],
  'web/game/browserGameFamilies.js': ['web/game/browserGameParagraph.ts', 'web/game/browserGameGlyphFont.ts'],
  'dist/web/game/browserGameFamilies.js': [
    'dist/web/game/browserGameParagraph.js',
    'dist/web/game/browserGameGlyphFont.js'
  ],
  'web/game/GameImageAdmission.js': ['web/game/BrowserGameTextures.ts'],
  'dist/web/game/GameImageAdmission.js': ['dist/web/game/BrowserGameTextures.js'],
  'web/game/BrowserGameTextures.js': ['web/game/BrowserGame.ts'],
  'dist/web/game/BrowserGameTextures.js': ['dist/web/game/BrowserGame.js'],
  'web/shared/staticGraphicsTexture.js': ['web/game.ts', 'web/game/BrowserGame.ts', 'web/game/BrowserGameTextures.ts'],
  'dist/web/shared/staticGraphicsTexture.js': [
    'dist/web/game.d.ts',
    'dist/web/game/BrowserGame.d.ts',
    'dist/web/game/BrowserGameTextures.js',
    'dist/web/game/BrowserGameTextures.d.ts'
  ],
  'web/game/browserGameScreen.js': ['web/game/BrowserGame.ts', 'web/game/browserGameDensity.ts'],
  'dist/web/game/browserGameScreen.js': ['dist/web/game/BrowserGame.js', 'dist/web/game/browserGameDensity.js'],
  'web/game/browserGameOrientation.js': ['web/game/browserGameScreen.ts', 'web/game/browserGameDensity.ts'],
  'dist/web/game/browserGameOrientation.js': [
    'dist/web/game/browserGameScreen.js',
    'dist/web/game/browserGameDensity.js'
  ],
  // The frame, Play, the World3D overlay and callers that prepare pictures of words share the same density policy.
  'web/game/browserGameDensity.js': [
    'web/game/BrowserGame.ts',
    'web/game/browserGameLabels.ts',
    'web/play/BrowserPlay.ts',
    'web/play/playText.ts',
    'web/world3d/overlay3D.ts'
  ],
  'dist/web/game/browserGameDensity.js': [
    'dist/web/game/BrowserGame.js',
    'dist/web/game/browserGameLabels.js',
    'dist/web/play/BrowserPlay.js',
    'dist/web/play/playText.js',
    'dist/web/world3d/overlay3D.js'
  ],
  // Every module that measures the canvas, or lays an element over it, reads how it is shown here.
  'web/shared/canvasTurn.js': [
    'web/game/BrowserGame.ts',
    'web/game/BrowserStatsPanel.ts',
    'web/game/browserGameOrientation.ts',
    'web/game/browserGameScreen.ts',
    'web/input/BrowserHoverInput.ts',
    'web/input/BrowserInputActions.ts',
    'web/input/BrowserPointerInput.ts',
    'web/input/MouseInput.ts',
    'web/platform/BrowserSemantics.ts',
    'web/play/BrowserPlay.ts',
    'web/text/BrowserTextEditor.ts',
    'web/text/BrowserTextInput.ts'
  ],
  'dist/web/shared/canvasTurn.js': [
    'dist/web/game/BrowserGame.js',
    'dist/web/game/BrowserStatsPanel.js',
    'dist/web/game/browserGameOrientation.js',
    'dist/web/game/browserGameOrientation.d.ts',
    'dist/web/game/browserGameScreen.js',
    'dist/web/input/BrowserHoverInput.js',
    'dist/web/input/BrowserInputActions.js',
    'dist/web/input/BrowserPointerInput.js',
    'dist/web/input/MouseInput.js',
    'dist/web/platform/BrowserSemantics.js',
    'dist/web/play/BrowserPlay.js',
    'dist/web/text/BrowserTextEditor.js',
    'dist/web/text/BrowserTextInput.js'
  ],
  'web/game/browserGameFrameUsage.js': ['web/game/BrowserGame.ts'],
  'dist/web/game/browserGameFrameUsage.js': ['dist/web/game/BrowserGame.js', 'dist/web/game/BrowserGame.d.ts'],
  'web/shared/webgpuLimits.js': ['web/game/BrowserGame.ts', 'web/webgpu/WebGPUHost.ts'],
  'dist/web/shared/webgpuLimits.js': ['dist/web/game/BrowserGame.js', 'dist/web/webgpu/WebGPUHost.js'],
  'web/shared/browserStaticLayers.js': ['web/game/BrowserGame.ts'],
  'dist/web/shared/browserStaticLayers.js': ['dist/web/game/BrowserGame.js', 'dist/web/game/BrowserGame.d.ts'],
  'web/game/BrowserGame.js': ['web/game.ts'],
  'dist/web/game/BrowserGame.js': ['dist/web/game.js', 'dist/web/game.d.ts'],
  'web/game/BrowserStatsPanel.js': ['web/game.ts', 'web/game/BrowserGame.ts'],
  'dist/web/game/BrowserStatsPanel.js': [
    'dist/web/game.js',
    'dist/web/game.d.ts',
    'dist/web/game/BrowserGame.js',
    'dist/web/game/BrowserGame.d.ts'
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
