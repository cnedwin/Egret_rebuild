import { viewArt } from './art-slots.ts';
import { NineSliceBitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { captionSize, ink, localized, measure, words } from './desk-art.ts';
import { revealWindow } from './window-weather.ts';

/** A freshly created Egret field reports its layout after the first render.
 * Measure the requested font before drawing, so translated names fit on frame one. */
export function fitLine(game:PlayGame, layer:Sprite, label:string, x:number, y:number,
  width:number, size:number, color:number, align:'left'|'center'|'right'='left', strong=false) {
  const measured=measure(label,size,strong);
  const fitted=Math.min(size,Math.max(captionSize,Math.floor(size*width/Math.max(1,measured))));
  const line=words(game,layer,label,x,y,fitted,color,align,strong);
  line.scaleX=Math.min(1,width/Math.max(1,measured*fitted/size));
  return line;
}

/** Keep stage art and all text on one disposable layer when flipping the scroll. */
export function page(game: PlayGame, wing: WingContext, art: string, parent = game.ui): Sprite {
  const layer = game.sprite(undefined, parent);
  const placement = { x: 225, y: 400, width: 450, height: 800, layer, role: 'backdrop',
    fallbackDraw: g => { g.beginFill(0x192829).drawRect(-225,-400,450,800).endFill(); } };
  if (art === 'front-desk') wing.slot2d('front-desk', placement);
  else viewArt(wing, art, placement);
  revealWindow(game,layer,art);
  return layer;
}

/** A strip of `folio` paper of any size: the slot shows the picture at once, and a nine-slice of the same picture,
 * whose corners keep their shape, takes its place once decoded. The scene's scope holds the lease. */
export function folioStrip(game: PlayGame, wing: WingContext, layer: Sprite, x: number, y: number,
    width: number, height: number, fill = 0xeddfbd): Sprite {
  const mount = game.sprite(undefined, layer);
  const backing = wing.slot2d('folio', { x, y, width, height, layer:mount, role:'poem',
    fallbackDraw:g=>{g.beginFill(fill).drawRect(-width/2,-height/2,width,height).endFill();} });
  const texture = wing.asset('folio');
  const scope=game.scope;
  if (texture) void game.browser.loadTexture(texture).then(lease => {
    if (scope.signal.aborted || mount.isDisposed) return;
    const leaf = new NineSliceBitmap(lease, { width, height, insets:{left:16,right:16,top:12,bottom:12} });
    leaf.x=x-width/2; leaf.y=y-height/2;
    mount.addChild(leaf);
    backing.visible=false;
  }).catch(() => { /* A page turned during decoding keeps the stretched strip, still readable. */ });
  return mount;
}

export function poem(game: PlayGame, wing: WingContext, layer: Sprite, at: number, verseId: string,height=156): void {
  const row = data.verses.find(v => v.id === verseId) ?? data.verses[0];
  folioStrip(game, wing, layer, 225, at, 400, height);
  const line = localized(row,wing);
  if (wing.language === 'zh') {
    words(game,layer,line,225,at,35,0xac772b,'center',true);
    words(game,layer,line,224,at-1,35,ink,'center',true);
  } else {
    const middle = line.length/2;
    const spaces = Array.from(line.matchAll(/ /g),m=>m.index!);
    const split = spaces.reduce((a,b)=>Math.abs(b-middle)<Math.abs(a-middle)?b:a,spaces[0]??line.length);
    [line.slice(0,split),line.slice(split+1)].forEach((part,i)=>{
      fitLine(game,layer,part,225,at-15+29*i,350,19,ink,'center',true);
    });
  }
}
