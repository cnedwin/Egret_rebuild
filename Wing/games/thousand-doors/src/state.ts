import { content } from './data.ts';

export type BossCast='summon'|'ward'|'reforge';
export interface Intent {kind:'step'|'guard'|'heal'|BossCast;col:number;targetId?:string;columns?:number[]}
export interface Enemy {id:string;kind:string;col:number;row:number;hp:number;maxHp:number;armor:number;
  direction?:1|-1;intent?:Intent;exposed?:boolean;shell?:'folded'|'broken';reforged?:boolean;
  armorBrokenTurn?:number;lastCast?:{turn:number;kind:BossCast}}
export interface Projectile {
  id:string;x:number;y:number;vx:number;vy:number;damage:number;generation:0|1;ignoredEnemyId:string|null;bounces:number;guided?:boolean;touchingSolids?:string[];tubeId?:string;
  /** Enemy sensors stay live for a piercing or returning shell. Persist the
   * struck identities even when a previous target has left the board. */
  hitEnemyIds?:string[];targetId?:string;
  /** Optional, so untouched flights and older saves still follow the final contact. */
  drumRow?:number;
}
export interface Echo {due:number;col:number;row:number}
export interface Shot {id:string;age:number;projectiles:Projectile[];echoes?:Echo[];ignitionId?:string}
export interface GameState {
  version:3; runId:number;seed:number; phase:'front'|'aim'|'flight'|'draft'|'fusion'|'encore'|'cleared'|'lost';outcome:'playing'|'won'|'lost';
  wave:number;turn:number;hp:number;ammo:number;aimAngle:number;enemies:Enemy[];shot:Shot|null;playSeconds:number;
  ammoSpent:number;breachDamageTaken:number;wavesCleared:number;earnings:number;earningsBanked:number;
  kills:number;longestRicochet:number;secondaryDamageDealt:number;corridorReadyTurn:number;rotorAngle:number;rotorBoost:number;
  wallet:number;profileOpened:boolean;ownedPermitCount:number;lastSettledRun:number;selectedHero:string;selectedArena:string;
  ownedHeroes:string[];ownedArenas:string[];activeHero:string;activeArena:string;
  craftRanks:Record<string,number>;runCraftRanks:Record<string,number>;
  inventory:Record<string,number>;selectedTube:string;passives:Record<string,number>;draftOffers:string[];selectedOffer:string;
  selectedRecipe:string;pendingIgnitionIds:string[];lanternLit:boolean;
  claimedThroughWave:number;bossArmorStripped:number;lastClaim:string;runLength:number;lastBreachKind:string;
}
export const state:GameState={
  version:3,runId:0,seed:1,phase:'front',outcome:'playing',wave:1,turn:1,hp:0,ammo:0,aimAngle:0,enemies:[],shot:null,playSeconds:0,
  ammoSpent:0,breachDamageTaken:0,wavesCleared:0,earnings:0,earningsBanked:0,kills:0,longestRicochet:0,secondaryDamageDealt:0,
  corridorReadyTurn:1,rotorAngle:0,rotorBoost:0,wallet:0,profileOpened:false,ownedPermitCount:0,lastSettledRun:0,selectedHero:'',selectedArena:'',
  ownedHeroes:[],ownedArenas:[],activeHero:'',activeArena:'',craftRanks:{},runCraftRanks:{},
  selectedRecipe:'',pendingIgnitionIds:[],lanternLit:false,inventory:{},selectedTube:'',passives:{},draftOffers:[],selectedOffer:'',claimedThroughWave:0,bossArmorStripped:0,lastClaim:'',runLength:1,lastBreachKind:''
};
export function report():Record<string,unknown> {
  return {phase:state.phase,outcome:state.outcome,runId:state.runId,wave:state.wave,turn:state.turn,
    hp:state.hp,ammo:state.ammo,enemies:state.enemies.length,ammoSpent:state.ammoSpent,breachDamageTaken:state.breachDamageTaken,
    wavesCleared:state.wavesCleared,earningsBanked:state.earningsBanked,earnings:state.earnings,wallet:state.wallet,
    longestRicochet:state.longestRicochet,secondaryDamageDealt:state.secondaryDamageDealt,ownedPermitCount:state.ownedPermitCount,
    permanentRanks:Object.values(state.craftRanks).reduce((a,b)=>a+b,0),craftRanks:{...state.craftRanks},runCraftRanks:{...state.runCraftRanks},
    selectedHero:state.selectedHero,selectedArena:state.selectedArena,activeHero:state.activeHero,activeArena:state.activeArena,
    corridorReadyTurn:state.corridorReadyTurn,rotorAngle:state.rotorAngle,rotorBoost:state.rotorBoost,
    evolvedTubeCount:Object.keys(state.inventory).filter(id=>content?.evolvedTubes[id]).length,pendingIgnitionIds:[...state.pendingIgnitionIds],lanternLit:state.lanternLit,
    selectedTube:state.selectedTube,inventory:{...state.inventory},draftOffers:[...state.draftOffers],claimedThroughWave:state.claimedThroughWave,
    bossArmorStripped:state.bossArmorStripped,lastBreachKind:state.lastBreachKind,lastClaim:state.lastClaim,aimAngle:state.aimAngle, kills:state.kills, availableWaves:content?.waves.length??0};
}
