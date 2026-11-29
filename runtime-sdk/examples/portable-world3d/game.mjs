// SPDX-License-Identifier: Apache-2.0
import { createEngine, Sprite } from '@egret/engine';
import {
  Scene3D, Mesh3D, Texture3D, createAmbientLight3D, createPerspectiveCamera3D,
  createStandardMaterial3D, loadGltf3D
} from '@egret/engine/world3d';
import { createPortableWorld3D } from '@egret/native-world3d';

const width = 160;
const height = 120;

// The original gate mesh and its two-colour paint ship as ordinary named assets.
// Either read may be canceled by the host while the scene is opening.
export async function openGame(host) {
  const [glb, rgba] = await Promise.all([
    host.assets.readBytes('gate.glb'),
    host.assets.readBytes('paint.rgba')
  ]);
  if (rgba.length !== 8 * 8 * 4) throw new Error('Invalid gate paint dimensions');
  const engine = await createEngine({ host });
  const scope = engine.createScope();
  async function dispose() {
    try { scope.dispose(); } finally { await engine.dispose(); }
  }
  try {
    const model = scope.use(await loadGltf3D(glb));
    const geometry = model.geometries[0];
    const source = { width: 8, height: 8, data: rgba };
    const paint = scope.use(new Texture3D(source));
    const front = scope.use(createStandardMaterial3D({ map: paint, color: 0xffffff }));
    const back = scope.use(createStandardMaterial3D({ color: 0x2048e8 }));
    const scene = new Scene3D();
    scene.background = [0.006048833, 0.009134059, 0.019382361]; // sRGB #121826
    const camera = createPerspectiveCamera3D({ fov: 60, aspect: width / height, near: 0.1, far: 20 });
    camera.setPosition(0, 0, 4);
    const gate = new Mesh3D(geometry, front).setPosition(0, 0, 1).setScale(0.65);
    // Submit the nearer panel first. The rear panel must still lose the depth test.
    gate.renderOrder = -1;
    scene.addChild(gate);
    scene.addChild(new Mesh3D(geometry, back).setScale(1.3));
    scene.addChild(createAmbientLight3D({ intensity: 1, color: 0xffffff }));
    const hud = scope.use(new Sprite());
    engine.stage.addChild(hud);
    hud.graphics.beginFill(0xf3a051).drawRect(8, 8, 22, 12).drawRect(75, 44, 10, 3).endFill();

    return {
      width, height,
      pages: [{ slot: 1, source, width: 8, height: 8, pixels: () => rgba, worldColor: true }],
      world3D: createPortableWorld3D(() => ({ scene, camera })),
      input(event) {
        if (event.type === 'down') gate.setPosition(gate.position[0] === 0 ? 1.35 : 0, 0, 1);
      },
      capture() {
        return engine.captureSharedFrame({ width, height, clearAlpha: 0, outputAlpha: 'premultiplied' });
      },
      async close() {
        await dispose();
        return { releases: Number(geometry.isDisposed && paint.isDisposed) };
      }
    };
  } catch (cause) {
    await dispose();
    throw cause;
  }
}
