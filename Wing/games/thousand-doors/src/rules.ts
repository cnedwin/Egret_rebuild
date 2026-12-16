import {baseDamageBonus,bindStreet,clearReward,gateCapacity,openStarterPermits,validWorkshopSave} from './workshop.ts';
import {eligibleRecipes,exchangeMaterials,takeIgnition} from './fusion.ts';
export {eligibleRecipes} from './fusion.ts';
import {detonatePetal,drumWindow,frontRank,enemyPoint,hasShotWork,impactEnemy,noteBounce,resolveEchoes,resolveSalvo,retireProjectile,steerProjectile} from './projectiles.ts';
export {enemyPoint,hasShotWork,impactEnemy,noteBounce,resolveEchoes,resolveSalvo,retireProjectile,steerProjectile,type SalvoResult} from './projectiles.ts';
import { content, type Point } from './data.ts';
import { state, type GameState, type Enemy, type Shot, type Projectile } from './state.ts';
import {advanceEnemies,markIntents} from './enemy-turn.ts';
import {applyUpgrade,dealOffers,finishBlessings,legalUpgrade,passiveValue,turnCapacity} from './rewards.ts';
import { advanceRotor, corridorAimAngle, corridorReady, enterCorridor, guidedVelocity, nextSurface, predictedRotorAngle, reflected, strikeRotor } from './mechanisms.ts';
export { advanceRotor, corridorAimAngle, corridorCrossing, corridorReady, enterCorridor, strikeRotor } from './mechanisms.ts';

const radians=Math.PI/180;
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));

