// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { m15ClauseKey } from './named-imports.mjs';
import { textEntries } from './text.mjs';
// Platform text entry: a browser-only implementation, also used by the opt-in Play view editor.
// Its implementation depends on nothing of the engine but the error type and the module that says how the engine
// shows the canvas, so that the field turns with it; no other entry may use it.
const textInputTypes = [
  'BrowserTextInput',
  'BrowserTextInputOptions',
  'BrowserTextInputRequest',
  'BrowserTextInputRectangle',
  'BrowserTextInputChange',
  'BrowserTextInputSnapshot',
  'BrowserTextInputMode',
  'BrowserTextInputEnterHint'
];
for (const [file, typed] of [
  ['packages/engine/web/textInput.ts', true],
  ['packages/engine/dist/web/textInput.js', false],
  ['packages/engine/dist/web/textInput.d.ts', true]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, ['createBrowserTextInput']) || !mouseSame(surface.types, typed ? textInputTypes : []))
    throw new Error('Text input: exact browser text input exports mismatch: ' + file);
}
if (!mouseSame(Object.keys(await import('@egret/engine/web/text-input')), ['createBrowserTextInput']))
  throw new Error('Text input: optional runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...textInputTypes, 'createBrowserTextInput'])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Text input: leaked to default/other entry: ' + label + '/' + name);
}
const textInputImports = {
  'web/text/BrowserTextInput.ts': ['@egret/runtime', '../shared/canvasTurn.js'],
  'dist/web/text/BrowserTextInput.js': ['@egret/runtime', '../shared/canvasTurn.js'],
  'dist/web/text/BrowserTextInput.d.ts': [],
  'web/textInput.ts': ['./text/BrowserTextInput.js', './text/BrowserTextInput.js'],
  'dist/web/textInput.js': ['./text/BrowserTextInput.js'],
  'dist/web/textInput.d.ts': ['./text/BrowserTextInput.js', './text/BrowserTextInput.js']
};
for (const [file, expected] of Object.entries(textInputImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Text input: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Text input: acquired automatic host work: ' + file);
}
const textInputAllowed = {
  'web/text/BrowserTextInput.js': ['web/textInput.ts', 'web/play/playView.ts'],
  'dist/web/text/BrowserTextInput.js': [
    'dist/web/textInput.js',
    'dist/web/textInput.d.ts',
    'dist/web/play/playView.js',
    'dist/web/play/playView.d.ts'
  ]
};
const playTextInputClauses = {
  'web/play/playView.ts': [{ kind: 'value', members: ['createBrowserTextInput'] }],
  'dist/web/play/playView.js': [{ kind: 'value', members: ['createBrowserTextInput'] }],
  'dist/web/play/playView.d.ts': []
};
for (const [file, expected] of Object.entries(playTextInputClauses)) {
  const body = uiRead('packages/engine/' + file),
    target = '../text/BrowserTextInput.js';
  const observed = [
    ...body.matchAll(/\bimport(\s+type)?\s*\{([^}]+)\}\s*from\s*['"]\.\.\/text\/BrowserTextInput\.js['"]/g)
  ].map(match => ({
    kind: match[1] ? 'type' : 'value',
    members: match[2]
      .split(',')
      .map(name => name.trim())
      .filter(Boolean)
  }));
  const key = row => m15ClauseKey({ operation: 'import', target, ...row });
  const references = uiGraphEdges(body).filter(([, specifier]) => specifier === target).length;
  if (references !== observed.length || !mouseSame(observed.map(key), expected.map(key)))
    throw new Error('Text input: Play editor exact input clauses mismatch: ' + file);
}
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
      if (Object.hasOwn(textInputAllowed, resolved) && !textInputAllowed[resolved].includes(relative))
        throw new Error('Text input: implementation module imported outside its entry: ' + relative);
    }
}
