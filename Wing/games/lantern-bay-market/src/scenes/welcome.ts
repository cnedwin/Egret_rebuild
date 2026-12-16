import type { PlayButton, PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import type { CounterActions } from './counter.ts';
import { nextOpeningAction } from '../rules.ts';
import { canMergeAt } from '../rules/board.ts';
import { art, box, label, namedButtonArea, star } from './widgets.ts';

const gold = 0xffce72, cream = 0xfff0bf, teal = 0x093639;

/** The two offerings are views of the actual board cells. No second tutorial
 * inventory or free items. A saved counter can only return via normal restore. */
export function openBasket(game:PlayGame, wing:WingContext, state:GameState, data:MarketData, api:CounterActions) {
  const root = game.sprite(undefined, game.world);
  const cn = wing.language === 'zh', saved = !wing.autoplay && wing.progress.has('auto');
  const next = saved || state.tutorialHidden ? null : nextOpeningAction(state,data);
  const pair = next?.type === 'drop' && canMergeAt(state,data,next.from,next.to)
    ? [next.from,next.to] : [];
  const calm = () => game.reducedMotion || wing.settings.values.calm;
  const text = (words:string,x:number,y:number,size:number,color=cream) =>
    label(game,root,words,x,y,size,color,{bold:true,align:'center',fontFamily:cn?'KaiTi':'Georgia'});
  game.rect(225,400,450,800,0x0c2b30,root);
  art(wing,root,'lantern-welcome',225,393,463,831);
  game.sprite(g=>{
    g.beginLinearGradientFill(0,538,0,797,[
      {offset:0,color:0x03191c,alpha:0},{offset:.60,color:0x051e22,alpha:.78},
      {offset:1,color:0x06292d,alpha:.99}
    ]).drawRect(0,538,450,262).endFill();
    g.beginRadialGradientFill(122,144,141,[
      {offset:0,color:0x002026,alpha:.68},{offset:1,color:0x001b1c,alpha:0}
    ]).drawRect(0,0,273,279).endFill();
    g.lineStyle(1,gold,.8).moveTo(64,61).lineTo(94,61).moveTo(127,61).lineTo(157,61);
    star(g,111,61,7,8,gold);
  },root);
  const title=wing.text('counter.title');
  const lines=cn?[title.slice(0,2),title.slice(2)]:['Lantern','Bay Market'];
  for(const [i,word] of lines.entries()){
    const x=cn?(i?148:121):(i?126:133), y=cn?107+i*61:108+i*43;
    for(const layer of [1,0]){
      const ink=text(word,x+layer,y+layer*3,cn?63:i?30:40,layer?0x502518:i?gold:cream);
      ink.scaleX=Math.min(1,(cn?129:195)/Math.max(1,ink.width));
    }
  }
  if(cn){
    const seal=box(game,root,64,171,26,43,6,0xb53b24,0xffb768);
    seal.rotation=-7;
    text('手',63,162,16);text('作',65,180,16);
  }
  // A maker's mark on the counter, never an extra stop on the way in.
  game.sprite(g=>{
    g.lineStyle(1,0xe8b979,.75).moveTo(83,642).lineTo(137,642).moveTo(313,642).lineTo(367,642);
    for(const x of [139,311]) star(g,x,642,3,5,gold);
    g.lineStyle(1.8,cream).moveTo(151,635).lineTo(160,632)
      .curveTo(170,627,165,637).curveTo(158,646,176,646)
      .moveTo(160,639).curveTo(158,650,169,649).lineTo(165,654)
      .moveTo(162,654).lineTo(169,654);
    g.lineStyle(1.4,gold).moveTo(165,641).curveTo(173,635,180,648);
  },root);
  const maker=text(cn?'白 鹭 引 擎 7':'Egret Engine 7',243,642,17,0xffd99d);
  maker.scaleX=Math.min(1,114/Math.max(1,maker.width));
  // Small rising plumes leave the character's face and actionable dishes clear.
  const steam = pair.length ? [0,1,2,3].map(i=>{
    const plume=game.sprite(g=>{
      g.lineStyle(1.6,0xfff5cf).moveTo(0,0).curveTo(11,-10,2,-20).curveTo(-7,-29,5,-40);
      g.lineStyle(3,0xfff5cf,.42).moveTo(-2,-3).curveTo(6,-11,0,-17);
    },root);
    plume.x=115+i*57;
    plume.scaleX=i%2?1:-1;
    return plume;
  }) : [];
  const petals=Array.from({length:15},(_,i)=>{
    const fleck=game.sprite(g=>star(g,0,0,1+i%3,2+i%4,i%3?gold:cream),root);
    fleck.x=12+(i*113)%413;
    return fleck;
  });

  const y=457, left=161, right=252;
  const px=[left,right], rings:ReturnType<typeof game.sprite>[]=[], faces:ReturnType<typeof game.sprite>[]=[];
  const tasting=game.sprite(undefined,root);
  tasting.x=207; tasting.y=371; tasting.visible=false;
  let selected=-1, focus=2, keyMode=false, dragging=-1, elapsed=0;
  function commit(i:number) {
    const from=pair[i],to=pair[1-i];
    if(from===undefined || to===undefined || !canMergeAt(state,data,from,to))return;
    api.act({type:'drop',from,to,expected:state.board[from]!});
  }
  function choose(i:number) {
    if(dragging>=0)return;
    if(selected>=0 && selected!==i){commit(selected);return;}
    selected=selected===i?-1:i;
    game.sfx.play(selected>=0?'lift':'place');
  }

  if(pair.length){
    const item=data.items[state.board[pair[0]]!];
    game.sprite(g=>{
      g.beginFill(0x411907,.48).drawEllipse(114,y-25,185,71).endFill();
      for(const x of px){
        g.lineStyle(2,0xffffc4).beginFill(0x89431c,.75).drawCircle(x,y,37).endFill();
        g.lineStyle(1,0xffde91).beginFill(0xffdf9e,.8).drawCircle(x,y,33).endFill();
      }
    },root);
    // Preview the actual next recipe. Edited recipes keep their own name and art.
    const recipe=data.items[item.next!];
    box(game,tasting,0,0,cn?155:206,49,21,teal,0xffda84);
    const imageX=cn?-51:-76;
    art(wing,tasting,recipe.slot,imageX,0,42,42);
    const caption=label(game,tasting,recipe[wing.language],19,0,cn?20:17,cream,
      {bold:true,align:'center'});
    caption.scaleX=Math.min(1,(cn?91:140)/Math.max(1,caption.width));
    game.sprite(g=>g.beginFill(0xffda84).moveTo(-7,25).lineTo(7,25).lineTo(0,32).lineTo(-7,25).endFill(),tasting);
    for(const [i,x] of px.entries()){
      rings.push(game.sprite(g=>g.lineStyle(3,0xffffce).drawCircle(x,y,40).endFill(),root));
      const plate=game.sprite(undefined,root);
      plate.x=x;plate.y=y;
      art(wing,plate,item.slot,0,-2,64,64);
      faces.push(plate);
      const hit=namedButtonArea(game,root,x,y,85,90,item[wing.language]+(i?' 2':' 1'),()=>{
        keyMode=false;choose(i);
      });
      game.gestures(hit,{drag:e=>{
        if(root.isDisposed || game.scope.signal.aborted)return;
        if(e.phase==='start' && dragging<0){
          dragging=i;selected=-1;keyMode=false;game.sfx.play('lift');
        }
        if(dragging!==i)return;
        plate.x=e.x;plate.y=e.y;
        if(e.phase==='end'||e.phase==='cancel'){
          plate.x=x;plate.y=y;dragging=-1;
          if(e.phase==='end' && Math.hypot(e.x-px[1-i],e.y-y)<=49)commit(i);
        }
      }});
    }
    const strip=box(game,root,207,529,cn?210:290,38,17,teal,0xe3ab62);
    strip.alpha=.97;
    const instruction=text(wing.text('counter.guidePair',{dish:item[wing.language]}),207,529,cn?18:16);
    instruction.scaleX=Math.min(1,(cn?190:268)/Math.max(1,instruction.width));
  }
  const words=wing.text(saved?'counter.resume':'counter.open');
  game.sprite(g=>{
    g.lineStyle(2,0xffedb9).beginFill(0x993418).drawRoundRect(61,676,328,63,28).endFill();
    g.lineStyle().beginLinearGradientFill(0,678,0,729,[
      {offset:0,color:0xffdf82},{offset:.35,color:0xffc64c},{offset:1,color:0xf78924}
    ]).drawRoundRect(65,678,320,55,26).endFill();
    g.lineStyle(1,0xb45113,.82).drawRoundRect(70,683,310,45,22).endFill();
    for(const x of [97,353])star(g,x,705,7,8,0xab4316);
  },root);
  const action=text(words,225,705,cn?27:24,0x5e210d);
  action.scaleX=Math.min(1,209/Math.max(1,action.width));
  namedButtonArea(game,root,225,706,332,69,words,api.start);
  const ring=game.sprite(g=>g.lineStyle(2,0xffefaf).drawRoundRect(57,672,336,71,35).endFill(),root);
  let footer=false;
  function layoutFooter(){
    const list:PlayButton[]=[];
    for(let i=0;i<game.ui.numChildren;i++){
      const b=game.ui.getChildAt(i) as PlayButton;
      if(b.y===774 && b.label)list.push(b);
    }
    if(list.length!==(saved?3:2))return;
    list.sort((a,b)=>a.x-b.x);
    if(saved)game.remove(list.shift()!);
    for(const [i,b] of list.entries()){
      b.x=144+i*162;b.y=771;
      b.graphics.clear().beginFill(teal,.01).drawRect(-76,-26,152,52).endFill();
      b.label.size=17;b.label.color=0xffedc1;
      b.hitArea={x:-76,y:-26,width:152,height:52};
    }
    game.sprite(g=>star(g,225,771,4,6,gold),root);
    footer=true;
  }
  const release=game.keys.claim('Tab',()=>wing.scenes.current==='title'&&!root.isDisposed);
  game.scope.use({dispose:release});
  function update(dt:number){
    if(root.isDisposed || !root.parent)return;
    if(!footer)layoutFooter();
    const k=game.keys;
    if(!game.asking&&!wing.pause.paused && dt>0){
      const prev=k.pressed('left','up','a','w','pad:left','pad:up');
      if(pair.length && (prev||k.pressed('right','down','d','s','tab','pad:right','pad:down'))){
        focus=(focus+(prev?2:1))%3;keyMode=true;
      }
      if(k.pressed('space')){api.start();return;}
      if(k.pressed('enter','pad:a')){
        if(focus===2)api.start();else choose(focus);
        return;
      }
    }
    if(!calm())elapsed+=dt;
    for (const [i,plume] of steam.entries()){
      const t=(elapsed*.42+i*.61)%1;
      plume.visible=!calm()&&selected<0&&dragging<0;
      plume.alpha=.55*Math.sin(t*Math.PI);
      plume.y=401-(i%3)*7-55*t;
      plume.scaleY=.44+t;
      plume.rotation=Math.cos(t*3+i)*12;
    }
    for(const [i,s] of petals.entries()){
      const f=(i*.618+elapsed*(.071+.008*(i%4)))%1;
      s.y=656-f*319;
      s.alpha=(calm() ? .23 : .73)*Math.sin(f*Math.PI);
      s.rotation=f*160;
    }
    const picked=dragging>=0?dragging:selected;
    tasting.visible=picked>=0 && (dragging<0 || Math.abs(faces[dragging].y-y)<50);
    for(const [i,plate] of faces.entries()){
      const held=picked===i;
      const match=picked>=0 && !held;
      rings[i].alpha=match && !calm() ? .7+.25*Math.cos(elapsed*8) : 1;
      rings[i].scaleX=rings[i].scaleY=match && !calm() ? 1.05+.06*Math.sin(elapsed*8) : 1;
      rings[i].visible=match||keyMode&&focus===i;
      plate.scaleX=plate.scaleY=held?1.14:1+.035*Math.sin(elapsed*3.1+i*Math.PI);
    }
    ring.visible=keyMode&&focus===2;
  }
  update(0);
  return {update,pulseCell(_i:number){},previewDrop(from:number,to:number){
    const a=faces[pair.indexOf(from)],b=faces[pair.indexOf(to)];
    if(a&&b&&!calm())game.tween(a).to({x:(a.x+b.x)/2,y:y-29},.18,'quadOut').to({x:b.x,y},.2,'quadIn');
  },boardFocus:()=>({selected:-1,focusCell:0,usingKeys:false})};
}
