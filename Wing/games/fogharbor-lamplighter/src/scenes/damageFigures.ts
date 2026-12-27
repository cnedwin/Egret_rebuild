import { createBitmapText, type BitmapText, type BrowserGameGlyphFont, type PlayGame, type Sprite } from '@egret/2d';

/** The figures that rise from the fight. They share one page of glyphs with a dark edge, so hundreds of them are one
 * drawing, and foam, sand or lamplight never swallows one. */
export function damageFigures(game:PlayGame,layer:Sprite,scope:PlayGame['scope']) {
  const page=56;
  // Of the page's own size: a figure shown at 24 has an edge of 4.
  const edge=9, most=26;
  let atlas:BrowserGameGlyphFont|undefined;
  const free:BitmapText[]=[];
  const live:{label:BitmapText;x:number;y:number;size:number;rise:number;life:number;age:number}[]=[];
  // A host that cannot draw letters on a canvas shows the fight without its figures.
  const ready=game.browser.createGlyphFont({scope,characters:'0123456789×+',fontWeight:900,fontSize:page,
    fontFamily:'"Arial Black", "Helvetica Neue", Roboto, Arial, sans-serif',strokeWidth:edge,strokeColor:0x071923})
    .catch(()=>undefined).then(font=>{
      if(scope.state!=='open'){font?.dispose();return;}
      atlas=font;
      // Register after the font pages so the labels are disposed first.
      scope.use({dispose(){
        for(const label of [...free,...live.map(one=>one.label)])label.dispose();
        atlas?.dispose();
      }});
    });
  function retire(index:number){
    const {label}=live.splice(index,1)[0];
    label.display.visible=false;
    free.push(label);
  }
  function place(one:typeof live[number]){
    const {display,width}=one.label;
    const t=one.age/one.life;
    // It lands a little too large and settles at once. A calm screen shows it at its size from the start.
    const settle=game.reducedMotion?0:Math.max(0,1-one.age/.11);
    const scale=one.size/page*(1+.5*settle*settle);
    display.scaleX=display.scaleY=scale;
    display.x=one.x-width*scale/2;
    display.y=one.y-one.size*.62-one.rise*(1-(1-t)**2);
    display.alpha=Math.min(1,(1-t)*2.6);
  }
  return {
    ready,
    show(words:string,x:number,y:number,{color=0xfff0c4,size=22,rise=22,life=.62}={}){
      if(!atlas)return;
      if(live.length>=most)retire(0);
      const label=free.pop()??createBitmapText({font:atlas.font,pages:atlas.pages,letterSpacing:-2*edge+2});
      label.text=words.replace(/ /g,'');label.color=color;
      if(!label.display.parent)layer.addChild(label.display);
      label.display.visible=true;
      const one={label,x,y,size,rise,life,age:0};
      live.push(one);place(one);
    },
    advance(dt:number){
      for(let i=live.length-1;i>=0;i--){
        const one=live[i];
        one.age+=dt;
        if(one.age>=one.life)retire(i);else place(one);
      }
    }
  };
}
