// SPDX-License-Identifier: Apache-2.0
export { createUiRoot } from './uiRoot.js';
export { registerScreenOccluder } from '../internal/uiControlReportState.js';
export type { ScreenOccluderRect, ScreenOccluderOptions, ScreenOccluder } from '../internal/uiControlReportState.js';
export type {
  LayoutNode,
  UiInvalidationKind,
  UiLimits,
  VirtualRecord,
  VirtualDataSource,
  RowBindContext,
  UiLeafPrepareContext,
  UiLeafContent,
  RowBinding,
  RowUnbindInfo,
  RowRetention,
  UiRowPointerNotification,
  UiRootOptions,
  UiKeyboardOptions,
  UiPreparation,
  UiCommitResult,
  UiRowSnapshot,
  UiCounters,
  VirtualListSnapshot,
  UiSnapshot,
  VirtualListHandle,
  VirtualListRevealOptions,
  UiRoot
} from './types.js';

export { createUiTheme, selectUiSkin } from './theme.js';
export type {
  UiTheme,
  UiThemeDescriptor,
  UiThemeTypography,
  UiThemeSkin,
  UiThemeNode,
  UiSkinState,
  UiSkinStateName
} from './theme.js';
export { createMovementControl, createActionControl } from './controls.js';
export type {
  MovementValue,
  MovementControl,
  MovementControlOptions,
  ActionControl,
  ActionControlOptions
} from './controls.js';
export { createHoverControl, createToggleControl, createSelectionGroup } from './stateControls.js';
export type {
  HoverControl,
  HoverControlOptions,
  ToggleControl,
  ToggleControlOptions,
  SelectionItem,
  SelectionGroup,
  SelectionGroupOptions
} from './stateControls.js';
export { createScrollControl } from './scrollControl.js';
export type {
  ScrollAxis,
  ScrollControl,
  ScrollControlOptions,
  ScrollMomentumOptions,
  ScrollPanOptions,
  ScrollThumb,
  ScrollThumbOptions,
  ScrollWheelOptions
} from './scrollControl.js';
export { createTextFieldControl } from './textFieldControl.js';
export type {
  TextFieldChange,
  TextFieldControl,
  TextFieldControlOptions,
  TextFieldEditor,
  TextFieldRectangle,
  TextFieldSession
} from './textFieldControl.js';
export { createRangeControl } from './rangeControl.js';
export type { RangeAxis, RangeControl, RangeControlOptions } from './rangeControl.js';
export { createControlKeys } from './controlKeys.js';
export type {
  ActionKeysOptions,
  ControlKeys,
  ControlKeysOptions,
  ControlKeysSource,
  MovementKeysOptions,
  RangeKeysOptions,
  ScrollKeysOptions,
  SelectionKeysOptions,
  TextFieldKeysOptions,
  ToggleKeysOptions
} from './controlKeys.js';

export { createUiLayerManager } from './layers.js';
export type {
  UiLayerTarget,
  UiLayerAnchor,
  UiLayerManagerOptions,
  UiLayerOptions,
  UiLayerRegistration,
  UiLayerCommitResult,
  UiLayerSnapshot,
  UiLayerManager
} from './layerTypes.js';
export { createUiScreenStack } from './screenStack.js';
export type {
  UiScreenContext,
  UiScreenDefinition,
  UiScreenHandle,
  UiScreenLayer,
  UiScreenStack,
  UiScreenStackOptions,
  UiScreenStackSnapshot
} from './screenStack.js';
export { gameViewRuntime } from './gameViewRuntime.js';
