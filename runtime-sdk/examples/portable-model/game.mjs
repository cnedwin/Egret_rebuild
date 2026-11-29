// SPDX-License-Identifier: Apache-2.0
import { loadPortableGlb } from '@egret/native-world3d';
import { openGateView } from './gate-view.mjs';

const name = 'gate.egret-model';
export function openGame(host) {
  return openGateView(host, async scope => {
    // The acceptance fixture interrupts a real chunk request and reopens the
    // same file. A normal game simply performs the successful load below.
    const cancel = new AbortController();
    const reason = new Error('Leave the gate');
    let canceledAt, bytes = 0, chunks = 0;
    try {
      const early = await loadPortableGlb(host.assets, name, { signal: cancel.signal, onProgress(read) {
        if (read >= 131072 && canceledAt === undefined) {
          canceledAt = read;
          // Allow the reader to ask for the next segment before retiring it.
          Promise.resolve().then(() => cancel.abort(reason));
        }
      } });
      early.dispose();
      throw new Error('Gate cancellation failed');
    } catch (error) { if (error !== reason) throw error; }
    const model = scope.use(await loadPortableGlb(host.assets, name, { onProgress(read) { bytes = read; chunks++; } }));
    const geometry = model.geometries[0], paint = model.materials[0].map;
    return {
      geometry, paint, pages: model.pages,
      receipt: () => ({ model: name, canceledAt, bytes, chunks, vertices: geometry.vertexCount,
        indices: geometry.drawCount, pages: model.pages.length, disposed: geometry.isDisposed && paint.isDisposed })
    };
  });
}
