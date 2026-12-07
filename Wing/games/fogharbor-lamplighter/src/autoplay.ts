import { data, enemyOf, pairedItem } from './data.ts';
import { hazardContains } from './encounters.ts';
import type { Career, Point, Run } from './state.ts';
import type { RescueStatus } from './rescueSession.ts';
import type { CombatEvent } from './rules.ts';

// Two reproducible voyages. The ordinary steering and combat rules decide whether either needs rescue.
export function autoplaySeed(career:Career):number {
  return data.characters.find(row=>row.id===career.selectedCharacter)?.tourReturn &&
    data.maps.find(row=>row.id===career.selectedMap)?.tourReturn ? data.rules.returnSeed : data.rules.tourSeed;
}

// Playback can choose both controls in the Wing preview. Live video requires player input.
function isPreviewRewardHost():boolean {
  if(typeof window==='undefined' || !window.location.pathname.endsWith('/stage.html'))return false;
  return !('__WING_INLINE_BOOT__' in window) && !('__WING_WEAPP_REWARDED_AD__' in window) &&
    !('__WING_REWARDED_AD__' in window);
}

export function autoplayRescue(age:number,status:RescueStatus,choice:{watch():void;settle():void}):void {
  if(status==='ready' && age>.5){
    if(!isPreviewRewardHost()){choice.settle();return;}
    choice.watch();
    const preview=document.querySelector<HTMLButtonElement>('[data-testid="btn-sim-ad-reward"]');
    if(preview)setTimeout(()=>{if(preview.isConnected)preview.click();},360);
  }else if(status==='waiting'){
    if(age>10)choice.settle();
  }else if(status!=='ready' && age>2.4)choice.settle();
}

const headings: Point[] = Array.from({length:16}, (_,i) => ({
  x:Math.cos(i*Math.PI/8), y:Math.sin(i*Math.PI/8)
}));

// Circle large enemies within the reach of the carried weapons. Read the same telegraphs drawn for a human;
// when the fight is over, a nearby purse becomes the next destination.
function approachEncounter(run: Run): Point | undefined {
  const visibleStrong = run.foes.filter(f => f.rank && Math.abs(f.x-run.x)<=480 && Math.abs(f.y-run.y)<=270);
  // Keep collecting until a named foe threatens a close pass, then steer for its flank.
  const near = visibleStrong.filter(f=>Math.hypot(f.x-run.x,f.y-run.y)<65);
  const foe = near.find(f => f.rank==='boss') ?? near[0];
  const target = foe ?? run.bags.find(b => b.kind!=='coin' && !b.pulling && Math.hypot(run.x-b.x, run.y-b.y)<300);
  if (!target) return;
  const local = run.foes.filter(f => !f.rank && Math.abs(f.x-run.x)<240 && Math.abs(f.y-run.y)<240);
  const wanted = foe ? (foe.action==='exposed' ? 62 : 130) : 0;
  const d0 = Math.hypot(run.x-target.x,run.y-target.y) || 1;
  const tangent = {x:-(run.y-target.y)/d0, y:(run.x-target.x)/d0};
  let best = Infinity, choice = headings[0];
  for (const dir of headings) {
    let cost = 0;
    for (const distance of [31,73]) {
      const p={x:run.x+dir.x*distance,y:run.y+dir.y*distance};
      const range=Math.hypot(p.x-target.x,p.y-target.y);
      cost += 0.02*Math.abs(range-wanted);
      if (Math.abs(p.x)>run.halfWidth-16 || Math.abs(p.y)>run.halfHeight-16) cost += 12;
      for (const post of data.landmarks)
        if (post.radius && post.ring<=run.ring && Math.hypot(p.x-post.x,p.y-post.y)<post.radius+14) cost+=5;
      if (foe?.action==='walk' && range<enemyOf(foe.kind).radius+20) cost+=8;
      for (const threat of visibleStrong)
        if (threat.hazard && hazardContains(threat.hazard,p,14)) cost+=14;
      let nearest=Infinity;
      for (const f of local) {
        const squared=(f.x-p.x)**2+(f.y-p.y)**2;
        nearest=Math.min(nearest,squared);
        if (squared<24**2) cost+=2.2;
      }
      cost += 2.5/(1+nearest/1600);
    }
    cost -= 0.7*(dir.x*tangent.x+dir.y*tangent.y);
    cost -= 0.15*(dir.x*run.vx+dir.y*run.vy)/data.rules.walkSpeed;
    if (cost<best) {best=cost;choice=dir;}
  }
  return choice;
}

