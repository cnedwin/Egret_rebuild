import { deliveryCells, focusedTicket } from '../rules/orders.ts';
import { paintBay } from './bay-glaze.ts';
import { feel } from '../content.ts';
import type { DisplayObject, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData, BoardLayout } from '../data.ts';
import type { GameState } from '../state.ts';
import type { PrepPlan } from '../rules/prep.ts';
import { buildPrepNote } from './prep-note.ts';
import { canMergeAt, prepLanding } from '../rules/board.ts';
import type { Action } from '../rules.ts';
import { room } from './room.ts';
import { give, shaders, shine as runLight, wear } from './shader-shelf.ts';
import { stamp, stampLayer, type Place } from './stamps.ts';
import { art, broad, namedButtonArea, label, star } from './widgets.ts';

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

/** The board itself, without a dish on it: its walnut rim, the porcelain wells and the bay glazed over them. */
export function paintBoard(game:PlayGame,wing:WingContext,layer:Sprite,b:BoardLayout,delivered:number) {
  const width=b.columns*b.cellWidth,height=b.rows*b.cellHeight;
  const {x,y}=b;
  const frame=game.sprite(g=>{
    g.beginFill(0x482b30).drawRoundRect(x-12,y-6,width+24,height+13,18).endFill();
    // The painted rim lies over the rest.
    broad(g).lineStyle(1,0xc27c44).beginFill(0x795039).drawRoundRect(x-7,y-3,width+14,height+7,13).endFill();
    g.lineStyle(1,0xf5c282,.85).drawRoundRect(x-4,y-1,width+8,height+3,9);
  },layer);
  const surface=game.sprite(undefined,layer);
  surface.clipRect={x:x-8,y:y-4,width:width+16,height:height+10};
  art(wing,surface,'prep-board',x+width/2,y+height/2,width+18,height+12);
  // Keep a narrow warm grout line between wells. The carved walnut remains
  // visible around the rim without interrupting the underglaze at each tile.
  game.sprite(g=>g.beginFill(0xc48c58,.91).drawRoundRect(x+1,y+1,width-2,height-2,10).endFill(),layer);
  // Lay the inlaid porcelain wells once, all as one mesh. The interactive grid and
  // every drop destination continue to use the editable board dimensions.
  const wells:Place[]=[];
  for(let row=0;row<b.rows;row++)for(let col=0;col<b.columns;col++){
    const {x:at,y:foot}=cellCenter(row*b.columns+col,b);
    wells.push({stamp:(row+col)%2?'warm':'pale',x:at,y:foot});
    if((col+row*3)%5===0)wells.push({stamp:'flower',x:at,y:foot-1});
  }
  stampLayer(game,layer).put(wells);
  return {frame,glaze:paintBay(game,layer,b,delivered)};
}

