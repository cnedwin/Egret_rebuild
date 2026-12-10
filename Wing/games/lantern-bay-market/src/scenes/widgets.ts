import { marketTheme } from './theme.ts';
import { artRegistry } from '../art-registry.ts';
import type { Graphics, PlayGame, PlayTextOptions, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

// A rapidly merged dish can leave the board while its sprite is still decoding.
const mountedPictures=new Set<string>();
export function takeMountedPictures() {
  const slots=[...mountedPictures];
  mountedPictures.clear();
  return slots;
}

export function label(game: PlayGame, layer: Sprite, value: string | number, x: number, y: number,
  size: number, color: number, style: Partial<PlayTextOptions> = {}) {
  return game.text(value, { layer, x, y, size:Math.max(marketTheme.font.caption,size), color, baseline: 'middle', ...style });
}

export function box(game: PlayGame, layer: Sprite, x: number, y: number, w: number, h: number,
  radius: number, fill: number, outline?: number) {
  const s = game.sprite(g => {
    g.beginFill(fill);
    if (outline !== undefined) g.lineStyle(1, outline);
    g.drawRoundRect(-w/2, -h/2, w, h, radius).endFill();
  }, layer);
  s.x = x; s.y = y;
  return s;
}

export function buttonArea(game: PlayGame, layer: Sprite, x: number, y: number,
  w: number, h: number, name: string, onTap: () => void) {
  w=Math.max(51,w); h=Math.max(51,h);
  const target = game.sprite(g => g.beginFill(0xffffff, 0.001).drawRect(-w/2, -h/2, w, h).endFill(), layer);
  target.x = x; target.y = y;
  game.onTap(target, () => {
    if (!target.isDisposed && target.parent && !game.scope.signal.aborted) onTap();
  }, {name});
  return target;
}

// Wing publishes a button's current label every frame. The painted tile supplies its visible face.
export function namedButtonArea(game:PlayGame, layer:Sprite, x:number, y:number,
  width:number, height:number, name:string, activate:()=>void) {
  const target=game.button(name,{layer,x,y,width,height,size:marketTheme.font.caption},()=>{
    if(!target.isDisposed && target.parent && !game.asking && !game.scope.signal.aborted)activate();
  });
  target.graphics.clear().beginFill(0xffffff,.001).drawRect(-width/2,-height/2,width,height).endFill();
  // Hidden text still contributes to getBounds(). Keep its live reader name,
  // but let only the painted rectangle size the pointer and semantic targets.
  target.label.visible=false;
  target.label.scaleX=target.label.scaleY=0;
  target.hitArea={x:-width/2,y:-height/2,width,height};
  return target;
}

export function art(wing: WingContext, layer: Sprite, slot: string, x: number, y: number, width: number, height: number) {
  // The shipped literals also expose these actors to Wing's template scanner.
  // Additional slots come from the same editor boot that supplies the content tables.
  const options = {layer, x, y, width, height, fallbackDraw:()=>{}};
  const mount = artRegistry.get(slot);
  if (!mount && !Object.hasOwn(wing.slots, slot)) throw new Error('Missing sprite declaration: ' + slot);
  mountedPictures.add(slot);
  if (mount) return mount(wing, options);
  if (slot.startsWith('food-')) return wing.slot2d('food-' + slot.slice(5), options);
  // Editor-assigned ids can come from a different naming scheme. Bind the
  // actor factory to this exact public registry key, including custom file URLs.
  const mountEditorActor = wing.slot2d.bind(wing, slot);
  return mountEditorActor(options);
}
export function fitPicture(picture:{pictureWidth:number;pictureHeight:number},maxWidth:number,maxHeight:number) {
  const {pictureWidth:w,pictureHeight:h}=picture;
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return {width:maxWidth,height:maxHeight};
  const scale=Math.min(maxWidth/w,maxHeight/h);
  return {width:w*scale,height:h*scale};
}

export function star(g: Graphics, x: number, y: number, w: number, h: number, fill: number, alpha = 1) {
  g.lineStyle().beginFill(fill, alpha).moveTo(x, y-h).lineTo(x+w*0.22, y-h*0.19)
    .lineTo(x+w, y).lineTo(x+w*0.22, y+h*0.19).lineTo(x,y+h)
    .lineTo(x-w*0.22,y+h*0.19).lineTo(x-w,y).lineTo(x-w*0.22,y-h*0.19).lineTo(x,y-h).endFill();
}

export const GOLD_POINT = {x: 193, y: 25};
export const STALL_POINT = {x: 88, y: 131};
