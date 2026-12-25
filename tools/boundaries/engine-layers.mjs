// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { assertAcyclic, files, layerImports, repositoryPath, root, sceneRead } from './common.mjs';
import { inspected } from './packages.mjs';
// Engine layers, checked last so that every named rule above refuses first. By relative path, the
// DOM-free core (src) imports only the core, the DOM-free rendering composite only itself, and the
// browser layer (web) itself and rendering; web reaches the core only through package entries. The
// emitted dist tree keeps the same layers. Modules load each other lazily only where listed, and the
// emitted static value imports form no cycle.
const engineRoot = path.join(root, 'packages/engine');
const engineLayerOf = relative => {
  const [top, next] = relative.split('/');
  if (top === 'dist') return next === 'web' ? 'dist/web' : next === 'rendering' ? 'dist/rendering' : 'dist/core';
  return { src: 'core', web: 'web', rendering: 'rendering' }[top];
};
const engineLayerTargets = {
  core: ['core'],
  web: ['web', 'rendering'],
  rendering: ['rendering'],
  'dist/core': ['dist/core'],
  'dist/web': ['dist/web', 'dist/rendering'],
  'dist/rendering': ['dist/rendering']
};
// Each lazily loaded module, by the file that loads it. Type-position import() in sources and
// declarations is listed too, because it names a module the same way.
const engineLazyImports = new Set([
  ...['web/game/BrowserGame.ts', 'dist/web/game/BrowserGame.js'].flatMap(file =>
    [
      '../webgpu.js',
      '../webgl2.js',
      '../hover.js',
      // The hover adapter's own module, which also gives up the suspension of the game's Host after a restoration.
      '../input/BrowserHoverInput.js',
      '../text.js',
      './browserGameParagraph.js',
      './browserGameGlyphFont.js'
    ].map(target => file + ' -> ' + target)
  ),
  'web/play/playView.ts -> ./playViewParagraph.js',
  'dist/web/play/playView.js -> ./playViewParagraph.js',
  // Both adapters use the same opt-in paragraph owner; a plain view remains cold.
  'src/ui/gameViewSession.ts -> ../paragraph.js',
  'dist/ui/gameViewSession.js -> ../paragraph.js',
  'dist/ui/gameViewSession.d.ts -> ../paragraph.js',
  'dist/ui/gameViewRuntime.d.ts -> ./gameView.js',
  'dist/web/play/playView.d.ts -> ../view.js',
  'dist/web/play/playView.d.ts -> @egret/engine/ui/view-session',
  'dist/web/play/playView.d.ts -> ./playDialogs.js',
  // The steps that transcode a KTX2 picture load when the kit, a game or a manifest meets the first one.
  'web/ktx2/ktx2Textures.ts -> ./BrowserKtx2.js',
  'dist/web/ktx2/ktx2Textures.js -> ./BrowserKtx2.js',
  // What reads, translates and explains the source of a custom shader loads with the first shader that needs it.
  ...['web/shader2d/shader2D.ts', 'dist/web/shader2d/shader2D.js'].flatMap(file =>
    [
      './shaderCompiler.js',
      '../../rendering/shader2d/shaderMsl2D.js',
      '../../rendering/shader2d/shaderDiagnosticText2D.js'
    ].map(target => file + ' -> ' + target)
  ),
  'dist/web/shader2d/shader2D.d.ts -> ./shaderCompiler.js',
  // The WebGL2 Host loads the programs and the templates of custom 2D shaders with the first one it is given.
  'web/webgl2/WebGL2Host.ts -> ./webgl2Shading.js',
  'dist/web/webgl2/WebGL2Host.js -> ./webgl2Shading.js',
  // The WebGPU Host loads the templates and the programs of custom 2D shaders with the first one it is given.
  'web/webgpu/WebGPUHost.ts -> ./webgpuShader2D.js',
  'dist/web/webgpu/WebGPUHost.js -> ./webgpuShader2D.js',
  // Only the snapshot factory in the opt-in display facade can ask for native readback.
  'web/display.ts -> ./shared/targetReadback2D.js',
  'dist/web/display.js -> ./shared/targetReadback2D.js',
  // Static baking is optional: importing the game or Play alone must not load geometric preparation.
  'web/shared/staticGraphicsTexture.ts -> ../../rendering/prepareSharedDraws2D.js',
  'dist/web/shared/staticGraphicsTexture.js -> ../../rendering/prepareSharedDraws2D.js',
  ...['web/world3d/app3D.ts', 'dist/web/world3d/app3D.js'].flatMap(file =>
    ['./WebGPURenderer3D.js', './WebGL2Renderer3D.js'].map(target => file + ' -> ' + target)
  ),
  ...['rendering/world3d/Mesh3D.ts', 'dist/rendering/world3d/Mesh3D.d.ts'].map(file => file + ' -> ./Camera3D.js'),
  ...['rendering/world3d/Object3D.ts', 'dist/rendering/world3d/Object3D.d.ts'].flatMap(file =>
    ['./Texture3D.js', './Material3D.js'].map(target => file + ' -> ' + target)
  ),
  'dist/core/displaySubtreeTicket.d.ts -> @egret/runtime'
]);
// The save store has a method named import; it is not a module load.
const engineImportMethods = new Set(['src/kit/saveStore.ts', 'dist/kit/saveStore.js', 'dist/kit/saveStore.d.ts']);
const engineValueGraph = new Map();
for (const area of ['src', 'web', 'rendering', 'dist']) {
  for (const file of files(path.join(engineRoot, area))) {
    if (!/\.(?:ts|js)$/.test(file)) continue;
    const relative = path.relative(engineRoot, file).split(path.sep).join('/'),
      repository = repositoryPath(file);
    const layer = engineLayerOf(relative),
      code = sceneRead(repository),
      imports = layerImports(code);
    const calls = (code.match(/(?<![.\w$])import\s*\(/g) ?? []).length;
    if (calls !== imports.filter(entry => entry.dynamic).length && !engineImportMethods.has(relative))
      throw new Error('Engine layers: non-literal dynamic import: ' + repository);
    const targets = [];
    for (const { dynamic, target } of imports) {
      if (dynamic && !engineLazyImports.has(relative + ' -> ' + target))
        throw new Error('Engine layers: lazy import outside the reviewed list: ' + repository + ' -> ' + target);
      // Bare specifiers are the package scan's: it admits each package entry and alias only in named files.
      if (!target.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), target);
      const reached = engineLayerOf(path.relative(engineRoot, resolved).split(path.sep).join('/'));
      if (!resolved.startsWith(engineRoot + path.sep) || !engineLayerTargets[layer].includes(reached))
        throw new Error('Engine layers: import leaves its layer: ' + repository + ' ' + target);
      if (!dynamic) targets.push(repositoryPath(resolved));
    }
    if (relative.startsWith('dist/') && relative.endsWith('.js')) engineValueGraph.set(repository, targets);
  }
}
assertAcyclic(engineValueGraph, 'Engine layers');
console.log(
  `Boundary check PASS: four private workspace packages, actual exports resolution, ${inspected} source/build/declaration files, DOM-free core and exact DOM-only web subtree without Node imports/globals.`
);