function spawnWave(index:number):Enemy[] {
  const wave=content.waves[index];
  const result:Enemy[]=[];
  wave.formation.forEach((line,depth)=>[...line].forEach((marker,col)=>{
    if(marker==='.') return;
    const kind=marker==='B'?wave.boss!:marker;
    const species=content.enemies[kind];
    const hp=species.hp+(marker==='B'?0:wave.healthBonus);
    const e:Enemy={id:wave.id+'-'+depth+'-'+col,kind,col,row:wave.frontRow-depth,hp,maxHp:hp,armor:species.armor};
    if(species.action==='step') e.direction=col<content.rules.columnX.length/2?1:-1;
    result.push(e);
  }));
  return result;
}
export function initializeFront(seed=state.runId+1):void {
  const {rules}=content;
  if(!state.selectedHero) {
    state.wallet=rules.openingPurse;
    state.selectedHero=rules.defaultHero;
    state.selectedArena=rules.defaultArena;
  }
  state.activeHero=state.selectedHero;
  state.activeArena=state.selectedArena;
  state.runCraftRanks={...state.craftRanks};
  bindStreet(state.activeHero,state.activeArena);
  Object.assign(state,{seed,phase:'front',outcome:'playing',turn:1,wave:1,hp:gateCapacity(),ammo:rules.ammo,
    aimAngle:corridorAimAngle(),corridorReadyTurn:1,rotorAngle:content.arena.rotor.initialAngle,rotorBoost:0,
    enemies:spawnWave(0),shot:null,ammoSpent:0,breachDamageTaken:0,wavesCleared:0,
    selectedRecipe:'',pendingIgnitionIds:[],lanternLit:false,inventory:{[content.hero.tube]:1},selectedTube:content.hero.tube,passives:{},draftOffers:[],selectedOffer:'',lastClaim:'',claimedThroughWave:0,bossArmorStripped:0,runLength:content.waves.length,
    earnings:0,kills:0,lastBreachKind:'',playSeconds:0,longestRicochet:0,secondaryDamageDealt:0});
}
export function beginPlay():void {
  if(state.phase!=='front') return;
  if(!openStarterPermits()) return;
  if(state.selectedHero!==state.activeHero || state.selectedArena!==state.activeArena) initializeFront(state.seed);
  state.runCraftRanks={...state.craftRanks};
  state.hp=gateCapacity();
  state.runId++;
  state.phase='aim';
}
export function newRun(seed=state.runId+1):void {
  initializeFront(seed);
  beginPlay();
}
export function setAim(angle:number):void {
  if(!Number.isFinite(angle)||(state.phase!=='aim'&&state.phase!=='front'&&!(state.phase==='cleared'&&state.pendingIgnitionIds.includes(state.selectedTube)))) return;
  state.aimAngle=Math.max(-content.rules.maxAngle,Math.min(content.rules.maxAngle,angle));
}
/** One tap of a brass arrow, by touch, keyboard or its semantic activation. */
export function nudgeAim(side:-1|1):void {
  setAim(state.aimAngle+side*content.rules.keyAngle);
}
function direction(angle:number):Point {
  const a=angle*radians;
  return {x:Math.sin(a),y:-Math.cos(a)};
}
export function selectTube(id:string):boolean {
  const encore=state.phase==='cleared' && state.pendingIgnitionIds.includes(id);
  if((!encore && state.phase!=='aim' && state.phase!=='front') || !Object.hasOwn(state.inventory,id)) return false;
  state.selectedTube=id;
  return true;
}
export function fireShot(angle=state.aimAngle):Shot|null {
  if(state.phase!=='aim'||state.outcome!=='playing'||state.ammo<1||!Number.isFinite(angle)) return null;
  setAim(angle);
  state.ammo--;
  return launch(false);
}
/** A final-draft creation still has a real first flight on the settled street. */
export function fireEncore(angle=state.aimAngle):Shot|null {
  if(state.phase!=='cleared'||!state.pendingIgnitionIds.includes(state.selectedTube)||!Number.isFinite(angle)) return null;
  setAim(angle);
  return launch(true);
}
function launch(encore:boolean):Shot {
  const {rules}=content;
  const tube=content.tubes[state.selectedTube];
  const damage=tube.damage+baseDamageBonus()+(state.inventory[tube.id]-1)*rules.levelDamage+passiveValue('turnDamage');
  const dir=direction(state.aimAngle);
  state.ammoSpent++;
  const id=state.runId+'-'+state.ammoSpent;
  state.shot={id,age:0,projectiles:[{id:id+'-0',x:rules.originX,y:rules.originY,vx:dir.x*rules.speed,vy:dir.y*rules.speed,
    generation:0,tubeId:tube.id,damage,ignoredEnemyId:null,bounces:0}]};
  const ignition=takeIgnition(tube.id);
  if(ignition) state.shot.ignitionId=ignition;
  state.phase=encore?'encore':'flight';
  return state.shot;
}
function settleLedger():void {
  if(state.lastSettledRun>=state.runId) return;
  state.wallet+=state.earnings;
  state.earningsBanked+=state.earnings;
  state.lastSettledRun=state.runId;
}
function finishWave():void {
  state.wavesCleared=state.wave;
  state.earnings+=clearReward();
  state.ammo=0;
  state.draftOffers=dealOffers();
  state.selectedOffer='';
  state.phase='draft';
}
export function claimUpgrade(id:string):boolean {
  if(state.phase!=='draft' || state.claimedThroughWave>=state.wave || !state.draftOffers.includes(id)) return false;
  const card=content.upgrades[id];
  if(!card || !legalUpgrade(card)) return false;
  applyUpgrade(card);
  state.lastClaim=id;
  state.claimedThroughWave=state.wave;
  state.selectedOffer='';
  state.draftOffers=[];
  const available=eligibleRecipes();
  if(available.length) {
    state.phase='fusion';
    state.selectedRecipe=available[0].id;
  } else advanceAfterClaim();
  return true;
}
export function chooseFusion(recipeId:string|null):boolean {
  if(state.phase!=='fusion') return false;
  if(recipeId!==null && !exchangeMaterials(recipeId)) return false;
  state.selectedRecipe='';
  advanceAfterClaim();
  return true;
}
function advanceAfterClaim():void {
  if(state.wave<state.runLength) {
    state.wave++;
    state.enemies=spawnWave(state.wave-1);
    state.ammo=turnCapacity();
    state.phase='aim';
    state.turn=1;
    state.corridorReadyTurn=1;
    markIntents();
    return;
  }
  if(state.wave===content.rules.fullNight) state.earnings+=content.rules.victoryReward;
  state.outcome='won';
  state.phase='cleared';
  settleLedger();
}
/** Commit only after the last live fragment has left the board. Breaches are
 * simultaneous; a broken gate takes precedence over a newly empty wave. */
