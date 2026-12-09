import { artUrl } from './data.ts';
import type { Game, Wing } from './data.ts';

type Layer = ReturnType<Game['sprite']>;
type Lease = Awaited<ReturnType<Game['browser']['loadTexture']>>;
type Entry = {lease?:Lease; ready:Promise<void>};
const shelf = new WeakMap<Game['scope'],Map<string,Entry>>();

/** Gallery tiles and the enlarged detail borrow one decoded texture. Game
 * scope survives Wing's screen restarts but owns no leases after shutdown. */
export function galleryIllustrations(g:Game,w:Wing) {
  const gameScope=g.scope;
  const cache=shelf.get(gameScope) ?? new Map<string,Entry>();
  if(!shelf.has(gameScope)) {
    shelf.set(gameScope,cache);
    gameScope.use({dispose(){
      for(const entry of cache.values()) entry.lease?.release();
      cache.clear();
    }});
  }
  const url=(id:string)=>artUrl(w,id);
  function fetchSlot(id:string) {
    const source=url(id), existing=cache.get(source);
    if(existing) return existing.ready;
    const entry:Entry={ready:g.browser.loadTexture(source).then(lease=>{
      if(gameScope.signal.aborted) lease.release();
      else entry.lease=lease;
    }).catch(()=>{cache.delete(source);})};
    cache.set(source,entry);
    return entry.ready;
  }
  return {
    prepare:(ids:string[])=>Promise.all(ids.map(fetchSlot)),
    complete:(ids:string[])=>ids.every(id=>cache.get(url(id))?.lease),
    paint(parent:Layer,id:string,x:number,y:number,width:number,height:number) {
      const lease=cache.get(url(id))?.lease;
      if(!lease) return false;
      const node=g.sprite(p=>p.beginBitmapFill(lease).drawRect(0,0,lease.value.width,lease.value.height).endFill(),parent);
      node.scaleX=width/lease.value.width; node.scaleY=height/lease.value.height;
      node.x=x-width/2; node.y=y-height/2; node.touchEnabled=false;
      return true;
    }
  };
}

export function illustration(g: Game, w: Wing, parent: Layer, slot: string, x: number, y: number, width: number, height: number) {
  const layer = g.sprite(undefined, parent);
  layer.touchEnabled = false;
  if (galleryIllustrations(g,w).paint(layer, slot, x, y, width, height)) return Promise.resolve();
  const url = artUrl(w,slot);
  const signal = w.scenes.scope.signal;
  return g.browser.loadTexture(url).then(async lease => {
    try {
      if (!signal.aborted && !layer.isDisposed && layer.parent) {
        const node = await g.image(url, { layer, x, y, width, height });
        node.touchEnabled = false;
      }
    } finally { lease.release(); }
  }).catch(() => {});
}
