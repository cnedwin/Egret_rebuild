import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';

type StreetLease = Awaited<ReturnType<PlayGame['browser']['textureFromCanvas']>>;
interface Entry {key:string; texture:Promise<StreetLease>; retired:boolean}
const streets=new WeakMap<PlayGame,Entry>();

/** Compose the woodblock print and night ink at display density. Only this layer
 * becomes a GPU texture. Actors, contact sparks and the moving vane remain live. */
async function bake(game:PlayGame,url:string,density:number) {
  const print=new Image();
  print.src=url;
  await print.decode();
  const sheet=document.createElement('canvas');
  sheet.width=Math.ceil(450*density); sheet.height=Math.ceil(800*density);
  const g=sheet.getContext('2d');
  if(!g) throw new Error('无法铺开画纸');
  g.drawImage(print,0,0,sheet.width,sheet.height);
  g.fillStyle='rgba(7,20,36,0.46)';
  g.fillRect(0,0,sheet.width,sheet.height);
  // 用引擎上传这一次套印的静景，复用纹理租约；转轴、纸兽与灯芯另画，换场时才交还旧纹理。
  return game.browser.textureFromCanvas(sheet);
}

function retire(entry:Entry) {
  if(entry.retired) return;
  entry.retired=true;
  void entry.texture.then(t=>t.release(),()=>{});
}

export function mountStreetPrint(game:PlayGame,url:string|null,layer:Sprite,live:Sprite) {
  if(!url) return;
  const density=Math.min(2,Math.max(1,window.devicePixelRatio||1));
  const key=url+'@'+density;
  let cached=streets.get(game);
  if(!cached || cached.key!==key || cached.retired) {
    if(cached) retire(cached);
    const entry:Entry={key,texture:bake(game,url,density),retired:false};
    streets.set(game,entry);
    game.scope.use({dispose(){retire(entry);}});
    cached=entry;
  }
  const entry=cached;
  void entry.texture.then(texture=>{
    if(entry.retired || layer.isDisposed || !layer.parent) return;
    const bitmap=new Bitmap(texture);
    bitmap.scaleX=450/bitmap.naturalWidth;
    bitmap.scaleY=800/bitmap.naturalHeight;
    layer.addChild(bitmap);
    live.visible=false;
  }).catch(()=>{
    // A replaced skin or lost graphics context can retry on the next entry.
    if(streets.get(game)===entry) streets.delete(game);
  });
}
