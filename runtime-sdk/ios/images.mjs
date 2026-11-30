// SPDX-License-Identifier: Apache-2.0
// Kept as a compatibility entry for existing iOS and Harmony source consumers.
import {createPortableImages} from '../project/portable-images.mjs';

export function createIosImages(bridge,lifetime,platform='iOS') {
  return createPortableImages(bridge,lifetime,platform);
}
