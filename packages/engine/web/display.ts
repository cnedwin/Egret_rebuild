// SPDX-License-Identifier: Apache-2.0
// Only the explicit snapshot factory connects the browser readers. The display API stays host-neutral.
import { createRenderTexture2D as createTarget, type RenderTexture2D } from '#egret-display';
import { targetReaders, targetReadbackBytes } from './shared/targetReaders.js';

export * from '#egret-display';

/** Capture a display subtree as a texture. Only an explicit readPixels call loads the pixel readers. */
export function createRenderTexture2D(...args: Parameters<typeof createTarget>): RenderTexture2D {
  const target = createTarget(...args);
  targetReaders.bytes ??= targetReadbackBytes;
  targetReaders.load ??= () => import('./shared/targetReadback2D.js');
  return target;
}
