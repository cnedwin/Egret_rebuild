import { mountPrint } from './prints.ts';
import { hangSeal } from './still-prints.ts';
import type { Graphics, PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content,countWord,type Point,type RecipeRow } from '../data.ts';
import { keeperLine, sound } from '../audio.ts';
import { state } from '../state.ts';
import { drawFlower } from './fight-effects.ts';
import { figures, passage } from './paper-ui.ts';
import { cream, gold, label, lampLight } from './street.ts';
import { readScene } from './reading.ts';
import { signatureTiming,weaveFrame } from '../signature-timing.ts';
import { acrossScreen, page } from './screen-fit.ts';

export const paperY=472;
const centerY=263, materialX=[108,342];

function ability(recipe:RecipeRow,en:boolean) {
  const item=content.tubes[recipe.result];
  return en?item.descriptionEn:item.descriptionZh;
}

/** Browse the printed recipe book or page through just the pairs in the pouch. */
export function mountRecipeBook(g:PlayGame,w:WingContext,recipes:RecipeRow[],start:number,ready:boolean) {
  const en=w.language==='en',lang=en?'en':'zh';
  const caption=label(g,'',225,199,18,gold);
  lampLight(g,page(g),225,267,104,92,.8);
  const name=label(g,'',225,328,en?24:28,gold,true);
  const effect=passage(g,w,'',225,386,368,72,18,cream);
  const pages=recipes.map(r=>{
    const pair=[r.a,r.b].map((id,i)=>{
      const tube=content.tubes[id];
      return [
        mountPrint(g,w,tube.slot,{x:materialX[i],y:paperY,width:72,height:72,layer:page(g),role:'reward'}),
        label(g,tube[lang],materialX[i],525,en?18:20,cream,true)
      ];
    });
    return [mountPrint(g,w,content.tubes[r.result].slot,{x:225,y:267,width:83,height:83,layer:page(g),role:'reward'}),...pair.flat()];
  });
  const seal=hangSeal(g,w,'ui-fusion',page(g),54);
  seal.x=225;seal.y=paperY;
  const ranks=label(g,'',225,551,18,cream);
  const pageLabel=label(g,'',225,598,18,gold);
  let leaf=start;
  const redraw=()=>{
    const r=recipes[leaf];
    caption.text=w.text(ready?'fusionReady':'recipeNeed',{n:content.rules.maxTubeLevel});
    name.text=r[lang];
    effect.set({text:figures(ability(r,en),0xffd36e)});
    ranks.text=w.text('fusionLevels',{a:state.inventory[r.a]??0,b:state.inventory[r.b]??0,max:content.rules.maxTubeLevel});
    pageLabel.text=w.text('recipePage',{n:leaf+1,total:recipes.length});
    pages.forEach((nodes,i)=>nodes.forEach(node=>{node.visible=leaf===i;}));
  };
  redraw();
  readScene(w,()=>{
    const recipe=recipes[leaf];
    return [name.text,content.tubes[recipe.a][lang],content.tubes[recipe.b][lang],
      caption.text,ranks.text,ability(recipe,en),pageLabel.text].join(' · ');
  });
  return {current:()=>recipes[leaf],seal,
    move(step:number) {
      leaf=(leaf+step+recipes.length)%recipes.length;
      redraw();sound(g,'switch');
    }};
}

const threadColours=[0xff533e,0xffaf2b];
const threadLight=[0xffb88d,0xffff9d];

/** The fire rises from the two actual material positions on the book. Opposite
 * phases wind a turn and a half around one vertical axis and converge at its tip. */
function flamePoint(progress:number,i:number) {
  const radius=(materialX[1]-225)*(1+Math.sin(Math.PI*progress)*.65)*Math.pow(1-progress,.68);
  const angle=progress*Math.PI*3+(i===0?Math.PI:0);
  return {x:225+Math.cos(angle)*radius,y:paperY+(centerY-paperY)*progress+Math.sin(angle)*radius*.19};
}

/** A burning thread along `path`, wider and brighter towards its head. Every piece ends on the slant on which the next one
 * starts, so the light has no notch where the path bends. */
function thread(p:Graphics,path:readonly Point[],color:number,tail:number,head:number,strength:number) {
  const last=path.length-1;
  const cuts=path.map((_,j)=>{
    const a=path[Math.max(0,j-1)],b=path[Math.min(last,j+1)],half=(tail+(head-tail)*j/last)/2/(Math.hypot(b.x-a.x,b.y-a.y)||1);
    return {x:(a.y-b.y)*half,y:(b.x-a.x)*half};
  });
  for(let j=1;j<=last;j++) {
    const a=path[j-1],b=path[j],m=cuts[j-1],n=cuts[j];
    if(Math.hypot(b.x-a.x,b.y-a.y)<.1) continue;
    p.beginFill(color,strength*(.18+.77*j/last)).moveTo(a.x+m.x,a.y+m.y).lineTo(b.x+n.x,b.y+n.y).lineTo(b.x-n.x,b.y-n.y)
      .lineTo(a.x-m.x,a.y-m.y).lineTo(a.x+m.x,a.y+m.y).endFill();
  }
}

