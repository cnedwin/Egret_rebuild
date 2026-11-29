// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Gamepad: a DOM-free entry with the input and the keys it drives, and a browser entry with one
// implementation module. The logical modules are built on the runtime alone, the browser module on
// the logical entry alone, none starts a timer or a request, and no other entry has any of them.
const gamepadTypes = [
  'GamepadButtonChange',
  'GamepadButtonName',
  'GamepadButtonSample',
  'GamepadConnectionChange',
  'GamepadInput',
  'GamepadInputOptions',
  'GamepadKeyAction',
  'GamepadKeys',
  'GamepadKeysOptions',
  'GamepadKeyTarget',
  'GamepadPad',
  'GamepadSample',
  'GamepadStick',
  'GamepadStickName'
];
const gamepadBrowserTypes = ['BrowserGamepadInput', 'BrowserGamepadInputOptions', 'GamepadRumble'];
const gamepadValues = ['createGamepadInput', 'bindGamepadKeys'];
for (const [file, values, types] of [
  ['packages/engine/src/gamepad.ts', gamepadValues, gamepadTypes],
  ['packages/engine/dist/gamepad.js', gamepadValues, []],
  ['packages/engine/dist/gamepad.d.ts', gamepadValues, gamepadTypes],
  ['packages/engine/web/gamepad.ts', ['createBrowserGamepadInput'], gamepadBrowserTypes],
  ['packages/engine/dist/web/gamepad.js', ['createBrowserGamepadInput'], []],
  ['packages/engine/dist/web/gamepad.d.ts', ['createBrowserGamepadInput'], gamepadBrowserTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, values) || !mouseSame(surface.types, types))
    throw new Error('Gamepad: exact entry exports mismatch: ' + file);
}
if (
  !mouseSame(Object.keys(await import('@egret/engine/input/gamepad')), gamepadValues) ||
  !mouseSame(Object.keys(await import('@egret/engine/web/gamepad')), ['createBrowserGamepadInput'])
)
  throw new Error('Gamepad: optional runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...gamepadTypes, ...gamepadBrowserTypes, ...gamepadValues, 'createBrowserGamepadInput'])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Gamepad: leaked to default/other entry: ' + label + '/' + name);
}
const gamepadImports = {
  'src/gamepad.ts': ['./input/gamepadInput.js', './input/gamepadKeys.js', './input/gamepadTypes.js'],
  'dist/gamepad.js': ['./input/gamepadInput.js', './input/gamepadKeys.js'],
  'dist/gamepad.d.ts': ['./input/gamepadInput.js', './input/gamepadKeys.js', './input/gamepadTypes.js'],
  'src/input/gamepadInput.ts': ['@egret/runtime', './gamepadTypes.js'],
  'dist/input/gamepadInput.js': ['@egret/runtime'],
  'dist/input/gamepadInput.d.ts': ['./gamepadTypes.js'],
  'src/input/gamepadKeys.ts': ['@egret/runtime', './gamepadTypes.js'],
  'dist/input/gamepadKeys.js': ['@egret/runtime'],
  'dist/input/gamepadKeys.d.ts': ['./gamepadTypes.js'],
  'src/input/gamepadTypes.ts': [],
  'dist/input/gamepadTypes.js': [],
  'dist/input/gamepadTypes.d.ts': [],
  'web/gamepad.ts': ['./input/BrowserGamepadInput.js', './input/BrowserGamepadInput.js'],
  'dist/web/gamepad.js': ['./input/BrowserGamepadInput.js'],
  'dist/web/gamepad.d.ts': ['./input/BrowserGamepadInput.js', './input/BrowserGamepadInput.js'],
  'web/input/BrowserGamepadInput.ts': ['@egret/runtime', '@egret/engine/input/gamepad', '@egret/engine/input/gamepad'],
  'dist/web/input/BrowserGamepadInput.js': ['@egret/runtime', '@egret/engine/input/gamepad'],
  'dist/web/input/BrowserGamepadInput.d.ts': ['@egret/engine/input/gamepad']
};
for (const [file, expected] of Object.entries(gamepadImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Gamepad: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Gamepad: acquired automatic host work: ' + file);
}
const gamepadAllowed = {
  'src/input/gamepadInput.js': ['src/gamepad.ts'],
  'dist/input/gamepadInput.js': ['dist/gamepad.js', 'dist/gamepad.d.ts'],
  'src/input/gamepadKeys.js': ['src/gamepad.ts'],
  'dist/input/gamepadKeys.js': ['dist/gamepad.js', 'dist/gamepad.d.ts'],
  'web/input/BrowserGamepadInput.js': ['web/gamepad.ts'],
  'dist/web/input/BrowserGamepadInput.js': ['dist/web/gamepad.js', 'dist/web/gamepad.d.ts']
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
      if (Object.hasOwn(gamepadAllowed, resolved) && !gamepadAllowed[resolved].includes(relative))
        throw new Error('Gamepad: implementation module imported outside its entry: ' + relative);
    }
}
