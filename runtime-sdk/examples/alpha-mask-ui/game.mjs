// SPDX-License-Identifier: Apache-2.0
import {Bitmap,Sprite,createImageData2D,createTexture,createAssetType,createAssetRef,isTexture} from '@egret/engine';
import {defineSharedGame,openSharedGame} from '@egret/native-game';

function maskImage(mode) {
  // Original two distinct alpha silhouettes. RGB is irrelevant to the mask.
  const width=32,height=32,pixels=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=Math.abs(x-15.5),v=Math.abs(y-15.5);
    const edge=mode ? 16-u-v*.72 : 15-Math.max(u,v)-Math.max(0,Math.min(u,v)-9);
    const alpha=Math.round(255*Math.max(0,Math.min(1,(edge+1)/2)));
    pixels.set([255,180,90,alpha],4*(y*width+x));
  }
  return createImageData2D({width,height,pixels});
}
function rect(scope,parent,color,x,y,w,h,alpha=1) {
  const sprite=parent.addChild(scope.use(new Sprite()));
  sprite.graphics.beginFill(color,alpha).drawRect(x,y,w,h).endFill();
  return sprite;
}
export const alphaMaskGame=defineSharedGame({
  width:360,height:640,clearColor:0x101827,
  requires:['ui','ui.alphaMask','input.touch'],
  async create({engine,scope,publishPage,state,capabilities}) {
    if(!capabilities.alphaMask)throw Error('Native alpha mask capability was not admitted');
    const pages=[maskImage(0),maskImage(1)],type=createAssetType('mask-panel',isTexture);
    engine.assets.register(type,{async load(ref){return createTexture(pages[Number(ref.id)]);},dispose(texture){texture.dispose();}});
    // The bitmaps are masks only: never add them to the display list. Their
    // image identities still belong to the project's explicit page table.
    const masks=[];
    for(let i=0;i<2;i++){
      const lease=scope.use(await engine.assets.acquire(createAssetRef(type,String(i))));
      masks.push(scope.use(new Bitmap(lease)));
    }
    const stage=engine.stage;
    rect(scope,stage,0x20304a,20,72,320,392);
    const panel=stage.addChild(scope.use(new Sprite()));
    panel.x=44;panel.y=104;
    rect(scope,panel,0x294e79,0,0,272,320);
    rect(scope,panel,0x39bcb2,8,10,256,80);
    for(let row=0;row<3;row++)for(let column=0;column<4;column++){
      const x=14+column*64,y=108+row*64;
      rect(scope,panel,0x142c4d,x,y,52,52);
      rect(scope,panel,[0xf0b65c,0x60c8de,0xd18be8][row],x+7,y+7,38,38,.9);
    }
    // Visible controls are outside the masked panel. Left swaps the page;
    // right toggles an affine scale/rotation and the composited blur.
    const left=rect(scope,stage,0x4fb898,30,506,142,82);
    const right=rect(scope,stage,0x6689de,188,506,142,82);
    rect(scope,left,0x102b35,32,534,138,8);rect(scope,right,0x182a51,190,534,138,8);
    let mode=0,tilted=false,replacements=0,staleReleased=false,publication=publishPage(17,pages[0]);
    function apply() {
      panel.x=tilted?70:44;panel.y=tilted?102:104;
      panel.scaleX=tilted?.88:1;panel.scaleY=tilted?.9:1;panel.rotation=tilted?6:0;
      panel.renderEffect={alphaMask:masks[mode],maskRect:{x:0,y:0,width:272,height:320},blurRadius:tilted?1:0};
      state({mode,tilted,replacements,staleReleased});
    }
    apply();
    return {
      input(event) {
        if(event.type!=='down' || event.y<506 || event.y>588)return;
        if(event.x>=30&&event.x<=172){
          const old=publication;mode=1-mode;publication=publishPage(17,pages[mode]);
          staleReleased=old.release();replacements++;
          if(staleReleased)throw Error('A stale mask page handle released its replacement');
          apply();
        }else if(event.x>=188&&event.x<=330){tilted=!tilted;apply();}
      },
      close(){publication.release();}
    };
  }
});
export function openGame(host,options={}) {
  return openSharedGame(alphaMaskGame,host,{...options,subtreeEffects:true});
}
