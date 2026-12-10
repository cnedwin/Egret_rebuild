import { feel } from '../content.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData, BoardLayout } from '../data.ts';
import type { GameState } from '../state.ts';
import { canMergeAt } from '../rules/board.ts';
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
  // Paint the inlaid porcelain wells once. The interactive grid and every
  // drop destination continue to use the editable board dimensions.
  game.sprite(g=>{
    for(let row=0;row<b.rows;row++)for(let col=0;col<b.columns;col++){
      const j=row*b.columns+col,p=cellCenter(j,b),w=b.cellWidth-4,h=b.cellHeight-4;
      const left=p.x-w/2,top=p.y-h/2;
      g.beginFill(0x502510,.45).drawRoundRect(left-1,top,w+2,h+2,12).endFill();
      g.beginFill(0xdb9859,.85).drawRoundRect(left,top,w,h,11).endFill();
      g.beginFill((row+col)%2?0xf8d99c:0xffeab7,.78).drawRoundRect(left,top,w,h-2,11).endFill();
      g.lineStyle(1,0xfff3c8,.81).moveTo(left+7,top+2).lineTo(left+w-7,top+2).endFill();
      g.lineStyle();
      if((col+row*3)%5===0) {
        for(const [dx,dy] of [[4,0],[-4,0],[0,4],[0,-4]]) {
          g.beginFill(0xa45521,.15).drawCircle(p.x+dx,p.y-1+dy,2.5).endFill();
        }
      }
    }
  },layer);
  const contents=game.sprite(undefined,layer);
  const hints=game.sprite(undefined,layer);
  const matches=game.sprite(undefined,hints);
  matches.touchEnabled=false;
  const selection=game.sprite(g=>{
    g.lineStyle(3,0xd54815).beginFill(0xffc034,.08).drawRoundRect(-26,-23,52,46,8).endFill();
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
    g.lineStyle(1,0xd4b37d).beginFill(0x083e41,.97)
      .drawRoundRect(-promptWidth/2,-14,promptWidth,28,13).endFill();
    g.lineStyle().beginFill(0x083e41).moveTo(-5,12).lineTo(0,18).lineTo(5,12).lineTo(-5,12).endFill();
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
  function markMatches(from:number) {
    // Redraw the jade corners only when the board or the held item changes.
    const p=matches.graphics.clear();
    matches.visible=false;
    if(from<0 || !state.board[from])return;
    const halfX=b.cellWidth/2-4, halfY=b.cellHeight/2-4;
    for(let i=0;i<state.board.length;i++){
      if(!canMergeAt(state,data,from,i))continue;
      matches.visible=true;
      const {x,y}=cellCenter(i,b);
      p.lineStyle(2.8,0x008675).beginFill(0x00dfbb,.12).drawRoundRect(x-halfX,y-halfY,halfX*2,halfY*2,7).endFill();
      for(const side of [-1,1]){
        const edge=x+side*(halfX-2);
        p.lineStyle(2,0xfff0ae).moveTo(edge-side*10,y-halfY+2)
          .lineTo(edge,y-halfY+2).lineTo(edge,y-halfY+12);
      }
      // A small plus stays legible without colour and clears the tier label.
      const stampX=x-halfX+5, stampY=y-halfY+5;
      p.lineStyle().beginFill(0x1f5547).drawCircle(stampX,stampY,8).endFill();
      p.beginFill(0xffefb4).drawRect(stampX-4,stampY-1,8,2).drawRect(stampX-1,stampY-4,2,8).endFill();
    }
  }
  function update(dt:number,selected:number,focusCell:number,guideAction:Action|null,guideText:string) {
    if(layer.isDisposed||!layer.parent||game.scope.signal.aborted)return;
    elapsed+=dt;
    const source=drag?.from ?? selected;
    const inventory=source+'|'+state.board.join('.');
    const calm=game.reducedMotion || wing.settings.values.calm;
    if(semanticKey!==inventory) {
      semanticKey=inventory;
      const held=state.board[source];
      markMatches(source);
      cells.forEach((hit,i)=>{
        const id=state.board[i],dish=data.items[id??''];
        const where=wing.text('counter.cell',{r:Math.floor(i/b.columns)+1,c:i%b.columns+1});
        const value=dish?dish[wing.language]+' · '+wing.text('dishTier',{n:dish.tier}):wing.text('counter.empty');
        const action=i===source?'counter.deselect':held
          ?!id?'counter.moveHere':canMergeAt(state,data,source,i)?'counter.mergeHere':'counter.incompatible'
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
        game.sprite(g=>g.beginFill(0x502214,.28).drawEllipse(-19,9,38,9).endFill(),root);
        art(wing,root,item.slot,-1,-2,48,44);
        game.sprite(g=>g.lineStyle(.9,0xffddb0).beginFill(data.tiers.find(t=>t.tier===item.tier)?.displayable?0xaa341e:0x075554)
          .drawCircle(16,13,10.5).endFill(),root);
        label(game,root,item.tier,16.5,13.5,16,0xfff0cb,{align:'center',bold:true});
      }
      wing.tag(root,{id:'dish-'+i,role:'item',label:item[wing.language]});
      faces[i]={root,id};
      if(elapsed>0)pulseCell(i);
    }
    if (matches.visible) matches.alpha=calm ? 1 : .88+.12*Math.cos(elapsed*4);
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
          g.lineStyle(2.5,0xfff8ca,.95).drawRoundRect(p.x-26,p.y-23,52,46,8);
          g.lineStyle(1,0x9c6b32,.8).drawRoundRect(p.x-25,p.y-22,50,44,7);
        }
        g.lineStyle(3,0x805233,.45).moveTo(a.x+7,a.y-18).curveTo(mx,my-1,d.x-7,d.y-18);
        g.lineStyle(1.5,0xffe9a9,.97).moveTo(a.x+7,a.y-19).curveTo(mx,my-2,d.x-7,d.y-19);
      }
      const q=calm ? .5 : (elapsed*.72)%1;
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
