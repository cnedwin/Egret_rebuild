import { lampwright } from './lampwright.ts';
import { actorArt } from '../actorArt.ts';
import type {PlayGame,Sprite} from '@egret/2d';
import type {WingContext} from '@egret/wing/runtime';
import {data} from '../data.ts';
import {state} from '../state.ts';
import {outfit} from '../session.ts';
import {sfx} from '../audio.ts';
import {marked} from './harborUi.ts';
import {art,button,cream,gold,ink,mist,reading,rule,type} from './paper.ts';
import {bodyLayer,coverArt,edgeLayer,pageShade} from './view.ts';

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
  const jobs:Promise<unknown>[]=[coverArt(g,w,'camp-shed')];
  pageShade(g,w);
  const west=edgeLayer(g,w,-1,-1),east=edgeLayer(g,w,1,-1),footWest=edgeLayer(g,w,-1,1),footEast=edgeLayer(g,w,1,1),body=bodyLayer(g,w);
  type(g,roster?tr('roster'):w.text('map'),32,43,36,cream,true,west,'left',4);
  jobs.push(art(g,w,'coin-port',742,41,44,44,east));
  type(g,tr('wallet'),774,24,17,mist,false,east,'left',3);
  const funds=reading(g,'',774,54,east);
  const panels:Sprite[]=[],details:Sprite[]=[],actors:Sprite[]=[];
  const labels:ReturnType<typeof type>[]=[];
  // A lamp stands behind the keeper who is chosen: one gradient, so its edge is as soft on a phone as on a desk.
  const lamp=(node:Sprite,x:number,y:number,r:number)=>{
    const light=g.sprite(p=>p.beginRadialGradientFill(x,y,r,[{offset:0,color:0xffb14d,alpha:.7},{offset:.45,color:0xffb14d,alpha:.26},
      {offset:1,color:0xffb14d,alpha:0}]).drawCircle(x,y,r).endFill(),node);
    light.blendMode='add';
    lamps.push(light);
  };
  const lamps:Sprite[]=[];
  if(roster){
    data.characters.forEach((r,i)=>{
      const card=g.sprite(undefined,body);
      card.x=28+(i%pageSize)*306;card.y=98;panels.push(card);
      const weapon=data.weapons.find(a=>a.id===r.starter)!;
      lamp(card,145,80,112);
      g.sprite(p=>p.lineStyle(1.2,gold,.4).drawCircle(145,83,62).endFill(),card);
      // Nothing stands in for the keeper while the picture loads: a plain block would flash on a slow phone.
      const actor=actorArt(w,r.slot,{x:145,y:80,width:125,height:145,layer:card,label:r[lang],role:'character',fallbackDraw:()=>{}});
      if(r.id==='cen') {
        stand=g.sprite(undefined,card);cenIndex=i;
        stand.x=145;stand.y=101;
        stand.scaleX=stand.scaleY=2.42;
        preview=lampwright(g,w,stand,actor);
        jobs.push(preview.ready);
      }
      actors.push(actor);
      const name=type(g,r[lang],21,158,30,cream,true,card,'left',4);
      const role=type(g,zh?r.roleZh:r.roleEn,270,160,18,gold,false,card,'right',3);
      // A long name gives way to the calling beside it.
      name.scaleX=name.scaleY=Math.min(1,(237-role.width)/Math.max(1,name.width));
      rule(g,20,183,250,card);
      jobs.push(art(g,w,weapon.slot,40,212,40,40,card));
      type(g,weapon[lang],70,212,20,cream,true,card);
      marked(g,w,card,zh?r.talentZh:r.talentEn,21,264,250,{align:'left',size:17,height:62,figure:24});
      labels.push(type(g,'',21,317,20,gold,true,card,'left',3));
      g.onTap(card,()=>select(i),{name:r[lang]});
    });
  }else{
    const left=g.sprite(b=>b.lineStyle(1.4,gold,.6).beginFill(ink,.94).drawRoundRect(26,98,306,337,14).endFill(),body);
    data.maps.forEach((r,i)=>{
      const tab=g.sprite(undefined,left);tab.x=41;tab.y=112+82*(i%pageSize);panels.push(tab);
      type(g,r[lang],15,23,21,cream,true,tab);
      labels.push(type(g,'',15,48,18,gold,false,tab));
      g.onTap(tab,()=>select(i),{name:r[lang]});
      const sheet=g.sprite(undefined,body);details.push(sheet);
      sheet.graphics.beginLinearGradientFill(0,98,0,435,[{offset:0,color:0xe9d9b0},{offset:1,color:0xcdb887}])
        .lineStyle(1.6,gold).drawRoundRect(350,98,578,337,8).endFill();
      const print=g.sprite(undefined,sheet);
      jobs.push(art(g,w,r.chart,639,223,560,232,print));
      const points=data.allLandmarks.filter(p=>p.map===r.id);
      points.forEach((p,j)=>{
        const x=359+p.chartPin[0]/950*560,y=107+p.chartPin[1]/540*232;
        const circle=g.sprite(gr=>gr.beginFill(ink,.96).lineStyle(1.5,gold).drawCircle(0,0,12).endFill(),sheet);
        circle.x=x;circle.y=y;type(g,String(j+1),0,0,18,cream,true,circle,'center');
        const col=j%2,row=Math.floor(j/2);
        type(g,(j+1)+'  '+p[lang],366+col*278,358+row*30,18,ink,true,sheet);
      });
      marked(g,w,sheet,zh?r.routeZh:r.routeEn,49,316,262,{align:'left',size:18,color:cream,height:76});
      marked(g,w,sheet,w.text('chartGoal'),49,391,262,{align:'left',size:17,height:70});
    });
  }
  const confirm=button(g,w,tr('select'),780,485,290,commit,true,footEast);
  const footer=[confirm,button(g,w,w.text('camp'),100,487,144,back,false,footWest),
    button(g,w,roster?w.text('map'):tr('openRoster'),276,487,168,other,false,footWest),
    button(g,w,w.text('start'),477,487,192,sail,false,footWest)];

  if(rows.length>pageSize)button(g,w,tr('nextPage'),500,44,136,
    ()=>select((Math.floor(selected/pageSize)*pageSize+pageSize)%rows.length));
  function refresh(){
    const row=rows[selected],active=assigned(),owned=owns(row.id);
    rows.forEach((r,i)=>{
      panels[i].visible=Math.floor(i/pageSize)===Math.floor(selected/pageSize);
      const chosen=i===selected;
      const wide=roster?291:276,high=roster?337:76;
      panels[i].graphics.clear().beginLinearGradientFill(0,0,0,high,[{offset:0,color:chosen?0x2c5150:0x113443,alpha:.97},
        {offset:1,color:chosen?0x12303a:0x081d29,alpha:.97}])
        .lineStyle(chosen?2.6:1.2,chosen?gold:0x7f9a92,chosen?1:.6).drawRoundRect(0,0,wide,high,roster?20:14).endFill();
      if(lamps[i])lamps[i].alpha=chosen?1:.3;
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
