import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { tour } from '../autoplay.ts';
import { harborOffice } from './harborOffice.ts';
import { receiptOutfit } from './receiptOutfit.ts';
import { makeWorkshop } from './workshop.ts';
import {  data } from '../data.ts';
import { state, voyageNumber } from '../state.ts';
import { passageReceipt } from '../receipt.ts';
import { finishGame, goto, launch, resumeGame, saveGame } from '../session.ts';
import { receiptPending } from '../economy.ts';
import { music, sfx } from '../audio.ts';
import { carryDeparture } from '../input.ts';
import { art, button, cream, gold, ink, mist, navigation, night, reading, rule, type } from './paper.ts';
import { softSpot } from './softLight.ts';
import { backdrop, bodyLayer, coverArt, edgeLayer, onStage, pictureLayer, scrim } from './view.ts';

/** The signature on the chart is a resting bird. The light makes one crossing,
 * then the title is still again. Nothing here takes the first steering touch. `air` lies on the picture and grows with
 * it, so the light stays in the painted lantern; `corner` keeps the bird in the corner of the window. */
function lamplight(g:PlayGame,w:WingContext,air:Sprite,corner:Sprite) {
  const brass=0xe4b570, lamp={x:406,y:269};
  const mark=g.sprite(p=>{
    p.lineStyle(1.6,brass).moveTo(-14,-6).lineTo(-6,-9)
      .curveTo(3,-10,-3,-4).curveTo(-12,5,6,3)
      .moveTo(-7,0).curveTo(-6,8,2,7).lineTo(-1,12)
      .moveTo(-5,12).lineTo(4,12);
    p.lineStyle(1.25,0x9fdcc9).moveTo(0,1).curveTo(8,-5,13,8);
    p.beginFill(cream).drawCircle(13,8,1.3).endFill();
  },corner);
  mark.x=54; mark.y=53;
  // The lantern lights the whole deck: a hot heart, and a wide warm ring that reaches the rail and the rain cloak.
  const wash=g.sprite(undefined,air);
  softSpot(g,wash,0xffa53d,340,340,{strength:.52});
  const halo=g.sprite(p=>p.beginRadialGradientFill(0,0,104,[
    {offset:0,color:0xfff6bf,alpha:.95},
    {offset:.2,color:0xffbf54,alpha:.6},
    {offset:1,color:0xff8117,alpha:0}
  ]).drawCircle(0,0,104).endFill(),air);
  halo.x=wash.x=lamp.x;halo.y=wash.y=lamp.y;
  halo.blendMode='add';
  const body=g.sprite(p=>{
    p.lineStyle(1.4,0xffecaf).moveTo(-9,-4).curveTo(-1,-3,3,1).lineTo(11,3);
    p.lineStyle(1,brass).moveTo(-10,-4).lineTo(-18,-2);
    p.lineStyle().beginFill(0xfffbcb).drawEllipse(-5,-1,11,4).endFill();
  },air);
  const wings=g.sprite(p=>{
    p.beginFill(0xffedb4).moveTo(-3,0).curveTo(-8,-10,-19,-11)
      .curveTo(-12,-6,-5,2).lineTo(0,1).curveTo(13,-8,21,-12)
      .curveTo(9,-13,-3,0).endFill();
    p.lineStyle(1,0xace6cd).moveTo(5,-2).curveTo(12,-6,18,-7);
  },body);
  const ash=Array.from({length:12},(_,i)=>g.sprite(p=>{
    p.beginFill(i%3===0?cream:brass).drawEllipse(-1.3,-.9,2.6,1.8).endFill();
  },air));
  let start=.32;
  // From the lantern in the picture to the corner of the window, wherever the two are on this screen.
  const nest=()=>({x:(corner.x+mark.x-air.x)/air.scaleX,y:(corner.y+mark.y-air.y)/air.scaleY});
  const x=(t:number)=>lamp.x+(nest().x-lamp.x)*t+75*Math.sin(t*Math.PI);
  const y=(t:number)=>lamp.y+(nest().y-lamp.y)*t-110*Math.sin(t*Math.PI);
  return (time:number)=>{
    const calm=g.reducedMotion||w.settings.values.calm;
    const reach=Math.hypot(g.pointer.x-air.x-lamp.x*air.scaleX,g.pointer.y-air.y-lamp.y*air.scaleY);
    if(!calm&&g.pointer.pressed&&reach<62*air.scaleX && time-start>2.8)start=time;
    const t=(time-start)/2.35;
    halo.alpha=calm ? .3:.5+.11*Math.cos(time*3.3)+.05*Math.sin(time*7.7)+.36*Math.max(0,1-Math.abs(t)*7);
    wash.alpha=calm ? .5:.78+.12*Math.cos(time*3.3);
    body.visible=!calm&&t>0&&t<1;
    if(body.visible){
      body.x=x(t);body.y=y(t);
      body.rotation=Math.max(-14,35-52*t);
      body.alpha=Math.min(1,t*8,(1-t)*10);
      wings.scaleY=.3+.76*Math.sin(5*Math.PI*t);
    }
    mark.alpha=body.visible ? .44:1;
    for(let i=0;i<ash.length;i++){
      const dot=ash[i], u=t-(i+1)*.014;
      dot.visible=!calm&&u>0&&u<1;
      if(!dot.visible)continue;
      dot.x=x(u)+i*.44;dot.y=y(u)+Math.sin(3*i)*i*.6;
      dot.alpha=Math.min(1,u*9,(1-u)*9)*(1-i/ash.length);
    }
  };
}

