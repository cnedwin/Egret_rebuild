import { lampwright } from './lampwright.ts';
import { actorArt } from '../actorArt.ts';
import type {PlayGame,Sprite} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {data} from '../data.ts';
import {state} from '../state.ts';
import {outfit} from '../session.ts';
import {sfx} from '../audio.ts';
import {art,button,cream,gold,ink,mist,night,rule,type} from './paper.ts';

function lines(value:string,limit:number):string[] {
  const english=/[a-z]/i.test(value);
  const parts=english?value.split(' '):(value.match(/\d+(?:\.\d+)?%?|[^\d]/gu)??[]);
  const result:string[]=[];
  let line='';
  for(const part of parts){
    const joined=line+(english && line?' ':'')+part;
    const punctuation=/^[。，、；！？%]$/u.test(part);
    if(line && joined.length>limit && !punctuation){
      result.push(line.trim());line=part.trimStart();
    }else line=joined;
  }
  if(line)result.push(line);
  return result;
}

export function harborOffice(g:PlayGame,w:WingContext,kind:'character'|'map',
  back:()=>void,other:()=>void,sail:()=>void) {
  const roster=kind==='character', lang=w.language, zh=lang==='zh';
  const tr=(key:string,args:Record<string,string|number>={})=>w.text('camp.'+key,args);
  const pageSize=roster?3:2;
  const rows=roster?data.characters:data.maps;
  const owns=(id:string)=>(roster?state.career.unlockedCharacters:state.career.unlockedMaps).includes(id);
  const assigned=()=>roster?state.career.selectedCharacter:state.career.selectedMap;
  let selected=Math.max(0,rows.findIndex(r=>r.id===assigned())),focus=selected,age=0,lastChange=-1;
  let preview: ReturnType<typeof lampwright> | undefined;
  let demoTime=0, cenIndex=-1;
  let stand: Sprite | undefined;
  const jobs:Promise<unknown>[]=[art(g,w,'camp-shed',480,270,960,540,g.sprite())];
  g.sprite(b=>b.beginFill(night,.88).drawRect(0,0,960,80).drawRect(0,448,960,92).endFill(),g.ui);
  type(g,roster?tr('roster'):w.text('map'),28,43,36,cream,true);
  jobs.push(art(g,w,'coin-port',706,40,38,38,g.ui));
  type(g,tr('wallet'),734,24,18,mist);
  const funds=type(g,'',734,53,25,gold,true);
  const panels:Sprite[]=[],details:Sprite[]=[],actors:Sprite[]=[];
  const labels:ReturnType<typeof type>[]=[];
  if(roster){
    data.characters.forEach((r,i)=>{
      const card=g.sprite(undefined,g.ui);
      card.x=28+(i%pageSize)*306;card.y=94;panels.push(card);
      const weapon=data.weapons.find(a=>a.id===r.starter)!;
      g.sprite(p=>p.lineStyle(1,gold,.35).drawCircle(145,83,62).endFill(),card);
      const actor=actorArt(w,r.slot,{x:145,y:80,width:125,height:145,layer:card,label:r[lang],role:'character'});
      if(r.id==='cen') {
        stand=g.sprite(undefined,card);cenIndex=i;
        stand.x=145;stand.y=101;
        stand.scaleX=stand.scaleY=2.42;
        preview=lampwright(g,w,stand,actor);
        jobs.push(preview.ready);
      }
      actors.push(actor);
      type(g,r[lang],21,158,27,cream,true,card);
      type(g,zh?r.roleZh:r.roleEn,21,184,18,gold,false,card);
      rule(g,20,197,248,card);
      jobs.push(art(g,w,weapon.slot,37,227,32,32,card));
      type(g,weapon[lang],64,227,18,cream,true,card);
      lines(zh?r.talentZh:r.talentEn,zh?12:25).forEach((line,j)=>type(g,line,21,256+j*22,18,mist,false,card));
      labels.push(type(g,'',21,322,18,gold,true,card));
      g.onTap(card,()=>select(i),{name:r[lang]});
    });
  }else{
    const left=g.sprite(b=>b.lineStyle(1,0x687269).beginFill(ink,.94).drawRect(26,96,306,337).endFill(),g.ui);
    data.maps.forEach((r,i)=>{
      const tab=g.sprite(undefined,left);tab.x=41;tab.y=103+82*(i%pageSize);panels.push(tab);
      type(g,r[lang],15,23,21,cream,true,tab);
      labels.push(type(g,'',15,48,18,gold,false,tab));
      g.onTap(tab,()=>select(i),{name:r[lang]});
      const sheet=g.sprite(undefined,g.ui);details.push(sheet);
      sheet.graphics.beginFill(0xdac89f).lineStyle(1,gold).drawRect(350,95,578,340).endFill();
      const print=g.sprite(undefined,sheet);
      jobs.push(art(g,w,r.chart,639,220,560,232,print));
      const points=data.allLandmarks.filter(p=>p.map===r.id);
      points.forEach((p,j)=>{
        const x=359+p.chartPin[0]/950*560,y=104+p.chartPin[1]/540*232;
        const circle=g.sprite(gr=>gr.beginFill(ink,.96).lineStyle(1.5,gold).drawCircle(0,0,12).endFill(),sheet);
        circle.x=x;circle.y=y;type(g,String(j+1),0,0,18,cream,true,circle,'center');
        const col=j%2,row=Math.floor(j/2);
        type(g,(j+1)+'  '+p[lang],366+col*278,354+row*31,17,ink,false,sheet);
      });
      lines(zh?r.routeZh:r.routeEn,zh?12:25).forEach((t,j)=>type(g,t,49,286+22*j,18,cream,false,sheet));
      lines(w.text('chartGoal'),zh?12:25).forEach((t,j)=>type(g,t,49,372+20*j,18,mist,false,sheet));
    });
  }
  const confirm=button(g,w,tr('select'),780,485,290,commit,true);
  const footer=[confirm,button(g,w,w.text('camp'),100,487,144,back),
    button(g,w,roster?w.text('map'):tr('openRoster'),276,487,168,other),
    button(g,w,w.text('start'),477,487,192,sail)];

  if(rows.length>pageSize)button(g,w,tr('nextPage'),500,44,136,
    ()=>select((Math.floor(selected/pageSize)*pageSize+pageSize)%rows.length));
  function refresh(){
    const row=rows[selected],active=assigned(),owned=owns(row.id);
    rows.forEach((r,i)=>{
      panels[i].visible=Math.floor(i/pageSize)===Math.floor(selected/pageSize);
      const chosen=i===selected;
      const p=panels[i].graphics.clear().beginFill(chosen?0x263b3c:ink,.95)
        .lineStyle(chosen?2:1,chosen?gold:0x62746d)
        .drawRect(0,0,roster?291:276,roster?336:76).endFill();
      if(chosen)p.beginFill(gold).drawRect(0,0,4,roster?336:76).endFill();
      if(actors[i])actors[i].alpha=owns(r.id)?1:.74;
      if(details[i])details[i].visible=chosen;
      labels[i].text=r.id===active?tr('assigned'):owns(r.id)?tr('available'):r.price+' '+tr('goldUnit');
    });
    funds.text=String(state.career.coins);
    confirm.control.text=owned?(row.id===active?tr('assigned'):tr('select')):
      tr(roster?'hire':'unlockChart')+' · '+row.price;
    if(owned && active===row.id)confirm.control.disable(tr('assigned'));
    else if(!owned && row.price>state.career.coins)confirm.control.disable(tr('short',{n:row.price-state.career.coins}));
    else confirm.control.enable();
    footer.forEach((item,i)=>item.mark.visible=focus===rows.length+i);
  }
  function select(i:number){
    if(i<0 || i>=rows.length)return;
    if(selected!==i)sfx(g,'focus');
    selected=focus=i;refresh();
    if(roster && rows[i].id==='cen'){demoTime=2.3;preview?.strike();}
  }
  function commit(){
    const row=rows[selected],owned=owns(row.id);
    if(age-lastChange<.28)return false;
    if(owned && row.id===assigned()){w.ui.toast(tr('assigned'));return false;}
    if(!owned && row.price>state.career.coins){sfx(g,'deny');w.ui.toast(tr('short',{n:row.price-state.career.coins}));return false;}
    if(!outfit(w,kind,row.id,owned?'select':'unlock')){sfx(g,'deny');refresh();w.ui.toast(w.text('saveFailed'));return false;}
    lastChange=age;sfx(g,owned?'confirm':'unlock');
    if(actors[selected])w.act(actors[selected],'cheer');
    if(roster && rows[selected]?.id==='cen')preview?.strike();
    refresh();return true;
  }
  function update(dt:number){
    age+=dt;
    // Default to the keeper portrait. Select Cen for a brief in-game motion preview.
    if(preview){
      demoTime=Math.max(0,demoTime-dt);
      const demo=demoTime>0 && rows[selected].id==='cen' && !g.reducedMotion;
      preview.draw(age,dt,age*29,demo ? .65 : 0,false);
      if(preview.active) {
        stand!.visible=demo;
        actors[cenIndex].visible=!demo;
      }
    }
    const k=g.keys;
    if(k.pressed('pad:b')){back();return;}
    let next=focus;
    if(k.pressed('tab','right','d','pad:right'))next=(focus+1)%(rows.length+footer.length);
    else if(k.pressed('left','a','pad:left'))next=(focus+rows.length+footer.length-1)%(rows.length+footer.length);
    else if(k.pressed('down','s','pad:down'))next=!roster && focus===0?1:rows.length;
    else if(k.pressed('up','w','pad:up'))next=!roster && focus===1?0:selected;
    if(next!==focus){focus=next;if(next<rows.length)select(next);else refresh();}
    if(k.pressed('enter','space','pad:a')){
      if(focus<rows.length){focus=rows.length;refresh();}
      else footer[focus-rows.length].activate();
    }
  }
  refresh();
  return {ready:Promise.all(jobs),select,commit,update};
}
