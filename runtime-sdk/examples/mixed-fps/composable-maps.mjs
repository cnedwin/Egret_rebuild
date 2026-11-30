// SPDX-License-Identifier: Apache-2.0
import {Sprite} from '@egret/engine';
import {Mesh3D,Texture3D,createPlaneGeometry3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {defineSharedGame,openSharedGame} from '@egret/native-game';
import {createPortableWorld3D} from '@egret/native-world3d';
import {game as base,WIDTH,HEIGHT} from './composable-shadow.mjs';

export {WIDTH,HEIGHT};
export const game=defineSharedGame({
  ...base,requires:[...base.requires,'world3d.composablePbrMaps'],
  async create(services) {
    let latest,mapsOn=false;
    const publish=()=>services.state?.({...latest,mapsOn});
    const existing=await base.create({...services,state:value=>{latest=value;publish();}});
    const {scope,engine}=services;
    const {scene}=existing.world3D();
    // Authentic FPS assets remain unchanged; two tiny authored pages isolate
    // the color-space distinction and ambient-only occlusion in a stable view.
    const emissionSource={width:1,height:1,data:new Uint8Array([48,154,240,255])};
    const aoSource={width:1,height:1,data:new Uint8Array([40,0,0,255])};
    const emission=scope.use(new Texture3D(emissionSource,{flipY:false,colorSpace:'srgb'}));
    const ao=scope.use(new Texture3D(aoSource,{flipY:false,colorSpace:'linear'}));
    const material=scope.use(createStandardMaterial3D({color:[.45,.45,.45],emissive:[.5,.5,.5],roughness:1,metallic:0,side:'double'}));
    const plate=new Mesh3D(scope.use(createPlaneGeometry3D({width:1.8,height:1.8})),material).setPosition(1.8,1.7,3);
    plate.castShadow=false;scene.addChild(plate);
    const button=engine.stage.addChild(scope.use(new Sprite()));
    function update(){
      material.emissiveMap=mapsOn?emission:undefined;
      material.occlusionMap=mapsOn?ao:undefined;
      material.occlusionStrength=.8;
      material.touch(); // Map presence changes the browser shader variant.
      button.graphics.clear();button.graphics.beginFill(mapsOn?0x36a349:0x832c98).drawRect(284,8,80,34).endFill();
      publish();
    }
    update();
    const pages=Object.freeze([...existing.worldPages(),
      {slot:192,source:emissionSource,width:1,height:1,pixels:()=>emissionSource.data,worldColor:true},
      {slot:193,source:aoSource,width:1,height:1,pixels:()=>aoSource.data,worldData:true}]);
    return {...existing,worldPages:()=>pages,input(event){
      if(event.type==='down'&&event.x>=284&&event.x<364&&event.y>=8&&event.y<42){
        mapsOn=!mapsOn;update();return;
      }
      existing.input?.(event);
    }};
  }
});
export function openGame(host,{world3D={kind:'native',compose:view=>createPortableWorld3D(view,{
  composableWorld3D:true,composableLighting:true,composableShadows:true,composablePbrMaps:true,residentGeometry:true,streamGeometry:true
})},...options}={}) {
  return openSharedGame(game,host,{...options,world3D});
}
