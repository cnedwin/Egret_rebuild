import {atFareDesk,reachableFerry,boardingStart,currentFerry,timetable,missingFare,packSailing,type Ferry} from '../sim/ferries.ts';
import {art} from './paper.ts';
import {fits,placeFirst,slotAt} from '../sim/cargo.ts';
import {pocketDenial} from '../sim/packing.ts';
import {strikeReaches} from '../sim/strikes.ts';
import {weightSource} from '../sim/pendulum.ts';
import {state,type Input,type Item} from '../state.ts';
import {content,lootKind} from '../data.ts';
import {type Game,type Wing,uiLayer,group,plate,line,label,outlined,figures,lit,button,pic,cargoCard,pouch,grid,clock,kilos,paper,muted,gold,ink,mint} from './paper.ts';
export const packGrid={x:303,y:132,cell:76,pocketX:731};
const {x:X,y:Y,cell:CELL,pocketX}=packGrid;
export function notebook(g:Game,w:Wing,command:(input:Input)=>void,onClose:()=>void,onRoute:(id:string)=>void){
  const {cols,rows,capacity}=state.fieldGear;
  let mode:''|'bag'|'map'='',selected='',route='',signature='',page=0,rotate=false,positioning=false,col=0,row=0,confirming=false;
  const notebookLayer=group(g);
  let dropFocused=false;
  let preview:Item|null=null;
  let pane:ReturnType<typeof group>|null=null;
  let mapClock:ReturnType<typeof label>,mapBell:ReturnType<typeof label>,mapCountdown:ReturnType<typeof label>;
  let displayed:Ferry|undefined;
  let weightPin:ReturnType<typeof group>|undefined;
  let health:ReturnType<typeof label>,alert:ReturnType<typeof label>,bagDeparture:ReturnType<typeof label>,bagBell:ReturnType<typeof label>,hurtUntil=0;
  function trackWeight(){
    if(mode==='map' && weightSource(state)){onRoute('heart');close();}
  }
  function refreshSafety(){
    const live=currentFerry(state);
    health.text=w.text('hp',{n:state.player.hp})+(mode==='bag'?'   ·   '+w.text('cityClock')+' '+clock(state.remainingSeconds):'');
    const hurt=performance.now()<hurtUntil;
    health.color=hurt?0xff806b:paper;
    const winding=state.guards.some(g=>g.windup>0 && strikeReaches(g,state.player));
    const fare=mode==='bag' && live && atFareDesk(state,live) && missingFare(state,live);
    alert.text=[winding?w.text('attackShort'):'',hurt?w.text('hurtShort'):'',
      fare?w.text('fareShort',{name:content.loot.find(i=>i.id===live!.fee)![w.language],n:fare}):''].filter(Boolean).join(' · ');
    alert.visible=!!alert.text;
  }
  function refreshBag(){
    refreshSafety();
    const {tracked:gate,bell}=packSailing(state);
    const waiting=gate && state.elapsed<boardingStart(gate);
    bagDeparture.text=gate?gate[w.language]+' · '+w.text(waiting?'boardIn':'boardLeft',{t:clock((waiting?boardingStart(gate):gate.end)-state.elapsed)}):w.text('noConnection');
    bagBell.text=bell?w.text('bellAtDock',{name:bell[w.language],t:clock(bell.end-state.elapsed)}):'';
  }
  function refreshClock(){
    if(!displayed||!mapClock)return;
    refreshSafety();
    if(weightPin){
      const source=weightSource(state),bounds=content.map.bounds;
      weightPin.visible=!!source;
      if(source){
        weightPin.x=52+(source.x-bounds.left)*295/(bounds.right-bounds.left);
        weightPin.y=92+(source.z-bounds.top)*176/(bounds.bottom-bounds.top);
      }
    }
    mapClock.text=w.text('scheduleClock',{t:clock(Math.floor(state.elapsed))});
    const live=currentFerry(state);
    mapBell.text=state.rallyExitId && live?w.text('bellAtDock',{name:live[w.language],t:clock(live.end-state.elapsed)}):
      live?w.text('liveDock',{name:live[w.language]}):w.text('noLiveDock');
    mapBell.color=state.rallyExitId?gold:muted;
    const start=boardingStart(displayed);
    mapCountdown.text=state.elapsed>=displayed.end?w.text('shiftPassed'):state.elapsed<start?
      w.text('boardIn',{t:clock(start-state.elapsed)}):w.text('boardLeft',{t:clock(displayed.end-state.elapsed)});
  }
  const name=(it:Item)=>content.loot.find(k=>k.id===it.kind)?.[w.language]??it.kind;
  const crate=()=>state.crates.find(c=>c.id===state.nearbyCrateId&&c.opened);
  const items=()=>[...(crate()?.items??[]),...state.bag,...(state.insured?[state.insured]:[])];
  const picked=()=>items().find(it=>it.id===selected);
  function close(){cancel();mode='';selected='';positioning=false;confirming=false;if(pane)g.remove(pane);pane=null;signature='';onClose();}
  function choose(id:string){if(id!==selected){rotate=false;positioning=false;confirming=false;}selected=id;draw();}
  function placeAt(c:number,r:number){
    const it=picked();if(!it)return;
    command({itemId:it.id,interact:crate()?.items.includes(it),insure:it===state.insured,arrange:slotAt(it,positioning?null:preview,c,r,rotate)});
    positioning=false;rotate=false;signature='';draw();
  }
  function moveIntoPocket(itemId:string){
    if(itemId!==state.insured?.id)
      command({itemId,insure:true,interact:!!crate()?.items.some(item=>item.id===itemId)});
  }
  function secureDrawerSelection(){
    const item=crate()?.items.find(i=>i.id===selected);
    if(item && item.w===1 && item.h===1)moveIntoPocket(item.id);
  }
  function toggleRotate(){
    const it=picked();if(!it||it.w===it.h)return;
    rotate=!rotate;positioning=true;col=Math.max(0,it.col);row=Math.max(0,it.row);draw();
  }
  function useSelected(){if(selected)command({use:true,itemId:selected});}
  function primary(){
    if(confirming){if(dropFocused)command({drop:true,itemId:selected});confirming=false;dropFocused=false;draw();return;}
    const it=picked();if(!it){close();return;}
    if(positioning){placeAt(col,row);return;}
    if(crate()?.items.includes(it))command({interact:true,itemId:selected});
    else if(it.w*it.h===1)command({insure:true,itemId:selected});
    else{positioning=true;col=Math.max(0,it.col);row=Math.max(0,it.row);draw();}
  }
  function selectShift(n:number){
    const selected=timetable(state.currentDistrictId).find(e=>e.shift===n);
    if(selected){route=selected.id;g.sfx.play('paperClick');draw();}
  }
  function draw(){
    if(!mode)return;
    const source=crate(),available=source?.items??[],all=items();
    if(!all.some(it=>it.id===selected)){selected=all[0]?.id??'';rotate=false;positioning=false;confirming=false;}
    page=Math.min(page,Math.max(0,Math.ceil(available.length/3)-1));
    const sig=[mode,mode==='map'?state.openExitId+state.authorizedExitId+(displayed?.end<=state.elapsed)+!!(displayed && atFareDesk(state,displayed)):'',source?.id,selected,rotate,positioning,col,row,confirming,dropFocused,page,route,state.player.hp===content.salvager.hp,state.bandageLeft>0,state.stance,state.reserveRounds,...all.map(i=>[i.id,i.col,i.row,i.w,i.h].join(':')),state.insured?.id].join('|');
    if(sig===signature){if(mode==='map')refreshClock();else refreshBag();return;}signature=sig;if(pane)g.remove(pane);pane=group(g,notebookLayer);
    if(mode==='map'){
      const exits=timetable(state.currentDistrictId);
      const chosen=exits.find(e=>e.id===route)??exits.find(e=>e.id===state.guidedExitId && e.end>state.elapsed)??reachableFerry(state,exits)??exits[0];
      if(!chosen)return;
      route=chosen.id;
      displayed=chosen;
      plate(g,22,9,842,77,ink,.98,pane);plate(g,22,86,916,444,ink,.98,pane);line(g,22,9,842,pane);
      label(g,w.text('timetable'),42,22,27,paper,pane,true);
      mapClock=label(g,'',248,25,24,paper,pane);
      mapBell=label(g,'',396,69,21,gold,pane);
      health=label(g,'',44,57,19,paper,pane);
      alert=label(g,'',395,35,19,0xffa58b,pane);
      button(g,w,'close',798,49,124,close,'text',pane);
      void pic(g,art(w,content.map.cardArt),202,182,318,192,pane,'cover');
      const b=content.map.bounds;
      const sx=(x:number)=>52+(x-b.left)/(b.right-b.left)*295;
      const sz=(z:number)=>92+(z-b.top)/(b.bottom-b.top)*176;
      const chart=g.sprite(p=>{
        p.beginFill(ink,.68).drawRect(43,86,318,192).endFill();
        if(state.currentDistrictId!=='quay'){
          for(const wall of content.map.walls){
            p.beginFill(0x6c8580,.85).drawRect(sx(wall.x-wall.w/2),sz(wall.z-wall.d/2),wall.w*295/(b.right-b.left),wall.d*176/(b.bottom-b.top)).endFill();
          }
        }
        for(const street of content.map.streets){
          p.lineStyle(3,0xdab873,.93).moveTo(sx(street[0].x),sz(street[0].z));
          for(const point of street.slice(1))p.lineTo(sx(point.x),sz(point.z));
        }
        if(state.currentDistrictId==='foundry'){
          const patrol=content.map.patrols.find(g=>g.kind==='warden')!;
          p.lineStyle(2,0xeab65f,.88).moveTo(sx(patrol.route[0].x),sz(patrol.route[0].z));
          for(const point of [...patrol.route.slice(1),patrol.route[0]])p.lineTo(sx(point.x),sz(point.z));
        }
        for(const e of exits)p.beginFill(e===chosen?gold:paper).drawCircle(sx(e.x),sz(e.z),e===chosen?7:4).endFill();
        p.lineStyle(2,mint).drawCircle(sx(state.player.x),sz(state.player.z),6);
      },pane);
      weightPin=undefined;
      if(state.currentDistrictId==='foundry'){
        weightPin=g.sprite(p=>p.beginFill(gold,.012).drawCircle(0,0,38).endFill().lineStyle(2,gold).drawCircle(0,0,8).drawRect(-3,-3,6,6),chart);
        const marks:Record<string,string>={coal:'coalMark',hoist:'hoistMark',measure:'measureMark',cradle:'cradleMark'};
        for(const wall of content.map.walls){
          if(marks[wall.kind])outlined(g,w.text(marks[wall.kind]),sx(wall.x),sz(wall.z)+4,18,paper,chart,'center');
        }
      }
      for(const e of exits)outlined(g,String(e.shift),sx(e.x)+9,sz(e.z)-14,e===chosen?24:20,e===chosen?gold:paper,chart);
      if(weightPin && weightSource(state)){
        w.tag(weightPin,{id:'weight-bearing',label:w.text('trackWeight'),role:'button'});
        g.onTap(weightPin,trackWeight);
        button(g,w,'trackWeight',665,368,255,trackWeight,'secondary',pane);
      }
      const firstIndex=Math.floor(exits.indexOf(chosen)/4)*4;
      if(exits.length>4)button(g,w,'page',850,365,95,()=>selectShift(exits[firstIndex+4<exits.length?firstIndex+4:0].shift),'text',pane);
      exits.slice(firstIndex,firstIndex+4).forEach((e,i)=>{
        const x=508+(i%2)*265,y=162+Math.floor(i/2)*96,live=state.openExitId===e.id,passed=state.elapsed>=e.end;
        const words=w.text('shiftRow',{n:e.shift,name:e[w.language],start:clock(e.start),end:clock(e.end)});
        const row=w.ui.button(words,{x,y,width:251,height:80,size:21,role:'secondary',layer:uiLayer(pane!)},()=>selectShift(e.shift));
        row.sprite.alpha=e===chosen?1:passed?.40:.73;
        if(e===chosen||live)plate(g,x-124,y-37,4,74,live?mint:gold,1,pane!);
      });
      const fee=content.loot.find(it=>it.id===chosen.fee);
      label(g,chosen[w.language],44,288,26,paper,pane,true);
      label(g,w.text('routeDistance',{m:Math.round(Math.hypot(chosen.x-state.player.x,chosen.z-state.player.z))}),44,321,20,muted,pane);
      mapCountdown=label(g,'',44,365,25,gold,pane);
      label(g,w.text('boardInterval',{start:clock(boardingStart(chosen)),end:clock(chosen.end)}),44,400,22,paper,pane);
      label(g,fee?w.text('fareCost',{name:fee[w.language],n:chosen.quantity}):w.text('fareFree'),44,441,22,gold,pane);
      if(fee){
        const n=state.bag.filter(it=>it.kind===fee.id).length;
        label(g,w.text('priceStatus',{n,status:w.text(state.authorizedExitId===chosen.id?'approvedFare':'unapprovedFare')}),44,476,20,muted,pane);
      }
      if(fee && currentFerry(state)?.id===chosen.id && atFareDesk(state,chosen))
        button(g,w,state.authorizedExitId===chosen.id?'fareRevoke':'fareAuthorize',470,469,197,()=>{command({fareExitId:chosen.id});close();},'secondary',pane,undefined,state.authorizedExitId!==chosen.id && missingFare(state,chosen)?w.text('fareShort',{name:fee[w.language],n:missingFare(state,chosen)}):'');
      refreshClock();
      if(state.elapsed<chosen.end){
        const pinned=chosen.id===state.guidedExitId;
        button(g,w,pinned?'autoGuide':'guide',765,469,302,()=>{onRoute(pinned?'':chosen.id);close();},'primary',pane);
      }else{
        button(g,w,'nextFerry',765,469,302,()=>{
          const next=reachableFerry(state,exits);if(next)selectShift(next.shift);else w.ui.toast(w.text('noConnection'));
        },'primary',pane,undefined,reachableFerry(state,exits)?'':w.text('noConnection'));
      }
      return;
    }

    plate(g,22,54,842,32,ink,.985,pane);plate(g,22,86,916,434,ink,.985,pane);line(g,36,54,828,pane);
    plate(g,36,2,828,51,ink,.98,pane);
    health=label(g,'',50,3,18,paper,pane);
    bagDeparture=label(g,'',50,28,18,mint,pane);
    alert=label(g,'',475,3,18,0xffa58b,pane);
    bagBell=label(g,'',475,28,18,gold,pane);
    refreshBag();
    const it=picked(),inSource=!!it&&available.includes(it),secure=it===state.insured;
    if(confirming && it){
      plate(g,22,86,916,434,ink,1,pane);
      label(g,w.text('dropConfirm'),56,116,32,gold,pane,true);
      void pic(g,art(w,lootKind(it.kind).cardArt),159,265,153,153,pane);
      label(g,w.text('itemDetail',{item:name(it),n:kilos(it.grams),w:it.w,h:it.h}),272,235,24,paper,pane);
      label(g,w.text('dropNote'),272,280,21,muted,pane);
      button(g,w,'dropConfirm',475,459,201,()=>{command({drop:true,itemId:selected});confirming=false;draw();},'danger',pane);
      button(g,w,'keepItem',782,459,248,()=>{confirming=false;draw();},'primary',pane);
      if(dropFocused)line(g,377,505,196,pane,gold);
      return;
    }
    label(g,w.text('bag'),40,60,32,paper,pane,true);
    label(g,content.weapon[w.language],155,70,21,mint,pane);
    figures(g,535,75,20,pane).set(lit(w,'packLoad',kilos(state.carriedGrams),state.carriedGrams>capacity*.85?gold:mint,{max:capacity/1000}));
    label(g,w.text(source?.carrierId?'cradleGoal':source?.kind??'container'),42,104,18,gold,pane);
    label(g,w.text('bagGrid'),X,99,18,gold,pane);
    label(g,w.text('insuredPocket'),pocketX,99,18,gold,pane);
    // A candidate never mutates the saved item. Use the exact order of rotation and placement used on confirm.
    const extra=inSource&&it?it.grams:0;
    const pressure=state.carriedGrams+extra;
    const ghost=!positioning&&(inSource||secure)&&it?{...it}:null;
    const fitsBag=ghost&&placeFirst(state.bag,ghost,state.fieldGear);
    preview=fitsBag&&pressure<=capacity?ghost:null;
    const gauge=g.sprite(p=>{
      const span=318;
      p.beginFill(0x274657).drawRect(535,92,span,6).endFill();
      const used=span*Math.min(1,state.carriedGrams/capacity);
      const ahead=span*Math.min(1,pressure/capacity);
      if(used>0)p.beginFill(mint).drawRect(535,92,used,6).endFill();
      if(ahead>used)p.beginFill(pressure>capacity?0xff7252:gold).drawRect(535+used,92,ahead-used,6).endFill();
      if(pressure>capacity)p.beginFill(0xff7252).drawRect(854,90,6,10).endFill();
      for(let n=1;n<8;n++)p.beginFill(ink).drawRect(535+span*n/8,92,2,6).endFill();
      if(ahead>used)p.beginFill(paper).drawRect(534+ahead,91,2,8).endFill();
    },pane);
    gauge.touchEnabled=false;
    const pocketReason=it?pocketDenial(state,it,inSource):undefined;
    const pocketWhy=pocketReason?w.text(pocketReason==='space'?'pocketTaken':'denied'+pocketReason):'';
    const slot=(text:string,x:number,y:number,width:number,height:number,fn:()=>void,active=false)=>{
      const b=w.ui.button(text,{x,y,width,height,size:21,role:'secondary',layer:uiLayer(pane!)},fn);b.sprite.alpha=active?1:.73;return b;
    };
    if(!available.length)label(g,w.text(source?'emptyCrate':'noCrate'),57,166,18,muted,pane);
    available.slice(page*3,page*3+3).forEach((obj,i)=>{
      const y=132+i*80;slot(name(obj),157,y+38,241,76,()=>choose(obj.id),obj.id===selected);
      void pic(g,art(w,lootKind(obj.kind).cardArt),61,y+36,42,42,pane!);
      outlined(g,w.text('weightKg',{n:kilos(obj.grams)}),268,y+50,16,mint,pane!,'right',3);
    });
    if(available.length>3)button(g,w,'page',155,413,182,()=>{page=(page+1)%Math.ceil(available.length/3);draw();},'text',pane);
    grid(g,X,Y,CELL,pane,cols,rows);
    for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
      const obj=state.bag.find(o=>c>=o.col&&r>=o.row&&c<o.col+o.w&&r<o.row+o.h);
      if(obj||!it)continue;
      const at=slotAt(it,preview,c,r,rotate);
      const fitsHere=fits(state.bag,it,at.col,at.row,at.rotate?it.h:it.w,at.rotate?it.w:it.h,state.fieldGear);
      const why=inSource && state.carriedGrams+it.grams>capacity?w.text('deniedweight'):!fitsHere?w.text('deniedspace'):'';
      const cell=group(g,pane);
      // The tray shows an empty cell. A veil marks where the chosen piece does not fit.
      plate(g,X+c*CELL,Y+r*CELL,CELL,CELL,ink,why?.42:.01,cell);
      if(positioning&&r===row&&c===col)plate(g,X+c*CELL,Y+r*CELL,CELL-3,CELL-3,0x9db56f,.55,cell);
      if(preview&&c>=preview.col&&r>=preview.row&&c<preview.col+preview.w&&r<preview.row+preview.h){
        const rail=g.sprite(p=>{
          p.beginFill(0xffb652,.18).drawRect(0,0,CELL-3,CELL-3).endFill();
          p.lineStyle(2,gold,.95);
          for(const i of [-1,1])for(const j of [-1,1]){
            const x=i===1?3:CELL-6,y=j===1?3:CELL-6;
            p.moveTo(x+i*13,y).lineTo(x,y).lineTo(x,y+j*13);
          }
        },cell);
        rail.x=X+c*CELL;rail.y=Y+r*CELL;rail.touchEnabled=false;
      }
      w.tag(cell,{id:'cell-'+c+'-'+r,label:w.text('packCell',{c:c+1,r:r+1}),role:'button'});g.onTap(cell,()=>{if(why)w.ui.toast(why);else placeAt(c,r);});
    }
    const pocket=pouch(g,pocketX,Y,CELL-3,CELL-3,pane);
    if(!state.insured)void pic(g,art(w,'hud-secure'),pocketX+CELL/2-1.5,Y+CELL/2-1.5,34,34,pane);
    if(!state.insured && it){
      pocket.alpha=pocketWhy ? .5 : 1;
      g.onTap(pocket,()=>{if(pocketWhy)w.ui.toast(pocketWhy);else moveIntoPocket(it.id);});
      w.tag(pocket,{id:'insured-cell',label:w.text('insuredPocket'),role:'button'});
    }
    for(const obj of [...state.bag,...(state.insured?[state.insured]:[])]){
      const secured=obj===state.insured,x=secured?pocketX:X+obj.col*CELL,y=secured?Y:Y+obj.row*CELL;
      const tile=group(g,pane);plate(g,x,y,obj.w*CELL,obj.h*CELL,ink,.01,tile);
      const card=cargoCard(g,w,obj,obj.w*CELL-3,obj.h*CELL-3,obj.id===selected?'chosen':secured?'secured':'packed',tile);
      card.x=x+(obj.w*CELL-3)/2;card.y=y+(obj.h*CELL-3)/2;
      g.onTap(tile,()=>{if(positioning&&obj.id===selected)placeAt(obj.col,obj.row);else choose(obj.id);});w.tag(tile,{id:obj.id,label:name(obj),role:'button'});
    }
    if(!it){button(g,w,'close',783,474,244,close,'primary',pane);return;}
    if(positioning){
      const width=rotate?it.h:it.w,height=rotate?it.w:it.h;
      const valid=fits(state.bag,it,col,row,width,height,state.fieldGear);
      g.sprite(p=>p.lineStyle(2,valid?mint:0xf47e68).drawRect(X+col*CELL+2,Y+row*CELL+2,Math.min(width,cols-col)*CELL-5,Math.min(height,rows-row)*CELL-5),pane);
    }
    label(g,w.text('itemDetail',{item:name(it),n:kilos(it.grams),w:rotate?it.h:it.w,h:rotate?it.w:it.h}),42,477,18,paper,pane);
    const overweight=inSource && state.carriedGrams+it.grams>capacity;
    let why='';
    if(overweight)why=w.text('deniedweight');
    else if(positioning && !fits(state.bag,it,col,row,rotate?it.h:it.w,rotate?it.w:it.h,state.fieldGear))why=w.text('deniedspace');
    else if(!positioning && (inSource||secure) && !fitsBag)why=w.text('deniedspace');
    else if(!positioning && !inSource && !secure && it.w*it.h===1)why=pocketWhy;
    button(g,w,'close',445,477,128,close,'text',pane);
    button(g,w,positioning?'place':inSource?'take':secure?'uninsure':it.w*it.h===1?'insure':'place',809,477,232,primary,'primary',pane,undefined,why);
    if(inSource && it.w===1 && it.h===1)button(g,w,'drawerPocketRT',810,341,231,secureDrawerSelection,'secondary',pane,undefined,pocketWhy);
    if(it.w!==it.h)button(g,w,'rotate',808,252,190,toggleRotate,'secondary',pane);
    if(!inSource){
      button(g,w,'drop',583,477,138,()=>{confirming=true;dropFocused=false;draw();},'text',pane);
      if(it.kind==='wrap'||it.kind==='rounds'){
        let reason='';
        if(it.kind==='rounds' && state.reserveRounds+lootKind(it.kind).rounds>content.salvager.reserveLimit)reason='reserveFull';
        if(it.kind==='wrap'){
          if(state.player.hp>=content.salvager.hp)reason='fullHealth';
          else if(state.bandageLeft>0)reason='packingNow';
          else if(state.stance==='roll')reason='stopToHeal';
        }
        button(g,w,'use',810,341,196,useSelected,'secondary',pane,undefined,reason?w.text(reason):'');
      }
    }
  }
  function point(e:PointerEvent){const b=g.canvas.getBoundingClientRect();return {x:g.screen.x+(e.clientX-b.left)*g.screen.width/b.width,y:g.screen.y+(e.clientY-b.top)*g.screen.height/b.height};}
  function overPocket(p:{x:number;y:number}){
    return p.x>=pocketX && p.x<pocketX+CELL && p.y>=Y && p.y<Y+CELL;
  }
  let drag:{id:number,x:number,y:number,item:string}|undefined;
  function down(e:PointerEvent){
    if(mode!=='bag'||w.pause.paused||confirming)return;
    const p=point(e),c=Math.floor((p.x-X)/CELL),r=Math.floor((p.y-Y)/CELL);
    const obj=p.x>=36&&p.x<=278&&p.y>=132&&p.y<368?crate()?.items[page*3+Math.floor((p.y-132)/80)]:overPocket(p)?state.insured:state.bag.find(i=>c>=i.col&&c<i.col+i.w&&r>=i.row&&r<i.row+i.h);
    if(obj)drag={id:e.pointerId,x:p.x,y:p.y,item:obj.id};
  }
  let ghost:ReturnType<typeof group>|null=null;
  function move(e:PointerEvent){
    if(!drag||e.pointerId!==drag.id||mode!=='bag')return;
    const p=point(e);if(Math.hypot(p.x-drag.x,p.y-drag.y)<8&&!ghost)return;
    const it=items().find(o=>o.id===drag!.item);if(!it)return;
    if(!ghost){ghost=group(g);plate(g,-25,-25,50,50,0x244344,.90,ghost);void pic(g,art(w,lootKind(it.kind).cardArt),0,0,46,46,ghost);}
    ghost.x=p.x;ghost.y=p.y-15;
    const c=Math.floor((p.x-X)/CELL),r=Math.floor((p.y-Y)/CELL);
    const at=slotAt(it,positioning?null:preview,c,r,it.id===selected&&rotate);
    const valid=overPocket(p)?!pocketDenial(state,it,!!crate()?.items.includes(it)):
      fits(state.bag,it,at.col,at.row,at.rotate?it.h:it.w,at.rotate?it.w:it.h,state.fieldGear);
    ghost.alpha=valid?1:.65;
  }
  function up(e:PointerEvent){
    if(!drag||e.pointerId!==drag.id)return;
    const d=drag;cancel();const p=point(e);
    if(mode!=='bag'||w.pause.paused||Math.hypot(p.x-d.x,p.y-d.y)<10)return;
    const c=Math.floor((p.x-X)/CELL),r=Math.floor((p.y-Y)/CELL);
    choose(d.item);
    if(c>=0&&c<cols&&r>=0&&r<rows)placeAt(c,r);
    else if(overPocket(p))moveIntoPocket(d.item);
  }
  function cancel(){drag=undefined;if(ghost&&!ghost.isDisposed)g.remove(ghost);ghost=null;}
  g.canvas.addEventListener('pointermove',move,true);g.canvas.addEventListener('pointerdown',down,true);g.canvas.addEventListener('pointerup',up,true);g.canvas.addEventListener('pointercancel',cancel);
  w.scenes.scope.use({dispose(){cancel();g.canvas.removeEventListener('pointermove',move,true);g.canvas.removeEventListener('pointerdown',down,true);g.canvas.removeEventListener('pointerup',up,true);g.canvas.removeEventListener('pointercancel',cancel);}});
  return {get mode(){return mode;},selectShift,trackWeight,damage(){hurtUntil=performance.now()+1500;},close,draw,useSelected,secureDrawerSelection,toggleRotate,askDrop(){if(state.bag.some(it=>it.id===selected)||state.insured?.id===selected){confirming=true;dropFocused=false;draw();}},open(next:'bag'|'map'){if(mode===next){close();return;}mode=next;page=0;signature='';draw();},
    key(dir:number,vertical=false){
      if(mode==='map'){const exits=timetable(state.currentDistrictId);const i=Math.max(0,exits.findIndex(e=>e.id===route));if(!dir){if(state.elapsed>=exits[i].end){const next=reachableFerry(state,exits);if(next)selectShift(next.shift);else w.ui.toast(w.text('noConnection'));}else{onRoute(exits[i].id===state.guidedExitId?'':exits[i].id);close();}}else{route=exits[(i+dir+exits.length)%exits.length].id;draw();}return;}
      if(!dir){primary();return;}
      if(confirming){dropFocused=dir<0;draw();return;}
      if(positioning){if(vertical)row=(row+dir+rows)%rows;else col=(col+dir+cols)%cols;draw();return;}
      const all=items();if(!all.length)return;const i=all.findIndex(it=>it.id===selected);
      const obj=all[(i+dir+all.length)%all.length];page=Math.max(0,Math.floor((crate()?.items.indexOf(obj)??-1)/3));choose(obj.id);
    }};
}
