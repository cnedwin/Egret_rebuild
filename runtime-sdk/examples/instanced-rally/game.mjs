// SPDX-License-Identifier: Apache-2.0
import {Sprite} from '@egret/engine';
import {Scene3D,Object3D,createPerspectiveCamera3D,createAmbientLight3D,createDirectionalLight3D,mat4Compose} from '@egret/engine/world3d';
import {defineSharedGame,openSharedGame} from '@egret/native-game';
import {createPortableWorld3D,loadPortableGlb} from '@egret/native-world3d';
import {describeTrackModel,createTrackModelBatch,addTrackModel} from './track-models.mjs';

export const WIDTH=960,HEIGHT=540;
const capacity=32,slot=[-0.8,0,-1.2,0.8,1.2,1.2];
export const game=defineSharedGame({width:WIDTH,height:HEIGHT,requires:['assets','ui','input.touch','world3d','world3d.instancing'],
  async create({engine,scope,assets,signal,state}) {
    const asset=scope.use(await loadPortableGlb(assets,'panda-kart.egret-model',{firstPage:200,signal,streamGeometry:true}));
    const model=describeTrackModel(asset.scene),scene=new Scene3D(),camera=createPerspectiveCamera3D({fov:48,near:.2,far:120});
    scene.background=[.035,.055,.075];
    scene.addChild(createAmbientLight3D({intensity:.8}));
    const light=createDirectionalLight3D({intensity:2,color:0xffffff});
    light.setPosition(6,10,8).lookAt(0,0,0);scene.addChild(light);
    const batched=new Object3D(),plain=new Object3D();
    scene.addChild(batched);scene.addChild(plain);
    const instances=createTrackModelBatch(batched,model,slot,capacity,{shadow:false});
    const copies=[],positions=[],turns=[];
    for(let i=0;i<capacity;i++){
      const at=[(i%8-3.5)*2.7,0,(Math.floor(i/8)-1.5)*3.4],angle=(i%4)*.14;
      const rotation=[0,Math.sin(angle/2),0,Math.cos(angle/2)];
      positions.push(at);turns.push(rotation);
      instances.setTransformAt(i,at,rotation,1);
      const parent=new Object3D().setMatrix(mat4Compose(new Float32Array(16),at,rotation,[1,1,1]));
      addTrackModel(parent,model,slot,{shadow:false});plain.addChild(parent);copies.push(parent);
    }
    let instanced=true,count=capacity,angle=0,offset=false,steps=0;
    const controls=engine.stage.addChild(scope.use(new Sprite()));
    for(const [x,color] of [[12,0x33a9d4],[252,0xc5a65f],[492,0x63b58e],[732,0xa794cf]]){
      const button=controls.addChild(scope.use(new Sprite()));
      button.graphics.beginFill(color,.9).drawRect(x,490,216,38).endFill();
    }
    const label=controls.addChild(scope.use(new Sprite()));
    function sync(){
      batched.visible=instanced;plain.visible=!instanced;
      instances.count=count;
      copies.forEach((child,i)=>child.visible=i<count);
      const at=[...positions[0]];if(offset)at[1]=.35;
      instances.setTransformAt(0,at,turns[0],1);
      copies[0].setMatrix(mat4Compose(new Float32Array(16),at,turns[0],[1,1,1]));
      camera.setPosition(angle?17:14,16,angle?15:19).lookAt(0,0,0);
      label.graphics.clear();
      const color=instanced?0x2cff99:0xffc44d;
      label.graphics.beginFill(color).drawRect(20,498,30,22).endFill();
      label.graphics.beginFill(0x1b2a31).drawRect(260,498,count/capacity*200,22).endFill();
      label.graphics.beginFill(0x1b2a31).drawRect(500,498,angle?44:22,22).endFill();
      label.graphics.beginFill(0x1b2a31).drawRect(740,498,offset?44:22,22).endFill();
      state({mode:instanced?'instanced':'plain',count,angle,offset,steps,modelParts:model.parts.length});
    }
    sync();
    return {world3D:()=>({scene,camera}),worldPages:()=>asset.pages,
      input(event){
        if(event.type!=='down'||event.y<490||event.y>528)return;
        if(event.x<240)instanced=!instanced;
        else if(event.x<480)count=count===capacity?16:capacity;
        else if(event.x<720)angle^=1;
        else offset=!offset;
        steps++;sync();
      },
      close(){scene.removeChildren();}
    };
  }
});
export function openGame(host,{world3D={kind:'native',compose:view=>createPortableWorld3D(view,{instancing:true,residentGeometry:true,streamGeometry:true})},...options}={}){
  return openSharedGame(game,host,{...options,world3D});
}
