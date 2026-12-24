import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import type { PrepPlan } from '../rules/prep.ts';
import { edgeOf } from './pen.ts';
import { art, broad, label, star } from './widgets.ts';

export function prepLine(wing:WingContext,state:GameState,data:MarketData,plan:PrepPlan) {
  const {step,target,remaining}=plan;
  const gen=data.generators[data.chains[data.items[target].chain].generator];
  if(step?.type==='selectChain')return wing.text('counter.use',{dish:gen[wing.language]});
  if(step?.type==='drop')return wing.text('counter.guidePair',{dish:data.items[step.expected!][wing.language]});
  if(!remaining)return wing.text('counter.prepared',{dish:data.items[target][wing.language]});
  if(!step)return wing.text(state.board.includes(null)?'err_energy':'err_full');
  return wing.text('counter.left',{dish:data.items[gen.item][wing.language],n:remaining});
}

/** A removable kitchen note over otherwise unused wells. It has no input
 * surface and disappears on selection, keyboard focus or a drag in the area. */
export function buildPrepNote(game:PlayGame,wing:WingContext,layer:Sprite,data:MarketData) {
  const b=data.board, x=b.x+b.columns*b.cellWidth/2, y=b.y+b.rows*b.cellHeight/2;
  const soft=edgeOf(game);
  const note=game.sprite(g=>{
    // Rims are filled shapes under a smaller face, and only an outer rim has a soft edge. A soft line takes six times as much.
    // Folded red ribbon and double gilt edging on a dark enamel sign.
    for(const side of [-1,1]){
      g.beginFill(0x943622).moveTo(side*105,-22).lineTo(side*143,-22)
        .lineTo(side*133,-1).lineTo(side*143,20).lineTo(side*105,20).lineTo(side*105,-22).endFill();
    }
    broad(g).beginFill(0x663414,.35).drawRoundRect(-123,-42,246,94,23).endFill();
    g.smoothing=soft;
    g.beginFill(0x703916).drawRoundRect(-124,-48,248,96,24).endFill();
    broad(g).beginLinearGradientFill(0,-48,0,45,[
      {offset:0,color:0x186361},{offset:1,color:0x072f37}
    ]).drawRoundRect(-122,-46,244,92,22).endFill();
    g.smoothing=soft;
    g.lineStyle(1.3,0xf2bd70).drawRoundRect(-119,-43,238,86,20).lineStyle();
    for(const dx of [-92,92])star(g,dx,-28,3,5,0xffdf92);
    // Steam basket rim and a crescent of woven bamboo below the dish.
    g.lineStyle().beginFill(0x713916).drawEllipse(-111.6,-9.6,81.3,47.3).endFill();
    broad(g).beginFill(0xc07635).drawEllipse(-110.3,-8.3,78.7,44.7).endFill();
    g.smoothing=soft;
    g.beginFill(0xffd487).drawEllipse(-111.6,-16.6,81.3,47.3).endFill();
    broad(g).beginFill(0xf4b65c).drawEllipse(-110.3,-15.3,78.7,44.7).endFill();
    g.beginFill(0x834018).drawEllipse(-106.5,-12.5,71,39).endFill();
    g.beginFill(0x914c20).drawEllipse(-105.5,-11.5,69,37).endFill();
    for(const dx of [-92,-78,-64,-50])g.lineStyle(1,0x86471b).moveTo(dx,28).lineTo(dx,33);
    g.lineStyle(1,0xd6af72,.58).moveTo(-22,10).lineTo(105,10);
  },layer);
  note.name='prep-note';note.x=x;note.y=y;note.touchEnabled=false;
  const cn=wing.language==='zh';
  const heading=label(game,note,'',32,-28,16,0xffd78b,{align:'center',bold:true});
  const name=label(game,note,'',41,-5,cn?23:19,0xfff1cb,{align:'center',bold:true});
  const tip=label(game,note,'',41,26,16,0xffe8b9,{align:'center'});
  const landing=game.sprite(g=>{
    g.lineStyle(2,0x116958,.9).beginFill(0xfff9dc,.54).drawRoundRect(-25,-22,50,44,9).endFill();
    g.lineStyle().beginFill(0x105453).drawCircle(-17,-14,8).endFill();
    g.beginFill(0xffedbf).drawRect(-21,-15,8,2).drawRect(-18,-18,2,8).endFill();
  },layer);
  landing.touchEnabled=false;
  let dish:Sprite|undefined,ghost:Sprite|undefined,dishId='',ingredient='';
  function set(node:typeof name,s:string,w:number) {
    if(node.text===s)return;
    node.text=s;node.scaleX=Math.min(1,w/Math.max(1,node.width));
  }
  return (plan:PrepPlan|null,line:string,free:boolean,spot:{x:number;y:number}|null)=>{
    note.visible=!!plan && free && plan.step?.type!=='drop';
    landing.visible=!!spot;
    if(!plan)return;
    if(note.visible){
      const item=data.items[plan.target];
      if(dishId!==item.id){
        if(dish)game.remove(dish);
        dish=art(wing,note,item.slot,-71,-7,72,64);
        dishId=item.id;
      }
      const ready=plan.waiting&&!plan.remaining;
      set(heading,wing.text(plan.waiting?'counter.ahead':'counter.needed'),110);
      set(name,item[wing.language],134);
      set(tip,ready?'✓ '+line:line,134);
    }
    if(spot && plan.step?.type==='generate'){
      const id=data.generators[data.chains[plan.step.chain!].generator].item;
      landing.x=spot.x;landing.y=spot.y;
      if(id!==ingredient){
        if(ghost)game.remove(ghost);
        ghost=art(wing,landing,data.items[id].slot,2,0,37,34);
        ghost.alpha=.44;ingredient=id;
      }
    }
  };
}
