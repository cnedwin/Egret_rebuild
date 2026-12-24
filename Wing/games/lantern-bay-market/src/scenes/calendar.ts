import type { PlayGame, SkinBox, SkinPart, SkinPressState, SkinRow, SkinUi, Sprite, TextRun } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { CalendarReward, CheckInReward, DailyTask, MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import { rewardFrom } from '../feedback.ts';
import { tasksForDay, taskClaimable, signable } from '../rules/calendar.ts';
import type { LedgerActions } from './ledger.ts';
import { counterBehind, pageButton, relabel } from './page.ts';
import { below, fit, overlay, pageLayer, room, skyBar } from './room.ts';
import { cream, ember, face, fitLine, ink, jade, marketUi, opening, sepia, slab, threaded } from './skin.ts';
import { art, label, namedButtonArea } from './widgets.ts';

/** The album in the game's units: how wide it lies, the most it opens upwards, and where its lower edge is. */
const album={width:404,height:688,foot:727};
/** The painted cover is 520 pixels wide. */
const cover=album.width/520;

// A serial represents the printed civil date. A second local conversion can move it to yesterday.
function printedDate(day:number,language:string):string {
  const date=new Date(day*86400000);
  try {
    return new Intl.DateTimeFormat(language==='zh'?'zh-CN':'en-GB',{
      timeZone:'UTC',weekday:'short',day:'numeric',month:'short',year:'numeric',
    }).format(date);
  } catch {
    return date.toISOString().slice(0,10);
  }
}

/** Two stamps side by side. The last of an odd number has the whole width. */
type Leaf=readonly CheckInReward[];

export function buildCalendar(game:PlayGame,wing:WingContext,s:GameState,data:MarketData,
  tabIndex:number,api:LedgerActions) {
  const t=(id:string,vars?:Record<string,string|number>)=>wing.text(id,vars);
  const calm=game.reducedMotion || !!wing.settings.values.calm;
  let tab=tabIndex===1?1:0;
  let tasks=tasksForDay(data,s.day);
  const ui=marketUi(game,wing);
  void ui.load(['calendar-paper','ui-calendar','ui-coin','ui-energy','ui-seal','ui-gift',...data.dailyTasks.map(row=>row.slot)]);

  // The counter stays where it was. It goes out of focus while the album opens over it.
  const page=pageLayer(game);
  const focusCounter=counterBehind(game,wing,page,s,data,ui,calm,index=>api.open('stalls',index));
  const popups=ui.popups({...opening(calm),layer:game.ui});
  const front=pageLayer(game);

  const bar=game.sprite(undefined,front);
  skyBar(game,bar);
  const inked={bold:true,stroke:2.5,strokeColor:0x05161b};
  art(wing,bar,'ui-calendar',28,25,30,31);
  label(game,bar,t('counter.marketLevel',{n:s.marketLevel}),51,25,18,cream,inked);
  art(wing,bar,'ui-coin',244,25,25,25);
  const gold=label(game,bar,String(s.gold),262,25,18,0xffde96,{...inked,retainLastText:true});
  art(wing,bar,'ui-energy',336,25,22,23);
  const energy=label(game,bar,String(s.energy),351,25,18,0xffe5ab,{...inked,retainLastText:true});

  let left=false;
  const book=popups.open({
    bottom:below()-album.foot,centerX:0,
    onClosed:()=>{if(!game.scope.signal.aborted)api.back();},
  });
  const leave=()=>{
    if(left)return;
    left=true;
    focusCounter(0);
    book.close();
  };
  // A tap beside the album closes it by itself. The counter comes back into focus then, too.
  void book.closed.then(()=>{left=true;});
  const sheet=book.body;
  // On a long phone it opens higher, up to the size at which its rows are comfortable to tap.
  fit(game,sheet,()=>{
    const barFoot=room.top-room.drop+66;
    sheet.place({width:album.width,height:Math.min(album.height,album.foot-barFoot)});
  });
  // The painted cover keeps its knots and laces. Only the paper between them grows with the window.
  const paper=ui.picture({in:sheet,x:0,y:0,picture:'calendar-paper',width:520,scale:cover});
  const lay=()=>{paper.place({height:sheet.area.height/cover});};
  sheet.onSize(lay);lay();
  ui.picture({in:sheet,right:32,top:36,width:56,height:56,picture:'ui-calendar'});
  ui.label({in:sheet,left:86,top:37,text:t('openCalendar'),size:wing.language==='zh'?31:25,color:ink,bold:true});
  const date=ui.label({in:sheet,left:87,top:80,text:printedDate(s.day,wing.language),size:15,color:sepia});

  const tabs=ui.tabs<string>({
    in:sheet,left:84,right:22,top:122,height:48,gap:8,align:'stretch',justify:'grow',selected:tab,
    items:[t('dayJobs'),t('sevenStamps')],
    item:(kit,root)=>{
      let look:[SkinPressState,boolean]=['up',false];
      const plank=face(kit,root,(g,w,h)=>{
        const [state,on]=look,down=state==='down';
        slab(g,w,h,20,on?0x3f8574:down?0xdcc394:0xf6e8c8,on?0x1c4f49:down?0xd2b684:0xe2cb9c,on?0xe5bb70:0xb8955f);
      });
      const words=kit.label({in:root,left:4,right:4,centerY:0,align:'center',size:wing.language==='zh'?18:15,color:ink,bold:true,maxLines:1});
      const reader=target(root,()=>turn((root as SkinRow<string>).index));
      return {
        update(name:string){words.set({text:name});reader(name);},
        show(state:SkinPressState,on=false){look=[state,on];plank.again();words.color=on?cream:ink;},
      };
    },
  });
  const pages=ui.pages({in:sheet,left:37,right:20,top:204,bottom:30,selected:tab});

  /** What a reader names and a finger or a key presses in a row: the painted parts of a skin are only its face. */
  function target(root:SkinBox,run:()=>void) {
    const area=namedButtonArea(game,root,0,0,10,10,'-',run);
    const lie=()=>{
      const {width,height}=root.area;
      area.x=width/2;area.y=height/2;
      area.hitArea={x:-width/2,y:-height/2,width,height};
    };
    root.onSize(lie);lie();
    return (words:string)=>{if(area.label.text!==words)area.label.text=words;};
  }

  const reward=(r:CalendarReward)=>[
    r.gold?t('countGold',{n:r.gold}):'',r.energy?t('calEnergy',{n:r.energy}):'',
  ].filter(Boolean).join(' · ');
  /** Coins and energy with their numbers, in a line. */
  function rewards(kit:SkinUi,root:SkinBox,place:object) {
    const line=kit.box({in:root,layout:'row',align:'center',gap:3,...place});
    const parts=(['ui-coin','ui-energy'] as const).map(slot=>[
      kit.picture({in:line,picture:slot,width:19,height:19}),
      kit.label({in:line,size:16,color:ink,bold:true}),
    ] as const);
    return (r:CalendarReward,pale=false)=>line.together(()=>[r.gold,r.energy].forEach((n,i)=>{
      const [icon,count]=parts[i];
      icon.place({visible:!!n,collapse:true,alpha:pale?.55:1});
      count.set({text:'+'+n,visible:!!n,collapse:true,color:pale?sepia:ink});
    }));
  }
  /** A ring for the row that the arrow keys or a pad are on. */
  const ring=(kit:SkinUi,root:SkinBox)=>
    kit.shape({in:root,left:-3,right:-3,top:-3,bottom:-3,loose:true,opacity:0,stroke:3,strokeColor:0x2f8a72,radius:13,visible:false});

  let focus=0,showFocus=false;

  // ---- Today's errands ----
  const errandPage=ui.box({in:pages,width:'100%',height:'100%'});
  const errandArea=ui.scroll({in:errandPage,left:-3,right:-3,top:0,bottom:54,horizontal:false,skin:threaded});
  const errands=ui.list<DailyTask>({
    in:errandArea,items:tasks,selects:false,gap:9,padding:[3,3,3,3],
    item:(kit,root)=>{
      let shown:DailyTask|undefined,state:SkinPressState='up';
      const card=face(kit,root,(g,w,h)=>{
        if(!shown)return;
        const paid=s.claimedTasks.includes(shown.id),ready=taskClaimable(s,shown),down=state==='down';
        const [top,foot,rim]=ready?[0xfff3cf,0xf6cc80,0xc6742a]:paid?[0xe9e0c6,0xd8ccaa,0xb7a57d]:[0xfdf3dc,0xefdcb4,0xc4a67d];
        slab(g,w,h,20,down?foot:top,foot,rim);
        g.beginFill(ready?0xfffaf0:0xe6d4ac,ready?.8:.75).drawRoundRect(11,h/2-31,62,62,14).endFill();
      });
      const icon=kit.picture({in:root,left:17,centerY:0,width:50,height:50});
      const title=kit.label({in:root,left:84,top:'12%',bold:true});
      const detail=kit.label({in:root,left:84,top:'39%',color:sepia});
      const bar=kit.bar({in:root,left:84,right:126,top:'69%',height:10,seconds:.5});
      const pill=kit.box({in:root,right:12,top:'13%',width:92,height:38});
      let pillLook='';
      const pillFace=face(kit,pill,(g,w,h)=>{
        if(pillLook==='ready')slab(g,w,h,19,state==='down'?0xf2a63c:0xffe08a,0xf0902c,0x9c3a17);
        else if(pillLook==='wait')g.lineStyle(1.2,0xb39768).drawRoundRect(1,1,w-2,h-2,18);
      });
      const pillWords=kit.label({in:pill,centerX:0,centerY:0,bold:true});
      const seal=kit.picture({in:root,right:32,top:'9%',width:52,height:52,picture:'ui-seal',rotation:-8,visible:false});
      const pay=rewards(kit,root,{right:14,bottom:'13%'});
      const mark=ring(kit,root);
      const reader=target(root,()=>collect(root as SkinRow<DailyTask>));
      return {
        seal,
        update(row:DailyTask) {
          shown=row;
          root.natural({height:rowHeight()});
          const points=s.taskProgress[row.id]??0,paid=s.claimedTasks.includes(row.id),ready=taskClaimable(s,row);
          const doing=wing.language==='zh'?row.zhDetail:row.enDetail,status=t(paid?'calClaimed':ready?'calClaim':'calInProgress');
          icon.set({picture:row.slot,alpha:paid?.55:1});
          const room=(root.area.width||346)-84-112;
          fitLine(title,row[wing.language],20,room);
          title.color=paid?sepia:ink;
          // How far it has come stands out in the line: teal once it is done, red until then.
          fitLine(detail,[{text:doing+'  '},{text:String(points),color:ready||paid?jade:ember,size:19,bold:true},{text:' / '+row.target}],15,room);
          bar.set({max:row.target,value:points});
          pillLook=paid?'':ready?'ready':'wait';
          fitLine(pillWords,paid?'':status,16,76);
          pillWords.color=ready?0x5b210b:sepia;
          seal.place({visible:paid});
          pay(row,paid);
          reader([row[wing.language],doing,points+' / '+row.target,reward(row),status].join(' · '));
          card.again();pillFace.again();
        },
        show(now:SkinPressState,on=false) {
          state=now;
          mark.place({visible:on});
          pill.place({top:now==='down'?'15%':'13%'});
          card.again();pillFace.again();
        },
      };
    },
  });
  function rowHeight(){return Math.max(98,Math.min(128,Math.floor((errandArea.area.height-6-9*(tasks.length-1))/Math.max(1,tasks.length))));}
  errandArea.onSize(()=>errands.refresh());

  // The strip of stamps also opens the other page, even after today's reward has been collected.
  let dots:SkinBox|undefined;
  const strip=ui.button({
    in:errandPage,left:0,right:0,bottom:0,height:46,sound:false,onTap:()=>turn(1),
    skin:(kit,root)=>{
      let down=false;
      const plank=face(kit,root,(g,w,h)=>slab(g,w,h,20,down?0x174742:0x35796b,0x174742,0xd9a75c));
      dots=kit.box({in:root,right:12,centerY:0,layout:'row',align:'center',gap:5});
      return {
        label:kit.label({in:root,left:15,centerY:0,size:wing.language==='zh'?17:15,color:cream,bold:true}),
        show(state){down=state==='down';plank.again();},
      };
    },
    text:t('sevenStamps'),
  });
  game.onTap(strip,()=>turn(1),{name:t('sevenStamps')});
  function drawDots() {
    if(!dots)return;
    dots.clear();
    const first=Math.floor(Math.min(s.signedDays,data.checkInRewards.length-1)/7)*7;
    for(const row of data.checkInRewards.slice(first,first+7)) {
      const today=row.page===s.signedDays+1&&signable(s,data);
      const dot=ui.box({in:dots,width:26,height:26});
      if(row.page<=s.signedDays)ui.picture({in:dot,width:26,height:26,picture:'ui-seal'});
      else {
        ui.shape({in:dot,width:26,height:26,color:today?0xffd670:0x123f3c,radius:13,stroke:1.4,strokeColor:today?0xfff3cf:0x6fa08f});
        ui.label({in:dot,centerX:0,centerY:0,text:String(row.page),size:14,bold:true,color:today?0x5b210b:0xbcd6c6});
      }
    }
  }

  // ---- The stamp book ----
  const stampPage=ui.box({in:pages,width:'100%',height:'100%'});
  const stampArea=ui.scroll({in:stampPage,left:-3,right:-3,top:0,bottom:50,horizontal:false,skin:threaded});
  const leaves=():Leaf[]=>Array.from({length:Math.ceil(data.checkInRewards.length/2)},(_,i)=>data.checkInRewards.slice(i*2,i*2+2));
  const stamps=ui.list<Leaf>({
    in:stampArea,items:leaves(),selects:false,gap:9,padding:[3,3,3,3],
    item:(kit,root)=>{
      let leaf:Leaf=[],state:SkinPressState='up';
      const pair=kit.box({in:root,width:'100%',height:'100%',layout:'row',align:'stretch',gap:8});
      const cards=[0,1].map(at=>{
        const cell=kit.box({in:pair,width:'100%'});
        const paint=face(kit,cell,(g,w,h)=>{
          const row=leaf[at];
          if(!row)return;
          const paid=row.page<=s.signedDays,today=row.page===s.signedDays+1&&signable(s,data);
          const [top,foot,rim]=today?[0xfff3cf,0xf6c874,0xc6742a]:paid?[0xe2ead2,0xc9d4b4,0x86a184]:[0xfbf0d8,0xeedbb4,0xc4a67d];
          slab(g,w,h,20,top,foot,rim);
          if(today)g.beginRadialGradientFill(w-36,h/2,46,[{offset:0,color:0xfffbe0,alpha:.95},{offset:1,color:0xfffbe0,alpha:0}]).drawCircle(w-36,h/2,Math.min(46,h/2-2)).endFill();
        });
        const name=kit.label({in:cell,left:13,right:60,top:'13%',size:18,color:ink,bold:true,maxLines:1});
        const status=kit.label({in:cell,left:13,top:'42%'});
        const pay=rewards(kit,cell,{left:12,bottom:'11%'});
        const seal=kit.picture({in:cell,right:11,centerY:0,width:46,height:46});
        const mark=ring(kit,cell);
        const reader=target(cell,()=>stampDay((root as SkinRow<Leaf>).index*2+at));
        return {cell,paint,name,status,pay,seal,mark,reader};
      });
      return {
        seals:cards.map(card=>card.seal),
        update(next:Leaf) {
          leaf=next;
          root.natural({height:stampHeight()});
          cards.forEach((card,at)=>{
            const row=next[at];
            card.cell.place({visible:!!row,collapse:true});
            if(!row)return;
            const paid=row.page<=s.signedDays,on=row.page===s.signedDays+1,today=on&&signable(s,data);
            let words=t(paid?'calStamped':today?'calStamp':'calLater');
            if(!today&&on)words='→ '+words;
            if(paid&&row.page===s.signedDays&&s.lastSignedDay===s.day)words+=' · '+new Date(s.day*86400000).toISOString().slice(5,10);
            card.name.text=row[wing.language];
            fitLine(card.status,words,14,next.length>1?100:260);
            card.status.set({color:today?ember:paid?jade:sepia,bold:today});
            card.pay(row);
            card.seal.set({picture:today?'ui-gift':'ui-seal',alpha:paid||today?1:.16,rotation:paid?-8:0});
            card.mark.place({visible:showFocus&&tab===1&&focus===row.page-1});
            card.reader([row[wing.language],reward(row),words].join(' · '));
            card.paint.again();
          });
        },
        show(now:SkinPressState){if(now!==state){state=now;root.alpha=now==='down'?.86:1;}},
      };
    },
  });
  function stampHeight(){return Math.max(80,Math.min(104,Math.floor((stampArea.area.height-6-9*3)/4)));}
  stampArea.onSize(()=>stamps.refresh());
  // Two sentences stand on two lines where one would not hold them.
  const rule=t('calendarRule'),stop=rule.length>43?rule.indexOf('. '):-1;
  ui.label({in:stampPage,left:18,right:18,bottom:4,text:stop>0?rule.slice(0,stop+1)+'\n'+rule.slice(stop+2):rule,
    align:'center',wordWrap:true,maxLines:3,size:14,color:sepia});

  // ---- What the two pages have in common ----
  const claim=pageButton(wing,t(tab?'calStamp':'calClaim'),{layer:front,x:303,y:762,width:250,height:58,role:'primary',size:19},()=>{
    const i=claimIndex();
    if(i>=0)activate(i);
  });
  const back=pageButton(wing,t('backMarket'),{layer:front,x:93,y:762,width:146,role:'secondary',size:16},()=>leave());
  const backRing=game.sprite(g=>g.lineStyle(2.5,0xffd493).drawRoundRect(-77,-30,154,58,26),back.sprite);
  backRing.visible=false;
  const count=()=>tab?data.checkInRewards.length:tasks.length;
  function highlight() {
    errands.selected=showFocus&&tab===0&&focus<tasks.length?focus:-1;
    if(tab===1)stamps.refresh();
    backRing.visible=showFocus&&focus===count();
  }
  function choose(i:number) {
    focus=i;showFocus=true;
    if(i<count()) {
      if(tab)stamps.scrollToItem(Math.floor(i/2),calm?0:.18,'center');
      else errands.scrollToItem(i,calm?0:.18,'center');
    }
    highlight();
  }
  /** Where a part of a row is on the page, for the stamp and the coins. */
  function placeOf(part:SkinPart|undefined) {
    if(!part || part.isDisposed)return undefined;
    const {width,height}=part.area,at=part.localToGlobal(width/2,height/2);
    return page.globalToLocal(at.x,at.y);
  }
  const sealOf=(i:number)=>tab
    ?(stamps.row(Math.floor(i/2))?.parts as {seals?:SkinPart[]}|undefined)?.seals?.[i%2]
    :(errands.row(i)?.parts as {seal?:SkinPart}|undefined)?.seal;
  const refuse=(i:number,why:string)=>{choose(i);game.sfx.play('tap');wing.ui.toast(why);};
  function activate(i:number) {
    if(left || book.closing)return;
    if(tab) {
      const row=data.checkInRewards[i];
      if(!row)return;
      if(!signable(s,data)||s.signedDays+1!==row.page){refuse(i,t(row.page<=s.signedDays?'calStamped':'calendarRule'));return;}
      aim(i);
      api.act({type:'signDay',day:s.day,page:row.page});
    } else {
      const row=tasks[i];
      if(!row)return;
      if(!taskClaimable(s,row)) {
        const doing=wing.language==='zh'?row.zhDetail:row.enDetail;
        refuse(i,s.claimedTasks.includes(row.id)?t('calClaimed'):doing+' · '+(s.taskProgress[row.id]??0)+' / '+row.target);
        return;
      }
      aim(i);
      api.act({type:'claimTask',id:row.id,day:s.day});
    }
  }
  /** The coins leave from the row that was tapped. */
  function aim(i:number) {
    const at=placeOf(sealOf(i));
    if(at)Object.assign(rewardFrom,{x:Math.max(70,Math.min(380,at.x)),y:at.y-20});
  }
  function collect(row:SkinRow<DailyTask>){focus=row.index;activate(row.index);}
  function stampDay(i:number){focus=i;activate(i);}

  function claimIndex() {
    return tab?s.signedDays:tasks.findIndex(row=>taskClaimable(s,row));
  }
  function updateClaim() {
    const next=claimIndex();
    let why='';
    if(tab) {
      if(!signable(s,data))why=t(s.signedDays===data.checkInRewards.length?'calStamped':'calendarRule');
    } else if(next<0) {
      const row=tasks.find(row=>!s.claimedTasks.includes(row.id));
      why=row?(wing.language==='zh'?row.zhDetail:row.enDetail)+' · '+(s.taskProgress[row.id]??0)+' / '+row.target:t('calClaimed');
    }
    if(why)claim.disable(why);else claim.enable();
    relabel(claim,tab?t('calStamp'):t('calClaim')+(next<0?'':' · '+tasks[next][wing.language]),250);
  }
  function turn(to:number) {
    if(to===tab || left)return;
    game.sfx.play('tap');
    tab=to;tabs.selected=to;pages.selected=to;
    focus=tab?Math.min(s.signedDays,data.checkInRewards.length-1):Math.max(0,tasks.findIndex(row=>taskClaimable(s,row)));
    showFocus=false;
    if(tab)stamps.scrollToItem(Math.floor(focus/2),0,'center');
    updateClaim();highlight();
  }
  /** The seal comes down where it stays, with a few sparks. */
  function stamp(at:{x:number;y:number}|undefined,size:number) {
    if(!at || calm)return;
    const layer=overlay(game),mark=art(wing,layer,'ui-seal',at.x,at.y-16,size,size);
    mark.rotation=-22;mark.scaleX=mark.scaleY=2.1;mark.alpha=.25;
    game.tween(mark).to({y:at.y,rotation:-8,scaleX:.88,scaleY:.88,alpha:1},.17,'quadIn')
      .call(()=>sparks(layer,at.x,at.y))
      .to({scaleX:1,scaleY:1},.14,'backOut').wait(.3).to({alpha:0},.12)
      .call(()=>{if(!mark.isDisposed)game.remove(mark);});
  }
  function sparks(layer:Sprite,x:number,y:number) {
    for(let i=0;i<10;i++) {
      const angle=i/10*Math.PI*2+.2,far=34+i%3*9,dot=game.circle(x,y,i%2?2.2:3,i%3?0xffd36a:0xe8623a,layer);
      game.tween(dot).to({x:x+Math.cos(angle)*far,y:y+Math.sin(angle)*far*.8,alpha:0},.38+i%3*.05,'quadOut')
        .call(()=>{if(!dot.isDisposed)game.remove(dot);});
    }
  }

  let shownDay=s.day,progress=tasks.map(row=>s.taskProgress[row.id]??0).join(),claimed=[...s.claimedTasks],signed=s.signedDays;
  focus=tab?Math.min(s.signedDays,data.checkInRewards.length-1):Math.max(0,tasks.findIndex(row=>taskClaimable(s,row)));
  drawDots();updateClaim();highlight();
  if(tab)stamps.scrollToItem(Math.floor(focus/2),0,'center');
  focusCounter(1);

  function update(_dt=0) {
    if(sheet.isDisposed||game.scope.signal.aborted||wing.scenes.current!=='calendar')return;
    if(book.closing&&!left){left=true;focusCounter(0);}
    if(left)return;
    if(gold.text!==String(s.gold))gold.text=String(s.gold);
    if(energy.text!==String(s.energy))energy.text=String(s.energy);
    const newDay=s.day!==shownDay,paid=s.claimedTasks.find(id=>!claimed.includes(id)),newStamp=s.signedDays!==signed;
    const now=tasks.map(row=>s.taskProgress[row.id]??0).join();
    if(newDay||paid||newStamp||now!==progress) {
      if(newDay) {
        tasks=tasksForDay(data,s.day);
        errands.items=tasks;
        date.text=printedDate(s.day,wing.language);
      } else errands.refresh();
      stamps.refresh();drawDots();updateClaim();
      if(!newDay) {
        const at=tab?s.signedDays-1:tasks.findIndex(row=>row.id===paid);
        if((tab?newStamp:!!paid)&&at>=0)stamp(placeOf(sealOf(at)),tab?46:52);
      }
      shownDay=s.day;signed=s.signedDays;claimed=[...s.claimedTasks];
      progress=tasks.map(row=>s.taskProgress[row.id]??0).join();
      focus=Math.min(focus,count());
      highlight();
    }
    const previous=game.keys.pressed('up','pad:up')||(game.keys.pressed('tab')&&game.keys.down('shift'));
    if(previous||game.keys.pressed('down','tab','pad:down')) {
      const total=count()+1;
      choose((focus+(previous?-1:1)+total)%total);
    } else if(game.keys.pressed('enter','space','pad:a')) {
      if(focus===count())leave();
      else {choose(focus);activate(focus);}
    }
  }
  return Object.assign((_direction:number)=>turn(1-tab),{update,close:leave});
}
