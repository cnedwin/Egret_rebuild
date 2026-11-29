// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { files, mouseExports, mouseSame, root, uiGraphEdges, uiRead } from './common.mjs';
import { textEntries } from './text.mjs';
// Semantics: a DOM-free tree entry and a browser projection entry, each with its named implementation.
// The browser projection shares a structural, read-only surface association with the World3D screen
// reporter; only named adapters import the public tree's types, and no other entry has either.
const semanticTypes = [
  'SemanticAction',
  'SemanticBounds',
  'SemanticChecked',
  'SemanticDescription',
  'SemanticExtent',
  'SemanticNode',
  'SemanticNodeOptions',
  'SemanticOrientation',
  'SemanticPosition',
  'SemanticRange',
  'SemanticRole',
  'SemanticSnapshot',
  'SemanticSnapshotNode',
  'SemanticSort',
  'SemanticsState',
  'UiSemantics',
  'UiSemanticsOptions',
  'SemanticListRow',
  'SemanticListSource',
  'UiListSemantics',
  'UiListSemanticsOptions'
];
const semanticBrowserTypes = ['BrowserSemantics', 'BrowserSemanticsOptions'];
const semanticValues = ['createUiSemantics', 'semanticBoundsOf', 'createUiListSemantics', 'semanticBoxOf'];
for (const [file, values, types] of [
  ['packages/engine/src/semantics.ts', semanticValues, semanticTypes],
  ['packages/engine/dist/semantics.js', semanticValues, []],
  ['packages/engine/dist/semantics.d.ts', semanticValues, semanticTypes],
  ['packages/engine/web/semantics.ts', ['createBrowserSemantics'], semanticBrowserTypes],
  ['packages/engine/dist/web/semantics.js', ['createBrowserSemantics'], []],
  ['packages/engine/dist/web/semantics.d.ts', ['createBrowserSemantics'], semanticBrowserTypes]
]) {
  const surface = mouseExports(uiRead(file), file);
  if (!mouseSame(surface.values, values) || !mouseSame(surface.types, types))
    throw new Error('Semantics: exact entry exports mismatch: ' + file);
}
if (
  !mouseSame(Object.keys(await import('@egret/engine/ui/semantics')), semanticValues) ||
  !mouseSame(Object.keys(await import('@egret/engine/web/semantics')), ['createBrowserSemantics'])
)
  throw new Error('Semantics: optional runtime values mismatch');
