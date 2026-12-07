import type { AssetLease, PlayGame, Texture } from '@egret/2d';

type Brush=CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D;

// Raster ink is an optional acceleration. Hosts without canvas retain the same effects as vectors.
export async function effectTexture(game:PlayGame,width:number,height:number,paint:(brush:Brush)=>void):Promise<AssetLease<Texture>|undefined> {
  try{
    const surface=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(width,height):
      typeof document!=='undefined'?document.createElement('canvas'):undefined;
    if(!surface)return;
    surface.width=width;surface.height=height;
    const brush=surface.getContext('2d') as Brush|null;
    if(!brush)return;
    paint(brush);
    return await game.browser.textureFromCanvas(surface);
  }catch{
    return undefined;
  }
}