export function settleShot():void {
  if(!state.shot||hasShotWork(state.shot)) return;
  if(state.phase==='encore'){state.shot=null;state.phase='cleared';return;}
  if(state.phase!=='flight') return;
  state.shot=null;
  if(state.ammo===0) {
    advanceEnemies();
    finishBlessings();
    if(!state.hp) {
      state.phase='lost'; state.outcome='lost'; settleLedger(); return;
    }
    if(state.enemies.length){state.turn++;state.ammo=turnCapacity();markIntents();}
  }
  if(!state.enemies.length) finishWave();
  else state.phase='aim';
}
export function snapshotGame():GameState {return clone(state);}
function isRecord(value:unknown):value is Record<string,any> {
  return value!==null && typeof value==='object' && !Array.isArray(value);
}
const counter=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
function validEnemyAction(enemy:Enemy,turn:number):boolean {
  const species=content.enemies[enemy.kind];
  const validColumn=(n:unknown)=>typeof n==='number' && counter(n) && n<content.rules.columnX.length;
  if(enemy.shell!==undefined && (!species.foldReduction || !['folded','broken'].includes(enemy.shell))) return false;
  if(enemy.reforged!==undefined && (species.action!=='ward' || typeof enemy.reforged!=='boolean')) return false;
  if(enemy.armorBrokenTurn!==undefined && (!content.bosses[enemy.kind] || !counter(enemy.armorBrokenTurn) || enemy.armorBrokenTurn>turn)) return false;
  const cast=enemy.lastCast;
  if(cast!==undefined && (!isRecord(cast) || !counter(cast.turn) || cast.turn<1 || cast.turn>turn ||
    !['summon','ward','reforge'].includes(cast.kind) || (cast.kind==='reforge'?(!enemy.reforged || species.action!=='ward'):cast.kind!==species.action))) return false;
  const intent=enemy.intent;
  if(intent===undefined) return true;
  if(!isRecord(intent) || !validColumn(intent.col)) return false;
  if(intent.kind==='reforge') return species.action==='ward' && !enemy.reforged;
  if(intent.kind!==species.action) return false;
  if(intent.kind==='summon' || intent.kind==='ward'){
    const count=intent.kind==='summon'?species.summonCount!:species.wardCount!;
    return Array.isArray(intent.columns) && intent.columns.length>0 && intent.columns.length<=count &&
      intent.col===intent.columns[0] && intent.columns.every(validColumn) && new Set(intent.columns).size===intent.columns.length;
  }
  return intent.kind==='step' || (['heal','guard'].includes(intent.kind) && typeof intent.targetId==='string');
}
export function restoreGame(saved:unknown):boolean {
  if(!isRecord(saved)) return false;
  // Earlier templates paid out immediately for the first street. Keep that
  // receipt terminal. Unfinished version-one games use the current wave table.
  const defaultTube=content.heroes[content.rules.defaultHero].tube;
  const migrated=saved.version===1?{...saved,version:2,inventory:{[defaultTube]:1},selectedTube:defaultTube,
    passives:{},draftOffers:[],selectedOffer:'',lastClaim:'',bossArmorStripped:0,claimedThroughWave:saved.wavesCleared,
    runLength:saved.outcome==='won'?saved.wave:content.waves.length}:saved;
  const raw:Record<string,any>={selectedRecipe:'',pendingIgnitionIds:[],lanternLit:false,lastBreachKind:'',...migrated};
  // A player returning to an unfinished five-wave build keeps their board,
  // including an unclaimed fifth slip. Already stamped receipts stay terminal.
  if((saved.version===2 || saved.version===3) && raw.outcome==='playing' &&
    ((saved.pendingIgnitionIds===undefined && raw.runLength===5) || raw.runLength===6))
    raw.runLength=content.waves.length;
  if(raw.version===2) {
    // Pre-workshop games sold the opening pair once. Migration neither charges nor grants money.
    Object.assign(raw,{version:3,ownedHeroes:raw.profileOpened?[content.rules.defaultHero]:[],
      ownedArenas:raw.profileOpened?[content.rules.defaultArena]:[],activeHero:raw.selectedHero,activeArena:raw.selectedArena,
      craftRanks:{},runCraftRanks:{}});
  }
  if(raw.version!==3||!['front','aim','flight','draft','fusion','encore','cleared','lost'].includes(raw.phase)) return false;
  if(!['playing','lost','won'].includes(raw.outcome)||
     (['encore','cleared'].includes(raw.phase))!==(raw.outcome==='won')||(raw.phase==='lost')!==(raw.outcome==='lost')) return false;
  const counters=['runId','turn','wave','hp','ammo','ammoSpent','breachDamageTaken','wavesCleared','earnings',
    'earningsBanked','kills','longestRicochet','secondaryDamageDealt','wallet','ownedPermitCount','lastSettledRun','claimedThroughWave','bossArmorStripped','runLength'];
  if(counters.some(key=>!counter(raw[key]))||!counter(raw.seed)||typeof raw.profileOpened!=='boolean'||
    !Number.isFinite(raw.aimAngle)||raw.wave<1||raw.wave>raw.runLength||raw.runLength>content.waves.length||
    typeof raw.lastBreachKind!=='string'||(raw.lastBreachKind && !Object.hasOwn(content.enemies,raw.lastBreachKind))||
    typeof raw.selectedHero!=='string'||typeof raw.selectedArena!=='string'||!Array.isArray(raw.enemies)) return false;
  if(!validWorkshopSave(raw as GameState)) return false;
  if(!isRecord(raw.inventory)||!isRecord(raw.passives)||!Object.hasOwn(raw.inventory,raw.selectedTube)||
    Object.keys(raw.inventory).length>content.rules.limitTubes||Object.entries(raw.inventory).some(([id,n])=>
      !Object.hasOwn(content.tubes,id)||!counter(n)||n<1||n>(content.evolvedTubes[id]?1:content.rules.maxTubeLevel))||
    Object.entries(raw.passives).some(([id,n])=>!Object.hasOwn(content.passives,id)||!counter(n)||n<1||n>(content.passives[id].cap??Infinity))||
    raw.ammo>turnCapacity(raw as GameState)||typeof raw.lastClaim!=='string'||(raw.lastClaim && !Object.hasOwn(content.upgrades,raw.lastClaim))) return false;
  const fusing=raw.phase==='fusion',drafting=raw.phase==='draft';
  if(!Array.isArray(raw.pendingIgnitionIds)||new Set(raw.pendingIgnitionIds).size!==raw.pendingIgnitionIds.length||
    raw.pendingIgnitionIds.some((id:unknown)=>typeof id!=='string'||!Object.hasOwn(content.evolvedTubes,id)||raw.inventory[id]!==1)||
    typeof raw.lanternLit!=='boolean'||typeof raw.selectedRecipe!=='string'||
    (fusing?!eligibleRecipes(raw as GameState).some(recipe=>recipe.id===raw.selectedRecipe):raw.selectedRecipe!=='')) return false;
  const usedIgnition=Object.keys(raw.inventory).some(id=>content.evolvedTubes[id]&&!raw.pendingIgnitionIds.includes(id));
  if(raw.lanternLit!==usedIgnition) return false;
  if(!Array.isArray(raw.draftOffers)||raw.draftOffers.length!==(drafting?content.rules.draftSize:0)||
    new Set(raw.draftOffers).size!==raw.draftOffers.length||
    raw.draftOffers.some((id:unknown)=>typeof id!=='string'||!Object.hasOwn(content.upgrades,id)||!legalUpgrade(content.upgrades[id],raw as GameState))||
    typeof raw.selectedOffer!=='string'||(raw.selectedOffer && !raw.draftOffers.includes(raw.selectedOffer))) return false;
  const paid=raw.outcome==='won';
  if(raw.claimedThroughWave!==(paid||fusing?raw.wave:raw.wave-1) || raw.wavesCleared!==(drafting||fusing||paid?raw.wave:raw.wave-1) ||
    ((drafting||fusing) && (raw.ammo!==0 || raw.enemies.length>0))) return false;
  if(raw.enemies.some((e:any)=>!isRecord(e)||typeof e.id!=='string'||!Object.hasOwn(content.enemies,e.kind)||
    !counter(e.col)||e.col>=content.rules.columnX.length||!counter(e.row)||e.row>=content.rules.gateRow||
    !counter(e.hp)||e.hp<1||!counter(e.maxHp)||e.hp>e.maxHp||!counter(e.armor)||
    (e.direction!==undefined && e.direction!==1 && e.direction!==-1) ||
    (e.exposed!==undefined && typeof e.exposed!=='boolean') ||
    !validEnemyAction(e as Enemy,raw.turn))) return false;
  const concluded=raw.outcome!=='playing';
  const enemyIds=new Set(raw.enemies.map((e:Enemy)=>e.id));
  if(enemyIds.size!==raw.enemies.length||raw.lastSettledRun>raw.runId||raw.wavesCleared>raw.wave||
    Math.abs(raw.aimAngle)>content.rules.maxAngle||raw.hp>gateCapacity(raw as GameState)) return false;
  if(concluded && (raw.lastSettledRun!==raw.runId||raw.runId===0)) return false;
  if(raw.corridorReadyTurn!==undefined && (!counter(raw.corridorReadyTurn) || raw.corridorReadyTurn<1 || raw.corridorReadyTurn>raw.turn+content.rules.corridorCooldown)) return false;
  if(raw.rotorAngle!==undefined && (!Number.isFinite(raw.rotorAngle) || raw.rotorAngle<0 || raw.rotorAngle>=360)) return false;
  if(raw.rotorBoost!==undefined && (!Number.isFinite(raw.rotorBoost) || raw.rotorBoost<0 || raw.rotorBoost>content.mechanisms.rotor.boostDegPerSecond!)) return false;
  if(raw.outcome==='won' && (raw.hp===0||raw.enemies.length||raw.wavesCleared!==raw.runLength)) return false;
  if(raw.outcome==='lost' && raw.hp!==0) return false;
  if(!concluded && (raw.hp===0||(raw.phase!=='front' && raw.lastSettledRun===raw.runId))) return false;
  if(raw.phase==='flight'||raw.phase==='encore') {
    const shot=raw.shot;
    if(!isRecord(shot)||typeof shot.id!=='string'||!Number.isFinite(shot.age)||shot.age<0||
      !Array.isArray(shot.projectiles)||shot.projectiles.some((p:any)=>!isRecord(p)||typeof p.id!=='string'||
      ![p.x,p.y,p.vx,p.vy].every(Number.isFinite)||!counter(p.damage)||!counter(p.bounces)||
      ![0,1].includes(p.generation)||(p.tubeId!==undefined && p.tubeId!==raw.selectedTube)||(p.ignoredEnemyId!==null&&typeof p.ignoredEnemyId!=='string')||
      (p.guided!==undefined && (typeof p.guided!=='boolean' || (p.guided && p.generation!==0)))||
      (p.touchingSolids!==undefined && (!Array.isArray(p.touchingSolids)||!p.touchingSolids.every((id:unknown)=>typeof id==='string'))))) return false;
    if(new Set(shot.projectiles.map((p:Projectile)=>p.id)).size!==shot.projectiles.length) return false;
    const tube=content.tubes[raw.selectedTube];
    if(shot.ignitionId!==undefined && (shot.ignitionId!==tube.id || !content.evolvedTubes[tube.id] ||
      raw.pendingIgnitionIds.includes(tube.id) || !raw.lanternLit)) return false;
    if(raw.phase==='encore' && shot.ignitionId!==tube.id) return false;
    const maxContacts=tube.pierceTargets??1+(tube.returns??0);
    for(const projectile of shot.projectiles) {
      if(projectile.drumRow!==undefined && (raw.phase!=='flight' || !raw.enemies.length ||
        shot.projectiles.length!==1 || !drumWindow(projectile) || projectile.drumRow!==frontRank(raw.enemies))) return false;
      if(projectile.targetId!==undefined && (!tube.forkRadius || projectile.generation!==1 ||
        typeof projectile.targetId!=='string' || !projectile.targetId)) return false;
      const seen=projectile.hitEnemyIds;
      if(seen!==undefined && (!Array.isArray(seen) || projectile.generation!==0 ||
        seen.length>=maxContacts || new Set(seen).size!==seen.length ||
        seen.some((id:unknown)=>typeof id!=='string'||!id.length))) return false;
    }
    if(shot.echoes!==undefined && (!Array.isArray(shot.echoes) || shot.echoes.length>1 ||
      shot.echoes.some((echo:unknown)=>!isRecord(echo) || !tube.echoDelay || shot.projectiles.length>0 ||
        !Number.isFinite(echo.due) || echo.due<0 || echo.due>shot.age+tube.echoDelay+1e-8 ||
        !counter(echo.col) || echo.col>=content.rules.columnX.length ||
        !counter(echo.row) || echo.row>=content.rules.gateRow))) return false;
  } else if(raw.shot!==null) return false;
  const elapsed=Number.isFinite(raw.playSeconds) && raw.playSeconds>=0 ? raw.playSeconds : 0;
  bindStreet(raw.activeHero,raw.activeArena);
  Object.assign(state,{corridorReadyTurn:1,rotorAngle:content.arena.rotor.initialAngle,rotorBoost:0},clone(raw),{playSeconds:elapsed});
  return true;
}

