// SPDX-License-Identifier: Apache-2.0
import { Sprite } from '@egret/engine';
import {
  Scene3D, Object3D, Mesh3D, Texture3D, createPerspectiveCamera3D,
  createAmbientLight3D, createDirectionalLight3D, createPlaneGeometry3D,
  createBoxGeometry3D, createStandardMaterial3D, mat4Compose, quatFromEuler
} from '@egret/engine/world3d';
import { defineSharedGame, openSharedGame } from '@egret/native-game';
import { createPortableWorld3D, loadPortableGlb } from '@egret/native-world3d';
import { describeModel, batchModels, addModel } from './asset-models.mjs';

export const WIDTH = 960, HEIGHT = 540;
const count = 16, slot = [-.5, 0, -.5, .5, 1.45, .5];

// A fixed, authored-data-independent alpha pattern makes order/occlusion observable
// without browser Canvas or nondeterministic weathering. Its material follows FPS's stencil.
function signSource() {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; ++y) for (let x = 0; x < size; ++x) {
    const i = (y * size + x) * 4;
    const border = x < 3 || x > 60 || y < 3 || y > 60;
    const scratch = (x * 19 + y * 31) % 59 === 0;
    const stripe = (x > 7 && x < 16) || (y > 27 && y < 36) || (x > 46 && x < 55);
    data.set([255, 255, 255, border || scratch ? 0 : stripe ? 224 : 112], i);
  }
  return { width: size, height: size, data };
}

export const game = defineSharedGame({
  width: WIDTH, height: HEIGHT,
  requires: ['assets', 'ui', 'input.touch', 'world3d', 'world3d.instancing', 'world3d.mixedMaterials'],
  async create({ engine, scope, assets, signal, state }) {
    const asset = scope.use(await loadPortableGlb(assets, 'barrel.egret-model', {
      firstPage: 200, signal, streamGeometry: true
    }));
    const model = describeModel(asset.scene), scene = new Scene3D();
    const camera = createPerspectiveCamera3D({ fov: 49, near: .2, far: 80 });
    scene.background = [.025, .04, .06];
    scene.addChild(createAmbientLight3D({ intensity: .85 }));
    const light = createDirectionalLight3D({ intensity: 1.4, color: 0xffffff });
    light.setPosition(4, 8, 9).lookAt(0, 0, 0);
    scene.addChild(light);

    const batch = new Object3D(), plain = new Object3D();
    scene.addChild(batch); scene.addChild(plain);
    const placements = Array.from({ length: count }, (_, i) => ({
      slot, at: [(i % 4 - 1.5) * 1.65, 0, (Math.floor(i / 4) - 1.5) * 1.65], yaw: (i % 4) * .17
    }));
    batchModels(batch, model, placements, { shadow: false });
    const groups = batch.children.slice();
    const firstMatrices = groups.map(mesh => mesh.instanceMatrices.slice(0, 16));
    const copies = placements.map(({ at, yaw }) => {
      const parent = new Object3D();
      parent.setMatrix(mat4Compose(new Float32Array(16), at, quatFromEuler(new Float32Array(4), 0, yaw, 0), [1, 1, 1]));
      addModel(parent, model, slot, { shadow: false });
      plain.addChild(parent);
      return parent;
    });

    const source = signSource(), texture = scope.use(new Texture3D(source));
    const plane = scope.use(createPlaneGeometry3D({ width: 6, height: 2.2 }));
    const red = scope.use(createStandardMaterial3D({
      color: [1, .12, .05], map: texture, alphaMode: 'blend', depthWrite: false,
      opacity: .65, roughness: .9, side: 'double'
    }));
    const blue = scope.use(createStandardMaterial3D({
      color: [.05, .2, 1], map: texture, alphaMode: 'blend', depthWrite: false,
      opacity: .65, roughness: .9, side: 'double'
    }));
    // Insert near first deliberately: the ordinary transparent list, not insertion
    // order, determines blending; turning the camera reverses that order.
    const near = new Mesh3D(plane, red).setPosition(-.45, 1.05, .95);
    const far = new Mesh3D(plane, blue).setPosition(.45, 1.05, -.95);
    near.castShadow = far.castShadow = false;
    scene.addChild(near); scene.addChild(far);

    const cover = scope.use(createBoxGeometry3D({ width: .55, height: 2.5, depth: .55 }));
    const coverMaterial = scope.use(createStandardMaterial3D({ color: [.55,.56,.58], roughness: .9 }));
    const blocker = new Mesh3D(cover, coverMaterial).setPosition(0, 1.25, 2.9);
    blocker.castShadow = false; scene.addChild(blocker);

    let instanced = true, angle = 0, dim = false, shifted = false, signs = true, steps = 0;
    const controls = engine.stage.addChild(scope.use(new Sprite()));
    const colors = [0x39b9db, 0x85a66b, 0xd9a151, 0xa898dd, 0xda837a];
    for (let index = 0; index < colors.length; index++) {
      const button = controls.addChild(scope.use(new Sprite()));
      button.graphics.beginFill(colors[index]).drawRect(index * 192 + 8, 490, 176, 38).endFill();
    }
    const label = controls.addChild(scope.use(new Sprite()));
    function sync() {
      batch.visible = instanced; plain.visible = !instanced;
      for (let i = 0; i < groups.length; ++i) {
        const matrix = new Float32Array(firstMatrices[i]);
        if (shifted) matrix[13] += .50;
        groups[i].setMatrixAt(0, matrix);
      }
      const at = [...placements[0].at]; if (shifted) at[1] += .50;
      copies[0].setMatrix(mat4Compose(new Float32Array(16), at,
        quatFromEuler(new Float32Array(4), 0, placements[0].yaw, 0), [1, 1, 1]));
      camera.setPosition(0, 4.5, angle ? -13 : 13).lookAt(0, .85, 0);
      red.opacity = dim ? .25 : .65;
      near.visible = far.visible = signs;
      label.graphics.clear();
      [instanced, Boolean(angle), dim, shifted, signs].forEach((on, i) =>
        label.graphics.beginFill(on ? 0x163944 : 0xe7e8e9).drawRect(i * 192 + 18, 499, on ? 46 : 22, 20).endFill());
      state({ mode: instanced ? 'instanced' : 'plain', angle, dim, shifted, signs, steps,
        modelParts: groups.length, count });
    }
    sync();
    const pages = Object.freeze([...asset.pages, {
      slot: 190, source, width: source.width, height: source.height, pixels: () => source.data, worldColor: true
    }]);
    return {
      world3D: () => ({ scene, camera }), worldPages: () => pages,
      input(event) {
        if (event.type !== 'down' || event.y < 490 || event.y > 528) return;
        switch (Math.min(4, Math.floor(event.x / 192))) {
          case 0: instanced = !instanced; break;
          case 1: angle ^= 1; break;
          case 2: dim = !dim; break;
          case 3: shifted = !shifted; break;
          case 4: signs = !signs; break;
        }
        ++steps; sync();
      },
      close() { scene.removeChildren(); }
    };
  }
});
export function openGame(host, { world3D = { kind: 'native', compose: view =>
  createPortableWorld3D(view, { instancing: true, transparentMaterials: true, residentGeometry: true, streamGeometry: true }) }, ...options } = {}) {
  return openSharedGame(game, host, { ...options, world3D });
}
