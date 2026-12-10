import type { PlayGame } from '@egret/2d';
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
import { art, button, cream, gold, ink, mist, navigation, rule, scrim, type } from './paper.ts';

// Leave the lamp, rain cloak and whale silhouette clear of every title action.
function pierTitle(g:PlayGame,w:WingContext, port:string,keeper:string,tool:string) {
  const cn=w.language==='zh';
  const artLayer=g.sprite();
  const loaded=art(g,w,'front-pier',480,270,960,540,artLayer);
  const face=(words:string,x:number,y:number,size:number,color:number,bold=false,serif=false)=>
    g.text(words,{layer:g.ui,x,y,size,color,bold,fontFamily:serif?(cn?'KaiTi':'Georgia'):'Microsoft YaHei UI',baseline:'middle'});
  const brass=0xf6c471;
  g.sprite(p=>{
    // Shallow vignette under the controls, with a brass tide line.
    for(let i=0;i<9;i++)p.beginFill(0x031620,.09+i*.085).drawRect(0,390+i*17,960,17.5).endFill();
    p.lineStyle(1,brass,.65).moveTo(23,412).lineTo(933,412).endFill();
    for(let i=0;i<3;i++)p.beginFill(brass).moveTo(38+i*10,55).lineTo(41+i*10,51)
      .lineTo(44+i*10,55).lineTo(41+i*10,59).lineTo(38+i*10,55).endFill();
    p.lineStyle(1,brass,.56).moveTo(72,55).lineTo(129,55).endFill();
  },g.ui);
  face(port,142,54,17,brass,true);
  const title=w.text('title');
  if(cn){
    face(title.slice(0,2),34,130,88,cream,true,true);
    face(title.slice(2),68,215,83,brass,true,true);
    face('F O G H A R B O R    /    L A M P L I G H T E R',42,276,12,0xb8dad8,true);
  }else{
    face('Fogharbor',34,135,63,cream,true,true);
    face('Lamplighter',34,198,54,brass,true,true);
    face('雾 港 借 火 人',42,258,19,0xb8dad8,true);
  }
  face(w.text('subtitle'),42,317,cn?23:21,cream,true,true);
  face(cn?'走位引开雾群，守灯十分钟。':'Keep moving. Hold the lamp for 10 min.',42,353,17,0xd5e8e6);
  face(keeper+'   /   '+tool+(cn?' · 自动迎敌':' · Auto'),42,381,16,brass);
  const flecks=Array.from({length:16},(_,i)=>g.sprite(p=>{
    const d=i%4===0?2:1;
    p.beginFill(i%3?brass:0xfffadc).moveTo(-d,0).lineTo(0,-d*2.5).lineTo(d,0).lineTo(0,d*2.5).lineTo(-d,0).endFill();
  },g.ui));
  return {loaded,draw(time:number){
    flecks.forEach((dot,i)=>{
      dot.visible=!g.reducedMotion;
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
        data.weapons.find(row=>row.id===keeper.starter)![w.language]);
      const loaded=cover.loaded;
      const play=()=>{sfx(g,'confirm');if(pending || saved)resumeGame(g,w);else start(g);};
      const camp=button(g,w,w.text('camp'),383,480,150,()=>visit(g,'camp'));
      const main=button(g,w,w.text(pending || saved?'resume':'start'),799,472,250,play,true);
      const fresh=(pending || saved) && !unpaid?
        button(g,w,w.text('newVoyage'),557,480,172,()=>depart(g)):null;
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
        }) : null;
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
          if(child.y===480 && child.label && child!==camp.node && child!==fresh?.node && child!==wide?.node)row.push(child);
        }
        if(row.length!==(saved?3:2))return;
        if(saved)g.remove(row.shift()!);
        const actions=[()=>w.settings.open(),()=>w.credits()];
        row.forEach((node,i)=>{
          node.x=82+i*150;
          node.scaleX=.94;
          node.scaleY=76/44;
          node.label.size=19;
          rail(g,node,74,22);
          node.label.scaleX=1/node.scaleX;node.label.scaleY=1/node.scaleY;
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
      const loaded=art(g,w,'camp-shed',480,270,960,540,g.sprite());scrim(g);
      const underway=state.run?.outcome==='playing';
      type(g,w.text(underway?'replaceTitle':'newVoyage'),66,156,34,cream,true);
      type(g,underway?w.text('replaceBody'):'',66,215,17,mist);
      const error=type(g,w.text('saveFailed'),66,257,18,gold);
      const back=button(g,w,w.text(underway?'resume':'back'),underway?785:487,451,underway?264:180,()=>underway?resumeGame(g,w):visit(g,'title'),underway);
      const attempt=()=>{if(!start(g)){sfx(g,'deny');updateActions();}};
      const sail=button(g,w,w.text('newVoyage'),underway?482:785,451,underway?242:264,attempt,!underway);
      const retry=button(g,w,w.text('camp.retrySave'),underway?482:785,451,underway?242:264,attempt,!underway);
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
    const backdrop=art(g,w,ending.picture,480,270,960,540,g.sprite());
    scrim(g);
    const ticket=g.sprite(gr=>{
      gr.lineStyle(1,0xae8e60).beginFill(0xf0e3c0,.98)
        .moveTo(0,0).lineTo(418,0).lineTo(418,279).lineTo(411,286).lineTo(418,293)
        .lineTo(418,388).lineTo(0,388).lineTo(0,293).lineTo(7,286).lineTo(0,279).lineTo(0,0).endFill();
      gr.beginFill(ending.ink).drawRect(0,0,418,5).endFill();
      gr.lineStyle(1,0xad956d,.9);
      for(let x=16;x<401;x+=11)gr.moveTo(x,286).lineTo(x+6,286);
      gr.endFill();
    },g.ui);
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
    const readouts=['runTime','repelled','hold'].map((id,i)=>{
      const x=[22,148,300][i];
      type(g,w.text(id),x,149,18,0x475955,false,ticket);
      return type(g,'0',x,174,22,ink,true,ticket);
    });
    const funds=entries.map(([label],i)=>{
      type(g,tr(label),22,201+i*22,18,ink,false,ticket);
      return type(g,'0',396,201+i*22,17,ink,true,ticket,'right');
    });
    const deposit=type(g,tr(receiptPending(run)?'unbanked':'banked'),22,313,19,ink,true,ticket);
    const total=type(g,'0',396,313,29,ending.ink,true,ticket,'right');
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
      const deskButton=button(g,w,tr('nextKit'),184,474,254,()=>{
        open=!open;outfitter.show(open);
        deskButton.control.text=open?w.text('back'):tr('nextKit');
        sfx(g,open?'confirm':'back');
        for(const item of [...mainButtons,...outfitter.buttons])item.mark.visible=false;
        for(const item of mainButtons)if(item!==deskButton)item.node.visible=!open;
        if(open){
          let items=outfitter.buttons,walk=navigation(g,[outfitter.confirm,...items,deskButton]);
          nav=()=>{const visible=outfitter.buttons;if(visible[0]!==items[0]){items=visible;walk=navigation(g,[outfitter.confirm,...items,deskButton]);}walk();};
        }else nav=navigation(g,mainButtons);
      });
      const mainButtons=[
        button(g,w,w.text('camp'),797,474,258,()=>visit(g,'camp'),true),
        button(g,w,w.text('again'),472,474,208,()=>start(g)),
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
      },true);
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
    await Promise.all([backdrop,ready]);
  },update:tick});
}