export function buildBoard(game:PlayGame,wing:WingContext,layer:Sprite,state:GameState,data:MarketData,input:BoardInput) {
  const b=data.board;
  const width=b.columns*b.cellWidth,height=b.rows*b.cellHeight;
  const {x,y}=b;
  const {frame,glaze:updateGlaze}=paintBoard(game,wing,layer,b,state.deliveredOrders);
  wing.tag(frame,{id:'prep-board',role:'board',label:wing.text('counter.board')});
  const noteLayer=game.sprite(undefined,layer);
  let prepNote:ReturnType<typeof buildPrepNote>|undefined;
  const saucers=stampLayer(game,layer);
  const contents=game.sprite(undefined,layer);
  const seals=stampLayer(game,layer);
  let paid=state.deliveredOrders, stock=state.prepEnergySpent, serving=0;
  // A scalloped celadon saucer connects the order strip to just the dishes
  // it will take. Matching duplicates on the board remain unmarked.
  let ordered=false;
  function plateOrder(picked:number[]|null) {
    const at=(picked??[]).map(i=>cellCenter(i,b));
    ordered=at.length>0;
    saucers.put(at.map(p=>({stamp:'saucer',...p})));
    seals.put(at.map(p=>({stamp:'seal',...p})));
  }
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
  const faces:({id:string;root:Sprite;dish?:DisplayObject}|null)[]=Array(b.rows*b.columns).fill(null);
  // Keep retired dish faces in this scene. A fast second merge may arrive while its slot is mounting.
  const spareFaces=new Map<string,Sprite[]>();
  // The picture of the dish in a face, without its shadow and its number: what a merge lights from behind.
  const served=new WeakMap<Sprite,DisplayObject>();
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
        // The finger is told in the window's place, and the counter may have moved down in it.
        const at={x:e.x,y:e.y-room.drop};
        if (e.phase==='start') {
          const id=state.board[i];
          if(!id||drag)return;
          const ghost=ghosts.get(id)??art(wing,layer,data.items[id].slot,at.x,at.y,58,54);
          ghosts.set(id,ghost);
          ghost.visible=true;
          drag={from:i,item:id,ghost};
          if(faces[i])faces[i].root.alpha=.28;
        }
        if(!drag||drag.from!==i)return;
        drag.ghost.x=at.x;drag.ghost.y=at.y;
        hover=cellAt(at.x,at.y,b);
        if(e.phase==='cancel'){returnGhost();return;}
        if(e.phase==='end') {
          const item=drag.item,target=hover;
          const stall=at.y>=74&&at.y<=173 ? data.street.stalls.find(s=>
            state.stalls[s.id]&&Math.abs(at.x-s.x)<=62) : undefined;
          const dock=at.y>=742&&at.y<=794&&at.x>=293&&at.x<=359;
          returnGhost();
          if(stall||dock)input.stock(i,item,stall?.id);
          else if(target!==i)input.drag(i,target,item);
        }
      }
    });
  }
  let elapsed=0, traceKey='';
  let shining:DisplayObject|undefined;
  /** The dish just made is lit from behind and dims. One at a time: quick hands never spend more than one filter of the frame. */
  function shine(dish:DisplayObject|undefined,tier:number) {
    if(shining && !shining.isDisposed)shining.renderEffect=undefined;
    shining=dish;
    if(!dish)return;
    const color=tier>=data.displayTier?0xff9a1f:0xffb02e;
    const lamp={
      lit:1,
      get power(){return this.lit;},
      set power(alpha:number){
        this.lit=alpha;
        if(dish.isDisposed || shining!==dish)return;
        dish.renderEffect=alpha>.02?{glow:{color,alpha,blur:15,strength:2.4}}:undefined;
      },
    };
    lamp.power=1;
    game.tween(lamp).wait(.25).to({power:0},.6,'quadIn');
  }
  /** The best dishes, those that call the fireworks, catch the light of the lanterns now and then, each at its own moment. */
  function gleam(dish:DisplayObject|undefined,i:number) {
    if(!dish || dish.isDisposed)return;
    const best=(data.tiers.find(t=>t.tier===data.items[state.board[i]??'']?.tier)?.fireworks??0)>0;
    const calm=game.reducedMotion||wing.settings.values.calm;
    runLight(dish,best&&!calm,[-24,-22,48,44],{strength:.5,width:7,period:4.6,delay:i*.83%4.6});
  }
  /** A new dish comes out of its steam. Any number of them may do so together. */
  function steam(dish:DisplayObject|undefined,i:number) {
    const material=shaders()?.steam;
    if(!dish || !material)return;
    wear(dish,material,{progress:0,seed:i%64});
    const cloud={at:0,get lifted(){return this.at;},set lifted(value:number){
      this.at=value;
      if(!dish.isDisposed && dish.material===material)give(dish,{progress:value});
    }};
    game.tween(cloud).to({lifted:1},.7,'sineOut').call(()=>{
      if(dish.isDisposed || dish.material!==material)return;
      wear(dish,null);
      if(faces[i]?.dish===dish)gleam(dish,i);
    });
  }
  function pulseCell(i:number,made=false) {
    const root=faces[i]?.root;
    if(!root||root.isDisposed||layer.isDisposed||game.reducedMotion||wing.settings.values.calm)return;
    steam(faces[i]?.dish,i);
    if(made)shine(faces[i]?.dish,data.items[state.board[i]??'']?.tier??1);
    root.scaleX=.77;root.scaleY=.77;
    const pop=feel('mergePop'), seconds=feel('mergeTime');
    game.tween(root).to({scaleX:pop,scaleY:pop},seconds*.44,'quadOut').to({scaleX:1,scaleY:1},seconds*.56,'quadOut');
  }
  let semanticKey='',noteKey='',free=false,quiet=false,lit=false;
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
      // Keep the plus opposite the order seal and above the tier label.
      const stampX=x+halfX-6, stampY=y-halfY+6;
      p.lineStyle().beginFill(0x1f5547).drawCircle(stampX,stampY,8).endFill();
      p.beginFill(0xffefb4).drawRect(stampX-4,stampY-1,8,2).drawRect(stampX-1,stampY-4,2,8).endFill();
    }
  }
  function update(dt:number,selected:number,focusCell:number,guideAction:Action|null,guideText:string,plan:PrepPlan|null) {
    if(layer.isDisposed||!layer.parent||game.scope.signal.aborted)return;
    elapsed+=dt;
    const source=drag?.from ?? selected;
    const showPlan=drag?null:plan;
    const landing=showPlan && plan.step?.type==='generate'?prepLanding(state,selected):-1;
    const ticket=focusedTicket(state)?.ticket;
    // Let the handoff finish before suggesting the next recipe. A new gesture,
    // a keyboard selection or fresh stock brings the hint back immediately.
    if(state.deliveredOrders!==paid){
      serving=state.deliveredOrders===1?1.55:.68;
      paid=state.deliveredOrders;
    }
    serving=drag||focusCell>=0||selected>=0||stock!==state.prepEnergySpent?0:Math.max(0,serving-dt);
    stock=state.prepEnergySpent;
    noteLayer.visible=serving===0;
    seals.node.visible=saucers.node.visible=ordered && !drag;
    const inventory=(ticket??0)+'|'+source+'|'+state.board.join('.')+'|'+landing+'|'+state.activeChain;
    if(showPlan&&!prepNote)prepNote=buildPrepNote(game,wing,noteLayer,data);
    if(prepNote){
      const key=inventory+'|'+focusCell;
      if(showPlan && noteKey!==key) {
        const cx=x+width/2,cy=y+height/2;
        free=width>=290 && height>=115 && !state.board.some((id,i)=>{
          if(!id && i!==selected && i!==focusCell && i!==landing)return false;
          const p=cellCenter(i,b);
          return Math.abs(p.x-cx)<144+b.cellWidth/2 && Math.abs(p.y-cy)<53+b.cellHeight/2;
        });
        noteKey=key;
      }
      prepNote(showPlan,guideText,free,landing<0?null:cellCenter(landing,b));
    }
    const calm=game.reducedMotion || wing.settings.values.calm;
    updateGlaze(dt,state.deliveredOrders,calm);
    if(calm!==quiet || !lit && shaders()){
      quiet=calm;lit=!!shaders();
      faces.forEach((face,i)=>gleam(face?.dish,i));
    }
    if(semanticKey!==inventory) {
      semanticKey=inventory;
      const held=state.board[source];
      markMatches(source);
      const picked=ticket===undefined?null:deliveryCells(state,data,ticket);
      plateOrder(picked);
      cells.forEach((hit,i)=>{
        const id=state.board[i],dish=data.items[id??''];
        const where=wing.text('counter.cell',{r:Math.floor(i/b.columns)+1,c:i%b.columns+1});
        const value=dish?dish[wing.language]+' · '+wing.text('dishTier',{n:dish.tier}):wing.text('counter.empty');
        const action=i===source?'counter.deselect':held
          ?!id?'counter.moveHere':canMergeAt(state,data,source,i)?'counter.mergeHere':'counter.incompatible'
          :'counter.pick';
        const next=i===landing?wing.text('counter.landing',{
          dish:data.items[data.generators[data.chains[state.activeChain].generator].item][wing.language]
        })+' · ':'';
        const assigned=picked?.includes(i)?wing.text('counter.serve')+' · ':'';
        const name=where+' · '+value+' · '+assigned+next+wing.text(action);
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
        stamp(game,root,'shadow');
        served.set(root,art(wing,root,item.slot,-1,-2,48,44));
        stamp(game,root,data.tiers.find(t=>t.tier===item.tier)?.displayable?'crimson':'jade',16,13);
        label(game,root,item.tier,16.5,13.5,16,0xfff0cb,{align:'center',bold:true});
      }
      wing.tag(root,{id:'dish-'+i,role:'item',label:item[wing.language]});
      faces[i]={root,id,dish:served.get(root)};
      gleam(faces[i].dish,i);
      if(elapsed>0)pulseCell(i,!!old && data.items[old.id]?.next===id);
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
      const a=cellCenter(targets[0],b),d=cellCenter(targets[1],b),mx=(a.x+d.x)/2;
      // New ingredients often land in row one. Keep the hand off the ticket.
      const side=Math.min(a.y,d.y)<y+48?1:-1, my=(a.y+d.y)/2+side*31;
      prompt.x=Math.max(x+promptWidth/2,Math.min(x+width-promptWidth/2,mx));
      const positions=[Math.min(a.y,d.y)-69,Math.max(a.y,d.y)+69];
      const free=positions.find(cy=>cy>=y+14&&cy<=y+height-18&&
        !state.board.some((id,i)=>{
          if(!id)return false;
          const tile=cellCenter(i,b);
          return Math.abs(tile.x-prompt.x)<promptWidth/2+24 && Math.abs(tile.y-cy)<39;
        }));
      prompt.visible=free!==undefined;
      if(free!==undefined){
        prompt.y=free;
        prompt.scaleY=promptLabel.scaleY=free>Math.max(a.y,d.y)?-1:1;
      }
      if(key!==traceKey) {
        const g=trace.graphics.clear();
        for(const p of [a,d]) {
          g.lineStyle(2.5,0xfff8ca,.95).drawRoundRect(p.x-26,p.y-23,52,46,8);
          g.lineStyle(1,0x9c6b32,.8).drawRoundRect(p.x-25,p.y-22,50,44,7);
        }
        g.lineStyle(3,0x805233,.45).moveTo(a.x+7,a.y+side*18).curveTo(mx,my+side,d.x-7,d.y+side*18);
        g.lineStyle(1.5,0xffe9a9,.97).moveTo(a.x+7,a.y+side*19).curveTo(mx,my+side*2,d.x-7,d.y+side*19);
      }
      const q=calm ? .5 : (elapsed*.72)%1;
      glint.x=(1-q)*(1-q)*(a.x+7)+2*(1-q)*q*mx+q*q*(d.x-7);
      glint.y=(1-q)*(1-q)*(a.y+side*19)+2*(1-q)*q*(my+side*2)+q*q*(d.y+side*19);
      glint.alpha=.62+Math.sin(q*Math.PI)*.38;
      hand.x=glint.x-12;hand.y=glint.y+side*10;
    }
    traceKey=key;
    return prompt.visible;
  }
  function previewDrop(from:number,to:number){
    const face=faces[from]?.root;
    if(!face||layer.isDisposed||!layer.parent)return;
    const target=cellCenter(to,b);
    if(game.reducedMotion||wing.settings.values.calm){face.alpha=.65;return;}
    const lift={x:(face.x+target.x)/2,y:Math.min(face.y,target.y)-17};
    game.tween(face).to(lift,.22,'quadOut').to(target,.2,'quadIn');
  }
  return {update,pulseCell,previewDrop};
}
