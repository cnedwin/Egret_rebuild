import { artSlot } from '../artSlot.ts';
import { Bitmap, type AssetLease, type Texture, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { sfx } from '../audio.ts';

export const ink = 0x0b2331, night = 0x061723, cream = 0xfff2ce, gold = 0xffc25c, mist = 0xa7d5cf;
export const harborTheme = {
  palette: { primary: gold, onPrimary: ink, secondary: 0x113642, onSecondary: cream,
    danger: 0x994b3b, onDanger: 0xfff3dd, surface: ink, onSurface: cream, muted: mist },
  font: { display: 50, title: 32, body: 22, caption: 21 },
  radius: 6, height: { primary: 88, secondary: 76, text: 76 }
};

/** Words of the harbor. Over a picture they get a `stroke`: a dark edge, so they read on a lit window or on foam. */
export function type(game: PlayGame, words: string, x: number, y: number, size: number,
  color = cream, serif = false, layer = game.ui, align: 'left'|'center'|'right' = 'left', stroke = 0) {
  const family = serif ? (/[\u3400-\u9fff]/.test(words) ? 'SimSun' : 'Georgia') : 'Microsoft YaHei UI';
  const font=harborTheme.font;
  const textSize=size>40?font.display:size>=28?font.title:Math.max(16,Math.min(26,size));
  return game.text(words, {x,y,size:textSize,color,align,layer,fontFamily:family,
    bold:serif,baseline:'middle',stroke,strokeColor:night});
}
/** A number that counts up or down: the last figure stays until the next is drawn. `own` changes its type, `retainLastText` keeps it. */
export function reading(game: PlayGame, words: string, x: number, y: number, layer: Sprite, own: Parameters<PlayGame['text']>[1] = {}) {
  return game.text(words, {x,y,size:28,color:gold,layer,fontFamily:'Microsoft YaHei UI',bold:true,baseline:'middle',
    stroke:4,strokeColor:night,retainLastText:true,...own});
}
const harborArt=new Map<string,AssetLease<Texture>>();
export function warmHarbor(game:PlayGame,w:WingContext) {
  const scope=game.browser.scope;
  for(const id of ['front-pier','camp-shed','chart-bank','bank-floor','bank-sky','mark-station','hero-cen','gem-salt','evolve-print','end-berth','end-lostcourse','end-fog']) {
    const url=artSlot(w,id);
    if(!url || harborArt.has(url)) continue;
    void game.browser.loadTexture(url).then(lease=>{
      if(scope.state==='open') harborArt.set(url,scope.use(lease));
      else lease.release();
    }).catch(()=>{ /* A subsequent scene requests the picture again. */ });
  }
}
export function art(game: PlayGame, w: WingContext, id: string, x: number, y: number,
  width: number, height: number, layer = game.world) {
  const url = artSlot(w,id);
  const lease=url && harborArt.get(url);
  if(lease) {
    const picture=layer.addChild(game.scope.use(new Bitmap(lease)));
    picture.scaleX=width/picture.naturalWidth; picture.scaleY=height/picture.naturalHeight;
    picture.x=x-width/2;picture.y=y-height/2;
    return Promise.resolve(picture);
  }
  return url ? game.image(url,{x,y,width,height,layer}) : Promise.resolve(null);
}
export function rule(game:PlayGame,x:number,y:number,width:number,layer=game.ui) {
  return game.sprite(g=>g.beginFill(gold,0.65).drawRect(x,y,width,1).endFill()
    .beginFill(gold).drawRect(x,y-1,11,3).endFill(),layer);
}
export interface Item { node:Sprite; activate:()=>void; mark:Sprite; caption:ReturnType<typeof type> }
export function button(game:PlayGame, w:WingContext, words:string, x:number,y:number,width:number,
  action:()=>void, primary=false, layer=game.ui) {
  const role=primary?'primary':'secondary', height=harborTheme.height[role];
  const control=w.ui.button(words,{x,y,width,height,layer,role,
    size:primary?harborTheme.font.body:harborTheme.font.caption},action);
  // Keep the light outside the plaque free for steering gestures.
  control.sprite.hitArea={x:-width/2,y:-height/2,width,height};
  control.sprite.touchChildren=false;
  if(!primary)Object.assign((control.sprite as import('@egret/2d').PlayButton).label,{stroke:3,strokeColor:night});
  const mark=game.rect(-width/2+6,0,3,24,primary?ink:gold,control.sprite);
  mark.visible=false;
  return {node:control.sprite,mark,control,
    get caption(){return (control.sprite as import('@egret/2d').PlayButton).label;},
    activate(){if(control.disabled)w.ui.toast(control.why);else action();}};
}
export function navigation(game:PlayGame, items:Item[]) {
  let selected=0;
  function highlight() {items.forEach((it,i)=>{it.mark.visible=i===selected;});}
  highlight();
  return (axes=true)=>{
    const k=game.keys;
    const back=axes && k.pressed('left','up','a','w','pad:left','pad:up');
    const next=k.pressed('tab') || axes && k.pressed('right','down','d','s','pad:right','pad:down');
    if (back || next) {
      selected=(selected+(next?1:-1)+items.length)%items.length;
      sfx(game,'focus'); highlight();
    }
    if (k.pressed('enter','space','pad:a')) items[selected]?.activate();
  };
}
