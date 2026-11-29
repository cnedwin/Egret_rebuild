// SPDX-License-Identifier: Apache-2.0
// The native editing entries (M3.3): their public values, and nothing of them outside them.
import { uiRead, uiSame } from './common.mjs';
import { textEntries } from './text.mjs';
// Keyboard admission reads the display tree through getters captured at load; tests/input/keyboard-input.test.mjs
// replaces the public accessors after loading and checks that admission neither reads nor needs them.
// Exact public values remain separate from default UI, Canvas and Engine entries.
for (const [entry, names] of [
  ['@egret/runtime/ui/editing', ['createTextEditState']],
  ['@egret/engine/ui/editing', ['createUiTextEditor']],
  ['@egret/engine/web/editing', ['createBrowserEditorFontProvider', 'createBrowserTextEditor']]
])
  if (!uiSame(Object.keys(await import(entry)), names))
    throw new Error('M3.3: native editing public values differ: ' + entry);
for (const [label, values, stem] of [
  ...textEntries,
  ['engine/ui', await import('@egret/engine/ui'), 'packages/engine/dist/ui/index']
])
  for (const name of [
    'createTextEditState',
    'createUiTextEditor',
    'createBrowserEditorFontProvider',
    'createBrowserTextEditor',
    'bindTextEditorHost',
    'requireEditorEngine',
    'registerUiRoot',
    'requireUiRoot'
  ])
    if (name in values || new RegExp('\\b' + name + '\\b').test(uiRead(stem + '.d.ts')))
      throw new Error('M3.3: editing leaked outside optional entry: ' + label + '/' + name);
