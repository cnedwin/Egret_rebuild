// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { files, root } from './common.mjs';
import { projectFacade } from './packages.mjs';
import { runtimeFacade } from './rendering.mjs';
import { engineText, runtimeText, textEntries, textPrivate, textPublicTypes } from './text.mjs';
// Engine-owned clock extends only the root type surface. Preserve every retained
// reason above; admission and owner helpers remain same-package private details.
const clockPublicTypes = [
  'GameClockOptions',
  'GameClockState',
  'GameClockTick',
  'GameClockHandler',
  'GameClock',
  'GameClockSubscription'
];
const clockPrivate = [
  'admitGameClockOptions',
  'createGameClockOwner',
  'AdmittedGameClockOptions',
  'GameClockContext',
  'GameClockOwner',
  'clockBrand',
  'subscriptionBrand',
  'createGameClock'
];
for (const [entry, values, emittedEntry] of [
  ...textEntries,
  ['project', projectFacade, 'packages/project/dist/index']
]) {
  const declaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8');
  const emitted = readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  const source = declaration + '\n' + emitted;
  for (const name of clockPrivate)
    if (name in values || new RegExp('\\b' + name + '\\b').test(source))
      throw new Error(`${entry}: private clock authority leaked: ${name}`);
  if (/["'][^"']*(?:^|\/)gameClock(?:\.js|["'])/.test(source)) throw new Error(`${entry}: private clock module leaked`);
  if (entry !== 'root') {
    for (const name of clockPublicTypes)
      if (name in values || new RegExp('\\b' + name + '\\b').test(source))
        throw new Error(`${entry}: Engine-only clock type leaked: ${name}`);
    if (/["'][^"']*(?:^|\/)gameClockTypes(?:\.js|["'])/.test(source))
      throw new Error(`${entry}: Engine-only clock types module leaked`);
  } else {
    const clockPorts = [...declaration.matchAll(/export(\s+type)?\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)].filter(
      match => match[3] === './time/gameClockTypes.js'
    );
    if (
      clockPorts.length !== 1 ||
      !clockPorts[0][1] ||
      JSON.stringify(
        clockPorts[0][2]
          .split(',')
          .map(name => name.trim())
          .sort()
      ) !== JSON.stringify([...clockPublicTypes].sort()) ||
      clockPublicTypes.some(name => name in values)
    )
      throw new Error('root: exact clock type-only export surface mismatch');
  }
}
for (const [entry, values, emittedEntry] of textEntries) {
  const declaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8');
  const emitted = readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  const source = declaration + '\n' + emitted;
  for (const name of textPrivate)
    if (name in values || new RegExp('\\b' + name + '\\b').test(source))
      throw new Error(`${entry}: private text authority leaked: ${name}`);
  if (/["'][^"']*(?:assetManagerOwnerState|\/(?:request|plan|budget)\.js)["']/.test(source))
    throw new Error(`${entry}: private text module leaked`);
  if (/["'][^"']*(?:textFieldFactoryState|textDisplayState|\/text\/TextField)\.js["']/.test(source))
    throw new Error(`${entry}: private text module leaked`);
  if (entry !== 'engine/text') {
    for (const name of ['createTextField', 'TextField', 'TextFieldStatus'])
      if (name in values || new RegExp('\\b' + name + '\\b').test(source))
        throw new Error(`${entry}: explicit-only TextField port leaked: ${name}`);
    if (/["'][^"']*\/textField\.js["']/.test(source))
      throw new Error(`${entry}: explicit-only TextField module leaked`);
  }
  if (
    Object.hasOwn(values, 'textFieldBrand') ||
    /\bexport\s+(?:declare\s+)?(?:const|let|var|class|function)\s+textFieldBrand\b/.test(declaration) ||
    /\btextFieldBrand\b/.test(emitted)
  )
    throw new Error(`${entry}: private TextField brand value leaked`);
  if (!entry.endsWith('/text')) {
    for (const name of ['createTextRasterCache', ...textPublicTypes])
      if (name in values || new RegExp('\\b' + name + '\\b').test(source))
        throw new Error(`${entry}: explicit-only text port leaked: ${name}`);
    if (/["'][^"']*(?:\/text(?:\/|\.js|["']))/.test(source))
      throw new Error(`${entry}: explicit-only text module leaked`);
  }
}
const expectedRuntimeValues = [
  'CancellationController',
  'EgretError',
  'describeErrorCode',
  'setErrorLanguage',
  'getErrorLanguage',
  'Scope',
  'createScope',
  'Event',
  'createEventType',
  'EventDispatcher',
  'DisplayObject',
  'DisplayObjectContainer',
  'Stage',
  'createStage',
  'createDisplayInputOperations',
  'reportDiagnostic',
  'AssetManager',
  'createAssetManager',
  'AssetLease',
  'createAssetType',
  'createAssetRef',
  'Sprite',
  'Graphics',
  'Shape',
  'Point',
  'Rectangle',
  'Matrix',
  'Texture',
  'createTexture',
  'isTexture',
  'Bitmap',
  'Mesh2D',
  'NineSliceBitmap',
  'createSequenceClip',
  'SequencePlayer',
  'ByteReader',
  'BYTE_READER_LIMITS',
  'ByteWriter',
  'BYTE_WRITER_LIMITS',
  'createNineSliceGeometry2D',
  'createSpriteSheet'
].sort();
const completeRuntimeValues = [
  ...expectedRuntimeValues,
  'createTextureView',
  'createWritableTexture',
  'collectSharedFrameContent',
  // What play asks whether the bounds of a node may have changed, without measuring them.
  'watchDisplayBounds',
  // What `invalidate()` of a game and of play counts, where the loops of both look.
  'requestDisplayFrame',
  // What @egret/engine/shader2d needs of the nodes; the engine's own root has none of them.
  'readShaderPicture2D',
  'recordShaderChange',
  'registerShaderPort2D',
  // The optional display facade reads these functions. Only the Engine calls runDisplayBatch.
  'observeDisplay',
  'getDisplayLifecycleStats',
  'runDisplayBatch',
  'attachBitmapCache',
  'setSortableChildren',
  'setZIndex',
  'getZIndex',
  'getDrawOrder',
  'getDrawOrderStatus',
  'getPixelHitStats',
  'enablePixelHit',
  'createPixelHitMask'
].sort();
if (JSON.stringify(Object.keys(runtimeFacade)) !== JSON.stringify(completeRuntimeValues))
  throw new Error('runtime: unchanged default-root export surface mismatch');
