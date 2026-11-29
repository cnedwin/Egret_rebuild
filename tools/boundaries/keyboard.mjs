// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// M3.3 keyboard is an exact opt-in graph sharing the eagerly authenticated
// Engine/Scope and UI delivery authorities; default entries never load it.
const keyboardGraph = {
  'src/input/keyboardInput.ts': [
    '../internal/mouseInputFactoryState.js',
    '../internal/uiFactoryState.js',
    './keyboardInputTypes.js',
    './keyboardInputTypes.js',
    './mouseInput.js',
    '@egret/runtime',
    '@egret/runtime'
  ],
  'src/input/keyboardInputTypes.ts': ['../core/Engine.js', '@egret/runtime'],
  'src/input.ts': [
    './input/keyboardInput.js',
    './input/keyboardInputTypes.js',
    './input/pointerInput.js',
    './input/pointerInputTypes.js'
  ],
  'web/input/BrowserKeyboardInput.ts': ['#egret-keyboard-input', '#egret-keyboard-input', '@egret/runtime'],
  'web/keyboard.ts': ['#egret-keyboard-input', './input/BrowserKeyboardInput.js'],
  'dist/input/keyboardInput.js': [
    '../internal/mouseInputFactoryState.js',
    '../internal/uiFactoryState.js',
    '@egret/runtime'
  ],
  'dist/input/keyboardInput.d.ts': ['./keyboardInputTypes.js', './keyboardInputTypes.js'],
  'dist/input/keyboardInputTypes.d.ts': ['../core/Engine.js', '@egret/runtime'],
  'dist/input.js': ['./input/keyboardInput.js', './input/pointerInput.js'],
  'dist/input.d.ts': [
    './input/keyboardInput.js',
    './input/keyboardInputTypes.js',
    './input/pointerInput.js',
    './input/pointerInputTypes.js'
  ],
  'dist/web/input/BrowserKeyboardInput.js': ['#egret-keyboard-input', '@egret/runtime'],
  'dist/web/input/BrowserKeyboardInput.d.ts': ['#egret-keyboard-input'],
  'dist/web/keyboard.js': ['./input/BrowserKeyboardInput.js'],
  'dist/web/keyboard.d.ts': ['#egret-keyboard-input', './input/BrowserKeyboardInput.js']
};
for (const [file, expected] of Object.entries(keyboardGraph)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body)
      .map(([, target]) => target)
      .sort();
  if (JSON.stringify(observed) !== JSON.stringify(expected) || /\bimport\s*\(/.test(body))
    throw new Error('M3.3: exact keyboard graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|queueMicrotask|requestAnimationFrame|fetch|Worker|Date|performance)\b/.test(body))
    throw new Error('M3.3: keyboard acquired automatic host work: ' + file);
}
const keyboardTypes = [
  'KeyboardSample',
  'KeyboardCancelReason',
  'KeyboardKeyPayload',
  'KeyboardCancelPayload',
  'KeyboardFocusPayload',
  'KeyboardFocusChange',
  'KeyboardInputOptions',
  'KeyboardTargetOptions',
  'KeyboardTargetRegistration',
  'KeyboardInputSnapshot',
  'KeyboardInputEvents',
  'KeyboardFocusOptions',
  'KeyboardInput'
];
for (const [file, typed] of [
  ['packages/engine/web/keyboard.ts', true],
  ['packages/engine/dist/web/keyboard.js', false],
  ['packages/engine/dist/web/keyboard.d.ts', true]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (
    !mouseSame(surface.values, ['createBrowserKeyboardInput']) ||
    !mouseSame(surface.types, typed ? keyboardTypes : [])
  )
    throw new Error('M3.3: exact browser keyboard exports mismatch: ' + file);
}
if (
  !mouseSame(Object.keys(await import('@egret/engine/input')), ['createPointerInput', 'createKeyboardInput']) ||
  !mouseSame(Object.keys(await import('@egret/engine/web/keyboard')), ['createBrowserKeyboardInput'])
)
  throw new Error('M3.3: optional keyboard runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [
    ...keyboardTypes,
    'createKeyboardInput',
    'createBrowserKeyboardInput',
    'bindKeyboardSurface',
    'captureMouseInputRuntimePrimitives'
  ])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('M3.3: keyboard leaked to default/other entry: ' + label + '/' + name);
}
const keyboardAllowed = {
  'src/input/keyboardInput.js': ['src/input.ts'],
  'dist/input/keyboardInput.js': ['dist/input.js', 'dist/input.d.ts'],
  'src/input/keyboardInputTypes.js': [
    'src/input/keyboardInput.ts',
    'src/input.ts',
    'src/internal/uiFactoryState.ts',
    'src/ui/types.ts',
    'src/ui/uiRootList.ts',
    'src/ui/keyboardFocus.ts',
    'src/internal/uiRootState.ts',
    'src/ui/layerTypes.ts',
    'src/ui/layers.ts',
    'src/ui/controlKeys.ts'
  ],
  'dist/input/keyboardInputTypes.js': [
    'dist/input/keyboardInput.d.ts',
    'dist/input.d.ts',
    'dist/internal/uiFactoryState.d.ts',
    'dist/ui/types.d.ts',
    'dist/ui/keyboardFocus.d.ts',
    'dist/internal/uiRootState.d.ts',
    'dist/ui/layerTypes.d.ts',
    'dist/ui/controlKeys.d.ts'
  ],
  'web/input/BrowserKeyboardInput.js': ['web/keyboard.ts'],
  'dist/web/input/BrowserKeyboardInput.js': ['dist/web/keyboard.js', 'dist/web/keyboard.d.ts']
};
for (const file of [
  ...files(path.join(root, 'packages/engine/src')),
  ...files(path.join(root, 'packages/engine/web')),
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
      if (Object.hasOwn(keyboardAllowed, resolved) && !keyboardAllowed[resolved].includes(relative))
        throw new Error('M3.3: keyboard private target escaped its exact optional owners: ' + relative);
    }
}
