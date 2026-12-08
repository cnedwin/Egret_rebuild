import { Bitmap, type PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { bestStarsTotal } from '../ratings.ts';
import { content } from '../data.ts';
import { state } from '../state.ts';
import { box, button, cream, gold, label, line } from './chrome.ts';
import { sealRow } from './seals.ts';

/** Three panels share one continuous print. Each piece travels on its own mount;
 * once the edges meet we replace the panels with the single unbroken city slot. */
export async function morningCity(game: PlayGame, w: WingContext, map: () => void, home: () => void) {
  const world = game.world;
  const image=game.scope.use(await game.browser.loadTexture(w.asset('ending-city')));
  const panels = [-1,0,1].map((side,i)=>{
    const layer=game.sprite(undefined,world);
    const part=new Bitmap(image);
    const left=Math.round(i*image.value.width/3);
    const width=Math.round((i+1)*image.value.width/3)-left;
    part.sourceRect={x:left,y:0,width,height:image.value.height};
    part.scaleX=320/width; part.scaleY=466/image.value.height;
    part.x=i*320; layer.addChild(part);
    layer.x=side*66; layer.y=i===1?-43:20;
    return layer;
  });
  const joined=w.slot2d('ending-city',{layer:world,x:480,y:233,width:960,height:466,role:'backdrop',fallbackDraw() {}});
  joined.visible = false;
  // Window centres follow the cookshop, dye bench and loom on this particular print.
  const windows = [[104,326],[330,334],[845,325]];
  const residents = windows.map(([x,y], i) => {
    const light=game.sprite(g=>g.beginRadialGradientFill(0,0,54,[
      {offset:0,color:0xffecad,alpha:.95},{offset:.65,color:0xffcd78,alpha:.67},
      {offset:1,color:0xffb54c,alpha:0}],38).drawEllipse(-54,-38,108,76).endFill(),world);
    light.x=x; light.y=y;
    const person = w.slot2d('window-' + ['cook','dyer','family'][i], {
      layer:world,x,y:y+2,width:76,height:68,role:'decoration',fallbackDraw() {}
    });
    light.alpha=person.alpha=0;
    return {light,person};
  });
  const leaders = content.heroes.map((h,i) => {
    const figure=w.slot2d('hero-' + h.slot.slice(5),{layer:world,x:387+i*86,y:i===1?103:116,width:73,height:86,role:'actor',fallbackDraw() {}});
    w.act(figure,'cheer');
    return figure;
  });
  const thread=game.sprite(undefined,world);
  w.slot2d('proscenium',{layer:world,x:480,y:270,width:960,height:540,role:'decoration',fallbackDraw() {}});
  box(game,0,0,960,60,0x271c26,.9);
  line(game,0,59,960,gold,.78);
  label(game,w.text('end'),38,29,29,cream,'left',true);
  // The curtain call opens only with all nine scenes cleared; the bar below shows their seals and the total,
  // so the closing line has the header to itself (a count beside it ran into the English line).
  label(game,w.text('endLine'),520,30,w.language==='en'?21:25,cream,'center',true);
  box(game,0,405,960,135,0x241b24,.96);
  line(game,0,405,960,gold,.9);
  for(let act=0;act<content.acts.length;act++){
    const spacing=657/content.acts.length, x=25.5+(act+.5)*spacing;
    const scenes=content.levels.filter(level=>level.act===content.acts[act].id);
    label(game,w.language==='en'?content.acts[act].tagEn:content.acts[act].tagZh,x,429,18,gold,'center',true);
    scenes.forEach((level,j)=>sealRow(game,w,game.ui,x+(j-(scenes.length-1)/2)*Math.min(64,spacing/scenes.length),449,18,
      state.bestStars[level.id]??0,true));
  }
  label(game,w.text('starTotal',{n:bestStarsTotal(state),m:content.levels.length*3}),806,423,21,cream,'center',true);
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
    if(game.keys.pressed('enter','space','pad:a'))map();
    else if(game.keys.pressed('escape','backspace','pad:b'))home();
  };
}
