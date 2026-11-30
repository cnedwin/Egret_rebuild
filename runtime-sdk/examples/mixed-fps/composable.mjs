// SPDX-License-Identifier: Apache-2.0
import {Sprite} from '@egret/engine';
import {Mesh3D,Texture3D,createPlaneGeometry3D,createUnlitMaterial3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {defineSharedGame,openSharedGame} from '@egret/native-game';
import {createPortableWorld3D} from '@egret/native-world3d';
import {game as base,WIDTH,HEIGHT} from './game.mjs';

export {WIDTH,HEIGHT};
export const game=defineSharedGame({
  ...base,
  requires:[...base.requires.filter(id=>id!=='world3d.mixedMaterials'),'world3d.composable'],
  async create(services) {
    let latest,visible=false;
    const publish=()=>services.state?.({...latest,cutout:visible});
    const existing=await base.create({...services,state:value=>{latest=value;publish();}});
    const {scope,engine}=services;
    const {scene}=existing.world3D();
    const source={width:2,height:2,data:new Uint8Array([
      255,255,255,64,255,255,255,192,
      255,255,255,192,255,255,255,64
    ])};
    const map=scope.use(new Texture3D(source,{flipY:false}));
    const geo=scope.use(createPlaneGeometry3D({width:1.5,height:1.5}));
    const cutoff=scope.use(createUnlitMaterial3D({color:[1,.15,.08],map,alphaMode:'mask',alphaCutoff:.9,side:'double'}));
    const lamp=scope.use(createStandardMaterial3D({color:[.12,.4,1],alphaMode:'blend',opacity:.4,blending:'additive',side:'double'}));
    const cut=new Mesh3D(geo,cutoff).setPosition(-2,1.7,3);
    const glow=new Mesh3D(geo,lamp).setPosition(-2,1.7,3.1);
    cut.castShadow=glow.castShadow=false;
    scene.addChild(cut);scene.addChild(glow);
    const button=engine.stage.addChild(scope.use(new Sprite()));
    const updateButton=()=>{
      button.graphics.clear();button.graphics.beginFill(visible?0x36a349:0xff7b69).drawRect(8,8,80,34).endFill();
    };
    updateButton();
    const pages=Object.freeze([...existing.worldPages(),{slot:191,source,width:2,height:2,pixels:()=>source.data,worldColor:true}]);
    return {
      ...existing,
      worldPages:()=>pages,
      input(event) {
        if(event.type==='down'&&event.x>=8&&event.x<88&&event.y>=8&&event.y<42) {
          visible=!visible;cutoff.alphaCutoff=visible?.15:.9;updateButton();publish();return;
        }
        existing.input?.(event);
      }
    };
  }
});
export function openGame(host,{world3D={kind:'native',compose:view=>createPortableWorld3D(view,{
  composableWorld3D:true,residentGeometry:true,streamGeometry:true
})},...options}={}) {
  return openSharedGame(game,host,{...options,world3D});
}
