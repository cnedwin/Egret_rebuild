// SPDX-License-Identifier: Apache-2.0
// The managed UI entry (M3.1): its values and types, the modules that may make a root, and managed state.
import path from 'node:path';
import { files, root, uiGraphEdges, uiRead, uiSame } from './common.mjs';
import { textEntries } from './text.mjs';
// M3.1 optional UI uses the existing exact surface and literal-edge mechanisms.
// Retained predecessor fixtures remove their own helpers. UI uses permanent imports only.

const uiValues = [
  'createUiRoot',
  'createUiTheme',
  'selectUiSkin',
  'createMovementControl',
  'createActionControl',
  'createHoverControl',
  'createToggleControl',
  'createSelectionGroup',
  'createScrollControl',
  'createTextFieldControl',
  'createRangeControl',
  'createControlKeys',
  'createUiLayerManager',
  'createUiScreenStack',
  'registerScreenOccluder',
  'gameViewRuntime'
];
const uiOccluderTypes = ['ScreenOccluderRect', 'ScreenOccluderOptions', 'ScreenOccluder'];
const uiScreenStackTypes = [
  'UiScreenContext',
  'UiScreenDefinition',
  'UiScreenHandle',
  'UiScreenLayer',
  'UiScreenStack',
  'UiScreenStackOptions',
  'UiScreenStackSnapshot'
];
const uiScrollControlTypes = [
  'ScrollAxis',
  'ScrollControl',
  'ScrollControlOptions',
  'ScrollMomentumOptions',
  'ScrollPanOptions',
  'ScrollThumb',
  'ScrollThumbOptions',
  'ScrollWheelOptions'
];
const uiTextFieldTypes = [
  'TextFieldChange',
  'TextFieldControl',
  'TextFieldControlOptions',
  'TextFieldEditor',
  'TextFieldRectangle',
  'TextFieldSession'
];
const uiRangeTypes = ['RangeAxis', 'RangeControl', 'RangeControlOptions'];
const uiControlKeysTypes = [
  'ActionKeysOptions',
  'ControlKeys',
  'ControlKeysOptions',
  'ControlKeysSource',
  'MovementKeysOptions',
  'RangeKeysOptions',
  'ScrollKeysOptions',
  'SelectionKeysOptions',
  'TextFieldKeysOptions',
  'ToggleKeysOptions'
];
const uiStateControlTypes = [
  'HoverControl',
  'HoverControlOptions',
  'ToggleControl',
  'ToggleControlOptions',
  'SelectionItem',
  'SelectionGroup',
  'SelectionGroupOptions'
];
const uiLayerTypes = [
  'UiLayerTarget',
  'UiLayerAnchor',
  'UiLayerManagerOptions',
  'UiLayerOptions',
  'UiLayerRegistration',
  'UiLayerCommitResult',
  'UiLayerSnapshot',
  'UiLayerManager'
];
const uiThemeTypes = [
  'UiTheme',
  'UiThemeDescriptor',
  'UiThemeTypography',
  'UiThemeSkin',
  'UiThemeNode',
  'UiSkinState',
  'UiSkinStateName'
];
const uiControlTypes = [
  'MovementValue',
  'MovementControl',
  'MovementControlOptions',
  'ActionControl',
  'ActionControlOptions'
];
const uiTypes = [
  'LayoutNode',
  'UiInvalidationKind',
  'UiLimits',
  'VirtualRecord',
  'VirtualDataSource',
  'RowBindContext',
  'UiLeafPrepareContext',
  'UiLeafContent',
  'RowBinding',
  'RowUnbindInfo',
  'RowRetention',
  'UiRowPointerNotification',
  'UiRootOptions',
  'UiKeyboardOptions',
  'UiPreparation',
  'UiCommitResult',
  'UiRowSnapshot',
  'UiCounters',
  'VirtualListSnapshot',
  'UiSnapshot',
  'VirtualListHandle',
  'VirtualListRevealOptions',
  'UiRoot'
];
const runtimeUiValues = ['UiHeightIndex', 'captureUiLayout', 'createUiDisplayOperations', 'planUiLayout'];
for (const [entry, values] of [
  ['engine', await import('@egret/engine/ui')],
  ['runtime', await import('@egret/runtime/ui')]
])
  if (!uiSame(Object.keys(values), entry === 'engine' ? uiValues : runtimeUiValues))
    throw new Error('M3.1: exact optional UI values mismatch: ' + entry);
