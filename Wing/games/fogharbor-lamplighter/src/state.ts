import { bindVoyage, data, enemyOf } from './data.ts';
import { checkRecipes } from './evolutions.ts';
import { litCount } from './beacons.ts';
import { migrateDrops } from './loot.ts';
export interface Point { x:number; y:number }
export interface Foe extends Point {
  id:number; hp:number; telegraph:number; flash:number; facing:number;
  orbitTimers?:Record<string,number>; netTimers?:Record<string,number>;
  wickReady?:number; netReady?:number; fanVolley?:number;
  kind?:string; formationAt?:number; slotIndex?:number; action?:'walk'|'windup'|'dash'|'shell'|'recover'|'exposed';
  actionLeft?:number; nextAttack?:number; targetX?:number; targetY?:number; dashX?:number; dashY?:number;
  rank?:'elite'|'boss'; encounterId?:string; maxHp?:number; moveIndex?:number; hazard?:Hazard;
}
export interface Hazard extends Point {
  kind:'claw'|'ram'|'hollow'|'lanes'|'sweep'|'breath'|'roll'; phase:'warn'|'active';
  dx:number;dy:number;progress:number;previous:number;elapsed:number;windupDuration:number;activeDuration:number;
  length:number;width:number;gap:number;angle:number;radius:number;startRadius:number;endRadius:number;band:number;
  recover:number;hit:boolean;
}
export type MoneyKind='coin'|'elite'|'boss';
export interface Bag extends Gem {kind:MoneyKind}
export interface HostileShot extends Point {id:number; vx:number; vy:number; life:number; radius:number; damage:number}
export interface Formation extends Point {at:number; next:number}
export interface StarFlight {cast:number;fromX:number;fromY:number;elapsed:number;duration:number;bend:number}
export interface Gem extends Point {id:number; value:number; pulling:boolean; speed:number;pickup?:string;flight?:StarFlight}
export interface EvolutionScene {weapon:string;evolution:string;elapsed:number;firstReleased:boolean}
export interface Pulse {
  id:number;weapon:string;evolution:string;mode:'chain'|'wave';first:boolean;stage:'windup'|'sweep';
  elapsed:number;centerX:number;centerY:number;originX:number;originY:number;
  lastX?:number;lastY?:number;
  targets:(Point & {id:number})[];cursor:number;kills:number;
}
export interface Galaxy {castId:number;value:number;credited:number;pending:number;elapsed:number}
export interface Ordnance extends Point {
  id:number; weapon:string; kind:'returning'|'orbit'|'bolt'|'shard'|'mark'|'net';
  angle:number; radius:number; age:number; duration:number; leg:'out'|'back';
  speed:number; remaining:number; hits:number[]; pierce:number; damage:number;
  volley:number; index:number; groupSize:number; interval:number;
}
export interface Run extends Point {
  characterId:string;mapId:string;movingSeconds:number;
  litAt:[number,number,number];ember:boolean;
  id:string; seed:number; rng:number; nextId:number; time:number; wave:number; spawnCredit:number;
  lootRng:number;nextLootId:number;campRanks:Record<string,number>;xpRemainder:number;
  ordinaryCoinsDropped:number;ordinaryCoinsPicked:number;groundCoins:number;cardCoins:number;legacyCoins:number;winBonus:number;
  hp:number; maxHp:number; vx:number; vy:number; facing:number; invulnerable:number; halfWidth:number; halfHeight:number;
  level:number; xp:number; kills:number; distanceWalked:number; coins:number; picked:number; oilLeft:number; oilRate?:number;
  foes:Foe[]; gems:Gem[]; owned:Record<string,number>; cooldowns:Record<string,number>;
  passives:Record<string,number>; ordnance:Ordnance[]; aimX:number; aimY:number;
  cards:string[]; pendingDrafts:number; levelSlow:number;
  phase:'field'|'draft'|'rescue'|'end'; outcome:'playing'|'won'|'lost';
  reviveUsed:boolean;reviveProtectionLeft:number;
  ring:number; visibleFoes:number; peakVisibleFoes:number; patternIndex:number;
  lastFormationAt:number; formations:Formation[]; shots:HostileShot[];
  encounterStarted:string[];encounterWarned:string[];defeatedEncounters:string[];strongAlive:number;
  eliteKills:number;bossHp:number;bossSpawned:boolean;bossDefeated:boolean;pendingBossArrival?:boolean;
  bags:Bag[];endReason:'berth'|'extinguished'|'lostcourse'|null;
  evolved:Record<string,string>;evolutionQueue:string[];evolutionScene:EvolutionScene|null;
  charges:Record<string,number>;discharge:Pulse|null;pulseCounter:number;bestDischargeKills:number;
  galaxy:Galaxy|null;lastGalaxyValue:number;lastGalaxyCredited:number;
}
export interface Settlement {id:string;ground:number;card:number;legacy:number;bonus:number;total:number;outcome:'won'|'lost'}
export interface Career {
  tutorialComplete?:boolean;
  unlockedCharacters:string[];unlockedMaps:string[];selectedCharacter:string;selectedMap:string;
  bestTime:number;bestKills:number;wins:number;runs:number;coins:number;lastReceipt:string;voyages:number;
  campRanks:Record<string,number>;goldBanked:number;settledThrough:number;revision:number;lastSettlement:Settlement|null;
}
export interface GameState {run:Run|null;career:Career;savedRunSecond:number}
// Live write barrier only. A successfully persisted snapshot already contains the chosen upgrade.
export const uncommittedDraft = new WeakMap<Run,string>();
export function pendingDraftSave(run:Run):boolean {return uncommittedDraft.has(run);}
export const state:GameState = {run:null,savedRunSecond:0,career:{bestTime:0,bestKills:0,wins:0,runs:0,coins:0,lastReceipt:'',voyages:0,
  campRanks:{},goldBanked:0,settledThrough:0,revision:0,lastSettlement:null,
  unlockedCharacters:[],unlockedMaps:[],selectedCharacter:'',selectedMap:''}};