/** Each candidate route uses the actual mouth, capped lamp speed, rounded beam
 * ends and moving blade. Predict the blade phase near the centre crossing; after
 * a blade strike the remaining trace is marked uncertain for the renderer. */
function trace(angle:number,reflections:number,maxDistance=Infinity) {
  const {rules,arena}=content;
  let pos:Point={x:rules.originX,y:rules.originY};
  let dir=direction(Math.max(-rules.maxAngle,Math.min(rules.maxAngle,angle)));
  let speed=rules.speed,distance=0,elapsed=0,dynamicFrom=-1,entry=false;
  const points=[pos];
  let enemyId:string|null=null;
  for(let count=0;count<=reflections;count++) {
    const rotor=arena.rotor;
    const along=Math.max(0,(rotor.x-pos.x)*dir.x+(rotor.y-pos.y)*dir.y);
    const hit=nextSurface(pos,dir,null,!entry&&corridorReady(),predictedRotorAngle(elapsed+along/speed),entry);
    if(!hit) break;
    const end={x:pos.x+dir.x*hit.distance,y:pos.y+dir.y*hit.distance};
    // Bounded guides measure the actual polyline shown on the screen, including
    // the gate's entry offset. Unbounded expert rays retain solver distance.
    const start=points[points.length-1];
    const segment=Number.isFinite(maxDistance)?Math.hypot(end.x-start.x,end.y-start.y):hit.distance;
    if(distance+segment>maxDistance) {
      const t=(maxDistance-distance)/segment;
      points.push({x:start.x+(end.x-start.x)*t,y:start.y+(end.y-start.y)*t});
      distance=maxDistance;
      break;
    }
    distance+=segment;
    elapsed+=hit.distance/speed;
    pos=end;
    points.push(pos);
    if(hit.kind==='enemy'){enemyId=hit.id;break;}
    if(hit.kind==='drain') break;
    if(hit.kind==='entry'){
      entry=true;
      const c=arena.corridor;
      pos={x:c.entryX,y:c.bottom-rules.radius-1};
      dir=guidedVelocity(1);
    } else {
      if(hit.kind==='rotor' && dynamicFrom===-1) dynamicFrom=points.length-1;
      dir=reflected(dir,hit.normal);
      speed=Math.min(rules.maxSpeed,speed*hit.speedScale);
      pos={x:pos.x+dir.x*.0001,y:pos.y+dir.y*.0001};
    }
  }
  return {points,distance,enemyId,entry,dynamic:dynamicFrom>=0,dynamicFrom};
}
export function trajectoryInfo(angle:number,reflections=content.rules.previewReflections,maxDistance=Infinity) {
  return trace(angle,reflections,maxDistance);
}
/** Expert benchmark: sweep the aiming arc, including contacts beyond the phone guide. */
export function chooseShotAngle(aimError=true):number {
  const {rules}=content;
  const mouth=corridorAimAngle();
  // Use the newly woven shell on a visible enemy before seeking another corridor run.
  const showingNewTube=state.pendingIgnitionIds.includes(state.selectedTube);
  const goldLine=!showingNewTube && corridorReady() && trace(mouth,rules.previewReflections).entry;
  const bloom=content.tubes[state.selectedTube].blastRadius;
  const radius=bloom?bloom+passiveValue('radius'):0;
  if(goldLine && (!radius || !state.ammoSpent)) return mouth;
  let best=0,highest=-Infinity;
  let clusterAngle:number|undefined,clusterScore=-Infinity;
  for(let angle=-rules.maxAngle;angle<=rules.maxAngle;angle+=rules.keyAngle) {
    const route=trace(angle,rules.previewReflections);
    if(!route.enemyId) continue;
    const target=state.enemies.find(e=>e.id===route.enemyId)!;
    const score=target.row*10000-route.distance;
    if(score>highest){best=angle;highest=score;}
    if(radius){
      const centre=enemyPoint(target);
      const nearby=state.enemies.filter(e=>{
        const pos=enemyPoint(e);
        return Math.hypot(pos.x-centre.x,pos.y-centre.y)<=radius;
      });
      // A player can see both the dotted first contact and the radius of the
      // loaded flower. Prefer more actual neighbours, then the leading row.
      const coverage=nearby.length*100000+score;
      if(nearby.length>1 && coverage>clusterScore){clusterScore=coverage;clusterAngle=angle;}
    }
  }
  if(clusterAngle!==undefined) return clusterAngle;
  if(goldLine) return mouth;
  if(aimError && (state.ammoSpent+1)%rules.aimErrorPeriod===0) {
    const noise=(Math.imul(state.seed^state.ammoSpent,1664525)+1013904223)>>>0;
    best+=(noise%(2*rules.aimErrorDegrees+1))-rules.aimErrorDegrees;
  }
  return Math.max(-rules.maxAngle,Math.min(rules.maxAngle,best));
}
export interface ContactSample {shell:string;solid:string;bounce:number;x:number;y:number}
/** Balance tests use this fixed-step collision solver. Gameplay uses physics.ts.
 * Keep both solvers in sync when changing mechanism shapes, contacts or motion.
 * The optional observer records contacts without changing them. */
