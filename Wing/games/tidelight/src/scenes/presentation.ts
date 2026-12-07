import { pendingImage } from './art-slots.ts';
import { Bitmap } from '@egret/2d';
import type { DisplayObject, PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext, WingScene } from '@egret/wing/runtime';

export function sceneRoots(game:PlayGame):DisplayObject[] {
  const roots:DisplayObject[]=[];
  for(const layer of [game.world,game.ui]) {
    for(let i=0;i<layer.numChildren;i++) roots.push(layer.getChildAt(i));
  }
  return roots;
}

function coverLayer(game:PlayGame) {
  const cover=game.sprite();
  game.ui.parent!.addChild(cover);
  cover.touchChildren=false;
  cover.touchEnabled=true;
  cover.hitArea={x:0,y:0,width:game.width,height:game.height};
  return cover;
}

/** During a continuous scene both pages can coexist. Keep the old board and
 * its text in front until the replacement is ready, without a pixel copy. */
export function holdMounted(game:PlayGame,roots=sceneRoots(game),restore=false) {
  const cover=coverLayer(game);
  const original=roots.map(node=>({node,parent:node.parent,index:node.parent?.getChildIndex(node) ?? 0}));
  for(const {node} of original) cover.addChild(node);
  return ()=>{
    if(restore) for(const {node,parent,index} of original) {
      if(parent && !parent.isDisposed) parent.addChildAt(node,Math.min(index,parent.numChildren));
    }
    game.remove(cover);
  };
}

let copySubmittedFrame:((submitted:boolean)=>void)|undefined;
export function afterFrame(timing:{outcome:string}) {
  if(copySubmittedFrame) copySubmittedFrame(timing.outcome==='submitted');
}

function copyPrint(game:PlayGame):Promise<HTMLCanvasElement|undefined> {
  return new Promise(resolve=>{
    const cancel=setTimeout(()=>finish(false),850);
    function finish(submitted:boolean) {
      clearTimeout(cancel);
      copySubmittedFrame=undefined;
      try {
        if(submitted) {
          const print=document.createElement('canvas');
          print.width=game.width;print.height=game.height;
          const context=print.getContext('2d');
          if(context) {
            context.drawImage(game.canvas,0,0,print.width,print.height);
            resolve(print);
            return;
          }
        }
      } catch { /* Canvas readback can be unavailable for a replacement image. */ }
      resolve(undefined);
    }
    copySubmittedFrame=finish;
    game.invalidate();
  });
}

/** A registered scene restart releases the outgoing text atlas. Preserve the
 * rendered frame as one independent image until the new scene can draw. */
export async function holdFrame(game:PlayGame) {
  const browser=game.browser;
  if(typeof document==='undefined' || !browser?.textureFromCanvas) return holdMounted(game);
  try {
    const print=await copyPrint(game);
    if(!print) return holdMounted(game);
    const lease=await browser.textureFromCanvas(print);
    const photo=new Bitmap(lease);
    const cover=coverLayer(game);
    photo.x=game.screen.x;photo.y=game.screen.y;
    photo.scaleX=game.screen.width/print.width;photo.scaleY=game.screen.height/print.height;
    cover.addChild(photo);
    return ()=>{photo.dispose();lease.release();game.remove(cover);};
  } catch {
    // Readback can be unavailable for a suspended context or cross-origin
    // replacement artwork. The existing nodes can still retain the picture.
    return holdMounted(game);
  }
}
function readyWords(node:DisplayObject,work:Promise<void>[]) {
  if(!node.visible || node.alpha<=0 || node.isDisposed) return;
  if('text' in node && 'ready' in node && node.text) work.push((node as PlayText).ready);
  const parent=node as Sprite;
  const loading=pendingImage(parent);
  if(loading) work.push(loading);
  for(let i=0;i<parent.numChildren;i++) readyWords(parent.getChildAt(i),work);
}

/** The slots themselves request the engine textures. Acquire those same URLs
 * while the new scene is mounted, so the barrier shares their pending loads.
 * Text promises refer to the actual localized strings and their display style. */
export async function prepareFrame(game:PlayGame,wing:WingContext,build:(w:WingContext)=>void) {
  const urls=new Set<string>();
  let collecting=true;
  const mount=wing.slot2d.bind(wing);
  const tracked=Object.create(wing,{slot2d:{value:(id:string,options:Parameters<WingContext['slot2d']>[1])=>{
    const sprite=mount(id,options);
    const url=collecting && wing.slots[id];
    if(url && /\.(png|jpe?g|webp|avif)(?:$|[?#])/i.test(url)) urls.add(url);
    return sprite;
  }}}) as WingContext;
  const previous=new Set(sceneRoots(game));
  build(tracked);
  collecting=false;
  const work:Promise<void>[]=[];
  const incoming=sceneRoots(game).filter(node=>!previous.has(node) && node.visible);
  for(const node of incoming) {
    readyWords(node,work);
    node.visible=false;
  }
  if(game.browser?.loadTexture) for(const url of urls) {
    work.push(game.browser.loadTexture(url).then(lease=>lease.release()));
  }
  // A cancelled text revision or a creator's missing replacement still lets
  // Wing show its built-in fallback and keeps navigation available.
  await Promise.allSettled(work);
  for(const node of incoming) if(!node.isDisposed) node.visible=true;
}

export function registerPage(wing:WingContext,id:string,scene:WingScene) {
  wing.scenes.register(id,{...scene,setup:(game,w)=>prepareFrame(game,w,tracked=>{scene.setup?.(game,tracked);})});
}
