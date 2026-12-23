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
  'src/semantics/semanticTree.ts': [
    '@egret/runtime',
    '@egret/runtime',
    '../internal/stageQueries.js',
    './semanticTypes.js'
  ],
  'dist/semantics/semanticTree.js': ['@egret/runtime', '../internal/stageQueries.js'],
  'dist/semantics/semanticTree.d.ts': ['@egret/runtime', './semanticTypes.js'],
  'src/semantics/semanticTypes.ts': [],
  'dist/semantics/semanticTypes.js': [],
  'dist/semantics/semanticTypes.d.ts': [],
  'web/semantics.ts': ['./platform/BrowserSemantics.js', './platform/BrowserSemantics.js'],
  'dist/web/semantics.js': ['./platform/BrowserSemantics.js'],
  'dist/web/semantics.d.ts': ['./platform/BrowserSemantics.js', './platform/BrowserSemantics.js'],
  // The shared module says how the engine shows the canvas, so that the elements over it turn with it.
  'web/platform/BrowserSemantics.ts': [
    '@egret/runtime',
    '../screen/screenControlReportState.js',
    '../shared/canvasTurn.js',
    '@egret/engine/ui/semantics'
  ],
  'dist/web/platform/BrowserSemantics.js': [
    '@egret/runtime',
    '../screen/screenControlReportState.js',
    '../shared/canvasTurn.js'
  ],
  'dist/web/platform/BrowserSemantics.d.ts': ['@egret/engine/ui/semantics'],
  'web/screen/screenControlReportState.ts': [],
  'dist/web/screen/screenControlReportState.js': [],
  'dist/web/screen/screenControlReportState.d.ts': []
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
    '../screen/screenControlReportState.js',
    '../screen/screenControlGeometry.js',
    '../screen/screenControlGeometry.js'
  ],
  'dist/web/world3d/overlayScreenReport.js': [
    '../screen/screenControlReportState.js',
    '../screen/screenControlGeometry.js'
  ],
  'dist/web/world3d/overlayScreenReport.d.ts': ['../game.js'],
  'web/screen/screenControlGeometry.ts': [
    '@egret/runtime',
    '#egret-pointer-input',
    '@egret/runtime',
    '../game.js',
    '../screen.js',
    './screenControlReportState.js',
    './screenClipGeometry.js',
    './screenClipGeometry.js',
    '../internal/stageQueries.js'
  ],
  'dist/web/screen/screenControlGeometry.js': [
    '@egret/runtime',
    '#egret-pointer-input',
    './screenClipGeometry.js',
    '../internal/stageQueries.js'
  ],
  'dist/web/screen/screenControlGeometry.d.ts': [
    '@egret/runtime',
    '../game.js',
    '../screen.js',
    './screenControlReportState.js'
  ],
  'web/screen/screenClipGeometry.ts': [
    '@egret/engine/ui',
    '@egret/engine/ui/view-session',
    '@egret/engine/ui/view-session'
  ],
  'dist/web/screen/screenClipGeometry.js': ['@egret/engine/ui'],
  'dist/web/screen/screenClipGeometry.d.ts': ['@egret/engine/ui/view-session', '@egret/engine/ui/view-session']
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
  'web/platform/BrowserSemantics.js': ['web/semantics.ts'],
  'dist/web/platform/BrowserSemantics.js': ['dist/web/semantics.js', 'dist/web/semantics.d.ts'],
  'web/screen/screenControlReportState.js': [
    'web/platform/BrowserSemantics.ts',
    'web/world3d/overlayScreenReport.ts',
    'web/screen/screenControlGeometry.ts',
    'web/play/BrowserPlay.ts'
  ],
  'dist/web/screen/screenControlReportState.js': [
    'dist/web/platform/BrowserSemantics.js',
    'dist/web/world3d/overlayScreenReport.js',
    'dist/web/screen/screenControlGeometry.d.ts',
    'dist/web/play/BrowserPlay.js'
  ],
  'web/screen/screenControlGeometry.js': ['web/play/BrowserPlay.ts', 'web/world3d/overlayScreenReport.ts'],
  'dist/web/screen/screenControlGeometry.js': [
    'dist/web/play/BrowserPlay.js',
    'dist/web/world3d/overlayScreenReport.js'
  ],
  'web/screen/screenClipGeometry.js': ['web/screen/screenControlGeometry.ts'],
  'dist/web/screen/screenClipGeometry.js': ['dist/web/screen/screenControlGeometry.js']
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