export function simulateShot(observe?:(event:ContactSample)=>void):number {
  const shot=state.shot;
  if(!shot) return 0;
  const {rules}=content;
  const start=shot.age;
  while(hasShotWork(shot)) {
    if(shot.age>=rules.shotSeconds) {
      for(const p of [...shot.projectiles]) detonatePetal(p);
      shot.projectiles=[];
    }
    if(!hasShotWork(shot)) break;
    const dt=shot.projectiles.length?Math.min(rules.step,rules.shotSeconds-shot.age):rules.step;
    advanceRotor(dt);
    shot.age+=dt;
    for(const p of [...shot.projectiles]) {
      if(!shot.projectiles.includes(p)) continue;
      steerProjectile(p,dt);
      let remaining=dt,countedThisStep=false;
      while(remaining>1e-8 && shot.projectiles.includes(p)) {
        const speed=Math.hypot(p.vx,p.vy);
        const dir={x:p.vx/speed,y:p.vy/speed};
        const hit=nextSurface(p,dir,p.ignoredEnemyId,corridorReady() && !p.guided && p.generation===0,state.rotorAngle,p.guided,p.hitEnemyIds);
        const length=Math.min(remaining*speed,hit?.distance??Infinity);
        p.x+=dir.x*length;
        p.y+=dir.y*length;
        remaining-=length/speed;
        if(!hit||hit.distance>length+1e-8) break;
        if(hit.kind==='entry'){enterCorridor(p);continue;}
        if(hit.kind==='enemy'){
          if(impactEnemy(p.id,hit.id)?.survivor) continue;
          break;
        }
        if(detonatePetal(p)) break;
        if(hit.kind==='drain'){retireProjectile(p.id);break;}
        if(!countedThisStep) {
          countedThisStep=true;
          noteBounce(p.id);
          observe?.({shell:p.id,solid:hit.id,bounce:p.bounces,x:p.x,y:p.y});
          if(p.bounces>=rules.maxBounces){if(!resolveSalvo(p)) retireProjectile(p.id);break;}
        }
        if(hit.kind==='rotor') strikeRotor();
        const r=reflected(dir,hit.normal);
        const nextSpeed=Math.min(rules.maxSpeed,speed*hit.speedScale);
        p.vx=r.x*nextSpeed; p.vy=r.y*nextSpeed;
        p.x+=r.x*.001; p.y+=r.y*.001;
      }
    }
    resolveEchoes();
  }
  for(const p of [...shot.projectiles]) retireProjectile(p.id);
  settleShot();
  return shot.age-start;
}
