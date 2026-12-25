// SPDX-License-Identifier: Apache-2.0
// The four workspace packages: their dependency direction, the exports each package.json maps, their external
// dependencies and a DOM- and Node-free core. Every source, build and declaration file is read here.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { files, root } from './common.mjs';
import {
  m15ClauseKey,
  m15DeepClauses,
  m32ParagraphDeepClauses,
  nativeEditingDeepClauses,
  skinEntries
} from './named-imports.mjs';

const expected = {
  contracts: [],
  runtime: ['@egret/contracts'],
  engine: ['@egret/contracts', '@egret/runtime'],
  project: ['@egret/contracts']
};
// The one list of the public entries of the runtime and engine packages is entry-points.json: each maps to
// ./dist/<file>.d.ts and ./dist/<file>.js. A new entry is one line there and its mapping in package.json; an
// entry in package.json that is not there is refused. The boundary tests build their synthetic packages from it.
const ENTRY_POINTS = JSON.parse(readFileSync(new URL('./entry-points.json', import.meta.url), 'utf8'));
const entryMappings = name =>
  Object.fromEntries(
    Object.entries(ENTRY_POINTS[name]).map(([entry, file]) => [
      entry,
      { types: `./dist/${file}.d.ts`, import: `./dist/${file}.js` }
    ])
  );
