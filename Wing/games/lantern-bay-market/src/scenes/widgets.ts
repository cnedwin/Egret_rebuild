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
    // The rim is a shape under the face: a line with soft edges takes more than twice the corners.
    const rim = outline === undefined ? 0 : .5;
    if (outline !== undefined) g.beginFill(outline).drawRoundRect(-w/2-rim, -h/2-rim, w+1, h+1, radius+1).endFill();
    g.beginFill(fill).drawRoundRect(-w/2+rim, -h/2+rim, w-2*rim, h-2*rim, radius-2*rim).endFill();
  }, layer);
  s.x = x; s.y = y;
  return s;
}

/** A lacquered plate around (x, y): a rim, and a face shaded from its top to its bottom. */
export function plate(g:Graphics,x:number,y:number,w:number,h:number,corner:number,top:number,bottom:number,rim:number) {
  g.lineStyle().beginFill(rim).drawRoundRect(x-w/2,y-h/2,w,h,corner).endFill();
  g.beginLinearGradientFill(0,y-h/2,0,y+h/2,[{offset:0,color:top},{offset:1,color:bottom}])
    .drawRoundRect(x-w/2+1.2,y-h/2+1.2,w-2.4,h-2.4,corner-2.4).endFill();
  return g;
}

/** The golden button of the market around (x, y): a pale rim, a dark red edge, and lantern light on its face. */
export function brass(g:Graphics,x:number,y:number,w:number,h:number) {
  const left=x-w/2,top=y-h/2;
  g.lineStyle().beginFill(0xffedb9).drawRoundRect(left,top,w,h,30).endFill();
  g.beginFill(0x993418).drawRoundRect(left+2,top+2,w-4,h-4,27).endFill();
  g.beginLinearGradientFill(0,top+3,0,top+h-8,[
    {offset:0,color:0xffdf82},{offset:.35,color:0xffc64c},{offset:1,color:0xf78924}
  ]).drawRoundRect(left+4,top+3,w-8,h-11,25).endFill();
  g.lineStyle(1,0xb45113,.82).drawRoundRect(left+9,top+8,w-18,h-21,21).lineStyle();
  return g;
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
  // The caption, focus ring and any replacement art share the same gesture target.
  target.touchChildren=false;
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

/**
 * A broad brush, without soft edges: for what fills the window, fades out by itself or is a hundred small strokes. Nobody
 * sees an edge of it, and it has a quarter of the corners. The native packages take 360 KB of drawn shapes in a frame.
 */
export function broad(g:Graphics) {
  g.smoothing=0;
  return g;
}

export function star(g: Graphics, x: number, y: number, w: number, h: number, fill: number, alpha = 1) {
  g.lineStyle().beginFill(fill, alpha).moveTo(x, y-h).lineTo(x+w*0.22, y-h*0.19)
    .lineTo(x+w, y).lineTo(x+w*0.22, y+h*0.19).lineTo(x,y+h)
    .lineTo(x-w*0.22,y+h*0.19).lineTo(x-w,y).lineTo(x-w*0.22,y-h*0.19).lineTo(x,y-h).endFill();
}

export const GOLD_POINT = {x: 193, y: 25};
export const STALL_POINT = {x: 88, y: 131};
