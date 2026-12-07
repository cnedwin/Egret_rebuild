import { viewArt } from './art-slots.ts';
import { NineSliceBitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { captionSize, ink, localized, serif, words } from './desk-art.ts';
import { revealWindow } from './window-weather.ts';

/** A freshly created Egret field reports its layout after the first render.
 * Measure the requested font before drawing, so translated names fit on frame one. */
export function fitLine(game:PlayGame, layer:Sprite, label:string, x:number, y:number,
  width:number, size:number, color:number, align:'left'|'center'|'right'='left', strong=false) {
  const ruler=document.createElement('canvas').getContext('2d');
  if(ruler)ruler.font=(strong?'bold ':'')+size+'px '+(strong?serif:'sans-serif');
  const approx=Array.from(label).reduce((sum,c)=>sum+(c.charCodeAt(0)>255?1:.62)*size,0);
  const measured=Math.max(ruler?.measureText(label).width??0,approx);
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

export function poem(game: PlayGame, wing: WingContext, layer: Sprite, at: number, verseId: string,height=156): void {
  const row = data.verses.find(v => v.id === verseId) ?? data.verses[0];
  const mount = game.sprite(undefined, layer);
  const backing = wing.slot2d('folio', { x:225, y:at, width:400, height, layer:mount, role:'poem',
    fallbackDraw:g=>{g.beginFill(0xeddfbd).drawRect(-200,-height/2,400,height).endFill();} });
  // 九宫格固定护角，只伸缩中段。租约由本场 scope 保管，翻页释放显示节点。
  const texture = wing.asset('folio');
  const scope=game.scope;
  if (texture) void game.browser.loadTexture(texture).then(lease => {
    if (scope.signal.aborted || mount.isDisposed) return;
    const leaf = new NineSliceBitmap(lease, { width:400, height, insets:{left:16,right:16,top:12,bottom:12} });
    leaf.x=25; leaf.y=at-height/2;
    mount.addChild(leaf);
    backing.visible=false;
  }).catch(() => { /* 翻页中止加载时，原有诗页仍可阅读。 */ });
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
