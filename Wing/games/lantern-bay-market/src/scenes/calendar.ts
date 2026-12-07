import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { CalendarReward, MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import { tasksForDay, taskClaimable, signable } from '../rules/calendar.ts';
import type { LedgerActions } from './ledger.ts';
import { art, box, buttonArea, label } from './widgets.ts';
import { buildStreet } from './street.ts';

const ink=0x392d26, sepia=0x725740, red=0x96432e, jade=0x355a4d;
const paper=0xf3e4c5, edge=0xc4a67d, cream=0xffebca;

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

export function buildCalendar(game:PlayGame,wing:WingContext,s:GameState,data:MarketData,
  tabIndex:number,api:LedgerActions) {
  const tab=tabIndex===1?1:0;
  let tasks=tasksForDay(data,s.day);
  const t=(id:string,vars?:Record<string,string|number>)=>wing.text(id,vars);
  const say=(layer:Sprite,words:string,x:number,y:number,size:number,color=ink,
    align:'left'|'center'|'right'='left',bold=false,maxWidth=400)=>{
    const line=label(game,layer,words,x,y,size,color,{align,bold,fontFamily:'Microsoft YaHei'});
    line.scaleX=Math.min(1,maxWidth/Math.max(1,line.width));
    return line;
  };
  const ui=game.ui;
  game.rect(225,400,450,800,0x263733);
  const street=buildStreet(game,wing,ui,s,data,(_stall,i)=>api.open('stalls',i));
  box(game,ui,225,24,452,50,1,0x293a36);
  art(wing,ui,'ui-calendar',28,25,30,31);
  say(ui,t('counter.marketLevel',{n:s.marketLevel}),51,25,18,cream,'left',true,147);
  art(wing,ui,'ui-coin',245,25,23,23);
  const gold=say(ui,String(s.gold),262,25,17,0xffde96,'left',true);
  art(wing,ui,'ui-energy',337,25,22,23);
  const energy=say(ui,String(s.energy),351,25,17,0xffe5ab,'left',true);

  const sheet=game.sprite(undefined,ui);
  box(game,sheet,228,453,399,555,11,0x172b29);
  box(game,sheet,225,450,399,555,11,paper);
  art(wing,sheet,'calendar-paper',225,450,397,555);
  box(game,sheet,225,175,393,6,2,red);
  for(let x=43;x<=410;x+=15)game.circle(x,728,2.3,0x263733,sheet);
  art(wing,sheet,'ui-calendar',77,215,48,48);
  say(sheet,t('openCalendar'),112,207,28,ink,'left',true,282);
  const date=say(sheet,printedDate(s.day,wing.language),113,237,15,sepia);
  const tabNames=[t('dayJobs'),t('sevenStamps')];
  const changeTab=()=>api.open('calendar',1-tab);
  tabNames.forEach((title,i)=>{
    const active=i===tab,x=i===0?137:313;
    box(game,sheet,x,279,172,44,7,active?jade:0xe4d1ac,active?0x627b62:edge);
    say(sheet,title,x,279,wing.language==='en'?15:18,active?cream:ink,'center',true,158);
    if(!active)buttonArea(game,sheet,x,279,172,47,title,changeTab);
  });
  wing.ui.button(t('backMarket'),{x:91,y:761,width:145,role:'secondary',size:16},api.back);
  const claim=wing.ui.button(t(tab?'calStamp':'calClaim'),{x:303,y:753,width:247,role:'primary',size:18},()=>{
    const i=claimIndex();
    cards[i]?.activate();
  });
  const backRing=game.sprite(g=>g.lineStyle(2.5,0xffd493).drawRoundRect(18,734,146,53,11),ui);
  backRing.visible=false;
  const pageSize=tab?7:3;
  let page=tab?Math.floor(Math.min(s.signedDays,data.checkInRewards.length-1)/pageSize):0;
  let content:Sprite;
  let cards:{ring:Sprite;activate:()=>void}[]=[];
  let focus=0,showFocus=false;
  const highlight=()=>{
    cards.forEach((c,i)=>c.ring.visible=showFocus&&focus===i);
    backRing.visible=showFocus&&focus===cards.length;
  };
  const choose=(i:number)=>{focus=i;showFocus=true;highlight();};
  function inspect(i:number) {
    choose(i);
    game.sfx.play('tap');
    const ring=cards[i].ring;
    if(!game.reducedMotion){ring.alpha=.3;game.tween(ring).to({alpha:1},.2,'quadOut');}
  }
  function cardTarget(i:number,x:number,y:number,w:number,h:number,words:string,activate:()=>void) {
    const ring=game.sprite(g=>g.lineStyle(2.5,jade).drawRoundRect(x-w/2,y-h/2,w,h,9),content);
    cards.push({ring,activate});
    buttonArea(game,content,x,y,w,h,words,()=>{choose(i);activate();});
  }
  const rewardText=(r:CalendarReward)=>[
    r.gold?t('countGold',{n:r.gold}):'',r.energy?t('calEnergy',{n:r.energy}):'',
  ].filter(Boolean).join(' · ');
  function drawReward(x:number,y:number,r:CalendarReward) {
    for(const [slot,n] of [['ui-coin',r.gold],['ui-energy',r.energy]] as const) {
      if(!n)continue;
      art(wing,content,slot,x+9,y,18,18);
      say(content,'+'+n,x+21,y,15,ink,'left',true);
      x+=n>=100?65:58;
    }
  }
  function stamp(x:number,y:number) {
    const mark=art(wing,sheet,'ui-seal',x,y,37,37);
    if(game.reducedMotion){mark.alpha=.82;}
    else {
      mark.y-=13;mark.rotation=-16;mark.scaleX=mark.scaleY=1.35;
      game.tween(mark).to({y,rotation:-6,scaleX:.91,scaleY:.91},.16,'quadIn')
        .to({scaleX:1,scaleY:1},.12,'quadOut');
      game.burst(x,y,{color:0xd49554,count:8,life:.34,size:2,speed:24});
    }
    game.tween(mark).wait(.65).to({alpha:0},.2,'quadOut').call(()=>{if(!mark.isDisposed)game.remove(mark);});
  }

  function errands(day:number) {
    for(const [i,row] of tasks.slice(page*pageSize,(page+1)*pageSize).entries()){
      const y=371+i*116,points=s.taskProgress[row.id]??0;
      const paid=s.claimedTasks.includes(row.id),ready=taskClaimable(s,row);
      const status=t(paid?'calClaimed':ready?'calClaim':'calInProgress');
      const title=row[wing.language],detail=wing.language==='zh'?row.zhDetail:row.enDetail;
      box(game,content,225,y,354,102,8,paid?0xe8ddc6:0xf8ecd3,edge);
      box(game,content,80,y-11,43,46,8,ready?0xf5dab0:0xe8d6b4);
      const icon=paid?'ui-seal':ready?'ui-gift':
        row.slot;
      art(wing,content,icon,80,y-10,38,38);
      say(content,title,113,y-24,20,ink,'left',true,169);
      say(content,detail,113,y+1,13,sepia,'left',false,169);
      box(game,content,348,y-15,89,37,7,ready?red:paid?0xd3d9bd:0xe6d7bb);
      say(content,status,348,y-15,14,ready?cream:paid?jade:sepia,'center',true,81);
      const start=62,length=96;
      box(game,content,start+length/2,y+30,length,6,3,0xcfbf9f);
      const filled=Math.min(1,points/row.target)*length;
      if(filled>0)box(game,content,start+filled/2,y+30,filled,6,3,jade);
      const score=points+' / '+row.target;
      say(content,score,167,y+30,14,jade,'left',true,63);
      drawReward(271,y+30,row);
      const words=[title,detail,score,rewardText(row),status].join(' · ');
      cardTarget(i,225,y,354,102,words,()=>{
        if(!taskClaimable(s,row)||s.day!==day){inspect(i);wing.ui.toast(paid?status:detail+' · '+score);return;}
        api.act({type:'claimTask',id:row.id,day});
      });
    }
    // The stamp strip also opens the book, even after today's reward has been collected.
    if(tasks.length>pageSize)return;
    say(content,t('sevenStamps'),61,686,15,sepia,'left',true,145);
    for(const [i,row] of data.checkInRewards.slice(Math.floor(Math.min(s.signedDays,data.checkInRewards.length-1)/7)*7).slice(0,7).entries()){
      const x=231+25*i;
      game.circle(x,686,10,0xdfceaf,content);
      if(row.page<=s.signedDays)art(wing,content,'ui-seal',x,686,20,20);
      else say(content,String(row.page),x,686,12,sepia,'center');
    }
    if(tasks.length<=pageSize)buttonArea(game,content,225,686,350,52,t('sevenStamps'),changeTab);
  }

  function stamps(day:number) {
    for(const [i,row] of data.checkInRewards.slice(page*pageSize,(page+1)*pageSize).entries()) {
      const last=i%2===0 && (i===pageSize-1 || row.page===data.checkInRewards.length),w=last?354:172,h=78;
      const x=last?225:i%2?316:134,y=358+Math.floor(i/2)*86;
      const left=x-w/2,right=x+w/2;
      const paid=row.page<=s.signedDays,next=row.page===s.signedDays+1,ready=next&&signable(s,data);
      let stateText=t(paid?'calStamped':ready?'calStamp':'calLater');
      if(!ready&&next)stateText='→ '+stateText;
      if(paid&&row.page===s.signedDays&&s.lastSignedDay===day)
        stateText+=' · '+new Date(day*86400000).toISOString().slice(5,10);
      box(game,content,x,y,w,h,8,ready?0xf7dbad:paid?0xe4ddc5:0xf3e6cc,ready?red:edge);
      say(content,row[wing.language],left+11,y-22,17,ink,'left',true,w-56);
      say(content,stateText,left+11,y,13,ready?red:paid?jade:sepia,'left',ready,w-57);
      drawReward(left+10,y+23,row);
      const sealX=right-(ready?24:22);
      if(ready) {
        art(wing,content,'ui-gift',sealX,y-11,33,33);
        art(wing,content,'ui-seal',sealX,y+18,22,22).alpha=.36;
      } else {
        const seal=art(wing,content,'ui-seal',sealX,y-7,32,32);
        seal.alpha=paid?1:.18;seal.rotation=paid?-8:0;
      }
      const words=[row[wing.language],rewardText(row),stateText].join(' · ');
      cardTarget(i,x,y,w,h,words,()=>{
        if(s.day!==day||!signable(s,data)||s.signedDays+1!==row.page){inspect(i);wing.ui.toast(paid?t('calStamped'):t('calendarRule'));return;}
        api.act({type:'signDay',day,page:row.page});
      });
    }
    if(data.checkInRewards.length>pageSize)return;
    const hint=t('calendarRule');
    // Give the translated rule two lines on a narrow receipt.
    const cut=hint.length>43?hint.lastIndexOf(' ',Math.ceil(hint.length/2)+5):-1;
    const lines=cut>=0?[hint.slice(0,cut),hint.slice(cut+1)]:[hint];
    lines.forEach((line,i)=>say(content,line,225,682+i*19,14,sepia,'center',false,350));
  }

  let shownDay=s.day,lastProgress:number[]=[],claimed=[...s.claimedTasks],signed=s.signedDays;
  function claimIndex() {
    if(tab)return s.signedDays-page*pageSize;
    const entries=tasks.slice(page*pageSize,(page+1)*pageSize);
    return entries.findIndex(row=>taskClaimable(s,row));
  }
  function updateClaim() {
    const next=claimIndex();
    let why='';
    if(tab && (!signable(s,data)||next<0||next>=cards.length))
      why=s.signedDays===data.checkInRewards.length?t('calStamped'):t('calendarRule');
    if(!tab && next<0){
      const row=tasks.slice(page*pageSize,(page+1)*pageSize).find(row=>!s.claimedTasks.includes(row.id));
      why=row?(wing.language==='zh'?row.zhDetail:row.enDetail)+' · '+(s.taskProgress[row.id]??0)+' / '+row.target:t('calClaimed');
    }
    if(why)claim.disable(why);else claim.enable();
    if(!tab)claim.text=next<0?t('calClaim'):t('calClaim')+' · '+tasks[page*pageSize+next][wing.language];
  }
  function drawPage() {
    if(content&&!content.isDisposed)game.remove(content);
    content=game.sprite(undefined,sheet);cards=[];
    const pages=Math.ceil((tab?data.checkInRewards.length:tasks.length)/pageSize);
    page=Math.min(page,pages-1);
    if(tab===1)stamps(s.day);else errands(s.day);
    if(pages>1){
      const words=t('calendarTurn',{page:page+1,total:pages});
      say(content,words,225,690,16,jade,'center',true);
      cardTarget(cards.length,225,690,350,52,words,()=>{
        page=(page+1)%pages;focus=0;drawPage();
      });
    }
    focus=Math.min(focus,cards.length);
    updateClaim();highlight();lastProgress=tasks.map(t=>s.taskProgress[t.id]??0);
  }
  focus=tab?Math.min(s.signedDays,data.checkInRewards.length-1)%pageSize:
    Math.max(0,tasks.findIndex(t=>taskClaimable(s,t)));
  drawPage();
  if(!game.reducedMotion){sheet.y=7;game.tween(sheet).to({y:0},.18,'quadOut');}
  function update(dt=0) {
    if(sheet.isDisposed||game.scope.signal.aborted||wing.scenes.current!=='calendar')return;
    street(dt);
    if(gold.text!==String(s.gold))gold.text=String(s.gold);
    if(energy.text!==String(s.energy))energy.text=String(s.energy);
    const newDay=s.day!==shownDay,taskChange=s.claimedTasks.length!==claimed.length,newStamp=s.signedDays!==signed;
    if(newDay||taskChange||newStamp||(!tab&&tasks.some((t,i)=>(s.taskProgress[t.id]??0)!==lastProgress[i]))){
      if(newDay)tasks=tasksForDay(data,s.day);
      drawPage();
      if(newDay)date.text=printedDate(s.day,wing.language);
      else if(tab&&newStamp) {
        const i=(s.signedDays-1)%pageSize;
        stamp((s.signedDays===data.checkInRewards.length||i===pageSize-1)?379:i%2?379:197,358+Math.floor(i/2)*86-7);
      } else if(!tab&&taskChange) {
        const i=tasks.findIndex(t=>s.claimedTasks.includes(t.id)&&!claimed.includes(t.id));
        if(i>=0&&Math.floor(i/pageSize)===page)stamp(80,361+(i%pageSize)*116);
      }
      shownDay=s.day;signed=s.signedDays;claimed=[...s.claimedTasks];
    }
    const previous=game.keys.pressed('up','pad:up')||(game.keys.pressed('tab')&&game.keys.down('shift'));
    if(previous||game.keys.pressed('down','tab','pad:down')) {
      const total=cards.length+1;
      choose((focus+(previous?-1:1)+total)%total);
    } else if(game.keys.pressed('enter','space','pad:a')){
      if(focus===cards.length)api.back();
      else {choose(focus);cards[focus].activate();}
    }
  }
  return Object.assign((_direction:number)=>changeTab(),{update});
}
