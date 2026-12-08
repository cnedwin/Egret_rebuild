import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content } from './data.ts';
import { chooseShotAngle, corridorAimAngle, enemyPoint, trajectoryInfo } from './rules.ts';
import { keeperSlip, keeperTube } from './keeper-policy.ts';
import { state } from './state.ts';
import { rankOf, shortfall } from './workshop.ts';
import { battleControls } from './scenes/level.ts';
import { activateBooth, selectDraftCard } from './scenes/screens.ts';
import { shopBrowse, shopConfirm, shopDepart } from './scenes/workshop.ts';
import { patternOf, shownPatterns } from './preview-flight.ts';

/** The novice at the quay tries the nearest post, then the foot of its arch
 * once paper reaches the gate. A shot square to the post rebounds home. */
function bankAngle():number {
  const {rules,arena}=content;
  const nearGate=state.enemies.some(e=>enemyPoint(e).y>arena.corridor.bottom);
  const post=arena.obstacles.filter(o=>o.kind==='post').sort((a,b)=>b.y-a.y)[0]??arena.arch;
  const mark=nearGate?{x:arena.corridor.direction===1?arena.corridor.left:arena.corridor.right,
    y:arena.corridor.bottom+22}:post;
  return Math.round(Math.atan2(mark.x-rules.originX,rules.originY-mark.y)*180/Math.PI);
}

let decision='', dwell=0, desired=0;
let menuVisit='', menuSeconds=0, acted=false, cardSelected=false;
let lastTick=0, sawWin=false;
let visitedEntrance=false, returnedFromLoss=false;
let shopStep=0, counterOpen=false;
// Spend only coins recorded by the night ledger. Open each counter before
// committing at its displayed price; equipping a permit is a separate tap.
export function showingTubePatterns() { return sawWin; }
function previewTube() {
  const preferred=keeperTube();
  if(!showingTubePatterns() || state.ammoSpent===0 || state.pendingIgnitionIds.length)return preferred;
  const unseen=(id:string)=>!shownPatterns.has(patternOf(content.tubes[id]));
  return unseen(preferred)?preferred:Object.keys(state.inventory).find(unseen)??preferred;
}

function previewAngle():number {
  if(!state.ammoSpent)return corridorAimAngle();
  const tube=content.tubes[state.selectedTube];
  // Aiming a splitting shell at the chime corridor would hide its split.
  // For a seeking shell, sight a real bank before the printed target.
  if(showingTubePatterns() && !shownPatterns.has(patternOf(tube)) && (tube.children || tube.seekRadius || tube.pierceTargets)){
    const {maxAngle,keyAngle}=content.rules;
    let nearest=Infinity,bearing:number|undefined;
    for(let a=-maxAngle;a<=maxAngle;a+=keyAngle){
      const route=trajectoryInfo(a);
      if(!route.enemyId || route.entry || (tube.seekRadius && route.points.length<3))continue;
      if(route.distance<nearest){nearest=route.distance;bearing=a;}
    }
    if(bearing!==undefined)return bearing;
  }
  return sawWin?bankAngle():chooseShotAngle(false);
}

function shopFromLedger() {
  const orders=sawWin?content.previewOrders.filter(order=>order.visit==='dawn'):
    returnedFromLoss?content.previewOrders.filter(order=>order.visit==='dawn' && order.kind==='craft').slice(0,1):
    content.previewOrders.filter(order=>order.visit==='opening');
  while(shopStep<orders.length) {
    const {kind,item:id,rank}=orders[shopStep];
    const owned=rankOf(kind,id)>=rank;
    const equipped=kind==='craft' || (kind==='hero'?state.selectedHero:state.selectedArena)===id;
    // The counter's own test: the price and any opening permits it must leave in the purse.
    if((owned && equipped) || (!owned && shortfall(kind,id)!==0)) {
      shopStep++;counterOpen=false;continue;
    }
    if(counterOpen) shopConfirm();
    else counterOpen=shopBrowse(kind,id);
    return;
  }
  shopDepart();
}
/** An accelerated ordinary volley still switches the rack, reads the live
 * geometry and commits through the displayed launch control for every shell. */
export function releasePreviewFollowup():boolean {
  const handle=battleControls();
  if(!handle?.available() || state.phase!=='aim' || state.wave===1 ||
    state.pendingIgnitionIds.length) return false;
  const preferred=previewTube();
  if(state.selectedTube!==preferred) handle.select(preferred);
  handle.aim(previewAngle());
  handle.fire();
  return !!state.shot;
}
function visitStall(scene:string,dt:number) {
  const key=[state.runId,state.wave,scene].join('/');
  if(menuVisit!==key) {menuVisit=key;menuSeconds=0;acted=false;cardSelected=false;shopStep=0;counterOpen=false;}
  menuSeconds+=dt;
  if(acted) return;
  if(scene==='draft') {
    if(state.phase!=='draft' || !state.draftOffers.length) return;
    if(!cardSelected) {
      cardSelected=selectDraftCard(state.draftOffers.indexOf(keeperSlip()));
      return;
    }
    if(menuSeconds>(state.wave===1 && state.runId===1?.55:.12)) {acted=true;activateBooth('primary');}
  } else if(scene==='fusion' && state.phase==='fusion' && menuSeconds>.1) {
    acted=true;activateBooth('primary');
  } else if(scene==='loss' && state.outcome==='lost' && !sawWin && menuSeconds>.42) {
    acted=true;
    returnedFromLoss=true;
    activateBooth('secondary');
  } else if(scene==='win' && state.outcome==='won' && menuSeconds>.12) {
    sawWin=true;
    acted=true;
    activateBooth('primary');
  } else if(scene==='workshop' && menuSeconds>.045) {
    menuSeconds=0;
    shopFromLedger();
  }
}
/** The same aim and commit actions accept a finger, controller and self-play. The
 * policy sees the live board; it cannot hit an enemy, refund a shot, or advance a turn. */
export function autoplay(dt:number,game:PlayGame,wing:WingContext):void {
  if(!wing.autoplay) return;
  const now=performance.now();
  const real=lastTick?Math.min(.1,(now-lastTick)/1000):0;
  lastTick=now;
  if(wing.pause.paused) return;
  const scene=wing.scenes.current;
  if(scene!=='title' && scene!=='level') { if(scene) visitStall(scene,real); return; }
  menuVisit='';
  const handle=battleControls();
  if(!handle?.available()) { decision=''; return; }
  if(scene==='title' && state.phase==='front' && !visitedEntrance) {
    if((dwell+=real)<1.2) return;
    visitedEntrance=true;dwell=0;handle.visitWorkshop();return;
  }
  const token=[wing.scenes.current,state.runId,state.ammoSpent,state.turn].join('/');
  if(decision!==token) {
    decision=token; dwell=0;
    const preferred=previewTube();
    if(state.selectedTube!==preferred) handle.select(preferred);
    desired=previewAngle();
  }
  dwell+=real;
  const d=desired-state.aimAngle;
  // Reproduce a quick touch aiming at a visible mark. The first shot still
  // holds on the gold guide long enough to read it before release.
  const angle=state.wave>1||state.runId>1?desired:state.aimAngle+Math.sign(d)*Math.min(Math.abs(d),real*500);
  handle.aim(angle);
  const sighting=scene==='title'?.55:state.pendingIgnitionIds.includes(state.selectedTube)?.16:state.ammoSpent===0?.15:0;
  if(dwell>sighting && Math.abs(desired-angle)<.1) {
    // Re-read the guide at release: the wheel has kept turning during the drag.
    if(state.wave>1) handle.aim(previewAngle());
    handle.fire(); decision='';
  }
}
