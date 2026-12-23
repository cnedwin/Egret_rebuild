// SPDX-License-Identifier: Apache-2.0
// The primary mouse input and the bitmap button (MI1).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { assetGroupStrip, files, mouseExports, mouseSame, root } from './common.mjs';
import { facade, gpuFacade, runtimeFacade } from './rendering.mjs';
import { engineText } from './text.mjs';
// MI1_BOUNDARY_BEGIN
// This finite opt-in policy adds no wildcard package/private-import permission.
const mousePublicTypes = [
  'MouseInputOptions',
  'MouseInput',
  'MouseInputState',
  'MouseInputEvents',
  'MouseInputPayload',
  'MouseInputCancelReason'
];
const buttonPublicTypes = ['BitmapButton', 'BitmapButtonOptions', 'BitmapButtonState'];
const inputPublicValues = ['createBitmapButton', 'createMouseInput'];
const buttonPrivateNames = [
  'BitmapButtonAssociation',
  'BitmapButtonInputPort',
  'assertBitmapButtonScopeOrigin',
  'registerMouseInputScope',
  'registerMouseInputInstance',
  'requireBitmapButtonInput',
  'bitmapButtonOperations'
];
const mousePrivateNames = [
  'createMouseInputOwner',
  'createMouseInputWithNative',
  'MouseInputOwner',
  'MouseInputAssembly',
  'MouseInputEnginePort',
  'MouseInputNativeFactory',
  'MouseInputNativePorts',
  'MouseInputNativePair',
  'MouseInputNativeKind',
  'MouseInputNativeListener',
  'MouseInputPoint',
  'registerMouseInputEngine',
  'requireMouseInputEngine',
  'markMouseInputEngineStarted'
];
const mouseRead = file => assetGroupStrip(readFileSync(path.join(root, file), 'utf8'));

