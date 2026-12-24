// SPDX-License-Identifier: Apache-2.0
// Interfaces made of pictures: boxes that place what they hold, and controls that wear skins.
export { textRuns } from './skin/text.js';
export { createSkinUi } from './skin/ui.js';
export type { SkinBox, SkinBoxOptions, SkinNatural, SkinScreenOptions } from './skin/box.js';
export type {
  Skin,
  SkinAmong,
  SkinButton,
  SkinButtonLook,
  SkinButtonOptions,
  SkinButtonParts,
  SkinGroup,
  SkinPressState,
  SkinRadio,
  SkinRadioOptions,
  SkinToggle,
  SkinToggleLook,
  SkinToggleOptions
} from './skin/button.js';
export type { SkinDigits, SkinDigitsLook, SkinDigitsOptions } from './skin/digits.js';
export type {
  SkinField,
  SkinFieldLook,
  SkinFieldOptions,
  SkinInput,
  SkinInputLook,
  SkinInputOptions,
  SkinInputParts,
  SkinTyping
} from './skin/input.js';
export type { SkinLabel, SkinLabelLook, SkinLabelOptions } from './skin/label.js';
export type { SkinAlign, SkinLayout } from './skin/layout.js';
export type {
  SkinList,
  SkinListContent,
  SkinListLook,
  SkinListOptions,
  SkinListWork,
  SkinRow,
  SkinRowParts
} from './skin/list.js';
export type {
  SkinMotion,
  SkinMotionStep,
  SkinMotionTrack,
  SkinPages,
  SkinPagesLook,
  SkinPagesOptions,
  SkinTabs,
  SkinTabsOptions
} from './skin/pages.js';
export type { SkinLength, SkinPart, SkinPartOptions, SkinPlace, SkinSize } from './skin/part.js';
export type { SkinPicture, SkinPictureLook, SkinPictureOptions } from './skin/picture.js';
export type { SkinArt, SkinFontData, SkinSlice } from './skin/pictures.js';
export type {
  SkinPopup,
  SkinPopupMove,
  SkinPopupOptions,
  SkinPopupStyle,
  SkinPopups,
  SkinToastOptions,
  SkinToasts
} from './skin/popup.js';
export type {
  SkinBar,
  SkinBarLook,
  SkinBarOptions,
  SkinBarParts,
  SkinRangeLook,
  SkinSlider,
  SkinSliderLook,
  SkinSliderOptions,
  SkinSliderParts
} from './skin/range.js';
export type {
  SkinScroll,
  SkinScrollBar,
  SkinScrollBarOptions,
  SkinScrollBarParts,
  SkinScrollLook,
  SkinScrollOptions,
  SkinScrollParts
} from './skin/scroll.js';
export type { SkinShape, SkinShapeLook, SkinShapeOptions } from './skin/shape.js';
export type { SkinMeasureText, SkinTextStyle, SkinWordOptions, TextRun } from './skin/text.js';
export type { SkinControls, SkinUi, SkinUiOptions } from './skin/ui.js';
