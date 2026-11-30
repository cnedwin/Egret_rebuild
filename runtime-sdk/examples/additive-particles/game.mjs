// SPDX-License-Identifier: Apache-2.0
import {Sprite} from '@egret/engine';
import {InstancedMesh3D,Mesh3D,Scene3D,createPlaneGeometry3D,createPerspectiveCamera3D,createUnlitMaterial3D} from '@egret/engine/world3d';
import {defineSharedGame,openSharedGame} from '@egret/native-game';
import {createPortableWorld3D} from '@egret/native-world3d';

export const WIDTH=960,HEIGHT=640;
export const game=defineSharedGame({
  width:WIDTH,height:HEIGHT,
  requires:['ui','input.touch','world3d','world3d.composable','world3d.composableParticles'],
  create({engine,scope,state}) {
    const scene=new Scene3D();scene.background=[0,0,0];
    const camera=createPerspectiveCamera3D({aspect:1.5,fov:60,near:.1,far:30}).setPosition(0,0,6);
    const geometry=scope.use(createPlaneGeometry3D({width:1.8,height:1.8}));
    const object=(material,x,z)=>{
      const mesh=new Mesh3D(geometry,scope.use(material)).setPosition(x,0,z);
      mesh.castShadow=false;scene.addChild(mesh);return mesh;
    };
    object(createUnlitMaterial3D({color:[0,1,0]}),2,1);
    const particles=scene.addChild(new InstancedMesh3D(geometry,scope.use(createUnlitMaterial3D({
      color:[1,0,0],alphaMode:'blend',blending:'additive',depthWrite:false
    })),3,4));
    particles.castShadow=false;particles.renderOrder=10;
    const ordinary=object(createUnlitMaterial3D({color:[0,0,1],alphaMode:'blend',opacity:.25,depthWrite:false}),0,-1);
    ordinary.renderOrder=20;
    for(let i=0;i<3;i++){
      particles.setTransformAt(i,[2*(i-1),0,0]);particles.setColorAt(i,1,1,1,i/2);
    }
    const button=engine.stage.addChild(scope.use(new Sprite()));
    let dim=false,forward=false;
    function publish() {
      button.graphics.clear();
      button.graphics.beginFill(dim?0xffa070:0x924c35).drawRoundRect(32,24,150,80,18).endFill();
      button.graphics.beginFill(forward?0x86ffbe:0x35634f).drawRoundRect(208,24,150,80,18).endFill();
      state?.({dim,forward,groups:1,particles:3});
    }
    publish();
    return {
      world3D:()=>({scene,camera}),
      input(event){
        if(event.type!=='down'||event.y<24||event.y>=104)return;
        if(event.x>=32&&event.x<182) {
          dim=!dim;particles.setColorAt(1,1,1,1,dim?.25:.5);
        } else if(event.x>=208&&event.x<358) {
          forward=!forward;particles.setTransformAt(2,[2,0,forward?2:0]);
        } else return;
        publish();
      },
      close(){scene.removeChildren();}
    };
  }
});
export function openGame(host,{world3D={kind:'native',compose:view=>createPortableWorld3D(view,{
  composableWorld3D:true,composableParticles:true,residentGeometry:true,streamGeometry:true
})},...options}={}) {
  return openSharedGame(game,host,{...options,world3D});
}
