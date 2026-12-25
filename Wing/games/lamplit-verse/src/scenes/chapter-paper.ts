import { NineSliceBitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { followStand, standNow } from './arrange.ts';
import { backdrop } from './backdrop.ts';
import { behindWindows } from './depth.ts';
import { captionSize, ink, lettering, localized, measure, words } from './desk-art.ts';

/** Measure the requested font before the line is made, so that its size is chosen first and translated names fit on
 * frame one. */
export function fitLine(game:PlayGame, layer:Sprite, label:string, x:number, y:number,
  width:number, size:number, color:number, align:'left'|'center'|'right'='left', strong=false) {
  const measured=measure(label,size,strong);
  const fitted=Math.min(size,Math.max(captionSize,Math.floor(size*width/Math.max(1,measured))));
  const line=words(game,layer,label,x,y,fitted,color,align,strong);
  line.scaleX=Math.min(1,width/Math.max(1,measured*fitted/size));
  return line;
}

export interface Leaf {
  readonly layer:Sprite;
  /**
   * A group of the page that keeps the numbers it was drawn with. On a taller screen it moves as a whole: 0 stays under
   * the upper edge, 1 stands on the lower one, and .5 has as much room above it as below.
   */
  row(share:number):Sprite;
}

/**
 * One page of the scroll. The painting of its place fills the screen, and its groups share the height that a tall phone
 * has to spare. All of it is on one layer, so a page is turned by taking the layer away, and one blur covers it all.
 */
export function page(game:PlayGame, wing:WingContext, art:string, parent=game.ui):Leaf {
  const layer=game.sprite(undefined,parent), view=backdrop(game,wing,layer,art);
  const rows:{node:Sprite; share:number}[]=[];
  const place=({node,share}:typeof rows[number],{top,spare}=standNow())=>{node.y=top+spare*share;};
  followStand(stand=>{view.place(stand); for(const row of rows) place(row,stand);});
  behindWindows({layers:[layer]});
  return {layer,row(share) {
    const row={node:game.sprite(undefined,layer),share};
    rows.push(row);
    place(row);
    return row.node;
  }};
}

/** The dusk along the upper edge that the title of a page stands on. It goes on above a notch, and thins out below. */
export function dusk(game:PlayGame, row:Sprite, height:number, strength=.86) {
  game.sprite(g=>g.beginLinearGradientFill(0,0,0,height,[{offset:0,color:0x0c1c1e,alpha:strength},
    {offset:.66,color:0x102123,alpha:strength*.86},{offset:1,color:0x102123,alpha:0}]).drawRect(0,-400,450,height+400).endFill(),row);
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

/** Ink with a thin gilt edge, as a verse is written on the scroll. */
export function gilded(game:PlayGame, layer:Sprite, line:string, x:number, y:number, size:number) {
  return game.text(line,{x,y,size,layer,align:'center',baseline:'middle',bold:true,fontFamily:lettering(line),
    color:ink,stroke:2,strokeColor:0xe3b765});
}

export function poem(game: PlayGame, wing: WingContext, layer: Sprite, at: number, verseId: string,height=156): void {
  const row = data.verses.find(v => v.id === verseId) ?? data.verses[0];
  folioStrip(game, wing, layer, 225, at, 400, height);
  const line = localized(row,wing);
  if (wing.language === 'zh') {
    const size=Math.min(40,Math.floor(356/Math.max(1,measure(line,1,true))));
    gilded(game,layer,line,225,at,size);
  } else {
    const middle = line.length/2;
    const spaces = Array.from(line.matchAll(/ /g),m=>m.index!);
    const split = spaces.reduce((a,b)=>Math.abs(b-middle)<Math.abs(a-middle)?b:a,spaces[0]??line.length);
    [line.slice(0,split),line.slice(split+1)].forEach((part,i)=>{
      fitLine(game,layer,part,225,at-15+29*i,350,19,ink,'center',true);
    });
  }
}
