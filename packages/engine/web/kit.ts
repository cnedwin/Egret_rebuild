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
