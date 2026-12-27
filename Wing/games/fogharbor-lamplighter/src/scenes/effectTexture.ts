import type { AssetLease, PlayGame, Texture } from '@egret/2d';

type Brush = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// The browser already owns each lease in the game scope. Release it on leaving
// the scene as well, or immediately if this picture arrived after the scene ended.
export function keepTexture(scope: PlayGame['scope'], lease?: AssetLease<Texture>): lease is AssetLease<Texture> {
  if (!lease) return false;
  if (scope.state !== 'open') { lease.release(); return false; }
  scope.use({dispose: () => lease.release()});
  return true;
}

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