for (const [entry, values, emittedEntry, valueTarget, typeTarget] of [
  ['runtime/text', runtimeText, 'packages/runtime/dist/text/index', './TextRasterCache.js', './types.js'],
  ['engine/text', engineText, 'packages/engine/dist/text', '@egret/runtime/text', '@egret/runtime/text']
]) {
  const expectedValues =
    entry === 'engine/text' ? ['createTextField', 'createTextRasterCache'] : ['createTextRasterCache'];
  if (
    JSON.stringify(Object.keys(values)) !== JSON.stringify(expectedValues) ||
    expectedValues.some(name => typeof values[name] !== 'function')
  )
    throw new Error(`${entry}: exact text runtime surface mismatch`);
  const declaration = readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  const valuesDeclared = [...declaration.matchAll(/export\s*\{([^}]+)\}\s*from\s*["']([^"']+)["'];?/g)];
  const typeStars = [...declaration.matchAll(/export\s+type\s*\*\s*from\s*["']([^"']+)["'];?/g)];
  let remainder = declaration
    .replace(/export\s*\{[^}]+\}\s*from\s*["'][^"']+["'];?/g, '')
    .replace(/export\s+type\s*\*\s*from\s*["'][^"']+["'];?/g, '');
  const cachePorts = valuesDeclared.filter(
    match => match[1].trim() === 'createTextRasterCache' && match[2] === valueTarget
  );
  if (entry === 'engine/text') {
    const fieldPorts = valuesDeclared.filter(
      match => match[1].trim() === 'createTextField' && match[2] === './text/textField.js'
    );
    const interfaces = [
      ...remainder.matchAll(/export\s+interface\s+(\w+)(?:\s+extends\s+DisplayObject)?\s*\{[^{}]*\}/g)
    ];
    if (
      fieldPorts.length !== 1 ||
      JSON.stringify(interfaces.map(match => match[1]).sort()) !== JSON.stringify(['TextField', 'TextFieldStatus'])
    )
      throw new Error(`${entry}: exact TextField type-only surface mismatch`);
    remainder = remainder
      .replace(/export\s+interface\s+(?:TextField|TextFieldStatus)(?:\s+extends\s+DisplayObject)?\s*\{[^{}]*\}/g, '')
      .replace(/import\s+type\s*\{\s*DisplayObject\s*\}\s*from\s*["']@egret\/runtime["'];?/g, '')
      .replace(
        /import\s+type\s*\{\s*TextRasterMetrics\s*,\s*TextRasterRequestInput\s*\}\s*from\s*["']@egret\/runtime\/text["'];?/g,
        ''
      )
      .replace(/declare\s+const\s+textFieldBrand\s*:\s*unique\s+symbol\s*;/g, '')
      .replace(/^[ \t]*export[ \t]*\{[ \t]*\}[ \t]*;[ \t]*\r?$/gm, '');
  }
  if (
    valuesDeclared.length !== expectedValues.length ||
    cachePorts.length !== 1 ||
    typeStars.length !== 1 ||
    typeStars[0][1] !== typeTarget ||
    remainder.trim()
  )
    throw new Error(`${entry}: exact text declaration surface mismatch`);
}
if (runtimeText.createTextRasterCache !== engineText.createTextRasterCache)
  throw new Error('engine/text: runtime factory identity mismatch');
const textTypesModule = await import(new URL('../../packages/runtime/dist/text/types.js', import.meta.url));
if (Object.keys(textTypesModule).length !== 0) throw new Error('runtime/text: canonical types emitted runtime values');
const textTypesDeclaration = readFileSync(path.join(root, 'packages/runtime/dist/text/types.d.ts'), 'utf8');
const textDeclaredNames = [
  ...textTypesDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)
]
  .map(match => match[1])
  .sort();
if (JSON.stringify(textDeclaredNames) !== JSON.stringify([...textPublicTypes].sort()))
  throw new Error('runtime/text: canonical public type inventory mismatch');
// Triple-slash ambient references are dependencies even when normal comments
// are removed by the retained source scan. The new text subtree is DOM-free.
for (const file of [
  ...files(path.join(root, 'packages/runtime/src/text')),
  ...files(path.join(root, 'packages/runtime/dist/text')),
  path.join(root, 'packages/engine/src/text.ts'),
  path.join(root, 'packages/engine/dist/text.js'),
  path.join(root, 'packages/engine/dist/text.d.ts')
]) {
  if (!file.endsWith('.ts') && !file.endsWith('.js')) continue;
  const raw = readFileSync(file, 'utf8');
  if (/\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw))
    throw new Error(`${path.relative(root, file)}: host ambient dependency`);
}

