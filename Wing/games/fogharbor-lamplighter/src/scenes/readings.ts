import { createBitmapText, type BitmapText, type BrowserGameGlyphFont, type PlayGame, type PlayText, type Sprite } from '@egret/2d';

export interface Reading { text:string; color:number }
export type Readings=ReturnType<typeof makeReadings>;

/** The readings that change with every enemy that falls: kills, coins, health. Ordinary words are drawn as a new picture
 * each time they change, which costs a phone more than the whole crowd does. Here the figures come from one page of
 * glyphs with a dark edge, and only the word beside them is a picture: a new number moves a few corners and no more. */
export function makeReadings(game:PlayGame,scope:PlayGame['scope']) {
  const edge=3,most=20;
  // The page is made as large as this window shows the figures, so they are as crisp as the words. No smaller than 40,
  // so that a window made larger later still shows them sharp.
  const pixels=(globalThis.devicePixelRatio || 1)/Math.max(.1,game.browser.unitsPerCssPixel);
  const page=Math.max(40,Math.min(96,Math.round(most*pixels))),stroke=Math.min(16,edge*page/most),guard=stroke+2;
  const strokeColor=0x04121b;
  let atlas:BrowserGameGlyphFont|undefined,settled=false;
  const all:(()=>void)[]=[],figures:BitmapText[]=[];
  // A host that cannot draw letters on a canvas gets ordinary words.
  const ready=game.browser.createGlyphFont({scope,characters:'0123456789/',fontFamily:game.fontFamily,fontWeight:700,
    fontSize:page,strokeWidth:stroke,strokeColor}).catch(()=>undefined).then(font=>{
    if(scope.state!=='open'){font?.dispose();return;}
    atlas=font;
    // Scope cleanup runs in reverse. Retire the figures before their glyph pages.
    scope.use({dispose(){for(const one of figures)one.dispose();atlas?.dispose();}});
    settled=true;
    for(const draw of all)draw();
  });

  /** One reading. `x` is its left or its right end, `y` its middle. Set its `text` and `color` as often as you like. */
  function add(layer:Sprite,x:number,y:number,size:number,color:number,align:'left'|'right'='left'):Reading {
    const root=game.sprite(undefined,layer),scale=size/page;
    root.x=x;root.y=y;
    let text='',tint=color,words:PlayText|undefined,figure:BitmapText|undefined;
    const write=(what:string,side:'left'|'right')=>game.text(what,{layer:root,size,color:tint,bold:true,align:side,
      baseline:'middle',stroke:edge,strokeColor,retainLastText:true});
    function draw(){
      if(!settled || !text)return;
      // `Repelled 24` is a word and a figure, `47 / 62` a figure alone. What has words on both sides stays one picture.
      const [found='']=text.match(/\d(?:[\d /]*\d)?/) ?? [],at=text.indexOf(found);
      const before=text.slice(0,at).trim(),after=text.slice(at+found.length).trim();
      if(!atlas || !found || (before && after)){
        if(figure)figure.display.visible=false;
        words??=write(text,align);
        words.x=0;words.text=text;words.color=tint;
        return;
      }
      const word=before || after;
      if(words && words.text!==word){game.remove(words);words=undefined;}
      if(word && !words)words=write(word,'left');
      if(words)words.color=tint;
      if(!figure){
        figures.push(figure=createBitmapText({font:atlas.font,pages:atlas.pages,letterSpacing:-2*guard}));
        figure.display.scaleX=figure.display.scaleY=scale;
        figure.display.y=(.35*page-atlas.font.base)*scale;
        root.addChild(figure.display);
      }
      figure.display.visible=true;
      figure.text=found.replaceAll(' ','');figure.color=tint;
      // The page leaves room for the edge around each figure; the ends of the reading are those of the figures.
      // A picture of a word has room for its edge at both ends, and starts that far to the left of the word.
      const box=words?.getBounds(),wide=box?box.width+2*box.x:0,gap=box?size*.3:0;
      const long=(figure.width-2*guard)*scale;
      const from=align==='left'?0:-long-gap-wide;
      figure.display.x=from+(before?wide+gap:0)-guard*scale;
      if(words)words.x=before?from:from+long+gap;
    }
    all.push(draw);
    return {
      get text(){return text;},
      set text(value){if(value!==text){text=value;draw();}},
      get color(){return tint;},
      set color(value){if(value!==tint){tint=value;draw();}}
    };
  }
  return {ready,add};
}