export function voyageNumber(id:string):number {return Number(/-(\d+)$/.exec(id)?.[1]??0)}
export function initialLootSeed(seed:number):number {return (seed ^ 0x9e3779b9)>>>0}
export function forecastBossHp():number {
  const boss=data.encounters?.find(e=>e.rank==='boss');
  return boss?enemyOf(boss.enemy).hp:0;
}
export function migrateCareer(c:Career):void {
  if(data.characters && data.maps){
    const keeper=data.characters.find(row=>row.price===0)??data.characters[0];
    const port=data.maps.find(row=>row.price===0)??data.maps[0];
    c.unlockedCharacters=(c.unlockedCharacters??[]).filter(id=>data.characters.some(row=>row.id===id));
    c.unlockedMaps=(c.unlockedMaps??[]).filter(id=>data.maps.some(row=>row.id===id));
    if(!c.unlockedCharacters.length)c.unlockedCharacters.push(keeper.id);
    if(!c.unlockedMaps.length)c.unlockedMaps.push(port.id);
    if(!c.unlockedCharacters.includes(c.selectedCharacter))c.selectedCharacter=c.unlockedCharacters[0];
    if(!c.unlockedMaps.includes(c.selectedMap))c.selectedMap=c.unlockedMaps[0];
  }
  c.campRanks??={};c.goldBanked??=c.coins;c.settledThrough??=voyageNumber(c.lastReceipt);
  c.revision??=0;c.lastSettlement??=null;
}

