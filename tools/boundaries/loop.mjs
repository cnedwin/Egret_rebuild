// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Frame loop: one optional browser entry built on the runtime's error alone. No other entry has it.
const loopTypes = [
  'BrowserFrameLoop',
  'BrowserFrameLoopOptions',
  'BrowserFrameLoopSnapshot',
  'BrowserFrameTiming',
  'BrowserFrameLoopState',
  'FrameLoopEngine',
  'FrameLoopHost'
];
for (const [file, types] of [
  ['packages/engine/web/loop.ts', loopTypes],
  ['packages/engine/dist/web/loop.js', []],
  ['packages/engine/dist/web/loop.d.ts', loopTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, ['createBrowserFrameLoop']) || !mouseSame(surface.types, types))
    throw new Error('Frame loop: exact browser entry exports mismatch: ' + file);
}
if (!mouseSame(Object.keys(await import('@egret/engine/web/loop')), ['createBrowserFrameLoop']))
  throw new Error('Frame loop: optional browser values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...loopTypes, 'createBrowserFrameLoop'])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Frame loop: leaked to default/other entry: ' + label + '/' + name);
}
const loopImports = {
  'web/loop.ts': ['./platform/BrowserFrameLoop.js', './platform/BrowserFrameLoop.js'],
  'dist/web/loop.js': ['./platform/BrowserFrameLoop.js'],
  'dist/web/loop.d.ts': ['./platform/BrowserFrameLoop.js', './platform/BrowserFrameLoop.js'],
  'web/platform/BrowserFrameLoop.ts': ['@egret/runtime'],
  'dist/web/platform/BrowserFrameLoop.js': ['@egret/runtime'],
  'dist/web/platform/BrowserFrameLoop.d.ts': []
};
for (const [file, expected] of Object.entries(loopImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Frame loop: exact graph mismatch: ' + file);
  // The display's frame callback is the loop's one source of time: it starts no timer and makes no request.
  if (/\b(?:setTimeout|setInterval|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Frame loop: acquired automatic host work: ' + file);
}
const loopAllowed = {
  'web/platform/BrowserFrameLoop.js': ['web/loop.ts'],
  'dist/web/platform/BrowserFrameLoop.js': ['dist/web/loop.js', 'dist/web/loop.d.ts']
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
      if (Object.hasOwn(loopAllowed, resolved) && !loopAllowed[resolved].includes(relative))
        throw new Error('Frame loop: implementation module imported outside its entry: ' + relative);
    }
}