// Observe only the visible field. A short look-ahead discourages runs into the pier and rock.
export function steer(r:Run):Point {
  // The returning knife follows the keeper's movement heading. Turn into the throw,
  // then resume collecting or dodging on the next steering decision.
  const starter=data.character.starter;
  if(data.weapons.find(row=>row.id===starter)?.kind==='return' && (r.cooldowns[starter]??0)<=0.20) {
    let target:Point|undefined, nearest=220;
    for(const foe of r.foes) {
      if(foe.telegraph>0)continue;
      const distance=Math.hypot(foe.x-r.x,foe.y-r.y);
      if(distance>1 && distance<nearest){target=foe;nearest=distance;}
    }
    if(target){
      const sign=r.evolved[starter] && nearest<90 ? -1:1;
      return {x:sign*(target.x-r.x)/nearest,y:sign*(target.y-r.y)/nearest};
    }
  }
  const encounterMove=r.hp>=r.maxHp*.2 ? approachEncounter(r) : undefined;
  if (encounterMove) return encounterMove;
  const look=150;
  let dangerX=0,dangerY=0,close=Infinity;
  for (const f of r.foes) {
    const dx=r.x-f.x,dy=r.y-f.y,d2=dx*dx+dy*dy;
    if (d2>look*look) continue;
    const d=Math.sqrt(d2)||0.1;
    const weight=(look-d)/(d+4);
    dangerX+=dx/d*weight;dangerY+=dy/d*weight;
    close=Math.min(close,d);
  }
  let target:Point|undefined,nearest=Infinity;
  for (const g of r.gems) {
    if (g.pulling) continue;
    const dx=g.x-r.x,dy=g.y-r.y,d2=dx*dx+dy*dy;
    if (Math.abs(dx)<=480 && Math.abs(dy)<=270 && d2<nearest) {target=g;nearest=d2}
  }
  // Divert to a loose coin only when it is closer than the star already in sight.
  for (const coin of r.bags) {
    if (coin.kind!=='coin' || coin.pulling) continue;
    const distance=(coin.x-r.x)**2+(coin.y-r.y)**2;
    if (distance<180**2 && distance<nearest) {target=coin;nearest=distance;}
  }
  // The lamp keeper patrols an oval when there are no loose stars nearby.
  const angle=r.time*0.29+0.6;
  const patrol={x:Math.cos(angle)*r.halfWidth*0.51,y:Math.sin(angle)*r.halfHeight*0.55};
  const goal=target??patrol;
  let dx=goal.x-r.x,dy=goal.y-r.y;
  const len=Math.hypot(dx,dy)||1;
  dx/=len;dy/=len;
  if (close<95) {dx+=dangerX;dy+=dangerY}
  const edge=70;
  if (r.x>r.halfWidth-edge) dx-=2;
  if (r.x<edge-r.halfWidth) dx+=2;
  if (r.y>r.halfHeight-edge) dy-=2;
  if (r.y<edge-r.halfHeight) dy+=2;
  for (const post of data.landmarks) {
    if (!post.radius) continue;
    const x=r.x-post.x,y=r.y-post.y,d=Math.hypot(x,y)||1;
    if (d<post.radius+42 && x*dx+y*dy<0) {
      const side=x*dy-y*dx >= 0 ? 1:-1;
      dx+=(-side*y+x*.8)/d;
      dy+=(side*x+y*.8)/d;
    }
  }
  const norm=Math.hypot(dx,dy);
  return norm ? {x:dx/norm,y:dy/norm}:{x:0,y:0};
}
export function chooseAutoplayCard(r:Run):number {
  const offered=r.cards.map(id=>data.upgrades.find(row=>row.id===id));
  const heal=offered.findIndex(card=>card?.kind==='heal');
  if (r.hp<r.maxHp*.65 && heal>=0) return heal;
  // First assemble the starting recipe, then seek complementary reach, return and area attacks.
  const priority=data.draftPriority;
  const incoming=priority.filter(id=>r.cards.includes(id));
  const starter=data.weapons.find(w=>w.id===data.character.starter)!;
  const part=pairedItem(starter.id);
  if (part && !r.passives[part] && r.cards.includes(part)) return r.cards.indexOf(part);
  if (Object.keys(r.owned).length>=2 && r.cards.includes(starter.id)) return r.cards.indexOf(starter.id);
  const fresh=incoming.find(id=>data.weapons.some(w=>w.id===id) && !r.owned[id]);
  const exposed=r.hp<r.maxHp*.94 || r.strongAlive>0 || r.visibleFoes>=18;
  const supplies=exposed && r.oilLeft<1 ? ['regen','heal','coins'] : ['coins','regen','heal'];
  const pick=fresh??incoming[0]??supplies.map(kind=>offered.find(card=>card?.kind===kind)?.id).find(Boolean);
  return pick?r.cards.indexOf(pick):0;
}