// Leave the lamp, rain cloak and whale silhouette clear of every title action.
function pierTitle(g:PlayGame,w:WingContext, port:string,keeper:string,tool:string,fresh:boolean) {
  const cn=w.language==='zh';
  const loaded=art(g,w,'front-pier',480,270,960,540,pictureLayer(g,w));
  const brass=0xf6c471;
  // Night gathers behind the title and under the controls. Each is one gradient, out to the edges of the window.
  backdrop(g,w,(p,{x,y,width,height})=>{
    const foot=y+height;
    p.beginLinearGradientFill(x,0,x+width*.62,0,[{offset:0,color:night,alpha:.72},{offset:.5,color:night,alpha:.3},{offset:1,color:night,alpha:0}])
      .drawRect(x,y,width*.62,height).endFill()
      .beginLinearGradientFill(0,372,0,foot,[{offset:0,color:0x031620,alpha:0},{offset:.42,color:0x031620,alpha:.6},{offset:1,color:0x031620,alpha:.96}])
      .drawRect(x,372,width,foot-372).endFill()
      .beginLinearGradientFill(x,0,x+width,0,[{offset:0,color:brass,alpha:0},{offset:.12,color:brass,alpha:.8},{offset:.88,color:brass,alpha:.8},{offset:1,color:brass,alpha:0}])
      .drawRect(x,412,width,1.2).endFill();
  });
  const air=pictureLayer(g,w,g.ui),corner=edgeLayer(g,w,-1,-1),side=edgeLayer(g,w,-1,0);
  const signal=lamplight(g,w,air,corner);
  // The words lie on a picture that changes with the art: each has a dark edge, and the name a light of its own.
  const face=(words:string,x:number,y:number,size:number,color:number,bold=false,serif=false,layer=side)=>
    g.text(words,{layer,x,y,size,color,bold,fontFamily:serif?(cn?'KaiTi':'Georgia'):'Microsoft YaHei UI',baseline:'middle',
      stroke:size>40?6:4,strokeColor:night});
  g.sprite(p=>{
    p.lineStyle(1,brass,.6).moveTo(205,55).lineTo(237,55);
    p.lineStyle().beginFill(brass).moveTo(216,55).lineTo(221,51)
      .lineTo(226,55).lineTo(221,59).lineTo(216,55).endFill();
  },corner);
  const stamp=face(cn?'白 鹭 引 擎 7':'Egret Engine 7',77,54,17,brass,true,true,corner);
  stamp.scaleX=Math.min(1,121/Math.max(1,stamp.width));
  const route=face(port,247,54,17,cream,true,false,corner);
  route.scaleX=Math.min(1,144/Math.max(1,route.width));
  const title=w.text('title');
  const emberName=(words:ReturnType<typeof face>)=>{words.shadow={color:0xff8f2a,alpha:.6,blur:22};};
  if(cn){
    face(title.slice(0,2),34,130,92,cream,true,true);
    emberName(face(title.slice(2),68,219,88,brass,true,true));
    face('F O G H A R B O R    /    L A M P L I G H T E R',42,281,13,0xb8dad8,true);
  }else{
    face('Fogharbor',34,135,63,cream,true,true);
    emberName(face('Lamplighter',34,198,56,brass,true,true));
    face('雾 港 借 火 人',42,258,19,0xb8dad8,true);
  }
  face(w.text('subtitle'),42,317,cn?23:21,cream,true,true);
  const cue=fresh
    ? (cn?'从提灯处拖动出航，守灯十分钟。':'Drag from the lamp. Hold out for 10 min.')
    : (cn?'走位引开雾群，守灯十分钟。':'Keep moving. Hold the lamp for 10 min.');
  const line=face(cue,42,353,17,0xd5e8e6);
  line.scaleX=Math.min(1,376/Math.max(1,line.width));
  face(keeper+'   /   '+tool+(cn?' · 自动迎敌':' · Auto'),42,381,16,brass);
  const flecks=Array.from({length:16},(_,i)=>g.sprite(p=>{
    const d=i%4===0?2:1;
    p.beginFill(i%3?brass:0xfffadc).moveTo(-d,0).lineTo(0,-d*2.5).lineTo(d,0).lineTo(0,d*2.5).lineTo(-d,0).endFill();
  },air));
  return {loaded,draw(time:number){
    signal(time);
    flecks.forEach((dot,i)=>{
      dot.visible=!g.reducedMotion&&!w.settings.values.calm;
      if(!dot.visible)return;
      const f=(i*.618+time*(.16+(i%4)*.04))%1;
      dot.x=405+f*(i%3?1:-1)*(48+i*10)+Math.sin(i+f*6)*13;
      dot.y=264-f*(115+i*7);
      dot.rotation=18-7*i+f*90;
      dot.alpha=Math.sin(f*Math.PI)*.86;
    });
  }};
}

