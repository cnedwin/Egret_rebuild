// SPDX-License-Identifier: Apache-2.0
import { World3DError } from '../../rendering/world3d/core3D.js';

/**
 * Resume a loading job in a task after the next animation callback. A timer alone
 * can run in the current desktop turn. Resolving inside the animation callback
 * can run the continuation before the loading picture is submitted.
 * Waits while animation is suspended. Abort on scene exit. No scan-out guarantee.
 */
export function yieldPreparationFrame3D(signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let frame: number | undefined;
    let task: ReturnType<typeof setTimeout> | undefined;
    function detach(): void {
      signal?.removeEventListener('abort', abort);
    }
    function abort(): void {
      detach();
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (task !== undefined) clearTimeout(task);
      reject(new World3DError('WORLD3D_RESOURCE_FAILED', 'preparation cancelled', signal?.reason));
    }
    if (signal?.aborted) return abort();
    if (typeof requestAnimationFrame !== 'function' || typeof cancelAnimationFrame !== 'function') {
      reject(new World3DError('WORLD3D_CONTEXT_UNAVAILABLE', 'preparation frame'));
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
    try {
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (signal?.aborted) return abort();
        try {
          task = setTimeout(() => {
            if (signal?.aborted) return abort();
            detach();
            resolve();
          }, 0);
        } catch (error) {
          detach();
          reject(error);
        }
      });
    } catch (error) {
      detach();
      reject(error);
    }
  });
}
