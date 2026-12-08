import type { PlayGame } from '@egret/2d';
import type { WingContext, WingSlotOptions } from '@egret/wing/runtime';
import { indexedPrint } from './print-bindings.ts';

// Loading through the same engine texture cache as slot2d also warms the
// browser cache for the next scene. Each lease is owned by the current scope.
export function warmPrints(game:PlayGame,w:WingContext,ids:string[]) {
  for(const id of new Set(ids)) {
    const url=w.asset(id);
    if(url) void game.browser.loadTexture(url).catch(()=>{});
  }
}

/** The generated index gives the studio named native actors. A newly registered
 * print also works immediately, including before the next index generation. */
export function mountPrint(game:PlayGame,wing:WingContext,id:string,options:WingSlotOptions) {
  const indexed=indexedPrint(wing,id,options);
  if(indexed) return indexed;
  if(!Object.hasOwn(wing.slots,id)) throw new Error('剪纸尚未登记：'+id);
  const url=wing.slots[id];
  const frame=game.sprite(options.fallbackDraw,options.layer);
  frame.x=options.x??0;frame.y=options.y??0;
  wing.tag(frame,{id:options.id??id,label:options.label,role:options.role});
  if(!url) return frame;
  void game.image(url,{x:0,y:0,width:options.width,height:options.height,layer:frame}).then(image=>{
    if(frame.isDisposed) image.dispose();
    else frame.graphics.clear();
  }).catch(()=>{ /* Keep the printable fallback if the replacement image fails to decode. */ });
  return frame;
}

/** Keep a woodcut on the counter while the picture decodes. Register the
 * replaceable native actor with its texture warm, in the same scene scope. */
export function mountCounterPrint(game:PlayGame,w:WingContext,id:string,options:WingSlotOptions) {
  const frame=game.sprite(options.fallbackDraw,options.layer);
  frame.x=options.x??0;frame.y=options.y??0;
  const url=w.asset(id);
  if(url) void game.browser.loadTexture(url).then(lease=>{
    if(frame.isDisposed || !frame.parent) {lease.release();return;}
    const width=options.width??64,height=options.height??64;
    mountPrint(game,w,id,{...options,layer:frame,x:0,y:0,
      fallbackDraw(p){
        const matrix={a:width/lease.value.width,b:0,c:0,d:height/lease.value.height,tx:-width/2,ty:-height/2};
        p.beginBitmapFill(lease,matrix,false).drawRect(-width/2,-height/2,width,height).endFill();
      }});
    frame.graphics.clear();
  }).catch(()=>{ /* The cut-paper outline remains if a replacement cannot load. */ });
  return frame;
}
