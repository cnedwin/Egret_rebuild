import type { Play3DGame, Sprite } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';

/** The pictures packaged as JPEGs: opaque paintings and maps. Every other picture is a PNG. */
const JPEG = new Set(['back-grid','back-atlas','back-ledger','back-podium',
  'map-silk','map-fir','map-lamp','map-tile','map-shuttle','map-cloud']);

/** A creator-supplied replacement takes precedence over the illustration packaged with the game. */
export function picture(w:WingContext<Play3DGame>,id:string){
  return w.asset(id) || new URL('../assets/'+id+(JPEG.has(id)?'.jpg':'.png'),import.meta.url).href;
}

let setups=0;
/**
 * Marks the start of a screen's setup. The check it returns stays true while that screen is the one shown: it turns
 * false once the player leaves it or Wing sets a screen up again (a restart, a change of language).
 */
export function screenSetup(w:WingContext<Play3DGame>){
  const mine=++setups,scene=w.scenes.current;
  return ()=>mine===setups && w.scenes.current===scene;
}

/**
 * Shows a picture for the screen being set up, or nothing once that screen has gone. Wing places a picture that
 * arrives after its screen ended nowhere; one still on a layer when its screen has gone is taken off it, so that it
 * cannot stand over the next screen.
 */
export async function placePicture(game:Play3DGame,live:()=>boolean,url:string,
    options:Parameters<Play3DGame['image']>[1]):Promise<Sprite|undefined>{
  const image=await game.image(url,options);
  if(live())return image;
  image.parent?.removeChild(image);
  return undefined;
}
