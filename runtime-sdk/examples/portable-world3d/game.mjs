// SPDX-License-Identifier: Apache-2.0
import { Texture3D, loadGltf3D } from '@egret/engine/world3d';
import { openGateView } from './gate-view.mjs';

// The original gate mesh and its two-colour paint ship as ordinary named assets.
export async function openGame(host) {
  const [glb, rgba] = await Promise.all([
    host.assets.readBytes('gate.glb'), host.assets.readBytes('paint.rgba')
  ]);
  if (rgba.length !== 8 * 8 * 4) throw new Error('Invalid gate paint dimensions');
  return openGateView(host, async scope => {
    const model = scope.use(await loadGltf3D(glb));
    const source = { width: 8, height: 8, data: rgba };
    const paint = scope.use(new Texture3D(source));
    return {
      geometry: model.geometries[0], paint,
      pages: [{ slot: 1, source, width: 8, height: 8, pixels: () => rgba, worldColor: true }]
    };
  });
}