// External root imports are audited separately from the internal workspace DAG/references.
const external = { engine: { 'robust-predicates': '3.0.3' }, project: { 'jsonc-parser': '3.3.1' } };
const projectValues = [
  'DEFAULT_PROJECT_LIMITS',
  'createProjectStore',
  'openProjectHistory',
  'parseProjectSnapshot',
  'parseProjectTransaction',
  'serializeProjectSnapshot'
];
const projectTypes = [
  'ProjectId',
  'EntityId',
  'FileId',
  'TransactionId',
  'ProjectRevision',
  'Sha256',
  'JsonValue',
  'JsonObject',
  'ProjectVersionPins',
  'ProjectReference',
  'ProjectEntity',
  'ProjectFileRole',
  'ProjectFile',
  'ProjectSnapshot',
  'ProjectTransactionSource',
  'ProjectTransactionScope',
  'ProjectOperation',
  'ProjectEditTransaction',
  'ProjectRestoreTransaction',
  'ProjectTransaction',
  'ProjectHistory',
  'ProjectDiff',
  'ProjectDiagnosticCode',
  'ProjectDiagnostic',
  'ProjectValueResult',
  'ProjectTransactionReceipt',
  'ProjectCommitResult',
  'ProjectLimits',
  'ProjectStore'
];
let inspected = 0;
const forbidden = /\b(?:document|window|HTMLCanvasElement|GPUDevice|process|Buffer|require)\b|["']node:/;
for (const [name, allowed] of Object.entries(expected)) {
  const dir = path.join(root, 'packages', name);
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const dependencies = Object.keys(pkg.dependencies ?? {}).sort();
  const registryImports = {
    '#egret-textured-frame-state': {
      types: './dist/internal/texturedFrameState.d.ts',
      import: './dist/internal/texturedFrameState.js'
    },
    '#egret-mouse-input': { types: './dist/input/mouseInput.d.ts', import: './dist/input/mouseInput.js' },
    '#egret-manifest-resources': {
      types: './dist/assets/manifestResourceState.d.ts',
      import: './dist/assets/manifestResourceState.js'
    },
    '#egret-pointer-input': { types: './dist/input/pointerInput.d.ts', import: './dist/input/pointerInput.js' },
    '#egret-keyboard-input': { types: './dist/input/keyboardInput.d.ts', import: './dist/input/keyboardInput.js' },
    '#egret-text-editor': { types: './dist/ui/textEditor.d.ts', import: './dist/ui/textEditor.js' },
    '#egret-display': { types: './dist/display.d.ts', import: './dist/display.js' }
  };
  if (name === 'engine') {
    if (JSON.stringify(pkg.imports) !== JSON.stringify(registryImports))
      throw new Error('engine: private textured registry mapping mismatch');
  } else if (pkg.imports !== undefined) throw new Error(`${name}: unexpected private import mapping`);
  const externalAllowed = Object.hasOwn(external, name) ? external[name] : {};
  const internalDependencies = dependencies.filter(dependency => !Object.hasOwn(externalAllowed, dependency));
  if (JSON.stringify(internalDependencies) !== JSON.stringify(allowed))
    throw new Error(`${name}: dependency DAG mismatch`);
  for (const [dependency, version] of Object.entries(externalAllowed))
    if (pkg.dependencies[dependency] !== version) throw new Error(`${name}: external exact pin mismatch`);
  if (!pkg.private || pkg.version !== '0.0.0' || pkg.type !== 'module')
    throw new Error(`${name}: private prototype metadata mismatch`);
  if (
    name === 'contracts' &&
    JSON.stringify(pkg.exports) !==
      JSON.stringify({
        '.': { types: './dist/index.d.ts', import: './dist/index.js' },
        './resources': { types: './dist/resources/index.d.ts', import: './dist/resources/index.js' }
      })
  )
    throw new Error('M15: contracts exact export mapping mismatch');
  if (
    name === 'project' &&
    JSON.stringify(pkg.exports) !==
      JSON.stringify({
        '.': { types: './dist/index.d.ts', import: './dist/index.js' },
        './spine': { types: './dist/spine/index.d.ts', import: './dist/spine/index.js' },
        './atlas': { types: './dist/atlas/index.d.ts', import: './dist/atlas/index.js' },
        './resources': { types: './dist/resources/index.d.ts', import: './dist/resources/index.js' }
      })
  )
    throw new Error('project: root export mapping mismatch');
  if (name === 'runtime' || name === 'engine') {
    const textExports = entryMappings(name);
    if (
      JSON.stringify(Object.keys(pkg.exports ?? {}).sort()) !== JSON.stringify(Object.keys(textExports).sort()) ||
      Object.entries(textExports).some(
        ([entry, mapping]) => JSON.stringify(pkg.exports[entry]) !== JSON.stringify(mapping)
      )
    )
      throw new Error(`${name}: text explicit export mapping mismatch`);
  }
  for (const dependency of dependencies) {
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '--eval', `await import(${JSON.stringify(dependency)});`],
      { cwd: dir, encoding: 'utf8' }
    );
    if (result.status !== 0) throw new Error(`${name}: ESM dependency resolution failed: ${result.stderr}`);
  }
  for (const file of [
    ...files(path.join(dir, 'src')),
    ...files(path.join(dir, 'dist')),
    ...(name === 'engine' ? [...files(path.join(dir, 'web')), ...files(path.join(dir, 'rendering'))] : [])
  ]) {
    if (!file.endsWith('.ts') && !file.endsWith('.js')) continue;
    const raw = readFileSync(file, 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const web =
      name === 'engine' &&
      (file.startsWith(path.join(dir, 'web') + path.sep) || file.startsWith(path.join(dir, 'dist', 'web') + path.sep));
    const rendering =
      name === 'engine' &&
      (file.startsWith(path.join(dir, 'rendering') + path.sep) ||
        file.startsWith(path.join(dir, 'dist', 'rendering') + path.sep));
    const projectFoundation =
      name === 'project' &&
      ['json-foundation.ts', 'json-foundation.js', 'json-foundation.d.ts'].includes(path.basename(file));
    // Raw triple-slash references are compiler dependencies, even though ordinary
    // comments are removed below. Project declarations must stay DOM/Node-free.
    if (
      name === 'project' &&
      (/\b(?:HTMLElement|HTMLCanvasElement|Document|Window|Navigator|NodeJS|GPUDevice)\b/.test(code) ||
        /\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw))
    )
      throw new Error(`${path.relative(root, file)}: host ambient dependency`);
    // WebGL resource kinds use the quoted spelling Buffer; it is not the Node
    // global. Only these twelve literals in nine named files have this exception.
    const glKindLiterals =
      name === 'engine'
        ? {
            'web/webgl2/webgl2Native.ts': 2,
            'dist/web/webgl2/webgl2Native.js': 1,
            'dist/web/webgl2/webgl2Native.d.ts': 1,
            'web/webgl2/WebGL2Host.ts': 2,
            'dist/web/webgl2/WebGL2Host.js': 2,
            'web/webgl2/webgl2Shading.ts': 1,
            'dist/web/webgl2/webgl2Shading.js': 1,
            'web/shared/targetReadback2D.ts': 1,
            'dist/web/shared/targetReadback2D.js': 1
          }[path.relative(dir, file).split(path.sep).join('/')]
        : undefined;
    let ambientCode = code;
    if (glKindLiterals !== undefined) {
      if ((code.match(/(['"])Buffer\1/g) ?? []).length !== glKindLiterals)
        throw new Error('M14: exact native Buffer kind literal count mismatch: ' + path.relative(root, file));
      ambientCode = code.replace(/(['"])Buffer\1/g, '""');
    }
    if ((web ? /\b(?:process|Buffer|require)\b|["']node:/ : forbidden).test(ambientCode))
      throw new Error(path.relative(root, file) + ': host ambient dependency');
    const packageRelative = path.relative(dir, file).split(path.sep).join('/');
    // Consume complete ordinary quoted strings before recognizing import clauses.
    // This bounded lexical scan retains the existing import policies and reasons.
    for (const match of code.matchAll(
      /"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'|\b(?:from\s*|import\s*\(\s*|import\s*)["']([^"']+)["']/g
    )) {
      const imported = match[1];
      if (!imported) continue;
      if (imported.startsWith('.')) {
        if (!path.resolve(path.dirname(file), imported).startsWith(`${dir}${path.sep}`))
          throw new Error(`${file}: crosses package by relative path`);
        if (name === 'engine') {
          const target = path
            .relative(dir, path.resolve(path.dirname(file), imported))
            .split(path.sep)
            .join('/');
          const relative = path.relative(dir, file).split(path.sep).join('/');
          const providerTarget = [
            'web/text/CanvasTextRasterProvider.js',
            'dist/web/text/CanvasTextRasterProvider.js'
          ].includes(target);
          const providerBarrel = ['web/text.ts', 'dist/web/text.js', 'dist/web/text.d.ts'].includes(relative);
          // The browser game entry loads the barrel itself, and only when a label is first asked for.
          const gameLabel =
            ['web/game/BrowserGame.ts', 'dist/web/game/BrowserGame.js'].includes(relative) &&
            new RegExp('import\\(\\s*[\'"]\\.\\./text\\.js[\'"]\\s*\\)').test(code) &&
            !new RegExp('from\\s*[\'"]\\.\\./text\\.js[\'"]').test(code);
          if (
            (providerTarget && !providerBarrel) ||
            (['web/text.js', 'dist/web/text.js'].includes(target) && !gameLabel)
          )
            throw new Error(`${file}: Canvas text opt-in module imported outside its barrel`);
          const paragraphProviderTarget = [
            'web/paragraph/CanvasKitParagraphProvider.js',
            'dist/web/paragraph/CanvasKitParagraphProvider.js'
          ].includes(target);
          // The provider choice creates either provider, and is itself forwarded by the barrel alone.
          if (
            paragraphProviderTarget &&
            ![
              'web/paragraph.ts',
              'dist/web/paragraph.js',
              'dist/web/paragraph.d.ts',
              'web/paragraph/CanvasKitFontSetProvider.ts',
              'dist/web/paragraph/CanvasKitFontSetProvider.js',
              'dist/web/paragraph/CanvasKitFontSetProvider.d.ts',
              'web/paragraph/ParagraphProviderChoice.ts',
              'dist/web/paragraph/ParagraphProviderChoice.js',
              'dist/web/paragraph/ParagraphProviderChoice.d.ts'
            ].includes(relative)
          )
            throw new Error(`${file}: paragraph provider imported outside its optional barrel`);
        }
      } else if (
        name === 'engine' &&
        /^(?:dist\/)?web\/skin\//.test(packageRelative) &&
        skinEntries.includes(imported)
      ) {
        // Interfaces that wear skins are built on public entries alone. ./skin.mjs holds them to it.
      } else if (
        [
          '@egret/contracts/resources',
          '#egret-manifest-resources',
          '@egret/runtime/ui',
          '@egret/engine/resources',
          '@egret/engine',
          '@egret/runtime/ui/editing',
          '@egret/engine/ui/editing',
          '@egret/engine/ui',
          '@egret/engine/web/keyboard',
          '@egret/engine/web/text-input'
        ].includes(imported)
      ) {
        const relative = path.relative(root, file).split(path.sep).join('/');
        const clause = code.slice(0, match.index).match(/\b(import|export)(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const row = clause && {
          operation: clause[1],
          kind: clause[2] ? 'type' : 'value',
          members: clause[3]
            .split(',')
            .map(member => member.trim().replace(/\s+/g, ' '))
            .filter(Boolean),
          target: imported
        };
        if (!row || !(m15DeepClauses[relative] ?? []).some(expected => m15ClauseKey(expected) === m15ClauseKey(row)))
          throw new Error('M15: unapproved named resource dependency: ' + relative + '/' + imported);
      } else if (imported === '@egret/runtime/input') {
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'src/input/pointerInput.ts',
            'src/input/pointerInputTypes.ts',
            'dist/input/pointerInput.js',
            'dist/input/pointerInput.d.ts',
            'dist/input/pointerInputTypes.d.ts'
          ].includes(relative)
        )
          throw new Error('M3: pointer runtime import outside the named core modules: ' + relative);
      } else if (imported === '#egret-display') {
        if (
          name !== 'engine' ||
          !['web/display.ts', 'dist/web/display.js', 'dist/web/display.d.ts'].includes(packageRelative)
        )
          throw new Error('Display: core facade imported outside the optional entry: ' + packageRelative);
      } else if (imported === '#egret-text-editor') {
        const relative = path.relative(root, file).split(path.sep).join('/');
        const clause = code.slice(0, match.index).match(/\b(import|export)(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const row = clause && {
          operation: clause[1],
          kind: clause[2] ? 'type' : 'value',
          members: clause[3]
            .split(',')
            .map(member => member.trim().replace(/\s+/g, ' '))
            .filter(Boolean),
          target: imported
        };
        if (
          !row ||
          !(nativeEditingDeepClauses[relative] ?? []).some(expected => m15ClauseKey(expected) === m15ClauseKey(row))
        )
          throw new Error('M3.3: unapproved editor assembly clause: ' + relative);
      } else if (imported === '@egret/engine/ui/view' || imported === '@egret/engine/ui/view-session') {
        // Only the compatibility adapters consume the portable view entries.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        const stem = relative.replace(/^dist\//, '').replace(/(?:\.d\.ts|\.js|\.ts)$/, '');
        const approved = imported.endsWith('/view-session')
          ? ['web/play/playActivation', 'web/play/playView', 'web/play/playViewScroll', 'web/screen/screenClipGeometry']
          : ['web/view', 'web/play/viewParts'];
        if (name !== 'engine' || !approved.includes(stem))
          throw new Error('Game view: portable entry imported outside its named adapter: ' + relative);
      } else if (imported === '@egret/engine/input/hover') {
        // The browser adapter of hover and wheel is built on the public logical entry and on nothing private.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'web/input/BrowserHoverInput.ts',
            'dist/web/input/BrowserHoverInput.js',
            'dist/web/input/BrowserHoverInput.d.ts'
          ].includes(relative)
        )
          throw new Error('Hover: logical hover entry imported outside the named browser module: ' + relative);
      } else if (imported === '@egret/engine/kit') {
        // The browser half of the game kit is built on the public DOM-free kit entry and on nothing private.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'web/input/BrowserInputActions.ts',
            'dist/web/input/BrowserInputActions.js',
            'dist/web/input/BrowserInputActions.d.ts',
            'web/resources/BrowserAssetBundle.ts',
            'dist/web/resources/BrowserAssetBundle.js',
            'dist/web/resources/BrowserAssetBundle.d.ts',
            'web/platform/BrowserStorage.ts',
            'dist/web/platform/BrowserStorage.js',
            'dist/web/platform/BrowserStorage.d.ts',
            'web/play/BrowserPlay.ts',
            'dist/web/play/BrowserPlay.js',
            'dist/web/play/BrowserPlay.d.ts',
            'web/play/playAudio.ts',
            'dist/web/play/playAudio.js'
          ].includes(relative)
        )
          throw new Error('Game kit: DOM-free kit entry imported outside the named browser module: ' + relative);
      } else if (imported === '@egret/engine/input/gamepad') {
        // The browser adapter of the pads is built on the public logical entry and on nothing private.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'web/input/BrowserGamepadInput.ts',
            'dist/web/input/BrowserGamepadInput.js',
            'dist/web/input/BrowserGamepadInput.d.ts'
          ].includes(relative)
        )
          throw new Error('Gamepad: logical entry imported outside the named browser module: ' + relative);
      } else if (imported === '@egret/engine/video') {
        // The browser video is built on the public video entry and on nothing private.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'web/platform/BrowserVideo.ts',
            'dist/web/platform/BrowserVideo.js',
            'dist/web/platform/BrowserVideo.d.ts'
          ].includes(relative)
        )
          throw new Error('Video: video entry imported outside the named browser module: ' + relative);
      } else if (imported === '@egret/engine/audio') {
        // The Web Audio adapter is built on the public mixer entry and on nothing private.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'web/platform/BrowserAudio.ts',
            'dist/web/platform/BrowserAudio.js',
            'dist/web/platform/BrowserAudio.d.ts'
          ].includes(relative)
        )
          throw new Error('Audio: mixer entry imported outside the named browser module: ' + relative);
      } else if (imported === '@egret/engine/ui/semantics') {
        // The browser projection, and play with its views, read the public tree entry for its types only: a game
        // gives play its own tree, so no page of play needs the entry mapped.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'web/platform/BrowserSemantics.ts',
            'dist/web/platform/BrowserSemantics.d.ts',
            'web/play/BrowserPlay.ts',
            'dist/web/play/BrowserPlay.d.ts',
            'web/play/playView.ts',
            'dist/web/play/playView.d.ts',
            'web/play/playViewParts.ts',
            'dist/web/play/playViewParts.d.ts',
            'web/world3d/markers3D.ts',
            'dist/web/world3d/markers3D.d.ts'
          ].includes(relative)
        )
          throw new Error('Semantics: tree entry imported outside the named browser module: ' + relative);
      } else if (imported === '#egret-keyboard-input') {
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'web/keyboard.ts',
            'web/input/BrowserKeyboardInput.ts',
            'dist/web/keyboard.js',
            'dist/web/keyboard.d.ts',
            'dist/web/input/BrowserKeyboardInput.js',
            'dist/web/input/BrowserKeyboardInput.d.ts'
          ].includes(relative)
        )
          throw new Error('M3.3: keyboard assembly import outside the named browser modules: ' + relative);
      } else if (imported === '#egret-pointer-input') {
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'web/pointer.ts',
            'web/input/BrowserPointerInput.ts',
            'dist/web/pointer.js',
            'dist/web/pointer.d.ts',
            'dist/web/input/BrowserPointerInput.js',
            'dist/web/input/BrowserPointerInput.d.ts',
            'web/screen/screenControlGeometry.ts',
            'dist/web/screen/screenControlGeometry.js'
          ].includes(relative)
        )
          throw new Error('M3: pointer assembly import outside the named browser modules: ' + relative);
      } else if (imported === '#egret-mouse-input') {
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (
          name !== 'engine' ||
          ![
            'web/input.ts',
            'web/input/MouseInput.ts',
            'dist/web/input.js',
            'dist/web/input.d.ts',
            'dist/web/input/MouseInput.js',
            'dist/web/input/MouseInput.d.ts'
          ].includes(relative)
        )
          throw new Error('MI1: private mouse input alias imported outside exact browser ports: ' + relative);
      } else if (imported === '#egret-textured-frame-state') {
        // Hosts retain their existing frame-reader authority; only the named texture owner receives detached capture.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        const layerAdapter = {
          'web/shared/browserStaticLayers.ts': 'targetHosts',
          'dist/web/shared/browserStaticLayers.js': 'targetHosts',
          'web/shared/sharedLayerLedger2D.ts': 'targetSamples',
          'dist/web/shared/sharedLayerLedger2D.js': 'targetSamples'
        }[relative];
        const staticOwner = ['web/game/BrowserGameTextures.ts', 'dist/web/game/BrowserGameTextures.js'].includes(
          relative
        );
        if (
          name !== 'engine' ||
          (!staticOwner &&
            !layerAdapter &&
            ![
              'web/webgpu/WebGPUHost.ts',
              'web/webgl2/WebGL2Host.ts',
              'dist/web/webgpu/WebGPUHost.js',
              'dist/web/webgl2/WebGL2Host.js'
            ].includes(relative))
        )
          throw new Error(`${file}: private textured registry import outside approved adapters`);
        const clause = code.slice(0, match.index).match(/\b(import|export)(\s+type)?\s*\{([^{}]+)\}\s*$/);
        if (layerAdapter && (!clause || clause[1] !== 'import' || clause[2] || clause[3].trim() !== layerAdapter))
          throw new Error(`${file}: layer adapter can only access ${layerAdapter}`);
        if (
          staticOwner
            ? !clause ||
              clause[1] !== 'import' ||
              clause[2] ||
              clause[3]
                .split(',')
                .some(member => !['readDetachedGraphicsCapture', 'watchLoadedTextures'].includes(member.trim()))
            : /\b(?:registerDetachedGraphicsCapture|readDetachedGraphicsCapture|watchLoadedTextures|reportLoadedTexture)\b/.test(
                clause?.[3] ?? ''
              )
        )
          throw new Error(`${file}: private detached capture outside named reader`);
      } else if (imported === '@egret/runtime/paragraph' || imported === '@egret/engine/paragraph') {
        const relative = path.relative(root, file).split(path.sep).join('/');
        const clause = code.slice(0, match.index).match(/\b(import|export)(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const row = clause && {
          operation: clause[1],
          kind: clause[2] ? 'type' : 'value',
          members: clause[3]
            .split(',')
            .map(member => member.trim().replace(/\s+/g, ' '))
            .filter(Boolean),
          target: imported
        };
        const retainedTypeForward =
          imported === '@egret/runtime/paragraph' &&
          ['packages/engine/src/paragraph.ts', 'packages/engine/dist/paragraph.d.ts'].includes(relative) &&
          /\bexport\s+type\s*\*\s*$/.test(code.slice(0, match.index));
        if (
          !retainedTypeForward &&
          (!row ||
            !(m32ParagraphDeepClauses[relative] ?? []).some(expected => m15ClauseKey(expected) === m15ClauseKey(row)))
        )
          throw new Error('M3.2: unapproved paragraph protocol dependency: ' + relative + '/' + imported);
      } else if (imported === '@egret/engine/bitmapfont') {
        // The opt-in browser fixed-glyph builder uses the public bitmap font parser, not another renderer.
        const relative = path.relative(dir, file).split(path.sep).join('/');
        const clause = code.slice(0, match.index).match(/\bimport(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const member = clause?.[2].trim();
        if (
          name !== 'engine' ||
          !(clause?.[1]
            ? ['web/game/browserGameGlyphFont.ts', 'dist/web/game/browserGameGlyphFont.d.ts'].includes(relative) &&
              member === 'BitmapFont'
            : ['web/game/browserGameGlyphFont.ts', 'dist/web/game/browserGameGlyphFont.js'].includes(relative) &&
              member === 'parseBitmapFont')
        )
          throw new Error('Bitmapfont: browser glyph builder dependency outside its exact entry: ' + relative);
      } else if (imported === '@egret/runtime/text') {
        const relative = path.relative(dir, file).split(path.sep).join('/');
        if (name !== 'engine' || !['src/text.ts', 'dist/text.js', 'dist/text.d.ts'].includes(relative))
          throw new Error(`${file}: unapproved/deep package import ${imported}`);
      } else if (imported === '@egret/engine/text') {
        const relative = path.relative(dir, file).split(path.sep).join('/');
        // The public provider protocol is one exact erased dependency, not a
        // same-package value-import exception or permission for other adapters.
        const clause = code.slice(0, match.index).match(/\bimport\s+type\s*\{([^{}]+)\}\s*$/);
        const types = [
          'TextLineMetricsInput',
          'TextMeasureContext',
          'TextRasterContext',
          'TextRasterPlan',
          'TextRasterProvider',
          'TextRasterRequest'
        ];
        const names = clause?.[1]
          .split(',')
          .map(value => value.trim())
          .filter(Boolean);
        // The browser game entry makes labels with the text entry's two factories, and names three of its types: the
        // game opens the text cache, and its labels module makes the fields and passes a label's shadow on.
        const gameClause = code.slice(0, match.index).match(/\bimport(\s+type)?\s*\{([^{}]+)\}\s*$/);
        const gameNames = gameClause?.[2]
          .split(',')
          .map(value => value.trim())
          .filter(Boolean);
        const gameText =
          name === 'engine' &&
          [
            'web/game/BrowserGame.ts',
            'dist/web/game/BrowserGame.js',
            'dist/web/game/BrowserGame.d.ts',
            'web/game/browserGameLabels.ts',
            'dist/web/game/browserGameLabels.js',
            'dist/web/game/browserGameLabels.d.ts'
          ].includes(relative) &&
          gameNames !== undefined &&
          gameNames.length !== 0 &&
          gameNames.every(value =>
            (gameClause[1]
              ? ['TextField', 'TextRasterCache', 'TextShadow']
              : ['createTextField', 'createTextRasterCache']
            ).includes(value)
          ) &&
          new Set(gameNames).size === gameNames.length;
        if (
          !gameText &&
          (name !== 'engine' ||
            !['web/text/CanvasTextRasterProvider.ts', 'dist/web/text/CanvasTextRasterProvider.d.ts'].includes(
              relative
            ) ||
            !names?.length ||
            names.some(value => !types.includes(value)) ||
            new Set(names).size !== names.length)
        )
          throw new Error(`${file}: unapproved/deep package import ${imported}`);
      } else if (
        !allowed.includes(imported) &&
        !((rendering || projectFoundation) && Object.hasOwn(external, name) && Object.hasOwn(externalAllowed, imported))
      )
        throw new Error(`${file}: unapproved/deep package import ${imported}`);
    }
    inspected++;
  }
  const tsconfig = JSON.parse(readFileSync(path.join(dir, 'tsconfig.json'), 'utf8'));
  if (tsconfig.extends !== '../../tsconfig.base.json') throw new Error(`${name}: shared strict baseline missing`);
  const references = (tsconfig.references ?? []).map(entry => entry.path).sort();
  const expectedReferences = allowed.map(dependency => `../${dependency.slice('@egret/'.length)}`).sort();
  if (JSON.stringify(references) !== JSON.stringify(expectedReferences))
    throw new Error(`${name}: project references mismatch`);
  if (
    name === 'project' &&
    JSON.stringify(tsconfig.compilerOptions) !== JSON.stringify({ rootDir: 'src', outDir: 'dist' })
  )
    throw new Error('project: strict compilation boundary mismatch');
  if (name === 'engine') {
    const webConfig = JSON.parse(readFileSync(path.join(dir, 'tsconfig.web.json'), 'utf8'));
    if (
      webConfig.extends !== '../../tsconfig.base.json' ||
      webConfig.compilerOptions.rootDir !== 'web' ||
      webConfig.compilerOptions.outDir !== 'dist/web' ||
      JSON.stringify(webConfig.compilerOptions.lib) !== JSON.stringify(['ES2022', 'DOM']) ||
      JSON.stringify(webConfig.include) !== JSON.stringify(['web/**/*.ts'])
    )
      throw new Error('engine: approved web compilation boundary mismatch');
    const webReferences = webConfig.references.map(entry => entry.path).sort();
    if (
      JSON.stringify(webReferences) !==
      JSON.stringify([...expectedReferences, './tsconfig.rendering.json', './tsconfig.json'].sort())
    )
      throw new Error('engine: web dependency references mismatch');
    const renderingConfig = JSON.parse(readFileSync(path.join(dir, 'tsconfig.rendering.json'), 'utf8'));
    const renderingOptions = {
      composite: true,
      types: [],
      lib: ['ES2022'],
      rootDir: 'rendering',
      outDir: 'dist/rendering',
      tsBuildInfoFile: 'tsconfig.rendering.tsbuildinfo'
    };
    if (
      renderingConfig.extends !== '../../tsconfig.base.json' ||
      JSON.stringify(renderingConfig.compilerOptions) !== JSON.stringify(renderingOptions) ||
      JSON.stringify(renderingConfig.include) !== JSON.stringify(['rendering/**/*.ts']) ||
      JSON.stringify(renderingConfig.references) !== JSON.stringify([{ path: '../contracts' }])
    )
      throw new Error('engine: DOM-free rendering compilation boundary mismatch');
    for (const file of files(path.join(dir, 'src'))) {
      if (/['"][^'"]*(?:\/(?:web|rendering)\/|\/(?:web|rendering)['"])/.test(readFileSync(file, 'utf8')))
        throw new Error('engine: root imports adapter/preparation subtree');
    }
  }
}
const projectFacade = await import('@egret/project');
if (JSON.stringify(Object.keys(projectFacade)) !== JSON.stringify(projectValues))
  throw new Error('project: runtime export surface mismatch');
const projectDeclaration = readFileSync(path.join(root, 'packages/project/dist/index.d.ts'), 'utf8').replace(
  /\/\/[^\n]*/g,
  ''
);
const typeExports = [...projectDeclaration.matchAll(/export type\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)]
  .flatMap(match => match[1].split(',').map(name => name.trim()))
  .sort();
const valueExports = [...projectDeclaration.matchAll(/export\s*\{([^}]+)\}\s*from\s*["'][^"']+["'];?/g)]
  .flatMap(match => match[1].split(',').map(name => name.trim()))
  .sort();
const declarationRemainder = projectDeclaration
  .replace(/export(?: type)?\s*\{[^}]+\}\s*from\s*["'][^"']+["'];?/g, '')
  .trim();
if (
  JSON.stringify(typeExports) !== JSON.stringify([...projectTypes].sort()) ||
  JSON.stringify(valueExports) !== JSON.stringify(projectValues) ||
  declarationRemainder
)
  throw new Error('project: type-only export surface mismatch');

export { forbidden, inspected, projectFacade };
