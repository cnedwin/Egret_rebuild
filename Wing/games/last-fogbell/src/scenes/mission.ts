import {fieldMarks} from './field.ts';
import {lampThreat,lampCentered} from '../sim/signals.ts';
import {landingCue} from '../sim/presentation.ts';
import {boardSeconds,drawerNameKey,guideLocation,boardingCue,northSalvage,atFareDesk,currentFerry,guideTarget,packSailing,boardingStart,missingFare} from '../sim/ferries.ts';
import {firingPoint,pathDirection,visible} from '../sim/geometry.ts';
import {projectToViewport3D} from '@egret/3d';
import {art} from './paper.ts';
import { readControls,insideControl,northOfferArea,triggerArea,type AimMemory } from '../sim/controls.ts';
import {markNorthSalvage} from '../sim/ferries.ts';
import { state, type Input, type SimEvent } from '../state.ts';
import {content,lootKind,enemyKind} from '../data.ts';
import { step, FIXED_STEP } from '../rules.ts';
import {captureDemoBeat,demoWatchGate,demoInput,demoSpeed,demoFarePage} from '../autoplay.ts';
import { createStreet } from '../street.ts';
import {playScore} from '../sound.ts';
import { checkpoint } from '../persistence.ts';
import { type Game,type Wing,group,plate,line,label,button,pic,artReady,resetArt,clock,kilos,paper,muted,gold,mint,brass,seal } from './paper.ts';
import { glassControls } from './sticks.ts';
import { notebook,packGrid } from './pack.ts';

