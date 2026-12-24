import { Bitmap, type PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { bestStarsTotal } from '../ratings.ts';
import { content } from '../data.ts';
import { state } from '../state.ts';
import { hangPrint, preparedPrint, prepareCurtain } from './curtain-art.ts';
import { band, button, cream, gold, house, label, lampLight, page, passage, rim, told } from './chrome.ts';
import { sealRow } from './seals.ts';

/** Three panels share one continuous print. Each piece travels on its own mount;
 * once the edges meet we replace the panels with the single unbroken city slot. */
export async function morningCity(game: PlayGame, w: WingContext, map: () => void, home: () => void) {
  const world = game.world, panelFoot = 466;
  // The neighbouring bays of the town, dimmed: on a long screen the dawn goes on past the frame.
  const joined = house(game, w, 'ending-city', panelFoot / 2, panelFoot);
  joined.visible = false;
  await prepareCurtain(game,w,'ending-city');
  const image=preparedPrint(w,'ending-city')!;
  const panels = [-1,0,1].map((side,i)=>{
    const layer=game.sprite(undefined,world);
    const part=new Bitmap(image);
    const left=Math.round(i*image.value.width/3);
    const width=Math.round((i+1)*image.value.width/3)-left;
    part.sourceRect={x:left,y:0,width,height:image.value.height};
    part.scaleX=320/width; part.scaleY=panelFoot/image.value.height;
    part.x=i*320; layer.addChild(part);
    layer.x=side*66; layer.y=i===1?-43:20;
    return layer;
  });
  // Window centres follow the cookshop, dye bench and loom on this particular print.
  const windows = [[104,326],[330,334],[845,325]];
  const residents = windows.map(([x,y], i) => {
    const light=lampLight(game,world,x,y,86,62,.95,0xffbf5e);
    const person = w.slot2d('window-' + ['cook','dyer','family'][i], {
      layer:world,x,y:y+2,width:76,height:68,role:'decoration',fallbackDraw() {}
    });
    light.alpha=person.alpha=0;
    return {light,person};
  });
  // The company bows in the first light, and it shows at their edges.
  const dawn=lampLight(game,world,473,112,190,120,.55,0xffd27a), troupe=game.sprite(undefined,world);
  troupe.renderEffect=rim;
  const leaders = content.heroes.map((h,i) => {
    const figure=w.slot2d('hero-' + h.slot.slice(5),{layer:troupe,x:387+i*86,y:i===1?113:124,width:73,height:86,role:'actor',fallbackDraw() {}});
    w.act(figure,'cheer');
    return figure;
  });
  const thread=game.sprite(undefined,world);
  const frame=hangPrint(game,w,'proscenium',world);
  frame.x=480; frame.y=270;
  band(game,'head',59);
  label(game,w.text('end'),38,29,29,cream,'left',true);
  // The curtain call opens only with all nine scenes cleared; the bar below shows their seals and the total,
  // so the closing line has the header to itself (a count beside it ran into the English line).
  label(game,w.text('endLine'),520,30,w.language==='en'?21:25,cream,'center',true);
  band(game,405,'foot');
  for(let act=0;act<content.acts.length;act++){
    const spacing=657/content.acts.length, x=25.5+(act+.5)*spacing;
    const scenes=content.levels.filter(level=>level.act===content.acts[act].id);
    label(game,w.language==='en'?content.acts[act].tagEn:content.acts[act].tagZh,x,429,18,gold,'center',true);
    scenes.forEach((level,j)=>sealRow(game,w,page(game),x+(j-(scenes.length-1)/2)*Math.min(64,spacing/scenes.length),449,18,
      state.bestStars[level.id]??0,true));
  }
  passage(game,w,told(w,'starTotal',{n:bestStarsTotal(state),m:content.levels.length*3},gold),806,424,260,30,21,cream,{bold:true,maxLines:1});
  button(game,w,w.text('map'),810,489,225,map,true);
  button(game,w,w.text('home'),137,498,174,home);
  let age=0;
  return (dt:number)=>{
    age+=dt;
    const phase=game.reducedMotion?1:Math.min(1,age/.92), loose=(1-phase)**3;
    panels.forEach((panel,i)=>{
      panel.visible=phase<1;
      if(panel.visible){panel.x=(i-1)*66*loose;panel.y=(i===1?-43:20)*loose;}
    });
    joined.visible=phase===1;
    const g=thread.graphics.clear();
    const sewn=game.reducedMotion?1:Math.min(1,age/1.65);
    for(let i=0;i<19*sewn;i++){
      const x=336+i*13, y=84+7*Math.sin(i*.44);
      g.lineStyle(2,0x663723,.86).moveTo(x,y).lineTo(x+8,y+3);
      g.lineStyle(1,0xffe39b).moveTo(x,y-1).lineTo(x+8,y+2);
    }
    leaders.forEach((art,i)=>{art.rotation=game.reducedMotion?0:3*Math.sin(Math.min(age,2)*4+i)*Math.max(0,1-age/2);});
    residents.forEach(({light,person},i)=>{
      const fade=game.reducedMotion?1:Math.max(0,Math.min(1,(age-.55-i*.17)*3));
      person.alpha=fade*.9;
      light.alpha=fade*(game.reducedMotion ? .82 : .82+.09*Math.sin(age*1.4+i));
    });
    if(!game.reducedMotion)dawn.alpha=.85+.15*Math.sin(age*1.7);
    if(game.keys.pressed('enter','space','pad:a'))map();
    else if(game.keys.pressed('escape','backspace','pad:b'))home();
  };
}
