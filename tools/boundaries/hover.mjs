// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Hover and wheel: a DOM-free entry and a browser entry, each with one implementation module. The
// browser module is built on the logical entry alone, and no other entry has either.
const hoverTypes = [
  'HoverInput',
  'HoverInputEvents',
  'HoverInputOptions',
  'HoverInputState',
  'HoverLeaveReason',
  'HoverNotification',
  'HoverPoint',
  'HoverPointerType',
  'HoverSample',
  'HoverState',
  'HoverTransition',
  'WheelNotification',
  'WheelPoint',
  'WheelSample',
  'WheelUnit'
];
const hoverBrowserTypes = ['BrowserHoverInputOptions', 'WheelPagePolicy'];
for (const [file, value, types] of [
  ['packages/engine/src/hover.ts', 'createHoverInput', hoverTypes],
  ['packages/engine/dist/hover.js', 'createHoverInput', []],
  ['packages/engine/dist/hover.d.ts', 'createHoverInput', hoverTypes],
  ['packages/engine/web/hover.ts', 'createBrowserHoverInput', hoverBrowserTypes],
  ['packages/engine/dist/web/hover.js', 'createBrowserHoverInput', []],
  ['packages/engine/dist/web/hover.d.ts', 'createBrowserHoverInput', hoverBrowserTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, [value]) || !mouseSame(surface.types, types))
    throw new Error('Hover: exact entry exports mismatch: ' + file);
}
if (
  !mouseSame(Object.keys(await import('@egret/engine/input/hover')), ['createHoverInput']) ||
  !mouseSame(Object.keys(await import('@egret/engine/web/hover')), ['createBrowserHoverInput'])
)
  throw new Error('Hover: optional runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...hoverTypes, ...hoverBrowserTypes, 'createHoverInput', 'createBrowserHoverInput'])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Hover: leaked to default/other entry: ' + label + '/' + name);
}
const hoverImports = {
  'src/hover.ts': ['./input/hoverInput.js', './input/hoverInputTypes.js'],
  'dist/hover.js': ['./input/hoverInput.js'],
  'dist/hover.d.ts': ['./input/hoverInput.js', './input/hoverInputTypes.js'],
  'src/input/hoverInput.ts': [
    '@egret/runtime',
    './mouseInput.js',
    '../internal/mouseInputFactoryState.js',
    '../internal/uiFactoryState.js',
    '../internal/routedInput.js',
    './hoverInputTypes.js',
    './hoverInputTypes.js'
  ],
  'dist/input/hoverInput.js': [
    '@egret/runtime',
    '../internal/mouseInputFactoryState.js',
    '../internal/uiFactoryState.js',
    '../internal/routedInput.js'
  ],
  'dist/input/hoverInput.d.ts': ['./hoverInputTypes.js', './hoverInputTypes.js'],
  'src/input/hoverInputTypes.ts': ['@egret/runtime', '../core/Engine.js'],
  'dist/input/hoverInputTypes.js': [],
  'dist/input/hoverInputTypes.d.ts': ['@egret/runtime', '../core/Engine.js'],
  'web/hover.ts': ['./input/BrowserHoverInput.js', './input/BrowserHoverInput.js'],
  'dist/web/hover.js': ['./input/BrowserHoverInput.js'],
  'dist/web/hover.d.ts': ['./input/BrowserHoverInput.js', './input/BrowserHoverInput.js'],
  // The shared module says where a point of the page is on a canvas the engine shows a quarter turned.
  'web/input/BrowserHoverInput.ts': [
    '@egret/runtime',
    '@egret/engine/input/hover',
    '@egret/engine/input/hover',
    '../shared/canvasTurn.js',
    '../shared/canvasTurn.js'
  ],
  'dist/web/input/BrowserHoverInput.js': ['@egret/runtime', '@egret/engine/input/hover', '../shared/canvasTurn.js'],
  'dist/web/input/BrowserHoverInput.d.ts': ['@egret/engine/input/hover']
};
for (const [file, expected] of Object.entries(hoverImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Hover: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Hover: acquired automatic host work: ' + file);
}
const hoverAllowed = {
  'src/input/hoverInput.js': ['src/hover.ts'],
  'dist/input/hoverInput.js': ['dist/hover.js', 'dist/hover.d.ts'],
  // The browser game loads the adapter itself, to hold it for its rendering host through a lost context.
  'web/input/BrowserHoverInput.js': ['web/hover.ts', 'web/game/BrowserGame.ts'],
  'dist/web/input/BrowserHoverInput.js': ['dist/web/hover.js', 'dist/web/hover.d.ts', 'dist/web/game/BrowserGame.js']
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
      if (Object.hasOwn(hoverAllowed, resolved) && !hoverAllowed[resolved].includes(relative))
        throw new Error('Hover: implementation module imported outside its entry: ' + relative);
    }
}
