// SPDX-License-Identifier: Apache-2.0
import { createEngine, Sprite } from '@egret/engine';
import {
  Scene3D, Mesh3D, Texture3D, createPerspectiveCamera3D, createBoxGeometry3D,
  createStandardMaterial3D, createAmbientLight3D, createDirectionalLight3D, createPointLight3D
} from '@egret/engine/world3d';
import { createPortableWorld3D } from '../../project/portable-world3d.mjs';

// Original color and data textures make the advanced profile independent of game assets.
export async function openGame(host) {
  const width = 192, height = 128;
  const engine = await createEngine({host}), scope = engine.createScope();
  let closed;
  function close() {
    return closed ??= (async () => { try { scope.dispose(); } finally { await engine.dispose(); } })();
  }
  try {
    const image = (colors, slot, linear = false) => {
      const data = new Uint8Array(4 * 4 * 4);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++)
        data.set(colors[(y >> 1) * 2 + (x >> 1)], (y * 4 + x) * 4);
      const source = {width:4,height:4,data};
      const texture = scope.use(new Texture3D(source, {flipY:false,colorSpace:linear ? 'linear' : 'srgb'}));
      return {texture,page:Object.freeze({slot,source,width:4,height:4,pixels:()=>data.slice(),
        ...(linear ? {worldData:true} : {worldColor:true})})};
    };
    const paint = image([[35,210,231,255],[246,143,47,255],[246,143,47,255],[35,210,231,255]],1);
    const normals = image(Array(4).fill([128,128,255,255]),2,true);
    const roughness = image([[255,90,170,255],[255,160,40,255],[255,160,40,255],[255,90,170,255]],3,true);
    const pages = Object.freeze([paint.page,normals.page,roughness.page]);
    const scene = new Scene3D();
    scene.background = [0.008,0.02,0.035];
    scene.fog = {kind:'exponential',density:0.016,color:[0.008,0.02,0.035]};
    const camera = createPerspectiveCamera3D({fov:47,aspect:width/height,near:0.1,far:30});
    camera.setPosition(5,3.7,7).lookAt(0,0.25,0);
    const geometry = scope.use(createBoxGeometry3D());
    const floor = new Mesh3D(geometry,scope.use(createStandardMaterial3D({color:0x8b9c89,roughness:0.82})));
    floor.setScale(7,0.2,5).setPosition(0,-0.3,0);
    floor.castShadow=false;floor.receiveShadow=true;
    scene.addChild(floor);
    const front = scope.use(createStandardMaterial3D({
      color:0xffffff,map:paint.texture,normalMap:normals.texture,
      metallicRoughnessMap:roughness.texture,roughness:0.8,metallic:0.3
    }));
    const tower = new Mesh3D(geometry,front).setScale(1.5,1.8,1.5).setPosition(-1.1,0.7,0);
    tower.castShadow=true;tower.receiveShadow=true;
    scene.addChild(tower);
    const accent = new Mesh3D(geometry,scope.use(createStandardMaterial3D({color:0xa83a26,roughness:0.7,
      emissive:[0.14,0.03,0.01]}))).setScale(0.9,0.9,0.9).setPosition(1.2,0.25,0.3);
    accent.castShadow=true;accent.receiveShadow=true;
    scene.addChild(accent);
    const sun = createDirectionalLight3D({color:0xffeac9,intensity:2.2}).setPosition(-4,6,4).lookAt(0,0,0);
    sun.castShadow=true;
    sun.shadow.extent=7;sun.shadow.far=25;
    scene.addChild(sun);
    scene.addChild(createDirectionalLight3D({color:0x97c7ff,intensity:0.4}).setPosition(3,2,-4).lookAt(0,0,0));
    scene.addChild(createPointLight3D({color:0xff7433,intensity:8,range:5}).setPosition(2,1.8,2));
    scene.addChild(createAmbientLight3D({color:0xffffff,intensity:0.16}));
    const bar=scope.use(new Sprite()),effect=scope.use(new Sprite());
    engine.stage.addChild(bar);engine.stage.addChild(effect);
    bar.graphics.beginFill(0x1554a8).drawRect(7,7,42,9).endFill();
    // An isolated color-matrix HUD is composited over the 3D scene, not baked into it.
    effect.renderEffect={colorMatrix:[0,0,0,0,0, 1,0,0,0,0, 1,0,0,0,0, 0,0,0,1,0]};
    effect.graphics.beginFill(0xff0000).drawRect(8,20,18,7).endFill();
    const shadows = {mapSize:512};
    let moved=false;
    function change() {
      moved=!moved;
      camera.setPosition(moved?-5:5,3.7,7).lookAt(0,0.25,0);
      bar.x=moved?16:0;
    }
    return {width,height,pages,currentPages:()=>pages,
      world3D:createPortableWorld3D(()=>({scene,camera,shadows}),{advancedWorld3D:true, residentGeometry:true, streamGeometry:true}),
      input(event){if(event.type==='down')change();},
      capture(){return engine.captureSharedFrame({width,height,clearAlpha:0,outputAlpha:'premultiplied'});},
      close
    };
  } catch (error) {await close();throw error;}
}