// Wing 也能从暂停、语言选择或编辑器直接重建场景。DOM 监听器和 3D 声场随本次街道一并释放。
let releaseMission:(()=>void)|undefined;
export function registerMission(w:Wing) {
  releaseMission?.();
  releaseMission=undefined;
  let world:ReturnType<typeof createStreet>,glass:ReturnType<typeof glassControls>,book:ReturnType<typeof notebook>;
  let hud:ReturnType<typeof group>,readout:ReturnType<typeof label>,timer:ReturnType<typeof label>,routeLine:ReturnType<typeof label>,health:ReturnType<typeof label>,ammo:ReturnType<typeof label>,load:ReturnType<typeof label>,instruction:ReturnType<typeof label>,threat:ReturnType<typeof label>;
  let sailingTime:ReturnType<typeof label>,ferryNotice:ReturnType<typeof label>;
  let guideName:ReturnType<typeof label>,boarding:ReturnType<typeof label>;
  let arrow:ReturnType<typeof group>;
  let pingUntil=0,hurtUntil=0,brokenUntil=0,attackerId='';
  let marks:ReturnType<typeof fieldMarks>,progress:ReturnType<typeof plate>;
  const projected=[0,0,0],bodyPoint={x:0,y:0,depth:0,inFront:false,onScreen:false};
  let salvage:ReturnType<typeof button>,rollKey:typeof salvage,reloadKey:typeof salvage;
  let sight:ReturnType<typeof group>,identity:ReturnType<typeof group>;
  let reloadBar:ReturnType<typeof plate>,hpbar:ReturnType<typeof plate>,action:ReturnType<typeof button>,mode:ReturnType<typeof button>,hints:ReturnType<Game['hints']>;
  let inputQueue:Input={},accumulator=0,landing=0,going=false,lastSave=0,lastHint='',aim:AimMemory={source:'walk',angle:Math.PI};
  let wallMark=0,wallCredit=0,viewedShift=0;
  let warnedPin='',lastAutomatic='';
  let cleanup=()=>{};
  let controls:{x:number;y:number;width:number;height:number;sprite:ReturnType<typeof button>['sprite']}[]=[];
  function overControl(p:{x:number;y:number}){
    return !hud?.visible || w.pause.paused || insideControl(p,{x:914,y:44,width:76,height:76}) ||
      controls.some(b=>b.sprite.visible && insideControl(p,b));
  }
  function queue(input:Input){Object.assign(inputQueue,input);}
  function showHud(){hud.visible=true;glass.show(true);}
  function page(which:'map'|'bag'){
    book.open(which);glass.resetAll();
    if(book.mode){hud.visible=false;glass.show(false);hints.set([]);}
    else lastHint='';
  }
  function objective(){
    const route=guideTarget(state),live=currentFerry(state);
    const crate=state.crates.find(c=>c.id===state.nearbyCrateId);
    const cue=state.trackWeight && route.drawer?undefined:boardingCue(state,live,state.cableExitId||route.ferry?.id);
    if(cue)return {...route,drawer:undefined,ferry:live,live,action:cue};
    let action='timetable';
    if(route.drawer)action=route.drawer.id==='north-drawer'?'northFollowing':route.drawer.carrierId?'cradleFollowing':state.currentDistrictId==='foundry'?'findWeight':'locateDrawer';
    if(crate)action=crate.carrierId?'loosenClasp':crate.opened?'inspect':'search';
    if(live && atFareDesk(state,live))action=state.authorizedExitId===live.id?'fareRevoke':'fareAuthorize';
    // A downed guard can be closer than the drawer. Name the actual search
    // target while it owns the button, then resume the original route.
    if(crate && route.drawer && (action==='search'||action==='inspect'))return {...route,drawer:crate,live,action};
    return {...route,live,action};
  }
  function context(){
    const goal=objective();
    switch(goal.action){
      case 'fareRevoke':case 'fareAuthorize':queue({fareExitId:goal.live!.id});break;
      case 'inspect':page('bag');break;
      case 'loosenClasp':{
        const clasp=state.crates.find(c=>c.carrierId && c.id===state.nearbyCrateId);
        if(clasp?.items[0])queue({interact:true,itemId:clasp.items[0].id});
        break;
      }
      case 'search':queue({interact:true});break;
      case 'grabCable':queue({cableExitId:goal.live!.id});break;
      case 'hauling':break;
      case 'ringApproach':case 'ringHold':{
        if(goal.live){
          pingUntil=state.elapsed+1.35;
        }
        break;
      }
      case 'findWeight':case 'cradleFollowing':case 'northFollowing':case 'locateDrawer':
        if(goal.drawer){
          world.pulseDrawer(goal.drawer.id);
          pingUntil=state.elapsed+1.35;
        }
        break;
      default:page('map');
    }
  }
  function setReason(control:ReturnType<typeof button>,why:string){
    if(why){if(!control.disabled||control.why!==why)control.disable(why);}
    else if(control.disabled)control.enable();
  }
  function updateReadout(g:Game){
    const {drawer,ferry,expired,unreachable,live,action:primary}=objective();
    if(expired){
      w.ui.toast(ferry?w.text('guideChanged',{old:expired[w.language],name:ferry[w.language]}):w.text('pinClosed',{name:expired[w.language]}));
      state.guidedExitId='';warnedPin='';
    }else if(unreachable && ferry && warnedPin!==ferry.id){
      warnedPin=ferry.id;w.ui.toast(w.text('pinWarning',{name:ferry[w.language]}));
    }else if(!unreachable)warnedPin='';
    if(!state.guidedExitId && !drawer && !expired && lastAutomatic && ferry && lastAutomatic!==ferry.id)
      w.ui.toast(w.text('routeUpdated',{name:ferry[w.language]}));
    lastAutomatic=state.guidedExitId?'':ferry?.id??'';
    const cable=primary==='grabCable'||primary==='hauling';
    const ring=primary==='ringHold'||primary==='ringApproach'||cable;
    const hurt=state.elapsed<hurtUntil;
    const danger=book.mode?undefined:lampThreat(state,hurt?attackerId:'');
    const centered=!!danger && lampCentered(state,danger);
    const angle=danger?Math.atan2(danger.x-state.player.x,state.player.z-danger.z)*180/Math.PI:0;
    const coaching=!!danger && !ring && (primary==='locateDrawer'||primary==='search'||primary==='inspect'||hurt||danger.windup>0);
    const lampKey=centered?(state.autoFire?'lampKeep':'fire'):'lampEyes';
    const target=drawer??ferry;
    timer.text=clock(state.remainingSeconds);
    const sailing=ferry??packSailing(state).tracked;
    routeLine.text=sailing?sailing[w.language]:w.text('noConnection');
    const waiting=sailing && state.elapsed<boardingStart(sailing);
    sailingTime.text=sailing?w.text(waiting?'boardIn':'boardLeft',{t:clock((waiting?boardingStart(sailing):sailing.end)-state.elapsed)}):'';
    sailingTime.color=waiting?mint:gold;
    ferryNotice.text=state.rallyExitId && live?w.text('bellAtDock',{name:live[w.language],t:clock(live.end-state.elapsed)}):'';
    const feeGate=live && atFareDesk(state,live)?live:ferry;
    if(feeGate && missingFare(state,feeGate))ferryNotice.text=fareWarning(feeGate);
    if(unreachable && ferry && !missingFare(state,ferry))ferryNotice.text=w.text('pinLate');
    ferryNotice.visible=!!ferryNotice.text;
    // Flash the live bearing in its own panel, leaving both thumb zones clear.
    const ping=pingUntil>state.elapsed;
    readout.color=ping?gold:muted;
    arrow.scaleX=arrow.scaleY=ping?1.3:1;
    arrow.visible=!!target && !(ferry && Math.hypot(ferry.x-state.player.x,ferry.z-state.player.z)<=ferry.radius);
    if(target){
      const way=pathDirection(state.player,target),{dir}=guideLocation({x:0,z:0},way);
      arrow.rotation=Math.atan2(way.x,-way.z)*180/Math.PI;
      const meters=Math.ceil(Math.max(0,Math.hypot(target.x-state.player.x,target.z-state.player.z)-(ferry?.radius??0)));
      const nearby=drawer && drawer.id===state.nearbyCrateId && drawer.id!=='scale-drawer' && drawer.id!=='north-drawer' && !drawer.carrierId;
      guideName.text=drawer?w.text(nearby&&!drawer.id.startsWith('husk-')&&!drawer.id.startsWith('bundle-')?drawer.kind:drawerNameKey(drawer.id,drawer)):ferry![w.language];
      readout.text=ferry?w.text('ringMeters',{m:meters}):w.text('guidePosition',{dir:w.text(dir),m:meters});
      boarding.text=drawer?w.text(drawer.carrierId?'behindKeeper':drawer.opened?'takeHint':'searchOnArrival'):
        state.elapsed<boardingStart(ferry!)?w.text('boardIn',{t:clock(boardingStart(ferry!)-state.elapsed)}):
        w.text('boardLeft',{t:clock(ferry!.end-state.elapsed)});
    }
    if(!target){
      guideName.text=w.text('noConnection');readout.text='';boarding.text='';
    }
    const braking=primary==='search' && (state.stance==='roll'||Math.hypot(state.vx,state.vz)>.03);
    boarding.color=gold;
    if(drawer && primary==='search' && !state.searchId){
      boarding.text=w.text(braking?'searchReady':'searchHere');
      if(!braking)boarding.color=mint;
    }
    if(drawer && state.searchId)boarding.text='';
    if(drawer && coaching && danger){
      boarding.text=w.text(danger.windup>0?'attackShort':lampKey);
      boarding.color=danger.windup>0?0xff806b:centered?mint:gold;
    }
    if(!ring && state.elapsed<brokenUntil && !state.searchId){
      boarding.text=w.text('searchBroken');boarding.color=0xff806b;
    }
    health.color=hurt?0xff806b:paper;
    health.text=w.text('hp',{n:Math.max(0,state.player.hp)});
    ammo.text=state.reloadLeft>0?w.text('reloading'):w.text('ammo',{n:state.magazineRounds,r:state.reserveRounds});
    hpbar.scaleX=Math.max(.001,state.player.hp/content.salvager.hp);
    load.text=w.text('loadShort',{n:kilos(state.carriedGrams)});
    glass.setManual(!state.autoFire);
    mode.text=w.text(state.autoFire?'auto':'manual');
    reloadBar.visible=state.reloadLeft>0;reloadBar.scaleX=Math.max(.001,1-state.reloadLeft/content.weapon.reload);
    const guard=state.guards.find(n=>n.hp>0 && n.id===state.litThreatId && visible(state.player,n));
    if(aim.source==='stick'||guard||danger)g.camera.node.updateViewMatrices();
    marks.show(danger,angle,centered,hurt && danger?.id===attackerId);
    glass.setLamp(!!danger,angle,centered);
    if(aim.source==='stick'){
      const end=firingPoint(state);
      const point=projectToViewport3D(g.camera.node,end,960,540);
      const start=projectToViewport3D(g.camera.node,[state.player.x,end[1],state.player.z],960,540);
      const dx=point.x-start.x,dy=point.y-start.y;
      // Keep the sight on the projected shot line even when the HUD covers its far end.
      const along=Math.max(0,Math.min(1,dx===0?1:((dx>0?942:18)-start.x)/dx,dy===0?1:((dy>0?406:113)-start.y)/dy));
      sight.visible=point.inFront && start.inFront;
      sight.x=start.x+dx*along;sight.y=start.y+dy*along;
    }
    if(guard){projected[0]=guard.x;projected[1]=enemyKind(guard.kind).eyeHeight;projected[2]=guard.z;}
    const body=guard && projectToViewport3D(g.camera.node,projected,960,540,bodyPoint);
    identity.visible=threat.visible=!!body?.onScreen;
    if(body?.onScreen){
      identity.x=body.x;identity.y=body.y;
      // Keep the lit name away from the enemy's eyes and the player's hands.
      threat.x=glass.touch?462:Math.max(155,Math.min(805,body.x));
      const top=ferryNotice.visible && threat.x>560?137:threat.x<375 || threat.x>530?111:16;
      threat.y=glass.touch?98:Math.max(top,Math.min(366,body.y<170?body.y+18:body.y-68));
    }
    threat.text=guard?w.text(guard.windup>0&&!glass.touch?'aimDanger':'aimTarget',{name:enemyKind(guard.kind)[w.language],n:Math.ceil(Math.hypot(guard.x-state.player.x,guard.z-state.player.z))}):'';
    if(ring && live){
      readout.text=w.text('ringMeters',{m:Math.ceil(Math.max(0,Math.hypot(live.x-state.player.x,live.z-state.player.z)-live.radius-.00001))});
      boarding.text=state.elapsed<boardingStart(live)?w.text('ringSeconds',{t:Math.ceil(boardingStart(live)-state.elapsed)}):w.text('boardLeft',{t:clock(live.end-state.elapsed)});
    }
    salvage.sprite.visible=!!northSalvage(state)&&!state.trackSalvage;
    const firstWalk=primary==='locateDrawer';
    const searching=!!state.searchId && primary==='search';
    progress.visible=searching || cable;
    if(progress.visible)progress.scaleX=Math.max(.001,searching?state.searchProgress:Math.min(1,(live!.end-state.elapsed)/Math.min(4,boardSeconds())));
    const risky=primary==='search' && coaching && !braking;
    const caption=primary==='ringApproach'?'ringBearing':primary==='ringHold'?'ringWait':
      braking?'searchReady':risky?'riskSearch':primary;
    action.text=searching?w.text('searchProgress',{n:Math.floor(state.searchProgress*100)}):w.text(caption);
    const why=primary==='fareAuthorize' && live && missingFare(state,live)?fareWarning(live):'';
    setReason(action,why);
    if(glass.touch){
      setReason(rollKey,state.rollCooldown>0?w.text('rollCooling'):'');
      setReason(reloadKey,state.reloadLeft>0?w.text('reloading'):state.magazineRounds===content.weapon.clip?w.text('clipFull'):!state.reserveRounds?w.text('noReserve'):'');
    }
    const walk=firstWalk&&!coaching;
    const way=glass.touch && primary==='ringApproach' && live?pathDirection(state.player,live):
      glass.touch && walk && drawer?pathDirection(state.player,drawer):undefined;
    glass.setBoarding(ring&&!cable?primary:walk?'walkHint':'',way?.x??0,way?.z??0);
    const silent=primary==='hauling'||searching||braking;
    const hint=coaching?w.text(lampKey):silent?'':firstWalk?w.text('walkHint'):primary==='timetable' && ferry?
      w.text('followLift',{name:ferry[w.language]}):primary==='inspect' && drawer?w.text('takeHint'):w.text(primary);
    if(lastHint!==hint&&!book.mode){
      if(coaching){
        const fire=lampKey==='fire';
        hints.set([{action:hint,touch:w.text('rightStick'),key:fire?'j':'Mouse',pad:fire?'r2':'RS'}]);
      }else if(silent)hints.set([]);
      else{
        const map=primary==='timetable',movement=['locateDrawer','northFollowing','cradleFollowing','findWeight','ringApproach'].includes(primary)||!!(map&&ferry);
        hints.set([{action:hint,touch:w.text(movement?'move':primary),...(glass.touch||primary==='ringHold'?{}:
          {key:movement?'WASD / ↑↓←→':map?'m':'e',pad:movement?'LS':map?'select':'a'})}]);
      }
      lastHint=hint;
    }
    instruction.visible=!cable && !(glass.touch&&threat.visible) && !!(state.bandageLeft>0||state.rallyExitId);
    instruction.text=ring?w.text(primary):state.bandageLeft>0?w.text('bandaging'):live && live.end-state.elapsed<=boardSeconds()?w.text('boardNow'):w.text('lastBell');
  }
  function fareWarning(exit:NonNullable<ReturnType<typeof currentFerry>>){
    const item=content.loot.find(i=>i.id===exit.fee)!;
    return w.text('fareShort',{name:item[w.language],n:missingFare(state,exit)});
  }
  const denialText:Record<string,string>={weight:'deniedweight',space:'deniedspace',size:'deniedsize',empty:'deniedempty',range:'deniedrange'};
  function effect(g:Game,e:SimEvent){
    if(e.type==='win'||e.type==='loss'){
      w.commercial.track(e.type==='win'?'level_win':'level_lose',{level:content.maps.indexOf(content.map)+1,run:state.runId,seconds:state.elapsed,score:state.lastRecoveredGrams});
    }
    if(e.type==='win'){
      if(book.mode)book.close();
      hud.visible=false;glass.show(false);hints.set([]);
    }
    world.effect(e);
    if(e.type==='take'){
      if(e.kind==='heart')w.ui.toast(w.text('heartAboard'));
      const secured=state.insured?.id===e.id;
      const packed=secured?state.insured:state.bag.find(item=>item.id===e.id);
      const inBook=book.mode==='bag'&&packed;
      if(inBook)book.draw();
      const flight=group(g);
      flight.x=inBook?184:475;
      flight.y=inBook?211:266;
      const targetX=inBook?(secured?packGrid.pocketX+packGrid.cell/2:packGrid.x+(packed.col+packed.w/2)*packGrid.cell):(glass.touch?83:554);
      const targetY=inBook?packGrid.y+(secured ? .5 : packed.row+packed.h/2)*packGrid.cell:(glass.touch?159:454);
      void pic(g,art(w,lootKind(e.kind).cardArt),0,0,33,33,flight).then(async image=>{
        if(image&&!flight.isDisposed)await g.tween(flight).to({x:targetX,y:targetY,alpha:.15},g.reducedMotion?.12:.36,'quadOut').done;
        if(!flight.isDisposed)g.remove(flight);
      }).catch(()=>{});
    }
    if(e.type==='opened'){
      if(!book.mode)page('bag');
      if(book.mode==='bag')marks.opened();
      g.sfx.play('returnChime',{volume:.32});
    }
    if(e.type==='search'||e.type==='opened')brokenUntil=0;
    if(e.type==='denied'&&e.kind!=='fare'&&!w.autoplay)w.ui.toast(w.text(denialText[e.kind]??'deniedbusy'));
    if(e.type==='shot'){ammo.alpha=.55;g.tween(ammo).to({alpha:1},.14,'quadOut');}
    if(e.type==='hurt'){
      attackerId=e.id??'';hurtUntil=state.elapsed+1.1;
      if(e.kind==='search'){brokenUntil=hurtUntil;lastHint='';}
      if(!g.reducedMotion){health.scaleX=1.10;g.tween(health).to({scaleX:1},.18,'quadOut');}
      w.emitEvent('miss',w.text('hpLost'));book.damage();
    }
    if(e.type==='hit'){
      if(!g.reducedMotion){sight.scaleX=sight.scaleY=1.42;g.tween(sight).to({scaleX:1,scaleY:1},.12,'quadOut');}
      w.emitEvent('hit',w.text('aimHit'));
    }
    if(e.type==='fareMissing' || (e.type==='denied' && e.kind==='fare')){
      const exit=currentFerry(state);
      if(exit && missingFare(state,exit))w.ui.toast(fareWarning(exit));
    }
    if(e.type==='fare'&&state.active)w.ui.toast(w.text(state.authorizedExitId?'fareHeld':'fareCanceled'));
    if(['opened','take','pack','fare','dock','bell','cable','escape','loss','win'].includes(e.type))checkpoint(w);
    if(e.type==='pack'||e.type==='opened')w.emitEvent('milestone',w.text(e.type==='opened'?'inspect':'bag'));
  }
  w.scenes.register('mission',{
    label:w.text('cityStreet'),
    setup(g){
      resetArt(g);pingUntil=hurtUntil=brokenUntil=0;attackerId='';
      warnedPin='';lastAutomatic='';
      cleanup();inputQueue={};viewedShift=0;accumulator=0;landing=0;going=false;lastSave=state.elapsed;lastHint='';aim={source:'walk',angle:state.player.angle};controls=[];
      g.timeScale=1;
      world=createStreet(g,w);glass=glassControls(g,w,overControl);hud=group(g);
      sight=g.sprite(p=>{
        p.lineStyle(2,0x122329,.88).drawCircle(0,0,6);
        p.lineStyle(1,0xf1f5ed).drawCircle(0,0,5);
        for(let i=0;i<4;i++){const a=i*Math.PI/2;p.moveTo(8*Math.cos(a),8*Math.sin(a)).lineTo(12*Math.cos(a),12*Math.sin(a));}
      },hud);
      sight.visible=false;
      identity=g.sprite(p=>{
        p.lineStyle(2,0xffbe63,.95).moveTo(-11,-3).lineTo(-11,-8).lineTo(-5,-8);
        p.moveTo(5,-8).lineTo(11,-8).lineTo(11,-3);
      },hud);
      identity.visible=false;
      book=notebook(g,w,queue,()=>{showHud();lastHint='';},id=>{
        state.trackSalvage=false;state.trackWeight=id==='heart';
        if(!state.trackWeight)state.guidedExitId=id;
        checkpoint(w);
      });
      marks=fieldMarks(g,hud,glass.touch);
      plate(g,16,12,276,95,0x0b1d34,.95,hud);line(g,16,12,276,hud);
      guideName=label(g,'',28,17,25,paper,hud,true);
      arrow=g.sprite(p=>p.beginFill(mint).moveTo(0,-10).lineTo(8,6).lineTo(0,2).lineTo(-8,6).lineTo(0,-10).endFill(),hud);
      arrow.x=38;arrow.y=60;
      readout=label(g,'',54,48,21,muted,hud);
      boarding=label(g,'',28,73,22,gold,hud);
      plate(g,603,12,263,94,0x0b1d34,.95,hud);line(g,606,12,283,hud);
      void pic(g,art(w,'hud-exit'),628,34,24,24,hud);
      label(g,w.text('cityClock'),649,19,19,gold,hud);
      timer=label(g,'09:00',857,15,30,paper,hud,true,'right');
      routeLine=label(g,'',618,49,19,paper,hud);
      sailingTime=label(g,'',618,73,19,mint,hud);
      ferryNotice=label(g,'',857,109,18,gold,hud,false,'right');
      threat=label(g,'',480,101,17,gold,hud,false,'center');
      const low=glass.touch?16:423,left=glass.touch?296:19;
      plate(g,left,low,glass.touch?306:345,71,0x09182d,.95,hud);
      line(g,left,low,glass.touch?306:345,hud);
      const portrait=group(g,hud);void pic(g,art(w,content.salvager.cardArt),left+29,low+36,48,48,portrait);
      health=label(g,'',left+59,low+8,16,paper,hud);ammo=label(g,'',left+176,low+8,17,gold,hud);
      plate(g,left+60,low+35,90,4,0x325a75,1,hud);
      hpbar=plate(g,0,0,90,4,mint,1,hud);hpbar.x=left+60;hpbar.y=low+35;
      reloadBar=plate(g,0,0,96,4,gold,1,hud);reloadBar.x=left+176;reloadBar.y=low+35;
      load=label(g,'',left+60,low+48,14,muted,hud);
      // The key legend sits above the status, clear of Wing's hint bar along the foot, which runs wide in English.
      const keybar=group(g,hud);
      if(!glass.touch){
        plate(g,19,393,345,28,0x09182d,.84,keybar);
        label(g,w.text('keyLegend'),29,398,13,muted,keybar);
      }
      const objectiveX=glass.touch?300:19,objectiveY=glass.touch?95:110;
      instruction=label(g,'',objectiveX+6,objectiveY+6,18,gold,hud);
      function hudButton(key:string,x:number,y:number,width:number,tap:()=>void,role:'primary'|'secondary'|'text',height=role==='primary'?w.ui.tokens.height.primary:w.ui.tokens.height.secondary){
        const b=button(g,w,key,x,y,width,tap,role,hud,height);
        controls.push({x,y,width,height:Math.max(w.ui.tokens.height.secondary,height),sprite:b.sprite});
        return b;
      }
      function actionKey(key:string,icon:string,x:number,y:number,width:number,tap:()=>void){
        const keycap=hudButton(key,x,y,width,tap,'secondary');
        // 图签与文字同属热区，手柄、读屏和触屏共享按钮的本地化名称。
        const caption=keycap.sprite.getChildAt(keycap.sprite.numChildren-1);
        caption.y=12;
        void pic(g,art(w,'hud-'+icon),x,y-14,23,23,hud);
        return keycap;
      }
      mode=hudButton('auto',glass.touch?288:419,glass.touch?159:454,96,()=>queue({toggleAuto:true}),'text');
      actionKey('bag','bag',glass.touch?83:554,glass.touch?159:454,92,()=>page('bag'));
      actionKey('map','chart',glass.touch?186:651,glass.touch?159:454,86,()=>page('map'));
      action=hudButton('search',glass.touch?807:819,glass.touch?476:454,glass.touch?250:208,context,'primary');
      if(glass.touch){
        rollKey=actionKey('roll','roll',706,370,104,()=>queue({roll:true}));
        actionKey('crouch','crouch',857,198,102,()=>queue({crouch:true}));
        reloadKey=actionKey('reload','reload',706,198,111,()=>queue({reload:true}));
        actionKey('fire','fire',triggerArea.x,triggerArea.y,triggerArea.width,()=>queue({fire:true}));
      }
      // 主交互收起时同步收起铜扣图签。图签在文字上方，与背包、城图键一致，较长的英文动作名不会压住它。
      progress=plate(g,0,0,glass.touch?230:188,5,mint,1,hud);
      progress.x=glass.touch?692:725;progress.y=glass.touch?435:413;
      const actionCaption=action.sprite.getChildAt(action.sprite.numChildren-1);
      actionCaption.y=13;
      void pic(g,art(w,'hud-use'),0,-21,22,22,action.sprite as unknown as Game['ui']);
      // Wing draws the pause control in the reserved corner.
      const area=northOfferArea(glass.touch);
      salvage=hudButton('northOffer',area.x,area.y,area.width,()=>{if(markNorthSalvage(state))checkpoint(w);},'secondary',area.height);
      hints=g.hints([]);updateReadout(g);
      const claim=g.keys.claim('tab',()=>w.scenes.current==='mission'&&!w.pause.paused);
      wallMark=performance.now();wallCredit=0;
      let watcher=0,watching=true;
      const resetWall=()=>{wallMark=performance.now();wallCredit=0;};
      const saveBeforeLeaving=()=>{if(state.active)checkpoint(w);};
      const hide=()=>{resetWall();if(document.hidden)saveBeforeLeaving();};
      window.addEventListener('pagehide',saveBeforeLeaving);
      const trackPause=()=>{
        if(!watching)return;
        world.pauseAudio(w.pause.paused||document.hidden);
        if(w.pause.paused||document.hidden){resetWall();glass.resetAll();inputQueue={};}
        watcher=requestAnimationFrame(trackPause);
      };
      if(watching){watcher=requestAnimationFrame(trackPause);document.addEventListener('visibilitychange',hide);window.addEventListener('focus',resetWall);window.addEventListener('blur',resetWall);}
      const release=()=>{
        watching=false;cancelAnimationFrame(watcher);window.removeEventListener('pagehide',saveBeforeLeaving);
        document.removeEventListener('visibilitychange',hide);window.removeEventListener('focus',resetWall);window.removeEventListener('blur',resetWall);
        claim();glass.dispose();world.dispose();hints.dispose();
      };
      let disposed=false;cleanup=()=>{if(!disposed){disposed=true;release();}};
      releaseMission=cleanup;
      g.scope.use({dispose:cleanup});
      playScore(g,w,'streets');
    },
    update(dt,g){
      if(going)return;
      const now=performance.now();
      const activeWall=document.hidden||w.pause.paused?0:Math.max(0,Math.min(.6,(now-wallMark)/1000));
      wallMark=now;
      const realDt=activeWall;
      if(state.outcome!=='playing'){
        landing+=realDt*(w.autoplay && state.runId>1?5:1);
        const cue=landingCue(state.outcome,landing,g.reducedMotion);
        g.timeScale=cue.speed;
        // 起吊镜头使用现实时间，雾丝、机械步态与抛壳沿慢放时间继续运动。
        world.update(realDt*cue.speed,cue.lift);
        if(w.autoplay && state.runId===1 && state.outcome==='won' && cue.lift>.5)
          captureDemoBeat('lift',w.text('frameLift'));
        if(cue.finished && (!w.autoplay||artReady(g))){going=true;checkpoint(w);cleanup();g.timeScale=1;void w.scenes.goto(state.outcome==='won'?'manifest':'end');}
        return;
      }
      const keys=g.keys;
      if(!w.autoplay){
        if(keys.pressed('tab','pad:y'))page('bag');
        if(keys.pressed('m','pad:select'))page('map');
        if(book.mode){
          if(keys.pressed('pad:b'))book.close();
          else if(book.mode==='map' && keys.pressed('h','pad:x'))book.trackWeight();
          else if(keys.pressed('pad:x')&&book.mode==='bag')book.useSelected();
          else if(keys.pressed('pad:r2')&&book.mode==='bag')book.secureDrawerSelection();
          else if(keys.pressed('pad:r1')&&book.mode==='bag')queue({toggleAuto:true});
          else if(keys.pressed('r','pad:l1'))book.toggleRotate();
          else if(keys.pressed('delete','pad:l3'))book.askDrop();
          else if(keys.pressed('f'))book.useSelected();
          else if(keys.pressed('left','pad:left'))book.key(-1);
          else if(keys.pressed('up','pad:up'))book.key(-1,true);
          else if(keys.pressed('right','pad:right'))book.key(1);
          else if(keys.pressed('down','pad:down'))book.key(1,true);
          else if(keys.pressed('enter','e','pad:a'))book.key(0);
        }else{
          if(keys.pressed('e','pad:a'))context();
          if(keys.pressed('n')&&markNorthSalvage(state))checkpoint(w);
          if(keys.pressed('i'))queue({insure:true});
          if(keys.pressed('f'))queue({use:true});
          if(keys.pressed('r','pad:x'))queue({reload:true});
          if(keys.pressed('space','pad:b'))queue({roll:true});
          if(keys.pressed('c','pad:l3'))queue({crouch:true});
          if(keys.pressed('v','pad:r1'))queue({toggleAuto:true});
        }
      }
      let held:Input={};
      if(!book.mode&&!w.autoplay){
        const mouse=glass.mouse(),point=mouse.point;
        const field=point&&!overControl(point);
        const right=glass.right,left=glass.left;
        held=readControls(aim,{
          movement:keys.axis(),look:keys.look(),
          leftThumb:left.id>=0?{x:left.dx,y:left.dy}:undefined,
          rightThumb:right.id>=0?{x:right.dx,y:right.dy}:undefined,
          mouseChanged:mouse.changed,mouseAngle:field?world.aimAt(point.x,point.y):undefined,
          manualFire:!state.autoFire,trigger:glass.firing||keys.down('j','pad:r2')||!!(field&&mouse.held)
        });
        sight.visible=!!field&&aim.source==='mouse';
        if(sight.visible&&point){sight.x=point.x;sight.y=point.y;}
        if((field&&mouse.tap)||keys.pressed('j','pad:r2'))queue({fire:true});

      }
      // The official renderer caps both its frame delta and its animation scale. Autoplay spends
      // real active seconds on the same fixed simulation steps a player uses. Price each step
      // separately so the bell and the pendulum handoff slow down on their exact simulation tick.
      g.timeScale=1;
      if(w.autoplay)wallCredit+=realDt;
      else accumulator+=Math.min(realDt,.35);
      while(state.active){
        const cost=w.autoplay?FIXED_STEP/demoSpeed(state):FIXED_STEP;
        if((w.autoplay?wallCredit:accumulator)+1e-9<cost)break;
        if(w.autoplay)wallCredit=Math.max(0,wallCredit-cost);
        else accumulator=Math.max(0,accumulator-cost);
        if(w.autoplay){
          const shift=demoFarePage(state);
          if(shift && shift!==viewedShift){
            if(book.mode!=='map')page('map');
            book.selectShift(shift);
          }else if(!shift && viewedShift && book.mode==='map')book.close();
          viewedShift=shift;
        }
        const input=w.autoplay?demoInput(state):{...held,...inputQueue};
        if(w.autoplay&&book.mode&&(input.moveX||input.moveZ))book.close();
        inputQueue={};
        const stage=state.tutorialStep,hadPickup=state.firstPickupComplete;
        for(const event of step(state,input,FIXED_STEP))effect(g,event);
        if(stage!==state.tutorialStep || (!hadPickup && state.firstPickupComplete)){
          const details={step:state.tutorialStep,level:content.maps.indexOf(content.map)+1,run:state.runId,seconds:state.elapsed};
          if(stage!==state.tutorialStep)w.commercial.track('tutorial_step',details);
          if(!hadPickup && state.firstPickupComplete)w.commercial.track('tutorial_complete',details);
        }
      }
      if(state.elapsed-lastSave>=5){checkpoint(w);lastSave=state.elapsed;}
      world.update(realDt,0,!!book.mode);
      if(!state.active)return;
      playScore(g,w,state.rallyExitId?'bell':state.guards.some(guard=>guard.hp>0 && guard.mode==='engage')?'alert':'streets');
      if(book.mode)book.draw();
      marks.notebook(book.mode==='bag');
      updateReadout(g);
      if(w.autoplay && state.runId===1 && !book.mode){
        if(state.elapsed>.3 && state.elapsed<.7)captureDemoBeat('sweepLeft',w.text('frameSweep'));
        if(state.elapsed>1.55 && state.elapsed<2)captureDemoBeat('sweepRight',w.text('frameSweep'));
        const gate=demoWatchGate(state);
        if(gate){
          const left=gate.end-state.elapsed;
          if(!state.rallyExitId && left<12.8)captureDemoBeat('posts',w.text('framePosts'));
          if(state.rallyExitId===gate.id && left<9.8 && left>8)captureDemoBeat('bell',w.text('frameStrike'));
          if(state.rallyExitId===gate.id && left<6 && left>4)captureDemoBeat('closing',w.text('frameClosing'));
        }
      }
    }
  });
}
