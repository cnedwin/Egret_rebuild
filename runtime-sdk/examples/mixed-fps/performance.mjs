// SPDX-License-Identifier: Apache-2.0
// Controlled composition of the already-qualified FPS shared-game fixture.
// Both hosts use the same game logic and assets, not separately authored scenes.
import {defineSharedGame,openSharedGame} from '@egret/native-game';
import {createPortableWorld3D} from '@egret/native-world3d';
import {game as base,WIDTH,HEIGHT} from './composable-maps.mjs';
export {WIDTH,HEIGHT};
export const game=defineSharedGame({ ...base,
  async create(services) {
    let latest;
    const instance=await base.create({...services,state:value=>{latest=value;}});
    const {camera}=instance.world3D();
    camera.aspect=WIDTH/HEIGHT;camera.updateProjectionMatrix();
    // Enable the same real shadow, lighting/fog, map and cutout paths once.
    for(const x of [48,140,232,324]) instance.input({type:'down',x,y:24,id:1,dx:0,dy:0});
    const quality=Object.freeze({...latest,logicalWidth:WIDTH,logicalHeight:HEIGHT,shadowMapSize:512,cameraAspect:WIDTH/HEIGHT});
    if(!quality.lit||!quality.shadowsOn||!quality.mapsOn||!quality.cutout) throw Error('QA quality toggles were not applied');
    let moving=true, startTime;
    services.state({...quality,moving});
    function pose(elapsed){
      const a=(elapsed%16000)*2*Math.PI/16000;
      camera.setPosition(13*Math.sin(a),4.5,13*Math.cos(a)).lookAt(0,.85,0);
    }
    pose(0);
    return {...instance,
      update(elapsed){instance.update?.(elapsed);startTime??=elapsed;if(moving)pose(elapsed-startTime);},
      input(e){if(e.type!=='down')return;moving=!moving;if(!moving)pose(0);else startTime=undefined;services.state({...quality,moving});},
      close(){return instance.close?.();}
    };
  }
});
export function openGame(host,{world3D={kind:'native',compose:view=>createPortableWorld3D(view,{
  composableWorld3D:true,composableLighting:true,composableShadows:true,composablePbrMaps:true,residentGeometry:true,streamGeometry:true
})},...options}={}) {return openSharedGame(game,host,{...options,world3D});}