export function snapshot():GameState {
  return JSON.parse(JSON.stringify(state));
}
export function restore(raw:unknown):boolean {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as GameState;
  if (!s.career || !Number.isFinite(s.career.runs) || !Number.isFinite(s.career.voyages)
    || !Number.isFinite(s.career.coins) || !Number.isFinite(s.savedRunSecond)) return false;
  if (s.run !== null && (!s.run || !Array.isArray(s.run.foes) || !Array.isArray(s.run.gems)
    || !Array.isArray(s.run.cards) || !Number.isFinite(s.run.time) || !Number.isFinite(s.run.hp)
    || !Number.isFinite(s.run.rng) || !s.run.owned || !s.run.cooldowns
    || !['field','draft','rescue','end'].includes(s.run.phase))) return false;
  // A legacy voyage omits both fields. Invalid dates could restart a crossing or prolong a guard.
  if (s.run) {
    const {litAt,ember,time}=s.run;
    if (litAt!==undefined && (!Array.isArray(litAt)||litAt.length!==3||
      ![...litAt].every(t=>Number.isFinite(t)&&t>=0&&t<=time))) return false;
    if (ember!==undefined && typeof ember!=='boolean') return false;
  }
  const next:GameState = JSON.parse(JSON.stringify(s));
  migrateCareer(next.career);
  if (next.run) {
    next.run.passives ??= {};
    next.run.ordnance ??= [];
    next.run.aimX ??= next.run.facing || 1;
    next.run.aimY ??= 0;
    const r=next.run;
    r.litAt??=[0,0,0];r.ember??=false;
    r.reviveUsed??=false;r.reviveProtectionLeft??=0;
    r.characterId??=data.characters[0].id;r.mapId??=data.maps[0].id;r.movingSeconds??=0;bindVoyage(r.characterId,r.mapId);
    r.characterId=data.character.id;r.mapId=data.map.id;
    const legacyDrops=r.lootRng===undefined;
    r.lootRng??=initialLootSeed(r.seed);r.nextLootId??=-1;r.campRanks??={};r.xpRemainder??=0;
    r.ordinaryCoinsDropped??=0;r.ordinaryCoinsPicked??=0;r.groundCoins??=0;r.cardCoins??=0;r.legacyCoins??=Math.max(0,r.coins-r.groundCoins-r.cardCoins);
    r.winBonus??=r.outcome==='won'?data.rules.winBonus:0;
    if(!next.career.lastSettlement && next.career.lastReceipt===r.id && r.outcome!=='playing'){
      next.career.lastSettlement={id:r.id,ground:r.groundCoins,card:r.cardCoins,legacy:r.legacyCoins,
        bonus:r.winBonus,total:r.coins+r.winBonus,outcome:r.outcome};
    }
    if (r.ring===undefined) {
      r.ring=Math.min(data.map.rings,1+Math.floor(r.time/data.map.expandEvery));
      r.halfWidth=(data.map.width+(r.ring-1)*data.map.expandWidth)/2;
      r.halfHeight=(data.map.height+(r.ring-1)*data.map.expandHeight)/2;
    }
    r.visibleFoes ??= 0;r.peakVisibleFoes ??= 0;r.patternIndex ??= 0;r.formations ??= [];r.shots ??= [];
    r.lastFormationAt ??= Math.max(0,...data.waves.map(w=>w.formationAt??0).filter(t=>t<=r.time));
    if (!r.encounterStarted) {
      r.encounterStarted=data.encounters.filter(e=>e.rank==='elite' && e.at<=r.time).map(e=>e.id);
      r.encounterWarned=data.encounters.filter(e=>e.warningAt<=r.time).map(e=>e.id);
      r.pendingBossArrival=r.outcome==='playing' && data.encounters.some(e=>e.rank==='boss' && e.at<=r.time);
    }
    r.encounterWarned??=[];r.defeatedEncounters??=[];r.strongAlive??=0;r.eliteKills??=0;
    r.bossHp??=0;r.bossSpawned??=false;r.bossDefeated??=false;r.bags??=[];
    if(!r.bossSpawned && !r.bossDefeated)r.bossHp=forecastBossHp();
    else if(r.bossDefeated)r.bossHp=0;
    else r.bossHp=r.foes.find(f=>f.rank==='boss')?.hp??r.bossHp;
    r.endReason??=r.outcome==='playing'?null:r.outcome==='won'?'berth':'extinguished';
    const legacyRecipes=r.evolved===undefined;
    r.evolved??={};r.evolutionQueue??=[];r.evolutionScene??=null;r.charges??={};
    r.discharge??=null;r.pulseCounter??=0;r.bestDischargeKills??=0;
    r.galaxy??=null;r.lastGalaxyValue??=0;r.lastGalaxyCredited??=0;
    if(legacyDrops)migrateDrops(r);
    if(legacyRecipes && r.outcome==='playing')checkRecipes(r);
  }
  if(!next.run && data.characters)bindVoyage(next.career.selectedCharacter,next.career.selectedMap);
  Object.assign(state, next);
  return true;
}
export function report():Record<string,unknown> {
  const r = state.run;
  return {beaconsLit:r?litCount(r):0,ember:r?.ember??false,
    distanceWalked:r?.distanceWalked ?? 0, kills:r?.kills ?? 0, level:r?.level ?? 1,
    savedRunSecond:state.savedRunSecond, outcome:r?.outcome ?? 'playing', wave:r?.wave ?? 1,
    time:r?.time ?? 0, hp:r?.hp ?? 0, xp:r?.xp ?? 0, alive:r?.foes.length ?? 0, picked:r?.picked ?? 0,
    reviveUsed:Number(r?.reviveUsed??false),reviveProtectionLeft:r?.reviveProtectionLeft??0,
    coins:r?.coins ?? 0, passiveRanks:Object.values(r?.passives ?? {}).reduce((sum,rank)=>sum+rank,0),
    walkableWidth:r ? 2*r.halfWidth : data.map?.width ?? 0, visibleFoes:r?.visibleFoes??0,
    peakVisibleFoes:r?.peakVisibleFoes??0, ring:r?.ring??1, eliteKills:r?.eliteKills??0,bossHp:r?.bossHp??forecastBossHp(),
    careerGoldBanked:state.career.goldBanked,campRanks:Object.values(state.career.campRanks).reduce((sum,n)=>sum+n,0),
    unlockedCharacters:state.career.unlockedCharacters.length,unlockedMaps:state.career.unlockedMaps.length,
    selectedCharacter:state.career.selectedCharacter,selectedMap:state.career.selectedMap,
    characterId:r?.characterId??state.career.selectedCharacter,mapId:r?.mapId??state.career.selectedMap,
    bossSpawned:r?.bossSpawned??false,bossDefeated:r?.bossDefeated??false,endReason:r?.endReason??null,
    evolvedWeapons:Object.keys(r?.evolved??{}).length,bestDischargeKills:r?.bestDischargeKills??0,
    pulseCounter:r?.pulseCounter??0,galaxyCredited:r?.galaxy?.credited??r?.lastGalaxyCredited??0,
    record:state.career.bestKills};
}