/** Brass corner guards stay attached to the live button, including focus and scale. */
function rail(g:PlayGame,node:import('@egret/2d').Sprite,half:number,high:number,main=false){
  const edge=g.sprite(p=>{
    const line=main?0x713e17:0xd4af6b;
    p.lineStyle(1,line,.66).drawRoundRect(-half+5,-high+5,half*2-10,high*2-10,5).endFill();
    for(const sign of [-1,1]){
      const x=sign*(half-11);
      p.lineStyle().beginFill(line).moveTo(x-2,0).lineTo(x,-4).lineTo(x+2,0).lineTo(x,4).lineTo(x-2,0).endFill();
    }
    if(main) {
      p.lineStyle(2,line,.9).moveTo(79,-6).lineTo(86,0).lineTo(79,6).endFill();
      p.lineStyle(2,line,.6).moveTo(71,-6).lineTo(78,0).lineTo(71,6).endFill();
    }
  },node);
  edge.touchEnabled=false;
}

export function registerScreens(w:WingContext):void {
  let drive=(dt:number)=>{};
  const tick=(dt:number)=>drive(dt);
  const visit=(g:PlayGame,id:string)=>{sfx(g,'confirm');void goto(g,w,id);};
  let departureFailed=false;
  function start(g:PlayGame) {
    if(state.run && receiptPending(state.run)){void goto(g,w,'end');return false;}
    departureFailed=!launch(g,w);
    if(departureFailed && w.scenes.current!=='replace')void goto(g,w,'replace');
    return !departureFailed;
  }
  function depart(g:PlayGame) {
    departureFailed=false;
    if(state.run?.outcome==='playing') visit(g,'replace');
    else {sfx(g,'confirm');start(g);}
  }
  w.scenes.register('title',{
    label:w.text('title'),pause:false,front:{
      get resume(){return w.progress.latest() ? resumeGame : undefined;},
      y:480
    },
    async setup(g) {
      departureFailed=false;
      if(state.run?.outcome==='playing') saveGame(w);
      const unpaid=state.run && receiptPending(state.run);
      const pending=state.run?.outcome==='playing' || unpaid;
      const saved=!!w.progress.latest();
      music(g,'front');
      const keeper=data.characters.find(r=>r.id===(pending?state.run!.characterId:state.career.selectedCharacter))!;
      const port=data.maps.find(r=>r.id===(pending?state.run!.mapId:state.career.selectedMap))!;
      const cover=pierTitle(g,w,port[w.language],keeper[w.language],
        data.weapons.find(row=>row.id===keeper.starter)![w.language],!pending && !saved);
      const loaded=cover.loaded;
      const play=()=>{sfx(g,'confirm');if(pending || saved)resumeGame(g,w);else start(g);};
      const west=edgeLayer(g,w,-1,1),east=edgeLayer(g,w,1,1);
      const camp=button(g,w,w.text('camp'),383,480,150,()=>visit(g,'camp'),false,west);
      const main=button(g,w,w.text(pending || saved?'resume':'start'),799,472,250,play,true,east);
      const fresh=(pending || saved) && !unpaid?
        button(g,w,w.text('newVoyage'),557,480,172,()=>depart(g),false,west):null;
      main.caption.size=29;
      rail(g,main.node,125,44,true);
      rail(g,camp.node,75,38);
      if(fresh)rail(g,fresh.node,86,38);
      const items:import('./paper.ts').Item[]=[main,camp];
      if(fresh)items.push(fresh);
      // A new voyage occupies this spot when a save exists. Never rotate the Wing editor.
      const wide = !fresh && navigator.maxTouchPoints && document.fullscreenEnabled && window.top === window
        ? button(g,w,'',557,480,172,()=>{
          if (document.fullscreenElement) {
            void document.exitFullscreen().catch(()=>{});
            return;
          }
          void document.documentElement.requestFullscreen().then(async ()=>{
            const display = screen.orientation as ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> };
            await display?.lock?.('landscape');
          }).catch(()=>{});
        },false,west) : null;
      if (wide) {
        const cn=w.language==='zh';
        const sync=()=>{wide.control.text=document.fullscreenElement
          ? (cn?'退出全屏':'Exit full') : (cn?'横屏全屏':'Full screen');};
        sync();
        document.addEventListener('fullscreenchange',sync);
        w.scenes.scope.use({dispose:()=>document.removeEventListener('fullscreenchange',sync)});
        rail(g,wide.node,86,38);
        items.push(wide);
      }
      let keys=navigation(g,items);
      let arranged=false;
      function arrangeFront(){
        // Keep Wing's settings and credits. The game's primary already handles the saved voyage.
        const row:import('@egret/2d').PlayButton[]=[];
        for(let i=0;i<g.ui.numChildren;i++){
          const child=g.ui.getChildAt(i) as import('@egret/2d').PlayButton;
          if(child.y===480 && child.label)row.push(child);
        }
        if(row.length!==(saved?3:2))return;
        if(saved)g.remove(row.shift()!);
        const actions=[()=>w.settings.open(),()=>w.credits()];
        onStage(g,w,()=>row.forEach((node,i)=>{
          if(node.isDisposed)return;
          node.x=west.x+82+i*150;node.y=west.y+480;
        }));
        row.forEach((node,i)=>{
          node.scaleX=.94;
          node.scaleY=76/44;
          node.label.size=19;
          rail(g,node,74,22);
          node.label.scaleX=1/node.scaleX;node.label.scaleY=1/node.scaleY;
          node.label.stroke=3;node.label.strokeColor=night;
          const mark=g.rect(-68,0,3,16,gold,node);mark.visible=false;
          items.push({node,caption:node.label,mark,activate:actions[i]});
        });
        keys=navigation(g,items);arranged=true;
      }
      let t=0,originX=-1,originY=-1;
      drive=dt=>{
        t+=dt;
        if(!arranged)arrangeFront();
        cover.draw(t);
        if(!pending && !saved && (g.keys.axis().x || g.keys.axis().y)) {start(g);return;}
        if(!pending && !saved && g.pointer.pressed && g.pointer.x<480 && g.pointer.y<350) {
          originX=g.pointer.x; originY=g.pointer.y;
        }
        if(!g.pointer.down) originX=-1;
        if(originX>=0 && Math.hypot(g.pointer.x-originX,g.pointer.y-originY)>10) {
          carryDeparture();originX=-1;start(g);return;
        }
        if(w.autoplay && t>0.31) {
          if(pending && !unpaid)camp.activate();
          else if(!pending && fresh)fresh.activate();
          else play();
          return;
        }
        keys(pending || saved || !g.keys.axis().x && !g.keys.axis().y);
      };
      await loaded;
    }, update:tick
  });

  w.scenes.register('replace',{label:w.text('newVoyage'),pause:false,
    async setup(g) {
      const loaded=coverArt(g,w,'camp-shed');scrim(g,w);
      const side=edgeLayer(g,w,-1,0),west=edgeLayer(g,w,-1,1),east=edgeLayer(g,w,1,1);
      const underway=state.run?.outcome==='playing';
      type(g,w.text(underway?'replaceTitle':'newVoyage'),66,156,46,cream,true,side,'left',5);
      type(g,underway?w.text('replaceBody'):'',66,219,21,mist,false,side,'left',3);
      const error=type(g,w.text('saveFailed'),66,261,20,gold,false,side,'left',3);
      const place=(right:boolean)=>right?east:west;
      const back=button(g,w,w.text(underway?'resume':'back'),underway?785:487,466,underway?264:180,()=>underway?resumeGame(g,w):visit(g,'title'),underway,place(underway));
      const attempt=()=>{if(!start(g)){sfx(g,'deny');updateActions();}};
      const sail=button(g,w,w.text('newVoyage'),underway?482:785,466,underway?242:264,attempt,!underway,place(!underway));
      const retry=button(g,w,w.text('camp.retrySave'),underway?482:785,466,underway?242:264,attempt,!underway,place(!underway));
      let nav:ReturnType<typeof navigation>;
      function updateActions(){
        error.visible=departureFailed;
        retry.node.visible=departureFailed;sail.node.visible=!departureFailed;
        nav=navigation(g,underway?[back,departureFailed?retry:sail]:[departureFailed?retry:sail,back]);
      }
      updateActions();
      let age=0; drive=dt=>{age+=dt;if(w.autoplay && !departureFailed && age>0.29){tour.returned=true;resumeGame(g,w);return;}if(g.keys.pressed('escape','pad:b'))visit(g,'title');else nav();};
      await loaded;
    },update:tick
  });

  w.scenes.register('camp',{label:w.text('camp'),async setup(g) {
    music(g,'camp');
    const desk=makeWorkshop(g,w,()=>visit(g,'title'),()=>visit(g,'roster'),()=>visit(g,'chart'),()=>depart(g));
    let age=0;
    drive=dt=>{age+=dt;desk.update(dt);if(w.autoplay && age>.8)visit(g,'roster');};
    await desk.ready;
  },update:tick});

  for(const kind of ['character','map'] as const){
    const roster=kind==='character';
    w.scenes.register(roster?'roster':'chart',{
      label:roster?w.text('camp.roster'):w.text('map'),
      async setup(g){
        music(g,'camp');
        const other=()=>visit(g,roster?'chart':'roster');
        const office=harborOffice(g,w,kind,()=>visit(g,'camp'),other,()=>depart(g));
        let time=0,prepared=false;
        const returning=state.run && state.run.outcome!=='playing';
        drive=dt=>{
          time+=dt;office.update(dt);
          if(!w.autoplay)return;
          if(returning && !prepared && time>.24){
            prepared=true;
            const options=roster?data.characters:data.maps;
            const index=options.findIndex(r=>r.tourReturn);
            if(index>=0){office.select(index);office.commit();}
          }
          if(time>.86){if(roster)other();else depart(g);}
        };
        await office.ready;
      },update:tick
    });
  }

  w.scenes.register('end',{label:w.text('receipt'),pause:false,async setup(g) {
    const run=state.run;
    if(!run){drive=()=>{void goto(g,w,'title');};return;}
    const receipt=passageReceipt(run,state.career.lastSettlement);
    if(!receipt){drive=()=>{void goto(g,w,'field');};return;}
    const {ending,entries,total:paid}=receipt;
    const calm=g.reducedMotion;
    music(g,ending.music);
    const scenery=coverArt(g,w,ending.picture);
    scrim(g,w);
    const west=edgeLayer(g,w,-1,1),east=edgeLayer(g,w,1,1);
    const ticket=g.sprite(gr=>{
      gr.lineStyle(1,0xae8e60).beginFill(0xf0e3c0,.98)
        .moveTo(0,0).lineTo(418,0).lineTo(418,279).lineTo(411,286).lineTo(418,293)
        .lineTo(418,388).lineTo(0,388).lineTo(0,293).lineTo(7,286).lineTo(0,279).lineTo(0,0).endFill();
      gr.beginFill(ending.ink).drawRect(0,0,418,5).endFill();
      gr.lineStyle(1,0xad956d,.9);
      for(let x=16;x<401;x+=11)gr.moveTo(x,286).lineTo(x+6,286);
      gr.endFill();
    },bodyLayer(g,w,-1));
    ticket.x=35;ticket.y=calm?29:40;
    if(!calm)g.tween(ticket).to({y:29},.26,'quadOut');
    const tr=(key:string)=>w.text('camp.'+key);
    type(g,w.text('receipt'),22,28,18,ending.ink,false,ticket);
    type(g,'№ '+String(voyageNumber(run.id)).padStart(3,'0'),396,28,18,ending.ink,true,ticket,'right');
    type(g,w.text(ending.title),21,62,w.language==='zh'?35:30,ink,true,ticket);
    const reason=w.text(ending.line);
    const reasonLines=w.language==='en'?reason.split(/(?<=\.)\s+/):[reason];
    reasonLines.forEach((line,i)=>type(g,line,22,reasonLines.length===1?103:90+i*24,21,ending.ink,false,ticket));
    rule(g,22,132,374,ticket);
    // The figures of the receipt count up from nothing.
    const counted=(x:number,y:number,size:number,color=ink,align:'left'|'right'='right')=>
      reading(g,'0',x,y,ticket,{size,color,align,fontFamily:'Georgia',stroke:0});
    const readouts=['runTime','repelled','hold'].map((id,i)=>{
      const x=[22,148,300][i];
      type(g,w.text(id),x,149,18,0x475955,false,ticket);
      return counted(x,174,22,ink,'left');
    });
    const funds=entries.map(([label],i)=>{
      type(g,tr(label),22,201+i*22,18,ink,false,ticket);
      return counted(396,201+i*22,17);
    });
    const deposit=type(g,tr(receiptPending(run)?'unbanked':'banked'),22,313,19,ink,true,ticket);
    const total=counted(396,313,32,ending.ink);
    type(g,w.text('elite.kills',{n:run.eliteKills,total:receipt.eliteTotal}),22,346,18,0x435653,false,ticket);
    const balance=type(g,tr('balance')+'  '+state.career.coins,396,346,18,0x435653,false,ticket,'right');
    const record=type(g,w.text('record',{n:state.career.bestKills}),22,370,18,0x435653,false,ticket);
    function moneyClock(t:number) {
      const secs=Math.floor(t);
      return w.text('field.time',{m:String(Math.floor(secs/60)).padStart(2,'0'),s:String(secs%60).padStart(2,'0')});
    }
    let nav:ReturnType<typeof navigation>,firstReturn=false;
    function paidActions(){
      deposit.text=tr('banked');
      record.text=w.text('record',{n:state.career.bestKills});
      const outfitter=receiptOutfit(g,w,()=>{balance.text=tr('balance')+'  '+state.career.coins;});
      firstReturn=w.autoplay && state.career.runs===1 &&
        (state.career.unlockedMaps.length<data.maps.length || state.career.unlockedCharacters.length<data.characters.length);
      let open=false;
      const deskButton:import('./paper.ts').Item & Pick<ReturnType<typeof button>,'control'>=button(g,w,tr('nextKit'),184,474,254,()=>{
        open=!open;outfitter.show(open);
        deskButton.control.text=open?w.text('back'):tr('nextKit');
        sfx(g,open?'confirm':'back');
        for(const item of [...mainButtons,...outfitter.buttons])item.mark.visible=false;
        for(const item of mainButtons)if(item!==deskButton)item.node.visible=!open;
        if(open){
          let items=outfitter.buttons,walk=navigation(g,[outfitter.confirm,...items,deskButton]);
          nav=()=>{const visible=outfitter.buttons;if(visible[0]!==items[0]){items=visible;walk=navigation(g,[outfitter.confirm,...items,deskButton]);}walk();};
        }else nav=navigation(g,mainButtons);
      },false,west);
      const mainButtons=[
        button(g,w,w.text('camp'),797,474,258,()=>visit(g,'camp'),true,east),
        button(g,w,w.text('again'),472,474,208,()=>start(g),false,west),
        deskButton
      ];
      nav=navigation(g,mainButtons);
      if(firstReturn){
        deskButton.activate();
        for(const item of outfitter.buttons){item.activate();outfitter.confirm.activate();}
        deskButton.activate();
      }
      return outfitter.ready;
    }
    let ready:Promise<unknown>=Promise.resolve();
    if(receiptPending(run)){
      record.text=tr('receiptUnsaved');
      const retry=button(g,w,tr('retrySave'),797,474,258,()=>{
        if(!retry.node.visible || state.run!==run)return;
        if(!finishGame(w,run.id)){sfx(g,'deny');g.toast(w.text('saveFailed'));return;}
        retry.node.visible=false;
        sfx(g,'save');
        void paidActions();
      },true,east);
      nav=navigation(g,[retry]);
    }else ready=paidActions();
    sfx(g,ending.sound);
    if(!calm)g.flash(ending.ink,.09);
    let age=0;
    drive=dt=>{
      age+=dt;
      const a=calm?1:1-Math.pow(1-Math.min(1,age/0.65),3);
      const values=[moneyClock(run.time*a),String(Math.round(run.kills*a)),String(Math.round(run.level*a))];
      values.forEach((val,i)=>{if(readouts[i].text!==val)readouts[i].text=val;});
      funds.forEach((label,i)=>{label.text=String(Math.round(entries[i][1]*a));});
      total.text=String(Math.round(paid*a));
      if(firstReturn && age>1.15){visit(g,'camp');return;}
      nav();
    };
    await Promise.all([scenery,ready]);
  },update:tick});
}
