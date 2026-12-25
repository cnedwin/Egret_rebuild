import type { Sprite as UiSprite } from '@egret/2d';
import { createControls, watchPageInput } from '../controls.ts';
import { formButtons, type GuideDevice } from '../actionBindings.ts';
import { compactLandscape } from '../duelGuide.ts';
import { autoForm } from '../autoplay.ts';
import { tune } from '../tuning.ts';
import { setupWorld } from '../world.ts';
import { fresh, restore, state } from '../state.ts';
import {backTo,begin,browsingChart,fightNext,retry,learnAndSave,enter,go,readPage,resume,shoreCount} from '../journey.ts';
import { backdrop,command,counted,hold,onScreen,outline,shade,theme,words,type Game,type Wing } from '../presentation.ts';
import {installArt} from '../hudArt.ts';
import {choosingDeparture,fitNativeButtons,frontRowY} from '../shellLayout.ts';
import {shoreLabelWidth,wrapText} from '../interfaceLayout.ts';
import {arenaFor,bossFor,catalog,enemyMove,floodForBoss,offeredForms,rewardFor} from '../data.ts';
import {formChoices,beginPractice} from '../campaign.ts';
import {playEcho,returnEchoes,score} from '../audio.ts';

export function registerScreens(w:Wing) {
  let tick:(dt:number,g:Game)=>void=()=>{};
  const pageSeconds=tune(w,'previewPageSeconds');
  let lastScreen='',lastUpdate=performance.now();
  const update=(dt:number,g:Game)=>{
    const now=performance.now(),screen=w.scenes.current;
    const elapsed=screen===lastScreen?Math.min(1,(now-lastUpdate)/1000):0;
    lastUpdate=now;lastScreen=screen;
    tick(w.autoplay?elapsed:dt,g);
  };
  w.scenes.register('title',{label:w.text('title'),pause:false,front:{y:frontRowY,resume},async setup(g) {
    const saved=w.progress.load('auto');
    const existing=Boolean(saved && restore(saved,state));
    const shore=arenaFor(existing && state.campaignStage==='travel'?rewardFor(state.bossId).nextBossId:existing?state.bossId:catalog.bosses[0].id);
    const world=setupWorld(g,w,shore.bossId),preview=fresh(17,shore.bossId);
    const controls=createControls(g,w,{front:true});
    enter(()=>{controls.dispose();world.dispose();});
    g.timeScale=1;
    score(g,'theme-bgm');
    world.sync(preview,0,[],{title:true});
    // Keep the real shore visible behind the title. None of the ornaments own a hit area.
    const lacquer=0x09182c, gilt=0xffda91;
    const dusk=g.sprite(undefined,g.ui);
    dusk.touchEnabled=false;
    onScreen(()=>{
      // The dark sides follow the screen: the left edge under the title, the lower edge under the menu.
      const {x,y,width,height}=g.screen,p=dusk.graphics.clear(),side=364-x,step=side/28;
      for(let i=0;i<28;i++)p.beginFill(lacquer,.48*Math.pow(1-i/28,1.5)).drawRect(x+i*step,y,step,height).endFill();
      for(let i=0;i<10;i++)p.beginFill(lacquer,(i+1)*.038).drawRect(x,y+height-130+i*13,width,13).endFill();
    });
    const silk=installArt(g,g.ui,w.asset('front-wash'),'front-wash',190,126,293,183);
    silk.alpha=.035;
    const book=g.sprite(p=>{
      p.beginFill(lacquer,.67).moveTo(18,20).lineTo(362,20).lineTo(362,212)
        .lineTo(338,236).lineTo(18,236).endFill();
      p.lineStyle(1,gilt,.76).moveTo(26,222).lineTo(26,28).lineTo(68,28)
        .moveTo(196,28).lineTo(351,28).lineTo(351,54)
        .moveTo(351,198).lineTo(351,209).lineTo(333,228).lineTo(302,228);
      p.lineStyle(2,gilt,.88).moveTo(22,50).lineTo(22,24).lineTo(48,24);
      p.lineStyle(1,gilt,.42).moveTo(38,118).lineTo(318,118);
      for(let j=0;j<2;j++)p.lineStyle(1,0xa2e2ef,.32-j*.10).moveTo(38,176+j*4)
        .curveTo(104,168+j*4,154,175+j*4).curveTo(212,183+j*4,296,174+j*4);
      if(w.language==='zh'){
        p.lineStyle(1,0xffc8a5,.72).beginFill(0xa83228,.92).drawRect(300,56,33,48).endFill();
        p.lineStyle(1,0xffc99a,.65).drawRect(303,59,27,42);
      }
    },g.ui);
    book.touchEnabled=false;
    const chapter=words(g,existing?name(shore):w.text('chapter'),40,28,18,gilt,true);
    chapter.size=w.language==='zh'?16:15;
    const title=g.text(w.text('title'),{x:36,y:w.language==='zh'?50:63,size:w.language==='zh'?56:28,
      fontFamily:'KaiTi, STKaiti, "Songti SC", "Noto Serif CJK SC", serif',bold:true,color:0xfff6e2,layer:g.ui,
      stroke:5,strokeColor:outline,shadow:{color:0x000814,alpha:.7,offsetX:0,offsetY:5,blur:9}});
    title.touchEnabled=false;
    const upper:{x:number;y:number}[]=[silk,book,chapter,title];
    if(w.language==='zh'){
      const seal=words(g,'归\n声',317,62,18,0xffeed1,true,'center');seal.size=16;upper.push(seal);
    }
    const subtitle=counted(g,existing?w.text('echoes',{n:state.defeatedBossIds.length}):w.text('opening'),40,124,18).node;
    upper.push(subtitle);
    const stepHint=words(g,existing?name(bossFor(shore.bossId)):'',40,185,18,0xb1e4f2);
    stepHint.size=16;upper.push(stepHint);
    // An artist's seal over the sky. Keep the duellists and the menu clear.
    const sign = g.sprite(p => {
      p.beginFill(0x731f1b,.93).moveTo(831,20).lineTo(937,19).lineTo(936,54)
        .lineTo(832,55).endFill();
      p.lineStyle(1,0xffd7a2,.81).drawRect(835,23,97,28);
      p.beginFill(0xffe5c4).moveTo(840,31).lineTo(848,35).lineTo(852,32)
        .lineTo(861,28).lineTo(855,36).lineTo(848,41).lineTo(842,39).endFill();
      p.lineStyle(1.4,0xffe5c4,.97).moveTo(847,39).curveTo(854,36,851,31)
        .curveTo(852,27,862,32).moveTo(848,41).lineTo(842,45);
    },g.ui);
    sign.touchEnabled=false;
    const maker=words(g,w.language==='zh'?'白鹭 7':'Egret 7',896,27,17,0xffebc9,true,'center');
    maker.size=16;
    // Two sheets of snow at different speeds, each tiled vertically at a fixed cost.
    const snow=[0,1].map(()=>{const sheet=g.sprite(undefined,g.ui);sheet.touchEnabled=false;return sheet;});
    let fall=540;
    onScreen(()=>{
      const {x,y,width,height}=g.screen,from=393,wide=x+width-from+30;
      fall=height;
      snow.forEach((sheet,depth)=>{
        const p=sheet.graphics.clear();
        for(let i=0;i<Math.round(37*wide*height/(597*540));i++){
          const at=from+(i*103+depth*31)%wide,down=y+(i*173+depth*52)%height;
          for(const offset of [-height,0])p.beginFill(0xe9faff,.26+depth*.32)
             .drawCircle(at,down+offset,.76+depth*.7).endFill();
        }
      });
    });
    let lastDevice:GuideDevice|undefined;
    function showFirstStep(){
      const device=controls.inputDevice;
      if(existing||device===lastDevice)return;
      lastDevice=device;
      const id={touch:'stepTouch',gamepad:'stepGamepad',keyboard:'stepKeyboard'}[device];
      stepHint.text=wrap(w.text(id),w.language==='en'?27:14);
    }
    showFirstStep();
    const start=()=>existing?resume(g,w):begin(g,w);
    const primary=command(g,w,existing?'continueJourney':'startIce',788,460,292,start,'primary');
    const trim=g.sprite(p=>{
      for(const side of [-1,1]){
        const x=788+side*137;
        p.lineStyle(1.6,gilt,.88).moveTo(x-side*24,422).lineTo(x,422).lineTo(x,445)
        .moveTo(x,475).lineTo(x,498).lineTo(x-side*24,498)
        .lineStyle(1,gilt,.94).moveTo(x,453).lineTo(x+side*5,460)
        .lineTo(x,467).lineTo(x-side*5,460).lineTo(x,453);
      }
    },g.ui);
    trim.touchEnabled=false;
    const pages=[command(g,w,'chart',102,306,164,()=>readPage(w,'chart','title')),
      command(g,w,'folio',280,306,164,()=>readPage(w,'folio','title'))];
    const barWidth=existing?498:316;
    const menu:{x:number;y:number}[]=[shade(g,18,423,barWidth,78,.44,lacquer),shade(g,18,423,barWidth,1,.48,gilt),
      command(g,w,'lakeSettings',96,462,148,()=>w.settings.open(),'text').sprite,
      command(g,w,'lakeCredits',254,462,144,()=>w.credits(),'text').sprite];
    if(existing) menu.push(command(g,w,'newTrip',426,462,172,async()=>{
      if(await g.confirm(w.text('overwrite'),{title:w.text('newTrip'),yes:w.text('newTrip'),no:w.text('keepTrip')})) begin(g,w);
    },'danger').sprite);
    hold(g,upper.concat(pages.map(page=>page.sprite)),{x:'left',y:'top'});
    hold(g,[sign,maker],{x:'right',y:'top'});
    hold(g,menu,{x:'left',y:'bottom'});
    hold(g,[primary.sprite,trim],{x:'right',y:'bottom'});
    let nativeStart=g.ui.numChildren;
    let age=0;
    tick=(dt)=>{
      if(nativeStart>=0){fitNativeButtons(g,nativeStart,true,w.ui.tokens.height.secondary);nativeStart=-1;}
      if(g.asking||choosingDeparture(g))return;
      age+=dt;
      if(!g.reducedMotion&&!w.settings.values.calm)snow.forEach((sheet,i)=>{
        sheet.y=age*(18+26*i)%fall;sheet.x=Math.sin(i+age*.58)*(8+i*17);
      });
      controls.poll(dt);
      showFirstStep();
      world.sync(preview,dt,[],{title:true,yaw:controls.yawOffset*Math.PI/180,pitch:(controls.pitch-catalog.inputFeel[0].restPitch)*Math.PI/180});
      const intent=controls.take(world.bearing*180/Math.PI);
      if(w.autoplay && age>=pageSeconds){
        start();
        return;
      }
      if(g.keys.pressed('enter','pad:a')){start();return;}
      if(intent.x||intent.z||intent.light||intent.heavy||intent.dodge||intent.guard){
        if(existing) resume(g,w); else begin(g,w,intent);
      }
    };
  },update});


  type Named={nameZh:string;nameEn:string};
  const name=(row:Named)=>w.language==='en'?row.nameEn:row.nameZh;
  function shoreAnswer(id:string,number:number){
    const reward=rewardFor(id);
    return w.text('hearingShore',{n:number,total:catalog.bosses.length,place:name(arenaFor(id)),instrument:w.language==='en'?reward.instrumentEn:reward.instrumentZh});
  }
  function wrap(text:string,width:number){
    return wrapText(text,width,w.language==='en');
  }
  w.scenes.register('chart',{label:w.text('chart'),pause:false,setup(g){
    enter();g.timeScale=1;score(g,'theme-bgm');
    // 手绘底图尚在解码时，已有岸线可循；图片随后覆盖这张简图。
    const shores=catalog.bosses.map(boss=>arenaFor(boss.id));
    const markers=shores.map(shore=>shore.chartMarker);
    // The map keeps its size, since the places on it are marked in units of the design. On a longer screen it lies on
    // the paper of the score, like a scroll on a table.
    backdrop(g,w.asset('score-paper'),'score-paper',0x192e38);
    const route=g.sprite(undefined,g.ui);
    route.touchEnabled=false;
    route.graphics.lineStyle(4,0xb58350,.86).moveTo(markers[0][0],markers[0][1]);
    for(const [x,y] of markers.slice(1))route.graphics.lineTo(x,y);
    installArt(g,g.ui,w.asset('lake-chart'),'lake-chart',480,270,960,540);
    const table=g.sprite(p=>{
      for(const [x,side] of [[0,-1],[960,1]])for(let i=0;i<9;i++)
        p.beginFill(0x050b14,.30*Math.pow(1-i/9,2)).drawRect(side<0?x-(i+1)*4:x+i*4,-200,4,940).endFill();
      p.lineStyle(2,0xbf9f72,.55).moveTo(0,-200).lineTo(0,740).moveTo(960,-200).lineTo(960,740);
    },g.ui);
    table.touchEnabled=false;
    shade(g,16,12,488,188,.94);
    const travel=state.campaignStage==='travel' && !browsingChart;
    const target=state.campaignStage==='travel'?state.defeatedBossIds.length:state.bossIndex;
    const lead=travel?w.text('sailTo',{place:name(shores[target])}):w.text('chartNote',{n:shoreCount(w,shores.length)});
    words(g,w.text('chart'),35,24,travel?21:32,travel?theme.palette.muted:0xffe5b0,true);
    words(g,lead,35,61,22,travel?0xffe5b0:theme.palette.onSurface,travel);
    const portraitFrame=g.sprite(undefined,g.ui);
    const inset=g.sprite(undefined,g.ui);inset.touchEnabled=false;
    const keeper=words(g,'',105,92,22,0xf3bc72,true);
    const shoreNote=words(g,'',105,123,21);
    let portrait:ReturnType<typeof installArt>|undefined;
    function inspect(index:number){
      const shore=shores[index],flood=floodForBoss(shore.bossId);
      if(portrait)g.remove(portrait);
      portrait=installArt(g,portraitFrame,w.asset('portrait-'+shore.bossId),'portrait-'+shore.bossId,60,139,64);
      keeper.text=name(bossFor(shore.bossId));
      const learned=catalog.swordForms.find(form=>form.id===state.learnedForms[index]);
      const clue=shore[w.language==='en'?'noteEn':'noteZh']||name(shore);
      shoreNote.text=wrap(learned?name(learned)+' · '+clue:clue,w.language==='en'?29:14);
      const ink=inset.graphics.clear(),x=462,y=141,r=30;
      ink.lineStyle(2,0x8ca9a5,.88);
      const rx=shore.shape==='rect'?r*shore.halfX/Math.max(shore.halfX,shore.halfZ):r;
      const rz=shore.shape==='rect'?r*shore.halfZ/Math.max(shore.halfX,shore.halfZ):r;
      if(shore.shape==='rect')ink.drawRect(x-rx,y-rz,rx*2,rz*2);
      else ink.drawCircle(x,y,r);
      if(flood.shape==='edge'||flood.shape==='lineX'){
        const offset=flood.shape==='edge'?shore.halfX-flood.width:flood.offset;
        for(const side of [-1,1]){
          const delta=side*rx*offset/shore.halfX,l=shore.shape==='rect'?rz:Math.sqrt(r*r-delta*delta);
          if(shore.shape==='rect')ink.beginFill(0x80d2d1,.28).drawRect(x+(side<0?-rx:delta),y-rz,rx*flood.width/shore.halfX,2*rz).endFill();
          ink.lineStyle(3,0x80d2d1,.9).moveTo(x+delta,y-l).lineTo(x+delta,y+l);
        }
      }else if(flood.shape==='cross'){
        const half=r*flood.width/(2*shore.halfX),end=Math.sqrt(r*r-half*half);
        for(const d of [-half,half]){
          ink.lineStyle(2,0x80d2d1,.9).moveTo(x+d,y-end).lineTo(x+d,y+end);
          ink.moveTo(x-end,y+d).lineTo(x+end,y+d);
        }
      }else if(flood.shape==='ring'){
        for(const radius of [flood.radius-flood.width/2,flood.radius+flood.width/2])
          ink.lineStyle(2,0x80d2d1,.9).drawCircle(x,y,r*radius/shore.halfX);
      }else if(flood.shape==='corners'){
        for(const [cx,cz] of flood.centers)
          ink.lineStyle(2,0x80d2d1,.9).drawCircle(x+r*cx/shore.halfX,y+r*cz/shore.halfZ,r*flood.radius/shore.halfX);
      }
      for(const [px,pz,color] of [[shore.heroX,shore.heroZ,0xf3bc72],[shore.bossX,shore.bossZ,0xe69d86]]){
        ink.beginFill(color).drawCircle(x+px*rx/shore.halfX,y+pz*rz/shore.halfZ,3).endFill();
      }
    }
    inspect(target);
    const pins=g.sprite(undefined,g.ui);pins.touchEnabled=false;
    markers.forEach(([px,py,x,y],n)=>{
      const done=n<state.defeatedBossIds.length,open=n===target,col=done?0xf6c278:open?0x99eeeb:0xa7b9bc;
      pins.graphics.lineStyle(2,col,.9).moveTo(px,py).lineTo(x,y);
      pins.graphics.beginFill(col,1).drawCircle(px,py,done?7:5).endFill();
      if(done)pins.graphics.lineStyle(2,theme.palette.onPrimary).moveTo(px-4,py).lineTo(px-1,py+3).lineTo(px+4,py-3);
      const row=shores[n];
      w.ui.button(name(row),{x,y,width:shoreLabelWidth(w.language==='en'),role:'secondary',size:w.ui.tokens.font.caption},()=>{
        g.sfx.play('tap');
        inspect(n);
      });
    });
    const primary=()=>travel?fightNext(w):go(w,backTo==='chart'?'title':backTo);
    command(g,w,travel?'nextShore':'back',770,467,312,primary,'primary');
    if(travel){
      shade(g,181,446,192,80,.90);
      command(g,w,'returnShore',277,486,190,()=>go(w,'title'),'text');
      command(g,w,'folio',485,486,192,()=>readPage(w,'folio','chart'));
    }
    let age=0,autoAttempted=false;
    tick=dt=>{age+=dt;
      if(w.autoplay&&!autoAttempted&&age>=pageSeconds){autoAttempted=true;primary();}
      else if(g.keys.pressed('enter','pad:a'))primary();
      else if(g.keys.pressed('escape','pad:b'))go(w,travel?'title':backTo);};
  },update});

  function paper(g:Game){
    backdrop(g,w.asset('score-paper'),'score-paper');
  }
  function pageBindings(g:Game){
    const input=watchPageInput(g);
    enter(input.dispose);
    // On a card the keys may take a second line, centred on its own; what stands `below` them moves down for it.
    const labels:{node:string;label:ReturnType<typeof words>;wrapAt?:number;second?:ReturnType<typeof words>;below?:{y:number}}[]=[];
    let last:GuideDevice|undefined;
    return {labels,update(){
      const device=input.read();
      if(last===device)return;
      last=device;
      const buttons=formButtons(device,key=>w.text(key));
      for(const {node,label,wrapAt,second,below} of labels){
        const sequence=buttons.sequence(node),text=wrapAt?wrap(sequence,wrapAt):sequence;
        if(!second||!below){label.text=text;continue;}
        const [first,rest='']=text.split('\n'),line=label.size*1.3;
        label.text=first;second.text=rest;
        second.y=label.y+line;below.y=label.y+line*(rest?2:1)+label.size*.32;
      }
    }};
  }
  w.scenes.register('reward',{label:w.text('folio'),pause:false,setup(g){
    const bindings=pageBindings(g);g.timeScale=1;score(g,'theme-bgm');paper(g);
    if(state.campaignStage!=='reward'){command(g,w,'back',762,458,210,()=>go(w,'title'),'primary');tick=()=>{};return;}
    const choices=formChoices(state);
    const phone=typeof window!=='undefined' && compactLandscape(window.innerWidth,window.innerHeight);
    words(g,w.text('learnOne',{name:name(bossFor(state.bossId))}),40,24,31,0xffdfab,true);
    const rings:ReturnType<typeof shade>[]=[];
    const descriptions:ReturnType<typeof counted>[]=[];
    let selected=-1,finished=false,autoConfirmed=false,age=0;
    const takeButton=command(g,w,'learn',768,463,248,take,'primary');
    function select(i:number){
      if(i!==selected)age=0;
      selected=i;rings.forEach((r,n)=>r.alpha=n===i?1:.26);
      descriptions.forEach((label,n)=>label.color=n===i?0xffdfa1:0xe8f2ee);
      takeButton.text=i>=0&&w.language==='zh'?w.text('learn')+' · '+name(choices[i]):w.text('learn');
      if(i>=0)takeButton.enable();else takeButton.disable(w.text('chooseFoldFirst'));
    }
    choices.forEach((form,i)=>{
      const x=catalog.choicePositions[i].x;
      const fold=g.sprite(undefined,g.ui);fold.x=x;fold.y=88;
      rings.push(g.rect(0,158,262,316,0xf3bc72,fold));
      g.rect(0,158,256,310,0x142a32,fold);
      const stitch=g.sprite(undefined,fold);stitch.touchEnabled=false;
      stitch.graphics.lineStyle(1,0xc6a978,.63).drawRect(-120,12,240,290);
      for(const side of [-1,1])stitch.graphics.lineStyle(2,0xc6a978,.8).moveTo(side*120,38).lineTo(side*101,12);
      if(!g.reducedMotion&&!w.settings.values.calm){
        stitch.alpha=.25;g.tween(stitch).wait(i*.06).to({alpha:1},.18,'quadOut');
      }
      const artSize=phone?96:112,artY=phone?54:65;
      installArt(g,fold,w.asset(form.art),form.art,0,artY,artSize,artSize);
      const label=name(form);
      const buttonY=phone?140:161;
      const choice=w.ui.button(label,{x:0,y:buttonY,width:236,role:'secondary',size:w.ui.tokens.font.caption,layer:fold as unknown as UiSprite},()=>{g.sfx.play('tap');select(i);});
      const top=artY-artSize/2-buttonY;
      choice.sprite.hitArea={x:-118,y:top,width:236,height:w.ui.tokens.height.secondary/2-top};
      const gesture=words(g,'',0,phone?182:206,phone?22:17,0xa5e6e2,true,'center');
      const second=words(g,'',0,phone?182:206,phone?22:17,0xa5e6e2,true,'center');
      fold.addChild(gesture);fold.addChild(second);
      const description=counted(g,wrap(w.language==='en'?form.descEn:form.descZh,w.language==='en'?22:11),
        0,phone?229:236,21,0xe8f2ee,0xffb648,'center');
      descriptions.push(description);
      fold.addChild(description.node);
      bindings.labels.push({node:form.node,label:gesture,wrapAt:w.language==='en'?(phone?20:25):13,second,below:description.node});
    });
    bindings.update();select(-1);
    function take(){
      if(finished || selected<0 || !learnAndSave(w,choices[selected].id))return;
      finished=true;g.sfx.play('learn');
      if(state.outcome==='won'){w.emitEvent('win',w.text('campaignWon',{n:shoreCount(w,state.defeatedBossIds.length)}));go(w,'end');}
      else if(w.autoplay && state.defeatedBossIds.length===1)readPage(w,'folio','chart');
      else go(w,'chart');
    }
    command(g,w,'returnShore',153,463,202,()=>go(w,'title'),'text');
    tick=dt=>{
      bindings.update();
      if(g.keys.pressed('escape','pad:b')){go(w,'title');return;}
      age+=dt;
      for(let i=0;i<choices.length;i++)if(g.keys.pressed(String(i+1)))select(i);
      if(choices.length && g.keys.pressed('left','pad:left'))select(selected<0?choices.length-1:(selected+choices.length-1)%choices.length);
      if(choices.length && g.keys.pressed('right','pad:right'))select((selected+1)%choices.length);
      if(w.autoplay && selected<0){
        select(choices.findIndex(f=>f.id===autoForm(state)));
      }else if(w.autoplay && selected>=0 && !autoConfirmed && age>=pageSeconds){
        autoConfirmed=true;take();
      }
      else if(g.keys.pressed('enter','pad:a')){
        if(takeButton.disabled)w.ui.toast(takeButton.why);else take();
      }};
  },update});

  let returningToResults=false;
  // 每页的格数只约束排版，新的谱页、岸印与署名均可继续翻阅。
  function pageGroups(g:Game,count:number,y:number,perPage=6,credits=false){
    const pageCount=Math.ceil(count/perPage),groups=Array.from({length:pageCount},()=>g.sprite(undefined,g.ui));
    let page=0;
    function turn(to:number){
      page=(to+pageCount)%pageCount;
      groups.forEach((group,i)=>group.visible=i===page);
    }
    if(pageCount>1){
      for(const [id,x,delta] of [['previousPage',credits?700:662,-1],['nextPage',credits?851:817,1]] as const){
        command(g,w,id,x,y,142,()=>turn(page+delta),'text');
      }
      turn(0);
    }
    return {group:(i:number)=>groups[Math.floor(i/perPage)],slot:(i:number)=>i%perPage,
      show:(i:number)=>turn(Math.floor(i/perPage)),shift:(delta:number)=>{if(pageCount>1)turn(page+delta);}};
  }
  w.scenes.register('folio',{label:w.text('folio'),pause:false,setup(g){
    const bindings=pageBindings(g);g.timeScale=1;score(g,'theme-bgm');paper(g);
    shade(g,30,28,890,378,.91);words(g,w.text('folio'),52,42,33,0xffd499,true);
    const learned=state.learnedForms.map(id=>catalog.swordForms.find(f=>f.id===id)!);
    const pages=pageGroups(g,learned.length,61,3);
    if(!learned.length){
      const firstForms=offeredForms(catalog.bosses[0].id,state.seed).map(id=>catalog.swordForms.find(form=>form.id===id)!);
      words(g,w.text('folioNote'),58,142,23);
      words(g,firstForms.map(name).join('  /  '),60,248,21,theme.palette.muted);
    }
    if(learned.length===1){
      const form=learned[0];
      shade(g,78,100,252,252,1,0xa88b5b);
      installArt(g,g.ui,w.asset(form.art),form.art,204,226,246);
      words(g,name(arenaFor(form.bossId)),371,115,21,theme.palette.muted);
      words(g,name(form),368,153,38,0xffd499,true);
      shade(g,371,216,450,2,.7,0xa88b5b);
      bindings.labels.push({node:form.node,label:words(g,'',371,235,24,0xa5e6e2,true)});
      counted(g,wrap(w.language==='en'?form.descEn:form.descZh,w.language==='en'?34:16),371,290,23);
    }else learned.forEach((f,i)=>{
      const slot=pages.slot(i),group=pages.group(i);
      const x=54+slot*288,y=117;
      installArt(g,group,w.asset(f.art),f.art,x+33,y+33,64);
      group.addChild(words(g,wrap(name(f),18),x+76,y+10,21,0xf3bc72,true));
      const label=words(g,'',x,y+91,21,0xa5e6e2,true);
      group.addChild(label);bindings.labels.push({node:f.node,label,wrapAt:w.language==='en'?20:12});
      group.addChild(counted(g,wrap(w.language==='en'?f.descEn:f.descZh,w.language==='en'?23:12),x,y+163,21).node);
    });
    function closeFolio(){
      returningToResults=backTo==='end';
      go(w,backTo);
    }
    command(g,w,'back',790,466,244,closeFolio,'primary');
    bindings.update();
    let age=0;tick=dt=>{bindings.update();age+=dt;
      if(g.keys.pressed('left','pad:left'))pages.shift(-1);
      if(g.keys.pressed('right','pad:right'))pages.shift(1);
      if((w.autoplay&&age>=pageSeconds)||g.keys.pressed('escape','enter','pad:b','pad:a'))closeFolio();};
  },update});

  w.scenes.register('end',{label:w.text('result'),pause:false,setup(g){
    const fromFolio=returningToResults;
    returningToResults=false;
    const listening=new AbortController();
    enter(()=>listening.abort());g.timeScale=1;
    if(state.outcome==='playing'){
      const count=state.defeatedBossIds.length;
      const travel=state.campaignStage==='travel',here=arenaFor(travel?rewardFor(state.bossId).nextBossId:state.bossId);
      score(g,'theme-bgm');
      backdrop(g,w.asset('thawed-hall'),'thawed-hall');
      shade(g,24,33,660,164,.92);
      words(g,w.text('listenShores'),46,49,23,0xf3bc72,true);
      counted(g,w.text('echoes',{n:count}),45,83,39,0xfff3db,0xffc65c);
      const location=travel?w.text('sailTo',{place:name(here)}):name(here)+' · '+name(bossFor(here.bossId));
      const caption=words(g,location,47,145,22);
      shade(g,24,229,912,154,.94);
      const pages=pageGroups(g,catalog.bosses.length,198);
      catalog.bosses.forEach((boss,i)=>{
        const shore=arenaFor(boss.id),group=pages.group(i);
        const x=105+149*pages.slot(i),form=catalog.swordForms.find(f=>f.id===state.learnedForms[i]);
        const restored=state.defeatedBossIds.includes(shore.bossId);
        const image=form?installArt(g,group,w.asset(form.art),form.art,x,285,66):
          installArt(g,group,w.asset('portrait-'+shore.bossId),'portrait-'+shore.bossId,x,285,66);
        image.alpha=restored?1:.38;
        group.addChild(words(g,wrap(name(shore),12),x,321,21,restored?0xffcf83:theme.palette.muted,true,'center'));
        group.addChild(shade(g,x-51,378,102,3,restored?1:.23,0xf3bc72));
      });
      const back=()=>go(w,state.campaignStage==='reward'?'reward':travel?'chart':'arena');
      command(g,w,'continueJourney',760,454,260,back,'primary');
      const listen=returnEchoes(state.defeatedBossIds,(sound,id)=>{
        const index=state.defeatedBossIds.indexOf(id);
        pages.show(index);
        const form=catalog.swordForms.find(f=>f.id===state.learnedForms[index]);
        caption.text=shoreAnswer(id,index+1);
        return playEcho(g,w,sound,form?.echoPitch??1,listening.signal);
      },()=>{caption.text=location;});
      listen(0);
      tick=dt=>{if(g.keys.pressed('enter','pad:a','escape','pad:b'))back();else listen(dt);};
      return;
    }
    if(state.practice){
      const won=state.outcome==='won',art=won?'thawed-hall':'fallen-water';
      score(g,won?'theme-bgm':'fall-bgm');
      backdrop(g,w.asset(art),art);
      shade(g,24,33,562,285,.92);
      words(g,w.text('practice'),51,54,21,0xf3bc72,true);
      words(g,w.text(won?'practiceWon':'practiceLost'),49,105,39,0xfff3db,true);
      words(g,w.text('practiceKept',{n:shoreCount(w,state.learnedForms.length)}),51,189,21);
      const again=()=>{if(beginPractice(state))go(w,'arena');};
      const back=()=>go(w,'title');
      command(g,w,won?'returnShore':'practiceAgain',760,442,260,won?back:again,'primary');
      command(g,w,won?'practiceAgain':'returnShore',143,442,210,won?again:back);
      tick=()=>{
        if(g.keys.pressed('enter','pad:a'))(won?back:again)();
        else if(g.keys.pressed('escape','pad:b'))back();
      };
      return;
    }
    const won=state.outcome==='won';score(g,won?'return-bgm':'fall-bgm');
    const ground=won?'thawed-hall':'fallen-water';
    backdrop(g,w.asset(ground),ground);
    shade(g,24,33,won?474:562,won?185:301,.92);
    words(g,name(arenaFor(state.bossId)),51,54,20,0xf3bc72,true);
    const heading=words(g,w.text(won?'listenShores':'chapterLost'),49,won?93:103,w.language==='en'?34:43,0xfff3db,true);
    const verse=w.text(won?'wonNote':'lostNote',{n:shoreCount(w,state.defeatedBossIds.length)});
    const note=words(g,won?'':verse,51,won?153:172,w.language==='en'?19:22);
    if(!won && state.defeatSource){
      const move=enemyMove(state.defeatSource);
      const why=move?w.text('lostToMove',{name:name(move)}):w.text('lostToWater',{name:name(arenaFor(state.bossId))});
      const tip=move?.family==='grab'?w.text('lossGrab'):!move?w.text('lossWave'):w.text('lostNote').split('\n').at(-1)!;
      note.text=why+'\n'+tip;
    }
    const echoes=w.text('echoes',{n:state.defeatedBossIds.length});
    if(won)shade(g,24,229,912,157,.94);
    const hearing=words(g,echoes,won?45:52,won?237:282,19,theme.palette.muted);
    const pages=pageGroups(g,won?state.learnedForms.length:0,401);
    const seals=won?state.learnedForms.map((id,i)=>{
      const form=catalog.swordForms.find(f=>f.id===id)!;
      const x=105+149*pages.slot(i),group=pages.group(i);
      const bar=shade(g,x-55,381,110,3,.28,0xf3bc72);
      const icon=installArt(g,group,w.asset(form.art),form.art,x,292,52);
      const label=words(g,wrap(name(form),12),x,322,21,0xe4ddd0,true,'center');
      group.addChild(bar);group.addChild(label);icon.alpha=.6;
      return {bar,icon,label,form};
    }):[];
    const home=()=>go(w,'title');
    if(!won){
      command(g,w,'retry',760,454,310,()=>retry(w),'primary');
      command(g,w,'returnShore',142,449,211,home);
      tick=()=>{if(g.keys.pressed('enter','pad:a'))retry(w);};
      return;
    }
    const practice=()=>{if(beginPractice(state))go(w,'arena');};
    const resultChoices=[
      {key:'practice',x:162,width:224,role:'secondary',tap:practice},
      {key:'folio',x:399,width:160,role:'text',tap:()=>readPage(w,'folio','end')},
      {key:'sheathe',x:760,width:260,role:'primary',tap:home}
    ] as const;
    let selectedResult=2,focusLine:ReturnType<typeof shade>|undefined;
    let skip:ReturnType<typeof command>|undefined;
    let ready=false;
    function revealResults(){
      if(ready)return;
      ready=true;
      listening.abort();
      skip?.remove();
      for(const seal of seals){
        seal.bar.alpha=seal.icon.alpha=1;
        seal.label.color=0xffcf83;
      }
      heading.text=w.text('campaignWon',{n:shoreCount(w,state.defeatedBossIds.length)});
      note.text=verse;
      hearing.text=echoes;
      if(!fromFolio)w.say('voice-hero-home');
      const credits=catalog.credits;
      shade(g,510,26,432,194,.92);
      words(g,w.text('endingCredits'),522,32,21,0xf3bc72,true);
      const creditPages=pageGroups(g,credits.length,55,3,true);
      credits.forEach((row,i)=>{
        const y=59+creditPages.slot(i)*53,english=w.language==='en',group=creditPages.group(i);
        group.addChild(words(g,(english?row.roleEn:row.roleZh)||row.role,522,y,21,0xb3c7ca));
        const credited=words(g,(english?row.nameEn:row.nameZh)||row.name,522,y+24,21);
        // A long line is drawn smaller, so that it stays on the panel.
        credited.scaleX=credited.scaleY=Math.min(1,408/credited.width);
        group.addChild(credited);
      });
      for(const choice of resultChoices)
        command(g,w,choice.key,choice.x,454,choice.width,choice.tap,choice.role);
      focusLine=shade(g,0,494,66,3,1,0xffdf9a);
      focusLine.x=resultChoices[selectedResult].x;
      focusLine.visible=false;
    }
    const phrase=returnEchoes(state.defeatedBossIds,(sound,shore)=>{
      const index=state.defeatedBossIds.indexOf(shore),seal=seals[index];
      pages.show(index);
      seal.bar.alpha=seal.icon.alpha=1;seal.label.color=0xffcf83;
      hearing.text=shoreAnswer(shore,index+1);
      return playEcho(g,w,sound,seal.form.echoPitch??1,listening.signal);
    },revealResults);
    if(fromFolio)revealResults();
    else{
      skip=command(g,w,'skipReplies',735,454,390,revealResults,'primary');
      phrase(0);
    }
    let tail=0;
    tick=dt=>{
      const confirm=g.keys.pressed('enter','pad:a');
      if(!ready){
        if(g.keys.pressed('escape','pad:b')){revealResults();return;}
        phrase(dt);
        return;
      }
      tail+=dt;
      const shift=Number(g.keys.pressed('right','pad:right'))-Number(g.keys.pressed('left','pad:left'));
      if(shift && focusLine){
        selectedResult=(selectedResult+shift+resultChoices.length)%resultChoices.length;
        focusLine.x=resultChoices[selectedResult].x;
        focusLine.visible=true;
      }
      if(confirm&&tail>dt)resultChoices[selectedResult].tap();
    };
  },update});
}
