// SPDX-License-Identifier: Apache-2.0
import { createEngine, Sprite } from '@egret/engine';
import {
  AnimationMixer3D, Mesh3D, Scene3D, createAmbientLight3D, createPerspectiveCamera3D,
  createPlaneGeometry3D, createStandardMaterial3D
} from '@egret/engine/world3d';
import { createPortableWorld3D, loadPortableGlb } from '@egret/native-world3d';

export async function openGame(host) {
  const width = 160, height = 120;
  const engine = await createEngine({host});
  const scope = engine.createScope();
  async function dispose() {
    try { scope.dispose(); } finally { await engine.dispose(); }
  }
  try {
    const model = scope.use(await loadPortableGlb(host.assets,'pennant.egret-model'));
    const scene = new Scene3D();
    scene.background = [0.006048833,0.009134059,0.019382361];
    const camera = createPerspectiveCamera3D({fov:53.13010235415598,aspect:width/height,near:0.1,far:20});
    camera.setPosition(0,0,3);
    const backGeometry = scope.use(createPlaneGeometry3D({width:2.6,height:1.8}));
    const backMaterial = scope.use(createStandardMaterial3D({color:0x2048e8}));
    const back = new Mesh3D(backGeometry,backMaterial).setPosition(0,0,-0.2);
    scene.addChild(model.scene);
    scene.addChild(back);
    scene.addChild(createAmbientLight3D({intensity:1,color:0xffffff}));
    let bones = 0;
    model.scene.traverse(node => {
      if (node.skeleton) { bones = node.skeleton.bones.length; node.renderOrder = -1; }
    });
    const mixer = new AnimationMixer3D(model.scene);
    const action = mixer.clipAction(model.animations[0]).play();
    action.paused = true;
    // Sample the file's real animation at named gameplay states. Stable poses
    // make the app's background/foreground pixel comparison deterministic.
    let bent = false, shiftedCamera = false, narrowBackdrop = false;
    function pose() { action.time = bent ? action.clip.duration : 0; mixer.update(0); }
    function input(event) {
      if (event.type !== 'down') return;
      if (event.x >= 128 && event.y < 30) {
        shiftedCamera = !shiftedCamera;
        camera.setPosition(shiftedCamera ? 0.2 : 0,0,3);
      } else if (event.x >= 128 && event.y >= 90) {
        narrowBackdrop = !narrowBackdrop;
        // Edit the right-hand edge of the original plane. This is a real
        // geometry replacement on the wire, unlike moving the mesh or camera.
        const position = backGeometry.getAttribute('position');
        for (let x = 0; x < position.data.length; x += 3) {
          if (position.data[x] > 0) position.data[x] = narrowBackdrop ? 0.8 : 1.3;
        }
        position.touch();
      } else {
        bent = !bent;
        pose();
      }
    }
    pose();
    const hud = scope.use(new Sprite());
    engine.stage.addChild(hud);
    hud.graphics.beginFill(0xf3a051).drawRect(8,8,22,12).endFill();
    return {
      width,height,pages:model.pages,
      world3D:createPortableWorld3D(() => ({scene,camera}),{skinning:true,residentGeometry:true}),
      input,
      capture() { return engine.captureSharedFrame({width,height,clearAlpha:0,outputAlpha:'premultiplied'}); },
      async close() {
        const geometry = model.geometries[0];
        const receipt = {bones,clips:model.animations.length,vertices:geometry.vertexCount,indices:geometry.drawCount,
          pages:model.pages.length,pose:bent?'bent':'neutral'};
        action.stop();
        await dispose();
        const disposed = geometry.isDisposed && model.textures[0].isDisposed && backGeometry.isDisposed && backMaterial.isDisposed;
        return {releases:Number(disposed),skinReceipt:{...receipt,disposed}};
      }
    };
  } catch (error) { await dispose(); throw error; }
}
