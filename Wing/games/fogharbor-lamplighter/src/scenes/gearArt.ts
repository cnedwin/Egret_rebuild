import { artSlot } from '../artSlot.ts';
import { Bitmap, type AssetLease, type PlayGame, type Sprite, type Texture } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { keepTexture } from './effectTexture.ts';

// One decoded image per object, shared by its card, belt slot and active field instances.
export function loadGearArt(game:PlayGame, wing:WingContext) {
  const scope=wing.scenes.scope;
  const textures=new Map<string,AssetLease<Texture>>();
  const slots=new Set([...data.upgrades,...data.evolutions].map(entry=>entry.slot));
  const ready=Promise.all(Array.from(slots, async slot=>{
    const url=artSlot(wing,slot);
    if (!url) return;
    const lease=await game.browser.loadTexture(url);
    if (keepTexture(scope,lease)) textures.set(slot,lease);
  }));
  function place(slot:string, holder:Sprite, x:number, y:number, size:number) {
    const texture=textures.get(slot);
    if (!texture) return;
    const image=holder.addChild(scope.use(new Bitmap(texture)));
    const scale=size/Math.max(image.naturalWidth,image.naturalHeight);
    image.scaleX=image.scaleY=scale;
    image.x=x-image.naturalWidth*scale/2;
    image.y=y-image.naturalHeight*scale/2;
    return image;
  }
  return {ready,place};
}
export type GearArt=ReturnType<typeof loadGearArt>;
