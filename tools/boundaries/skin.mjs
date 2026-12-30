// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { skinEntries } from './named-imports.mjs';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Interfaces that wear skins: one browser entry over web/skin/. Its modules are built on public entries of the engine and
// on each other, so they need no private port, and what they import from those entries is not listed name by name.
const skinValues = ['createSkinUi', 'textRuns'];
for (const file of [
  'packages/engine/web/skin.ts',
  'packages/engine/dist/web/skin.js',
  'packages/engine/dist/web/skin.d.ts'
]) {
  const { values, types } = mouseExports(uiRead(file), file);
  if (!mouseSame(values, skinValues)) throw new Error('Skin: exact entry values mismatch: ' + file);
  // The names stand beside those of the engine in a single file, and `Button` or `Label` would say nothing there.
  const other = types.filter(name => name !== 'TextRun' && !name.startsWith('Skin'));
  if (other.length > 0) throw new Error('Skin: a public type is not called Skin…: ' + other.join(', '));
  if (file.endsWith('.js') === types.length > 0) throw new Error('Skin: entry types mismatch: ' + file);
}
if (!mouseSame(Object.keys(await import('@egret/engine/web/skin')), skinValues))
  throw new Error('Skin: optional runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...skinValues, 'SkinUi'])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Skin: leaked to default/other entry: ' + label + '/' + name);
}
// `from` is an option of a bar as well, so that only whole import and export clauses are read here.
const edgesOf = body =>
  [
    ...body.matchAll(
      /^(?:import|export)\s+(?:(?:type\s+)?(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?|\w+)\s+from\s*)?['"]([^'"]+)['"]/gm
    )
  ].map(match => match[1]);
// What else of the browser half they use: public entries for the wheel and for typing, how first-party code picks on the
// stage, and the types of the game they are made for.
const besides = {
  '../internal/stageQueries.js': 'value',
  '../hover.js': 'value',
  '../textInput.js': 'value',
  '../wechatTextInput.js': 'value',
  '../game.js': 'type',
  '../play/BrowserPlay.js': 'type'
};
// What only one module may ask of the page.
const hostWork = { requestAnimationFrame: 'moves', fetch: 'pictures', setTextInput: 'overlayInput' };
for (const file of [
  ...files(path.join(root, 'packages/engine/web')),
  ...files(path.join(root, 'packages/engine/dist'))
]) {
  if (!/\.(?:ts|js)$/.test(file)) continue;
  const relative = path.relative(path.join(root, 'packages/engine'), file).split(path.sep).join('/'),
    body = uiRead('packages/engine/' + relative),
    inside = /^(?:dist\/)?web\/skin\//.test(relative);
  for (const target of inside ? edgesOf(body) : uiGraphEdges(body).map(edge => edge[1])) {
    if (!inside) {
      const resolved = path.posix.join(path.posix.dirname(relative), target);
      if (
        target.startsWith('.') &&
        /^(?:dist\/)?web\/skin\//.test(resolved) &&
        !/^(?:dist\/)?web\/skin\.(?:ts|js|d\.ts)$/.test(relative)
      )
        throw new Error('Skin: implementation module imported outside its entry: ' + relative);
    } else if (!skinEntries.includes(target) && !/^\.\/[a-z]\w*\.js$/.test(target)) {
      const kind = besides[target];
      if (
        kind === undefined ||
        (kind === 'type' &&
          new RegExp(`import\\s*\\{[^}]*\\}\\s*from\\s*['"]${target.replaceAll('.', '\\.')}['"]`).test(body))
      )
        throw new Error('Skin: dependency outside the public entries: ' + relative + ' -> ' + target);
    }
  }
  // Time is that of the game, and of the frames of the page while the game stands still. Pictures and fonts are fetched.
  if (
    inside &&
    (/\b(?:setTimeout|setInterval|Worker|XMLHttpRequest|localStorage)\b|\bimport\s*\(/.test(body) ||
      Object.entries(hostWork).some(
        ([name, owner]) => new RegExp(`\\b${name}\\b`).test(body) && !relative.includes(`/${owner}.`)
      ))
  )
    throw new Error('Skin: acquired automatic host work: ' + relative);
}
