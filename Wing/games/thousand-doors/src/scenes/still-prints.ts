import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

type Lease=Awaited<ReturnType<PlayGame['browser']['loadTexture']>>;
const pictures=new Map<string,{ready:Promise<Lease>;lease?:Lease}>();
function picture(game:PlayGame,url:string) {
  const kept=pictures.get(url);
  if(kept) return kept;
  const entry:{ready:Promise<Lease>;lease?:Lease}={
    ready:game.browser.loadTexture(url).then(lease=>entry.lease=game.scope.use(lease))
  };
  pictures.set(url,entry);
  entry.ready.catch(()=>pictures.delete(url));
  return entry;
}

/** Shows a picture on a mount of its own once it is decoded, at once where it is already. */
function hang(game:PlayGame,w:WingContext,id:string,layer:Sprite,show:(mount:Sprite,lease:Lease)=>void) {
  const mount=game.sprite(undefined,layer),url=w.asset(id);
  if(!url) return mount;
  const entry=picture(game,url),put=(lease:Lease)=>{if(!mount.isDisposed) show(mount,lease);};
  if(entry.lease) put(entry.lease);
  else void entry.ready.then(put).catch(()=>{ /* The night behind it remains if a replacement cannot be decoded. */ });
  return mount;
}

/** A picture of the set, `width` by `height` about the middle of its mount. An actor that `slot2d` shows breathes, and one
 * as large as the screen would bare its edges. A street, a shop and a sign hang still, so they are plain bitmaps. */
export function hangPicture(game:PlayGame,w:WingContext,id:string,layer:Sprite,width:number,height:number) {
  return hang(game,w,id,layer,(mount,lease)=>{
    const print=new Bitmap(lease);
    print.scaleX=width/lease.value.width;print.scaleY=height/lease.value.height;
    print.x=-width/2;print.y=-height/2;
    mount.addChild(print);
  });
}

/** A round seal: the picture fills a circle, so that whatever haze it has in its corners stays out of sight. */
export function hangSeal(game:PlayGame,w:WingContext,id:string,layer:Sprite,size:number) {
  return hang(game,w,id,layer,({graphics},lease)=>{
    const {width,height}=lease.value;
    graphics.beginBitmapFill(lease,{a:size/width,b:0,c:0,d:size/height,tx:-size/2,ty:-size/2},false)
      .drawCircle(0,0,size/2-.5).endFill();
  });
}
