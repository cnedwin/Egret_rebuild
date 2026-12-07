import { mountPrint } from './prints.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content,countWord,type RecipeRow } from '../data.ts';
import { keeperLine, sound } from '../audio.ts';
import { state } from '../state.ts';
import { printedLines } from './draft.ts';
import { cream, gold, label } from './street.ts';
import { readScene } from './reading.ts';
import { signatureTiming,weaveFrame } from '../signature-timing.ts';

export const paperY=472;
const centerY=263, materialX=[108,342];

function ability(recipe:RecipeRow,en:boolean) {
  const item=content.tubes[recipe.result];
  return en?item.descriptionEn:item.descriptionZh;
}

/** Browse the printed recipe book or page through just the pairs in the pouch. */
export function mountRecipeBook(g:PlayGame,w:WingContext,recipes:RecipeRow[],start:number,ready:boolean) {
  const en=w.language==='en',lang=en?'en':'zh';
  const caption=label(g,'',225,199,17,gold);
  const name=label(g,'',225,328,en?24:28,gold,true);
  const lines=Array.from({length:3},(_,i)=>label(g,'',225,366+i*21,17,cream));
  const pages=recipes.map(r=>{
    const pair=[r.a,r.b].map((id,i)=>{
      const tube=content.tubes[id];
      return [
        mountPrint(g,w,tube.slot,{x:materialX[i],y:paperY,width:72,height:72,layer:g.ui,role:'reward'}),
        label(g,tube[lang],materialX[i],525,en?16:19,cream,true)
      ];
    });
    return [mountPrint(g,w,content.tubes[r.result].slot,{x:225,y:267,width:83,height:83,layer:g.ui,role:'reward'}),...pair.flat()];
  });
  const seal=w.slot2d('ui-fusion',{x:225,y:paperY,width:52,height:52,layer:g.ui});
  const ranks=label(g,'',225,559,16,cream);
  const pageLabel=label(g,'',225,598,16,gold);
  let page=start;
  const redraw=()=>{
    const r=recipes[page];
    caption.text=w.text(ready?'fusionReady':'recipeNeed',{n:content.rules.maxTubeLevel});
    name.text=r[lang];
    const rows=printedLines(ability(r,en),en,18,362);
    lines.forEach((text,i)=>{text.text=rows[i]||'';});
    ranks.text=w.text('fusionLevels',{a:state.inventory[r.a]??0,b:state.inventory[r.b]??0,max:content.rules.maxTubeLevel});
    pageLabel.text=w.text('recipePage',{n:page+1,total:recipes.length});
    pages.forEach((nodes,i)=>nodes.forEach(node=>{node.visible=page===i;}));
  };
  redraw();
  readScene(w,()=>{
    const recipe=recipes[page];
    return [name.text,content.tubes[recipe.a][lang],content.tubes[recipe.b][lang],
      caption.text,ranks.text,ability(recipe,en),pageLabel.text].join(' · ');
  });
  return {current:()=>recipes[page],seal,
    move(step:number) {
      page=(page+step+recipes.length)%recipes.length;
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

export function mountWeave(g:PlayGame,w:WingContext,recipe:RecipeRow,done:()=>void) {
  const en=w.language==='en';
  const veil=g.sprite(p=>p.beginFill(0x0a1020).drawRect(0,0,450,800).endFill(),g.ui);
  w.tag(veil,{id:'fusion-night',label:w.text('fusionTitle'),role:'scenery'});
  const lines=g.sprite(undefined,g.ui);
  const heads=[recipe.a,recipe.b].map(id=>mountPrint(g,w,content.tubes[id].slot,{
    x:225,y:paperY,width:54,height:54,layer:g.ui,role:'reward'
  }));
  const halo=g.sprite(undefined,g.ui);
  const item=mountPrint(g,w,content.tubes[recipe.result].slot,{x:225,y:centerY,width:143,height:143,layer:g.ui,role:'reward'});
  w.tag(item,{id:'bound-'+recipe.result,label:recipe[en?'en':'zh'],role:'reward'});
  const title=label(g,recipe[en?'en':'zh'],225,412,en?28:36,gold,true);
  const words=printedLines(ability(recipe,en),en,18,365);
  const detail=words.map((s,i)=>label(g,s,225,465+25*i,18,cream));
  const first=label(g,w.text('ignitionHint',{n:countWord(content.arena.lights.length,w.language)}),225,586,17,gold);
  const subtitle=label(g,keeperLine(w,'fuse'),225,649,17,cream);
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
    veil.alpha=.65+.34*Math.min(clock.elapsed/.18,1);
    subtitle.alpha=1-Math.min(reveal*1.6,1);
    const p=lines.graphics.clear();
    for(let i=0;i<2;i++) {
      const head=heads[i];
      head.visible=moving;
      const point=flamePoint(t,i);
      head.x=point.x;head.y=point.y;head.rotation=(i===0?-1:1)*t*45;head.alpha=Math.max(0,1-t*3);
      // In calm mode the engraved paths stay still and change only in opacity.
      const steps=32;
      let from=flamePoint(start,i);
      for(let j=1;j<=steps;j++) {
        const fraction=j/steps,to=flamePoint(start+(end-start)*fraction,i);
        const alpha=(1-reveal)*(g.reducedMotion?.52:(.18+fraction*.77));
        p.lineStyle(4+fraction*11,threadColours[i],alpha*.36).moveTo(from.x,from.y).lineTo(to.x,to.y);
        p.lineStyle(2+fraction*5,threadColours[i],alpha).moveTo(from.x,from.y).lineTo(to.x,to.y);
        p.lineStyle(1+fraction*1.7,threadLight[i],alpha).moveTo(from.x,from.y).lineTo(to.x,to.y);
        if(j%4===0) {
          p.lineStyle(0).beginFill(threadColours[i],alpha).drawCircle(to.x+Math.sin(j+i)*12,to.y+7,2.1).endFill();
        }
        from=to;
      }
      if(moving) {
        p.lineStyle(0);
        for(const [r,a] of [[22,.11],[15,.23],[9,.96]]) p.beginFill(threadColours[i],a).drawCircle(point.x,point.y,r).endFill();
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
    item.alpha=title.alpha=first.alpha=opacity;
    detail.forEach(field=>{field.alpha=opacity;});
    item.scaleX=item.scaleY=g.reducedMotion?1:.78+Math.min(reveal*1.8,1)*.22;
    const rays=halo.graphics.clear();
    if(reveal>0) for(let i=0;i<24;i++) {
      const a=i*Math.PI/12,dx=Math.cos(a),dy=Math.sin(a);
      const length=68+(g.reducedMotion?14:26*reveal);
      rays.lineStyle(i%2?1:2,gold,opacity*.6).moveTo(225+dx*length,centerY+dy*length)
        .lineTo(225+dx*(length+(i%2?7:15)),centerY+dy*(length+(i%2?7:15)));
    }
    if(clock.elapsed>=signatureTiming().weave+signatureTiming().reveal+signatureTiming().display) finish();
  }
  draw(0);
  return {draw,finish};
}
