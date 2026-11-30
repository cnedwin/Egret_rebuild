// SPDX-License-Identifier: Apache-2.0
// Original bitmap mask frames: independent pixel oracles, real display
// capture, nonuniform physical scale, post-filter sampling and E3DB HUD.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Bitmap,Sprite,createAssetRef,createAssetType,createEngine,createImageData2D,createTexture,isTexture} from '@egret/engine';
import {Scene3D,Mesh3D,createPerspectiveCamera3D,createPlaneGeometry3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {captureHost} from '../scene/scene.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';

export async function writeMaskFixtures(dir){
  const engine=await createEngine({host:captureHost()}),scope=engine.createScope();
  const cases=[];
  function source(name,width,height,pixels){
    const bytes=Uint8Array.from(pixels),image=createImageData2D({width,height,pixels:bytes});
    writeFileSync(join(dir,name),bytes);
    return {image,name,width,height,bytes};
  }
  const mask1=source('effect-mask.rgba',2,2,[255,0,10,255,0,255,12,128,25,80,255,0,221,15,7,64]);
  const mask2=source('effect-mask-blur.rgba',2,1,[134,41,222,0,0,23,158,255]);
  writeFileSync(join(dir,'effect-mask-empty.rgba'),new Uint8Array(16));
  try{
    const type=createAssetType('metal-effect-mask',isTexture),sources=new Map([['mask1',mask1.image],['mask2',mask2.image]]);
    engine.assets.register(type,{load:ref=>createTexture(sources.get(ref.id)),dispose:value=>value.dispose()});
    const leases=await engine.createAssetGroup(scope,[...sources.keys()].map(id=>createAssetRef(type,id))).ready;
    const masks=leases.map(lease=>scope.use(new Bitmap(lease)));
    const sprite=engine.stage.addChild(scope.use(new Sprite()));
    const rect={x:0,y:0,width:4,height:4};
    sprite.graphics.beginFill(0xffffff).drawRect(0,0,4,4).endFill();
    sprite.renderEffect={alphaMask:masks[0],maskRect:rect};
    sprite.x=2;sprite.y=2;
    const rgb=(x,y,r,g=r,b=r,tolerance=2)=>[x,y,r,g,b,tolerance];
    const options={width:8,height:8,clearColor:0,clearAlpha:1,outputAlpha:'opaque'};
    function capture(id,mask,hud=false) {
      const frame=engine.captureSharedFrame(hud?{...options,clearAlpha:0,outputAlpha:'premultiplied'}:options);
      const entry=frame.commands.find(command=>command.reason==='effect-enter');
      assert.equal(frame.pages[entry.effect.maskPageIndex].source,mask.image);
      return encodeProjectFrame(frame,id,new Map([[mask.image,1]]),{alphaMask:true});
    }
    function add(name,mask,physical,probes,extra={}){
      const frame=capture(cases.length+1,mask);
      assert.equal(Buffer.from(frame).toString('ascii',0,4),'EGR6');
      assert.equal(new DataView(frame.buffer,frame.byteOffset,frame.byteLength).getUint32(28,true)&8,8);
      writeFileSync(join(dir,name+'.bin'),frame);
      cases.push({name,file:mask.name,pageWidth:mask.width,pageHeight:mask.height,
        width:physical[0],height:physical[1],probes,...extra});
    }
    add('effect-mask-basic',mask1,[8,8],[rgb(0,0,0),rgb(2,2,255),rgb(4,2,188),rgb(2,4,0),rgb(4,4,137),
      rgb(6,4,0),rgb(4,6,0)],{replacement:true});
    // A constant-alpha color matrix would repaint a zero-alpha source. The
    // mask must remain authoritative even after this effect generates alpha.
    const opaqueRed=[0,0,0,0,255, 0,0,0,0,0, 0,0,0,0,0, 0,0,0,0,255];
    sprite.renderEffect={alphaMask:masks[0],maskRect:rect,colorMatrix:opaqueRed};
    add('effect-mask-after-matrix',mask1,[8,8],[rgb(0,0,0),rgb(2,2,255,0,0),rgb(4,2,188,0,0),
      rgb(2,4,0),rgb(4,4,137,0,0),rgb(6,4,0)]);
    sprite.renderEffect={alphaMask:masks[0],maskRect:rect};
    sprite.x=6;sprite.rotation=90;
    add('effect-mask-rotated',mask1,[16,8],[rgb(11,2,255),rgb(11,4,188),rgb(7,2,0),rgb(7,4,137),
      rgb(12,4,0),rgb(3,4,0)]);
    sprite.rotation=0;sprite.x=2;
    sprite.graphics.clear();
    sprite.graphics.beginFill(0xffffff).drawRect(1,1,1,1).endFill();
    sprite.renderEffect={alphaMask:masks[1],maskRect:rect,blurRadius:1};
    // The opaque source lies in the masked-out half. Only applying alpha
    // after blur exposes the otherwise invisible spread to the right.
    add('effect-mask-after-blur',mask2,[8,8],[rgb(3,3,0),rgb(4,2,94),rgb(4,3,94),rgb(4,4,94),rgb(5,3,0)]);
    sprite.graphics.clear();
    sprite.graphics.beginFill(0xffffff).drawRect(0,0,4,4).endFill();
    sprite.renderEffect={alphaMask:masks[0],maskRect:rect};
    sprite.x=0;sprite.y=0;
    const scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:55,aspect:1,near:.1,far:40});
    camera.setPosition(0,0,8).lookAt(0,0,0);scene.background=[0,0,1];
    // Keep actual resident World geometry outside the masked HUD.
    const geometry=createPlaneGeometry3D({width:2,height:2}),material=createUnlitMaterial3D({color:[0,1,0]});
    const mesh=new Mesh3D(geometry,material).setPosition(2.5,-2.5,0);
    scene.addChild(mesh);
    try{
      const view=createPortableWorld3D(()=>({scene,camera}),{composableWorld3D:true,instancing:true,
        transparentMaterials:true,residentGeometry:true,streamGeometry:true});
      const id=cases.length+1,hud=capture(id,mask1,true),packet=view.encode(hud,new Map(),1,-1);
      assert.equal(Buffer.from(packet).toString('ascii',0,4),'E3DB');
      function save(prefix,bytes){
        const count=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(168,true);
        writeFileSync(join(dir,prefix+'.bin'),bytes);
        for(let i=0;i<count;i++)writeFileSync(join(dir,prefix+'.batch'+i),view.geometryBatch(1,id,i));
        return count;
      }
      const name='effect-mask-world',batches=save(name,packet),recoveryBatches=save(name+'.recover',view.recover(1,id));
      cases.push({name,file:mask1.name,pageWidth:2,pageHeight:2,width:8,height:8,batches,recoveryBatches,world:true,
        probes:[rgb(0,0,255),rgb(2,0,188,188,255),rgb(0,2,0,0,255),rgb(2,2,137,137,255),
          rgb(4,0,0,0,255),rgb(0,4,0,0,255)]});
    }finally{scene.removeChild(mesh);geometry.dispose();material.dispose();}
  }finally{scope.dispose();await engine.dispose();}
  writeFileSync(join(dir,'effect-masks.json'),JSON.stringify(cases));
}