export function mountWeave(g:PlayGame,w:WingContext,recipe:RecipeRow,done:()=>void) {
  const en=w.language==='en';
  // Night closes in over the whole screen, deepest at its edges, and the two fuses are light in it.
  const veil=acrossScreen(g,page(g),({graphics:p},x,y,width,height)=>{
    p.beginRadialGradientFill(225,330,Math.max(width,height)*.62,[{offset:0,color:0x2a2036},{offset:.4,color:0x101429},{offset:1,color:0x04060d}])
      .drawRect(x,y,width,height).endFill();
  });
  w.tag(veil,{id:'fusion-night',label:w.text('fusionTitle'),role:'scenery'});
  const flower=g.sprite(p=>drawFlower(p,0xffa838,48,112),page(g));
  flower.x=225;flower.y=centerY;flower.blendMode='add';flower.visible=false;
  const lines=g.sprite(undefined,page(g));
  lines.blendMode='add';
  const heads=[recipe.a,recipe.b].map(id=>mountPrint(g,w,content.tubes[id].slot,{
    x:225,y:paperY,width:54,height:54,layer:page(g),role:'reward'
  }));
  const item=mountPrint(g,w,content.tubes[recipe.result].slot,{x:225,y:centerY,width:143,height:143,layer:page(g),role:'reward'});
  w.tag(item,{id:'bound-'+recipe.result,label:recipe[en?'en':'zh'],role:'reward'});
  const title=label(g,recipe[en?'en':'zh'],225,412,en?28:36,gold,true);
  const detail=passage(g,w,figures(ability(recipe,en),0xffd36e),225,494,376,96,20,cream);
  const first=label(g,w.text('ignitionHint',{n:countWord(content.arena.lights.length,w.language)}),225,586,18,gold);
  const subtitle=label(g,keeperLine(w,'fuse'),225,649,19,cream);
  readScene(w,()=>[subtitle.text,title.text,first.text].join(' · '));
  const clock={elapsed:0,closed:false,opened:false,crossed:false};
  const finish=()=>{
    if(clock.closed) return;
    clock.closed=true;done();
  };
  function draw(dt:number) {
    if(clock.closed) return;
    clock.elapsed+=dt;
    const {t,reveal,moving,start,end}=weaveFrame(clock.elapsed,g.reducedMotion);
    if(!clock.crossed && clock.elapsed>=.36) {clock.crossed=true;sound(g,'weave',1.335);}
    veil.alpha=.65+.35*Math.min(clock.elapsed/.18,1);
    subtitle.alpha=1-Math.min(reveal*1.6,1);
    const p=lines.graphics.clear();
    for(let i=0;i<2;i++) {
      const head=heads[i];
      head.visible=moving;
      const point=flamePoint(t,i);
      head.x=point.x;head.y=point.y;head.rotation=(i===0?-1:1)*t*45;head.alpha=Math.max(0,1-t*3);
      // In calm mode the engraved paths stay still and change only in opacity.
      const steps=32,path=Array.from({length:steps+1},(_,j)=>flamePoint(start+(end-start)*j/steps,i));
      const strength=(1-reveal)*(g.reducedMotion?.7:1);
      if(strength>0) {
        thread(p,path,threadColours[i],6,26,strength*.14);
        thread(p,path,threadColours[i],3.5,14,strength*.34);
        thread(p,path,threadColours[i],2,7,strength);
        thread(p,path,threadLight[i],1,2.8,strength);
        for(let j=4;j<=steps;j+=4)
          p.beginFill(threadColours[i],strength*(.18+.77*j/steps)).drawCircle(path[j].x+Math.sin(j+i)*12,path[j].y+7,2.1).endFill();
      }
      if(moving) {
        p.beginRadialGradientFill(point.x,point.y,46,[{offset:0,color:0xffffff},{offset:.16,color:threadLight[i]},
          {offset:.4,color:threadColours[i],alpha:.5},{offset:1,color:threadColours[i],alpha:0}]).drawCircle(point.x,point.y,46).endFill();
        p.beginFill(threadLight[i]).moveTo(point.x,point.y-12).lineTo(point.x+4,point.y-3)
          .lineTo(point.x+12,point.y).lineTo(point.x+4,point.y+3).lineTo(point.x,point.y+12)
          .lineTo(point.x-4,point.y+3).lineTo(point.x-12,point.y).lineTo(point.x-4,point.y-3)
          .lineTo(point.x,point.y-12).endFill();
      }
    }
    if(t===1&&!clock.opened) {
      clock.opened=true;sound(g,'reward',1.32);
      if(!g.reducedMotion) g.burst(225,centerY,{color:gold,count:19,speed:85,size:3,life:.39,gravity:25});
    }
    // Type is fully legible for the latter part of the four-tenths reveal.
    const opacity=Math.min(reveal*3,1);
    item.alpha=title.alpha=first.alpha=detail.alpha=opacity;
    // The bound tube opens in a flower of its own, which fades to the light that the print keeps.
    flower.visible=reveal>0;
    if(flower.visible) {
      const since=clock.elapsed-signatureTiming().weave,burst=g.reducedMotion?1:1-(1-Math.min(1,since/.6))**3;
      flower.scaleX=flower.scaleY=.35+.65*burst;
      flower.rotation=g.reducedMotion?0:since*7;
      flower.alpha=opacity*(g.reducedMotion?.5:1-.42*Math.min(1,Math.max(0,since-.4)/.8));
    }
    item.scaleX=item.scaleY=g.reducedMotion?1:.78+Math.min(reveal*1.8,1)*.22;
    if(clock.elapsed>=signatureTiming().weave+signatureTiming().reveal+signatureTiming().display) finish();
  }
  draw(0);
  return {draw,finish};
}