// These are display-clock decisions. Combat and steering still run at the same 30 Hz.
export const tour:{returned:boolean;helm?:{id:string,time:number,move:Point,nextSteer:number}}={returned:false};
export interface PlaybackPulse {id:number;until:number;shown:boolean}
// The crowd can disperse between windup and release. Keep watching later casts until
// a sweep really kills the required number, and submit the frame that begins its sweep.
export function followDischarge(shot:PlaybackPulse,e:CombatEvent,clock:number):boolean {
  if(shot.shown)return false;
  const large=(e.value??0)>=data.rules.chargeThreshold;
  if(e.type==='pulseWindup' && large){
    shot.id=e.castId!;shot.until=clock+data.rules.chargeWindup+.04;return true;
  }
  if(e.type==='pulseRelease'){
    if(large){
      shot.id=e.castId!;shot.until=clock+Math.max(data.rules.galaxySeconds,data.rules.chargeSweep)+.09;
      return true;
    }
    if(e.castId===shot.id){shot.id=0;shot.until=0}
  }
  if(e.type==='pulseEnd' && large)shot.shown=true;
  return false;
}
export function showAutoplayDraft(r:Run) {
  return r.level===2;
}
export function voyagePlaybackSpeed(r:Run) {
  if(r.evolutionScene && Object.keys(r.evolved).length===1)return 1;
  if(r.reviveProtectionLeft>0)return r.reviveProtectionLeft>data.rules.reviveProtection-.42?1:8;
  if(r.time<1.15)return 3;
  if(r.time<5)return 28;
  const first=data.waves.find(w=>w.formationAt!==undefined)?.formationAt;
  if(first!==undefined && r.time>=first-.1 && r.time<first+1.15)return 2;
  if(r.discharge && !r.discharge.first && r.discharge.targets.length>=data.rules.chargeThreshold &&
     r.bestDischargeKills<data.rules.chargeThreshold)return 1;
  if(r.galaxy && r.bestDischargeKills>=data.rules.chargeThreshold && first!==undefined &&
     r.time>=first && r.time<first+4)return 1;
  const whale=data.encounters.find(e=>e.rank==='boss');
  if(whale && r.time>=whale.at && r.time<whale.at+.50)return 2;
  // Leave several visible beats between the first hit, the wounded whale and its fall.
  if(r.bossSpawned && !r.bossDefeated)return 70;
  return 450;
}
