import { feel } from '../content.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData, BoardLayout } from '../data.ts';
import type { GameState } from '../state.ts';
import type { Action } from '../rules.ts';
import { art, namedButtonArea, label, star } from './widgets.ts';

export function cellCenter(i:number,b:BoardLayout) {
  return {x:b.x+(i%b.columns+.5)*b.cellWidth,y:b.y+(Math.floor(i/b.columns)+.5)*b.cellHeight};
}

function cellAt(x:number,y:number,b:BoardLayout) {
  const c=Math.floor((x-b.x)/b.cellWidth),r=Math.floor((y-b.y)/b.cellHeight);
  return c>=0&&c<b.columns&&r>=0&&r<b.rows?r*b.columns+c:-1;
}

type BoardInput = {
  tap(i:number):void;
  drag(i:number,to:number,item:string):void;
  stock(i:number,item:string,stall?:string):void;
  info(i:number):void;
};

export function buildBoard(game:PlayGame,wing:WingContext,layer:Sprite,state:GameState,data:MarketData,input:BoardInput) {
  const b=data.board;
  const width=b.columns*b.cellWidth,height=b.rows*b.cellHeight;
  const {x,y}=b;
  const frame=game.sprite(g=>{
    g.beginFill(0x482b30).drawRoundRect(x-12,y-6,width+24,height+13,18).endFill();
    g.lineStyle(1,0xc27c44).beginFill(0x795039).drawRoundRect(x-7,y-3,width+14,height+7,13).endFill();
    g.lineStyle(1,0xf5c282,.85).drawRoundRect(x-4,y-1,width+8,height+3,9);
  },layer);
  wing.tag(frame,{id:'prep-board',role:'board',label:wing.text('counter.board')});
  const surface=game.sprite(undefined,layer);
  surface.clipRect={x:x-8,y:y-4,width:width+16,height:height+10};
  art(wing,surface,'prep-board',x+width/2,y+height/2,width+18,height+12);
  // One translucent wash and inset wooden seams leave the painted grain visible.
  game.sprite(g=>g.beginFill(0xffe6b3,.32).drawRect(x,y,width,height).endFill(),layer);
  for(let r=0;r<=b.rows;r++)game.sprite(g=>{
    const edge=y+r*b.cellHeight;
    g.beginFill(0x805329,.83).drawRect(x,edge-1,width,1.7).endFill();
    g.beginFill(0xffe7ad,.63).drawRect(x,edge+1,width,1).endFill();
  },layer);
  for(let c=0;c<=b.columns;c++)game.sprite(g=>{
    const edge=x+c*b.cellWidth;
    g.beginFill(0x805329,.83).drawRect(edge-1,y,1.7,height).endFill();
    g.beginFill(0xffe7ad,.63).drawRect(edge+1,y,1,height).endFill();
  },layer);
  const contents=game.sprite(undefined,layer);
  const hints=game.sprite(undefined,layer);
  const selection=game.sprite(g=>{
    g.lineStyle(2.8,0x3c6e5e).beginFill(0x7bcaa4,.13).drawRoundRect(-26,-23,52,46,8).endFill();
    g.lineStyle(1,0xffedb8).drawRoundRect(-24.2,-21.3,48.4,42.6,6);
  },hints);
  const focus=game.sprite(g=>g.lineStyle(2,0x48324a,.82).drawRoundRect(-24,-21,48,42,7),hints);
  const trace=game.sprite(undefined,hints);
  const glint=game.sprite(g=>star(g,0,0,4,6,0xffefaf),hints);
  const hand=art(wing,hints,'ui-hint-hand',0,0,34,27);
  const prompt=game.sprite(undefined,hints);
  const instruction=data.tutorial[0][wing.language];
  const promptWidth=wing.language==='zh'?224:286;
  game.sprite(g=>{
    g.lineStyle(1,0xd4b37d).beginFill(0x355446,.97)
      .drawRoundRect(-promptWidth/2,-14,promptWidth,28,13).endFill();
    g.lineStyle().beginFill(0x355446).moveTo(-5,12).lineTo(0,18).lineTo(5,12).lineTo(-5,12).endFill();
  },prompt);
  const promptLabel=label(game,prompt,instruction,0,0,wing.language==='zh'?15:14,0xffedc1,{align:'center',bold:true});
  const faces:({id:string;root:Sprite}|null)[]=Array(b.rows*b.columns).fill(null);
  // Keep retired dish faces in this scene. A fast second merge may arrive while its slot is mounting.
  const spareFaces=new Map<string,Sprite[]>();
  const ghosts=new Map<string,Sprite>();
  const controls=game.sprite(undefined,layer);
  const cells:ReturnType<typeof namedButtonArea>[]=[];
  let drag: {from:number;item:string;ghost:Sprite}|undefined;
  let hover=-1;
  const returnGhost=()=>{
    if(!drag)return;
    const old=faces[drag.from];
    if(old&&!old.root.isDisposed)old.root.alpha=1;
    if(!drag.ghost.isDisposed)drag.ghost.visible=false;
    drag=undefined;hover=-1;
  };
  for(let i=0;i<faces.length;i++) {
    const p=cellCenter(i,b);
    const hit=namedButtonArea(game,controls,p.x,p.y,b.cellWidth,b.cellHeight,wing.text('counter.board'),()=>input.tap(i));
    cells.push(hit);
    game.gestures(hit,{
      hold:()=>{if(!layer.isDisposed&&layer.parent&&state.board[i])input.info(i);},
      drag:e=>{
        if(layer.isDisposed||!layer.parent||hit.isDisposed||game.scope.signal.aborted)return;
        if (e.phase==='start') {
          const id=state.board[i];
          if(!id||drag)return;
          const ghost=ghosts.get(id)??art(wing,layer,data.items[id].slot,e.x,e.y,51,48);
          ghosts.set(id,ghost);
          ghost.visible=true;
          drag={from:i,item:id,ghost};
          if(faces[i])faces[i].root.alpha=.28;
        }
        if(!drag||drag.from!==i)return;
        drag.ghost.x=e.x;drag.ghost.y=e.y;
        hover=cellAt(e.x,e.y,b);
        if(e.phase==='cancel'){returnGhost();return;}
        if(e.phase==='end') {
          const item=drag.item,target=hover;
          const stall=e.y>=74&&e.y<=173 ? data.street.stalls.find(s=>
            state.stalls[s.id]&&Math.abs(e.x-s.x)<=62) : undefined;
          const dock=e.y>=742&&e.y<=794&&e.x>=293&&e.x<=359;
          returnGhost();
          if(stall||dock)input.stock(i,item,stall?.id);
          else if(target!==i)input.drag(i,target,item);
        }
      }
    });
  }
  let elapsed=0, traceKey='';
  function pulseCell(i:number) {
    const root=faces[i]?.root;
    if(!root||root.isDisposed||layer.isDisposed||game.reducedMotion)return;
    root.scaleX=.77;root.scaleY=.77;
    const pop=feel('mergePop'), seconds=feel('mergeTime');
    game.tween(root).to({scaleX:pop,scaleY:pop},seconds*.44,'quadOut').to({scaleX:1,scaleY:1},seconds*.56,'quadOut');
  }
  let semanticKey='';
  function update(dt:number,selected:number,focusCell:number,guideAction:Action|null,guideText:string) {
    if(layer.isDisposed||!layer.parent||game.scope.signal.aborted)return;
    elapsed+=dt;
    const inventory=selected+'|'+state.board.join('.');
    if(semanticKey!==inventory) {
      semanticKey=inventory;
      const held=state.board[selected];
      cells.forEach((hit,i)=>{
        const id=state.board[i],dish=data.items[id??''];
        const where=wing.text('counter.cell',{r:Math.floor(i/b.columns)+1,c:i%b.columns+1});
        const value=dish?dish[wing.language]+' · '+wing.text('dishTier',{n:dish.tier}):wing.text('counter.empty');
        const action=i===selected?'counter.deselect':held
          ?!id?'counter.moveHere':held===id&&dish?.next?'counter.mergeHere':'counter.incompatible'
          :'counter.pick';
        const name=where+' · '+value+' · '+wing.text(action);
        if(hit.label.text!==name)hit.label.text=name;
      });
    }
    for(let i=0;i<faces.length;i++) {
      const id=state.board[i],old=faces[i];
      if((old?.id??null)===id)continue;
      if(old){
        old.root.visible=false;
        const spare=spareFaces.get(old.id)??[];
        if(spare.length<2) {
          spare.push(old.root);
          spareFaces.set(old.id,spare);
        } else {
          const retired=old.root;
          game.after(1,()=>{if(!retired.isDisposed)game.remove(retired);});
        }
        faces[i]=null;
      }
      if(!id)continue;
      const item=data.items[id];
      const reused=spareFaces.get(id)?.pop();
      const root=reused??game.sprite(undefined,contents), p=cellCenter(i,b);
      root.name='board-dish-'+id;
      root.x=p.x;root.y=p.y;
      root.visible=true;root.alpha=1;
      if(!reused) {
        game.sprite(g=>g.beginFill(0x80502f,.25).drawEllipse(-18,10,36,8).endFill(),root);
        art(wing,root,item.slot,0,-2,47,43);
        game.sprite(g=>g.lineStyle(.9,0xffddb0).beginFill(data.tiers.find(t=>t.tier===item.tier)?.displayable?0x98502f:0x366351)
          .drawRoundRect(6,3,21,21,6).endFill(),root);
        label(game,root,item.tier,16.5,13.5,16,0xfff0cb,{align:'center',bold:true});
      }
      wing.tag(root,{id:'dish-'+i,role:'item',label:item[wing.language]});
      faces[i]={root,id};
      if(elapsed>0)pulseCell(i);
    }
    const cursor=hover>=0?hover:selected;
    selection.visible=cursor>=0;
    if(cursor>=0)Object.assign(selection,cellCenter(cursor,b));
    focus.visible=focusCell>=0;
    if(focusCell>=0)Object.assign(focus,cellCenter(focusCell,b));
    const targets=!drag&&guideAction?.type==='drop'?[guideAction.from,guideAction.to]:[];
    const stockCell=!drag&&guideAction?.type==='stock'&&selected!==guideAction.from?guideAction.from:-1;
    const key=stockCell>=0?'stock-'+stockCell:targets.join('-');
    trace.visible=glint.visible=hand.visible=prompt.visible=targets.length>=2;
    if(stockCell>=0){
      const p=cellCenter(stockCell,b);
      trace.visible=true;
      if(traceKey!==key)trace.graphics.clear().lineStyle(2.5,0xffed9f).drawRoundRect(p.x-26,p.y-23,52,46,8);
    }
    if(targets.length>=2) {
      if(promptLabel.text!==guideText){
        promptLabel.text=guideText;
        promptLabel.scaleX=Math.min(1,(promptWidth-16)/Math.max(1,promptLabel.width));
      }
      const a=cellCenter(targets[0],b),d=cellCenter(targets[1],b),mx=(a.x+d.x)/2,my=(a.y+d.y)/2-31;
      prompt.x=Math.max(x+promptWidth/2,Math.min(x+width-promptWidth/2,mx));
      const positions=[Math.min(a.y,d.y)-58,Math.max(a.y,d.y)+54];
      const free=positions.find(cy=>cy>=y+14&&cy<=y+height-18&&
        !state.board.some((id,i)=>{
          if(!id)return false;
          const tile=cellCenter(i,b);
          return Math.abs(tile.x-prompt.x)<promptWidth/2+24 && Math.abs(tile.y-cy)<39;
        }));
      prompt.visible=free!==undefined;
      if(free!==undefined)prompt.y=free;
      if(key!==traceKey) {
        const g=trace.graphics.clear();
        for(const p of [a,d]) {
          g.lineStyle(2,0xffefaf,.95).drawRoundRect(p.x-26,p.y-23,52,46,8);
          g.lineStyle(1,0x9c6b32,.8).drawRoundRect(p.x-25,p.y-22,50,44,7);
        }
        g.lineStyle(3,0x805233,.45).moveTo(a.x+7,a.y-18).curveTo(mx,my-1,d.x-7,d.y-18);
        g.lineStyle(1.5,0xffe9a9,.97).moveTo(a.x+7,a.y-19).curveTo(mx,my-2,d.x-7,d.y-19);
      }
      const q=game.reducedMotion ? .5 : (elapsed*.72)%1;
      glint.x=(1-q)*(1-q)*(a.x+7)+2*(1-q)*q*mx+q*q*(d.x-7);
      glint.y=(1-q)*(1-q)*(a.y-19)+2*(1-q)*q*(my-2)+q*q*(d.y-19);
      glint.alpha=.62+Math.sin(q*Math.PI)*.38;
      hand.x=glint.x-12;hand.y=glint.y-10;
    }
    traceKey=key;
    return prompt.visible;
  }
  function previewDrop(from:number,to:number){
    const face=faces[from]?.root;
    if(!face||layer.isDisposed||!layer.parent)return;
    const target=cellCenter(to,b);
    if(game.reducedMotion){face.alpha=.65;return;}
    const lift={x:(face.x+target.x)/2,y:Math.min(face.y,target.y)-17};
    game.tween(face).to(lift,.22,'quadOut').to(target,.2,'quadIn');
  }
  return {update,pulseCell,previewDrop};
}
