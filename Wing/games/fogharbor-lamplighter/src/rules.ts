import { bindVoyage, data, enemyOf } from './data.ts';
import { borrowFire, litCount, beacons } from './beacons.ts';
import { fire, releaseEvolvedFirst } from './combat.ts';
import { advanceEvolution, beginPresentation, blocksDraft, finishGalaxy, flyStar } from './evolutions.ts';
import { draft } from './drafting.ts';
import { dropExperience, dropMoney, recycleDrop, rollCoin } from './loot.ts';
import { closeVoyage } from './economy.ts';
export { grantRevive,declineRescue } from './rescue.ts';
import { runStats } from './stats.ts';
import { makeFoe, advanceFoes, receiveHits, recycleFoe, resolvePosts } from './enemies.ts';
import { spawnTide, updateTide, countVisible } from './tides.ts';
import { buildIndex, compacted, reindexMove } from './spatial.ts';
import { defeatedStrong, encounterFor, scheduleEncounters } from './encounters.ts';
export { chooseCard } from './drafting.ts';
import { state, migrateCareer, initialLootSeed, forecastBossHp, pendingDraftSave, type Run, type Point, type Foe, type Gem } from './state.ts';

export interface CombatEvent extends Point {
  type:'attack'|'hit'|'kill'|'hurt'|'gem'|'level'|'wave'|'end'|'impact'|'return'|'tide'|'formation'|'windup'|'hostileShot'
    |'encounterWarning'|'encounterStart'|'specialWindup'|'specialStrike'|'belly'|'bag'
    |'evolutionStart'|'evolutionFirst'|'evolutionEnd'|'pulseWindup'|'pulseRelease'|'pulseHit'|'pulseEnd'|'galaxyEnd'|'downed'|'beacon';
  fromX?:number; fromY?:number; targetId?:number; value?:number; weapon?:string; enemy?:string;
  evolution?:string;castId?:number;pickup?:string;
}
export function createVoyage(seed:number, voyage:number):Run {
  migrateCareer(state.career);
  bindVoyage(state.career.selectedCharacter,state.career.selectedMap);
  const rules = data.rules;
  const starter = data.character.starter;
  const r:Run = {
    characterId:data.character.id,mapId:data.map.id,movingSeconds:0,
    litAt:[0,0,0],ember:false,
    reviveUsed:false,reviveProtectionLeft:0,
    id:seed + '-' + voyage, seed, rng:seed >>> 0, nextId:1,
    lootRng:initialLootSeed(seed),nextLootId:-1,xpRemainder:0,campRanks:{...state.career.campRanks},
    groundCoins:0,cardCoins:0,legacyCoins:0,winBonus:0,ordinaryCoinsDropped:0,ordinaryCoinsPicked:0,
    time:0,wave:1,spawnCredit:0,hp:rules.hp,maxHp:rules.hp,x:0,y:0,vx:0,vy:0,facing:1,invulnerable:0,
    halfWidth:data.map.width/2,halfHeight:data.map.height/2,level:1,xp:0,kills:0,distanceWalked:0,
    coins:0,picked:0,oilLeft:0,foes:[],gems:[],passives:{},ordnance:[],aimX:1,aimY:0,owned:{[starter]:1},cooldowns:{[starter]:0},
    ring:1,visibleFoes:0,peakVisibleFoes:0,patternIndex:0,lastFormationAt:0,formations:[],shots:[],
    encounterStarted:[],encounterWarned:[],defeatedEncounters:[],strongAlive:0,eliteKills:0,bossHp:forecastBossHp(),
    bossSpawned:false,bossDefeated:false,bags:[],endReason:null,
    evolved:{},evolutionQueue:[],evolutionScene:null,charges:{},discharge:null,pulseCounter:0,
    bestDischargeKills:0,galaxy:null,lastGalaxyValue:0,lastGalaxyCredited:0,
    cards:[],pendingDrafts:0,levelSlow:0,phase:'field',outcome:'playing'
  };
  r.hp=r.maxHp=runStats(r).hp;
  r.foes.push(makeFoe(r,rules.openingEnemy,rules.openingX,rules.openingY));
  return r;
}
export function startRun(seed = Date.now() >>> 0):Run {
  const r=createVoyage(seed,state.career.voyages+1);
  state.career.voyages++;
  state.run = r;
  state.savedRunSecond = 0;
  return r;
}
export function xpNeeded(level:number):number {
  const rules = data.rules;
  const lateLevels = Math.max(0, level - rules.lateLevelStart);
  return rules.levelBase + rules.levelStep * (level - 1) + rules.lateLevelStep * lateLevels ** 2;
}
const clamp = (v:number,min:number,max:number) => Math.max(min,Math.min(max,v));
function walk(r:Run,move:Point,dt:number,walkSpeed:number):void {
  const {accelSeconds,brakeSeconds,heroRadius}=data.rules;
  const magnitude=Math.max(1,Math.hypot(move.x,move.y));
  const dx=move.x/magnitude*walkSpeed-r.vx, dy=move.y/magnitude*walkSpeed-r.vy;
  const speedChange=Math.hypot(dx,dy);
  const accel=walkSpeed*dt/(move.x||move.y ? accelSeconds : brakeSeconds);
  const f=speedChange ? Math.min(1,accel/speedChange) : 0;
  r.vx+=dx*f; r.vy+=dy*f;
  const oldX=r.x, oldY=r.y;
  r.x=clamp(r.x+r.vx*dt,heroRadius-r.halfWidth,r.halfWidth-heroRadius);
  r.y=clamp(r.y+r.vy*dt,heroRadius-r.halfHeight,r.halfHeight-heroRadius);
  resolvePosts(r,heroRadius,r.ring);
  const inputLength=Math.hypot(move.x,move.y);
  if (inputLength>0.03) {r.aimX=move.x/inputLength;r.aimY=move.y/inputLength}
  if (Math.abs(move.x)>0.03) r.facing=Math.sign(move.x);
  r.distanceWalked+=Math.hypot(r.x-oldX,r.y-oldY);
}
function strike(r:Run,foe:Foe,damage:number,origin:Point,weapon:string,events:CombatEvent[],castId?:number):void {
  if(!castId && foe.rank==='boss' && foe.action==='exposed')damage=Math.floor(damage*(encounterFor(foe)?.weakMultiplier??1));
  foe.hp=Math.max(0,foe.hp-damage);
  if(foe.rank==='boss')r.bossHp=foe.hp;
  foe.flash=data.rules.hitFlash;
  const enemy=foe.kind??data.rules.openingEnemy;
  events.push({type:'hit',x:foe.x,y:foe.y,targetId:foe.id,weapon,enemy,value:damage,castId});
  if (foe.hp===0) {
    r.kills++;
    events.push({type:'kill',x:foe.x,y:foe.y,targetId:foe.id,weapon,enemy,castId});
    dropExperience(r,foe,enemyOf(foe.kind).xp,castId);
    if(!foe.rank && rollCoin(r))dropMoney(r,foe,'coin');
    if(foe.rank)defeatedStrong(r,foe);
  } else {
    const oldX=foe.x,oldY=foe.y;
    const spec=enemyOf(foe.kind);
    if (spec.shellSeconds) {foe.action='shell';foe.actionLeft=spec.shellSeconds}
    const dx=foe.x-origin.x,dy=foe.y-origin.y;
    const push=foe.rank==='boss'?data.rules.bossKnockback:foe.rank==='elite'?data.rules.eliteKnockback:data.rules.knockback;
    const f=push/(Math.hypot(dx,dy)||1);
    foe.x+=dx*f;foe.y+=dy*f;
    resolvePosts(foe,spec.radius,r.ring);
    reindexMove(r,foe,oldX,oldY);
  }
}
// Gems and purses follow exactly the same attraction curve and credit their separate wallets on arrival.
function reachesKeeper(r:Run,drop:Gem,dt:number,pickRadius:number):boolean {
  const dx=r.x-drop.x,dy=r.y-drop.y,d2=dx*dx+dy*dy,rules=data.rules;
  if (!drop.pulling) {
    if(d2>pickRadius*pickRadius)return false;
    drop.pulling=true;drop.speed=rules.gemStartSpeed;
  }
  const distance=Math.sqrt(d2);
  drop.speed=Math.min(rules.gemTopSpeed,drop.speed+rules.gemAcceleration*dt);
  const travel=Math.min(distance,drop.speed*dt);
  if(distance-travel<=rules.absorbRadius)return true;
  drop.x+=dx/distance*travel;drop.y+=dy/distance*travel;
  return false;
}
function collect(r:Run,dt:number,wall:number,pickRadius:number,xpFactor:number,events:CombatEvent[]):void {
  const rules=data.rules;
  let write=0;
  for(const gem of r.gems) {
    if(gem.flight?flyStar(r,gem,wall):reachesKeeper(r,gem,dt,pickRadius)) {
      const scaled=gem.value*xpFactor+r.xpRemainder,credited=Math.floor(scaled+1e-9);
      r.xpRemainder=Math.max(0,scaled-credited);r.xp+=credited;r.picked+=credited;
      if(!r.ember && litCount(r)<beacons.length)r.ember=true;
      if(gem.flight && r.galaxy?.castId===gem.flight.cast)r.galaxy.credited+=credited;
      events.push({type:'gem',x:gem.x,y:gem.y,value:credited,targetId:gem.id,castId:gem.flight?.cast});
      recycleDrop(r,gem);
    } else r.gems[write++]=gem;
  }
  if(write!==r.gems.length)borrowFire(r,events);
  r.gems.length=write;
  write=0;
  for(const bag of r.bags) {
    if(reachesKeeper(r,bag,dt,pickRadius)) {
      r.coins+=bag.value;r.groundCoins+=bag.value;
      if(bag.kind==='coin')r.ordinaryCoinsPicked+=bag.value;
      events.push({type:'bag',x:bag.x,y:bag.y,value:bag.value,targetId:bag.id,pickup:bag.pickup});
      recycleDrop(r,bag);
    } else r.bags[write++]=bag;
  }
  r.bags.length=write;
  while (r.xp>=xpNeeded(r.level)) {
    r.xp-=xpNeeded(r.level);
    r.level++; r.pendingDrafts++;
    if (r.pendingDrafts===1) r.levelSlow=rules.slowSeconds;
    events.push({type:'level',x:r.x,y:r.y,value:r.level});
  }
}
function finish(r:Run,events:CombatEvent[]):void {
  if(r.hp<=0 && !r.reviveUsed && r.time<data.rules.duration-1e-8){
    r.phase='rescue';events.push({type:'downed',x:r.x,y:r.y});return;
  }
  closeVoyage(r,r.hp<=0?'extinguished':r.bossDefeated||!data.encounters.some(e=>e.rank==='boss')?'berth':'lostcourse');
  events.push({type:'end',x:r.x,y:r.y});
}
function tick(r:Run,dt:number,move:Point,events:CombatEvent[]):void {
  if(r.hp<=0){finish(r,events);return}
  const wall=dt;
  beginPresentation(r,events);
  const revealing=!!r.evolutionScene;
  const slow=r.levelSlow>0 && !blocksDraft(r);
  if(r.evolutionScene)dt*=data.rules.evolutionSlow;
  if (slow) {r.levelSlow=Math.max(0,r.levelSlow-dt); dt*=data.rules.slowFactor}
  dt=Math.min(dt,data.rules.duration-r.time);
  const from=r.time;
  r.time=Math.min(data.rules.duration,r.time+dt);
  r.invulnerable=Math.max(0,r.invulnerable-dt);
  if(r.reviveProtectionLeft>0){
    r.reviveProtectionLeft=Math.max(0,r.reviveProtectionLeft-dt);
    if(r.reviveProtectionLeft<1e-9){r.reviveProtectionLeft=0;if(r.invulnerable<1e-9)r.invulnerable=0}
  }
  if(!move.x && !move.y)r.movingSeconds=0;
  const stats=runStats(r);
  if (stats.regen>0) r.hp=Math.min(r.maxHp,r.hp+stats.regen*dt);
  if (r.oilLeft>0) {
    const oil=data.upgrades.find(row=>row.kind==='regen');
    r.hp=Math.min(r.maxHp,r.hp+Math.min(r.oilLeft,dt)*(r.oilRate??oil?.amount??0));
    r.oilLeft=Math.max(0,r.oilLeft-dt);
  }
  updateTide(r,events);
  const before=r.distanceWalked;
  walk(r,move,dt,stats.walkSpeed);
  borrowFire(r,events);
  if(data.character.movingBonus>0)
    r.movingSeconds=(move.x || move.y) && r.distanceWalked>before+1e-8?r.movingSeconds+dt:0;
  scheduleEncounters(r,from,events);
  spawnTide(r,dt,events);
  advanceFoes(r,dt,events);
  buildIndex(r);
  advanceEvolution(r,wall,dt,events,strike,w=>releaseEvolvedFirst(r,w,stats,events,strike));
  fire(r,dt,stats,events,strike);
  receiveHits(r,dt,stats.armor,events,revealing);
  let write=0;
  for (const foe of r.foes) {
    if (foe.hp>0) r.foes[write++]=foe;
    else recycleFoe(r,foe);
  }
  if (write!==r.foes.length) {r.foes.length=write;compacted(r)}
  countVisible(r);
  collect(r,dt,wall,stats.pickRadius,stats.xp,events);
  finishGalaxy(r,events);
  if (r.hp<=0 || r.time>=data.rules.duration-1e-8) {
    if (r.time>=data.rules.duration-1e-8) r.time=data.rules.duration;
    finish(r,events);
  } else if (r.pendingDrafts>0 && r.levelSlow<=1e-9 && !blocksDraft(r)) draft(r);
}
// One entry point for human, automated and headless play. An accelerated frame is subdivided.
export function step(seconds:number,move:Point):CombatEvent[] {
  const r=state.run,events:CombatEvent[]=[];
  if (!r || pendingDraftSave(r) || !Number.isFinite(seconds)) return events;
  for (let left=seconds;left>1e-9 && r.phase==='field';left-=1/30)
    tick(r,Math.min(left,1/30),move,events);
  return events;
}