for (const [label, values, stem] of textEntries) {
  const body = uiRead(stem + '.d.ts');
  for (const name of [...semanticTypes, ...semanticBrowserTypes, ...semanticValues, 'createBrowserSemantics'])
    if (name in values || new RegExp('\\b' + name + '\\b').test(body))
      throw new Error('Semantics: leaked to default/other entry: ' + label + '/' + name);
}
const semanticImports = {
  'src/semantics.ts': [
    './semantics/semanticTree.js',
    './semantics/semanticList.js',
    './semantics/semanticList.js',
    './semantics/semanticTypes.js'
  ],
  'dist/semantics.js': ['./semantics/semanticTree.js', './semantics/semanticList.js'],
  'dist/semantics.d.ts': [
    './semantics/semanticTree.js',
    './semantics/semanticList.js',
    './semantics/semanticList.js',
    './semantics/semanticTypes.js'
  ],
  'src/semantics/semanticList.ts': ['@egret/runtime', './semanticTypes.js'],
  'dist/semantics/semanticList.js': ['@egret/runtime'],
  'dist/semantics/semanticList.d.ts': ['./semanticTypes.js'],
  'src/semantics/semanticTree.ts': ['@egret/runtime', '@egret/runtime', './semanticTypes.js'],
  'dist/semantics/semanticTree.js': ['@egret/runtime'],
  'dist/semantics/semanticTree.d.ts': ['@egret/runtime', './semanticTypes.js'],
  'src/semantics/semanticTypes.ts': [],
  'dist/semantics/semanticTypes.js': [],
  'dist/semantics/semanticTypes.d.ts': [],
  'web/semantics.ts': ['./BrowserSemantics.js', './BrowserSemantics.js'],
  'dist/web/semantics.js': ['./BrowserSemantics.js'],
  'dist/web/semantics.d.ts': ['./BrowserSemantics.js', './BrowserSemantics.js'],
  'web/BrowserSemantics.ts': ['@egret/runtime', './screenControlReportState.js', '@egret/engine/ui/semantics'],
  'dist/web/BrowserSemantics.js': ['@egret/runtime', './screenControlReportState.js'],
  'dist/web/BrowserSemantics.d.ts': ['@egret/engine/ui/semantics'],
  'web/screenControlReportState.ts': [],
  'dist/web/screenControlReportState.js': [],
  'dist/web/screenControlReportState.d.ts': []
};
for (const [file, expected] of Object.entries(semanticImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Semantics: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Semantics: acquired automatic host work: ' + file);
}
// World3D's screen report observes only native geometry and the browser projection's private read-only registry.
// It owns a tool-only receipt interval; the ordinary game and semantics runtime keep their no-timer rule above.
const overlayReporterImports = {
  'web/world3d/overlayScreenReport.ts': [
    '../game.js',
    '../screen.js',
    '../screenControlReportState.js',
    '../screenControlGeometry.js',
    '../screenControlGeometry.js'
  ],
  'dist/web/world3d/overlayScreenReport.js': ['../screenControlReportState.js', '../screenControlGeometry.js'],
  'dist/web/world3d/overlayScreenReport.d.ts': ['../game.js'],
  'web/screenControlGeometry.ts': [
    '@egret/runtime',
    '#egret-pointer-input',
    '@egret/runtime',
    './game.js',
    './screen.js',
    './screenControlReportState.js',
    './screenClipGeometry.js',
    './screenClipGeometry.js'
  ],
  'dist/web/screenControlGeometry.js': ['@egret/runtime', '#egret-pointer-input', './screenClipGeometry.js'],
  'dist/web/screenControlGeometry.d.ts': [
    '@egret/runtime',
    './game.js',
    './screen.js',
    './screenControlReportState.js'
  ],
  'web/screenClipGeometry.ts': ['@egret/runtime', './screen.js'],
  'dist/web/screenClipGeometry.js': [],
  'dist/web/screenClipGeometry.d.ts': ['@egret/runtime', './screen.js']
};
for (const [file, expected] of Object.entries(overlayReporterImports)) {
  const body = uiRead('packages/engine/' + file),
    observed = uiGraphEdges(body).map(([, target]) => target);
  if (!mouseSame(observed, expected) || /\bimport\s*\(/.test(body))
    throw new Error('Overlay screen reporter: exact graph mismatch: ' + file);
  if (/\b(?:setTimeout|requestAnimationFrame|fetch|Worker|XMLHttpRequest|localStorage)\b/.test(body))
    throw new Error('Overlay screen reporter: acquired automatic host work: ' + file);
}
const semanticAllowed = {
  'src/internal/uiControlReportState.js': [
    'src/input/pointerInput.ts',
    'src/ui/controls.ts',
    'src/ui/rangeControl.ts',
    'src/ui/scrollControl.ts',
    'src/ui/index.ts'
  ],
  'dist/internal/uiControlReportState.js': [
    'dist/input/pointerInput.js',
    'dist/input/pointerInput.d.ts',
    'dist/ui/controls.js',
    'dist/ui/rangeControl.js',
    'dist/ui/scrollControl.js',
    'dist/ui/index.js',
    'dist/ui/index.d.ts'
  ],
  'web/world3d/overlayScreenReport.js': ['web/world3d/overlay3D.ts'],
  'dist/web/world3d/overlayScreenReport.js': ['dist/web/world3d/overlay3D.js'],
  'src/semantics/semanticTree.js': ['src/semantics.ts'],
  'dist/semantics/semanticTree.js': ['dist/semantics.js', 'dist/semantics.d.ts'],
  'src/semantics/semanticList.js': ['src/semantics.ts'],
  'dist/semantics/semanticList.js': ['dist/semantics.js', 'dist/semantics.d.ts'],
  'web/BrowserSemantics.js': ['web/semantics.ts'],
  'dist/web/BrowserSemantics.js': ['dist/web/semantics.js', 'dist/web/semantics.d.ts'],
  'web/screenControlReportState.js': [
    'web/BrowserSemantics.ts',
    'web/world3d/overlayScreenReport.ts',
    'web/screenControlGeometry.ts',
    'web/BrowserPlay.ts'
  ],
  'dist/web/screenControlReportState.js': [
    'dist/web/BrowserSemantics.js',
    'dist/web/world3d/overlayScreenReport.js',
    'dist/web/screenControlGeometry.d.ts',
    'dist/web/BrowserPlay.js'
  ],
  'web/screenControlGeometry.js': ['web/BrowserPlay.ts', 'web/world3d/overlayScreenReport.ts'],
  'dist/web/screenControlGeometry.js': ['dist/web/BrowserPlay.js', 'dist/web/world3d/overlayScreenReport.js'],
  'web/screenClipGeometry.js': ['web/screenControlGeometry.ts', 'web/playView.ts'],
  'dist/web/screenClipGeometry.js': ['dist/web/screenControlGeometry.js', 'dist/web/playView.js']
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
      if (Object.hasOwn(semanticAllowed, resolved) && !semanticAllowed[resolved].includes(relative))
        throw new Error('Semantics: implementation module imported outside its entry: ' + relative);
    }
}
