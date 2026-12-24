import type {Play3DGame} from '@egret/3d';
import type {WingContext,WingUiButtonOptions} from '@egret/wing/runtime';
import {nextMenuTarget} from '../menu-navigation.ts';

type Target={readonly x:number;readonly y:number;width:number;height:number;tap:()=>void};

/** The same actions and hit rectangles serve touch, the directional pad and the left stick. */
export function createMenuFocus(game:Play3DGame,w:WingContext<Play3DGame>){
  const targets:Target[]=[];
  const mark=game.sprite(()=>{},game.ui);
  let selected=0;
  /** Where the mark was drawn: its button moves with the edge of the screen it belongs to. */
  let drawn={x:NaN,y:NaN};
  function directions(){
    const pad=game.keys.gamepad(),x=pad?.axis(0)??0,y=pad?.axis(1)??0;
    return [!!pad?.value(12)||y<-.6,!!pad?.value(13)||y>.6,
      !!pad?.value(14)||x<-.6,!!pad?.value(15)||x>.6,!!pad?.value(0),!!pad?.value(1)];
  }
  let held=directions();
  function paint(){
    const g=mark.graphics.clear(),t=targets[selected];
    if(!t)return;
    drawn={x:t.x,y:t.y};
    const halfW=t.width/2+4,halfH=t.height/2+4;
    for(const [width,color] of [[6,0x152f35],[3,0xffedbc]]){
      g.lineStyle(width,color);
      for(const dx of [-1,1])for(const dy of [-1,1]){
        const x=t.x+dx*halfW,y=t.y+dy*halfH;
        g.moveTo(x-dx*14,y).lineTo(x,y).lineTo(x,y-dy*11);
      }
    }
    game.ui.setChildIndex(mark,game.ui.numChildren-1);
  }
  function move(dx:number,dy:number){
    selected=nextMenuTarget(targets,selected,dx,dy);paint();
  }
  function add(t:Target,initial=false){
    const index=targets.push(t)-1;
    if(initial||index===0){selected=index;paint();}
    return ()=>{selected=index;paint();game.sfx.play('silk-tap');t.tap();};
  }
  return {
    add,
    button(words:string,options:WingUiButtonOptions&{x:number;y:number;width:number;height:number},tap:()=>void,initial=false){
      const {width,height,layer}=options;
      return w.ui.button(words,options,add({width,height,tap,
        get x(){return options.x+(layer?.x??0);},get y(){return options.y+(layer?.y??0);}},initial));
    },
    update(back?:()=>void){
      const next=directions(),edge=next.map((v,i)=>v&&!held[i]);held=next;
      const mine=targets[selected];
      if(mine&&(mine.x!==drawn.x||mine.y!==drawn.y))paint();
      if(game.asking||!targets.length)return;
      if(edge[5]||game.keys.pressed('escape')){if(back){game.sfx.play('silk-tap');back();}return;}
      if(edge[0]||game.keys.pressed('up','w'))move(0,-1);
      else if(edge[1]||game.keys.pressed('down','s'))move(0,1);
      else if(edge[2]||game.keys.pressed('left','a'))move(-1,0);
      else if(edge[3]||game.keys.pressed('right','d'))move(1,0);
      if(edge[4]||game.keys.pressed('space','enter')){game.sfx.play('silk-tap');targets[selected].tap();}
    }
  };
}
