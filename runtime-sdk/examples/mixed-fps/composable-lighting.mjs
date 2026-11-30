// SPDX-License-Identifier: Apache-2.0
import {Sprite} from '@egret/engine';
import {createDirectionalLight3D,createPointLight3D} from '@egret/engine/world3d';
import {defineSharedGame,openSharedGame} from '@egret/native-game';
import {createPortableWorld3D} from '@egret/native-world3d';
import {game as base,WIDTH,HEIGHT} from './composable.mjs';

export {WIDTH,HEIGHT};
export const game=defineSharedGame({
  ...base,requires:[...base.requires,'world3d.composableLighting'],
  async create(services) {
    let latest,lit=false;
    const publish=()=>services.state?.({...latest,lit});
    const existing=await base.create({...services,state:value=>{latest=value;publish();}});
    const {scene}=existing.world3D();
    const fill=createDirectionalLight3D({color:[.12,.35,1],intensity:1.6});
    fill.setPosition(-4,6,5).lookAt(0,0,0);
    const point=createPointLight3D({color:[1,.1,.05],intensity:26,range:12});
    point.setPosition(2,2.5,3);
    const indicator=services.engine.stage.addChild(services.scope.use(new Sprite()));
    function update(){
      if(lit){
        scene.addChild(fill);scene.addChild(point);
        scene.fog={kind:'exponential',density:.055,color:[.1,.14,.26]};
      }else{
        if(fill.parent)scene.removeChild(fill);
        if(point.parent)scene.removeChild(point);
        scene.fog=undefined;
      }
      indicator.graphics.clear();
      indicator.graphics.beginFill(lit?0x36a349:0x993399).drawRect(100,8,80,34).endFill();
      publish();
    }
    update();
    return {...existing,input(event){
      if(event.type==='down'&&event.x>=100&&event.x<180&&event.y>=8&&event.y<42){
        lit=!lit;update();return;
      }
      existing.input?.(event);
    }};
  }
});
export function openGame(host,{world3D={kind:'native',compose:view=>createPortableWorld3D(view,{
  composableWorld3D:true,composableLighting:true,residentGeometry:true,streamGeometry:true
})},...options}={}) {
  return openSharedGame(game,host,{...options,world3D});
}
