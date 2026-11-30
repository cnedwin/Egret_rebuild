// SPDX-License-Identifier: Apache-2.0
import {Sprite} from '@egret/engine';
import {Mesh3D,createPlaneGeometry3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {defineSharedGame,openSharedGame} from '@egret/native-game';
import {createPortableWorld3D} from '@egret/native-world3d';
import {game as base,WIDTH,HEIGHT} from './composable-lighting.mjs';

export {WIDTH,HEIGHT};
export const game=defineSharedGame({
  ...base,requires:[...base.requires,'world3d.composableShadows'],
  async create(services) {
    let latest,shadowsOn=false;
    const publish=()=>services.state?.({...latest,shadowsOn});
    const existing=await base.create({...services,state:value=>{latest=value;publish();}});
    const {scene}=existing.world3D(),casters=[];
    let sun;
    scene.traverse(node=>{
      if(node.lightType==='directional'&&!sun)sun=node;
      if(node instanceof Mesh3D && !Array.isArray(node.material) && node.material.alphaMode!=='blend'){
        casters.push(node);node.receiveShadow=true;
      }
    });
    if(!sun)throw Error('Shadow fixture needs the prepared FPS directional light');
    Object.assign(sun.shadow,{mapSize:512,extent:8,near:.1,far:40,normalBias:.025,bias:.001,radius:1});
    const floor=new Mesh3D(services.scope.use(createPlaneGeometry3D({width:12,height:12})),
      services.scope.use(createStandardMaterial3D({color:[.44,.45,.48],roughness:.9})));
    floor.setRotation(-Math.PI/2,0,0).setPosition(0,-.025,0);
    floor.castShadow=false;floor.receiveShadow=true;scene.addChild(floor);
    const button=services.engine.stage.addChild(services.scope.use(new Sprite()));
    function update(){
      sun.castShadow=shadowsOn;for(const mesh of casters)mesh.castShadow=shadowsOn;
      button.graphics.clear();button.graphics.beginFill(shadowsOn?0x36a349:0x832c98).drawRect(192,8,80,34).endFill();
      publish();
    }
    update();
    return {...existing,world3D:()=>({...existing.world3D(),shadows:{mapSize:512}}),input(event){
      if(event.type==='down'&&event.x>=192&&event.x<272&&event.y>=8&&event.y<42){
        shadowsOn=!shadowsOn;update();return;
      }
      existing.input?.(event);
    }};
  }
});
export function openGame(host,{world3D={kind:'native',compose:view=>createPortableWorld3D(view,{
  composableWorld3D:true,composableLighting:true,composableShadows:true,residentGeometry:true,streamGeometry:true
})},...options}={}) {
  return openSharedGame(game,host,{...options,world3D});
}
