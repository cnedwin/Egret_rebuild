import { artSlot } from '../artSlot.ts';
import { Bitmap, type AssetLease, type Texture, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { sfx } from '../audio.ts';

export const ink = 0x10232a, night = 0x0a171c, cream = 0xf8ebcc, gold = 0xedb768, mist = 0xb3c7c0;
export const harborTheme = {
  palette: { primary: gold, onPrimary: ink, secondary: 0x263b3c, onSecondary: cream,
    danger: 0x994b3b, onDanger: 0xfff3dd, surface: ink, onSurface: cream, muted: mist },
  font: { display: 50, title: 32, body: 22, caption: 21 },
  radius: 6, height: { primary: 88, secondary: 76, text: 76 }
};

export function type(game: PlayGame, words: string, x: number, y: number, size: number,
  color = cream, serif = false, layer = game.ui, align: 'left'|'center'|'right' = 'left') {
  const family = serif ? (/[\u3400-\u9fff]/.test(words) ? 'SimSun' : 'Georgia') : 'Microsoft YaHei UI';
  const font=harborTheme.font;
  const textSize=size>40?font.display:size>=28?font.title:size>=22?font.body:font.caption;
  return game.text(words, {x,y,size:textSize,color,align,layer,fontFamily:family,
    bold:serif,baseline:'middle'});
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
export function scrim(game:PlayGame, layer = game.world) {
  // A graded ink wash leaves the lit harbor visible on the right.
  return game.sprite(g => {
    for(let i=0;i<32;i++) g.beginFill(night, Math.max(0,0.92 - 0.034*i)).drawRect(i*30,0,30.25,540).endFill();
    g.beginFill(night,0.8).drawRect(0,476,960,64).endFill();
  },layer);
}
export function rule(game:PlayGame,x:number,y:number,width:number,layer=game.ui) {
  return game.sprite(g=>g.beginFill(gold,0.65).drawRect(x,y,width,1).endFill()
    .beginFill(gold).drawRect(x,y-1,11,3).endFill(),layer);
}
export interface Item { node:Sprite; activate:()=>void; mark:Sprite; caption:ReturnType<typeof type> }
export function button(game:PlayGame, w:WingContext, words:string, x:number,y:number,width:number,
  action:()=>void, primary=false, layer=game.ui) {
  const role=primary?'primary':'secondary';
  const control=w.ui.button(words,{x,y,width,layer,role,
    size:primary?harborTheme.font.body:harborTheme.font.caption,
    height:harborTheme.height[role]},action);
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