const clockTypesModule = await import(new URL('../../packages/engine/dist/time/gameClockTypes.js', import.meta.url));
if (Object.keys(clockTypesModule).length !== 0) throw new Error('engine: clock types emitted runtime values');
const clockTypesDeclaration = readFileSync(path.join(root, 'packages/engine/dist/time/gameClockTypes.d.ts'), 'utf8');
const clockDeclaredNames = [
  ...clockTypesDeclaration.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface|function|const|class|enum)\s+(\w+)/g)
]
  .map(match => match[1])
  .sort();
if (JSON.stringify(clockDeclaredNames) !== JSON.stringify([...clockPublicTypes].sort()))
  throw new Error('engine: canonical clock type inventory mismatch');
// Existing host timeout code remains outside this exact two-module clock scan.
for (const file of [
  'packages/engine/src/time/gameClock.ts',
  'packages/engine/src/time/gameClockTypes.ts',
  'packages/engine/dist/time/gameClock.js',
  'packages/engine/dist/time/gameClockTypes.js',
  'packages/engine/dist/time/gameClock.d.ts',
  'packages/engine/dist/time/gameClockTypes.d.ts'
]) {
  const raw = readFileSync(path.join(root, file), 'utf8');
  const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  if (
    /\b(?:Date|performance|requestAnimationFrame|cancelAnimationFrame|setInterval|clearInterval|setTimeout|clearTimeout)\b/.test(
      code
    )
  )
    throw new Error(`${file}: clock automatic timing dependency`);
  if (/\/\/\/\s*<reference\s+(?:lib\s*=\s*["']dom(?:\.iterable)?["']|types\s*=\s*["']node["'])/i.test(raw))
    throw new Error(`${file}: host ambient dependency`);
}
