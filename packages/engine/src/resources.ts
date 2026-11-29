// SPDX-License-Identifier: Apache-2.0
/** Optional metadata assembly; importing it creates no provider or CPU value. */
export { createManifestAssetBinding } from './assets/manifestResourceState.js';
export { createContentLoader } from './content/contentLoader.js';
export type {
  ContentBinding,
  ContentProviders,
  ContentProviderFactory,
  ContentGroup,
  ContentLoader
} from './content/contentTypes.js';
export type {
  ManifestBinding,
  ManifestAssetBinding,
  ManifestAssetGroup,
  ManifestGroupOptions
} from './assets/manifestResourceTypes.js';
export { createFontContentLoader } from './content/fontContentLoader.js';
export type {
  FontContentBinding,
  FontContentAsset,
  FontContentGroup,
  FontContentLoader,
  FontContentProviderFactory
} from './content/fontContentTypes.js';
