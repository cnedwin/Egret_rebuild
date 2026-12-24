import { boardingPass, harborMark } from './boarding-pass.ts';
import {frontRowY} from './shell.ts';
import {cargoCue} from '../sim/presentation.ts';
import {feel} from '../sim/catalog.ts';
import {registerWorkshop} from './workshop.ts';
import {equipment,benchToInspect,planStatus,installHeart} from '../sim/workbench.ts';
import {art,artReady,resetArt} from './paper.ts';
import {stageCargo,unstageCargo,cargoWeight,stagingDenial} from '../sim/cargo.ts';
import {manifestLayout} from '../sim/manifest.ts';
import {captureDemoBeat,demoBlueprint,demoSeed} from '../autoplay.ts';
import { state, createState } from '../state.ts';
import {content,lootKind} from '../data.ts';
import { startRun } from '../rules.ts';
import { checkpoint, resumeSession, titleSave, resumeAt } from '../persistence.ts';
import { createStreet } from '../street.ts';
import {playScore} from '../sound.ts';
import {drawClockBench} from '../clockBench.ts';
import { type Wing, type Game, group, plate, board, label, figures, numbers, lit, button, line, gold, mint, muted, brass, paper, pic, cargoCard, pouch, prepareArt, scenery, shade, grid, kilos, clock, seal } from './paper.ts';
import { corner, onWindow, windowPaint, type Layer } from '../edges.ts';
import { H, W } from '../stage.ts';

function launch(w: Wing) {
  if(state.active)return;
  startRun(state,w.autoplay?demoSeed(state):Math.max(1,state.record.runs+1));
  if(!state.active)return;
  checkpoint(w);
  w.commercial.track('level_start',{level:content.maps.indexOf(content.map)+1,run:state.runId,seconds:state.elapsed,score:0});
  void w.scenes.goto('mission');
}
function backcloth(g:Game,w:Wing,manifest=false) {
  g.timeScale=1;
  g.look('night');
  windowPaint(g,g.ui,(p,view)=>{p.beginFill(0x123237).drawRect(view.x,view.y,view.width,view.height).endFill();});
  const {layer,shown}=scenery(g,manifest?art(w,'bg-manifest'):art(w,'bg-home'));
  const ticketFallback=()=>layer.isDisposed?null:pic(g,art(w,'bg-front'),W/2,H/2,W,H,layer);
  void shown.then(image=>image??ticketFallback(),ticketFallback);
  shade(g,730);
  return layer;
}
function header(g:Game,w:Wing,kicker:string,title:string,layer:Layer=g.ui) {
  seal(g,48,45,layer);
  label(g,w.text(kicker,{name:content.salvager[w.language]}),78,33,17,gold,layer);
  line(g,30,75,390,layer);
  label(g,w.text(title),32,91,w.ui.tokens.font.display,paper,layer,true);
}
function comeHome(w:Wing){void w.scenes.goto('home');}
/** What a blueprint costs, by the names of its materials: 齿片 ×2　回卷簧 ×1 / Brass Teeth ×2 + Coil Spring ×1. */
function recipe(w:Wing,id:string){
  const plan=content.upgrades.find(p=>p.id===id);
  return Object.entries(plan?.cost??{}).map(([kind,n])=>lootKind(kind)[w.language]+' ×'+n).join(w.language==='zh'?'　':' + ');
}