function mouseEdges(code, label) {
  if (/\bimport\s*\(/.test(code)) throw new Error('MI1: exact input module import closure mismatch: ' + label);
  const clauses = [...code.matchAll(/\b(import|export)(\s+type)?\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]\s*;?/g)];
  const rest = code.replace(/\b(?:import|export)(?:\s+type)?\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]\s*;?/g, '');
  if (/\bimport\b|\bfrom\s*['"]/.test(rest))
    throw new Error('MI1: exact input module import closure mismatch: ' + label);
  return clauses.map(match => ({
    kind: match[2] ? 'type' : 'value',
    target: match[4],
    names: match[3]
      .split(',')
      .map(value => value.trim().split(/\s+as\s+/)[0])
      .filter(Boolean)
  }));
}
const mouseFacade = await import('@egret/engine/web/input');
if (
  !mouseSame(Object.keys(mouseFacade), inputPublicValues) ||
  inputPublicValues.some(name => typeof mouseFacade[name] !== 'function')
)
  throw new Error('MI1: exact optional runtime export surface mismatch');
for (const [file, hasTypes] of [
  ['packages/engine/web/input.ts', true],
  ['packages/engine/dist/web/input.js', false],
  ['packages/engine/dist/web/input.d.ts', true]
]) {
  const code = mouseRead(file),
    surface = mouseExports(code, file);
  if (
    !mouseSame(surface.values, inputPublicValues) ||
    !mouseSame(surface.types, hasTypes ? [...mousePublicTypes, ...buttonPublicTypes] : [])
  )
    throw new Error('MI1: exact optional export surface mismatch: ' + file);
  const clauses = mouseEdges(code, file);
  const expectedClauses = [
    { kind: 'value', target: './input/MouseInput.js', names: ['createMouseInput'] },
    ...(hasTypes ? [{ kind: 'type', target: '#egret-mouse-input', names: mousePublicTypes }] : []),
    { kind: 'value', target: '#egret-mouse-input', names: ['createBitmapButton'] },
    ...(hasTypes ? [{ kind: 'type', target: '#egret-mouse-input', names: buttonPublicTypes }] : [])
  ];
  if (
    clauses.length !== expectedClauses.length ||
    expectedClauses.some(
      expected =>
        clauses.filter(
          clause =>
            clause.kind === expected.kind &&
            clause.target === expected.target &&
            mouseSame(clause.names, expected.names)
        ).length !== 1
    )
  )
    throw new Error('MI1: exact optional forwarding mismatch: ' + file);
  if (code.replace(/\bexport(?:\s+type)?\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]\s*;?/g, '').trim())
    throw new Error('MI1: input barrel performs module work: ' + file);
}
const mouseEntryFiles = [
  ['root', facade, 'packages/engine/dist/index'],
  ['webgpu', gpuFacade, 'packages/engine/dist/web/webgpu'],
  ['runtime', runtimeFacade, 'packages/runtime/dist/index'],
  ['text', engineText, 'packages/engine/dist/text']
];
for (const [label, values, entry] of mouseEntryFiles) {
  const declared = mouseRead(entry + '.d.ts');
  const prohibited = [
    ...mousePublicTypes,
    ...buttonPublicTypes,
    ...inputPublicValues,
    ...mousePrivateNames,
    ...buttonPrivateNames,
    ...(label === 'runtime' ? [] : ['createDisplayInputOperations', 'DisplayInputOperations'])
  ];
  for (const name of prohibited)
    if (name in values || new RegExp('\\b' + name + '\\b').test(declared))
      throw new Error('MI1: input leaks outside optional entry: ' + label + '/' + name);
  if (/(?:mouseInput|MouseInput|bitmapButton|BitmapButton|web\/input|#egret-mouse-input)/.test(declared))
    throw new Error('MI1: private input declaration edge leaks outside optional entry: ' + label);
}
for (const file of [
  'packages/engine/src/input/mouseInputTypes.ts',
  'packages/engine/dist/input/mouseInputTypes.d.ts'
]) {
  const surface = mouseExports(mouseRead(file), file);
  if (surface.values.length || !mouseSame(surface.types, mousePublicTypes))
    throw new Error('MI1: canonical six erased input types mismatch: ' + file);
}
for (const file of [
  'packages/engine/src/input/bitmapButtonTypes.ts',
  'packages/engine/dist/input/bitmapButtonTypes.d.ts'
]) {
  const surface = mouseExports(mouseRead(file), file);
  if (surface.values.length || !mouseSame(surface.types, buttonPublicTypes))
    throw new Error('BITMAP_BUTTON: canonical three erased types mismatch: ' + file);
}
if (Object.keys(await import(new URL('../../packages/engine/dist/input/bitmapButtonTypes.js', import.meta.url))).length)
  throw new Error('BITMAP_BUTTON: types emitted runtime values');
if (Object.keys(await import(new URL('../../packages/engine/dist/input/mouseInputTypes.js', import.meta.url))).length)
  throw new Error('MI1: input types emitted runtime values');
for (const file of [
  'packages/engine/src/input/bitmapButton.ts',
  'packages/engine/src/input/bitmapButtonTypes.ts',
  'packages/engine/dist/input/bitmapButton.js',
  'packages/engine/dist/input/bitmapButtonTypes.js',
  'packages/engine/src/input/mouseInput.ts',
  'packages/engine/src/input/mouseInputTypes.ts',
  'packages/engine/src/internal/mouseInputFactoryState.ts',
  'packages/engine/dist/input/mouseInput.js',
  'packages/engine/dist/input/mouseInputTypes.js',
  'packages/engine/dist/internal/mouseInputFactoryState.js',
  'packages/runtime/src/displayInputOperations.ts',
  'packages/runtime/dist/displayInputOperations.js'
]) {
  const raw = readFileSync(path.join(root, file), 'utf8'),
    code = mouseRead(file);
  if (
    /\b(?:document|window|HTMLCanvasElement|HTMLElement|Document|Window|PointerEvent|MouseEvent|EventTarget|CSSStyleDeclaration|DOMRect|GPUDevice|NodeJS|process|Buffer|require)\b|['"]node:/.test(
      code
    ) ||
    /\/\/\/\s*<reference\s+(?:lib\s*=\s*['"]dom(?:\.iterable)?['"]|types\s*=\s*['"]node['"])/i.test(raw)
  )
    throw new Error('MI1: input core host ambient dependency: ' + file);
  if (
    /\b(?:requestAnimationFrame|cancelAnimationFrame|setInterval|clearInterval|setTimeout|clearTimeout|performance|Date)\b/.test(
      code
    )
  )
    throw new Error('MI1: input automatic timing dependency: ' + file);
}
const mouseBrowserRules = {
  '@egret/runtime': { value: ['EgretError'] },
  // Where a point of the page is on a canvas the engine shows a quarter turned.
  '../shared/canvasTurn.js': { value: ['canvasTurn', 'isTurnTransform', 'stagePoint'], type: ['CanvasTurn'] },
  '#egret-mouse-input': {
    value: ['createMouseInputWithNative'],
    type: [
      'MouseInput',
      'MouseInputOptions',
      'MouseInputNativeFactory',
      'MouseInputNativeKind',
      'MouseInputNativeListener',
      'MouseInputNativePair',
      'MouseInputPoint'
    ]
  }
};
for (const file of [
  'packages/engine/web/input/MouseInput.ts',
  'packages/engine/dist/web/input/MouseInput.js',
  'packages/engine/dist/web/input/MouseInput.d.ts'
]) {
  for (const clause of mouseEdges(mouseRead(file), file)) {
    const allowed = mouseBrowserRules[clause.target]?.[clause.kind];
    if (
      !allowed ||
      clause.names.some(name => !allowed.includes(name)) ||
      new Set(clause.names).size !== clause.names.length
    )
      throw new Error('MI1: exact input module import closure mismatch: ' + file);
  }
  if (
    /\.\.[/]src[/]|\b(?:preventDefault|stopPropagation|setPointerCapture|releasePointerCapture|requestAnimationFrame|setTimeout)\s*\(/.test(
      mouseRead(file)
    )
  )
    throw new Error('MI1: browser input forbidden native behavior: ' + file);
}
// The Engine's input assembly, its early input gate on close, per-assembly signal capture and the
// private display port are held by behavior: tests/input/mouse-input.test.mjs (own-shadow poison),
// tests/input/mouse-input-lifecycle.test.mjs (signal observation) and tests/input/pointer-input.test.mjs (close
// order). Startup readiness has no public observer, because no caller holds an Engine before its
// Host has started, so it stays a source check.
const mouseStart = mouseRead('packages/engine/src/core/startEngine.ts'),
  mouseOwner = mouseRead('packages/engine/src/input/mouseInput.ts');
if (
  !/await\s+host\.start\?\.\(\)\s*;\s*markMouseInputEngineStarted\(engine\)\s*;\s*return\s+engine/.test(mouseStart) ||
  !/if\s*\(!started\)\s*throw\s+new\s+EgretError\(['"]MOUSE_INPUT_INVALID['"]\)/.test(mouseOwner)
)
  throw new Error('MI1: successful startup readiness guard missing');
// Exact new target ownership; unrelated files never acquire input authority by
// importing a dormant value, an erased type, or a dynamic relative edge.
const mouseApprovedTargets = {
  'src/input/mouseInput.js': [
    'src/core/Engine.ts',
    'src/internal/mouseInputFactoryState.ts',
    'src/input/bitmapButton.ts',
    'src/input/pointerInput.ts',
    'src/input/keyboardInput.ts',
    'src/input/hoverInput.ts'
  ],
  'dist/input/mouseInput.js': [
    'dist/core/Engine.js',
    'dist/core/Engine.d.ts',
    'dist/internal/mouseInputFactoryState.js',
    'dist/internal/mouseInputFactoryState.d.ts',
    'dist/input/bitmapButton.js',
    'dist/input/bitmapButton.d.ts'
  ],
  'src/input/mouseInputTypes.js': [
    'src/input/mouseInput.ts',
    'src/input/bitmapButton.ts',
    'src/input/bitmapButtonTypes.ts',
    'src/internal/mouseInputFactoryState.ts'
  ],
  'dist/input/mouseInputTypes.js': [
    'dist/input/mouseInput.js',
    'dist/input/mouseInput.d.ts',
    'dist/input/bitmapButton.js',
    'dist/input/bitmapButton.d.ts',
    'dist/input/bitmapButtonTypes.d.ts',
    'dist/internal/mouseInputFactoryState.d.ts'
  ],
  'src/input/bitmapButton.js': ['src/input/mouseInput.ts'],
  'dist/input/bitmapButton.js': ['dist/input/mouseInput.js', 'dist/input/mouseInput.d.ts'],
  'src/input/bitmapButtonTypes.js': ['src/input/mouseInput.ts', 'src/input/bitmapButton.ts'],
  'dist/input/bitmapButtonTypes.js': ['dist/input/mouseInput.d.ts', 'dist/input/bitmapButton.d.ts'],
  'src/internal/mouseInputFactoryState.js': [
    'src/input/mouseInput.ts',
    'src/core/startEngine.ts',
    'src/input/bitmapButton.ts',
    'src/input/pointerInput.ts',
    'src/input/keyboardInput.ts',
    'src/input/hoverInput.ts'
  ],
  'dist/internal/mouseInputFactoryState.js': [
    'dist/input/mouseInput.js',
    'dist/input/mouseInput.d.ts',
    'dist/core/startEngine.js',
    'dist/input/bitmapButton.js',
    'dist/input/pointerInput.js',
    'dist/input/keyboardInput.js',
    'dist/input/hoverInput.js'
  ]
};
for (const file of [
  ...files(path.join(root, 'packages/engine/src')),
  ...files(path.join(root, 'packages/engine/web')),
  ...files(path.join(root, 'packages/engine/dist'))
]) {
  if (!/\.(?:ts|js)$/.test(file)) continue;
  const relative = path.relative(path.join(root, 'packages/engine'), file).split(path.sep).join('/'),
    code = assetGroupStrip(readFileSync(file, 'utf8'));
  for (const match of code.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"](\.[^'"]+)['"]/g)) {
    const target = path
      .relative(path.join(root, 'packages/engine'), path.resolve(path.dirname(file), match[1]))
      .split(path.sep)
      .join('/');
    if (Object.hasOwn(mouseApprovedTargets, target) && !mouseApprovedTargets[target].includes(relative))
      throw new Error('MI1: private input target imported outside named paths: ' + relative);
  }
}
// MI1_BOUNDARY_END

export { mouseFacade };
