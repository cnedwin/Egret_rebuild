// SPDX-License-Identifier: Apache-2.0
/** Browser parts a game builds on: pictures as textures, input from the page and touch controls, browser storage for saves (local storage and IndexedDB), asset bundles over HTTP with a cache, and a screen kept awake. Importing the entry performs no browser work. */
export {
  createBrowserImageTextureProvider,
  decodeBrowserImage,
  fitBrowserImageSize,
  sniffBrowserImageFormat,
  textureFromCanvas
} from './resources/BrowserImageTextures.js';
export type {
  BrowserDecodedImage,
  BrowserImageCanvas,
  BrowserImageContext,
  BrowserImageFormat,
  BrowserImageOptions,
  BrowserImagePorts,
  BrowserImageSource,
  BrowserImageTextureProviderOptions
} from './resources/BrowserImageTextures.js';
export {
  bindBrowserInputActions,
  browserSaveStorage,
  createTouchButton,
  createTouchStick
} from './input/BrowserInputActions.js';
export type {
  BrowserInputActions,
  BrowserInputActionsOptions,
  TouchControl,
  TouchStickOptions
} from './input/BrowserInputActions.js';
export { openBrowserAssetBundle } from './resources/BrowserAssetBundle.js';
export type { BrowserAssetBundle, BrowserAssetBundleOptions } from './resources/BrowserAssetBundle.js';
export { openBrowserBundleCache, openIndexedDBSaveStorage } from './platform/BrowserStorage.js';
export type { BundleCache, IndexedDBSaveStorage, IndexedDBSaveStorageOptions } from './platform/BrowserStorage.js';
export { browserLanguages, prefersReducedMotion, watchReducedMotion } from './platform/BrowserPreferences.js';
export { createBrowserWakeLock } from './platform/BrowserWakeLock.js';
export type { BrowserWakeLock, BrowserWakeLockOptions, BrowserWakeLockStatus } from './platform/BrowserWakeLock.js';

export { pickBrowserTextFile, downloadBrowserTextFile } from './platform/BrowserFileExchange.js';
export type {
  BrowserTextFile,
  BrowserTextFileOptions,
  BrowserTextDownloadOptions
} from './platform/BrowserFileExchange.js';

// Interfaces that wear skins have an entry of their own, `./skin.js`. They are here as well for tools that pack
// the engine into one file from a list of entries made before that one was.
export { createSkinUi, textRuns } from './skin.js';
export type {
  Skin,
  SkinAlign,
  SkinAmong,
  SkinArt,
  SkinBar,
  SkinBarLook,
  SkinBarOptions,
  SkinBarParts,
  SkinBox,
  SkinBoxOptions,
  SkinButton,
  SkinButtonLook,
  SkinButtonOptions,
  SkinButtonParts,
  SkinControls,
  SkinDigits,
  SkinDigitsLook,
  SkinDigitsOptions,
  SkinField,
  SkinFieldLook,
  SkinFieldOptions,
  SkinFontData,
  SkinGroup,
  SkinInput,
  SkinInputLook,
  SkinInputOptions,
  SkinInputParts,
  SkinLabel,
  SkinLabelLook,
  SkinLabelOptions,
  SkinLayout,
  SkinLength,
  SkinList,
  SkinListContent,
  SkinListLook,
  SkinListOptions,
  SkinListWork,
  SkinMeasureText,
  SkinMotion,
  SkinMotionStep,
  SkinMotionTrack,
  SkinNatural,
  SkinPages,
  SkinPagesLook,
  SkinPagesOptions,
  SkinPart,
  SkinPartOptions,
  SkinPicture,
  SkinPictureLook,
  SkinPictureOptions,
  SkinPlace,
  SkinPopup,
  SkinPopupMove,
  SkinPopupOptions,
  SkinPopupStyle,
  SkinPopups,
  SkinPressState,
  SkinRadio,
  SkinRadioOptions,
  SkinRangeLook,
  SkinRow,
  SkinRowParts,
  SkinScreenOptions,
  SkinScroll,
  SkinScrollBar,
  SkinScrollBarOptions,
  SkinScrollBarParts,
  SkinScrollLook,
  SkinScrollOptions,
  SkinScrollParts,
  SkinShape,
  SkinShapeLook,
  SkinShapeOptions,
  SkinSize,
  SkinSlice,
  SkinSlider,
  SkinSliderLook,
  SkinSliderOptions,
  SkinSliderParts,
  SkinTabs,
  SkinTabsOptions,
  SkinTextStyle,
  SkinToastOptions,
  SkinToasts,
  SkinToggle,
  SkinToggleLook,
  SkinToggleOptions,
  SkinTyping,
  SkinUi,
  SkinUiOptions,
  SkinWordOptions,
  TextRun
} from './skin.js';
