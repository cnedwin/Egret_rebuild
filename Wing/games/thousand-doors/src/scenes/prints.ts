import type { PlayGame } from '@egret/2d';
import type { WingContext, WingSlotOptions } from '@egret/wing/runtime';
import { indexedPrint } from './print-bindings.ts';

// 配件按原 PNG 的落点绘制。只在挂载时核对槽和实际资源，换图、骨骼或未知来源均交给原生演员。
export function isOriginalPrint(wing:WingContext,id:string):boolean {
  const file='assets/'+id+'.png';
  const live='/games-live/thousand-doors/'+file;
  function matches(source:unknown) {
    if(typeof source!=='string') return false;
    const path=source.split(/[?#]/,1)[0].replaceAll('\\','/');
    if(path===file || path==='./'+file || path==='/'+file || path===live) return true;
    if(!path.endsWith('/'+file)) return false;
    const page=globalThis.location;
    try {
      if(page && (path===page.origin+live || path===new URL(file,page.href).href)) return true;
      return path===new URL('../../'+file,import.meta.url).href;
    } catch {
      return false; // 内嵌页面的地址可能不支持解析相对路径。
    }
  }
  const slot=wing.slots?.[id];
  const resolved=wing.asset?wing.asset(id):slot;
  return matches(resolved) && (slot===undefined || slot===resolved || matches(slot));
}

// Loading through the same engine texture cache as slot2d also warms the
// browser cache for the next scene. Each lease is owned by the current scope.
export function warmPrints(game:PlayGame,w:WingContext,ids:string[]) {
  for(const id of new Set(ids)) {
    const url=w.asset(id);
    if(url) void game.browser.loadTexture(url).catch(()=>{});
  }
}

const bare=()=>{};
/** The generated index gives the studio named native actors. A newly registered
 * print also works immediately, including before the next index generation. Until its picture is there a print shows what
 * `fallbackDraw` draws, and without one nothing at all. */
export function mountPrint(game:PlayGame,wing:WingContext,id:string,look:WingSlotOptions) {
  const options={...look,fallbackDraw:look.fallbackDraw??bare};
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