for (const [file, typed] of [
  ['packages/engine/src/ui/index.ts', true],
  ['packages/engine/dist/ui/index.js', false],
  ['packages/engine/dist/ui/index.d.ts', true]
]) {
  const expected =
    "export{createUiRoot}from'./uiRoot.js';export{registerScreenOccluder}from'../internal/uiControlReportState.js';" +
    (typed ? 'exporttype{' + uiOccluderTypes.join(',') + "}from'../internal/uiControlReportState.js';" : '') +
    (typed ? 'exporttype{' + uiTypes.join(',') + "}from'./types.js';" : '') +
    "export{createUiTheme,selectUiSkin}from'./theme.js';" +
    (typed ? 'exporttype{' + uiThemeTypes.join(',') + "}from'./theme.js';" : '') +
    "export{createMovementControl,createActionControl}from'./controls.js';" +
    (typed ? 'exporttype{' + uiControlTypes.join(',') + "}from'./controls.js';" : '') +
    "export{createHoverControl,createToggleControl,createSelectionGroup}from'./stateControls.js';" +
    (typed ? 'exporttype{' + uiStateControlTypes.join(',') + "}from'./stateControls.js';" : '') +
    "export{createScrollControl}from'./scrollControl.js';" +
    (typed ? 'exporttype{' + uiScrollControlTypes.join(',') + "}from'./scrollControl.js';" : '') +
    "export{createTextFieldControl}from'./textFieldControl.js';" +
    (typed ? 'exporttype{' + uiTextFieldTypes.join(',') + "}from'./textFieldControl.js';" : '') +
    "export{createRangeControl}from'./rangeControl.js';" +
    (typed ? 'exporttype{' + uiRangeTypes.join(',') + "}from'./rangeControl.js';" : '') +
    "export{createControlKeys}from'./controlKeys.js';" +
    (typed ? 'exporttype{' + uiControlKeysTypes.join(',') + "}from'./controlKeys.js';" : '') +
    "export{createUiLayerManager}from'./layers.js';" +
    (typed ? 'exporttype{' + uiLayerTypes.join(',') + "}from'./layerTypes.js';" : '') +
    "export{createUiScreenStack}from'./screenStack.js';" +
    (typed ? 'exporttype{' + uiScreenStackTypes.join(',') + "}from'./screenStack.js';" : '') +
    "export{gameViewRuntime}from'./gameViewRuntime.js';";
  if (uiRead(file).replace(/\s+/g, '').replaceAll('"', "'") !== expected)
    throw new Error('M3.1: exact optional UI facade mismatch: ' + file);
}
for (const [label, values, stem] of textEntries) {
  const declaration = uiRead(stem + '.d.ts');
  for (const name of [
    ...uiValues,
    ...uiTypes,
    ...uiThemeTypes,
    ...uiScreenStackTypes,
    ...uiOccluderTypes,
    ...runtimeUiValues
  ])
    if (name in values || new RegExp('\\b' + name + '\\b').test(declaration))
      throw new Error('M3.1: optional UI leaked outside its entry: ' + label + '/' + name);
}
const uiFactoryAllowed = {
  'src/core/Engine.ts': 1,
  'src/input/pointerInput.ts': 1,
  'src/input/keyboardInput.ts': 1,
  'src/input/hoverInput.ts': 1,
  'src/ui/uiRoot.ts': 1,
  'src/ui/textEditor.ts': 2,
  'src/ui/layers.ts': 1,
  // A scroll view glides on the clock of the Engine its pointer input belongs to.
  'src/ui/scrollControl.ts': 1,
  'dist/core/Engine.js': 1,
  'dist/input/pointerInput.js': 1,
  'dist/input/keyboardInput.js': 1,
  'dist/input/hoverInput.js': 1,
  'dist/ui/uiRoot.js': 1,
  'dist/ui/textEditor.js': 2,
  'dist/ui/layers.js': 1,
  'dist/ui/scrollControl.js': 1,
  'dist/ui/textEditor.d.ts': 1
};
const uiRootFactoryTypes = {
  'src/ui/uiRootModel.ts': 'UiScopePort',
  'dist/ui/uiRootModel.d.ts': 'UiScopePort',
  'src/ui/uiRootDisplay.ts': 'UiEnginePort',
  'dist/ui/uiRootDisplay.d.ts': 'UiEnginePort',
  'src/ui/uiRootBindings.ts': 'UiEnginePort',
  'dist/ui/uiRootBindings.d.ts': 'UiEnginePort',
  'src/ui/uiRootPreparation.ts': 'UiEnginePort',
  'dist/ui/uiRootPreparation.d.ts': 'UiEnginePort',
  'src/ui/uiRootCommit.ts': 'UiEnginePort',
  'dist/ui/uiRootCommit.d.ts': 'UiEnginePort'
};
const managedStateAllowed = [
  'DisplayObject',
  'DisplayObjectContainer',
  'Scope',
  'displayHitState',
  'displayVisualState',
  'preparedDisplaySubtree',
  'paragraph/Paragraph'
];
for (const pkg of ['runtime', 'engine'])
  for (const file of [
    ...files(path.join(root, 'packages', pkg, 'src')),
    ...files(path.join(root, 'packages', pkg, 'dist'))
  ]) {
    if (!/\.(?:ts|js)$/.test(file)) continue;
    const relative = path
        .relative(path.join(root, 'packages', pkg), file)
        .split(path.sep)
        .join('/'),
      body = uiRead('packages/' + pkg + '/' + relative);
    for (const [, target] of uiGraphEdges(body))
      if (target.startsWith('.')) {
        const resolved = path
          .relative(path.join(root, 'packages', pkg), path.resolve(path.dirname(file), target))
          .split(path.sep)
          .join('/');
        if (
          pkg === 'engine' &&
          /^(?:src|dist)\/internal\/uiFactoryState\.js$/.test(resolved) &&
          !Object.hasOwn(uiFactoryAllowed, relative)
        ) {
          const type = Object.hasOwn(uiRootFactoryTypes, relative) ? uiRootFactoryTypes[relative] : undefined;
          const exactType =
            /\bimport\s+type\s*\{\s*(\w+)\s*\}\s*from\s*['"]\.\.\/internal\/uiFactoryState\.js['"]\s*;/.exec(body);
          if (type === undefined || exactType?.[1] !== type)
            throw new Error('M3.1: private UI authority imported outside named modules: ' + relative);
        }
        if (pkg === 'runtime' && /^(?:src|dist)\/ui\//.test(resolved) && !relative.includes('/ui/')) {
          const layer = relative.startsWith('src/') ? 'src' : 'dist';
          if (
            resolved !== layer + '/ui/managedState.js' ||
            !managedStateAllowed.some(name => relative === layer + '/' + name + (layer === 'src' ? '.ts' : '.js'))
          )
            throw new Error('M3.1: root runtime acquired optional UI logic: ' + relative);
        }
        if (
          pkg === 'engine' &&
          /^(?:src|dist)\/ui\//.test(resolved) &&
          !relative.includes('/ui/') &&
          !['src/internal/uiRootState.ts', 'dist/internal/uiRootState.d.ts'].includes(relative)
        )
          throw new Error('M3.1: root engine acquired optional UI logic: ' + relative);
      }
  }
for (const file of [
  'packages/runtime/src/ui/managedState.ts',
  'packages/runtime/dist/ui/managedState.js',
  'packages/engine/src/internal/uiFactoryState.ts',
  'packages/engine/dist/internal/uiFactoryState.js'
]) {
  const body = uiRead(file);
  if (
    /\b(?:setTimeout|setInterval|queueMicrotask|requestAnimationFrame|fetch|Worker|Date|performance)\b/.test(body) ||
    /\bimport\s*\(/.test(body)
  )
    throw new Error('M3.1: eager UI authority acquired automatic host work: ' + file);
}