let releaseMenuModels:(()=>void)|undefined;
export function registerScreens(w:Wing) {
  releaseMenuModels?.();
  let street:ReturnType<typeof createStreet>|null=null;
  let moveWeather=(_seconds:number)=>{};
  let frontClock=0,walked=0,managed=false,frontWall=0;
  const frontPose={x:0,z:6,angle:Math.PI};
  let file: ReturnType<typeof titleSave> = null;
  function disposeFront(){moveWeather=()=>{};street?.dispose();street=null;}
  function depart(){
    if(managed)return;
    managed=true;
    disposeFront();
    const destination=file && resumeAt(state,file);
    if(destination)void w.scenes.goto(destination);
    else launch(w);
  }
  // A save, the self-play's included, is resumed by Continue; a new run starts again from an empty warehouse once asked.
  async function freshStart(g:Game){
    if(managed||g.asking)return;
    const {palette}=w.ui.tokens;
    if(!await g.confirm(w.text('newRunAsk'),{title:w.text('newRun'),yes:w.text('newRun'),no:w.text('keepRun'),
      skin:{panel:palette.surface,text:palette.onSurface,button:palette.danger,buttonText:palette.onDanger},noColor:palette.secondary}))return;
    if(managed||w.scenes.current!=='title')return;
    Object.assign(state,createState());file=null;depart();
  }
  w.scenes.register('title',{
    label:w.text('gameName'),pause:false,
    front:{y:frontRowY,get resume(){return file?depart:undefined;}},
    setup(g){
      disposeFront();managed=false;frontClock=0;walked=0;g.timeScale=1;
      Object.assign(frontPose,content.maps[0].spawn,{angle:Math.PI});
      street=createStreet(g,w,true,frontPose);
      // The portrait runs off the upper left of the window, beside a notch too. The words and keys keep to the lower corners.
      const portrait=corner(g,'left','top',g.ui,'screen');
      portrait.touchEnabled=false;
      void pic(g,art(w,'portrait-foldlamp'),168,161,407,407,portrait);
      const curtain=group(g),rain=group(g,curtain);
      curtain.touchEnabled=false;
      onWindow(()=>{
        const {screen}=g;
        curtain.x=screen.x;curtain.y=screen.y;
        curtain.scaleX=curtain.scaleY=Math.max(screen.width/W,screen.height/H);
      });
      const reduced=g.reducedMotion;
      if(!reduced){
        // A single repeatable strip. Only its transform changes during the storm.
        g.sprite(p=>{
          for(let i=0;i<102;i++){
            const x=(i*257)%1058, y=(i*89)%540, h=8+(i*23)%30;
            p.lineStyle(i%3===0?1.3:.7,0xc1eaff,.09+(i%4)*.035);
            for(const k of [-540,0])p.moveTo(x-k*.12,y+k).lineTo(x-(k+h)*.12,y+k+h);
          }
        },rain);
      }
      const sweep=harborMark(g,w,corner(g,'right','top'),portrait);
      moveWeather=seconds=>{
        sweep(seconds);
        if(reduced)return;
        rain.y=(seconds*390)%540;
        rain.x=-rain.y*.12;
      };
      // One soft shadow behind the words. It is centred below the eyepiece, and the street and the portrait meet at its rim.
      windowPaint(g,g.ui,(p,view)=>{
        const x=view.x+40,y=view.y+view.height-150;
        p.beginRadialGradientFill(x,y,540,[
          {offset:0,color:0x041326,alpha:.97},{offset:.48,color:0x041326,alpha:.9},
          {offset:.78,color:0x041326,alpha:.42},{offset:1,color:0x041326,alpha:0}
        ],330).drawRect(view.x,y-330,580,view.y+view.height-y+330).endFill();
      });
      const west=corner(g,'left','bottom');
      g.sprite(p=>{
        p.beginFill(gold).drawRect(28,188,5,21).endFill();
        p.beginFill(0x97d6ea,.72).drawRect(30,318,278,1).endFill();
        for(let i=0;i<9;i++)p.beginFill(gold,.86).drawRect(278+i*8,192,4,12).endFill();
      },west);
      // The words lie on the portrait and on the rain, so they carry their own edge.
      const stencil=(s:string,x:number,y:number,size:number,color:number,width:number)=>{
        const text=g.text(s,{x,y,size,color,layer:west,bold:true,fontFamily:'Microsoft YaHei UI',stroke:size>40?8:4,strokeColor:0x04101c});
        if(text.width>width)text.scaleX=text.scaleY=width/text.width;
        return text;
      };
      stencil(w.text('registry'),42,187,18,gold,215);
      stencil(w.text('gameName'),24,214,59,paper,330);
      stencil(w.text('frontGoal'),30,287,18,muted,321);
      file=w.autoplay?null:titleSave(w.progress);
      const district=content.maps.find(m=>m.id===(file?.active?file.currentDistrictId:file?.selectedDistrictId))??content.maps[0];
      const site=file&&!file.active?w.text('home'):district[w.language];
      stencil(w.text(file?'logLastEntry':'entryTag')+'   /   '+site,30,328,20,gold,310);
      if(!file){
        stencil(w.text('lampTip'),30,371,17,muted,319);
        boardingPass(button(g,w,'depart',800,462,246,depart,'primary',corner(g,'right','bottom')));
      }else button(g,w,'newRun',824,353,202,()=>void freshStart(g),'text',corner(g,'right','bottom'));
      playScore(g,w,'front');
      frontWall=performance.now();
    },
    update(dt,g){
      if(g.asking)return;
      const now=performance.now();
      const advance=w.autoplay?(document.hidden?0:Math.max(0,Math.min(.5,(now-frontWall)/1000))):dt;
      frontWall=now;frontClock+=advance;moveWeather(frontClock);
      const axis=g.keys.axis(),right=g.keys.look();
      if(axis.x||axis.y){
        const step=Math.min(dt,.08)*content.salvager.walk;
        frontPose.x+=axis.x*step;frontPose.z+=axis.y*step;walked+=Math.hypot(axis.x,axis.y)*step;
      }
      if(Math.hypot(right.x,right.y)>.12)frontPose.angle=Math.atan2(right.x,right.y);
      else if(g.pointer.dx||g.pointer.dy||g.pointer.down)frontPose.angle=street?.aimAt(g.pointer.x,g.pointer.y)??frontPose.angle;
      else if(w.autoplay)frontPose.angle=Math.PI*.83+.4*Math.sin(frontClock*.69);
      street?.update(dt);
      if(walked>=2||g.keys.pressed('enter','pad:a')||(w.autoplay&&frontClock>.30))depart();
    }
  });

  let resultClock=0,resultWall=0,shown=0,skip=false,leaving=false;
  let count:ReturnType<typeof label>;
  let manifest:ReturnType<typeof manifestLayout>,tiles:ReturnType<typeof group>[]=[];
  let glints:ReturnType<typeof group>[]=[];
  let tallyButton:ReturnType<typeof button>;
  let tallyAction=()=>{};
  let tallyDoneAt:number|null=null;
  let tourDeadline=0;
  function beginVisit(milliseconds=180){tourDeadline=performance.now()+milliseconds;}
  function tourReady(){return w.autoplay&&performance.now()>tourDeadline;}
  function exitResult(){if(leaving)return;leaving=true;comeHome(w);}
  let clockAge=0;
  function tickClock(g:Game,dt:number){
    const beat=Math.floor(clockAge/.8);
    clockAge+=dt;
    if(Math.floor(clockAge/.8)!==beat)g.sfx.play('clockTick',{volume:.48,pitch:beat%2?.92:1.1});
  }
  for(const receipt of ['manifest','end'])w.scenes.register(receipt,{
    label:w.text('manifest'),pause:false,
    async setup(g){
      await prepareArt(g,[art(w,'bg-manifest'),art(w,'hud-secure'),...state.lastManifest.concat(state.bag).map(it=>art(w,lootKind(it.kind).cardArt))]);
      backcloth(g,w,true);resultWall=performance.now();resultClock=0;shown=0;tallyDoneAt=null;leaving=false;
      const west=corner(g,'left','middle'),east=corner(g,'right','middle');
      if(!state.lastReceipt || state.active){
        header(g,w,'registry','manifest',west);
        label(g,w.text('noReceipt'),36,193,22,muted,west);
        button(g,w,'toHome',801,461,242,()=>comeHome(w),'primary',east);
        return;
      }
      const won=state.lastReceipt.outcome==='won';
      manifest=manifestLayout(state);skip=!won;
      const receipt=state.lastReceipt;
      const district=content.maps.find(m=>m.id===state.currentDistrictId)??content.map;
      const docks=content.exits.filter(e=>e.district===district.id);
      const nearest=[...docks].sort((a,b)=>Math.hypot(a.x-state.player.x,a.z-state.player.z)-Math.hypot(b.x-state.player.x,b.z-state.player.z))[0];
      const location=docks.find(e=>e.id===receipt?.exitId)??nearest;
      seal(g,51,55,west);
      label(g,w.text('shiftTicket',{n:String(state.runId).padStart(3,'0')}),79,43,18,gold,west);
      line(g,35,82,369,west);
      label(g,w.text(won?'homeSafe':'contactLost'),33,93,w.ui.tokens.font.display,paper,west,true);
      label(g,w.text(won?'resultInPort':state.reason==='timeout'?'resultTimeout':'resultDown',{name:content.salvager[w.language]}),36,156,20,won?mint:gold,west);
      label(g,district[w.language],36,192,22,paper,west);
      if(location)label(g,w.text(won?'returnBerth':'lastPosition',{name:location[w.language],m:Math.round(Math.hypot(location.x-state.player.x,location.z-state.player.z))}),36,220,18,muted,west);
      line(g,36,254,370,west);
      label(g,w.text('recoveredWeight'),36,267,18,muted,west);
      figures(g,36,315,30,west).set(lit(w,'weightKg',kilos(state.lastRecoveredGrams),won?gold:paper));
      const initialCount=won?w.text('resultCount',{n:0,total:manifest.items.length}):w.text('lostCount',{saved:manifest.items.length,lost:state.bag.length});
      count=label(g,initialCount,36,342,18,won?mint:gold,west);
      label(g,w.text('runRecord',{t:clock(state.elapsed),n:state.kills}),36,373,18,muted,west);
      const paid=receipt?.paidItems??[];
      const fee=paid.length?content.loot.find(row=>row.id===paid[0].kind):undefined;
      if(fee)label(g,w.text('farePaid',{name:fee[w.language],n:paid.length}),36,399,18,gold,west);
      else if(state.benchReceipt)label(g,w.text('benchReceipt',{items:recipe(w,'bench1')}),36,399,18,gold,west);
      else if(won)label(g,w.text('leftBehind',{n:state.crates.filter(c=>c.opened&&!c.carrierId).reduce((n,c)=>n+c.items.length,0)}),36,399,18,muted,west);
      board(g,445,61,479,338,east);
      label(g,w.text(won?'manifest':'lossManifest'),469,76,28,gold,east,true);
      line(g,469,118,426,east);
      grid(g,471,139,manifest.cell,east,manifest.cols,manifest.rows);
      if(!won){
        for(const it of state.bag){
          const width=it.w*manifest.cell-4,height=it.h*manifest.cell-4,card=cargoCard(g,w,it,width,height,'lost',east);
          card.x=471+it.col*manifest.cell+width/2;card.y=139+it.row*manifest.cell+height/2;
        }
      }
      const secured=manifest.items.find(entry=>entry.secure);
      pouch(g,770,139,66,64,east);
      if(!secured)void pic(g,art(w,'hud-secure'),803,171,34,34,east);
      label(g,w.text('insuredPocket'),765,216,18,gold,east);
      label(g,w.text(won?'actualCells':'lostImprints'),471,354,18,muted,east);
      glints=[];
      tiles=manifest.items.map(({item,x,y,width,height,secure})=>{
        const tile=group(g,east);tile.x=x;tile.y=y;tile.visible=false;
        cargoCard(g,w,item,width,height,secure?'secured':'packed',tile);
        const glint=group(g,tile);glint.alpha=0;
        plate(g,-width/2,-height/2,width,3,secure?gold:mint,1,glint);
        plate(g,-width/2,-height/2,3,height,secure?gold:mint,1,glint);
        glints.push(glint);
        return tile;
      });
      label(g,secured?lootKind(secured.item.kind)[w.language]:w.text('pocketEmpty'),765,244,18,secured?paper:muted,east);
      button(g,w,won?'toHome':'retry',801,461,242,won?exitResult:()=>launch(w),'primary',east);
      tallyAction=won?()=>{
        if(shown<tiles.length){skip=true;return;}
        resultClock=0;shown=0;tallyDoneAt=null;skip=false;
        for(const tile of tiles)tile.visible=false;
        for(const glint of glints)glint.alpha=0;
      }:exitResult;
      tallyButton=button(g,w,won?'skipCargo':'toHome',561,461,170,tallyAction,'text',east);
      if(won&&!tiles.length)tallyButton.sprite.visible=false;
      if(!won&&!g.reducedMotion)g.flash(0xb54439,.18);
      g.sfx.play(won?'returnChime':'lostChime');
      playScore(g,w,won?'win':'loss');
      w.emitEvent(won?'win':'fail',w.text(won?'homeSafe':'contactLost'));

    },
    update(dt,g){
      const now=performance.now();
      if(!state.lastReceipt || state.active){
        if(g.keys.pressed('enter','pad:a','backspace','pad:b'))comeHome(w);
        return;
      }
      resultClock+=w.autoplay?(document.hidden?0:Math.max(0,Math.min(.5,(now-resultWall)/1000))):dt;
      resultWall=now;
      const repeat=w.autoplay && state.runId>1;
      const interval=feel('manifestInterval')*(repeat?.25:1),items=manifest.items;
      for(let i=shown;i<items.length;i++){
        const t=cargoCue(i,resultClock,interval,skip||g.reducedMotion);
        if(t<0)break;
        const tile=tiles[i],entry=items[i];
        tile.visible=true;
        tile.y=entry.y-(g.reducedMotion?0:34*(1-t*t));
        tile.alpha=.45+.55*t;
        if(t===1){
          shown++;
          if(!skip && (!g.reducedMotion||i===0))g.sfx.play('cargoDrop',{volume:.46,pitch:entry.secure?1.28:1.12-Math.min(.4,entry.item.grams/4000)});
        }
      }
      for(let i=0;i<shown;i++){
        const age=resultClock-i*interval-.22;
        glints[i].alpha=skip||g.reducedMotion?0:Math.max(0,1-age/.26);
      }
      if(shown===items.length&&tallyDoneAt===null)tallyDoneAt=resultClock;
      if(w.autoplay && state.runId===1 && shown>0)
        captureDemoBeat(shown===items.length?'counted':'cargo',w.text('frameCargo',{n:shown,total:items.length}));
      if(state.outcome==='won')tallyButton.text=w.text(shown===items.length?'replayCargo':'skipCargo');
      count.text=state.outcome==='lost'?w.text('lostCount',{saved:items.length,lost:state.bag.length}):w.text('resultCount',{n:shown,total:items.length});
      if(g.keys.pressed('enter','pad:a')){if(state.outcome==='won')exitResult();else launch(w);}
      else if(g.keys.pressed('space','pad:x'))tallyAction();
      else if(g.keys.pressed('backspace','pad:b'))exitResult();
      if(w.autoplay&&tallyDoneAt!==null&&resultClock-tallyDoneAt>(state.outcome==='lost'?.95:repeat?.12:.45)){
        if(state.outcome==='lost'){
          if(!state.heartInstalled)launch(w);
        }else exitResult();
      }
    }
  });
  function homeTarget(){
    if(state.warehouse.heart>0&&!state.heartInstalled)return 'finale';
    const bench=benchToInspect(state);
    return bench&&planStatus(state,bench)==='readyPlan'?'workbench':'prepare';
  }
  let homeActions:{id:string,x:number,width:number,layer:Layer}[]=[],homeIndex=0;
  let homeFocus:ReturnType<typeof group>,homeSwing:ReturnType<typeof group>;
  w.scenes.register('home',{
    label:w.text('home'),
    setup(g){
      resetArt(g);
      const room=backcloth(g,w),west=corner(g,'left','middle'),east=corner(g,'right','middle');
      header(g,w,'homeRegistry','home',west);
      void pic(g,art(w,content.salvager.cardArt),784,132,172,172,east);
      g.sprite(p=>{p.lineStyle(2,brass).drawRect(698,46,172,172).lineStyle(1,paper,.35).drawRect(702,50,164,164);},east);
      clockAge=0;
      // The illustrated cabinet has a real empty cavity until its bob is installed. Both belong to the painting.
      const cabinet=group(g,room);
      g.sprite(p=>{
        p.beginLinearGradientFill(0,223,0,326,[{offset:0,color:0x07141b},{offset:1,color:0x1b4049}]).drawRect(601,223,55,103).endFill();
        p.lineStyle(3,brass).drawRect(601,223,55,103).lineStyle(1,paper,.4).drawRect(605,227,47,95).lineStyle();
        p.beginFill(gold).drawCircle(630,229,3).endFill();
        // An empty hook, and the outline of the bob that belongs on it.
        if(!state.heartInstalled){
          p.lineStyle(1.5,gold,.55);
          for(let n=236;n<276;n+=8)p.moveTo(630,n).lineTo(630,n+4);
          for(let i=0;i<12;i++){const a=i*Math.PI/6;p.moveTo(630+15*Math.cos(a),294+15*Math.sin(a)).lineTo(630+15*Math.cos(a+.3),294+15*Math.sin(a+.3));}
          p.lineStyle();
        }
      },cabinet);
      homeSwing=group(g,cabinet);homeSwing.x=630;homeSwing.y=228;
      if(state.heartInstalled){
        plate(g,-1,0,3,46,brass,1,homeSwing);
        void pic(g,art(w,lootKind('heart').cardArt),0,67,40,40,homeSwing);
      }
      label(g,w.text('warehouse'),34,169,21,gold,west);
      const entries=Object.entries(state.warehouse).filter(([,n])=>Number(n)>0);
      if(!entries.length)label(g,w.text('emptyWarehouse'),34,214,18,muted,west);
      entries.slice(0,10).forEach(([id,n],i)=>{
        const x=35+(i%2)*202,y=211+Math.floor(i/2)*39;
        void pic(g,art(w,lootKind(id).cardArt),x+14,y+13,34,34,west);
        figures(g,x+38,y+13,19,west).set(lit(w,'warehouseRow',Number(n),gold,{item:lootKind(id)[w.language]},paper));
      });
      const target=homeTarget();
      const rooms=[
        {id:'prepare',name:state.selectedDistrictId==='arcade'?'sailArcade':'prepare'},
        {id:'workbench',name:target==='workbench'?(benchToInspect(state)?.bench===2?'fitSecondBench':'fitBench'):'workbench'},
        {id:'finale',name:target==='finale'?'fitHeart':'pendulum'}];
      const main=rooms.find(room=>room.id===target)!;
      button(g,w,main.name,810,462,232,()=>void w.scenes.goto(main.id),'primary',east);
      rooms.filter(room=>room!==main).forEach((room,i)=>button(g,w,room.name,128+i*209,460,196,()=>void w.scenes.goto(room.id),room.id==='finale'?'text':'secondary',west));
      button(g,w,'toDock',555,462,145,()=>void w.scenes.goto('title'),'text',west);
      homeActions=[...rooms.filter(room=>room!==main).map((room,i)=>({id:room.id,x:128+i*209,width:196,layer:west})),
        {id:'title',x:555,width:145,layer:west},{id:main.id,x:810,width:232,layer:east}];
      homeIndex=homeActions.length-1;
      homeFocus=plate(g,0,499,1,3,gold);
      homeFocus.visible=false;
      beginVisit();
      playScore(g,w,'home');
    },update(dt,g){
      if(state.heartInstalled){
        tickClock(g,dt);
        if(!g.reducedMotion)homeSwing.rotation=Math.sin(clockAge*Math.PI/.8)*7;
      }
      const left=g.keys.pressed('left','pad:left'),right=g.keys.pressed('right','pad:right','tab');
      if(left||right){
        homeIndex=(homeIndex+homeActions.length+(left?-1:1))%homeActions.length;
        const room=homeActions[homeIndex];
        homeFocus.x=room.layer.x+room.x-room.width/2;homeFocus.scaleX=room.width;homeFocus.visible=true;
      }
      if(tourReady()&&artReady(g)){tourDeadline=Infinity;void w.scenes.goto(homeTarget()==='prepare' && demoBlueprint(state)?'workbench':homeTarget());}
      else if(g.keys.pressed('enter','pad:a'))void w.scenes.goto(homeActions[homeIndex].id);
      else if(g.keys.pressed('backspace','pad:b'))void w.scenes.goto('title');
    }
  });
  let supplyIndex=0,refreshSupplies=()=>{},changeSupply=(direction:number)=>{},editSupply=(add:boolean)=>{};
  registerWorkshop(w,()=>launch(w));
  w.scenes.register('supplies',{
    label:w.text('toCargo'),
    async setup(g){
      playScore(g,w,'home');
      const gear=equipment(state.installedUpgradeIds);
      const stock=content.loot.filter(it=>(state.warehouse[it.id]??0)>0);
      const district=content.maps.find(m=>m.id===state.selectedDistrictId)??content.maps[0];
      const gun=content.weapons.find(gun=>gun.id===state.selectedWeaponId)??content.weapons[0];
      await prepareArt(g,[art(w,'bg-home'),art(w,gun.cardArt),...stock.map(it=>art(w,lootKind(it.id).cardArt))]);
      backcloth(g,w);header(g,w,'dispatch','toCargo');supplyIndex=0;
      board(g,493,64,419,76);
      label(g,district[w.language],510,70,18,mint);
      label(g,gun[w.language],510,102,22,paper);
      void pic(g,art(w,gun.cardArt),825,105,146,48);
      if(stock.length){
        let list:ReturnType<typeof group>|null=null;
        refreshSupplies=()=>{
          if(list)g.remove(list);list=group(g);
          const it=stock[supplyIndex],n=state.loadout.filter(o=>o.kind===it.id).length;
          board(g,35,155,435,245,list);
          label(g,w.text('loadout'),53,164,22,gold,list);
          void pic(g,art(w,lootKind(it.id).cardArt),105,254,92,92,list);
          label(g,it[w.language],168,215,25,paper,list,true);
          figures(g,168,272,18,list).set(numbers(w.text('stockLine',{n:state.warehouse[it.id],k:n}),mint));
          button(g,w,'next',100,350,108,()=>changeSupply(1),'text',list,undefined,stock.length===1?w.text('onlyStockKind'):'');
          button(g,w,'unstow',236,350,144,()=>editSupply(false),'secondary',list,undefined,n?'':w.text('nothingStowed'));
          const blocked=stagingDenial(state,it.id);
          button(g,w,'stow',388,350,130,()=>editSupply(true),'secondary',list,undefined,blocked?w.text(blocked):'');
          board(g,493,146,419,254,list);
          figures(g,518,170,20,list).set(lit(w,'bagPlan',kilos(cargoWeight(state.loadout)),mint,{max:gear.capacity/1000}));
          grid(g,520,193,50,list,gear.cols,gear.rows);
          for(const obj of state.loadout){
            const width=obj.w*50-3,height=obj.h*50-3,card=cargoCard(g,w,obj,width,height,obj.kind===it.id?'chosen':'packed',list);
            card.x=520+obj.col*50+width/2;card.y=193+obj.row*50+height/2;
          }
        };
        changeSupply=dir=>{supplyIndex=(supplyIndex+dir+stock.length)%stock.length;refreshSupplies();};
        editSupply=add=>{const ok=(add?stageCargo:unstageCargo)(state,stock[supplyIndex].id);
          if(ok){checkpoint(w);g.sfx.play('pack');refreshSupplies();}else{g.sfx.play('denied');w.ui.toast(w.text('supplyLimit'));}};
        refreshSupplies();
      }else{
        changeSupply=()=>{};editSupply=()=>{};
        label(g,w.text('emptyWarehouse'),36,207,21,paper);
      }
      button(g,w,'depart',808,461,232,()=>launch(w),'primary');
      button(g,w,'prepare',156,461,228,()=>void w.scenes.goto('prepare'));beginVisit(220);
    },update(_dt,g){
      if(g.keys.pressed('left','pad:left'))changeSupply(-1);
      if(g.keys.pressed('right','pad:right'))changeSupply(1);
      if(g.keys.pressed('e','pad:x'))editSupply(true);
      if(g.keys.pressed('r','pad:y'))editSupply(false);
      if(g.keys.pressed('backspace','pad:b'))void w.scenes.goto('prepare');
      else if(g.keys.pressed('enter','pad:a')||tourReady()){tourDeadline=Infinity;launch(w);}
    }
  });
  let clockAction=()=>{},closeClock=()=>{},pendulum:ReturnType<typeof group>;
  let bench:ReturnType<typeof drawClockBench>|null=null;
  let installing=false,firstChime=false,windowLamps:ReturnType<typeof group>[]=[];
  function clearBench(){bench?.dispose();bench=null;}
  releaseMenuModels=()=>{disposeFront();clearBench();};
  w.scenes.register('finale',{label:w.text('pendulum'),pause:false,async setup(g){
    const restored=state.heartInstalled,ready=!restored && state.warehouse.heart>0;
    await prepareArt(g,[art(w,'bg-ending'),art(w,lootKind('heart').cardArt)]);
    if(w.scenes.current!=='finale')return;
    clearBench();g.timeScale=1;clockAge=0;installing=false;windowLamps=[];
    closeClock=()=>{clearBench();firstChime=false;comeHome(w);};
    if(restored){
      const {layer:harbour}=scenery(g,art(w,'bg-ending'));
      const west=corner(g,'left','middle'),panel=group(g,west);
      plate(g,23,18,411,92,0x102327,.90,panel);
      seal(g,57,61,panel);
      label(g,w.text('chimeRestored'),85,36,w.language==='zh'?38:31,paper,panel,true);

      for(const map of content.maps){
        if(!map.clockWindow)continue;
        const frame=map.clockWindow,x=frame.label,lamp=group(g,harbour);
        const tagY=w.language==='en' && windowLamps.length%2?267:235;
        for(let pane=0;pane<3;pane++){
          const xx=frame.x+(pane-1)*5;
          plate(g,xx-4,frame.y-8,8,16,gold,.15,lamp);
          plate(g,xx-1,frame.y-6+Math.abs(pane-1)*2,2,12-Math.abs(pane-1)*2,gold,.76,lamp);
        }
        plate(g,x-104,tagY,208,35,0x102327,.92,lamp);
        line(g,x-34,tagY,68,lamp,gold);
        label(g,map[w.language],x,tagY+6,18,paper,lamp,false,'center');
        lamp.alpha=firstChime?0:1;windowLamps.push(lamp);
      }
      pendulum=group(g,harbour);pendulum.x=778;pendulum.y=279;
      plate(g,-2,0,4,37,brass,1,pendulum);
      void pic(g,art(w,lootKind('heart').cardArt),0,53,54,54,pendulum);
      board(g,23,300,527,118,west);
      label(g,w.text('clockRunning'),40,312,20,gold,west);
      figures(g,40,360,21,west).set(lit(w,'totalCargo',kilos(state.totalRecoveredGrams),gold,{},paper));
      label(g,w.text('lastCargo',{n:kilos(state.lastRecoveredGrams)}),40,383,18,muted,west);
      playScore(g,w,'restored');
    }else{
      playScore(g,w,'home');bench=drawClockBench(g,w);bench(false,0);
      shade(g,575);
      const west=corner(g,'left','middle');
      header(g,w,'homeRegistry','pendulum',west);
      line(g,34,173,390,west);
      label(g,w.text(ready?'heartReady':'clockPlan'),35,191,21,gold,west);
      label(g,w.text(ready?'fitOneHeart':'clockNote'),35,231,18,paper,west);
      plate(g,36,297,290,114,brass,.70,west);
      void pic(g,art(w,'bg-ending'),181,354,286,110,west,'cover');
      if(ready)void pic(g,art(w,lootKind('heart').cardArt),385,349,84,84,west);
    }
    clockAction=()=>{
      if(installing)return;
      if(ready){
        if(!installHeart(state))return;
        checkpoint(w);g.sfx.play('restored');w.emitEvent('milestone',w.text('chimeRestored'));
        w.emitEvent('win',w.text('chimeRestored'));
        w.commercial.track('game_complete',{runs:state.record.runs});
        firstChime=true;clockAge=0;installing=true;bench?.(true,0);return;
      }
      if(restored && w.autoplay)resumeSession(w);
      clearBench();firstChime=false;void w.scenes.goto(restored?'prepare':'home');
    };
    button(g,w,ready?'fitHeart':restored?'sailAgain':'toHome',807,461,228,clockAction,'primary',corner(g,'right','middle'));
    if(ready||restored)button(g,w,'toHome',151,461,200,closeClock,'text',corner(g,'left','middle'));
    beginVisit(restored?560:180);
  },update(dt,g){
    if(installing){
      tickClock(g,dt);bench?.(true,clockAge);
      if(clockAge>=(g.reducedMotion?.12:.9)){clearBench();installing=false;void w.scenes.goto('finale');}
      return;
    }
    if(state.heartInstalled){
      tickClock(g,dt);
      if(!g.reducedMotion)pendulum.rotation=Math.sin(clockAge*Math.PI/.8)*9;
      if(firstChime)windowLamps.forEach((lamp,i)=>{lamp.alpha=Math.max(0,Math.min(1,(clockAge-i*.8)/.28));});
    }
    if(g.keys.pressed('pad:b','backspace'))closeClock();
    else if(g.keys.pressed('enter','pad:a')||tourReady()){tourDeadline=Infinity;clockAction();}
  }});
  return depart;
}
