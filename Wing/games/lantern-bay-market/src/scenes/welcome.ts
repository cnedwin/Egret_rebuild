import type { PlayButton, PlayGame, PlayTextOptions, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import type { CounterActions } from './counter.ts';
import { nextOpeningAction } from '../rules.ts';
import { canMergeAt } from '../rules/board.ts';
import { above, below, fit, room, shores } from './room.ts';
import { shine } from './shader-shelf.ts';
import { art, box, brass, broad, label, namedButtonArea, star } from './widgets.ts';

const gold = 0xffce72, cream = 0xfff0bf, teal = 0x093639;
/** The size of the painting on the front, and the point of the design in its middle. */
const painting = {width:463,height:831,x:225,y:393};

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
  shores(game,wing,root);
  // The painting grows until it covers a long phone. What stands on it grows with it: the two offerings stay on the basket.
  const scene=game.sprite(undefined,root);
  art(wing,scene,'lantern-welcome',painting.x,painting.y,painting.width,painting.height);
  const dusk=game.sprite(undefined,root);
  const sign=game.sprite(undefined,scene);
  let grown=1;
  // Words on the painting are lettered at the size they are seen, so their strokes stay clean.
  const lettered:(()=>void)[]=[];
  const letter=(layer:Sprite,words:string,x:number,y:number,size:number,color:number,most:number,style:Partial<PlayTextOptions>={})=>{
    const ink=label(game,layer,words,x,y,size,color,{bold:true,align:'center',fontFamily:cn?'KaiTi':'Georgia',...style});
    const lay=()=>{
      ink.size=size*grown;ink.scaleX=1;
      ink.scaleX=Math.min(1,most*grown/Math.max(1,ink.width))/grown;
      ink.scaleY=1/grown;
    };
    lettered.push(lay);lay();
  };
  fit(game,scene,()=>{
    const top=above(),height=room.screen.height;
    grown=Math.max(1,height/painting.height);
    scene.scaleX=scene.scaleY=grown;
    lettered.forEach(lay=>lay());
    scene.x=painting.x*(1-grown);
    scene.y=top+height/2-7-painting.y*grown;
    const wide=room.screen.width>450+2;
    const g=broad(dusk.graphics.clear());
    g.beginLinearGradientFill(0,538,0,797,[
      {offset:0,color:0x03191c,alpha:0},{offset:.60,color:0x051e22,alpha:.78},
      {offset:1,color:0x06292d,alpha:.99}
    ]).drawRect(0,538,450,below()-538).endFill();
    // On a wide window the painting fades into the bay beside it.
    if(wide)for(const [from,to] of [[-9,36],[459,414]])
      g.beginLinearGradientFill(from,0,to,0,[{offset:0,color:0x020d12},{offset:.1,color:0x020d12,alpha:.97},{offset:1,color:0x020d12,alpha:0}])
        .drawRect(Math.min(from,to),top,45,height).endFill();
  });
  game.sprite(g=>broad(g).beginRadialGradientFill(122,144,141,[
    {offset:0,color:0x002026,alpha:.68},{offset:1,color:0x001b1c,alpha:0}
  ]).drawRect(-19,3,282,282).endFill(),sign);
  game.sprite(g=>{
    g.lineStyle(1,gold,.8).moveTo(64,61).lineTo(94,61).moveTo(127,61).lineTo(157,61);
    star(g,111,61,7,8,gold);
  },sign);
  const title=wing.text('counter.title');
  const lines=cn?[title.slice(0,2),title.slice(2)]:['Lantern','Bay Market'];
  for(const [i,word] of lines.entries()){
    const x=cn?(i?148:121):138, y=cn?107+i*61:108+i*43;
    letter(sign,word,x,y,cn?63:i?29:38,i?gold:cream,cn?137:172,
      {stroke:cn?4:3,strokeColor:0x5a2314,shadow:{color:0x1a0803,alpha:.7,offsetX:1,offsetY:4,blur:6}});
  }
  if(cn){
    const seal=box(game,sign,64,171,26,43,6,0xb53b24,0xffb768);
    seal.rotation=-7;
    letter(sign,'手',63,162,16,cream,20);letter(sign,'作',65,180,16,cream,20);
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
    },scene);
    plume.x=115+i*57;
    plume.scaleX=i%2?1:-1;
    return plume;
  }) : [];
  const petals=Array.from({length:15},(_,i)=>{
    const fleck=game.sprite(g=>star(g,0,0,1+i%3,2+i%4,i%3?gold:cream),scene);
    fleck.x=12+(i*113)%413;
    return fleck;
  });

  const y=457, left=161, right=252;
  const px=[left,right], rings:ReturnType<typeof game.sprite>[]=[], faces:ReturnType<typeof game.sprite>[]=[];
  const tasting=game.sprite(undefined,scene);
  tasting.x=207; tasting.y=371; tasting.visible=false;
  // A finger's place in the window, on the painting.
  const onScene=(e:{x:number;y:number})=>({x:(e.x-scene.x)/scene.scaleX,y:(e.y-room.drop-scene.y)/scene.scaleY});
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
    // Two plates with a soft shadow of their own on the bamboo.
    game.sprite(g=>{
      broad(g);
      for(const x of px)g.beginRadialGradientFill(x,y+9,56,[
        {offset:0,color:0x2f0f03,alpha:.8},{offset:.6,color:0x2f0f03,alpha:.55},{offset:1,color:0x2f0f03,alpha:0}
      ],50).drawRect(x-56,y-41,112,100).endFill();
    },scene);
    game.sprite(g=>{
      for(const x of px){
        g.beginLinearGradientFill(0,y-38,0,y+38,[{offset:0,color:0xffffd6},{offset:1,color:0xe59b3f}]).drawCircle(x,y,38).endFill();
        g.beginFill(0x7c3a17).drawCircle(x,y,35).endFill();
        g.beginRadialGradientFill(x,y-10,44,[{offset:0,color:0xfff3cf},{offset:1,color:0xf0c176}]).drawCircle(x,y,32.5).endFill();
      }
    },scene);
    // Preview the actual next recipe. Edited recipes keep their own name and art.
    const recipe=data.items[item.next!];
    box(game,tasting,0,0,cn?155:206,49,21,teal,0xffda84);
    const imageX=cn?-51:-76;
    art(wing,tasting,recipe.slot,imageX,0,42,42);
    letter(tasting,recipe[wing.language],19,0,cn?20:17,cream,cn?91:140);
    game.sprite(g=>g.beginFill(0xffda84).moveTo(-7,25).lineTo(7,25).lineTo(0,32).lineTo(-7,25).endFill(),tasting);
    for(const [i,x] of px.entries()){
      rings.push(game.sprite(g=>g.lineStyle(3,0xffffce).drawCircle(x,y,40).endFill(),scene));
      const plate=game.sprite(undefined,scene);
      plate.x=x;plate.y=y;
      art(wing,plate,item.slot,0,-2,64,64);
      faces.push(plate);
      const hit=namedButtonArea(game,scene,x,y,85,90,item[wing.language]+(i?' 2':' 1'),()=>{
        keyMode=false;choose(i);
      });
      game.gestures(hit,{drag:e=>{
        if(root.isDisposed || game.scope.signal.aborted)return;
        if(e.phase==='start' && dragging<0){
          dragging=i;selected=-1;keyMode=false;game.sfx.play('lift');
        }
        if(dragging!==i)return;
        const at=onScene(e);
        plate.x=at.x;plate.y=at.y;
        if(e.phase==='end'||e.phase==='cancel'){
          plate.x=x;plate.y=y;dragging=-1;
          if(e.phase==='end' && Math.hypot(at.x-px[1-i],at.y-y)<=49)commit(i);
        }
      }});
    }
    const strip=box(game,scene,207,529,cn?210:290,38,17,teal,0xe3ab62);
    strip.alpha=.97;
    letter(scene,wing.text('counter.guidePair',{dish:item[wing.language]}),207,529,cn?18:16,cream,cn?190:268);
  }
  const words=wing.text(saved?'counter.resume':'counter.open');
  // The layout editor moves the button. Keep its paint, caption and focus ring in its local space.
  const start=namedButtonArea(game,root,225,706,332,69,words,api.start);
  start.hitArea={x:-165,y:-31,width:330,height:65};
  const door=game.sprite(g=>{
    brass(g,0,1.5,330,65);
    for(const x of [-128,128])star(g,x,-1,7,8,0xab4316);
  },start);
  const action=start.label;
  game.toFront(action);
  action.visible=true;
  action.size=cn?27:24;
  action.color=0x5e210d;
  action.y=-1;
  action.scaleX=action.scaleY=1;
  action.scaleX=Math.min(1,209/Math.max(1,action.width));
  const ring=game.sprite(g=>g.lineStyle(2,0xffefaf).drawRoundRect(-168,-34,336,71,35).endFill(),start);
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
      b.x=139+i*172;
      b.graphics.smoothing=room.pixel;
      b.graphics.clear().lineStyle(1,0xd9a75c,.75).beginFill(teal,.82).drawRoundRect(-75,-19,150,38,19).endFill();
      b.label.size=17;b.label.color=0xffedc1;
      b.hitArea={x:-80,y:-26,width:160,height:52};
      // Wing's own buttons are on the layer that stays, so they follow the page here.
      fit(game,b,()=>{b.y=771+room.drop;});
    }
    footer=true;
  }
  const release=game.keys.claim('Tab',()=>wing.scenes.current==='title'&&!root.isDisposed);
  wing.scenes.scope.use({dispose:release});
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
    shine(door,!calm(),[-165,-31,330,65],{strength:.6,width:20});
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
  return {update,pulseCell(_i:number,_made=false){},previewDrop(from:number,to:number){
    const a=faces[pair.indexOf(from)],b=faces[pair.indexOf(to)];
    if(a&&b&&!calm())game.tween(a).to({x:(a.x+b.x)/2,y:y-29},.18,'quadOut').to({x:b.x,y},.2,'quadIn');
  },boardFocus:()=>({selected:-1,focusCell:0,usingKeys:false})};
}
